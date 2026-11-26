---
phase: 02-trading-portfolio
plan: 10
subsystem: frontend
tags: [trade-bar, gap-closure, zustand, vitest]
requires: [02-07, 02-08, 02-09]
provides: [trade_too_small copy, portfolio-null handling, refetch-on-error]
affects: [frontend/components/TradeBar.tsx, frontend/lib/portfolio.ts]
key-files:
  modified:
    - frontend/lib/portfolio.ts
    - frontend/components/TradeBar.tsx
    - frontend/tests/portfolio.test.ts
    - frontend/tests/TradeBar.test.tsx
    - .planning/phases/02-trading-portfolio/02-UI-SPEC.md
metrics:
  completed: 2026-11-24
---

# Phase 2 Plan 10: Trade bar gap closure and phase gate Summary

Trade bar now maps `trade_too_small`, refetches the portfolio after network/5xx failures and after `portfolio: null` responses, and uses accurate `no_price` copy; the full gate and a scripted live smoke are green.

## Tasks

1. Store and trade bar wiring (commit 8e77078)
   - `TradeResult.portfolio` is `Portfolio | null`; `applyTradeResult` keeps the existing portfolio, records the fill, and calls `refreshPortfolio()` when null.
   - `TradeBar`: `trade_too_small` copy (focus goes to quantity), `no_price` copy now "Try again in a few seconds, or check the symbol.", and `refreshPortfolio()` in the catch block for non-ApiError or status >= 500 only.
   - 6 new tests (portfolio:null, trade_too_small, no_price copy, 5xx refetch, non-ApiError refetch, 4xx no refetch).
2. UI-SPEC copy table and phase gate (commit for docs(02-10))

## Phase gate results

- backend `pytest -q`: 305 passed; `ruff check app/ tests/`: all checks passed
- frontend `vitest run`: 22 files, 170 tests passed (before the UI-SPEC-only commit); `tsc --noEmit`: ok; `npm run build`: ok
- Live smoke (port 8001, scratch DB via DB_PATH, script kept outside the repo, not committed):
  - a PYPL buy: 200, PYPL in positions
  - b PYPL not in watchlist: 200
  - c PYPL sell: 200, position gone
  - d ZZZZ sell: 409 insufficient_shares
  - e AAPL buy cash reconciliation: (10000.0, 190.0, 9810.0) pass
  - f history: 4 snapshots
  - port 8001 free afterwards

## Deviations from Plan

- The worktree base was not the expected commit; reset to ae79dcf per the startup check before any work (no work lost).
- Smoke script lives in the session scratchpad rather than `$TMPDIR` (same intent: outside the repo).

## Self-Check: PASSED
