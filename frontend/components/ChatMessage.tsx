"use client";

import { memo, useMemo } from "react";
import { ChatActionRow } from "@/components/ChatActionRow";
import type { ChatMessage as ChatMessageModel } from "@/lib/chat";
import { renderMarkdown } from "@/lib/markdown";

function ChatMessageImpl({ message }: { message: ChatMessageModel }) {
  const isUser = message.role === "user";
  // Messages are immutable once rendered, so parse once per id.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rendered = useMemo(() => (isUser ? null : renderMarkdown(message.content)), [message.id]);

  const bubble = isUser
    ? "rounded-[8px] rounded-br-[4px] border border-[rgba(32,157,215,0.4)] bg-panel-selected"
    : message.error
      ? "rounded-[8px] rounded-bl-[4px] border border-[rgba(248,81,73,0.5)] bg-panel-hover"
      : "rounded-[8px] rounded-bl-[4px] border border-line bg-panel-hover";

  return (
    <div
      data-testid="chat-message"
      data-role={message.role}
      data-message-id={message.id}
      data-restored={message.restored ? "true" : "false"}
      data-error={message.error ? "true" : "false"}
      className={`flex w-full flex-col ${isUser ? "items-end" : "items-start"}`}
    >
      <div className="flex max-w-[88%] flex-col gap-1">
        {!isUser && (
          <span className="text-[11px] font-semibold uppercase text-muted">FinAlly</span>
        )}
        <div
          data-testid="chat-message-text"
          className={`px-2 py-1 text-[13px] leading-normal ${bubble} ${
            isUser ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "[overflow-wrap:anywhere]"
          }`}
        >
          {message.error && <span className="sr-only">Error: </span>}
          {isUser ? message.content : rendered}
        </div>
        {!isUser && message.actions.length > 0 && (
          <div className="flex flex-col gap-1">
            {message.actions.map((a, i) => (
              <ChatActionRow key={i} action={a} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export const ChatMessage = memo(ChatMessageImpl);
