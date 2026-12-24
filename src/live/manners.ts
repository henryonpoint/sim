/** Everybody there is, in the order of their faces in `faces.webp`. Kept apart from the drawing, so the town can be simulated without it. */
export const CAST = ['max', 'june', 'theo', 'amara', 'leo', 'mei', 'omar', 'sofia', 'finn', 'zadie', 'kai', 'ruby', 'sam', 'nia', 'hugo', 'ivy', 'dev', 'lila', 'cole', 'wren', 'teo', 'bea', 'noa', 'pip'];

/** How people differ in the way they walk and stand. */
export interface Manner { bounce: number; sway: number; arms: number; step: number; habit: 'look' | 'hip' | 'rock' | 'phone' }
export const MANNERS: Manner[] = [
  { bounce: 0.7, sway: 1, arms: 1, step: 1, habit: 'look' },
  { bounce: 1.25, sway: 0.8, arms: 1.35, step: 1.04, habit: 'rock' },
  { bounce: 0.6, sway: 1.6, arms: 0.8, step: 1, habit: 'hip' },
  { bounce: 0.9, sway: 1.15, arms: 0.6, step: 0.95, habit: 'phone' },
];
/** Everybody keeps their own way, wherever they are. */
export const mannerOf = (who: string): number => Math.max(0, CAST.indexOf(who)) % MANNERS.length;

/** How far a leg swings at a walk, and how much of a stride passes for every meter: feet never slide. */
export const stepAt = (speed: number): number => Math.min(0.52, Math.max(0, 0.27 + speed * 0.085));
/** Thigh and shin of the figure, in meters. */
export const LEG = 0.625;
export const stride = (who: string, speed: number): number => Math.PI / (4 * Math.sin(stepAt(speed) * MANNERS[mannerOf(who)]!.step) * LEG);
