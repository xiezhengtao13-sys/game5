import * as THREE from 'three';
import type { RTSGame } from '../engine/game';
import { TILE_SIZE } from '../engine/fog';
import type { TreeNode } from '../types';
import { createTreeMesh3D } from './models3d';

const CHUNK = 24;
type Part = { mesh: THREE.InstancedMesh; local: THREE.Matrix4 };
type Grove = { trees: TreeNode[]; parts: Part[] };

// Trees never move between tiles. Keep spatial batches small enough for Three's
// camera and shadow frusta to reject distant groups independently.
export class ForestInstances {
  private readonly groves: Grove[] = [];
  private readonly transform = new THREE.Object3D();
  private readonly matrix = new THREE.Matrix4();
  private readonly geometries = new Set<THREE.BufferGeometry>();

  constructor(scene: THREE.Scene, trees: TreeNode[], template = createTreeMesh3D) {
    const groups = new Map<string, TreeNode[]>();
    const models = new Map<number, THREE.Group>();
    for (const tree of trees) {
      const key = [Math.floor(tree.tileX / CHUNK), Math.floor(tree.tileY / CHUNK), tree.variant].join(':');
      const group = groups.get(key) ?? [];
      group.push(tree);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      const first = group[0];
      const model = models.get(first.variant) ?? template(first.variant);
      models.set(first.variant, model);
      model.updateMatrixWorld(true);
      const parts: Part[] = [];
      const center = new THREE.Vector3(
        (Math.floor(first.tileX / CHUNK) + 0.5) * CHUNK * TILE_SIZE, 26,
        (Math.floor(first.tileY / CHUNK) + 0.5) * CHUNK * TILE_SIZE,
      );
      model.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        this.geometries.add(child.geometry);
        const mesh = new THREE.InstancedMesh(child.geometry, child.material, group.length);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.castShadow = child.castShadow;
        mesh.receiveShadow = child.receiveShadow;
        mesh.boundingSphere = new THREE.Sphere(center, CHUNK * TILE_SIZE / Math.SQRT2 + 64);
        mesh.count = 0;
        scene.add(mesh);
        parts.push({ mesh, local: child.matrixWorld.clone() });
      });
      this.groves.push({ trees: group, parts });
    }
  }

  sync(game: { elapsedTime: number; fog: Pick<RTSGame['fog'], 'isWorldExplored'> }): void {
    const obj = this.transform;
    for (const { trees, parts } of this.groves) {
      let count = 0;
      for (const t of trees) {
        if (!t.alive || !game.fog.isWorldExplored(t.x, t.y)) continue;
        obj.position.set(t.x, 0, t.y);
        obj.scale.setScalar(0.65 + 0.35 * (t.lumber / t.maxLumber));
        obj.rotation.set(0, (t.tileX * 1.7 + t.tileY * 0.9) % (Math.PI * 2),
          Math.sin(game.elapsedTime * 1.5 + t.tileX) * 0.03);
        obj.updateMatrix();
        for (const part of parts) {
          part.mesh.setMatrixAt(count, this.matrix.multiplyMatrices(obj.matrix, part.local));
        }
        count++;
      }
      for (const { mesh } of parts) {
        mesh.visible = count > 0;
        mesh.count = count;
        if (count) mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    for (const { parts } of this.groves) {
      for (const { mesh } of parts) {
        mesh.removeFromParent();
        mesh.dispose();
      }
    }
    // Palette materials are shared with other models.
    for (const geometry of this.geometries) geometry.dispose();
  }
}

const colors: Record<string, number> = {
  fireball: 0xf97316, frostbolt: 0x38bdf8, lightning: 0x38bdf8,
  holy: 0xfef08a, venom: 0x4ade80, boulder: 0xa8a29e,
};

export class ProjectileInstances {
  private readonly geometry = new THREE.SphereGeometry(1, 8, 8);
  private readonly material = new THREE.MeshBasicMaterial();
  private readonly matrix = new THREE.Matrix4();
  private readonly color = new THREE.Color();
  private mesh?: THREE.InstancedMesh;

  constructor(private readonly scene: THREE.Scene) {}

  sync(game: { projectiles: RTSGame['projectiles']; fog: Pick<RTSGame['fog'], 'isWorldVisible'> }): void {
    const length = game.projectiles.length;
    if (!length) {
      if (this.mesh) this.mesh.visible = false;
      return;
    }
    if (!this.mesh || this.mesh.instanceMatrix.count < length) {
      this.mesh?.removeFromParent();
      this.mesh?.dispose();
      const capacity = Math.max(32, THREE.MathUtils.ceilPowerOfTwo(length));
      this.mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
      this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.mesh.frustumCulled = false;
      this.scene.add(this.mesh);
    }
    const mesh = this.mesh;
    let count = 0;
    for (const p of game.projectiles) {
      if (!p.alive || (p.team !== 0 && !game.fog.isWorldVisible(p.x, p.y))) continue;
      const arc = Math.sin(Math.min(1, p.progress) * Math.PI) * (p.arcHeight + 16);
      const r = p.type === 'boulder' ? 5 : 3;
      this.matrix.makeScale(r, r, r).setPosition(p.x, 14 + arc, p.y);
      mesh.setMatrixAt(count, this.matrix);
      mesh.setColorAt(count++, this.color.setHex(colors[p.type] ?? 0xfde68a));
    }
    mesh.visible = count > 0;
    mesh.count = count;
    if (count) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh?.removeFromParent();
    this.mesh?.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
