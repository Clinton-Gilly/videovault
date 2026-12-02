// Generates ready-to-run local yt-dlp helper scripts (Python stdlib-only or Node built-ins only).

export type HelperLang = "python" | "node";
export type HelperFormat = "best" | "mp4" | "1080" | "720" | "audio";

export interface HelperOptions {
  lang: HelperLang;
  port: number;
  subfolder: string;
  format: HelperFormat;
  embedThumbnail: boolean;
  embedSubs: boolean;
  embedMetadata: boolean;
  allowPlaylists: boolean;
  dashboardOrigin: string;
}

export const FORMAT_LABELS: Record<HelperFormat, string> = {
  best: "Best quality (any container)",
  mp4: "Best MP4 (H.264/AAC friendly)",
  "1080": "Up to 1080p MP4 (fast & crisp)",
  "720": "Up to 720p MP4",
  audio: "Audio only (MP3)",
};

export function ytdlpArgs(o: HelperOptions): string[] {
  const args: string[] = [];
  if (o.embedThumbnail) args.push("--embed-thumbnail");
  if (o.embedSubs && o.format !== "audio") args.push("--embed-subs", "--sub-langs", "en.*");
  if (o.embedMetadata) args.push("--embed-metadata");
  args.push(o.allowPlaylists ? "--yes-playlist" : "--no-playlist");
  return args;
}

const safeSub = (s: string) => s.replace(/[^\w\- .]/g, "").trim() || "VideoVault";

export function generateHelper(o: HelperOptions): string {
  return o.lang === "python" ? python(o) : node(o);
}

export function helperFilename(o: HelperOptions): string {
  return o.lang === "python" ? "videovault_helper.py" : "videovault-helper.mjs";
}

export function runInstructions(o: HelperOptions): string {
  const file = helperFilename(o);
  const run = o.lang === "python" ? `python ${file}` : `node ${file}`;
  return `# 1. Install yt-dlp (with YouTube EJS solver) + ffmpeg
pip install -U "yt-dlp[default]" imageio-ffmpeg

# 2. Start the helper (binds 127.0.0.1:${o.port} & localhost:${o.port})
${run}

# 3. Verify health
curl http://127.0.0.1:${o.port}/health`;
}

