import { describe, expect, it } from 'vitest';
import { computeExpeditionBonuses, createInitialCitadelState } from '../src/data/citadel';
import { ALL_MAPS } from '../src/data/maps';
import { TILE_SIZE } from '../src/engine/fog';
import { RTSGame } from '../src/engine/game';
import { applyMatchResultToCitadel } from '../src/save/storage';

describe('All Maps Integrity & Dual-Loop Reward Settlement', () => {
  it('initializes every Skirmish & Expedition map with walkable base-to-base pathing and valid landmarks', () => {
    for (const map of ALL_MAPS) {
      const game = new RTSGame({
        map,
        mode: map.mode,
        playerFaction: 'human',
        enemyFaction: map.enemyFaction,
        difficulty: map.defaultDifficulty,
        metaBonuses: map.mode === 'expedition' ? computeExpeditionBonuses(createInitialCitadelState()) : undefined,
      });

      const playerHall = game.buildings.find((b) => b.team === 0);
      const enemyHall = game.buildings.find((b) => b.team === 1);
      if (map.rules?.heroStart) {
        // Hero-start chapters begin with a marching column instead of a town hall
        expect(game.units.filter((u) => u.team === 0).length).toBeGreaterThan(2);
      } else {
        expect(playerHall).toBeDefined();
      }
      expect(enemyHall).toBeDefined();
      expect(game.trees.length).toBeGreaterThan(15);
      expect(game.units.filter((u) => u.team === 1 || u.team === 2).length).toBeGreaterThan(4);

      // Verify pathfinder connects player start to enemy start across rivers & bridges
      const path = game.grid.findPath(
        map.playerStart.tileX * TILE_SIZE,
        map.playerStart.tileY * TILE_SIZE,
        map.enemyStart.tileX * TILE_SIZE,
        map.enemyStart.tileY * TILE_SIZE,
        false,
        3500
      );
      expect(path.length).toBeGreaterThan(0);
    }
  });

  it('settles expedition victory into persistent Citadel resources, hero meta XP, and gear drop', () => {
    const save = createInitialCitadelState();
    const gold0 = save.crownGold;
    const stone0 = save.stone;
    const bag0 = save.gearBag.length;

    const settled = applyMatchResultToCitadel(save, {
      victory: true,
      mode: 'expedition',
      mapId: 'exp_1_glade',
      mapName: '第一章：微光林地前哨',
      difficulty: 'normal',
      durationSec: 320,
      playerFaction: 'human',
      stats: {
        goldGathered: 1800,
        lumberGathered: 650,
        unitsTrained: 12,
        unitsLost: 4,
        enemiesKilled: 15,
        creepsKilled: 8,
        buildingsConstructed: 5,
        heroMaxLevel: 4,
      },
    });

    expect(settled.rewards).toBeDefined();
    expect(settled.rewards!.lootGear).toBeDefined();
    expect(settled.rewards!.stars).toBe(3);
    expect(save.crownGold).toBeGreaterThan(gold0);
    expect(save.stone).toBeGreaterThan(stone0);
    expect(save.gearBag.length).toBe(bag0 + 1);
    expect(save.completedExpeditions['exp_1_glade'].stars).toBe(3);
    expect(save.heroes.paladin.level).toBeGreaterThanOrEqual(2);
  });
});
