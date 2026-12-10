import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildingEntity, TeamId, UnitEntity } from '../types';
import { buildBuildingModel } from './buildings3d';
import { isPlainPbr, LayeredSet, plainPbrSource } from './mergedMaterials';
import { getUnitDef } from '../engine/combat';
import { glbRegistry } from './gltfRegistry';
import {
  createClothBannerTexture,
  createPlateArmorTextures,
  createRoofShingleTextures,
  createStoneMasonryTextures,
  createTimberTextures,
} from './textures3d';

export interface UnitRig3D {
  root: THREE.Group;
  body: THREE.Group;
  head?: THREE.Object3D;
  armL?: THREE.Object3D;
  armR?: THREE.Object3D;
  legL?: THREE.Object3D;
  legR?: THREE.Object3D;
  /** Hind legs of four-legged beasts (they trot: each swings with the opposite fore leg). */
  legBL?: THREE.Object3D;
  legBR?: THREE.Object3D;
  cape?: THREE.Object3D;
  wingL?: THREE.Object3D;
  wingR?: THREE.Object3D;
  orb?: THREE.Object3D;
  slashArc?: THREE.Mesh;
  selectionRing: THREE.Mesh;
  heroHalo?: THREE.Mesh;
  carryGold?: THREE.Mesh;
  carryWood?: THREE.Mesh;
  shieldBubble?: THREE.Mesh;
  bladestormRing?: THREE.Group;
  /** Soft contact shadow under ground units (the battle renderer draws these instanced instead). */
  blob?: THREE.Mesh;
  isFlying: boolean;
  isHero: boolean;
  baseScale: number;
  glbVersion: number;
}

export interface BuildingRig3D {
  root: THREE.Group;
  structure: THREE.Group;
  banner?: THREE.Object3D;
  glowOrb?: THREE.Object3D;
  selectionRing: THREE.Mesh;
  scaffold?: THREE.Group;
  fireGlow?: THREE.Mesh;
  glbVersion: number;
}

// ==========================================
// SHARED HIGH-CRAFT PBR MATERIAL PALETTE
// ==========================================

class MaterialPalette {
  stone: THREE.MeshStandardMaterial;
  darkStone: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  darkWood: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  darkIron: THREE.MeshStandardMaterial;
  skinHuman: THREE.MeshStandardMaterial;
  skinOrc: THREE.MeshStandardMaterial;
  skinBandit: THREE.MeshStandardMaterial;
  windowGlow: THREE.MeshStandardMaterial;
  fireGlow: THREE.MeshStandardMaterial;
  iceCrystal: THREE.MeshStandardMaterial;
  waterMat: THREE.MeshStandardMaterial;
  foliagePine: THREE.MeshStandardMaterial;
  foliagePineBright: THREE.MeshStandardMaterial;
  foliageOak: THREE.MeshStandardMaterial;
  foliageBush: THREE.MeshStandardMaterial;
  mossyRock: THREE.MeshStandardMaterial;
  mossCap: THREE.MeshStandardMaterial;
  bone: THREE.MeshStandardMaterial;
  fur: THREE.MeshStandardMaterial;
  leather: THREE.MeshStandardMaterial;
  linen: THREE.MeshStandardMaterial;
  featherRed: THREE.MeshStandardMaterial;
  hair: THREE.MeshStandardMaterial;

  private teamMats = new Map<string, THREE.MeshStandardMaterial>();
  private roofMats = new Map<string, THREE.MeshStandardMaterial>();

  constructor() {
    const stoneTex = createStoneMasonryTextures('#9aa5b5', '#687484');
    const darkStoneTex = createStoneMasonryTextures('#556070', '#333d4b');
    const woodTex = createTimberTextures('#8a562b', '#ae723f');
    const darkWoodTex = createTimberTextures('#4a2b14', '#674023');
    const steelTex = createPlateArmorTextures('#e5ecf4', '#9aa8ba', '#536275');
    const goldTex = createPlateArmorTextures('#fef08a', '#f59e0b', '#92400e');

    this.stone = new THREE.MeshStandardMaterial({
      map: stoneTex.map,
      bumpMap: stoneTex.bumpMap,
      bumpScale: 1.8,
      roughness: 0.84,
      metalness: 0.06,
    });
    this.darkStone = new THREE.MeshStandardMaterial({
      map: darkStoneTex.map,
      bumpMap: darkStoneTex.bumpMap,
      bumpScale: 2.0,
      roughness: 0.88,
      metalness: 0.1,
    });
    this.wood = new THREE.MeshStandardMaterial({
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 1.4,
      roughness: 0.82,
    });
    this.darkWood = new THREE.MeshStandardMaterial({
      map: darkWoodTex.map,
      bumpMap: darkWoodTex.bumpMap,
      bumpScale: 1.4,
      roughness: 0.88,
    });
    this.steel = new THREE.MeshStandardMaterial({
      map: steelTex.map,
      bumpMap: steelTex.bumpMap,
      bumpScale: 0.8,
      roughness: 0.28,
      metalness: 0.82,
    });
    this.gold = new THREE.MeshStandardMaterial({
      map: goldTex.map,
      bumpMap: goldTex.bumpMap,
      bumpScale: 0.7,
      roughness: 0.22,
      metalness: 0.88,
      emissive: 0x451a03,
      emissiveIntensity: 0.2,
    });
    this.darkIron = new THREE.MeshStandardMaterial({
      color: 0x334155,
      bumpMap: steelTex.bumpMap,
      bumpScale: 0.9,
      roughness: 0.36,
      metalness: 0.78,
    });
    this.skinHuman = new THREE.MeshStandardMaterial({ color: 0xf0be95, roughness: 0.68 });
    this.skinOrc = new THREE.MeshStandardMaterial({ color: 0x5c8b2f, roughness: 0.72 });
    this.skinBandit = new THREE.MeshStandardMaterial({ color: 0xc28a66, roughness: 0.74 });
    this.windowGlow = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.1,
      roughness: 0.18,
    });
    this.fireGlow = new THREE.MeshStandardMaterial({
      color: 0xfb923c,
      emissive: 0xea580c,
      emissiveIntensity: 1.6,
      roughness: 0.25,
    });
    this.iceCrystal = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.95,
      roughness: 0.12,
      metalness: 0.25,
      transparent: true,
      opacity: 0.9,
    });
    this.waterMat = new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x0891b2,
      emissiveIntensity: 0.55,
      roughness: 0.08,
      metalness: 0.22,
    });
    this.foliagePine = new THREE.MeshStandardMaterial({ color: 0x155d2e, roughness: 0.84 });
    this.foliagePineBright = new THREE.MeshStandardMaterial({ color: 0x1f7a3f, roughness: 0.8 });
    this.foliageOak = new THREE.MeshStandardMaterial({ color: 0x268240, roughness: 0.8 });
    this.foliageBush = new THREE.MeshStandardMaterial({ color: 0x2f8f47, roughness: 0.82 });
    this.mossyRock = new THREE.MeshStandardMaterial({ color: 0x8a867c, roughness: 0.95, flatShading: true });
    this.mossCap = new THREE.MeshStandardMaterial({ color: 0x4f7a32, roughness: 0.95, flatShading: true });
    this.bone = new THREE.MeshStandardMaterial({ color: 0xe9dfc8, roughness: 0.58 });
    this.fur = new THREE.MeshStandardMaterial({ color: 0x6b6158, roughness: 0.92, flatShading: true });
    this.leather = new THREE.MeshStandardMaterial({ color: 0x7c4a2a, roughness: 0.78 });
    this.linen = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.66 });
    this.featherRed = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.7, side: THREE.DoubleSide });
    this.hair = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.85 });
    // Unit armour, wood and stone sample one texture array, so a soldier's textured parts draw in one call
    for (const m of [this.steel, this.gold, this.darkIron, this.wood, this.darkWood, this.stone, this.darkStone]) UNIT_LAYERS.add(m);
    // Team cloth (and the hero tints) too: its double-sided faces are baked in as mirrored triangles
    for (const t of [0, 1, 2, 3] as TeamId[]) UNIT_LAYERS.add(this.getTeamCloth(t));
    for (const tint of ['#1d4ed8', '#312e81', '#b91c1c', '#7f1d1d', '#f8fafc']) UNIT_LAYERS.add(this.getTeamCloth(0, tint));
  }

  getTeamCloth(team: TeamId, tint?: string): THREE.MeshStandardMaterial {
    // A tint fixes the colour whatever the team, so tinted cloth is shared across teams
    const key = tint ? `tint_${tint}` : `${team}`;
    if (!this.teamMats.has(key)) {
      const hex = tint ?? (team === 0 ? '#2563eb' : team === 1 ? '#dc2626' : team === 2 ? '#d97706' : '#16a34a');
      this.teamMats.set(
        key,
        new THREE.MeshStandardMaterial({
          map: createClothBannerTexture(hex, '#fbbf24'),
          roughness: 0.62,
          metalness: 0.14,
          side: THREE.DoubleSide,
        })
      );
    }
    return this.teamMats.get(key)!;
  }

  getRoofMat(team: TeamId, isOrc: boolean): THREE.MeshStandardMaterial {
    const key = `${team}_${isOrc}`;
    if (!this.roofMats.has(key)) {
      const pair = isOrc
        ? createRoofShingleTextures('#b91c1c', '#881919', '#450a0a')
        : team === 0
          ? createRoofShingleTextures('#3b82f6', '#1d4ed8', '#172554')
          : createRoofShingleTextures('#dc2626', '#991b1b', '#450a0a');
      this.roofMats.set(
        key,
        new THREE.MeshStandardMaterial({
          map: pair.map,
          bumpMap: pair.bumpMap,
          bumpScale: 2.2,
          roughness: 0.62,
          metalness: 0.18,
        })
      );
    }
    return this.roofMats.get(key)!;
  }
}

const UNIT_LAYERS = new LayeredSet('unit');
let sharedPalette: MaterialPalette | null = null;
export function getPalette(): MaterialPalette {
  if (!sharedPalette) sharedPalette = new MaterialPalette();
  return sharedPalette;
}

function enableShadows(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

// ==========================================
// SCULPTED GEOMETRY HELPERS (LATHE / BEVEL EXTRUDE / CURVED TUBE)
// ==========================================

let cachedKiteShieldGeo: THREE.ExtrudeGeometry | null = null;
function getKiteShieldGeo(): THREE.ExtrudeGeometry {
  if (!cachedKiteShieldGeo) {
    const s = new THREE.Shape();
    s.moveTo(0, -6.5);
    s.quadraticCurveTo(4.6, -2.5, 4.8, 3.8);
    s.quadraticCurveTo(2.4, 5.8, 0, 5.8);
    s.quadraticCurveTo(-2.4, 5.8, -4.8, 3.8);
    s.quadraticCurveTo(-4.6, -2.5, 0, -6.5);
    cachedKiteShieldGeo = new THREE.ExtrudeGeometry(s, {
      depth: 1.4,
      bevelEnabled: true,
      bevelThickness: 0.5,
      bevelSize: 0.45,
      bevelSegments: 2,
    });
    cachedKiteShieldGeo.center();
  }
  return cachedKiteShieldGeo;
}

let cachedKatanaGeo: THREE.ExtrudeGeometry | null = null;
function getKatanaGeo(): THREE.ExtrudeGeometry {
  if (!cachedKatanaGeo) {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(1.6, 0);
    s.quadraticCurveTo(2.2, 11, 1.3, 21);
    s.lineTo(0, 23.5);
    s.quadraticCurveTo(0.8, 11, 0, 0);
    cachedKatanaGeo = new THREE.ExtrudeGeometry(s, {
      depth: 0.55,
      bevelEnabled: true,
      bevelThickness: 0.2,
      bevelSize: 0.16,
      bevelSegments: 2,
    });
  }
  return cachedKatanaGeo;
}

let cachedBattleAxeBladeGeo: THREE.ExtrudeGeometry | null = null;
function getBattleAxeBladeGeo(): THREE.ExtrudeGeometry {
  if (!cachedBattleAxeBladeGeo) {
    const s = new THREE.Shape();
    s.moveTo(0, -2.2);
    s.quadraticCurveTo(4.8, -5.5, 6.2, -5.8);
    s.quadraticCurveTo(7.5, 0, 6.2, 5.8);
    s.quadraticCurveTo(4.8, 5.5, 0, 2.2);
    s.quadraticCurveTo(-4.8, 5.5, -6.2, 5.8);
    s.quadraticCurveTo(-7.5, 0, -6.2, -5.8);
    s.quadraticCurveTo(-4.8, -5.5, 0, -2.2);
    cachedBattleAxeBladeGeo = new THREE.ExtrudeGeometry(s, {
      depth: 1.0,
      bevelEnabled: true,
      bevelThickness: 0.35,
      bevelSize: 0.3,
      bevelSegments: 2,
    });
    cachedBattleAxeBladeGeo.center();
  }
  return cachedBattleAxeBladeGeo;
}

let cachedCuirassGeo: THREE.LatheGeometry | null = null;
function getSculptedCuirassGeo(): THREE.LatheGeometry {
  if (!cachedCuirassGeo) {
    // Broad heroic armored chest -> cinched waist -> flared fauld armor skirt!
    const pts = [
      new THREE.Vector2(0.1, 0),
      new THREE.Vector2(5.6, 0.2), // Fauld hem
      new THREE.Vector2(4.4, 3.6), // Waist
      new THREE.Vector2(6.2, 8.8), // Chest
      new THREE.Vector2(6.5, 11.4), // Broad heroic shoulders
      new THREE.Vector2(3.8, 13.0), // Gorget collar
      new THREE.Vector2(0.1, 13.0),
    ];
    cachedCuirassGeo = new THREE.LatheGeometry(pts, 12);
    cachedCuirassGeo.scale(1.0, 1.0, 0.72); // Anatomical oval cross-section
  }
  return cachedCuirassGeo;
}

let cachedRobeGeo: THREE.LatheGeometry | null = null;
function getSculptedRobeGeo(): THREE.LatheGeometry {
  if (!cachedRobeGeo) {
    const pts = [
      new THREE.Vector2(0.1, 0),
      new THREE.Vector2(7.6, 0.2), // Flowing robe hem
      new THREE.Vector2(5.4, 8.5),
      new THREE.Vector2(4.2, 13.5), // Sash waist
      new THREE.Vector2(5.6, 19.5), // Shoulders
      new THREE.Vector2(3.6, 22.0),
      new THREE.Vector2(0.1, 22.0),
    ];
    cachedRobeGeo = new THREE.LatheGeometry(pts, 14);
    cachedRobeGeo.scale(1.0, 1.0, 0.85);
  }
  return cachedRobeGeo;
}

function makeCurvedTube(points: [number, number, number][], radius: number, mat: THREE.Material): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return new THREE.Mesh(new THREE.TubeGeometry(curve, 12, radius, 8, false), mat);
}

