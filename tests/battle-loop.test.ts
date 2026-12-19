import { expect, it, vi } from 'vitest';
import { SKIRMISH_MAPS } from '../src/data/maps';
import { RTSGame } from '../src/engine/game';
import { FogOfWar } from '../src/engine/fog';
import { getUnitDef } from '../src/engine/combat';
import { RTSRenderer3D } from '../src/render/renderer3d';

function arena() {
  const game = new RTSGame({
    map: SKIRMISH_MAPS[0], mode: 'skirmish', playerFaction: 'human',
    enemyFaction: 'orc', difficulty: 'easy',
  });
  for (const u of game.units) u.alive = false;
  return game;
}

it('separates a pair once across a cell boundary and ignores ground and dead units', () => {
  const game = arena();
  const a = game.spawnUnit('gryphon', 0, 'human', 511, 512);
  const b = game.spawnUnit('gryphon', 0, 'human', 513, 512);
  const ground = game.spawnUnit('footman', 0, 'human', 511, 512);
  game.spawnUnit('gryphon', 0, 'human', 511, 512).alive = false;
  const gap = 2 * getUnitDef('gryphon').radius + 1;
  game['resolveUnitSeparation'](0.05);
  expect(b.x - a.x).toBeCloseTo(2 + (gap - 2) / 2);
  expect(ground.x).toBe(511);
  b.x = a.x;
  game['resolveUnitSeparation'](0.05);
  expect(Math.abs(b.x - a.x)).toBeCloseTo(gap / 2);
});

it('keeps crowded spawns finite and inside the world over repeated ticks', () => {
  const game = arena();
  const flock = Array.from({ length: 160 }, () => game.spawnUnit('gryphon', 0, 'human', 16, 16));
  for (let i = 0; i < 60; i++) game['resolveUnitSeparation'](1 / 60);
  expect(flock.every(u => u.x >= 16 && u.x <= game.worldWidth - 16 && u.y >= 16 && u.y <= game.worldHeight - 16)).toBe(true);
  expect(new Set(flock.map(u => u.x)).size).toBeGreaterThan(1);
});

it('prioritizes a combatant even when the closest worker spawned first', () => {
  const game = arena();
  const worker = game.spawnUnit('peasant', 1, 'human', 501, 500);
  const guard = game.spawnUnit('footman', 1, 'human', 550, 500);
  const find = () => game.findNearestEnemyUnit(0, 500, 500, 100, false);
  expect(find()).toBe(guard);
  game.fog.revealCircleWorld(550, 500, 64);
  expect(game.fog.isUnitVisible(guard)).toBe(true);
  guard.buffs.push({ id: 'hide', name: 'hide', duration: 2, maxDuration: 2, invisible: true });
  expect(find()).toBe(worker);
  expect(game.fog.isUnitVisible(guard)).toBe(false);
  worker.alive = false;
  expect(find()).toBeNull();
});

it('reuses fog pixels and skips uploads for unchanged sight', () => {
  const fog = new FogOfWar(2, 2);
  const ctx = {
    createImageData: vi.fn(() => ({ data: new Uint8ClampedArray(16) })),
    putImageData: vi.fn(),
  };
  const renderer = Object.assign(Object.create(RTSRenderer3D.prototype), { fogCtx: ctx, fogTex: {} });
  const sync = () => renderer.syncFogTexture({ fog });
  sync();
  sync();
  fog.resetToExplored();
  sync();
  expect(ctx.putImageData).toHaveBeenCalledTimes(1);
  fog.revealCircleWorld(16, 16, 10);
  sync();
  expect(renderer.fogImage.data[3]).toBe(0);
  fog.resetToExplored();
  sync();
  expect(renderer.fogImage.data[3]).toBe(115);
  expect(ctx.createImageData).toHaveBeenCalledTimes(1);
  expect(ctx.putImageData).toHaveBeenCalledTimes(3);
});
