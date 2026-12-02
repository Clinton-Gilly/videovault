import { ArrowRight, Download, FolderOpen, MousePointerClick, Pin, Puzzle, ToggleRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CodeBlock, CopyButton } from "@/components/code-block";
import { GithubIcon } from "@/components/github-icon";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Install Guide",
  description: "Step-by-step guide to load the VideoVault extension in chrome://extensions with Developer Mode.",
};

const STEPS = [
  {
    icon: Download,
    color: "from-electric to-volt",
    title: "Download the extension",
    body: "Grab the pre-built zip and unzip it anywhere permanent (e.g. Documents/VideoVault). Chrome loads it from that folder, so don't delete it.",
    visual: "download",
  },
  {
    icon: Puzzle,
    color: "from-volt to-coral",
    title: "Open chrome://extensions",
    body: "Paste the address into a new tab (Chrome blocks web pages from linking to it directly). Works in Edge, Brave, Arc and Opera too.",
    visual: "url",
  },
  {
    icon: ToggleRight,
    color: "from-coral to-sunny",
    title: "Enable Developer mode",
    body: "Flip the Developer mode switch in the top-right corner of the Extensions page.",
    visual: "toggle",
  },
  {
    icon: FolderOpen,
    color: "from-sunny to-electric",
    title: "Click “Load unpacked”",
    body: "Select the unzipped folder — the one that contains manifest.json (if you built from source, that's extension/dist).",
    visual: "load",
  },
  {
    icon: Pin,
    color: "from-electric to-coral",
    title: "Pin & configure",
    body: "Pin VideoVault from the puzzle menu, then choose Auto-save to Downloads/VideoVault or Always ask (saveAs) in the popup.",
    visual: "pin",
  },
  {
    icon: MousePointerClick,
    color: "from-volt to-sunny",
    title: "Hover any video",
    body: "Open any page with a video larger than 250×150 and hover it — the glass control bar appears at the top-right corner.",
    visual: "hover",
  },
] as const;

function Visual({ kind }: { kind: (typeof STEPS)[number]["visual"] }) {
  const frame = "relative h-36 overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 p-4 text-white dark:border-white/10";
  switch (kind) {
    case "download":
      return (
        <div className={frame}>
          <div className="flex h-full items-center justify-center gap-3">
            <div className="flex h-16 w-14 flex-col items-center justify-center rounded-lg bg-gradient-to-br from-electric to-volt text-[10px] font-bold shadow-lg shadow-volt/40">
              <Download className="mb-1 h-5 w-5" /> .zip
            </div>
            <ArrowRight className="h-5 w-5 text-slate-500" />
            <div className="rounded-lg border border-white/15 bg-white/5 px-3 py-2 font-mono text-[10px] leading-relaxed text-slate-300">
              📁 VideoVault/
              <br />
              &nbsp;&nbsp;manifest.json
              <br />
              &nbsp;&nbsp;content.js · popup.html
            </div>
          </div>
        </div>
      );
    case "url":
      return (
        <div className={frame}>
          <div className="flex items-center gap-2 rounded-full bg-white/10 px-3 py-2 font-mono text-xs">
            <Puzzle className="h-3.5 w-3.5 text-electric" /> chrome://extensions
            <span className="ml-auto h-4 w-px animate-pulse bg-white" />
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 opacity-60">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-12 rounded-lg bg-white/10" />
            ))}
          </div>
        </div>
      );
    case "toggle":
      return (
        <div className={frame}>
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold">Extensions</span>
            <span className="flex items-center gap-2 text-xs">
              Developer mode
              <span className="relative h-5 w-9 rounded-full bg-gradient-to-r from-coral to-sunny">
                <span className="absolute right-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow" />
              </span>
            </span>
          </div>
          <div className="mt-6 flex gap-2">
            <span className="rounded-md border border-white/20 px-2 py-1 text-[10px]">Load unpacked</span>
            <span className="rounded-md border border-white/10 px-2 py-1 text-[10px] text-white/50">Pack extension</span>
            <span className="rounded-md border border-white/10 px-2 py-1 text-[10px] text-white/50">Update</span>
          </div>
        </div>
      );
    case "load":
      return (
        <div className={frame}>
          <span className="inline-block animate-pulse rounded-md bg-gradient-to-r from-sunny to-electric px-2.5 py-1 text-[11px] font-bold text-slate-950">Load unpacked</span>
          <div className="mt-3 rounded-xl border border-white/15 bg-white/5 p-2 font-mono text-[10px]">
            <p className="text-white/50">Select folder</p>
            <p className="mt-1 rounded bg-electric/20 px-2 py-1 text-electric">📁 VideoVault (manifest.json)</p>
          </div>
        </div>
      );
    case "pin":
      return (
        <div className={frame}>
          <div className="flex items-center justify-end gap-2">
            <span className="h-6 w-6 rounded-md bg-gradient-to-br from-electric via-volt to-coral shadow-lg" />
            <Puzzle className="h-5 w-5 text-white/70" />
          </div>
          <div className="ml-auto mt-2 w-44 rounded-xl border border-white/15 bg-white/5 p-2 text-[10px]">
            <p className="flex items-center justify-between">
              VideoVault <Pin className="h-3 w-3 fill-electric text-electric" />
            </p>
            <p className="mt-1 rounded bg-gradient-to-r from-coral to-sunny px-2 py-0.5 text-center font-bold text-slate-950">Auto-save</p>
          </div>
        </div>
      );
    case "hover":
      return (
        <div className={`${frame} bg-[radial-gradient(circle_at_30%_40%,#22d3ee55,transparent_50%),radial-gradient(circle_at_80%_70%,#fb718555,transparent_50%)]`}>
          <div className="glass-dark absolute right-3 top-3 flex animate-float gap-1 rounded-full p-1">
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className={`h-6 w-6 rounded-full ${i === 1 ? "bg-gradient-to-br from-electric to-volt" : "bg-white/15"}`} />
            ))}
          </div>
          <MousePointerClick className="absolute bottom-6 left-1/2 h-6 w-6 text-white" />
        </div>
      );
  }
}

