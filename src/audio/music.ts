/**
 * Procedural background music (WebAudio, no assets): a small step sequencer with synthesized
 * drums, bass, arpeggio and pads. Tracks switch on bar boundaries; `intensity` (0..1) adds layers
 * during fights.
 */
export type TrackId = 'none' | 'menu' | 'battle' | 'boss';

interface TrackDef {
  bpm: number;
  /** Chord roots (MIDI) of a 4-bar loop and whether each chord is minor. */
  roots: number[];
  minor: boolean[];
  style: 'calm' | 'drive' | 'heavy';
}

const TRACKS: Record<Exclude<TrackId, 'none'>, TrackDef> = {
  // A minor: Am F C G
  menu: { bpm: 92, roots: [57, 53, 48, 55], minor: [true, false, false, false], style: 'calm' },
  battle: { bpm: 124, roots: [57, 53, 48, 55], minor: [true, false, false, false], style: 'drive' },
  // D minor with a major V for tension: Dm Bb Gm A
  boss: { bpm: 138, roots: [50, 46, 43, 45], minor: [true, false, true, false], style: 'heavy' },
};

const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

export class Music {
  intensity = 0;
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private delayIn: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private track: TrackId = 'none';
  private pending: TrackId = 'none';
  private step = 0;
  private nextTime = 0;
  private level = 0;
  private timer: number | null = null;
  private muted = false;

  get current(): TrackId {
    return this.track;
  }

