// Web Audio engine: 100–400% gain boost + EQ presets (Normal, Vocal, Bass, Night).
// Graph: source -> highpass -> lowshelf -> presence(peaking) -> highshelf -> compressor -> makeup -> boost -> destination

export type AudioPreset = 'normal' | 'vocal' | 'bass' | 'night';

export const AUDIO_PRESETS: { id: AudioPreset; label: string }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'vocal', label: 'Vocal Boost' },
  { id: 'bass', label: 'Bass Boost' },
  { id: 'night', label: 'Night Mode' },
];

interface PresetSpec {
  highpass: number;
  lowGain: number;
  lowFreq: number;
  presenceGain: number;
  presenceFreq: number;
  highGain: number;
  highFreq: number;
  threshold: number;
  ratio: number;
  knee: number;
  makeup: number;
}

const SPECS: Record<AudioPreset, PresetSpec> = {
  normal: { highpass: 10, lowGain: 0, lowFreq: 120, presenceGain: 0, presenceFreq: 3000, highGain: 0, highFreq: 8000, threshold: 0, ratio: 1, knee: 0, makeup: 1 },
  vocal: { highpass: 160, lowGain: -3, lowFreq: 150, presenceGain: 6, presenceFreq: 2600, highGain: 2, highFreq: 9000, threshold: -20, ratio: 2.5, knee: 12, makeup: 1.15 },
  bass: { highpass: 10, lowGain: 9, lowFreq: 110, presenceGain: 0, presenceFreq: 3000, highGain: -1, highFreq: 8000, threshold: -14, ratio: 2, knee: 10, makeup: 1 },
  night: { highpass: 60, lowGain: -4, lowFreq: 140, presenceGain: 3, presenceFreq: 2200, highGain: -8, highFreq: 6000, threshold: -42, ratio: 12, knee: 30, makeup: 1.7 },
};

const engines = new WeakMap<HTMLMediaElement, AudioEngine>();

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private boostNode: GainNode | null = null;
  private makeupNode: GainNode | null = null;
  private highpass: BiquadFilterNode | null = null;
  private lowshelf: BiquadFilterNode | null = null;
  private presence: BiquadFilterNode | null = null;
  private highshelf: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private failed: string | null = null;
  boost = 100;
  preset: AudioPreset = 'normal';

  /** One engine per media element: createMediaElementSource() may only be called once per element. */
  static for(media: HTMLMediaElement): AudioEngine {
    let engine = engines.get(media);
    if (!engine) {
      engine = new AudioEngine(media);
      engines.set(media, engine);
    }
    return engine;
  }

  private constructor(private readonly media: HTMLMediaElement) {}

  get active(): boolean {
    return this.ctx !== null;
  }

  /** Returns a reason string when the element can't be processed safely. */
  blockedReason(): string | null {
    if (this.failed) return this.failed;
    if (this.ctx) return null;
    const src = this.media.currentSrc || this.media.src;
    if (src && /^https?:/i.test(src)) {
      try {
        const origin = new URL(src, location.href).origin;
        if (origin !== location.origin && !this.media.crossOrigin) {
          return 'Cross-origin media without CORS: routing it through Web Audio would mute it, so the booster stays off for this video.';
        }
      } catch {
        /* ignore malformed URLs */
      }
    }
    if (typeof AudioContext === 'undefined') return 'Web Audio is not available in this frame.';
    return null;
  }

  /** Lazily builds the graph (must run inside a user gesture). */
  ensure(): boolean {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
      return true;
    }
    if (this.blockedReason()) return false;
    try {
      const ctx = new AudioContext({ latencyHint: 'playback' });
      const source = ctx.createMediaElementSource(this.media);
      this.highpass = Object.assign(ctx.createBiquadFilter(), { type: 'highpass' as BiquadFilterType });
      this.lowshelf = Object.assign(ctx.createBiquadFilter(), { type: 'lowshelf' as BiquadFilterType });
      this.presence = Object.assign(ctx.createBiquadFilter(), { type: 'peaking' as BiquadFilterType });
      this.highshelf = Object.assign(ctx.createBiquadFilter(), { type: 'highshelf' as BiquadFilterType });
      this.presence.Q.value = 0.9;
      this.highpass.Q.value = 0.707;
      this.compressor = ctx.createDynamicsCompressor();
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.25;
      this.makeupNode = ctx.createGain();
      this.boostNode = ctx.createGain();
      source
        .connect(this.highpass)
        .connect(this.lowshelf)
        .connect(this.presence)
        .connect(this.highshelf)
        .connect(this.compressor)
        .connect(this.makeupNode)
        .connect(this.boostNode)
        .connect(ctx.destination);
      this.ctx = ctx;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
      this.applyPreset(this.preset, true);
      this.setBoost(this.boost);
      return true;
    } catch (err) {
      this.failed = `Audio engine unavailable: ${err instanceof Error ? err.message : String(err)}`;
      return false;
    }
  }

  setBoost(percent: number): void {
    this.boost = Math.min(400, Math.max(100, percent));
    if (!this.ctx || !this.boostNode) return;
    try {
      this.boostNode.gain.setTargetAtTime(this.boost / 100, this.ctx.currentTime, 0.03);
    } catch {
      /* noop */
    }
  }

  applyPreset(preset: AudioPreset, immediate = false): void {
    this.preset = preset;
    const ctx = this.ctx;
    if (!ctx || !this.highpass || !this.lowshelf || !this.presence || !this.highshelf || !this.compressor || !this.makeupNode) return;
    const s = SPECS[preset];
    const tc = immediate ? 0.001 : 0.05;
    const t = ctx.currentTime;
    try {
      this.highpass.frequency.setTargetAtTime(s.highpass, t, tc);
      this.lowshelf.frequency.setTargetAtTime(s.lowFreq, t, tc);
      this.lowshelf.gain.setTargetAtTime(s.lowGain, t, tc);
      this.presence.frequency.setTargetAtTime(s.presenceFreq, t, tc);
      this.presence.gain.setTargetAtTime(s.presenceGain, t, tc);
      this.highshelf.frequency.setTargetAtTime(s.highFreq, t, tc);
      this.highshelf.gain.setTargetAtTime(s.highGain, t, tc);
      this.compressor.threshold.setTargetAtTime(s.threshold, t, tc);
      this.compressor.ratio.setTargetAtTime(s.ratio, t, tc);
      this.compressor.knee.setTargetAtTime(s.knee, t, tc);
      this.makeupNode.gain.setTargetAtTime(s.makeup, t, tc);
    } catch {
      /* noop */
    }
  }

  /** Graph can't be detached from the element, so "reset" returns it to a transparent state. */
  reset(): void {
    this.setBoost(100);
    this.applyPreset('normal');
  }
}
