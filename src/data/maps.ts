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

type CampDef = MapDef['creepCamps'][number];
type MineDef = MapDef['goldMines'][number];

/**
 * Skirmish maps are exactly point-symmetric around the map centre, so neither start position
 * has closer creeps, more trees or a shorter walk. Each map lists one half (the features nearer
 * the enemy start, plus a few self-paired central ones); `mirrorHalf` builds the other half.
 * Tile maths for a 72-wide grid: a 3x3 footprint at x mirrors to 69 - x, a single tile (camp,
 * forest centre, river point) to 71 - x, and a rect (x, w) to 72 - x - w.
 */
interface HalfMap {
  start: { tileX: number; tileY: number };
  goldMines: MineDef[];
  shops: { tileX: number; tileY: number }[];
  /** `mirrorId` names the copy; `mirrorUnits` lets the copy field a different (equal-tier) roster. */
  creepCamps: (CampDef & { mirrorId: string; mirrorUnits?: string[] })[];
  rivers: MapDef['rivers'];
  bridges: MapDef['bridges'];
  forestClusters: MapDef['forestClusters'];
}

function mirrorHalf(size: number, half: HalfMap): Pick<MapDef, 'playerStart' | 'enemyStart' | 'goldMines' | 'shops' | 'creepCamps' | 'rivers' | 'bridges' | 'forestClusters'> {
  const fp = (v: number) => size - 3 - v; // 3x3 footprint
  const pt = (v: number) => size - 1 - v; // single tile
  const campIdMap = new Map(half.creepCamps.map((c) => [c.id, c.mirrorId]));
  const camps: CampDef[] = [];
  for (const { mirrorId, mirrorUnits, ...c } of half.creepCamps) {
    camps.push(c, { ...c, id: mirrorId, tileX: pt(c.tileX), tileY: pt(c.tileY), units: [...(mirrorUnits ?? c.units)] });
  }
  return {
    playerStart: { tileX: fp(half.start.tileX), tileY: fp(half.start.tileY) },
    enemyStart: { ...half.start },
    goldMines: half.goldMines.flatMap((g) => [
      { tileX: fp(g.tileX), tileY: fp(g.tileY), gold: g.gold, ...(g.campId ? { campId: campIdMap.get(g.campId) } : {}) },
      g,
    ]),
    shops: half.shops.flatMap((s) => [{ tileX: fp(s.tileX), tileY: fp(s.tileY) }, s]),
    creepCamps: camps,
    rivers: half.rivers.flatMap((r) => [r, { x1: pt(r.x1), y1: pt(r.y1), x2: pt(r.x2), y2: pt(r.y2), width: r.width }]),
    bridges: half.bridges.flatMap((b) => [b, { tileX: size - b.tileX - b.w, tileY: size - b.tileY - b.h, w: b.w, h: b.h }]),
    forestClusters: half.forestClusters.flatMap((f) => [{ ...f, tileX: pt(f.tileX), tileY: pt(f.tileY) }, f]),
  };
}

