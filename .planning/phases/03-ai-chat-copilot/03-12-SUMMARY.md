---
phase: 03-ai-chat-copilot
plan: 12
subsystem: backend-services
tags: [chat, llm, d-11, narration]
requires: [03-09]
provides: [NARRATION_PROMPT, build_narration_messages, ChatService._narrate, NARRATION_TIMEOUT]
key-files:
  modified:
    - backend/app/llm/prompt.py
    - backend/app/services/chat.py
    - backend/tests/llm/test_prompt.py
  created:
    - backend/tests/services/test_chat_narration.py
requirements-completed: [CHAT-03, TEST-01]
completed: 2026-11-25
---

# Phase 3 Plan 12: Conditional Narration Summary

When an immediately executed action failed or was skipped, ChatService makes a short second LLM call that rewrites the reply from the real outcomes. Only the `message` field is used (trades and watchlist changes in narration output are discarded). Any narration failure falls back to the 03-09 outcome note.

## Commits
- 899e2a4 feat(03-12): narration prompt builder
- feat(03-12): conditional narration step in ChatService (with tests)

## Verification
`pytest tests/llm tests/services`: 273 passed; ruff clean on app/ and tests/.

## Deviations from Plan
- Worktree base reset to 3b9d850 at start (branch check).
- `prompt.py` has no `__all__`, so none was extended.
- Budget-short test patches `NARRATION_TIMEOUT` because the LLM-call floor means a short turn budget alone cannot trip the narration check.
- `test_snapshots.py::test_run_survives_errors_and_cancels` failed once in a full run and passed on rerun (timing flake, unrelated).

## Known Stubs
None.

## Self-Check: PASSED
