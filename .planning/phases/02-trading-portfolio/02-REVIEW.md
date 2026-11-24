---
phase: 02-trading-portfolio
reviewed: 2026-11-24T21:38:16Z
depth: standard
files_reviewed: 52
files_reviewed_list:
  - backend/app/api/portfolio.py
  - backend/app/db/repository.py
  - backend/app/main.py
  - backend/app/services/portfolio.py
  - backend/app/services/snapshots.py
  - backend/app/services/trade_errors.py
  - backend/app/services/trades.py
  - backend/app/services/watchlist.py
  - backend/tests/api/conftest.py
  - backend/tests/api/test_history.py
  - backend/tests/api/test_trade.py
  - backend/tests/api/test_watchlist_mutations.py
  - backend/tests/db/test_repository_snapshots.py
  - backend/tests/db/test_repository_trades.py
  - backend/tests/services/test_portfolio.py
  - backend/tests/services/test_snapshots.py
  - backend/tests/services/test_trades.py
  - backend/tests/services/test_watchlist_service.py
  - frontend/app/globals.css
  - frontend/app/page.tsx
  - frontend/components/Heatmap.tsx
  - frontend/components/HeatmapPanel.tsx
  - frontend/components/PanelStates.tsx
  - frontend/components/PnlChart.tsx
  - frontend/components/PnlPanel.tsx
  - frontend/components/PortfolioPanels.tsx
  - frontend/components/PositionsPanel.tsx
  - frontend/components/PositionsTable.tsx
  - frontend/components/PriceCell.tsx
  - frontend/components/TradeBar.tsx
  - frontend/lib/api.ts
  - frontend/lib/format.ts
  - frontend/lib/history.ts
  - frontend/lib/pnlData.ts
  - frontend/lib/portfolio.ts
  - frontend/lib/store.ts
  - frontend/lib/stream.ts
  - frontend/lib/treemap.ts
  - frontend/lib/valuation.ts
  - frontend/tests/Heatmap.test.tsx
  - frontend/tests/PnlPanel.test.tsx
  - frontend/tests/PortfolioPanels.test.tsx
  - frontend/tests/TradeBar.test.tsx
  - frontend/tests/flash.test.ts
  - frontend/tests/format.test.ts
  - frontend/tests/pnlData.test.ts
  - frontend/tests/portfolio.test.ts
  - frontend/tests/selection.test.ts
  - frontend/tests/store.test.ts
  - frontend/tests/stream.test.ts
  - frontend/tests/treemap.test.ts
  - frontend/tests/valuation.test.ts
findings:
  critical: 1
  warning: 7
  info: 9
  total: 17
status: issues_found
---

# Phase 2: Code Review Report

**Reviewed:** 2026-11-24T21:38:16Z
**Depth:** standard
**Files Reviewed:** 52 (the 51 listed files plus `frontend/components/PositionsTable.tsx`, which changed in the same diff range and holds the positions-table logic)
**Status:** issues_found

## Narrative Findings (AI reviewer)

## Summary

I reviewed the Phase 2 trade path (`TradeService` -> `repository.apply_trade`), valuation, the snapshot service and lifespan wiring, the watchlist lock and compensation logic (WR-05 fix), and the frontend trade bar, positions table, heatmap, P&L chart, stores and stream (WR-01, WR-02 and WR-04 fixes). Backend tests pass (286), and so do the frontend vitest tests.

What holds up: the transaction design (`BEGIN IMMEDIATE`, all reads inside the transaction, `ROLLBACK` on any exception), lock re-entrancy (the trade path calls `_record_locked`, not `record`, so it cannot deadlock), Decimal quantity parsing, full-close without leftover fractional shares, snapshot task resilience and shutdown order, strictly ascending chart times, and the stale-response guards in the portfolio and history stores.

What fails:
- **Cash rounding on small trades.** Cash is rounded to the cent but the cost basis is not, so a trade whose value is under half a cent is free. I confirmed this by running it (CR-01).
- **Errors after the trade is saved.** Neither the backend nor the frontend handles a failure that happens after the commit, so a saved trade can look like a failure and be submitted again.
- **`GET /api/portfolio` can return inconsistent data.** It reads cash and positions on two separate connections, outside the lock.
- **Buying a ticker not on the watchlist never works.** The add-ticker code for that case can never run.
- **Two smaller state bugs:** a row highlight flag that can stay on, and frame handling that lets a removed ticker's price come back.

## Critical Issues

### CR-01: Trades worth less than half a cent fill without moving any cash, so cash and cost basis disagree

