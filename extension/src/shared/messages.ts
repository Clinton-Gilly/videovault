// Message contracts between content script / popup and the background service worker.

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type VVMessage =
  | { type: 'vv:download'; url: string; filename: string }
  | { type: 'vv:screenshot'; filename: string; dataUrl?: string; rect?: Rect; dpr?: number }
  | { type: 'vv:companion'; pageUrl: string; title: string; mediaUrl?: string }
  | { type: 'vv:companion-ping' }
  | { type: 'vv:open-dashboard'; path?: string }
  | { type: 'vv:status' };

export interface VVResponse {
  ok: boolean;
  error?: string;
  message?: string;
  [key: string]: unknown;
}

export async function sendToBackground(msg: VVMessage): Promise<VVResponse> {
  try {
    const res = (await chrome.runtime.sendMessage(msg)) as VVResponse | undefined;
    return res ?? { ok: false, error: 'No response from background worker.' };
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err);
    if (/context invalidated/i.test(text)) {
      return { ok: false, error: 'VideoVault was updated — reload this page to reconnect.' };
    }
    return { ok: false, error: text };
  }
}
