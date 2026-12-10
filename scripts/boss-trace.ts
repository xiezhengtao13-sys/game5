// Dev tool: stage a fight against the chapter 10 dragon and trace phases and fire strikes.
import { EXPEDITION_MAPS } from '../src/data/maps';
import { computeExpeditionBonuses, createInitialCitadelState } from '../src/data/citadel';
import { RTSGame } from '../src/engine/game';
const map = EXPEDITION_MAPS.find((m) => m.id === 'exp_10_dragonlair')!;
const army = (process.argv[2] ?? 'footman:10,rifleman:10,knight:4,priest:4').split(',').map((s) => s.split(':'));
const dodge = process.argv[3] === 'dodge';
const game = new RTSGame({ map, mode: 'expedition', playerFaction: 'human', enemyFaction: 'orc', difficulty: 'normal', protagonistClass: 'paladin', metaBonuses: computeExpeditionBonuses(createInitialCitadelState()) });
const boss = game.bossUnit!;
const ids: string[] = [];
for (const [id, n] of army) for (let i = 0; i < Number(n); i++) ids.push(game.spawnUnit(id, 0, 'human', boss.x + (i % 8) * 24 - 90, boss.y + 420 + Math.floor(i / 8) * 24).id);
game.issueAttackMove(ids, boss.x, boss.y);
let strikes = 0;
for (let s = 0; s < 1200; s++) {
  for (let i = 0; i < 4; i++) game.step(0.05);
  const fires = game.areaEffects.filter((a) => a.kind === 'dragonfire');
  if (fires.some((f) => f.tickTimer > 1.7)) strikes++;
  // A dodging player steps out of every red ring
  if (dodge) for (const f of fires) for (const u of game.units) if (u.alive && u.team === 0 && Math.hypot(u.x - f.x, u.y - f.y) < f.radius + 10 && f.tickTimer > 0.6) {
    const a = Math.atan2(u.y - f.y, u.x - f.x);
    u.x = f.x + Math.cos(a) * (f.radius + 16); u.y = f.y + Math.sin(a) * (f.radius + 16);
  }
  const b = game.bossUnit;
  if (s % 25 === 0 || !b || game.matchEnded) {
    console.log(`t=${game.elapsedTime.toFixed(0)} boss ${b ? Math.round(b.hp) + '/' + b.maxHp : 'DEAD'} phase ${game.bossPhase} army ${game.units.filter((u) => u.alive && u.team === 0 && ids.includes(u.id)).length}/${ids.length} whelps ${game.units.filter((u) => u.alive && u.defId === 'dragon_whelp').length} strikes ${strikes}`, game.matchEnded ? `END ${game.victory} ${game.victoryReason ?? game.defeatReason}` : '');
  }
  if (!b || game.matchEnded) break;
}
