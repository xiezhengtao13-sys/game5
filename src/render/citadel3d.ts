import * as THREE from 'three';
import { CITADEL_BUILDINGS, CITADEL_BUILDING_LIST } from '../data/citadel';
import { BUILDINGS } from '../data/factions';
import type { CitadelBuildingId, CitadelSaveState } from '../types';
import { createBuildingRig3D, createUnitRig3D, type BuildingRig3D, type UnitRig3D } from './models3d';
import { snowCover } from './buildings3d';
import { createTreeGroup } from './trees3d';
import { makeDummyBuilding, makeDummyUnit } from './turntable3d';
import { currentUiScale } from '../ui/uiScale';

/**
 * The hub's 领地 sand-table as a small 3D diorama: the same building models as in battle
 * (the keep grows from town hall to castle), stone plaza, moat, forest and mountains,
 * a patrol of guards, and clickable plots. One renderer is kept for the hub's lifetime and
 * its element is re-attached whenever the tab re-renders.
 */

/** Plaza ellipse radii (world units) and where each plot sits inside it. */
const RX = 450;
const RZ = 330;
const BUILDING_SCALE = 1.45;
const LAYOUT: Record<CitadelBuildingId, [number, number]> = {
  keep: [0, 0],
  shrine: [0, -258],
  hero_hall: [-262, -120],
  forge: [262, -120],
  academy: [-312, 92],
  market: [312, 92],
  war_camp: [-140, 212],
  watchtower: [140, 212],
};

/** In-battle model shown for each citadel building (holy-realm, so always the human kit). */
function modelFor(id: CitadelBuildingId, level: number): string {
  switch (id) {
    case 'keep':
      return level >= 4 ? 'castle' : level >= 2 ? 'keep' : 'town_hall';
    case 'hero_hall':
      return 'altar_kings';
    case 'forge':
      return 'blacksmith';
    case 'academy':
      return 'arcane_sanctum';
    case 'market':
      return 'goblin_shop';
    case 'war_camp':
      return 'h_barracks';
    case 'watchtower':
      return 'guard_tower';
    case 'shrine':
      return 'healing_fountain';
  }
}

function plotPos(id: CitadelBuildingId): THREE.Vector3 {
  const [x, z] = LAYOUT[id];
  return new THREE.Vector3(x, 0, z);
}

