import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TILE_SIZE } from '../engine/fog';
import type { RTSGame } from '../engine/game';
import { FOW_FRAGMENT_PARS, fowUniforms, injectFowShader, patchMaterialFow } from './fow3d';

/**
 * Stylized heightfield terrain:
 * - Smoothly blended ground layers (grass / forest floor / dirt road / cobblestone / riverbank)
 *   computed per-pixel in the shader from a blurred "splat" texture + procedural noise,
 *   so there are no tile-shaped edges at any zoom level.
 * - River channels are carved into the heightfield and filled with an animated water surface.
 * - A scenic hill & forest border surrounds the playable map instead of an empty void.
 * Gameplay stays 2D: the renderer simply samples heightAt() to stand objects on the ground.
 */

const SUB = 4; // splat/field samples per tile
const STEP = 12; // heightfield vertex spacing (world units)
const BORDER = 640; // scenic border width outside the playable map
export const WATER_LEVEL = -6.5;
/** Maple, rowan and birch crowns for autumn maps: scarlet, ember, orange, amber, gold. */
export const AUTUMN_CROWNS = [0xc0391b, 0xd4581f, 0xe07b26, 0xe5a332, 0xd8b53e, 0x9e2d1a];

// ---------- deterministic CPU noise (mirrors the GLSL noise closely enough) ----------
function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
function vnoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm(x: number, y: number, oct = 4): number {
  let v = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    v += amp * vnoise(x * f, y * f);
    f *= 2.03;
    amp *= 0.5;
  }
  return v;
}
function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function gaussianBlur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.ceil(sigma * 2.5));
  const k: number[] = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k.push(v);
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let i = -r; i <= r; i++) {
        const xx = Math.min(w - 1, Math.max(0, x + i));
        acc += src[y * w + xx] * k[i + r];
      }
      tmp[y * w + x] = acc;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let i = -r; i <= r; i++) {
        const yy = Math.min(h - 1, Math.max(0, y + i));
        acc += tmp[yy * w + x] * k[i + r];
      }
      out[y * w + x] = acc;
    }
  }
  return out;
}

const GLSL_NOISE = /* glsl */ `
float tHash( vec2 p ) {
  p = fract( p * vec2( 123.34, 456.21 ) );
  p += dot( p, p + 45.32 );
  return fract( p.x * p.y );
}
float tNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  vec2 u = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( tHash( i ), tHash( i + vec2( 1.0, 0.0 ) ), u.x ),
              mix( tHash( i + vec2( 0.0, 1.0 ) ), tHash( i + vec2( 1.0, 1.0 ) ), u.x ), u.y );
}
float tFbm( vec2 p ) {
  float v = 0.0;
  float a = 0.5;
  for ( int i = 0; i < 4; i++ ) {
    v += a * tNoise( p );
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}
vec3 sl( vec3 c ) { return pow( c, vec3( 2.2 ) ); }
// Voronoi cobbles: x = distance to cell border, y = cell random id
vec2 tVoronoi( vec2 p ) {
  vec2 n = floor( p );
  vec2 f = fract( p );
  float f1 = 8.0;
  float f2 = 8.0;
  vec2 id = n;
  for ( int j = -1; j <= 1; j++ ) {
    for ( int i = -1; i <= 1; i++ ) {
      vec2 g = vec2( float( i ), float( j ) );
      vec2 o = vec2( tHash( n + g ), tHash( n + g + 7.31 ) );
      vec2 r = g + o * 0.85 - f;
      float d = dot( r, r );
      if ( d < f1 ) { f2 = f1; f1 = d; id = n + g; }
      else if ( d < f2 ) { f2 = d; }
    }
  }
  return vec2( sqrt( f2 ) - sqrt( f1 ), tHash( id ) );
}
`;

export interface BridgeSpan {
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  length: number;
  width: number;
}

export class Terrain3D {
  readonly group = new THREE.Group();
  readonly worldW: number;
  readonly worldH: number;
  readonly minimapCanvas: HTMLCanvasElement;
  readonly waterMaterial: THREE.ShaderMaterial;
  /** Snow-covered palette (winter maps). */
  readonly winter: boolean;
  /** Golden grass and fallen maple leaves (autumn maps). */
  readonly autumn: boolean;

  private tilesW: number;
  private tilesH: number;
  private fw: number;
  private fh: number;
  private waterF: Float32Array;
  private dirtF: Float32Array;
  private stoneF: Float32Array;
  private forestF: Float32Array;
  private bridgeTiles: Uint8Array;

  private hgW: number;
  private hgH: number;
  private heights: Float32Array;
  private splatTex: THREE.DataTexture;

