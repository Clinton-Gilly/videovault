// VideoVault content script: detects large <video> elements (SPA-aware) and mounts a controller on each.
import overlayCss from '../../.build/overlay.css';
import type { VVMessage } from '../shared/messages';
import { DEFAULT_SETTINGS, getSettings, type Settings } from '../shared/settings';
import { MIN_HEIGHT, MIN_WIDTH, VideoController } from './controller';

declare global {
  interface Window {
    __videovaultLoaded?: boolean;
  }
}

(function bootstrap() {
  if (window.__videovaultLoaded) return;
  window.__videovaultLoaded = true;

  let settings: Settings = { ...DEFAULT_SETTINGS };
  const controllers = new Map<HTMLVideoElement, VideoController>();
  const observed = new WeakSet<HTMLVideoElement>();
  const pointer = { x: -1, y: -1 };
  let rafId = 0;
  let scanTimer = 0;
  let ready = false;

  // Constructable stylesheet: not subject to page style-src CSP; <style> fallback otherwise.
  let sheet: CSSStyleSheet | null = null;
  try {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(overlayCss);
  } catch {
    sheet = null;
  }
  const env = { settings: () => settings, styles: { sheet, text: overlayCss } };

  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) evaluate(entry.target as HTMLVideoElement);
  });

  function isLargeEnough(v: HTMLVideoElement): boolean {
    const r = v.getBoundingClientRect();
    return r.width > MIN_WIDTH && r.height > MIN_HEIGHT;
  }

  function evaluate(v: HTMLVideoElement): void {
    if (!settings.enabled || !v.isConnected || controllers.has(v)) return;
    if (!isLargeEnough(v)) return;
    controllers.set(v, new VideoController(v, env));
    startLoop();
  }

  function collectVideos(root: Document | ShadowRoot | Element, out: HTMLVideoElement[]): void {
    root.querySelectorAll('video').forEach((v) => out.push(v));
  }

  function scan(): void {
    scanTimer = 0;
    if (!ready || !settings.enabled) return;
    const videos: HTMLVideoElement[] = [];
    collectVideos(document, videos);
    for (const v of videos) {
      if (!observed.has(v)) {
        observed.add(v);
        resizeObserver.observe(v);
      }
      evaluate(v);
    }
  }

  function scheduleScan(delay = 120): void {
    if (scanTimer) return;
    scanTimer = window.setTimeout(scan, delay);
  }

  function loop(now: number): void {
    rafId = 0;
    for (const [video, ctrl] of controllers) {
      if (!ctrl.tick(pointer.x, pointer.y, now)) {
        ctrl.destroy();
        controllers.delete(video);
        resizeObserver.unobserve(video);
        observed.delete(video);
      }
    }
    if (controllers.size) rafId = requestAnimationFrame(loop);
  }

  function startLoop(): void {
    if (!rafId && controllers.size) rafId = requestAnimationFrame(loop);
  }

  function teardown(): void {
    for (const ctrl of controllers.values()) ctrl.destroy();
    controllers.clear();
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  // SPA support: watch for <video> nodes being added anywhere in the document.
  const mutationObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        const el = node as Element;
        if (el.tagName === 'VIDEO' || el.getElementsByTagName('video').length) {
          scheduleScan();
          return;
        }
      }
    }
  });

  document.addEventListener(
    'pointermove',
    (e) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
    },
    { passive: true, capture: true },
  );
  document.addEventListener('pointerleave', () => {
    pointer.x = -1;
    pointer.y = -1;
  });
  // Some players swap sources without DOM mutations.
  document.addEventListener('loadedmetadata', (e) => {
    if (e.target instanceof HTMLVideoElement) scheduleScan(0);
  }, true);
  window.addEventListener('yt-navigate-finish', () => scheduleScan(300));

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    const patch: Partial<Settings> = {};
    for (const [key, change] of Object.entries(changes)) (patch as Record<string, unknown>)[key] = change.newValue;
    const wasEnabled = settings.enabled;
    settings = { ...settings, ...patch };
    if (wasEnabled && !settings.enabled) teardown();
    else if (!wasEnabled && settings.enabled) scheduleScan(0);
    controllers.forEach((c) => c.onSettingsChanged());
  });

  chrome.runtime.onMessage.addListener((msg: VVMessage, _sender, sendResponse) => {
    if (msg?.type === 'vv:status' && window === window.top) {
      const count = document.querySelectorAll('video').length;
      sendResponse({ ok: true, videos: count, controlled: controllers.size, enabled: settings.enabled });
    }
    return false;
  });

  void getSettings().then((s) => {
    settings = s;
    ready = true;
    mutationObserver.observe(document.documentElement, { childList: true, subtree: true });
    scan();
  });
})();
