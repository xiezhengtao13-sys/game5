import {
  CITADEL_BUILDING_LIST,
  createInitialCitadelState,
  rollForgeGear,
} from '../data/citadel';
import { getMapById } from '../data/maps';
import type { CitadelSaveState, Difficulty, MatchResult } from '../types';

const SAVE_KEY = 'crownfall_rts_game5_save_v1';

export function loadCitadelSave(): CitadelSaveState {
  const base = createInitialCitadelState();
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<CitadelSaveState>;
    const merged: CitadelSaveState = {
      ...base,
      ...parsed,
      buildings: { ...base.buildings, ...(parsed.buildings ?? {}) },
      talents: { ...(parsed.talents ?? {}) },
      heroes: { ...base.heroes, ...(parsed.heroes ?? {}) },
      gearBag: Array.isArray(parsed.gearBag) ? parsed.gearBag : base.gearBag,
      completedExpeditions: { ...(parsed.completedExpeditions ?? {}) },
    };
    for (const id of CITADEL_BUILDING_LIST) {
      if (!merged.buildings[id]) {
        merged.buildings[id] = { built: false, level: 0 };
      }
    }
    return merged;
  } catch {
    return base;
  }
}

export function saveCitadelState(state: CitadelSaveState): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export function resetCitadelSave(): CitadelSaveState {
  const fresh = createInitialCitadelState();
  saveCitadelState(fresh);
  return fresh;
}

/** Reward multiplier by enemy AI level (expedition wins and skirmish honours). */
export const DIFFICULTY_REWARD_MULT: Record<Difficulty, number> = { easy: 1.0, normal: 1.35, hard: 1.8 };

export function applyMatchResultToCitadel(
  state: CitadelSaveState,
  result: MatchResult
): MatchResult {
  state.totalMatches += 1;
  const map = getMapById(result.mapId);
  const mult = DIFFICULTY_REWARD_MULT[result.difficulty];

  if (result.mode === 'skirmish') {
    if (result.victory) {
      state.skirmishWins += 1;
    }
    // Skirmish still grants modest honor rewards to the Citadel!
    const crownGold = Math.round((result.victory ? 200 : 70) * mult);
    const stone = Math.round((result.victory ? 110 : 40) * mult);
    const starEssence = Math.round((result.victory ? 35 : 12) * mult);
    const heroXp = Math.round((result.victory ? 160 : 60) * mult);

    state.crownGold += crownGold;
    state.stone += stone;
    state.starEssence += starEssence;
    grantFactionHeroMetaXp(state, result.playerFaction, heroXp, result.stats.enemiesKilled + result.stats.creepsKilled, result.protagonistClass);

    result.rewards = {
      crownGold,
      stone,
      starEssence,
      heroXp,
      stars: result.victory ? (result.durationSec < 480 ? 3 : 2) : 0,
    };
    saveCitadelState(state);
    return result;
  }

  // Expedition Mode rewards!
  const baseRew = map.rewards ?? {
    crownGold: 320,
    stone: 180,
    starEssence: 45,
    heroXp: 240,
    guaranteedRarity: 'uncommon' as const,
  };

  const outcomeMult = result.victory ? mult : 0.35;
  const crownGold = Math.round(baseRew.crownGold * outcomeMult);
  const stone = Math.round(baseRew.stone * outcomeMult);
  const starEssence = Math.round(baseRew.starEssence * outcomeMult);
  const heroXp = Math.round(baseRew.heroXp * outcomeMult);

  state.crownGold += crownGold;
  state.stone += stone;
  state.starEssence += starEssence;
  grantFactionHeroMetaXp(state, result.playerFaction, heroXp, result.stats.enemiesKilled + result.stats.creepsKilled);

  let lootGear = undefined;
  let stars = 0;

  if (result.victory) {
    stars = result.durationSec < 420 && result.stats.unitsLost < 14 ? 3 : result.durationSec < 720 ? 2 : 1;
    lootGear = rollForgeGear(baseRew.guaranteedRarity);
    state.gearBag.unshift(lootGear);

    const prev = state.completedExpeditions[result.mapId];
    if (!prev || stars > prev.stars || result.durationSec < prev.bestTimeSec) {
      state.completedExpeditions[result.mapId] = {
        bestDifficulty: result.difficulty,
        bestTimeSec: prev ? Math.min(prev.bestTimeSec, Math.round(result.durationSec)) : Math.round(result.durationSec),
        stars: prev ? Math.max(prev.stars, stars) : stars,
      };
    }
  }

  result.rewards = {
    crownGold,
    stone,
    starEssence,
    heroXp,
    lootGear,
    stars,
  };

  saveCitadelState(state);
  return result;
}

function grantFactionHeroMetaXp(
  state: CitadelSaveState,
  faction: 'human' | 'orc',
  xp: number,
  kills: number,
  protagonistClass?: string
): void {
  for (const hero of Object.values(state.heroes)) {
    if (hero.faction !== faction && hero.heroId !== protagonistClass) continue;
    hero.battlesPlayed += 1;
    hero.totalKills += Math.round(kills / 2);
    hero.xp += hero.heroId === protagonistClass ? Math.round(xp * 1.25) : xp;
    while (hero.level < 20 && hero.xp >= hero.xpToNext) {
      hero.xp -= hero.xpToNext;
      hero.level += 1;
      hero.xpToNext = Math.round(200 + hero.level * 120);
    }
  }
}
