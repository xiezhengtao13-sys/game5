import { EXPEDITION_MAPS } from '../src/data/maps';
import { computeExpeditionBonuses, createInitialCitadelState } from '../src/data/citadel';
import { RTSGame } from '../src/engine/game';
const map = EXPEDITION_MAPS.find((m) => m.id === 'exp_9_dragonspine')!;
const game = new RTSGame({ map, mode: 'expedition', playerFaction: 'human', enemyFaction: 'orc', difficulty: 'normal', protagonistClass: 'paladin', metaBonuses: computeExpeditionBonuses(createInitialCitadelState()) });
for (let s = 0; s < 400; s++) {
  for (let i = 0; i < 20; i++) game.step(0.05);
  const w = game.escortWagon!;
  if (s % 5 === 0 || game.matchEnded) {
    const p0 = game.units.filter((u) => u.alive && u.team === 0);
    console.log(`t=${Math.round(game.elapsedTime)} wagon ${Math.round(w.x/32)},${Math.round(w.y/32)} hp${Math.round(w.hp)} ${game.escortState} wp${game.escortWaypoint} order ${w.order.type} p0=${p0.length} e=${game.units.filter((u) => u.alive && u.team === 1).length}`, game.matchEnded ? `END ${game.victory} ${game.defeatReason}` : '', game.alerts.slice(-1).map(a=>a.text).join());
  }
  if (game.matchEnded) break;
}
