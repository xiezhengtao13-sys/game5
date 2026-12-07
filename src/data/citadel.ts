import type {
  CitadelBuildingDef,
  CitadelBuildingId,
  CitadelSaveState,
  CitadelTalentDef,
  ForgeGearInstance,
  GearSlot,
  ItemBonus,
  ItemRarity,
  MatchMetaBonuses,
} from '../types';

export const CITADEL_BUILDINGS: Record<CitadelBuildingId, CitadelBuildingDef> = {
  keep: {
    id: 'keep',
    name: '圣域领主堡',
    icon: '🏰',
    description: '圣域领地的权力中枢。升级领主堡可提升所有其他建筑的最高等级，并增加远征开局黄金储备与领地每分钟税收。',
    role: '领地核心 · 决定上限与税收',
    maxLevel: 5,
    slotIndex: 0,
    mapX: 0.5,
    mapY: 0.38,
    buildCostGold: 0,
    buildCostStone: 0,
    upgradeCostGold: [0, 260, 520, 900, 1450],
    upgradeCostStone: [0, 150, 320, 580, 950],
    requireKeepLevel: [1, 1, 2, 3, 4],
    effectSummary: (lv) => `远征开局黄金 +${lv * 60} · 税收 ${lv * 25}金/${lv * 12}石`,
  },
  hero_hall: {
    id: 'hero_hall',
    name: '英灵圣殿',
    icon: '👑',
    description: '供奉并历练你麾下的四位传奇英雄。升级可提升远征时英雄经验获取速率，并允许英雄突破更高星阶！',
    role: '英雄养成 · 升星与经验加成',
    maxLevel: 5,
    slotIndex: 1,
    mapX: 0.28,
    mapY: 0.34,
    buildCostGold: 120,
    buildCostStone: 80,
    upgradeCostGold: [0, 220, 440, 760, 1200],
    upgradeCostStone: [0, 130, 260, 460, 750],
    requireKeepLevel: [1, 1, 2, 3, 4],
    effectSummary: (lv) => `英雄获取经验 +${lv * 14}% · 最高英雄星阶 ${Math.min(5, lv)}★`,
  },
  forge: {
    id: 'forge',
    name: '皇家锻造坊',
    icon: '⚒️',
    description: '使用王冠金币与星辉精粹锻造、强化（+1~+5）英雄专属传世神装，大幅增强英雄在远征战场的初始战力！',
    role: '装备锻造 · 强化与分解',
    maxLevel: 5,
    slotIndex: 2,
    mapX: 0.72,
    mapY: 0.36,
    buildCostGold: 140,
    buildCostStone: 90,
    upgradeCostGold: [0, 240, 480, 820, 1300],
    upgradeCostStone: [0, 140, 290, 500, 800],
    requireKeepLevel: [1, 1, 2, 3, 4],
    effectSummary: (lv) => `解锁更高史诗/传说锻造概率 · 最高强化 +${lv}`,
  },
  academy: {
    id: 'academy',
    name: '奥术研究院',
    icon: '📘',
    description: '研习跨越战局的永恒王国科技树，全面提升采集效率、建造速度、部队生命攻击与英雄成长。',
    role: '永恒科技 · 三系王国天赋',
    maxLevel: 5,
    slotIndex: 3,
    mapX: 0.24,
    mapY: 0.62,
    buildCostGold: 160,
    buildCostStone: 100,
    upgradeCostGold: [0, 250, 500, 850, 1350],
    upgradeCostStone: [0, 150, 300, 520, 840],
    requireKeepLevel: [1, 2, 3, 4, 5],
    effectSummary: (lv) => `解锁 Lv.${lv} 阶级王国天赋研发`,
  },
  war_camp: {
    id: 'war_camp',
    name: '皇家演武场',
    icon: '⚔️',
    description: '操练圣光与血斧精锐军团。建造后远征开局即自带额外精锐护卫步兵，每级进一步强化全军血量与攻击！',
    role: '军团强训 · 开局增援与全军增益',
    maxLevel: 5,
    slotIndex: 4,
    mapX: 0.76,
    mapY: 0.62,
    buildCostGold: 150,
    buildCostStone: 110,
    upgradeCostGold: [0, 260, 520, 880, 1380],
    upgradeCostStone: [0, 160, 320, 540, 860],
    requireKeepLevel: [1, 2, 3, 4, 5],
    effectSummary: (lv) => `全军生命/攻击 +${lv * 5}% · 远征开局附赠 ${Math.min(3, Math.ceil(lv / 2))} 名精锐步兵`,
  },
  market: {
    id: 'market',
    name: '炼金贸易集市',
    icon: '⚖️',
    description: '繁荣的领地商业与矿脉补给站。大幅增加远征开局木材与黄金储备，并提高领地税收产出。',
    role: '领地经济 · 开局资源与税收倍增',
    maxLevel: 5,
    slotIndex: 5,
    mapX: 0.42,
    mapY: 0.72,
    buildCostGold: 110,
    buildCostStone: 70,
    upgradeCostGold: [0, 200, 420, 720, 1150],
    upgradeCostStone: [0, 120, 250, 440, 700],
    requireKeepLevel: [1, 1, 2, 3, 4],
    effectSummary: (lv) => `远征开局木材 +${lv * 45} · 税收产量 +${lv * 25}%`,
  },
  watchtower: {
    id: 'watchtower',
    name: '星辉哨堡',
    icon: '🗼',
    description: '领地边疆的坚固石塔。提升远征中我方建筑建造速度与基础防御韧性。',
    role: '工程城防 · 建造提速',
    maxLevel: 5,
    slotIndex: 6,
    mapX: 0.62,
    mapY: 0.72,
    buildCostGold: 130,
    buildCostStone: 100,
    upgradeCostGold: [0, 210, 430, 740, 1180],
    upgradeCostStone: [0, 130, 260, 460, 740],
    requireKeepLevel: [1, 2, 3, 4, 5],
    effectSummary: (lv) => `远征建造速度 +${lv * 10}%`,
  },
  shrine: {
    id: 'shrine',
    name: '远古祈愿祭坛',
    icon: '🌟',
    description: '汇聚星辉灵力的远古圣坛。提高英雄远征起始等级，且每次领地征税附赠星辉精粹！',
    role: '圣物祝福 · 英雄初始等级与精粹产出',
    maxLevel: 5,
    slotIndex: 7,
    mapX: 0.5,
    mapY: 0.16,
    buildCostGold: 220,
    buildCostStone: 160,
    upgradeCostGold: [0, 340, 660, 1100, 1650],
    upgradeCostStone: [0, 200, 400, 680, 1050],
    requireKeepLevel: [2, 2, 3, 4, 5],
    effectSummary: (lv) => `远征英雄开局 Lv.${1 + Math.floor((lv + 1) / 2)} · 税收额外 +${lv * 10} 精粹`,
  },
};

