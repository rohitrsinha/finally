"use client";

import { useEffect, type ReactNode } from "react";
import { loadPortfolio, usePortfolioStore } from "@/lib/portfolio";
import { EmptyState } from "./EmptyState";
import { Panel } from "./Panel";
import { Shimmer } from "./Shimmer";

const POSITION_COLUMNS = ["TICKER", "QTY", "AVG COST", "LAST", "P&L", "CHG %"];

type Status = "loading" | "error" | "ready";

function Loading() {
  return (
    <div data-testid="panel-loading" className="flex flex-col gap-2 p-2">
      <Shimmer className="h-4 w-full" />
      <Shimmer className="h-4 w-3/4" />
    </div>
  );
}

function Failed() {
  return (
    <div className="flex h-full items-center justify-center text-[13px] text-muted">
      Couldn&apos;t load portfolio
    </div>
  );
}

function pick(status: Status, ready: ReactNode): ReactNode {
  if (status === "loading") return <Loading />;
  if (status === "error") return <Failed />;
  return ready;
}

export function PortfolioPanels() {
  useEffect(() => {
    void loadPortfolio();
  }, []);
  const portfolio = usePortfolioStore((s) => s.portfolio);
  const error = usePortfolioStore((s) => s.error);
  const status: Status = portfolio ? "ready" : error ? "error" : "loading";

  return (
    <>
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
      <Panel title="HEATMAP" testId="heatmap-panel">
        {pick(
          status,
          <EmptyState
            testId="heatmap-empty"
            heading="Nothing to map yet"
            body="Positions appear here, sized by weight and colored by P&L."
          />,
        )}
      </Panel>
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
    </>
  );
}
