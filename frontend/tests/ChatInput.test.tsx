import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ChatInput, type ChatInputHandle } from "@/components/ChatInput";
import { CHAT_CHIPS, ChatChips } from "@/components/ChatChips";

function setup(disabled = false) {
  const onSend = vi.fn();
  render(<ChatInput onSend={onSend} disabled={disabled} />);
  const input = screen.getByTestId("chat-input") as HTMLTextAreaElement;
  return { onSend, input };
}

describe("ChatInput", () => {
  it("Enter sends and clears", () => {
    const { onSend, input } = setup();
    fireEvent.change(input, { target: { value: "hi there" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSend).toHaveBeenCalledWith("hi there");
    expect(input.value).toBe("");
  });

  it("Shift+Enter does not send", () => {
    const { onSend, input } = setup();
    fireEvent.change(input, { target: { value: "a" } });
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();
    expect(input.value).toBe("a");
  });

  it("IME composition does not send", () => {
    const { onSend, input } = setup();
    fireEvent.change(input, { target: { value: "あ" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(onSend).not.toHaveBeenCalled();
  });

  it("whitespace-only is not sendable", () => {
    const { onSend, input } = setup();
    fireEvent.change(input, { target: { value: "   " } });
    expect((screen.getByTestId("chat-send") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();
    expect(input.value).toBe("   ");
  });

  it("Send button sends", () => {
    const { onSend, input } = setup();
    fireEvent.change(input, { target: { value: "go" } });
    fireEvent.click(screen.getByTestId("chat-send"));
    expect(onSend).toHaveBeenCalledWith("go");
  });

  it("disabled disables both and carries attributes", () => {
    const { input } = setup(true);
    expect(input.disabled).toBe(true);
    expect((screen.getByTestId("chat-send") as HTMLButtonElement).disabled).toBe(true);
    expect(input.maxLength).toBe(2000);
    expect(input.placeholder).toBe("Ask FinAlly…");
    expect(input.getAttribute("aria-label")).toBe("Message FinAlly");
    expect(screen.getByTestId("chat-send").getAttribute("aria-label")).toBe("Send message");
    expect(screen.getByTestId("chat-send").textContent).toBe("Send");
  });

  it("exposes focus handle", () => {
    const ref = createRef<ChatInputHandle>();
    render(<ChatInput ref={ref} onSend={() => {}} />);
    ref.current?.focus();
    expect(document.activeElement).toBe(screen.getByTestId("chat-input"));
  });
});

describe("ChatChips", () => {
  it("renders four chips in order and picks", () => {
    const onPick = vi.fn();
    render(<ChatChips onPick={onPick} />);
    const chips = screen.getAllByTestId("chat-chip");
    expect(chips.map((c) => c.dataset.chip)).toEqual([...CHAT_CHIPS]);
    expect(chips.map((c) => c.textContent)).toEqual([
      "Analyze my portfolio",
      "What's my biggest risk?",
      "Buy 5 NVDA",
      "Add PYPL to my watchlist",
    ]);
    fireEvent.click(chips[2]);
    expect(onPick).toHaveBeenCalledWith("Buy 5 NVDA");
  });

  it("disabled disables all", () => {
    render(<ChatChips onPick={() => {}} disabled />);
    for (const c of screen.getAllByTestId("chat-chip")) {
      expect((c as HTMLButtonElement).disabled).toBe(true);
    }
  });
});
