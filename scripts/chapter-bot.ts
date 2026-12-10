// Dev tool: a scripted player bot (team 0 run by the normal skirmish AI) plays a campaign chapter N times.
// Usage: npx vite-node scripts/chapter-bot.ts <chapterId> [N] [relaxed]
import { EXPEDITION_MAPS } from '../src/data/maps';
import { computeExpeditionBonuses, createInitialCitadelState } from '../src/data/citadel';
import { RTSGame } from '../src/engine/game';
import { RTSAI } from '../src/engine/ai';
const map = EXPEDITION_MAPS.find((m) => m.id === process.argv[2])!;
const N = Number(process.argv[3] ?? 4);
const relaxed = process.argv[4] === 'relaxed';
const lower = { easy: 'easy', normal: 'easy', hard: 'normal' } as const;
const diff = relaxed ? lower[map.defaultDifficulty] : map.defaultDifficulty;
const res: string[] = [];
for (let k = 0; k < N; k++) {
  const game = new RTSGame({ map, mode: 'expedition', playerFaction: 'human', enemyFaction: map.enemyFaction, difficulty: diff,
    protagonistClass: 'paladin', metaBonuses: computeExpeditionBonuses(createInitialCitadelState()) });
  const ai0 = new RTSAI(0, 'normal');
  for (let i = 0; i < 20 * 60 * 25 && !game.matchEnded; i++) { game.step(0.05); ai0.update(game, 0.05); }
  const s0 = game.teams[0].stats, s1 = game.teams[1].stats;
  res.push(`${game.matchEnded ? (game.victory ? 'WIN' : 'LOSS(' + game.defeatReason + ')') : 'DRAW'} ${(game.elapsedTime / 60).toFixed(1)}m g${s0.goldGathered}/${s1.goldGathered} kills${s0.enemiesKilled}/${s1.enemiesKilled}`);
}
console.log(map.id, diff, relaxed ? 'relaxed' : 'standard', '\n  ' + res.join('\n  '));
