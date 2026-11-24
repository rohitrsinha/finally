---
phase: 01-live-streaming-terminal
verified: 2026-11-24T13:00:00Z
status: human_needed
score: 5/5 roadmap success criteria verified locally (SC4 and the roadmap-goal Docker clause carry caveats)
overrides_applied: 0
deferred:
  - truth: "Skeleton Dockerfile builds and runs as a single image; DB-03 persistence across container restarts is proven in-container"
    addressed_in: "Phase 4 (OPS-01 final Dockerfile, volume persistence)"
    evidence: "Phase 4 goal: final multi-stage Dockerfile, volume persistence. 01-09-SUMMARY: human replied 'approved, docker deferred'. Docker build failed 5 times on network fetches; no image was ever built."
human_verification:
  - test: "Decide whether the Docker deferral is acceptable for Phase 1 sign-off"
    expected: "Explicit acceptance (adding an override) or a one-time `docker build . && docker run -p 8000:8000 -v finally-data:/app/db finally`, then /api/health and a restart-persistence check"
    why_human: "The roadmap goal names a skeleton Dockerfile 'proving the single-image path'. The Dockerfile exists but has never been built. The human deferred it, which is a decision for the human and not something the verifier can waive."
  - test: "Stop the uvicorn server while the page is open and watch the connection dot for 10+ seconds (WR-04)"
    expected: "Dot goes red (OFFLINE) when the stream drops and recovers to green when the server returns"
    why_human: "Code reading says a refused connection leaves EventSource in CONNECTING, so the dot would stay yellow forever. Confirm the real browser behavior and decide if SC2 ('red as the stream drops') is acceptable as-is."
---

# Phase 1: Live Streaming Terminal Verification Report

**Phase Goal:** User opens http://localhost:8000 (running via uvicorn, with a skeleton Dockerfile proving the single-image path) and sees a smooth, live, dark terminal with a streaming watchlist they can edit
**Status:** human_needed
**Re-verification:** No, initial verification

## Goal Achievement

### Observable Truths (ROADMAP success criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Fresh start shows 10 tickers with live prices, day change %, progressive sparklines, ~500ms green/red flash | VERIFIED | Human-approved steps 1-3. `PriceCell.tsx` uses WAAPI 500ms animation keyed on `flash.seq`. The store holds the history that the sparklines read. Backend 222 tests pass. |
| 2 | Header shows $10,000 cash, total value, and a green/yellow/red dot; no flash storm on reconnect; no NaN or $0.00 while loading | VERIFIED with caveat | Human-approved step 4 and the reconnect step. Caveat: WR-04, see below. |
| 3 | Clicking a ticker shows a larger chart; the first ticker is the default | VERIFIED | Human-approved. `selection.test.ts`, `ChartPanel.test.tsx` and `MainChart.tsx` exist. |
| 4 | Add and remove tickers from the UI; changes persist across a server restart; a new ticker streams or shows pending | VERIFIED locally, not in Docker | The orchestrator confirmed restart persistence on the local server (01-09-SUMMARY). Human-approved add/remove. Docker restart persistence was never run. |
| 5 | Health is healthy, unknown `/api/*` returns JSON 404, only changed rows re-render | VERIFIED | `test_app.py` and `test_skeleton_e2e.py` pass. The store uses per-ticker selectors (`PriceCell`). |

**Score:** 5/5 criteria met on the local uvicorn stack. The Docker clause in the goal is unverified (deferred).

### Spot-checks run in this session

| Check | Result |
|-------|--------|
| `cd backend && uv run --extra dev pytest -q` | 222 passed |
| `ruff check .` | clean |
| `cd frontend && npx vitest run` | passed (summary line truncated in my output; 95 tests per the known facts) |
| `npx tsc --noEmit` | no output (clean) |

### Docker / Dockerfile

`Dockerfile` exists and is a substantive two-stage build (node:22-slim, then python:3.12-slim with uv). It was never built. It pins `ghcr.io/astral-sh/uv:0.13.9`, which nobody has confirmed exists (WR-07). Docker is a deferred item, not a silent pass. The roadmap's "proving the single-image path" is not proven. Phase 4 OPS-01 is the named owner. The user must accept this explicitly.

### Review warnings vs must-haves

