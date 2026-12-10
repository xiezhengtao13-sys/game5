import { SKIRMISH_MAPS } from '../src/data/maps';
import { RTSGame } from '../src/engine/game';
import { RTSAI } from '../src/engine/ai';
import { getUnitDef } from '../src/engine/combat';

const args = process.argv.slice(2);
const maxMinutes = Number(args[0] ?? 18);
const onlyMap = args[1]; // optional map id filter
const results: string[] = [];

for (const map of SKIRMISH_MAPS.filter((m) => !onlyMap || m.id === onlyMap)) {
  for (const [pf, ef] of [['human', 'orc'], ['orc', 'human'], ['human', 'human']] as const) {
    for (const diff of ['normal'] as const) {
      const game = new RTSGame({ map, mode: 'skirmish', playerFaction: pf, enemyFaction: ef, difficulty: diff });
      const ai0 = new RTSAI(0, diff);
      const stuck = new Map<string, { x: number; y: number; t: number }>();
      let stuckReports = 0;
      let firstContact = -1;
      let err = '';
      const dt = 0.05;
      const steps = (maxMinutes * 60) / dt;
      let i = 0;
      try {
        for (; i < steps && !game.matchEnded; i++) {
          game.step(dt);
          ai0.update(game, dt);
          if (i % 40 === 0) {
            for (const u of game.units) {
              if (!u.alive) continue;
              // "Stuck" = still trying to walk (non-zero velocity) yet barely displaced for 25s
              const moving = Math.hypot(u.vx, u.vy) > 1;
              const prev = stuck.get(u.id);
              if (!prev || Math.hypot(prev.x - u.x, prev.y - u.y) > 6 || !moving) {
                stuck.set(u.id, { x: u.x, y: u.y, t: game.elapsedTime });
              } else if (game.elapsedTime - prev.t > 25) {
                stuckReports++;
                if (stuckReports <= 3) console.log(`  stuck? ${map.id} ${u.defId} team${u.team} order=${u.order.type} at ${Math.round(u.x)},${Math.round(u.y)} path=${u.path.length}/${u.pathIndex}`);
                stuck.set(u.id, { x: u.x, y: u.y, t: game.elapsedTime });
              }
            }
            if (firstContact < 0) {
              const hurt = game.buildings.some((b) => b.alive && (b.team === 0 || b.team === 1) && b.hp < b.maxHp && b.completed && game.getBuildingDef(b.defId).isTownHall);
              if (hurt) firstContact = game.elapsedTime;
            }
          }
        }
      } catch (e) {
        err = (e as Error).stack?.split('\n').slice(0, 4).join(' | ') ?? String(e);
      }
      const t0 = game.teams[0];
      const t1 = game.teams[1];
      const army = (team: number) => game.units.filter((u) => u.alive && u.team === team && !getUnitDef(u.defId).isWorker).length;
      const blds = (team: number) => game.buildings.filter((b) => b.alive && b.team === team).length;
      results.push(
        `${map.id.padEnd(12)} ${pf}/${ef} ${diff} t=${(game.elapsedTime / 60).toFixed(1)}m ended=${game.matchEnded} victory=${game.matchEnded ? game.victory : "-"} ` +
          `firstHallHit=${firstContact < 0 ? '-' : (firstContact / 60).toFixed(1) + 'm'} ` +
          `T0 gold=${t0.stats.goldGathered} lum=${t0.stats.lumberGathered} tier=${t0.tier} army=${army(0)} bld=${blds(0)} food=${t0.foodUsed}/${t0.foodCap} | ` +
          `T1 gold=${t1.stats.goldGathered} lum=${t1.stats.lumberGathered} tier=${t1.tier} army=${army(1)} bld=${blds(1)} food=${t1.foodUsed}/${t1.foodCap} stuck=${stuckReports}${err ? ' ERR ' + err : ''}`
      );
    }
  }
}
console.log(results.join('\n'));