const BUILD = `git clone ${SITE.repo}.git
cd videovault/extension
npm install
npm run build     # -> extension/dist (load this folder)
npm run zip       # -> extension/release/videovault-extension.zip`;

export default function SetupPage() {
  return (
    <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <div className="grid items-end gap-8 lg:grid-cols-[1.4fr_1fr]">
        <div className="animate-fade-up">
          <p className="text-sm font-bold uppercase tracking-[0.2em] text-volt">One-minute setup</p>
          <h1 className="mt-3 font-display text-4xl font-extrabold tracking-tight sm:text-5xl">
            Install VideoVault in <span className="text-gradient">six quick steps</span>
          </h1>
          <p className="mt-4 text-lg text-slate-600 dark:text-slate-300">
            VideoVault is distributed as an unpacked Manifest V3 extension. No store account, no tracking — just load the folder.
          </p>
        </div>
        <div className="glass flex flex-col gap-3 rounded-3xl p-5">
          <a href={SITE.zip} download className="bg-rainbow inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-4 text-sm font-extrabold text-white shadow-lg shadow-volt/30 transition hover:scale-[1.02]">
            <Download className="h-5 w-5" /> Download videovault-extension.zip
          </a>
          <div className="flex items-center justify-between rounded-2xl bg-slate-950 px-4 py-3 font-mono text-sm text-electric">
            chrome://extensions
            <CopyButton text="chrome://extensions" />
          </div>
        </div>
      </div>

      <ol className="mt-14 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s.title} className="glass group rounded-3xl p-5 transition hover:-translate-y-1" style={{ animationDelay: `${i * 80}ms` }}>
            <Visual kind={s.visual} />
            <div className="mt-5 flex items-center gap-3">
              <span className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-lg ${s.color}`}>
                <s.icon className="h-5 w-5" />
              </span>
              <span className="font-display text-sm font-extrabold text-slate-400">STEP {i + 1}</span>
            </div>
            <h2 className="mt-3 font-display text-xl font-extrabold">{s.title}</h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{s.body}</p>
          </li>
        ))}
      </ol>

      <div className="mt-16 grid gap-6 lg:grid-cols-2">
        <div>
          <h2 className="font-display text-3xl font-extrabold">Build it from source</h2>
          <p className="mt-2 text-slate-600 dark:text-slate-400">
            The extension is TypeScript + Tailwind, bundled with esbuild into plain local files — zero inline scripts, zero CSP violations. The zip
            script packages <code className="rounded bg-slate-200 px-1.5 py-0.5 text-sm dark:bg-white/10">dist/</code> for sharing.
          </p>
          <a href={SITE.repo} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-volt hover:underline">
            <GithubIcon className="h-4 w-4" /> View the repository
          </a>
        </div>
        <CodeBlock code={BUILD} title="bash" />
      </div>

      <div className="glass mt-12 flex flex-col items-start justify-between gap-4 rounded-3xl p-6 sm:flex-row sm:items-center">
        <div>
          <h3 className="font-display text-xl font-extrabold">Want streaming-site downloads?</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400">Generate the optional local yt-dlp helper — it runs only on your machine at localhost:{SITE.helperPort}.</p>
        </div>
        <Link href="/helper" className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-sunny to-coral px-5 py-3 text-sm font-extrabold text-slate-950 transition hover:scale-[1.03]">
          Helper generator <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </section>
  );
}
