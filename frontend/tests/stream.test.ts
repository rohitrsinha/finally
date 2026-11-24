import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureStream, resetStreamForTests } from "@/lib/stream";
import { resetStoreForTests, useTerminalStore } from "@/lib/store";
import { FakeEventSource } from "./helpers/fakeEventSource";

const factory = (u: string) => new FakeEventSource(u) as unknown as EventSource;
const last = () => FakeEventSource.instances[FakeEventSource.instances.length - 1];
const status = () => useTerminalStore.getState().status;

describe("stream", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.reset();
    resetStreamForTests();
    resetStoreForTests();
  });
  afterEach(() => {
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
});
