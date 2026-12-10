import { getMapById } from '../data/maps';
import { RTSGame, type SfxCallback } from '../engine/game';
import type { Difficulty, FactionId, GameMode, MatchMetaBonuses, ProtagonistClassId, TileType } from '../types';

/**
 * One "continue later" slot for an unfinished battle. The match is snapshotted to localStorage
 * when the page is hidden or closed, or from the pause menu, and restored into a fresh RTSGame
 * built from the same map and settings. The story prologue is never saved (it is short and
 * scripted).
 */

const KEY = 'crownfall.match.v1';
const VERSION = 1;

export interface SavedMatchConfig {
  mapId: string;
  mode: GameMode;
  playerFaction: FactionId;
  enemyFaction: FactionId;
  protagonistClass: ProtagonistClassId;
  difficulty: Difficulty;
}

export interface MatchSnapshot {
  v: number;
  savedAt: number;
  cfg: SavedMatchConfig;
  /** Expedition bonuses as they were at launch (the citadel may have changed since). */
  metaBonuses?: MatchMetaBonuses;
  /** Own fields of the RTSGame (entities, teams, timers) */
  state: Record<string, unknown>;
  /** Path grid: tile types as palette indices, blocked flags as 0/1 */
  terrainPalette: TileType[];
  terrain: string;
  blocked: string;
  /** Fog of war per tile */
  fog: string;
  /** Own fields of the enemy AI */
  ai: Record<string, unknown>;
  remnantIds: string[];
  camera?: { x: number; y: number };
}

/** Engine fields that are rebuilt by the constructor, transient effects, or UI-only selection. */
const SKIP = new Set([
  'map',
  'mode',
  'difficulty',
  'protagonistClass',
  'metaBonuses',
  'grid',
  'fog',
  'ai',
  'onSfx',
  'rng',
  'vfx',
  'impacts',
  'alerts',
  'selectedUnitIds',
  'selectedBuildingId',
  'activeSubgroupDefId',
  'paused',
  'gameSpeed',
  'nextHeroCastCheck',
  'enemyRemnants',
  'lastAlertPos',
]);

function replacer(_key: string, value: unknown): unknown {
  if (value instanceof Set) return { __set: [...value] };
  if (value instanceof Map) return { __map: [...value] };
  return value;
}

function reviver(_key: string, value: unknown): unknown {
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if (Array.isArray(o.__set)) return new Set(o.__set);
    if (Array.isArray(o.__map)) return new Map(o.__map as [unknown, unknown][]);
  }
  return value;
}

export function canSaveMatch(game: RTSGame): boolean {
  return !game.map.isStoryTutorial && !game.matchEnded && game.elapsedTime > 5;
}

export function snapshotMatch(game: RTSGame, camera?: { x: number; y: number }): MatchSnapshot {
  const state: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(game)) {
    if (SKIP.has(k) || typeof v === 'function') continue;
    state[k] = v;
  }
  const palette: TileType[] = [];
  const terrain = game.grid.terrain
    .map((t) => {
      let i = palette.indexOf(t);
      if (i < 0) i = palette.push(t) - 1;
      return String.fromCharCode(65 + i);
    })
    .join('');
  const ai: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(game.ai)) if (typeof v !== 'function') ai[k] = v;
  return {
    v: VERSION,
    savedAt: Date.now(),
    cfg: {
      mapId: game.map.id,
      mode: game.mode,
      playerFaction: game.teams[0].faction,
      enemyFaction: game.teams[1].faction,
      protagonistClass: game.protagonistClass,
      difficulty: game.difficulty,
    },
    metaBonuses: game.mode === 'expedition' ? game.metaBonuses : undefined,
    state,
    terrainPalette: palette,
    terrain,
    blocked: Array.from(game.grid.blocked).join(''),
    fog: Array.from(game.fog.grid).join(''),
    ai,
    remnantIds: game.enemyRemnants.map((b) => b.id),
    camera,
  };
}

/** Rebuild a running game from a snapshot (via JSON, so the snapshot itself is never shared). */
export function restoreMatch(snap: MatchSnapshot, onSfx?: SfxCallback): RTSGame {
  const s = JSON.parse(JSON.stringify(snap, replacer), reviver) as MatchSnapshot;
  const map = getMapById(s.cfg.mapId);
  const game = new RTSGame({
    map,
    mode: s.cfg.mode,
    playerFaction: s.cfg.playerFaction,
    enemyFaction: s.cfg.enemyFaction,
    protagonistClass: s.cfg.protagonistClass,
    difficulty: s.cfg.difficulty,
    metaBonuses: s.metaBonuses,
    onSfx,
  });
  Object.assign(game, s.state);
  for (let i = 0; i < game.grid.terrain.length; i++) {
    game.grid.terrain[i] = s.terrainPalette[s.terrain.charCodeAt(i) - 65] ?? game.grid.terrain[i];
    game.grid.blocked[i] = s.blocked.charCodeAt(i) - 48;
  }
  for (let i = 0; i < game.fog.grid.length; i++) game.fog.grid[i] = s.fog.charCodeAt(i) - 48;
  Object.assign(game.ai, s.ai);
  const ids = new Set(s.remnantIds);
  game.enemyRemnants = game.buildings.filter((b) => ids.has(b.id));
  game.selectedUnitIds = new Set();
  game.selectedBuildingId = null;
  game.storyBannerText = null;
  game.paused = false;
  return game;
}

export function serializeSnapshot(snap: MatchSnapshot): string {
  return JSON.stringify(snap, replacer);
}

export function parseSnapshot(raw: string): MatchSnapshot | null {
  try {
    const snap = JSON.parse(raw, reviver) as MatchSnapshot;
    if (!snap || snap.v !== VERSION || !snap.cfg || !snap.state) return null;
    return snap;
  } catch {
    return null;
  }
}

export function saveMatch(game: RTSGame, camera?: { x: number; y: number }): boolean {
  if (!canSaveMatch(game)) return false;
  try {
    localStorage.setItem(KEY, serializeSnapshot(snapshotMatch(game, camera)));
    return true;
  } catch {
    return false;
  }
}

export function loadSavedMatch(): MatchSnapshot | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    return raw ? parseSnapshot(raw) : null;
  } catch {
    return null;
  }
}

export function clearSavedMatch(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}
