import * as THREE from 'three';

/**
 * Snow lying on upward-facing surfaces (roofs, ledges, plinths) for winter maps. One shared uniform,
 * so every building material keeps a single shader program; the battle renderer switches it on.
 */
export const snowCover = { value: 0 };

export function addSnowCover(mat: THREE.MeshStandardMaterial): void {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.uSnowCover = snowCover;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSnowCover;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if ( uSnowCover > 0.0 ) {
  vec3 upView = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
  // Full cover on flat ledges, a light dusting on pitched roofs so team colours still read
  float snowAmt = smoothstep( 0.62, 0.95, dot( normal, upView ) ) * uSnowCover;
#ifdef SNOW_MASK
  snowAmt *= SNOW_MASK;
#endif
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.9, 0.93, 0.97 ), snowAmt * 0.8 );
  roughnessFactor = mix( roughnessFactor, 0.72, snowAmt );
  metalnessFactor = mix( metalnessFactor, 0.0, snowAmt );
}`
      );
  };
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey()}|snow1`;
}

export interface VpbrSource {
  r: number;
  g: number;
  b: number;
  rough: number;
  metal: number;
  er: number;
  eg: number;
  eb: number;
  snow: number;
  flat: boolean;
}
let vpbrMat: THREE.MeshStandardMaterial | null = null;

/** Whether a material is plain enough (one colour, opaque, front faces, no maps) to become vertex attributes. */
export function isPlainPbr(m: THREE.Material): m is THREE.MeshStandardMaterial {
  const s = m as THREE.MeshStandardMaterial;
  return (
    s.isMeshStandardMaterial === true &&
    !(s as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial &&
    !s.map &&
    !s.bumpMap &&
    !s.normalMap &&
    !s.emissiveMap &&
    !s.alphaMap &&
    !s.roughnessMap &&
    !s.metalnessMap &&
    !s.aoMap &&
    !s.lightMap &&
    !s.envMap &&
    !s.displacementMap &&
    !s.transparent &&
    s.opacity === 1 &&
    s.alphaTest === 0 &&
    s.side === THREE.FrontSide &&
    !s.vertexColors &&
    !s.wireframe &&
    !s.userData.fowCustom
  );
}

export function plainPbrSource(m: THREE.MeshStandardMaterial, snow = 0): VpbrSource {
  return {
    r: m.color.r,
    g: m.color.g,
    b: m.color.b,
    rough: m.roughness,
    metal: m.metalness,
    er: m.emissive.r * m.emissiveIntensity,
    eg: m.emissive.g * m.emissiveIntensity,
    eb: m.emissive.b * m.emissiveIntensity,
    snow,
    flat: m.flatShading,
  };
}

/** Give a non-indexed geometry the per-vertex colour, roughness/metalness/snow and glow of a plain material. */
export function writePlainPbr(g: THREE.BufferGeometry, src: VpbrSource): void {
  // Non-indexed, so recomputed normals are per face: the faceted look of flat-shaded rock and ore
  if (src.flat) g.computeVertexNormals();
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  const pbr = new Float32Array(n * 3);
  const em = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i += 3) {
    col[i] = src.r;
    col[i + 1] = src.g;
    col[i + 2] = src.b;
    pbr[i] = src.rough;
    pbr[i + 1] = src.metal;
    pbr[i + 2] = src.snow;
    em[i] = src.er;
    em[i + 1] = src.eg;
    em[i + 2] = src.eb;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('pbr', new THREE.BufferAttribute(pbr, 3));
  g.setAttribute('emis', new THREE.BufferAttribute(em, 3));
}

/** One material for every plain-coloured part: colour, roughness, metalness, glow and snow come per vertex. */
export function vertexPbrMaterial(): THREE.MeshStandardMaterial {
  if (vpbrMat) return vpbrMat;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 pbr;\nattribute vec3 emis;\nvarying vec3 vPbr;\nvarying vec3 vEmis;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPbr = pbr;\nvEmis = emis;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPbr;\nvarying vec3 vEmis;\n#define SNOW_MASK vPbr.z')
      .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = vEmis;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nroughnessFactor = vPbr.x;\nmetalnessFactor = vPbr.y;');
  };
  m.customProgramCacheKey = () => 'vpbr1';
  addSnowCover(m);
  vpbrMat = m;
  return m;
}

