export type QualityName = 'lite' | 'low' | 'medium' | 'high' | 'ultra';

export interface Quality {
  name: QualityName;
  ao: boolean;
  aoScale: number;
  aoSamples: number;
  bloom: boolean;
  shadow: number;
  scale: number;
  maxPixelRatio: number;
  /** Small screens may be drawn sharper than maxPixelRatio, up to this many pixels in all. */
  pixels: number;
  probeSpacing: number;
  /** Probes rebaked per frame while light is changing. */
  probeBudget: number;
  sky: number;
  /** Smoothing of edges when there is no other. */
  samples: number;
  /** Size of the shadow map used only for measuring light. */
  bakeShadow: number;
  trees: number;
  /** Lamps that may shine at once, and how many of those cast shadows. */
  lamps: [number, number];
}

export const QUALITY: Record<QualityName, Quality> = {
  lite: { name: 'lite', ao: false, aoScale: 0.5, aoSamples: 8, bloom: false, shadow: 1024, scale: 1, maxPixelRatio: 1, pixels: 4.5e5, probeSpacing: 1.3, probeBudget: 4, sky: 512, samples: 0, bakeShadow: 1024, trees: 44, lamps: [4, 0] },
  low: { name: 'low', ao: false, aoScale: 0.5, aoSamples: 8, bloom: false, shadow: 2048, scale: 1, maxPixelRatio: 1, pixels: 8e5, probeSpacing: 0.9, probeBudget: 8, sky: 1024, samples: 4, bakeShadow: 1024, trees: 66, lamps: [6, 0] },
  medium: { name: 'medium', ao: false, aoScale: 0.5, aoSamples: 12, bloom: true, shadow: 3072, scale: 1, maxPixelRatio: 1.25, pixels: 0, probeSpacing: 0.7, probeBudget: 8, sky: 2048, samples: 4, bakeShadow: 2048, trees: 130, lamps: [6, 0] },
  high: { name: 'high', ao: true, aoScale: 0.5, aoSamples: 16, bloom: true, shadow: 4096, scale: 1, maxPixelRatio: 1.5, pixels: 0, probeSpacing: 0.55, probeBudget: 16, sky: 2048, samples: 0, bakeShadow: 2048, trees: 130, lamps: [6, 2] },
  ultra: { name: 'ultra', ao: true, aoScale: 1, aoSamples: 16, bloom: true, shadow: 4096, scale: 1, maxPixelRatio: 2, pixels: 0, probeSpacing: 0.45, probeBudget: 24, sky: 4096, samples: 0, bakeShadow: 2048, trees: 130, lamps: [6, 2] },
};
/** Everything a phone or a weak computer draws. */
export const isLight = (q: Quality) => q.name === 'low' || q.name === 'lite';
