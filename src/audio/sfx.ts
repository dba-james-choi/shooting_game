/**
 * Tiny synthesized sound effects (WebAudio, no assets). All calls are throttled so huge
 * battles don't turn into noise, and they are no-ops until the first user gesture unlocks audio.
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private bus: AudioNode | null = null;
  private noise: AudioBuffer | null = null;
  private muted = false;
  private readonly last = new Map<string, number>();

  get isMuted(): boolean {
    return this.muted;
  }

  /** The audio context once unlocked (shared with the music engine). */
  get context(): AudioContext | null {
    return this.ctx;
  }

  /** Final mix bus (compressor) other audio can feed into. */
  get output(): AudioNode | null {
    return this.bus;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.02);
  }

  /** Must be called from a user gesture (tap / key) at least once. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const Ctor =
          window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.ratio.value = 6;
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.55;
        this.master.connect(comp).connect(this.ctx.destination);
        this.bus = comp;
        const len = Math.floor(this.ctx.sampleRate * 0.6);
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    } catch {
      this.ctx = null;
    }
  }

  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  private ready(): AudioContext | null {
    if (!this.ctx || !this.master || this.muted || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private gap(key: string, ms: number): boolean {
    const now = performance.now();
    if (now - (this.last.get(key) ?? -1e9) < ms) return false;
    this.last.set(key, now);
    return true;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo = 0, delay = 0): void {
    const ctx = this.ready();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo > 0) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private burst(dur: number, vol: number, type: BiquadFilterType, freq: number, q = 1, slideTo = 0, delay = 0): void {
    const ctx = this.ready();
    if (!ctx || !this.master || !this.noise) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (slideTo > 0) f.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.3);
    src.stop(t + dur + 0.02);
  }

  /** Gunfire for this frame (n = bullets fired). */
  shots(n: number): void {
    if (n <= 0 || !this.gap('shot', 60)) return;
    const vol = 0.05 + Math.min(0.09, Math.log2(1 + n) * 0.014);
    this.burst(0.055, vol, 'bandpass', 2300 + Math.random() * 900, 1.1);
    this.tone(140 + Math.random() * 30, 0.04, 'square', vol * 0.35, 70);
  }

  kills(n: number): void {
    if (n <= 0 || !this.gap('kill', 75)) return;
    this.tone(330 + Math.random() * 120, 0.07, 'triangle', 0.05 + Math.min(0.05, n * 0.004), 140);
  }

  crate(): void {
    if (!this.gap('crate', 40)) return;
    this.tone(520, 0.1, 'triangle', 0.12, 980);
    this.burst(0.06, 0.05, 'highpass', 3000);
  }

  join(): void {
    if (!this.gap('join', 60)) return;
    this.tone(880, 0.09, 'sine', 0.08);
    this.tone(1320, 0.12, 'sine', 0.06, 0, 0.05);
  }

  powerup(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.12, 'square', 0.06, 0, i * 0.06));
  }

  gate(positive: boolean): void {
    this.burst(0.35, 0.12, 'bandpass', positive ? 600 : 1400, 0.8, positive ? 2400 : 300);
    if (positive) [392, 523, 659].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.08, 0, i * 0.04));
    else [330, 262].forEach((f, i) => this.tone(f, 0.25, 'sawtooth', 0.05, 0, i * 0.08));
  }

  soldierDown(n: number): void {
    if (n <= 0 || !this.gap('sdie', 90)) return;
    this.tone(200, 0.12, 'sawtooth', 0.04 + Math.min(0.05, n * 0.01), 90);
  }

  explode(): void {
    if (!this.gap('boom', 70)) return;
    this.burst(0.7, 0.4, 'lowpass', 1800, 0.7, 120);
    this.tone(90, 0.45, 'sine', 0.35, 35);
  }

  smash(): void {
    this.tone(70, 0.35, 'sine', 0.35, 30);
    this.burst(0.25, 0.18, 'lowpass', 600, 1, 150);
  }

  bossRoar(): void {
    if (!this.gap('roar', 400)) return;
    this.tone(110, 0.6, 'sawtooth', 0.08, 70);
    this.burst(0.6, 0.1, 'bandpass', 500, 2, 250);
  }

  wave(): void {
    this.tone(220, 0.35, 'sawtooth', 0.06, 330);
    this.tone(165, 0.45, 'sawtooth', 0.05, 247, 0.05);
  }

  win(): void {
    [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.1, 0, i * 0.1));
  }

  lose(): void {
    [392, 349, 311, 262].forEach((f, i) => this.tone(f, 0.3, 'sawtooth', 0.06, 0, i * 0.16));
  }

  revive(): void {
    this.burst(0.6, 0.12, 'bandpass', 400, 0.8, 3000);
    [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.2, 'triangle', 0.09, 0, i * 0.05));
  }

  click(): void {
    this.tone(660, 0.05, 'square', 0.05, 990);
  }

  coin(): void {
    if (!this.gap('coin', 50)) return;
    this.tone(1175, 0.07, 'square', 0.05);
    this.tone(1568, 0.12, 'square', 0.05, 0, 0.06);
  }
}

/** Short vibration on supporting devices (Android Chrome); silently ignored elsewhere. */
export function haptic(ms: number): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not supported */
  }
}
