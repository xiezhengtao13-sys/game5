/**
 * A simple "new player" bot for the prologue: attack-moves the army at the current objective,
 * recruits, builds a barracks and farms, learns/casts hero skills. Used by scripts/story_bot.ts
 * and by the test suite to make sure the tutorial campaign stays winnable.
 */
import { EXPEDITION_MAPS } from '../../src/data/maps';
import { FACTION_META, BUILDINGS } from '../../src/data/factions';
import { RTSGame } from '../../src/engine/game';
import { RTSAI } from '../../src/engine/ai';
import { getUnitDef } from '../../src/engine/combat';
import { TILE_SIZE } from '../../src/engine/fog';
import type { ProtagonistClassId } from '../../src/types';

export interface PrologueResult {
  game: RTSGame;
  log: string[];
  objectives: Map<string, number>;
}

/**
 * retreatStyle: 'always' pulls the hero back below 35% HP, 'never' fights to the death,
 * 'after-save' only starts retreating once the prologue's one-time rescue has fired.
 */
export type RetreatStyle = 'always' | 'never' | 'after-save';

export function playPrologue(cls: ProtagonistClassId, maxMin = 30, retreatStyle: RetreatStyle = 'always'): PrologueResult {
  let wasSaved = false;
  const map = EXPEDITION_MAPS[0];
  const game = new RTSGame({ map, mode: 'expedition', playerFaction: 'human', enemyFaction: 'orc', protagonistClass: cls, difficulty: 'easy' });
  const helper = new RTSAI(0, 'normal') as unknown as { manageHeroSkillsAndSpells: (g: RTSGame, h: unknown[], u: unknown[]) => void };
  const fac = FACTION_META.human;
  const done = new Map<string, number>();
  const T = (tx: number, ty: number) => ({ x: (tx + 0.5) * TILE_SIZE, y: (ty + 0.5) * TILE_SIZE });
  let lastOrder = -99;
  let builtBarracks = false;
  let heroRetreating = false;
  const log: string[] = [];

  for (let i = 0; i < maxMin * 60 * 20 && !game.matchEnded; i++) {
    game.step(0.05);
    if (i % 20) continue;
    const t = game.elapsedTime;
    const mine = game.units.filter((u) => u.alive && u.team === 0);
    const workers = mine.filter((u) => getUnitDef(u.defId).isWorker);
    const army = mine.filter((u) => !getUnitDef(u.defId).isNonCombatant && !u.isIllusion);
    const hero = mine.find((u) => u.isProtagonist);
    const heroes = mine.filter((u) => u.isHero);
    const team = game.teams[0];
    const quest = game.getActiveQuestStep();
    for (const q of game.getCampaignQuests()) if (q.completed && !done.has(q.id)) { done.set(q.id, t); log.push(`${(t / 60).toFixed(1)}m done ${q.id} army=${army.length} heroLv=${hero?.heroLevel} hp=${hero ? Math.round(hero.hp) : 0}`); }

    helper.manageHeroSkillsAndSpells(game, heroes, mine);

    // Economy: recruit from camp / halls / barracks
    const prod = game.buildings.filter((b) => b.alive && b.team === 0 && b.completed && (b.defId === 'exile_camp' || b.defId === fac.townHallId || b.defId === fac.barracksId));
    for (const b of prod) {
      if (b.queue.length >= 2) continue;
      const trains = BUILDINGS[b.defId]?.trains ?? [];
      if (trains.includes(fac.workerId) && workers.length < (game.outpostCaptured ? 7 : 1)) game.issueTrainUnit(b.id, fac.workerId);
      else if (trains.includes('rifleman') && army.filter((u) => u.defId === 'rifleman').length < army.length / 2 && team.lumber >= 30 && game.issueTrainUnit(b.id, 'rifleman')) continue;
      else if (trains.includes('footman')) game.issueTrainUnit(b.id, 'footman');
    }
    // Workers gather
    for (const w of workers) {
      if (w.order.type !== 'idle') continue;
      const m = game.findNearestGoldMine(w.x, w.y);
      if (game.outpostCaptured && m && workers.filter((x) => x.order.type === 'gatherGold').length < 4) game.issueGatherGold([w.id], m.id);
      else { const tr = game.findNearestTree(w.x, w.y); if (tr) game.issueGatherLumber([w.id], tr.id); }
    }
    // Build barracks + farms after capturing the outpost
    const hall = game.buildings.find((b) => b.alive && b.team === 0 && b.defId === fac.townHallId);
    const home = hall ?? game.buildings.find((b) => b.alive && b.team === 0 && b.defId === 'exile_camp');
    if (home && workers.length > 0) {
      const builder = workers[0];
      const tryBuild = (defId: string) => {
        for (let r = 4; r < 10; r++) for (let a = 0; a < 12; a++) {
          const tx = Math.round(home.tileX + Math.cos(a) * r), ty = Math.round(home.tileY + Math.sin(a) * r);
          const d = BUILDINGS[defId];
          if (game.canPlaceBuilding(tx, ty, d.tileW, d.tileH)) { game.issueBuild(builder.id, defId, tx, ty); return true; }
        }
        return false;
      };
      const building = game.buildings.some((b) => b.alive && b.team === 0 && !b.completed);
      if (!building && hall && !builtBarracks && team.gold >= 160 && team.lumber >= 60) builtBarracks = tryBuild(fac.barracksId);
      else if (!building && team.foodCap - team.foodUsed <= 2 && team.gold >= 80) tryBuild(fac.foodBuildingId);
    }

    // Hero safety (a careful newbie pulls back a hurt hero)
    if (hero && hero.buffs.some((b) => b.id === 'last_stand')) wasSaved = true;
    const retreat = retreatStyle === 'always' || (retreatStyle === 'after-save' && wasSaved);
    if (hero && retreat) {
      if (!heroRetreating && hero.hp < hero.maxHp * 0.35) {
        heroRetreating = true;
        const base = hall ?? game.buildings.find((b) => b.alive && b.team === 0);
        const f = T(33, 36);
        const dest = base && Math.hypot(base.x - hero.x, base.y - hero.y) < Math.hypot(f.x - hero.x, f.y - hero.y) ? base : f;
        game.issueMove([hero.id], dest.x, dest.y);
      } else if (heroRetreating && hero.hp > hero.maxHp * 0.85) heroRetreating = false;
    }

    // Army: attack-move toward the active objective when strong enough
    if (t - lastOrder > 6 && quest && quest.targetTileX !== undefined) {
      const need: Record<string, number> = { q1_scouts: 3, q2_recruit: 99, q3_outpost: 5, q4_grow: 99, q5_city: 12 };
      const fighters = army.filter((u) => !(heroRetreating && u === hero));
      let target = T(quest.targetTileX, quest.targetTileY!);
      if (quest.id === 'q5_city') {
        // walk the road: bridge, then the gate, then the keep
        const bridgeAlive = game.units.some((u) => u.alive && u.zoneId === 'zone_bridge');
        const gateAlive = game.units.some((u) => u.alive && u.zoneId === 'zone_city_gate') || game.buildings.some((b) => b.alive && b.zoneId === 'zone_city_gate');
        target = bridgeAlive ? T(37, 30) : gateAlive ? T(46, 20) : T(53, 11);
      }
      if (fighters.length >= (need[quest.id] ?? 6)) {
        game.issueAttackMove(fighters.map((u) => u.id), target.x, target.y);
        lastOrder = t;
      } else if (quest.id === 'q5_city' || quest.id === 'q4_grow') {
        const rally = hall ?? game.buildings.find((b) => b.alive && b.team === 0);
        if (rally) game.issueMove(fighters.filter((u) => u.order.type === 'idle').map((u) => u.id), rally.x + 60, rally.y - 60);
        lastOrder = t;
      }
    }
  }
  return { game, log, objectives: done };
}
