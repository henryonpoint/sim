import type { Finish } from '../model/types';
import type { Kit } from './kit';

type F = Record<string, Finish>;
const DARK: Finish = { material: 'steel', color: '#3a3c3e' };
const SCREEN: Finish = { material: 'black-glass' };

/** Things for lobbies and offices. */
export const OFFICE: Record<string, (k: Kit, f: F, p: Record<string, number>) => void> = {
  reception(k, f) {
    // Visitors stand at +Z, where the counter is high; whoever works here sits behind it at -Z.
    k.box(f.wood!, [0, 0.52, 0.28], [2.5, 1.0, 0.1], 0.006, 1);
    for (let i = 0; i < 20; i++) k.box(f.wood!, [-1.19 + i * 0.1253, 0.54, 0.34], [0.05, 0.96, 0.022], 0.004, 1);
    k.box(DARK, [0, 0.03, 0.27], [2.44, 0.06, 0.1], 0, 0);
    k.box(f.top!, [0, 1.09, 0.25], [2.6, 0.05, 0.3], 0.008, 0);
    for (const x of [-1.22, 1.22]) k.box(f.wood!, [x, 0.53, -0.07], [0.06, 1.06, 0.62], 0.006, 1);
    k.box(f.top!, [0, 0.735, -0.08], [2.38, 0.035, 0.6], 0.005, 0);
    k.box(f.wood!, [-0.85, 0.36, -0.08], [0.6, 0.72, 0.5], 0.006, 1);
    k.box(DARK, [0.35, 0.765, -0.02], [0.2, 0.014, 0.15], 0.003, 0);
    k.box(DARK, [0.35, 0.84, 0.02], [0.03, 0.15, 0.02], 0, 1);
    k.box(SCREEN, [0.35, 0.99, 0.03], [0.5, 0.17, 0.022], 0.004, 0);
    k.turned(f.metal!, [[0.0001, 0], [0.05, 0], [0.052, 0.012], [0.04, 0.04], [0.012, 0.052], [0.0001, 0.054]], [0.95, 1.115, 0.25], 16);
  },
  'office-desk'(k, f) {
    k.box(f.wood!, [0, 0.725, 0], [1.5, 0.03, 0.75], 0.006, 0);
    for (const x of [-0.7, 0.7]) {
      for (const z of [-0.3, 0.3]) k.box(f.metal!, [x, 0.355, z], [0.045, 0.71, 0.045], 0.004, 1);
      k.box(f.metal!, [x, 0.03, 0], [0.045, 0.04, 0.64], 0.003, 2);
    }
    k.box(f.metal!, [0, 0.52, -0.31], [1.36, 0.34, 0.018], 0.002, 0);
    k.box(f.wood!, [0.46, 0.5, 0.02], [0.4, 0.4, 0.56], 0.006, 0);
    for (const y of [0.4, 0.6]) k.box(f.metal!, [0.46, y, 0.31], [0.14, 0.014, 0.014], 0, 0);
    // The screen, its foot, and what lies in front of it.
    k.box(DARK, [-0.12, 0.747, -0.14], [0.26, 0.012, 0.18], 0.004, 0);
    k.box(DARK, [-0.12, 0.85, -0.18], [0.045, 0.2, 0.025], 0.003, 1);
    k.box(DARK, [-0.12, 1.0, -0.16], [0.64, 0.37, 0.026], 0.006, 0);
    k.sink.quad(SCREEN, [[-0.425, 0.83, -0.146], [0.185, 0.83, -0.146], [0.185, 1.17, -0.146], [-0.425, 1.17, -0.146]], [0, 0, 1], [[0, 0], [0.6, 0], [0.6, 0.34], [0, 0.34]]);
    k.box({ material: 'enamel', color: '#e4e1d9' }, [-0.12, 0.748, 0.14], [0.42, 0.014, 0.13], 0.004, 0);
    k.box({ material: 'enamel', color: '#e4e1d9' }, [0.2, 0.751, 0.14], [0.06, 0.02, 0.1], 0.008, 2);
    k.turned(f.cup!, [[0.0001, 0], [0.036, 0], [0.04, 0.09], [0.035, 0.09], [0.032, 0.01], [0.0001, 0.01]], [-0.58, 0.74, 0.05], 16);
  },
  'office-chair'(k, f) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      k.bar(f.metal!, [0, 0.09, 0], [Math.sin(a) * 0.27, 0.06, Math.cos(a) * 0.27], 0.02, 0.013, 8);
      k.bar(DARK, [Math.sin(a) * 0.27 - 0.018, 0.028, Math.cos(a) * 0.27], [Math.sin(a) * 0.27 + 0.018, 0.028, Math.cos(a) * 0.27], 0.028, 0.028, 10);
    }
    k.bar(f.metal!, [0, 0.08, 0], [0, 0.42, 0], 0.024, 0.02, 10);
    k.soft(f.fabric!, [0, 0.46, 0.02], [0.5, 0.09, 0.48], 0.035, 0.01);
    k.box(DARK, [0, 0.58, -0.25], [0.07, 0.3, 0.02], 0.003, 1);
    k.soft(f.fabric!, [0, 0.77, -0.235], [0.46, 0.42, 0.06], 0.028, 0.01);
    for (const x of [-0.27, 0.27]) { k.box(DARK, [x, 0.57, 0], [0.025, 0.2, 0.03], 0.003, 1); k.box(DARK, [x, 0.68, 0.02], [0.05, 0.025, 0.26], 0.008, 2); }
  },
  'meeting-table'(k, f) {
    k.box(f.top!, [0, 0.732, 0], [2.6, 0.036, 1.1], 0.012, 0);
    for (const x of [-0.8, 0.8]) {
      k.box(f.metal!, [x, 0.365, 0], [0.09, 0.7, 0.5], 0.008, 1);
      k.box(f.metal!, [x, 0.02, 0], [0.12, 0.04, 0.8], 0.006, 2);
    }
    k.box(DARK, [0, 0.754, 0], [0.34, 0.01, 0.14], 0, 0);
  },
  'book-stack'(k, f) {
    // A shelf for a library, full of books on both sides.
    for (const x of [-0.98, 0.98]) k.box(f.wood!, [x, 1, 0], [0.04, 2, 0.6], 0.004, 1);
    for (const y of [0.06, 0.54, 1.02, 1.5, 1.98]) k.box(f.wood!, [0, y, 0], [1.92, 0.04, 0.58], 0, 0);
    k.box(f.wood!, [0, 1, 0], [1.92, 1.9, 0.02], 0, 1);
    const covers = [f.books!, ...['#b4654a', '#d9b45c', '#5f7f86', '#7f8a5c', '#6d5a78', '#e4dccb'].map((color): Finish => ({ material: 'clay', color }))];
    let n = 7;
    const next = () => (n = (n * 73 + 41) % 1009) / 1009;
    for (const side of [-1, 1]) for (const y of [0.08, 0.56, 1.04, 1.52]) for (let x = -0.94; x < 0.78;) {
      // A few of the same cover in a row, sometimes a gap.
      const w = 0.09 + next() * 0.13;
      const h = 0.27 + next() * 0.12;
      if (next() > 0.12) k.box(covers[Math.floor(next() * covers.length)]!, [x + w / 2, y + h / 2, side * 0.16], [w - 0.006, h, 0.2], 0, 1);
      x += w;
    }
  },
};
