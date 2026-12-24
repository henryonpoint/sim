import { dressFront } from '../src/edit/front';
import { addLevel } from '../src/edit/plan';
import type { Finish, LotDoc, Vec2 } from '../src/model/types';
import { Draft, paint } from '../src/town/draft';

/** The ready-made homes, drawn with the same tools a player has. `node tools/homes.mjs` saves them. */
const linen = (color: string) => ({ finishes: { linen: paint('linen', color) } });

export function villa(): { lot: LotDoc; trouble: string[] } {
  const d = new Draft();
  const { lot, b } = d;
  Object.assign(lot, { id: 'lot-villa', name: 'Villa' });
  b.name = 'Villa';
  b.foundation = paint('stone', '#cfc0a3');
  const cream = paint('trim-paint', '#f2ead8');
  b.roofs = [{ id: 'r1', type: 'hip', pitch: 0.36, overhang: 0.6, ridge: 'auto', finish: paint('roof-tile', '#b5633f'), trim: cream, soffit: cream }];
  b.roofs.push({ ...structuredClone(b.roofs[0]!), id: 'low', low: true, type: 'shed', pitch: 0.3, overhang: 0.4 });
  const stucco = paint('stucco', '#e8d3ab');
  const plaster = paint('stucco', '#efe6d4');
  const wood = '#5b4031';
  const green = '#5d7562';

  // Ground floor.
  d.level.wallHeight = 3.2;
  d.room([-7, -5], [7, 4]);
  d.line([-2.4, -5], [-2.4, 4]);
  d.line([2.4, -5], [2.4, 4]);
  d.line([-7, -1.6], [-2.4, -1.6]);
  d.line([2.4, -0.4], [7, -0.4]);
  d.outside(stucco);
  addLevel(b);
  d.on(1);
  d.level.wallHeight = 2.8;
  d.line([-2.4, -5], [-2.4, 4]);
  d.line([2.4, -5], [2.4, 4]);
  d.line([-7, -1], [-2.4, -1]);
  d.line([2.4, -0.4], [7, -0.4]);
  d.outside(stucco);
  d.room([-4.6, 4], [4.6, 6.6]);
  d.edge('railing', 'stone', [-4.6, 5.3], [4.6, 5.3], [0, 6.6]);
  d.on(0);
  d.room([-4.6, 4], [4.6, 6.6]);
  d.edge('arches', 'pier', [0, 6.6], [-4.6, 5.3], [4.6, 5.3]);
  d.gap([0, 6.6], 2.5);
  d.room([-4.6, -8], [4.6, -5]);
  d.edge('columns', 'round', [0, -8], [-4.6, -6.5], [4.6, -6.5]);
  const stairs = { position: [-1.72, -0.75] as Vec2, rotation: 0, width: 1.1, run: 3.8, finishes: {} };
  d.edit((l) => { l.stairs = { main: stairs }; });

  d.opening('arched-double', [0.7, 4], { color: wood });
  for (const x of [-3.5, 3.5]) d.opening('arched', [x, 4], { frame: '#f2ead8', height: 2.1, sill: 0.45 });
  for (const x of [-5.8, 5.8]) d.opening('arched', [x, 4], { frame: '#f2ead8', shutters: green });
  for (const p of [[-7, 1.2], [7, 1.8], [7, -2.8], [-7, -3.3]] as Vec2[]) d.opening('arched', p, { frame: '#f2ead8', shutters: green });
  d.opening('arched-french', [0.7, -5], { color: '#f2ead8' });
  d.opening('arched', [-5.6, -5], { frame: '#f2ead8', shutters: green });
  d.opening('archway', [-2.4, 2.7], { width: 1.7, height: 2.5 });
  d.opening('archway', [2.4, 1.8], { width: 1.7, height: 2.5 });
  d.opening('panel', [-2.4, -3.8], { color: wood });
  d.opening('panel', [2.4, -3.9], { color: wood });
  d.opening('archway', [3.4, -0.4], { width: 1.2, height: 2.4 });

  const cotto: Finish = { material: 'terracotta', color: '#a86f52' };
  d.finish([1, 0], 'Entry hall', { floor: paint('marble', '#eceae5'), walls: plaster });
  d.finish([-5, 2], 'Living room', { floor: cotto, walls: plaster });
  d.finish([-5, -3], 'Library', { floor: { material: 'walnut-floor' }, walls: paint('paint', '#7d8f82') });
  d.finish([5, 2], 'Dining room', { floor: cotto, walls: paint('stucco', '#e7c9a0') });
  d.finish([5, -3], 'Kitchen', { floor: cotto, walls: plaster });
  d.finish([0, 5.3], 'Loggia', { floor: cotto, ceiling: plaster });
  d.finish([0, -6.5], 'Garden porch', { floor: cotto, ceiling: plaster });

  // Living room.
  d.put('rug-plain', -4.8, 1.2, 0);
  d.against('sofa', 'n', [-5.2, -1.6], linen('#e6dcc6'));
  d.put('pillow-large', -5.9, -1.07, 0.3, { y: 0.462, params: { tilt: -0.36 } });
  d.put('coffee-table', -5.0, 0.35, Math.PI / 2);
  d.put('vase-wide', -5.2, 0.35, 0, { y: 0.4 });
  d.put('armchair', -5.9, 2.7, Math.PI * 0.85);
  d.put('armchair', -4.0, 2.7, -Math.PI * 0.85);
  d.put('lamp-floor', -6.55, 3.4);
  d.put('plant-floor', -2.85, 0.4);
  d.against('print-wide', 'n', [-5.2, -1.6], { y: 1.65 });
  d.put('pendant', -5, 0.9);
  // Library.
  d.against('desk', 'n', [-4, -5]);
  d.put('dining-chair', -4, -4.0, Math.PI);
  d.put('lamp-table', -4.45, -4.62, 0, { y: 0.75 });
  d.against('bookcase', 's', [-6.2, -1.6]);
  d.against('bookcase', 's', [-5.6, -1.6]);
  d.against('shelf', 's', [-4.3, -1.6]);
  d.put('rug', -4.7, -3.2);
  d.put('pouf', -5.9, -3.2);
  d.put('ceiling-light', -4.7, -3.3);
  // Dining room.
  d.put('dining-table', 4.8, 1.8);
  for (const x of [4.25, 5.35]) { d.put('dining-chair', x, 2.52, Math.PI); d.put('dining-chair', x, 1.08, 0); }
  d.put('bowl', 4.8, 1.8, 0, { y: 0.76 });
  d.put('pendant', 4.8, 1.8);
  d.against('dresser', 'n', [5.6, -0.4]);
  d.put('vase-tall', 5.2, -0.05, 0, { y: 0.83 });
  d.against('print-tall', 'n', [5.6, -0.4], { y: 1.6 });
  // Kitchen: range and sink on the outside walls, an island between.
  d.run('n', [3.25, -5], ['kitchen-sink', 'range', 'kitchen-drawers']);
  d.against('shelf', 'n', [5.3, -5], { y: 1.55 });
  d.against('fridge', 'n', [6.37, -5]);
  d.put('island', 4.9, -2.75);
  for (const x of [4.4, 5.4]) d.put('bar-stool', x, -1.95, Math.PI);
  for (const x of [4.45, 5.35]) d.put('pendant', x, -2.75);
  d.put('bowl', 5.2, -2.75, 0, { y: 0.92 });
  // Hall.
  d.put('round-table', 0.95, 0.9);
  d.put('vase-wide', 0.95, 0.9, 0, { y: 0.755 });
  d.put('pendant', 0.95, 0.9);
  d.against('mirror', 'e', [2.4, -1.7]);
  d.against('bench', 'e', [2.4, -1.7]);
  // Loggia and garden porch.
  for (const x of [-0.75, 2.15]) d.against('lantern', 's', [x, 4], {});
  d.put('garden-chair', -3.6, 4.75, 0.35);
  d.put('garden-chair', -2.3, 4.75, -0.35);
  d.put('ball-pot', 2.9, 4.6);
  d.put('ball-pot', -1.0, 4.6);
  d.against('garden-sofa', 'n', [-2.9, -8]);
  d.put('garden-table', 2.2, -6.5, Math.PI / 2 * 0);
  for (const x of [1.6, 2.8]) d.put('dining-chair', x, -7.25, 0);
  for (const x of [1.6, 2.8]) d.put('dining-chair', x, -5.78, Math.PI);

  // Upstairs.
  d.on(1);
  d.opening('arched-french', [0.4, 4], { color: '#f2ead8', height: 2.5 });
  for (const x of [-3.6, 3.6]) d.opening('arched', [x, 4], { frame: '#f2ead8' });
  for (const p of [[-5.8, 4], [5.8, 4], [-7, 1.4], [7, 1.8], [7, -2.8], [-7, -3], [-4.6, -5], [4.6, -5], [0.5, -5]] as Vec2[]) d.opening('shuttered', p, { frame: '#f2ead8', shutters: green });
  d.opening('panel', [-2.4, 2.4], { color: wood });
  d.opening('panel', [-2.4, -3.8], { color: wood });
  d.opening('panel', [2.4, 2.2], { color: wood });
  d.opening('panel', [2.4, -2.8], { color: wood });
  const boards: Finish = { material: 'oak-floor', color: '#c9a883' };
  d.finish([1, 0], 'Landing', { floor: boards, walls: plaster });
  d.finish([-5, 2], 'Main bedroom', { floor: boards, walls: paint('paint', '#e9dcc3') });
  d.finish([-5, -3], 'Bathroom', { floor: paint('hex-tile', '#eeebe3'), walls: paint('paint', '#a9c1c0') });
  d.finish([5, 2], 'Bedroom', { floor: boards, walls: paint('paint', '#c9d2c0') });
  d.finish([5, -3], 'Guest room', { floor: boards, walls: paint('paint', '#e3c3ae') });
  d.finish([0, 5.3], 'Balcony', { floor: cotto });
  d.against('bed-queen', 'n', [-4.9, -1]);
  for (const x of [-6.1, -3.7]) { d.against('nightstand', 'n', [x, -1]); d.put('lamp-table', x, -0.7, 0, { y: 0.52 }); }
  d.put('rug-plain', -4.9, 1.3);
  d.against('dresser', 'w', [-7, 3]);
  d.put('ceiling-light', -4.7, 1.6);
  d.against('bathtub', 'n', [-4.6, -5]);
  d.against('vanity', 's', [-5.6, -1]);
  d.against('toilet', 's', [-4.1, -1]);
  d.put('ceiling-light', -4.7, -3);
  d.against('bed-queen', 'n', [4.9, -0.4]);
  d.against('nightstand', 'n', [6.2, -0.4]);
  d.put('lamp-table', 6.2, -0.1, 0, { y: 0.52 });
  d.put('rug-round', 4.9, 2.4);
  d.put('ceiling-light', 4.7, 1.8);
  d.against('bed-single', 's', [5.9, -0.4]);
  d.against('wardrobe', 's', [4, -0.4]);
  d.put('rug', 4.6, -2.8);
  d.put('ceiling-light', 4.7, -2.8);
  d.against('bench', 'e', [2.4, -0.3]);
  d.put('plant-floor', 1.95, -4.5);
  d.put('ceiling-light', 0.9, 1.2);
  d.put('garden-chair', 2.4, 5.5, -Math.PI / 2);
  d.put('garden-chair', -2.4, 5.5, Math.PI / 2);
  d.put('olive-pot', -3.8, 5.8);
  d.put('olive-pot', 3.8, 5.8);

  // Garden.
  d.on(0);
  d.put('pool-large', 0, -13.6);
  for (const x of [-6.1, -7.5]) d.put('lounger', x, -13.4, -Math.PI / 2 * 0);
  d.put('parasol', -6.8, -14.9);
  d.put('fountain', 0, 14);
  for (const x of [-1, 1]) {
    d.put('cypress', x * 5.75, 5.9);
    d.put('cypress', x * 8.2, 4.7);
    for (const z of [17.3, 20]) d.put('cypress', x * 2.6, z);
    d.put('cypress', x * 7.6, -11);
    d.put('cypress', x * 7.6, -16.2);
    d.put('garden-lamp', x * 1.55, 9.6);
    d.put('garden-lamp', x * 3.1, 16.9);
    d.put('flower-pot', x * 2.35, 7.3);
    for (const z of [12.6, 15.2]) d.put('hedge', x * 3.15, z, Math.PI / 2);
  }
  const pave = paint('stone', '#d9cfba');
  lot.paths = [
    { id: 'walk', points: [[0, 8], [0, 11.5]], width: 2, finish: pave },
    { id: 'court', points: [[0, 11.5], [0, 16.5]], width: 5, finish: pave },
    { id: 'gate', points: [[0, 16.5], [0, 22]], width: 2, finish: pave },
    { id: 'terrace', points: [[0, -9], [0, -11.1]], width: 3, finish: pave },
    { id: 'drive', points: [[11.4, 22], [11.4, 1]], width: 3.4, finish: paint('brick', '#b58f78') },
  ];
  dressFront(lot);
  return { lot, trouble: d.trouble };
}

