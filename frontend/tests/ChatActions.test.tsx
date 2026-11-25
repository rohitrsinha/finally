import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChatActionRow } from "@/components/ChatActionRow";
import { actionText } from "@/lib/chatCopy";
import type { ChatAction } from "@/lib/chat";
import { resetStoreForTests, useTerminalStore } from "@/lib/store";

const buy = (o: Partial<ChatAction> = {}): ChatAction => ({
  kind: "trade", status: "ok", ticker: "NVDA", side: "buy", quantity: 5,
  price: 892.1, total: 4460.5, ...o,
});

describe("actionText", () => {
  it("success rows", () => {
    expect(actionText(buy())).toBe("✓ Bought 5 NVDA @ $892.10 · $4,460.50");
    expect(actionText(buy({ side: "sell" }))).toBe("✓ Sold 5 NVDA @ $892.10 · $4,460.50");
    expect(actionText({ kind: "watchlist", status: "ok", ticker: "PYPL", watchlist_action: "add" }))
      .toBe("✓ Added PYPL to watchlist");
    expect(actionText({ kind: "watchlist", status: "ok", ticker: "PYPL", watchlist_action: "remove" }))
      .toBe("✓ Removed PYPL from watchlist");
  });

  it("insufficient cash with and without numbers", () => {
    const f: ChatAction = { kind: "trade", status: "failed", ticker: "TSLA", side: "buy",
      quantity: 500, code: "insufficient_cash", need: 120275, have: 10000 };
    expect(actionText(f)).toBe("✗ Buy 500 TSLA — insufficient cash (need $120,275.00, have $10,000.00)");
    expect(actionText({ ...f, need: undefined, have: undefined })).toBe("✗ Buy 500 TSLA — insufficient cash");
  });

  it("insufficient shares", () => {
    const f: ChatAction = { kind: "trade", status: "failed", ticker: "AAPL", side: "sell",
      quantity: 5, code: "insufficient_shares", held: 2 };
    expect(actionText(f)).toBe("✗ Sell 5 AAPL — insufficient shares (hold 2, need 5)");
    expect(actionText({ ...f, held: 0 })).toBe("✗ Sell 5 AAPL — no shares held");
  });

  it("reason table", () => {
    const base: ChatAction = { kind: "trade", status: "failed", ticker: "X", side: "buy", quantity: 1 };
    const cases: Record<string, string> = {
      no_price: "no live price yet",
      invalid_ticker: "invalid ticker",
      invalid_quantity: "invalid quantity",
      invalid_side: "invalid order",
      invalid_order: "invalid order",
      trade_too_small: "trade value under $0.01",
      unknown_outcome: "status unknown — check your positions",
      watchlist_duplicate: "already on your watchlist",
      watchlist_not_found: "not on your watchlist",
    };
    for (const [code, reason] of Object.entries(cases)) {
      expect(actionText({ ...base, code })).toBe(`✗ Buy 1 X — ${reason}`);
    }
    expect(actionText({ ...base, code: "weird", reason: "Something Odd" })).toBe("✗ Buy 1 X — something Odd");
  });

  it("watchlist failure and null ticker", () => {
    expect(actionText({ kind: "watchlist", status: "failed", ticker: "AAPL", watchlist_action: "add",
      code: "watchlist_duplicate" })).toBe("✗ Add AAPL — already on your watchlist");
    expect(actionText({ kind: "trade", status: "failed", ticker: null, side: "buy", quantity: 5,
      code: "invalid_ticker" })).toBe("✗ Buy 5 — invalid ticker");
  });

  it("skipped rows", () => {
    const dep: ChatAction = { kind: "trade", status: "skipped", ticker: "X", side: "buy", quantity: 1,
      code: "skipped_dependency",
      depends_on: { kind: "trade", side: "buy", quantity: 6, ticker: "AAPL", status: "failed" } };
    expect(actionText(dep)).toBe("— skipped: depends on failed Buy 6 AAPL");
    expect(actionText({ ...dep, depends_on: { ...dep.depends_on!, status: "skipped" } }))
      .toBe("— skipped: depends on skipped Buy 6 AAPL");
    expect(actionText({ ...dep, depends_on: { kind: "watchlist", watchlist_action: "add", ticker: "PYPL", status: "failed" } }))
      .toBe("— skipped: depends on failed Add PYPL");
    expect(actionText({ kind: "trade", status: "skipped", ticker: "X", code: "skipped_cap" }))
      .toBe("— skipped: too many actions in one request");
    expect(actionText({ kind: "trade", status: "skipped", ticker: "X", code: "skipped_timeout" }))
      .toBe("— skipped: request ran out of time");
  });

  it("proposed steps", () => {
    expect(actionText({ kind: "trade", status: "proposed", ticker: "META", side: "sell", quantity: 2,
      step: 2, depends_on_step: 1 })).toBe("2. Sell 2 META — needs step 1");
    expect(actionText({ kind: "trade", status: "proposed", ticker: "META", side: "buy", quantity: 2,
      step: 1, depends_on_step: null })).toBe("1. Buy 2 META");
  });
});

