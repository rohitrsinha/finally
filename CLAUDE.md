# FinAlly Project - the Finance Ally

All project documentation is in the `planning` directory.

The key document is PLAN.md included in full below; the market data component has been completed and is summarized in the file `planning/MARKET_DATA_SUMMARY.md` with more details in the `planning/archive` folder. Consult these docs only when required. The remainder of the platform is still to be developed.

@planning/PLAN.md

<!-- GSD:project-start source:PROJECT.md -->
## Project

**FinAlly — AI Trading Workstation**

FinAlly (Finance Ally) is a visually stunning, single-container AI trading workstation: it streams live (simulated or real) market data, lets the user trade a $10,000 simulated portfolio with instant market orders, and includes an LLM chat copilot that analyzes positions and executes trades and watchlist changes through natural language. It looks and feels like a modern Bloomberg terminal with an AI copilot. It is the capstone project for an agentic AI coding course, built entirely by coding agents, and is demoed by running one Docker command and opening `http://localhost:8000`.

**Core Value:** **The live terminal feel: prices stream smoothly at ~500ms ticks with green/red flashes, progressively-filling sparklines, and a live-updating header — no jank.** If everything else is rough, the streaming terminal must look and feel alive and professional.

### Constraints

- **Tech stack**: FastAPI + uv (Python 3.12), Next.js TypeScript static export (`output: 'export'`), Tailwind, SQLite, SSE, LiteLLM → OpenAI (`gpt-4.1-mini`) — locked by PLAN.md (provider switched from OpenRouter/Cerebras 2026-11-25, see REQUIREMENTS.md deviations)
- **Deployment**: Single Docker container, single port 8000, same-origin `/api/*` (no CORS) — students run one command
- **Persistence**: SQLite file at `db/finally.db`, volume-mounted (`finally-data:/app/db`)
- **LLM**: model `openai/gpt-4.1-mini` via LiteLLM with OPENAI_API_KEY, structured outputs, via the cerebras-inference skill (now OpenAI-based)
- **Visual design**: dark theme (`#0d1117`/`#1a1a2e`, no pure black), accent yellow `#ecad0a`, blue primary `#209dd7`, purple secondary `#753991` for submit buttons; desktop-first, functional on tablet
- **Charts**: canvas-based library preferred (Lightweight Charts or Recharts) for performance
- **Performance**: UI must stay smooth under ~500ms SSE ticks for all watched tickers (core value)
- **Security**: No auth — localhost use only
<!-- GSD:project-end -->

<!-- GSD:stack-start source:codebase/STACK.md -->
## Technology Stack

