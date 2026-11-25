import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ apiJson: vi.fn(), executeTrade: vi.fn() }));
import { apiJson, executeTrade } from "@/lib/api";
import { resetStoreForTests, useTerminalStore } from "@/lib/store";
import {
  applyTradeResult,
  noteFills,
  submitTrade,
  liveTotalValue,
  loadPortfolio,
  resetPortfolioForTests,
  usePortfolioStore,
} from "@/lib/portfolio";

const mocked = vi.mocked(apiJson);

beforeEach(() => {
  resetPortfolioForTests();
  mocked.mockReset();
});

describe("liveTotalValue", () => {
  it("is cash with no positions", () => {
    expect(liveTotalValue({ cash_balance: 10000, positions: [] }, {})).toBe(10000);
  });
  it("uses streamed price, falling back to current_price", () => {
    const p = {
      cash_balance: 5000,
      positions: [{ ticker: "AAPL", quantity: 10, current_price: 190 }],
    };
    expect(liveTotalValue(p, { AAPL: 200 })).toBe(7000);
    expect(liveTotalValue(p, {})).toBe(6900);
  });
});

describe("loadPortfolio", () => {
  it("dedupes concurrent calls", async () => {
    mocked.mockResolvedValue({
      cash_balance: 1, total_value: 1, total_unrealized_pnl: 0, positions: [],
    });
    await Promise.all([loadPortfolio(), loadPortfolio()]);
    expect(mocked).toHaveBeenCalledTimes(1);
    expect(usePortfolioStore.getState().portfolio?.cash_balance).toBe(1);
  });
  it("sets error on failure", async () => {
    mocked.mockRejectedValue(new Error("boom"));
    await loadPortfolio();
    expect(usePortfolioStore.getState().error).toBe(true);
  });
});

describe("applyTradeResult", () => {
  const mk = (cash: number) => ({
    cash_balance: cash, total_value: cash, total_unrealized_pnl: 0, positions: [],
  });
  const res = (cash: number) => ({
    trade: {
      id: "t", ticker: "AAPL", side: "buy" as const, quantity: 1, price: 1, total: 1,
      executed_at: "x",
    },
    portfolio: mk(cash),
  });

  it("sets portfolio and increments lastFill.seq", () => {
    applyTradeResult(res(100));
    const a = usePortfolioStore.getState();
    expect(a.portfolio?.cash_balance).toBe(100);
    expect(a.lastFill).toMatchObject({ ticker: "AAPL", side: "buy", seq: 1 });
    applyTradeResult(res(90));
    expect(usePortfolioStore.getState().lastFill?.seq).toBe(2);
  });

  it("ignores a GET that started before the trade result", async () => {
    let resolveGet!: (v: ReturnType<typeof mk>) => void;
    mocked.mockReturnValue(new Promise((r) => (resolveGet = r)));
    const p = loadPortfolio();
    applyTradeResult(res(50));
    resolveGet(mk(999));
    await p;
    expect(usePortfolioStore.getState().portfolio?.cash_balance).toBe(50);
  });

  it("submitTrade calls executeTrade then applies", async () => {
    vi.mocked(executeTrade).mockResolvedValue(res(70));
    await submitTrade("AAPL", "buy", 1);
    expect(executeTrade).toHaveBeenCalledWith({ ticker: "AAPL", side: "buy", quantity: 1 });
    expect(usePortfolioStore.getState().portfolio?.cash_balance).toBe(70);
  });

  it("portfolio:null keeps the old portfolio, records the fill, and refetches", async () => {
    applyTradeResult(res(100));
    mocked.mockResolvedValue(mk(42));
    applyTradeResult({ ...res(0), portfolio: null });
    expect(usePortfolioStore.getState().portfolio?.cash_balance).toBe(100);
    expect(usePortfolioStore.getState().lastFill?.seq).toBe(2);
    expect(mocked).toHaveBeenCalledTimes(1);
    expect(mocked).toHaveBeenCalledWith("/api/portfolio");
    await vi.waitFor(() =>
      expect(usePortfolioStore.getState().portfolio?.cash_balance).toBe(42),
    );
  });

  it("reset clears lastFill", () => {
    applyTradeResult(res(1));
    resetPortfolioForTests();
    expect(usePortfolioStore.getState().lastFill).toBeNull();
  });
});

describe("held sync", () => {
  const mk = (tickers: string[]) => ({
    cash_balance: 1,
    total_value: 1,
    total_unrealized_pnl: 0,
    positions: tickers.map((t) => ({
      ticker: t,
      quantity: 1,
      avg_cost: 1,
      current_price: 1,
      market_value: 1,
      unrealized_pnl: 0,
      unrealized_pnl_percent: 0,
    })),
  });
  it("follows the portfolio positions", async () => {
    resetStoreForTests();
    mocked.mockResolvedValue(mk(["AAPL", "PYPL"]));
    await loadPortfolio();
    expect(useTerminalStore.getState().held).toEqual(["AAPL", "PYPL"]);
    mocked.mockResolvedValue(mk(["AAPL"]));
    await loadPortfolio();
    expect(useTerminalStore.getState().held).toEqual(["AAPL"]);
  });
});

describe("noteFills", () => {
  it("sets tickers, last ticker/side, bumps seq once", () => {
    noteFills([
      { ticker: "NVDA", side: "buy" },
      { ticker: "AAPL", side: "sell" },
    ]);
    const f = usePortfolioStore.getState().lastFill!;
    expect(f.tickers).toEqual(["NVDA", "AAPL"]);
    expect(f.ticker).toBe("AAPL");
    expect(f.side).toBe("sell");
    expect(f.seq).toBe(1);
    expect(Date.now() - f.at).toBeLessThan(1000);
    noteFills([{ ticker: "X", side: "buy" }]);
    expect(usePortfolioStore.getState().lastFill!.seq).toBe(2);
  });
  it("is a no-op for an empty array", () => {
    noteFills([]);
    expect(usePortfolioStore.getState().lastFill).toBeNull();
  });
  it("de-duplicates tickers", () => {
    noteFills([
      { ticker: "AAPL", side: "buy" },
      { ticker: "AAPL", side: "buy" },
    ]);
    expect(usePortfolioStore.getState().lastFill!.tickers).toEqual(["AAPL"]);
  });
});
