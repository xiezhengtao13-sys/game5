import * as THREE from 'three';

export interface PBRTexturePair {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

function seededNoise(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function makeCanvas(size = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return [c, c.getContext('2d')!];
}

function toTex(c: HTMLCanvasElement, srgb: boolean, repeat = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Hand-painted medieval ashlar stone blocks with mortar grooves & bump map.
 */
export function createStoneMasonryTextures(baseColor = '#8f9aa8', darkColor = '#667180'): PBRTexturePair {
  const size = 256;
  const [albedo, actx] = makeCanvas(size);
  const [bump, bctx] = makeCanvas(size);

  actx.fillStyle = '#2d3748';
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#202020';
  bctx.fillRect(0, 0, size, size);

  const rows = 8;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const cols = 4;
    const colW = size / cols;
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const bx = c * colW + offset + 2;
      const by = r * rowH + 2;
      const bw = colW - 4;
      const bh = rowH - 4;
      const v = seededNoise(c + 10, r + 5, 11);

      // Painted stone block gradient
      const g = actx.createLinearGradient(bx, by, bx, by + bh);
      g.addColorStop(0, v > 0.5 ? '#b3becb' : baseColor);
      g.addColorStop(0.55, v > 0.3 ? baseColor : darkColor);
      g.addColorStop(1, darkColor);
      actx.fillStyle = g;
      actx.fillRect(bx, by, bw, bh);

      // Subtle weathering speckles
      for (let i = 0; i < 6; i++) {
        const sx = bx + seededNoise(c * 7 + i, r, 3) * bw;
        const sy = by + seededNoise(c, r * 7 + i, 5) * bh;
        actx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.12)';
        actx.fillRect(sx, sy, 4, 3);
      }

      // Highlight top bevel edge
      actx.fillStyle = 'rgba(255,255,255,0.14)';
      actx.fillRect(bx, by, bw, 2);

      // Bump height
      const bv = Math.round(170 + v * 55);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(bx + 1, by + 1, bw - 2, bh - 2);
    }
  }

  return { map: toTex(albedo, true, 1.5), bumpMap: toTex(bump, false, 1.5) };
}

/**
 * Hand-painted medieval timber planks with wood grain & iron rivets.
 */
export function createTimberTextures(baseHex = '#7c4d26', hiHex = '#a06a38'): PBRTexturePair {
  const size = 256;
  const [albedo, actx] = makeCanvas(size);
  const [bump, bctx] = makeCanvas(size);

  actx.fillStyle = baseHex;
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#909090';
  bctx.fillRect(0, 0, size, size);

  const planks = 6;
  const ph = size / planks;
  for (let p = 0; p < planks; p++) {
    const py = p * ph;
    const grad = actx.createLinearGradient(0, py, 0, py + ph);
    grad.addColorStop(0, hiHex);
    grad.addColorStop(0.5, baseHex);
    grad.addColorStop(1, '#4b2c13');
    actx.fillStyle = grad;
    actx.fillRect(0, py + 1, size, ph - 2);

    // Grain streaks
    for (let s = 0; s < 14; s++) {
      const sy = py + 3 + seededNoise(p, s, 21) * (ph - 6);
      actx.fillStyle = s % 2 === 0 ? 'rgba(255,225,180,0.09)' : 'rgba(30,15,5,0.16)';
      actx.fillRect(0, sy, size, 1.6);
      bctx.fillStyle = s % 2 === 0 ? '#b8b8b8' : '#707070';
      bctx.fillRect(0, sy, size, 1.6);
    }

    // Dark plank seam
    actx.fillStyle = '#251508';
    actx.fillRect(0, py, size, 2);
    bctx.fillStyle = '#181818';
    bctx.fillRect(0, py, size, 3);
  }

  return { map: toTex(albedo, true, 1.2), bumpMap: toTex(bump, false, 1.2) };
}

/**
 * Hand-painted scalloped slate roof shingles (Warcraft III Alliance blue / Horde crimson / Warm gold).
 */