export const SKIRMISH_MAPS: MapDef[] = [
  {
    id: 'twin_rivers',
    name: '双子河谷',
    subtitle: 'Twin Rivers · 经典对称 1v1',
    description: '经典双河对称布局：中央生命泉水与地精商店隔河相望，双翼分矿各由半人马守卫。',
    width: 72,
    height: 72,
    mode: 'skirmish',
    enemyFaction: 'orc',
    defaultDifficulty: 'normal',
    fountains: [{ tileX: 35, tileY: 35 }],
    ...mirrorHalf(72, {
      start: { tileX: 59, tileY: 11 },
      goldMines: [
        { tileX: 65, tileY: 6, gold: 12500 }, // main
        { tileX: 59, tileY: 42, gold: 10000, campId: 'exp_east' }, // flank natural
        { tileX: 35, tileY: 12, gold: 9000, campId: 'exp_north' }, // forward gold
      ],
      shops: [{ tileX: 48, tileY: 24 }],
      creepCamps: [
        { id: 'green_ne', mirrorId: 'green_sw', tier: 'easy', tileX: 47, tileY: 10, units: ['gnoll_scout', 'gnoll_scout', 'gnoll_poacher'], dropRarity: 'common' },
        { id: 'exp_east', mirrorId: 'exp_west', tier: 'medium', tileX: 56, tileY: 39, units: ['centaur_raider', 'gnoll_poacher', 'gnoll_scout'], dropRarity: 'rare' },
        { id: 'exp_north', mirrorId: 'exp_south', tier: 'medium', tileX: 36, tileY: 16, units: ['ogre_warrior', 'gnoll_poacher', 'gnoll_poacher'], dropRarity: 'rare' },
        {
          id: 'red_center_se',
          mirrorId: 'red_center_nw',
          tier: 'hard',
          tileX: 48,
          tileY: 48,
          units: ['forest_drake', 'ogre_warrior', 'gnoll_poacher'],
          mirrorUnits: ['granite_golem', 'centaur_raider', 'gnoll_poacher'],
          dropRarity: 'legendary',
        },
      ],
      rivers: [{ x1: 43, y1: 35, x2: 66, y2: 52, width: 2.3 }],
      bridges: [{ tileX: 50, tileY: 40, w: 6, h: 6 }],
      forestClusters: [
        { tileX: 54, tileY: 4, rx: 5, ry: 3, density: 0.72 },
        { tileX: 67, tileY: 19, rx: 3, ry: 5, density: 0.72 },
        { tileX: 42, tileY: 26, rx: 4, ry: 3, density: 0.65 },
        { tileX: 63, tileY: 61, rx: 5, ry: 4, density: 0.7 },
      ],
    }),
  },
  {
    id: 'lost_temple',
    atmosphere: 'golden',
    name: '失落神殿',
    subtitle: 'Lost Temple · 中心圣地争夺',
    description: '四面环水的神殿遗址，抢占中央商店与生命之泉即可获得极强持续作战优势。',
    width: 72,
    height: 72,
    mode: 'skirmish',
    enemyFaction: 'human',
    defaultDifficulty: 'normal',
    fountains: [{ tileX: 35, tileY: 35 }],
    ...mirrorHalf(72, {
      start: { tileX: 58, tileY: 58 },
      goldMines: [
        { tileX: 64, tileY: 64, gold: 12500 },
        { tileX: 56, tileY: 12, gold: 11000, campId: 'lt_ne' },
      ],
      shops: [{ tileX: 43, tileY: 43 }],
      creepCamps: [
        { id: 'lt_green2', mirrorId: 'lt_green1', tier: 'easy', tileX: 46, tileY: 56, units: ['gnoll_scout', 'gnoll_scout', 'gnoll_poacher'], dropRarity: 'common' },
        { id: 'lt_ne', mirrorId: 'lt_sw', tier: 'medium', tileX: 52, tileY: 16, units: ['ogre_warrior', 'centaur_raider', 'gnoll_poacher'], dropRarity: 'rare' },
        {
          id: 'lt_red2',
          mirrorId: 'lt_red1',
          tier: 'hard',
          tileX: 35,
          tileY: 49,
          units: ['forest_drake', 'centaur_raider', 'gnoll_poacher'],
          dropRarity: 'legendary',
        },
      ],
      rivers: [{ x1: 42, y1: 35, x2: 52, y2: 35, width: 2.2 }],
      bridges: [{ tileX: 45, tileY: 32, w: 5, h: 6 }],
      forestClusters: [
        { tileX: 67, tileY: 50, rx: 3, ry: 5, density: 0.72 },
        { tileX: 51, tileY: 67, rx: 5, ry: 3, density: 0.72 },
        { tileX: 35, tileY: 63, rx: 6, ry: 3, density: 0.65 },
      ],
    }),
  },
  sunsetCrossing(),
  frozenLake(),
  mapleWoods(),
];

