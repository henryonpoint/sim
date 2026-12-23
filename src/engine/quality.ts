export type QualityName = 'low' | 'medium' | 'high' | 'ultra';

export interface Quality {
  name: QualityName;
  ao: boolean;
  aoScale: number;
  aoSamples: number;
  bloom: boolean;
  shadow: number;
  scale: number;
  maxPixelRatio: number;
  probeSpacing: number;
  /** Probes rebaked per frame while light is changing. */
  probeBudget: number;
  sky: number;
}

export const QUALITY: Record<QualityName, Quality> = {
  low: { name: 'low', ao: false, aoScale: 0.5, aoSamples: 8, bloom: false, shadow: 1024, scale: 1, maxPixelRatio: 1, probeSpacing: 0.9, probeBudget: 8, sky: 1024 },
  medium: { name: 'medium', ao: false, aoScale: 0.5, aoSamples: 12, bloom: true, shadow: 1536, scale: 1, maxPixelRatio: 1.25, probeSpacing: 0.7, probeBudget: 8, sky: 2048 },
  high: { name: 'high', ao: true, aoScale: 0.5, aoSamples: 16, bloom: true, shadow: 3072, scale: 1, maxPixelRatio: 1.5, probeSpacing: 0.55, probeBudget: 16, sky: 2048 },
  ultra: { name: 'ultra', ao: true, aoScale: 1, aoSamples: 16, bloom: true, shadow: 4096, scale: 1, maxPixelRatio: 2, probeSpacing: 0.45, probeBudget: 24, sky: 4096 },
};
