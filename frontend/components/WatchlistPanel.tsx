"use client";

import { useCallback, useEffect } from "react";
import { AddTickerForm } from "@/components/AddTickerForm";
import { EmptyState } from "@/components/EmptyState";
import { Panel } from "@/components/Panel";
import { Shimmer } from "@/components/Shimmer";
import { WatchlistRow } from "@/components/WatchlistRow";
import { fetchWatchlist } from "@/lib/api";
import { useTerminalStore } from "@/lib/store";

const COLS = "[grid-template-columns:1fr_80px_84px_72px_24px]";

export function WatchlistPanel() {
  const watchlist = useTerminalStore((s) => s.watchlist);
  const error = useTerminalStore((s) => s.watchlistError);

  const load = useCallback(() => {
    const { setWatchlist, setWatchlistError } = useTerminalStore.getState();
    fetchWatchlist()
      .then((items) => setWatchlist(items))
      .catch(() => setWatchlistError(true));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const retry = () => {
    useTerminalStore.getState().setWatchlistError(false);
    load();
  };

  let body;
  if (error && watchlist === null) {
    body = (
      <div className="flex flex-col items-center gap-2 p-6 text-center">
        <p className="text-[13px] text-fg">Couldn&apos;t load your watchlist.</p>
        <button
          type="button"
          onClick={retry}
          className="rounded-[4px] border border-line px-3 py-1 text-[13px] text-primary hover:bg-panel-hover"
        >
          Retry
        </button>
      </div>
    );
  } else if (watchlist === null) {
    body = (
      <div data-testid="watchlist-loading">
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="flex h-8 items-center px-2">
            <Shimmer className="h-4 w-full" />
          </div>
        ))}
      </div>
    );
  } else if (watchlist.length === 0) {
    body = (
      <EmptyState
        testId="watchlist-empty"
        heading="No tickers on your watchlist"
        body="Type a symbol above and press Enter to start streaming prices."
      />
    );
  } else {
    body = watchlist.map((t) => <WatchlistRow key={t} ticker={t} />);
  }

  return (
    <Panel
      title="WATCHLIST"
      testId="watchlist-panel"
      right={
        watchlist ? (
          <span className="num normal-case tracking-normal">{watchlist.length}</span>
        ) : null
      }
    >
      <AddTickerForm />
      <div
        className={`grid h-6 items-center border-b border-line px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted ${COLS}`}
      >
        <span>TICKER</span>
        <span />
        <span className="text-right">LAST</span>
        <span className="text-right">CHG %</span>
        <span />
      </div>
      {body}
    </Panel>
  );
}
