import { BufferGeometry, Ray, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Furnishings } from './catalog/furnishings';
import cottage from './content/cottage.json';
import emptyLot from './content/empty-lot.json';
import { inFrame, Editor } from './edit/editor';
import { joinDoors, uid } from './edit/plan';
import { useEdit } from './edit/state';
import { Engine } from './engine/engine';
import { glassMaterial } from './engine/glass';
import { isLight, type QualityName } from './engine/quality';
import { Start, Unreachable } from './engine/start';
import { Controls } from './live/controls';
import { Player } from './live/player';
import { Shade } from './live/shade';
import { Body, loadPeople } from './live/body';
import { Deeds } from './live/deeds';
import { hitBox, type Usable } from './live/things';
import { ITEMS } from './catalog/items';
import { loadLot } from './model/lot';
import { contains, interiorPoint, segmentDistance, type DetectedRoom } from './model/rooms';
import type { LotDoc, Vec2 } from './model/types';
import { Bus } from './sim/bus';
import { WorldClock } from './sim/clock';
import { draft, homes, lastHome, type HomeEntry } from './storage/homes';
import type { Settings } from './storage/settings';
import { useUi } from './ui/store';
import { Grounds } from './world/grounds';
import { HouseView } from './world/house';

/** Homes to start from. The large ones are fetched only when chosen. */
export const TEMPLATES: Record<string, { name: string; note: string; doc: () => Promise<unknown> }> = {
  villa: { name: 'Italian villa', note: 'Two floors, arches, a balcony, a fountain and a pool', doc: () => import('./content/villa.json').then((m) => m.default) },
  modern: { name: 'Modern house', note: 'Flat roofs, walls of glass, a roof terrace and a lap pool', doc: () => import('./content/modern.json').then((m) => m.default) },
  cottage: { name: 'The Cottage', note: 'A furnished one-room house to change however you like', doc: () => Promise.resolve(cottage) },
  empty: { name: 'Empty lot', note: 'Open grass, ready for your first wall', doc: () => Promise.resolve(emptyLot) },
};
const START_BUILDING = 'simulation.build';
/** Set when this computer needed the lightest picture. */
const SLOW = 'simulation.slow';

const breathe = () => new Promise<void>((r) => setTimeout(r));

/** Ties the document, the simulation, the renderer and the player together. */
export class Game {
  readonly engine: Engine;
  readonly clock = new WorldClock();
  readonly bus = new Bus();
  readonly player = new Player();
  readonly controls: Controls;
  me!: Body;
  deeds!: Deeds;
  lot!: LotDoc;
  house!: HouseView;
  editor!: Editor;
  furnishings!: Furnishings;
  private grounds!: Grounds;
  private home: { id: string; name: string } = { id: '', name: '' };
  private saving = 0;
  private stale = false;
  private edits = 0;
  private before: { hour: number; speed: number } | null = null;
  private filmTone = 1;
  private last = 0;
  private aimed: Usable | null = null;
  private fixedCamera = false;
  private stats = { frames: 0, since: 0, worst: 0, busy: false, gpu: null as number | null };
  private lastHour = -1;

  private readonly begin: Start;

  constructor(canvas: HTMLCanvasElement, private readonly query: URLSearchParams) {
    let shelf: Storage | null = null;
    try { shelf = localStorage; } catch { /* storage is blocked: every visit starts fresh */ }
    this.begin = new Start(matchMedia('(pointer: coarse)').matches, shelf);
    // A picture chosen by hand that the device could not hold must not lock the player out.
    if (this.begin.fell && useUi.getState().settings.quality !== 'auto') useUi.getState().setting({ quality: 'auto' });
    const quality = (query.get('q') as QualityName | null) ?? this.pickQuality(useUi.getState().settings.quality);
    this.engine = new Engine(canvas, quality, query.has('webgl') || (this.begin.way.webgl && !(query.has('webgpu') && !this.begin.step)));
    this.controls = new Controls(canvas);
    this.clock.hour = Number(query.get('h') ?? 9.4);
    this.clock.day = Number(query.get('day') ?? 100);
  }

  private pickQuality(choice: Settings['quality']): QualityName {
    if (choice !== 'auto') return choice;
    const { way } = this.begin;
    if (way.quality) return way.quality;
    try { return localStorage.getItem(SLOW) ? 'low' : 'medium'; } catch { return 'medium'; }
  }

  private over = false;
  /** Starts again with a lighter picture. False when this was already the lightest, or the player asked for this one. */
  private easier(why: unknown): boolean {
    if (this.over) return true;
    if (this.query.has('q') || !this.begin.down()) return false;
    this.over = true;
    console.warn('Starting again with a lighter picture', why);
    location.reload();
    return true;
  }

