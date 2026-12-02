import {
  ArrowRight,
  AudioLines,
  Camera,
  Download,
  FolderDown,
  Gauge,
  MonitorPlay,
  Puzzle,
  Repeat,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Volume2,
  X,
} from "lucide-react";
import Link from "next/link";
import { SITE } from "@/lib/site";

const FEATURES = [
  {
    icon: Download,
    title: "Smart Video Downloader",
    body: "Grabs direct .mp4 / .webm sources and blob fallbacks with chrome.downloads — auto-saved into Downloads/VideoVault or via the OS Save-As picker. Streaming sites? Hand the tab to your local yt-dlp helper.",
    tint: "from-electric/25 to-volt/25",
    icon_bg: "from-electric to-volt",
    span: "md:col-span-2 md:row-span-2",
    big: true,
  },
  {
    icon: Gauge,
    title: "0.25x → 8x Speed",
    body: "Quick-cycle pills, a precision slider and ±1 frame stepping at 30fps.",
    tint: "from-sunny/25 to-coral/20",
    icon_bg: "from-sunny to-coral",
    span: "",
  },
  {
    icon: Repeat,
    title: "A-B Section Looper",
    body: "Mark Point A and B, loop the exact segment with a live progress strip.",
    tint: "from-volt/25 to-coral/20",
    icon_bg: "from-volt to-coral",
    span: "",
  },
  {
    icon: Volume2,
    title: "400% Booster + EQ",
    body: "Web Audio GainNode & BiquadFilters: Normal, Vocal Boost, Bass Boost and Night Mode compression.",
    tint: "from-coral/25 to-sunny/20",
    icon_bg: "from-coral to-sunny",
    span: "md:col-span-2",
  },
  {
    icon: Camera,
    title: "Pixel-Perfect Frames",
    body: "Captures the raw <video> frame on an offscreen canvas — no player UI — as a timestamped PNG.",
    tint: "from-electric/25 to-sunny/20",
    icon_bg: "from-electric to-sunny",
    span: "",
  },
  {
    icon: SlidersHorizontal,
    title: "Visual Filters",
    body: "Live brightness, contrast and a warm night tint straight on the video element.",
    tint: "from-volt/25 to-electric/20",
    icon_bg: "from-volt to-electric",
    span: "",
  },
  {
    icon: ShieldCheck,
    title: "Private by design",
    body: "Manifest V3, bundled locally, zero remote code, zero tracking. Your settings stay in chrome.storage.",
    tint: "from-emerald-400/20 to-electric/20",
    icon_bg: "from-emerald-400 to-electric",
    span: "md:col-span-2",
  },
];

const STEPS = [
  { icon: Puzzle, title: "Load the extension", body: "Download the zip, open chrome://extensions, enable Developer Mode and Load unpacked.", href: "/setup", cta: "Install guide", color: "text-electric" },
  { icon: MonitorPlay, title: "Hover any video", body: "The glass bar appears at the top-right of every player bigger than 250×150 — even in SPAs.", href: "/sandbox", cta: "Try the sandbox", color: "text-volt" },
  { icon: Terminal, title: "Add yt-dlp (optional)", body: "Generate a one-file Python or Node helper for streaming sites, running only on your machine.", href: "/helper", cta: "Generate script", color: "text-coral" },
];

