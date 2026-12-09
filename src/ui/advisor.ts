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
        text: '敌人正在进攻你的基地。按 <kbd>`</kbd> 选中全部军队，<b>右键点击敌人</b>迎战。在己方防御塔和主城附近作战更有利，工人不会参战，不用担心。',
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
        text: `${UNITS[h.defId]?.name ?? '英雄'} 快撑不住了！按 <kbd>Ctrl</kbd>+<b>右键</b> 强制撤回基地（撤退时不会停下来打架），或使用背包里的药水。英雄阵亡后需要在祭坛花钱复活。`,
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
        text: `人口 ${team.foodUsed}/${team.foodCap}，满了就无法再训练单位。选中一名工人，按 <kbd>B</kbd> 打开建造菜单，建造<b>${food?.name ?? '人口建筑'}</b>（每座 +${food?.foodProvided ?? 0} 人口）。`,
      };
    },
  },
  {
    id: 'welcome',
    icon: '👋',
    title: '欢迎，指挥官！',
    modes: MATCH,
    check: (g, f) => {
      if (f.t < 1.5) return null;
      const farm = BUILDINGS[f.faction.foodBuildingId]?.name ?? '人口建筑';
      const barracks = BUILDINGS[f.faction.barracksId]?.name ?? '兵营';
      return {
        text: `你的工人已自动开始采金和伐木。胜利条件：<b>摧毁敌方所有建筑</b>。<br>第一步：左键点选一名工人，按 <kbd>B</kbd> 建造一座<b>${farm}</b>（提升人口）和一座<b>${barracks}</b>（训练士兵）。随时按 <kbd>Esc</kbd> 暂停。`,
        focus: f.hall ? { x: f.hall.x, y: f.hall.y } : undefined,
      };
    },
  },
  {
    id: 'skill_point',
    icon: '✨',
    title: '英雄可以学习技能',
    modes: ALL,
    check: (g, f) => {
      if (f.t < 4) return null;
      const h = f.heroes.find((u) => u.skillPoints > 0);
      if (!h) return null;
      return {
        text: '英雄有未使用的技能点。选中英雄（<kbd>F1</kbd>），点击右下角指令面板中标有 <b>“学”</b> 的技能按钮即可学会。学会后用 <kbd>Q</kbd> <kbd>E</kbd> <kbd>R</kbd> <kbd>F</kbd> 释放。',
        focus: { x: h.x, y: h.y },
      };
    },
  },
  {
    id: 'idle_worker',
    icon: '⛏️',
    title: '有工人在闲着',
    modes: ALL,
    check: (_g, f) => {
      if (f.t < 25) return null;
      const idle = f.workers.filter((w) => w.order.type === 'idle');
      if (idle.length === 0) return null;
      return {
        text: `${idle.length} 名工人没有活干。按 <kbd>.</kbd> 选中空闲工人，然后<b>右键点击金矿或树林</b>。底部编队栏的 ⛏️ 按钮也会显示空闲工人数量。`,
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
        text: `更多工人 = 更多收入。选中主城，点击<b>${UNITS[f.faction.workerId]?.name ?? '工人'}</b>训练（建议 10~12 名：5 名采金，其余伐木）。`,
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
        text: '选中兵营，在右下角点击兵种按钮训练士兵；<b>鼠标悬停</b>可以看到兵种克制关系。选中兵营后<b>右键地面</b>可以设置集结点，新兵会自动前往。',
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
        text: '祭坛已建好！选中祭坛召唤一位英雄（第一位英雄有优惠）。英雄会升级、学技能、拾取宝物，是军队的核心。',
        focus: { x: altar.x, y: altar.y },
      };
    },
  },
  {
    id: 'creeps',
    icon: '🗺️',
    title: '清理野怪练级',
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
        text: '地图上的<b>中立野怪</b>（小地图上的黄点）守着宝物和经验。带英雄和部队去清理最近的营地，英雄升级后会强大得多。打完记得让英雄右键拾取掉落物。',
        focus: { x: best.x, y: best.y },
      };
    },
  },
  {
    id: 'lumber_low',
    icon: '🪵',
    title: '木材不够了',
    modes: MATCH,
    check: (g, f) => {
      if (f.t < 150 || g.teams[0].lumber >= 40 || g.teams[0].gold < 300) return null;
      return { text: '高级兵种、科技和建筑都需要木材。选中几名工人，<b>右键点击树林</b>让他们去伐木。' };
    },
  },
  {
    id: 'float_gold',
    icon: '🪙',
    title: '金币囤积太多',
    modes: MATCH,
    check: (g, f) => {
      if (f.t < 180 || g.teams[0].gold < 750) return null;
      return { text: `你存了 ${Math.floor(g.teams[0].gold)} 金币，钱只有花出去才能变成战斗力：再建一座兵营同时训练，或升级主城、研究科技。` };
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
        text: '选中主城，点击 <b>⬆️ 升级</b>。升级后解锁更强的兵种与科技，还能拥有第二位英雄。',
        focus: { x: f.hall.x, y: f.hall.y },
      };
    },
  },
  {
    id: 'groups',
    icon: '🔢',
    title: '小技巧：编队',
    modes: ALL,
    check: (g, f) => {
      if (f.t < 200 || f.army.length < 5) return null;
      if (Object.keys(g.controlGroups).some((k) => Number(k) > 1 && (g.controlGroups[Number(k)]?.length ?? 0) > 0)) return null;
      return { text: '框选部队后按 <kbd>Ctrl</kbd>+<kbd>2</kbd> 编为 2 队，之后按 <kbd>2</kbd> 即可瞬间选中，连按两次镜头会跳过去。按 <kbd>`</kbd> 选中全部军队。' };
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
        text: '你的军队已经很可观了！按 <kbd>`</kbd> 选中全军，<b>在小地图上右键点击敌方基地</b>：部队会一路行军并自动迎战。按住 <kbd>Shift</kbd> 可以连续设置路点。',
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
