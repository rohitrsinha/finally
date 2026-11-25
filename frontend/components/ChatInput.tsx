"use client";

import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

export interface ChatInputHandle {
  focus: () => void;
}

const MAX_HEIGHT = 88;

export const ChatInput = forwardRef<
  ChatInputHandle,
  { onSend: (text: string) => void; disabled?: boolean }
>(function ChatInput({ onSend, disabled = false }, ref) {
  const [value, setValue] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);

  useImperativeHandle(ref, () => ({ focus: () => area.current?.focus() }), []);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [value]);

  const canSend = !disabled && value.trim().length > 0;

  const send = () => {
    if (!canSend) return;
    const text = value.trim();
    setValue("");
    onSend(text);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.shiftKey) return;
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    send();
  };

  return (
    <div className="flex items-end gap-2">
      <textarea
        ref={area}
        data-testid="chat-input"
        aria-label="Message FinAlly"
        placeholder="Ask FinAlly…"
        rows={1}
        maxLength={2000}
        autoComplete="off"
        spellCheck
        disabled={disabled}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={onKeyDown}
        className="min-h-7 flex-1 resize-none overflow-y-auto rounded-[4px] border border-line bg-page px-2 py-1 text-[13px] text-fg outline-none placeholder:text-muted focus:border-primary disabled:opacity-60"
      />
      <button
        type="button"
        data-testid="chat-send"
        aria-label="Send message"
        disabled={!canSend}
        onClick={send}
        className="h-7 min-w-14 rounded-[4px] bg-submit px-3 text-[11px] font-semibold uppercase text-white hover:bg-[#8a47a8] disabled:cursor-not-allowed disabled:opacity-50"
      >
        Send
      </button>
    </div>
  );
});
