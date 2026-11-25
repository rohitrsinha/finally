"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { fmtQty, fmtUsd } from "@/lib/format";
import { refreshPortfolio, submitTrade, type TradeSide } from "@/lib/portfolio";
import { normalizeTicker } from "@/lib/ticker";

const MIN_QTY = 0.0001;
const MAX_QTY = 1_000_000;
const HOLD_MS = 3000;
const FADE_MS = 300;

interface Success {
  side: TradeSide;
  ticker: string;
  quantity: number;
  price: number;
}
interface Failure {
  code: string;
  message: string;
}

function sanitizeQty(raw: string): string {
  let out = "";
  let dot = false;
  for (const ch of raw) {
    if (ch >= "0" && ch <= "9") out += ch;
    else if (ch === "." && !dot) {
      dot = true;
      out += ch;
    }
  }
  const i = out.indexOf(".");
  return i >= 0 ? out.slice(0, i + 5) : out;
}

function validQty(n: number): boolean {
  return Number.isFinite(n) && n >= MIN_QTY && n <= MAX_QTY;
}

const COPY = {
  invalid_ticker: "Invalid ticker. Use 1-10 letters or digits.",
  invalid_side: "Choose Buy or Sell and try again.",
  invalid_quantity: "Enter a quantity of at least 0.0001, up to 4 decimal places.",
  trade_too_small: "Trade value is under $0.01. Increase the quantity.",
  network: "Couldn't reach the server. Check your connection and try again.",
};

