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
    name: '第一章：微光林地前哨',
    subtitle: '战力推荐 100 · 初战远征',
    description: '血斧侦察营盘踞在微光林地东侧。建立你的基地、率领英雄清缴野怪升级，摧毁敌方前哨赢取首批城建石材！',
    width: 68,
    height: 68,
    mode: 'expedition',
    expeditionIndex: 1,
    recommendedPower: 100,
    enemyFaction: 'orc',
    defaultDifficulty: 'easy',
    playerStart: { tileX: 11, tileY: 55 },
    enemyStart: { tileX: 55, tileY: 11 },
    goldMines: [
      { tileX: 6, tileY: 59, gold: 14000 },
      { tileX: 60, tileY: 7, gold: 10000 },
      { tileX: 14, tileY: 28, gold: 10000, campId: 'e1_west' },
      { tileX: 46, tileY: 46, gold: 9000, campId: 'e1_east' },
    ],
    fountains: [{ tileX: 33, tileY: 33 }],
    shops: [{ tileX: 22, tileY: 44 }],
    creepCamps: [
      { id: 'e1_green', tier: 'easy', tileX: 24, tileY: 55, units: ['gnoll_scout', 'gnoll_scout'], dropRarity: 'common' },
      { id: 'e1_west', tier: 'medium', tileX: 17, tileY: 31, units: ['centaur_raider', 'gnoll_scout'], dropRarity: 'uncommon' },
      { id: 'e1_east', tier: 'medium', tileX: 43, tileY: 44, units: ['ogre_warrior', 'gnoll_poacher'], dropRarity: 'rare' },
      { id: 'e1_boss', tier: 'hard', tileX: 33, tileY: 20, units: ['granite_golem', 'gnoll_poacher'], dropRarity: 'epic' },
    ],
    rivers: [{ x1: 24, y1: 26, x2: 42, y2: 42, width: 2.0 }],
    bridges: [{ tileX: 30, tileY: 31, w: 6, h: 6 }],
    forestClusters: [
      { tileX: 16, tileY: 62, rx: 5, ry: 3, density: 0.72 },
      { tileX: 5, tileY: 46, rx: 3, ry: 5, density: 0.72 },
      { tileX: 50, tileY: 5, rx: 5, ry: 3, density: 0.72 },
      { tileX: 62, tileY: 20, rx: 3, ry: 5, density: 0.72 },
      { tileX: 28, tileY: 12, rx: 4, ry: 3, density: 0.6 },
      { tileX: 52, tileY: 54, rx: 5, ry: 4, density: 0.65 },
    ],
    rewards: {
      crownGold: 320,
      stone: 180,
      starEssence: 45,
      heroXp: 240,
      guaranteedRarity: 'uncommon',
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
