---
phase: 01-live-streaming-terminal
plan: 07
subsystem: frontend
tags: [lightweight-charts, area-series, vitest]
requires: [01-05]
provides:
  - bucketBySecond / nextBarTime pure helpers
  - MainChart Lightweight Charts v5 area series wrapper
  - ChartPanel with header strip and waiting/empty/stale states
affects: [01-08]
key-files:
  created:
    - frontend/lib/chartData.ts
    - frontend/components/MainChart.tsx
    - frontend/tests/chartData.test.ts
    - frontend/tests/ChartPanel.test.tsx
  modified:
    - frontend/components/ChartPanel.tsx
requirements-completed: [UI-06, UI-10]
completed: 2026-11-24
---

# Phase 1 Plan 07: Main Chart Summary

Selected-ticker blue area chart (Lightweight Charts v5) fed from the shared store history: setData only on ticker switch, series.update per live tick with monotonic integer-second bar times, plus a header strip (ticker, price, day change) and Collecting/No ticker/stale states.

## Commits
- 30a727c: chartData helpers + tests
- 28f2e7d: MainChart, ChartPanel, ChartPanel tests

## Verification
- `npx vitest run`: 11 files, 71 tests pass.
- `npm run build` exit 0.
- `setData(` count in MainChart.tsx is 1; no `addAreaSeries`/`scrollToRealTime`.
- v5 typings confirmed: `localization.timeFormatter` and `timeScale.tickMarkFormatter` exist as used.

## Deviations from Plan
- Task 1 tests and implementation were committed together (one feat commit) rather than separate RED/GREEN commits; tests were written first and run against the implementation immediately.
- store.ts was not modified. The "fewer than 2 points" overlay uses `histVersion[selected] < 2` as the point count proxy (it increments once per appended point).
- Worktree base was reset to 0e84b90 before starting.

## Known Stubs
None.

## Self-Check: PASSED
