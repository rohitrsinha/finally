# Milestones

## v1.0 MVP (Shipped: 2026-11-26)

**Delivered:** A single-container AI trading workstation: a live streaming terminal, market-order trading with portfolio visuals, and an OpenAI-backed chat copilot that executes trades. It launches with one Docker command and is verified by a Playwright E2E suite.

**Phases completed:** 4 phases (1-4), 42 plans
**Timeline:** 3 days (2026-11-24 → 2026-11-26), 253 commits
**Code:** ~9.7k LOC Python (backend app + tests), ~4.6k LOC TypeScript (frontend + E2E)
**Git range:** `1a8fcd6` (chore(01-01)) → `691e007` (docs(04))
**Audit:** tech_debt, 52/53 requirements satisfied (see `milestones/v1.0-MILESTONE-AUDIT.md`)

**Key accomplishments:**

- Live streaming terminal: batched `PriceCache` versioning feeds one SSE connection into an external store. Prices flash for 500ms, sparklines fill progressively, the main chart uses Lightweight Charts, and the connection indicator goes live → reconnecting → offline.
- SQLite persistence with lazy init/seed and a watchlist kept in sync with the market source. Tracked tickers are watchlist ∪ held positions, and orphaned tickers are swept out.
- Trading and portfolio: instant market orders under BEGIN IMMEDIATE. Rounding goes against the user, and trades under $0.01 are rejected. Snapshots are taken at startup, every 30s and after each trade. The UI has a squarified heatmap, a P&L chart and a live positions table.
- AI copilot: LiteLLM → OpenAI `gpt-4.1-mini` with a strict structured-output schema. Actions auto-execute through the same trade and watchlist services as manual trades. Malformed output degrades gracefully, `LLM_MOCK` is deterministic, and the docked chat panel has inline action rows and suggestion chips.
- Packaging: a multi-stage Dockerfile (Node 22 → Python 3.12 + uv) with HEALTHCHECK and a `finally-data` volume. Start/stop scripts are idempotent, and a Playwright suite (7 tests) runs in an isolated `docker-compose.test.yml`.
- Test depth: 538 backend tests, 269 frontend tests, and a 7/7 E2E run on a fresh build.

### Known Gaps

- **OPS-04**: `scripts/start_windows.ps1` / `stop_windows.ps1` have not been verified on real Windows (PowerShell 5.1 + Docker Desktop). They were only parse- and branch-checked under pwsh 7. Tracked in `04-HUMAN-UAT.md`.

Known deferred items at close: 5 (see STATE.md Deferred Items)

---
