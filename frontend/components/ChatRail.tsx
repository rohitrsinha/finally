"use client";

import { forwardRef } from "react";

/** Collapsed chat control. Below 1024px CSS turns it into a floating tab. */
export const ChatRail = forwardRef<
  HTMLButtonElement,
  { onOpen: () => void; unread: boolean }
>(function ChatRail({ onOpen, unread }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      data-testid="chat-rail"
      aria-expanded="false"
      aria-label="Open chat"
      onClick={onOpen}
      className="chat-rail group relative flex h-full w-8 flex-col items-center gap-2 rounded-[4px] border border-line bg-panel pt-2 text-muted hover:bg-panel-hover hover:text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-primary"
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
        <path d="M8 2L4 6l4 4" />
      </svg>
      <span className="chat-rail-label text-[11px] font-semibold uppercase tracking-[0.08em]">
        Chat
      </span>
      {unread && (
        <span
          data-testid="chat-rail-unread"
          aria-hidden="true"
          className="absolute bottom-2 h-[6px] w-[6px] rounded-full bg-primary"
        />
      )}
    </button>
  );
});
