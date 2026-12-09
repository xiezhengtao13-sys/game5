import { describe, expect, it } from 'vitest';
import { SKIRMISH_MAPS } from '../src/data/maps';
import { RTSGame } from '../src/engine/game';

describe('Endgame reveal', () => {
  it("marks the enemy's last few buildings only after its base has grown, and lifts the shroud around them", () => {
    const game = new RTSGame({
      map: SKIRMISH_MAPS[0],
      mode: 'skirmish',
      playerFaction: 'human',
      enemyFaction: 'orc',
      difficulty: 'easy',
    });
    for (let i = 0; i < 100; i++) game.step(0.05);
    // A fresh base with a single hall is not a "remnant"
    expect(game.enemyRemnants).toHaveLength(0);

    const hall = game.buildings.find((b) => b.alive && b.team === 1)!;
    const ids = ['burrow', 'burrow', 'o_barracks', 'burrow', 'altar_storms', 'war_mill'];
    ids.forEach((d, i) => game.spawnBuilding(d, 1, 'orc', hall.tileX - 6 + (i % 3) * 4, hall.tileY + 5 + Math.floor(i / 3) * 4, true));
    for (let i = 0; i < 10; i++) game.step(0.05);
    expect(game.enemyRemnants).toHaveLength(0);

    const all = game.buildings.filter((b) => b.alive && b.team === 1);
    for (const b of all.slice(0, all.length - 2)) {
      b.hp = 0;
      b.alive = false;
    }
    for (let i = 0; i < 10; i++) game.step(0.05);
    expect(game.matchEnded).toBe(false);
    expect(game.enemyRemnants).toHaveLength(2);
    for (const b of game.enemyRemnants) expect(game.fog.isWorldExplored(b.x, b.y)).toBe(true);
    expect(game.alerts.some((a) => a.text.includes('敌军只剩 2 座建筑'))).toBe(true);
  });
});
