import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ apiJson: vi.fn(), executeTrade: vi.fn() }));
vi.mock("@/lib/valuation", async (orig) => {
  const actual = await orig<typeof import("@/lib/valuation")>();
  return { ...actual, valuePositions: vi.fn(actual.valuePositions) };
});

import { apiJson } from "@/lib/api";
import { PositionsPanel } from "@/components/PositionsPanel";
import {
  noteFills,
  resetPortfolioForTests,
  usePortfolioStore,
  type Portfolio,
  type Position,
} from "@/lib/portfolio";
import { resetStoreForTests, useTerminalStore } from "@/lib/store";
import { valuePositions } from "@/lib/valuation";

function pos(ticker: string, quantity: number, avg: number, last: number, extra: Partial<Position> = {}): Position {
  return {
    ticker,
    quantity,
    avg_cost: avg,
    current_price: last,
    market_value: quantity * last,
    unrealized_pnl: quantity * (last - avg),
    unrealized_pnl_percent: ((last - avg) / avg) * 100,
    priced: true,
    ...extra,
  };
}

function pf(positions: Position[]): Portfolio {
  return { cash_balance: 100, total_value: 100, total_unrealized_pnl: 0, positions };
}

const base = () => pf([pos("AAPL", 10, 100, 100), pos("MSFT", 5, 400, 400)]);

const animate = vi.fn(() => ({ cancel: vi.fn() }));

