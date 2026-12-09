/**
 * Generative fantasy score. A slow modal chord loop (pads + bass + harp arpeggios + a wandering
 * flute line) that never repeats exactly; during fights a war-drum layer and busier arpeggios
 * fade in according to the "heat" reported by the sound engine.
 */
export type MusicMood = 'hub' | 'battle';

interface Chord {
  root: number; // MIDI note of the bass root
  tones: number[]; // chord tones (MIDI) around the middle register
}

const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

// D dorian / D minor flavoured loops
const BATTLE_PROGRESSION: Chord[] = [
  { root: 38, tones: [62, 65, 69] }, // Dm
  { root: 34, tones: [62, 65, 70] }, // Bb
  { root: 41, tones: [60, 65, 69] }, // F
  { root: 36, tones: [60, 64, 67] }, // C
  { root: 38, tones: [62, 65, 69] }, // Dm
  { root: 43, tones: [62, 67, 70] }, // Gm
  { root: 34, tones: [62, 65, 70] }, // Bb
  { root: 33, tones: [61, 64, 69] }, // A
];
// Warmer major-leaning loop for the citadel hub
const HUB_PROGRESSION: Chord[] = [
  { root: 41, tones: [60, 65, 69] }, // F
  { root: 36, tones: [60, 64, 67] }, // C
  { root: 38, tones: [62, 65, 69] }, // Dm
  { root: 34, tones: [62, 65, 70] }, // Bb
  { root: 41, tones: [60, 65, 69] }, // F
  { root: 43, tones: [62, 67, 70] }, // Gm
  { root: 36, tones: [60, 64, 67] }, // C
  { root: 36, tones: [60, 65, 67] }, // Csus4
];
const SCALE = [62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81]; // D dorian, melody register

export class MusicDirector {
  running = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private mood: MusicMood = 'hub';
  private step = 0; // eighth-note counter
  private nextTime = 0;
  private bus: GainNode;
  private intensity = 0;
  private melodyNote = 69;
  private melodyActive = false;

  constructor(
    private ctx: AudioContext,
    out: AudioNode,
    private reverb: AudioNode,
    private noiseBuf: AudioBuffer,
    private heat: () => number
  ) {
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.bus.connect(out);
  }

  setMood(mood: MusicMood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    this.step = 0; // restart the phrase so the new loop begins on its first chord
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    const t = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setValueAtTime(this.bus.gain.value, t);
    this.bus.gain.linearRampToValueAtTime(1, t + 3);
    this.nextTime = t + 0.1;
    this.timer = setInterval(() => this.schedule(), 60);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const t = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setValueAtTime(this.bus.gain.value, t);
    this.bus.gain.linearRampToValueAtTime(0, t + 0.6);
  }

  private get beat(): number {
    // 70 BPM when calm, pushing to ~84 BPM in heavy fighting
    return 60 / (70 + 14 * this.intensity);
  }

  private schedule(): void {
    if (this.ctx.state !== 'running') {
      this.nextTime = this.ctx.currentTime + 0.1;
      return;
    }
    // Ease intensity toward the current combat heat
    const target = this.mood === 'battle' ? this.heat() : 0;
    this.intensity += (target - this.intensity) * (target > this.intensity ? 0.08 : 0.015);

    while (this.nextTime < this.ctx.currentTime + 0.3) {
      this.playStep(this.step, this.nextTime);
      this.nextTime += this.beat / 2;
      this.step++;
    }
  }

  private playStep(step: number, t: number): void {
    const prog = this.mood === 'hub' ? HUB_PROGRESSION : BATTLE_PROGRESSION;
    const stepsPerBar = 8;
    const bar = Math.floor(step / stepsPerBar) % prog.length;
    const inBar = step % stepsPerBar;
    const chord = prog[bar];
    const barLen = this.beat * 4;
    const hot = this.intensity;

    if (inBar === 0) {
      this.pad(chord, t, barLen * 1.05);
      this.bass(chord.root, t, this.beat * 1.8, 0.11);
      // decide whether the flute sings this bar (phrases of two bars)
      if (bar % 2 === 0) this.melodyActive = Math.random() < (this.mood === 'hub' ? 0.7 : 0.45 * (1 - hot));
    }
    if (inBar === 4 && (hot > 0.35 || Math.random() < 0.35)) {
      this.bass(chord.root + (Math.random() < 0.5 ? 7 : 12), t, this.beat * 1.5, 0.07);
    }

    // Harp arpeggio: sparse when calm, continuous when the fighting heats up
    const arpChance = 0.42 + hot * 0.5;
    if (Math.random() < arpChance) {
      const octave = inBar % 4 === 3 ? 12 : 0;
      const note = chord.tones[(inBar + Math.floor(Math.random() * 2)) % chord.tones.length] + 12 + octave;
      this.harp(note, t, 1.4, 0.035 + hot * 0.015);
    }

    // Flute melody on quarter notes, stepwise wandering inside the scale, landing on chord tones
    if (this.melodyActive && inBar % 2 === 0 && Math.random() < 0.72) {
      const idx = SCALE.indexOf(this.melodyNote);
      let next = SCALE[Math.max(0, Math.min(SCALE.length - 1, (idx < 0 ? 4 : idx) + [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)]))];
      if (inBar === 0) {
        // strong beat: snap to the nearest chord tone (an octave up)
        const targets = chord.tones.map((n) => n + 12);
        next = targets.reduce((a, b) => (Math.abs(b - next) < Math.abs(a - next) ? b : a), targets[0]);
      }
      this.melodyNote = next;
      this.flute(next, t, this.beat * (Math.random() < 0.3 ? 2 : 1) * 0.95, 0.03);
    }

