import type { MapDef } from '../types';

/**
 * Small painted minimap of a map definition for menu cards: terrain, forests, rivers and bridges,
 * gold mines, neutral camps, and both starting positions.
 */
export function drawMapPreview(canvas: HTMLCanvasElement, map: MapDef): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = canvas.clientWidth || canvas.width;
  const cssH = canvas.clientHeight || canvas.height;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const s = Math.min(cssW / map.width, cssH / map.height);
  const ox = (cssW - map.width * s) / 2;
  const oy = (cssH - map.height * s) / 2;
  const X = (tx: number) => ox + tx * s;
  const Y = (ty: number) => oy + ty * s;

  // Ground with a soft vignette
  const g = ctx.createRadialGradient(cssW / 2, cssH / 2, 4, cssW / 2, cssH / 2, cssW * 0.75);
  const winter = map.biome === 'winter';
  const autumn = map.biome === 'autumn';
  g.addColorStop(0, winter ? '#e4ebf3' : autumn ? '#a8923f' : '#5f8f43');
  g.addColorStop(1, winter ? '#a9b8c8' : autumn ? '#6b5426' : '#3a5f2c');
  ctx.fillStyle = g;
  ctx.fillRect(ox, oy, map.width * s, map.height * s);

  // Forests
  for (const f of map.forestClusters) {
    ctx.fillStyle = winter
      ? `rgba(38, 74, 60, ${0.5 + f.density * 0.4})`
      : autumn
        ? `rgba(150, 58, 24, ${0.55 + f.density * 0.4})`
        : `rgba(22, 64, 30, ${0.55 + f.density * 0.4})`;
    ctx.beginPath();
    ctx.ellipse(X(f.tileX), Y(f.tileY), Math.max(1.5, f.rx * s), Math.max(1.5, f.ry * s), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Rivers and bridges
  ctx.lineCap = 'round';
  for (const r of map.rivers) {
    ctx.strokeStyle = winter ? '#5b8fb5' : '#3b82c4';
    ctx.lineWidth = Math.max(2, r.width * s * 1.6);
    ctx.beginPath();
    ctx.moveTo(X(r.x1), Y(r.y1));
    ctx.lineTo(X(r.x2), Y(r.y2));
    ctx.stroke();
  }
  ctx.fillStyle = '#a16207';
  for (const b of map.bridges) {
    ctx.fillRect(X(b.tileX + b.w * 0.3), Y(b.tileY + b.h * 0.3), Math.max(2, b.w * s * 0.4), Math.max(2, b.h * s * 0.4));
  }

  // Walls (story maps)
  if (map.wallSegments?.length) {
    ctx.fillStyle = '#94a3b8';
    for (const w of map.wallSegments) ctx.fillRect(X(w.tileX), Y(w.tileY), Math.max(1.2, s), Math.max(1.2, s));
  }

  // Neutral camps and story outposts
  const camp = (tx: number, ty: number, color: string, r: number) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(X(tx), Y(ty), r, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const c of map.creepCamps) {
    camp(c.tileX, c.tileY, c.tier === 'hard' ? '#ef4444' : c.tier === 'medium' ? '#f97316' : '#fbbf24', 1.9);
  }
  for (const z of map.storyZones ?? []) camp(z.tileX, z.tileY, '#f97316', 2.4);

  // Gold mines
  for (const m of map.goldMines) {
    ctx.fillStyle = '#fde047';
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(X(m.tileX + 1.5), Y(m.tileY) - 1);
    ctx.lineTo(X(m.tileX + 1.5) + 3, Y(m.tileY + 1.5));
    ctx.lineTo(X(m.tileX + 1.5), Y(m.tileY + 3) + 1);
    ctx.lineTo(X(m.tileX + 1.5) - 3, Y(m.tileY + 1.5));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Starting positions
  const base = (tx: number, ty: number, fill: string) => {
    const x = X(tx + 2);
    const y = Y(ty + 2);
    ctx.fillStyle = fill;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };
  base(map.enemyStart.tileX, map.enemyStart.tileY, '#dc2626');
  base(map.playerStart.tileX, map.playerStart.tileY, '#2563eb');

  // Frame
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.5)';
  ctx.lineWidth = 1;
  ctx.strokeRect(ox + 0.5, oy + 0.5, map.width * s - 1, map.height * s - 1);
}
