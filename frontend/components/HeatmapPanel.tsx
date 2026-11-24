"use client";

import { usePortfolioStore } from "@/lib/portfolio";
import { EmptyState } from "./EmptyState";
import { Heatmap } from "./Heatmap";
import { Panel } from "./Panel";
import { pick, usePortfolioStatus } from "./PanelStates";

export function HeatmapPanel() {
  const status = usePortfolioStatus();
  const count = usePortfolioStore((s) => s.portfolio?.positions.length ?? 0);
  return (
    <Panel title="HEATMAP" testId="heatmap-panel">
      {pick(
        status,
        count === 0 ? (
          <EmptyState
            testId="heatmap-empty"
            heading="Nothing to map yet"
            body="Positions appear here, sized by weight and colored by P&L."
          />
        ) : (
          <Heatmap />
        ),
      )}
    </Panel>
  );
}
