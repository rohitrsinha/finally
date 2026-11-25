---
phase: 02-trading-portfolio
plan: 08
subsystem: trading
tags: [trade-service, gap-closure, WR-01, WR-03]
requires: []
provides:
  - best-effort post-commit portfolio read
  - buy of untracked tickers (D-16) with bounded price wait
affects: [phase-03-chat]
key-files:
  modified:
    - backend/app/services/trades.py
    - backend/tests/services/test_trades.py
    - backend/tests/api/test_trade.py
key-decisions:
  - "price_wait defaults to 2.0s; ticker stays tracked on no_price timeout so Massive retries can fill"
  - "Orphan untrack runs on any TradeError after tracking was started"
requirements-completed: [PORT-01, PORT-04, PORT-06]
completed: 2026-11-24
---

# Phase 2 Plan 08: Trade robustness (WR-01, WR-03) Summary

TradeService now always reports a committed trade as success (portfolio null if the read fails) and can buy off-watchlist tickers by starting tracking and waiting up to `price_wait` for a first price.

## Tasks
1. WR-01: post-commit `get_portfolio` wrapped in try/except, returns `portfolio: None`; docstring updated. Commit a955369.
2. WR-03: `price_wait` arg, `_await_price_locked`, `_untrack_if_orphan_locked`; sells of unheld unpriced tickers return `insufficient_shares` (held_quantity 0.0); failed buys untrack orphans; no_price timeout keeps ticker tracked. Commit (second task commit, see git log).

## Verification
Full backend suite: 294 passed; ruff clean.

## Deviations from Plan
- Worktree base was reset to the specified base commit per the branch check.
- Watchlist endpoint returns a plain list, so the HTTP test indexes it directly.

## Known Stubs
None.

## Self-Check: PASSED
