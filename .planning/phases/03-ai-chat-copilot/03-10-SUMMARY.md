---
phase: 03-ai-chat-copilot
plan: 10
subsystem: backend-api
tags: [chat, router, create_app, mock-mode]
requires: [03-06, 03-07, 03-09]
provides: [app.api.chat.create_chat_router, create_app(llm=...), FakeLLMClient]
key-files:
  created:
    - backend/app/api/chat.py
    - backend/tests/api/test_chat.py
    - backend/tests/api/test_chat_mock.py
  modified:
    - backend/app/main.py
    - backend/tests/api/conftest.py
requirements-completed: [CHAT-01, CHAT-05, CHAT-07, CHAT-08, TEST-01]
completed: 2026-11-25
---

# Phase 3 Plan 10: Chat HTTP API Summary

POST /api/chat and GET /api/chat/history are mounted via `create_chat_router`, `create_app(llm=...)` wires LLM client, ActionExecutor and ChatService, and LLM_MOCK=true runs the full pipeline over HTTP.

## Commits
- 46f0717 feat(03-10): router and create_app wiring (+ test_chat.py, FakeLLMClient)
- test(03-10): mock-mode end-to-end suite (test_chat_mock.py)

## Details
- Router registered before the `/api/{path:path}` catch-all; `/api/chat/unknown` stays a JSON 404.
- litellm warm task starts only for available, non-mock clients; cancelled on shutdown.
- `make_app(llm=None)` defaults to MockLLMClient so API tests never reach LiteLLM.
- Mock suite seeds prices via a StubSource subclass (`SeededSource`) that writes fixed prices (NVDA 50, TSLA 250, AAPL 100, META 300, PYPL 60) into the app price cache on start/add_ticker, so results are independent of the simulator. The cache is attached after app creation because create_app owns it.

## Verification
Full backend suite: 524 passed; ruff clean.

## Deviations from Plan
- Worktree base was reset to 3b9d850 at start (branch check).
- In the mock sequence, `mock:multi` yields failed/ok/failed (not failed/ok/ok) because PYPL was already added earlier in the same run (watchlist_duplicate); the assertion reflects that.
- Determinism test builds apps directly with separate DB paths (make_app shares one tmp_path).

## Known Stubs
None.

## Self-Check: PASSED
