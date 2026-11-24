"use client";

import {
  AreaSeries,
  ColorType,
  CrosshairMode,
  LineSeries,
  LineStyle,
  createChart,
  type AutoscaleInfo,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type Time,
} from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import type { PortfolioHistory } from "@/lib/history";
import { liveTail, toChartPoints } from "@/lib/pnlData";
import { liveTotalValue, usePortfolioStore } from "@/lib/portfolio";
import { useTerminalStore } from "@/lib/store";
import type { ChartPoint } from "@/lib/chartData";

const pad = (n: number) => String(n).padStart(2, "0");

function fmtClock(time: Time): string {
  const d = new Date((time as number) * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const DEFAULT_BASELINE = 10000;
const DASHED = LineStyle.Dashed;

export function PnlChart({ history }: { history: PortfolioHistory }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const areaRef = useRef<ISeriesApi<"Area"> | null>(null);
  const tailRef = useRef<ISeriesApi<"Line"> | null>(null);
  const priceLineRef = useRef<IPriceLine | null>(null);
  const baselineRef = useRef<number>(DEFAULT_BASELINE);
  const lastPointRef = useRef<ChartPoint | null>(null);
  const fittedRef = useRef(false);
  const [liveValue, setLiveValue] = useState<number | null>(null);

  const baseline = history.baseline ?? DEFAULT_BASELINE;
  baselineRef.current = baseline;

  // Mount: chart, area series, live tail series, baseline line (StrictMode-safe).
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const font =
      getComputedStyle(document.documentElement)
        .getPropertyValue("--font-jetbrains")
        .trim() || "monospace";
    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "#1a1a2e" },
        textColor: "#8b95a7",
        fontSize: 11,
        fontFamily: font,
      },
      grid: {
        vertLines: { color: "#2d334880" },
        horzLines: { color: "#2d334880" },
      },
      rightPriceScale: { scaleMargins: { top: 0.08, bottom: 0.08 } },
      timeScale: {
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: (time: Time) => fmtClock(time),
      },
      localization: { timeFormatter: (time: Time) => fmtClock(time) },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: "#8b95a7",
          style: DASHED,
          labelBackgroundColor: "#2d3348",
        },
        horzLine: {
          color: "#8b95a7",
          style: DASHED,
          labelBackgroundColor: "#2d3348",
        },
      },
    });
    const area = chart.addSeries(AreaSeries, {
      lineColor: "#209dd7",
      lineWidth: 2,
      topColor: "rgba(32,157,215,0.28)",
      bottomColor: "rgba(32,157,215,0)",
      lastValueVisible: false,
      priceLineVisible: false,
      // Always keep the START baseline inside the visible price range.
      autoscaleInfoProvider: (base: () => AutoscaleInfo | null) => {
        const info = base();
        const b = baselineRef.current;
        if (!info || !info.priceRange) return info;
        return {
          ...info,
          priceRange: {
            minValue: Math.min(info.priceRange.minValue, b),
            maxValue: Math.max(info.priceRange.maxValue, b),
          },
        };
      },
    });
    const tail = chart.addSeries(LineSeries, {
      color: "#209dd7",
      lineWidth: 2,
      lineStyle: LineStyle.Dotted,
      lastValueVisible: true,
      priceLineVisible: false,
    });
    chartRef.current = chart;
    areaRef.current = area;
    tailRef.current = tail;
    fittedRef.current = false;
    return () => {
      chart.remove();
      chartRef.current = null;
      areaRef.current = null;
      tailRef.current = null;
      priceLineRef.current = null;
    };
  }, []);

  // Baseline price line (recreated if the baseline changes).
  useEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    priceLineRef.current = area.createPriceLine({
      price: baseline,
      color: "#8b95a7",
      lineWidth: 1,
      lineStyle: DASHED,
      axisLabelVisible: true,
      title: "START",
    });
    return () => {
      if (priceLineRef.current) {
        try {
          area.removePriceLine(priceLineRef.current);
        } catch {
          /* chart already removed */
        }
        priceLineRef.current = null;
      }
    };
  }, [baseline]);

  // Snapshot history -> area series.
  useEffect(() => {
    const area = areaRef.current;
    const chart = chartRef.current;
    if (!area || !chart) return;
    const data = toChartPoints(history.snapshots);
    area.setData(data);
    lastPointRef.current = data.length ? data[data.length - 1] : null;
    if (!fittedRef.current && data.length) {
      chart.timeScale().fitContent();
      fittedRef.current = true;
    }
  }, [history]);

  // Live tail: once per second, from getState() (no whole-prices subscription).
  useEffect(() => {
    const tick = () => {
      const tail = tailRef.current;
      const portfolio = usePortfolioStore.getState().portfolio;
      const last = lastPointRef.current;
      if (!tail || !last) return;
      const value = portfolio
        ? liveTotalValue(portfolio, useTerminalStore.getState().prices)
        : last.value;
      setLiveValue(value);
      tail.setData(liveTail(last, Date.now() / 1000, value));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [history]);

  const lastSnap = history.snapshots.length
    ? history.snapshots[history.snapshots.length - 1].total_value
    : null;
  const lastValue = liveValue ?? lastSnap;

  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        data-testid="pnl-chart"
        data-points={history.snapshots.length}
        data-last-value={lastValue ?? ""}
        className="h-full w-full"
      />
      <span
        data-testid="pnl-baseline"
        data-value={baseline}
        className="absolute h-0 w-0"
      />
    </div>
  );
}