## Languages
- Python >=3.12 (`backend/pyproject.toml`, ruff target `py312`) - all backend code in `backend/app/`
- TypeScript (planned) - Next.js frontend in `frontend/` (directory currently empty)
- TypeScript tooling only in `test/node_modules` (Playwright, typescript); no committed test sources or `package.json` yet
## Runtime
- Python 3.12+ (asyncio-based; no `.python-version` file)
- Planned: Docker multi-stage (Node 22 slim -> Python 3.12 slim; Node 22 is a recorded deviation from PLAN.md, see REQUIREMENTS.md); no `Dockerfile` exists yet
- uv (Python) - `backend/pyproject.toml`
- Lockfile: present (`backend/uv.lock`)
- npm (planned for frontend): not yet present
## Frameworks
- FastAPI >=0.115 (locked 0.128.7) - REST + SSE; only the SSE router exists (`backend/app/market/stream.py`)
- Uvicorn[standard] >=0.32 (locked 0.40.0) - ASGI server
- Planned: Next.js static export (`output: 'export'`), Tailwind CSS, Lightweight Charts or Recharts (per `planning/PLAN.md`)
- pytest >=8.3 (locked 9.0.2), pytest-asyncio >=0.24 (locked 1.3.0, `asyncio_mode = "auto"`), pytest-cov >=5.0 - config in `backend/pyproject.toml`
- Playwright (planned E2E, `test/`); only `node_modules` present
- hatchling - build backend (wheel packages = `["app"]`)
- ruff >=0.7 (locked 0.15.0) - lint rules `E,F,I,N,W`, line-length 100, `E501` ignored
- `backend/market_data_demo.py` - Rich-based terminal demo of the market data stream
## Key Dependencies
- `massive` >=1.0 (locked 2.2.0) - Massive (Polygon.io) REST client (`RESTClient`), used in `backend/app/market/massive_client.py`
- `numpy` >=2.0 (locked 2.4.2) - GBM simulation math in `backend/app/market/simulator.py`
- `rich` >=13 (locked 14.3.2) - terminal UI for `backend/market_data_demo.py`
- Planned, not yet in `pyproject.toml`: `litellm` (LLM via OpenAI), SQLite access (stdlib `sqlite3` or similar)
## Configuration
- `.env` at project root (gitignored; not read). `.env.example` committed and documents the variables.
- Variables: `OPENAI_API_KEY`, `MASSIVE_API_KEY`, `LLM_MOCK`, plus optional tuning `MASSIVE_POLL_INTERVAL`, `SIMULATOR_INTERVAL`, `SIMULATOR_EVENT_PROBABILITY`, `SIMULATOR_SEED`
- Market data env parsing: `MarketDataConfig.from_env()` in `backend/app/market/factory.py` (poll interval floor 2s, simulator interval floor 0.05s, event probability clamped 0-1, invalid values fall back to defaults with a warning)
- `backend/pyproject.toml` (deps, pytest, ruff, coverage)
- `backend/uv.lock`
## Platform Requirements
- Python 3.12+, uv
- Run tests: `cd backend && uv run pytest`
- Stub package dirs exist but are empty: `backend/app/api/`, `backend/app/db/`, `backend/app/llm/`, `backend/app/services/`
- Planned: single Docker container on port 8000, SQLite at `db/finally.db` via volume; not yet built (no `Dockerfile`, `scripts/`, or `docker-compose.yml`)
<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->
## Conventions

