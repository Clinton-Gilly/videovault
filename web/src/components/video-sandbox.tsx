"use client";

import {
  AudioLines,
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Gauge,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

type Panel = "speed" | "loop" | "audio" | "filters" | "download" | null;
type Preset = "normal" | "vocal" | "bass" | "night";

const SPEEDS = [0.5, 1, 1.25, 1.5, 2, 3, 4];
const FRAME = 1 / 30;

const PRESETS: { id: Preset; label: string }[] = [
  { id: "normal", label: "Normal" },
  { id: "vocal", label: "Vocal Boost" },
  { id: "bass", label: "Bass Boost" },
  { id: "night", label: "Night Mode" },
];

// Same tuning as the extension's AudioEngine.
const SPECS: Record<Preset, { hp: number; lowG: number; lowF: number; presG: number; presF: number; highG: number; highF: number; thr: number; ratio: number; knee: number; makeup: number }> = {
  normal: { hp: 10, lowG: 0, lowF: 120, presG: 0, presF: 3000, highG: 0, highF: 8000, thr: 0, ratio: 1, knee: 0, makeup: 1 },
  vocal: { hp: 160, lowG: -3, lowF: 150, presG: 6, presF: 2600, highG: 2, highF: 9000, thr: -20, ratio: 2.5, knee: 12, makeup: 1.15 },
  bass: { hp: 10, lowG: 9, lowF: 110, presG: 0, presF: 3000, highG: -1, highF: 8000, thr: -14, ratio: 2, knee: 10, makeup: 1 },
  night: { hp: 60, lowG: -4, lowF: 140, presG: 3, presF: 2200, highG: -8, highF: 6000, thr: -42, ratio: 12, knee: 30, makeup: 1.7 },
};

interface Graph {
  ctx: AudioContext;
  hp: BiquadFilterNode;
  low: BiquadFilterNode;
  pres: BiquadFilterNode;
  high: BiquadFilterNode;
  comp: DynamicsCompressorNode;
  makeup: GainNode;
  boost: GainNode;
  analyser: AnalyserNode;
}

interface Shot {
  url: string;
  name: string;
  w: number;
  h: number;
}

const fmt = (t: number) => {
  if (!Number.isFinite(t)) return "--:--";
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
};
const fmtMs = (t: number) => `${fmt(t)}.${String(Math.floor((t % 1) * 1000)).padStart(3, "0")}`;
const rateLabel = (r: number) => `${Number(r.toFixed(2))}x`;

export function VideoSandbox() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const graphRef = useRef<Graph | null>(null);
  const loopRef = useRef<{ a: number | null; b: number | null }>({ a: null, b: null });
  const toastTimer = useRef<number>(0);

  const [panel, setPanel] = useState<Panel>("speed");
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRateState] = useState(1);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [boost, setBoostState] = useState(100);
  const [preset, setPresetState] = useState<Preset>("normal");
  const [audioOn, setAudioOn] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [warm, setWarm] = useState(false);
  const [shots, setShots] = useState<Shot[]>([]);
  const [toast, setToast] = useState<{ text: string; tone: "info" | "error" } | null>(null);
  const [barVisible, setBarVisible] = useState(true);

  const notify = useCallback((text: string, tone: "info" | "error" = "info") => {
    setToast({ text, tone });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // Frame loop: A-B enforcement, time display and the spectrum visualiser.
  useEffect(() => {
    let raf = 0;
    const buf = new Uint8Array(64);
    const tick = () => {
      const v = videoRef.current;
      if (v) {
        const { a, b } = loopRef.current;
        if (a !== null && b !== null && (v.currentTime >= b || v.currentTime < a - 0.5)) v.currentTime = a;
        setTime(v.currentTime);
      }
      const g = graphRef.current;
      const c = canvasRef.current;
      if (c) {
        const ctx = c.getContext("2d");
        if (ctx) {
          const w = c.width;
          const h = c.height;
          ctx.clearRect(0, 0, w, h);
          const bars = 48;
          if (g) g.analyser.getByteFrequencyData(buf);
          for (let i = 0; i < bars; i++) {
            const val = g ? buf[i] / 255 : 0.06 + 0.04 * Math.sin(performance.now() / 400 + i / 3);
            const bh = Math.max(3, val * h);
            const hue = 190 + (i / bars) * 170;
            ctx.fillStyle = `hsl(${hue % 360} 90% 62%)`;
            const bw = w / bars - 3;
            ctx.beginPath();
            ctx.roundRect(i * (bw + 3), h - bh, bw, bh, 3);
            ctx.fill();
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => () => void graphRef.current?.ctx.close().catch(() => undefined), []);

  // ── playback ────────────────────────────────────────────
  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => notify("Click again to start playback.", "error"));
    else v.pause();
  };

  const setRate = (r: number) => {
    const v = videoRef.current;
    const clamped = Math.min(8, Math.max(0.25, Math.round(r * 100) / 100));
    if (v) v.playbackRate = clamped;
    setRateState(clamped);
  };

  const step = (dir: 1 | -1) => {
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    v.currentTime = Math.min(Math.max(0, v.currentTime + dir * FRAME), v.duration || Infinity);
    setTime(v.currentTime);
  };

  // ── A-B loop ────────────────────────────────────────────
  const markA = () => {
    const t = videoRef.current?.currentTime ?? 0;
    const b = loopRef.current.b !== null && loopRef.current.b <= t + 0.05 ? null : loopRef.current.b;
    loopRef.current = { a: t, b };
    setLoopA(t);
    setLoopB(b);
    notify(`Point A set at ${fmtMs(t)}`);
  };
  const markB = () => {
    const v = videoRef.current;
    if (!v) return;
    const a = loopRef.current.a ?? 0;
    if (v.currentTime <= a + 0.1) return notify("Point B must come after Point A.", "error");
    loopRef.current = { a, b: v.currentTime };
    setLoopA(a);
    setLoopB(v.currentTime);
    v.currentTime = a;
    notify(`Looping ${fmt(a)} → ${fmt(loopRef.current.b ?? 0)}`);
  };
  const clearLoop = () => {
    loopRef.current = { a: null, b: null };
    setLoopA(null);
    setLoopB(null);
    notify("Loop cleared");
  };

  // ── audio ───────────────────────────────────────────────
  const applyPreset = (g: Graph, p: Preset) => {
    const s = SPECS[p];
    const t = g.ctx.currentTime;
    const k = 0.05;
    g.hp.frequency.setTargetAtTime(s.hp, t, k);
    g.low.frequency.setTargetAtTime(s.lowF, t, k);
    g.low.gain.setTargetAtTime(s.lowG, t, k);
    g.pres.frequency.setTargetAtTime(s.presF, t, k);
    g.pres.gain.setTargetAtTime(s.presG, t, k);
    g.high.frequency.setTargetAtTime(s.highF, t, k);
    g.high.gain.setTargetAtTime(s.highG, t, k);
    g.comp.threshold.setTargetAtTime(s.thr, t, k);
    g.comp.ratio.setTargetAtTime(s.ratio, t, k);
    g.comp.knee.setTargetAtTime(s.knee, t, k);
    g.makeup.gain.setTargetAtTime(s.makeup, t, k);
  };

  const ensureGraph = (): Graph | null => {
    if (graphRef.current) {
      void graphRef.current.ctx.resume();
      return graphRef.current;
    }
    const v = videoRef.current;
    if (!v) return null;
    try {
      const ctx = new AudioContext();
      const src = ctx.createMediaElementSource(v);
      const hp = new BiquadFilterNode(ctx, { type: "highpass", Q: 0.707 });
      const low = new BiquadFilterNode(ctx, { type: "lowshelf" });
      const pres = new BiquadFilterNode(ctx, { type: "peaking", Q: 0.9 });
      const high = new BiquadFilterNode(ctx, { type: "highshelf" });
      const comp = new DynamicsCompressorNode(ctx, { attack: 0.003, release: 0.25 });
      const makeup = new GainNode(ctx);
      const boostNode = new GainNode(ctx);
      const analyser = new AnalyserNode(ctx, { fftSize: 128, smoothingTimeConstant: 0.75 });
      src.connect(hp).connect(low).connect(pres).connect(high).connect(comp).connect(makeup).connect(boostNode).connect(analyser).connect(ctx.destination);
      const g: Graph = { ctx, hp, low, pres, high, comp, makeup, boost: boostNode, analyser };
      applyPreset(g, preset);
      boostNode.gain.value = boost / 100;
      graphRef.current = g;
      setAudioOn(true);
      return g;
    } catch (err) {
      notify(`Web Audio unavailable: ${err instanceof Error ? err.message : String(err)}`, "error");
      return null;
    }
  };

  const setBoost = (pct: number) => {
    setBoostState(pct);
    const g = ensureGraph();
    if (g) g.boost.gain.setTargetAtTime(pct / 100, g.ctx.currentTime, 0.03);
  };

  const setPreset = (p: Preset) => {
    setPresetState(p);
    const g = ensureGraph();
    if (g) applyPreset(g, p);
    notify(`EQ: ${PRESETS.find((x) => x.id === p)?.label}`);
  };

  // ── screenshot ──────────────────────────────────────────
  const screenshot = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return notify("No frame available yet.", "error");
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, c.width, c.height);
    c.toBlob((blob) => {
      if (!blob) return notify("Could not encode the frame.", "error");
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const name = `videovault-frame_${fmt(v.currentTime).replace(":", "-")}_${stamp}.png`;
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      setShots((s) => [{ url, name, w: c.width, h: c.height }, ...s].slice(0, 6));
      notify(`Saved ${c.width}×${c.height} PNG`);
    }, "image/png");
  };

  // ── download demo ───────────────────────────────────────
  const downloadVideo = () => {
    const a = document.createElement("a");
    a.href = "/demo.mp4";
    a.download = "videovault-demo.mp4";
    a.click();
    notify("In the extension this calls chrome.downloads → Downloads/VideoVault");
  };

  const filter = [
    brightness !== 100 && `brightness(${brightness / 100})`,
    contrast !== 100 && `contrast(${contrast / 100})`,
    warm && "sepia(0.38) saturate(1.25) hue-rotate(-12deg) brightness(0.94)",
  ]
    .filter(Boolean)
    .join(" ");

  const pct = (t: number) => (duration ? Math.min(100, Math.max(0, (t / duration) * 100)) : 0);
  const toggle = (p: Exclude<Panel, null>) => setPanel((cur) => (cur === p ? null : p));
  const flags = {
    loop: loopA !== null && loopB !== null,
    audio: audioOn && (boost !== 100 || preset !== "normal"),
    filters: brightness !== 100 || contrast !== 100 || warm,
  };

  const pill = (active: boolean, coral = false) =>
    `rounded-full px-3 py-1 text-xs font-bold tabular-nums transition ${
      active
        ? coral
          ? "bg-gradient-to-r from-coral to-sunny text-slate-950"
          : "bg-gradient-to-r from-electric to-violet-400 text-slate-950"
        : "border border-white/15 bg-white/10 text-white/90 hover:border-white/40 hover:bg-white/20"
    }`;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      {/* PLAYER */}
      <div>
        <div className="relative overflow-hidden rounded-3xl border border-slate-200 bg-black shadow-2xl shadow-volt/20 dark:border-white/10">
          <video
            ref={videoRef}
            src="/demo.mp4"
            playsInline
            loop
            preload="auto"
            className="block aspect-video w-full bg-black"
            style={{ filter: filter || undefined }}
            onClick={togglePlay}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
            onRateChange={(e) => setRateState(e.currentTarget.playbackRate)}
          />

          {!playing && (
            <button
              type="button"
              onClick={togglePlay}
              aria-label="Play"
              className="bg-rainbow absolute left-1/2 top-1/2 flex h-20 w-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-white shadow-2xl shadow-volt/50 transition hover:scale-110"
            >
              <Play className="ml-1 h-9 w-9 fill-white" />
            </button>
          )}

          {/* FLOATING BAR (mirrors the extension overlay) */}
          {barVisible ? (
            <div className="absolute right-3 top-3 flex flex-col items-end gap-2 text-white">
              <div className="glass-dark flex items-center gap-0.5 rounded-full p-1" role="toolbar" aria-label="VideoVault controls">
                <span className="mx-1 flex h-6 w-6 items-center justify-center rounded-full bg-[conic-gradient(from_200deg,#22d3ee,#8b5cf6,#fb7185,#fbbf24,#22d3ee)]">
                  <Sparkles className="h-3 w-3" />
                </span>
                <BarBtn active={panel === "download"} onClick={() => toggle("download")} label="Download video">
                  <Download className="h-4 w-4" />
                </BarBtn>
                <BarBtn active={panel === "speed"} onClick={() => toggle("speed")} label="Playback speed">
                  <Gauge className="h-4 w-4" />
                  <b className="text-[11px] tabular-nums">{rateLabel(rate)}</b>
                </BarBtn>
                <BarBtn active={panel === "loop"} onClick={() => toggle("loop")} label="A-B loop" flag={flags.loop}>
                  <Repeat className="h-4 w-4" />
                </BarBtn>
                <button type="button" title="Screenshot frame" aria-label="Screenshot frame" onClick={screenshot} className="flex h-9 w-9 items-center justify-center rounded-full transition hover:-translate-y-px hover:bg-white/15 active:scale-95">
                  <Camera className="h-4 w-4" />
                </button>
                <BarBtn active={panel === "audio"} onClick={() => toggle("audio")} label="Volume booster & EQ" flag={flags.audio}>
                  <Volume2 className="h-4 w-4" />
                </BarBtn>
                <BarBtn active={panel === "filters"} onClick={() => toggle("filters")} label="Visual filters" flag={flags.filters}>
                  <SlidersHorizontal className="h-4 w-4" />
                </BarBtn>
                <button type="button" title="Hide overlay" aria-label="Hide overlay" onClick={() => setBarVisible(false)} className="flex h-9 w-8 items-center justify-center rounded-full text-white/80 transition hover:bg-white/15">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {panel && (
                <div key={panel} className="glass-dark w-[300px] max-w-[calc(100vw-3rem)] animate-pop rounded-2xl p-3.5 text-xs">
                  {panel === "speed" && (
                    <>
                      <PanelTitle>Playback Speed</PanelTitle>
                      <div className="flex flex-wrap gap-1.5">
                        {SPEEDS.map((s) => (
                          <button key={s} type="button" onClick={() => setRate(s)} className={pill(Math.abs(rate - s) < 0.001)}>
                            {rateLabel(s)}
                          </button>
                        ))}
                      </div>
                      <Label name="Precision 0.25x – 8x" value={rateLabel(rate)} />
                      <input className="vv-range" type="range" min={0.25} max={8} step={0.05} value={rate} onChange={(e) => setRate(+e.target.value)} />
                      <div className="mt-2 grid grid-cols-3 gap-1.5">
                        <GhostBtn onClick={() => step(-1)}>
                          <ChevronLeft className="h-3.5 w-3.5" /> -1f
                        </GhostBtn>
                        <GhostBtn onClick={() => setRate(1)}>
                          <RotateCcw className="h-3 w-3" /> 1x
                        </GhostBtn>
                        <GhostBtn onClick={() => step(1)}>
                          +1f <ChevronRight className="h-3.5 w-3.5" />
                        </GhostBtn>
                      </div>
                    </>
                  )}

                  {panel === "loop" && (
                    <>
                      <PanelTitle>A-B Section Looper</PanelTitle>
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" onClick={markA} className={pill(loopA !== null)}>
                          Set A
                        </button>
                        <button type="button" onClick={markB} className={pill(loopB !== null, true)}>
                          Set B
                        </button>
                        <button type="button" onClick={clearLoop} className={pill(false)}>
                          Clear
                        </button>
                      </div>
                      <div className="relative mt-3 h-2.5 overflow-hidden rounded-full bg-white/10">
                        {loopA !== null && (
                          <div
                            className="absolute inset-y-0 rounded-full bg-gradient-to-r from-electric via-volt to-coral shadow-[0_0_12px_rgba(139,92,246,0.8)]"
                            style={{ left: `${pct(loopA)}%`, width: `${Math.max(0.6, pct(loopB ?? time) - pct(loopA))}%`, opacity: loopB === null ? 0.45 : 1 }}
                          />
                        )}
                        <div className="absolute -inset-y-0.5 w-[3px] rounded-full bg-white shadow-[0_0_8px_#fff]" style={{ left: `${pct(time)}%` }} />
                      </div>
                      <div className="mt-1 flex justify-between font-mono text-[10px] text-white/60">
                        <span>A {loopA === null ? "--:--" : fmt(loopA)}</span>
                        <span>{fmt(time)}</span>
                        <span>B {loopB === null ? "--:--" : fmt(loopB)}</span>
                      </div>
                    </>
                  )}

                  {panel === "audio" && (
                    <>
                      <PanelTitle>Volume Booster & EQ</PanelTitle>
                      <Label name="Boost (GainNode)" value={`${boost}%`} first />
                      <input className="vv-range" type="range" min={100} max={400} step={5} value={boost} onChange={(e) => setBoost(+e.target.value)} />
                      <Label name="Equalizer preset" />
                      <div className="flex flex-wrap gap-1.5">
                        {PRESETS.map((p) => (
                          <button key={p.id} type="button" onClick={() => setPreset(p.id)} className={pill(preset === p.id)}>
                            {p.label}
                          </button>
                        ))}
                      </div>
                      <p className="mt-2 rounded-lg bg-white/5 px-2 py-1.5 text-[10.5px] text-white/65">
                        Highpass → low-shelf → presence → high-shelf → compressor → gain. Turn your volume down before hitting 400%!
                      </p>
                    </>
                  )}

                  {panel === "filters" && (
                    <>
                      <PanelTitle>Visual Filters</PanelTitle>
                      <Label name="Brightness" value={`${brightness}%`} first />
                      <input className="vv-range" type="range" min={40} max={200} step={5} value={brightness} onChange={(e) => setBrightness(+e.target.value)} />
                      <Label name="Contrast" value={`${contrast}%`} />
                      <input className="vv-range" type="range" min={40} max={200} step={5} value={contrast} onChange={(e) => setContrast(+e.target.value)} />
                      <div className="mt-3 flex gap-1.5">
                        <button type="button" onClick={() => setWarm((w) => !w)} className={pill(warm, true)}>
                          Warm Night Tint
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setBrightness(100);
                            setContrast(100);
                            setWarm(false);
                          }}
                          className={pill(false)}
                        >
                          Reset
                        </button>
                      </div>
                    </>
                  )}

                  {panel === "download" && (
                    <>
                      <PanelTitle>Smart Downloader</PanelTitle>
                      <p className="text-[11px] text-white/70">Detected source</p>
                      <p className="mt-1 truncate rounded-lg bg-black/30 px-2 py-1 font-mono text-[10px] text-cyan-200">/demo.mp4 (direct · mp4)</p>
                      <button type="button" onClick={downloadVideo} className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-br from-electric to-volt px-3 py-2 text-xs font-bold text-slate-950 transition hover:brightness-110">
                        <Download className="h-3.5 w-3.5" /> Save video
                      </button>
                      <p className="mt-2 rounded-lg bg-white/5 px-2 py-1.5 text-[10.5px] text-white/65">
                        The extension saves to <b>Downloads/VideoVault</b> silently or opens the Save-As picker, per your popup setting.
                      </p>
                    </>
                  )}
                </div>
              )}

              {toast && (
                <div
                  role="status"
                  className={`max-w-[300px] animate-pop rounded-xl px-3 py-2 text-[11.5px] font-medium ${
                    toast.tone === "error" ? "border border-coral/60 bg-rose-950/80" : "glass-dark"
                  }`}
                >
                  {toast.text}
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setBarVisible(true)}
              className="glass-dark absolute right-3 top-3 rounded-full px-3 py-1.5 text-xs font-bold text-white"
            >
              Show VideoVault bar
            </button>
          )}

          {/* simple scrubber */}
          <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 bg-gradient-to-t from-black/80 to-transparent px-4 pb-3 pt-8 text-white">
            <button type="button" onClick={togglePlay} aria-label={playing ? "Pause" : "Play"} className="transition hover:scale-110">
              {playing ? <Pause className="h-5 w-5 fill-white" /> : <Play className="h-5 w-5 fill-white" />}
            </button>
            <input
              aria-label="Seek"
              className="vv-range flex-1"
              type="range"
              min={0}
              max={duration || 0}
              step={0.01}
              value={Math.min(time, duration || 0)}
              onChange={(e) => {
                if (videoRef.current) videoRef.current.currentTime = +e.target.value;
              }}
            />
            <span className="font-mono text-xs tabular-nums">
              {fmt(time)} / {fmt(duration)}
            </span>
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500">Demo clip: “Big Buck Bunny” © Blender Foundation, CC BY 3.0, with a synthesized soundtrack. Served same-origin so Web Audio & canvas work.</p>
      </div>

      {/* TELEMETRY */}
      <aside className="space-y-4">
        <div className="glass rounded-3xl p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-extrabold">Live audio spectrum</h3>
            <AudioLines className="h-5 w-5 text-coral" />
          </div>
          <canvas ref={canvasRef} width={600} height={160} className="mt-3 h-24 w-full" />
          <p className="text-xs text-slate-500 dark:text-slate-400">{audioOn ? "Web Audio graph active." : "Move the booster or pick an EQ preset to start the Web Audio graph."}</p>
        </div>

        <div className="glass grid grid-cols-2 gap-3 rounded-3xl p-5">
          <Stat label="Speed" value={rateLabel(rate)} color="text-electric" />
          <Stat label="Boost" value={`${boost}%`} color="text-coral" />
          <Stat label="Loop" value={loopA !== null && loopB !== null ? `${fmt(loopA)}–${fmt(loopB)}` : "off"} color="text-volt" />
          <Stat label="EQ" value={PRESETS.find((p) => p.id === preset)?.label ?? ""} color="text-sunny" />
        </div>

        <div className="glass rounded-3xl p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-extrabold">Screenshots</h3>
            <button type="button" onClick={screenshot} className="bg-rainbow inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold text-white transition hover:scale-105">
              <Camera className="h-3.5 w-3.5" /> Capture
            </button>
          </div>
          {shots.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Frames you capture appear here and download as timestamped PNGs.</p>
          ) : (
            <div className="mt-3 grid grid-cols-3 gap-2">
              {shots.map((s) => (
                <a key={s.url} href={s.url} download={s.name} title={`${s.name} (${s.w}×${s.h})`} className="overflow-hidden rounded-xl border border-slate-200 transition hover:scale-105 dark:border-white/10">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.url} alt="Captured frame" className="aspect-video w-full object-cover" />
                </a>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

function PanelTitle({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.12em] text-white/60">
      <b className="bg-gradient-to-r from-electric via-volt to-coral bg-clip-text text-[13px] normal-case tracking-normal text-transparent">{children}</b>
      VideoVault
    </div>
  );
}

function Label({ name, value, first }: { name: string; value?: string; first?: boolean }) {
  return (
    <div className={`mb-1 flex items-center justify-between text-[11px] text-white/70 ${first ? "" : "mt-3"}`}>
      {name}
      {value && <output className="font-bold tabular-nums text-white">{value}</output>}
    </div>
  );
}

function GhostBtn({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/10 px-2 py-2 text-xs font-semibold transition hover:bg-white/20">
      {children}
    </button>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="rounded-2xl bg-white/50 p-3 dark:bg-white/5">
      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">{label}</p>
      <p className={`mt-1 truncate font-display text-lg font-extrabold ${color}`}>{value}</p>
    </div>
  );
}

function BarBtn({ active, onClick, label, children, flag }: { active: boolean; onClick: () => void; label: string; children: React.ReactNode; flag?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={`relative flex h-9 min-w-9 items-center justify-center gap-1 rounded-full px-2.5 text-white/90 transition hover:-translate-y-px hover:bg-white/15 active:scale-95 ${
        active ? "bg-gradient-to-br from-electric/90 to-volt/90 text-white shadow-[0_0_14px_-2px_rgba(34,211,238,0.7)]" : ""
      }`}
    >
      {children}
      {flag && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-sunny shadow-[0_0_6px_#fbbf24]" />}
    </button>
  );
}