    // War drums (battle only, fade in with heat)
    if (this.mood === 'battle' && hot > 0.18) {
      const drumGain = Math.min(1, (hot - 0.18) / 0.5);
      if (inBar === 0 || inBar === 4) this.taiko(t, 0.16 * drumGain);
      if (hot > 0.45 && (inBar === 3 || inBar === 7) && Math.random() < 0.8) this.taiko(t, 0.08 * drumGain, 1.4);
      if (hot > 0.6 && (inBar === 2 || inBar === 6)) this.rim(t, 0.035 * drumGain);
    }
  }

  // ---- instruments ---------------------------------------------------------

  private pad(chord: Chord, t: number, dur: number): void {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = this.mood === 'hub' ? 1100 : 900 + this.intensity * 500;
    f.Q.value = 0.5;
    const g = ctx.createGain();
    const peak = 0.03;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + Math.min(1.2, dur * 0.35));
    g.gain.setValueAtTime(peak, t + dur * 0.75);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.8);
    f.connect(g);
    g.connect(this.bus);
    const send = ctx.createGain();
    send.gain.value = 0.5;
    g.connect(send).connect(this.reverb);
    for (const n of chord.tones) {
      for (const [type, det, lvl] of [
        ['sawtooth', -7, 0.35],
        ['triangle', 5, 1],
      ] as const) {
        const o = ctx.createOscillator();
        const og = ctx.createGain();
        o.type = type;
        o.frequency.value = mtof(n);
        o.detune.value = det;
        og.gain.value = lvl;
        o.connect(og).connect(f);
        o.start(t);
        o.stop(t + dur + 0.9);
      }
    }
  }

  private bass(note: number, t: number, dur: number, gain: number): void {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o2.type = 'triangle';
    o.frequency.value = mtof(note);
    o2.frequency.value = mtof(note);
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    o2.connect(g2).connect(g);
    g.connect(this.bus);
    o.start(t);
    o2.start(t);
    o.stop(t + dur + 0.05);
    o2.stop(t + dur + 0.05);
  }

  private harp(note: number, t: number, dur: number, gain: number): void {
    const ctx = this.ctx;
    const freq = mtof(note);
    const o = ctx.createOscillator();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = freq;
    f.type = 'lowpass';
    f.frequency.setValueAtTime(freq * 5, t);
    f.frequency.exponentialRampToValueAtTime(freq * 1.2, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.bus);
    const send = ctx.createGain();
    send.gain.value = 0.6;
    g.connect(send).connect(this.reverb);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private flute(note: number, t: number, dur: number, gain: number): void {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const vib = ctx.createOscillator();
    const vibG = ctx.createGain();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = mtof(note);
    vib.frequency.value = 5.2;
    vibG.gain.setValueAtTime(0, t);
    vibG.gain.linearRampToValueAtTime(mtof(note) * 0.008, t + Math.min(0.4, dur * 0.6));
    vib.connect(vibG).connect(o.frequency);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.09);
    g.gain.setValueAtTime(gain, t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.15);
    // breath noise
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = mtof(note) * 2;
    nf.Q.value = 6;
    const ng = ctx.createGain();
    ng.gain.value = 0.12;
    n.connect(nf).connect(ng).connect(g);
    o.connect(g).connect(this.bus);
    const send = ctx.createGain();
    send.gain.value = 0.7;
    g.connect(send).connect(this.reverb);
    o.start(t);
    vib.start(t);
    n.start(t, Math.random() * 0.5);
    const end = t + dur + 0.2;
    o.stop(end);
    vib.stop(end);
    n.stop(end);
  }

  private taiko(t: number, gain: number, pitch = 1): void {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(95 * pitch, t);
    o.frequency.exponentialRampToValueAtTime(42 * pitch, t + 0.35);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    o.connect(g).connect(this.bus);
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    const nf = ctx.createBiquadFilter();
    nf.type = 'lowpass';
    nf.frequency.value = 700;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(gain * 0.5, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    n.connect(nf).connect(ng).connect(this.bus);
    const send = ctx.createGain();
    send.gain.value = 0.3;
    g.connect(send).connect(this.reverb);
    o.start(t);
    o.stop(t + 0.6);
    n.start(t, Math.random() * 0.5);
    n.stop(t + 0.15);
  }

  private rim(t: number, gain: number): void {
    const ctx = this.ctx;
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 2200;
    f.Q.value = 2.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    n.connect(f).connect(g).connect(this.bus);
    n.start(t, Math.random() * 0.5);
    n.stop(t + 0.1);
  }
}
