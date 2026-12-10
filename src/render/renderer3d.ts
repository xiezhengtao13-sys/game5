import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyStudioEnvironment } from './envMap';
import { ITEMS } from '../data/creeps';
import { BUILDINGS, UNITS } from '../data/factions';
import { getUnitDef } from '../engine/combat';
import { TILE_SIZE } from '../engine/fog';
import type { RTSGame } from '../engine/game';
import { FowField, fowUniforms, patchObjectFow } from './fow3d';
import { glbRegistry } from './gltfRegistry';
import { snowCover } from './buildings3d';
import { BattleParticles } from './particles3d';
import { SnowFootprints } from './footprints3d';
import { projectileTemplate } from './projectiles3d';
import { TreeField } from './trees3d';
import { makeDummyBuilding } from './turntable3d';
import { AUTUMN_CROWNS, Terrain3D } from './terrain3d';
import {
  createBoulderMesh3D,
  createBridge3D,
  createBuildingRig3D,
  createBushMesh3D,
  createUnitRig3D,
  releaseRig,
  type BuildingRig3D,
  type UnitRig3D,
} from './models3d';

export interface Camera3DState {
  targetX: number;
  targetY: number;
  zoom: number;
  viewW: number;
  viewH: number;
}

export interface RenderOverlays3D {
  leftDragBox?: { x1: number; y1: number; x2: number; y2: number } | null;
  rightDragBox?: { x1: number; y1: number; x2: number; y2: number; enemyCount: number } | null;
  buildGhost?: { defId: string; tileX: number; tileY: number; valid: boolean; reason?: string } | null;
  spellTarget?: { abilityId: string; radius: number; worldX: number; worldY: number } | null;
  hoverUnitId?: string | null;
  hoverBuildingId?: string | null;
  /** Emphasize queued waypoints (e.g. while Shift is held) */
  showWaypoints?: boolean;
  /** Visual guidance: what to click and where (see ui/guide.ts). */
  guide?: GuideOverlay | null;
}

export interface GuideOverlay {
  target?: { x: number; y: number };
  input?: 'lmb' | 'rmb' | 'drag' | 'key';
  key?: string;
  mod?: string;
  verb?: string;
}

/** Height of the bottom command console at 100% UI scale; screen space below it is not part of the battlefield. */
const CONSOLE_H = 214;
const TOPBAR_H = 44;

interface LightingPreset {
  sky: number;
  hemiSky: number;
  hemiGround: number;
  hemiI: number;
  sun: number;
  sunI: number;
  exp: number;
  fogNear: number;
}

export class RTSRenderer3D {
  /** HUD zoom (CSS `--ui-zoom`): the console and top bar grow with it. */
  private hudScale = 1;
  private consoleH = CONSOLE_H;
  private topbarH = TOPBAR_H;
  /** Screen positions of the threat arrows drawn last frame, so a click on one can jump there */
  threatHits: Array<{ sx: number; sy: number; x: number; y: number }> = [];
  /** When each own worker went idle (game time), for the dozing "z" marker */
  private idleSince = new Map<string, number>();
  private webgl: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;

  private terrain: Terrain3D | null = null;
  private fowField: FowField | null = null;
  private lastFrameMs = 0;

  private unitRigs = new Map<string, UnitRig3D>();
  private buildingRigs = new Map<string, { defId: string; rig: BuildingRig3D }>();
  private treeField: TreeField | null = null;
  private treeGame: RTSGame | null = null;
  private lootMeshes = new Map<string, THREE.Group>();
  private projectileVis = new Map<string, { obj: THREE.Object3D; type: string; h0: number; h1: number; spin: number; lastX: number; lastY: number }>();
  private particles = new BattleParticles();
  private seenVfx = new WeakSet<object>();
  private footprints: SnowFootprints | null = null;
  /** Last tool-swing phase per working unit, to time chips with the strike. */
  private workPhase = new Map<string, number>();
  /** Real-time seconds since the previous frame (for emitters that run inside sync passes). */
  private frameDt = 0;
  private areaMeshes = new Map<string, THREE.Group>();
  private envPropsGroup = new THREE.Group();
  /** Contact shadows of every ground unit, one instance each (see placeBlob). */
  private blobs: THREE.InstancedMesh | null = null;
  private blobMat = new THREE.Matrix4();
  private blobPos = new THREE.Vector3();
  private blobQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  /** Drifting pollen / dust motes around the view: cheap ambient life. */
  private motes: THREE.Points;
  private moteSeeds: Float32Array;
  private lastCamX = 0;
  private lastCamY = 0;
  private warmedUp = false;
  /** A small flock that crosses the view now and then. */
  private flock: { group: THREE.Group; t: number; dur: number; x0: number; z0: number; dx: number; dz: number } | null = null;
  private nextFlockAt = 25;
  /** Dead units topple and sink, destroyed buildings crumble into the ground, before removal. */
  private fallers: {
    root: THREE.Object3D;
    t: number;
    dur: number;
    building: boolean;
    x0: number;
    y0: number;
    ground: number;
    tilt: number;
    drop: number;
  }[] = [];
  /** Scorched rubble left where a building fell; lingers, then sinks away. */
  private rubble: { group: THREE.Group; t: number; disc: THREE.MeshBasicMaterial }[] = [];
  private rubbleGeo: { stone: THREE.BufferGeometry; plank: THREE.BufferGeometry; mats: THREE.Material[]; scorch: THREE.Texture } | null = null;

  private buildGhostMesh: THREE.Mesh;
  /** Translucent model of the building being placed, tinted green (valid) or red (blocked). */
  private ghostModel: { defId: string; root: THREE.Object3D } | null = null;
  private ghostMat = new THREE.MeshStandardMaterial({
    color: 0x4ade80,
    emissive: 0x0b2e17,
    transparent: true,
    opacity: 0.6,
    // Writing depth keeps only the outer surfaces, so the preview reads as a shape, not a blob
    depthWrite: true,
    roughness: 0.6,
  });
  private spellRingMesh: THREE.Mesh;
  private questBeacon: THREE.Group;
  private rallyLine: THREE.Line;
  private rallyFlag: THREE.Group;

  private builtMapId = '';
  private hemi: THREE.HemisphereLight;
  private baseHemiI = 0.95;
  private emberMode = false;
  private dawnBlend: { from: LightingPreset; to: LightingPreset } | null = null;
  private lastDawnK = -1;
  private tmpColor = new THREE.Color();
  private tmpColor2 = new THREE.Color();
  /** Ambient pollen motes suit fair weather; the storm map hides them. */
  private moodMotes = true;
  private rain: THREE.LineSegments | null = null;
  private rainSeeds = new Float32Array(0);
  private snow: THREE.Points | null = null;
  private snowSeeds = new Float32Array(0);
  /** Tumbling maple leaves for autumn maps. */
  private leaves: THREE.InstancedMesh | null = null;
  private leafSeeds = new Float32Array(0);
  private autumnBushMats: THREE.MeshStandardMaterial[] | null = null;
  private lightningTimer = 12;
  private lightningFlash = 0;
  /** Called at each lightning flash (the HUD plays thunder). */
  onLightning?: () => void;
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private raycaster = new THREE.Raycaster();
  private tmpVec2 = new THREE.Vector2();
  private tmpVec3 = new THREE.Vector3();
  private tmpBox = new THREE.Box3();

