---
phase: 03-ai-chat-copilot
plan: 04
subsystem: frontend
tags: [zustand, vitest, portfolio, watchlist]
requires: []
provides:
  - noteFills(fills) in frontend/lib/portfolio.ts (multi-row highlight, single seq bump)
  - loadWatchlist() in frontend/lib/watchlist.ts
affects: [chat panel (03-0x)]
key-files:
  created: [frontend/lib/watchlist.ts, frontend/tests/watchlist.test.ts]
  modified: [frontend/lib/portfolio.ts, frontend/components/PositionsTable.tsx, frontend/components/WatchlistPanel.tsx, frontend/tests/portfolio.test.ts, frontend/tests/PositionsTable.test.tsx]
key-decisions:
  - "Row selector stays primitive (seq or undefined) so only affected rows re-render (T-03-12)"
requirements-completed: [AIUI-03, TEST-02]
duration: 10min
completed: 2026-11-25
---

# Phase 3 Plan 04: Frontend refactors for chat feedback Summary

`noteFills` lets one chat reply highlight several position rows with a single `seq` bump, and `loadWatchlist()` makes the watchlist refetch reusable by the chat panel.

## Tasks
1. Multi-fill highlight: `LastFill.tickers`, `noteFills`, per-row selector uses `tickers?.includes(ticker)`; `applyTradeResult`/`noteRecoveredFill` set `tickers: [ticker]`. Commit f380a43.
2. `lib/watchlist.ts` `loadWatchlist()` (never rejects, sets watchlistError on failure); `WatchlistPanel` uses it. Commit afd0a58.

## Verification
Full vitest suite: 23 files, 179 tests pass; `tsc --noEmit` clean.

## Deviations from Plan
- Worktree base was reset to the specified base commit per the branch check. A first draft of the watchlist test used string tickers; corrected to `WatchlistItem` objects (test-only fix).
- Ran `npm ci` in frontend/ (node_modules absent in worktree; not committed).

## Known Stubs
None.

## Self-Check: PASSED
