// Mirrors backend/app/market/interface.py normalize_ticker:
//   strip().upper(); length <= 10; ^[A-Z][A-Z0-9]*(?:[.\-][A-Z0-9]+)?$
// Advisory only: the server remains the source of truth (D-17).

export const TICKER_RE = /^[A-Z][A-Z0-9]*(?:[.-][A-Z0-9]+)?$/;
export const MAX_TICKER_LEN = 10;

export function normalizeTicker(raw: string): string | null {
  const t = raw.trim().toUpperCase();
  return t.length <= MAX_TICKER_LEN && TICKER_RE.test(t) ? t : null;
}
