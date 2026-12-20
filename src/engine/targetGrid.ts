import type { UnitEntity } from '../types';

const SIZE = 128;

// Units are appended in spawn order. Store their indices to preserve tie breaks.
export class TargetGrid {
  private readonly cols: number;
  private readonly rows: number;
  private readonly cells: number[][];
  private readonly positions: number[] = [];
  private readonly results: number[] = [];

  constructor(width: number, height: number) {
    this.cols = Math.ceil(width / SIZE);
    this.rows = Math.ceil(height / SIZE);
    this.cells = Array.from({ length: this.cols * this.rows }, () => []);
  }

  private col(x: number) { return Math.max(0, Math.min(this.cols - 1, Math.floor(x / SIZE))); }
  private row(y: number) { return Math.max(0, Math.min(this.rows - 1, Math.floor(y / SIZE))); }

  rebuild(units: UnitEntity[]): void {
    for (const bucket of this.cells) bucket.length = 0;
    this.positions.length = 0;
    for (let i = 0; i < units.length; i++) {
      if (units[i].alive) this.track(i, units[i]);
    }
  }

  track(index: number, u: UnitEntity): void {
    const next = this.row(u.y) * this.cols + this.col(u.x);
    const old = this.positions[index];
    if (old === next) return;
    if (old !== undefined) {
      const cell = this.cells[old];
      const pos = cell.indexOf(index);
      const last = cell.pop()!;
      if (pos < cell.length) cell[pos] = last;
    }
    this.positions[index] = next;
    this.cells[next].push(index);
  }

  // Scratch results are consumed synchronously by a single targeting query.
  nearby(x: number, y: number, radius: number): number[] {
    const out = this.results;
    out.length = 0;
    const left = this.col(x - radius), right = this.col(x + radius);
    const bottom = this.row(y + radius);
    for (let row = this.row(y - radius); row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const bucket = this.cells[row * this.cols + col];
        for (let i = 0; i < bucket.length; i++) out.push(bucket[i]);
      }
    }
    return out;
  }
}
