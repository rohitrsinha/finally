"use client";

import { memo, useEffect } from "react";
import { ConnectionIndicator } from "@/components/ConnectionIndicator";
import { DataSourceBadge } from "@/components/DataSourceBadge";
import { Shimmer } from "@/components/Shimmer";
import { EM_DASH, fmtUsd } from "@/lib/format";
import { liveTotalValue, loadPortfolio, usePortfolioStore } from "@/lib/portfolio";
import { useTerminalStore } from "@/lib/store";

function Value({
  label,
  testId,
  value,
  error,
}: {
  label: string;
  testId: string;
  value: number | null;
  error: boolean;
}) {
  const loading = value === null && !error;
  return (
    <div className="flex flex-col items-end">
      <span className="text-[11px] font-semibold uppercase leading-[1.2] tracking-[0.08em] text-muted">
        {label}
      </span>
      <span
        data-testid={testId}
        data-loading={loading ? "true" : "false"}
        title={error && value === null ? "Could not load portfolio" : undefined}
        className="font-mono text-[16px] font-semibold leading-[1.2] text-fg"
      >
        {loading ? <Shimmer className="h-4 w-20" /> : value === null ? EM_DASH : fmtUsd(value)}
      </span>
    </div>
  );
}

const HeaderValues = memo(function HeaderValues() {
  useEffect(() => {
    void loadPortfolio();
  }, []);
  const error = usePortfolioStore((s) => s.error);
  const portfolio = usePortfolioStore((s) => s.portfolio);
  const cash = portfolio ? portfolio.cash_balance : null;
  // Primitive selector: re-renders only when the computed total changes.
  const total = useTerminalStore((s) => (portfolio ? liveTotalValue(portfolio, s.prices) : null));
  return (
    <div className="flex items-center gap-6">
      <Value label="TOTAL VALUE" testId="header-total-value" value={total} error={error} />
      <Value label="CASH" testId="header-cash" value={cash} error={error} />
    </div>
  );
});

export function Header() {
  return (
    <header className="area-header flex h-12 items-center justify-between rounded-[4px] border border-line bg-panel px-4">
      <span className="text-[16px] font-semibold leading-[1.2] text-accent">
        FinAlly
      </span>
      <div className="flex items-center gap-6">
        <HeaderValues />
        <div className="h-6 w-px bg-line" aria-hidden="true" />
        <DataSourceBadge />
        <ConnectionIndicator />
      </div>
    </header>
  );
}
