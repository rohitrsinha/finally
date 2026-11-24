"use client";

import { memo, type KeyboardEvent } from "react";
import { PriceCell } from "@/components/PriceCell";
import { Sparkline } from "@/components/Sparkline";
import { fmtPct, signOf } from "@/lib/format";
import { useTerminalStore } from "@/lib/store";

const SIGN_CLASS = {
  up: "text-up",
  down: "text-down",
  flat: "text-muted",
} as const;

function WatchlistRowImpl({ ticker }: { ticker: string }) {
  const selected = useTerminalStore((s) => s.selected === ticker);
  const pct = useTerminalStore((s) => s.dayChangePct[ticker]);
  const stale = useTerminalStore((s) => s.stale);
  const select = useTerminalStore((s) => s.select);

  const sign = signOf(pct);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      select(ticker);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      data-testid={`watchlist-row-${ticker}`}
      data-selected={selected ? "true" : "false"}
      data-pending="false"
      onClick={() => select(ticker)}
      onKeyDown={onKeyDown}
      className={`relative grid h-8 cursor-pointer items-center px-2 transition-colors duration-100 [grid-template-columns:1fr_80px_84px_72px_24px] ${
        selected ? "bg-panel-selected" : "hover:bg-panel-hover"
      }`}
    >
      {selected ? (
        <span className="absolute inset-y-0 left-0 w-0.5 bg-primary" aria-hidden="true" />
      ) : null}
      <span
        data-testid={`watchlist-ticker-${ticker}`}
        className="text-[13px] font-semibold text-fg"
      >
        {ticker}
      </span>
      <div className="h-6 w-20">
        <Sparkline ticker={ticker} />
      </div>
      <PriceCell ticker={ticker} />
      <div
        data-testid={`change-${ticker}`}
        data-sign={sign}
        className={`num text-right text-[13px] transition-opacity duration-200 ${SIGN_CLASS[sign]} ${
          stale ? "opacity-60" : ""
        }`}
      >
        {fmtPct(pct)}
      </div>
      <div className="w-6" data-slot="remove" />
    </div>
  );
}

export const WatchlistRow = memo(WatchlistRowImpl);
