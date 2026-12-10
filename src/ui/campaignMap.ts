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
  { x: 885, y: 105, label: '王权荒原', glyph: '五' },
];

const REGION_TINT = ['#4f8a3c', '#b8862e', '#8a3328', '#d8c27a', '#5b4a86'];

/** Act II: the northern expedition (frost march, maple woods, the twin kings' storm plain) */
export const CAMP_NODES_2: Array<{ x: number; y: number; label: string; glyph: string }> = [
  { x: 165, y: 270, label: '霜原要塞', glyph: '六' },
  { x: 500, y: 215, label: '赤枫林', glyph: '七' },
  { x: 835, y: 120, label: '双王之地', glyph: '八' },
];

const REGION_TINT_2 = ['#a9bccd', '#b4532a', '#4b4f6e'];

/** Act III: the dragon's spine mountains and the burning lair beyond them */
export const CAMP_NODES_3: Array<{ x: number; y: number; label: string; glyph: string }> = [
  { x: 260, y: 270, label: '龙脊山道', glyph: '九' },
  { x: 760, y: 130, label: '焚天龙巢', glyph: '十' },
];

/** Nodes of one act's map */
export function campNodes(act: 1 | 2 | 3): Array<{ x: number; y: number; label: string; glyph: string }> {
  return act === 3 ? CAMP_NODES_3 : act === 2 ? CAMP_NODES_2 : CAMP_NODES;
}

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

function forest(r: () => number, cx: number, cy: number, n: number, spread: number, lit = '#1d3b22', shade = '#14291a', snow = false): string {
  let s = '';
  const trees: Array<[number, number, number]> = [];
  for (let i = 0; i < n; i++) trees.push([cx + (r() - 0.5) * spread * 2, cy + (r() - 0.5) * spread, 5 + r() * 4]);
  trees.sort((a, b) => a[1] - b[1]);
  for (const [x, y, t] of trees) {
    s += `<path d="M${x - t},${y + t * 0.6} L${x},${y - t * 1.6} L${x + t},${y + t * 0.6} Z" fill="${lit}"/>`;
    s += `<path d="M${x},${y - t * 1.6} L${x + t},${y + t * 0.6} L${x + t * 0.2},${y + t * 0.6} Z" fill="${shade}"/>`;
    if (snow) s += `<path d="M${x},${y - t * 1.6} L${x - t * 0.38},${y - t * 0.7} L${x + t * 0.38},${y - t * 0.7} Z" fill="#e2e8f0" opacity="0.85"/>`;
  }
  return s;
}

