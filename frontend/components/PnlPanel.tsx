"use client";

import { EmptyState } from "./EmptyState";
import { Panel } from "./Panel";
import { pick, usePortfolioStatus } from "./PanelStates";

export function PnlPanel() {
  const status = usePortfolioStatus();
  return (
    <Panel title="P&L" testId="pnl-panel">
      {pick(
        status,
        <EmptyState
          testId="pnl-empty"
          heading="No history yet"
          body="Portfolio value over time will appear here."
        />,
      )}
    </Panel>
  );
}
