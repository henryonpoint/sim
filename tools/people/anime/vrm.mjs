/** Reads a VRM character: every piece of its surface with the bones it hangs on, as plain numbers. */
import { readFileSync } from 'node:fs';

const SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }, WIDE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const READ = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' };

export function open(file) {
  const raw = readFileSync(file);
  const n = raw.readUInt32LE(12);
  const j = JSON.parse(raw.subarray(20, 20 + n).toString());
  const bin = raw.subarray(28 + n);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const read = (i) => {
    const a = j.accessors[i], w = WIDE[a.type], s = SIZE[a.componentType], out = new Float64Array(a.count * w);
    if (a.bufferView === undefined) return out;
    const b = j.bufferViews[a.bufferView], step = b.byteStride ?? w * s, at = (b.byteOffset ?? 0) + (a.byteOffset ?? 0);
    for (let k = 0; k < a.count; k++) for (let c = 0; c < w; c++) out[k * w + c] = view[READ[a.componentType]](at + k * step + c * s, true);
    return out;
  };
  const parent = new Map();
  j.nodes.forEach((x, i) => x.children?.forEach((c) => parent.set(c, i)));
  const where = (i) => { let p = [0, 0, 0]; for (let q = i; q !== undefined; q = parent.get(q)) p = p.map((v, k) => v + (j.nodes[q].translation?.[k] ?? 0)); return p; };
  const vrm = j.extensions.VRM;
  const human = Object.fromEntries(vrm.humanoid.humanBones.map((b) => [b.bone, b.node]));
  const at = Object.fromEntries(Object.entries(human).map(([k, i]) => [k, where(i)]));
  const named = new Map(Object.entries(human).map(([k, i]) => [i, k]));
  /** The bone of the body that something hangs from, and the names of what lies between. */
  const bone = (i) => { const via = []; let q = i; while (q !== undefined && !named.has(q)) { via.push(j.nodes[q].name); q = parent.get(q); } return { bone: named.get(q) ?? 'hips', via }; };
  const pieces = [];
  j.nodes.forEach((node) => {
    if (node.mesh === undefined) return;
    const mesh = j.meshes[node.mesh], joints = j.skins[node.skin].joints.map((q) => ({ ...bone(q), name: j.nodes[q].name, at: where(q) }));
    mesh.primitives.forEach((p, k) => {
      const index = Array.from(read(p.indices));
      const material = j.materials[p.material];
      const used = new Map(), keep = [];
      const f = index.map((v) => { if (!used.has(v)) { used.set(v, keep.length); keep.push(v); } return used.get(v); });
      const take = (a, w) => { const out = new Float64Array(keep.length * w); keep.forEach((v, q) => { for (let c = 0; c < w; c++) out[q * w + c] = a[v * w + c]; }); return out; };
      const names = p.extras?.targetNames ?? mesh.extras?.targetNames ?? mesh.primitives[0].extras?.targetNames ?? [];
      const image = material.pbrMetallicRoughness?.baseColorTexture?.index;
      pieces.push({
        mesh: mesh.name, k, name: material.name, f, v: take(read(p.attributes.POSITION), 3), n: take(read(p.attributes.NORMAL), 3), uv: take(read(p.attributes.TEXCOORD_0), 2),
        joint: take(read(p.attributes.JOINTS_0), 4), weight: take(read(p.attributes.WEIGHTS_0), 4), joints, image: image === undefined ? null : j.textures[image].source,
        targets: (name) => { const i = names.indexOf(name); if (i < 0) throw new Error(`no ${name}`); return take(read(p.targets[i].POSITION), 3); }, names,
      });
    });
  });
  const image = (i) => { const b = j.bufferViews[j.images[i].bufferView]; return bin.subarray(b.byteOffset ?? 0, (b.byteOffset ?? 0) + b.byteLength); };
  return { at, pieces, image, groups: vrm.blendShapeMaster.blendShapeGroups.map((g) => ({ name: g.name, binds: g.binds })), color: vrm.materialProperties.map((m) => ({ name: m.name, color: m.vectorProperties?._Color, shade: m.vectorProperties?._ShadeColor })) };
}