/** Irregular cobblestones for the plaza floor. */
function makeCobbleTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#77736a';
  ctx.fillRect(0, 0, size, size);
  let seed = 77;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const cell = 21;
  for (let gy = -1; gy <= size / cell; gy++) {
    for (let gx = -1; gx <= size / cell; gx++) {
      const cx = gx * cell + (gy % 2 ? cell / 2 : 0) + (rnd() - 0.5) * 5;
      const cy = gy * cell + (rnd() - 0.5) * 5;
      const r = cell * (0.4 + rnd() * 0.08);
      const shade = 128 + Math.floor(rnd() * 26);
      const warm = Math.floor(rnd() * 12);
      for (const [ox, oy] of [[0, 0], [size, 0], [0, size], [size, size], [-size, 0], [0, -size]]) {
        ctx.beginPath();
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          const rr = r * (0.82 + rnd() * 0.3);
          ctx.lineTo(cx + ox + Math.cos(a) * rr, cy + oy + Math.sin(a) * rr * 0.85);
        }
        ctx.closePath();
        ctx.fillStyle = `rgb(${shade + warm},${shade + warm * 0.6},${shade - 6})`;
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

interface Plot {
  id: CitadelBuildingId;
  pos: THREE.Vector3;
  hit: THREE.Mesh;
  foundation: THREE.Group;
  rig: BuildingRig3D | null;
  modelKey: string;
  rise: number;
  /** Height of the label anchor above the ground. */
  top: number;
}

export class Citadel3DView {
  readonly el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private overlay: HTMLCanvasElement;
  private webgl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(36, 16 / 10, 20, 6000);
  private plots: Plot[] = [];
  private selRing: THREE.Mesh;
  private hoverRing: THREE.Mesh;
  private guards: { rig: UnitRig3D; phase: number }[] = [];
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private hovered: CitadelBuildingId | null = null;
  /** The first sync places everything as-is; later model changes are builds/upgrades and get a rise + dust. */
  private synced = false;
  private dust: { sprite: THREE.Sprite; vel: THREE.Vector3; life: number }[] = [];
  private dustTex: THREE.CanvasTexture | null = null;
  private w = 0;
  private h = 0;
  private dpr = 0;

  constructor(private readonly onPick: (id: CitadelBuildingId) => void) {
    snowCover.value = 0;
    this.el = document.createElement('div');
    this.el.className = 'citadel-3d';
    this.canvas = document.createElement('canvas');
    this.overlay = document.createElement('canvas');
    this.overlay.className = 'citadel-3d-labels';
    this.el.append(this.canvas, this.overlay);

    this.webgl = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.webgl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.webgl.shadowMap.enabled = true;
    this.webgl.shadowMap.type = THREE.PCFShadowMap;
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping;
    this.webgl.toneMappingExposure = 1.1;

    this.buildScene();

    const ringMat = (color: number, opacity: number) =>
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
    this.selRing = new THREE.Mesh(new THREE.RingGeometry(70, 78, 48), ringMat(0xfacc15, 0.95));
    this.selRing.rotation.x = -Math.PI / 2;
    this.selRing.position.y = 2.5;
    this.hoverRing = new THREE.Mesh(new THREE.RingGeometry(70, 75, 48), ringMat(0xffffff, 0.55));
    this.hoverRing.rotation.x = -Math.PI / 2;
    this.hoverRing.position.y = 2.4;
    this.scene.add(this.selRing, this.hoverRing);

    this.canvas.addEventListener('pointermove', (e) => {
      this.hovered = this.pick(e);
      this.canvas.style.cursor = this.hovered ? 'pointer' : 'default';
    });
    this.canvas.addEventListener('pointerleave', () => {
      this.hovered = null;
    });
    this.canvas.addEventListener('click', (e) => {
      const id = this.pick(e);
      if (id) this.onPick(id);
    });
  }

  get hoveredId(): CitadelBuildingId | null {
    return this.hovered;
  }

  private buildScene(): void {
    const scene = this.scene;
    scene.background = new THREE.Color(0x9fb8cc);
    scene.fog = new THREE.Fog(0x9fb8cc, 1500, 3200);

    scene.add(new THREE.HemisphereLight(0xdbe9f7, 0x4a4a2e, 0.95));
    const sun = new THREE.DirectionalLight(0xffe8c2, 1.9);
    sun.position.set(520, 820, 380);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -700;
    sc.right = 700;
    sc.top = 600;
    sc.bottom = -600;
    sc.near = 100;
    sc.far = 2400;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.6;
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x8fb8ff, 0.4);
    rim.position.set(-500, 300, -500);
    scene.add(rim);

    // Ground, cobbled plaza, curtain wall with towers, moat with a causeway at the gate
    const mat = (color: number, rough = 0.95) => new THREE.MeshStandardMaterial({ color, roughness: rough });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(2600, 64), mat(0x4f7d39));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    const plaza = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 8, 72),
      new THREE.MeshStandardMaterial({ map: makeCobbleTexture(), roughness: 0.92 })
    );
    plaza.scale.set(RX, 1, RZ);
    plaza.position.y = 0;
    plaza.receiveShadow = true;
    scene.add(plaza);
    // Grass lawn around the keep
    const lawn = new THREE.Mesh(new THREE.CircleGeometry(1, 48), mat(0x5d8c3f));
    lawn.rotation.x = -Math.PI / 2;
    lawn.scale.set(150, 125, 1);
    lawn.position.set(0, 4.3, -40);
    lawn.receiveShadow = true;
    scene.add(lawn);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.9, flatShading: true });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x2f4f8f, roughness: 0.7, flatShading: true });
    const WR = 1.04;
    const gateHalf = 0.16; // radians kept open at the front for the gate
    const segs = 56;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const mid = (a0 + a1) / 2;
      if (Math.abs(mid - Math.PI / 2) < gateHalf) continue;
      const p0 = new THREE.Vector3(Math.cos(a0) * RX * WR, 0, Math.sin(a0) * RZ * WR);
      const p1 = new THREE.Vector3(Math.cos(a1) * RX * WR, 0, Math.sin(a1) * RZ * WR);
      const len = p0.distanceTo(p1) + 2;
      const seg = new THREE.Mesh(new THREE.BoxGeometry(len, 28, 12), wallMat);
      seg.position.set((p0.x + p1.x) / 2, 14, (p0.z + p1.z) / 2);
      seg.rotation.y = -Math.atan2(p1.z - p0.z, p1.x - p0.x);
      seg.castShadow = true;
      seg.receiveShadow = true;
      scene.add(seg);
      // crenellations
      if (i % 2 === 0) {
        const merlon = new THREE.Mesh(new THREE.BoxGeometry(7, 8, 13), wallMat);
        merlon.position.set(seg.position.x, 31, seg.position.z);
        merlon.rotation.y = seg.rotation.y;
        merlon.castShadow = true;
        scene.add(merlon);
      }
    }
    const tower = (a: number, r = 17, hgt = 58) => {
      const x = Math.cos(a) * RX * WR;
      const z = Math.sin(a) * RZ * WR;
      const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.12, hgt, 10), wallMat);
      t.position.set(x, hgt / 2, z);
      t.castShadow = true;
      t.receiveShadow = true;
      scene.add(t);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(r * 1.3, r * 1.9, 10), roofMat);
      roof.position.set(x, hgt + r * 0.95, z);
      roof.castShadow = true;
      scene.add(roof);
    };
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      if (Math.abs(a - Math.PI / 2) < 0.5) continue;
      tower(a);
    }
    tower(Math.PI / 2 - gateHalf - 0.02, 21, 70);
    tower(Math.PI / 2 + gateHalf + 0.02, 21, 70);
    // Gatehouse lintel over the opening
    const gz = RZ * WR;
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(Math.sin(gateHalf) * RX * 2.1, 16, 16), wallMat);
    lintel.position.set(0, 44, gz);
    lintel.castShadow = true;
    scene.add(lintel);
    const gateBanner = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 34),
      new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.8, side: THREE.DoubleSide })
    );
    gateBanner.position.set(0, 26, gz + 8.5);
    scene.add(gateBanner);
    const crest = new THREE.Mesh(new THREE.CircleGeometry(6, 16), mat(0xfacc15, 0.4));
    crest.position.set(0, 28, gz + 8.8);
    scene.add(crest);

    const water = new THREE.MeshStandardMaterial({ color: 0x2f7fb8, roughness: 0.2, metalness: 0.15 });
    const moat = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.24, 96, 1, -Math.PI / 2 + 0.24, Math.PI * 2 - 0.48),
      water
    );
    moat.rotation.x = -Math.PI / 2;
    moat.scale.set(RX, RZ, 1);
    moat.position.y = 1.5;
    moat.receiveShadow = true;
    scene.add(moat);
    // Causeway from the gate out of the frame
    const causeway = new THREE.Mesh(new THREE.BoxGeometry(46, 3, 360), mat(0xa89c84));
    causeway.position.set(0, 2.5, gz + 175);
    causeway.receiveShadow = true;
    scene.add(causeway);

    // Roads from the keep to every plot
    const keep = plotPos('keep');
    const roadMat = mat(0xc2b49a);
    const toGate = new THREE.Mesh(new THREE.BoxGeometry(30, 1.5, gz - keep.z), roadMat);
    toGate.position.set(0, 4.6, (gz + keep.z) / 2);
    toGate.receiveShadow = true;
    scene.add(toGate);
    for (const id of CITADEL_BUILDING_LIST) {
      if (id === 'keep') continue;
      const p = plotPos(id);
      const len = p.distanceTo(keep);
      const road = new THREE.Mesh(new THREE.BoxGeometry(20, 1.4, len), roadMat);
      road.position.set((p.x + keep.x) / 2, 4.5, (p.z + keep.z) / 2);
      road.rotation.y = Math.atan2(p.x - keep.x, p.z - keep.z);
      road.receiveShadow = true;
      scene.add(road);
    }

    // Plots: foundation stones for unbuilt buildings, invisible hit cylinders for picking
    for (const id of CITADEL_BUILDING_LIST) {
      const pos = plotPos(id);
      const foundation = new THREE.Group();
      const slab = new THREE.Mesh(new THREE.CylinderGeometry(52, 56, 5, 8), mat(0x6b7078));
      slab.position.y = 5;
      slab.receiveShadow = true;
      foundation.add(slab);
      const stakeMat = mat(0x8a5a2b);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const stake = new THREE.Mesh(new THREE.BoxGeometry(3, 14, 3), stakeMat);
        stake.position.set(Math.cos(a) * 46, 12, Math.sin(a) * 46);
        stake.castShadow = true;
        foundation.add(stake);
      }
      foundation.position.copy(pos);
      scene.add(foundation);
      const hit = new THREE.Mesh(new THREE.CylinderGeometry(78, 78, 1, 12), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.set(pos.x, 0, pos.z);
      hit.userData.plot = id;
      scene.add(hit);
      this.plots.push({ id, pos, hit, foundation, rig: null, modelKey: '', rise: 1, top: 26 });
    }

    // Forest ring and mountains beyond the walls
    let seed = 913;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 170; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 1.3 + rnd() * 1.4;
      const x = Math.cos(a) * RX * r;
      const z = Math.sin(a) * RZ * r;
      // keep the front open so the view and the causeway stay clear
      if (z > 0 && Math.abs(x) < RX * 0.7) continue;
      const tree = createTreeGroup(Math.floor(rnd() * 3));
      tree.position.set(x, 0, z);
      tree.rotation.y = rnd() * Math.PI * 2;
      tree.scale.setScalar(1.6 + rnd() * 0.9);
      scene.add(tree);
    }
    const rock = new THREE.MeshStandardMaterial({ color: 0x5d6b7c, roughness: 0.95, flatShading: true });
    const snow = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.8, flatShading: true });
    for (let i = 0; i < 9; i++) {
      const x = -1800 + i * 450 + (rnd() - 0.5) * 200;
      const hgt = 520 + rnd() * 420;
      const rad = 380 + rnd() * 160;
      const m = new THREE.Mesh(new THREE.ConeGeometry(rad, hgt, 7), rock);
      m.position.set(x, hgt / 2 - 20, -1450 - rnd() * 300);
      m.rotation.y = rnd() * 3;
      scene.add(m);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(rad * 0.34, hgt * 0.34, 7), snow);
      cap.position.set(m.position.x, hgt - 20 - hgt * 0.17 + 2, m.position.z);
      cap.rotation.y = m.rotation.y;
      scene.add(cap);
    }

    // A few guards walking the plaza ring
    for (let i = 0; i < 4; i++) {
      const rig = createUnitRig3D(makeDummyUnit(i % 2 === 0 ? 'footman' : 'rifleman'));
      rig.selectionRing.visible = false;
      rig.root.scale.multiplyScalar(1.1);
      this.scene.add(rig.root);
      this.guards.push({ rig, phase: (i / 4) * Math.PI * 2 });
    }
  }

  private syncPlots(save: CitadelSaveState, dt: number): void {
    for (const p of this.plots) {
      const st = save.buildings[p.id];
      const built = !!st?.built;
      const key = built ? modelFor(p.id, st!.level) : '';
      if (key !== p.modelKey) {
        if (p.rig) this.scene.remove(p.rig.root);
        p.rig = null;
        p.modelKey = key;
        if (key) {
          const dummy = makeDummyBuilding(key);
          const def = BUILDINGS[key];
          dummy.team = 0;
          dummy.tileW = def?.tileW ?? 3;
          dummy.tileH = def?.tileH ?? 3;
          const rig = createBuildingRig3D(dummy);
          rig.selectionRing.visible = false;
          if (rig.scaffold) rig.scaffold.visible = false;
          if (rig.fireGlow) rig.fireGlow.visible = false;
          rig.root.position.copy(p.pos);
          rig.root.scale.multiplyScalar(BUILDING_SCALE);
          rig.root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (m.isMesh) {
              m.castShadow = true;
              m.receiveShadow = true;
            }
          });
          this.scene.add(rig.root);
          p.top = new THREE.Box3().setFromObject(rig.root).max.y + 8;
          p.rig = rig;
          p.rise = this.synced ? 0 : 1;
          if (this.synced) this.puffDust(p.pos);
        }
      }
      p.foundation.visible = !built;
      if (!built) p.top = 26;
      // Pick volume follows the structure, so a tall hit box in front never steals clicks
      p.hit.scale.y = Math.max(40, p.top);
      p.hit.position.y = p.hit.scale.y / 2;
      p.hit.updateMatrixWorld();
      if (p.rig && p.rise < 1) {
        // Newly built or upgraded: the structure rises out of the ground
        p.rise = Math.min(1, p.rise + dt * 1.6);
        const e = 1 - Math.pow(1 - p.rise, 3);
        p.rig.structure.scale.y = 0.05 + 0.95 * e;
      }
    }
  }

  private puffDust(at: THREE.Vector3): void {
    if (!this.dustTex) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const ctx = c.getContext('2d')!;
      const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      g.addColorStop(0, 'rgba(235,225,205,0.9)');
      g.addColorStop(1, 'rgba(235,225,205,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
      this.dustTex = new THREE.CanvasTexture(c);
    }
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + Math.random() * 0.3;
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.dustTex, transparent: true, depthWrite: false, opacity: 0.85 })
      );
      sprite.position.set(at.x + Math.cos(a) * 50, 10 + Math.random() * 10, at.z + Math.sin(a) * 50);
      sprite.scale.setScalar(30 + Math.random() * 16);
      this.scene.add(sprite);
      const speed = 45 + Math.random() * 40;
      this.dust.push({ sprite, vel: new THREE.Vector3(Math.cos(a) * speed, 16 + Math.random() * 20, Math.sin(a) * speed), life: 1 });
    }
  }

  private updateDust(dt: number): void {
    for (let i = this.dust.length - 1; i >= 0; i--) {
      const d = this.dust[i];
      d.life -= dt * 0.8;
      if (d.life <= 0) {
        this.scene.remove(d.sprite);
        d.sprite.material.dispose();
        this.dust.splice(i, 1);
        continue;
      }
      d.sprite.position.addScaledVector(d.vel, dt);
      d.vel.multiplyScalar(1 - dt * 2.2);
      d.sprite.scale.multiplyScalar(1 + dt * 0.9);
      d.sprite.material.opacity = 0.85 * d.life;
    }
  }

  private pick(e: PointerEvent | MouseEvent): CitadelBuildingId | null {
    const r = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(
      this.plots.map((p) => p.hit),
      false
    );
    return (hits[0]?.object.userData.plot as CitadelBuildingId | undefined) ?? null;
  }

  render(
    save: CitadelSaveState,
    selected: CitadelBuildingId,
    t: number,
    dt: number,
    affordable: (id: CitadelBuildingId) => boolean = () => false
  ): void {
    const host = this.el.parentElement;
    if (!host) return;
    const w = Math.max(40, Math.floor(host.clientWidth));
    const h = Math.max(40, Math.floor(host.clientHeight));
    // Under the hub's CSS zoom the panel shows `zoom` screen px per CSS px: render at that density
    const dpr = Math.min((window.devicePixelRatio || 1) * currentUiScale(), 3);
    if (w !== this.w || h !== this.h || dpr !== this.dpr) {
      this.w = w;
      this.h = h;
      this.dpr = dpr;
      this.webgl.setPixelRatio(dpr);
      this.webgl.setSize(w, h, false);
      this.overlay.width = w * dpr;
      this.overlay.height = h * dpr;
      this.camera.aspect = w / h;
      // Fit the plaza width into narrow panels
      this.camera.fov = w / h < 1.3 ? 46 : 36;
      this.camera.updateProjectionMatrix();
    }

    this.syncPlots(save, dt);
    this.synced = true;
    this.updateDust(dt);

    // Slow drifting camera for a living diorama
    const sway = Math.sin(t * 0.08) * 60;
    this.camera.position.set(sway, 700, 860);
    this.camera.lookAt(sway * 0.3, 0, 50);

    const sel = this.plots.find((p) => p.id === selected);
    this.selRing.visible = !!sel;
    if (sel) {
      this.selRing.position.set(sel.pos.x, 6, sel.pos.z);
      this.selRing.scale.setScalar(1 + Math.sin(t * 3) * 0.03);
    }
    const hov = this.hovered && this.hovered !== selected ? this.plots.find((p) => p.id === this.hovered) : null;
    this.hoverRing.visible = !!hov;
    if (hov) this.hoverRing.position.set(hov.pos.x, 6, hov.pos.z);

    for (const p of this.plots) {
      if (p.rig?.banner) p.rig.banner.rotation.y = Math.sin(t * 3.2 + p.pos.x) * 0.22;
      if (p.rig?.glowOrb) p.rig.glowOrb.rotation.y = t * 1.8;
    }

    for (const g of this.guards) {
      const a = t * 0.12 + g.phase;
      const x = Math.cos(a) * RX * 1.04;
      const z = Math.sin(a) * RZ * 1.04;
      g.rig.root.position.set(x, 28, z);
      g.rig.body.rotation.y = Math.atan2(-Math.sin(a) * RX, Math.cos(a) * RZ);
      const walk = Math.sin(t * 7 + g.phase * 3);
      if (g.rig.legL) g.rig.legL.rotation.x = walk * 0.6;
      if (g.rig.legR) g.rig.legR.rotation.x = -walk * 0.6;
      if (g.rig.armL) g.rig.armL.rotation.x = -walk * 0.4;
      g.rig.body.position.y = Math.abs(walk) * 2;
    }

    this.webgl.render(this.scene, this.camera);
    this.drawLabels(save, selected, t, affordable);
  }

  private drawLabels(
    save: CitadelSaveState,
    selected: CitadelBuildingId,
    t: number,
    affordable: (id: CitadelBuildingId) => boolean
  ): void {
    const ctx = this.overlay.getContext('2d');
    if (!ctx) return;
    const dpr = this.overlay.width / this.w;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    const v = new THREE.Vector3();
    ctx.font = 'bold 11.5px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const order = [...this.plots].sort((a, b) => Number(a.id === selected) - Number(b.id === selected));
    for (const p of order) {
      const st = save.buildings[p.id];
      const def = CITADEL_BUILDINGS[p.id];
      v.set(p.pos.x, p.top, p.pos.z).project(this.camera);
      const x = (v.x * 0.5 + 0.5) * this.w;
      const y = (-v.y * 0.5 + 0.5) * this.h - 12;
      const isSel = p.id === selected;
      const isHov = p.id === this.hovered;
      // Something you can build or upgrade right now gets a gold arrow
      const can = affordable(p.id);
      const label = `${can ? (st?.built ? '⬆ ' : '＋ ') : st?.built ? '' : '＋ '}${def.name}${st?.built ? ` Lv.${st.level}` : ''}`;
      const tw = ctx.measureText(label).width + 16;
      if (can && !isSel) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 4 + p.pos.x);
        ctx.fillStyle = `rgba(251, 191, 36, ${0.18 + pulse * 0.22})`;
        roundRect(ctx, x - tw / 2 - 4, y - 14, tw + 8, 28, 14);
        ctx.fill();
      }
      ctx.fillStyle = isSel ? 'rgba(250, 204, 21, 0.95)' : isHov ? 'rgba(30, 41, 59, 0.95)' : 'rgba(15, 23, 42, 0.78)';
      roundRect(ctx, x - tw / 2, y - 10, tw, 20, 10);
      ctx.fill();
      ctx.strokeStyle = isSel ? '#fef08a' : can ? '#fbbf24' : st?.built ? 'rgba(251, 191, 36, 0.45)' : 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = isSel ? '#0f172a' : can ? '#fde68a' : st?.built ? '#f8fafc' : '#cbd5e1';
      ctx.fillText(label, x, y + 0.5);
    }
  }

  dispose(): void {
    this.dustTex?.dispose();
    this.webgl.dispose();
    this.el.remove();
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
