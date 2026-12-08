import * as THREE from 'three';
import type { BuildingEntity, TeamId, UnitEntity } from '../types';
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
    this.mossyRock = new THREE.MeshStandardMaterial({
      map: darkStoneTex.map,
      bumpMap: darkStoneTex.bumpMap,
      bumpScale: 2.2,
      color: 0x7e8a80,
      roughness: 0.92,
    });
  }

  getTeamCloth(team: TeamId, tint?: string): THREE.MeshStandardMaterial {
    const key = `${team}_${tint ?? ''}`;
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

function makeGabledRoof(width: number, height: number, depth: number, mat: THREE.Material): THREE.Mesh {
  const s = new THREE.Shape();
  s.moveTo(-width / 2, 0);
  s.lineTo(width / 2, 0);
  s.lineTo(0, height);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: 1.5,
    bevelSize: 1.2,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depth / 2);
  return new THREE.Mesh(geo, mat);
}

// ==========================================
// 3D ARTICULATED UNIT & HERO BUILDER (V2 SCULPTED)
// ==========================================

export function createUnitRig3D(u: UnitEntity): UnitRig3D {
  const pal = getPalette();
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const isFlying = u.defId === 'gryphon' || u.defId === 'wind_rider' || u.defId === 'forest_drake';
  const isHero = u.isHero || u.defId === 'warlord_boss';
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
    u.defId === 'warlord_boss'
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
  body.add(slashArc);

  // Check if user imported a custom .GLB model for this unit!
  const customGlb = glbRegistry.cloneModel(u.defId);
  if (customGlb) {
    body.add(customGlb);
    return {
      root,
      body,
      slashArc,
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
  } else if (u.defId === 'spirit_wolf') {
    const wolfMat = new THREE.MeshStandardMaterial({
      color: 0xa855f7,
      emissive: 0x6b21a8,
      emissiveIntensity: 0.85,
      transparent: true,
      opacity: 0.86,
      roughness: 0.3,
    });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(4.8, 12, 8, 12), wolfMat);
    torso.rotation.x = Math.PI / 2;
    torso.position.y = 11.5;
    const wHead = new THREE.Mesh(new THREE.ConeGeometry(4.5, 10, 8), wolfMat);
    wHead.rotation.x = Math.PI / 2;
    wHead.position.set(0, 14.5, 12);
    head = wHead;
    const tail = makeCurvedTube([[0, 12, -9], [0, 16, -15], [0, 19, -18]], 1.4, wolfMat);
    legL = new THREE.Mesh(new THREE.CapsuleGeometry(1.5, 7, 4, 8), wolfMat);
    legL.position.set(-3.4, 5, 5.5);
    legR = legL.clone();
    legR.position.set(3.4, 5, -5.5);
    body.add(torso, wHead, tail, legL, legR);
  } else if (isFlying) {
    const beastColor = u.defId === 'forest_drake' ? 0x15803d : u.defId === 'wind_rider' ? 0x92400e : 0xe5e0d8;
    const beastMat = new THREE.MeshStandardMaterial({ color: beastColor, roughness: 0.65 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(6.2, 13, 8, 12), beastMat);
    torso.rotation.x = Math.PI / 2;
    torso.position.y = 33;
    const neck = makeCurvedTube([[0, 34, 8], [0, 38, 13], [0, 39, 17]], 3.6, beastMat);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(3.2, 7.5, 7), pal.gold);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 38.5, 21);
    const tail = makeCurvedTube([[0, 32, -9], [0, 30, -17], [0, 33, -24]], 2.0, beastMat);
    body.add(torso, neck, beak, tail);

    // Sculpted swept feather wings
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    wingShape.quadraticCurveTo(10, 5, 23, 2);
    wingShape.quadraticCurveTo(18, -7, 12, -8);
    wingShape.lineTo(0, -5);
    wingShape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 1.2, bevelEnabled: true, bevelSize: 0.4, bevelThickness: 0.4 });
    wingGeo.rotateX(Math.PI / 2);

    wingL = new THREE.Group();
    wingL.position.set(-5, 36, 2);
    const wl = new THREE.Mesh(wingGeo, beastMat);
    wl.scale.x = -1;
    wingL.add(wl);

    wingR = new THREE.Group();
    wingR.position.set(5, 36, 2);
    wingR.add(new THREE.Mesh(wingGeo, beastMat));
    body.add(wingL, wingR);

    if (u.defId !== 'forest_drake') {
      const rider = new THREE.Mesh(getSculptedCuirassGeo(), clothMat);
      rider.scale.setScalar(0.75);
      rider.position.set(0, 37, 0);
      const rHead = new THREE.Mesh(new THREE.SphereGeometry(3.8, 12, 10), pal.steel);
      rHead.position.set(0, 49, 0);
      body.add(rider, rHead);
    }
  } else if (u.defId === 'demolisher') {
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(20, 6.5, 26), pal.wood);
    chassis.position.y = 9;
    const ironTrim = new THREE.Mesh(new THREE.BoxGeometry(21, 2, 27), pal.darkIron);
    ironTrim.position.y = 11.5;
    body.add(chassis, ironTrim);
    const wheelGeo = new THREE.CylinderGeometry(6.5, 6.5, 3, 14);
    for (const sx of [-11.5, 11.5]) {
      for (const sz of [-8, 8]) {
        const w = new THREE.Mesh(wheelGeo, pal.darkWood);
        w.rotation.z = Math.PI / 2;
        w.position.set(sx, 6.5, sz);
        body.add(w);
      }
    }
    armR = new THREE.Group();
    armR.position.set(0, 14, 6);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.9, 23, 8), pal.darkWood);
    beam.position.set(0, 5, -7);
    beam.rotation.x = 1.1;
    const cup = new THREE.Mesh(new THREE.DodecahedronGeometry(4.8, 0), pal.fireGlow);
    cup.position.set(0, 11, -16);
    armR.add(beam, cup);
    body.add(armR);
  } else {
    // ==========================================
    // SCULPTED ARTICULATED HUMANOID / MOUNTED WARRIOR & HERO RIG
    // ==========================================
    let riderOffsetY = 0;

    if (isMounted) {
      riderOffsetY = 12;
      const mountMat = u.defId === 'raider' ? pal.darkStone : pal.wood;
      const mBody = new THREE.Mesh(new THREE.CapsuleGeometry(5.6, 13, 8, 12), mountMat);
      mBody.rotation.x = Math.PI / 2;
      mBody.position.y = 13.5;
      const bard = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.5, 11, 10, 1, false, 0, Math.PI * 2), clothMat);
      bard.rotation.x = Math.PI / 2;
      bard.position.y = 13.8;
      const mNeck = makeCurvedTube([[0, 15, 7], [0, 21, 11], [0, 23, 15]], 3.2, mountMat);
      const mTail = makeCurvedTube([[0, 15, -9], [0, 12, -14], [0, 7, -15]], 1.4, pal.darkWood);
      legL = new THREE.Mesh(new THREE.CapsuleGeometry(1.6, 8, 4, 8), mountMat);
      legL.position.set(-4.2, 5.5, 6.5);
      legR = legL.clone();
      legR.position.set(4.2, 5.5, -6.5);
      body.add(mBody, bard, mNeck, mTail, legL, legR);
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

    // Iconic Warcraft III Layered Curved Shoulder Pauldrons!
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
    } else if (isWorker) {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 7.6, 2.6, 14), pal.wood);
      brim.position.y = 3.6;
      headGroup.add(brim);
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
    cape,
    wingL,
    wingR,
    orb,
    slashArc,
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
  const isOrc = b.faction === 'orc';
  const roofMat = pal.getRoofMat(b.team, isOrc);
  const clothMat = pal.getTeamCloth(b.team);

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

  let banner: THREE.Object3D | undefined;
  let glowOrb: THREE.Object3D | undefined;

  if (b.defId === 'gold_mine') {
    // Sculpted layered granite mountainside with mine portal & glowing gold veins
    const mainRock = new THREE.Mesh(new THREE.DodecahedronGeometry(w * 0.46, 1), pal.darkStone);
    mainRock.scale.set(1.15, 0.78, 1.0);
    mainRock.position.y = 24;
    const rockL = new THREE.Mesh(new THREE.DodecahedronGeometry(w * 0.3, 1), pal.mossyRock);
    rockL.position.set(-24, 16, 10);
    const rockR = new THREE.Mesh(new THREE.DodecahedronGeometry(w * 0.28, 1), pal.mossyRock);
    rockR.position.set(24, 15, 10);
    structure.add(mainRock, rockL, rockR);

    // Timber portal + minecart rails
    const frameL = new THREE.Mesh(new THREE.BoxGeometry(5.5, 24, 7), pal.darkWood);
    frameL.position.set(-14, 12, w * 0.36);
    const frameR = frameL.clone();
    frameR.position.x = 14;
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(38, 6, 9), pal.wood);
    lintel.position.set(0, 25, w * 0.36);
    const cave = new THREE.Mesh(new THREE.BoxGeometry(24, 21, 10), new THREE.MeshBasicMaterial({ color: 0x090b10 }));
    cave.position.set(0, 10.5, w * 0.31);
    for (const rx of [-6, 6]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 26), pal.steel);
      rail.position.set(rx, 0.8, w * 0.48);
      structure.add(rail);
    }
    structure.add(frameL, frameR, lintel, cave);

    // Prismatic gold crystal clusters
    for (const [ox, oy, oz] of [[-26, 20, 14], [26, 20, 12], [-18, 36, -6], [16, 38, -8], [0, 48, 2]]) {
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(7.2), pal.gold);
      crystal.position.set(ox, oy, oz);
      crystal.rotation.set(ox * 0.1, oz * 0.1, 0.35);
      structure.add(crystal);
    }
  } else if (b.defId === 'healing_fountain') {
    const basinPts = [
      new THREE.Vector2(w * 0.48, 0),
      new THREE.Vector2(w * 0.44, 10),
      new THREE.Vector2(w * 0.38, 10),
      new THREE.Vector2(w * 0.35, 3),
    ];
    const basin = new THREE.Mesh(new THREE.LatheGeometry(basinPts, 20), pal.stone);
    const pool = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.38, w * 0.38, 7, 20), pal.waterMat);
    pool.position.y = 4.5;
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 9.5, 30, 12), pal.stone);
    spire.position.y = 18;
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(9.5), pal.iceCrystal);
    crystal.position.y = 42;
    glowOrb = crystal;
    structure.add(basin, pool, spire, crystal);
  } else if (b.defId === 'goblin_shop') {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 5, d * 0.9), pal.wood);
    deck.position.y = 2.5;
    const tentPts = [
      new THREE.Vector2(w * 0.44, 5),
      new THREE.Vector2(w * 0.42, 16),
      new THREE.Vector2(w * 0.25, 32),
      new THREE.Vector2(0.5, 45),
    ];
    const tent = new THREE.Mesh(new THREE.LatheGeometry(tentPts, 10), pal.getTeamCloth(3, '#6d28d9'));
    const trim = new THREE.Mesh(new THREE.TorusGeometry(w * 0.42, 2.2, 8, 20), pal.gold);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 16;
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(5.2, 10, 10), pal.windowGlow);
    lantern.position.set(0, 48, 0);
    glowOrb = lantern;
    structure.add(deck, tent, trim, lantern);
  } else if (b.defId === 'exile_camp') {
    // Draped Scalloped Medieval Royal Pavilion Tent + Barrels + Weapon Rack + Crackling Stone Firepit!
    const bellPts = [
      new THREE.Vector2(30, 0),
      new THREE.Vector2(28, 20),
      new THREE.Vector2(33, 22), // Overhanging scalloped valance
      new THREE.Vector2(18, 36),
      new THREE.Vector2(1.0, 47),
    ];
    const pavilion = new THREE.Mesh(new THREE.LatheGeometry(bellPts, 12), roofMat);
    pavilion.position.set(-10, 0, -6);
    const goldBand = new THREE.Mesh(new THREE.TorusGeometry(30.5, 1.5, 8, 24), pal.gold);
    goldBand.rotation.x = Math.PI / 2;
    goldBand.position.set(-10, 21.5, -6);
    const finial = new THREE.Mesh(new THREE.OctahedronGeometry(4.5), pal.gold);
    finial.position.set(-10, 50, -6);
    structure.add(pavilion, goldBand, finial);

    // Sculpted Supply Barrels & Crate
    const barrelPts = [
      new THREE.Vector2(4.2, 0),
      new THREE.Vector2(5.4, 5),
      new THREE.Vector2(4.2, 10),
    ];
    const barrelGeo = new THREE.LatheGeometry(barrelPts, 10);
    const b1 = new THREE.Mesh(barrelGeo, pal.wood);
    b1.position.set(24, 0, -14);
    const b2 = new THREE.Mesh(barrelGeo, pal.darkWood);
    b2.position.set(31, 0, -6);
    structure.add(b1, b2);

    // Cobblestone Firepit + Logs + Multi-tongue Flame!
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const st = new THREE.Mesh(new THREE.DodecahedronGeometry(3.0), pal.darkStone);
      st.position.set(22 + Math.cos(a) * 9.5, 2.2, 18 + Math.sin(a) * 9.5);
      structure.add(st);
    }
    const log1 = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 12, 6), pal.darkWood);
    log1.rotation.z = Math.PI / 2;
    log1.position.set(22, 2.5, 18);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(6.5, 17, 7), pal.fireGlow);
    flame.position.set(22, 11, 18);
    glowOrb = flame;
    structure.add(log1, flame);

    banner = buildFlagPole(24, 0, -26, clothMat, pal.gold);
    structure.add(banner);
  } else if (b.defId === 'bandit_outpost') {
    const fort = new THREE.Mesh(new THREE.BoxGeometry(w * 0.78, 24, d * 0.78), pal.darkWood);
    fort.position.y = 12;
    const roof = makeGabledRoof(w * 0.9, 22, d * 0.86, pal.getRoofMat(1, true));
    roof.position.y = 24;
    structure.add(fort, roof);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const log = new THREE.Mesh(new THREE.ConeGeometry(4.2, 32, 7), pal.wood);
        log.position.set(sx * (w * 0.44), 16, sz * (d * 0.44));
        structure.add(log);
      }
    }
    banner = buildFlagPole(0, 44, 0, pal.getTeamCloth(1), pal.darkIron);
    structure.add(banner);
  } else if (b.defId === 'stone_wall') {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(w * 1.0, 8, d * 1.0), pal.darkStone);
    plinth.position.y = 4;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, 26, d * 0.92), pal.stone);
    wall.position.y = 20;
    structure.add(plinth, wall);
    for (const cx of [-1, 1]) {
      for (const cz of [-1, 1]) {
        const merlon = new THREE.Mesh(new THREE.BoxGeometry(12, 9, 12), pal.stone);
        merlon.position.set(cx * (w * 0.34), 37, cz * (d * 0.34));
        structure.add(merlon);
      }
    }
  } else if (b.defId === 'guard_tower' || b.defId === 'watch_tower') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(17, 21, 12, 10), pal.darkStone);
    base.position.y = 6;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(13.5, 16.5, 36, 10), isOrc ? pal.darkWood : pal.stone);
    shaft.position.y = 30;
    const hoarding = new THREE.Mesh(new THREE.BoxGeometry(36, 10, 36), isOrc ? pal.wood : pal.stone);
    hoarding.position.y = 51;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(25, 24, 8), roofMat);
    roof.position.y = 68;
    const torch = new THREE.Mesh(new THREE.SphereGeometry(4, 8, 8), pal.windowGlow);
    torch.position.set(0, 52, 19);
    structure.add(base, shaft, hoarding, roof, torch);
  } else if (b.defId === 'altar_kings' || b.defId === 'altar_storms') {
    const step1 = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.48, w * 0.52, 6, 8), pal.darkStone);
    step1.position.y = 3;
    const step2 = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.38, w * 0.42, 6, 8), pal.stone);
    step2.position.y = 9;
    structure.add(step1, step2);
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.8, 36, 10), pal.stone);
      pillar.position.set(Math.cos(ang) * 28, 27, Math.sin(ang) * 28);
      structure.add(pillar);
    }
    const flame = new THREE.Mesh(new THREE.OctahedronGeometry(11.5), isOrc ? pal.fireGlow : pal.gold);
    flame.position.y = 35;
    glowOrb = flame;
    structure.add(flame);
  } else if (b.defId === 'farm' || b.defId === 'burrow') {
    const stoneBase = new THREE.Mesh(new THREE.BoxGeometry(w * 0.78, 8, d * 0.78), pal.darkStone);
    stoneBase.position.y = 4;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w * 0.74, 14, d * 0.74), isOrc ? pal.darkWood : pal.stone);
    body.position.y = 15;
    const roof = isOrc
      ? new THREE.Mesh(new THREE.SphereGeometry(w * 0.42, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), pal.wood)
      : makeGabledRoof(w * 0.9, 18, d * 0.86, new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.82 }));
    roof.position.y = isOrc ? 18 : 22;
    const win = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 2), pal.windowGlow);
    win.position.set(0, 14, d * 0.38);
    structure.add(stoneBase, body, roof, win);
  } else if (b.defId === 'arcane_sanctum' || b.defId === 'spirit_lodge') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(28, 35, 28, 10), pal.stone);
    base.position.y = 14;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(25, 36, 10), pal.getTeamCloth(b.team, '#4c1d95'));
    spire.position.y = 46;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(14, 1.5, 8, 20), pal.gold);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 66;
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(9.5), pal.iceCrystal);
    crystal.position.y = 70;
    glowOrb = crystal;
    structure.add(base, spire, ring, crystal);
  } else {
    // Grand Castle / Town Hall / Warlord Citadel / Barracks / Blacksmith with real Gabled Roofs & Corner Towers!
    const isMajor = ['town_hall', 'keep', 'castle', 'great_hall', 'stronghold', 'fortress', 'warlord_citadel'].includes(b.defId);
    const isTier2Plus = ['keep', 'castle', 'stronghold', 'fortress', 'warlord_citadel'].includes(b.defId);
    const wallH = b.defId === 'warlord_citadel' ? 42 : isMajor ? 32 : 24;

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 7, d * 0.9), pal.darkStone);
    plinth.position.y = 3.5;
    const base = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, wallH, d * 0.82), isOrc ? pal.darkWood : pal.stone);
    base.position.y = 7 + wallH / 2;
    structure.add(plinth, base);

    // Sculpted Arched Oak Gate + Flanking Torches
    const gate = new THREE.Mesh(new THREE.BoxGeometry(19, 22, 6), pal.darkWood);
    gate.position.set(0, 14, d * 0.41);
    const arch = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 9.5, 6.5, 12, 1, false, 0, Math.PI), pal.gold);
    arch.rotation.x = Math.PI / 2;
    arch.rotation.z = Math.PI / 2;
    arch.position.set(0, 24, d * 0.41);
    structure.add(gate, arch);

    for (const sx of [-14, 14]) {
      const tFire = new THREE.Mesh(new THREE.SphereGeometry(2.6, 8, 8), pal.fireGlow);
      tFire.position.set(sx, 20, d * 0.44);
      structure.add(tFire);
    }

    // Overhanging Pitched Gabled Roof!
    const roof = makeGabledRoof(w * 0.94, isMajor ? 28 : 20, d * 0.9, roofMat);
    roof.position.y = 7 + wallH;
    structure.add(roof);

    // Glowing arched castle windows
    for (const sx of [-w * 0.25, w * 0.25]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(7.5, 10, 2), pal.windowGlow);
      win.position.set(sx, 7 + wallH * 0.62, d * 0.42);
      structure.add(win);
    }

    // Corner Circular Stone Turrets with Conical Slate Roofs!
    if (isMajor) {
      const turretOffsets = isTier2Plus ? [[-1, -1], [1, -1], [-1, 1], [1, 1]] : [[-1, -1], [1, -1]];
      for (const [sx, sz] of turretOffsets) {
        const tx = sx * (w * 0.42);
        const tz = sz * (d * 0.42);
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 11, wallH + 18, 12), isOrc ? pal.darkStone : pal.stone);
        tower.position.set(tx, (wallH + 18) / 2, tz);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(13.5, 18, 10), roofMat);
        cap.position.set(tx, wallH + 27, tz);
        structure.add(tower, cap);
      }
    }

    if (b.defId === 'blacksmith' || b.defId === 'war_mill') {
      const chimney = new THREE.Mesh(new THREE.BoxGeometry(11, 42, 11), pal.darkStone);
      chimney.position.set(w * 0.26, 21, -d * 0.22);
      const hearth = new THREE.Mesh(new THREE.SphereGeometry(6.5, 10, 10), pal.fireGlow);
      hearth.position.set(w * 0.24, 11, d * 0.36);
      glowOrb = hearth;
      structure.add(chimney, hearth);
    }

    banner = buildFlagPole(0, 7 + wallH + (isMajor ? 26 : 18), 0, clothMat, pal.gold);
    structure.add(banner);
  }

  const scaffold = new THREE.Group();
  const postGeo = new THREE.BoxGeometry(3, 32, 3);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const p = new THREE.Mesh(postGeo, pal.wood);
      p.position.set(sx * (w * 0.44), 16, sz * (d * 0.44));
      scaffold.add(p);
    }
  }
  scaffold.visible = !b.completed;
  root.add(scaffold);

  const fireGlow = new THREE.Mesh(new THREE.ConeGeometry(10, 24, 7), pal.fireGlow);
  fireGlow.position.set(-10, 28, 8);
  fireGlow.visible = false;
  root.add(fireGlow);

  enableShadows(structure);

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

