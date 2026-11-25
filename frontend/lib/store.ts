import { create } from "zustand";

export type Status = "connecting" | "live" | "reconnecting" | "offline";

export interface WirePrice {
  ticker: string;
  price: number;
  previous_price: number | null;
  timestamp: number;
  change: number | null;
  change_percent: number | null;
  direction: "up" | "down" | "flat" | null;
  reference_price: number | null;
  day_change: number | null;
  day_change_percent: number | null;
}

export interface WatchlistItem {
  ticker: string;
  price: number | null;
  previous_price: number | null;
  timestamp: number | null;
  change: number | null;
  change_percent: number | null;
  direction: "up" | "down" | "flat" | null;
  reference_price: number | null;
  day_change: number | null;
  day_change_percent: number | null;
}

export type Frame = Record<string, WirePrice>;

export interface FlashState {
  dir: "up" | "down";
  seq: number;
}

/** Which feed produces prices (backend `source` SSE event). */
export interface DataSource {
  source: string;
  simulated: boolean;
  reason: string | null;
}

export interface TerminalState {
  status: Status;
  dataSource: DataSource | null;
  baselineNext: boolean;
  stale: boolean;
  prices: Record<string, number>;
  dayChange: Record<string, number | null>;
  dayChangePct: Record<string, number | null>;
  flash: Record<string, FlashState>;
  histVersion: Record<string, number>;
  watchlist: string[] | null;
  watchlistError: boolean;
  selected: string | null;
  held: string[];
  setStatus: (status: Status) => void;
  setDataSource: (dataSource: DataSource) => void;
  markOpen: () => void;
  ingest: (frame: Frame) => void;
  setWatchlist: (items: WatchlistItem[]) => void;
  setWatchlistError: (flag: boolean) => void;
  select: (ticker: string) => void;
  addWatchlistItem: (item: WatchlistItem) => void;
  removeWatchlistTicker: (ticker: string) => void;
  syncHeld: (tickers: string[]) => void;
}

// ~2h at 500ms ticks (D-11).
export const HISTORY_CAP = 14400;

// History lives outside React state; components re-read it when histVersion bumps.
const history = new Map<string, { t: number[]; p: number[] }>();

export function getHistory(ticker: string): { t: number[]; p: number[] } {
  let h = history.get(ticker);
  if (!h) {
    h = { t: [], p: [] };
    history.set(ticker, h);
  }
  return h;
}

export function resolveSelection(
  watchlist: string[],
  selected: string | null,
  held: string[] = [],
): string | null {
  if (selected && (watchlist.includes(selected) || held.includes(selected))) {
    return selected;
  }
  return watchlist[0] ?? null;
}

function omit<T>(rec: Record<string, T>, ticker: string): Record<string, T> {
  const out = { ...rec };
  delete out[ticker];
  return out;
}

/** Drop all per-ticker frontend state (WR-01). */
function clearTicker(
  s: TerminalState,
  ticker: string,
): Partial<TerminalState> {
  history.delete(ticker);
  return {
    prices: omit(s.prices, ticker),
    flash: omit(s.flash, ticker),
    dayChange: omit(s.dayChange, ticker),
    dayChangePct: omit(s.dayChangePct, ticker),
    histVersion: omit(s.histVersion, ticker),
  };
}

/** D-16: after removing `removed`, pick the next ticker at that index, else the previous, else null. */
export function selectAfterRemove(
  list: string[],
  removed: string,
  selected: string | null,
): string | null {
  const remaining = list.filter((t) => t !== removed);
  if (remaining.length === 0) return null;
  if (selected !== removed) return selected;
  const idx = list.indexOf(removed);
  return remaining[Math.min(idx, remaining.length - 1)];
}

type DataState = Pick<
  TerminalState,
  | "baselineNext"
  | "prices"
  | "dayChange"
  | "dayChangePct"
  | "flash"
  | "histVersion"
>;

