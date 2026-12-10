// Dev tool: a scripted player bot (team 0 run by the normal skirmish AI) plays a campaign chapter N times.
// Usage: npx vite-node scripts/chapter-bot.ts <chapterId> [N] [relaxed|standard] [keepLevel] [warCampLevel]
import { EXPEDITION_MAPS } from '../src/data/maps';
import { computeExpeditionBonuses, createInitialCitadelState } from '../src/data/citadel';
import { RTSGame } from '../src/engine/game';
import { RTSAI } from '../src/engine/ai';
import { getUnitDef } from '../src/engine/combat';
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
  let bossTick = 0;
  const dodge = process.env.NODODGE !== '1';
  for (let i = 0; i < 20 * 60 * 25 && !game.matchEnded; i++) {
    game.step(0.05);
    if (!map.rules?.escort) ai0.update(game, 0.05);
    // Escort: keep pressing "全军护卫" so the army sticks to the wagon
    if (process.env.TRACE && map.rules?.escort && i % 200 === 0) {
      const w = game.escortWagon;
      if (w) {
        const near = game.units.filter((u) => u.alive && u.team === 1 && Math.hypot(u.x - w.x, u.y - w.y) < 8 * 32);
        const mine = game.units.filter((u) => u.alive && u.team === 0 && !u.scripted);
        console.log(`t${Math.round(game.elapsedTime)} wagon(${Math.round(w.x / 32)},${Math.round(w.y / 32)}) hp${Math.round(w.hp)} ${game.escortState} wp${game.escortWaypoint} halt${game.escortHalt ? Math.round(game.escortHalt.until - game.elapsedTime) : '-'} foes${near.length}[${near.map((u) => u.defId).join(',')}] mine${mine.length} zoneLeft${game.units.filter((u) => u.alive && u.zoneId === 'zone_pass').length}`);
      }
    }
    if (map.rules?.escort && i % 60 === 0) {
      const h = game.escortHalt;
      const z = h?.zoneId && game.elapsedTime >= h.until ? map.storyZones!.find((zz) => zz.id === h.zoneId) : undefined;
      const w0 = game.escortWagon!;
      const raiders = game.units.some((u) => u.alive && u.team === 1 && !u.zoneId && Math.hypot(u.x - w0.x, u.y - w0.y) < 14 * 32);
      if (z && !game.isZoneCleared(z.id) && !raiders) {
        // Leave four guards on the wagon, send the rest to storm the zone
        const army = game.units.filter((u) => u.alive && u.team === 0 && !u.scripted && !getUnitDef(u.defId).isNonCombatant);
        const w = game.escortWagon!;
        army.sort((a, b) => Math.hypot(a.x - w.x, a.y - w.y) - Math.hypot(b.x - w.x, b.y - w.y));
        const strike = army.slice(4).filter((u) => u.order.type !== 'attackUnit' && u.order.type !== 'attackBuilding');
        game.issueAttackMove(strike.map((u) => u.id), (z.tileX + 0.5) * 32, (z.tileY + 0.5) * 32);
        game.setEscortFollow(army.slice(0, 4).map((u) => u.id));
      } else game.setEscortFollow('all');
    }
    // Boss: step out of the red rings, take the altar, then go for the dragon with a big army
    if (map.rules?.boss) {
      if (dodge) {
        for (const f of game.areaEffects) {
          if (f.kind !== 'dragonfire' || f.tickTimer < 0.5 || f.tickTimer > 50) continue;
          const inside = game.units.filter((u) => u.alive && u.team === 0 && Math.hypot(u.x - f.x, u.y - f.y) < f.radius + 12 && u.order.type !== 'move');
          for (const u of inside) {
            const a = Math.atan2(u.y - f.y, u.x - f.x);
            game.issueMove([u.id], f.x + Math.cos(a) * (f.radius + 40), f.y + Math.sin(a) * (f.radius + 40));
          }
        }
      }
      if ((bossTick -= 0.05) <= 0) {
        bossTick = 3;
        const army = game.units.filter((u) => u.alive && u.team === 0 && !['peasant', 'peon'].includes(u.defId));
        const food = army.reduce((a, u) => a + (u.isHero ? 5 : 2), 0);
        const altar = map.storyZones!.find((z) => z.id === 'zone_altar')!;
        const lair = map.storyZones!.find((z) => z.id === 'zone_lair')!;
        const idle = army.filter((u) => u.order.type === 'idle' || u.order.type === 'attackMove').map((u) => u.id);
        if (!game.isZoneCleared(altar.id) && food >= 40) game.issueAttackMove(idle, (altar.tileX + 0.5) * 32, (altar.tileY + 0.5) * 32);
        else if (game.isZoneCleared(altar.id) && (food >= 70 || game.elapsedTime > 1080)) game.issueAttackMove(idle, (lair.tileX + 0.5) * 32, (lair.tileY + 0.5) * 32);
      }
    }
    // Hero-start chapters: until a town hall is won, march the band on the next rescue zone
    if (map.rules?.heroStart && !map.rules.escort && (lead -= 0.05) <= 0) {
      lead = 3;
      const hasHall = game.buildings.some((b) => b.alive && b.team === 0);
      const next = (map.storyZones ?? []).find((z) => z.rescue && !game.isZoneCleared(z.id));
      const army = game.units.filter((u) => u.alive && u.team === 0 && !u.carryType && u.order.type !== 'gatherGold' && u.order.type !== 'gatherLumber' && u.order.type !== 'build' && u.order.type !== 'returnResource' && !['peasant', 'peon'].includes(u.defId));
      if (next && (!hasHall || army.length >= 10)) game.issueAttackMove(army.filter((u) => u.order.type === 'idle' || u.order.type === 'move' || !hasHall).map((u) => u.id), (next.tileX + 0.5) * 32, (next.tileY + 0.5) * 32);
    }
  }
  const s0 = game.teams[0].stats, s1 = game.teams[1].stats;
  const q = game.getCampaignQuests().map((x) => (x.completed ? '✓' : '·')).join('');
  const extra = map.rules?.escort ? ` wagon${Math.round(game.escortWagon?.hp ?? 0)} wp${game.escortWaypoint}` : map.rules?.boss ? ` boss${Math.round(game.bossUnit?.hp ?? 0)} ph${game.bossPhase}` : '';
  res.push(`${game.matchEnded ? (game.victory ? 'WIN' : 'LOSS(' + game.defeatReason + ')') : 'DRAW'} ${(game.elapsedTime / 60).toFixed(1)}m g${s0.goldGathered}/${s1.goldGathered} kills${s0.enemiesKilled}/${s1.enemiesKilled} q${q} waves${game.wavesSent}${extra}`);
}
console.log(map.id, pf, diff, relaxed ? 'relaxed' : 'standard', `keep${keepLv} camp${warCampLv} supply${bonuses.caps.armySupplyCap}`, '\n  ' + res.join('\n  '));
