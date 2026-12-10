import { ABILITIES, BUILDINGS, FACTION_META, UNITS } from '../data/factions';
import type { Difficulty, TeamId, UnitEntity } from '../types';
import { TILE_SIZE } from './fog';
import { canLearnAbility } from './combat';
import { GOLD_MINE_SATURATION, type RTSGame } from './game';

/** Attack pacing per difficulty: earliest first wave (seconds), first wave size and wave size cap. */
export const AI_PACING: Record<Difficulty, { firstAttackSec: number; firstWave: number; waveCap: number }> = {
  easy: { firstAttackSec: 420, firstWave: 4, waveCap: 10 },
  normal: { firstAttackSec: 270, firstWave: 6, waveCap: 14 },
  hard: { firstAttackSec: 150, firstWave: 7, waveCap: 18 },
};

export class RTSAI {
  private decisionTimer = 1.5;
  private attackWaveCount = 0;
  private creepTargetId: string | null = null;
  private waveUnitIds = new Set<string>();
  private readonly team: TeamId;
  private readonly difficulty: Difficulty;

  constructor(team: TeamId, difficulty: Difficulty) {
    this.team = team;
    this.difficulty = difficulty;
  }

  update(game: RTSGame, dt: number): void {
    this.decisionTimer -= dt;
    if (this.decisionTimer > 0) return;

    const interval = this.difficulty === 'hard' ? 1.4 : this.difficulty === 'normal' ? 2.1 : 3.2;
    this.decisionTimer = interval;

    const teamState = game.teams[this.team];
    if (!teamState) return;
    const faction = FACTION_META[teamState.faction];

    // Slight income handicap/boost by difficulty so Easy is approachable and Hard feels fierce
    if (this.difficulty === 'hard') {
      teamState.gold += 14;
      teamState.lumber += 6;
    } else if (this.difficulty === 'normal') {
      teamState.gold += 4;
    }

    // Story garrisons and chapter raiders follow their own scripts
    const myBuildings = game.buildings.filter((b) => b.alive && b.team === this.team && !b.zoneId);
    const myTownHalls = myBuildings.filter((b) => BUILDINGS[b.defId]?.isTownHall);
    if (myTownHalls.length === 0) return;
    const mainHall = myTownHalls[0];

    const myUnits = game.units.filter((u) => u.alive && u.team === this.team && !u.zoneId && !u.waveUnit);
    const workers = myUnits.filter((u) => UNITS[u.defId]?.isWorker);
    const army = myUnits.filter((u) => !UNITS[u.defId]?.isWorker && !u.isIllusion);
    const heroes = army.filter((u) => u.isHero);

    // 1. Worker management: ensure gathering & building
    this.manageWorkers(game, workers, mainHall, myBuildings);

    // 2. Train workers up to target
    // ~6 on gold saturates a mine; the rest chop lumber (lumber gates every tech and most units)
    const targetWorkers = this.difficulty === 'hard' ? 13 : this.difficulty === 'normal' ? 11 : 9;
    if (workers.length + this.countQueued(myTownHalls, faction.workerId) < targetWorkers) {
      game.issueTrainUnit(mainHall.id, faction.workerId);
    }

    // 3. Build order & Supply management
    this.manageBuildOrder(game, workers, mainHall, myBuildings, faction, teamState);

    // 4. Tech upgrades & Town Hall tiering
    this.manageTechAndTraining(game, myBuildings, myTownHalls, heroes, faction, teamState, army.length);

    // 5. Hero skill learning & spell casting
    this.manageHeroSkillsAndSpells(game, heroes, myUnits, mainHall?.x, mainHall?.y);

    // 6. Tactical Army Control: Defend base -> Creep for Hero XP -> Attack enemy!
    this.manageArmyTactics(game, army, heroes, mainHall);
  }

  private storyTimer = 0;

