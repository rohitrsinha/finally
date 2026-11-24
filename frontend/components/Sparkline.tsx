"use client";

import { memo, useMemo } from "react";
import { downsampleLast, toPolylinePoints } from "@/lib/downsample";
import { signOf } from "@/lib/format";
import { getHistory, useTerminalStore } from "@/lib/store";

const STROKE = { up: "#3fb950", down: "#f85149", flat: "#8b95a7" } as const;

function SparklineImpl({ ticker }: { ticker: string }) {
  const version = useTerminalStore((s) => s.histVersion[ticker]);
  const sign = useTerminalStore((s) => signOf(s.dayChangePct[ticker]));

  const { points, count } = useMemo(() => {
    const vals = downsampleLast(getHistory(ticker).p, 80);
    return {
      count: vals.length,
      points: vals.length >= 2 ? toPolylinePoints(vals, 80, 24) : "",
    };
    // version is the invalidation key for the external history buffer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticker, version]);

  return (
    <svg
      width={80}
      height={24}
      viewBox="0 0 80 24"
      preserveAspectRatio="none"
      data-testid={`sparkline-${ticker}`}
      data-points={count}
      aria-hidden="true"
    >
      {count >= 2 ? (
        <polyline
          points={points}
          fill="none"
          stroke={STROKE[sign]}
          strokeWidth={1.5}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
    </svg>
  );
}

export const Sparkline = memo(SparklineImpl);
