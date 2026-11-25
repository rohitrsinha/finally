---
phase: 03-ai-chat-copilot
plan: 15
subsystem: llm
tags: [llm, openai, gpt-4.1-mini, structured-output, spike, live-verification]
requires:
  - phase: 03-ai-chat-copilot
    provides: "03-14 chat UI and backend chat flow"
provides:
  - "Live spike evidence that response_format=on yields 100% strict-valid structured output"
  - "Confirmed LLM_USE_RESPONSE_FORMAT default (true)"
  - "Human-approved live chat round trip with real gpt-4.1-mini (success criterion 5)"
affects: [03-ai-chat-copilot]
tech-stack:
  added: []
  patterns: []
key-files:
  created: []
  modified: []
key-decisions:
  - "LLM_USE_RESPONSE_FORMAT default stays true (spike variant A strict-valid 100% >= 95%)"
requirements-completed: [CHAT-02]
duration: n/a (human-gated)
completed: 2026-11-25
---

# Phase 3 Plan 15: Live Structured-Output Spike and Real Chat Round Trip Summary

Live spike with a real OpenAI key confirmed `response_format` on gives 100% strict-schema-valid output from gpt-4.1-mini, so defaults stay unchanged; the human then approved a full live chat round trip.

## Task 1: Spike results (run by orchestrator with user approval)

| | Variant A (response_format on) | Variant B (response_format off) |
|---|---|---|
| Calls | 20 | 20 |
| Errors | none | none |
| Empty content | 0% | 0% |
| Strict-schema-valid | 100% | 100% |
| Fallback-parse-recovered | 0% | 0% |
| Tolerant (message present) | 100% | 100% |
| Latency p50 / p95 | 0.88s / 3.65s | 0.78s / 1.73s |
| finish_reason | stop: 20 | stop: 20 |
| Total wall | 21.3s | 17.0s |

Bait cases:
- null-ticker-bait: A returned an AAPL buy of 10; B returned an NVDA buy of 10.
- invalid-ticker-bait: A returned empty trades/watchlist_changes; B proposed adding the 15-character ticker "123456789012345", which `normalize_ticker` rejects at the boundary.

## Task 2: Decision

Variant A strict-valid 100% >= 95%, so `LLM_USE_RESPONSE_FORMAT` default stays `true`. This matches `backend/app/llm/client.py` and `.env.example`; no code change, no commit. p95 3.65s is far under the 15s risk threshold versus the 25s timeout, so no timeout change. Verify passed: `pytest tests/llm` 80 passed, ruff clean, `.env` git-ignored and untracked.

## Task 3: Live round trip

Human response: "approved" ("I tested and everything looks good"). All 7 steps (analyze, buy, insufficient-cash failure, watchlist add, multi-step confirm flow, log hygiene) passed with real gpt-4.1-mini. Success criterion 5 verified.

## Deviations from Plan

**1. [Rule 3 - Blocking] Misspelled env var** - The user's `.env` had `OPANAI_API_KEY`; the orchestrator renamed it to `OPENAI_API_KEY` (value untouched) so the spike could read it. Not a code change; `.env` is gitignored and not committed.

Otherwise the plan executed as written.

## Open items (out of scope)

The separate UAT-1/UAT-2 dock issues from plan 03-14 remain OPEN and are not addressed by this plan.

## Threat Flags

None. T-03-46 mitigated: key only in gitignored `.env`, never printed or committed.

## Self-Check: PASSED
