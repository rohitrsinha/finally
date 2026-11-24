import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ apiJson: vi.fn() }));
import { apiJson } from "@/lib/api";
import {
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
