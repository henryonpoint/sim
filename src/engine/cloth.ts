import { MeshPhysicalNodeMaterial, PhysicalLightingModel } from 'three/webgpu';
import type { AmbientField } from './ambient';
import t, { type N } from './tsl';

const { diffuseColor, normalView, normalWorld, positionWorld, max } = t;

/** Thin cloth: light landing on the far side glows through, tinted by the weave. */
class ThroughModel extends (PhysicalLightingModel as unknown as new (...a: boolean[]) => N) {
  constructor(private readonly share: number, sheen: boolean) { super(false, sheen); }
  direct(input: N, builder: N): void {
    super.direct(input, builder);
    const back = max(normalView.dot(input.lightDirection).negate(), 0);
    input.reflectedLight.directDiffuse.addAssign(back.mul(input.lightColor).mul(diffuseColor.rgb).mul(this.share / Math.PI));
  }
}

export class ClothMaterial extends MeshPhysicalNodeMaterial {
  share = 0.4;
  field: AmbientField | null = null;
  override setupLightingModel(): never {
    return new ThroughModel(this.share, this.useSheen) as never;
  }
  /** The same glow from the room and sky behind it. */
  ambientGlow(base: N): N {
    return this.field!.irradianceAt(positionWorld, normalWorld.negate()).mul(base).mul(this.share / Math.PI);
  }
}
