# Architecture Patterns

**Domain:** AI-powered simulated trading workstation (single container, single user)
**Researched:** 2026-11-23
**Scope:** How the remaining components attach to the already-built `backend/app/market/` layer.
**Confidence:** HIGH for backend wiring (derived from the built code, `planning/PLAN.md` and `planning/MARKET_DATA_DESIGN.md` §11-12). MEDIUM for frontend and Docker details (standard patterns, not verified against current docs in this pass).

## Recommended Architecture

Modular monolith, one process, one uvicorn worker. Dependency direction is strictly one way: `api -> services -> (db, market cache, llm)`. The market layer knows nothing about the DB. The API/service layer decides which tickers are tracked and tells the source.

```
Browser (Next.js static export, same origin :8000)
  EventSource("/api/stream/prices") listens for named "prices" events
  fetch("/api/*")
        |
        v
FastAPI app  (backend/app/main.py: create_app(), lifespan)
  routers (all built by create_*_router(deps) factories):
    create_stream_router(cache)            [BUILT]  /api/stream/prices
    create_portfolio_router(...)                    /api/portfolio, /trade, /history
    create_watchlist_router(...)                    /api/watchlist
    create_chat_router(...)                         /api/chat
    create_health_router(...)                       /api/health
  StaticFiles("/", html=True)  mounted LAST
        |
        v
services/  (plain functions/classes, no FastAPI imports)
  trading.execute_trade   portfolio.value_portfolio   snapshots.record_snapshot
  watchlist.add/remove    chat.handle_message (orchestrates llm + trading + watchlist)
        |                      |                       |
        v                      v                       v
db/ (sqlite3)           llm/ (LiteLLM or mock)   PriceCache (READ ONLY)
finally.db                                        ^
                                                  | sole writer
                                       MarketDataSource (sim or Massive)
                                       services call add_ticker/remove_ticker only
```

### Component Boundaries

| Component | Location | Responsibility | Talks To | Must NOT |
|-----------|----------|----------------|----------|----------|
| App factory + lifespan | `app/main.py` | Build the single `PriceCache`, single source, `app.state`; init DB; start source; start snapshot task; include routers; mount static last | everything (wiring only) | contain business logic |
| Market layer [BUILT] | `app/market/` | Produce/cache/stream prices | nothing upstream | import db/services |
| DB layer | `app/db/` | Connection helper, `schema.sql`, `init_db()` (create + seed if empty), thin repository functions (CRUD on the 6 tables, `tracked_tickers()`, `has_open_position()`) | sqlite3 only | know about prices, HTTP, or LLM |
| Services | `app/services/` | Trade validation + execution, valuation, snapshot recording, watchlist add/remove + source sync, chat orchestration | db, PriceCache (read), MarketDataSource (add/remove), llm | import FastAPI; read prices from the source |
| LLM module | `app/llm/` | Prompt building, LiteLLM call, Pydantic schema `{message, trades, watchlist_changes}`, parse/repair, `LLM_MOCK` deterministic responder | LiteLLM / OpenRouter | execute trades or touch DB (service does) |
| API routers | `app/api/` | HTTP shapes, status codes, `normalize_ticker` -> `ValueError` -> 400, call services | services, `app.state` deps | contain SQL or math |
| Frontend | `frontend/` | SPA; SSE + REST only | `/api/*` | assume Python internals |
| Docker/scripts | root, `scripts/` | Build, run, volume | - | - |
| E2E | `test/` | Playwright against the built container with `LLM_MOCK=true` | container over HTTP | - |

### Dependency injection pattern

Router factories receive explicit deps (mirrors `create_stream_router(price_cache)`), not module-level state or `request.app.state` lookups scattered in handlers:

```python
def create_portfolio_router(cache: PriceCache, source: MarketDataSource, db: Database, trade_lock: asyncio.Lock) -> APIRouter: ...
```

