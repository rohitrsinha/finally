# Phase 4: Packaging & E2E - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md. This log preserves the alternatives considered.

**Date:** 2026-11-25
**Phase:** 04-packaging-e2e
**Areas discussed:** Start script behavior

Areas offered but not selected: E2E state & isolation, SSE reconnection test, and E2E run surface. These were left to Claude's discretion.

---

## Start script behavior

### When should the start script build the image?

| Option | Description | Selected |
|--------|-------------|----------|
| If missing or --build | Matches PLAN.md wording. Fast repeat starts. Pass --build after pulling new code | ✓ |
| Always rebuild | Docker cache makes no-change rebuilds quick. Never runs stale code | |
| Rebuild when source changed | Hash frontend/ and backend/. More script logic to keep identical on Mac and Windows | |

### What should the script do before handing back?

| Option | Description | Selected |
|--------|-------------|----------|
| Wait for health, then open browser | Poll /api/health (~60s), print the URL, open the browser | ✓ |
| Wait for health, print URL only | Same wait, no browser launch | |
| Print URL immediately | No wait. The first load may fail during boot | |

### What if .env is missing?

| Option | Description | Selected |
|--------|-------------|----------|
| Copy .env.example and continue | Warn that chat needs OPENAI_API_KEY. Prices and trading still work | ✓ |
| Fail with instructions | Stricter. Nothing runs without setup | |
| Run with LLM_MOCK=true | Offline demo. The mock replies could confuse a real user | |

### What if the container is already running?

| Option | Description | Selected |
|--------|-------------|----------|
| Leave it running, print URL | Harmless re-run. --build replaces | |
| Always replace the container | Stop, remove, then run new every time. Picks up .env changes. Volume kept | ✓ |
| You decide | Planner's choice, as long as it's idempotent | |

**User's choice:** Always replace the container. This differs from the recommended option.

---

## Claude's Discretion

- E2E state and isolation: fresh throwaway DB per run, never the `finally-data` volume or `db/finally.db`. Pinning SIMULATOR_SEED is recommended.
- SSE reconnection test approach. Passing means the indicator leaves connected, returns, and prices resume.
- E2E run surface: compose with the official Playwright image, Chromium only, traces and screenshots kept on failure.
- Test env must force LLM_MOCK=true and pass no real API keys.
- Dockerfile hardening (HEALTHCHECK, non-root), stop script details, and Docker-down or port-in-use handling.

## Deferred Ideas

None. Cloud deployment (`deploy/` Terraform) remains a PLAN.md stretch goal outside this phase.