## Naming Patterns
- snake_case module names, grouped by role: `cache.py`, `models.py`, `interface.py`, `factory.py`, `stream.py`, `simulator.py`, `massive_client.py`, `seed_prices.py` (all in `backend/app/market/`).
- Tests: `test_<module>.py` in `backend/tests/market/`.
- snake_case. Private helpers have a leading underscore: `_positive_float`, `_make_snapshot`, `_poll_once`, `_fetch_snapshots`.
- Public API functions are verbs: `normalize_ticker`, `parse_snapshot`, `to_unix_seconds`, `round_price`, `create_market_data_source`, `create_stream_router`.
- Factories use the `create_*` prefix.
- snake_case. Private attributes use a leading underscore (`self._prices`, `self._lock`, `self._version`).
- Module constants are UPPER_SNAKE (`TS_NS` in tests) or underscore-prefixed (`_TICKER_RE`, `_MAX_TICKER_LEN`).
- Unit-bearing fields carry a comment (`# Unix seconds`).
- PascalCase classes: `PriceCache`, `PriceUpdate`, `MarketDataSource`, `MarketDataConfig`, `GBMSimulator`, `SimulatorDataSource`, `MassiveDataSource`, `ParsedQuote`.
- Type alias `Direction = Literal["up", "down", "flat"]`.
- Concrete implementations are suffixed `DataSource`.
## Code Style
- ruff, with `line-length = 100` and `target-version = "py312"` (`backend/pyproject.toml`).
- Double quotes, 4-space indent, trailing commas in multi-line calls.
- Every module starts with a docstring. Most have `from __future__ import annotations`.
- `ruff check app/ tests/` with rules `E, F, I, N, W`. `E501` is ignored.
- Run from `backend/`: `uv run --extra dev ruff check app/ tests/`.
- Full annotations on public functions, including `-> None` on `__init__`.
- Use PEP 604 unions (`float | None`) and builtin generics (`dict[str, PriceUpdate]`).
- Value objects are `@dataclass(frozen=True, slots=True)` (`PriceUpdate`, `ParsedQuote`).
## Import Organization
## Error Handling
- Validate input at the boundary and raise `ValueError` with a `%r` repr of the bad value. `normalize_ticker` also rejects non-strings, so LLM `null` tickers fail cleanly. Call it in API routes before touching the DB.
- Misuse of lifecycle raises `RuntimeError` (`start()` called twice).
- Invalid env config does not raise. It logs `logger.warning("Ignoring invalid %s=%r; using %s", ...)` and falls back to the default (`backend/app/market/factory.py`). Values are clamped to floors (`MASSIVE_POLL_INTERVAL` >= 2s, `SIMULATOR_INTERVAL` >= 0.05s, event probability 0-1).
- Parsers return `None` for bad data instead of raising (`parse_snapshot`, `_positive_float`). Callers skip the bad item.
- Background loops catch `Exception`, log with `logger.exception(...)`, and keep running (`simulator.py`). They re-raise or swallow `asyncio.CancelledError` only during shutdown.
- External API failures back off exponentially (cap 120s) in `massive_client.py`.
## Logging
- One logger per module: `logger = logging.getLogger(__name__)`.
- Use lazy %-formatting (`logger.info("Massive: added ticker %s", ticker)`), never f-strings.
- Levels: `info` for lifecycle, `warning` for recoverable problems, `error`/`exception` for failures, `debug` for per-poll detail.
## Comments
- Explain why, not what: units, API quirks, and edge cases (for example the nanosecond/millisecond mixing in `to_unix_seconds`, and the penny-stock rounding in `round_price`).
- Inline trailing comments document invariants (`# Monotonically increasing; bumped on every change`).
- Every public class and function has a short docstring. Use a one-line summary, then optional detail. Google-ish layout with indented field lists (see `PriceUpdate`).
- `__init__.py` docstring lists the public API, and `__all__` is declared there.
## Function Design
## Module Design
- Abstract base class (`MarketDataSource`) plus a factory that selects the implementation from env vars.
- Writers push to a shared thread-safe `PriceCache` (guarded by `threading.Lock`). Readers (SSE, portfolio) only read from the cache.
- Prices are rounded through `round_price` (cents at $1+, 4 decimals below).
- Async lifecycle: `await start(tickers)`, `add_ticker`, `remove_ticker`, `stop`.
- Timestamps are Unix seconds as float.
<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->
## Architecture

