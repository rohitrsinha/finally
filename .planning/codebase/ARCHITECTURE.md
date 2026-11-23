<!-- refreshed: 2026-11-23 -->
# Architecture

**Analysis Date:** 2026-11-23

## Status: Implemented vs Planned

**Implemented (exists in repo):**
- Market data subsystem: `backend/app/market/` (simulator, Massive client, price cache, SSE router, factory) with tests in `backend/tests/market/`
- Terminal demo: `backend/market_data_demo.py`

**Planned only (spec in `planning/PLAN.md`; no code yet):**
- FastAPI app entry point (no `backend/app/main.py`; nothing mounts `create_stream_router` yet)
- SQLite layer (`backend/app/db/` exists but is empty)
- REST routes (`backend/app/api/`, empty): portfolio, trade, watchlist, chat, health
- Services (`backend/app/services/`, empty): trade execution, portfolio valuation, snapshots
- LLM integration (`backend/app/llm/`, empty): LiteLLM -> OpenRouter, structured output, `LLM_MOCK`
- Frontend (`frontend/`, empty): Next.js static export
- Dockerfile, `scripts/`, `docker-compose.yml`, Playwright E2E tests (`test/` has only a Playwright install, no specs)

## System Overview (target, per PLAN.md; market layer is built)

```text
┌─────────────────────────────────────────────────────────────┐
│  Frontend (PLANNED) `frontend/`  Next.js static export       │
│  EventSource -> /api/stream/prices ; fetch -> /api/*         │
└───────────────────────────┬─────────────────────────────────┘
                            │ HTTP / SSE (single origin, :8000)
                            ▼
┌─────────────────────────────────────────────────────────────┐
│  FastAPI app (PLANNED entry point `backend/app/main.py`)     │
│  ├─ SSE router  `backend/app/market/stream.py`   [BUILT]     │
│  ├─ REST routes `backend/app/api/`               [PLANNED]   │
│  └─ Services    `backend/app/services/`          [PLANNED]   │
│     LLM         `backend/app/llm/`               [PLANNED]   │
└───────┬───────────────────────────┬─────────────────────────┘
        │ reads                     │ add/remove ticker
        ▼                           ▼
┌──────────────────────┐   ┌──────────────────────────────────┐
│ PriceCache [BUILT]   │◄──│ MarketDataSource [BUILT]         │
│ `market/cache.py`    │   │ Simulator `market/simulator.py`  │
│                      │   │ Massive   `market/massive_client`│
└──────────────────────┘   └──────────────────────────────────┘
        SQLite `db/finally.db` via `backend/app/db/` [PLANNED]
```

## Component Responsibilities

| Component | Responsibility | File |
|-----------|----------------|------|
| `PriceUpdate` | Immutable per-ticker price snapshot, derived change/direction, `to_dict()` | `backend/app/market/models.py` |
| `PriceCache` | Thread-safe latest-price store with monotonic `version` | `backend/app/market/cache.py` |
| `MarketDataSource` | ABC lifecycle contract; `normalize_ticker()` | `backend/app/market/interface.py` |
| `GBMSimulator` | Pure correlated GBM math (Cholesky), shock events | `backend/app/market/simulator.py` |
| `SimulatorDataSource` | Async loop driving `GBMSimulator`, writes cache | `backend/app/market/simulator.py` |
| `MassiveDataSource` | Polls Massive REST snapshots in a thread, backoff, rate-gap | `backend/app/market/massive_client.py` |
| `MarketDataConfig` / `create_market_data_source` | Env-driven config and source selection | `backend/app/market/factory.py` |
| `create_stream_router` | SSE endpoint `GET /api/stream/prices` | `backend/app/market/stream.py` |
| Seed data | Seed prices, per-ticker params, correlation groups | `backend/app/market/seed_prices.py` |
| Public exports | Package API surface | `backend/app/market/__init__.py` |

## Pattern Overview

**Overall:** Strategy + shared cache (producer/consumer) inside a modular monolith; single-process, single-container design.

**Key Characteristics:**
- One abstract interface (`MarketDataSource`), two interchangeable producers chosen by `MASSIVE_API_KEY` via a factory
- Producers write to a shared `PriceCache`; consumers (SSE, future portfolio/trade code) only read the cache, never the source
- Factory functions (`create_stream_router`, `create_market_data_source`) take dependencies as arguments; no module-level singletons
- Background work is asyncio tasks owned by the source (`start()` / `stop()`)

## Layers

**Market data (built):**
- Purpose: Produce, cache, and stream prices
- Location: `backend/app/market/`
- Contains: models, cache, ABC, two sources, factory, SSE router
- Depends on: `fastapi`, `numpy`, `massive` SDK (stdlib otherwise)
- Used by: future API/services layers and `backend/market_data_demo.py`

