import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HIDDEN_CLOSE_MS, ensureStream, resetStreamForTests } from "@/lib/stream";
import { resetStoreForTests, useTerminalStore } from "@/lib/store";
import { FakeEventSource } from "./helpers/fakeEventSource";

const factory = (u: string) => new FakeEventSource(u) as unknown as EventSource;
const last = () => FakeEventSource.instances[FakeEventSource.instances.length - 1];
const status = () => useTerminalStore.getState().status;
const setVisibility = (v: "visible" | "hidden") => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v });
  document.dispatchEvent(new Event("visibilitychange"));
};

describe("stream", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.reset();
    resetStreamForTests();
    resetStoreForTests();
  });
  afterEach(() => {
    setVisibility("visible");
    resetStreamForTests();
    vi.useRealTimers();
  });

  it("is a singleton", () => {
    ensureStream("/x", factory);
    ensureStream("/x", factory);
    expect(FakeEventSource.instances.length).toBe(1);
  });

  it("status transitions", () => {
    ensureStream("/x", factory);
    expect(status()).toBe("connecting");
    last().emitOpen();
    expect(status()).toBe("live");
    last().emitError(0);
    expect(status()).toBe("reconnecting");
  });

  it("manual backoff after CLOSED, cap and reset", () => {
    ensureStream("/x", factory);
    const first = last();
    first.emitError(2);
    expect(first.closed).toBe(true);
    expect(status()).toBe("reconnecting");
    vi.advanceTimersByTime(999);
    expect(FakeEventSource.instances.length).toBe(1);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.instances.length).toBe(2);
    expect(status()).toBe("reconnecting");

    last().emitError(2);
    vi.advanceTimersByTime(1999);
    expect(FakeEventSource.instances.length).toBe(2);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.instances.length).toBe(3);

    for (const wait of [4000, 8000, 10000, 10000]) {
      const n = FakeEventSource.instances.length;
      last().emitError(2);
      vi.advanceTimersByTime(wait - 1);
      expect(FakeEventSource.instances.length).toBe(n);
      vi.advanceTimersByTime(1);
      expect(FakeEventSource.instances.length).toBe(n + 1);
    }

    last().emitOpen();
    expect(status()).toBe("live");
    const n = FakeEventSource.instances.length;
    last().emitError(2);
    vi.advanceTimersByTime(1000);
    expect(FakeEventSource.instances.length).toBe(n + 1);
  });

  it("prices event reaches the store; malformed frames do not throw", () => {
    ensureStream("/x", factory);
    last().emitOpen();
    last().emitPrices({
      AAPL: { ticker: "AAPL", price: 190, previous_price: 190, timestamp: 1, change: 0, change_percent: 0, direction: "flat", reference_price: 190, day_change: 0, day_change_percent: 0 },
    });
    expect(useTerminalStore.getState().prices.AAPL).toBe(190);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => last().emitRaw("prices", "{not json")).not.toThrow();
    spy.mockRestore();
  });

  it("escalates to offline after 10s of failed reconnecting (D-19)", () => {
    ensureStream("/x", factory);
    last().emitOpen();
    last().emitError(0);
    expect(status()).toBe("reconnecting");
    vi.advanceTimersByTime(9_999);
    expect(status()).toBe("reconnecting");
    vi.advanceTimersByTime(1);
    expect(status()).toBe("offline");
  });

  it("repeated errors neither restart the timer nor flip offline back", () => {
    ensureStream("/x", factory);
    last().emitOpen();
    last().emitError(0);
    vi.advanceTimersByTime(6_000);
    last().emitError(0);
    vi.advanceTimersByTime(4_000);
    expect(status()).toBe("offline");
    last().emitError(0);
    expect(status()).toBe("offline");
  });

  it("CLOSED retries keep offline and do not downgrade it", () => {
    ensureStream("/x", factory);
    last().emitError(2);
    expect(status()).toBe("reconnecting");
    vi.advanceTimersByTime(1000);
    expect(FakeEventSource.instances.length).toBe(2);
    last().emitError(2);
    vi.advanceTimersByTime(9_000);
    expect(status()).toBe("offline");
    vi.advanceTimersByTime(2000);
    expect(FakeEventSource.instances.length).toBeGreaterThanOrEqual(3);
    expect(status()).toBe("offline");
  });

  it("recovers to live without flash and clears the timer", () => {
    ensureStream("/x", factory);
    last().emitOpen();
    last().emitError(0);
    vi.advanceTimersByTime(10_000);
    expect(status()).toBe("offline");
    last().emitOpen();
    expect(status()).toBe("live");
    expect(useTerminalStore.getState().baselineNext).toBe(true);
    vi.advanceTimersByTime(20_000);
    expect(status()).toBe("live");
  });

  it("resetStreamForTests clears the offline timer", () => {
    ensureStream("/x", factory);
    last().emitError(0);
    resetStreamForTests();
    resetStoreForTests();
    vi.advanceTimersByTime(20_000);
    expect(status()).toBe("connecting");
  });

  describe("hidden tabs release their connection slot", () => {
    it("closes after the grace period and reopens on show", () => {
      ensureStream("/x", factory);
      const first = last();
      first.emitOpen();
      setVisibility("hidden");
      vi.advanceTimersByTime(HIDDEN_CLOSE_MS - 1);
      expect(first.closed).toBe(false);
      vi.advanceTimersByTime(1);
      expect(first.closed).toBe(true);
      // Paused, not failed: no OFFLINE escalation while hidden.
      vi.advanceTimersByTime(60_000);
      expect(status()).not.toBe("offline");
      expect(FakeEventSource.instances.length).toBe(1);

      setVisibility("visible");
      expect(FakeEventSource.instances.length).toBe(2);
      expect(status()).toBe("reconnecting");
      last().emitOpen();
      expect(status()).toBe("live");
      expect(useTerminalStore.getState().baselineNext).toBe(true);
    });

    it("a quick hide/show keeps the same stream", () => {
      ensureStream("/x", factory);
      const first = last();
      first.emitOpen();
      setVisibility("hidden");
      vi.advanceTimersByTime(HIDDEN_CLOSE_MS - 500);
      setVisibility("visible");
      vi.advanceTimersByTime(HIDDEN_CLOSE_MS * 2);
      expect(first.closed).toBe(false);
      expect(FakeEventSource.instances.length).toBe(1);
    });

    it("cancels a pending backoff retry while hidden", () => {
      ensureStream("/x", factory);
      last().emitOpen();
      setVisibility("hidden");
      vi.advanceTimersByTime(HIDDEN_CLOSE_MS - 100);
      // Stream drops just before the grace period ends: a 1000ms retry is pending.
      last().emitError(2);
      expect(last().closed).toBe(true);
      vi.advanceTimersByTime(100); // pause() runs with the retry still queued
      vi.advanceTimersByTime(30_000);
      expect(FakeEventSource.instances.length).toBe(1);
      expect(status()).not.toBe("offline");
      setVisibility("visible");
      expect(FakeEventSource.instances.length).toBe(2);
    });

    it("a tab that starts hidden does not open until shown (WR-08)", () => {
      setVisibility("hidden");
      ensureStream("/x", factory);
      vi.advanceTimersByTime(30_000);
      expect(FakeEventSource.instances.length).toBe(0);
      setVisibility("visible");
      expect(FakeEventSource.instances.length).toBe(1);
      last().emitOpen();
      expect(status()).toBe("live");
    });

    it("ensureStream while paused does not open a second stream", () => {
      ensureStream("/x", factory);
      setVisibility("hidden");
      vi.advanceTimersByTime(HIDDEN_CLOSE_MS);
      ensureStream("/x", factory);
      expect(FakeEventSource.instances.length).toBe(1);
      setVisibility("visible");
      expect(FakeEventSource.instances.length).toBe(2);
    });
  });

  it("stores the data source from the source event", () => {
    ensureStream("/x", factory);
    last().emitOpen();
    last().emitRaw("source", JSON.stringify({ source: "simulator", simulated: true, reason: "rejected" }));
    expect(useTerminalStore.getState().dataSource).toEqual({
      source: "simulator",
      simulated: true,
      reason: "rejected",
    });
    last().emitRaw("source", "not json");
    expect(useTerminalStore.getState().dataSource?.source).toBe("simulator");
  });
});
