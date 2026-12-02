import { Lock, Server, Zap } from "lucide-react";
import type { Metadata } from "next";
import { HelperGenerator } from "@/components/helper-generator";

export const metadata: Metadata = {
  title: "Local Helper Generator",
  description: "Generate a ready-to-run Python or Node.js helper that connects VideoVault to yt-dlp on your own machine.",
};

const POINTS = [
  { icon: Server, title: "Runs on 127.0.0.1", body: "Never exposed to your network.", color: "text-electric" },
  { icon: Lock, title: "Origin allow-list", body: "Only the extension & dashboard may call it.", color: "text-volt" },
  { icon: Zap, title: "Zero dependencies", body: "Stdlib Python or built-in Node + yt-dlp.", color: "text-sunny" },
];

export default function HelperPage() {
  return (
    <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <div className="mb-10 grid gap-8 lg:grid-cols-[1.3fr_1fr] lg:items-end">
        <div className="animate-fade-up">
          <p className="text-sm font-bold uppercase tracking-[0.2em] text-coral">Optional power-up</p>
          <h1 className="mt-3 font-display text-4xl font-extrabold tracking-tight sm:text-5xl">
            Local <span className="text-gradient">yt-dlp helper</span> generator
          </h1>
          <p className="mt-4 text-lg text-slate-600 dark:text-slate-300">
            Streaming sites use segmented MSE streams that browsers can&apos;t save directly. The extension&apos;s “Local helper” button sends the
            tab URL to <code className="rounded bg-slate-200 px-1.5 py-0.5 text-base dark:bg-white/10">http://localhost:8765/download</code> — this
            script answers it with yt-dlp.
          </p>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {POINTS.map((p) => (
            <div key={p.title} className="glass rounded-2xl p-4">
              <p.icon className={`h-5 w-5 ${p.color}`} />
              <p className="mt-2 text-sm font-extrabold">{p.title}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{p.body}</p>
            </div>
          ))}
        </div>
      </div>
      <HelperGenerator />
      <p className="mt-8 text-xs text-slate-500">Respect copyright and each site&apos;s terms of service. Only download content you own or have permission to save.</p>
    </section>
  );
}