**File:** `backend/app/db/repository.py:156-166` (also `:174`)
**Issue:** `total = (quantity * price).quantize(_CENT, ROUND_HALF_UP)` moves the cash, but the new average cost uses the unrounded `quantity * price`. Any trade worth less than $0.005 rounds to `total = 0.00`. A buy then adds shares at full cost basis without taking any cash (`0.00 > cash` is never true), and a sell removes shares without paying anything. I reproduced it: three buys of `0.0001 F @ $40.00` each returned `"total": 0.0`, cash stayed at `10000.0`, and the position became `quantity=0.0003, avg_cost=40.0`. The minimum quantity (0.0001) is reachable from the trade bar. It works for any ticker under $50 (Massive real data, a drifted simulated price, or a random simulator seed for an unknown ticker), and Phase 3's LLM can do it too. Even above that price, every trade's cash movement differs from its cost-basis contribution by up to half a cent, so cash plus cost basis no longer reconciles with the trade log. The dollar amount per trade is tiny. The problem is that the rule "a buy always reduces cash by quantity × price" is broken, and the trade is recorded as executed.
**Fix:** Reject trades whose rounded value is zero, and round against the user so a trade can never create money:
```python
from decimal import ROUND_DOWN, ROUND_UP

raw = quantity * price
total = raw.quantize(_CENT, ROUND_UP if side == "buy" else ROUND_DOWN)
if total <= 0:
    raise TradeError("invalid_quantity", "Trade value must be at least $0.01")
...
# Use what was actually paid for the cost basis so cash and basis reconcile:
new_avg = (held * avg + total) / new_qty
```
Add the new error case to `mapError` in `TradeBar.tsx` (it is a 400, so it lands in `_BAD_REQUEST`), and add a test with `quantity=0.0001` at a price under $50.

## Warnings

### WR-01: An error after the commit looks like a failed trade, and the UI never refetches, so a retry trades twice

**File:** `backend/app/services/trades.py:69-84`, `frontend/components/TradeBar.tsx:177-178`, `frontend/lib/portfolio.ts:119-122`
**Issue:** `apply_trade` commits first. After that, `get_portfolio` (line 78) can still raise; for example, `get_cash_balance` raises `LookupError`, or the DB is locked longer than the 5s busy timeout. That becomes a 500 even though the trade is saved. Losing the HTTP response after the commit (dropped connection, proxy timeout) has the same effect. On any 5xx or network error, `mapError` shows "Couldn't reach the server... try again" and does not refetch. The positions table, header and heatmap keep the old cash and positions, which invites a retry that executes a second real trade. `refreshPortfolio()` exists for exactly this but has no callers.
**Fix:** In the backend, treat everything after the commit as best-effort. Wrap the post-trade `get_portfolio` in try/except and fall back to returning `{"trade": trade, "portfolio": None}` rather than 500. In the frontend, refetch on any outcome that is not a clean 4xx:
```ts
} catch (err) {
  if (!(err instanceof ApiError) || err.status >= 500) void refreshPortfolio();
  fail(mapError(err, t, n));
}
```
Also handle `res.portfolio == null` in `applyTradeResult` by calling `refreshPortfolio()`.

### WR-02: `GET /api/portfolio` can return cash from before a trade and positions from after it

**File:** `backend/app/services/portfolio.py:45-48`, `backend/app/api/portfolio.py:33-35`
**Issue:** `get_portfolio` calls `get_cash_balance` and `list_positions`, and each opens its own connection with no transaction around them. The `GET` handler runs in the threadpool without the shared lock. If a trade commits between the two reads, the response pairs pre-trade cash with post-trade positions (or the reverse), and `total_value` is off by the full trade amount. Snapshots and the post-trade response are protected because they run under the lock, but `GET /api/portfolio` (initial load, retry) is not. Phase 3 will likely build the LLM portfolio context through the same function.
**Fix:** Read both values in one connection inside a read transaction:
```python
def read_portfolio_state(db_path, *, user_id=DEFAULT_USER_ID) -> tuple[float, list[PositionRow]]:
    with connect(db_path) as conn:
        conn.isolation_level = None
        conn.execute("BEGIN")          # WAL snapshot covers both SELECTs
        try:
            cash = ...; positions = ...
        finally:
            conn.execute("COMMIT")
    return cash, positions
```
Then have `get_portfolio` use it.

### WR-03: A ticker that is not on the watchlist can never be bought, and the error tells the user to wait

