import { describe, expect, it } from 'vitest';
import { EXPEDITION_MAPS } from '../src/data/maps';
import { RTSGame } from '../src/engine/game';
import { playPrologue } from '../scripts/lib/storyBot';

describe('Prologue campaign', () => {
  for (const cls of ['paladin', 'blademaster', 'archmage'] as const) {
    it(`is winnable by a simple bot playing the ${cls}`, () => {
      const { game, objectives } = playPrologue(cls, 25, 'after-save');
      expect(game.matchEnded).toBe(true);
      expect(game.victory).toBe(true);
      for (const id of ['q1_scouts', 'q2_recruit', 'q3_outpost', 'q4_grow']) expect(objectives.has(id)).toBe(true);
    });
  }

  it('keeps a trickle of gold before the first mine so recruiting can never soft-lock', () => {
    const game = new RTSGame({ map: EXPEDITION_MAPS[0], mode: 'expedition', playerFaction: 'human', protagonistClass: 'paladin', difficulty: 'easy' });
    game.paused = false;
    game.teams[0].gold = 0;
    for (let i = 0; i < 60 * 20; i++) game.step(0.05);
    expect(game.teams[0].gold).toBeGreaterThanOrEqual(78);
  });
});