## Status: Implemented vs Planned
- Market data subsystem: `backend/app/market/` (simulator, Massive client, price cache, SSE router, factory) with tests in `backend/tests/market/`
- Terminal demo: `backend/market_data_demo.py`
- FastAPI app entry point (no `backend/app/main.py`; nothing mounts `create_stream_router` yet)
- SQLite layer (`backend/app/db/` exists but is empty)
- REST routes (`backend/app/api/`, empty): portfolio, trade, watchlist, chat, health
- Services (`backend/app/services/`, empty): trade execution, portfolio valuation, snapshots
- LLM integration (`backend/app/llm/`, empty): LiteLLM -> OpenAI, structured output, `LLM_MOCK`
- Frontend (`frontend/`, empty): Next.js static export
- Dockerfile, `scripts/`, `docker-compose.yml`, Playwright E2E tests (`test/` has only a Playwright install, no specs)
## System Overview (target, per PLAN.md; market layer is built)
```text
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
- One abstract interface (`MarketDataSource`), two interchangeable producers chosen by `MASSIVE_API_KEY` via a factory
- Producers write to a shared `PriceCache`; consumers (SSE, future portfolio/trade code) only read the cache, never the source
- Factory functions (`create_stream_router`, `create_market_data_source`) take dependencies as arguments; no module-level singletons
- Background work is asyncio tasks owned by the source (`start()` / `stop()`)
## Layers
- Purpose: Produce, cache, and stream prices
- Location: `backend/app/market/`
- Contains: models, cache, ABC, two sources, factory, SSE router
- Depends on: `fastapi`, `numpy`, `massive` SDK (stdlib otherwise)
- Used by: future API/services layers and `backend/market_data_demo.py`
- Locations: `backend/app/api/`, `backend/app/services/`, `backend/app/llm/`, `backend/app/db/` (empty packages; only `__pycache__`)
- Intended dependency direction: api -> services -> (db, market cache, llm)
- Guidance in `planning/MARKET_DATA_DESIGN.md` for how watchlist/trade/portfolio routes use the market layer
## Data Flow
### Price streaming (implemented)
### Watchlist change (contract)
### Planned flows (not implemented)
- Trade: validate against `PriceCache.get_price()`, write `trades`/`positions`/`users_profile` in SQLite, snapshot portfolio
- Chat: load portfolio + history, call LLM with structured output, auto-execute trades/watchlist changes, store in `chat_messages`
- Prices: in-memory `PriceCache` guarded by `threading.Lock`
- Persistent state: SQLite (planned)
- Frontend sparklines: accumulated client-side from SSE (planned)
## Key Abstractions
- Purpose: Uniform start/stop/add/remove/get_tickers contract
- Examples: `backend/app/market/interface.py`, `backend/app/market/simulator.py`, `backend/app/market/massive_client.py`
- Pattern: ABC; `start()` once only (second call raises `RuntimeError`); pre-start add/remove buffered
- Purpose: Frozen, slotted dataclass; `previous_price` drives flash, `reference_price` drives daily change
- Examples: `backend/app/market/models.py`
- Pattern: separate deterministic math (seedable RNG) from asyncio plumbing
## Entry Points
- Location: `backend/market_data_demo.py`
- Triggers: `uv run market_data_demo.py`
- Responsibilities: Rich terminal dashboard on `SimulatorDataSource` + `PriceCache`
- Location: `backend/tests/` (`uv run --extra dev pytest`)
## Architectural Constraints
- **Threading:** asyncio event loop; `MassiveDataSource` runs its sync SDK call via `asyncio.to_thread`; cache writes occur back on the loop; `PriceCache` uses `Lock` for safety
- **Global state:** None at module level; `PriceCache` instance must be created once by the app and shared
- **Circular imports:** None detected; `market/__init__.py` re-exports from submodules
- **Single source at a time:** exactly one `MarketDataSource` writes to the cache
- **Spec constraints:** single container/port 8000, SQLite at `db/finally.db`, market orders only, no auth, `user_id="default"`
## Anti-Patterns
### Reading prices from the source
### Skipping ticker normalization
### Module-level routers
## Error Handling
- Simulator loop catches and logs per-step exceptions (`_run_loop`)
- Massive poll failures increment a counter and back off exponentially (cap 120s), never re-raise
- Invalid tickers raise `ValueError` (`normalize_ticker`)
## Cross-Cutting Concerns
<!-- GSD:architecture-end -->

<!-- GSD:skills-start source:skills/ -->
## Project Skills

| Skill | Description | Path |
|-------|-------------|------|
| cerebras-inference | Use this to write code to call an LLM (OpenAI gpt-4.1-mini) using LiteLLM with OPENAI_API_KEY and structured outputs | `.claude/skills/cerebras/SKILL.md` |
<!-- GSD:skills-end -->

<!-- GSD:workflow-start source:GSD defaults -->
## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:
- `/gsd-quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd-debug` for investigation and bug fixing
- `/gsd-execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->

<!-- GSD:profile-start -->
## Developer Profile

> Profile not yet configured. Run `/gsd-profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->
