# Codebase Structure

**Analysis Date:** 2026-11-23

Legend: [BUILT] exists with code; [EMPTY] directory/package exists, no code; [PLANNED] not yet created (per `planning/PLAN.md`).

## Directory Layout

```
finally/
├── backend/                     # [BUILT] uv FastAPI project
│   ├── app/
│   │   ├── __init__.py
│   │   ├── market/              # [BUILT] market data subsystem
│   │   │   ├── __init__.py      # public exports
│   │   │   ├── models.py        # PriceUpdate, round_price
│   │   │   ├── cache.py         # PriceCache
│   │   │   ├── interface.py     # MarketDataSource ABC, normalize_ticker
│   │   │   ├── simulator.py     # GBMSimulator, SimulatorDataSource
│   │   │   ├── massive_client.py# MassiveDataSource, parse_snapshot
│   │   │   ├── factory.py       # MarketDataConfig, create_market_data_source
│   │   │   ├── stream.py        # create_stream_router (SSE)
│   │   │   └── seed_prices.py   # seed prices, ticker params, correlations
│   │   ├── api/                 # [EMPTY] REST routes (planned)
│   │   ├── db/                  # [EMPTY] schema/seed/lazy init (planned)
│   │   ├── llm/                 # [EMPTY] LiteLLM chat (planned)
│   │   └── services/            # [EMPTY] trade/portfolio logic (planned)
│   ├── tests/
│   │   ├── conftest.py
│   │   ├── market/              # [BUILT] test_*.py per market module
│   │   └── api/ db/ llm/ services/  # [EMPTY] placeholders
│   ├── market_data_demo.py      # Rich terminal demo
│   ├── pyproject.toml           # deps, pytest, ruff config
│   ├── uv.lock
│   ├── README.md
│   └── CLAUDE.md                # backend developer guide
├── frontend/                    # [EMPTY] Next.js static export (planned)
├── planning/                    # specs and design docs
│   ├── PLAN.md                  # full project spec (source of truth)
│   ├── MARKET_DATA_SUMMARY.md   # completed market data summary
│   ├── MARKET_DATA_DESIGN.md    # design + how routes use market layer
│   ├── MARKET_DATA_REVIEW.md
│   └── archive/                 # older market data docs, MASSIVE_API.md
├── test/                        # Playwright install only; no specs yet
├── scripts/                     # [PLANNED] start/stop scripts
├── db/                          # [PLANNED] runtime SQLite volume mount
├── Dockerfile                   # [PLANNED]
├── docker-compose.yml           # [PLANNED]
├── .github/workflows/           # claude.yml, claude-code-review.yml
├── .env.example                 # env var template (real .env gitignored)
├── CLAUDE.md                    # project instructions (imports PLAN.md)
├── README.md
└── LICENSE
```

## Directory Purposes

**`backend/app/market/`:**
- Purpose: All price production, caching, streaming
- Contains: one concern per module (see layout)
- Key files: `interface.py`, `cache.py`, `factory.py`, `stream.py`

**`backend/tests/market/`:**
- Purpose: pytest suite mirroring modules: `test_models.py`, `test_cache.py`, `test_interface.py`, `test_simulator.py`, `test_simulator_source.py`, `test_massive.py`, `test_factory.py`, `test_stream.py`

**`planning/`:**
- Purpose: shared agent contract docs; `PLAN.md` governs unbuilt work

## Key File Locations

**Entry Points:**
- `backend/market_data_demo.py`: runnable demo
- FastAPI `main.py`: not yet created (suggested `backend/app/main.py`)

**Configuration:**
- `backend/pyproject.toml`: dependencies, pytest (`asyncio_mode = "auto"`), ruff (line length 100, rules E,F,I,N,W)
- `.env.example`: env vars (`OPENROUTER_API_KEY`, `MASSIVE_API_KEY`, `LLM_MOCK`); also `MASSIVE_POLL_INTERVAL`, `SIMULATOR_INTERVAL`, `SIMULATOR_EVENT_PROBABILITY`, `SIMULATOR_SEED` read in `backend/app/market/factory.py`

**Core Logic:**
- `backend/app/market/simulator.py`, `backend/app/market/massive_client.py`

**Testing:**
- `backend/tests/` (unit); `test/` (planned Playwright E2E)

## Naming Conventions

**Files:**
- snake_case Python modules: `massive_client.py`, `seed_prices.py`
- Tests: `test_<module>.py` under `backend/tests/<package>/`

**Directories:**
- Lowercase package names with `__init__.py`; test tree mirrors `app/` subpackages

**Code:**
- Classes PascalCase (`PriceCache`), functions snake_case, private helpers `_prefixed`, factories `create_*`, `from __future__ import annotations` at top of modules

## Where to Add New Code

**New REST route:** `backend/app/api/<name>.py`, exposed via a `create_*_router(deps)` factory like `create_stream_router`; tests `backend/tests/api/test_<name>.py`
**Service/business logic (trades, portfolio):** `backend/app/services/`; tests `backend/tests/services/`
**DB schema/seed/init:** `backend/app/db/`; runtime file at top-level `db/finally.db`; tests `backend/tests/db/`
**LLM code:** `backend/app/llm/`; mock path controlled by `LLM_MOCK`; tests `backend/tests/llm/`
**App entry:** `backend/app/main.py` creating one `PriceCache`, one source via `create_market_data_source`, mounting routers, and static frontend at `/`
**New market source:** subclass `MarketDataSource` in `backend/app/market/`, wire in `factory.py`, export in `__init__.py`
**Frontend:** `frontend/` (self-contained Next.js, talks only via `/api/*`)
**E2E:** `test/` with `docker-compose.test.yml`
**Dependencies:** add via `uv` in `backend/pyproject.toml`

## Special Directories

**`backend/.venv/`, `backend/.pytest_cache/`, `backend/.ruff_cache/`, `__pycache__/`:** generated, not committed
**`test/node_modules/`, `test/playwright-report/`, `test/test-results/`:** generated Playwright artifacts
**`.planning/`:** GSD codebase maps (generated docs)
**`db/`:** runtime volume mount (planned); `finally.db` gitignored

---

*Structure analysis: 2026-11-23*
