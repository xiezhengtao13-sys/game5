import * as THREE from 'three';

/**
 * Fading footprints pressed into snow: one instanced quad per print in a ring buffer. Each print
 * stores its birth time and the shader fades it out, so nothing is updated per frame except the
 * time uniform and the few prints added since the last frame.
 */
const CAP = 900;
const LIFE = 9;

const VERT = /* glsl */ `
  attribute float aBirth;
  uniform float uTime;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    vUv = uv;
    float age = uTime - aBirth;
    vFade = aBirth < 0.0 ? 0.0 : clamp(1.0 - age / ${LIFE.toFixed(1)}, 0.0, 1.0);
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    vec2 p = vUv - 0.5;
    // Oval print, a little heavier at the heel
    float d = length(vec2(p.x * 2.1, p.y * 1.15 + 0.06 * sign(p.y)));
    float a = smoothstep(0.5, 0.32, d) * vFade * 0.55;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
  }
`;

export class SnowFootprints {
  readonly mesh: THREE.InstancedMesh;
  private readonly birth: THREE.InstancedBufferAttribute;
  private readonly mat: THREE.ShaderMaterial;
  private next = 0;
  private readonly dummy = new THREE.Object3D();
  /** Per unit: distance walked since its last print, and which foot is next. */
  private readonly stride = new Map<string, { lastX: number; lastY: number; acc: number; left: boolean }>();

  constructor() {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const births = new Float32Array(CAP).fill(-1);
    this.birth = new THREE.InstancedBufferAttribute(births, 1);
    this.birth.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aBirth', this.birth);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(0x7d8fa6) } },
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, this.mat, CAP);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    // Park every slot until it is used
    this.dummy.position.set(0, -9999, 0);
    this.dummy.updateMatrix();
    for (let i = 0; i < CAP; i++) this.mesh.setMatrixAt(i, this.dummy.matrix);
  }

  /**
   * Track a walking unit. `size` scales print size and spacing (heroes, beasts and riders leave
   * bigger, wider-spaced prints).
   */
  step(id: string, x: number, y: number, groundY: number, facing: number, size: number, time: number): void {
    let s = this.stride.get(id);
    if (!s) {
      s = { lastX: x, lastY: y, acc: 0, left: false };
      this.stride.set(id, s);
      return;
    }
    const d = Math.hypot(x - s.lastX, y - s.lastY);
    s.lastX = x;
    s.lastY = y;
    if (d > 40) return; // teleport / blink: no trail across the gap
    s.acc += d;
    const spacing = 11 * size;
    if (s.acc < spacing) return;
    s.acc -= spacing;
    s.left = !s.left;
    const side = (s.left ? 1 : -1) * 3.2 * size;
    const px = x + Math.cos(facing + Math.PI / 2) * side;
    const pz = y + Math.sin(facing + Math.PI / 2) * side;
    const i = this.next;
    this.next = (this.next + 1) % CAP;
    this.dummy.position.set(px, groundY + 0.35, pz);
    this.dummy.rotation.set(0, Math.PI / 2 - facing, 0);
    this.dummy.scale.set(3.4 * size, 1, 5.4 * size);
    this.dummy.updateMatrix();
    this.mesh.setMatrixAt(i, this.dummy.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.birth.setX(i, time);
    this.birth.needsUpdate = true;
  }

  forget(id: string): void {
    this.stride.delete(id);
  }

  update(time: number): void {
    this.mat.uniforms.uTime.value = time;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
