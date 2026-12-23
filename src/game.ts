import {
  BufferGeometry, Group, Matrix4, Mesh, PlaneGeometry, Ray, Vector3, type Material,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildBuilding, type BuiltBuilding, type Portal } from './build/building';
import { MeshSink } from './build/sink';
import { Furnishings } from './catalog/furnishings';
import cottage from './content/cottage.json';
import { Engine, showIn } from './engine/engine';
import { GlareFilm, glassMaterial } from './engine/glass';
import type { QualityName } from './engine/quality';
import { Controls } from './live/controls';
import { Player } from './live/player';
import { Eased, hitBox, type Usable } from './live/things';
import { loadLot } from './model/lot';
import type { LotDoc } from './model/types';
import { Bus } from './sim/bus';
import { WorldClock } from './sim/clock';
import type { Settings } from './storage/settings';
import { useUi } from './ui/store';
import { Grounds } from './world/grounds';

interface Door { id: string; group: Group; closed: Matrix4; angle: number; swing: Eased; usable: Usable }

const SKINS = new Set(['paint', 'siding', 'oak-floor', 'door-paint']);
const OUTSIDE = new Set(['siding', 'shingles', 'concrete', 'brass']);

const breathe = () => new Promise<void>((r) => setTimeout(r));

/** Ties the document, the simulation, the renderer and the player together. */
export class Game {
  readonly engine: Engine;
  readonly clock = new WorldClock();
  readonly bus = new Bus();
  readonly player = new Player();
  readonly controls: Controls;
  lot!: LotDoc;
  private built: BuiltBuilding[] = [];
  private doors: Door[] = [];
  private usables: Usable[] = [];
  private furnishings!: Furnishings;
  private grounds!: Grounds;
  private film = new GlareFilm();
  private filmTone = 1;
  private solid!: BufferGeometry;
  private last = 0;
  private aimed: Usable | null = null;
  private fixedCamera = false;
  private stats = { frames: 0, since: 0, worst: 0, busy: false, gpu: null as number | null };
  private lastHour = -1;

  constructor(canvas: HTMLCanvasElement, private readonly query: URLSearchParams) {
    const quality = (query.get('q') as QualityName | null) ?? this.pickQuality(useUi.getState().settings.quality);
    this.engine = new Engine(canvas, quality, query.has('webgl'));
    this.controls = new Controls(canvas);
    this.clock.hour = Number(query.get('h') ?? 9.4);
    this.clock.day = Number(query.get('day') ?? 100);
  }

  private pickQuality(choice: Settings['quality']): QualityName {
    if (choice !== 'auto') return choice;
    if (matchMedia('(pointer: coarse)').matches) return 'low';
    return 'high';
  }

