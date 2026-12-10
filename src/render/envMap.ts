import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/**
 * Soft studio reflections for close-up model views (portraits, icons, hero showcase), so metal
 * armour and gold trim read as metal instead of dark bronze. One prefiltered map per renderer.
 */
const cache = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();

export function applyStudioEnvironment(renderer: THREE.WebGLRenderer, scene: THREE.Scene, intensity = 0.55): void {
  let tex = cache.get(renderer);
  if (!tex) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    tex = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    cache.set(renderer, tex);
  }
  scene.environment = tex;
  scene.environmentIntensity = intensity;
}