describe("ChatActionRow", () => {
  beforeEach(() => resetStoreForTests());

  it("renders data attributes and sr-only prefix", () => {
    render(<ChatActionRow action={buy()} />);
    const row = screen.getByTestId("chat-action");
    expect(row.dataset.kind).toBe("trade");
    expect(row.dataset.status).toBe("ok");
    expect(row.dataset.side).toBe("buy");
    expect(row.dataset.ticker).toBe("NVDA");
    expect(row.dataset.quantity).toBe("5");
    expect(row.dataset.price).toBe("892.1");
    expect(row.dataset.total).toBe("4460.5");
    expect(row.textContent).toContain("Succeeded: ");
    expect(row.querySelector('[aria-hidden="true"]')?.textContent).toBe("✓");
  });

  it("failed/proposed prefixes and data-code/data-step", () => {
    const { rerender } = render(<ChatActionRow action={{ kind: "trade", status: "failed", ticker: "A",
      side: "buy", quantity: 1, code: "no_price" }} />);
    expect(screen.getByTestId("chat-action").dataset.code).toBe("no_price");
    expect(screen.getByTestId("chat-action").textContent).toContain("Failed: ");
    rerender(<ChatActionRow action={{ kind: "trade", status: "proposed", ticker: "A", side: "buy",
      quantity: 1, step: 3 }} />);
    expect(screen.getByTestId("chat-action").dataset.step).toBe("3");
    expect(screen.getByTestId("chat-action").textContent).toContain("Proposed: ");
  });

  it("ticker button selects ticker; null ticker has no button", () => {
    const select = vi.fn();
    useTerminalStore.setState({ select, watchlist: ["NVDA"] } as never);
    const { rerender } = render(<ChatActionRow action={buy()} />);
    const btn = screen.getByTestId("chat-action-ticker-NVDA");
    expect(btn.getAttribute("aria-label")).toBe("Show NVDA chart");
    fireEvent.click(btn);
    expect(select).toHaveBeenCalledWith("NVDA");
    rerender(<ChatActionRow action={{ kind: "trade", status: "failed", ticker: null, side: "buy",
      quantity: 5, code: "invalid_ticker" }} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("renders unwatched, unheld or invalid tickers as plain text (WR-04)", () => {
    const select = vi.fn();
    useTerminalStore.setState({ select, watchlist: ["AAPL"], held: ["META"] } as never);
    const { rerender } = render(<ChatActionRow action={{ kind: "trade", status: "failed",
      ticker: "Apple Inc", side: "buy", quantity: 1, code: "invalid_ticker" }} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByTestId("chat-action").textContent).toContain("Apple Inc");
    rerender(<ChatActionRow action={{ kind: "watchlist", status: "ok", ticker: "PYPL",
      watchlist_action: "remove" }} />);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<ChatActionRow action={buy({ ticker: "META", side: "sell" })} />);
    fireEvent.click(screen.getByTestId("chat-action-ticker-META"));
    expect(select).toHaveBeenCalledWith("META");
  });
});
