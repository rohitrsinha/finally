import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  fetchChatHistory: vi.fn().mockResolvedValue([]),
  sendChat: vi.fn(),
}));
vi.mock("@/lib/portfolio", () => ({ noteFills: vi.fn(), refreshPortfolio: vi.fn() }));
vi.mock("@/lib/watchlist", () => ({ loadWatchlist: vi.fn() }));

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
});
