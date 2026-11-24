import { beforeEach, describe, expect, it } from "vitest";
import {
  resetStoreForTests,
  selectAfterRemove,
  useTerminalStore,
  type WatchlistItem,
} from "@/lib/store";

function item(ticker: string, price: number | null): WatchlistItem {
  return {
    ticker, price, previous_price: price, timestamp: 1, change: 0, change_percent: 0,
    direction: "flat", reference_price: price, day_change: 0, day_change_percent: 0,
  };
}

describe("selectAfterRemove", () => {
  it("picks the next remaining ticker at the same index", () => {
    expect(selectAfterRemove(["AAPL", "MSFT", "TSLA"], "MSFT", "MSFT")).toBe("TSLA");
  });
  it("picks the previous ticker when the last is removed", () => {
    expect(selectAfterRemove(["AAPL", "MSFT", "TSLA"], "TSLA", "TSLA")).toBe("MSFT");
  });
  it("keeps selection when another ticker is removed", () => {
    expect(selectAfterRemove(["AAPL", "MSFT"], "MSFT", "AAPL")).toBe("AAPL");
  });
  it("returns null when nothing remains", () => {
    expect(selectAfterRemove(["AAPL"], "AAPL", "AAPL")).toBeNull();
  });
});

describe("store add/remove", () => {
  beforeEach(() => resetStoreForTests());

  it("addWatchlistItem appends once and seeds price without flash", () => {
    useTerminalStore.getState().setWatchlist([item("AAPL", 100)]);
    useTerminalStore.getState().addWatchlistItem(item("PYPL", 50));
    useTerminalStore.getState().addWatchlistItem(item("PYPL", 50));
    const s = useTerminalStore.getState();
    expect(s.watchlist).toEqual(["AAPL", "PYPL"]);
    expect(s.prices.PYPL).toBe(50);
    expect(s.flash.PYPL).toBeUndefined();
  });

  it("addWatchlistItem with null price leaves price unset", () => {
    useTerminalStore.getState().setWatchlist([item("AAPL", 100)]);
    useTerminalStore.getState().addWatchlistItem(item("ZZZ", null));
    expect(useTerminalStore.getState().prices.ZZZ).toBeUndefined();
  });

  it("removeWatchlistTicker removes, reselects, clears unheld state", () => {
    useTerminalStore.getState().setWatchlist([item("AAPL", 1), item("MSFT", 2), item("TSLA", 3)]);
    useTerminalStore.getState().select("MSFT");
    useTerminalStore.getState().removeWatchlistTicker("MSFT");
    const s = useTerminalStore.getState();
    expect(s.watchlist).toEqual(["AAPL", "TSLA"]);
    expect(s.selected).toBe("TSLA");
    expect(s.prices.MSFT).toBeUndefined();
  });
});

describe("held-aware removal", () => {
  beforeEach(() => resetStoreForTests());

  it("held ticker stays selected after removal from watchlist", () => {
    const st = useTerminalStore.getState();
    st.setWatchlist([item("AAPL", 1), item("MSFT", 2)]);
    st.syncHeld(["AAPL"]);
    st.select("AAPL");
    st.removeWatchlistTicker("AAPL");
    expect(useTerminalStore.getState().selected).toBe("AAPL");
  });
});
