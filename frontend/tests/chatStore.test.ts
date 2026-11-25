import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ fetchChatHistory: vi.fn(), sendChat: vi.fn() }));
vi.mock("@/lib/portfolio", () => ({ noteFills: vi.fn(), refreshPortfolio: vi.fn() }));
vi.mock("@/lib/watchlist", () => ({ loadWatchlist: vi.fn() }));
import { fetchChatHistory, sendChat } from "@/lib/api";
import {
  applyChatActions,
  loadChatHistory,
  NETWORK_ERROR_COPY,
  RESYNC_DELAYS_MS,
  resetChatForTests,
  sendChatMessage,
  setDock,
  useChatStore,
} from "@/lib/chat";
import type { ChatAction, ChatReply } from "@/lib/chat";
import { noteFills, refreshPortfolio } from "@/lib/portfolio";
import { loadWatchlist } from "@/lib/watchlist";

beforeEach(() => {
  resetChatForTests();
  vi.clearAllMocks();
});

describe("loadChatHistory", () => {
  it("restores messages without refreshing the terminal", async () => {
    vi.mocked(fetchChatHistory).mockResolvedValue([
      { id: "1", role: "user", content: "hi", created_at: "t" },
      {
        id: "2",
        role: "assistant",
        content: "yo",
        actions: [{ kind: "trade", status: "ok", ticker: "AAPL" }],
        created_at: "t",
      },
    ]);
    await loadChatHistory();
    const s = useChatStore.getState();
    expect(fetchChatHistory).toHaveBeenCalledWith(50);
    expect(s.historyStatus).toBe("loaded");
    expect(s.restoredCount).toBe(2);
    expect(s.messages.map((m) => m.restored)).toEqual([true, true]);
    expect(s.messages[0].actions).toEqual([]);
    expect(noteFills).not.toHaveBeenCalled();
    expect(refreshPortfolio).not.toHaveBeenCalled();
    expect(loadWatchlist).not.toHaveBeenCalled();
  });
  it("places restored messages before live ones", async () => {
    let resolve!: (v: never) => void;
    vi.mocked(fetchChatHistory).mockReturnValue(new Promise((r) => (resolve = r as never)));
    const p = loadChatHistory();
    useChatStore.setState({
      messages: [
        { id: "local-1", role: "user", content: "x", actions: [], created_at: "", restored: false, error: false },
      ],
    });
    resolve([{ id: "1", role: "user", content: "old", created_at: "t" }] as never);
    await p;
    expect(useChatStore.getState().messages.map((m) => m.id)).toEqual(["1", "local-1"]);
  });
  it("does not refetch once loaded", async () => {
    vi.mocked(fetchChatHistory).mockResolvedValue([
      { id: "1", role: "user", content: "hi", created_at: "t" },
    ] as never);
    await loadChatHistory();
    await loadChatHistory();
    expect(fetchChatHistory).toHaveBeenCalledTimes(1);
    expect(useChatStore.getState().messages).toHaveLength(1);
    expect(useChatStore.getState().restoredCount).toBe(1);
  });
  it("merge drops stale restored rows", async () => {
    useChatStore.setState({
      messages: [
        { id: "1", role: "user", content: "old", actions: [], created_at: "", restored: true, error: false },
      ],
    });
    vi.mocked(fetchChatHistory).mockResolvedValue([
      { id: "1", role: "user", content: "old", created_at: "t" },
    ] as never);
    await loadChatHistory();
    expect(useChatStore.getState().messages.map((m) => m.id)).toEqual(["1"]);
  });
  it("flags error and retries", async () => {
    vi.mocked(fetchChatHistory).mockRejectedValueOnce(new Error("x"));
    await loadChatHistory();
    expect(useChatStore.getState().historyStatus).toBe("error");
    vi.mocked(fetchChatHistory).mockResolvedValueOnce([]);
    await loadChatHistory();
    expect(useChatStore.getState().historyStatus).toBe("loaded");
  });
});

