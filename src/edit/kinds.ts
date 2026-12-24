import openings from '../content/openings.json';
import type { OpeningKind } from './state';

/** Doors and windows to choose from. */
export const DOORS = openings.doors as OpeningKind[];
export const WINDOWS = openings.windows as OpeningKind[];
