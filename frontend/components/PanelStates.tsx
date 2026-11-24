"use client";

import type { ReactNode } from "react";
import { usePortfolioStore } from "@/lib/portfolio";
import { Shimmer } from "./Shimmer";

export type PanelStatus = "loading" | "error" | "ready";

export function Loading() {
  return (
    <div data-testid="panel-loading" className="flex flex-col gap-2 p-2">
      <Shimmer className="h-4 w-full" />
      <Shimmer className="h-4 w-3/4" />
    </div>
  );
}

export function Failed() {
  return (
    <div className="flex h-full items-center justify-center text-[13px] text-muted">
      Couldn&apos;t load portfolio
    </div>
  );
}

export function pick(status: PanelStatus, ready: ReactNode): ReactNode {
  if (status === "loading") return <Loading />;
  if (status === "error") return <Failed />;
  return ready;
}

export function usePortfolioStatus(): PanelStatus {
  const portfolio = usePortfolioStore((s) => s.portfolio);
  const error = usePortfolioStore((s) => s.error);
  return portfolio ? "ready" : error ? "error" : "loading";
}