  /** Notices when the graphics give out, a start that hangs, or a page the browser threw away. */
  private guard(): void {
    const { begin } = this;
    begin.note(true);
    document.addEventListener('visibilitychange', () => { if (!this.over) begin.note(!document.hidden && useUi.getState().phase !== 'failed'); });
    addEventListener('pagehide', () => { if (!this.over) begin.note(false); });
    addEventListener('pageshow', (e) => { if (e.persisted) begin.note(true); });
    this.engine.renderer.onDeviceLost = (info) => {
      if (this.over || document.hidden) { if (!this.over) location.reload(); return; }
      if (this.easier(info.message)) return;
      begin.note(false);
      useUi.getState().set({ phase: 'failed', error: `The graphics stopped working. ${info.message ?? ''}` });
    };
    let last = '';
    let quiet = 0;
    const watch = setInterval(() => {
      const { phase, progress, step } = useUi.getState();
      if (phase !== 'loading') return clearInterval(watch);
      const now = `${progress}/${step}`;
      quiet = now === last && !document.hidden ? quiet + 5 : 0;
      last = now;
      if (quiet >= 120 && this.easier(`stuck at ${now}`)) clearInterval(watch);
    }, 5000);
  }

  /** A start that failed: true when another, lighter try is under way. */
  failed(e: unknown): boolean {
    if (this.over || (!(e instanceof Unreachable) && this.easier(e))) return true;
    this.begin.note(false);
    return false;
  }

  private readonly pacing = { time: 0, frames: 0, calm: 0 };
  /** Automatic quality: watches the real frame rate and gives up sharpness, then extras, until it is smooth. */
  private govern(dt: number): void {
    const p = this.pacing;
    if (useUi.getState().settings.quality !== 'auto' || useUi.getState().phase !== 'playing' || document.hidden || this.fixedCamera || this.query.has('q')) return;
    if (dt >= 0.1) { p.time = p.frames = 0; if (++p.calm < 12) return; }
    p.time += dt;
    p.frames++;
    if (p.time < 2) return;
    const fps = p.frames / p.time;
    p.time = p.frames = p.calm = 0;
    const { engine } = this;
    const was = engine.detail;
    if (fps < 50) {
      if (engine.detail > 0.62) engine.detail = Math.max(0.6, engine.detail * (fps < 30 ? 0.75 : 0.88));
      else if (!isLight(engine.quality)) { try { localStorage.setItem(SLOW, '1'); } catch { /* only for this visit then */ } engine.detail = 0.8; engine.setQuality('low'); return; }
    } else if (fps > 58.5 && engine.detail < 1 && this.engine.ambient.settled && ++this.steady > 5) { this.steady = 0; engine.detail = Math.min(1, engine.detail * 1.08); }
    if (engine.detail !== was) engine.resize();
  }
  private steady = 0;

