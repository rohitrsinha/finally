---
phase: 02-trading-portfolio
plan: 07
subsystem: trading
tags: [gap-closure, CR-01, sqlite, decimal]
requires: []
provides:
  - apply_trade minimum trade value (trade_too_small, HTTP 400)
  - rounding against the user; cost basis from charged total
affects: [backend/app/db/repository.py, backend/app/api/portfolio.py]
key-files:
  modified:
    - backend/app/db/repository.py
    - backend/app/api/portfolio.py
    - backend/tests/db/test_repository_trades.py
  created:
    - backend/tests/api/test_trade_min_value.py
key-decisions:
  - "Full sell of a sub-cent position is exempt from the minimum (no stranded dust)"
  - "Buys round total up, sells round down; avg cost uses charged total"
requirements-completed: [PORT-01, PORT-02, PORT-03]
duration: short
completed: 2026-11-24
---

# Phase 2 Plan 07: CR-01 minimum trade value Summary

Sub-cent trades are rejected with 400 `trade_too_small` before any write; buys round up, sells round down, and avg cost derives from the charged total so cash and basis reconcile.

## Tasks
1. apply_trade fix (MIN_TRADE_VALUE, ROUND_UP/ROUND_DOWN, `held * avg + total`, dust full-close exemption) plus 6 repository tests.
2. `trade_too_small` added to `_BAD_REQUEST`; 4 HTTP regression tests in `test_trade_min_value.py`.

## Deviations from Plan
Worktree base was reset to the expected commit at startup. The `_BAD_REQUEST` edit was made alongside Task 1 (needed no other change), but committed with Task 2. Otherwise none.

## Verification
Full backend suite: 296 passed. `ruff check app/ tests/` clean.

## Self-Check: PASSED
