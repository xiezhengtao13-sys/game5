import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TeamId } from '../types';
import { createRoofShingleTextures, createStoneMasonryTextures, createTimberTextures } from './textures3d';

/**
 * Stylized medieval-fantasy architecture kit.
 *
 * Every building is assembled from a small set of reusable parts (stone plinths, masonry,
 * half-timbered walls, shingle/thatch roofs, round towers, battlements, banners, doors,
 * windows and yard clutter). Static parts are merged into one mesh per material and the
 * finished model is cached per (building type, team) and cloned, so a large base costs only
 * a handful of draw calls.
 *
 * Team colour is used as an accent (banners, flags, roof tint) instead of flooding whole
 * buildings, which keeps the scene readable and believable.
 */

export interface BuildingModel {
  group: THREE.Group;
  banner?: THREE.Object3D;
  glowOrb?: THREE.Object3D;
  height: number;
}

// ---------------------------------------------------------------------------
// Procedural textures
// ---------------------------------------------------------------------------

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return [c, c.getContext('2d')!];
}

function rnd(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function texFrom(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function plasterTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(128);
  ctx.fillStyle = '#e4d8bd';
  ctx.fillRect(0, 0, 128, 128);
  const r = rnd(77);
  for (let i = 0; i < 900; i++) {
    const v = r();
    ctx.fillStyle = v > 0.5 ? `rgba(255,250,235,${0.05 + r() * 0.08})` : `rgba(120,96,60,${0.04 + r() * 0.07})`;
    ctx.fillRect(r() * 128, r() * 128, 2 + r() * 5, 2 + r() * 4);
  }
  // Weathering streaks near the bottom
  const g = ctx.createLinearGradient(0, 80, 0, 128);
  g.addColorStop(0, 'rgba(90,70,40,0)');
  g.addColorStop(1, 'rgba(90,70,40,0.16)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return texFrom(c);
}

function thatchTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(128);
  ctx.fillStyle = '#b48d45';
  ctx.fillRect(0, 0, 128, 128);
  const r = rnd(91);
  for (let row = 0; row < 8; row++) {
    const y0 = row * 16;
    for (let i = 0; i < 90; i++) {
      const x = r() * 128;
      const len = 10 + r() * 8;
      const tone = r();
      ctx.strokeStyle =
        tone > 0.66 ? 'rgba(235,205,130,0.55)' : tone > 0.33 ? 'rgba(160,118,52,0.55)' : 'rgba(110,78,34,0.5)';
      ctx.lineWidth = 1 + r();
      ctx.beginPath();
      ctx.moveTo(x, y0);
      ctx.lineTo(x + (r() - 0.5) * 3, y0 + len);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(70,48,20,0.35)';
    ctx.fillRect(0, y0 + 14, 128, 2);
  }
  return texFrom(c);
}

function hideTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(128);
  ctx.fillStyle = '#9a7048';
  ctx.fillRect(0, 0, 128, 128);
  const r = rnd(55);
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = r() > 0.5 ? 'rgba(60,36,18,0.12)' : 'rgba(220,180,130,0.1)';
    ctx.beginPath();
    ctx.ellipse(r() * 128, r() * 128, 3 + r() * 9, 2 + r() * 6, r() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  // Patch seams with stitches
  ctx.strokeStyle = 'rgba(40,24,10,0.7)';
  ctx.lineWidth = 2;
  ctx.strokeRect(2, 2, 124, 124);
  ctx.strokeStyle = 'rgba(230,210,170,0.8)';
  ctx.lineWidth = 1.2;
  for (let i = 6; i < 128; i += 9) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 3, 5);
    ctx.moveTo(0, i);
    ctx.lineTo(5, i + 3);
    ctx.stroke();
  }
  return texFrom(c);
}

function bannerTexture(teamHex: string, trimHex: string, emblem: 'crown' | 'axe' | 'skull' | 'none'): THREE.CanvasTexture {
  const w = 64;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = teamHex;
  ctx.fillRect(0, 0, w, h);
  // Fabric weave + shading
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, 'rgba(0,0,0,0.25)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.08)');
  g.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = trimHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, w - 8, h - 8);
  ctx.fillStyle = trimHex;
  ctx.strokeStyle = trimHex;
  if (emblem === 'crown') {
    ctx.beginPath();
    ctx.moveTo(16, 66);
    ctx.lineTo(16, 44);
    ctx.lineTo(24, 54);
    ctx.lineTo(32, 38);
    ctx.lineTo(40, 54);
    ctx.lineTo(48, 44);
    ctx.lineTo(48, 66);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(14, 68, 36, 5);
  } else if (emblem === 'axe') {
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(32, 30);
    ctx.lineTo(32, 92);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(32, 40);
    ctx.quadraticCurveTo(54, 34, 52, 60);
    ctx.quadraticCurveTo(40, 54, 32, 58);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(32, 40);
    ctx.quadraticCurveTo(10, 34, 12, 60);
    ctx.quadraticCurveTo(24, 54, 32, 58);
    ctx.closePath();
    ctx.fill();
  } else if (emblem === 'skull') {
    ctx.beginPath();
    ctx.arc(32, 52, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(24, 60, 16, 10);
    ctx.fillStyle = teamHex;
    ctx.beginPath();
    ctx.arc(27, 52, 3.5, 0, Math.PI * 2);
    ctx.arc(37, 52, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // Swallow-tail bottom cut
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.moveTo(18, h);
  ctx.lineTo(32, h - 16);
  ctx.lineTo(46, h);
  ctx.closePath();
  ctx.fill();
  return texFrom(c);
}

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------

const TEAM_HEX: Record<number, string> = { 0: '#2c5dbf', 1: '#b3302a', 2: '#b7791f', 3: '#3f7f3a' };
const TEAM_ROOF: Record<number, [string, string, string]> = {
  0: ['#5b7fb0', '#3f5f8f', '#22344f'],
  1: ['#a95543', '#86392b', '#4a1c14'],
  2: ['#8a7f6e', '#6b6253', '#3b352c'],
  3: ['#6f8a5a', '#536d42', '#2c3b22'],
};

class ArchMaterials {
  stone: THREE.MeshStandardMaterial;
  stoneDark: THREE.MeshStandardMaterial;
  plaster: THREE.MeshStandardMaterial;
  timber: THREE.MeshStandardMaterial;
  plank: THREE.MeshStandardMaterial;
  thatch: THREE.MeshStandardMaterial;
  hide: THREE.MeshStandardMaterial;
  bone: THREE.MeshStandardMaterial;
  iron: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  fire: THREE.MeshStandardMaterial;
  water: THREE.MeshStandardMaterial;
  crystal: THREE.MeshStandardMaterial;
  arcane: THREE.MeshStandardMaterial;
  earth: THREE.MeshStandardMaterial;
  rope: THREE.MeshStandardMaterial;
  hay: THREE.MeshStandardMaterial;
  goldOre: THREE.MeshStandardMaterial;
  rock: THREE.MeshStandardMaterial;
  shadowHole: THREE.MeshBasicMaterial;
  leaf: THREE.MeshStandardMaterial;
  private roofs = new Map<string, THREE.MeshStandardMaterial>();
  private banners = new Map<string, THREE.MeshStandardMaterial>();
  private cloths = new Map<string, THREE.MeshStandardMaterial>();

  constructor() {
    const stoneT = createStoneMasonryTextures('#b1aa9c', '#857e72');
    stoneT.map.repeat.set(1, 1);
    stoneT.bumpMap.repeat.set(1, 1);
    this.stone = new THREE.MeshStandardMaterial({ map: stoneT.map, bumpMap: stoneT.bumpMap, bumpScale: 1.6, roughness: 0.88 });
    const darkT = createStoneMasonryTextures('#7a756c', '#565149');
    darkT.map.repeat.set(1, 1);
    darkT.bumpMap.repeat.set(1, 1);
    this.stoneDark = new THREE.MeshStandardMaterial({ map: darkT.map, bumpMap: darkT.bumpMap, bumpScale: 1.8, roughness: 0.92 });
    this.plaster = new THREE.MeshStandardMaterial({ map: plasterTexture(), roughness: 0.93 });
    const timberT = createTimberTextures('#4a2f1c', '#634029');
    timberT.map.repeat.set(1, 1);
    this.timber = new THREE.MeshStandardMaterial({ map: timberT.map, roughness: 0.85 });
    const plankT = createTimberTextures('#8b5d34', '#a97a46');
    plankT.map.repeat.set(1, 1);
    plankT.bumpMap.repeat.set(1, 1);
    this.plank = new THREE.MeshStandardMaterial({ map: plankT.map, bumpMap: plankT.bumpMap, bumpScale: 1.2, roughness: 0.82 });
    this.thatch = new THREE.MeshStandardMaterial({ map: thatchTexture(), roughness: 0.96 });
    this.hide = new THREE.MeshStandardMaterial({ map: hideTexture(), roughness: 0.9, side: THREE.DoubleSide });
    this.bone = new THREE.MeshStandardMaterial({ color: 0xebe2cb, roughness: 0.6 });
    this.iron = new THREE.MeshStandardMaterial({ color: 0x3b4047, roughness: 0.42, metalness: 0.75 });
    this.gold = new THREE.MeshStandardMaterial({ color: 0xe2b23f, roughness: 0.3, metalness: 0.9, emissive: 0x3a2400, emissiveIntensity: 0.25 });
    this.glass = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffa53a, emissiveIntensity: 0.9, roughness: 0.3 });
    this.fire = new THREE.MeshStandardMaterial({ color: 0xffa040, emissive: 0xff6a10, emissiveIntensity: 1.8, roughness: 0.4 });
    this.water = new THREE.MeshStandardMaterial({ color: 0x3fb7c9, emissive: 0x0e6f88, emissiveIntensity: 0.45, roughness: 0.08, metalness: 0.1 });
    this.crystal = new THREE.MeshStandardMaterial({ color: 0x7dd3fc, emissive: 0x0ea5e9, emissiveIntensity: 1.1, roughness: 0.15, transparent: true, opacity: 0.92 });
    this.arcane = new THREE.MeshStandardMaterial({ color: 0xc4b5fd, emissive: 0x7c3aed, emissiveIntensity: 1.2, roughness: 0.2 });
    this.earth = new THREE.MeshStandardMaterial({ color: 0x6b5236, roughness: 1, flatShading: true });
    this.rope = new THREE.MeshStandardMaterial({ color: 0xb59a6a, roughness: 0.95 });
    this.hay = new THREE.MeshStandardMaterial({ map: thatchTexture(), color: 0xf0dc9a, roughness: 0.97 });
    this.goldOre = new THREE.MeshStandardMaterial({ color: 0xffc83d, emissive: 0xc77a00, emissiveIntensity: 0.65, roughness: 0.25, metalness: 0.8, flatShading: true });
    this.rock = new THREE.MeshStandardMaterial({ color: 0x8a8173, roughness: 0.95, flatShading: true });
    this.shadowHole = new THREE.MeshBasicMaterial({ color: 0x07080a });
    this.leaf = new THREE.MeshStandardMaterial({ color: 0x3f7d36, roughness: 0.9, flatShading: true });
  }

  roof(team: TeamId, kind: 'slate' | 'tile' = 'slate'): THREE.MeshStandardMaterial {
    const key = `${team}_${kind}`;
    let m = this.roofs.get(key);
    if (!m) {
      const cols = kind === 'tile' ? (['#b8653f', '#94492c', '#4f2414'] as [string, string, string]) : TEAM_ROOF[team] ?? TEAM_ROOF[2];
      const t = createRoofShingleTextures(cols[0], cols[1], cols[2]);
      t.map.repeat.set(1, 1);
      t.bumpMap.repeat.set(1, 1);
      m = new THREE.MeshStandardMaterial({ map: t.map, bumpMap: t.bumpMap, bumpScale: 2, roughness: 0.75 });
      this.roofs.set(key, m);
    }
    return m;
  }

  banner(team: TeamId, emblem: 'crown' | 'axe' | 'skull' | 'none'): THREE.MeshStandardMaterial {
    const key = `${team}_${emblem}`;
    let m = this.banners.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        map: bannerTexture(TEAM_HEX[team] ?? '#777', team === 1 ? '#1d1d1d' : '#f2c14e', emblem),
        roughness: 0.75,
        side: THREE.DoubleSide,
        transparent: true,
        alphaTest: 0.5,
      });
      this.banners.set(key, m);
    }
    return m;
  }

  cloth(team: TeamId): THREE.MeshStandardMaterial {
    const key = `${team}`;
    let m = this.cloths.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: TEAM_HEX[team] ?? '#777', roughness: 0.8, side: THREE.DoubleSide });
      this.cloths.set(key, m);
    }
    return m;
  }
}

