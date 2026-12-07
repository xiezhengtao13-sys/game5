import { describe, expect, it } from 'vitest';
import { SKIRMISH_MAPS } from '../src/data/maps';
import { canLearnAbility, grantHeroXp } from '../src/engine/combat';
import { RTSGame } from '../src/engine/game';

describe('WC3 Heroes, Spells, Creeps & Items', () => {
  it('enforces WC3 hero skill progression (Lv1/3/5 and Lv6 ultimate) and casts abilities', () => {
    const game = new RTSGame({
      map: SKIRMISH_MAPS[0],
      mode: 'skirmish',
      playerFaction: 'human',
      enemyFaction: 'orc',
      difficulty: 'easy',
    });

    const archmage = game.spawnUnit('archmage', 0, 'human', 500, 500);
    expect(archmage.heroLevel).toBe(1);
    expect(archmage.skillPoints).toBe(1);

    // At Lv1 cannot learn Ultimate (Mass Teleport)
    expect(canLearnAbility(archmage, 'mass_teleport')).toBe(false);
    expect(canLearnAbility(archmage, 'summon_elemental')).toBe(true);

    // Learn Summon Water Elemental and cast it!
    expect(game.issueLearnAbility(archmage.id, 'summon_elemental')).toBe(true);
    expect(archmage.skillPoints).toBe(0);
    expect(game.issueCastAbility(archmage.id, 'summon_elemental')).toBe(true);
    const elem = game.units.find((u) => u.alive && u.defId === 'water_elemental');
    expect(elem).toBeDefined();

    // Level up Archmage to Lv6 -> can learn Ultimate
    grantHeroXp(archmage, 5000);
    expect(archmage.heroLevel).toBeGreaterThanOrEqual(6);
    expect(canLearnAbility(archmage, 'mass_teleport')).toBe(true);
  });

  it('supports Blademaster Wind Walk, Mirror Image, and Goblin Shop purchases + consumable usage', () => {
    const game = new RTSGame({
      map: SKIRMISH_MAPS[0],
      mode: 'skirmish',
      playerFaction: 'orc',
      enemyFaction: 'human',
      difficulty: 'easy',
    });

    const shop = game.buildings.find((b) => b.defId === 'goblin_shop')!;
    const bm = game.spawnUnit('blademaster', 0, 'orc', shop.x + 40, shop.y + 40);
    bm.skillPoints = 2;
    game.issueLearnAbility(bm.id, 'wind_walk');
    game.issueLearnAbility(bm.id, 'mirror_image');

    expect(game.issueCastAbility(bm.id, 'wind_walk')).toBe(true);
    expect(bm.buffs.some((b) => b.invisible)).toBe(true);

    expect(game.issueCastAbility(bm.id, 'mirror_image')).toBe(true);
    expect(game.units.some((u) => u.alive && u.isIllusion && u.defId === 'blademaster')).toBe(true);

    // Buy Healing Potion at Goblin Shop and drink it
    game.teams[0].gold = 500;
    expect(game.issueBuyItem(shop.id, bm.id, 'potion_healing')).toBe(true);
    expect(bm.inventory[0]?.defId).toBe('potion_healing');

    bm.hp = 200;
    expect(game.issueUseItem(bm.id, 0)).toBe(true);
    expect(bm.hp).toBeGreaterThan(400);
    expect(bm.inventory[0]).toBeNull();
  });
});
