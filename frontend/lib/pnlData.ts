import type { UTCTimestamp } from "lightweight-charts";
import { bucketBySecond, type ChartPoint } from "@/lib/chartData";
import type { HistoryPoint } from "@/lib/history";

export function toChartPoints(snapshots: HistoryPoint[]): ChartPoint[] {
  return bucketBySecond({
    t: snapshots.map((s) => s.time),
    p: snapshots.map((s) => s.total_value),
  });
}

/** Dotted "now" tail from the last snapshot to the live total (strictly ascending). */
export function liveTail(
  last: ChartPoint | null,
  nowSec: number,
  liveValue: number,
): ChartPoint[] {
  if (!last || !Number.isFinite(liveValue)) return [];
  const time = Math.max(Math.floor(nowSec), last.time + 1) as UTCTimestamp;
  return [last, { time, value: liveValue }];
}
