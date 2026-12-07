import { describe, expect, it } from 'vitest';
import { computeArmorFactor, computeFinalDamage, DAMAGE_MULTIPLIERS } from '../src/data/armor';

describe('WC3 Armor & Attack Matrix', () => {
  it('applies classic Warcraft III counter multipliers', () => {
    expect(DAMAGE_MULTIPLIERS.pierce.light).toBe(2.0);
    expect(DAMAGE_MULTIPLIERS.magic.heavy).toBe(2.0);
    expect(DAMAGE_MULTIPLIERS.siege.fortified).toBe(1.5);
    expect(DAMAGE_MULTIPLIERS.normal.medium).toBe(1.5);
    expect(DAMAGE_MULTIPLIERS.hero.fortified).toBe(0.5);
  });

  it('computes positive and negative armor reduction accurately', () => {
    expect(computeArmorFactor(0)).toBe(1);
    // 10 armor -> reduction = 0.6 / 1.6 = 37.5%, factor = 0.625
    expect(computeArmorFactor(10)).toBeCloseTo(0.625, 4);
    // Negative armor amplifies damage
    expect(computeArmorFactor(-5)).toBeGreaterThan(1.2);
  });

  it('computes final damage with minimum 1', () => {
    const magicVsHeavy = computeFinalDamage(50, 'magic', 0, 'heavy');
    expect(magicVsHeavy).toBe(100);

    const pierceVsFortified = computeFinalDamage(20, 'pierce', 10, 'fortified');
    expect(pierceVsFortified).toBe(4); // 20 * 0.35 * 0.625 = 4.375 -> 4

    expect(computeFinalDamage(1, 'pierce', 50, 'fortified')).toBe(1);
  });
});
