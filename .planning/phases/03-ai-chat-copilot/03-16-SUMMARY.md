---
phase: 03-ai-chat-copilot
plan: 16
subsystem: frontend
tags: [css-grid, chat, zustand, gap-closure]
requires: []
provides:
  - shrinkable terminal grid tracks (minmax(0, 1fr))
  - idempotent loadChatHistory
affects: [frontend/app/globals.css, frontend/lib/chat.ts]
key-files:
  modified:
    - frontend/app/globals.css
    - frontend/lib/chat.ts
    - frontend/tests/ChatDock.test.tsx
    - frontend/tests/chatStore.test.ts
  created:
    - frontend/tests/terminalLayout.test.tsx
decisions:
  - "CSS-only fix for UAT-1; store-level guard for CR-01 (ChatPanel/ChatDock untouched)"
metrics:
  completed: 2026-11-25
---

# Phase 03 Plan 16: Chat collapse/expand gap closure Summary

Terminal grid tracks now use `minmax(0, 1fr)` with `min-width: 0` on every grid area (UAT-1), and `loadChatHistory` loads once and merges by id (CR-01).

## Tasks

1. Grid reflow (UAT-1) - commit 6336eff. The CSS contract test failed before the CSS edit (6 of 8 failed) and passes after. The Page-level collapse/expand test is included.
2. History load-once (CR-01) - commit after 6336eff (see git log). Four new tests (2 store, 2 ChatDock) failed before the guard (messages duplicated to 8/6) and pass after.

## Verification

- `npx vitest run`: 31 files, 260 tests pass.
- `npx tsc --noEmit`: clean.
- `npm run build`: could not be verified in the worktree. Next/Turbopack fails with "Could not find the Next.js package" because `frontend/node_modules` was symlinked from the main checkout (outside the worktree root). This is an environment limitation, not a code issue. No source changes affect the build beyond CSS and a TS store function.

## Deviations from Plan

None to the code. The symlink `frontend/node_modules` in the worktree is untracked and was not committed.

## Self-Check: PASSED
