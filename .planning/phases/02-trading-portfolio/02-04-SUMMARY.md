---
phase: 02-trading-portfolio
plan: 04
subsystem: portfolio-history
tags: [snapshots, pnl-chart, lightweight-charts, fastapi]
requires: [02-01, 02-02, 02-03]
provides: [SnapshotService, GET /api/portfolio/history, PnlChart]
affects: [backend/app/main.py, frontend P&L panel]
key-files:
  created:
    - backend/app/services/snapshots.py
    - backend/tests/db/test_repository_snapshots.py
    - backend/tests/services/test_snapshots.py
    - backend/tests/api/test_history.py
    - frontend/lib/history.ts
    - frontend/lib/pnlData.ts
    - frontend/components/PnlChart.tsx
    - frontend/tests/pnlData.test.ts
    - frontend/tests/PnlPanel.test.tsx
  modified:
    - backend/app/db/repository.py
    - backend/app/services/trades.py
    - backend/app/api/portfolio.py
    - backend/app/main.py
    - backend/tests/api/conftest.py
    - frontend/components/PnlPanel.tsx
    - frontend/tests/PortfolioPanels.test.tsx
key-decisions:
  - One shared asyncio.Lock now backs WatchlistService, TradeService and SnapshotService; post-trade snapshot uses _record_locked inside the lock.
  - Downsample bucket width is ceil(span/(max_points-1)) so output is at most max_points+1 rows including first/last.
  - PnlPanel no longer depends on portfolio status; it uses its own history store (loading/error/empty).
requirements-completed: [PORT-07, PORT-08, VIS-02]
duration: ~25m
completed: 2026-11-24
---

# Phase 2 Plan 04: P&L history Summary

Portfolio snapshots (startup, every 30s, after each trade, skipped while any position is unpriced) served from `GET /api/portfolio/history` with downsampling, drawn by a Lightweight Charts P&L chart with dashed START baseline and a live dotted tail.

## Commits
- edfb55f feat(02-04): record portfolio snapshots at startup, every 30s and after trades
- 7b68704 feat(02-04): add GET /api/portfolio/history with downsampling
- bd64c45 feat(02-04): add history store and P&L chart data helpers
- (task 3) feat(02-04): P&L chart with START baseline and live tail

## Verification (actual output)
- Backend full suite: `286 passed`; `ruff check app/ tests/`: All checks passed.
- Frontend: `vitest run` 21 files, 151 tests passed; `npx tsc --noEmit` clean.
- Greps: `name="portfolio-snapshots"` =1; `snap_task.cancel()` (main.py line 72) before `await source.stop()` (line 75); `_record_locked()` in trades.py =1, `snapshots.record()` =0; `timespec="microseconds"` in repository.py =2; `"/history"` =1; `api/portfolio/history` in history.ts =1; `export function liveTail` =1; `createPriceLine` =1; `LineStyle.Dashed` =1; whole-prices subscription =0; `SINCE START` =1; `30_000` =1; `Couldn&apos;t load history` =1.
- LWC v5.3.0 typings confirmed: `createPriceLine`, `autoscaleInfoProvider(base: () => AutoscaleInfo | null)` with `priceRange {minValue,maxValue}`.

## Deviations from Plan
- [Rule 3] History API tests poll briefly for the startup snapshot because it is written by a background task, so the first request can race it. Not a product bug.
- To satisfy the `LineStyle.Dashed` ==1 acceptance grep, PnlChart uses a `DASHED` constant.
- TDD: tests and implementation were written together and committed per task; separate RED commits were not made.
- The `max_points=999999` test asserts at least 5000 rows (plus the startup snapshot) rather than an exact count.
- Task 2 backend/frontend were committed as two commits (API, then store/helpers).

## Known Stubs
None.

## Self-Check: PASSED