`create_app()` builds each router once and includes it. `create_app(config=...)` should accept overrides (db path, source, mock flag) so pytest builds isolated apps with a tmp DB and a pre-seeded `PriceCache` and no running source. Run uvicorn with `--factory app.main:create_app` (or `app = create_app()` only if import side effects are acceptable). The design doc's module-level `app = create_app()` constructs a source at import time; prefer `--factory` so tests importing `app.main` have no side effects.

### Data Flow

**Prices (built):** source -> `PriceCache.update()` (version++) -> `generate_price_events` polls version every 0.5s -> one `event: prices` frame containing ALL tracked tickers -> frontend store.
Important consequence: tracked set = watchlist UNION open positions, so the SSE stream can contain tickers NOT on the watchlist (held but removed). The frontend must filter the watchlist panel by `GET /api/watchlist` membership, not by SSE keys, but should use all SSE prices for valuation.

**Trade (manual and LLM share one code path):**
1. Router: `normalize_ticker(body.ticker)` (ValueError -> 400); validate `side in {buy,sell}`, `quantity > 0` finite.
2. `services.trading.execute_trade(ticker, side, qty)` under a single process-wide `asyncio.Lock` (SQLite single writer plus read-modify-write on cash/positions; the LLM auto-executing several trades in one reply makes ordering matter).
3. Fill price: `cache.get_price(ticker)`; if None and ticker not in `source.get_tickers()`, `await source.add_ticker(ticker)` and re-read; still None -> `TradeError("No market price yet")` (Massive case). Never call the source for prices.
4. One DB transaction (run via `asyncio.to_thread`): check cash/shares, update `users_profile.cash_balance`, upsert `positions` (weighted avg cost on buy; avg_cost unchanged on sell; delete row at quantity ~ 0 using an epsilon for fractional shares), insert `trades`.
5. Record a `portfolio_snapshots` row immediately (value computed from the cache).
6. Source sync: sell that closes a position on a non-watchlisted ticker -> `source.remove_ticker`. Buy of unwatched ticker leaves it tracked.
7. Return updated portfolio payload so the UI needs no second round trip.

**Watchlist:** `normalize_ticker` -> DB insert (idempotent) -> `await source.add_ticker`. Remove: DB delete (404 if absent) -> `source.remove_ticker` only if no open position. Unknown tickers under the simulator get a default seed price; under Massive they may stay unpriced, so return `price: null` and let the UI show a pending state. Validation of "is this a real ticker" is a gap (see PITFALLS).

**Portfolio valuation:** `value_portfolio(positions, cash, cache)`: price = `cache.get_price(t) or avg_cost`; total = cash + sum(qty * price). One pure function used by `/api/portfolio`, snapshots and LLM context, so numbers never disagree.

**Snapshots:** lifespan creates `asyncio.create_task(snapshot_loop(...))` sleeping 30s; wrap each iteration in try/except + `logger.exception` (convention from simulator loop); cancel and await on shutdown. Skip writing if cache is empty (startup). Also called from `execute_trade`. `GET /api/portfolio/history` returns ordered rows; consider capping/downsampling the returned rows (2880/day at 30s).

**Chat:**
1. Router -> `chat.handle_message(text)`.
2. Build context: portfolio via `value_portfolio`, watchlist prices via `cache.get_all()` (use `price`, `day_change_percent`), last N `chat_messages`.
3. `llm.complete(messages)` (mock returns deterministic JSON when `LLM_MOCK=true`; selection happens inside `llm`, read once at app creation, not per call). LiteLLM is sync-or-async: call `litellm.acompletion` or wrap in `to_thread` so the event loop (and SSE) never blocks. Set a timeout.
4. Parse with a Pydantic model (`trades`/`watchlist_changes` default `[]`); on parse failure return a graceful message, execute nothing.
5. For each trade: `normalize_ticker` inside try/except (LLM may send null), call the SAME `execute_trade`; collect `{ok, error}` per action. Same for watchlist changes via the watchlist service.
6. Persist user message + assistant message with `actions` JSON (including failures); return `{message, trades:[...results], watchlist_changes:[...results]}`.

