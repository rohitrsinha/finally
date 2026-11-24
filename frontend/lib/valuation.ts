// Single shared live-valuation formula (heatmap now; positions table, header
// and P&L now-point later). Totals keep the Phase 1 liveTotalValue fallback
// (prices[t] ?? current_price) so every surface agrees exactly.

export interface ValuationPosition {
  ticker: string;
  quantity: number;
  avg_cost: number;
  current_price: number;
  priced?: boolean;
}

export interface ValuedRow {
  ticker: string;
  quantity: number;
  avgCost: number;
  price: number | null;
  marketValue: number | null;
  pnl: number | null;
  pct: number | null;
  basis: number;
  weight: number;
}

export interface Valuation {
  rows: ValuedRow[];
  positionsValue: number;
}

export function valuePositions(
  positions: ValuationPosition[],
  prices: Record<string, number>,
): Valuation {
  let positionsValue = 0;
  const partial = positions.map((p) => {
    const live = prices[p.ticker];
    const hasLive = typeof live === "number" && Number.isFinite(live);
    const known = hasLive || p.priced !== false;
    const price = hasLive ? live : p.current_price;
    const basis = p.quantity * price;
    positionsValue += basis;
    return { p, known, price, basis };
  });

  const rows: ValuedRow[] = partial.map(({ p, known, price, basis }) => {
    const marketValue = known ? basis : null;
    const pnl = known ? p.quantity * (price - p.avg_cost) : null;
    const pct = known ? (p.avg_cost > 0 ? ((price - p.avg_cost) / p.avg_cost) * 100 : 0) : null;
    return {
      ticker: p.ticker,
      quantity: p.quantity,
      avgCost: p.avg_cost,
      price: known ? price : null,
      marketValue,
      pnl,
      pct,
      basis,
      weight: positionsValue > 0 ? basis / positionsValue : 0,
    };
  });
  return { rows, positionsValue };
}