  async start(): Promise<void> {
    this.guard();
    const ui = useUi.getState();
    const step = async (progress: number, label: string) => { performance.mark(label); ui.set({ progress, step: label }); await breathe(); };
    const { engine } = this;

    await step(0.05, 'Opening the sky');
    await engine.init();
    engine.setSun(this.clock.sun());

    await step(0.12, 'Raising the walls');
    this.lot = await this.openHome();
    this.lot.buildings.forEach(joinDoors);
    await loadPeople();
    this.me = new Body({ body: 'man', skin: '#dba27c', hair: '#5a3623', hairdo: 'swept', eyes: '#4f8f6e', top: '#3f7f8c', wears: 'tee', legs: '#3b4d6b', below: 'jeans', shoes: '#e9e4da' });
    engine.scene.add(this.me.group, this.shade.mesh);
    this.deeds = new Deeds(engine.scene, this.player);
    // The first capture after a change also draws the sun's shadows, which need the whole house.
    engine.ambient.isolate = (room) => (engine.bakeSun.shadow.needsUpdate ? () => {} : this.house.isolate(room));
    engine.materials.ambient = engine.ambient;
    engine.materials.glass = glassMaterial(engine.ambient);

    await step(0.2, 'Mixing paint and laying floors');
    await engine.materials.preload((f) => ui.set({ progress: 0.2 + f * 0.35 }));
    this.house = new HouseView(engine, this.bus);
    this.house.sync(this.lot);
    engine.ambient.setRooms(this.house.storeys, engine.quality.probeSpacing);

    await step(0.55, 'Moving the furniture in');
    this.furnishings = new Furnishings(engine, this.bus, this.player);
    this.furnishings.onDeed = (id, place, yaw) => this.deeds.begin(id, place, yaw, useUi.getState().settings.third);
    await this.furnishings.sync(this.lot, (f) => ui.set({ progress: 0.55 + f * 0.2 }));

    await step(0.75, 'Growing the garden');
    this.grounds = new Grounds(engine, this.lot);
    await this.grounds.load();

    this.editor = new Editor(engine, engine.renderer.domElement, this.lot, this.furnishings, () => useUi.getState().settings.metric);
    this.editor.history.onChange((doc) => this.changed(doc));
    this.solidify();
    this.stepIn(true);
    this.wire();

    const cam = this.query.get('cam')?.split(',').map(Number);
    if (cam) {
      this.fixedCamera = true;
      engine.camera.position.set(cam[0]!, cam[1]!, cam[2]!);
      engine.camera.lookAt(cam[3]!, cam[4]!, cam[5]!);
      if (cam[6]) { engine.camera.fov = cam[6]; engine.camera.updateProjectionMatrix(); }
    }
    if (this.query.has('lamps')) this.furnishings.setLamps(this.query.get('lamps') !== '0');
    if (this.query.has('door')) this.house.doors.forEach((d) => { d.swing.value = d.swing.target = Number(this.query.get('door')); this.house.hang(d); });

    await step(0.82, 'Letting the light in');
    if (!this.fixedCamera) this.player.apply(engine.camera);
    engine.lamps.update(engine.camera.position);
    engine.ambient.invalidate(this.query.has('fast') ? 2 : this.bounces);
    // Only the rooms in view have to be right at the start. The rest are measured while the player looks around.
    const eye = engine.camera.position;
    const near = this.house.sight.from([eye.x, eye.y, eye.z], this.house.isOpen);
    const passes = this.fixedCamera ? 4 : isLight(engine.quality) ? 1 : 2;
    const total = Math.max(1, engine.ambient.lacking(near, passes));
    // `dark` skips this wait, for timing the frames that follow.
    for (let left = this.query.has('dark') ? 0 : total; left > 0; left = engine.ambient.lacking(near, passes)) {
      engine.ambient.step(engine.rough, isLight(engine.quality) ? 12 : 32, 10, eye, near);
      ui.set({ progress: 0.84 + 0.1 * (1 - left / total) });
      await breathe();
    }
    await step(0.94, 'Opening the door');
    await engine.warm();
    performance.mark('Compiled');
    ui.set({ progress: 0.97 });
    engine.camera.updateMatrixWorld();
    this.grounds.tick(0, engine.camera.position);
    await engine.firstLook();
    this.updateFilm(10);
    await engine.firstLook();
    engine.renderer.setAnimationLoop((t) => this.frame(t));
    const straight = sessionStorage.getItem(START_BUILDING) || this.query.has('build');
    sessionStorage.removeItem(START_BUILDING);
    ui.set({ phase: this.fixedCamera || straight ? 'playing' : 'ready', hidden: this.fixedCamera, progress: 1, hour: this.clock.hour });
    if (straight) this.build();
  }

  /* ——— Homes ——— */
  private async openHome(): Promise<LotDoc> {
    const ask = this.query.get('template');
    const last = ask ? null : lastHome.get();
    const stored = last ? await homes.load(last).catch(() => null) : null;
    const left = last ? draft.take(last) : null;
    const found = left && (!stored || left.changed > stored.changed) ? left : stored;
    if (found && found === left) await homes.save(left).catch(() => {});
    if (found) {
      try {
        const doc = loadLot(found.doc);
        this.home = { id: found.id, name: found.name };
        this.written = found.changed;
        useUi.getState().set({ home: found.name });
        return doc;
      } catch (e) { console.error('That home could not be opened', e); setTimeout(() => this.editor.say(`"${found.name}" could not be opened. It is still kept in My homes`), 4000); }
    }
    const t = TEMPLATES[ask ?? 'cottage'] ?? TEMPLATES.cottage!;
    this.home = { id: uid('home'), name: t.name };
    useUi.getState().set({ home: t.name });
    return loadLot(await t.doc());
  }

  /** When this tab last wrote the open home. */
  private written = 0;
  /** Saves the open home. False when the browser refused. */
  private async save(): Promise<boolean> {
    clearTimeout(this.saving);
    this.saving = 0;
    try {
      // Another tab saved this home since: keep both rather than write over it.
      const there = this.written ? await homes.load(this.home.id) : null;
      if (there && there.changed > this.written) {
        this.home = { id: uid('home'), name: `${this.home.name} (copy)` };
        useUi.getState().set({ home: this.home.name });
        this.editor.say(`This home was changed in another tab. Yours is now "${this.home.name}"`);
      }
      const entry: HomeEntry = { ...this.home, changed: Date.now(), doc: this.lot };
      await homes.save(entry);
      this.written = entry.changed;
      lastHome.set(entry.id);
      if (!this.saving) useEdit.getState().set({ saved: 'saved' });
      return true;
    } catch (e) { console.error(e); useEdit.getState().set({ saved: 'failed' }); return false; }
  }
  private saveSoon(): void {
    clearTimeout(this.saving);
    useEdit.getState().set({ saved: 'saving' });
    this.saving = window.setTimeout(() => void this.save(), 600);
  }
  rename(name: string): void { this.home.name = name; this.lot = { ...this.lot }; useUi.getState().set({ home: name }); this.saveSoon(); }
  get homeId(): string { return this.home.id; }

