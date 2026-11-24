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
| Market data (simulator, Massive client, price cache, SSE stream) | ✅ Built: batched cache writes added in Phase 1 |
| Database, watchlist API, health, read-only portfolio API | ✅ Phase 1 |
| Frontend: live streaming terminal (watchlist, flashes, sparklines, main chart, header) | ✅ Phase 1 |
| Trading, positions, heatmap, P&L chart | ⏳ Phase 2 |
| AI chat (LLM integration) | ⏳ Phase 3 |
| Final Dockerfile, start/stop scripts, E2E tests | ⏳ Phase 4 (skeleton Dockerfile exists, not yet built) |

See **Running locally (Phase 1)** below to run the app and tests today.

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

Market data demo (terminal dashboard of simulated prices):

```bash
cd backend && uv run market_data_demo.py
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