  constructor(game: RTSGame) {
    this.winter = game.map.biome === 'winter';
    this.autumn = game.map.biome === 'autumn';
    this.tilesW = game.grid.width;
    this.tilesH = game.grid.height;
    this.worldW = game.worldWidth;
    this.worldH = game.worldHeight;
    this.fw = this.tilesW * SUB;
    this.fh = this.tilesH * SUB;

    // ---------- 1. Classify tiles into blurred layer weights ----------
    const n = this.fw * this.fh;
    const water = new Float32Array(n);
    const dirt = new Float32Array(n);
    const stone = new Float32Array(n);
    const forest = new Float32Array(n);
    this.bridgeTiles = new Uint8Array(this.tilesW * this.tilesH);
    for (let fy = 0; fy < this.fh; fy++) {
      for (let fx = 0; fx < this.fw; fx++) {
        const tx = Math.floor(fx / SUB);
        const ty = Math.floor(fy / SUB);
        const t = game.grid.getTerrain(tx, ty);
        const i = fy * this.fw + fx;
        if (t === 'water' || t === 'bridge') water[i] = 1;
        else if (t === 'dirt' || t === 'blight') dirt[i] = 1;
        else if (t === 'stone') stone[i] = 1;
        else if (t === 'forest') forest[i] = 1;
        if (t === 'bridge') this.bridgeTiles[ty * this.tilesW + tx] = 1;
      }
    }
    this.waterF = gaussianBlur(water, this.fw, this.fh, SUB * 0.85);
    this.dirtF = gaussianBlur(dirt, this.fw, this.fh, SUB * 0.6);
    this.stoneF = gaussianBlur(stone, this.fw, this.fh, SUB * 0.75);
    this.forestF = gaussianBlur(forest, this.fw, this.fh, SUB * 0.9);

    const splat = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      splat[i * 4] = Math.round(this.dirtF[i] * 255);
      splat[i * 4 + 1] = Math.round(this.stoneF[i] * 255);
      splat[i * 4 + 2] = Math.round(this.waterF[i] * 255);
      splat[i * 4 + 3] = Math.round(this.forestF[i] * 255);
    }
    this.splatTex = new THREE.DataTexture(splat, this.fw, this.fh, THREE.RGBAFormat);
    this.splatTex.magFilter = THREE.LinearFilter;
    this.splatTex.minFilter = THREE.LinearFilter;
    this.splatTex.wrapS = THREE.ClampToEdgeWrapping;
    this.splatTex.wrapT = THREE.ClampToEdgeWrapping;
    this.splatTex.needsUpdate = true;

