export type FactionId = 'human' | 'orc';
export type ProtagonistClassId = 'paladin' | 'blademaster' | 'archmage';
export type TeamId = 0 | 1 | 2 | 3; // 0=Player, 1=Enemy/Warlord, 2=Neutral Creeps, 3=Neutral Passive
export type Difficulty = 'easy' | 'normal' | 'hard';
export type GameMode = 'expedition' | 'skirmish';

export type AttackType = 'normal' | 'pierce' | 'siege' | 'magic' | 'hero' | 'chaos';
export type ArmorType = 'unarmored' | 'light' | 'medium' | 'heavy' | 'fortified' | 'hero';
export type HeroPrimaryAttr = 'str' | 'agi' | 'int';
export type AbilityTargetType = 'none' | 'unit' | 'ally' | 'enemy' | 'point' | 'passive';
export type ItemRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export type GearSlot = 'weapon' | 'armor' | 'accessory';
export type TileType = 'grass' | 'dirt' | 'stone' | 'water' | 'bridge' | 'forest' | 'blight';

export interface Vec2 {
  x: number;
  y: number;
}

export interface AbilityDef {
  id: string;
  name: string;
  icon: string;
  hotkey: 'Q' | 'E' | 'R' | 'F';
  description: string;
  targetType: AbilityTargetType;
  isUltimate?: boolean;
  maxLevel: number;
  manaCost: number[];
  cooldown: number[];
  range: number;
  radius?: number;
  values: number[];
  secondaryValues?: number[];
  duration?: number[];
}

export interface UnitDef {
  id: string;
  faction: FactionId | 'neutral';
  name: string;
  title?: string;
  role: string;
  hotkey?: string;
  isWorker?: boolean;
  isNonCombatant?: boolean;
  isHero?: boolean;
  primaryAttr?: HeroPrimaryAttr;
  baseStr?: number;
  baseAgi?: number;
  baseInt?: number;
  strPerLevel?: number;
  agiPerLevel?: number;
  intPerLevel?: number;
  isFlying?: boolean;
  isMechanical?: boolean;
  isSummon?: boolean;
  isCaster?: boolean;
  autoCastAbility?: string;
  costGold: number;
  costLumber: number;
  foodCost: number;
  buildTime: number;
  maxHp: number;
  maxMana: number;
  hpRegen: number;
  manaRegen: number;
  attackMin: number;
  attackMax: number;
  attackCooldown: number;
  attackRange: number;
  attackType: AttackType;
  armor: number;
  armorType: ArmorType;
  moveSpeed: number;
  sightRange: number;
  radius: number;
  projectileType?: 'arrow' | 'bullet' | 'fireball' | 'frostbolt' | 'boulder' | 'spear' | 'lightning' | 'holy' | 'axe' | 'venom';
  splashRadius?: number;
  abilities?: string[];
  requiresTier?: 1 | 2 | 3;
  requiresBuilding?: string;
  xpBounty: number;
  goldBounty: number;
  spriteKey: string;
}

export interface BuildingDef {
  id: string;
  faction: FactionId | 'neutral';
  name: string;
  description: string;
  hotkey?: string;
  costGold: number;
  costLumber: number;
  buildTime: number;
  maxHp: number;
  armor: number;
  armorType: ArmorType;
  sightRange: number;
  tileW: number;
  tileH: number;
  foodProvided?: number;
  isTownHall?: boolean;
  townHallTier?: 1 | 2 | 3;
  upgradesTo?: string;
  upgradeGold?: number;
  upgradeLumber?: number;
  upgradeTime?: number;
  isDropOff?: boolean;
  isGoldMine?: boolean;
  isShop?: boolean;
  isFountain?: boolean;
  isAltar?: boolean;
  isWall?: boolean;
  isCapturableOutpost?: boolean;
  isCityKeep?: boolean;
  attackMin?: number;
  attackMax?: number;
  attackCooldown?: number;
  attackRange?: number;
  attackType?: AttackType;
  projectileType?: 'arrow' | 'fireball' | 'spear' | 'holy';
  trains?: string[];
  researches?: string[];
  requiresTier?: 1 | 2 | 3;
  requiresBuilding?: string;
  spriteKey: string;
}

