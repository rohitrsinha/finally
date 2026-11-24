import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const area = { setData: vi.fn(), createPriceLine: vi.fn(), removePriceLine: vi.fn() };
  const tail = { setData: vi.fn() };
  const fitContent = vi.fn();
  const addSeries = vi.fn((kind: string) => (kind === "AreaSeries" ? area : tail));
  const chart = { addSeries, remove: vi.fn(), timeScale: vi.fn(() => ({ fitContent })) };
  return { area, tail, fitContent, chart, createChart: vi.fn(() => chart) };
});

vi.mock("lightweight-charts", () => ({
  createChart: h.createChart,
  AreaSeries: "AreaSeries",
  LineSeries: "LineSeries",
  ColorType: { Solid: "solid" },
  CrosshairMode: { Normal: 0 },
  LineStyle: { Dashed: 2, Dotted: 1 },
}));
vi.mock("@/lib/api", () => ({ apiJson: vi.fn() }));

import { apiJson } from "@/lib/api";
import { PnlPanel } from "@/components/PnlPanel";
import { resetHistoryForTests } from "@/lib/history";
import { liveTotalValue, resetPortfolioForTests, usePortfolioStore } from "@/lib/portfolio";
import { resetStoreForTests, useTerminalStore } from "@/lib/store";

const mocked = vi.mocked(apiJson);
const portfolio = {
  cash_balance: 9000,
  total_value: 10000,
  total_unrealized_pnl: 0,
  positions: [
    { ticker: "AAPL", quantity: 10, avg_cost: 100, current_price: 100, market_value: 1000,
      unrealized_pnl: 0, unrealized_pnl_percent: 0 },
  ],
};
const snaps3 = {
  baseline: 10000,
  snapshots: [
    { time: 1000.2, total_value: 10000 },
    { time: 1030.4, total_value: 10010 },
    { time: 1060.9, total_value: 10020 },
  ],
};

function historyCalls() {
  return mocked.mock.calls.filter((c) => c[0] === "/api/portfolio/history").length;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  resetHistoryForTests();
  resetPortfolioForTests();
  resetStoreForTests();
  mocked.mockReset();
  for (const m of [h.area.setData, h.area.createPriceLine, h.tail.setData, h.fitContent]) m.mockClear();
});

afterEach(() => vi.useRealTimers());

describe("PnlPanel", () => {
  it("shows loading, then the empty state", async () => {
    mocked.mockResolvedValue({ baseline: 10000, snapshots: [] });
    render(<PnlPanel />);
    expect(screen.getByTestId("panel-loading")).toBeInTheDocument();
    await flush();
    expect(screen.getByTestId("pnl-empty")).toHaveTextContent("No history yet");
    expect(screen.getByText("SINCE START")).toBeInTheDocument();
  });

  it("shows an error with retry when no data, and keeps the chart when data exists", async () => {
    mocked.mockRejectedValue(new Error("x"));
    render(<PnlPanel />);
    await flush();
    expect(screen.getByTestId("pnl-error")).toHaveTextContent("Couldn't load history");
    mocked.mockResolvedValue(snaps3);
    await act(async () => {
      screen.getByTestId("pnl-retry").click();
    });
    await flush();
    expect(screen.getByTestId("pnl-chart")).toBeInTheDocument();
    mocked.mockRejectedValue(new Error("x"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(screen.getByTestId("pnl-chart")).toBeInTheDocument();
    expect(screen.queryByTestId("pnl-error")).toBeNull();
  });

  it("draws snapshots with a dashed START baseline and live value", async () => {
    mocked.mockResolvedValue(snaps3);
    usePortfolioStore.setState({ portfolio });
    useTerminalStore.setState({ prices: { AAPL: 110 } });
    render(<PnlPanel />);
    await flush();
    const chart = screen.getByTestId("pnl-chart");
    expect(chart).toHaveAttribute("data-points", "3");
    expect(chart).toHaveAttribute("data-last-value", String(liveTotalValue(portfolio, { AAPL: 110 })));
    expect(screen.getByTestId("pnl-baseline")).toHaveAttribute("data-value", "10000");
    const times = h.area.setData.mock.calls[0][0].map((p: { time: number }) => p.time);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(new Set(times).size).toBe(times.length);
    expect(h.area.createPriceLine).toHaveBeenCalledWith(
      expect.objectContaining({ price: 10000, lineStyle: 2, title: "START" }),
    );
    expect(screen.queryByTestId("pnl-waiting")).toBeNull();
  });

  it("shows the waiting overlay with a single snapshot and no portfolio", async () => {
    mocked.mockResolvedValue({ baseline: 10000, snapshots: [{ time: 1000, total_value: 10000 }] });
    render(<PnlPanel />);
    await flush();
    expect(screen.getByTestId("pnl-waiting")).toHaveTextContent("Collecting portfolio history");
  });

  it("refetches after a fill and every 30s; tail updates at most once per second", async () => {
    mocked.mockResolvedValue(snaps3);
    usePortfolioStore.setState({ portfolio });
    render(<PnlPanel />);
    await flush();
    const base = historyCalls();
    expect(base).toBe(1);
    act(() =>
      usePortfolioStore.setState({
        lastFill: { ticker: "AAPL", side: "buy", seq: 1, at: Date.now() },
      }),
    );
    await flush();
    expect(historyCalls()).toBe(base + 1);
    const before = historyCalls();
    h.tail.setData.mockClear();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
    });
    expect(h.tail.setData.mock.calls.length).toBeLessThanOrEqual(3);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(historyCalls()).toBeGreaterThan(before);
  });
});
