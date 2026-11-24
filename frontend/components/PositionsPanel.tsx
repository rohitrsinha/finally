"use client";

import { EmptyState } from "./EmptyState";
import { Panel } from "./Panel";
import { pick, usePortfolioStatus } from "./PanelStates";

const POSITION_COLUMNS = ["TICKER", "QTY", "AVG COST", "LAST", "P&L", "CHG %"];

export function PositionsPanel() {
  const status = usePortfolioStatus();
  return (
    <Panel title="POSITIONS" testId="positions-panel">
      <div className="flex h-full flex-col">
        <div className="grid h-6 shrink-0 grid-cols-6 items-center border-b border-line px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
          {POSITION_COLUMNS.map((c, i) => (
            <span key={c} className={i === 0 ? "text-left" : "text-right"}>
              {c}
            </span>
          ))}
        </div>
        <div className="min-h-0 flex-1">
          {pick(
            status,
            <EmptyState
              testId="positions-empty"
              heading="No positions yet"
              body="Buy shares to see them here."
            />,
          )}
        </div>
      </div>
    </Panel>
  );
}
