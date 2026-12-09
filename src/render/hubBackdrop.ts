/**
 * Painted night backdrop behind the hub: layered mountains, a lit castle on the ridge, mist and
 * drifting embers. The scenery is painted once per resize into an offscreen canvas; each frame
 * only blits it and draws a few dozen embers, at ~30 fps.
 */

interface Ember {
  x: number;
  y: number;
  vy: number;
  phase: number;
  size: number;
  hue: number;
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class HubBackdrop {
  readonly el: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private scenery: HTMLCanvasElement;
  private embers: Ember[] = [];
  private raf = 0;
  private last = 0;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private windows: Array<{ x: number; y: number; w: number; h: number; phase: number }> = [];

  constructor() {
    this.el = document.createElement('canvas');
    this.el.className = 'hub-backdrop';
    this.ctx = this.el.getContext('2d')!;
    this.scenery = document.createElement('canvas');
    window.addEventListener('resize', this.onResize);
    this.onResize();
    const rnd = seeded(7);
    for (let i = 0; i < 46; i++) {
      this.embers.push({
        x: rnd(),
        y: rnd(),
        vy: 0.012 + rnd() * 0.03,
        phase: rnd() * Math.PI * 2,
        size: 0.8 + rnd() * 1.8,
        hue: 28 + rnd() * 22,
      });
    }
    this.raf = requestAnimationFrame(this.loop);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    this.el.remove();
  }

  private onResize = (): void => {
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    for (const c of [this.el, this.scenery]) {
      c.width = Math.round(this.w * this.dpr);
      c.height = Math.round(this.h * this.dpr);
    }
    this.paintScenery();
  };

  private paintScenery(): void {
    const g = this.scenery.getContext('2d')!;
    const { w, h } = this;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const rnd = seeded(1234);

    // Sky
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#070c1a');
    sky.addColorStop(0.45, '#14223f');
    sky.addColorStop(0.72, '#1d2a48');
    sky.addColorStop(1, '#090e19');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);

    // Moon glow
    const mx = w * 0.8;
    const my = h * 0.2;
    const glow = g.createRadialGradient(mx, my, 0, mx, my, h * 0.55);
    glow.addColorStop(0, 'rgba(253, 230, 170, 0.28)');
    glow.addColorStop(0.25, 'rgba(160, 170, 220, 0.1)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255, 244, 214, 0.85)';
    g.beginPath();
    g.arc(mx, my, Math.max(14, h * 0.032), 0, Math.PI * 2);
    g.fill();

    // Stars
    for (let i = 0; i < 160; i++) {
      const x = rnd() * w;
      const y = rnd() * h * 0.55;
      g.fillStyle = `rgba(226, 232, 240, ${0.15 + rnd() * 0.5})`;
      g.fillRect(x, y, rnd() < 0.1 ? 2 : 1, rnd() < 0.1 ? 2 : 1);
    }

    // Mountain ranges, far to near
    const ridge = (base: number, amp: number, freq: number, seed: number) => {
      const r = seeded(seed);
      const p1 = r() * 10;
      const p2 = r() * 10;
      const p3 = r() * 10;
      return (x: number) =>
        h * base -
        amp * h * (0.55 * Math.sin(x / w * freq * 6.28 + p1) + 0.3 * Math.sin(x / w * freq * 15.1 + p2) + 0.15 * Math.abs(Math.sin(x / w * freq * 41 + p3)));
    };
    const layers: Array<[number, number, number, string]> = [
      [0.56, 0.09, 1.3, '#1b2a4c'],
      [0.66, 0.07, 1.9, '#141f3a'],
      [0.8, 0.05, 2.4, '#0c1427'],
    ];
    layers.forEach(([base, amp, freq, col], li) => {
      const f = ridge(base, amp, freq, 99 + li * 17);
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x <= w; x += 6) g.lineTo(x, f(x));
      g.lineTo(w, h);
      g.closePath();
      g.fill();
      // Mist sitting in front of each range
      const mist = g.createLinearGradient(0, h * (base - 0.02), 0, h * (base + 0.12));
      mist.addColorStop(0, 'rgba(148, 163, 200, 0)');
      mist.addColorStop(0.5, `rgba(148, 163, 200, ${0.05 + li * 0.02})`);
      mist.addColorStop(1, 'rgba(148, 163, 200, 0)');
      g.fillStyle = mist;
      g.fillRect(0, h * (base - 0.02), w, h * 0.14);
    });

    // Castle on the near ridge
    const near = ridge(0.8, 0.05, 2.4, 99 + 2 * 17);
    const cx = w * 0.74;
    const s = Math.max(0.7, h / 900);
    const ground = near(cx) + 6 * s;
    g.fillStyle = '#080d1a';
    this.windows = [];
    const tower = (x: number, tw: number, th: number, roof: number) => {
      g.fillRect(x - tw / 2, ground - th, tw, th);
      g.beginPath();
      g.moveTo(x - tw / 2 - 3 * s, ground - th);
      g.lineTo(x, ground - th - roof);
      g.lineTo(x + tw / 2 + 3 * s, ground - th);
      g.closePath();
      g.fill();
      // banner pole
      g.fillRect(x - 0.6 * s, ground - th - roof - 12 * s, 1.2 * s, 12 * s);
      g.fillRect(x, ground - th - roof - 12 * s, 7 * s, 4 * s);
      for (let k = 0; k < Math.floor(th / (22 * s)); k++) {
        if (rnd() < 0.55) {
          this.windows.push({ x: x - 1.6 * s, y: ground - th + 10 * s + k * 22 * s, w: 3.2 * s, h: 6 * s, phase: rnd() * 6 });
        }
      }
    };
    // Curtain wall with crenellations
    const wallW = 260 * s;
    const wallH = 46 * s;
    g.fillRect(cx - wallW / 2, ground - wallH, wallW, wallH + 30 * s);
    for (let x = cx - wallW / 2; x < cx + wallW / 2; x += 10 * s) g.fillRect(x, ground - wallH - 6 * s, 6 * s, 6 * s);
    tower(cx - wallW / 2, 30 * s, 92 * s, 34 * s);
    tower(cx + wallW / 2, 30 * s, 88 * s, 32 * s);
    tower(cx - 62 * s, 34 * s, 128 * s, 42 * s);
    tower(cx + 58 * s, 32 * s, 118 * s, 40 * s);
    tower(cx, 52 * s, 170 * s, 58 * s);
    // Gate glow
    const gate = g.createRadialGradient(cx, ground - 12 * s, 0, cx, ground - 12 * s, 60 * s);
    gate.addColorStop(0, 'rgba(251, 191, 36, 0.35)');
    gate.addColorStop(1, 'rgba(251, 191, 36, 0)');
    g.fillStyle = gate;
    g.fillRect(cx - 60 * s, ground - 72 * s, 120 * s, 90 * s);
    g.fillStyle = 'rgba(253, 186, 116, 0.75)';
    g.beginPath();
    g.moveTo(cx - 9 * s, ground);
    g.lineTo(cx - 9 * s, ground - 16 * s);
    g.quadraticCurveTo(cx, ground - 26 * s, cx + 9 * s, ground - 16 * s);
    g.lineTo(cx + 9 * s, ground);
    g.fill();

    // Foreground hill shading and vignette
    const fg = g.createLinearGradient(0, h * 0.82, 0, h);
    fg.addColorStop(0, 'rgba(5, 8, 16, 0)');
    fg.addColorStop(1, 'rgba(5, 8, 16, 0.85)');
    g.fillStyle = fg;
    g.fillRect(0, h * 0.82, w, h * 0.18);
    const vig = g.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.35, w / 2, h * 0.5, Math.max(w, h) * 0.8);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(0, 0, 0, 0.6)');
    g.fillStyle = vig;
    g.fillRect(0, 0, w, h);
  }

  private loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    if (!this.el.isConnected || document.hidden) return;
    if (now - this.last < 33) return;
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const c = this.ctx;
    const { w, h } = this;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(this.scenery, 0, 0);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const t = now / 1000;

    // Castle windows flicker like candlelight
    for (const win of this.windows) {
      const a = 0.55 + 0.35 * Math.sin(t * 2.3 + win.phase) * Math.sin(t * 0.7 + win.phase * 2);
      c.fillStyle = `rgba(253, 200, 120, ${a.toFixed(3)})`;
      c.fillRect(win.x, win.y, win.w, win.h);
    }

    c.globalCompositeOperation = 'lighter';
    for (const e of this.embers) {
      e.y -= e.vy * dt;
      if (e.y < -0.02) {
        e.y = 1.02;
        e.x = Math.random();
      }
      const x = (e.x + Math.sin(t * 0.6 + e.phase) * 0.012) * w;
      const y = e.y * h;
      const a = 0.3 + 0.5 * (0.5 + 0.5 * Math.sin(t * 2 + e.phase * 3)) * Math.min(1, (1.02 - e.y) * 3);
      const r = e.size * 3.2;
      const grad = c.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, `hsla(${e.hue}, 100%, 62%, ${a.toFixed(3)})`);
      grad.addColorStop(1, `hsla(${e.hue}, 100%, 50%, 0)`);
      c.fillStyle = grad;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    c.globalCompositeOperation = 'source-over';
  };
}
