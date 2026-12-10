import { FACTION_META } from '../src/data/factions';
import { describe, expect, it } from 'vitest';
import { computeExpeditionBonuses, computeMetaCaps, createInitialCitadelState } from '../src/data/citadel';
import { EXPEDITION_MAPS } from '../src/data/maps';
import { grantHeroXp } from '../src/engine/combat';
import { RTSGame } from '../src/engine/game';

describe('Streamlined RTS Controls, Meta Caps & Chapter 1 Story Campaign', () => {
  it('keeps workers strictly non-combatant even under attack or right-box commands', () => {
    const map = EXPEDITION_MAPS[0];
    const game = new RTSGame({
      map,
      mode: 'expedition',
      playerFaction: 'human',
      protagonistClass: 'paladin',
      difficulty: 'easy',
      metaBonuses: computeExpeditionBonuses(createInitialCitadelState()),
    });

    const worker = game.spawnUnit('peasant', 0, 'human', 400, 400);
    const enemy = game.units.find((u) => u.alive && u.team === 1)!;
    game.fog.revealCircleWorld(enemy.x, enemy.y, 400);

    // Direct attack & right-drag attack MUST ignore non-combatant workers
    game.issueAttackUnit([worker.id], enemy.id);
    expect(worker.order.type).toBe('idle');

    game.issueRightBoxCommand([worker.id], enemy.x - 50, enemy.y - 50, enemy.x + 50, enemy.y + 50, false);
    expect(worker.order.type).toBe('idle');
  });

  it('executes Right-Drag Box: locks enemies if present, otherwise marches to box center', () => {
    const map = EXPEDITION_MAPS[0];
    const game = new RTSGame({
      map,
      mode: 'expedition',
      playerFaction: 'human',
      protagonistClass: 'blademaster',
      difficulty: 'easy',
      metaBonuses: computeExpeditionBonuses(createInitialCitadelState()),
    });

    const protag = game.units.find((u) => u.isProtagonist)!;
    expect(protag.defId).toBe('blademaster');

    // Case 1: Empty ground box -> moves to center of box!
    const emptyRes = game.issueRightBoxCommand([protag.id], 300, 1400, 500, 1600, false);
    expect(emptyRes.mode).toBe('move');
    expect(emptyRes.centerX).toBe(400);
    expect(emptyRes.centerY).toBe(1500);
    expect(protag.order.type).toBe('attackMove');
    expect(protag.order.targetX).toBe(400);
    expect(protag.order.targetY).toBe(1500);

    // Case 2: Box containing visible enemies -> locks onto enemies in box!
    const scout = game.units.find((u) => u.alive && u.zoneId === 'zone_scouts')!;
    game.fog.revealCircleWorld(scout.x, scout.y, 300);
    const atkRes = game.issueRightBoxCommand([protag.id], scout.x - 80, scout.y - 80, scout.x + 80, scout.y + 80, false);
    expect(atkRes.mode).toBe('attack');
    expect(atkRes.targetCount).toBeGreaterThanOrEqual(1);
    expect(protag.order.type).toBe('attackAreaTargets');
    expect(protag.order.priorityTargetIds).toContain(scout.id);
  });

  it('enforces Protagonist Hero death = immediate defeat & meta heroLevelCap', () => {
    const save = createInitialCitadelState();
    const caps = computeMetaCaps(save);
    expect(caps.heroLevelCap).toBe(5); // Initial cap Lv.5 before upgrading Hero Hall!

    const game = new RTSGame({
      map: EXPEDITION_MAPS[0],
      mode: 'expedition',
      playerFaction: 'human',
      protagonistClass: 'archmage',
      difficulty: 'easy',
      metaBonuses: computeExpeditionBonuses(save),
    });

    const protag = game.units.find((u) => u.isProtagonist)!;
    expect(protag.heroLevelCap).toBe(5);
    grantHeroXp(protag, 99999);
    expect(protag.heroLevel).toBe(5); // Strictly capped until unlocked in Citadel!

    // Sync leveled-up maxHp first, then drop protagonist to 1 HP next to an enemy
    game.step(0.05);
    const enemy = game.units.find((u) => u.alive && u.team === 1)!;
    protag.hp = 1;
    protag.x = enemy.x - 18;
    protag.y = enemy.y;
    enemy.order = { type: 'attackUnit', targetEntityId: protag.id };
    for (let i = 0; i < 40 && !protag.buffs.some((b) => b.id === 'last_stand'); i++) {
      game.step(0.05);
    }
    // The prologue forgives the first lethal blow exactly once...
    expect(game.matchEnded).toBe(false);
    expect(protag.alive).toBe(true);
    expect(protag.buffs.some((b) => b.id === 'last_stand' && b.invulnerable)).toBe(true);

    // ...after that, protagonist death is an immediate defeat
    protag.buffs = [];
    protag.hp = 1;
    for (let i = 0; i < 60 && !game.matchEnded; i++) {
      game.step(0.05);
    }
    expect(game.matchEnded).toBe(true);
    expect(game.victory).toBe(false);
    expect(game.defeatReason).toBe('hero_died');
  });

  it('supports Chapter 1 story progression: finite zoned enemies, capturing first base, and conquering Dawnspire City', () => {
    const game = new RTSGame({
      map: EXPEDITION_MAPS[0],
      mode: 'expedition',
      playerFaction: 'human',
      protagonistClass: 'paladin',
      difficulty: 'easy',
      metaBonuses: computeExpeditionBonuses(createInitialCitadelState()),
    });

    // Finite enemy garrison across 5 zones (~21 enemies)
    const enemies = game.units.filter((u) => u.alive && u.team === 1);
    expect(enemies.length).toBeGreaterThanOrEqual(15);
    expect(enemies.length).toBeLessThanOrEqual(25);
    expect(enemies.every((e) => e.zoneRadius && e.zoneRadius > 0)).toBe(true);

    // Capturing Bandit Outpost spawns Player's first Town Hall + 2 free workers!
    const outpost = game.buildings.find((b) => b.defId === 'bandit_outpost')!;
    const protag = game.units.find((u) => u.isProtagonist)!;
    outpost.hp = 5;
    protag.x = outpost.x;
    protag.y = outpost.y + 60;
    game.issueAttackBuilding([protag.id], outpost.id);
    for (let i = 0; i < 60 && !game.outpostCaptured; i++) {
      game.step(0.05);
    }
    expect(game.outpostCaptured).toBe(true);
    expect(game.buildings.some((b) => b.alive && b.team === 0 && b.defId === 'town_hall')).toBe(true);
    expect(game.units.filter((u) => u.alive && u.team === 0 && u.defId === 'peasant').length).toBeGreaterThanOrEqual(2);

    // Destroying Warlord Citadel conquers Dawnspire City -> Victory!
    const citadel = game.buildings.find((b) => b.defId === 'warlord_citadel')!;
    citadel.hp = 5;
    protag.x = citadel.x;
    protag.y = citadel.y + 80;
    game.issueAttackBuilding([protag.id], citadel.id);
    for (let i = 0; i < 60 && !game.matchEnded; i++) {
      game.step(0.05);
    }
    expect(game.matchEnded).toBe(true);
    expect(game.victory).toBe(true);
  });

  it('names only the enemy faction heroes in each chapter hero order', () => {
    for (const m of EXPEDITION_MAPS) {
      if (!m.enemyHeroOrder) continue;
      const heroes = FACTION_META[m.enemyFaction].heroIds;
      expect(m.enemyHeroOrder.every((id) => heroes.includes(id)), m.id).toBe(true);
    }
  });
});
