import { computeFinalDamage } from '../data/armor';
import { ITEMS, NEUTRAL_BUILDINGS, rollCreepDrop } from '../data/creeps';
import { ABILITIES, BUILDINGS, FACTION_META, UNITS, UPGRADES, getHeroXpToNext } from '../data/factions';
import { neutralMetaBonuses } from '../data/citadel';
import type {
  AreaEffect,
  BuildingDef,
  BuildingEntity,
  CampaignQuestStep,
  BossRules,
  ChapterQuest,
  ChapterWave,
  EscortRules,
  ShrineRules,
  ShrineState,
  Difficulty,
  FactionId,
  GameMode,
  GroundItem,
  MapDef,
  MatchMetaBonuses,
  Projectile,
  ProtagonistClassId,
  TeamId,
  TeamState,
  TreeNode,
  UnitEntity,
  UnitOrder,
  UnitRole,
  Vec2,
  VfxParticle,
} from '../types';
import { RTSAI } from './ai';
import {
  applyBuildingDamage,
  calculateAttackDamage,
  canLearnAbility,
  computeUnitEffectiveStats,
  getUnitDef,
  grantHeroXp,
} from './combat';
import { FogOfWar, TILE_SIZE } from './fog';
import { PathGrid } from './pathfinding';

/** Workers per gold mine before extra workers are better spent on lumber. */
export const GOLD_MINE_SATURATION = 6;

/** Reinforcement roles (rescued villages, hero escorts) per faction. */
export const ROLE_UNITS: Record<FactionId, Record<UnitRole, string>> = {
  human: { worker: 'peasant', melee: 'footman', ranged: 'rifleman', caster: 'priest', heavy: 'knight', flyer: 'gryphon' },
  orc: { worker: 'peon', melee: 'grunt', ranged: 'headhunter', caster: 'shaman', heavy: 'raider', flyer: 'wind_rider' },
};

/** Chapter wave size by difficulty: share of the listed units sent (hard repeats some). */
const WAVE_SCALE: Record<Difficulty, number> = { easy: 0.65, normal: 1, hard: 1.3 };

export interface GameAlert {
  id: number;
  text: string;
  color: string;
  x?: number;
  y?: number;
  time: number;
}

export type SfxCallback = (
  event:
    | 'select'
    | 'order'
    | 'attack'
    | 'hit'
    | 'arrow'
    | 'spell'
    | 'build'
    | 'complete'
    | 'gold'
    | 'levelup'
    | 'death'
    | 'alert'
    | 'victory'
    | 'defeat'
    | 'collapse'
    | 'thunder'
    | 'deny'
    | 'gunshot'
    | 'catapult'
    | 'boom'
    | 'zap'
    | 'magic'
    | 'timber'
    | 'voice',
  /** For 'voice': "<kind>:<faction>:<select|order>", e.g. "soldier:orc:order". */
  detail?: string
) => void;

export interface RTSGameOptions {
  map: MapDef;
  mode: GameMode;
  playerFaction: FactionId;
  enemyFaction?: FactionId;
  protagonistClass?: ProtagonistClassId;
  difficulty: Difficulty;
  metaBonuses?: MatchMetaBonuses;
  onSfx?: SfxCallback;
}

/** Basic hero spells the auto-cast helper knows how to use well. */
export const HERO_AUTOCAST_SPELLS = new Set(['holy_light', 'divine_shield', 'blizzard', 'summon_elemental', 'feral_spirit', 'mirror_image', 'chain_lightning']);

export class RTSGame {
  readonly map: MapDef;
  readonly mode: GameMode;
  readonly difficulty: Difficulty;
  readonly protagonistClass: ProtagonistClassId;
  readonly metaBonuses: MatchMetaBonuses;
  readonly grid: PathGrid;
  readonly fog: FogOfWar;
  readonly ai: RTSAI;

  teams: Record<TeamId, TeamState>;
  units: UnitEntity[] = [];
  buildings: BuildingEntity[] = [];
  trees: TreeNode[] = [];
  groundItems: GroundItem[] = [];
  /** Rendered bridge decks (world units); dir = crossing direction (unit vector). */
  bridgeSpans: { x: number; y: number; dirX: number; dirY: number; length: number; width: number }[] = [];
  projectiles: Projectile[] = [];
  areaEffects: AreaEffect[] = [];
  vfx: VfxParticle[] = [];
  alerts: GameAlert[] = [];

  // Selection & Squad Control Groups
  selectedUnitIds: Set<string> = new Set();
  selectedBuildingId: string | null = null;
  activeSubgroupDefId: string | null = null;
  controlGroups: Record<number, string[]> = {};

  // Simulation time & state
  elapsedTime = 0;
  paused = false;
  gameSpeed = 1;
  matchEnded = false;
  victory = false;
  /** Where the most recent building fell (the victory camera glides to the final one). */
  lastDestroyed: { x: number; y: number; team: TeamId } | null = null;
  /** Once the enemy is down to its last few buildings they are revealed, so the final hunt doesn't drag on */
  enemyRemnants: BuildingEntity[] = [];
  private enemyPeakBuildings = 0;
  /** Player heroes cast their basic (non-ultimate) spells on their own when it clearly helps */
  heroAutoCast = false;
  private nextHeroCastCheck = new Map<string, number>();
  /** Army supply of both sides sampled every few seconds, for the match-end strength chart */
  armyHistory: { t: number; you: number; foe: number }[] = [];
  private nextArmySample = 0;
  defeatReason?: 'hero_died' | 'base_destroyed' | 'escort_lost' | 'shrines_lost';
  victoryReason?: 'survived' | 'escorted' | 'boss_slain' | 'shrines';
  lastAlertPos: { x: number; y: number } | null = null;

  // Story campaign dynamic state
  protagonistId: string | null = null;
  /**
   * Act II chapters: a fallen protagonist is carried off the field and returns after a while
   * instead of ending the campaign. Holds what the hero comes back with.
   */
  protagonistReturn: {
    at: number;
    defId: string;
    level: number;
    xp: number;
    inventory: UnitEntity['inventory'];
    abilityLevels: UnitEntity['abilityLevels'];
    skillPoints: number;
  } | null = null;
  outpostCaptured = false;
  /** Chapter rules: story zones already freed, waves already sent (count of time-sorted waves). */
  clearedZones: string[] = [];
  /** Escort chapters: the wagon, the waypoint it is heading for, and why it is (not) moving */
  escortId: string | null = null;
  escortWaypoint = 1;
  escortState: 'rolling' | 'waiting' | 'blocked' | 'halted' | 'arrived' = 'waiting';
  /** A halt in progress: repair countdown end (game time) and/or a zone that must fall first */
  escortHalt: { until: number; zoneId?: string; doneLabel?: string } | null = null;
  /** Capture-and-hold chapters: shrine states and each side's points */
  shrines: ShrineState[] = [];
  shrineScore: [number, number] = [0, 0];
  private shrineRaidAt: number[] = [];
  private shrineRaidCount: number[] = [];
  private shrineWarned = false;
  private escortPending: { at: number; gate: number; units: string[]; label?: string; heroLevel?: number }[] = [];
  /** Boss chapters: phases already triggered, time to the next fire strike, first sighting */
  bossPhase = 0;
  bossStrikeTimer = 6;
  bossSeen = false;
  wavesSent = 0;
  private chapterTimer = 0;
  storyBannerText: string | null = null;
  /** Heavy impacts (buildings collapsing) for the view to shake the camera; the view drains it. */
  impacts: { x: number; y: number; power: number }[] = [];
  private capWarningShown = false;
  private lowHpWarningTime = -20;

  private nextId = 1;
  private fogTimer = 0;
  private alertSeq = 1;
  private lastAttackAlertTime = -10;
  private stipendTimer = 0;
  /** Prologue safety net: the first blow that would kill the protagonist leaves them at 1 HP instead. */
  private protagonistSaves = 0;
  private onSfx?: SfxCallback;

  // Deterministic-friendly RNG wrapper
  private rng = Math.random;

  constructor(opts: RTSGameOptions) {
    this.map = opts.map;
    this.mode = opts.mode;
    this.difficulty = opts.difficulty;
    this.protagonistClass = opts.protagonistClass ?? 'paladin';
    this.metaBonuses = opts.mode === 'expedition' && opts.metaBonuses ? opts.metaBonuses : neutralMetaBonuses();
    this.onSfx = opts.onSfx;

    this.grid = new PathGrid(opts.map.width, opts.map.height);
    this.fog = new FogOfWar(opts.map.width, opts.map.height);

    const enemyFaction = opts.enemyFaction ?? opts.map.enemyFaction;
    this.ai = new RTSAI(1, opts.difficulty);

    const makeTeam = (team: TeamId, faction: FactionId, gold: number, lumber: number): TeamState => ({
      team,
      faction,
      gold,
      lumber,
      foodUsed: 0,
      foodCap: 0,
      tier: 1,
      upgrades: {},
      heroesTrained: 0,
      deadHeroes: [],
      stats: {
        goldGathered: 0,
        lumberGathered: 0,
        unitsTrained: 0,
        unitsLost: 0,
        enemiesKilled: 0,
        creepsKilled: 0,
        buildingsConstructed: 0,
        heroMaxLevel: 1,
      },
    });

    const pGold = (opts.map.isStoryTutorial ? 320 : 500) + this.metaBonuses.startGoldBonus;
    const pLumber = (opts.map.isStoryTutorial ? 130 : 150) + this.metaBonuses.startLumberBonus;
    const aiGold = opts.difficulty === 'hard' ? 620 : opts.difficulty === 'normal' ? 500 : 420;
    const aiLumber = opts.difficulty === 'hard' ? 200 : 150;

    this.teams = {
      0: makeTeam(0, opts.playerFaction, pGold, pLumber),
      1: makeTeam(1, enemyFaction, aiGold, aiLumber),
      2: makeTeam(2, 'orc', 0, 0),
      3: makeTeam(3, 'human', 0, 0),
    };

    this.protagonistSaves = opts.map.isStoryTutorial ? 1 : 0;
    this.initializeMap();
    this.recomputeSupply(0);
    this.recomputeSupply(1);
    this.updateFog();
  }

  get worldWidth(): number {
    return this.map.width * TILE_SIZE;
  }

  get worldHeight(): number {
    return this.map.height * TILE_SIZE;
  }

  getBuildingDef(defId: string): BuildingDef {
    return BUILDINGS[defId] ?? NEUTRAL_BUILDINGS[defId] ?? BUILDINGS.town_hall;
  }

  private genId(prefix: string): string {
    return `${prefix}_${this.nextId++}`;
  }

