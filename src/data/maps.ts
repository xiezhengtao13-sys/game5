import type { MapDef } from '../types';

/**
 * Maps use a 72x72 tile grid (TILE_SIZE = 32 -> 2304x2304 world pixels).
 * Every map includes:
 * - Main bases with starting Gold Mine + nearby forest
 * - Natural expansion Gold Mines guarded by Medium creep camps
 * - Easy green creep camps near bases for early Hero Lv2-3 leveling
 * - Central high-value objectives (Healing Fountain, Goblin Merchant, Hard Red creep camp)
 * - Rivers & bridges creating genuine tactical choke points
 */

export const SKIRMISH_MAPS: MapDef[] = [
  {
    id: 'twin_rivers',
    name: '双子河谷',
    subtitle: 'Twin Rivers · 经典对称 1v1',
    description: '致敬魔兽3经典龟岛与双河对称布局：中央生命泉水与地精商店隔河相望，双翼分矿各由半人马守卫。',
    width: 72,
    height: 72,
    mode: 'skirmish',
    enemyFaction: 'orc',
    defaultDifficulty: 'normal',
    playerStart: { tileX: 11, tileY: 59 },
    enemyStart: { tileX: 59, tileY: 11 },
    goldMines: [
      { tileX: 6, tileY: 63, gold: 12500 }, // Player main
      { tileX: 64, tileY: 7, gold: 12500 }, // Enemy main
      { tileX: 11, tileY: 28, gold: 10000, campId: 'exp_west' }, // West natural
      { tileX: 59, tileY: 42, gold: 10000, campId: 'exp_east' }, // East natural
      { tileX: 35, tileY: 58, gold: 9000, campId: 'exp_south' }, // South gold
      { tileX: 35, tileY: 12, gold: 9000, campId: 'exp_north' }, // North gold
    ],
    fountains: [{ tileX: 35, tileY: 35 }],
    shops: [
      { tileX: 22, tileY: 46 },
      { tileX: 48, tileY: 24 },
    ],
    creepCamps: [
      { id: 'green_sw', tier: 'easy', tileX: 23, tileY: 60, units: ['gnoll_scout', 'gnoll_scout', 'gnoll_poacher'], dropRarity: 'common' },
      { id: 'green_ne', tier: 'easy', tileX: 47, tileY: 10, units: ['gnoll_scout', 'gnoll_scout', 'gnoll_poacher'], dropRarity: 'common' },
      { id: 'exp_west', tier: 'medium', tileX: 14, tileY: 31, units: ['centaur_raider', 'gnoll_poacher', 'gnoll_scout'], dropRarity: 'rare' },
      { id: 'exp_east', tier: 'medium', tileX: 56, tileY: 39, units: ['centaur_raider', 'gnoll_poacher', 'gnoll_scout'], dropRarity: 'rare' },
      { id: 'exp_south', tier: 'medium', tileX: 36, tileY: 54, units: ['ogre_warrior', 'gnoll_poacher', 'gnoll_poacher'], dropRarity: 'rare' },
      { id: 'exp_north', tier: 'medium', tileX: 36, tileY: 16, units: ['ogre_warrior', 'gnoll_poacher', 'gnoll_poacher'], dropRarity: 'rare' },
      { id: 'red_center_nw', tier: 'hard', tileX: 24, tileY: 24, units: ['granite_golem', 'centaur_raider', 'gnoll_poacher'], dropRarity: 'legendary' },
      { id: 'red_center_se', tier: 'hard', tileX: 48, tileY: 48, units: ['forest_drake', 'ogre_warrior', 'gnoll_poacher'], dropRarity: 'legendary' },
    ],
    rivers: [
      { x1: 6, y1: 18, x2: 29, y2: 35, width: 2.3 },
      { x1: 43, y1: 35, x2: 66, y2: 52, width: 2.3 },
    ],
    bridges: [
      { tileX: 16, tileY: 24, w: 6, h: 6 },
      { tileX: 50, tileY: 40, w: 6, h: 6 },
    ],
    forestClusters: [
      { tileX: 17, tileY: 66, rx: 5, ry: 3, density: 0.72 },
      { tileX: 4, tileY: 51, rx: 3, ry: 5, density: 0.72 },
      { tileX: 54, tileY: 4, rx: 5, ry: 3, density: 0.72 },
      { tileX: 67, tileY: 19, rx: 3, ry: 5, density: 0.72 },
      { tileX: 29, tileY: 44, rx: 4, ry: 3, density: 0.65 },
      { tileX: 42, tileY: 26, rx: 4, ry: 3, density: 0.65 },
      { tileX: 8, tileY: 10, rx: 5, ry: 4, density: 0.7 },
      { tileX: 63, tileY: 61, rx: 5, ry: 4, density: 0.7 },
    ],
  },
  {
    id: 'lost_temple',
    name: '失落神殿',
    subtitle: 'Lost Temple · 中心圣地争夺',
    description: '四面环水的神殿遗址，抢占中央商店与生命之泉即可获得极强持续作战优势。',
    width: 72,
    height: 72,
    mode: 'skirmish',
    enemyFaction: 'human',
    defaultDifficulty: 'normal',
    playerStart: { tileX: 12, tileY: 12 },
    enemyStart: { tileX: 58, tileY: 58 },
    goldMines: [
      { tileX: 7, tileY: 7, gold: 12500 },
      { tileX: 63, tileY: 63, gold: 12500 },
      { tileX: 56, tileY: 12, gold: 11000, campId: 'lt_ne' },
      { tileX: 12, tileY: 56, gold: 11000, campId: 'lt_sw' },
    ],
    fountains: [{ tileX: 35, tileY: 35 }],
    shops: [
      { tileX: 27, tileY: 27 },
      { tileX: 43, tileY: 43 },
    ],
    creepCamps: [
      { id: 'lt_green1', tier: 'easy', tileX: 24, tileY: 14, units: ['gnoll_scout', 'gnoll_scout', 'gnoll_poacher'], dropRarity: 'common' },
      { id: 'lt_green2', tier: 'easy', tileX: 46, tileY: 56, units: ['gnoll_scout', 'gnoll_scout', 'gnoll_poacher'], dropRarity: 'common' },
      { id: 'lt_ne', tier: 'medium', tileX: 52, tileY: 16, units: ['ogre_warrior', 'centaur_raider', 'gnoll_poacher'], dropRarity: 'rare' },
      { id: 'lt_sw', tier: 'medium', tileX: 16, tileY: 52, units: ['ogre_warrior', 'centaur_raider', 'gnoll_poacher'], dropRarity: 'rare' },
      { id: 'lt_red1', tier: 'hard', tileX: 35, tileY: 22, units: ['granite_golem', 'gnoll_poacher', 'gnoll_poacher'], dropRarity: 'epic' },
      { id: 'lt_red2', tier: 'hard', tileX: 35, tileY: 49, units: ['forest_drake', 'centaur_raider'], dropRarity: 'legendary' },
    ],
    rivers: [
      { x1: 20, y1: 35, x2: 30, y2: 35, width: 2.2 },
      { x1: 42, y1: 35, x2: 52, y2: 35, width: 2.2 },
    ],
    bridges: [
      { tileX: 23, tileY: 32, w: 5, h: 6 },
      { tileX: 45, tileY: 32, w: 5, h: 6 },
    ],
    forestClusters: [
      { tileX: 4, tileY: 20, rx: 3, ry: 5, density: 0.72 },
      { tileX: 19, tileY: 4, rx: 5, ry: 3, density: 0.72 },
      { tileX: 67, tileY: 50, rx: 3, ry: 5, density: 0.72 },
      { tileX: 51, tileY: 67, rx: 5, ry: 3, density: 0.72 },
      { tileX: 35, tileY: 8, rx: 6, ry: 3, density: 0.65 },
      { tileX: 35, tileY: 63, rx: 6, ry: 3, density: 0.65 },
    ],
  },
];