  /** Connects to an existing (unlocked) audio context. Safe to call repeatedly. */
  attach(ctx: AudioContext | null, dest: AudioNode | null): void {
    if (!ctx || !dest || this.ctx) return;
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = this.muted ? 0 : 0.32;
    this.out.connect(dest);
    // a little echo for the plucks
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.36;
    const fb = ctx.createGain();
    fb.gain.value = 0.28;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    this.delayIn = ctx.createGain();
    this.delayIn.connect(delay);
    delay.connect(fb).connect(delay);
    delay.connect(wet).connect(this.out);
    const len = Math.floor(ctx.sampleRate * 0.5);
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.timer = window.setInterval(() => this.schedule(), 25);
    if (this.pending !== 'none') this.play(this.pending);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.out && this.ctx) this.out.gain.setTargetAtTime(m ? 0 : 0.32, this.ctx.currentTime, 0.05);
  }

  /** Requests a track; it starts at the next bar (immediately if nothing is playing). */
  play(id: TrackId): void {
    this.pending = id;
    if (!this.ctx) return;
    if (this.track === 'none' && id !== 'none') {
      this.track = id;
      this.step = 0;
      this.nextTime = this.ctx.currentTime + 0.05;
    }
  }

  dispose(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (this.track === 'none') return;
    if (this.nextTime < ctx.currentTime - 0.5) this.nextTime = ctx.currentTime + 0.02; // resumed after a pause
    while (this.nextTime < ctx.currentTime + 0.14) {
      if (this.step % 16 === 0 && this.pending !== this.track) {
        this.track = this.pending;
        this.step = 0;
        if (this.track === 'none') return;
      }
      const def = TRACKS[this.track as Exclude<TrackId, 'none'>];
      this.level += (this.intensity - this.level) * 0.08;
      if (!this.muted) this.playStep(def, this.step, this.nextTime);
      this.nextTime += 60 / def.bpm / 4;
      this.step++;
    }
  }

  private playStep(def: TrackDef, step: number, t: number): void {
    const s = step % 16;
    const bar = Math.floor(step / 16) % 4;
    const root = def.roots[bar];
    const tones = def.minor[bar] ? [0, 3, 7, 12] : [0, 4, 7, 12];
    const i = this.level;
    const sixteenth = 60 / def.bpm / 4;

    if (def.style === 'calm') {
      if (s === 0) this.pad(t, root, tones, sixteenth * 16, 0.09);
      if (s === 0 || s === 8) this.bass(t, root - 24, sixteenth * 6, 0.16, 500);
      if (s % 2 === 0) this.pluck(t, root + 12 + tones[[0, 1, 2, 3, 2, 1, 0, 1][s / 2]], sixteenth * 2, 0.05, 'triangle');
      if (s % 4 === 2) this.hat(t, 0.25, false);
      if (s === 0) this.kick(t, 0.35);
      return;
    }

    if (def.style === 'drive') {
      // drums
      if (s === 0 || s === 8 || (i > 0.5 && (s === 4 || s === 12))) this.kick(t, 0.9);
      if (i > 0.5 && s === 14 && bar === 3) this.kick(t, 0.6);
      if (i > 0.2 && (s === 4 || s === 12)) this.snare(t, 0.55 + i * 0.25);
      if (i >= 0.6 ? true : s % 2 === 0) this.hat(t, s % 4 === 2 ? 0.55 : 0.32, i > 0.5 && s === 14);
      // bass: driving eighths, octave pops
      if (s % 2 === 0) this.bass(t, root - 24 + (s === 6 || s === 14 ? 12 : 0), sixteenth * 1.8, 0.24, 700 + i * 700);
      // arpeggio joins as the fight heats up
      if (i > 0.4) {
        const arp = [0, 1, 2, 3, 2, 1, 2, 3];
        this.pluck(t, root + 12 + tones[arp[s % 8]], sixteenth * 1.2, 0.035 + i * 0.03, 'square');
      }
      if (i < 0.7 && s === 0) this.pad(t, root, tones, sixteenth * 16, 0.05);
      return;
    }

    // heavy (boss)
    if (s % 4 === 0 || s === 10) this.kick(t, s % 4 === 0 ? 1 : 0.6);
    if (s === 4 || s === 12) this.snare(t, 0.8);
    if (bar === 3 && s >= 13) this.snare(t, 0.35 + (s - 13) * 0.15);
    this.hat(t, s % 2 === 0 ? 0.45 : 0.25, s === 14);
    this.bass(t, root - 24 + (s % 4 === 2 ? 12 : 0), sixteenth * 0.9, 0.22, 1100);
    const arp = [0, 2, 1, 3, 0, 2, 1, 2];
    this.pluck(t, root + 12 + tones[arp[s % 8]], sixteenth * 1.1, 0.04, 'sawtooth');
  }

  // ------------------------------------------------------------- instruments

  private env(t: number, peak: number, attack: number, decay: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    return g;
  }

  private kick(t: number, vol: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = this.env(t, 0.9 * vol, 0.003, 0.32);
    o.connect(g).connect(this.out!);
    o.start(t);
    o.stop(t + 0.4);
  }

  private noiseHit(t: number, vol: number, type: BiquadFilterType, freq: number, decay: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = this.env(t, vol, 0.002, decay);
    src.connect(f).connect(g).connect(this.out!);
    src.start(t, Math.random() * 0.3);
    src.stop(t + decay + 0.05);
  }

  private snare(t: number, vol: number): void {
    this.noiseHit(t, 0.45 * vol, 'bandpass', 1900, 0.17);
    const o = this.ctx!.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(200, t);
    o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
    const g = this.env(t, 0.25 * vol, 0.002, 0.1);
    o.connect(g).connect(this.out!);
    o.start(t);
    o.stop(t + 0.15);
  }

  private hat(t: number, vol: number, open: boolean): void {
    this.noiseHit(t, 0.12 * vol, 'highpass', 7500, open ? 0.2 : 0.035);
  }

  private bass(t: number, midi: number, dur: number, vol: number, cutoff: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = mtof(midi);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 4;
    f.frequency.setValueAtTime(cutoff, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(120, cutoff * 0.35), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.setValueAtTime(vol * 0.8, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.out!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private pluck(t: number, midi: number, dur: number, vol: number, type: OscillatorType): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = mtof(midi);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(3200, t);
    f.frequency.exponentialRampToValueAtTime(700, t + dur);
    const g = this.env(t, vol, 0.004, dur);
    o.connect(f).connect(g);
    g.connect(this.out!);
    g.connect(this.delayIn!);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private pad(t: number, root: number, tones: number[], dur: number, vol: number): void {
    const ctx = this.ctx!;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.5);
    g.gain.setValueAtTime(vol, t + dur - 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.3);
    f.connect(g).connect(this.out!);
    for (const tone of tones.slice(0, 3)) {
      for (const det of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = mtof(root + tone);
        o.detune.value = det;
        o.connect(f);
        o.start(t);
        o.stop(t + dur + 0.35);
      }
    }
  }
}
