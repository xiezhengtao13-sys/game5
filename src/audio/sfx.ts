import type { SfxCallback } from '../engine/game';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  muted = false;
  private lastHitTime = 0;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  play: SfxCallback = (event) => {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Rate-limit frequent combat SFX
    if (event === 'hit' || event === 'arrow') {
      if (now - this.lastHitTime < 0.08) return;
      this.lastHitTime = now;
    }

    switch (event) {
      case 'select':
        this.tone(ctx, 520, 680, 0.06, 'triangle', 0.07);
        break;
      case 'order':
        this.tone(ctx, 420, 580, 0.07, 'sine', 0.08);
        break;
      case 'attack':
        this.tone(ctx, 320, 180, 0.09, 'sawtooth', 0.07);
        break;
      case 'hit':
        this.tone(ctx, 180, 75, 0.07, 'square', 0.06);
        break;
      case 'arrow':
        this.tone(ctx, 760, 280, 0.08, 'triangle', 0.05);
        break;
      case 'spell':
        this.tone(ctx, 380, 880, 0.18, 'sine', 0.1);
        this.tone(ctx, 560, 1120, 0.22, 'triangle', 0.06, 0.05);
        break;
      case 'build':
        this.tone(ctx, 210, 130, 0.08, 'square', 0.08);
        this.tone(ctx, 240, 150, 0.08, 'square', 0.06, 0.11);
        break;
      case 'complete':
        this.tone(ctx, 440, 440, 0.1, 'triangle', 0.09, 0);
        this.tone(ctx, 554, 554, 0.1, 'triangle', 0.09, 0.09);
        this.tone(ctx, 659, 659, 0.18, 'triangle', 0.1, 0.18);
        break;
      case 'gold':
        this.tone(ctx, 980, 1320, 0.09, 'sine', 0.08);
        break;
      case 'levelup':
        [440, 554, 659, 880].forEach((f, idx) => {
          this.tone(ctx, f, f * 1.02, 0.18, 'triangle', 0.11, idx * 0.08);
        });
        break;
      case 'death':
        this.tone(ctx, 190, 55, 0.18, 'sawtooth', 0.07);
        break;
      case 'alert':
        this.tone(ctx, 320, 310, 0.14, 'sawtooth', 0.08, 0);
        this.tone(ctx, 260, 240, 0.2, 'sawtooth', 0.08, 0.16);
        break;
      case 'victory':
        [523, 659, 784, 1046].forEach((f, idx) => {
          this.tone(ctx, f, f, 0.28, 'triangle', 0.12, idx * 0.12);
        });
        break;
      case 'defeat':
        [392, 349, 311, 261].forEach((f, idx) => {
          this.tone(ctx, f, f * 0.96, 0.28, 'sawtooth', 0.09, idx * 0.15);
        });
        break;
    }
  };

  private tone(
    ctx: AudioContext,
    f1: number,
    f2: number,
    dur: number,
    type: OscillatorType,
    gainVal: number,
    delay = 0
  ): void {
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f1, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f2), start + dur);
    gain.gain.setValueAtTime(gainVal, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }
}
