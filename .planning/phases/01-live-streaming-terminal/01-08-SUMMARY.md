---
phase: 01-live-streaming-terminal
plan: 08
subsystem: portfolio-read
tags: [fastapi, zustand, header, shimmer]
requires: [01-04, 01-05]
provides:
  - "GET /api/portfolio (read-only, PLAN.md shape) via create_portfolio_router"
  - "frontend/lib/portfolio.ts store, loadPortfolio, refreshPortfolio, liveTotalValue"
  - "Header CASH / TOTAL VALUE with shimmer/error states; portfolio panels loading/error/empty"
key-files:
  created:
    - backend/app/services/portfolio.py
    - backend/app/api/portfolio.py
    - backend/tests/services/test_portfolio.py
    - backend/tests/api/test_portfolio.py
    - frontend/lib/portfolio.ts
    - frontend/tests/portfolio.test.ts
    - frontend/tests/Header.test.tsx
  modified:
    - backend/app/main.py
    - frontend/components/Header.tsx
    - frontend/components/PortfolioPanels.tsx
    - frontend/tests/PortfolioPanels.test.tsx
requirements-completed: [UI-05, UI-10]
completed: 2026-11-24
---

# Phase 1 Plan 08: Portfolio read + header values Summary

Read-only `GET /api/portfolio` with pure `value_portfolio` (uncached tickers fall back to avg_cost, divide-by-zero guarded) feeds a header showing CASH and live TOTAL VALUE (primitive selector, recomputed from streamed prices), with shimmer while loading and an em dash plus title on failure; portfolio panels shimmer until loaded, then show their genuine empty states.

## Commits
- a1873eb feat: GET /api/portfolio (backend, tests included)
- feat commit: header values and panel states (see git log)

## Verification
- Backend: 194 passed, ruff clean. Frontend: 11 files / 69 tests pass; `npm run build` and `tsc --noEmit` clean.
- Router registered after watchlist, before the /api catch-all.

## Deviations from Plan
- Tests and implementation were committed together per task rather than separate RED/GREEN commits.
- Existing `tests/PortfolioPanels.test.tsx` was rewritten (not in files_modified) because panels now depend on the loaded portfolio and the old test rendered synchronously.
- No edits to repository.py or store.ts.

## Known Stubs
- Non-empty positions, heatmap, and P&L chart rendering are Phase 2 (intentional).

## Self-Check: PASSED
