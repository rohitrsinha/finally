"use client";

import { memo } from "react";
import { describeAction, type ActionTone } from "@/lib/chatCopy";
import type { ChatAction } from "@/lib/chat";
import { useTerminalStore } from "@/lib/store";

const TONE_CLASS: Record<ActionTone, string> = {
  ok: "bg-[rgba(63,185,80,0.10)] text-fg",
  failed: "bg-[rgba(248,81,73,0.10)] text-down",
  skipped: "border border-line text-muted",
  proposed: "border border-line text-fg",
};

const GLYPH_CLASS: Record<ActionTone, string> = {
  ok: "text-up",
  failed: "text-down",
  skipped: "text-muted",
  proposed: "num text-muted",
};

function ChatActionRowImpl({ action }: { action: ChatAction }) {
  const d = describeAction(action);
  // WR-04: only tickers the chart can show (watched or held) become buttons. Invalid
  // LLM symbols, just-removed tickers and failed untracked buys render as plain text.
  const watchlist = useTerminalStore((st) => st.watchlist);
  const held = useTerminalStore((st) => st.held);
  const selectable = (t: string) => Boolean(watchlist?.includes(t)) || held.includes(t);
  const attrs: Record<string, string | number> = {
    "data-kind": action.kind,
    "data-status": action.status,
  };
  if (action.side) attrs["data-side"] = action.side;
  if (action.ticker) attrs["data-ticker"] = action.ticker;
  if (typeof action.quantity === "number") attrs["data-quantity"] = action.quantity;
  if (typeof action.price === "number") attrs["data-price"] = action.price;
  if (typeof action.total === "number") attrs["data-total"] = action.total;
  if (action.code) attrs["data-code"] = action.code;
  if (action.status === "proposed" && typeof action.step === "number") {
    attrs["data-step"] = action.step;
  }

  return (
    <div
      data-testid="chat-action"
      {...attrs}
      className={`flex min-h-6 flex-wrap items-baseline gap-x-1 rounded-[4px] px-2 py-1 text-[13px] ${TONE_CLASS[d.tone]}`}
    >
      <span className="sr-only">{d.srPrefix}</span>
      <span aria-hidden="true" className={GLYPH_CLASS[d.tone]}>
        {d.glyph}
      </span>
      <span className="min-w-0 break-words">
        {d.segments.map((s, i) => {
          if (s.type === "num") {
            return (
              <span key={i} className="num">
                {s.value}
              </span>
            );
          }
          if (s.type === "ticker" && !selectable(s.value)) {
            return (
              <span key={i} className="font-semibold">
                {s.value}
              </span>
            );
          }
          if (s.type === "ticker") {
            return (
              <button
                key={i}
                type="button"
                data-testid={`chat-action-ticker-${s.value}`}
                aria-label={`Show ${s.value} chart`}
                onClick={() => useTerminalStore.getState().select(s.value)}
                className="font-semibold hover:text-primary hover:underline focus-visible:text-primary focus-visible:underline focus-visible:outline-none"
              >
                {s.value}
              </button>
            );
          }
          return <span key={i}>{s.value}</span>;
        })}
      </span>
    </div>
  );
}

export const ChatActionRow = memo(ChatActionRowImpl);