export interface UpgradeDef {
  id: string;
  faction: FactionId;
  name: string;
  description: string;
  hotkey: string;
  icon: string;
  maxLevel: number;
  costGold: number[];
  costLumber: number[];
  researchTime: number[];
  requiresTier: (1 | 2 | 3)[];
  effectType: 'attack' | 'armor' | 'rangedRange' | 'casterMana' | 'towerPower';
  valuePerLevel: number;
}

export interface ItemBonus {
  attack?: number;
  armor?: number;
  maxHp?: number;
  maxMana?: number;
  str?: number;
  agi?: number;
  int?: number;
  moveSpeed?: number;
  attackSpeed?: number;
  lifesteal?: number;
  hpRegen?: number;
  manaRegen?: number;
}

export interface ItemDef {
  id: string;
  name: string;
  rarity: ItemRarity;
  category: 'consumable' | 'equipment';
  slot?: GearSlot;
  icon: string;
  description: string;
  goldCost: number;
  charges?: number;
  bonuses: ItemBonus;
  activeEffect?: 'heal_hp' | 'heal_mana' | 'town_portal' | 'scroll_heal' | 'scroll_speed';
  activeValue?: number;
  cooldown?: number;
}

export interface InventoryItem {
  instanceId: string;
  defId: string;
  charges: number;
  cooldownRemaining: number;
}

export interface GroundItem {
  id: string;
  defId: string;
  x: number;
  y: number;
  spawnTime: number;
}

export interface BuffState {
  id: string;
  name: string;
  duration: number;
  maxDuration: number;
  attackSpeedMult?: number;
  moveSpeedMult?: number;
  armorBonus?: number;
  attackBonus?: number;
  invulnerable?: boolean;
  invisible?: boolean;
  backstabBonus?: number;
  slowMult?: number;
  stunned?: boolean;
  ensnared?: boolean;
  bladestorm?: boolean;
  damagePerSec?: number;
  healPerSec?: number;
  sourceTeam?: TeamId;
}

export type OrderType =
  | 'idle'
  | 'move'
  | 'attackMove'
  | 'attackUnit'
  | 'attackBuilding'
  | 'attackAreaTargets'
  | 'hold'
  | 'patrol'
  | 'gatherGold'
  | 'gatherLumber'
  | 'returnResource'
  | 'build'
  | 'repair'
  | 'castAbility'
  | 'pickupItem'
  | 'shop';

export interface UnitOrder {
  type: OrderType;
  targetX?: number;
  targetY?: number;
  targetEntityId?: string;
  targetTreeId?: string;
  targetItemId?: string;
  buildDefId?: string;
  abilityId?: string;
  patrolStartX?: number;
  patrolStartY?: number;
  priorityTargetIds?: string[];
  /** Re-path attempts after arriving short of the target (partial paths) */
  retries?: number;
}

