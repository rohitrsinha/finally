"use client";

import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  EM_DASH,
  fmtPct,
  fmtPrice,
  fmtQty,
  fmtSignedUsd,
  fmtUsd,
  signOf,
} from "@/lib/format";
import { usePortfolioStore, type Position } from "@/lib/portfolio";
import { useTerminalStore } from "@/lib/store";
import { valuePositions } from "@/lib/valuation";

const SIGN_CLASS = {
  up: "text-up",
  down: "text-down",
  flat: "text-muted",
} as const;

const GRID =
  "[grid-template-columns:minmax(64px,1fr)_72px_84px_84px_100px_100px_76px]";
const CELL = "num text-right text-[11px] min-[1600px]:text-[13px]";
const FILL_TINT = "rgba(32,157,215,0.28)";
const HIGHLIGHT_MS = 1000;
const FRESH_FILL_MS = 1500;

const COLUMNS = ["TICKER", "QTY", "AVG COST", "LAST", "MKT VALUE", "P&L", "CHG %"];

export function PositionsHeader() {
  return (
    <div
      data-testid="positions-header"
      className={`sticky top-0 z-10 grid h-6 shrink-0 items-center border-b border-line bg-panel px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted ${GRID}`}
    >
      {COLUMNS.map((c, i) => (
        <span key={c} className={i === 0 ? "text-left" : "text-right"}>
          {c}
        </span>
      ))}
    </div>
  );
}

function PositionRowImpl({ position }: { position: Position }) {
  const ticker = position.ticker;
  const price = useTerminalStore((s) => s.prices[ticker]);
  const selected = useTerminalStore((s) => s.selected === ticker);
  const stale = useTerminalStore((s) => s.stale);
  const fillSeq = usePortfolioStore((s) =>
    s.lastFill && (s.lastFill.ticker === ticker || s.lastFill.tickers?.includes(ticker))
      ? s.lastFill.seq
      : undefined,
  );
  const [highlight, setHighlight] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const anim = useRef<Animation | null>(null);
  const seenSeq = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (fillSeq === undefined || fillSeq === seenSeq.current) return;
    seenSeq.current = fillSeq;
    const at = usePortfolioStore.getState().lastFill?.at ?? 0;
    if (Date.now() - at >= FRESH_FILL_MS) return;
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const el = ref.current;
    const duration = reduced ? 600 : HIGHLIGHT_MS;
    anim.current?.cancel();
    if (el && typeof el.animate === "function") {
      anim.current = el.animate(
        reduced
          ? [{ backgroundColor: FILL_TINT }, { backgroundColor: FILL_TINT }]
          : [{ backgroundColor: FILL_TINT }, { backgroundColor: "transparent" }],
        { duration, easing: "ease-out" },
      );
    }
    setHighlight(true);
    const id = setTimeout(() => setHighlight(false), duration);
    return () => clearTimeout(id);
  }, [fillSeq]);

  const row = valuePositions(
    [position],
    price === undefined ? {} : { [ticker]: price },
  ).rows[0];
  const pnlSign = row.pnl === null ? "flat" : signOf(row.pnl);
  const pctSign = row.pct === null ? "flat" : signOf(row.pct);
  const dim = stale ? "opacity-60" : "";
  const cell = (v: number | null, text: string) =>
    v === null ? EM_DASH : text;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      useTerminalStore.getState().select(ticker);
    }
  };

  return (
    <div
      ref={ref}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      data-testid={`position-row-${ticker}`}
      data-selected={selected ? "true" : "false"}
      data-highlight={highlight ? "true" : "false"}
      onClick={() => useTerminalStore.getState().select(ticker)}
      onKeyDown={onKeyDown}
      className={`relative grid h-7 cursor-pointer items-center px-2 transition-colors duration-100 ${GRID} ${
        selected ? "bg-panel-selected" : "hover:bg-panel-hover"
      }`}
    >
      {selected ? (
        <span className="absolute inset-y-0 left-0 w-0.5 bg-primary" aria-hidden="true" />
      ) : null}
      <span className="text-[13px] font-semibold text-fg">{ticker}</span>
      <span
        data-testid={`position-qty-${ticker}`}
        data-value={position.quantity}
        className={`${CELL} text-fg`}
      >
        {fmtQty(position.quantity)}
      </span>
      <span
        data-testid={`position-avg-${ticker}`}
        data-value={position.avg_cost}
        className={`${CELL} text-fg`}
      >
        {fmtPrice(position.avg_cost)}
      </span>
      <span
        data-testid={`position-last-${ticker}`}
        data-value={row.price ?? undefined}
        className={`${CELL} transition-opacity duration-200 ${row.price === null ? "text-muted" : "text-fg"} ${dim}`}
      >
        {cell(row.price, fmtPrice(row.price))}
      </span>
      <span
        data-testid={`position-value-${ticker}`}
        data-value={row.marketValue ?? undefined}
        className={`${CELL} transition-opacity duration-200 ${row.marketValue === null ? "text-muted" : "text-fg"} ${dim}`}
      >
        {cell(row.marketValue, fmtUsd(row.marketValue))}
      </span>
      <span
        data-testid={`position-pnl-${ticker}`}
        data-value={row.pnl ?? undefined}
        data-sign={pnlSign}
        className={`${CELL} transition-opacity duration-200 ${SIGN_CLASS[pnlSign]} ${dim}`}
      >
        {cell(row.pnl, fmtSignedUsd(row.pnl))}
      </span>
      <span
        data-testid={`position-pct-${ticker}`}
        data-value={row.pct ?? undefined}
        data-sign={pctSign}
        className={`${CELL} transition-opacity duration-200 ${SIGN_CLASS[pctSign]} ${dim}`}
      >
        {cell(row.pct, fmtPct(row.pct))}
      </span>
    </div>
  );
}

const PositionRow = memo(PositionRowImpl);

export function PositionsTable() {
  const portfolio = usePortfolioStore((s) => s.portfolio);
  // D-07: order depends on the portfolio object only, never on price ticks.
  const ordered = useMemo(() => {
    const list = portfolio ? [...portfolio.positions] : [];
    list.sort(
      (a, b) => b.market_value - a.market_value || a.ticker.localeCompare(b.ticker),
    );
    return list;
  }, [portfolio]);

  return (
    <div data-testid="positions-table" className="h-full overflow-y-auto">
      {ordered.map((p) => (
        <PositionRow key={p.ticker} position={p} />
      ))}
    </div>
  );
}
