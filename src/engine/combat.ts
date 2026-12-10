import { computeFinalDamage } from '../data/armor';
import { ITEMS, NEUTRAL_CREEPS } from '../data/creeps';
import { ABILITIES, UNITS, UPGRADES, getHeroXpToNext } from '../data/factions';
import type {
  AttackType,
  BuildingEntity,
  ItemBonus,
  MatchMetaBonuses,
  TeamState,
  UnitDef,
  UnitEntity,
} from '../types';

export interface EffectiveUnitStats {
  maxHp: number;
  maxMana: number;
  hpRegen: number;
  manaRegen: number;
  attackMin: number;
  attackMax: number;
  attackCooldown: number;
  attackRange: number;
  armor: number;
  moveSpeed: number;
  lifesteal: number;
  str: number;
  agi: number;
  int: number;
  invulnerable: boolean;
  invisible: boolean;
  stunned: boolean;
  ensnared: boolean;
}

export function getUnitDef(defId: string): UnitDef {
  return UNITS[defId] ?? NEUTRAL_CREEPS[defId] ?? UNITS.footman;
}

export function aggregateHeroItemBonuses(u: UnitEntity): ItemBonus {
  const agg: ItemBonus = {};
  const add = (b?: ItemBonus) => {
    if (!b) return;
    if (b.attack) agg.attack = (agg.attack ?? 0) + b.attack;
    if (b.armor) agg.armor = (agg.armor ?? 0) + b.armor;
    if (b.maxHp) agg.maxHp = (agg.maxHp ?? 0) + b.maxHp;
    if (b.maxMana) agg.maxMana = (agg.maxMana ?? 0) + b.maxMana;
    if (b.str) agg.str = (agg.str ?? 0) + b.str;
    if (b.agi) agg.agi = (agg.agi ?? 0) + b.agi;
    if (b.int) agg.int = (agg.int ?? 0) + b.int;
    if (b.moveSpeed) agg.moveSpeed = (agg.moveSpeed ?? 0) + b.moveSpeed;
    if (b.attackSpeed) agg.attackSpeed = (agg.attackSpeed ?? 0) + b.attackSpeed;
    if (b.hpRegen) agg.hpRegen = (agg.hpRegen ?? 0) + b.hpRegen;
    if (b.manaRegen) agg.manaRegen = (agg.manaRegen ?? 0) + b.manaRegen;
    if (b.lifesteal) agg.lifesteal = Math.min(0.6, (agg.lifesteal ?? 0) + b.lifesteal);
  };

  add(u.metaBonus);
  for (const slot of u.inventory) {
    if (!slot) continue;
    const itemDef = ITEMS[slot.defId];
    if (itemDef) add(itemDef.bonuses);
  }
  return agg;
}

