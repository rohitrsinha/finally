# Domain Pitfalls

**Domain:** AI-powered simulated trading workstation (FastAPI + SSE + SQLite + Next.js static export + LiteLLM/OpenRouter/Cerebras, single Docker container)
**Researched:** 2026-11-23
**Basis:** Read of PROJECT.md, PLAN.md, CONCERNS.md, `backend/app/market/stream.py`, `.gitignore`, and the `test/` directory, plus engineering knowledge of these stacks. No live web or Context7 verification was done in this pass. Confidence is marked per item. Items marked LOW or MEDIUM should be confirmed with a quick spike in the owning phase.

Core value reminder: the live terminal must feel smooth at ~500ms ticks. Pitfalls that threaten that are ranked first.

---

## Critical Pitfalls

### 1. Whole-tree React re-render on every SSE tick
**What goes wrong:** A single `prices` state object (or one context) is updated every 500ms. Every consumer re-renders: watchlist rows, sparklines, heatmap, positions table, header, charts. With 10+ tickers, sparklines and a treemap this produces visible jank, which is the one thing the project cannot afford.
**Why it happens:** The server sends a full snapshot of all tickers per frame (`stream.py` serializes all of `price_cache.get_all()`). The natural client code is `setPrices(JSON.parse(e.data))` in a top-level provider.
**Consequences:** Dropped frames, flash animations that stutter, chart canvases re-created, CPU fan spin on the demo laptop.
**Prevention:**
- Put prices in an external store (Zustand with selectors, or `useSyncExternalStore` over a plain Map). Each row subscribes to its own ticker only. Do not use React Context for tick data.
- Wrap rows and sparklines in `React.memo`. Pass primitives (price, direction), not new objects.
- Keep sparkline history in a ring buffer (about 120 to 300 points per ticker) outside React state. Push in the store, and have the sparkline read it imperatively or via a throttled selector.
- Derive header total value and positions P&L with selectors. Do not recompute inside a top-level component.
- Skip updates when `price` is unchanged for that ticker. The server snapshot contains every ticker even when only some changed.
**Detection:** React DevTools Profiler shows more than a handful of components committing per tick. Chrome Performance panel shows long tasks over 16ms during streaming. Add a dev-only render counter on rows.
**Phase:** Frontend streaming/watchlist phase. Set the store architecture first, before building charts or the treemap on top.
**Confidence:** HIGH (standard React behavior).

### 2. Price flash animation that does not re-trigger (or flashes the wrong color)
**What goes wrong:** Adding a CSS class `flash-up`, then removing it, does not replay if the same class is re-applied within the same frame or if the class is never removed. Two ticks in the same direction in a row show one flash or none. The stale class can also persist so the cell stays green. A flat tick (same price) can re-flash with the previous direction.
**Why it happens:** CSS animations replay only if the animation name changes or the element's class is removed and re-added across a style recalc. Using React state plus `setTimeout` to remove the class leaks timers and races with unmount.
**Consequences:** Flashes appear random or missing. This is highly visible in a demo and E2E tests on flash classes become flaky.
**Prevention:**
- Compare the new price to the previous one on the client. Do not trust `direction` from the server alone, since a snapshot frame may include unchanged tickers whose `direction` is a stale "up" or "down" from an earlier tick. Flash only when `price !== prevRenderedPrice`.
- Use a transition-based approach: on change set the background to the flash color with no transition, force a reflow (or use `requestAnimationFrame` twice), then set it to transparent with `transition: background-color 500ms`. Or use the Web Animations API (`el.animate(...)`) per change, which replays reliably and needs no timer cleanup.
- Alternatively toggle between two animation names (`flash-up-a` / `flash-up-b`) to force a restart.
- Clean up on unmount. Never flash on first render or on the initial snapshot.
- Do the flash imperatively through a ref, not via React state, so the flash does not cause a re-render (ties to pitfall 1).
**Detection:** Manually watch a ticker with a rapid same-direction run. Unit test with a mocked price sequence up, up, down, flat, up and assert on animation start count.
**Phase:** Frontend watchlist phase.
**Confidence:** HIGH.

