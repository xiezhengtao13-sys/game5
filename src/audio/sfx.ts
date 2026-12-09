import type { SfxCallback } from '../engine/game';
import { MusicDirector, type MusicMood } from './music';

/**
 * Procedural audio: every sound is synthesized with WebAudio (no asset files), routed through
 * separate SFX and music buses, a shared convolution reverb and a gentle master compressor.
 */
const MASTER_GAIN = 3.4;

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private reverbIn: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private music: MusicDirector | null = null;
  private mood: MusicMood = 'hub';

  private _muted = false;
  private _sfxVolume = 0.8;
  private _musicVolume = 0.45;
  private lastPlayed = new Map<string, number>();
  /** Rolling measure of how much fighting the player can hear; drives battle music intensity. */
  private combatHeat = 0;
  private heatTime = 0;
  /** Battlefield ambience: wind bed + occasional birdsong (battle mood only). */
  private ambience: { src: AudioBufferSourceNode; gain: GainNode; lfos: OscillatorNode[] } | null = null;
  private birdTimer = 0;
  private weather: 'fair' | 'rain' = 'fair';

  get muted(): boolean {
    return this._muted;
  }
  set muted(v: boolean) {
    this._muted = v;
    this.applyVolumes();
    if (v) this.music?.stop();
    else if (this.ctx) this.startMusic();
  }

  setVolumes(sfx: number, music: number): void {
    this._sfxVolume = Math.max(0, Math.min(1, sfx));
    this._musicVolume = Math.max(0, Math.min(1, music));
    this.applyVolumes();
  }

  /** Must be called from a user gesture (browsers block audio until then). */
  unlock(): void {
    if (this._muted) return;
    const ctx = this.ensureContext();
    if (ctx && !this.music?.running) this.startMusic();
  }

  /** Weather for the battle ambience: wind and birds, or steady rain. */
  setWeather(w: 'fair' | 'rain'): void {
    if (w === this.weather) return;
    this.weather = w;
    if (this.ambience) {
      this.stopAmbience();
      this.startAmbience();
    }
  }

  setMood(mood: MusicMood): void {
    this.mood = mood;
    this.combatHeat = 0;
    this.music?.setMood(mood);
    if (mood === 'battle') this.startAmbience();
    else this.stopAmbience();
  }

  private startAmbience(): void {
    if (this.ambience || !this.ctx || !this.sfxBus || !this.noiseBuf) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    // Wind: band-limited noise whose colour and loudness swell slowly
    const rain = this.weather === 'rain';
    const bp = ctx.createBiquadFilter();
    // Rain is a bright steady hiss; wind is a low, breathing band
    bp.type = rain ? 'highpass' : 'bandpass';
    bp.frequency.value = rain ? 1500 : 420;
    bp.Q.value = rain ? 0.4 : 0.55;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(rain ? 0.05 : 0.03, ctx.currentTime, 2.5);
    const lfoA = ctx.createOscillator();
    lfoA.frequency.value = 0.071;
    const lfoAGain = ctx.createGain();
    lfoAGain.gain.value = 0.014;
    lfoA.connect(lfoAGain).connect(gain.gain);
    const lfoB = ctx.createOscillator();
    lfoB.frequency.value = 0.043;
    const lfoBGain = ctx.createGain();
    lfoBGain.gain.value = 180;
    lfoB.connect(lfoBGain).connect(bp.frequency);
    src.connect(bp).connect(gain).connect(this.sfxBus);
    src.start();
    lfoA.start();
    lfoB.start();
    this.ambience = { src, gain, lfos: [lfoA, lfoB] };
    if (!rain) this.scheduleBird();
  }

  private stopAmbience(): void {
    window.clearTimeout(this.birdTimer);
    if (!this.ambience || !this.ctx) return;
    const { src, gain, lfos } = this.ambience;
    const t = this.ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setTargetAtTime(0, t, 0.4);
    src.stop(t + 2);
    lfos.forEach((l) => l.stop(t + 2));
    this.ambience = null;
  }

  /** A short two-to-four note chirp somewhere in the trees every few seconds. */
  private scheduleBird(): void {
    window.clearTimeout(this.birdTimer);
    this.birdTimer = window.setTimeout(() => {
      if (!this.ambience || !this.ctx || !this.sfxBus) return;
      // Birds fall quiet while the fighting is loud
      if (!this._muted && this.currentHeat() < 0.35) {
        const base = 2300 + Math.random() * 1400;
        const notes = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < notes; i++) {
          const f = base * (1 + (Math.random() - 0.3) * 0.25);
          this.osc('sine', f, f * (1.12 + Math.random() * 0.2), i * (0.09 + Math.random() * 0.05), 0.07, 0.01, this.sfxBus, 0.25);
        }
      }
      this.scheduleBird();
    }, 3500 + Math.random() * 7000);
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.master || !this.sfxBus || !this.musicBus) return;
    const t = this.ctx.currentTime;
    // makeup gain: the synth voices are mixed conservatively, the compressor catches the peaks
    this.master.gain.setTargetAtTime(this._muted ? 0 : MASTER_GAIN, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(this._sfxVolume, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this._musicVolume * 0.9, t, 0.1);
  }

  private startMusic(): void {
    if (!this.ctx || !this.musicBus || !this.reverbIn || !this.noiseBuf || this._muted) return;
    if (!this.music) {
      this.music = new MusicDirector(this.ctx, this.musicBus, this.reverbIn, this.noiseBuf, () => this.currentHeat());
    }
    this.music.setMood(this.mood);
    this.music.start();
    if (this.mood === 'battle') this.startAmbience();
  }

  private currentHeat(): number {
    if (!this.ctx) return 0;
    const now = this.ctx.currentTime;
    this.combatHeat *= Math.exp(-(now - this.heatTime) / 6);
    this.heatTime = now;
    return Math.min(1, this.combatHeat);
  }

  private bumpHeat(amount: number): void {
    this.currentHeat();
    this.combatHeat = Math.min(1.4, this.combatHeat + amount);
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 12;
      comp.ratio.value = 3.5;
      comp.attack.value = 0.004;
      comp.release.value = 0.2;
      comp.connect(ctx.destination);

      this.master = ctx.createGain();
      this.master.connect(comp);
      this.sfxBus = ctx.createGain();
      this.sfxBus.connect(this.master);
      this.musicBus = ctx.createGain();
      this.musicBus.connect(this.master);

      // Shared hall reverb (synthesized impulse response)
      const convolver = ctx.createConvolver();
      convolver.buffer = makeImpulse(ctx, 2.6, 2.4);
      this.reverbIn = ctx.createGain();
      this.reverbIn.gain.value = 0.55;
      this.reverbIn.connect(convolver);
      convolver.connect(this.master);

      this.noiseBuf = makeNoise(ctx, 1.5);
      this.applyVolumes();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  play: SfxCallback = (event) => {
    if (this._muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;

    // Rate-limit frequent combat sounds so big fights stay readable
    const minGap: Record<string, number> = { hit: 0.07, arrow: 0.09, attack: 0.08, death: 0.12, select: 0.05, order: 0.06, gold: 0.12, collapse: 0.3, thunder: 4 };
    const gap = minGap[event];
    if (gap !== undefined) {
      if (now - (this.lastPlayed.get(event) ?? -1) < gap) return;
      this.lastPlayed.set(event, now);
    }

    const out = this.sfxBus;
    switch (event) {
      case 'select':
        this.osc('triangle', 990, 1180, 0, 0.06, 0.045, out);
        this.noise(0, 0.025, 0.02, 'highpass', 5000, 0.7, out);
        break;
      case 'order':
        this.osc('sine', 587, 587, 0, 0.07, 0.05, out);
        this.osc('sine', 784, 784, 0.06, 0.09, 0.045, out, 0.12);
        break;
      case 'attack':
        // blade swing whoosh
        this.noiseSweep(0, 0.14, 0.07, 2600, 700, 1.4, out);
        this.bumpHeat(0.05);
        break;
      case 'hit':
        // metallic clash: inharmonic partials + crack + body thump
        for (const [f, g] of [[1270, 0.035], [1905, 0.025], [2710, 0.018]] as const) {
          this.osc('sine', f * (0.97 + Math.random() * 0.06), f * 0.98, 0, 0.16, g, out, 0.1);
        }
        this.noise(0, 0.04, 0.05, 'bandpass', 3200, 1.2, out);
        this.osc('sine', 150, 60, 0, 0.09, 0.08, out);
        this.bumpHeat(0.08);
        break;
      case 'arrow':
        this.noiseSweep(0, 0.16, 0.045, 4200, 1500, 2, out);
        this.osc('triangle', 260, 140, 0.13, 0.05, 0.03, out);
        this.bumpHeat(0.05);
        break;
      case 'spell':
        [0, 4, 7, 11, 14].forEach((st, i) => {
          const f = 523 * Math.pow(2, st / 12);
          this.osc('sine', f, f * 1.01, i * 0.04, 0.55, 0.03, out, 0.6);
        });
        this.noiseSweep(0, 0.4, 0.025, 1500, 7000, 3, out, 0.5);
        this.bumpHeat(0.1);
        break;
      case 'build':
        // two wooden knocks
        for (const d of [0, 0.13]) {
          this.noise(d, 0.06, 0.09, 'lowpass', 900, 1, out);
          this.osc('sine', 210, 120, d, 0.08, 0.08, out);
        }
        break;
      case 'complete':
        [523, 659, 784, 1046].forEach((f, i) => this.pluck(f, i * 0.09, 0.9, 0.06, out, 0.35));
        break;
      case 'gold':
        this.osc('sine', 1568, 1568, 0, 0.22, 0.04, out, 0.15);
        this.osc('sine', 2349, 2349, 0.05, 0.25, 0.03, out, 0.2);
        this.osc('sine', 3136, 3136, 0.05, 0.12, 0.015, out);
        break;
      case 'levelup':
        [523, 659, 784, 1046, 1318].forEach((f, i) => this.pluck(f, i * 0.07, 1.1, 0.07, out, 0.5));
        this.noiseSweep(0.1, 0.7, 0.02, 2000, 9000, 4, out, 0.6);
        break;
      case 'death':
        this.osc('sine', 120, 45, 0, 0.3, 0.09, out);
        this.noise(0, 0.28, 0.05, 'lowpass', 500, 0.8, out);
        this.bumpHeat(0.08);
        break;
      case 'collapse':
        // deep rumble, then masonry crumbling in a few uneven bursts
        this.osc('sine', 78, 32, 0, 0.95, 0.16, out);
        this.noise(0, 0.9, 0.12, 'lowpass', 380, 0.7, out);
        for (const d of [0.05, 0.19, 0.3, 0.46]) {
          this.noise(d + Math.random() * 0.04, 0.12, 0.05, 'bandpass', 900 + Math.random() * 900, 1.1, out);
        }
        this.bumpHeat(0.25);
        break;
      case 'thunder':
        // distant crack, then a long rolling rumble
        this.noise(0, 0.25, 0.05, 'bandpass', 1400, 0.8, out);
        this.osc('sine', 62, 34, 0.05, 2.6, 0.13, out, 1.2);
        this.noise(0.05, 2.8, 0.11, 'lowpass', 240, 0.6, out);
        this.noise(0.6, 1.6, 0.06, 'lowpass', 420, 0.7, out);
        break;
      case 'alert':
        // war horn
        this.horn(220, 0, 0.42, 0.07, out);
        this.horn(196, 0.42, 0.5, 0.065, out);
        this.bumpHeat(0.35);
        break;
      case 'victory':
        [
          [392, 494, 587],
          [440, 554, 659],
          [523, 659, 784, 1046],
        ].forEach((chord, i) => chord.forEach((f) => this.pluck(f, i * 0.32, i === 2 ? 2.4 : 0.6, 0.05, out, 0.5)));
        [0, 0.32, 0.64].forEach((d, i) => this.horn([392, 440, 523][i], d, i === 2 ? 1.4 : 0.34, 0.045, out));
        break;
      case 'defeat':
        [
          [294, 349, 440],
          [262, 311, 392],
          [233, 294, 349],
          [220, 262, 330],
        ].forEach((chord, i) => chord.forEach((f) => this.pluck(f * 0.5, i * 0.45, i === 3 ? 2.6 : 0.8, 0.05, out, 0.6)));
        break;
    }
  };

  // ---- synthesis helpers -------------------------------------------------

  private osc(
    type: OscillatorType,
    f1: number,
    f2: number,
    delay: number,
    dur: number,
    gainVal: number,
    dest: AudioNode,
    reverb = 0
  ): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f1, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gainVal, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(dest);
    if (reverb > 0 && this.reverbIn) this.send(g, reverb);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  private pluck(freq: number, delay: number, dur: number, gainVal: number, dest: AudioNode, reverb = 0): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o.type = 'triangle';
    o2.type = 'sine';
    o.frequency.value = freq;
    o2.frequency.value = freq * 2.001;
    f.type = 'lowpass';
    f.frequency.setValueAtTime(freq * 6, t);
    f.frequency.exponentialRampToValueAtTime(freq * 1.5, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gainVal, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const g2 = ctx.createGain();
    g2.gain.value = 0.3;
    o.connect(f);
    o2.connect(g2).connect(f);
    f.connect(g).connect(dest);
    if (reverb > 0) this.send(g, reverb);
    o.start(t);
    o2.start(t);
    o.stop(t + dur + 0.05);
    o2.stop(t + dur + 0.05);
  }

  private horn(freq: number, delay: number, dur: number, gainVal: number, dest: AudioNode): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(500, t);
    f.frequency.linearRampToValueAtTime(1400, t + 0.12);
    f.frequency.linearRampToValueAtTime(900, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gainVal, t + 0.08);
    g.gain.setValueAtTime(gainVal, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    for (const det of [-6, 6]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = freq;
      o.detune.value = det;
      o.connect(f);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
    f.connect(g).connect(dest);
    this.send(g, 0.35);
  }

  private noise(
    delay: number,
    dur: number,
    gainVal: number,
    type: BiquadFilterType,
    freq: number,
    q: number,
    dest: AudioNode
  ): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  private noiseSweep(delay: number, dur: number, gainVal: number, f1: number, f2: number, q: number, dest: AudioNode, reverb = 0): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(f1, t);
    f.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gainVal, t + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(dest);
    if (reverb > 0) this.send(g, reverb);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  private send(node: AudioNode, amount: number): void {
    if (!this.ctx || !this.reverbIn) return;
    const s = this.ctx.createGain();
    s.gain.value = amount;
    node.connect(s).connect(this.reverbIn);
  }
}

function makeNoise(ctx: AudioContext, seconds: number): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function makeImpulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      // early reflections + smooth tail
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * (i < ctx.sampleRate * 0.012 ? 0.3 : 1);
    }
  }
  return buf;
}
