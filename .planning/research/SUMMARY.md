# Project Research Summary

**Project:** FinAlly (Finance Ally) — AI Trading Workstation
**Domain:** Simulated trading terminal with LLM copilot (FastAPI + SSE + SQLite + Next.js static export, single Docker container)
**Researched:** 2026-11-23
**Confidence:** MEDIUM-HIGH

## Executive Summary

FinAlly is a single-user, single-process modular monolith. The market-data layer (simulator, Massive poller, `PriceCache`, SSE router factory) is already built and tested. The remaining work is the app shell, SQLite persistence, trade/portfolio/watchlist services, the LLM chat module, a Next.js static-export frontend, Docker packaging, and Playwright E2E. PLAN.md locks the stack and scope, so research only pins versions and fills in behavior. Experts build this as one-way layers (`api -> services -> db / PriceCache / llm`) with prices flowing only from the cache. Humans and the LLM share one trade execution path, and the frontend holds a single SSE-fed external store.

The recommended approach is to build the backend foundation first (DB, services, app assembly with the SSE router mounted). That is the riskiest logic (money math, source/watchlist sync) and everything depends on it. Then add the LLM module, starting with the mock so frontend and E2E are unblocked. Build the frontend core-value-first: one `EventSource` store, then watchlist with flash and sparklines, then the rest. Start a skeleton Docker build early and finish with E2E. The core value is smooth 500ms streaming, so every phase should be checked against "does this stall the event loop or re-render the whole tree per tick?"

The main risks are:
- **Frontend jank:** whole-tree re-renders per tick and flash animations that do not re-trigger. Use an external Zustand store with per-ticker selectors and imperative flashing.
- **Blocked event loop:** sync sqlite3 or sync `litellm.completion` called inside `async def` stalls SSE.
- **Money math:** float drift and dust positions. Quantize, use an epsilon, and write the tests first.
- **Structured output:** gpt-oss-120b via OpenRouter/Cerebras is unverified (LOW confidence). It needs an early spike with the real key.
- **Deployment glue:** static mount order, SSE shutdown hang, and the committed `test/node_modules`.

## Key Findings

### Recommended Stack

Locked by PLAN.md. Versions were verified against npm/PyPI on 2026-11-23. Details are in STACK.md.

**Core technologies:**
- FastAPI 0.165 / Uvicorn 0.54 (one worker, `lifespan`, `--factory`): REST, SSE and static serving. Re-lock from the current 0.128.7.
- stdlib `sqlite3` (WAL, `BEGIN IMMEDIATE`, behind `asyncio.to_thread`): no aiosqlite or ORM, since a sync transaction is simpler to reason about and test.
- LiteLLM 1.110.2 + Pydantic 2.14: `response_format=ChatResponse`, called with `acompletion` and a timeout. Lazy-import it so `LLM_MOCK` and tests stay fast.
- Next.js 16.4 / React 19.3 / TypeScript **~5.9.3 (not 7.x)** / Tailwind 4.3 (CSS-first `@theme`, `@tailwindcss/postcss`).
- Lightweight Charts 5.3 (v5 API: `addSeries(LineSeries)`) for the main and P&L charts. Recharts 3.11 `Treemap` only for the heatmap, with animation off. Hand-rolled SVG sparklines, not one chart instance per row.
- Zustand 5: the single price store with selectors. No SWR or TanStack Query.
- Vitest 5 + RTL + jsdom for frontend unit tests. Playwright pinned **exactly 1.65.0**, matching the `v1.65.0-jammy` image.

### Expected Features

**Must have (table stakes), all in PLAN.md:**
- Watchlist of 10 tickers with price flash, day change % and progressive sparklines
- Click-to-select main chart, defaulting to the first ticker
- Trade bar with inline errors, positions table, header with live total, cash and connection dot
- Heatmap (diverging color scale clamped around +/-5%, with empty state) and P&L chart (baseline $10,000, empty-state hint)
- Watchlist add/remove
- AI chat panel with loading indicator, history, and inline success/failure action chips
- UI refetch after trades and chat actions
- Reconnect without a flash storm
- Dark theme, no NaN or `$0.00` flashes at load

**Should have (cheap differentiators):**
- Natural-language trading and watchlist management by the AI
- Portfolio analysis in chat
- Chat suggestion chips
- Trade bar prefilled from the selected ticker
- Stronger flash for shock events
- Cross-panel ticker selection
- An immediate snapshot after each trade

**Defer:**
- Keyboard shortcuts, SIM/LIVE badge, quick-qty buttons
- LLM re-call after a failed trade
- Everything in the anti-feature list: limit orders, candlesticks and timeframes, historical backfill, news, alerts, layout editor, tool-calling loops, cloud deploy