/**
 * 落日渡口: west-vs-east starts split by one long river. Three bridges are the only ways across:
 * the short, contested centre bridge, or a north/south lane that flanks the enemy's expansions.
 */
function sunsetCrossing(): MapDef {
  const half = mirrorHalf(72, {
    start: { tileX: 60, tileY: 34 },
    goldMines: [
      { tileX: 66, tileY: 29, gold: 12500 }, // main
      { tileX: 57, tileY: 9, gold: 10000, campId: 'sc_ne' }, // north natural
      { tileX: 56, tileY: 58, gold: 9000, campId: 'sc_se' }, // south expansion
    ],
    shops: [{ tileX: 44, tileY: 22 }],
    creepCamps: [
      { id: 'sc_green_e', mirrorId: 'sc_green_w', tier: 'easy', tileX: 50, tileY: 28, units: ['gnoll_scout', 'gnoll_scout', 'gnoll_poacher'], dropRarity: 'common' },
      { id: 'sc_ne', mirrorId: 'sc_sw', tier: 'medium', tileX: 54, tileY: 13, units: ['centaur_raider', 'gnoll_poacher', 'gnoll_scout'], dropRarity: 'rare' },
      {
        id: 'sc_se',
        mirrorId: 'sc_nw',
        tier: 'medium',
        tileX: 53,
        tileY: 56,
        units: ['ogre_warrior', 'gnoll_poacher', 'gnoll_poacher'],
        mirrorUnits: ['ogre_warrior', 'gnoll_poacher', 'gnoll_poacher'],
        dropRarity: 'rare',
      },
      {
        id: 'sc_red_n',
        mirrorId: 'sc_red_s',
        tier: 'hard',
        tileX: 42,
        tileY: 7,
        units: ['forest_drake', 'ogre_warrior', 'gnoll_poacher'],
        mirrorUnits: ['granite_golem', 'centaur_raider', 'gnoll_poacher'],
        dropRarity: 'legendary',
      },
    ],
    // The river runs along x = 35.5 (the exact mirror line), so both halves join seamlessly
    rivers: [{ x1: 35.5, y1: -1, x2: 35.5, y2: 36.5, width: 2.1 }],
    bridges: [{ tileX: 33, tileY: 12, w: 6, h: 5 }],
    forestClusters: [
      { tileX: 69, tileY: 44, rx: 2, ry: 6, density: 0.72 },
      { tileX: 63, tileY: 21, rx: 4, ry: 3, density: 0.7 },
      { tileX: 49, tileY: 41, rx: 4, ry: 4, density: 0.62 },
      { tileX: 47, tileY: 66, rx: 7, ry: 3, density: 0.7 },
      { tileX: 50, tileY: 2, rx: 6, ry: 2, density: 0.7 },
      { tileX: 41, tileY: 30, rx: 2, ry: 3, density: 0.6 },
    ],
  });
  return {
    id: 'sunset_crossing',
    atmosphere: 'dusk',
    name: '落日渡口',
    subtitle: 'Sunset Crossing · 三桥对峙',
    description: '大河纵贯战场，南、北、中三座桥是唯一通路：死守中桥正面决战，或绕道侧翼突袭敌方分矿。',
    width: 72,
    height: 72,
    mode: 'skirmish',
    enemyFaction: 'orc',
    defaultDifficulty: 'normal',
    fountains: [
      { tileX: 44, tileY: 46 },
      { tileX: 25, tileY: 23 },
    ],
    ...half,
    // The centre bridge sits on the mirror point, so it is listed once rather than mirrored
    bridges: [...half.bridges, { tileX: 33, tileY: 33, w: 6, h: 6 }],
  };
}

