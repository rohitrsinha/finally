import { EmptyState } from "./EmptyState";
import { Panel } from "./Panel";

const POSITION_COLUMNS = ["TICKER", "QTY", "AVG COST", "LAST", "P&L", "CHG %"];

// Plan 01-08 adds loading/error wiring.
export function PortfolioPanels() {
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
            <EmptyState
              testId="positions-empty"
              heading="No positions yet"
              body="Buy shares to see them here."
            />
          </div>
        </div>
      </Panel>
      <Panel title="HEATMAP" testId="heatmap-panel">
        <EmptyState
          testId="heatmap-empty"
          heading="Nothing to map yet"
          body="Positions appear here, sized by weight and colored by P&L."
        />
      </Panel>
      <Panel title="P&L" testId="pnl-panel">
        <EmptyState
          testId="pnl-empty"
          heading="No history yet"
          body="Portfolio value over time will appear here."
        />
      </Panel>
    </>
  );
}
