// VideoVault background service worker (MV3).
import { DASHBOARD_URL } from '../shared/config';
import type { HelperFormat, Rect, VVMessage, VVResponse } from '../shared/messages';
import { DEFAULT_SETTINGS, getSettings, sanitizeFilename, sanitizeSubfolder } from '../shared/settings';

const claimedJobs = new Set<string>();

chrome.runtime.onInstalled.addListener(async (details) => {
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
      return sendToCompanion(msg.pageUrl, msg.title, msg.format, msg.mediaUrl);
    case 'vv:companion-job':
      return pollCompanionJob(msg.jobId, msg.title);
    case 'vv:companion-ping':
      return pingCompanion();
    case 'vv:open-dashboard':
      await chrome.tabs.create({ url: `${DASHBOARD_URL}${msg.path ?? ''}` });
      return { ok: true };
    default:
      return { ok: false, error: 'Unknown message.' };
  }
}

/** Prefer 127.0.0.1 over localhost so Windows doesn't stall on IPv6 ::1 first. */
function helperUrls(companionUrl: string, path?: string): string[] {
  try {
    const u = new URL(companionUrl);
    if (path) u.pathname = path;
    if (u.hostname === 'localhost') {
      const ipv4 = new URL(u.toString());
      ipv4.hostname = '127.0.0.1';
      return [ipv4.toString(), u.toString()];
    }
    return [u.toString()];
  } catch {
    const base = 'http://127.0.0.1:8765';
    return [path ? `${base}${path}` : `${base}/download`];
  }
}

async function fetchHelper(companionUrl: string, path: string | undefined, init: RequestInit, timeoutMs = 6000): Promise<{ res: Response; usedUrl: string }> {
  let lastErr: unknown;
  for (const candidate of helperUrls(companionUrl, path)) {
    try {
      const res = await fetch(candidate, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      return { res, usedUrl: candidate };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr ?? new Error('Helper unreachable');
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

async function sendToCompanion(pageUrl: string, title: string, format: HelperFormat = '1080', mediaUrl?: string): Promise<VVResponse> {
  const settings = await getSettings();
  try {
    const { res } = await fetchHelper(
      settings.companionUrl,
      undefined,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: pageUrl,
          title,
          mediaUrl,
          format,
          delivery: 'browser',
          subfolder: sanitizeSubfolder(settings.subfolder),
        }),
      },
      8000,
    );
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) return { ok: false, error: String(body.error ?? `Helper responded ${res.status}`) };
    return { ok: true, message: String(body.message ?? 'Download started via yt-dlp…'), ...body };
  } catch {
    return {
      ok: false,
      helperOffline: true,
      error: `Local yt-dlp helper is not running on port 8765. Click "Setup Helper" below or run helper/start-helper.bat.`,
    };
  }
}

async function pollCompanionJob(jobId: string, fallbackTitle: string): Promise<VVResponse> {
  const settings = await getSettings();
  try {
    const { res, usedUrl } = await fetchHelper(settings.companionUrl, `/jobs/${encodeURIComponent(jobId)}`, { method: 'GET' }, 5000);
    if (res.status === 404) {
      // Legacy v1.0 helper without /jobs/<id>: treat as background direct save
      return {
        ok: true,
        status: 'completed',
        percent: 100,
        message: `Downloading in background to Downloads/${sanitizeSubfolder(settings.subfolder)}`,
      };
    }
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; job?: Record<string, unknown>; error?: string };
    if (!res.ok || !body.job) {
      return { ok: false, status: 'error', error: String(body.error ?? `Helper error ${res.status}`) };
    }
    const job = body.job;
    const status = String(job.status ?? 'downloading');
    if (status === 'error') {
      return { ok: false, status: 'error', error: String(job.error ?? 'yt-dlp download failed') };
    }
    if (status === 'ready') {
      if (!claimedJobs.has(jobId)) {
        claimedJobs.add(jobId);
        const fileUrl = new URL(`/file/${encodeURIComponent(jobId)}`, usedUrl).toString();
        const folder = sanitizeSubfolder(settings.subfolder);
        const saveAs = settings.saveMode === 'ask';
        const rawName = String(job.filename || `${fallbackTitle || 'video'}.mp4`);
        const lastDot = rawName.lastIndexOf('.');
        const ext = lastDot > 0 ? rawName.slice(lastDot) : '.mp4';
        const stem = lastDot > 0 ? rawName.slice(0, lastDot) : rawName;
        const cleanFile = `${sanitizeFilename(stem, 'video')}${ext}`;
        await chrome.downloads.download({
          url: fileUrl,
          filename: `${folder}/${cleanFile}`,
          saveAs,
          conflictAction: 'uniquify',
        });
        setTimeout(() => claimedJobs.delete(jobId), 120_000);
        return {
          ok: true,
          status: 'completed',
          percent: 100,
          message: saveAs ? 'Choose where to save…' : `Saved to Downloads/${folder}/${cleanFile}`,
        };
      }
      return { ok: true, status: 'completed', percent: 100, message: 'Download completed!' };
    }
    if (status === 'done') {
      return {
        ok: true,
        status: 'completed',
        percent: 100,
        message: `Saved to Downloads/${sanitizeSubfolder(settings.subfolder)}`,
      };
    }
    return {
      ok: true,
      status,
      percent: typeof job.percent === 'number' ? job.percent : 0,
      speed: job.speed ? String(job.speed) : undefined,
      eta: job.eta ? String(job.eta) : undefined,
    };
  } catch (err) {
    return { ok: false, status: 'error', error: err instanceof Error ? err.message : 'Lost connection to helper' };
  }
}

async function pingCompanion(): Promise<VVResponse> {
  const settings = await getSettings();
  try {
    const { res } = await fetchHelper(settings.companionUrl, '/health', { method: 'GET' }, 2500);
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return res.ok ? { ok: true, ...body } : { ok: false, error: `Helper responded ${res.status}` };
  } catch {
    return { ok: false, error: 'Helper offline' };
  }
}
