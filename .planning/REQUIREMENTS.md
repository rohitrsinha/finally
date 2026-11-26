# Requirements: FinAlly — AI Trading Workstation

**Defined:** 2026-11-23
**Core Value:** The live terminal feel: prices stream smoothly at ~500ms ticks with green/red flashes, progressively-filling sparklines, and a live-updating header — no jank.

**Contract:** `planning/PLAN.md` is locked. Requirements below implement it; deviations are listed explicitly under "Recorded Deviations".

## v1 Requirements

### Foundation & Cleanup

- [x] **FND-01**: Repo is clean for scaffolding — committed `test/node_modules`, `test/playwright-report`, `test/test-results` are untracked; stale `__pycache__`-only stub packages are removed; `.dockerignore` exists
- [x] **FND-02**: `PriceCache` bumps its version once per simulator step (batched update), so every SSE frame reflects a single consistent step — regression tests written first, existing 155 market tests still pass

### Persistence

- [x] **DB-01**: On startup the backend creates `db/finally.db` with the PLAN.md §7 schema (all tables carry `user_id="default"`) if missing or empty, with no manual migration step
- [x] **DB-02**: A fresh database is seeded with the default user (cash $10,000) and the 10 default watchlist tickers (AAPL, GOOGL, MSFT, AMZN, TSLA, NVDA, META, JPM, V, NFLX)
- [x] **DB-03**: Data (cash, positions, trades, watchlist, snapshots, chat) persists across container restarts via the volume-mounted SQLite file

### Portfolio & Trading

- [x] **PORT-01**: User can buy shares of a ticker with a market order (`POST /api/portfolio/trade`) that fills instantly at the current cached price; cash decreases and the position (quantity, weighted avg cost) is created or updated
- [x] **PORT-02**: User can sell shares they own with a market order; cash increases, avg cost is unchanged, and the position row is removed when fully sold (no dust positions)
- [x] **PORT-03**: Fractional share quantities are supported; non-positive, non-finite, or absurd quantities are rejected
- [x] **PORT-04**: Trades are rejected with a clear error for insufficient cash, insufficient shares, or a ticker with no current price
- [x] **PORT-05**: Every executed trade is appended to the `trades` log
- [x] **PORT-06**: User can fetch the portfolio (`GET /api/portfolio`): cash, positions with current price and unrealized P&L ($ and %), total value
- [x] **PORT-07**: Portfolio value is snapshotted every 30 seconds by a background task and immediately after each trade
- [x] **PORT-08**: User can fetch portfolio value history (`GET /api/portfolio/history`) for the P&L chart

### Watchlist

- [x] **WATCH-01**: User can view the watchlist with latest prices (`GET /api/watchlist`)
- [x] **WATCH-02**: User can add a ticker (`POST /api/watchlist`); it is normalized, persisted, and starts streaming prices
- [x] **WATCH-03**: User can remove a ticker (`DELETE /api/watchlist/{ticker}`)
- [x] **WATCH-04**: Tickers tracked by the market data source are the union of the watchlist and held positions, so a held-but-unwatched ticker keeps a live price for valuation
- [x] **WATCH-05**: Adding a ticker with no available price is allowed but shows a pending state; trading it is rejected until a price exists

### Streaming & App Shell

- [x] **APP-01**: A single FastAPI app on port 8000 serves `/api/*` REST, `GET /api/stream/prices` SSE, and the static Next.js export, with unknown `/api/*` paths returning JSON 404
- [x] **APP-02**: `GET /api/health` returns a healthy status for Docker/E2E gating
- [x] **APP-03**: The SSE stream never stalls under load — no blocking DB or LLM calls on the event loop; shutdown does not hang on open SSE connections

### AI Chat (Backend)

- [x] **CHAT-01**: User can send a chat message (`POST /api/chat`) and receive a complete JSON response with the assistant message and the actions executed
- [x] **CHAT-02**: The LLM call uses LiteLLM → OpenAI `openai/gpt-4.1-mini` with structured output `{message, trades, watchlist_changes}`, with portfolio context (cash, positions + P&L, watchlist + live prices, total value) and recent history in the prompt
- [x] **CHAT-03**: Trades requested by the AI auto-execute through the same validation path as manual trades; each action's success or failure (with reason) is reported back individually
- [x] **CHAT-04**: Watchlist changes requested by the AI auto-execute and are reported back individually
- [x] **CHAT-05**: Malformed or invalid LLM output (bad JSON, null/invalid tickers, unknown sides) degrades gracefully to a user-visible message, never a 500
- [x] **CHAT-06**: User and assistant messages (with executed actions) are stored in `chat_messages`
- [x] **CHAT-07**: User can retrieve recent chat history (`GET /api/chat/history`) so the chat panel restores on page load
- [x] **CHAT-08**: With `LLM_MOCK=true`, chat returns deterministic mock responses (including a trade, a watchlist change, and a failure path) without calling OpenAI

