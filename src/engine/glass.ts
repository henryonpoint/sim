import { AddEquation, CustomBlending, DoubleSide, FrontSide, MeshBasicNodeMaterial, OneFactor, SrcAlphaFactor, ZeroFactor } from 'three/webgpu';
import type { AmbientField } from './ambient';
import t from './tsl';

const { Fn, cameraPosition, float, max, positionWorld, normalWorld, uniform, vec3, vec4 } = t;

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
 * it only exists while you are inside, and fades as you walk up to an open door.
 */
export class GlareFilm {
  readonly tone = uniform(1);
  readonly material: MeshBasicNodeMaterial;
  constructor() {
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: FrontSide });
    m.blending = CustomBlending;
    m.blendEquation = AddEquation;
    m.blendSrc = ZeroFactor;
    m.blendDst = SrcAlphaFactor;
    m.outputNode = vec4(vec3(0), this.tone);
    this.material = m;
  }
}
