import * as THREE from 'three';

/**
 * Pooled GPU point particles for battle effects: projectile trails, muzzle flashes, impact bursts,
 * smoke and sparkles. One pool per blend mode (additive glow vs. alpha-blended smoke/dust).
 * Particles live in flat typed arrays and dead ones are swap-removed so the draw range stays tight.
 */
export interface ParticleSpec {
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  life: number;
  size: number;
  /** Size at end of life (defaults to size). */
  size1?: number;
  color: number;
  /** Colour at end of life (defaults to color). */
  color1?: number;
  alpha?: number;
  /** Downward acceleration (world units / s^2). Negative values float upward. */
  gravity?: number;
  /** Fraction of velocity kept per second (1 = no drag). */
  drag?: number;
}

const VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute float aAlpha;
  attribute float aSize;
  uniform float uScale;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uScale / max(1.0, -mv.z);
  }
`;

const FRAG = /* glsl */ `
  uniform float uSoft;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float a = pow(1.0 - d, uSoft) * vAlpha;
    gl_FragColor = vec4(vColor, a);
  }
`;

class ParticlePool {
  readonly points: THREE.Points;
  private readonly cap: number;
  private count = 0;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly alpha: Float32Array;
  private readonly size: Float32Array;
  // CPU-only state, 16 floats per particle
  private readonly st: Float32Array;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.ShaderMaterial;

  constructor(cap: number, additive: boolean) {
    this.cap = cap;
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 3);
    this.alpha = new Float32Array(cap);
    this.size = new Float32Array(cap);
    this.st = new Float32Array(cap * 16);
    this.geo = new THREE.BufferGeometry();
    const mk = (arr: Float32Array, n: number) => {
      const a = new THREE.BufferAttribute(arr, n);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.geo.setAttribute('position', mk(this.pos, 3));
    this.geo.setAttribute('aColor', mk(this.col, 3));
    this.geo.setAttribute('aAlpha', mk(this.alpha, 1));
    this.geo.setAttribute('aSize', mk(this.size, 1));
    this.geo.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uScale: { value: 1000 }, uSoft: { value: additive ? 1.6 : 1.1 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 7 : 5;
  }

  setScale(s: number): void {
    this.mat.uniforms.uScale.value = s;
  }

  spawn(p: ParticleSpec): void {
    if (this.count >= this.cap) return;
    const i = this.count++;
    const s = this.st;
    const o = i * 16;
    s[o] = p.vx ?? 0;
    s[o + 1] = p.vy ?? 0;
    s[o + 2] = p.vz ?? 0;
    s[o + 3] = -1; // age; negative = born this frame (not aged until its first draw)
    s[o + 4] = Math.max(0.01, p.life);
    s[o + 5] = p.size;
    s[o + 6] = p.size1 ?? p.size;
    const c0 = p.color;
    const c1 = p.color1 ?? p.color;
    s[o + 7] = ((c0 >> 16) & 255) / 255;
    s[o + 8] = ((c0 >> 8) & 255) / 255;
    s[o + 9] = (c0 & 255) / 255;
    s[o + 10] = ((c1 >> 16) & 255) / 255;
    s[o + 11] = ((c1 >> 8) & 255) / 255;
    s[o + 12] = (c1 & 255) / 255;
    s[o + 13] = p.alpha ?? 1;
    s[o + 14] = p.gravity ?? 0;
    s[o + 15] = p.drag ?? 1;
    this.pos[i * 3] = p.x;
    this.pos[i * 3 + 1] = p.y;
    this.pos[i * 3 + 2] = p.z;
  }

  private kill(i: number): void {
    const last = --this.count;
    if (i === last) return;
    this.st.copyWithin(i * 16, last * 16, last * 16 + 16);
    this.pos.copyWithin(i * 3, last * 3, last * 3 + 3);
  }

  update(dt: number): void {
    const s = this.st;
    for (let i = 0; i < this.count; ) {
      const o = i * 16;
      if (s[o + 3] < 0) s[o + 3] = 0;
      else s[o + 3] += dt;
      const t = s[o + 3] / s[o + 4];
      if (t >= 1) {
        this.kill(i);
        continue;
      }
      const drag = Math.pow(s[o + 15], dt);
      s[o] *= drag;
      s[o + 2] *= drag;
      s[o + 1] = s[o + 1] * drag - s[o + 14] * dt;
      const pi = i * 3;
      this.pos[pi] += s[o] * dt;
      this.pos[pi + 1] += s[o + 1] * dt;
      this.pos[pi + 2] += s[o + 2] * dt;
      this.col[pi] = s[o + 7] + (s[o + 10] - s[o + 7]) * t;
      this.col[pi + 1] = s[o + 8] + (s[o + 11] - s[o + 8]) * t;
      this.col[pi + 2] = s[o + 9] + (s[o + 12] - s[o + 9]) * t;
      // Quick fade-in (skipped for flickers that live a frame or two), then ease out
      const fade = (s[o + 4] > 0.3 ? Math.min(1, t * 10) : 1) * (1 - t * t);
      this.alpha[i] = s[o + 13] * fade;
      this.size[i] = s[o + 5] + (s[o + 6] - s[o + 5]) * t;
      i++;
    }
    this.geo.setDrawRange(0, this.count);
    if (this.count > 0) {
      for (const name of ['position', 'aColor', 'aAlpha', 'aSize']) {
        const a = this.geo.getAttribute(name) as THREE.BufferAttribute;
        a.clearUpdateRanges();
        a.addUpdateRange(0, this.count * a.itemSize);
        a.needsUpdate = true;
      }
    }
  }

  clear(): void {
    this.count = 0;
    this.geo.setDrawRange(0, 0);
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class BattleParticles {
  readonly group = new THREE.Group();
  readonly glow: ParticlePool;
  readonly smoke: ParticlePool;
  /** 0..1 multiplier on particle counts (lower on the fast graphics tier). */
  density = 1;

  constructor() {
    this.glow = new ParticlePool(4000, true);
    this.smoke = new ParticlePool(1600, false);
    this.group.add(this.smoke.points, this.glow.points);
  }

  /** Pixel scale for world-sized points: viewport height / (2 tan(fov/2)). */
  setViewport(heightPx: number, fovDeg: number, pixelRatio: number): void {
    const s = (heightPx * pixelRatio) / (2 * Math.tan((fovDeg * Math.PI) / 360));
    this.glow.setScale(s);
    this.smoke.setScale(s);
  }

  update(dt: number): void {
    this.glow.update(dt);
    this.smoke.update(dt);
  }

  clear(): void {
    this.glow.clear();
    this.smoke.clear();
  }

  dispose(): void {
    this.glow.dispose();
    this.smoke.dispose();
  }

  /** Integer spawn count for an expected (possibly fractional) number, scaled by density. */
  rate(k: number): number {
    return this.n(k);
  }

  private n(k: number): number {
    const v = k * this.density;
    return Math.floor(v) + (Math.random() < v - Math.floor(v) ? 1 : 0);
  }

  // ---------------------------------------------------------------- trails

  trail(type: string, x: number, y: number, z: number, dt: number): void {
    switch (type) {
      case 'fireball':
        for (let k = this.n(dt * 70); k > 0; k--)
          this.glow.spawn({ x: x + rand(-1.5, 1.5), y: y + rand(-1.5, 1.5), z: z + rand(-1.5, 1.5), vy: rand(4, 14), life: rand(0.25, 0.45), size: rand(6, 9), size1: 1.5, color: 0xffe08a, color1: 0xb91c1c, alpha: 0.9 });
        if (Math.random() < dt * 14 * this.density)
          this.smoke.spawn({ x, y, z, vy: 10, life: 0.6, size: 4, size1: 9, color: 0x57534e, alpha: 0.35 });
        break;
      case 'boulder':
        for (let k = this.n(dt * 40); k > 0; k--)
          this.glow.spawn({ x: x + rand(-3, 3), y: y + rand(-2, 3), z: z + rand(-3, 3), vy: rand(6, 16), life: rand(0.25, 0.5), size: rand(5, 9), size1: 1, color: 0xfde68a, color1: 0xc2410c, alpha: 0.85 });
        for (let k = this.n(dt * 26); k > 0; k--)
          this.smoke.spawn({ x: x + rand(-2, 2), y, z: z + rand(-2, 2), vy: rand(4, 10), life: rand(0.7, 1.1), size: rand(5, 8), size1: rand(14, 20), color: 0x44403c, color1: 0x78716c, alpha: 0.42, drag: 0.6 });
        break;
      case 'frostbolt':
        for (let k = this.n(dt * 50); k > 0; k--)
          this.glow.spawn({ x: x + rand(-2, 2), y: y + rand(-2, 2), z: z + rand(-2, 2), vy: rand(-6, 2), life: rand(0.3, 0.55), size: rand(2.5, 5), size1: 0.5, color: 0xe0f2fe, color1: 0x0ea5e9, alpha: 0.9, gravity: 10 });
        break;
      case 'lightning':
        for (let k = this.n(dt * 60); k > 0; k--)
          this.glow.spawn({ x: x + rand(-3, 3), y: y + rand(-3, 3), z: z + rand(-3, 3), vx: rand(-30, 30), vy: rand(-30, 30), vz: rand(-30, 30), life: rand(0.08, 0.18), size: rand(2, 4), color: 0xf0f9ff, color1: 0x60a5fa, drag: 0.02 });
        break;
      case 'holy':
        for (let k = this.n(dt * 45); k > 0; k--)
          this.glow.spawn({ x: x + rand(-2, 2), y: y + rand(-2, 2), z: z + rand(-2, 2), vy: rand(2, 10), life: rand(0.3, 0.6), size: rand(3, 6), size1: 0.5, color: 0xfffbeb, color1: 0xfacc15, alpha: 0.85 });
        break;
      case 'venom':
        for (let k = this.n(dt * 30); k > 0; k--)
          this.glow.spawn({ x: x + rand(-1.5, 1.5), y, z: z + rand(-1.5, 1.5), vy: rand(-4, 0), life: rand(0.3, 0.5), size: rand(2.5, 4.5), size1: 1, color: 0xbef264, color1: 0x15803d, alpha: 0.75, gravity: 60 });
        break;
      case 'bullet':
        if (Math.random() < dt * 40 * this.density) this.glow.spawn({ x, y, z, life: 0.12, size: 3, size1: 1, color: 0xfff7cc, color1: 0xf59e0b, alpha: 0.8 });
        break;
      default:
        break;
    }
  }

  // ------------------------------------------------------------- one-shots

  muzzle(x: number, y: number, z: number, dirX: number, dirZ: number): void {
    for (let k = this.n(6); k > 0; k--) {
      const sp = rand(40, 110);
      this.glow.spawn({ x, y, z, vx: dirX * sp + rand(-15, 15), vy: rand(-5, 15), vz: dirZ * sp + rand(-15, 15), life: rand(0.06, 0.14), size: rand(4, 7), size1: 1, color: 0xfffbeb, color1: 0xf97316, drag: 0.02 });
    }
    for (let k = this.n(3); k > 0; k--)
      this.smoke.spawn({ x: x + dirX * 4, y, z: z + dirZ * 4, vx: dirX * 14, vy: rand(6, 14), vz: dirZ * 14, life: rand(0.5, 0.8), size: 3, size1: rand(9, 12), color: 0xd6d3d1, alpha: 0.35, drag: 0.4 });
  }

  impact(type: string, x: number, y: number, z: number): void {
    switch (type) {
      case 'boulder':
        this.fireBurst(x, y, z, 1.25);
        for (let k = this.n(9); k > 0; k--) {
          const a = rand(0, Math.PI * 2);
          const sp = rand(40, 110);
          this.smoke.spawn({ x, y: y + 2, z, vx: Math.cos(a) * sp, vy: rand(70, 140), vz: Math.sin(a) * sp, life: rand(0.6, 0.9), size: rand(2.5, 4), color: 0x57534e, alpha: 0.95, gravity: 300 });
        }
        break;
      case 'fireball':
        this.fireBurst(x, y, z, 0.55);
        break;
      case 'frostbolt':
        for (let k = this.n(14); k > 0; k--) {
          const a = rand(0, Math.PI * 2);
          const sp = rand(30, 80);
          this.glow.spawn({ x, y, z, vx: Math.cos(a) * sp, vy: rand(20, 70), vz: Math.sin(a) * sp, life: rand(0.35, 0.6), size: rand(2.5, 5), size1: 0.5, color: 0xf0f9ff, color1: 0x38bdf8, gravity: 160, drag: 0.3 });
        }
        this.smoke.spawn({ x, y, z, life: 0.45, size: 8, size1: 22, color: 0xe0f2fe, alpha: 0.4 });
        break;
      case 'lightning':
        for (let k = this.n(12); k > 0; k--) {
          const a = rand(0, Math.PI * 2);
          const sp = rand(60, 150);
          this.glow.spawn({ x, y, z, vx: Math.cos(a) * sp, vy: rand(-30, 90), vz: Math.sin(a) * sp, life: rand(0.1, 0.22), size: rand(2, 4), color: 0xffffff, color1: 0x3b82f6, drag: 0.01 });
        }
        this.glow.spawn({ x, y, z, life: 0.16, size: 26, size1: 8, color: 0xbfdbfe, alpha: 0.7 });
        break;
      case 'holy':
        this.sparkle(x, y, z, 0xfffbeb, 0xfacc15, 12);
        break;
      case 'venom':
        for (let k = this.n(10); k > 0; k--) {
          const a = rand(0, Math.PI * 2);
          const sp = rand(25, 60);
          this.glow.spawn({ x, y, z, vx: Math.cos(a) * sp, vy: rand(20, 60), vz: Math.sin(a) * sp, life: rand(0.35, 0.55), size: rand(2.5, 4), size1: 1, color: 0xd9f99d, color1: 0x16a34a, alpha: 0.8, gravity: 220 });
        }
        break;
      case 'bullet':
        for (let k = this.n(5); k > 0; k--) {
          const a = rand(0, Math.PI * 2);
          const sp = rand(40, 90);
          this.glow.spawn({ x, y, z, vx: Math.cos(a) * sp, vy: rand(10, 50), vz: Math.sin(a) * sp, life: rand(0.08, 0.16), size: rand(1.5, 3), color: 0xfff7cc, color1: 0xf97316, gravity: 200, drag: 0.1 });
        }
        break;
      default:
        // arrows, spears, axes: a puff of dust and a couple of splinters
        for (let k = this.n(3); k > 0; k--)
          this.smoke.spawn({ x: x + rand(-3, 3), y: y - 4, z: z + rand(-3, 3), vy: rand(6, 14), life: rand(0.35, 0.55), size: 3, size1: 8, color: 0xa8a29e, alpha: 0.35 });
        break;
    }
  }

  /** Swelling fireball with sparks and a rising smoke column. */
  fireBurst(x: number, y: number, z: number, scale: number): void {
    const s = scale;
    for (let k = this.n(16 * s + 4); k > 0; k--) {
      const a = rand(0, Math.PI * 2);
      const sp = rand(10, 45) * s;
      this.glow.spawn({ x: x + rand(-4, 4) * s, y: y + rand(0, 6) * s, z: z + rand(-4, 4) * s, vx: Math.cos(a) * sp, vy: rand(15, 50) * s, vz: Math.sin(a) * sp, life: rand(0.3, 0.55), size: rand(10, 18) * s, size1: rand(2, 5), color: 0xfff1c1, color1: 0xc2410c, alpha: 0.9, drag: 0.15 });
    }
    for (let k = this.n(14 * s + 3); k > 0; k--) {
      const a = rand(0, Math.PI * 2);
      const sp = rand(60, 160) * s;
      this.glow.spawn({ x, y: y + 3, z, vx: Math.cos(a) * sp, vy: rand(40, 130) * s, vz: Math.sin(a) * sp, life: rand(0.35, 0.7), size: rand(2, 3.5), size1: 0.8, color: 0xfde68a, color1: 0xea580c, gravity: 260, drag: 0.5 });
    }
    for (let k = this.n(10 * s + 2); k > 0; k--) {
      const a = rand(0, Math.PI * 2);
      const sp = rand(8, 30) * s;
      this.smoke.spawn({ x: x + rand(-6, 6) * s, y: y + rand(4, 10) * s, z: z + rand(-6, 6) * s, vx: Math.cos(a) * sp, vy: rand(18, 40) * s, vz: Math.sin(a) * sp, life: rand(0.9, 1.6), size: rand(8, 12) * s, size1: rand(26, 40) * s, color: 0x292524, color1: 0x78716c, alpha: 0.5, drag: 0.5 });
    }
  }

  /** Rising motes for heals, buffs and holy impacts. */
  sparkle(x: number, y: number, z: number, c0: number, c1: number, count: number, radius = 10): void {
    for (let k = this.n(count); k > 0; k--) {
      const a = rand(0, Math.PI * 2);
      const r = rand(0, radius);
      this.glow.spawn({ x: x + Math.cos(a) * r, y: y + rand(-4, 6), z: z + Math.sin(a) * r, vx: Math.cos(a) * 6, vy: rand(18, 42), vz: Math.sin(a) * 6, life: rand(0.5, 0.9), size: rand(3, 6), size1: 0.6, color: c0, color1: c1, alpha: 0.9, drag: 0.4 });
    }
  }

  /** Billowing dust/smoke puffs on the ground (deaths, blinks, building rubble). */
  dust(x: number, y: number, z: number, radius: number, color: number, count: number): void {
    for (let k = this.n(count); k > 0; k--) {
      const a = rand(0, Math.PI * 2);
      const r = rand(0, radius * 0.5);
      const sp = rand(10, 30) * (radius / 30);
      this.smoke.spawn({ x: x + Math.cos(a) * r, y: y + rand(2, 8), z: z + Math.sin(a) * r, vx: Math.cos(a) * sp, vy: rand(8, 24), vz: Math.sin(a) * sp, life: rand(0.7, 1.3), size: radius * rand(0.25, 0.4), size1: radius * rand(0.7, 1.0), color, alpha: 0.45, drag: 0.35 });
    }
  }

  /** A forked electric arc between two points; call every frame while the bolt lives (it re-jags each time). */
  bolt(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, fade: number, dt: number): void {
    // Re-spawned every frame: each spark lives just past the next frame so the arc never blinks out
    const life = Math.max(0.012, dt * 1.1);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1) return;
    // Perpendicular on the ground plane plus straight up, for the zig-zag offsets
    const px = -dz / len;
    const pz = dx / len;
    const segs = Math.max(4, Math.round(len / 18));
    const pts: number[] = [];
    for (let k = 0; k <= segs; k++) {
      const t = k / segs;
      const taper = Math.sin(t * Math.PI);
      const side = (Math.random() - 0.5) * Math.min(40, len * 0.11) * taper;
      const up = (Math.random() - 0.5) * Math.min(26, len * 0.07) * taper;
      pts.push(x1 + dx * t + px * side, y1 + dy * t + up, z1 + dz * t + pz * side);
    }
    const a = 0.95 * fade;
    for (let k = 0; k < segs; k++) {
      const ax = pts[k * 3], ay = pts[k * 3 + 1], az = pts[k * 3 + 2];
      const bx = pts[k * 3 + 3], by = pts[k * 3 + 4], bz = pts[k * 3 + 5];
      const sl = Math.hypot(bx - ax, by - ay, bz - az);
      const steps = Math.max(1, Math.ceil(sl / 2));
      for (let j = 0; j < steps; j++) {
        const t = j / steps;
        const x = ax + (bx - ax) * t;
        const y = ay + (by - ay) * t;
        const z = az + (bz - az) * t;
        this.glow.spawn({ x, y, z, life, size: 3.6, size1: 2.4, color: 0xffffff, color1: 0x93c5fd, alpha: a });
        if (j % 3 === 0) this.glow.spawn({ x, y, z, life, size: 11, size1: 8, color: 0x3b82f6, alpha: a * 0.22 });
      }
      // Occasional short fork
      if (Math.random() < 0.18) {
        const fx = bx + (Math.random() - 0.5) * 24;
        const fy = by + (Math.random() - 0.3) * 16;
        const fz = bz + (Math.random() - 0.5) * 24;
        for (let j = 1; j <= 4; j++) {
          const t = j / 5;
          this.glow.spawn({ x: bx + (fx - bx) * t, y: by + (fy - by) * t, z: bz + (fz - bz) * t, life, size: 2.6, color: 0xdbeafe, color1: 0x3b82f6, alpha: a * 0.8 });
        }
      }
    }
    this.glow.spawn({ x: x2, y: y2, z: z2, life, size: 18, size1: 8, color: 0xbfdbfe, alpha: 0.55 * fade });
  }

  /** Continuous emitters for lingering ground spells. */
  areaTick(kind: string, x: number, y: number, z: number, radius: number, dt: number): void {
    const inDisc = () => {
      const a = rand(0, Math.PI * 2);
      const r = Math.sqrt(Math.random()) * radius;
      return [x + Math.cos(a) * r, z + Math.sin(a) * r];
    };
    if (kind === 'blizzard') {
      for (let k = this.n(dt * Math.min(260, radius * 1.4)); k > 0; k--) {
        const [px, pz] = inDisc();
        this.glow.spawn({ x: px + 14, y: y + rand(80, 120), z: pz - 7, vx: -28, vy: rand(-170, -125), vz: 14, life: rand(0.55, 0.72), size: rand(4, 7), size1: 2.5, color: 0xffffff, color1: 0x93c5fd, alpha: 0.95 });
      }
      // Shards shattering on the ground
      for (let k = this.n(dt * Math.min(60, radius * 0.35)); k > 0; k--) {
        const [px, pz] = inDisc();
        this.glow.spawn({ x: px, y: y + 3, z: pz, vx: rand(-30, 30), vy: rand(30, 60), vz: rand(-30, 30), life: rand(0.25, 0.4), size: rand(2.5, 4), size1: 0.8, color: 0xf0f9ff, color1: 0x38bdf8, gravity: 240 });
      }
      for (let k = this.n(dt * 7); k > 0; k--) {
        const [px, pz] = inDisc();
        this.smoke.spawn({ x: px, y: y + 4, z: pz, vx: rand(-8, 8), vy: rand(2, 6), vz: rand(-8, 8), life: rand(1.0, 1.5), size: radius * 0.25, size1: radius * 0.45, color: 0xe0f2fe, alpha: 0.22, drag: 0.5 });
      }
    } else if (kind === 'earthquake') {
      for (let k = this.n(dt * 12); k > 0; k--) {
        const [px, pz] = inDisc();
        this.smoke.spawn({ x: px, y: y + 3, z: pz, vx: rand(-10, 10), vy: rand(10, 22), vz: rand(-10, 10), life: rand(0.8, 1.2), size: rand(10, 16), size1: rand(26, 36), color: 0x8a7254, alpha: 0.4, drag: 0.4 });
      }
      for (let k = this.n(dt * 18); k > 0; k--) {
        const [px, pz] = inDisc();
        this.smoke.spawn({ x: px, y: y + 2, z: pz, vx: rand(-20, 20), vy: rand(60, 120), vz: rand(-20, 20), life: rand(0.4, 0.7), size: rand(2.5, 4), color: 0x57534e, alpha: 0.95, gravity: 320 });
      }
    } else if (kind === 'healing_ward') {
      for (let k = this.n(dt * 18); k > 0; k--) {
        const [px, pz] = inDisc();
        this.glow.spawn({ x: px, y: y + rand(2, 8), z: pz, vy: rand(16, 34), life: rand(0.8, 1.3), size: rand(2.5, 4.5), size1: 0.5, color: 0xdcfce7, color1: 0x22c55e, alpha: 0.85, drag: 0.6 });
      }
      if (Math.random() < dt * 6 * this.density)
        this.glow.spawn({ x, y: y + 34, z, life: 0.5, size: 16, size1: 22, color: 0x86efac, alpha: 0.45 });
    } else if (kind === 'dragonfire') {
      // Heat shimmer: embers lifting from the marked ground before the strike
      for (let k = this.n(dt * 26); k > 0; k--) {
        const [px, pz] = inDisc();
        this.glow.spawn({ x: px, y: y + 3, z: pz, vy: rand(30, 70), life: rand(0.5, 0.9), size: rand(2.5, 4.5), size1: 0.6, color: 0xfdba74, color1: 0xdc2626, alpha: 0.9, drag: 0.3 });
      }
    } else if (kind === 'farsight') {
      for (let k = this.n(dt * 14); k > 0; k--) {
        const a = rand(0, Math.PI * 2);
        const r = rand(0, 14);
        this.glow.spawn({ x: x + Math.cos(a) * r, y: y + rand(0, 20), z: z + Math.sin(a) * r, vy: rand(40, 80), life: rand(0.8, 1.2), size: rand(3, 5), size1: 0.8, color: 0xe0f2fe, color1: 0x60a5fa, alpha: 0.8 });
      }
    }
  }

  /** Ice shards bursting outward over an area (blizzard, frost nova). */
  frost(x: number, y: number, z: number, radius: number): void {
    const count = Math.min(40, 10 + radius * 0.2);
    for (let k = this.n(count); k > 0; k--) {
      const a = rand(0, Math.PI * 2);
      const r = Math.sqrt(Math.random()) * radius;
      this.glow.spawn({ x: x + Math.cos(a) * r, y: y + rand(30, 80), z: z + Math.sin(a) * r, vy: rand(-120, -60), life: rand(0.35, 0.6), size: rand(2.5, 4.5), size1: 1.5, color: 0xf0f9ff, color1: 0x7dd3fc, alpha: 0.9 });
    }
  }
}
