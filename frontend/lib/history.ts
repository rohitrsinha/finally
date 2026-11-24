import { create } from "zustand";
import { apiJson } from "@/lib/api";

export interface HistoryPoint {
  time: number;
  total_value: number;
}

export interface PortfolioHistory {
  baseline: number;
  snapshots: HistoryPoint[];
}

interface HistoryState {
  history: PortfolioHistory | null;
  error: boolean;
}

export const useHistoryStore = create<HistoryState>(() => ({
  history: null,
  error: false,
}));

// Stale-response guard: a GET that started before a newer applied result is ignored.
let requestSeq = 0;
let appliedSeq = 0;

export async function loadHistory(): Promise<void> {
  const id = ++requestSeq;
  try {
    const history = await apiJson<PortfolioHistory>("/api/portfolio/history");
    if (id > appliedSeq) {
      appliedSeq = id;
      useHistoryStore.setState({ history, error: false });
    }
  } catch {
    if (id > appliedSeq) useHistoryStore.setState({ error: true });
  }
}

export function resetHistoryForTests(): void {
  requestSeq = 0;
  appliedSeq = 0;
  useHistoryStore.setState({ history: null, error: false });
}