let mats: ArchMaterials | null = null;
function M(): ArchMaterials {
  if (!mats) mats = new ArchMaterials();
  return mats;
}

// ---------------------------------------------------------------------------
// Static geometry batcher
// ---------------------------------------------------------------------------

const TEX_WORLD = 48; // world units per texture repeat for architectural surfaces

/** Box with per-face UVs scaled to world size, so masonry/shingles keep a constant scale. */
function boxGeo(w: number, h: number, d: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  // Face order: px, nx, py, ny, pz, nz (4 verts each)
  const dims: [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, (uv.getX(i) * dims[f][0]) / TEX_WORLD, (uv.getY(i) * dims[f][1]) / TEX_WORLD);
    }
  }
  return g;
}

function scaleUV(g: THREE.BufferGeometry, su: number, sv = su): THREE.BufferGeometry {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uv) return g;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return g;
}

class Batch {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();

  add(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1
  ): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
    }
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    // Keep only the attributes every part shares so merging never fails
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    g.clearGroups();
    this.e.set(rx, ry, rz);
    this.q.setFromEuler(this.e);
    this.p.set(x, y, z);
    this.s.set(sx, sy, sz);
    this.m.compose(this.p, this.q, this.s);
    g.applyMatrix4(this.m);
    let list = this.parts.get(mat);
    if (!list) {
      list = [];
      this.parts.set(mat, list);
    }
    list.push(g);
    geo.dispose();
  }

  build(): THREE.Group {
    const group = new THREE.Group();
    for (const [mat, list] of this.parts) {
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }
}

// ---------------------------------------------------------------------------
// Kit parts
// ---------------------------------------------------------------------------

function box(b: Batch, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): void {
  b.add(boxGeo(w, h, d), mat, x, y + h / 2, z, rx, ry, rz);
}

function cyl(b: Batch, rt: number, rb: number, h: number, seg: number, mat: THREE.Material, x: number, y: number, z: number, uvScale = 1): void {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  scaleUV(g, ((Math.PI * 2 * Math.max(rt, rb)) / TEX_WORLD) * uvScale, (h / TEX_WORLD) * uvScale);
  b.add(g, mat, x, y + h / 2, z);
}

function cone(b: Batch, r: number, h: number, seg: number, mat: THREE.Material, x: number, y: number, z: number, ry = 0): void {
  const g = new THREE.ConeGeometry(r, h, seg);
  scaleUV(g, (Math.PI * 2 * r) / TEX_WORLD, h / TEX_WORLD);
  b.add(g, mat, x, y + h / 2, z, 0, ry);
}

/** Square pyramid (hip) roof over a w x d rectangle. */
function pyramidRoof(b: Batch, w: number, d: number, h: number, mat: THREE.Material, x: number, y: number, z: number): void {
  const g = new THREE.ConeGeometry(Math.SQRT1_2, h, 4, 1);
  g.rotateY(Math.PI / 4);
  scaleUV(g, (Math.max(w, d) * 2) / TEX_WORLD, (h * 1.4) / TEX_WORLD);
  b.add(g, mat, x, y + h / 2, z, 0, 0, 0, w, 1, d);
}

/**
 * Two-slab gable roof. Local frame: ridge along X, slopes toward ±Z, then rotated by `ry`.
 * Adds gable-end plaster triangles with timber detailing and a ridge cap.
 */
function gableRoof(
  b: Batch,
  opts: {
    span: number;
    rise: number;
    length: number;
    x: number;
    y: number;
    z: number;
    ry?: number;
    roof: THREE.Material;
    gable?: THREE.Material | null;
    trim?: THREE.Material;
    overhang?: number;
    thick?: number;
  }
): void {
  const { span, rise, length, x, y, z } = opts;
  const ry = opts.ry ?? 0;
  const over = opts.overhang ?? 6;
  const thick = opts.thick ?? 3;
  const half = span / 2;
  const theta = Math.atan2(rise, half);
  const slopeLen = Math.hypot(half, rise);
  const cos = Math.cos(ry);
  const sin = Math.sin(ry);
  const place = (lx: number, ly: number, lz: number): [number, number, number] => [x + lx * cos + lz * sin, y + ly, z - lx * sin + lz * cos];

  for (const s of [-1, 1]) {
    const slabLen = slopeLen + over;
    // centre of the slope surface, shifted down-slope by half the eave overhang, then out along the normal
    const midZ = (s * half) / 2 + (s * Math.cos(theta) * over) / 2;
    const midY = rise / 2 - (Math.sin(theta) * over) / 2;
    const nz = s * Math.sin(theta) * (thick / 2);
    const ny = Math.cos(theta) * (thick / 2);
    const g = boxGeo(length + over * 2, thick, slabLen);
    const [px, py, pz] = place(0, midY + ny, midZ + nz);
    // rotate about the roof's local X axis, then yaw
    const geo = g;
    geo.rotateX(s * theta);
    b.add(geo, opts.roof, px, py, pz, 0, ry);
  }
  // Ridge cap
  {
    const g = boxGeo(length + over * 2 + 2, 3.2, 4.6);
    const [px, py, pz] = place(0, rise + thick * 0.6, 0);
    b.add(g, opts.trim ?? M().timber, px, py, pz, 0, ry);
  }
  // Gable ends
  if (opts.gable !== null) {
    const shape = new THREE.Shape();
    shape.moveTo(-half + 1, 0);
    shape.lineTo(half - 1, 0);
    shape.lineTo(0, rise - 1);
    shape.closePath();
    for (const s of [-1, 1]) {
      const g = new THREE.ExtrudeGeometry(shape, { depth: 2, bevelEnabled: false });
      scaleUV(g, 1 / TEX_WORLD);
      g.translate(0, 0, -1);
      g.rotateY(Math.PI / 2);
      const [px, py, pz] = place(s * (length / 2 - 1), 0, 0);
      b.add(g, opts.gable ?? M().plaster, px, py, pz, 0, ry);
      // King post + collar beam
      const [kx, ky, kz] = place(s * (length / 2 + 0.3), rise * 0.42, 0);
      b.add(boxGeo(1.6, rise * 0.84, 2.6), M().timber, kx, ky, kz, 0, ry);
      const [cx, cy, cz] = place(s * (length / 2 + 0.3), rise * 0.38, 0);
      b.add(boxGeo(1.6, 2.2, span * 0.55), M().timber, cx, cy, cz, 0, ry);
    }
  }
}

