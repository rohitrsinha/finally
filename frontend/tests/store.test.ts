import { beforeEach, describe, expect, it } from "vitest";
import {
  HISTORY_CAP,
  applyFrame,
  getHistory,
  resetStoreForTests,
  resolveSelection,
  useTerminalStore,
  type WirePrice,
} from "@/lib/store";

function wp(ticker: string, price: number, ts = 1): WirePrice {
  return {
    ticker,
    price,
    previous_price: price,
    timestamp: ts,
    change: 0,
    change_percent: 0,
    direction: "flat",
    reference_price: price,
    day_change: 0.5,
    day_change_percent: 0.25,
  };
}

function frame(prices: Record<string, number>, ts = 1) {
  return Object.fromEntries(
    Object.entries(prices).map(([t, p]) => [t, wp(t, p, ts)]),
  );
}

describe("store", () => {
  beforeEach(() => resetStoreForTests());

  it("only changed tickers get flash and histVersion bumps", () => {
    const tickers = ["AAPL", "MSFT", "GOOGL", "AMZN", "TSLA", "NVDA", "META", "JPM", "V", "NFLX"];
    const base = Object.fromEntries(tickers.map((t, i) => [t, 100 + i]));
    useTerminalStore.getState().ingest(frame(base, 1));
    const before = useTerminalStore.getState();
    useTerminalStore.getState().ingest(frame({ ...base, AAPL: 101 }, 2));
    const after = useTerminalStore.getState();
    for (const t of tickers.slice(1)) {
      expect(after.prices[t]).toBe(before.prices[t]);
      expect(after.histVersion[t]).toBe(before.histVersion[t]);
      expect(after.flash[t]).toBeUndefined();
    }
    expect(after.flash.AAPL).toEqual({ dir: "up", seq: 1 });
    expect(after.histVersion.AAPL).toBe((before.histVersion.AAPL ?? 0) + 1);
  });

  it("stores unwatched tickers (D-26)", () => {
    useTerminalStore.getState().ingest(frame({ PYPL: 60 }));
    expect(useTerminalStore.getState().prices.PYPL).toBe(60);
  });

  it("history appends only on change or new ticker", () => {
    const s = useTerminalStore.getState();
    s.ingest(frame({ AAPL: 100 }, 1));
    s.ingest(frame({ AAPL: 100 }, 2));
    s.ingest(frame({ AAPL: 101 }, 3));
    const h = getHistory("AAPL");
    expect(h.p).toEqual([100, 101]);
    expect(h.t).toEqual([1, 3]);
  });

  it("caps history at HISTORY_CAP dropping oldest", () => {
    expect(HISTORY_CAP).toBe(14400);
    const state = useTerminalStore.getState();
    for (let i = 0; i < HISTORY_CAP + 5; i++) {
      state.ingest(frame({ AAPL: 100 + i }, i));
    }
    const h = getHistory("AAPL");
    expect(h.p.length).toBe(HISTORY_CAP);
    expect(h.p[0]).toBe(105);
    expect(h.p[h.p.length - 1]).toBe(100 + HISTORY_CAP + 4);
    expect(useTerminalStore.getState().prices.AAPL).toBe(100 + HISTORY_CAP + 4);
  });

  it("stale initially, cleared by first frame, set when status leaves live", () => {
    const s = useTerminalStore.getState();
    expect(s.stale).toBe(true);
    s.markOpen();
    s.ingest(frame({ AAPL: 100 }));
    expect(useTerminalStore.getState().stale).toBe(false);
    useTerminalStore.getState().setStatus("reconnecting");
    expect(useTerminalStore.getState().stale).toBe(true);
  });

  it("applyFrame returns a partial", () => {
    const state = useTerminalStore.getState();
    const out = applyFrame(state, frame({ AAPL: 100 }));
    expect(out.prices?.AAPL).toBe(100);
    expect(out.stale).toBe(false);
  });

  it("resolveSelection", () => {
    expect(resolveSelection(["AAPL", "MSFT"], null)).toBe("AAPL");
    expect(resolveSelection(["AAPL", "MSFT"], "MSFT")).toBe("MSFT");
    expect(resolveSelection(["AAPL"], "ZZZ")).toBe("AAPL");
    expect(resolveSelection([], "AAPL")).toBeNull();
  });

  it("setWatchlist seeds prices without flashing and selects first", () => {
    useTerminalStore.getState().setWatchlist([
      { ticker: "AAPL", price: 190.1, previous_price: 190, timestamp: 1, change: 0.1, change_percent: 0.05, direction: "up", reference_price: 190, day_change: 0.1, day_change_percent: 0.05 },
      { ticker: "MSFT", price: null, previous_price: null, timestamp: null, change: null, change_percent: null, direction: null, reference_price: null, day_change: null, day_change_percent: null },
    ]);
    const s = useTerminalStore.getState();
    expect(s.watchlist).toEqual(["AAPL", "MSFT"]);
    expect(s.prices.AAPL).toBe(190.1);
    expect(s.prices.MSFT).toBeUndefined();
    expect(s.flash.AAPL).toBeUndefined();
    expect(s.dayChangePct.AAPL).toBe(0.05);
    expect(s.selected).toBe("AAPL");
  });
});
