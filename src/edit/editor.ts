import type { Group } from 'three/webgpu';
import { DOORS, WINDOWS } from './kinds';
import { blocked, carry, follow, nameAfter, inShaft, restOn, riders, stairsHit } from './furnish';
import { elevatorRefused, tidyElevators } from './elevators';
import { runFor, tidyStairs } from './stairs';
import { dressFront } from './front';
import { Furnishings } from '../catalog/furnishings';
import { ITEMS } from '../catalog/items';
import type { Engine } from '../engine/engine';
import { covered, isOpen, spaces, type Spaces } from '../model/outdoors';
import { contains, detectRooms, footprints, type DetectedRoom, roomHas } from '../model/rooms';
import { NEW, SIZES } from '../model/elevators';
import type { Building, Elevator, Finish, Level, LotDoc, Opening, PlacedObject, Stair, Vec2, WallType, Wall } from '../model/types';
import { add, dist, dot, leftOf, sub, unit } from '../model/walls';
import { History } from './history';
import { addLevel, addOpening, addRoom, addWall, editLevel, findOpening, fitOpening, moveNode, moveWall, project, removeWall, restack, setStyle, setWall, roomFinish, BATH_FLOOR, BATH_PAINT, PAINT, uid, wallLength, joinAcross, nestle, repeatFloor, wallUnder } from './plan';
import { restyle, restyleHome, styleOf } from './style';
import { chunkOf, dock, furnish, lift, misfit, PRESETS, setDown, takeAway, type Chunk, type Preset } from './whole';
import { useEdit, type OpeningKind, type Pick, type Tool } from './state';
import { gridStep, length, readLength } from './units';
import { PlanCamera } from './view';

/** Taller than this and the plan's list of floors and the sun's shadows stop working well. */
export const MOST_FLOORS = 40;
/** Pixels within which the pointer catches a corner or a wall. */
const CATCH = 11;

export interface Snap { point: Vec2; guides: [Vec2, Vec2][]; on: 'corner' | 'wall' | 'line' | 'free' }

type Drag =
  | { kind: 'pan'; x: number; y: number }
  | { kind: 'orbit'; x: number; y: number }
  | { kind: 'node'; id: string; to: Vec2 }
  | { kind: 'wall'; id: string; from: Vec2; by: number }
  | { kind: 'opening'; id: string; grab: number; at: number | null }
  | { kind: 'object'; id: string; grab: Vec2; at: { position: PlacedObject['position']; rotation: number } | null }
  | { kind: 'stair'; id: string; grab: Vec2; at: Stair }
  | { kind: 'elevator'; id: string; grab: Vec2; at: Elevator; why: string | null }
  | { kind: 'room'; from: Vec2 }
  | { kind: 'whole'; from: number; grab: Vec2; hand: Hand }
  | { kind: 'wait'; pick: Pick | null; x: number; y: number };


/** A whole room being carried: a ready-made one, a copy, or one of the house's own on the move. */
export interface Hand {
  name: string;
  chunk: Chunk;
  /** Quarter turns. */
  q: number;
  at: Vec2 | null;
  why: string | null;
  /** The room under the pointer that this furniture would go into instead. */
  into: number | null;
  preset: Preset | null;
  /** The floor without the room that is moving. */
  rest: Level | null;
  /** Whether it would fit the room under the pointer, worked out once for each. */
  tried?: { key: string; fits: boolean };
  things: { group: Group | null; o: PlacedObject }[];
}
/** How near a wall a carried room jumps onto it, meters. */
const DOCK = 0.7;

/** Clear floor at each end of a flight. */
const LANDING = 0.75;

/** Everything the player does to a building. Works on the document only; the world is redrawn from it. */
export class Editor {
  readonly history: History<LotDoc>;
  readonly cam = new PlanCamera();
  hover: Pick | null = null;
  /** Where the pointer is on the plan, and what it caught on. */
  snapped: Snap | null = null;
  pointer: Vec2 | null = null;
  chain: Vec2[] = [];
  drag: Drag | null = null;
  ghostOpening: { wall: string; offset: number; spec: OpeningKind } | null = null;
  ghostStair: Stair | null = null;
  ghostLift: { at: Elevator; why: string | null } | null = null;
  /** The piece being dragged is somewhere it can't stand. */
  dragBad = false;
  ghostItem: { item: string; group: Group | null; position: PlacedObject['position']; rotation: number; ok: boolean; why?: string | null } | null = null;
  hand: Hand | null = null;
  private turn = 0;
  private loose = false;
  private roomsCache: { key: Level; space: Spaces } | null = null;
  private touches = new Map<number, Vec2>();
  private pinch: { d: number; mid: Vec2 } | null = null;
  onExit: () => void = () => {};

  constructor(readonly engine: Engine, private readonly canvas: HTMLCanvasElement, doc: LotDoc, private readonly furnishings: Furnishings, private readonly metric: () => boolean) {
    this.history = new History(doc);
    canvas.addEventListener('pointerdown', (e) => this.on && this.down(e));
    addEventListener('pointermove', (e) => this.on && this.move(e));
    addEventListener('pointerup', (e) => this.on && this.up(e));
    addEventListener('pointercancel', (e) => { this.touches.delete(e.pointerId); this.armed = false; this.cancel(); });
    canvas.addEventListener('wheel', (e) => { if (!this.on) return; e.preventDefault(); this.cam.zoom(Math.exp(Math.max(-80, Math.min(80, e.deltaY)) * 0.0022), this.at(e.clientX, e.clientY, this.floor)); }, { passive: false });
    canvas.addEventListener('contextmenu', (e) => this.on && e.preventDefault());
    canvas.addEventListener('dblclick', () => { if (this.on && this.state.tool === 'wall') this.endChain(); });
    addEventListener('keydown', (e) => this.on && this.key(e));
    addEventListener('keyup', (e) => { if (e.key === 'Alt') this.loose = false; });
    this.history.onChange(() => {
      const s = this.state;
      const levels = this.building.levels.length;
      s.set({ version: s.version + 1, canUndo: this.history.canUndo, canRedo: this.history.canRedo, level: Math.min(s.level, levels - 1) });
      if (s.picked && !this.exists(s.picked)) s.set({ picked: null });
      this.hover = null;
    });
  }

  get state() { return useEdit.getState(); }
  get on(): boolean { return this.state.on; }
  get doc(): LotDoc { return this.history.doc; }
  get building(): Building { return this.doc.buildings[0]!; }
  get index(): number { return this.state.level; }
  get level(): Level { return this.building.levels[this.index] ?? this.building.levels[0]!; }
  /** World height of this floor and of its wall tops. */
  get floor(): number { return this.building.origin[1] + this.level.elevation; }
  get top(): number { return this.floor + this.level.wallHeight; }
  get rooms(): DetectedRoom[] {
    return this.space.rooms;
  }
  /** Rooms of this floor, with which of them are outdoors. */
  get space(): Spaces {
    if (this.roomsCache?.key !== this.level) this.roomsCache = { key: this.level, space: spaces(this.level) };
    return this.roomsCache.space;
  }

  /* Plan coordinates belong to the building; world coordinates to the lot. */
  toWorld(p: Vec2): Vec2 { const b = this.building; const [c, s] = [Math.cos(b.rotation), Math.sin(b.rotation)]; return [b.origin[0] + p[0] * c + p[1] * s, b.origin[2] - p[0] * s + p[1] * c]; }
  toPlan(w: Vec2): Vec2 { const b = this.building; const [c, s] = [Math.cos(b.rotation), Math.sin(b.rotation)]; const [x, z] = [w[0] - b.origin[0], w[1] - b.origin[2]]; return [x * c - z * s, x * s + z * c]; }
  private at(x: number, y: number, height: number): Vec2 | null { const r = this.canvas.getBoundingClientRect(); return this.cam.ground(this.engine.camera, r.width, r.height, x - r.left, y - r.top, height); }
  /** Screen position of a plan point, for drawing over the picture. */
  screen(p: Vec2, height = this.top): Vec2 { const r = this.canvas; return this.cam.screen(this.engine.camera, r.clientWidth, r.clientHeight, this.toWorld(p), height); }
  get meterPx(): number { return this.canvas.clientHeight / this.cam.span; }

