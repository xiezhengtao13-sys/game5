import * as THREE from 'three';
import type { BuildingEntity, TeamId, UnitEntity } from '../types';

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
  selectionRing: THREE.Mesh;
  heroHalo?: THREE.Mesh;
  carryGold?: THREE.Mesh;
  carryWood?: THREE.Mesh;
  shieldBubble?: THREE.Mesh;
  bladestormRing?: THREE.Group;
  isFlying: boolean;
  isHero: boolean;
  baseScale: number;
}

export interface BuildingRig3D {
  root: THREE.Group;
  structure: THREE.Group;
  banner?: THREE.Object3D;
  glowOrb?: THREE.Object3D;
  selectionRing: THREE.Mesh;
  scaffold?: THREE.Group;
  fireGlow?: THREE.Mesh;
}

// ==========================================
// PROCEDURAL PAINTED TEXTURES & SHARED MATERIALS
// ==========================================

function makeNoiseTexture(
  baseHex: string,
  accentHex: string,
  mode: 'stone' | 'wood' | 'roof' | 'metal'
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 64, 64);

  if (mode === 'stone') {
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.lineWidth = 2;
    for (let row = 0; row < 4; row++) {
      const y = row * 16;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(64, y);
      ctx.stroke();
      const offset = (row % 2) * 16;
      for (let col = 0; col < 3; col++) {
        const x = (col * 32 + offset) % 64;
        ctx.fillStyle = (row + col) % 2 === 0 ? accentHex : baseHex;
        ctx.globalAlpha = 0.25;
        ctx.fillRect(x + 1, y + 1, 30, 14);
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 16);
        ctx.stroke();
      }
    }
  } else if (mode === 'wood') {
    ctx.fillStyle = accentHex;
    for (let y = 0; y < 64; y += 8) {
      ctx.globalAlpha = 0.22;
      ctx.fillRect(0, y, 64, 3);
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = '#1c1917';
      ctx.fillRect(0, y + 7, 64, 1);
      ctx.fillStyle = accentHex;
    }
    ctx.globalAlpha = 1;
  } else if (mode === 'roof') {
    ctx.strokeStyle = 'rgba(0,0,0,0.32)';
    ctx.lineWidth = 1.5;
    for (let y = 0; y < 64; y += 10) {
      ctx.fillStyle = accentHex;
      ctx.globalAlpha = y % 20 === 0 ? 0.18 : 0.06;
      ctx.fillRect(0, y, 64, 10);
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(64, y);
      ctx.stroke();
    }
  } else {
    const grad = ctx.createLinearGradient(0, 0, 64, 64);
    grad.addColorStop(0, accentHex);
    grad.addColorStop(0.5, baseHex);
    grad.addColorStop(1, accentHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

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
  foliageOak: THREE.MeshStandardMaterial;

  private teamMats = new Map<string, THREE.MeshStandardMaterial>();
  private roofMats = new Map<string, THREE.MeshStandardMaterial>();

  constructor() {
    this.stone = new THREE.MeshStandardMaterial({
      map: makeNoiseTexture('#9aa5b4', '#cbd5e1', 'stone'),
      roughness: 0.85,
      metalness: 0.08,
    });
    this.darkStone = new THREE.MeshStandardMaterial({
      map: makeNoiseTexture('#475569', '#64748b', 'stone'),
      roughness: 0.9,
      metalness: 0.1,
    });
    this.wood = new THREE.MeshStandardMaterial({
      map: makeNoiseTexture('#8b5a2b', '#a8703a', 'wood'),
      roughness: 0.85,
    });
    this.darkWood = new THREE.MeshStandardMaterial({
      map: makeNoiseTexture('#4a2f18', '#634022', 'wood'),
      roughness: 0.9,
    });
    this.steel = new THREE.MeshStandardMaterial({
      map: makeNoiseTexture('#cbd5e1', '#f8fafc', 'metal'),
      roughness: 0.3,
      metalness: 0.78,
    });
    this.gold = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      roughness: 0.25,
      metalness: 0.85,
      emissive: 0x451a03,
      emissiveIntensity: 0.22,
    });
    this.darkIron = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.4,
      metalness: 0.75,
    });
    this.skinHuman = new THREE.MeshStandardMaterial({ color: 0xf1c29b, roughness: 0.75 });
    this.skinOrc = new THREE.MeshStandardMaterial({ color: 0x5c8a2f, roughness: 0.75 });
    this.skinBandit = new THREE.MeshStandardMaterial({ color: 0xc28b67, roughness: 0.78 });
    this.windowGlow = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    });
    this.fireGlow = new THREE.MeshStandardMaterial({
      color: 0xfb923c,
      emissive: 0xea580c,
      emissiveIntensity: 1.4,
      roughness: 0.3,
    });
    this.iceCrystal = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.85,
      roughness: 0.15,
      metalness: 0.2,
      transparent: true,
      opacity: 0.88,
    });
    this.waterMat = new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x0891b2,
      emissiveIntensity: 0.55,
      roughness: 0.1,
      metalness: 0.15,
    });
    this.foliagePine = new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.85 });
    this.foliageOak = new THREE.MeshStandardMaterial({ color: 0x22793c, roughness: 0.82 });
  }

  getTeamCloth(team: TeamId, tint?: string): THREE.MeshStandardMaterial {
    const key = `${team}_${tint ?? ''}`;
    if (!this.teamMats.has(key)) {
      const col = tint
        ? new THREE.Color(tint)
        : team === 0
          ? new THREE.Color(0x2563eb)
          : team === 1
            ? new THREE.Color(0xdc2626)
            : team === 2
              ? new THREE.Color(0xd97706)
              : new THREE.Color(0x16a34a);
      this.teamMats.set(
        key,
        new THREE.MeshStandardMaterial({
          color: col,
          roughness: 0.58,
          metalness: 0.18,
        })
      );
    }
    return this.teamMats.get(key)!;
  }

  getRoofMat(team: TeamId, isOrc: boolean): THREE.MeshStandardMaterial {
    const key = `${team}_${isOrc}`;
    if (!this.roofMats.has(key)) {
      const base = isOrc ? '#7f1d1d' : team === 0 ? '#1d4ed8' : '#991b1b';
      const acc = isOrc ? '#b91c1c' : team === 0 ? '#3b82f6' : '#dc2626';
      this.roofMats.set(
        key,
        new THREE.MeshStandardMaterial({
          map: makeNoiseTexture(base, acc, 'roof'),
          roughness: 0.65,
          metalness: 0.15,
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
// 3D ARTICULATED UNIT & HERO BUILDER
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
  const isBeast = u.defId === 'spirit_wolf' || u.defId === 'water_elemental' || isFlying;

  const baseScale =
    u.defId === 'warlord_boss'
      ? 1.42
      : u.defId === 'granite_golem'
        ? 1.45
        : isHero
          ? 1.24
          : u.defId === 'bandit_chief' || u.defId === 'ogre_warrior'
            ? 1.22
            : u.defId === 'grunt'
              ? 1.08
              : isWorker
                ? 0.9
                : 1.0;

  // Ground selection ring
  const ringRadius = (isHero ? 20 : isMounted ? 19 : 15);
  const ringGeo = new THREE.RingGeometry(ringRadius - 2.4, ringRadius, 32);
  const ringMat = new THREE.MeshBasicMaterial({
    color: u.team === 0 ? 0x4ade80 : u.team === 1 ? 0xef4444 : 0xfbbf24,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
  });
  const selectionRing = new THREE.Mesh(ringGeo, ringMat);
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.8;
  selectionRing.visible = false;
  root.add(selectionRing);

  let heroHalo: THREE.Mesh | undefined;
  if (isHero) {
    const haloGeo = new THREE.RingGeometry(ringRadius + 2, ringRadius + 5.5, 36);
    const haloMat = new THREE.MeshBasicMaterial({
      color: u.team === 0 ? 0xfacc15 : 0xf97316,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65,
    });
    heroHalo = new THREE.Mesh(haloGeo, haloMat);
    heroHalo.rotation.x = -Math.PI / 2;
    heroHalo.position.y = 0.6;
    root.add(heroHalo);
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
        ? pal.getTeamCloth(u.team, '#3730a3')
        : u.defId === 'blademaster'
          ? pal.getTeamCloth(u.team, u.team === 0 ? '#b91c1c' : '#991b1b')
          : u.defId === 'warlord_boss'
            ? pal.getTeamCloth(u.team, '#7f1d1d')
            : pal.getTeamCloth(u.team);

  const skinMat =
    u.defId.startsWith('bandit')
      ? pal.skinBandit
      : u.faction === 'orc' || u.defId === 'grunt' || u.defId === 'peon' || u.defId === 'shaman' || u.defId === 'headhunter'
        ? pal.skinOrc
        : pal.skinHuman;

  if (u.defId === 'water_elemental') {
    // Sculpted glowing elemental vortex
    const lower = new THREE.Mesh(new THREE.ConeGeometry(10, 20, 10), pal.iceCrystal);
    lower.rotation.x = Math.PI;
    lower.position.y = 14;
    body.add(lower);

    const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(9.5, 1), pal.iceCrystal);
    torso.position.y = 26;
    body.add(torso);

    const crest = new THREE.Mesh(new THREE.ConeGeometry(5, 10, 6), pal.gold);
    crest.position.y = 37;
    body.add(crest);
    orb = crest;

    armL = new THREE.Mesh(new THREE.CapsuleGeometry(3, 10, 4, 8), pal.iceCrystal);
    armL.position.set(-12, 24, 2);
    armR = new THREE.Mesh(new THREE.CapsuleGeometry(3, 10, 4, 8), pal.iceCrystal);
    armR.position.set(12, 24, 2);
    body.add(armL, armR);
  } else if (u.defId === 'spirit_wolf') {
    const wolfMat = new THREE.MeshStandardMaterial({
      color: 0xa855f7,
      emissive: 0x6b21a8,
      emissiveIntensity: 0.75,
      transparent: true,
      opacity: 0.85,
    });
    const torso = new THREE.Mesh(new THREE.BoxGeometry(10, 8, 18), wolfMat);
    torso.position.y = 11;
    body.add(torso);
    const wHead = new THREE.Mesh(new THREE.BoxGeometry(7, 7, 9), wolfMat);
    wHead.position.set(0, 15, 11);
    body.add(wHead);
    head = wHead;
    legL = new THREE.Mesh(new THREE.BoxGeometry(2.5, 9, 2.5), wolfMat);
    legL.position.set(-3.5, 5, 6);
    legR = new THREE.Mesh(new THREE.BoxGeometry(2.5, 9, 2.5), wolfMat);
    legR.position.set(3.5, 5, -6);
    body.add(legL, legR);
  } else if (isFlying) {
    // Winged Gryphon / Wind Rider / Forest Drake
    const beastColor = u.defId === 'forest_drake' ? 0x15803d : u.defId === 'wind_rider' ? 0x92400e : 0xd6d3d1;
    const beastMat = new THREE.MeshStandardMaterial({ color: beastColor, roughness: 0.7 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(6.5, 13, 6, 10), beastMat);
    torso.rotation.x = Math.PI / 2;
    torso.position.y = 32;
    body.add(torso);

    const bHead = new THREE.Mesh(new THREE.ConeGeometry(5, 11, 7), u.defId === 'gryphon' ? pal.gold : beastMat);
    bHead.rotation.x = Math.PI / 2;
    bHead.position.set(0, 35, 13);
    body.add(bHead);
    head = bHead;

    const wingGeo = new THREE.BoxGeometry(20, 1.8, 10);
    wingL = new THREE.Group();
    wingL.position.set(-6, 35, 0);
    const wlMesh = new THREE.Mesh(wingGeo, beastMat);
    wlMesh.position.x = -10;
    wingL.add(wlMesh);

    wingR = new THREE.Group();
    wingR.position.set(6, 35, 0);
    const wrMesh = new THREE.Mesh(wingGeo, beastMat);
    wrMesh.position.x = 10;
    wingR.add(wrMesh);
    body.add(wingL, wingR);

    if (u.defId !== 'forest_drake') {
      // Mounted rider
      const rider = new THREE.Mesh(new THREE.BoxGeometry(8, 10, 7), clothMat);
      rider.position.set(0, 41, 0);
      const rHead = new THREE.Mesh(new THREE.SphereGeometry(4, 10, 10), pal.steel);
      rHead.position.set(0, 48, 0);
      body.add(rider, rHead);
    }
  } else if (u.defId === 'demolisher') {
    // Siege Catapult!
    const frame = new THREE.Mesh(new THREE.BoxGeometry(20, 7, 26), pal.wood);
    frame.position.y = 9;
    body.add(frame);
    const wheelGeo = new THREE.CylinderGeometry(6, 6, 3, 12);
    for (const sx of [-11, 11]) {
      for (const sz of [-8, 8]) {
        const w = new THREE.Mesh(wheelGeo, pal.darkWood);
        w.rotation.z = Math.PI / 2;
        w.position.set(sx, 6, sz);
        body.add(w);
      }
    }
    armR = new THREE.Group();
    armR.position.set(0, 13, 6);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 22), pal.darkWood);
    beam.position.set(0, 4, -8);
    beam.rotation.x = 0.45;
    const cup = new THREE.Mesh(new THREE.SphereGeometry(4.5, 8, 8), pal.fireGlow);
    cup.position.set(0, 9, -16);
    armR.add(beam, cup);
    body.add(armR);
  } else {
    // ==========================================
    // ARTICULATED HUMANOID / MOUNTED WARRIOR & HERO RIG
    // ==========================================
    let riderOffsetY = 0;

    if (isMounted) {
      riderOffsetY = 12;
      const mountMat = u.defId === 'raider' ? pal.darkStone : pal.wood;
      const mBody = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 22), mountMat);
      mBody.position.y = 13;
      body.add(mBody);
      // Barding blanket
      const bard = new THREE.Mesh(new THREE.BoxGeometry(11, 7, 13), clothMat);
      bard.position.y = 14;
      body.add(bard);
      const mNeck = new THREE.Mesh(new THREE.BoxGeometry(6, 10, 6), mountMat);
      mNeck.position.set(0, 19, 10);
      mNeck.rotation.x = 0.35;
      body.add(mNeck);
      const mHead = new THREE.Mesh(new THREE.BoxGeometry(5.5, 5.5, 9), mountMat);
      mHead.position.set(0, 23, 13);
      body.add(mHead);
      legL = new THREE.Mesh(new THREE.BoxGeometry(3, 11, 3), mountMat);
      legL.position.set(-4, 5.5, 7);
      legR = new THREE.Mesh(new THREE.BoxGeometry(3, 11, 3), mountMat);
      legR.position.set(4, 5.5, -7);
      body.add(legL, legR);
    } else {
      // Articulated Legs + Armored Boots
      const legGeo = new THREE.BoxGeometry(4.2, 10.5, 4.6);
      legL = new THREE.Mesh(legGeo, isWorker ? pal.darkWood : pal.darkIron);
      legL.position.set(-3.4, 5.2, 0);
      legR = new THREE.Mesh(legGeo, isWorker ? pal.darkWood : pal.darkIron);
      legR.position.set(3.4, 5.2, 0);
      body.add(legL, legR);
    }

    // Sculpted Torso / Breastplate
    const torsoW = isHero ? 12 : u.defId === 'grunt' || u.defId === 'ogre_warrior' ? 12.5 : 10;
    const torsoH = isHero ? 13 : 11.5;
    const torsoMat =
      u.defId === 'paladin' || u.defId === 'footman' || u.defId === 'knight' || u.defId === 'spirit_guardian'
        ? pal.steel
        : clothMat;
    const torso = new THREE.Mesh(new THREE.BoxGeometry(torsoW, torsoH, 7.2), torsoMat);
    torso.position.y = riderOffsetY + 15.5;
    body.add(torso);

    // Tabard / Belt Trim
    const tabard = new THREE.Mesh(new THREE.BoxGeometry(torsoW * 0.55, torsoH * 0.95, 7.8), clothMat);
    tabard.position.y = riderOffsetY + 15.2;
    body.add(tabard);

    const belt = new THREE.Mesh(new THREE.BoxGeometry(torsoW + 0.8, 2.2, 7.9), isHero ? pal.gold : pal.darkWood);
    belt.position.y = riderOffsetY + 10.5;
    body.add(belt);

    // Heroic Layered Shoulder Pauldrons (Iconic Warcraft III silhouette!)
    if (!isWorker) {
      const pauldronMat = isHero ? pal.gold : u.faction === 'orc' ? pal.darkIron : pal.steel;
      const pSize = isHero ? 4.8 : 3.5;
      const pL = new THREE.Mesh(new THREE.SphereGeometry(pSize, 10, 8), pauldronMat);
      pL.position.set(-torsoW * 0.62, riderOffsetY + 20.5, 0);
      pL.scale.set(1.15, 0.85, 1.1);
      const pR = pL.clone();
      pR.position.x = torsoW * 0.62;
      body.add(pL, pR);
    }

    // Flowing Hero / Knight Cape
    if (isHero || u.defId === 'knight' || u.defId === 'archmage' || u.defId === 'priest') {
      cape = new THREE.Mesh(new THREE.BoxGeometry(torsoW * 0.88, 14, 1.2), clothMat);
      cape.position.set(0, riderOffsetY + 13.5, -4.4);
      cape.rotation.x = 0.16;
      body.add(cape);
    }

    // Blademaster iconic twin clan war-banners on back!
    if (u.defId === 'blademaster') {
      for (const sx of [-4, 4]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 22, 6), pal.darkWood);
        pole.position.set(sx, riderOffsetY + 25, -4.5);
        pole.rotation.z = sx > 0 ? -0.18 : 0.18;
        const flag = new THREE.Mesh(new THREE.BoxGeometry(5, 9, 0.6), clothMat);
        flag.position.set(sx * 1.15, riderOffsetY + 31, -5.2);
        const crest = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 0.9), pal.gold);
        crest.position.set(sx * 1.15, riderOffsetY + 31, -5.2);
        body.add(pole, flag, crest);
      }
    }

    // Head + Distinctive Helmet / Crown / Wizard Hat / Worker Hat
    const headGroup = new THREE.Group();
    headGroup.position.y = riderOffsetY + 25.5;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(4.6, 12, 10), skinMat);
    headGroup.add(skull);

    if (u.defId === 'paladin') {
      const helm = new THREE.Mesh(new THREE.CylinderGeometry(4.8, 5.1, 5.2, 12), pal.gold);
      helm.position.y = 1.6;
      const plume = new THREE.Mesh(new THREE.BoxGeometry(2, 6, 8), pal.getTeamCloth(u.team, '#eff6ff'));
      plume.position.set(0, 5.5, -1.5);
      headGroup.add(helm, plume);
    } else if (u.defId === 'archmage' || u.defId === 'sorceress') {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.5, 1.2, 14), clothMat);
      brim.position.y = 3.2;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(5.2, 12, 12), clothMat);
      cone.position.y = 9.2;
      const band = new THREE.Mesh(new THREE.TorusGeometry(5.1, 0.7, 6, 16), pal.gold);
      band.rotation.x = Math.PI / 2;
      band.position.y = 3.9;
      headGroup.add(brim, cone, band);
    } else if (u.defId === 'warlord_boss' || u.defId === 'grunt' || u.defId === 'bandit_chief') {
      const helm = new THREE.Mesh(new THREE.SphereGeometry(5, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), pal.darkIron);
      helm.position.y = 0.8;
      headGroup.add(helm);
      for (const sx of [-1, 1]) {
        const horn = new THREE.Mesh(new THREE.ConeGeometry(1.4, 6.5, 6), pal.steel);
        horn.position.set(sx * 4.8, 3.8, 0.5);
        horn.rotation.z = -sx * 0.65;
        headGroup.add(horn);
      }
    } else if (u.defId === 'blademaster') {
      const headband = new THREE.Mesh(new THREE.CylinderGeometry(4.9, 4.9, 1.8, 12), pal.gold);
      headband.position.y = 2.2;
      const topknot = new THREE.Mesh(new THREE.ConeGeometry(2.5, 8, 8), pal.darkIron);
      topknot.position.set(0, 6, -2.5);
      topknot.rotation.x = -0.5;
      headGroup.add(headband, topknot);
    } else if (isWorker) {
      const hat = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 6.6, 3.2, 10), pal.wood);
      hat.position.y = 3.5;
      headGroup.add(hat);
    } else if (u.defId === 'footman' || u.defId === 'knight' || u.defId === 'spirit_guardian') {
      const helm = new THREE.Mesh(new THREE.SphereGeometry(5.0, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), pal.steel);
      helm.position.y = 0.8;
      const crest = new THREE.Mesh(new THREE.BoxGeometry(1.5, 3.8, 6), clothMat);
      crest.position.set(0, 5.2, -0.5);
      headGroup.add(helm, crest);
    } else {
      // Hood / Cap for archers & casters
      const hood = new THREE.Mesh(new THREE.ConeGeometry(5.5, 6.5, 10), clothMat);
      hood.position.y = 4.2;
      headGroup.add(hood);
    }
    body.add(headGroup);
    head = headGroup;

    // Articulated Arms + Iconic 3D Weapons & Shields!
    armL = new THREE.Group();
    armL.position.set(-(torsoW * 0.5 + 2.2), riderOffsetY + 18.5, 0);
    const armLMesh = new THREE.Mesh(new THREE.BoxGeometry(3.4, 10, 3.4), torsoMat);
    armLMesh.position.y = -4;
    armL.add(armLMesh);

    armR = new THREE.Group();
    armR.position.set(torsoW * 0.5 + 2.2, riderOffsetY + 18.5, 0);
    const armRMesh = new THREE.Mesh(new THREE.BoxGeometry(3.4, 10, 3.4), torsoMat);
    armRMesh.position.y = -4;
    armR.add(armRMesh);

    // Off-hand Shield or Spellbook
    if (u.defId === 'paladin' || u.defId === 'footman' || u.defId === 'knight' || u.defId === 'spirit_guardian') {
      const shield = new THREE.Mesh(new THREE.BoxGeometry(2, 11, 8.5), isHero ? pal.gold : pal.steel);
      shield.position.set(-1.5, -4, 3.5);
      const emblem = new THREE.Mesh(new THREE.BoxGeometry(2.3, 6, 4.5), clothMat);
      emblem.position.set(-1.6, -4, 3.5);
      armL.add(shield, emblem);
    } else if (u.defId === 'archmage' || u.defId === 'priest') {
      const book = new THREE.Mesh(new THREE.BoxGeometry(4, 5.5, 2), pal.gold);
      book.position.set(-2, -3, 4);
      armL.add(book);
    }

    // Main-hand Weapon
    if (u.defId === 'paladin') {
      // Giant Golden Warhammer!
      const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 20, 8), pal.darkWood);
      haft.position.set(0, -3, 7);
      haft.rotation.x = Math.PI / 2.6;
      const headHammer = new THREE.Mesh(new THREE.BoxGeometry(6.5, 6.5, 10), pal.gold);
      headHammer.position.set(0, 3, 14);
      armR.add(haft, headHammer);
    } else if (u.defId === 'blademaster') {
      // Sweeping Crimson-Gold Katana!
      const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 6, 6), pal.gold);
      hilt.position.set(0, -5, 4);
      hilt.rotation.x = Math.PI / 2.2;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.8, 22), pal.steel);
      blade.position.set(0, -2, 15);
      blade.rotation.x = -0.18;
      armR.add(hilt, blade);
    } else if (u.defId === 'archmage' || u.defId === 'farseer' || u.defId === 'priest' || u.defId === 'sorceress' || u.defId === 'shaman' || u.defId === 'witch_doctor') {
      // Glowing Arcane / Holy / Lightning Staff!
      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 26, 8), pal.gold);
      staff.position.set(0, 2, 5);
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(3.5),
        u.defId === 'priest' ? pal.windowGlow : pal.iceCrystal
      );
      crystal.position.set(0, 16, 5);
      armR.add(staff, crystal);
      orb = crystal;
    } else if (u.defId === 'rifleman') {
      // Long Iron Musket Rifle
      const stock = new THREE.Mesh(new THREE.BoxGeometry(2, 2.5, 10), pal.darkWood);
      stock.position.set(0, -4, 6);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 14, 8), pal.darkIron);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, -3.5, 14);
      armR.add(stock, barrel);
    } else if (u.defId === 'bandit_archer' || u.defId === 'headhunter' || u.defId === 'gnoll_poacher') {
      // Curved Bow / Spear
      const bow = new THREE.Mesh(new THREE.TorusGeometry(6.5, 0.85, 6, 14, Math.PI), pal.wood);
      bow.position.set(0, -3, 7);
      bow.rotation.y = Math.PI / 2;
      armR.add(bow);
    } else if (u.defId === 'warlord_boss' || u.defId === 'grunt' || u.defId === 'bandit_raider' || u.defId === 'bandit_chief') {
      // Heavy Bearded Battleaxe!
      const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 20, 8), pal.darkWood);
      haft.position.set(0, -2, 7);
      haft.rotation.x = Math.PI / 2.6;
      const axeBlade = new THREE.Mesh(new THREE.BoxGeometry(1.6, 8, 9), u.defId === 'warlord_boss' ? pal.fireGlow : pal.steel);
      axeBlade.position.set(0, 3, 14);
      armR.add(haft, axeBlade);
    } else if (isWorker) {
      // Pickaxe (non-combatant tool!)
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 15, 6), pal.wood);
      handle.position.set(0, -2, 5);
      handle.rotation.x = Math.PI / 3;
      const pick = new THREE.Mesh(new THREE.BoxGeometry(9, 1.6, 1.6), pal.darkIron);
      pick.position.set(0, 2, 9);
      armR.add(handle, pick);

      // Visible Gold Sack & Lumber Log toggled during harvesting!
      carryGold = new THREE.Mesh(new THREE.DodecahedronGeometry(4.2), pal.gold);
      carryGold.position.set(0, 12, 8);
      carryGold.visible = false;
      carryWood = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 13, 8), pal.wood);
      carryWood.rotation.z = Math.PI / 2;
      carryWood.position.set(0, 14, 7);
      carryWood.visible = false;
      body.add(carryGold, carryWood);
    } else {
      // Steel Broadsword / Lance
      const blade = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.2, isMounted ? 24 : 15), pal.steel);
      blade.position.set(0, -3.5, isMounted ? 14 : 10);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(5, 1.4, 1.4), pal.gold);
      guard.position.set(0, -3.5, 4);
      armR.add(blade, guard);
    }

    body.add(armL, armR);
  }

  // Divine Shield Bubble & Bladestorm Spinning Vortex
  let shieldBubble: THREE.Mesh | undefined;
  let bladestormRing: THREE.Group | undefined;
  if (isHero) {
    shieldBubble = new THREE.Mesh(
      new THREE.SphereGeometry(20, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.28, wireframe: false })
    );
    shieldBubble.position.y = 18;
    shieldBubble.visible = false;
    root.add(shieldBubble);

    bladestormRing = new THREE.Group();
    const bGeo = new THREE.TorusGeometry(28, 2.4, 6, 24, Math.PI * 1.4);
    const bMat = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.85 });
    const b1 = new THREE.Mesh(bGeo, bMat);
    b1.rotation.x = Math.PI / 2;
    const b2 = new THREE.Mesh(bGeo, new THREE.MeshBasicMaterial({ color: 0xfef08a }));
    b2.rotation.x = Math.PI / 2;
    b2.rotation.z = Math.PI;
    b2.scale.setScalar(0.75);
    bladestormRing.add(b1, b2);
    bladestormRing.position.y = 14;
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
    selectionRing,
    heroHalo,
    carryGold,
    carryWood,
    shieldBubble,
    bladestormRing,
    isFlying,
    isHero,
    baseScale,
  };
}

