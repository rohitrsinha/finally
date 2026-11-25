import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ fetchChatHistory: vi.fn(), sendChat: vi.fn() }));
vi.mock("@/lib/portfolio", () => ({ noteFills: vi.fn(), refreshPortfolio: vi.fn() }));
vi.mock("@/lib/watchlist", () => ({ loadWatchlist: vi.fn() }));
import { fetchChatHistory } from "@/lib/api";
import { loadChatHistory, resetChatForTests, setDock, useChatStore } from "@/lib/chat";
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
