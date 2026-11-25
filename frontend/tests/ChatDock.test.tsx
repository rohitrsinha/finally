import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  fetchChatHistory: vi.fn().mockResolvedValue([]),
  sendChat: vi.fn(),
}));
vi.mock("@/lib/portfolio", () => ({ noteFills: vi.fn(), refreshPortfolio: vi.fn() }));
vi.mock("@/lib/watchlist", () => ({ loadWatchlist: vi.fn() }));

import { fetchChatHistory } from "@/lib/api";
import { ChatDock } from "@/components/ChatDock";
import { resetChatForTests, useChatStore } from "@/lib/chat";

type Listener = (e: { matches: boolean }) => void;
let listeners: Listener[] = [];

function mockWide(matches: boolean) {
  listeners = [];
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches,
    media: query,
    addEventListener: (_: string, l: Listener) => listeners.push(l),
    removeEventListener: (_: string, l: Listener) => {
      listeners = listeners.filter((x) => x !== l);
    },
  })) as unknown as typeof window.matchMedia;
}

async function mount() {
  await act(async () => {
    render(<ChatDock />);
  });
}

beforeEach(() => {
  window.localStorage.clear();
  resetChatForTests();
  vi.mocked(fetchChatHistory).mockReset();
  vi.mocked(fetchChatHistory).mockResolvedValue([]);
});

describe("ChatDock", () => {
  it("wide with no preference is open and docked", async () => {
    mockWide(true);
    await mount();
    expect(screen.getByTestId("chat-panel")).toHaveAttribute("data-mode", "docked");
    expect(useChatStore.getState().dockOpen).toBe(true);
    expect(useChatStore.getState().dockWide).toBe(true);
  });

  it("wide with stored 0 shows the rail", async () => {
    mockWide(true);
    window.localStorage.setItem("finally.chat.open", "0");
    await mount();
    const rail = screen.getByTestId("chat-rail");
    expect(rail).toHaveAttribute("aria-expanded", "false");
    expect(rail).toHaveAttribute("aria-label", "Open chat");
    expect(rail).toHaveTextContent("Chat");
  });

  it("garbage stored value falls back to open", async () => {
    mockWide(true);
    window.localStorage.setItem("finally.chat.open", "banana");
    await mount();
    expect(screen.getByTestId("chat-panel")).toBeInTheDocument();
  });

  it("wide: collapse and reopen persist and move focus", async () => {
    mockWide(true);
    await mount();
    await act(async () => {
      fireEvent.click(screen.getByTestId("chat-collapse"));
    });
    expect(window.localStorage.getItem("finally.chat.open")).toBe("0");
    expect(screen.getByTestId("chat-rail")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByTestId("chat-rail"));
    });
    expect(window.localStorage.getItem("finally.chat.open")).toBe("1");
    expect(screen.getByTestId("chat-panel")).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId("chat-input"));
  });

  it("narrow starts collapsed, opens as overlay, Esc collapses, no storage write", async () => {
    mockWide(false);
    window.localStorage.setItem("finally.chat.open", "1");
    await mount();
    expect(screen.getByTestId("chat-rail")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByTestId("chat-rail"));
    });
    expect(screen.getByTestId("chat-panel")).toHaveAttribute("data-mode", "overlay");
    await act(async () => {
      fireEvent.keyDown(screen.getByTestId("chat-input"), { key: "Escape" });
    });
    expect(screen.getByTestId("chat-rail")).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId("chat-rail"));
    expect(window.localStorage.getItem("finally.chat.open")).toBe("1");
  });

  it("Esc does nothing when docked", async () => {
    mockWide(true);
    await mount();
    await act(async () => {
      fireEvent.keyDown(screen.getByTestId("chat-input"), { key: "Escape" });
    });
    expect(screen.getByTestId("chat-panel")).toBeInTheDocument();
  });

  it("crossing breakpoints closes then re-applies the stored preference", async () => {
    mockWide(true);
    await mount();
    await act(async () => {
      listeners.forEach((l) => l({ matches: false }));
    });
    expect(screen.getByTestId("chat-rail")).toBeInTheDocument();
    await act(async () => {
      listeners.forEach((l) => l({ matches: true }));
    });
    expect(screen.getByTestId("chat-panel")).toHaveAttribute("data-mode", "docked");
  });

  it("shows unread dot for a reply while collapsed and clears on open", async () => {
    mockWide(true);
    window.localStorage.setItem("finally.chat.open", "0");
    await mount();
    expect(screen.queryByTestId("chat-rail-unread")).toBeNull();
    act(() => {
      useChatStore.setState({ unread: true });
    });
    expect(screen.getByTestId("chat-rail-unread")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByTestId("chat-rail"));
    });
    expect(useChatStore.getState().unread).toBe(false);
  });

  const HISTORY = [
    { id: "h1", role: "user", content: "hi", created_at: "t1" },
    { id: "h2", role: "assistant", content: "yo", created_at: "t2" },
  ] as never;

  it("collapse/expand with history does not duplicate messages", async () => {
    vi.mocked(fetchChatHistory).mockResolvedValue(HISTORY);
    mockWide(true);
    await mount();
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        fireEvent.click(screen.getByTestId("chat-collapse"));
      });
      await act(async () => {
        fireEvent.click(screen.getByTestId("chat-rail"));
      });
    }
    const rows = screen.getAllByTestId("chat-message");
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.getAttribute("data-message-id"))).toEqual(["h1", "h2"]);
    expect(fetchChatHistory).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId("chat-history-divider")).toHaveLength(1);
  });

  it("narrow first-open then collapse and reopen keeps 2 messages", async () => {
    vi.mocked(fetchChatHistory).mockResolvedValue(HISTORY);
    mockWide(false);
    await mount();
    await act(async () => {
      fireEvent.click(screen.getByTestId("chat-rail"));
    });
    await act(async () => {
      fireEvent.keyDown(screen.getByTestId("chat-input"), { key: "Escape" });
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("chat-rail"));
    });
    expect(screen.getAllByTestId("chat-message")).toHaveLength(2);
  });
});
