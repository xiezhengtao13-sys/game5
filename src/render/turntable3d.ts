import * as THREE from 'three';
import { applyStudioEnvironment } from './envMap';
import type { BuildingEntity, UnitEntity } from '../types';
import { createBuildingRig3D, createUnitRig3D, type UnitRig3D } from './models3d';

export function makeDummyUnit(defId: string): UnitEntity {
  const isHero = ['paladin', 'archmage', 'blademaster', 'farseer', 'warlord_boss'].includes(defId);
  const isOrc = ['blademaster', 'farseer', 'grunt', 'headhunter', 'raider', 'wind_rider', 'warlord_boss', 'bandit_chief', 'peon'].includes(defId);
  return {
    id: `preview_${defId}`,
    defId,
    team: defId === 'warlord_boss' || defId === 'bandit_chief' ? 1 : 0,
    faction: isOrc ? 'orc' : 'human',
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    facing: 0,
    hp: 500,
    maxHp: 500,
    mana: 200,
    maxMana: 200,
    attackCooldown: 0,
    animTimer: 0,
    attackAnimTimer: 0,
    order: { type: 'idle' },
    path: [],
    pathIndex: 0,
    repathTimer: 0,
    carryAmount: 0,
    harvestTimer: 0,
    isHero,
    heroLevel: 1,
    heroLevelCap: 5,
    heroXp: 0,
    heroXpToNext: 200,
    skillPoints: 0,
    abilityLevels: {},
    abilityCooldowns: {},
    inventory: [null, null, null, null, null, null],
    buffs: [],
    lastHitTime: -99,
    alive: true,
    corpseTimer: 0,
  };
}

export function makeDummyBuilding(defId: string): BuildingEntity {
  const isOrc = ['great_hall', 'stronghold', 'bandit_outpost', 'warlord_citadel', 'watch_tower'].includes(defId);
  return {
    id: `preview_b_${defId}`,
    defId,
    team: defId === 'warlord_citadel' || defId === 'bandit_outpost' ? 1 : 0,
    faction: isOrc ? 'orc' : 'human',
    tileX: 0,
    tileY: 0,
    tileW: defId === 'warlord_citadel' ? 4 : 3,
    tileH: defId === 'warlord_citadel' ? 4 : 3,
    x: 0,
    y: 0,
    hp: 1500,
    maxHp: 1500,
    completed: true,
    buildProgress: 1,
    attackCooldown: 0,
    rallyX: 0,
    rallyY: 0,
    queue: [],
    alive: true,
    lastHitTime: -99,
  };
}

/**
 * Interactive 360-degree 3D Hero / Unit / Building Showcase Turntable for the Citadel Hub
 * and Custom .GLB Model Workshop!
 */
export class Showcase3DViewer {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private stage: THREE.Group;
  private currentUnitRig: UnitRig3D | null = null;
  private currentId = '';
  private yaw = 0.45;
  private dragging = false;
  private lastX = 0;
  private attackTimer = 0;
  private rafId = 0;
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, initialDefId = 'paladin', kind: 'unit' | 'building' = 'unit') {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.32;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1222);
    applyStudioEnvironment(this.renderer, this.scene, 0.42);

    this.camera = new THREE.PerspectiveCamera(36, Math.max(1, canvas.width) / Math.max(1, canvas.height), 5, 1000);

    // Studio 3-point medieval dramatic lighting
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x334155, 1.15);
    const key = new THREE.DirectionalLight(0xfff1d0, 2.2);
    key.position.set(60, 110, 90);
    // Soft frontal fill so faces and armour read even when the model turns away from the key light
    const front = new THREE.DirectionalLight(0xf8fafc, 0.7);
    front.position.set(0, 40, 120);
    this.scene.add(front);
    key.castShadow = true;
    const rim = new THREE.DirectionalLight(0x38bdf8, 1.1);
    rim.position.set(-70, 60, -80);
    const warmFill = new THREE.PointLight(0xf59e0b, 0.9, 180);
    warmFill.position.set(45, 25, 35);
    this.scene.add(hemi, key, rim, warmFill);

    // Ornate circular stone showcase pedestal
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(28, 32, 6, 32),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7, metalness: 0.25 })
    );
    pedestal.position.y = -3;
    pedestal.receiveShadow = true;
    const goldRim = new THREE.Mesh(
      new THREE.TorusGeometry(28.5, 0.9, 8, 36),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.25, metalness: 0.85 })
    );
    goldRim.rotation.x = Math.PI / 2;
    goldRim.position.y = 0;
    this.scene.add(pedestal, goldRim);

    this.stage = new THREE.Group();
    this.scene.add(this.stage);

    this.setModel(initialDefId, kind);
    this.bindPointer();
    this.loop(performance.now());
  }

  private bindPointer(): void {
    this.canvas.addEventListener('mousedown', (e) => {
      this.dragging = true;
      this.lastX = e.clientX;
    });
    window.addEventListener('mousemove', this.onMove);
    window.addEventListener('mouseup', this.onUp);
  }

  private onMove = (e: MouseEvent): void => {
    if (!this.dragging) return;
    this.yaw += (e.clientX - this.lastX) * 0.014;
    this.lastX = e.clientX;
  };

  private onUp = (): void => {
    this.dragging = false;
  };

  triggerAttackDemo(): void {
    this.attackTimer = 0.55;
  }

  setModel(defId: string, kind: 'unit' | 'building' = 'unit'): void {
    this.currentId = `${kind}:${defId}`;
    this.stage.clear();
    this.currentUnitRig = null;

    if (kind === 'unit') {
      const rig = createUnitRig3D(makeDummyUnit(defId));
      rig.selectionRing.visible = false;
      this.currentUnitRig = rig;
      this.stage.add(rig.root);
      // Frame the whole model: heroes and big monsters are much taller than a footman
      const box = new THREE.Box3().setFromObject(rig.root);
      const hgt = Math.max(20, box.max.y - Math.max(0, box.min.y));
      const cy = Math.max(0, box.min.y) + hgt * 0.48;
      const dist = Math.max(70, hgt * 2.75);
      this.camera.position.set(0, cy + hgt * 0.42, dist);
      this.camera.lookAt(0, cy, 0);
    } else {
      const rig = createBuildingRig3D(makeDummyBuilding(defId));
      rig.selectionRing.visible = false;
      rig.root.scale.setScalar(0.45);
      this.stage.add(rig.root);
      this.camera.position.set(0, 48, 108);
      this.camera.lookAt(0, 18, 0);
    }
  }

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    // A viewer kept alive across hub re-renders idles while it is detached
    if (!this.canvas.isConnected) return;
    const t = now / 1000;
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    if (rect && rect.width > 40 && rect.height > 40) {
      const w = Math.floor(rect.width);
      const h = Math.floor(rect.height);
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
      }
    }

    if (!this.dragging) {
      this.yaw += 0.008;
    }
    this.stage.rotation.y = this.yaw;

    if (this.currentUnitRig) {
      const rig = this.currentUnitRig;
      if (this.attackTimer > 0) {
        this.attackTimer = Math.max(0, this.attackTimer - 0.016);
        if (rig.armR) rig.armR.rotation.x = -1.7 + Math.sin(this.attackTimer * 18) * 1.4;
        if (rig.slashArc) {
          rig.slashArc.visible = true;
          rig.slashArc.rotation.z = this.attackTimer * 14;
        }
      } else {
        if (rig.armR) rig.armR.rotation.x = -0.1 + Math.sin(t * 2.2) * 0.08;
        if (rig.slashArc) rig.slashArc.visible = false;
      }
      if (rig.cape) rig.cape.rotation.x = 0.14 + Math.sin(t * 3.5) * 0.06;
      if (rig.orb) rig.orb.rotation.y = t * 2.4;
      if (rig.wingL && rig.wingR) {
        const f = Math.sin(t * 7) * 0.45;
        rig.wingL.rotation.z = f;
        rig.wingR.rotation.z = -f;
      }
    }

    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('mousemove', this.onMove);
    window.removeEventListener('mouseup', this.onUp);
    this.renderer.dispose();
  }

  getCurrentId(): string {
    return this.currentId;
  }
}