/** Half-timbered wall block (plaster + dark oak frame with braces). Bottom-centred at (x, y, z). */
function timberFrame(b: Batch, w: number, h: number, d: number, x: number, y: number, z: number, bracing = true): void {
  const mm = M();
  box(b, w, h, d, mm.plaster, x, y, z);
  const t = 2.6;
  const o = 0.7;
  // Corner posts
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(b, t, h, t, mm.timber, x + sx * (w / 2 - t / 2 + o), y, z + sz * (d / 2 - t / 2 + o));
  // Sill + top plate + mid rail on each face
  for (const yy of [0, h - t, h * 0.48]) {
    box(b, w + o * 2, t * (yy === h * 0.48 ? 0.7 : 1), t * 0.6, mm.timber, x, y + yy, z + d / 2 + o * 0.5);
    box(b, w + o * 2, t * (yy === h * 0.48 ? 0.7 : 1), t * 0.6, mm.timber, x, y + yy, z - d / 2 - o * 0.5);
    box(b, t * 0.6, t * (yy === h * 0.48 ? 0.7 : 1), d + o * 2, mm.timber, x + w / 2 + o * 0.5, y + yy, z);
    box(b, t * 0.6, t * (yy === h * 0.48 ? 0.7 : 1), d + o * 2, mm.timber, x - w / 2 - o * 0.5, y + yy, z);
  }
  // Intermediate studs + diagonal braces
  const faces: { len: number; axis: 'x' | 'z'; off: number; sign: number }[] = [
    { len: w, axis: 'x', off: d / 2 + o * 0.5, sign: 1 },
    { len: w, axis: 'x', off: d / 2 + o * 0.5, sign: -1 },
    { len: d, axis: 'z', off: w / 2 + o * 0.5, sign: 1 },
    { len: d, axis: 'z', off: w / 2 + o * 0.5, sign: -1 },
  ];
  for (const f of faces) {
    const n = Math.max(1, Math.round(f.len / 20));
    const step = f.len / (n + 1);
    for (let i = 1; i <= n; i++) {
      const a = -f.len / 2 + i * step;
      if (f.axis === 'x') box(b, t * 0.8, h, t * 0.6, mm.timber, x + a, y, z + f.sign * f.off);
      else box(b, t * 0.6, h, t * 0.8, mm.timber, x + f.sign * f.off, y, z + a);
    }
    if (!bracing) continue;
    // Braces in the outer lower panels
    const panelW = step;
    const panelH = h * 0.48;
    const diag = Math.hypot(panelW, panelH);
    const ang = Math.atan2(panelH, panelW);
    for (const side of [-1, 1]) {
      const a = side * (f.len / 2 - panelW / 2);
      if (f.axis === 'x') {
        b.add(boxGeo(diag, t * 0.6, t * 0.5), mm.timber, x + a, y + panelH / 2, z + f.sign * f.off, 0, 0, side * ang);
      } else {
        b.add(boxGeo(t * 0.5, t * 0.6, diag), mm.timber, x + f.sign * f.off, y + panelH / 2, z + a, side * ang, 0, 0);
      }
    }
  }
}

/** Crenellated parapet around a rectangle. */
function battlements(b: Batch, w: number, d: number, y: number, x: number, z: number, mat: THREE.Material, size = 6): void {
  box(b, w + 3, 3, d + 3, mat, x, y, z);
  const n = Math.max(2, Math.round(w / (size * 2)));
  const m = Math.max(2, Math.round(d / (size * 2)));
  for (let i = 0; i < n; i++) {
    const px = x - w / 2 + (i + 0.5) * (w / n);
    box(b, size, size, size * 0.8, mat, px, y + 3, z + d / 2);
    box(b, size, size, size * 0.8, mat, px, y + 3, z - d / 2);
  }
  for (let i = 0; i < m; i++) {
    const pz = z - d / 2 + (i + 0.5) * (d / m);
    box(b, size * 0.8, size, size, mat, x + w / 2, y + 3, pz);
    box(b, size * 0.8, size, size, mat, x - w / 2, y + 3, pz);
  }
}

function ringBattlements(b: Batch, r: number, y: number, x: number, z: number, mat: THREE.Material, n = 8): void {
  cyl(b, r + 1.5, r + 1.5, 3, 16, mat, x, y, z);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    b.add(boxGeo(5, 5.5, 4), mat, x + Math.cos(a) * r, y + 3 + 2.75, z + Math.sin(a) * r, 0, -a);
  }
}

/** Round tower with conical roof. Returns the roof apex height. */
function roundTower(
  b: Batch,
  x: number,
  z: number,
  r: number,
  h: number,
  roof: THREE.Material | null,
  wallMat: THREE.Material = M().stone,
  crenel = false
): number {
  cyl(b, r * 1.12, r * 1.22, 6, 14, M().stoneDark, x, 0, z);
  cyl(b, r, r * 1.1, h - 6, 14, wallMat, x, 6, z);
  // Arrow-slit windows
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i - 1) * 0.9;
    b.add(boxGeo(1.6, 6, 1.6), M().shadowHole, x + Math.cos(a) * (r + 0.2), h * 0.62, z + Math.sin(a) * (r + 0.2), 0, -a);
  }
  if (crenel) {
    ringBattlements(b, r + 1.5, h, x, z, wallMat, 10);
    if (roof) {
      cone(b, r * 1.05, r * 1.6, 12, roof, x, h + 3, z);
      return h + 3 + r * 1.6;
    }
    return h + 9;
  }
  if (roof) {
    cyl(b, r + 2, r + 2, 2, 14, M().timber, x, h, z);
    cone(b, r + 3.5, r * 2.1, 12, roof, x, h + 1, z);
    cyl(b, 0.6, 0.6, 6, 6, M().gold, x, h + 1 + r * 2.1, z);
    return h + 1 + r * 2.1 + 6;
  }
  return h;
}

function windowAt(b: Batch, x: number, y: number, z: number, ry: number, w = 5, h = 7): void {
  const mm = M();
  const cos = Math.cos(ry);
  const sin = Math.sin(ry);
  b.add(boxGeo(w + 2.4, h + 2.4, 1.2), mm.timber, x, y, z, 0, ry);
  b.add(boxGeo(w, h, 1.6), mm.glass, x + sin * 0.3, y, z + cos * 0.3, 0, ry);
  b.add(boxGeo(1, h, 1.9), mm.timber, x + sin * 0.4, y, z + cos * 0.4, 0, ry);
  b.add(boxGeo(w + 4, 1.4, 2.6), mm.stoneDark, x + sin * 0.6, y - h / 2 - 1.5, z + cos * 0.6, 0, ry);
}

function doorAt(b: Batch, x: number, y: number, z: number, ry: number, w = 12, h = 16, frame: THREE.Material = M().stone): void {
  const mm = M();
  const cos = Math.cos(ry);
  const sin = Math.sin(ry);
  const off = (k: number): [number, number] => [x + sin * k, z + cos * k];
  // Stone surround
  let [px, pz] = off(0.6);
  b.add(boxGeo(w + 5, h + 2, 1.4), frame, px, y + (h + 2) / 2, pz, 0, ry);
  const arch = new THREE.CylinderGeometry(w / 2 + 2.5, w / 2 + 2.5, 1.4, 16, 1, false, -Math.PI / 2, Math.PI);
  scaleUV(arch, 0.3);
  arch.rotateX(-Math.PI / 2);
  b.add(arch, frame, px, y + h + 2, pz, 0, ry, 0);
  // Wooden door leaves with an arched top
  [px, pz] = off(1.3);
  b.add(boxGeo(w, h, 1.2), mm.plank, px, y + h / 2, pz, 0, ry);
  const top = new THREE.CylinderGeometry(w / 2, w / 2, 1.2, 14, 1, false, -Math.PI / 2, Math.PI);
  top.rotateX(-Math.PI / 2);
  b.add(top, mm.plank, px, y + h, pz, 0, ry, 0);
  // Iron bands + ring
  [px, pz] = off(2);
  for (const hy of [h * 0.3, h * 0.72]) b.add(boxGeo(w + 0.4, 1, 0.6), mm.iron, px, y + hy, pz, 0, ry);
  // Step
  [px, pz] = off(3.2);
  b.add(boxGeo(w + 6, 1.6, 5), mm.stoneDark, px, y + 0.8, pz, 0, ry);
}

