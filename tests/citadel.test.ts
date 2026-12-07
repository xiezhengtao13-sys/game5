import { describe, expect, it } from 'vitest';
import {
  computeCitadelPower,
  computeExpeditionBonuses,
  createInitialCitadelState,
  getEffectiveGearBonuses,
  getGearSalvageEssence,
  neutralMetaBonuses,
  rollForgeGear,
} from '../src/data/citadel';

describe('Sanctuary Citadel Progression & Forge', () => {
  it('computes expedition bonuses from citadel buildings, talents, and equipped hero gear', () => {
    const state = createInitialCitadelState();
    const basePower = computeCitadelPower(state);
    expect(basePower).toBeGreaterThan(80);

    // Upgrade Keep, build War Camp & Shrine, upgrade talent
    state.buildings.keep = { built: true, level: 3 };
    state.buildings.war_camp = { built: true, level: 2 };
    state.buildings.shrine = { built: true, level: 3 };
    state.talents['t_army_hp'] = 3;

    const bonuses = computeExpeditionBonuses(state);
    expect(bonuses.startGoldBonus).toBe(180);
    expect(bonuses.unitHpMult).toBeCloseTo(1 + 0.1 + 0.18, 4);
    expect(bonuses.startingHeroLevel).toBe(3);
    expect(bonuses.bonusFootmen).toBe(1);
    expect(bonuses.heroGearBonus['paladin'].attack).toBeGreaterThan(0);

    // Skirmish neutral bonuses remain strictly fair (no boosts)
    const neutral = neutralMetaBonuses();
    expect(neutral.startGoldBonus).toBe(0);
    expect(neutral.unitHpMult).toBe(1);
    expect(neutral.startingHeroLevel).toBe(1);
  });

  it('rolls, enhances, and salvages Forge gear cleanly', () => {
    const gear = rollForgeGear('epic', 'weapon', () => 0.42);
    expect(gear.rarity).toBe('epic');
    expect(gear.slot).toBe('weapon');
    const atk0 = getEffectiveGearBonuses(gear).attack ?? 0;
    expect(atk0).toBeGreaterThan(5);

    gear.enhanceLevel = 3;
    const atk3 = getEffectiveGearBonuses(gear).attack ?? 0;
    expect(atk3).toBeGreaterThan(atk0);

    expect(getGearSalvageEssence(gear)).toBe(90 + 60);
  });
});