export interface UnitEntity {
  id: string;
  defId: string;
  team: TeamId;
  faction: FactionId | 'neutral';
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  hp: number;
  maxHp: number;
  mana: number;
  maxMana: number;
  attackCooldown: number;
  animTimer: number;
  attackAnimTimer: number;
  order: UnitOrder;
  /** Shift-queued follow-up waypoints (move / attack-move chain). */
  orderQueue?: UnitOrder[];
  /** Set while an attack-move detours to engage; the march path is rebuilt afterwards */
  chasing?: boolean;
  path: Vec2[];
  pathIndex: number;
  repathTimer: number;
  /** Anti-stall bookkeeping for path following (waypoint index, best distance, time without progress). */
  stallIdx?: number;
  stallBest?: number;
  stallT?: number;
  stallSide?: number;
  carryType?: 'gold' | 'lumber';
  carryAmount: number;
  harvestTimer: number;
  homeMineId?: string;
  // Hero & Protagonist progression
  isHero: boolean;
  isProtagonist?: boolean;
  heroLevel: number;
  heroLevelCap: number;
  heroXp: number;
  heroXpToNext: number;
  skillPoints: number;
  abilityLevels: Record<string, number>;
  abilityCooldowns: Record<string, number>;
  inventory: (InventoryItem | null)[];
  metaBonus?: ItemBonus;
  // Summon / Illusion
  summonLifetime?: number;
  isIllusion?: boolean;
  // Creep camp / Campaign garrison zone leashing
  campId?: string;
  zoneId?: string;
  /** Spawned by a chapter wave: marches on the player, outside the enemy AI's control. */
  waveUnit?: boolean;
  /** Moved by chapter script only (escort wagon): ignores player orders */
  scripted?: boolean;
  /** Per-unit base HP multiplier (difficulty-scaled bosses) */
  hpScale?: number;
  /** Escort chapters: false once the player gives this unit its own orders (undefined = guards the wagon) */
  escortFollow?: boolean;
  /** Enemy raider sent to take and hold this shrine */
  holdShrine?: string;
  guardX?: number;
  guardY?: number;
  zoneRadius?: number;
  // Combat & Buffs
  buffs: BuffState[];
  lastHitTime: number;
  alive: boolean;
  corpseTimer: number;
}

export interface TrainQueueItem {
  kind: 'unit' | 'upgrade' | 'reviveHero' | 'tierUpgrade';
  defId: string;
  remaining: number;
  total: number;
  costGold: number;
  costLumber: number;
  heroUnitId?: string;
}

export interface BuildingEntity {
  id: string;
  defId: string;
  team: TeamId;
  faction: FactionId | 'neutral';
  tileX: number;
  tileY: number;
  tileW: number;
  tileH: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  completed: boolean;
  buildProgress: number;
  attackCooldown: number;
  rallyX: number;
  rallyY: number;
  /** True once the player placed the rally point by hand (workers then gather what it marks). */
  rallySet?: boolean;
  queue: TrainQueueItem[];
  goldRemaining?: number;
  zoneId?: string;
  alive: boolean;
  lastHitTime: number;
}

export interface TreeNode {
  id: string;
  tileX: number;
  tileY: number;
  x: number;
  y: number;
  lumber: number;
  maxLumber: number;
  variant: number;
  alive: boolean;
}

export interface Projectile {
  id: string;
  type: NonNullable<UnitDef['projectileType']>;
  team: TeamId;
  sourceId: string;
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  targetId?: string;
  speed: number;
  damage: number;
  attackType: AttackType;
  splashRadius: number;
  arcHeight: number;
  progress: number;
  onHitSlow?: number;
  alive: boolean;
}

export interface AreaEffect {
  id: string;
  kind: 'blizzard' | 'earthquake' | 'healing_ward' | 'farsight' | 'dragonfire';
  team: TeamId;
  sourceId: string;
  x: number;
  y: number;
  radius: number;
  duration: number;
  maxDuration: number;
  tickTimer: number;
  tickInterval: number;
  damagePerTick: number;
  healPerTick: number;
  slowMult?: number;
  buildingMult?: number;
}

export interface VfxParticle {
  id: string;
  kind: 'slash' | 'ring' | 'spark' | 'text' | 'bolt' | 'move_ping' | 'attack_ping' | 'heal' | 'levelup' | 'explosion' | 'ice' | 'smoke' | 'gold' | 'target_lock';
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  vx?: number;
  vy?: number;
  color: string;
  size: number;
  text?: string;
  age: number;
  maxAge: number;
  /** Entity a damage number belongs to, so rapid hits merge into one running total. */
  ownerId?: string;
  sum?: number;
}

export interface CreepCampDef {
  id: string;
  tier: 'easy' | 'medium' | 'hard';
  tileX: number;
  tileY: number;
  units: string[];
  dropRarity: ItemRarity;
}

export interface CampaignZoneDef {
  id: string;
  name: string;
  tileX: number;
  tileY: number;
  guardRadiusTiles: number;
  units: string[];
  dropItemId?: string;
  buildings?: { defId: string; tileX: number; tileY: number }[];
  /** Garrison faction (default orc). */
  faction?: FactionId;
  /** Freed (every guard and building gone): reinforcements join the player here. */
  rescue?: ZoneRescue;
}

