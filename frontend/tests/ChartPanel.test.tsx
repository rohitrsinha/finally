import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const series = { setData: vi.fn(), update: vi.fn() };
  const fitContent = vi.fn();
  const chart = {
    addSeries: vi.fn(() => series),
    remove: vi.fn(),
    timeScale: vi.fn(() => ({ fitContent })),
  };
  return { series, fitContent, chart, createChart: vi.fn(() => chart) };
});

vi.mock("lightweight-charts", () => ({
  createChart: h.createChart,
  AreaSeries: "AreaSeries",
  ColorType: { Solid: "solid" },
  CrosshairMode: { Normal: 0 },
  LineStyle: { Dashed: 2 },
}));

import { ChartPanel } from "@/components/ChartPanel";
import { resetStoreForTests, useTerminalStore, type WirePrice } from "@/lib/store";

function wp(ticker: string, price: number, ts: number, dc: number | null = 0.12, dp: number | null = 0.06): WirePrice {
  return {
    ticker, price, previous_price: null, timestamp: ts, change: null,
    change_percent: null, direction: null, reference_price: null,
    day_change: dc, day_change_percent: dp,
  };
}

function seed(ticker: string, prices: number[], base = 1000) {
  prices.forEach((p, i) => {
    act(() => useTerminalStore.getState().ingest({ [ticker]: wp(ticker, p, base + i) }));
  });
}

beforeEach(() => {
  resetStoreForTests();
  h.series.setData.mockClear();
  h.series.update.mockClear();
  h.fitContent.mockClear();
  h.chart.remove.mockClear();
  useTerminalStore.setState({ watchlist: ["AAPL", "MSFT"], selected: "AAPL" });
});

describe("ChartPanel", () => {
  it("loads history once, then appends via update only", () => {
    seed("AAPL", [190, 190.05, 190.12]);
    render(<ChartPanel />);
    expect(screen.getByTestId("main-chart")).toHaveAttribute("data-ticker", "AAPL");
    expect(h.series.setData).toHaveBeenCalledTimes(1);
    expect(h.series.setData.mock.calls[0][0]).toHaveLength(3);
    expect(h.fitContent).toHaveBeenCalledTimes(1);

    seed("AAPL", [190.3], 2000);
    expect(h.series.update).toHaveBeenCalledTimes(1);
    const arg = h.series.update.mock.calls[0][0];
    expect(Number.isInteger(arg.time)).toBe(true);
    expect(arg.value).toBe(190.3);
    expect(h.series.setData).toHaveBeenCalledTimes(1);
  });

  it("switching ticker sets that ticker's history", () => {
    seed("AAPL", [190, 191]);
    seed("MSFT", [400, 401, 402, 403]);
    render(<ChartPanel />);
    act(() => useTerminalStore.getState().select("MSFT"));
    expect(h.series.setData).toHaveBeenCalledTimes(2);
    expect(h.series.setData.mock.calls[1][0]).toHaveLength(4);
  });

  it("renders the header strip with colored change", () => {
    seed("AAPL", [190.12, 190.12]);
    render(<ChartPanel />);
    expect(screen.getByTestId("chart-ticker")).toHaveTextContent("AAPL");
    expect(screen.getByTestId("chart-price")).toHaveTextContent("190.12");
    const ch = screen.getByTestId("chart-change");
    expect(ch).toHaveTextContent("+0.12 (+0.06%)");
    expect(ch.className).toContain("text-up");
  });

  it("shows an em dash for unknown change", () => {
    act(() => useTerminalStore.getState().ingest({ AAPL: wp("AAPL", 190, 1, null, null) }));
    render(<ChartPanel />);
    expect(screen.getByTestId("chart-change")).toHaveTextContent("—");
  });

  it("shows collecting message with fewer than 2 points", () => {
    seed("AAPL", [190]);
    render(<ChartPanel />);
    expect(screen.getByText("Collecting price data…")).toBeInTheDocument();
    expect(screen.getByTestId("main-chart")).toBeInTheDocument();
  });

  it("shows empty state for an empty watchlist", () => {
    useTerminalStore.setState({ watchlist: [], selected: null });
    render(<ChartPanel />);
    expect(screen.getByTestId("chart-empty")).toHaveTextContent("No ticker selected");
    expect(screen.queryByTestId("main-chart")).toBeNull();
  });

  it("charts a held ticker that is not on the watchlist", () => {
    useTerminalStore.setState({ watchlist: [], selected: "PYPL" });
    seed("PYPL", [50, 51]);
    render(<ChartPanel />);
    expect(screen.queryByTestId("chart-empty")).toBeNull();
    expect(screen.getByTestId("chart-ticker")).toHaveTextContent("PYPL");
  });

  it("dims the price when stale", () => {
    seed("AAPL", [190, 191]);
    render(<ChartPanel />);
    act(() => useTerminalStore.setState({ stale: true }));
    expect(screen.getByTestId("chart-price").className).toContain("opacity-60");
  });

  it("removes the chart on unmount", () => {
    seed("AAPL", [190, 191]);
    const { unmount } = render(<ChartPanel />);
    unmount();
    expect(h.chart.remove).toHaveBeenCalledTimes(1);
  });
});