  /** Story garrison and raid heroes learn and cast spells (their movement follows the chapter script). */
  updateStoryHeroes(game: RTSGame, dt: number): void {
    this.storyTimer -= dt;
    if (this.storyTimer > 0) return;
    this.storyTimer = 1.5;
    const heroes = game.units.filter((u) => u.alive && u.team === this.team && u.isHero && (u.zoneId || u.waveUnit));
    if (heroes.length === 0) return;
    this.manageHeroSkillsAndSpells(game, heroes, game.units.filter((u) => u.alive && u.team === this.team));
  }

  private countQueued(buildings: { queue: { defId: string }[] }[], defId: string): number {
    let n = 0;
    for (const b of buildings) {
      for (const q of b.queue) {
        if (q.defId === defId) n++;
      }
    }
    return n;
  }

  private manageWorkers(
    game: RTSGame,
    workers: UnitEntity[],
    mainHall: { id: string; x: number; y: number },
    myBuildings: { id: string; completed: boolean; hp: number; maxHp: number; x: number; y: number }[]
  ): void {
    // Finish any incomplete building
    const incomplete = myBuildings.find((b) => !b.completed);
    if (incomplete) {
      const assigned = workers.some((w) => w.order.type === 'build' && w.order.targetEntityId === incomplete.id);
      if (!assigned && workers.length > 0) {
        const w = workers.find((u) => u.order.type === 'idle' || u.order.type === 'gatherLumber') ?? workers[0];
        game.issueRepairOrBuild([w.id], incomplete.id);
      }
    }

    // Count gold miners
    let goldWorkers = workers.filter(
      (w) => w.order.type === 'gatherGold' || (w.order.type === 'returnResource' && w.carryType === 'gold')
    ).length;

    const nearestMine = game.findNearestGoldMine(mainHall.x, mainHall.y);

    // Rebalance gold vs lumber workers from the current banks (one worker per decision, no thrashing)
    const team = game.teams[this.team];
    let wantGold = GOLD_MINE_SATURATION;
    if (team.lumber > 500 && team.gold < 300) wantGold = GOLD_MINE_SATURATION + 2;
    else if (team.lumber < 80 && team.gold > 500) wantGold = GOLD_MINE_SATURATION - 2;
    if (goldWorkers > wantGold) {
      const w = workers.find((x) => x.order.type === 'gatherGold');
      const tree = game.findNearestTree(mainHall.x, mainHall.y);
      if (w && tree) {
        game.issueGatherLumber([w.id], tree.id);
        goldWorkers--;
      }
    } else if (goldWorkers < wantGold && nearestMine) {
      const w = workers.find((x) => x.order.type === 'gatherLumber');
      if (w) {
        game.issueGatherGold([w.id], nearestMine.id);
        goldWorkers++;
      }
    }

    for (const w of workers) {
      if (w.order.type === 'idle') {
        if (nearestMine && goldWorkers < GOLD_MINE_SATURATION) {
          game.issueGatherGold([w.id], nearestMine.id);
          goldWorkers++;
        } else {
          const tree = game.findNearestTree(mainHall.x, mainHall.y);
          if (tree) game.issueGatherLumber([w.id], tree.id);
        }
      }
    }
  }

