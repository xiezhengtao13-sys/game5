// Dev tool: a scripted player bot (team 0 run by the normal skirmish AI) plays a campaign chapter N times.
// Usage: npx vite-node scripts/chapter-bot.ts <chapterId> [N] [relaxed|standard] [keepLevel] [warCampLevel]
import { EXPEDITION_MAPS } from '../src/data/maps';
import { computeExpeditionBonuses, createInitialCitadelState } from '../src/data/citadel';
import { RTSGame } from '../src/engine/game';
import { RTSAI } from '../src/engine/ai';
const map = EXPEDITION_MAPS.find((m) => m.id === process.argv[2])!;
const N = Number(process.argv[3] ?? 4);
const relaxed = process.argv[4] === 'relaxed';
const keepLv = Number(process.argv[5] ?? 1);
const warCampLv = Number(process.argv[6] ?? 0);
const citadel = createInitialCitadelState();
citadel.buildings.keep.level = keepLv;
if (warCampLv > 0) citadel.buildings.war_camp = { built: true, level: warCampLv };
const pf = (process.env.FACTION ?? 'human') as 'human' | 'orc';
const bonuses = computeExpeditionBonuses(citadel);
const lower = { easy: 'easy', normal: 'easy', hard: 'normal' } as const;
const diff = relaxed ? lower[map.defaultDifficulty] : map.defaultDifficulty;
const res: string[] = [];
for (let k = 0; k < N; k++) {
  const game = new RTSGame({ map, mode: 'expedition', playerFaction: pf, enemyFaction: map.enemyFaction, difficulty: diff,
    protagonistClass: pf === 'orc' ? 'blademaster' : 'paladin', metaBonuses: bonuses });
  const ai0 = new RTSAI(0, 'normal');
  let lead = 0;
  for (let i = 0; i < 20 * 60 * 25 && !game.matchEnded; i++) {
    game.step(0.05);
    ai0.update(game, 0.05);
    // Hero-start chapters: until a town hall is won, march the band on the next rescue zone
    if (map.rules?.heroStart && (lead -= 0.05) <= 0) {
      lead = 3;
      const hasHall = game.buildings.some((b) => b.alive && b.team === 0);
      const next = (map.storyZones ?? []).find((z) => z.rescue && !game.isZoneCleared(z.id));
      const army = game.units.filter((u) => u.alive && u.team === 0 && !u.carryType && u.order.type !== 'gatherGold' && u.order.type !== 'gatherLumber' && u.order.type !== 'build' && u.order.type !== 'returnResource' && !['peasant', 'peon'].includes(u.defId));
      if (next && (!hasHall || army.length >= 10)) game.issueAttackMove(army.filter((u) => u.order.type === 'idle' || u.order.type === 'move' || !hasHall).map((u) => u.id), (next.tileX + 0.5) * 32, (next.tileY + 0.5) * 32);
    }
  }
  const s0 = game.teams[0].stats, s1 = game.teams[1].stats;
  const q = game.getCampaignQuests().map((x) => (x.completed ? '✓' : '·')).join('');
  res.push(`${game.matchEnded ? (game.victory ? 'WIN' : 'LOSS(' + game.defeatReason + ')') : 'DRAW'} ${(game.elapsedTime / 60).toFixed(1)}m g${s0.goldGathered}/${s1.goldGathered} kills${s0.enemiesKilled}/${s1.enemiesKilled} q${q} waves${game.wavesSent}`);
}
console.log(map.id, pf, diff, relaxed ? 'relaxed' : 'standard', `keep${keepLv} camp${warCampLv} supply${bonuses.caps.armySupplyCap}`, '\n  ' + res.join('\n  '));
