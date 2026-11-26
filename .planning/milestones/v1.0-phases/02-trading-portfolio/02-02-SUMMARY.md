---
phase: 02-trading-portfolio
plan: 02
subsystem: frontend-store, stream, watchlist-service
tags: [review-fixes, WR-01, WR-02, WR-04, WR-05]
requires: []
provides:
  - PriceCell no-flash-on-mount (seenSeq)
  - store held state, syncHeld, clearing removeWatchlistTicker, held-aware resolveSelection
  - stream OFFLINE escalation after 10s (OFFLINE_AFTER_MS)
  - WatchlistService injectable lock + compensating rollback
affects: [02-04 (injects shared lock), 02-05 (wires syncHeld)]
key-files:
  modified:
    - frontend/components/PriceCell.tsx
    - frontend/lib/store.ts
    - frontend/lib/stream.ts
    - frontend/tests/flash.test.ts
    - frontend/tests/store.test.ts
    - frontend/tests/selection.test.ts
    - frontend/tests/stream.test.ts
    - backend/app/services/watchlist.py
    - backend/tests/services/test_watchlist_service.py
    - backend/tests/api/test_watchlist_mutations.py
decisions:
  - "remove() also rolls back (re-insert) if has_open_position or source.remove_ticker raises"
metrics:
  tasks: 3
  completed: 2026-11-24
---

# Phase 2 Plan 02: Phase 1 review carry-over fixes Summary

Fixes WR-01/02/04/05: no flash on first render, held-aware per-ticker state clearing, 10s OFFLINE escalation, and lock-serialized watchlist mutations with compensating rollback.

## Commits
- 7c22d67: Task 1 (PriceCell seenSeq, store clearTicker/syncHeld/held-aware resolveSelection)
- 4b44bae: Task 2 (stream OFFLINE_AFTER_MS, noteFailure/clearFailure)
- bacd55f: Task 3 (WatchlistService lock + rollback)

## Verification (actual results)
- Task 1: `npx vitest run flash/store/selection/WatchlistRow/WatchlistPanel.edit` -> 5 files, 40 tests passed. Greps: seenSeq=3, history.delete=1, syncHeld=2, held in selection.test=3.
- Task 2: `npx vitest run tests/stream.test.ts tests/Header.test.tsx` -> 13 passed. Greps: OFFLINE_AFTER_MS=2, "10_000" in stream.test.ts=1 line.
- Task 3: watchlist service + mutations tests -> 30 passed; `ruff check app/ tests/` -> All checks passed; full backend `pytest -q` -> 226 passed. Greps: `async with self._lock`=2, lock signature=1.
- Full frontend `npx vitest run` -> 15 files, 108 tests passed.

## Deviations from Plan
- [Rule 1] Updated two existing assertions that encoded old behavior: store/selection test "keeps prices" after removal now expects cleared (D-18); stream test CLOSED now expects "reconnecting" instead of immediate "offline" (D-19, as the plan directed).
- API test uses `TestClient(..., raise_server_exceptions=False)` to observe the 500.
- Worktree base was reset to f18d08f per the branch check.

## Known Stubs
None.

## Self-Check: PASSED