  private manageBuildOrder(
    game: RTSGame,
    workers: UnitEntity[],
    mainHall: { x: number; y: number; tileX: number; tileY: number },
    myBuildings: { defId: string; completed: boolean }[],
    faction: (typeof FACTION_META)['human'],
    teamState: { gold: number; lumber: number; foodUsed: number; foodCap: number; tier: 1 | 2 | 3 }
  ): void {
    const has = (defId: string) => myBuildings.some((b) => b.defId === defId);
    const count = (defId: string) => myBuildings.filter((b) => b.defId === defId).length;
    if (workers.length === 0) return;
    // Supply comes first and may go up alongside other construction: with 3-food grunts a
    // 5-food margin is a single unit, so plan the next farm a little earlier
    const needFood =
      teamState.foodCap - teamState.foodUsed <= 7 && teamState.foodCap < Math.min(72, game.supplyLimit(this.team));
    const foodInProgress = myBuildings.some((b) => !b.completed && b.defId === faction.foodBuildingId);
    const anyBuildingInProgress = myBuildings.some((b) => !b.completed);
    if (anyBuildingInProgress && !(needFood && !foodInProgress)) return;

    let wantBuild: string | null = null;

    if (needFood && !foodInProgress) {
      wantBuild = faction.foodBuildingId;
    } else if (!has(faction.altarId)) {
      wantBuild = faction.altarId;
    } else if (!has(faction.barracksId)) {
      wantBuild = faction.barracksId;
    } else if (!has(faction.blacksmithId) && teamState.gold >= 160) {
      wantBuild = faction.blacksmithId;
    } else if (count(faction.towerId) < (this.difficulty === 'easy' ? 1 : 2) && game.elapsedTime > 75) {
      wantBuild = faction.towerId;
    } else if (teamState.tier >= 2 && !has(faction.casterBuildingId)) {
      wantBuild = faction.casterBuildingId;
    } else if (teamState.tier >= 3 && !has(faction.tier3BuildingId)) {
      wantBuild = faction.tier3BuildingId;
    } else if (this.difficulty === 'hard' && count(faction.barracksId) < 2 && game.elapsedTime > 150) {
      wantBuild = faction.barracksId;
    }

    if (!wantBuild) return;
    const def = BUILDINGS[wantBuild];
    if (!def) return;
    if (teamState.gold < def.costGold || teamState.lumber < def.costLumber) return;

    const spot = this.findBuildSpotNear(game, mainHall.tileX, mainHall.tileY, def.tileW, def.tileH);
    if (!spot) return;

    const builder = workers.find((w) => w.order.type === 'gatherLumber' || w.order.type === 'idle') ?? workers[0];
    game.issueBuild(builder.id, wantBuild, spot.tx, spot.ty);
  }

  private findBuildSpotNear(
    game: RTSGame,
    cx: number,
    cy: number,
    tileW: number,
    tileH: number
  ): { tx: number; ty: number } | null {
    // The search spiral turns half a circle for team 1 so both starts of a point-symmetric map
    // grow mirrored bases.
    const turn = this.team === 1 ? Math.PI : 0;
    const centerX = cx + 1.5 - tileW / 2;
    const centerY = cy + 1.5 - tileH / 2;
    for (let r = 4; r <= 12; r += 1) {
      for (let attempt = 0; attempt < 18; attempt++) {
        const ang = (attempt / 18) * Math.PI * 2 + r * 0.4 + turn;
        const tx = Math.round(centerX + Math.cos(ang) * r);
        const ty = Math.round(centerY + Math.sin(ang) * r);
        if (game.canPlaceBuilding(tx, ty, tileW, tileH)) {
          return { tx, ty };
        }
      }
    }
    return null;
  }