  /** Turns to another home. */
  open(doc: LotDoc): void {
    this.setTool('select');
    this.history.open(doc);
    this.hover = null;
    this.state.set({ level: 0, picked: null, version: this.state.version + 1, canUndo: false, canRedo: false });
  }
  setTool(tool: Tool): void {
    this.cancel();
    this.dropGhost();
    this.state.set({ tool, picked: null, ...(tool === 'furnish' ? {} : { item: null }), preset: null });
  }
  setLevel(i: number): void {
    this.cancel();
    this.state.set({ level: i, picked: null });
    // A ready-made room in hand is made again for this floor's height; a copied one is put away.
    if (this.state.preset) this.setPreset(this.state.preset); else this.dropHand();
  }
  setItem(id: string | null): void {
    this.dropGhost();
    this.state.set({ item: id, tool: 'furnish', picked: null });
    if (!id) return;
    const ghost = { item: id, group: null as Group | null, position: [0, 0, 0] as PlacedObject['position'], rotation: 0, ok: false };
    this.ghostItem = ghost;
    void this.furnishings.ghost({ item: id, position: [0, 0, 0], rotation: 0 }).then((g) => {
      if (this.ghostItem !== ghost) return g.userData.free();
      ghost.group = g;
      g.visible = false;
    });
  }
  /* ——— Whole rooms ——— */
  /** Takes a ready-made room in hand, or puts it away. */
  setPreset(id: string | null): void {
    if (this.state.tool !== 'room') this.setTool('room');
    const q = this.hand?.q ?? 0;
    this.dropHand();
    this.state.set({ preset: id, picked: null });
    const p = PRESETS.find((x) => x.id === id);
    if (p) this.take(p.name, chunkOf(p, this.level.wallHeight, this.state.look), p, q);
  }
  /** The style ready-made rooms come in. */
  setLook(id: string | null): void { this.state.set({ look: id }); if (this.state.preset) this.setPreset(this.state.preset); }
  private take(name: string, chunk: Chunk, preset: Preset | null, q: number): void {
    const hand: Hand = { name, chunk, q, at: null, why: null, into: null, preset, rest: null, things: Object.values(chunk.objects).map((o) => ({ group: null, o })) };
    this.hand = hand;
    this.aimHand(hand, this.toPlan([this.cam.target.x, this.cam.target.z]));
    for (const t of hand.things) void this.furnishings.ghost(t.o).then((g) => {
      if (this.hand !== hand) return g.userData.free();
      t.group = g;
      this.showHand(hand);
    }, () => {});
  }
  private dropHand(): void { for (const t of this.hand?.things ?? []) t.group?.userData.free(); this.hand = null; }
  private showHand(h: Hand): void {
    for (const t of h.things) if (t.group) {
      t.group.visible = !!h.at && h.into === null;
      if (!t.group.visible || !h.at) continue;
      t.group.matrix.copy(Furnishings.placeOf(this.building, this.level.elevation, this.carried(h, t.o)));
      t.group.updateMatrixWorld(true);
    }
  }
  /** Where a piece of the room in hand is right now. */
  private carried(h: Hand, o: PlacedObject): PlacedObject {
    const [c, s] = [Math.cos((h.q * Math.PI) / 2), Math.sin((h.q * Math.PI) / 2)];
    const [x, z] = [o.position[0], o.position[2]];
    return { ...o, position: [h.at![0] + x * c + z * s, o.position[1], h.at![1] - x * s + z * c], rotation: o.rotation + (h.q * Math.PI) / 2 };
  }
  private aimHand(h: Hand, p: Vec2): void {
    const l = h.rest ?? this.level;
    const space = h.rest ? spaces(h.rest) : this.space;
    h.into = null;
    if (h.preset) {
      const i = space.rooms.findIndex((r) => roomHas(r, p));
      if (i >= 0 && space.outdoor[i] === !!h.preset.edge) {
        h.into = i;
        h.at = space.rooms[i]!.center;
        const key = `${this.state.version}/${this.index}/${i}`;
        if (h.tried?.key !== key) h.tried = { key, fits: furnish(structuredClone(l), i, h.preset, null, this.below) };
        h.why = h.tried.fits ? null : `This room is too small for ${/^[aeiou]/i.test(h.name) ? 'an' : 'a'} ${h.name.toLowerCase()}`;
        return this.showHand(h);
      }
    }
    h.at = this.loose ? p : dock(l, h.chunk, p, h.q, DOCK, gridStep(this.metric()));
    h.why = misfit(l, space, h.chunk, h.at, h.q);
    this.showHand(h);
  }
  private placeHand(again: boolean): void {
    const h = this.hand;
    if (!h?.at) return;
    if (h.why) return this.say(h.why);
    const [i, at, look] = [this.index, h.at, this.state.look];
    let made: number | null = null;
    if (h.into !== null) {
      const k = h.into;
      if (this.edit('furnish a room', (l) => furnish(l, k, h.preset!, look, this.building.levels[i - 1] ?? null))) made = k;
      if (made !== null) this.say(`Furnished as ${/^[aeiou]/i.test(h.name) ? 'an' : 'a'} ${h.name.toLowerCase()}`);
    } else this.editBuilding(`add ${h.name.toLowerCase()}`, (b) => { made = setDown(b, i, h.chunk, at, h.q); return made === null ? false : undefined; }) || (made = null);
    if (made === null) return this.state.note ? undefined : this.say('That room can not go here');
    if (again) return this.aimHand(h, this.low);
    const k = made;
    this.setTool('select');
    this.state.set({ picked: { kind: 'room', id: k } });
  }
  /** Turns the picked room a quarter in place, or takes hold of a copy of it. */
  turnRoom(i: number, by = 1): void {
    const c = lift(this.level, i, this.below);
    if (typeof c === 'string') return this.say(c);
    const rest = structuredClone(this.level);
    takeAway(rest, i);
    // Beside its neighbors first, then wherever it stands clear.
    const at = [dock(rest, c, c.middle, by, DOCK, gridStep(this.metric())), c.middle].find((p) => !misfit(rest, spaces(rest), c, p, by));
    if (!at) return this.say('There is no room to turn it here. Drag it clear first');
    this.moveRoom(i, c, at, by, 'turn a room');
  }
  copyRoom(i: number): void {
    const c = lift(this.level, i, this.below);
    if (typeof c === 'string') return this.say(c);
    this.setTool('room');
    this.take(c.finish.name, c, null, 0);
    this.say('Choose a place for the copy');
  }
  private moveRoom(i: number, c: Chunk, at: Vec2, q: number, label: string): void {
    const k = this.index;
    let made: number | null = null;
    const done = this.editBuilding(label, (b) => { made = setDown(b, k, c, at, q, i); return made === null ? false : undefined; });
    if (done && made !== null) this.state.set({ picked: { kind: 'room', id: made } }); else this.putBack(Object.keys(c.objects));
  }
  /** Shows pieces where the document has them, after a drag that came to nothing. */
  private putBack(ids: string[]): void { for (const k of ids) { const o = this.level.objects[k]; if (o) this.furnishings.preview(`${this.level.id}/${k}`, Furnishings.placeOf(this.building, this.level.elevation, o)); } }
  /** Gives one room a look, or every room of the house. */
  restyle(id: string, room: number | null): void {
    const s = styleOf(id);
    if (!s) return;
    if (room === null) { this.editBuilding('restyle the home', (b) => restyleHome(b, s)); this.say(`The whole home in ${s.name}`); } else this.edit('restyle a room', (l) => restyle(l, room, s), `style/${this.level.id}/${room}`);
  }
  /** Puts a ready-made set of furniture into a room that is already there. */
  furnishRoom(i: number, id: string): void {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    if (this.edit('furnish a room', (l) => furnish(l, i, p, this.state.look, this.below))) this.state.set({ picked: { kind: 'room', id: i } });
    else this.say('This room is too small for that');
  }

  private dropGhost(): void { this.dropHand(); this.ghostItem?.group?.userData.free(); this.ghostItem = null; this.ghostOpening = null; this.ghostStair = null; this.ghostLift = null; }

