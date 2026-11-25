# Phase 4: Packaging & E2E - Context

**Gathered:** 2026-11-25
**Status:** Ready for planning

<domain>
## Phase Boundary

Package the finished app (Phases 1-3) as a single Docker image on port 8000 with idempotent start/stop scripts for macOS/Linux and Windows PowerShell, keep data on the `finally-data` volume across restarts, and verify the full user flow with a Playwright E2E suite run through `test/docker-compose.test.yml` with `LLM_MOCK=true`.

Requirements: OPS-01, OPS-02, OPS-03, OPS-04, OPS-05, TEST-03. No new app features.

</domain>

<decisions>
## Implementation Decisions

### Start script behavior (`scripts/start_mac.sh`, `scripts/start_windows.ps1`)
- **D-01:** Build the image only when it does not exist yet or when `--build` is passed (`-Build` or equivalent on PowerShell). No source-change detection, and no rebuild on every start.
- **D-02:** Every start replaces the container: stop and remove any existing `finally` container, then run a new one. Re-running is always safe and always picks up `.env` changes. The `finally-data` volume is never removed or recreated by start.
- **D-03:** After `docker run`, poll `GET /api/health` until it is healthy, with a timeout of about 60s. Then print `http://localhost:8000` and open the default browser (`open` on macOS, `xdg-open` on Linux when available, `Start-Process` on Windows). On timeout, print a failure message with a hint to check `docker logs finally`, and exit non-zero.
- **D-04:** If `.env` is missing at the project root, copy `.env.example` to `.env`, then warn that AI chat needs a real `OPENAI_API_KEY`, and continue. The app still runs: simulator prices and trading work, and chat shows its not-configured copy because Phase 3 treats the placeholder key as unconfigured.
- **D-05:** The Mac and Windows scripts behave the same: same flags, same messages, same order of steps.

### Claude's Discretion
These areas were offered but not selected for discussion. The planner decides, within these guardrails:
- **E2E state and isolation:** Each run starts on a fresh, throwaway DB (an ephemeral volume or a scratch `DB_PATH` in the test compose). It must never use the `finally-data` volume or `db/finally.db`. Pinning `SIMULATOR_SEED` is recommended. Tests may share state in a fixed order or reset between tests, whichever stays deterministic. A test-only reset endpoint is allowed only if it is unreachable in the normal image (env-gated).
- **SSE reconnection test:** Choose the approach (container restart, blocking the route in Playwright, or browser offline mode). Passing means `connection-indicator` leaves the connected state, then returns to connected, and prices update again.
- **E2E run surface:** `docker-compose.test.yml` in `test/` runs the app container plus a Playwright container (official Playwright image), so no browser dependencies go into the production image. Chromium only is fine. Keep traces and screenshots on failure. Running against a locally started app is optional.
- **Test environment secrets:** The test compose forces `LLM_MOCK=true` and must not pass a real `OPENAI_API_KEY` or `MASSIVE_API_KEY` to the app container. This follows the 03-SECURITY.md warning about stale key stripping in Phase 3 smoke scripts.
- **Dockerfile finalization:** Build on the existing skeleton. Whether to add a `HEALTHCHECK`, run as non-root, fix the `.dockerignore` and tune layer caching is the planner's call, as long as the PLAN.md `docker run` command works unchanged.
- **Stop scripts:** Stop and remove the `finally` container if it exists, never remove the volume, succeed when nothing is running, and print a short confirmation.
- **Edge cases not discussed:** Docker not installed or not running, and port 8000 already in use. Fail fast with a clear message.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Product contract
- `planning/PLAN.md` §5 (env vars), §11 (Docker and deployment, start/stop scripts), §12 (E2E strategy and key scenarios). This is the locked spec.
- `.planning/REQUIREMENTS.md`: OPS-01..05 and TEST-03, plus "Recorded Deviations from PLAN.md". Node 22 build stage, OpenAI `gpt-4.1-mini` with `OPENAI_API_KEY`, and the `/api/chat/history` endpoint.
- `.planning/ROADMAP.md` "Phase 4: Packaging & E2E": goal and the 3 success criteria. Note that the Phase 3 line there still says "gpt-oss-120b", which is stale. The provider is OpenAI.

