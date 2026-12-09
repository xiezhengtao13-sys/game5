import type { TileType, Vec2 } from '../types';
import { TILE_SIZE } from './fog';

export class PathGrid {
  readonly width: number;
  readonly height: number;
  readonly terrain: TileType[];
  readonly blocked: Uint8Array; // 1 = static obstacle (water, tree, building)

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.terrain = new Array<TileType>(width * height).fill('grass');
    this.blocked = new Uint8Array(width * height);
  }

  inBounds(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < this.width && ty < this.height;
  }

  getTerrain(tx: number, ty: number): TileType {
    if (!this.inBounds(tx, ty)) return 'water';
    return this.terrain[ty * this.width + tx];
  }

  setTerrain(tx: number, ty: number, tile: TileType): void {
    if (!this.inBounds(tx, ty)) return;
    this.terrain[ty * this.width + tx] = tile;
    this.blocked[ty * this.width + tx] = tile === 'water' || tile === 'forest' ? 1 : 0;
  }

  setBlocked(tx: number, ty: number, isBlocked: boolean): void {
    if (!this.inBounds(tx, ty)) return;
    this.blocked[ty * this.width + tx] = isBlocked ? 1 : 0;
  }

  isWalkable(tx: number, ty: number, flying = false): boolean {
    if (!this.inBounds(tx, ty)) return false;
    if (flying) return true;
    return this.blocked[ty * this.width + tx] === 0;
  }

  isRectBuildable(tileX: number, tileY: number, tileW: number, tileH: number): boolean {
    for (let dy = 0; dy < tileH; dy++) {
      for (let dx = 0; dx < tileW; dx++) {
        const tx = tileX + dx;
        const ty = tileY + dy;
        if (!this.inBounds(tx, ty)) return false;
        const t = this.terrain[ty * this.width + tx];
        if (t === 'water' || t === 'bridge' || t === 'forest') return false;
        if (this.blocked[ty * this.width + tx] !== 0) return false;
      }
    }
    return true;
  }

  markBuildingFootprint(tileX: number, tileY: number, tileW: number, tileH: number, blocked: boolean): void {
    for (let dy = 0; dy < tileH; dy++) {
      for (let dx = 0; dx < tileW; dx++) {
        const tx = tileX + dx;
        const ty = tileY + dy;
        if (!this.inBounds(tx, ty)) continue;
        if (blocked) {
          this.blocked[ty * this.width + tx] = 1;
        } else {
          const t = this.terrain[ty * this.width + tx];
          this.blocked[ty * this.width + tx] = t === 'water' || t === 'forest' ? 1 : 0;
        }
      }
    }
  }

  /**
   * Nearest walkable tile to (tx, ty). When the exact point (exactX, exactY) in world pixels is
   * given, candidates are ranked by true distance to it, and exact ties go to the tile nearest
   * (towardX, towardY): the other end of the path. Ranking never depends on scan order, so a
   * mirrored map yields mirrored choices and a worker heads for the face of a building it can
   * actually reach first.
   */
  findNearestWalkableTile(
    tx: number,
    ty: number,
    maxRadius = 10,
    flying = false,
    exactX?: number,
    exactY?: number,
    towardX?: number,
    towardY?: number
  ): { tx: number; ty: number } {
    const startX = Math.max(0, Math.min(this.width - 1, tx));
    const startY = Math.max(0, Math.min(this.height - 1, ty));
    if (this.isWalkable(startX, startY, flying)) return { tx: startX, ty: startY };

    const ex = exactX ?? (startX + 0.5) * TILE_SIZE;
    const ey = exactY ?? (startY + 0.5) * TILE_SIZE;
    let best: { tx: number; ty: number } | null = null;
    let bestScore = Infinity;
    let lastRing = maxRadius;
    for (let r = 1; r <= Math.min(maxRadius, lastRing); r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const nx = startX + dx;
          const ny = startY + dy;
          if (!this.isWalkable(nx, ny, flying)) continue;
          const cx = (nx + 0.5) * TILE_SIZE;
          const cy = (ny + 0.5) * TILE_SIZE;
          let score = Math.hypot(cx - ex, cy - ey);
          if (towardX !== undefined && towardY !== undefined) score += Math.hypot(cx - towardX, cy - towardY) * 1e-4;
          if (score < bestScore) {
            bestScore = score;
            best = { tx: nx, ty: ny };
          }
        }
      }
      // The next ring can still hold a tile closer to the exact point; look one ring further.
      if (best && lastRing === maxRadius) lastRing = r + 1;
    }
    return best ?? { tx: startX, ty: startY };
  }

  /**
   * Fast A* pathfinding over tile grid with octile heuristic & smooth waypoint simplification.
   */
  findPath(startX: number, startY: number, goalX: number, goalY: number, flying = false, maxExpansions = 6000): Vec2[] {
    if (flying) {
      return [{ x: goalX, y: goalY }];
    }

    const sTile = this.findNearestWalkableTile(
      Math.floor(startX / TILE_SIZE), Math.floor(startY / TILE_SIZE), 4, false, startX, startY, goalX, goalY
    );
    const gTile = this.findNearestWalkableTile(
      Math.floor(goalX / TILE_SIZE), Math.floor(goalY / TILE_SIZE), 7, false, goalX, goalY, startX, startY
    );

    if (sTile.tx === gTile.tx && sTile.ty === gTile.ty) {
      return [{ x: goalX, y: goalY }];
    }

    // Fast line-of-sight check before full A*
    if (this.hasLineOfSight(sTile.tx, sTile.ty, gTile.tx, gTile.ty)) {
      return [{ x: gTile.tx * TILE_SIZE + TILE_SIZE / 2, y: gTile.ty * TILE_SIZE + TILE_SIZE / 2 }];
    }

    const size = this.width * this.height;
    const gScore = new Float32Array(size);
    gScore.fill(1e9);
    const parent = new Int32Array(size);
    parent.fill(-1);
    const closed = new Uint8Array(size);

    const startIdx = sTile.ty * this.width + sTile.tx;
    const goalIdx = gTile.ty * this.width + gTile.tx;

    // Simple binary heap storing [idx, fScore]
    const heapIdx: number[] = [];
    const heapF: number[] = [];

    const push = (idx: number, f: number) => {
      heapIdx.push(idx);
      heapF.push(f);
      let i = heapIdx.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapF[p] <= heapF[i]) break;
        [heapIdx[p], heapIdx[i]] = [heapIdx[i], heapIdx[p]];
        [heapF[p], heapF[i]] = [heapF[i], heapF[p]];
        i = p;
      }
    };

    const pop = (): number => {
      const top = heapIdx[0];
      const lastI = heapIdx.pop()!;
      const lastF = heapF.pop()!;
      if (heapIdx.length > 0) {
        heapIdx[0] = lastI;
        heapF[0] = lastF;
        let i = 0;
        const len = heapIdx.length;
        while (true) {
          let smallest = i;
          const l = (i << 1) + 1;
          const r = l + 1;
          if (l < len && heapF[l] < heapF[smallest]) smallest = l;
          if (r < len && heapF[r] < heapF[smallest]) smallest = r;
          if (smallest === i) break;
          [heapIdx[i], heapIdx[smallest]] = [heapIdx[smallest], heapIdx[i]];
          [heapF[i], heapF[smallest]] = [heapF[smallest], heapF[i]];
          i = smallest;
        }
      }
      return top;
    };

    // Octile distance plus a tiny pull toward the straight start-goal line. The cross product is
    // unchanged when the map is mirrored, so equal-cost routes resolve the same way on both sides
    // instead of by neighbour scan order (and paths hug the direct line, which smooths better).
    const lineX = sTile.tx - gTile.tx;
    const lineY = sTile.ty - gTile.ty;
    const heuristic = (tx: number, ty: number) => {
      const dx = Math.abs(tx - gTile.tx);
      const dy = Math.abs(ty - gTile.ty);
      const cross = Math.abs((tx - gTile.tx) * lineY - lineX * (ty - gTile.ty));
      return Math.max(dx, dy) + 0.414 * Math.min(dx, dy) + cross * 0.0005;
    };

    gScore[startIdx] = 0;
    push(startIdx, heuristic(sTile.tx, sTile.ty));

    let bestIdx = startIdx;
    let bestH = heuristic(sTile.tx, sTile.ty);
    let expanded = 0;

    const dirs = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, 1.414],
      [-1, 1, 1.414],
      [1, -1, 1.414],
      [-1, -1, 1.414],
    ];

    while (heapIdx.length > 0 && expanded < maxExpansions) {
      const curr = pop();
      if (closed[curr]) continue;
      closed[curr] = 1;
      expanded++;

      if (curr === goalIdx) {
        bestIdx = curr;
        break;
      }

      const cx = curr % this.width;
      const cy = (curr / this.width) | 0;
      const h = heuristic(cx, cy);
      if (h < bestH) {
        bestH = h;
        bestIdx = curr;
      }

      const currG = gScore[curr];
      for (let d = 0; d < 8; d++) {
        const dx = dirs[d][0];
        const dy = dirs[d][1];
        const cost = dirs[d][2];
        const nx = cx + dx;
        const ny = cy + dy;
        if (!this.isWalkable(nx, ny, false)) continue;
        // Prevent corner cutting on diagonals
        if (dx !== 0 && dy !== 0) {
          if (!this.isWalkable(cx + dx, cy, false) || !this.isWalkable(cx, cy + dy, false)) continue;
        }
        const nIdx = ny * this.width + nx;
        if (closed[nIdx]) continue;
        const ng = currG + cost;
        if (ng < gScore[nIdx]) {
          gScore[nIdx] = ng;
          parent[nIdx] = curr;
          push(nIdx, ng + heuristic(nx, ny));
        }
      }
    }

    // Reconstruct tile path
    const tiles: { tx: number; ty: number }[] = [];
    let trace = bestIdx;
    while (trace !== -1 && trace !== startIdx) {
      tiles.push({ tx: trace % this.width, ty: (trace / this.width) | 0 });
      trace = parent[trace];
    }
    tiles.reverse();

    if (tiles.length === 0) {
      return [{ x: gTile.tx * TILE_SIZE + TILE_SIZE / 2, y: gTile.ty * TILE_SIZE + TILE_SIZE / 2 }];
    }

    // Smooth path via simple raycast skipping
    const smoothed: Vec2[] = [];
    let anchor = sTile;
    let i = 0;
    while (i < tiles.length) {
      let farthest = i;
      for (let j = Math.min(tiles.length - 1, i + 10); j > i; j--) {
        if (this.hasLineOfSight(anchor.tx, anchor.ty, tiles[j].tx, tiles[j].ty)) {
          farthest = j;
          break;
        }
      }
      const chosen = tiles[farthest];
      smoothed.push({
        x: chosen.tx * TILE_SIZE + TILE_SIZE / 2,
        y: chosen.ty * TILE_SIZE + TILE_SIZE / 2,
      });
      anchor = chosen;
      i = farthest + 1;
    }

    // Snap final waypoint to exact target if walkable
    if (bestIdx === goalIdx && this.isWalkable(Math.floor(goalX / TILE_SIZE), Math.floor(goalY / TILE_SIZE), false)) {
      smoothed[smoothed.length - 1] = { x: goalX, y: goalY };
    }

    return smoothed;
  }

  /** True when a straight walk between two world points crosses only walkable tiles. */
  hasWalkableLine(wx0: number, wy0: number, wx1: number, wy1: number): boolean {
    return this.hasLineOfSight(
      Math.floor(wx0 / TILE_SIZE),
      Math.floor(wy0 / TILE_SIZE),
      Math.floor(wx1 / TILE_SIZE),
      Math.floor(wy1 / TILE_SIZE)
    );
  }

  private hasLineOfSight(x0: number, y0: number, x1: number, y1: number): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const steps = Math.max(Math.abs(dx), Math.abs(dy)) * 2;
    if (steps === 0) return true;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const fx = x0 + dx * t;
      const fy = y0 + dy * t;
      // A sample exactly between two tiles must clear both, so the answer does not depend on
      // which way the line runs (Math.round always rounds .5 up).
      const xs = fx % 1 === 0.5 ? [fx - 0.5, fx + 0.5] : [Math.round(fx)];
      const ys = fy % 1 === 0.5 ? [fy - 0.5, fy + 0.5] : [Math.round(fy)];
      for (const tx of xs) for (const ty of ys) if (!this.isWalkable(tx, ty, false)) return false;
    }
    return true;
  }
}
