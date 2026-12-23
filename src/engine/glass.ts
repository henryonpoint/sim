import { AddEquation, CustomBlending, DoubleSide, FrontSide, MeshBasicNodeMaterial, OneFactor, SrcAlphaFactor, SrcColorFactor, ZeroFactor } from 'three/webgpu';
import type { AmbientField } from './ambient';
import t from './tsl';

const { Fn, cameraPosition, float, max, mix, positionWorld, normalWorld, uniform, vec3, vec4 } = t;

/**
 * Window glass: reflects whatever is on the viewer's side of the pane and lets
 * the rest through. By day you see out; at night the lit room looks back at you.
 */
export function glassMaterial(ambient: AmbientField): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
  m.blending = CustomBlending;
  m.blendEquation = AddEquation;
  m.blendSrc = OneFactor;
  m.blendDst = SrcAlphaFactor;
  m.outputNode = Fn(() => {
    const view = cameraPosition.sub(positionWorld).normalize().toVar();
    const n = normalWorld.mul(normalWorld.dot(view).sign()).toVar();
    const c = max(n.dot(view), 0).toVar();
    // Two surfaces of ordinary float glass.
    const f = float(0.077).add(float(0.923).mul(c.oneMinus().pow(5))).toVar();
    const r = view.negate().reflect(n);
    const light = ambient.radianceAt(positionWorld.add(n.mul(0.2)), r, float(0.02), n);
    return vec4(light.mul(f), f.oneMinus().mul(0.93));
  })();
  return m;
}

/**
 * Photographers put gray film over windows so a room and its view both look
 * right in one picture. Eyes do the same thing on their own. This is that film:
 * from inside it calms the daylight, and fades as you walk up to an open door;
 * from outside at night it keeps lit windows a warm glow instead of plain white.
 */
export class GlareFilm {
  readonly tone = uniform(1);
  /** Warmth of windows seen from outside, 0 to 1. */
  readonly glow = uniform(0);
  readonly window = this.make(true);
  /** A door leaf stands behind its film from outside, so there it only works from inside. */
  readonly door = this.make(false);

  private make(both: boolean): MeshBasicNodeMaterial {
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: both ? DoubleSide : FrontSide });
    m.blending = CustomBlending;
    m.blendEquation = AddEquation;
    m.blendSrc = ZeroFactor;
    m.blendDst = SrcColorFactor;
    m.outputNode = vec4(mix(vec3(1), vec3(1.08, 0.88, 0.64), this.glow).mul(this.tone), 1);
    return m;
  }
}