  /** Puts the open home away safely and loads another. */
  private async putAway(): Promise<boolean> {
    const kept = (!this.saving && useEdit.getState().saved !== 'failed') || (await this.save());
    if (!kept) this.editor.say('This home could not be saved, so it stays open. Free some browser storage and try again');
    return kept;
  }
  async visit(id: string): Promise<void> { if (!(await this.putAway())) return; lastHome.set(id); this.reload(); }
  async startNew(template: string): Promise<void> {
    if (!(await this.putAway())) return;
    const t = TEMPLATES[template]!;
    const names = new Set((await homes.list()).map((h) => h.name));
    let name = template === 'empty' ? 'New home' : t.name;
    for (let i = 2; names.has(name); i++) name = `${template === 'empty' ? 'New home' : t.name} ${i}`;
    const entry: HomeEntry = { id: uid('home'), name, changed: Date.now(), doc: loadLot(await t.doc()) };
    await homes.save(entry);
    lastHome.set(entry.id);
    this.reload();
  }
  private reload(): void { sessionStorage.setItem(START_BUILDING, '1'); location.reload(); }

  /* ——— Building ——— */
  /** The document changed: redraw only what is different. */
  private changed(doc: LotDoc): void {
    this.lot = doc;
    this.stale = true;
    this.edits++;
    const e = this.engine;
    if (this.house.sync(doc)) {
      e.ambient.setRooms(this.house.storeys, e.quality.probeSpacing);
      this.grounds.sync(doc);
      e.lamps.refreshShadows();
    }
    void this.furnishings.sync(doc);
    this.saveSoon();
  }

  itemName(id: string): string { return ITEMS[id]?.name ?? 'Item'; }
  get building(): boolean { return useEdit.getState().on; }

  /** Lifts off the roof and hands over the plan. */
  build(): void {
    if (this.building || this.fixedCamera) return;
    const { clock, engine, player } = this;
    this.controls.free();
    player.stand();
    this.deeds.clear();
    this.before = { hour: clock.hour, speed: clock.speed };
    clock.speed = 0;
    // Plans are easiest to read by daylight.
    if (clock.hour < 8.5 || clock.hour > 16) clock.hour = 10.5;
    const at = this.house.storeys.findIndex((s) => player.feet.y + 0.5 > s.y0 && player.feet.y + 0.5 < s.y1);
    useEdit.getState().set({ on: true, level: Math.max(0, at), picked: null, tool: this.editor.rooms.length ? 'select' : 'room', tilted: false });
    useUi.getState().set({ prompt: '', panel: 'none', hidden: false });
    this.editor.cam.lean = this.editor.cam.wantLean = this.editor.cam.yaw = this.editor.cam.wantYaw = 0;
    this.editor.frame();
    engine.ambient.open.value = 1;
    this.grounds.setPlanView(true);
    this.cut();
  }

  private shownLevel = -1;
  private cut(): void {
    const level = useEdit.getState().level;
    this.shownLevel = level;
    this.house.setCut(level);
    this.furnishings.setCut(level);
  }

  /** Puts the roof back and steps inside. */
  walk(): void {
    if (!this.building) return;
    const { engine, clock, editor } = this;
    const picked = editor.state.picked;
    editor.setTool('select');
    const spot = picked?.kind === 'room' ? editor.rooms[picked.id] : undefined;
    useEdit.getState().set({ on: false, picked: null });
    this.shownLevel = -1;
    this.house.setCut(null);
    this.furnishings.setCut(null);
    this.grounds.setPlanView(false);
    engine.ambient.open.value = 0;
    if (this.before) { clock.hour = this.before.hour; clock.speed = this.before.speed; useUi.getState().set({ hour: clock.hour }); }
    const cam = engine.camera;
    cam.fov = useUi.getState().settings.fov;
    cam.near = 0.06;
    cam.far = 900;
    cam.updateProjectionMatrix();
    if (this.stale) {
      this.stale = false;
      this.solidify();
      engine.bakeSun.shadow.needsUpdate = true;
      engine.ambient.invalidate(this.bounces);
    }
    engine.lamps.refreshShadows();
    this.stepIn(false, spot);
    this.controls.active = true;
    if (!useUi.getState().touch) this.controls.lock();
  }

  private sightKey = '';
  private turn = 0;
  private readonly looked = new Vector3(1e9, 0, 0);
  /** Leaves out furniture and doors nobody can see from here. */
  private see(): void {
    const { engine, house, furnishings } = this;
    if (this.building) {
      if (this.sightKey !== 'plan') { this.sightKey = 'plan'; house.show(null); furnishings.apart(); }
      return;
    }
    const eye = engine.camera.position;
    const at = engine.lamps.casting.map((p) => house.sight.roomAt([p.x, p.y, p.z]));
    const key = `${house.doors.map((d) => +(d.swing.value > 0.01)).join('')}/${at.join()}/${this.edits}/${furnishings.version}`;
    if (key === this.sightKey && eye.distanceToSquared(this.looked) < 0.01) return;
    const moved = this.sightKey !== key;
    this.sightKey = key;
    this.looked.copy(eye);
    const seen = house.sight.from([eye.x, eye.y, eye.z], house.isOpen);
    this.inSight = new Set(seen);
    for (const r of at) seen.add(r);
    house.show(seen, eye);
    furnishings.show(eye, seen, (p) => house.sight.roomAt([p.x, p.y, p.z]), house.sight.roomAt([eye.x, eye.y, eye.z]) >= 0);
    if (moved && engine.lamps.burning) engine.lamps.refreshShadows();
  }