  constructor(canvas: HTMLCanvasElement) {
    this.webgl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.webgl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.webgl.shadowMap.enabled = true;
    this.webgl.shadowMap.type = THREE.PCFShadowMap;
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping;
    this.webgl.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    // Soft atmospheric haze: distant border hills fade into a warm sky tone
    this.scene.background = new THREE.Color(0x9fb4c4);
    this.scene.fog = new THREE.Fog(0x9fb4c4, 1500, 3600);

    this.camera = new THREE.PerspectiveCamera(40, 16 / 9, 25, 5200);

    // Warm late-afternoon key light + sky/ground bounce
    this.hemi = new THREE.HemisphereLight(0xd6e6f5, 0x4a4a2e, 0.95);
    this.scene.add(this.hemi);

    this.sunLight = new THREE.DirectionalLight(0xffecc8, 1.85);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 60;
    this.sunLight.shadow.camera.far = 2200;
    const d = 680;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.6;
    this.sunLight.shadow.radius = 2.5;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Subtle cool rim fill light for dramatic silhouettes
    const rim = new THREE.DirectionalLight(0x8fb8ff, 0.42);
    rim.position.set(-400, 320, -450);
    this.scene.add(rim);

    // Reusable build placement ghost
    this.buildGhostMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 20, 1),
      new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.45 })
    );
    this.buildGhostMesh.visible = false;
    this.scene.add(this.buildGhostMesh);

    // Reusable spell AoE ring
    this.spellRingMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.88, 1.0, 40),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.8 })
    );
    this.spellRingMesh.rotation.x = -Math.PI / 2;
    this.spellRingMesh.position.y = 2.5;
    this.spellRingMesh.visible = false;
    this.scene.add(this.spellRingMesh);

    // Quest objective glowing 3D beacon pillar
    this.questBeacon = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(8, 16, 150, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.24, side: THREE.DoubleSide })
    );
    beam.position.y = 75;
    const beaconRing = new THREE.Mesh(
      new THREE.RingGeometry(24, 30, 32),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide, transparent: true, opacity: 0.78 })
    );
    beaconRing.rotation.x = -Math.PI / 2;
    beaconRing.position.y = 2.2;
    this.questBeacon.add(beam, beaconRing);
    this.questBeacon.visible = false;
    this.scene.add(this.questBeacon);
    this.scene.add(this.envPropsGroup);

    // Rally point line + flag
    const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    this.rallyLine = new THREE.Line(
      lineGeo,
      new THREE.LineBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.8 })
    );
    this.rallyLine.visible = false;
    this.scene.add(this.rallyLine);

    this.rallyFlag = new THREE.Group();
    const rfPole = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 24, 6), new THREE.MeshBasicMaterial({ color: 0xe2e8f0 }));
    rfPole.position.y = 12;
    const rfBanner = new THREE.Mesh(new THREE.BoxGeometry(14, 8, 1), new THREE.MeshBasicMaterial({ color: 0x3b82f6 }));
    rfBanner.position.set(7, 20, 0);
    this.rallyFlag.add(rfPole, rfBanner);
    this.rallyFlag.visible = false;
    this.scene.add(this.rallyFlag);

    const MOTES = 150;
    this.moteSeeds = new Float32Array(MOTES * 4);
    for (let i = 0; i < this.moteSeeds.length; i++) this.moteSeeds[i] = Math.random();
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MOTES * 3), 3));
    moteGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MOTES * 3), 3));
    this.motes = new THREE.Points(
      moteGeo,
      new THREE.PointsMaterial({
        size: 9,
        map: makeMoteTexture(),
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      })
    );
    this.motes.frustumCulled = false;
    this.motes.renderOrder = 5;
    patchObjectFow(this.motes);
    this.scene.add(this.motes);
    this.scene.add(this.particles.group);
  }

  private updateFlock(dt: number, t: number): void {
    if (!this.flock) {
      if (t < this.nextFlockAt) return;
      this.nextFlockAt = t + 45 + Math.random() * 50;
      const group = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: 0x1e293b, side: THREE.DoubleSide });
      const wingGeo = new THREE.BufferGeometry();
      wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -2.2, 0, 0, 2.2, 11, 0, 0.8], 3));
      const n = 5 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) {
        const bird = new THREE.Group();
        const wl = new THREE.Mesh(wingGeo, mat);
        const wr = new THREE.Mesh(wingGeo, mat);
        wr.scale.x = -1;
        wl.castShadow = true;
        wr.castShadow = true;
        bird.add(wl, wr);
        // V formation behind the leader
        const side = i % 2 === 0 ? 1 : -1;
        const rank = Math.ceil(i / 2);
        bird.position.set(side * rank * 22, Math.random() * 10, -rank * 26);
        bird.userData.phase = Math.random() * Math.PI * 2;
        group.add(bird);
      }
      const ang = Math.random() * Math.PI * 2;
      const dx = Math.cos(ang);
      const dz = Math.sin(ang);
      const off = (Math.random() - 0.5) * 500;
      const x0 = this.lastCamX - dx * 1100 - dz * off;
      const z0 = this.lastCamY - dz * 1100 + dx * off;
      group.rotation.y = Math.atan2(dx, dz);
      patchObjectFow(group);
      this.scene.add(group);
      this.flock = { group, t: 0, dur: 16, x0, z0, dx, dz };
    }
    const f = this.flock;
    f.t += dt;
    const k = f.t / f.dur;
    f.group.position.set(f.x0 + f.dx * 2200 * k, 190 + Math.sin(k * Math.PI) * 30, f.z0 + f.dz * 2200 * k);
    for (const bird of f.group.children) {
      const flap = Math.sin(t * 9 + bird.userData.phase) * 0.6;
      bird.children[0].rotation.z = flap;
      bird.children[1].rotation.z = -flap;
    }
    if (k >= 1) {
      this.scene.remove(f.group);
      f.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          (m.material as THREE.Material).dispose();
        }
      });
      this.flock = null;
    }
  }

  /** Motes live in a box that follows the camera; each drifts with the breeze and twinkles. */
  private updateMotes(t: number): void {
    const W = 1500;
    const D = 1100;
    const cx = this.lastCamX - W / 2;
    const cz = this.lastCamY - D / 2;
    const pos = this.motes.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = this.motes.geometry.getAttribute('color') as THREE.BufferAttribute;
    const n = pos.count;
    for (let i = 0; i < n; i++) {
      const a = this.moteSeeds[i * 4];
      const b = this.moteSeeds[i * 4 + 1];
      const h = this.moteSeeds[i * 4 + 2];
      const ph = this.moteSeeds[i * 4 + 3] * Math.PI * 2;
      const speed = 6 + h * 10;
      const wx = cx + mod(a * W - cx + t * speed + Math.sin(t * 0.4 + ph) * 18, W);
      const wz = cz + mod(b * D - cz + t * speed * 0.35 + Math.cos(t * 0.33 + ph) * 14, D);
      const tw = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * (1.1 + h) + ph * 3), 2);
      if (this.emberMode) {
        // Embers drift up from the scorched ground and fade as they climb
        const rise = mod(h * 140 + t * (16 + h * 22), 150);
        pos.setXYZ(i, wx + Math.sin(t * 1.3 + ph) * 6, this.groundY(wx, wz) + 6 + rise, wz);
        const k = tw * (1 - rise / 170);
        col.setXYZ(i, 1.0 * k, 0.42 * k, 0.1 * k);
      } else {
        const wy = this.groundY(wx, wz) + 14 + h * 80 + Math.sin(t * 0.9 + ph) * 7;
        pos.setXYZ(i, wx, wy, wz);
        col.setXYZ(i, 1.0 * tw * 0.55, 0.92 * tw * 0.55, 0.62 * tw * 0.55);
      }
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
  }

  dispose(): void {
    snowCover.value = 0;
    this.particles.dispose();
    this.footprints?.dispose();
    this.webgl.dispose();
  }

  /** Current graphics tier: 2 = full, 1 = balanced, 0 = fast. */
  quality: 0 | 1 | 2 = 2;

  /**
   * Trade looks for frame rate on weaker machines: lower render resolution, smaller then no
   * shadow map, and no ambient motes. Shadow changes recompile materials once.
   */
  setQuality(q: 0 | 1 | 2): void {
    if (q === this.quality) return;
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    this.webgl.setPixelRatio(q === 2 ? Math.min(dpr, 2) : q === 1 ? Math.min(dpr, 1) : Math.min(dpr, 1) * 0.8);
    const size = q === 2 ? 2048 : 1024;
    if (this.sunLight.shadow.mapSize.width !== size) {
      this.sunLight.shadow.mapSize.set(size, size);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
    this.sunLight.castShadow = q > 0;
    this.motes.visible = q > 0 && this.moodMotes;
  }

  /** Match the HUD zoom; call before `setSize`. */
  setUiScale(s: number): void {
    this.hudScale = s;
    this.consoleH = Math.round(CONSOLE_H * s);
    this.topbarH = Math.round(TOPBAR_H * s);
  }

  setSize(w: number, h: number): void {
    this.webgl.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    // The console covers the bottom of the canvas: shift the projection so the camera's
    // look-at point lands in the middle of the visible playfield, not behind the panel.
    const dy = Math.round((this.consoleH - this.topbarH) / 2);
    if (h > this.consoleH + this.topbarH + 120) this.camera.setViewOffset(w, h, 0, dy, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  updateCamera(cam: Camera3DState): void {
    this.lastCamX = cam.targetX;
    this.lastCamY = cam.targetY;
    const dist = 600 / cam.zoom;
    // Zoomed out = steeper strategic view, zoomed in = lower cinematic angle
    const zt = THREE.MathUtils.clamp((cam.zoom - 0.5) / 1.1, 0, 1);
    const pitch = THREE.MathUtils.lerp(1.0, 0.8, zt);
    const lookY = this.groundY(cam.targetX, cam.targetY) * 0.5;
    this.camera.position.set(cam.targetX, lookY + dist * Math.sin(pitch), cam.targetY + dist * Math.cos(pitch));
    this.camera.lookAt(cam.targetX, lookY, cam.targetY);
    this.camera.updateMatrixWorld();

    // Keep shadow frustum centered on (and sized to) the active viewport
    const d = THREE.MathUtils.clamp(dist * 1.15, 620, 1500);
    const sc = this.sunLight.shadow.camera;
    if (Math.abs(sc.right - d) > d * 0.04) {
      sc.left = -d;
      sc.right = d;
      sc.top = d;
      sc.bottom = -d;
      sc.far = 2600;
      sc.updateProjectionMatrix();
    }
    this.sunLight.position.set(cam.targetX + 420, 720, cam.targetY + 300);
    this.sunLight.target.position.set(cam.targetX, 0, cam.targetY);
    this.sunLight.target.updateMatrixWorld();
  }

  screenToWorld(sx: number, sy: number, fullW: number, fullH: number): { x: number; y: number } {
    this.tmpVec2.set((sx / fullW) * 2 - 1, -(sy / fullH) * 2 + 1);
    this.raycaster.setFromCamera(this.tmpVec2, this.camera);
    this.groundPlane.constant = 0;
    let hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.tmpVec3);
    if (!hit) return { x: 0, y: 0 };
    // Refine the pick against the gently rolling terrain (two fixed-point iterations)
    for (let i = 0; i < 2 && this.terrain; i++) {
      const h = this.terrain.groundHeightAt(hit.x, hit.z);
      this.groundPlane.constant = -h;
      const next = this.raycaster.ray.intersectPlane(this.groundPlane, this.tmpVec3);
      if (!next) break;
      hit = next;
    }
    this.groundPlane.constant = 0;
    return { x: hit.x, y: hit.z };
  }

  worldToScreen(wx: number, wy: number, height: number, fullW: number, fullH: number): { x: number; y: number; visible: boolean } {
    this.tmpVec3.set(wx, height + this.groundY(wx, wy), wy);
    this.tmpVec3.project(this.camera);
    return {
      x: (this.tmpVec3.x * 0.5 + 0.5) * fullW,
      y: (-this.tmpVec3.y * 0.5 + 0.5) * fullH,
      visible: this.tmpVec3.z < 1,
    };
  }

  /** Per-map lighting mood: sky/fog tint, sun and bounce colours, exposure. */
  private applyAtmosphere(kind: NonNullable<RTSGame['map']['atmosphere']>): void {
    const presets = {
      day: { sky: 0x9fb4c4, hemiSky: 0xd6e6f5, hemiGround: 0x4a4a2e, hemiI: 0.95, sun: 0xffecc8, sunI: 1.85, exp: 1.08, fogNear: 1500, env: 0.2 },
      dawn: { sky: 0xd8b9a2, hemiSky: 0xffe2cc, hemiGround: 0x4d3c30, hemiI: 0.9, sun: 0xffc596, sunI: 1.8, exp: 1.06, fogNear: 1400, env: 0.18 },
      golden: { sky: 0xd2b88f, hemiSky: 0xffe8bf, hemiGround: 0x52432a, hemiI: 0.9, sun: 0xffc76e, sunI: 1.95, exp: 1.05, fogNear: 1400, env: 0.18 },
      dusk: { sky: 0x9e7f86, hemiSky: 0xf2c0aa, hemiGround: 0x3d2b2b, hemiI: 0.82, sun: 0xff9f66, sunI: 1.75, exp: 1.02, fogNear: 1300, env: 0.14 },
      holy: { sky: 0xbcd6ee, hemiSky: 0xf0f7ff, hemiGround: 0x55583a, hemiI: 1.05, sun: 0xfff5e2, sunI: 1.95, exp: 1.12, fogNear: 1600, env: 0.24 },
      storm: { sky: 0x5f6a77, hemiSky: 0xaeb9c6, hemiGround: 0x34342f, hemiI: 0.8, sun: 0xd3dbe6, sunI: 1.2, exp: 1.0, fogNear: 1000, env: 0.1 },
      frost: { sky: 0xb9c6d3, hemiSky: 0xe2ecf7, hemiGround: 0x56606c, hemiI: 0.92, sun: 0xfff0dc, sunI: 1.55, exp: 0.98, fogNear: 1250, env: 0.2 },
      harvest: { sky: 0xc9b393, hemiSky: 0xffe5c2, hemiGround: 0x5a3b22, hemiI: 0.92, sun: 0xffc98a, sunI: 1.9, exp: 1.05, fogNear: 1450, env: 0.18 },
      inferno: { sky: 0x4a2c26, hemiSky: 0xffb895, hemiGround: 0x3a1a10, hemiI: 0.82, sun: 0xff9a5c, sunI: 1.65, exp: 1.0, fogNear: 1100, env: 0.14 },
      night: { sky: 0x101a2b, hemiSky: 0x5a78b0, hemiGround: 0x141a26, hemiI: 0.5, sun: 0x8fb0ff, sunI: 0.62, exp: 0.66, fogNear: 900, env: 0.08 },
    } as const;
    const p = presets[kind] ?? presets.day;
    this.setLighting(p);
    // Faint reflections so armour and gold trim catch light; kept low to preserve each map's mood
    applyStudioEnvironment(this.webgl, this.scene, p.env);
    // A night watch brightens toward dawn as the survive timer runs out
    this.dawnBlend = kind === 'night' ? { from: p, to: presets.dawn } : null;
    this.lastDawnK = -1;
    this.moodMotes = kind !== 'storm';
    this.emberMode = kind === 'inferno';
    this.motes.visible = this.quality > 0 && this.moodMotes;
    if (kind === 'storm' && !this.rain) {
      const N = 700;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 6), 3));
      this.rainSeeds = new Float32Array(N * 3);
      for (let i = 0; i < this.rainSeeds.length; i++) this.rainSeeds[i] = Math.random();
      this.rain = new THREE.LineSegments(
        geo,
        new THREE.LineBasicMaterial({ color: 0xc7d5e6, transparent: true, opacity: 0.32, depthWrite: false })
      );
      this.rain.frustumCulled = false;
      this.rain.renderOrder = 6;
      patchObjectFow(this.rain);
      this.scene.add(this.rain);
    } else if (kind !== 'storm' && this.rain) {
      this.scene.remove(this.rain);
      this.rain.geometry.dispose();
      (this.rain.material as THREE.Material).dispose();
      this.rain = null;
    }
  }

  private setLighting(p: LightingPreset): void {
    (this.scene.background as THREE.Color).setHex(p.sky);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.setHex(p.sky);
    fog.near = p.fogNear;
    this.hemi.color.setHex(p.hemiSky);
    this.hemi.groundColor.setHex(p.hemiGround);
    this.hemi.intensity = p.hemiI;
    this.sunLight.color.setHex(p.sun);
    this.sunLight.intensity = p.sunI;
    this.webgl.toneMappingExposure = p.exp;
    this.baseHemiI = p.hemiI;
  }

  /** Night-to-dawn: eased so the sky stays dark for most of the watch and greys in near the end. */
  private updateDawn(game: RTSGame): void {
    const b = this.dawnBlend;
    const end = game.map.rules?.surviveSeconds;
    if (!b || !end) return;
    const k = Math.min(1, Math.max(0, game.elapsedTime / end));
    const e = k < 0.4 ? 0 : ((k - 0.4) / 0.6) ** 1.6;
    if (Math.abs(e - this.lastDawnK) < 0.004) return;
    this.lastDawnK = e;
    const mix = (a: number, c: number) => this.tmpColor.setHex(a).lerp(this.tmpColor2.setHex(c), e).getHex();
    const lerp = (a: number, c: number) => a + (c - a) * e;
    this.setLighting({
      sky: mix(b.from.sky, b.to.sky),
      hemiSky: mix(b.from.hemiSky, b.to.hemiSky),
      hemiGround: mix(b.from.hemiGround, b.to.hemiGround),
      hemiI: lerp(b.from.hemiI, b.to.hemiI),
      sun: mix(b.from.sun, b.to.sun),
      sunI: lerp(b.from.sunI, b.to.sunI),
      exp: lerp(b.from.exp, b.to.exp),
      fogNear: lerp(b.from.fogNear, b.to.fogNear),
    });
  }

  /** Drifting snowflakes for winter maps (replaces the fair-weather pollen motes). */
  private setSnowfall(on: boolean): void {
    if (on) {
      this.moodMotes = false;
      this.motes.visible = false;
    }
    if (on && !this.snow) {
      const N = 1100;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
      this.snowSeeds = new Float32Array(N * 3);
      for (let i = 0; i < this.snowSeeds.length; i++) this.snowSeeds[i] = Math.random();
      this.snow = new THREE.Points(
        geo,
        new THREE.PointsMaterial({ map: makeFlakeTexture(), color: 0xffffff, size: 6, sizeAttenuation: true, transparent: true, opacity: 0.9, depthWrite: false })
      );
      this.snow.frustumCulled = false;
      this.snow.renderOrder = 6;
      patchObjectFow(this.snow);
      this.scene.add(this.snow);
    } else if (!on && this.snow) {
      this.scene.remove(this.snow);
      this.snow.geometry.dispose();
      const mat = this.snow.material as THREE.PointsMaterial;
      mat.map?.dispose();
      mat.dispose();
      this.snow = null;
    }
  }

  /** Maple leaves drifting down and tumbling (autumn maps; replaces the pollen motes). */
  private setLeaffall(on: boolean): void {
    if (on) {
      this.moodMotes = false;
      this.motes.visible = false;
    }
    if (on && !this.leaves) {
      const N = 240;
      const shape = new THREE.Shape();
      shape.moveTo(0, -3.4);
      shape.quadraticCurveTo(3.0, -1.0, 0.4, 3.4);
      shape.quadraticCurveTo(0, 2.6, -0.4, 3.4);
      shape.quadraticCurveTo(-3.0, -1.0, 0, -3.4);
      const geo = new THREE.ShapeGeometry(shape, 3);
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide });
      this.leaves = new THREE.InstancedMesh(geo, mat, N);
      this.leafSeeds = new Float32Array(N * 4);
      for (let i = 0; i < this.leafSeeds.length; i++) this.leafSeeds[i] = Math.random();
      const c = new THREE.Color();
      for (let i = 0; i < N; i++) this.leaves.setColorAt(i, c.setHex(AUTUMN_CROWNS[i % AUTUMN_CROWNS.length]).multiplyScalar(0.9 + Math.random() * 0.25));
      this.leaves.frustumCulled = false;
      this.leaves.castShadow = false;
      this.leaves.renderOrder = 6;
      this.leaves.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      patchObjectFow(this.leaves);
      this.scene.add(this.leaves);
    } else if (!on && this.leaves) {
      this.scene.remove(this.leaves);
      this.leaves.geometry.dispose();
      (this.leaves.material as THREE.Material).dispose();
      this.leaves.dispose();
      this.leaves = null;
    }
  }

  private readonly leafM = new THREE.Matrix4();
  private readonly leafQ = new THREE.Quaternion();
  private readonly leafE = new THREE.Euler();
  private readonly leafP = new THREE.Vector3();
  private readonly leafS = new THREE.Vector3();

  private updateLeaves(t: number): void {
    if (!this.leaves) return;
    const W = 1500;
    const D = 1100;
    const H = 360;
    const cx = this.lastCamX - W / 2;
    const cz = this.lastCamY - D / 2;
    const n = this.quality === 0 ? 110 : this.leaves.instanceMatrix.count;
    this.leaves.count = n;
    for (let i = 0; i < n; i++) {
      const a = this.leafSeeds[i * 4];
      const b = this.leafSeeds[i * 4 + 1];
      const c = this.leafSeeds[i * 4 + 2];
      const d = this.leafSeeds[i * 4 + 3];
      // Slow, swinging descent: leaves drift with the breeze and rock side to side as they fall
      const fall = mod(c * H - t * (16 + c * 12), H);
      const swing = Math.sin(t * (1.1 + a * 0.9) + b * 40);
      const wx = cx + mod(a * W - cx + t * 22 + swing * 26, W);
      const wz = cz + mod(b * D - cz + Math.cos(t * 0.6 + d * 30) * 12 + t * 6, D);
      this.leafP.set(wx, this.groundY(wx, wz) + 3 + fall, wz);
      this.leafE.set(swing * 0.9 + t * (0.4 + d * 1.6), t * (0.5 + a) + d * 9, swing * 0.7, 'YXZ');
      this.leafQ.setFromEuler(this.leafE);
      this.leafS.setScalar(0.9 + d * 0.6);
      this.leafM.compose(this.leafP, this.leafQ, this.leafS);
      this.leaves.setMatrixAt(i, this.leafM);
    }
    this.leaves.instanceMatrix.needsUpdate = true;
  }

  private updateSnow(t: number): void {
    if (!this.snow) return;
    const W = 1500;
    const D = 1100;
    const H = 420;
    const cx = this.lastCamX - W / 2;
    const cz = this.lastCamY - D / 2;
    const pos = this.snow.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const a = this.snowSeeds[i * 3];
      const b = this.snowSeeds[i * 3 + 1];
      const c = this.snowSeeds[i * 3 + 2];
      const fall = mod(c * H - t * (30 + c * 26), H);
      const sway = Math.sin(t * (0.6 + a * 0.8) + b * 40) * 14;
      const wx = cx + mod(a * W - cx + t * 16 + sway, W);
      const wz = cz + mod(b * D - cz + Math.cos(t * 0.5 + a * 30) * 8, D);
      pos.setXYZ(i, wx, this.groundY(wx, wz) + 2 + fall, wz);
    }
    pos.needsUpdate = true;
  }

  /** Slanted rain streaks in a box that follows the camera, plus the odd far-off lightning flash. */
  private updateRain(t: number, dt: number): void {
    if (!this.rain) return;
    const W = 1500;
    const D = 1100;
    const H = 520;
    const cx = this.lastCamX - W / 2;
    const cz = this.lastCamY - D / 2;
    const pos = this.rain.geometry.getAttribute('position') as THREE.BufferAttribute;
    const n = pos.count / 2;
    for (let i = 0; i < n; i++) {
      const a = this.rainSeeds[i * 3];
      const b = this.rainSeeds[i * 3 + 1];
      const c = this.rainSeeds[i * 3 + 2];
      const fall = mod(c * H - t * (620 + c * 160), H);
      const wx = cx + mod(a * W - cx + fall * 0.25, W);
      const wz = cz + mod(b * D - cz, D);
      const wy = this.groundY(wx, wz) + fall;
      pos.setXYZ(i * 2, wx, wy, wz);
      pos.setXYZ(i * 2 + 1, wx - 5, wy - 22, wz);
    }
    pos.needsUpdate = true;

    this.lightningTimer -= dt;
    if (this.lightningTimer <= 0) {
      this.lightningTimer = 9 + Math.random() * 14;
      this.lightningFlash = 1;
      this.onLightning?.();
    }
    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.2);
      // double flicker
      const f = this.lightningFlash > 0.55 ? this.lightningFlash : this.lightningFlash * (Math.sin(t * 60) > 0 ? 1 : 0.3);
      this.hemi.intensity = this.baseHemiI + f * 1.4;
    } else {
      this.hemi.intensity = this.baseHemiI;
    }
  }

  private ensureMapBuilt(game: RTSGame): void {
    if (this.builtMapId === game.map.id && this.terrain) return;
    this.builtMapId = game.map.id;
    this.particles.clear();
    for (const fx of this.shrineFx.values()) {
      this.scene.remove(fx.ring, fx.arc);
      fx.ring.geometry.dispose();
      fx.arc.geometry.dispose();
    }
    this.shrineFx.clear();
    this.fireworks.length = 0;
    if (this.footprints) {
      this.scene.remove(this.footprints.mesh);
      this.footprints.dispose();
      this.footprints = null;
    }
    if (game.map.biome === 'winter') {
      this.footprints = new SnowFootprints();
      this.scene.add(this.footprints.mesh);
    }
    for (const vis of this.projectileVis.values()) this.scene.remove(vis.obj);
    this.projectileVis.clear();

    this.applyAtmosphere(game.map.atmosphere ?? 'day');
    this.setSnowfall(game.map.biome === 'winter');
    this.setLeaffall(game.map.biome === 'autumn');
    snowCover.value = game.map.biome === 'winter' ? 1 : 0;
    if (this.terrain) this.scene.remove(this.terrain.group);
    this.terrain = new Terrain3D(game);
    this.scene.add(this.terrain.group);
    this.fowField = new FowField(game.fog.width, game.fog.height, game.worldWidth, game.worldHeight);

    // 3D bridges laid across the river, oriented along the walkable crossing strip
    this.envPropsGroup.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose());
    this.envPropsGroup.clear();
    for (const br of game.bridgeSpans) {
      const bridgeMesh = createBridge3D(br.width, br.length);
      bridgeMesh.position.set(br.x, 0, br.y);
      bridgeMesh.rotation.y = Math.atan2(br.dirX, br.dirY);
      this.envPropsGroup.add(bridgeMesh);
    }

    // Scatter scenic mossy boulders & flowering bushes along forest edges and roadsides
    let propSeed = 4207;
    const pRand = () => {
      propSeed = (propSeed * 16807) % 2147483647;
      return (propSeed - 1) / 2147483646;
    };
    const scattered = new THREE.Group();
    for (let i = 0; i < 90; i++) {
      const tx = 2 + Math.floor(pRand() * (game.grid.width - 4));
      const ty = 2 + Math.floor(pRand() * (game.grid.height - 4));
      if (game.grid.getTerrain(tx, ty) !== 'grass') continue;
      if (!game.grid.isWalkable(tx, ty, false)) continue;
      const nearKeySpot =
        Math.hypot(tx - game.map.playerStart.tileX, ty - game.map.playerStart.tileY) < 7 ||
        Math.hypot(tx - game.map.enemyStart.tileX, ty - game.map.enemyStart.tileY) < 8 ||
        game.map.goldMines.some((g) => Math.hypot(tx - g.tileX - 1, ty - g.tileY - 1) < 5);
      if (nearKeySpot) continue;
      // Bias props toward forest edges / water banks for a natural look
      let nearFeature = false;
      for (let dy = -2; dy <= 2 && !nearFeature; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const t = game.grid.getTerrain(tx + dx, ty + dy);
          if (t === 'forest' || t === 'water') {
            nearFeature = true;
            break;
          }
        }
      }
      if (!nearFeature && pRand() < 0.7) continue;
      const wx = (tx + 0.2 + pRand() * 0.6) * TILE_SIZE;
      const wy = (ty + 0.2 + pRand() * 0.6) * TILE_SIZE;
      const bush = !this.terrain.winter && pRand() >= 0.45;
      const prop = bush ? createBushMesh3D(0.7 + pRand() * 0.5) : createBoulderMesh3D(0.55 + pRand() * 0.6);
      if (bush && this.terrain.autumn) {
        // Autumn shrubs: rust and amber leaves instead of summer green
        this.autumnBushMats ??= [0xa8401c, 0xc9862c].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, flatShading: true }));
        prop.children.forEach((ch, i) => ((ch as THREE.Mesh).material = this.autumnBushMats![(i + Math.floor(pRand() * 2)) % 2]));
      }
      prop.position.set(wx, this.terrain.heightAt(wx, wy) - 1, wy);
      prop.rotation.y = pRand() * Math.PI * 2;
      scattered.add(prop);
    }
    // The props never move: bake them into one mesh per material (a handful of draw calls
    // instead of two or three per bush and boulder)
    scattered.updateMatrixWorld(true);
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
    scattered.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
      g.applyMatrix4(mesh.matrixWorld);
      mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material;
      if (!byMat.has(mat)) byMat.set(mat, []);
      byMat.get(mat)!.push(g);
    });
    for (const [mat, geos] of byMat) {
      const merged = mergeGeometries(geos);
      geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.envPropsGroup.add(mesh);
    }
    patchObjectFow(this.envPropsGroup);
  }

  /** Buildings sit on the lowest corner of their footprint so plinths never float. */
  private buildingBaseY(x: number, y: number, tileW: number, tileH: number): number {
    if (!this.terrain) return 0;
    const hw = (tileW * TILE_SIZE) / 2 - 4;
    const hh = (tileH * TILE_SIZE) / 2 - 4;
    return Math.min(
      this.terrain.heightAt(x, y),
      this.terrain.heightAt(x - hw, y - hh),
      this.terrain.heightAt(x + hw, y - hh),
      this.terrain.heightAt(x - hw, y + hh),
      this.terrain.heightAt(x + hw, y + hh)
    ) - 0.5;
  }

  /** Ground height for placing an object standing at (x, y) in simulation space. */
  /**
   * First frame only: draw, unseen, one of every unit and building the factions in this match can
   * field plus every projectile and area spell, so their shaders (and shadow-pass variants) and
   * model templates are built now instead of stalling the first fight. The real frame is drawn
   * right after, so only that one reaches the screen.
   */
  private warmUpShaders(game: RTSGame): void {
    this.warmedUp = true;
    const u0 = game.units[0];
    const b0 = game.buildings[0];
    if (!u0 && !b0) return;
    const factions = new Set<string>([...game.units, ...game.buildings].map((e) => e.faction));
    const items: THREE.Object3D[] = [];
    const rigs: THREE.Object3D[] = [];
    if (u0) {
      for (const [id, def] of Object.entries(UNITS)) {
        if (!factions.has(def.faction)) continue;
        try {
          const rig = createUnitRig3D({ ...u0, id: `warm_${id}`, defId: id, faction: def.faction });
          patchObjectFow(rig.root);
          items.push(rig.root);
          rigs.push(rig.root);
        } catch {
          /* skip a model that cannot be built here; it would be built on first sight as before */
        }
      }
    }
    if (b0) {
      for (const [id, def] of Object.entries(BUILDINGS)) {
        if (!factions.has(def.faction)) continue;
        for (const completed of [true, false]) {
          try {
            const rig = createBuildingRig3D({ ...b0, id: `warm_b_${id}_${completed}`, defId: id, faction: def.faction, completed, buildProgress: completed ? 1 : 0.4 });
            patchObjectFow(rig.root);
            items.push(rig.root);
            rigs.push(rig.root);
          } catch {
            /* as above */
          }
        }
      }
    }
    for (const t of ['arrow', 'spear', 'axe', 'bullet', 'fireball', 'frostbolt', 'lightning', 'holy', 'venom', 'boulder']) {
      items.push(projectileTemplate(t).clone());
    }
    for (const k of ['blizzard', 'earthquake', 'healing_ward', 'ward']) {
      const a = buildAreaEffectMesh(k, 60);
      patchObjectFow(a);
      items.push(a);
    }
    // Spread around the view centre so everything is in the view and shadow frustums
    const g = new THREE.Group();
    const cols = Math.ceil(Math.sqrt(items.length));
    items.forEach((o, i) => {
      const x = this.lastCamX + ((i % cols) - cols / 2) * 30;
      const z = this.lastCamY + (Math.floor(i / cols) - cols / 2) * 30;
      o.position.set(x, this.groundY(x, z) + 4, z);
      g.add(o);
    });
    this.scene.add(g);
    this.webgl.render(this.scene, this.camera);
    this.scene.remove(g);
    for (const r of rigs) releaseRig(r);
  }

  groundY(x: number, y: number): number {
    return this.terrain ? this.terrain.groundHeightAt(x, y) : 0;
  }

  renderFrame(
    game: RTSGame,
    cam: Camera3DState,
    overlayCtx: CanvasRenderingContext2D,
    fullW: number,
    fullH: number,
    overlays: RenderOverlays3D
  ): void {
    const now = performance.now();
    const dt = this.lastFrameMs ? Math.min(0.1, (now - this.lastFrameMs) / 1000) : 0.016;
    this.lastFrameMs = now;
    this.frameDt = dt;

    this.ensureMapBuilt(game);
    this.updateDawn(game);
    this.updateCamera(cam);
    this.fowField?.update(game.fog.grid, dt);
    this.terrain?.update(now / 1000);
    this.syncTrees(game);
    this.syncBuildings(game);
    this.syncUnits(game);
    this.syncLoot(game);
    this.syncProjectiles(game, dt);
    this.syncVfxParticles(game);
    this.syncAreaEffects(game, dt);
    this.syncShrines(game, dt);
    this.updateBolts(game, dt);
    this.updateFireworks(dt);
    this.footprints?.update(game.elapsedTime);
    // Step particles after every emitter so this frame's spawns are drawn right away
    this.particles.density = this.quality === 0 ? 0.5 : 1;
    this.particles.setViewport(this.webgl.domElement.height, this.camera.fov, 1);
    this.particles.update(dt);
    this.syncInteractiveMarkers(game, overlays);
    this.updateFallers(dt);
    this.updateRubble(dt);
    this.updateMotes(now / 1000);
    this.updateRain(now / 1000, dt);
    this.updateSnow(now / 1000);
    this.updateLeaves(now / 1000);
    this.updateFlock(dt, now / 1000);

    // 1. Render the 3D WebGL scene (fog of war only applies to this renderer, not 3D portraits)
    fowUniforms.uFowEnabled.value = 1;
    if (!this.warmedUp) this.warmUpShaders(game);
    this.webgl.render(this.scene, this.camera);
    fowUniforms.uFowEnabled.value = 0;

    // 2. Render crisp 2D screen-space HUD overlays (HP bars, hero badges, floating combat text, left/right drag boxes)
    this.render2DOverlay(overlayCtx, game, fullW, fullH, overlays);
  }

  private syncTrees(game: RTSGame): void {
    if (this.treeGame !== game || !this.treeField) {
      if (this.treeField) {
        this.scene.remove(this.treeField.group);
        this.treeField.dispose();
      }
      this.treeField = new TreeField(game, (x, y) => this.groundY(x, y));
      this.treeGame = game;
      this.scene.add(this.treeField.group);
    }
    for (const hit of this.treeField.update(game)) {
      // Dust and a shower of leaves (or snow) where the crown slams down, plus a woody thump
      const winter = game.map.biome === 'winter';
      const autumn = game.map.biome === 'autumn';
      const gy = hit.y + 3;
      this.particles.dust(hit.x, gy, hit.z, 26, winter ? 0xeef2f7 : 0xa48c66, 9);
      const n = this.particles.rate(24);
      for (let i = 0; i < n; i++) {
        const along = (Math.random() - 0.3) * 30;
        const color = winter
          ? 0xf8fafc
          : hit.variant === 0
            ? 0x2f5a35
            : autumn
              ? AUTUMN_CROWNS[Math.floor(Math.random() * AUTUMN_CROWNS.length)]
              : 0x5d8f32;
        this.particles.smoke.spawn({
          x: hit.x + hit.dx * along + (Math.random() - 0.5) * 14,
          y: gy + Math.random() * 10,
          z: hit.z + hit.dz * along + (Math.random() - 0.5) * 14,
          vx: (Math.random() - 0.5) * 40,
          vy: 20 + Math.random() * 34,
          vz: (Math.random() - 0.5) * 40,
          life: 1.1 + Math.random() * 0.8,
          size: winter ? 6 : 4.6,
          size1: winter ? 12 : 3.6,
          color,
          alpha: winter ? 0.6 : 0.95,
          gravity: winter ? -4 : 46,
          drag: 1.6,
        });
      }
      if (game.fog.isWorldVisible(hit.x, hit.z)) game.playSfx('timber');
    }
  }

  private syncBuildings(game: RTSGame): void {
    const aliveIds = new Set<string>();
    const glbVer = glbRegistry.getVersion();
    for (const b of game.buildings) {
      if (!b.alive) continue;
      aliveIds.add(b.id);
      let entry = this.buildingRigs.get(b.id);
      if (!entry || entry.defId !== b.defId || entry.rig.glbVersion !== glbVer) {
        if (entry) this.scene.remove(entry.rig.root);
        const rig = createBuildingRig3D(b);
        rig.root.position.set(b.x, this.buildingBaseY(b.x, b.y, b.tileW, b.tileH), b.y);
        patchObjectFow(rig.root);
        this.scene.add(rig.root);
        entry = { defId: b.defId, rig };
        this.buildingRigs.set(b.id, entry);
      }
      const rig = entry.rig;
      const visible = b.team === 0 || game.fog.isWorldExplored(b.x, b.y);
      rig.root.visible = visible;
      if (!visible) continue;

      rig.selectionRing.visible = game.selectedBuildingId === b.id;
      const buildY = b.completed ? 1 : 0.25 + 0.75 * b.buildProgress;
      rig.structure.scale.y = buildY;
      if (rig.scaffold) rig.scaffold.visible = !b.completed;
      if (rig.fireGlow) {
        rig.fireGlow.visible = b.completed && b.hp < b.maxHp * 0.5;
        if (rig.fireGlow.visible) {
          rig.fireGlow.scale.setScalar(0.85 + Math.sin(game.elapsedTime * 14 + b.x) * 0.25);
        }
      }
      // Battle damage: smoke that thickens as the building weakens, then roof fires with embers
      const dmgFrac = b.completed && b.maxHp > 0 ? 1 - b.hp / b.maxHp : 0;
      if (dmgFrac > 0.35 && this.frameDt > 0 && (b.team === 0 || game.fog.isWorldVisible(b.x, b.y))) {
        const pts = (rig.fireGlow?.userData.firePoints as number[][] | undefined) ?? [[0, 40, 0, 1]];
        const base = rig.root.position;
        const burning = dmgFrac > 0.5;
        for (let pi = 0; pi < pts.length; pi++) {
          // More fire points ignite as damage grows
          if (pi > 0 && dmgFrac < 0.5 + pi * 0.12) break;
          const [px, py, pz, ps] = pts[pi];
          const fx = base.x + px;
          const fy = base.y + py;
          const fz = base.z + pz;
          for (let k = this.particles.rate(this.frameDt * (dmgFrac - 0.25) * 9 * ps); k > 0; k--) {
            this.particles.smoke.spawn({ x: fx + (Math.random() - 0.5) * 8, y: fy + (burning ? 12 : 4), z: fz + (Math.random() - 0.5) * 8, vx: 10, vy: 24 + Math.random() * 16, vz: -5, life: 2.4 + Math.random(), size: 12 * ps, size1: (36 + dmgFrac * 30) * ps, color: dmgFrac > 0.65 ? 0x1c1917 : 0x44403c, color1: 0x8a847e, alpha: 0.62, drag: 0.7 });
          }
          if (!burning) continue;
          for (let k = this.particles.rate(this.frameDt * 30 * ps); k > 0; k--) {
            this.particles.glow.spawn({ x: fx + (Math.random() - 0.5) * 9 * ps, y: fy, z: fz + (Math.random() - 0.5) * 9 * ps, vx: 3, vy: 22 + Math.random() * 22, life: 0.4 + Math.random() * 0.3, size: (9 + Math.random() * 7) * ps, size1: 2, color: 0xffb54d, color1: 0xb91c1c, alpha: 0.72 });
          }
          for (let k = this.particles.rate(this.frameDt * 4 * ps); k > 0; k--) {
            this.particles.glow.spawn({ x: fx, y: fy + 6, z: fz, vx: (Math.random() - 0.5) * 30, vy: 40 + Math.random() * 40, vz: (Math.random() - 0.5) * 30, life: 0.9 + Math.random() * 0.6, size: 2, size1: 0.6, color: 0xfde68a, color1: 0xea580c, drag: 0.5 });
          }
        }
      }
      if (rig.banner) {
        rig.banner.rotation.y = Math.sin(game.elapsedTime * 3.2 + b.x) * 0.22;
      }
      if (rig.glowOrb) {
        rig.glowOrb.rotation.y = game.elapsedTime * 1.8;
        rig.glowOrb.position.y += Math.sin(game.elapsedTime * 3.5) * 0.08;
      }
    }

    for (const [id, entry] of this.buildingRigs.entries()) {
      if (!aliveIds.has(id)) {
        entry.rig.selectionRing.visible = false;
        this.retire(entry.rig.root, true);
        this.buildingRigs.delete(id);
      }
    }
  }

  private syncUnits(game: RTSGame): void {
    const aliveIds = new Set<string>();
    const t = game.elapsedTime;

    const glbVer = glbRegistry.getVersion();
    let nBlobs = 0;
    for (const u of game.units) {
      if (!u.alive) continue;
      aliveIds.add(u.id);
      let rig = this.unitRigs.get(u.id);
      if (!rig || rig.glbVersion !== glbVer) {
        if (rig) this.dropRoot(rig.root);
        rig = createUnitRig3D(u);
        patchObjectFow(rig.root);
        this.scene.add(rig.root);
        this.unitRigs.set(u.id, rig);
      }

      const hiddenEnemy =
        u.team !== 0 && (!game.fog.isWorldVisible(u.x, u.y) || u.buffs.some((b) => b.invisible));
      rig.root.visible = !hiddenEnemy;
      if (hiddenEnemy) continue;

      rig.root.position.set(u.x, this.groundY(u.x, u.y), u.y);
      if (rig.blob) this.placeBlob(nBlobs++, rig.root.position, rig.blob);
      // In Three.js our character faces +Z, while simulation facing 0 is +X -> yaw = Math.PI/2 - facing
      rig.body.rotation.y = Math.PI / 2 - u.facing;
      // Flinch back for a moment when struck
      const sinceHit = t - u.lastHitTime;
      rig.body.rotation.order = 'YXZ';
      rig.body.rotation.x = sinceHit >= 0 && sinceHit < 0.2 ? -0.22 * (1 - sinceHit / 0.2) : 0;

      const moving = Math.hypot(u.vx, u.vy) > 6;
      const walkCycle = Math.sin(u.animTimer * 1.6);
      // Tracks in the snow, and kicked-up dust (or snow) under galloping hooves and paws
      if (moving && !rig.isFlying) {
        const big = !!rig.legBL;
        this.footprints?.step(u.id, u.x, u.y, rig.root.position.y, u.facing, big ? 1.35 : u.isHero ? 1.15 : 1, t);
        if (big && this.frameDt > 0 && Math.random() < this.frameDt * 6) {
          const winter = !!this.footprints;
          this.particles.smoke.spawn({ x: u.x - Math.cos(u.facing) * 10 + (Math.random() - 0.5) * 8, y: rig.root.position.y + 3, z: u.y - Math.sin(u.facing) * 10 + (Math.random() - 0.5) * 8, vx: -Math.cos(u.facing) * 12, vy: 10 + Math.random() * 8, vz: -Math.sin(u.facing) * 12, life: 0.7 + Math.random() * 0.3, size: 6, size1: 15, color: winter ? 0xf1f5f9 : 0xb8a07a, alpha: winter ? 0.45 : 0.28, drag: 0.5 });
        }
      }
      // Workers swing their tool while chopping or building: slow lift, fast strike
      const ot = u.order.type;
      const working = !moving && (((ot === 'gatherLumber' || ot === 'gatherGold') && u.harvestTimer > 0) || ot === 'build' || ot === 'repair');
      const seed = u.x * 0.013 + u.y * 0.007;
      let workSwing: number | null = null;
      let mineAt: { x: number; y: number } | undefined;
      if (working && u.order.type === 'gatherGold') {
        // Face the rock face while mining
        const mid = u.order.targetEntityId;
        mineAt = game.buildings.find((bb) => bb.id === mid);
        if (mineAt) rig.body.rotation.y = Math.PI / 2 - Math.atan2(mineAt.y - u.y, mineAt.x - u.x);
      }
      if (working) {
        const phase = (((t + seed) / 0.85) % 1 + 1) % 1;
        if (phase < 0.62) {
          const e = phase / 0.62;
          workSwing = -0.5 - 2.2 * (e * e * (3 - 2 * e));
        } else {
          workSwing = -2.7 + 2.2 * Math.min(1, ((phase - 0.62) / 0.38) * 1.6);
        }
        const prev = this.workPhase.get(u.id) ?? phase;
        this.workPhase.set(u.id, phase);
        // The tool lands: chips from the trunk, sawdust at the scaffold
        if (prev < 0.84 && phase >= 0.84 && this.frameDt > 0 && mineAt) {
          const a0 = Math.atan2(mineAt.y - u.y, mineAt.x - u.x);
          const sx = u.x + Math.cos(a0) * 22;
          const sz = u.y + Math.sin(a0) * 22;
          const sy = rig.root.position.y + 8;
          for (let k = 0; k < 4; k++) {
            const a = a0 + Math.PI + (Math.random() - 0.5) * 2.4;
            const sp = 40 + Math.random() * 50;
            this.particles.glow.spawn({ x: sx, y: sy, z: sz, vx: Math.cos(a) * sp, vy: 40 + Math.random() * 50, vz: Math.sin(a) * sp, life: 0.3 + Math.random() * 0.2, size: 2.4, size1: 0.8, color: 0xfff3c4, color1: 0xf59e0b, gravity: 260 });
          }
          this.particles.smoke.spawn({ x: sx, y: sy, z: sz, vy: 8, life: 0.5, size: 5, size1: 11, color: 0xa8a29e, alpha: 0.35 });
        } else if (prev < 0.84 && phase >= 0.84 && this.frameDt > 0) {
          const order = u.order;
          const tree = order.type === 'gatherLumber' ? game.trees.find((tr) => tr.id === order.targetTreeId) : undefined;
          const reach = tree ? Math.max(10, Math.hypot(tree.x - u.x, tree.y - u.y) - 10) : 18;
          const cx = u.x + Math.cos(u.facing) * reach;
          const cz = u.y + Math.sin(u.facing) * reach;
          const cy = rig.root.position.y + (tree ? 10 : 6);
          const n = tree ? 4 : 2;
          for (let k = 0; k < n; k++) {
            const a = u.facing + Math.PI + (Math.random() - 0.5) * 2.2;
            const sp = 30 + Math.random() * 40;
            this.particles.smoke.spawn({ x: cx, y: cy, z: cz, vx: Math.cos(a) * sp, vy: 50 + Math.random() * 50, vz: Math.sin(a) * sp, life: 0.55 + Math.random() * 0.3, size: 3 + Math.random() * 1.6, color: Math.random() < 0.5 ? 0xd6b27a : 0xa47148, alpha: 1, gravity: 260 });
          }
          if (!tree) this.particles.smoke.spawn({ x: cx, y: cy, z: cz, vy: 10, life: 0.6, size: 5, size1: 12, color: 0xc8b48c, alpha: 0.4 });
        }
      } else if (this.workPhase.has(u.id)) {
        this.workPhase.delete(u.id);
      }
      if (rig.legL && rig.legR) {
        rig.legL.rotation.x = moving ? walkCycle * 0.65 : 0;
        rig.legR.rotation.x = moving ? -walkCycle * 0.65 : 0;
        if (rig.legBR) rig.legBR.rotation.x = rig.legL.rotation.x;
        if (rig.legBL) rig.legBL.rotation.x = rig.legR.rotation.x;
      }
      if (rig.armL) {
        rig.armL.rotation.x = moving ? -walkCycle * 0.45 : workSwing !== null ? workSwing * 0.35 : Math.sin(t * 1.9 + seed + 1.3) * 0.04;
      }
      const ranged = !!getUnitDef(u.defId).projectileType;
      if (rig.armR && u.defId === 'demolisher') {
        // Catapult: one heave up and over the front per shot, arm at rest otherwise
        const p = u.attackAnimTimer > 0 ? 1 - u.attackAnimTimer / 0.25 : 0;
        rig.armR.rotation.x = -2.4 * Math.sin(p * Math.PI);
      } else if (rig.armR) {
        if (u.attackAnimTimer > 0 && ranged) {
          // Shooters and casters level their weapon at the target and kick back on release
          rig.armR.rotation.x = -1.25 + (u.attackAnimTimer / 0.25) * 0.4;
        } else if (u.attackAnimTimer > 0) {
          rig.armR.rotation.x = -1.6 + Math.sin(u.attackAnimTimer * 24) * 1.4;
        } else if (workSwing !== null) {
          rig.armR.rotation.x = workSwing;
        } else {
          // Idle: arms hang with a slow breathing sway
          rig.armR.rotation.x = moving ? walkCycle * 0.45 : -0.12 + Math.sin(t * 1.9 + seed) * 0.05;
        }
      }
      if (rig.slashArc) {
        rig.slashArc.visible = u.attackAnimTimer > 0 && !ranged;
        if (u.attackAnimTimer > 0) {
          rig.slashArc.rotation.z = (0.25 - u.attackAnimTimer) * 14;
        }
      }
      if (rig.cape) {
        rig.cape.rotation.x = 0.14 + (moving ? 0.25 : 0.04) + Math.sin(t * 4.5 + u.x) * 0.08;
      }
      if (rig.wingL && rig.wingR) {
        const flap = Math.sin(t * 11 + u.x) * 0.55;
        rig.wingL.rotation.z = flap;
        rig.wingR.rotation.z = -flap;
        rig.body.position.y = Math.sin(t * 4 + u.y) * 3.5;
      } else {
        rig.body.position.y = moving ? Math.abs(walkCycle) * 2.2 : Math.sin(t * 1.9 + seed) * 0.35;
      }
      if (rig.orb) {
        rig.orb.rotation.y = t * 2.6;
      }

      rig.selectionRing.visible = game.selectedUnitIds.has(u.id);
      if (rig.heroHalo) {
        rig.heroHalo.rotation.z = t * 0.8;
      }
      if (rig.carryGold) rig.carryGold.visible = u.carryAmount > 0 && u.carryType === 'gold';
      if (rig.carryWood) rig.carryWood.visible = u.carryAmount > 0 && u.carryType === 'lumber';
      if (rig.shieldBubble) rig.shieldBubble.visible = u.buffs.some((b) => b.invulnerable);
      if (rig.bladestormRing) {
        const bs = u.buffs.some((b) => b.bladestorm);
        rig.bladestormRing.visible = bs;
        if (bs) rig.bladestormRing.rotation.y = t * 14;
      }
    }

    if (this.blobs) {
      this.blobs.count = nBlobs;
      this.blobs.instanceMatrix.needsUpdate = true;
    }

    for (const [id, rig] of this.unitRigs.entries()) {
      if (!aliveIds.has(id)) {
        const dead = game.units.find((u) => u.id === id);
        // Expired summons/illusions vanish in their puff of smoke instead of falling
        if (dead && dead.summonLifetime !== undefined && dead.summonLifetime <= 0) this.dropRoot(rig.root);
        else {
          rig.selectionRing.visible = false;
          if (rig.heroHalo) rig.heroHalo.visible = false;
          this.retire(rig.root, false);
        }
        this.unitRigs.delete(id);
        this.workPhase.delete(id);
        this.footprints?.forget(id);
      }
    }
  }

  /**
   * Every ground unit's soft contact shadow, drawn as one instanced mesh: the per-rig blob is kept only
   * as the template for its size (and hidden).
   */
  private placeBlob(i: number, pos: THREE.Vector3, blob: THREE.Mesh): void {
    blob.visible = false;
    if (!this.blobs || i >= this.blobs.instanceMatrix.count) {
      const cap = Math.max(256, (this.blobs?.instanceMatrix.count ?? 0) * 2);
      const prev = this.blobs;
      const mesh = new THREE.InstancedMesh(blob.geometry, blob.material, cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (prev) {
        mesh.instanceMatrix.array.set(prev.instanceMatrix.array);
        this.scene.remove(prev);
        prev.dispose();
      }
      // Instances move every frame, so the cached bounds would be stale
      mesh.frustumCulled = false;
      mesh.renderOrder = -1;
      this.scene.add(mesh);
      this.blobs = mesh;
    }
    this.blobPos.set(pos.x, pos.y + blob.position.y, pos.z);
    this.blobMat.compose(this.blobPos, this.blobQuat, blob.scale);
    this.blobs.setMatrixAt(i, this.blobMat);
  }

  /** Take a unit or building model out of the scene and free its per-instance GPU data. */
  private dropRoot(root: THREE.Object3D): void {
    this.scene.remove(root);
    releaseRig(root);
  }

  private retire(root: THREE.Object3D, building: boolean): void {
    if (!root.visible) {
      this.dropRoot(root);
      return;
    }
    root.rotation.order = 'YXZ';
    if (building) {
      this.tmpBox.setFromObject(root);
      const r = Math.max(18, Math.min(90, (this.tmpBox.max.x - this.tmpBox.min.x + this.tmpBox.max.z - this.tmpBox.min.z) / 4));
      this.spawnRubble(root.position.x, root.position.z, r);
    }
    this.fallers.push({
      root,
      t: 0,
      dur: building ? 1.5 : 1.25,
      building,
      x0: root.position.x,
      y0: root.position.y,
      ground: this.groundY(root.position.x, root.position.z),
      tilt: Math.random() < 0.5 ? -1 : 1,
      drop: building ? Math.max(60, this.tmpBox.setFromObject(root).max.y - root.position.y) : 14,
    });
    if (this.fallers.length > 48) this.dropRoot(this.fallers.shift()!.root);
  }

  private spawnRubble(x: number, z: number, radius: number): void {
    if (!this.rubbleGeo) {
      const std = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.95, flatShading: true });
      this.rubbleGeo = {
        stone: new THREE.DodecahedronGeometry(1, 0),
        plank: new THREE.BoxGeometry(1, 1, 1),
        mats: [std(0x6b6358), std(0x575049), std(0x8a7d6c), std(0x3b2f25), std(0x5a4330)],
        scorch: makeScorchTexture(),
      };
    }
    const geo = this.rubbleGeo;
    const group = new THREE.Group();
    group.position.set(x, this.groundY(x, z), z);
    const disc = new THREE.MeshBasicMaterial({ map: geo.scorch, transparent: true, opacity: 0.9, depthWrite: false });
    const scorch = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2.6, radius * 2.6), disc);
    scorch.rotation.x = -Math.PI / 2;
    scorch.rotation.z = Math.random() * Math.PI * 2;
    scorch.position.y = 0.8;
    scorch.renderOrder = 1;
    group.add(scorch);
    const n = 10 + Math.floor(radius / 8);
    for (let i = 0; i < n; i++) {
      const plank = i % 4 === 3;
      const m = new THREE.Mesh(plank ? geo.plank : geo.stone, geo.mats[plank ? 3 + (i % 2) : i % 3]);
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * radius * 0.8;
      const sz = radius * (i < 3 ? 0.16 + Math.random() * 0.08 : 0.07 + Math.random() * 0.09);
      if (plank) m.scale.set(radius * (0.35 + Math.random() * 0.3), sz * 0.35, sz * 0.6);
      else m.scale.set(sz, sz * 0.65, sz);
      m.position.set(Math.cos(a) * d, sz * 0.3, Math.sin(a) * d);
      m.rotation.set(Math.random() * 0.6, Math.random() * Math.PI * 2, Math.random() * 0.6);
      m.castShadow = true;
      group.add(m);
    }
    patchObjectFow(group);
    this.scene.add(group);
    this.rubble.push({ group, t: 0, disc });
    if (this.rubble.length > 24) this.disposeRubble(this.rubble.shift()!);
  }

  private disposeRubble(r: { group: THREE.Group; disc: THREE.MeshBasicMaterial }): void {
    this.scene.remove(r.group);
    r.disc.dispose();
    (r.group.children[0] as THREE.Mesh).geometry.dispose();
  }

  private updateRubble(dt: number): void {
    const LIFE = 70;
    for (let i = this.rubble.length - 1; i >= 0; i--) {
      const r = this.rubble[i];
      r.t += dt;
      // Rises out of the dust as the building finishes falling
      if (r.t < 1.4) r.group.scale.setScalar(0.35 + 0.65 * (r.t / 1.4));
      else if (r.group.scale.x !== 1) r.group.scale.setScalar(1);
      const fade = (r.t - (LIFE - 6)) / 6;
      if (fade > 0) {
        r.disc.opacity = 0.9 * Math.max(0, 1 - fade);
        for (let c = 1; c < r.group.children.length; c++) r.group.children[c].position.y -= dt * 3;
      }
      if (r.t >= LIFE) {
        this.disposeRubble(r);
        this.rubble.splice(i, 1);
      }
    }
  }

  private updateFallers(dt: number): void {
    for (let i = this.fallers.length - 1; i >= 0; i--) {
      const f = this.fallers[i];
      f.t += dt;
      const k = Math.min(1, f.t / f.dur);
      if (f.building) {
        // Shudder, lean, then crumble down into the dust cloud
        const e = k * k;
        f.root.position.y = f.y0 - f.drop * e;
        f.root.position.x = f.x0 + Math.sin(f.t * 55) * 1.6 * (1 - k);
        f.root.rotation.z = f.tilt * 0.1 * Math.sin(k * Math.PI * 0.5);
      } else {
        // Topple over along the facing, drop out of the sky if flying, then sink away
        const fall = Math.min(1, f.t / 0.34);
        f.root.rotation.x = f.tilt * (Math.PI / 2) * (1 - (1 - fall) * (1 - fall));
        const sink = Math.max(0, (f.t - 0.7) / (f.dur - 0.7));
        f.root.position.y = f.ground + (f.y0 - f.ground) * (1 - fall * fall) - f.drop * sink;
      }
      if (k >= 1) {
        this.dropRoot(f.root);
        this.fallers.splice(i, 1);
      }
    }
  }

  private syncLoot(game: RTSGame): void {
    const aliveIds = new Set<string>();
    for (const gi of game.groundItems) {
      aliveIds.add(gi.id);
      let g = this.lootMeshes.get(gi.id);
      if (!g) {
        g = new THREE.Group();
        const chest = new THREE.Mesh(
          new THREE.BoxGeometry(12, 9, 9),
          new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.6 })
        );
        chest.position.y = 5;
        const band = new THREE.Mesh(
          new THREE.BoxGeometry(12.6, 2.5, 9.6),
          new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.8, roughness: 0.25 })
        );
        band.position.y = 6;
        const halo = new THREE.Mesh(
          new THREE.RingGeometry(10, 14, 20),
          new THREE.MeshBasicMaterial({ color: 0xc084fc, side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
        );
        halo.rotation.x = -Math.PI / 2;
        halo.position.y = 1.2;
        g.add(chest, band, halo);
        patchObjectFow(g);
        this.scene.add(g);
        this.lootMeshes.set(gi.id, g);
      }
      g.visible = game.fog.isWorldExplored(gi.x, gi.y);
      g.position.set(gi.x, this.groundY(gi.x, gi.y) + Math.sin(game.elapsedTime * 4 + gi.x) * 2.5, gi.y);
      g.rotation.y = game.elapsedTime * 1.4;
    }
    for (const [id, g] of this.lootMeshes.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(g);
        this.lootMeshes.delete(id);
      }
    }
  }

  private syncProjectiles(game: RTSGame, dt: number): void {
    const aliveIds = new Set<string>();
    for (const p of game.projectiles) {
      if (!p.alive) continue;
      aliveIds.add(p.id);
      let vis = this.projectileVis.get(p.id);
      const t = Math.min(1, p.progress);
      if (!vis) {
        // Launch height: tower tops and flyers fire from up high, everyone else from the chest
        const srcB = game.buildings.find((b) => b.id === p.sourceId);
        const srcU = srcB ? null : game.units.find((u) => u.id === p.sourceId);
        const h0 = srcB ? 46 : srcU && getUnitDef(srcU.defId).isFlying ? 42 : 15;
        const tgt = p.targetId ? game.units.find((u) => u.id === p.targetId) : null;
        const h1 = p.type === 'boulder' ? 5 : tgt && getUnitDef(tgt.defId).isFlying ? 40 : 12;
        const obj = projectileTemplate(p.type).clone();
        obj.position.set(p.startX, this.groundY(p.startX, p.startY) + h0, p.startY);
        this.scene.add(obj);
        vis = { obj, type: p.type, h0, h1, spin: 0, lastX: p.startX, lastY: p.startY };
        this.projectileVis.set(p.id, vis);
        if (p.type === 'bullet' && game.fog.isWorldVisible(p.startX, p.startY)) {
          const dx = p.targetX - p.startX;
          const dz = p.targetY - p.startY;
          const d = Math.hypot(dx, dz) || 1;
          this.particles.muzzle(p.startX + (dx / d) * 8, obj.position.y, p.startY + (dz / d) * 8, dx / d, dz / d);
        }
      }
      const flat = p.type === 'bullet' || p.type === 'lightning';
      const arc = Math.sin(t * Math.PI) * (flat ? 4 : p.arcHeight + 16);
      const h = vis.h0 + (vis.h1 - vis.h0) * t + arc;
      const prev = vis.obj.position;
      const nx = p.x;
      const ny = this.groundY(p.x, p.y) + h;
      const nz = p.y;
      const dx = nx - prev.x;
      const dy = ny - prev.y;
      const dz = nz - prev.z;
      if (dx * dx + dy * dy + dz * dz > 0.0004) {
        this.tmpVec3.set(nx + dx, ny + dy, nz + dz);
        vis.obj.position.set(nx, ny, nz);
        vis.obj.lookAt(this.tmpVec3);
      }
      vis.lastX = p.x;
      vis.lastY = p.y;
      // Tumbling rocks and axes
      if (p.type === 'boulder' || p.type === 'axe') {
        vis.spin += dt * (p.type === 'axe' ? 22 : 5);
        vis.obj.rotateX(vis.spin);
      }
      const seen = game.fog.isWorldVisible(p.x, p.y);
      vis.obj.visible = seen;
      if (seen && dt > 0) this.particles.trail(p.type, nx, ny, nz, dt);
    }
    for (const [id, vis] of this.projectileVis.entries()) {
      if (aliveIds.has(id)) continue;
      this.scene.remove(vis.obj);
      this.projectileVis.delete(id);
      if (!game.fog.isWorldVisible(vis.lastX, vis.lastY)) continue;
      const gy = this.groundY(vis.lastX, vis.lastY);
      const y = vis.type === 'boulder' ? gy + 4 : Math.max(gy + 4, vis.obj.position.y);
      this.particles.impact(vis.type, vis.lastX, y, vis.lastY);
    }
  }

  private fireworks: { x: number; y: number; delay: number; color: number }[] = [];

  /** Victory fireworks over the final ruin: a staggered volley of bursts in gold and team blue. */
  celebrate(x: number, y: number): void {
    const colors = [0xfacc15, 0x60a5fa, 0xfde68a, 0xf472b6, 0x4ade80, 0xfacc15, 0xffffff, 0x60a5fa];
    for (let i = 0; i < 9; i++) {
      this.fireworks.push({ x: x + (Math.random() - 0.5) * 220, y: y + (Math.random() - 0.5) * 160, delay: 0.35 + i * 0.28 + Math.random() * 0.15, color: colors[i % colors.length] });
    }
  }

  private updateFireworks(dt: number): void {
    for (let i = this.fireworks.length - 1; i >= 0; i--) {
      const f = this.fireworks[i];
      f.delay -= dt;
      if (f.delay > 0) continue;
      this.fireworks.splice(i, 1);
      const gy = this.groundY(f.x, f.y) + 130 + Math.random() * 60;
      for (let k = 0; k < 64; k++) {
        // Even spread over a sphere
        const u = Math.random() * 2 - 1;
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(1 - u * u);
        const sp = 70 + Math.random() * 25;
        this.particles.glow.spawn({ x: f.x, y: gy, z: f.y, vx: Math.cos(a) * r * sp, vy: u * sp + 10, vz: Math.sin(a) * r * sp, life: 1.1 + Math.random() * 0.5, size: 6.5, size1: 1.5, color: f.color, color1: 0x7c2d12, gravity: 45, drag: 0.35 });
      }
      this.particles.glow.spawn({ x: f.x, y: gy, z: f.y, life: 0.3, size: 70, size1: 30, color: f.color, alpha: 0.45 });
    }
  }

  /** Live chain-lightning arcs: re-jagged every frame so they crackle. */
  private updateBolts(game: RTSGame, dt: number): void {
    if (dt <= 0) return;
    for (const v of game.vfx) {
      if (v.kind !== 'bolt' || v.x2 === undefined || v.y2 === undefined || v.age >= v.maxAge) continue;
      if (!game.fog.isWorldVisible(v.x, v.y) && !game.fog.isWorldVisible(v.x2, v.y2)) continue;
      const fade = 1 - v.age / v.maxAge;
      this.particles.bolt(v.x, this.groundY(v.x, v.y) + 18, v.y, v.x2, this.groundY(v.x2, v.y2) + 16, v.y2, fade, dt);
    }
  }

  /** Turn new gameplay VFX events into 3D particle bursts (fire, dust, sparkles, ice). */
  private syncVfxParticles(game: RTSGame): void {
    for (const v of game.vfx) {
      if (this.seenVfx.has(v)) continue;
      this.seenVfx.add(v);
      if (v.age > 0.25 || !game.fog.isWorldVisible(v.x, v.y)) continue;
      const gy = this.groundY(v.x, v.y);
      const col = parseInt(v.color.slice(1, 7), 16) || 0xffffff;
      switch (v.kind) {
        case 'explosion':
          // Catapult splash already bursts from the projectile impact
          if (v.color === '#f59e0b') break;
          if (v.color === '#38bdf8') this.particles.impact('lightning', v.x, gy + 10, v.y);
          else this.particles.fireBurst(v.x, gy + 6, v.y, Math.min(1.8, Math.max(0.5, v.size / 70)));
          break;
        case 'smoke':
          this.particles.dust(v.x, gy, v.y, v.size, col === 0xe2e8f0 ? 0xe2e8f0 : col === 0xfb923c ? 0xfdba74 : 0x9a948d, v.size >= 50 ? 14 : 6);
          break;
        case 'heal':
          this.particles.sparkle(v.x, gy + 10, v.y, 0xffffff, col, Math.min(26, 6 + v.size * 0.35), Math.min(60, v.size * 0.5));
          break;
        case 'ice':
          this.particles.frost(v.x, gy, v.y, v.size);
          break;
        case 'slash':
          this.particles.sparkle(v.x, gy + 14, v.y, 0xfffbeb, 0xf59e0b, 3, 4);
          break;
        case 'levelup':
          // Golden pillar of motes spiralling up around the hero
          for (let k = 0; k < 3; k++) this.particles.sparkle(v.x, gy + 6 + k * 14, v.y, 0xfffbeb, 0xfacc15, 12, 16);
          this.particles.glow.spawn({ x: v.x, y: gy + 20, z: v.y, life: 0.5, size: 50, size1: 70, color: 0xfde68a, alpha: 0.35 });
          break;
        case 'gold':
          // Coin glints on gold drop-off (lumber drop-offs use the green colour and get no glint)
          if (v.color === '#fbbf24') this.particles.sparkle(v.x, gy + 26, v.y, 0xfffbeb, 0xf59e0b, 4, 6);
          break;
        default:
          break;
      }
    }
  }

  /** Shrine capture rings: the holder's colour on the rim, an arc for capture progress, a tinted star shard. */
  private shrineFx = new Map<string, { ring: THREE.Mesh; arc: THREE.Mesh; prog: number; shard?: THREE.MeshStandardMaterial }>();
  private syncShrines(game: RTSGame, dt: number): void {
    if (!game.shrines.length) return;
    const R = (game.map.rules?.shrines?.radiusTiles ?? 4) * TILE_SIZE;
    const t = game.elapsedTime;
    for (const s of game.shrines) {
      let fx = this.shrineFx.get(s.id);
      if (!fx) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(R - 3, R, 72),
          new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide })
        );
        ring.rotation.x = -Math.PI / 2;
        const arc = new THREE.Mesh(
          new THREE.RingGeometry(R - 10, R - 4, 72, 1, 0, 0.001),
          new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide })
        );
        arc.rotation.x = -Math.PI / 2;
        const gy = this.groundY(s.x, s.y) + 1.6;
        ring.position.set(s.x, gy, s.y);
        arc.position.set(s.x, gy + 0.2, s.y);
        ring.renderOrder = arc.renderOrder = 2;
        this.scene.add(ring, arc);
        fx = { ring, arc, prog: 0 };
        this.shrineFx.set(s.id, fx);
      }
      // Give the shard its own material once the building rig exists
      if (!fx.shard) {
        const b = game.buildings.find((bb) => bb.alive && bb.defId === 'star_shrine' && Math.abs(bb.x - s.x) < 20 && Math.abs(bb.y - s.y) < 20);
        const glow = b ? (this.buildingRigs.get(b.id)?.rig.glowOrb as THREE.Mesh | undefined) : undefined;
        if (glow?.material) {
          fx.shard = (glow.material as THREE.MeshStandardMaterial).clone();
          glow.material = fx.shard;
        }
      }
      const seen = game.fog.isWorldExplored(s.x, s.y);
      fx.ring.visible = fx.arc.visible = seen;
      if (!seen) continue;
      const hex = s.owner === 0 ? 0x60a5fa : s.owner === 1 ? 0xef4444 : 0xe2e8f0;
      const ringMat = fx.ring.material as THREE.MeshBasicMaterial;
      if (s.contested) {
        const k = 0.5 + 0.5 * Math.sin(t * 10);
        ringMat.color.setHex(0xfbbf24);
        ringMat.opacity = 0.45 + 0.4 * k;
      } else {
        ringMat.color.setHex(hex);
        ringMat.opacity = 0.42 + 0.12 * Math.sin(t * 2.2);
      }
      if (fx.shard) {
        fx.shard.color.setHex(hex);
        fx.shard.emissive.setHex(s.owner === 0 ? 0x2563eb : s.owner === 1 ? 0xdc2626 : 0xcbd5e1);
        fx.shard.emissiveIntensity = 0.9 + 0.35 * Math.sin(t * 3);
      }
      // Capture arc: grows from 12 o'clock toward the side that is winning
      const p = s.progress;
      const showArc = Math.abs(p) > 0.01 && Math.abs(p) < 0.999;
      fx.arc.visible = showArc || (s.owner === -1 && Math.abs(p) > 0.01);
      if (Math.abs(p - fx.prog) > 0.008) {
        fx.prog = p;
        fx.arc.geometry.dispose();
        fx.arc.geometry = new THREE.RingGeometry(R - 10, R - 4, 72, 1, Math.PI / 2, -p * Math.PI * 2);
        (fx.arc.material as THREE.MeshBasicMaterial).color.setHex(p > 0 ? 0x60a5fa : 0xef4444);
        // Motes rise from the dais while a capture is under way
        if (dt > 0 && game.fog.isWorldVisible(s.x, s.y)) {
          const gy = this.groundY(s.x, s.y);
          for (let k = this.particles.rate(dt * 18); k > 0; k--) {
            const a = Math.random() * Math.PI * 2;
            const rr = Math.random() * R * 0.8;
            this.particles.glow.spawn({ x: s.x + Math.cos(a) * rr, y: gy + 4, z: s.y + Math.sin(a) * rr, vy: 30 + Math.random() * 30, life: 0.9 + Math.random() * 0.5, size: 3, size1: 0.8, color: p > 0 ? 0x93c5fd : 0xfca5a5, drag: 0.4 });
          }
        }
      }
    }
  }

  private syncAreaEffects(game: RTSGame, dt: number): void {
    const aliveIds = new Set<string>();
    for (const ae of game.areaEffects) {
      aliveIds.add(ae.id);
      let g = this.areaMeshes.get(ae.id);
      if (!g) {
        g = buildAreaEffectMesh(ae.kind, ae.radius);
        patchObjectFow(g);
        this.scene.add(g);
        this.areaMeshes.set(ae.id, g);
      }
      const gy = this.groundY(ae.x, ae.y);
      g.position.set(ae.x, gy, ae.y);
      const spin = g.getObjectByName('spin');
      if (spin && ae.kind !== 'earthquake') spin.rotation.y = game.elapsedTime * 1.2;
      const pulse = g.getObjectByName('pulse');
      if (pulse) {
        const k = 0.92 + Math.sin(game.elapsedTime * 5) * 0.08;
        pulse.scale.set(k, k, 1);
      }
      if (ae.kind === 'dragonfire') {
        // Fill grows over the telegraph, then the scorched disc glows orange and fades
        const fill = g.getObjectByName('fill') as THREE.Mesh | undefined;
        const burn = 0.7;
        const landed = ae.duration < burn;
        const p = landed ? 1 : Math.min(1, (ae.maxDuration - ae.duration) / Math.max(0.1, ae.maxDuration - burn));
        if (fill) {
          fill.scale.set(Math.max(0.01, p), Math.max(0.01, p), 1);
          const mat = fill.material as THREE.MeshBasicMaterial;
          mat.color.setHex(landed ? 0xf97316 : 0xdc2626);
          mat.opacity = landed ? 0.7 * (ae.duration / burn) : 0.25 + p * 0.25;
        }
        if (pulse) {
          const k = 1 + Math.sin(game.elapsedTime * (10 + p * 14)) * 0.04;
          pulse.scale.set(k, k, 1);
          pulse.visible = !landed;
        }
      }
      if (dt > 0 && game.fog.isWorldVisible(ae.x, ae.y)) this.particles.areaTick(ae.kind, ae.x, gy, ae.y, ae.radius, dt);
    }
    for (const [id, g] of this.areaMeshes.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(g);
        g.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            m.geometry.dispose();
            (m.material as THREE.Material).dispose();
          }
        });
        this.areaMeshes.delete(id);
      }
    }
  }

  private ensureGhostModel(defId: string, tileW: number, tileH: number, faction: string): THREE.Object3D | null {
    if (this.ghostModel?.defId === defId) return this.ghostModel.root;
    if (this.ghostModel) this.scene.remove(this.ghostModel.root);
    this.ghostModel = null;
    try {
      const dummy = makeDummyBuilding(defId);
      dummy.team = 0;
      dummy.faction = faction === 'orc' ? 'orc' : 'human';
      dummy.tileW = tileW;
      dummy.tileH = tileH;
      const rig = createBuildingRig3D(dummy);
      rig.selectionRing.visible = false;
      if (rig.scaffold) rig.scaffold.visible = false;
      if (rig.fireGlow) rig.fireGlow.visible = false;
      rig.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.material = this.ghostMat;
          m.castShadow = false;
          m.receiveShadow = false;
        }
      });
      rig.root.renderOrder = 8;
      this.scene.add(rig.root);
      this.ghostModel = { defId, root: rig.root };
      return rig.root;
    } catch {
      return null;
    }
  }

  private syncInteractiveMarkers(game: RTSGame, overlays: RenderOverlays3D): void {
    // Build Ghost
    if (overlays.buildGhost) {
      const def = BUILDINGS[overlays.buildGhost.defId];
      if (def) {
        const bw = def.tileW * TILE_SIZE;
        const bd = def.tileH * TILE_SIZE;
        const valid = overlays.buildGhost.valid;
        // Flat footprint on the ground plus the building itself as a see-through preview
        this.buildGhostMesh.visible = true;
        this.buildGhostMesh.scale.set(bw, 0.12, bd);
        const gx = (overlays.buildGhost.tileX + def.tileW / 2) * TILE_SIZE;
        const gz = (overlays.buildGhost.tileY + def.tileH / 2) * TILE_SIZE;
        const gy = this.groundY(gx, gz);
        this.buildGhostMesh.position.set(gx, gy + 1.5, gz);
        (this.buildGhostMesh.material as THREE.MeshBasicMaterial).color.setHex(valid ? 0x4ade80 : 0xef4444);
        const model = this.ensureGhostModel(overlays.buildGhost.defId, def.tileW, def.tileH, def.faction);
        if (model) {
          model.visible = true;
          model.position.set(gx, gy, gz);
          this.ghostMat.color.setHex(valid ? 0x4ade80 : 0xef4444);
          this.ghostMat.emissive.setHex(valid ? 0x0b2e17 : 0x3b0a0a);
          this.ghostMat.opacity = 0.58 + Math.sin(performance.now() / 260) * 0.08;
        }
      }
    } else {
      this.buildGhostMesh.visible = false;
      if (this.ghostModel) this.ghostModel.root.visible = false;
    }

    // Spell targeting ring
    if (overlays.spellTarget) {
      this.spellRingMesh.visible = true;
      this.spellRingMesh.scale.setScalar(Math.max(24, overlays.spellTarget.radius));
      this.spellRingMesh.position.set(
        overlays.spellTarget.worldX,
        this.groundY(overlays.spellTarget.worldX, overlays.spellTarget.worldY) + 2.5,
        overlays.spellTarget.worldY
      );
    } else {
      this.spellRingMesh.visible = false;
    }

    // Active Quest Objective 3D Beacon!
    const activeQuest = game.getActiveQuestStep();
    if (activeQuest && activeQuest.targetTileX !== undefined && activeQuest.targetTileY !== undefined) {
      this.questBeacon.visible = true;
      const qx = (activeQuest.targetTileX + 0.5) * TILE_SIZE;
      const qz = (activeQuest.targetTileY + 0.5) * TILE_SIZE;
      this.questBeacon.position.set(qx, this.groundY(qx, qz), qz);
      this.questBeacon.rotation.y = game.elapsedTime * 1.4;
    } else {
      this.questBeacon.visible = false;
    }

    // Rally point for selected building
    const sb = game.selectedBuildingId
      ? game.buildings.find((b) => b.id === game.selectedBuildingId && b.alive && b.team === 0)
      : null;
    if (sb && game.getBuildingDef(sb.defId).trains?.length) {
      this.rallyLine.visible = true;
      this.rallyFlag.visible = true;
      const posArr = this.rallyLine.geometry.attributes.position as THREE.BufferAttribute;
      posArr.setXYZ(0, sb.x, this.groundY(sb.x, sb.y) + 8, sb.y);
      posArr.setXYZ(1, sb.rallyX, this.groundY(sb.rallyX, sb.rallyY) + 8, sb.rallyY);
      posArr.needsUpdate = true;
      this.rallyFlag.position.set(sb.rallyX, this.groundY(sb.rallyX, sb.rallyY), sb.rallyY);
    } else {
      this.rallyLine.visible = false;
      this.rallyFlag.visible = false;
    }
  }

  // ==========================================
  // 2D SCREEN-SPACE OVERLAYS (CRISP UI BARS, VFX TEXT, LEFT/RIGHT DRAG BOXES)
  // ==========================================

  private drawWaypoints(ctx: CanvasRenderingContext2D, game: RTSGame, fullW: number, fullH: number, emphasize: boolean): void {
    let drawn = 0;
    ctx.save();
    ctx.lineWidth = 1.6;
    for (const id of game.selectedUnitIds) {
      if (drawn > 48) break;
      const u = game.units.find((e) => e.id === id && e.alive && e.team === 0);
      if (!u) continue;
      const chain = [u.order, ...(u.orderQueue ?? [])].filter(
        (o) => (o.type === 'move' || o.type === 'attackMove' || o.type === 'patrol') && o.targetX !== undefined
      );
      if (chain.length === 0) continue;
      drawn++;
      let prev = this.worldToScreen(u.x, u.y, 2, fullW, fullH);
      for (const o of chain) {
        const p = this.worldToScreen(o.targetX!, o.targetY!, 2, fullW, fullH);
        if (!p.visible || !prev.visible) {
          prev = p;
          continue;
        }
        const col = o.type === 'move' ? '134,239,172' : o.type === 'patrol' ? '125,211,252' : '251,191,36';
        ctx.strokeStyle = `rgba(${col},${emphasize ? 0.85 : 0.38})`;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = `rgba(${col},${emphasize ? 0.95 : 0.6})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
        prev = p;
      }
    }
    ctx.restore();
  }

  /**
   * Fights the player can't see: a red arrow on the screen edge pointing at each recent
   * "under attack" alert that is off-screen (newest two, at least ~6 tiles apart).
   */
  private drawThreatArrows(ctx: CanvasRenderingContext2D, game: RTSGame, fullW: number, fullH: number): void {
    const top = this.topbarH + 112 * this.hudScale;
    const bottom = fullH - this.consoleH - 72 * this.hudScale; // clear of the control-group tray
    const left = 30;
    const right = fullW - 30;
    const shown: Array<{ x: number; y: number }> = [];
    const t = performance.now() / 1000;
    this.threatHits = [];
    for (let i = game.alerts.length - 1; i >= 0 && shown.length < 2; i--) {
      const a = game.alerts[i];
      if (a.x === undefined || a.y === undefined) continue;
      if (a.color !== '#ef4444' && a.color !== '#f87171') continue;
      const age = game.elapsedTime - a.time;
      if (age < 0 || age > 6) continue;
      if (shown.some((p) => Math.hypot(p.x - a.x!, p.y - a.y!) < 200)) continue;
      const ground = this.worldToScreen(a.x, a.y, 0, fullW, fullH);
      if (ground.visible && ground.x > left && ground.x < right && ground.y > this.topbarH && ground.y < fullH - this.consoleH) continue;
      shown.push({ x: a.x, y: a.y });
      const cx = fullW / 2;
      const cy = (top + bottom) / 2;
      let dx = ground.x - cx;
      let dy = ground.y - cy;
      if (!ground.visible) {
        dx = -dx;
        dy = -dy;
      }
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      const sx = dx !== 0 ? (dx > 0 ? right - cx : left - cx) / dx : Infinity;
      const sy = dy !== 0 ? (dy > 0 ? bottom - cy : top - cy) / dy : Infinity;
      const k = Math.min(Math.abs(sx), Math.abs(sy));
      const ax = cx + dx * k;
      const ay = cy + dy * k;
      this.threatHits.push({ sx: ax - dx * 12, sy: ay - dy * 12, x: a.x, y: a.y });
      const fade = age > 5 ? 6 - age : 1;
      const nudge = Math.sin(t * 7) * 3;
      ctx.save();
      ctx.globalAlpha = fade;
      // Pulsing danger halo
      const ph = (t * 1.6) % 1;
      ctx.strokeStyle = `rgba(239, 68, 68, ${0.8 * (1 - ph)})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(ax - dx * 4, ay - dy * 4, 14 + ph * 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.translate(ax + dx * nudge, ay + dy * nudge);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(15, 0);
      ctx.lineTo(-10, -13);
      ctx.lineTo(-5, 0);
      ctx.lineTo(-10, 13);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      // Crossed-swords badge just inside the arrow
      ctx.font = '15px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(69, 10, 10, 0.85)';
      ctx.beginPath();
      ctx.arc(ax - dx * 30, ay - dy * 30, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fecaca';
      ctx.fillText('⚔', ax - dx * 30, ay - dy * 30 + 1);
      ctx.restore();
    }
  }

  /**
   * Guidance marker: a pulsing ring on the target with a "mouse button + verb" prompt above it,
   * or, when the target is off-screen, an arrow on the screen edge pointing at it.
   */
  private drawGuide(ctx: CanvasRenderingContext2D, g: GuideOverlay, fullW: number, fullH: number): void {
    const t = performance.now() / 1000;
    const top = this.topbarH + 26;
    const bottom = fullH - this.consoleH - 26;
    const left = 30;
    const right = fullW - 30;
    ctx.save();
    if (!g.target) {
      // Keyboard-only step: prompt just above the console
      drawGuidePill(ctx, g, fullW / 2, fullH - this.consoleH - 70 * this.hudScale + Math.sin(t * 3) * 3, 1.15 * this.hudScale);
      ctx.restore();
      return;
    }
    const ground = this.worldToScreen(g.target.x, g.target.y, 0, fullW, fullH);
    const head = this.worldToScreen(g.target.x, g.target.y, 64, fullW, fullH);
    const onScreen = ground.visible && ground.x > left && ground.x < right && ground.y > top && ground.y < bottom;
    if (onScreen) {
      const pulse = (t * 1.4) % 1;
      const edge = this.worldToScreen(g.target.x + 30, g.target.y, 0, fullW, fullH);
      const rx = Math.max(16, Math.abs(edge.x - ground.x));
      for (const k of [0, 0.5]) {
        const ph = (pulse + k) % 1;
        ctx.strokeStyle = `rgba(253, 224, 71, ${0.85 * (1 - ph)})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(ground.x, ground.y, rx * (0.8 + ph * 0.7), rx * 0.5 * (0.8 + ph * 0.7), 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Chevron pointing down at the target, prompt above it
      const bob = Math.sin(t * 4) * 4;
      const cx = head.x;
      const cy = Math.max(top + 30, head.y) + bob;
      ctx.fillStyle = '#fde047';
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy - 8);
      ctx.lineTo(cx + 9, cy - 8);
      ctx.lineTo(cx, cy + 3);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
      drawGuidePill(ctx, g, cx, cy - 26 * this.hudScale, this.hudScale);
    } else {
      // Edge arrow toward the off-screen target; kept below the alert feed and quest panel
      const top = this.topbarH + 112 * this.hudScale;
      const cx = fullW / 2;
      const cy = (top + bottom) / 2;
      let dx = ground.x - cx;
      let dy = ground.y - cy;
      if (!ground.visible) {
        dx = -dx;
        dy = -dy;
      }
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      const sx = dx !== 0 ? (dx > 0 ? right - cx : left - cx) / dx : Infinity;
      const sy = dy !== 0 ? (dy > 0 ? bottom - cy : top - cy) / dy : Infinity;
      const s = Math.min(Math.abs(sx), Math.abs(sy));
      const ax = cx + dx * s;
      const ay = cy + dy * s;
      const ang = Math.atan2(dy, dx);
      const nudge = Math.sin(t * 5) * 4;
      ctx.translate(ax + dx * nudge, ay + dy * nudge);
      ctx.rotate(ang);
      ctx.fillStyle = '#fde047';
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-10, -12);
      ctx.lineTo(-5, 0);
      ctx.lineTo(-10, 12);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      // Prompt sits inward from the arrow so it never leaves the battlefield
      drawGuidePill(ctx, g, ax - dx * 62 * this.hudScale, ay - dy * 34 * this.hudScale, 0.95 * this.hudScale);
    }
    ctx.restore();
  }

  private render2DOverlay(
    ctx: CanvasRenderingContext2D,
    game: RTSGame,
    fullW: number,
    fullH: number,
    overlays: RenderOverlays3D
  ): void {
    ctx.clearRect(0, 0, fullW, fullH);

    // Building Labels & Health Bars
    for (const b of game.buildings) {
      if (!b.alive) continue;
      if (b.team !== 0 && !game.fog.isWorldExplored(b.x, b.y)) continue;
      const def = game.getBuildingDef(b.defId);
      const proj = this.worldToScreen(b.x, b.y, b.tileW >= 4 ? 76 : 56, fullW, fullH);
      if (!proj.visible || proj.x < -60 || proj.x > fullW + 60 || proj.y < -40 || proj.y > fullH - 190) continue;

      // Icons only; the full name appears while hovered or selected
      const focused = game.selectedBuildingId === b.id || overlays.hoverBuildingId === b.id;
      if (def.isGoldMine) {
        const left = b.goldRemaining ?? 0;
        if (focused) drawBadgeText(ctx, `🪙 ${left}`, proj.x, proj.y, '#fef08a');
        else if (left > 0 && left < 1500 && game.fog.isWorldVisible(b.x, b.y)) drawBadgeText(ctx, `⚠ ${left}`, proj.x, proj.y, '#fb923c');
      } else if (def.isFountain) {
        drawBadgeText(ctx, focused ? '💧 生命之泉' : '💧', proj.x, proj.y, '#67e8f9');
      } else if (def.isShop) {
        drawBadgeText(ctx, focused ? '🏪 商队' : '🏪', proj.x, proj.y, '#e9d5ff');
      } else if (focused) {
        drawBadgeText(ctx, def.name, proj.x, proj.y - 8, b.team === 0 ? '#93c5fd' : b.team === 1 ? '#fca5a5' : '#fde68a');
      }

      if (!def.isGoldMine && !def.isFountain && !def.isShop) {
        const showBar =
          game.selectedBuildingId === b.id ||
          overlays.hoverBuildingId === b.id ||
          b.hp < b.maxHp ||
          !b.completed ||
          def.isCapturableOutpost ||
          def.isCityKeep;
        if (showBar) {
          const bw = b.tileW >= 4 ? 78 : 56;
          drawScreenBar(ctx, proj.x - bw / 2, proj.y + 4, bw, 6, b.hp / b.maxHp, b.team === 0 ? '#22c55e' : '#ef4444');
          if (!b.completed) {
            drawScreenBar(ctx, proj.x - bw / 2, proj.y + 12, bw, 4, b.buildProgress, '#fbbf24');
          } else if (b.team === 0 && b.queue.length > 0) {
            const q = b.queue[0];
            drawScreenBar(ctx, proj.x - bw / 2, proj.y + 12, bw, 4, 1 - q.remaining / Math.max(0.1, q.total), '#38bdf8');
          }
        }
      }
    }

    // Order waypoints of selected units (move = green, attack-move = amber), SC2-style
    this.drawWaypoints(ctx, game, fullW, fullH, !!overlays.showWaypoints);

    if (overlays.guide && (overlays.guide.target || overlays.guide.input)) {
      this.drawGuide(ctx, overlays.guide, fullW, fullH);
    }
    this.drawThreatArrows(ctx, game, fullW, fullH);

    // Why the placement preview is red
    const bg = overlays.buildGhost;
    const bgDef = bg ? BUILDINGS[bg.defId] : null;
    if (bg?.reason && bgDef) {
      const gx = (bg.tileX + bgDef.tileW / 2) * TILE_SIZE;
      const gz = (bg.tileY + bgDef.tileH / 2) * TILE_SIZE;
      const p = this.worldToScreen(gx, gz, 30, fullW, fullH);
      if (p.visible) {
        ctx.save();
        ctx.font = 'bold 13px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const tw = ctx.measureText(bg.reason).width + 20;
        const y = p.y - bgDef.tileH * 14 - 18;
        ctx.fillStyle = 'rgba(69, 10, 10, 0.88)';
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.9)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(p.x - tw / 2, y - 12, tw, 24, 12);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fecaca';
        ctx.fillText(bg.reason, p.x, y + 0.5);
        ctx.restore();
      }
    }

    // Hover highlight under the cursor
    if (overlays.hoverUnitId) {
      const hu = game.units.find((u) => u.id === overlays.hoverUnitId && u.alive);
      if (hu) {
        const def = getUnitDef(hu.defId);
        const p = this.worldToScreen(hu.x, hu.y, 0, fullW, fullH);
        const p2 = this.worldToScreen(hu.x + def.radius + 6, hu.y, 0, fullW, fullH);
        const rx = Math.max(8, Math.abs(p2.x - p.x));
        if (p.visible) {
          ctx.save();
          ctx.strokeStyle = hu.team === 0 ? 'rgba(134,239,172,0.95)' : hu.team === 2 ? 'rgba(253,224,71,0.95)' : 'rgba(248,113,113,0.95)';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 3]);
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, rx, rx * 0.55, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // Unit Health Bars & Protagonist / Hero Badges
    for (const u of game.units) {
      if (!u.alive) continue;
      if (u.team !== 0 && (!game.fog.isWorldVisible(u.x, u.y) || u.buffs.some((b) => b.invisible))) continue;
      const def = getUnitDef(u.defId);
      const height = def.isFlying ? 60 : u.isHero || u.defId === 'warlord_boss' ? 48 : 36;
      const proj = this.worldToScreen(u.x, u.y, height, fullW, fullH);
      if (!proj.visible || proj.x < -40 || proj.x > fullW + 40 || proj.y < -20 || proj.y > fullH - 190) continue;

      const isSel = game.selectedUnitIds.has(u.id);
      if (isSel || u.hp < u.maxHp || u.isHero || u.defId === 'warlord_boss' || overlays.hoverUnitId === u.id) {
        const bw = u.isHero || u.defId === 'warlord_boss' ? 46 : 30;
        const hpCol = u.isProtagonist ? '#facc15' : u.team === 0 ? '#22c55e' : u.team === 1 ? '#ef4444' : '#f59e0b';
        drawScreenBar(ctx, proj.x - bw / 2, proj.y, bw, u.isHero ? 5.5 : 4, u.hp / Math.max(1, u.maxHp), hpCol);
        if (u.maxMana > 0 && (u.isHero || isSel)) {
          drawScreenBar(ctx, proj.x - bw / 2, proj.y + 6, bw, 3, u.mana / u.maxMana, '#38bdf8');
        }
      }

      // Idle workers doze: a small floating "z" after a few seconds of doing nothing
      if (u.team === 0 && def.isWorker) {
        if (u.order.type !== 'idle') this.idleSince.delete(u.id);
        else {
          const since = this.idleSince.get(u.id) ?? game.elapsedTime;
          this.idleSince.set(u.id, since);
          const idleFor = game.elapsedTime - since;
          if (idleFor > 2.5) {
            const ph = (game.elapsedTime * 0.8) % 1;
            ctx.save();
            ctx.textAlign = 'center';
            ctx.lineWidth = 3;
            ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
            for (let k = 0; k < 2; k++) {
              const t = (ph + k * 0.5) % 1;
              ctx.globalAlpha = Math.min(1, (idleFor - 2.5) * 2) * Math.sin(t * Math.PI);
              const zx = proj.x + 6 + t * 8;
              const zy = proj.y - 4 - t * 16;
              ctx.font = `italic 900 ${11 + t * 6}px "Segoe UI", sans-serif`;
              ctx.strokeText('z', zx, zy);
              ctx.fillStyle = '#e0f2fe';
              ctx.fillText('z', zx, zy);
            }
            ctx.restore();
          }
        }
      }

      if (u.isProtagonist) {
        drawBadgeText(ctx, `👑 ${u.heroLevel}`, proj.x, proj.y - 8, '#fef08a');
      } else if (u.isHero || u.defId === 'warlord_boss') {
        const named = overlays.hoverUnitId === u.id || u.defId === 'warlord_boss';
        drawBadgeText(ctx, named ? `${u.heroLevel} · ${def.name}` : `${u.heroLevel}`, proj.x, proj.y - 8, u.team === 0 ? '#fde68a' : '#fca5a5');
      }
    }

    // Ground Item Labels
    for (const gi of game.groundItems) {
      if (!game.fog.isWorldExplored(gi.x, gi.y)) continue;
      const item = ITEMS[gi.defId];
      if (!item) continue;
      const proj = this.worldToScreen(gi.x, gi.y, 18, fullW, fullH);
      if (proj.visible) {
        drawBadgeText(ctx, item.icon, proj.x, proj.y, '#e9d5ff');
      }
    }

    // Screen-projected VFX (rings, lightning bolts, pings, floating combat text)
    for (const v of game.vfx) {
      const t = v.age / v.maxAge;
      const alpha = Math.max(0, 1 - t);
      const p1 = this.worldToScreen(v.x, v.y, 14, fullW, fullH);
      if (!p1.visible) continue;
      ctx.save();
      ctx.globalAlpha = alpha;

      if (v.kind === 'bolt') {
        // drawn as a 3D arc (updateBolts)
      } else if (v.kind === 'move_ping' || v.kind === 'attack_ping' || v.kind === 'target_lock' || v.kind === 'ring' || v.kind === 'levelup') {
        const rad =
          v.kind === 'move_ping' || v.kind === 'attack_ping'
            ? v.size * (1 - t * 0.65)
            : v.kind === 'target_lock'
              ? 18 + Math.sin(t * Math.PI) * 8
              : v.size * (0.3 + t * 0.65);
        ctx.strokeStyle = v.color;
        ctx.lineWidth = v.kind === 'target_lock' || v.kind === 'levelup' ? 3 : 2;
        ctx.beginPath();
        ctx.ellipse(p1.x, p1.y + 8, Math.max(3, rad), Math.max(2, rad * 0.62), 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (v.kind === 'slash') {
        ctx.strokeStyle = v.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(p1.x, p1.y, v.size * (0.7 + t * 0.4), -0.9, 1.2);
        ctx.stroke();
      }
      // explosion / smoke / ice / heal are drawn as 3D particles (BattleParticles)

      if (v.text) {
        ctx.font = `bold ${Math.min(30, Math.max(12, v.size))}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(0,0,0,0.88)';
        ctx.lineWidth = 3.2;
        ctx.strokeText(v.text, p1.x, p1.y - t * 32);
        ctx.fillStyle = v.color;
        ctx.fillText(v.text, p1.x, p1.y - t * 32);
      }
      ctx.restore();
    }

    // LEFT-DRAG SELECTION BOX (Green: Select Warriors & Form Squad)
    if (overlays.leftDragBox) {
      const b = overlays.leftDragBox;
      const x = Math.min(b.x1, b.x2);
      const y = Math.min(b.y1, b.y2);
      const w = Math.abs(b.x2 - b.x1);
      const h = Math.abs(b.y2 - b.y1);
      ctx.fillStyle = 'rgba(74, 222, 128, 0.14)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, h);
    }

    // RIGHT-DRAG TACTICAL COMMAND BOX (Crimson if enemies inside -> Lock & Attack; Amber if empty -> Move to Box Center!)
    if (overlays.rightDragBox) {
      const b = overlays.rightDragBox;
      const x = Math.min(b.x1, b.x2);
      const y = Math.min(b.y1, b.y2);
      const w = Math.abs(b.x2 - b.x1);
      const h = Math.abs(b.y2 - b.y1);
      const cx = x + w / 2;
      const cy = y + h / 2;
      const hasEnemies = b.enemyCount > 0;
      const stroke = hasEnemies ? '#f87171' : '#fbbf24';
      const fill = hasEnemies ? 'rgba(239, 68, 68, 0.18)' : 'rgba(251, 191, 36, 0.14)';

      ctx.save();
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 4]);
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);

      // Center crosshair when moving to box center
      if (!hasEnemies) {
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, 8, 0, Math.PI * 2);
        ctx.moveTo(cx - 12, cy);
        ctx.lineTo(cx + 12, cy);
        ctx.moveTo(cx, cy - 12);
        ctx.lineTo(cx, cy + 12);
        ctx.stroke();
      }

      drawBadgeText(
        ctx,
        hasEnemies ? `⚔️ 锁定攻击 ${b.enemyCount} 个目标` : '🚩 集结至框选中心点',
        cx,
        Math.max(54, y - 8),
        hasEnemies ? '#fca5a5' : '#fef08a'
      );
      ctx.restore();
    }
  }

  renderMinimap(ctx: CanvasRenderingContext2D, game: RTSGame, cam: Camera3DState, size: number): void {
    this.ensureMapBuilt(game);
    const scaleX = size / game.worldWidth;
    const scaleY = size / game.worldHeight;

    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, size, size);
    if (this.terrain) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.terrain.minimapCanvas, 0, 0, size, size);
    }
    if (this.fowField) ctx.drawImage(this.fowField.minimapCanvas, 0, 0, size, size);

    // Active quest golden ping on minimap!
    const quest = game.getActiveQuestStep();
    if (quest && quest.targetTileX !== undefined && quest.targetTileY !== undefined) {
      const qx = (quest.targetTileX + 0.5) * TILE_SIZE * scaleX;
      const qy = (quest.targetTileY + 0.5) * TILE_SIZE * scaleY;
      const pulse = 5 + Math.sin(game.elapsedTime * 6) * 2.5;
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(qx, qy, pulse, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Buildings
    for (const b of game.buildings) {
      if (!b.alive) continue;
      if (b.team === 1 && !game.fog.isWorldExplored(b.x, b.y) && !game.enemyRemnants.includes(b)) continue;
      const mx = b.x * scaleX;
      const my = b.y * scaleY;
      if (b.defId === 'gold_mine') {
        ctx.fillStyle = '#facc15';
        ctx.fillRect(mx - 3, my - 3, 6, 6);
      } else if (b.defId === 'healing_fountain') {
        ctx.fillStyle = '#22d3ee';
        ctx.fillRect(mx - 3, my - 3, 6, 6);
      } else if (b.defId === 'goblin_shop') {
        ctx.fillStyle = '#c084fc';
        ctx.fillRect(mx - 3, my - 3, 6, 6);
      } else if (b.defId === 'star_shrine') {
        const sh = game.shrines.find((x) => Math.abs(x.x - b.x) < 20 && Math.abs(x.y - b.y) < 20);
        ctx.fillStyle = sh?.owner === 0 ? '#60a5fa' : sh?.owner === 1 ? '#ef4444' : '#f8fafc';
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-4, -4, 8, 8);
        ctx.strokeStyle = sh?.contested ? '#fbbf24' : '#0f172a';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(-4, -4, 8, 8);
        ctx.restore();
      } else if (b.defId === 'stone_wall') {
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(mx - 2, my - 2, 4, 4);
      } else {
        ctx.fillStyle = b.team === 0 ? '#60a5fa' : '#f87171';
        ctx.fillRect(mx - 3.5, my - 3.5, 7, 7);
      }
    }

    // Neutral camps the player has scouted and not yet cleared: amber rings sized by danger
    for (const camp of game.map.creepCamps) {
      const cx = (camp.tileX + 0.5) * TILE_SIZE;
      const cy = (camp.tileY + 0.5) * TILE_SIZE;
      if (!game.fog.isWorldExplored(cx, cy)) continue;
      if (!game.units.some((u) => u.alive && u.team === 2 && u.campId === camp.id)) continue;
      const r = camp.tier === 'hard' ? 5 : camp.tier === 'medium' ? 4 : 3;
      ctx.strokeStyle = camp.tier === 'hard' ? '#f97316' : '#fbbf24';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx * scaleX, cy * scaleY, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // The enemy's last buildings pulse so the player can finish the match
    for (const b of game.enemyRemnants) {
      const r = 6 + ((game.elapsedTime * 1.2) % 1) * 7;
      ctx.strokeStyle = `rgba(250, 204, 21, ${1 - (r - 6) / 7})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(b.x * scaleX, b.y * scaleY, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Units
    for (const u of game.units) {
      if (!u.alive) continue;
      if (u.team !== 0 && !game.fog.isWorldVisible(u.x, u.y)) continue;
      const mx = u.x * scaleX;
      const my = u.y * scaleY;
      ctx.fillStyle = u.isProtagonist ? '#facc15' : u.isHero ? '#fde047' : u.team === 0 ? '#93c5fd' : '#ef4444';
      const dot = u.isProtagonist ? 5 : u.isHero ? 4 : 2.2;
      ctx.fillRect(mx - dot / 2, my - dot / 2, dot, dot);
    }

    // Camera viewport (true perspective trapezoid of what's on screen above the console)
    const bottom = Math.max(60, cam.viewH - 212);
    const corners = [
      this.screenToWorld(0, 40, cam.viewW, cam.viewH),
      this.screenToWorld(cam.viewW, 40, cam.viewW, cam.viewH),
      this.screenToWorld(cam.viewW, bottom, cam.viewW, cam.viewH),
      this.screenToWorld(0, bottom, cam.viewW, cam.viewH),
    ];
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.95)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    corners.forEach((c, i) => {
      const mx = Math.max(-2, Math.min(size + 2, c.x * scaleX));
      const my = Math.max(-2, Math.min(size + 2, c.y * scaleY));
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    });
    ctx.closePath();
    ctx.stroke();

    // Alert pings: expanding rings where something important just happened (attacks in red)
    for (const a of game.alerts) {
      if (a.x === undefined || a.y === undefined) continue;
      const age = game.elapsedTime - a.time;
      if (age < 0 || age > 4) continue;
      const ax = a.x * scaleX;
      const ay = a.y * scaleY;
      const danger = a.color === '#ef4444' || a.color === '#f87171';
      for (let k = 0; k < 2; k++) {
        const ph = ((age * 1.4 + k * 0.5) % 1 + 1) % 1;
        ctx.strokeStyle = danger ? `rgba(248, 113, 113, ${(1 - ph) * 0.95})` : `rgba(250, 204, 21, ${(1 - ph) * 0.8})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ax, ay, 3 + ph * 14, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }
}

function drawScreenBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  ratio: number,
  color: string
): void {
  const r = Math.max(0, Math.min(1, ratio));
  ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * r, h);
}

