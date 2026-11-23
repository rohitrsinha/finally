# Technology Stack

**Analysis Date:** 2026-11-23

## Languages

**Primary:**
- Python >=3.12 (`backend/pyproject.toml`, ruff target `py312`) - all backend code in `backend/app/`

**Secondary:**
- TypeScript (planned) - Next.js frontend in `frontend/` (directory currently empty)
- TypeScript tooling only in `test/node_modules` (Playwright, typescript); no committed test sources or `package.json` yet

## Runtime

**Environment:**
- Python 3.12+ (asyncio-based; no `.python-version` file)
- Planned: Docker multi-stage (Node 20 slim -> Python 3.12 slim); no `Dockerfile` exists yet

**Package Manager:**
- uv (Python) - `backend/pyproject.toml`
- Lockfile: present (`backend/uv.lock`)
- npm (planned for frontend): not yet present

## Frameworks

**Core:**
- FastAPI >=0.115 (locked 0.128.7) - REST + SSE; only the SSE router exists (`backend/app/market/stream.py`)
- Uvicorn[standard] >=0.32 (locked 0.40.0) - ASGI server
- Planned: Next.js static export (`output: 'export'`), Tailwind CSS, Lightweight Charts or Recharts (per `planning/PLAN.md`)

**Testing:**
- pytest >=8.3 (locked 9.0.2), pytest-asyncio >=0.24 (locked 1.3.0, `asyncio_mode = "auto"`), pytest-cov >=5.0 - config in `backend/pyproject.toml`
- Playwright (planned E2E, `test/`); only `node_modules` present

**Build/Dev:**
- hatchling - build backend (wheel packages = `["app"]`)
- ruff >=0.7 (locked 0.15.0) - lint rules `E,F,I,N,W`, line-length 100, `E501` ignored
- `backend/market_data_demo.py` - Rich-based terminal demo of the market data stream

## Key Dependencies

**Critical:**
- `massive` >=1.0 (locked 2.2.0) - Massive (Polygon.io) REST client (`RESTClient`), used in `backend/app/market/massive_client.py`
- `numpy` >=2.0 (locked 2.4.2) - GBM simulation math in `backend/app/market/simulator.py`

**Infrastructure:**
- `rich` >=13 (locked 14.3.2) - terminal UI for `backend/market_data_demo.py`
- Planned, not yet in `pyproject.toml`: `litellm` (LLM via OpenRouter), SQLite access (stdlib `sqlite3` or similar)

## Configuration

**Environment:**
- `.env` at project root (gitignored; not read). `.env.example` committed and documents the variables.
- Variables: `OPENROUTER_API_KEY`, `MASSIVE_API_KEY`, `LLM_MOCK`, plus optional tuning `MASSIVE_POLL_INTERVAL`, `SIMULATOR_INTERVAL`, `SIMULATOR_EVENT_PROBABILITY`, `SIMULATOR_SEED`
- Market data env parsing: `MarketDataConfig.from_env()` in `backend/app/market/factory.py` (poll interval floor 2s, simulator interval floor 0.05s, event probability clamped 0-1, invalid values fall back to defaults with a warning)

**Build:**
- `backend/pyproject.toml` (deps, pytest, ruff, coverage)
- `backend/uv.lock`

## Platform Requirements

**Development:**
- Python 3.12+, uv
- Run tests: `cd backend && uv run pytest`
- Stub package dirs exist but are empty: `backend/app/api/`, `backend/app/db/`, `backend/app/llm/`, `backend/app/services/`

**Production:**
- Planned: single Docker container on port 8000, SQLite at `db/finally.db` via volume; not yet built (no `Dockerfile`, `scripts/`, or `docker-compose.yml`)

---

*Stack analysis: 2026-11-23*