export const CITADEL_BUILDING_LIST: CitadelBuildingId[] = [
  'keep',
  'hero_hall',
  'forge',
  'academy',
  'war_camp',
  'market',
  'watchtower',
  'shrine',
];

export const CITADEL_TALENTS: CitadelTalentDef[] = [
  {
    id: 't_gold_mine',
    name: '高效采矿术',
    icon: '⛏️',
    branch: 'economy',
    description: '农民采集金矿与伐木的效率永久提升。',
    maxLevel: 5,
    requireAcademyLevel: 1,
    costGold: [100, 180, 280, 420, 620],
    costEssence: [15, 30, 50, 80, 120],
    valuePerLevel: 8,
    unitLabel: '% 采集速度',
  },
  {
    id: 't_war_chest',
    name: '远征军需库',
    icon: '💰',
    branch: 'economy',
    description: '每次远征开局获得额外黄金与木材补给。',
    maxLevel: 5,
    requireAcademyLevel: 1,
    costGold: [120, 210, 320, 480, 700],
    costEssence: [15, 30, 55, 85, 130],
    valuePerLevel: 55,
    unitLabel: ' 开局黄金 (+25木)',
  },
  {
    id: 't_fast_build',
    name: '皇家建筑学',
    icon: '🏗️',
    branch: 'economy',
    description: '农夫与苦工建造与修理速度永久提升。',
    maxLevel: 5,
    requireAcademyLevel: 2,
    costGold: [150, 250, 380, 550, 780],
    costEssence: [20, 40, 65, 100, 145],
    valuePerLevel: 9,
    unitLabel: '% 建造效率',
  },
  {
    id: 't_army_hp',
    name: '钢铁战魂',
    icon: '🛡️',
    branch: 'military',
    description: '远征中所有友方战斗单位最大生命值永久提升。',
    maxLevel: 5,
    requireAcademyLevel: 1,
    costGold: [130, 230, 360, 520, 760],
    costEssence: [20, 35, 60, 95, 140],
    valuePerLevel: 6,
    unitLabel: '% 部队生命',
  },
  {
    id: 't_army_atk',
    name: '利刃统帅',
    icon: '⚔️',
    branch: 'military',
    description: '远征中所有友方战斗单位攻击力永久提升。',
    maxLevel: 5,
    requireAcademyLevel: 2,
    costGold: [150, 260, 400, 580, 840],
    costEssence: [25, 45, 75, 115, 165],
    valuePerLevel: 6,
    unitLabel: '% 部队攻击',
  },
  {
    id: 't_hero_xp',
    name: '贤者启迪',
    icon: '✨',
    branch: 'hero',
    description: '英雄在战场中击杀野怪与敌军获得的经验值永久提升。',
    maxLevel: 5,
    requireAcademyLevel: 1,
    costGold: [120, 220, 350, 500, 720],
    costEssence: [20, 35, 60, 95, 140],
    valuePerLevel: 12,
    unitLabel: '% 英雄经验',
  },
  {
    id: 't_hero_power',
    name: '传奇血脉',
    icon: '👑',
    branch: 'hero',
    description: '远征中所有己方英雄基础攻击与生命大幅增长。',
    maxLevel: 5,
    requireAcademyLevel: 3,
    costGold: [200, 340, 520, 760, 1080],
    costEssence: [35, 60, 95, 140, 200],
    valuePerLevel: 5,
    unitLabel: ' 英雄全攻击 (+40血)',
  },
];