  async start(): Promise<void> {
    const ui = useUi.getState();
    const step = async (progress: number, label: string) => { ui.set({ progress, step: label }); await breathe(); };
    const { engine } = this;

    await step(0.05, 'Opening the sky');
    await engine.init();
    engine.setSun(this.clock.sun());

    await step(0.12, 'Raising the walls');
    this.lot = loadLot(cottage);
    this.built = this.lot.buildings.map(buildBuilding);
    engine.materials.ambient = engine.ambient;
    engine.materials.glass = glassMaterial(engine.ambient);
    engine.ambient.setRooms(this.built.flatMap((b) => b.rooms), engine.quality.probeSpacing);

    await step(0.2, 'Mixing paint and laying floors');
    await engine.materials.preload((f) => ui.set({ progress: 0.2 + f * 0.35 }));
    for (const b of this.built) this.addBuilding(b);

    await step(0.55, 'Moving the furniture in');
    this.furnishings = new Furnishings(engine, this.bus, this.player);
    await this.furnishings.load(this.lot, (f) => ui.set({ progress: 0.55 + f * 0.2 }));
    this.usables.push(...this.furnishings.usables);

    await step(0.75, 'Growing the garden');
    this.grounds = new Grounds(engine, this.lot);
    await this.grounds.load();

    this.solid = mergeGeometries([
      ...this.built.flatMap((b) => b.collider.build().map((g) => g.geometry)),
      ...this.furnishings.colliders(),
      ...this.grounds.colliders(),
    ].map((g) => { const c = g.clone(); for (const k of Object.keys(c.attributes)) if (k !== 'position') c.deleteAttribute(k); return c; }));
    this.player.setWorld(this.solid);
    this.player.boxes = this.doors.map((d) => ({ matrix: d.group.matrixWorld, center: d.usable.box.center, size: d.usable.box.size }));
    this.player.place(1.15, 1.35, 0.72, 0.6);
    this.wire();

    const cam = this.query.get('cam')?.split(',').map(Number);
    if (cam) {
      this.fixedCamera = true;
      engine.camera.position.set(cam[0]!, cam[1]!, cam[2]!);
      engine.camera.lookAt(cam[3]!, cam[4]!, cam[5]!);
      if (cam[6]) { engine.camera.fov = cam[6]; engine.camera.updateProjectionMatrix(); }
    }
    if (this.query.has('lamps')) this.furnishings.setLamps(this.query.get('lamps') !== '0');
    if (this.query.has('door')) this.doors.forEach((d) => { d.swing.value = d.swing.target = Number(this.query.get('door')); this.hang(d); });

    await step(0.82, 'Letting the light in');
    if (!this.fixedCamera) this.player.apply(engine.camera);
    engine.ambient.invalidate(this.query.has('fast') ? 2 : 4);
    await engine.warm();
    const total = engine.ambient.remaining;
    while (!engine.ambient.settled) {
      engine.ambient.step(engine.scene, 32, 10);
      ui.set({ progress: 0.84 + 0.16 * (1 - engine.ambient.remaining / total) });
      await breathe();
    }
    engine.camera.updateMatrixWorld();
    this.grounds.tick(0, engine.camera.position);
    await engine.firstLook();
    this.updateFilm(10);
    await engine.firstLook();
    engine.renderer.setAnimationLoop((t) => this.frame(t));
    ui.set({ phase: this.fixedCamera ? 'playing' : 'ready', hidden: this.fixedCamera, progress: 1, hour: this.clock.hour });
  }

  private addBuilding(b: BuiltBuilding): void {
    const { engine } = this;
    const group = new Group();
    this.dress(group, b.sink);
    // Solid walls for shadows only: light cannot sneak between separate skins.
    const block = (to: Group, sink: MeshSink) => {
      const m = new Mesh(mergeGeometries(sink.build().map((g) => g.geometry)), engine.materials.shadowOnly());
      m.castShadow = true;
      showIn(m, 'both');
      to.add(m);
    };
    block(group, b.blocker);
    for (const part of b.doors) {
      const g = new Group();
      this.dress(g, part.sink);
      block(g, part.blocker);
      g.matrixAutoUpdate = false;
      const swing = new Eased(0, 0.75);
      const door: Door = {
        id: part.id, group: g, closed: part.matrix, angle: part.openAngle, swing,
        usable: {
          id: part.id, reach: 2.1,
          box: { matrix: g.matrixWorld, center: part.center, size: part.size },
          prompt: () => (swing.target > 0.5 ? 'Close door' : 'Open door'),
          use: (actor) => {
            swing.target = swing.target > 0.5 ? 0 : 1;
            this.bus.emit('thing:used', { id: part.id, actor, state: { open: swing.target } });
          },
        },
      };
      this.hang(door);
      this.doors.push(door);
      this.usables.push(door.usable);
      group.add(g);
    }
    for (const p of b.portals) group.add(this.filmFor(p));
    group.updateMatrixWorld(true);
    engine.scene.add(group);
  }

  private dress(group: Group, sink: MeshSink): void {
    for (const { finish, geometry } of sink.build()) {
      const glass = finish.material === 'glass';
      const m = new Mesh(geometry, this.engine.materials.get(finish) as Material);
      // Flat wall and roof skins leave shadows to the solid blocker behind them.
      m.castShadow = !glass && !SKINS.has(finish.material);
      m.receiveShadow = !glass;
      // Walls are seen from inside when light is baked; the outside skin never is.
      showIn(m, glass || OUTSIDE.has(finish.material) ? 'view' : 'both');
      if (glass) m.renderOrder = 5;
      group.add(m);
    }
  }

