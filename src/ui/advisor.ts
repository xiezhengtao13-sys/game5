import { BUILDINGS, FACTION_META, UNITS } from '../data/factions';
import { getUnitDef } from '../engine/combat';
import { TILE_SIZE } from '../engine/fog';
import type { RTSGame } from '../engine/game';

/**
 * In-match advisor: short, one-time tips that appear when they become relevant
 * (supply nearly capped, idle workers, first enemy attack...). Each tip is shown once per
 * player (ids persisted in settings), at most one at a time, never in a rapid burst.
 */
export interface AdvisorTip {
  id: string;
  icon: string;
  title: string;
  /** HTML body; may use <kbd> and <b>. */
  text: string;
  /** World position the "查看" button jumps to. */
  focus?: { x: number; y: number };
  urgent?: boolean;
}

/** Story prologue is an expedition map flagged as tutorial; it has its own quest panel. */
type AdvisorMode = 'skirmish' | 'expedition' | 'story';

interface TipRule {
  id: string;
  icon: string;
  title: string;
  modes: AdvisorMode[];
  urgent?: boolean;
  check: (g: RTSGame, f: Facts) => { text: string; focus?: { x: number; y: number } } | null;
}

interface Facts {
  t: number;
  faction: (typeof FACTION_META)['human'];
  workers: RTSGame['units'];
  army: RTSGame['units'];
  heroes: RTSGame['units'];
  hall: RTSGame['buildings'][number] | undefined;
  hasBuilding: (defId: string, completed?: boolean) => boolean;
}

const ALL: AdvisorMode[] = ['skirmish', 'expedition', 'story'];
const MATCH: AdvisorMode[] = ['skirmish', 'expedition'];