  /** How many times light is followed from wall to wall. After the second time the difference is hard to see. */
  private get bounces(): number { return isLight(this.engine.quality) ? 2 : 3; }
  private readonly litBy = new Vector3();
  private litWith = 0;
  /** Bounced light is measured again once the sun has moved enough to matter, not at every small step. */
  private sunMoved(): void {
    const { engine, clock } = this;
    const total = engine.sky.light.total[1];
    const turned = this.litBy.angleTo(engine.sunFrom) > 0.045 || Math.abs(total - this.litWith) > 0.12 * Math.max(total, this.litWith);
    if (clock.speed && !turned) return;
    this.litBy.copy(engine.sunFrom);
    this.litWith = total;
    engine.ambient.invalidate(clock.speed ? 1 : this.bounces);
  }

  private pace = 4;
  private inSight = new Set<number>();
  /** Measures light a little every frame, never so much that walking stutters: rooms in sight first, the rest in the background. */
  private relight(dt: number): void {
    const { engine } = this;
    const most = engine.quality.probeBudget;
    const here = engine.ambient.lacking(this.inSight, 99) > 0;
    // Nobody is waiting for the other rooms.
    if (!here && dt > 0.021 && !this.query.has('fast')) { if (this.turn) return; this.pace = 1; }
    const start = performance.now();
    engine.ambient.step(engine.rough, this.query.has('fast') ? most : Math.max(1, Math.round(here ? this.pace : this.pace / 2)), dt, engine.camera.position, here ? this.inSight : undefined);
    const spent = performance.now() - start;
    if (spent > 4 || dt > 0.024) this.pace = Math.max(1, this.pace * 0.85);
    else if (spent < 3) this.pace = Math.min(most, this.pace * 1.05 + 0.02);
  }

  private solidify(): void {
    const parts = [...this.house.colliders(), ...this.furnishings.colliders(), ...this.grounds.colliders()]
      .map((g) => { const c = (g.index ? g.toNonIndexed() : g.clone()) as BufferGeometry; for (const k of Object.keys(c.attributes)) if (k !== 'position') c.deleteAttribute(k); return c; });
    this.player.setWorld(mergeGeometries(parts));
    parts.forEach((p) => p.dispose());
    this.player.boxes = this.house.doors.flatMap((d) => d.leaves.map((l) => ({ matrix: l.group.matrixWorld, center: l.usable.box.center, size: l.usable.box.size, solid: () => d.swing.value < 0.04 && d.swing.target === 0 })));
  }

  /** Stands the player somewhere sensible: the chosen room, the middle of the view, or the front lawn. */
  private stepIn(first: boolean, chosen?: DetectedRoom): void {
    const { editor, player } = this;
    if (first && this.lot.id === 'lot-01') return player.place(1.15, 1.35, 0.72, 0.6);
    const rooms = editor.rooms;
    const look = editor.toPlan([editor.cam.target.x, editor.cam.target.z]);
    const room = chosen ?? rooms.find((r) => contains(r.polygon, look)) ?? [...rooms].sort((a, b) => Math.hypot(a.center[0] - look[0], a.center[1] - look[1]) - Math.hypot(b.center[0] - look[0], b.center[1] - look[1]))[0];
    if (!room) return player.place(0, 9, 0, 1);
    const level = editor.level;
    const free = (p: Vec2) => {
      if (!contains(room.polygon, p) || room.holes.some((h) => contains(h, p))) return -1;
      let gap = Math.min(...[room.polygon, ...room.holes].flatMap((l) => l.map((a, i) => segmentDistance(p, a, l[(i + 1) % l.length]!))));
      for (const o of Object.values(level.objects)) {
        const spec = ITEMS[o.item];
        if (!spec?.solid) continue;
        const [x, z] = inFrame(p, [o.position[0], o.position[2]], o.rotation);
        gap = Math.min(gap, Math.hypot(Math.max(0, Math.abs(x) - spec.size[0]! / 2), Math.max(0, Math.abs(z) - spec.size[2]! / 2)));
      }
      for (const s of Object.values(level.stairs ?? {})) { const [x, z] = inFrame(p, s.position, s.rotation); gap = Math.min(gap, Math.hypot(Math.max(0, Math.abs(x) - s.width / 2), Math.max(0, Math.abs(z) - s.run / 2))); }
      return gap;
    };
    const xs = room.polygon.map((p) => p[0]);
    const zs = room.polygon.map((p) => p[1]);
    let at: Vec2 = interiorPoint(room);
    let best = -1;
    // Near a corner with space around it, so the first look takes in the whole room.
    for (let x = Math.min(...xs) + 0.2; x < Math.max(...xs); x += 0.3) for (let z = Math.min(...zs) + 0.2; z < Math.max(...zs); z += 0.3) {
      const gap = free([x, z]);
      if (gap < 0.4) continue;
      const score = Math.min(gap, 0.7) * 3 + Math.hypot(x - room.center[0], z - room.center[1]) * 0.5;
      if (score > best) { best = score; at = [x, z]; }
    }
    const [wx, wz] = editor.toWorld(at);
    const [cx, cz] = editor.toWorld(room.center);
    player.flying = false;
    player.place(wx, wz, Math.hypot(cx - wx, cz - wz) > 0.2 ? Math.atan2(wx - cx, wz - cz) : 0, editor.floor + 0.3);
    player.pitch = -0.06;
  }

