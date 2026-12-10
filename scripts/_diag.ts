import { EXPEDITION_MAPS } from '../src/data/maps';
import { computeExpeditionBonuses, createInitialCitadelState } from '../src/data/citadel';
import { RTSGame } from '../src/engine/game';
import { RTSAI } from '../src/engine/ai';
const map = EXPEDITION_MAPS.find((m) => m.id === process.argv[2])!;
const runs = Number(process.argv[3] ?? 1);
for (let k = 0; k < runs; k++) {
const game = new RTSGame({ map, mode: 'expedition', playerFaction: 'human', enemyFaction: map.enemyFaction, difficulty: 'easy',
  protagonistClass: 'paladin', metaBonuses: computeExpeditionBonuses(createInitialCitadelState()) });
const ai0 = new RTSAI(0, 'normal');
const summ = (team: number) => {
  const cnt: Record<string, number> = {};
  for (const u of game.units) if (u.alive && u.team === team && !u.isIllusion) cnt[u.defId] = (cnt[u.defId] ?? 0) + 1;
  const b: Record<string, number> = {};
  for (const x of game.buildings) if (x.alive && x.team === team) b[x.defId] = (b[x.defId] ?? 0) + 1;
  const t = game.teams[team];
  const heroes = game.units.filter(u => u.alive && u.team === team && u.isHero).map(u => `${u.defId}L${u.level}`).join(',');
  return `g${Math.round(t.gold)} l${Math.round(t.lumber)} f${t.foodUsed}/${t.foodCap} T${t.tier} H[${heroes}] dead${t.deadHeroes?.length ?? 0} ${JSON.stringify(cnt)} ${JSON.stringify(b)}`;
};
for (let i = 0; i < 25 * 60 * 20 && !game.matchEnded; i++) {
  game.step(0.05); ai0.update(game, 0.05);
  if (i % (20 * 60 * 5) === 0 && i > 0) console.log(`--- ${(game.elapsedTime/60).toFixed(0)}m\n P ${summ(0)}\n E ${summ(1)}`);
}
console.log('END', game.matchEnded ? (game.victory ? 'WIN' : 'LOSS') : 'DRAW', (game.elapsedTime/60).toFixed(1), '\n P', summ(0), '\n E', summ(1));
}