function numField(obj: unknown, key: string): number | null {
  if (obj && typeof obj === "object") {
    const v = (obj as Record<string, unknown>)[key];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return null;
}

function mapError(err: unknown, ticker: string, qty: number): Failure {
  const network: Failure = { code: "network", message: COPY.network };
  if (!(err instanceof ApiError) || err.status >= 500 || err.status === 422) return network;
  const body = err.detail as { detail?: unknown } | null;
  const d = body && typeof body === "object" ? body.detail : null;
  if (!d || typeof d !== "object") return network;
  const code = (d as { code?: unknown }).code;
  const message = (d as { message?: unknown }).message;
  if (typeof code !== "string") return network;
  const q = fmtQty(qty);
  switch (code) {
    case "invalid_ticker":
    case "invalid_side":
    case "invalid_quantity":
    case "trade_too_small":
      return { code, message: COPY[code] };
    case "no_price":
      return {
        code,
        message: `No live price for ${ticker} yet. Try again in a few seconds, or check the symbol.`,
      };
    case "insufficient_cash": {
      const cash = numField(d, "available_cash");
      return {
        code,
        message:
          cash !== null
            ? `Not enough cash to buy ${q} ${ticker}. Available: ${fmtUsd(cash)}.`
            : `Not enough cash to buy ${q} ${ticker}. Reduce the quantity.`,
      };
    }
    case "insufficient_shares": {
      const held = numField(d, "held_quantity");
      if (held === null)
        return {
          code,
          message: `Not enough shares of ${ticker} to sell. Reduce the quantity.`,
        };
      return {
        code,
        message:
          held === 0
            ? `You don't hold any ${ticker} to sell.`
            : `You hold ${fmtQty(held)} ${ticker}; can't sell ${q}.`,
      };
    }
    default:
      return { code, message: typeof message === "string" ? message : COPY.network };
  }
}

const TICKER_FIELD_CODES = new Set(["invalid_ticker", "no_price", "invalid_side"]);

function reducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

const INPUT =
  "num h-7 rounded-[4px] border bg-page px-2 text-[13px] text-fg outline-none placeholder:text-muted hover:bg-[#23233d] focus:border-primary";

export function TradeBar() {
  const [ticker, setTicker] = useState("");
  const [qty, setQty] = useState("");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<Success | null>(null);
  const [fading, setFading] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const tickerRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const clearTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  useEffect(() => clearTimers, []);

  const showSuccess = (s: Success) => {
    clearTimers();
    setFading(false);
    setSuccess(s);
    const reduced = reducedMotion();
    timers.current.push(
      setTimeout(() => {
        if (reduced) setSuccess(null);
        else setFading(true);
      }, HOLD_MS),
    );
    if (!reduced) timers.current.push(setTimeout(() => setSuccess(null), HOLD_MS + FADE_MS));
  };

  const fail = (f: Failure) => {
    setFailure(f);
    (TICKER_FIELD_CODES.has(f.code) ? tickerRef : qtyRef).current?.focus();
  };

  const submit = async (side: TradeSide) => {
    if (busy) return;
    clearTimers();
    setSuccess(null);
    setFailure(null);
    const t = normalizeTicker(ticker);
    if (!t) return fail({ code: "invalid_ticker", message: COPY.invalid_ticker });
    const n = Number(qty);
    if (!validQty(n)) return fail({ code: "invalid_quantity", message: COPY.invalid_quantity });
    setBusy(true);
    try {
      const res = await submitTrade(t, side, n);
      setQty("");
      showSuccess({
        side: res.trade.side,
        ticker: res.trade.ticker,
        quantity: res.trade.quantity,
        price: res.trade.price,
      });
      qtyRef.current?.focus();
    } catch (err) {
      // A network error or 5xx may hide a trade that committed (WR-01); 4xx changed nothing.
      if (!(err instanceof ApiError) || err.status >= 500) void refreshPortfolio();
      fail(mapError(err, t, n));
    } finally {
      setBusy(false);
    }
  };

  const disabled = busy || ticker.trim() === "" || qty === "";
  const tickerInvalid = failure !== null && TICKER_FIELD_CODES.has(failure.code);
  const qtyInvalid = failure !== null && !tickerInvalid;
  const btn =
    "h-7 min-w-16 rounded-[4px] border bg-submit px-3 text-[11px] font-semibold uppercase text-white hover:bg-[#8a47a8] disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div
      data-testid="trade-bar"
      aria-busy={busy}
      className="flex flex-col rounded-[4px] border border-line bg-panel px-2 py-1"
    >
      <div className="flex h-10 items-center gap-2">
        <input
          ref={tickerRef}
          data-testid="trade-ticker-input"
          type="text"
          value={ticker}
          maxLength={10}
          placeholder="Ticker"
          autoComplete="off"
          spellCheck={false}
          aria-label="Ticker"
          aria-invalid={tickerInvalid}
          onChange={(e) => {
            setTicker(e.target.value.toUpperCase());
            setFailure(null);
          }}
          className={`${INPUT} w-24 uppercase ${tickerInvalid ? "border-down" : "border-line"}`}
        />
        <input
          ref={qtyRef}
          data-testid="trade-quantity-input"
          type="text"
          inputMode="decimal"
          value={qty}
          placeholder="Quantity"
          autoComplete="off"
          spellCheck={false}
          aria-label="Quantity"
          aria-invalid={qtyInvalid}
          onChange={(e) => {
            setQty(sanitizeQty(e.target.value));
            setFailure(null);
          }}
          className={`${INPUT} w-28 text-right ${qtyInvalid ? "border-down" : "border-line"}`}
        />
        <button
          type="button"
          data-testid="trade-buy-button"
          aria-label="Buy shares"
          disabled={disabled}
          onClick={() => void submit("buy")}
          className={`${btn} border-[#3fb950]/60 hover:border-[#3fb950]`}
        >
          Buy
        </button>
        <button
          type="button"
          data-testid="trade-sell-button"
          aria-label="Sell shares"
          disabled={disabled}
          onClick={() => void submit("sell")}
          className={`${btn} border-[#f85149]/60 hover:border-[#f85149]`}
        >
          Sell
        </button>
      </div>
      <div role="status" aria-live="polite" className="h-4 pl-0 text-[13px] leading-4">
        {success ? (
          <p
            data-testid="trade-success"
            data-side={success.side}
            data-ticker={success.ticker}
            data-quantity={success.quantity}
            data-price={success.price}
            className="text-up transition-opacity duration-300"
            style={{ opacity: fading ? 0 : 1 }}
          >
            {success.side === "buy" ? "Bought" : "Sold"} {fmtQty(success.quantity)}{" "}
            {success.ticker} @ {fmtUsd(success.price)}
          </p>
        ) : null}
        {failure ? (
          <p data-testid="trade-error" data-code={failure.code} role="alert" className="text-down">
            {failure.message}
          </p>
        ) : null}
      </div>
    </div>
  );
}
