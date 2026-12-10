import { describe, expect, it } from 'vitest';
import { computeExpeditionBonuses, createInitialCitadelState } from '../src/data/citadel';
import { EXPEDITION_MAPS, SKIRMISH_MAPS } from '../src/data/maps';
import { RTSAI } from '../src/engine/ai';
import { RTSGame } from '../src/engine/game';
import { canSaveMatch, parseSnapshot, restoreMatch, serializeSnapshot, snapshotMatch } from '../src/save/matchSave';

function play(game: RTSGame, ai0: RTSAI, seconds: number) {
  for (let i = 0; i < seconds * 20 && !game.matchEnded; i++) {
    game.step(0.05);
    ai0.update(game, 0.05);
  }
}

describe('Match save / resume', () => {
  it('restores a skirmish mid-game with the same armies, economy, map and fog, and keeps playing', () => {
    const game = new RTSGame({ map: SKIRMISH_MAPS[4], mode: 'skirmish', playerFaction: 'human', enemyFaction: 'orc', difficulty: 'normal' });
    const ai0 = new RTSAI(0, 'normal');
    play(game, ai0, 240);
    expect(canSaveMatch(game)).toBe(true);

    const raw = serializeSnapshot(snapshotMatch(game, { x: 100, y: 200 }));
    expect(raw.length).toBeLessThan(1_500_000);
    const snap = parseSnapshot(raw)!;
    expect(snap.camera).toEqual({ x: 100, y: 200 });
    const back = restoreMatch(snap);

    expect(back.map.id).toBe(game.map.id);
    expect(back.elapsedTime).toBeCloseTo(game.elapsedTime, 5);
    expect(back.teams[0].gold).toBe(game.teams[0].gold);
    expect(back.teams[1].lumber).toBe(game.teams[1].lumber);
    expect(back.teams[1].faction).toBe('orc');
    const sig = (g: RTSGame) =>
      g.units
        .filter((u) => u.alive)
        .map((u) => `${u.id}:${u.defId}:${Math.round(u.x)},${Math.round(u.y)}:${u.order.type}`)
        .sort()
        .join('|');
    expect(sig(back)).toBe(sig(game));
    expect(back.buildings.map((b) => `${b.id}:${b.defId}:${b.hp}`).join()).toBe(game.buildings.map((b) => `${b.id}:${b.defId}:${b.hp}`).join());
    expect(back.trees.filter((t) => !t.alive).length).toBe(game.trees.filter((t) => !t.alive).length);
    expect(Array.from(back.grid.blocked)).toEqual(Array.from(game.grid.blocked));
    expect(back.grid.terrain).toEqual(game.grid.terrain);
    expect(Array.from(back.fog.grid)).toEqual(Array.from(game.fog.grid));
    expect(back.storyBannerText).toBeNull();

    // The resumed game keeps running: workers gather, the enemy AI keeps building
    const gold0 = back.teams[0].stats.goldGathered;
    const ids0 = back.units.length;
    play(back, ai0, 120);
    expect(back.teams[0].stats.goldGathered).toBeGreaterThan(gold0);
    expect(back.units.length).toBeGreaterThan(ids0 - 40);
    const ids = new Set(back.units.map((u) => u.id));
    expect(ids.size).toBe(back.units.length); // no id collisions after restore
  });

  it('restores an expedition with its launch-time citadel bonuses, but never saves the prologue', () => {
    const bonuses = computeExpeditionBonuses(createInitialCitadelState());
    const map = EXPEDITION_MAPS.find((m) => m.id === 'exp_2_mine')!;
    const game = new RTSGame({ map, mode: 'expedition', playerFaction: 'human', enemyFaction: map.enemyFaction, difficulty: 'easy', protagonistClass: 'archmage', metaBonuses: bonuses });
    play(game, new RTSAI(0, 'normal'), 60);
    const back = restoreMatch(parseSnapshot(serializeSnapshot(snapshotMatch(game)))!);
    expect(back.mode).toBe('expedition');
    expect(back.protagonistClass).toBe('archmage');
    expect(back.supplyLimit(0)).toBe(bonuses.caps.armySupplyCap);

    const prologue = new RTSGame({ map: EXPEDITION_MAPS[0], mode: 'expedition', playerFaction: 'human', enemyFaction: 'orc', difficulty: 'easy', metaBonuses: bonuses });
    for (let i = 0; i < 400; i++) prologue.step(0.05);
    expect(canSaveMatch(prologue)).toBe(false);
  });
});
