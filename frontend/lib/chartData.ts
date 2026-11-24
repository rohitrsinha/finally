import type { UTCTimestamp } from "lightweight-charts";

export type ChartPoint = { time: UTCTimestamp; value: number };

// Bucket server timestamps to strictly ascending integer seconds, last price wins.
export function bucketBySecond(hist: { t: number[]; p: number[] }): ChartPoint[] {
  const out: ChartPoint[] = [];
  let lastSec = -Infinity;
  for (let i = 0; i < hist.t.length; i++) {
    const sec = Math.max(Math.floor(hist.t[i]), lastSec);
    if (sec === lastSec && out.length > 0) {
      out[out.length - 1].value = hist.p[i];
    } else {
      out.push({ time: sec as UTCTimestamp, value: hist.p[i] });
    }
    lastSec = sec;
  }
  return out;
}

// Live bar time can never go backwards (series.update throws on older times).
export function nextBarTime(lastTime: number | null, ts: number): number {
  return lastTime === null ? Math.floor(ts) : Math.max(lastTime, Math.floor(ts));
}