### Architecture Approach

One process and one uvicorn worker. `create_app(config)` builds one `PriceCache` and one source, wires router factories with explicit dependencies, and mounts `StaticFiles` last, guarded by a directory-exists check. Details are in ARCHITECTURE.md.

**Major components:**
1. `app/db/`: `schema.sql`, `init_db` (create and seed in lifespan), repository functions, `tracked_tickers()`.
2. `app/services/`: `execute_trade` (one path for manual and LLM, under an `asyncio.Lock` with a single DB transaction), the pure `value_portfolio` function, snapshots, and watchlist add/remove with source sync.
3. `app/llm/`: Pydantic schema, prompt/context builder, LiteLLM call, mock responder. It never touches the DB.
4. `app/api/`: router factories (portfolio, watchlist, chat, health, stream [BUILT]), `normalize_ticker`, and status-code mapping.
5. Lifespan: init DB, then `tracked_tickers()`, `source.start`, snapshot task (try/except, stored reference), and ordered shutdown.
6. Frontend: one `EventSource` singleton feeding a Zustand store. Header total and positions P&L are computed client-side from live prices. REST is refetched only after mutations.

### Critical Pitfalls

1. **Re-render storms and a flash that does not re-trigger.** Use an external store with per-ticker selectors and a memoized row. Flash imperatively (Web Animations API or reflow), comparing against the previous rendered price rather than the server `direction`.
2. **Blocking the event loop.** Sync sqlite3 or `litellm.completion` inside `async def` freezes SSE. Use `to_thread` or `acompletion`.
3. **Float money math.** Quantize quantities, use an epsilon to close positions, leave avg cost unchanged on sells, and make the trade a `BEGIN IMMEDIATE` transaction under a lock. Write the tests first.
4. **LLM structured output.** Parse defensively, normalize every ticker, execute actions sequentially with per-action results, and write the status text server-side from real results. Never retry after execution starts. Spike with the real key.
5. **SSE and static-serving glue.** No gzip or BaseHTTPMiddleware. Set a graceful-shutdown timeout. Mount static last and add a JSON 404 for `/api/*`. Keep one `EventSource` singleton that handles CLOSED state, and use `addEventListener("prices")`.
6. **Lightweight Charts timestamps.** They must be strictly ascending whole seconds, so bucket 500ms ticks by second.
7. **Repo hygiene and E2E.** Untrack `test/node_modules`, add `.dockerignore`, never use `networkidle` with SSE, use `data-testid`, and gate startup on the health check.

## Implications for Roadmap

Coarse granularity suggests 5 phases. Backend phases come first because the frontend depends only on the frozen HTTP contract.

### Phase 1: Backend Foundation (scaffold cleanup, DB, services, app assembly)
**Rationale:** Hard dependency for everything else. It holds the riskiest money logic and is curl-testable on its own.
**Delivers:**
- Cleanup: `git rm --cached test/node_modules` and reports, delete stale `__pycache__`, add `.dockerignore`, optional CI for pytest and ruff.
- `db/` with lazy-init schema and seed, plus WAL and busy_timeout.
- Services: `value_portfolio`, `execute_trade`, watchlist sync, snapshots.
- `main.py` with lifespan, health, SSE mount, portfolio and watchlist routers, and static mount last.
- Frozen API response shapes written into `planning/` for the frontend.
**Research flag:** Standard patterns, skip research.

### Phase 2: LLM Chat Backend
**Rationale:** It reuses Phase 1 services and must share the one trade path. Mock first, which unblocks the frontend chat and E2E.
**Delivers:** Pydantic `ChatResponse` schema, the mock responder (keyword-driven, covering a failure path), the real LiteLLM call, context builder, defensive parsing, per-action results, `chat_messages` persistence, and the chat history mechanism.
**Research flag:** NEEDS a spike. Confirm `response_format` support for gpt-oss-120b via OpenRouter/Cerebras using the cerebras skill and about 20 live prompts.

### Phase 3: Frontend Terminal Core (scaffold, SSE store, watchlist, header, trade, positions, main chart)
**Rationale:** This is the core value. Get the store architecture right before any chart or treemap is built on top of it.
**Delivers:** Next export scaffold (`images.unoptimized`, tested through the FastAPI-served export), singleton `EventSource` plus Zustand store with connection dot and reconnect handling, watchlist with flash/day change %/SVG sparklines, header, trade bar, positions table, Lightweight Charts main chart with per-second bucketing, watchlist add/remove, `data-testid` attributes.
**Research flag:** Moderate. Short spike on Lightweight Charts v5 update behavior and Tailwind v4 setup.

