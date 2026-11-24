"use client";

import { useEffect } from "react";
import { loadPortfolio } from "@/lib/portfolio";
import { HeatmapPanel } from "./HeatmapPanel";
import { PnlPanel } from "./PnlPanel";
import { PositionsPanel } from "./PositionsPanel";

export function PortfolioPanels() {
  useEffect(() => {
    void loadPortfolio();
  }, []);

  return (
    <>
      <PositionsPanel />
      <HeatmapPanel />
      <PnlPanel />
    </>
  );
}
