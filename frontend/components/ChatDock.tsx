"use client";

import { useCallback, useEffect, useRef, type KeyboardEvent } from "react";
import { ChatPanel } from "@/components/ChatPanel";
import { ChatRail } from "@/components/ChatRail";
import { setDock, useChatStore } from "@/lib/chat";

const STORAGE_KEY = "finally.chat.open";
const WIDE_QUERY = "(min-width: 1280px)";

function readPref(): boolean {
  try {
    // Only "1"/"0" are honoured; anything else falls back to the default (open).
    return window.localStorage.getItem(STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

function writePref(open: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, open ? "1" : "0");
  } catch {
    // Private mode: preference just isn't persisted.
  }
}

export function ChatDock() {
  const open = useChatStore((s) => s.dockOpen);
  const wide = useChatStore((s) => s.dockWide);
  const unread = useChatStore((s) => s.unread);
  const rail = useRef<HTMLButtonElement>(null);
  const focusTarget = useRef<"input" | "rail" | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia(WIDE_QUERY);
    const apply = (isWide: boolean) => setDock({ wide: isWide, open: isWide ? readPref() : false });
    apply(mql.matches);
    const onChange = (e: MediaQueryListEvent) => apply(e.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  // Move focus after the open/collapse swap has rendered.
  useEffect(() => {
    const target = focusTarget.current;
    if (!target) return;
    focusTarget.current = null;
    if (target === "rail") rail.current?.focus();
    else document.querySelector<HTMLTextAreaElement>('[data-testid="chat-input"]')?.focus();
  }, [open]);

  const openChat = useCallback(() => {
    if (wide) writePref(true);
    focusTarget.current = "input";
    setDock({ open: true });
  }, [wide]);

  const collapse = useCallback(() => {
    if (wide) writePref(false);
    focusTarget.current = "rail";
    setDock({ open: false });
  }, [wide]);

  if (!open) return <ChatRail ref={rail} onOpen={openChat} unread={unread} />;

  if (wide) return <ChatPanel mode="docked" onCollapse={collapse} />;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") collapse();
  };
  return (
    <div className="chat-overlay" onKeyDown={onKeyDown}>
      <ChatPanel mode="overlay" onCollapse={collapse} />
    </div>
  );
}