/** Unit roles, mapped to the player's faction when a rescued zone hands over reinforcements. */
export type UnitRole = 'worker' | 'melee' | 'ranged' | 'caster' | 'heavy' | 'flyer';

export interface ZoneRescue {
  units?: UnitRole[];
  /** A completed town hall for the player at this tile, with `workers` gathering around it. */
  hall?: { tileX: number; tileY: number };
  workers?: number;
  gold?: number;
  lumber?: number;
  /** Spoken by the protagonist when the zone is freed. */
  line?: string;
}

/** A timed raid: `units` appear at `gates[gate]` at game time `at` and march on the player. */
export interface ChapterWave {
  at: number;
  gate: number;
  units: string[];
  /** Sent only while this story zone still has a building standing (its camp feeds the raids). */
  fromZone?: string;
  /** Enemy heroes in the wave start at this level. */
  heroLevel?: number;
  /** Alert text; default names the gate's direction. */
  label?: string;
}

export interface ChapterQuest {
  id: string;
  title: string;
  detail: string;
  /** zone: that story zone is cleared · survive: the hold-out timer ran out · hall: the player owns a town hall ·
   *  destroyAll: no enemy building stands. */
  kind: 'zone' | 'survive' | 'hall' | 'destroyAll' | 'escort' | 'boss' | 'shrines';
  zone?: string;
  target?: { tileX: number; tileY: number };
}

/** Story rules for campaign chapters beyond "destroy every enemy building". */
export interface ChapterRules {
  /** Victory once this much game time has passed (destroying every enemy building also wins). */
  surviveSeconds?: number;
  gates?: { tileX: number; tileY: number; name: string }[];
  waves?: ChapterWave[];
  /** No town hall at the start: the protagonist and an escort set out alone. */
  heroStart?: { escort: UnitRole[] };
  /** The chosen protagonist fights in this chapter (always with heroStart); losing them loses the chapter. */
  protagonist?: boolean;
  /** Extra completed towers (the player's faction tower) and units at the start. */
  playerTowers?: { tileX: number; tileY: number }[];
  startUnits?: UnitRole[];
  /** The enemy has no regular AI base: only story zones and waves. */
  noEnemyBase?: boolean;
  /** The enemy AI sends no attack before this (seconds). */
  aiFirstAttackSec?: number;
  quests?: ChapterQuest[];
  /** Escort: a scripted wagon rolls along the path while the player's troops guard it. */
  escort?: EscortRules;
  /** A world boss: phases summon adds, and it calls down telegraphed fire strikes. */
  boss?: BossRules;
  /** Capture-and-hold: held shrines score points; first side to the target wins. */
  shrines?: ShrineRules;
}

export interface ShrineRules {
  /** Shrine sites (top-left tile of a 2×2 altar) */
  points: { id: string; tileX: number; tileY: number; name: string }[];
  /** Capture radius in tiles (default 4) */
  radiusTiles?: number;
  /** Seconds for one squad to take a neutral shrine (an owned one takes twice as long). Default 8 */
  captureSeconds?: number;
  /** Points to win; every held shrine earns 1 point a second (holding all of them earns double) */
  scoreToWin: number;
  /** The chapter is lost when the enemy reaches this (default scoreToWin) */
  enemyScoreToWin?: number;
  /** Shrines the enemy holds at the start */
  enemyHeld?: string[];
  /** Raiding parties: from `from` seconds, every `every` seconds a wave leaves a gate for a shrine the enemy lacks */
  raids?: { from: number; every: number; units: string[]; gates: number[]; label?: string; grow?: number }[];
}

export interface ShrineState {
  id: string;
  name: string;
  x: number;
  y: number;
  /** -1 neutral, else the holding team */
  owner: -1 | 0 | 1;
  /** -1 (enemy) … +1 (player) */
  progress: number;
  contested: boolean;
}

