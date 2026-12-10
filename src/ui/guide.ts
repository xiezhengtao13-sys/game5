import { FACTION_META } from '../data/factions';
import { getUnitDef } from '../engine/combat';
import type { RTSGame } from '../engine/game';
import type { BuildingEntity, UnitEntity } from '../types';

/**
 * Visual guidance: instead of telling a new player what to do in a paragraph, point at it.
 * A guide is a world target with a mouse/key glyph and a one- or two-word verb, plus an
 * optional command-card button to pulse. The HUD draws it; this module only decides it.
 */
export type GuideInput = 'lmb' | 'rmb' | 'drag' | 'key';

export interface Guide {
  /** World point to act on (drives the on-screen marker and the off-screen edge arrow). */
  target?: { x: number; y: number };
  input?: GuideInput;
  /** Key cap text for input 'key'. */
  key?: string;
  /** Modifier drawn before the glyph, e.g. 'Ctrl'. */
  mod?: string;
  /** Two to four characters: 进攻, 采金, 选中... */
  verb?: string;
  /** guideKey of the command-card button to pulse. */
  cmd?: string;
}

export interface GuideContext {
  /** HUD input mode kind: normal, buildMenu, placeBuilding, learnSkillMenu... */
  mode: string;
  /** Advisor tip currently on screen (skirmish/expedition guidance follows it). */
  tipId: string | null;
  /** Suggested goal from the quest panel; guides when no tip is on screen. */
  goalId?: string | null;
}

const NONE: Guide = {};

export function computeGuide(g: RTSGame, ctx: GuideContext): Guide {
  if (g.matchEnded) return NONE;
  if (ctx.mode === 'placeBuilding' || ctx.mode === 'targetAbility' || ctx.mode === 'targetCommand') return NONE;
  const k = new Kit(g, ctx);
  if (g.map.isStoryTutorial) return storyGuide(g, k);
  const fromTip = ctx.tipId ? tipGuide(g, k, ctx.tipId) : NONE;
  if (fromTip !== NONE && Object.keys(fromTip).length > 0) return fromTip;
  return ctx.goalId ? goalGuide(g, k, ctx.goalId) : NONE;
}

/**
 * Suggested-goal guidance. Early build steps point all the way (pick a worker, open build...);
 * later steps only pulse the right button once the relevant building is selected, so the map
 * is never cluttered with a marker the player has chosen to ignore.
 */
function goalGuide(g: RTSGame, k: Kit, goalId: string): Guide {
  const f = k.faction;
  const sel = k.selBuilding;
  const selIs = (defId: string) => !!sel && sel.completed && sel.defId === defId;
  switch (goalId) {
    case 'base':
      if (!k.has(f.foodBuildingId)) return k.build(f.foodBuildingId);
      if (!k.has(f.barracksId)) return k.build(f.barracksId);
      return NONE;
    case 'hero': {
      if (!k.has(f.altarId)) return k.build(f.altarId);
      const altar = g.buildings.find((b) => b.alive && b.team === 0 && b.completed && b.defId === f.altarId);
      return altar ? k.selectThen(altar, 'train-hero') : NONE;
    }
    case 'eco':
      return sel && sel.completed && g.getBuildingDef(sel.defId).isTownHall && sel.queue.length === 0 ? { cmd: `train:${f.workerId}` } : NONE;
    case 'army': {
      if (!selIs(f.barracksId) || sel!.queue.length > 1) return NONE;
      const first = (g.getBuildingDef(sel!.defId).trains ?? []).find((id) => !getUnitDef(id).isWorker && !getUnitDef(id).isHero);
      return first ? { cmd: `train:${first}` } : NONE;
    }
    case 'tier':
      return sel && sel.completed && g.getBuildingDef(sel.defId).isTownHall && sel.queue.length === 0 ? { cmd: 'upgrade' } : NONE;
    default:
      return NONE;
  }
}

/** Shared lookups and the two recurring patterns: "select this, then press that". */
class Kit {
  readonly faction: (typeof FACTION_META)['human'];
  readonly selUnits: UnitEntity[];
  readonly selBuilding: BuildingEntity | null;

  constructor(
    private readonly g: RTSGame,
    private readonly ctx: GuideContext
  ) {
    this.faction = FACTION_META[g.teams[0].faction];
    this.selUnits = g.getSelectedUnits().filter((u) => u.team === 0);
    this.selBuilding = g.selectedBuildingId
      ? (g.buildings.find((b) => b.id === g.selectedBuildingId && b.alive && b.team === 0) ?? null)
      : null;
  }

