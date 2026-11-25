import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  executeTrade: vi.fn(),
  apiJson: vi.fn(),
}));
import { ApiError, apiJson, executeTrade } from "@/lib/api";
import { TradeBar } from "@/components/TradeBar";
import { resetPortfolioForTests, usePortfolioStore } from "@/lib/portfolio";

const mocked = vi.mocked(executeTrade);
const getMock = vi.mocked(apiJson);

const portfolio = {
  cash_balance: 9049.4,
  total_value: 10000,
  total_unrealized_pnl: 0,
  positions: [],
};
function result(side: "buy" | "sell", ticker: string, quantity: number, price: number) {
  return {
    trade: {
      id: "t1",
      ticker,
      side,
      quantity,
      price,
      total: quantity * price,
      executed_at: "2026-01-01T00:00:00Z",
    },
    portfolio,
  };
}

function fill(ticker: string, qty: string) {
  fireEvent.change(screen.getByTestId("trade-ticker-input"), { target: { value: ticker } });
  fireEvent.change(screen.getByTestId("trade-quantity-input"), { target: { value: qty } });
}

beforeEach(() => {
  resetPortfolioForTests();
  mocked.mockReset();
  getMock.mockReset();
  getMock.mockResolvedValue(portfolio);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("TradeBar", () => {
  it("uppercases the ticker as typed", () => {
    render(<TradeBar />);
    fireEvent.change(screen.getByTestId("trade-ticker-input"), { target: { value: "aapl" } });
    expect(screen.getByTestId("trade-ticker-input")).toHaveValue("AAPL");
  });

  it("disables buttons while fields are empty", () => {
    render(<TradeBar />);
    expect(screen.getByTestId("trade-buy-button")).toBeDisabled();
    expect(screen.getByTestId("trade-sell-button")).toBeDisabled();
    fill("AAPL", "5");
    expect(screen.getByTestId("trade-buy-button")).toBeEnabled();
  });

  it("buys, shows success, keeps ticker, clears quantity, then fades", async () => {
    mocked.mockResolvedValue(result("buy", "AAPL", 5, 190.12));
    render(<TradeBar />);
    fill("aapl", "5");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(screen.getByTestId("trade-buy-button"));
    const ok = await screen.findByTestId("trade-success");
    expect(mocked).toHaveBeenCalledTimes(1);
    expect(mocked).toHaveBeenCalledWith({ ticker: "AAPL", side: "buy", quantity: 5 });
    expect(ok).toHaveTextContent("Bought 5 AAPL @ $190.12");
    expect(ok).toHaveAttribute("data-side", "buy");
    expect(ok).toHaveAttribute("data-ticker", "AAPL");
    expect(ok).toHaveAttribute("data-quantity", "5");
    expect(ok).toHaveAttribute("data-price", "190.12");
    expect(screen.getByTestId("trade-ticker-input")).toHaveValue("AAPL");
    expect(screen.getByTestId("trade-quantity-input")).toHaveValue("");
    await act(async () => {
      vi.advanceTimersByTime(3300);
    });
    expect(screen.queryByTestId("trade-success")).toBeNull();
  });

  it("shows the sold copy", async () => {
    mocked.mockResolvedValue(result("sell", "MSFT", 2.5, 415.3));
    render(<TradeBar />);
    fill("MSFT", "2.5");
    fireEvent.click(screen.getByTestId("trade-sell-button"));
    expect(await screen.findByTestId("trade-success")).toHaveTextContent(
      "Sold 2.5 MSFT @ $415.30",
    );
  });

  it("shows insufficient_cash, keeps inputs, clears on keystroke", async () => {
    mocked.mockRejectedValue(
      new ApiError(409, {
        detail: { code: "insufficient_cash", message: "x", available_cash: 1234.5 },
      }),
    );
    render(<TradeBar />);
    fill("AAPL", "5");
    fireEvent.click(screen.getByTestId("trade-buy-button"));
    const err = await screen.findByTestId("trade-error");
    expect(err).toHaveAttribute("data-code", "insufficient_cash");
    expect(err).toHaveTextContent("Not enough cash to buy 5 AAPL. Available: $1,234.50.");
    expect(screen.getByTestId("trade-ticker-input")).toHaveValue("AAPL");
    expect(screen.getByTestId("trade-quantity-input")).toHaveValue("5");
    fireEvent.change(screen.getByTestId("trade-quantity-input"), { target: { value: "4" } });
    expect(screen.queryByTestId("trade-error")).toBeNull();
  });

  it("validates quantity client-side without a request", () => {
    render(<TradeBar />);
    fill("AAPL", "0");
    fireEvent.click(screen.getByTestId("trade-buy-button"));
    const err = screen.getByTestId("trade-error");
    expect(err).toHaveAttribute("data-code", "invalid_quantity");
    expect(err).toHaveTextContent(
      "Enter a quantity of at least 0.0001, up to 4 decimal places.",
    );
    expect(mocked).not.toHaveBeenCalled();
  });

  it("disables everything and sets aria-busy while in flight", async () => {
    let resolve!: (v: ReturnType<typeof result>) => void;
    mocked.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<TradeBar />);
    fill("AAPL", "1");
    fireEvent.click(screen.getByTestId("trade-buy-button"));
    await waitFor(() => expect(screen.getByTestId("trade-bar")).toHaveAttribute("aria-busy", "true"));
    expect(screen.getByTestId("trade-buy-button")).toBeDisabled();
    expect(screen.getByTestId("trade-sell-button")).toBeDisabled();
    await act(async () => resolve(result("buy", "AAPL", 1, 100)));
    await waitFor(() => expect(screen.getByTestId("trade-bar")).toHaveAttribute("aria-busy", "false"));
  });

  it("reports an unknown outcome (not a retry prompt) on network failures", async () => {
    mocked.mockRejectedValue(new TypeError("fetch failed"));
    render(<TradeBar />);
    fill("AAPL", "1");
    fireEvent.click(screen.getByTestId("trade-buy-button"));
    const err = await screen.findByTestId("trade-error");
    expect(err).toHaveAttribute("data-code", "unknown_outcome");
    expect(err).toHaveTextContent(
      "Trade status unknown. Check your positions before trying again.",
    );
    expect(err).not.toHaveTextContent("Check your connection and try again");
    expect(screen.getByTestId("trade-quantity-input")).toHaveValue("1");
  });

  it("keeps the network copy for a 422 (request rejected, nothing committed)", async () => {
    mocked.mockRejectedValue(new ApiError(422, { detail: [] }));
    render(<TradeBar />);
    fill("AAPL", "1");
    fireEvent.click(screen.getByTestId("trade-buy-button"));
    const err = await screen.findByTestId("trade-error");
    expect(err).toHaveAttribute("data-code", "network");
    expect(getMock).not.toHaveBeenCalled();
  });

  it("maps trade_too_small and focuses quantity", async () => {
    mocked.mockRejectedValue(
      new ApiError(400, {
        detail: { code: "trade_too_small", message: "x", min_value: 0.01 },
      }),
    );
    render(<TradeBar />);
    fill("AAPL", "0.0001");
    fireEvent.click(screen.getByTestId("trade-buy-button"));
    const err = await screen.findByTestId("trade-error");
    expect(err).toHaveAttribute("data-code", "trade_too_small");
    expect(err).toHaveTextContent("Trade value is under $0.01. Increase the quantity.");
    expect(screen.getByTestId("trade-quantity-input")).toHaveFocus();
    expect(getMock).not.toHaveBeenCalled();
  });

  it("uses the updated no_price copy", async () => {
    mocked.mockRejectedValue(
      new ApiError(409, { detail: { code: "no_price", message: "x" } }),
    );
    render(<TradeBar />);
    fill("ZZZZ", "1");
    fireEvent.click(screen.getByTestId("trade-buy-button"));
    expect(await screen.findByTestId("trade-error")).toHaveTextContent(
      "No live price for ZZZZ yet. Try again in a few seconds, or check the symbol.",
    );
  });

  it("refetches the portfolio after a 5xx", async () => {
    mocked.mockRejectedValue(new ApiError(500, null));
    render(<TradeBar />);
    fill("AAPL", "1");
    fireEvent.click(screen.getByTestId("trade-buy-button"));
    const err = await screen.findByTestId("trade-error");
    expect(err).toHaveAttribute("data-code", "unknown_outcome");
    expect(getMock).toHaveBeenCalledTimes(1);
    expect(getMock).toHaveBeenCalledWith("/api/portfolio");
  });

  it("says the trade went through when the refetch shows the fill", async () => {
    const pos = (quantity: number) => ({
      ticker: "AAPL",
      quantity,
      avg_cost: 100,
      current_price: 100,
      market_value: quantity * 100,
      unrealized_pnl: 0,
      unrealized_pnl_percent: 0,
    });
    usePortfolioStore.setState({ portfolio: { ...portfolio, positions: [pos(2)] } });
    getMock.mockResolvedValue({ ...portfolio, positions: [pos(3)] });
    mocked.mockRejectedValue(new ApiError(502, null));
    render(<TradeBar />);
    fill("AAPL", "1");
    fireEvent.click(screen.getByTestId("trade-buy-button"));
    const note = await screen.findByTestId("trade-notice");
    expect(note).toHaveAttribute("data-code", "outcome_filled");
    expect(note).toHaveTextContent("Your buy of 1 AAPL went through. Positions updated.");
    expect(screen.queryByTestId("trade-error")).toBeNull();
    expect(screen.getByTestId("trade-quantity-input")).toHaveValue("");
    expect(usePortfolioStore.getState().lastFill).toMatchObject({ ticker: "AAPL", side: "buy" });
  });

  it("re-checks later and reports a fill that committed after the first refetch", async () => {
    const pos = {
      ticker: "AAPL",
      quantity: 1,
      avg_cost: 100,
      current_price: 100,
      market_value: 100,
      unrealized_pnl: 0,
      unrealized_pnl_percent: 0,
    };
    usePortfolioStore.setState({ portfolio });
    getMock.mockResolvedValueOnce(portfolio).mockResolvedValueOnce({
      ...portfolio,
      positions: [pos],
    });
    mocked.mockRejectedValue(new TypeError("fetch failed"));
    render(<TradeBar />);
    fill("AAPL", "1");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(screen.getByTestId("trade-buy-button"));
    expect(await screen.findByTestId("trade-error")).toHaveAttribute(
      "data-code",
      "unknown_outcome",
    );
    await act(async () => {
      vi.advanceTimersByTime(2600);
    });
    const note = await screen.findByTestId("trade-notice");
    expect(note).toHaveAttribute("data-code", "outcome_filled");
    expect(getMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("trade-error")).toBeNull();
  });

  it("refetches the portfolio after a non-ApiError rejection", async () => {
    mocked.mockRejectedValue(new TypeError("fetch failed"));
    render(<TradeBar />);
    fill("AAPL", "1");
    fireEvent.click(screen.getByTestId("trade-buy-button"));
    await screen.findByTestId("trade-error");
    await waitFor(() => expect(getMock).toHaveBeenCalledTimes(1));
  });

  it("does not refetch on 4xx validation failures", async () => {
    mocked.mockRejectedValue(
      new ApiError(409, { detail: { code: "insufficient_cash", message: "x" } }),
    );
    render(<TradeBar />);
    fill("AAPL", "1");
    fireEvent.click(screen.getByTestId("trade-buy-button"));
    await screen.findByTestId("trade-error");
    fireEvent.change(screen.getByTestId("trade-quantity-input"), { target: { value: "0" } });
    fireEvent.click(screen.getByTestId("trade-buy-button"));
    expect(getMock).not.toHaveBeenCalled();
  });
});