**API / services / llm / db (planned):**
- Locations: `backend/app/api/`, `backend/app/services/`, `backend/app/llm/`, `backend/app/db/` (empty packages; only `__pycache__`)
- Intended dependency direction: api -> services -> (db, market cache, llm)
- Guidance in `planning/MARKET_DATA_DESIGN.md` for how watchlist/trade/portfolio routes use the market layer

## Data Flow

### Price streaming (implemented)

1. Factory builds a source: `create_market_data_source(cache)` (`backend/app/market/factory.py`)
2. `await source.start(tickers)` seeds the cache and spawns a task (`simulator-loop` every 0.5s, or `massive-poller` every 15s)
3. Source calls `PriceCache.update()`, which bumps `version` (`backend/app/market/cache.py`)
4. `generate_price_events` polls `cache.version` every 0.5s; on change it emits `id/event: prices/data: {ticker: PriceUpdate.to_dict()}` for all tickers, or `: ping` after 15s idle (`backend/app/market/stream.py`)
5. Client uses `EventSource.addEventListener("prices", ...)` (not `onmessage`); server sends `retry: 1000`

### Watchlist change (contract)

1. API layer calls `normalize_ticker()` then `source.add_ticker()` / `remove_ticker()`
2. Simulator seeds the cache immediately; Massive triggers an early poll (>=12s after previous); remove also clears the cache entry

### Planned flows (not implemented)

- Trade: validate against `PriceCache.get_price()`, write `trades`/`positions`/`users_profile` in SQLite, snapshot portfolio
- Chat: load portfolio + history, call LLM with structured output, auto-execute trades/watchlist changes, store in `chat_messages`

**State Management:**
- Prices: in-memory `PriceCache` guarded by `threading.Lock`
- Persistent state: SQLite (planned)
- Frontend sparklines: accumulated client-side from SSE (planned)

## Key Abstractions

**MarketDataSource:**
- Purpose: Uniform start/stop/add/remove/get_tickers contract
- Examples: `backend/app/market/interface.py`, `backend/app/market/simulator.py`, `backend/app/market/massive_client.py`
- Pattern: ABC; `start()` once only (second call raises `RuntimeError`); pre-start add/remove buffered

**PriceUpdate:**
- Purpose: Frozen, slotted dataclass; `previous_price` drives flash, `reference_price` drives daily change
- Examples: `backend/app/market/models.py`

**GBMSimulator (pure) vs SimulatorDataSource (async wrapper):**
- Pattern: separate deterministic math (seedable RNG) from asyncio plumbing

## Entry Points

**Market demo:**
- Location: `backend/market_data_demo.py`
- Triggers: `uv run market_data_demo.py`
- Responsibilities: Rich terminal dashboard on `SimulatorDataSource` + `PriceCache`

**Tests:**
- Location: `backend/tests/` (`uv run --extra dev pytest`)

**FastAPI app:** Not present yet. Planned: uvicorn serving FastAPI on port 8000, serving static Next.js export and `/api/*`.

## Architectural Constraints

- **Threading:** asyncio event loop; `MassiveDataSource` runs its sync SDK call via `asyncio.to_thread`; cache writes occur back on the loop; `PriceCache` uses `Lock` for safety
- **Global state:** None at module level; `PriceCache` instance must be created once by the app and shared
- **Circular imports:** None detected; `market/__init__.py` re-exports from submodules
- **Single source at a time:** exactly one `MarketDataSource` writes to the cache
- **Spec constraints:** single container/port 8000, SQLite at `db/finally.db`, market orders only, no auth, `user_id="default"`

## Anti-Patterns

### Reading prices from the source
**What happens:** Calling a source for prices.
**Why it's wrong:** The interface has no price getter; sources are producers only.
**Do this instead:** Read `PriceCache.get_price()` / `get_all()`.

### Skipping ticker normalization
**What happens:** Passing raw user or LLM ticker strings to DB/source.
**Why it's wrong:** Case/whitespace variants become different tickers; null LLM tickers crash.
**Do this instead:** `normalize_ticker()` from `backend/app/market/interface.py` in every route first.

### Module-level routers
**What happens:** Defining a global `APIRouter` bound to a cache.
**Why it's wrong:** Duplicate routes on repeated creation (tests).
**Do this instead:** Router factory as in `create_stream_router`.

## Error Handling

**Strategy:** Log and continue in background loops; raise `ValueError` for invalid input.

**Patterns:**
- Simulator loop catches and logs per-step exceptions (`_run_loop`)
- Massive poll failures increment a counter and back off exponentially (cap 120s), never re-raise
- Invalid tickers raise `ValueError` (`normalize_ticker`)

## Cross-Cutting Concerns

**Logging:** stdlib `logging.getLogger(__name__)` per module
**Validation:** `normalize_ticker`; config values clamped in `MarketDataConfig.from_env`
**Authentication:** None (single-user by design)

---

*Architecture analysis: 2026-11-23*
