interface EmptyStateProps {
  heading: string;
  body: string;
  testId?: string;
}

export function EmptyState({ heading, body, testId }: EmptyStateProps) {
  return (
    <div
      data-testid={testId}
      className="flex h-full min-h-[96px] flex-col items-center justify-center gap-1 p-6 text-center"
    >
      <p className="text-[16px] font-semibold leading-[1.2] text-fg">{heading}</p>
      <p className="text-[13px] text-muted">{body}</p>
    </div>
  );
}
