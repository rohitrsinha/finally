---
phase: 03-ai-chat-copilot
plan: 06
subsystem: llm
tags: [litellm, openrouter, cerebras, mock]
requires: [03-02]
provides:
  - "app.llm: LLMClient, LLMUnavailable, LLMConfig.from_env, LiteLLMClient, MockLLMClient, create_llm_client"
key-files:
  created:
    - backend/app/llm/client.py
    - backend/app/llm/mock.py
    - backend/tests/llm/test_client.py
    - backend/tests/llm/test_mock.py
  modified:
    - backend/app/llm/__init__.py
    - .env.example
key-decisions:
  - "litellm imported lazily via asyncio.to_thread; tests inject a fake module, litellm not installed"
  - "Logs contain exception class and status code only (never str(exc), messages or key)"
requirements-completed: [CHAT-02, CHAT-08, TEST-01]
completed: 2026-11-25
---

# Phase 3 Plan 06: LLM client boundary Summary

LiteLLM/OpenRouter/Cerebras adapter (model openrouter/openai/gpt-oss-120b, reasoning_effort low, provider order cerebras, ChatReply response_format with one-time 400 fallback, timeout plus wait_for backstop, no retries) and a deterministic mock, behind one `LLMClient` interface and an env factory. 77 llm tests pass; ruff clean.

## Commits
- 407972b feat(03-06): LLMClient ABC, LiteLLMClient and factory
- 024c10c feat(03-06): deterministic MockLLMClient and package exports

## Mock trigger table
| Trigger | Reply |
|---|---|
| `mock:error` | raises LLMUnavailable |
| `mock:malformed` | `not json {` |
| `mock:multi` | buy 500 TSLA, buy 1 AAPL, add PYPL |
| `mock:chain` | buy 2 META then sell 2 META |
| `buy/sell <qty> <ticker>` | one trade per match; non-numeric qty passed raw, `null` ticker -> null |
| `add/remove <ticker> to/from` | one watchlist change |
| contains `risk` | concentration analysis |
| otherwise | analysis quoting the `Cash:` system line |

## Deviations from Plan
- Worktree base reset to 80dab63 at start (branch check).
- Added `# noqa: N818` on `LLMUnavailable` (name mandated by plan) and on the test `Timeout` fake.
- Tasks implemented with tests written together with code; tests all green on first full run apart from lint.

## Known Stubs
None.

## Self-Check: PASSED