export function modern(): { lot: LotDoc; trouble: string[] } {
  const d = new Draft();
  const { lot, b } = d;
  Object.assign(lot, { id: 'lot-modern', name: 'Modern house' });
  b.name = 'Modern house';
  b.foundation = paint('polished-concrete', '#8f8b84');
  const white = paint('trim-paint', '#f0eee8');
  const dark = '#2f2f2e';
  const cedar: Finish = { material: 'fence', color: '#b98a5c' };
  b.roofs = [{ id: 'r1', type: 'slab', pitch: 0.3, overhang: 0.95, ridge: 'auto', finish: paint('metal-roof', '#4c5458'), trim: white, soffit: cedar }];
  b.roofs.push({ ...structuredClone(b.roofs[0]!), id: 'low', low: true, overhang: 0.55 });
  const render = paint('paint', '#f1eee6');
  const board = paint('polished-concrete', '#8b8883');

  d.level.wallHeight = 2.9;
  d.room([-9, -4.5], [6, 4.5]);
  d.line([1.5, -4.5], [1.5, 4.5]);
  d.line([1.5, -0.6], [6, -0.6]);
  d.outside(render);
  addLevel(b, false);
  d.on(1);
  d.level.wallHeight = 2.8;
  d.room([-2.5, -4.5], [7.2, 6.2]);
  d.line([3.4, -4.5], [3.4, 6.2]);
  d.line([-2.5, 0], [3.4, 0]);
  d.line([3.4, -1.5], [7.2, -1.5]);
  d.outside(cedar);
  d.room([-9, -4.5], [-2.5, 4.5]);
  d.edge('railing', 'glass', [-5, 4.5], [-9, 0], [-5, -4.5]);
  d.on(0);
  d.room([-9, -8], [1.5, -4.5]);
  d.edge('columns', 'slim', [-4, -8], [-9, -6.2], [1.5, -6.2]);
  d.gap([-4, -8], 3.2);
  d.edit((l) => { for (const w of Object.values(l.walls)) if (w.type === 'columns') w.left = w.right = paint('steel', '#2f2f2e'); });
  d.outside(board, [6, -2.5], [4, -4.5], [6, 2]);
  d.edit((l) => { l.stairs = { main: { position: [5.25, 1.85], rotation: 0, width: 1.1, run: 3.5, finishes: {} } }; });

  d.opening('double', [3, 4.5], { color: '#8a5a38', frame: dark, height: 2.5 });
  for (const x of [-6.6, -1.4]) { d.opening('glazed', [x, 4.5], { width: 4.2, height: 2.6 }); d.opening('slider-wide', [x, -4.5], { height: 2.55, frame: dark, color: dark }); }
  d.opening('glazed', [-9, 0.2], { width: 3.4, height: 2.6 });
  d.opening('ribbon', [4, -4.5], { width: 2.8, sill: 1.5 });
  d.opening('ribbon', [6, -2.6], { width: 2.2, sill: 1.5 });
  d.opening('glazed', [6, 3.95], { width: 0.7, height: 2.6 });
  d.opening('opening', [1.5, 3.1], { width: 2, height: 2.5 });
  d.opening('flush', [2.6, -0.6], { color: dark });
  const conc = paint('polished-concrete', '#b7b3ab');
  d.finish([-4, 0], 'Great room', { floor: conc, walls: render });
  d.finish([3, 2], 'Entry hall', { floor: conc, walls: render });
  d.finish([4, -2.5], 'Study', { floor: { material: 'walnut-floor' }, walls: paint('paint', '#6f7d7a') });
  d.finish([-4, -6], 'Terrace', { floor: paint('floor-tile', '#c4beb2'), ceiling: cedar });

  d.put('rug-plain', -6.3, 0.4, Math.PI / 2, {});
  d.put('sofa', -7.35, 0.4, Math.PI / 2, linen('#8b8f8e'));
  d.put('armchair', -6.6, 2.75, Math.PI);
  d.put('pouf', -5.5, -1.3);
  d.put('coffee-table', -5.95, 0.4, 0);
  d.put('books-stack', -5.95, 0.2, 0.3, { y: 0.4 });
  d.put('vase-wide', -5.95, 0.65, 0, { y: 0.4 });
  d.put('lamp-floor', -8.1, 2.6);
  d.put('plant-floor', -8.4, -2.6);
  d.put('dining-table', -2.6, 2.4);
  for (const x of [-3.15, -2.05]) { d.put('dining-chair', x, 3.12, Math.PI); d.put('dining-chair', x, 1.68, 0); }
  d.put('pendant', -3.1, 2.4);
  d.put('pendant', -2.1, 2.4);
  d.put('bowl', -2.6, 2.4, 0, { y: 0.76 });
  d.run('e', [1.5, -3.95], ['fridge', 'kitchen-drawers', 'range', 'kitchen-doors', 'kitchen-sink']);
  d.put('island', -1.0, -1.7, Math.PI / 2);
  for (const z of [-2.2, -1.2]) d.put('bar-stool', -1.8, z, Math.PI / 2);
  for (const z of [-2.1, -1.3]) d.put('pendant', -1.0, z);
  d.against('bench', 'w', [1.5, 0.9]);
  d.against('mirror', 'w', [1.5, 0.9]);
  d.put('ceiling-light', 3.1, 2.2);
  d.against('desk', 'n', [4, -4.5]);
  d.put('dining-chair', 4, -3.5, Math.PI);
  d.put('lamp-table', 3.5, -4.1, 0, { y: 0.75 });
  d.against('bookcase', 's', [4.9, -0.6]);
  d.put('rug', 3.7, -2.5);
  d.put('ceiling-light', 3.8, -2.5);
  d.put('cypress-pot', 7.1, 5.2);
  d.against('garden-sofa', 'e', [1.5, -6.2]);
  d.put('garden-chair', -0.9, -7.1, Math.PI / 2 + 0.3);
  d.put('garden-table', -6.6, -6.4);
  for (const x of [-7.2, -6.0]) { d.put('dining-chair', x, -7.12, 0); d.put('dining-chair', x, -5.68, Math.PI); }

  d.on(1);
  d.opening('glazed', [0.4, 6.2], { width: 4.4, height: 2.5 });
  d.opening('glazed', [5.3, 6.2], { width: 2.6, height: 2.5 });
  d.opening('slider', [-2.5, 2.4], { height: 2.45, frame: dark, color: dark });
  d.opening('ribbon', [7.2, 2], { width: 2.6 });
  d.opening('ribbon', [5.3, -4.5], { width: 2.4 });
  d.opening('glazed', [0.4, -4.5], { width: 3.2, height: 2.5 });
  d.opening('flush', [3.4, 5.2], { color: '#efece4' });
  d.opening('flush', [3.4, -0.75], { color: '#efece4' });
  d.opening('flush', [6.4, -1.5], { color: '#efece4' });
  const ash: Finish = { material: 'ash-floor', color: '#e8dcc8' };
  d.finish([0, 3], 'Main bedroom', { floor: ash, walls: render });
  d.finish([0, -2], 'Bedroom', { floor: ash, walls: paint('paint', '#b9c4c6') });
  d.finish([5, -3], 'Bathroom', { floor: paint('marble', '#eceae5'), walls: paint('paint', '#8fa3a3') });
  d.finish([4, 5], 'Landing', { floor: ash, walls: render });
  d.finish([-6, 0], 'Roof terrace', { floor: paint('floor-tile', '#c4beb2'), sky: true });
  d.against('bed-queen', 'n', [0.9, 0]);
  for (const x of [-0.3, 2.1]) { d.against('nightstand', 'n', [x, 0]); d.put('lamp-table', x, 0.3, 0, { y: 0.52 }); }
  d.put('rug-plain', 0.9, 2.2);
  d.put('ceiling-light', 0.6, 3.2);
  d.put('armchair', -1.6, 5.1, 2.5);
  d.against('bed-single', 's', [-1.6, 0]);
  d.against('nightstand', 's', [-0.7, 0]);
  d.against('wardrobe', 'e', [3.4, -3.3]);
  d.put('rug', 0.7, -2.4);
  d.put('ceiling-light', 0.6, -2.2);
  d.against('bathtub', 'w', [3.4, -3.3]);
  d.against('vanity', 'n', [5.4, -4.5]);
  d.against('toilet', 'e', [7.2, -3.2]);
  d.put('ceiling-light', 5.3, -3);
  d.put('ceiling-light', 4.4, 4.9);
  d.put('plant-floor', 6.7, 5.7);
  d.against('garden-sofa', 'n', [-6, -4.5]);
  d.put('garden-chair', -7.6, -1.9, Math.PI / 2 + 0.5);
  d.put('fire-pit', -5.9, -2.0);
  d.put('lounger', -5.2, 2.7, Math.PI);
  d.put('lounger', -6.6, 2.7, Math.PI);
  d.put('planter', -8.0, 4.0);
  d.put('planter', -3.6, 4.0);

  d.on(0);
  d.put('pool-lap', -3.9, -12.6);
  for (const x of [-9.6, -10.8]) d.put('lounger', x, -12.2);
  d.put('parasol', -10.2, -13.9);
  for (const x of [-8, -5.9, -3.8, -1.7]) d.put('planter', x, 5.4);
  d.put('olive-pot', 1.0, 5.5);
  for (const z of [9, 12.5, 16, 19.5]) { d.put('garden-lamp', 1.75, z); d.put('garden-lamp', 4.25, z); }
  for (const x of [-9, -7, -5, -3]) d.put('hedge', x, 20.6);
  const slab = paint('polished-concrete', '#bdb9b1');
  lot.paths = [
    { id: 'walk', points: [[3, 6.6], [3, 22]], width: 1.8, finish: slab },
    { id: 'deck', points: [[-4, -8.8], [-4, -10.9]], width: 3.4, finish: slab },
    { id: 'drive', points: [[11.4, 22], [11.4, -1]], width: 3.8, finish: slab },
  ];
  dressFront(lot);
  // Clean lines: grasses in planters, not a hedge along the glass.
  lot.plants = lot.plants.filter((p) => !p.auto);
  return { lot, trouble: d.trouble };
}
