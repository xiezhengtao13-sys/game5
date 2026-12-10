import { describe, expect, it } from 'vitest';
import { SKIRMISH_MAPS } from '../src/data/maps';
import { RTSGame } from '../src/engine/game';

function setup() {
  const game = new RTSGame({ map: SKIRMISH_MAPS[0], mode: 'skirmish', playerFaction: 'human', enemyFaction: 'orc', difficulty: 'easy' });
  (game as unknown as { ai: { update: () => void } }).ai = { update: () => {} };
  const hall = game.buildings.find((b) => b.team === 0 && b.defId === 'town_hall')!;
  game.teams[0].gold = 5000;
  return { game, hall };
}

function trainWorker(game: RTSGame, hallId: string) {
  const before = new Set(game.units.map((u) => u.id));
  expect(game.issueTrainUnit(hallId, 'peasant')).toBe(true);
  for (let i = 0; i < 400; i++) {
    game.step(0.1);
    const fresh = game.units.find((u) => !before.has(u.id) && u.defId === 'peasant');
    if (fresh) return fresh;
  }
  throw new Error('worker never trained');
}

describe('Rally point on resources', () => {
  it('sends new workers to the tree the rally point marks', () => {
    const { game, hall } = setup();
    const tree = [...game.trees].filter((t) => t.alive).sort((a, b) => Math.hypot(b.x - hall.x, b.y - hall.y) - Math.hypot(a.x - hall.x, a.y - hall.y))[0];
    game.issueSetRally(hall.id, tree.x + 4, tree.y);
    const w = trainWorker(game, hall.id);
    expect(w.order.type).toBe('gatherLumber');
    expect(w.order.targetTreeId).toBe(tree.id);
  });

  it('sends new workers to the mine the rally point marks', () => {
    const { game, hall } = setup();
    const mine = game.buildings.find((b) => b.alive && b.defId === 'gold_mine')!;
    game.issueSetRally(hall.id, mine.x + 6, mine.y - 6);
    const w = trainWorker(game, hall.id);
    expect(w.order.type).toBe('gatherGold');
    expect(w.order.targetEntityId).toBe(mine.id);
  });

  it('keeps auto-balancing when the rally point is left alone', () => {
    const { game, hall } = setup();
    const w = trainWorker(game, hall.id);
    expect(['gatherGold', 'gatherLumber']).toContain(w.order.type);
  });
});
