"use client";

import { Download, FileCode2, Radio, Terminal } from "lucide-react";
import { useMemo, useState } from "react";
import { CodeBlock, CopyButton } from "@/components/code-block";
import { FORMAT_LABELS, generateHelper, helperFilename, runInstructions, type HelperFormat, type HelperOptions } from "@/lib/helper-templates";
import { SITE } from "@/lib/site";

type Status = { state: "idle" | "checking" | "online" | "offline"; detail?: string };

export function HelperGenerator() {
  const [opts, setOpts] = useState<HelperOptions>({
    lang: "python",
    port: SITE.helperPort,
    subfolder: "VideoVault",
    format: "mp4",
    embedThumbnail: true,
    embedSubs: false,
    embedMetadata: true,
    allowPlaylists: false,
    dashboardOrigin: SITE.url,
  });
  const [status, setStatus] = useState<Status>({ state: "idle" });

  const code = useMemo(() => generateHelper(opts), [opts]);
  const filename = helperFilename(opts);
  const set = <K extends keyof HelperOptions>(key: K, value: HelperOptions[K]) => setOpts((o) => ({ ...o, [key]: value }));

  const download = () => {
    const url = URL.createObjectURL(new Blob([code], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const testConnection = async () => {
    setStatus({ state: "checking" });
    try {
      const res = await fetch(`http://127.0.0.1:${opts.port}/health`, { signal: AbortSignal.timeout(3000) });
      const body = (await res.json()) as { ytdlp?: string | null };
      setStatus({ state: "online", detail: body.ytdlp ? `yt-dlp ${body.ytdlp}` : "yt-dlp not found" });
    } catch {
      setStatus({ state: "offline", detail: "Helper not running on this machine" });
    }
  };

  const toggles: { key: "embedThumbnail" | "embedSubs" | "embedMetadata" | "allowPlaylists"; label: string }[] = [
    { key: "embedThumbnail", label: "Embed thumbnail" },
    { key: "embedMetadata", label: "Embed metadata" },
    { key: "embedSubs", label: "Embed English subtitles" },
    { key: "allowPlaylists", label: "Allow full playlists" },
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
      <div className="glass h-fit space-y-5 rounded-3xl p-6 lg:sticky lg:top-24">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-widest text-slate-500">Runtime</p>
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-slate-200/70 p-1 dark:bg-white/5">
            {(["python", "node"] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => set("lang", l)}
                className={`rounded-xl py-2.5 text-sm font-bold transition ${
                  opts.lang === l ? "bg-rainbow text-white shadow-md" : "text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                {l === "python" ? "Python 3" : "Node.js 18+"}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-bold uppercase tracking-widest text-slate-500">Port</span>
            <input
              type="number"
              min={1024}
              max={65535}
              value={opts.port}
              onChange={(e) => set("port", Math.min(65535, Math.max(1024, Number(e.target.value) || SITE.helperPort)))}
              className="w-full rounded-xl border border-slate-200 bg-white/80 px-3 py-2 font-mono text-sm outline-none focus:border-volt dark:border-white/10 dark:bg-white/5"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-bold uppercase tracking-widest text-slate-500">Subfolder</span>
            <input
              type="text"
              value={opts.subfolder}
              onChange={(e) => set("subfolder", e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-sm outline-none focus:border-volt dark:border-white/10 dark:bg-white/5"
            />
          </label>
        </div>

        <label className="block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-widest text-slate-500">Format</span>
          <select
            value={opts.format}
            onChange={(e) => set("format", e.target.value as HelperFormat)}
            className="w-full rounded-xl border border-slate-200 bg-white/80 px-3 py-2.5 text-sm outline-none focus:border-volt dark:border-white/10 dark:bg-slate-900"
          >
            {Object.entries(FORMAT_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>

        <div className="space-y-2">
          {toggles.map((t) => (
            <label key={t.key} className="flex cursor-pointer items-center justify-between rounded-xl px-1 py-1 text-sm font-semibold">
              {t.label}
              <button
                type="button"
                role="switch"
                aria-checked={opts[t.key]}
                onClick={() => set(t.key, !opts[t.key])}
                className={`relative h-6 w-11 rounded-full transition ${opts[t.key] ? "bg-gradient-to-r from-electric to-volt" : "bg-slate-300 dark:bg-slate-700"}`}
              >
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${opts[t.key] ? "left-[22px]" : "left-0.5"}`} />
              </button>
            </label>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2 pt-2">
          <button type="button" onClick={download} className="bg-rainbow inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-extrabold text-white shadow-lg shadow-volt/30 transition hover:scale-[1.02]">
            <Download className="h-4 w-4" /> Download
          </button>
          <CopyButton text={code} label="Copy script" className="justify-center rounded-2xl !bg-slate-900 py-3 !text-sm" />
        </div>

        <button
          type="button"
          onClick={testConnection}
          className="flex w-full items-center justify-between rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold transition hover:border-sunny dark:border-white/10"
        >
          <span className="inline-flex items-center gap-2">
            <Radio className="h-4 w-4 text-sunny" /> Test localhost:{opts.port}
          </span>
          <span
            className={`text-xs ${
              status.state === "online" ? "text-emerald-500" : status.state === "offline" ? "text-coral" : "text-slate-500"
            }`}
          >
            {status.state === "idle" ? "not checked" : status.state === "checking" ? "checking…" : status.detail}
          </span>
        </button>
      </div>

      <div className="min-w-0 space-y-6">
        <div>
          <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-extrabold">
            <Terminal className="h-5 w-5 text-electric" /> Run it
          </h2>
          <CodeBlock code={runInstructions(opts)} title="terminal" />
        </div>
        <div>
          <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-extrabold">
            <FileCode2 className="h-5 w-5 text-coral" /> {filename}
          </h2>
          <div className="max-h-[720px] overflow-auto rounded-2xl">
            <CodeBlock code={code} title={filename} />
          </div>
        </div>
      </div>
    </div>
  );
}
