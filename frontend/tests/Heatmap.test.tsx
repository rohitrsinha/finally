import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Heatmap } from "@/components/Heatmap";
import { HeatmapPanel } from "@/components/HeatmapPanel";
import { resetPortfolioForTests, usePortfolioStore, type Portfolio } from "@/lib/portfolio";
import { resetStoreForTests, useTerminalStore } from "@/lib/store";

function pf(extra: Partial<Portfolio> = {}): Portfolio {
  return {
    cash_balance: 1000,
    total_value: 4000,
    total_unrealized_pnl: 0,
    positions: [
      {
        ticker: "AAPL",
        quantity: 10,
        avg_cost: 100,
        current_price: 100,
        market_value: 1000,
        unrealized_pnl: 0,
        unrealized_pnl_percent: 0,
      },
      {
        ticker: "MSFT",
        quantity: 5,
        avg_cost: 400,
        current_price: 400,
        market_value: 2000,
        unrealized_pnl: 0,
        unrealized_pnl_percent: 0,
      },
    ],
    ...extra,
  };
}

let rectSize = { width: 400, height: 200 };
const origRect = HTMLElement.prototype.getBoundingClientRect;

beforeEach(() => {
  vi.useFakeTimers();
  resetPortfolioForTests();
  resetStoreForTests();
  rectSize = { width: 400, height: 200 };
  HTMLElement.prototype.getBoundingClientRect = function () {
    return { x: 0, y: 0, left: 0, top: 0, right: rectSize.width, bottom: rectSize.height, ...rectSize, toJSON() {} } as DOMRect;
  };
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
  usePortfolioStore.setState({ portfolio: pf(), error: false });
  useTerminalStore.setState({ prices: { AAPL: 110, MSFT: 380 } });
});

afterEach(() => {
  HTMLElement.prototype.getBoundingClientRect = origRect;
  vi.useRealTimers();
});

const pctOf = (t: string) => Number(screen.getByTestId(`heatmap-tile-${t}`).dataset.pct);

describe("Heatmap", () => {
  it("renders one tile per position, sized and colored by P&L", () => {
    render(<Heatmap />);
    expect(screen.getByTestId("heatmap").dataset.tiles).toBe("2");
    const a = screen.getByTestId("heatmap-tile-AAPL");
    const m = screen.getByTestId("heatmap-tile-MSFT");
    expect(a.dataset.sign).toBe("up");
    expect(pctOf("AAPL")).toBeCloseTo(10);
    expect(a.style.background).toBe("rgb(35, 134, 54)");
    expect(m.dataset.sign).toBe("down");
    expect(Number(a.dataset.weight) + Number(m.dataset.weight)).toBeCloseTo(1);
  });

  it("throttles live price updates to once per second", () => {
    render(<Heatmap />);
    act(() => {
      useTerminalStore.setState({ prices: { AAPL: 120, MSFT: 380 } });
    });
    expect(pctOf("AAPL")).toBeCloseTo(10);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(pctOf("AAPL")).toBeCloseTo(20);
  });

  it("recomputes immediately on portfolio change", () => {
    render(<Heatmap />);
    act(() => {
      usePortfolioStore.setState({
        portfolio: pf({
          positions: [
            { ...pf().positions[0], ticker: "NVDA" },
          ],
        }),
      });
    });
    expect(screen.getByTestId("heatmap").dataset.tiles).toBe("1");
    expect(screen.getByTestId("heatmap-tile-NVDA")).toBeInTheDocument();
  });

  it("shows a tooltip on hover and selects on click", () => {
    render(<Heatmap />);
    const tile = screen.getByTestId("heatmap-tile-MSFT");
    fireEvent.mouseEnter(tile);
    const tip = screen.getByTestId("heatmap-tooltip");
    for (const label of ["MKT VALUE", "WEIGHT", "P&L", "CHG %"]) {
      expect(tip.textContent).toContain(label);
    }
    fireEvent.mouseLeave(tile);
    expect(screen.queryByTestId("heatmap-tooltip")).toBeNull();
    fireEvent.click(tile);
    expect(useTerminalStore.getState().selected).toBe("MSFT");
  });

  it("hides labels on small tiles", () => {
    rectSize = { width: 40, height: 30 };
    usePortfolioStore.setState({ portfolio: pf({ positions: [pf().positions[0]] }) });
    render(<Heatmap />);
    const tile = screen.getByTestId("heatmap-tile-AAPL");
    expect(tile.textContent).toContain("AAPL");
    expect(tile.textContent).not.toContain("%");
    rectSize = { width: 20, height: 12 };
    const { unmount } = render(<Heatmap />);
    const tiles = screen.getAllByTestId("heatmap-tile-AAPL");
    expect(tiles[1].textContent).toBe("");
    unmount();
  });
});

describe("HeatmapPanel", () => {
  it("shows empty state with no positions and the heatmap otherwise", () => {
    usePortfolioStore.setState({ portfolio: pf({ positions: [] }) });
    const { unmount } = render(<HeatmapPanel />);
    expect(screen.getByTestId("heatmap-empty")).toBeInTheDocument();
    unmount();
    usePortfolioStore.setState({ portfolio: pf() });
    render(<HeatmapPanel />);
    expect(screen.getByTestId("heatmap")).toBeInTheDocument();
  });
});