function HeroMock() {
  const buttons = [Download, Gauge, Repeat, Camera, Volume2, SlidersHorizontal];
  return (
    <div className="relative mx-auto w-full max-w-xl animate-fade-up [animation-delay:200ms]">
      <div className="bg-rainbow absolute -inset-4 rounded-[2.5rem] opacity-40 blur-2xl" />
      <div className="relative overflow-hidden rounded-[2rem] border border-white/20 bg-slate-950 shadow-2xl">
        <div className="flex items-center gap-1.5 border-b border-white/10 bg-white/5 px-4 py-3">
          <span className="h-3 w-3 rounded-full bg-coral" />
          <span className="h-3 w-3 rounded-full bg-sunny" />
          <span className="h-3 w-3 rounded-full bg-emerald-400" />
          <span className="ml-3 flex-1 truncate rounded-full bg-white/10 px-3 py-1 font-mono text-[11px] text-slate-400">https://any-site.com/watch</span>
        </div>
        <div className="relative aspect-video">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_30%,#22d3ee_0,transparent_45%),radial-gradient(circle_at_80%_20%,#8b5cf6_0,transparent_45%),radial-gradient(circle_at_60%_90%,#fb7185_0,transparent_50%),radial-gradient(circle_at_10%_90%,#fbbf24_0,transparent_40%)] opacity-80" />
          <div className="absolute inset-0 animate-blob bg-[radial-gradient(circle_at_50%_50%,rgba(255,255,255,0.18),transparent_40%)]" />
          {/* floating bar */}
          <div className="absolute right-3 top-3 flex animate-float flex-col items-end gap-2">
            <div className="glass-dark flex items-center gap-0.5 rounded-full p-1">
              <span className="mx-1 flex h-6 w-6 items-center justify-center rounded-full bg-[conic-gradient(from_200deg,#22d3ee,#8b5cf6,#fb7185,#fbbf24,#22d3ee)]">
                <Sparkles className="h-3 w-3 text-white" />
              </span>
              {buttons.map((Icon, i) => (
                <span
                  key={i}
                  className={`flex h-8 items-center justify-center gap-1 rounded-full px-2 text-white ${
                    i === 1 ? "bg-gradient-to-br from-electric to-volt shadow-[0_0_14px_-2px_rgba(34,211,238,0.7)]" : ""
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {i === 1 && <b className="text-[11px]">2x</b>}
                </span>
              ))}
              <span className="flex h-8 w-7 items-center justify-center text-white/80">
                <X className="h-3.5 w-3.5" />
              </span>
            </div>
            <div className="glass-dark w-56 rounded-2xl p-3 text-white">
              <p className="bg-gradient-to-r from-electric via-volt to-coral bg-clip-text text-[13px] font-bold text-transparent">Playback Speed</p>
              <div className="mt-2 flex flex-wrap gap-1">
                {["0.5x", "1x", "1.5x", "2x", "3x", "4x"].map((s) => (
                  <span
                    key={s}
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      s === "2x" ? "bg-gradient-to-r from-electric to-violet-400 text-slate-950" : "border border-white/15 bg-white/10"
                    }`}
                  >
                    {s}
                  </span>
                ))}
              </div>
              <div className="mt-3 h-1.5 rounded-full bg-gradient-to-r from-electric via-volt to-sunny" />
            </div>
          </div>
          {/* progress bar */}
          <div className="absolute inset-x-4 bottom-4">
            <div className="relative h-1.5 rounded-full bg-white/25">
              <div className="absolute inset-y-0 left-[22%] w-[30%] rounded-full bg-gradient-to-r from-electric via-volt to-coral shadow-[0_0_12px_rgba(139,92,246,0.9)]" />
              <div className="absolute -top-1 left-[40%] h-3.5 w-1 rounded-full bg-white" />
            </div>
          </div>
        </div>
      </div>
      <div className="glass absolute -bottom-6 -left-6 hidden animate-float-slow items-center gap-2 rounded-2xl px-4 py-3 sm:flex">
        <AudioLines className="h-5 w-5 text-coral" />
        <div>
          <p className="text-xs font-bold">Volume 400%</p>
          <p className="text-[10px] text-slate-500 dark:text-slate-400">Bass Boost preset</p>
        </div>
      </div>
      <div className="glass absolute -right-4 -top-6 hidden animate-float items-center gap-2 rounded-2xl px-4 py-3 [animation-delay:1s] sm:flex">
        <FolderDown className="h-5 w-5 text-electric" />
        <p className="text-xs font-bold">Downloads/VideoVault</p>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <>
      {/* HERO */}
      <section className="relative overflow-hidden">
        <div className="grid-bg absolute inset-0" />
        <div className="absolute -left-32 top-10 h-96 w-96 animate-blob rounded-full bg-electric/30 blur-3xl" />
        <div className="absolute -right-24 top-40 h-96 w-96 animate-blob rounded-full bg-volt/30 blur-3xl [animation-delay:-6s]" />
        <div className="absolute bottom-0 left-1/3 h-72 w-72 animate-blob rounded-full bg-coral/25 blur-3xl [animation-delay:-12s]" />

        <div className="relative mx-auto grid max-w-7xl items-center gap-16 px-4 pb-24 pt-16 sm:px-6 lg:grid-cols-2 lg:pt-24">
          <div className="animate-fade-up">
            <span className="glass inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold">
              <span className="bg-rainbow h-2 w-2 animate-pulse rounded-full" />
              Manifest V3 · Free & open source
            </span>
            <h1 className="mt-6 font-display text-5xl font-extrabold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">
              Every video.
              <br />
              <span className="text-gradient animate-pan">Total control.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg text-slate-600 dark:text-slate-300">
              VideoVault drops a glassmorphic control bar onto every HTML5 player on the web — download, speed up to 8x, loop sections, snap
              frames, boost audio to 400% and tune the picture. No accounts, no tracking.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/sandbox"
                className="bg-rainbow group inline-flex items-center gap-2 rounded-full px-6 py-3.5 text-sm font-extrabold text-white shadow-xl shadow-volt/30 transition hover:scale-[1.03] hover:shadow-volt/50"
              >
                Try the live sandbox <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
              </Link>
              <Link
                href="/setup"
                className="glass inline-flex items-center gap-2 rounded-full px-6 py-3.5 text-sm font-extrabold transition hover:scale-[1.03]"
              >
                <Puzzle className="h-4 w-4 text-volt" /> Install extension
              </Link>
            </div>
            <dl className="mt-10 grid max-w-md grid-cols-3 gap-4">
              {[
                ["8x", "max speed", "text-electric"],
                ["400%", "volume boost", "text-coral"],
                ["0", "trackers", "text-sunny"],
              ].map(([v, l, c]) => (
                <div key={l}>
                  <dt className={`font-display text-3xl font-extrabold ${c}`}>{v}</dt>
                  <dd className="text-xs font-semibold uppercase tracking-wider text-slate-500">{l}</dd>
                </div>
              ))}
            </dl>
          </div>
          <HeroMock />
        </div>
      </section>

      {/* BENTO */}
      <section id="features" className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-bold uppercase tracking-[0.2em] text-volt">Everything in one bar</p>
          <h2 className="mt-3 font-display text-4xl font-extrabold tracking-tight sm:text-5xl">
            Seven superpowers for <span className="text-gradient">every player</span>
          </h2>
        </div>
        <div className="mt-14 grid auto-rows-[minmax(190px,auto)] gap-4 md:grid-cols-4">
          {FEATURES.map((f) => (
            <article
              key={f.title}
              className={`glass group relative overflow-hidden rounded-3xl p-6 transition duration-300 hover:-translate-y-1 hover:shadow-2xl ${f.span}`}
            >
              <div className={`absolute inset-0 bg-gradient-to-br opacity-60 transition group-hover:opacity-100 ${f.tint}`} />
              <div className="relative flex h-full flex-col">
                <span className={`inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-lg ${f.icon_bg}`}>
                  <f.icon className="h-6 w-6" />
                </span>
                <h3 className={`mt-5 font-display font-extrabold tracking-tight ${f.big ? "text-3xl" : "text-xl"}`}>{f.title}</h3>
                <p className={`mt-2 text-slate-700 dark:text-slate-300 ${f.big ? "text-base" : "text-sm"}`}>{f.body}</p>
                {f.big && (
                  <div className="mt-auto pt-8">
                    <div className="rounded-2xl border border-white/40 bg-slate-950/90 p-4 font-mono text-xs text-slate-300 shadow-inner dark:border-white/10">
                      <p>
                        <span className="text-electric">chrome.downloads</span>.download({"{"}
                      </p>
                      <p className="pl-4">
                        url: <span className="text-sunny">&quot;…/clip.mp4&quot;</span>,
                      </p>
                      <p className="pl-4">
                        filename: <span className="text-sunny">&quot;VideoVault/clip.mp4&quot;</span>,
                      </p>
                      <p className="pl-4">
                        saveAs: <span className="text-coral">false</span>
                      </p>
                      <p>{"})"}</p>
                    </div>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* HOW */}
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <Link key={s.title} href={s.href} className="glass group rounded-3xl p-6 transition hover:-translate-y-1">
              <div className="flex items-center justify-between">
                <s.icon className={`h-7 w-7 ${s.color}`} />
                <span className="font-display text-5xl font-extrabold text-slate-200 dark:text-white/10">0{i + 1}</span>
              </div>
              <h3 className="mt-4 font-display text-xl font-extrabold">{s.title}</h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{s.body}</p>
              <span className={`mt-4 inline-flex items-center gap-1 text-sm font-bold ${s.color}`}>
                {s.cta} <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <div className="bg-rainbow relative overflow-hidden rounded-[2.5rem] p-10 text-white shadow-2xl shadow-volt/30 sm:p-14">
          <div className="absolute -right-10 -top-10 h-64 w-64 animate-spin-slow rounded-full border-[40px] border-white/10" />
          <div className="relative max-w-2xl">
            <h2 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">Ready to take the wheel?</h2>
            <p className="mt-4 text-lg text-white/90">Install in under a minute. Works on news sites, course platforms, social feeds and any page with a video tag.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href={SITE.zip} className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3.5 text-sm font-extrabold text-slate-950 transition hover:scale-[1.03]">
                <Download className="h-4 w-4" /> Download .zip
              </a>
              <Link href="/setup" className="inline-flex items-center gap-2 rounded-full border-2 border-white/70 px-6 py-3 text-sm font-extrabold transition hover:bg-white/10">
                Read the setup guide <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