// ==========================================
// FORGE GEAR GENERATION & ENHANCEMENT
// ==========================================

const GEAR_PREFIXES: Record<ItemRarity, string[]> = {
  common: ['精铁', '游侠', '铁卫'],
  uncommon: ['秘银', '凛风', '圣铜'],
  rare: ['星辉', '烈阳', '血纹'],
  epic: ['霜狼', '苍穹', '战神'],
  legendary: ['王权', '不朽', '泰坦'],
};

const GEAR_TEMPLATES: Record<GearSlot, { nouns: string[]; icons: string[] }> = {
  weapon: { nouns: ['战刃', '圣锤', '裂风斧', '星穹法杖'], icons: ['⚔️', '🔨', '🪓', '🪄'] },
  armor: { nouns: ['胸甲', '圣袍', '龙鳞铠', '战盾'], icons: ['🛡️', '🥋', '🦺', '⚜️'] },
  accessory: { nouns: ['徽记', '战靴', '王冠', '护符'], icons: ['💍', '👢', '👑', '🔮'] },
};

const RARITY_MULT: Record<ItemRarity, number> = {
  common: 1.0,
  uncommon: 1.35,
  rare: 1.8,
  epic: 2.35,
  legendary: 3.1,
};

export const RARITY_COLORS: Record<ItemRarity, string> = {
  common: '#d1d5db',
  uncommon: '#4ade80',
  rare: '#60a5fa',
  epic: '#c084fc',
  legendary: '#fbbf24',
};

export const RARITY_LABELS: Record<ItemRarity, string> = {
  common: '普通',
  uncommon: '精良',
  rare: '稀有',
  epic: '史诗',
  legendary: '传说',
};

