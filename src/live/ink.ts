import { MeshLambertNodeMaterial, PhongLightingModel } from 'three/webgpu';
import t, { type N } from '../engine/tsl';

const { diffuseColor, normalView, smoothstep } = t;

/** Drawn light: soft and bright all around, the way the people were painted. */
class DrawnLight extends PhongLightingModel {
  constructor() { super(false); }
  override direct({ lightDirection, lightColor, reflectedLight }: { lightDirection: N; lightColor: N; reflectedLight: { directDiffuse: N } }): void {
    const facing = normalView.dot(lightDirection);
    // Everything drawn is light already; the sun only rounds it off, without a hard edge anywhere.
    const lit = smoothstep(-0.7, 0.75, facing).mul(0.4).add(0.3);
    reflectedLight.directDiffuse.addAssign(lit.mul(lightColor).mul(diffuseColor.rgb).mul(1 / Math.PI));
  }
}
export class DrawnMaterial extends MeshLambertNodeMaterial {
  override setupLightingModel(): PhongLightingModel { return new DrawnLight(); }
}