### Phase 4: Frontend Portfolio Visuals and Chat UI
**Rationale:** These depend on the store and on positions data. Chat comes last because it needs Phase 2 and the shared refetch logic.
**Delivers:** Recharts treemap (throttled, animation off, clamped diverging colors, empty state), P&L chart with baseline and empty state, collapsible chat panel with loading indicator and action chips, post-action refetch, suggestion chips, frontend unit tests (Vitest).
**Research flag:** Standard patterns, skip research.

### Phase 5: Docker, Scripts, E2E
**Rationale:** Needs the built outputs of both sides. A skeleton Dockerfile should be built as early as the end of Phase 1.
**Delivers:** Multi-stage Dockerfile (frozen `uv sync`, venv uvicorn, `--workers 1`, graceful-shutdown timeout), named volume, optional compose, idempotent mac/windows start/stop scripts, Playwright setup with `docker-compose.test.yml`, `LLM_MOCK=true`, healthcheck gate, seeded simulator, fresh volume, all PLAN.md §12 scenarios with relational assertions.
**Research flag:** Standard patterns. Verify exact uv and uvicorn flags with `--help`.

### Phase Ordering Rationale

- DB then services then routers is a hard dependency. Chat reuses services, so it cannot come before them.
- The frontend needs only a frozen HTTP contract, so Phase 3 can overlap Phase 2 once Phase 1 shapes are frozen.
- Frontend phases are split so the core-value streaming store ships and is validated before the visuals and chat.
- Docker and E2E last, but with an early skeleton build as a risk reducer.

## Open Decisions

1. **Chat history endpoint.** PLAN.md has only `POST /api/chat`. Recommend adding `GET /api/chat/history` (additive). Owner: Phase 2.
2. **Tracked tickers = watchlist ∪ held positions.** Keeps held-but-unwatched tickers priced. Frontend filters the watchlist panel by `/api/watchlist` membership. Owner: Phase 1.
3. **Node 22 vs Node 20 build stage.** Vitest 5 needs Node 22. Recommend `node:22-slim` with a recorded deviation. Owner: Phases 3 and 5.
4. **Unknown-ticker handling on watchlist add.** Simulator accepts with a default seed; Massive may show `price: null` pending; trades rejected without a price; LLM gets a per-action error. Owner: Phase 1.
5. **Simulator daily-change baseline resets on restart.** Recommend seeding `reference_price` so the demo shows a spread. Owner: Phase 3 (small backend change).
6. **PriceCache version batching per simulator step.** Avoids torn frames; changes validated code, tests first. Owner: Phase 1.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | MEDIUM-HIGH | Versions verified live on npm/PyPI and the Next docs. Lightweight Charts v5, Tailwind v4 and Recharts Treemap API details from training knowledge. |
| Features | MEDIUM | Scope locked by PLAN.md (HIGH). Behavior details follow trading UI conventions, not web-verified. |
| Architecture | HIGH (backend) / MEDIUM (frontend, Docker) | Derived from built code and design doc. |
| Pitfalls | MEDIUM-HIGH | LLM structured output via gpt-oss/Cerebras is LOW until spiked. |

**Overall confidence:** MEDIUM-HIGH

### Gaps to Address

- Real structured-output behavior of gpt-oss-120b via LiteLLM/OpenRouter/Cerebras: spike in Phase 2, keep a fallback JSON parse.
- Lightweight Charts v5, Tailwind v4 and Recharts Treemap specifics: confirm in first frontend tasks.
- Uvicorn graceful-shutdown flags and uv `--frozen`/`--no-dev`: confirm via `--help` and a built image.
- The six Open Decisions above.

## Sources

### Primary (HIGH confidence)
- npm registry and PyPI JSON API (2026-11-23): versions, engines, peer ranges
- nextjs.org static exports guide: export limits
- MCR Playwright tag list: `v1.65.0-jammy`
- Project-local: `planning/PLAN.md`, `.planning/PROJECT.md`, `planning/MARKET_DATA_DESIGN.md`, `backend/app/market/*.py`, `.planning/codebase/CONCERNS.md`, `.claude/skills/cerebras/SKILL.md`

### Secondary (MEDIUM confidence)
- Trading UI conventions (Robinhood, TradingView, Finviz, Bloomberg-style)
- General React, Starlette, SQLite WAL and Playwright engineering knowledge

### Tertiary (LOW confidence)
- gpt-oss-120b / OpenRouter / Cerebras `response_format` support
- Lightweight Charts v5, Tailwind v4, Recharts Treemap API details

Detailed files: STACK.md, FEATURES.md, ARCHITECTURE.md, PITFALLS.md (same directory).

---
*Research completed: 2026-11-23*
*Ready for roadmap: yes*