export function rollForgeGear(rarity: ItemRarity, slot?: GearSlot, rng: () => number = Math.random): ForgeGearInstance {
  const slots: GearSlot[] = ['weapon', 'armor', 'accessory'];
  const pickedSlot = slot ?? slots[Math.floor(rng() * slots.length)];
  const tpl = GEAR_TEMPLATES[pickedSlot];
  const idx = Math.floor(rng() * tpl.nouns.length);
  const prefixes = GEAR_PREFIXES[rarity];
  const prefix = prefixes[Math.floor(rng() * prefixes.length)];
  const mult = RARITY_MULT[rarity];

  const baseBonuses: ItemBonus = {};
  if (pickedSlot === 'weapon') {
    baseBonuses.attack = Math.round((4 + rng() * 3) * mult);
    if (rarity !== 'common') baseBonuses.attackSpeed = Number((0.04 * mult).toFixed(2));
    if (rarity === 'epic' || rarity === 'legendary') baseBonuses.str = Math.round(2 * mult);
  } else if (pickedSlot === 'armor') {
    baseBonuses.armor = Math.max(1, Math.round(1.5 * mult));
    baseBonuses.maxHp = Math.round((45 + rng() * 30) * mult);
    if (rarity === 'epic' || rarity === 'legendary') baseBonuses.hpRegen = Number((0.8 * mult).toFixed(1));
  } else {
    baseBonuses.moveSpeed = Math.round((5 + rng() * 4) * mult);
    baseBonuses.maxMana = Math.round((25 + rng() * 20) * mult);
    baseBonuses.int = Math.max(1, Math.round(1.4 * mult));
    if (rarity === 'legendary') baseBonuses.lifesteal = 0.15;
  }

  return {
    uid: `gear_${Date.now().toString(36)}_${Math.floor(rng() * 1e6).toString(36)}`,
    name: `${prefix}${tpl.nouns[idx]}`,
    slot: pickedSlot,
    rarity,
    icon: tpl.icons[idx],
    enhanceLevel: 0,
    baseBonuses,
  };
}

export function getEffectiveGearBonuses(gear: ForgeGearInstance): ItemBonus {
  const mult = 1 + gear.enhanceLevel * 0.22;
  const b = gear.baseBonuses;
  const out: ItemBonus = {};
  if (b.attack) out.attack = Math.round(b.attack * mult);
  if (b.armor) out.armor = Math.round(b.armor * mult);
  if (b.maxHp) out.maxHp = Math.round(b.maxHp * mult);
  if (b.maxMana) out.maxMana = Math.round(b.maxMana * mult);
  if (b.str) out.str = Math.round(b.str * mult);
  if (b.agi) out.agi = Math.round(b.agi * mult);
  if (b.int) out.int = Math.round(b.int * mult);
  if (b.moveSpeed) out.moveSpeed = Math.round(b.moveSpeed * (1 + gear.enhanceLevel * 0.1));
  if (b.attackSpeed) out.attackSpeed = Number((b.attackSpeed * mult).toFixed(2));
  if (b.hpRegen) out.hpRegen = Number((b.hpRegen * mult).toFixed(1));
  if (b.manaRegen) out.manaRegen = Number((b.manaRegen * mult).toFixed(1));
  if (b.lifesteal) out.lifesteal = b.lifesteal;
  return out;
}

export function getGearSalvageEssence(gear: ForgeGearInstance): number {
  const base: Record<ItemRarity, number> = {
    common: 12,
    uncommon: 25,
    rare: 48,
    epic: 90,
    legendary: 180,
  };
  return base[gear.rarity] + gear.enhanceLevel * 20;
}

export function getEnhanceCost(gear: ForgeGearInstance): { gold: number; essence: number } {
  const lv = gear.enhanceLevel + 1;
  const rarityFactor = RARITY_MULT[gear.rarity];
  return {
    gold: Math.round(70 * lv * rarityFactor),
    essence: Math.round(18 * lv * rarityFactor),
  };
}

export function getForgeCraftCost(forgeLevel: number): { gold: number; essence: number } {
  return {
    gold: 130 + forgeLevel * 25,
    essence: 30 + forgeLevel * 8,
  };
}

export function rollCraftRarity(forgeLevel: number, rng: () => number = Math.random): ItemRarity {
  const r = rng();
  const legChance = forgeLevel >= 4 ? 0.08 + (forgeLevel - 4) * 0.1 : 0.02;
  const epicChance = forgeLevel >= 3 ? 0.18 + (forgeLevel - 3) * 0.08 : 0.05;
  const rareChance = 0.28 + forgeLevel * 0.05;
  if (r < legChance) return 'legendary';
  if (r < legChance + epicChance) return 'epic';
  if (r < legChance + epicChance + rareChance) return 'rare';
  return 'uncommon';
}