/**
 * 冰封湖畔: north-vs-south starts with a frozen lake filling the middle and no bridge across it.
 * Armies walk around by the west or east shore, each pinched by a pine wood into a 12-tile pass,
 * so the rush distance is long and scouting which shore the enemy takes matters.
 */
function frozenLake(): MapDef {
  const half = mirrorHalf(72, {
    start: { tileX: 34, tileY: 5 },
    goldMines: [
      { tileX: 40, tileY: 1, gold: 12500 }, // main
      { tileX: 12, tileY: 10, gold: 10000, campId: 'fl_nw' }, // west natural
      { tileX: 58, tileY: 24, gold: 9000, campId: 'fl_ne' }, // east forward gold
    ],
    shops: [{ tileX: 22, tileY: 24 }],
    creepCamps: [
      { id: 'fl_green_n', mirrorId: 'fl_green_s', tier: 'easy', tileX: 25, tileY: 10, units: ['gnoll_scout', 'gnoll_scout', 'gnoll_poacher'], dropRarity: 'common' },
      { id: 'fl_nw', mirrorId: 'fl_se', tier: 'medium', tileX: 16, tileY: 14, units: ['ogre_warrior', 'frost_wolf', 'gnoll_scout'], dropRarity: 'rare' },
      { id: 'fl_ne', mirrorId: 'fl_sw', tier: 'medium', tileX: 55, tileY: 27, units: ['frost_wolf', 'frost_wolf', 'gnoll_poacher'], dropRarity: 'rare' },
      {
        id: 'fl_red_n',
        mirrorId: 'fl_red_s',
        tier: 'hard',
        tileX: 35,
        tileY: 27,
        units: ['granite_golem', 'ogre_warrior', 'gnoll_poacher'],
        mirrorUnits: ['forest_drake', 'centaur_raider', 'gnoll_poacher'],
        dropRarity: 'legendary',
      },
    ],
    // One fat segment ending on the mirror point: its copy completes an oval lake
    rivers: [{ x1: 29, y1: 35.5, x2: 35.5, y2: 35.5, width: 4.2 }],
    bridges: [],
    forestClusters: [
      { tileX: 24, tileY: 2, rx: 6, ry: 2, density: 0.72 },
      { tileX: 48, tileY: 8, rx: 4, ry: 4, density: 0.7 },
      { tileX: 63, tileY: 37, rx: 5, ry: 4, density: 0.75 },
      { tileX: 64, tileY: 18, rx: 3, ry: 4, density: 0.7 },
      { tileX: 16, tileY: 22, rx: 2, ry: 3, density: 0.6 },
      { tileX: 44, tileY: 28, rx: 3, ry: 2, density: 0.6 },
    ],
  });
  return {
    id: 'frozen_lake',
    atmosphere: 'frost',
    biome: 'winter',
    name: '冰封湖畔',
    subtitle: 'Frozen Lake · 绕湖双路',
    description: '冰湖横亘中央、无桥可渡，大军只能沿东西两岸绕行：路程更长，适合稳扎稳打，也要提防敌人从另一侧偷袭分矿。',
    width: 72,
    height: 72,
    mode: 'skirmish',
    enemyFaction: 'human',
    defaultDifficulty: 'normal',
    fountains: [
      { tileX: 52, tileY: 30 },
      { tileX: 17, tileY: 39 },
    ],
    ...half,
  };
}

/**
 * 秋枫林地: west-vs-east starts in a maple forest. Two long wooded belts split the field into
 * three lanes: the short centre road past the fountain, and a north and a south trail that each
 * reach one side's natural expansion. Lumber is plentiful, and chopping through a belt opens a
 * new shortcut, so the routes change as the match goes on.
 */
