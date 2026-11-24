---
status: partial
phase: 01-live-streaming-terminal
source: [01-VERIFICATION.md]
started: 2026-11-24T13:05:00Z
updated: 2026-11-24T13:05:00Z
---

## Current Test

[awaiting human testing]

## Tests

### 1. Docker deferral acceptable for Phase 1 sign-off
expected: Explicit acceptance (override) of the deferral to Phase 4 (OPS-01), OR a one-time `docker build -t finally:skeleton .` + `docker run --rm -p 8000:8000 -v finally-skel-test:/app/db finally:skeleton`, then `curl localhost:8000/api/health` returns ok and a watchlist add survives `docker restart`. Blocked previously by Docker Desktop VM network timeouts (5 build attempts).
result: [pending]

### 2. Connection dot turns red when the server is stopped (WR-04)
expected: With the page open, stop uvicorn and watch the dot for 10+ seconds — it goes red "OFFLINE" (not stuck on yellow "RECONNECTING"), and returns to green "LIVE" without a flash storm when the server restarts. Code reading suggests a refused connection keeps EventSource in CONNECTING, so the dot may stay yellow forever.
result: [pending]

## Summary

total: 2
passed: 0
issues: 0
pending: 2
skipped: 0
blocked: 0

## Gaps
