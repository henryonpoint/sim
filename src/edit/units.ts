const FOOT = 0.3048;
const INCH = 0.0254;

export function length(m: number, metric: boolean): string {
  if (metric) return `${m.toFixed(2)} m`;
  const inches = Math.round(m / INCH);
  return `${Math.floor(inches / 12)}′ ${inches % 12}″`;
}
export function area(m2: number, metric: boolean): string {
  return metric ? `${m2.toFixed(1)} m²` : `${Math.round(m2 / (FOOT * FOOT))} sq ft`;
}
/** Reads what people type for a length: 12, 12 6, 12'6", 3.5. Plain numbers are feet, or meters in metric. */
export function readLength(text: string, metric: boolean): number | null {
  const n = (text.match(/\d+(\.\d+)?/g) ?? []).map(Number);
  if (!n.length) return null;
  const m = metric ? n[0]! : n[0]! * FOOT + (n[1] ?? 0) * INCH;
  return m > 0 ? m : null;
}
export const gridStep = (metric: boolean) => (metric ? 0.1 : INCH * 6);
