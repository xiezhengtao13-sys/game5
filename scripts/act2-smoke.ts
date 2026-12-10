// Dev tool: smoke-test chapter rules (waves, rescues, quests) headlessly.
import { EXPEDITION_MAPS } from '../src/data/maps';
import { computeExpeditionBonuses, createInitialCitadelState } from '../src/data/citadel';
import { RTSGame } from '../src/engine/game';
const id = process.argv[2];
const map = EXPEDITION_MAPS.find((m) => m.id === id)!;
const citadel = createInitialCitadelState();
const game = new RTSGame({ map, mode: 'expedition', playerFaction: 'human', enemyFaction: map.enemyFaction, difficulty: map.defaultDifficulty, protagonistClass: 'paladin', metaBonuses: computeExpeditionBonuses(citadel) });
const count = () => {
  const t = (team: number) => game.units.filter((u) => u.alive && u.team === team).length;
  const b = (team: number) => game.buildings.filter((x) => x.alive && x.team === team).length;
  return `units ${t(0)}/${t(1)}/${t(2)} bld ${b(0)}/${b(1)}`;
};
console.log(id, 'start', count(), 'quests', game.getCampaignQuests().map((q) => `${q.title}${q.completed ? '✓' : ''}`).join(' | '));
for (let s = 0; s < 900; s += 1) {
  for (let i = 0; i < 20; i++) game.step(0.05);
  if (s % 60 === 59) console.log(`t=${Math.round(game.elapsedTime)}`, count(), 'waves', game.wavesSent, 'next', game.nextWaveIn()?.toFixed(0), 'q', game.getCampaignQuests().map((q) => (q.completed ? '✓' : q.progressText || '·')).join(' '), game.matchEnded ? (game.victory ? 'WIN' : 'LOSS ' + game.defeatReason) : '');
  if (game.matchEnded) break;
}
// force-clear a rescue zone to test the handover
if (id === 'exp_7_maple' && !game.matchEnded) {
  for (const u of game.units) if (u.zoneId === 'zone_town') u.alive = false;
  for (let i = 0; i < 40; i++) game.step(0.05);
  console.log('after freeing town', count(), game.alerts.map((a) => a.text).slice(-2));
}
// Escort: march the whole army with the wagon, killing whatever threatens it
if (id === 'exp_9_dragonspine' && game.matchEnded === false) {
  console.log('escort state', game.escortState, 'wp', game.escortWaypoint);
}
// Boss: teleport the army next to the dragon and let it fight
if (id === 'exp_10_dragonlair' && !game.matchEnded) {
  const boss = game.bossUnit!;
  console.log('boss', boss.defId, boss.hp, '/', boss.maxHp);
}
