"use client";

import { ConnectionIndicator } from "@/components/ConnectionIndicator";

export function Header() {
  return (
    <header className="area-header flex h-12 items-center justify-between rounded-[4px] border border-line bg-panel px-4">
      <span className="text-[16px] font-semibold leading-[1.2] text-accent">
        FinAlly
      </span>
      <div className="flex items-center gap-6">
        <div data-slot="header-values" />
        <div className="h-6 w-px bg-line" aria-hidden="true" />
        <ConnectionIndicator />
      </div>
    </header>
  );
}