/** Hanging wall banner (vertical, swallow-tailed). */
function wallBanner(b: Batch, mat: THREE.Material, x: number, y: number, z: number, ry: number, w = 7, h = 15): void {
  const cos = Math.cos(ry);
  const sin = Math.sin(ry);
  const g = new THREE.PlaneGeometry(w, h);
  b.add(g, mat, x + sin * 1.2, y - h / 2, z + cos * 1.2, 0, ry);
  b.add(boxGeo(w + 2, 1, 1), M().timber, x + sin * 1.4, y + 0.5, z + cos * 1.4, 0, ry);
}

/** Animated flag on a pole — returned separately so the renderer can sway it. */
function flagPole(mat: THREE.Material, x: number, y: number, z: number, h = 18, w = 12): THREE.Group {
  const mm = M();
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.8, h, 6), mm.timber);
  pole.position.y = h / 2;
  const tip = new THREE.Mesh(new THREE.SphereGeometry(1.3, 8, 6), mm.gold);
  tip.position.y = h + 0.8;
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.62, 4, 1), mat);
  // gentle static wave baked into the cloth
  const pos = flag.geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin((pos.getX(i) / w + 0.5) * Math.PI * 1.5) * 1.2);
  flag.geometry.computeVertexNormals();
  flag.position.set(w / 2, h - w * 0.31 - 0.5, 0);
  g.add(pole, tip, flag);
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  g.name = 'banner';
  return g;
}

function barrel(b: Batch, x: number, y: number, z: number, s = 1): void {
  const pts = [new THREE.Vector2(3.4 * s, 0), new THREE.Vector2(4.2 * s, 4 * s), new THREE.Vector2(3.4 * s, 8 * s)];
  const g = new THREE.LatheGeometry(pts, 10);
  scaleUV(g, 0.5, 0.2);
  b.add(g, M().plank, x, y, z);
  cyl(b, 3.45 * s, 3.45 * s, 0.6, 10, M().plank, x, y + 7.8 * s, z);
  for (const hy of [1.5, 6.5]) cyl(b, 4.05 * s, 4.05 * s, 0.7, 10, M().iron, x, y + hy * s, z);
}

function crate(b: Batch, x: number, y: number, z: number, s = 6, ry = 0): void {
  b.add(boxGeo(s, s, s), M().plank, x, y + s / 2, z, 0, ry);
  b.add(boxGeo(s + 0.4, 0.8, s + 0.4), M().timber, x, y + s - 0.4, z, 0, ry);
  b.add(boxGeo(s + 0.4, 0.8, s + 0.4), M().timber, x, y + 0.4, z, 0, ry);
}

function hayBale(b: Batch, x: number, y: number, z: number, ry = 0): void {
  const g = new THREE.CylinderGeometry(4, 4, 8, 12);
  scaleUV(g, 0.4, 0.15);
  b.add(g, M().hay, x, y + 4, z, 0, ry, Math.PI / 2);
}

function fence(b: Batch, x0: number, z0: number, x1: number, z1: number): void {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const ang = Math.atan2(x1 - x0, z1 - z0);
  const n = Math.max(1, Math.round(len / 9));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    box(b, 1.4, 7, 1.4, M().timber, x0 + (x1 - x0) * t, 0, z0 + (z1 - z0) * t);
  }
  for (const hy of [2.5, 5.5]) b.add(boxGeo(0.9, 1.1, len), M().plank, (x0 + x1) / 2, hy, (z0 + z1) / 2, 0, ang);
}

function torch(b: Batch, x: number, y: number, z: number): void {
  b.add(boxGeo(1, 5, 1), M().timber, x, y + 2.5, z);
  b.add(new THREE.ConeGeometry(1.6, 3.6, 6), M().fire, x, y + 6.2, z);
}

/** Curved bone tusk (orc decoration). */
function tusk(b: Batch, x: number, y: number, z: number, ry: number, s = 1): void {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 7 * s, 3 * s),
    new THREE.Vector3(0, 13 * s, 2 * s),
    new THREE.Vector3(0, 17 * s, -2.5 * s),
  ]);
  const g = new THREE.TubeGeometry(curve, 8, 1.6 * s, 6, false);
  // taper: shrink radius toward the tip
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const tmp = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    tmp.fromBufferAttribute(pos, i);
    const t = Math.max(0, Math.min(1, tmp.y / (17 * s)));
    const pt = curve.getPoint(t);
    const k = 1 - t * 0.85;
    pos.setXYZ(i, pt.x + (tmp.x - pt.x) * k, tmp.y, pt.z + (tmp.z - pt.z) * k);
  }
  g.computeVertexNormals();
  b.add(g, M().bone, x, y, z, 0, ry);
}

function spikeRing(b: Batch, r: number, n: number, h: number, x: number, z: number, skip?: (a: number) => boolean): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    if (skip?.(a)) continue;
    const px = x + Math.cos(a) * r;
    const pz = z + Math.sin(a) * r;
    const hh = h * (0.85 + ((i * 37) % 10) / 40);
    cyl(b, 1.6, 2.2, hh - 4, 6, M().plank, px, 0, pz);
    cone(b, 2.2, 4, 6, M().plank, px, hh - 4, pz);
  }
}

