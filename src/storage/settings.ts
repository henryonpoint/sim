import type { QualityName } from '../engine/quality';
import { type Look, sound } from '../live/looks';

export interface Settings {
  quality: QualityName | 'auto';
  eyeHeight: number;
  fov: number;
  brightness: number;
  sensitivity: number;
  headBob: boolean;
  /** Seen from behind rather than through the eyes. */
  third: boolean;
  autoDoors: boolean;
  sound: boolean;
  metric: boolean;
  theme: 'light' | 'dark' | 'auto';
  textScale: number;
  /** Clothes last tried on in a shop. Left out: what the player came in. */
  /** Who the player is, and what they wear. */
  me?: Look;
}

export const DEFAULTS: Settings = {
  quality: 'auto', eyeHeight: 1.68, fov: 62, brightness: 0, sensitivity: 1, headBob: true, third: true, autoDoors: true, sound: true, metric: false, theme: 'auto', textScale: 1,
};

const KEY = 'simulation.settings.v1';

export function loadSettings(): Settings {
  try {
    const s = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
    // Older games kept a name here, and a hand can have been at it.
    if (s.me) s.me = sound(s.me);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches && !localStorage.getItem(KEY)) s.headBob = false;
    return s;
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private browsing: settings last for this visit */ }
}
