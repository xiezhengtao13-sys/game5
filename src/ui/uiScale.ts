/**
 * Battle HUD size. The HUD is laid out in fixed pixels for a ~1366×768 screen; on larger
 * screens it is drawn larger with CSS `zoom`, so text and buttons keep their physical size.
 */
export type UiScalePref = 'auto' | number;

/** Base HUD heights (CSS px at 100%) that the camera and input code keep clear of. */
export const HUD_CONSOLE_H = 212;
export const HUD_TOPBAR_H = 40;

export const UI_SCALE_STEPS = [1, 1.15, 1.3, 1.5] as const;

/** Auto grows with the window: 768p → 100%, 1080p → 115%, 1440p → 150%. */
export function resolveUiScale(pref: UiScalePref | undefined, w: number, h: number): number {
  if (typeof pref === 'number' && Number.isFinite(pref)) return Math.max(0.8, Math.min(2, pref));
  const fit = Math.min(h / 940, w / 1600);
  return Math.round(Math.max(1, Math.min(1.5, fit)) * 20) / 20;
}

let current = 1;

export function currentUiScale(): number {
  return current;
}

/** Resolve the preference for the current window and publish it as the `--ui-zoom` CSS variable. */
export function applyUiScale(pref: UiScalePref | undefined): number {
  const w = typeof window !== 'undefined' ? window.innerWidth : 1366;
  const h = typeof window !== 'undefined' ? window.innerHeight : 768;
  current = resolveUiScale(pref, w, h);
  if (typeof document !== 'undefined') document.documentElement.style.setProperty('--ui-zoom', String(current));
  return current;
}
