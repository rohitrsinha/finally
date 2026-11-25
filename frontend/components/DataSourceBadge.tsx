"use client";

import { useTerminalStore } from "@/lib/store";

/** Labels the prices as simulated whenever the built-in simulator is the feed. */
export function DataSourceBadge() {
  const ds = useTerminalStore((s) => s.dataSource);
  if (!ds || !ds.simulated) return null;
  const detail = ds.reason
    ? `${ds.reason}. Showing simulated prices from the built-in simulator.`
    : "Prices come from the built-in market simulator, not a live exchange feed.";
  return (
    <span
      data-testid="data-source-badge"
      data-source={ds.source}
      data-fallback={ds.reason ? "true" : "false"}
      title={detail}
      aria-label={`Simulated market data. ${detail}`}
      className="rounded-[4px] border border-accent/60 px-1.5 py-0.5 text-[11px] font-semibold uppercase leading-[1.2] tracking-[0.08em] text-accent"
    >
      {ds.reason ? "Simulated data ⚠" : "Simulated data"}
    </span>
  );
}
