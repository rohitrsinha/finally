"use client";

import { useEffect } from "react";
import { ChartPanel } from "@/components/ChartPanel";
import { Header } from "@/components/Header";
import { PortfolioPanels } from "@/components/PortfolioPanels";
import { TradeBar } from "@/components/TradeBar";
import { WatchlistPanel } from "@/components/WatchlistPanel";
import { ensureStream } from "@/lib/stream";

export default function Page() {
  // One app-wide EventSource; never closed from effect cleanup (StrictMode-safe).
  useEffect(() => {
    ensureStream();
  }, []);

  return (
    <main className="terminal-grid">
      <Header />
      <div className="area-watch flex min-h-0 flex-col">
        <WatchlistPanel />
      </div>
      <div className="area-chart flex min-h-0 flex-col">
        <ChartPanel />
      </div>
      <div className="area-trade" data-testid="trade-area">
        <TradeBar />
      </div>
      <div className="area-portfolio">
        <PortfolioPanels />
      </div>
    </main>
  );
}