  private manageTechAndTraining(
    game: RTSGame,
    myBuildings: { id: string; defId: string; completed: boolean; queue: { defId: string }[] }[],
    myTownHalls: { id: string; defId: string; completed: boolean; queue: { defId: string }[] }[],
    heroes: UnitEntity[],
    faction: (typeof FACTION_META)['human'],
    teamState: {
      faction: 'human' | 'orc';
      gold: number;
      lumber: number;
      foodUsed: number;
      foodCap: number;
      tier: 1 | 2 | 3;
      deadHeroes: { unitId: string; defId: string }[];
    },
    armyCount: number
  ): void {
    // 1. Altar: revive dead hero or summon hero
    const altar = myBuildings.find((b) => b.defId === faction.altarId && b.completed);
    if (altar && altar.queue.length === 0) {
      if (teamState.deadHeroes.length > 0) {
        game.issueReviveHero(altar.id, teamState.deadHeroes[0].unitId);
      } else if (heroes.length < Math.min(2, teamState.tier)) {
        // The orc AI opens with the far seer: ranged, and its spirit wolves soak creep damage
        // while it levels, where a lone blademaster tends to dive in and die
        // (a story chapter may name its own leading foe instead)
        const order =
          (this.team === 1 && game.map.enemyHeroOrder) ||
          (teamState.faction === 'orc' ? ['farseer', 'blademaster'] : faction.heroIds);
        const owned = new Set(heroes.map((h) => h.defId));
        const heroId = order.find((id) => !owned.has(id));
        if (heroId) game.issueTrainUnit(altar.id, heroId);
      }
    }

    // 2. Town Hall upgrade
    const mainHall = myTownHalls[0];
    if (mainHall && mainHall.completed && mainHall.queue.length === 0) {
      const wantT2 = teamState.tier === 1 && game.elapsedTime > (this.difficulty === 'easy' ? 140 : 85) && armyCount >= 3;
      const wantT3 = teamState.tier === 2 && game.elapsedTime > (this.difficulty === 'easy' ? 280 : 185) && armyCount >= 6;
      if (wantT2 || wantT3) {
        game.issueUpgradeTownHall(mainHall.id);
      }
    }

    // A fallen hero is worth more than a couple of soldiers: bank gold for the revive before
    // spending on upgrades or troops (both factions' heroes carry their armies mid-game).
    if (altar && altar.queue.length === 0 && teamState.deadHeroes.length > 0) return;

    // 3. Blacksmith / War Mill upgrades
    const smith = myBuildings.find((b) => b.defId === faction.blacksmithId && b.completed);
    if (smith && smith.queue.length === 0 && armyCount >= 4) {
      const wKey = teamState.faction === 'human' ? 'h_weapons' : 'o_weapons';
      const aKey = teamState.faction === 'human' ? 'h_armor' : 'o_armor';
      if (!game.issueResearch(smith.id, wKey)) {
        game.issueResearch(smith.id, aKey);
      }
    }

    // 4. Train army units
    const maxArmyCap = this.difficulty === 'easy' ? 10 : this.difficulty === 'normal' ? 16 : 24;
    if (armyCount >= maxArmyCap) return;

    const barracksList = myBuildings.filter((b) => b.defId === faction.barracksId && b.completed);
    for (const bar of barracksList) {
      if (bar.queue.length >= 2) continue;
      if (teamState.faction === 'human') {
        const pool =
          teamState.tier >= 3
            ? ['knight', 'rifleman', 'footman']
            : myBuildings.some((b) => b.defId === 'blacksmith' && b.completed)
              ? ['rifleman', 'footman']
              : ['footman'];
        const pick = pool[Math.floor(Math.random() * pool.length)];
        game.issueTrainUnit(bar.id, pick);
      } else {
        const hasMill = myBuildings.some((b) => b.defId === 'war_mill' && b.completed);
        const pool =
          teamState.tier >= 2 && hasMill
            ? ['grunt', 'headhunter', 'demolisher']
            : hasMill
              ? ['grunt', 'headhunter']
              : ['grunt'];
        const pick = pool[Math.floor(Math.random() * pool.length)];
        game.issueTrainUnit(bar.id, pick);
      }
    }

    const casterB = myBuildings.find((b) => b.defId === faction.casterBuildingId && b.completed);
    if (casterB && casterB.queue.length < 1 && armyCount >= 4) {
      const def = BUILDINGS[casterB.defId];
      if (def?.trains?.length) {
        const pick = def.trains[Math.floor(Math.random() * def.trains.length)];
        game.issueTrainUnit(casterB.id, pick);
      }
    }

    const tier3B = myBuildings.find((b) => b.defId === faction.tier3BuildingId && b.completed);
    if (tier3B && tier3B.queue.length < 1 && teamState.tier >= 3) {
      const def = BUILDINGS[tier3B.defId];
      if (def?.trains?.length) {
        const pick = def.trains[Math.floor(Math.random() * def.trains.length)];
        game.issueTrainUnit(tier3B.id, pick);
      }
    }
  }