  private wire(): void {
    const { controls, player } = this;
    const ui = useUi.getState();
    controls.onLook = (dx, dy) => player.look(dx, dy);
    controls.onZoom = (steps) => {
      if (this.building || useUi.getState().phase !== 'playing') return;
      const { settings, setting } = useUi.getState();
      if (!settings.third) { if (steps > 0) { this.back = 1.2; setting({ third: true }); } return; }
      this.back = Math.min(7, this.back * (steps > 0 ? 1.18 : 0.85));
      if (this.back < 1) { this.back = 2.7; setting({ third: false }); }
    };
    controls.onLock = (locked) => ui.set({ locked });
    controls.onPress = (a) => {
      if (useUi.getState().phase !== 'playing') return;
      if (this.building) { if (a === 'overlay') ui.set({ overlay: !useUi.getState().overlay }); return; }
      // After this key press is over, or the editor would take it as its own shortcut too.
      if (a === 'build') setTimeout(() => this.build());
      if (a === 'use') this.use();
      if (a === 'view') this.toggleView();
      if (a === 'fly') player.flying = !player.flying;
      if (a === 'overlay') ui.set({ overlay: !useUi.getState().overlay });
      if (a === 'hide') ui.set({ hidden: !useUi.getState().hidden });
    };
    addEventListener('resize', () => this.engine.resize());
    const apply = (s: Settings) => {
      player.eyeHeight = s.eyeHeight;
      player.headBob = s.headBob;
      controls.sensitivity = s.sensitivity;
      this.engine.exposureBias = s.brightness;
      if (!this.fixedCamera && !this.building && this.engine.camera.fov !== s.fov) { this.engine.camera.fov = s.fov; this.engine.camera.updateProjectionMatrix(); }
    };
    apply(ui.settings);
    addEventListener('visibilitychange', () => { if (document.hidden && this.saving) void this.save(); });
    addEventListener('pagehide', () => { if (useEdit.getState().saved === 'saving') { draft.keep({ ...this.home, changed: Date.now(), doc: this.lot }); lastHome.set(this.home.id); } });
    let quality = ui.settings.quality;
    useUi.subscribe((s) => {
      apply(s.settings);
      if (s.settings.quality !== quality) {
        quality = s.settings.quality;
        this.engine.setQuality(this.pickQuality(quality));
      }
    });
  }

  /* Commands from the interface. */
  play(): void {
    useUi.getState().set({ phase: 'playing' });
    if (!useUi.getState().touch) this.controls.lock();
  }
  setHour(h: number): void { this.clock.hour = h; useUi.getState().set({ hour: h }); }
  setSpeed(s: number): void { this.clock.speed = s; useUi.getState().set({ speed: s }); }
  use(): void {
    if (this.player.rest) this.player.stand();
    else if (this.aimed) this.aimed.use('player');
    else this.deeds.eat();
  }

  /** How far the camera hangs back in third person. */
  private back = 2.7;
  /** Doors open for whoever walks up, and close behind them. */
  private greet(): void {
    const p = this.player;
    const on = useUi.getState().settings.autoDoors && !this.building && !p.flying;
    for (const d of this.house.doors) {
      const [dx, dz] = [d.mid.x - p.feet.x, d.mid.z - p.feet.z];
      const gap = Math.abs(d.mid.y - 1 - p.feet.y) > 1.3 ? Infinity : Math.hypot(dx, dz);
      if (on && !d.swing.target && gap < 1.5 && dx * p.velocity.x + dz * p.velocity.z > gap * 0.9) { d.auto = true; d.swing.target = 1; }
      else if (d.auto && d.swing.target && (gap > 2.1 || !on)) d.swing.target = 0;
    }
  }
  /** Settings from outside the panels, such as the play-through. */
  set(change: Partial<Settings>): void { useUi.getState().setting(change); }
  toggleView(): void { const { settings, setting } = useUi.getState(); setting({ third: !settings.third }); }

