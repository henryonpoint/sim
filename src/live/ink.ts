import { BackSide, MeshBasicNodeMaterial, MeshLambertNodeMaterial, PhongLightingModel } from 'three/webgpu';
import t, { type N } from '../engine/tsl';

const { cameraPosition, diffuseColor, length, normalLocal, normalView, positionLocal, positionWorld, smoothstep } = t;

/** Drawn light: a surface is in the sun or it is not, with a crisp edge between the two. Light from all around stays soft. */
class DrawnLight extends PhongLightingModel {
  constructor() { super(false); }
  override direct({ lightDirection, lightColor, reflectedLight }: { lightDirection: N; lightColor: N; reflectedLight: { directDiffuse: N } }): void {
    const facing = normalView.dot(lightDirection);
    const lit = smoothstep(0.06, 0.13, facing).mul(0.62).add(smoothstep(0.62, 0.7, facing).mul(0.1));
    reflectedLight.directDiffuse.addAssign(lit.mul(lightColor).mul(diffuseColor.rgb).mul(1 / Math.PI));
  }
}
export class DrawnMaterial extends MeshLambertNodeMaterial {
  override setupLightingModel(): PhongLightingModel { return new DrawnLight(); }
}

/** The ink line around a figure: the figure once more, a hair bigger, seen from behind, in a dark shade of its own colors. */
export function inkLine(before: () => void, color: N, fine: () => N, back: () => N): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ side: BackSide });
  m.positionNode = t.Fn(() => {
    before();
    // About as wide on the screen from near and far.
    const wide = length(cameraPosition.sub(positionWorld)).mul(0.0011).clamp(0.0009, 0.0045).mul(fine());
    // On the face it lies a little behind, so that only the outline is drawn: chin, cheek and a nose seen from the side.
    const from = t.modelWorldMatrixInverse.mul(t.vec4(cameraPosition, 1)).xyz;
    return positionLocal.add(normalLocal.normalize().mul(wide)).add(positionLocal.sub(from).normalize().mul(back()));
  })();
  m.colorNode = color;
  return m;
}
