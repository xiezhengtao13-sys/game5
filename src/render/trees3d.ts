import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RTSGame } from '../engine/game';
import { patchMaterialFow } from './fow3d';
import { AUTUMN_CROWNS } from './terrain3d';

/**
 * All harvestable map trees drawn as a handful of InstancedMeshes
 * (one per variant × material) instead of one Group per tree.
 * Trees shrink as they are chopped, sway gently and vanish when felled.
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
}

export class TreeField {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[][] = [];
  private slots = new Map<string, Slot>();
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
  }

  update(game: RTSGame): void {
    const time = game.elapsedTime;
    for (const t of game.trees) {
      const slot = this.slots.get(t.id);
      if (!slot) continue;
      let scale = 0;
      if (t.alive && game.fog.isWorldExplored(t.x, t.y)) {
        scale = slot.baseScale * (0.62 + 0.38 * (t.lumber / t.maxLumber));
      }
      const sway = Math.sin(time * 1.4 + slot.phase) * 0.025;
      this.e.set(sway, slot.rot, sway * 0.6);
      this.q.setFromEuler(this.e);
      this.p.set(slot.x, slot.y, slot.z);
      this.s.setScalar(scale);
      this.m.compose(this.p, this.q, this.s);
      for (const inst of this.meshes[slot.variant]) inst.setMatrixAt(slot.index, this.m);
    }
    for (const row of this.meshes) for (const inst of row) inst.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const row of this.meshes) {
      for (const inst of row) {
        inst.geometry.dispose();
        inst.dispose();
      }
    }
    this.group.clear();
  }
}
