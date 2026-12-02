// VideoVault background service worker (MV3).
import { DASHBOARD_URL } from '../shared/config';
import type { Rect, VVMessage, VVResponse } from '../shared/messages';
import { DEFAULT_SETTINGS, getSettings, sanitizeFilename, sanitizeSubfolder } from '../shared/settings';

chrome.runtime.onInstalled.addListener(async (details) => {
  // Merge defaults with anything already stored (keeps user prefs across updates).
  const stored = await chrome.storage.sync.get(null);
  await chrome.storage.sync.set({ ...DEFAULT_SETTINGS, ...stored });
  if (details.reason === chrome.runtime.OnInstalledReason.INSTALL) {
    chrome.tabs.create({ url: `${DASHBOARD_URL}/setup?installed=1` }).catch(() => undefined);
  }
});

chrome.runtime.onMessage.addListener((msg: VVMessage, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string' || !msg.type.startsWith('vv:')) return false;
  if (msg.type === 'vv:status') return false; // answered by content scripts
  handle(msg, sender)
    .then(sendResponse)
    .catch((err: unknown) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
  return true; // async response
});

async function handle(msg: VVMessage, sender: chrome.runtime.MessageSender): Promise<VVResponse> {
  switch (msg.type) {
    case 'vv:download':
      return downloadMedia(msg.url, msg.filename);
    case 'vv:screenshot':
      return saveScreenshot(msg, sender);
    case 'vv:companion':
      return sendToCompanion(msg.pageUrl, msg.title, msg.mediaUrl);
    case 'vv:companion-ping':
      return pingCompanion();
    case 'vv:open-dashboard':
      await chrome.tabs.create({ url: `${DASHBOARD_URL}${msg.path ?? ''}` });
      return { ok: true };
    default:
      return { ok: false, error: 'Unknown message.' };
  }
}

async function downloadMedia(url: string, filename: string): Promise<VVResponse> {
  if (!/^(https?:|data:)/i.test(url)) return { ok: false, error: 'Only http(s) media URLs can be saved by the downloads API.' };
  const settings = await getSettings();
  const folder = sanitizeSubfolder(settings.subfolder);
  const saveAs = settings.saveMode === 'ask';
  const id = await chrome.downloads.download({
    url,
    filename: `${folder}/${sanitizeFilename(filename)}`,
    saveAs,
    conflictAction: 'uniquify',
  });
  return {
    ok: true,
    id,
    message: saveAs ? 'Choose where to save…' : `Saving to Downloads/${folder}`,
  };
}

async function saveScreenshot(
  msg: Extract<VVMessage, { type: 'vv:screenshot' }>,
  sender: chrome.runtime.MessageSender,
): Promise<VVResponse> {
  let dataUrl = msg.dataUrl;
  if (!dataUrl) {
    // Cross-origin (tainted) video: fall back to capturing the visible tab and cropping to the video rect.
    const windowId = sender.tab?.windowId;
    if (windowId === undefined) return { ok: false, error: 'No tab to capture.' };
    const captured = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
    const isTopFrame = !sender.frameId;
    dataUrl = isTopFrame && msg.rect ? await crop(captured, msg.rect, msg.dpr ?? 1) : captured;
  }
  const settings = await getSettings();
  const folder = sanitizeSubfolder(settings.subfolder);
  const id = await chrome.downloads.download({
    url: dataUrl,
    filename: `${folder}/Screenshots/${sanitizeFilename(msg.filename, 'frame.png')}`,
    saveAs: false,
    conflictAction: 'uniquify',
  });
  return { ok: true, id, message: `Frame saved to Downloads/${folder}/Screenshots`, fallback: !msg.dataUrl };
}

async function crop(dataUrl: string, rect: Rect, dpr: number): Promise<string> {
  const blob = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(blob);
  const sx = Math.max(0, Math.round(rect.x * dpr));
  const sy = Math.max(0, Math.round(rect.y * dpr));
  const sw = Math.max(1, Math.min(bitmap.width - sx, Math.round(rect.width * dpr)));
  const sh = Math.max(1, Math.min(bitmap.height - sy, Math.round(rect.height * dpr)));
  const canvas = new OffscreenCanvas(sw, sh);
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);
  bitmap.close();
  const out = await canvas.convertToBlob({ type: 'image/png' });
  return blobToDataUrl(out);
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(binary)}`;
}

async function sendToCompanion(pageUrl: string, title: string, mediaUrl?: string): Promise<VVResponse> {
  const settings = await getSettings();
  try {
    const res = await fetch(settings.companionUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: pageUrl, title, mediaUrl, subfolder: sanitizeSubfolder(settings.subfolder) }),
      signal: AbortSignal.timeout(8000),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) return { ok: false, error: String(body.error ?? `Helper responded ${res.status}`) };
    return { ok: true, message: String(body.message ?? 'Sent to local helper (yt-dlp).'), ...body };
  } catch {
    return {
      ok: false,
      error: `Local helper not reachable at ${settings.companionUrl}. Generate one at ${DASHBOARD_URL}/helper`,
    };
  }
}

async function pingCompanion(): Promise<VVResponse> {
  const settings = await getSettings();
  try {
    const health = new URL('/health', settings.companionUrl).toString();
    const res = await fetch(health, { signal: AbortSignal.timeout(3000) });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return res.ok ? { ok: true, ...body } : { ok: false, error: `Helper responded ${res.status}` };
  } catch {
    return { ok: false, error: 'Helper offline' };
  }
}
