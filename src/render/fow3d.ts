import * as THREE from 'three';

/**
 * Shader-based Fog of War shared by every material in the battle scene.
 *
 * The simulation keeps a per-tile 3-state grid (0 unexplored / 1 explored / 2 visible).
 * We ease each tile toward its target brightness on the CPU (smooth reveal / re-fog),
 * upload it as a tiny linear-filtered texture and blur it once more in the fragment
 * shader, so the boundary is soft and round instead of tile-shaped. Because the fog is
 * applied inside the material shaders, trees, buildings and props in explored-but-not-
 * visible areas are dimmed too (true Warcraft III look) instead of being covered by a
 * flat overlay plane.
 */
export const fowUniforms = {
  uFowTex: { value: null as THREE.Texture | null },
  // xy = world origin (x, z), zw = 1 / world size
  uFowRect: { value: new THREE.Vector4(0, 0, 1, 1) },
  uFowTexel: { value: new THREE.Vector2(1, 1) },
  uFowEnabled: { value: 0 },
  uFowDark: { value: new THREE.Color(0x05070c) },
};

const FOW_VERTEX_PARS = /* glsl */ `
varying vec2 vFowXZ;
`;

const FOW_VERTEX_MAIN = /* glsl */ `
{
  vec4 fowWP = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    fowWP = instanceMatrix * fowWP;
  #endif
  fowWP = modelMatrix * fowWP;
  vFowXZ = fowWP.xz;
}
`;

export const FOW_FRAGMENT_PARS = /* glsl */ `
varying vec2 vFowXZ;
uniform sampler2D uFowTex;
uniform vec4 uFowRect;
uniform vec2 uFowTexel;
uniform float uFowEnabled;
uniform vec3 uFowDark;

float fowSample( vec2 xz ) {
  vec2 uv = ( xz - uFowRect.xy ) * uFowRect.zw;
  vec2 cuv = clamp( uv, vec2( 0.0 ), vec2( 1.0 ) );
  vec2 o = uFowTexel * 0.85;
  float s = texture2D( uFowTex, cuv ).r * 0.36;
  s += texture2D( uFowTex, cuv + vec2( o.x, 0.0 ) ).r * 0.12;
  s += texture2D( uFowTex, cuv - vec2( o.x, 0.0 ) ).r * 0.12;
  s += texture2D( uFowTex, cuv + vec2( 0.0, o.y ) ).r * 0.12;
  s += texture2D( uFowTex, cuv - vec2( 0.0, o.y ) ).r * 0.12;
  s += texture2D( uFowTex, cuv + o ).r * 0.04;
  s += texture2D( uFowTex, cuv - o ).r * 0.04;
  s += texture2D( uFowTex, cuv + vec2( o.x, -o.y ) ).r * 0.04;
  s += texture2D( uFowTex, cuv + vec2( -o.x, o.y ) ).r * 0.04;
  // Scenic border outside the playable map reads as dim "explored" scenery
  vec2 outside = max( max( -uv, uv - 1.0 ), vec2( 0.0 ) );
  float outD = max( outside.x, outside.y );
  s = mix( s, 0.42, smoothstep( 0.0, 0.06, outD ) );
  return s;
}

vec3 applyFow( vec3 col, vec2 xz ) {
  if ( uFowEnabled < 0.5 ) return col;
  float f = fowSample( xz );
  float lum = dot( col, vec3( 0.299, 0.587, 0.114 ) );
  vec3 explored = mix( vec3( lum ), col, 0.5 ) * 0.38 + uFowDark * 0.2;
  vec3 dark = uFowDark + min( col, vec3( 1.0 ) ) * 0.025;
  if ( f < 0.5 ) return mix( dark, explored, smoothstep( 0.0, 0.5, f ) );
  return mix( explored, col, smoothstep( 0.5, 0.98, f ) );
}
`;

export const FOW_FRAGMENT_APPLY = /* glsl */ `
gl_FragColor.rgb = applyFow( gl_FragColor.rgb, vFowXZ );
`;