  get selFighters(): UnitEntity[] {
    return this.selUnits.filter((u) => !getUnitDef(u.defId).isNonCombatant);
  }

  get selWorkers(): UnitEntity[] {
    return this.selUnits.filter((u) => getUnitDef(u.defId).isWorker);
  }

  hall(): BuildingEntity | undefined {
    return this.g.buildings.find((b) => b.alive && b.team === 0 && b.completed && this.g.getBuildingDef(b.defId).isDropOff);
  }

  workers(): UnitEntity[] {
    return this.g.units.filter((u) => u.alive && u.team === 0 && getUnitDef(u.defId).isWorker);
  }

  has(defId: string): boolean {
    return this.g.buildings.some((b) => b.alive && b.team === 0 && b.defId === defId);
  }

  /** Select `b`, then press the command keyed `cmd`. */
  selectThen(b: BuildingEntity | undefined, cmd: string): Guide {
    if (!b) return NONE;
    if (this.selBuilding?.id === b.id) return { cmd };
    return { target: { x: b.x, y: b.y }, input: 'lmb', verb: '选中' };
  }

  /** Pick a worker, open the build menu, pick the building. */
  build(defId: string): Guide {
    if (this.selWorkers.length > 0) {
      return this.ctx.mode === 'buildMenu' ? { cmd: `build:${defId}` } : { cmd: 'build' };
    }
    return this.pickWorker();
  }

  /** Point at the worker nearest the hall (or ask for one to be trained). */
  pickWorker(): Guide {
    const hall = this.hall();
    const ws = this.workers();
    if (ws.length === 0) return this.selectThen(hall, `train:${this.faction.workerId}`);
    const near = hall ? nearest(ws, hall.x, hall.y) : ws[0];
    return { target: { x: near.x, y: near.y }, input: 'lmb', verb: '选工人' };
  }

  /** Get the army selected (` key), then right-click the target. */
  armyTo(x: number, y: number, verb: string): Guide {
    if (this.selFighters.length > 0) return { target: { x, y }, input: 'rmb', verb };
    return { input: 'key', key: '`', verb: '选中全军' };
  }
}

function nearest<T extends { x: number; y: number }>(list: T[], x: number, y: number): T {
  let best = list[0];
  let bd = Infinity;
  for (const e of list) {
    const d = Math.hypot(e.x - x, e.y - y);
    if (d < bd) {
      bd = d;
      best = e;
    }
  }
  return best;
}

function storyGuide(g: RTSGame, k: Kit): Guide {
  const step = g.getActiveQuestStep();
  if (!step) return NONE;
  const camp = g.buildings.find((b) => b.alive && b.team === 0 && b.defId === 'exile_camp');
  const enemiesIn = (zone: string) => g.units.filter((u) => u.alive && u.team !== 0 && u.zoneId === zone);

  switch (step.id) {
    case 'q1_scouts': {
      const foes = enemiesIn('zone_scouts');
      const hero = g.units.find((u) => u.alive && u.isProtagonist);
      if (foes.length === 0 || !hero) return NONE;
      const f = nearest(foes, hero.x, hero.y);
      if (k.selFighters.length === 0) return { target: { x: hero.x, y: hero.y }, input: 'drag', verb: '框选部队' };
      return { target: { x: f.x, y: f.y }, input: 'rmb', verb: '进攻' };
    }
    case 'q2_recruit': {
      const workers = k.workers().length;
      const trains = camp ? (g.getBuildingDef(camp.defId).trains ?? []) : [];
      const fighter = trains.find((id) => !getUnitDef(id).isWorker && !getUnitDef(id).isHero) ?? 'footman';
      return k.selectThen(camp, workers < 1 ? `train:${k.faction.workerId}` : `train:${fighter}`);
    }
    case 'q3_outpost': {
      const outpost = g.buildings.find((b) => b.alive && g.getBuildingDef(b.defId).isCapturableOutpost && b.team !== 0);
      const guards = enemiesIn('zone_outpost');
      const t = guards.length > 0 ? nearest(guards, outpost?.x ?? guards[0].x, outpost?.y ?? guards[0].y) : outpost;
      return t ? k.armyTo(t.x, t.y, '进攻') : NONE;
    }
    case 'q4_grow':
      return k.has(k.faction.barracksId) ? NONE : k.build(k.faction.barracksId);
    case 'q5_city': {
      const keep = g.buildings.find((b) => b.alive && g.getBuildingDef(b.defId).isCityKeep);
      if (!keep || !g.fog.isWorldExplored(keep.x, keep.y)) {
        // Unexplored: march toward the objective marker rather than reveal the keep
        const tx = step.targetTileX !== undefined ? (step.targetTileX + 0.5) * 32 : keep?.x;
        const ty = step.targetTileY !== undefined ? (step.targetTileY + 0.5) * 32 : keep?.y;
        return tx !== undefined && ty !== undefined ? k.armyTo(tx, ty, '进军') : NONE;
      }
      return k.armyTo(keep.x, keep.y, '攻城');
    }
    default:
      return NONE;
  }
}

