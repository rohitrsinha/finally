import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WatchlistItem, WirePrice } from "@/lib/store";
import { resetStoreForTests, useTerminalStore } from "@/lib/store";

vi.mock("@/lib/api", async () => {
  class ApiError extends Error {
    status: number;
    detail: unknown;
    constructor(status: number, detail: unknown) {
      super(`API error ${status}`);
      this.status = status;
      this.detail = detail;
    }
  }
  return {
    ApiError,
    fetchWatchlist: vi.fn(),
    addTicker: vi.fn(),
    removeTicker: vi.fn(),
  };
});
import { ApiError, addTicker, fetchWatchlist, removeTicker } from "@/lib/api";
import { WatchlistPanel } from "@/components/WatchlistPanel";

const mFetch = vi.mocked(fetchWatchlist);
const mAdd = vi.mocked(addTicker);
const mRemove = vi.mocked(removeTicker);

function item(ticker: string, price: number | null = 100): WatchlistItem {
  return {
    ticker, price, previous_price: price, timestamp: 1, change: 0, change_percent: 0,
    direction: "flat", reference_price: price, day_change: 0, day_change_percent: 0,
  };
}
function wp(ticker: string, price: number): WirePrice {
  return {
    ticker, price, previous_price: price, timestamp: 1, change: 0, change_percent: 0,
    direction: "flat", reference_price: price, day_change: 0, day_change_percent: 0,
  };
}

async function renderLoaded(items: WatchlistItem[]) {
  mFetch.mockResolvedValue(items);
  render(<WatchlistPanel />);
  await waitFor(() =>
    expect(screen.getByTestId(`watchlist-row-${items[0].ticker}`)).toBeInTheDocument(),
  );
}

beforeEach(() => {
  resetStoreForTests();
  mFetch.mockReset();
  mAdd.mockReset();
  mRemove.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("AddTickerForm", () => {
  it("uppercases input and posts on Enter, then adds the row and clears", async () => {
    await renderLoaded([item("AAPL")]);
    mAdd.mockResolvedValue(item("PYPL", 55));
    const input = screen.getByTestId("watchlist-add-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "pypl" } });
    expect(input.value).toBe("PYPL");
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
      fireEvent.submit(input.closest("form")!);
    });
    expect(mAdd).toHaveBeenCalledWith("PYPL");
    await waitFor(() => expect(screen.getByTestId("watchlist-row-PYPL")).toBeInTheDocument());
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
  });

  it("disables the button while in flight and when empty", async () => {
    await renderLoaded([item("AAPL")]);
    const btn = screen.getByTestId("watchlist-add-button");
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute("aria-label", "Add ticker");
    let resolve!: (v: WatchlistItem) => void;
    mAdd.mockReturnValue(new Promise((r) => (resolve = r)));
    const input = screen.getByTestId("watchlist-add-input");
    fireEvent.change(input, { target: { value: "pypl" } });
    expect(btn).not.toBeDisabled();
    await act(async () => {
      fireEvent.click(btn);
    });
    expect(btn).toBeDisabled();
    await act(async () => resolve(item("PYPL")));
  });

  it("shows invalid copy locally without fetching, clears on keystroke", async () => {
    await renderLoaded([item("AAPL")]);
    const input = screen.getByTestId("watchlist-add-input");
    fireEvent.change(input, { target: { value: "1AB" } });
    await act(async () => {
      fireEvent.click(screen.getByTestId("watchlist-add-button"));
    });
    expect(screen.getByTestId("watchlist-add-error")).toHaveTextContent(
      "Invalid ticker. Use 1-10 letters or digits.",
    );
    expect(mAdd).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "1A" } });
    expect(screen.queryByTestId("watchlist-add-error")).toBeNull();
  });

  it("maps 400/422 to invalid, 409 to duplicate, other to connection copy", async () => {
    await renderLoaded([item("AAPL")]);
    const input = screen.getByTestId("watchlist-add-input");
    const submit = async (v: string) => {
      fireEvent.change(input, { target: { value: v } });
      await act(async () => {
        fireEvent.click(screen.getByTestId("watchlist-add-button"));
      });
    };
    mAdd.mockRejectedValueOnce(new ApiError(422, null));
    await submit("PYPL");
    expect(screen.getByTestId("watchlist-add-error")).toHaveTextContent(
      "Invalid ticker. Use 1-10 letters or digits.",
    );
    mAdd.mockRejectedValueOnce(new ApiError(409, null));
    await submit("AAPL");
    expect(screen.getByTestId("watchlist-add-error")).toHaveTextContent(
      "AAPL is already on your watchlist",
    );
    mAdd.mockRejectedValueOnce(new TypeError("network"));
    await submit("PYPL");
    expect(screen.getByTestId("watchlist-add-error")).toHaveTextContent(
      "Couldn't add PYPL. Check your connection and try again.",
    );
  });
});

describe("remove", () => {
  it("removes immediately on 204 without confirmation", async () => {
    await renderLoaded([item("AAPL"), item("MSFT")]);
    mRemove.mockResolvedValue(undefined);
    const btn = screen.getByTestId("watchlist-remove-AAPL");
    expect(btn).toHaveAttribute("aria-label", "Remove AAPL from watchlist");
    await act(async () => {
      fireEvent.click(btn);
    });
    expect(mRemove).toHaveBeenCalledWith("AAPL");
    await waitFor(() => expect(screen.queryByTestId("watchlist-row-AAPL")).toBeNull());
    expect(useTerminalStore.getState().selected).toBe("MSFT");
  });

  it("shows an inline failure for 3s", async () => {
    await renderLoaded([item("AAPL")]);
    mRemove.mockRejectedValue(new Error("x"));
    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(screen.getByTestId("watchlist-remove-AAPL"));
    });
    expect(screen.getByText("Couldn't remove AAPL. Try again.")).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(3100);
    });
    expect(screen.queryByText("Couldn't remove AAPL. Try again.")).toBeNull();
  });
});

describe("pending rows", () => {
  it("renders pending then converts without flashing", async () => {
    await renderLoaded([item("AAPL"), item("ZZZ", null)]);
    const row = screen.getByTestId("watchlist-row-ZZZ");
    expect(row).toHaveAttribute("data-pending", "true");
    expect(screen.getByTestId("price-ZZZ")).toHaveTextContent("—");
    expect(row).toHaveTextContent("PENDING");
    const animate = vi.fn();
    (HTMLElement.prototype as unknown as { animate: unknown }).animate = animate;
    act(() => {
      useTerminalStore.getState().ingest({ ZZZ: wp("ZZZ", 12.34) });
    });
    expect(screen.getByTestId("watchlist-row-ZZZ")).toHaveAttribute("data-pending", "false");
    expect(animate).not.toHaveBeenCalled();
    delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate;
  });
});
