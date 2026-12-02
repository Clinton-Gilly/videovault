import { Heart } from "lucide-react";
import { GithubIcon } from "@/components/github-icon";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { NAV, SITE } from "@/lib/site";

export function Footer() {
  return (
    <footer className="relative mt-24 border-t border-slate-200 dark:border-white/5">
      <div className="bg-rainbow absolute inset-x-0 top-0 h-px opacity-60" />
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[2fr_1fr_1fr]">
        <div>
          <div className="flex items-center gap-2.5">
            <Logo className="h-8 w-8" />
            <span className="font-display text-lg font-extrabold">VideoVault</span>
          </div>
          <p className="mt-3 max-w-md text-sm text-slate-600 dark:text-slate-400">{SITE.description}</p>
        </div>
        <div>
          <h3 className="text-xs font-bold uppercase tracking-widest text-volt">Explore</h3>
          <ul className="mt-3 space-y-2 text-sm">
            {NAV.map((n) => (
              <li key={n.href}>
                <Link href={n.href} className="text-slate-600 transition hover:text-electric dark:text-slate-400">
                  {n.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-xs font-bold uppercase tracking-widest text-coral">Project</h3>
          <ul className="mt-3 space-y-2 text-sm">
            <li>
              <a href={SITE.repo} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-slate-600 transition hover:text-electric dark:text-slate-400">
                <GithubIcon className="h-4 w-4" /> Source on GitHub
              </a>
            </li>
            <li>
              <a href={SITE.zip} className="text-slate-600 transition hover:text-electric dark:text-slate-400">
                Download extension .zip
              </a>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-slate-200 py-5 text-center text-xs text-slate-500 dark:border-white/5">
        Built with <Heart className="inline h-3 w-3 fill-coral text-coral" /> using Next.js & Tailwind CSS. Demo clip: “Big Buck Bunny” © Blender
        Foundation (CC BY 3.0). Only download content you have the right to save.
      </div>
    </footer>
  );
}