**File:** `backend/app/services/trades.py:66-68, 88-90`; `frontend/components/TradeBar.tsx:73-77`
**Issue:** The fill price comes only from `PriceCache`, and the cache holds prices only for tickers the source tracks (the watchlist plus held positions). For any other ticker, `get_price` returns `None` and the trade fails with `no_price` before `_sync_tracking_locked` runs. So the buy branch (`if ticker not in self._source.get_tickers(): await self._source.add_ticker(ticker)`) can never run: whenever a price exists, the ticker is already tracked. D-16 ("buying a ticker not on the watchlist is allowed if it has a price") is technically met, but the feature does not exist. The frontend message "No live price for PYPL yet. Wait for a quote or check the symbol." is wrong, because waiting never produces a quote. Phase 3's "buy PYPL" will fail the same way unless the LLM adds the ticker to the watchlist first.
**Fix:** Pick one behavior and make the code and message match it. Either (a) when the ticker is untracked, call `source.add_ticker(t)` (the simulator seeds the cache immediately; Massive needs a poll) and re-read the price before failing; or (b) remove the dead buy branch and return a distinct code such as `not_tracked` with the copy "Add PYPL to your watchlist to get a live price, then trade."

### WR-04: The position-row highlight flag stays on when another ticker fills within 1s

**File:** `frontend/components/PositionsTable.tsx:60-83`
**Issue:** The effect depends on `fillSeq`, which is `undefined` whenever `lastFill.ticker !== ticker`. Example: fill AAPL, then fill MSFT within 1s. AAPL's `fillSeq` changes from `1` to `undefined`, React runs the previous effect's cleanup (`clearTimeout(id)`), and the new effect returns early. `setHighlight(false)` never runs, so `data-highlight="true"` stays on that row until it unmounts. The WAAPI animation still ends visually, but the attribute that E2E tests are meant to assert on is wrong, and any styling tied to `highlight` would stick.
**Fix:** Do not clear the reset timer when the effect re-runs without a new fill. Keep the timer in a ref and clear it only on unmount or on a new fill:
```ts
const resetTimer = useRef<ReturnType<typeof setTimeout>>();
useEffect(() => () => clearTimeout(resetTimer.current), []);
useEffect(() => {
  if (fillSeq === undefined || fillSeq === seenSeq.current) return;
  ...
  clearTimeout(resetTimer.current);
  resetTimer.current = setTimeout(() => setHighlight(false), duration);
}, [fillSeq]);
```

### WR-05: A removed ticker's state can come back from an in-flight frame, because `applyFrame` never removes tickers missing from a frame

**File:** `frontend/lib/store.ts:133-185` (with `clearTicker` at `:95-107`, `syncHeld` at `:269-283`)
**Issue:** Each SSE frame is a full snapshot of tracked tickers (backend/CLAUDE.md), but `applyFrame` only adds or updates entries and never removes tickers that are missing from it. `clearTicker` runs when the DELETE or trade response arrives. A frame the server sent before the removal, but delivered after the response, recreates `prices[t]` and the history buffer, and no later frame clears them. If the ticker is re-added, its old price is then treated as `prev`, so the first new price flashes and the chart line jumps from the old price: the exact WR-01 symptom this phase meant to fix. The same leftover state appears when a ticker is removed by another path (another tab, or Phase 3 AI watchlist changes), since the frontend only clears on its own actions.
**Fix:** Because frames are full snapshots, prune in `applyFrame`. Drop entries from `prices`, `flash`, `dayChange`, `dayChangePct`, `histVersion` and `history` for any ticker that is in `state.prices` but missing from `frame` (skip this for an empty frame). That makes the server the single source of truth and fixes the race.

### WR-06: The startup snapshot is not awaited, so the first history request can come back empty

**File:** `backend/app/main.py:68`; `frontend/components/PnlPanel.tsx:19-26`
**Issue:** The lifespan starts `snapshot_service.run()` with `create_task` and yields right away. The first `record()` does two `to_thread` hops, so requests can be served before the startup snapshot exists. `tests/api/test_history.py:12-17` has to poll for up to 2.5s to see it, which confirms the race. A browser that loads quickly on a fresh DB gets `snapshots: []`, renders "No history yet", and does not reload history for another 30s (`REFRESH_MS`) unless a trade happens. D-14 says "recorded at startup (so a fresh account has a first point)".
**Fix:** Record the first snapshot inline before yielding, and start the loop after one interval:
```python
await snapshot_service.record()           # errors logged inside a try/except
snap_task = asyncio.create_task(snapshot_service.run(initial_delay=True), ...)
```
Here `run()` sleeps first when `initial_delay` is set. Then remove the polling loops from the history tests.

### WR-07: One unpriced holding stops every snapshot, including the post-trade one, indefinitely

