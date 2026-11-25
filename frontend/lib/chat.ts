import { create } from "zustand";
import { fetchChatHistory } from "@/lib/api";
import type { TradeSide } from "@/lib/portfolio";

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

export async function loadChatHistory(): Promise<void> {
  if (useChatStore.getState().historyStatus === "loading") return;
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
    useChatStore.setState((s) => ({
      // Messages sent while history was loading stay after the restored ones.
      messages: [...restored, ...s.messages],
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
  useChatStore.setState(initialState());
}
