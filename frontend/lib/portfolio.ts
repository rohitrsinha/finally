import { create } from "zustand";
import { apiJson } from "@/lib/api";

export interface Position {
  ticker: string;
  quantity: number;
  avg_cost: number;
  current_price: number;
  market_value: number;
  unrealized_pnl: number;
  unrealized_pnl_percent: number;
}

export interface Portfolio {
  cash_balance: number;
  total_value: number;
  total_unrealized_pnl: number;
  positions: Position[];
}

interface PortfolioState {
  portfolio: Portfolio | null;
  error: boolean;
}

export const usePortfolioStore = create<PortfolioState>(() => ({
  portfolio: null,
  error: false,
}));

let inflight: Promise<void> | null = null;

async function fetchOnce(): Promise<void> {
  try {
    const portfolio = await apiJson<Portfolio>("/api/portfolio");
    usePortfolioStore.setState({ portfolio, error: false });
  } catch {
    usePortfolioStore.setState({ error: true });
  }
}

export function loadPortfolio(): Promise<void> {
  if (!inflight) {
    inflight = fetchOnce().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}

/** Re-fetch after a mutation (Phase 2); bypasses the in-flight guard. */
export function refreshPortfolio(): Promise<void> {
  return fetchOnce();
}

export function liveTotalValue(
  p: Pick<Portfolio, "cash_balance"> & {
    positions: Pick<Position, "ticker" | "quantity" | "current_price">[];
  },
  prices: Record<string, number>,
): number {
  let total = p.cash_balance;
  for (const pos of p.positions) {
    total += pos.quantity * (prices[pos.ticker] ?? pos.current_price);
  }
  return total;
}

export function resetPortfolioForTests(): void {
  inflight = null;
  usePortfolioStore.setState({ portfolio: null, error: false });
}