function buildFlagPole(
  x: number,
  y: number,
  z: number,
  clothMat: THREE.Material,
  finialMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 26, 8), finialMat);
  pole.position.y = 13;
  const flag = new THREE.Mesh(new THREE.BoxGeometry(15, 9.5, 0.9), clothMat);
  flag.position.set(8, 20, 0);
  g.add(pole, flag);
  return g;
}

// ==========================================
// 3D FANTASY TREES & ENVIRONMENT PROPS
// ==========================================

export function createTreeMesh3D(variant: number): THREE.Group {
  const pal = getPalette();
  const g = new THREE.Group();

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 5.2, 20, 8), pal.darkWood);
  trunk.position.y = 10;
  g.add(trunk);

  if (variant === 0) {
    for (let i = 0; i < 4; i++) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(17 - i * 3.2, 16, 8),
        i >= 2 ? pal.foliagePineBright : pal.foliagePine
      );
      cone.position.y = 18 + i * 8.5;
      cone.rotation.y = i * 0.7;
      g.add(cone);
    }
  } else {
    const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(13.5, 1), pal.foliageOak);
    c1.position.set(0, 28, 0);
    const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(10, 1), pal.foliagePineBright);
    c2.position.set(-7.5, 23, 4.5);
    const c3 = new THREE.Mesh(new THREE.DodecahedronGeometry(9.5, 1), pal.foliagePine);
    c3.position.set(7.5, 24, -4);
    const c4 = new THREE.Mesh(new THREE.DodecahedronGeometry(8.5, 1), pal.foliageBush);
    c4.position.set(0, 34, 2);
    g.add(c1, c2, c3, c4);
  }

  enableShadows(g);
  return g;
}

export function createBoulderMesh3D(scale = 1): THREE.Group {
  const pal = getPalette();
  const g = new THREE.Group();
  const main = new THREE.Mesh(new THREE.DodecahedronGeometry(11 * scale, 1), pal.mossyRock);
  main.scale.set(1.2, 0.7, 1.0);
  main.position.y = 5.5 * scale;
  const sub = new THREE.Mesh(new THREE.DodecahedronGeometry(6.5 * scale, 0), pal.darkStone);
  sub.position.set(8 * scale, 3.2 * scale, 5 * scale);
  g.add(main, sub);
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
