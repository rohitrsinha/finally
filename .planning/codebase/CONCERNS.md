# Codebase Concerns

**Analysis Date:** 2026-11-23

## Tech Debt

**Most of the product is unbuilt (largest gap):**
- Issue: Only the market data subsystem exists. `frontend/` is an empty directory. The backend has no FastAPI app entry point, no DB layer, no portfolio/trade logic, no watchlist/chat/health routes, no LLM integration, no Dockerfile, no `scripts/`, and no `db/` volume dir (all specified in `planning/PLAN.md` sections 4, 8, 9, 11).
- Files: `backend/app/market/` (only implemented package), `backend/app/__init__.py` (1 line)
- Impact: Nothing is runnable end-to-end. `create_stream_router()` in `backend/app/market/stream.py` is not mounted by any app.
- Fix approach: Build in dependency order: `backend/app/db/` (schema and lazy init) then portfolio service then API routers then LLM (`LLM_MOCK` first) then `main.py` (lifespan starts the market source and the 30s snapshot task, mounts static files) then frontend then Dockerfile and scripts.

**Dependencies missing from `backend/pyproject.toml` for planned work:**
- Issue: No `litellm`, no DB or async-SQLite driver, and no `httpx` for FastAPI TestClient. `massive>=1.0.0` is an unpinned lower bound.
- Files: `backend/pyproject.toml`, `backend/uv.lock`
- Impact: Each new layer needs a lockfile update. The Massive SDK shape (`RESTClient`, snapshot response fields) could drift on a minor release. `massive_client.py` is only tested against mocks, never the real SDK call (coverage gap at the real SDK call line).
- Fix approach: Add deps with the chat/DB phases, and consider an upper bound or compatible-release pin on `massive`.

**Stale compiled artifacts for deleted modules:**
- Issue: `backend/app/api/__pycache__/{chat,watchlist,portfolio,health}*.pyc`, `backend/app/db/__pycache__/repository*.pyc`, plus `backend/app/llm/` and `backend/app/services/` exist on disk with no source. They are gitignored, so they do not leak into git, but they suggest earlier code was removed.
- Files: `backend/app/api/`, `backend/app/db/`, `backend/app/llm/`, `backend/app/services/`
- Impact: Empty package dirs may be mistaken for existing modules. Python can import orphaned `.pyc` files only from legacy layouts, so the risk is low.
- Fix approach: Delete these directories (`git clean -fdX backend/app`) before scaffolding, so structure starts clean.

**Test tooling artifacts committed in git:**
- Issue: 184 files under `test/` are tracked, including `test/node_modules/**`, `test/playwright-report/index.html`, and `test/test-results/.last-run.json`. `.gitignore` lists `node_modules`, `playwright-report`, and `test-results`, so these were committed before the ignore rules took effect (or force-added). No actual test specs, `docker-compose.test.yml`, or `package.json` are tracked.
- Files: `test/node_modules/`, `test/playwright-report/`, `test/test-results/`
- Impact: Repo bloat and noisy diffs. There are no real E2E tests (PLAN section 12).
- Fix approach: `git rm -r --cached test/node_modules test/playwright-report test/test-results`, add `test/package.json` and a lockfile, then write specs and `test/docker-compose.test.yml`.

**Market data code is duplicated in design docs:**
- Issue: `planning/MARKET_DATA_DESIGN.md` and `planning/MARKET_DATA_REVIEW.md` duplicate the copies in `planning/archive/`.
- Impact: Docs can diverge. Low priority.
- Fix approach: Keep a single canonical copy.

## Known Bugs

**No open bugs recorded.**
- `planning/MARKET_DATA_REVIEW.md` lists 11 findings (3.1 to 3.11, including the Massive empty-watchlist busy loop at `backend/app/market/massive_client.py`) and states all were fixed on `fix/market-data-review-round2`. This analysis did not re-run the tests to re-verify. Run `cd backend && uv run --extra dev pytest` before depending on that claim.

## Security Considerations

**No authentication, by design:**
- Risk: All planned `/api/*` endpoints, including trade execution and chat, will be unauthenticated. If the container is exposed beyond localhost (the AWS App Runner/Render stretch goal in PLAN section 11), anyone can trade and can spend the user's OpenRouter quota via `/api/chat`.
- Files: planned `backend/app/api/*`
- Current mitigation: Single-user local use; bind to localhost via the Docker port mapping.
- Recommendations: Document localhost-only use, and add an optional shared-token check before any cloud deploy.

**LLM auto-execution of trades:**
- Risk: LLM output triggers trades/watchlist changes with no confirmation (PLAN section 9). Malformed or adversarial model output (quantity negative or NaN, unknown ticker) could corrupt portfolio state.
- Recommendations: Validate LLM-provided tickers, sides, and quantities with the same code path as manual trades (positive, finite, known ticker, enough cash or shares). Use Pydantic models for the structured output schema. Cap the quantity.

**Secrets handling:**
- `.env` is gitignored (`.gitignore` line 138); `.env.example` is committed. `OPENROUTER_API_KEY` and `MASSIVE_API_KEY` are passed through env vars. `backend/app/market/massive_client.py` keeps the key in `self._api_key`. Do not log it or include it in error text.
- GitHub workflows `.github/workflows/claude.yml` and `claude-code-review.yml` use `secrets.CLAUDE_CODE_OAUTH_TOKEN`, with `id-token: write`. Review the trigger scope, since any commenter mentioning `@claude` can invoke the action.

