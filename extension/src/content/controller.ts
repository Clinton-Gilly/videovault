// One VideoController per detected <video>: renders the floating glass bar + feature panels.
import { sendToBackground, type HelperFormat, type VVResponse } from '../shared/messages';
import { sanitizeFilename, type Settings } from '../shared/settings';
import { AUDIO_PRESETS, AudioEngine, type AudioPreset } from './audio';
import { clamp, fileTimestamp, formatPreciseTime, formatRate, formatTime, h, icon, nextFrame } from './dom';

type PanelId = 'download' | 'speed' | 'loop' | 'audio' | 'filters';

const DL_FORMATS: { id: HelperFormat; label: string }[] = [
  { id: '1080', label: '1080p MP4' },
  { id: 'best', label: 'Best 4K' },
  { id: '720', label: '720p' },
  { id: 'audio', label: 'MP3 Audio' },
];

const MSE_HOST_RE = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com|vimeo\.com|twitch\.tv|tiktok\.com|x\.com|twitter\.com|instagram\.com|facebook\.com|reddit\.com|dailymotion\.com|bilibili\.com)$/i;

export interface ControllerEnv {
  settings(): Settings;
  styles: { sheet: CSSStyleSheet | null; text: string };
}

export const MIN_WIDTH = 250;
export const MIN_HEIGHT = 150;
const SPEED_PRESETS = [0.5, 1, 1.25, 1.5, 2, 3, 4];
const FRAME_STEP = 1 / 30;
const LINGER_MS = 1800;
const MEDIA_EXT = /\.(mp4|webm|m4v|mov|mkv|ogv|ogg)(?:[?#]|$)/i;

export class VideoController {
  readonly host: HTMLElement;
  private readonly root: HTMLDivElement;
  private readonly panels = new Map<PanelId, HTMLDivElement>();
  private readonly buttons = new Map<PanelId, HTMLButtonElement>();
  private openPanel: PanelId | null = null;
  private dismissed = false;
  private hostHovered = false;
  private lastActivity = 0;
  private visible = false;
  private lastTransform = '';
  private toastTimer = 0;
  private readonly disposers: (() => void)[] = [];

  // feature state
  private loopA: number | null = null;
  private loopB: number | null = null;
  private brightness = 100;
  private contrast = 100;
  private warm = false;
  private readonly originalFilter: string;
  private readonly originalFilterPriority: string;
  private readonly audio: AudioEngine;

  // element refs
  private rateLabel!: HTMLSpanElement;
  private rateOutput!: HTMLOutputElement;
  private rateSlider!: HTMLInputElement;
  private ratePills: HTMLButtonElement[] = [];
  private loopABtn!: HTMLButtonElement;
  private loopBBtn!: HTMLButtonElement;
  private loopRegion!: HTMLDivElement;
  private loopHead!: HTMLDivElement;
  private loopTimes!: HTMLDivElement;
  private boostSlider!: HTMLInputElement;
  private boostOutput!: HTMLOutputElement;
  private presetPills: HTMLButtonElement[] = [];
  private audioWarn!: HTMLDivElement;
  private brightnessSlider!: HTMLInputElement;
  private brightnessOutput!: HTMLOutputElement;
  private contrastSlider!: HTMLInputElement;
  private contrastOutput!: HTMLOutputElement;
  private warmPill!: HTMLButtonElement;
  private saveModeNote!: HTMLDivElement;
  private srcLabel!: HTMLDivElement;
  private helperBadge!: HTMLButtonElement;
  private formatPills: HTMLButtonElement[] = [];
  private dlFormat: HelperFormat = '1080';
  private dlProgressWrap!: HTMLDivElement;
  private dlProgressFill!: HTMLDivElement;
  private dlProgressText!: HTMLDivElement;
  private dlSetupBtn!: HTMLButtonElement;
  private dlBusy = false;
  private dlTimer = 0;
  private toastEl!: HTMLDivElement;

  constructor(
    readonly video: HTMLVideoElement,
    private readonly env: ControllerEnv,
  ) {
    this.audio = AudioEngine.for(video);
    this.originalFilter = video.style.getPropertyValue('filter');
    this.originalFilterPriority = video.style.getPropertyPriority('filter');

    this.host = document.createElement('videovault-overlay');
    this.host.setAttribute('data-videovault', '');
    const shadow = this.host.attachShadow({ mode: 'closed' });
    if (env.styles.sheet) shadow.adoptedStyleSheets = [env.styles.sheet];
    else shadow.append(h('style', {}, env.styles.text));

    this.root = h('div', { class: 'vv-root', 'data-visible': 'false' });
    this.root.append(this.buildBar(), ...this.buildPanels(), this.buildToast());
    shadow.append(this.root);

    // Keep clicks/keys inside the overlay from reaching the player (play/pause toggles, shortcuts).
    for (const type of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'keydown', 'keyup', 'keypress', 'wheel', 'contextmenu']) {
      const stop = (e: Event) => {
        e.stopPropagation();
        this.touch();
      };
      this.host.addEventListener(type, stop);
    }
    this.root.addEventListener('pointerenter', () => (this.hostHovered = true));
    this.root.addEventListener('pointerleave', () => {
      this.hostHovered = false;
      this.touch();
    });

    this.listen(video, 'ratechange', () => this.syncRate());
    this.listen(video, 'ended', () => this.onEnded());
    this.listen(video, 'loadedmetadata', () => this.syncAll());
    this.listen(video, 'emptied', () => this.clearLoop(false));

    document.documentElement.append(this.host);
    this.syncAll();
  }

  // ───────────────────────────── lifecycle ─────────────────────────────

  destroy(): void {
    this.disposers.forEach((d) => d());
    this.disposers.length = 0;
    window.clearTimeout(this.toastTimer);
    window.clearTimeout(this.dlTimer);
    this.dlBusy = false;
    this.restoreFilter();
    this.host.remove();
  }

  onSettingsChanged(): void {
    this.syncSaveMode();
  }

  /** Called every animation frame by the scanner. Returns false when the video is gone. */
  tick(pointerX: number, pointerY: number, now: number): boolean {
    const v = this.video;
    if (!v.isConnected) return false;

    this.enforceLoop();

    const fsEl = document.fullscreenElement;
    // In element fullscreen, only the fullscreen subtree renders — move the overlay into it.
    const desiredParent = fsEl && fsEl !== v && fsEl.contains(v) ? fsEl : document.documentElement;
    if (this.host.parentNode !== desiredParent) desiredParent.append(this.host);

    const r = v.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const eligible =
      !this.dismissed &&
      fsEl !== v &&
      r.width > MIN_WIDTH &&
      r.height > MIN_HEIGHT &&
      r.bottom > 40 &&
      r.top < vh - 40 &&
      r.right > 40 &&
      r.left < vw - 40;

    const inside = pointerX >= r.left && pointerX <= r.right && pointerY >= r.top && pointerY <= r.bottom;
    if (inside || this.hostHovered || this.dlBusy) this.lastActivity = now;
    const autoHide = this.env.settings().autoHide;
    const show = eligible && (!autoHide || now - this.lastActivity < LINGER_MS);

    if (show !== this.visible) {
      this.visible = show;
      this.root.dataset.visible = String(show);
    }
    if (eligible) {
      const x = Math.round(Math.min(r.right, vw) - 10);
      const y = Math.round(Math.max(r.top, 0) + 10);
      const transform = `translate3d(${x}px, ${y}px, 0)`;
      if (transform !== this.lastTransform) {
        this.lastTransform = transform;
        this.host.style.setProperty('transform', transform, 'important');
      }
    }
    if (this.visible && this.openPanel === 'loop') this.syncLoopVisuals();
    return true;
  }

  private touch(): void {
    this.lastActivity = performance.now();
  }

  private listen<K extends keyof HTMLVideoElementEventMap>(target: HTMLVideoElement, type: K, fn: () => void): void {
    target.addEventListener(type, fn);
    this.disposers.push(() => target.removeEventListener(type, fn));
  }

  // ───────────────────────────── UI construction ─────────────────────────────

  private barButton(id: PanelId, title: string, ...content: (Node | string)[]): HTMLButtonElement {
    const btn = h('button', { class: 'vv-btn', title, 'aria-label': title, type: 'button', onclick: () => this.togglePanel(id) }, ...content);
    this.buttons.set(id, btn);
    return btn;
  }

  private buildBar(): HTMLDivElement {
    this.rateLabel = h('span', { class: 'vv-rate' }, '1x');
    return h(
      'div',
      { class: 'vv-bar', role: 'toolbar', 'aria-label': 'VideoVault controls' },
      h('span', { class: 'vv-brand', title: 'VideoVault' }, icon('sparkles', 13)),
      this.barButton('download', 'Download video', icon('download')),
      this.barButton('speed', 'Playback speed', icon('gauge'), this.rateLabel),
      this.barButton('loop', 'A-B loop', icon('repeat')),
      h('button', { class: 'vv-btn', type: 'button', title: 'Screenshot frame (PNG)', 'aria-label': 'Screenshot frame', onclick: () => void this.screenshot() }, icon('camera')),
      this.barButton('audio', 'Volume booster & EQ', icon('volume')),
      this.barButton('filters', 'Visual filters', icon('sun')),
      h('button', { class: 'vv-btn', type: 'button', title: 'Hide on this video', 'aria-label': 'Hide overlay', onclick: () => this.dismiss() }, icon('x', 14)),
    );
  }

  private panel(id: PanelId, title: string, ...children: Node[]): HTMLDivElement {
    const el = h('div', { class: 'vv-panel', hidden: true, role: 'dialog', 'aria-label': title }, h('div', { class: 'vv-title' }, h('b', {}, title), h('span', {}, 'VideoVault')), ...children);
    this.panels.set(id, el);
    return el;
  }

  private slider(min: number, max: number, step: number, value: number, onInput: (v: number) => void): HTMLInputElement {
    const input = h('input', { class: 'vv-range', type: 'range', min, max, step, value });
    input.addEventListener('input', () => onInput(parseFloat(input.value)));
    return input;
  }

  private buildPanels(): HTMLDivElement[] {
    // Download
    this.srcLabel = h('div', { class: 'vv-src' }, '…');
    this.helperBadge = h(
      'button',
      {
        class: 'vv-badge',
        type: 'button',
        title: 'Check or configure local yt-dlp helper',
        onclick: () => void this.checkHelperOrOpenSetup(),
      },
      '● Checking…',
    );
    this.formatPills = DL_FORMATS.map((f) =>
      h(
        'button',
        {
          class: 'vv-pill',
          type: 'button',
          'data-active': String(f.id === this.dlFormat),
          onclick: () => this.setDlFormat(f.id),
        },
        f.label,
      ),
    );
    this.dlProgressFill = h('div', { class: 'vv-dl-fill', style: 'width:4%' });
    this.dlProgressText = h('div', { style: 'margin-top:5px;font-size:10.5px;color:rgba(255,255,255,0.85)' }, 'Starting…');
    this.dlProgressWrap = h(
      'div',
      { class: 'vv-dl-bar', hidden: true },
      h('div', { style: 'height:8px;border-radius:999px;background:rgba(255,255,255,0.12);overflow:hidden' }, this.dlProgressFill),
      this.dlProgressText,
    );
    this.dlSetupBtn = h(
      'button',
      {
        class: 'vv-action vv-alt',
        type: 'button',
        hidden: true,
        style: 'margin-top:8px;width:100%',
        onclick: () => void sendToBackground({ type: 'vv:open-dashboard', path: '/helper' }),
      },
      icon('server', 14),
      'Open Local Helper Setup Guide',
    );
    this.saveModeNote = h('div', { class: 'vv-note' });
    const download = this.panel(
      'download',
      'Smart Downloader',
      h('div', { class: 'vv-label', style: 'margin-top:0' }, h('span', {}, 'Detected source'), this.helperBadge),
      this.srcLabel,
      h('div', { class: 'vv-label' }, 'Quality / format'),
      h('div', { class: 'vv-row' }, ...this.formatPills),
      h(
        'div',
        { class: 'vv-row', style: 'margin-top:10px' },
        h('button', { class: 'vv-action', type: 'button', onclick: () => void this.download() }, icon('download', 14), 'Save video'),
        h('button', { class: 'vv-action vv-alt', type: 'button', title: 'Force download via local yt-dlp helper', onclick: () => void this.sendToHelper() }, icon('server', 14), 'yt-dlp'),
      ),
      this.dlProgressWrap,
      this.dlSetupBtn,
      this.saveModeNote,
    );

    // Speed
    this.rateOutput = h('output', {}, '1x');
    this.rateSlider = this.slider(0.25, 8, 0.05, 1, (v) => this.setRate(v));
    this.ratePills = SPEED_PRESETS.map((r) => h('button', { class: 'vv-pill', type: 'button', onclick: () => this.setRate(r) }, formatRate(r)));
    const speed = this.panel(
      'speed',
      'Playback Speed',
      h('div', { class: 'vv-row' }, ...this.ratePills),
      h('div', { class: 'vv-label' }, 'Precision 0.25x – 8x', this.rateOutput),
      this.rateSlider,
      h(
        'div',
        { class: 'vv-row', style: 'margin-top:8px' },
        h('button', { class: 'vv-action vv-ghost', type: 'button', title: 'Previous frame (30fps)', onclick: () => this.stepFrame(-1) }, icon('chevronLeft', 14), '-1f'),
        h('button', { class: 'vv-action vv-ghost', type: 'button', title: 'Reset to 1x', onclick: () => this.setRate(1) }, icon('rotate', 13), '1x'),
        h('button', { class: 'vv-action vv-ghost', type: 'button', title: 'Next frame (30fps)', onclick: () => this.stepFrame(1) }, '+1f', icon('chevronRight', 14)),
      ),
    );

    // Loop
    this.loopABtn = h('button', { class: 'vv-pill', type: 'button', onclick: () => this.setLoopPoint('a') }, 'Set A');
    this.loopBBtn = h('button', { class: 'vv-pill vv-coral', type: 'button', onclick: () => this.setLoopPoint('b') }, 'Set B');
    this.loopRegion = h('div', { class: 'vv-region', style: 'left:0;width:0' });
    this.loopHead = h('div', { class: 'vv-head', style: 'left:0' });
    this.loopTimes = h('div', { class: 'vv-times' }, h('span', {}, 'A --:--'), h('span', {}, '--:--'), h('span', {}, 'B --:--'));
    const loop = this.panel(
      'loop',
      'A-B Section Looper',
      h('div', { class: 'vv-row' }, this.loopABtn, this.loopBBtn, h('button', { class: 'vv-pill', type: 'button', onclick: () => this.clearLoop(true) }, 'Clear')),
      h('div', { class: 'vv-track' }, this.loopRegion, this.loopHead),
      this.loopTimes,
      h('div', { class: 'vv-note' }, 'Set A at the start of the segment and B at the end — playback loops seamlessly between them.'),
    );

    // Audio
    this.boostOutput = h('output', {}, '100%');
    this.boostSlider = this.slider(100, 400, 5, 100, (v) => this.setBoost(v));
    this.presetPills = AUDIO_PRESETS.map((p) => h('button', { class: 'vv-pill', type: 'button', 'data-preset': p.id, onclick: () => this.setPreset(p.id) }, p.label));
    this.audioWarn = h('div', { class: 'vv-warn', hidden: true });
    const audio = this.panel(
      'audio',
      'Volume Booster & EQ',
      h('div', { class: 'vv-label', style: 'margin-top:0' }, 'Boost (Web Audio gain)', this.boostOutput),
      this.boostSlider,
      h('div', { class: 'vv-label' }, 'Equalizer preset'),
      h('div', { class: 'vv-row' }, ...this.presetPills),
      this.audioWarn,
    );

    // Filters
    this.brightnessOutput = h('output', {}, '100%');
    this.contrastOutput = h('output', {}, '100%');
    this.brightnessSlider = this.slider(40, 200, 5, 100, (v) => {
      this.brightness = v;
      this.applyFilter();
    });
    this.contrastSlider = this.slider(40, 200, 5, 100, (v) => {
      this.contrast = v;
      this.applyFilter();
    });
    this.warmPill = h('button', { class: 'vv-pill vv-coral', type: 'button', onclick: () => this.toggleWarm() }, 'Warm Night Tint');
    const filters = this.panel(
      'filters',
      'Visual Filters',
      h('div', { class: 'vv-label', style: 'margin-top:0' }, 'Brightness', this.brightnessOutput),
      this.brightnessSlider,
      h('div', { class: 'vv-label' }, 'Contrast', this.contrastOutput),
      this.contrastSlider,
      h('div', { class: 'vv-row', style: 'margin-top:10px' }, this.warmPill, h('button', { class: 'vv-pill', type: 'button', onclick: () => this.resetFilters() }, 'Reset')),
    );

    return [download, speed, loop, audio, filters];
  }

  private buildToast(): HTMLDivElement {
    this.toastEl = h('div', { class: 'vv-toast', hidden: true, role: 'status', 'aria-live': 'polite' });
    return this.toastEl;
  }

  private togglePanel(id: PanelId): void {
    this.openPanel = this.openPanel === id ? null : id;
    for (const [pid, el] of this.panels) el.hidden = pid !== this.openPanel;
    for (const [pid, btn] of this.buttons) btn.dataset.active = String(pid === this.openPanel);
    if (this.openPanel === 'download') this.syncDownload();
    if (this.openPanel === 'audio') this.syncAudio();
    if (this.openPanel === 'loop') this.syncLoopVisuals();
  }

  private dismiss(): void {
    this.dismissed = true;
    this.visible = false;
    this.root.dataset.visible = 'false';
  }

  private toast(text: string, tone: 'info' | 'error' = 'info'): void {
    this.toastEl.textContent = text;
    this.toastEl.dataset.tone = tone;
    this.toastEl.hidden = false;
    this.touch();
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (this.toastEl.hidden = true), tone === 'error' ? 5200 : 2800);
  }

  private report(res: VVResponse, success: string): void {
    if (res.ok) this.toast(String(res.message ?? success));
    else this.toast(res.error ?? 'Something went wrong.', 'error');
  }

  private syncAll(): void {
    this.syncRate();
    this.syncSaveMode();
    this.syncFilterUI();
    this.syncAudio();
  }

  // ───────────────────────────── 1. downloader ─────────────────────────────

  private mediaCandidates(): string[] {
    const v = this.video;
    const out: string[] = [];
    const push = (u?: string | null) => {
      if (u && !out.includes(u)) out.push(u);
    };
    push(v.currentSrc);
    push(v.src);
    v.querySelectorAll('source').forEach((s) => push(s.src));
    return out;
  }

  /** Best direct (http/https) URL, else performance-timeline media files, else blob:. */
  private resolveSource(): { url: string | null; kind: 'direct' | 'blob' | 'none' } {
    const candidates = this.mediaCandidates();
    const direct = candidates.find((u) => /^https?:/i.test(u) && !/\.m3u8|\.mpd/i.test(u));
    if (direct) return { url: direct, kind: 'direct' };
    try {
      const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const media = entries.filter((e) => MEDIA_EXT.test(e.name) && /^https?:/i.test(e.name)).map((e) => e.name);
      if (media.length) return { url: media[media.length - 1], kind: 'direct' };
    } catch {
      /* noop */
    }
    const blob = candidates.find((u) => u.startsWith('blob:'));
    if (blob) return { url: blob, kind: 'blob' };
    return { url: null, kind: 'none' };
  }

  private baseName(): string {
    return sanitizeFilename(document.title || location.hostname, 'video');
  }

  private extensionFor(url: string): string {
    try {
      const m = new URL(url).pathname.match(MEDIA_EXT);
      if (m) return m[1].toLowerCase();
    } catch {
      /* noop */
    }
    return 'mp4';
  }

  private setDlFormat(fmt: HelperFormat): void {
    this.dlFormat = fmt;
    this.formatPills.forEach((p, i) => (p.dataset.active = String(DL_FORMATS[i].id === fmt)));
  }

  private async refreshHelperBadge(): Promise<boolean> {
    const res = await sendToBackground({ type: 'vv:companion-ping' });
    if (res.ok) {
      this.helperBadge.dataset.state = 'online';
      this.helperBadge.textContent = '● Helper ready';
      this.dlSetupBtn.hidden = true;
      return true;
    }
    this.helperBadge.dataset.state = 'offline';
    this.helperBadge.textContent = '● Helper offline';
    return false;
  }

  private async checkHelperOrOpenSetup(): Promise<void> {
    const online = await this.refreshHelperBadge();
    if (online) this.toast('Local yt-dlp helper is online and ready!');
    else void sendToBackground({ type: 'vv:open-dashboard', path: '/helper' });
  }

  private syncDownload(): void {
    const { url, kind } = this.resolveSource();
    if (kind === 'direct') {
      this.srcLabel.textContent = url ?? '';
    } else if (kind === 'blob') {
      this.srcLabel.textContent = `Adaptive stream (${location.hostname}) · auto yt-dlp`;
    } else {
      this.srcLabel.textContent = 'Stream source · handled via yt-dlp';
    }
    this.srcLabel.title = url ?? location.href;
    void this.refreshHelperBadge();
  }

  private syncSaveMode(): void {
    const s = this.env.settings();
    this.saveModeNote.textContent =
      s.saveMode === 'ask' ? 'Save mode: always ask where to save (OS dialog).' : `Save mode: auto-save to Downloads/${s.subfolder || 'VideoVault'}`;
  }

  private async download(): Promise<void> {
    if (this.dlBusy) {
      this.toast('A download is already in progress…');
      return;
    }
    const { url, kind } = this.resolveSource();
    // If user explicitly asked for MP3 audio extraction, use yt-dlp helper
    if (this.dlFormat === 'audio') {
      await this.sendToHelper();
      return;
    }
    if (kind === 'direct' && url) {
      const res = await sendToBackground({ type: 'vv:download', url, filename: `${this.baseName()}.${this.extensionFor(url)}` });
      this.report(res, 'Download started');
      return;
    }
    if (kind === 'blob' && url && !MSE_HOST_RE.test(location.hostname)) {
      // Plain in-memory Blob URLs can be fetched; MSE streams (YouTube, Vimeo, etc.) route automatically to yt-dlp.
      try {
        const blob = await (await fetch(url)).blob();
        if (!blob.size) throw new Error('empty');
        const objectUrl = URL.createObjectURL(blob);
        const ext = blob.type.includes('webm') ? 'webm' : 'mp4';
        const a = h('a', { href: objectUrl, download: `${this.baseName()}.${ext}`, style: 'display:none' });
        document.documentElement.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
        this.toast('Blob video saved to your Downloads folder.');
        return;
      } catch {
        // Fall through automatically to the yt-dlp local helper!
      }
    }
    await this.sendToHelper();
  }

  private async sendToHelper(): Promise<void> {
    if (this.dlBusy) {
      this.toast('A download is already in progress…');
      return;
    }
    const { url, kind } = this.resolveSource();
    this.dlBusy = true;
    this.buttons.get('download')!.dataset.flag = 'true';
    this.dlSetupBtn.hidden = true;
    this.dlProgressWrap.hidden = false;
    this.dlProgressFill.style.width = '6%';
    this.dlProgressText.textContent = 'Connecting to yt-dlp helper…';

    const res = await sendToBackground({
      type: 'vv:companion',
      pageUrl: location.href,
      title: document.title,
      format: this.dlFormat,
      mediaUrl: kind === 'direct' ? (url ?? undefined) : undefined,
    });

    if (!res.ok) {
      this.dlBusy = false;
      this.buttons.get('download')!.dataset.flag = 'false';
      this.dlProgressWrap.hidden = true;
      if (res.helperOffline) {
        this.helperBadge.dataset.state = 'offline';
        this.helperBadge.textContent = '● Helper offline';
        this.dlSetupBtn.hidden = false;
      }
      this.toast(res.error ?? 'Failed to start download.', 'error');
      return;
    }

    this.helperBadge.dataset.state = 'online';
    this.helperBadge.textContent = '● Helper ready';
    const jobId = typeof res.jobId === 'string' ? res.jobId : null;
    if (!jobId) {
      this.dlBusy = false;
      this.buttons.get('download')!.dataset.flag = 'false';
      this.dlProgressFill.style.width = '100%';
      this.dlProgressText.textContent = String(res.message ?? 'Sent to local helper');
      this.toast(String(res.message ?? 'Sent to local helper'));
      return;
    }

    this.dlProgressFill.style.width = '12%';
    this.dlProgressText.textContent = 'Preparing stream…';
    this.pollHelperJob(jobId);
  }

  private pollHelperJob(jobId: string): void {
    window.clearTimeout(this.dlTimer);
    this.dlTimer = window.setTimeout(async () => {
      if (!this.dlBusy) return;
      const res = await sendToBackground({
        type: 'vv:companion-job',
        jobId,
        title: this.baseName(),
      });
      if (!res.ok) {
        this.dlBusy = false;
        this.buttons.get('download')!.dataset.flag = 'false';
        this.dlProgressWrap.hidden = true;
        this.toast(res.error ?? 'yt-dlp download failed.', 'error');
        return;
      }
      const status = String(res.status ?? 'downloading');
      if (status === 'completed') {
        this.dlBusy = false;
        this.buttons.get('download')!.dataset.flag = 'false';
        this.dlProgressFill.style.width = '100%';
        const msg = String(res.message ?? 'Download complete!');
        this.dlProgressText.textContent = `✓ ${msg}`;
        this.toast(msg);
        window.setTimeout(() => {
          if (!this.dlBusy) this.dlProgressWrap.hidden = true;
        }, 4500);
        return;
      }
      const pct = typeof res.percent === 'number' ? clamp(res.percent, 8, 99) : 15;
      this.dlProgressFill.style.width = `${pct}%`;
      if (status === 'merging') {
        this.dlProgressText.textContent = 'Merging HD video & audio (ffmpeg)…';
      } else {
        const parts = [`Downloading ${Math.round(pct)}%`];
        if (res.speed) parts.push(String(res.speed));
        if (res.eta) parts.push(`ETA ${String(res.eta)}`);
        this.dlProgressText.textContent = parts.join(' · ');
      }
      this.pollHelperJob(jobId);
    }, 800);
  }

  // ───────────────────────────── 2. speed ─────────────────────────────

  private setRate(rate: number): void {
    const r = clamp(Math.round(rate * 100) / 100, 0.25, 8);
    try {
      this.video.playbackRate = r;
      this.video.defaultPlaybackRate = r;
    } catch {
      this.toast(`This player rejected ${formatRate(r)}.`, 'error');
    }
    this.syncRate();
  }

  private syncRate(): void {
    const r = this.video.playbackRate;
    const label = formatRate(r);
    this.rateLabel.textContent = label;
    this.rateOutput.textContent = label;
    if (document.activeElement !== this.host) this.rateSlider.value = String(r);
    this.ratePills.forEach((p, i) => (p.dataset.active = String(Math.abs(SPEED_PRESETS[i] - r) < 0.001)));
  }

  private stepFrame(dir: 1 | -1): void {
    const v = this.video;
    if (!v.paused) v.pause();
    const max = Number.isFinite(v.duration) ? v.duration : Infinity;
    v.currentTime = clamp(v.currentTime + dir * FRAME_STEP, 0, max);
  }

  // ───────────────────────────── 3. A-B loop ─────────────────────────────

  private setLoopPoint(which: 'a' | 'b'): void {
    const t = this.video.currentTime;
    if (which === 'a') {
      this.loopA = t;
      if (this.loopB !== null && this.loopB <= t + 0.05) this.loopB = null;
      this.toast(`Point A set at ${formatPreciseTime(t)}`);
    } else {
      const a = this.loopA ?? 0;
      if (t <= a + 0.1) {
        this.toast('Point B must come after Point A.', 'error');
        return;
      }
      this.loopA = a;
      this.loopB = t;
      this.video.currentTime = a;
      this.toast(`Looping ${formatTime(a)} → ${formatTime(t)}`);
    }
    this.syncLoopVisuals();
  }

  private clearLoop(notify: boolean): void {
    this.loopA = null;
    this.loopB = null;
    this.syncLoopVisuals();
    if (notify) this.toast('Loop cleared');
  }

  private enforceLoop(): void {
    if (this.loopA === null || this.loopB === null) return;
    const v = this.video;
    if (v.currentTime >= this.loopB || v.currentTime < this.loopA - 0.5) {
      v.currentTime = this.loopA;
    }
  }

  private onEnded(): void {
    if (this.loopA !== null && this.loopB !== null) {
      this.video.currentTime = this.loopA;
      void this.video.play().catch(() => undefined);
    }
  }

  private syncLoopVisuals(): void {
    const v = this.video;
    const d = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const pct = (t: number) => (d ? clamp((t / d) * 100, 0, 100) : 0);
    const a = this.loopA;
    const b = this.loopB;
    if (a !== null) {
      const end = b ?? v.currentTime;
      this.loopRegion.style.left = `${pct(a)}%`;
      this.loopRegion.style.width = `${Math.max(0.6, pct(end) - pct(a))}%`;
      this.loopRegion.style.opacity = b === null ? '0.45' : '1';
    } else {
      this.loopRegion.style.width = '0';
    }
    this.loopHead.style.left = `${pct(v.currentTime)}%`;
    const [sa, sc, sb] = Array.from(this.loopTimes.children) as HTMLSpanElement[];
    sa.textContent = `A ${a === null ? '--:--' : formatTime(a)}`;
    sc.textContent = formatTime(v.currentTime);
    sb.textContent = `B ${b === null ? '--:--' : formatTime(b)}`;
    this.loopABtn.dataset.active = String(a !== null);
    this.loopBBtn.dataset.active = String(b !== null);
    this.buttons.get('loop')!.dataset.flag = String(a !== null && b !== null);
  }

  // ───────────────────────────── 4. screenshot ─────────────────────────────

  private async screenshot(): Promise<void> {
    const v = this.video;
    if (!v.videoWidth || !v.videoHeight) {
      this.toast('No video frame available yet.', 'error');
      return;
    }
    const filename = `${this.baseName()}_${formatTime(v.currentTime).replace(/:/g, '-')}_${fileTimestamp()}.png`;
    let dataUrl: string | undefined;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      dataUrl = canvas.toDataURL('image/png'); // throws SecurityError on tainted (cross-origin) frames
    } catch {
      dataUrl = undefined;
    }

    let res: VVResponse;
    if (dataUrl) {
      res = await sendToBackground({ type: 'vv:screenshot', filename, dataUrl });
    } else {
      // Fallback: hide overlay, capture the visible tab and crop to the video rect.
      this.host.style.setProperty('visibility', 'hidden', 'important');
      await nextFrame();
      await nextFrame();
      const r = v.getBoundingClientRect();
      res = await sendToBackground({
        type: 'vv:screenshot',
        filename,
        rect: { x: r.left, y: r.top, width: r.width, height: r.height },
        dpr: window.devicePixelRatio || 1,
      });
      this.host.style.removeProperty('visibility');
    }
    this.report(res, `Saved ${v.videoWidth}×${v.videoHeight} frame`);
  }

  // ───────────────────────────── 5. audio ─────────────────────────────

  private syncAudio(): void {
    const reason = this.audio.blockedReason();
    this.audioWarn.hidden = !reason;
    this.audioWarn.textContent = reason ?? '';
    this.boostSlider.disabled = !!reason;
    this.presetPills.forEach((p) => {
      p.disabled = !!reason;
      p.dataset.active = String(p.dataset.preset === this.audio.preset);
    });
    this.boostSlider.value = String(this.audio.boost);
    this.boostOutput.textContent = `${this.audio.boost}%`;
    this.buttons.get('audio')!.dataset.flag = String(this.audio.active && (this.audio.boost !== 100 || this.audio.preset !== 'normal'));
  }

  private setBoost(percent: number): void {
    if (!this.audio.ensure()) return this.syncAudio();
    this.audio.setBoost(percent);
    this.syncAudio();
  }

  private setPreset(preset: AudioPreset): void {
    if (!this.audio.ensure()) return this.syncAudio();
    this.audio.applyPreset(preset);
    this.syncAudio();
    this.toast(`EQ: ${AUDIO_PRESETS.find((p) => p.id === preset)?.label}`);
  }

  // ───────────────────────────── 6. visual filters ─────────────────────────────

  private applyFilter(): void {
    const parts: string[] = [];
    if (this.originalFilter && this.originalFilter !== 'none') parts.push(this.originalFilter);
    if (this.brightness !== 100) parts.push(`brightness(${this.brightness / 100})`);
    if (this.contrast !== 100) parts.push(`contrast(${this.contrast / 100})`);
    if (this.warm) parts.push('sepia(0.38) saturate(1.25) hue-rotate(-12deg) brightness(0.94)');
    if (parts.length) this.video.style.setProperty('filter', parts.join(' '), 'important');
    else this.restoreFilter();
    this.syncFilterUI();
  }

  private restoreFilter(): void {
    if (this.originalFilter) this.video.style.setProperty('filter', this.originalFilter, this.originalFilterPriority);
    else this.video.style.removeProperty('filter');
  }

  private toggleWarm(): void {
    this.warm = !this.warm;
    this.applyFilter();
  }

  private resetFilters(): void {
    this.brightness = 100;
    this.contrast = 100;
    this.warm = false;
    this.brightnessSlider.value = '100';
    this.contrastSlider.value = '100';
    this.applyFilter();
  }

  private syncFilterUI(): void {
    this.brightnessOutput.textContent = `${this.brightness}%`;
    this.contrastOutput.textContent = `${this.contrast}%`;
    this.warmPill.dataset.active = String(this.warm);
    this.buttons.get('filters')!.dataset.flag = String(this.brightness !== 100 || this.contrast !== 100 || this.warm);
  }
}
