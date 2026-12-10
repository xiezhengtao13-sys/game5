/** Player preferences (separate from the citadel save so a save reset keeps them). */
export interface GameSettings {
  sfxVolume: number;
  musicVolume: number;
  edgeScroll: boolean;
  /** Camera pan speed multiplier (keyboard + edge scroll). */
  scrollSpeed: number;
  /** Show advisor tips during matches. */
  showTips: boolean;
  /** Advisor tips already shown (ids), so each one appears only once. */
  seenTips: string[];
  /** Graphics tier; 'auto' starts high and steps down if the frame rate stays low. */
  graphics: 'auto' | 'high' | 'low';
  /** Heroes cast their basic spells on their own in a fight (ultimates stay manual). */
  heroAutoCast: boolean;
  /** Battle HUD size: 'auto' follows the window height, or a fixed zoom (1 = 100%). */
  uiScale: 'auto' | number;
  /** Campaign 轻松/标准 choice; unset (= 轻松) until the player picks. */
  campaignRelaxed?: boolean;
}

const KEY = 'crownfall.settings.v1';

export const DEFAULT_SETTINGS: GameSettings = {
  sfxVolume: 0.8,
  musicVolume: 0.45,
  edgeScroll: true,
  scrollSpeed: 1,
  showTips: true,
  seenTips: [],
  graphics: 'auto',
  heroAutoCast: true,
  uiScale: 'auto',
};

export function loadSettings(): GameSettings {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (!raw) return { ...DEFAULT_SETTINGS, seenTips: [] };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      seenTips: Array.isArray(parsed.seenTips) ? parsed.seenTips.slice(0, 200) : [],
    };
  } catch {
    return { ...DEFAULT_SETTINGS, seenTips: [] };
  }
}

export function saveSettings(s: GameSettings): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: settings stay for this session only */
  }
}
