import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

interface CachedGlbModel {
  template: THREE.Group;
  fileName: string;
}

/**
 * Zero-cost Custom .GLB Model Registry:
 * Allows players or artists to hot-swap any Hero, Unit, or Building with a free
 * CC0 .glb file (Blender / Kenney / Quaternius / Poly.pizza / Meshy) at runtime!
 */
class GlbModelRegistry {
  private loader = new GLTFLoader();
  private cache = new Map<string, CachedGlbModel>();
  private version = 0;

  getVersion(): number {
    return this.version;
  }

  hasCustomModel(defId: string): boolean {
    return this.cache.has(defId);
  }

  getFileName(defId: string): string | null {
    return this.cache.get(defId)?.fileName ?? null;
  }

  listCustomIds(): { defId: string; fileName: string }[] {
    return Array.from(this.cache.entries()).map(([defId, v]) => ({ defId, fileName: v.fileName }));
  }

  clearCustomModel(defId: string): void {
    if (this.cache.delete(defId)) {
      this.version++;
    }
  }

  async loadFromFile(defId: string, file: File, targetHeight = 36): Promise<void> {
    const buf = await file.arrayBuffer();
    await this.loadFromArrayBuffer(defId, buf, file.name, targetHeight);
  }

  async loadFromArrayBuffer(
    defId: string,
    buffer: ArrayBuffer,
    fileName: string,
    targetHeight = 36
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      this.loader.parse(
        buffer,
        '',
        (gltf) => {
          const wrapper = new THREE.Group();
          const model = gltf.scene;
          model.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
            }
          });

          // Normalize bounding box so bottom sits cleanly on Y=0 and height matches RTS scale
          const box = new THREE.Box3().setFromObject(model);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);

          const maxDim = Math.max(size.y, 0.001);
          const scale = targetHeight / maxDim;
          model.scale.setScalar(scale);
          model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
          wrapper.add(model);

          this.cache.set(defId, { template: wrapper, fileName });
          this.version++;
          resolve();
        },
        (err) => reject(err)
      );
    });
  }

  cloneModel(defId: string): THREE.Group | null {
    const item = this.cache.get(defId);
    if (!item) return null;
    return item.template.clone(true);
  }
}

export const glbRegistry = new GlbModelRegistry();
