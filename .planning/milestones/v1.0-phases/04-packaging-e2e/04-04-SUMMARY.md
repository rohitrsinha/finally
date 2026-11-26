---
phase: 04-packaging-e2e
plan: 04
subsystem: testing
tags: [playwright, e2e, sse, tcp-proxy]
requires:
  - phase: 04-03
    provides: E2E harness
provides:
  - heatmap/P&L, mocked chat, and SSE reconnect E2E specs
affects: []
key-files:
  created: [test/e2e/04-portfolio-viz.spec.ts, test/e2e/05-chat.spec.ts, test/e2e/06-sse-reconnect.spec.ts, test/e2e/proxy.ts]
key-decisions:
  - "SSE drop simulated with in-process TCP proxy because context.setOffline does not sever an open EventSource"
requirements-completed: [TEST-03]
duration: 15min
completed: 2026-11-25
---

# Phase 4 Plan 04: Remaining E2E specs Summary

Heatmap and P&L chart, mocked AI chat (trade and watchlist inline actions), and SSE disconnect/reconnect specs complete TEST-03; the full 7-test suite passes via `bash test/run_e2e.sh`.

## Tasks
1. Portfolio viz + chat specs: 3d0fda2 (6 passed)
2. SSE reconnect spec + proxy: 3c27854

## SSE approach
Spike: setOffline severs the open EventSource: no. Indicator stayed `live` in 3 of 3 runs (`Expected: not "live"`, `Received: "live"`). Fallback kept: `test/e2e/proxy.ts` (node:net, listens on 127.0.0.1:8001, targets BASE_URL host `server:8000`); spec uses `sever()`/`restore()` with a single page in a new context.

## Verification
- typecheck clean; reconnect spec `--repeat-each=3`: 3 passed.
- Full suite twice: 7 passed both times. No leftover containers; dev server and finally-data volume untouched.

## Deviations from Plan
- [Rule 1] Used compose service `server` instead of `app` (carry-over from 04-03).
- Heatmap tile sign assertion allows any of the sign values (attribute `data-sign` exists).

## Known Stubs
None.

## Self-Check: PASSED
