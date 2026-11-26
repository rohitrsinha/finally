---
phase: 02-trading-portfolio
plan: 05
subsystem: frontend
tags: [positions-table, zustand, valuation]
requires: [02-01, 02-02, 02-03]
provides: [PositionsTable, PositionsPanel states, shared header total formula, held sync wiring]
affects: [frontend/lib/portfolio.ts, frontend/components/ChartPanel.tsx]
key-files:
  created: [frontend/components/PositionsTable.tsx, frontend/tests/PositionsTable.test.tsx]
  modified: [frontend/lib/portfolio.ts, frontend/components/ChartPanel.tsx, frontend/components/PositionsPanel.tsx, frontend/tests/portfolio.test.ts, frontend/tests/ChartPanel.test.tsx]
requirements: [UI-09, PORT-06]
metrics:
  completed: 2026-11-24
---

# Phase 2 Plan 05: Positions Table Summary

Live positions table (7 columns) with per-row price subscriptions, portfolio-only sort order, row selection into the main chart, blue fill highlight, and header total unified on `valuePositions`.

## Commits
- c658f6d: Task 1 - liveTotalValue via valuePositions, portfolio->syncHeld subscription, ChartPanel empty only when selected is null, tests
- Task 2 commit: PositionsTable, PositionsPanel states, tests (see git log)

## Deviations from Plan
- Minor design choice: `PositionsHeader` is exported from PositionsTable.tsx and rendered by PositionsPanel in all states (loading/error/empty too), because the unchanged-by-plan PortfolioPanels test expects the column labels while loading. The seven columns appear once in the source ("MKT VALUE" count 1).
- Test note: vitest.setup.ts defines `HTMLElement.prototype.animate`, so the test spies there rather than on Element.prototype.
- No files outside files_modified were changed.

## Verification (actual output)
- `npx vitest run tests/portfolio.test.ts tests/ChartPanel.test.tsx tests/Header.test.tsx`: 3 files, 22 tests passed.
- Task 1 greps: `valuePositions(` in portfolio.ts = 1; `syncHeld(` = 1; `watchlist.length === 0` in ChartPanel = 0.
- `npx vitest run`: 20 files, 154 tests passed (includes PortfolioPanels.test.tsx). `npx tsc --noEmit`: no errors.
- Task 2 greps: `s.prices[ticker]` = 1; whole-prices subscription = 0; `MKT VALUE` = 1; `data-highlight` = 1; `valuePositions` = 2; `positions-retry` in PositionsPanel = 1.

## Known Stubs
None.

## Self-Check: PASSED
