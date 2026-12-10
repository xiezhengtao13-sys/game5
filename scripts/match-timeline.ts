// Dev tool: AI-vs-AI match with a per-minute timeline (tier, workers, army, hero, losses) and early deaths.
//   npx vite-node scripts/match-timeline.ts <mapId> <human/orc>
import { getMapById } from '../src/data/maps';
import { RTSGame } from '../src/engine/game';
import { RTSAI } from '../src/engine/ai';
import { getUnitDef } from '../src/engine/combat';
const map = getMapById(process.argv[2] ?? 'twin_rivers');
const [pf, ef] = (process.argv[3] ?? 'human/orc').split('/') as ['human' | 'orc', 'human' | 'orc'];
const game = new RTSGame({ map, mode: 'skirmish', playerFaction: pf, enemyFaction: ef, difficulty: 'normal' });
const ai0 = new RTSAI(0, 'normal');
let next = 60;
const aliveSet = new Map<string, { x: number; y: number; team: number; defId: string }>();
let lastAttacker = new Map<string, string>();
const origDamage = (game as unknown as { damageUnit: (...a: unknown[]) => void }).damageUnit.bind(game);
(game as unknown as { damageUnit: (...a: unknown[]) => void }).damageUnit = (src: unknown, victim: unknown, ...rest: unknown[]) => {
  const s = src as { defId?: string } | null;
  const v = victim as { id: string };
  if (s?.defId) lastAttacker.set(v.id, s.defId);
  return origDamage(src, victim, ...rest);
};
for (let i = 0; i < 16 * 60 * 20 && !game.matchEnded; i++) {
  game.step(0.05);
  ai0.update(game, 0.05);
  if (i % 20 === 0) {
    for (const u of game.units) {
      if (u.team > 1) continue;
      if (u.alive) aliveSet.set(u.id, { x: u.x, y: u.y, team: u.team, defId: u.defId });
      else if (aliveSet.has(u.id)) {
        const a = aliveSet.get(u.id)!;
        aliveSet.delete(u.id);
        const halls = game.buildings.filter((b) => game.getBuildingDef(b.defId).isTownHall);
        const near = halls.map((h) => `${h.team}:${Math.round(Math.hypot(h.x - a.x, h.y - a.y))}`).join(',');
        if (game.elapsedTime < 330) console.log(`   ${(game.elapsedTime).toFixed(0)}s T${a.team} ${a.defId} died; hallDist ${near}; lastHitBy ${lastAttacker.get(u.id) ?? '?'}`);
      }
    }
  }
  if (game.elapsedTime >= next) {
    next += 60;
    const line = [0, 1].map((t) => {
      const ts = game.teams[t];
      const units = game.units.filter((u) => u.alive && u.team === t);
      const comp: Record<string, number> = {};
      for (const u of units) if (!getUnitDef(u.defId).isWorker) comp[u.defId] = (comp[u.defId] ?? 0) + 1;
      const workers = units.filter((u) => getUnitDef(u.defId).isWorker).length;
      const hero = units.find((u) => u.isHero);
      const blds = game.buildings.filter((b) => b.alive && b.team === t).map((b) => b.defId);
      return `T${t}(${ts.faction}) lost${ts.stats.unitsLost} killedE${ts.stats.enemiesKilled} killedC${ts.stats.creepsKilled} tier${ts.tier} w${workers} g${ts.stats.goldGathered} hero${hero ? hero.heroLevel : '-'} food${ts.foodUsed}/${ts.foodCap} ${JSON.stringify(comp)} b${blds.length}`;
    });
    console.log(`${(game.elapsedTime / 60).toFixed(0)}m  ${line.join('  |  ')}`);
  }
}
console.log('ended', game.matchEnded, 'victory', game.victory, (game.elapsedTime / 60).toFixed(1));