/** Pure-ish reducer (D-09). Only changed tickers get new entries. */
export function applyFrame(
  state: DataState,
  frame: Frame,
): Partial<TerminalState> {
  const prices = { ...state.prices };
  const dayChange = { ...state.dayChange };
  const dayChangePct = { ...state.dayChangePct };
  const flash = { ...state.flash };
  const histVersion = { ...state.histVersion };

  for (const ticker of Object.keys(frame)) {
    const w = frame[ticker];
    if (!w || typeof w.price !== "number" || !Number.isFinite(w.price)) continue;
    const price = w.price;
    const prev = state.prices[ticker];

    if (!state.baselineNext && prev !== undefined && price !== prev) {
      flash[ticker] = {
        dir: price > prev ? "up" : "down",
        seq: (state.flash[ticker]?.seq ?? 0) + 1,
      };
    }

    prices[ticker] = price;
    if (w.day_change !== undefined) dayChange[ticker] = w.day_change;
    if (w.day_change_percent !== undefined) {
      dayChangePct[ticker] = w.day_change_percent;
    }

    const h = getHistory(ticker);
    const lastP = h.p.length ? h.p[h.p.length - 1] : undefined;
    if (lastP === undefined || lastP !== price) {
      h.t.push(w.timestamp);
      h.p.push(price);
      if (h.p.length > HISTORY_CAP) {
        const over = h.p.length - HISTORY_CAP;
        h.t.splice(0, over);
        h.p.splice(0, over);
      }
      histVersion[ticker] = (histVersion[ticker] ?? 0) + 1;
    }
  }

  return {
    prices,
    dayChange,
    dayChangePct,
    flash,
    histVersion,
    baselineNext: false,
    stale: false,
  };
}

const initialData = () => ({
  status: "connecting" as Status,
  dataSource: null as DataSource | null,
  baselineNext: false,
  stale: true,
  prices: {} as Record<string, number>,
  dayChange: {} as Record<string, number | null>,
  dayChangePct: {} as Record<string, number | null>,
  flash: {} as Record<string, FlashState>,
  histVersion: {} as Record<string, number>,
  watchlist: null as string[] | null,
  watchlistError: false,
  selected: null as string | null,
  held: [] as string[],
});

export const useTerminalStore = create<TerminalState>((set, get) => ({
  ...initialData(),
  setStatus: (status) =>
    set(status === "live" ? { status } : { status, stale: true }),
  setDataSource: (dataSource) => set({ dataSource }),
  markOpen: () => set({ status: "live", baselineNext: true }),
  ingest: (frame) => set(applyFrame(get(), frame)),
  setWatchlist: (items) => {
    const s = get();
    const tickers = items.map((i) => i.ticker);
    const prices = { ...s.prices };
    const dayChange = { ...s.dayChange };
    const dayChangePct = { ...s.dayChangePct };
    for (const it of items) {
      if (prices[it.ticker] === undefined && typeof it.price === "number") {
        prices[it.ticker] = it.price;
      }
      if (dayChangePct[it.ticker] === undefined && it.day_change_percent !== null) {
        dayChangePct[it.ticker] = it.day_change_percent;
        dayChange[it.ticker] = it.day_change;
      }
    }
    set({
      watchlist: tickers,
      watchlistError: false,
      prices,
      dayChange,
      dayChangePct,
      selected: resolveSelection(tickers, s.selected, s.held),
    });
  },
  setWatchlistError: (flag) => set({ watchlistError: flag }),
  select: (ticker) => set({ selected: ticker }),
  addWatchlistItem: (item) => {
    const s = get();
    const list = s.watchlist ?? [];
    if (list.includes(item.ticker)) return;
    const patch: Partial<TerminalState> = {
      watchlist: [...list, item.ticker],
      selected: s.selected ?? item.ticker,
    };
    if (typeof item.price === "number" && s.prices[item.ticker] === undefined) {
      patch.prices = { ...s.prices, [item.ticker]: item.price };
      if (item.day_change_percent !== null) {
        patch.dayChangePct = { ...s.dayChangePct, [item.ticker]: item.day_change_percent };
        patch.dayChange = { ...s.dayChange, [item.ticker]: item.day_change };
      }
    }
    set(patch);
  },
  removeWatchlistTicker: (ticker) => {
    const s = get();
    const list = s.watchlist ?? [];
    const watchlist = list.filter((t) => t !== ticker);
    if (s.held.includes(ticker)) {
      set({
        watchlist,
        selected:
          s.selected === ticker ? ticker : selectAfterRemove(list, ticker, s.selected),
      });
      return;
    }
    set({
      watchlist,
      selected: selectAfterRemove(list, ticker, s.selected),
      ...clearTicker(s, ticker),
    });
  },
  syncHeld: (tickers) => {
    const s = get();
    const watch = s.watchlist ?? [];
    let patch: Partial<TerminalState> = { held: tickers };
    let cur: TerminalState = { ...s, ...patch };
    for (const t of s.held) {
      if (tickers.includes(t) || watch.includes(t)) continue;
      patch = { ...patch, ...clearTicker(cur, t) };
      cur = { ...cur, ...patch };
    }
    if (s.selected && !tickers.includes(s.selected) && !watch.includes(s.selected)) {
      patch.selected = watch[0] ?? null;
    }
    set(patch);
  },
}));

export function resetStoreForTests(): void {
  history.clear();
  useTerminalStore.setState(initialData());
}
