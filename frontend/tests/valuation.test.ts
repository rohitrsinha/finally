import { describe, expect, it } from "vitest";
import { valuePositions } from "@/lib/valuation";

const pos = (o: Partial<Parameters<typeof valuePositions>[0][0]> = {}) => ({
  ticker: "AAPL",
  quantity: 10,
  avg_cost: 100,
  current_price: 105,
  ...o,
});

describe("valuePositions", () => {
  it("handles empty input", () => {
    expect(valuePositions([], {})).toEqual({ rows: [], positionsValue: 0 });
  });

  it("live price wins over current_price", () => {
    const v = valuePositions([pos()], { AAPL: 110 });
    expect(v.rows[0].price).toBe(110);
    expect(v.rows[0].marketValue).toBe(1100);
    expect(v.rows[0].pnl).toBe(100);
    expect(v.rows[0].pct).toBeCloseTo(10);
    expect(v.positionsValue).toBe(1100);
  });

  it("falls back to current_price when priced", () => {
    const v = valuePositions([pos()], {});
    expect(v.rows[0].price).toBe(105);
  });

  it("unpriced without live price yields null display and basis at current_price", () => {
    const v = valuePositions([pos({ priced: false })], {});
    const r = v.rows[0];
    expect(r.price).toBeNull();
    expect(r.marketValue).toBeNull();
    expect(r.pnl).toBeNull();
    expect(r.pct).toBeNull();
    expect(r.basis).toBe(1050);
    expect(r.weight).toBe(1);
  });

  it("weights sum to 1 and zero avg_cost gives pct 0", () => {
    const v = valuePositions(
      [pos(), pos({ ticker: "MSFT", quantity: 5, avg_cost: 0, current_price: 200 })],
      {},
    );
    expect(v.rows.reduce((s, r) => s + r.weight, 0)).toBeCloseTo(1);
    expect(v.rows[1].pct).toBe(0);
  });

  it("zero total gives weight 0, not NaN", () => {
    const v = valuePositions([pos({ quantity: 0 })], {});
    expect(v.rows[0].weight).toBe(0);
  });
});
