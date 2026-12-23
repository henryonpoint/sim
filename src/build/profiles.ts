import type { Profile } from './solids';

const arc = (cx: number, cy: number, r: number, from: number, to: number, n = 6): Profile =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / n) * Math.PI) / 180;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  });

/** 5 1/2 inch baseboard with an eased cap and a small shoe at the floor. [out, up] */
export const BASEBOARD: Profile = [
  [0.028, 0], ...arc(0.016, 0.006, 0.012, 0, 90, 2), [0.0145, 0.019],
  [0.0145, 0.112], ...arc(0.0105, 0.114, 0.004, 0, 60, 1), [0.009, 0.124], ...arc(0.005, 0.134, 0.005, 0, 90, 2), [0, 0.14],
];

/** 4 1/4 inch crown, drawn from the wall down edge up to the ceiling. Up is negative: it hangs from the ceiling. */
export const CROWN: Profile = [
  [0, -0.095], [0.008, -0.095], [0.008, -0.088],
  ...arc(0.05, -0.088, 0.042, 180, 118, 3).map(([o, u]): [number, number] => [o, u]),
  ...arc(0.02, -0.0105, 0.045, -62, -10, 3).map(([o, u]): [number, number] => [o + 0.0085, u]),
  [0.073, -0.012], [0.08, -0.012], [0.08, 0],
];

/** 3 1/2 inch casing around doors and windows: flat field, small bead at the opening, thicker back edge. */
export const CASING: Profile = ([
  [0.004, 0], [0.004, 0.009], ...arc(0.009, 0.009, 0.005, 180, 60, 2), [0.0135, 0.0115],
  [0.07, 0.0145], [0.0725, 0.0185], ...arc(0.088, 0.0175, 0.004, 90, 0, 2), [0.092, 0],
] as Profile).reverse();

/** Flat outside trim board with an eased edge. */
export const BOARD: Profile = ([[0, 0], [0, 0.02], [0.003, 0.023], [0.105, 0.023], [0.108, 0.02], [0.108, 0]] as Profile).reverse();
