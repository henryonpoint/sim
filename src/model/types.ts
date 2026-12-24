/**
 * The documents. Plain JSON, no three.js: meshes are only ever a picture of these.
 * Lengths are meters, angles radians. X is east, Y is up, Z is south.
 */
export type Id = string;
export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

export const LOT_VERSION = 1;

/** A material plus how it is laid. Any slot takes any finish that makes sense for it. */
export interface Finish {
  material: string;
  color?: string;
  /** Multiplies the true real-world size of the pattern. */
  scale?: number;
  rotation?: number;
  offset?: Vec2;
  roughness?: number;
}

/** `columns` to `open` make the space beside them a porch, terrace or balcony. See `outdoors.ts`. */
export type WallType = 'exterior' | 'interior' | 'columns' | 'arches' | 'railing' | 'half' | 'open' | 'glass' | 'retaining';

export interface Opening {
  id: Id;
  kind: 'door' | 'window' | 'arch';
  style: string;
  /** Distance from the wall's start node to the near edge of the opening. */
  offset: number;
  width: number;
  height: number;
  sill: number;
  /** Left out: a flat head. Round heads take their curve out of the height. */
  top?: 'round';
  /** Louvered shutters on the outside. */
  shutters?: boolean;
  /** Glass divisions per sash, columns then rows. */
  grid?: [number, number];
  hinge?: 'start' | 'end';
  /** Which side of the wall the door swings toward. */
  swing?: 'left' | 'right';
  finishes: Record<string, Finish>;
  state?: Record<string, number>;
}

export interface Wall {
  a: Id;
  b: Id;
  thickness: number;
  height?: number;
  type: WallType;
  /** How columns, arches or a railing are made. */
  style?: string;
  /** Finish of each side, looking from node a to node b. */
  left: Finish;
  right: Finish;
  openings: Opening[];
}

export interface RoomFinish {
  /** Any point inside the room; survives wall edits better than a list of walls. */
  anchor: Vec2;
  name: string;
  floor: Finish;
  ceiling: Finish;
  baseboard?: Finish;
  crown?: Finish;
  /** Outdoor rooms only: open to the sky, or roofed over. Left out, columns and arches carry a roof. */
  sky?: boolean;
}

export interface PlacedObject {
  item: string;
  position: Vec3;
  rotation: number;
  /** Sizes for parametric items, meters. */
  params?: Record<string, number>;
  finishes?: Record<string, Finish>;
  state?: Record<string, number>;
  /** What a sign says. */
  text?: string;
}

/** A straight flight up to the next level. Climbs toward its own north (-Z). */
export interface Stair {
  /** Middle of its footprint on the plan. */
  position: Vec2;
  rotation: number;
  width: number;
  run: number;
  finishes: Record<string, Finish>;
}

/** A shaft through every floor, and the car that rides in it. Its doors face its own south (+Z). */
export interface Elevator {
  /** Middle of its footprint on the plan. */
  position: Vec2;
  rotation: number;
  /** Outside of the shaft. */
  width: number;
  depth: number;
  finishes: Record<string, Finish>;
}

export interface Level {
  id: Id;
  elevation: number;
  wallHeight: number;
  slabThickness: number;
  nodes: Record<Id, Vec2>;
  walls: Record<Id, Wall>;
  rooms: RoomFinish[];
  objects: Record<Id, PlacedObject>;
  stairs?: Record<Id, Stair>;
}

export interface Roof {
  id: Id;
  /** `flat` stands behind a low wall, `slab` is a thin plate reaching past the walls, `shed` leans on the floor above. */
  type: 'gable' | 'hip' | 'shed' | 'flat' | 'slab';
  /** Over the parts of lower floors that nothing stands on. Left out: the roof on top. */
  low?: boolean;
  /** Rise over run. */
  pitch: number;
  overhang: number;
  /** Axis the ridge runs along. */
  ridge: 'x' | 'z' | 'auto';
  finish: Finish;
  trim: Finish;
  soffit: Finish;
}

export interface Building {
  id: Id;
  name: string;
  style: string;
  origin: Vec3;
  rotation: number;
  levels: Level[];
  roofs: Roof[];
  foundation: Finish;
  /** Left out: every outside door on the ground floor gets its own steps. */
  steps?: StepsDoc[];
  elevators?: Record<Id, Elevator>;
}

export interface Plant {
  /** Planted by the game along a new house, and kept in step with it. */
  auto?: boolean;
  species: string;
  position: Vec2;
  scale: number;
  rotation: number;
  variant?: number;
}

/** Steps up to a door: a landing and as many treads as the height needs. */
export interface StepsDoc {
  id: Id;
  /** Middle of the wall edge the landing touches, on the building's own plan. */
  position: Vec2;
  rotation: number;
  width: number;
  landing: number;
  height: number;
  finish: Finish;
}

export interface FenceDoc {
  id: Id;
  points: Vec2[];
  height: number;
  finish: Finish;
}

export interface PathDoc {
  id: Id;
  /** Laid by the game for a new house, and kept in step with it. */
  auto?: boolean;
  points: Vec2[];
  width: number;
  finish: Finish;
}

export interface LotDoc {
  version: number;
  id: Id;
  name: string;
  /** Unused until ownership exists. */
  owner: Id | null;
  size: Vec2;
  plants: Plant[];
  paths: PathDoc[];
  fences?: FenceDoc[];
  buildings: Building[];
}
