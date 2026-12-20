import { ITEMS } from '../data/creeps';
import { BUILDINGS } from '../data/factions';
import { getUnitDef } from '../engine/combat';
import { TILE_SIZE } from '../engine/fog';
import type { RTSGame } from '../engine/game';
import { drawBuilding, drawTree, drawUnit } from './sprites';

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
  viewW: number;
  viewH: number;
}

export interface RenderOverlays {
  dragBox?: { x1: number; y1: number; x2: number; y2: number } | null;
  buildGhost?: { defId: string; tileX: number; tileY: number; valid: boolean } | null;
  spellTarget?: { abilityId: string; radius: number; worldX: number; worldY: number } | null;
  attackCursor?: boolean;
}

export class RTSRenderer {
  private terrainCanvas: HTMLCanvasElement;
  private fogCanvas: HTMLCanvasElement;
  private fogCtx: CanvasRenderingContext2D;
  private fogImage?: ImageData;
  private fogRevision = -1;
  private lastFog?: RTSGame['fog'];
  private builtMapId = '';

  constructor() {
    this.terrainCanvas = document.createElement('canvas');
    this.fogCanvas = document.createElement('canvas');
    this.fogCtx = this.fogCanvas.getContext('2d')!;
  }

  private ensureTerrainBaked(game: RTSGame): void {
    if (this.builtMapId === game.map.id) return;
    this.builtMapId = game.map.id;
    this.fogImage = undefined;

    const w = game.worldWidth;
    const h = game.worldHeight;
    this.terrainCanvas.width = w;
    this.terrainCanvas.height = h;
    const ctx = this.terrainCanvas.getContext('2d')!;

    this.fogCanvas.width = game.grid.width;
    this.fogCanvas.height = game.grid.height;

    for (let ty = 0; ty < game.grid.height; ty++) {
      for (let tx = 0; tx < game.grid.width; tx++) {
        const tile = game.grid.getTerrain(tx, ty);
        const px = tx * TILE_SIZE;
        const py = ty * TILE_SIZE;
        const hash = ((tx * 73856093) ^ (ty * 19349663)) & 255;

        if (tile === 'grass' || tile === 'forest') {
          const g = 98 + (hash % 18);
          ctx.fillStyle = `rgb(${52 + (hash % 10)}, ${g}, ${42 + (hash % 9)})`;
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
          // Subtle grass tufts
          if (hash % 5 === 0) {
            ctx.fillStyle = 'rgba(134, 239, 172, 0.14)';
            ctx.fillRect(px + (hash % 22), py + ((hash * 3) % 22), 4, 3);
          }
        } else if (tile === 'dirt') {
          ctx.fillStyle = `rgb(${124 + (hash % 14)}, ${98 + (hash % 10)}, ${64 + (hash % 8)})`;
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
          if (hash % 6 === 0) {
            ctx.fillStyle = 'rgba(0,0,0,0.08)';
            ctx.fillRect(px + 8, py + 10, 5, 4);
          }
        } else if (tile === 'stone') {
          ctx.fillStyle = `rgb(${112 + (hash % 14)}, ${118 + (hash % 12)}, ${126 + (hash % 12)})`;
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
          ctx.strokeRect(px + 0.5, py + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
        } else if (tile === 'water') {
          ctx.fillStyle = `rgb(${24 + (hash % 10)}, ${86 + (hash % 14)}, ${132 + (hash % 16)})`;
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
        } else if (tile === 'bridge') {
          ctx.fillStyle = '#92724d';
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
          ctx.strokeStyle = 'rgba(41, 28, 16, 0.45)';
          ctx.beginPath();
          ctx.moveTo(px, py + 8);
          ctx.lineTo(px + TILE_SIZE, py + 8);
          ctx.moveTo(px, py + 16);
          ctx.lineTo(px + TILE_SIZE, py + 16);
          ctx.moveTo(px, py + 24);
          ctx.lineTo(px + TILE_SIZE, py + 24);
          ctx.stroke();
        }
      }
    }
  }

  renderWorld(
    ctx: CanvasRenderingContext2D,
    game: RTSGame,
    cam: CameraState,
    overlays: RenderOverlays
  ): void {
    this.ensureTerrainBaked(game);

    ctx.save();
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, cam.viewW, cam.viewH);

    // Apply camera transform
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    const viewLeft = cam.x - 96;
    const viewTop = cam.y - 96;
    const viewRight = cam.x + cam.viewW / cam.zoom + 96;
    const viewBottom = cam.y + cam.viewH / cam.zoom + 96;

    // 1. Draw cached terrain
    ctx.drawImage(this.terrainCanvas, 0, 0);

    // Subtle water shimmer on visible water tiles
    const minTx = Math.max(0, Math.floor(viewLeft / TILE_SIZE));
    const maxTx = Math.min(game.grid.width - 1, Math.ceil(viewRight / TILE_SIZE));
    const minTy = Math.max(0, Math.floor(viewTop / TILE_SIZE));
    const maxTy = Math.min(game.grid.height - 1, Math.ceil(viewBottom / TILE_SIZE));
    ctx.fillStyle = 'rgba(186, 230, 253, 0.14)';
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (game.grid.getTerrain(tx, ty) === 'water') {
          const wave = Math.sin(game.elapsedTime * 2.6 + tx * 0.9 + ty * 0.7) * 6;
          ctx.fillRect(tx * TILE_SIZE + 8 + wave, ty * TILE_SIZE + 14, 14, 2);
        }
      }
    }

    // 2. Area effects on ground (Earthquake, Blizzard, Healing Ward)
    for (const ae of game.areaEffects) {
      if (!game.fog.isWorldExplored(ae.x, ae.y)) continue;
      if (ae.kind === 'blizzard') {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
        ctx.beginPath();
        ctx.arc(ae.x, ae.y, ae.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else if (ae.kind === 'earthquake') {
        ctx.fillStyle = 'rgba(180, 83, 9, 0.22)';
        ctx.beginPath();
        ctx.arc(ae.x, ae.y, ae.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.6)';
        ctx.setLineDash([8, 5]);
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (ae.kind === 'healing_ward') {
        ctx.fillStyle = 'rgba(74, 222, 128, 0.14)';
        ctx.beginPath();
        ctx.arc(ae.x, ae.y, ae.radius, 0, Math.PI * 2);
        ctx.fill();
        // Totem pole
        ctx.fillStyle = '#4ade80';
        ctx.fillRect(ae.x - 3, ae.y - 18, 6, 20);
        ctx.beginPath();
        ctx.arc(ae.x, ae.y - 20, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. Ground Loot Items
    for (const gi of game.groundItems) {
      if (!game.fog.isWorldExplored(gi.x, gi.y)) continue;
      const itemDef = ITEMS[gi.defId];
      const bob = Math.sin(game.elapsedTime * 4 + gi.x) * 3;
      ctx.fillStyle = 'rgba(192, 132, 252, 0.25)';
      ctx.beginPath();
      ctx.arc(gi.x, gi.y, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#78350f';
      ctx.fillRect(gi.x - 8, gi.y - 6 + bob, 16, 12);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(gi.x - 8, gi.y - 6 + bob, 16, 12);
      if (itemDef) {
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fde68a';
        ctx.fillText(itemDef.name, gi.x, gi.y - 12 + bob);
      }
    }

    // 4. Collect Y-sorted renderables (Trees, Buildings, Ground Units)
    type RenderItem = { y: number; draw: () => void };
    const drawables: RenderItem[] = [];

    for (const tree of game.trees) {
      if (!tree.alive) continue;
      if (tree.x < viewLeft || tree.x > viewRight || tree.y < viewTop || tree.y > viewBottom) continue;
      if (!game.fog.isWorldExplored(tree.x, tree.y)) continue;
      drawables.push({
        y: tree.y,
        draw: () => drawTree(ctx, tree, game.elapsedTime),
      });
    }

    for (const b of game.buildings) {
      if (!b.alive) continue;
      if (b.x < viewLeft - 64 || b.x > viewRight + 64 || b.y < viewTop - 64 || b.y > viewBottom + 64) continue;
      if (b.team !== 0 && !game.fog.isWorldExplored(b.x, b.y)) continue;
      const isSel = game.selectedBuildingId === b.id;
      drawables.push({
        y: b.y + b.tileH * TILE_SIZE * 0.2,
        draw: () => drawBuilding(ctx, b, game.elapsedTime, isSel),
      });
    }

    const flyingUnits = [];
    for (const u of game.units) {
      if (!u.alive) continue;
      if (u.x < viewLeft || u.x > viewRight || u.y < viewTop || u.y > viewBottom) continue;
      if (!game.fog.isUnitVisible(u)) continue;
      const def = getUnitDef(u.defId);
      if (def.isFlying) {
        flyingUnits.push(u);
      } else {
        const isSel = game.selectedUnitIds.has(u.id);
        drawables.push({
          y: u.y,
          draw: () => drawUnit(ctx, u, game.elapsedTime, isSel),
        });
      }
    }

    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) d.draw();

    // 5. Flying units drawn above buildings & trees
    for (const u of flyingUnits) {
      drawUnit(ctx, u, game.elapsedTime, game.selectedUnitIds.has(u.id));
    }

    // 6. Rally Point indicator for selected player building
    if (game.selectedBuildingId) {
      const sb = game.buildings.find((b) => b.id === game.selectedBuildingId && b.alive && b.team === 0);
      if (sb && game.getBuildingDef(sb.defId).trains?.length) {
        ctx.save();
        ctx.strokeStyle = 'rgba(96, 165, 250, 0.75)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(sb.x, sb.y);
        ctx.lineTo(sb.rallyX, sb.rallyY);
        ctx.stroke();
        ctx.setLineDash([]);
        // Flag at rally point
        ctx.strokeStyle = '#93c5fd';
        ctx.beginPath();
        ctx.moveTo(sb.rallyX, sb.rallyY);
        ctx.lineTo(sb.rallyX, sb.rallyY - 22);
        ctx.stroke();
        ctx.fillStyle = '#3b82f6';
        ctx.beginPath();
        ctx.moveTo(sb.rallyX, sb.rallyY - 22);
        ctx.lineTo(sb.rallyX + 14, sb.rallyY - 17);
        ctx.lineTo(sb.rallyX, sb.rallyY - 12);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // 7. Projectiles
    for (const p of game.projectiles) {
      if (!p.alive) continue;
      if (!game.fog.isWorldVisible(p.x, p.y) && p.team !== 0) continue;
      const arc = Math.sin(Math.min(1, p.progress) * Math.PI) * p.arcHeight;
      const py = p.y - arc;
      ctx.save();
      if (p.type === 'boulder') {
        ctx.fillStyle = '#78716c';
        ctx.beginPath();
        ctx.arc(p.x, py, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.arc(p.x - 2, py - 2, 3, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'fireball' || p.type === 'frostbolt' || p.type === 'lightning' || p.type === 'holy' || p.type === 'venom') {
        const col =
          p.type === 'fireball'
            ? '#f97316'
            : p.type === 'frostbolt'
              ? '#38bdf8'
              : p.type === 'lightning'
                ? '#60a5fa'
                : p.type === 'holy'
                  ? '#fef08a'
                  : '#4ade80';
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(p.x, py, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const ang = Math.atan2(p.targetY - p.startY, p.targetX - p.startX);
        ctx.strokeStyle = p.type === 'bullet' ? '#fef08a' : '#e2e8f0';
        ctx.lineWidth = p.type === 'bullet' ? 2.5 : 2;
        ctx.beginPath();
        ctx.moveTo(p.x - Math.cos(ang) * 8, py - Math.sin(ang) * 8);
        ctx.lineTo(p.x + Math.cos(ang) * 6, py + Math.sin(ang) * 6);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 8. VFX Particles
    for (const v of game.vfx) {
      const t = v.age / v.maxAge;
      const alpha = Math.max(0, 1 - t);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (v.kind === 'move_ping' || v.kind === 'attack_ping' || v.kind === 'ring' || v.kind === 'levelup') {
        ctx.strokeStyle = v.color;
        ctx.lineWidth = v.kind === 'levelup' ? 3 : 2;
        const rad = v.kind === 'move_ping' || v.kind === 'attack_ping' ? v.size * (1 - t * 0.7) : v.size * (0.3 + t * 0.7);
        ctx.beginPath();
        ctx.arc(v.x, v.y, Math.max(2, rad), 0, Math.PI * 2);
        ctx.stroke();
      } else if (v.kind === 'bolt' && v.x2 !== undefined && v.y2 !== undefined) {
        ctx.strokeStyle = v.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(v.x, v.y);
        const mx = (v.x + v.x2) / 2 + (Math.random() - 0.5) * 22;
        const my = (v.y + v.y2) / 2 + (Math.random() - 0.5) * 22;
        ctx.lineTo(mx, my);
        ctx.lineTo(v.x2, v.y2);
        ctx.stroke();
      } else if (v.kind === 'slash') {
        ctx.strokeStyle = v.color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(v.x, v.y, v.size * (0.6 + t * 0.5), -0.8, 1.1);
        ctx.stroke();
      } else if (v.kind === 'explosion' || v.kind === 'smoke' || v.kind === 'ice' || v.kind === 'heal' || v.kind === 'spark') {
        ctx.fillStyle = v.color;
        ctx.beginPath();
        ctx.arc(v.x, v.y - t * 14, Math.max(2, v.size * (0.35 + t * 0.65) * 0.45), 0, Math.PI * 2);
        ctx.fill();
      }
      if (v.text) {
        ctx.font = `bold ${Math.max(11, v.size)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.lineWidth = 3;
        ctx.strokeText(v.text, v.x, v.y - t * 26);
        ctx.fillStyle = v.color;
        ctx.fillText(v.text, v.x, v.y - t * 26);
      }
      ctx.restore();
    }

    // 9. Soft Fog of War Overlay (rendered with bilinear smoothing!)
    this.renderFogOverlay(ctx, game);

    // 10. Build Placement Ghost
    if (overlays.buildGhost) {
      const def = BUILDINGS[overlays.buildGhost.defId];
      if (def) {
        const gx = overlays.buildGhost.tileX * TILE_SIZE;
        const gy = overlays.buildGhost.tileY * TILE_SIZE;
        const gw = def.tileW * TILE_SIZE;
        const gh = def.tileH * TILE_SIZE;
        ctx.fillStyle = overlays.buildGhost.valid ? 'rgba(74, 222, 128, 0.35)' : 'rgba(239, 68, 68, 0.42)';
        ctx.fillRect(gx, gy, gw, gh);
        ctx.strokeStyle = overlays.buildGhost.valid ? '#4ade80' : '#ef4444';
        ctx.lineWidth = 2;
        ctx.strokeRect(gx, gy, gw, gh);
      }
    }

    // 11. Spell AoE Targeting Indicator
    if (overlays.spellTarget) {
      const st = overlays.spellTarget;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(st.worldX, st.worldY, Math.max(24, st.radius), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();

    // 12. Screen-space Drag Selection Box
    if (overlays.dragBox) {
      const bx = Math.min(overlays.dragBox.x1, overlays.dragBox.x2);
      const by = Math.min(overlays.dragBox.y1, overlays.dragBox.y2);
      const bw = Math.abs(overlays.dragBox.x2 - overlays.dragBox.x1);
      const bh = Math.abs(overlays.dragBox.y2 - overlays.dragBox.y1);
      ctx.fillStyle = 'rgba(74, 222, 128, 0.15)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx, by, bw, bh);
    }
  }

  private renderFogOverlay(ctx: CanvasRenderingContext2D, game: RTSGame): void {
    const fog = game.fog;
    if (!this.fogImage || this.lastFog !== fog || this.fogRevision !== fog.revision) {
      this.lastFog = fog;
      this.fogRevision = fog.revision;
      const img = this.fogImage ??= this.fogCtx.createImageData(fog.width, fog.height);
      for (let i = 0; i < fog.grid.length; i++) {
        const s = fog.grid[i];
        const p = i * 4;
        img.data[p] = 6;
        img.data[p + 1] = 10;
        img.data[p + 2] = 18;
        img.data[p + 3] = s === 2 ? 0 : s === 1 ? 132 : 244;
      }
      this.fogCtx.putImageData(img, 0, 0);
    }

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.fogCanvas, 0, 0, game.worldWidth, game.worldHeight);
    ctx.restore();
  }

  renderMinimap(ctx: CanvasRenderingContext2D, game: RTSGame, cam: CameraState, size: number): void {
    const scaleX = size / game.worldWidth;
    const scaleY = size / game.worldHeight;

    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, size, size);

    // Draw scaled terrain
    this.ensureTerrainBaked(game);
    ctx.drawImage(this.terrainCanvas, 0, 0, size, size);

    // Fog overlay on minimap
    ctx.drawImage(this.fogCanvas, 0, 0, size, size);

    // Creep Camp WC3 Difficulty Dots (Green / Orange / Red!) — always shown as tactical markers
    for (const camp of game.map.creepCamps) {
      const alive = game.units.some((u) => u.alive && u.team === 2 && u.campId === camp.id);
      if (!alive) continue;
      const mx = (camp.tileX + 0.5) * TILE_SIZE * scaleX;
      const my = (camp.tileY + 0.5) * TILE_SIZE * scaleY;
      ctx.fillStyle = camp.tier === 'hard' ? '#ef4444' : camp.tier === 'medium' ? '#f97316' : '#4ade80';
      ctx.beginPath();
      ctx.arc(mx, my, camp.tier === 'hard' ? 4 : 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Buildings (Gold Mines yellow, Fountains cyan, Shops purple, Teams blue/red)
    for (const b of game.buildings) {
      if (!b.alive) continue;
      if (b.team === 1 && !game.fog.isWorldExplored(b.x, b.y)) continue;
      const mx = b.x * scaleX;
      const my = b.y * scaleY;
      if (b.defId === 'gold_mine') {
        ctx.fillStyle = '#facc15';
        ctx.fillRect(mx - 3, my - 3, 6, 6);
      } else if (b.defId === 'healing_fountain') {
        ctx.fillStyle = '#22d3ee';
        ctx.fillRect(mx - 3, my - 3, 6, 6);
      } else if (b.defId === 'goblin_shop') {
        ctx.fillStyle = '#c084fc';
        ctx.fillRect(mx - 3, my - 3, 6, 6);
      } else {
        ctx.fillStyle = b.team === 0 ? '#60a5fa' : '#f87171';
        ctx.fillRect(mx - 3.5, my - 3.5, 7, 7);
      }
    }

    // Units
    for (const u of game.units) {
      if (!u.alive || u.team === 2) continue;
      if (!game.fog.isUnitVisible(u)) continue;
      const mx = u.x * scaleX;
      const my = u.y * scaleY;
      ctx.fillStyle = u.isHero ? '#fef08a' : u.team === 0 ? '#93c5fd' : '#ef4444';
      const dot = u.isHero ? 3.5 : 2;
      ctx.fillRect(mx - dot / 2, my - dot / 2, dot, dot);
    }

    // Camera viewport rectangle
    const vx = cam.x * scaleX;
    const vy = cam.y * scaleY;
    const vw = (cam.viewW / cam.zoom) * scaleX;
    const vh = (cam.viewH / cam.zoom) * scaleY;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(vx, vy, vw, vh);
  }
}
