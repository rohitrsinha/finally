import { Profiler, type ReactNode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WatchlistRow } from "@/components/WatchlistRow";
import { PriceCell } from "@/components/PriceCell";
import { ConnectionIndicator } from "@/components/ConnectionIndicator";
import {
  resetStoreForTests,
  useTerminalStore,
  type WirePrice,
} from "@/lib/store";

function wp(ticker: string, price: number, pct = 0.06): WirePrice {
  return {
    ticker, price, previous_price: price, timestamp: 1, change: 0, change_percent: 0,
    direction: "flat", reference_price: price, day_change: 0.1, day_change_percent: pct,
  };
}
function frame(p: Record<string, number>, pct = 0.06) {
  return Object.fromEntries(Object.entries(p).map(([t, v]) => [t, wp(t, v, pct)]));
}
const st = () => useTerminalStore.getState();

beforeEach(() => {
  resetStoreForTests();
});

describe("WatchlistRow", () => {
  it("renders ticker, price and change with data attributes", () => {
    act(() => {
      st().markOpen();
      st().ingest(frame({ AAPL: 190.12 }));
    });
    render(<WatchlistRow ticker="AAPL" />);
    expect(screen.getByTestId("watchlist-row-AAPL")).toBeInTheDocument();
    expect(screen.getByTestId("watchlist-ticker-AAPL")).toHaveTextContent("AAPL");
    const price = screen.getByTestId("price-AAPL");
    expect(price).toHaveTextContent("190.12");
    expect(price).toHaveAttribute("data-price", "190.12");
    const change = screen.getByTestId("change-AAPL");
    expect(change).toHaveTextContent("+0.06%");
    expect(change).toHaveAttribute("data-sign", "up");
  });

  it("renders em dash when price is missing", () => {
    render(<WatchlistRow ticker="ZZZ" />);
    expect(screen.getByTestId("price-ZZZ")).toHaveTextContent("—");
    expect(screen.getByTestId("change-ZZZ")).toHaveTextContent("—");
  });

  it("only the changed row re-renders", () => {
    act(() => {
      st().markOpen();
      st().ingest(frame({ AAPL: 100, MSFT: 200, GOOGL: 300 }));
    });
    const counts: Record<string, number> = {};
    const wrap = (t: string): ReactNode => (
      <Profiler key={t} id={t} onRender={(id) => (counts[id] = (counts[id] ?? 0) + 1)}>
        <WatchlistRow ticker={t} />
      </Profiler>
    );
    render(<div>{["AAPL", "MSFT", "GOOGL"].map(wrap)}</div>);
    const before = { ...counts };
    act(() => {
      st().ingest(frame({ AAPL: 101, MSFT: 200, GOOGL: 300 }));
    });
    expect(counts.AAPL).toBeGreaterThan(before.AAPL);
    expect(counts.MSFT).toBe(before.MSFT);
    expect(counts.GOOGL).toBe(before.GOOGL);
  });

  it("selection via click and keyboard", () => {
    act(() => st().setWatchlist([]));
    render(
      <>
        <WatchlistRow ticker="AAPL" />
        <WatchlistRow ticker="MSFT" />
      </>,
    );
    act(() => st().select("AAPL"));
    expect(screen.getByTestId("watchlist-row-AAPL")).toHaveAttribute("data-selected", "true");
    fireEvent.click(screen.getByTestId("watchlist-row-MSFT"));
    expect(screen.getByTestId("watchlist-row-MSFT")).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId("watchlist-row-MSFT")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("watchlist-row-AAPL")).toHaveAttribute("aria-pressed", "false");
    fireEvent.keyDown(screen.getByTestId("watchlist-row-AAPL"), { key: "Enter" });
    expect(screen.getByTestId("watchlist-row-AAPL")).toHaveAttribute("data-selected", "true");
    fireEvent.keyDown(screen.getByTestId("watchlist-row-MSFT"), { key: " " });
    expect(screen.getByTestId("watchlist-row-MSFT")).toHaveAttribute("data-selected", "true");
  });

  it("dims price and change when stale", () => {
    render(<WatchlistRow ticker="AAPL" />);
    expect(st().stale).toBe(true);
    expect(screen.getByTestId("price-AAPL").className).toContain("opacity-60");
    expect(screen.getByTestId("change-AAPL").className).toContain("opacity-60");
    act(() => {
      st().markOpen();
      st().ingest(frame({ AAPL: 100 }));
    });
    expect(screen.getByTestId("price-AAPL").className).not.toContain("opacity-60");
  });
});

describe("PriceCell flash", () => {
  it("animates on seq change with tint, cancels previous", () => {
    const cancel = vi.fn();
    const animate = vi.fn(() => ({ cancel }));
    HTMLElement.prototype.animate = animate as unknown as HTMLElement["animate"];
    act(() => {
      st().markOpen();
      st().ingest(frame({ AAPL: 100 }));
    });
    render(<PriceCell ticker="AAPL" />);
    expect(animate).not.toHaveBeenCalled();
    act(() => st().ingest(frame({ AAPL: 101 })));
    expect(animate).toHaveBeenCalledTimes(1);
    const call = animate.mock.calls[0] as unknown as [
      Array<{ backgroundColor: string }>,
      { duration: number },
    ];
    expect(call[0][0].backgroundColor).toContain("rgba(63,185,80,0.28)");
    expect(call[1].duration).toBe(500);
    expect(cancel).not.toHaveBeenCalled();
    act(() => st().ingest(frame({ AAPL: 99 })));
    expect(animate).toHaveBeenCalledTimes(2);
    expect(cancel).toHaveBeenCalledTimes(1);
    const call2 = animate.mock.calls[1] as unknown as [Array<{ backgroundColor: string }>];
    expect(call2[0][0].backgroundColor).toContain("rgba(248,81,73,0.28)");
  });
});

describe("ConnectionIndicator", () => {
  it("maps statuses", () => {
    render(<ConnectionIndicator />);
    const el = screen.getByTestId("connection-indicator");
    expect(el).toHaveAttribute("role", "status");
    expect(el).toHaveAttribute("data-status", "reconnecting");
    expect(el).toHaveTextContent("RECONNECTING");
    act(() => st().markOpen());
    expect(el).toHaveAttribute("data-status", "live");
    expect(el).toHaveTextContent("LIVE");
    act(() => st().setStatus("offline"));
    expect(el).toHaveAttribute("data-status", "offline");
    expect(el).toHaveTextContent("OFFLINE");
    act(() => st().setStatus("reconnecting"));
    expect(el).toHaveAttribute("data-status", "reconnecting");
  });
});
