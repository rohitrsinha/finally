---
phase: 01-live-streaming-terminal
plan: 06
subsystem: watchlist-editing
tags: [fastapi, zustand, watchlist, pending-rows]
requires: [01-04, 01-05]
provides:
  - "POST /api/watchlist (201/400/409/422) and DELETE /api/watchlist/{ticker} (204/400/404)"
  - "WatchlistService add/remove with market-source sync; held tickers keep streaming (WATCH-04)"
  - "AddTickerForm, hover remove button, PENDING rows, selectAfterRemove fallback"
key-files:
  created:
    - frontend/components/AddTickerForm.tsx
    - backend/tests/db/test_repository_writes.py
    - backend/tests/services/test_watchlist_service.py
    - backend/tests/api/test_watchlist_mutations.py
    - frontend/tests/WatchlistPanel.edit.test.tsx
    - frontend/tests/selection.test.ts
  modified:
    - backend/app/db/repository.py
    - backend/app/services/watchlist.py
    - backend/app/api/watchlist.py
    - frontend/lib/api.ts
    - frontend/lib/store.ts
    - frontend/components/WatchlistPanel.tsx
    - frontend/components/WatchlistRow.tsx
requirements-completed: [WATCH-02, WATCH-03, WATCH-04, WATCH-05, UI-07]
completed: 2026-11-24
---

# Phase 1 Plan 06: Watchlist editing Summary

Watchlist add/remove works end to end: normalized, persisted in SQLite, synced to the market source (skipped on removal when an open position exists), with inline-error add form, hover remove, PENDING rows and next-ticker selection fallback.

## Commits
- 401ad0e feat(01-06): backend add/remove API, service, repository, tests
- 89e2a11 feat(01-06): frontend form, remove button, pending rows, selection fallback

## Verification
- Backend: 215 passed, ruff clean. Frontend: 11 files / 73 tests pass; `npm run build` exit 0; no `confirm(` in components.
- Curl transcript (real uvicorn, port 8011, built static export):
  - GET / -> 200, contains `watchlist-panel`
  - POST {"ticker":"pypl"} -> 201 `"ticker":"PYPL"`, price 61.46
  - POST again -> 409 `{"detail":"PYPL is already on your watchlist"}`
  - DELETE /api/watchlist/PYPL -> 204
  - DELETE again -> 404 `{"detail":"PYPL is not on your watchlist"}`
  - GET /api/nope -> 404 `{"detail":"Not found"}`

## Deviations from Plan
- Worktree base was reset to 0e84b90 per startup check.
- Tests and implementation for each task were written test-first in the working tree but committed together per task (no separate RED commits).
- Removed the planned 100ms fade-in on the add error: no `fade-in` keyframe exists and globals.css is outside this plan's files.
- Task 3 required no contract fixes; no files changed for it.

## Known Stubs
None (header-values slot belongs to plan 01-08).

## Self-Check: PASSED
