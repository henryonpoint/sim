/** The two bodies: skin, joints and faces. */
import { carry, clamp, fitting, GROWN, J, keep, mark, mix, N, skeleton, ss, surface, neighbors, smoothNormals, finer } from './kit.mjs';
import { open } from './vrm.mjs';

export const FILES = { her: 'base_female', his: 'base_male' };
/** Kinds of surface, as the paint of the game knows them. */
export const KIND = { cloth: 0, skin: 1, hair: 2, line: 3, iris: 4, plain: 5, metal: 6, glass: 7, cap: 8 };
/** Which color of a person goes where. */
export const SLOT = { skin: 0, hair: 1, tips: 2, brow: 3, eyes: 4, lips: 5, top: 6, top2: 7, bottom: 8, bottom2: 9, shoes: 10, shoes2: 11, extra: 12, extra2: 13, white: 14, lash: 15 };

const cache = new Map();
export const vrm = (dir, name) => { const key = `${dir}/${name}.vrm`; if (!cache.has(key)) cache.set(key, open(key)); return cache.get(key); };
export const find = (o, re, k = 0) => o.pieces.filter((p) => re.test(p.name) && !/^Hair\d/.test(p.mesh))[k];
export const wear = (part, a, b, kind) => mark(mark(mark(part, 'a', a), 'b', b), 'kind', kind);

/** Light runs over skin without showing how it was put together: every point takes on some of its neighbors' direction. */
export function soften(p, rounds = 3) { const near = neighbors(p); for (let r = 0; r < rounds; r++) { const n = Float64Array.from(p.n); near.forEach((o, i) => { const m = [0, 1, 2].map((a) => n[i * 3 + a] * 2 + o.reduce((s, q) => s + n[q * 3 + a], 0)), l = Math.hypot(...m) || 1; for (let a = 0; a < 3; a++) p.n[i * 3 + a] = m[a] / l; }); } return p; }
export function bodies(dir) {
  const out = {};
  for (const [kind, file] of Object.entries(FILES)) {
    const o = vrm(dir, file), at = skeleton(o.at), from = { at, raw: o.at };
    const skins = o.pieces.filter((p) => /Body_00_SKIN/.test(p.name)).map((p) => carry(p, from, { at }, kind));
    const skin = joinAll(skins);
    // As it was before it grew, to measure one body against the other.
    const plain = joinAll(o.pieces.filter((p) => /Body_00_SKIN/.test(p.name)).map((p) => ({ ...carry(p, from, { at }, kind), v: Float64Array.from(p.v) })));
    skin.v0 = plain.v; skin.w0 = plain.w;
    out[kind] = { kind, at, raw: o.at, skin: { v: skin.v, n: skin.n, uv: skin.uv, w: skin.w, f: skin.f, v0: plain.v, w0: plain.w }, vrm: o };
  }
  {
    // Her waist: a little slimmer, easing out into hips and ribs.
    const { skin, at } = out.her, g = GROWN.her.size, w = mix(at.torso[1], at.chest[1], 0.3) * g;
    for (let i = 0; i < skin.v.length; i += 3) { const d = (skin.v[i + 1] - w) / 0.075, k = 1 - 0.075 * Math.exp(-d * d); if (Math.abs(skin.v[i]) > 0.24) continue; skin.v[i] *= k; skin.v[i + 2] = at.torso[2] * g + (skin.v[i + 2] - at.torso[2] * g) * (1 - (1 - k) * 0.6); }
  }
  for (const { skin } of [out.her, out.his]) { smoothNormals(skin); soften(skin); }
  out.her.fit = fitting(out.his, out.her); out.his.fit = fitting(out.her, out.his);
  for (const b of Object.values(out)) {
    b.surface = surface(b.skin);
    const { size } = GROWN[b.kind];
    b.joints = Object.fromEntries(Object.entries(b.at).map(([k, p]) => [k, p.map((x) => x * size)]));
    for (const s of ['0', '1']) {
      const q = s === '0' ? 'left' : 'right', m = b.raw[`${q}MiddleProximal`].map((x) => x * size), h = b.joints[`hand${s}`];
      b.joints[`tip${s}`] = [m[0], h[1], h[2]];
      b.joints[`palm${s}`] = [mix(h[0], m[0], 0.8), h[1] - 0.03, h[2] - 0.004];
    }
    const eye = b.raw.leftEye, head = b.at.head;
    b.joints.eyes = [0, (head[1] + (eye[1] - head[1]) * GROWN[b.kind].head) * size, -0.07];
    b.joints.tail = [0, b.joints.head[1] + 0.02, b.joints.head[2] + 0.045];
    b.joints.hem = [0, b.joints.hips[1] + 0.05, b.joints.hips[2]];
    for (const k of Object.keys(b.joints)) if (!/\d$/.test(k)) b.joints[k][0] = 0;
  }
  return out;
}
export function joinAll(parts) { const out = { v: [], n: [], uv: [], w: [], f: [] }; let at = 0; for (const p of parts) { for (const k of ['v', 'n', 'uv', 'w']) for (const x of p[k]) out[k].push(x); for (const i of p.f) out.f.push(i + at); at += p.v.length / 3; } return { ...out, v: Float64Array.from(out.v), n: Float64Array.from(out.n), uv: Float64Array.from(out.uv), w: Float64Array.from(out.w) }; }

