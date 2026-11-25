---
phase: 03-ai-chat-copilot
plan: 11
subsystem: frontend
tags: [chat, react, vitest, ui-spec]
requires: [03-05, 03-08]
provides:
  - "describeAction / failureReason / actionText in frontend/lib/chatCopy.ts"
  - "ChatActionRow, ChatMessage (memoized), ChatInput (forwardRef focus handle), ChatChips (+ CHAT_CHIPS)"
key-files:
  created:
    - frontend/lib/chatCopy.ts
    - frontend/components/ChatActionRow.tsx
    - frontend/components/ChatMessage.tsx
    - frontend/components/ChatInput.tsx
    - frontend/components/ChatChips.tsx
    - frontend/tests/ChatActions.test.tsx
    - frontend/tests/ChatMessage.test.tsx
    - frontend/tests/ChatInput.test.tsx
requirements-completed: [AIUI-01, AIUI-02, AIUI-04, TEST-02]
completed: 2026-11-25
---

# Phase 3 Plan 11: Leaf chat components Summary

Pure copy module plus memoized action rows, message bubbles, auto-growing input and suggestion chips, matching the UI-SPEC copy and data-testid contract.

## Tasks
1. chatCopy + ChatActionRow: commit 753bbbd (10 tests).
2. ChatMessage, ChatInput, ChatChips: second commit on this branch (13 tests).

## Verification
`npx vitest run tests/ChatMessage.test.tsx tests/ChatInput.test.tsx tests/ChatActions.test.tsx`: 23 pass; `tsc --noEmit` clean. No `dangerouslySetInnerHTML` in Chat*.tsx; no price-store subscription in ChatActionRow.

## Decisions
- Segments (text/num/ticker) drive both the DOM and `actionText`, so tests assert the same copy users see.
- The `skipped_cap` and `skipped_timeout` copy keys off `action.code`; dependency copy keys off `depends_on`.
- Test gotcha: a `beforeEach` arrow returning `mockClear()` returns the mock, which vitest then calls as teardown; wrapped in braces.

## Deviations from Plan
None. Worktree base was reset to the specified base commit per the branch check; `npm ci` was run in frontend/ (not committed). Failed-row text uses `#f85149` (text-down) per UI-SPEC; no contrast check was run, so the `#ff7b72` fallback was not applied.

## Known Stubs
None.

## Self-Check: PASSED