/**
 * A two-segment limb hanging from a pivot at (x, y, z): upper and lower capsules, the lower one
 * offset forward by `bend`, and an optional end piece (paw, hoof, fist). Returns the pivot group.
 */
function makeLimb(
  x: number,
  y: number,
  z: number,
  r: number,
  l1: number,
  l2: number,
  mat: THREE.Material,
  bend = 0,
  end?: { mat: THREE.Material; r: number; sx?: number; sy?: number; sz?: number }
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const upper = new THREE.Mesh(new THREE.CapsuleGeometry(r, l1, 4, 8), mat);
  upper.position.y = -(l1 / 2 + r * 0.4);
  const lower = new THREE.Mesh(new THREE.CapsuleGeometry(r * 0.8, l2, 4, 8), mat);
  const lowY = -(l1 + r * 0.6 + l2 / 2);
  lower.position.set(0, lowY, bend);
  g.add(upper, lower);
  if (end) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(end.r, 8, 6), end.mat);
    e.scale.set(end.sx ?? 1, end.sy ?? 1, end.sz ?? 1);
    e.position.set(0, lowY - l2 / 2 - r * 0.5, bend * 1.25);
    g.add(e);
  }
  return g;
}

/** Faceted boulder chunk for rock creatures. */
function rockChunk(r: number, mat: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rot = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.rotation.set(rot * 0.7, rot, rot * 0.4);
  return m;
}

// ==========================================
// 3D ARTICULATED UNIT & HERO BUILDER (V2 SCULPTED)
// ==========================================

// ==========================================
// UNIT RIG CACHE + STATIC MESH BAKING
// ==========================================
// Every unit is assembled from dozens of primitives. To keep draw calls low we
// bake all meshes that move together (relative to the same animated pivot)
// into one merged mesh per material, build that template once per
// unit type/team, and hand out cheap clones that share geometry.

const RIG_PIVOTS = ['body', 'head', 'armL', 'armR', 'legL', 'legR', 'legBL', 'legBR', 'cape', 'wingL', 'wingR', 'orb'] as const;
const RIG_TOGGLES = ['slashArc', 'selectionRing', 'heroHalo', 'carryGold', 'carryWood', 'shieldBubble', 'bladestormRing', 'blob'] as const;
type RigPartKey = (typeof RIG_PIVOTS)[number] | (typeof RIG_TOGGLES)[number];

const rigTemplates = new Map<string, UnitRig3D>();
let blobShadowTex: THREE.Texture | null = null;

function getBlobShadowTexture(): THREE.Texture {
  if (blobShadowTex) return blobShadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const grd = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.85)');
  grd.addColorStop(0.55, 'rgba(0,0,0,0.45)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, 64, 64);
  blobShadowTex = new THREE.CanvasTexture(c);
  return blobShadowTex;
}

function normalizeForMerge(src: THREE.BufferGeometry, m: THREE.Matrix4): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
  }
  g.morphAttributes = {};
  g.clearGroups();
  if (!g.attributes.normal) g.computeVertexNormals();
  const count = g.attributes.position.count;
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
  g.applyMatrix4(m);
  if (m.determinant() < 0) {
    // Mirrored parts: restore counter-clockwise winding so front faces stay front.
    for (const name of ['position', 'normal', 'uv']) {
      const a = g.attributes[name] as THREE.BufferAttribute;
      const sz = a.itemSize;
      const arr = a.array as Float32Array;
      for (let t = 0; t + 2 < count; t += 3) {
        for (let k = 0; k < sz; k++) {
          const i1 = (t + 1) * sz + k;
          const i2 = (t + 2) * sz + k;
          const tmp = arr[i1];
          arr[i1] = arr[i2];
          arr[i2] = tmp;
        }
      }
    }
  }
  return g;
}

/**
 * Bake a procedural rig into skinned meshes: every part stays attached to its pivot (the pivots act as bones),
 * but the whole unit draws in a few calls instead of one per part and material. Opaque plain and textured parts
 * share the unit texture-array material; anything else (double-sided cloth, glassy effects) keeps its own.
 */
function skinRig(rig: UnitRig3D): void {
  const pivotKeys = RIG_PIVOTS.filter((k) => rig[k]);
  const bones: THREE.Object3D[] = [rig.root, ...pivotKeys.map((k) => rig[k] as THREE.Object3D)];
  const boneIndex = new Map(bones.map((b, i) => [b, i]));
  const toggles = new Set<THREE.Object3D>();
  for (const k of RIG_TOGGLES) {
    const o = rig[k] as THREE.Object3D | undefined;
    if (o) toggles.add(o);
  }
  rig.root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(rig.root.matrixWorld).invert();
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const merged: THREE.Mesh[] = [];
  const hidden: THREE.Mesh[] = [];
  const visit = (o: THREE.Object3D, bone: number) => {
    for (const child of o.children) {
      if (toggles.has(child) || !child.visible) continue;
      const own = boneIndex.get(child);
      const mesh = child as THREE.Mesh;
      const mat = mesh.material as THREE.Material;
      if (
        mesh.isMesh &&
        !(mesh as THREE.SkinnedMesh).isSkinnedMesh &&
        !(mesh as unknown as THREE.InstancedMesh).isInstancedMesh &&
        !Array.isArray(mat) &&
        (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial &&
        mesh.renderOrder === 0 &&
        mesh.children.length === 0
      ) {
        const g = normalizeForMerge(mesh.geometry, new THREE.Matrix4().multiplyMatrices(rootInv, mesh.matrixWorld));
        // (writing a double-sided member adds the mirrored faces, so skin attributes come after)
        const target: THREE.Material = UNIT_LAYERS.write(g, mat) ?? (isPlainPbr(mat) ? UNIT_LAYERS.writePlain(g, plainPbrSource(mat)) : mat);
        const n = g.attributes.position.count;
        const idx = new Uint16Array(n * 4);
        const w = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) {
          idx[i * 4] = own ?? bone;
          w[i * 4] = 1;
        }
        g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
        g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(w, 4));
        let list = buckets.get(target);
        if (!list) buckets.set(target, (list = []));
        list.push(g);
        // A pivot that is itself a leaf mesh (a cape) stays in place as its own bone, just no longer drawn
        (own !== undefined ? hidden : merged).push(mesh);
        continue;
      }
      visit(child, own ?? bone);
    }
  };
  visit(rig.root, 0);
  if (merged.length + hidden.length < 2) return;
  for (const m of merged) m.parent?.remove(m);
  for (const m of hidden) m.visible = false;
  // Pivots are plain groups, which skinning treats like bones (it only reads their world matrices)
  const skeleton = new THREE.Skeleton(bones as THREE.Bone[]);
  const sphere = new THREE.Sphere();
  for (const [mat, list] of buckets) {
    const geo = mergeGeometries(list, false);
    list.forEach((g) => g.dispose());
    if (!geo) continue;
    const sm = new THREE.SkinnedMesh(geo, rigidSkinning(mat));
    sm.customDepthMaterial = rigidDepthMaterial();
    sm.castShadow = true;
    sm.receiveShadow = true;
    sm.userData.boneKeys = ['', ...pivotKeys];
    rig.root.add(sm);
    sm.bind(skeleton);
    // Bounds come from the rest pose (computing them from bones needs a posed skeleton); the culling
    // sphere is padded so swinging limbs and bobbing flyers are never clipped
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    sm.boundingBox = geo.boundingBox!.clone();
    sphere.copy(geo.boundingSphere!);
    sphere.radius = sphere.radius * 1.35 + 8;
    sm.boundingSphere = sphere.clone();
  }
}

/**
 * Every vertex of a baked rig follows exactly one pivot, so its shaders read one bone matrix instead of the
 * usual four weighted ones (a quarter of the bone texture reads, in the colour and the shadow pass alike).
 */