**File:** `backend/app/services/snapshots.py:41-43`
**Issue:** `_record_locked` skips the snapshot if any position is unpriced. With Massive, a held ticker the API stops returning (it appears in `unpriced_tickers`, or was delisted) is never priced, so every periodic and post-trade snapshot is skipped. The chart flatlines, which is the failure D-14 warns about, and PORT-07 ("immediately after each trade") is broken without any notice beyond an INFO log every 30s. `value_portfolio` and the frontend already value unpriced positions at `avg_cost` on purpose, so the skip also disagrees with the valuation shown everywhere else.
**Fix:** Skip only while startup prices are pending. For example, skip if a position is unpriced and the source has started less than N poll intervals ago; otherwise record with the `avg_cost` fallback and log at WARNING. Or always record and store a `partial` flag. At minimum, do not skip the post-trade snapshot.

## Info

### IN-01: The API rounds `avg_cost` to 4 dp, so frontend P&L drifts from backend P&L

**File:** `backend/app/services/portfolio.py:30`, `frontend/lib/valuation.ts:47`
**Issue:** The stored average cost has 6 dp (`_AVG`), but the API returns `round(avg_cost, 4)`. The frontend computes live P&L from the rounded value while `unrealized_pnl` uses the full value. The gap is `qty × ≤0.00005`, about $50 at the 1,000,000-share cap on a penny stock. That contradicts the stated "single valuation formula".
**Fix:** Return `avg_cost` unrounded (or to 6 dp) and round only for display.

### IN-02: The DB layer imports from the services layer

**File:** `backend/app/db/repository.py:1, 12`
**Issue:** `repository` imports `TradeError` from `app.services.trade_errors`, which reverses the dependency direction. The module docstring still says "Read helpers" even though it now owns the trade write transaction.
**Fix:** Move `TradeError` into `app/errors.py` (or `app/db/errors.py`) and update the docstring.

### IN-03: `TradeService` calls a private `SnapshotService` method and values the portfolio twice

**File:** `backend/app/services/trades.py:78-83`
**Issue:** `self._snapshots._record_locked()` reaches into a private method, then runs `get_portfolio` again right after line 78 did. The snapshot value and the returned value can also differ if a price ticks between the two reads.
**Fix:** Expose `record_locked(portfolio: dict | None = None)` publicly and pass in the portfolio already computed.

### IN-04: `downsample_snapshots` can return `max_points + 1` rows

**File:** `backend/app/services/snapshots.py:66-73`
**Issue:** Up to `max_points` buckets, plus `rows[0]` re-inserted when its bucket was overwritten, gives `max_points + 1`.
**Fix:** Size the buckets for `max_points - 1` before re-inserting the first row, or document the bound.

### IN-05: The quantity sanitizer silently rewrites pasted input into a different number

**File:** `frontend/components/TradeBar.tsx:25-37`
**Issue:** Pasting `1e3` gives `13`, `-5` gives `5`, `1e-4` gives `14`, and `1.23456` is cut to `1.2345`. D-02 says inputs with more than 4 dp should be rejected, not truncated. The user can see the field, but a silent rewrite of a trade amount is risky.
**Fix:** Reject the change, or show the `invalid_quantity` error, when the raw input has characters other than digits and one dot or more than 4 decimal places, instead of stripping them.

### IN-06: Unused `scale` parameter in the treemap `worst()`

**File:** `frontend/lib/treemap.ts:16-29, 53`
**Issue:** `scale` is passed and then thrown away with `void scale`.
**Fix:** Remove the parameter.

### IN-07: The P&L time axis shows only HH:MM for history that can span several days

**File:** `frontend/components/PnlChart.tsx:25-28, 71-73`
**Issue:** The chart shows everything since the account started, but both the tick and crosshair formatters drop the date, so labels repeat across days.
**Fix:** Include the date (`MM-DD HH:MM`) when the visible range is longer than 24h, or always in the crosshair label.

### IN-08: The `ROLLBACK` in `apply_trade` can hide the original error, and a missing profile becomes a `TypeError`

**File:** `backend/app/db/repository.py:143-148, 201-203`
**Issue:** If `ROLLBACK` raises (for example, the connection broke), that exception replaces the real one. If the `users_profile` row is missing, `.fetchone()["cash_balance"]` raises `TypeError` instead of the `LookupError` that `get_cash_balance` uses.
**Fix:** Wrap the rollback in `with contextlib.suppress(sqlite3.Error)`, and check for `row is None` explicitly.

### IN-09: The watchlist remove compensation moves the ticker to the end of the list

**File:** `backend/app/services/watchlist.py:82-86`
**Issue:** On a failed `source.remove_ticker`, the row is re-inserted with a new `added_at`, so the watchlist order changes. The compensating insert can also raise and hide the original error.
**Fix:** Check `has_open_position` and do the source removal before the DELETE, or keep the original `added_at` and re-insert with it.

---

_Reviewed: 2026-11-24T21:38:16Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