const RULES: TipRule[] = [
  {
    id: 'enemy_attack',
    icon: '⚔️',
    title: '敌军来袭！',
    modes: MATCH,
    urgent: true,
    check: (g) => {
      const mine = g.buildings.filter((b) => b.alive && b.team === 0);
      const foe = g.units.find(
        (u) => u.alive && u.team === 1 && !getUnitDef(u.defId).isWorker && mine.some((b) => Math.hypot(b.x - u.x, b.y - u.y) < 520)
      );
      if (!foe) return null;
      return {
        text: '集结全军迎战，在主城附近打更有利。',
        focus: { x: foe.x, y: foe.y },
      };
    },
  },
  {
    id: 'hero_low',
    icon: '❤️',
    title: '英雄生命垂危',
    modes: MATCH,
    urgent: true,
    check: (g, f) => {
      const h = f.heroes.find((u) => u.hp < u.maxHp * 0.3);
      if (!h) return null;
      return {
        text: `${UNITS[h.defId]?.name ?? '英雄'} 快撑不住了——撤回基地或喝药水。`,
        focus: { x: h.x, y: h.y },
      };
    },
  },
  {
    id: 'supply_soon',
    icon: '🍗',
    title: '人口快满了',
    modes: ALL,
    urgent: true,
    check: (g, f) => {
      const team = g.teams[0];
      if (f.t < 15 || team.foodCap >= 100 || team.foodCap - team.foodUsed > 3) return null;
      if (g.buildings.some((b) => b.alive && b.team === 0 && !b.completed && b.defId === f.faction.foodBuildingId)) return null;
      const food = BUILDINGS[f.faction.foodBuildingId];
      return {
        text: `人口 ${team.foodUsed}/${team.foodCap}，再造一座<b>${food?.name ?? '人口建筑'}</b>。`,
      };
    },
  },
  {
    id: 'welcome',
    icon: '👋',
    title: '第一步',
    modes: MATCH,
    check: (g, f) => {
      if (f.t < 1.5) return null;
      const farm = BUILDINGS[f.faction.foodBuildingId]?.name ?? '人口建筑';
      const barracks = BUILDINGS[f.faction.barracksId]?.name ?? '兵营';
      return {
        text: `先建<b>${farm}</b>（人口）和<b>${barracks}</b>（士兵）。`,
        focus: f.hall ? { x: f.hall.x, y: f.hall.y } : undefined,
      };
    },
  },
  {
    id: 'skill_point',
    icon: '✨',
    title: '学习技能',
    modes: ALL,
    check: (g, f) => {
      if (f.t < 4) return null;
      const h = f.heroes.find((u) => u.skillPoints > 0);
      if (!h) return null;
      return {
        text: '学会后用 <kbd>Q</kbd><kbd>E</kbd><kbd>R</kbd><kbd>F</kbd> 释放。',
        focus: { x: h.x, y: h.y },
      };
    },
  },
  {
    id: 'idle_worker',
    icon: '⛏️',
    title: '工人闲着',
    modes: ALL,
    check: (_g, f) => {
      if (f.t < 25) return null;
      const idle = f.workers.filter((w) => w.order.type === 'idle');
      if (idle.length === 0) return null;
      return {
        text: `${idle.length} 名工人闲着——派去采金或伐木。`,
        focus: { x: idle[0].x, y: idle[0].y },
      };
    },
  },
  {
    id: 'train_workers',
    icon: '👷',
    title: '多训练工人',
    modes: MATCH,
    check: (g, f) => {
      if (f.t < 45 || f.t > 420 || f.workers.length >= 9 || !f.hall || f.hall.queue.length > 0) return null;
      if (g.teams[0].gold < 120) return null;
      return {
        text: `工人越多收入越高，建议 10~12 名。`,
        focus: { x: f.hall.x, y: f.hall.y },
      };
    },
  },
  {
    id: 'barracks_done',
    icon: '🛡️',
    title: '兵营已建成',
    modes: MATCH,
    check: (g, f) => {
      const b = g.buildings.find((x) => x.alive && x.team === 0 && x.completed && x.defId === f.faction.barracksId);
      if (!b) return null;
      return {
        text: '训练士兵；悬停按钮可看兵种克制。',
        focus: { x: b.x, y: b.y },
      };
    },
  },
  {
    id: 'altar_hero',
    icon: '👑',
    title: '召唤英雄',
    modes: MATCH,
    check: (g, f) => {
      if (f.heroes.length > 0) return null;
      const altar = g.buildings.find((x) => x.alive && x.team === 0 && x.completed && x.defId === f.faction.altarId);
      if (!altar) return null;
      return {
        text: '召唤一位英雄——首位有优惠。',
        focus: { x: altar.x, y: altar.y },
      };
    },
  },
  {
    id: 'creeps',
    icon: '🗺️',
    title: '清理野怪',
    modes: MATCH,
    check: (g, f) => {
      if (f.t < 120 || f.heroes.length === 0 || f.army.length < 4) return null;
      const origin = f.hall ?? f.heroes[0];
      let best: { x: number; y: number; d: number } | null = null;
      for (const c of g.map.creepCamps) {
        if (c.tier === 'hard') continue;
        if (!g.units.some((u) => u.alive && u.team === 2 && u.campId === c.id)) continue;
        const x = c.tileX * TILE_SIZE + 16;
        const y = c.tileY * TILE_SIZE + 16;
        const d = Math.hypot(x - origin.x, y - origin.y);
        if (!best || d < best.d) best = { x, y, d };
      }
      if (!best) return null;
      return {
        text: '清理野怪：英雄升级，还能捡宝物。',
        focus: { x: best.x, y: best.y },
      };
    },
  },
  {
    id: 'lumber_low',
    icon: '🪵',
    title: '木材不足',
    modes: MATCH,
    check: (g, f) => {
      if (f.t < 150 || g.teams[0].lumber >= 40 || g.teams[0].gold < 300) return null;
      return { text: '派几名工人去伐木。' };
    },
  },
  {
    id: 'float_gold',
    icon: '🪙',
    title: '金币太多',
    modes: MATCH,
    check: (g, f) => {
      if (f.t < 180 || g.teams[0].gold < 750) return null;
      return { text: `存了 ${Math.floor(g.teams[0].gold)} 金——多造兵营或升级主城。` };
    },
  },
  {
    id: 'tech_up',
    icon: '⬆️',
    title: '升级主城',
    modes: MATCH,
    check: (g, f) => {
      if (f.t < 300 || g.teams[0].tier !== 1 || !f.hall || !f.hasBuilding(f.faction.barracksId, true)) return null;
      if (g.teams[0].gold < 300) return null;
      return {
        text: '解锁更强兵种、科技和第二位英雄。',
        focus: { x: f.hall.x, y: f.hall.y },
      };
    },
  },
  {
    id: 'groups',
    icon: '🔢',
    title: '编队',
    modes: ALL,
    check: (g, f) => {
      if (f.t < 200 || f.army.length < 5) return null;
      if (Object.keys(g.controlGroups).some((k) => Number(k) > 1 && (g.controlGroups[Number(k)]?.length ?? 0) > 0)) return null;
      return { text: '<kbd>Ctrl</kbd>+<kbd>2</kbd> 编队，按 <kbd>2</kbd> 选中。' };
    },
  },
  {
    id: 'attack_move',
    icon: '🚩',
    title: '是时候进攻了',
    modes: ['skirmish'],
    check: (g, f) => {
      if (f.t < 330 || f.army.length < 10) return null;
      const enemyHall = g.buildings.find((b) => b.alive && b.team === 1 && BUILDINGS[b.defId]?.isTownHall);
      if (!enemyHall) return null;
      if (f.army.some((u) => Math.hypot(u.x - enemyHall.x, u.y - enemyHall.y) < 900)) return null;
      return {
        text: '选中全军，在小地图上右键敌方基地。',
      };
    },
  },
];

