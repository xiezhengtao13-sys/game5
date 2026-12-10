import { describe, expect, it } from 'vitest';
import { EXPEDITION_MAPS, SKIRMISH_MAPS } from '../src/data/maps';
import { RTSGame } from '../src/engine/game';
import { computeGuide } from '../src/ui/guide';

type Internals = { damageUnit: (a: null, t: unknown, dmg: number, type: string) => void };

const story = () => {
  const game = new RTSGame({ map: EXPEDITION_MAPS[0], mode: 'expedition', playerFaction: 'human', protagonistClass: 'paladin', difficulty: 'easy' });
  game.paused = false;
  return game;
};

describe('Visual guidance', () => {
  it('prologue step 1 points the starting squad at the nearest scout', () => {
    const game = story();
    expect(game.getActiveQuestStep()?.id).toBe('q1_scouts');
    expect(game.selectedUnitIds.size).toBeGreaterThan(0);
    const g = computeGuide(game, { mode: 'normal', tipId: null });
    expect(g.input).toBe('rmb');
    expect(g.verb).toBe('进攻');
    const scouts = game.units.filter((u) => u.alive && u.zoneId === 'zone_scouts');
    expect(scouts.some((u) => u.x === g.target?.x && u.y === g.target?.y)).toBe(true);

    game.selectedUnitIds = new Set();
    expect(computeGuide(game, { mode: 'normal', tipId: null }).input).toBe('drag');
  });

  it('prologue step 2 asks to select the camp, then pulses the recruit button', () => {
    const game = story();
    const internals = game as unknown as Internals;
    for (const u of game.units.filter((x) => x.zoneId === 'zone_scouts')) internals.damageUnit(null, u, 99999, 'normal');
    game.step(0.05);
    expect(game.getActiveQuestStep()?.id).toBe('q2_recruit');

    game.selectedUnitIds = new Set();
    const camp = game.buildings.find((b) => b.defId === 'exile_camp')!;
    const g1 = computeGuide(game, { mode: 'normal', tipId: null });
    expect(g1).toMatchObject({ input: 'lmb', target: { x: camp.x, y: camp.y } });

    game.selectedBuildingId = camp.id;
    expect(computeGuide(game, { mode: 'normal', tipId: null }).cmd).toBe('train:peasant');
  });

  it('stays out of the way while placing a building or aiming a spell', () => {
    const game = story();
    expect(computeGuide(game, { mode: 'placeBuilding', tipId: null })).toEqual({});
    expect(computeGuide(game, { mode: 'targetAbility', tipId: null })).toEqual({});
  });

  it('skirmish follows the suggested goal: pick a worker, open build, pick the farm', () => {
    const game = new RTSGame({ map: SKIRMISH_MAPS[0], mode: 'skirmish', playerFaction: 'human', enemyFaction: 'orc', difficulty: 'easy' });
    expect(computeGuide(game, { mode: 'normal', tipId: null })).toEqual({});

    game.selectedUnitIds = new Set();
    expect(computeGuide(game, { mode: 'normal', tipId: null, goalId: 'base' })).toMatchObject({ input: 'lmb', verb: '选工人' });

    const worker = game.units.find((u) => u.team === 0 && u.defId === 'peasant')!;
    game.selectedUnitIds = new Set([worker.id]);
    expect(computeGuide(game, { mode: 'normal', tipId: null, goalId: 'base' }).cmd).toBe('build');
    expect(computeGuide(game, { mode: 'buildMenu', tipId: null, goalId: 'base' }).cmd).toBe('build:farm');
  });
});
