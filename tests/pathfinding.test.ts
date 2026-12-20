import { expect, it } from 'vitest';
import { PathGrid } from '../src/engine/pathfinding';

it('routes around blocked corners on direct and smoothed paths', () => {
  const grid = new PathGrid(8, 8);
  grid.setBlocked(2, 1, true);
  const path = grid.findPath(48, 48, 144, 144);
  expect(path.length).toBeGreaterThan(1);
  expect(path.at(-1)).toEqual({ x: 144, y: 144 });
  expect(grid.findPath(144, 144, 48, 48).length).toBeGreaterThan(1);
  expect(grid.findPath(48, 48, 144, 144, true)).toHaveLength(1);
});

it('isolates searches across changed terrain, partial paths and stamp rollover', () => {
  const grid = new PathGrid(12, 12);
  for (let y = 0; y < 12; y++) grid.setBlocked(5, y, true);
  for (const gap of [1, 9, 3, 11]) {
    grid.setBlocked(5, gap, false);
    grid.findPath(48, 176, 336, 176, false, 2);
    if (gap === 3) grid['searchId'] = 0x7fffffff;
    const path = grid.findPath(48, 176, 336, 176);
    expect(path.at(-1)).toEqual({ x: 336, y: 176 });
    expect(path.some(p => p.y === gap * 32 + 16)).toBe(true);
    grid.setBlocked(5, gap, true);
  }
});

it('does not send a trapped unit directly through a sealed corner', () => {
  const grid = new PathGrid(5, 5);
  grid.setBlocked(1, 0, true);
  grid.setBlocked(0, 1, true);
  expect(grid.findPath(16, 16, 112, 112)).toEqual([]);
  grid.setBlocked(0, 1, false);
  expect(grid.findPath(16, 16, 112, 112).at(-1)).toEqual({ x: 112, y: 112 });
});