/** Everything of a face moves together: shutting the eyes, opening the mouth, smiling. */
const MOVES = { shut: /EYE_Close$/, talk: /MTH_A$/, smile: /MTH_Fun$/ };
const FACE = [
  [/FaceMouth/, SLOT.white, KIND.plain, 'mouth'], [/EyeWhite/, SLOT.white, KIND.plain, 'white'], [/FaceEyeline/, SLOT.lash, KIND.line, 'eyeline'], [/FaceEyelash/, SLOT.lash, KIND.line, 'lash'], [/FaceBrow/, SLOT.brow, KIND.line, 'brow'],
  [/EyeIris/, SLOT.eyes, KIND.iris, 'iris'], [/EyeHighlight/, SLOT.white, KIND.line, 'spark'], [/Face_00_SKIN/, SLOT.skin, KIND.skin, 'face'],
];
/** One face, from the character it was drawn for, on the neck of our body. `base` mixes in moods for a different resting look. */
/** A nose with a bridge, a tip and two sides, where the drawn faces have only a point. Gives back what lets the light find it. */
function noseOf(p, eye, his) {
  const n = p.v.length / 3, bell = (x) => Math.exp(-x * x), at = [], where = (i) => [p.v[i * 3], p.v[i * 3 + 1] - eye[1], p.v[i * 3 + 2]];
  for (let i = 0; i < n; i++) { const [x, y, z] = where(i); at.push(z > eye[2] ? 0 : Math.min(1, bell(x / 0.0185) * ss(0.012, -0.012, y) * ss(-0.056, -0.047, y))); }
  // The drawn point becomes round first.
  const near = neighbors(p), round = (rounds, k) => { for (let r = 0; r < rounds; r++) { const v = Float64Array.from(p.v); near.forEach((o, i) => { if (at[i] < 0.02 || !o.length) return; for (let a = 0; a < 3; a++) { let m = 0; for (const q of o) m += v[q * 3 + a]; p.v[i * 3 + a] = mix(v[i * 3 + a], m / o.length, k * at[i]); } }); } };
  round(44, 0.6);
  for (let i = 0; i < n; i++) {
    const [x, y, z] = where(i); if (z > eye[2]) continue;
    const tip = bell(x / 0.0098) * bell((y + 0.0385) / 0.012), bridge = bell(x / 0.0072) * ss(0.014, -0.02, y) * ss(-0.052, -0.036, y), wing = (bell((x - 0.0082) / 0.0046) + bell((x + 0.0082) / 0.0046)) * bell((y + 0.0405) / 0.0062);
    p.v[i * 3 + 2] -= tip * -0.0012 + bridge * (his ? 0.0052 : 0.0026) + wing * (his ? 0.0042 : 0.0028); p.v[i * 3 + 1] -= tip * 0.0002;
  }
  round(20, 0.55);
  const own = smoothNormals({ ...p, n: Float64Array.from(p.n) }).n;
  return () => { for (let i = 0; i < n; i++) { const k = at[i] * 0.95; if (!k) continue; const q = [0, 1, 2].map((a) => mix(p.n[i * 3 + a], own[i * 3 + a], k)), l = Math.hypot(...q) || 1; for (let a = 0; a < 3; a++) p.n[i * 3 + a] = q[a] / l; } };
}
export function face(dir, body, file, base = {}) {
  const o = vrm(dir, file), at = skeleton(o.at), from = { at, raw: o.at }, parts = [];
  for (const [re, slot, kind, cell] of FACE) {
    const list = o.pieces.filter((p) => re.test(p.name) && p.names.length);
    list.forEach((p) => {
      const full = (re2) => p.names.find((n) => re2.test(n) || re2.test(n.replace(/^.*Fcl_/, 'Fcl_')));
      const moved = (deltas) => { const v = Float64Array.from(p.v); for (const [name, k] of deltas) { const d = p.targets(name); for (let i = 0; i < v.length; i++) v[i] += d[i] * k; } return carry({ ...p, v }, from, body, body.kind).v; };
      const rest = Object.entries(base).map(([re2, k]) => [full(new RegExp(`${re2}$`, 'i')), k]).filter(([q]) => q);
      let part = carry({ ...p, v: (() => { const v = Float64Array.from(p.v); for (const [name, k] of rest) { const d = p.targets(name); for (let i = 0; i < v.length; i++) v[i] += d[i] * k; } return v; })() }, from, body, body.kind);
      for (const [move, re2] of Object.entries(MOVES)) {
        const name = full(new RegExp(re2.source, 'i'));
        if (!name) throw new Error(`${file}: no ${move}`);
        const to = moved([...(move === 'shut' ? rest.filter(([q]) => !/eye/i.test(q)) : move === 'talk' ? rest.filter(([q]) => !/mth/i.test(q)) : rest), [name, move === 'talk' ? 0.72 : 1]]);
        part[move] = Float64Array.from(to, (x, i) => x - part.v[i]);
      }
      if (cell === 'face') { const e = body.joints.eyes, close = ([x, y, z]) => z < e[2] && Math.abs(x) < 0.02 && y < e[1] + 0.006 && y > e[1] - 0.054; part = finer(finer(part, close), close); }
      // His brows are fuller and lie lower.
      if (cell === 'brow' && body.kind === 'his') { const v = Float64Array.from(part.v), n = v.length / 3; for (let i = 0; i < n; i++) { let m = 0, c = 0; for (let j = 0; j < n; j++) { const d = (v[j * 3] - v[i * 3]) / 0.004, w = Math.exp(-d * d); m += v[j * 3 + 1] * w; c += w; } part.v[i * 3 + 1] = m / c + (v[i * 3 + 1] - m / c) * 1.75 - 0.002; } }
      const nose = cell === 'face' ? noseOf(part, body.joints.eyes, body.kind === 'his') : null;
      // Light falls on a drawn face as on a ball, not on every bump of it.
      if (cell === 'face') { const c = body.at.head.map((x) => x * GROWN[body.kind].size), m = [0, c[1] + 0.08, c[2] - 0.012]; for (let i = 0; i < part.v.length / 3; i++) { const d = [0, 1, 2].map((a) => part.v[i * 3 + a] - m[a]), l = Math.hypot(...d), front = ss(0.02, -0.05, d[2]) * 0.72; const q = [0, 1, 2].map((a) => mix(part.n[i * 3 + a], d[a] / l, front)), r = Math.hypot(...q); for (let a = 0; a < 3; a++) part.n[i * 3 + a] = q[a] / r; } if (nose) nose(); }
      wear(part, slot, kind === KIND.line ? SLOT.skin : SLOT.lips, kind); part.cell = `${cell}`; part.from = file;
      parts.push(part);
    });
  }
  return parts;
}
export { J, N, ss, clamp, keep };
