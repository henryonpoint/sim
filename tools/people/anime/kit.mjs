/** The workbench: one skeleton for her and one for him, and tools to fit, cut and thicken what goes on it. */
import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';

export const JOINTS = ['hips', 'torso', 'chest', 'neck', 'head', 'clav0', 'arm0', 'fore0', 'hand0', 'clav1', 'arm1', 'fore1', 'hand1', 'thigh0', 'shin0', 'foot0', 'thigh1', 'shin1', 'foot1', 'tail', 'hem'];
export const J = Object.fromEntries(JOINTS.map((n, i) => [n, i]));
export const N = JOINTS.length;
const SIDE = { Shoulder: 'clav', UpperArm: 'arm', LowerArm: 'fore', Hand: 'hand', UpperLeg: 'thigh', LowerLeg: 'shin', Foot: 'foot', Toes: 'foot' };
const MIDDLE = { hips: 'hips', spine: 'torso', chest: 'chest', upperChest: 'chest', neck: 'neck', head: 'head', jaw: 'head' };
export const jointOf = (bone) => {
  if (MIDDLE[bone]) return MIDDLE[bone];
  const s = bone.startsWith('left') ? '0' : '1', rest = bone.replace(/^(left|right)/, '');
  return rest === 'Eye' ? 'head' : SIDE[rest] ? SIDE[rest] + s : `hand${s}`;
};
const { max, min, abs, hypot, sqrt, cos, sin } = Math;
export const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
export const mix = (a, b, k) => a + (b - a) * k;
export const ss = (a, b, x) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };

/** How much bigger than drawn, and how much smaller the head: grown people, not schoolchildren. */
export const GROWN = { her: { size: 1.045, head: 0.945 }, his: { size: 1.025, head: 0.95 } };
/** How far each finger is bent when a hand hangs at rest. */
const CURL = { Index: [0.18, 0.3, 0.2], Middle: [0.26, 0.36, 0.24], Ring: [0.34, 0.42, 0.28], Little: [0.4, 0.46, 0.3] };

/** Where the joints of the game are in a character. */
export function skeleton(at) {
  const out = {};
  for (const [bone, p] of Object.entries(at)) { const j = jointOf(bone); if (/Toes|upperChest|Eye|Thumb|Index|Middle|Ring|Little/.test(bone)) continue; out[j] = p; }
  return out;
}
/** Bones the length of each limb runs along, to stretch one body's clothes over another's. */
const ALONG = { arm: ['fore', 0], fore: ['hand', 0], thigh: ['shin', 1], shin: ['foot', 1] };

/**
 * A piece in the terms of the game: points on a body of the given kind, up to four joints each.
 * `fit` says how much wider and longer each part of the target body is.
 */
