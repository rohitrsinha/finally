"use client";

import { useTerminalStore } from "@/lib/store";

const MAP = {
  live: { label: "LIVE", dot: "bg-up", text: "text-up" },
  reconnecting: { label: "RECONNECTING", dot: "bg-warn pulse-dot", text: "text-warn" },
  offline: { label: "OFFLINE", dot: "bg-down", text: "text-down" },
} as const;

export function ConnectionIndicator() {
  const status = useTerminalStore((s) => s.status);
  const key = status === "connecting" ? "reconnecting" : status;
  const m = MAP[key];
  return (
    <div
      data-testid="connection-indicator"
      data-status={key}
      role="status"
      aria-live="polite"
      className="flex items-center gap-1"
    >
      <span className={`inline-block h-2 w-2 rounded-full ${m.dot}`} />
      <span
        className={`text-[11px] font-semibold uppercase tracking-[0.08em] ${m.text}`}
      >
        {m.label}
      </span>
    </div>
  );
}
