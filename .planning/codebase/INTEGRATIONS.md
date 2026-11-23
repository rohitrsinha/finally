# External Integrations

**Analysis Date:** 2026-11-23

## APIs & External Services

**Market Data (implemented):**
- Massive (formerly Polygon.io) REST API - optional real stock prices
  - SDK/Client: `massive` package (`RESTClient`, `SnapshotMarketType`), `backend/app/market/massive_client.py`
  - Call: `get_snapshot_all(...)` polled on an interval (default 15s, min 2s) for the union of watched tickers; snapshots parsed by `parse_snapshot()` (last trade -> minute bar -> day bar -> prev close fallback)
  - Auth: `MASSIVE_API_KEY` (selects source in `backend/app/market/factory.py`; empty/absent means built-in GBM simulator, `backend/app/market/simulator.py`)
  - Tuning: `MASSIVE_POLL_INTERVAL`

**LLM (planned, not implemented):**
- OpenRouter via LiteLLM, model `openrouter/openai/gpt-oss-120b` with Cerebras inference provider, structured outputs (see `planning/PLAN.md` section 9)
  - Auth: `OPENROUTER_API_KEY`
  - Mock mode: `LLM_MOCK=true` for deterministic responses
  - Target location: `backend/app/llm/` (currently empty)

## Data Storage

**Databases:**
- SQLite (planned, not implemented) - single file `db/finally.db`, lazy init and seed; schema in `planning/PLAN.md` section 7
  - Connection: file path, no env var
  - Target location: `backend/app/db/` (currently empty)

**File Storage:**
- Local filesystem only (planned Docker volume `finally-data` mounted at `/app/db`)

**Caching:**
- In-memory price cache `PriceCache` in `backend/app/market/cache.py` (latest price, previous price, timestamp per ticker); written by the simulator or Massive poller, read by SSE

## Authentication & Identity

**Auth Provider:**
- None. Single-user, no login; `user_id` hardcoded to `"default"` in the planned schema.

## Monitoring & Observability

**Error Tracking:**
- None

**Logs:**
- Python stdlib `logging` (`logging.getLogger(__name__)` per module)

## CI/CD & Deployment

**Hosting:**
- Planned: Docker container (optionally AWS App Runner / Render); not yet present

**CI Pipeline:**
- GitHub Actions, `.github/workflows/`:
  - `claude-code-review.yml` - Claude Code PR review (secret `CLAUDE_CODE_OAUTH_TOKEN`)
  - `claude.yml` - Claude Code on issue/PR comments
- No test/lint workflow for the application code

## Environment Configuration

**Required env vars:**
- `OPENROUTER_API_KEY` (for planned chat feature)

**Optional env vars:**
- `MASSIVE_API_KEY`, `LLM_MOCK`, `MASSIVE_POLL_INTERVAL`, `SIMULATOR_INTERVAL`, `SIMULATOR_EVENT_PROBABILITY`, `SIMULATOR_SEED`

**Secrets location:**
- `.env` at repo root (gitignored, present locally only; contents not documented); `.env.example` is the committed template. GitHub Actions secret `CLAUDE_CODE_OAUTH_TOKEN` for workflows.

## Webhooks & Callbacks

**Incoming:**
- None. Client-facing streaming only: `GET /api/stream/prices` (SSE, `text/event-stream`, built by `create_stream_router()` in `backend/app/market/stream.py`)

**Outgoing:**
- None

---

*Integration audit: 2026-11-23*
