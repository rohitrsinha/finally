---
phase: 02-trading-portfolio
fixed_at: 2026-11-24T18:47:00Z
review_path: .planning/phases/02-trading-portfolio/02-REVIEW.md
iteration: 1
findings_in_scope: 3
fixed: 3
skipped: 0
status: all_fixed
---

# Phase 2: Code Review Fix Report

**Fixed at:** 2026-11-24T18:47:00Z
**Source review:** .planning/phases/02-trading-portfolio/02-REVIEW.md
**Iteration:** 1

**Summary:**
- Findings in scope: 3 (GR-01, GR-02, GR-03; Info GR-04..GR-06 and deferred WR-02/04/05/06 out of scope)
- Fixed: 3
- Skipped: 0

Verification after all fixes: backend `uv run --extra dev pytest -q` 315 passed, `ruff check app/ tests/` clean; frontend `npx vitest run` 173 passed, `npx tsc --noEmit` clean.

## Fixed Issues

### GR-01: The untracked-buy price wait holds the shared lock for up to 2s

**Files modified:** `backend/app/services/trades.py`, `backend/tests/services/test_trades.py`
**Commit:** 92cb5f3
**Applied fix:** `TradeService.execute` keeps the fast path (price already cached) in a single critical section. For an unpriced buy it starts tracking under the lock, releases the lock, waits for the first quote (`_await_price`, renamed from `_await_price_locked`), then re-acquires the lock and re-reads `PriceCache.get_price` before `apply_trade`. The fill price is still read only from the cache, under the lock (D-16). The fill and post-commit work moved into `_fill_locked`. Simulator behaviour is unchanged: it seeds the cache in `add_ticker`, so the buy fills immediately. New tests: other trades complete and the lock is free during the wait; a tick that lands after the wait is the fill price.
**Status:** fixed: requires human verification (concurrency logic)

### GR-02: A `no_price` timeout leaves an orphan ticker tracked until restart

**Files modified:** `backend/app/services/trades.py`, `backend/app/services/snapshots.py`, `backend/app/main.py`, `backend/tests/services/test_trades.py`, `backend/tests/services/test_snapshots.py`, `backend/tests/api/test_trade.py`
**Commit:** 35a1521
**Applied fix:**
- `TradeService._pending` records trade-initiated tickers with a loop timestamp. A retry refreshes the timestamp, and a successful fill clears the entry.
- A failed buy that started tracking now untracks the orphan on any non-`no_price` TradeError, any other exception (e.g. `sqlite3.OperationalError`) and cancellation (`except BaseException`). If that inline cleanup cannot run, the `_pending` entry is left for the sweep.
- On a `no_price` timeout the ticker is dropped at once if the source lists it in `unpriced_tickers` (Massive polled it and got nothing). Otherwise it is kept for `orphan_ttl` (120s) so a Massive retry can fill. The code comment on `_on_no_price_locked` documents this trade-off.
- `SnapshotService.add_maintenance` registers hooks that run under the shared lock after every periodic snapshot. `main.py` registers `trade_service.sweep_orphans_locked`, which untracks expired entries that are neither held nor watched.
- Tests cover TTL expiry, a watched ticker being kept, the unpriced drop, the DB-error untrack, the cancellation untrack, a retry fill clearing pending, the hook running under the lock, and the wiring.
**Status:** fixed: requires human verification (lifecycle/cleanup logic)

### GR-03: After a 5xx or network error the trade bar still says "try again"

**Files modified:** `frontend/components/TradeBar.tsx`, `frontend/lib/portfolio.ts`, `frontend/tests/TradeBar.test.tsx`, `.planning/phases/02-trading-portfolio/02-UI-SPEC.md`
**Commit:** 77926c8
**Applied fix:**
- On a 5xx or rejected fetch, the trade bar records the ticker's held quantity before submitting, awaits `refreshPortfolio()`, and compares.
- If the position moved in the trade's direction, it shows a green `trade-notice` (`outcome_filled`): "Your {side} of {qty} {TICKER} went through. Positions updated." It also clears the quantity and sets `lastFill` through the new `noteRecoveredFill`, so the row highlights.
- Otherwise it shows `unknown_outcome`: "Trade status unknown. Check your positions before trying again." Inputs are kept, and one more check runs after 2.5s (longer than the backend's 2s price wait) to catch a late commit.
- Checks from a superseded submit are ignored. 422 and malformed 4xx responses keep the `network` copy and do not refetch.
- The UI-SPEC copy table and test-id table were updated.
- Tests cover the unknown copy (with no retry prompt), 422 still using the network copy, a fill detected on the immediate refetch, and a fill detected on the delayed re-check.
**Status:** fixed: requires human verification (UX copy/outcome detection)

---

_Fixed: 2026-11-24T18:47:00Z_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_
