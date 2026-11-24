"use client";

import { EmptyState } from "./EmptyState";
import { Panel } from "./Panel";
import { Loading, usePortfolioStatus } from "./PanelStates";
import { PositionsHeader, PositionsTable } from "./PositionsTable";
import { loadPortfolio, usePortfolioStore } from "@/lib/portfolio";

function PositionsError() {
  return (
    <div
      data-testid="positions-error"
      className="flex h-full flex-col items-center justify-center gap-1 text-[13px] text-muted"
    >
      <span>Couldn&apos;t load portfolio</span>
      <button
        type="button"
        data-testid="positions-retry"
        onClick={() => void loadPortfolio()}
        className="text-primary hover:underline"
      >
        Retry
      </button>
    </div>
  );
}

export function PositionsPanel() {
  const status = usePortfolioStatus();
  const count = usePortfolioStore((s) => s.portfolio?.positions.length ?? null);

  let body;
  if (status === "loading") body = <Loading />;
  else if (status === "error") body = <PositionsError />;
  else if (!count)
    body = (
      <EmptyState
        testId="positions-empty"
        heading="No positions yet"
        body="Buy shares to see them here."
      />
    );
  else body = <PositionsTable />;

  return (
    <Panel
      title="POSITIONS"
      testId="positions-panel"
      right={
        status === "ready" ? (
          <span data-testid="positions-count" className="num">
            {count ?? 0}
          </span>
        ) : undefined
      }
    >
      <div className="h-full overflow-x-auto">
        <div className="flex h-full min-w-[620px] flex-col">
          <PositionsHeader />
          <div className="min-h-0 flex-1">{body}</div>
        </div>
      </div>
    </Panel>
  );
}