/** Round-crowned maple trees in autumn reds and golds */
function maples(r: () => number, cx: number, cy: number, n: number, spread: number): string {
  let s = '';
  const trees: Array<[number, number, number, string]> = [];
  const cols = ['#b4532a', '#c2410c', '#d97706', '#9a3412'];
  for (let i = 0; i < n; i++) trees.push([cx + (r() - 0.5) * spread * 2, cy + (r() - 0.5) * spread, 4.5 + r() * 3.5, cols[Math.floor(r() * cols.length)]]);
  trees.sort((a, b) => a[1] - b[1]);
  for (const [x, y, t, c] of trees) {
    s += `<rect x="${x - 0.8}" y="${y - t * 0.2}" width="1.6" height="${t * 0.9}" fill="#3b2412"/>`;
    s += `<circle cx="${x}" cy="${y - t * 0.6}" r="${t}" fill="${c}"/>`;
    s += `<circle cx="${x + t * 0.35}" cy="${y - t * 0.4}" r="${t * 0.6}" fill="#000" opacity="0.18"/>`;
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

/**
 * Act II map: snowfields and a frozen lake in the west, the maple woods in the middle, the storm
 * plain of the twin kings in the north-east under dark clouds. `reached` as for act I (-1 = none yet).
 */
export function campaignMapSvg2(reached: number, animate = true): string {
  const r = rng(20261210);
  const blobs = CAMP_NODES_2.map(
    (n, i) => `<ellipse cx="${n.x}" cy="${n.y}" rx="230" ry="170" fill="${REGION_TINT_2[i]}" opacity="0.6"/>`
  ).join('');
  const road = roadPath(CAMP_NODES_2);
  const done = reached > 0 ? roadPath(CAMP_NODES_2.slice(0, reached + 1)) : '';
  const flakes = Array.from({ length: 40 }, () => `<circle cx="${(r() * 360).toFixed(0)}" cy="${(r() * 380).toFixed(0)}" r="${(0.8 + r() * 1.4).toFixed(1)}" fill="#f8fafc" opacity="${(0.35 + r() * 0.4).toFixed(2)}"/>`).join('');
  const bolts = `<path d="M905,10 L885,52 L900,52 L878,98" stroke="#fde68a" stroke-width="2.2" fill="none" opacity="0.7" stroke-linejoin="round"/>
    <path d="M760,0 L748,30 L758,30 L744,58" stroke="#fde68a" stroke-width="1.6" fill="none" opacity="0.5" stroke-linejoin="round"/>`;
  return `<svg class="cm-svg" viewBox="0 0 ${CAMP_W} ${CAMP_H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <filter id="cm2-blur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="50"/></filter>
      <filter id="cm2-glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <radialGradient id="cm2-vig" cx="50%" cy="50%" r="70%"><stop offset="55%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="0.72"/></radialGradient>
      <linearGradient id="cm2-ice" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#bfdbfe"/><stop offset="1" stop-color="#7dd3fc"/></linearGradient>
      <radialGradient id="cm2-storm" cx="85%" cy="10%" r="45%"><stop offset="0" stop-color="#0f172a" stop-opacity="0.85"/><stop offset="1" stop-color="#0f172a" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="${CAMP_W}" height="${CAMP_H}" fill="#3b4250"/>
    <g filter="url(#cm2-blur)">${blobs}</g>
    <ellipse cx="95" cy="120" rx="80" ry="38" fill="url(#cm2-ice)" opacity="0.75"/>
    <path d="M40,118 l30,-6 M82,132 l26,4 M120,108 l22,10" stroke="#e0f2fe" stroke-width="1.4" opacity="0.8"/>
    <path d="M330,${CAMP_H} C350,320 380,300 420,286 C470,268 520,262 560,236 C600,210 640,170 680,150 C720,130 760,140 800,${CAMP_H}"
      stroke="#1e4a6e" stroke-width="12" fill="none" stroke-linecap="round" opacity="0.9"/>
    <path d="M330,${CAMP_H} C350,320 380,300 420,286 C470,268 520,262 560,236 C600,210 640,170 680,150 C720,130 760,140 800,${CAMP_H}"
      stroke="#60a5fa" stroke-width="4" fill="none" stroke-linecap="round" opacity="0.6"/>
    ${mountains(r, 120, 40, 7, 70)}
    ${mountains(r, 330, 70, 6, 55)}
    ${mountains(r, 640, 55, 6, 60)}
    ${mountains(r, 960, 300, 5, 40)}
    ${forest(r, 60, 300, 14, 40, '#24412e', '#182c20', true)}
    ${forest(r, 270, 340, 12, 40, '#24412e', '#182c20', true)}
    ${maples(r, 470, 140, 20, 60)}
    ${maples(r, 590, 300, 22, 60)}
    ${maples(r, 400, 250, 10, 35)}
    ${forest(r, 760, 260, 14, 45, '#1e2b26', '#141d19')}
    ${forest(r, 930, 190, 10, 35, '#1e2b26', '#141d19')}
    <path d="${road}" stroke="#2a1d10" stroke-width="11" fill="none" stroke-linecap="round" opacity="0.85"/>
    <path d="${road}" stroke="#c9a96a" stroke-width="2.4" fill="none" stroke-dasharray="3 9" stroke-linecap="round" opacity="0.6"/>
    ${done ? `<path class="cm-done ${animate ? 'anim' : ''}" d="${done}" stroke="#fbbf24" stroke-width="4" fill="none" stroke-linecap="round" filter="url(#cm2-glow)"/>` : ''}
    <rect width="${CAMP_W}" height="${CAMP_H}" fill="url(#cm2-storm)"/>
    ${bolts}
    ${flakes}
    <rect width="${CAMP_W}" height="${CAMP_H}" fill="url(#cm2-vig)"/>
  </svg>`;
}

/**
 * Act III map: a snowy ridge of jagged peaks (the dragon's spine) with a pass road climbing
 * through it, then scorched badlands and a smoking volcanic lair glowing in the north-east.
 */
export function campaignMapSvg3(reached: number, animate = true): string {
  const r = rng(20261211);
  const road = roadPath(CAMP_NODES_3);
  const done = reached > 0 ? roadPath(CAMP_NODES_3.slice(0, reached + 1)) : '';
  // The spine: a diagonal chain of tall jagged peaks with snow caps
  let spine = '';
  for (let i = 0; i < 14; i++) {
    const x = 60 + i * 52 + (r() - 0.5) * 20;
    const y = 330 - i * 18 + (r() - 0.5) * 24;
    const h = 60 + r() * 50;
    const w = 34 + r() * 22;
    spine += `<path d="M${x - w},${y} L${x - w * 0.2},${y - h} L${x + w * 0.1},${y - h * 0.82} L${x + w},${y} Z" fill="#3f3a40"/>`;
    spine += `<path d="M${x - w * 0.2},${y - h} L${x + w * 0.1},${y - h * 0.82} L${x + w},${y} L${x + w * 0.35},${y} Z" fill="#2a262c"/>`;
    if (i < 8) spine += `<path d="M${x - w * 0.42},${y - h * 0.62} L${x - w * 0.2},${y - h} L${x + w * 0.1},${y - h * 0.82} L${x + w * 0.02},${y - h * 0.62} Z" fill="#e2e8f0" opacity="0.9"/>`;
  }
  const lava = `<path d="M690,175 C720,190 760,200 800,230 C840,260 880,300 930,${CAMP_H}" stroke="#7c2d12" stroke-width="12" fill="none" stroke-linecap="round"/>
    <path d="M690,175 C720,190 760,200 800,230 C840,260 880,300 930,${CAMP_H}" stroke="#fb923c" stroke-width="4" fill="none" stroke-linecap="round" opacity="0.9" filter="url(#cm3-glow)"/>`;
  const volcano = `<path d="M690,175 L735,95 L785,95 L830,175 Z" fill="#2b1d1a"/>
    <path d="M735,95 L785,95 L775,108 L745,108 Z" fill="#f97316" filter="url(#cm3-glow)"/>
    <ellipse cx="760" cy="70" rx="46" ry="22" fill="#57534e" opacity="0.55"/>
    <ellipse cx="785" cy="42" rx="60" ry="26" fill="#44403c" opacity="0.45"/>`;
  const embers = Array.from({ length: 30 }, () => `<circle cx="${(640 + r() * 340).toFixed(0)}" cy="${(r() * 300).toFixed(0)}" r="${(0.8 + r() * 1.6).toFixed(1)}" fill="#fdba74" opacity="${(0.4 + r() * 0.5).toFixed(2)}"/>`).join('');
  return `<svg class="cm-svg" viewBox="0 0 ${CAMP_W} ${CAMP_H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <filter id="cm3-blur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="50"/></filter>
      <filter id="cm3-glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <radialGradient id="cm3-vig" cx="50%" cy="50%" r="70%"><stop offset="55%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="0.72"/></radialGradient>
      <radialGradient id="cm3-heat" cx="76%" cy="30%" r="40%"><stop offset="0" stop-color="#ea580c" stop-opacity="0.55"/><stop offset="1" stop-color="#ea580c" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="${CAMP_W}" height="${CAMP_H}" fill="#3a3632"/>
    <g filter="url(#cm3-blur)">
      <ellipse cx="240" cy="280" rx="260" ry="170" fill="#9aa7b4" opacity="0.6"/>
      <ellipse cx="770" cy="150" rx="260" ry="190" fill="#7c2d12" opacity="0.6"/>
    </g>
    <rect width="${CAMP_W}" height="${CAMP_H}" fill="url(#cm3-heat)"/>
    ${forest(r, 90, 340, 14, 45, '#24412e', '#182c20', true)}
    ${forest(r, 420, 350, 10, 40, '#24412e', '#182c20', true)}
    ${spine}
    ${lava}
    ${volcano}
    ${forest(r, 600, 300, 8, 30, '#2a2320', '#1c1715')}
    <path d="${road}" stroke="#2a1d10" stroke-width="11" fill="none" stroke-linecap="round" opacity="0.85"/>
    <path d="${road}" stroke="#c9a96a" stroke-width="2.4" fill="none" stroke-dasharray="3 9" stroke-linecap="round" opacity="0.6"/>
    ${done ? `<path class="cm-done ${animate ? 'anim' : ''}" d="${done}" stroke="#fbbf24" stroke-width="4" fill="none" stroke-linecap="round" filter="url(#cm3-glow)"/>` : ''}
    ${embers}
    <rect width="${CAMP_W}" height="${CAMP_H}" fill="url(#cm3-vig)"/>
  </svg>`;
}

/** Soft drifting clouds over the regions the player hasn't reached yet (composited HTML, no SVG filters) */
export function campaignFogHtml(reached: number, act: 1 | 2 | 3 = 1): string {
  return campNodes(act).slice(reached + 1)
    .map(
      (n, i) => `<i class="cm-cloud" style="left:${((n.x - 150) / CAMP_W) * 100}%;top:${((n.y - 85) / CAMP_H) * 100}%;animation-delay:${-i * 3}s"></i>`
    )
    .join('');
}
