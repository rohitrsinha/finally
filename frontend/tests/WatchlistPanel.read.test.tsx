import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WatchlistItem } from "@/lib/store";
import { resetStoreForTests, useTerminalStore } from "@/lib/store";

vi.mock("@/lib/api", () => ({
  fetchWatchlist: vi.fn(),
}));
import { fetchWatchlist } from "@/lib/api";
import { WatchlistPanel } from "@/components/WatchlistPanel";

const mocked = vi.mocked(fetchWatchlist);

function item(ticker: string, price: number | null = 100): WatchlistItem {
  return {
    ticker, price, previous_price: price, timestamp: 1, change: 0, change_percent: 0,
    direction: "flat", reference_price: price, day_change: 0, day_change_percent: 0,
  };
}

beforeEach(() => {
  resetStoreForTests();
  mocked.mockReset();
});

describe("WatchlistPanel read path", () => {
  it("renders rows in order, first selected", async () => {
    mocked.mockResolvedValue([item("AAPL"), item("MSFT")]);
    render(<WatchlistPanel />);
    await waitFor(() => expect(screen.getByTestId("watchlist-row-AAPL")).toBeInTheDocument());
    const rows = screen.getAllByTestId(/^watchlist-row-/);
    expect(rows.map((r) => r.getAttribute("data-testid"))).toEqual([
      "watchlist-row-AAPL",
      "watchlist-row-MSFT",
    ]);
    expect(rows[0]).toHaveAttribute("data-selected", "true");
    expect(rows[1]).toHaveAttribute("data-selected", "false");
  });

  it("shows 10 shimmer rows while loading", () => {
    mocked.mockReturnValue(new Promise(() => {}));
    render(<WatchlistPanel />);
    const loading = screen.getByTestId("watchlist-loading");
    expect(loading.children.length).toBe(10);
  });

  it("shows error with retry that refetches", async () => {
    mocked.mockRejectedValueOnce(new Error("boom"));
    render(<WatchlistPanel />);
    await waitFor(() =>
      expect(screen.getByText("Couldn't load your watchlist.")).toBeInTheDocument(),
    );
    mocked.mockResolvedValueOnce([item("AAPL")]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    });
    await waitFor(() => expect(screen.getByTestId("watchlist-row-AAPL")).toBeInTheDocument());
    expect(mocked).toHaveBeenCalledTimes(2);
    expect(useTerminalStore.getState().watchlistError).toBe(false);
  });

  it("shows empty state", async () => {
    mocked.mockResolvedValue([]);
    render(<WatchlistPanel />);
    await waitFor(() => expect(screen.getByTestId("watchlist-empty")).toBeInTheDocument());
    expect(screen.getByText("No tickers on your watchlist")).toBeInTheDocument();
  });
});
