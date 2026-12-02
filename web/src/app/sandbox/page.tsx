import type { Metadata } from "next";
import { VideoSandbox } from "@/components/video-sandbox";

export const metadata: Metadata = {
  title: "Live Sandbox",
  description: "Test VideoVault's speed control, A-B loop, 400% Web Audio booster, EQ presets, visual filters and canvas screenshots in your browser.",
};

export default function SandboxPage() {
  return (
    <section className="relative mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <div className="absolute -left-20 top-0 -z-10 h-80 w-80 animate-blob rounded-full bg-electric/20 blur-3xl" />
      <div className="absolute right-0 top-40 -z-10 h-80 w-80 animate-blob rounded-full bg-coral/20 blur-3xl [animation-delay:-8s]" />
      <div className="mb-10 max-w-3xl animate-fade-up">
        <p className="text-sm font-bold uppercase tracking-[0.2em] text-electric">Interactive playground</p>
        <h1 className="mt-3 font-display text-4xl font-extrabold tracking-tight sm:text-5xl">
          The control bar, <span className="text-gradient">live in your browser</span>
        </h1>
        <p className="mt-4 text-lg text-slate-600 dark:text-slate-300">
          This is the exact feature set the extension injects on every site. Press play, then try the speed pills, mark an A-B loop, crank the
          Web Audio booster, switch EQ presets and snap a frame.
        </p>
      </div>
      <VideoSandbox />
    </section>
  );
}
