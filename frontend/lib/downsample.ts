/** Bucket by index keeping the last value of each bucket. */
export function downsampleLast(values: number[], maxPoints: number): number[] {
  const n = values.length;
  if (n <= maxPoints) return values.slice();
  const out: number[] = [];
  for (let b = 0; b < maxPoints; b++) {
    const end = Math.floor(((b + 1) * n) / maxPoints) - 1;
    out.push(values[Math.max(end, 0)]);
  }
  return out;
}

export function toPolylinePoints(
  values: number[],
  width: number,
  height: number,
  padRatio = 0.08,
): string {
  const n = values.length;
  if (n === 0) return "";
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const pad = height * padRatio;
  const usable = height - 2 * pad;
  const range = max - min;
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? 0 : (i / (n - 1)) * width;
    const y = range === 0 ? height / 2 : pad + (1 - (values[i] - min) / range) * usable;
    pts.push(`${+x.toFixed(2)},${+y.toFixed(2)}`);
  }
  return pts.join(" ");
}
