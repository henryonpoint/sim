import type { Vec2 } from './types';

/**
 * The plan of the whole city. Every street runs east to west and has five lots on
 * either side, back to back with those of the next street; two avenues close the loop.
 * X is east and Z south. All roads share the cross-section in `STREET`.
 */
export type Zone = 'homes' | 'rows' | 'shops' | 'downtown';
export interface CityStreet { id: string; name: string; z: number; zone: Zone }

export const PLOT: Vec2 = [40, 44];
/** Half the roadway, then the outer edges of the grass strip and the sidewalk, and where the lots begin. */
export const STREET = { road: 4, verge: 5.4, walk: 7.35, plot: 7.6 };
const PITCH = 42;
export const ALONG = [-2, -1, 0, 1, 2].map((k) => k * PITCH);

/** Two rows of lots stand back to back between two streets. */
export const BLOCK = 2 * (STREET.plot + PLOT[1]);
export const STREETS: CityStreet[] = [
  { id: 'maple', name: 'Maple Street', z: 0, zone: 'homes' },
  { id: 'elm', name: 'Elm Street', z: BLOCK, zone: 'rows' },
  { id: 'main', name: 'Main Street', z: 2 * BLOCK, zone: 'shops' },
  { id: 'broadway', name: 'Grand Street', z: 3 * BLOCK, zone: 'downtown' },
];
export const AVENUES = [
  { id: 'west', name: 'West Avenue', x: -113 },
  { id: 'east', name: 'East Avenue', x: 113 },
];

/** Every lot of the city. Those of Maple Street keep the ids they always had. */
export interface Site { id: string; at: Vec2; turn: 0 | 1; street: string; zone: Zone }
export const SITES: Site[] = STREETS.flatMap((s) => ([0, 1] as const).flatMap((turn) => ALONG.map((x, i): Site => ({
  id: `${s.id === 'maple' ? '' : `${s.id}-`}${turn ? 's' : 'n'}${i + 1}`,
  at: [x, s.z + (turn ? 1 : -1) * (STREET.plot + PLOT[1] / 2)], turn, street: s.id, zone: s.zone,
}))));

/** The part of the world people can stand in: west, north, east, south. */
export const EDGE = { x: 132, north: -100, south: 372 };

/** Middle of the sidewalk and of a traffic lane, measured from the middle of a road. */
export const SIDEWALK = (STREET.verge + STREET.walk) / 2;
export const LANE = STREET.road / 2;
