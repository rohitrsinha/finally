---
phase: 01-live-streaming-terminal
plan: 02
subsystem: market-data
tags: [price-cache, sse, simulator, massive, tdd]
requires: []
provides:
  - "PriceCache.update_many: atomic batched write, one version bump per call"
affects: [sse-streaming]
key-files:
  modified:
    - backend/app/market/cache.py
    - backend/app/market/simulator.py
    - backend/app/market/massive_client.py
    - backend/tests/market/test_cache.py
    - backend/tests/market/test_simulator_source.py
    - backend/tests/market/test_massive.py
    - backend/README.md
    - backend/CLAUDE.md
requirements-completed: [FND-02]
completed: 2026-11-24
---

# Phase 1 Plan 02: Batched PriceCache Writes Summary

`PriceCache.update_many()` writes a whole simulator step or Massive poll under one lock with a single version bump, so each SSE frame is one consistent step (FND-02).

## Commits
- d156406 test: failing update_many tests (RED)
- 800622f feat: PriceCache.update_many (GREEN)
- eb5dc35 test: failing simulator/Massive batching tests (RED)
- 0e4cdd4 feat: simulator seeding, `_apply_step()`, and Massive `_poll_once` use update_many; docs updated

## Results
- `update()` untouched (diff of cache.py is additions only). Market suite: 165 tests pass (155 original + 10 new); ruff clean.
- `add_ticker` still uses single `update()` as planned.

## Deviations from Plan
- The plan's acceptance check `grep -c "self._version += 1"` expects 2; the actual count is 3 because `remove()` also bumps the version (pre-existing). Intent (update() unchanged) is met.
- The thread-safety test's writer uses try/finally to set the done event, so a writer failure cannot hang the reader thread.
- Worktree base was reset to 1064a5d per the startup check.

## Known Stubs
None.

## Self-Check: PASSED