  private initializeMap(): void {
    const m = this.map;

    // 1. Subtle terrain base (dirt roads connecting key landmarks + stone around center)
    // All terrain maths below works on tile centres (tile t spans t..t+1, centre t+0.5), so a
    // point-symmetric map definition produces a point-symmetric grid.
    const cx = m.width / 2;
    const cy = m.height / 2;
    for (let y = 0; y < m.height; y++) {
      for (let x = 0; x < m.width; x++) {
        const dCenter = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (dCenter < 6) {
          this.grid.setTerrain(x, y, 'stone');
        } else {
          this.grid.setTerrain(x, y, 'grass');
        }
      }
    }

    // Paint dirt roads between start bases & center
    this.paintRoad(m.playerStart.tileX + 1.5, m.playerStart.tileY + 1.5, cx, cy, 2.2);
    this.paintRoad(m.enemyStart.tileX + 1.5, m.enemyStart.tileY + 1.5, cx, cy, 2.2);
    // Scorched rock, quarries and plazas painted by the map
    for (const gp of m.groundPatches ?? []) {
      for (let dy = -gp.r; dy <= gp.r; dy++) {
        for (let dx = -gp.r; dx <= gp.r; dx++) {
          const tx = gp.tileX + dx;
          const ty = gp.tileY + dy;
          if (this.grid.inBounds(tx, ty) && Math.hypot(dx, dy) <= gp.r) this.grid.setTerrain(tx, ty, gp.tile);
        }
      }
    }
    // The escort wagon's road
    const escortPath = m.rules?.escort?.path ?? [];
    for (let i = 1; i < escortPath.length; i++) {
      const a = escortPath[i - 1];
      const b = escortPath[i];
      this.paintRoad(a.tileX + 0.5, a.tileY + 0.5, b.tileX + 0.5, b.tileY + 0.5, 1.6);
    }

    // 2. Paint rivers
    for (const r of m.rivers) {
      const reach = r.width + 0.35;
      this.forTilesNearSegment(r.x1 + 0.5, r.y1 + 0.5, r.x2 + 0.5, r.y2 + 0.5, reach, (tx, ty) =>
        this.grid.setTerrain(tx, ty, 'water')
      );
    }

    // 3. Paint bridges over rivers: a ~3-tile wide deck strip running perpendicular to the
    //    nearest river, so the walkable crossing matches the rendered bridge exactly.
    this.bridgeSpans = [];
    for (const br of m.bridges) {
      const cx = br.tileX + br.w / 2;
      const cy = br.tileY + br.h / 2;
      let best = m.rivers[0];
      let bestD = Infinity;
      for (const r of m.rivers) {
        const vx = r.x2 - r.x1;
        const vy = r.y2 - r.y1;
        const len2 = vx * vx + vy * vy || 1;
        const t = Math.max(0, Math.min(1, ((cx - r.x1 - 0.5) * vx + (cy - r.y1 - 0.5) * vy) / len2));
        const d = Math.hypot(cx - (r.x1 + 0.5 + vx * t), cy - (r.y1 + 0.5 + vy * t));
        if (d < bestD) {
          bestD = d;
          best = r;
        }
      }
      if (!best) continue;
      const rl = Math.hypot(best.x2 - best.x1, best.y2 - best.y1) || 1;
      const dX = (best.x2 - best.x1) / rl;
      const dY = (best.y2 - best.y1) / rl;
      const nX = -dY;
      const nY = dX;
      const halfW = 1.6;
      let maxAcross = 0;
      const reach = Math.ceil(best.width + 4);
      for (let ty = Math.floor(cy - reach); ty <= Math.ceil(cy + reach); ty++) {
        for (let tx = Math.floor(cx - reach); tx <= Math.ceil(cx + reach); tx++) {
          if (!this.grid.inBounds(tx, ty)) continue;
          const rx = tx + 0.5 - cx;
          const ry = ty + 0.5 - cy;
          const along = rx * dX + ry * dY;
          const across = rx * nX + ry * nY;
          if (Math.abs(along) > halfW || Math.abs(across) > best.width + 3.5) continue;
          if (this.grid.getTerrain(tx, ty) === 'water') {
            this.grid.setTerrain(tx, ty, 'bridge');
            maxAcross = Math.max(maxAcross, Math.abs(across));
          }
        }
      }
      this.bridgeSpans.push({
        x: cx * TILE_SIZE,
        y: cy * TILE_SIZE,
        dirX: nX,
        dirY: nY,
        length: (maxAcross * 2 + 2.6) * TILE_SIZE,
        width: (halfW * 2 + 0.5) * TILE_SIZE,
      });
    }

    // 4. Clear safe zones around starts, gold mines, fountains, shops, creep camps
    const clearZones: { x: number; y: number; r: number }[] = [
      { x: m.playerStart.tileX + 1.5, y: m.playerStart.tileY + 1.5, r: 7 },
      { x: m.enemyStart.tileX + 1.5, y: m.enemyStart.tileY + 1.5, r: 7 },
      ...m.goldMines.map((g) => ({ x: g.tileX + 1.5, y: g.tileY + 1.5, r: 4 })),
      ...m.fountains.map((f) => ({ x: f.tileX + 1.5, y: f.tileY + 1.5, r: 4 })),
      ...m.shops.map((s) => ({ x: s.tileX + 1.5, y: s.tileY + 1.5, r: 4 })),
      ...m.creepCamps.map((c) => ({ x: c.tileX + 0.5, y: c.tileY + 0.5, r: 4 })),
      ...(m.storyZones ?? []).map((z) => ({ x: z.tileX + 0.5, y: z.tileY + 0.5, r: 6 })),
      ...(m.rules?.shrines?.points ?? []).map((p) => ({ x: p.tileX + 1, y: p.tileY + 1, r: 5 })),
    ];

    for (const g of m.rules?.gates ?? []) clearZones.push({ x: g.tileX + 0.5, y: g.tileY + 0.5, r: 3 });
    // Keep a clear corridor along the escort road so woods never block the wagon
    const nearEscortRoad = (tx: number, ty: number) => {
      const px = tx + 0.5;
      const py = ty + 0.5;
      for (let i = 1; i < escortPath.length; i++) {
        const ax = escortPath[i - 1].tileX + 0.5;
        const ay = escortPath[i - 1].tileY + 0.5;
        const bx = escortPath[i].tileX + 0.5;
        const by = escortPath[i].tileY + 0.5;
        const L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
        const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / L2));
        if (Math.hypot(px - (ax + t * (bx - ax)), py - (ay + t * (by - ay))) < 3.2) return true;
      }
      return false;
    };
    const isInClearZone = (tx: number, ty: number) =>
      clearZones.some((z) => Math.hypot(tx + 0.5 - z.x, ty + 0.5 - z.y) < z.r) || nearEscortRoad(tx, ty);

    // 5. Forest clusters (harvestable trees!). Each tile rolls a hash shared with its point-mirror
    //    tile, so mirrored cluster data grows mirrored woods; overlapping clusters use the densest.
    const W = m.width;
    const H = m.height;
    const tileRoll = (tx: number, ty: number, salt: number) => {
      const a = ty * W + tx;
      const b = (H - 1 - ty) * W + (W - 1 - tx);
      let h = (Math.min(a, b) + 1) * 374761393 + salt * 668265263;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      h ^= h >>> 16;
      return (h >>> 0) / 4294967296;
    };
    const forestDensity = new Map<number, number>();
    for (const fc of m.forestClusters) {
      for (let dy = -fc.ry; dy <= fc.ry; dy++) {
        for (let dx = -fc.rx; dx <= fc.rx; dx++) {
          const norm = (dx * dx) / (fc.rx * fc.rx + 0.1) + (dy * dy) / (fc.ry * fc.ry + 0.1);
          if (norm > 1.0) continue;
          const tx = fc.tileX + dx;
          const ty = fc.tileY + dy;
          if (!this.grid.inBounds(tx, ty)) continue;
          const key = ty * W + tx;
          forestDensity.set(key, Math.max(forestDensity.get(key) ?? 0, fc.density));
        }
      }
    }
    for (const [key, density] of [...forestDensity].sort((p, q) => p[0] - q[0])) {
      const tx = key % W;
      const ty = Math.floor(key / W);
      if (isInClearZone(tx, ty)) continue;
      const cur = this.grid.getTerrain(tx, ty);
      if (cur === 'water' || cur === 'bridge' || cur === 'forest') continue;
      if (tileRoll(tx, ty, 1) > density) continue;
      this.grid.setTerrain(tx, ty, 'forest');
      this.trees.push({
        id: this.genId('tree'),
        tileX: tx,
        tileY: ty,
        x: tx * TILE_SIZE + TILE_SIZE / 2,
        y: ty * TILE_SIZE + TILE_SIZE / 2,
        lumber: 50,
        maxLumber: 50,
        variant: Math.floor(tileRoll(tx, ty, 2) * 3),
        alive: true,
      });
    }

    // 6. Neutral structures (Gold Mines, Healing Fountains, Goblin Shops)
    for (const gm of m.goldMines) {
      const b = this.spawnBuilding('gold_mine', 3, 'neutral', gm.tileX, gm.tileY, true);
      b.goldRemaining = gm.gold;
    }
    for (const f of m.fountains) {
      this.spawnBuilding('healing_fountain', 3, 'neutral', f.tileX, f.tileY, true);
    }
    for (const s of m.shops) {
      this.spawnBuilding('goblin_shop', 3, 'neutral', s.tileX, s.tileY, true);
    }

    // 7. Neutral Creep Camps
    for (const camp of m.creepCamps) {
      // Orient the ring by the camp's bearing from the map centre so mirrored camps stand mirrored.
      const facing = Math.atan2(camp.tileY + 0.5 - m.height / 2, camp.tileX + 0.5 - m.width / 2);
      camp.units.forEach((uDefId, idx) => {
        const ang = facing + (idx / Math.max(1, camp.units.length)) * Math.PI * 2;
        const dist = idx === 0 ? 0 : 34;
        const wx = (camp.tileX + 0.5) * TILE_SIZE + Math.cos(ang) * dist;
        const wy = (camp.tileY + 0.5) * TILE_SIZE + Math.sin(ang) * dist;
        const u = this.spawnUnit(uDefId, 2, 'neutral', wx, wy);
        u.campId = camp.id;
        u.guardX = wx;
        u.guardY = wy;
      });
    }

    // 8. Spawn Player & Enemy Starting Bases OR Story Campaign Tutorial!
    if (m.isStoryTutorial) {
      this.setupStoryTutorialMap();
    } else {
      const r = m.rules;
      if (r?.heroStart) this.setupHeroStart(r.heroStart.escort);
      else this.setupStartingBase(0, m.playerStart.tileX, m.playerStart.tileY);
      const pf = this.teams[0].faction;
      for (const t of r?.playerTowers ?? []) this.spawnBuilding(FACTION_META[pf].towerId, 0, pf, t.tileX, t.tileY, true);
      (r?.startUnits ?? []).forEach((role, i) => {
        const x = (m.playerStart.tileX + 1.5) * TILE_SIZE + (i - (r!.startUnits!.length - 1) / 2) * 36;
        this.spawnUnit(ROLE_UNITS[pf][role], 0, pf, x, (m.playerStart.tileY - 1.5) * TILE_SIZE);
      });
      if (!r?.noEnemyBase) this.setupStartingBase(1, m.enemyStart.tileX, m.enemyStart.tileY);
      for (const seg of m.wallSegments ?? []) this.spawnBuilding('stone_wall', 1, 'neutral', seg.tileX, seg.tileY, true);
      this.spawnStoryZones(this.teams[1].faction);
      if (r?.escort) this.spawnEscort(r.escort);
      if (r?.shrines) this.spawnShrines(r.shrines);
      // The world boss is tougher on hard and gentler on easy
      const boss = r?.boss ? this.units.find((u) => u.defId === r.boss!.defId) : undefined;
      if (boss) {
        boss.hpScale = { easy: 0.75, normal: 1, hard: 1.2 }[this.difficulty];
        boss.maxHp = Math.round(getUnitDef(boss.defId).maxHp * boss.hpScale);
        boss.hp = boss.maxHp;
      }
      if (r?.protagonist && !r.heroStart) {
        const hall = this.buildings.find((b) => b.alive && b.team === 0);
        if (hall) this.spawnProtagonist(hall.x + 90, hall.y - 70);
      }
      this.storyBannerText = m.storyIntro ?? null;
    }
  }

  /** The chosen protagonist (losing them loses the chapter). */
  private spawnProtagonist(x: number, y: number): UnitEntity {
    const hero = this.spawnUnit(this.protagonistClass, 0, this.teams[0].faction, x, y, {
      isProtagonist: true,
      startingLevel: this.metaBonuses.startingHeroLevel || 1,
    });
    this.protagonistId = hero.id;
    return hero;
  }

  /** No base: the protagonist sets out with a small escort (plus the war camp's bonus guards). */
  private setupHeroStart(escort: UnitRole[]): void {
    const m = this.map;
    const fId = this.teams[0].faction;
    const cx = (m.playerStart.tileX + 1.5) * TILE_SIZE;
    const cy = (m.playerStart.tileY + 1.5) * TILE_SIZE;
    const hero = this.spawnProtagonist(cx, cy);
    const roles = [...escort, ...Array<UnitRole>(this.metaBonuses.bonusFootmen).fill('melee')];
    const ids = [hero.id];
    roles.forEach((role, i) => {
      const ang = (i / Math.max(1, roles.length)) * Math.PI * 2;
      const u = this.spawnUnit(ROLE_UNITS[fId][role], 0, fId, cx + Math.cos(ang) * 60, cy + Math.sin(ang) * 60);
      ids.push(u.id);
    });
    this.selectedUnitIds = new Set(ids);
    this.controlGroups[1] = ids;
  }

  /** Story garrisons: guards leashed to their zone, plus the zone's buildings (team 1). */
  private spawnStoryZones(defaultFaction: FactionId): void {
    for (const zone of this.map.storyZones ?? []) {
      const faction = zone.faction ?? defaultFaction;
      const zcx = (zone.tileX + 0.5) * TILE_SIZE;
      const zcy = (zone.tileY + 0.5) * TILE_SIZE;
      const zRad = zone.guardRadiusTiles * TILE_SIZE;
      for (const zb of zone.buildings ?? []) {
        const b = this.spawnBuilding(zb.defId, 1, faction, zb.tileX, zb.tileY, true);
        b.zoneId = zone.id;
      }
      zone.units.forEach((uDefId, idx) => {
        const ang = (idx / Math.max(1, zone.units.length)) * Math.PI * 2;
        const dist = idx === 0 ? 0 : 44 + Math.floor(idx / 6) * 30;
        const wx = zcx + Math.cos(ang) * dist;
        const wy = zcy + Math.sin(ang) * dist;
        const eu = this.spawnUnit(uDefId, 1, faction, wx, wy);
        eu.zoneId = zone.id;
        eu.guardX = wx;
        eu.guardY = wy;
        eu.zoneRadius = zRad;
      });
    }
  }

  /** A story zone is freed once none of its guards or buildings remain. */
  isZoneCleared(zoneId: string): boolean {
    return (
      this.clearedZones.includes(zoneId) ||
      (!this.units.some((u) => u.alive && u.zoneId === zoneId) && !this.buildings.some((b) => b.alive && b.zoneId === zoneId))
    );
  }

  /** Time-sorted chapter waves (stable order, so `wavesSent` indexes it). */
  chapterWaves(): ChapterWave[] {
    return [...(this.map.rules?.waves ?? [])].sort((a, b) => a.at - b.at);
  }

  /** A wave fed by a camp comes only while one of the camp's buildings stands. */
  private waveSourceAlive(w: ChapterWave): boolean {
    return !w.fromZone || this.buildings.some((b) => b.alive && b.zoneId === w.fromZone);
  }

  /** Seconds until the next chapter wave that will actually come, or null. */
  nextWaveIn(): number | null {
    const waves = this.chapterWaves();
    for (let i = this.wavesSent; i < waves.length; i++) {
      const w = waves[i];
      if (!this.waveSourceAlive(w)) continue;
      return Math.max(0, w.at - this.elapsedTime);
    }
    return null;
  }

  private spawnEscort(er: EscortRules): void {
    const p0 = er.path[0];
    const fId = this.teams[0].faction;
    const w = this.spawnUnit(er.unitId, 0, fId, (p0.tileX + 0.5) * TILE_SIZE, (p0.tileY + 0.5) * TILE_SIZE);
    w.scripted = true;
    this.escortId = w.id;
  }

  get escortWagon(): UnitEntity | undefined {
    return this.escortId ? this.units.find((u) => u.id === this.escortId) : undefined;
  }

  /** The wagon rolls toward its next waypoint while guarded and unthreatened. */
  private tickEscort(er: EscortRules): void {
    const wagon = this.escortWagon;
    if (!wagon?.alive || this.escortState === 'arrived') return;
    const fId = this.teams[0].faction;
    const tgt = er.path[this.escortWaypoint];
    if (!tgt) return;
    const tx = (tgt.tileX + 0.5) * TILE_SIZE;
    const ty = (tgt.tileY + 0.5) * TILE_SIZE;
    if (Math.hypot(wagon.x - tx, wagon.y - ty) < 44) {
      const reached = this.escortWaypoint++;
      for (const rf of er.reinforce ?? []) {
        if (rf.waypoint !== reached) continue;
        rf.units.forEach((role, i) => {
          const ang = (i / Math.max(1, rf.units.length)) * Math.PI * 2;
          this.spawnUnit(ROLE_UNITS[fId][role], 0, fId, wagon.x + Math.cos(ang) * 70, wagon.y + Math.sin(ang) * 70);
        });
        this.recomputeSupply(0);
        this.spawnVfx({ kind: 'levelup', x: wagon.x, y: wagon.y, color: '#4ade80', size: 60, text: '援军抵达！', maxAge: 1.4 });
        this.pushAlert(rf.label ?? `🎺 援军抵达 · ${rf.units.length} 名士兵`, '#4ade80', wagon.x, wagon.y);
        this.onSfx?.('levelup');
      }
      for (const am of er.ambushes ?? []) {
        if (am.waypoint !== reached) continue;
        if (am.delay) this.escortPending.push({ ...am, at: this.elapsedTime + am.delay });
        else this.sendWave({ at: 0, gate: am.gate, units: am.units, heroLevel: am.heroLevel, label: am.label }, wagon);
      }
      if (this.escortWaypoint >= er.path.length) {
        this.escortState = 'arrived';
        this.issueScripted(wagon, null);
        return;
      }
      const halt = er.halts?.find((h) => h.waypoint === reached);
      if (halt && !(halt.zoneId && this.isZoneCleared(halt.zoneId) && !halt.seconds)) {
        this.escortHalt = { until: this.elapsedTime + (halt.seconds ?? 0), zoneId: halt.zoneId, doneLabel: halt.doneLabel };
        this.pushAlert(halt.label, '#fbbf24', wagon.x, wagon.y);
        this.onSfx?.('alert');
      }
    }
    for (let i = this.escortPending.length - 1; i >= 0; i--) {
      const am = this.escortPending[i];
      if (this.elapsedTime < am.at) continue;
      this.escortPending.splice(i, 1);
      this.sendWave({ at: 0, gate: am.gate, units: am.units, heroLevel: am.heroLevel, label: am.label }, wagon);
    }
    const nt = this.escortWaypoint < er.path.length ? er.path[this.escortWaypoint] : null;
    if (this.escortHalt) {
      const h = this.escortHalt;
      if (this.elapsedTime >= h.until && (!h.zoneId || this.isZoneCleared(h.zoneId))) {
        this.escortHalt = null;
        this.pushAlert(h.doneLabel ?? '▶ 车队重新上路！', '#4ade80', wagon.x, wagon.y);
        this.onSfx?.('levelup');
      } else {
        this.escortState = 'halted';
        this.issueScripted(wagon, null);
        this.escortGuardsFollow(wagon, nt);
        return;
      }
    }
    const guardR = (er.guardTiles ?? 7) * TILE_SIZE;
    const guarded = this.units.some(
      (u) => u.alive && u.team === 0 && !u.scripted && !u.isIllusion && Math.hypot(u.x - wagon.x, u.y - wagon.y) <= guardR
    );
    const threatened = this.units.some((u) => u.alive && u.team === 1 && Math.hypot(u.x - wagon.x, u.y - wagon.y) <= 5 * TILE_SIZE);
    const next = guarded ? (threatened ? 'blocked' : 'rolling') : 'waiting';
    if (next !== this.escortState && this.escortState === 'rolling' && next === 'waiting') {
      this.pushAlert('⏸ 辎重车停下了——派部队靠近护卫', '#fbbf24', wagon.x, wagon.y);
    }
    this.escortState = next;
    this.issueScripted(wagon, next === 'rolling' && nt ? { x: (nt.tileX + 0.5) * TILE_SIZE, y: (nt.tileY + 0.5) * TILE_SIZE } : null);
    this.escortGuardsFollow(wagon, nt);
  }

  /**
   * Guards on escort duty keep station around the wagon: a ring a little ahead of it, melee on the
   * outside. They attack-move there, so they fight whatever they meet; units busy fighting are left alone.
   */
  private escortGuardsFollow(wagon: UnitEntity, next: { tileX: number; tileY: number } | null): void {
    const guards = this.units.filter((u) => {
      if (!u.alive || u.team !== 0 || u.scripted || u.escortFollow === false || u.isIllusion) return false;
      const def = getUnitDef(u.defId);
      return !def.isWorker && !def.isNonCombatant;
    });
    if (!guards.length) return;
    const dir = next ? Math.atan2((next.tileY + 0.5) * TILE_SIZE - wagon.y, (next.tileX + 0.5) * TILE_SIZE - wagon.x) : 0;
    const ax = wagon.x + Math.cos(dir) * 40;
    const ay = wagon.y + Math.sin(dir) * 40;
    guards.forEach((u, i) => {
      if (u.order.type === 'attackUnit' || u.order.type === 'attackBuilding' || u.order.type === 'castAbility' || u.order.type === 'pickupItem') return;
      const ranged = (getUnitDef(u.defId).attackRange ?? 0) > 100;
      const ring = ranged ? 70 : 110;
      const ang = dir + (i / guards.length) * Math.PI * 2;
      const tx = ax + Math.cos(ang) * ring;
      const ty = ay + Math.sin(ang) * ring;
      const far = Math.hypot(u.x - tx, u.y - ty) > 80;
      const stale = u.order.type !== 'attackMove' || Math.hypot((u.order.targetX ?? 0) - tx, (u.order.targetY ?? 0) - ty) > 96;
      if (far && (u.order.type === 'idle' || stale)) this.assignTravelOrder(u, { type: 'attackMove', targetX: tx, targetY: ty }, false);
    });
  }

  /** Orders for script-driven units (player commands skip them) */
  private issueScripted(u: UnitEntity, to: { x: number; y: number } | null): void {
    if (!to) {
      if (u.order.type !== 'idle') {
        u.orderQueue = undefined;
        u.order = { type: 'idle' };
        u.path = [];
      }
      return;
    }
    if (u.order.type === 'move' && u.order.targetX === to.x && u.order.targetY === to.y) return;
    this.assignTravelOrder(u, { type: 'move', targetX: to.x, targetY: to.y }, false);
  }

  get bossUnit(): UnitEntity | undefined {
    const id = this.map.rules?.boss?.defId;
    return id ? this.units.find((u) => u.alive && u.team === 1 && u.defId === id) : undefined;
  }

  /** Boss phases (summons) and telegraphed fire strikes on the thickest knot of the player's army. */
  private tickBoss(br: BossRules): void {
    const boss = this.bossUnit;
    if (!boss) return;
    if (!this.bossSeen && this.fog.isWorldVisible(boss.x, boss.y)) this.bossSeen = true;
    const phases = br.phases ?? [];
    while (this.bossPhase < phases.length && boss.hp / boss.maxHp <= phases[this.bossPhase]) {
      this.bossPhase++;
      const summon = br.summon ?? [];
      const n = Math.max(1, Math.round(summon.length * WAVE_SCALE[this.difficulty]));
      const ids: string[] = [];
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2;
        const add = this.spawnUnit(summon[i % summon.length], 1, boss.faction, boss.x + Math.cos(ang) * 90, boss.y + Math.sin(ang) * 90);
        add.waveUnit = true;
        ids.push(add.id);
      }
      const target = this.findNearestPlayerUnit(boss.x, boss.y);
      if (target && ids.length) this.issueAttackMove(ids, target.x, target.y);
      this.spawnVfx({ kind: 'explosion', x: boss.x, y: boss.y, color: '#f97316', size: 120, maxAge: 0.9 });
      const def = getUnitDef(boss.defId);
      this.pushAlert(`🐉 ${def.name}怒吼！${n ? `${n} 只雏龙飞出巢穴` : ''}`, '#f97316', boss.x, boss.y);
      this.onSfx?.('boom');
    }
    const engageR = 11 * TILE_SIZE;
    const near = this.units.filter(
      (u) => u.alive && u.team === 0 && !u.isIllusion && Math.hypot(u.x - boss.x, u.y - boss.y) <= engageR
    );
    if (!near.length) {
      this.bossStrikeTimer = Math.max(this.bossStrikeTimer, 4);
      return;
    }
    this.bossStrikeTimer -= 0.5;
    if (this.bossStrikeTimer > 0) return;
    this.bossStrikeTimer = Math.max(5, (br.strikeEvery ?? 11) - this.bossPhase * 2);
    const radius = br.strikeRadius ?? 84;
    // Aim at the unit with the most allies around it; later phases rain a second strike
    const scored = near
      .map((u) => ({ u, n: near.filter((o) => Math.hypot(o.x - u.x, o.y - u.y) <= radius).length }))
      .sort((a, b) => b.n - a.n);
    const strikes = this.bossPhase >= 2 ? 2 : 1;
    const delay = br.strikeDelay ?? 1.9;
    for (let k = 0; k < Math.min(strikes, scored.length); k++) {
      const t = scored[k === 0 ? 0 : Math.min(scored.length - 1, Math.floor(scored.length / 2))].u;
      this.areaEffects.push({
        id: `fire_${this.elapsedTime.toFixed(2)}_${k}`,
        kind: 'dragonfire',
        team: 1,
        sourceId: boss.id,
        x: t.x + (k ? 40 : 0),
        y: t.y,
        radius,
        duration: delay + 0.7,
        maxDuration: delay + 0.7,
        tickTimer: delay,
        tickInterval: 99,
        damagePerTick: Math.round((br.strikeDamage ?? 160) * (this.difficulty === 'hard' ? 1.2 : this.difficulty === 'easy' ? 0.75 : 1)),
        healPerTick: 0,
      });
    }
    this.pushAlert('🔥 火雨将至——快把部队移出红圈！', '#f97316', scored[0].u.x, scored[0].u.y);
    this.onSfx?.('spell');
  }

  private findNearestPlayerUnit(x: number, y: number): UnitEntity | null {
    let best: UnitEntity | null = null;
    let bestD = Infinity;
    for (const u of this.units) {
      if (!u.alive || u.team !== 0 || u.scripted) continue;
      const d = Math.hypot(u.x - x, u.y - y);
      if (d < bestD) {
        bestD = d;
        best = u;
      }
    }
    return best;
  }

  /** Chapter rules: freed zones hand over reinforcements, timed waves march on the player. */
  private tickChapter(dt: number): void {
    this.chapterTimer -= dt;
    if (this.chapterTimer > 0) return;
    this.chapterTimer = 0.5;
    const fId = this.teams[0].faction;

    // The wounded protagonist rejoins at the town hall, or else beside the army
    const ret = this.protagonistReturn;
    if (ret && this.elapsedTime >= ret.at) {
      this.protagonistReturn = null;
      const hall = this.buildings.find((b) => b.alive && b.team === 0 && this.getBuildingDef(b.defId).isTownHall);
      const army = this.units.filter((u) => u.alive && u.team === 0 && !u.isIllusion);
      let x = (this.map.playerStart.tileX + 1.5) * TILE_SIZE;
      let y = (this.map.playerStart.tileY + 1.5) * TILE_SIZE;
      if (hall) {
        x = hall.x;
        y = hall.y + 72;
      } else if (army.length) {
        x = army.reduce((a, u) => a + u.x, 0) / army.length;
        y = army.reduce((a, u) => a + u.y, 0) / army.length;
      }
      const hero = this.spawnUnit(ret.defId, 0, fId, x, y, { isProtagonist: true, startingLevel: ret.level });
      hero.heroXp = Math.max(hero.heroXp, ret.xp);
      hero.inventory = ret.inventory;
      hero.abilityLevels = ret.abilityLevels;
      hero.skillPoints = ret.skillPoints;
      this.protagonistId = hero.id;
      this.recomputeSupply(0);
      this.spawnVfx({ kind: 'levelup', x: hero.x, y: hero.y, color: '#fde047', size: 46, maxAge: 0.9 });
      this.pushAlert(`👑 ${UNITS[ret.defId]?.name ?? '主角'} 归队`, '#fde047', hero.x, hero.y);
    }

    for (const zone of this.map.storyZones ?? []) {
      if (this.clearedZones.includes(zone.id) || !this.isZoneCleared(zone.id)) continue;
      this.clearedZones.push(zone.id);
      const zx = (zone.tileX + 0.5) * TILE_SIZE;
      const zy = (zone.tileY + 0.5) * TILE_SIZE;
      const res = zone.rescue;
      if (!res) {
        if (!zone.dropItemId) this.pushAlert(`⚔️ ${zone.name} 已攻破`, '#4ade80', zx, zy);
        continue;
      }
      if (res.hall) {
        const hall = this.spawnBuilding(FACTION_META[fId].townHallId, 0, fId, res.hall.tileX, res.hall.tileY, true);
        this.recomputeSupply(0);
        const mine = this.findNearestGoldMine(hall.x, hall.y);
        const tree = this.findNearestTree(hall.x, hall.y);
        for (let i = 0; i < (res.workers ?? 0); i++) {
          const ang = (i / Math.max(1, res.workers ?? 1)) * Math.PI * 2;
          const w = this.spawnUnit(ROLE_UNITS[fId].worker, 0, fId, hall.x + Math.cos(ang) * 80, hall.y + Math.sin(ang) * 80);
          if (i % 5 < 3 && mine) this.issueGatherGold([w.id], mine.id);
          else if (tree) this.issueGatherLumber([w.id], tree.id);
        }
        this.spawnVfx({ kind: 'levelup', x: hall.x, y: hall.y, color: '#fde047', size: 80, text: '新的主城！', maxAge: 1.6 });
      }
      (res.units ?? []).forEach((role, i) => {
        const ang = (i / Math.max(1, res.units!.length)) * Math.PI * 2;
        this.spawnUnit(ROLE_UNITS[fId][role], 0, fId, zx + Math.cos(ang) * 50, zy + Math.sin(ang) * 50);
      });
      this.teams[0].gold += res.gold ?? 0;
      this.teams[0].lumber += res.lumber ?? 0;
      const gifts = [
        res.units?.length ? `${res.units.length} 名义勇军` : '',
        res.hall ? '一座主城' : '',
        res.gold ? `${res.gold} 金` : '',
        res.lumber ? `${res.lumber} 木` : '',
      ].filter(Boolean);
      this.pushAlert(`🕊️ ${zone.name} 获救 · ${gifts.join(' · ')}`, '#4ade80', zx, zy);
      this.onSfx?.('levelup');
    }

    // Waves due now (skipped if their camp has fallen)
    const waves = this.chapterWaves();
    while (this.wavesSent < waves.length && waves[this.wavesSent].at <= this.elapsedTime) {
      const w = waves[this.wavesSent++];
      if (!this.waveSourceAlive(w)) continue;
      this.sendWave(w);
    }

    const rules = this.map.rules!;
    if (rules.escort) this.tickEscort(rules.escort);
    if (rules.boss) this.tickBoss(rules.boss);
    if (rules.shrines) this.tickShrines(rules.shrines);

    // Wave units that ran out of targets march on the nearest player building
    for (const u of this.units) {
      if (!u.alive || !u.waveUnit || u.order.type !== 'idle') continue;
      if (u.holdShrine && this.shrineHolderIdle(u)) continue;
      const target = this.findNearestPlayerTarget(u.x, u.y);
      if (target) this.issueAttackMove([u.id], target.x, target.y);
    }
  }

  private findNearestPlayerTarget(x: number, y: number): { x: number; y: number } | null {
    let best: { x: number; y: number } | null = null;
    let bestD = Infinity;
    for (const b of this.buildings) {
      if (!b.alive || b.team !== 0) continue;
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (best) return best;
    for (const u of this.units) {
      if (!u.alive || u.team !== 0) continue;
      const d = Math.hypot(u.x - x, u.y - y);
      if (d < bestD) {
        bestD = d;
        best = u;
      }
    }
    return best;
  }

  private sendWave(w: ChapterWave, aimAt?: { x: number; y: number }): string[] {
    const gate = this.map.rules?.gates?.[w.gate];
    if (!gate) return [];
    const scale = WAVE_SCALE[this.difficulty];
    const n = Math.max(1, Math.round(w.units.length * scale));
    const list = Array.from({ length: n }, (_, i) => w.units[i % w.units.length]);
    const gx = (gate.tileX + 0.5) * TILE_SIZE;
    const gy = (gate.tileY + 0.5) * TILE_SIZE;
    const faction = this.teams[1].faction;
    const ids: string[] = [];
    list.forEach((defId, i) => {
      const ang = (i / list.length) * Math.PI * 2;
      const uf = UNITS[defId]?.faction;
      const u = this.spawnUnit(defId, 1, uf === 'human' || uf === 'orc' ? uf : faction, gx + Math.cos(ang) * 40, gy + Math.sin(ang) * 40, {
        startingLevel: w.heroLevel,
      });
      u.waveUnit = true;
      ids.push(u.id);
    });
    const target = aimAt ?? this.findNearestPlayerTarget(gx, gy);
    if (target) this.issueAttackMove(ids, target.x, target.y);
    this.pushAlert(w.label ?? `⚠️ 敌军从${gate.name}来袭！`, '#ef4444', gx, gy);
    this.onSfx?.('alert');
    return ids;
  }

  private spawnShrines(sr: ShrineRules): void {
    for (const p of sr.points) {
      this.spawnBuilding('star_shrine', 3, 'neutral', p.tileX, p.tileY, true);
      const held = sr.enemyHeld?.includes(p.id);
      this.shrines.push({
        id: p.id,
        name: p.name,
        x: (p.tileX + 1) * TILE_SIZE,
        y: (p.tileY + 1) * TILE_SIZE,
        owner: held ? 1 : -1,
        progress: held ? -1 : 0,
        contested: false,
      });
    }
    this.shrineRaidAt = (sr.raids ?? []).map((r) => r.from);
    this.shrineRaidCount = (sr.raids ?? []).map(() => 0);
  }

  /** Points a side earns per second from its shrines: one each, plus one for holding them all. */
  shrineRate(team: 0 | 1): number {
    const held = this.shrines.filter((s) => s.owner === team).length;
    return held + (held > 0 && held === this.shrines.length ? 1 : 0);
  }

  /** Capture progress, ownership changes, scoring and the enemy's raiding parties (every 0.5 s). */
  private tickShrines(sr: ShrineRules): void {
    const R = (sr.radiusTiles ?? 4) * TILE_SIZE;
    const step = 0.5 / (sr.captureSeconds ?? 8);
    for (const s of this.shrines) {
      let n0 = 0;
      let n1 = 0;
      for (const u of this.units) {
        if (!u.alive || u.isIllusion || u.scripted || (u.team !== 0 && u.team !== 1)) continue;
        if (Math.abs(u.x - s.x) > R || Math.abs(u.y - s.y) > R || Math.hypot(u.x - s.x, u.y - s.y) > R) continue;
        const def = getUnitDef(u.defId);
        if (def.isWorker || def.isNonCombatant) continue;
        if (u.team === 0) n0++;
        else n1++;
      }
      s.contested = n0 > 0 && n1 > 0;
      const prev = s.owner;
      if (!s.contested && (n0 || n1)) {
        const n = n0 || n1;
        s.progress = Math.max(-1, Math.min(1, s.progress + (n0 ? 1 : -1) * step * Math.min(2, 0.75 + n * 0.25)));
      } else if (!s.contested) {
        // Left alone, a shrine settles back to its holder (or to neutral)
        const home = s.owner === 0 ? 1 : s.owner === 1 ? -1 : 0;
        const d = home - s.progress;
        s.progress += Math.sign(d) * Math.min(Math.abs(d), step * 0.5);
      }
      if (s.progress >= 1) s.owner = 0;
      else if (s.progress <= -1) s.owner = 1;
      else if ((s.owner === 0 && s.progress <= 0) || (s.owner === 1 && s.progress >= 0)) s.owner = -1;
      if (s.owner === prev) continue;
      if (s.owner === 0) {
        this.pushAlert(`⛩ 占领了${s.name}！`, '#60a5fa', s.x, s.y);
        this.spawnVfx({ kind: 'levelup', x: s.x, y: s.y, color: '#60a5fa', size: 70, text: '占领！', maxAge: 1.4 });
        this.onSfx?.('levelup');
      } else if (s.owner === 1) {
        this.pushAlert(`⚠️ 敌军夺取了${s.name}！`, '#ef4444', s.x, s.y);
        this.spawnVfx({ kind: 'levelup', x: s.x, y: s.y, color: '#ef4444', size: 70, maxAge: 1.2 });
        this.onSfx?.('alert');
      } else if (prev === 0) {
        this.pushAlert(`⚠️ ${s.name}失守了——夺回来！`, '#fbbf24', s.x, s.y);
        this.onSfx?.('alert');
      }
    }
    this.shrineScore[0] += 0.5 * this.shrineRate(0);
    this.shrineScore[1] += 0.5 * this.shrineRate(1);
    const lose = sr.enemyScoreToWin ?? sr.scoreToWin;
    if (!this.shrineWarned && this.shrineScore[1] >= lose * 0.75) {
      this.shrineWarned = true;
      this.pushAlert('⚠️ 敌军的圣坛积分快满了——夺下他们的圣坛！', '#ef4444');
      this.onSfx?.('alert');
    }

    // Raiding parties go for the shrine nearest their gate that the enemy does not hold
    (sr.raids ?? []).forEach((rd, i) => {
      if (this.elapsedTime < this.shrineRaidAt[i]) return;
      this.shrineRaidAt[i] = this.elapsedTime + rd.every;
      const k = this.shrineRaidCount[i]++;
      const gateIdx = rd.gates[k % rd.gates.length];
      const gate = this.map.rules?.gates?.[gateIdx];
      if (!gate) return;
      const gx = (gate.tileX + 0.5) * TILE_SIZE;
      const gy = (gate.tileY + 0.5) * TILE_SIZE;
      const goal = this.pickShrineTarget(gx, gy);
      const extra = Math.floor(k * (rd.grow ?? 0));
      const units = [...rd.units, ...Array.from({ length: extra }, (_, j) => rd.units[j % rd.units.length])];
      const label = rd.label ?? (goal ? `⚠️ 敌军从${gate.name}扑向${goal.name}！` : undefined);
      const ids = this.sendWave({ at: 0, gate: gateIdx, units, label }, goal ?? undefined);
      if (goal) for (const id of ids) {
        const u = this.units.find((uu) => uu.id === id);
        if (u) u.holdShrine = goal.id;
      }
    });
  }

  /** The shrine a raid should take: the player's first, then neutral ones, nearest first. */
  private pickShrineTarget(x: number, y: number): ShrineState | null {
    const rank = (s: ShrineState) => (s.owner === 0 ? 0 : s.owner === -1 ? 1 : 2);
    const open = this.shrines.filter((s) => s.owner !== 1 || s.progress > -1);
    if (!open.length) return null;
    return open.sort((a, b) => rank(a) - rank(b) || Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  }

  /**
   * An idle shrine raider: stays to guard a shrine its side holds (up to five per shrine), and otherwise
   * moves on to the next shrine to take. Returns false to fall back to the plain wave behaviour.
   */
  private shrineHolderIdle(u: UnitEntity): boolean {
    const s = this.shrines.find((sh) => sh.id === u.holdShrine);
    if (!s) return false;
    const R = (this.map.rules?.shrines?.radiusTiles ?? 4) * TILE_SIZE;
    const here = Math.hypot(u.x - s.x, u.y - s.y) <= R;
    if (!here) {
      this.issueAttackMove([u.id], s.x + (Math.random() - 0.5) * 60, s.y + (Math.random() - 0.5) * 60);
      return true;
    }
    if (s.owner !== 1) return true; // still taking it
    const guards = this.units.filter((g) => g.alive && g.holdShrine === s.id && g.order.type === 'idle').length;
    if (guards <= 5) return true;
    const next = this.pickShrineTarget(u.x, u.y);
    if (!next || next.id === s.id) return true;
    u.holdShrine = next.id;
    this.issueAttackMove([u.id], next.x, next.y);
    return true;
  }

  /** Steps for a chapter's quest panel, from its rules. */
  private chapterQuestSteps(quests: ChapterQuest[]): CampaignQuestStep[] {
    const r = this.map.rules!;
    const enemyLeft = this.buildings.filter((b) => b.alive && b.team === 1).length;
    const ownsHall = this.buildings.some((b) => b.alive && b.team === 0 && b.completed && this.getBuildingDef(b.defId).isTownHall);
    const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
    return quests.map((q) => {
      let completed = false;
      let progressText = '';
      if (q.kind === 'zone' && q.zone) {
        completed = this.isZoneCleared(q.zone);
        const left = this.units.filter((u) => u.alive && u.zoneId === q.zone).length;
        if (!completed && left > 0) progressText = `余 ${left}`;
      } else if (q.kind === 'survive') {
        const total = r.surviveSeconds ?? 0;
        completed = this.elapsedTime >= total;
        const next = this.nextWaveIn();
        progressText = completed ? '' : next !== null && next < 60 ? `⚠️ ${fmt(next)}` : `⏳ ${fmt(total - this.elapsedTime)}`;
      } else if (q.kind === 'hall') {
        completed = ownsHall;
      } else if (q.kind === 'destroyAll') {
        completed = enemyLeft === 0;
        progressText = completed ? '' : `余 ${enemyLeft}`;
      } else if (q.kind === 'escort' && r.escort) {
        completed = this.escortState === 'arrived';
        const legs = r.escort.path.length - 1;
        const icon = { rolling: '▶', waiting: '⏸', blocked: '⚔️', halted: '🔧', arrived: '' }[this.escortState];
        const h = this.escortHalt;
        const haltText = !h
          ? ''
          : this.elapsedTime < h.until
            ? `🔧 ${fmt(h.until - this.elapsedTime)}`
            : h.zoneId
              ? `🚩 ${this.map.storyZones?.find((z) => z.id === h.zoneId)?.name ?? ''}`
              : '';
        progressText = completed ? '' : haltText || `${icon} ${Math.min(legs, this.escortWaypoint - 1)}/${legs}`;
      } else if (q.kind === 'shrines' && r.shrines) {
        completed = this.shrineScore[0] >= r.shrines.scoreToWin;
        const mine = this.shrines.filter((sh) => sh.owner === 0).length;
        progressText = completed ? '' : `⛩ ${mine}/${this.shrines.length} · ${Math.floor(this.shrineScore[0])}/${r.shrines.scoreToWin}`;
      } else if (q.kind === 'boss' && r.boss) {
        const boss = this.bossUnit;
        completed = !boss;
        progressText = boss ? `❤ ${Math.ceil((boss.hp / boss.maxHp) * 100)}%` : '';
      }
      const zone = q.zone ? this.map.storyZones?.find((z) => z.id === q.zone) : undefined;
      const wagon = q.kind === 'escort' ? this.escortWagon : undefined;
      // Shrines: point at the one under attack, else the nearest one still to take
      const shrine =
        q.kind === 'shrines'
          ? (this.shrines.find((sh) => sh.owner === 0 && sh.contested) ?? this.shrines.find((sh) => sh.owner !== 0))
          : undefined;
      const tgt =
        wagon?.alive && !q.target
          ? { tileX: Math.floor(wagon.x / TILE_SIZE), tileY: Math.floor(wagon.y / TILE_SIZE) }
          : shrine
            ? { tileX: Math.floor(shrine.x / TILE_SIZE), tileY: Math.floor(shrine.y / TILE_SIZE) }
            : (q.target ?? (zone ? { tileX: zone.tileX, tileY: zone.tileY } : undefined));
      return {
        id: q.id,
        title: q.title,
        detail: q.detail,
        hint: '',
        targetTileX: tgt?.tileX,
        targetTileY: tgt?.tileY,
        completed,
        progressText,
      };
    });
  }

  private setupStoryTutorialMap(): void {
    const m = this.map;
    const fId = this.teams[0].faction;

    // Paint stone courtyard around Dawnspire City
    for (let dy = -9; dy <= 10; dy++) {
      for (let dx = -10; dx <= 10; dx++) {
        const tx = m.enemyStart.tileX + dx;
        const ty = m.enemyStart.tileY + dy;
        if (this.grid.inBounds(tx, ty) && this.grid.getTerrain(tx, ty) !== 'water') {
          this.grid.setTerrain(tx, ty, 'stone');
        }
      }
    }

    // 1. Player Exile Command Camp (can recruit initial Workers & Warriors!)
    const camp = this.spawnBuilding('exile_camp', 0, 'human', m.playerStart.tileX, m.playerStart.tileY, true);
    camp.rallyX = camp.x + 88;
    camp.rallyY = camp.y - 48;

    // 2. Protagonist Hero (Chosen Class — if they die, GAME OVER!)
    const hero = this.spawnUnit(this.protagonistClass, 0, fId, camp.x + 84, camp.y - 38, {
      isProtagonist: true,
      startingLevel: 1,
    });
    this.protagonistId = hero.id;
    // Auto-select protagonist + starting guards so player can command right away!
    const g1 = this.spawnUnit(fId === 'orc' ? 'grunt' : 'footman', 0, fId, camp.x + 114, camp.y - 16);
    const g2 = this.spawnUnit(fId === 'orc' ? 'grunt' : 'footman', 0, fId, camp.x + 76, camp.y - 72);
    this.selectedUnitIds = new Set([hero.id, g1.id, g2.id]);
    this.controlGroups[1] = [hero.id, g1.id, g2.id];

    // 3. Stone City Walls framing Dawnspire City
    for (const seg of m.wallSegments ?? []) {
      this.spawnBuilding('stone_wall', 1, 'neutral', seg.tileX, seg.tileY, true);
    }

    // 4. Strictly Zone-Bounded Finite Enemy Garrisons!
    for (const zone of m.storyZones ?? []) {
      const zcx = (zone.tileX + 0.5) * TILE_SIZE;
      const zcy = (zone.tileY + 0.5) * TILE_SIZE;
      const zRad = zone.guardRadiusTiles * TILE_SIZE;

      for (const zb of zone.buildings ?? []) {
        const b = this.spawnBuilding(zb.defId, 1, 'orc', zb.tileX, zb.tileY, true);
        b.zoneId = zone.id;
      }

      zone.units.forEach((uDefId, idx) => {
        const ang = (idx / Math.max(1, zone.units.length)) * Math.PI * 2;
        const dist = idx === 0 ? 0 : 44;
        const wx = zcx + Math.cos(ang) * dist;
        const wy = zcy + Math.sin(ang) * dist;
        const eu = this.spawnUnit(uDefId, 1, 'orc', wx, wy);
        eu.zoneId = zone.id;
        eu.guardX = wx;
        eu.guardY = wy;
        eu.zoneRadius = zRad;
      });
    }

    this.storyBannerText = m.storyIntro ?? null;
    this.pushAlert('👑 保护好主角——阵亡即失败', '#fde047', hero.x, hero.y);
  }

  /** Calls `fn` for every in-bounds tile whose centre lies within `reach` of segment (x0,y0)-(x1,y1). */
  private forTilesNearSegment(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    reach: number,
    fn: (tx: number, ty: number) => void
  ): void {
    const vx = x1 - x0;
    const vy = y1 - y0;
    const len2 = vx * vx + vy * vy || 1;
    for (let ty = Math.floor(Math.min(y0, y1) - reach); ty <= Math.ceil(Math.max(y0, y1) + reach); ty++) {
      for (let tx = Math.floor(Math.min(x0, x1) - reach); tx <= Math.ceil(Math.max(x0, x1) + reach); tx++) {
        if (!this.grid.inBounds(tx, ty)) continue;
        const px = tx + 0.5;
        const py = ty + 0.5;
        const t = Math.max(0, Math.min(1, ((px - x0) * vx + (py - y0) * vy) / len2));
        if (Math.hypot(px - (x0 + vx * t), py - (y0 + vy * t)) <= reach) fn(tx, ty);
      }
    }
  }

  /** Dirt road between two points given in continuous tile coordinates. */
  private paintRoad(x0: number, y0: number, x1: number, y1: number, width: number): void {
    this.forTilesNearSegment(x0, y0, x1, y1, width, (tx, ty) => {
      if (this.grid.getTerrain(tx, ty) === 'grass') this.grid.setTerrain(tx, ty, 'dirt');
    });
  }

  private setupStartingBase(team: TeamId, tileX: number, tileY: number): void {
    const factionId = this.teams[team].faction;
    const fMeta = FACTION_META[factionId];

    // Town Hall
    const hall = this.spawnBuilding(fMeta.townHallId, team, factionId, tileX, tileY, true);

    // 5 Workers spawned around Town Hall, auto-assigned 3 to Gold, 2 to Lumber
    const nearestMine = this.findNearestGoldMine(hall.x, hall.y);
    const nearestTree = this.findNearestTree(hall.x, hall.y);

    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2 + 0.5 + (team === 1 ? Math.PI : 0);
      const wx = hall.x + Math.cos(ang) * 76;
      const wy = hall.y + Math.sin(ang) * 76;
      const w = this.spawnUnit(fMeta.workerId, team, factionId, wx, wy);
      if (i < 3 && nearestMine) {
        this.issueGatherGold([w.id], nearestMine.id);
      } else if (nearestTree) {
        this.issueGatherLumber([w.id], nearestTree.id);
      }
    }

    // Expedition Mode: Bonus Royal War Camp Escorts for Player!
    if (team === 0 && this.mode === 'expedition' && this.metaBonuses.bonusFootmen > 0) {
      const escortId = factionId === 'human' ? 'footman' : 'grunt';
      for (let i = 0; i < this.metaBonuses.bonusFootmen; i++) {
        const sx = hall.x + (i - 1) * 34;
        const sy = hall.y - 84;
        this.spawnUnit(escortId, 0, factionId, sx, sy);
      }
    }
  }

  spawnBuilding(
    defId: string,
    team: TeamId,
    faction: FactionId | 'neutral',
    tileX: number,
    tileY: number,
    completed: boolean
  ): BuildingEntity {
    const def = this.getBuildingDef(defId);
    const cx = (tileX + def.tileW / 2) * TILE_SIZE;
    const cy = (tileY + def.tileH / 2) * TILE_SIZE;

    const b: BuildingEntity = {
      id: this.genId('b'),
      defId,
      team,
      faction,
      tileX,
      tileY,
      tileW: def.tileW,
      tileH: def.tileH,
      x: cx,
      y: cy,
      hp: completed ? def.maxHp : Math.max(40, Math.round(def.maxHp * 0.12)),
      maxHp: def.maxHp,
      completed,
      buildProgress: completed ? 1 : 0.05,
      attackCooldown: 0,
      rallyX: cx,
      rallyY: cy + (def.tileH / 2) * TILE_SIZE + 42,
      queue: [],
      alive: true,
      lastHitTime: -99,
    };

    this.buildings.push(b);
    this.grid.markBuildingFootprint(tileX, tileY, def.tileW, def.tileH, true);
    if (completed && (team === 0 || team === 1)) {
      this.recomputeSupply(team);
    }
    return b;
  }

  spawnUnit(
    defId: string,
    team: TeamId,
    faction: FactionId | 'neutral',
    x: number,
    y: number,
    opts?: { isIllusion?: boolean; summonLifetime?: number; startingLevel?: number; isProtagonist?: boolean }
  ): UnitEntity {
    const def = getUnitDef(defId);
    const safeTile = this.grid.findNearestWalkableTile(
      Math.floor(x / TILE_SIZE),
      Math.floor(y / TILE_SIZE),
      6,
      !!def.isFlying
    );
    const spawnX = this.grid.isWalkable(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE), !!def.isFlying)
      ? x
      : safeTile.tx * TILE_SIZE + TILE_SIZE / 2;
    const spawnY = this.grid.isWalkable(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE), !!def.isFlying)
      ? y
      : safeTile.ty * TILE_SIZE + TILE_SIZE / 2;

    const startLv =
      def.isHero && !opts?.isIllusion
        ? Math.max(1, opts?.startingLevel ?? (team === 0 && this.mode === 'expedition' ? this.metaBonuses.startingHeroLevel : 1))
        : 1;
    const heroCap = team === 0 ? this.metaBonuses.caps.heroLevelCap : 10;

    const u: UnitEntity = {
      id: this.genId('u'),
      defId,
      team,
      faction,
      x: spawnX,
      y: spawnY,
      vx: 0,
      vy: 0,
      facing: 0,
      hp: def.maxHp,
      maxHp: def.maxHp,
      mana: def.maxMana,
      maxMana: def.maxMana,
      attackCooldown: 0,
      animTimer: Math.random() * 10,
      attackAnimTimer: 0,
      order: { type: 'idle' },
      path: [],
      pathIndex: 0,
      repathTimer: 0,
      carryAmount: 0,
      harvestTimer: 0,
      isHero: !!def.isHero && !opts?.isIllusion,
      isProtagonist: !!opts?.isProtagonist,
      heroLevel: Math.min(startLv, heroCap),
      heroLevelCap: heroCap,
      heroXp: 0,
      heroXpToNext: getHeroXpToNext(Math.min(startLv, heroCap)),
      skillPoints: def.isHero && !opts?.isIllusion ? Math.min(startLv, heroCap) : 0,
      abilityLevels: {},
      abilityCooldowns: {},
      inventory: [null, null, null, null, null, null],
      metaBonus:
        def.isHero && !opts?.isIllusion && team === 0 && this.mode === 'expedition'
          ? this.metaBonuses.heroGearBonus[defId]
          : undefined,
      summonLifetime: opts?.summonLifetime,
      isIllusion: opts?.isIllusion,
      buffs: [],
      lastHitTime: -99,
      alive: true,
      corpseTimer: 0,
    };

    // Apply initial computed maxHp/maxMana
    const stats = computeUnitEffectiveStats(u, this.teams[team], this.units, team === 0 ? this.metaBonuses : undefined);
    u.maxHp = stats.maxHp;
    u.hp = stats.maxHp;
    u.maxMana = stats.maxMana;
    u.mana = stats.maxMana;

    this.units.push(u);
    if (team === 0 || team === 1) {
      this.recomputeSupply(team);
    }
    return u;
  }

  /** Hard supply ceiling: 100, or the citadel's army supply cap for the player in expeditions. */
  supplyLimit(team: TeamId): number {
    return team === 0 ? Math.min(100, this.metaBonuses.caps.armySupplyCap) : 100;
  }

  recomputeSupply(team: TeamId): void {
    const t = this.teams[team];
    if (!t) return;
    let cap = 0;
    let maxTier: 1 | 2 | 3 = 1;
    for (const b of this.buildings) {
      if (!b.alive || b.team !== team || !b.completed) continue;
      const def = this.getBuildingDef(b.defId);
      if (def.foodProvided) cap += def.foodProvided;
      if (def.townHallTier && def.townHallTier > maxTier) {
        maxTier = def.townHallTier;
      }
    }
    let used = 0;
    for (const u of this.units) {
      if (!u.alive || u.team !== team || u.isIllusion) continue;
      used += getUnitDef(u.defId).foodCost;
    }
    for (const b of this.buildings) {
      if (!b.alive || b.team !== team) continue;
      for (const q of b.queue) {
        if (q.kind === 'unit') {
          used += getUnitDef(q.defId).foodCost;
        }
      }
    }
    t.foodCap = Math.min(this.supplyLimit(team), cap);
    t.foodUsed = used;
    t.tier = maxTier;
  }

  canPlaceBuilding(tileX: number, tileY: number, tileW: number, tileH: number): boolean {
    if (!this.grid.isRectBuildable(tileX, tileY, tileW, tileH)) return false;
    // Also ensure not overlapping any living units tightly (except moving out)
    const x1 = tileX * TILE_SIZE;
    const y1 = tileY * TILE_SIZE;
    const x2 = (tileX + tileW) * TILE_SIZE;
    const y2 = (tileY + tileH) * TILE_SIZE;
    for (const b of this.buildings) {
      if (!b.alive) continue;
      if (b.defId === 'gold_mine') {
        const bx1 = b.tileX * TILE_SIZE;
        const by1 = b.tileY * TILE_SIZE;
        const bx2 = (b.tileX + b.tileW) * TILE_SIZE;
        const by2 = (b.tileY + b.tileH) * TILE_SIZE;
        if (!(x2 < bx1 - 32 || x1 > bx2 + 32 || y2 < by1 - 32 || y1 > by2 + 32)) {
          // Allow Town Hall near gold mine (just not overlapping it), block direct overlap already handled by grid
        }
      }
    }
    return true;
  }

  // ==========================================
  // PLAYER & AI COMMAND API
  // ==========================================

  pushAlert(text: string, color = '#fbbf24', x?: number, y?: number): void {
    this.alerts.push({ id: this.alertSeq++, text, color, x, y, time: this.elapsedTime });
    if (this.alerts.length > 6) this.alerts.shift();
    if (x !== undefined && y !== undefined) {
      this.lastAlertPos = { x, y };
    }
  }

  /** Units a command applies to; a player order also takes a unit off wagon-guard duty */
  private getUnitsByIds(ids: string[]): UnitEntity[] {
    const idSet = new Set(ids);
    const list = this.units.filter((u) => u.alive && !u.scripted && idSet.has(u.id));
    if (this.escortId) for (const u of list) if (u.team === 0) u.escortFollow = false;
    return list;
  }

  /** Escort chapters: these units (or the whole army) go back to guarding the wagon */
  setEscortFollow(ids: string[] | 'all'): number {
    const set = ids === 'all' ? null : new Set(ids);
    let n = 0;
    for (const u of this.units) {
      if (!u.alive || u.team !== 0 || u.scripted || (set && !set.has(u.id))) continue;
      const def = getUnitDef(u.defId);
      if (def.isWorker || def.isNonCombatant) continue;
      u.escortFollow = true;
      n++;
    }
    const w = this.escortWagon;
    if (n && w) {
      this.spawnVfx({ kind: 'move_ping', x: w.x, y: w.y, color: '#4ade80', size: 30, maxAge: 0.5 });
      this.onSfx?.('order');
    }
    return n;
  }

  /**
   * Formation slots for a group order.
   * - A compact group heading somewhere farther away keeps its shape ("magic box").
   * - Otherwise units form ranks facing the travel direction: melee in front, ranged behind,
   *   each rank assigned left-to-right by current position so paths do not cross.
   */
  private formationTargets(list: UnitEntity[], x: number, y: number, spacing: number): Vec2[] {
    const n = list.length;
    const flyingAll = list.every((u) => getUnitDef(u.defId).isFlying);
    const claimed = new Set<number>();
    const clampPt = (px: number, py: number): Vec2 => {
      const tx = Math.max(24, Math.min(this.worldWidth - 24, px));
      const ty = Math.max(24, Math.min(this.worldHeight - 24, py));
      if (flyingAll) return { x: tx, y: ty };
      const ttx = Math.floor(tx / TILE_SIZE);
      const tty = Math.floor(ty / TILE_SIZE);
      if (this.grid.isWalkable(ttx, tty, false)) return { x: tx, y: ty };
      // Slot blocked (building, water, trees): use the nearest open tile around it
      for (let r = 1; r <= 3; r++) {
        let best: Vec2 | null = null;
        let bestD = Infinity;
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            if (!this.grid.isWalkable(ttx + dx, tty + dy, false)) continue;
            if (claimed.has((tty + dy) * 4096 + ttx + dx)) continue;
            const cxw = (ttx + dx + 0.5) * TILE_SIZE;
            const cyw = (tty + dy + 0.5) * TILE_SIZE;
            const d = Math.hypot(cxw - tx, cyw - ty);
            if (d < bestD) {
              bestD = d;
              best = { x: cxw, y: cyw };
            }
          }
        }
        if (best) {
          claimed.add(Math.floor(best.y / TILE_SIZE) * 4096 + Math.floor(best.x / TILE_SIZE));
          return best;
        }
      }
      return { x, y };
    };
    if (n === 1) return [clampPt(x, y)];

    let cx = 0;
    let cy = 0;
    for (const u of list) {
      cx += u.x;
      cy += u.y;
    }
    cx /= n;
    cy /= n;
    let spread = 0;
    for (const u of list) spread = Math.max(spread, Math.hypot(u.x - cx, u.y - cy));
    const travel = Math.hypot(x - cx, y - cy);
    const result = new Map<UnitEntity, Vec2>();

    if (spread < 150 && travel > spread * 2 + 60) {
      for (const u of list) result.set(u, clampPt(x + (u.x - cx) * 0.85, y + (u.y - cy) * 0.85));
      return list.map((u) => result.get(u)!);
    }

    let dirX = travel > 1 ? (x - cx) / travel : 0;
    let dirY = travel > 1 ? (y - cy) / travel : -1;
    if (!Number.isFinite(dirX) || !Number.isFinite(dirY)) {
      dirX = 0;
      dirY = -1;
    }
    const perpX = -dirY;
    const perpY = dirX;
    const cols = Math.max(1, Math.ceil(Math.sqrt(n * 1.6)));
    const rows = Math.ceil(n / cols);
    // Melee first (front ranks), then ranged / casters
    const ordered = [...list].sort((a, b) => {
      const ra = getUnitDef(a.defId).attackRange ?? 0;
      const rb = getUnitDef(b.defId).attackRange ?? 0;
      return ra - rb;
    });
    for (let r = 0; r < rows; r++) {
      const rank = ordered.slice(r * cols, r * cols + cols);
      const along = ((rows - 1) / 2 - r) * spacing;
      rank.sort((a, b) => (a.x - cx) * perpX + (a.y - cy) * perpY - ((b.x - cx) * perpX + (b.y - cy) * perpY));
      rank.forEach((u, c) => {
        const side = (c - (rank.length - 1) / 2) * spacing;
        result.set(u, clampPt(x + dirX * along + perpX * side, y + dirY * along + perpY * side));
      });
    }
    return list.map((u) => result.get(u)!);
  }

  /** Queue (shift) or replace a move / attack-move order for one unit. */
  private assignTravelOrder(u: UnitEntity, order: UnitOrder, queue: boolean): void {
    const chaining = queue && (u.order.type === 'move' || u.order.type === 'attackMove');
    if (chaining) {
      (u.orderQueue ??= []).push(order);
      if (u.orderQueue.length > 8) u.orderQueue.shift();
      return;
    }
    u.orderQueue = undefined;
    u.order = order;
    u.path = this.grid.findPath(u.x, u.y, order.targetX!, order.targetY!, !!getUnitDef(u.defId).isFlying);
    u.pathIndex = 0;
  }

  /** Called when a move / attack-move completes: continue with the next queued waypoint. */
  private advanceOrderQueue(u: UnitEntity): void {
    const next = u.orderQueue?.shift();
    if (!next) {
      u.orderQueue = undefined;
      u.order = { type: 'idle' };
      return;
    }
    u.order = next;
    u.path = this.grid.findPath(u.x, u.y, next.targetX!, next.targetY!, !!getUnitDef(u.defId).isFlying);
    u.pathIndex = 0;
    if (!u.orderQueue?.length) u.orderQueue = undefined;
  }

  issueMove(unitIds: string[], x: number, y: number, showPing = false, queue = false): void {
    const list = this.getUnitsByIds(unitIds);
    if (list.length === 0) return;
    const slots = this.formationTargets(list, x, y, 30);
    list.forEach((u, i) => {
      this.assignTravelOrder(u, { type: 'move', targetX: slots[i].x, targetY: slots[i].y }, queue);
    });
    if (showPing) {
      this.spawnVfx({ kind: 'move_ping', x, y, color: '#4ade80', size: 22, maxAge: 0.45 });
      this.onSfx?.('order');
    }
  }

  issueAttackMove(unitIds: string[], x: number, y: number, showPing = false, queue = false): void {
    const list = this.getUnitsByIds(unitIds).filter((u) => !getUnitDef(u.defId).isNonCombatant);
    if (list.length === 0) return;
    const slots = this.formationTargets(list, x, y, 30);
    list.forEach((u, i) => {
      this.assignTravelOrder(u, { type: 'attackMove', targetX: slots[i].x, targetY: slots[i].y }, queue);
    });
    if (showPing) {
      this.spawnVfx({ kind: 'attack_ping', x, y, color: '#fbbf24', size: 24, maxAge: 0.5 });
      this.onSfx?.('order');
    }
  }

  /**
   * Streamlined Right-Click Drag-Box Command:
   * - If hostile units or enemy buildings exist inside the box -> lock onto all enemies in the box & auto-attack them!
   * - If NO enemies exist inside the box -> march to the box center point (attack-move so warriors auto-defend)!
   */
  issueRightBoxCommand(
    unitIds: string[],
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    showPing = true
  ): { mode: 'attack' | 'move'; targetCount: number; centerX: number; centerY: number } {
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const fighters = this.getUnitsByIds(unitIds).filter((u) => !getUnitDef(u.defId).isNonCombatant);
    if (fighters.length === 0) {
      return { mode: 'move', targetCount: 0, centerX: cx, centerY: cy };
    }

    const enemyUnits = this.units.filter(
      (e) =>
        e.alive &&
        (e.team === 1 || e.team === 2) &&
        !e.buffs.some((b) => b.invisible) &&
        this.fog.isWorldVisible(e.x, e.y) &&
        e.x >= minX &&
        e.x <= maxX &&
        e.y >= minY &&
        e.y <= maxY
    );
    const enemyBuildings = this.buildings.filter(
      (b) =>
        b.alive &&
        b.team === 1 &&
        !this.getBuildingDef(b.defId).isWall &&
        this.fog.isWorldExplored(b.x, b.y) &&
        b.x >= minX - 24 &&
        b.x <= maxX + 24 &&
        b.y >= minY - 24 &&
        b.y <= maxY + 24
    );

    const priorityIds = [...enemyUnits.map((e) => e.id), ...enemyBuildings.map((b) => b.id)];

    if (priorityIds.length > 0) {
      for (const u of fighters) {
        u.order = {
          type: 'attackAreaTargets',
          priorityTargetIds: priorityIds,
          targetX: cx,
          targetY: cy,
        };
        u.repathTimer = 0;
      }
      if (showPing) {
        for (const e of enemyUnits) {
          this.spawnVfx({ kind: 'target_lock', x: e.x, y: e.y, color: '#ef4444', size: 22, maxAge: 0.65 });
        }
        for (const b of enemyBuildings) {
          this.spawnVfx({ kind: 'target_lock', x: b.x, y: b.y, color: '#ef4444', size: 32, maxAge: 0.65 });
        }
        this.onSfx?.('attack');
      }
      return { mode: 'attack', targetCount: priorityIds.length, centerX: cx, centerY: cy };
    }

    // No enemies inside right-drag box -> move to center of box & auto-attack on the way!
    this.issueAttackMove(
      fighters.map((u) => u.id),
      cx,
      cy,
      showPing
    );
    return { mode: 'move', targetCount: 0, centerX: cx, centerY: cy };
  }

  issueAttackUnit(unitIds: string[], targetUnitId: string, showPing = false): void {
    const target = this.units.find((u) => u.id === targetUnitId && u.alive);
    if (!target) return;
    const list = this.getUnitsByIds(unitIds).filter((u) => !getUnitDef(u.defId).isNonCombatant);
    if (list.length === 0) return;
    for (const u of list) {
      if (u.id === targetUnitId) continue;
      u.order = { type: 'attackUnit', targetEntityId: targetUnitId };
      u.repathTimer = 0;
    }
    if (showPing) {
      this.spawnVfx({ kind: 'attack_ping', x: target.x, y: target.y, color: '#ef4444', size: 22, maxAge: 0.45 });
      this.onSfx?.('attack');
    }
  }

  issueAttackBuilding(unitIds: string[], targetBuildingId: string, showPing = false): void {
    const target = this.buildings.find((b) => b.id === targetBuildingId && b.alive);
    if (!target) return;
    const list = this.getUnitsByIds(unitIds).filter((u) => !getUnitDef(u.defId).isNonCombatant);
    if (list.length === 0) return;
    for (const u of list) {
      u.order = { type: 'attackBuilding', targetEntityId: targetBuildingId };
      u.repathTimer = 0;
    }
    if (showPing) {
      this.spawnVfx({ kind: 'attack_ping', x: target.x, y: target.y, color: '#ef4444', size: 28, maxAge: 0.45 });
      this.onSfx?.('attack');
    }
  }

  issueStop(unitIds: string[]): void {
    for (const u of this.getUnitsByIds(unitIds)) {
      u.orderQueue = undefined;
      u.order = { type: 'idle' };
      u.path = [];
    }
  }

  issueHold(unitIds: string[]): void {
    for (const u of this.getUnitsByIds(unitIds)) {
      u.orderQueue = undefined;
      u.order = { type: 'hold' };
      u.path = [];
    }
  }

  issuePatrol(unitIds: string[], x: number, y: number): void {
    for (const u of this.getUnitsByIds(unitIds)) {
      u.order = { type: 'patrol', targetX: x, targetY: y, patrolStartX: u.x, patrolStartY: u.y };
      u.path = this.grid.findPath(u.x, u.y, x, y, !!getUnitDef(u.defId).isFlying);
      u.pathIndex = 0;
    }
  }

  issueGatherGold(unitIds: string[], mineId: string): void {
    const mine = this.buildings.find((b) => b.id === mineId && b.alive && this.getBuildingDef(b.defId).isGoldMine);
    if (!mine) return;
    for (const u of this.getUnitsByIds(unitIds)) {
      if (!getUnitDef(u.defId).isWorker) continue;
      u.homeMineId = mine.id;
      u.order = { type: 'gatherGold', targetEntityId: mine.id };
      u.path = this.pathToBuilding(u, mine, false);
      u.pathIndex = 0;
    }
  }

  issueGatherLumber(unitIds: string[], treeId: string): void {
    const tree = this.trees.find((t) => t.id === treeId && t.alive);
    if (!tree) return;
    for (const u of this.getUnitsByIds(unitIds)) {
      if (!getUnitDef(u.defId).isWorker) continue;
      u.order = { type: 'gatherLumber', targetTreeId: tree.id };
      u.path = this.grid.findPath(u.x, u.y, tree.x, tree.y, false);
      u.pathIndex = 0;
    }
  }

  issueRepairOrBuild(unitIds: string[], buildingId: string): void {
    const b = this.buildings.find((x) => x.id === buildingId && x.alive);
    if (!b) return;
    for (const u of this.getUnitsByIds(unitIds)) {
      if (!getUnitDef(u.defId).isWorker || u.team !== b.team) continue;
      u.order = { type: b.completed ? 'repair' : 'build', targetEntityId: b.id };
      u.path = this.pathToBuilding(u, b, false);
      u.pathIndex = 0;
    }
  }

  issueBuild(workerId: string, buildingDefId: string, tileX: number, tileY: number): boolean {
    const worker = this.units.find((u) => u.id === workerId && u.alive);
    if (!worker || !getUnitDef(worker.defId).isWorker) return false;
    const team = this.teams[worker.team];
    const def = BUILDINGS[buildingDefId];
    if (!def || def.faction !== team.faction) return false;
    if (def.requiresTier && team.tier < def.requiresTier) {
      if (worker.team === 0) this.pushAlert(`需要 ${def.requiresTier} 本主城`, '#f87171');
      return false;
    }
    if (team.gold < def.costGold || team.lumber < def.costLumber) {
      if (worker.team === 0) this.pushAlert(`资源不足：${def.costGold}金 ${def.costLumber}木`, '#f87171');
      return false;
    }
    if (!this.canPlaceBuilding(tileX, tileY, def.tileW, def.tileH)) {
      if (worker.team === 0) this.pushAlert('这里无法建造', '#f87171');
      return false;
    }

    team.gold -= def.costGold;
    team.lumber -= def.costLumber;
    const b = this.spawnBuilding(buildingDefId, worker.team, team.faction, tileX, tileY, false);
    worker.order = { type: 'build', targetEntityId: b.id };
    worker.path = this.grid.findPath(worker.x, worker.y, b.x, b.y, false);
    worker.pathIndex = 0;

    if (worker.team === 0) {
      this.onSfx?.('build');
    }
    return true;
  }

  issueSetRally(buildingId: string, x: number, y: number): void {
    const b = this.buildings.find((item) => item.id === buildingId && item.alive);
    if (!b) return;
    b.rallyX = x;
    b.rallyY = y;
    b.rallySet = true;
    const target = this.rallyResourceAt(x, y);
    const color = target?.kind === 'gold' ? '#facc15' : target?.kind === 'lumber' ? '#4ade80' : '#60a5fa';
    this.spawnVfx({ kind: 'move_ping', x, y, color, size: target ? 26 : 20, maxAge: 0.45 });
  }

  /** A gold mine or tree under a rally point, so new workers can go straight to it. */
  rallyResourceAt(x: number, y: number): { kind: 'gold'; id: string } | { kind: 'lumber'; id: string } | null {
    const mine = this.buildings.find(
      (m) =>
        m.alive &&
        this.getBuildingDef(m.defId).isGoldMine &&
        (m.goldRemaining ?? 1) > 0 &&
        Math.abs(m.x - x) <= (m.tileW * TILE_SIZE) / 2 + 10 &&
        Math.abs(m.y - y) <= (m.tileH * TILE_SIZE) / 2 + 10
    );
    if (mine) return { kind: 'gold', id: mine.id };
    const tree = this.findNearestTree(x, y);
    if (tree && Math.hypot(tree.x - x, tree.y - y) < 36) return { kind: 'lumber', id: tree.id };
    return null;
  }

  issueTrainUnit(buildingId: string, unitDefId: string): boolean {
    const b = this.buildings.find((item) => item.id === buildingId && item.alive && item.completed);
    if (!b) return false;
    if (b.queue.length >= 5) return false;
    const bDef = this.getBuildingDef(b.defId);
    if (!bDef.trains?.includes(unitDefId)) return false;

    const uDef = UNITS[unitDefId];
    if (!uDef) return false;
    const team = this.teams[b.team];

    // Check tier & building prerequisites (Exile Camp lets player recruit basic Rifleman early without Blacksmith!)
    if (uDef.requiresTier && team.tier < uDef.requiresTier) {
      if (b.team === 0) this.pushAlert(`需要 ${uDef.requiresTier} 本主城`, '#f87171');
      return false;
    }
    if (uDef.requiresBuilding && b.defId !== 'exile_camp') {
      const hasReq = this.buildings.some((x) => x.alive && x.completed && x.team === b.team && x.defId === uDef.requiresBuilding);
      if (!hasReq) {
        const reqName = BUILDINGS[uDef.requiresBuilding]?.name ?? uDef.requiresBuilding;
        if (b.team === 0) this.pushAlert(`需要先建造 ${reqName}`, '#f87171');
        return false;
      }
    }

    // Hero uniqueness & tier cap (max 1 Hero at T1, 2 Heroes at T2+)
    if (uDef.isHero) {
      const alreadyOwned =
        this.units.some((u) => u.alive && u.team === b.team && u.defId === unitDefId && !u.isIllusion) ||
        team.deadHeroes.some((dh) => dh.defId === unitDefId) ||
        this.buildings.some(
          (x) => x.alive && x.team === b.team && x.queue.some((q) => q.defId === unitDefId)
        );
      if (alreadyOwned) {
        if (b.team === 0) this.pushAlert(`已拥有 ${uDef.name}`, '#f87171');
        return false;
      }
      const totalHeroes =
        this.units.filter((u) => u.alive && u.team === b.team && u.isHero).length +
        team.deadHeroes.length +
        this.buildings.reduce(
          (acc, x) => acc + (x.alive && x.team === b.team ? x.queue.filter((q) => q.kind === 'unit' && UNITS[q.defId]?.isHero).length : 0),
          0
        );
      if (totalHeroes >= team.tier) {
        if (b.team === 0) this.pushAlert(`${team.tier} 本最多 ${team.tier} 位英雄，先升级主城`, '#f87171');
        return false;
      }
    }

    // First hero is free of lumber (classic RTS feel)
    const goldCost = uDef.isHero && team.heroesTrained === 0 ? 350 : uDef.costGold;
    const lumberCost = uDef.isHero && team.heroesTrained === 0 ? 0 : uDef.costLumber;

    if (team.foodUsed + uDef.foodCost > team.foodCap) {
      if (b.team === 0) {
        const limit = this.supplyLimit(0);
        this.pushAlert(
          team.foodCap >= limit
            ? limit < 100
              ? `已达领地人口上限 ${limit}——升级领地主堡可提高`
              : '已达人口上限 100'
            : '人口已满——建造更多人口建筑',
          '#f87171'
        );
      }
      return false;
    }
    if (team.gold < goldCost || team.lumber < lumberCost) {
      if (b.team === 0) this.pushAlert(`资源不足：${goldCost}金 ${lumberCost}木`, '#f87171');
      return false;
    }

    team.gold -= goldCost;
    team.lumber -= lumberCost;
    b.queue.push({
      kind: 'unit',
      defId: unitDefId,
      remaining: uDef.buildTime,
      total: uDef.buildTime,
      costGold: goldCost,
      costLumber: lumberCost,
    });
    this.recomputeSupply(b.team);
    return true;
  }

  issueReviveHero(altarId: string, heroUnitId: string): boolean {
    const altar = this.buildings.find((b) => b.id === altarId && b.alive && b.completed);
    if (!altar || !this.getBuildingDef(altar.defId).isAltar) return false;
    const team = this.teams[altar.team];
    const dead = team.deadHeroes.find((d) => d.unitId === heroUnitId);
    if (!dead) return false;
    if (altar.queue.some((q) => q.kind === 'reviveHero' && q.heroUnitId === heroUnitId)) return false;

    const reviveGold = 200 + dead.level * 40;
    const reviveTime = 14 + dead.level * 2;
    if (team.gold < reviveGold) {
      if (altar.team === 0) this.pushAlert(`复活需要 ${reviveGold} 金`, '#f87171');
      return false;
    }
    team.gold -= reviveGold;
    altar.queue.push({
      kind: 'reviveHero',
      defId: dead.defId,
      heroUnitId: dead.unitId,
      remaining: reviveTime,
      total: reviveTime,
      costGold: reviveGold,
      costLumber: 0,
    });
    return true;
  }

  issueUpgradeTownHall(buildingId: string): boolean {
    const b = this.buildings.find((item) => item.id === buildingId && item.alive && item.completed);
    if (!b || b.queue.length > 0) return false;
    const def = this.getBuildingDef(b.defId);
    if (!def.upgradesTo) return false;
    const nextDef = BUILDINGS[def.upgradesTo];
    if (b.team === 0 && nextDef?.townHallTier && nextDef.townHallTier > this.metaBonuses.caps.techTierCap) {
      this.pushAlert(`🔒 科技上限 ${this.metaBonuses.caps.techTierCap} 本——在领地升级领主堡`, '#fbbf24');
      return false;
    }
    const team = this.teams[b.team];
    const gold = def.upgradeGold ?? 320;
    const lumber = def.upgradeLumber ?? 200;
    const time = def.upgradeTime ?? 35;

    if (team.gold < gold || team.lumber < lumber) {
      if (b.team === 0) this.pushAlert(`资源不足：${gold}金 ${lumber}木`, '#f87171');
      return false;
    }
    team.gold -= gold;
    team.lumber -= lumber;
    b.queue.push({
      kind: 'tierUpgrade',
      defId: def.upgradesTo,
      remaining: time,
      total: time,
      costGold: gold,
      costLumber: lumber,
    });
    return true;
  }

  issueResearch(buildingId: string, upgradeId: string): boolean {
    const b = this.buildings.find((item) => item.id === buildingId && item.alive && item.completed);
    if (!b || b.queue.length >= 3) return false;
    const bDef = this.getBuildingDef(b.defId);
    if (!bDef.researches?.includes(upgradeId)) return false;
    if (b.queue.some((q) => q.kind === 'upgrade' && q.defId === upgradeId)) return false;

    const up = UPGRADES[upgradeId];
    if (!up) return false;
    const team = this.teams[b.team];
    const curLv = team.upgrades[upgradeId] ?? 0;
    if (curLv >= up.maxLevel) return false;
    const reqTier = up.requiresTier[curLv] ?? 1;
    if (team.tier < reqTier) {
      if (b.team === 0) this.pushAlert(`需要 ${reqTier} 本主城`, '#f87171');
      return false;
    }

    const gold = up.costGold[curLv];
    const lumber = up.costLumber[curLv];
    const time = up.researchTime[curLv];
    if (team.gold < gold || team.lumber < lumber) {
      if (b.team === 0) this.pushAlert(`资源不足：${gold}金 ${lumber}木`, '#f87171');
      return false;
    }

    team.gold -= gold;
    team.lumber -= lumber;
    b.queue.push({
      kind: 'upgrade',
      defId: upgradeId,
      remaining: time,
      total: time,
      costGold: gold,
      costLumber: lumber,
    });
    return true;
  }

  cancelQueueItem(buildingId: string, index: number): void {
    const b = this.buildings.find((x) => x.id === buildingId && x.alive);
    if (!b || index < 0 || index >= b.queue.length) return;
    const [removed] = b.queue.splice(index, 1);
    const team = this.teams[b.team];
    team.gold += removed.costGold;
    team.lumber += removed.costLumber;
    this.recomputeSupply(b.team);
  }

  issueLearnAbility(heroId: string, abilityId: string): boolean {
    const hero = this.units.find((u) => u.id === heroId && u.alive && u.isHero);
    const rankCap = hero?.team === 0 ? this.metaBonuses.caps.skillRankCap : 3;
    if (!hero || !canLearnAbility(hero, abilityId, rankCap)) return false;
    hero.abilityLevels[abilityId] = (hero.abilityLevels[abilityId] ?? 0) + 1;
    hero.skillPoints -= 1;
    if (hero.team === 0) {
      this.spawnVfx({ kind: 'levelup', x: hero.x, y: hero.y, color: '#fde047', size: 32, maxAge: 0.7 });
      this.onSfx?.('levelup');
    }
    return true;
  }

  issueCastAbility(heroId: string, abilityId: string, targetX?: number, targetY?: number, targetEntityId?: string): boolean {
    const u = this.units.find((x) => x.id === heroId && x.alive);
    if (!u) return false;
    const ab = ABILITIES[abilityId];
    if (!ab || ab.targetType === 'passive') return false;
    const lv = u.isHero ? (u.abilityLevels[abilityId] ?? 0) : 1;
    if (lv <= 0) return false;

    const cd = u.abilityCooldowns[abilityId] ?? 0;
    if (cd > 0) {
      if (u.team === 0) this.pushAlert(`${ab.name} 冷却中 (${cd.toFixed(1)}s)`, '#94a3b8');
      return false;
    }
    const manaCost = ab.manaCost[lv - 1] ?? 0;
    if (u.mana < manaCost) {
      if (u.team === 0) this.pushAlert(`法力不足（${manaCost}）`, '#60a5fa');
      return false;
    }

    if (ab.targetType === 'none') {
      return this.executeAbilityNow(u, abilityId, lv);
    }

    // Targeted ability: if within range cast immediately, otherwise move into range
    let tx = targetX ?? u.x;
    let ty = targetY ?? u.y;
    if (targetEntityId) {
      const targetUnit = this.units.find((e) => e.id === targetEntityId && e.alive);
      if (targetUnit) {
        tx = targetUnit.x;
        ty = targetUnit.y;
      }
    }

    const dist = Math.hypot(tx - u.x, ty - u.y);
    if (dist <= ab.range + 20) {
      return this.executeAbilityNow(u, abilityId, lv, tx, ty, targetEntityId);
    }

    u.order = { type: 'castAbility', abilityId, targetX: tx, targetY: ty, targetEntityId };
    u.path = this.grid.findPath(u.x, u.y, tx, ty, !!getUnitDef(u.defId).isFlying);
    u.pathIndex = 0;
    return true;
  }

  issuePickupItem(heroId: string, groundItemId: string): boolean {
    const hero = this.units.find((u) => u.id === heroId && u.alive && u.isHero);
    const gi = this.groundItems.find((g) => g.id === groundItemId);
    if (!hero || !gi) return false;
    if (!hero.inventory.some((s) => s === null)) {
      if (hero.team === 0) this.pushAlert('背包已满', '#f87171');
      return false;
    }
    hero.order = { type: 'pickupItem', targetItemId: gi.id, targetX: gi.x, targetY: gi.y };
    hero.path = this.grid.findPath(hero.x, hero.y, gi.x, gi.y, false);
    hero.pathIndex = 0;
    return true;
  }

  issueBuyItem(shopId: string, heroId: string, itemDefId: string): boolean {
    const shop = this.buildings.find((b) => b.id === shopId && b.alive && this.getBuildingDef(b.defId).isShop);
    const hero = this.units.find((u) => u.id === heroId && u.alive && u.isHero);
    const itemDef = ITEMS[itemDefId];
    if (!shop || !hero || !itemDef) return false;

    if (Math.hypot(hero.x - shop.x, hero.y - shop.y) > 260) {
      if (hero.team === 0) this.pushAlert('英雄需靠近商店', '#fbbf24');
      return false;
    }

    const slotIdx = hero.inventory.findIndex((s) => s === null);
    if (slotIdx === -1) {
      if (hero.team === 0) this.pushAlert('背包已满', '#f87171');
      return false;
    }

    const team = this.teams[hero.team];
    if (team.gold < itemDef.goldCost) {
      if (hero.team === 0) this.pushAlert(`金币不足：${itemDef.goldCost}金`, '#f87171');
      return false;
    }

    team.gold -= itemDef.goldCost;
    hero.inventory[slotIdx] = {
      instanceId: this.genId('inv'),
      defId: itemDef.id,
      charges: itemDef.charges ?? 1,
      cooldownRemaining: 0,
    };
    this.spawnVfx({ kind: 'gold', x: hero.x, y: hero.y - 20, color: '#fbbf24', size: 14, text: `+${itemDef.name}`, maxAge: 1.1 });
    if (hero.team === 0) this.onSfx?.('gold');
    return true;
  }

  issueUseItem(heroId: string, slotIndex: number): boolean {
    const hero = this.units.find((u) => u.id === heroId && u.alive && u.isHero);
    if (!hero || slotIndex < 0 || slotIndex >= 6) return false;
    const slot = hero.inventory[slotIndex];
    if (!slot) return false;
    const def = ITEMS[slot.defId];
    if (!def || def.category !== 'consumable' || !def.activeEffect) return false;
    if (slot.cooldownRemaining > 0) return false;

    if (def.activeEffect === 'heal_hp') {
      const val = def.activeValue ?? 250;
      hero.hp = Math.min(hero.maxHp, hero.hp + val);
      this.spawnVfx({ kind: 'heal', x: hero.x, y: hero.y, color: '#4ade80', size: 28, text: `+${val}`, maxAge: 0.9 });
    } else if (def.activeEffect === 'heal_mana') {
      const val = def.activeValue ?? 160;
      hero.mana = Math.min(hero.maxMana, hero.mana + val);
      this.spawnVfx({ kind: 'ring', x: hero.x, y: hero.y, color: '#60a5fa', size: 28, text: `+${val} MP`, maxAge: 0.9 });
    } else if (def.activeEffect === 'scroll_heal') {
      const val = def.activeValue ?? 180;
      for (const ally of this.units) {
        if (!ally.alive || ally.team !== hero.team) continue;
        if (Math.hypot(ally.x - hero.x, ally.y - hero.y) <= 280) {
          ally.hp = Math.min(ally.maxHp, ally.hp + val);
          this.spawnVfx({ kind: 'heal', x: ally.x, y: ally.y, color: '#4ade80', size: 20, maxAge: 0.7 });
        }
      }
      this.spawnVfx({ kind: 'ring', x: hero.x, y: hero.y, color: '#86efac', size: 240, maxAge: 0.6 });
    } else if (def.activeEffect === 'scroll_speed') {
      for (const ally of this.units) {
        if (!ally.alive || ally.team !== hero.team) continue;
        if (Math.hypot(ally.x - hero.x, ally.y - hero.y) <= 280) {
          this.addOrRefreshBuff(ally, {
            id: 'scroll_speed',
            name: '极速行军',
            duration: 10,
            maxDuration: 10,
            moveSpeedMult: def.activeValue ?? 1.35,
          });
        }
      }
      this.spawnVfx({ kind: 'ring', x: hero.x, y: hero.y, color: '#38bdf8', size: 220, maxAge: 0.55 });
    } else if (def.activeEffect === 'town_portal') {
      const hall = this.buildings.find((b) => b.alive && b.team === hero.team && this.getBuildingDef(b.defId).isTownHall);
      if (!hall) return false;
      const group = this.units.filter(
        (a) => a.alive && a.team === hero.team && !getUnitDef(a.defId).isWorker && Math.hypot(a.x - hero.x, a.y - hero.y) <= 280
      );
      this.spawnVfx({ kind: 'ring', x: hero.x, y: hero.y, color: '#60a5fa', size: 220, maxAge: 0.7 });
      group.forEach((u, idx) => {
        const ang = (idx / Math.max(1, group.length)) * Math.PI * 2;
        const t = this.grid.findNearestWalkableTile(
          Math.floor((hall.x + Math.cos(ang) * 90) / TILE_SIZE),
          Math.floor((hall.y + Math.sin(ang) * 90) / TILE_SIZE),
          6,
          !!getUnitDef(u.defId).isFlying
        );
        u.x = t.tx * TILE_SIZE + 16;
        u.y = t.ty * TILE_SIZE + 16;
        u.order = { type: 'idle' };
        u.path = [];
      });
      this.spawnVfx({ kind: 'ring', x: hall.x, y: hall.y, color: '#93c5fd', size: 160, maxAge: 0.8 });
    }

    slot.charges -= 1;
    slot.cooldownRemaining = def.cooldown ?? 3;
    if (slot.charges <= 0) {
      hero.inventory[slotIndex] = null;
    }
    if (hero.team === 0) this.onSfx?.('spell');
    return true;
  }

  // ==========================================
  // ABILITY EXECUTION ENGINE
  // ==========================================

  private executeAbilityNow(
    caster: UnitEntity,
    abilityId: string,
    lv: number,
    targetX?: number,
    targetY?: number,
    targetEntityId?: string
  ): boolean {
    const ab = ABILITIES[abilityId];
    if (!ab) return false;
    const idx = Math.max(0, lv - 1);
    const manaCost = ab.manaCost[idx] ?? 0;
    if (caster.mana < manaCost) return false;

    caster.mana -= manaCost;
    caster.abilityCooldowns[abilityId] = ab.cooldown[idx] ?? 5;
    if (caster.team === 0) this.onSfx?.('spell');

    const tx = targetX ?? caster.x;
    const ty = targetY ?? caster.y;

    switch (abilityId) {
      case 'holy_light': {
        let target = this.units.find((u) => u.id === targetEntityId && u.alive);
        if (!target) {
          target = this.units
            .filter((u) => u.alive && Math.hypot(u.x - tx, u.y - ty) < 90)
            .sort((a, b) => Math.hypot(a.x - tx, a.y - ty) - Math.hypot(b.x - tx, b.y - ty))[0];
        }
        if (!target) return false;
        const val = ab.values[idx];
        if (target.team === caster.team) {
          target.hp = Math.min(target.maxHp, target.hp + val);
          this.spawnVfx({ kind: 'heal', x: target.x, y: target.y, color: '#fde047', size: 34, text: `+${val}`, maxAge: 0.9 });
        } else {
          const dmg = Math.round(val * 0.65);
          this.damageUnit(caster, target, dmg, 'magic');
          this.spawnVfx({ kind: 'ring', x: target.x, y: target.y, color: '#fde047', size: 42, maxAge: 0.55 });
        }
        break;
      }

      case 'divine_shield': {
        const dur = ab.duration?.[idx] ?? 8;
        this.addOrRefreshBuff(caster, {
          id: 'divine_shield',
          name: '圣盾无敌',
          duration: dur,
          maxDuration: dur,
          invulnerable: true,
        });
        this.spawnVfx({ kind: 'ring', x: caster.x, y: caster.y, color: '#fef08a', size: 44, maxAge: 0.65 });
        break;
      }

      case 'resurrection': {
        const healVal = ab.values[0];
        const count = ab.secondaryValues?.[0] ?? 3;
        for (const ally of this.units) {
          if (!ally.alive || ally.team !== caster.team) continue;
          if (Math.hypot(ally.x - caster.x, ally.y - caster.y) <= (ab.radius ?? 320)) {
            ally.hp = Math.min(ally.maxHp, ally.hp + healVal);
            this.spawnVfx({ kind: 'heal', x: ally.x, y: ally.y, color: '#fef08a', size: 28, text: `+${healVal}`, maxAge: 0.9 });
          }
        }
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2;
          const g = this.spawnUnit('spirit_guardian', caster.team, 'human', caster.x + Math.cos(ang) * 52, caster.y + Math.sin(ang) * 52, {
            summonLifetime: 40,
          });
          this.spawnVfx({ kind: 'levelup', x: g.x, y: g.y, color: '#fde047', size: 30, maxAge: 0.6 });
        }
        this.spawnVfx({ kind: 'ring', x: caster.x, y: caster.y, color: '#fef08a', size: 260, maxAge: 0.8 });
        break;
      }

      case 'blizzard': {
        const dmg = ab.values[idx];
        const dur = ab.duration?.[idx] ?? 4.8;
        this.areaEffects.push({
          id: this.genId('ae'),
          kind: 'blizzard',
          team: caster.team,
          sourceId: caster.id,
          x: tx,
          y: ty,
          radius: ab.radius ?? 115,
          duration: dur,
          maxDuration: dur,
          tickTimer: 0.05,
          tickInterval: 0.8,
          damagePerTick: dmg,
          healPerTick: 0,
          slowMult: 0.72,
        });
        this.spawnVfx({ kind: 'ice', x: tx, y: ty, color: '#38bdf8', size: ab.radius ?? 115, maxAge: 0.7 });
        break;
      }

      case 'summon_elemental': {
        const ang = caster.facing;
        const we = this.spawnUnit(
          'water_elemental',
          caster.team,
          'human',
          caster.x + Math.cos(ang) * 44,
          caster.y + Math.sin(ang) * 44,
          { summonLifetime: ab.duration?.[idx] ?? 45 }
        );
        // Scale elemental with ability level
        const scale = 1 + idx * 0.35;
        we.maxHp = Math.round(we.maxHp * scale);
        we.hp = we.maxHp;
        this.addOrRefreshBuff(we, {
          id: 'elem_scale',
          name: `水元素 Lv.${lv}`,
          duration: 99,
          maxDuration: 99,
          attackBonus: idx * 9,
          armorBonus: idx,
        });
        this.spawnVfx({ kind: 'ring', x: we.x, y: we.y, color: '#38bdf8', size: 38, maxAge: 0.6 });
        break;
      }

      case 'mass_teleport': {
        const maxCount = ab.values[0];
        const group = this.units
          .filter((a) => a.alive && a.team === caster.team && !getUnitDef(a.defId).isWorker && Math.hypot(a.x - caster.x, a.y - caster.y) <= (ab.radius ?? 260))
          .slice(0, maxCount);
        this.spawnVfx({ kind: 'ring', x: caster.x, y: caster.y, color: '#818cf8', size: 200, maxAge: 0.65 });
        group.forEach((u, i) => {
          const a = (i / Math.max(1, group.length)) * Math.PI * 2;
          const r = i === 0 ? 0 : 48;
          const tile = this.grid.findNearestWalkableTile(
            Math.floor((tx + Math.cos(a) * r) / TILE_SIZE),
            Math.floor((ty + Math.sin(a) * r) / TILE_SIZE),
            6,
            !!getUnitDef(u.defId).isFlying
          );
          u.x = tile.tx * TILE_SIZE + 16;
          u.y = tile.ty * TILE_SIZE + 16;
          u.path = [];
          u.order = { type: 'idle' };
        });
        this.spawnVfx({ kind: 'ring', x: tx, y: ty, color: '#a5b4fc', size: 150, maxAge: 0.75 });
        break;
      }

      case 'wind_walk': {
        const dur = ab.duration?.[idx] ?? 12;
        this.addOrRefreshBuff(caster, {
          id: 'wind_walk',
          name: '疾风步',
          duration: dur,
          maxDuration: dur,
          invisible: true,
          moveSpeedMult: ab.secondaryValues?.[idx] ?? 1.35,
          backstabBonus: ab.values[idx],
        });
        this.spawnVfx({ kind: 'smoke', x: caster.x, y: caster.y, color: '#e2e8f0', size: 34, maxAge: 0.55 });
        break;
      }

      case 'mirror_image': {
        const count = ab.values[idx];
        caster.buffs = caster.buffs.filter((b) => !b.slowMult && !b.ensnared && !b.stunned);
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2 + 0.8;
          const ill = this.spawnUnit(
            caster.defId,
            caster.team,
            caster.faction,
            caster.x + Math.cos(ang) * 42,
            caster.y + Math.sin(ang) * 42,
            { isIllusion: true, summonLifetime: ab.duration?.[idx] ?? 32 }
          );
          ill.hp = Math.round(caster.hp * 0.75);
          ill.maxHp = caster.maxHp;
          ill.heroLevel = caster.heroLevel;
          this.spawnVfx({ kind: 'smoke', x: ill.x, y: ill.y, color: '#fb923c', size: 28, maxAge: 0.5 });
        }
        break;
      }

      case 'bladestorm': {
        const dur = ab.duration?.[0] ?? 6.5;
        this.addOrRefreshBuff(caster, {
          id: 'bladestorm',
          name: '剑刃风暴',
          duration: dur,
          maxDuration: dur,
          bladestorm: true,
          damagePerSec: ab.values[0],
          moveSpeedMult: 1.12,
        });
        this.spawnVfx({ kind: 'ring', x: caster.x, y: caster.y, color: '#f97316', size: 115, maxAge: 0.6 });
        break;
      }

      case 'chain_lightning': {
        let cur = this.units.find((u) => u.id === targetEntityId && u.alive && u.team !== caster.team);
        if (!cur) {
          cur = this.units
            .filter((u) => u.alive && u.team !== caster.team && u.team !== 3 && Math.hypot(u.x - tx, u.y - ty) < 120)
            .sort((a, b) => Math.hypot(a.x - tx, a.y - ty) - Math.hypot(b.x - tx, b.y - ty))[0];
        }
        if (!cur) return false;
        let dmg = ab.values[idx];
        const maxBounces = ab.secondaryValues?.[idx] ?? 4;
        const hitIds = new Set<string>();
        let prevX = caster.x;
        let prevY = caster.y;

        for (let b = 0; b < maxBounces && cur; b++) {
          hitIds.add(cur.id);
          this.spawnVfx({ kind: 'bolt', x: prevX, y: prevY, x2: cur.x, y2: cur.y, color: '#38bdf8', size: 3, maxAge: 0.35 });
          this.damageUnit(caster, cur, Math.round(dmg), 'magic');
          prevX = cur.x;
          prevY = cur.y;
          dmg *= 0.85;
          cur = this.units
            .filter((u) => u.alive && u.team !== caster.team && u.team !== 3 && !hitIds.has(u.id) && Math.hypot(u.x - prevX, u.y - prevY) <= 210)
            .sort((a, b) => Math.hypot(a.x - prevX, a.y - prevY) - Math.hypot(b.x - prevX, b.y - prevY))[0];
        }
        break;
      }

      case 'feral_spirit': {
        for (let i = 0; i < 2; i++) {
          const ang = caster.facing + (i === 0 ? -0.6 : 0.6);
          const wolf = this.spawnUnit(
            'spirit_wolf',
            caster.team,
            'orc',
            caster.x + Math.cos(ang) * 42,
            caster.y + Math.sin(ang) * 42,
            { summonLifetime: ab.duration?.[idx] ?? 42 }
          );
          const scale = 1 + idx * 0.32;
          wolf.maxHp = Math.round(wolf.maxHp * scale);
          wolf.hp = wolf.maxHp;
          this.addOrRefreshBuff(wolf, {
            id: 'wolf_scale',
            name: `幽灵狼 Lv.${lv}`,
            duration: 99,
            maxDuration: 99,
            attackBonus: idx * 6,
          });
          this.spawnVfx({ kind: 'ring', x: wolf.x, y: wolf.y, color: '#a855f7', size: 28, maxAge: 0.5 });
        }
        break;
      }

      case 'far_sight': {
        const rad = ab.values[idx];
        const dur = ab.duration?.[idx] ?? 14;
        this.areaEffects.push({
          id: this.genId('ae'),
          kind: 'farsight',
          team: caster.team,
          sourceId: caster.id,
          x: tx,
          y: ty,
          radius: rad,
          duration: dur,
          maxDuration: dur,
          tickTimer: 1,
          tickInterval: 1,
          damagePerTick: 0,
          healPerTick: 0,
        });
        // Reveal invisible enemies & reduce armor in zone
        for (const e of this.units) {
          if (e.alive && e.team !== caster.team && Math.hypot(e.x - tx, e.y - ty) <= rad) {
            e.buffs = e.buffs.filter((b) => !b.invisible);
            this.addOrRefreshBuff(e, { id: 'farsight_debuff', name: '鹰眼洞察', duration: 8, maxDuration: 8, armorBonus: -3 });
          }
        }
        this.spawnVfx({ kind: 'ring', x: tx, y: ty, color: '#38bdf8', size: rad, maxAge: 0.9 });
        this.updateFog();
        break;
      }

      case 'earthquake': {
        const dur = ab.duration?.[0] ?? 8;
        this.areaEffects.push({
          id: this.genId('ae'),
          kind: 'earthquake',
          team: caster.team,
          sourceId: caster.id,
          x: tx,
          y: ty,
          radius: ab.radius ?? 160,
          duration: dur,
          maxDuration: dur,
          tickTimer: 0.05,
          tickInterval: 0.8,
          damagePerTick: Math.round(ab.values[0] * 0.8),
          healPerTick: 0,
          slowMult: 0.35,
          buildingMult: 1.5,
        });
        this.spawnVfx({ kind: 'explosion', x: tx, y: ty, color: '#d97706', size: ab.radius ?? 160, maxAge: 0.8 });
        break;
      }

      // Caster & Unit abilities
      case 'priest_heal': {
        const target = this.units.find((u) => u.id === targetEntityId && u.alive && u.team === caster.team);
        if (!target) return false;
        target.hp = Math.min(target.maxHp, target.hp + ab.values[0]);
        this.spawnVfx({ kind: 'heal', x: target.x, y: target.y, color: '#4ade80', size: 18, maxAge: 0.55 });
        break;
      }

      case 'sorc_slow': {
        const target = this.units.find((u) => u.id === targetEntityId && u.alive && u.team !== caster.team);
        if (!target) return false;
        this.addOrRefreshBuff(target, {
          id: 'sorc_slow',
          name: '奥术缓速',
          duration: ab.duration?.[0] ?? 8,
          maxDuration: ab.duration?.[0] ?? 8,
          slowMult: 0.6,
          attackSpeedMult: 0.72,
        });
        this.spawnVfx({ kind: 'ring', x: target.x, y: target.y, color: '#a855f7', size: 22, maxAge: 0.45 });
        break;
      }

      case 'bloodlust': {
        const target = this.units.find((u) => u.id === targetEntityId && u.alive && u.team === caster.team);
        if (!target) return false;
        this.addOrRefreshBuff(target, {
          id: 'bloodlust',
          name: '嗜血狂怒',
          duration: ab.duration?.[0] ?? 15,
          maxDuration: ab.duration?.[0] ?? 15,
          attackSpeedMult: 1.35,
          moveSpeedMult: 1.2,
        });
        this.spawnVfx({ kind: 'ring', x: target.x, y: target.y, color: '#ef4444', size: 24, maxAge: 0.45 });
        break;
      }

      case 'healing_ward': {
        const dur = ab.duration?.[0] ?? 12;
        this.areaEffects.push({
          id: this.genId('ae'),
          kind: 'healing_ward',
          team: caster.team,
          sourceId: caster.id,
          x: tx,
          y: ty,
          radius: ab.radius ?? 150,
          duration: dur,
          maxDuration: dur,
          tickTimer: 0.2,
          tickInterval: 1.0,
          damagePerTick: 0,
          healPerTick: ab.values[0],
        });
        this.spawnVfx({ kind: 'heal', x: tx, y: ty, color: '#4ade80', size: 42, maxAge: 0.7 });
        break;
      }

      case 'ensnare': {
        const target = this.units.find((u) => u.id === targetEntityId && u.alive && u.team !== caster.team);
        if (!target) return false;
        this.addOrRefreshBuff(target, {
          id: 'ensnare',
          name: '诱捕定身',
          duration: ab.duration?.[0] ?? 4,
          maxDuration: ab.duration?.[0] ?? 4,
          ensnared: true,
        });
        this.spawnVfx({ kind: 'ring', x: target.x, y: target.y, color: '#cbd5e1', size: 26, maxAge: 0.5 });
        break;
      }
    }

    if (caster.order.type === 'castAbility') {
      caster.order = { type: 'idle' };
    }
    return true;
  }

  /**
   * Prologue: before the first gold mine is taken, loyal villagers donate a trickle of gold to the
   * exile camp, so losing a few early soldiers can never leave the player unable to recruit.
   */
  private tickExileStipend(dt: number): void {
    this.stipendTimer += dt;
    if (this.stipendTimer < 4) return;
    this.stipendTimer -= 4;
    const camp = this.buildings.find((b) => b.alive && b.team === 0 && b.defId === 'exile_camp');
    if (!camp) return;
    this.teams[0].gold += 6;
    this.spawnVfx({ kind: 'gold', x: camp.x, y: camp.y - 34, color: '#fbbf24', size: 11, text: '+6', maxAge: 0.8 });
  }

  private addOrRefreshBuff(u: UnitEntity, buff: UnitEntity['buffs'][number]): void {
    const idx = u.buffs.findIndex((b) => b.id === buff.id);
    if (idx >= 0) {
      u.buffs[idx] = buff;
    } else {
      u.buffs.push(buff);
    }
  }

  // ==========================================
  // MAIN SIMULATION STEP
  // ==========================================

  /** Presentation-only sounds triggered by the view (weather, UI). */
  playSfx(event: Parameters<SfxCallback>[0], detail?: string): void {
    this.onSfx?.(event, detail);
  }

  private sampleArmy(): void {
    const supply = (team: number) =>
      this.units.reduce((sum, u) => {
        if (!u.alive || u.team !== team || u.isIllusion) return sum;
        const d = getUnitDef(u.defId);
        return d.isNonCombatant ? sum : sum + (u.isHero ? 5 : Math.max(1, d.foodCost));
      }, 0);
    this.armyHistory.push({ t: this.elapsedTime, you: supply(0), foe: supply(1) });
    // Sample densely early, then thin out so long matches stay a small array
    this.nextArmySample = this.elapsedTime + (this.armyHistory.length < 60 ? 5 : 10);
  }

  step(rawDt: number): void {
    if (this.paused) return;
    if (this.matchEnded) {
      // The battle is decided: only let the last explosions and smoke play out, in slow motion
      this.updateVfx(Math.min(0.05, rawDt) * 0.45);
      return;
    }
    const dt = Math.min(0.05, rawDt) * this.gameSpeed;
    this.elapsedTime += dt;
    if (this.elapsedTime >= this.nextArmySample) this.sampleArmy();

    // 1. Update Buildings (queues, tower attacks, fountains)
    this.updateBuildings(dt);
    if (this.map.isStoryTutorial && !this.outpostCaptured) this.tickExileStipend(dt);

    // 2. Update Units (stats, buffs, orders, movement, combat, harvesting)
    this.updateUnits(dt);

    // 3. Soft unit collision separation
    this.resolveUnitSeparation(dt);

    // 4. Projectiles & Area Effects & VFX
    this.updateProjectiles(dt);
    this.updateAreaEffects(dt);
    this.updateVfx(dt);

    // 5. AI decision tick (disabled in Story Tutorial where enemy garrisons are finite & zone-bounded!)
    if (!this.map.isStoryTutorial && !this.map.rules?.noEnemyBase) {
      this.ai.update(this, dt);
    }
    if (this.map.rules) {
      this.tickChapter(dt);
      this.ai.updateStoryHeroes(this, dt);
    }

    // 6. Fog of War refresh
    this.fogTimer -= dt;
    if (this.fogTimer <= 0) {
      this.fogTimer = 0.14;
      this.updateFog();
    }

    // 7. Prune expired alerts & check win/loss
    this.alerts = this.alerts.filter((a) => this.elapsedTime - a.time < 6.5);
    this.checkMatchEnd();
  }

  updateFog(): void {
    this.fog.updateForTeam(
      0,
      this.units,
      this.buildings,
      this.areaEffects,
      (u) => getUnitDef(u.defId).sightRange,
      (b) => this.getBuildingDef(b.defId).sightRange
    );
  }

  private updateBuildings(dt: number): void {
    for (const b of this.buildings) {
      if (!b.alive) continue;
      const def = this.getBuildingDef(b.defId);

      // Healing Fountain passive aura
      if (def.isFountain) {
        for (const u of this.units) {
          if (!u.alive || u.team === 2 || u.team === 3) continue;
          if (Math.hypot(u.x - b.x, u.y - b.y) <= 210) {
            if (this.elapsedTime - u.lastHitTime > 2.0) {
              u.hp = Math.min(u.maxHp, u.hp + 26 * dt);
              if (u.maxMana > 0) u.mana = Math.min(u.maxMana, u.mana + 14 * dt);
            }
          }
        }
        continue;
      }

      if (!b.completed) continue;

      // Production / Research / Upgrade queue
      if (b.queue.length > 0) {
        const front = b.queue[0];
        front.remaining -= dt;
        if (front.remaining <= 0) {
          b.queue.shift();
          this.completeQueueItem(b, front);
        }
      }

      // Defensive Tower / Burrow auto-attack
      if (def.attackMax && def.attackRange) {
        b.attackCooldown = Math.max(0, b.attackCooldown - dt);
        if (b.attackCooldown <= 0) {
          const teamState = this.teams[b.team];
          let extraRange = 0;
          if (b.faction === 'human' && (teamState?.upgrades['h_long_rifles'] ?? 0) > 0) {
            extraRange = UPGRADES['h_long_rifles'].valuePerLevel;
          }
          const range = def.attackRange + extraRange;
          const target = this.findNearestEnemyUnit(b.team, b.x, b.y, range, false);
          if (target) {
            b.attackCooldown = def.attackCooldown ?? 1.1;
            let raw = (def.attackMin ?? 15) + Math.floor(this.rng() * ((def.attackMax ?? 22) - (def.attackMin ?? 15) + 1));
            if (b.faction === 'orc' && (teamState?.upgrades['o_spiked_towers'] ?? 0) > 0) {
              raw = Math.round(raw * (1 + UPGRADES['o_spiked_towers'].valuePerLevel));
            }
            this.projectiles.push({
              id: this.genId('p'),
              type: def.projectileType ?? 'arrow',
              team: b.team,
              sourceId: b.id,
              x: b.x,
              y: b.y - 24,
              startX: b.x,
              startY: b.y - 24,
              targetX: target.x,
              targetY: target.y,
              targetId: target.id,
              speed: 440,
              damage: raw,
              attackType: def.attackType ?? 'pierce',
              splashRadius: 0,
              arcHeight: 16,
              progress: 0,
              alive: true,
            });
          }
        }
      }
    }
  }

  private completeQueueItem(b: BuildingEntity, item: BuildingEntity['queue'][number]): void {
    const team = this.teams[b.team];
    if (item.kind === 'unit') {
      const uDef = UNITS[item.defId];
      const spawnX = b.x + (b.rallyX >= b.x ? 1 : -1) * (b.tileW * TILE_SIZE * 0.55);
      const spawnY = b.y + (b.rallyY >= b.y ? 1 : -1) * (b.tileH * TILE_SIZE * 0.55);
      const u = this.spawnUnit(item.defId, b.team, team.faction, spawnX, spawnY);
      team.stats.unitsTrained += 1;
      if (uDef.isHero) {
        team.heroesTrained += 1;
        if (b.team === 0) {
          this.pushAlert(`英雄 ${uDef.name} 加入战斗！`, '#fde047', u.x, u.y);
          this.onSfx?.('levelup');
        }
      } else if (b.team === 0) {
        this.onSfx?.('complete');
      }

      // Send newly trained unit to rally point (workers automatically gather nearby resources!)
      const rallyRes = uDef.isWorker && b.rallySet ? this.rallyResourceAt(b.rallyX, b.rallyY) : null;
      if (rallyRes?.kind === 'gold' && (this.outpostCaptured || !this.map.isStoryTutorial)) {
        this.issueGatherGold([u.id], rallyRes.id);
      } else if (rallyRes?.kind === 'lumber') {
        this.issueGatherLumber([u.id], rallyRes.id);
      } else if (uDef.isWorker) {
        const ownedMine = this.buildings.find(
          (m) => m.alive && this.getBuildingDef(m.defId).isGoldMine && Math.hypot(m.x - b.x, m.y - b.y) < 360
        );
        const treeNear = this.findNearestTree(b.x, b.y);
        // Auto-balance: fill the mine up to saturation, then send new workers to the trees
        const mineSaturated = ownedMine ? this.countGoldMiners(b.team, ownedMine.id) >= GOLD_MINE_SATURATION : true;
        if (ownedMine && (!mineSaturated || !treeNear) && (this.outpostCaptured || !this.map.isStoryTutorial)) {
          this.issueGatherGold([u.id], ownedMine.id);
        } else if (treeNear) {
          this.issueGatherLumber([u.id], treeNear.id);
        } else {
          this.issueMove([u.id], b.rallyX, b.rallyY);
        }
      } else {
        this.issueAttackMove([u.id], b.rallyX, b.rallyY);
      }
      this.recomputeSupply(b.team);
    } else if (item.kind === 'reviveHero') {
      const idx = team.deadHeroes.findIndex((d) => d.unitId === item.heroUnitId);
      if (idx >= 0) {
        const [dead] = team.deadHeroes.splice(idx, 1);
        const revived = this.spawnUnit(dead.defId, b.team, team.faction, b.x, b.y + 68, {
          startingLevel: dead.level,
        });
        revived.heroXp = dead.xp;
        revived.inventory = dead.inventory;
        revived.abilityLevels = dead.abilityLevels;
        revived.skillPoints = dead.skillPoints;
        this.spawnVfx({ kind: 'levelup', x: revived.x, y: revived.y, color: '#fde047', size: 42, maxAge: 0.8 });
        if (b.team === 0) {
          this.pushAlert(`${UNITS[dead.defId].name} 已复活`, '#fde047', revived.x, revived.y);
          this.onSfx?.('levelup');
        }
      }
    } else if (item.kind === 'tierUpgrade') {
      const nextDef = BUILDINGS[item.defId];
      if (nextDef) {
        const ratio = b.hp / b.maxHp;
        b.defId = nextDef.id;
        b.maxHp = nextDef.maxHp;
        b.hp = Math.max(b.hp, Math.round(nextDef.maxHp * ratio));
        this.recomputeSupply(b.team);
        this.spawnVfx({ kind: 'levelup', x: b.x, y: b.y, color: '#fbbf24', size: 65, maxAge: 0.9 });
        if (b.team === 0) {
          this.pushAlert(`主城升级：${nextDef.name}`, '#fbbf24', b.x, b.y);
          this.onSfx?.('levelup');
        }
      }
    } else if (item.kind === 'upgrade') {
      team.upgrades[item.defId] = (team.upgrades[item.defId] ?? 0) + 1;
      if (b.team === 0) {
        const up = UPGRADES[item.defId];
        this.pushAlert(`研发完成：${up.name} ${team.upgrades[item.defId]}`, '#38bdf8', b.x, b.y);
        this.onSfx?.('complete');
      }
    }
  }

  private updateUnits(dt: number): void {
    for (const u of this.units) {
      if (!u.alive) continue;

      const def = getUnitDef(u.defId);
      const teamState = this.teams[u.team];
      const stats = computeUnitEffectiveStats(u, teamState, this.units, u.team === 0 ? this.metaBonuses : undefined);

      // Update dynamic maxHp / maxMana
      if (stats.maxHp !== u.maxHp) {
        const diff = stats.maxHp - u.maxHp;
        u.maxHp = stats.maxHp;
        if (diff > 0) u.hp = Math.min(u.maxHp, u.hp + diff);
        else u.hp = Math.min(u.maxHp, u.hp);
      }
      if (stats.maxMana !== u.maxMana) {
        u.maxMana = stats.maxMana;
        u.mana = Math.min(u.maxMana, u.mana);
      }

      // Regen
      if (u.hp < u.maxHp) u.hp = Math.min(u.maxHp, u.hp + stats.hpRegen * dt);
      if (u.maxMana > 0 && u.mana < u.maxMana) u.mana = Math.min(u.maxMana, u.mana + stats.manaRegen * dt);

      // Timers & cooldowns
      u.attackCooldown = Math.max(0, u.attackCooldown - dt);
      u.attackAnimTimer = Math.max(0, u.attackAnimTimer - dt);
      u.repathTimer = Math.max(0, u.repathTimer - dt);
      for (const k of Object.keys(u.abilityCooldowns)) {
        u.abilityCooldowns[k] = Math.max(0, u.abilityCooldowns[k] - dt);
      }
      for (const slot of u.inventory) {
        if (slot && slot.cooldownRemaining > 0) {
          slot.cooldownRemaining = Math.max(0, slot.cooldownRemaining - dt);
        }
      }

      // Summon / Illusion lifetime
      if (u.summonLifetime !== undefined) {
        u.summonLifetime -= dt;
        if (u.summonLifetime <= 0) {
          u.alive = false;
          this.spawnVfx({ kind: 'smoke', x: u.x, y: u.y, color: '#94a3b8', size: 22, maxAge: 0.45 });
          this.selectedUnitIds.delete(u.id);
          continue;
        }
      }

      // Buffs & Bladestorm DoT
      for (let i = u.buffs.length - 1; i >= 0; i--) {
        const bf = u.buffs[i];
        bf.duration -= dt;
        if (bf.healPerSec) u.hp = Math.min(u.maxHp, u.hp + bf.healPerSec * dt);
        if (bf.bladestorm && bf.damagePerSec) {
          u.facing += dt * 16;
          // Tick damage smoothly
          for (const enemy of this.units) {
            if (!enemy.alive || enemy.team === u.team || enemy.team === 3) continue;
            if (Math.hypot(enemy.x - u.x, enemy.y - u.y) <= 115) {
              this.damageUnit(u, enemy, bf.damagePerSec * dt, 'hero', true);
            }
          }
        }
        if (bf.duration <= 0) u.buffs.splice(i, 1);
      }

      if (stats.stunned) {
        u.vx = 0;
        u.vy = 0;
        continue;
      }

      // Caster auto-cast logic (Priest Heal, Sorceress Slow, Shaman Bloodlust, Witch Doctor Ward)
      if (def.isCaster && u.team !== 2) {
        this.tryAutoCast(u, def);
      }
      if (u.isHero && u.team === 0 && this.heroAutoCast && !u.isIllusion) this.tryHeroAutoCast(u);

      // Neutral Creep & Campaign Garrison Zone Leashing (keeps tutorial enemies strictly inside their territory!)
      if (u.guardX !== undefined && u.guardY !== undefined) {
        const maxDist = u.zoneRadius ? u.zoneRadius * 1.25 : 360;
        const distGuard = Math.hypot(u.x - u.guardX, u.y - u.guardY);
        if (distGuard > maxDist) {
          u.order = { type: 'move', targetX: u.guardX, targetY: u.guardY };
          u.path = this.grid.findPath(u.x, u.y, u.guardX, u.guardY, !!def.isFlying);
          u.pathIndex = 0;
          u.hp = Math.min(u.maxHp, u.hp + 35 * dt);
        }
      }

      // Protagonist low HP alert!
      if (u.isProtagonist && u.hp < u.maxHp * 0.3 && this.elapsedTime - this.lowHpWarningTime > 12) {
        this.lowHpWarningTime = this.elapsedTime;
        this.pushAlert('⚠️ 主角危险！快撤退或治疗', '#ef4444', u.x, u.y);
        this.onSfx?.('alert');
      }

      // Execute current order
      this.stepUnitOrder(u, def, stats, dt);
    }
  }

  /**
   * Helper for new players: a hero in a fight uses its basic spells (heal the wounded, shield at
   * low health, blizzard a clump, summon...). Ultimates stay manual; spells are only cast when
   * already in range, so the player's own order is never replaced.
   */
  private tryHeroAutoCast(h: UnitEntity): void {
    const next = this.nextHeroCastCheck.get(h.id) ?? 0;
    if (this.elapsedTime < next) return;
    this.nextHeroCastCheck.set(h.id, this.elapsedTime + 0.4);
    const abilities = UNITS[h.defId]?.abilities;
    if (!abilities) return;
    const foes = this.units.filter(
      (e) => e.alive && e.team !== h.team && e.team !== 3 && Math.hypot(e.x - h.x, e.y - h.y) < 330 && !getUnitDef(e.defId).isWorker
    );
    if (foes.length === 0) return;
    const retreating = h.order.type === 'move';
    // The life-saver goes first: shield before trying to heal through the damage
    const ordered = [...abilities].sort((a, b) => Number(b === 'divine_shield') - Number(a === 'divine_shield'));
    for (const abId of ordered) {
      const ab = ABILITIES[abId];
      const lv = h.abilityLevels[abId] ?? 0;
      if (!ab || lv <= 0 || ab.isUltimate || !HERO_AUTOCAST_SPELLS.has(abId)) continue;
      if ((h.abilityCooldowns[abId] ?? 0) > 0 || h.mana < (ab.manaCost[lv - 1] ?? 0)) continue;
      if (retreating && abId !== 'divine_shield') continue;
      const inRange = (x: number, y: number) => Math.hypot(x - h.x, y - h.y) <= ab.range + 10;
      switch (abId) {
        case 'holy_light': {
          const hurt = this.units
            .filter((a) => a.alive && a.team === h.team && !a.isIllusion && a.hp < a.maxHp * 0.6 && inRange(a.x, a.y))
            .sort((a, b) => Number(!!b.isHero) - Number(!!a.isHero) || a.hp / a.maxHp - b.hp / b.maxHp)[0];
          if (hurt && this.executeAbilityNow(h, abId, lv, hurt.x, hurt.y, hurt.id)) return;
          break;
        }
        case 'divine_shield':
          if (h.hp < h.maxHp * 0.35 && this.executeAbilityNow(h, abId, lv)) return;
          break;
        case 'blizzard': {
          const r = ab.radius ?? 110;
          let best: UnitEntity | null = null;
          let bestN = 0;
          for (const f of foes) {
            if (!inRange(f.x, f.y)) continue;
            const n = foes.filter((o) => Math.hypot(o.x - f.x, o.y - f.y) <= r).length;
            if (n > bestN) {
              bestN = n;
              best = f;
            }
          }
          if (best && bestN >= 3 && this.executeAbilityNow(h, abId, lv, best.x, best.y)) return;
          break;
        }
        case 'summon_elemental':
        case 'feral_spirit':
        case 'mirror_image':
          if (foes.length >= 2 && this.executeAbilityNow(h, abId, lv)) return;
          break;
        case 'chain_lightning': {
          const t = foes.filter((f) => inRange(f.x, f.y)).sort((a, b) => Math.hypot(a.x - h.x, a.y - h.y) - Math.hypot(b.x - h.x, b.y - h.y))[0];
          if (t && foes.length >= 2 && this.executeAbilityNow(h, abId, lv, t.x, t.y, t.id)) return;
          break;
        }
        default:
          break;
      }
    }
  }

  private tryAutoCast(u: UnitEntity, def: ReturnType<typeof getUnitDef>): void {
    const abId = def.autoCastAbility ?? (def.abilities?.[0]);
    if (!abId) return;
    const ab = ABILITIES[abId];
    if (!ab) return;
    if ((u.abilityCooldowns[abId] ?? 0) > 0 || u.mana < ab.manaCost[0]) return;

    if (abId === 'priest_heal') {
      const hurt = this.units.find(
        (a) => a.alive && a.team === u.team && a.hp < a.maxHp * 0.85 && Math.hypot(a.x - u.x, a.y - u.y) <= ab.range
      );
      if (hurt) this.executeAbilityNow(u, abId, 1, hurt.x, hurt.y, hurt.id);
    } else if (abId === 'sorc_slow') {
      const foe = this.units.find(
        (e) =>
          e.alive &&
          e.team !== u.team &&
          e.team !== 3 &&
          !e.buffs.some((b) => b.id === 'sorc_slow') &&
          Math.hypot(e.x - u.x, e.y - u.y) <= ab.range
      );
      if (foe) this.executeAbilityNow(u, abId, 1, foe.x, foe.y, foe.id);
    } else if (abId === 'bloodlust') {
      const ally = this.units.find(
        (a) =>
          a.alive &&
          a.team === u.team &&
          !getUnitDef(a.defId).isWorker &&
          !a.buffs.some((b) => b.id === 'bloodlust') &&
          (a.order.type === 'attackUnit' || a.order.type === 'attackMove' || this.elapsedTime - a.lastHitTime < 4) &&
          Math.hypot(a.x - u.x, a.y - u.y) <= ab.range
      );
      if (ally) this.executeAbilityNow(u, abId, 1, ally.x, ally.y, ally.id);
    } else if (abId === 'healing_ward') {
      const hurtCount = this.units.filter(
        (a) => a.alive && a.team === u.team && a.hp < a.maxHp * 0.78 && Math.hypot(a.x - u.x, a.y - u.y) <= 180
      ).length;
      if (hurtCount >= 2) this.executeAbilityNow(u, abId, 1, u.x, u.y);
    }
  }

  private stepUnitOrder(
    u: UnitEntity,
    def: ReturnType<typeof getUnitDef>,
    stats: ReturnType<typeof computeUnitEffectiveStats>,
    dt: number
  ): void {
    const order = u.order;
    const isBladestorm = u.buffs.some((b) => b.bladestorm);
    // Velocity only reflects movement made this tick (drives walk animation and traffic handling)
    u.vx = 0;
    u.vy = 0;

    if (order.type === 'idle' || order.type === 'hold') {
      if (!def.isWorker && !def.isNonCombatant && !isBladestorm) {
        const scanRadius =
          order.type === 'hold'
            ? stats.attackRange + 12
            : u.zoneRadius
              ? Math.min(u.zoneRadius, 240)
              : u.team === 2
                ? 195
                : Math.max(230, stats.attackRange + 45);
        const foe = this.findNearestEnemyUnit(u.team, u.x, u.y, scanRadius, false);
        if (foe) {
          if (order.type === 'hold') {
            this.performAttackUnit(u, def, stats, foe);
          } else {
            u.order = { type: 'attackUnit', targetEntityId: foe.id };
          }
          return;
        }
        if (order.type === 'idle' && u.team !== 2 && !u.zoneId) {
          const foeB = this.findNearestEnemyBuilding(u.team, u.x, u.y, 205);
          if (foeB) {
            u.order = { type: 'attackBuilding', targetEntityId: foeB.id };
          }
        }
      }
      return;
    }

    // Right-drag tactical target-lock order! Focuses all locked enemies inside the right-drag box!
    if (order.type === 'attackAreaTargets') {
      const ids = order.priorityTargetIds ?? [];
      // Find closest alive unit among locked targets first, then locked buildings
      let targetU: UnitEntity | null = null;
      let bestD = Infinity;
      for (const id of ids) {
        const cand = this.units.find((e) => e.id === id && e.alive && !e.buffs.some((b) => b.invisible));
        if (cand) {
          const d = Math.hypot(cand.x - u.x, cand.y - u.y);
          if (d < bestD) {
            bestD = d;
            targetU = cand;
          }
        }
      }
      if (targetU) {
        const reach = stats.attackRange + getUnitDef(targetU.defId).radius + def.radius * 0.4;
        if (bestD <= reach) {
          u.path = [];
          if (!isBladestorm) this.performAttackUnit(u, def, stats, targetU);
        } else {
          if (u.repathTimer <= 0 || u.pathIndex >= u.path.length) {
            u.path = this.grid.findPath(u.x, u.y, targetU.x, targetU.y, !!def.isFlying);
            u.pathIndex = 0;
            u.repathTimer = 0.45;
          }
          this.followPath(u, stats.moveSpeed, dt);
        }
        return;
      }

      // Check locked buildings
      let targetB: BuildingEntity | null = null;
      bestD = Infinity;
      for (const id of ids) {
        const cand = this.buildings.find((b) => b.id === id && b.alive);
        if (cand) {
          const d = this.distToBuildingEdge(u.x, u.y, cand);
          if (d < bestD) {
            bestD = d;
            targetB = cand;
          }
        }
      }
      if (targetB) {
        const reach = stats.attackRange + def.radius + 14;
        if (bestD <= reach) {
          u.path = [];
          if (!isBladestorm) this.performAttackBuilding(u, def, stats, targetB);
        } else {
          if (u.repathTimer <= 0 || u.pathIndex >= u.path.length) {
            u.path = this.pathToBuilding(u, targetB, !!def.isFlying);
            u.pathIndex = 0;
            u.repathTimer = 0.55;
          }
          this.followPath(u, stats.moveSpeed, dt);
        }
        return;
      }

      // All locked targets eliminated -> stay alert at center!
      u.order = { type: 'idle' };
      return;
    }

    if (order.type === 'move') {
      const arrived = this.followPath(u, stats.moveSpeed, dt);
      if (arrived && !this.continueTravel(u, def)) this.advanceOrderQueue(u);
      return;
    }

    if (order.type === 'attackMove' || order.type === 'patrol') {
      // Check for nearby enemies while advancing
      if (!def.isWorker && !isBladestorm) {
        const foe = this.findNearestEnemyUnit(u.team, u.x, u.y, Math.max(210, stats.attackRange + 35), false);
        if (foe) {
          const dist = Math.hypot(foe.x - u.x, foe.y - u.y);
          if (dist <= stats.attackRange + getUnitDef(foe.defId).radius) {
            this.performAttackUnit(u, def, stats, foe);
          } else {
            this.chaseToward(u, foe.x, foe.y, stats.moveSpeed, dt, !!def.isFlying);
          }
          return;
        }
        const foeB = this.findNearestEnemyBuilding(u.team, u.x, u.y, Math.max(195, stats.attackRange + 40));
        if (foeB) {
          const edge = this.distToBuildingEdge(u.x, u.y, foeB);
          if (edge <= stats.attackRange + def.radius + 10) {
            this.performAttackBuilding(u, def, stats, foeB);
          } else {
            this.chaseToward(u, foeB.x, foeB.y, stats.moveSpeed, dt, !!def.isFlying);
          }
          return;
        }
      }

      // Back on the march after a skirmish: make sure the path still leads to the order target
      if (u.chasing && order.targetX !== undefined && order.targetY !== undefined) {
        u.chasing = false;
        u.path = this.grid.findPath(u.x, u.y, order.targetX, order.targetY, !!def.isFlying);
        u.pathIndex = 0;
      }

      const arrived = this.followPath(u, stats.moveSpeed, dt);
      if (arrived) {
        if (order.type === 'patrol' && order.patrolStartX !== undefined && order.patrolStartY !== undefined) {
          const nx = order.patrolStartX;
          const ny = order.patrolStartY;
          u.order = { type: 'patrol', targetX: nx, targetY: ny, patrolStartX: order.targetX, patrolStartY: order.targetY };
          u.path = this.grid.findPath(u.x, u.y, nx, ny, !!def.isFlying);
          u.pathIndex = 0;
        } else if (!this.continueTravel(u, def)) {
          this.advanceOrderQueue(u);
        }
      }
      return;
    }

    if (order.type === 'attackUnit') {
      const target = this.units.find((e) => e.id === order.targetEntityId && e.alive);
      if (!target || (target.buffs.some((b) => b.invisible) && target.team !== u.team)) {
        u.order = { type: 'idle' };
        return;
      }
      const dist = Math.hypot(target.x - u.x, target.y - u.y);
      const reach = stats.attackRange + getUnitDef(target.defId).radius + def.radius * 0.4;
      if (dist <= reach) {
        u.path = [];
        if (!isBladestorm) this.performAttackUnit(u, def, stats, target);
      } else {
        if (u.repathTimer <= 0) {
          u.path = this.grid.findPath(u.x, u.y, target.x, target.y, !!def.isFlying);
          u.pathIndex = 0;
          u.repathTimer = 0.45;
        }
        this.followPath(u, stats.moveSpeed, dt);
      }
      return;
    }

    if (order.type === 'attackBuilding') {
      const target = this.buildings.find((b) => b.id === order.targetEntityId && b.alive);
      if (!target) {
        u.order = { type: 'idle' };
        return;
      }
      const dist = this.distToBuildingEdge(u.x, u.y, target);
      const reach = stats.attackRange + def.radius + 14;
      if (dist <= reach) {
        u.path = [];
        if (!isBladestorm) this.performAttackBuilding(u, def, stats, target);
      } else {
        if (u.repathTimer <= 0 || u.pathIndex >= u.path.length) {
          u.path = this.grid.findPath(u.x, u.y, target.x, target.y, !!def.isFlying);
          u.pathIndex = 0;
          u.repathTimer = 0.6;
        }
        this.followPath(u, stats.moveSpeed, dt);
      }
      return;
    }

    if (order.type === 'castAbility' && order.abilityId) {
      const ab = ABILITIES[order.abilityId];
      if (!ab) {
        u.order = { type: 'idle' };
        return;
      }
      let tx = order.targetX ?? u.x;
      let ty = order.targetY ?? u.y;
      if (order.targetEntityId) {
        const te = this.units.find((e) => e.id === order.targetEntityId && e.alive);
        if (!te) {
          u.order = { type: 'idle' };
          return;
        }
        tx = te.x;
        ty = te.y;
      }
      if (Math.hypot(tx - u.x, ty - u.y) <= ab.range + 12) {
        const lv = u.isHero ? (u.abilityLevels[order.abilityId] ?? 0) : 1;
        this.executeAbilityNow(u, order.abilityId, lv, tx, ty, order.targetEntityId);
      } else {
        this.followPath(u, stats.moveSpeed, dt);
      }
      return;
    }

    if (order.type === 'pickupItem') {
      const gi = this.groundItems.find((g) => g.id === order.targetItemId);
      if (!gi) {
        u.order = { type: 'idle' };
        return;
      }
      if (Math.hypot(gi.x - u.x, gi.y - u.y) <= 34) {
        const slotIdx = u.inventory.findIndex((s) => s === null);
        if (slotIdx !== -1) {
          const itemDef = ITEMS[gi.defId];
          u.inventory[slotIdx] = {
            instanceId: this.genId('inv'),
            defId: gi.defId,
            charges: itemDef?.charges ?? 1,
            cooldownRemaining: 0,
          };
          this.groundItems = this.groundItems.filter((g) => g.id !== gi.id);
          this.spawnVfx({ kind: 'gold', x: u.x, y: u.y - 18, color: '#fbbf24', size: 13, text: `拾取 ${itemDef?.name ?? ''}`, maxAge: 1.2 });
          if (u.team === 0) this.onSfx?.('gold');
        }
        u.order = { type: 'idle' };
      } else {
        this.followPath(u, stats.moveSpeed, dt);
      }
      return;
    }

    // --- WORKER ORDERS ---
    const gatherMult = u.team === 0 ? this.metaBonuses.gatherSpeedMult : 1;
    const buildMult = u.team === 0 ? this.metaBonuses.buildSpeedMult : 1;

    if (order.type === 'gatherGold') {
      const mine = this.buildings.find((b) => b.id === order.targetEntityId && b.alive && (b.goldRemaining ?? 0) > 0);
      if (!mine) {
        const nextMine = this.findNearestGoldMine(u.x, u.y);
        if (nextMine) {
          u.homeMineId = nextMine.id;
          u.order = { type: 'gatherGold', targetEntityId: nextMine.id };
          u.path = this.pathToBuilding(u, nextMine, false);
          u.pathIndex = 0;
        } else {
          u.order = { type: 'idle' };
        }
        return;
      }
      const edgeDist = this.distToBuildingEdge(u.x, u.y, mine);
      if (edgeDist <= 30) {
        u.harvestTimer += dt * gatherMult;
        if (u.harvestTimer >= 1.35) {
          u.harvestTimer = 0;
          const amount = Math.min(12, mine.goldRemaining ?? 0);
          mine.goldRemaining = (mine.goldRemaining ?? 0) - amount;
          u.carryType = 'gold';
          u.carryAmount = amount;
          if (mine.goldRemaining <= 0) {
            mine.alive = false;
            this.grid.markBuildingFootprint(mine.tileX, mine.tileY, mine.tileW, mine.tileH, false);
            if (u.team === 0) this.pushAlert('金矿已枯竭——去开分矿', '#fbbf24', mine.x, mine.y);
          }
          const dropOff = this.findNearestDropOff(u.team, u.x, u.y, true);
          if (dropOff) {
            u.order = { type: 'returnResource', targetEntityId: dropOff.id };
            u.path = this.pathToBuilding(u, dropOff, false);
            u.pathIndex = 0;
          }
        }
      } else {
        if (u.pathIndex >= u.path.length && u.repathTimer <= 0) {
          u.path = this.pathToBuilding(u, mine, false);
          u.pathIndex = 0;
          u.repathTimer = 0.6;
        }
        this.followPath(u, stats.moveSpeed, dt);
      }
      return;
    }

    if (order.type === 'gatherLumber') {
      let tree = this.trees.find((t) => t.id === order.targetTreeId && t.alive);
      if (!tree) {
        tree = this.findNearestTree(u.x, u.y) ?? undefined;
        if (!tree) {
          u.order = { type: 'idle' };
          return;
        }
        u.order = { type: 'gatherLumber', targetTreeId: tree.id };
        u.path = this.grid.findPath(u.x, u.y, tree.x, tree.y, false);
        u.pathIndex = 0;
      }
      const dist = Math.hypot(tree.x - u.x, tree.y - u.y);
      // 48 still covers a diagonal neighbour tile (45px) but keeps choppers at the trunk
      if (dist <= 48) {
        u.facing = Math.atan2(tree.y - u.y, tree.x - u.x);
        u.animTimer += dt * 7;
        u.harvestTimer += dt * gatherMult;
        if (u.harvestTimer >= 1.7) {
          u.harvestTimer = 0;
          const take = Math.min(10, tree.lumber);
          tree.lumber -= take;
          u.carryType = 'lumber';
          u.carryAmount = take;
          if (tree.lumber <= 0) {
            tree.alive = false;
            this.grid.setTerrain(tree.tileX, tree.tileY, 'grass');
          }
          const dropOff = this.findNearestDropOff(u.team, u.x, u.y, false);
          if (dropOff) {
            u.order = { type: 'returnResource', targetEntityId: dropOff.id };
            u.path = this.pathToBuilding(u, dropOff, false);
            u.pathIndex = 0;
          }
        }
      } else {
        if (u.pathIndex >= u.path.length && u.repathTimer <= 0) {
          u.path = this.grid.findPath(u.x, u.y, tree.x, tree.y, false);
          u.pathIndex = 0;
          u.repathTimer = 0.6;
        }
        this.followPath(u, stats.moveSpeed, dt);
      }
      return;
    }

    if (order.type === 'returnResource') {
      const dropOff = this.buildings.find((b) => b.id === order.targetEntityId && b.alive && b.completed)
        ?? this.findNearestDropOff(u.team, u.x, u.y, u.carryType === 'gold');
      if (!dropOff) {
        u.order = { type: 'idle' };
        return;
      }
      const edgeDist = this.distToBuildingEdge(u.x, u.y, dropOff);
      if (edgeDist <= 30) {
        const team = this.teams[u.team];
        if (u.carryType === 'gold') {
          team.gold += u.carryAmount;
          team.stats.goldGathered += u.carryAmount;
          if (u.team === 0) {
            this.spawnVfx({ kind: 'gold', x: dropOff.x, y: dropOff.y - 30, color: '#fbbf24', size: 12, text: `+${u.carryAmount}`, maxAge: 0.7 });
          }
          u.carryAmount = 0;
          const mine = this.buildings.find((m) => m.id === u.homeMineId && m.alive) ?? this.findNearestGoldMine(dropOff.x, dropOff.y);
          if (mine) {
            u.order = { type: 'gatherGold', targetEntityId: mine.id };
            u.path = this.pathToBuilding(u, mine, false);
            u.pathIndex = 0;
          } else {
            u.order = { type: 'idle' };
          }
        } else {
          team.lumber += u.carryAmount;
          team.stats.lumberGathered += u.carryAmount;
          if (u.team === 0) {
            this.spawnVfx({ kind: 'gold', x: dropOff.x, y: dropOff.y - 30, color: '#4ade80', size: 12, text: `+${u.carryAmount}`, maxAge: 0.7 });
          }
          u.carryAmount = 0;
          const tree = this.findNearestTree(dropOff.x, dropOff.y);
          if (tree) {
            u.order = { type: 'gatherLumber', targetTreeId: tree.id };
            u.path = this.grid.findPath(u.x, u.y, tree.x, tree.y, false);
            u.pathIndex = 0;
          } else {
            u.order = { type: 'idle' };
          }
        }
      } else {
        if (u.pathIndex >= u.path.length && u.repathTimer <= 0) {
          u.path = this.pathToBuilding(u, dropOff, false);
          u.pathIndex = 0;
          u.repathTimer = 0.6;
        }
        this.followPath(u, stats.moveSpeed, dt);
      }
      return;
    }

    if (order.type === 'build' || order.type === 'repair') {
      const b = this.buildings.find((x) => x.id === order.targetEntityId && x.alive);
      if (!b) {
        u.order = { type: 'idle' };
        return;
      }
      const edgeDist = this.distToBuildingEdge(u.x, u.y, b);
      if (edgeDist <= 46) {
        u.facing = Math.atan2(b.y - u.y, b.x - u.x);
        u.animTimer += dt * 9;
        const bDef = this.getBuildingDef(b.defId);
        if (!b.completed) {
          const progressGain = (dt * buildMult) / Math.max(4, bDef.buildTime);
          b.buildProgress = Math.min(1, b.buildProgress + progressGain);
          b.hp = Math.min(b.maxHp, b.hp + b.maxHp * progressGain * 0.9);
          if (b.buildProgress >= 1) {
            b.completed = true;
            b.hp = b.maxHp;
            this.teams[b.team].stats.buildingsConstructed += 1;
            this.recomputeSupply(b.team);
            this.spawnVfx({ kind: 'ring', x: b.x, y: b.y, color: '#fbbf24', size: 52, maxAge: 0.6 });
            if (b.team === 0) {
              this.pushAlert(`${bDef.name} 完工`, '#4ade80', b.x, b.y);
              this.onSfx?.('complete');
            }
            u.order = { type: 'idle' };
          }
        } else if (b.hp < b.maxHp) {
          b.hp = Math.min(b.maxHp, b.hp + 45 * dt * buildMult);
          if (b.hp >= b.maxHp) u.order = { type: 'idle' };
        } else {
          u.order = { type: 'idle' };
        }
      } else {
        if (u.pathIndex >= u.path.length && u.repathTimer <= 0) {
          u.path = this.pathToBuilding(u, b, false);
          u.pathIndex = 0;
          u.repathTimer = 0.6;
        }
        this.followPath(u, stats.moveSpeed, dt);
      }
    }
  }

  /**
   * Long trips can end on a partial A* path (search budget / temporarily blocked).
   * If the unit stopped well short of its order target, plan the next leg instead of going idle.
   */
  private continueTravel(u: UnitEntity, def: ReturnType<typeof getUnitDef>): boolean {
    const o = u.order;
    if (o.targetX === undefined || o.targetY === undefined) return false;
    if (Math.hypot(o.targetX - u.x, o.targetY - u.y) <= 40) return false;
    if ((o.retries ?? 0) >= 4) return false;
    o.retries = (o.retries ?? 0) + 1;
    const path = this.grid.findPath(u.x, u.y, o.targetX, o.targetY, !!def.isFlying);
    const end = path[path.length - 1];
    if (!end || Math.hypot(end.x - u.x, end.y - u.y) < 12) return false;
    u.path = path;
    u.pathIndex = 0;
    return true;
  }

  /** Close in on a target: straight line when the ground is open, otherwise follow an A* path. */
  private chaseToward(u: UnitEntity, tx: number, ty: number, speed: number, dt: number, flying: boolean): void {
    u.chasing = true;
    if (flying || this.grid.hasWalkableLine(u.x, u.y, tx, ty)) {
      this.moveDirectToward(u, tx, ty, speed, dt, flying);
      return;
    }
    if (u.repathTimer <= 0 || u.pathIndex >= u.path.length) {
      u.path = this.grid.findPath(u.x, u.y, tx, ty, false);
      u.pathIndex = 0;
      u.repathTimer = 0.5;
    }
    this.followPath(u, speed, dt);
  }

  private followPath(u: UnitEntity, speed: number, dt: number): boolean {
    if (speed <= 0) return false;
    if (u.pathIndex >= u.path.length) {
      u.vx = 0;
      u.vy = 0;
      return true;
    }
    const wp = u.path[u.pathIndex];
    const dx = wp.x - u.x;
    const dy = wp.y - u.y;
    const dist = Math.hypot(dx, dy);
    const step = speed * dt;
    if (dist <= Math.max(8, step)) {
      u.x = wp.x;
      u.y = wp.y;
      u.pathIndex++;
      return u.pathIndex >= u.path.length;
    }
    const nx = dx / dist;
    const ny = dy / dist;

    // Anti-stall: units pressing into a crowd parked on their waypoint (or a blocked gap)
    // otherwise walk on the spot forever. No progress for ~0.8s: settle if the goal is
    // close, else skip the waypoint or slip sideways around the blocker.
    if (u.stallIdx !== u.pathIndex || dist < (u.stallBest ?? Infinity) - 3) {
      u.stallIdx = u.pathIndex;
      u.stallBest = dist;
      u.stallT = 0;
    } else {
      u.stallT = (u.stallT ?? 0) + dt;
      if (u.stallT > 0.8) {
        u.stallT = 0;
        u.stallBest = dist;
        const last = u.pathIndex === u.path.length - 1;
        if (last && dist < 56) {
          u.pathIndex = u.path.length;
          u.vx = 0;
          u.vy = 0;
          return true;
        }
        if (!last && dist < 40) {
          u.pathIndex++;
          return false;
        }
        u.stallSide = -(u.stallSide ?? 1);
        const sx = u.x - ny * u.stallSide * 12;
        const sy = u.y + nx * u.stallSide * 12;
        if (this.grid.isWalkable(Math.floor(sx / TILE_SIZE), Math.floor(sy / TILE_SIZE), false)) {
          u.x = sx;
          u.y = sy;
        }
      }
    }

    u.vx = nx * speed;
    u.vy = ny * speed;
    u.facing = Math.atan2(ny, nx);
    u.x = Math.max(16, Math.min(this.worldWidth - 16, u.x + u.vx * dt));
    u.y = Math.max(16, Math.min(this.worldHeight - 16, u.y + u.vy * dt));
    u.animTimer += dt * (speed / 22);
    return false;
  }

  private moveDirectToward(u: UnitEntity, tx: number, ty: number, speed: number, dt: number, flying: boolean): void {
    const dx = tx - u.x;
    const dy = ty - u.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 4 || speed <= 0) return;
    const nx = dx / dist;
    const ny = dy / dist;
    const candX = Math.max(16, Math.min(this.worldWidth - 16, u.x + nx * speed * dt));
    const candY = Math.max(16, Math.min(this.worldHeight - 16, u.y + ny * speed * dt));
    if (flying || this.grid.isWalkable(Math.floor(candX / TILE_SIZE), Math.floor(candY / TILE_SIZE), false)) {
      u.x = candX;
      u.y = candY;
      u.vx = nx * speed;
      u.vy = ny * speed;
    }
    u.facing = Math.atan2(ny, nx);
    u.animTimer += dt * (speed / 22);
  }

  private resolveUnitSeparation(dt: number): void {
    const alive = this.units.filter((u) => u.alive);
    const n = alive.length;
    // Workers busy harvesting walk through each other, so mining/lumber lanes never jam
    const harvesting = alive.map((u) => {
      const t = u.order.type;
      return getUnitDef(u.defId).isWorker && (t === 'gatherGold' || t === 'gatherLumber' || t === 'returnResource');
    });
    for (let i = 0; i < n; i++) {
      const a = alive[i];
      const defA = getUnitDef(a.defId);
      for (let j = i + 1; j < n; j++) {
        const b = alive[j];
        if (harvesting[i] && harvesting[j]) continue;
        const defB = getUnitDef(b.defId);
        if (!!defA.isFlying !== !!defB.isFlying) continue;
        const minDist = defA.radius + defB.radius + 1;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= minDist * minDist) continue;
        const d = Math.sqrt(d2) || 0.01;
        const push = ((minDist - d) * 0.5) * Math.min(1, dt * 10);
        let px = (dx / d) * push;
        let py = (dy / d) * push;
        // Idle soldiers make way for a friendly unit walking through them (hold position stays put)
        const aMoving = !!(a.vx || a.vy);
        const bMoving = !!(b.vx || b.vy);
        if (a.team === b.team && aMoving !== bMoving) {
          const idle = aMoving ? b : a;
          if (idle.order.type === 'idle') {
            const mover = aMoving ? a : b;
            const defIdle = aMoving ? defB : defA;
            // Push the idle unit the whole way, straight off or sideways off the mover's line
            const sgn = idle === b ? 1 : -1;
            const sp = Math.hypot(mover.vx, mover.vy) || 1;
            // Step aside to the side of the mover's path the idle unit already stands on,
            // rather than being shoved ahead of it like a snowplough
            const side = mover.vx * (idle.y - mover.y) - mover.vy * (idle.x - mover.x) >= 0 ? 1 : -1;
            const sx = (-mover.vy / sp) * push * 2 * side;
            const sy = (mover.vx / sp) * push * 2 * side;
            const cand = [
              [idle.x + sx, idle.y + sy],
              [idle.x + (dx / d) * push * 2 * sgn, idle.y + (dy / d) * push * 2 * sgn],
              [idle.x - sx, idle.y - sy],
            ];
            for (const [cx, cy] of cand) {
              const qx = Math.max(16, Math.min(this.worldWidth - 16, cx));
              const qy = Math.max(16, Math.min(this.worldHeight - 16, cy));
              if (defIdle.isFlying || this.grid.isWalkable(Math.floor(qx / TILE_SIZE), Math.floor(qy / TILE_SIZE), false)) {
                idle.x = qx;
                idle.y = qy;
                break;
              }
            }
            continue;
          }
        }
        // Head-on traffic: add a sideways slip so units walking into each other step around instead of deadlocking
        const closing = (b.vx - a.vx) * dx + (b.vy - a.vy) * dy;
        if (closing < 0 && (a.vx || a.vy) && (b.vx || b.vy)) {
          px += (-dy / d) * push * 0.8;
          py += (dx / d) * push * 0.8;
        }

        const ax = Math.max(16, Math.min(this.worldWidth - 16, a.x - px));
        const ay = Math.max(16, Math.min(this.worldHeight - 16, a.y - py));
        if (defA.isFlying || this.grid.isWalkable(Math.floor(ax / TILE_SIZE), Math.floor(ay / TILE_SIZE), false)) {
          a.x = ax;
          a.y = ay;
        }
        const bx = Math.max(16, Math.min(this.worldWidth - 16, b.x + px));
        const by = Math.max(16, Math.min(this.worldHeight - 16, b.y + py));
        if (defB.isFlying || this.grid.isWalkable(Math.floor(bx / TILE_SIZE), Math.floor(by / TILE_SIZE), false)) {
          b.x = bx;
          b.y = by;
        }
      }
    }
  }

  private performAttackUnit(
    attacker: UnitEntity,
    def: ReturnType<typeof getUnitDef>,
    stats: ReturnType<typeof computeUnitEffectiveStats>,
    target: UnitEntity
  ): void {
    attacker.facing = Math.atan2(target.y - attacker.y, target.x - attacker.x);
    if (attacker.attackCooldown > 0) return;
    attacker.attackCooldown = stats.attackCooldown;
    attacker.attackAnimTimer = 0.25;

    const targetDef = getUnitDef(target.defId);
    const targetStats = computeUnitEffectiveStats(
      target,
      this.teams[target.team],
      this.units,
      target.team === 0 ? this.metaBonuses : undefined
    );

    if (def.projectileType) {
      const baseRoll = stats.attackMin + Math.floor(this.rng() * (stats.attackMax - stats.attackMin + 1));
      this.projectiles.push({
        id: this.genId('p'),
        type: def.projectileType,
        team: attacker.team,
        sourceId: attacker.id,
        x: attacker.x,
        y: attacker.y - 10,
        startX: attacker.x,
        startY: attacker.y - 10,
        targetX: target.x,
        targetY: target.y,
        targetId: target.id,
        speed: def.projectileType === 'bullet' ? 560 : def.projectileType === 'boulder' ? 280 : 390,
        damage: baseRoll,
        attackType: def.attackType,
        splashRadius: def.splashRadius ?? 0,
        arcHeight: def.projectileType === 'boulder' ? 58 : 14,
        progress: 0,
        alive: true,
      });
      if (attacker.team === 0 && this.fog.isWorldVisible(attacker.x, attacker.y)) {
        const pt = def.projectileType;
        this.onSfx?.(pt === 'bullet' ? 'gunshot' : pt === 'boulder' ? 'catapult' : pt === 'lightning' ? 'zap' : pt === 'fireball' || pt === 'frostbolt' || pt === 'holy' || pt === 'venom' ? 'magic' : 'arrow');
      }
    } else {
      const { damage, isCrit, isBackstab } = calculateAttackDamage(
        attacker,
        stats,
        targetStats.armor,
        targetDef.armorType,
        def.attackType,
        this.rng
      );
      this.applyDirectDamageToUnit(attacker, target, damage, stats.lifesteal, isCrit, isBackstab);
      this.spawnVfx({
        kind: 'slash',
        x: target.x,
        y: target.y,
        color: isCrit || isBackstab ? '#ef4444' : '#f8fafc',
        size: isCrit ? 26 : 18,
        maxAge: 0.24,
      });
      if ((attacker.team === 0 || target.team === 0) && this.fog.isWorldVisible(target.x, target.y)) {
        this.onSfx?.('hit');
      }
    }
  }

  private performAttackBuilding(
    attacker: UnitEntity,
    def: ReturnType<typeof getUnitDef>,
    stats: ReturnType<typeof computeUnitEffectiveStats>,
    target: BuildingEntity
  ): void {
    attacker.facing = Math.atan2(target.y - attacker.y, target.x - attacker.x);
    if (attacker.attackCooldown > 0) return;
    attacker.attackCooldown = stats.attackCooldown;
    attacker.attackAnimTimer = 0.25;

    const raw = stats.attackMin + Math.floor(this.rng() * (stats.attackMax - stats.attackMin + 1));
    if (def.projectileType) {
      this.projectiles.push({
        id: this.genId('p'),
        type: def.projectileType,
        team: attacker.team,
        sourceId: attacker.id,
        x: attacker.x,
        y: attacker.y - 10,
        startX: attacker.x,
        startY: attacker.y - 10,
        targetX: target.x,
        targetY: target.y,
        targetId: target.id,
        speed: def.projectileType === 'boulder' ? 290 : 410,
        damage: raw,
        attackType: def.attackType,
        splashRadius: def.splashRadius ?? 0,
        arcHeight: def.projectileType === 'boulder' ? 60 : 14,
        progress: 0,
        alive: true,
      });
    } else {
      const bDef = this.getBuildingDef(target.defId);
      const dealt = applyBuildingDamage(target, raw, def.attackType, bDef.armor, bDef.armorType, this.elapsedTime);
      this.showDamageNumber(target.id, target.x, target.y - 10, dealt, '#fb923c', 12, 0.6);
      this.onBuildingAttacked(target);
      if (!target.alive) this.onBuildingDestroyed(target, attacker.team);
    }
  }

  private damageUnit(
    attacker: UnitEntity | null,
    target: UnitEntity,
    rawDamage: number,
    attackType: ReturnType<typeof getUnitDef>['attackType'],
    silent = false
  ): void {
    const tDef = getUnitDef(target.defId);
    const tStats = computeUnitEffectiveStats(
      target,
      this.teams[target.team],
      this.units,
      target.team === 0 ? this.metaBonuses : undefined
    );
    if (tStats.invulnerable) return;
    // Bladestorm is magic-immune!
    if (attackType === 'magic' && target.buffs.some((b) => b.bladestorm)) return;

    const finalDmg = computeFinalDamage(rawDamage, attackType, tStats.armor, tDef.armorType);
    const lifesteal = attacker
      ? computeUnitEffectiveStats(attacker, this.teams[attacker.team], this.units, attacker.team === 0 ? this.metaBonuses : undefined).lifesteal
      : 0;
    this.applyDirectDamageToUnit(attacker, target, finalDmg, lifesteal, false, false, silent);
  }

  private applyDirectDamageToUnit(
    attacker: UnitEntity | null,
    target: UnitEntity,
    finalDamage: number,
    lifesteal: number,
    isCrit: boolean,
    isBackstab: boolean,
    silent = false
  ): void {
    if (!target.alive) return;
    if (target.buffs.some((b) => b.invulnerable)) return;

    const dmg = target.isIllusion ? finalDamage * 2 : finalDamage;
    target.hp = Math.max(0, target.hp - dmg);
    target.lastHitTime = this.elapsedTime;

    if (attacker && attacker.alive && lifesteal > 0) {
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + dmg * lifesteal);
    }

    if (!silent && !isCrit && !isBackstab && dmg >= 35) {
      this.showDamageNumber(target.id, target.x, target.y - 20, dmg, '#fef08a', 11, 0.75);
    } else if (!silent && (isCrit || isBackstab)) {
      this.spawnVfx({
        kind: 'text',
        x: target.x,
        y: target.y - 20,
        color: isCrit ? '#ef4444' : isBackstab ? '#f97316' : '#fef08a',
        size: isCrit || isBackstab ? 15 : 11,
        text: isCrit ? `${dmg}!` : isBackstab ? `背刺 ${dmg}!` : `-${dmg}`,
        maxAge: 0.75,
      });
    }

    // Wake up neutral creep campmates OR same campaign zone allies if attacked!
    if (attacker && (target.campId || target.zoneId)) {
      for (const mate of this.units) {
        if (!mate.alive || mate.team !== target.team || mate.order.type !== 'idle') continue;
        if ((target.campId && mate.campId === target.campId) || (target.zoneId && mate.zoneId === target.zoneId)) {
          mate.order = { type: 'attackUnit', targetEntityId: attacker.id };
        }
      }
    }

    // Alert player if units under attack off-screen or intermittently
    if (target.team === 0 && this.elapsedTime - this.lastAttackAlertTime > 12) {
      this.lastAttackAlertTime = this.elapsedTime;
      this.pushAlert('部队遭到攻击！', '#f87171', target.x, target.y);
      this.onSfx?.('alert');
    }

    if (target.hp <= 0 && target.isProtagonist && this.protagonistSaves > 0) {
      this.protagonistSaves--;
      target.hp = 1;
      this.addOrRefreshBuff(target, {
        id: 'last_stand',
        name: '圣光庇护',
        duration: 5,
        maxDuration: 5,
        invulnerable: true,
        healPerSec: target.maxHp * 0.1,
      });
      this.spawnVfx({ kind: 'levelup', x: target.x, y: target.y, color: '#fde047', size: 60, text: '圣光庇护!', maxAge: 1.3 });
      this.pushAlert('🛡️ 圣光庇护！5 秒无敌——快撤回英雄（仅此一次）', '#fde047', target.x, target.y);
      this.onSfx?.('spell');
      return;
    }

    if (target.hp <= 0) {
      this.handleUnitDeath(target, attacker?.team);
    }
  }

  private handleUnitDeath(victim: UnitEntity, killerTeam?: TeamId): void {
    victim.alive = false;
    this.selectedUnitIds.delete(victim.id);
    const vDef = getUnitDef(victim.defId);

    this.spawnVfx({ kind: 'smoke', x: victim.x, y: victim.y, color: '#94a3b8', size: 22, maxAge: 0.55 });
    if (victim.team === 0 || killerTeam === 0) this.onSfx?.('death');

    if (victim.team === 0 || victim.team === 1) {
      this.teams[victim.team].stats.unitsLost += 1;

      // Act II: the protagonist is carried off wounded and returns later
      if (victim.isProtagonist && this.map.rules) {
        const delay = Math.round(30 + victim.heroLevel * 3);
        this.protagonistReturn = {
          at: this.elapsedTime + delay,
          defId: victim.defId,
          level: victim.heroLevel,
          xp: victim.heroXp,
          inventory: victim.inventory,
          abilityLevels: victim.abilityLevels,
          skillPoints: victim.skillPoints,
        };
        this.pushAlert(`🩹 ${vDef.name} 负伤撤离 · ${delay} 秒后归队`, '#f59e0b', victim.x, victim.y);
        this.recomputeSupply(victim.team);
        return;
      }

      // PROTAGONIST HERO DEATH => IMMEDIATE GAME OVER!
      if (victim.isProtagonist) {
        this.matchEnded = true;
        this.victory = false;
        this.defeatReason = 'hero_died';
        this.pushAlert(`💀 ${vDef.name} 阵亡，起兵失败`, '#ef4444', victim.x, victim.y);
        this.onSfx?.('defeat');
        return;
      }

      // Record secondary hero for Altar revival!
      if (victim.isHero && !victim.isIllusion) {
        this.teams[victim.team].deadHeroes.push({
          unitId: victim.id,
          defId: victim.defId,
          level: victim.heroLevel,
          xp: victim.heroXp,
          inventory: victim.inventory,
          abilityLevels: victim.abilityLevels,
          skillPoints: victim.skillPoints,
        });
        if (victim.team === 0) {
          this.pushAlert(`${vDef.name} 阵亡——可在祭坛复活`, '#ef4444', victim.x, victim.y);
        }
      }
      this.recomputeSupply(victim.team);
    }

    if (killerTeam !== undefined && (killerTeam === 0 || killerTeam === 1)) {
      const kt = this.teams[killerTeam];
      if (victim.team === 2) kt.stats.creepsKilled += 1;
      else kt.stats.enemiesKilled += 1;

      // Gold Bounty (creeps & enemy kills grant gold)
      if (vDef.goldBounty > 0) {
        kt.gold += vDef.goldBounty;
        if (killerTeam === 0) {
          this.spawnVfx({ kind: 'gold', x: victim.x, y: victim.y - 16, color: '#fbbf24', size: 12, text: `+${vDef.goldBounty}金`, maxAge: 0.85 });
        }
      }

      // Hero XP Distribution (shared XP radius)
      const nearbyHeroes = this.units.filter(
        (h) => h.alive && h.team === killerTeam && h.isHero && !h.isIllusion && Math.hypot(h.x - victim.x, h.y - victim.y) <= 520
      );
      if (nearbyHeroes.length > 0 && vDef.xpBounty > 0) {
        const share = Math.round(vDef.xpBounty / nearbyHeroes.length);
        const xpMult = killerTeam === 0 ? this.metaBonuses.heroXpMult : 1;
        for (const h of nearbyHeroes) {
          grantHeroXp(
            h,
            share,
            xpMult,
            (leveledHero) => {
              kt.stats.heroMaxLevel = Math.max(kt.stats.heroMaxLevel, leveledHero.heroLevel);
              this.spawnVfx({
                kind: 'levelup',
                x: leveledHero.x,
                y: leveledHero.y,
                color: '#fde047',
                size: 46,
                text: `LV.${leveledHero.heroLevel} 升级!`,
                maxAge: 1.3,
              });
              if (killerTeam === 0) {
                this.pushAlert(
                  `⬆️ ${UNITS[leveledHero.defId].name} 升到 ${leveledHero.heroLevel} 级`,
                  '#fde047',
                  leveledHero.x,
                  leveledHero.y
                );
                this.onSfx?.('levelup');
              }
            },
            (cappedHero) => {
              if (killerTeam === 0 && !this.capWarningShown) {
                this.capWarningShown = true;
                this.pushAlert(
                  `英雄已达等级上限 ${cappedHero.heroLevelCap}（在领地突破）`,
                  '#38bdf8',
                  cappedHero.x,
                  cappedHero.y
                );
              }
            }
          );
        }
      }
    }

    // Story zone cleared -> drop story treasure item!
    if (victim.zoneId && this.map.storyZones) {
      const stillAlive = this.units.some((u) => u.alive && u.zoneId === victim.zoneId);
      if (!stillAlive) {
        const z = this.map.storyZones.find((sz) => sz.id === victim.zoneId);
        if (z?.dropItemId) {
          this.groundItems.push({
            id: this.genId('gi'),
            defId: z.dropItemId,
            x: victim.x,
            y: victim.y,
            spawnTime: this.elapsedTime,
          });
          const iName = ITEMS[z.dropItemId]?.name ?? '战利品';
          this.pushAlert(`🎁 ${z.name.replace(/（.*?）/g, '')} 已肃清 · ${iName}`, '#c084fc', victim.x, victim.y);
        }
      }
    }

    // Check if neutral creep camp is completely cleared -> drop a treasure item!
    if (victim.team === 2 && victim.campId) {
      const remaining = this.units.some((u) => u.alive && u.team === 2 && u.campId === victim.campId);
      if (!remaining) {
        const campDef = this.map.creepCamps.find((c) => c.id === victim.campId);
        if (campDef) {
          const itemDefId = rollCreepDrop(campDef.dropRarity, this.rng);
          this.groundItems.push({
            id: this.genId('gi'),
            defId: itemDefId,
            x: victim.x,
            y: victim.y,
            spawnTime: this.elapsedTime,
          });
          const iName = ITEMS[itemDefId]?.name ?? '宝物';
          this.spawnVfx({ kind: 'levelup', x: victim.x, y: victim.y, color: '#c084fc', size: 36, text: `🎁 ${iName}`, maxAge: 1.5 });
          if (killerTeam === 0) {
            this.pushAlert(`🎁 营地已清空 · ${iName}`, '#c084fc', victim.x, victim.y);
          }
        }
      }
    }
  }

  private onBuildingAttacked(b: BuildingEntity): void {
    if (b.team === 0 && this.elapsedTime - this.lastAttackAlertTime > 10) {
      this.lastAttackAlertTime = this.elapsedTime;
      this.pushAlert(`${this.getBuildingDef(b.defId).name} 遭到攻击！`, '#ef4444', b.x, b.y);
      this.onSfx?.('alert');
    }
  }

  private onBuildingDestroyed(b: BuildingEntity, _killerTeam?: TeamId): void {
    this.lastDestroyed = { x: b.x, y: b.y, team: b.team };
    const bDef = this.getBuildingDef(b.defId);
    this.grid.markBuildingFootprint(b.tileX, b.tileY, b.tileW, b.tileH, false);
    if (this.selectedBuildingId === b.id) this.selectedBuildingId = null;
    this.spawnVfx({ kind: 'explosion', x: b.x, y: b.y, color: '#f97316', size: 68, maxAge: 0.85 });
    this.spawnVfx({ kind: 'smoke', x: b.x, y: b.y, color: '#78716c', size: 64, maxAge: 1.4 });
    this.onSfx?.('collapse');
    this.impacts.push({ x: b.x, y: b.y, power: b.tileW >= 4 ? 1 : 0.65 });
    if (this.impacts.length > 8) this.impacts.shift();

    // Story Chapter 1: Capturing the Bandit Outpost establishes Player's FIRST BASE + Gold Mine!
    if (this.map.isStoryTutorial && bDef.isCapturableOutpost && !this.outpostCaptured) {
      this.outpostCaptured = true;
      const pFac = this.teams[0].faction;
      const hallId = FACTION_META[pFac].townHallId;
      const workerId = FACTION_META[pFac].workerId;
      const hall = this.spawnBuilding(hallId, 0, pFac, b.tileX, b.tileY, true);
      this.teams[0].gold += 180;
      this.teams[0].lumber += 100;

      const mine = this.findNearestGoldMine(hall.x, hall.y);
      const tree = this.findNearestTree(hall.x, hall.y);
      const w1 = this.spawnUnit(workerId, 0, pFac, hall.x + 68, hall.y + 42);
      const w2 = this.spawnUnit(workerId, 0, pFac, hall.x - 68, hall.y + 42);
      if (mine) this.issueGatherGold([w1.id], mine.id);
      if (tree) this.issueGatherLumber([w2.id], tree.id);

      this.spawnVfx({ kind: 'levelup', x: hall.x, y: hall.y, color: '#fde047', size: 75, text: '夺下第一座基地!', maxAge: 1.5 });
      this.pushAlert('🏰 第一座主城！+180金 +100木', '#4ade80', hall.x, hall.y);
      this.onSfx?.('levelup');
      this.recomputeSupply(0);
      return;
    }

    // Story Chapter 1: Destroying Warlord Citadel conquers Dawnspire City -> VICTORY!
    if (this.map.isStoryTutorial && bDef.isCityKeep) {
      this.matchEnded = true;
      this.victory = true;
      this.pushAlert('🏆 晨曦城光复！', '#fde047', b.x, b.y);
      this.onSfx?.('victory');
      return;
    }

    if (b.team === 0 || b.team === 1) {
      this.recomputeSupply(b.team);
    }
    this.onSfx?.('death');
  }

  private updateProjectiles(dt: number): void {
    for (const p of this.projectiles) {
      if (!p.alive) continue;
      // Track target if homing
      if (p.targetId && p.type !== 'boulder') {
        const tu = this.units.find((u) => u.id === p.targetId && u.alive);
        if (tu) {
          p.targetX = tu.x;
          p.targetY = tu.y;
        }
      }
      const totalDist = Math.max(12, Math.hypot(p.targetX - p.startX, p.targetY - p.startY));
      p.progress += (p.speed * dt) / totalDist;
      p.x = p.startX + (p.targetX - p.startX) * Math.min(1, p.progress);
      p.y = p.startY + (p.targetY - p.startY) * Math.min(1, p.progress);

      if (p.progress >= 1) {
        p.alive = false;
        const sourceUnit = this.units.find((u) => u.id === p.sourceId) ?? null;

        if (p.splashRadius > 0) {
          this.spawnVfx({ kind: 'explosion', x: p.targetX, y: p.targetY, color: p.type === 'boulder' ? '#f59e0b' : '#38bdf8', size: p.splashRadius, maxAge: 0.45 });
          if (p.type === 'boulder' && this.fog.isWorldVisible(p.targetX, p.targetY)) this.onSfx?.('boom');
          for (const e of this.units) {
            if (!e.alive || e.team === p.team || e.team === 3) continue;
            const d = Math.hypot(e.x - p.targetX, e.y - p.targetY);
            if (d <= p.splashRadius) {
              const falloff = 1 - (d / p.splashRadius) * 0.45;
              this.damageUnit(sourceUnit, e, Math.round(p.damage * falloff), p.attackType);
            }
          }
          for (const b of this.buildings) {
            if (!b.alive || b.team === p.team || b.team === 3) continue;
            if (Math.hypot(b.x - p.targetX, b.y - p.targetY) <= p.splashRadius + b.tileW * 16) {
              const bDef = this.getBuildingDef(b.defId);
              applyBuildingDamage(b, p.damage, p.attackType, bDef.armor, bDef.armorType, this.elapsedTime);
              this.onBuildingAttacked(b);
              if (!b.alive) this.onBuildingDestroyed(b, p.team);
            }
          }
        } else if (p.targetId) {
          const tu = this.units.find((u) => u.id === p.targetId && u.alive);
          if (tu) {
            this.damageUnit(sourceUnit, tu, p.damage, p.attackType);
          } else {
            const tb = this.buildings.find((b) => b.id === p.targetId && b.alive);
            if (tb) {
              const bDef = this.getBuildingDef(tb.defId);
              applyBuildingDamage(tb, p.damage, p.attackType, bDef.armor, bDef.armorType, this.elapsedTime);
              this.onBuildingAttacked(tb);
              if (!tb.alive) this.onBuildingDestroyed(tb, p.team);
            }
          }
        }
      }
    }
    if (this.projectiles.length > 80) {
      this.projectiles = this.projectiles.filter((p) => p.alive);
    }
  }

  private updateAreaEffects(dt: number): void {
    for (let i = this.areaEffects.length - 1; i >= 0; i--) {
      const ae = this.areaEffects[i];
      ae.duration -= dt;
      ae.tickTimer -= dt;

      if (ae.tickTimer <= 0) {
        ae.tickTimer = ae.tickInterval;
        const source = this.units.find((u) => u.id === ae.sourceId) ?? null;

        if (ae.kind === 'blizzard') {
          this.spawnVfx({ kind: 'ice', x: ae.x, y: ae.y, color: '#7dd3fc', size: ae.radius, maxAge: 0.65 });
          for (const e of this.units) {
            if (!e.alive || e.team === ae.team || e.team === 3) continue;
            if (Math.hypot(e.x - ae.x, e.y - ae.y) <= ae.radius) {
              this.damageUnit(source, e, ae.damagePerTick, 'magic');
              if (ae.slowMult) {
                this.addOrRefreshBuff(e, { id: 'blizzard_slow', name: '冰霜减速', duration: 1.5, maxDuration: 1.5, slowMult: ae.slowMult });
              }
            }
          }
        } else if (ae.kind === 'earthquake') {
          this.spawnVfx({ kind: 'ring', x: ae.x, y: ae.y, color: '#d97706', size: ae.radius, maxAge: 0.65 });
          for (const e of this.units) {
            if (!e.alive || e.team === ae.team || e.team === 3 || getUnitDef(e.defId).isFlying) continue;
            if (Math.hypot(e.x - ae.x, e.y - ae.y) <= ae.radius) {
              this.damageUnit(source, e, Math.round(ae.damagePerTick * 0.45), 'siege');
              this.addOrRefreshBuff(e, { id: 'quake_slow', name: '地震瘫痪', duration: 1.4, maxDuration: 1.4, slowMult: ae.slowMult ?? 0.35 });
            }
          }
          for (const b of this.buildings) {
            if (!b.alive || b.team === ae.team || b.team === 3) continue;
            if (Math.hypot(b.x - ae.x, b.y - ae.y) <= ae.radius + 32) {
              const bDef = this.getBuildingDef(b.defId);
              applyBuildingDamage(b, Math.round(ae.damagePerTick * (ae.buildingMult ?? 1.5)), 'siege', bDef.armor, bDef.armorType, this.elapsedTime);
              if (!b.alive) this.onBuildingDestroyed(b, ae.team);
            }
          }
        } else if (ae.kind === 'dragonfire') {
          // The telegraphed strike lands: everything still inside the ring burns
          this.spawnVfx({ kind: 'explosion', x: ae.x, y: ae.y, color: '#f97316', size: ae.radius * 1.4, maxAge: 0.8 });
          this.onSfx?.('boom');
          for (const e of this.units) {
            if (!e.alive || e.team === ae.team || e.team === 2 || e.team === 3) continue;
            if (Math.hypot(e.x - ae.x, e.y - ae.y) <= ae.radius + getUnitDef(e.defId).radius * 0.5) {
              this.damageUnit(source, e, ae.damagePerTick, 'magic');
            }
          }
          for (const b of this.buildings) {
            if (!b.alive || b.team !== 0) continue;
            if (Math.hypot(b.x - ae.x, b.y - ae.y) <= ae.radius + 32) {
              const bDef = this.getBuildingDef(b.defId);
              applyBuildingDamage(b, Math.round(ae.damagePerTick * 0.6), 'magic', bDef.armor, bDef.armorType, this.elapsedTime);
              if (!b.alive) this.onBuildingDestroyed(b, ae.team);
            }
          }
        } else if (ae.kind === 'healing_ward') {
          this.spawnVfx({ kind: 'ring', x: ae.x, y: ae.y, color: '#4ade80', size: ae.radius, maxAge: 0.65 });
          for (const a of this.units) {
            if (!a.alive || a.team !== ae.team) continue;
            if (Math.hypot(a.x - ae.x, a.y - ae.y) <= ae.radius) {
              a.hp = Math.min(a.maxHp, a.hp + ae.healPerTick);
            }
          }
        }
      }

      if (ae.duration <= 0) {
        this.areaEffects.splice(i, 1);
      }
    }
  }

  private updateVfx(dt: number): void {
    for (let i = this.vfx.length - 1; i >= 0; i--) {
      const v = this.vfx[i];
      v.age += dt;
      if (v.vx) v.x += v.vx * dt;
      if (v.vy) v.y += v.vy * dt;
      if (v.age >= v.maxAge) {
        this.vfx.splice(i, 1);
      }
    }
  }

  /**
   * Floating "-N" over a unit or building. Hits landing within half a second of each other on the
   * same target add into one growing number instead of stacking a column of overlapping labels.
   */
  private showDamageNumber(ownerId: string, x: number, y: number, amount: number, color: string, size: number, maxAge: number): void {
    const prev = this.vfx.find((v) => v.ownerId === ownerId && v.sum !== undefined && v.age < 0.5);
    if (prev) {
      prev.sum = (prev.sum ?? 0) + amount;
      prev.text = `-${Math.round(prev.sum)}`;
      prev.x = x;
      prev.y = y;
      prev.age = Math.min(prev.age, 0.12);
      prev.size = Math.min(size + 6, prev.size + 1);
      return;
    }
    this.spawnVfx({ kind: 'text', x, y, color, size, text: `-${Math.round(amount)}`, maxAge, ownerId, sum: amount });
  }

  spawnVfx(spec: Omit<VfxParticle, 'id' | 'age'>): void {
    if (this.vfx.length > 160) this.vfx.shift();
    this.vfx.push({
      id: this.genId('vfx'),
      age: 0,
      ...spec,
    });
  }

  private checkMatchEnd(): void {
    if (this.elapsedTime < 3 || this.matchEnded) return;
    if (this.map.isStoryTutorial) {
      // Story tutorial ends on Protagonist Hero Death (handled immediately in handleUnitDeath)
      // OR Warlord Citadel Destruction (handled immediately in onBuildingDestroyed)!
      const citadelAlive = this.buildings.some((b) => b.alive && this.getBuildingDef(b.defId).isCityKeep);
      if (!citadelAlive) {
        this.matchEnded = true;
        this.victory = true;
        this.onSfx?.('victory');
      }
      return;
    }
    const playerBuildings = this.buildings.some((b) => b.alive && b.team === 0);
    const enemyLeft = this.buildings.filter((b) => b.alive && b.team === 1);
    const enemyBuildings = enemyLeft.length > 0;
    this.enemyPeakBuildings = Math.max(this.enemyPeakBuildings, enemyLeft.length);
    if (this.enemyPeakBuildings >= 6 && enemyLeft.length > 0 && enemyLeft.length <= 3) {
      if (this.enemyRemnants.length === 0) {
        this.pushAlert(`敌军只剩 ${enemyLeft.length} 座建筑——已在小地图标出`, '#facc15', enemyLeft[0].x, enemyLeft[0].y);
        // Lift the black shroud around them (explored, not live sight) so they can be seen on the map
        for (const b of enemyLeft) {
          for (let ty = b.tileY - 3; ty < b.tileY + b.tileH + 3; ty++) {
            for (let tx = b.tileX - 3; tx < b.tileX + b.tileW + 3; tx++) {
              if (tx < 0 || ty < 0 || tx >= this.fog.width || ty >= this.fog.height) continue;
              const i = ty * this.fog.width + tx;
              if (this.fog.grid[i] === 0) this.fog.grid[i] = 1;
            }
          }
        }
      }
      this.enemyRemnants = enemyLeft;
    } else {
      this.enemyRemnants = [];
    }
    const rules = this.map.rules;
    const survived = !!rules?.surviveSeconds && this.elapsedTime >= rules.surviveSeconds;
    // A hero-start chapter is lost only when nothing of the player's is left at all
    const wipedOut =
      !playerBuildings &&
      (!rules?.heroStart || (!this.protagonistReturn && !this.units.some((u) => u.alive && u.team === 0 && !u.scripted)));
    const escorted = !!rules?.escort && this.escortState === 'arrived';
    const escortLost = !!rules?.escort && !this.escortWagon?.alive;
    const bossSlain = !!rules?.boss?.killToWin && !this.bossUnit;
    const sr = rules?.shrines;
    const shrinesWon = !!sr && this.shrineScore[0] >= sr.scoreToWin;
    const shrinesLost = !!sr && this.shrineScore[1] >= (sr.enemyScoreToWin ?? sr.scoreToWin);
    // Escort chapters end only on arrival; the enemy's buildings are scenery there
    if ((!enemyBuildings && !rules?.escort && !rules?.boss?.killToWin) || survived || escorted || bossSlain || shrinesWon) {
      this.matchEnded = true;
      this.victory = true;
      this.victoryReason = escorted
        ? 'escorted'
        : bossSlain
          ? 'boss_slain'
          : shrinesWon && enemyBuildings
            ? 'shrines'
            : survived && enemyBuildings
              ? 'survived'
              : undefined;
      if (shrinesWon && enemyBuildings) this.pushAlert('🏆 圣坛之力归于王冠！', '#fde047');
      if (survived && enemyBuildings) this.pushAlert('🏆 坚守成功！', '#fde047');
      if (escorted) this.pushAlert('🏆 辎重车安全抵达！', '#fde047');
      if (bossSlain) this.pushAlert('🏆 巨龙伏诛！', '#fde047');
      this.onSfx?.('victory');
    } else if (shrinesLost) {
      this.matchEnded = true;
      this.victory = false;
      this.defeatReason = 'shrines_lost';
      this.onSfx?.('defeat');
    } else if (escortLost) {
      this.matchEnded = true;
      this.victory = false;
      this.defeatReason = 'escort_lost';
      this.onSfx?.('defeat');
    } else if (wipedOut) {
      this.matchEnded = true;
      this.victory = false;
      this.defeatReason = 'base_destroyed';
      this.onSfx?.('defeat');
    }
  }

  getCampaignQuests(): CampaignQuestStep[] {
    if (!this.map.isStoryTutorial) return this.map.rules?.quests ? this.chapterQuestSteps(this.map.rules.quests) : [];
    const scoutsAlive = this.units.filter((u) => u.alive && u.zoneId === 'zone_scouts').length;
    const scoutsDone = scoutsAlive === 0;

    const myWorkers = this.units.filter((u) => u.alive && u.team === 0 && getUnitDef(u.defId).isWorker).length;
    const myFighters = this.units.filter((u) => u.alive && u.team === 0 && !getUnitDef(u.defId).isWorker && !u.isIllusion).length;
    const recruitDone = this.outpostCaptured || (myWorkers >= 1 && myFighters >= 4);

    const outpostDone = this.outpostCaptured;

    const hasBarracks = this.buildings.some(
      (b) => b.alive && b.team === 0 && b.completed && (b.defId === 'h_barracks' || b.defId === 'o_barracks')
    );
    const growDone = outpostDone && (hasBarracks || myFighters >= 8);

    const cityDone = !this.buildings.some((b) => b.alive && this.getBuildingDef(b.defId).isCityKeep);

    return [
      {
        id: 'q1_scouts',
        title: '清剿林道斥候',
        detail: '右键点击斥候发起进攻',
        hint: '',
        targetTileX: 20,
        targetTileY: 48,
        completed: scoutsDone,
        progressText: `${3 - scoutsAlive}/3`,
      },
      {
        id: 'q2_recruit',
        title: '招兵买马',
        detail: '在军帐招募 1 名工人和更多战士',
        hint: '',
        targetTileX: this.map.playerStart.tileX + 1,
        targetTileY: this.map.playerStart.tileY + 1,
        completed: recruitDone,
        progressText: `⛏️${myWorkers}/1 ⚔️${myFighters}/4`,
      },
      {
        id: 'q3_outpost',
        title: '夺取黑狼矿谷',
        detail: '击败匪首，摧毁营寨——它将成为你的主城',
        hint: '',
        targetTileX: 26,
        targetTileY: 50,
        completed: outpostDone,
        progressText: '',
      },
      {
        id: 'q4_grow',
        title: '屯田扩军',
        detail: '让工人建造一座兵营',
        hint: '',
        targetTileX: 37,
        targetTileY: 30,
        completed: growDone,
        progressText: '',
      },
      {
        id: 'q5_city',
        title: '攻陷晨曦城',
        detail: '集结全军，摧毁军阀总督府',
        hint: '',
        targetTileX: 53,
        targetTileY: 11,
        completed: cityDone,
        progressText: '',
      },
    ];
  }

  getActiveQuestStep(): CampaignQuestStep | null {
    const list = this.getCampaignQuests();
    return list.find((q) => !q.completed) ?? null;
  }

  // ==========================================
  // QUERIES & HELPERS
  // ==========================================

  /** Workers of a team currently mining (or carrying gold back from) the given mine. */
  countGoldMiners(team: TeamId, mineId: string): number {
    let n = 0;
    for (const u of this.units) {
      if (!u.alive || u.team !== team) continue;
      if (u.order.type === 'gatherGold' && u.order.targetEntityId === mineId) n++;
      else if (u.order.type === 'returnResource' && u.carryType === 'gold' && u.homeMineId === mineId) n++;
    }
    return n;
  }

  /** Path to the side of a building facing the unit (not to whichever open tile is nearest its centre). */
  private pathToBuilding(u: UnitEntity, b: BuildingEntity, flying: boolean): Vec2[] {
    const hw = (b.tileW * TILE_SIZE) / 2 + 14;
    const hh = (b.tileH * TILE_SIZE) / 2 + 14;
    const gx = Math.max(b.x - hw, Math.min(b.x + hw, u.x));
    const gy = Math.max(b.y - hh, Math.min(b.y + hh, u.y));
    // If the unit is level with the footprint, push the goal just outside the nearest face
    let tx = gx;
    let ty = gy;
    if (Math.abs(gx - b.x) < hw && Math.abs(gy - b.y) < hh) {
      const fx = hw - Math.abs(gx - b.x);
      const fy = hh - Math.abs(gy - b.y);
      if (fx < fy) tx = b.x + Math.sign(gx - b.x || 1) * hw;
      else ty = b.y + Math.sign(gy - b.y || 1) * hh;
    }
    return this.grid.findPath(u.x, u.y, tx, ty, flying);
  }

  private distToBuildingEdge(x: number, y: number, b: BuildingEntity): number {
    const hw = (b.tileW * TILE_SIZE) / 2;
    const hh = (b.tileH * TILE_SIZE) / 2;
    const dx = Math.max(0, Math.abs(x - b.x) - hw);
    const dy = Math.max(0, Math.abs(y - b.y) - hh);
    return Math.hypot(dx, dy);
  }

  findNearestEnemyUnit(team: TeamId, x: number, y: number, maxRange: number, includeInvisible: boolean): UnitEntity | null {
    let bestCombat: UnitEntity | null = null;
    let bestCombatD2 = maxRange * maxRange;
    let bestAny: UnitEntity | null = null;
    let bestAnyD2 = maxRange * maxRange;
    for (const u of this.units) {
      if (!u.alive || u.team === team || u.team === 3) continue;
      if (team === 2 && u.team === 2) continue;
      if (!includeInvisible && u.buffs.some((b) => b.invisible)) continue;
      const dx = u.x - x;
      const dy = u.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= bestAnyD2) continue;
      bestAnyD2 = d2;
      bestAny = u;
      if (!getUnitDef(u.defId).isNonCombatant && d2 < bestCombatD2) {
        bestCombatD2 = d2;
        bestCombat = u;
      }
    }
    return bestCombat ?? bestAny;
  }

  findNearestEnemyBuilding(team: TeamId, x: number, y: number, maxRange: number): BuildingEntity | null {
    let best: BuildingEntity | null = null;
    let bestD2 = maxRange * maxRange;
    for (const b of this.buildings) {
      if (!b.alive || b.team === team || b.team === 3 || b.team === 2) continue;
      const dx = b.x - x;
      const dy = b.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = b;
      }
    }
    return best;
  }

  findNearestGoldMine(x: number, y: number): BuildingEntity | null {
    let best: BuildingEntity | null = null;
    let bestD = Infinity;
    for (const b of this.buildings) {
      if (!b.alive || !this.getBuildingDef(b.defId).isGoldMine || (b.goldRemaining ?? 0) <= 0) continue;
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  findNearestDropOff(team: TeamId, x: number, y: number, goldOnly: boolean): BuildingEntity | null {
    let best: BuildingEntity | null = null;
    let bestD = Infinity;
    for (const b of this.buildings) {
      if (!b.alive || !b.completed || b.team !== team) continue;
      const def = this.getBuildingDef(b.defId);
      if (goldOnly ? !def.isTownHall : !def.isDropOff) continue;
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  findNearestTree(x: number, y: number): TreeNode | null {
    let best: TreeNode | null = null;
    let bestD = Infinity;
    for (const t of this.trees) {
      if (!t.alive) continue;
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  getSelectedUnits(): UnitEntity[] {
    return this.units.filter((u) => u.alive && this.selectedUnitIds.has(u.id));
  }

  getActiveSubgroupUnits(): UnitEntity[] {
    const sel = this.getSelectedUnits();
    if (sel.length === 0) return [];
    if (!this.activeSubgroupDefId || !sel.some((u) => u.defId === this.activeSubgroupDefId)) {
      // Prioritize heroes first in subgroup!
      const hero = sel.find((u) => u.isHero);
      this.activeSubgroupDefId = hero ? hero.defId : sel[0].defId;
    }
    return sel.filter((u) => u.defId === this.activeSubgroupDefId);
  }

  tabCycleSubgroup(): void {
    const sel = this.getSelectedUnits();
    if (sel.length <= 1) return;
    const types = Array.from(new Set(sel.map((u) => u.defId)));
    if (types.length <= 1) return;
    const curIdx = this.activeSubgroupDefId ? types.indexOf(this.activeSubgroupDefId) : 0;
    this.activeSubgroupDefId = types[(curIdx + 1) % types.length];
    this.onSfx?.('select');
  }

  getPlayerHeroes(): UnitEntity[] {
    return this.units.filter((u) => u.alive && u.team === 0 && u.isHero && !u.isIllusion);
  }

  saveControlGroup(num: number): void {
    const sel = this.getSelectedUnits().filter((u) => u.team === 0);
    if (sel.length > 0) {
      this.controlGroups[num] = sel.map((u) => u.id);
    } else if (this.selectedBuildingId) {
      const b = this.buildings.find((x) => x.id === this.selectedBuildingId && x.alive && x.team === 0);
      if (b) this.controlGroups[num] = [`B:${b.id}`];
    }
  }

  recallControlGroup(num: number): { x: number; y: number } | null {
    const grp = this.controlGroups[num];
    if (!grp || grp.length === 0) return null;
    if (grp[0].startsWith('B:')) {
      const bid = grp[0].slice(2);
      const b = this.buildings.find((x) => x.id === bid && x.alive);
      if (!b) return null;
      this.selectedUnitIds.clear();
      this.selectedBuildingId = b.id;
      return { x: b.x, y: b.y };
    }
    const aliveIds = grp.filter((id) => this.units.some((u) => u.id === id && u.alive));
    if (aliveIds.length === 0) return null;
    this.selectedBuildingId = null;
    this.selectedUnitIds = new Set(aliveIds);
    this.activeSubgroupDefId = null;
    const units = this.getSelectedUnits();
    const avgX = units.reduce((s, u) => s + u.x, 0) / units.length;
    const avgY = units.reduce((s, u) => s + u.y, 0) / units.length;
    return { x: avgX, y: avgY };
  }
}