export function carry(piece, from, to, kind, { fit = {}, joint } = {}) {
  const n = piece.v.length / 3, out = { v: new Float64Array(n * 3), n: new Float64Array(n * 3), uv: Float64Array.from(piece.uv), w: new Float64Array(n * N), f: [...piece.f] };
  const { size, head } = GROWN[kind];
  // Fingers first, on the hand they came with.
  const v = Float64Array.from(piece.v), nor = Float64Array.from(piece.n);
  if (piece.hands !== false) curl(piece, from.raw, v, nor);
  for (let i = 0; i < n; i++) {
    const p = [0, 0, 0], q = [0, 0, 0];
    for (let c = 0; c < 4; c++) {
      const w = piece.weight[i * 4 + c];
      if (!w) continue;
      const bone = piece.joints[piece.joint[i * 4 + c]];
      const share = joint?.(bone, [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]]) ?? { [jointOf(bone.bone)]: 1 };
      const j = jointOf(bone.bone), base = from.at[j], goal = to.at[j];
      const k = fit[j.replace(/\d/, '')] ?? [1, 1, 1], g = j === 'head' ? head : 1;
      for (let a = 0; a < 3; a++) { p[a] += w * (goal[a] + (v[i * 3 + a] - base[a]) * k[a] * g); q[a] += (w * nor[i * 3 + a]) / k[a]; }
      for (const [name, s] of Object.entries(share)) out.w[i * N + J[name]] += w * s;
    }
    const l = hypot(...q) || 1;
    for (let a = 0; a < 3; a++) { out.v[i * 3 + a] = p[a] * size; out.n[i * 3 + a] = q[a] / l; }
  }
  return out;
}
function curl(piece, at, v, nor) {
  for (const s of ['left', 'right']) for (const [finger, bend] of Object.entries(CURL)) {
    const bones = ['Proximal', 'Intermediate', 'Distal'].map((k) => s + finger + k), z = s === 'left' ? 1 : -1;
    for (let i = 0; i < v.length / 3; i++) {
      let deep = 0, all = 0;
      for (let c = 0; c < 4; c++) { const w = piece.weight[i * 4 + c]; if (!w) continue; const b = bones.indexOf(piece.joints[piece.joint[i * 4 + c]].bone); if (b >= 0) { all += w; deep += w * (b + 1); } }
      if (!all) continue;
      // From the tip inwards, so each bone turns with those before it.
      for (let b = 2; b >= 0; b--) {
        const a = bend[b] * z * clamp(deep - b), [cx, cy] = at[bones[b]], [x, y] = [v[i * 3] - cx, v[i * 3 + 1] - cy];
        v[i * 3] = cx + x * cos(a) - y * sin(a); v[i * 3 + 1] = cy + x * sin(a) + y * cos(a);
        const [nx, ny] = [nor[i * 3], nor[i * 3 + 1]]; nor[i * 3] = nx * cos(a) - ny * sin(a); nor[i * 3 + 1] = nx * sin(a) + ny * cos(a);
      }
    }
  }
}

/** Scales that turn the limbs of one body into another's: lengths from the joints, widths from the skin itself. */
export function fitting(from, to) {
  const wide = (b) => { const s = {}; for (let i = 0; i < b.skin.v.length / 3; i++) for (const j of ['hips', 'torso', 'chest', 'arm0', 'fore0', 'thigh0', 'shin0']) if (b.skin.w0[i * N + J[j]] > (/\d/.test(j) ? 0.8 : 0.5)) { const o = (s[j] ??= { n: 0, r: [0, 0, 0], m: [0, 0, 0] }); o.n++; for (let a = 0; a < 3; a++) { const d = b.skin.v0[i * 3 + a] - b.at[j][a]; o.m[a] += d; o.r[a] += d * d; } } return Object.fromEntries(Object.entries(s).map(([j, o]) => [j, o.r.map((r, a) => sqrt(max(1e-9, r / o.n - (a === 0 && !/\d/.test(j) ? 0 : (o.m[a] / o.n) ** 2))))])); };
  const [a, b] = [wide(from), wide(to)], out = {};
  for (const s of [a, b]) s.torso = s.hips.map((x, i) => (x + s.chest[i]) / 2);
  for (const j of Object.keys(a)) {
    const k = j.replace(/\d/, ''), r = a[j].map((v, i) => b[j][i] / v);
    const run = ALONG[k];
    if (run) { const [next, axis] = run, len = (s) => abs(s.at[next + '0'][axis] - s.at[j][axis]); const across = (r[(axis + 1) % 3] + r[2]) / 2; out[k] = [across, across, across]; out[k][axis] = len(to) / len(from); }
    else out[k] = r;
  }
  const rise = (s, p, q) => s.at[q][1] - s.at[p][1];
  out.hips[1] = 1; out.torso[1] = rise(to, 'torso', 'chest') / rise(from, 'torso', 'chest'); out.chest[1] = rise(to, 'chest', 'neck') / rise(from, 'chest', 'neck');
  out.clav = [out.chest[0], out.arm[1], out.chest[2]];
  return out;
}

