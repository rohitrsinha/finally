---
phase: 02-trading-portfolio
plan: 01
subsystem: trading
tags: [fastapi, sqlite, decimal, zustand, react, trade-bar]
requires: []
provides:
  - "TradeService.execute: single trade path (reused by Phase 3 chat)"
  - "POST /api/portfolio/trade with code-to-status mapping"
  - "TradeBar UI, submitTrade/applyTradeResult/lastFill store, trade grid slot"
affects: [02-02, 02-03, 02-04, phase-03]
tech-stack:
  added: []
  patterns:
    - "Explicit BEGIN IMMEDIATE transaction with Decimal math (4dp qty, cent totals)"
    - "One process-wide asyncio.Lock injected into services"
    - "Stale-response guard (requestSeq/appliedSeq) in portfolio store"
key-files:
  created:
    - backend/app/services/trade_errors.py
    - backend/app/services/trades.py
    - backend/tests/api/test_trade.py
    - backend/tests/services/test_trades.py
    - backend/tests/db/test_repository_trades.py
    - frontend/components/TradeBar.tsx
    - frontend/tests/TradeBar.test.tsx
  modified:
    - backend/app/db/repository.py
    - backend/app/api/portfolio.py
    - backend/app/main.py
    - frontend/lib/api.ts
    - frontend/lib/format.ts
    - frontend/lib/portfolio.ts
    - frontend/app/page.tsx
    - frontend/app/globals.css
    - frontend/tests/format.test.ts
    - frontend/tests/portfolio.test.ts
key-decisions:
  - "Trade response carries the post-trade portfolio, applied in one setState instead of a racing refetch"
  - "Loose Any-typed request model so all business errors return uniform {code, message} bodies"
requirements-completed: [PORT-01, PORT-02, PORT-03, PORT-04, PORT-05, UI-08]
duration: ~25min
completed: 2026-11-24
---

# Phase 2 Plan 01: Market-Order Trading Summary

Atomic market-order trading end to end: BEGIN IMMEDIATE Decimal transaction, locked TradeService, POST /api/portfolio/trade, and a trade bar with exact inline success/error copy.

## Commits
- 449110f test(02-01): add failing trade tests (RED)
- c560962 feat(02-01): trade transaction, TradeService, POST /api/portfolio/trade
- feat(02-01): trade bar, submitTrade store, trade grid slot (third feature commit, see git log)

## Verification (actual results)
- RED: new backend test modules failed at collection (ImportError) and TradeBar.test.tsx failed (no module) before implementation.
- `uv run --extra dev pytest -q`: 267 passed. `ruff check app/ tests/`: All checks passed.
- `npx vitest run`: 16 files, 109 tests passed. `npx tsc --noEmit`: exit 0, no output.
- Greps: BEGIN IMMEDIATE=1, ROLLBACK=1, f-string SQL: none, get_price in trades.py=1, `async with self._lock`=1, TradeRequest fields == {ticker, side, quantity} (ok), area-trade=1, "watch trade chat"=1, "minmax(0, 1.6fr)"=1, dangerouslySetInnerHTML=0, lastFill in portfolio.ts=5, executeTrade in api.ts=1.

## Deviations from Plan
- Tracked-set sync (`_sync_tracking_locked`) uses has_open_position/is_watched via to_thread; no plan files outside files_modified were changed.
- The original automated RED verify one-liner was not run verbatim; RED was confirmed by running each suite separately.
- Otherwise: none - plan executed as written.

## Known Stubs
None.

## Threat Flags
None beyond the plan's threat model (mitigations T-02-01..04, 05, 07 implemented and tested).

## Self-Check: PASSED
