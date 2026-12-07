import { getUnitDef } from '../engine/combat';
import { TILE_SIZE } from '../engine/fog';
import type { BuildingEntity, TeamId, TreeNode, UnitEntity } from '../types';

export function getTeamColor(team: TeamId): { main: string; dark: string; light: string } {
  if (team === 0) return { main: '#3b82f6', dark: '#1d4ed8', light: '#93c5fd' };
  if (team === 1) return { main: '#ef4444', dark: '#991b1b', light: '#fca5a5' };
  if (team === 2) return { main: '#f59e0b', dark: '#92400e', light: '#fde68a' };
  return { main: '#22c55e', dark: '#166534', light: '#86efac' };
}

export function drawTree(ctx: CanvasRenderingContext2D, tree: TreeNode, time: number): void {
  const sway = Math.sin(time * 1.6 + tree.tileX * 0.7 + tree.tileY * 0.5) * 1.8;
  const x = tree.x;
  const y = tree.y;
  const healthScale = 0.6 + 0.4 * (tree.lumber / tree.maxLumber);

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(x + 4, y + 7, 13 * healthScale, 7 * healthScale, 0, 0, Math.PI * 2);
  ctx.fill();

  // Trunk
  ctx.fillStyle = '#5c3a21';
  ctx.fillRect(x - 3, y - 5, 6, 12);

  // Layered canopy (pine or oak by variant)
  if (tree.variant === 0) {
    // Pine layers
    const colors = ['#14532d', '#166534', '#15803d'];
    for (let i = 0; i < 3; i++) {
      const w = (15 - i * 3.5) * healthScale;
      const ly = y - 5 - i * 7 * healthScale;
      ctx.fillStyle = colors[i];
      ctx.beginPath();
      ctx.moveTo(x + sway * (i * 0.35), ly - 10 * healthScale);
      ctx.lineTo(x - w, ly + 4);
      ctx.lineTo(x + w, ly + 4);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    // Lush Fantasy Oak
    const baseColor = tree.variant === 1 ? '#166534' : '#1e5631';
    const hiColor = tree.variant === 1 ? '#22c55e' : '#4ade80';
    ctx.fillStyle = baseColor;
    ctx.beginPath();
    ctx.arc(x - 5 + sway * 0.4, y - 10, 10 * healthScale, 0, Math.PI * 2);
    ctx.arc(x + 6 + sway * 0.4, y - 9, 9.5 * healthScale, 0, Math.PI * 2);
    ctx.arc(x + sway * 0.6, y - 16, 11 * healthScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = hiColor;
    ctx.globalAlpha = 0.32;
    ctx.beginPath();
    ctx.arc(x - 2 + sway * 0.6, y - 18, 7 * healthScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

export function drawBuilding(
  ctx: CanvasRenderingContext2D,
  b: BuildingEntity,
  time: number,
  isSelected: boolean
): void {
  const w = b.tileW * TILE_SIZE;
  const h = b.tileH * TILE_SIZE;
  const left = b.x - w / 2;
  const top = b.y - h / 2;
  const tc = getTeamColor(b.team);

  // Selection ring beneath building
  if (isSelected) {
    ctx.strokeStyle = b.team === 0 ? '#4ade80' : b.team === 1 ? '#ef4444' : '#fbbf24';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(b.x, b.y + h * 0.14, w * 0.56, h * 0.44, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.beginPath();
  ctx.ellipse(b.x + 6, b.y + h * 0.22, w * 0.52, h * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();

  // Special neutral buildings
  if (b.defId === 'gold_mine') {
    drawGoldMine(ctx, b, w, h, time);
    return;
  }
  if (b.defId === 'healing_fountain') {
    drawHealingFountain(ctx, b, w, h, time);
    return;
  }
  if (b.defId === 'goblin_shop') {
    drawGoblinShop(ctx, b, w, h, time);
    return;
  }

  const buildScale = b.completed ? 1 : 0.35 + 0.65 * b.buildProgress;
  const isOrc = b.faction === 'orc';

  ctx.save();
  if (!b.completed) {
    ctx.globalAlpha = 0.72 + 0.25 * b.buildProgress;
  }

  // Stone/Dirt foundation pad
  ctx.fillStyle = isOrc ? '#574636' : '#64748b';
  ctx.fillRect(left + 4, top + 8, w - 8, h - 12);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(left + 4, top + 8, w - 8, h - 12);

  // 2.5D Extruded Walls
  const wallH = (b.tileW >= 3 ? 28 : 20) * buildScale;
  const bodyTop = top + 12 - wallH * 0.35;

  // Main wall block
  ctx.fillStyle = isOrc ? '#7c4a2d' : '#cbd5e1';
  ctx.fillRect(left + 8, bodyTop, w - 16, h - 20);
  // Wall shaded bottom face
  ctx.fillStyle = isOrc ? '#54301c' : '#94a3b8';
  ctx.fillRect(left + 8, bodyTop + h - 32, w - 16, 12);

  // Roof / Top architecture by building role
  const roofColor = isOrc ? '#7f1d1d' : tc.dark;
  const roofHighlight = isOrc ? '#b91c1c' : tc.main;

  if (b.defId === 'town_hall' || b.defId === 'keep' || b.defId === 'castle' || b.defId === 'great_hall' || b.defId === 'stronghold' || b.defId === 'fortress') {
    const tier = b.defId === 'castle' || b.defId === 'fortress' ? 3 : b.defId === 'keep' || b.defId === 'stronghold' ? 2 : 1;
    // Pitched roof
    ctx.fillStyle = roofColor;
    ctx.beginPath();
    ctx.moveTo(b.x, bodyTop - 16 - tier * 5);
    ctx.lineTo(left + 4, bodyTop + 14);
    ctx.lineTo(left + w - 4, bodyTop + 14);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.stroke();

    // Corner towers for Tier 2 & Tier 3!
    if (tier >= 2) {
      const towerColor = isOrc ? '#78350f' : '#e2e8f0';
      const positions = tier === 3
        ? [[left + 6, bodyTop - 6], [left + w - 18, bodyTop - 6], [left + 6, top + h - 24], [left + w - 18, top + h - 24]]
        : [[left + 6, bodyTop - 4], [left + w - 18, bodyTop - 4]];
      for (const [tx, ty] of positions) {
        ctx.fillStyle = towerColor;
        ctx.fillRect(tx, ty, 13, 20);
        ctx.fillStyle = roofHighlight;
        ctx.beginPath();
        ctx.moveTo(tx + 6.5, ty - 9);
        ctx.lineTo(tx - 1, ty + 2);
        ctx.lineTo(tx + 14, ty + 2);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Golden Crown/Spikes emblem + animated banner
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(b.x - 5, bodyTop + 16, 10, 14);
    drawBanner(ctx, b.x, bodyTop - 18 - tier * 5, tc.main, time);
  } else if (b.defId === 'guard_tower' || b.defId === 'watch_tower') {
    // Tall slender tower
    ctx.fillStyle = isOrc ? '#6d4c3d' : '#cbd5e1';
    ctx.fillRect(b.x - 13, bodyTop - 18, 26, 40);
    ctx.fillStyle = roofHighlight;
    ctx.beginPath();
    ctx.moveTo(b.x, bodyTop - 32);
    ctx.lineTo(b.x - 18, bodyTop - 14);
    ctx.lineTo(b.x + 18, bodyTop - 14);
    ctx.closePath();
    ctx.fill();
    // Arrow slit
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(b.x - 3, bodyTop - 6, 6, 10);
  } else if (b.defId === 'altar_kings' || b.defId === 'altar_storms') {
    // Glowing Hero Altar with sacred flame
    ctx.fillStyle = isOrc ? '#44403c' : '#e2e8f0';
    ctx.beginPath();
    ctx.arc(b.x, b.y - 4, w * 0.34, 0, Math.PI * 2);
    ctx.fill();
    const pulse = 0.7 + 0.3 * Math.sin(time * 4);
    ctx.fillStyle = isOrc ? `rgba(249, 115, 22, ${pulse})` : `rgba(250, 204, 21, ${pulse})`;
    ctx.beginPath();
    ctx.arc(b.x, b.y - 8, 13 + pulse * 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fffbeb';
    ctx.beginPath();
    ctx.arc(b.x, b.y - 8, 6, 0, Math.PI * 2);
    ctx.fill();
  } else if (b.defId === 'farm' || b.defId === 'burrow') {
    // Cozy Farm roof or Spiked Orc Burrow dome
    ctx.fillStyle = isOrc ? '#92400e' : '#d97706';
    ctx.beginPath();
    ctx.arc(b.x, bodyTop + 12, w * 0.36, Math.PI, 0);
    ctx.lineTo(b.x + w * 0.36, bodyTop + 22);
    ctx.lineTo(b.x - w * 0.36, bodyTop + 22);
    ctx.closePath();
    ctx.fill();
    // Door
    ctx.fillStyle = '#1e1b18';
    ctx.fillRect(b.x - 5, bodyTop + 14, 10, 12);
    if (isOrc) {
      // Orc spikes
      ctx.strokeStyle = '#e5e7eb';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(b.x - 16, bodyTop + 4);
      ctx.lineTo(b.x - 24, bodyTop - 5);
      ctx.moveTo(b.x + 16, bodyTop + 4);
      ctx.lineTo(b.x + 24, bodyTop - 5);
      ctx.stroke();
    }
  } else if (b.defId === 'arcane_sanctum' || b.defId === 'spirit_lodge') {
    // Glowing magic crystal spire
    ctx.fillStyle = isOrc ? '#581c87' : '#312e81';
    ctx.beginPath();
    ctx.moveTo(b.x, bodyTop - 22);
    ctx.lineTo(left + 12, bodyTop + 16);
    ctx.lineTo(left + w - 12, bodyTop + 16);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(b.x, bodyTop - 22 + Math.sin(time * 3) * 2.5, 6, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Barracks / Blacksmith / War Mill / Aviary / Beastiary
    ctx.fillStyle = roofHighlight;
    ctx.fillRect(left + 6, bodyTop - 6, w - 12, 20);
    ctx.strokeStyle = '#0f172a';
    ctx.strokeRect(left + 6, bodyTop - 6, w - 12, 20);
    // Gate
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(b.x - 9, bodyTop + 18, 18, 18);
    drawBanner(ctx, left + 12, bodyTop - 10, tc.main, time);
    if (b.defId === 'blacksmith' || b.defId === 'war_mill') {
      // Glowing forge hearth
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(b.x + 14, bodyTop + 14, 5 + Math.sin(time * 8) * 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Construction scaffolding overlay
  if (!b.completed) {
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 2;
    ctx.strokeRect(left + 6, top + 6, w - 12, h - 12);
    ctx.beginPath();
    ctx.moveTo(left + 6, top + 6);
    ctx.lineTo(left + w - 6, top + h - 6);
    ctx.moveTo(left + w - 6, top + 6);
    ctx.lineTo(left + 6, top + h - 6);
    ctx.stroke();

    // Build progress bar
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(left + 8, top - 8, w - 16, 6);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(left + 9, top - 7, (w - 18) * b.buildProgress, 4);
  }

  ctx.restore();

  // Burning fire when damaged (<50% HP)
  if (b.completed && b.hp < b.maxHp * 0.5) {
    const fSize = 6 + Math.sin(time * 12 + b.x) * 3;
    ctx.fillStyle = 'rgba(249, 115, 22, 0.85)';
    ctx.beginPath();
    ctx.arc(b.x - 10, b.y - 12, fSize, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(250, 204, 21, 0.85)';
    ctx.beginPath();
    ctx.arc(b.x - 10, b.y - 14, fSize * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Production progress bar for player buildings
  if (b.team === 0 && b.completed && b.queue.length > 0) {
    const q = b.queue[0];
    const pct = 1 - q.remaining / Math.max(0.1, q.total);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(left + 8, top + h + 2, w - 16, 5);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(left + 9, top + h + 3, (w - 18) * pct, 3);
  }

  // Health bar (always shown if selected or injured)
  if (isSelected || b.hp < b.maxHp) {
    drawHealthBar(ctx, b.x - w * 0.42, top - 14, w * 0.84, 5, b.hp / b.maxHp, b.team === 0 ? '#22c55e' : '#ef4444');
  }
}

function drawBanner(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, time: number): void {
  ctx.strokeStyle = '#d6d3d1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y + 6);
  ctx.lineTo(x, y - 10);
  ctx.stroke();

  const wave = Math.sin(time * 5 + x) * 2.5;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - 10);
  ctx.lineTo(x + 12, y - 7 + wave);
  ctx.lineTo(x, y - 3);
  ctx.closePath();
  ctx.fill();
}

function drawGoldMine(ctx: CanvasRenderingContext2D, b: BuildingEntity, w: number, h: number, time: number): void {
  // Golden rocky mound
  ctx.fillStyle = '#78716c';
  ctx.beginPath();
  ctx.arc(b.x, b.y - 4, w * 0.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#a16207';
  ctx.beginPath();
  ctx.arc(b.x - 4, b.y - 8, w * 0.34, 0, Math.PI * 2);
  ctx.fill();

  // Dark timber entrance
  ctx.fillStyle = '#1c1917';
  ctx.beginPath();
  ctx.arc(b.x, b.y + 8, 15, Math.PI, 0);
  ctx.lineTo(b.x + 15, b.y + 22);
  ctx.lineTo(b.x - 15, b.y + 22);
  ctx.closePath();
  ctx.fill();

  // Shimmering gold nuggets
  const glow = 0.65 + 0.35 * Math.sin(time * 4 + b.x);
  ctx.fillStyle = `rgba(250, 204, 21, ${glow})`;
  [[-16, -12], [14, -14], [-22, 6], [19, 8], [2, -20]].forEach(([ox, oy]) => {
    ctx.beginPath();
    ctx.arc(b.x + ox, b.y + oy, 4.5, 0, Math.PI * 2);
    ctx.fill();
  });

  // Remaining gold label
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fef08a';
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.lineWidth = 3;
  const label = `🪙 ${b.goldRemaining ?? 0}`;
  ctx.strokeText(label, b.x, b.y - h * 0.45);
  ctx.fillText(label, b.x, b.y - h * 0.45);
}

function drawHealingFountain(ctx: CanvasRenderingContext2D, b: BuildingEntity, w: number, h: number, time: number): void {
  // Stone basin
  ctx.fillStyle = '#94a3b8';
  ctx.beginPath();
  ctx.arc(b.x, b.y, w * 0.42, 0, Math.PI * 2);
  ctx.fill();
  // Glowing aqua water
  ctx.fillStyle = '#06b6d4';
  ctx.beginPath();
  ctx.arc(b.x, b.y, w * 0.32, 0, Math.PI * 2);
  ctx.fill();
  // Expanding ripple ring
  const rip = (time * 18) % 26;
  ctx.strokeStyle = `rgba(165, 243, 252, ${1 - rip / 26})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(b.x, b.y, 6 + rip, 0, Math.PI * 2);
  ctx.stroke();

  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#67e8f9';
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.lineWidth = 3;
  ctx.strokeText('💧 生命之泉', b.x, b.y - h * 0.46);
  ctx.fillText('💧 生命之泉', b.x, b.y - h * 0.46);
}

function drawGoblinShop(ctx: CanvasRenderingContext2D, b: BuildingEntity, w: number, h: number, time: number): void {
  // Colorful striped merchant tent
  ctx.fillStyle = '#7c3aed';
  ctx.beginPath();
  ctx.moveTo(b.x, b.y - 34);
  ctx.lineTo(b.x - w * 0.42, b.y + 16);
  ctx.lineTo(b.x + w * 0.42, b.y + 16);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.moveTo(b.x, b.y - 34);
  ctx.lineTo(b.x - 14, b.y + 16);
  ctx.lineTo(b.x + 14, b.y + 16);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#1e1b4b';
  ctx.fillRect(b.x - 10, b.y + 2, 20, 14);

  const glow = 0.7 + 0.3 * Math.sin(time * 5);
  ctx.fillStyle = `rgba(253, 224, 71, ${glow})`;
  ctx.beginPath();
  ctx.arc(b.x - 20, b.y + 10, 4, 0, Math.PI * 2);
  ctx.arc(b.x + 20, b.y + 10, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#e9d5ff';
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.lineWidth = 3;
  ctx.strokeText('🏪 地精商店', b.x, b.y - h * 0.46);
  ctx.fillText('🏪 地精商店', b.x, b.y - h * 0.46);
}

export function drawUnit(
  ctx: CanvasRenderingContext2D,
  u: UnitEntity,
  time: number,
  isSelected: boolean
): void {
  const def = getUnitDef(u.defId);
  const tc = getTeamColor(u.team);
  const isInvisible = u.buffs.some((b) => b.invisible);
  const isFlying = !!def.isFlying;
  const flyOffset = isFlying ? -18 + Math.sin(time * 5 + u.x) * 3 : 0;
  const bob = Math.sin(u.animTimer * 1.4) * (Math.hypot(u.vx, u.vy) > 5 ? 1.8 : 0.4);
  const x = u.x;
  const y = u.y + flyOffset + bob;
  const r = def.radius;

  ctx.save();
  if (isInvisible || u.isIllusion) {
    ctx.globalAlpha = u.isIllusion ? 0.72 : 0.45;
  }

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.beginPath();
  ctx.ellipse(u.x, u.y + r * 0.45, r * 0.95, r * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hero iconic WC3 golden glow ring underfoot!
  if (u.isHero) {
    const pulse = 0.55 + 0.25 * Math.sin(time * 3.5);
    ctx.strokeStyle = u.team === 0 ? `rgba(250, 204, 21, ${pulse})` : `rgba(248, 113, 113, ${pulse})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(u.x, u.y + 3, r + 6, (r + 6) * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Selection ring
  if (isSelected) {
    ctx.strokeStyle = u.team === 0 ? '#4ade80' : u.team === 1 ? '#ef4444' : '#fbbf24';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(u.x, u.y + 3, r + 3, (r + 3) * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Bladestorm whirling steel aura!
  if (u.buffs.some((b) => b.bladestorm)) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(time * 18);
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 38, 0, Math.PI * 1.4);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 28, Math.PI, Math.PI * 2.2);
    ctx.stroke();
    ctx.restore();
  }

  // Flying wings for Gryphon / Wind Rider / Drake
  if (isFlying) {
    const flap = Math.sin(time * 12 + u.x) * 9;
    ctx.fillStyle = u.defId === 'forest_drake' ? '#15803d' : u.defId === 'wind_rider' ? '#a16207' : '#d6d3d1';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - r - 12, y - 6 + flap);
    ctx.lineTo(x - r * 0.4, y + 6);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + r + 12, y - 6 + flap);
    ctx.lineTo(x + r * 0.4, y + 6);
    ctx.closePath();
    ctx.fill();
  }

  // Unit Body
  const skinColor =
    u.faction === 'orc'
      ? '#4d7c0f'
      : u.faction === 'neutral'
        ? u.defId === 'granite_golem'
          ? '#78716c'
          : u.defId === 'forest_drake'
            ? '#16a34a'
            : '#a16207'
        : u.defId === 'water_elemental'
          ? '#0ea5e9'
          : '#f5d0a9';

  // Armor / Torso
  ctx.fillStyle = u.defId === 'water_elemental' ? '#0284c7' : u.defId === 'spirit_wolf' ? '#7e22ce' : tc.main;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.85, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Head / Helmet
  ctx.fillStyle = skinColor;
  ctx.beginPath();
  ctx.arc(x, y - r * 0.45, r * 0.48, 0, Math.PI * 2);
  ctx.fill();

  // Hero Crown / Distinctive Headgear
  if (u.isHero) {
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(x - 7, y - r * 0.85);
    ctx.lineTo(x - 4, y - r * 1.25);
    ctx.lineTo(x, y - r * 0.95);
    ctx.lineTo(x + 4, y - r * 1.25);
    ctx.lineTo(x + 7, y - r * 0.85);
    ctx.closePath();
    ctx.fill();
  }

  // Weapon swing directional graphic
  const swing = u.attackAnimTimer > 0 ? Math.sin(u.attackAnimTimer * 24) * 0.9 : 0;
  const ang = u.facing + swing;
  const wx = x + Math.cos(ang) * (r + 7);
  const wy = y + Math.sin(ang) * (r + 7);

  ctx.strokeStyle = def.isCaster || u.defId === 'archmage' || u.defId === 'farseer' ? '#38bdf8' : '#e2e8f0';
  ctx.lineWidth = u.isHero ? 3 : 2;
  ctx.beginPath();
  ctx.moveTo(x + Math.cos(ang) * 4, y + Math.sin(ang) * 4);
  ctx.lineTo(wx, wy);
  ctx.stroke();

  // Worker carrying gold or lumber indicator!
  if (def.isWorker && u.carryAmount > 0) {
    ctx.fillStyle = u.carryType === 'gold' ? '#facc15' : '#854d0e';
    ctx.beginPath();
    ctx.arc(x + 6, y + 3, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Divine Shield golden bubble
  if (u.buffs.some((b) => b.invulnerable)) {
    ctx.strokeStyle = '#fef08a';
    ctx.fillStyle = 'rgba(254, 240, 138, 0.22)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y - 2, r + 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Bloodlust / Slow / Ensnare visual indicator
  if (u.buffs.some((b) => b.id === 'bloodlust')) {
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r + 4, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (u.buffs.some((b) => b.ensnared)) {
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x - r, y - r * 0.6, r * 2, r * 1.2);
  }

  ctx.restore();

  // Hero Level badge
  if (u.isHero) {
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(x - r - 2, y - r - 4, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fef08a';
    ctx.fillText(String(u.heroLevel), x - r - 2, y - r - 3.5);
  }

  // Health & Mana Bars
  if (isSelected || u.hp < u.maxHp || u.isHero) {
    const bw = Math.max(26, r * 2.1);
    const bx = x - bw / 2;
    const by = y - r - 12;
    const hpColor = u.team === 0 ? '#22c55e' : u.team === 1 ? '#ef4444' : '#f59e0b';
    drawHealthBar(ctx, bx, by, bw, 4, u.hp / Math.max(1, u.maxHp), hpColor);
    if (u.maxMana > 0) {
      drawHealthBar(ctx, bx, by + 4.5, bw, 2.5, u.mana / u.maxMana, '#38bdf8');
    }
  }
}

export function drawHealthBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  ratio: number,
  color: string
): void {
  const clamped = Math.max(0, Math.min(1, ratio));
  ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
  ctx.fillRect(x - 0.5, y - 0.5, w + 1, h + 1);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * clamped, h);
}