export const surface = (p) => { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(p.v), 3)); g.setIndex(new BufferAttribute(new Uint32Array(p.f), 1)); return { bvh: new MeshBVH(g), order: g.index.array, p }; };
/** The nearest point of a surface, how far outside of it (negative: inside), its direction and the joints there. */
export function nearest(s, q) {
  const hit = s.bvh.closestPointToPoint(new Vector3(...q));
  const [a, b, c] = [0, 1, 2].map((k) => s.order[hit.faceIndex * 3 + k]);
  const P = (i) => [s.p.v[i * 3], s.p.v[i * 3 + 1], s.p.v[i * 3 + 2]], pt = hit.point.toArray();
  const area = (u, v, w) => { const [x, y] = [[0, 1, 2].map((i) => v[i] - u[i]), [0, 1, 2].map((i) => w[i] - u[i])]; return hypot(x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]); };
  const k = [area(pt, P(b), P(c)), area(P(a), pt, P(c)), area(P(a), P(b), pt)], sum = k[0] + k[1] + k[2] || 1;
  const n = [0, 1, 2].map((i) => (k[0] * s.p.n[a * 3 + i] + k[1] * s.p.n[b * 3 + i] + k[2] * s.p.n[c * 3 + i]) / sum);
  const d = [0, 1, 2].map((i) => q[i] - pt[i]);
  return { point: pt, normal: n, side: d[0] * n[0] + d[1] * n[1] + d[2] * n[2] < 0 ? -hit.distance : hit.distance, corners: [a, b, c], share: k.map((x) => x / sum) };
}

/** Keeps cloth at least `gap` off the skin, moving its neighbors along so that nothing dents. */
export function clear(part, skin, gap = 0.006, only = () => true) {
  const n = part.v.length / 3, near = neighbors(part);
  for (let round = 0; round < 3; round++) {
    let push = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
      const p = [part.v[i * 3], part.v[i * 3 + 1], part.v[i * 3 + 2]];
      if (!only(p)) continue;
      const h = nearest(skin, p);
      if (h.side < gap && h.side > -0.06) for (let a = 0; a < 3; a++) push[i * 3 + a] = h.normal[a] * (gap - h.side);
    }
    for (let k = 0; k < 2; k++) {
      const soft = Float64Array.from(push);
      near.forEach((o, i) => { for (let a = 0; a < 3; a++) { let m = 0; for (const q of o) m += push[q * 3 + a]; m /= o.length || 1; if (abs(m) > abs(soft[i * 3 + a])) soft[i * 3 + a] = m; } });
      push = soft;
    }
    for (let i = 0; i < n * 3; i++) part.v[i] += push[i];
  }
  return part;
}
/** Points in the same place count as one, so seams stay closed. */
export function welded(part) { const at = new Map(), id = new Int32Array(part.v.length / 3); for (let i = 0; i < id.length; i++) { const k = [0, 1, 2].map((a) => Math.round(part.v[i * 3 + a] * 2e4)).join(); if (!at.has(k)) at.set(k, i); id[i] = at.get(k); } return id; }
export function neighbors(part) {
  const id = welded(part), sets = new Map();
  for (let i = 0; i < part.f.length; i += 3) { const t = [0, 1, 2].map((k) => id[part.f[i + k]]); for (const a of t) for (const b of t) if (a !== b) { if (!sets.has(a)) sets.set(a, new Set()); sets.get(a).add(b); } }
  return Array.from(id, (k) => [...(sets.get(k) ?? [])]);
}
export function smoothNormals(part) {
  const id = welded(part), sum = new Float64Array(part.v.length), P = (i) => [part.v[i * 3], part.v[i * 3 + 1], part.v[i * 3 + 2]];
  for (let i = 0; i < part.f.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => part.f[i + k]), [p, q, r] = [P(a), P(b), P(c)];
    const [x, y] = [[0, 1, 2].map((k) => q[k] - p[k]), [0, 1, 2].map((k) => r[k] - p[k])], n = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    for (const k of [a, b, c]) for (let q2 = 0; q2 < 3; q2++) sum[id[k] * 3 + q2] += n[q2];
  }
  part.n = new Float64Array(part.v.length);
  for (let i = 0; i < id.length; i++) { const s = [0, 1, 2].map((k) => sum[id[i] * 3 + k]), l = hypot(...s) || 1; for (let k = 0; k < 3; k++) part.n[i * 3 + k] = s[k] / l; }
  return part;
}