export function computeUnitEffectiveStats(
  u: UnitEntity,
  teamState: TeamState | undefined,
  allUnits: UnitEntity[],
  metaBonuses?: MatchMetaBonuses
): EffectiveUnitStats {
  const def = getUnitDef(u.defId);
  const itemB = u.isHero ? aggregateHeroItemBonuses(u) : {};

  let str = 0;
  let agi = 0;
  let int = 0;
  let maxHp = Math.round(def.maxHp * (u.hpScale ?? 1));
  let maxMana = def.maxMana;
  let hpRegen = def.hpRegen;
  let manaRegen = def.manaRegen;
  let attackMin = def.attackMin;
  let attackMax = def.attackMax;
  let armor = def.armor;
  let attackSpeedMult = 1 + (itemB.attackSpeed ?? 0);
  let moveSpeed = def.moveSpeed + (itemB.moveSpeed ?? 0);
  let attackRange = def.attackRange;

  if (u.isHero) {
    const lvOffset = Math.max(0, u.heroLevel - 1);
    str = Math.round((def.baseStr ?? 18) + (def.strPerLevel ?? 2) * lvOffset) + (itemB.str ?? 0);
    agi = Math.round((def.baseAgi ?? 15) + (def.agiPerLevel ?? 1.5) * lvOffset) + (itemB.agi ?? 0);
    int = Math.round((def.baseInt ?? 16) + (def.intPerLevel ?? 2) * lvOffset) + (itemB.int ?? 0);

    const bonusStr = str - (def.baseStr ?? 18);
    const bonusAgi = agi - (def.baseAgi ?? 15);
    const bonusInt = int - (def.baseInt ?? 16);

    maxHp += bonusStr * 25 + (itemB.maxHp ?? 0);
    hpRegen += bonusStr * 0.08 + (itemB.hpRegen ?? 0);
    armor += Math.floor(bonusAgi * 0.3) + (itemB.armor ?? 0);
    attackSpeedMult += bonusAgi * 0.015;
    maxMana += bonusInt * 15 + (itemB.maxMana ?? 0);
    manaRegen += bonusInt * 0.07 + (itemB.manaRegen ?? 0);

    const primaryBonus =
      def.primaryAttr === 'str' ? bonusStr : def.primaryAttr === 'agi' ? bonusAgi : bonusInt;
    const flatAtk = primaryBonus + (itemB.attack ?? 0);
    attackMin += flatAtk;
    attackMax += flatAtk;
  }

  // Faction tech upgrades
  if (teamState && u.faction !== 'neutral') {
    const wKey = u.faction === 'human' ? 'h_weapons' : 'o_weapons';
    const aKey = u.faction === 'human' ? 'h_armor' : 'o_armor';
    const wLv = teamState.upgrades[wKey] ?? 0;
    const aLv = teamState.upgrades[aKey] ?? 0;
    if (wLv > 0 && !def.isWorker) {
      const mult = 1 + wLv * UPGRADES[wKey].valuePerLevel;
      attackMin = Math.round(attackMin * mult);
      attackMax = Math.round(attackMax * mult);
    }
    if (aLv > 0 && !def.isWorker) {
      armor += aLv * UPGRADES[aKey].valuePerLevel;
    }
    if (u.faction === 'human' && (teamState.upgrades['h_long_rifles'] ?? 0) > 0 && def.attackRange > 80) {
      attackRange += UPGRADES['h_long_rifles'].valuePerLevel;
    }
    const manaKey = u.faction === 'human' ? 'h_caster_mana' : 'o_caster_mana';
    if (def.isCaster && (teamState.upgrades[manaKey] ?? 0) > 0) {
      const mult = 1 + UPGRADES[manaKey].valuePerLevel;
      maxMana = Math.round(maxMana * mult);
      manaRegen *= mult;
    }
  }

  // Expedition Citadel Meta Bonuses (for team 0 only)
  if (metaBonuses && u.team === 0 && !def.isWorker) {
    maxHp = Math.round(maxHp * metaBonuses.unitHpMult);
    attackMin = Math.round(attackMin * metaBonuses.unitAttackMult);
    attackMax = Math.round(attackMax * metaBonuses.unitAttackMult);
  }

  // Passive hero auras (Devotion Aura & Brilliance Aura)
  let auraArmor = 0;
  let auraManaRegen = 0;
  for (const ally of allUnits) {
    if (!ally.alive || ally.team !== u.team || !ally.isHero || ally.isIllusion) continue;
    const dx = ally.x - u.x;
    const dy = ally.y - u.y;
    const d2 = dx * dx + dy * dy;

    const devLv = ally.abilityLevels['devotion_aura'] ?? 0;
    if (devLv > 0 && d2 <= 300 * 300) {
      auraArmor = Math.max(auraArmor, ABILITIES['devotion_aura'].values[devLv - 1]);
    }
    const brilLv = ally.abilityLevels['brilliance_aura'] ?? 0;
    if (brilLv > 0 && d2 <= 320 * 320) {
      auraManaRegen = Math.max(auraManaRegen, ABILITIES['brilliance_aura'].values[brilLv - 1]);
    }
  }
  armor += auraArmor;
  if (maxMana > 0) manaRegen += auraManaRegen;

  // Active buffs
  let moveSpeedMult = 1;
  let invulnerable = false;
  let invisible = false;
  let stunned = false;
  let ensnared = false;
  for (const buff of u.buffs) {
    if (buff.armorBonus) armor += buff.armorBonus;
    if (buff.attackBonus) {
      attackMin += buff.attackBonus;
      attackMax += buff.attackBonus;
    }
    if (buff.attackSpeedMult) attackSpeedMult *= buff.attackSpeedMult;
    if (buff.moveSpeedMult) moveSpeedMult *= buff.moveSpeedMult;
    if (buff.slowMult) moveSpeedMult *= buff.slowMult;
    if (buff.invulnerable) invulnerable = true;
    if (buff.invisible) invisible = true;
    if (buff.stunned) stunned = true;
    if (buff.ensnared) ensnared = true;
  }

  if (u.isIllusion) {
    attackMin = Math.max(1, Math.round(attackMin * 0.2));
    attackMax = Math.max(2, Math.round(attackMax * 0.2));
  }

  const effectiveCooldown = Math.max(0.45, def.attackCooldown / Math.max(0.4, attackSpeedMult));
  const effectiveMove = ensnared || stunned ? 0 : Math.max(30, moveSpeed * moveSpeedMult);

  return {
    maxHp: Math.max(50, Math.round(maxHp)),
    maxMana: Math.max(0, Math.round(maxMana)),
    hpRegen,
    manaRegen,
    attackMin: Math.max(1, Math.round(attackMin)),
    attackMax: Math.max(1, Math.round(attackMax)),
    attackCooldown: effectiveCooldown,
    attackRange,
    armor,
    moveSpeed: effectiveMove,
    lifesteal: itemB.lifesteal ?? 0,
    str,
    agi,
    int,
    invulnerable,
    invisible,
    stunned,
    ensnared,
  };
}

