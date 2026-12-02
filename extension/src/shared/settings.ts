// Shared settings + helpers used by the content script, background worker and popup.

export type SaveMode = 'auto' | 'ask';

export interface Settings {
  /** Master switch for the in-page overlay. */
  enabled: boolean;
  /** 'auto' = silently save into Downloads/<subfolder>; 'ask' = open the OS "Save as" dialog. */
  saveMode: SaveMode;
  /** Sub-folder inside Chrome's default Downloads directory. */
  subfolder: string;
  /** Hide the overlay until the pointer is over the video. */
  autoHide: boolean;
  /** Optional local yt-dlp helper endpoint. */
  companionUrl: string;
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  saveMode: 'auto',
  subfolder: 'VideoVault',
  autoHide: true,
  companionUrl: 'http://127.0.0.1:8765/download',
};

export async function getSettings(): Promise<Settings> {
  try {
    const stored = (await chrome.storage.sync.get(DEFAULT_SETTINGS as unknown as Record<string, unknown>)) as Partial<Settings>;
    return { ...DEFAULT_SETTINGS, ...stored };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  await chrome.storage.sync.set(patch);
}

/** Chrome's downloads API only accepts relative paths without reserved characters or `..` segments. */
export function sanitizeSubfolder(input: string): string {
  const cleaned = input
    .replace(/\\/g, '/')
    .split('/')
    .map((part) =>
      part
        .replace(/[<>:"|?*~\u0000-\u001f]/g, '')
        .trim()
        .replace(/^\.+|\.+$/g, ''),
    )
    .filter(Boolean)
    .join('/');
  return cleaned || DEFAULT_SETTINGS.subfolder;
}

export function sanitizeFilename(input: string, fallback = 'video'): string {
  const cleaned = input
    .replace(/[<>:"/\\|?*~\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 120)
    .trim();
  return cleaned || fallback;
}