const FIELDS = (p) => Object.keys(p).filter((k) => ArrayBuffer.isView(p[k]) && k !== 'f');
/** Only the triangles that pass, without the points nobody uses. */
export function keep(part, pass) {
  const n = part.v.length / 3, f = [];
  for (let i = 0; i < part.f.length; i += 3) { const t = [part.f[i], part.f[i + 1], part.f[i + 2]]; if (pass(t, i / 3)) f.push(...t); }
  const to = new Map(); for (const i of f) if (!to.has(i)) to.set(i, to.size);
  const out = { ...part, f: f.map((i) => to.get(i)) };
  for (const k of FIELDS(part)) { const w = part[k].length / n; out[k] = new Float64Array(to.size * w); for (const [i, o] of to) for (let c = 0; c < w; c++) out[k][o * w + c] = part[k][i * w + c]; }
  return out;
}
/** Cuts along the line where `side` is zero: what is below it, what is above, and the points of the cut itself. */
export function cut(part, side) {
  const n = part.v.length / 3, s = Array.from({ length: n }, (_, i) => side([part.v[i * 3], part.v[i * 3 + 1], part.v[i * 3 + 2]], i)), keys = FIELDS(part);
  const grown = Object.fromEntries(keys.map((k) => [k, Array.from(part[k])])), wide = Object.fromEntries(keys.map((k) => [k, part[k].length / n]));
  let count = n; const mid = new Map(), edge = new Set(), low = [], high = [];
  const between = (a, b) => { const key = a < b ? `${a},${b}` : `${b},${a}`; if (mid.has(key)) return mid.get(key); const k = s[a] / (s[a] - s[b]); for (const f of keys) for (let c = 0; c < wide[f]; c++) grown[f].push(mix(part[f][a * wide[f] + c], part[f][b * wide[f] + c], k)); mid.set(key, count); edge.add(count); return count++; };
  for (let i = 0; i < part.f.length; i += 3) {
    const t = [part.f[i], part.f[i + 1], part.f[i + 2]], up = t.map((q) => s[q] >= 0), k = up.filter(Boolean).length;
    if (k === 0) low.push(...t); else if (k === 3) high.push(...t);
    else { const one = k === 1 ? up.indexOf(true) : up.indexOf(false), [a, b, c] = [t[one], t[(one + 1) % 3], t[(one + 2) % 3]], [p, q] = [between(a, b), between(a, c)]; (k === 1 ? high : low).push(a, p, q); (k === 1 ? low : high).push(p, b, c, p, c, q); }
  }
  const whole = { ...part, ...Object.fromEntries(keys.map((k) => [k, Float64Array.from(grown[k])])) };
  const make = (f) => keep({ ...whole, f }, () => true);
  return { low: make(low), high: make(high) };
}
/** A hem: open edges near `where` get a band folded inward, so cloth looks as if it had some thickness. */
export function hem(part, where, deep = 0.02, thick = 0.004) {
  const id = welded(part), used = new Map();
  for (let i = 0; i < part.f.length; i += 3) for (let k = 0; k < 3; k++) { const [a, b] = [part.f[i + k], part.f[i + ((k + 1) % 3)]], key = `${min(id[a], id[b])},${max(id[a], id[b])}`; used.set(key, used.has(key) ? null : [a, b]); }
  const near = new Map(), open = [...used.values()].filter((e) => e && e.every((i) => where([part.v[i * 3], part.v[i * 3 + 1], part.v[i * 3 + 2]])));
  if (!open.length) return part;
  // Which way is into the cloth: from the edge toward the third corner of its triangle.
  for (let i = 0; i < part.f.length; i += 3) for (let k = 0; k < 3; k++) { const [a, b, c] = [0, 1, 2].map((q) => part.f[i + ((k + q) % 3)]); if (used.get(`${min(id[a], id[b])},${max(id[a], id[b])}`)?.[0] === a) for (const e of [a, b]) { const m = near.get(id[e]) ?? [0, 0, 0], d = [0, 1, 2].map((q) => part.v[c * 3 + q] - (part.v[a * 3 + q] + part.v[b * 3 + q]) / 2), l = hypot(...d) || 1; near.set(id[e], m.map((x, q) => x + d[q] / l)); } }
  const keys = FIELDS(part), n = part.v.length / 3, more = Object.fromEntries(keys.map((k) => [k, Array.from(part[k])])), f = [...part.f]; let count = n; const made = new Map();
  const ring = (i, level) => {
    const key = `${id[i]},${level},${level ? 0 : i}`; if (made.has(key)) return made.get(key);
    for (const k of keys) { const w = part[k].length / n; for (let c = 0; c < w; c++) more[k].push(part[k][i * w + c]); }
    const d = near.get(id[i]) ?? [0, 1, 0], l = hypot(...d) || 1;
    for (let a = 0; a < 3; a++) { more.v[count * 3 + a] += -part.n[i * 3 + a] * thick + (level ? (d[a] / l) * deep : 0); more.n[count * 3 + a] = level ? -part.n[i * 3 + a] : -d[a] / l; }
    made.set(key, count); return count++;
  };
  for (const [a, b] of open) { const [p, q, r, s] = [ring(a, 0), ring(b, 0), ring(a, 1), ring(b, 1)]; f.push(b, a, p, b, p, q, q, p, r, q, r, s); }
  return { ...part, ...Object.fromEntries(keys.map((k) => [k, Float64Array.from(more[k])])), f };
}
export function join(...parts) {
  const keys = FIELDS(parts[0]), out = { ...parts[0], f: [] }; let at = 0; const all = Object.fromEntries(keys.map((k) => [k, []]));
  for (const p of parts) { const n = p.v.length / 3; for (const k of keys) { const w = parts[0][k].length / (parts[0].v.length / 3); for (let i = 0; i < n * w; i++) all[k].push(p[k]?.[i] ?? 0); } for (const i of p.f) out.f.push(i + at); at += n; }
  for (const k of keys) out[k] = Float64Array.from(all[k]);
  return out;
}
/** A plain number for every point: which color, which second color, what cloth. */
export const mark = (part, name, value) => { const n = part.v.length / 3; part[name] = Float64Array.from({ length: n }, (_, i) => (typeof value === 'function' ? value([part.v[i * 3], part.v[i * 3 + 1], part.v[i * 3 + 2]], i) : value)); return part; };
/** Separate pieces that happen to be in one: a vest over a shirt, a buckle on a belt. */
export function islands(part) {
  const id = welded(part), up = Array.from(id), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < part.f.length; i += 3) for (const k of [1, 2]) up[root(id[part.f[i]])] = root(id[part.f[i + k]]);
  const of = new Map(); for (let i = 0; i < part.f.length; i += 3) { const r = root(id[part.f[i]]); if (!of.has(r)) of.set(r, []); of.get(r).push(i / 3); }
  return [...of.values()].sort((a, b) => b.length - a.length).map((t) => { const s = new Set(t); return keep(part, (_, i) => s.has(i)); });
}
export const box = (p) => { const lo = [9, 9, 9], hi = [-9, -9, -9]; for (let i = 0; i < p.v.length; i++) { lo[i % 3] = min(lo[i % 3], p.v[i]); hi[i % 3] = max(hi[i % 3], p.v[i]); } return { lo, hi }; };