function drawBadgeText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string): void {
  ctx.font = 'bold 11.5px "Segoe UI", "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.88)';
  ctx.lineWidth = 3;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/** Rounded "glyph + verb" prompt used by the guidance marker. */
function drawGuidePill(ctx: CanvasRenderingContext2D, g: GuideOverlay, cx: number, cy: number, scale: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.font = 'bold 13px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
  const verb = g.verb ?? '';
  const verbW = verb ? ctx.measureText(verb).width : 0;
  const modW = g.mod ? ctx.measureText(g.mod).width + 14 + 12 : 0;
  const keyW = g.input === 'key' ? Math.max(22, ctx.measureText(g.key ?? '').width + 12) : g.input === 'drag' ? 34 : 16;
  const glyphW = g.input ? keyW : 0;
  const w = 16 + modW + glyphW + (verb && glyphW ? 8 : 0) + verbW;
  const h = 32;
  const x0 = -w / 2;
  roundRect(ctx, x0, -h / 2, w, h, 9);
  ctx.fillStyle = 'rgba(12, 18, 32, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(253, 224, 71, 0.9)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  let x = x0 + 8;
  if (g.mod) {
    x = drawKeycap(ctx, x, g.mod) + 4;
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('+', x, 1);
    x += 10;
  }
  if (g.input === 'key') {
    x = drawKeycap(ctx, x, g.key ?? '') + 8;
  } else if (g.input) {
    drawMouseGlyph(ctx, x + 8, 0, g.input === 'rmb' ? 'right' : 'left');
    if (g.input === 'drag') {
      ctx.setLineDash([3, 2]);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(x + 20, -7, 13, 13);
      ctx.setLineDash([]);
    }
    x += glyphW + 8;
  }
  if (verb) {
    ctx.fillStyle = '#fef9c3';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(verb, x, 1);
  }
  ctx.restore();
}

function drawMouseGlyph(ctx: CanvasRenderingContext2D, cx: number, cy: number, button: 'left' | 'right'): void {
  const w = 14;
  const h = 20;
  const x = cx - w / 2;
  const y = cy - h / 2;
  roundRect(ctx, x, y, w, h, 7);
  ctx.fillStyle = '#1e293b';
  ctx.fill();
  // Highlight the button to press
  ctx.save();
  roundRect(ctx, x, y, w, h, 7);
  ctx.clip();
  ctx.fillStyle = '#facc15';
  ctx.fillRect(button === 'left' ? x : cx, y, w / 2, h * 0.45);
  ctx.restore();
  roundRect(ctx, x, y, w, h, 7);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, y);
  ctx.lineTo(cx, y + h * 0.45);
  ctx.moveTo(x, y + h * 0.45);
  ctx.lineTo(x + w, y + h * 0.45);
  ctx.stroke();
}

