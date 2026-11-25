// Pure copy logic for inline chat action rows (UI-SPEC D-09..D-16, D-21).
// Numbers come from the payload; nothing is recomputed here.
import { EM_DASH, fmtPrice, fmtQty, fmtUsd } from "@/lib/format";
import type { ChatAction, ChatActionRef } from "@/lib/chat";

export type ActionTone = "ok" | "failed" | "skipped" | "proposed";

export interface ActionSegment {
  type: "text" | "num" | "ticker";
  value: string;
}

export interface ActionDescription {
  glyph: string;
  srPrefix: string;
  tone: ActionTone;
  segments: ActionSegment[];
}

type Target = Pick<ChatActionRef, "kind" | "side" | "quantity" | "watchlist_action" | "ticker">;

const text = (value: string): ActionSegment => ({ type: "text", value });
const num = (value: string): ActionSegment => ({ type: "num", value });
const tick = (value: string): ActionSegment => ({ type: "ticker", value });

function isNum(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

/** "Buy 5 NVDA" / "Add PYPL" as segments (no glyph). */
function targetSegments(a: Target): ActionSegment[] {
  const out: ActionSegment[] = [];
  if (a.kind === "watchlist") {
    out.push(text(a.watchlist_action === "remove" ? "Remove" : "Add"));
  } else {
    out.push(text(a.side === "sell" ? "Sell" : "Buy"));
    if (isNum(a.quantity)) {
      out.push(text(" "), num(fmtQty(a.quantity)));
    }
  }
  if (a.ticker) out.push(text(" "), tick(a.ticker));
  return out;
}

export function failureReason(action: ChatAction): string {
  switch (action.code) {
    case "insufficient_cash":
      return isNum(action.need) && isNum(action.have)
        ? `insufficient cash (need ${fmtUsd(action.need)}, have ${fmtUsd(action.have)})`
        : "insufficient cash";
    case "insufficient_shares":
      return isNum(action.held) && action.held > 0 && isNum(action.quantity)
        ? `insufficient shares (hold ${fmtQty(action.held)}, need ${fmtQty(action.quantity)})`
        : "no shares held";
    case "no_price":
      return "no live price yet";
    case "invalid_ticker":
      return "invalid ticker";
    case "invalid_quantity":
      return "invalid quantity";
    case "invalid_side":
    case "invalid_order":
      return "invalid order";
    case "trade_too_small":
      return "trade value under $0.01";
    case "unknown_outcome":
      return "status unknown — check your positions";
    case "watchlist_duplicate":
      return "already on your watchlist";
    case "watchlist_not_found":
      return "not on your watchlist";
    default:
      return action.reason ? lowerFirst(action.reason) : "failed";
  }
}

export function describeAction(action: ChatAction): ActionDescription {
  switch (action.status) {
    case "ok": {
      const segments: ActionSegment[] = [];
      if (action.kind === "watchlist") {
        const removed = action.watchlist_action === "remove";
        segments.push(text(removed ? "Removed " : "Added "));
        if (action.ticker) segments.push(tick(action.ticker));
        segments.push(text(removed ? " from watchlist" : " to watchlist"));
      } else {
        segments.push(text(action.side === "sell" ? "Sold " : "Bought "));
        segments.push(num(fmtQty(action.quantity)), text(" "));
        if (action.ticker) segments.push(tick(action.ticker), text(" "));
        segments.push(
          text("@ "),
          num(isNum(action.price) ? `$${fmtPrice(action.price)}` : EM_DASH),
          text(" · "),
          num(fmtUsd(action.total)),
        );
      }
      return { glyph: "✓", srPrefix: "Succeeded: ", tone: "ok", segments };
    }
    case "failed":
      return {
        glyph: "✗",
        srPrefix: "Failed: ",
        tone: "failed",
        segments: [...targetSegments(action), text(` — ${failureReason(action)}`)],
      };
    case "skipped": {
      let segments: ActionSegment[];
      if (action.code === "skipped_cap") {
        segments = [text("skipped: too many actions in one request")];
      } else if (action.code === "skipped_timeout") {
        segments = [text("skipped: request ran out of time")];
      } else if (action.depends_on) {
        const word = action.depends_on.status === "skipped" ? "skipped" : "failed";
        segments = [text(`skipped: depends on ${word} `), ...targetSegments(action.depends_on)];
      } else {
        segments = [text(action.reason ? `skipped: ${lowerFirst(action.reason)}` : "skipped")];
      }
      return { glyph: "—", srPrefix: "Skipped: ", tone: "skipped", segments };
    }
    case "proposed": {
      const segments = targetSegments(action);
      if (isNum(action.depends_on_step)) {
        segments.push(text(` — needs step ${action.depends_on_step}`));
      }
      return {
        glyph: `${isNum(action.step) ? action.step : ""}.`,
        srPrefix: "Proposed: ",
        tone: "proposed",
        segments,
      };
    }
  }
}

export function actionText(action: ChatAction): string {
  const d = describeAction(action);
  return `${d.glyph} ${d.segments.map((s) => s.value).join("")}`;
}
