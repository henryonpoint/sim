import { ESTATE, type Zone } from '../model/city';
import modern from '../content/modern.json';
import villa from '../content/villa.json';
import type { LotDoc } from '../model/types';
import { drawHome } from './architect';
import { drawRow } from './rows';
import { drawShops } from './shops';
import { drawTower } from './towers';

/** What a generator returns: an ordinary, furnished document, its name, and what did not fit. */
export interface Drawn { lot: LotDoc; name: string; missed: string[] }

/** Draws whatever belongs on a lot in this part of the city. The same number always gives the same result. */
export function drawLot(zone: Zone, seed: number): Drawn {
  if (zone === 'homes' && seed >= ESTATE) { const k = seed % 2; return { lot: structuredClone([villa, modern][k]) as unknown as LotDoc, name: ['Italian villa', 'Modern house'][k]!, missed: [] }; }
  return { homes: (n: number) => drawHome(n), rows: drawRow, shops: drawShops, downtown: drawTower }[zone](seed);
}
