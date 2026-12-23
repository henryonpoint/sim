import { Color } from 'three/webgpu';
import type { Finish } from '../model/types';
import { MATERIALS } from './materials';

/** Average color of the wood pictures, linear. The other pictures are stored around their own average. */
const PICTURE: Record<string, [number, number, number]> = { oak: [0.356, 0.209, 0.098], walnut: [0.402, 0.254, 0.168], bark: [0.127, 0.105, 0.063], asphalt: [0.112, 0.109, 0.098] };
const PICTURED = new Set(['planks', 'wood', 'map']);

/** What a surface looks like from across the room: one flat color. Light that bounces off it cares about nothing else. */
export function tone(f: Finish): Color {
  const spec = MATERIALS[f.material];
  const c = new Color(f.color ?? spec?.color ?? '#999');
  const p = spec?.maps && PICTURED.has(spec.kind) ? PICTURE[spec.maps] : undefined;
  if (p) {
    c.multiply(new Color().setRGB(...p));
    if (spec!.fade) { const gray = (0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]) * 2.6; c.lerp(new Color(f.color ?? spec!.color).multiplyScalar(gray), spec!.fade); }
  }
  return c;
}
