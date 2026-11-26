# FinAlly — AI Trading Workstation

## What This Is

FinAlly (Finance Ally) is a visually stunning, single-container AI trading workstation: it streams live (simulated or real) market data, lets the user trade a $10,000 simulated portfolio with instant market orders, and includes an LLM chat copilot that analyzes positions and executes trades and watchlist changes through natural language. It looks and feels like a modern Bloomberg terminal with an AI copilot. It is the capstone project for an agentic AI coding course, built entirely by coding agents, and is demoed by running one Docker command and opening `http://localhost:8000`.

## Core Value

**The live terminal feel: prices stream smoothly at ~500ms ticks with green/red flashes, progressively-filling sparklines, and a live-updating header — no jank.** If everything else is rough, the streaming terminal must look and feel alive and professional.

## Requirements

### Validated

- ✓ Market data subsystem: `MarketDataSource` ABC with GBM simulator (correlated moves, shock events, seeded RNG) and Massive (Polygon.io) REST poller, selected by `MASSIVE_API_KEY` — existing (`backend/app/market/`, PR #7)
- ✓ Thread-safe in-memory `PriceCache` with version counter, previous price, and daily reference price (`day_change`, `day_change_percent`) — existing
- ✓ SSE endpoint factory `create_stream_router()` for `GET /api/stream/prices` (named `prices` events, `id:` lines, `retry: 1000`, 15s `: ping` heartbeat) — existing (not yet mounted in an app)
- ✓ `normalize_ticker()` shared ticker validation — existing
- ✓ 155 backend unit tests for market data, 99% coverage — existing
- ✓ SQLite persistence at `db/finally.db`: lazy init + seed of default user ($10,000) and 10 tickers only on a fresh DB; data persists across server restarts — Phase 1 (in-container persistence deferred to Phase 4)
- ✓ Batched `PriceCache.update_many()` (one version bump per simulator step / Massive poll) — Phase 1
- ✓ FastAPI app shell on port 8000 serving `/api/*`, `/api/stream/prices` SSE and the static Next.js export; JSON 404 for unknown `/api` paths; graceful shutdown with open SSE clients (`--timeout-graceful-shutdown 3`) — Phase 1
- ✓ Health endpoint `GET /api/health` — Phase 1
- ✓ Watchlist CRUD (GET/POST/DELETE) kept in sync with the market source; tracked tickers = watchlist ∪ held positions; pending state for unpriced tickers — Phase 1
- ✓ Live streaming terminal UI: dark terminal grid, price-cell flash, daily change %, SVG sparklines, connection indicator, main chart (Lightweight Charts v5), header cash/total value, add/remove watchlist — Phase 1
- ✓ Portfolio: market-order trades (buy/sell, fractional, cash/share validation, sub-cent trades rejected, rounding against the user), positions with avg cost, unrealized P&L, total value; buying an off-watchlist ticker tracks and prices it — Phase 2
- ✓ Portfolio snapshots at startup, every 30s and after each trade (unpriced holdings at avg cost); `GET /api/portfolio/history` — Phase 2
- ✓ Trade bar, live positions table, squarified heatmap and P&L chart from the $10,000 baseline — Phase 2
- ✓ LLM chat: LiteLLM → OpenAI `openai/gpt-4.1-mini` with structured output `{message, trades, watchlist_changes}`, auto-execution through the trade/watchlist services with validation errors reported inline, history in `chat_messages`; `LLM_MOCK=true` deterministic mock — Phase 3
- ✓ Docked/collapsible AI chat panel (light markdown, inline action rows, suggestion chips, history restore, terminal refresh after actions); hidden tabs release their SSE connection so many-tab use stays LIVE — Phase 3

- ✓ Single-container packaging: multi-stage Dockerfile (Node 22 → Python 3.12 + uv) with self-hosted fonts, HEALTHCHECK, `finally-data` volume persistence, optional `docker-compose.yml`; `.env.example` documents the three variables — Phase 4
- ✓ Idempotent macOS/Linux start/stop scripts (build-if-missing or `--build`, replace container, health wait, browser open, missing-`.env` bootstrap, fail-fast on no Docker / busy port) — Phase 4
- ✓ Playwright E2E suite (7 tests: fresh start, watchlist, buy/sell, heatmap + P&L chart, mocked chat trade inline, SSE reconnect via TCP proxy) run by `test/docker-compose.test.yml` with `LLM_MOCK=true`, blank keys, tmpfs DB — Phase 4

### Active

- [ ] Windows PowerShell start/stop scripts verified on a real Windows machine (OPS-04, carried over from v1.0 as a known gap: scripts exist and pass pwsh 7 container parse/branch checks; Windows PowerShell 5.1 never run — tracked in `04-HUMAN-UAT.md`)
- [ ] v1.0 tech debt (from `milestones/v1.0-MILESTONE-AUDIT.md`): E2E assertion for the red OFFLINE state, non-root container user, cap on the main-chart series length, flaky `test_run_invokes_maintenance_under_lock`
- [ ] Candidate v2 items (from v1.0 REQUIREMENTS): POL-01..06 terminal polish (ticker click prefills trade bar, shock-event flash, seeded day-change baseline, keyboard shortcuts, SIM/LIVE badge, quick-quantity buttons), AI-01 LLM self-correction after a failed trade, DEP-01 cloud deployment with a shared-token guard

### Out of Scope

- Authentication / multi-user — single-user by design; `user_id="default"` keeps the door open
- Limit orders, order book, partial fills, fees — market orders only keeps portfolio math simple
- WebSockets — SSE is sufficient for one-way push
- Token-by-token chat streaming — gpt-4.1-mini is fast enough; a loading indicator suffices
- Trade confirmation dialogs — deliberate: fake money, fluid agentic demo
- Cloud deployment (App Runner/Render, Terraform) — stretch goal, not part of this milestone (would need a shared-token guard)
- Postgres / separate DB server — SQLite is self-contained and zero-config

## Context

- **Current state (v1.0 shipped 2026-11-26):** Full PLAN.md spec built in 4 phases / 42 plans over 3 days. ~9.7k LOC Python (`backend/app/{market,db,api,services,llm}` + tests) and ~4.6k LOC TypeScript (`frontend/` Next.js static export + `test/e2e`). 538 backend tests, 269 frontend tests, 7 Playwright E2E tests. One Docker command (`scripts/start_mac.sh` or `docker run ... finally`) serves everything on port 8000.
- **Known issues at v1.0 close:** OPS-04 unverified on real Windows; container runs as root; E2E does not assert the OFFLINE indicator state; a failed buy under Massive can leave a ticker tracked for up to 120s; one timing-flaky snapshot test.
- **Codebase map:** `.planning/codebase/` (ARCHITECTURE, STACK, CONVENTIONS, CONCERNS, TESTING, STRUCTURE, INTEGRATIONS).
- **Spec contract:** `planning/PLAN.md` is the locked contract. Market data details: `planning/MARKET_DATA_SUMMARY.md`, `planning/MARKET_DATA_DESIGN.md` (includes guidance on how watchlist/trade/portfolio routes should use the market layer).
- **Market layer contracts to honor:** read prices only from `PriceCache` (never the source); always call `normalize_ticker()` on user/LLM tickers; use router factories, not module-level routers; one `PriceCache` instance created by the app; client must use `EventSource.addEventListener("prices", ...)` (named events, not `onmessage`).
- **Backend conventions:** uv project, Python 3.12, ruff (`E,F,I,N,W`, line length 100), pytest + pytest-asyncio auto mode, tests in `backend/tests/` mirroring `app/`.
- **Demo context:** The live demo uses a real `OPENAI_API_KEY` in `.env`; `LLM_MOCK` is for tests/CI only. Success = course demo ready: one Docker command, impressive streaming terminal, trades, and AI executing trades via chat.
- **Agents coordinate via files** in `planning/` and `.planning/`.

## Constraints

- **Tech stack**: FastAPI + uv (Python 3.12), Next.js TypeScript static export (`output: 'export'`), Tailwind, SQLite, SSE, LiteLLM → OpenAI (`gpt-4.1-mini`) — locked by PLAN.md
- **Deployment**: Single Docker container, single port 8000, same-origin `/api/*` (no CORS) — students run one command
- **Persistence**: SQLite file at `db/finally.db`, volume-mounted (`finally-data:/app/db`)
- **LLM**: model `openai/gpt-4.1-mini` via LiteLLM with OPENAI_API_KEY, structured outputs, via the cerebras-inference skill
- **Visual design**: dark theme (`#0d1117`/`#1a1a2e`, no pure black), accent yellow `#ecad0a`, blue primary `#209dd7`, purple secondary `#753991` for submit buttons; desktop-first, functional on tablet
- **Charts**: canvas-based library preferred (Lightweight Charts or Recharts) for performance
- **Performance**: UI must stay smooth under ~500ms SSE ticks for all watched tickers (core value)
- **Security**: No auth — localhost use only

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Build the full PLAN.md spec in v1 (incl. E2E + Windows scripts) | User wants the complete capstone deliverable | ✓ Good — shipped v1.0 (Windows scripts unverified on real Windows) |
| PLAN.md is the locked contract; agents fill details within it | Avoid scope drift; spec is already detailed | ✓ Good — 6 small, recorded deviations only |
| "Done" = course demo ready (not production hardening or cloud) | Demo is the goal; cloud deploy is a stretch goal | ✓ Good — kept scope tight; DEP-01 deferred |
| Core value = smooth live price streaming / terminal feel | User priority when trade-offs arise | ✓ Good — batched cache, external store, per-row selectors |
| Real OpenAI key for demo; LLM_MOCK only for tests | Real AI behaviour is the demo; mock keeps tests deterministic | ✓ Good — live round trip verified (03-15); E2E uses mock |
| Switch LLM to OpenAI gpt-4.1-mini (2026-11-25) | User decision; removes OpenRouter dependency | ✓ Good — strict structured output 100% valid in live spike |
| Reuse existing market data layer as-is | Complete, 155 tests, 99% coverage | ✓ Good |
| Vertical MVP phases (each ships backend + frontend) | Working app from Phase 1; core value first | ✓ Good |
| Tracked tickers = watchlist ∪ held positions | Held-but-unwatched tickers stay priced | ✓ Good |
| Shared asyncio.Lock + one TradeService for manual and AI trades | One validation path; no races between chat and trade bar | ✓ Good |
| Rounding against the user, $0.01 minimum trade value | Closed a free-shares hole (CR-01) | ✓ Good |
| Node 22 build stage (PLAN.md says Node 20) | Vitest requires Node 22 | ✓ Good |
| Docker build deferred from Phase 1 to Phase 4 | Network failures blocked builds | ⚠️ Revisit — worked, but left Phase 1 verification open until Phase 4 |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd:complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-11-26 after v1.0 milestone*
