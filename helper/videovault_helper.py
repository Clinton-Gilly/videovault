#!/usr/bin/env python3
"""
VideoVault Local Helper (v1.1.0)
Receives streaming/MSE page URLs (YouTube, Vimeo, Twitch, TikTok, X, etc.) from the
VideoVault Chrome Extension and downloads/merges them via yt-dlp + ffmpeg.

Endpoints:
  GET  /health       -> status + yt-dlp & ffmpeg detection
  GET  /jobs         -> recent jobs list
  GET  /jobs/<id>    -> live progress for a single job (percent, speed, eta, status, filename)
  GET  /file/<id>    -> streams a staged 'browser'-delivery file to chrome.downloads, then cleans up
  POST /download     -> {"url": "...", "format": "1080|mp4|best|720|audio", "delivery": "browser|direct", "subfolder": "..."}

Security:
  - Binds exclusively to loopback (127.0.0.1 and ::1)
  - Strict Origin allow-list (chrome-extension://* and VideoVault dashboard)
  - Never invokes a shell when spawning yt-dlp
"""
from __future__ import annotations

import json
import mimetypes
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = int(os.environ.get("VIDEOVAULT_PORT", "8765"))
DEFAULT_SUBFOLDER = "VideoVault"
DOWNLOADS = Path.home() / "Downloads"
ALLOWED_ORIGINS = {
    "https://videovault-companion.vercel.app",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
}
VERSION = "1.1.0"
STAGE_TTL_SECONDS = 900

JOBS: dict[str, dict] = {}
STAGE_DIRS: dict[str, Path] = {}
LOCK = threading.Lock()

# Hide child console windows on Windows when running under pythonw.exe
CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def find_ytdlp_cmd() -> list[str]:
    exe = shutil.which("yt-dlp")
    if exe:
        return [exe]
    try:
        probe = subprocess.run(
            [sys.executable, "-m", "yt_dlp", "--version"],
            capture_output=True,
            text=True,
            timeout=10,
            creationflags=CREATE_NO_WINDOW,
        )
        if probe.returncode == 0:
            return [sys.executable, "-m", "yt_dlp"]
    except Exception:
        pass
    return ["yt-dlp"]


def find_ffmpeg() -> str | None:
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg  # type: ignore

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def find_node() -> str | None:
    exe = shutil.which("node")
    if exe:
        return exe
    for candidate in (
        r"C:\Program Files\nodejs\node.exe",
        "/usr/local/bin/node",
        "/opt/homebrew/bin/node",
    ):
        if os.path.isfile(candidate):
            return candidate
    return None


def has_ejs_package() -> bool:
    try:
        import yt_dlp_ejs  # noqa: F401  # type: ignore

        return True
    except Exception:
        return False


YTDLP_CMD = find_ytdlp_cmd()
FFMPEG_PATH = find_ffmpeg()
NODE_PATH = find_node()
HAS_EJS = has_ejs_package()


def detect_ytdlp_version() -> str | None:
    try:
        out = subprocess.run(
            YTDLP_CMD + ["--version"],
            capture_output=True,
            text=True,
            timeout=15,
            creationflags=CREATE_NO_WINDOW,
        )
        return out.stdout.strip() if out.returncode == 0 else None
    except Exception:
        return None


YTDLP_VERSION = detect_ytdlp_version()


def build_format_args(fmt: str) -> list[str]:
    has_ff = bool(FFMPEG_PATH)
    if fmt == "audio":
        if has_ff:
            return ["-x", "--audio-format", "mp3", "--audio-quality", "0"]
        return ["-f", "ba[ext=m4a]/ba/b"]
    if not has_ff:
        if fmt == "720":
            return ["-f", "b[ext=mp4][height<=720]/b[height<=720]/b[ext=mp4]/b"]
        return ["-f", "b[ext=mp4]/b"]
    if fmt == "best":
        return ["-f", "bv*+ba/b", "--merge-output-format", "mp4"]
    if fmt == "720":
        return [
            "-f",
            "bv*[ext=mp4][height<=720]+ba[ext=m4a]/b[ext=mp4][height<=720]/bv*[height<=720]+ba/b[height<=720]",
            "--merge-output-format",
            "mp4",
        ]
    if fmt == "mp4":
        return [
            "-f",
            "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b",
            "--merge-output-format",
            "mp4",
        ]
    # Default "1080": fast, crisp H.264/MP4 up to 1080p
    return [
        "-f",
        "bv*[ext=mp4][height<=1080]+ba[ext=m4a]/b[ext=mp4][height<=1080]/bv*[height<=1080]+ba/b[height<=1080]/bv*+ba/b",
        "--merge-output-format",
        "mp4",
    ]


def safe_subfolder(value: object) -> str:
    parts = []
    for raw in str(value or "").replace("\\", "/").split("/"):
        cleaned = "".join(c for c in raw if c.isalnum() or c in " -_.").strip(" .")
        if cleaned:
            parts.append(cleaned)
    return "/".join(parts) if parts else DEFAULT_SUBFOLDER


PCT_RE = re.compile(r"(\d+(?:\.\d+)?)%")