  private manageHeroSkillsAndSpells(game: RTSGame, heroes: UnitEntity[], myUnits: UnitEntity[], homeX?: number, homeY?: number): void {
    for (const h of heroes) {
      // Learn abilities automatically
      const def = UNITS[h.defId];
      if (def?.abilities && h.skillPoints > 0) {
        // Priority: Ultimate -> Q -> W -> E (the blademaster fights better with crits than with wind walk)
        const order = (
          h.defId === 'blademaster'
            ? [def.abilities[3], def.abilities[2], def.abilities[1], def.abilities[0]]
            : [def.abilities[3], def.abilities[0], def.abilities[1], def.abilities[2]]
        ).filter(Boolean);
        for (const abId of order) {
          if (canLearnAbility(h, abId)) {
            game.issueLearnAbility(h.id, abId);
            break;
          }
        }
      }

      // Cast abilities in battle
      if (!def?.abilities) continue;
      const nearbyEnemies = game.units.filter(
        (e) => e.alive && e.team !== this.team && e.team !== 3 && Math.hypot(e.x - h.x, e.y - h.y) < 300
      );
      if (nearbyEnemies.length === 0) continue;

      const targetEnemy = nearbyEnemies[0];

      for (const abId of def.abilities) {
        const lv = h.abilityLevels[abId] ?? 0;
        if (lv <= 0) continue;
        const ab = ABILITIES[abId];
        if (!ab || ab.targetType === 'passive') continue;
        if ((h.abilityCooldowns[abId] ?? 0) > 0) continue;
        if (h.mana < ab.manaCost[lv - 1]) continue;

        if (abId === 'holy_light') {
          const wounded = myUnits.find(
            (a) => a.alive && a.hp < a.maxHp * 0.65 && Math.hypot(a.x - h.x, a.y - h.y) <= ab.range
          );
          if (wounded) {
            game.issueCastAbility(h.id, abId, wounded.x, wounded.y, wounded.id);
            break;
          }
        } else if (abId === 'divine_shield') {
          if (h.hp < h.maxHp * 0.45) {
            game.issueCastAbility(h.id, abId);
            break;
          }
        } else if (abId === 'resurrection') {
          if (nearbyEnemies.length >= 3) {
            game.issueCastAbility(h.id, abId);
            break;
          }
        } else if (abId === 'blizzard' || abId === 'earthquake') {
          if (nearbyEnemies.length >= 2) {
            game.issueCastAbility(h.id, abId, targetEnemy.x, targetEnemy.y);
            break;
          }
        } else if (abId === 'wind_walk') {
          // Vanish to escape when badly hurt, or to land a backstab once already in melee; never to
          // sprint ahead of the army alone
          const closest = Math.min(...nearbyEnemies.map((e) => Math.hypot(e.x - h.x, e.y - h.y)));
          if (h.hp < h.maxHp * 0.4) {
            game.issueCastAbility(h.id, abId);
            if (homeX !== undefined && homeY !== undefined) game.issueMove([h.id], homeX, homeY);
            break;
          }
          if (closest < 90 && h.hp > h.maxHp * 0.6) {
            game.issueCastAbility(h.id, abId);
            break;
          }
        } else if (abId === 'mirror_image') {
          if (nearbyEnemies.length >= 2) {
            game.issueCastAbility(h.id, abId);
            break;
          }
        } else if (abId === 'summon_elemental' || abId === 'feral_spirit') {
          game.issueCastAbility(h.id, abId);
          break;
        } else if (abId === 'bladestorm') {
          if (nearbyEnemies.length >= 2) {
            game.issueCastAbility(h.id, abId);
            break;
          }
        } else if (abId === 'chain_lightning') {
          game.issueCastAbility(h.id, abId, targetEnemy.x, targetEnemy.y, targetEnemy.id);
          break;
        }
      }
    }
  }

