import * as THREE from 'three';
import { ITEMS } from '../data/creeps';
import { BUILDINGS } from '../data/factions';
import { getUnitDef } from '../engine/combat';
import { TILE_SIZE } from '../engine/fog';
import type { RTSGame } from '../engine/game';
import { glbRegistry } from './gltfRegistry';
import {
  createBoulderMesh3D,
  createBridge3D,
  createBuildingRig3D,
  createBushMesh3D,
  createTreeMesh3D,
  createUnitRig3D,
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
  buildGhost?: { defId: string; tileX: number; tileY: number; valid: boolean } | null;
  spellTarget?: { abilityId: string; radius: number; worldX: number; worldY: number } | null;
}

export class RTSRenderer3D {
  private webgl: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;

  private terrainCanvas: HTMLCanvasElement;
  private terrainTex: THREE.CanvasTexture | null = null;
  private fogCanvas: HTMLCanvasElement;
  private fogCtx: CanvasRenderingContext2D;
  private fogTex: THREE.CanvasTexture | null = null;

  private unitRigs = new Map<string, UnitRig3D>();
  private buildingRigs = new Map<string, { defId: string; rig: BuildingRig3D }>();
  private treeMeshes = new Map<string, THREE.Group>();
  private lootMeshes = new Map<string, THREE.Group>();
  private projectileMeshes = new Map<string, THREE.Mesh>();
  private areaMeshes = new Map<string, THREE.Group>();
  private waterMeshes: THREE.Mesh[] = [];
  private envPropsGroup = new THREE.Group();

  private buildGhostMesh: THREE.Mesh;
  private spellRingMesh: THREE.Mesh;
  private questBeacon: THREE.Group;
  private rallyLine: THREE.Line;
  private rallyFlag: THREE.Group;