// ==========================================
// 5 PROGRESSIVE EXPEDITION CAMPAIGN MISSIONS
// ==========================================

export const EXPEDITION_MAPS: MapDef[] = [
  {
    id: 'exp_1_glade',
    name: '序章：灰烬起兵 · 晨曦城之战',
    subtitle: '新手战役 · 乱世招兵夺城立国',
    description: '帝国倾颓、军阀割据。你作为流亡英雄独守西南军帐，先清林道斥候、招兵买马、夺下第一座金矿前哨建城壮大，再率领大军攻陷东北高地的晨曦旧城作为你的王权大本营！',
    storyIntro: '旧帝国在烈火中崩解，群雄并起。铁腕督军巴尔克霸占了富饶的晨曦城，百姓流离失所。作为乱世英雄，你将从西南流亡营地起兵——切记，你一旦阵亡，义军便会群龙无首！',
    width: 68,
    height: 68,
    mode: 'expedition',
    isStoryTutorial: true,
    expeditionIndex: 1,
    recommendedPower: 100,
    enemyFaction: 'orc',
    defaultDifficulty: 'easy',
    playerStart: { tileX: 8, tileY: 56 },
    enemyStart: { tileX: 52, tileY: 9 },
    outpostCaptureTile: { tileX: 25, tileY: 50 },
    goldMines: [
      { tileX: 29, tileY: 54, gold: 16000 }, // First Base Gold Mine (captured with Outpost!)
      { tileX: 16, tileY: 28, gold: 12000 }, // West Expansion Gold Mine
      { tileX: 58, tileY: 16, gold: 14000 }, // Dawnspire City Gold Mine
    ],
    fountains: [{ tileX: 33, tileY: 36 }],
    shops: [{ tileX: 19, tileY: 42 }],
    creepCamps: [],
    storyZones: [
      {
        id: 'zone_scouts',
        name: '林道斥候哨卡',
        tileX: 20,
        tileY: 48,
        guardRadiusTiles: 6,
        units: ['bandit_raider', 'bandit_raider', 'bandit_archer'],
        dropItemId: 'potion_healing',
      },
      {
        id: 'zone_outpost',
        name: '黑狼矿谷前哨（第一块基地）',
        tileX: 26,
        tileY: 49,
        guardRadiusTiles: 9,
        units: ['bandit_chief', 'bandit_raider', 'bandit_raider', 'bandit_archer', 'bandit_archer'],
        dropItemId: 'claws_6',
        buildings: [{ defId: 'bandit_outpost', tileX: 25, tileY: 50 }],
      },
      {
        id: 'zone_bridge',
        name: '铁桥城防关卡',
        tileX: 37,
        tileY: 30,
        guardRadiusTiles: 8,
        units: ['bandit_raider', 'bandit_raider', 'bandit_archer', 'bandit_archer'],
        dropItemId: 'ring_prot_2',
      },
      {
        id: 'zone_city_gate',
        name: '晨曦城外城防线',
        tileX: 46,
        tileY: 20,
        guardRadiusTiles: 9,
        units: ['grunt', 'grunt', 'bandit_archer', 'bandit_archer'],
        buildings: [
          { defId: 'watch_tower', tileX: 44, tileY: 18 },
          { defId: 'watch_tower', tileX: 51, tileY: 22 },
        ],
      },
      {
        id: 'zone_city_keep',
        name: '晨曦城 · 军阀总督府',
        tileX: 53,
        tileY: 11,
        guardRadiusTiles: 10,
        units: ['warlord_boss', 'grunt', 'grunt', 'shaman', 'headhunter'],
        dropItemId: 'crown_kings',
        buildings: [{ defId: 'warlord_citadel', tileX: 52, tileY: 9 }],
      },
    ],
    wallSegments: [
      { tileX: 42, tileY: 16 },
      { tileX: 42, tileY: 14 },
      { tileX: 42, tileY: 12 },
      { tileX: 42, tileY: 10 },
      { tileX: 53, tileY: 24 },
      { tileX: 55, tileY: 24 },
      { tileX: 57, tileY: 24 },
      { tileX: 59, tileY: 24 },
    ],
    rivers: [{ x1: 18, y1: 18, x2: 49, y2: 46, width: 2.2 }],
    bridges: [
      { tileX: 31, tileY: 30, w: 7, h: 7 },
    ],
    forestClusters: [
      { tileX: 12, tileY: 62, rx: 5, ry: 3, density: 0.72 },
      { tileX: 4, tileY: 48, rx: 3, ry: 5, density: 0.72 },
      { tileX: 25, tileY: 61, rx: 5, ry: 3, density: 0.7 },
      { tileX: 37, tileY: 52, rx: 4, ry: 4, density: 0.68 },
      { tileX: 12, tileY: 18, rx: 5, ry: 4, density: 0.68 },
      { tileX: 62, tileY: 36, rx: 4, ry: 5, density: 0.68 },
    ],
    rewards: {
      crownGold: 360,
      stone: 240,
      starEssence: 65,
      heroXp: 280,
      guaranteedRarity: 'rare',
    },
  },
  {
    id: 'exp_2_mine',
    name: '第二章：暮色金矿峡谷',
    subtitle: '战力推荐 180 · 资源争霸',
    description: '峡谷中埋藏着丰富的金脉，人族叛军统领正在疯狂扩矿。抢占分矿并速升二本科技击溃对手！',
    width: 72,
    height: 72,
    mode: 'expedition',
    expeditionIndex: 2,
    recommendedPower: 180,
    enemyFaction: 'human',
    defaultDifficulty: 'normal',
    playerStart: { tileX: 11, tileY: 59 },
    enemyStart: { tileX: 59, tileY: 11 },
    goldMines: [
      { tileX: 6, tileY: 63, gold: 13000 },
      { tileX: 64, tileY: 7, gold: 13000 },
      { tileX: 12, tileY: 26, gold: 11000, campId: 'e2_w' },
      { tileX: 58, tileY: 44, gold: 11000, campId: 'e2_e' },
      { tileX: 35, tileY: 35, gold: 14000, campId: 'e2_mid' },
    ],
    fountains: [{ tileX: 25, tileY: 35 }],
    shops: [{ tileX: 45, tileY: 35 }],
    creepCamps: [
      { id: 'e2_g1', tier: 'easy', tileX: 24, tileY: 58, units: ['gnoll_scout', 'gnoll_scout', 'gnoll_poacher'], dropRarity: 'common' },
      { id: 'e2_w', tier: 'medium', tileX: 15, tileY: 29, units: ['centaur_raider', 'gnoll_poacher', 'gnoll_scout'], dropRarity: 'rare' },
      { id: 'e2_e', tier: 'medium', tileX: 55, tileY: 41, units: ['ogre_warrior', 'gnoll_poacher', 'gnoll_scout'], dropRarity: 'rare' },
      { id: 'e2_mid', tier: 'hard', tileX: 35, tileY: 31, units: ['granite_golem', 'centaur_raider'], dropRarity: 'epic' },
    ],
    rivers: [
      { x1: 8, y1: 35, x2: 20, y2: 35, width: 2.2 },
      { x1: 50, y1: 35, x2: 64, y2: 35, width: 2.2 },
    ],
    bridges: [
      { tileX: 12, tileY: 32, w: 5, h: 6 },
      { tileX: 54, tileY: 32, w: 5, h: 6 },
    ],
    forestClusters: [
      { tileX: 18, tileY: 66, rx: 5, ry: 3, density: 0.72 },
      { tileX: 4, tileY: 50, rx: 3, ry: 5, density: 0.72 },
      { tileX: 52, tileY: 4, rx: 5, ry: 3, density: 0.72 },
      { tileX: 67, tileY: 20, rx: 3, ry: 5, density: 0.72 },
      { tileX: 35, tileY: 16, rx: 5, ry: 3, density: 0.65 },
      { tileX: 35, tileY: 54, rx: 5, ry: 3, density: 0.65 },
    ],
    rewards: {
      crownGold: 480,
      stone: 280,
      starEssence: 75,
      heroXp: 380,
      guaranteedRarity: 'rare',
    },
  },
  {
    id: 'exp_3_bloodridge',
    name: '第三章：血棘部落要塞',
    subtitle: '战力推荐 280 · 英雄交锋',
    description: '血斧酋长亲率剑圣与猎头者大军驻守高地。善用领地铁匠铺强化装备与二本法师部队克制重甲兽人！',
    width: 72,
    height: 72,
    mode: 'expedition',
    expeditionIndex: 3,
    recommendedPower: 280,
    enemyFaction: 'orc',
    defaultDifficulty: 'normal',
    playerStart: { tileX: 12, tileY: 12 },
    enemyStart: { tileX: 58, tileY: 58 },
    goldMines: [
      { tileX: 7, tileY: 7, gold: 13500 },
      { tileX: 63, tileY: 63, gold: 14000 },
      { tileX: 56, tileY: 14, gold: 10500, campId: 'e3_ne' },
      { tileX: 14, tileY: 56, gold: 10500, campId: 'e3_sw' },
    ],
    fountains: [{ tileX: 35, tileY: 35 }],
    shops: [
      { tileX: 25, tileY: 25 },
      { tileX: 45, tileY: 45 },
    ],
    creepCamps: [
      { id: 'e3_g1', tier: 'easy', tileX: 25, tileY: 12, units: ['gnoll_scout', 'gnoll_poacher', 'gnoll_poacher'], dropRarity: 'uncommon' },
      { id: 'e3_ne', tier: 'medium', tileX: 52, tileY: 18, units: ['centaur_raider', 'ogre_warrior'], dropRarity: 'rare' },
      { id: 'e3_sw', tier: 'medium', tileX: 18, tileY: 52, units: ['centaur_raider', 'ogre_warrior'], dropRarity: 'rare' },
      { id: 'e3_red1', tier: 'hard', tileX: 35, tileY: 22, units: ['forest_drake', 'centaur_raider', 'gnoll_poacher'], dropRarity: 'epic' },
      { id: 'e3_red2', tier: 'hard', tileX: 46, tileY: 32, units: ['granite_golem', 'ogre_warrior'], dropRarity: 'legendary' },
    ],
    rivers: [{ x1: 16, y1: 52, x2: 52, y2: 16, width: 2.3 }],
    bridges: [
      { tileX: 24, tileY: 42, w: 6, h: 6 },
      { tileX: 33, tileY: 33, w: 6, h: 6 },
      { tileX: 42, tileY: 24, w: 6, h: 6 },
    ],
    forestClusters: [
      { tileX: 4, tileY: 22, rx: 3, ry: 5, density: 0.72 },
      { tileX: 22, tileY: 4, rx: 5, ry: 3, density: 0.72 },
      { tileX: 66, tileY: 48, rx: 3, ry: 5, density: 0.72 },
      { tileX: 48, tileY: 66, rx: 5, ry: 3, density: 0.72 },
    ],
    rewards: {
      crownGold: 680,
      stone: 400,
      starEssence: 115,
      heroXp: 540,
      guaranteedRarity: 'rare',
    },
  },
  {
    id: 'exp_4_sanctum',
    name: '第四章：圣辉苍穹圣殿',
    subtitle: '战力推荐 400 · 三本决战',
    description: '堕落圣殿的骑士与狮鹫空军统治着天空。迅速攀升三本科技、集结双英雄与满编大军一决高下！',
    width: 72,
    height: 72,
    mode: 'expedition',
    expeditionIndex: 4,
    recommendedPower: 400,
    enemyFaction: 'human',
    defaultDifficulty: 'hard',
    playerStart: { tileX: 11, tileY: 59 },
    enemyStart: { tileX: 59, tileY: 11 },
    goldMines: [
      { tileX: 6, tileY: 63, gold: 14500 },
      { tileX: 64, tileY: 7, gold: 16000 },
      { tileX: 14, tileY: 24, gold: 12000, campId: 'e4_w' },
      { tileX: 56, tileY: 46, gold: 12000, campId: 'e4_e' },
      { tileX: 35, tileY: 56, gold: 11000, campId: 'e4_s' },
    ],
    fountains: [{ tileX: 35, tileY: 35 }],
    shops: [
      { tileX: 20, tileY: 48 },
      { tileX: 50, tileY: 22 },
    ],
    creepCamps: [
      { id: 'e4_g', tier: 'easy', tileX: 24, tileY: 59, units: ['gnoll_scout', 'gnoll_poacher', 'gnoll_poacher'], dropRarity: 'uncommon' },
      { id: 'e4_w', tier: 'medium', tileX: 17, tileY: 27, units: ['ogre_warrior', 'centaur_raider', 'gnoll_poacher'], dropRarity: 'rare' },
      { id: 'e4_e', tier: 'medium', tileX: 53, tileY: 43, units: ['ogre_warrior', 'centaur_raider', 'gnoll_poacher'], dropRarity: 'rare' },
      { id: 'e4_s', tier: 'medium', tileX: 36, tileY: 52, units: ['centaur_raider', 'centaur_raider'], dropRarity: 'epic' },
      { id: 'e4_red1', tier: 'hard', tileX: 26, tileY: 26, units: ['forest_drake', 'forest_drake'], dropRarity: 'legendary' },
      { id: 'e4_red2', tier: 'hard', tileX: 46, tileY: 46, units: ['granite_golem', 'granite_golem'], dropRarity: 'legendary' },
    ],
    rivers: [
      { x1: 6, y1: 18, x2: 28, y2: 35, width: 2.3 },
      { x1: 44, y1: 35, x2: 66, y2: 52, width: 2.3 },
    ],
    bridges: [
      { tileX: 16, tileY: 24, w: 6, h: 6 },
      { tileX: 50, tileY: 40, w: 6, h: 6 },
    ],
    forestClusters: [
      { tileX: 17, tileY: 66, rx: 5, ry: 3, density: 0.72 },
      { tileX: 4, tileY: 50, rx: 3, ry: 5, density: 0.72 },
      { tileX: 54, tileY: 4, rx: 5, ry: 3, density: 0.72 },
      { tileX: 67, tileY: 20, rx: 3, ry: 5, density: 0.72 },
      { tileX: 35, tileY: 16, rx: 5, ry: 3, density: 0.65 },
    ],
    rewards: {
      crownGold: 950,
      stone: 560,
      starEssence: 165,
      heroXp: 760,
      guaranteedRarity: 'epic',
    },
  },
  {
    id: 'exp_5_throne',
    name: '终章：王权荒原大决战',
    subtitle: '战力推荐 560 · 终极争霸',
    description: '铁血暴君占据了王权荒原的古堡。带着你亲手铸就的满级圣域领地、传说神装与满星英雄，夺回大陆霸权！',
    width: 72,
    height: 72,
    mode: 'expedition',
    expeditionIndex: 5,
    recommendedPower: 560,
    enemyFaction: 'orc',
    defaultDifficulty: 'hard',
    playerStart: { tileX: 11, tileY: 59 },
    enemyStart: { tileX: 59, tileY: 11 },
    goldMines: [
      { tileX: 6, tileY: 63, gold: 16000 },
      { tileX: 64, tileY: 7, gold: 20000 },
      { tileX: 11, tileY: 26, gold: 13000, campId: 'e5_w' },
      { tileX: 59, tileY: 44, gold: 13000, campId: 'e5_e' },
      { tileX: 35, tileY: 35, gold: 16000, campId: 'e5_mid' },
    ],
    fountains: [{ tileX: 25, tileY: 45 }, { tileX: 45, tileY: 25 }],
    shops: [{ tileX: 35, tileY: 54 }, { tileX: 35, tileY: 16 }],
    creepCamps: [
      { id: 'e5_w', tier: 'medium', tileX: 15, tileY: 29, units: ['ogre_warrior', 'centaur_raider', 'gnoll_poacher'], dropRarity: 'rare' },
      { id: 'e5_e', tier: 'medium', tileX: 55, tileY: 41, units: ['ogre_warrior', 'centaur_raider', 'gnoll_poacher'], dropRarity: 'rare' },
      { id: 'e5_mid', tier: 'hard', tileX: 35, tileY: 31, units: ['granite_golem', 'forest_drake', 'centaur_raider'], dropRarity: 'legendary' },
      { id: 'e5_nw', tier: 'hard', tileX: 20, tileY: 16, units: ['forest_drake', 'ogre_warrior', 'ogre_warrior'], dropRarity: 'epic' },
      { id: 'e5_se', tier: 'hard', tileX: 52, tileY: 54, units: ['granite_golem', 'centaur_raider', 'gnoll_poacher'], dropRarity: 'epic' },
    ],
    rivers: [
      { x1: 12, y1: 12, x2: 28, y2: 28, width: 2.2 },
      { x1: 44, y1: 44, x2: 60, y2: 60, width: 2.2 },
    ],
    bridges: [
      { tileX: 18, tileY: 18, w: 6, h: 6 },
      { tileX: 48, tileY: 48, w: 6, h: 6 },
    ],
    forestClusters: [
      { tileX: 18, tileY: 66, rx: 5, ry: 3, density: 0.72 },
      { tileX: 4, tileY: 50, rx: 3, ry: 5, density: 0.72 },
      { tileX: 52, tileY: 4, rx: 5, ry: 3, density: 0.72 },
      { tileX: 67, tileY: 20, rx: 3, ry: 5, density: 0.72 },
    ],
    rewards: {
      crownGold: 1400,
      stone: 850,
      starEssence: 260,
      heroXp: 1100,
      guaranteedRarity: 'legendary',
    },
  },
];

export const ALL_MAPS: MapDef[] = [...EXPEDITION_MAPS, ...SKIRMISH_MAPS];

export function getMapById(id: string): MapDef {
  return ALL_MAPS.find((m) => m.id === id) ?? SKIRMISH_MAPS[0];
}