function tipGuide(g: RTSGame, k: Kit, tipId: string): Guide {
  const f = k.faction;
  const myBuilding = (defId: string) => g.buildings.find((b) => b.alive && b.team === 0 && b.completed && b.defId === defId);
  switch (tipId) {
    case 'supply_soon':
      return k.build(f.foodBuildingId);
    case 'train_workers':
      return k.selectThen(k.hall(), `train:${f.workerId}`);
    case 'barracks_done': {
      const b = myBuilding(f.barracksId);
      const first = b ? (g.getBuildingDef(b.defId).trains ?? [])[0] : undefined;
      return first ? k.selectThen(b, `train:${first}`) : NONE;
    }
    case 'altar_hero':
      return k.selectThen(myBuilding(f.altarId), 'train-hero');
    case 'tech_up':
      return k.selectThen(k.hall(), 'upgrade');
    case 'skill_point': {
      const h = g.getPlayerHeroes().find((u) => u.skillPoints > 0);
      if (!h) return NONE;
      if (k.selUnits.some((u) => u.id === h.id)) return { cmd: 'learn' };
      return { target: { x: h.x, y: h.y }, input: 'lmb', verb: '选中英雄' };
    }
    case 'idle_worker': {
      const idle = k.selWorkers.filter((u) => u.order.type === 'idle');
      if (idle.length === 0) return { input: 'key', key: '.', verb: '空闲工人' };
      const mine = g.findNearestGoldMine(idle[0].x, idle[0].y);
      return mine ? { target: { x: mine.x, y: mine.y }, input: 'rmb', verb: '采金' } : NONE;
    }
    case 'lumber_low': {
      if (k.selWorkers.length === 0) return k.pickWorker();
      const tree = g.findNearestTree(k.selWorkers[0].x, k.selWorkers[0].y);
      return tree ? { target: { x: tree.x, y: tree.y }, input: 'rmb', verb: '伐木' } : NONE;
    }
    case 'creeps': {
      const hall = k.hall();
      if (!hall) return NONE;
      const creeps = g.units.filter((u) => u.alive && u.team === 2 && g.fog.isWorldExplored(u.x, u.y));
      if (creeps.length === 0) return NONE;
      const c = nearest(creeps, hall.x, hall.y);
      return k.armyTo(c.x, c.y, '清野');
    }
    case 'enemy_attack': {
      const mine = g.buildings.filter((b) => b.alive && b.team === 0);
      const foe = g.units.find(
        (u) => u.alive && u.team === 1 && !getUnitDef(u.defId).isWorker && mine.some((b) => Math.hypot(b.x - u.x, b.y - u.y) < 520)
      );
      return foe ? k.armyTo(foe.x, foe.y, '迎战') : NONE;
    }
    case 'hero_low': {
      const h = g.getPlayerHeroes().find((u) => u.hp < u.maxHp * 0.3);
      const hall = k.hall();
      if (!h || !hall) return NONE;
      if (!k.selUnits.some((u) => u.id === h.id)) return { target: { x: h.x, y: h.y }, input: 'lmb', verb: '选中英雄' };
      return { target: { x: hall.x, y: hall.y }, input: 'rmb', mod: 'Ctrl', verb: '撤退' };
    }
    case 'attack_move': {
      const foeHall = g.buildings.find((b) => b.alive && b.team === 1 && g.getBuildingDef(b.defId).isTownHall);
      return foeHall ? k.armyTo(foeHall.x, foeHall.y, '进攻') : NONE;
    }
    case 'groups':
      if (k.selFighters.length === 0) return { input: 'key', key: '`', verb: '选中全军' };
      return { input: 'key', mod: 'Ctrl', key: '2', verb: '编为 2 队' };
    case 'float_gold':
      return k.build(f.barracksId);
    default:
      return NONE;
  }
}
