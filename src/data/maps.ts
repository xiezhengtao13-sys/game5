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

  // ===================== 第二幕：北境远征 =====================
  {
    id: 'exp_6_frostvigil',
    act: 2,
    atmosphere: 'night',
    biome: 'winter',
    name: '第六章：霜原守夜',
    subtitle: '战力推荐 620 · 坚守十三分钟',
    description: '霜狼部落在北境冰原集结，三路大军将轮番扑向你的要塞。坚守到破晓——或者主动出击，捣毁狼穴、食人魔丘与霜狼战帐。',
    storyIntro: '北境冰原，霜狼部落倾巢南下。<br>守住要塞直到破晓——或者打进他们的战帐。',
    width: 72,
    height: 72,
    mode: 'expedition',
    expeditionIndex: 6,
    recommendedPower: 620,
    enemyFaction: 'orc',
    defaultDifficulty: 'normal',
    playerStart: { tileX: 34, tileY: 52 },
    enemyStart: { tileX: 34, tileY: 6 },
    goldMines: [
      { tileX: 28, tileY: 60, gold: 15000 },
      { tileX: 43, tileY: 59, gold: 12000 },
      { tileX: 13, tileY: 42, gold: 10000, campId: 'e6_w' },
      { tileX: 56, tileY: 42, gold: 10000, campId: 'e6_e' },
      { tileX: 34, tileY: 28, gold: 12000 },
    ],
    fountains: [{ tileX: 35, tileY: 40 }],
    shops: [{ tileX: 22, tileY: 51 }],
    creepCamps: [
      { id: 'e6_g', tier: 'easy', tileX: 48, tileY: 52, units: ['frost_wolf', 'frost_wolf', 'gnoll_poacher'], dropRarity: 'uncommon' },
      { id: 'e6_w', tier: 'medium', tileX: 16, tileY: 45, units: ['ogre_warrior', 'gnoll_poacher', 'gnoll_poacher'], dropRarity: 'rare' },
      { id: 'e6_e', tier: 'medium', tileX: 55, tileY: 46, units: ['frost_wolf', 'frost_wolf', 'centaur_raider'], dropRarity: 'rare' },
    ],
    storyZones: [
      {
        id: 'zone_wolfden',
        name: '西北狼穴',
        tileX: 11,
        tileY: 14,
        guardRadiusTiles: 7,
        units: ['frost_wolf', 'frost_wolf', 'frost_wolf', 'frost_wolf', 'raider'],
        buildings: [{ defId: 'beastiary', tileX: 9, tileY: 11 }],
        dropItemId: 'boots_speed',
      },
      {
        id: 'zone_ogremound',
        name: '东北食人魔丘',
        tileX: 60,
        tileY: 14,
        guardRadiusTiles: 7,
        units: ['ogre_warrior', 'ogre_warrior', 'gnoll_poacher', 'gnoll_poacher'],
        buildings: [{ defId: 'bandit_outpost', tileX: 60, tileY: 10 }],
        dropItemId: 'periapt_vitality',
      },
      {
        id: 'zone_warcamp',
        name: '霜狼战帐',
        tileX: 35,
        tileY: 9,
        guardRadiusTiles: 10,
        units: ['farseer', 'grunt', 'grunt', 'grunt', 'grunt', 'headhunter', 'headhunter', 'headhunter', 'shaman', 'witch_doctor', 'raider', 'raider'],
        buildings: [
          { defId: 'fortress', tileX: 33, tileY: 4 },
          { defId: 'o_barracks', tileX: 27, tileY: 7 },
          { defId: 'altar_storms', tileX: 40, tileY: 7 },
          { defId: 'watch_tower', tileX: 30, tileY: 13 },
          { defId: 'watch_tower', tileX: 40, tileY: 13 },
        ],
        dropItemId: 'frost_orb',
      },
    ],
    rules: {
      surviveSeconds: 780,
      playerTowers: [
        { tileX: 30, tileY: 47 },
        { tileX: 40, tileY: 47 },
      ],
      startUnits: ['melee', 'melee', 'ranged'],
      noEnemyBase: true,
      gates: [
        { tileX: 35, tileY: 17, name: '北方战帐' },
        { tileX: 8, tileY: 20, name: '西北狼穴' },
        { tileX: 63, tileY: 20, name: '东北食人魔丘' },
        { tileX: 2, tileY: 44, name: '西侧雪林' },
        { tileX: 69, tileY: 44, name: '东侧雪林' },
      ],
      waves: [
        { at: 70, gate: 1, fromZone: 'zone_wolfden', units: ['frost_wolf', 'frost_wolf', 'frost_wolf'] },
        { at: 130, gate: 0, fromZone: 'zone_warcamp', units: ['grunt', 'grunt', 'grunt', 'headhunter'] },
        { at: 190, gate: 2, fromZone: 'zone_ogremound', units: ['ogre_warrior', 'ogre_warrior', 'gnoll_poacher'] },
        { at: 250, gate: 0, fromZone: 'zone_warcamp', units: ['grunt', 'grunt', 'grunt', 'grunt', 'headhunter', 'headhunter'] },
        { at: 310, gate: 1, fromZone: 'zone_wolfden', units: ['frost_wolf', 'frost_wolf', 'frost_wolf', 'frost_wolf', 'raider'] },
        { at: 370, gate: 2, fromZone: 'zone_ogremound', units: ['ogre_warrior', 'ogre_warrior', 'headhunter', 'headhunter'] },
        { at: 430, gate: 0, fromZone: 'zone_warcamp', units: ['grunt', 'grunt', 'grunt', 'grunt', 'headhunter', 'headhunter', 'shaman', 'raider'] },
        { at: 490, gate: 1, fromZone: 'zone_wolfden', units: ['frost_wolf', 'frost_wolf', 'frost_wolf', 'raider', 'raider'] },
        { at: 495, gate: 2, fromZone: 'zone_ogremound', units: ['ogre_warrior', 'ogre_warrior', 'ogre_warrior'] },
        { at: 560, gate: 0, fromZone: 'zone_warcamp', units: ['grunt', 'grunt', 'grunt', 'grunt', 'grunt', 'headhunter', 'headhunter', 'headhunter', 'raider', 'raider', 'witch_doctor'] },
        { at: 620, gate: 3, fromZone: 'zone_warcamp', units: ['raider', 'raider', 'raider'], label: '⚠️ 狼骑从西侧雪林包抄！' },
        { at: 622, gate: 4, fromZone: 'zone_warcamp', units: ['raider', 'raider', 'raider'], label: '⚠️ 狼骑从东侧雪林包抄！' },
        { at: 680, gate: 0, fromZone: 'zone_warcamp', units: ['grunt', 'grunt', 'grunt', 'grunt', 'grunt', 'grunt', 'headhunter', 'headhunter', 'headhunter', 'shaman', 'shaman', 'demolisher', 'demolisher'] },
        {
          at: 735,
          gate: 0,
          fromZone: 'zone_warcamp',
          heroLevel: 6,
          label: '⚠️ 剑圣亲率最后一波！撑住！',
          units: ['blademaster', 'grunt', 'grunt', 'grunt', 'grunt', 'grunt', 'grunt', 'raider', 'raider', 'raider', 'demolisher', 'demolisher'],
        },
      ],
      quests: [
        { id: 'f_hold', kind: 'survive', title: '坚守到破晓', detail: '守住要塞——或者摧毁所有敌营提前取胜', target: { tileX: 35, tileY: 53 } },
        { id: 'f_den', kind: 'zone', zone: 'zone_wolfden', title: '捣毁西北狼穴', detail: '兽栏倒下，狼群不再从西北来' },
        { id: 'f_ogre', kind: 'zone', zone: 'zone_ogremound', title: '扫平食人魔丘', detail: '营地倒下，东北的袭击就此停止' },
        { id: 'f_camp', kind: 'zone', zone: 'zone_warcamp', title: '踏平霜狼战帐', detail: '摧毁战帐的全部建筑与守军' },
      ],
    },
    rivers: [{ x1: 4, y1: 33, x2: 68, y2: 33, width: 2.1 }],
    bridges: [
      { tileX: 14, tileY: 30, w: 6, h: 6 },
      { tileX: 32, tileY: 30, w: 6, h: 6 },
      { tileX: 50, tileY: 30, w: 6, h: 6 },
    ],
    forestClusters: [
      { tileX: 20, tileY: 64, rx: 6, ry: 3, density: 0.7 },
      { tileX: 52, tileY: 64, rx: 6, ry: 3, density: 0.7 },
      { tileX: 5, tileY: 56, rx: 3, ry: 6, density: 0.72 },
      { tileX: 66, tileY: 56, rx: 3, ry: 6, density: 0.72 },
      { tileX: 22, tileY: 22, rx: 5, ry: 4, density: 0.6 },
      { tileX: 49, tileY: 22, rx: 5, ry: 4, density: 0.6 },
      { tileX: 4, tileY: 3, rx: 4, ry: 3, density: 0.7 },
      { tileX: 67, tileY: 3, rx: 4, ry: 3, density: 0.7 },
    ],
    rewards: {
      crownGold: 1650,
      stone: 980,
      starEssence: 300,
      heroXp: 1300,
      guaranteedRarity: 'legendary',
    },
  },
  {
    id: 'exp_7_maple',
    act: 2,
    atmosphere: 'harvest',
    biome: 'autumn',
    name: '第七章：赤枫营救',
    subtitle: '战力推荐 700 · 英雄孤军',
    description: '叛军领主劫掠了赤枫林的村镇。你只带一小队亲卫出发：解救磨坊村、光复枫林镇作为主城，再收拢修道院的修士与骑士，讨伐东北的叛军城堡。',
    storyIntro: '赤枫林的村镇落入叛军之手。<br>你只带亲卫出发——救下他们，他们就会为你而战。',
    width: 76,
    height: 76,
    mode: 'expedition',
    expeditionIndex: 7,
    recommendedPower: 700,
    enemyFaction: 'human',
    enemyHeroOrder: ['archmage', 'paladin'],
    defaultDifficulty: 'normal',
    playerStart: { tileX: 6, tileY: 66 },
    enemyStart: { tileX: 64, tileY: 8 },
    goldMines: [
      { tileX: 70, tileY: 3, gold: 16000 },
      { tileX: 35, tileY: 48, gold: 15000 },
      { tileX: 12, tileY: 50, gold: 9000 },
      { tileX: 55, tileY: 58, gold: 11000, campId: 'e7_se' },
      { tileX: 19, tileY: 20, gold: 11000, campId: 'e7_nw' },
      { tileX: 58, tileY: 28, gold: 11000 },
    ],
    fountains: [{ tileX: 38, tileY: 62 }],
    shops: [{ tileX: 24, tileY: 58 }, { tileX: 52, tileY: 20 }],
    creepCamps: [
      { id: 'e7_g', tier: 'easy', tileX: 8, tileY: 56, units: ['gnoll_scout', 'gnoll_scout', 'gnoll_poacher'], dropRarity: 'uncommon' },
      { id: 'e7_se', tier: 'medium', tileX: 58, tileY: 62, units: ['centaur_raider', 'centaur_raider', 'gnoll_poacher'], dropRarity: 'rare' },
      { id: 'e7_nw', tier: 'medium', tileX: 22, tileY: 24, units: ['ogre_warrior', 'gnoll_poacher', 'gnoll_poacher'], dropRarity: 'rare' },
      { id: 'e7_h', tier: 'hard', tileX: 40, tileY: 12, units: ['forest_drake', 'centaur_raider', 'gnoll_poacher'], dropRarity: 'epic' },
    ],
    storyZones: [
      {
        id: 'zone_mill',
        name: '磨坊村',
        tileX: 17,
        tileY: 60,
        guardRadiusTiles: 6,
        units: ['bandit_raider', 'bandit_raider', 'bandit_raider', 'bandit_archer', 'bandit_archer'],
        rescue: { units: ['ranged', 'ranged', 'melee'], gold: 150, line: '乡亲们，拿起武器，跟我走！' },
      },
      {
        id: 'zone_town',
        name: '枫林镇',
        tileX: 30,
        tileY: 44,
        guardRadiusTiles: 8,
        faction: 'human',
        units: ['bandit_chief', 'footman', 'footman', 'footman', 'rifleman', 'rifleman', 'bandit_archer'],
        rescue: { hall: { tileX: 29, tileY: 43 }, workers: 5, gold: 250, lumber: 150, units: ['melee', 'melee'], line: '枫林镇光复！就在这里扎营建城。' },
      },
      {
        id: 'zone_abbey',
        name: '红叶修道院',
        tileX: 50,
        tileY: 52,
        guardRadiusTiles: 7,
        faction: 'human',
        units: ['knight', 'footman', 'footman', 'rifleman', 'rifleman', 'priest', 'sorceress'],
        rescue: { units: ['caster', 'caster', 'heavy', 'heavy'], line: '修士与骑士们，随我讨伐叛军！' },
      },
      {
        id: 'zone_bridgefort',
        name: '枫河桥堡',
        tileX: 44,
        tileY: 30,
        guardRadiusTiles: 8,
        faction: 'human',
        units: ['knight', 'footman', 'footman', 'footman', 'rifleman', 'rifleman', 'rifleman'],
        buildings: [
          { defId: 'guard_tower', tileX: 41, tileY: 27 },
          { defId: 'guard_tower', tileX: 47, tileY: 32 },
          { defId: 'h_barracks', tileX: 46, tileY: 25 },
        ],
        dropItemId: 'ring_prot_2',
      },
    ],
    rules: {
      heroStart: { escort: ['melee', 'melee', 'ranged', 'ranged'] },
      protagonist: true,
      aiFirstAttackSec: 660,
      gates: [{ tileX: 43, tileY: 35, name: '枫河桥堡' }],
      waves: [
        { at: 330, gate: 0, fromZone: 'zone_bridgefort', units: ['footman', 'footman', 'footman', 'rifleman', 'rifleman'], label: '⚠️ 桥堡守军出城袭扰！' },
        { at: 450, gate: 0, fromZone: 'zone_bridgefort', units: ['footman', 'footman', 'footman', 'rifleman', 'rifleman', 'priest'], label: '⚠️ 桥堡守军再次出击！' },
        { at: 570, gate: 0, fromZone: 'zone_bridgefort', units: ['knight', 'knight', 'rifleman', 'rifleman', 'rifleman'], label: '⚠️ 桥堡骑士冲锋！' },
        { at: 690, gate: 0, fromZone: 'zone_bridgefort', units: ['knight', 'knight', 'footman', 'footman', 'rifleman', 'rifleman', 'priest'], label: '⚠️ 桥堡倾巢而出！' },
      ],
      quests: [
        { id: 'm_mill', kind: 'zone', zone: 'zone_mill', title: '解救磨坊村', detail: '击退匪兵，村民会拿起武器加入你' },
        { id: 'm_town', kind: 'zone', zone: 'zone_town', title: '光复枫林镇', detail: '击败叛军队长——小镇将成为你的主城' },
        { id: 'm_abbey', kind: 'zone', zone: 'zone_abbey', title: '解救红叶修道院', detail: '修士与骑士会加入你的军队' },
        { id: 'm_fort', kind: 'zone', zone: 'zone_bridgefort', title: '攻占枫河桥堡', detail: '拔掉桥堡，叛军的袭扰就此停止' },
        { id: 'm_lord', kind: 'destroyAll', title: '讨伐叛军领主', detail: '摧毁东北叛军城堡的所有建筑', target: { tileX: 65, tileY: 9 } },
      ],
    },
    rivers: [{ x1: 2, y1: 31, x2: 74, y2: 41, width: 2.2 }],
    bridges: [
      { tileX: 15, tileY: 30, w: 6, h: 6 },
      { tileX: 40, tileY: 33, w: 6, h: 6 },
      { tileX: 62, tileY: 36, w: 6, h: 6 },
    ],
    forestClusters: [
      { tileX: 4, tileY: 72, rx: 4, ry: 3, density: 0.72 },
      { tileX: 26, tileY: 70, rx: 6, ry: 3, density: 0.7 },
      { tileX: 3, tileY: 44, rx: 3, ry: 6, density: 0.72 },
      { tileX: 44, tileY: 66, rx: 5, ry: 4, density: 0.66 },
      { tileX: 66, tileY: 50, rx: 4, ry: 5, density: 0.68 },
      { tileX: 30, tileY: 14, rx: 5, ry: 4, density: 0.66 },
      { tileX: 8, tileY: 8, rx: 5, ry: 5, density: 0.72 },
      { tileX: 72, tileY: 20, rx: 3, ry: 6, density: 0.72 },
      { tileX: 52, tileY: 6, rx: 4, ry: 3, density: 0.7 },
    ],
    rewards: {
      crownGold: 1850,
      stone: 1100,
      starEssence: 330,
      heroXp: 1450,
      guaranteedRarity: 'legendary',
    },
  },
  {
    id: 'exp_8_twinkings',
    act: 2,
    atmosphere: 'storm',
    name: '第八章：双王决战',
    subtitle: '战力推荐 800 · 两线作战',
    description: '叛王据守西北狮心堡，兽人酋长盘踞东北王庭，两王结盟南下。先断其一臂，再决战另一位——两座大营全部倒下，北境才真正属于你。',
    storyIntro: '叛王与兽人酋长结盟南下。<br>两座大营——一座也不能留。',
    width: 84,
    height: 84,
    mode: 'expedition',
    expeditionIndex: 8,
    recommendedPower: 800,
    enemyFaction: 'orc',
    enemyHeroOrder: ['blademaster', 'farseer'],
    defaultDifficulty: 'hard',
    playerStart: { tileX: 40, tileY: 73 },
    enemyStart: { tileX: 73, tileY: 9 },
    goldMines: [
      { tileX: 46, tileY: 79, gold: 16000 },
      { tileX: 79, tileY: 4, gold: 18000 },
      { tileX: 19, tileY: 64, gold: 12000, campId: 'e8_sw' },
      { tileX: 62, tileY: 64, gold: 12000, campId: 'e8_se' },
      { tileX: 40, tileY: 49, gold: 15000, campId: 'e8_mid' },
      { tileX: 40, tileY: 25, gold: 14000, campId: 'e8_n' },
      { tileX: 64, tileY: 30, gold: 11000 },
    ],
    fountains: [{ tileX: 28, tileY: 56 }, { tileX: 54, tileY: 56 }],
    shops: [{ tileX: 40, tileY: 60 }, { tileX: 40, tileY: 32 }],
    creepCamps: [
      { id: 'e8_g1', tier: 'easy', tileX: 30, tileY: 70, units: ['gnoll_scout', 'gnoll_poacher', 'gnoll_poacher'], dropRarity: 'uncommon' },
      { id: 'e8_g2', tier: 'easy', tileX: 52, tileY: 70, units: ['gnoll_scout', 'gnoll_poacher', 'gnoll_poacher'], dropRarity: 'uncommon' },
      { id: 'e8_sw', tier: 'medium', tileX: 22, tileY: 61, units: ['ogre_warrior', 'centaur_raider', 'gnoll_poacher'], dropRarity: 'rare' },
      { id: 'e8_se', tier: 'medium', tileX: 60, tileY: 61, units: ['ogre_warrior', 'centaur_raider', 'gnoll_poacher'], dropRarity: 'rare' },
      { id: 'e8_mid', tier: 'hard', tileX: 41, tileY: 53, units: ['granite_golem', 'forest_drake', 'centaur_raider'], dropRarity: 'legendary' },
      { id: 'e8_n', tier: 'hard', tileX: 41, tileY: 29, units: ['forest_drake', 'forest_drake', 'ogre_warrior'], dropRarity: 'legendary' },
    ],
    storyZones: [
      {
        id: 'zone_lionhold',
        name: '狮心堡',
        tileX: 12,
        tileY: 12,
        guardRadiusTiles: 11,
        faction: 'human',
        units: ['archmage', 'knight', 'knight', 'knight', 'footman', 'footman', 'footman', 'footman', 'rifleman', 'rifleman', 'rifleman', 'rifleman', 'priest', 'priest', 'sorceress', 'sorceress'],
        buildings: [
          { defId: 'castle', tileX: 8, tileY: 7 },
          { defId: 'h_barracks', tileX: 14, tileY: 5 },
          { defId: 'h_barracks', tileX: 5, tileY: 14 },
          { defId: 'arcane_sanctum', tileX: 14, tileY: 13 },
          { defId: 'gryphon_aviary', tileX: 3, tileY: 3 },
          { defId: 'guard_tower', tileX: 19, tileY: 10 },
          { defId: 'guard_tower', tileX: 10, tileY: 19 },
          { defId: 'guard_tower', tileX: 18, tileY: 18 },
        ],
        dropItemId: 'circlet_nobility',
      },
    ],
    rules: {
      gates: [{ tileX: 22, tileY: 22, name: '西北狮心堡' }],
      waves: [
        { at: 240, gate: 0, fromZone: 'zone_lionhold', units: ['footman', 'footman', 'footman', 'rifleman', 'rifleman'] },
        { at: 360, gate: 0, fromZone: 'zone_lionhold', units: ['footman', 'footman', 'footman', 'rifleman', 'rifleman', 'priest'] },
        { at: 480, gate: 0, fromZone: 'zone_lionhold', units: ['knight', 'knight', 'footman', 'footman', 'rifleman', 'rifleman', 'sorceress'] },
        { at: 600, gate: 0, fromZone: 'zone_lionhold', units: ['knight', 'knight', 'knight', 'rifleman', 'rifleman', 'rifleman', 'priest', 'priest'] },
        { at: 720, gate: 0, fromZone: 'zone_lionhold', units: ['gryphon', 'gryphon', 'knight', 'knight', 'rifleman', 'rifleman', 'rifleman'], label: '⚠️ 狮鹫骑士从狮心堡起飞！' },
        {
          at: 840,
          gate: 0,
          fromZone: 'zone_lionhold',
          heroLevel: 7,
          label: '⚠️ 叛王亲征！圣骑士率军压境！',
          units: ['paladin', 'knight', 'knight', 'knight', 'footman', 'footman', 'footman', 'rifleman', 'rifleman', 'rifleman', 'priest', 'sorceress'],
        },
        { at: 980, gate: 0, fromZone: 'zone_lionhold', units: ['knight', 'knight', 'knight', 'gryphon', 'gryphon', 'rifleman', 'rifleman', 'rifleman', 'priest', 'priest'] },
        { at: 1120, gate: 0, fromZone: 'zone_lionhold', units: ['knight', 'knight', 'knight', 'knight', 'gryphon', 'gryphon', 'rifleman', 'rifleman', 'rifleman', 'priest', 'sorceress'] },
        { at: 1260, gate: 0, fromZone: 'zone_lionhold', units: ['knight', 'knight', 'knight', 'knight', 'gryphon', 'gryphon', 'gryphon', 'rifleman', 'rifleman', 'rifleman', 'rifleman', 'priest', 'sorceress'] },
      ],
      quests: [
        { id: 't_lion', kind: 'zone', zone: 'zone_lionhold', title: '攻破狮心堡', detail: '摧毁叛王的兵营与城堡，西北援兵就此断绝' },
        { id: 't_orc', kind: 'destroyAll', title: '踏平兽人王庭', detail: '摧毁两王剩余的全部建筑', target: { tileX: 74, tileY: 10 } },
      ],
    },
    rivers: [{ x1: 0, y1: 42, x2: 84, y2: 42, width: 2.3 }],
    bridges: [
      { tileX: 12, tileY: 39, w: 6, h: 6 },
      { tileX: 38, tileY: 39, w: 6, h: 6 },
      { tileX: 64, tileY: 39, w: 6, h: 6 },
    ],
    forestClusters: [
      { tileX: 30, tileY: 80, rx: 6, ry: 3, density: 0.72 },
      { tileX: 56, tileY: 80, rx: 6, ry: 3, density: 0.72 },
      { tileX: 4, tileY: 70, rx: 3, ry: 7, density: 0.72 },
      { tileX: 80, tileY: 70, rx: 3, ry: 7, density: 0.72 },
      { tileX: 41, tileY: 12, rx: 5, ry: 7, density: 0.7 },
      { tileX: 26, tileY: 32, rx: 5, ry: 4, density: 0.62 },
      { tileX: 56, tileY: 32, rx: 5, ry: 4, density: 0.62 },
      { tileX: 66, tileY: 18, rx: 3, ry: 5, density: 0.7 },
      { tileX: 80, tileY: 22, rx: 3, ry: 5, density: 0.72 },
      { tileX: 24, tileY: 48, rx: 4, ry: 3, density: 0.6 },
      { tileX: 58, tileY: 48, rx: 4, ry: 3, density: 0.6 },
    ],
    rewards: {
      crownGold: 2400,
      stone: 1400,
      starEssence: 420,
      heroXp: 1800,
      guaranteedRarity: 'legendary',
    },
  },
  {
    id: 'exp_9_dragonspine',
    act: 3,
    atmosphere: 'dawn',
    biome: 'winter',
    name: '第九章：龙脊护送',
    subtitle: '战力推荐 900 · 护送辎重',
    description: '王冠与军饷要送往龙脊关。没有主城，只有一辆辎重车和你的护卫：车只在部队身边时前进，沿途山林里埋伏着兽人。护送它穿过雪岭与冰河，攻破关口守军。',
    storyIntro: '王冠与军饷必须送到龙脊关。<br>车队只在你的部队身边前进——一步也别离开它。',
    width: 80,
    height: 80,
    mode: 'expedition',
    expeditionIndex: 9,
    recommendedPower: 900,
    enemyFaction: 'orc',
    enemyHeroOrder: ['blademaster', 'farseer'],
    defaultDifficulty: 'normal',
    playerStart: { tileX: 4, tileY: 73 },
    enemyStart: { tileX: 71, tileY: 8 },
    goldMines: [
      { tileX: 6, tileY: 62, gold: 8000 },
      { tileX: 62, tileY: 66, gold: 9000, campId: 'e9_se' },
    ],
    fountains: [{ tileX: 26, tileY: 44 }, { tileX: 50, tileY: 30 }],
    shops: [{ tileX: 16, tileY: 58 }],
    creepCamps: [
      { id: 'e9_w', tier: 'easy', tileX: 10, tileY: 66, units: ['gnoll_scout', 'gnoll_scout', 'gnoll_poacher'], dropRarity: 'uncommon' },
      { id: 'e9_se', tier: 'medium', tileX: 60, tileY: 62, units: ['ogre_warrior', 'gnoll_poacher', 'gnoll_poacher'], dropRarity: 'rare' },
      { id: 'e9_n', tier: 'hard', tileX: 30, tileY: 12, units: ['granite_golem', 'forest_drake'], dropRarity: 'epic' },
    ],
    storyZones: [
      {
        id: 'zone_icepost',
        name: '雪岭哨站',
        tileX: 11,
        tileY: 33,
        guardRadiusTiles: 6,
        faction: 'orc',
        units: ['grunt', 'grunt', 'grunt', 'headhunter', 'headhunter', 'shaman'],
        buildings: [{ defId: 'watch_tower', tileX: 8, tileY: 30 }],
        rescue: { units: ['ranged', 'ranged', 'caster'], gold: 200, line: '哨站的弓手们，随车队北上！' },
      },
      {
        id: 'zone_pass',
        name: '龙脊关',
        tileX: 67,
        tileY: 12,
        guardRadiusTiles: 8,
        faction: 'orc',
        units: ['grunt', 'grunt', 'grunt', 'grunt', 'headhunter', 'headhunter', 'headhunter', 'shaman', 'raider', 'raider'],
        buildings: [
          { defId: 'watch_tower', tileX: 64, tileY: 16 },
          { defId: 'watch_tower', tileX: 70, tileY: 14 },
          { defId: 'o_barracks', tileX: 73, tileY: 4 },
        ],
        dropItemId: 'ring_prot_2',
      },
    ],
    rules: {
      heroStart: { escort: ['melee', 'melee', 'melee', 'heavy', 'ranged', 'ranged', 'ranged', 'caster'] },
      protagonist: true,
      noEnemyBase: true,
      gates: [
        { tileX: 36, tileY: 62, name: '东侧雪林' },
        { tileX: 6, tileY: 46, name: '西侧山口' },
        { tileX: 24, tileY: 16, name: '北岭' },
        { tileX: 46, tileY: 9, name: '冰河上游' },
        { tileX: 73, tileY: 44, name: '东岭' },
      ],
      escort: {
        unitId: 'royal_wagon',
        guardTiles: 7,
        path: [
          { tileX: 9, tileY: 71 },
          { tileX: 20, tileY: 64 },
          { tileX: 28, tileY: 52 },
          { tileX: 22, tileY: 40 },
          { tileX: 30, tileY: 30 },
          { tileX: 44, tileY: 26 },
          { tileX: 56, tileY: 34 },
          { tileX: 60, tileY: 27 },
          { tileX: 66, tileY: 18 },
          { tileX: 70, tileY: 10 },
        ],
        halts: [
          {
            waypoint: 3,
            seconds: 50,
            label: '🔧 车轴在冰坡上冻裂了！工匠抢修 50 秒——守住车队',
            doneLabel: '▶ 车轴修好了，车队继续上山！',
          },
          {
            waypoint: 7,
            zoneId: 'zone_pass',
            label: '🚩 车队停在关前——先攻破龙脊关守军，车才能通过',
            doneLabel: '▶ 关口已破！车队驶向龙脊关',
          },
        ],
        ambushes: [
          { waypoint: 1, gate: 0, units: ['grunt', 'grunt', 'headhunter', 'headhunter'], label: '⚠️ 伏兵！东侧雪林杀出一队兽人' },
          { waypoint: 2, gate: 1, units: ['raider', 'raider', 'grunt', 'grunt', 'headhunter'], label: '⚠️ 狼骑从西侧山口冲向车队！' },
          { waypoint: 3, gate: 2, units: ['grunt', 'grunt', 'grunt', 'headhunter', 'headhunter', 'shaman'], label: '⚠️ 北岭伏兵来袭！' },
          { waypoint: 3, gate: 1, delay: 26, units: ['raider', 'raider', 'raider', 'headhunter', 'headhunter'], label: '⚠️ 狼骑趁车队修理从西侧山口杀到！' },
          { waypoint: 5, gate: 3, units: ['wind_rider', 'wind_rider', 'headhunter', 'headhunter', 'grunt'], label: '⚠️ 双足飞龙从冰河上游扑来！' },
          { waypoint: 6, gate: 4, units: ['raider', 'raider', 'grunt', 'grunt', 'witch_doctor'], label: '⚠️ 东岭的兽人截断了山路！' },
          { waypoint: 7, gate: 4, delay: 6, heroLevel: 4, units: ['blademaster', 'grunt', 'grunt', 'headhunter', 'headhunter'], label: '⚠️ 剑圣绕过东岭，亲自来劫车了！' },
        ],
        reinforce: [
          { waypoint: 2, units: ['melee', 'melee', 'ranged'], label: '🎺 山民义勇军赶来助阵' },
          { waypoint: 4, units: ['heavy', 'heavy', 'caster', 'ranged'], label: '🎺 王都骑士前来接应' },
          { waypoint: 6, units: ['melee', 'melee', 'heavy', 'ranged', 'ranged', 'caster'], label: '🎺 关外驻军赶来会合' },
        ],
      },
      quests: [
        { id: 'd_escort', kind: 'escort', title: '护送辎重车到龙脊关', detail: '车只在部队身边前进，遇敌会停下——先清掉围攻的敌人' },
        { id: 'd_post', kind: 'zone', zone: 'zone_icepost', title: '（可选）解救雪岭哨站', detail: '哨站的弓手与萨满会加入护卫' },
        { id: 'd_pass', kind: 'zone', zone: 'zone_pass', title: '攻破龙脊关守军', detail: '车队会停在关前等你——先击退来劫车的剑圣，再挥师攻关' },
      ],
    },
    rivers: [{ x1: 37, y1: 0, x2: 40, y2: 50, width: 2 }],
    bridges: [{ tileX: 36, tileY: 25, w: 6, h: 6 }],
    forestClusters: [
      { tileX: 2, tileY: 58, rx: 3, ry: 5, density: 0.74 },
      { tileX: 22, tileY: 77, rx: 7, ry: 2, density: 0.72 },
      { tileX: 44, tileY: 72, rx: 6, ry: 4, density: 0.7 },
      { tileX: 36, tileY: 48, rx: 3, ry: 4, density: 0.7 },
      { tileX: 4, tileY: 18, rx: 4, ry: 6, density: 0.74 },
      { tileX: 50, tileY: 50, rx: 6, ry: 5, density: 0.7 },
      { tileX: 66, tileY: 56, rx: 5, ry: 4, density: 0.7 },
      { tileX: 77, tileY: 28, rx: 2, ry: 6, density: 0.74 },
      { tileX: 55, tileY: 15, rx: 4, ry: 3, density: 0.7 },
      { tileX: 26, tileY: 5, rx: 6, ry: 3, density: 0.7 },
      { tileX: 16, tileY: 50, rx: 3, ry: 3, density: 0.66 },
      { tileX: 62, tileY: 40, rx: 3, ry: 3, density: 0.66 },
    ],
    rewards: {
      crownGold: 2600,
      stone: 1600,
      starEssence: 460,
      heroXp: 2100,
      guaranteedRarity: 'legendary',
    },
  },
  {
    id: 'exp_10_dragonlair',
    act: 3,
    atmosphere: 'inferno',
    name: '第十章：焚天龙巢',
    subtitle: '战力推荐 1000 · 屠龙',
    description: '远古巨龙「焚天者」盘踞在北方龙巢，兽人龙祭司在东南为它供奉。发展大军，摧毁龙祭坛削弱它的供奉者，再北上屠龙——当心它降下的火雨。',
    storyIntro: '焚天者醒了。<br>集结你的大军，北上屠龙——看见红圈，立刻散开！',
    width: 84,
    height: 84,
    mode: 'expedition',
    expeditionIndex: 10,
    recommendedPower: 1000,
    enemyFaction: 'orc',
    enemyHeroOrder: ['farseer', 'blademaster'],
    defaultDifficulty: 'normal',
    playerStart: { tileX: 8, tileY: 72 },
    enemyStart: { tileX: 73, tileY: 70 },
    goldMines: [
      { tileX: 3, tileY: 78, gold: 16000 },
      { tileX: 79, tileY: 76, gold: 16000 },
      { tileX: 22, tileY: 56, gold: 12000 },
      { tileX: 58, tileY: 54, gold: 12000, campId: 'e10_e' },
      { tileX: 12, tileY: 30, gold: 12000, campId: 'e10_nw' },
      { tileX: 70, tileY: 30, gold: 12000, campId: 'e10_ne' },
    ],
    fountains: [{ tileX: 40, tileY: 52 }],
    shops: [{ tileX: 26, tileY: 66 }, { tileX: 56, tileY: 66 }],
    creepCamps: [
      { id: 'e10_g', tier: 'easy', tileX: 20, tileY: 74, units: ['gnoll_scout', 'gnoll_scout', 'gnoll_poacher'], dropRarity: 'uncommon' },
      { id: 'e10_e', tier: 'medium', tileX: 56, tileY: 58, units: ['centaur_raider', 'centaur_raider', 'gnoll_poacher'], dropRarity: 'rare' },
      { id: 'e10_nw', tier: 'hard', tileX: 14, tileY: 34, units: ['forest_drake', 'ogre_warrior', 'ogre_warrior'], dropRarity: 'epic' },
      { id: 'e10_ne', tier: 'hard', tileX: 68, tileY: 34, units: ['granite_golem', 'forest_drake'], dropRarity: 'epic' },
    ],
    storyZones: [
      {
        id: 'zone_lair',
        name: '焚天龙巢',
        tileX: 42,
        tileY: 13,
        guardRadiusTiles: 10,
        faction: 'orc',
        units: ['elder_dragon', 'dragon_whelp', 'dragon_whelp'],
      },
      {
        id: 'zone_altar',
        name: '龙祭坛',
        tileX: 42,
        tileY: 36,
        guardRadiusTiles: 7,
        faction: 'orc',
        units: ['farseer', 'grunt', 'grunt', 'grunt', 'witch_doctor', 'witch_doctor', 'shaman', 'headhunter', 'headhunter'],
        buildings: [
          { defId: 'altar_storms', tileX: 41, tileY: 33 },
          { defId: 'watch_tower', tileX: 37, tileY: 37 },
          { defId: 'watch_tower', tileX: 46, tileY: 37 },
        ],
        dropItemId: 'ring_prot_2',
      },
    ],
    rules: {
      protagonist: true,
      aiFirstAttackSec: 480,
      gates: [{ tileX: 42, tileY: 22, name: '龙巢' }],
      waves: [
        { at: 420, gate: 0, fromZone: 'zone_altar', units: ['dragon_whelp', 'dragon_whelp'], label: '⚠️ 雏龙飞出龙巢袭扰！' },
        { at: 720, gate: 0, fromZone: 'zone_altar', units: ['dragon_whelp', 'dragon_whelp', 'dragon_whelp'], label: '⚠️ 雏龙群扑向你的主城！' },
        { at: 1020, gate: 0, fromZone: 'zone_altar', units: ['dragon_whelp', 'dragon_whelp', 'dragon_whelp', 'dragon_whelp'], label: '⚠️ 龙巢倾巢而出！' },
      ],
      boss: {
        defId: 'elder_dragon',
        killToWin: true,
        phases: [0.7, 0.4],
        summon: ['dragon_whelp', 'dragon_whelp', 'dragon_whelp'],
        strikeEvery: 11,
        strikeDamage: 170,
        strikeRadius: 84,
        strikeDelay: 1.9,
      },
      quests: [
        { id: 'l_altar', kind: 'zone', zone: 'zone_altar', title: '摧毁龙祭坛', detail: '祭坛倒下，雏龙就不再飞来袭扰主城' },
        { id: 'l_dragon', kind: 'boss', zone: 'zone_lair', title: '屠灭远古巨龙', detail: '血量降到七成、四成时它会召唤雏龙；看见地上红圈立刻把部队移开' },
      ],
    },
    groundPatches: [
      { tileX: 42, tileY: 13, r: 8, tile: 'blight' },
      { tileX: 42, tileY: 13, r: 4, tile: 'stone' },
      { tileX: 42, tileY: 36, r: 4, tile: 'stone' },
      { tileX: 30, tileY: 18, r: 3, tile: 'blight' },
      { tileX: 55, tileY: 20, r: 3, tile: 'blight' },
    ],
    rivers: [{ x1: 0, y1: 46, x2: 84, y2: 42, width: 2.2 }],
    bridges: [
      { tileX: 14, tileY: 42, w: 6, h: 6 },
      { tileX: 39, tileY: 41, w: 6, h: 6 },
      { tileX: 64, tileY: 40, w: 6, h: 6 },
    ],
    forestClusters: [
      { tileX: 4, tileY: 60, rx: 4, ry: 6, density: 0.72 },
      { tileX: 30, tileY: 80, rx: 8, ry: 3, density: 0.7 },
      { tileX: 80, tileY: 58, rx: 3, ry: 6, density: 0.72 },
      { tileX: 54, tileY: 80, rx: 6, ry: 3, density: 0.7 },
      { tileX: 6, tileY: 10, rx: 5, ry: 6, density: 0.66 },
      { tileX: 78, tileY: 10, rx: 5, ry: 6, density: 0.66 },
      { tileX: 26, tileY: 26, rx: 4, ry: 3, density: 0.6 },
      { tileX: 60, tileY: 26, rx: 4, ry: 3, density: 0.6 },
      { tileX: 36, tileY: 62, rx: 3, ry: 3, density: 0.66 },
    ],
    rewards: {
      crownGold: 3000,
      stone: 1900,
      starEssence: 540,
      heroXp: 2500,
      guaranteedRarity: 'legendary',
    },
  },
];

export const ALL_MAPS: MapDef[] = [...EXPEDITION_MAPS, ...SKIRMISH_MAPS];

export function getMapById(id: string): MapDef {
  return ALL_MAPS.find((m) => m.id === id) ?? SKIRMISH_MAPS[0];
}
