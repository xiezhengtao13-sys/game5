import type { Difficulty, GameMode, TeamState } from '../types';

type Stats = TeamState['stats'];

export interface DebriefInput {
  victory: boolean;
  mode: GameMode;
  isStory: boolean;
  difficulty: Difficulty;
  durationSec: number;
  you: Stats;
  foe: Stats;
  defeatReason?: 'hero_died' | 'base_destroyed' | 'escort_lost' | 'shrines_lost';
  /** Expeditions played on 轻松 (enemy AI one level below the chapter's own). */
  relaxed?: boolean;
  /** Expeditions: the citadel supply cap the player ran into, if they did. */
  citadelSupplyCap?: number;
}

export interface DebriefRow {
  label: string;
  you: number;
  foe: number;
  /** For losses a lower number is better. */
  lowerIsBetter?: boolean;
}

/** Side-by-side score rows for the end screen. */
export function debriefRows(you: Stats, foe: Stats): DebriefRow[] {
  return [
    { label: '🪙 采集金矿', you: you.goldGathered, foe: foe.goldGathered },
    { label: '🪵 采集木材', you: you.lumberGathered, foe: foe.lumberGathered },
    { label: '🛡️ 训练单位', you: you.unitsTrained, foe: foe.unitsTrained },
    { label: '⚔️ 击杀敌军', you: you.enemiesKilled, foe: foe.enemiesKilled },
    { label: '💀 损失单位', you: you.unitsLost, foe: foe.unitsLost, lowerIsBetter: true },
    { label: '🐺 清理野怪', you: you.creepsKilled, foe: foe.creepsKilled },
    { label: '👑 英雄等级', you: you.heroMaxLevel, foe: foe.heroMaxLevel },
  ];
}

/**
 * Two or three concrete, actionable lessons for the end screen, picked from where the player
 * fell furthest behind. A win gets "what next" advice instead.
 */
export function debriefTips(d: DebriefInput): string[] {
  const tips: string[] = [];
  const mins = Math.max(1, d.durationSec / 60);
  const { you, foe } = d;

  if (d.isStory) {
    if (d.victory) return ['序章完成！回领地用战利品强化英雄，再挑战第二章或遭遇战。'];
    if (d.defeatReason === 'hero_died') {
      return [
        '主角血量低于三成时立刻撤到后方，让步兵顶在前面——英雄活着才能翻盘。',
        '战斗前在军帐补充兵力，3 名以上步兵再推进下一个区域。',
        '记得点亮技能点（按 U），并在背包里使用生命药水。',
      ];
    }
    return ['稳扎稳打：先清理沿路的小股敌人升级英雄，再进攻城门。'];
  }

  if (d.victory) {
    if (d.mode === 'skirmish') {
      tips.push(
        d.difficulty === 'easy'
          ? '你已经掌握了基础运营！试试「普通」难度：敌人会更早进攻、兵力更多。'
          : d.difficulty === 'normal'
            ? '干得漂亮！「困难」难度的敌人 2 分半就会来袭——准备好早期防守了吗？'
            : '你已战胜最高难度的对手。试试更快获胜，或换一个阵营挑战自己。'
      );
    } else if (d.relaxed && you.unitsLost * 2 <= you.enemiesKilled) {
      tips.push('游刃有余！出征面板可切到「⚔️ 标准」：敌人更强，奖励多约三成。');
    } else {
      tips.push('回领地用战利品升级建筑与英雄，下一章的敌人更强。');
    }
    if (you.unitsLost > you.enemiesKilled) tips.push('这局损失比击杀多：交战前先集结部队，别让士兵一个个送上去。');
    return tips;
  }

  // Defeat: rank weaknesses by how far behind the player was.
  const ratio = (a: number, b: number) => (b <= 0 ? 1 : a / b);
  const candidates: { score: number; tip: string }[] = [];

  const goldRatio = ratio(you.goldGathered, foe.goldGathered);
  if (goldRatio < 0.85 || you.goldGathered / mins < 120) {
    candidates.push({
      score: 1 - goldRatio + (you.goldGathered / mins < 120 ? 0.3 : 0),
      tip: '经济落后：城镇大厅要一直训练工人，一座金矿约 5–6 名采金；按 <kbd>.</kbd> 找到空闲工人。',
    });
  }
  const armyRatio = ratio(you.unitsTrained, foe.unitsTrained);
  if (armyRatio < 0.8) {
    candidates.push({
      score: 1 - armyRatio,
      tip: '兵力不足：有了余钱就多造一座兵营，让生产队列别停下来。',
    });
  }
  if (you.heroMaxLevel < foe.heroMaxLevel) {
    candidates.push({
      score: 0.25 * (foe.heroMaxLevel - you.heroMaxLevel),
      tip: '英雄等级落后：开局就带英雄和 2–3 名士兵去清理基地附近的绿色（简单）营地。',
    });
  }
  const tradeRatio = ratio(you.enemiesKilled, Math.max(1, you.unitsLost));
  if (you.unitsLost >= 6 && tradeRatio < 0.8) {
    candidates.push({
      score: 1 - tradeRatio,
      tip: '交战吃亏：近战单位顶在前、远程跟在后；选中单位查看「克制」提示，用对的兵种打对的敌人。',
    });
  }
  if (you.lumberGathered < foe.lumberGathered * 0.6) {
    candidates.push({
      score: 0.6,
      tip: '木材不够：分 2–4 名工人去伐木，农场、兵营和科技都离不开木头。',
    });
  }
  if (you.buildingsConstructed < 3 && mins > 6) {
    candidates.push({
      score: 0.5,
      tip: '建筑太少：记得及时建造农场提升人口上限，并尽早造出祭坛召唤英雄。',
    });
  }

  if (d.mode === 'expedition' && d.citadelSupplyCap) {
    candidates.push({
      score: 0.7,
      tip: `人口受限：本战最多 ${d.citadelSupplyCap} 人口——回领地升级领主堡，每级 +14 人口，2 级解锁三本。`,
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  for (const c of candidates.slice(0, 3)) tips.push(c.tip);
  if (tips.length === 0) {
    tips.push('差一点就赢了！敌军来袭时把部队拉回大厅附近防守，打退进攻后再反击。');
  }
  if (d.mode === 'skirmish' && d.difficulty !== 'easy' && tips.length < 3) {
    tips.push('想先熟悉节奏？「简单」难度的敌人大约 7 分钟后才会第一次进攻。');
  }
  return tips;
}
