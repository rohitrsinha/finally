"use client";

import { memo, useEffect, useRef } from "react";
import { fmtPrice } from "@/lib/format";
import { useTerminalStore } from "@/lib/store";

const UP_TINT = "rgba(63,185,80,0.28)";
const DOWN_TINT = "rgba(248,81,73,0.28)";

function PriceCellImpl({ ticker }: { ticker: string }) {
  const price = useTerminalStore((s) => s.prices[ticker]);
  const seq = useTerminalStore((s) => s.flash[ticker]?.seq);
  const dir = useTerminalStore((s) => s.flash[ticker]?.dir);
  const stale = useTerminalStore((s) => s.stale);
  const ref = useRef<HTMLDivElement>(null);
  const anim = useRef<Animation | null>(null);
  // seq present at mount: a first render never flashes (WR-02)
  const seenSeq = useRef(seq);

  useEffect(() => {
    if (seq === undefined || !dir || seq === seenSeq.current) return;
    seenSeq.current = seq;
    const el = ref.current;
    if (!el || typeof el.animate !== "function") return;
    anim.current?.cancel();
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tint = dir === "up" ? UP_TINT : DOWN_TINT;
    anim.current = el.animate(
      [{ backgroundColor: tint }, { backgroundColor: "transparent" }],
      { duration: reduced ? 150 : 500, easing: "ease-out" },
    );
    // seq alone identifies a new flash event
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seq]);

  return (
    <div
      ref={ref}
      data-testid={`price-${ticker}`}
      data-price={price !== undefined ? String(price) : undefined}
      data-direction={dir ?? "flat"}
      className={`num px-1 text-right text-[13px] text-fg ${
        stale ? "opacity-60 transition-opacity duration-200" : "transition-opacity duration-200"
      } ${price === undefined ? "text-muted" : ""}`}
    >
      {fmtPrice(price)}
    </div>
  );
}

export const PriceCell = memo(PriceCellImpl);
