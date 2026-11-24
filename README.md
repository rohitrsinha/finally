# FinAlly — AI Trading Workstation

A visually stunning AI-powered trading workstation that streams live market data, simulates portfolio trading, and integrates an LLM chat assistant that can analyze positions and execute trades via natural language.

Built entirely by coding agents as a capstone project for an agentic AI coding course.

## Features

- **Live price streaming** via SSE with green/red flash animations
- **Simulated portfolio** — $10k virtual cash, market orders, instant fills
- **Portfolio visualizations** — heatmap (treemap), P&L chart, positions table
- **AI chat assistant** — analyzes holdings, suggests and auto-executes trades
- **Watchlist management** — track tickers manually or via AI
- **Dark terminal aesthetic** — Bloomberg-inspired, data-dense layout

## Architecture

Single Docker container serving everything on port 8000:

- **Frontend**: Next.js (static export) with TypeScript and Tailwind CSS
- **Backend**: FastAPI (Python/uv) with SSE streaming
- **Database**: SQLite with lazy initialization
- **AI**: LiteLLM → OpenRouter (Cerebras inference) with structured outputs
- **Market data**: Built-in GBM simulator (default) or Massive API (optional)

## Status

| Component | State |
|---|---|
| Market data (simulator, Massive client, price cache, SSE stream) | ✅ Built and reviewed: 155 tests, 99% coverage. See `planning/MARKET_DATA_SUMMARY.md` |
| Database, portfolio/watchlist/chat APIs, LLM integration | ⏳ Not started |
| Frontend | ⏳ Not started |
| Dockerfile, start/stop scripts, E2E tests | ⏳ Not started |

The Quick Start below describes the target workflow. It needs the Dockerfile, which isn't written yet. For now you can run the backend tests and the market data demo:

```bash
cd backend
uv sync --extra dev
uv run --extra dev pytest          # 155 tests
uv run market_data_demo.py         # live terminal dashboard of simulated prices
```

## Running locally (Phase 1)

Build the static frontend, then serve it with the backend on one port:

```bash
cd frontend && npm ci && npm run build
cd ../backend && uv sync --extra dev
uv run uvicorn app.main:create_app --factory --port 8000 --timeout-graceful-shutdown 3
# Open http://localhost:8000
```

Tests:

```bash
cd backend && uv run --extra dev pytest -q
cd frontend && npx vitest run
```

Docker (skeleton image; finalized in Phase 4):

```bash
docker build -t finally .
docker run --rm -v finally-data:/app/db -p 8000:8000 --env-file .env finally
```

## Quick Start (target)

```bash
# Clone and configure
cp .env.example .env
# Add your OPENROUTER_API_KEY to .env

# Run with Docker
docker build -t finally .
docker run -v finally-data:/app/db -p 8000:8000 --env-file .env finally

# Open http://localhost:8000
```

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `OPENROUTER_API_KEY` | Yes | OpenRouter API key for AI chat |
| `MASSIVE_API_KEY` | No | Massive (Polygon.io) key for real market data; omit to use simulator |
| `LLM_MOCK` | No | Set `true` for deterministic mock LLM responses (testing) |

Optional market data tuning (`MASSIVE_POLL_INTERVAL`, `SIMULATOR_INTERVAL`, `SIMULATOR_EVENT_PROBABILITY`, `SIMULATOR_SEED`) is documented in `.env.example` and `backend/CLAUDE.md`.

## Project Structure

```
finally/
├── frontend/    # Next.js static export
├── backend/     # FastAPI uv project
├── planning/    # Project documentation and agent contracts
├── test/        # Playwright E2E tests
├── db/          # SQLite volume mount (runtime)
└── scripts/     # Start/stop helpers
```

## License

See [LICENSE](LICENSE).