export function grantHeroXp(
  hero: UnitEntity,
  amount: number,
  xpMult = 1,
  onLevelUp?: (h: UnitEntity) => void,
  onHitCap?: (h: UnitEntity) => void
): boolean {
  const cap = Math.min(10, hero.heroLevelCap || 10);
  if (!hero.isHero || !hero.alive || hero.isIllusion) return false;
  if (hero.heroLevel >= cap) {
    onHitCap?.(hero);
    return false;
  }
  hero.heroXp += Math.round(amount * xpMult);
  let leveled = false;
  while (hero.heroLevel < cap && hero.heroXp >= hero.heroXpToNext) {
    hero.heroXp -= hero.heroXpToNext;
    hero.heroLevel += 1;
    hero.skillPoints += 1;
    hero.heroXpToNext = getHeroXpToNext(hero.heroLevel);
    hero.hp = Math.min(hero.maxHp + 110, hero.hp + 130);
    hero.mana = Math.min(hero.maxMana + 60, hero.mana + 80);
    leveled = true;
    onLevelUp?.(hero);
  }
  if (hero.heroLevel >= cap) {
    hero.heroXp = Math.min(hero.heroXp, hero.heroXpToNext);
  }
  return leveled;
}

export function canLearnAbility(hero: UnitEntity, abilityId: string, skillRankCap = 3): boolean {
  if (!hero.isHero || hero.skillPoints <= 0) return false;
  const ab = ABILITIES[abilityId];
  if (!ab) return false;
  const curLv = hero.abilityLevels[abilityId] ?? 0;
  const maxAllowed = ab.isUltimate ? ab.maxLevel : Math.min(ab.maxLevel, skillRankCap);
  if (curLv >= maxAllowed) return false;
  if (ab.isUltimate) {
    return hero.heroLevel >= 6;
  }
  const minHeroLv = curLv * 2 + 1;
  return hero.heroLevel >= minHeroLv;
}

export function calculateAttackDamage(
  attacker: UnitEntity,
  attackerStats: EffectiveUnitStats,
  targetArmor: number,
  targetArmorType: UnitDef['armorType'],
  attackType: AttackType,
  rng: () => number = Math.random
): { damage: number; isCrit: boolean; isBackstab: boolean } {
  const base =
    attackerStats.attackMin + Math.floor(rng() * (attackerStats.attackMax - attackerStats.attackMin + 1));

  let raw = base;
  let isCrit = false;
  let isBackstab = false;

  // Blademaster Wind Walk backstab
  const wwIdx = attacker.buffs.findIndex((b) => b.id === 'wind_walk');
  if (wwIdx !== -1) {
    const ww = attacker.buffs[wwIdx];
    raw += ww.backstabBonus ?? 55;
    attacker.buffs.splice(wwIdx, 1);
    isBackstab = true;
  }

  // Blademaster Critical Strike passive
  const critLv = attacker.abilityLevels['critical_strike'] ?? 0;
  if (critLv > 0 && !attacker.isIllusion) {
    const ab = ABILITIES['critical_strike'];
    const chance = ab.secondaryValues?.[critLv - 1] ?? 0.2;
    if (rng() < chance) {
      raw = Math.round(raw * ab.values[critLv - 1]);
      isCrit = true;
    }
  }

  const damage = computeFinalDamage(raw, attackType, targetArmor, targetArmorType);
  return { damage, isCrit, isBackstab };
}

export function applyBuildingDamage(
  b: BuildingEntity,
  rawDamage: number,
  attackType: AttackType,
  armor: number,
  armorType: UnitDef['armorType'],
  now: number
): number {
  const dmg = computeFinalDamage(rawDamage, attackType, armor, armorType);
  b.hp = Math.max(0, b.hp - dmg);
  b.lastHitTime = now;
  if (b.hp <= 0) {
    b.alive = false;
  }
  return dmg;
}
