import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { downsampleLast, toPolylinePoints } from "@/lib/downsample";
import { Sparkline } from "@/components/Sparkline";
import { resetStoreForTests, useTerminalStore, type WirePrice } from "@/lib/store";

describe("downsampleLast", () => {
  it("handles empty and short input", () => {
    expect(downsampleLast([], 80)).toEqual([]);
    const v = Array.from({ length: 50 }, (_, i) => i);
    expect(downsampleLast(v, 80)).toEqual(v);
  });

  it("reduces to maxPoints keeping last of each bucket", () => {
    const v = Array.from({ length: 1000 }, (_, i) => i);
    const out = downsampleLast(v, 80);
    expect(out.length).toBe(80);
    expect(out[out.length - 1]).toBe(999);
    expect(out[0]).toBeLessThan(20);
    for (let i = 1; i < out.length; i++) expect(out[i]).toBeGreaterThan(out[i - 1]);
  });
});

describe("toPolylinePoints", () => {
  it("maps min/max with padding and spans x", () => {
    const pts = toPolylinePoints([1, 2, 3], 80, 24)
      .split(" ")
      .map((p) => p.split(",").map(Number));
    expect(pts[0][0]).toBe(0);
    expect(pts[2][0]).toBe(80);
    const pad = 24 * 0.08;
    expect(pts[0][1]).toBeCloseTo(24 - pad);
    expect(pts[2][1]).toBeCloseTo(pad);
  });

  it("flat series is a horizontal line at mid height", () => {
    const pts = toPolylinePoints([5, 5, 5], 80, 24)
      .split(" ")
      .map((p) => Number(p.split(",")[1]));
    expect(pts).toEqual([12, 12, 12]);
  });
});

function wp(price: number, pct: number): Record<string, WirePrice> {
  return {
    AAPL: {
      ticker: "AAPL", price, previous_price: price, timestamp: price, change: 0, change_percent: 0,
      direction: "flat", reference_price: price, day_change: 0, day_change_percent: pct,
    },
  };
}

describe("Sparkline", () => {
  beforeEach(() => resetStoreForTests());

  it("renders no polyline with fewer than 2 points", () => {
    render(<Sparkline ticker="AAPL" />);
    const svg = screen.getByTestId("sparkline-AAPL");
    expect(svg.querySelector("polyline")).toBeNull();
    expect(svg).toHaveAttribute("data-points", "0");
    act(() => useTerminalStore.getState().ingest(wp(100, 0.5)));
    expect(screen.getByTestId("sparkline-AAPL")).toHaveAttribute("data-points", "1");
    expect(screen.getByTestId("sparkline-AAPL").querySelector("polyline")).toBeNull();
  });

  it("fills progressively and colors by sign", () => {
    render(<Sparkline ticker="AAPL" />);
    act(() => useTerminalStore.getState().ingest(wp(100, 0.5)));
    act(() => useTerminalStore.getState().ingest(wp(101, 0.5)));
    const line = screen.getByTestId("sparkline-AAPL").querySelector("polyline");
    expect(line).not.toBeNull();
    expect(line).toHaveAttribute("stroke", "#3fb950");
    act(() => useTerminalStore.getState().ingest(wp(99, -0.5)));
    expect(screen.getByTestId("sparkline-AAPL").querySelector("polyline")).toHaveAttribute("stroke", "#f85149");
    act(() => useTerminalStore.getState().ingest(wp(98, 0)));
    expect(screen.getByTestId("sparkline-AAPL").querySelector("polyline")).toHaveAttribute("stroke", "#8b95a7");
  });
});