export function createInitialCitadelState(): CitadelSaveState {
  const starterSword: ForgeGearInstance = {
    uid: 'starter_blade_1',
    name: '晨曦传承长剑',
    slot: 'weapon',
    rarity: 'uncommon',
    icon: '⚔️',
    enhanceLevel: 0,
    baseBonuses: { attack: 6, str: 2 },
    equippedByHeroId: 'paladin',
  };
  const starterAxe: ForgeGearInstance = {
    uid: 'starter_axe_1',
    name: '血斧试炼战刃',
    slot: 'weapon',
    rarity: 'uncommon',
    icon: '🪓',
    enhanceLevel: 0,
    baseBonuses: { attack: 7, agi: 2 },
    equippedByHeroId: 'blademaster',
  };

  return {
    version: 1,
    kingdomName: '晨曦圣域',
    selectedFaction: 'human',
    crownGold: 280,
    stone: 160,
    starEssence: 60,
    buildings: {
      keep: { built: true, level: 1 },
      hero_hall: { built: true, level: 1 },
      forge: { built: false, level: 0 },
      academy: { built: false, level: 0 },
      war_camp: { built: false, level: 0 },
      market: { built: false, level: 0 },
      watchtower: { built: false, level: 0 },
      shrine: { built: false, level: 0 },
    },
    talents: {},
    heroes: {
      paladin: { heroId: 'paladin', faction: 'human', level: 1, xp: 0, xpToNext: 200, rank: 1, battlesPlayed: 0, totalKills: 0 },
      archmage: { heroId: 'archmage', faction: 'human', level: 1, xp: 0, xpToNext: 200, rank: 1, battlesPlayed: 0, totalKills: 0 },
      blademaster: { heroId: 'blademaster', faction: 'orc', level: 1, xp: 0, xpToNext: 200, rank: 1, battlesPlayed: 0, totalKills: 0 },
      farseer: { heroId: 'farseer', faction: 'orc', level: 1, xp: 0, xpToNext: 200, rank: 1, battlesPlayed: 0, totalKills: 0 },
    },
    gearBag: [starterSword, starterAxe],
    completedExpeditions: {},
    skirmishWins: 0,
    totalMatches: 0,
    lastClaimTime: Date.now(),
    soundMuted: false,
  };
}

export function computeCitadelPower(state: CitadelSaveState): number {
  let power = 80;
  for (const id of CITADEL_BUILDING_LIST) {
    const b = state.buildings[id];
    if (b?.built) power += b.level * 22;
  }
  for (const lv of Object.values(state.talents)) {
    power += lv * 14;
  }
  for (const h of Object.values(state.heroes)) {
    power += (h.level - 1) * 10 + (h.rank - 1) * 25;
  }
  for (const g of state.gearBag) {
    if (g.equippedByHeroId) {
      power += Math.round(12 * RARITY_MULT[g.rarity] + g.enhanceLevel * 10);
    }
  }
  return power;
}

export function computePendingTax(state: CitadelSaveState, now: number = Date.now()): {
  gold: number;
  stone: number;
  essence: number;
  minutes: number;
} {
  const elapsedMin = Math.min(240, Math.max(0, Math.floor((now - state.lastClaimTime) / 60000)));
  const keepLv = state.buildings.keep?.level ?? 1;
  const marketLv = state.buildings.market?.built ? state.buildings.market.level : 0;
  const shrineLv = state.buildings.shrine?.built ? state.buildings.shrine.level : 0;
  const marketMult = 1 + marketLv * 0.25;
  const factor = Math.max(1, Math.min(24, elapsedMin / 5)); // At least 1 cycle when newly available if elapsed >= 1 min
  if (elapsedMin < 1) return { gold: 0, stone: 0, essence: 0, minutes: 0 };
  return {
    gold: Math.round(keepLv * 18 * marketMult * factor),
    stone: Math.round(keepLv * 10 * marketMult * factor),
    essence: Math.round(shrineLv * 6 * factor),
    minutes: elapsedMin,
  };
}

