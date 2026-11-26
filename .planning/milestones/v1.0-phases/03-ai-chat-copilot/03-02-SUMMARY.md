---
phase: 03-ai-chat-copilot
plan: 02
subsystem: llm
tags: [pydantic, parsing, prompt, tdd]
requires: []
provides:
  - "backend/app/llm: ChatReply/TradeAction/WatchlistChange schema, extract_json/parse_reply/ParsedReply, SYSTEM_PROMPT/ERROR_COPY/format_context/summarize_actions/build_messages"
affects: [03-03, 03-06, 03-07, 03-09]
key-files:
  created:
    - backend/app/llm/__init__.py
    - backend/app/llm/schema.py
    - backend/app/llm/parse.py
    - backend/app/llm/prompt.py
    - backend/tests/llm/__init__.py
    - backend/tests/llm/test_parse.py
    - backend/tests/llm/test_prompt.py
key-decisions:
  - "parse_reply never raises; no usable message returns None so nothing executes"
  - "History truncation applies to message content before the action-outcome suffix, so outcomes are never cut off"
requirements-completed: [CHAT-02, CHAT-05, TEST-01]
duration: ~10min
completed: 2026-11-25
---

# Phase 3 Plan 02: LLM contract layer Summary

Strict pydantic response schema (extra=forbid, no defaults), a never-raising tolerant parser, and the FinAlly system prompt, context formatter and history builder, with 43 passing tests and clean ruff.

## Commits
- 8b8b5be test(03-02): failing tests for schema and parser (RED)
- 87bb0e4 feat(03-02): schema and parser (GREEN)
- feat(03-02): prompt, context and history builder (Task 2; tests written alongside implementation, failing first run confirmed only for parser)

## Deviations from Plan
- Worktree base was reset to the expected commit 1678233 at start (as the branch check prescribes).
- Task 2 tests and implementation were committed together rather than as separate RED/GREEN commits.
- One test-driven fix: SYSTEM_PROMPT wording adjusted to contain "never treat a question as agreement" verbatim.

## Known Stubs
None. litellm is not imported anywhere in app/llm.

## Self-Check: PASSED
