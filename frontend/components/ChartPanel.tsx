import { EmptyState } from "./EmptyState";
import { Panel } from "./Panel";

// Plan 01-07 adds the live Lightweight Charts view into this panel.
export function ChartPanel() {
  return (
    <Panel title="CHART" right="SINCE PAGE LOAD" testId="chart-panel">
      <EmptyState
        testId="chart-empty"
        heading="No ticker selected"
        body="Add a ticker to your watchlist to see its live chart."
      />
    </Panel>
  );
}
