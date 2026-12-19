import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { ForestInstances, ProjectileInstances } from '../src/render/battleInstances';
import { CanvasBattle } from '../src/render/canvasBattle';
import type { Projectile } from '../src/types';

it('batches a volley and releases replaced instance buffers', () => {
  const scene = new THREE.Scene();
  const shots = new ProjectileInstances(scene);
  const p = { alive: true, x: 64, y: 48, type: 'boulder', progress: 0.5, arcHeight: 20, team: 0 } as Projectile;
  const game = { projectiles: [p], fog: { isWorldVisible: () => false } };
  shots.sync(game);
  const first = scene.children[0] as THREE.InstancedMesh;
  const disposed = vi.spyOn(first, 'dispose');
  const matrix = new THREE.Matrix4();
  first.getMatrixAt(0, matrix);
  expect(matrix.elements.slice(12, 15)).toEqual([64, 50, 48]);
  game.projectiles = Array(100).fill(p);
  game.projectiles.push({ ...p, team: 1 }, { ...p, alive: false });
  shots.sync(game);
  expect(disposed).toHaveBeenCalledOnce();
  expect(scene.children).toHaveLength(1);
  expect((scene.children[0] as THREE.InstancedMesh).count).toBe(100);
  game.projectiles = [];
  shots.sync(game);
  expect(scene.children[0].visible).toBe(false);
  shots.dispose();
  expect(scene.children).toHaveLength(0);
});

it('batches trees by chunk and respects exploration and harvesting', () => {
  const scene = new THREE.Scene();
  const trees = [1, 2, 3, 48].map(tileX => ({
    tileX, tileY: 1, x: tileX * 32 + 16, y: 48, lumber: 50, maxLumber: 50,
    variant: 0, alive: true, id: String(tileX),
  }));
  const game = { trees, elapsedTime: 0, fog: { isWorldExplored: (x: number) => x < 100 } };
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshBasicMaterial();
  const dispose = vi.spyOn(geometry, 'dispose');
  const forest = new ForestInstances(scene, trees, () => new THREE.Group().add(new THREE.Mesh(geometry, material)));
  forest.sync(game);
  expect(scene.children.map(m => (m as THREE.InstancedMesh).count)).toEqual([2, 0]);
  trees[0].alive = false;
  forest.sync(game);
  expect((scene.children[0] as THREE.InstancedMesh).count).toBe(1);
  forest.dispose();
  expect(dispose).toHaveBeenCalledOnce();
  expect(scene.children).toHaveLength(0);
});

it('inverts screen selection after 2D pan and zoom', () => {
  const cam = { targetX: 640, targetY: 480, zoom: 1.4, viewW: 1200, viewH: 800 };
  const view = Object.assign(Object.create(CanvasBattle.prototype), { cam }) as CanvasBattle;
  for (const zoom of [0.68, 1, 1.5]) {
    cam.zoom = zoom;
    cam.targetX += 90;
    const p = view.worldToScreen(640, 520);
    expect(p.visible).toBe(true);
    const world = view.screenToWorld(p.x, p.y);
    expect(world.x).toBeCloseTo(640);
    expect(world.y).toBeCloseTo(520);
  }
});