/**
 * A set of textured materials whose maps are packed into one texture array: geometry written through the set
 * carries its layer, tint, roughness, metalness, glow and bump strength per vertex, so every surface of a model
 * that uses any of them draws in a single call. Register every material before the first write.
 */
interface LayerSource {
  layer: number;
  map: CanvasImageSource | null;
  bump: CanvasImageSource | null;
  bumpScale: number;
  rough: number;
  metal: number;
  r: number;
  g: number;
  b: number;
  er: number;
  eg: number;
  eb: number;
  snow: number;
  /** The member's texture repeat and offset, baked into the UVs it writes */
  su: number;
  sv: number;
  ou: number;
  ov: number;
}

const ARR_SIZE = 256;

const sameTransform = (a: THREE.Texture, b: THREE.Texture): boolean => a.repeat.equals(b.repeat) && a.offset.equals(b.offset) && a.rotation === b.rotation;

export class LayeredSet {
  private sources = new Map<THREE.Material, LayerSource>();
  private mat: THREE.MeshStandardMaterial | null = null;
  private template: THREE.MeshStandardMaterial | null = null;

  constructor(private readonly key: string) {}

  add(m: THREE.MeshStandardMaterial, snow = 0): void {
    if (this.mat || this.sources.has(m)) return;
    if (m.transparent || m.side !== THREE.FrontSide || m.alphaTest > 0 || m.normalMap || m.emissiveMap || m.roughnessMap || m.metalnessMap) return;
    const tm = m.map ?? m.bumpMap;
    if (!tm) return;
    if (m.map && m.bumpMap && !sameTransform(m.map, m.bumpMap)) return;
    if (tm.rotation !== 0 || tm.center.x !== 0 || tm.center.y !== 0) return;
    if (m.map && !this.template) this.template = m;
    this.sources.set(m, {
      layer: this.sources.size,
      map: (m.map?.image as CanvasImageSource | undefined) ?? null,
      bump: (m.bumpMap?.image as CanvasImageSource | undefined) ?? null,
      bumpScale: m.bumpMap ? m.bumpScale : 0,
      rough: m.roughness,
      metal: m.metalness,
      r: m.color.r,
      g: m.color.g,
      b: m.color.b,
      er: m.emissive.r * m.emissiveIntensity,
      eg: m.emissive.g * m.emissiveIntensity,
      eb: m.emissive.b * m.emissiveIntensity,
      snow,
      su: tm.repeat.x,
      sv: tm.repeat.y,
      ou: tm.offset.x,
      ov: tm.offset.y,
    });
  }

