import { Profiler } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  fetchChatHistory: vi.fn(),
  sendChat: vi.fn(),
}));
vi.mock("@/lib/portfolio", () => ({ noteFills: vi.fn(), refreshPortfolio: vi.fn() }));
vi.mock("@/lib/watchlist", () => ({ loadWatchlist: vi.fn() }));

import { fetchChatHistory, sendChat } from "@/lib/api";
import { ChatPanel } from "@/components/ChatPanel";
import { resetChatForTests, useChatStore, type ChatMessage as Msg } from "@/lib/chat";
import { resetStoreForTests, useTerminalStore } from "@/lib/store";

const wire = (id: string, role: "user" | "assistant", content: string) => ({
  id,
  role,
  content,
  actions: null,
  created_at: "2026-01-01T00:00:00Z",
});

function msg(id: string, role: "user" | "assistant", restored = false): Msg {
  return { id, role, content: `c-${id}`, actions: [], created_at: "x", restored, error: false };
}

async function renderPanel() {
  await act(async () => {
    render(<ChatPanel mode="docked" onCollapse={() => {}} />);
  });
}

function mockScroll(el: HTMLElement, scrollHeight: number, clientHeight: number, scrollTop: number) {
  Object.defineProperty(el, "scrollHeight", { configurable: true, value: scrollHeight });
  Object.defineProperty(el, "clientHeight", { configurable: true, value: clientHeight });
  el.scrollTop = scrollTop;
}

beforeEach(() => {
  resetChatForTests();
  resetStoreForTests();
  vi.mocked(fetchChatHistory).mockReset().mockResolvedValue([]);
  vi.mocked(sendChat).mockReset();
});

describe("ChatPanel", () => {
  it("loads history once on mount and shows shimmer while loading", () => {
    vi.mocked(fetchChatHistory).mockReturnValue(new Promise(() => {}));
    render(<ChatPanel mode="docked" onCollapse={() => {}} />);
    expect(fetchChatHistory).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("chat-history-loading")).toBeInTheDocument();
    expect(screen.getByTestId("chat-input")).not.toBeDisabled();
  });

  it("shows the empty state with chips; chip click sends", async () => {
    vi.mocked(sendChat).mockReturnValue(new Promise(() => {}));
    await renderPanel();
    expect(screen.getByTestId("chat-empty")).toHaveTextContent("Ask FinAlly");
    expect(
      screen.getByText("Trades execute immediately with simulated money."),
    ).toBeInTheDocument();
    const chips = screen.getAllByTestId("chat-chip");
    expect(chips).toHaveLength(4);
    await act(async () => {
      fireEvent.click(chips[0]);
    });
    expect(sendChat).toHaveBeenCalledWith("Analyze my portfolio", expect.anything());
    expect(screen.queryByTestId("chat-empty")).toBeNull();
  });

  it("history error shows retry and chips", async () => {
    vi.mocked(fetchChatHistory).mockRejectedValueOnce(new Error("x"));
    await renderPanel();
    expect(screen.getByTestId("chat-history-error")).toHaveTextContent(
      "Couldn't load chat history.",
    );
    expect(screen.getAllByTestId("chat-chip")).toHaveLength(4);
    await act(async () => {
      fireEvent.click(screen.getByTestId("chat-history-retry"));
    });
    expect(fetchChatHistory).toHaveBeenCalledTimes(2);
  });

  it("restores history with divider and no chips", async () => {
    vi.mocked(fetchChatHistory).mockResolvedValue([
      wire("a", "user", "hi"),
      wire("b", "assistant", "yo"),
    ]);
    await renderPanel();
    const restored = screen.getAllByTestId("chat-message");
    expect(restored).toHaveLength(2);
    expect(restored[0]).toHaveAttribute("data-restored", "true");
    expect(screen.getByTestId("chat-history-divider")).toHaveTextContent("Earlier conversation");
    expect(screen.queryByTestId("chat-chip")).toBeNull();
  });

  it("shows typing row, busy state, disables input, refocuses after reply", async () => {
    let resolve!: (v: unknown) => void;
    vi.mocked(sendChat).mockReturnValue(new Promise((r) => (resolve = r)) as never);
    await renderPanel();
    const input = screen.getByTestId("chat-input") as HTMLTextAreaElement;
    expect(document.activeElement).not.toBe(input);
    await act(async () => {
      fireEvent.change(input, { target: { value: "hello" } });
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(screen.getByTestId("chat-typing")).toHaveAttribute("role", "status");
    expect(screen.getByText("FinAlly is thinking")).toBeInTheDocument();
    expect(screen.getByTestId("chat-panel")).toHaveAttribute("aria-busy", "true");
    expect(input).toBeDisabled();
    expect(screen.getByTestId("chat-send")).toBeDisabled();
    await act(async () => {
      resolve({
        id: "r1",
        user_message_id: "u1",
        message: "ok",
        actions: [],
        error: null,
        created_at: "x",
      });
    });
    expect(screen.queryByTestId("chat-typing")).toBeNull();
    expect(document.activeElement).toBe(input);
  });

  it("log has accessibility attributes", async () => {
    await renderPanel();
    const log = screen.getByTestId("chat-log");
    expect(log).toHaveAttribute("role", "log");
    expect(log).toHaveAttribute("aria-live", "polite");
    expect(log).toHaveAttribute("aria-relevant", "additions");
    expect(log).toHaveAttribute("tabindex", "0");
  });

  it("autoscrolls at bottom; shows jump pill when scrolled up", async () => {
    await renderPanel();
    const log = screen.getByTestId("chat-log");
    mockScroll(log, 1000, 300, 700);
    act(() => {
      useChatStore.setState((s) => ({ messages: [...s.messages, msg("m1", "assistant")] }));
    });
    expect(screen.queryByTestId("chat-jump-latest")).toBeNull();
    expect(log.scrollTop).toBe(1000);

    mockScroll(log, 1000, 300, 100);
    fireEvent.scroll(log);
    act(() => {
      useChatStore.setState((s) => ({ messages: [...s.messages, msg("m2", "assistant")] }));
    });
    expect(screen.getByTestId("chat-jump-latest")).toBeInTheDocument();
    expect(log.scrollTop).toBe(100);

    fireEvent.click(screen.getByTestId("chat-jump-latest"));
    expect(screen.queryByTestId("chat-jump-latest")).toBeNull();
    expect(log.scrollTop).toBe(1000);

    mockScroll(log, 1200, 300, 100);
    fireEvent.scroll(log);
    act(() => {
      useChatStore.setState((s) => ({ messages: [...s.messages, msg("m3", "user")] }));
    });
    expect(log.scrollTop).toBe(1200);
  });

  it("does not re-render on price ticks", async () => {
    const onRender = vi.fn();
    await act(async () => {
      render(
        <Profiler id="chat" onRender={onRender}>
          <ChatPanel mode="docked" onCollapse={() => {}} />
        </Profiler>,
      );
    });
    const before = onRender.mock.calls.length;
    act(() => {
      useTerminalStore.setState((s) => ({ prices: { ...s.prices, AAPL: 191.25 } }));
    });
    act(() => {
      useTerminalStore.setState((s) => ({ prices: { ...s.prices, AAPL: 191.5 } }));
    });
    expect(onRender.mock.calls.length).toBe(before);
  });
});