/** Inject the fog-of-war code into a compiled three.js built-in shader. */
export function injectFowShader(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.uniforms.uFowTex = fowUniforms.uFowTex;
  shader.uniforms.uFowRect = fowUniforms.uFowRect;
  shader.uniforms.uFowTexel = fowUniforms.uFowTexel;
  shader.uniforms.uFowEnabled = fowUniforms.uFowEnabled;
  shader.uniforms.uFowDark = fowUniforms.uFowDark;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${FOW_VERTEX_PARS}`)
    .replace('#include <project_vertex>', `#include <project_vertex>\n${FOW_VERTEX_MAIN}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${FOW_FRAGMENT_PARS}`)
    .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${FOW_FRAGMENT_APPLY}`);
}

const patched = new WeakSet<THREE.Material>();

/** Patch one material (idempotent). Materials that already have a custom hook are skipped. */
export function patchMaterialFow(mat: THREE.Material): void {
  if (patched.has(mat)) return;
  patched.add(mat);
  if ((mat as THREE.ShaderMaterial).isShaderMaterial) return;
  if (mat.userData.fowCustom) return;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    injectFowShader(shader);
  };
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey()}|fow1`;
  mat.needsUpdate = true;
}

/** Patch every material below an object (call once when the object is created). */
export function patchObjectFow(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.material) return;
    if (Array.isArray(mesh.material)) mesh.material.forEach(patchMaterialFow);
    else patchMaterialFow(mesh.material);
  });
}

/**
 * CPU side: eases per-tile visibility and uploads it as a small texture.
 */
export class FowField {
  readonly width: number;
  readonly height: number;
  readonly texture: THREE.DataTexture;
  private cur: Float32Array;
  private data: Uint8Array;
  private initialized = false;
  /** Minimap-friendly canvas (alpha = darkness). */
  readonly minimapCanvas: HTMLCanvasElement;
  private miniCtx: CanvasRenderingContext2D;
  private miniImg: ImageData;

  constructor(width: number, height: number, worldW: number, worldH: number) {
    this.width = width;
    this.height = height;
    this.cur = new Float32Array(width * height);
    this.data = new Uint8Array(width * height * 4);
    this.texture = new THREE.DataTexture(this.data, width, height, THREE.RGBAFormat);
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.needsUpdate = true;
    fowUniforms.uFowTex.value = this.texture;
    fowUniforms.uFowRect.value.set(0, 0, 1 / worldW, 1 / worldH);
    fowUniforms.uFowTexel.value.set(1 / width, 1 / height);

    this.minimapCanvas = document.createElement('canvas');
    this.minimapCanvas.width = width;
    this.minimapCanvas.height = height;
    this.miniCtx = this.minimapCanvas.getContext('2d')!;
    this.miniImg = this.miniCtx.createImageData(width, height);
  }

  /** grid: 0 unexplored / 1 explored / 2 visible */
  update(grid: ArrayLike<number>, dt: number): void {
    const n = this.width * this.height;
    const reveal = Math.min(1, dt * 7.5);
    const hide = Math.min(1, dt * 2.2);
    const mini = this.miniImg.data;
    for (let i = 0; i < n; i++) {
      const s = grid[i];
      const target = s === 2 ? 1 : s === 1 ? 0.5 : 0;
      let c = this.cur[i];
      if (!this.initialized) c = target;
      else c += (target - c) * (target > c ? reveal : hide);
      this.cur[i] = c;
      const v = Math.round(c * 255);
      const p = i * 4;
      this.data[p] = v;
      this.data[p + 1] = v;
      this.data[p + 2] = v;
      this.data[p + 3] = 255;
      mini[p] = 6;
      mini[p + 1] = 9;
      mini[p + 2] = 16;
      mini[p + 3] = c >= 0.5 ? Math.round((1 - c) * 2 * 120) : Math.round(120 + (0.5 - c) * 2 * 115);
    }
    this.initialized = true;
    this.texture.needsUpdate = true;
    this.miniCtx.putImageData(this.miniImg, 0, 0);
  }
}
