"use client";

import {
  AreaSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useRef } from "react";
import { bucketBySecond, nextBarTime } from "@/lib/chartData";
import { getHistory, useTerminalStore } from "@/lib/store";

const pad = (n: number) => String(n).padStart(2, "0");

// Local-time HH:MM:SS for crosshair label and axis ticks.
function fmtClock(time: Time): string {
  const d = new Date((time as number) * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function MainChart({ ticker }: { ticker: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Area"> | null>(null);
  const lastTimeRef = useRef<number | null>(null);
  const seenVersionRef = useRef<number | null>(null);
  const version = useTerminalStore((s) => s.histVersion[ticker] ?? 0);

  // Mount: create chart + series (StrictMode-safe cleanup).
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
        secondsVisible: true,
        tickMarkFormatter: (time: Time) => fmtClock(time),
      },
      localization: { timeFormatter: (time: Time) => fmtClock(time) },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: "#8b95a7",
          style: LineStyle.Dashed,
          labelBackgroundColor: "#2d3348",
        },
        horzLine: {
          color: "#8b95a7",
          style: LineStyle.Dashed,
          labelBackgroundColor: "#2d3348",
        },
      },
    });
    const series = chart.addSeries(AreaSeries, {
      lineColor: "#209dd7",
      lineWidth: 2,
      topColor: "rgba(32,157,215,0.28)",
      bottomColor: "rgba(32,157,215,0)",
      lastValueVisible: true,
      priceLineVisible: true,
    });
    chartRef.current = chart;
    seriesRef.current = series;
    return () => {
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  // Ticker switch: load accumulated history once.
  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart) return;
    const data = bucketBySecond(getHistory(ticker));
    series.setData(data);
    chart.timeScale().fitContent();
    lastTimeRef.current = data.length ? data[data.length - 1].time : null;
    seenVersionRef.current = useTerminalStore.getState().histVersion[ticker] ?? 0;
  }, [ticker]);

  // Live ticks: append via update() only.
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;
    if (seenVersionRef.current === version) return;
    seenVersionRef.current = version;
    const h = getHistory(ticker);
    if (!h.p.length) return;
    const i = h.p.length - 1;
    const time = nextBarTime(lastTimeRef.current, h.t[i]);
    series.update({ time: time as UTCTimestamp, value: h.p[i] });
    lastTimeRef.current = time;
  }, [ticker, version]);

  return (
    <div
      ref={containerRef}
      data-testid="main-chart"
      data-ticker={ticker}
      className="h-full w-full"
    />
  );
}