### Prior-phase decisions that constrain this phase
- `.planning/phases/01-live-streaming-terminal/01-CONTEXT.md` D-27: stable `data-testid` hooks for E2E.
- `.planning/phases/03-ai-chat-copilot/03-CONTEXT.md`: mock LLM script (CHAT-08) gives stable E2E hooks.
- `.planning/phases/03-ai-chat-copilot/03-SECURITY.md` Notes: test and smoke environments must strip `OPENAI_API_KEY`.

### Existing packaging
- `Dockerfile`: Phase 1 skeleton, to be finalized here.
- `.dockerignore`, `.env.example`

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `Dockerfile` (skeleton): node:22-slim build stage (`npm ci && npm run build`, so `frontend/out`) and python:3.12-slim with `uv` 0.13.9. It runs `uv sync --frozen --no-dev --no-install-project` and sets `DB_PATH=/app/db/finally.db` and `STATIC_DIR=/app/static`. The CMD is `uvicorn app.main:create_app --factory` on 0.0.0.0:8000. Phase 1 deferred verifying the Docker build, and OPS-01 closes that.
- `.env.example`: already documents `OPENAI_API_KEY`, `MASSIVE_API_KEY` and `LLM_MOCK`, plus optional tuning (`SIMULATOR_SEED` and others). OPS-05 is mostly a verify step.
- `GET /api/health` (`backend/app/api/health.py`, mounted in `backend/app/main.py`): readiness probe target for the start scripts and the compose healthcheck.
- Mock LLM `backend/app/llm/mock.py` (`LLM_MOCK=true`) responds to these keyword triggers:
  - `buy|sell <qty> <TICKER>` executes a trade.
  - `add|remove <TICKER> to|from` changes the watchlist.
  - `mock:error` returns the failure path.
  - `mock:chain` runs a dependent chain that is confirmed with "yes".
- `data-testid` hooks across the UI:
  - Watchlist: `watchlist-row-{T}`, `watchlist-remove-{T}`, `watchlist-add-input` and `watchlist-add-button`.
  - Trade bar: `trade-ticker-input`, `trade-quantity-input`, `trade-buy-button`, `trade-sell-button`, `trade-success` and `trade-error`.
  - Positions: `position-row-{T}` and `position-qty-{T}`.
  - Portfolio charts: `heatmap`, `heatmap-tile-{T}`, `pnl-chart`.
  - Chat: `chat-input`, `chat-send`, `chat-message`, `chat-action`.
  - Header: `connection-indicator` (status is a data attribute) and `data-source-badge`.
- `test/node_modules` already has `playwright`, `playwright-core` and `typescript` installed, but there is no `package.json` or spec yet.

### Established Patterns
- Market data falls back to the simulator when `MASSIVE_API_KEY` is empty or rejected, so the test compose should leave it empty.
- `SIMULATOR_SEED` gives deterministic prices. `SIMULATOR_INTERVAL` can be tuned.
- DB is lazily initialized and seeded on first start, so a fresh volume gives 10 default tickers and $10k cash.

### Integration Points
- New files: `scripts/start_mac.sh`, `scripts/stop_mac.sh`, `scripts/start_windows.ps1`, `scripts/stop_windows.ps1`, optional `docker-compose.yml` at the root, `test/docker-compose.test.yml`, `test/package.json`, `test/playwright.config.ts`, and specs under `test/`.
- `.dockerignore` already excludes `test/`, `db/`, `.env` and `.planning`. Keep the production image free of Playwright.
- `db/` exists at the root and holds a developer `finally.db`. E2E must not touch it.

</code_context>

<specifics>
## Specific Ideas

- The start script should feel like a single action: run it, wait briefly, and the browser opens on a working terminal. The user should never land on a "connection refused" page.
- Replacing the container on every start is preferred over detecting a running one. It's simpler, and `.env` edits always take effect.

</specifics>

<deferred>
## Deferred Ideas

None. The discussion stayed within phase scope. Cloud deployment (Terraform for App Runner in `deploy/`) is a stretch goal in PLAN.md §11 and is not part of this phase.

</deferred>

---

*Phase: 04-packaging-e2e*
*Context gathered: 2026-11-25*
