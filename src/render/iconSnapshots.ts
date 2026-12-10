import * as THREE from 'three';
import { applyStudioEnvironment } from './envMap';
import { BUILDINGS } from '../data/factions';
import { getUnitDef } from '../engine/combat';
import { createBuildingRig3D, createUnitRig3D } from './models3d';
import { makeDummyBuilding, makeDummyUnit } from './turntable3d';

/**
 * Tiny 3D model snapshots used as icons across the HUD and hub (command card, army chips,
 * selection cards, hero lists). Each model is rendered once into a shared offscreen canvas and
 * registered as a CSS class, so panels that diff their HTML stay cheap: markup only ever holds
 * `<i class="pi pi-u-footman"></i>`, never the image data.
 */

export type IconKind = 'unit' | 'building';

const SIZE = 112;
let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let stage: THREE.Group | null = null;
let failed = false;
let styleEl: HTMLStyleElement | null = null;
const ready = new Set<string>();

function setup(): boolean {
  if (renderer) return true;
  if (failed || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(SIZE, SIZE, false);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.3;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    scene = new THREE.Scene();
    applyStudioEnvironment(renderer, scene, 0.4);
    camera = new THREE.PerspectiveCamera(30, 1, 1, 2000);
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x334155, 1.1);
    const key = new THREE.DirectionalLight(0xfff1d6, 2.1);
    key.position.set(40, 70, 60);
    const rim = new THREE.DirectionalLight(0x7dd3fc, 1.4);
    rim.position.set(-50, 40, -40);
    scene.add(hemi, key, rim);
    stage = new THREE.Group();
    scene.add(stage);

    styleEl = document.createElement('style');
    styleEl.id = 'portrait-icons';
    document.head.appendChild(styleEl);
    return true;
  } catch {
    failed = true;
    renderer = null;
    return false;
  }
}

function className(kind: IconKind, defId: string): string {
  return `pi-${kind === 'unit' ? 'u' : 'b'}-${defId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

function snapshot(kind: IconKind, defId: string): string | null {
  if (!setup() || !renderer || !scene || !camera || !stage) return null;
  stage.clear();
  stage.rotation.set(0, 0, 0);
  try {
    if (kind === 'unit') {
      const dummy = makeDummyUnit(defId);
      const def = getUnitDef(defId);
      if (def.faction !== 'neutral') dummy.faction = def.faction;
      dummy.isHero = !!def.isHero;
      const rig = createUnitRig3D(dummy);
      rig.selectionRing.visible = false;
      if (rig.heroHalo) rig.heroHalo.visible = false;
      stage.add(rig.root);
    } else {
      const dummy = makeDummyBuilding(defId);
      const def = BUILDINGS[defId];
      if (def) {
        dummy.tileW = def.tileW;
        dummy.tileH = def.tileH;
        dummy.faction = def.faction === 'neutral' ? dummy.faction : def.faction;
      }
      const rig = createBuildingRig3D(dummy);
      rig.selectionRing.visible = false;
      if (rig.scaffold) rig.scaffold.visible = false;
      stage.add(rig.root);
    }
  } catch {
    return null;
  }
  // Three-quarter view, framed on the model's bounding box
  stage.rotation.y = kind === 'unit' ? 0.55 : 0.62;
  stage.updateMatrixWorld(true);
  const box = new THREE.Box3();
  stage.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.visible && o.renderOrder >= 0) {
      let vis = true;
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) vis = false;
      if (vis) box.expandByObject(o);
    }
  });
  if (box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const radius = Math.max(size.x, size.y, size.z) * 0.5;
  const pitch = kind === 'unit' ? 0.22 : 0.5;
  const dir = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch));
  let dist = radius / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const target = center.clone();
  // Two passes: project the box corners, then pull in / re-centre so the model fills the frame
  const corners: THREE.Vector3[] = [];
  for (let i = 0; i < 8; i++) {
    corners.push(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
  }
  const fill = kind === 'unit' ? 0.94 : 0.9;
  for (let pass = 0; pass < 3; pass++) {
    camera.position.copy(target).addScaledVector(dir, dist);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
    let minX = 1, maxX = -1, minY = 1, maxY = -1;
    for (const c of corners) {
      const p = c.clone().project(camera);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    const span = Math.max(maxX - minX, maxY - minY) / 2;
    // Shift the aim toward the projected centre, then scale the distance to the wanted fill
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dist;
    target.addScaledVector(right, ((minX + maxX) / 2) * halfH).addScaledVector(up, ((minY + maxY) / 2) * halfH);
    dist *= span / fill;
  }
  camera.position.copy(target).addScaledVector(dir, dist);
  camera.lookAt(target);
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  stage.clear();
  return url;
}

/** CSS class carrying the model snapshot, or '' when WebGL is unavailable. */
export function portraitClass(kind: IconKind, defId: string): string {
  const cls = className(kind, defId);
  if (ready.has(cls)) return cls;
  if (failed) return '';
  const url = snapshot(kind, defId);
  if (!url || !styleEl) {
    if (!renderer) failed = true;
    return '';
  }
  styleEl.appendChild(document.createTextNode(`.${cls}{background-image:url(${url})}\n`));
  ready.add(cls);
  return cls;
}

/** Inline icon markup: the 3D snapshot when available, otherwise the emoji fallback. */
export function portraitIcon(kind: IconKind, defId: string, fallback: string, extraClass = ''): string {
  const cls = portraitClass(kind, defId);
  return cls ? `<i class="pi ${cls} ${extraClass}"></i>` : fallback;
}

/** Render a batch of icons in idle slices so the first panel that needs them does not hitch. */
export function prewarmPortraits(list: Array<[IconKind, string]>): void {
  const todo = list.filter(([k, id]) => !ready.has(className(k, id)));
  const step = (): void => {
    const start = performance.now();
    while (todo.length && performance.now() - start < 12) {
      const [k, id] = todo.shift()!;
      portraitClass(k, id);
    }
    if (todo.length && !failed) setTimeout(step, 40);
  };
  if (todo.length) setTimeout(step, 60);
}