def cleanup_stage(job_id: str) -> None:
    with LOCK:
        stage = STAGE_DIRS.pop(job_id, None)
    if stage and stage.exists():
        shutil.rmtree(stage, ignore_errors=True)


def janitor_loop() -> None:
    while True:
        time.sleep(60)
        now = time.time()
        expired: list[str] = []
        with LOCK:
            for jid, stage in list(STAGE_DIRS.items()):
                job = JOBS.get(jid)
                finished = (job or {}).get("finished") or (job or {}).get("started") or now
                if now - float(finished) > STAGE_TTL_SECONDS:
                    expired.append(jid)
        for jid in expired:
            cleanup_stage(jid)


def run_job(job_id: str, url: str, fmt: str, subfolder: str, delivery: str) -> None:
    if delivery == "browser":
        out_dir = Path(tempfile.mkdtemp(prefix=f"vv_{job_id}_"))
        with LOCK:
            STAGE_DIRS[job_id] = out_dir
        template = str(out_dir / "%(title).120B.%(ext)s")
    else:
        out_dir = DOWNLOADS / safe_subfolder(subfolder)
        out_dir.mkdir(parents=True, exist_ok=True)
        template = str(out_dir / "%(title).150B [%(id)s].%(ext)s")

    cmd = list(YTDLP_CMD)
    if FFMPEG_PATH:
        cmd += ["--ffmpeg-location", FFMPEG_PATH]
    if NODE_PATH:
        cmd += ["--js-runtimes", f"node:{NODE_PATH}"]
        if not HAS_EJS:
            cmd += ["--remote-components", "ejs:github"]
    cmd += build_format_args(fmt)
    cmd += [
        "--no-playlist",
        "--no-part",
        "--newline",
        "--progress-template",
        "vv:%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s",
        "-o",
        template,
        "--",
        url,
    ]

    with LOCK:
        JOBS[job_id]["status"] = "downloading"

    tail: list[str] = []
    try:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            creationflags=CREATE_NO_WINDOW,
        )
        assert proc.stdout is not None
        for raw_line in proc.stdout:
            line = raw_line.strip()
            if not line:
                continue
            tail.append(line)
            if len(tail) > 40:
                tail.pop(0)
            if line.startswith("vv:"):
                parts = line[3:].split("|")
                m = PCT_RE.search(parts[0]) if parts else None
                with LOCK:
                    job = JOBS[job_id]
                    if m:
                        job["percent"] = min(100.0, float(m.group(1)))
                    if len(parts) > 1 and parts[1].strip() and "N/A" not in parts[1]:
                        job["speed"] = parts[1].strip()
                    if len(parts) > 2 and parts[2].strip() and "N/A" not in parts[2]:
                        job["eta"] = parts[2].strip()
            elif "[Merger]" in line or "[ExtractAudio]" in line or "[Fixup" in line:
                with LOCK:
                    JOBS[job_id]["status"] = "merging"
                    JOBS[job_id]["percent"] = 99.0
        rc = proc.wait()
    except Exception as exc:
        with LOCK:
            job = JOBS[job_id]
            job["status"] = "error"
            job["error"] = str(exc)
            job["finished"] = time.time()
        cleanup_stage(job_id)
        return

    if rc != 0:
        err_line = next((l for l in reversed(tail) if "ERROR:" in l), tail[-1] if tail else "yt-dlp failed")
        err_clean = err_line.replace("ERROR:", "").strip()
        with LOCK:
            job = JOBS[job_id]
            job["status"] = "error"
            job["error"] = err_clean[:280]
            job["log"] = "\n".join(tail)[-2000:]
            job["finished"] = time.time()
        cleanup_stage(job_id)
        return

    if delivery == "browser":
        files = [p for p in out_dir.iterdir() if p.is_file() and not p.name.endswith((".part", ".ytdl"))]
        files.sort(key=lambda p: p.stat().st_size, reverse=True)
        if not files:
            with LOCK:
                job = JOBS[job_id]
                job["status"] = "error"
                job["error"] = "yt-dlp finished but produced no output file."
                job["finished"] = time.time()
            cleanup_stage(job_id)
            return
        target = files[0]
        with LOCK:
            job = JOBS[job_id]
            job["status"] = "ready"
            job["percent"] = 100.0
            job["filepath"] = str(target)
            job["filename"] = target.name
            job["size"] = target.stat().st_size
            job["finished"] = time.time()
    else:
        with LOCK:
            job = JOBS[job_id]
            job["status"] = "done"
            job["percent"] = 100.0
            job["finished"] = time.time()


def public_job(job: dict) -> dict:
    return {k: v for k, v in job.items() if k != "filepath"}


