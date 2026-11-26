---
phase: 03-ai-chat-copilot
plan: 13
subsystem: frontend
tags: [chat, react, layout, vitest]
requires: [03-04, 03-08, 03-11]
provides:
  - "ChatPanel, ChatRail, ChatDock components"
  - "Third chat grid column driven by data-chat on .terminal-grid"
key-files:
  created:
    - frontend/components/ChatPanel.tsx
    - frontend/components/ChatRail.tsx
    - frontend/components/ChatDock.tsx
    - frontend/tests/ChatPanel.test.tsx
    - frontend/tests/ChatDock.test.tsx
  modified:
    - frontend/app/page.tsx
    - frontend/app/globals.css
    - frontend/components/PositionsTable.tsx
requirements-completed: [AIUI-01, AIUI-04, TEST-02]
completed: 2026-11-25
---

# Phase 3 Plan 13: Chat panel, dock and grid wiring Summary

Chat opens by default as a 340/360px third grid column at >=1280px, collapses to a 32px rail (persisted in `finally.chat.open`), and opens as a non-modal overlay below 1280px, with history restore, typing row, auto-scroll and jump pill.

## Tasks
1. ChatPanel + tests: commit 6ccb39e (8 tests incl. Profiler test proving no re-render on price ticks).
2. ChatDock + ChatRail + tests: commit eb8c161 (8 tests).
3. page.tsx `data-chat` + `area-chat`, globals.css column widths/overlay/typing dots/reduced motion, PositionsTable compact breakpoint to 1600px: commit f694fce.

## Verification
Full vitest: 30 files, 248 tests pass; `tsc --noEmit` clean; `next build` static export succeeds.

## Decisions
- Rail floating-tab variant below 1024px is done purely in CSS (`.chat-rail` media query) instead of a `floating` prop, avoiding a second matchMedia listener.
- Only "1"/"0" localStorage values are honoured (anything else defaults to open); all storage access is try/catch guarded (T-03-41). No grid-template transition (T-03-42).

## Deviations from Plan
- Worktree HEAD was behind the specified base; reset to 3b9d850 per the branch check. Ran `npm ci` (not committed).
- Heredoc-style multi-file shell commands were refused by the sandbox; files were written with the Write tool instead.
- The file-deletion issue noted in the prompt (page.tsx, globals.css, etc.) did not occur; `git status` was checked before the commit and showed no deletions.

## Known Stubs
None.

## Self-Check: PASSED
