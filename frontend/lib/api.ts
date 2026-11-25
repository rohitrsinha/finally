import type { TradeResult, TradeSide } from "@/lib/portfolio";
import type { WatchlistItem } from "@/lib/store";
import type { ChatMessageWire, ChatReply } from "@/lib/chat";

export class ApiError extends Error {
  status: number;
  detail: unknown;
  constructor(status: number, detail: unknown) {
    super(`API error ${status}`);
    this.status = status;
    this.detail = detail;
  }
}

export async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!res.ok) {
    let detail: unknown = null;
    try {
      detail = await res.json();
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, detail);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export function fetchWatchlist(): Promise<WatchlistItem[]> {
  return apiJson<WatchlistItem[]>("/api/watchlist");
}

export function addTicker(ticker: string): Promise<WatchlistItem> {
  return apiJson<WatchlistItem>("/api/watchlist", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ticker }),
  });
}

export function executeTrade(body: {
  ticker: string;
  side: TradeSide;
  quantity: number;
}): Promise<TradeResult> {
  return apiJson<TradeResult>("/api/portfolio/trade", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function sendChat(message: string, signal?: AbortSignal): Promise<ChatReply> {
  return apiJson<ChatReply>("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message }),
    signal,
  });
}

export async function fetchChatHistory(limit = 50): Promise<ChatMessageWire[]> {
  const res = await apiJson<{ messages: ChatMessageWire[] }>(`/api/chat/history?limit=${limit}`);
  return res.messages;
}

export function removeTicker(ticker: string): Promise<void> {
  return apiJson<void>(`/api/watchlist/${encodeURIComponent(ticker)}`, {
    method: "DELETE",
  });
}