function rockLump(b: Batch, x: number, y: number, z: number, s: number, mat: THREE.Material, seed: number): void {
  const g = new THREE.DodecahedronGeometry(s, 1);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const r = rnd(seed);
  const jitter = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(2)},${pos.getY(i).toFixed(2)},${pos.getZ(i).toFixed(2)}`;
    let k = jitter.get(key);
    if (k === undefined) {
      k = 0.82 + r() * 0.3;
      jitter.set(key, k);
    }
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * 0.8, pos.getZ(i) * k);
  }
  g.computeVertexNormals();
  b.add(g, mat, x, y, z, 0, r() * 6);
}

// ---------------------------------------------------------------------------
// Buildings
// ---------------------------------------------------------------------------

type Builder = (b: Batch, ctx: BuildCtx) => void;

interface BuildCtx {
  team: TeamId;
  w: number;
  d: number;
  extras: THREE.Object3D[];
  banner?: THREE.Object3D;
  glow?: THREE.Object3D;
  height: number;
}

function plinth(b: Batch, w: number, d: number, h = 5): void {
  box(b, w + 4, 2, d + 4, M().stoneDark, 0, -1, 0);
  box(b, w, h, d, M().stoneDark, 0, 0, 0);
}

const humanTownHall = (tier: 1 | 2 | 3): Builder => (b, c) => {
  const mm = M();
  const roof = mm.roof(c.team);
  const bannerMat = mm.banner(c.team, 'crown');
  plinth(b, 84, 80, 5);
  // Ground floor: stone
  const gw = 66;
  const gd = 58;
  box(b, gw, 20, gd, mm.stone, 0, 5, 2);
  // Upper floor: half-timber jetty
  timberFrame(b, gw + 4, 16, gd + 4, 0, 25, 2);
  // Big front-facing gable roof (ridge runs front-to-back)
  gableRoof(b, { span: gw + 6, rise: 26, length: gd + 4, x: 0, y: 41, z: 2, ry: Math.PI / 2, roof, overhang: 6 });
  doorAt(b, 0, 5, 2 + gd / 2, 0, 14, 15);
  for (const sx of [-1, 1]) {
    windowAt(b, sx * 21, 15, 2 + gd / 2 + 0.2, 0);
    windowAt(b, sx * 20, 34, 2 + (gd + 4) / 2 + 1, 0, 6, 7);
    wallBanner(b, bannerMat, sx * 12, 22, 2 + gd / 2 + 0.3, 0, 6.5, 13);
    windowAt(b, sx * (gw / 2 + 0.2), 15, 2, (sx * Math.PI) / 2);
  }
  windowAt(b, 0, 34, 2 + (gd + 4) / 2 + 1, 0, 6, 7);
  // Chimney
  box(b, 9, 30, 9, mm.stone, 22, 40, -14);
  box(b, 11, 2.5, 11, mm.stoneDark, 22, 70, -14);
  // Corner tower(s)
  const towerH = tier === 1 ? 58 : tier === 2 ? 70 : 82;
  const apex = roundTower(b, -34, -28, 12, towerH, roof);
  c.banner = flagPole(mm.banner(c.team, 'none'), -34, apex - 4, -28, 16, 13);
  c.height = apex + 12;
  if (tier >= 2) {
    const apex2 = roundTower(b, 34, -28, 11, towerH - 10, roof);
    c.height = Math.max(c.height, apex2);
    battlements(b, 70, 10, 5, 0, -34, mm.stone, 5);
  }
  if (tier >= 3) {
    roundTower(b, -36, 34, 9, 44, null, mm.stone, true);
    roundTower(b, 36, 34, 9, 44, null, mm.stone, true);
    for (const sx of [-1, 1]) {
      box(b, 3, 3, 3, mm.gold, sx * 36, 53, 34);
      wallBanner(b, bannerMat, sx * 36, 40, 34 + 10, 0, 6, 14);
    }
  }
  // Yard clutter
  if (tier < 3) {
    barrel(b, 30, 5, 30);
    barrel(b, 36, 5, 26, 0.9);
    crate(b, -32, 5, 30, 7, 0.3);
  }
  torch(b, -9, 5, 2 + gd / 2 + 4);
  torch(b, 9, 5, 2 + gd / 2 + 4);
};

const humanFarm: Builder = (b, c) => {
  const mm = M();
  box(b, 58, 2, 58, mm.earth, 0, -1.5, 0);
  // Cottage
  box(b, 30, 3, 24, mm.stoneDark, -6, 0, -6);
  timberFrame(b, 28, 13, 22, -6, 3, -6);
  gableRoof(b, { span: 26, rise: 14, length: 30, x: -6, y: 16, z: -6, roof: mm.thatch, trim: mm.thatch, overhang: 5, thick: 4 });
  doorAt(b, -10, 3, -6 + 11, 0, 7, 9, mm.timber);
  windowAt(b, 2, 9, -6 + 11.3, 0, 4, 4.5);
  box(b, 5, 14, 5, mm.stone, 4, 16, -14);
  // Fenced crop patch with rows
  for (let i = 0; i < 4; i++) {
    box(b, 18, 1.2, 2.5, mm.earth, 16, 0, 10 + i * 4.5);
    for (let j = 0; j < 5; j++) cone(b, 1.6, 4, 5, mm.leaf, 9 + j * 3.6, 1, 10 + i * 4.5);
  }
  fence(b, 6, 6, 27, 6);
  fence(b, 27, 6, 27, 27);
  fence(b, 6, 27, 27, 27);
  hayBale(b, -22, 0, 18, 0.4);
  hayBale(b, -14, 0, 22, 1.2);
  barrel(b, -24, 0, -20, 0.8);
  c.height = 34;
};

const humanBarracks: Builder = (b, c) => {
  const mm = M();
  const roof = mm.roof(c.team);
  const bannerMat = mm.banner(c.team, 'crown');
  plinth(b, 84, 76, 4);
  // Long hall, ridge along X
  box(b, 72, 16, 46, mm.stone, 0, 4, -6);
  timberFrame(b, 74, 12, 48, 0, 20, -6);
  gableRoof(b, { span: 54, rise: 20, length: 76, x: 0, y: 32, z: -6, roof, overhang: 6 });
  doorAt(b, 0, 4, -6 + 23, 0, 14, 13);
  for (const sx of [-26, -14, 14, 26]) windowAt(b, sx, 13, -6 + 23.2, 0, 4.5, 6);
  for (const sx of [-1, 1]) wallBanner(b, bannerMat, sx * 9, 26, -6 + 24.5, 0, 6, 12);
  // Training yard: dummies + weapon rack
  for (const [dx, dz] of [
    [-24, 30],
    [-12, 33],
  ]) {
    cyl(b, 1.2, 1.2, 14, 6, mm.timber, dx, 4, dz);
    b.add(boxGeo(10, 1.6, 1.6), mm.timber, dx, 14, dz);
    b.add(new THREE.SphereGeometry(3.2, 8, 6), mm.hay, dx, 17.5, dz);
    cyl(b, 3.3, 2.8, 7, 8, mm.hay, dx, 8, dz);
  }
  // Weapon rack
  b.add(boxGeo(16, 1.4, 1.4), mm.timber, 20, 12, 32);
  for (let i = 0; i < 4; i++) {
    b.add(boxGeo(0.8, 14, 0.8), mm.iron, 14 + i * 4, 10, 32, 0.2, 0, 0);
  }
  box(b, 1.4, 12, 1.4, mm.timber, 12, 4, 32);
  box(b, 1.4, 12, 1.4, mm.timber, 28, 4, 32);
  c.banner = flagPole(mm.banner(c.team, 'none'), 36, 4, -28, 34, 12);
  c.height = 60;
};

const humanAltar: Builder = (b, c) => {
  const mm = M();
  cyl(b, 44, 46, 4, 8, mm.stoneDark, 0, 0, 0);
  cyl(b, 36, 38, 4, 8, mm.stone, 0, 4, 0);
  cyl(b, 26, 28, 4, 8, mm.stone, 0, 8, 0);
  // Ring of marble columns with lintels
  const n = 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const px = Math.cos(a) * 31;
    const pz = Math.sin(a) * 31;
    cyl(b, 2.8, 3.4, 30, 10, mm.stone, px, 8, pz);
    box(b, 8, 3, 8, mm.stoneDark, px, 38, pz);
    cone(b, 3.4, 5, 8, mm.gold, px, 41, pz);
  }
  // Statue plinth + golden idol
  box(b, 12, 12, 12, mm.stone, 0, 12, 0);
  box(b, 14, 2, 14, mm.gold, 0, 24, 0);
  const orb = new THREE.Mesh(new THREE.OctahedronGeometry(8, 0), mm.gold);
  orb.position.y = 36;
  orb.castShadow = true;
  c.glow = orb;
  c.extras.push(orb);
  for (const sx of [-1, 1]) wallBanner(b, mm.banner(c.team, 'crown'), sx * 10, 22, 6.3, 0, 5, 10);
  c.height = 50;
};

const humanBlacksmith: Builder = (b, c) => {
  const mm = M();
  plinth(b, 56, 52, 3);
  box(b, 40, 16, 30, mm.stone, -4, 3, -8);
  gableRoof(b, { span: 34, rise: 14, length: 44, x: -4, y: 19, z: -8, roof: mm.roof(c.team, 'tile'), gable: mm.stone, overhang: 4 });
  // Open-sided forge lean-to with posts
  for (const sx of [-18, 0, 14]) box(b, 2.4, 14, 2.4, mm.timber, sx, 3, 18);
  b.add(boxGeo(44, 2, 22), mm.roof(c.team, 'tile'), -2, 18, 12, -0.22, 0, 0);
  // Forge + anvil
  box(b, 12, 8, 10, mm.stoneDark, -12, 3, 10);
  const coals = new THREE.Mesh(new THREE.BoxGeometry(8, 1.5, 6), mm.fire);
  coals.position.set(-12, 11.6, 10);
  c.extras.push(coals);
  c.glow = coals;
  box(b, 3, 6, 4, mm.timber, 6, 3, 12);
  box(b, 9, 3, 4, mm.iron, 6, 9, 12);
  // Tall chimney
  box(b, 9, 40, 9, mm.stone, 14, 3, -18);
  box(b, 11, 2.5, 11, mm.stoneDark, 14, 43, -18);
  doorAt(b, -14, 3, 7.2, 0, 8, 11, mm.stone);
  barrel(b, 22, 3, 16, 0.8);
  crate(b, 22, 3, 6, 5, 0.4);
  c.height = 50;
};

const humanTower: Builder = (b, c) => {
  const mm = M();
  box(b, 40, 4, 40, mm.stoneDark, 0, 0, 0);
  cyl(b, 13, 15, 40, 12, mm.stone, 0, 4, 0);
  // Wooden hoarding platform
  box(b, 32, 3, 32, mm.plank, 0, 44, 0);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      b.add(boxGeo(1.6, 10, 1.6), mm.timber, sx * 13, 40, sz * 13, sx * sz * 0.4, 0, 0);
    }
  box(b, 30, 8, 30, mm.plank, 0, 47, 0);
  for (let i = -1; i <= 1; i++) {
    b.add(boxGeo(5, 3, 1), mm.shadowHole, i * 9, 51, 15.2);
    b.add(boxGeo(1, 3, 5), mm.shadowHole, 15.2, 51, i * 9);
  }
  pyramidRoof(b, 38, 38, 20, mm.roof(c.team), 0, 55, 0);
  c.banner = flagPole(mm.banner(c.team, 'none'), 0, 74, 0, 12, 10);
  c.height = 90;
};

const humanSanctum: Builder = (b, c) => {
  const mm = M();
  cyl(b, 40, 42, 4, 10, mm.stoneDark, 0, 0, 0);
  cyl(b, 30, 33, 26, 12, mm.stone, 0, 4, 0);
  ringBattlements(b, 31, 30, 0, 0, mm.stone, 12);
  cyl(b, 18, 21, 24, 12, mm.stone, 0, 30, 0);
  cone(b, 22, 38, 12, mm.roof(c.team), 0, 54, 0);
  cyl(b, 0.8, 0.8, 8, 6, mm.gold, 0, 92, 0);
  doorAt(b, 0, 4, 32, 0, 11, 14);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    windowAt(b, Math.cos(a) * 19.5, 42, Math.sin(a) * 19.5, Math.PI / 2 - a, 4, 7);
  }
  // Floating arcane crystal with rings
  const g = new THREE.Group();
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(6, 0), mm.arcane);
  crystal.scale.set(1, 1.6, 1);
  g.add(crystal);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(10, 0.8, 6, 24), mm.gold);
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  g.position.set(0, 102, 0);
  c.glow = g;
  c.extras.push(g);
  c.height = 118;
};

const humanAviary: Builder = (b, c) => {
  const mm = M();
  plinth(b, 80, 80, 3);
  // Timber scaffold tower holding a giant nest
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      b.add(boxGeo(3, 60, 3), mm.timber, sx * 20, 33, sz * 20, sz * 0.08, 0, -sx * 0.08);
    }
  for (const hy of [20, 40]) {
    box(b, 44, 2, 2, mm.timber, 0, hy, 20);
    box(b, 44, 2, 2, mm.timber, 0, hy, -20);
    box(b, 2, 2, 44, mm.timber, 20, hy, 0);
    box(b, 2, 2, 44, mm.timber, -20, hy, 0);
  }
  const nest = new THREE.TorusGeometry(20, 7, 8, 18);
  scaleUV(nest, 2);
  b.add(nest, mm.hay, 0, 64, 0, Math.PI / 2, 0, 0);
  cyl(b, 18, 18, 3, 14, mm.hay, 0, 60, 0);
  // Roof canopy
  cone(b, 30, 22, 8, mm.roof(c.team), 0, 76, 0, Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    box(b, 1.6, 12, 1.6, mm.timber, Math.cos(a) * 24, 64, Math.sin(a) * 24);
  }
  hayBale(b, -30, 3, 28, 0.2);
  crate(b, 30, 3, 30, 7, 0.5);
  c.banner = flagPole(mm.banner(c.team, 'none'), 0, 97, 0, 12, 10);
  c.height = 110;
};

// ---------------- Orc ----------------

const orcHall = (tier: 1 | 2 | 3): Builder => (b, c) => {
  const mm = M();
  const bannerMat = mm.banner(c.team, 'axe');
  box(b, 90, 3, 86, mm.earth, 0, -2, 0);
  // Log walls on a stone footing
  cyl(b, 38, 40, 6, 10, mm.stoneDark, 0, 0, 0);
  cyl(b, 34, 36, 18, 10, mm.plank, 0, 6, 0);
  // Big hide dome roof with timber ribs
  const dome = new THREE.SphereGeometry(40, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.42);
  scaleUV(dome, 3, 1.5);
  b.add(dome, mm.hide, 0, 10, 0, 0, 0, 0, 1, 1.05, 1);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 39.5, 21, Math.sin(a) * 39.5),
      new THREE.Vector3(Math.cos(a) * 31, 37, Math.sin(a) * 31),
      new THREE.Vector3(Math.cos(a) * 14, 49, Math.sin(a) * 14),
      new THREE.Vector3(0, 53, 0),
    ]);
    b.add(new THREE.TubeGeometry(curve, 8, 1.6, 5, false), mm.timber);
  }
  cyl(b, 7, 9, 10, 8, mm.plank, 0, 48, 0);
  // Gate with massive tusks
  doorAt(b, 0, 6, 35.5, 0, 16, 13, mm.timber);
  tusk(b, -13, 4, 40, Math.PI * 0.1, 1.4);
  tusk(b, 13, 4, 40, -Math.PI * 0.1, 1.4);
  for (const sx of [-1, 1]) wallBanner(b, bannerMat, sx * 25, 20, 26, sx * 0.75, 7, 12);
  // Spiked palisade arc behind
  spikeRing(b, 44, 22, 18, 0, 0, (a) => Math.sin(a) > 0.35);
  // Totem
  cyl(b, 2.2, 2.6, 34, 6, mm.timber, 40, 0, 30);
  b.add(new THREE.SphereGeometry(4, 8, 6), mm.bone, 40, 36, 30);
  torch(b, -24, 0, 38);
  if (tier >= 2) {
    // Watch platform + more tusks
    for (const sx of [-1, 1]) {
      cyl(b, 2, 2, 46, 6, mm.timber, sx * 30, 0, -26);
      box(b, 14, 3, 14, mm.plank, sx * 30, 44, -26);
      spikeRing(b, 7, 8, 8, sx * 30, -26);
      tusk(b, sx * 20, 30, 20, sx * 0.8, 1);
    }
  }
  if (tier >= 3) {
    box(b, 18, 26, 18, mm.stoneDark, 0, 46, 0);
    pyramidRoof(b, 24, 24, 14, mm.roof(c.team), 0, 72, 0);
    tusk(b, 0, 84, 0, 0, 1);
  }
  c.banner = flagPole(mm.banner(c.team, 'none'), -40, 0, 30, 40, 13);
  c.height = tier >= 3 ? 100 : 64;
};

const orcBurrow: Builder = (b, c) => {
  const mm = M();
  const mound = new THREE.SphereGeometry(26, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  b.add(mound, mm.earth, 0, -2, 0, 0, 0, 0, 1, 0.7, 1);
  // Hide-and-timber roof cap with spikes
  cone(b, 20, 14, 8, mm.hide, 0, 14, 0);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.add(new THREE.ConeGeometry(1.6, 12, 5), mm.plank, Math.cos(a) * 17, 20, Math.sin(a) * 17, Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6);
  }
  doorAt(b, 0, 0, 24.5, 0, 8, 8, mm.timber);
  box(b, 2, 18, 2, mm.timber, 22, 0, 20);
  b.add(new THREE.SphereGeometry(2.6, 6, 5), mm.bone, 22, 19, 20);
  crate(b, -18, 0, 16, 5, 0.6);
  c.height = 34;
};

const orcBarracks: Builder = (b, c) => {
  const mm = M();
  box(b, 88, 3, 84, mm.earth, 0, -2, 0);
  // Square log fort
  box(b, 60, 22, 50, mm.plank, 0, 0, -6);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      cyl(b, 5, 6, 34, 8, mm.timber, sx * 30, 0, -6 + sz * 25);
      cone(b, 6, 8, 8, mm.timber, sx * 30, 34, -6 + sz * 25);
    }
  // Hide roof stretched between frames
  gableRoof(b, { span: 54, rise: 18, length: 64, x: 0, y: 22, z: -6, roof: mm.hide, gable: mm.hide, trim: mm.timber, overhang: 3 });
  doorAt(b, 0, 0, 19.5, 0, 16, 14, mm.timber);
  tusk(b, -12, 0, 24, 0.2, 1.2);
  tusk(b, 12, 0, 24, -0.2, 1.2);
  wallBanner(b, mm.banner(c.team, 'axe'), -22, 20, 19.5, 0, 7, 14);
  wallBanner(b, mm.banner(c.team, 'axe'), 22, 20, 19.5, 0, 7, 14);
  // Spiked barricades in the yard
  for (const sx of [-30, 30]) {
    for (let i = 0; i < 4; i++) b.add(new THREE.ConeGeometry(1.4, 14, 5), mm.plank, sx + i * 3 - 4.5, 5, 32, -0.7, 0, 0);
  }
  c.banner = flagPole(mm.banner(c.team, 'none'), 30, 34, -31, 16, 12);
  c.height = 60;
};

const orcAltar: Builder = (b, c) => {
  const mm = M();
  cyl(b, 42, 44, 4, 9, mm.stoneDark, 0, 0, 0);
  // Standing stones ring
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    b.add(boxGeo(8, 30 + (i % 3) * 5, 6), mm.stone, Math.cos(a) * 32, 17, Math.sin(a) * 32, 0, -a, (i % 2 ? 1 : -1) * 0.08);
  }
  // Skull pile + brazier
  cyl(b, 10, 13, 12, 8, mm.stoneDark, 0, 4, 0);
  for (let i = 0; i < 6; i++) b.add(new THREE.SphereGeometry(2.8, 6, 5), mm.bone, Math.cos(i) * 7, 17 + (i % 2) * 2, Math.sin(i) * 7);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(7, 18, 7), mm.fire);
  flame.position.y = 26;
  c.glow = flame;
  c.extras.push(flame);
  c.height = 50;
};

const orcWarMill: Builder = (b, c) => {
  const mm = M();
  box(b, 60, 3, 60, mm.earth, 0, -2, 0);
  box(b, 34, 18, 28, mm.plank, -6, 0, -6);
  gableRoof(b, { span: 32, rise: 14, length: 38, x: -6, y: 18, z: -6, roof: mm.hide, gable: mm.plank, overhang: 3 });
  // Saw blade wheel
  const blade = new THREE.CylinderGeometry(12, 12, 1.6, 16);
  b.add(blade, mm.iron, 16, 16, 6, 0, 0, Math.PI / 2);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    b.add(new THREE.ConeGeometry(1.4, 3, 4), mm.iron, 16, 16 + Math.sin(a) * 13, 6 + Math.cos(a) * 13, a, 0, 0);
  }
  box(b, 4, 12, 4, mm.timber, 16, 0, 6);
  // Log pile
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3 - i; j++) b.add(new THREE.CylinderGeometry(2.6, 2.6, 22, 8), mm.plank, -18 + j * 5.2 + i * 2.6, 2.6 + i * 4.5, 20, 0, 0, Math.PI / 2);
  doorAt(b, -6, 0, 8.2, 0, 10, 11, mm.timber);
  tusk(b, 22, 0, -18, -0.5, 1);
  c.height = 44;
};

const orcWatchTower: Builder = (b, c) => {
  const mm = M();
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) b.add(boxGeo(3, 54, 3), mm.timber, sx * 11, 27, sz * 11, sz * 0.12, 0, -sx * 0.12);
  for (const hy of [16, 34]) {
    box(b, 26, 2, 2, mm.timber, 0, hy, 12);
    box(b, 26, 2, 2, mm.timber, 0, hy, -12);
  }
  box(b, 30, 3, 30, mm.plank, 0, 52, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(b, 1.6, 12, 1.6, mm.timber, sx * 12, 55, sz * 12);
  const ringB = new Batch();
  spikeRing(ringB, 14, 12, 10, 0, 0);
  const ringG = ringB.build();
  ringG.position.y = 55;
  c.extras.push(ringG);
  cone(b, 20, 16, 6, mm.hide, 0, 66, 0);
  tusk(b, 14, 55, 14, 0.8, 0.8);
  c.banner = flagPole(mm.banner(c.team, 'none'), 0, 82, 0, 10, 10);
  c.height = 95;
};

const orcSpiritLodge: Builder = (b, c) => {
  const mm = M();
  box(b, 86, 3, 86, mm.earth, 0, -2, 0);
  // Tall hide tepee with bone frame
  cone(b, 32, 62, 9, mm.hide, 0, 0, 0);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const pole = new THREE.CylinderGeometry(0.9, 1.3, 74, 5);
    pole.rotateZ(0.42);
    pole.rotateY(-a);
    b.add(pole, mm.bone, Math.cos(a) * 15, 33, Math.sin(a) * 15);
  }
  doorAt(b, 0, 0, 22, 0, 10, 12, mm.timber);
  // Spirit totems
  for (const sx of [-1, 1]) {
    cyl(b, 2.4, 2.8, 28, 6, mm.timber, sx * 30, 0, 22);
    b.add(new THREE.SphereGeometry(3.6, 8, 6), mm.bone, sx * 30, 30, 22);
  }
  const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(6, 0), new THREE.MeshStandardMaterial({ color: 0x86efac, emissive: 0x16a34a, emissiveIntensity: 1.2, roughness: 0.2 }));
  orb.position.y = 72;
  c.glow = orb;
  c.extras.push(orb);
  c.height = 80;
};

const orcBeastiary: Builder = (b, c) => {
  const mm = M();
  box(b, 90, 3, 88, mm.earth, 0, -2, 0);
  // Log pen
  spikeRing(b, 40, 30, 14, 0, 0, (a) => Math.abs(a - Math.PI / 2) < 0.35);
  // Hide shelter
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(b, 1.8, 2, 26, 6, mm.timber, sx * 22, 0, -10 + sz * 14);
  gableRoof(b, { span: 36, rise: 12, length: 52, x: 0, y: 26, z: -10, roof: mm.hide, gable: null, overhang: 4 });
  // Bones and feeding trough
  box(b, 20, 4, 6, mm.plank, 8, 0, 18);
  for (let i = 0; i < 4; i++) b.add(new THREE.CylinderGeometry(0.8, 0.8, 8, 5), mm.bone, -12 + i * 3, 1, 16, 0, i, Math.PI / 2);
  tusk(b, -6, 0, 40, 0.3, 1);
  tusk(b, 6, 0, 40, -0.3, 1);
  c.banner = flagPole(mm.banner(c.team, 'none'), 26, 0, -26, 36, 12);
  c.height = 50;
};

// ---------------- Neutral & story ----------------

const goldMine: Builder = (b, c) => {
  const mm = M();
  // Rocky outcrop built from jittered boulders
  const r = rnd(4401);
  rockLump(b, 0, 14, -10, 32, mm.rock, 11);
  rockLump(b, -26, 8, 4, 20, mm.rock, 12);
  rockLump(b, 26, 8, 2, 21, mm.rock, 13);
  rockLump(b, -14, 26, -22, 18, mm.rock, 14);
  rockLump(b, 16, 30, -18, 17, mm.rock, 15);
  rockLump(b, 0, 40, -16, 14, mm.rock, 16);
  // Glittering gold veins on the camera-facing slopes
  const dir = new THREE.Vector3();
  for (let i = 0; i < 16; i++) {
    dir.set(r() * 2 - 1, r() * 0.9 - 0.1, 0.35 + r()).normalize();
    const g = new THREE.OctahedronGeometry(2.2 + r() * 2.6, 0);
    b.add(g, mm.goldOre, dir.x * 30, 14 + dir.y * 22, -10 + dir.z * 28, r() * 3, r() * 3, r() * 3);
  }
  // Timber-braced mine entrance
  box(b, 22, 21, 8, mm.shadowHole, 0, 0, 19);
  for (const sx of [-1, 1]) box(b, 4, 24, 4, mm.timber, sx * 12, 0, 24);
  box(b, 32, 4.5, 5.5, mm.timber, 0, 23, 24);
  b.add(boxGeo(4, 12, 3), mm.timber, -8, 17, 25, 0, 0, 0.8);
  b.add(boxGeo(4, 12, 3), mm.timber, 8, 17, 25, 0, 0, -0.8);
  // Lantern
  box(b, 1, 4, 1, mm.iron, 0, 19, 27);
  b.add(new THREE.SphereGeometry(1.8, 8, 6), mm.glass, 0, 18, 27);
  // Rails + mine cart with gold
  for (const sx of [-1, 1]) box(b, 1.2, 1, 24, mm.iron, sx * 5, 0, 36);
  for (let i = 0; i < 5; i++) box(b, 14, 0.9, 2.2, mm.timber, 0, 0, 26 + i * 5);
  box(b, 12, 6, 9, mm.plank, 0, 2.5, 40);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(new THREE.CylinderGeometry(2, 2, 1.2, 8), mm.iron, sx * 6.4, 2.4, 40 + sz * 3, 0, 0, Math.PI / 2);
  for (let i = 0; i < 5; i++) b.add(new THREE.OctahedronGeometry(2.2, 0), mm.goldOre, -3 + (i % 3) * 3, 9.5 + (i > 2 ? 1.5 : 0), 39 + (i % 2) * 2, i, i * 2, 0);
  // Gold pile by the entrance
  for (let i = 0; i < 7; i++) b.add(new THREE.DodecahedronGeometry(2, 0), mm.goldOre, 18 + (i % 3) * 3, 1.2 + Math.floor(i / 3) * 2.2, 28 + (i % 2) * 3, i, i, 0);
  c.height = 60;
};

const healingFountain: Builder = (b, c) => {
  const mm = M();
  cyl(b, 40, 42, 3, 16, mm.stoneDark, 0, 0, 0);
  // Basin rim
  const rim = new THREE.TorusGeometry(30, 4, 8, 28);
  b.add(rim, mm.stone, 0, 7, 0, Math.PI / 2, 0, 0);
  cyl(b, 30, 31, 6, 24, mm.stoneDark, 0, 1, 0);
  const pool = new THREE.CylinderGeometry(29, 29, 1, 28);
  b.add(pool, mm.water, 0, 6.5, 0);
  // Tiered fountain
  cyl(b, 6, 8, 18, 10, mm.stone, 0, 6, 0);
  cyl(b, 14, 10, 3, 14, mm.stone, 0, 22, 0);
  b.add(new THREE.CylinderGeometry(13, 13, 0.8, 14), mm.water, 0, 25, 0);
  cyl(b, 3, 4, 10, 8, mm.stone, 0, 25, 0);
  // Rune pillars
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    cyl(b, 3, 3.6, 16, 8, mm.stone, Math.cos(a) * 38, 3, Math.sin(a) * 38);
    b.add(new THREE.OctahedronGeometry(2.4, 0), mm.crystal, Math.cos(a) * 38, 22, Math.sin(a) * 38);
  }
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(6, 0), mm.crystal);
  crystal.scale.set(1, 1.7, 1);
  crystal.position.y = 46;
  c.glow = crystal;
  c.extras.push(crystal);
  c.height = 56;
};

const goblinShop: Builder = (b, c) => {
  const mm = M();
  box(b, 60, 2, 56, mm.plank, 0, 0, 0);
  // Striped market tent
  const tentMat = new THREE.MeshStandardMaterial({ color: 0x7c3aed, roughness: 0.8, side: THREE.DoubleSide });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf5d76e, roughness: 0.8, side: THREE.DoubleSide });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(b, 1.2, 1.2, 26, 6, mm.timber, sx * 22, 2, sz * 18);
  const segs = 8;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2 + Math.PI / 8;
    const g = new THREE.ConeGeometry(34, 24, 2, 1, true, a0, (Math.PI * 2) / segs);
    b.add(g, i % 2 ? tentMat : stripeMat, 0, 40, 0, 0, 0, 0, 1, 1, 0.82);
  }
  // Counter + wares
  box(b, 34, 9, 8, mm.plank, 0, 2, 18);
  for (let i = 0; i < 4; i++) b.add(new THREE.SphereGeometry(1.8, 8, 6), i % 2 ? mm.crystal : mm.gold, -10 + i * 6.5, 12.6, 18);
  barrel(b, -24, 2, 20);
  barrel(b, 26, 2, -16, 0.9);
  crate(b, 22, 2, 22, 7, 0.2);
  crate(b, 24, 9, 22, 5, 0.6);
  crate(b, -24, 2, -18, 6, 0.4);
  const lantern = new THREE.Mesh(new THREE.SphereGeometry(3, 10, 8), mm.glass);
  lantern.position.set(0, 55, 0);
  c.glow = lantern;
  c.extras.push(lantern);
  c.height = 60;
};

const exileCamp: Builder = (b, c) => {
  const mm = M();
  const canvasMat = new THREE.MeshStandardMaterial({ color: 0xd9ccb0, roughness: 0.9, side: THREE.DoubleSide });
  box(b, 92, 2, 88, mm.earth, 0, -1.5, 0);
  // Command tent (ridge tent with team trim)
  gableRoof(b, { span: 40, rise: 26, length: 46, x: -8, y: 0, z: -10, ry: Math.PI / 2, roof: canvasMat, gable: canvasMat, trim: mm.timber, overhang: 2, thick: 1.2 });
  box(b, 12, 18, 1, mm.shadowHole, -8, 0, 13.2);
  b.add(new THREE.PlaneGeometry(9, 20), mm.cloth(c.team), -15, 10, 13.6, 0, 0.5, 0);
  b.add(new THREE.PlaneGeometry(9, 20), mm.cloth(c.team), -1, 10, 13.6, 0, -0.5, 0);
  for (const sz of [-1, 1]) cyl(b, 0.9, 0.9, 32, 5, mm.timber, -8, 0, -10 + sz * 24);
  // Two small tents
  for (const [tx, tz] of [
    [26, -22],
    [30, 2],
  ]) {
    gableRoof(b, { span: 16, rise: 12, length: 18, x: tx, y: 0, z: tz, roof: canvasMat, gable: canvasMat, overhang: 1, thick: 1 });
  }
  // Campfire with stones and logs
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    rockLump(b, 20 + Math.cos(a) * 7, 1, 24 + Math.sin(a) * 7, 2.2, mm.stoneDark, 200 + i);
  }
  for (let i = 0; i < 3; i++) b.add(new THREE.CylinderGeometry(1.1, 1.1, 10, 6), mm.timber, 20, 1.5, 24, 0, i * 1.05, Math.PI / 2);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(4, 11, 7), mm.fire);
  flame.position.set(20, 6, 24);
  c.glow = flame;
  c.extras.push(flame);
  // Supplies + weapon rack
  barrel(b, -32, 0, 22);
  barrel(b, -26, 0, 27, 0.85);
  crate(b, -36, 0, 30, 6, 0.3);
  b.add(boxGeo(16, 1.2, 1.2), mm.timber, -30, 10, -34);
  for (let i = 0; i < 4; i++) b.add(boxGeo(0.7, 13, 0.7), mm.iron, -36 + i * 4, 7, -33.5, 0.25, 0, 0);
  c.banner = flagPole(mm.banner(c.team, 'crown'), 12, 0, -28, 34, 14);
  c.height = 50;
};

const banditOutpost: Builder = (b, c) => {
  const mm = M();
  box(b, 92, 2, 92, mm.earth, 0, -1.5, 0);
  // Palisade ring with a gap for the gate
  spikeRing(b, 42, 32, 22, 0, 0, (a) => Math.abs(a - Math.PI / 2) < 0.25);
  // Central longhouse
  box(b, 44, 14, 30, mm.plank, 0, 0, -6);
  gableRoof(b, { span: 34, rise: 16, length: 50, x: 0, y: 14, z: -6, roof: mm.thatch, gable: mm.plank, trim: mm.timber, overhang: 4, thick: 3.5 });
  doorAt(b, 0, 0, 9.2, 0, 9, 11, mm.timber);
  // Watch platform by the gate
  for (const sx of [-1, 1]) {
    cyl(b, 1.6, 1.8, 34, 6, mm.timber, sx * 9, 0, 40);
  }
  box(b, 24, 2.5, 10, mm.plank, 0, 30, 40);
  wallBanner(b, mm.banner(c.team, 'skull'), 0, 28, 45.5, 0, 7, 13);
  for (let i = 0; i < 4; i++) b.add(new THREE.SphereGeometry(2.4, 6, 5), mm.bone, -30 + i * 3, 23, 30 + i * 2);
  crate(b, 26, 0, 14, 6, 0.5);
  barrel(b, -26, 0, 14);
  c.banner = flagPole(mm.banner(c.team, 'skull'), -24, 0, -26, 40, 13);
  c.height = 60;
};

const warlordCitadel: Builder = (b, c) => {
  const mm = M();
  const roof = mm.roof(c.team);
  const bannerMat = mm.banner(c.team, 'skull');
  plinth(b, 120, 120, 6);
  // Curtain walls
  const wallH = 28;
  for (const sz of [-1, 1]) {
    box(b, 104, wallH, 10, mm.stone, 0, 6, sz * 50);
    battlements(b, 104, 10, 6 + wallH, 0, sz * 50, mm.stone, 5);
  }
  for (const sx of [-1, 1]) {
    box(b, 10, wallH, 90, mm.stone, sx * 50, 6, 0);
  }
  // Corner towers
  let top = 0;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      top = Math.max(top, roundTower(b, sx * 52, sz * 52, 12, 56, roof));
    }
  // Central keep
  box(b, 54, 50, 46, mm.stone, 0, 6, -6);
  battlements(b, 54, 46, 56, 0, -6, mm.stone, 6);
  box(b, 28, 20, 24, mm.stone, 0, 56, -10);
  pyramidRoof(b, 34, 30, 24, roof, 0, 76, -10);
  // Gatehouse
  box(b, 34, 40, 16, mm.stoneDark, 0, 6, 52);
  battlements(b, 34, 16, 46, 0, 52, mm.stoneDark, 5);
  box(b, 18, 24, 2, mm.shadowHole, 0, 6, 60.2);
  for (let i = 0; i < 5; i++) box(b, 1, 24, 1, mm.iron, -7 + i * 3.5, 6, 60.8);
  for (const sx of [-1, 1]) {
    wallBanner(b, bannerMat, sx * 13, 44, 60.4, 0, 7, 18);
    wallBanner(b, bannerMat, sx * 16, 50, 17.4, 0, 8, 20);
    torch(b, sx * 12, 6, 64);
  }
  for (const sx of [-1, 1]) windowAt(b, sx * 14, 40, 17.2, 0, 5, 8);
  c.banner = flagPole(mm.banner(c.team, 'skull'), 0, 100, -10, 20, 16);
  c.height = 130;
};

const stoneWall: Builder = (b) => {
  const mm = M();
  box(b, 66, 4, 66, mm.stoneDark, 0, 0, 0);
  box(b, 58, 26, 58, mm.stone, 0, 4, 0);
  battlements(b, 58, 58, 30, 0, 0, mm.stone, 6);
  // Mossy base
  box(b, 60, 3, 60, mm.leaf, 0, 3.5, 0);
};

const BUILDERS: Record<string, Builder> = {
  town_hall: humanTownHall(1),
  keep: humanTownHall(2),
  castle: humanTownHall(3),
  farm: humanFarm,
  h_barracks: humanBarracks,
  altar_kings: humanAltar,
  blacksmith: humanBlacksmith,
  guard_tower: humanTower,
  arcane_sanctum: humanSanctum,
  gryphon_aviary: humanAviary,
  great_hall: orcHall(1),
  stronghold: orcHall(2),
  fortress: orcHall(3),
  burrow: orcBurrow,
  o_barracks: orcBarracks,
  altar_storms: orcAltar,
  war_mill: orcWarMill,
  watch_tower: orcWatchTower,
  spirit_lodge: orcSpiritLodge,
  beastiary: orcBeastiary,
  gold_mine: goldMine,
  healing_fountain: healingFountain,
  goblin_shop: goblinShop,
  exile_camp: exileCamp,
  bandit_outpost: banditOutpost,
  warlord_citadel: warlordCitadel,
  stone_wall: stoneWall,
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

interface CachedModel {
  group: THREE.Group;
  height: number;
}

const cache = new Map<string, CachedModel>();

export function hasBuildingModel(defId: string): boolean {
  return defId in BUILDERS;
}

/**
 * Build (or clone from cache) the model for a building type and team.
 * Animated parts are tagged by name: 'banner' (flag pole) and 'glow' (orb/flame).
 */
export function buildBuildingModel(defId: string, team: TeamId, tileW: number, tileH: number): BuildingModel {
  const key = `${defId}|${team}`;
  let cached = cache.get(key);
  if (!cached) {
    const builder = BUILDERS[defId] ?? humanBarracks;
    const batch = new Batch();
    const ctx: BuildCtx = { team, w: tileW * 32, d: tileH * 32, extras: [], height: 60 };
    builder(batch, ctx);
    const group = batch.build();
    for (const e of ctx.extras) {
      if (e === ctx.glow) e.name = 'glow';
      e.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = true;
      });
      group.add(e);
    }
    if (ctx.banner) group.add(ctx.banner);
    // Uniformly fit the footprint (models are authored for their nominal tile size)
    cached = { group, height: ctx.height };
    cache.set(key, cached);
  }
  const group = cached.group.clone(true);
  return {
    group,
    banner: group.getObjectByName('banner') ?? undefined,
    glowOrb: group.getObjectByName('glow') ?? undefined,
    height: cached.height,
  };
}
