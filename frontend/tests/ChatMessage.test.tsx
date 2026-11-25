import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage as Msg } from "@/lib/chat";

vi.mock("@/lib/markdown", async () => {
  const actual = await vi.importActual<typeof import("@/lib/markdown")>("@/lib/markdown");
  return { ...actual, renderMarkdown: vi.fn((t: string) => actual.renderMarkdown(t)) };
});

import { ChatMessage } from "@/components/ChatMessage";
import { renderMarkdown } from "@/lib/markdown";

const msg = (o: Partial<Msg> = {}): Msg => ({
  id: "m1", role: "assistant", content: "hello", actions: [],
  created_at: "2026-01-01T00:00:00Z", restored: false, error: false, ...o,
});

describe("ChatMessage", () => {
  beforeEach(() => {
    vi.mocked(renderMarkdown).mockClear();
  });

  it("user bubble is plain text without caption", () => {
    render(<ChatMessage message={msg({ role: "user", content: "**x**" })} />);
    const el = screen.getByTestId("chat-message");
    expect(el.dataset.role).toBe("user");
    expect(screen.getByTestId("chat-message-text").textContent).toBe("**x**");
    expect(el.querySelector("strong")).toBeNull();
    expect(screen.queryByText("FinAlly")).toBeNull();
    expect(renderMarkdown).not.toHaveBeenCalled();
  });

  it("assistant bubble has caption, markdown and ordered actions", () => {
    render(
      <ChatMessage
        message={msg({
          content: "**x**",
          restored: true,
          actions: [
            { kind: "trade", status: "ok", ticker: "NVDA", side: "buy", quantity: 5, price: 10, total: 50 },
            { kind: "watchlist", status: "ok", ticker: "PYPL", watchlist_action: "add" },
          ],
        })}
      />,
    );
    const el = screen.getByTestId("chat-message");
    expect(el.dataset.messageId).toBe("m1");
    expect(el.dataset.restored).toBe("true");
    expect(el.dataset.error).toBe("false");
    expect(screen.getByText("FinAlly")).toBeTruthy();
    expect(el.querySelector("strong")?.textContent).toBe("x");
    const rows = screen.getAllByTestId("chat-action");
    expect(rows.map((r) => r.dataset.kind)).toEqual(["trade", "watchlist"]);
  });

  it("error reply is flagged", () => {
    render(<ChatMessage message={msg({ error: true })} />);
    const el = screen.getByTestId("chat-message");
    expect(el.dataset.error).toBe("true");
    expect(screen.getByTestId("chat-message-text").className).toContain("rgba(248,81,73,0.5)");
    expect(screen.getByTestId("chat-message-text").textContent).toContain("Error: ");
  });

  it("parses markdown once per message id", () => {
    const m = msg();
    const { rerender } = render(<ChatMessage message={m} />);
    rerender(<ChatMessage message={{ ...m }} />);
    rerender(<ChatMessage message={{ ...m }} />);
    expect(renderMarkdown).toHaveBeenCalledTimes(1);
  });
});

describe("alignment (UAT-2)", () => {
  it("user row anchors to the right edge", () => {
    render(<ChatMessage message={msg({ role: "user" })} />);
    const el = screen.getByTestId("chat-message");
    expect(el.dataset.align).toBe("end");
    expect(el.className).toContain("justify-end");
    const col = el.firstElementChild as HTMLElement;
    expect(col.className).toContain("ml-auto");
    expect(col.className).toContain("items-end");
    expect(col.className).toContain("max-w-[88%]");
    expect(screen.getByTestId("chat-message-text").className).toContain("w-fit");
  });

  it("assistant row anchors to the left edge", () => {
    render(<ChatMessage message={msg()} />);
    const el = screen.getByTestId("chat-message");
    expect(el.dataset.align).toBe("start");
    expect(el.className).toContain("justify-start");
    const col = el.firstElementChild as HTMLElement;
    expect(col.className).toContain("mr-auto");
    expect(col.className).toContain("items-start");
    expect(col.className).toContain("max-w-[88%]");
    expect(screen.getByTestId("chat-message-text").className).toContain("w-fit");
  });

  it("error assistant row is left-aligned", () => {
    render(<ChatMessage message={msg({ error: true })} />);
    expect(screen.getByTestId("chat-message").dataset.align).toBe("start");
  });

  it("user and assistant rows differ", () => {
    render(
      <>
        <ChatMessage message={msg({ id: "u", role: "user" })} />
        <ChatMessage message={msg({ id: "a" })} />
      </>,
    );
    const [u, a] = screen.getAllByTestId("chat-message");
    expect(u.dataset.align).not.toBe(a.dataset.align);
    expect(u.className).not.toContain("justify-start");
    expect(a.className).not.toContain("justify-end");
  });
});
