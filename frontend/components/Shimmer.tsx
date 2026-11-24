interface ShimmerProps {
  className?: string;
  testId?: string;
}

export function Shimmer({ className = "h-4 w-20", testId }: ShimmerProps) {
  return (
    <span
      data-testid={testId}
      aria-hidden="true"
      className={`shimmer inline-block rounded-[2px] ${className}`}
    />
  );
}
