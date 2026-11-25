"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChatChips } from "@/components/ChatChips";
import { ChatInput, type ChatInputHandle } from "@/components/ChatInput";
import { ChatMessage } from "@/components/ChatMessage";
import { Shimmer } from "@/components/Shimmer";
import { loadChatHistory, sendChatMessage, useChatStore } from "@/lib/chat";

const BOTTOM_SLACK = 24;

export function ChatPanel({
  mode,
  onCollapse,
}: {
  mode: "docked" | "overlay";
  onCollapse: () => void;
}) {
  // Primitive/stable selectors only: the chat tree never touches the price store.
  const messages = useChatStore((s) => s.messages);
  const historyStatus = useChatStore((s) => s.historyStatus);
  const restoredCount = useChatStore((s) => s.restoredCount);
  const sending = useChatStore((s) => s.sending);

  const log = useRef<HTMLDivElement>(null);
  const input = useRef<ChatInputHandle>(null);
  const atBottom = useRef(true);
  const prevCount = useRef(0);
  const prevSending = useRef(false);
  const [showJump, setShowJump] = useState(false);

  useEffect(() => {
    void loadChatHistory();
  }, []);

  const scrollToBottom = useCallback(() => {
    const el = log.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    atBottom.current = true;
    setShowJump(false);
  }, []);

  const onScroll = () => {
    const el = log.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_SLACK;
    atBottom.current = near;
    if (near) setShowJump(false);
  };

  useLayoutEffect(() => {
    const grew = messages.length > prevCount.current;
    prevCount.current = messages.length;
    if (!grew) return;
    const last = messages[messages.length - 1];
    if (last.restored || last.role === "user" || atBottom.current) scrollToBottom();
    else setShowJump(true);
  }, [messages, scrollToBottom]);

  // Keep the typing row in view when it appears and the user is following the log.
  useLayoutEffect(() => {
    if (sending && atBottom.current) scrollToBottom();
  }, [sending, scrollToBottom]);

  // Return focus to the textarea once a reply resolves (never on mount).
  useEffect(() => {
    if (prevSending.current && !sending) input.current?.focus();
    prevSending.current = sending;
  }, [sending]);

  const onSend = (text: string) => {
    atBottom.current = true;
    void sendChatMessage(text);
  };

  const empty = messages.length === 0 && (historyStatus === "loaded" || historyStatus === "error");

  return (
    <section
      data-testid="chat-panel"
      data-state="open"
      data-mode={mode}
      aria-busy={sending}
      className="flex h-full min-h-0 flex-col overflow-hidden rounded-[4px] border border-line bg-panel"
    >
      <div className="flex h-7 shrink-0 items-center justify-between border-b border-line px-2">
        <h2 className="text-[11px] font-semibold uppercase leading-[1.2] tracking-[0.08em] text-muted">
          CHAT
        </h2>
        <button
          type="button"
          data-testid="chat-collapse"
          aria-label="Collapse chat"
          onClick={onCollapse}
          className="flex h-6 w-6 items-center justify-center rounded-[4px] text-muted hover:bg-panel-hover hover:text-primary"
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <path d="M4 2l4 4-4 4" />
          </svg>
        </button>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={log}
          data-testid="chat-log"
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          tabIndex={0}
          onScroll={onScroll}
          className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2"
        >
          {historyStatus === "loading" && messages.length === 0 && (
            <div data-testid="chat-history-loading" className="flex flex-col gap-2">
              <div className="flex justify-end">
                <Shimmer className="h-7 w-2/3" />
              </div>
              <div className="flex justify-start">
                <Shimmer className="h-7 w-3/4" />
              </div>
              <div className="flex justify-end">
                <Shimmer className="h-7 w-1/2" />
              </div>
            </div>
          )}

          {historyStatus === "error" && (
            <div
              data-testid="chat-history-error"
              className="flex items-center gap-2 text-[13px] text-muted"
            >
              <span>Couldn&apos;t load chat history.</span>
              <button
                type="button"
                data-testid="chat-history-retry"
                onClick={() => void loadChatHistory()}
                className="text-primary hover:underline"
              >
                Retry
              </button>
            </div>
          )}

          {empty && (
            <div
              data-testid="chat-empty"
              className="flex flex-col items-center justify-center gap-3 p-4 text-center"
            >
              <div className="flex flex-col gap-1">
                <p className="text-[16px] font-semibold leading-[1.2] text-fg">Ask FinAlly</p>
                <p className="text-[13px] text-muted">
                  Analyze your portfolio, place trades, or manage your watchlist in plain language.
                </p>
                <p className="text-[13px] text-muted">
                  Trades execute immediately with simulated money.
                </p>
              </div>
              <ChatChips disabled={sending} onPick={onSend} />
            </div>
          )}

          {messages.map((m, i) => (
            <Fragment key={m.id}>
              <ChatMessage message={m} />
              {restoredCount > 0 && i === restoredCount - 1 && (
                <div
                  data-testid="chat-history-divider"
                  className="flex items-center gap-2 text-[11px] uppercase text-muted"
                >
                  <span className="h-px flex-1 bg-line" />
                  <span>Earlier conversation</span>
                  <span className="h-px flex-1 bg-line" />
                </div>
              )}
            </Fragment>
          ))}

          {sending && (
            <div
              data-testid="chat-typing"
              role="status"
              className="flex items-center gap-1 px-2 py-1"
            >
              <span className="sr-only">FinAlly is thinking</span>
              <span aria-hidden="true" className="typing-dot h-1 w-1 rounded-full bg-muted" />
              <span aria-hidden="true" className="typing-dot h-1 w-1 rounded-full bg-muted" />
              <span aria-hidden="true" className="typing-dot h-1 w-1 rounded-full bg-muted" />
            </div>
          )}
        </div>

        {showJump && (
          <button
            type="button"
            data-testid="chat-jump-latest"
            onClick={scrollToBottom}
            className="absolute bottom-2 left-1/2 flex h-6 -translate-x-1/2 items-center gap-1 rounded-full border border-primary bg-panel px-2 text-[11px] text-fg"
          >
            <svg
              width="10"
              height="10"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <path d="M2 4l4 4 4-4" />
            </svg>
            Latest
          </button>
        )}
      </div>

      <div className="shrink-0 border-t border-line p-2">
        <ChatInput ref={input} disabled={sending} onSend={onSend} />
      </div>
    </section>
  );
}
