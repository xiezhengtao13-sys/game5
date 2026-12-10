import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RTSGame } from '../engine/game';
import { patchMaterialFow } from './fow3d';
import { AUTUMN_CROWNS } from './terrain3d';

/**
 * All harvestable map trees drawn as a handful of InstancedMeshes
 * (one per variant × material) instead of one Group per tree.
 * Trees shrink as they are chopped and sway gently. A felled tree in view topples away from
 * its woodcutter, thumps down and sinks away, leaving a stump.
 */

interface TreeVariant {
  /** `palette`: per-tree crown colours picked by hash (autumn maples and birches). */
  parts: { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial; tinted: boolean; palette?: number[] }[];
}

type Biome = 'temperate' | 'winter' | 'autumn';
const BIRCH_GOLD = [0xe8b931, 0xd99a26, 0xf0cb4a, 0xc9a22c, 0xa9a23a];

function clean(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  }
  return g;
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geo = mergeGeometries(parts.map(clean))!;
  geo.computeBoundingSphere();
  return geo;
}

function buildVariants(biome: Biome = 'temperate'): TreeVariant[] {
  const winter = biome === 'winter';
  const autumn = biome === 'autumn';
  const trunkMat = new THREE.MeshStandardMaterial({ color: autumn ? 0x4e3220 : 0x5a3a22, roughness: 0.92 });
  const pineMat = new THREE.MeshStandardMaterial({ color: winter ? 0x27503d : autumn ? 0x1c5232 : 0x1f5e33, roughness: 0.86, flatShading: true });
  const oakMat = new THREE.MeshStandardMaterial({ color: winter ? 0x3e5646 : autumn ? 0xffffff : 0x347f3a, roughness: 0.86, flatShading: true });
  const birchBark = new THREE.MeshStandardMaterial({ color: 0xd9d4c7, roughness: 0.8 });
  const birchLeaf = new THREE.MeshStandardMaterial({ color: winter ? 0xa8935a : autumn ? 0xffffff : 0x6b9a35, roughness: 0.85, flatShading: true });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xf2f6fb, roughness: 0.72, flatShading: true });
  [trunkMat, pineMat, oakMat, birchBark, birchLeaf, snowMat].forEach(patchMaterialFow);

  // --- Pine: stacked, slightly twisted cones on a short trunk
  const pineTrunk = new THREE.CylinderGeometry(2.4, 4.4, 18, 7);
  pineTrunk.translate(0, 9, 0);
  const pineCones: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const c = new THREE.ConeGeometry(17 - i * 3.4, 17 - i * 1.2, 8);
    c.rotateY(i * 0.7);
    c.translate(0, 19 + i * 8.6, 0);
    pineCones.push(c);
  }

  // --- Oak: thick trunk with a clustered, lumpy crown
  const oakTrunk = new THREE.CylinderGeometry(3.2, 5.4, 22, 7);
  oakTrunk.translate(0, 11, 0);
  const branch = new THREE.CylinderGeometry(1.2, 1.8, 12, 5);
  branch.rotateZ(0.8);
  branch.translate(5, 22, 0);
  const lumps: [number, number, number, number][] = [
    [0, 30, 0, 13],
    [-8, 25, 4, 9.5],
    [8, 26, -3, 10],
    [2, 37, 2, 8.5],
    [-3, 27, -8, 8.5],
  ];
  const oakCrown = lumps.map(([x, y, z, r]) => {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.translate(x, y, z);
    return g;
  });

  // --- Birch: slender pale trunk, tall airy crown
  const birchTrunk = new THREE.CylinderGeometry(1.8, 2.8, 30, 6);
  birchTrunk.translate(0, 15, 0);
  const birchCrown = [
    [0, 33, 0, 10.5, 1.45],
    [-4, 26, 3, 7.5, 1.2],
    [4, 28, -3, 7.5, 1.25],
  ].map(([x, y, z, r, sy]) => {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.scale(1, sy, 1);
    g.translate(x, y, z);
    return g;
  });

  const variants: TreeVariant[] = [
    {
      parts: [
        { geo: merged([pineTrunk]), mat: trunkMat, tinted: false },
        { geo: merged(pineCones), mat: pineMat, tinted: true },
      ],
    },
    {
      parts: [
        { geo: merged([oakTrunk, branch]), mat: trunkMat, tinted: false },
        { geo: merged(oakCrown), mat: oakMat, tinted: true, palette: autumn ? AUTUMN_CROWNS : undefined },
      ],
    },
    {
      parts: [
        { geo: merged([birchTrunk]), mat: birchBark, tinted: false },
        { geo: merged(birchCrown), mat: birchLeaf, tinted: true, palette: autumn ? BIRCH_GOLD : undefined },
      ],
    },
  ];
  if (winter) {
    // Snow resting on each pine tier, and soft caps on top of the leafy crowns
    const pineSnow: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 4; i++) {
      const r = 17 - i * 3.4;
      const h = 17 - i * 1.2;
      const k = 0.5;
      const c = new THREE.ConeGeometry(r * k * 1.08, h * k, 8);
      c.rotateY(i * 0.7);
      c.translate(0, 19 + i * 8.6 + h / 2 + 0.6 - (h * k) / 2, 0);
      pineSnow.push(c);
    }
    const capsOf = (lumpList: number[][], sy = 1) =>
      lumpList.map(([x, y, z, r]) => {
        const g = new THREE.IcosahedronGeometry(r * 0.86, 1);
        g.scale(1, 0.42, 1);
        g.translate(x, y + r * sy * 0.62, z);
        return g;
      });
    variants[0].parts.push({ geo: merged(pineSnow), mat: snowMat, tinted: false });
    variants[1].parts.push({ geo: merged(capsOf(lumps)), mat: snowMat, tinted: false });
    variants[2].parts.push({
      geo: merged(capsOf([[0, 33, 0, 10.5], [-4, 26, 3, 7.5], [4, 28, -3, 7.5]], 1.3)),
      mat: snowMat,
      tinted: false,
    });
  }
  return variants;
}