function mapleWoods(): MapDef {
  const half = mirrorHalf(72, {
    start: { tileX: 6, tileY: 26 },
    goldMines: [
      { tileX: 1, tileY: 20, gold: 12500 }, // main
      { tileX: 8, tileY: 6, gold: 10000, campId: 'mw_nat_w' }, // north natural
      { tileX: 20, tileY: 62, gold: 9000, campId: 'mw_fwd_w' }, // south forward gold
    ],
    shops: [{ tileX: 24, tileY: 5 }],
    creepCamps: [
      { id: 'mw_green_w', mirrorId: 'mw_green_e', tier: 'easy', tileX: 19, tileY: 21, units: ['gnoll_scout', 'gnoll_scout', 'gnoll_poacher'], dropRarity: 'common' },
      { id: 'mw_nat_w', mirrorId: 'mw_nat_e', tier: 'medium', tileX: 13, tileY: 9, units: ['centaur_raider', 'gnoll_poacher', 'gnoll_scout'], dropRarity: 'rare' },
      { id: 'mw_fwd_w', mirrorId: 'mw_fwd_e', tier: 'medium', tileX: 25, tileY: 60, units: ['ogre_warrior', 'gnoll_poacher', 'gnoll_poacher'], dropRarity: 'rare' },
      {
        id: 'mw_red_n',
        mirrorId: 'mw_red_s',
        tier: 'hard',
        tileX: 41,
        tileY: 8,
        units: ['granite_golem', 'ogre_warrior', 'gnoll_poacher'],
        mirrorUnits: ['forest_drake', 'centaur_raider', 'gnoll_poacher'],
        dropRarity: 'legendary',
      },
    ],
    // A woodland pond west of the centre (and its twin to the east)
    rivers: [{ x1: 11, y1: 43, x2: 15, y2: 46, width: 2.6 }],
    bridges: [],
    forestClusters: [
      // Woods hugging the west base: lumber close to home
      { tileX: 1, tileY: 31, rx: 2, ry: 5, density: 0.85 },
      { tileX: 1, tileY: 13, rx: 2, ry: 4, density: 0.8 },
      { tileX: 2, tileY: 1, rx: 7, ry: 2, density: 0.8 },
      // North belt (its mirror is the south belt): three long woods with two gaps between them
      { tileX: 19, tileY: 16, rx: 6, ry: 2, density: 0.93 },
      { tileX: 36, tileY: 17, rx: 6, ry: 2, density: 0.93 },
      { tileX: 52, tileY: 16, rx: 5, ry: 2, density: 0.93 },
      // Groves around the central clearing
      { tileX: 27, tileY: 27, rx: 3, ry: 3, density: 0.82 },
      { tileX: 30, tileY: 42, rx: 3, ry: 2, density: 0.8 },
      { tileX: 20, tileY: 39, rx: 3, ry: 3, density: 0.82 },
      { tileX: 41, tileY: 24, rx: 3, ry: 2, density: 0.8 },
      // Copses along the north trail, so it winds rather than runs straight
      { tileX: 33, tileY: 2, rx: 5, ry: 2, density: 0.8 },
      { tileX: 16, tileY: 1, rx: 5, ry: 1, density: 0.75 },
      { tileX: 31, tileY: 10, rx: 2, ry: 2, density: 0.78 },
      { tileX: 46, tileY: 2, rx: 3, ry: 1, density: 0.75 },
      { tileX: 10, tileY: 14, rx: 3, ry: 1, density: 0.75 },
      // South-west woods
      { tileX: 4, tileY: 52, rx: 3, ry: 5, density: 0.82 },
      { tileX: 1, tileY: 41, rx: 1, ry: 3, density: 0.78 },
      { tileX: 12, tileY: 68, rx: 6, ry: 2, density: 0.8 },
      { tileX: 22, tileY: 49, rx: 3, ry: 2, density: 0.8 },
      { tileX: 12, tileY: 55, rx: 2, ry: 2, density: 0.78 },
      { tileX: 13, tileY: 32, rx: 2, ry: 1, density: 0.7 },
    ],
  });
  return {
    id: 'maple_woods',
    atmosphere: 'harvest',
    biome: 'autumn',
    name: '秋枫林地',
    subtitle: 'Maple Woods · 林间三路',
    description: '枫林把战场分成南、北、中三条路：中路最短，南北小径各通一处分矿。木材充足，砍穿林带还能开出新的捷径。',
    width: 72,
    height: 72,
    mode: 'skirmish',
    enemyFaction: 'orc',
    defaultDifficulty: 'normal',
    fountains: [{ tileX: 35, tileY: 35 }],
    ...half,
  };
}

