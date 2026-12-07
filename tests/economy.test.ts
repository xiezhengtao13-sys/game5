import { describe, expect, it } from 'vitest';
import { SKIRMISH_MAPS } from '../src/data/maps';
import { RTSGame } from '../src/engine/game';

describe('RTS Economy, Base Building & Tech Tree', () => {
  it('initializes bases, workers, gold mines, and gathers resources over time', () => {
    const game = new RTSGame({
      map: SKIRMISH_MAPS[0],
      mode: 'skirmish',
      playerFaction: 'human',
      enemyFaction: 'orc',
      difficulty: 'normal',
    });

    expect(game.teams[0].gold).toBe(500);
    expect(game.teams[0].lumber).toBe(150);
    expect(game.teams[0].foodCap).toBe(12);
    expect(game.teams[0].foodUsed).toBe(5);

    const initialGold = game.teams[0].gold;
    const initialLumber = game.teams[0].lumber;

    // Simulate 25 seconds of worker gathering
    for (let i = 0; i < 500; i++) {
      game.step(0.05);
    }

    expect(game.teams[0].stats.goldGathered).toBeGreaterThan(0);
    expect(game.teams[0].stats.lumberGathered).toBeGreaterThan(0);
    expect(game.teams[0].gold).toBeGreaterThan(initialGold);
    expect(game.teams[0].lumber).toBeGreaterThan(initialLumber);
  });

  it('constructs a building, increases food cap, and supports training + cancellation refund', () => {
    const game = new RTSGame({
      map: SKIRMISH_MAPS[0],
      mode: 'skirmish',
      playerFaction: 'human',
      enemyFaction: 'orc',
      difficulty: 'easy',
    });

    const hall = game.buildings.find((b) => b.team === 0 && b.defId === 'town_hall')!;
    const worker = game.units.find((u) => u.team === 0 && u.defId === 'peasant')!;
    expect(hall).toBeDefined();
    expect(worker).toBeDefined();

    // Find a valid spot near Town Hall for a Farm
    let built = false;
    for (let dy = -6; dy <= 6 && !built; dy++) {
      for (let dx = -6; dx <= 6 && !built; dx++) {
        if (game.issueBuild(worker.id, 'farm', hall.tileX + dx, hall.tileY + dy)) {
          built = true;
        }
      }
    }
    expect(built).toBe(true);

    // Simulate until farm completes
    for (let i = 0; i < 600; i++) {
      game.step(0.05);
    }
    const farm = game.buildings.find((b) => b.team === 0 && b.defId === 'farm');
    expect(farm?.completed).toBe(true);
    expect(game.teams[0].foodCap).toBe(20); // 12 + 8

    // Train peasant and cancel for full refund
    const goldBefore = game.teams[0].gold;
    expect(game.issueTrainUnit(hall.id, 'peasant')).toBe(true);
    expect(game.teams[0].gold).toBe(goldBefore - 75);
    game.cancelQueueItem(hall.id, 0);
    expect(game.teams[0].gold).toBe(goldBefore);
  });

  it('upgrades Town Hall from Tier 1 to Tier 2', () => {
    const game = new RTSGame({
      map: SKIRMISH_MAPS[0],
      mode: 'skirmish',
      playerFaction: 'orc',
      enemyFaction: 'human',
      difficulty: 'easy',
    });
    game.teams[0].gold = 1000;
    game.teams[0].lumber = 500;

    const hall = game.buildings.find((b) => b.team === 0 && b.defId === 'great_hall')!;
    expect(game.issueUpgradeTownHall(hall.id)).toBe(true);

    for (let i = 0; i < 800; i++) {
      game.step(0.05);
    }
    expect(hall.defId).toBe('stronghold');
    expect(game.teams[0].tier).toBe(2);
  });
});
