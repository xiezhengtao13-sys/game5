import type { AreaEffect, BuildingEntity, TeamId, UnitEntity } from '../types';

export const TILE_SIZE = 32;

/**
 * 3-state Warcraft III Fog of War:
 * 0 = Unexplored (Black shroud)
 * 1 = Explored (Darkened fog - terrain & buildings visible, enemy units hidden)
 * 2 = Visible (Live sight - full visibility)
 */
export class FogOfWar {
  readonly width: number;
  readonly height: number;
  revision = 0;
  readonly grid: Uint8Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.grid = new Uint8Array(width * height);
  }

  resetToExplored(): void {
    this.revision++;
    for (let i = 0; i < this.grid.length; i++) {
      if (this.grid[i] === 2) {
        this.grid[i] = 1;
      }
    }
  }

  revealCircleWorld(wx: number, wy: number, radiusWorld: number): void {
    this.revision++;
    const cx = wx / TILE_SIZE;
    const cy = wy / TILE_SIZE;
    const rTiles = radiusWorld / TILE_SIZE;
    const rSq = rTiles * rTiles;
    const minX = Math.max(0, Math.floor(cx - rTiles));
    const maxX = Math.min(this.width - 1, Math.ceil(cx + rTiles));
    const minY = Math.max(0, Math.floor(cy - rTiles));
    const maxY = Math.min(this.height - 1, Math.ceil(cy + rTiles));

    for (let ty = minY; ty <= maxY; ty++) {
      const dy = ty + 0.5 - cy;
      const dy2 = dy * dy;
      const rowOffset = ty * this.width;
      for (let tx = minX; tx <= maxX; tx++) {
        const dx = tx + 0.5 - cx;
        if (dx * dx + dy2 <= rSq) {
          this.grid[rowOffset + tx] = 2;
        }
      }
    }
  }

  updateForTeam(
    team: TeamId,
    units: UnitEntity[],
    buildings: BuildingEntity[],
    areaEffects: AreaEffect[],
    getUnitSight: (u: UnitEntity) => number,
    getBuildingSight: (b: BuildingEntity) => number
  ): void {
    this.resetToExplored();

    for (const u of units) {
      if (!u.alive || u.team !== team) continue;
      this.revealCircleWorld(u.x, u.y, getUnitSight(u));
    }

    for (const b of buildings) {
      if (!b.alive || b.team !== team) continue;
      const sight = b.completed ? getBuildingSight(b) : Math.min(200, getBuildingSight(b));
      this.revealCircleWorld(b.x, b.y, sight);
    }

    for (const ae of areaEffects) {
      if (ae.kind === 'farsight' && ae.team === team && ae.duration > 0) {
        this.revealCircleWorld(ae.x, ae.y, ae.radius);
      }
    }
  }

  getTileState(tx: number, ty: number): number {
    if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) return 0;
    return this.grid[ty * this.width + tx];
  }

  isUnitVisible(u: UnitEntity): boolean {
    return u.alive && (u.team === 0 || (this.isWorldVisible(u.x, u.y) && !u.buffs.some(b => b.invisible)));
  }

  isWorldVisible(wx: number, wy: number): boolean {
    const tx = Math.floor(wx / TILE_SIZE);
    const ty = Math.floor(wy / TILE_SIZE);
    return this.getTileState(tx, ty) === 2;
  }

  isWorldExplored(wx: number, wy: number): boolean {
    const tx = Math.floor(wx / TILE_SIZE);
    const ty = Math.floor(wy / TILE_SIZE);
    return this.getTileState(tx, ty) >= 1;
  }
}