/**
 * Live animated 3D portrait camera for the battle HUD.
 */
export class Portrait3DViewer {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private stage: THREE.Group;
  private currentKey = '';
  private rig: UnitRig3D | null = null;
  /** Units hiding behind a big shield turn their weapon side to the portrait camera. */
  private baseYaw = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setSize(canvas.width, canvas.height, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x090f1d);
    applyStudioEnvironment(this.renderer, this.scene, 0.25);

    this.camera = new THREE.PerspectiveCamera(34, 1, 2, 400);
    this.camera.position.set(0, 32, 42);
    this.camera.lookAt(0, 27, 0);

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.95);
    const key = new THREE.DirectionalLight(0xffefc2, 1.9);
    key.position.set(28, 52, 46);
    const rim = new THREE.DirectionalLight(0x38bdf8, 1.2);
    rim.position.set(-34, 30, -32);
    this.scene.add(hemi, key, rim);

    this.stage = new THREE.Group();
    this.scene.add(this.stage);
  }

  renderPortrait(defId: string, time: number, isBuilding = false): void {
    const key = `${isBuilding ? 'b' : 'u'}:${defId}`;
    if (this.currentKey !== key) {
      this.currentKey = key;
      this.stage.clear();
      this.rig = null;
      this.baseYaw = 0;
      if (isBuilding) {
        const bRig = createBuildingRig3D(makeDummyBuilding(defId));
        bRig.selectionRing.visible = false;
        bRig.root.scale.setScalar(0.32);
        this.stage.add(bRig.root);
        this.camera.position.set(24, 30, 52);
        this.camera.lookAt(0, 12, 0);
      } else {
        const uRig = createUnitRig3D(makeDummyUnit(defId));
        uRig.selectionRing.visible = false;
        if (uRig.heroHalo) uRig.heroHalo.visible = false;
        this.rig = uRig;
        this.baseYaw = defId === 'grunt' ? 0.8 : 0;
        this.stage.add(uRig.root);
        // Frame head and shoulders wherever the head actually is (mounted riders sit high,
        // heroes are scaled up), and pivot the idle sway around it.
        this.stage.updateMatrixWorld(true);
        const head = new THREE.Vector3();
        if (uRig.head) {
          uRig.head.getWorldPosition(head);
        } else {
          const box = new THREE.Box3().setFromObject(uRig.root);
          head.set((box.min.x + box.max.x) / 2, box.max.y - (box.max.y - box.min.y) * 0.2, (box.min.z + box.max.z) / 2);
        }
        uRig.root.position.x -= head.x;
        uRig.root.position.z -= head.z;
        const sc = uRig.baseScale || 1;
        const dist = 37 * sc;
        this.camera.position.set(dist * 0.16, head.y + 5.5 * sc, dist);
        this.camera.lookAt(0, head.y - 3 * sc, 0);
      }
    }

    this.stage.rotation.y = this.baseYaw + Math.sin(time * 0.9) * (this.baseYaw ? 0.18 : 0.35);
    if (this.rig) {
      this.rig.body.position.y = Math.sin(time * 2.6) * 0.8;
      if (this.rig.orb) this.rig.orb.rotation.y = time * 2.5;
    }
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.renderer.dispose();
  }
}