**SSE connection exhaustion:**
- Risk: `backend/app/market/stream.py` has no cap on concurrent connections. Each connection polls every 0.5s and serializes the full snapshot (`json.dumps` per client per version change).
- Recommendation: Acceptable for single user. For multi-user, cache the serialized payload per cache version.

## Performance Bottlenecks

**Per-client JSON serialization in SSE:**
- Problem: `generate_price_events` rebuilds and serializes the entire ticker dict for each connected client on each version bump.
- Files: `backend/app/market/stream.py`
- Cause: No shared encoding per cache version.
- Improvement path: Memoize `(version, payload)` on the router.

**Frequent version bumps and polling-based SSE:**
- Problem: The SSE generator polls `price_cache.version` every `interval` instead of being notified, and `PriceCache.update` bumps the version per ticker, so a frame can go out mid-cycle with only some tickers updated (partial-tick snapshot).
- Files: `backend/app/market/cache.py`, `backend/app/market/stream.py`
- Improvement path: Batch updates (single version bump per simulator step) or use an `asyncio.Event`.

**Synchronous Massive SDK in a thread:**
- `asyncio.to_thread(self._fetch_snapshots, tickers)` in `backend/app/market/massive_client.py` uses the default executor. A hung request is bounded only by the 5s connect and 10s read timeouts. The free tier allows 5 calls/min, so the 15s default poll is the floor.

## Fragile Areas

**Simulator and cache semantics other layers will depend on:**
- Files: `backend/app/market/simulator.py`, `backend/app/market/cache.py`, `backend/app/market/models.py`
- Why fragile: `PriceCache` rounds to cents (`round_price`), so sub-dollar prices lose precision (review item 3.7). The simulator never passes `reference_price`, so "daily change %" is change since process start, not since the previous close, and it resets on every restart. Trade fills should read prices from `PriceCache.get()`, and they can race against the background writer. Locking is a `threading.Lock`, which is fine, but multi-step read-modify-write across tickers is not atomic.
- Safe modification: Add tests in `backend/tests/market/` before changing the semantics. Keep `PriceUpdate.to_dict()` stable, since the frontend contract depends on it.

**Ticker normalization and unknown tickers:**
- Watchlist adds of arbitrary tickers (via UI or LLM) must be accepted by both sources. The simulator needs a seed price for unknown tickers (`backend/app/market/seed_prices.py`), and Massive may return no snapshot (tracked as `unpriced_tickers`). Trades on a ticker with no cached price must be rejected explicitly.

**Python version skew:**
- The local venv runs Python 3.13, while the planned Dockerfile targets 3.12. `backend/pyproject.toml` has `requires-python = ">=3.12"`. Run the tests on 3.12 once a Dockerfile exists.

**Lazy DB init plus concurrency (future):**
- PLAN section 7 calls for "lazy initialization on first request". Concurrent first requests could race on schema creation. Prefer initializing in the FastAPI lifespan, and enable WAL for SQLite since the snapshot task, SSE, and trade requests all touch the DB.

## Scaling Limits

**Single process, in-memory state:**
- Current capacity: One uvicorn worker, single user, about 10 tickers.
- Limit: `PriceCache` and the market source are per-process, so running multiple workers would give each its own simulator with divergent prices. SQLite supports one writer at a time.
- Scaling path: Keep `--workers 1`. For multi-user, move the cache to Redis or a shared service.

## Dependencies at Risk

**`massive` SDK (Polygon.io rebrand):**
- Risk: Young package name, loose version bound (`>=1.0.0`). Response field names are mocked in `backend/tests/market/test_massive.py`.
- Migration plan: Isolate behind `MarketDataSource` (`backend/app/market/interface.py`). Raw `httpx` calls to the REST API are a fallback.

## Missing Critical Features

**Everything from PLAN.md outside market data:** portfolio and trade endpoints, watchlist CRUD, chat with LLM and mock mode, DB schema and seed, snapshot background task, static file serving, frontend, Docker packaging, start/stop scripts, and E2E tests. See Tech Debt above for build order.

## Test Coverage Gaps

**No tests for any non-market code (it does not exist yet):**
- `backend/tests/` only covers `backend/tests/market/` (130 tests, 98% coverage reported in `planning/MARKET_DATA_REVIEW.md`).
- Untested: the real Massive SDK call path, SSE route body under a real server (verified only manually per the review), and the `CancelledError` path in `stream.py`.
- No frontend unit tests and no Playwright specs in `test/`.
- Priority: High for portfolio math and trade validation when written (cash, oversell, fractional shares), Medium for the rest.

**No CI for tests or lint:**
- `.github/workflows/` only contains the Claude Code action and Claude review workflows. Nothing runs `pytest` or `ruff` on PRs. The review notes 3 test files fail `ruff format --check` at the time of that review (item 3.10, reported fixed).
- Priority: Medium. Add a workflow running `uv run --extra dev pytest` and `ruff check` in `backend/`.

---

*Concerns audit: 2026-11-23*