/** Splits the triangles around `test` into smaller ones, with everything the points carry. */
export function finer(part, test) {
  const n = part.v.length / 3, keys = FIELDS(part), wide = Object.fromEntries(keys.map((k) => [k, part[k].length / n])), grown = Object.fromEntries(keys.map((k) => [k, Array.from(part[k])])), mid = new Map(), f = []; let count = n;
  const half = (a, b) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`; if (mid.has(key)) return mid.get(key);
    if (!test([0, 1, 2].map((q) => (part.v[a * 3 + q] + part.v[b * 3 + q]) / 2))) { mid.set(key, -1); return -1; }
    for (const k of keys) for (let c = 0; c < wide[k]; c++) grown[k].push((part[k][a * wide[k] + c] + part[k][b * wide[k] + c]) / 2);
    mid.set(key, count); return count++;
  };
  for (let i = 0; i < part.f.length; i += 3) {
    let t = [part.f[i], part.f[i + 1], part.f[i + 2]], m = [half(t[0], t[1]), half(t[1], t[2]), half(t[2], t[0])]; const k = m.filter((x) => x >= 0).length;
    if (!k) { f.push(...t); continue; }
    if (k === 3) { f.push(t[0], m[0], m[2], m[0], t[1], m[1], m[2], m[1], t[2], m[0], m[1], m[2]); continue; }
    const turn = k === 1 ? m.findIndex((x) => x >= 0) : (m.findIndex((x) => x < 0) + 1) % 3; t = [0, 1, 2].map((q) => t[(q + turn) % 3]); m = [0, 1, 2].map((q) => m[(q + turn) % 3]);
    if (k === 1) f.push(t[0], m[0], t[2], m[0], t[1], t[2]); else f.push(m[0], t[1], m[1], t[0], m[0], t[2], m[0], m[1], t[2]);
  }
  return { ...part, ...Object.fromEntries(keys.map((k) => [k, Float64Array.from(grown[k])])), f };
}
/** Draws the open edges inside `test` into an even line. */
export function evenRim(part, test, rounds = 14) {
  const id = welded(part), seen = new Map(), next = new Map();
  for (let i = 0; i < part.f.length; i += 3) for (let k = 0; k < 3; k++) { const a = id[part.f[i + k]], b = id[part.f[i + ((k + 1) % 3)]], key = a < b ? `${a},${b}` : `${b},${a}`; seen.set(key, (seen.get(key) ?? 0) + 1); }
  for (const [key, c] of seen) if (c === 1) { const [a, b] = key.split(',').map(Number); for (const [x, y] of [[a, b], [b, a]]) { if (!next.has(x)) next.set(x, []); next.get(x).push(y); } }
  const P = (i) => [part.v[i * 3], part.v[i * 3 + 1], part.v[i * 3 + 2]], line = [...next.keys()].filter((i) => next.get(i).length === 2 && test(P(i))), at = new Map([...next.keys()].map((i) => [i, P(i)]));
  for (let r = 0; r < rounds; r++) { const was = new Map(at); for (const i of line) { const [a, b] = next.get(i).map((q) => was.get(q)), p = was.get(i); at.set(i, p.map((x, k) => x * 0.4 + (a[k] + b[k]) * 0.3)); } }
  const moved = new Set(line); for (let i = 0; i < id.length; i++) if (moved.has(id[i])) part.v.set(at.get(id[i]), i * 3);
  return part;
}

/** The open edges of a part inside `test`, each as an ordered ring of points. */
export function rings(part, test) {
  const id = welded(part), seen = new Map(), next = new Map();
  for (let i = 0; i < part.f.length; i += 3) for (let k = 0; k < 3; k++) { const a = id[part.f[i + k]], b = id[part.f[i + ((k + 1) % 3)]], key = a < b ? `${a},${b}` : `${b},${a}`; seen.set(key, (seen.get(key) ?? 0) + 1); }
  for (const [key, c] of seen) if (c === 1) { const [a, b] = key.split(',').map(Number); if (![a, b].every((i) => test([part.v[i * 3], part.v[i * 3 + 1], part.v[i * 3 + 2]]))) continue; for (const [x, y] of [[a, b], [b, a]]) { if (!next.has(x)) next.set(x, []); next.get(x).push(y); } }
  const used = new Set(), out = [];
  for (const start of next.keys()) { if (used.has(start)) continue; const ring = [start]; used.add(start); for (let at = start; ;) { const to = next.get(at).find((q) => !used.has(q)); if (to === undefined) break; used.add(to); ring.push(to); at = to; } if (next.get(ring.at(-1)).includes(start) && ring.length > 7) out.push(ring); }
  return out;
}
