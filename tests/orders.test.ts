import { describe, expect, it } from 'vitest';
import { SKIRMISH_MAPS } from '../src/data/maps';
import { RTSGame } from '../src/engine/game';
import { getUnitDef } from '../src/engine/combat';
import { TILE_SIZE } from '../src/engine/fog';

function setup() {
  const game = new RTSGame({
    map: SKIRMISH_MAPS[0],
    mode: 'skirmish',
    playerFaction: 'human',
    enemyFaction: 'orc',
    difficulty: 'normal',
  });
  const hall = game.buildings.find((b) => b.team === 0 && game.getBuildingDef(b.defId).isTownHall)!;
  const workers = game.units.filter((u) => u.team === 0 && getUnitDef(u.defId).isWorker);
  // An open patch of ground a few tiles from the hall, toward the map centre
  const cx = game.worldWidth / 2;
  const cy = game.worldHeight / 2;
  const dir = Math.atan2(cy - hall.y, cx - hall.x);
  let target = { x: hall.x, y: hall.y };
  for (let r = 260; r < 900; r += 16) {
    const x = hall.x + Math.cos(dir) * r;
    const y = hall.y + Math.sin(dir) * r;
    let open = true;
    for (let dy = -2; dy <= 2 && open; dy++) {
      for (let dx = -2; dx <= 2 && open; dx++) {
        open = game.grid.isWalkable(Math.floor(x / TILE_SIZE) + dx, Math.floor(y / TILE_SIZE) + dy, false);
      }
    }
    if (open) {
      target = { x, y };
      break;
    }
  }
  return { game, workers, target };
}

function run(game: RTSGame, seconds: number) {
  for (let i = 0; i < seconds * 20; i++) game.step(0.05);
}

describe('Unit orders', () => {
  it('a unit ordered into a dead-end pocket held by idle soldiers settles instead of pushing forever', () => {
    const { game } = setup();
    const g = game.grid;
    const W = (x: number, y: number) => g.isWalkable(x, y, false);
    // A walkable tile walled on three sides (open only to the east), with open ground east of it
    let pocket: { x: number; y: number } | null = null;
    for (let y = 3; y < game.map.height - 3 && !pocket; y++) {
      for (let x = 3; x < game.map.width - 6 && !pocket; x++) {
        if (W(x, y) && !W(x - 1, y) && !W(x, y - 1) && !W(x, y + 1) && W(x + 1, y) && W(x + 2, y) && W(x + 3, y) && W(x + 4, y)) {
          pocket = { x, y };
        }
      }
    }
    expect(pocket).not.toBeNull();
    const px = (pocket!.x + 0.5) * TILE_SIZE;
    const py = (pocket!.y + 0.5) * TILE_SIZE;
    for (let i = 0; i < 2; i++) game.spawnUnit('footman', 0, 'human', px - 4 + i * 8, py);
    const late = game.spawnUnit('footman', 0, 'human', px + 4 * TILE_SIZE, py);
    run(game, 1);
    game.issueMove([late.id], px, py);
    run(game, 10);
    expect(late.order.type).toBe('idle');
  });

  it('group move spreads units into a formation instead of stacking on one point', () => {
    const { game, workers, target } = setup();
    game.issueMove(workers.map((w) => w.id), target.x, target.y);
    run(game, 30);
    for (const w of workers) {
      expect(Math.hypot(w.x - target.x, w.y - target.y)).toBeLessThan(110);
      expect(w.order.type).toBe('idle');
    }
    for (let i = 0; i < workers.length; i++) {
      for (let j = i + 1; j < workers.length; j++) {
        expect(Math.hypot(workers[i].x - workers[j].x, workers[i].y - workers[j].y)).toBeGreaterThan(12);
      }
    }
  });

  it('shift-queued waypoints are walked in order', () => {
    const { game, workers, target } = setup();
    const w = workers[0];
    const startX = w.x;
    const startY = w.y;
    game.issueMove([w.id], target.x, target.y);
    game.issueMove([w.id], startX, startY, false, true);
    expect(w.orderQueue?.length).toBe(1);

    let reachedFirst = false;
    for (let i = 0; i < 60 * 20; i++) {
      game.step(0.05);
      if (Math.hypot(w.x - target.x, w.y - target.y) < 40) reachedFirst = true;
      if (reachedFirst && w.order.type === 'idle') break;
    }
    expect(reachedFirst).toBe(true);
    expect(Math.hypot(w.x - startX, w.y - startY)).toBeLessThan(50);
    expect(w.orderQueue?.length ?? 0).toBe(0);
  });

  it('stop clears queued orders', () => {
    const { game, workers, target } = setup();
    const ids = workers.map((u) => u.id);
    game.issueMove(ids, target.x, target.y);
    game.issueMove(ids, target.x + 64, target.y, false, true);
    game.issueStop(ids);
    for (const w of workers) {
      expect(w.order.type).toBe('idle');
      expect(w.orderQueue?.length ?? 0).toBe(0);
    }
  });

  it('workers keep the economy flowing (no harvesting traffic jams)', () => {
    const { game } = setup();
    run(game, 120);
    const team = game.teams[0];
    expect(team.stats.goldGathered).toBeGreaterThan(500);
    expect(team.stats.lumberGathered).toBeGreaterThan(60);
  });
});
