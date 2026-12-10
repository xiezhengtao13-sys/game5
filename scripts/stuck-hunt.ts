// Dev tool: plays AI-vs-AI games and dumps the first unit per game that walks on the spot for 25s
// (position, order, path, nearby walls and units). Usage: npx vite-node scripts/stuck-hunt.ts <mapId> [runs] [human|orc] [human|orc]
import { EXPEDITION_MAPS, SKIRMISH_MAPS } from '../src/data/maps';
import { computeExpeditionBonuses, createInitialCitadelState } from '../src/data/citadel';
import { RTSGame } from '../src/engine/game';
import { RTSAI } from '../src/engine/ai';
const id = process.argv[2] ?? 'maple_woods';
const map = [...SKIRMISH_MAPS, ...EXPEDITION_MAPS].find((m) => m.id === id)!;
const expedition = map.mode === 'expedition';
const pf = (process.argv[4] ?? 'human') as 'human' | 'orc';
const ef = (process.argv[5] ?? 'human') as 'human' | 'orc';
const runs = Number(process.argv[3] ?? 3);
const T = 32;
for (let r = 0; r < runs; r++) {
  const citadel = createInitialCitadelState();
  citadel.buildings.keep.level = 2;
  const game = expedition
    ? new RTSGame({ map, mode: 'expedition', playerFaction: 'human', enemyFaction: map.enemyFaction, difficulty: 'easy', protagonistClass: 'paladin', metaBonuses: computeExpeditionBonuses(citadel) })
    : new RTSGame({ map, mode: 'skirmish', playerFaction: pf, enemyFaction: ef, difficulty: 'normal' });
  const ai0 = new RTSAI(0, 'normal');
  const stuck = new Map<string, { x: number; y: number; t: number }>();
  let done = false;
  for (let i = 0; i < 20 * 60 * 20 && !game.matchEnded && !done; i++) {
    game.step(0.05); ai0.update(game, 0.05);
    if (i % 40) continue;
    for (const u of game.units) {
      if (!u.alive) continue;
      const moving = Math.hypot(u.vx, u.vy) > 1;
      const prev = stuck.get(u.id);
      if (!prev || Math.hypot(prev.x - u.x, prev.y - u.y) > 6 || !moving) stuck.set(u.id, { x: u.x, y: u.y, t: game.elapsedTime });
      else if (game.elapsedTime - prev.t > 25) {
        const tx = Math.floor(u.x / T), ty = Math.floor(u.y / T);
        console.log(`run${r} t=${game.elapsedTime.toFixed(0)} ${u.defId} T${u.team} at (${(u.x / T).toFixed(2)},${(u.y / T).toFixed(2)}) v=(${u.vx.toFixed(1)},${u.vy.toFixed(1)}) order=${JSON.stringify(u.order)}`);
        console.log('  path', u.path.slice(0, 6).map((p: any) => `(${(p.x / T).toFixed(2)},${(p.y / T).toFixed(2)})`).join(' '), 'idx', u.pathIndex);
        const g: any = (game as any).grid;
        for (let y = ty - 3; y <= ty + 3; y++) {
          let row = '';
          for (let x = tx - 4; x <= tx + 4; x++) row += x === tx && y === ty ? '@' : g.isWalkable(x, y, false) ? '.' : '#';
          console.log('   ', row);
        }
        const near = game.units.filter((o) => o.alive && o !== u && Math.hypot(o.x - u.x, o.y - u.y) < 40).map((o) => `${o.defId}T${o.team}@(${(o.x / T).toFixed(2)},${(o.y / T).toFixed(2)}) ${o.order.type}`);
        console.log('  near', near.join('; '));
        done = true;
        break;
      }
    }
  }
}