### 3. Partial-tick frames and per-ticker version bumps cause inconsistent snapshots
**What goes wrong:** `CONCERNS.md` notes that `PriceCache.update` bumps `version` per ticker. The SSE generator polls the version every 0.5s, so a frame can contain some tickers from step N and others from step N-1. Correlated moves (the simulator's sector correlation) look torn. More severely, trades executed at "current price" may use a price from a half-updated cycle.
**Why it happens:** Polling plus non-batched writes. The generator and the simulator loop are not synchronized.
**Consequences:** Cosmetic: watchlist sector moves look out of sync. Functional: P&L and total value can wobble between frames.
**Prevention:**
- Batch: one version bump per simulator step (add a `update_many` on the cache, or bump once at the end of the step). Changing the cache is allowed if tests in `backend/tests/market/` are added first, since the cache is fragile per CONCERNS.md.
- Or accept it for cosmetic reasons but make it a decision, not an accident.
- Frontend: never derive an authoritative total value from SSE frames. Take authoritative portfolio value from `/api/portfolio` after trades, and use SSE for live display only.
**Detection:** Log the number of tickers whose timestamp differs within one frame. Visible tearing on the correlated tech group.
**Phase:** Backend app-assembly phase (when mounting the stream), small change.
**Confidence:** HIGH (documented in CONCERNS.md and visible in code).

### 4. SSE works in the demo script, breaks behind the real app (buffering, gzip, proxies, shutdown hang)
**What goes wrong:**
- Any gzip/compression middleware (`GZipMiddleware`) buffers `text/event-stream` and the client sees nothing until the buffer flushes.
- Uvicorn shutdown hangs because open SSE connections never end. `docker stop` waits 10s and kills the container (SQLite may not be closed cleanly).
- `request.is_disconnected()` polled in a loop only notices the disconnect at the next iteration; with a 0.5s sleep this is fine, but a slow client can make the generator block on writes.
- The `Connection: keep-alive` header is harmless on HTTP/1.1 but is a hop-by-hop header and is invalid on HTTP/2 if a proxy is added later.
- Dev server proxying: `next dev` rewrites buffer SSE. The frontend dev loop may look dead while production works.
**Why it happens:** SSE is easy to get working on localhost with curl and easy to break by adding middleware or a proxy.
**Consequences:** Prices appear to "arrive in bursts", connection dot flaps, container stops slowly, and E2E tests intermittently fail on shutdown.
**Prevention:**
- Do not add `GZipMiddleware`, or exclude `text/event-stream`. Do not add any middleware that wraps the response body (BaseHTTPMiddleware also interferes with streaming and cancellation, so prefer pure ASGI middleware or none).
- Run uvicorn with `--timeout-graceful-shutdown 3` (or similar) so open streams do not stall shutdown, and make the generator exit when an app-level shutdown flag is set.
- Keep `X-Accel-Buffering: no` and `Cache-Control: no-cache` (already present).
- Verify with `curl -N` against the Docker container, not just the dev server.
- For frontend dev, point `EventSource` straight to the backend (`NEXT_PUBLIC_API_BASE` in dev only) or run the built export through FastAPI.
**Detection:** `curl -N localhost:8000/api/stream/prices` shows frames at ~0.5s spacing, not clumped. `docker stop` takes about 10s.
**Phase:** App assembly (backend main) and Docker phases. Add a test that streams through the real ASGI app.
**Confidence:** HIGH for gzip and shutdown; MEDIUM for exact uvicorn flag names (confirm with `uvicorn --help`).

### 5. EventSource named events and reconnection semantics
**What goes wrong:**
- The server sends `event: prices`. `es.onmessage` never fires for named events. Only `addEventListener("prices", ...)` works (already noted in PROJECT.md, but easy to forget in a test mock or a hook).
- On reconnect the browser sends `Last-Event-ID`, and the server sends `id: <version>`. After a server restart, version resets to 0 and IDs go backward; harmless because the server ignores `Last-Event-ID`, but any client logic that drops frames with `id <= lastId` would freeze the UI after a backend restart.
- `EventSource` does not expose HTTP status. If the server returns 5xx or a non-SSE content type, it closes permanently (readyState CLOSED) and does not retry. The status dot then stays red forever.
- React StrictMode double-mounts in dev, opening two connections. Not cleaning up in the effect return leaks connections, and the browser's HTTP/1.1 per-origin limit of 6 connections can starve `fetch` calls.
- Status dot logic: `onopen` means green, `onerror` with readyState CONNECTING means yellow, readyState CLOSED means red and needs manual re-creation.
**Prevention:**
- One shared singleton connection manager (module-level, outside React), reference-counted, with cleanup. Not one `EventSource` per component.
- Do not filter frames by `id`. Use frame arrival as truth.
- Handle CLOSED explicitly: wrap in a reconnect with backoff that creates a new `EventSource`.
- On each (re)connect, the first frame is a full snapshot, so the client self-heals. Keep sending full snapshots, as it makes reconnect trivial.
- Sparkline history: after a reconnect, do not backfill gaps with interpolation. Just continue.
**Detection:** E2E "SSE resilience" scenario: kill and restart the stream (or block via Playwright route abort) and assert the dot goes yellow, then green, and prices resume.
**Phase:** Frontend streaming phase; E2E phase for resilience.
**Confidence:** HIGH.

### 6. StaticFiles mount shadows or breaks `/api`, and Next export routing quirks
**What goes wrong:**
- `app.mount("/", StaticFiles(directory="static", html=True))` registered before routers captures everything, including `/api/*`. APIs return 404 or HTML. Mounts match in registration order, so the static mount must be last.
- Unknown `/api/...` paths fall through to StaticFiles and return the index HTML with status 200 (or a 404 HTML page), which breaks `fetch().json()` error handling in confusing ways.
- Next export emits `foo.html` (or `foo/index.html` when `trailingSlash: true`). `StaticFiles(html=True)` serves `foo/index.html` for `/foo/`, and redirects `/foo` to `/foo/`. A single-page dashboard on `/` avoids most of this, so do not add extra routes.
- Next `_next/` asset paths need `basePath` blank and no `assetPrefix`. `next/image` default loader does not work in export (build error or runtime) unless `images.unoptimized: true`.
- Directory not found at startup: `StaticFiles` raises at mount time if `static/` is missing, so local `uv run` dev crashes unless guarded.
- `Cache-Control` on HTML: stale `index.html` after rebuild referencing deleted hashed chunks gives a blank page.
**Prevention:**
- Register all API routers first, mount static last. Add a catch-all `/api/{path:path}` returning a JSON 404 before the static mount.
- Set `images: { unoptimized: true }`, avoid dynamic routes and server features (route handlers, middleware, `getServerSideProps`, `cookies()`), single page at `/`.
- Guard the mount: only mount if the directory exists (log a warning otherwise).
- Test: a pytest hitting `/api/nonexistent` expects JSON 404; `/` returns HTML; `/api/health` returns JSON.
**Detection:** `next build` fails on server-only features. `curl -i /api/typo` returns text/html.
**Phase:** Backend app assembly (mount order) and Frontend scaffold (`next.config`).
**Confidence:** HIGH (mount order, images); MEDIUM on trailing-slash specifics with the current Next version, so confirm with a built export.

### 7. Chart libraries touching `window` in a Next.js static export
**What goes wrong:** Lightweight Charts (and many canvas libs) reference `window`/`document` on import or creation. In `next build` the page is prerendered, so a top-level import or `createChart` in render throws `window is not defined` or hydration mismatches.
**Prevention:**
- Mark chart components `"use client"` and create the chart only inside `useEffect`. For heavy libs use `next/dynamic(() => import(...), { ssr: false })`.
- Create the chart once (`useRef`), update with `series.update(point)` per tick, not `setData` of the full array and not re-creating the chart on prop change. Re-creation flickers and leaks canvases. Call `chart.remove()` on unmount (StrictMode double-invokes effects, so cleanup must be correct).
- Lightweight Charts requires strictly increasing, unique integer-second timestamps. Ticks at 500ms collapse to the same second, causing "data must be asc ordered by time" errors or silently overwritten points. Bucket by second (update the last point when the second is the same), or use a monotonically increasing index.
- Size handling: containers with zero height at mount produce an empty chart. Use `autoSize: true` or a ResizeObserver, and give the container an explicit height.
- Main chart ticker switch: clear the series and reseed from the client-side history of the newly selected ticker. The client only has history since page load, so show a clear empty state, not a broken chart.
- Recharts (SVG) re-renders its full tree per tick and janks with frequent updates, so prefer Lightweight Charts for tick charts and use Recharts only for the low-frequency P&L chart and the treemap if desired (its Treemap animates and re-renders on prop changes, so disable animation, `isAnimationActive={false}`).
**Detection:** `next build` failure with `window is not defined`; console warnings about time ordering; memory growth when switching tickers.
**Phase:** Frontend charts phase.
**Confidence:** HIGH for window/SSR and Lightweight Charts ordering; MEDIUM on Recharts specifics.

### 8. SQLite concurrency with async FastAPI and background snapshot task
**What goes wrong:**
- The `sqlite3` module is synchronous. Calling it directly in async endpoints blocks the event loop and therefore the SSE generator, so price frames stall during a slow query or lock wait.
- Default journal mode with a snapshot writer and trade writer gives `database is locked` errors. The default busy timeout is 5s in Python's `sqlite3`, but with `isolation_level` defaults and deferred transactions, read-then-write upgrades fail immediately with SQLITE_BUSY (no retry), rather than waiting.
- Lazy init on "first request" races (noted in CONCERNS.md).
- A connection shared across threads (`check_same_thread`) errors, or when disabled, interleaves transactions.
- Trade logic that reads cash, computes, then writes in separate transactions is racy under concurrent requests (double click, LLM trade plus manual trade, two LLM trades in one response).
**Prevention:**
- Initialize schema and seed in the FastAPI lifespan, before serving. Create the `db/` directory if missing. Make seeding idempotent (`INSERT OR IGNORE`).
- Choose one access model and stick to it: either `aiosqlite` (single connection or a small pool) or sync `sqlite3` in `asyncio.to_thread` with a connection per call. For a single-user app either is fine; do not mix them.
- `PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON` on every connection. Use `BEGIN IMMEDIATE` for the trade transaction so the write lock is taken up front.
- Wrap each trade (cash update, position upsert, trade insert, snapshot insert) in one transaction. Serialize trades with an `asyncio.Lock` as well, so price read, validation and write are atomic.
- Snapshot task: catch and log exceptions inside the loop. An unhandled exception silently kills the task forever and the P&L chart flatlines. Use `asyncio.create_task` with a stored reference (otherwise garbage collection can drop it) and cancel it in lifespan shutdown.
- Do not use `--workers > 1` (also breaks PriceCache). Pin `--workers 1` in the Dockerfile CMD.
**Detection:** "database is locked" in logs; SSE stutter during trades; the P&L chart stops advancing after some time.
**Phase:** DB and portfolio phase; snapshot task in app assembly.
**Confidence:** HIGH.

### 9. Float money math, fractional shares and average cost
**What goes wrong:**
- Binary floats accumulate error: `0.1 + 0.2`, selling the entire position leaves `1e-15` shares, so the position never disappears from the table, or "sell all" fails with "insufficient shares" because `quantity > held` by an epsilon.
- Average cost on partial sells is computed wrongly. On a sell, avg cost should stay unchanged (only realized P&L changes). Recomputing it from remaining cost basis or resetting it is a common bug. On buys: `new_avg = (old_qty*old_avg + qty*price) / (old_qty+qty)`.
- Cash going slightly negative (`-0.00000001`) after a buy of "all cash", or rejecting a buy that exactly equals cash because of float noise.
- Price used for the trade differs from what the user saw (price moves between click and fill). Acceptable by spec, but record the actual fill price.
- `PriceCache` rounds to cents (4 decimals under $1), so valuation precision loss is small but real for sub-dollar tickers.
**Prevention:**
- Choose a policy and write it in the plan: store money as REAL per the locked schema, but compute in `Decimal` (or integer cents/micro-units) in the service layer and round on write. Quantize quantity to a fixed precision (for example 6 decimals) and treat `abs(qty) < 1e-9` as zero, deleting the position row.
- Compare with a tolerance: `qty > held + EPS` rejects; `held - qty < EPS` closes the position exactly (set to zero and delete).
- Reject non-finite, zero and negative quantities (`math.isfinite`, `> 0`) at the Pydantic layer (`gt=0`) and add an upper bound.
- Round cash to cents after each trade. Validate `cost <= cash + EPS`.
- Unit tests: buy 0.1 three times then sell all; buy at all cash; sell more than owned; partial sell leaves avg cost unchanged; buy-sell-buy sequences; P&L after a loss.
**Detection:** Position rows with quantity like `2.7e-16`; avg cost drifting after a sell; cash `9999.999999`.
**Phase:** Portfolio/trade service phase (write the tests first).
**Confidence:** HIGH.

### 10. LLM structured output: malformed JSON, hallucinated tickers, partial failures (gpt-oss-120b via OpenRouter and Cerebras)
**What goes wrong:**
- gpt-oss is a reasoning model. Output may include reasoning fields or empty `content` with the answer elsewhere, and `response_format` JSON schema support depends on the provider route. If OpenRouter routes to a provider without structured output support, requests fail or return free text. Requests with `require_parameters` unset can be silently routed to a non-supporting provider.
- Truncation: a low `max_tokens` with reasoning tokens consumed yields cut-off JSON.
- Schema drift: `trades` returned as `null`, as a string, `quantity` as a string (`"10"`) or negative, `side` as "BUY", ticker lowercase, ticker with `$`, company name instead of symbol ("Apple"), or an invented symbol.
- Partial failure: three trades, the second fails (insufficient cash). Order matters, since earlier trades have already executed. The chat reply text written by the LLM before execution says "Bought all three" while one failed, so the message contradicts reality.
- Prompt injection and runaway: the LLM can emit absurd quantities. The model may also trade on a stale portfolio context built before an earlier trade in the same response.
- Retries: auto-retrying a failed LLM call after trades were already applied double-executes.
- Chat history grows unbounded, raising latency and cost.
- LiteLLM call is blocking if using `completion` (not `acompletion`) and freezes the event loop and SSE for the call duration.
**Prevention:**
- Define Pydantic models (`ChatResponse`, `TradeAction` with `side: Literal["buy","sell"]`, `quantity: float gt 0 le cap`, `ticker` validated through `normalize_ticker`), and `watchlist_changes` with `Literal["add","remove"]`. Use `default_factory=list` and coerce null to an empty list.
- Use `litellm.acompletion` with `response_format` set to the schema, `extra_body` provider routing to Cerebras with `allow_fallbacks` per the cerebras-inference skill, a generous `max_tokens`, and a timeout (about 30s). Follow the skill file exactly for model and provider strings.
- Parse defensively: try `model_validate_json`, then strip code fences and extract the first JSON object, and if it still fails return a graceful chat message ("I had trouble...") with no actions, never a 500.
- Execute actions sequentially through the same service functions as manual trades. Collect per-action results (`ok` or `error`) and return them in `actions`. Generate or append the status text from actual results (do not rely on the model's prose), for example append "Failed: insufficient cash for TSLA".
- Unknown tickers: validate a ticker for trades against the price cache (reject if no price). For watchlist adds of a symbol with no data (simulator has no seed price, Massive returns no snapshot), decide the behavior explicitly (reject with message, or the simulator gets a default seed). Check `unpriced_tickers`.
- Never retry after execution has started. Retry only the LLM call before any side effects.
- Truncate history to the last N messages (about 20), and rebuild portfolio context on each request.
- Persist `actions` JSON with per-action results so history renders correctly after reload.
- Mock mode: make `LLM_MOCK` trigger deterministic keyword-based responses (for example "buy" returns one AAPL trade) and also exercise the failure path (insufficient cash) for E2E.
**Detection:** Spike early with real key: 20 varied prompts (including "sell everything", "buy $500 of Apple", nonsense) and log raw responses; count schema failures.
**Phase:** LLM phase. Needs a spike against the real provider; flag for deeper research.
**Confidence:** MEDIUM (generic LLM behavior is well known; gpt-oss/Cerebras/OpenRouter structured-output specifics are LOW until verified with the skill and a live call).

### 11. Docker multi-stage with uv: build and runtime mismatches
**What goes wrong:**
- `uv sync` in the runtime stage creates the venv, but copying `backend/` after sync, or running `uv run` at container start, triggers re-sync or network access at startup. Use `--frozen` and `--no-dev`, and run the venv's `uvicorn` directly.
- `uv.lock` is out of date relative to `pyproject.toml` (new deps added for litellm, aiosqlite, httpx) and `uv sync --frozen` fails or silently misses deps. Lock after each dependency change.
- The `[project.optional-dependencies] dev` extra pattern (`--extra dev`) means a plain `uv sync` omits pytest, which is correct for the image, but the compose test setup must install the extras where tests run.
- Layer cache busting: copying the whole source before installing deps rebuilds all deps on every change. Copy `pyproject.toml` and `uv.lock` first.
- Python 3.13 locally vs 3.12 in the image (CONCERNS.md). Run tests under 3.12 in the build or CI.
- The static export path: Next outputs `out/`, so copy `frontend/out` to the location FastAPI expects (`/app/static` or similar) and match the mount path. Wrong path means the container starts fine but `/` returns 404.
- DB volume path: backend must write to `/app/db/finally.db`, and the working directory and relative paths must match. A named volume mounted over `/app/db` hides any seeded files, which is fine because seeding is lazy, but the directory must be writable by the runtime user.
- `.env` must not be baked into the image. Add `.dockerignore` (node_modules, `.venv`, `__pycache__`, `test/`, `.git`, `db/*.db`, `.env`). Without it the build context includes `test/node_modules` (huge).
- `.env` lookup: the backend reads `.env` from the project root, but inside the container it is passed through `--env-file`. Do not hard-fail if the file is absent.
- No `--platform` consideration: on Apple Silicon, wheels for some packages differ, usually fine.
- Healthcheck: use `/api/health` and install curl or use Python for the check (slim images lack curl).
- Start scripts must be idempotent: `docker rm -f` before `docker run`, check for an existing image, and handle port 8000 in use.
**Prevention:** Build the image early (right after app assembly), not at the end, and run `curl` smoke checks against it. Add `.dockerignore` in the scaffold phase.
**Phase:** Docker phase, but start a skeleton Dockerfile right after backend assembly to avoid last-minute surprises.
**Confidence:** HIGH for general points; MEDIUM for exact uv flags, so confirm with `uv sync --help`.

### 12. Playwright E2E flakiness against a streaming UI, and committed `test/node_modules`
**What goes wrong:**
- Tests assert exact prices or wait on fixed sleeps. Prices change every 500ms (simulator is random), so exact-value assertions fail.
- Asserting "cash decreased by price x qty" uses a stale price. The fill price differs from the displayed price. Assert on relationships (cash decreased, position appears, quantity correct), read the fill price from the trade API response or the positions table.
- `networkidle` never fires because the SSE connection is permanently open. Do not use `waitForLoadState("networkidle")`. Wait for specific elements (`expect(locator).toHaveText`, auto-retrying assertions).
- Flash-animation tests are timing dependent, so assert on a class or `data-` attribute that the app sets deterministically, or test flash in unit tests.
- Seed the simulator via `SIMULATOR_SEED` and use a fixed `SIMULATOR_EVENT_PROBABILITY=0` in the test compose for fewer surprises. Persisted DB state leaks across tests, so use a fresh volume (or an API reset endpoint or test-only fixture) per run, and have tests clean up (sell) or use unique tickers.
- Race at startup: the test container starts before the app is ready. Use compose `depends_on` with `condition: service_healthy` using `/api/health`.
- Treemap and canvas charts: Lightweight Charts renders to canvas, so DOM assertions cannot see data. Assert on the presence of the canvas and on data attributes or an exposed test hook, or check `/api/portfolio/history` has points.
- `test/node_modules`, `playwright-report`, `test-results` are committed (184 files, per CONCERNS.md) despite being in `.gitignore`. Left alone, they cause huge diffs and Playwright version confusion.
**Prevention:**
- First step of the E2E phase (or earlier, in scaffolding): `git rm -r --cached test/node_modules test/playwright-report test/test-results`, add `test/package.json` and lockfile, and verify `git status` is clean after `npm ci`.
- Use `data-testid` attributes on key elements (price cell, cash, positions rows, chat messages, connection dot). Plan them in the frontend phase so E2E does not need brittle selectors.
- Pin the Playwright image tag to the same version as the npm package.
- Configure retries (1 to 2) only in CI, and keep the trace on first retry.
**Detection:** Tests passing locally but failing in compose; random timeouts; test runtime climbing.
**Phase:** Cleanup in the scaffold phase (git rm), E2E phase for the rest; `data-testid` in the frontend phases.
**Confidence:** HIGH.

---

## Moderate Pitfalls

### 13. Watchlist and market source/cache out of sync
**What goes wrong:** Adding a ticker writes the DB but not `source.add_ticker()`, so the watchlist shows no price. Removing a ticker that the user still holds a position in removes pricing, so the position cannot be valued and the heatmap and total value break (or go to zero). Cache removal bumps the version, so SSE shows ticker disappearing.
**Prevention:** One service function performs DB write plus source add/remove. The tracked set is the union of watchlist and held positions, so never stop pricing a held ticker. On startup, `source.start(union)` from the DB, not the hardcoded defaults. Normalize with `normalize_ticker` at the route boundary (400 on `ValueError`). Duplicate add should be idempotent (UNIQUE constraint), not a 500.
**Phase:** Watchlist phase.
**Confidence:** HIGH.

### 14. "Daily change %" is session-relative for the simulator
**What goes wrong:** Per CONCERNS.md, the simulator's reference price is the first price seen this session, so daily change resets to 0% on restart. Looks fine in a demo but contradicts a "daily change" label, and on first load every ticker shows about 0.00%.
**Prevention:** Accept for the demo and label it consistently, or have the simulator pass seeded prices as `reference_price` so values spread. Decide in the watchlist phase; do not hide it as a bug in E2E.
**Phase:** Watchlist/frontend phase (low effort).
**Confidence:** HIGH.

### 15. Snapshot task and chart semantic issues
**What goes wrong:** Snapshots every 30s means a fresh DB shows an empty or one-point P&L chart during the demo. Snapshots after a trade plus the timer can produce duplicate timestamps, and the history grows without bound (2880 rows per day).
**Prevention:** Write an initial snapshot at startup, one after each trade, and downsample or limit the history query (for example the last N points or the last 24h). The frontend needs an empty or "collecting data" state. Handle duplicate timestamps in the chart (see pitfall 7).
**Phase:** Portfolio/charts phase.
**Confidence:** HIGH.

### 16. `request.is_disconnected()` polling and CPU per connection
**What goes wrong:** Each client runs a 0.5s poll loop and serializes the full payload per version change. Fine for one user, but React StrictMode or leaked EventSources multiply connections, and refresh-heavy dev sessions leave zombies until the next send fails.
**Prevention:** Singleton client connection (pitfall 5). Optionally memoize the payload per version in the router (CONCERNS.md). A good first win is cheap, so only do it if profiling shows a need.
**Phase:** Frontend streaming; optional backend optimization.
**Confidence:** HIGH.

### 17. Treemap with empty or tiny portfolios
**What goes wrong:** With no positions, the treemap renders nothing, or crashes with a zero total. Negative or zero-weight nodes break layouts. Colors not clamped make every tile the same shade for small P&L percentages.
**Prevention:** Empty state placeholder; weight by market value (always positive); color scale mapped over a clamped range such as ±5%, with a neutral band near zero; disable animation to prevent per-tick re-layout jitter, and throttle treemap updates (for example every 1 to 2s) instead of per tick.
**Phase:** Frontend portfolio phase.
**Confidence:** MEDIUM.

### 18. Trade bar UX failure modes
**What goes wrong:** Order placed with a lowercase or padded ticker, an empty quantity, or `NaN`. Double-click submits twice. Errors from the API (insufficient cash) swallowed. After a trade, the UI shows stale cash until the next poll.
**Prevention:** Disable the button while in flight, show inline API error text (`detail`), refresh `/api/portfolio` immediately after trades (and after chat actions, since the LLM may have changed state; the chat response should trigger a portfolio and watchlist refetch). Use consistent error shape from FastAPI (`{"detail": ...}`).
**Phase:** Frontend trade/chat phase.
**Confidence:** HIGH.

### 19. Chat panel: loading and inline action rendering
**What goes wrong:** The chat request takes seconds. The panel blocks on a spinner while the user keeps trading. Rendering `actions` JSON that is null for user messages crashes the history list. Auto-scroll jumps while prices tick (if the chat is inside a component that re-renders per tick, see pitfall 1).
**Prevention:** Keep chat state isolated from the price store. Treat `actions` as optional everywhere. Handle request timeout/errors with an assistant-style error bubble.
**Phase:** Frontend chat phase.
**Confidence:** MEDIUM.

### 20. Dependency and tooling drift
**What goes wrong:** `massive>=1.0.0` unpinned lower bound (CONCERNS.md), new deps (`litellm`, `httpx`, DB driver) not locked, `litellm` is a heavy dependency with a large install and slow image build, and some versions have had breaking changes in provider/response shapes.
**Prevention:** Pin `litellm` to a tested version. Run `uv lock` after each dependency change. Pin Node to 20 and commit `package-lock.json`. CI runs `pytest` and `ruff` (currently absent).
**Phase:** Each phase that adds deps; CI in the scaffold phase.
**Confidence:** MEDIUM.

### 21. Next.js dev vs export parity
**What goes wrong:** Things that work in `next dev` fail in the static export: `next/image`, API routes, `rewrites()` (ignored in export, so a dev-only `/api` proxy silently works in dev and not in prod, or vice versa), env vars not prefixed with `NEXT_PUBLIC_` (baked at build time, not runtime).
**Prevention:** Always use relative `/api/*` URLs. Test through the built export served by FastAPI before declaring a frontend phase done. A dev proxy via `rewrites` is OK in dev only, but beware SSE buffering through the dev server (pitfall 4).
**Phase:** Frontend scaffold.
**Confidence:** HIGH.

---

## Minor Pitfalls

### 22. Stale `__pycache__` and empty stub packages
Delete `backend/app/{api,db,llm,services}` stale dirs (`git clean -fdX backend/app`) before scaffolding so orphan `.pyc` files do not mask missing modules. **Phase:** scaffold.

### 23. Secrets in logs and errors
Do not log the OpenRouter or Massive keys. LiteLLM verbose or debug logging can print request headers. Keep `litellm.set_verbose` off. `.env.example` committed, `.env` ignored. **Phase:** LLM.

### 24. Time handling
Store ISO-8601 UTC strings with an explicit `Z` or offset (`datetime.now(timezone.utc)`). Naive local timestamps make the P&L chart axis wrong across timezones, and Lightweight Charts expects UTC seconds. **Phase:** DB.

### 25. CORS and trailing slash on API routes
FastAPI redirects `/api/watchlist/` to `/api/watchlist` (307) by default, which can drop POST bodies in some clients. Define routes without trailing slashes and call them identically from the frontend. **Phase:** API.

### 26. Windows scripts
PowerShell scripts diverge from the bash scripts (path separators for the volume, `--env-file` quoting, execution policy). They are hard to test without Windows, so keep them minimal and mirror the bash logic line by line. **Phase:** scripts.

### 27. CI absent
Nothing runs `pytest`/`ruff` on PRs, so regressions in the 155 market tests can go unnoticed as new code lands. Add a simple workflow early. **Phase:** scaffold.

---

## Phase-Specific Warnings

| Phase Topic | Likely Pitfall | Mitigation |
|-------------|---------------|------------|
| Scaffold/cleanup | Committed `test/node_modules`, stale `__pycache__`, no `.dockerignore`, no CI | `git rm --cached`, `git clean -fdX backend/app`, add `.dockerignore`, add pytest/ruff workflow (22, 12, 27) |
| DB + schema | Lazy-init race, locked DB, naive timestamps | Init in lifespan, WAL + busy_timeout, UTC ISO strings (8, 24) |
| Portfolio/trade service | Float drift, avg cost on sell, epsilon dust positions, racy trades | Decimal or quantized math, tolerance compare, `BEGIN IMMEDIATE` + lock, tests first (9, 8) |
| Watchlist | DB and market source out of sync, unpriced tickers, removing held tickers | Single service function, tracked set = watchlist union positions (13) |
| LLM chat | Malformed or hallucinated output, partial failure, blocking call, retries after execution | Pydantic schema, `acompletion`, per-action results, server-written status text, spike with real key (10) |
| App assembly (main.py) | Static mount shadows `/api`, middleware breaks SSE, shutdown hang, snapshot task dies silently | Mount last, no gzip/BaseHTTPMiddleware, graceful shutdown timeout, task with try/except (4, 6, 8) |
| Frontend scaffold | `next/image`, rewrites, env baked at build | `images.unoptimized`, relative URLs, test via built export (6, 21) |
| Frontend streaming + watchlist | Re-render storms, flash not re-triggering, EventSource leak and CLOSED state | External store with selectors, imperative flash, singleton connection with reconnect (1, 2, 5) |
| Frontend charts | `window` at SSR, duplicate timestamps, chart re-creation, treemap jitter | Client-only effect creation, per-second bucketing, `series.update`, throttle treemap (7, 17) |
| Frontend trade + chat | Double submit, stale state after LLM actions | Disable in flight, refetch after trade or chat (18, 19) |
| Docker | Lockfile drift, wrong static path, runtime `uv run` re-sync, writable volume, 3.12 vs 3.13 | `--frozen`, copy lock first, build early, run venv uvicorn with `--workers 1` (11) |
| E2E | `networkidle` with SSE, price-exact assertions, shared DB state, startup race | Auto-retrying assertions, relational checks, fresh volume, healthcheck gating, `data-testid` (12) |

## Research Flags for Roadmap

- Needs deeper research or a spike: LLM structured output through OpenRouter and Cerebras with gpt-oss-120b (10); Lightweight Charts versus Recharts choice and 500ms update behavior (7); uvicorn graceful shutdown with SSE (4).
- Standard patterns, unlikely to need research: SQLite WAL and transactions (8), float money handling (9), Docker multi-stage (11), static mount ordering (6).

## Sources

- Project files read: `.planning/PROJECT.md`, `planning/PLAN.md`, `.planning/codebase/CONCERNS.md`, `backend/app/market/stream.py`, `backend/CLAUDE.md`, `.gitignore`, `test/` listing (HIGH confidence for project-specific facts).
- Library and platform behavior (React rendering, EventSource spec, Starlette mount order and StaticFiles, SQLite WAL, Lightweight Charts time ordering, Next export limits, Playwright and SSE `networkidle`): engineering knowledge, not re-verified online in this pass (HIGH to MEDIUM, as marked per item).
- gpt-oss-120b / OpenRouter / Cerebras structured-output specifics: not verified (LOW), validate with the cerebras-inference skill and a live spike.