**Frontend:** one SSE store (single `EventSource`, `addEventListener("prices", ...)`, not `onmessage`) feeding: watchlist rows (flash class from `previous_price` vs `price`), sparkline ring buffers (client-side since page load), header total value (recomputed client-side from positions x live price + cash so it ticks at 500ms without polling), heatmap, positions table. REST is refetched only after mutations (trade, watchlist change, chat with actions) plus a slow interval for `/portfolio/history`. Connection dot driven by `EventSource.readyState`/`onerror`/`onopen`.

### Startup / shutdown order (lifespan)

1. `init_db()` in `to_thread` (create schema if missing, seed profile + 10 watchlist rows if empty). Ensure `db/` dir exists; enable WAL and `busy_timeout`.
2. `tickers = tracked_tickers()` (watchlist UNION positions with quantity > 0).
3. `await source.start(tickers)` (cache is seeded before first SSE frame).
4. Start snapshot task.
5. yield.
6. Cancel snapshot task and await it, then `await source.stop()`.
Static mount must be registered after all API routers or `/` swallows `/api/*`. Unknown `/api/*` paths should still 404 as JSON, so do not use a catch-all SPA fallback for `/api`.

## Patterns to Follow

### Pattern 1: Router factories with explicit deps
Matches `create_stream_router`. Prevents duplicate-route bugs in tests; lets tests inject a fake cache/source.

### Pattern 2: One execution path for human and LLM actions
`execute_trade` and watchlist services return a result object (`ok`, `error`, data) rather than raising for business errors (`TradeError` internally, converted at the boundary). Router maps to 400/422; chat maps to an inline action result. Prevents behavioral drift between UI and AI.

### Pattern 3: Sync SQLite behind `asyncio.to_thread`
Use stdlib `sqlite3` (short transactions, `check_same_thread=False` or a connection per call). No ORM needed for six tables. Keeps the repo dependency-light and the schema in a visible `schema.sql`.

### Pattern 4: Pure valuation function
All dollar math in one unit-tested module. Round at the boundary (`round(x, 2)`), keep raw floats internally.

### Pattern 5: Env read once, injected
`LLM_MOCK`, `MASSIVE_API_KEY`, DB path read in `create_app` into a config dataclass (like `MarketDataConfig.from_env`). Tests pass overrides rather than monkeypatching env.

### Pattern 6: Static export served by FastAPI
Next `output: 'export'`, `trailingSlash` consideration, `images.unoptimized`. Copy `frontend/out` to `backend/static` (or `/app/static`) in the Dockerfile; `StaticFiles(directory=..., html=True)`; mount only if the directory exists so dev/test works without a build. Frontend dev: Next dev server with `rewrites` proxying `/api` to `:8000` (rewrites are ignored in export builds, so guard by env). SSE through a dev proxy can buffer; test against FastAPI directly for the stream.

## Anti-Patterns to Avoid

### Anti-Pattern 1: Reading prices from the source or the DB
Prices only from `PriceCache`. Never persist prices to SQLite (except via snapshots/trade price).

### Anti-Pattern 2: Raw tickers into DB/source
Every router and every LLM action goes through `normalize_ticker()`; null/non-string LLM values must become a per-action error, not a 500.

### Anti-Pattern 3: Module-level singletons (cache, source, router, DB connection)
Breaks test isolation; the codebase already avoids this.

### Anti-Pattern 4: Blocking the event loop
Synchronous sqlite3 and synchronous `litellm.completion` inside `async def` will stall SSE (the core value is smooth 500ms ticks). Use `to_thread` / `acompletion`.

### Anti-Pattern 5: Multiple uvicorn workers
Cache and source are per-process; SQLite is single-writer. Dockerfile CMD must use one worker, no `--reload` in production.

