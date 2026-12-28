import type { Look } from './looks';

/** How people differ in the way they walk and stand. */
export interface Manner { bounce: number; sway: number; arms: number; step: number; habit: 'look' | 'hip' | 'rock' | 'phone' }
export const MANNERS: Manner[] = [
  { bounce: 0.7, sway: 1, arms: 1, step: 1, habit: 'look' },
  { bounce: 1.25, sway: 0.8, arms: 1.35, step: 1.04, habit: 'rock' },
  { bounce: 0.6, sway: 1.6, arms: 0.8, step: 1, habit: 'hip' },
  { bounce: 0.9, sway: 1.15, arms: 0.6, step: 0.95, habit: 'phone' },
];
/** Everybody keeps their own way, wherever they are. */
export const mannerOf = (look: Look): number => { let h = 7; for (const x of `${look.kind}${look.face}${look.back}${look.colors.hair ?? ''}`) h = (h * 31 + x.charCodeAt(0)) >>> 0; return h % MANNERS.length; };

/** How far a leg swings at a walk, and how much of a stride passes for every meter: feet never slide. */
export const stepAt = (speed: number): number => Math.min(0.52, Math.max(0, 0.27 + speed * 0.085));
/** Thigh and shin of the figures, in meters. */
export const LEG = { her: 0.803, his: 0.866 };
export const stride = (look: Look, speed: number): number => Math.PI / (4 * Math.sin(stepAt(speed) * MANNERS[mannerOf(look)]!.step) * LEG[look.kind]);