function python(o: HelperOptions): string {
  const extraArgs = ytdlpArgs(o).map((a) => JSON.stringify(a)).join(", ");
  return `#!/usr/bin/env python3
"""
VideoVault local helper v1.1.0 — receives streaming/MSE page URLs from the VideoVault
Chrome extension and downloads them via yt-dlp + ffmpeg with live progress & browser delivery.

  GET  /health       -> status + yt-dlp & ffmpeg detection
  GET  /jobs         -> recent download jobs
  GET  /jobs/<id>    -> live progress (percent, speed, eta, status, filename)
  GET  /file/<id>    -> streams staged 'browser'-delivery file to chrome.downloads
  POST /download     -> {"url": "...", "format": "1080|mp4|best|720|audio", "delivery": "browser|direct"}
"""
import json, mimetypes, os, re, shutil, socket, subprocess, sys, tempfile, threading, time, urllib.parse, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = ${o.port}
DEFAULT_SUBFOLDER = ${JSON.stringify(safeSub(o.subfolder))}
DEFAULT_FORMAT = ${JSON.stringify(o.format)}
EXTRA_ARGS = [${extraArgs}]
DOWNLOADS = Path.home() / "Downloads"
ALLOWED_ORIGINS = {${JSON.stringify(o.dashboardOrigin)}, "http://localhost:3000", "http://127.0.0.1:3000"}
VERSION = "1.1.0"
CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)

JOBS, STAGE_DIRS = {}, {}
LOCK = threading.Lock()
PCT_RE = re.compile(r"(\\d+(?:\\.\\d+)?)%")


def find_ytdlp():
    exe = shutil.which("yt-dlp")
    if exe:
        return [exe]
    return [sys.executable, "-m", "yt_dlp"]


def find_ffmpeg():
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def find_node():
    return shutil.which("node") or (r"C:\\Program Files\\nodejs\\node.exe" if os.path.isfile(r"C:\\Program Files\\nodejs\\node.exe") else None)


YTDLP_CMD = find_ytdlp()
FFMPEG_PATH = find_ffmpeg()
NODE_PATH = find_node()


def ytdlp_version():
    try:
        out = subprocess.run(YTDLP_CMD + ["--version"], capture_output=True, text=True, timeout=15, creationflags=CREATE_NO_WINDOW)
        return out.stdout.strip() if out.returncode == 0 else None
    except Exception:
        return None


YTDLP_VERSION = ytdlp_version()


def format_args(fmt):
    has_ff = bool(FFMPEG_PATH)
    if fmt == "audio":
        return ["-x", "--audio-format", "mp3", "--audio-quality", "0"] if has_ff else ["-f", "ba[ext=m4a]/ba/b"]
    if not has_ff:
        return ["-f", "b[ext=mp4]/b"]
    if fmt == "best":
        return ["-f", "bv*+ba/b", "--merge-output-format", "mp4"]
    if fmt == "720":
        return ["-f", "bv*[ext=mp4][height<=720]+ba[ext=m4a]/b[ext=mp4][height<=720]/bv*[height<=720]+ba/b[height<=720]", "--merge-output-format", "mp4"]
    if fmt == "mp4":
        return ["-f", "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b", "--merge-output-format", "mp4"]
    return ["-f", "bv*[ext=mp4][height<=1080]+ba[ext=m4a]/b[ext=mp4][height<=1080]/bv*[height<=1080]+ba/b[height<=1080]/bv*+ba/b", "--merge-output-format", "mp4"]


def safe_subfolder(value):
    cleaned = "".join(c for c in str(value or "") if c.isalnum() or c in " -_.").strip(" .")
    return cleaned or DEFAULT_SUBFOLDER


def cleanup_stage(job_id):
    with LOCK:
        stage = STAGE_DIRS.pop(job_id, None)
    if stage and stage.exists():
        shutil.rmtree(stage, ignore_errors=True)


def run_job(job_id, url, fmt, subfolder, delivery):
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
    cmd += format_args(fmt) + EXTRA_ARGS + [
        "--no-part", "--newline",
        "--progress-template", "vv:%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s",
        "-o", template, "--", url,
    ]
    with LOCK:
        JOBS[job_id]["status"] = "downloading"
    tail = []
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace", creationflags=CREATE_NO_WINDOW)
    for raw in proc.stdout:
        line = raw.strip()
        if not line:
            continue
        tail.append(line)
        tail = tail[-30:]
        if line.startswith("vv:"):
            parts = line[3:].split("|")
            m = PCT_RE.search(parts[0]) if parts else None
            with LOCK:
                if m:
                    JOBS[job_id]["percent"] = min(100.0, float(m.group(1)))
                if len(parts) > 1 and "N/A" not in parts[1]:
                    JOBS[job_id]["speed"] = parts[1].strip()
                if len(parts) > 2 and "N/A" not in parts[2]:
                    JOBS[job_id]["eta"] = parts[2].strip()
        elif "[Merger]" in line or "[ExtractAudio]" in line:
            with LOCK:
                JOBS[job_id]["status"] = "merging"
                JOBS[job_id]["percent"] = 99.0
    rc = proc.wait()
    if rc != 0:
        err = next((l for l in reversed(tail) if "ERROR:" in l), tail[-1] if tail else "yt-dlp failed").replace("ERROR:", "").strip()
        with LOCK:
            JOBS[job_id].update({"status": "error", "error": err[:260], "finished": time.time()})
        cleanup_stage(job_id)
        return
    if delivery == "browser":
        files = sorted([p for p in out_dir.iterdir() if p.is_file()], key=lambda p: p.stat().st_size, reverse=True)
        if not files:
            with LOCK:
                JOBS[job_id].update({"status": "error", "error": "No output file produced", "finished": time.time()})
            cleanup_stage(job_id)
            return
        with LOCK:
            JOBS[job_id].update({"status": "ready", "percent": 100.0, "filepath": str(files[0]), "filename": files[0].name, "finished": time.time()})
    else:
        with LOCK:
            JOBS[job_id].update({"status": "done", "percent": 100.0, "finished": time.time()})


class Handler(BaseHTTPRequestHandler):
    server_version = "VideoVaultHelper/" + VERSION

    def origin_allowed(self):
        origin = self.headers.get("Origin")
        return origin is None or origin.startswith("chrome-extension://") or origin in ALLOWED_ORIGINS

    def cors(self):
        origin = self.headers.get("Origin")
        if origin and self.origin_allowed():
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")

    def send_json(self, code, payload):
        body = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.cors()
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204 if self.origin_allowed() else 403)
        self.cors()
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()

    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if path == "/health":
            return self.send_json(200, {"ok": True, "name": "videovault-helper", "version": VERSION, "ytdlp": YTDLP_VERSION, "ffmpeg": bool(FFMPEG_PATH)})
        if path == "/jobs":
            with LOCK:
                return self.send_json(200, {"ok": True, "jobs": [{k: v for k, v in j.items() if k != "filepath"} for j in list(JOBS.values())[-25:]]})
        if path.startswith("/jobs/"):
            jid = path.split("/", 2)[2]
            with LOCK:
                j = JOBS.get(jid)
                snap = {k: v for k, v in j.items() if k != "filepath"} if j else None
            return self.send_json(200, {"ok": True, "job": snap}) if snap else self.send_json(404, {"ok": False, "error": "Not found"})
        if path.startswith("/file/"):
            jid = path.split("/", 2)[2]
            with LOCK:
                j = JOBS.get(jid) or {}
                fp, fn = j.get("filepath"), j.get("filename", "video.mp4")
            if not fp or not os.path.isfile(fp):
                return self.send_json(404, {"ok": False, "error": "File not ready"})
            mime, _ = mimetypes.guess_type(fn)
            self.send_response(200)
            self.send_header("Content-Type", mime or "application/octet-stream")
            self.send_header("Content-Length", str(os.path.getsize(fp)))
            self.send_header("Content-Disposition", f"attachment; filename*=UTF-8''{urllib.parse.quote(fn)}")
            self.end_headers()
            with open(fp, "rb") as fh:
                shutil.copyfileobj(fh, self.wfile, 256 * 1024)
            with LOCK:
                if jid in JOBS:
                    JOBS[jid]["status"] = "done"
                    JOBS[jid].pop("filepath", None)
            threading.Timer(5.0, cleanup_stage, args=(jid,)).start()
            return
        self.send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self):
        if self.path != "/download":
            return self.send_json(404, {"ok": False, "error": "Not found"})
        if not self.origin_allowed():
            return self.send_json(403, {"ok": False, "error": "Origin not allowed"})
        try:
            length = min(int(self.headers.get("Content-Length") or 0), 64_000)
            data = json.loads(self.rfile.read(length) or b"{}")
        except Exception:
            return self.send_json(400, {"ok": False, "error": "Invalid JSON"})
        url = str(data.get("url") or "")
        if not url.startswith(("http://", "https://")):
            return self.send_json(400, {"ok": False, "error": "A http(s) url is required"})
        if YTDLP_VERSION is None:
            return self.send_json(500, {"ok": False, "error": "yt-dlp is not installed (pip install -U \\"yt-dlp[default]\\")"})
        fmt = str(data.get("format") or DEFAULT_FORMAT)
        delivery = "browser" if data.get("delivery") == "browser" else "direct"
        job_id = uuid.uuid4().hex[:10]
        with LOCK:
            JOBS[job_id] = {"id": job_id, "url": url, "title": data.get("title"), "status": "queued", "percent": 0.0, "started": time.time()}
        threading.Thread(target=run_job, args=(job_id, url, fmt, data.get("subfolder"), delivery), daemon=True).start()
        self.send_json(202, {"ok": True, "jobId": job_id, "delivery": delivery, "message": f"yt-dlp started (job {job_id})"})

    def log_message(self, fmt, *args):
        pass


class IPv6Server(ThreadingHTTPServer):
    address_family = socket.AF_INET6


if __name__ == "__main__":
    try:
        threading.Thread(target=IPv6Server(("::1", PORT), Handler).serve_forever, daemon=True).start()
    except OSError:
        pass
    print(f"[videovault] helper v{VERSION} listening on http://127.0.0.1:{PORT}  (yt-dlp: {YTDLP_VERSION or 'NOT FOUND'})")
    try:
        ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
    except KeyboardInterrupt:
        print("\\n[videovault] bye")
`;
}