// ==========================================
// 5 PROGRESSIVE EXPEDITION CAMPAIGN MISSIONS
// ==========================================

export const EXPEDITION_MAPS: MapDef[] = [
  {
    id: 'exp_1_glade',
    atmosphere: 'dawn',
    name: '序章：灰烬起兵 · 晨曦城之战',
    subtitle: '新手战役 · 乱世招兵夺城立国',
    description: '帝国倾颓、军阀割据。你作为流亡英雄独守西南军帐，先清林道斥候、招兵买马、夺下第一座金矿前哨建城壮大，再率领大军攻陷东北高地的晨曦旧城作为你的王权大本营！',
    storyIntro: '帝国崩塌，督军巴尔克霸占了晨曦城。<br>你将从西南的流亡营地起兵，夺回王城。',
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
    atmosphere: 'golden',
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
      { tileX: 5, tileY: 64, gold: 13000 },
      { tileX: 65, tileY: 6, gold: 13000 },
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
    atmosphere: 'dusk',
    name: '第三章：血棘部落要塞',
    subtitle: '战力推荐 280 · 英雄交锋',
    description: '血斧酋长亲率剑圣与猎头者大军驻守高地。善用领地铁匠铺强化装备与二本法师部队克制重甲兽人！',
    width: 72,
    height: 72,
    mode: 'expedition',
    expeditionIndex: 3,
    recommendedPower: 280,
    enemyFaction: 'orc',
    enemyHeroOrder: ['blademaster', 'farseer'],
    defaultDifficulty: 'normal',
    playerStart: { tileX: 12, tileY: 12 },
    enemyStart: { tileX: 58, tileY: 58 },
    goldMines: [
      { tileX: 6, tileY: 6, gold: 13500 },
      { tileX: 64, tileY: 64, gold: 14000 },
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
    atmosphere: 'holy',
    name: '第四章：圣辉苍穹圣殿',
    subtitle: '战力推荐 400 · 三本决战',
    description: '堕落圣殿的骑士与狮鹫空军统治着天空。迅速攀升三本科技、集结双英雄与满编大军一决高下！',
    width: 72,
    height: 72,
    mode: 'expedition',
    expeditionIndex: 4,
    recommendedPower: 400,
    enemyFaction: 'human',
    enemyHeroOrder: ['paladin', 'archmage'],
    defaultDifficulty: 'hard',
    playerStart: { tileX: 11, tileY: 59 },
    enemyStart: { tileX: 59, tileY: 11 },
    goldMines: [
      { tileX: 5, tileY: 64, gold: 14500 },
      { tileX: 65, tileY: 6, gold: 16000 },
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
    atmosphere: 'storm',
    name: '终章：王权荒原大决战',
    subtitle: '战力推荐 560 · 终极争霸',
    description: '铁血暴君占据了王权荒原的古堡。带着你亲手铸就的满级圣域领地、传说神装与满星英雄，夺回大陆霸权！',
    width: 72,
    height: 72,
    mode: 'expedition',
    expeditionIndex: 5,
    recommendedPower: 560,
    enemyFaction: 'orc',
    enemyHeroOrder: ['farseer', 'blademaster'],
    defaultDifficulty: 'hard',
    playerStart: { tileX: 11, tileY: 59 },
    enemyStart: { tileX: 59, tileY: 11 },
    goldMines: [
      { tileX: 5, tileY: 64, gold: 16000 },
      { tileX: 65, tileY: 6, gold: 20000 },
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