function drawKeycap(ctx: CanvasRenderingContext2D, x: number, text: string): number {
  ctx.font = 'bold 12px "Segoe UI", "PingFang SC", sans-serif';
  const w = Math.max(22, ctx.measureText(text).width + 12);
  roundRect(ctx, x, -11, w, 22, 5);
  ctx.fillStyle = '#334155';
  ctx.fill();
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + w / 2, 1);
  ctx.font = 'bold 13px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
  return x + w;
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

function mod(v: number, m: number): number {
  return ((v % m) + m) % m;
}

/** Soft round glow sprite for the ambient motes. */
function makeMoteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

/** Soft, ragged soot stain for building rubble (drawn once, shared). */
function makeFlakeTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeScorchTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const blob = (x: number, y: number, r: number, a: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(22,15,10,${a})`);
    g.addColorStop(0.6, `rgba(30,21,14,${a * 0.6})`);
    g.addColorStop(1, 'rgba(30,21,14,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  };
  blob(64, 64, 50, 0.75);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + Math.sin(i * 7.3) * 0.4;
    const d = 22 + ((i * 37) % 17);
    blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 14 + ((i * 13) % 11), 0.45);
  }
  // Ash speckles
  for (let i = 0; i < 160; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = Math.sqrt(Math.random()) * 44;
    ctx.fillStyle = Math.random() < 0.5 ? 'rgba(10,8,6,0.55)' : 'rgba(120,110,96,0.35)';
    ctx.fillRect(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 1.5, 1.5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Ground decal + props for a lingering spell area. Children named 'spin' rotate, 'pulse' breathe. */
function buildAreaEffectMesh(kind: string, radius: number): THREE.Group {
  const g = new THREE.Group();
  const col = kind === 'blizzard' ? 0x7dd3fc : kind === 'earthquake' ? 0x92400e : kind === 'healing_ward' ? 0x4ade80 : 0x93c5fd;
  const flat = (geo: THREE.BufferGeometry, color: number, opacity: number, y: number, additive = false) => {
    const m = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    return m;
  };
  const spin = new THREE.Group();
  spin.name = 'spin';
  g.add(spin);
  if (kind === 'dragonfire') {
    // Telegraph: a red warning ring with a disc that fills toward the rim as the strike nears
    const rim = flat(new THREE.RingGeometry(radius - 5, radius, 48), 0xef4444, 0.9, 2.4, true);
    rim.name = 'pulse';
    g.add(rim);
    g.add(flat(new THREE.CircleGeometry(radius, 40), 0x7f1d1d, 0.22, 1.8));
    const fill = flat(new THREE.CircleGeometry(radius, 40), 0xdc2626, 0.38, 2.0, true);
    fill.name = 'fill';
    fill.scale.set(0.01, 0.01, 1);
    g.add(fill);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const tick = flat(new THREE.PlaneGeometry(4, 12), 0xfca5a5, 0.8, 2.5, true);
      tick.rotation.z = -a;
      tick.position.set(Math.cos(a) * (radius - 12), 2.5, Math.sin(a) * (radius - 12));
      spin.add(tick);
    }
    return g;
  }
  if (kind === 'earthquake') {
    // Dark churned ground with radiating cracks
    g.add(flat(new THREE.CircleGeometry(radius, 40), 0x3f2a16, 0.38, 1.8));
    // Jagged fissures: chains of short tapering segments wandering outward from the centre
    const crackMat = new THREE.MeshBasicMaterial({ color: 0x140b04, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    let seed = Math.floor(radius * 13) + 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let k = 0; k < 8; k++) {
      let a = (k / 8) * Math.PI * 2 + rnd() * 0.5;
      let x = Math.cos(a) * radius * 0.08;
      let z = Math.sin(a) * radius * 0.08;
      const segs = 6 + Math.floor(rnd() * 3);
      const segLen = (radius * (0.7 + rnd() * 0.25)) / segs;
      for (let sgi = 0; sgi < segs; sgi++) {
        a += (rnd() - 0.5) * 0.9;
        const nx = x + Math.cos(a) * segLen;
        const nz = z + Math.sin(a) * segLen;
        const w = 3.4 * (1 - sgi / segs) + 0.6;
        for (const [mat, ww, y] of [[glowMat, w * 2.2, 2.0], [crackMat, w, 2.15]] as const) {
          const seg = new THREE.Mesh(new THREE.PlaneGeometry(ww, segLen * 1.08), mat);
          seg.rotation.x = -Math.PI / 2;
          seg.rotation.z = Math.atan2(nx - x, nz - z);
          seg.position.set((x + nx) / 2, y, (z + nz) / 2);
          spin.add(seg);
        }
        x = nx;
        z = nz;
      }
    }
    spin.add(flat(new THREE.RingGeometry(radius - 4, radius, 40), 0xf59e0b, 0.5, 2.3));
  } else {
    g.add(flat(new THREE.CircleGeometry(radius, 40), col, kind === 'blizzard' ? 0.2 : 0.14, 1.8));
    const rim = flat(new THREE.RingGeometry(radius - 3, radius, 48), col, 0.75, 2.2, true);
    rim.name = 'pulse';
    g.add(rim);
    // Rune ticks around the rim
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const tick = flat(new THREE.PlaneGeometry(3, 9), col, 0.6, 2.3, true);
      tick.rotation.z = -a;
      tick.position.set(Math.cos(a) * (radius - 10), 2.3, Math.sin(a) * (radius - 10));
      spin.add(tick);
    }
    spin.add(flat(new THREE.RingGeometry(radius * 0.55, radius * 0.55 + 2, 40), col, 0.45, 2.25, true));
  }
  if (kind === 'healing_ward') {
    // A small carved totem with a glowing green crystal
    const wood = new THREE.MeshLambertMaterial({ color: 0x7c4a24 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 2.4, 26, 7), wood);
    pole.position.y = 13;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(4, 5, 6), new THREE.MeshLambertMaterial({ color: 0x3f6212 }));
    cap.position.y = 26;
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(3.4, 0), new THREE.MeshBasicMaterial({ color: 0x86efac }));
    gem.position.y = 33;
    spin.add(gem);
    g.add(pole, cap);
  }
  return g;
}
