---
phase: 01-live-streaming-terminal
plan: 05
subsystem: frontend
tags: [zustand, eventsource, sse, sparkline, waapi, vitest]
requires: [01-03]
provides:
  - Zustand terminal store with pure applyFrame reducer (flash/baseline/stale/history)
  - StrictMode-safe EventSource singleton with manual backoff reconnect
  - Header with connection indicator; watchlist panel/rows/price cells/sparklines
affects: [01-06, 01-07, 01-08]
tech-stack:
  added: []
  patterns: [per-ticker primitive selectors, history buffers outside React state, WAAPI flash]
key-files:
  created:
    - frontend/lib/store.ts
    - frontend/lib/stream.ts
    - frontend/lib/api.ts
    - frontend/lib/downsample.ts
    - frontend/components/Header.tsx
    - frontend/components/ConnectionIndicator.tsx
    - frontend/components/WatchlistPanel.tsx
    - frontend/components/WatchlistRow.tsx
    - frontend/components/PriceCell.tsx
    - frontend/components/Sparkline.tsx
    - frontend/tests/helpers/fakeEventSource.ts
    - frontend/tests/store.test.ts
    - frontend/tests/flash.test.ts
    - frontend/tests/stream.test.ts
    - frontend/tests/downsample.test.tsx
    - frontend/tests/WatchlistRow.test.tsx
    - frontend/tests/WatchlistPanel.read.test.tsx
  modified:
    - frontend/app/page.tsx
key-decisions:
  - "setWatchlist seeds prices/day-change only where no live value exists, so late watchlist load never overwrites streamed prices"
  - "Retry timer sets status reconnecting directly (open(..., retry=true)) so the first-ever failure also reads RECONNECTING after backoff"
requirements-completed: [UI-02, UI-03, UI-04, UI-05, UI-10]
completed: 2026-11-24
---

# Phase 1 Plan 05: Live Streaming Terminal Core Summary

One app-wide EventSource feeds a Zustand store whose pure reducer owns flash, baseline-after-reconnect, stale dimming and capped history, rendered by memoized watchlist rows with WAAPI price flashes, SVG sparklines, selection and a LIVE/RECONNECTING/OFFLINE header indicator.

## Commits
- 14603a8 test: failing store/flash/stream tests (RED)
- 0c3a39f feat: store reducer and SSE singleton (GREEN)
- ceaf38c test: failing row/flash/indicator/panel tests (RED)
- 6753499 feat: header, watchlist panel, rows, price cells
- 636d7d1 test: failing downsample/Sparkline tests (RED)
- feat commit following: sparklines (see git log)

## Verification
- `npx vitest run`: 9 files, 59 tests pass (includes render-count probe proving only the changed row re-renders).
- `npm run build` exit 0; out/index.html contains `connection-indicator` with `data-status="reconnecting"`.
- Greps: `addEventListener("prices"` present, no `onmessage`, no `createContext`, no `dangerouslySetInnerHTML`, no lightweight-charts in Sparkline.
- Not run: optional full-stack check against the backend (plan 01-04 runs in parallel).

## Deviations from Plan
**1. [Rule 3 - Blocking] Sparkline tests renamed to `tests/downsample.test.tsx`** - they render JSX, which fails parsing/type-check in a `.ts` file. Plan listed `downsample.test.ts`; vitest include pattern covers both.

Otherwise executed as written. Worktree base was reset to the wave-1 commit before starting.

## Known Stubs
- Remove column in WatchlistRow is an empty `data-slot="remove"` (plan 01-06 adds the button); header `data-slot="header-values"` is empty (plan 01-08). Intentional per plan.

## Self-Check: PASSED