beforeEach(() => {
  resetPortfolioForTests();
  resetStoreForTests();
  animate.mockClear();
  (HTMLElement.prototype as unknown as { animate: unknown }).animate = animate;
  vi.mocked(valuePositions).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

function order(): string[] {
  return screen
    .getAllByTestId(/^position-row-/)
    .map((e) => e.getAttribute("data-testid")!.replace("position-row-", ""));
}

describe("PositionsTable", () => {
  it("renders header, count and rows sorted by market value", () => {
    usePortfolioStore.setState({ portfolio: base() });
    render(<PositionsPanel />);
    expect(order()).toEqual(["MSFT", "AAPL"]);
    expect(screen.getByTestId("positions-count")).toHaveTextContent("2");
    const header = screen.getByTestId("positions-header");
    for (const c of ["TICKER", "QTY", "AVG COST", "LAST", "MKT VALUE", "P&L", "CHG %"]) {
      expect(header).toHaveTextContent(c);
    }
    expect(screen.getByTestId("position-qty-AAPL")).toHaveTextContent("10");
    expect(screen.getByTestId("position-avg-MSFT")).toHaveTextContent("400.00");
  });

  it("updates live cells without reordering until a new portfolio arrives", () => {
    usePortfolioStore.setState({ portfolio: base() });
    render(<PositionsPanel />);
    act(() => useTerminalStore.setState({ prices: { AAPL: 300 } }));
    expect(screen.getByTestId("position-last-AAPL")).toHaveTextContent("300.00");
    expect(screen.getByTestId("position-value-AAPL")).toHaveTextContent("$3,000.00");
    expect(screen.getByTestId("position-pnl-AAPL")).toHaveTextContent("+$2,000.00");
    expect(screen.getByTestId("position-pnl-AAPL")).toHaveAttribute("data-sign", "up");
    expect(screen.getByTestId("position-pct-AAPL")).toHaveTextContent("+200.00%");
    expect(order()).toEqual(["MSFT", "AAPL"]);
    act(() =>
      usePortfolioStore.setState({
        portfolio: pf([pos("AAPL", 10, 100, 300), pos("MSFT", 5, 400, 400)]),
      }),
    );
    expect(order()).toEqual(["AAPL", "MSFT"]);
  });

  it("does not re-render other rows on a price tick", () => {
    usePortfolioStore.setState({ portfolio: base() });
    render(<PositionsPanel />);
    vi.mocked(valuePositions).mockClear();
    act(() => useTerminalStore.setState({ prices: { AAPL: 120 } }));
    const tickers = vi.mocked(valuePositions).mock.calls.map((c) => c[0][0].ticker);
    expect(tickers).toContain("AAPL");
    expect(tickers).not.toContain("MSFT");
  });

  it("shows em dashes for an unpriced position without a live price", () => {
    usePortfolioStore.setState({
      portfolio: pf([pos("ZZZ", 1, 10, 10, { priced: false })]),
    });
    render(<PositionsPanel />);
    for (const k of ["last", "value", "pnl", "pct"]) {
      const el = screen.getByTestId(`position-${k}-ZZZ`);
      expect(el).toHaveTextContent("—");
      expect(el.className).toContain("text-muted");
    }
  });

  it("selects on click and Enter", () => {
    usePortfolioStore.setState({ portfolio: base() });
    render(<PositionsPanel />);
    fireEvent.click(screen.getByTestId("position-row-MSFT"));
    const row = screen.getByTestId("position-row-MSFT");
    expect(useTerminalStore.getState().selected).toBe("MSFT");
    expect(row).toHaveAttribute("data-selected", "true");
    expect(row).toHaveAttribute("aria-pressed", "true");
    fireEvent.keyDown(screen.getByTestId("position-row-AAPL"), { key: "Enter" });
    expect(useTerminalStore.getState().selected).toBe("AAPL");
  });

  it("highlights a filled row for 1000ms, including a new row", () => {
    vi.useFakeTimers();
    usePortfolioStore.setState({ portfolio: base() });
    render(<PositionsPanel />);
    expect(screen.getByTestId("position-row-AAPL")).toHaveAttribute("data-highlight", "false");
    act(() =>
      usePortfolioStore.setState({
        portfolio: pf([pos("AAPL", 10, 100, 100), pos("MSFT", 5, 400, 400), pos("NVDA", 1, 50, 50)]),
        lastFill: { ticker: "NVDA", side: "buy", seq: 1, at: Date.now() },
      }),
    );
    expect(animate).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("position-row-NVDA")).toHaveAttribute("data-highlight", "true");
    expect(screen.getByTestId("position-row-AAPL")).toHaveAttribute("data-highlight", "false");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("position-row-NVDA")).toHaveAttribute("data-highlight", "false");
  });

  it("highlights several rows from one multi-fill, not others", () => {
    usePortfolioStore.setState({
      portfolio: pf([pos("AAPL", 10, 100, 100), pos("MSFT", 5, 400, 400), pos("NVDA", 1, 50, 50)]),
    });
    render(<PositionsPanel />);
    act(() =>
      noteFills([
        { ticker: "NVDA", side: "buy" },
        { ticker: "AAPL", side: "sell" },
      ]),
    );
    expect(screen.getByTestId("position-row-NVDA")).toHaveAttribute("data-highlight", "true");
    expect(screen.getByTestId("position-row-AAPL")).toHaveAttribute("data-highlight", "true");
    expect(screen.getByTestId("position-row-MSFT")).toHaveAttribute("data-highlight", "false");
  });

  it("does not highlight on an old fill", () => {
    usePortfolioStore.setState({
      portfolio: base(),
      lastFill: { ticker: "AAPL", side: "buy", seq: 4, at: Date.now() - 5000 },
    });
    render(<PositionsPanel />);
    expect(screen.getByTestId("position-row-AAPL")).toHaveAttribute("data-highlight", "false");
    expect(animate).not.toHaveBeenCalled();
  });

  it("dims live cells when stale", () => {
    usePortfolioStore.setState({ portfolio: base() });
    render(<PositionsPanel />);
    act(() => useTerminalStore.setState({ stale: true }));
    expect(screen.getByTestId("position-last-AAPL").className).toContain("opacity-60");
  });
});

describe("PositionsPanel states", () => {
  it("shows loading", () => {
    render(<PositionsPanel />);
    expect(screen.getByTestId("panel-loading")).toBeInTheDocument();
  });

  it("shows error with retry that reloads", () => {
    vi.mocked(apiJson).mockReset();
    vi.mocked(apiJson).mockReturnValue(new Promise(() => {}));
    usePortfolioStore.setState({ error: true });
    render(<PositionsPanel />);
    expect(screen.getByText("Couldn't load portfolio")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("positions-retry"));
    expect(apiJson).toHaveBeenCalledWith("/api/portfolio");
  });

  it("shows the empty state with zero positions", () => {
    usePortfolioStore.setState({ portfolio: pf([]) });
    render(<PositionsPanel />);
    expect(screen.getByTestId("positions-empty")).toHaveTextContent("No positions yet");
    expect(screen.getByTestId("positions-empty")).toHaveTextContent("Buy shares to see them here.");
  });
});
