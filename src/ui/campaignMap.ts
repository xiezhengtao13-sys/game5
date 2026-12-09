/**
 * Painted campaign world map for the hub's 出征 tab: an SVG landscape (regions tinted by each
 * chapter's atmosphere, mountains, forests, a river and the sea) with a road linking the chapters.
 * Chapter nodes are HTML buttons laid over it by percentage, so they stay crisp and clickable.
 */

export const CAMP_W = 1000;
export const CAMP_H = 380;

/** Chapter node positions in map units, in campaign order */
export const CAMP_NODES: Array<{ x: number; y: number; label: string; glyph: string }> = [
  { x: 120, y: 285, label: '晨曦城', glyph: '序' },
  { x: 315, y: 200, label: '金矿峡谷', glyph: '二' },
  { x: 515, y: 285, label: '血棘要塞', glyph: '三' },
  { x: 700, y: 165, label: '苍穹圣殿', glyph: '四' },
  { x: 885, y: 105, label: '王权荒原', glyph: '终' },
];

const REGION_TINT = ['#4f8a3c', '#b8862e', '#8a3328', '#d8c27a', '#5b4a86'];

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function roadPath(pts: Array<{ x: number; y: number }>): string {
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = (b.x - a.x) * 0.5;
    d += ` C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`;
  }
  return d;
}

function mountains(r: () => number, cx: number, cy: number, n: number, spread: number): string {
  let s = '';
  const peaks: Array<[number, number, number]> = [];
  for (let i = 0; i < n; i++) peaks.push([cx + (r() - 0.5) * spread * 2, cy + (r() - 0.5) * spread * 0.7, 16 + r() * 18]);
  peaks.sort((a, b) => a[1] - b[1]);
  for (const [x, y, h] of peaks) {
    const w = h * 1.1;
    s += `<path d="M${x - w},${y} L${x},${y - h} L${x + w},${y} Z" fill="#2a2f3a"/>`;
    s += `<path d="M${x},${y - h} L${x + w},${y} L${x + w * 0.25},${y} Z" fill="#1a1e27"/>`;
    s += `<path d="M${x},${y - h} L${x - w * 0.32},${y - h * 0.68} L${x - w * 0.08},${y - h * 0.74} L${x + w * 0.12},${y - h * 0.62} L${x + w * 0.3},${y - h * 0.7} Z" fill="#cbd5e1" opacity="0.75"/>`;
  }
  return s;
}

function forest(r: () => number, cx: number, cy: number, n: number, spread: number): string {
  let s = '';
  const trees: Array<[number, number, number]> = [];
  for (let i = 0; i < n; i++) trees.push([cx + (r() - 0.5) * spread * 2, cy + (r() - 0.5) * spread, 5 + r() * 4]);
  trees.sort((a, b) => a[1] - b[1]);
  for (const [x, y, t] of trees) {
    s += `<path d="M${x - t},${y + t * 0.6} L${x},${y - t * 1.6} L${x + t},${y + t * 0.6} Z" fill="#1d3b22"/>`;
    s += `<path d="M${x},${y - t * 1.6} L${x + t},${y + t * 0.6} L${x + t * 0.2},${y + t * 0.6} Z" fill="#14291a"/>`;
  }
  return s;
}

/**
 * The map's SVG. `reached` is the index of the furthest chapter the player can see clearly
 * (the next one to play); see campaignFogHtml for the fog over the regions beyond it.
 */
export function campaignMapSvg(reached: number, animate = true): string {
  const r = rng(20261209);
  const blobs = CAMP_NODES.map(
    (n, i) => `<ellipse cx="${n.x}" cy="${n.y}" rx="190" ry="150" fill="${REGION_TINT[i]}" opacity="0.55"/>`
  ).join('');
  const road = roadPath(CAMP_NODES);
  const done = reached > 0 ? roadPath(CAMP_NODES.slice(0, reached + 1)) : '';
  const waves = [0, 1, 2, 3]
    .map((i) => `<path d="M${20 + i * 18},${40 + i * 26} q12,-6 24,0 t24,0" stroke="#7dd3fc" stroke-width="1.4" fill="none" opacity="0.35"/>`)
    .join('');

  return `<svg class="cm-svg" viewBox="0 0 ${CAMP_W} ${CAMP_H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <filter id="cm-blur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="46"/></filter>
      <filter id="cm-glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <radialGradient id="cm-vig" cx="50%" cy="50%" r="70%"><stop offset="55%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="0.7"/></radialGradient>
      <linearGradient id="cm-sea" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b2a44"/><stop offset="1" stop-color="#123b5c"/></linearGradient>
    </defs>
    <rect width="${CAMP_W}" height="${CAMP_H}" fill="#2c3f2a"/>
    <g filter="url(#cm-blur)">${blobs}</g>
    <path d="M0,0 L250,0 C215,40 190,70 140,92 C95,112 55,128 0,150 Z" fill="url(#cm-sea)"/>
    <path d="M250,0 C215,40 190,70 140,92 C95,112 55,128 0,150" stroke="#d6c28c" stroke-width="2" fill="none" opacity="0.35"/>
    ${waves}
    <path d="M760,${CAMP_H} C740,330 690,320 640,300 C600,284 590,240 560,215 C520,180 470,150 455,90 C445,50 470,20 470,0"
      stroke="#1e4a6e" stroke-width="13" fill="none" stroke-linecap="round"/>
    <path d="M760,${CAMP_H} C740,330 690,320 640,300 C600,284 590,240 560,215 C520,180 470,150 455,90 C445,50 470,20 470,0"
      stroke="#3b82c4" stroke-width="5" fill="none" stroke-linecap="round" opacity="0.7"/>
    ${mountains(r, 215, 95, 6, 55)}
    ${mountains(r, 610, 75, 7, 70)}
    ${mountains(r, 965, 260, 5, 40)}
    ${mountains(r, 330, 345, 4, 45)}
    ${forest(r, 165, 175, 16, 45)}
    ${forest(r, 400, 300, 18, 50)}
    ${forest(r, 640, 345, 12, 45)}
    ${forest(r, 790, 255, 14, 40)}
    ${forest(r, 50, 330, 10, 35)}
    <path d="${road}" stroke="#2a1d10" stroke-width="11" fill="none" stroke-linecap="round" opacity="0.85"/>
    <path d="${road}" stroke="#c9a96a" stroke-width="2.4" fill="none" stroke-dasharray="3 9" stroke-linecap="round" opacity="0.6"/>
    ${done ? `<path class="cm-done ${animate ? 'anim' : ''}" d="${done}" stroke="#fbbf24" stroke-width="4" fill="none" stroke-linecap="round" filter="url(#cm-glow)"/>` : ''}
    <rect width="${CAMP_W}" height="${CAMP_H}" fill="url(#cm-vig)"/>
  </svg>`;
}

/** Soft drifting clouds over the regions the player hasn't reached yet (composited HTML, no SVG filters) */
export function campaignFogHtml(reached: number): string {
  return CAMP_NODES.slice(reached + 1)
    .map(
      (n, i) => `<i class="cm-cloud" style="left:${((n.x - 150) / CAMP_W) * 100}%;top:${((n.y - 85) / CAMP_H) * 100}%;animation-delay:${-i * 3}s"></i>`
    )
    .join('');
}