export function createRoofShingleTextures(topHex: string, midHex: string, deepHex: string): PBRTexturePair {
  const size = 256;
  const [albedo, actx] = makeCanvas(size);
  const [bump, bctx] = makeCanvas(size);

  actx.fillStyle = deepHex;
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#303030';
  bctx.fillRect(0, 0, size, size);

  const rows = 8;
  const cols = 8;
  const rh = size / rows;
  const cw = size / cols;

  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * cw + off;
      const y = r * rh;
      const n = seededNoise(c + 5, r + 5, 31);

      const g = actx.createLinearGradient(x, y, x, y + rh);
      g.addColorStop(0, n > 0.45 ? topHex : midHex);
      g.addColorStop(0.75, midHex);
      g.addColorStop(1, deepHex);
      actx.fillStyle = g;
      actx.beginPath();
      actx.roundRect(x + 1.5, y + 1, cw - 3, rh - 1, [2, 2, 10, 10]);
      actx.fill();

      actx.strokeStyle = 'rgba(0,0,0,0.36)';
      actx.lineWidth = 1.5;
      actx.stroke();

      const bh = Math.round(165 + n * 65);
      bctx.fillStyle = `rgb(${bh},${bh},${bh})`;
      bctx.beginPath();
      bctx.roundRect(x + 2, y + 2, cw - 4, rh - 3, [2, 2, 9, 9]);
      bctx.fill();
    }
  }

  return { map: toTex(albedo, true, 1.6), bumpMap: toTex(bump, false, 1.6) };
}

/**
 * Brushed forged plate armor with rivets and hammered highlights.
 */
export function createPlateArmorTextures(lightHex = '#e2e8f0', midHex = '#94a3b8', darkHex = '#475569'): PBRTexturePair {
  const size = 256;
  const [albedo, actx] = makeCanvas(size);
  const [bump, bctx] = makeCanvas(size);

  const grad = actx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, lightHex);
  grad.addColorStop(0.45, midHex);
  grad.addColorStop(0.8, darkHex);
  grad.addColorStop(1, lightHex);
  actx.fillStyle = grad;
  actx.fillRect(0, 0, size, size);

  bctx.fillStyle = '#9a9a9a';
  bctx.fillRect(0, 0, size, size);

  // Armor plate seams & gilded trim line
  actx.strokeStyle = 'rgba(15,23,42,0.45)';
  actx.lineWidth = 3;
  actx.strokeRect(8, 8, size - 16, size - 16);
  bctx.strokeStyle = '#303030';
  bctx.lineWidth = 4;
  bctx.strokeRect(8, 8, size - 16, size - 16);

  // Rivets around border
  for (let i = 24; i <= size - 24; i += 32) {
    for (const [rx, ry] of [[i, 18], [i, size - 18], [18, i], [size - 18, i]]) {
      actx.fillStyle = lightHex;
      actx.beginPath();
      actx.arc(rx, ry, 3.5, 0, Math.PI * 2);
      actx.fill();
      bctx.fillStyle = '#ffffff';
      bctx.beginPath();
      bctx.arc(rx, ry, 3.5, 0, Math.PI * 2);
      bctx.fill();
    }
  }

  return { map: toTex(albedo, true, 1), bumpMap: toTex(bump, false, 1) };
}

/**
 * Woven heraldic cloth/cape texture with subtle embroidery sheen.
 */
export function createClothBannerTexture(mainHex: string, trimHex = '#fbbf24'): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size);
  ctx.fillStyle = mainHex;
  ctx.fillRect(0, 0, size, size);

  // Subtle fabric weave
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let y = 0; y < size; y += 4) ctx.fillRect(0, y, size, 1);
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  for (let x = 0; x < size; x += 4) ctx.fillRect(x, 0, 1, size);

  // Golden border trim
  ctx.strokeStyle = trimHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, size - 12, size - 12);

  return toTex(c, true, 1);
}