### Frontend — Terminal Core

- [x] **UI-01**: User opens `http://localhost:8000` and sees a dark, dense, terminal-style layout (PLAN.md colors: `#0d1117`/`#1a1a2e`, accent `#ecad0a`, blue `#209dd7`, purple `#753991` submit buttons), desktop-first and functional on tablet
- [x] **UI-02**: Watchlist panel shows each ticker with current price, daily change %, and a sparkline that fills progressively from the SSE stream since page load
- [x] **UI-03**: Prices flash green on uptick / red on downtick, fading over ~500ms, re-triggering reliably on every change, with no flash storm on reconnect
- [x] **UI-04**: Streaming stays smooth at ~500ms ticks for all watched tickers — only changed rows re-render (single SSE connection feeding an external store)
- [x] **UI-05**: Header shows live-updating total portfolio value, cash balance, and a connection status dot (green connected / yellow reconnecting / red disconnected)
- [x] **UI-06**: Clicking a ticker in the watchlist shows a larger price-over-time chart for it in the main chart area (defaults to the first ticker)
- [x] **UI-07**: User can add and remove watchlist tickers from the UI
- [x] **UI-08**: Trade bar (ticker, quantity, buy, sell) executes market orders instantly with no confirmation dialog and shows inline errors
- [x] **UI-09**: Positions table shows ticker, quantity, avg cost, current price, unrealized P&L, and % change, updating live with prices
- [x] **UI-10**: Panels show sensible loading and empty states (no NaN or `$0.00` flashes on load)

### Frontend — Portfolio Visuals & Chat

- [x] **VIS-01**: Portfolio heatmap (treemap) shows each position sized by portfolio weight and colored by P&L (green profit / red loss), with an empty state when no positions exist
- [x] **VIS-02**: P&L chart shows total portfolio value over time from snapshots, with the $10,000 starting baseline
- [x] **AIUI-01**: Docked, collapsible AI chat panel with message input, scrolling history (restored on load), and a loading indicator while awaiting the response
- [x] **AIUI-02**: Trades and watchlist changes executed by the AI appear inline in the chat as confirmations (success and failure with reason)
- [x] **AIUI-03**: After a chat action or manual trade, portfolio, positions, watchlist, and visuals refresh without a page reload
- [x] **AIUI-04**: Chat panel offers clickable suggestion chips (e.g. "Analyze my portfolio", "Buy 5 NVDA") that send a prompt

### Packaging & Scripts

- [x] **OPS-01**: A multi-stage Dockerfile (Node 22 build stage → Python 3.12 + uv) produces a single image that serves the full app on port 8000
- [x] **OPS-02**: `docker run -v finally-data:/app/db -p 8000:8000 --env-file .env finally` starts the app with persistent data; optional `docker-compose.yml` wraps it
- [x] **OPS-03**: `scripts/start_mac.sh` / `stop_mac.sh` build-if-needed, run/stop the container idempotently, print the URL, and keep the volume on stop
- [x] **OPS-04**: `scripts/start_windows.ps1` / `stop_windows.ps1` provide the same behavior on Windows PowerShell (partially verified; unverified on real Windows)
- [x] **OPS-05**: `.env.example` documents `OPENAI_API_KEY`, `MASSIVE_API_KEY`, `LLM_MOCK`; the app uses the simulator when `MASSIVE_API_KEY` is empty

### Testing

- [x] **TEST-01**: Backend unit tests cover trade execution and P&L math (including edge cases: overselling, insufficient cash, selling at a loss, full close), LLM output parsing/validation, and API route status codes and shapes
- [x] **TEST-02**: Frontend unit tests cover component rendering with mock data, flash triggering, watchlist CRUD, portfolio calculations, and chat rendering/loading state
- [x] **TEST-03**: Playwright E2E suite in `test/` runs via `docker-compose.test.yml` with `LLM_MOCK=true` and covers: fresh start (10 tickers, $10k, streaming), watchlist add/remove, buy, sell, heatmap + P&L chart rendering, mocked AI chat trade shown inline, and SSE reconnection

## v2 Requirements

Deferred. Tracked but not in the current roadmap.

### Terminal Polish

- **POL-01**: Clicking a ticker anywhere also prefills the trade bar
- **POL-02**: Stronger flash for simulator shock events (2-5% moves)
- **POL-03**: Seeded daily-change baseline in simulator so day change % shows a spread at startup
- **POL-04**: Keyboard shortcuts for trading and navigation
- **POL-05**: SIM/LIVE data-source badge
- **POL-06**: Quick-quantity buttons on the trade bar

