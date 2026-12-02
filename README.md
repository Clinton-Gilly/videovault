# VideoVault 🎬

**Every video. Total control.** A Manifest V3 Chrome extension that adds a floating glassmorphic control bar to every HTML5 `<video>`, plus a colorful Next.js + Tailwind companion dashboard.

| Workspace | Stack | What it is |
| --- | --- | --- |
| [`/extension`](extension) | TypeScript · Tailwind CSS 3 · esbuild | The Chrome extension (content script overlay, service worker, popup) |
| [`/helper`](helper) | Python 3 · `yt-dlp` · `ffmpeg` | Local loopback companion server (`127.0.0.1:8765`) for YouTube/MSE streams |
| [`/web`](web) | Next.js 16 (App Router) · Tailwind CSS 4 · Lucide | Landing page, live sandbox, install guide, local helper generator |

## Extension features

- **Smart downloader** – direct `.mp4`/`.webm` sources (+ performance-timeline discovery, `blob:` fallback) via `chrome.downloads.download()`. Auto-saves to `Downloads/<subfolder>` (`saveAs: false`) or opens the OS picker (`saveAs: true`). Streaming pages can be sent to a local yt-dlp helper at `http://localhost:8765/download`.
- **Speed controller** – pills (0.5x…4x), precision slider 0.25x–8x, ±1 frame stepping (30fps).
- **A-B section looper** – mark A/B, seamless looping, progress strip, one-click clear.
- **Frame screenshot** – raw frame via offscreen `<canvas>` → timestamped PNG (falls back to cropped `captureVisibleTab` for cross-origin video).
- **Volume booster & EQ** – Web Audio `GainNode` up to 400% plus `BiquadFilterNode`/compressor presets: Normal, Vocal Boost, Bass Boost, Night Mode. Cross-origin media is detected and left untouched (Web Audio would otherwise mute it).
- **Visual filters** – brightness, contrast, warm night tint.
- **Popup** – save mode, subfolder, overlay auto-hide, helper URL test, links to the dashboard.

Videos are detected with a `MutationObserver` + `ResizeObserver` (SPA-friendly, > 250×150 px). The overlay lives in a closed Shadow DOM, uses constructable stylesheets and builds DOM without `innerHTML` – so it works on strict CSP and Trusted Types sites.

## Quick start

```bash
npm run install:all
npm run build:extension      # -> extension/dist  (Load unpacked in chrome://extensions)
npm run zip:extension        # -> extension/release/videovault-extension.zip (+ copied to web/public)
npm run dev:web              # -> http://localhost:3000
```

Load the extension: `chrome://extensions` → enable **Developer mode** → **Load unpacked** → select `extension/dist`.

## Local yt-dlp helper (optional)

Generate a single-file Python (stdlib) or Node (built-ins) helper at `/helper` on the dashboard. It binds to `127.0.0.1`, exposes `GET /health`, `GET /jobs`, `POST /download`, and only accepts requests from `chrome-extension://` origins and the dashboard.

## License

MIT. Demo clip “Big Buck Bunny” © Blender Foundation (CC BY 3.0). Only download content you have the right to save.