  private builtMapId = '';
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private raycaster = new THREE.Raycaster();
  private tmpVec2 = new THREE.Vector2();
  private tmpVec3 = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.webgl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.webgl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.webgl.shadowMap.enabled = true;
    this.webgl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping;
    this.webgl.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c1322);

    this.camera = new THREE.PerspectiveCamera(42, 16 / 9, 25, 4500);

    // Rich Warcraft-III golden afternoon lighting
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x3b4d36, 0.85);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff5db, 1.45);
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
    this.sunLight.shadow.bias = -0.0006;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Subtle cool rim fill light for dramatic silhouettes
    const rim = new THREE.DirectionalLight(0x60a5fa, 0.35);
    rim.position.set(-400, 320, -450);
    this.scene.add(rim);

    this.terrainCanvas = document.createElement('canvas');
    this.fogCanvas = document.createElement('canvas');
    this.fogCtx = this.fogCanvas.getContext('2d')!;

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
  }

  dispose(): void {
    this.fogTex?.dispose();
    this.webgl.dispose();
  }

  setSize(w: number, h: number): void {
    this.webgl.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  updateCamera(cam: Camera3DState): void {
    const dist = 540 / cam.zoom;
    this.camera.position.set(cam.targetX, dist * 0.88, cam.targetY + dist * 0.66);
    this.camera.lookAt(cam.targetX, 0, cam.targetY);
    this.camera.updateMatrixWorld();

    // Keep shadow frustum centered around active viewport
    this.sunLight.position.set(cam.targetX + 360, 620, cam.targetY + 260);
    this.sunLight.target.position.set(cam.targetX, 0, cam.targetY);
    this.sunLight.target.updateMatrixWorld();
  }

  screenToWorld(sx: number, sy: number, fullW: number, fullH: number): { x: number; y: number } {
    this.tmpVec2.set((sx / fullW) * 2 - 1, -(sy / fullH) * 2 + 1);
    this.raycaster.setFromCamera(this.tmpVec2, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.tmpVec3);
    if (hit) {
      return { x: hit.x, y: hit.z };
    }
    return { x: 0, y: 0 };
  }

  worldToScreen(wx: number, wy: number, height: number, fullW: number, fullH: number): { x: number; y: number; visible: boolean } {
    this.tmpVec3.set(wx, height, wy);
    this.tmpVec3.project(this.camera);
    return {
      x: (this.tmpVec3.x * 0.5 + 0.5) * fullW,
      y: (-this.tmpVec3.y * 0.5 + 0.5) * fullH,
      visible: this.tmpVec3.z < 1,
    };
  }

  private ensureMapBuilt(game: RTSGame): void {
    if (this.builtMapId === game.map.id) return;
    this.builtMapId = game.map.id;

    // Bake rich painterly Warcraft-III style blended terrain texture (no blocky square edges!)
    const w = game.worldWidth;
    const h = game.worldHeight;
    const scale = 0.5;
    this.terrainCanvas.width = Math.round(w * scale);
    this.terrainCanvas.height = Math.round(h * scale);
    const ctx = this.terrainCanvas.getContext('2d')!;
    const ts = TILE_SIZE * scale;

    // Offscreen coarse layer blurred softly for organic terrain transitions
    const rawCanvas = document.createElement('canvas');
    rawCanvas.width = this.terrainCanvas.width;
    rawCanvas.height = this.terrainCanvas.height;
    const rctx = rawCanvas.getContext('2d')!;

    for (let ty = 0; ty < game.grid.height; ty++) {
      for (let tx = 0; tx < game.grid.width; tx++) {
        const tile = game.grid.getTerrain(tx, ty);
        const px = tx * ts;
        const py = ty * ts;
        const hash = ((tx * 73856093) ^ (ty * 19349663)) & 255;

        if (tile === 'grass' || tile === 'forest') {
          rctx.fillStyle = `rgb(${54 + (hash % 12)}, ${108 + (hash % 14)}, ${46 + (hash % 9)})`;
        } else if (tile === 'dirt') {
          rctx.fillStyle = `rgb(${136 + (hash % 12)}, ${105 + (hash % 10)}, ${68 + (hash % 8)})`;
        } else if (tile === 'stone') {
          rctx.fillStyle = `rgb(${116 + (hash % 10)}, ${122 + (hash % 10)}, ${132 + (hash % 10)})`;
        } else if (tile === 'water') {
          rctx.fillStyle = `rgb(${22 + (hash % 8)}, ${94 + (hash % 12)}, ${148 + (hash % 14)})`;
        } else if (tile === 'bridge') {
          rctx.fillStyle = '#9c7851';
        }
        rctx.fillRect(px, py, ts + 1, ts + 1);
      }
    }

    // Soft painterly blend across tile borders
    ctx.save();
    ctx.filter = 'blur(4px)';
    ctx.drawImage(rawCanvas, 0, 0);
    ctx.restore();

    // Crisp hand-painted detail pass (grass blades, pebbles, cobblestones, wooden bridge planks, water ripples)
    for (let ty = 0; ty < game.grid.height; ty++) {
      for (let tx = 0; tx < game.grid.width; tx++) {
        const tile = game.grid.getTerrain(tx, ty);
        const px = tx * ts;
        const py = ty * ts;
        const hash = ((tx * 92821) ^ (ty * 68917)) & 255;

        if (tile === 'grass') {
          if (hash % 3 === 0) {
            ctx.fillStyle = 'rgba(134, 239, 172, 0.22)';
            ctx.beginPath();
            ctx.arc(px + (hash % 12) + 2, py + ((hash * 5) % 12) + 2, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
          if (hash % 19 === 0) {
            // Tiny wildflower dot
            ctx.fillStyle = hash % 2 === 0 ? 'rgba(254, 240, 138, 0.55)' : 'rgba(248, 250, 252, 0.45)';
            ctx.fillRect(px + 6, py + 6, 2, 2);
          }
        } else if (tile === 'dirt') {
          if (hash % 4 === 0) {
            ctx.fillStyle = 'rgba(92, 64, 38, 0.28)';
            ctx.beginPath();
            ctx.arc(px + (hash % 10) + 3, py + ((hash * 3) % 10) + 3, 1.8, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (tile === 'stone') {
          ctx.strokeStyle = 'rgba(30, 41, 59, 0.26)';
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 1, py + 1, ts - 2, ts - 2);
        } else if (tile === 'bridge') {
          ctx.fillStyle = '#926d47';
          ctx.fillRect(px, py, ts, ts);
          ctx.fillStyle = 'rgba(41, 28, 16, 0.45)';
          ctx.fillRect(px, py + ts * 0.3, ts, 1.4);
          ctx.fillRect(px, py + ts * 0.72, ts, 1.4);
        } else if (tile === 'water') {
          if (hash % 4 === 0) {
            ctx.fillStyle = 'rgba(186, 230, 253, 0.25)';
            ctx.fillRect(px + 2, py + (hash % 10) + 2, 8, 1.5);
          }
        }
      }
    }

    this.terrainTex = new THREE.CanvasTexture(this.terrainCanvas);
    this.terrainTex.colorSpace = THREE.SRGBColorSpace;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshStandardMaterial({ map: this.terrainTex, roughness: 0.92, metalness: 0.04 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(w / 2, 0, h / 2);
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Fog of war overlay texture plane
    this.fogCanvas.width = game.grid.width;
    this.fogCanvas.height = game.grid.height;
    this.fogImage = null;
    this.fogTex = new THREE.CanvasTexture(this.fogCanvas);
    this.fogTex.generateMipmaps = false;
    this.fogTex.magFilter = THREE.LinearFilter;
    this.fogTex.minFilter = THREE.LinearFilter;
    const fogPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        map: this.fogTex,
        transparent: true,
        depthWrite: false,
      })
    );
    fogPlane.rotation.x = -Math.PI / 2;
    fogPlane.position.set(w / 2, 1.6, h / 2);
    this.scene.add(fogPlane);

    // 3D Environmental Polish: Arched Wooden Bridges, Shimmering River Water, Mossy Boulders & Bushes!
    this.envPropsGroup.clear();
    this.waterMeshes = [];

    // 3D Bridges with railings & bridgehead lanterns
    for (const br of game.map.bridges) {
      const bridgeMesh = createBridge3D(br.w * TILE_SIZE, br.h * TILE_SIZE);
      bridgeMesh.position.set(
        (br.tileX + br.w / 2) * TILE_SIZE,
        0,
        (br.tileY + br.h / 2) * TILE_SIZE
      );
      this.envPropsGroup.add(bridgeMesh);
    }

    // Animated translucent shimmering water planes along rivers
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0369a1,
      emissiveIntensity: 0.32,
      roughness: 0.12,
      metalness: 0.45,
      transparent: true,
      opacity: 0.58,
    });
    for (const r of game.map.rivers) {
      const dx = (r.x2 - r.x1) * TILE_SIZE;
      const dy = (r.y2 - r.y1) * TILE_SIZE;
      const len = Math.hypot(dx, dy);
      const wm = new THREE.Mesh(new THREE.PlaneGeometry(len + 48, r.width * TILE_SIZE * 2), waterMat);
      wm.rotation.x = -Math.PI / 2;
      wm.rotation.z = -Math.atan2(dy, dx);
      wm.position.set(((r.x1 + r.x2) / 2) * TILE_SIZE, 0.9, ((r.y1 + r.y2) / 2) * TILE_SIZE);
      this.waterMeshes.push(wm);
      this.envPropsGroup.add(wm);
    }

    // Scatter scenic mossy boulders & flowering bushes along forest edges and roadsides
    let propSeed = 4207;
    const pRand = () => {
      propSeed = (propSeed * 16807) % 2147483647;
      return (propSeed - 1) / 2147483646;
    };
    for (let i = 0; i < 42; i++) {
      const tx = 3 + Math.floor(pRand() * (game.grid.width - 6));
      const ty = 3 + Math.floor(pRand() * (game.grid.height - 6));
      if (game.grid.getTerrain(tx, ty) !== 'grass') continue;
      if (!game.grid.isWalkable(tx, ty, false)) continue;
      // Keep clear of starting bases & roads
      const nearCenter =
        Math.hypot(tx - game.map.playerStart.tileX, ty - game.map.playerStart.tileY) < 6 ||
        Math.hypot(tx - game.map.enemyStart.tileX, ty - game.map.enemyStart.tileY) < 8;
      if (nearCenter) continue;
      const prop = pRand() < 0.48 ? createBoulderMesh3D(0.75 + pRand() * 0.65) : createBushMesh3D(0.8 + pRand() * 0.5);
      prop.position.set((tx + 0.5) * TILE_SIZE, 0, (ty + 0.5) * TILE_SIZE);
      prop.rotation.y = pRand() * Math.PI * 2;
      this.envPropsGroup.add(prop);
    }
  }

  renderFrame(
    game: RTSGame,
    cam: Camera3DState,
    overlayCtx: CanvasRenderingContext2D,
    fullW: number,
    fullH: number,
    overlays: RenderOverlays3D
  ): void {
    this.ensureMapBuilt(game);
    this.updateCamera(cam);
    this.syncFogTexture(game);
    this.syncTrees(game);
    this.syncBuildings(game);
    this.syncUnits(game);
    this.syncLoot(game);
    this.syncProjectiles(game);
    this.syncAreaEffects(game);
    this.syncInteractiveMarkers(game, overlays);

    // Subtle animated river shimmer
    for (const wm of this.waterMeshes) {
      wm.position.y = 0.85 + Math.sin(game.elapsedTime * 2.4) * 0.25;
    }

    // 1. Render crisp 3D WebGL scene
    this.webgl.render(this.scene, this.camera);

    // 2. Render crisp 2D screen-space HUD overlays (HP bars, hero badges, floating combat text, left/right drag boxes)
    this.render2DOverlay(overlayCtx, game, fullW, fullH, overlays);
  }

  private fogImage: ImageData | null = null;
  private lastFog: RTSGame['fog'] | null = null;
  private fogRevision = -1;

  private syncFogTexture(game: RTSGame): void {
    const fog = game.fog;
    if (!this.fogTex || (this.fogImage && this.lastFog === fog && this.fogRevision === fog.revision)) return;
    this.lastFog = fog;
    this.fogRevision = fog.revision;
    if (!this.fogImage) {
      this.fogImage = this.fogCtx.createImageData(fog.width, fog.height);
      const data = this.fogImage.data;
      for (let p = 0; p < data.length; p += 4) {
        data[p] = 8;
        data[p + 1] = 13;
        data[p + 2] = 24;
      }
    }
    const img = this.fogImage;
    let changed = false;
    for (let i = 0; i < fog.grid.length; i++) {
      const alpha = (2 - fog.grid[i]) * 115;
      const p = i * 4 + 3;
      if (img.data[p] !== alpha) {
        img.data[p] = alpha;
        changed = true;
      }
    }
    if (!changed) return;
    this.fogCtx.putImageData(img, 0, 0);
    this.fogTex.needsUpdate = true;
  }

  private syncTrees(game: RTSGame): void {
    const aliveIds = new Set<string>();
    for (const t of game.trees) {
      if (!t.alive) continue;
      aliveIds.add(t.id);
      let mesh = this.treeMeshes.get(t.id);
      if (!mesh) {
        mesh = createTreeMesh3D(t.variant);
        mesh.position.set(t.x, 0, t.y);
        mesh.rotation.y = (t.tileX * 1.7 + t.tileY * 0.9) % (Math.PI * 2);
        this.treeMeshes.set(t.id, mesh);
        this.scene.add(mesh);
      }
      const explored = game.fog.isWorldExplored(t.x, t.y);
      mesh.visible = explored;
      if (explored) {
        const sc = 0.65 + 0.35 * (t.lumber / t.maxLumber);
        mesh.scale.setScalar(sc);
        mesh.rotation.z = Math.sin(game.elapsedTime * 1.5 + t.tileX) * 0.03;
      }
    }
    for (const [id, mesh] of this.treeMeshes.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(mesh);
        this.treeMeshes.delete(id);
      }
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
        rig.root.position.set(b.x, 0, b.y);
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
        this.scene.remove(entry.rig.root);
        this.buildingRigs.delete(id);
      }
    }
  }

  private syncUnits(game: RTSGame): void {
    const aliveIds = new Set<string>();
    const t = game.elapsedTime;

    const glbVer = glbRegistry.getVersion();
    for (const u of game.units) {
      if (!u.alive) continue;
      aliveIds.add(u.id);
      let rig = this.unitRigs.get(u.id);
      if (!game.fog.isUnitVisible(u)) {
        if (rig) rig.root.visible = false;
        continue;
      }
      if (!rig || rig.glbVersion !== glbVer) {
        if (rig) this.scene.remove(rig.root);
        rig = createUnitRig3D(u);
        this.scene.add(rig.root);
        this.unitRigs.set(u.id, rig);
      }

      rig.root.visible = true;
      rig.root.position.set(u.x, 0, u.y);
      // In Three.js our character faces +Z, while simulation facing 0 is +X -> yaw = Math.PI/2 - facing
      rig.body.rotation.y = Math.PI / 2 - u.facing;

      const moving = Math.hypot(u.vx, u.vy) > 6;
      const walkCycle = Math.sin(u.animTimer * 1.6);
      if (rig.legL && rig.legR) {
        rig.legL.rotation.x = moving ? walkCycle * 0.65 : 0;
        rig.legR.rotation.x = moving ? -walkCycle * 0.65 : 0;
      }
      if (rig.armL) {
        rig.armL.rotation.x = moving ? -walkCycle * 0.45 : 0;
      }
      if (rig.armR) {
        if (u.attackAnimTimer > 0) {
          rig.armR.rotation.x = -1.6 + Math.sin(u.attackAnimTimer * 24) * 1.4;
        } else {
          rig.armR.rotation.x = moving ? walkCycle * 0.45 : -0.12;
        }
      }
      if (rig.slashArc) {
        rig.slashArc.visible = u.attackAnimTimer > 0;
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
        rig.body.position.y = moving ? Math.abs(walkCycle) * 2.2 : 0;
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

    for (const [id, rig] of this.unitRigs.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(rig.root);
        this.unitRigs.delete(id);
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
        this.scene.add(g);
        this.lootMeshes.set(gi.id, g);
      }
      g.visible = game.fog.isWorldExplored(gi.x, gi.y);
      g.position.set(gi.x, Math.sin(game.elapsedTime * 4 + gi.x) * 2.5, gi.y);
      g.rotation.y = game.elapsedTime * 1.4;
    }
    for (const [id, g] of this.lootMeshes.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(g);
        this.lootMeshes.delete(id);
      }
    }
  }

  private syncProjectiles(game: RTSGame): void {
    const aliveIds = new Set<string>();
    for (const p of game.projectiles) {
      if (!p.alive) continue;
      aliveIds.add(p.id);
      let m = this.projectileMeshes.get(p.id);
      if (!m) {
        const col =
          p.type === 'fireball'
            ? 0xf97316
            : p.type === 'frostbolt' || p.type === 'lightning'
              ? 0x38bdf8
              : p.type === 'holy'
                ? 0xfef08a
                : p.type === 'venom'
                  ? 0x4ade80
                  : p.type === 'boulder'
                    ? 0xa8a29e
                    : 0xfde68a;
        const rad = p.type === 'boulder' ? 5 : 3;
        m = new THREE.Mesh(
          new THREE.SphereGeometry(rad, 8, 8),
          new THREE.MeshBasicMaterial({ color: col })
        );
        this.scene.add(m);
        this.projectileMeshes.set(p.id, m);
      }
      const arc = Math.sin(Math.min(1, p.progress) * Math.PI) * (p.arcHeight + 16);
      m.position.set(p.x, 14 + arc, p.y);
    }
    for (const [id, m] of this.projectileMeshes.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(m);
        this.projectileMeshes.delete(id);
      }
    }
  }

  private syncAreaEffects(game: RTSGame): void {
    const aliveIds = new Set<string>();
    for (const ae of game.areaEffects) {
      aliveIds.add(ae.id);
      let g = this.areaMeshes.get(ae.id);
      if (!g) {
        g = new THREE.Group();
        const col =
          ae.kind === 'blizzard'
            ? 0x38bdf8
            : ae.kind === 'earthquake'
              ? 0xd97706
              : ae.kind === 'healing_ward'
                ? 0x4ade80
                : 0x93c5fd;
        const disc = new THREE.Mesh(
          new THREE.CircleGeometry(ae.radius, 36),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.22, side: THREE.DoubleSide })
        );
        disc.rotation.x = -Math.PI / 2;
        disc.position.y = 2.0;
        const rim = new THREE.Mesh(
          new THREE.RingGeometry(ae.radius - 3, ae.radius, 36),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.72, side: THREE.DoubleSide })
        );
        rim.rotation.x = -Math.PI / 2;
        rim.position.y = 2.2;
        g.add(disc, rim);
        this.scene.add(g);
        this.areaMeshes.set(ae.id, g);
      }
      g.position.set(ae.x, 0, ae.y);
      g.rotation.y = game.elapsedTime * 1.2;
    }
    for (const [id, g] of this.areaMeshes.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(g);
        this.areaMeshes.delete(id);
      }
    }
  }

  private syncInteractiveMarkers(game: RTSGame, overlays: RenderOverlays3D): void {
    // Build Ghost
    if (overlays.buildGhost) {
      const def = BUILDINGS[overlays.buildGhost.defId];
      if (def) {
        const bw = def.tileW * TILE_SIZE;
        const bd = def.tileH * TILE_SIZE;
        this.buildGhostMesh.visible = true;
        this.buildGhostMesh.scale.set(bw, 1, bd);
        this.buildGhostMesh.position.set(
          (overlays.buildGhost.tileX + def.tileW / 2) * TILE_SIZE,
          10,
          (overlays.buildGhost.tileY + def.tileH / 2) * TILE_SIZE
        );
        (this.buildGhostMesh.material as THREE.MeshBasicMaterial).color.setHex(
          overlays.buildGhost.valid ? 0x4ade80 : 0xef4444
        );
      }
    } else {
      this.buildGhostMesh.visible = false;
    }

    // Spell targeting ring
    if (overlays.spellTarget) {
      this.spellRingMesh.visible = true;
      this.spellRingMesh.scale.setScalar(Math.max(24, overlays.spellTarget.radius));
      this.spellRingMesh.position.set(overlays.spellTarget.worldX, 2.5, overlays.spellTarget.worldY);
    } else {
      this.spellRingMesh.visible = false;
    }

    // Active Quest Objective 3D Beacon!
    const activeQuest = game.getActiveQuestStep();
    if (activeQuest && activeQuest.targetTileX !== undefined && activeQuest.targetTileY !== undefined) {
      this.questBeacon.visible = true;
      this.questBeacon.position.set(
        (activeQuest.targetTileX + 0.5) * TILE_SIZE,
        0,
        (activeQuest.targetTileY + 0.5) * TILE_SIZE
      );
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
      posArr.setXYZ(0, sb.x, 8, sb.y);
      posArr.setXYZ(1, sb.rallyX, 8, sb.rallyY);
      posArr.needsUpdate = true;
      this.rallyFlag.position.set(sb.rallyX, 0, sb.rallyY);
    } else {
      this.rallyLine.visible = false;
      this.rallyFlag.visible = false;
    }
  }

  // ==========================================
  // 2D SCREEN-SPACE OVERLAYS (CRISP UI BARS, VFX TEXT, LEFT/RIGHT DRAG BOXES)
  // ==========================================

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

      if (def.isGoldMine) {
        drawBadgeText(ctx, `🪙 金矿 ${b.goldRemaining ?? 0}`, proj.x, proj.y, '#fef08a');
      } else if (def.isFountain) {
        drawBadgeText(ctx, '💧 生命之泉', proj.x, proj.y, '#67e8f9');
      } else if (def.isShop) {
        drawBadgeText(ctx, '🏪 乱世商队', proj.x, proj.y, '#e9d5ff');
      } else if (def.isCapturableOutpost || def.isCityKeep || b.defId === 'exile_camp') {
        drawBadgeText(ctx, def.name, proj.x, proj.y - 8, b.team === 0 ? '#93c5fd' : '#fca5a5');
      }

      if (!def.isGoldMine && !def.isFountain && !def.isShop) {
        const showBar = game.selectedBuildingId === b.id || b.hp < b.maxHp || !b.completed || def.isCapturableOutpost || def.isCityKeep;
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

    // Unit Health Bars & Protagonist / Hero Badges
    for (const u of game.units) {
      if (!u.alive) continue;
      if (!game.fog.isUnitVisible(u)) continue;
      const def = getUnitDef(u.defId);
      const height = def.isFlying ? 60 : u.isHero || u.defId === 'warlord_boss' ? 48 : 36;
      const proj = this.worldToScreen(u.x, u.y, height, fullW, fullH);
      if (!proj.visible || proj.x < -40 || proj.x > fullW + 40 || proj.y < -20 || proj.y > fullH - 190) continue;

      const isSel = game.selectedUnitIds.has(u.id);
      if (isSel || u.hp < u.maxHp || u.isHero || u.defId === 'warlord_boss') {
        const bw = u.isHero || u.defId === 'warlord_boss' ? 46 : 30;
        const hpCol = u.isProtagonist ? '#facc15' : u.team === 0 ? '#22c55e' : u.team === 1 ? '#ef4444' : '#f59e0b';
        drawScreenBar(ctx, proj.x - bw / 2, proj.y, bw, u.isHero ? 5.5 : 4, u.hp / Math.max(1, u.maxHp), hpCol);
        if (u.maxMana > 0 && (u.isHero || isSel)) {
          drawScreenBar(ctx, proj.x - bw / 2, proj.y + 6, bw, 3, u.mana / u.maxMana, '#38bdf8');
        }
      }

      if (u.isProtagonist) {
        drawBadgeText(ctx, `👑 Lv.${u.heroLevel} ${def.name}`, proj.x, proj.y - 8, '#fef08a');
      } else if (u.isHero || u.defId === 'warlord_boss') {
        drawBadgeText(ctx, `Lv.${u.heroLevel} ${def.name}`, proj.x, proj.y - 8, u.team === 0 ? '#fde68a' : '#fca5a5');
      } else if (def.isWorker && isSel) {
        drawBadgeText(ctx, '非战斗工人', proj.x, proj.y - 7, '#a7f3d0');
      }
    }

    // Ground Item Labels
    for (const gi of game.groundItems) {
      if (!game.fog.isWorldExplored(gi.x, gi.y)) continue;
      const item = ITEMS[gi.defId];
      if (!item) continue;
      const proj = this.worldToScreen(gi.x, gi.y, 18, fullW, fullH);
      if (proj.visible) {
        drawBadgeText(ctx, `${item.icon} ${item.name}`, proj.x, proj.y, '#e9d5ff');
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

      if (v.kind === 'bolt' && v.x2 !== undefined && v.y2 !== undefined) {
        const p2 = this.worldToScreen(v.x2, v.y2, 16, fullW, fullH);
        ctx.strokeStyle = v.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo((p1.x + p2.x) / 2 + (Math.random() - 0.5) * 18, (p1.y + p2.y) / 2 + (Math.random() - 0.5) * 18);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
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
      } else if (v.kind === 'explosion' || v.kind === 'ice' || v.kind === 'heal') {
        ctx.fillStyle = v.color;
        ctx.beginPath();
        ctx.arc(p1.x, p1.y - t * 14, Math.max(3, v.size * 0.35 * (0.4 + t * 0.6)), 0, Math.PI * 2);
        ctx.fill();
      }

      if (v.text) {
        ctx.font = `bold ${Math.max(12, v.size)}px sans-serif`;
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
    this.syncFogTexture(game);
    const scaleX = size / game.worldWidth;
    const scaleY = size / game.worldHeight;

    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(this.terrainCanvas, 0, 0, size, size);
    ctx.drawImage(this.fogCanvas, 0, 0, size, size);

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
      if (b.team === 1 && !game.fog.isWorldExplored(b.x, b.y)) continue;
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
      } else if (b.defId === 'stone_wall') {
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(mx - 2, my - 2, 4, 4);
      } else {
        ctx.fillStyle = b.team === 0 ? '#60a5fa' : '#f87171';
        ctx.fillRect(mx - 3.5, my - 3.5, 7, 7);
      }
    }

    // Units
    for (const u of game.units) {
      if (!u.alive) continue;
      if (!game.fog.isUnitVisible(u)) continue;
      const mx = u.x * scaleX;
      const my = u.y * scaleY;
      ctx.fillStyle = u.isProtagonist ? '#facc15' : u.isHero ? '#fde047' : u.team === 0 ? '#93c5fd' : '#ef4444';
      const dot = u.isProtagonist ? 5 : u.isHero ? 4 : 2.2;
      ctx.fillRect(mx - dot / 2, my - dot / 2, dot, dot);
    }

    // Camera viewport rectangle
    const spanX = (540 / cam.zoom) * 1.15;
    const spanY = (540 / cam.zoom) * 0.78;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.5;
    ctx.strokeRect((cam.targetX - spanX / 2) * scaleX, (cam.targetY - spanY / 2) * scaleY, spanX * scaleX, spanY * scaleY);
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
