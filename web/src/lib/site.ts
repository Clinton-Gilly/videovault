export const SITE = {
  name: "VideoVault",
  tagline: "Every video. Total control.",
  description:
    "A free Manifest V3 Chrome extension that adds a floating glass control bar to every HTML5 video: smart downloads, 0.25–8x speed, A-B looping, frame screenshots, a 400% Web Audio booster with EQ presets and live visual filters.",
  url: "https://videovault-companion.vercel.app",
  repo: "https://github.com/Clinton-Gilly/videovault",
  zip: "/videovault-extension.zip",
  helperPort: 8765,
} as const;

export const NAV = [
  { href: "/", label: "Home" },
  { href: "/sandbox", label: "Sandbox" },
  { href: "/setup", label: "Install" },
  { href: "/helper", label: "Helper Script" },
] as const;