    // ---------- 2. Heightfield ----------
    const x0 = -BORDER;
    const z0 = -BORDER;
    this.hgW = Math.ceil((this.worldW + BORDER * 2) / STEP) + 1;
    this.hgH = Math.ceil((this.worldH + BORDER * 2) / STEP) + 1;
    this.heights = new Float32Array(this.hgW * this.hgH);
    for (let j = 0; j < this.hgH; j++) {
      for (let i = 0; i < this.hgW; i++) {
        this.heights[j * this.hgW + i] = this.computeHeight(x0 + i * STEP, z0 + j * STEP);
      }
    }

    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(this.hgW * this.hgH * 3);
    for (let j = 0; j < this.hgH; j++) {
      for (let i = 0; i < this.hgW; i++) {
        const k = (j * this.hgW + i) * 3;
        pos[k] = x0 + i * STEP;
        pos[k + 1] = this.heights[j * this.hgW + i];
        pos[k + 2] = z0 + j * STEP;
      }
    }
    const idx = new Uint32Array((this.hgW - 1) * (this.hgH - 1) * 6);
    let p = 0;
    for (let j = 0; j < this.hgH - 1; j++) {
      for (let i = 0; i < this.hgW - 1; i++) {
        const a = j * this.hgW + i;
        const b = a + 1;
        const c = a + this.hgW;
        const d = c + 1;
        idx[p++] = a;
        idx[p++] = c;
        idx[p++] = b;
        idx[p++] = b;
        idx[p++] = c;
        idx[p++] = d;
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();

    const groundMat = this.createGroundMaterial();
    const ground = new THREE.Mesh(geo, groundMat);
    ground.receiveShadow = true;
    this.group.add(ground);

    // ---------- 3. Water ----------
    this.waterMaterial = this.createWaterMaterial();
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (let ty = 0; ty < this.tilesH; ty++) {
      for (let tx = 0; tx < this.tilesW; tx++) {
        const t = game.grid.getTerrain(tx, ty);
        if (t !== 'water' && t !== 'bridge') continue;
        minX = Math.min(minX, tx);
        minZ = Math.min(minZ, ty);
        maxX = Math.max(maxX, tx + 1);
        maxZ = Math.max(maxZ, ty + 1);
      }
    }
    if (minX < Infinity) {
      const pad = 3;
      const wx0 = (minX - pad) * TILE_SIZE;
      const wz0 = (minZ - pad) * TILE_SIZE;
      const ww = (maxX - minX + pad * 2) * TILE_SIZE;
      const wh = (maxZ - minZ + pad * 2) * TILE_SIZE;
      const wgeo = new THREE.PlaneGeometry(ww, wh, 1, 1);
      wgeo.rotateX(-Math.PI / 2);
      const wmesh = new THREE.Mesh(wgeo, this.waterMaterial);
      wmesh.position.set(wx0 + ww / 2, WATER_LEVEL, wz0 + wh / 2);
      wmesh.renderOrder = 2;
      this.group.add(wmesh);
    }

    // ---------- 4. Scenic border forest + rocks, and grass tufts inside the map ----------
    this.buildBorderDecor();
    if (!this.winter) this.buildGrassTufts(game);

    // ---------- 5. Minimap terrain image ----------
    this.minimapCanvas = this.buildMinimapCanvas();
  }

  // ---------------------------------------------------------------------------
  // Height queries
  // ---------------------------------------------------------------------------

  private sampleField(f: Float32Array, wx: number, wz: number): number {
    const fx = Math.max(0, Math.min(this.fw - 1.001, (wx / TILE_SIZE) * SUB - 0.5));
    const fz = Math.max(0, Math.min(this.fh - 1.001, (wz / TILE_SIZE) * SUB - 0.5));
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const a = f[iz * this.fw + ix];
    const b = f[iz * this.fw + ix + 1];
    const c = f[(iz + 1) * this.fw + ix];
    const d = f[(iz + 1) * this.fw + ix + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }

  private outsideDistance(wx: number, wz: number): number {
    const dx = Math.max(0, -wx, wx - this.worldW);
    const dz = Math.max(0, -wz, wz - this.worldH);
    return Math.hypot(dx, dz);
  }

  private computeHeight(wx: number, wz: number): number {
    const dOut = this.outsideDistance(wx, wz);
    const outFade = 1 - smoothstep(0, 80, dOut);
    const w = this.sampleField(this.waterF, wx, wz) * outFade;
    const stoneW = this.sampleField(this.stoneF, wx, wz);
    const forestW = this.sampleField(this.forestF, wx, wz);
    const carve = -21 * smoothstep(0.16, 0.74, w);
    const undulate = (fbm(wx * 0.0032, wz * 0.0032, 3) - 0.5) * 10 * (1 - w) * (1 - stoneW * 0.85);
    const mound = forestW * 4.5 * (1 - w);
    let h = carve + undulate + mound;
    if (dOut > 0) {
      const rise = Math.pow(smoothstep(0, 560, dOut), 1.25) * 190;
      const rough = (fbm(wx * 0.0058 + 11.3, wz * 0.0058 - 4.1, 4) - 0.42) * 120 * smoothstep(30, 360, dOut);
      h += rise + Math.max(-20, rough);
    }
    return h;
  }

  /** Terrain surface height (bilinear over the rendered heightfield). */
  heightAt(wx: number, wz: number): number {
    const gx = (wx + BORDER) / STEP;
    const gz = (wz + BORDER) / STEP;
    const ix = Math.max(0, Math.min(this.hgW - 2, Math.floor(gx)));
    const iz = Math.max(0, Math.min(this.hgH - 2, Math.floor(gz)));
    const tx = Math.max(0, Math.min(1, gx - ix));
    const tz = Math.max(0, Math.min(1, gz - iz));
    const h = this.heights;
    const a = h[iz * this.hgW + ix];
    const b = h[iz * this.hgW + ix + 1];
    const c = h[(iz + 1) * this.hgW + ix];
    const d = h[(iz + 1) * this.hgW + ix + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }

  /** Height a walking unit stands at (bridge decks lift units above the river). */
  groundHeightAt(wx: number, wz: number): number {
    const tx = Math.floor(wx / TILE_SIZE);
    const tz = Math.floor(wz / TILE_SIZE);
    if (tx >= 0 && tz >= 0 && tx < this.tilesW && tz < this.tilesH && this.bridgeTiles[tz * this.tilesW + tx]) {
      return Math.max(this.heightAt(wx, wz), 3.2);
    }
    return Math.max(this.heightAt(wx, wz), WATER_LEVEL + 1);
  }

  update(time: number): void {
    this.waterMaterial.uniforms.uTime.value = time;
  }

  // ---------------------------------------------------------------------------
  // Materials
  // ---------------------------------------------------------------------------

  private createGroundMaterial(): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0.0 });
    mat.userData.fowCustom = true;
    const splat = this.splatTex;
    const mapSize = new THREE.Vector2(this.worldW, this.worldH);
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uSplat = { value: splat };
      shader.uniforms.uMapSize = { value: mapSize };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vTerrWorld;
varying vec3 vTerrN;`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
vTerrWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
vTerrN = normalize( mat3( modelMatrix ) * objectNormal );`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vTerrWorld;
varying vec3 vTerrN;
uniform sampler2D uSplat;
uniform vec2 uMapSize;
const float SNOW = ${this.winter ? '1.0' : '0.0'};
const float AUTUMN = ${this.autumn ? '1.0' : '0.0'};
${GLSL_NOISE}`
        )
        .replace(
          '#include <map_fragment>',
          /* glsl */ `
{
  vec2 xz = vTerrWorld.xz;
  vec2 suv = xz / uMapSize;
  vec2 warp = ( vec2( tFbm( xz * 0.021 ), tFbm( xz * 0.021 + 17.3 ) ) - 0.5 ) * 22.0 / uMapSize;
  vec4 sp = texture2D( uSplat, clamp( suv + warp, 0.0, 1.0 ) );
  vec2 outside = max( max( -suv, suv - 1.0 ), vec2( 0.0 ) );
  float outD = max( outside.x, outside.y );
  sp *= 1.0 - smoothstep( 0.0, 0.03, outD );

  float large = tFbm( xz * 0.0042 );
  float mid = tFbm( xz * 0.028 );
  float fine = tNoise( xz * 0.37 );
  float micro = tNoise( xz * 1.3 );

  // Grass: lush meadow with large-scale hue drift, dry patches and fine blade noise
  vec3 grassA = sl( vec3( 0.29, 0.46, 0.16 ) );
  vec3 grassB = sl( vec3( 0.40, 0.55, 0.19 ) );
  vec3 grassDry = sl( vec3( 0.55, 0.55, 0.27 ) );
  vec3 grass = mix( grassA, grassB, smoothstep( 0.28, 0.72, large ) );
  grass = mix( grass, grassDry, smoothstep( 0.6, 0.78, mid ) * 0.5 );
  grass *= 0.84 + 0.2 * fine + 0.08 * micro;
  float flowerCell = tHash( floor( xz * 0.21 ) );
  vec2 fcuv = fract( xz * 0.21 ) - 0.5;
  float flower = step( 0.965, flowerCell ) * ( 1.0 - smoothstep( 0.08, 0.16, length( fcuv ) ) );
  vec3 flowerCol = mix( sl( vec3( 0.98, 0.92, 0.55 ) ), sl( vec3( 0.95, 0.95, 0.98 ) ), step( 0.982, flowerCell ) );
  grass = mix( grass, flowerCol, flower * 0.85 );

  // Forest floor: darker moss + needles
  vec3 forestFloor = sl( vec3( 0.21, 0.30, 0.12 ) ) * ( 0.82 + 0.3 * mid + 0.1 * micro );

  // Dirt road: packed earth with ruts and pebbles
  vec3 dirt = mix( sl( vec3( 0.47, 0.36, 0.23 ) ), sl( vec3( 0.62, 0.50, 0.33 ) ), mid ) * ( 0.88 + 0.16 * fine );
  float pebble = smoothstep( 0.8, 0.86, tNoise( xz * 0.24 ) );
  dirt = mix( dirt, dirt * 0.66, pebble );
  dirt = mix( dirt, sl( vec3( 0.70, 0.64, 0.52 ) ), smoothstep( 0.84, 0.9, tNoise( xz * 0.5 + 3.1 ) ) * 0.6 );

  // Cobblestone plaza: irregular rounded cobbles with mossy grout
  vec2 vor = tVoronoi( xz / 8.5 );
  float grout = smoothstep( 0.04, 0.2, vor.x + ( micro - 0.5 ) * 0.05 );
  float stoneTone = 0.78 + 0.36 * vor.y;
  vec3 stoneBase = mix( sl( vec3( 0.55, 0.53, 0.49 ) ), sl( vec3( 0.66, 0.62, 0.54 ) ), vor.y );
  vec3 stoneCol = mix( sl( vec3( 0.26, 0.29, 0.20 ) ), stoneBase * stoneTone * ( 0.9 + 0.2 * smoothstep( 0.1, 0.4, vor.x ) ), grout );
  stoneCol = mix( stoneCol, sl( vec3( 0.34, 0.42, 0.21 ) ), smoothstep( 0.72, 0.88, mid ) * 0.55 );

  // Riverbank: wet mud, sand, riverbed pebbles
  vec3 bank = mix( sl( vec3( 0.52, 0.47, 0.33 ) ), sl( vec3( 0.40, 0.35, 0.24 ) ), mid );
  vec3 bed = sl( vec3( 0.24, 0.27, 0.20 ) ) * ( 0.8 + 0.4 * fine );

  if ( SNOW > 0.5 ) {
    // Winter: wind-swept snow with blue hollows, frozen grass showing through, trampled slush roads
    vec3 snowA = sl( vec3( 0.78, 0.83, 0.92 ) );
    vec3 snowB = sl( vec3( 0.95, 0.96, 0.98 ) );
    vec3 snow = mix( snowA, snowB, smoothstep( 0.25, 0.75, large ) ) * ( 0.94 + 0.06 * fine + 0.03 * micro );
    // Wind ripples (sastrugi) and soft blue hollows
    float ripple = sin( dot( xz, vec2( 0.13, 0.06 ) ) + tFbm( xz * 0.018 ) * 7.0 );
    snow *= 0.965 + 0.035 * ripple;
    snow = mix( snow, snowA * 0.9, smoothstep( 0.55, 0.85, mid ) * 0.4 );
    snow = mix( snow, sl( vec3( 0.50, 0.54, 0.42 ) ), smoothstep( 0.72, 0.84, tFbm( xz * 0.011 + 5.0 ) ) * 0.4 );
    snow += vec3( 0.22 ) * step( 0.986, tHash( floor( xz * 0.9 ) ) );
    grass = snow;
    forestFloor = mix( sl( vec3( 0.68, 0.73, 0.80 ) ), sl( vec3( 0.34, 0.37, 0.31 ) ), smoothstep( 0.6, 0.86, mid ) * 0.55 );
    dirt = mix( sl( vec3( 0.48, 0.44, 0.41 ) ), sl( vec3( 0.73, 0.74, 0.77 ) ), smoothstep( 0.3, 0.8, mid ) ) * ( 0.9 + 0.12 * fine );
    stoneCol = mix( stoneCol, snowB * 0.95, ( 1.0 - grout ) * 0.8 + smoothstep( 0.62, 0.86, mid ) * 0.35 );
    bank = mix( sl( vec3( 0.70, 0.74, 0.79 ) ), sl( vec3( 0.50, 0.52, 0.54 ) ), mid );
    bed = sl( vec3( 0.30, 0.37, 0.43 ) ) * ( 0.8 + 0.4 * fine );
  }
  if ( AUTUMN > 0.5 ) {
    // Autumn: sun-bleached golden grass with green hollows, scattered maple leaves, drifts of
    // leaf litter, and rust-red carpets under the woods
    vec3 goldA = sl( vec3( 0.50, 0.46, 0.20 ) );
    vec3 goldB = sl( vec3( 0.66, 0.56, 0.25 ) );
    vec3 g2 = mix( goldA, goldB, smoothstep( 0.28, 0.72, large ) );
    g2 = mix( g2, sl( vec3( 0.34, 0.43, 0.17 ) ), smoothstep( 0.58, 0.82, mid ) * 0.5 );
    g2 *= 0.84 + 0.2 * fine + 0.08 * micro;
    float leafCell = tHash( floor( xz * 0.33 ) );
    vec2 lcuv = fract( xz * 0.33 ) - 0.5 + ( vec2( fract( leafCell * 13.0 ), fract( leafCell * 29.0 ) ) - 0.5 ) * 0.4;
    float leaf = step( 0.84, leafCell ) * ( 1.0 - smoothstep( 0.1, 0.19, length( lcuv * vec2( 1.0, 1.6 ) ) ) );
    vec3 leafCol = mix( sl( vec3( 0.82, 0.30, 0.09 ) ), sl( vec3( 0.93, 0.64, 0.16 ) ), fract( leafCell * 37.0 ) );
    leafCol = mix( leafCol, sl( vec3( 0.64, 0.13, 0.07 ) ), step( 0.55, fract( leafCell * 91.0 ) ) * 0.7 );
    float drift = smoothstep( 0.6, 0.8, tFbm( xz * 0.02 + 9.0 ) );
    grass = mix( g2, sl( vec3( 0.64, 0.33, 0.12 ) ) * ( 0.8 + 0.35 * fine ), drift * 0.5 );
    grass = mix( grass, leafCol, leaf * 0.85 );
    forestFloor = mix( sl( vec3( 0.48, 0.20, 0.09 ) ), sl( vec3( 0.66, 0.38, 0.12 ) ), mid ) * ( 0.8 + 0.3 * fine + 0.1 * micro );
    forestFloor = mix( forestFloor, leafCol, leaf * 0.6 );
    dirt = mix( dirt, leafCol, leaf * 0.5 );
    stoneCol = mix( stoneCol, leafCol, leaf * 0.5 * grout );
    bank = mix( sl( vec3( 0.50, 0.42, 0.27 ) ), sl( vec3( 0.37, 0.30, 0.19 ) ), mid );
  }

  float wWater = sp.b;
  vec3 col = grass;
  col = mix( col, forestFloor, smoothstep( 0.12, 0.65, sp.a ) );
  col = mix( col, dirt, smoothstep( 0.22, 0.58, sp.r + ( mid - 0.5 ) * 0.3 ) );
  col = mix( col, stoneCol, smoothstep( 0.3, 0.55, sp.g + ( mid - 0.5 ) * 0.35 + ( fine - 0.5 ) * 0.12 ) );
  col = mix( col, bank, smoothstep( 0.05, 0.26, wWater + ( fine - 0.5 ) * 0.06 ) );
  col = mix( col, bed, smoothstep( 0.38, 0.7, wWater ) );

  // Border mountains: rock on steep slopes, cooler tint up high
  vec3 tn = normalize( vTerrN );
  float slope = 1.0 - tn.y;
  vec3 rock = mix( sl( vec3( 0.38, 0.36, 0.33 ) ), sl( vec3( 0.55, 0.53, 0.48 ) ), mid ) * ( 0.85 + 0.25 * fine );
  col = mix( col, rock, smoothstep( 0.22, 0.42, slope + ( mid - 0.5 ) * 0.18 ) );
  if ( SNOW > 0.5 ) col = mix( col, sl( vec3( 0.9, 0.93, 0.97 ) ), ( 1.0 - smoothstep( 0.3, 0.6, slope + ( fine - 0.5 ) * 0.2 ) ) * 0.55 );
  col = mix( col, col * vec3( 0.86, 0.92, 1.02 ), smoothstep( 70.0, 200.0, vTerrWorld.y ) );

  // Cheap cavity darkening in hollows
  col *= 0.9 + 0.1 * smoothstep( -12.0, 4.0, vTerrWorld.y );

  diffuseColor.rgb = col;
}
`
        );
      injectFowShader(shader);
    };
    mat.customProgramCacheKey = () => `terrain-v2|fow1|${this.winter ? 'snow' : this.autumn ? 'autumn' : 'green'}`;
    return mat;
  }

  private createWaterMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSplat: { value: this.splatTex },
        uMapSize: { value: new THREE.Vector2(this.worldW, this.worldH) },
        uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
        uFowTex: fowUniforms.uFowTex,
        uFowRect: fowUniforms.uFowRect,
        uFowTexel: fowUniforms.uFowTexel,
        uFowEnabled: fowUniforms.uFowEnabled,
        uFowDark: fowUniforms.uFowDark,
      },
      vertexShader: /* glsl */ `
varying vec3 vWorld;
varying vec2 vFowXZ;
void main() {
  vec4 wp = modelMatrix * vec4( position, 1.0 );
  vWorld = wp.xyz;
  vFowXZ = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`,
      fragmentShader: /* glsl */ `
uniform float uTime;
uniform sampler2D uSplat;
uniform vec2 uMapSize;
uniform vec3 uSunDir;
varying vec3 vWorld;
const float SNOW = ${this.winter ? '1.0' : '0.0'};
const float AUTUMN = ${this.autumn ? '1.0' : '0.0'};
${FOW_FRAGMENT_PARS}
${GLSL_NOISE}
float waves( vec2 p ) {
  return tNoise( p + vec2( uTime * 0.32, uTime * 0.17 ) ) * 0.6
       + tNoise( p * 2.1 - vec2( uTime * 0.21, uTime * 0.36 ) ) * 0.4;
}
void main() {
  vec2 xz = vWorld.xz;
  float w = texture2D( uSplat, clamp( xz / uMapSize, 0.0, 1.0 ) ).b;
  float depth = smoothstep( 0.38, 0.95, w );
  vec3 shallow = SNOW > 0.5 ? sl( vec3( 0.40, 0.60, 0.68 ) ) : sl( vec3( 0.24, 0.56, 0.52 ) );
  vec3 deep = SNOW > 0.5 ? sl( vec3( 0.07, 0.21, 0.32 ) ) : sl( vec3( 0.04, 0.20, 0.32 ) );
  vec3 col = mix( shallow, deep, depth );

  vec2 p = xz * 0.045;
  float e = 0.08;
  float h0 = waves( p );
  float hx = waves( p + vec2( e, 0.0 ) );
  float hz = waves( p + vec2( 0.0, e ) );
  vec3 N = normalize( vec3( ( h0 - hx ) * 2.2, 1.0, ( h0 - hz ) * 2.2 ) );
  vec3 V = normalize( cameraPosition - vWorld );
  float fres = pow( 1.0 - max( dot( N, V ), 0.0 ), 3.0 );
  col = mix( col, sl( vec3( 0.62, 0.76, 0.88 ) ), 0.08 + fres * 0.45 );
  vec3 H = normalize( normalize( uSunDir ) + V );
  float spec = pow( max( dot( N, H ), 0.0 ), 120.0 ) * 1.6;
  col += vec3( 1.0, 0.95, 0.82 ) * spec;
  col *= 0.92 + 0.16 * h0;

  float shore = smoothstep( 0.3, 0.4, w ) * ( 1.0 - smoothstep( 0.4, 0.5, w ) );
  float foam = shore * smoothstep( 0.5, 0.78, tNoise( xz * 0.16 + vec2( uTime * 0.5, -uTime * 0.3 ) ) );
  col = mix( col, vec3( 0.85, 0.92, 0.94 ), foam * 0.45 );

  float alpha = mix( 0.62, 0.9, depth ) + foam * 0.2;
  if ( SNOW > 0.5 ) {
    // Shelf ice along the banks, cracked into plates
    float iceEdge = w + ( tNoise( xz * 0.035 ) - 0.5 ) * 0.28;
    float ice = 1.0 - smoothstep( 0.6, 0.76, iceEdge );
    vec2 cr = tVoronoi( xz / 14.0 );
    vec3 iceCol = mix( sl( vec3( 0.62, 0.76, 0.84 ) ), sl( vec3( 0.86, 0.92, 0.96 ) ), cr.y ) * ( 0.85 + 0.15 * smoothstep( 0.02, 0.1, cr.x ) );
    col = mix( col, iceCol + vec3( 1.0, 0.97, 0.9 ) * spec * 0.4, ice );
    alpha = mix( alpha, 0.97, ice );
  }
  if ( AUTUMN > 0.5 ) {
    // Fallen leaves floating on the water, drifting slowly with the current
    vec2 lp = xz * 0.07 + vec2( uTime * 0.035, uTime * 0.02 );
    float cell = tHash( floor( lp ) );
    vec2 cuv = fract( lp ) - 0.5 + ( vec2( fract( cell * 17.0 ), fract( cell * 41.0 ) ) - 0.5 ) * 0.5;
    float ang = cell * 40.0;
    cuv = mat2( cos( ang ), -sin( ang ), sin( ang ), cos( ang ) ) * cuv;
    float lf = step( 0.86, cell ) * ( 1.0 - smoothstep( 0.1, 0.16, length( cuv * vec2( 1.0, 1.9 ) ) ) ) * smoothstep( 0.42, 0.6, w );
    vec3 lc = mix( sl( vec3( 0.84, 0.34, 0.10 ) ), sl( vec3( 0.95, 0.68, 0.18 ) ), fract( cell * 53.0 ) );
    col = mix( col, lc, lf );
    alpha = mix( alpha, 1.0, lf );
  }
  gl_FragColor = vec4( col, clamp( alpha, 0.0, 1.0 ) );
  gl_FragColor.rgb = applyFow( gl_FragColor.rgb, vFowXZ );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`,
    });
  }

  // ---------------------------------------------------------------------------
  // Decoration
  // ---------------------------------------------------------------------------

  private buildBorderDecor(): void {
    let seed = 90127;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const pineParts: THREE.BufferGeometry[] = [];
    const trunk = new THREE.CylinderGeometry(2.4, 4.2, 16, 6);
    trunk.translate(0, 8, 0);
    for (let i = 0; i < 3; i++) {
      const cone = new THREE.ConeGeometry(15 - i * 3.6, 18, 7);
      cone.translate(0, 18 + i * 9, 0);
      pineParts.push(cone);
    }
    const pineFoliage = mergeGeometries(pineParts)!;
    const snowParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 3; i++) {
      const r = 15 - i * 3.6;
      const hs = 18 * 0.5;
      const cap = new THREE.ConeGeometry(r * 0.5 * 1.08, hs, 7);
      cap.translate(0, 18 + i * 9 + 9 + 0.6 - hs / 2, 0);
      snowParts.push(cap);
    }
    const snowCaps = mergeGeometries(snowParts)!;
    const roundFoliage = new THREE.IcosahedronGeometry(13, 1);
    roundFoliage.translate(0, 26, 0);
    const rockGeo = new THREE.DodecahedronGeometry(14, 1);
    rockGeo.scale(1.3, 0.75, 1.1);

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a2f1a, roughness: 0.9 });
    const pineMat = new THREE.MeshStandardMaterial({ color: this.winter ? 0x24493a : 0x1d5a31, roughness: 0.85, flatShading: true });
    const oakMat = new THREE.MeshStandardMaterial({ color: this.autumn ? 0xffffff : 0x2f7a3b, roughness: 0.85, flatShading: true });
    const rockMat = new THREE.MeshStandardMaterial({ color: this.winter ? 0x8d939b : 0x77736a, roughness: 0.95, flatShading: true });
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xf2f6fb, roughness: 0.75, flatShading: true });
    [trunkMat, pineMat, oakMat, rockMat, snowMat].forEach(patchMaterialFow);

    const trees: { x: number; z: number; s: number; r: number; pine: boolean }[] = [];
    const rocks: { x: number; z: number; s: number; r: number }[] = [];
    const W = this.worldW;
    const H = this.worldH;
    for (let i = 0; i < 2600; i++) {
      const x = -BORDER + rand() * (W + BORDER * 2);
      const z = -BORDER + rand() * (H + BORDER * 2);
      const dOut = this.outsideDistance(x, z);
      if (dOut < 18 || dOut > BORDER - 40) continue;
      const h = this.heightAt(x, z);
      const slope = Math.abs(this.heightAt(x + 10, z) - this.heightAt(x - 10, z)) + Math.abs(this.heightAt(x, z + 10) - this.heightAt(x, z - 10));
      const density = fbm(x * 0.004 + 5, z * 0.004 - 2, 3);
      if (slope > 22 || h > 150) {
        if (rand() < 0.08) rocks.push({ x, z, s: 0.8 + rand() * 1.8, r: rand() * Math.PI * 2 });
        continue;
      }
      if (density < 0.42 && rand() < 0.6) continue;
      trees.push({ x, z, s: 0.9 + rand() * 0.6 + Math.min(0.5, dOut / 900), r: rand() * Math.PI * 2, pine: this.winter || rand() < (this.autumn ? 0.4 : 0.62) });
    }

    const pines = trees.filter((t) => t.pine);
    const oaks = trees.filter((t) => !t.pine);
    const trunkInst = new THREE.InstancedMesh(trunk, trunkMat, trees.length);
    const pineInst = new THREE.InstancedMesh(pineFoliage, pineMat, Math.max(1, pines.length));
    const oakInst = new THREE.InstancedMesh(roundFoliage, oakMat, Math.max(1, oaks.length));
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, Math.max(1, rocks.length));
    const snowInst = this.winter ? new THREE.InstancedMesh(snowCaps, snowMat, Math.max(1, pines.length)) : null;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const tmpColor = new THREE.Color();
    let ti = 0;
    let pi = 0;
    let oi = 0;
    for (const t of trees) {
      q.setFromAxisAngle(up, t.r);
      m.compose(new THREE.Vector3(t.x, this.heightAt(t.x, t.z) - 2, t.z), q, new THREE.Vector3(t.s, t.s, t.s));
      trunkInst.setMatrixAt(ti++, m);
      const tint = 0.8 + ((t.x * 13.1 + t.z * 7.7) % 1 + 1) % 1 * 0.35;
      if (t.pine) {
        snowInst?.setMatrixAt(pi, m);
        pineInst.setMatrixAt(pi, m);
        pineInst.setColorAt(pi++, tmpColor.setRGB(tint, tint, tint));
      } else {
        oakInst.setMatrixAt(oi, m);
        if (this.autumn) {
          const pick = ((t.x * 3.7 + t.z * 5.3) % 1 + 1) % 1;
          oakInst.setColorAt(oi++, tmpColor.setHex(AUTUMN_CROWNS[Math.floor(pick * AUTUMN_CROWNS.length)]).multiplyScalar(tint));
        } else {
          oakInst.setColorAt(oi++, tmpColor.setRGB(tint, tint * 1.02, tint * 0.9));
        }
      }
    }
    rocks.forEach((r, i) => {
      q.setFromAxisAngle(up, r.r);
      m.compose(new THREE.Vector3(r.x, this.heightAt(r.x, r.z) - 3, r.z), q, new THREE.Vector3(r.s, r.s, r.s));
      rockInst.setMatrixAt(i, m);
    });
    pineInst.count = pi;
    oakInst.count = oi;
    rockInst.count = rocks.length;
    if (snowInst) snowInst.count = pi;
    for (const inst of [trunkInst, pineInst, oakInst, rockInst, ...(snowInst ? [snowInst] : [])]) {
      inst.castShadow = false;
      inst.receiveShadow = false;
      inst.frustumCulled = false;
      this.group.add(inst);
    }
  }

  private buildGrassTufts(game: RTSGame): void {
    let seed = 7741;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    // A tuft = three crossed thin blades
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.ConeGeometry(1.5, 7 + i * 1.5, 3, 1, true);
      blade.translate(0, 3.5 + i * 0.75, 0);
      blade.rotateZ((i - 1) * 0.32);
      blade.rotateY(i * 2.1);
      blade.translate((i - 1) * 1.4, 0, (i % 2) * 1.2);
      parts.push(blade);
    }
    const tuftGeo = mergeGeometries(parts)!;
    const tuftMat = new THREE.MeshStandardMaterial({ color: this.autumn ? 0xa8913f : 0x5f8f2e, roughness: 0.9, side: THREE.DoubleSide });
    patchMaterialFow(tuftMat);

    const spots: { x: number; z: number; s: number; r: number; c: number }[] = [];
    for (let i = 0; i < 5200; i++) {
      const x = rand() * this.worldW;
      const z = rand() * this.worldH;
      const tx = Math.floor(x / TILE_SIZE);
      const tz = Math.floor(z / TILE_SIZE);
      const t = game.grid.getTerrain(tx, tz);
      if (t !== 'grass' && t !== 'forest') continue;
      if (this.sampleField(this.waterF, x, z) > 0.05) continue;
      if (this.sampleField(this.dirtF, x, z) > 0.35) continue;
      const clump = fbm(x * 0.01, z * 0.01, 2);
      if (clump < 0.45 && rand() < 0.7) continue;
      spots.push({ x, z, s: 0.7 + rand() * 0.8, r: rand() * Math.PI * 2, c: 0.75 + rand() * 0.5 });
    }
    const inst = new THREE.InstancedMesh(tuftGeo, tuftMat, Math.max(1, spots.length));
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    spots.forEach((s, i) => {
      q.setFromAxisAngle(up, s.r);
      m.compose(new THREE.Vector3(s.x, this.heightAt(s.x, s.z) - 0.5, s.z), q, new THREE.Vector3(s.s, s.s * (0.8 + s.c * 0.3), s.s));
      inst.setMatrixAt(i, m);
      inst.setColorAt(i, col.setRGB(s.c * 0.95, s.c, s.c * 0.8));
    });
    inst.count = spots.length;
    inst.castShadow = false;
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    this.group.add(inst);
  }

  private buildMinimapCanvas(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = this.fw;
    c.height = this.fh;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(this.fw, this.fh);
    const lerp = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
    for (let fy = 0; fy < this.fh; fy++) {
      for (let fx = 0; fx < this.fw; fx++) {
        const i = fy * this.fw + fx;
        const wx = ((fx + 0.5) / SUB) * TILE_SIZE;
        const wz = ((fy + 0.5) / SUB) * TILE_SIZE;
        const w = this.winter;
        const a = this.autumn;
        let col = w ? [214, 222, 234] : a ? [140, 122, 56] : [72, 112, 44];
        col = lerp(col, w ? [150, 160, 170] : a ? [140, 62, 28] : [46, 70, 30], smoothstep(0.12, 0.65, this.forestF[i]));
        col = lerp(col, w ? [150, 140, 132] : [150, 118, 78], smoothstep(0.22, 0.58, this.dirtF[i]));
        col = lerp(col, [150, 148, 140], smoothstep(0.32, 0.6, this.stoneF[i]));
        col = lerp(col, w ? [176, 190, 204] : [132, 120, 86], smoothstep(0.05, 0.26, this.waterF[i]));
        col = lerp(col, w ? [70, 120, 150] : [34, 104, 128], smoothstep(0.36, 0.5, this.waterF[i]));
        // Hillshade
        const dh = this.heightAt(wx + 6, wz + 6) - this.heightAt(wx - 6, wz - 6);
        const shade = Math.max(0.7, Math.min(1.25, 1 - dh * 0.035));
        img.data[i * 4] = Math.min(255, col[0] * shade);
        img.data[i * 4 + 1] = Math.min(255, col[1] * shade);
        img.data[i * 4 + 2] = Math.min(255, col[2] * shade);
        img.data[i * 4 + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }
}
