---
phase: 02-trading-portfolio
reviewed: 2026-11-25T00:31:59Z
depth: standard
review_type: re-review (gap closure 02-07..02-10)
diff_base: 6cb6b023a6147dc49bb6124fc06cf57624e4cd1c
files_reviewed: 13
files_reviewed_list:
  - backend/app/api/portfolio.py
  - backend/app/db/repository.py
  - backend/app/services/snapshots.py
  - backend/app/services/trades.py
  - backend/tests/api/test_trade.py
  - backend/tests/api/test_trade_min_value.py
  - backend/tests/db/test_repository_trades.py
  - backend/tests/services/test_snapshots.py
  - backend/tests/services/test_trades.py
  - frontend/components/TradeBar.tsx
  - frontend/lib/portfolio.ts
  - frontend/tests/TradeBar.test.tsx
  - frontend/tests/portfolio.test.ts
findings:
  critical: 0
  warning: 3
  info: 3
  total: 6
status: issues_found
---

# Phase 2: Code Review Report (re-review after gap closure)

**Reviewed:** 2026-11-25T00:31:59Z
**Depth:** standard
**Files Reviewed:** 13
**Status:** issues_found

This review covers the changes since `6cb6b02`. Gap-closure plans 02-07 to 02-10 targeted CR-01, WR-01, WR-03 and WR-07. I read every file in full and checked the context they depend on (`main.py` lifespan, `MassiveDataSource.add_ticker`/`start`, `SimulatorDataSource.add_ticker`, `lib/api.ts`, `lib/store.ts`). Backend tests pass (305). The frontend `TradeBar` and `portfolio` vitest suites pass (23).

Finding counts in the frontmatter cover new findings only.

## Prior findings status

| ID | Status | Evidence |
|----|--------|----------|
| CR-01 | **RESOLVED** | `backend/app/db/repository.py:159-167`: trades worth less than `MIN_TRADE_VALUE` raise `trade_too_small`. The only exception is a full close of a dust position, which cannot create money. Buys round up and sells round down (`:167`). Cost basis now uses the cash actually paid, `new_avg = (held * avg + total) / new_qty` (`:176`). `api/portfolio.py:18` maps the code to 400, and `TradeBar.tsx:47,73` has copy for it. Regression tests are in `tests/db/test_repository_trades.py` (sub-cent, exact cent, rounding, dust close, reconcile) and `tests/api/test_trade_min_value.py`. |
| WR-01 | **RESOLVED** (residual UX gap, see GR-03) | Backend: the post-commit `get_portfolio` is best-effort and returns `portfolio: None` (`backend/app/services/trades.py:124-130`). Tracking sync and the snapshot were already guarded (`:131-135`, `:138-146`). Frontend: `applyTradeResult` keeps the old portfolio and refetches when it is null (`frontend/lib/portfolio.ts:90,99`), and `TradeBar` refetches on 5xx or network errors (`frontend/components/TradeBar.tsx:181`). |
| WR-03 | **RESOLVED for the simulator; partially open for Massive** (see GR-01, GR-02) | `trades.py:92-109` now calls `source.add_ticker` for an untracked buy and waits for a price. The simulator seeds the cache synchronously (`simulator.py:274-279`), so the buy fills (`test_untracked_buy_via_simulator`). With Massive, `add_ticker` only sets a wake-up that is still subject to the 12s minimum gap. The 2s wait usually expires first, so the first buy of a new ticker returns `no_price`. The new copy ("Try again in a few seconds") is accurate for Massive. |
| WR-07 | **RESOLVED** | `backend/app/services/snapshots.py:44-54`: an unpriced holding no longer blocks the snapshot. It is valued at avg cost (the same rule as `value_portfolio`) and logged at WARNING. Post-trade snapshots are covered by `test_post_trade_snapshot_with_unpriced_holding`. |
| WR-02 | Deferred (out of gap-closure scope) | `GET /api/portfolio` still reads cash and positions on separate connections, outside the lock (`api/portfolio.py:33-35`). |
| WR-04 | Deferred (out of gap-closure scope) | `PositionsTable.tsx` not changed. |
| WR-05 | Deferred (out of gap-closure scope) | `store.ts` `applyFrame` not changed. |
| WR-06 | Deferred (out of gap-closure scope) | `main.py:68` still starts the snapshot loop without awaiting the first record. |