export interface EscortRules {
  unitId: string;
  /** Waypoints; the wagon starts on the first and wins the chapter on reaching the last */
  path: { tileX: number; tileY: number }[];
  /** A player unit must be this close for the wagon to roll (default 7 tiles) */
  guardTiles?: number;
  /** Enemy forces strike when the wagon reaches a waypoint */
  ambushes?: { waypoint: number; gate: number; units: string[]; label?: string; heroLevel?: number; delay?: number }[];
  /** Reinforcements join at a waypoint */
  reinforce?: { waypoint: number; units: UnitRole[]; label?: string }[];
  /** The wagon stops at a waypoint: for a repair countdown and/or until a story zone ahead is cleared */
  halts?: { waypoint: number; seconds?: number; zoneId?: string; label: string; doneLabel?: string }[];
}

export interface BossRules {
  defId: string;
  /** Killing the boss wins the chapter */
  killToWin?: boolean;
  /** HP fractions where a new phase starts (descending), each summoning `summon` */
  phases?: number[];
  summon?: string[];
  /** Seconds between fire strikes while engaged (shortens each phase) */
  strikeEvery?: number;
  strikeDamage?: number;
  strikeRadius?: number;
  /** Telegraph time before a strike lands */
  strikeDelay?: number;
}

export interface CampaignQuestStep {
  id: string;
  title: string;
  detail: string;
  hint: string;
  targetTileX?: number;
  targetTileY?: number;
  completed: boolean;
  progressText?: string;
}

export interface MapDef {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  storyIntro?: string;
  width: number;
  height: number;
  mode: GameMode;
  isStoryTutorial?: boolean;
  expeditionIndex?: number;
  recommendedPower?: number;
  enemyFaction: FactionId;
  /** Story chapters: the enemy AI summons its heroes in this order (the chapter's named foe first). */
  enemyHeroOrder?: string[];
  defaultDifficulty: Difficulty;
  playerStart: { tileX: number; tileY: number };
  enemyStart: { tileX: number; tileY: number };
  outpostCaptureTile?: { tileX: number; tileY: number };
  goldMines: { tileX: number; tileY: number; gold: number; campId?: string }[];
  fountains: { tileX: number; tileY: number }[];
  shops: { tileX: number; tileY: number }[];
  creepCamps: CreepCampDef[];
  storyZones?: CampaignZoneDef[];
  wallSegments?: { tileX: number; tileY: number }[];
  rivers: { x1: number; y1: number; x2: number; y2: number; width: number }[];
  bridges: { tileX: number; tileY: number; w: number; h: number }[];
  forestClusters: { tileX: number; tileY: number; rx: number; ry: number; density: number }[];
  /** Round patches of a ground type painted over the base terrain (plazas, scorched rock) */
  groundPatches?: { tileX: number; tileY: number; r: number; tile: 'stone' | 'dirt' | 'blight' }[];
  /** Lighting mood for the battle scene (default: clear day). */
  atmosphere?: 'day' | 'dawn' | 'golden' | 'dusk' | 'holy' | 'storm' | 'frost' | 'harvest' | 'night' | 'inferno';
  /** Ground cover: green meadows (default), snow with frozen rivers and snowfall, or autumn leaves. */
  biome?: 'temperate' | 'winter' | 'autumn';
  /** Campaign act (world map page); default 1. */
  act?: 1 | 2 | 3;
  rules?: ChapterRules;
  rewards?: {
    crownGold: number;
    stone: number;
    starEssence: number;
    heroXp: number;
    guaranteedRarity: ItemRarity;
  };
}

export interface TeamState {
  team: TeamId;
  faction: FactionId;
  gold: number;
  lumber: number;
  foodUsed: number;
  foodCap: number;
  tier: 1 | 2 | 3;
  upgrades: Record<string, number>;
  heroesTrained: number;
  deadHeroes: { unitId: string; defId: string; level: number; xp: number; inventory: (InventoryItem | null)[]; abilityLevels: Record<string, number>; skillPoints: number }[];
  stats: {
    goldGathered: number;
    lumberGathered: number;
    unitsTrained: number;
    unitsLost: number;
    enemiesKilled: number;
    creepsKilled: number;
    buildingsConstructed: number;
    heroMaxLevel: number;
  };
}