export function computeExpeditionBonuses(state: CitadelSaveState): MatchMetaBonuses {
  const keepLv = state.buildings.keep?.level ?? 1;
  const heroHallLv = state.buildings.hero_hall?.built ? state.buildings.hero_hall.level : 0;
  const warCampLv = state.buildings.war_camp?.built ? state.buildings.war_camp.level : 0;
  const marketLv = state.buildings.market?.built ? state.buildings.market.level : 0;
  const watchtowerLv = state.buildings.watchtower?.built ? state.buildings.watchtower.level : 0;
  const shrineLv = state.buildings.shrine?.built ? state.buildings.shrine.level : 0;

  const t = (id: string) => state.talents[id] ?? 0;

  const startGoldBonus = keepLv * 60 + t('t_war_chest') * 55;
  const startLumberBonus = marketLv * 45 + t('t_war_chest') * 25;
  const gatherSpeedMult = 1 + t('t_gold_mine') * 0.08;
  const buildSpeedMult = 1 + watchtowerLv * 0.1 + t('t_fast_build') * 0.09;
  const unitHpMult = 1 + warCampLv * 0.05 + t('t_army_hp') * 0.06;
  const unitAttackMult = 1 + warCampLv * 0.05 + t('t_army_atk') * 0.06;
  const heroXpMult = 1 + heroHallLv * 0.14 + t('t_hero_xp') * 0.12;
  const startingHeroLevel = 1 + (shrineLv > 0 ? Math.floor((shrineLv + 1) / 2) : 0);
  const bonusFootmen = warCampLv > 0 ? Math.min(3, Math.ceil(warCampLv / 2)) : 0;

  const heroGearBonus: Record<string, ItemBonus> = {};
  for (const heroId of Object.keys(state.heroes)) {
    const h = state.heroes[heroId];
    const agg: ItemBonus = {
      attack: (h.level - 1) * 2 + (h.rank - 1) * 5 + t('t_hero_power') * 5,
      maxHp: (h.level - 1) * 22 + (h.rank - 1) * 55 + t('t_hero_power') * 40,
      armor: h.rank - 1,
      maxMana: (h.level - 1) * 12,
      str: h.rank - 1,
      agi: h.rank - 1,
      int: h.rank - 1,
    };
    for (const gear of state.gearBag) {
      if (gear.equippedByHeroId === heroId) {
        const eff = getEffectiveGearBonuses(gear);
        agg.attack = (agg.attack ?? 0) + (eff.attack ?? 0);
        agg.armor = (agg.armor ?? 0) + (eff.armor ?? 0);
        agg.maxHp = (agg.maxHp ?? 0) + (eff.maxHp ?? 0);
        agg.maxMana = (agg.maxMana ?? 0) + (eff.maxMana ?? 0);
        agg.str = (agg.str ?? 0) + (eff.str ?? 0);
        agg.agi = (agg.agi ?? 0) + (eff.agi ?? 0);
        agg.int = (agg.int ?? 0) + (eff.int ?? 0);
        agg.moveSpeed = (agg.moveSpeed ?? 0) + (eff.moveSpeed ?? 0);
        agg.attackSpeed = (agg.attackSpeed ?? 0) + (eff.attackSpeed ?? 0);
        agg.hpRegen = (agg.hpRegen ?? 0) + (eff.hpRegen ?? 0);
        agg.manaRegen = (agg.manaRegen ?? 0) + (eff.manaRegen ?? 0);
        agg.lifesteal = Math.min(0.5, (agg.lifesteal ?? 0) + (eff.lifesteal ?? 0));
      }
    }
    heroGearBonus[heroId] = agg;
  }

  return {
    startGoldBonus,
    startLumberBonus,
    gatherSpeedMult,
    buildSpeedMult,
    unitHpMult,
    unitAttackMult,
    heroXpMult,
    startingHeroLevel,
    heroGearBonus,
    bonusFootmen,
  };
}

export function neutralMetaBonuses(): MatchMetaBonuses {
  return {
    startGoldBonus: 0,
    startLumberBonus: 0,
    gatherSpeedMult: 1,
    buildSpeedMult: 1,
    unitHpMult: 1,
    unitAttackMult: 1,
    heroXpMult: 1,
    startingHeroLevel: 1,
    heroGearBonus: {},
    bonusFootmen: 0,
  };
}