  frame(): void {
    // Opens on the whole house, not on wherever the last one was.
    const pts = this.building.levels.flatMap((l) => Object.values(l.nodes)).map((p) => this.toWorld(p));
    if (!pts.length) { this.cam.target.set(0, 0, 0); this.cam.span = 16; return; }
    const [xs, zs] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
    const [w, h] = [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)];
    this.cam.target.set((Math.max(...xs) + Math.min(...xs)) / 2, 0, (Math.max(...zs) + Math.min(...zs)) / 2 + h * 0.06);
    // Wide screens keep a panel on each side; the house fits between them.
    const free = this.canvas.clientWidth > 860 ? this.canvas.clientWidth - 620 : this.canvas.clientWidth;
    this.cam.span = Math.max(6, h * 1.65, (w * 1.08 * this.canvas.clientHeight) / Math.max(200, free));
  }

  /** Slides the plan up or down by a share of the view, so a panel on a small screen does not cover it. */
  nudge(share: number): void { this.cam.target.z += share * this.cam.span; }

  /* ——— Changing the document ——— */
  edit(label: string, fn: (l: Level, b: Building) => void | boolean, run?: string): boolean {
    const i = this.index;
    return this.history.edit(label, (d) => { const b = d.buildings[0]!; if (!editLevel(b, i, (l) => fn(l, b))) return false; return this.settleHouse(d); }, run);
  }
  editBuilding(label: string, fn: (b: Building) => void | false): boolean { return this.history.edit(label, (d) => { if (fn(d.buildings[0]!) === false) return false; return this.settleHouse(d); }); }
  /** What every edit ends with. False, with a word to the player, when the edit can't stand. */
  private settleHouse(d: LotDoc): false | undefined {
    const [was, b] = [this.building, d.buildings[0]!];
    if (!tidyStairs(was, b)) { this.say('The stairs need that room. Move or remove them first'); return false; }
    const why = tidyElevators(was, b);
    if (why) { this.say(`The elevator would not fit. ${why}`); return false; }
    const gone = was.levels.reduce((n, l) => n + Object.entries(l.objects).filter(([k, o]) => ITEMS[o.item]?.category && b.levels.some((x) => x.id === l.id && !x.objects[k])).length, 0);
    if (gone && was.levels.some((l) => b.levels.some((x) => x.id === l.id && JSON.stringify(x.walls) !== JSON.stringify(l.walls)))) this.say(gone > 1 ? `${gone} pieces had nothing left to stand on and were put away` : 'One piece had nothing left to stand on and was put away');
    dressFront(d);
    return undefined;
  }
  undo(): void { this.cancel(); const l = this.history.undo(); if (l) this.say(`Undid: ${l}`); }
  redo(): void { this.cancel(); const l = this.history.redo(); if (l) this.say(`Redid: ${l}`); }

  private hush = 0;
  say(note: string): void { this.state.set({ note }); clearTimeout(this.hush); this.hush = window.setTimeout(() => this.state.set({ note: '' }), 2600); }

  addFloor(): void {
    if (!this.rooms.length && this.building.levels.length === 1) return this.say('Draw some rooms first, then add a floor on top');
    if (this.building.levels.length >= MOST_FLOORS) return this.say(`${MOST_FLOORS} floors is as tall as it gets`);
    if (this.editBuilding('add a floor', (b) => { addLevel(b); })) this.setLevel(this.building.levels.length - 1);
  }
  /** Puts copies of this floor on top of it, furniture and all. */
  repeatFloor(times: number): void {
    const n = Math.min(Math.round(times), MOST_FLOORS - this.building.levels.length);
    if (n < 1) return this.say(`${MOST_FLOORS} floors is as tall as it gets`);
    if (!this.rooms.length) return this.say('Draw some rooms on this floor first');
    const i = this.index;
    if (!this.editBuilding(n > 1 ? `repeat a floor ${n} times` : 'repeat a floor', (b) => { repeatFloor(b, i, n); })) return;
    this.setLevel(i + n);
    this.say(n > 1 ? `Added ${n} floors like this one` : 'Added a floor like this one');
  }
  removeFloor(): void {
    if (this.building.levels.length < 2) return;
    const i = this.index;
    this.editBuilding('remove a floor', (b) => {
      const ground = b.levels[0]!.elevation;
      // Stairs up to a floor that goes away go with it.
      if (i > 0) b.levels[i - 1]!.stairs = {};
      b.levels.splice(i, 1);
      restack(b, ground);
      // A balcony that came down to the lawn is a terrace now.
      if (!i) editLevel(b, 0, () => {});
    });
    this.say(i ? 'Floor removed' : 'Ground floor removed. The floor above now stands on the ground and needs a door');
  }
  setWallHeight(h: number): void {
    const i = this.index;
    this.editBuilding('ceiling height', (b) => {
      const l = b.levels[i]!;
      const before = structuredClone(l);
      const tallest = Math.max(0, ...Object.values(l.walls).flatMap((w) => w.openings.map((o) => o.sill + o.height + 0.06)));
      l.wallHeight = Math.max(h, tallest);
      follow(before, l);
      restack(b);
    });
  }

  remove(p: Pick | null = this.state.picked): void {
    if (!p) return;
    if (this.drag) this.cancel();
    if (p.kind === 'wall') this.edit('delete a wall', (l) => removeWall(l, p.id));
    if (p.kind === 'opening') this.edit('delete an opening', (l) => { const w = l.walls[p.wall]; if (w) w.openings = w.openings.filter((o) => o.id !== p.id); });
    if (p.kind === 'object') this.edit('remove furniture', (l) => { const o = l.objects[p.id]; if (!o) return false; for (const k of riders(l, p.id)) l.objects[k]!.position[1] = o.position[1]; delete l.objects[p.id]; return true; });
    if (p.kind === 'stair') this.edit('remove stairs', (l) => { delete l.stairs?.[p.id]; });
    if (p.kind === 'elevator') this.edit('remove an elevator', (_, b) => { delete b.elevators?.[p.id]; });
    if (p.kind === 'room') this.edit('delete a room', (l) => {
      const r = detectRooms(l)[p.id];
      if (!r) return false;
      // Only walls no other room needs.
      const others = new Set(detectRooms(l).filter((_, i) => i !== p.id).flatMap((o) => o.edges.map((e) => e.wall)));
      for (const e of r.edges) if (!others.has(e.wall) && l.walls[e.wall]) removeWallOnly(l, e.wall);
      for (const [id, o] of Object.entries(l.objects)) if (contains(r.polygon, [o.position[0], o.position[2]])) delete l.objects[id];
      return true;
    });
    this.state.set({ picked: null });
  }

  rotate(by = Math.PI / 4): void {
    const p = this.state.picked;
    if (this.drag?.kind === 'object') { this.turn += by; this.refresh(); return; }
    const h = this.drag?.kind === 'whole' ? this.drag.hand : this.hand;
    if (h) { h.q = (h.q + (by < 0 ? 3 : 1)) % 4; this.refresh(); return; }
    if (p?.kind === 'room') return this.turnRoom(p.id, by < 0 ? 3 : 1);
    if (this.ghostItem || this.ghostStair || this.state.tool === 'stairs' || this.state.tool === 'elevator') { this.turn += ['stairs', 'elevator'].includes(this.state.tool) ? Math.PI / 2 : by; this.refresh(); return; }
    if (p?.kind === 'elevator') {
      const e = this.building.elevators?.[p.id];
      if (!e) return;
      // The next side its doors can open to.
      for (let k = 1; k < 4; k++) { const f = this.fitLift({ ...e, rotation: wrap(e.rotation + (k * Math.PI) / 2) }, p.id); if (!f.why) { this.edit('turn an elevator', (_, b) => { b.elevators![p.id] = f.at; }); return; } }
      return this.say('Its doors have no room to open any other way');
    }
    if (p?.kind === 'object') this.edit('turn furniture', (l) => {
      const o = l.objects[p.id];
      if (!o) return false;
      // The next direction with room for it, stepping off a wall when that is what it takes.
      const was = blocked(l, o.item, o, p.id);
      for (let k = 1; k <= 8; k++) for (const r of [0, 0.12, 0.25, 0.4, 0.6]) for (let d = 0; d < (r ? 8 : 1); d++) {
        const to = { position: [o.position[0] + Math.cos((d * Math.PI) / 4) * r, o.position[1], o.position[2] + Math.sin((d * Math.PI) / 4) * r] as PlacedObject['position'], rotation: wrap(o.rotation + by * k) };
        if (was || !blocked(l, o.item, to, p.id, this.below)) { carry(l, p.id, to); return true; }
      }
      this.say('There is no room to turn it here');
      return false;
    });
    if (p?.kind === 'stair') this.edit('turn stairs', (l) => { const s = l.stairs?.[p.id]; if (!s) return false; const f = this.fitStair({ ...s, rotation: s.rotation + Math.PI / 2 }); if (!this.stairFits) return false; l.stairs![p.id] = Math.abs(Math.sin(f.rotation - s.rotation)) < 0.5 ? this.fitStair({ ...s, rotation: s.rotation + Math.PI }) : f; return true; });
    if (p?.kind === 'opening') this.edit('flip the door', (l) => {
      const f = findOpening(l, p.id)?.opening;
      if (!f || f.kind !== 'door') return false;
      // Steps through all four ways a door can hang.
      if (f.hinge === 'end') { f.hinge = 'start'; f.swing = f.swing === 'left' ? 'right' : 'left'; } else f.hinge = 'end';
      return true;
    });
  }

  duplicate(): void {
    const p = this.state.picked;
    if (p?.kind === 'room') return this.copyRoom(p.id);
    if (p?.kind !== 'object') return;
    const id = uid('i');
    this.edit('copy furniture', (l) => {
      const o = structuredClone(l.objects[p.id]!);
      const [w, , d] = ITEMS[o.item]!.size as [number, number, number];
      const [c, s] = [Math.cos(o.rotation), Math.sin(o.rotation)];
      // Beside it first, then in front or behind, wherever there is room.
      const home = [...o.position] as PlacedObject['position'];
      const tries = [[w, 0], [-w, 0], [0, d + 0.02], [0, -d - 0.02], [2 * w, 0], [-2 * w, 0]].map(([x, z]) => [home[0] + x! * c + z! * s, home[1], home[2] - x! * s + z! * c] as PlacedObject['position']);
      const table = ITEMS[o.item]!.mount === 'table';
      const spot = [...tries, ...(table ? [] : [[0.6, 0.6], [-0.6, 0.6], [0.6, -0.6], [-0.6, -0.6]].map(([x, z]) => [home[0] + x! * (w + 0.4), home[1], home[2] + z! * (d + 0.4)] as PlacedObject['position']))]
        .find((q) => !blocked(l, o.item, { position: q, rotation: o.rotation }, null, this.below) && this.rooms.some((r) => contains(r.polygon, [q[0], q[2]])) && (!table || Math.abs(restOn(l, [q[0], q[2]]) - home[1]) < 0.01));
      if (!spot) return false;
      o.position = spot;
      l.objects[id] = o;
      return true;
    });
    if (!this.level.objects[id]) return this.say('There is no room beside it for a copy');
    this.state.set({ picked: { kind: 'object', id } });
  }

  /** Lays the chosen finish on whatever was clicked. */
  paint(p: Pick | null): boolean {
    const { where, finish: f, whole } = this.state;
    if (where === 'roof') return this.editBuilding('roof color', (b) => { for (const r of b.roofs) r.finish = { ...f }; });
    if (where === 'trim') return this.editBuilding('trim color', (b) => {
      for (const r of b.roofs) { r.trim = { ...f }; r.soffit = { ...f }; }
      for (const l of b.levels) {
        for (const r of l.rooms) { if (r.baseboard) r.baseboard = { ...f }; if (r.crown) r.crown = { ...f }; }
        for (const w of Object.values(l.walls)) for (const o of w.openings) o.finishes.frame = { ...f };
      }
    });
    if (!p) return false;
    if (where === 'style') { if (p.kind !== 'room' || !this.state.wear) return false; this.restyle(this.state.wear, p.id); return true; }
    if (where === 'floor' || where === 'ceiling') return p.kind === 'room' && this.edit(`${where} finish`, (l) => { const r = this.roomDoc(l, p.id); if (r) r[where] = { ...f }; });
    if (where === 'outside') {
      const sides = this.outsideSides();
      if (!whole && p.kind === 'wall' && isOpen(this.level.walls[p.id]!)) return this.edit('paint an edge', (l) => { const w = l.walls[p.id]!; w.left = { ...f }; w.right = { ...f }; });
      if (!whole && p.kind === 'wall') { const s = sides.find((x) => x.wall === p.id); return !!s && this.edit('paint a wall outside', (l) => { l.walls[s.wall]![s.side] = { ...f }; }); }
      return this.editBuilding('outside finish', (b) => { b.levels.forEach((l) => { for (const s of outsideOf(l)) l.walls[s.wall]![s.side] = { ...f }; }); });
    }
    const room = p.kind === 'room' ? this.rooms[p.id] : p.kind === 'wall' ? this.rooms.find((r) => this.edgesOf(r).some((e) => e.wall === p.id && e.side === p.side)) : null;
    if (!room) return false;
    // Columns, arches and railings are one color all around.
    const single = (w: Wall) => isOpen(w) && w.type !== 'half';
    const lay = (w: Wall, side: 'left' | 'right') => { for (const s of single(w) ? (['left', 'right'] as const) : [side]) w[s] = { ...f }; };
    if (whole || p.kind === 'room') return this.edit('paint a room', (l) => {
      // The walls of the room, not its columns or railings, unless it has nothing else.
      const edges = this.edgesOf(room);
      const walls = edges.filter((e) => !single(l.walls[e.wall]!));
      for (const e of walls.length ? walls : edges) lay(l.walls[e.wall]!, e.side);
    });
    return p.kind === 'wall' && this.edit('paint a wall', (l) => { lay(l.walls[p.id]!, p.side); });
  }
  edgesOf(r: DetectedRoom) { return [...r.edges, ...r.holeEdges.flat()]; }
  roomDoc(l: Level, i: number) { const r = this.rooms[i]; return r && l.rooms.find((x) => roomHas(r, x.anchor)); }
  outsideSides() { return outsideOf(this.level); }

  /** Makes a wall into columns, arches, a railing, a low wall, an open edge, or a wall again. */
  wallKind(id: string, type: WallType | 'solid'): void {
    const ground = this.index === 0;
    this.edit('change a wall', (l) => setWall(l, id, type, ground));
  }
  wallStyle(id: string, style: string): void { this.edit('wall style', (l) => setStyle(l, id, style)); }

  /* ——— Finding things under the pointer ——— */
  private exists(p: Pick): boolean {
    const l = this.level;
    if (p.kind === 'wall') return !!l.walls[p.id];
    if (p.kind === 'node') return !!l.nodes[p.id];
    if (p.kind === 'opening') return !!findOpening(l, p.id);
    if (p.kind === 'object') return !!l.objects[p.id];
    if (p.kind === 'stair') return !!l.stairs?.[p.id];
    if (p.kind === 'elevator') return !!this.building.elevators?.[p.id];
    return p.id < this.rooms.length;
  }

  /** The piece under the pointer, highest first. Clicking again in the same place reaches the one below. */
  objectAt(p: Vec2, below: string | null = null): string | null {
    const hits: { id: string; y: number }[] = [];
    for (const [id, o] of Object.entries(this.level.objects)) {
      const spec = ITEMS[o.item];
      if (!spec) continue;
      const [x, z] = inFrame(p, [o.position[0], o.position[2]], o.rotation);
      const [ox, oz] = (spec.offset ?? [0, 0]) as [number, number];
      const pad = Math.max(0, 5 / this.meterPx);
      const w = o.params?.width ?? spec.size[0]!;
      if (Math.abs(x - ox) > w / 2 + pad || Math.abs(z - oz) > Math.max(spec.size[2]!, 0.06) / 2 + pad) continue;
      const y = o.position[1] + spec.size[1]!;
      hits.push({ id, y });
    }
    hits.sort((a, b) => b.y - a.y);
    const i = below ? hits.findIndex((h) => h.id === below) : -1;
    return hits[(i + 1) % Math.max(1, hits.length)]?.id ?? null;
  }

  pick(top: Vec2, low: Vec2): Pick | null {
    const l = this.level;
    const near = CATCH / this.meterPx;
    const tool = this.state.tool;
    const walls = Object.entries(l.walls).map(([id, w]) => ({ id, w, ...project(l, w, top) })).filter((w) => w.off < Math.max(w.w.thickness / 2 + 0.02, near * 0.8)).sort((a, b) => a.off - b.off);
    if (tool === 'select') {
      for (const [id, n] of Object.entries(l.nodes)) if (dist(n, top) < near) return { kind: 'node', id };
      for (const w of walls) for (const o of w.w.openings) if (w.along > o.offset && w.along < o.offset + o.width) return { kind: 'opening', id: o.id, wall: w.id };
      const object = this.objectAt(low);
      if (object) return { kind: 'object', id: object };
      for (const [id, s] of Object.entries(l.stairs ?? {})) { const [x, z] = inFrame(low, s.position, s.rotation); if (Math.abs(x) < s.width / 2 && Math.abs(z) < s.run / 2) return { kind: 'stair', id }; }
      for (const [id, s] of Object.entries(this.building.elevators ?? {})) { const [x, z] = inFrame(low, s.position, s.rotation); if (Math.abs(x) < s.width / 2 && Math.abs(z) < s.depth / 2) return { kind: 'elevator', id }; }
    }
    if (tool === 'select' || (tool === 'paint' && ['inside', 'outside'].includes(this.state.where))) {
      const w = walls[0];
      if (w) {
        const a = l.nodes[w.w.a]!;
        const side = dot(sub(top, a), leftOf(unit(sub(l.nodes[w.w.b]!, a)))) > 0 ? 'left' : 'right';
        return { kind: 'wall', id: w.id, side };
      }
    }
    const i = this.rooms.findIndex((r) => contains(r.polygon, low) && !r.holes.some((h) => contains(h, low)));
    return i >= 0 && (tool === 'select' || tool === 'paint') ? { kind: 'room', id: i } : null;
  }

  /** Pulls a point onto corners, walls, lines through other corners, straight angles, and finally the grid. */
  snap(p: Vec2, from: Vec2 | null = null, ignore: string | null = null): Snap {
    if (this.loose) return { point: p, guides: [], on: 'free' };
    const l = this.level;
    const near = CATCH / this.meterPx;
    const step = gridStep(this.metric());
    const nodes = Object.entries(l.nodes).filter(([id]) => id !== ignore).map(([, n]) => n);
    // Corners of the floor below matter too, so floors stack.
    const under = this.index ? Object.values(this.building.levels[this.index - 1]!.nodes) : [];
    const all = [...nodes, ...under, ...this.chain];
    const corner = all.map((n) => ({ n, d: dist(n, p) })).sort((a, b) => a.d - b.d)[0];
    if (corner && corner.d < near) return { point: [...corner.n], guides: [], on: 'corner' };
    const guides: [Vec2, Vec2][] = [];
    let [x, y] = p;
    let [fx, fy] = [false, false];
    if (from) {
      const d = sub(p, from);
      const r = Math.hypot(...d);
      const a = Math.atan2(d[1], d[0]);
      const eighth = Math.round(a / (Math.PI / 4)) * (Math.PI / 4);
      if (r > 0.05 && Math.abs(a - eighth) < 0.16) {
        const diagonal = Math.abs(Math.sin(2 * eighth)) > 0.5;
        const along = Math.round(dot(d, [Math.cos(eighth), Math.sin(eighth)]) / step) * step;
        [x, y] = [from[0] + Math.cos(eighth) * along, from[1] + Math.sin(eighth) * along];
        if (diagonal) return { point: [x, y], guides: [], on: 'line' };
        if (Math.abs(Math.cos(eighth)) < 0.5) { x = from[0]; fx = true; } else { y = from[1]; fy = true; }
      }
    }
    const lineX = !fx && all.map((n) => ({ n, d: Math.abs(n[0] - p[0]) })).sort((a, b) => a.d - b.d)[0];
    const lineY = !fy && all.map((n) => ({ n, d: Math.abs(n[1] - p[1]) })).sort((a, b) => a.d - b.d)[0];
    if (lineX && lineX.d < near) { x = lineX.n[0]; fx = true; guides.push([lineX.n, [x, y]]); }
    if (lineY && lineY.d < near) { y = lineY.n[1]; fy = true; guides.push([lineY.n, [x, y]]); }
    // Distances from the last corner come out in whole steps; otherwise the grid decides.
    if (!fx) x = from && fy ? from[0] + Math.round((x - from[0]) / step) * step : Math.round(x / step) * step;
    if (!fy) y = from && fx ? from[1] + Math.round((y - from[1]) / step) * step : Math.round(y / step) * step;
    let q: Vec2 = [x, y];
    let on: Snap['on'] = fx || fy ? 'line' : 'free';
    for (const w of Object.values(l.walls)) {
      if (ignore && (w.a === ignore || w.b === ignore)) continue;
      const r = project(l, w, q);
      if (project(l, w, p).off > near || r.off > near * 1.5) continue;
      const a = l.nodes[w.a]!;
      const d = unit(sub(l.nodes[w.b]!, a));
      if (from && (fx || fy)) {
        // Keep the straight line and stop where it meets the wall.
        const e = unit(sub(q, from));
        const den = e[0] * d[1] - e[1] * d[0];
        if (Math.abs(den) < 0.05) continue;
        const t = ((a[0] - from[0]) * d[1] - (a[1] - from[1]) * d[0]) / den;
        if (t < 0.05) continue;
        q = add(from, e, t);
      } else q = add(a, d, Math.max(0, Math.min(r.length, r.along)));
      on = 'wall';
      break;
    }
    for (const g of guides) g[1] = q;
    return { point: q, guides, on };
  }

  /* ——— Pointer ——— */
  private low: Vec2 = [0, 0];
  private lastXY: Vec2 = [0, 0];
  private locate(e: { clientX: number; clientY: number }): void {
    this.lastXY = [e.clientX, e.clientY];
    const t = this.at(e.clientX, e.clientY, this.top);
    const f = this.at(e.clientX, e.clientY, this.floor);
    if (t) this.pointer = this.toPlan(t);
    if (f) this.low = this.toPlan(f);
  }
  /** Looks again at what is under a pointer that has not moved, after a key press. */
  private refresh(): void { this.locate({ clientX: this.lastXY[0], clientY: this.lastXY[1] }); this.follow(); }

  private down(e: PointerEvent): void {
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.loose = e.altKey;
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, [e.clientX, e.clientY]);
      if (this.touches.size === 2) { if (this.drag) this.cancel(); this.armed = false; this.pinch = this.spread(); return; }
    }
    this.canvas.setPointerCapture(e.pointerId);
    this.locate(e);
    this.follow();
    if (e.button === 2 && this.cam.tilted) { this.drag = { kind: 'orbit', x: e.clientX, y: e.clientY }; return; }
    if (e.button !== 0) { if (e.button === 2 && this.chain.length) return this.endChain(); this.drag = { kind: 'pan', x: e.clientX, y: e.clientY }; return; }
    const { tool } = this.state;
    // A finger acts when it lifts, so it can aim first and a pinch never builds anything.
    if (e.pointerType === 'touch' && tool !== 'select' && (tool !== 'room' || this.hand) && !(tool === 'furnish' && !this.ghostItem)) { this.armed = true; return; }
    this.act(e);
  }
  private armed = false;
  private act(e: PointerEvent): void {
    const { tool } = this.state;
    if (tool === 'select') this.drag = { kind: 'wait', pick: this.hover, x: e.clientX, y: e.clientY };
    else if (tool === 'room' && this.hand) this.placeHand(e.shiftKey);
    else if (tool === 'room') this.drag = { kind: 'room', from: this.snapped!.point };
    else if (tool === 'wall') this.wallPoint();
    else if (tool === 'door' || tool === 'window') this.placeOpening();
    else if (tool === 'stairs') this.placeStair();
    else if (tool === 'elevator') this.placeLift();
    else if (tool === 'paint') { if (!this.paint(this.hover) && !this.hover) this.drag = { kind: 'pan', x: e.clientX, y: e.clientY }; }
    else if (tool === 'furnish') { if (this.ghostItem) this.placeItem(e.shiftKey); else this.drag = { kind: 'wait', pick: this.objectAt(this.low) ? { kind: 'object', id: this.objectAt(this.low)! } : null, x: e.clientX, y: e.clientY }; }
  }

  private spread() { const [a, b] = [...this.touches.values()] as [Vec2, Vec2]; return { d: dist(a, b), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Vec2 }; }

  private pan(dx: number, dy: number): void {
    const k = this.cam.span / this.canvas.clientHeight;
    const [c, s] = [Math.cos(this.cam.yaw), Math.sin(this.cam.yaw)];
    const v = dy / Math.max(0.35, Math.cos(this.cam.lean));
    this.cam.target.x -= (dx * c + v * s) * k;
    this.cam.target.z -= (-dx * s + v * c) * k;
  }

  private move(e: PointerEvent): void {
    if (this.touches.has(e.pointerId)) {
      this.touches.set(e.pointerId, [e.clientX, e.clientY]);
      if (this.pinch && this.touches.size === 2) {
        const n = this.spread();
        this.cam.zoom(this.pinch.d / n.d, this.at(...n.mid, this.floor));
        this.pan(n.mid[0] - this.pinch.mid[0], n.mid[1] - this.pinch.mid[1]);
        this.pinch = n;
        return;
      }
    }
    if (e.target !== this.canvas && !this.drag) return;
    this.loose = e.altKey;
    const d = this.drag;
    if (d?.kind === 'pan') { this.pan(e.clientX - d.x, e.clientY - d.y); d.x = e.clientX; d.y = e.clientY; return; }
    if (d?.kind === 'orbit') { this.cam.wantYaw = this.cam.yaw -= (e.clientX - d.x) * 0.006; this.cam.wantLean = this.cam.lean = Math.max(0.35, Math.min(1.45, this.cam.lean - (e.clientY - d.y) * 0.005)); d.x = e.clientX; d.y = e.clientY; return; }
    this.locate(e);
    if (d?.kind === 'wait' && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) this.begin(d);
    this.follow();
  }

  /** A press turned into a drag: what it moves depends on what was pressed. */
  private begin(d: Extract<Drag, { kind: 'wait' }>): void {
    const p = d.pick;
    const now = this.state.picked;
    if (p?.kind === 'room' && now?.kind === 'room' && now.id === p.id) {
      const c = lift(this.level, p.id, this.below);
      if (typeof c === 'string') { this.say(c); this.drag = { kind: 'pan', x: d.x, y: d.y }; return; }
      const rest = structuredClone(this.level);
      takeAway(rest, p.id);
      this.drag = { kind: 'whole', from: p.id, grab: sub(this.low, c.middle), hand: { name: c.finish.name, chunk: c, q: 0, at: c.middle, why: null, into: null, preset: null, rest, things: [] } };
      return;
    }
    if (!p || p.kind === 'room') { this.drag = { kind: 'pan', x: d.x, y: d.y }; return; }
    this.state.set({ picked: p.kind === 'node' ? null : p });
    const l = this.level;
    if (p.kind === 'node') this.drag = { kind: 'node', id: p.id, to: l.nodes[p.id]! };
    if (p.kind === 'wall') this.drag = { kind: 'wall', id: p.id, from: this.pointer!, by: 0 };
    if (p.kind === 'opening') { const f = findOpening(l, p.id)!; this.drag = { kind: 'opening', id: p.id, grab: project(l, l.walls[f.wall]!, this.pointer!).along - f.opening.offset - f.opening.width / 2, at: f.opening.offset }; }
    if (p.kind === 'object') { const o = l.objects[p.id]!; this.turn = o.rotation; this.drag = { kind: 'object', id: p.id, grab: sub(this.low, [o.position[0], o.position[2]]), at: null }; }
    if (p.kind === 'stair') { const s = l.stairs![p.id]!; this.drag = { kind: 'stair', id: p.id, grab: sub(this.low, s.position), at: s }; }
    if (p.kind === 'elevator') { const s = this.building.elevators![p.id]!; this.drag = { kind: 'elevator', id: p.id, grab: sub(this.low, s.position), at: s, why: null }; }
  }

  /** Updates hover, snapping, ghosts and drags for the pointer's place. */
  private follow(): void {
    const p = this.pointer;
    if (!p) return;
    const { tool } = this.state;
    const l = this.level;
    const d = this.drag;
    this.snapped = null;
    if (d?.kind === 'node') { const s = this.snap(p, null, d.id); d.to = s.point; this.snapped = s; return; }
    if (d?.kind === 'wall') {
      const w = l.walls[d.id]!;
      const n = leftOf(unit(sub(l.nodes[w.b]!, l.nodes[w.a]!)));
      const step = gridStep(this.metric());
      let by = dot(sub(p, d.from), n);
      if (!this.loose) {
        by = Math.round(by / step) * step;
        // Lines up with other corners when close.
        const base = dot(l.nodes[w.a]!, n);
        const line = Object.entries(l.nodes).filter(([id]) => id !== w.a && id !== w.b).map(([, q]) => dot(q, n) - base).sort((a, b) => Math.abs(a - by) - Math.abs(b - by))[0];
        if (line !== undefined && Math.abs(line - by) < CATCH / this.meterPx && Math.abs(line) > 0.02) by = line;
      }
      d.by = by;
      return;
    }
    if (d?.kind === 'opening') { const f = findOpening(l, d.id)!; const w = l.walls[f.wall]!; d.at = fitOpening(l, w, this.even(w, project(l, w, p).along - d.grab), f.opening.width, d.id); return; }
    if (d?.kind === 'object') { const o = l.objects[d.id]!; d.at = this.settle(o.item, sub(this.low, d.grab), o.position[1], d.id); this.dragBad = !this.loose && !!(blocked(l, o.item, d.at, d.id, this.below) ?? this.airborne(o.item, d.at.position, d.at.rotation));
      // What stands on it comes along.
      const moved = { objects: { ...l.objects, [d.id]: { ...o } } } as Level;
      const with_ = riders(l, d.id);
      for (const k of with_) moved.objects[k] = structuredClone(l.objects[k]!);
      carry(moved, d.id, d.at);
      for (const k of [d.id, ...with_]) this.furnishings.preview(`${l.id}/${k}`, Furnishings.placeOf(this.building, l.elevation, moved.objects[k]!));
      return; }
    if (d?.kind === 'whole') {
      const h = d.hand;
      // Turned in the hand, it stays under the pointer.
      this.aimHand(h, sub(this.low, d.grab));
      for (const [k, o] of Object.entries(h.chunk.objects)) this.furnishings.preview(`${l.id}/${k}`, Furnishings.placeOf(this.building, l.elevation, this.carried(h, o)));
      return;
    }
    if (d?.kind === 'stair') { const s = l.stairs![d.id]!; const f = this.fitStair({ ...s, position: sub(this.low, d.grab) }); if (this.stairFits) d.at = f; return; }
    if (d?.kind === 'elevator') { Object.assign(d, this.fitLift({ ...this.building.elevators![d.id]!, position: sub(this.low, d.grab) }, d.id)); return; }
    if (d?.kind === 'room') { this.snapped = this.snap(p); if (!this.loose) this.snapped = { ...this.snapped, point: nestle(this.level, d.from, this.snapped.point)[1] }; return; }
    if (tool === 'room' && this.hand) { this.aimHand(this.hand, this.low); return; }
    if (tool === 'wall' || tool === 'room') { this.snapped = this.snap(p, this.chain[this.chain.length - 1] ?? null); this.applyTyped(); return; }
    if (tool === 'door' || tool === 'window') { this.aimOpening(); return; }
    if (tool === 'stairs') { this.ghostStair = this.fitStair(this.newStair(this.low)); return; }
    if (tool === 'elevator') { this.ghostLift = this.fitLift(this.newLift(this.low), null); return; }
    if (tool === 'furnish' && this.ghostItem) {
      const g = this.ghostItem;
      const s = this.settle(g.item, this.low, null, null);
      g.position = s.position;
      g.rotation = s.rotation;
      g.why = this.loose ? null : blocked(l, g.item, s, null, this.below) ?? this.airborne(g.item, s.position, s.rotation);
      g.ok = true;
      if (g.group) { g.group.visible = true; g.group.matrix.copy(Furnishings.placeOf(this.building, l.elevation, s)); g.group.updateMatrixWorld(true); }
      return;
    }
    this.hover = tool === 'furnish' ? (this.objectAt(this.low) ? { kind: 'object', id: this.objectAt(this.low)! } : null) : this.pick(p, this.low);
  }

  private up(e: PointerEvent): void {
    this.touches.delete(e.pointerId);
    if (this.pinch) { if (!this.touches.size) this.pinch = null; return; }
    if (this.armed) { this.armed = false; this.locate(e); this.follow(); this.act(e); if (this.drag?.kind === 'pan') this.drag = null; return; }
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.kind === 'wait') {
      const now = this.state.picked;
      const again = now?.kind === 'object' && d.pick?.kind === 'object' ? this.objectAt(this.low, now.id) : null;
      this.state.set({ picked: again ? { kind: 'object', id: again } : d.pick?.kind === 'node' ? null : d.pick });
      return;
    }
    if (d.kind === 'node') this.edit('move a corner', (l) => moveNode(l, d.id, d.to));
    if (d.kind === 'wall' && d.by) this.edit('move a wall', (l) => moveWall(l, d.id, d.by));
    if (d.kind === 'opening' && d.at !== null) this.edit('move an opening', (l) => { const f = findOpening(l, d.id)!; f.opening.offset = d.at!; l.walls[f.wall]!.openings.sort((a, b) => a.offset - b.offset); return this.wayClear(this.level, l); });
    if (d.kind === 'object' && d.at) {
      const at = d.at;
      const why = this.loose ? null : blocked(this.level, this.level.objects[d.id]!.item, at, d.id, this.below) ?? this.airborne(this.level.objects[d.id]!.item, at.position, at.rotation);
      if (why) { this.drag = d; this.cancel(); this.say(why); } else this.edit('move furniture', (l) => carry(l, d.id, at));
    }
    if (d.kind === 'whole') {
      const h = d.hand;
      const same = !h.q && dist(h.at!, h.chunk.middle) < 0.02;
      if (h.why || same) { this.drag = d; this.cancel(); if (h.why) this.say(h.why); } else this.moveRoom(d.from, h.chunk, h.at!, h.q, 'move a room');
    }
    if (d.kind === 'elevator') { if (d.why) this.say(d.why); else this.edit('move an elevator', (_, b) => { b.elevators![d.id] = d.at; }); }
    if (d.kind === 'stair') this.edit('move stairs', (l) => { l.stairs![d.id] = d.at; });
    if (d.kind === 'room') { const s = this.snapped?.point; if (s && !this.edit('draw a room', (l) => addRoom(l, ...(this.loose ? [d.from, s] as [Vec2, Vec2] : nestle(l, d.from, s))))) this.say('Press and drag to draw a room'); }
    this.follow();
  }

  cancel(): void {
    const d = this.drag;
    if (d?.kind === 'object') this.putBack([d.id, ...riders(this.level, d.id)]);
    if (d?.kind === 'whole') this.putBack(Object.keys(d.hand.chunk.objects));
    this.drag = null;
    this.chain = [];
    this.state.set({ typed: '' });
  }

  /* ——— Walls ——— */
  private wallPoint(): void {
    const s = this.snapped;
    if (!s) return;
    const from = this.chain[this.chain.length - 1];
    if (!from) { this.chain = [s.point]; return; }
    if (dist(from, s.point) < 0.1) return this.endChain();
    const before = this.rooms.length;
    // Meeting anything already built finishes the run; open ground keeps it going.
    const meets = s.on === 'wall' || Object.values(this.level.nodes).some((n) => dist(n, s.point) < 0.02);
    this.edit('draw a wall', (l) => addWall(l, from, s.point));
    this.state.set({ typed: '' });
    if (meets || this.rooms.length > before) this.endChain(); else this.chain.push(s.point);
    this.follow();
  }
  endChain(): void { this.chain = []; this.state.set({ typed: '' }); }
  /** A length typed while drawing wins over the pointer; the pointer still gives the direction. */
  private applyTyped(): void {
    const from = this.chain[this.chain.length - 1];
    const len = this.state.typed && readLength(this.state.typed, this.metric());
    if (!from || !len || !this.snapped) return;
    const d = unit(sub(this.snapped.point, from));
    this.snapped = { point: add(from, d, len), guides: [], on: 'line' };
  }

  /* ——— Doors and windows ——— */
  specFor(tool: Tool): OpeningKind { return tool === 'door' ? DOORS.find((d) => d.id === this.state.door)! : WINDOWS.find((d) => d.id === this.state.window)!; }
  /** Centers of walls and even steps are easier to hit. */
  private even(w: Level['walls'][string], along: number): number {
    if (this.loose) return along;
    const len = wallLength(this.level, w);
    if (Math.abs(along - len / 2) < CATCH / this.meterPx) return len / 2;
    const step = gridStep(this.metric());
    return Math.round(along / step) * step;
  }
  private aimOpening(): void {
    this.ghostOpening = null;
    const l = this.level;
    const spec = this.specFor(this.state.tool);
    const near = Math.max(0.5, 26 / this.meterPx);
    const hit = Object.entries(l.walls).map(([id, w]) => ({ id, w, ...project(l, w, this.pointer!) })).filter((w) => w.off < near).sort((a, b) => a.off - b.off)[0];
    if (!hit) return;
    const at = this.even(hit.w, hit.along);
    if (spec.kind !== 'window') {
      // A door slides into a gap close by, and otherwise takes the place of any window in its way.
      const beside = fitOpening(l, hit.w, at, spec.width);
      const offset = beside !== null && Math.abs(beside + spec.width / 2 - at) < 0.4 ? beside : fitOpening({ ...l }, { ...hit.w, openings: hit.w.openings.filter((o) => o.kind !== 'window') }, at, spec.width) ?? beside;
      if (offset !== null) this.ghostOpening = { wall: hit.id, offset, spec };
      return;
    }
    // Windows narrow to suit a short wall.
    for (let width = spec.width; width >= Math.min(0.5, spec.width); width -= 0.1) {
      const offset = fitOpening(l, hit.w, at, width);
      if (offset !== null) { this.ghostOpening = { wall: hit.id, offset, spec: { ...spec, width } }; return; }
    }
  }
  private placeOpening(): void {
    const g = this.ghostOpening;
    if (!g) return this.say('Point at a wall with enough room');
    const s = g.spec;
    const l = this.level;
    if (isOpen(l.walls[g.wall]!)) {
      if (s.kind !== 'arch') return this.say('Use the open doorway here. It makes a way through');
      this.edit('make a way through', (x) => !!addOpening(x, g.wall, g.offset + s.width / 2, { kind: 'arch', style: 'gap', width: s.width, height: 2.1, sill: 0, finishes: {} }));
      return this.follow();
    }
    const trim = this.building.roofs[0]?.trim ?? { material: 'trim-paint', color: '#efece4' };
    const existing = Object.values(l.walls).flatMap((w) => w.openings).find((o) => o.kind === 'window')?.finishes.frame;
    const frame: Finish = s.frame ? { material: 'trim-paint', color: s.frame } : existing ?? trim;
    const height = Math.min(s.height, l.wallHeight - 0.08 - s.sill);
    // A front door gets a color of its own; doors between rooms match the trim.
    const w = l.walls[g.wall]!;
    const [p, q] = [l.nodes[w.a]!, l.nodes[w.b]!];
    const d = unit(sub(q, p));
    const mid = add(p, d, g.offset + s.width / 2);
    const outer = this.rooms.length > 0 && [1, -1].some((k) => !this.rooms.some((r) => contains(r.polygon, add(mid, leftOf(d), 0.3 * k))));
    const leaf = outer && s.leaf === '#efece4' && !['glass', 'slider'].includes(s.style) ? '#b4553a' : s.leaf;
    const o: Omit<Opening, 'id' | 'offset'> = {
      kind: s.kind, style: s.style, width: s.width, height, sill: s.sill, finishes: { frame: { ...frame }, ...(leaf ? { leaf: { material: 'door-paint', color: leaf } } : {}) },
      ...(s.top ? { top: s.top } : {}), ...(s.shutters ? { shutters: true } : {}), ...(s.grid ? { grid: [...s.grid] as [number, number] } : {}), ...(s.kind === 'door' ? { hinge: 'start' as const, swing: 'right' as const } : {}),
    };
    this.edit(s.kind === 'window' ? 'add a window' : 'add a door', (x) => {
      let on: { id: string; along: number } | null = { id: g.wall, along: g.offset + s.width / 2 };
      // A door between two rooms that stand a hand apart joins them into neighbors.
      if (s.kind === 'door' && joinAcross(x, g.wall, mid, s.width / 2)) on = wallUnder(x, mid);
      return on && addOpening(x, on.id, on.along, o) ? this.wayClear(l, x) : false;
    });
    this.follow();
  }

  /** Refuses doors and windows put where furniture already stands. */
  private wayClear(was: Level, l: Level): boolean {
    if (this.loose) return true;
    for (const [id, o] of Object.entries(l.objects)) {
      if (!ITEMS[o.item]?.category) continue;
      const why = blocked(l, o.item, o, id);
      if (why && /doorway|window/.test(why) && blocked(was, o.item, o, id) !== why) { this.say(`${ITEMS[o.item]!.name} is in the way. Move it first`); return false; }
    }
    return true;
  }

  /* ——— Stairs ——— */
  private newStair(p: Vec2): Stair {
    const l = this.level;
    return { position: p, rotation: this.turn, width: 0.95, run: runFor(l)[1], finishes: {} };
  }
  /** Slides stairs up against a wall when they are near one, and turns or tightens them to suit the room. */
  private fitStair(s: Stair): Stair {
    const room = this.rooms.find((r) => contains(r.polygon, s.position));
    this.stairFits = !!room;
    if (!room) return s;
    const l = this.level;
    const treads = Math.max(3, Math.round((l.wallHeight + l.slabThickness) / 0.18)) - 1;
    const step = gridStep(this.metric());
    const attempt = (rotation: number): Stair | null => {
      const quarter = Math.abs(Math.sin(rotation)) > 0.5;
      // Room to spare along the flight, measured down both of its sides.
      const p: Vec2 = this.loose ? [...s.position] : [Math.round(s.position[0] / step) * step, Math.round(s.position[1] / step) * step];
      const [across, along] = quarter ? ([1, 0] as const) : ([0, 1] as const);
      const side = crossings(room.polygon, s.position, across);
      const hw = s.width / 2;
      if (side[1] - side[0] < s.width + 0.01) return null;
      if (p[across] - hw < side[0] + (this.loose ? 0.005 : 0.35)) p[across] = side[0] + hw + 0.005;
      else if (p[across] + hw > side[1] - (this.loose ? 0.005 : 0.35)) p[across] = side[1] - hw - 0.005;
      const ends = [-0.95, 0, 0.95].map((k) => { const q: Vec2 = [...s.position]; q[across] = p[across] + hw * k; return crossings(room.polygon, q, along); });
      let [lo, hi] = [Math.max(...ends.map((e) => e[0])), Math.min(...ends.map((e) => e[1]))];
      // Room to step on at the foot, and off at the top, where the floor above may reach further.
      const foot = Math.sign(quarter ? Math.sin(rotation) : Math.cos(rotation));
      const over = this.above?.find((r) => contains(r.polygon, p));
      const upper = over ? crossings(over.polygon, p, along) : [lo, hi];
      if (foot > 0) { hi -= LANDING; lo = Math.max(lo, upper[0]! + LANDING); } else { lo += LANDING; hi = Math.min(hi, upper[1]! - LANDING); }
      const run = Math.min(treads * 0.25, hi - lo - 0.01);
      if (run < treads * 0.2) return null;
      p[along] = Math.max(lo + run / 2 + 0.005, Math.min(hi - run / 2 - 0.005, p[along]));
      return { ...s, rotation: wrap(rotation), run, position: p };
    };

    const fit = attempt(s.rotation) ?? attempt(s.rotation + Math.PI / 2);
    this.stairFits = !!fit;
    const up = this.building.levels[this.index + 1];
    this.stairHit = fit && !this.loose ? stairsHit(l, fit) ?? (up ? stairsHit(up, fit, true) : null) : null;
    if (this.stairHit) this.stairFits = false;
    return fit ?? s;
  }
  stairFits = true;
  /** Changes the width of stairs, sliding them over when a wall is close. */
  widenStair(id: string, width: number): void {
    const s = this.level.stairs?.[id];
    if (!s) return;
    const f = this.fitStair({ ...s, width: Math.max(0.7, Math.min(2.4, width)) });
    if (!this.stairFits || Math.abs(Math.sin(f.rotation - s.rotation)) > 0.5) return this.say(this.stairHit ? `${this.stairHit} is in the way` : 'There is no room for stairs that wide');
    this.edit('stair width', (l) => { l.stairs![id] = f; });
  }
  private stairHit: string | null = null;
  private get below(): Level | null { return this.building.levels[this.index - 1] ?? null; }
  private indoors(p: Vec2): boolean {
    return this.rooms.some((r) => contains(r.polygon, p)) || Object.values(this.level.walls).some((w) => project(this.level, w, p).off <= w.thickness / 2);
  }
  /** Floor height under a spot: the room's floor, or the lawn outside the ground floor. */
  private groundAt(p: Vec2): number { return this.index === 0 && !this.indoors(p) ? -this.building.origin[1] - this.level.elevation : 0; }
  private airborne(item: string, at: PlacedObject['position'], rotation = 0): string | null {
    const mount = ITEMS[item]!.mount ?? 'floor';
    if (Object.values(this.building.elevators ?? {}).some((e) => inShaft(item, { position: at, rotation }, e))) return 'The elevator is in the way';
    if (mount === 'ceiling') { const k = this.rooms.findIndex((r) => contains(r.polygon, [at[0], at[2]])); if (k >= 0 && this.space.outdoor[k] && !covered(this.level, this.rooms[k]!, this.roomDoc(this.level, k))) return 'There is no ceiling here'; }
    if (ITEMS[item]!.dug && this.groundAt([at[0], at[2]]) === 0) return 'A pool goes in the garden';
    if (mount === 'wall' || this.indoors([at[0], at[2]])) return null;
    if (mount === 'ceiling') return 'There is no ceiling here';
    return this.index > 0 ? 'There is no floor here' : null;
  }
  private get above(): DetectedRoom[] | undefined { const l = this.building.levels[this.index + 1]; return l && detectRooms(l); }
  private placeStair(): void {
    const s = this.ghostStair;
    if (!s) return;
    if (!this.rooms.some((r) => contains(r.polygon, s.position))) return this.say('Stairs go inside a room');
    if (this.stairHit) return this.say(`${this.stairHit} is in the way`);
    if (!this.stairFits) return this.say(`This room is too small for stairs. They need about ${length(Math.round((this.level.wallHeight + this.level.slabThickness) / 0.18 - 1) * 0.2 + 2 * LANDING, this.metric())} in one direction`);
    const id = uid('s');
    const i = this.index;
    const top = i === this.building.levels.length - 1;
    this.history.edit('add stairs', (d) => { const b = d.buildings[0]!; (b.levels[i]!.stairs ??= {})[id] = s; if (top) addLevel(b); });
    this.say(top ? 'Added a floor above for the stairs to reach' : 'Stairs added');
    this.setTool('select');
    this.state.set({ picked: { kind: 'stair', id } });
  }

  /* ——— Elevators ——— */
  private newLift(p: Vec2): Elevator { return { position: p, rotation: wrap(Math.round(this.turn / (Math.PI / 2)) * (Math.PI / 2)), width: NEW[0], depth: NEW[1], finishes: {} }; }
  /** Slides an elevator up against walls it is near, and says why it can't stand there if so. */
  private fitLift(e: Elevator, self: string | null): { at: Elevator; why: string | null } {
    const step = gridStep(this.metric());
    const at: Vec2 = this.loose ? [...e.position] : [Math.round(e.position[0] / step) * step, Math.round(e.position[1] / step) * step];
    const room = this.rooms.find((r) => contains(r.polygon, e.position));
    const quarter = Math.abs(Math.sin(e.rotation)) > 0.5;
    if (room) for (const axis of [0, 1] as const) {
      const half = (axis === 0) !== quarter ? e.width / 2 : e.depth / 2;
      const [lo, hi] = crossings(room.polygon, e.position, axis);
      const near = this.loose ? 0.005 : 0.4;
      if (at[axis] - half < lo + near) at[axis] = lo + half + 0.005;
      else if (at[axis] + half > hi - near) at[axis] = hi - half - 0.005;
    }
    const fit = { ...e, position: at };
    return { at: fit, why: elevatorRefused(this.building, fit, self) };
  }
  private placeLift(): void {
    const g = this.ghostLift;
    if (!g) return;
    if (g.why) return this.say(g.why);
    const id = uid('e');
    if (!this.edit('add an elevator', (_, b) => { (b.elevators ??= {})[id] = g.at; })) return;
    this.say('Elevator added. It stops on every floor');
    this.setTool('select');
    this.state.set({ picked: { kind: 'elevator', id } });
  }
  sizeLift(id: string, size: { width?: number; depth?: number }): void {
    const e = this.building.elevators?.[id];
    if (!e) return;
    const clamp = (v: number) => Math.max(SIZES[0], Math.min(SIZES[1], v));
    const f = this.fitLift({ ...e, width: clamp(size.width ?? e.width), depth: clamp(size.depth ?? e.depth) }, id);
    if (f.why) return this.say(f.why);
    this.edit('elevator size', (_, b) => { b.elevators![id] = f.at; });
  }

  /* ——— Furniture ——— */
  /** Finds the natural resting place for an item: on a table, against a wall, or free on the floor. */
  private settle(item: string, p: Vec2, keepY: number | null, self: string | null): { position: PlacedObject['position']; rotation: number } {
    const spec = ITEMS[item]!;
    const l = this.level;
    const [w, , d] = spec.size as [number, number, number];
    const [ox, oz] = (spec.offset ?? [0, 0]) as [number, number];
    let rotation = this.turn;
    let q: Vec2 = [...p];
    const mount = spec.mount ?? 'floor';
    if (mount === 'wall' || (!this.loose && mount === 'floor' && spec.back)) {
      // Turn the back to the nearest wall face and rest against it.
      let best: { off: number; at: Vec2; n: Vec2; free: [number, number] } | null = null;
      for (const r of this.rooms) { if (!contains(r.polygon, p) && mount !== 'wall') continue; for (const e of straight(this.edgesOf(r))) {
        const len = dist(e.from, e.to);
        if (len < Math.min(w, 0.3)) continue;
        const dir = unit(sub(e.to, e.from));
        const n: Vec2 = [-dir[1], dir[0]];
        const t = Math.max(Math.min(w / 2, len / 2), Math.min(len - Math.min(w / 2, len / 2), dot(sub(p, e.from), dir)));
        const at = add(e.from, dir, t);
        const off = dist(p, at);
        if (!best || off < best.off) best = { off, at, n, free: [w / 2 - t, len - w / 2 - t] };
      } }
      if (best && !this.loose) best.at = this.beside(best.at, best.n, item, self, best.free);
      const gap = mount === 'wall' ? 0.004 : (spec.skirting === false ? 0.004 : 0.03);
      if (best && (mount === 'wall' || best.off < d / 2 + 0.3)) {
        rotation = Math.atan2(best.n[0], best.n[1]);
        q = add(best.at, best.n, mount === 'wall' ? gap : d / 2 - oz + gap);
        if (mount === 'floor' && Math.abs(ox) > 0) q = add(q, [Math.cos(rotation), -Math.sin(rotation)], -ox);
        return { position: [q[0], mount === 'wall' ? keepY ?? spec.height ?? 1.5 : 0, q[1]], rotation: wrap(rotation) };
      }
    }
    if (mount === 'ceiling') return { position: [q[0], l.wallHeight, q[1]], rotation };
    if (!this.loose && mount === 'floor') { const step = gridStep(this.metric()) / 2; q = [Math.round(q[0] / step) * step, Math.round(q[1] / step) * step]; }
    if (!this.loose && spec.seats && !spec.back && w < 0.8) {
      // A chair faces the table it is put at.
      for (const [id, o] of Object.entries(l.objects)) {
        const s = ITEMS[o.item];
        if (!s?.top || id === self || s.size[1]! < 0.6 || (s.mount ?? 'floor') !== 'floor' || (s.back && s.category !== 'Study')) continue;
        const [x, z] = inFrame(p, [o.position[0], o.position[2]], o.rotation);
        const [ox2, oz2] = [Math.abs(x - (s.offset?.[0] ?? 0)) - s.size[0]! / 2, Math.abs(z - (s.offset?.[1] ?? 0)) - s.size[2]! / 2];
        if (Math.max(ox2, oz2) > 0.55) continue;
        rotation = this.turn + o.rotation + (oz2 > ox2 ? (z > 0 ? Math.PI : 0) : x > 0 ? -Math.PI / 2 : Math.PI / 2);
        break;
      }
    }
    // Off the edge of the house, things stand on the lawn.
    const ground = this.groundAt(q);
    let y = ground;
    if (mount === 'table') y = restOn(l, p, self, ground);
    return { position: [q[0], y, q[1]], rotation: wrap(rotation) };
  }
  /** Lines a piece up edge to edge with its neighbor on the same wall, so cabinets make one run. */
  private beside(at: Vec2, n: Vec2, item: string, self: string | null, free: [number, number]): Vec2 {
    const spec = ITEMS[item]!;
    const dir: Vec2 = [n[1], -n[0]];
    let best: { by: number; at: Vec2 } | null = null;
    for (const [id, o] of Object.entries(this.level.objects)) {
      const s = ITEMS[o.item];
      if (!s || id === self || !(s.back || s.mount === 'wall') || s.category !== spec.category) continue;
      if (Math.hypot(Math.sin(o.rotation) - n[0], Math.cos(o.rotation) - n[1]) > 0.02) continue;
      const d = sub([o.position[0], o.position[2]], at);
      if (Math.abs(dot(d, n)) > 0.7) continue;
      const reach = (s.size[0]! + spec.size[0]!) / 2;
      const t = dot(d, dir);
      for (const to of [t - reach, t + reach, ...(s.mount !== spec.mount ? [t] : [])]) {
        // Never past the end of the wall.
        if (to < free[0] - 0.005 || to > free[1] + 0.005) continue;
        if (Math.abs(to) < 0.18 && (!best || Math.abs(to) < best.by)) best = { by: Math.abs(to), at: add(at, dir, to) };
      }
    }
    return best?.at ?? at;
  }
  /** Gives one part of a piece a new finish. */
  dress(id: string, slot: string, finish: Finish): void { this.edit('change a finish', (l) => { const o = l.objects[id]; if (o) o.finishes = { ...o.finishes, [slot]: { ...finish } }; }, `${id}/${slot}`); }
  /** Changes what a sign says. */
  letter(id: string, text: string): void { this.edit('write on a sign', (l) => { const o = l.objects[id]; if (o) o.text = text; }); }
  private placeItem(again: boolean): void {
    const g = this.ghostItem;
    if (!g?.ok) return;
    if (g.why) return this.say(g.why);
    const id = uid('i');
    this.edit('place furniture', (l) => {
      const at: Vec2 = [g.position[0], g.position[2]];
      const room = this.rooms.find((r) => contains(r.polygon, at));
      const kept = room && l.rooms.find((r) => roomHas(room, r.anchor));
      if (room && kept) kept.name = nameAfter(kept.name, g.item, Object.values(l.objects).filter((o) => contains(room.polygon, [o.position[0], o.position[2]])).map((o) => o.item), l.rooms.map((r) => r.name)) ?? kept.name;
      if (kept && /^Bathroom/.test(kept.name) && JSON.stringify(kept.floor) === JSON.stringify(roomFinish().floor)) kept.floor = { ...BATH_FLOOR };
      // White fixtures need something to stand out against.
      if (room && kept && /^Bathroom/.test(kept.name)) for (const e of [...room.edges, ...room.holeEdges.flat()]) { const w = l.walls[e.wall]; if (w && JSON.stringify(w[e.side]) === JSON.stringify(PAINT)) w[e.side] = { ...BATH_PAINT }; }
      // "Bedroom 2" becomes "Bedroom" once the first one has turned into something else.
      for (const r of l.rooms) { const [, base] = /^(Bedroom|Living room|Dining room|Family room|Bathroom|Closet) \d+$/.exec(r.name) ?? []; if (base && !l.rooms.some((q) => q.name === base)) r.name = base; }
      l.objects[id] = { item: g.item, position: [...g.position], rotation: g.rotation, ...(ITEMS[g.item]?.light ? { state: { on: 1 } } : {}) };
    });
    if (again) return;
    this.dropGhost();
    this.state.set({ item: null, picked: { kind: 'object', id } });
  }

  /* ——— Keys ——— */
  private key(e: KeyboardEvent): void {
    if ((e.target as HTMLElement).closest?.('input:not([type=color]):not([type=range]),select,textarea')) return;
    if (e.key === 'Alt') { this.loose = true; e.preventDefault(); }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.code === 'KeyZ') { e.preventDefault(); return e.shiftKey ? this.redo() : this.undo(); }
    if (mod && e.code === 'KeyY') { e.preventDefault(); return this.redo(); }
    if (mod && e.code === 'KeyD') { e.preventDefault(); return this.duplicate(); }
    if (mod) return;
    if (this.chain.length) {
      const t = this.state.typed;
      if (/^[0-9.'"]$/.test(e.key) || (e.key === ' ' && t)) { e.preventDefault(); this.state.set({ typed: t + e.key }); return this.refresh(); }
      if (e.key === 'Backspace') { this.state.set({ typed: t.slice(0, -1) }); return this.refresh(); }
      if (e.key === 'Enter') { if (t) this.wallPoint(); else this.endChain(); return; }
    }
    if (e.key === 'Escape') {
      if (this.chain.length || this.drag) return this.cancel();
      if (this.ghostItem || this.hand) { this.dropGhost(); return this.state.set({ item: null, preset: null }); }
      if (this.state.tool !== 'select') return this.setTool('select');
      return this.state.set({ picked: null });
    }
    if (e.key === 'Delete' || e.key === 'Backspace') return this.remove();
    const tools: Record<string, Tool> = { KeyV: 'select', KeyW: 'wall', KeyB: 'room', KeyD: 'door', KeyN: 'window', KeyT: 'stairs', KeyE: 'elevator', KeyP: 'paint', KeyF: 'furnish' };
    if (e.code === 'KeyR') return this.rotate(e.shiftKey ? -Math.PI / 4 : Math.PI / 4);
    const tool = tools[e.code];
    if (tool) return this.setTool(tool);
    if (e.code === 'PageUp') this.setLevel(Math.min(this.building.levels.length - 1, this.index + 1));
    if (e.code === 'PageDown') this.setLevel(Math.max(0, this.index - 1));
  }

  setTilt(on: boolean): void { this.cam.wantLean = on ? 0.85 : 0; this.cam.wantYaw = on ? 0.6 : Math.round(this.cam.yaw / (Math.PI * 2)) * Math.PI * 2; this.state.set({ tilted: on }); }

  footprint(): Vec2[][] { return footprints(this.level); }
}

