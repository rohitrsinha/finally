import { create } from "zustand";
import { apiJson, executeTrade } from "@/lib/api";
import { useTerminalStore } from "@/lib/store";
import { valuePositions } from "@/lib/valuation";

export interface Position {
  ticker: string;
  quantity: number;
  avg_cost: number;
  current_price: number;
  market_value: number;
  unrealized_pnl: number;
  unrealized_pnl_percent: number;
  priced?: boolean;
}

export interface Portfolio {
  cash_balance: number;
  total_value: number;
  total_unrealized_pnl: number;
  positions: Position[];
}

export type TradeSide = "buy" | "sell";

export interface Trade {
  id: string;
  ticker: string;
  side: TradeSide;
  quantity: number;
  price: number;
  total: number;
  executed_at: string;
}

export interface TradeResult {
  trade: Trade;
  // Null when the backend's post-commit portfolio read failed (WR-01); refetch instead.
  portfolio: Portfolio | null;
}

export interface LastFill {
  ticker: string;
  side: TradeSide;
  seq: number;
  at: number;
  // All tickers filled by one action (a multi-trade chat reply); absent on older fills.
  tickers?: string[];
}

interface PortfolioState {
  portfolio: Portfolio | null;
  error: boolean;
  lastFill: LastFill | null;
}

export const usePortfolioStore = create<PortfolioState>(() => ({
  portfolio: null,
  error: false,
  lastFill: null,
}));

// Keep the terminal store's held set following every portfolio update so held
// tickers stay selectable/streaming even when removed from the watchlist.
usePortfolioStore.subscribe((s, prev) => {
  if (s.portfolio && s.portfolio !== prev.portfolio) {
    useTerminalStore.getState().syncHeld(s.portfolio.positions.map((p) => p.ticker));
  }
});

let inflight: Promise<void> | null = null;
// Stale-response guard: a GET that started before a newer applied result is ignored.
let requestSeq = 0;
let appliedSeq = 0;

async function fetchOnce(): Promise<void> {
  const id = ++requestSeq;
  try {
    const portfolio = await apiJson<Portfolio>("/api/portfolio");
    if (id > appliedSeq) {
      appliedSeq = id;
      usePortfolioStore.setState({ portfolio, error: false });
    }
  } catch {
    if (id > appliedSeq) usePortfolioStore.setState({ error: true });
  }
}

export function applyTradeResult(res: TradeResult): void {
  appliedSeq = ++requestSeq;
  usePortfolioStore.setState((s) => ({
    portfolio: res.portfolio ?? s.portfolio,
    error: false,
    lastFill: {
      ticker: res.trade.ticker,
      side: res.trade.side,
      seq: (s.lastFill?.seq ?? 0) + 1,
      at: Date.now(),
      tickers: [res.trade.ticker],
    },
  }));
  if (res.portfolio === null) void refreshPortfolio();
}

/**
 * Highlight a fill that was detected by a refetch rather than a trade response
 * (GR-03: the confirmation was lost to a network error or 5xx).
 */
export function noteRecoveredFill(ticker: string, side: TradeSide): void {
  usePortfolioStore.setState((s) => ({
    lastFill: { ticker, side, seq: (s.lastFill?.seq ?? 0) + 1, at: Date.now(), tickers: [ticker] },
  }));
}

/**
 * Highlight several fills at once (a chat reply with multiple ok trades).
 * Bumps seq exactly once so the P&L panel refetches history once per reply.
 */
export function noteFills(fills: { ticker: string; side: TradeSide }[]): void {
  if (fills.length === 0) return;
  const last = fills[fills.length - 1];
  const tickers = [...new Set(fills.map((f) => f.ticker))];
  usePortfolioStore.setState((s) => ({
    lastFill: {
      ticker: last.ticker,
      side: last.side,
      seq: (s.lastFill?.seq ?? 0) + 1,
      at: Date.now(),
      tickers,
    },
  }));
}

export async function submitTrade(
  ticker: string,
  side: TradeSide,
  quantity: number,
): Promise<TradeResult> {
  const res = await executeTrade({ ticker, side, quantity });
  applyTradeResult(res);
  return res;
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
  const positions = p.positions.map((x) => ({ ...x, avg_cost: 0 }));
  return p.cash_balance + valuePositions(positions, prices).positionsValue;
}

export function resetPortfolioForTests(): void {
  inflight = null;
  requestSeq = 0;
  appliedSeq = 0;
  usePortfolioStore.setState({ portfolio: null, error: false, lastFill: null });
}
