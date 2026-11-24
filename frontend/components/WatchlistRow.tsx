"use client";

import { memo, useEffect, useState, type KeyboardEvent, type MouseEvent } from "react";
import { PriceCell } from "@/components/PriceCell";
import { Sparkline } from "@/components/Sparkline";
import { removeTicker } from "@/lib/api";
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
  const pending = useTerminalStore(
    (s) => s.watchlist !== null && s.prices[ticker] === undefined,
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!failed) return;
    const id = setTimeout(() => setFailed(false), 3000);
    return () => clearTimeout(id);
  }, [failed]);

  const onRemove = async (e: MouseEvent) => {
    e.stopPropagation();
    try {
      await removeTicker(ticker);
      useTerminalStore.getState().removeWatchlistTicker(ticker);
    } catch {
      setFailed(true);
    }
  };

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
      data-pending={pending ? "true" : "false"}
      onClick={() => select(ticker)}
      onKeyDown={onKeyDown}
      className={`group relative grid h-8 cursor-pointer items-center px-2 transition-colors duration-100 [grid-template-columns:1fr_80px_84px_72px_24px] ${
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
      {pending ? (
        <div className="flex h-6 w-20 items-center gap-1">
          <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            PENDING
          </span>
        </div>
      ) : (
        <div className="h-6 w-20">
          <Sparkline ticker={ticker} />
        </div>
      )}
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
      <div className="w-6" data-slot="remove">
        <button
          type="button"
          data-testid={`watchlist-remove-${ticker}`}
          aria-label={`Remove ${ticker} from watchlist`}
          onClick={onRemove}
          className="flex h-6 w-6 items-center justify-center text-muted opacity-0 hover:text-down focus:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      {failed ? (
        <span className="absolute bottom-0 left-2 text-[11px] leading-none text-down">
          Couldn&apos;t remove {ticker}. Try again.
        </span>
      ) : null}
    </div>
  );
}

export const WatchlistRow = memo(WatchlistRowImpl);
