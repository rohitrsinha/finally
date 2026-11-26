---
phase: 01-live-streaming-terminal
plan: 04
subsystem: backend-api
tags: [fastapi, sse, static, lifespan, e2e]
requires: [01-01]
provides:
  - "create_app factory with lifespan (init DB, start market source on watchlist + open-position tickers)"
  - "GET /api/health, GET /api/watchlist (live cached prices, null when pending), JSON 404 for /api/*, static export mount"
key-files:
  created:
    - backend/app/config.py
    - backend/app/main.py
    - backend/app/api/health.py
    - backend/app/api/watchlist.py
    - backend/app/services/watchlist.py
    - backend/tests/api/conftest.py
    - backend/tests/api/test_app.py
    - backend/tests/api/test_watchlist_read.py
    - backend/tests/test_skeleton_e2e.py
requirements-completed: [APP-01, APP-02, APP-03, WATCH-01, WATCH-04]
completed: 2026-11-24
---

# Phase 1 Plan 04: FastAPI app shell Summary

One uvicorn process now serves health, the seeded watchlist with live PriceCache prices, SSE, JSON 404s for /api, and the static export; verified by a real-subprocess E2E test including SIGTERM with an open SSE client (exits within 6s via `--timeout-graceful-shutdown 3`).

## Commits
- 272caed test(01-04): failing skeleton E2E test (RED, confirmed failing)
- feat(01-04): app factory, config, health, watchlist read, JSON 404, static mount (GREEN)

## Results
Full suite 187 passed (8 new); ruff clean. No middleware added; GET watchlist handler is sync def; StaticFiles mounted after the /api catch-alls.

## Deviations from Plan
- Worktree base was reset to cc7153b per startup check.
- Acceptance greps (mount-order, middleware absence) were satisfied by construction but not run as separate shell commands.

## Known Stubs
None.

## Self-Check: PASSED
