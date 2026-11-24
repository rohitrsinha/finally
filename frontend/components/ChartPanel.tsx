"use client";

import { EmptyState } from "./EmptyState";
import { MainChart } from "./MainChart";
import { Panel } from "./Panel";
import { EM_DASH, fmtPct, fmtPrice, fmtSignedPrice, signOf } from "@/lib/format";
import { useTerminalStore } from "@/lib/store";

const SIGN_CLASS = {
  up: "text-up",
  down: "text-down",
  flat: "text-muted",
} as const;

function Strip({ ticker }: { ticker: string }) {
  const price = useTerminalStore((s) => s.prices[ticker]);
  const change = useTerminalStore((s) => s.dayChange[ticker]);
  const pct = useTerminalStore((s) => s.dayChangePct[ticker]);
  const stale = useTerminalStore((s) => s.stale);
  const known = typeof change === "number" && typeof pct === "number";
  return (
    <div className="flex h-12 shrink-0 items-baseline gap-4 border-b border-line px-3 pt-2">
      <span data-testid="chart-ticker" className="text-[16px] font-semibold">
        {ticker}
      </span>
      <span
        data-testid="chart-price"
        className={`font-mono text-[24px] font-semibold ${stale ? "opacity-60" : ""}`}
      >
        {fmtPrice(price)}
      </span>
      <span
        data-testid="chart-change"
        className={`font-mono text-[13px] ${known ? SIGN_CLASS[signOf(change)] : "text-muted"}`}
      >
        {known ? `${fmtSignedPrice(change)} (${fmtPct(pct)})` : EM_DASH}
      </span>
    </div>
  );
}

export function ChartPanel() {
  const watchlist = useTerminalStore((s) => s.watchlist);
  const selected = useTerminalStore((s) => s.selected);
  const points = useTerminalStore((s) =>
    s.selected ? (s.histVersion[s.selected] ?? 0) : 0,
  );
  const empty = selected === null || (watchlist !== null && watchlist.length === 0);

  return (
    <Panel title="CHART" right="SINCE PAGE LOAD" testId="chart-panel">
      {empty || selected === null ? (
        <EmptyState
          testId="chart-empty"
          heading="No ticker selected"
          body="Add a ticker to your watchlist to see its live chart."
        />
      ) : (
        <div className="flex h-full min-h-0 flex-col">
          <Strip ticker={selected} />
          <div className="relative min-h-0 flex-1">
            <MainChart ticker={selected} />
            {points < 2 ? (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[13px] text-muted">
                Collecting price data…
              </div>
            ) : null}
          </div>
        </div>
      )}
    </Panel>
  );
}
