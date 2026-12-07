import type { ArmorType, AttackType } from '../types';

/**
 * Classic Warcraft III attack-type vs armor-type damage multiplier table.
 * Encourages genuine unit composition counters (e.g. Pierce vs Flying/Unarmored,
 * Magic vs Heavy, Siege vs Fortified buildings, Normal vs Medium).
 */
export const DAMAGE_MULTIPLIERS: Record<AttackType, Record<ArmorType, number>> = {
  normal: {
    unarmored: 1.0,
    light: 1.0,
    medium: 1.5,
    heavy: 1.0,
    fortified: 0.7,
    hero: 1.0,
  },
  pierce: {
    unarmored: 1.5,
    light: 2.0,
    medium: 0.75,
    heavy: 1.0,
    fortified: 0.35,
    hero: 0.5,
  },
  siege: {
    unarmored: 1.5,
    light: 1.0,
    medium: 0.5,
    heavy: 1.0,
    fortified: 1.5,
    hero: 0.5,
  },
  magic: {
    unarmored: 1.0,
    light: 1.25,
    medium: 0.75,
    heavy: 2.0,
    fortified: 0.35,
    hero: 0.5,
  },
  hero: {
    unarmored: 1.0,
    light: 1.0,
    medium: 1.0,
    heavy: 1.0,
    fortified: 0.5,
    hero: 1.0,
  },
  chaos: {
    unarmored: 1.0,
    light: 1.0,
    medium: 1.0,
    heavy: 1.0,
    fortified: 1.0,
    hero: 1.0,
  },
};

export const ATTACK_TYPE_LABELS: Record<AttackType, string> = {
  normal: '普通攻击',
  pierce: '穿刺攻击',
  siege: '攻城攻击',
  magic: '魔法攻击',
  hero: '英雄攻击',
  chaos: '混乱攻击',
};

export const ARMOR_TYPE_LABELS: Record<ArmorType, string> = {
  unarmored: '无甲',
  light: '轻甲',
  medium: '中甲',
  heavy: '重甲',
  fortified: '城甲',
  hero: '英雄甲',
};

/**
 * Classic WC3 armor damage reduction formula:
 * - Positive armor: reduction = (0.06 * armor) / (1 + 0.06 * armor)
 * - Negative armor: amplification = 2 - 0.94 ^ (-armor)
 */
export function computeArmorFactor(armor: number): number {
  if (armor >= 0) {
    return 1 - (0.06 * armor) / (1 + 0.06 * armor);
  }
  return 2 - Math.pow(0.94, -armor);
}

export function computeFinalDamage(
  rawDamage: number,
  attackType: AttackType,
  armor: number,
  armorType: ArmorType
): number {
  const typeMult = DAMAGE_MULTIPLIERS[attackType][armorType];
  const armorFactor = computeArmorFactor(armor);
  return Math.max(1, Math.round(rawDamage * typeMult * armorFactor));
}