### Anti-Pattern 6: Valuing in several places
Frontend header total, `/api/portfolio`, snapshots and LLM context must use the same formula (fallback to avg_cost when unpriced).

### Anti-Pattern 7: Executing LLM trades without isolating failures
One bad trade in the array must not abort the others or the response; report each outcome.

## Suggested Build Order (dependencies)

```
1. DB layer ─┬─> 3. Services ──> 4. API routers + main.py ──> 6. Backend integration/E2E-ready API
2. LLM mock ─┘        ^                  |
   (schema+mock)      |                  └──> 5. Frontend (needs stable API contract; can start against it earlier)
                      └ market layer [BUILT]
7. Docker + scripts (needs 4 + 5 built output)   8. Playwright E2E (needs 7)
```

1. **Backend foundation: db + services + app skeleton.** `db/` (schema, init, seed, repos, `tracked_tickers`), `services/` (valuation, trading, watchlist sync, snapshots), `main.py` with lifespan, health, SSE router mounted, portfolio and watchlist routers. Unit tests per layer with temp DB and a hand-filled `PriceCache`. Deliverable: curl-able backend with live streaming and trades. This is the riskiest logic (money math, source sync) and everything depends on it.
2. **LLM module + chat router.** Pydantic schema, mock responder first (unblocks frontend and E2E), then real LiteLLM call, prompt, context builder, parse-failure handling, action execution reuse. Needs phase 1 services. Real-model validation needs the key.
3. **Frontend.** Can begin in parallel after the API response shapes are frozen (write them in `planning/` or as Pydantic models at the end of phase 1). Internal order: SSE store + watchlist + header (core value first), selected-ticker chart, trade bar + positions, heatmap + P&L chart, chat panel last.
4. **Docker, scripts, static serving.** Multi-stage build; `StaticFiles` mount; volume; start/stop scripts (mac then Windows).
5. **E2E (Playwright, docker-compose.test.yml, `LLM_MOCK=true`)** and cleanup of tracked `test/node_modules` artifacts.

Rationale: DB -> services is a hard dependency; chat depends on services (it reuses them); frontend depends only on the HTTP contract so it can overlap with phase 2; Docker needs both outputs; E2E needs the container.

## Scalability Considerations

Single-user by design; listed only to show where limits sit.

| Concern | Demo (1 user) | Few users | Many users |
|---------|---------------|-----------|------------|
| SSE fan-out | Each connection polls the cache version; trivial | Fine | Needs shared broker; out of scope |
| SQLite writes | Trades + 30s snapshot, trivial with WAL | `user_id` columns already allow it | Postgres; out of scope |
| Snapshot table growth | ~2880 rows/day | Downsample on read | Retention job |
| Process model | 1 worker required | 1 worker | Externalize cache |

## Open Questions / Flags for Phase Research

- Real-model structured output through LiteLLM/OpenRouter/Cerebras with `gpt-oss-120b`: confirm `response_format` JSON-schema support and the cerebras-inference skill's call shape before the LLM phase (LOW confidence, not verified here).
- Ticker validity for watchlist adds under Massive (unknown symbols never price).
- Next static export specifics (trailing slash, dev proxy) and chosen chart lib (Lightweight Charts vs Recharts, treemap needs Recharts or custom) belong in the frontend phase research.

## Sources

- `/Users/rohitsinha/Documents/projects/finally/planning/PLAN.md` (locked spec)
- `/Users/rohitsinha/Documents/projects/finally/planning/MARKET_DATA_DESIGN.md` §11 (FastAPI integration), §12 (watchlist/trade/portfolio/snapshot coordination), §15 (frontend contract)
- `/Users/rohitsinha/Documents/projects/finally/.planning/codebase/ARCHITECTURE.md`, `STRUCTURE.md`, `CONVENTIONS.md`
- `/Users/rohitsinha/Documents/projects/finally/backend/app/market/stream.py`, `factory.py`, `cache.py` (verified directly)