describe("setDock", () => {
  it("updates flags and clears unread on open", () => {
    setDock({ open: false });
    setDock({ wide: false });
    expect(useChatStore.getState()).toMatchObject({ dockOpen: false, dockWide: false });
    useChatStore.setState({ unread: true });
    setDock({ open: true });
    expect(useChatStore.getState().unread).toBe(false);
  });
});

function reply(over: Partial<ChatReply> = {}): ChatReply {
  return { id: "a1", user_message_id: "u1", message: "done", actions: [], error: null, created_at: "t", ...over };
}
const trade = (ticker: string, side: "buy" | "sell", status: ChatAction["status"] = "ok"): ChatAction => ({
  kind: "trade",
  status,
  ticker,
  side,
  quantity: 1,
});

describe("sendChatMessage", () => {
  it("ignores blank input", async () => {
    await sendChatMessage("  ");
    expect(sendChat).not.toHaveBeenCalled();
    expect(useChatStore.getState().messages).toEqual([]);
  });
  it("shows the user bubble immediately, ignores a second send, then appends reply", async () => {
    let resolve!: (r: ChatReply) => void;
    vi.mocked(sendChat).mockReturnValue(new Promise((r) => (resolve = r)));
    const p = sendChatMessage("Buy 5 NVDA");
    expect(useChatStore.getState().sending).toBe(true);
    expect(useChatStore.getState().messages[0]).toMatchObject({ id: "local-1", restored: false });
    await sendChatMessage("again");
    expect(sendChat).toHaveBeenCalledTimes(1);
    resolve(reply());
    await p;
    const s = useChatStore.getState();
    expect(s.sending).toBe(false);
    expect(s.messages.map((m) => m.id)).toEqual(["u1", "a1"]);
    expect(s.messages[1]).toMatchObject({ content: "done", error: false });
  });
  it("refreshes once for ok trades only", async () => {
    vi.mocked(sendChat).mockResolvedValue(
      reply({ actions: [trade("NVDA", "buy"), trade("AAPL", "sell"), trade("TSLA", "buy", "failed")] }),
    );
    await sendChatMessage("go");
    expect(noteFills).toHaveBeenCalledTimes(1);
    expect(noteFills).toHaveBeenCalledWith([
      { ticker: "NVDA", side: "buy" },
      { ticker: "AAPL", side: "sell" },
    ]);
    expect(refreshPortfolio).toHaveBeenCalledTimes(1);
    expect(loadWatchlist).not.toHaveBeenCalled();
  });
  it("reloads watchlist for an ok watchlist change", async () => {
    vi.mocked(sendChat).mockResolvedValue(
      reply({ actions: [{ kind: "watchlist", status: "ok", ticker: "PYPL", watchlist_action: "add" }] }),
    );
    await sendChatMessage("add");
    expect(loadWatchlist).toHaveBeenCalledTimes(1);
    expect(refreshPortfolio).not.toHaveBeenCalled();
  });
  it("refreshes nothing for proposed/failed/skipped rows", async () => {
    vi.mocked(sendChat).mockResolvedValue(
      reply({ actions: [trade("A", "buy", "proposed"), trade("B", "buy", "failed"), trade("C", "buy", "skipped")] }),
    );
    await sendChatMessage("x");
    expect(noteFills).not.toHaveBeenCalled();
    expect(refreshPortfolio).not.toHaveBeenCalled();
    expect(loadWatchlist).not.toHaveBeenCalled();
  });
  it("marks llm_error replies as error without refresh", async () => {
    vi.mocked(sendChat).mockResolvedValue(reply({ error: "llm_error", message: "Model unavailable" }));
    await sendChatMessage("x");
    const last = useChatStore.getState().messages.at(-1)!;
    expect(last).toMatchObject({ error: true, content: "Model unavailable" });
    expect(refreshPortfolio).not.toHaveBeenCalled();
  });
  it("shows network copy and silently refreshes on rejection", async () => {
    vi.mocked(sendChat).mockRejectedValue(new TypeError("fail"));
    await sendChatMessage("x");
    const s = useChatStore.getState();
    expect(s.messages.at(-1)).toMatchObject({ id: "local-err-1", content: NETWORK_ERROR_COPY, error: true });
    expect(refreshPortfolio).toHaveBeenCalledTimes(1);
    expect(loadWatchlist).toHaveBeenCalledTimes(1);
    expect(s.sending).toBe(false);
  });
  it("aborts after 45s and shows the network error", async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(sendChat).mockImplementation(
        (_m, signal) =>
          new Promise((_res, rej) => signal!.addEventListener("abort", () => rej(new DOMException("a", "AbortError")))),
      );
      const p = sendChatMessage("x");
      await vi.advanceTimersByTimeAsync(45000);
      await p;
      expect(useChatStore.getState().messages.at(-1)?.content).toBe(NETWORK_ERROR_COPY);
    } finally {
      vi.useRealTimers();
    }
  });
  it("resyncs again after a delay to catch actions the server committed late (WR-03)", async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(sendChat).mockRejectedValue(new TypeError("fail"));
      await sendChatMessage("x");
      expect(refreshPortfolio).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(RESYNC_DELAYS_MS[0]);
      expect(refreshPortfolio).toHaveBeenCalledTimes(2);
      expect(loadWatchlist).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(RESYNC_DELAYS_MS[1] - RESYNC_DELAYS_MS[0]);
      expect(refreshPortfolio).toHaveBeenCalledTimes(3);
      expect(loadWatchlist).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(60000);
      expect(refreshPortfolio).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
  it("keeps ids unique when history is re-fetched during an in-flight send (WR-07)", async () => {
    vi.mocked(fetchChatHistory).mockRejectedValueOnce(new Error("down"));
    await loadChatHistory();
    expect(useChatStore.getState().historyStatus).toBe("error");

    let resolveReply!: (r: ChatReply) => void;
    vi.mocked(sendChat).mockReturnValue(new Promise((r) => (resolveReply = r)));
    const send = sendChatMessage("buy 1 AAPL");

    // Retry while the server has already stored the user row (U) and the reply (A).
    vi.mocked(fetchChatHistory).mockResolvedValueOnce([
      { id: "U", role: "user", content: "buy 1 AAPL", created_at: "t" },
      { id: "A", role: "assistant", content: "done", created_at: "t" },
    ]);
    await loadChatHistory();
    resolveReply(reply({ id: "A", user_message_id: "U", message: "done" }));
    await send;

    const ids = useChatStore.getState().messages.map((m) => m.id);
    expect(ids).toEqual(["U", "A"]);
  });
  it("drops the local bubble when only the user row was restored (WR-07)", async () => {
    vi.mocked(fetchChatHistory).mockRejectedValueOnce(new Error("down"));
    await loadChatHistory();
    let resolveReply!: (r: ChatReply) => void;
    vi.mocked(sendChat).mockReturnValue(new Promise((r) => (resolveReply = r)));
    const send = sendChatMessage("hi");
    vi.mocked(fetchChatHistory).mockResolvedValueOnce([
      { id: "U", role: "user", content: "hi", created_at: "t" },
    ]);
    await loadChatHistory();
    resolveReply(reply({ id: "A", user_message_id: "U" }));
    await send;
    expect(useChatStore.getState().messages.map((m) => m.id)).toEqual(["U", "A"]);
  });
  it("sets unread only while the dock is closed", async () => {
    vi.mocked(sendChat).mockResolvedValue(reply());
    await sendChatMessage("x");
    expect(useChatStore.getState().unread).toBe(false);
    setDock({ open: false });
    await sendChatMessage("y");
    expect(useChatStore.getState().unread).toBe(true);
  });
  it("applyChatActions skips null tickers", () => {
    applyChatActions([{ kind: "trade", status: "ok", ticker: null, side: "buy" }]);
    expect(noteFills).not.toHaveBeenCalled();
  });
});
