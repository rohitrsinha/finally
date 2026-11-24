import type { ReactNode } from "react";

interface PanelProps {
  title: string;
  right?: ReactNode;
  testId?: string;
  children?: ReactNode;
}

export function Panel({ title, right, testId, children }: PanelProps) {
  return (
    <section
      data-testid={testId}
      className="flex min-h-0 flex-col rounded-[4px] border border-line bg-panel"
    >
      <div className="flex h-7 shrink-0 items-center justify-between border-b border-line px-2">
        <h2 className="text-[11px] font-semibold uppercase leading-[1.2] tracking-[0.08em] text-muted">
          {title}
        </h2>
        {right ? (
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            {right}
          </div>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">{children}</div>
    </section>
  );
}
