// VideoVault popup: edits chrome.storage.sync settings (picked up live by every content script).
import { sendToBackground } from '../shared/messages';
import { getSettings, sanitizeSubfolder, saveSettings, type SaveMode, type Settings } from '../shared/settings';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const els = {
  enabled: $<HTMLButtonElement>('enabled'),
  autoHide: $<HTMLButtonElement>('autoHide'),
  modeAuto: $<HTMLButtonElement>('mode-auto'),
  modeAsk: $<HTMLButtonElement>('mode-ask'),
  subfolder: $<HTMLInputElement>('subfolder'),
  modeHint: $<HTMLParagraphElement>('modeHint'),
  companionUrl: $<HTMLInputElement>('companionUrl'),
  ping: $<HTMLButtonElement>('ping'),
  helperStatus: $<HTMLSpanElement>('helperStatus'),
  status: $<HTMLSpanElement>('status'),
  saved: $<HTMLParagraphElement>('saved'),
  openDashboard: $<HTMLButtonElement>('openDashboard'),
};

let settings: Settings;
let savedTimer = 0;

function flashSaved() {
  els.saved.style.opacity = '1';
  clearTimeout(savedTimer);
  savedTimer = window.setTimeout(() => (els.saved.style.opacity = '0'), 1200);
}

async function update(patch: Partial<Settings>) {
  settings = { ...settings, ...patch };
  render();
  await saveSettings(patch);
  flashSaved();
}

function render() {
  els.enabled.setAttribute('aria-checked', String(settings.enabled));
  els.autoHide.setAttribute('aria-checked', String(settings.autoHide));
  els.modeAuto.setAttribute('aria-checked', String(settings.saveMode === 'auto'));
  els.modeAsk.setAttribute('aria-checked', String(settings.saveMode === 'ask'));
  els.subfolder.disabled = false;
  els.modeHint.textContent =
    settings.saveMode === 'auto'
      ? `Files save silently to Downloads/${settings.subfolder} (saveAs: false).`
      : 'Chrome opens the OS folder picker for every download (saveAs: true). The subfolder is used as the suggested path.';
}

async function refreshTabStatus() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error();
    const res = (await chrome.tabs.sendMessage(tab.id, { type: 'vv:status' }, { frameId: 0 })) as { videos?: number } | undefined;
    const n = res?.videos ?? 0;
    els.status.textContent = n === 1 ? '1 video here' : `${n} videos here`;
    if (n > 0) els.status.className = 'rounded-full bg-gradient-to-r from-vcyan to-vviolet px-2.5 py-1 text-[10px] font-bold text-slate-950';
  } catch {
    els.status.textContent = 'idle';
  }
}

async function ping() {
  els.helperStatus.textContent = 'checking…';
  els.helperStatus.className = 'text-[10px] font-semibold text-slate-400';
  const res = await sendToBackground({ type: 'vv:companion-ping' });
  els.helperStatus.textContent = res.ok ? `online${res.ytdlp ? ` · yt-dlp ${String(res.ytdlp)}` : ''}` : 'offline';
  els.helperStatus.className = `text-[10px] font-semibold ${res.ok ? 'text-emerald-400' : 'text-rose-400'}`;
}

async function init() {
  settings = await getSettings();
  els.subfolder.value = settings.subfolder;
  els.companionUrl.value = settings.companionUrl;
  render();

  els.enabled.addEventListener('click', () => void update({ enabled: !settings.enabled }));
  els.autoHide.addEventListener('click', () => void update({ autoHide: !settings.autoHide }));
  const setMode = (saveMode: SaveMode) => () => void update({ saveMode });
  els.modeAuto.addEventListener('click', setMode('auto'));
  els.modeAsk.addEventListener('click', setMode('ask'));

  let subTimer = 0;
  els.subfolder.addEventListener('input', () => {
    clearTimeout(subTimer);
    subTimer = window.setTimeout(() => void update({ subfolder: sanitizeSubfolder(els.subfolder.value) }), 350);
  });
  els.subfolder.addEventListener('blur', () => {
    const clean = sanitizeSubfolder(els.subfolder.value);
    els.subfolder.value = clean;
    if (clean !== settings.subfolder) void update({ subfolder: clean });
  });

  els.companionUrl.addEventListener('change', () => {
    try {
      const url = new URL(els.companionUrl.value.trim());
      void update({ companionUrl: url.toString() });
    } catch {
      els.companionUrl.value = settings.companionUrl;
    }
  });
  els.ping.addEventListener('click', () => void ping());

  els.openDashboard.addEventListener('click', () => void sendToBackground({ type: 'vv:open-dashboard' }).then(() => window.close()));
  document.querySelectorAll<HTMLButtonElement>('[data-path]').forEach((btn) =>
    btn.addEventListener('click', () => void sendToBackground({ type: 'vv:open-dashboard', path: btn.dataset.path }).then(() => window.close())),
  );

  void refreshTabStatus();
  void ping();
}

void init();