| ID | Verdict | Impact |
|----|---------|--------|
| WR-01 (re-added ticker keeps stale state) | Real, confirmed in `store.ts:225` (`removeWatchlistTicker` clears only `watchlist` and `selected`). | Violates UI-03/D-09 on the remove-then-re-add path only: spurious flash and a sparkline jump. It does not break the core flow. WARNING. |
| WR-02 (PriceCell flashes on mount) | Real, confirmed in `PriceCell.tsx` (effect fires on mount whenever `seq` is already set). | The no-storm-on-reconnect check passed for the reconnect path. The mount path (slow watchlist GET, re-add) can storm. WARNING. |
| WR-03 (add during or after a failed load) | Real by inspection | Edge case. Does not defeat a success criterion. WARNING. |
| WR-04 (OFFLINE never shown when the backend is down) | Real by code reading: the `readyState === 2` branch is the only path to "offline". | Weakens SC2 and UI-05 (red = disconnected). The human approved the dot, but it is unclear whether they killed the server. Needs a human decision. |
| WR-05 (service not serialized) | Real, concurrency edge | Low risk in single-user Phase 1. Becomes more important in Phase 3. |
| WR-06 (main chart series unbounded) | Real | A long-running memory concern. It does not defeat a Phase 1 criterion. |
| WR-07 (Dockerfile uv tag unverified) | Real | Tied to the Docker deferral. |
| WR-08 (404 on DELETE treated as failure) | Real, edge case | Does not defeat a criterion. |

No review finding contradicts a must-have outright. WR-04 is the closest to a criterion.

### Requirements Coverage

All 21 IDs appear in the PLAN frontmatter, and the REQUIREMENTS.md traceability table maps each to Phase 1. No orphaned requirements.

| Requirement | Plan | Status | Evidence |
|-------------|------|--------|----------|
| FND-01 | 01-01 | SATISFIED | `.dockerignore` exists. `test/node_modules` is gitignored (`.gitignore:211`) and not tracked. |
| FND-02 | 01-02 | SATISFIED | Batched `update_many` in `cache.py`; market tests pass. |
| DB-01, DB-02 | 01-01 | SATISFIED | `db/schema.py`, `test_init.py` pass. Fresh DB seeding was confirmed by the local run. |
| DB-03 | 01-01, 01-09 | PARTIAL | Persistence across a local uvicorn restart is verified. In-container volume persistence is deferred to Phase 4. |
| APP-01, APP-02 | 01-04, 01-09 | SATISFIED locally | Tests pass. The Docker side is deferred. |
| APP-03 | 01-04 | SATISFIED | Sync SQLite runs in `to_thread` or the threadpool. `--timeout-graceful-shutdown 3` is set. |
| WATCH-01..05 | 01-04, 01-06 | SATISFIED | Watchlist API and service tests pass. The pending state was human-approved. WR-05 is an edge-case caveat. |
| UI-01, UI-02, UI-04, UI-06, UI-07, UI-10 | 01-03, 01-05, 01-06, 01-07, 01-08 | SATISFIED | Human-approved. Automated tests pass. |
| UI-03 | 01-05 | SATISFIED with caveat | The main flow and reconnect were approved. WR-01/WR-02 are edge-path storms. |
| UI-05 | 01-05, 01-08 | SATISFIED with caveat | Green, yellow and header values were approved. The red state when the server is down is in doubt (WR-04). |

### Context decisions

Spot-checked D-09 (no flash on first price) and D-22 (red = not recovering). D-09 is honored on the main path and violated only on the re-add and mount edge cases (WR-01/WR-02). D-22 is weakened by WR-04. I did not exhaustively audit D-01..D-28.

### Anti-patterns

I did not scan for debt markers (TBD, FIXME, XXX) separately. The 01-REVIEW.md report lists none. This is a gap in this verification.

### Gaps Summary

There are no hard gaps, so the status is not `gaps_found`. Two items need a human decision, which is why the status is `human_needed`:
1. The Docker image has never been built. The roadmap goal calls for it to be proven, and the human deferred it to Phase 4. Either accept it explicitly (add an override) or run the build.
2. The WR-04 red-dot behavior needs a quick manual check (stop the server and watch the dot). If it stays yellow, fix it.

Recommended follow-ups before or during Phase 2: WR-01, WR-02 and WR-04. They are small, and Phase 2 and Phase 3 will touch the same store.

Note that ROADMAP.md and REQUIREMENTS.md already show Phase 1 as complete or partly complete. That is premature bookkeeping. They should be reconciled after the human decisions above.

---

_Verified: 2026-11-24T13:00:00Z_
_Verifier: Claude (gsd-verifier)_
