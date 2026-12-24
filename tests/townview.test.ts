import { expect, it } from 'vitest';
import { MeshBasicNodeMaterial, PerspectiveCamera, Scene } from 'three/webgpu';
import { PlanCamera } from '../src/edit/view';
import { emptyTown, frameOf } from '../src/model/town';
import { outlineOf } from '../src/town/outline';
import { TownView } from '../src/world/townview';

/** A town with a home on every lot, whose redrawing can be held up. */
async function drawn() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const view = new TownView({ scene: new Scene(), quality: { name: 'medium', trees: 10 } } as any, new MeshBasicNodeMaterial() as any);
  const town = emptyTown('t', 'x');
  const one = outlineOf('homes', 3);
  const hold = { until: null as Promise<void> | null, calls: 0 };
  for (const p of town.plots) if (p.id !== town.here) {
    p.home = p.id;
    await view.show(p, { key: p.id, draw: async () => { hold.calls++; await hold.until; return { ...one, position: one.position.slice() }; } });
  }
  view.stand(town, frameOf(town.plots.find((p) => p.id === town.here)!, null));
  const cam = new PerspectiveCamera(62, 1.6, 0.06, 1400);
  const at = (x: number, z: number, home: [number, number] | null = null) => { cam.position.set(x, 1.7, z); cam.rotation.set(0, 0, 0); cam.fov = 62; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); view.look(cam, home); };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const inside = view as any;
  const missing = () => inside.clusters.flatMap((c: { mesh: { visible: boolean } | null; ids: string[] }) => (c.mesh?.visible ? [] : c.ids.filter((id) => id !== town.here && !inside.fronts.get(id).mesh?.visible))) as string[];
  return { view, cam, at, hold, missing, solids: inside.solids as Map<string, unknown> };
}

it('keeps every home in the picture on the way out of town and back', async () => {
  const { at, hold, missing } = await drawn();
  at(0, 20);
  expect(missing()).toEqual([]);
  at(0, 900);
  await Promise.resolve();
  let open!: () => void;
  hold.until = new Promise((r) => { open = r; });
  const before = hold.calls;
  for (let z = 890; z > 20; z -= 5) { at(0, z); expect(missing()).toEqual([]); }
  expect(hold.calls).toBeGreaterThan(before);
  open();
  await new Promise((r) => setTimeout(r, 50));
  at(0, 26);
  expect(missing()).toEqual([]);
}, 60000);

it('looks at the map without losing the homes and walls around the player', async () => {
  const { view, cam, at, hold, missing, solids } = await drawn();
  at(0, 20);
  const walls = solids.size;
  const before = hold.calls;
  const map = new PlanCamera(1360, 1500);
  map.lean = map.wantLean = 0.78;
  const near = [...solids.keys()].filter((id) => /^[ns]\d$/.test(id));
  expect(near.length).toBeGreaterThan(5);
  for (const span of [226, 400, 610]) { map.span = span; map.apply(cam); view.look(cam, [0, 20]); }
  for (const id of near) expect(solids.has(id)).toBe(true);
  hold.until = new Promise(() => {});
  at(0, 20);
  expect(missing()).toEqual([]);
  expect(walls).toBeGreaterThan(0);
  expect(hold.calls - before).toBeLessThan(40);
}, 60000);
