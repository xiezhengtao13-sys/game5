import { describe, expect, it } from 'vitest';
import { SKIRMISH_MAPS } from '../src/data/maps';
import { RTSGame } from '../src/engine/game';

function setup(autoCast: boolean) {
  const game = new RTSGame({ map: SKIRMISH_MAPS[0], mode: 'skirmish', playerFaction: 'human', enemyFaction: 'orc', difficulty: 'easy' });
  (game as unknown as { ai: { update: () => void } }).ai = { update: () => {} };
  game.heroAutoCast = autoCast;
  const x = 1100;
  const y = 1100;
  const hero = game.spawnUnit('paladin', 0, 'human', x, y);
  hero.skillPoints = 2;
  game.issueLearnAbility(hero.id, 'holy_light');
  game.issueLearnAbility(hero.id, 'divine_shield');
  hero.mana = hero.maxMana;
  const ally = game.spawnUnit('footman', 0, 'human', x + 40, y);
  ally.hp = ally.maxHp * 0.3;
  // A pair of foes in view (out of reach of each other's fight with the ally for a moment)
  game.spawnUnit('grunt', 1, 'orc', x + 260, y);
  game.spawnUnit('grunt', 1, 'orc', x + 270, y + 30);
  return { game, hero, ally };
}

describe('Hero auto-cast helper', () => {
  it('heals a badly wounded ally in a fight when enabled', () => {
    const { game, hero, ally } = setup(true);
    const hp0 = ally.hp;
    for (let i = 0; i < 20; i++) game.step(0.05);
    expect(hero.abilityCooldowns['holy_light'] ?? 0).toBeGreaterThan(0);
    expect(ally.hp).toBeGreaterThan(hp0);
  });

  it('casts nothing when the setting is off', () => {
    const { game, hero } = setup(false);
    for (let i = 0; i < 20; i++) game.step(0.05);
    expect(hero.abilityCooldowns['holy_light'] ?? 0).toBe(0);
  });

  it('shields the hero at low health but never auto-casts the ultimate', () => {
    const { game, hero } = setup(true);
    hero.hp = hero.maxHp * 0.2;
    hero.abilityLevels['resurrection'] = 1;
    for (let i = 0; i < 20; i++) game.step(0.05);
    expect(hero.abilityCooldowns['divine_shield'] ?? 0).toBeGreaterThan(0);
    expect(hero.abilityCooldowns['resurrection'] ?? 0).toBe(0);
  });
});
