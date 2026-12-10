import { describe, expect, it } from 'vitest';
import { SKIRMISH_MAPS } from '../src/data/maps';
import { RTSGame } from '../src/engine/game';
import { debriefTips } from '../src/ui/debrief';

const mirrored = (game: RTSGame, list: { x: number; y: number }[]) => {
  const W = game.worldWidth;
  const H = game.worldHeight;
  return list.filter((a) => list.some((b) => Math.hypot(b.x - (W - a.x), b.y - (H - a.y)) < 1)).length;
};

describe('Skirmish fairness', () => {
  for (const map of SKIRMISH_MAPS) {
    it(`${map.id} is point-symmetric: terrain, trees, mines, creeps and starting workers`, () => {
      const game = new RTSGame({ map, mode: 'skirmish', playerFaction: 'human', enemyFaction: 'human', difficulty: 'normal' });
      const { width: W, height: H } = map;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          expect(game.grid.getTerrain(x, y)).toBe(game.grid.getTerrain(W - 1 - x, H - 1 - y));
        }
      }
      expect(mirrored(game, game.trees)).toBe(game.trees.length);
      const nonCentral = game.buildings.filter((b) => !game.getBuildingDef(b.defId).isFountain);
      expect(mirrored(game, nonCentral)).toBe(nonCentral.length);
      const workers = game.units.filter((u) => u.team === 0 || u.team === 1);
      expect(mirrored(game, workers)).toBe(workers.length);
      // Mirrored camps may field different (equal-tier, equal-size) rosters, but stand mirrored
      const creeps = game.units.filter((u) => u.team === 2);
      expect(mirrored(game, creeps)).toBe(creeps.length);
    });

    it(`${map.id}: both starts mine at the same rate with a built-up base`, () => {
      const game = new RTSGame({ map, mode: 'skirmish', playerFaction: 'human', enemyFaction: 'human', difficulty: 'normal' });
      (game as unknown as { ai: { update: () => void } }).ai = { update: () => {} };
      for (const t of [0, 1] as const) {
        const hall = game.buildings.find((b) => b.team === t)!;
        // A farm wedged between hall and mine forces a detour on both sides alike
        const s = t === 0 ? 1 : -1;
        const fx = t === 0 ? hall.tileX - 2 : hall.tileX + 3;
        const fy = t === 0 ? hall.tileY + 3 : hall.tileY - 2;
        if (game.canPlaceBuilding(fx, fy, 2, 2)) game.spawnBuilding('farm', t, 'human', fx, fy, true);
        for (let i = 0; i < 4; i++) game.spawnUnit('peasant', t, 'human', hall.x + s * (i * 20 - 30), hall.y + s * 70);
        const mine = game.buildings
          .filter((b) => b.defId === 'gold_mine')
          .sort((a, b) => Math.hypot(a.x - hall.x, a.y - hall.y) - Math.hypot(b.x - hall.x, b.y - hall.y))[0];
        game.issueGatherGold(game.units.filter((u) => u.team === t).map((u) => u.id), mine.id);
      }
      for (let i = 0; i < 20 * 90; i++) game.step(0.05);
      const [g0, g1] = [game.teams[0].stats.goldGathered, game.teams[1].stats.goldGathered];
      expect(g0).toBeGreaterThan(1500);
      expect(Math.abs(g0 - g1)).toBeLessThanOrEqual(24);
    });
  }
});

describe('Match debrief', () => {
  const base = { goldGathered: 3000, lumberGathered: 900, unitsTrained: 20, unitsLost: 10, enemiesKilled: 10, creepsKilled: 8, buildingsConstructed: 8, heroMaxLevel: 4 };
  it('points a beaten player at the stat they fell furthest behind in', () => {
    const tips = debriefTips({
      victory: false, mode: 'skirmish', isStory: false, difficulty: 'normal', durationSec: 600,
      you: { ...base, goldGathered: 1200 }, foe: base,
    });
    expect(tips.length).toBeGreaterThanOrEqual(1);
    expect(tips.length).toBeLessThanOrEqual(3);
    expect(tips[0]).toContain('经济');
  });
  it('suggests the next difficulty after a win', () => {
    const tips = debriefTips({ victory: true, mode: 'skirmish', isStory: false, difficulty: 'easy', durationSec: 600, you: base, foe: base });
    expect(tips[0]).toContain('普通');
  });
  it('names the citadel keep when an expedition was lost at the supply cap', () => {
    const tips = debriefTips({
      victory: false, mode: 'expedition', isStory: false, difficulty: 'normal', durationSec: 900,
      you: base, foe: base, citadelSupplyCap: 38,
    });
    expect(tips.some((t) => t.includes('领主堡') && t.includes('38'))).toBe(true);
  });
  it('invites a player who won an expedition on 轻松 with ease to try 标准', () => {
    const tips = debriefTips({
      victory: true, mode: 'expedition', isStory: false, difficulty: 'easy', durationSec: 700,
      you: { ...base, unitsLost: 4, enemiesKilled: 30 }, foe: base, relaxed: true,
    });
    expect(tips[0]).toContain('标准');
  });
});
