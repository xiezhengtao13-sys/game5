import { CITADEL_BUILDINGS, CITADEL_BUILDING_LIST } from '../data/citadel';
import type { CitadelBuildingId, CitadelSaveState } from '../types';

/**
 * Renders the interactive 2.5D Sanctuary Citadel (圣域主城) highland map
 * where players click plots to construct & upgrade persistent buildings!
 */
export function renderCitadelCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  save: CitadelSaveState,
  selectedId: CitadelBuildingId,
  hoveredId: CitadelBuildingId | null,
  time: number
): void {
  // Sky / Mountain horizon gradient
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, '#1e3a5f');
  bg.addColorStop(0.28, '#2d5a3d');
  bg.addColorStop(1, '#1e3f28');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Distant mountain silhouettes
  ctx.fillStyle = '#15293d';
  ctx.beginPath();
  ctx.moveTo(0, height * 0.28);
  ctx.lineTo(width * 0.14, height * 0.08);
  ctx.lineTo(width * 0.3, height * 0.24);
  ctx.lineTo(width * 0.52, height * 0.05);
  ctx.lineTo(width * 0.72, height * 0.22);
  ctx.lineTo(width * 0.88, height * 0.09);
  ctx.lineTo(width, height * 0.26);
  ctx.lineTo(width, height * 0.35);
  ctx.lineTo(0, height * 0.35);
  ctx.closePath();
  ctx.fill();

  // Flowing river moat at bottom
  ctx.fillStyle = '#1d6fa5';
  ctx.beginPath();
  ctx.moveTo(0, height * 0.88);
  ctx.quadraticCurveTo(width * 0.5, height * 0.81, width, height * 0.9);
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  ctx.fill();

  // Citadel Stone Plaza Ellipse
  ctx.fillStyle = '#475569';
  ctx.beginPath();
  ctx.ellipse(width * 0.5, height * 0.5, width * 0.39, height * 0.35, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Inner cobblestone terrace
  ctx.fillStyle = '#64748b';
  ctx.beginPath();
  ctx.ellipse(width * 0.5, height * 0.49, width * 0.33, height * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();

  // Roads radiating from Keep to all outer building plots
  const keepPos = CITADEL_BUILDINGS.keep;
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 10;
  for (const id of CITADEL_BUILDING_LIST) {
    if (id === 'keep') continue;
    const d = CITADEL_BUILDINGS[id];
    ctx.beginPath();
    ctx.moveTo(keepPos.mapX * width, keepPos.mapY * height);
    ctx.lineTo(d.mapX * width, d.mapY * height);
    ctx.stroke();
  }

  // Animated patrolling citadel guards
  for (let i = 0; i < 4; i++) {
    const ang = time * 0.35 + (i * Math.PI) / 2;
    const gx = width * 0.5 + Math.cos(ang) * width * 0.22;
    const gy = height * 0.49 + Math.sin(ang) * height * 0.19;
    ctx.fillStyle = save.selectedFaction === 'human' ? '#60a5fa' : '#f87171';
    ctx.beginPath();
    ctx.arc(gx, gy, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sort building plots by Y for proper 2.5D overlap
  const sorted = [...CITADEL_BUILDING_LIST].sort(
    (a, b) => CITADEL_BUILDINGS[a].mapY - CITADEL_BUILDINGS[b].mapY
  );

  for (const id of sorted) {
    const def = CITADEL_BUILDINGS[id];
    const st = save.buildings[id] ?? { built: false, level: 0 };
    const cx = def.mapX * width;
    const cy = def.mapY * height;
    const isSel = selectedId === id;
    const isHov = hoveredId === id;

    // Selection / Hover halo
    if (isSel || isHov) {
      const pulse = 0.6 + 0.4 * Math.sin(time * 5);
      ctx.strokeStyle = isSel ? `rgba(250, 204, 21, ${pulse})` : 'rgba(148, 163, 184, 0.8)';
      ctx.lineWidth = isSel ? 3 : 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 12, 46, 26, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (!st.built) {
      // Unbuilt blueprint construction plot
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 10, 36, 20, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fde047';
      ctx.fillText('+', cx, cy + 14);
    } else {
      // Built 2.5D Citadel Structure scaling dramatically with level (1..5)!
      const lv = st.level;
      const bw = 44 + lv * 5 + (id === 'keep' ? 22 : 0);
      const bh = 28 + lv * 6 + (id === 'keep' ? 18 : 0);

      // Shadow
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(cx + 5, cy + 14, bw * 0.65, 20, 0, 0, Math.PI * 2);
      ctx.fill();

      // Stone base
      ctx.fillStyle = lv >= 4 ? '#e2e8f0' : lv >= 2 ? '#cbd5e1' : '#a8a29e';
      ctx.fillRect(cx - bw / 2, cy - bh * 0.65, bw, bh);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(cx - bw / 2, cy - bh * 0.65, bw, bh);

      // Roof / Spires colored by building & faction
      const roofCol =
        id === 'keep'
          ? '#1d4ed8'
          : id === 'forge'
            ? '#b91c1c'
            : id === 'academy'
              ? '#6d28d9'
              : id === 'shrine'
                ? '#0284c7'
                : id === 'market'
                  ? '#b45309'
                  : '#334155';

      ctx.fillStyle = roofCol;
      ctx.beginPath();
      ctx.moveTo(cx, cy - bh * 1.18);
      ctx.lineTo(cx - bw * 0.58, cy - bh * 0.58);
      ctx.lineTo(cx + bw * 0.58, cy - bh * 0.58);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Golden trim & corner turrets at Lv3+
      if (lv >= 3) {
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(cx - bw / 2 - 4, cy - bh * 0.85, 8, bh * 0.8);
        ctx.fillRect(cx + bw / 2 - 4, cy - bh * 0.85, 8, bh * 0.8);
      }

      // Floating glowing icon
      ctx.font = `${id === 'keep' ? 24 : 19}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(def.icon, cx, cy - bh * 0.08);
    }

    // Label Pill below plot
    const label = st.built ? `${def.name} Lv.${st.level}` : `${def.name} (待建造)`;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    const tw = ctx.measureText(label).width + 14;
    ctx.fillStyle = isSel ? 'rgba(250, 204, 21, 0.92)' : 'rgba(15, 23, 42, 0.84)';
    ctx.fillRect(cx - tw / 2, cy + 20, tw, 18);
    ctx.strokeStyle = isSel ? '#fef08a' : 'rgba(148, 163, 184, 0.4)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - tw / 2, cy + 20, tw, 18);
    ctx.fillStyle = isSel ? '#0f172a' : st.built ? '#f8fafc' : '#fde047';
    ctx.fillText(label, cx, cy + 33);
  }
}

export function hitTestCitadelPlot(
  px: number,
  py: number,
  width: number,
  height: number
): CitadelBuildingId | null {
  for (const id of CITADEL_BUILDING_LIST) {
    const def = CITADEL_BUILDINGS[id];
    const cx = def.mapX * width;
    const cy = def.mapY * height;
    if (Math.hypot(px - cx, py - cy) < 52) {
      return id;
    }
  }
  return null;
}