function node(o: HelperOptions): string {
  const extraArgs = JSON.stringify(ytdlpArgs(o));
  return `#!/usr/bin/env node
/**
 * VideoVault local helper v1.1.0 — Node 18+, built-in modules only.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const PORT = ${o.port};
const DEFAULT_SUBFOLDER = ${JSON.stringify(safeSub(o.subfolder))};
const DEFAULT_FORMAT = ${JSON.stringify(o.format)};
const EXTRA_ARGS = ${extraArgs};
const DOWNLOADS = join(homedir(), "Downloads");
const ALLOWED_ORIGINS = new Set([${JSON.stringify(o.dashboardOrigin)}, "http://localhost:3000", "http://127.0.0.1:3000"]);
const VERSION = "1.1.0";
const jobs = new Map();

function findYtdlp() {
  for (const [bin, prefix] of [["yt-dlp", []], ["python", ["-m", "yt_dlp"]], ["python3", ["-m", "yt_dlp"]]]) {
    const r = spawnSync(bin, [...prefix, "--version"], { encoding: "utf8" });
    if (r.status === 0 && r.stdout.trim()) return { bin, prefix, version: r.stdout.trim() };
  }
  return { bin: "yt-dlp", prefix: [], version: null };
}
const YT = findYtdlp();

const safeSubfolder = (v) => String(v ?? "").replace(/[^\\w\\- .]/g, "").replace(/^[ .]+|[ .]+$/g, "") || DEFAULT_SUBFOLDER;
const originAllowed = (origin) => !origin || origin.startsWith("chrome-extension://") || ALLOWED_ORIGINS.has(origin);

function formatArgs(fmt) {
  if (fmt === "audio") return ["-x", "--audio-format", "mp3", "--audio-quality", "0"];
  if (fmt === "best") return ["-f", "bv*+ba/b", "--merge-output-format", "mp4"];
  if (fmt === "720") return ["-f", "bv*[ext=mp4][height<=720]+ba[ext=m4a]/b[ext=mp4][height<=720]/b", "--merge-output-format", "mp4"];
  return ["-f", "bv*[ext=mp4][height<=1080]+ba[ext=m4a]/b[ext=mp4][height<=1080]/b", "--merge-output-format", "mp4"];
}

function send(req, res, code, payload) {
  const origin = req.headers.origin;
  const headers = { "Content-Type": "application/json" };
  if (origin && originAllowed(origin)) Object.assign(headers, { "Access-Control-Allow-Origin": origin, Vary: "Origin" });
  res.writeHead(code, headers);
  res.end(JSON.stringify(payload));
}

function startJob(url, title, fmt, subfolder, delivery) {
  const id = randomUUID().slice(0, 10);
  const stageDir = delivery === "browser" ? join(tmpdir(), \`vv_\${id}\`) : join(DOWNLOADS, safeSubfolder(subfolder));
  mkdirSync(stageDir, { recursive: true });
  const template = join(stageDir, delivery === "browser" ? "%(title).120B.%(ext)s" : "%(title).150B [%(id)s].%(ext)s");
  const job = { id, url, title, status: "downloading", percent: 0, started: Date.now(), stageDir: delivery === "browser" ? stageDir : null };
  jobs.set(id, job);
  const args = [...YT.prefix, "--js-runtimes", \`node:\${process.execPath}\`, ...formatArgs(fmt), ...EXTRA_ARGS, "--no-part", "--newline", "--progress-template", "vv:%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s", "-o", template, "--", url];
  const child = spawn(YT.bin, args);
  let tail = "";
  const onChunk = (d) => {
    const text = String(d);
    tail = (tail + text).slice(-1500);
    for (const line of text.split(/\\r?\\n/)) {
      if (line.startsWith("vv:")) {
        const [p, sp, eta] = line.slice(3).split("|");
        const m = p && p.match(/(\\d+(?:\\.\\d+)?)%/);
        if (m) job.percent = Math.min(100, parseFloat(m[1]));
        if (sp && !sp.includes("N/A")) job.speed = sp.trim();
        if (eta && !eta.includes("N/A")) job.eta = eta.trim();
      } else if (line.includes("[Merger]") || line.includes("[ExtractAudio]")) {
        job.status = "merging";
        job.percent = 99;
      }
    }
  };
  child.stdout.on("data", onChunk);
  child.stderr.on("data", onChunk);
  child.on("close", (code) => {
    job.finished = Date.now();
    if (code !== 0) {
      job.status = "error";
      job.error = tail.trim().split(/\\r?\\n/).pop() || "yt-dlp failed";
      if (job.stageDir) rmSync(job.stageDir, { recursive: true, force: true });
      return;
    }
    if (delivery === "browser") {
      const files = readdirSync(stageDir).map((f) => ({ name: f, full: join(stageDir, f), size: statSync(join(stageDir, f)).size })).sort((a, b) => b.size - a.size);
      if (!files.length) {
        job.status = "error";
        job.error = "No output file";
        return;
      }
      job.status = "ready";
      job.percent = 100;
      job.filepath = files[0].full;
      job.filename = files[0].name;
    } else {
      job.status = "done";
      job.percent = 100;
    }
  });
  return id;
}

const handler = (req, res) => {
  const origin = req.headers.origin;
  const urlObj = new URL(req.url || "/", "http://127.0.0.1");
  if (req.method === "OPTIONS") {
    const headers = { "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Private-Network": "true" };
    if (origin && originAllowed(origin)) Object.assign(headers, { "Access-Control-Allow-Origin": origin, Vary: "Origin" });
    res.writeHead(originAllowed(origin) ? 204 : 403, headers);
    return res.end();
  }
  if (req.method === "GET" && urlObj.pathname === "/health") {
    return send(req, res, 200, { ok: true, name: "videovault-helper", version: VERSION, ytdlp: YT.version });
  }
  if (req.method === "GET" && urlObj.pathname.startsWith("/jobs/")) {
    const j = jobs.get(urlObj.pathname.slice(6));
    if (!j) return send(req, res, 404, { ok: false, error: "Not found" });
    const { filepath: _fp, stageDir: _sd, ...pub } = j;
    return send(req, res, 200, { ok: true, job: pub });
  }
  if (req.method === "GET" && urlObj.pathname.startsWith("/file/")) {
    const j = jobs.get(urlObj.pathname.slice(6));
    if (!j?.filepath || !existsSync(j.filepath)) return send(req, res, 404, { ok: false, error: "File not ready" });
    const stat = statSync(j.filepath);
    res.writeHead(200, {
      "Content-Type": j.filename.endsWith(".mp3") ? "audio/mpeg" : "video/mp4",
      "Content-Length": stat.size,
      "Content-Disposition": \`attachment; filename*=UTF-8''\${encodeURIComponent(j.filename)}\`,
    });
    const stream = createReadStream(j.filepath);
    stream.pipe(res);
    stream.on("close", () => {
      j.status = "done";
      const sd = j.stageDir;
      j.filepath = null;
      if (sd) setTimeout(() => rmSync(sd, { recursive: true, force: true }), 5000);
    });
    return;
  }
  if (req.method === "POST" && urlObj.pathname === "/download") {
    if (!originAllowed(origin)) return send(req, res, 403, { ok: false, error: "Origin not allowed" });
    let body = "";
    req.on("data", (c) => { body += c; if (body.length > 64_000) req.destroy(); });
    req.on("end", () => {
      let data;
      try { data = JSON.parse(body || "{}"); } catch { return send(req, res, 400, { ok: false, error: "Invalid JSON" }); }
      const url = String(data.url ?? "");
      if (!/^https?:\\/\\//i.test(url)) return send(req, res, 400, { ok: false, error: "A http(s) url is required" });
      if (!YT.version) return send(req, res, 500, { ok: false, error: "yt-dlp is not installed" });
      const delivery = data.delivery === "browser" ? "browser" : "direct";
      const id = startJob(url, data.title, data.format || DEFAULT_FORMAT, data.subfolder, delivery);
      send(req, res, 202, { ok: true, jobId: id, delivery, message: \`yt-dlp started (job \${id})\` });
    });
    return;
  }
  send(req, res, 404, { ok: false, error: "Not found" });
};

createServer(handler).listen(PORT, "127.0.0.1", () => {
  console.log(\`[videovault] helper v\${VERSION} listening on http://127.0.0.1:\${PORT} (yt-dlp: \${YT.version ?? "NOT FOUND"})\`);
});
try { createServer(handler).listen(PORT, "::1"); } catch {}
`;
}
