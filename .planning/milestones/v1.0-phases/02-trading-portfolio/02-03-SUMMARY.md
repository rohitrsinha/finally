---
phase: 02-trading-portfolio
plan: 03
subsystem: portfolio-heatmap
tags: [heatmap, treemap, valuation, portfolio]
requires: []
provides: [valuePositions, squarify, pnlColor, Heatmap, per-panel components, priced flag]
affects: [02-04, 02-05]
tech-stack:
  added: []
  patterns: [custom squarified treemap, 1s trailing throttle via getState()]
key-files:
  created:
    - frontend/lib/valuation.ts
    - frontend/lib/treemap.ts
    - frontend/components/Heatmap.tsx
    - frontend/components/HeatmapPanel.tsx
    - frontend/components/PositionsPanel.tsx
    - frontend/components/PnlPanel.tsx
    - frontend/components/PanelStates.tsx
    - frontend/tests/valuation.test.ts
    - frontend/tests/treemap.test.ts
    - frontend/tests/Heatmap.test.tsx
  modified:
    - backend/app/services/portfolio.py
    - backend/tests/services/test_portfolio.py
    - frontend/components/PortfolioPanels.tsx
requirements-completed: [VIS-01, PORT-06]
duration: ~20min
completed: 2026-11-24
---

# Phase 2 Plan 03: Portfolio Heatmap Summary

Custom squarified treemap heatmap (tiles sized by weight, colored by P&L, throttled to 1s) on a shared `valuePositions` formula, plus a backend `priced` flag and 4 dp prices.

## Tasks

1. Task 1 (commit 1ad99f5): `value_portfolio` adds per-position `priced` and rounds avg_cost/current_price to 4 dp; `valuePositions`, `squarify`, `pnlColor` with tests (written alongside, all passing).
2. Task 2 (second commit, see git log): `PanelStates`, `PositionsPanel`, `PnlPanel`, `HeatmapPanel`, `Heatmap`; `PortfolioPanels` now just loads and composes the three panels.

## Verification (actual output)

- Backend: `pytest backend/tests` 224 passed; targeted `test_portfolio.py` + `api/test_portfolio.py` passed; `ruff check` All checks passed.
- Frontend: `vitest run` 18 files / 114 tests passed (PortfolioPanels.test.tsx unchanged); `tsc --noEmit` clean.
- Acceptance greps: priced=1, round(pos.avg_cost, 4)=1, valuePositions=1, squarify=1, pnlColor=1, neutral color=1, setInterval=1, whole-prices subscription=0, heatmap-tooltip=1, panel refs in PortfolioPanels=6, PortfolioPanels.test.tsx 02-03 commits=0.

## Deviations from Plan

None in scope. Notes: TDD for the pure functions was written in the same step (tests then implementation, no separate RED commit). `npm ci` and uv were run via `--prefix`/`--project` because of worktree command restrictions. No files outside files_modified were touched; portfolio.ts, format.ts, store.ts, page.tsx, globals.css untouched.

## Known Stubs

PositionsPanel and PnlPanel remain empty-state bodies by design (replaced in plans 02-05 and 02-04).

## Self-Check: PASSED
