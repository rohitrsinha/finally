import { create } from "zustand";
import { fetchChatHistory, sendChat } from "@/lib/api";
import { noteFills, refreshPortfolio } from "@/lib/portfolio";
import type { TradeSide } from "@/lib/portfolio";
import { loadWatchlist } from "@/lib/watchlist";

export const CHAT_TIMEOUT_MS = 45000;
export const NETWORK_ERROR_COPY = "Couldn't reach the server. Check your connection and try again.";

export type ChatActionStatus = "ok" | "failed" | "skipped" | "proposed";

export interface ChatActionRef {
  kind: "trade" | "watchlist";
  side?: TradeSide;
  quantity?: number | null;
  watchlist_action?: "add" | "remove";
  ticker: string | null;
  status?: "failed" | "skipped";
}

export interface ChatAction {
  kind: "trade" | "watchlist";
  status: ChatActionStatus;
  ticker: string | null;
  side?: TradeSide;
  quantity?: number | null;
  price?: number;
  total?: number;
  watchlist_action?: "add" | "remove";
  code?: string;
  reason?: string;
  need?: number;
  have?: number;
  held?: number;
  depends_on?: ChatActionRef;
  step?: number;
  depends_on_step?: number | null;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  actions: ChatAction[];
  created_at: string;
  restored: boolean;
  error: boolean;
}

export interface ChatMessageWire {
  id: string;
  role: "user" | "assistant";
  content: string;
  actions?: ChatAction[] | null;
  created_at: string;
}

export interface ChatReply {
  id: string;
  user_message_id: string;
  message: string;
  actions: ChatAction[];
  error: null | "not_configured" | "llm_error" | "malformed_output";
  created_at: string;
}

interface ChatState {
  messages: ChatMessage[];
  historyStatus: "idle" | "loading" | "loaded" | "error";
  restoredCount: number;
  sending: boolean;
  unread: boolean;
  dockOpen: boolean;
  dockWide: boolean;
}

const initialState = (): ChatState => ({
  messages: [],
  historyStatus: "idle",
  restoredCount: 0,
  sending: false,
  unread: false,
  dockOpen: true,
  dockWide: true,
});

export const useChatStore = create<ChatState>(initialState);

let localSeq = 0;
let errSeq = 0;

// WR-03: after an abort or network error the server may still be executing the turn's
// actions (lock or price waits), so resync again later to pick up late commits.
export const RESYNC_DELAYS_MS = [5000, 15000] as const;
let resyncTimers: ReturnType<typeof setTimeout>[] = [];

function resyncTerminal(): void {
  void refreshPortfolio();
  void loadWatchlist();
}

function scheduleResyncs(): void {
  resyncTerminal();
  for (const t of resyncTimers) clearTimeout(t);
  resyncTimers = RESYNC_DELAYS_MS.map((ms) => setTimeout(resyncTerminal, ms));
}

// Idempotent: ChatPanel remounts on every dock expand, so only "idle"/"error" fetch.
export async function loadChatHistory(): Promise<void> {
  const status = useChatStore.getState().historyStatus;
  if (status === "loading" || status === "loaded") return;
  useChatStore.setState({ historyStatus: "loading" });
  try {
    const wire = await fetchChatHistory(50);
    const restored: ChatMessage[] = wire.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      actions: m.actions ?? [],
      created_at: m.created_at,
      restored: true,
      error: false,
    }));
    const ids = new Set(restored.map((m) => m.id));
    useChatStore.setState((s) => ({
      // Messages sent while history was loading stay after the restored ones;
      // stale restored rows and id collisions are dropped.
      messages: [...restored, ...s.messages.filter((m) => !m.restored && !ids.has(m.id))],
      restoredCount: restored.length,
      historyStatus: "loaded",
    }));
  } catch {
    useChatStore.setState({ historyStatus: "error" });
  }
}

export function setDock(patch: { open?: boolean; wide?: boolean }): void {
  useChatStore.setState((s) => ({
    dockOpen: patch.open ?? s.dockOpen,
    dockWide: patch.wide ?? s.dockWide,
    unread: patch.open === true ? false : s.unread,
  }));
}

export function markChatRead(): void {
  useChatStore.setState({ unread: false });
}

export function resetChatForTests(): void {
  localSeq = 0;
  errSeq = 0;
  for (const t of resyncTimers) clearTimeout(t);
  resyncTimers = [];
  useChatStore.setState(initialState());
}

function nowIso(): string {
  return new Date().toISOString();
}

/** Refresh the terminal after a live reply. Restored history never calls this. */
export function applyChatActions(actions: ChatAction[]): void {
  const okTrades = actions.filter((a) => a.kind === "trade" && a.status === "ok" && a.ticker && a.side);
  const okWatch = actions.some((a) => a.kind === "watchlist" && a.status === "ok" && a.ticker);
  if (okTrades.length > 0) {
    noteFills(okTrades.map((a) => ({ ticker: a.ticker as string, side: a.side as TradeSide })));
    void refreshPortfolio();
  }
  if (okWatch) void loadWatchlist();
}

export async function sendChatMessage(text: string): Promise<void> {
  const content = text.trim();
  if (!content || useChatStore.getState().sending) return;
  const localId = `local-${++localSeq}`;
  useChatStore.setState((s) => ({
    sending: true,
    messages: [
      ...s.messages,
      { id: localId, role: "user", content, actions: [], created_at: nowIso(), restored: false, error: false },
    ],
  }));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHAT_TIMEOUT_MS);
  try {
    const reply = await sendChat(content, controller.signal);
    useChatStore.setState((s) => {
      // WR-07: a history (re)load during the send may already have restored this turn's
      // user and/or assistant rows; keep ids unique instead of adding them twice.
      const known = new Set(s.messages.filter((m) => m.id !== localId).map((m) => m.id));
      const messages = known.has(reply.user_message_id)
        ? s.messages.filter((m) => m.id !== localId)
        : s.messages.map((m) => (m.id === localId ? { ...m, id: reply.user_message_id } : m));
      if (!known.has(reply.id)) {
        messages.push({
          id: reply.id,
          role: "assistant",
          content: reply.message,
          actions: reply.actions ?? [],
          created_at: reply.created_at,
          restored: false,
          error: reply.error !== null,
        });
      }
      return { messages, unread: s.dockOpen ? s.unread : true };
    });
    if (reply.error === null) applyChatActions(reply.actions ?? []);
  } catch {
    // Fixed copy only: never surface status codes or server detail (T-03-26).
    useChatStore.setState((s) => ({
      messages: [
        ...s.messages,
        {
          id: `local-err-${++errSeq}`,
          role: "assistant",
          content: NETWORK_ERROR_COPY,
          actions: [],
          created_at: nowIso(),
          restored: false,
          error: true,
        },
      ],
      unread: s.dockOpen ? s.unread : true,
    }));
    // The request may have executed server-side (or still be executing); resync
    // silently now and again after RESYNC_DELAYS_MS.
    scheduleResyncs();
  } finally {
    clearTimeout(timer);
    useChatStore.setState({ sending: false });
  }
}
