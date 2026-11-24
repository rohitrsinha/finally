"use client";

import { useEffect } from "react";
import { loadHistory, useHistoryStore } from "@/lib/history";
import { usePortfolioStore } from "@/lib/portfolio";
import { EmptyState } from "./EmptyState";
import { Loading } from "./PanelStates";
import { Panel } from "./Panel";
import { PnlChart } from "./PnlChart";

const REFRESH_MS = 30_000;

export function PnlPanel() {
  const history = useHistoryStore((s) => s.history);
  const error = useHistoryStore((s) => s.error);
  const fillSeq = usePortfolioStore((s) => s.lastFill?.seq);
  const hasPortfolio = usePortfolioStore((s) => s.portfolio !== null);

  useEffect(() => {
    void loadHistory();
  }, [fillSeq]);

  useEffect(() => {
    const id = setInterval(() => void loadHistory(), REFRESH_MS);
    return () => clearInterval(id);
  }, []);

  let body;
  if (!history && error) {
    body = (
      <div
        data-testid="pnl-error"
        className="flex h-full flex-col items-center justify-center gap-1 text-[13px] text-muted"
      >
        <span>Couldn&apos;t load history</span>
        <button
          type="button"
          data-testid="pnl-retry"
          onClick={() => void loadHistory()}
          className="text-[#209dd7] underline"
        >
          Retry
        </button>
      </div>
    );
  } else if (!history) {
    body = <Loading />;
  } else if (history.snapshots.length === 0) {
    body = (
      <EmptyState
        testId="pnl-empty"
        heading="No history yet"
        body="Portfolio value over time will appear here."
      />
    );
  } else {
    const waiting = history.snapshots.length + (hasPortfolio ? 1 : 0) < 2;
    body = (
      <div className="relative h-full min-h-[120px] w-full">
        <PnlChart history={history} />
        {waiting ? (
          <div
            data-testid="pnl-waiting"
            className="pointer-events-none absolute inset-0 flex items-center justify-center text-[13px] text-muted"
          >
            Collecting portfolio history…
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <Panel title="P&L" testId="pnl-panel" right="SINCE START">
      {body}
    </Panel>
  );
}
