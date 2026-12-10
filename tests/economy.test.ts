import { describe, expect, it } from 'vitest';
import { computeExpeditionBonuses, createInitialCitadelState } from '../src/data/citadel';
import { EXPEDITION_MAPS, SKIRMISH_MAPS } from '../src/data/maps';
import { RTSAI } from '../src/engine/ai';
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

  it('respects the citadel supply cap in expeditions and the AI stops building farms at it', () => {
    const bonuses = computeExpeditionBonuses(createInitialCitadelState());
    const game = new RTSGame({
      map: EXPEDITION_MAPS.find((m) => m.id === 'exp_2_mine')!,
      mode: 'expedition',
      playerFaction: 'human',
      enemyFaction: 'orc',
      difficulty: 'easy',
      protagonistClass: 'paladin',
      metaBonuses: bonuses,
    });
    const limit = bonuses.caps.armySupplyCap;
    expect(limit).toBeLessThan(100);
    expect(game.supplyLimit(0)).toBe(limit);
    expect(game.supplyLimit(1)).toBe(100);
    const ai = new RTSAI(0, 'normal');
    for (let i = 0; i < 20 * 60 * 9; i++) {
      game.step(0.05);
      ai.update(game, 0.05);
    }
    expect(game.teams[0].foodCap).toBeLessThanOrEqual(limit);
    const farms = game.buildings.filter((b) => b.alive && b.team === 0 && b.defId === 'farm').length;
    // Town hall gives 12 and each farm 8: a couple of spares at most, not a field of useless farms
    expect(farms).toBeLessThanOrEqual(Math.ceil((limit - 12) / 8) + 2);
  });
});