/** Joins room edges that run on in one line, such as either side of a T-junction. */
function straight(edges: { from: Vec2; to: Vec2 }[]): { from: Vec2; to: Vec2 }[] {
  const out: { from: Vec2; to: Vec2 }[] = [];
  const runsOn = (p: { from: Vec2; to: Vec2 }, q: { from: Vec2; to: Vec2 }) => dist(p.to, q.from) < 0.02 && dot(unit(sub(p.to, p.from)), unit(sub(q.to, q.from))) > 0.9999;
  for (const e of edges) { const last = out[out.length - 1]; if (last && runsOn(last, e)) last.to = e.to; else out.push({ from: e.from, to: e.to }); }
  if (out.length > 2 && runsOn(out[out.length - 1]!, out[0]!)) out[0]!.from = out.pop()!.from;
  return out;
}

function removeWallOnly(l: Level, id: string): void { removeWall(l, id); }

function outsideOf(l: Level): { wall: string; side: 'left' | 'right' }[] {
  const { inside } = spaces(l);
  return Object.keys(l.walls).filter((id) => !isOpen(l.walls[id]!)).flatMap((wall) => (['left', 'right'] as const).filter((side) => !inside.has(wall + side)).map((side) => ({ wall, side })));
}

/** A point in the frame of something placed with this rotation. */
export function inFrame(p: Vec2, at: Vec2, rotation: number): Vec2 {
  const [c, s] = [Math.cos(rotation), Math.sin(rotation)];
  const [x, z] = sub(p, at);
  return [x * c - z * s, x * s + z * c];
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Nearest room edges on either side of a point along one axis. */
function crossings(poly: Vec2[], p: Vec2, axis: 0 | 1): [number, number] {
  const o = axis === 0 ? 1 : 0;
  const hits: number[] = [];
  poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length]!; if (a[o] > p[o] !== b[o] > p[o]) hits.push(a[axis] + ((b[axis] - a[axis]) * (p[o] - a[o])) / (b[o] - a[o])); });
  return [Math.max(-1e9, ...hits.filter((h) => h <= p[axis])), Math.min(1e9, ...hits.filter((h) => h > p[axis]))];
}