// ==========================================
// 3D MEDIEVAL FANTASY BUILDINGS & LANDMARKS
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
    new THREE.RingGeometry(ringRad - 3.5, ringRad, 40),
    new THREE.MeshBasicMaterial({
      color: b.team === 0 ? 0x4ade80 : b.team === 1 ? 0xef4444 : 0xfbbf24,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
    })
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 1.0;
  selectionRing.visible = false;
  root.add(selectionRing);

  let banner: THREE.Object3D | undefined;
  let glowOrb: THREE.Object3D | undefined;

  if (b.defId === 'gold_mine') {
    // Rocky cavern mound with glowing gold crystal veins!
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(w * 0.44, 1), pal.darkStone);
    rock.scale.set(1.1, 0.72, 1.0);
    rock.position.y = 22;
    structure.add(rock);

    // Timber mine arch
    const frameL = new THREE.Mesh(new THREE.BoxGeometry(5, 22, 6), pal.darkWood);
    frameL.position.set(-14, 11, w * 0.34);
    const frameR = frameL.clone();
    frameR.position.x = 14;
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(36, 5, 8), pal.wood);
    lintel.position.set(0, 23, w * 0.34);
    const cave = new THREE.Mesh(new THREE.BoxGeometry(24, 20, 8), new THREE.MeshBasicMaterial({ color: 0x090b10 }));
    cave.position.set(0, 10, w * 0.3);
    structure.add(frameL, frameR, lintel, cave);

    // Shimmering gold crystal clusters
    const offsets = [[-24, 16, 14], [26, 18, 12], [-18, 34, -8], [16, 36, -10], [0, 44, 2]];
    for (const [ox, oy, oz] of offsets) {
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(7), pal.gold);
      crystal.position.set(ox, oy, oz);
      crystal.rotation.set(ox * 0.1, oz * 0.1, 0.3);
      structure.add(crystal);
    }
  } else if (b.defId === 'healing_fountain') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.44, w * 0.48, 8, 16), pal.stone);
    base.position.y = 4;
    const pool = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.36, w * 0.36, 9, 16), pal.waterMat);
    pool.position.y = 5.5;
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(5, 9, 28, 10), pal.stone);
    spire.position.y = 18;
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(9), pal.iceCrystal);
    crystal.position.y = 40;
    glowOrb = crystal;
    structure.add(base, pool, spire, crystal);
  } else if (b.defId === 'goblin_shop') {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 4, d * 0.88), pal.wood);
    pad.position.y = 2;
    const tent = new THREE.Mesh(new THREE.ConeGeometry(w * 0.46, 38, 6), pal.getTeamCloth(3, '#7c3aed'));
    tent.position.y = 25;
    const trim = new THREE.Mesh(new THREE.TorusGeometry(w * 0.38, 2.5, 6, 12), pal.gold);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 12;
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(5, 8, 8), pal.windowGlow);
    lantern.position.set(0, 46, 0);
    glowOrb = lantern;
    structure.add(pad, tent, trim, lantern);
  } else if (b.defId === 'exile_camp') {
    // Rebellion Command Pavilion Tent + Supply Crates + Crackling 3D Campfire!
    const tentBase = new THREE.Mesh(new THREE.CylinderGeometry(28, 32, 22, 8), pal.getTeamCloth(0, '#1e3a8a'));
    tentBase.position.set(-8, 11, -6);
    const tentRoof = new THREE.Mesh(new THREE.ConeGeometry(34, 24, 8), roofMat);
    tentRoof.position.set(-8, 34, -6);
    const finial = new THREE.Mesh(new THREE.SphereGeometry(4, 8, 8), pal.gold);
    finial.position.set(-8, 47, -6);
    structure.add(tentBase, tentRoof, finial);

    // Crates & Campfire
    const crate1 = new THREE.Mesh(new THREE.BoxGeometry(12, 10, 12), pal.wood);
    crate1.position.set(24, 5, -12);
    const fireBase = new THREE.Mesh(new THREE.CylinderGeometry(8, 10, 3, 8), pal.darkStone);
    fireBase.position.set(22, 2, 18);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(6, 15, 7), pal.fireGlow);
    flame.position.set(22, 10, 18);
    glowOrb = flame;
    structure.add(crate1, fireBase, flame);

    banner = buildFlagPole(24, 0, -24, clothMat, pal.gold);
    structure.add(banner);
  } else if (b.defId === 'bandit_outpost') {
    // Spiked Wooden Bandit Palisade Fort
    const base = new THREE.Mesh(new THREE.BoxGeometry(w * 0.8, 22, d * 0.8), pal.darkWood);
    base.position.y = 11;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.5, 22, 4), pal.getRoofMat(1, true));
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 33;
    structure.add(base, roof);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(4, 28, 6), pal.wood);
        spike.position.set(sx * (w * 0.42), 14, sz * (d * 0.42));
        structure.add(spike);
      }
    }
    banner = buildFlagPole(0, 42, 0, pal.getTeamCloth(1), pal.darkIron);
    structure.add(banner);
  } else if (b.defId === 'stone_wall') {
    // Crenelated Dawnspire City Stone Wall!
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, 30, d * 0.96), pal.stone);
    wall.position.y = 15;
    structure.add(wall);
    for (let cx = -1; cx <= 1; cx += 2) {
      for (let cz = -1; cz <= 1; cz += 2) {
        const merlon = new THREE.Mesh(new THREE.BoxGeometry(12, 9, 12), pal.darkStone);
        merlon.position.set(cx * (w * 0.34), 34, cz * (d * 0.34));
        structure.add(merlon);
      }
    }
  } else if (b.defId === 'guard_tower' || b.defId === 'watch_tower') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(14, 18, 44, 8), isOrc ? pal.darkWood : pal.stone);
    shaft.position.y = 22;
    const platform = new THREE.Mesh(new THREE.BoxGeometry(36, 8, 36), isOrc ? pal.wood : pal.darkStone);
    platform.position.y = 46;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(24, 22, 6), roofMat);
    roof.position.y = 61;
    const torch = new THREE.Mesh(new THREE.SphereGeometry(4, 8, 8), pal.windowGlow);
    torch.position.set(0, 48, 18);
    structure.add(shaft, platform, roof, torch);
  } else if (b.defId === 'altar_kings' || b.defId === 'altar_storms') {
    const dais = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.44, w * 0.48, 10, 8), isOrc ? pal.darkStone : pal.stone);
    dais.position.y = 5;
    structure.add(dais);
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(4, 5, 34, 8), pal.stone);
      pillar.position.set(Math.cos(ang) * 28, 22, Math.sin(ang) * 28);
      structure.add(pillar);
    }
    const flame = new THREE.Mesh(new THREE.OctahedronGeometry(11), isOrc ? pal.fireGlow : pal.gold);
    flame.position.y = 32;
    glowOrb = flame;
    structure.add(flame);
  } else if (b.defId === 'farm' || b.defId === 'burrow') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, 18, d * 0.72), isOrc ? pal.darkWood : pal.stone);
    body.position.y = 9;
    const roof = isOrc
      ? new THREE.Mesh(new THREE.SphereGeometry(w * 0.4, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), pal.wood)
      : new THREE.Mesh(new THREE.ConeGeometry(w * 0.54, 20, 4), new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.85 }));
    if (!isOrc) roof.rotation.y = Math.PI / 4;
    roof.position.y = isOrc ? 14 : 28;
    const win = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 2), pal.windowGlow);
    win.position.set(0, 10, d * 0.37);
    structure.add(body, roof, win);
  } else if (b.defId === 'arcane_sanctum' || b.defId === 'spirit_lodge') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(28, 34, 26, 8), pal.stone);
    base.position.y = 13;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(24, 34, 8), pal.getTeamCloth(b.team, '#4c1d95'));
    spire.position.y = 43;
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(9), pal.iceCrystal);
    crystal.position.y = 68;
    glowOrb = crystal;
    structure.add(base, spire, crystal);
  } else {
    // Grand Castle / Town Hall / Warlord Citadel / Barracks / Blacksmith!
    const isMajor =
      b.defId === 'town_hall' ||
      b.defId === 'keep' ||
      b.defId === 'castle' ||
      b.defId === 'great_hall' ||
      b.defId === 'stronghold' ||
      b.defId === 'fortress' ||
      b.defId === 'warlord_citadel';
    const isTier2Plus =
      b.defId === 'keep' || b.defId === 'castle' || b.defId === 'stronghold' || b.defId === 'fortress' || b.defId === 'warlord_citadel';
    const wallH = b.defId === 'warlord_citadel' ? 42 : isMajor ? 32 : 24;

    const base = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, wallH, d * 0.82), isOrc ? pal.darkWood : pal.stone);
    base.position.y = wallH / 2;
    structure.add(base);

    // Arched Gatehouse Door
    const gate = new THREE.Mesh(new THREE.BoxGeometry(18, 20, 6), pal.darkWood);
    gate.position.set(0, 10, d * 0.41);
    const gateTrim = new THREE.Mesh(new THREE.BoxGeometry(22, 4, 7), pal.gold);
    gateTrim.position.set(0, 21, d * 0.41);
    structure.add(gate, gateTrim);

    // Pitched Roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.62, isMajor ? 30 : 20, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = wallH + (isMajor ? 15 : 10);
    structure.add(roof);

    // Glowing castle windows
    for (const sx of [-w * 0.24, w * 0.24]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(7, 9, 2), pal.windowGlow);
      win.position.set(sx, wallH * 0.62, d * 0.42);
      structure.add(win);
    }

    // Corner Stone Turrets for Keeps, Castles & Warlord Citadel!
    if (isMajor) {
      const turretOffsets = isTier2Plus
        ? [[-1, -1], [1, -1], [-1, 1], [1, 1]]
        : [[-1, -1], [1, -1]];
      for (const [sx, sz] of turretOffsets) {
        const tx = sx * (w * 0.41);
        const tz = sz * (d * 0.41);
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(9, 10, wallH + 14, 8), isOrc ? pal.darkStone : pal.stone);
        tower.position.set(tx, (wallH + 14) / 2, tz);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(12, 16, 8), roofMat);
        cap.position.set(tx, wallH + 22, tz);
        structure.add(tower, cap);
      }
    }

    // Blacksmith glowing forge hearth
    if (b.defId === 'blacksmith' || b.defId === 'war_mill') {
      const chimney = new THREE.Mesh(new THREE.BoxGeometry(10, 38, 10), pal.darkStone);
      chimney.position.set(w * 0.25, 19, -d * 0.2);
      const hearth = new THREE.Mesh(new THREE.SphereGeometry(6, 8, 8), pal.fireGlow);
      hearth.position.set(w * 0.24, 8, d * 0.36);
      glowOrb = hearth;
      structure.add(chimney, hearth);
    }

    banner = buildFlagPole(0, wallH + (isMajor ? 28 : 18), 0, clothMat, pal.gold);
    structure.add(banner);
  }

  // Construction wooden scaffolding
  const scaffold = new THREE.Group();
  const postGeo = new THREE.BoxGeometry(3, 30, 3);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const p = new THREE.Mesh(postGeo, pal.wood);
      p.position.set(sx * (w * 0.44), 15, sz * (d * 0.44));
      scaffold.add(p);
    }
  }
  scaffold.visible = !b.completed;
  root.add(scaffold);

  // Damage fire visual
  const fireGlow = new THREE.Mesh(new THREE.ConeGeometry(10, 22, 7), pal.fireGlow);
  fireGlow.position.set(-10, 26, 8);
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
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 24, 6), finialMat);
  pole.position.y = 12;
  const flag = new THREE.Mesh(new THREE.BoxGeometry(14, 9, 1), clothMat);
  flag.position.set(7.5, 18, 0);
  g.add(pole, flag);
  return g;
}

// ==========================================
// 3D STYLIZED FANTASY TREES
// ==========================================

export function createTreeMesh3D(variant: number): THREE.Group {
  const pal = getPalette();
  const g = new THREE.Group();

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.8, 18, 7), pal.darkWood);
  trunk.position.y = 9;
  g.add(trunk);

  if (variant === 0) {
    // Layered fantasy alpine pine
    for (let i = 0; i < 3; i++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(16 - i * 3.5, 18, 7), pal.foliagePine);
      cone.position.y = 20 + i * 10;
      g.add(cone);
    }
  } else {
    // Lush multi-crown fantasy oak
    const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(13, 1), pal.foliageOak);
    c1.position.set(0, 26, 0);
    const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(9.5, 1), pal.foliagePine);
    c2.position.set(-7, 22, 4);
    const c3 = new THREE.Mesh(new THREE.DodecahedronGeometry(9, 1), pal.foliageOak);
    c3.position.set(7, 23, -4);
    g.add(c1, c2, c3);
  }

  enableShadows(g);
  return g;
}
