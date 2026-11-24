"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fmtPct, fmtUsd, signOf } from "@/lib/format";
import { usePortfolioStore } from "@/lib/portfolio";
import { useTerminalStore } from "@/lib/store";
import { pnlColor, squarify } from "@/lib/treemap";
import { valuePositions, type Valuation, type ValuedRow } from "@/lib/valuation";

const THROTTLE_MS = 1000;
const RESIZE_DEBOUNCE_MS = 100;
const TIP_W = 180;
const TIP_H = 120;

const SIGN_CLASS = { up: "text-up", down: "text-down", flat: "text-muted" } as const;

function signedUsd(n: number | null): string {
  if (n === null) return fmtUsd(null);
  const s = signOf(n);
  const body = fmtUsd(Math.abs(n));
  return s === "up" ? `+${body}` : s === "down" ? `-${body}` : body;
}

export function Heatmap() {
  const portfolio = usePortfolioStore((s) => s.portfolio);
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [valuation, setValuation] = useState<Valuation>({ rows: [], positionsValue: 0 });
  const [hover, setHover] = useState<{ ticker: string; x: number; y: number } | null>(null);
  const portfolioRef = useRef(portfolio);
  portfolioRef.current = portfolio;

  // Measure the container on mount and on (debounced) resize.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSize((prev) => (prev.w === r.width && prev.h === r.height ? prev : { w: r.width, h: r.height }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(measure, RESIZE_DEBOUNCE_MS);
    });
    ro.observe(el);
    return () => {
      clearTimeout(timer);
      ro.disconnect();
    };
  }, []);

  // Recompute immediately on portfolio change, then at most once per second.
  // Prices are read via getState(); never subscribed (D-12).
  useEffect(() => {
    const compute = () => {
      const p = portfolioRef.current;
      setValuation(valuePositions(p?.positions ?? [], useTerminalStore.getState().prices));
    };
    compute();
    const id = setInterval(compute, THROTTLE_MS);
    return () => clearInterval(id);
  }, [portfolio]);

  const rects = useMemo(
    () => squarify(valuation.rows.map((r) => ({ key: r.ticker, value: r.basis })), size.w, size.h),
    [valuation, size],
  );
  const rowByTicker = useMemo(() => {
    const m = new Map<string, ValuedRow>();
    for (const r of valuation.rows) m.set(r.ticker, r);
    return m;
  }, [valuation]);

  const hoveredRow = hover ? rowByTicker.get(hover.ticker) : undefined;

  const onMove = (ticker: string, e: React.MouseEvent) => {
    const box = containerRef.current?.getBoundingClientRect();
    const x = e.clientX - (box?.left ?? 0);
    const y = e.clientY - (box?.top ?? 0);
    setHover({ ticker, x, y });
  };

  const tipLeft = hover ? Math.max(0, Math.min(hover.x + 12, size.w - TIP_W)) : 0;
  const tipTop = hover ? Math.max(0, Math.min(hover.y + 12, size.h - TIP_H)) : 0;

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label="Portfolio heatmap"
      data-testid="heatmap"
      data-tiles={rects.length}
      className="relative h-full w-full overflow-hidden"
    >
      {rects.map((r) => {
        const row = rowByTicker.get(r.key);
        if (!row) return null;
        const showPct = !(r.h < 34 || r.w < 48);
        const showTicker = !(r.h < 18 || r.w < 28);
        const sign = signOf(row.pct);
        return (
          <div
            key={r.key}
            data-testid={`heatmap-tile-${r.key}`}
            data-weight={row.weight}
            data-pct={row.pct === null ? "" : row.pct}
            data-sign={sign}
            aria-label={`${r.key}, ${(row.weight * 100).toFixed(1)}% of portfolio, P&L ${fmtPct(row.pct)}`}
            onMouseEnter={(e) => onMove(r.key, e)}
            onMouseMove={(e) => onMove(r.key, e)}
            onMouseLeave={() => setHover(null)}
            onClick={() => useTerminalStore.getState().select(r.key)}
            className="absolute cursor-pointer overflow-hidden motion-reduce:transition-none"
            style={{
              left: r.x,
              top: r.y,
              width: r.w,
              height: r.h,
              background: pnlColor(row.pct),
              border: "1px solid #0d1117",
              boxSizing: "border-box",
              transition: "background-color 200ms",
              boxShadow: hover?.ticker === r.key ? "inset 0 0 0 1px #209dd7" : undefined,
              color: "#e6edf3",
              padding: 4,
            }}
          >
            {showTicker ? (
              <div className="truncate whitespace-nowrap font-sans text-[13px] font-semibold leading-[1.2]">
                {r.key}
              </div>
            ) : null}
            {showTicker && showPct ? (
              <div className="truncate whitespace-nowrap font-mono text-[11px]">{fmtPct(row.pct)}</div>
            ) : null}
          </div>
        );
      })}
      {hover && hoveredRow ? (
        <div
          data-testid="heatmap-tooltip"
          className="pointer-events-none absolute z-10 text-[11px]"
          style={{
            left: tipLeft,
            top: tipTop,
            background: "#1a1a2e",
            border: "1px solid #2d3348",
            borderRadius: 4,
            padding: 8,
            minWidth: 160,
          }}
        >
          <div className="mb-1 text-[13px] font-semibold text-fg">{hoveredRow.ticker}</div>
          <TipRow label="MKT VALUE" value={fmtUsd(hoveredRow.marketValue)} />
          <TipRow label="WEIGHT" value={`${(hoveredRow.weight * 100).toFixed(1)}%`} />
          <TipRow
            label="P&L"
            value={signedUsd(hoveredRow.pnl)}
            cls={SIGN_CLASS[signOf(hoveredRow.pnl)]}
          />
          <TipRow
            label="CHG %"
            value={fmtPct(hoveredRow.pct)}
            cls={SIGN_CLASS[signOf(hoveredRow.pct)]}
          />
        </div>
      ) : null}
    </div>
  );
}

function TipRow({ label, value, cls = "text-fg" }: { label: string; value: string; cls?: string }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="uppercase tracking-[0.08em] text-muted">{label}</span>
      <span className={`font-mono ${cls}`}>{value}</span>
    </div>
  );
}
