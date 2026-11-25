---
phase: 03-ai-chat-copilot
plan: 09
subsystem: backend-services
tags: [chat, llm, d-21, time-budget]
requires: [03-02, 03-03, 03-06, 03-07]
provides: [app.services.chat.ChatService, PLAN_COPY, TURN_BUDGET, outcome_note, confirmation_summary]
key-files:
  created:
    - backend/app/services/chat.py
    - backend/tests/services/test_chat_service.py
key-decisions:
  - "Confirmation is decided only by is_affirmative(user text) on a pending proposed plan (latest assistant message, within 600s TTL); an LLM re-emitting the same actions is re-proposed, never executed"
  - "ChatService stores the turn deadline and exposes deadline_remaining() for 03-12 narration"
requirements-completed: [CHAT-01, CHAT-02, CHAT-03, CHAT-04, CHAT-05, CHAT-06, TEST-01]
completed: 2026-11-25
---

# Phase 3 Plan 09: ChatService Summary

ChatService.handle assembles a full chat turn: validation, live context and 20-row history, LLM call capped by a 40s turn budget, not_configured/llm_error/malformed_output ladder, immediate execution with a deterministic D-11 outcome note, and the D-21 proposed-plan/confirmation state machine.

## Commits
- Single feat(03-09) commit covering all three tasks (code and 30 tests written together).

## Verification
`pytest tests/services tests/llm`: 260 passed; ruff clean on app/ and tests/.

## Deviations from Plan
- Worktree base reset to acf7b62 at start (branch check).
- The three tasks were committed as one commit rather than three.
- `ACTION_START_MIN` is the executor instance attribute `action_start_min` (as implemented in 03-07); tests override it there.
- Time-budget tests patch module `ACTION_RESERVE`/`PERSIST_RESERVE` because the LLM is skipped when cap < 1.0s.

## Known Stubs
None.

## Self-Check: PASSED
