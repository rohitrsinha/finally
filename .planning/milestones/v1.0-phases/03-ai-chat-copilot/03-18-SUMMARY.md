---
phase: 03-ai-chat-copilot
plan: 18
subsystem: frontend
tags: [chat, layout, uat-gap, sse, verification]
requires: ["03-16", "03-17"]
provides: ["Real-browser confirmation of UAT-1, UAT-2, CR-01", "Hidden-tab SSE release (connection-slot fix)"]
affects: [frontend/lib/stream.ts]
key-files:
  modified:
    - frontend/lib/stream.ts
    - frontend/tests/stream.test.ts
requirements-completed: [AIUI-01]
metrics:
  completed: 2026-11-25
---

# Phase 3 Plan 18: Real-browser re-verification Summary

A Playwright geometry probe passed all 23 checks for UAT-1 (reflow), UAT-2 (bubble alignment) and CR-01 (duplicated history) at 1440x900 and 1100x800. The user confirmed the UI fixes. During that human check the user reported that the live connection was not working. I reproduced the cause and fixed it as a Rule-1 deviation.

## Task 1: Automated probe (PASS, 23/23)

Frontend gate: vitest 264/264 passed, `tsc --noEmit` clean, `npm run build` OK. The server ran with a scratch DB, `LLM_MOCK=true`, `SIMULATOR_SEED=1` and no API keys. After the run port 8001 was free and `db/` was unchanged.

| Assertion (1440x900, 3 collapse/expand cycles) | Measurement | Result |
|---|---|---|
| chat-area right <= innerWidth | 1440 <= 1440 | PASS |
| document scrollWidth <= innerWidth | 1440 <= 1440 | PASS |
| main scrollWidth <= clientWidth+1 | 1440 <= 1441 | PASS |
| chat-area width 340±2 | 340 | PASS |
| message count unchanged | 4 -> 4 | PASS |
| data-message-id unique | 4/4, and 8/8 after reload | PASS |
| user bubbles right / assistant left (restored, short live, long multi-line) | within 12px | PASS |
| short user bubble not full width | left offset 298px (> 40) | PASS |
| "Earlier conversation" divider shown once after reload | 1 | PASS |

At 1100x800, with the overlay opened and closed via Esc for 3 cycles: overlay right <= innerWidth, scrollWidth <= innerWidth and the count stayed at 8, all PASS on every cycle.

## Task 2: Human verification

User verdict (verbatim): "UI fix works as expected. But live connection is not working. Troubleshoot and fix it"

UAT-1, UAT-2 and CR-01 are approved.

## Deviations from Plan

### [Rule 1 - Bug] SSE stream starved when 7 or more tabs are open (commit 698845e)

- **Found during:** Task 2 (user report)
- **Diagnosis:**
  - The server is healthy. `/api/stream/prices` emits `retry: 1000` followed by `prices` frames.
  - A single tab stays LIVE through chat, trades, watchlist changes and collapse/expand.
  - The page recovers from a server restart in about 1.5s.
  - Reproduced in Chromium: tabs 1-6 are LIVE, and tab 7 onward stays on RECONNECTING indefinitely. Browsers cap HTTP/1.1 at about 6 connections per origin, and every open EventSource holds one.
  - Repeated UAT sessions on localhost:8000 easily leave that many tabs open.
- **Fix:**
  - `lib/stream.ts` listens for `visibilitychange`. A tab that stays hidden for `HIDDEN_CLOSE_MS` (3s) closes its EventSource and cancels any pending backoff retry. This counts as a pause, not a failure, so there is no OFFLINE escalation.
  - When the tab is visible again it reopens the stream immediately. `markOpen` sets `baselineNext`, so the reconnect does not flash prices.
  - `ensureStream` called while paused does not open a duplicate stream.
- **Tests:** 4 new tests in `tests/stream.test.ts`. Three of them failed before the fix. Full suite: 268/268 passed, tsc clean, build OK.
- **Real-browser check:**
  - Opened 9 tabs, with background tabs marked hidden. Headless Chromium never hides tabs on its own, so the visibility event was dispatched by hand.
  - All 9 tabs reached LIVE, and tab 1 returned to LIVE when shown again.
- **Not fixed:** six or more tabs that are all visible at once, such as separate windows, would still starve. Avoiding that needs one shared connection across tabs (BroadcastChannel or a SharedWorker) or HTTP/2. Out of scope here.

### Tooling note

`test/node_modules` holds only empty `playwright`/`playwright-core`/`typescript` stubs. The probes resolved Playwright 1.58 read-only from another local project's install. Phase 4 E2E needs a real `test/package.json` plus install.

## Self-Check: PASSED
