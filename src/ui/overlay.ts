import { ITEMS } from '../catalog/items';
import type { Editor, Hand } from '../edit/editor';
import type { Pick } from '../edit/state';
import { length } from '../edit/units';
import { DOORWAY, footprint, fromShaft } from '../model/elevators';
import type { Level, Opening, Elevator, Stair, Vec2 } from '../model/types';
import { add, dist, leftOf, outlineWalls, sub, unit } from '../model/walls';
import { findOpening, project } from '../edit/plan';

const INK = '#23241f';
const MARK = '#2f7f6d';
const GHOST = 'rgba(47,127,109,0.28)';
const BAD = '#b5513a';

/** Draws the working lines of the plan over the picture: grid, handles, measurements and whatever is being placed. */
export class PlanOverlay {
  private readonly c: CanvasRenderingContext2D;
  constructor(private readonly canvas: HTMLCanvasElement, private readonly editor: Editor, private readonly metric: () => boolean) {
    this.c = canvas.getContext('2d')!;
  }

  private path(points: Vec2[], height: number, close = false): void {
    const { c } = this;
    c.beginPath();
    points.forEach((p, i) => { const [x, y] = this.editor.screen(p, height); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
    if (close) c.closePath();
  }
  private line(points: Vec2[], height: number, color: string, width = 1.5, dash: number[] = []): void {
    const { c } = this;
    this.path(points, height);
    c.setLineDash(dash);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
    c.setLineDash([]);
  }
  private area(points: Vec2[], height: number, fill: string, stroke?: string, width = 1.5): void {
    const { c } = this;
    this.path(points, height, true);
    c.fillStyle = fill;
    c.fill();
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
  }

  /** A measurement or name on a small plate, turned to follow its line but never upside down. */
  private tag(text: string, x: number, y: number, angle = 0, color = INK, plate = 'rgba(250,247,240,0.94)', size = 12.5): void {
    const { c } = this;
    if (angle > Math.PI / 2 + 0.01) angle -= Math.PI;
    if (angle < -Math.PI / 2 + 0.01) angle += Math.PI;
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.font = `600 ${size}px 'Figtree Variable', system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const w = c.measureText(text).width + 12;
    if (plate) { c.fillStyle = plate; c.beginPath(); c.roundRect(-w / 2, -size * 0.78, w, size * 1.56, 5); c.fill(); }
    c.fillStyle = color;
    c.fillText(text, 0, 0.5);
    c.restore();
  }
  private measure(a: Vec2, b: Vec2, off = 0, color = INK): void {
    const len = dist(a, b);
    if (len < 0.05) return;
    const n = leftOf(unit(sub(b, a)));
    const [p, q] = [this.editor.screen(add(a, n, off)), this.editor.screen(add(b, n, off))];
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 30) return;
    if (off) this.line([add(a, n, off), add(b, n, off)], this.editor.top, 'rgba(35,36,31,0.45)', 1);
    this.tag(length(len, this.metric()), (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, Math.atan2(q[1] - p[1], q[0] - p[0]), color);
  }
  private dot(p: Vec2, r: number, fill: string, stroke = '#fff'): void {
    const { c } = this;
    const [x, y] = this.editor.screen(p);
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = fill;
    c.fill();
    c.strokeStyle = stroke;
    c.lineWidth = 2;
    c.stroke();
  }

  clear(): void { this.c.clearRect(0, 0, this.canvas.width, this.canvas.height); }

  draw(): void {
    const { c, canvas, editor: e } = this;
    const k = Math.min(devicePixelRatio, 2);
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) { canvas.width = Math.round(w * k); canvas.height = Math.round(h * k); }
    c.setTransform(k, 0, 0, k, 0, 0);
    c.clearRect(0, 0, w, h);
    c.lineJoin = 'round';
    c.lineCap = 'round';
    const s = e.state;
    const l = e.level;
    if (e.cam.lean < 0.02) this.grid(w, h);
    if (s.level > 0) for (const o of Object.values(outlineWalls(e.building.levels[s.level - 1]!))) this.line([o.a, o.b], e.floor, 'rgba(35,36,31,0.35)', 1, [5, 4]);
    for (const [, wall] of Object.entries(l.walls)) for (const o of wall.openings) if (o.kind === 'door') this.swing(l, wall.a, wall.b, o, 'rgba(35,36,31,0.5)');
    for (const st of Object.values(l.stairs ?? {})) this.stair(st, 'rgba(35,36,31,0.55)');
    for (const [id, x] of Object.entries(e.building.elevators ?? {})) if (e.drag?.kind !== 'elevator' || e.drag.id !== id) this.shaft(x, 'rgba(35,36,31,0.6)');
    if (s.tool !== 'furnish' && !e.drag && s.tool !== 'wall' && (e.hand?.into ?? null) === null) this.names();
    if (e.hover && !e.drag) this.outline(e.hover, false);
    if (s.picked) this.outline(s.picked, true);
    this.drafts();
  }

  private grid(w: number, h: number): void {
    const { editor: e, c } = this;
    let step = this.metric() ? 1 : 0.3048;
    while (step * e.meterPx < 13) step *= this.metric() ? 5 : 10 / (step > 1 ? 2 : 1);
    const at = (x: number, y: number) => { const p = e.cam.ground(e.engine.camera, w, h, x, y, e.floor); return p && e.toPlan(p); };
    const [a, b] = [at(0, 0), at(w, h)];
    if (!a || !b) return;
    c.lineWidth = 1;
    const every = this.metric() ? 5 : 10;
    for (const axis of [0, 1] as const) {
      const o = axis === 0 ? 1 : 0;
      const [lo, hi] = [Math.min(a[axis], b[axis]), Math.max(a[axis], b[axis])];
      for (let i = Math.ceil(lo / step); i * step < hi; i++) {
        const p: Vec2 = [0, 0];
        const q: Vec2 = [0, 0];
        p[axis] = q[axis] = i * step;
        p[o] = a[o];
        q[o] = b[o];
        this.line([p, q], e.floor, i % every ? 'rgba(255,255,255,0.13)' : 'rgba(255,255,255,0.3)', 1);
      }
    }
  }

  private names(): void {
    const { editor: e } = this;
    e.rooms.forEach((r, i) => {
      const doc = e.roomDoc(e.level, i);
      const xs = r.polygon.map((p) => p[0]);
      const wide = (Math.max(...xs) - Math.min(...xs)) * e.meterPx;
      if (!doc || wide < 70) return;
      const [x, y] = e.screen(r.center, e.floor);
      this.tag(doc.name, x, y - 9, 0, INK, 'rgba(250,247,240,0.8)', 13);
      const ft = this.metric() ? `${r.area.toFixed(1)} m²` : `${Math.round(r.area / 0.09290304)} sq ft`;
      this.tag(ft, x, y + 11, 0, '#5d5a50', 'rgba(250,247,240,0.8)', 11.5);
    });
  }

  private frame(l: Level, a: string, b: string) { const [p, q] = [l.nodes[a]!, l.nodes[b]!]; const d = unit(sub(q, p)); return { p, d, n: leftOf(d) }; }

  private swing(l: Level, a: string, b: string, o: Opening, color: string): void {
    const { p, d, n } = this.frame(l, a, b);
    const s = o.swing === 'left' ? 1 : -1;
    const leaf = (at: number, dir: number, len: number) => {
      const hinge = add(p, d, at);
      const arc: Vec2[] = [];
      for (let i = 0; i <= 14; i++) { const t = (i / 14) * (Math.PI / 2); arc.push(add(add(hinge, d, dir * Math.cos(t) * len), n, s * Math.sin(t) * len)); }
      this.line(arc, this.editor.top, color, 1);
      this.line([hinge, arc[14]!], this.editor.top, color, 2);
    };
    if (o.width > 1.3) { leaf(o.offset, 1, o.width / 2); leaf(o.offset + o.width, -1, o.width / 2); } else if (o.hinge === 'end') leaf(o.offset + o.width, -1, o.width); else leaf(o.offset, 1, o.width);
  }

  private bar(l: Level, a: string, b: string, from: number, width: number, half: number, fill: string, stroke: string): void {
    const { p, d, n } = this.frame(l, a, b);
    const [s, t] = [add(p, d, from), add(p, d, from + width)];
    this.area([add(s, n, half), add(t, n, half), add(t, n, -half), add(s, n, -half)], this.editor.top, fill, stroke, 2);
  }

  private stair(s: Stair, color: string): void {
    const [cos, sin] = [Math.cos(s.rotation), Math.sin(s.rotation)];
    const at = (x: number, z: number): Vec2 => [s.position[0] + x * cos + z * sin, s.position[1] - x * sin + z * cos];
    const [hw, hr] = [s.width / 2, s.run / 2];
    this.path([at(-hw, -hr), at(hw, -hr), at(hw, hr), at(-hw, hr)], this.editor.floor, true);
    this.c.strokeStyle = color;
    this.c.lineWidth = 1.5;
    this.c.stroke();
    this.line([at(0, hr - 0.1), at(0, -hr + 0.15)], this.editor.floor, color, 1.5);
    this.line([at(-0.14, -hr + 0.32), at(0, -hr + 0.14), at(0.14, -hr + 0.32)], this.editor.floor, color, 1.5);
  }

  /** An elevator: its shaft, a cross, and a bar where the doors are. */
  private shaft(x: Elevator, color: string): void {
    const [a, b, c, d] = footprint(x) as [Vec2, Vec2, Vec2, Vec2];
    this.path([a, b, c, d], this.editor.floor, true);
    this.c.strokeStyle = color;
    this.c.lineWidth = 2;
    this.c.stroke();
    this.line([a, c], this.editor.floor, color, 1);
    this.line([b, d], this.editor.floor, color, 1);
    this.line([fromShaft(x, -DOORWAY[0] / 2, x.depth / 2), fromShaft(x, DOORWAY[0] / 2, x.depth / 2)], this.editor.floor, color, 6);
  }

  private box(item: string, position: readonly number[], rotation: number, params?: Record<string, number>): Vec2[] {
    const spec = ITEMS[item]!;
    const [w, , d] = spec.size as [number, number, number];
    const [ox, oz] = (spec.offset ?? [0, 0]) as [number, number];
    const [cos, sin] = [Math.cos(rotation), Math.sin(rotation)];
    const hw = (params?.width ?? w) / 2 + 0.03;
    const hd = Math.max(d, 0.05) / 2 + 0.03;
    return ([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] as Vec2[]).map(([x, z]) => { const [a, b] = [x + ox, z + oz]; return [position[0]! + a * cos + b * sin, position[2]! - a * sin + b * cos]; });
  }

  private outline(p: Pick, picked: boolean): void {
    const { editor: e } = this;
    const l = e.level;
    const fill = picked ? 'rgba(47,127,109,0.3)' : 'rgba(255,255,255,0.28)';
    const stroke = picked ? MARK : 'rgba(255,255,255,0.95)';
    if (p.kind === 'wall') {
      const w = l.walls[p.id];
      if (!w) return;
      const len = dist(l.nodes[w.a]!, l.nodes[w.b]!);
      this.bar(l, w.a, w.b, 0, len, w.thickness / 2 + 0.01, fill, stroke);
      if (!picked) {
        // Which face the paint will land on.
        const { p: q, d, n } = this.frame(l, w.a, w.b);
        const o = (p.side === 'left' ? 1 : -1) * (w.thickness / 2 + 0.03);
        if (e.state.tool === 'paint') this.line([add(q, n, o), add(add(q, d, len), n, o)], e.top, MARK, 4);
        return;
      }
      this.measure(l.nodes[w.a]!, l.nodes[w.b]!, w.thickness / 2 + 22 / e.meterPx);
      this.dot(l.nodes[w.a]!, 5, '#fff', MARK);
      this.dot(l.nodes[w.b]!, 5, '#fff', MARK);
    }
    if (p.kind === 'node') this.dot(l.nodes[p.id]!, 7, MARK);
    if (p.kind === 'opening') { const f = findOpening(l, p.id); if (f) { const w = l.walls[f.wall]!; this.bar(l, w.a, w.b, f.opening.offset, f.opening.width, w.thickness / 2 + 0.03, fill, stroke); if (picked) this.gaps(l, f.wall, f.opening.offset, f.opening.width, f.opening.id); } }
    if (p.kind === 'room') { const r = e.rooms[p.id]; if (r) { this.area(r.polygon, e.floor, picked ? 'rgba(47,127,109,0.16)' : 'rgba(255,255,255,0.13)', stroke, picked ? 2.5 : 1.5); if (picked && e.state.tool === 'select') this.grip(r.center); } }
    if (p.kind === 'object') { const o = l.objects[p.id]; if (o && ITEMS[o.item]) this.area(this.box(o.item, o.position, o.rotation, o.params), e.floor, picked ? 'rgba(47,127,109,0.12)' : 'rgba(255,255,255,0.12)', stroke, 2); }
    if (p.kind === 'stair') { const s = l.stairs?.[p.id]; if (s) this.stair(s, picked ? MARK : '#fff'); }
    if (p.kind === 'elevator') { const x = e.building.elevators?.[p.id]; if (x) this.shaft(x, picked ? MARK : '#fff'); }
  }

  /** Four arrows: this can be dragged. */
  private grip(p: Vec2): void {
    const { c } = this;
    const [x, y0] = this.editor.screen(p, this.editor.floor);
    const y = y0 + 40;
    c.beginPath();
    c.arc(x, y, 17, 0, Math.PI * 2);
    c.fillStyle = MARK;
    c.fill();
    c.strokeStyle = '#fff';
    c.lineWidth = 1.8;
    c.beginPath();
    for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      c.moveTo(x, y);
      c.lineTo(x + i * 10, y + j * 10);
      c.moveTo(x + i * 6.5 + j * 3.5, y + j * 6.5 + i * 3.5);
      c.lineTo(x + i * 10, y + j * 10);
      c.lineTo(x + i * 6.5 - j * 3.5, y + j * 6.5 - i * 3.5);
    }
    c.stroke();
  }

  /** A whole room in the hand. */
  private whole(h: Hand): void {
    const { editor: e } = this;
    if (!h.at) return;
    const mark = h.why ? BAD : MARK;
    if (h.into !== null) {
      const r = e.rooms[h.into];
      if (!r) return;
      this.area(r.polygon, e.floor, h.why ? 'rgba(190,70,50,0.22)' : 'rgba(47,127,109,0.26)', mark, 3);
      const [x, y] = e.screen(r.center, e.floor);
      this.tag(h.why ?? `Furnish as ${h.name.toLowerCase()}`, x, y, 0, '#fff', mark, 14);
      return;
    }
    const [cos, sin] = [Math.cos((h.q * Math.PI) / 2), Math.sin((h.q * Math.PI) / 2)];
    const line = h.chunk.line.map(([x, z]): Vec2 => [h.at![0] + x * cos + z * sin, h.at![1] - x * sin + z * cos]);
    this.area(line, e.floor, h.why ? 'rgba(190,70,50,0.2)' : GHOST);
    line.forEach((p, i) => this.wallDraft(p, line[(i + 1) % line.length]!, h.chunk.outdoor ? 0.04 : 0.08, mark));
    const [xs, zs] = [line.map((p) => p[0]), line.map((p) => p[1])];
    const [x, y] = e.screen([(Math.min(...xs) + Math.max(...xs)) / 2, Math.min(...zs)], e.floor);
    this.tag(h.why ?? h.name, x, y - 20, 0, '#fff', mark, 13);
  }

  /** Free wall on either side of an opening. */
  private gaps(l: Level, wall: string, offset: number, width: number, self = ''): void {
    const w = l.walls[wall]!;
    const { p, d } = this.frame(l, w.a, w.b);
    const len = dist(l.nodes[w.a]!, l.nodes[w.b]!);
    const others = w.openings.filter((o) => o.id !== self);
    const from = Math.max(0, ...others.filter((o) => o.offset + o.width <= offset + 0.01).map((o) => o.offset + o.width));
    const to = Math.min(len, ...others.filter((o) => o.offset >= offset + width - 0.01).map((o) => o.offset));
    const off = w.thickness / 2 + 20 / this.editor.meterPx;
    this.measure(add(p, d, from), add(p, d, offset), off, '#5d5a50');
    this.measure(add(p, d, offset + width), add(p, d, to), off, '#5d5a50');
    this.measure(add(p, d, offset), add(p, d, offset + width), -off, MARK);
  }

  private wallDraft(a: Vec2, b: Vec2, t = 0.08, mark = MARK): void {
    const d = unit(sub(b, a));
    const n = leftOf(d);
    if (dist(a, b) > 0.02) this.area([add(a, n, t), add(b, n, t), add(b, n, -t), add(a, n, -t)], this.editor.top, 'rgba(250,247,240,0.85)', mark, 2);
  }

  private drafts(): void {
    const { editor: e } = this;
    const s = e.state;
    const l = e.level;
    const d = e.drag;
    const snap = e.snapped;
    const off = 24 / e.meterPx;
    if (d?.kind === 'whole') return this.whole(d.hand);
    if (e.hand) return this.whole(e.hand);
    if (snap) for (const [a, b] of snap.guides) this.line([a, b], e.top, 'rgba(47,127,109,0.85)', 1.2, [3, 5]);
    if (d?.kind === 'object' && d.at) { const o = l.objects[d.id]; if (o) this.area(this.box(o.item, d.at.position, d.at.rotation), e.floor, e.dragBad ? 'rgba(190,70,50,0.16)' : 'rgba(47,127,109,0.1)', e.dragBad ? BAD : MARK, 2); }
    if (d?.kind === 'room' && snap) {
      const [a, b] = [d.from, snap.point];
      const q: Vec2[] = [a, [b[0], a[1]], b, [a[0], b[1]]];
      this.area(q, e.floor, GHOST);
      q.forEach((p, i) => this.wallDraft(p, q[(i + 1) % 4]!));
      const [x0, x1, z0] = [Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1])];
      this.measure([x0, z0 - off], [x1, z0 - off]);
      this.measure([x0 - off, Math.max(a[1], b[1])], [x0 - off, z0]);
      return;
    }
    if (d?.kind === 'node') {
      for (const w of Object.values(l.walls)) if (w.a === d.id || w.b === d.id) {
        const other = l.nodes[w.a === d.id ? w.b : w.a]!;
        this.wallDraft(other, d.to);
        this.measure(other, d.to, off);
      }
      this.dot(d.to, 7, MARK);
      return;
    }
    if (d?.kind === 'wall') {
      const w = l.walls[d.id]!;
      const { n } = this.frame(l, w.a, w.b);
      const [a, b] = [add(l.nodes[w.a]!, n, d.by), add(l.nodes[w.b]!, n, d.by)];
      for (const [end, to] of [[w.a, a], [w.b, b]] as const) for (const [id, o] of Object.entries(l.walls)) if (id !== d.id && (o.a === end || o.b === end)) { const far = l.nodes[o.a === end ? o.b : o.a]!; this.wallDraft(far, to); this.measure(far, to, off); }
      this.wallDraft(a, b);
      return;
    }
    if (d?.kind === 'opening' && d.at !== null) {
      const f = findOpening(l, d.id)!;
      const w = l.walls[f.wall]!;
      this.bar(l, w.a, w.b, d.at, f.opening.width, w.thickness / 2 + 0.03, 'rgba(47,127,109,0.5)', MARK);
      this.gaps(l, f.wall, d.at, f.opening.width, d.id);
      return;
    }
    if (d?.kind === 'object' && d.at) { const o = l.objects[d.id]!; this.area(this.box(o.item, d.at.position, d.at.rotation, o.params), e.floor, 'rgba(47,127,109,0.12)', MARK, 2); return; }
    if (d?.kind === 'stair') { this.stair(d.at, MARK); return; }
    if (d?.kind === 'elevator') { this.shaft(d.at, d.why ? BAD : MARK); return; }
    if (e.chain.length && snap) {
      const from = e.chain[e.chain.length - 1]!;
      this.wallDraft(from, snap.point);
      this.measure(from, snap.point, off);
      this.dot(from, 5, '#fff', MARK);
      if (s.typed) { const [x, y] = e.screen(snap.point); this.tag(s.typed, x + 34, y - 20, 0, '#fff', MARK, 14); }
    }
    if ((s.tool === 'wall' || s.tool === 'room') && snap) this.dot(snap.point, snap.on === 'corner' ? 8 : snap.on === 'wall' ? 7 : 5, snap.on === 'free' ? '#fff' : MARK, snap.on === 'free' ? MARK : '#fff');
    if ((s.tool === 'door' || s.tool === 'window') && e.pointer) {
      const g = e.ghostOpening;
      if (g) {
        const w = l.walls[g.wall]!;
        this.bar(l, w.a, w.b, g.offset, g.spec.width, w.thickness / 2 + 0.03, 'rgba(47,127,109,0.55)', MARK);
        if (g.spec.kind === 'door') this.swing(l, w.a, w.b, { offset: g.offset, width: g.spec.width, hinge: 'start', swing: 'right' } as Opening, MARK);
        this.gaps(l, g.wall, g.offset, g.spec.width);
      } else {
        // Shows the size on the pointer so it is clear something is in hand.
        const walls = Object.values(l.walls).map((w) => ({ w, ...project(l, w, e.pointer!) })).filter((w) => w.off < 0.5);
        const near = walls.length > 0;
        // Resting on something already there is not a mistake.
        if (walls.some(({ w, along }) => w.openings.some((o) => o.offset < along && along < o.offset + o.width))) return;
        const hw = e.specFor(s.tool).width / 2;
        const [x, y] = e.pointer;
        this.area([[x - hw, y - 0.08], [x + hw, y - 0.08], [x + hw, y + 0.08], [x - hw, y + 0.08]], e.top, near ? 'rgba(181,81,58,0.3)' : 'rgba(255,255,255,0.35)', near ? BAD : '#fff', 1.5);
      }
    }
    if (s.tool === 'stairs' && e.ghostStair) this.stair(e.ghostStair, e.stairFits ? MARK : BAD);
    if (s.tool === 'elevator' && e.ghostLift) this.shaft(e.ghostLift.at, e.ghostLift.why ? BAD : MARK);
    if (e.ghostItem?.ok) this.area(this.box(e.ghostItem.item, e.ghostItem.position, e.ghostItem.rotation), e.floor, e.ghostItem.why ? 'rgba(190,70,50,0.16)' : 'rgba(47,127,109,0.1)', e.ghostItem.why ? BAD : MARK, 2);
  }
}
