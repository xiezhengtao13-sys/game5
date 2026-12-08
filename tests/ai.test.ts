import { describe, expect, it } from 'vitest';
import { EXPEDITION_MAPS } from '../src/data/maps';
import { RTSGame } from '../src/engine/game';

describe('Tactical RTS AI Simulation', () => {
  it('runs 90 seconds smoothly: AI gathers, constructs Altar/Barracks, and trains units', () => {
    const game = new RTSGame({
      map: EXPEDITION_MAPS[1],
      mode: 'expedition',
      playerFaction: 'human',
      enemyFaction: 'orc',
      difficulty: 'normal',
    });

    // Simulate 90s at 20Hz
    for (let i = 0; i < 1800; i++) {
      game.step(0.05);
    }

    const aiBuildings = game.buildings.filter((b) => b.alive && b.team === 1);
    const aiUnits = game.units.filter((u) => u.alive && u.team === 1);

    expect(game.teams[1].stats.goldGathered).toBeGreaterThan(100);
    expect(aiBuildings.length).toBeGreaterThan(1); // Built Altar / Barracks / Burrow
    expect(aiUnits.length).toBeGreaterThanOrEqual(5);
  });
});