class Handler(BaseHTTPRequestHandler):
    server_version = "VideoVaultHelper/" + VERSION
    protocol_version = "HTTP/1.1"

    def origin_allowed(self) -> bool:
        origin = self.headers.get("Origin")
        return origin is None or origin.startswith("chrome-extension://") or origin in ALLOWED_ORIGINS

    def cors(self) -> None:
        origin = self.headers.get("Origin")
        if origin and self.origin_allowed():
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")

    def send_json(self, code: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        self.cors()
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self.send_response(204 if self.origin_allowed() else 403)
        self.cors()
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Content-Length", "0")
        self.send_header("Connection", "close")
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/health":
            return self.send_json(
                200,
                {
                    "ok": True,
                    "name": "videovault-helper",
                    "version": VERSION,
                    "ytdlp": YTDLP_VERSION,
                    "ffmpeg": bool(FFMPEG_PATH),
                },
            )

        if path == "/jobs":
            with LOCK:
                items = [public_job(j) for j in list(JOBS.values())[-25:]]
            return self.send_json(200, {"ok": True, "jobs": items})

        if path.startswith("/jobs/"):
            job_id = path.split("/", 2)[2]
            with LOCK:
                job = JOBS.get(job_id)
                snap = public_job(job) if job else None
            if not snap:
                return self.send_json(404, {"ok": False, "error": "Job not found"})
            return self.send_json(200, {"ok": True, "job": snap})

        if path.startswith("/file/"):
            job_id = path.split("/", 2)[2]
            with LOCK:
                job = JOBS.get(job_id)
                filepath = job.get("filepath") if job else None
                filename = job.get("filename", "video.mp4") if job else "video.mp4"
            if not filepath or not os.path.isfile(filepath):
                return self.send_json(404, {"ok": False, "error": "File not ready or already claimed"})
            size = os.path.getsize(filepath)
            mime, _ = mimetypes.guess_type(filename)
            quoted = urllib.parse.quote(filename)
            self.send_response(200)
            self.send_header("Content-Type", mime or "application/octet-stream")
            self.send_header("Content-Length", str(size))
            self.send_header("Content-Disposition", f"attachment; filename*=UTF-8''{quoted}")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "close")
            self.end_headers()
            completed = False
            try:
                with open(filepath, "rb") as fh:
                    while True:
                        chunk = fh.read(256 * 1024)
                        if not chunk:
                            completed = True
                            break
                        self.wfile.write(chunk)
            except (BrokenPipeError, ConnectionResetError):
                pass
            if completed:
                with LOCK:
                    if job_id in JOBS:
                        JOBS[job_id]["status"] = "done"
                        JOBS[job_id].pop("filepath", None)
                threading.Timer(5.0, cleanup_stage, args=(job_id,)).start()
            return

        self.send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self) -> None:
        if self.path != "/download":
            return self.send_json(404, {"ok": False, "error": "Not found"})
        if not self.origin_allowed():
            return self.send_json(403, {"ok": False, "error": "Origin not allowed"})
        if "application/json" not in (self.headers.get("Content-Type") or ""):
            return self.send_json(415, {"ok": False, "error": "Content-Type must be application/json"})
        try:
            length = min(int(self.headers.get("Content-Length") or 0), 64_000)
            data = json.loads(self.rfile.read(length) or b"{}")
        except Exception:
            return self.send_json(400, {"ok": False, "error": "Invalid JSON"})

        url = str(data.get("url") or "").strip()
        if not url.startswith(("http://", "https://")):
            return self.send_json(400, {"ok": False, "error": "A http(s) url is required"})
        if YTDLP_VERSION is None:
            return self.send_json(500, {"ok": False, "error": "yt-dlp is not installed (pip install -U \"yt-dlp[default]\")"})

        fmt = str(data.get("format") or "1080")
        if fmt not in {"1080", "mp4", "best", "720", "audio"}:
            fmt = "1080"
        delivery = "browser" if data.get("delivery") == "browser" else "direct"
        subfolder = safe_subfolder(data.get("subfolder"))

        job_id = uuid.uuid4().hex[:10]
        with LOCK:
            JOBS[job_id] = {
                "id": job_id,
                "url": url,
                "title": data.get("title"),
                "format": fmt,
                "delivery": delivery,
                "status": "queued",
                "percent": 0.0,
                "started": time.time(),
            }
        threading.Thread(
            target=run_job,
            args=(job_id, url, fmt, subfolder, delivery),
            daemon=True,
        ).start()
        self.send_json(
            202,
            {
                "ok": True,
                "jobId": job_id,
                "delivery": delivery,
                "message": f"yt-dlp started (job {job_id})",
            },
        )

    def log_message(self, fmt: str, *args: object) -> None:
        pass


class IPv6Server(ThreadingHTTPServer):
    address_family = socket.AF_INET6


def start_ipv6_loopback() -> None:
    try:
        srv6 = IPv6Server(("::1", PORT), Handler)
        threading.Thread(target=srv6.serve_forever, daemon=True).start()
    except OSError:
        pass


if __name__ == "__main__":
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")
    threading.Thread(target=janitor_loop, daemon=True).start()
    start_ipv6_loopback()
    srv4 = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"[videovault] helper v{VERSION} listening on http://127.0.0.1:{PORT} & http://localhost:{PORT}")
    print(f"[videovault] yt-dlp: {YTDLP_VERSION or 'NOT FOUND'} | ffmpeg: {FFMPEG_PATH or 'NOT FOUND'} | node: {NODE_PATH or 'NOT FOUND'}")
    try:
        srv4.serve_forever()
    except KeyboardInterrupt:
        print("\n[videovault] stopped")