  private hang(d: Door): void {
    d.group.matrix.copy(d.closed).multiply(new Matrix4().makeRotationY(d.angle * d.swing.smooth));
    d.group.matrixWorldNeedsUpdate = true;
    d.group.updateMatrixWorld(true);
  }

  private filmFor(p: Portal): Mesh {
    const m = new Mesh(new PlaneGeometry(p.width, p.height), this.film.material);
    const n = new Vector3(...p.normal);
    m.position.set(...p.center).addScaledVector(n, 0.13);
    m.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), n.negate());
    showIn(m, 'view');
    m.renderOrder = 4;
    return m;
  }

  private wire(): void {
    const { controls, player } = this;
    const ui = useUi.getState();
    controls.onLook = (dx, dy) => player.look(dx, dy);
    controls.onLock = (locked) => ui.set({ locked });
    controls.onPress = (a) => {
      if (useUi.getState().phase !== 'playing') return;
      if (a === 'use') this.use();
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
      if (!this.fixedCamera && this.engine.camera.fov !== s.fov) { this.engine.camera.fov = s.fov; this.engine.camera.updateProjectionMatrix(); }
    };
    apply(ui.settings);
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
    else this.aimed?.use('player');
  }

  private aim(): void {
    const { camera } = this.engine;
    const ray = new Ray(camera.position.clone(), camera.getWorldDirection(new Vector3()));
    let best: { u: Usable; d: number } | null = null;
    for (const u of this.usables) {
      const d = hitBox(ray, u.box, 0.03);
      if (d !== null && d < u.reach && (!best || d < best.d)) best = { u, d };
    }
    this.aimed = best?.u ?? null;
    const prompt = this.player.rest ? 'Get up' : this.aimed?.prompt() ?? '';
    if (prompt !== useUi.getState().prompt) useUi.getState().set({ prompt });
  }

  /** How strong the window film needs to be for the light right now. */
  private updateFilm(dt: number): void {
    const p = this.engine.camera.position;
    const room = this.built.flatMap((b) => b.rooms).find((r) => p.x > r.min[0] && p.x < r.max[0] && p.y > r.min[1] - 0.1 && p.y < r.max[1] && p.z > r.min[2] && p.z < r.max[2]);
    let want = 1;
    this.engine.indoors = !!room;
    if (room) {
      const out = (this.engine.sky.light.total[1] * 0.2) / Math.PI;
      want = Math.max(0.05, Math.min(1, (this.engine.seenLight * 9) / Math.max(out, 1e-5)));
      for (const b of this.built) for (const o of b.portals) {
        const door = o.door ? this.doors.find((d) => d.id === o.door) : null;
        if (!door || door.swing.value < 0.3) continue;
        const d = Math.hypot(p.x - o.center[0], p.z - o.center[2]);
        const near = Math.max(0, Math.min(1, (1.6 - d) / 1.3));
        want = want ** (1 - near);
      }
    }
    this.filmTone += (want - this.filmTone) * (1 - Math.exp(-dt * 3));
    this.film.tone.value = this.filmTone;
    const name = room?.name ?? '';
    if (useUi.getState().room !== name) useUi.getState().set({ room: name });
  }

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
    if (engine.setSun(clock.sun())) engine.ambient.invalidate(clock.speed ? 1 : 3);
    for (const d of this.doors) if (d.swing.tick(dt)) { this.hang(d); if (!d.swing.moving) { engine.ambient.invalidate(2); this.furnishings.refreshShadows(); } }
    if (this.furnishings.tick(dt)) engine.ambient.invalidate(3);
    this.grounds.tick(dt, engine.camera.position);

    if (!this.fixedCamera) {
      if (ui.phase === 'playing') player.update(dt, this.controls.read());
      player.apply(engine.camera);
    }
    if (ui.phase === 'playing') this.aim();
    this.updateFilm(dt);
    engine.camera.updateMatrixWorld();
    if (!engine.ambient.settled) engine.ambient.step(engine.scene, engine.quality.probeBudget, dt);

    const time = ui.overlay && engine.timer && !this.stats.busy;
    if (time) engine.timer!.begin();
    if (this.fixedCamera) engine.settleExposure();
    engine.render(dt);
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

