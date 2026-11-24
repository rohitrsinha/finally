import { createElement } from "react";
import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PriceCell } from "@/components/PriceCell";
import { resetStoreForTests, useTerminalStore, type WirePrice } from "@/lib/store";

function f(price: number, ticker = "A"): Record<string, WirePrice> {
  return {
    [ticker]: {
      ticker, price, previous_price: price, timestamp: 1, change: 0, change_percent: 0,
      direction: "flat", reference_price: price, day_change: 0, day_change_percent: 0,
    },
  };
}
const st = () => useTerminalStore.getState();

describe("flash rules (D-09)", () => {
  beforeEach(() => resetStoreForTests());

  it("first price no flash; changes flash with incrementing seq", () => {
    st().ingest(f(100));
    expect(st().flash.A).toBeUndefined();
    st().ingest(f(101));
    expect(st().flash.A).toEqual({ dir: "up", seq: 1 });
    st().ingest(f(101));
    expect(st().flash.A).toEqual({ dir: "up", seq: 1 });
    st().ingest(f(102));
    expect(st().flash.A).toEqual({ dir: "up", seq: 2 });
    st().ingest(f(100));
    expect(st().flash.A).toEqual({ dir: "down", seq: 3 });
  });

  it("no flash on first frame after open (baselineNext)", () => {
    st().ingest(f(100));
    st().markOpen();
    expect(st().baselineNext).toBe(true);
    st().ingest(f(105));
    expect(st().flash.A).toBeUndefined();
    expect(st().prices.A).toBe(105);
    expect(st().baselineNext).toBe(false);
    st().ingest(f(104));
    expect(st().flash.A).toEqual({ dir: "down", seq: 1 });
  });

  it("Pitfall 5: [A],[A'],reconnect,[A''] flashes only for A'", () => {
    st().markOpen();
    st().ingest(f(100));
    st().ingest(f(101));
    expect(st().flash.A?.seq).toBe(1);
    st().setStatus("reconnecting");
    st().markOpen();
    st().ingest(f(110));
    expect(st().flash.A?.seq).toBe(1);
    expect(st().prices.A).toBe(110);
  });
});

describe("PriceCell mount (D-17, WR-02)", () => {
  beforeEach(() => resetStoreForTests());

  it("does not animate on mount with an existing flash, animates on later change", () => {
    const animate = vi.fn(() => ({ cancel: vi.fn() }));
    HTMLElement.prototype.animate = animate as unknown as HTMLElement["animate"];
    useTerminalStore.setState({
      prices: { AAPL: 190 },
      flash: { AAPL: { dir: "up", seq: 3 } },
    });
    render(createElement(PriceCell, { ticker: "AAPL" }));
    expect(animate).not.toHaveBeenCalled();
    act(() => st().ingest(f(191, "AAPL")));
    expect(animate).toHaveBeenCalledTimes(1);
  });
});
