"use client";

import { ChartPanel } from "@/components/ChartPanel";
import { Panel } from "@/components/Panel";
import { PortfolioPanels } from "@/components/PortfolioPanels";

export default function Page() {
  return (
    <main className="terminal-grid">
      <header className="area-header flex h-12 items-center justify-between rounded-[4px] border border-line bg-panel px-4">
        <span className="text-[16px] font-semibold leading-[1.2] text-accent">
          FinAlly
        </span>
      </header>
      <div className="area-watch flex min-h-0 flex-col">
        <Panel title="WATCHLIST" testId="watchlist-panel" />
      </div>
      <div className="area-chart flex min-h-0 flex-col">
        <ChartPanel />
      </div>
      <div className="area-portfolio">
        <PortfolioPanels />
      </div>
    </main>
  );
}
