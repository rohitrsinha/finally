# Quick 261125-k0o: Switch LLM provider from OpenRouter to OpenAI Summary

Chat client now calls `openai/gpt-4.1-mini` via LiteLLM using `OPENAI_API_KEY`. OpenRouter/Cerebras kwargs and `LLM_REQUIRE_PARAMETERS` are removed, and there is no OPENROUTER fallback.

## Commits
- 466d7a6: backend client, prompt, schema docstring, tests
- 70dcbb1: .env.example, READMEs, skill, spike
- bf880ef, c0f13e4: CLAUDE.md, planning/PLAN.md, PROJECT.md, REQUIREMENTS.md (deviation recorded), 03-15 plan

## Verification
- Backend pytest: 538 passed. Ruff: clean.
- `.env` untouched and still gitignored.

## Deviations from Plan
None. The 03-15 plan edits were applied in two commits (a first sed failed on macOS, so a leftover REQUIRE_PARAMETERS mention was fixed in a follow-up).

## Self-Check: PASSED
