"use client";

import { useRef, useState, type FormEvent } from "react";
import { ApiError, addTicker } from "@/lib/api";
import { useTerminalStore } from "@/lib/store";
import { normalizeTicker } from "@/lib/ticker";

const INVALID = "Invalid ticker. Use 1-10 letters or digits.";

export function AddTickerForm() {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const ticker = normalizeTicker(value);
    if (!ticker) {
      setError(INVALID);
      return;
    }
    setBusy(true);
    try {
      const item = await addTicker(ticker);
      useTerminalStore.getState().addWatchlistItem(item);
      setValue("");
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 400 || err.status === 422)) {
        setError(INVALID);
      } else if (err instanceof ApiError && err.status === 409) {
        setError(`${ticker} is already on your watchlist`);
      } else {
        setError(`Couldn't add ${ticker}. Check your connection and try again.`);
      }
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  return (
    <form onSubmit={submit} className="border-b border-line px-2 py-1" noValidate>
      <div className="flex h-7 items-center gap-2">
        <input
          ref={inputRef}
          data-testid="watchlist-add-input"
          type="text"
          value={value}
          maxLength={10}
          placeholder="Add ticker"
          autoComplete="off"
          spellCheck={false}
          aria-label="Add ticker symbol"
          onChange={(e) => {
            setValue(e.target.value.toUpperCase());
            setError(null);
          }}
          className="num h-7 min-w-0 flex-1 rounded-[4px] border border-line bg-page px-2 text-[13px] uppercase text-fg outline-none placeholder:normal-case placeholder:text-muted focus:border-primary"
        />
        <button
          type="submit"
          data-testid="watchlist-add-button"
          aria-label="Add ticker"
          disabled={value.trim() === "" || busy}
          className="flex h-7 w-7 items-center justify-center rounded-[4px] bg-submit text-white hover:bg-[#8a47a8] disabled:opacity-50"
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M6 1v10M1 6h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      {error ? (
        <p
          data-testid="watchlist-add-error"
          role="alert"
          className="pt-1 text-[13px] text-down"
        >
          {error}
        </p>
      ) : null}
    </form>
  );
}