const RIGID_SKIN: [string, string][] = [
  ['#include <skinbase_vertex>', '#ifdef USE_SKINNING\n\tmat4 boneMatX = getBoneMatrix( skinIndex.x );\n#endif'],
  [
    '#include <skinnormal_vertex>',
    '#ifdef USE_SKINNING\n\tmat4 skinMatrix = bindMatrixInverse * boneMatX * bindMatrix;\n\tobjectNormal = vec4( skinMatrix * vec4( objectNormal, 0.0 ) ).xyz;\n\t#ifdef USE_TANGENT\n\t\tobjectTangent = vec4( skinMatrix * vec4( objectTangent, 0.0 ) ).xyz;\n\t#endif\n#endif',
  ],
  ['#include <skinning_vertex>', '#ifdef USE_SKINNING\n\ttransformed = ( bindMatrixInverse * ( boneMatX * ( bindMatrix * vec4( transformed, 1.0 ) ) ) ).xyz;\n#endif'],
];
const rigidPatched = new WeakSet<THREE.Material>();
function rigidSkinning<T extends THREE.Material>(mat: T): T {
  if (rigidPatched.has(mat)) return mat;
  rigidPatched.add(mat);
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    for (const [from, to] of RIGID_SKIN) shader.vertexShader = shader.vertexShader.replace(from, to);
  };
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey()}|rigid1`;
  mat.needsUpdate = true;
  return mat;
}
let rigidDepth: THREE.MeshDepthMaterial | null = null;
const rigidDepthMaterial = (): THREE.MeshDepthMaterial => (rigidDepth ??= rigidSkinning(new THREE.MeshDepthMaterial()));

/** Free a unit rig's per-instance GPU data (bone textures) once it leaves the scene. */
export function releaseRig(root: THREE.Object3D): void {
  root.traverse((o) => {
    const sm = o as THREE.SkinnedMesh;
    if (sm.isSkinnedMesh) sm.skeleton.dispose();
  });
}

function cloneRig(t: UnitRig3D): UnitRig3D {
  const root = t.root.clone(true);
  const find = (k: string) => root.getObjectByName('rig_' + k);
  const rig: UnitRig3D = {
    ...t,
    root,
    body: find('body') as THREE.Group,
    selectionRing: find('selectionRing') as THREE.Mesh,
  };
  for (const k of [...RIG_PIVOTS, ...RIG_TOGGLES] as RigPartKey[]) {
    if (k === 'body' || k === 'selectionRing') continue;
    (rig as unknown as Record<string, unknown>)[k] = t[k] ? find(k) : undefined;
  }
  // A cloned skinned mesh still points at the template's bones: give each copy its own skeleton
  let skeleton: THREE.Skeleton | null = null;
  for (const child of root.children) {
    const sm = child as THREE.SkinnedMesh;
    if (!sm.isSkinnedMesh || !sm.userData.boneKeys) continue;
    if (!skeleton) {
      const bones = (sm.userData.boneKeys as string[]).map((k) => (k ? find(k)! : root));
      skeleton = new THREE.Skeleton(bones as THREE.Bone[], sm.skeleton.boneInverses);
    }
    sm.bind(skeleton, sm.bindMatrix);
    sm.customDepthMaterial = rigidDepthMaterial();
  }
  return rig;
}

export function createUnitRig3D(u: UnitEntity): UnitRig3D {
  const glbVer = glbRegistry.getVersion();
  const key = `${u.defId}|${u.team}|${u.faction}|${u.isHero ? 1 : 0}`;
  let template = rigTemplates.get(key);
  if (!template || template.glbVersion !== glbVer) {
    template = buildUnitRig3D(u);
    if (!glbRegistry.cloneModel(u.defId)) skinRig(template);
    // Soft contact shadow keeps units grounded at RTS zoom levels
    if (!template.isFlying) {
      const blob = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ map: getBlobShadowTexture(), transparent: true, depthWrite: false, opacity: 0.72 })
      );
      // Units are only drawn where they are visible, so the blob needs no fog-of-war shading.
      (blob.material as THREE.Material).userData.fowCustom = true;
      const r = (template.isHero ? 34 : 27) * template.baseScale;
      blob.scale.set(r, r, 1);
      blob.rotation.x = -Math.PI / 2;
      blob.position.y = 0.6;
      blob.renderOrder = -1;
      template.root.add(blob);
      template.blob = blob;
    }
    for (const k of [...RIG_PIVOTS, ...RIG_TOGGLES] as RigPartKey[]) {
      const o = template[k] as THREE.Object3D | undefined;
      if (o) o.name = 'rig_' + k;
    }
    rigTemplates.set(key, template);
  }
  return cloneRig(template);
}

function buildUnitRig3D(u: UnitEntity): UnitRig3D {
  const pal = getPalette();
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const isDragon = u.defId === 'forest_drake' || u.defId === 'elder_dragon' || u.defId === 'dragon_whelp';
  const isFlying = u.defId === 'gryphon' || u.defId === 'wind_rider' || isDragon;
  const isHero = u.isHero || u.defId === 'warlord_boss' || u.defId === 'elder_dragon';
  const isMounted = u.defId === 'knight' || u.defId === 'raider';
  const isWorker = u.defId === 'peasant' || u.defId === 'peon';
  const isRobed =
    u.defId === 'archmage' ||
    u.defId === 'farseer' ||
    u.defId === 'priest' ||
    u.defId === 'sorceress' ||
    u.defId === 'shaman' ||
    u.defId === 'witch_doctor';

  const baseScale =
    u.defId === 'elder_dragon'
      ? 2.6
      : u.defId === 'dragon_whelp'
        ? 0.82
        : u.defId === 'royal_wagon'
          ? 1.15
          : u.defId === 'warlord_boss'
      ? 1.45
      : u.defId === 'granite_golem'
        ? 1.48
        : isHero
          ? 1.26
          : u.defId === 'bandit_chief' || u.defId === 'ogre_warrior'
            ? 1.24
            : u.defId === 'grunt'
              ? 1.1
              : isWorker
                ? 0.92
                : 1.02;

  // Selection ring
  const ringRadius = isHero ? 21 : isMounted ? 20 : 15.5;
  const selectionRing = new THREE.Mesh(
    new THREE.RingGeometry(ringRadius - 2.4, ringRadius, 36),
    new THREE.MeshBasicMaterial({
      color: u.team === 0 ? 0x4ade80 : u.team === 1 ? 0xef4444 : 0xfbbf24,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
    })
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.9;
  selectionRing.visible = false;
  root.add(selectionRing);

  let heroHalo: THREE.Mesh | undefined;
  if (isHero) {
    heroHalo = new THREE.Mesh(
      new THREE.RingGeometry(ringRadius + 2.2, ringRadius + 5.8, 36),
      new THREE.MeshBasicMaterial({
        color: u.team === 0 ? 0xfacc15 : 0xf97316,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72,
      })
    );
    heroHalo.rotation.x = -Math.PI / 2;
    heroHalo.position.y = 0.7;
    root.add(heroHalo);
  }

  // Glowing 3D Weapon Slash Arc Mesh (visible during attack swing!)
  const slashColor =
    u.defId === 'paladin'
      ? 0xfef08a
      : u.defId === 'blademaster' || u.defId === 'warlord_boss'
        ? 0xf97316
        : u.defId === 'archmage'
          ? 0x38bdf8
          : 0xf8fafc;
  const slashArc = new THREE.Mesh(
    new THREE.RingGeometry(12, 23, 20, 1, -0.7, 1.75),
    new THREE.MeshBasicMaterial({
      color: slashColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.78,
    })
  );
  slashArc.rotation.x = -Math.PI / 2;
  slashArc.position.set(0, 18, 6);
  slashArc.visible = false;
  // Only melee fighters sweep a blade arc; shooters and casters show their projectile instead
  if (!getUnitDef(u.defId).projectileType) body.add(slashArc);

  // Check if user imported a custom .GLB model for this unit!
  const customGlb = glbRegistry.cloneModel(u.defId);
  if (customGlb) {
    body.add(customGlb);
    return {
      root,
      body,
      slashArc: slashArc.parent ? slashArc : undefined,
      selectionRing,
      heroHalo,
      isFlying,
      isHero,
      baseScale: 1,
      glbVersion: glbRegistry.getVersion(),
    };
  }

  let head: THREE.Object3D | undefined;
  let armL: THREE.Object3D | undefined;
  let armR: THREE.Object3D | undefined;
  let legL: THREE.Object3D | undefined;
  let legR: THREE.Object3D | undefined;
  let legBL: THREE.Object3D | undefined;
  let legBR: THREE.Object3D | undefined;
  let cape: THREE.Object3D | undefined;
  let wingL: THREE.Object3D | undefined;
  let wingR: THREE.Object3D | undefined;
  let orb: THREE.Object3D | undefined;
  let carryGold: THREE.Mesh | undefined;
  let carryWood: THREE.Mesh | undefined;

  const clothMat =
    u.defId === 'paladin'
      ? pal.getTeamCloth(u.team, u.team === 0 ? '#1d4ed8' : undefined)
      : u.defId === 'archmage'
        ? pal.getTeamCloth(u.team, '#312e81')
        : u.defId === 'blademaster'
          ? pal.getTeamCloth(u.team, '#b91c1c')
          : u.defId === 'warlord_boss'
            ? pal.getTeamCloth(u.team, '#7f1d1d')
            : pal.getTeamCloth(u.team);

  const skinMat = u.defId.startsWith('bandit')
    ? pal.skinBandit
    : u.faction === 'orc' || ['grunt', 'peon', 'shaman', 'headhunter'].includes(u.defId)
      ? pal.skinOrc
      : pal.skinHuman;

  if (u.defId === 'water_elemental') {
    const vortexPts = [
      new THREE.Vector2(0.5, 0),
      new THREE.Vector2(4.2, 6),
      new THREE.Vector2(9.2, 16),
      new THREE.Vector2(10.6, 25),
      new THREE.Vector2(6.5, 32),
      new THREE.Vector2(0.1, 35),
    ];
    const vortex = new THREE.Mesh(new THREE.LatheGeometry(vortexPts, 14), pal.iceCrystal);
    body.add(vortex);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(10.5, 1.2, 8, 20), pal.gold);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 22;
    orb = ring;
    body.add(ring);

    armL = makeCurvedTube([[-9, 24, 0], [-14, 21, 5], [-11, 16, 10]], 2.6, pal.iceCrystal);
    armR = makeCurvedTube([[9, 24, 0], [14, 21, 5], [11, 16, 10]], 2.6, pal.iceCrystal);
    body.add(armL, armR);
  } else if (u.defId === 'frost_wolf' || u.defId === 'spirit_wolf') {
    // Shaggy wolf: deep chest, darker saddle, ruff, glowing eyes, four jointed legs.
    // The farseer's spirit wolves share the body in translucent violet.
    const ghost = u.defId === 'spirit_wolf';
    const fur = ghost
      ? new THREE.MeshStandardMaterial({ color: 0xb98af7, emissive: 0x6b21a8, emissiveIntensity: 0.7, transparent: true, opacity: 0.84, roughness: 0.35 })
      : new THREE.MeshStandardMaterial({ color: 0xd3dae2, roughness: 0.9 });
    const saddle = ghost
      ? new THREE.MeshStandardMaterial({ color: 0x7c3aed, emissive: 0x4c1d95, emissiveIntensity: 0.8, transparent: true, opacity: 0.88, roughness: 0.35 })
      : new THREE.MeshStandardMaterial({ color: 0x66727f, roughness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.6 });
    const eye = new THREE.MeshStandardMaterial({ color: 0xbaf0ff, emissive: 0x38bdf8, emissiveIntensity: 1.6 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(5, 12, 8, 12), fur);
    torso.rotation.x = Math.PI / 2;
    torso.position.set(0, 13.5, -0.5);
    const chest = new THREE.Mesh(new THREE.SphereGeometry(6.3, 12, 10), fur);
    chest.scale.set(1, 1.1, 1.05);
    chest.position.set(0, 14, 6);
    const back = new THREE.Mesh(new THREE.CapsuleGeometry(3.4, 11, 6, 10), saddle);
    back.rotation.x = Math.PI / 2;
    back.position.set(0, 17.4, -1.5);
    const ruff = new THREE.Mesh(new THREE.ConeGeometry(6.6, 7, 10, 1, true), fur);
    ruff.rotation.x = Math.PI / 2 + 0.5;
    ruff.position.set(0, 17.5, 9.5);
    const hd = new THREE.Group();
    hd.position.set(0, 19.5, 12.5);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(4.2, 12, 10), fur);
    skull.scale.set(1, 0.92, 1.12);
    const snout = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.6, 6.4, 8), fur);
    snout.rotation.x = Math.PI / 2;
    snout.position.set(0, -1.2, 5.2);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 6), dark);
    nose.position.set(0, -0.9, 8.4);
    hd.add(skull, snout, nose);
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(1.5, 4.6, 5), saddle);
      ear.position.set(sx * 2.3, 3.8, -0.6);
      ear.rotation.z = -sx * 0.28;
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 6), eye);
      e.position.set(sx * 1.9, 0.9, 3.5);
      hd.add(ear, e);
    }
    head = hd;
    const tail = makeCurvedTube([[0, 15, -9], [0, 14, -14], [0, 10.5, -18.5]], 2.1, fur);
    const tailTip = new THREE.Mesh(new THREE.SphereGeometry(2, 8, 6), saddle);
    tailTip.position.set(0, 10.3, -18.8);
    const buildLeg = (x: number, z: number, thick: number) => {
      const lg = new THREE.Group();
      lg.position.set(x, 12, z);
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(thick, 5, 4, 8), fur);
      upper.position.y = -3.6;
      const lower = new THREE.Mesh(new THREE.CapsuleGeometry(thick * 0.72, 4.2, 4, 8), fur);
      lower.position.set(0, -8.2, 0.4);
      const paw = new THREE.Mesh(new THREE.SphereGeometry(thick * 0.95, 8, 6), saddle);
      paw.scale.set(1, 0.6, 1.3);
      paw.position.set(0, -11.2, 1);
      lg.add(upper, lower, paw);
      return lg;
    };
    legL = buildLeg(-3, 7, 1.9);
    legR = buildLeg(3, 7, 1.9);
    legBL = buildLeg(-3.2, -7, 2.1);
    legBR = buildLeg(3.2, -7, 2.1);
    body.add(torso, chest, back, ruff, hd, tail, tailTip, legL, legR, legBL, legBR);
  } else if (u.defId === 'gnoll_scout' || u.defId === 'gnoll_poacher') {
    // Hunched hyena-men: spotted fur, long snout, round ears, leather harness
    const poacher = u.defId === 'gnoll_poacher';
    const furM = new THREE.MeshStandardMaterial({ color: poacher ? 0x9a7748 : 0xb38b57, roughness: 0.9 });
    const spotM = new THREE.MeshStandardMaterial({ color: 0x4a3420, roughness: 0.9 });
    const eyeM = new THREE.MeshStandardMaterial({ color: 0xfde68a, emissive: 0xf59e0b, emissiveIntensity: 1.1 });
    legL = makeLimb(-2.8, 11.5, -0.6, 1.9, 4, 4.4, furM, 1.3, { mat: spotM, r: 1.8, sy: 0.55, sz: 1.5 });
    legR = makeLimb(2.8, 11.5, -0.6, 1.9, 4, 4.4, furM, 1.3, { mat: spotM, r: 1.8, sy: 0.55, sz: 1.5 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(4.3, 6, 6, 10), furM);
    torso.rotation.x = 0.45;
    torso.position.set(0, 16, 0.6);
    const harness = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.6, 6, 14), pal.leather);
    harness.rotation.set(Math.PI / 2 + 0.45, 0.5, 0);
    harness.position.set(0, 17, 1.2);
    const loin = new THREE.Mesh(new THREE.BoxGeometry(5.5, 5, 1), pal.leather);
    loin.position.set(0, 10.4, 2.6);
    const mane = makeCurvedTube([[0, 22, -0.5], [0, 19.5, -3.4], [0, 15, -4.6]], 1.3, spotM);
    const tail = makeCurvedTube([[0, 12.5, -3.6], [0, 11, -6.5], [0, 8.5, -8]], 1, spotM);
    body.add(legL, legR, torso, harness, loin, mane, tail);
    for (const [sx, sy, sz] of [[-2.4, 18.5, -2.6], [2.2, 16.5, -3.2], [-1.2, 14.4, -3.4], [2.8, 19.6, -1.4]]) {
      const spot = new THREE.Mesh(new THREE.SphereGeometry(1.1, 6, 5), spotM);
      spot.scale.set(1, 1, 0.4);
      spot.position.set(sx, sy, sz);
      body.add(spot);
    }
    const hd = new THREE.Group();
    hd.position.set(0, 22.6, 4.4);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(3.4, 12, 10), furM);
    const snout = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 2.1, 6.2, 8), furM);
    snout.rotation.x = Math.PI / 2;
    snout.position.set(0, -1, 4.4);
    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(1.35, 8, 6), spotM);
    muzzle.scale.set(1, 0.9, 1.2);
    muzzle.position.set(0, -1, 7.2);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 6), pal.darkIron);
    nose.position.set(0, -0.4, 8.2);
    const crest = makeCurvedTube([[0, 3.6, 1], [0, 3.9, -1.6], [0, 2.4, -3.6]], 1, spotM);
    hd.add(skull, snout, muzzle, nose, crest);
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(1.7, 8, 6), spotM);
      ear.scale.set(0.9, 1.5, 0.35);
      ear.position.set(sx * 2.5, 3.4, -0.8);
      ear.rotation.z = -sx * 0.35;
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.6, 6, 5), eyeM);
      e.position.set(sx * 1.4, 0.8, 2.8);
      hd.add(ear, e);
    }
    head = hd;
    body.add(hd);
    armL = makeLimb(-4.8, 19.6, 1.8, 1.4, 4.2, 4, furM, 1.4, { mat: spotM, r: 1.3 });
    armR = makeLimb(4.8, 19.6, 1.8, 1.4, 4.2, 4, furM, 1.4, { mat: spotM, r: 1.3 });
    if (poacher) {
      const bow = makeCurvedTube([[0, -15.5, 1.5], [0, -10, 5], [0, -4.5, 1.5]], 0.5, pal.darkWood);
      const str = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 11, 4), pal.linen);
      str.position.set(0, -10, 1.5);
      armL.add(bow, str);
      const quiver = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.1, 7, 8), pal.leather);
      quiver.position.set(-1.8, 18, -4.2);
      quiver.rotation.z = 0.4;
      body.add(quiver);
    } else {
      const club = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.2, 10, 6), pal.darkWood);
      club.rotation.x = Math.PI / 2 - 0.5;
      club.position.set(0, -10.4, 5.5);
      const stone = rockChunk(1.9, pal.darkStone, 0, -8.2, 9.6);
      armR.add(club, stone);
    }
    body.add(armL, armR);
  } else if (u.defId === 'centaur_raider') {
    // Horse body with a war-painted rider torso: four trotting legs, spear and round shield
    const coat = new THREE.MeshStandardMaterial({ color: 0x7b4a2a, roughness: 0.75 });
    const maneM = new THREE.MeshStandardMaterial({ color: 0x2b1a10, roughness: 0.85 });
    const skinC = new THREE.MeshStandardMaterial({ color: 0xc28d62, roughness: 0.7 });
    const hoofM = new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.6 });
    const barrel = new THREE.Mesh(new THREE.CapsuleGeometry(5.4, 12, 8, 12), coat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 14.5, -1);
    const rump = new THREE.Mesh(new THREE.SphereGeometry(5.8, 12, 10), coat);
    rump.position.set(0, 15, -8);
    const tail = makeCurvedTube([[0, 17, -12.5], [0, 13.5, -16.5], [0, 8, -17.5]], 1.6, maneM);
    const hoof = { mat: hoofM, r: 1.5, sy: 0.7 };
    legL = makeLimb(-3.1, 12.5, 6, 1.7, 4.6, 4.8, coat, 0.5, hoof);
    legR = makeLimb(3.1, 12.5, 6, 1.7, 4.6, 4.8, coat, 0.5, hoof);
    legBL = makeLimb(-3.3, 12.5, -8, 1.9, 4.6, 4.8, coat, -0.6, hoof);
    legBR = makeLimb(3.3, 12.5, -8, 1.9, 4.6, 4.8, coat, -0.6, hoof);
    const torsoH = new THREE.Mesh(new THREE.CapsuleGeometry(3.4, 6.4, 6, 10), skinC);
    torsoH.position.set(0, 24, 7.4);
    torsoH.rotation.x = 0.12;
    const strap = new THREE.Mesh(new THREE.BoxGeometry(1.4, 10, 7.2), pal.leather);
    strap.position.set(0, 24.6, 7.6);
    strap.rotation.set(0.12, 0, 0.7);
    const sash = new THREE.Mesh(new THREE.TorusGeometry(3.9, 0.8, 6, 14), clothMat);
    sash.rotation.x = Math.PI / 2;
    sash.position.set(0, 19.6, 7);
    const paint = new THREE.Mesh(new THREE.BoxGeometry(5, 0.8, 0.6), pal.featherRed);
    paint.position.set(0, 26.5, 10.8);
    body.add(barrel, rump, tail, legL, legR, legBL, legBR, torsoH, strap, sash, paint);
    const hd = new THREE.Group();
    hd.position.set(0, 32, 8.6);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(3.6, 12, 10), skinC);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(3.9, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), maneM);
    hair.position.set(0, 0.4, -0.5);
    const tailHair = makeCurvedTube([[0, 1, -3.4], [0, -2.5, -5.2], [0, -6, -5.4]], 1.1, maneM);
    const band = new THREE.Mesh(new THREE.TorusGeometry(3.7, 0.45, 6, 14), pal.featherRed);
    band.rotation.x = Math.PI / 2;
    band.position.y = 1.4;
    const brow = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1, 1.1), pal.darkIron);
    brow.position.set(0, 0.5, 3.2);
    const feather = new THREE.Mesh(new THREE.ConeGeometry(0.7, 5, 5), pal.featherRed);
    feather.position.set(2.6, 3.6, -1.6);
    feather.rotation.z = -0.5;
    hd.add(skull, hair, tailHair, band, brow, feather);
    head = hd;
    body.add(hd);
    armL = makeLimb(-4.6, 27.6, 7.6, 1.3, 4.4, 4, skinC, 1.5, { mat: skinC, r: 1.2 });
    armR = makeLimb(4.6, 27.6, 7.6, 1.3, 4.4, 4, skinC, 1.5, { mat: skinC, r: 1.2 });
    const shield = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 0.8, 12), pal.leather);
    shield.rotation.z = Math.PI / 2;
    shield.position.set(-1.4, -7.5, 1.6);
    const boss = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), pal.bone);
    boss.position.set(-1.9, -7.5, 1.6);
    armL.add(shield, boss);
    const spear = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 24, 6), pal.darkWood);
    spear.rotation.x = Math.PI / 2;
    spear.position.set(0, -9.5, 6);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(1, 4, 6), pal.steel);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(0, -9.5, 19.5);
    armR.add(spear, tip);
    body.add(armL, armR);
  } else if (u.defId === 'ogre_warrior') {
    // Pot-bellied brute: grey-green hide, underbite tusks, top-knot, one spiked pauldron, studded club
    const skinO = new THREE.MeshStandardMaterial({ color: 0x8e9a74, roughness: 0.8 });
    legL = makeLimb(-4, 12, 0, 2.8, 3, 3.4, skinO, 0.5, { mat: pal.leather, r: 2.6, sy: 0.6, sz: 1.3 });
    legR = makeLimb(4, 12, 0, 2.8, 3, 3.4, skinO, 0.5, { mat: pal.leather, r: 2.6, sy: 0.6, sz: 1.3 });
    const belly = new THREE.Mesh(new THREE.SphereGeometry(7.2, 14, 12), skinO);
    belly.scale.set(1.1, 1, 1);
    belly.position.set(0, 16.5, 1.4);
    const chest = new THREE.Mesh(new THREE.SphereGeometry(6.4, 14, 12), skinO);
    chest.scale.set(1.3, 0.9, 1);
    chest.position.set(0, 22.5, -0.6);
    const loin = new THREE.Mesh(new THREE.BoxGeometry(9, 6, 1), pal.leather);
    loin.position.set(0, 10.6, 6.4);
    const belt = new THREE.Mesh(new THREE.TorusGeometry(7.4, 1, 6, 16), pal.leather);
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 13;
    const pad = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), pal.darkIron);
    pad.position.set(-7.4, 25.4, -0.4);
    pad.rotation.z = 0.5;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(1.1, 4.6, 6), pal.steel);
    spike.position.set(-9, 28.4, -0.4);
    spike.rotation.z = 0.6;
    body.add(legL, legR, belly, chest, loin, belt, pad, spike);
    const hd = new THREE.Group();
    hd.position.set(0, 28.6, 2.6);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(3.8, 12, 10), skinO);
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(6, 2.8, 4.6), skinO);
    jaw.position.set(0, -2.4, 1.4);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(6, 1.3, 1.6), pal.darkIron);
    brow.position.set(0, 0.9, 3.1);
    const knot = new THREE.Mesh(new THREE.ConeGeometry(1.4, 4, 6), pal.hair);
    knot.position.set(0, 4.4, -0.8);
    hd.add(skull, jaw, brow, knot);
    for (const sx of [-1, 1]) {
      const t = new THREE.Mesh(new THREE.ConeGeometry(0.7, 2.6, 5), pal.bone);
      t.position.set(sx * 1.9, -0.6, 3.7);
      const ear = new THREE.Mesh(new THREE.SphereGeometry(1.1, 6, 5), skinO);
      ear.scale.set(0.5, 1, 1);
      ear.position.set(sx * 3.9, 0.3, 0);
      hd.add(t, ear);
    }
    head = hd;
    body.add(hd);
    armL = makeLimb(-8.6, 23.6, 0, 2.5, 5.2, 5.2, skinO, 1, { mat: skinO, r: 2.7 });
    armR = makeLimb(8.6, 23.6, 0, 2.5, 5.2, 5.2, skinO, 1, { mat: skinO, r: 2.7 });
    // Handle in the fist, heavy end swung forward and down
    const club = new THREE.Mesh(new THREE.CylinderGeometry(1, 3, 15, 8), pal.wood);
    club.rotation.x = -1.04;
    club.position.set(0, -17, 7.4);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const stud = new THREE.Mesh(new THREE.ConeGeometry(0.6, 2.2, 5), pal.steel);
      stud.position.set(Math.cos(a) * 2.7, -5 + (i % 2) * 1.6, Math.sin(a) * 2.7);
      stud.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
      club.add(stud);
    }
    armR.add(club);
    body.add(armL, armR);
  } else if (u.defId === 'granite_golem') {
    // Living rock: faceted boulders, moss on the shoulders, glowing amber eyes and crystal shards
    const rockM = new THREE.MeshStandardMaterial({ color: 0x8c867a, roughness: 0.95, flatShading: true });
    const rockD = new THREE.MeshStandardMaterial({ color: 0x5f5a52, roughness: 0.95, flatShading: true });
    const mossM = new THREE.MeshStandardMaterial({ color: 0x5c7d3a, roughness: 0.95, flatShading: true });
    const glowM = new THREE.MeshStandardMaterial({ color: 0xffd08a, emissive: 0xff8a1a, emissiveIntensity: 1.8 });
    body.add(rockChunk(8.4, rockM, 0, 20, 0, 1.2, 1, 0.9, 0.4), rockChunk(5.4, rockD, 0, 12.5, 0.4, 1.1, 0.8, 1, 1.1));
    for (const sx of [-1, 1]) {
      const moss = new THREE.Mesh(new THREE.SphereGeometry(3.6, 8, 6), mossM);
      moss.scale.set(1.2, 0.45, 1);
      moss.position.set(sx * 6.4, 26.6, -0.6);
      body.add(moss);
    }
    for (const [cx, cy, cz, rz] of [[-3, 26, -5, 0.4], [1.5, 27.5, -5.5, -0.2], [4, 24, -6, -0.6]]) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(1.2, 5.5, 5), pal.iceCrystal);
      c.position.set(cx, cy, cz);
      c.rotation.set(-0.5, 0, rz);
      body.add(c);
    }
    const hd = new THREE.Group();
    hd.position.set(0, 28.5, 3.4);
    hd.add(rockChunk(3.8, rockD, 0, 0, 0, 1.15, 0.9, 1, 0.8));
    for (const sx of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.8, 0.8), glowM);
      e.position.set(sx * 1.5, 0.4, 3.4);
      hd.add(e);
    }
    head = hd;
    body.add(hd);
    const leg = (sx: number) => {
      const g = new THREE.Group();
      g.position.set(sx * 4.2, 11, 0);
      g.add(rockChunk(3.6, rockM, 0, -3, 0, 1, 1.1, 1, sx), rockChunk(3.4, rockD, 0, -8, 0.6, 1.15, 0.8, 1.2, sx * 2));
      return g;
    };
    legL = leg(-1);
    legR = leg(1);
    const arm = (sx: number) => {
      const g = new THREE.Group();
      g.position.set(sx * 10.4, 24.5, 0);
      g.add(rockChunk(4, rockM, 0, -2.6, 0, 1, 1, 1, sx), rockChunk(3.8, rockD, 0, -8.6, 0.8, 1, 1.1, 1, sx * 1.7), rockChunk(4.6, rockM, 0, -14, 1.6, 1.1, 1, 1.1, sx * 2.3));
      return g;
    };
    armL = arm(-1);
    armR = arm(1);
    body.add(legL, legR, armL, armR);
  } else if (isFlying) {
    const beastColor =
      u.defId === 'elder_dragon'
        ? 0x7f1d1d
        : u.defId === 'dragon_whelp'
          ? 0xc2410c
          : u.defId === 'forest_drake'
            ? 0x15803d
            : u.defId === 'wind_rider'
              ? 0x92400e
              : 0xe5e0d8;
    const beastMat = new THREE.MeshStandardMaterial({ color: beastColor, roughness: 0.65 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(6.2, 13, 8, 12), beastMat);
    torso.rotation.x = Math.PI / 2;
    torso.position.y = 33;
    const neck = makeCurvedTube([[0, 34, 8], [0, 38, 13], [0, 39, 17]], 3.6, beastMat);
    const tail = makeCurvedTube([[0, 32, -9], [0, 30, -17], [0, 33, -24]], 2.0, beastMat);
    body.add(torso, neck, tail);
    if (isDragon || u.defId === 'wind_rider') {
      // Dragon/wyvern head: horned snout, amber eyes, a ridge of bone spines down the back
      const dh = new THREE.Group();
      dh.position.set(0, 39.5, 18.5);
      const skullD = new THREE.Mesh(new THREE.SphereGeometry(3.6, 12, 10), beastMat);
      skullD.scale.set(1, 0.9, 1.15);
      const snoutD = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.6, 6), beastMat);
      snoutD.position.set(0, -0.6, 4.4);
      const eyeD = new THREE.MeshStandardMaterial({ color: 0xfde047, emissive: 0xf59e0b, emissiveIntensity: 1.4 });
      dh.add(skullD, snoutD);
      for (const sx of [-1, 1]) {
        const horn = makeCurvedTube([[sx * 1.6, 2.4, -1], [sx * 2.6, 4.6, -4], [sx * 2.4, 5.4, -7.5]], 0.7, pal.bone);
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.7, 6, 5), eyeD);
        e.position.set(sx * 1.8, 0.9, 2.8);
        dh.add(horn, e);
      }
      head = dh;
      body.add(dh);
      for (let i = 0; i < 6; i++) {
        const sp = new THREE.Mesh(new THREE.ConeGeometry(0.9, 3.4, 4), pal.bone);
        sp.position.set(0, 39 - i * 0.4, 6 - i * 4.4);
        sp.rotation.x = -0.4;
        body.add(sp);
      }
      if (u.defId === 'elder_dragon' || u.defId === 'dragon_whelp') {
        // Molten throat and belly plates; the elder also wears a crown of swept-back horns and a spiked tail
        const ember = new THREE.MeshStandardMaterial({ color: 0xfb923c, emissive: 0xea580c, emissiveIntensity: 1.6 });
        const throat = new THREE.Mesh(new THREE.SphereGeometry(2.6, 10, 8), ember);
        throat.scale.set(1, 1.3, 0.8);
        throat.position.set(0, 35.5, 12.5);
        body.add(throat);
        const plateM = new THREE.MeshStandardMaterial({ color: 0xd6a35a, roughness: 0.5, metalness: 0.2 });
        for (let i = 0; i < 4; i++) {
          const plate = new THREE.Mesh(new THREE.BoxGeometry(6.4 - i * 0.6, 0.8, 3), plateM);
          plate.position.set(0, 27.4 + i * 0.2, 6 - i * 4.2);
          body.add(plate);
        }
        if (u.defId === 'elder_dragon') {
          for (const sx of [-1, 1]) {
            const big = makeCurvedTube([[sx * 1.2, 42, 17], [sx * 3.6, 45, 13], [sx * 4.4, 46, 8]], 0.9, pal.bone);
            body.add(big);
          }
          const club = new THREE.Mesh(new THREE.OctahedronGeometry(2.6, 0), pal.bone);
          club.position.set(0, 33, -25);
          body.add(club);
        }
      }
    } else {
      const beak = new THREE.Mesh(new THREE.ConeGeometry(3.2, 7.5, 7), pal.gold);
      beak.rotation.x = Math.PI / 2;
      beak.position.set(0, 38.5, 21);
      body.add(beak);
    }

    // Wings: swept feathers for gryphons and wyverns, scalloped membranes with bone fingers for dragons
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    if (isDragon) {
      wingShape.quadraticCurveTo(12, 7, 25, 4);
      wingShape.lineTo(20, -3);
      wingShape.quadraticCurveTo(17, -2, 15, -8);
      wingShape.quadraticCurveTo(11, -4, 8, -10);
      wingShape.quadraticCurveTo(5, -5, 0, -7);
    } else {
      wingShape.quadraticCurveTo(10, 5, 23, 2);
      wingShape.quadraticCurveTo(18, -7, 12, -8);
      wingShape.lineTo(0, -5);
    }
    wingShape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: isDragon ? 0.5 : 1.2, bevelEnabled: true, bevelSize: 0.4, bevelThickness: 0.4 });
    wingGeo.rotateX(Math.PI / 2);
    const wingMat = isDragon
      ? new THREE.MeshStandardMaterial({ color: new THREE.Color(beastColor).multiplyScalar(0.62), roughness: 0.8, side: THREE.DoubleSide })
      : beastMat;
    const fingers = (g: THREE.Object3D, sx: number) => {
      if (!isDragon) return;
      for (const [tx, tz] of [[25, 4], [15, -8], [8, -10]] as const) {
        g.add(makeCurvedTube([[0, 0.6, 0], [sx * tx * 0.5, 1.4, tz * 0.3 + 1.5], [sx * tx, 0.8, -tz]], 0.45, pal.bone));
      }
    };

    wingL = new THREE.Group();
    wingL.position.set(-5, 36, 2);
    const wl = new THREE.Mesh(wingGeo, wingMat);
    wl.scale.x = -1;
    wingL.add(wl);
    fingers(wingL, -1);

    wingR = new THREE.Group();
    wingR.position.set(5, 36, 2);
    wingR.add(new THREE.Mesh(wingGeo, wingMat));
    fingers(wingR, 1);
    body.add(wingL, wingR);

    if (!isDragon) {
      const rider = new THREE.Mesh(getSculptedCuirassGeo(), clothMat);
      rider.scale.setScalar(0.75);
      rider.position.set(0, 37, 0);
      body.add(rider);
      // Rider's head: a face, and the unit's own headgear (winged helm / orc leather cap)
      const isOrcRider = u.defId === 'wind_rider';
      const rHead = new THREE.Group();
      rHead.position.set(0, 48.6, 0);
      const skull = new THREE.Mesh(new THREE.SphereGeometry(3.8, 12, 10), isOrcRider ? pal.skinOrc : pal.skinHuman);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(4.9, 1.1, 1.2), pal.darkIron);
      brow.position.set(0, 0.5, 3.4);
      rHead.add(skull, brow);
      if (isOrcRider) {
        const cap = new THREE.Mesh(new THREE.SphereGeometry(4.1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), pal.leather);
        cap.position.y = 0.7;
        const knot = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.2, 3, 8), pal.hair);
        knot.position.set(0, 5.4, -1);
        knot.rotation.x = -0.4;
        rHead.add(cap, knot);
        for (const sx of [-1, 1]) {
          const g = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.7, 10), pal.iceCrystal);
          g.rotation.x = Math.PI / 2;
          g.position.set(sx * 1.35, 2.0, 3.6);
          const tusk = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.9, 6), pal.bone);
          tusk.position.set(sx * 1.45, -1.7, 3.3);
          tusk.rotation.set(-0.2, 0, -sx * 0.25);
          rHead.add(g, tusk);
        }
        // Throwing spear
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 26, 6), pal.wood);
        shaft.position.set(6, 45, 2);
        shaft.rotation.x = 0.5;
        const tip = new THREE.Mesh(new THREE.ConeGeometry(1.1, 4, 6), pal.steel);
        tip.position.set(6, 45 + 13 * Math.cos(0.5), 2 + 13 * Math.sin(0.5));
        tip.rotation.x = 0.5;
        body.add(shaft, tip);
      } else {
        const helm = new THREE.Mesh(new THREE.SphereGeometry(4.2, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), pal.steel);
        helm.position.y = 0.7;
        rHead.add(helm);
        for (const sx of [-1, 1]) {
          const wing = new THREE.Mesh(new THREE.BoxGeometry(0.45, 3, 4.8), pal.linen);
          wing.position.set(sx * 4.2, 3.6, -0.5);
          wing.rotation.set(0.35, 0, -sx * 0.45);
          rHead.add(wing);
        }
        // Storm hammer
        const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 14, 6), pal.wood);
        handle.position.set(6, 46, 2);
        handle.rotation.x = 0.35;
        const hammer = new THREE.Mesh(new THREE.BoxGeometry(5.2, 3.4, 3.4), pal.steel);
        hammer.position.set(6, 46 + 7 * Math.cos(0.35), 2 + 7 * Math.sin(0.35));
        hammer.rotation.x = 0.35;
        body.add(handle, hammer);
      }
      body.add(rHead);
      head = rHead;
    }
  } else if (u.defId === 'royal_wagon') {
    // Royal supply wagon: a draught horse in the shafts, a covered cart in the team colour with a
    // strongbox of crown gold at the tail and the royal banner on a pole
    const coat = new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 0.8 });
    const mane = new THREE.MeshStandardMaterial({ color: 0x2b1a10, roughness: 0.85 });
    const hoof = { mat: mane, r: 1.9, sy: 0.6, sz: 1.2 };
    const horse = new THREE.Mesh(new THREE.CapsuleGeometry(4.8, 11, 8, 12), coat);
    horse.rotation.x = Math.PI / 2;
    horse.position.set(0, 13, 17);
    const neck = makeCurvedTube([[0, 15, 23], [0, 19.5, 26], [0, 22, 27.5]], 2.6, coat);
    const hh = new THREE.Group();
    hh.position.set(0, 22.5, 29);
    const skull = new THREE.Mesh(new THREE.BoxGeometry(3.6, 3.8, 6.4), coat);
    skull.position.z = 1.4;
    skull.rotation.x = 0.35;
    const maneTuft = new THREE.Mesh(new THREE.BoxGeometry(1.2, 4.5, 6), mane);
    maneTuft.position.set(0, 1.5, -3);
    hh.add(skull, maneTuft);
    head = hh;
    legL = makeLimb(-2.8, 11, 22, 1.7, 4.4, 4.2, coat, 0.4, hoof);
    legR = makeLimb(2.8, 11, 22, 1.7, 4.4, 4.2, coat, 0.4, hoof);
    legBL = makeLimb(-2.9, 11, 12, 1.9, 4.4, 4.2, coat, -0.3, hoof);
    legBR = makeLimb(2.9, 11, 12, 1.9, 4.4, 4.2, coat, -0.3, hoof);
    body.add(horse, neck, hh, legL, legR, legBL, legBR);
    // Shafts from the cart to the horse's flanks
    for (const sx of [-1, 1]) {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 18, 6), pal.darkWood);
      shaft.rotation.x = Math.PI / 2 - 0.12;
      shaft.position.set(sx * 5.4, 11.5, 10);
      body.add(shaft);
    }
    // Cart bed on four spoked wheels
    const bed = new THREE.Mesh(new THREE.BoxGeometry(14, 3, 22), pal.wood);
    bed.position.set(0, 10, -8);
    const sideM = pal.darkWood;
    for (const sx of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(1, 4, 22), sideM);
      side.position.set(sx * 7, 13, -8);
      body.add(side);
    }
    body.add(bed);
    const wheel = (x: number, z: number) => {
      const w = new THREE.Group();
      w.position.set(x, 6.2, z);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.8, 6, 18), pal.darkIron);
      rim.rotation.y = Math.PI / 2;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 2.6, 8), pal.darkWood);
      hub.rotation.z = Math.PI / 2;
      w.add(rim, hub);
      for (let k = 0; k < 4; k++) {
        const sp = new THREE.Mesh(new THREE.BoxGeometry(0.7, 10.6, 0.9), pal.wood);
        sp.rotation.x = (k / 4) * Math.PI;
        w.add(sp);
      }
      return w;
    };
    for (const sx of [-8, 8]) for (const z of [-15, -1]) body.add(wheel(sx, z));
    // Arched canvas cover over hoops, in the team colour
    const cover = new THREE.Mesh(new THREE.CylinderGeometry(7.4, 7.4, 16, 16, 1, true, -Math.PI / 2, Math.PI), clothMat);
    cover.rotation.x = Math.PI / 2;
    cover.rotation.y = Math.PI / 2;
    cover.position.set(0, 13.5, -6);
    const coverIn = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.2, 16, 16, 1, true, -Math.PI / 2, Math.PI), pal.linen);
    coverIn.rotation.copy(cover.rotation);
    coverIn.position.copy(cover.position);
    coverIn.scale.set(0.98, 1, 0.98);
    body.add(cover, coverIn);
    for (const z of [-13.5, -6, 1.5]) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(7.5, 0.45, 6, 16, Math.PI), pal.darkWood);
      hoop.position.set(0, 13.5, z);
      body.add(hoop);
    }
    // Strongbox at the tail: gold-banded chest with a lid of coins
    const chest = new THREE.Mesh(new THREE.BoxGeometry(8, 5, 5), pal.darkWood);
    chest.position.set(0, 14, -17.5);
    const band = new THREE.Mesh(new THREE.BoxGeometry(8.3, 1, 5.3), pal.gold);
    band.position.set(0, 15.2, -17.5);
    const coins = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3, 1.6, 10), pal.gold);
    coins.position.set(0, 17.2, -17.5);
    body.add(chest, band, coins);
    // Royal banner
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 26, 6), pal.wood);
    pole.position.set(-6, 22, -16);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.4, 7, 9), clothMat);
    flag.position.set(-6, 31, -20.4);
    const crownM = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.5, 6, 10), pal.gold);
    crownM.position.set(-5.7, 31, -20.4);
    crownM.rotation.y = Math.PI / 2;
    body.add(pole, flag, crownM);
  } else if (u.defId === 'demolisher') {
    // Orc catapult: spiked wheels, timber chassis, A-frame with an axle, and a throwing arm with a
    // counterweight and a burning boulder. The arm is authored pointing forward and flipped by a
    // 180-degree yaw applied after its pitch, so the attack swing hurls it up and over the front.
    const spokedWheel = (x: number, z: number) => {
      const w = new THREE.Group();
      w.position.set(x, 6.5, z);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.2, 2.4, 14), pal.darkWood);
      disc.rotation.z = Math.PI / 2;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(6.2, 0.7, 6, 18), pal.darkIron);
      rim.rotation.y = Math.PI / 2;
      w.add(disc, rim);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const sp = new THREE.Mesh(new THREE.ConeGeometry(0.7, 2.6, 5), pal.steel);
        sp.position.set(0, Math.sin(a) * 7.2, Math.cos(a) * 7.2);
        sp.rotation.x = a - Math.PI / 2;
        sp.rotation.x = 0;
        sp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, Math.sin(a), Math.cos(a)));
        w.add(sp);
      }
      return w;
    };
    for (const sx of [-11, 11]) for (const sz of [-8, 8]) body.add(spokedWheel(sx, sz));
    for (const sx of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3, 28), pal.wood);
      rail.position.set(sx * 8, 9.5, 0);
      body.add(rail);
    }
    for (const z of [-11, 0, 11]) {
      const cross = new THREE.Mesh(new THREE.BoxGeometry(18.6, 2.4, 2.6), pal.darkWood);
      cross.position.set(0, 9.5, z);
      body.add(cross);
    }
    const deck = new THREE.Mesh(new THREE.BoxGeometry(14, 1.2, 20), pal.wood);
    deck.position.set(0, 10.6, 0);
    body.add(deck);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(1.8, 15, 1.8), pal.darkWood);
        post.position.set(sx * 6.4, 17.5, -1 + sz * 3.6);
        post.rotation.x = -sz * 0.26;
        body.add(post);
      }
    }
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 15, 8), pal.darkIron);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, 24.5, -1);
    const ram = new THREE.Mesh(new THREE.ConeGeometry(2.2, 8, 6), pal.steel);
    ram.rotation.x = Math.PI / 2;
    ram.position.set(0, 9.5, 17);
    const skullF = new THREE.Mesh(new THREE.SphereGeometry(2.4, 8, 6), pal.bone);
    skullF.position.set(0, 13, 13.6);
    body.add(axle, ram, skullF);
    armR = new THREE.Group();
    armR.position.set(0, 24.5, -1);
    armR.rotation.order = 'YXZ';
    armR.rotation.y = Math.PI;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.5, 24, 8), pal.wood);
    beam.rotation.x = 2.09;
    beam.position.set(0, -2, 3.5);
    const weight = new THREE.Mesh(new THREE.BoxGeometry(7, 6, 6), pal.darkIron);
    weight.position.set(0, 4.6, -7.6);
    const bucket = new THREE.Mesh(new THREE.SphereGeometry(3.4, 10, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), pal.darkWood);
    bucket.position.set(0, -6.4, 14.4);
    const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(2.8, 0), pal.fireGlow);
    boulder.position.set(0, -5.6, 14.4);
    armR.add(beam, weight, bucket, boulder);
    body.add(armR);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 14, 6), pal.darkWood);
    pole.position.set(-7.5, 17, -12);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.4, 6, 5), clothMat);
    flag.position.set(-7.5, 21, -14.6);
    body.add(pole, flag);
  } else {
    // ==========================================
    // SCULPTED ARTICULATED HUMANOID / MOUNTED WARRIOR & HERO RIG
    // ==========================================
    let riderOffsetY = 0;

    if (isMounted) {
      riderOffsetY = 12;
      if (u.defId === 'raider') {
        // Great war-wolf with a team saddle blanket
        const wFur = new THREE.MeshStandardMaterial({ color: 0x5b4d40, roughness: 0.9 });
        const wDark = new THREE.MeshStandardMaterial({ color: 0x2f2822, roughness: 0.9 });
        const wEye = new THREE.MeshStandardMaterial({ color: 0xfde68a, emissive: 0xf59e0b, emissiveIntensity: 1.3 });
        const torso = new THREE.Mesh(new THREE.CapsuleGeometry(5.2, 12, 8, 12), wFur);
        torso.rotation.x = Math.PI / 2;
        torso.position.set(0, 13.5, -1);
        const chest = new THREE.Mesh(new THREE.SphereGeometry(6.4, 12, 10), wFur);
        chest.scale.set(1, 1.1, 1.05);
        chest.position.set(0, 14, 6.5);
        const ruff = makeCurvedTube([[0, 19.5, 9], [0, 18.5, 5], [0, 17.6, 1]], 2.6, wDark);
        const blanket = new THREE.Mesh(new THREE.BoxGeometry(11.6, 1.4, 10), clothMat);
        blanket.position.set(0, 18.6, -1);
        const wh = new THREE.Group();
        wh.position.set(0, 19.5, 13.5);
        const skull = new THREE.Mesh(new THREE.SphereGeometry(4.2, 12, 10), wFur);
        skull.scale.set(1, 0.92, 1.12);
        const snout = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.6, 6.4, 8), wFur);
        snout.rotation.x = Math.PI / 2;
        snout.position.set(0, -1.2, 5.2);
        const nose = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 6), wDark);
        nose.position.set(0, -0.9, 8.4);
        wh.add(skull, snout, nose);
        for (const sx of [-1, 1]) {
          const ear = new THREE.Mesh(new THREE.ConeGeometry(1.5, 4.6, 5), wDark);
          ear.position.set(sx * 2.3, 3.8, -0.6);
          ear.rotation.z = -sx * 0.28;
          const e = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 6), wEye);
          e.position.set(sx * 1.9, 0.9, 3.5);
          wh.add(ear, e);
        }
        const tail = makeCurvedTube([[0, 15, -9], [0, 14, -14], [0, 10.5, -18.5]], 2.1, wDark);
        const paw = { mat: wDark, r: 2, sy: 0.6, sz: 1.3 };
        legL = makeLimb(-3.1, 12, 7, 1.9, 4.2, 4.2, wFur, 0.5, paw);
        legR = makeLimb(3.1, 12, 7, 1.9, 4.2, 4.2, wFur, 0.5, paw);
        legBL = makeLimb(-3.3, 12, -7, 2.1, 4.2, 4.2, wFur, -0.4, paw);
        legBR = makeLimb(3.3, 12, -7, 2.1, 4.2, 4.2, wFur, -0.4, paw);
        body.add(torso, chest, ruff, blanket, wh, tail, legL, legR, legBL, legBR);
      } else {
        // Barded warhorse: head with chanfron and mane, team caparison, four jointed legs
        const coat = new THREE.MeshStandardMaterial({ color: 0x8a5a36, roughness: 0.75 });
        const maneM = new THREE.MeshStandardMaterial({ color: 0x2b1a10, roughness: 0.85 });
        const hoofM = new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.6 });
        const mBody = new THREE.Mesh(new THREE.CapsuleGeometry(5.6, 13, 8, 12), coat);
        mBody.rotation.x = Math.PI / 2;
        mBody.position.y = 13.5;
        const drape = new THREE.Mesh(new THREE.CylinderGeometry(6.4, 7.4, 12, 12, 1, true), clothMat);
        drape.rotation.x = Math.PI / 2;
        drape.position.set(0, 12.6, -1);
        drape.scale.set(1, 1, 0.82);
        const trim = new THREE.Mesh(new THREE.BoxGeometry(12.8, 1, 13), pal.gold);
        trim.position.set(0, 18.6, -1);
        const mNeck = makeCurvedTube([[0, 15, 7], [0, 21, 11], [0, 23, 14]], 3.2, coat);
        const mane = makeCurvedTube([[0, 25.5, 13], [0, 23.5, 10], [0, 19, 6.5]], 1.4, maneM);
        const hh = new THREE.Group();
        hh.position.set(0, 23.5, 16);
        const muzzle = new THREE.Mesh(new THREE.BoxGeometry(3.8, 4, 8), coat);
        muzzle.rotation.x = 0.55;
        muzzle.position.set(0, -1.4, 2.6);
        const chanfron = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.2, 7.4), pal.steel);
        chanfron.rotation.x = 0.55;
        chanfron.position.set(0, 0.8, 2.2);
        hh.add(muzzle, chanfron);
        for (const sx of [-1, 1]) {
          const ear = new THREE.Mesh(new THREE.ConeGeometry(0.9, 3, 5), coat);
          ear.position.set(sx * 1.4, 2.6, -1.2);
          hh.add(ear);
        }
        const mTail = makeCurvedTube([[0, 15, -9], [0, 12, -14], [0, 7, -15]], 1.5, maneM);
        const hoof = { mat: hoofM, r: 1.5, sy: 0.7 };
        legL = makeLimb(-3.4, 12, 6.5, 1.7, 4.6, 4.6, coat, 0.5, hoof);
        legR = makeLimb(3.4, 12, 6.5, 1.7, 4.6, 4.6, coat, 0.5, hoof);
        legBL = makeLimb(-3.6, 12, -7, 1.9, 4.6, 4.6, coat, -0.6, hoof);
        legBR = makeLimb(3.6, 12, -7, 1.9, 4.6, 4.6, coat, -0.6, hoof);
        body.add(mBody, drape, trim, mNeck, mane, hh, mTail, legL, legR, legBL, legBR);
      }
    } else if (!isRobed) {
      // Sculpted armored greaves + boots
      const buildLeg = (sx: number) => {
        const lg = new THREE.Group();
        lg.position.set(sx, 10.5, 0);
        const thigh = new THREE.Mesh(
          new THREE.CapsuleGeometry(2.1, 5.6, 6, 10),
          isWorker ? pal.darkWood : pal.darkIron
        );
        thigh.position.y = -4.2;
        const boot = new THREE.Mesh(
          new THREE.BoxGeometry(3.8, 3.2, 5.8),
          isHero ? pal.gold : isWorker ? pal.darkWood : pal.steel
        );
        boot.position.set(0, -8.8, 1.1);
        lg.add(thigh, boot);
        return lg;
      };
      legL = buildLeg(-3.3);
      legR = buildLeg(3.3);
      body.add(legL, legR);
    }

    // Sculpted Lathe Torso (Cuirass or Flowing Wizard Robe!)
    const torsoMat =
      ['paladin', 'footman', 'knight', 'spirit_guardian'].includes(u.defId)
        ? pal.steel
        : u.defId === 'warlord_boss'
          ? pal.darkIron
          : clothMat;

    if (isRobed && !isMounted) {
      const robe = new THREE.Mesh(getSculptedRobeGeo(), clothMat);
      robe.position.y = 0.5;
      body.add(robe);
      const sash = new THREE.Mesh(new THREE.TorusGeometry(4.4, 0.9, 8, 16), pal.gold);
      sash.rotation.x = Math.PI / 2;
      sash.position.y = 14;
      body.add(sash);
    } else {
      const cuirass = new THREE.Mesh(getSculptedCuirassGeo(), torsoMat);
      cuirass.position.y = riderOffsetY + 9.2;
      body.add(cuirass);

      // Heraldic Tabard cloth hanging front
      const tabard = new THREE.Mesh(new THREE.BoxGeometry(5.6, 11.5, 1.2), clothMat);
      tabard.position.set(0, riderOffsetY + 14.2, 4.4);
      body.add(tabard);

      // Ornate Belt Ring
      const belt = new THREE.Mesh(
        new THREE.TorusGeometry(4.6, 0.85, 8, 16),
        isHero ? pal.gold : pal.darkWood
      );
      belt.rotation.x = Math.PI / 2;
      belt.scale.set(1.0, 0.78, 1.0);
      belt.position.y = riderOffsetY + 12.6;
      body.add(belt);
    }

    // Layered curved shoulder pauldrons
    if (!isWorker) {
      const pauldronMat = isHero ? pal.gold : u.faction === 'orc' ? pal.darkIron : pal.steel;
      const pRad = isHero ? 5.0 : 3.7;
      for (const sx of [-1, 1]) {
        const pGroup = new THREE.Group();
        pGroup.position.set(sx * (isHero ? 7.6 : 6.4), riderOffsetY + 20.8, 0);
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(pRad, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
          pauldronMat
        );
        dome.rotation.z = -sx * 0.48;
        pGroup.add(dome);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(pRad * 0.92, 0.7, 6, 16), isHero ? clothMat : pal.gold);
        rim.rotation.x = Math.PI / 2;
        rim.rotation.y = sx * 0.48;
        rim.position.y = -0.6;
        pGroup.add(rim);

        // Brutal curved spikes for Warlord / Orc Grunts!
        if (u.defId === 'warlord_boss' || u.defId === 'grunt' || u.defId === 'bandit_chief') {
          const spike = new THREE.Mesh(new THREE.ConeGeometry(1.3, 5.5, 6), pal.steel);
          spike.position.set(sx * 2.2, 3.8, 0);
          spike.rotation.z = -sx * 0.5;
          pGroup.add(spike);
        }
        body.add(pGroup);
      }
    }

    // Sculpted Arched Hero Cape (curved plane with embroidered border!)
    if (isHero || u.defId === 'knight' || u.defId === 'archmage' || u.defId === 'priest') {
      const capeGeo = new THREE.PlaneGeometry(11.5, 16.5, 4, 6);
      const pos = capeGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        // Flare width toward bottom & curve backward gracefully
        const t = (8.25 - vy) / 16.5;
        pos.setX(i, vx * (0.78 + t * 0.42));
        pos.setZ(i, -Math.sin(t * Math.PI * 0.65) * 3.4 - Math.abs(vx) * 0.14);
      }
      capeGeo.computeVertexNormals();
      cape = new THREE.Mesh(capeGeo, clothMat);
      cape.position.set(0, riderOffsetY + 13.5, -4.6);
      body.add(cape);
    }

    // Blademaster iconic twin clan war-banners
    if (u.defId === 'blademaster') {
      for (const sx of [-4.2, 4.2]) {
        const pole = makeCurvedTube(
          [[sx, riderOffsetY + 14, -4.2], [sx * 1.15, riderOffsetY + 26, -5.2], [sx * 1.3, riderOffsetY + 37, -5.6]],
          0.65,
          pal.darkWood
        );
        const flag = new THREE.Mesh(new THREE.BoxGeometry(5.6, 10, 0.5), clothMat);
        flag.position.set(sx * 1.35, riderOffsetY + 32, -5.6);
        body.add(pole, flag);
      }
    }

    // Head + Sculpted Helmet / Plume / Curved Horns / Bent Wizard Hat
    const headGroup = new THREE.Group();
    headGroup.position.y = riderOffsetY + 25.8;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(4.5, 14, 12), skinMat);
    headGroup.add(skull);

    // Subtle dark visor eyes / brow shadow for character expression
    const brow = new THREE.Mesh(new THREE.BoxGeometry(5.8, 1.3, 1.4), pal.darkIron);
    brow.position.set(0, 0.6, 4.0);
    headGroup.add(brow);

    if (u.defId === 'paladin') {
      // Sculpted Crowned Greathelm + Flowing Curved Horsehair Plume!
      const helm = new THREE.Mesh(
        new THREE.SphereGeometry(5.0, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.64),
        pal.gold
      );
      helm.position.y = 0.6;
      const crown = new THREE.Mesh(new THREE.TorusGeometry(4.7, 0.85, 8, 16), pal.gold);
      crown.rotation.x = Math.PI / 2;
      crown.position.y = 3.8;
      const plume = makeCurvedTube(
        [[0, 5.2, 1.2], [0, 9.2, -1.2], [0, 7.2, -6.5], [0, 2.5, -8.5]],
        1.7,
        pal.getTeamCloth(u.team, '#f8fafc')
      );
      headGroup.add(helm, crown, plume);
    } else if (u.defId === 'archmage' || u.defId === 'sorceress') {
      // Sculpted Curved Wizard Pointed Hat + Golden Brim!
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(8.8, 9.4, 1.1, 18), clothMat);
      brim.position.y = 3.0;
      const hatCurve = makeCurvedTube(
        [[0, 3.2, 0], [0.4, 8.8, -0.8], [1.6, 13.5, -3.5], [2.2, 15.2, -6.0]],
        3.2,
        clothMat
      );
      hatCurve.scale.set(1.1, 1.0, 1.1);
      const band = new THREE.Mesh(new THREE.TorusGeometry(5.0, 0.75, 8, 18), pal.gold);
      band.rotation.x = Math.PI / 2;
      band.position.y = 3.8;
      headGroup.add(brim, hatCurve, band);
    } else if (u.defId === 'warlord_boss' || u.defId === 'grunt' || u.defId === 'bandit_chief') {
      const helm = new THREE.Mesh(
        new THREE.SphereGeometry(5.1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
        pal.darkIron
      );
      helm.position.y = 0.8;
      headGroup.add(helm);
      // Curved bull horns!
      for (const sx of [-1, 1]) {
        const horn = makeCurvedTube(
          [[sx * 4.2, 2.5, 0.5], [sx * 8.2, 5.4, 1.4], [sx * 9.5, 10.0, 2.8]],
          1.2,
          pal.steel
        );
        headGroup.add(horn);
      }
      if (u.defId === 'warlord_boss') {
        const eyeGlow = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.1, 1.5), pal.fireGlow);
        eyeGlow.position.set(0, 0.5, 4.1);
        headGroup.add(eyeGlow);
      }
    } else if (u.defId === 'blademaster') {
      const band = new THREE.Mesh(new THREE.TorusGeometry(4.7, 0.75, 8, 16), pal.gold);
      band.rotation.x = Math.PI / 2;
      band.position.y = 2.4;
      const ponytail = makeCurvedTube(
        [[0, 4.5, -1.5], [0, 8.2, -4.2], [0, 4.0, -8.4]],
        1.5,
        pal.darkIron
      );
      headGroup.add(band, ponytail);
    } else if (u.defId === 'peon') {
      // Knotted leather bandana instead of the peasant's straw hat
      const band = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.9, 8, 16), pal.leather);
      band.rotation.x = Math.PI / 2;
      band.position.y = 1.8;
      const knot = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 1.6), pal.leather);
      knot.position.set(0, 1.8, -4.8);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(1.2, 3.2, 0.4), pal.leather);
      tail.position.set(0.6, 0, -5.3);
      tail.rotation.z = 0.3;
      headGroup.add(band, knot, tail);
    } else if (isWorker) {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 7.6, 2.6, 14), pal.wood);
      brim.position.y = 3.6;
      headGroup.add(brim);
    } else if (u.defId === 'rifleman') {
      // Brimmed steel kettle hat with a team-colour band
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(7.4, 7.4, 0.7, 20), pal.steel);
      brim.position.y = 2.1;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(4.9, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), pal.steel);
      dome.position.y = 2.0;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(4.95, 4.95, 1.1, 16, 1, true), clothMat);
      band.position.y = 2.9;
      headGroup.add(brim, dome, band);
    } else if (u.defId === 'priest') {
      // White mitre with a gold stripe
      const mitre = new THREE.Mesh(new THREE.CylinderGeometry(2.9, 4.6, 7.6, 14), pal.linen);
      mitre.position.y = 5.6;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.1, 7.6, 0.5), pal.gold);
      stripe.position.set(0, 5.6, 3.85);
      stripe.rotation.x = -0.22;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(4.55, 0.55, 8, 18), pal.gold);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 1.9;
      headGroup.add(mitre, stripe, rim);
    } else if (u.defId === 'headhunter') {
      // Bone headband and a red mohawk
      const band = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.7, 8, 16), pal.bone);
      band.rotation.x = Math.PI / 2;
      band.position.y = 1.6;
      headGroup.add(band);
      for (let i = 0; i < 5; i++) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.95, 3.6 - Math.abs(i - 2) * 0.5, 6), pal.featherRed);
        spike.position.set(0, 4.6 - Math.abs(i - 2) * 0.35, 2.8 - i * 1.7);
        spike.rotation.x = -0.25 + i * 0.12;
        headGroup.add(spike);
      }
    } else if (u.defId === 'shaman') {
      // Bone skull-cap crowned with feathers
      const cap = new THREE.Mesh(new THREE.SphereGeometry(4.9, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.45), pal.bone);
      cap.position.y = 0.9;
      headGroup.add(cap);
      for (const [x, rz, mat] of [[-1.6, 0.35, pal.featherRed], [0, 0, pal.linen], [1.6, -0.35, pal.featherRed]] as const) {
        const f = new THREE.Mesh(new THREE.BoxGeometry(0.9, 6.2, 0.3), mat);
        f.position.set(x, 7.2, -2.2);
        f.rotation.set(-0.35, 0, rz);
        headGroup.add(f);
      }
    } else if (u.defId === 'witch_doctor') {
      // Painted bone mask and a fan of feathers
      const mask = new THREE.Mesh(new THREE.BoxGeometry(6.2, 7.4, 0.9), pal.bone);
      mask.position.set(0, -0.2, 4.7);
      headGroup.add(mask);
      for (const sx of [-1, 1]) {
        const eye = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.8, 0.3), pal.darkIron);
        eye.position.set(sx * 1.4, 0.8, 5.2);
        headGroup.add(eye);
      }
      const paint = new THREE.Mesh(new THREE.BoxGeometry(0.7, 5.2, 0.3), pal.featherRed);
      paint.position.set(0, -0.6, 5.2);
      headGroup.add(paint);
      for (let i = 0; i < 5; i++) {
        const f = new THREE.Mesh(new THREE.BoxGeometry(0.9, 6.6, 0.3), i % 2 ? pal.linen : pal.featherRed);
        f.position.set((i - 2) * 1.6, 6.8, 2.2);
        f.rotation.z = -(i - 2) * 0.28;
        headGroup.add(f);
      }
    } else if (u.defId === 'farseer') {
      // Wolf-pelt hood: the wolf's head sits on top, ears up
      const hood = new THREE.Mesh(new THREE.SphereGeometry(5.4, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), pal.fur);
      hood.position.y = 0.4;
      const snout = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.4, 4.2), pal.fur);
      snout.position.set(0, 4.6, 3.4);
      const nose = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1, 0.8), pal.hair);
      nose.position.set(0, 4.9, 5.6);
      headGroup.add(hood, snout, nose);
      for (const sx of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(1.2, 3, 6), pal.fur);
        ear.position.set(sx * 2.6, 6.2, 0.6);
        ear.rotation.z = -sx * 0.25;
        headGroup.add(ear);
      }
    } else if (u.defId === 'raider') {
      // Leather cap with a black topknot
      const cap = new THREE.Mesh(new THREE.SphereGeometry(4.85, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), pal.leather);
      cap.position.y = 0.8;
      const knot = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.4, 3.6, 8), pal.hair);
      knot.position.set(0, 6.4, -1.2);
      knot.rotation.x = -0.4;
      headGroup.add(cap, knot);
    } else if (['footman', 'knight', 'spirit_guardian'].includes(u.defId)) {
      const helm = new THREE.Mesh(
        new THREE.SphereGeometry(5.0, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.65),
        pal.steel
      );
      helm.position.y = 0.8;
      const crest = makeCurvedTube([[0, 5.2, 1], [0, 7.4, -1.5], [0, 4.8, -5.2]], 1.15, clothMat);
      headGroup.add(helm, crest);
    } else {
      const hood = new THREE.Mesh(new THREE.ConeGeometry(5.6, 7.2, 12), clothMat);
      hood.position.y = 4.4;
      headGroup.add(hood);
    }
    // Orcs show their tusks under whatever they wear (not behind a mask)
    if (skinMat === pal.skinOrc && u.defId !== 'witch_doctor') {
      for (const sx of [-1, 1]) {
        const tusk = new THREE.Mesh(new THREE.ConeGeometry(0.6, 2.2, 6), pal.bone);
        tusk.position.set(sx * 1.7, -2.0, 3.9);
        tusk.rotation.set(-0.2, 0, -sx * 0.25);
        headGroup.add(tusk);
      }
    }
    body.add(headGroup);
    head = headGroup;

    // Articulated Sculpted Capsule Arms + Gauntlets
    const buildArm = (sx: number) => {
      const ag = new THREE.Group();
      ag.position.set(sx * (isHero ? 7.6 : 6.4), riderOffsetY + 19.2, 0);
      const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(1.85, 6.2, 6, 10), torsoMat);
      sleeve.position.y = -4.2;
      const hand = new THREE.Mesh(new THREE.SphereGeometry(2.1, 8, 8), isHero ? pal.gold : skinMat);
      hand.position.y = -8.2;
      ag.add(sleeve, hand);
      return ag;
    };
    armL = buildArm(-1);
    armR = buildArm(1);

    // Off-hand Sculpted Beveled Kite Shield or Tome!
    if (['paladin', 'footman', 'knight', 'spirit_guardian'].includes(u.defId)) {
      const shield = new THREE.Mesh(getKiteShieldGeo(), isHero ? pal.gold : pal.steel);
      shield.rotation.y = Math.PI / 2;
      shield.position.set(-2.2, -4.5, 4.2);
      const crossV = new THREE.Mesh(new THREE.BoxGeometry(2.1, 7.2, 1.5), clothMat);
      crossV.position.set(-2.3, -4.4, 4.2);
      const crossH = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.5, 5.2), clothMat);
      crossH.position.set(-2.3, -3.4, 4.2);
      armL.add(shield, crossV, crossH);
    } else if (u.defId === 'archmage' || u.defId === 'priest') {
      const book = new THREE.Mesh(new THREE.BoxGeometry(4.4, 5.8, 1.8), pal.gold);
      book.position.set(-2.2, -3.5, 4.6);
      book.rotation.y = 0.4;
      armL.add(book);
    }

    // Main-hand Sculpted High-Craft 3D Weapons!
    if (u.defId === 'paladin') {
      const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.05, 23, 10), pal.darkWood);
      haft.position.set(0, -2, 8);
      haft.rotation.x = Math.PI / 2.6;
      const hammerHead = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 10.5, 8), pal.gold);
      hammerHead.rotation.x = Math.PI / 2;
      hammerHead.position.set(0, 4, 16);
      const runeCore = new THREE.Mesh(new THREE.BoxGeometry(6.8, 3.2, 4.2), pal.windowGlow);
      runeCore.position.set(0, 4, 16);
      armR.add(haft, hammerHead, runeCore);
    } else if (u.defId === 'blademaster') {
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 6.5, 8), pal.darkWood);
      grip.rotation.x = Math.PI / 2;
      grip.position.set(0, -6.5, 3.5);
      const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 0.8, 12), pal.gold);
      tsuba.rotation.x = Math.PI / 2;
      tsuba.position.set(0, -6.5, 6.8);
      const blade = new THREE.Mesh(getKatanaGeo(), pal.steel);
      blade.rotation.x = Math.PI / 2;
      blade.position.set(-0.6, -6.2, 7.0);
      armR.add(grip, tsuba, blade);
    } else if (isRobed) {
      // Twisted Curved Arcane / Holy Staff cradling spinning crystal & runic halo!
      const staff = makeCurvedTube([[0, -10, 4], [0.6, 2, 5.5], [-0.5, 13, 6.2], [0, 17, 5.5]], 0.9, pal.gold);
      const orbGroup = new THREE.Group();
      orbGroup.position.set(0, 20, 5.8);
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(3.6),
        u.defId === 'priest' ? pal.windowGlow : pal.iceCrystal
      );
      const halo = new THREE.Mesh(new THREE.TorusGeometry(4.8, 0.45, 6, 16), pal.gold);
      orbGroup.add(crystal, halo);
      orb = orbGroup;
      armR.add(staff, orbGroup);
    } else if (u.defId === 'rifleman') {
      const stock = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.8, 10), pal.darkWood);
      stock.position.set(0, -5, 6);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.3, 15, 10), pal.darkIron);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, -4.5, 14.5);
      const muzzle = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.35, 6, 12), pal.gold);
      muzzle.position.set(0, -4.5, 22);
      armR.add(stock, barrel, muzzle);
    } else if (['bandit_archer', 'headhunter', 'gnoll_poacher'].includes(u.defId)) {
      const bow = new THREE.Mesh(new THREE.TorusGeometry(7.2, 0.85, 8, 18, Math.PI), pal.wood);
      bow.position.set(0, -4, 8);
      bow.rotation.y = Math.PI / 2;
      armR.add(bow);
    } else if (['warlord_boss', 'grunt', 'bandit_raider', 'bandit_chief'].includes(u.defId)) {
      const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 22, 8), pal.darkWood);
      haft.position.set(0, -2, 8);
      haft.rotation.x = Math.PI / 2.6;
      const axeHead = new THREE.Mesh(
        getBattleAxeBladeGeo(),
        u.defId === 'warlord_boss' ? pal.fireGlow : pal.steel
      );
      axeHead.rotation.y = Math.PI / 2;
      axeHead.position.set(0, 4, 15.5);
      armR.add(haft, axeHead);
    } else if (isWorker) {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.8, 15, 8), pal.wood);
      handle.position.set(0, -3, 5);
      handle.rotation.x = Math.PI / 3;
      const pick = makeCurvedTube([[-5, 1, 8], [0, 3.2, 9.5], [5, 1, 8]], 0.9, pal.darkIron);
      armR.add(handle, pick);

      carryGold = new THREE.Mesh(new THREE.DodecahedronGeometry(4.5), pal.gold);
      carryGold.position.set(0, 12, 8.5);
      carryGold.visible = false;
      carryWood = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.8, 14, 10), pal.wood);
      carryWood.rotation.z = Math.PI / 2;
      carryWood.position.set(0, 14, 7.5);
      carryWood.visible = false;
      body.add(carryGold, carryWood);
    } else {
      // Sculpted Medieval Knight Broadsword / Lance
      const blade = new THREE.Mesh(
        new THREE.ConeGeometry(1.5, isMounted ? 26 : 16, 4),
        pal.steel
      );
      blade.rotation.x = Math.PI / 2;
      blade.position.set(0, -4.5, isMounted ? 17 : 12.5);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.2, 1.3), pal.gold);
      guard.position.set(0, -4.5, 4.6);
      const pommel = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 8), pal.gold);
      pommel.position.set(0, -4.5, 1.8);
      armR.add(blade, guard, pommel);
    }

    body.add(armL, armR);
  }

  // Divine Shield Bubble & Bladestorm Vortex
  let shieldBubble: THREE.Mesh | undefined;
  let bladestormRing: THREE.Group | undefined;
  if (isHero) {
    shieldBubble = new THREE.Mesh(
      new THREE.SphereGeometry(21, 18, 14),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.26 })
    );
    shieldBubble.position.y = 19;
    shieldBubble.visible = false;
    root.add(shieldBubble);

    bladestormRing = new THREE.Group();
    const bGeo = new THREE.TorusGeometry(29, 2.4, 8, 28, Math.PI * 1.45);
    const b1 = new THREE.Mesh(bGeo, new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.85 }));
    b1.rotation.x = Math.PI / 2;
    const b2 = new THREE.Mesh(bGeo, new THREE.MeshBasicMaterial({ color: 0xfef08a }));
    b2.rotation.x = Math.PI / 2;
    b2.rotation.z = Math.PI;
    b2.scale.setScalar(0.75);
    bladestormRing.add(b1, b2);
    bladestormRing.position.y = 15;
    bladestormRing.visible = false;
    root.add(bladestormRing);
  }

  body.scale.setScalar(baseScale);
  enableShadows(body);

  return {
    root,
    body,
    head,
    armL,
    armR,
    legL,
    legR,
    legBL,
    legBR,
    cape,
    wingL,
    wingR,
    orb,
    slashArc: slashArc.parent ? slashArc : undefined,
    selectionRing,
    heroHalo,
    carryGold,
    carryWood,
    shieldBubble,
    bladestormRing,
    isFlying,
    isHero,
    baseScale,
    glbVersion: glbRegistry.getVersion(),
  };
}

// ==========================================
// 3D SCULPTED MEDIEVAL BUILDINGS (V2 GABLED & BEVELED)
// ==========================================

export function createBuildingRig3D(b: BuildingEntity): BuildingRig3D {
  const pal = getPalette();
  const root = new THREE.Group();
  const structure = new THREE.Group();
  root.add(structure);

  const w = b.tileW * 32;
  const d = b.tileH * 32;

  const ringRad = Math.max(w, d) * 0.58;
  const selectionRing = new THREE.Mesh(
    new THREE.RingGeometry(ringRad - 3.5, ringRad, 44),
    new THREE.MeshBasicMaterial({
      color: b.team === 0 ? 0x4ade80 : b.team === 1 ? 0xef4444 : 0xfbbf24,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    })
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 1.0;
  selectionRing.visible = false;
  root.add(selectionRing);

  const customGlb = glbRegistry.cloneModel(b.defId);
  if (customGlb) {
    structure.add(customGlb);
    return {
      root,
      structure,
      selectionRing,
      glbVersion: glbRegistry.getVersion(),
    };
  }

  // Modular architecture kit (merged per material, cached per type & team)
  const model = buildBuildingModel(b.defId, b.team, b.tileW, b.tileH);
  structure.add(model.group);
  const banner = model.banner;
  const glowOrb = model.glowOrb;

  // Timber construction scaffolding (posts, ledger boards, braces, planks)
  const scaffold = new THREE.Group();
  const sh = Math.max(36, model.height * 0.7);
  const hw = w * 0.47;
  const hd = d * 0.47;
  const postGeo = new THREE.BoxGeometry(2.4, sh, 2.4);
  for (const sx of [-1, 0, 1]) {
    for (const sz of [-1, 1]) {
      const p = new THREE.Mesh(postGeo, pal.wood);
      p.position.set(sx * hw, sh / 2, sz * hd);
      scaffold.add(p);
    }
  }
  for (const level of [0.33, 0.66, 0.98]) {
    for (const sz of [-1, 1]) {
      const ledger = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, 1.6, 2.2), pal.darkWood);
      ledger.position.set(0, sh * level, sz * hd);
      scaffold.add(ledger);
      const plank = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, 1, 6), pal.wood);
      plank.position.set(0, sh * level + 1.2, sz * (hd - 3));
      scaffold.add(plank);
    }
    for (const sx of [-1, 1]) {
      const ledger = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.6, d * 0.96), pal.darkWood);
      ledger.position.set(sx * hw, sh * level, 0);
      scaffold.add(ledger);
    }
  }
  for (const sz of [-1, 1]) {
    const brace = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(hw, sh * 0.66), 1.4, 1.4), pal.darkWood);
    brace.position.set(-hw / 2, sh * 0.33, sz * (hd + 1.2));
    brace.rotation.z = Math.atan2(sh * 0.66, hw);
    scaffold.add(brace);
  }
  scaffold.visible = !b.completed;
  enableShadows(scaffold);
  root.add(scaffold);

  // Damage fire: the renderer's particle system burns flames and smoke at these roof-line points
  const fireGlow = new THREE.Mesh();
  fireGlow.userData.firePoints = [
    [-w * 0.18, model.height * 0.6, d * 0.1, 1.1],
    [w * 0.16, model.height * 0.55, -d * 0.12, 0.85],
    [0, model.height * 0.5, d * 0.22, 0.7],
  ];
  fireGlow.visible = false;
  root.add(fireGlow);

  return {
    root,
    structure,
    banner,
    glowOrb,
    selectionRing,
    scaffold,
    fireGlow,
    glbVersion: glbRegistry.getVersion(),
  };
}

// ==========================================
// 3D ENVIRONMENT PROPS (trees are instanced in trees3d.ts)
// ==========================================

export function createBoulderMesh3D(scale = 1): THREE.Group {
  const pal = getPalette();
  const g = new THREE.Group();
  const main = new THREE.Mesh(new THREE.DodecahedronGeometry(11 * scale, 1), pal.mossyRock);
  main.scale.set(1.2, 0.7, 1.0);
  main.position.y = 5.5 * scale;
  const moss = new THREE.Mesh(
    new THREE.SphereGeometry(10.5 * scale, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.32),
    pal.mossCap
  );
  moss.scale.set(1.15, 0.55, 0.95);
  moss.position.y = 6.4 * scale;
  const sub = new THREE.Mesh(new THREE.DodecahedronGeometry(6.5 * scale, 0), pal.mossyRock);
  sub.position.set(8 * scale, 3.2 * scale, 5 * scale);
  sub.rotation.set(0.4, 0.9, 0.2);
  g.add(main, moss, sub);
  enableShadows(g);
  return g;
}

export function createBushMesh3D(scale = 1): THREE.Group {
  const pal = getPalette();
  const g = new THREE.Group();
  const m1 = new THREE.Mesh(new THREE.DodecahedronGeometry(7.5 * scale, 1), pal.foliageBush);
  m1.position.y = 5 * scale;
  const m2 = new THREE.Mesh(new THREE.DodecahedronGeometry(5.5 * scale, 1), pal.foliageOak);
  m2.position.set(5 * scale, 4 * scale, 3 * scale);
  g.add(m1, m2);
  enableShadows(g);
  return g;
}

export function createBridge3D(wWorld: number, dWorld: number): THREE.Group {
  const pal = getPalette();
  const g = new THREE.Group();
  // Slightly arched timber bridge deck with stone corner bollards + lantern posts!
  const deck = new THREE.Mesh(new THREE.BoxGeometry(wWorld, 4, dWorld), pal.wood);
  deck.position.y = 2.2;
  g.add(deck);

  for (const sx of [-wWorld / 2 + 4, wWorld / 2 - 4]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(4, 12, dWorld), pal.darkWood);
    rail.position.set(sx, 8, 0);
    g.add(rail);
    for (const sz of [-dWorld / 2 + 6, dWorld / 2 - 6]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(7, 18, 7), pal.stone);
      post.position.set(sx, 9, sz);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(3.2, 8, 8), pal.windowGlow);
      lamp.position.set(sx, 20, sz);
      g.add(post, lamp);
    }
  }
  enableShadows(g);
  return g;
}