Info items from the prior review that are still present in changed code: IN-02 (`repository.py` still imports `TradeError` from the services layer), IN-03 (`trades.py:133` still calls `SnapshotService._record_locked` and values the portfolio a second time), IN-08 (`repository.py:212-214` bare `ROLLBACK` can mask the original error). IN-02 is now partly addressed because the module docstring was updated. The other two are unchanged.

## Narrative Findings (AI reviewer)

## Summary

The gap closure is mostly correct. The CR-01 rounding fix is sound: no path through `apply_trade` can now add shares without cash moving, and cash plus cost basis reconciles. The post-commit path in `TradeService.execute` cannot turn a committed trade into a 500 for any `Exception`.

The new problems come from the new "untracked buy" path in `TradeService.execute`:
- It blocks on a price wait while holding the app-wide lock, and with Massive that wait almost never succeeds.
- On timeout it deliberately leaves an orphan ticker tracked, and nothing removes it until restart.

The frontend WR-01 fix refreshes the data but still tells the user to "try again", which is the double-trade prompt WR-01 was about.

## Warnings

### GR-01: The untracked-buy price wait holds the shared lock for up to 2s and almost never succeeds with Massive

**File:** `backend/app/services/trades.py:75, 92-109, 148-156`
**Issue:** `_await_price_locked` polls the cache for up to `price_wait` (2.0s) inside `async with self._lock`. That lock is shared with `WatchlistService` and `SnapshotService` (`main.py:58-61`). While it is held:
- every other trade waits,
- every watchlist POST/DELETE waits,
- the periodic and post-trade snapshots wait.

With `MassiveDataSource`, `add_ticker` only sets `_wake`. The early poll still waits for `_last_poll + min_gap` (12s), then an HTTP round trip. With the default 15s interval, a 2s wait succeeds only when the last poll was more than about 10s ago. Most of the time the user pays a 2s global stall and still gets `no_price`.

Phase 3 makes this worse. An LLM response with several trades for new tickers runs them one after another, so it stalls N × 2s and fails every one. The test fixtures set `price_wait=0.05` (`test_trade.py:36`, `test_trades.py:23`), so nothing exercises the real timing.
**Fix:** Do the wait outside the lock, then take the lock again and re-read the price before applying the trade:
```python
async with self._lock:
    price = self._cache.get_price(t)
    if price is None and s == "buy" and t not in self._source.get_tickers():
        await self._source.add_ticker(t)
        started_tracking = True
if price is None and s == "buy":
    price = await self._await_price(t)          # no lock held
async with self._lock:
    price = self._cache.get_price(t) or price    # re-read under lock
    ...apply_trade...
```
Alternatively, skip the wait (or make it 0) when the source cannot price immediately. For example, add a `source.prices_on_add` capability flag and return `no_price` straight away for Massive.

### GR-02: A `no_price` timeout leaves an orphan ticker tracked until restart, with no cleanup

**File:** `backend/app/services/trades.py:100-109, 119-122`
**Issue:** After `add_ticker` succeeds, a `no_price` timeout keeps the ticker tracked on purpose (comment at `:103-106`). Nothing removes it later: no watchlist row, no position, no expiry. With Massive, every mistyped or invalid symbol entered in the trade bar (for example `ZZZZ`, which passes `normalize_ticker`) becomes a permanent part of every batched poll. Once priced, it also appears in every SSE frame, and the frontend `prices`/history store keeps its entry (prior WR-05: no pruning).

Phase 3 lets the LLM generate symbols, which makes this easy to trigger. Separately, the untrack-on-failure in `:119-122` only catches `TradeError`. A `sqlite3.OperationalError` (busy timeout) or a cancellation after `started_tracking = True` also leaves an orphan.
**Fix:** Track "trade-initiated" tickers with a timestamp, and have the snapshot loop (it already holds the lock every 30s) call `_untrack_if_orphan_locked` on any that are older than a few poll intervals and still neither held nor watched. Change the failure handler to cover every exception:
```python
except BaseException:
    if started_tracking:
        await self._untrack_if_orphan_locked(t)
    raise
```
For a `no_price` timeout, either drop the ticker immediately when `source.unpriced_tickers` already lists it (a known-invalid symbol), or rely on the expiry above.