let sharedVariants: TreeVariant[] | null = null;

/** One standalone tree (pine, oak or birch) for decorative scenes outside a match. */
export function createTreeGroup(variant: number): THREE.Group {
  sharedVariants ??= buildVariants();
  const g = new THREE.Group();
  for (const part of sharedVariants[variant % sharedVariants.length].parts) {
    const m = new THREE.Mesh(part.geo, part.mat);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

interface Slot {
  variant: number;
  index: number;
  x: number;
  y: number;
  z: number;
  rot: number;
  phase: number;
  baseScale: number;
  /** Already felled when the field was built (a resumed match): just a stump, no fall. */
  preDead?: boolean;
  /** Felling animation: start time, fall direction, scale when it broke off. */
  fall?: { t0: number; dx: number; dz: number; scale: number; landed: boolean };
  /** Felled and gone (the stump is placed). */
  done?: boolean;
}

/** Where a toppling tree hit the ground, for dust, leaves and a thump. */
export interface TreeImpact {
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  variant: number;
}

const FALL_TIME = 1.15;
const SINK_START = FALL_TIME + 0.7;
const SINK_END = SINK_START + 0.8;

export class TreeField {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[][] = [];
  private slots = new Map<string, Slot>();
  private stumps: THREE.InstancedMesh[] = [];
  private stumpCount = 0;
  private readonly tiltAxis = new THREE.Vector3();
  private readonly qTilt = new THREE.Quaternion();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor(game: RTSGame, groundY: (x: number, y: number) => number) {
    const variants = buildVariants(game.map.biome ?? 'temperate');
    const counts = [0, 0, 0];
    for (const t of game.trees) counts[t.variant % 3]++;
    this.meshes = variants.map((v, vi) =>
      v.parts.map((part) => {
        const inst = new THREE.InstancedMesh(part.geo, part.mat, Math.max(1, counts[vi]));
        inst.castShadow = true;
        inst.receiveShadow = true;
        inst.frustumCulled = false;
        inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        inst.count = counts[vi];
        this.group.add(inst);
        return inst;
      })
    );

    const next = [0, 0, 0];
    const tint = new THREE.Color();
    for (const t of game.trees) {
      const variant = t.variant % 3;
      const index = next[variant]++;
      const h = ((t.tileX * 928371 + t.tileY * 364479) % 1000) / 1000;
      const slot: Slot = {
        variant,
        index,
        x: t.x + (h - 0.5) * 6,
        y: groundY(t.x, t.y) - 1.5,
        z: t.y + (((h * 7.31) % 1) - 0.5) * 6,
        rot: h * Math.PI * 2,
        phase: h * 40,
        baseScale: 0.9 + h * 0.28,
        preDead: !t.alive,
      };
      this.slots.set(t.id, slot);
      const k = 0.82 + ((h * 13.7) % 1) * 0.3;
      variants[variant].parts.forEach((part, pi) => {
        if (!part.tinted) return;
        if (part.palette) {
          const pick = Math.floor(((h * 57.3) % 1) * part.palette.length);
          tint.setHex(part.palette[pick]).multiplyScalar(0.86 + ((h * 13.7) % 1) * 0.22);
        } else {
          tint.setRGB(k, k * (0.98 + h * 0.06), k * 0.92);
        }
        this.meshes[variant][pi].setColorAt(index, tint);
      });
    }
    for (const row of this.meshes) for (const inst of row) if (inst.instanceColor) inst.instanceColor.needsUpdate = true;

    // Stumps: bark ring plus a pale cut face, revealed one by one as trees fall
    const bark = new THREE.CylinderGeometry(3.4, 4.6, 5, 7);
    bark.translate(0, 2.5, 0);
    const face = new THREE.CylinderGeometry(3.0, 3.4, 0.8, 7);
    face.translate(0, 5.2, 0);
    const barkMat = variants[0].parts[0].mat;
    const faceMat = new THREE.MeshStandardMaterial({ color: 0xc9a273, roughness: 0.9 });
    patchMaterialFow(faceMat);
    this.stumps = [
      [bark, barkMat],
      [face, faceMat],
    ].map(([g, m]) => {
      const inst = new THREE.InstancedMesh(g as THREE.BufferGeometry, m as THREE.Material, Math.max(1, game.trees.length));
      inst.count = 0;
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      this.group.add(inst);
      return inst;
    });
  }

  private addStump(slot: Slot): void {
    if (this.stumpCount >= this.stumps[0].instanceMatrix.count) return;
    this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, slot.rot);
    this.p.set(slot.x, slot.y + 0.5, slot.z);
    this.s.setScalar(slot.baseScale * 0.95);
    this.m.compose(this.p, this.q, this.s);
    for (const inst of this.stumps) {
      inst.setMatrixAt(this.stumpCount, this.m);
      inst.count = this.stumpCount + 1;
      inst.instanceMatrix.needsUpdate = true;
    }
    this.stumpCount++;
  }

  /** Poses every tree; returns the trees that hit the ground this frame. */
  update(game: RTSGame): TreeImpact[] {
    const time = game.elapsedTime;
    const impacts: TreeImpact[] = [];
    for (const t of game.trees) {
      const slot = this.slots.get(t.id);
      if (!slot || slot.done) continue;
      let scale = 0;
      let lift = 0;
      let tilt = 0;
      if (t.alive) {
        if (game.fog.isWorldExplored(t.x, t.y)) scale = slot.baseScale * (0.62 + 0.38 * (t.lumber / t.maxLumber));
      } else if (!slot.fall) {
        this.addStump(slot);
        if (!slot.preDead && game.fog.isWorldVisible(t.x, t.y)) {
          // Topple away from the nearest woodcutter (or a hashed direction if none is close)
          let dir = slot.phase;
          let best = 90;
          for (const u of game.units) {
            if (!u.alive) continue;
            const d = Math.hypot(u.x - t.x, u.y - t.y);
            if (d < best) {
              best = d;
              dir = Math.atan2(t.y - u.y, t.x - u.x);
            }
          }
          slot.fall = { t0: time, dx: Math.cos(dir), dz: Math.sin(dir), scale: slot.baseScale * 0.62, landed: false };
        } else {
          slot.done = true;
        }
      }
      const f = slot.fall;
      if (f) {
        const p = time - f.t0;
        scale = f.scale;
        lift = 4.5 * scale; // the trunk breaks off at the stump top
        const k = Math.min(1, p / FALL_TIME);
        tilt = k * k * (Math.PI / 2 - 0.08);
        if (p > FALL_TIME) {
          tilt -= Math.sin(Math.min(1, (p - FALL_TIME) / 0.32) * Math.PI) * 0.07;
          if (!f.landed) {
            f.landed = true;
            const reach = 26 * scale;
            impacts.push({ x: slot.x + f.dx * reach, y: slot.y, z: slot.z + f.dz * reach, dx: f.dx, dz: f.dz, variant: slot.variant });
          }
        }
        if (p > SINK_START) {
          const sink = Math.min(1, (p - SINK_START) / (SINK_END - SINK_START));
          scale *= 1 - sink * sink;
          lift -= sink * 7;
        }
        if (p >= SINK_END) {
          slot.done = true;
          scale = 0;
        }
      }
      const sway = tilt > 0 ? 0 : Math.sin(time * 1.4 + slot.phase) * 0.025;
      this.e.set(sway, slot.rot, sway * 0.6);
      this.q.setFromEuler(this.e);
      if (tilt > 0 && f) {
        // Tip the crown toward (dx, dz): rotate about up x dir
        this.tiltAxis.set(f.dz, 0, -f.dx);
        this.qTilt.setFromAxisAngle(this.tiltAxis, tilt);
        this.q.premultiply(this.qTilt);
      }
      this.p.set(slot.x, slot.y + lift, slot.z);
      this.s.setScalar(scale);
      this.m.compose(this.p, this.q, this.s);
      for (const inst of this.meshes[slot.variant]) inst.setMatrixAt(slot.index, this.m);
    }
    for (const row of this.meshes) for (const inst of row) inst.instanceMatrix.needsUpdate = true;
    return impacts;
  }

  dispose(): void {
    for (const row of this.meshes) {
      for (const inst of row) {
        inst.geometry.dispose();
        inst.dispose();
      }
    }
    for (const inst of this.stumps) {
      inst.geometry.dispose();
      inst.dispose();
    }
    this.group.clear();
  }
}