  private readonly shade = new Shade();
  private inSun = false;
  private sunLook = 0;
  private wearBody(dt: number): void {
    const { me, player } = this;
    me.visible = !this.building && player.outside;
    this.shade.mesh.visible = me.visible && !player.rest;
    if (!me.visible) return;
    // On light settings the simpler figure takes over a few steps from the camera, where the difference cannot be seen.
    me.far = isLight(this.engine.quality) && this.engine.camera.position.distanceTo(player.feet) > 3.2;
    me.act = player.rest ? player.rest.act ?? (player.rest.pitch > 0.2 ? 'lie' : 'sit') : 'none';
    const at = player.rest ? player.rest.position : player.feet;
    me.update(dt, player.rest ? 0 : Math.hypot(player.velocity.x, player.velocity.z), !player.grounded);
    me.stand(at.x, player.rest ? (me.act === 'bathe' ? at.y : player.rest.floor ?? at.y) : player.ground, at.z, player.rest ? player.rest.yaw : player.facing);
    const sun = this.engine.sunFrom;
    // Whether the sun reaches the body changes slowly enough to ask a few times a second.
    if ((this.sunLook -= dt) < 0) { this.sunLook = 0.12; this.inSun = sun.y > 0.06 && player.clear(new Vector3(at.x, at.y + 1.1, at.z), sun); }
    if (!player.rest) this.shade.lay(at.x, player.ground, at.z, sun, this.inSun ? 1 : 0, dt);
  }

  /** Things that work from across a room do so from the front, and not through its walls. */
  private reaches(u: Usable): boolean {
    const { eyes } = this.player;
    return eyes.clone().applyMatrix4(u.box.matrix.clone().invert()).z > u.box.center[2] && this.player.sees(eyes, new Vector3(...u.box.center).applyMatrix4(u.box.matrix));
  }
  private readonly ray = new Ray();
  private aim(): void {
    const { camera } = this.engine;
    const ray = this.ray;
    ray.origin.copy(this.player.eyes);
    camera.getWorldDirection(ray.direction);
    let best: { u: Usable; d: number } | null = null;
    for (const list of [this.house.usables, this.furnishings.usables]) for (const u of list) {
      // Most things are far out of reach; a quick look at where they stand saves the exact test.
      const m = u.box.matrix.elements;
      const far = u.reach + Math.hypot(...u.box.center) + Math.hypot(...u.box.size) / 2;
      if ((m[12]! - ray.origin.x) ** 2 + (m[14]! - ray.origin.z) ** 2 > far * far) continue;
      const d = hitBox(ray, u.box, 0.03);
      if (d !== null && d < u.reach && (!best || d < best.d) && (u.reach < 3 || this.reaches(u))) best = { u, d };
    }
    if (!best && this.player.outside) {
      // Seen from behind there is no aiming with the eyes: whatever stands in front of the body counts.
      const { feet, facing } = this.player;
      for (const u of this.furnishings.usables) {
        const c = new Vector3(...u.box.center).applyMatrix4(u.box.matrix);
        const [dx, dz] = [c.x - feet.x, c.z - feet.z];
        const gap = Math.hypot(dx, dz);
        if (gap > Math.min(u.reach, 4) * 0.85 || Math.abs(c.y - feet.y - 0.8) > 1.3 || (gap > 0.4 && (-Math.sin(facing) * dx - Math.cos(facing) * dz) / gap < 0.35)) continue;
        if ((!best || gap < best.d) && (u.reach < 3 || this.reaches(u))) best = { u, d: gap };
      }
    }
    // With a meal in hand, only what is close by comes before eating it.
    if (best && best.d > 1.7 && best.u.reach > 3 && this.deeds.hungry) best = null;
    this.aimed = best?.u ?? null;
    const prompt = this.player.rest ? this.deeds.prompt(true) ?? 'Get up' : this.aimed?.prompt() ?? this.deeds.prompt(false) ?? '';
    if (prompt !== useUi.getState().prompt) useUi.getState().set({ prompt });
  }

  /** How strong the window film needs to be for the light right now. */
  private updateFilm(dt: number): void {
    const p = this.engine.camera.position;
    const room = this.building ? undefined : this.engine.ambient.rooms[this.engine.ambient.roomIndexAt(p.x, p.y, p.z)]?.room;
    let want = 1;
    this.engine.indoors = !!room;
    // After dark, light that bounced off every wall would drown the pools the lamps make.
    this.engine.ambient.indoorGain.value = 0.4 + 0.6 * Math.min(1, this.engine.sky.light.total[1] / 3);
    // A lamplit room is about 0.32 bright; from the dark outside it should glow, not burn out.
    if (!room && !this.building) want = Math.min(1, 2.6 / Math.max(1e-3, this.engine.exposure.value * 0.32));
    this.house.film.glow.value = room ? 0 : Math.min(1, (1 - this.filmTone) * 1.2);
    if (room) {
      const out = (this.engine.sky.light.total[1] * 0.2) / Math.PI;
      want = Math.max(0.05, Math.min(1, (this.engine.seenLight * 9) / Math.max(out, 1e-5)));
      for (const o of this.house.portals) {
        const door = o.door ? this.house.doors.find((d) => d.key === o.door) : null;
        if (!door || door.swing.value < 0.3) continue;
        const d = Math.hypot(p.x - o.center[0], p.z - o.center[2]);
        const near = Math.max(0, Math.min(1, (1.6 - d) / 1.3));
        want = want ** (1 - near);
      }
    }
    this.filmTone += (want - this.filmTone) * (1 - Math.exp(-dt * 3));
    this.house.film.tone.value = this.filmTone;
    const name = room?.name ?? '';
    if (useUi.getState().room !== name) useUi.getState().set({ room: name });
  }