  /** Rewrite a non-indexed geometry for this set; returns the shared material, or null if `m` is not in the set. */
  write(g: THREE.BufferGeometry, m: THREE.Material): THREE.MeshStandardMaterial | null {
    const src = this.sources.get(m);
    if (!src) return null;
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    const arr = new Float32Array(n * 4);
    const arm = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      col[i * 3] = src.r;
      col[i * 3 + 1] = src.g;
      col[i * 3 + 2] = src.b;
      arr[i * 4] = src.layer;
      arr[i * 4 + 1] = src.bumpScale;
      arr[i * 4 + 2] = src.rough;
      arr[i * 4 + 3] = src.snow;
      arm[i * 4] = src.metal;
      arm[i * 4 + 1] = src.er;
      arm[i * 4 + 2] = src.eg;
      arm[i * 4 + 3] = src.eb;
    }
    const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
    if (uv && (src.su !== 1 || src.sv !== 1 || src.ou !== 0 || src.ov !== 0)) {
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * src.su + src.ou, uv.getY(i) * src.sv + src.ov);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('arr', new THREE.BufferAttribute(arr, 4));
    g.setAttribute('arm', new THREE.BufferAttribute(arm, 4));
    return this.material();
  }

  /** Pack every registered texture (and its bump map) into one layer each of two texture arrays. */
  private buildTextures(): { albedo: THREE.DataArrayTexture; bump: THREE.DataArrayTexture } {
    const n = this.sources.size;
    const px = ARR_SIZE * ARR_SIZE;
    const rgba = new Uint8Array(px * 4 * n);
    const red = new Uint8Array(px * n);
    const c = document.createElement('canvas');
    c.width = c.height = ARR_SIZE;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    const row = ARR_SIZE * 4;
    for (const l of this.sources.values()) {
      // Rows go in bottom-up, as a flipped canvas texture would be uploaded
      if (l.map) {
        ctx.clearRect(0, 0, ARR_SIZE, ARR_SIZE);
        ctx.drawImage(l.map, 0, 0, ARR_SIZE, ARR_SIZE);
        const a = ctx.getImageData(0, 0, ARR_SIZE, ARR_SIZE).data;
        for (let y = 0; y < ARR_SIZE; y++) rgba.set(a.subarray((ARR_SIZE - 1 - y) * row, (ARR_SIZE - y) * row), l.layer * px * 4 + y * row);
      } else rgba.fill(255, l.layer * px * 4, (l.layer + 1) * px * 4);
      if (l.bump) {
        ctx.clearRect(0, 0, ARR_SIZE, ARR_SIZE);
        ctx.drawImage(l.bump, 0, 0, ARR_SIZE, ARR_SIZE);
        const b = ctx.getImageData(0, 0, ARR_SIZE, ARR_SIZE).data;
        for (let y = 0; y < ARR_SIZE; y++) {
          const src = (ARR_SIZE - 1 - y) * row;
          const dst = l.layer * px + y * ARR_SIZE;
          for (let x = 0; x < ARR_SIZE; x++) red[dst + x] = b[src + x * 4];
        }
      } else red.fill(128, l.layer * px, (l.layer + 1) * px);
    }
    const prep = (t: THREE.DataArrayTexture): THREE.DataArrayTexture => {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = 4;
      t.needsUpdate = true;
      return t;
    };
    const albedo = prep(new THREE.DataArrayTexture(rgba, ARR_SIZE, ARR_SIZE, n));
    albedo.colorSpace = THREE.SRGBColorSpace;
    const bump = new THREE.DataArrayTexture(red, ARR_SIZE, ARR_SIZE, n);
    bump.format = THREE.RedFormat;
    return { albedo, bump: prep(bump) };
  }

  private material(): THREE.MeshStandardMaterial {
    if (this.mat) return this.mat;
    const tex = this.buildTextures();
    // A member's own maps stand in so three sets up the map and bump UVs; sampling reads the arrays
    // (cloned with identity transforms, since the UVs already carry each member's repeat)
    const standIn = (t: THREE.Texture | null | undefined): THREE.Texture | null => {
      if (!t) return null;
      const c = t.clone();
      c.repeat.set(1, 1);
      c.offset.set(0, 0);
      return c;
    };
    const t = this.template!;
    const bumpStandIn = standIn([...this.sources.keys()].map((m) => (m as THREE.MeshStandardMaterial).bumpMap).find(Boolean));
    const m = new THREE.MeshStandardMaterial({ map: standIn(t.map), bumpMap: bumpStandIn, vertexColors: true, roughness: 1, metalness: 0 });
    const bumpChunk = THREE.ShaderChunk.bumpmap_pars_fragment
      .replace(/texture2D\( bumpMap, vBumpMapUv( \+ dST[dxy]+)? \)/g, (_s, off?: string) => `texture( uBumpLayers, vec3( vBumpMapUv${off ?? ''}, vArr.x ) )`)
      .replace(/bumpScale \*/g, 'vArr.y *');
    const mapChunk = THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', 'texture( uLayers, vec3( vMapUv, vArr.x ) )');
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uLayers = { value: tex.albedo };
      shader.uniforms.uBumpLayers = { value: tex.bump };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 arr;\nattribute vec4 arm;\nvarying vec4 vArr;\nvarying vec4 vArm;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvArr = arr;\nvArm = arm;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nprecision highp sampler2DArray;\nuniform sampler2DArray uLayers;\nuniform sampler2DArray uBumpLayers;\nvarying vec4 vArr;\nvarying vec4 vArm;\n#define SNOW_MASK vArr.w'
        )
        .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = vArm.yzw;')
        .replace('#include <bumpmap_pars_fragment>', bumpChunk)
        .replace('#include <map_fragment>', mapChunk)
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nroughnessFactor = vArr.z;\nmetalnessFactor = vArm.x;');
    };
    m.customProgramCacheKey = () => `layered1-${this.key}`;
    addSnowCover(m);
    this.mat = m;
    return m;
  }
}