### GR-03: After a 5xx or network error the trade bar still says "try again", although the trade may have committed

**File:** `frontend/components/TradeBar.tsx:48, 61, 179-182`
**Issue:** The comment at `:180` says that "a network error or 5xx may hide a trade that committed". The code refetches the portfolio, but `mapError` still returns `COPY.network`: "Couldn't reach the server. Check your connection and try again." That is the retry prompt WR-01 identified as the double-trade risk. The refetched positions are updated silently, with no `lastFill` highlight and no message, so the user cannot tell that the first attempt went through.

The refetch is also fired immediately. `fetch` has no timeout (`lib/api.ts:14-22`) and `GET /api/portfolio` does not take the trade lock. If the error came from a dropped connection while the server was still waiting on the lock or the price, the GET can read pre-commit state and show "nothing happened". The trade then commits a moment later and nothing refreshes again.
**Fix:** Give the uncertain outcome its own code and copy, and refetch once more after the server-side work must have finished:
```ts
const uncertain = !(err instanceof ApiError) || err.status >= 500;
if (uncertain) {
  void refreshPortfolio();
  setTimeout(() => void refreshPortfolio(), 2500); // > price_wait
  return fail({ code: "unknown_outcome",
    message: "Trade status unknown. Check your positions before retrying." });
}
fail(mapError(err, t, n));
```

## Info

### GR-04: `trade_too_small` takes priority over `insufficient_shares`, which gives misleading copy

**File:** `backend/app/db/repository.py:162-165` (vs. `:180-185`)
**Issue:** The minimum-value check runs before the sell-side `quantity > held` check. Example: the user holds none of a priced ticker (watched, not held) or holds less than they try to sell, and sells `0.0001 F @ $40`. The response is `trade_too_small`, and the UI says "Increase the quantity" (`TradeBar.tsx:47`). Following that advice then fails with `insufficient_shares`. Separately, `min_value=0.01` is hardcoded instead of using `float(MIN_TRADE_VALUE)`.
**Fix:** For sells, check `quantity > held` before the minimum-value check, and pass `min_value=float(MIN_TRADE_VALUE)`.

### GR-05: Recording snapshots at avg cost adds a cost-basis point at startup when the first Massive poll fails, and logs a WARNING every 30s for a permanently unpriced holding

**File:** `backend/app/services/snapshots.py:45-50`
**Issue:** `MassiveDataSource.start()` swallows a failed first poll, so the cache can be empty when `snapshot_service.run()` records its startup point. Every holding is then valued at cost, and that point sits off the real market value, so the P&L chart shows a step. The prior WR-07 fix suggested limiting the skip to "startup prices pending", and that distinction was dropped. Also, a delisted or invalid held ticker now logs a WARNING every 30 seconds (about 2,880 lines a day) for as long as it is held.
**Fix:** Skip only the startup snapshot when every position is unpriced and the source has not yet completed a successful poll. Log the WARNING once per newly unpriced ticker set (remember the last set and log only when it changes), and drop to DEBUG after that.

### GR-06: The "does not refetch on 4xx" test's second click does nothing

**File:** `frontend/tests/TradeBar.test.tsx` (test "does not refetch on 4xx validation failures", last 4 lines)
**Issue:** The second submit uses quantity `"0"`, which fails client-side `validQty` before any network call. So `expect(getMock).not.toHaveBeenCalled()` after it adds nothing. The real assertion is the first rejection only, and the synchronous `expect` right after `findByTestId` does not wait for a possible async refetch.
**Fix:** Remove the second click and assert with `await waitFor(...)` plus a short flush, or check `getMock` after `await act(async () => {})`, so a delayed refetch would be caught.

---

_Reviewed: 2026-11-25T00:31:59Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