  /** The plan overlay redraws in step with the picture. */
  onFrame: () => void = () => {};

  frame(now: number): void {
    const dt = Math.min(0.1, this.last ? (now - this.last) / 1000 : 0.016);
    this.last = now;
    const { engine, player, clock } = this;
    const ui = useUi.getState();

    clock.tick(dt);
    if (clock.speed) {
      ui.set({ hour: clock.hour });
      if (Math.floor(clock.hour) !== this.lastHour) { this.lastHour = Math.floor(clock.hour); this.bus.emit('time:hour', { hour: this.lastHour, day: clock.day }); }
    }
    this.greet();
    if (engine.setSun(clock.sun())) this.sunMoved();
    for (const d of this.house.doors) if (d.swing.tick(dt)) { this.house.hang(d); engine.refreshSun(); if (!d.swing.moving) { if (!d.auto && d.swing.target) { const ends = this.house.sight.joins.get(d.key); engine.ambient.invalidate(2, ends && this.house.sight.near(ends)); engine.bakeSun.shadow.needsUpdate = true; } engine.lamps.refreshShadows(); if (!d.swing.target) d.auto = false; } }
    for (const p of this.furnishings.tick(dt)) engine.ambient.invalidate(2, this.house.sight.near([this.house.sight.roomAt([p.x, p.y, p.z])]));
    this.grounds.tick(dt, engine.camera.position);

    if (this.building) {
      if (this.shownLevel !== useEdit.getState().level) this.cut();
      this.editor.cam.tick(dt);
      this.editor.cam.target.y = this.editor.floor;
      this.editor.cam.apply(engine.camera);
    } else if (!this.fixedCamera) {
      if (ui.phase === 'playing') player.update(dt, this.controls.read());
      player.boom = ui.settings.third && ui.phase === 'playing' && !player.flying ? this.back : 0;
      player.apply(engine.camera, dt);
    }
    this.wearBody(dt);
    this.deeds.tick(dt, this.me);
    this.govern(dt);
    // What is in reach and in sight changes slowly; each is looked at on every third frame, never on the same one.
    this.turn = (this.turn + 1) % 3;
    if (ui.phase === 'playing' && !this.building && this.turn === 0) this.aim();
    if (this.turn === 1 || this.building || this.looked.distanceToSquared(engine.camera.position) > 0.25) this.see();
    engine.lamps.update(this.building ? this.editor.cam.target : engine.camera.position);
    this.updateFilm(dt);
    engine.camera.updateMatrixWorld();
    // Light is not measured while the roof is off.
    if (!this.building && !engine.ambient.settled) this.relight(dt);

    const time = ui.overlay && engine.timer && !this.stats.busy;
    if (time) engine.timer!.begin();
    if (this.fixedCamera) engine.settleExposure();
    engine.render(dt);
    this.onFrame();
    if (time) {
      this.stats.busy = true;
      void engine.timer!.end().then((r) => { this.stats.gpu = r?.delta ?? null; this.stats.busy = false; }, () => (this.stats.busy = false));
    }
    this.report(now, dt);
    (window as unknown as { __frames: number }).__frames = ((window as unknown as { __frames?: number }).__frames ?? 0) + 1;
  }

  private report(now: number, dt: number): void {
    const s = this.stats;
    s.frames++;
    s.worst = Math.max(s.worst, dt * 1000);
    if (now - s.since < 500) return;
    const span = now - s.since;
    const { engine } = this;
    const info = engine.renderer.info;
    if (useUi.getState().overlay) {
      const p = engine.camera.position;
      const c = engine.renderer.domElement;
      useUi.getState().set({ stats: {
        fps: (s.frames * 1000) / span, ms: s.worst, gpu: s.gpu, calls: info.render.drawCalls, triangles: info.render.triangles,
        geometries: info.memory.geometries, textures: info.memory.textures, memory: (info.memory as unknown as { total: number }).total / 1048576,
        backend: engine.backend, quality: engine.quality.name, pixels: `${c.width} × ${c.height}`,
        light: engine.ambient.settled ? 'settled' : 'updating', position: `${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}`,
      } });
    }
    s.frames = 0; s.worst = 0; s.since = now;
  }
}

