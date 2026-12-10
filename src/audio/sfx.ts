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
  private nightTimer = 0;
  private weather: 'fair' | 'rain' | 'snow' | 'autumn' = 'fair';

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

  /** Weather for the battle ambience: wind and birds, steady rain, a thin whistling winter wind, or autumn gusts with rustling leaves and crows. */
  setWeather(w: 'fair' | 'rain' | 'snow' | 'autumn'): void {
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
    if (mood === 'hub') this.scheduleNight();
    else window.clearTimeout(this.nightTimer);
  }

  /** Hub night: crickets in the grass and, now and then, a distant owl (matches the moonlit backdrop). */
  private scheduleNight(): void {
    window.clearTimeout(this.nightTimer);
    this.nightTimer = window.setTimeout(() => {
      if (this.mood !== 'hub') return;
      if (this.ctx && this.sfxBus && !this._muted && this.ctx.state === 'running') {
        if (Math.random() < 0.08) {
          // Owl: two soft falling hoots, far away (mostly reverb)
          const f = 330 + Math.random() * 40;
          this.osc('sine', f * 1.05, f, 0, 0.32, 0.018, this.sfxBus, 0.8);
          this.osc('sine', f, f * 0.94, 0.46, 0.5, 0.016, this.sfxBus, 0.8);
        } else {
          // Cricket: a quick train of high pulses
          const f = 4300 + Math.random() * 500;
          const n = 3 + Math.floor(Math.random() * 3);
          for (let i = 0; i < n; i++) this.osc('sine', f, f * 0.98, i * 0.055, 0.03, 0.006, this.sfxBus, 0.2);
        }
      }
      this.scheduleNight();
    }, 700 + Math.random() * 1900);
  }

  private startAmbience(): void {
    if (this.ambience || !this.ctx || !this.sfxBus || !this.noiseBuf) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    // Wind: band-limited noise whose colour and loudness swell slowly
    const rain = this.weather === 'rain';
    const snow = this.weather === 'snow';
    const autumn = this.weather === 'autumn';
    const bp = ctx.createBiquadFilter();
    // Rain is a bright steady hiss; wind is a low, breathing band
    bp.type = rain ? 'highpass' : 'bandpass';
    bp.frequency.value = rain ? 1500 : snow ? 680 : 420;
    bp.Q.value = rain ? 0.4 : snow ? 1.4 : 0.55;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(rain ? 0.05 : snow ? 0.038 : autumn ? 0.034 : 0.03, ctx.currentTime, 2.5);
    const lfoA = ctx.createOscillator();
    lfoA.frequency.value = autumn ? 0.11 : 0.071; // autumn wind comes in gusts
    const lfoAGain = ctx.createGain();
    lfoAGain.gain.value = autumn ? 0.02 : 0.014;
    lfoA.connect(lfoAGain).connect(gain.gain);
    const lfoB = ctx.createOscillator();
    lfoB.frequency.value = 0.043;
    const lfoBGain = ctx.createGain();
    lfoBGain.gain.value = snow ? 320 : 180;
    lfoB.connect(lfoBGain).connect(bp.frequency);
    src.connect(bp).connect(gain).connect(this.sfxBus);
    src.start();
    lfoA.start();
    lfoB.start();
    this.ambience = { src, gain, lfos: [lfoA, lfoB] };
    if (!rain && !snow) this.scheduleBird();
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

  /** A short two-to-four note chirp somewhere in the trees every few seconds (autumn: leaves and crows). */
  private scheduleBird(): void {
    window.clearTimeout(this.birdTimer);
    this.birdTimer = window.setTimeout(() => {
      if (!this.ambience || !this.ctx || !this.sfxBus) return;
      if (this.weather === 'autumn') {
        if (!this._muted && this.currentHeat() < 0.35) {
          if (Math.random() < 0.3) {
            // A distant crow: two or three hoarse caws, mostly reverb
            const f = 520 + Math.random() * 90;
            const caws = 2 + Math.floor(Math.random() * 2);
            for (let i = 0; i < caws; i++) {
              const d = i * (0.3 + Math.random() * 0.06);
              this.osc('sawtooth', f, f * 0.82, d, 0.2, 0.006, this.sfxBus, 0.6);
              this.noise(d, 0.18, 0.006, 'bandpass', 1150, 2.2, this.sfxBus);
            }
          } else {
            // Dry leaves skittering across the ground in a gust
            this.noiseSweep(0, 0.5 + Math.random() * 0.4, 0.01, 6500, 2600, 0.7, this.sfxBus, 0.15);
          }
        }
        this.scheduleBird();
        return;
      }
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

  play: SfxCallback = (event, detail) => {
    if (this._muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;
    if (event === 'voice') {
      this.voice(detail ?? 'soldier:human:select');
      return;
    }

    // Rate-limit frequent combat sounds so big fights stay readable
    const minGap: Record<string, number> = { deny: 0.35, hit: 0.07, arrow: 0.09, attack: 0.08, death: 0.12, select: 0.05, order: 0.06, gold: 0.12, collapse: 0.3, thunder: 4, gunshot: 0.08, catapult: 0.25, boom: 0.18, zap: 0.12, magic: 0.1, timber: 0.4 };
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
      case 'gunshot':
        // sharp powder crack with a short low body and a little room tail
        this.noise(0, 0.05, 0.11, 'highpass', 1800, 0.8, out);
        this.noise(0, 0.16, 0.07, 'lowpass', 700, 0.9, out);
        this.osc('square', 120, 55, 0, 0.07, 0.035, out, 0.25);
        this.bumpHeat(0.05);
        break;
      case 'catapult':
        // wooden arm thunk, rope creak, then the rock whooshing away
        this.osc('sine', 150, 70, 0, 0.14, 0.09, out);
        this.noise(0, 0.07, 0.06, 'bandpass', 600, 1.4, out);
        this.osc('sawtooth', 420, 300, 0.03, 0.09, 0.012, out);
        this.noiseSweep(0.08, 0.5, 0.04, 500, 1800, 1.8, out);
        this.bumpHeat(0.06);
        break;
      case 'boom':
        // heavy impact: low thump, dirt spray, debris patter
        this.osc('sine', 95, 38, 0, 0.55, 0.15, out, 0.3);
        this.noise(0, 0.45, 0.1, 'lowpass', 520, 0.8, out);
        for (const d of [0.06, 0.13, 0.22]) this.noise(d + Math.random() * 0.03, 0.08, 0.035, 'bandpass', 1400 + Math.random() * 800, 1.2, out);
        this.bumpHeat(0.12);
        break;
      case 'zap':
        // crackling electric arc: buzzy square sweep under bright noise ticks
        this.osc('square', 1400, 260, 0, 0.18, 0.025, out);
        this.osc('sawtooth', 90, 70, 0, 0.2, 0.02, out);
        for (let i = 0; i < 4; i++) this.noise(i * 0.035, 0.03, 0.05, 'highpass', 3500, 0.9, out);
        this.bumpHeat(0.07);
        break;
      case 'magic':
        // soft rising whoosh with a glassy shimmer
        this.noiseSweep(0, 0.3, 0.035, 700, 3200, 2.2, out, 0.4);
        this.osc('sine', 880, 1320, 0, 0.22, 0.02, out, 0.5);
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
      case 'timber':
        // branches swish through the air, a dry crack, then the trunk thuds into the ground
        this.noiseSweep(0, 0.3, 0.035, 5200, 1400, 0.8, out);
        this.noise(0.02, 0.07, 0.05, 'bandpass', 1500, 1.6, out);
        this.osc('sine', 115, 42, 0.03, 0.42, 0.17, out);
        this.noise(0.03, 0.32, 0.07, 'lowpass', 520, 0.8, out);
        break;
      case 'deny':
        // soft low "nuh-uh": two falling square blips through a lowpass
        this.osc('square', 220, 200, 0, 0.07, 0.025, out);
        this.osc('square', 175, 150, 0.09, 0.1, 0.025, out);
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

  /**
   * A short synthesized "bark" when units are selected or ordered: a glottal sawtooth through
   * two vowel formants, pitched and coloured by unit kind and faction. Kept quiet and rate-limited
   * so it reads as character, not chatter.
   */
  private lastVoice = -1;
  private voiceAlt = 0;
  private voice(detail: string): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    if (now - this.lastVoice < 0.32) return;
    this.lastVoice = now;
    const [kind, faction, intent] = detail.split(':');
    const orc = faction === 'orc';
    const out = this.sfxBus!;
    const alt = this.voiceAlt++ % 2;

    if (kind === 'machine') {
      // steam hiss + valve clank
      this.noiseSweep(0, 0.22, 0.05, 5200, 2600, 1.2, out);
      this.osc('square', 220, 180, 0.04, 0.06, 0.02, out);
      return;
    }
    if (kind === 'flyer') {
      this.noiseSweep(0, 0.12, 0.05, 900, 400, 0.8, out);
      this.osc('sawtooth', orc ? 640 : 900, orc ? 420 : 1300, 0.08, 0.16, 0.018, out, 0.2);
      return;
    }

    // vowel formants [F1, F2]
    const V: Record<string, [number, number]> = { a: [760, 1250], o: [520, 900], u: [360, 820], e: [460, 1900], i: [320, 2250], ah: [640, 1150] };
    const base: Record<string, number> = { worker: 190, soldier: 128, ranged: 150, caster: 165, hero: 108, beast: 95 };
    let f0 = (base[kind] ?? 135) * (orc ? 0.78 : 1) * (0.96 + Math.random() * 0.08);
    // syllable scripts: [vowel, duration, pitch end ratio, breathy onset]
    const scripts: Record<string, Array<Array<[string, number, number, boolean]>>> = {
      select: [
        [['u', 0.15, 1.18, true]], // "hm?"
        [['a', 0.12, 1.12, false], ['e', 0.08, 1.2, false]], // "ja-e?"
      ],
      order: [
        [['a', 0.11, 0.82, true]], // "ha!"
        [['o', 0.08, 0.95, false], ['e', 0.1, 0.8, false]], // "o-ke"
      ],
    };
    if (kind === 'hero') f0 *= 0.95;
    const script = scripts[intent === 'order' ? 'order' : 'select'][alt];
    let t = now + 0.005;
    const gainPeak = kind === 'hero' ? 0.11 : 0.075;
    for (const [vowel, dur, bend, breathy] of script) {
      const [F1, F2] = V[vowel] ?? V.ah;
      if (breathy) {
        // "h" onset
        const n = ctx.createBufferSource();
        n.buffer = this.noiseBuf;
        const nf = ctx.createBiquadFilter();
        nf.type = 'bandpass';
        nf.frequency.value = F2;
        nf.Q.value = 1.5;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, t);
        ng.gain.exponentialRampToValueAtTime(0.035, t + 0.015);
        ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
        n.connect(nf).connect(ng).connect(out);
        n.start(t, Math.random() * 0.5);
        n.stop(t + 0.06);
        t += 0.03;
      }
      const src = ctx.createOscillator();
      src.type = 'sawtooth';
      src.frequency.setValueAtTime(f0, t);
      src.frequency.exponentialRampToValueAtTime(f0 * bend, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gainPeak, t + 0.02);
      g.gain.setValueAtTime(gainPeak, t + dur * 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      const mix = ctx.createGain();
      mix.gain.value = 1;
      for (const [fc, q, amp] of [[F1, 7, 1], [F2, 9, 0.55], [2700, 6, orc ? 0.12 : 0.22]] as const) {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = fc * (orc ? 0.9 : 1);
        bp.Q.value = q;
        const a = ctx.createGain();
        a.gain.value = amp * 3.2;
        src.connect(bp).connect(a).connect(mix);
      }
      if (orc) {
        // gravel: a detuned sub voice
        const sub = ctx.createOscillator();
        sub.type = 'sawtooth';
        sub.frequency.setValueAtTime(f0 * 0.5, t);
        sub.frequency.exponentialRampToValueAtTime(f0 * 0.5 * bend, t + dur);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 600;
        const sg = ctx.createGain();
        sg.gain.value = 0.5;
        sub.connect(lp).connect(sg).connect(mix);
        sub.start(t);
        sub.stop(t + dur + 0.03);
      }
      mix.connect(g).connect(out);
      if (kind === 'hero' || kind === 'caster') this.send(g, 0.35);
      src.start(t);
      src.stop(t + dur + 0.03);
      t += dur + 0.025;
      f0 *= bend;
    }
    if (kind === 'soldier' && intent === 'order') {
      // armour rattle
      this.noise(0.02, 0.06, 0.025, 'highpass', 6000, 0.8, out);
    }
    if (kind === 'caster') {
      const f = 1320 * (orc ? 0.8 : 1);
      this.osc('sine', f, f * 1.01, 0.05, 0.35, 0.012, out, 0.6);
    }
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