/**
 * Meta progression primarily unlocks IN-MATCH CAPS (hero level cap, skill rank cap,
 * army supply cap, tech tier cap, relic carry slots) plus modest starter logistics.
 */
export interface MetaCapUnlocks {
  heroLevelCap: number; // 5 -> 6 -> 8 -> 10
  skillRankCap: number; // 2 -> 3 (plus Lv.6 Ultimate when heroLevelCap >= 6)
  armySupplyCap: number; // 30 -> 44 -> 60 -> 80 -> 100
  techTierCap: 1 | 2 | 3; // 2 -> 3
  relicSlotCap: number; // 1 -> 2 -> 3
}

export interface MatchMetaBonuses {
  caps: MetaCapUnlocks;
  startGoldBonus: number;
  startLumberBonus: number;
  gatherSpeedMult: number;
  buildSpeedMult: number;
  unitHpMult: number;
  unitAttackMult: number;
  heroXpMult: number;
  startingHeroLevel: number;
  heroGearBonus: Record<string, ItemBonus>;
  bonusFootmen: number;
}

// ==========================================
// PERSISTENT SANCTUARY CITADEL (局外养成建造)
// ==========================================

export type CitadelBuildingId =
  | 'keep'
  | 'hero_hall'
  | 'forge'
  | 'academy'
  | 'market'
  | 'war_camp'
  | 'watchtower'
  | 'shrine';

export interface CitadelBuildingDef {
  id: CitadelBuildingId;
  name: string;
  icon: string;
  description: string;
  role: string;
  maxLevel: number;
  slotIndex: number;
  mapX: number;
  mapY: number;
  buildCostGold: number;
  buildCostStone: number;
  upgradeCostGold: number[];
  upgradeCostStone: number[];
  requireKeepLevel: number[];
  effectSummary: (level: number) => string;
}

export interface CitadelTalentDef {
  id: string;
  name: string;
  icon: string;
  branch: 'economy' | 'military' | 'hero';
  description: string;
  maxLevel: number;
  requireAcademyLevel: number;
  costGold: number[];
  costEssence: number[];
  valuePerLevel: number;
  unitLabel: string;
}

export interface ForgeGearInstance {
  uid: string;
  name: string;
  slot: GearSlot;
  rarity: ItemRarity;
  icon: string;
  enhanceLevel: number;
  baseBonuses: ItemBonus;
  equippedByHeroId?: string;
}

export interface HeroMetaProgress {
  heroId: string;
  faction: FactionId;
  level: number;
  xp: number;
  xpToNext: number;
  rank: number;
  battlesPlayed: number;
  totalKills: number;
}

export interface CitadelSaveState {
  version: number;
  kingdomName: string;
  selectedFaction: FactionId;
  protagonistClass: ProtagonistClassId;
  crownGold: number;
  stone: number;
  starEssence: number;
  buildings: Record<CitadelBuildingId, { built: boolean; level: number }>;
  talents: Record<string, number>;
  heroes: Record<string, HeroMetaProgress>;
  gearBag: ForgeGearInstance[];
  completedExpeditions: Record<string, { bestDifficulty: Difficulty; bestTimeSec: number; stars: number }>;
  skirmishWins: number;
  totalMatches: number;
  lastClaimTime: number;
  soundMuted: boolean;
}

export interface MatchResult {
  victory: boolean;
  defeatReason?: 'hero_died' | 'base_destroyed' | 'escort_lost' | 'shrines_lost';
  mode: GameMode;
  mapId: string;
  mapName: string;
  difficulty: Difficulty;
  durationSec: number;
  playerFaction: FactionId;
  protagonistClass?: ProtagonistClassId;
  stats: TeamState['stats'];
  rewards?: {
    crownGold: number;
    stone: number;
    starEssence: number;
    heroXp: number;
    lootGear?: ForgeGearInstance;
    stars: number;
  };
}