### AI

- **AI-01**: LLM re-call after a failed trade so it can self-correct

### Deployment

- **DEP-01**: Cloud deployment (App Runner/Render, Terraform) with a shared-token guard

## Out of Scope

| Feature | Reason |
|---------|--------|
| Authentication / multi-user | Single-user by design; `user_id="default"` keeps the door open |
| Limit/stop orders, order book, partial fills, fees | Market orders only — keeps portfolio math simple (PLAN.md) |
| Trade confirmation dialogs | Deliberate: fake money, fluid agentic demo |
| Token-by-token chat streaming | gpt-4.1-mini is fast enough; loading indicator suffices |
| WebSockets | SSE is sufficient for one-way push |
| Candlesticks, indicators, timeframes, historical price backfill | No backend price history; chart is since page load |
| News, alerts, layout editor | Not in PLAN.md; distracts from core value |
| LLM tool-calling loops | Single structured-output call is the specified design |
| Postgres / separate DB server | SQLite is self-contained and zero-config |

## Recorded Deviations from PLAN.md

| Deviation | Reason |
|-----------|--------|
| Node 22 build stage (PLAN.md says Node 20) | Vitest 5 requires Node 22 |
| Added `GET /api/chat/history` | Chat panel must restore history on reload; additive |
| Tracked tickers = watchlist ∪ held positions | Keeps held-but-unwatched tickers priced |
| `PriceCache` batched version bump | Consistent SSE frames across correlated tickers |
| Chat suggestion chips | Low-cost demo enhancement |
| LLM provider OpenAI `gpt-4.1-mini` with `OPENAI_API_KEY` (PLAN.md says OpenRouter/Cerebras gpt-oss-120b) | User decision 2026-11-25; OpenRouter removed, no fallback |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| FND-01 | Phase 1 | Complete |
| FND-02 | Phase 1 | Complete |
| DB-01 | Phase 1 | Complete |
| DB-02 | Phase 1 | Complete |
| DB-03 | Phase 1 | Complete |
| APP-01 | Phase 1 | Complete |
| APP-02 | Phase 1 | Complete |
| APP-03 | Phase 1 | Complete |
| WATCH-01 | Phase 1 | Complete |
| WATCH-02 | Phase 1 | Complete |
| WATCH-03 | Phase 1 | Complete |
| WATCH-04 | Phase 1 | Complete |
| WATCH-05 | Phase 1 | Complete |
| UI-01 | Phase 1 | Complete |
| UI-02 | Phase 1 | Complete |
| UI-03 | Phase 1 | Complete |
| UI-04 | Phase 1 | Complete |
| UI-05 | Phase 1 | Complete |
| UI-06 | Phase 1 | Complete |
| UI-07 | Phase 1 | Complete |
| UI-10 | Phase 1 | Complete |
| PORT-01 | Phase 2 | Complete |
| PORT-02 | Phase 2 | Complete |
| PORT-03 | Phase 2 | Complete |
| PORT-04 | Phase 2 | Complete |
| PORT-05 | Phase 2 | Complete |
| PORT-06 | Phase 2 | Complete |
| PORT-07 | Phase 2 | Complete |
| PORT-08 | Phase 2 | Complete |
| UI-08 | Phase 2 | Complete |
| UI-09 | Phase 2 | Complete |
| VIS-01 | Phase 2 | Complete |
| VIS-02 | Phase 2 | Complete |
| CHAT-01 | Phase 3 | Complete |
| CHAT-02 | Phase 3 | Complete |
| CHAT-03 | Phase 3 | Complete |
| CHAT-04 | Phase 3 | Complete |
| CHAT-05 | Phase 3 | Complete |
| CHAT-06 | Phase 3 | Complete |
| CHAT-07 | Phase 3 | Complete |
| CHAT-08 | Phase 3 | Complete |
| AIUI-01 | Phase 3 | Complete |
| AIUI-02 | Phase 3 | Complete |
| AIUI-03 | Phase 3 | Complete |
| AIUI-04 | Phase 3 | Complete |
| TEST-01 | Phase 3 | Complete |
| TEST-02 | Phase 3 | Complete |
| OPS-01 | Phase 4 | Complete |
| OPS-02 | Phase 4 | Complete |
| OPS-03 | Phase 4 | Complete |
| OPS-04 | Phase 4 | Pending (unverified on real Windows) |
| OPS-05 | Phase 4 | Complete |
| TEST-03 | Phase 4 | Complete |

**Coverage:**
- v1 requirements: 53 total
- Mapped to phases: 53
- Unmapped: 0 ✓

---
*Requirements defined: 2026-11-23*
*Last updated: 2026-11-23 after initial definition*