  private manageArmyTactics(
    game: RTSGame,
    army: UnitEntity[],
    heroes: UnitEntity[],
    mainHall: { x: number; y: number }
  ): void {
    if (army.length === 0) return;

    const foeTeam: TeamId = this.team === 0 ? 1 : 0;

    // 1. Check if base is under attack!
    const baseThreat = game.units.find(
      (u) =>
        u.alive &&
        u.team === foeTeam &&
        !u.buffs.some((b) => b.invisible) &&
        Math.hypot(u.x - mainHall.x, u.y - mainHall.y) < 420
    );
    if (baseThreat) {
      game.issueAttackMove(
        army.map((u) => u.id),
        baseThreat.x,
        baseThreat.y
      );
      return;
    }

    // 2. Retreat badly hurt heroes to base
    for (const h of heroes) {
      if (h.hp < h.maxHp * 0.3 && Math.hypot(h.x - mainHall.x, h.y - mainHall.y) > 260) {
        game.issueMove([h.id], mainHall.x, mainHall.y);
      }
    }

    // 3. Decide between Creeping (early Hero leveling) and Attack Wave!
    // Easy gives a new player ~7 minutes of peace and small waves; Hard pressures from ~2.5 minutes
    const pacing = AI_PACING[this.difficulty];
    const cappedWaveSize = Math.min(pacing.waveCap, pacing.firstWave + this.attackWaveCount * 2);

    const readyArmy = army.filter((u) => u.hp > u.maxHp * 0.35);
    // Units not already marching on the enemy base are available for a new wave
    const available = readyArmy.filter((u) => u.order.type !== 'attackMove' || !this.waveUnitIds.has(u.id));

    // Launch attack wave against the enemy base (wave count only grows when a new wave actually leaves)
    const firstAttack = Math.max(pacing.firstAttackSec, game.map.rules?.aiFirstAttackSec ?? 0);
    if (available.length >= cappedWaveSize && game.elapsedTime > firstAttack) {
      const enemyTarget =
        game.buildings.find((b) => b.alive && b.team === foeTeam && BUILDINGS[b.defId]?.isTownHall) ??
        game.buildings.find((b) => b.alive && b.team === foeTeam && !BUILDINGS[b.defId]?.isWall);
      if (enemyTarget) {
        this.attackWaveCount++;
        for (const u of available) this.waveUnitIds.add(u.id);
        game.issueAttackMove(
          available.map((u) => u.id),
          enemyTarget.x,
          enemyTarget.y
        );
        return;
      }
    }

    // Otherwise if we have a hero + 2 units and some are idle, go creep a nearby neutral camp!
    const idleArmy = readyArmy.filter((u) => u.order.type === 'idle');
    for (const u of idleArmy) this.waveUnitIds.delete(u.id);
    if (heroes.length > 0 && readyArmy.length >= 3 && idleArmy.length >= 2) {
      let targetCamp = game.map.creepCamps.find((c) => c.id === this.creepTargetId);
      const hasAliveCreeps = (campId: string) =>
        game.units.some((u) => u.alive && u.team === 2 && u.campId === campId);

      if (!targetCamp || !hasAliveCreeps(targetCamp.id)) {
        // Pick closest living easy/medium camp
        const candidates = game.map.creepCamps
          .filter((c) => c.tier !== 'hard' || readyArmy.length >= 6)
          .filter((c) => hasAliveCreeps(c.id))
          .sort(
            (a, b) =>
              Math.hypot((a.tileX + 0.5) * TILE_SIZE - mainHall.x, (a.tileY + 0.5) * TILE_SIZE - mainHall.y) -
              Math.hypot((b.tileX + 0.5) * TILE_SIZE - mainHall.x, (b.tileY + 0.5) * TILE_SIZE - mainHall.y)
          );
        targetCamp = candidates[0];
        this.creepTargetId = targetCamp?.id ?? null;
      }

      if (targetCamp) {
        game.issueAttackMove(
          readyArmy.map((u) => u.id),
          targetCamp.tileX * TILE_SIZE + 16,
          targetCamp.tileY * TILE_SIZE + 16
        );
      }
    }
  }
}