export class Advisor {
  current: AdvisorTip | null = null;
  private shownAtGameTime = -999;
  private lastCheck = -1;

  constructor(
    private game: RTSGame,
    private isEnabled: () => boolean,
    private hasSeen: (id: string) => boolean,
    private markSeen: (id: string) => void
  ) {}

  /** Call every frame; cheap (rules are evaluated twice a second of game time). */
  update(): void {
    const g = this.game;
    if (!this.isEnabled()) {
      this.current = null;
      return;
    }
    if (this.current) {
      // tips fade on their own after a while so they never pile up on screen
      if (g.elapsedTime - this.shownAtGameTime > (this.current.urgent ? 18 : 28)) this.current = null;
      return;
    }
    if (g.elapsedTime - this.lastCheck < 0.5 || g.matchEnded) return;
    this.lastCheck = g.elapsedTime;

    const facts = this.facts();
    const mode: AdvisorMode = g.map.isStoryTutorial ? 'story' : g.mode;
    // Non-urgent tips are spaced out so a new player is never flooded
    const quiet = g.elapsedTime - this.shownAtGameTime > 22;
    for (const r of RULES) {
      if (!r.modes.includes(mode)) continue;
      if (!r.urgent && !quiet) continue;
      if (this.hasSeen(r.id)) continue;
      const hit = r.check(g, facts);
      if (!hit) continue;
      this.current = { id: r.id, icon: r.icon, title: r.title, text: hit.text, focus: hit.focus, urgent: r.urgent };
      this.shownAtGameTime = g.elapsedTime;
      this.markSeen(r.id);
      return;
    }
  }

  dismiss(): void {
    this.current = null;
  }

  private facts(): Facts {
    const g = this.game;
    const team = g.teams[0];
    const faction = FACTION_META[team.faction];
    const mine = g.units.filter((u) => u.alive && u.team === 0 && !u.isIllusion);
    const workers = mine.filter((u) => getUnitDef(u.defId).isWorker);
    const army = mine.filter((u) => !getUnitDef(u.defId).isNonCombatant);
    const heroes = mine.filter((u) => u.isHero);
    const hall = g.buildings.find((b) => b.alive && b.team === 0 && BUILDINGS[b.defId]?.isTownHall);
    return {
      t: g.elapsedTime,
      faction,
      workers,
      army,
      heroes,
      hall,
      hasBuilding: (defId, completed = false) =>
        g.buildings.some((b) => b.alive && b.team === 0 && b.defId === defId && (!completed || b.completed)),
    };
  }
}
