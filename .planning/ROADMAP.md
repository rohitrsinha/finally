# Roadmap: FinAlly — AI Trading Workstation

## Overview

Vertical MVP: each phase ships an end-to-end slice (backend + frontend) so a working app exists from Phase 1. Phase 1 delivers the core value (the live streaming terminal) as a running app. Phase 2 adds trading and portfolio visuals. Phase 3 adds the AI copilot, which reuses the Phase 2 trade service. Phase 4 packages everything into a single Docker image with scripts and a Playwright E2E suite.

## Phases

- [x] **Phase 1: Live Streaming Terminal** - Cleanup, SQLite, FastAPI shell with SSE, watchlist API, and a dark frontend with flashing prices, sparklines, main chart and header (completed 2026-11-24)
- [x] **Phase 2: Trading & Portfolio** - Market-order trading, positions, snapshots, trade bar, positions table, heatmap and P&L chart (completed 2026-11-24)
- [x] **Phase 3: AI Chat Copilot** - LLM chat (mock first, then real gpt-oss-120b) that auto-executes trades and watchlist changes, with the docked chat panel and unit tests (completed 2026-11-25)
- [x] **Phase 4: Packaging & E2E** - Final multi-stage Dockerfile, volume persistence, start/stop scripts (mac and Windows), Playwright E2E suite (completed 2026-11-26)

## Phase Details

### Phase 1: Live Streaming Terminal

**Goal**: User opens http://localhost:8000 (running via uvicorn, with a skeleton Dockerfile proving the single-image path) and sees a smooth, live, dark terminal with a streaming watchlist they can edit
**Mode:** mvp
**Depends on**: Nothing (first phase)
**Requirements**: FND-01, FND-02, DB-01, DB-02, DB-03, APP-01, APP-02, APP-03, WATCH-01, WATCH-02, WATCH-03, WATCH-04, WATCH-05, UI-01, UI-02, UI-03, UI-04, UI-05, UI-06, UI-07, UI-10
**Success Criteria** (what must be TRUE):

  1. On a fresh start the page shows 10 default tickers with live prices, daily change %, and sparklines that fill in progressively, with prices flashing green/red and fading over ~500ms on every change
  2. The header shows cash ($10,000 on a fresh DB), total portfolio value, and a connection dot that goes green/yellow/red as the stream connects, reconnects, or drops, with no flash storm on reconnect and no NaN or $0.00 flicker while loading
  3. Clicking a ticker shows a larger price chart for it in the main chart area (first ticker by default)
  4. User can add and remove watchlist tickers from the UI; changes persist across a server restart, and a newly added ticker starts streaming (or shows a pending state if no price exists)
  5. `GET /api/health` returns healthy, unknown `/api/*` paths return JSON 404, and the stream stays smooth with only changed rows re-rendering

**Plans**: 9 plans
Plans:
**Wave 1**

- [x] 01-01-PLAN.md — Repo cleanup (FND-01) and SQLite lazy init/seed with read repository (DB-01..03)
- [x] 01-02-PLAN.md — PriceCache batched version bump, tests written first (FND-02)
- [x] 01-03-PLAN.md — Next.js static-export scaffold, dark theme, terminal grid shell, formatting/ticker utils

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 01-04-PLAN.md — FastAPI create_app: SSE, health, read-only watchlist, JSON 404, static mount, skeleton E2E test
- [x] 01-05-PLAN.md — Live streaming watchlist: store/reducer, EventSource, flashing prices, sparklines, connection indicator

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 01-06-PLAN.md — Watchlist editing end to end: POST/DELETE, pending state, add form, remove button
- [x] 01-07-PLAN.md — Main chart: Lightweight Charts area series for the selected ticker with header strip
- [x] 01-08-PLAN.md — Read-only GET /api/portfolio, header cash/total value, portfolio panel states

**Wave 4** *(blocked on Wave 3 completion)*

- [x] 01-09-PLAN.md — Skeleton Dockerfile, phase gate, human verification

**UI hint**: yes

### Phase 2: Trading & Portfolio

**Goal**: User can buy and sell shares at the live price and watch their portfolio, positions, and P&L update in real time
**Mode:** mvp
**Depends on**: Phase 1
**Requirements**: PORT-01, PORT-02, PORT-03, PORT-04, PORT-05, PORT-06, PORT-07, PORT-08, UI-08, UI-09, VIS-01, VIS-02
**Success Criteria** (what must be TRUE):

  1. User enters ticker and quantity (fractional allowed) in the trade bar, clicks Buy or Sell, and the order fills instantly with no confirmation; cash and header total update, and the position appears, updates, or disappears when fully sold
  2. Invalid trades (insufficient cash, insufficient shares, no price, non-positive or absurd quantity) show a clear inline error and change nothing
  3. The positions table shows ticker, quantity, avg cost, current price, unrealized P&L, and % change, updating live with the price stream
  4. The heatmap shows positions sized by weight and colored green/red by P&L (with an empty state), and the P&L chart shows portfolio value over time from the $10,000 baseline, gaining a point after each trade and every 30 seconds

**Plans**: 10 plans (6 complete, 4 gap closure)
Plans:
**Wave 1**

- [x] 02-01-PLAN.md — Trade slice: TradeService + BEGIN IMMEDIATE transaction, POST /api/portfolio/trade, trade bar in its grid slot (PORT-01..05, UI-08)
- [x] 02-02-PLAN.md — Phase 1 carry-over fixes: no flash on mount, held-aware ticker clearing, OFFLINE after 10s, serialized watchlist with rollback (D-17..D-20)
- [x] 02-03-PLAN.md — Shared valuation + priced flag, custom squarified heatmap, one file per portfolio panel (PORT-06, VIS-01)

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 02-04-PLAN.md — P&L slice: snapshots (startup/30s/post-trade, shared lock), GET /api/portfolio/history, P&L chart (PORT-07, PORT-08, VIS-02)
- [x] 02-05-PLAN.md — Live positions table: stable sort, row selection, fill highlight, shared header formula (UI-09, PORT-06)

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 02-06-PLAN.md — Phase gate (suites, build, live HTTP smoke) and human verification

**Gap closure — Wave 1**

- [x] 02-07-PLAN.md — CR-01: minimum trade value ($0.01), rounding against the user, cost basis from charged total, 400 trade_too_small (PORT-01..03)
- [x] 02-08-PLAN.md — WR-01 post-commit best-effort response; WR-03 untracked-ticker buy starts tracking and awaits a first price (PORT-01, PORT-04, PORT-06)
- [x] 02-09-PLAN.md — WR-07: snapshots value unpriced holdings at avg cost instead of skipping (PORT-07, VIS-02)

**Gap closure — Wave 2** *(blocked on gap Wave 1)*

- [x] 02-10-PLAN.md — Trade bar: trade_too_small copy, accurate no_price copy, portfolio refetch on 5xx/network/null; full phase gate + live smoke (UI-08, PORT-03, PORT-04, PORT-06)
**UI hint**: yes

### Phase 3: AI Chat Copilot

**Goal**: User can chat with FinAlly, which analyzes the portfolio and executes trades and watchlist changes on request, with results shown inline
**Mode:** mvp
**Depends on**: Phase 2
**Requirements**: CHAT-01, CHAT-02, CHAT-03, CHAT-04, CHAT-05, CHAT-06, CHAT-07, CHAT-08, AIUI-01, AIUI-02, AIUI-03, AIUI-04, TEST-01, TEST-02
**Success Criteria** (what must be TRUE):

  1. User opens a docked, collapsible chat panel, sends a message (typed or via a suggestion chip), sees a loading indicator, then gets a complete response; history is restored after a page reload
  2. Asking the AI to buy or sell shares or add or remove a ticker executes it automatically, and each action appears inline as a success or failure with its reason (for example insufficient cash)
  3. After a chat action, the portfolio, positions, watchlist, heatmap, and P&L chart refresh without a page reload
  4. Malformed or invalid LLM output yields a user-visible message, never a server error, and with `LLM_MOCK=true` responses are deterministic (including a trade, a watchlist change, and a failure path) without calling OpenRouter
  5. With a real `OPENROUTER_API_KEY`, gpt-oss-120b via OpenRouter/Cerebras returns structured `{message, trades, watchlist_changes}` that is parsed and executed correctly; backend and frontend unit tests pass

**Plans**: 18 plans (15 complete, 3 gap closure)
Plans:
**Wave 1**

- [x] 03-02-PLAN.md — LLM contract layer: strict ChatReply schema, tolerant parser, system prompt/context/history builder (CHAT-02, CHAT-05)
- [x] 03-03-PLAN.md — Pure outcome-based dependency analysis: ordering, cap, D-12 skips, D-21 detection, affirmative check (TDD)
- [x] 03-04-PLAN.md — Frontend refactors: multi-fill highlight (noteFills) and extracted loadWatchlist (AIUI-03)
- [x] 03-05-PLAN.md — Sanitized allowed-subset markdown renderer (D-07, TDD)

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 03-06-PLAN.md — LiteLLM client (cerebras skill, lazy import, degrade retry) + deterministic mock (CHAT-02, CHAT-08)
- [x] 03-07-PLAN.md — chat_messages repository + ActionExecutor over TradeService/WatchlistService, with deadline-aware skips (CHAT-03, CHAT-04, CHAT-06)
- [x] 03-08-PLAN.md — Frontend chat store and API: history restore, send flow, post-action refresh (CHAT-07, AIUI-03)

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 03-09-PLAN.md — ChatService: failure ladder, D-21 confirmation-only plan execution (daisy chain), D-11 outcome note, 40s turn time budget (CHAT-01..06)
- [x] 03-11-PLAN.md — Chat leaf components: action rows, bubbles, input, chips (AIUI-02, AIUI-04)

**Wave 4** *(blocked on Wave 3 completion)*

- [x] 03-10-PLAN.md — /api/chat + history router, create_app wiring, API and mock end-to-end suites (CHAT-01, CHAT-05, CHAT-07, CHAT-08)
- [x] 03-12-PLAN.md — D-11 conditional narration call within the turn budget (skipped in mock mode)
- [x] 03-13-PLAN.md — Chat panel, dock/rail/overlay state machine, grid third column (AIUI-01, AIUI-04)

**Wave 5** *(blocked on Wave 4 completion)*

- [x] 03-01-PLAN.md — litellm exact pin + pydantic behind a blocking human supply-chain checkpoint, scheduled late so it never stalls implementation (CHAT-02)

**Wave 6** *(blocked on Wave 5 completion)*

- [x] 03-14-PLAN.md — Phase gate (suites, build, mock-mode HTTP smoke) + human UI verification

**Wave 7** *(blocked on Wave 6 completion)*

- [x] 03-15-PLAN.md — Live structured-output spike with a real key, defaults from the result, real chat round trip (success criterion 5)

**Wave 8** *(gap closure: UAT-1, UAT-2, CR-01)*

- [x] 03-16-PLAN.md — Grid reflow after chat collapse/expand (minmax(0,1fr) + min-width:0) and load-once chat history (UAT-1, CR-01)
- [x] 03-17-PLAN.md — Right-align user bubbles, left-align assistant bubbles (UAT-2)

**Wave 9** *(blocked on Wave 8 completion)*

- [x] 03-18-PLAN.md — Browser geometry probe + human re-verification of UAT-1/UAT-2
**UI hint**: yes
**Research flag**: Spike first on structured-output (`response_format`) support for gpt-oss-120b via OpenRouter/Cerebras using the cerebras skill and about 20 live prompts. Keep a fallback JSON parse.

### Phase 4: Packaging & E2E

**Goal**: Anyone can launch the whole app with one command and the full flow is verified end to end
**Mode:** mvp
**Depends on**: Phase 3
**Requirements**: OPS-01, OPS-02, OPS-03, OPS-04, OPS-05, TEST-03
**Success Criteria** (what must be TRUE):

  1. `docker run -v finally-data:/app/db -p 8000:8000 --env-file .env finally` (or `scripts/start_mac.sh`) serves the full app on port 8000, using the simulator when `MASSIVE_API_KEY` is empty, and `.env.example` documents all three variables
  2. Running the start script repeatedly is safe; the stop script removes the container but keeps the volume, so cash, positions, watchlist, and chat survive a restart; Windows PowerShell scripts behave the same
  3. `docker-compose.test.yml` runs the Playwright suite with `LLM_MOCK=true` and passes: fresh start (10 tickers, $10k, streaming), watchlist add/remove, buy, sell, heatmap and P&L chart rendering, mocked AI chat trade shown inline, and SSE reconnection

**Plans**: 5 plans
Plans:
**Wave 1**

- [x] 04-01-PLAN.md — Self-hosted fonts (OPS-01 build blocker), final Dockerfile with HEALTHCHECK, .dockerignore, optional docker-compose.yml, scratch-volume persistence proof (OPS-01, OPS-02, OPS-05)

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 04-02-PLAN.md — start/stop scripts for macOS/Linux and Windows PowerShell per D-01..D-05, .gitattributes, branch and parity checks (OPS-03, OPS-04)
- [x] 04-03-PLAN.md — E2E harness (Playwright 1.65.1 pin, isolated secret-free test compose, run_e2e.sh) plus fresh-start, watchlist and trading specs (TEST-03)

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 04-04-PLAN.md — Heatmap/P&L, mocked AI chat, and SSE reconnect specs (setOffline spike with TCP-proxy fallback) (TEST-03)

**Wave 4** *(blocked on Wave 3 completion)*

- [x] 04-05-PLAN.md — Phase gate (all suites, E2E twice, literal docker run, data untouched) and human verification

## Progress

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Live Streaming Terminal | 9/9 | Complete    | 2026-11-24 |
| 2. Trading & Portfolio | 10/10 | Complete    | 2026-11-25 |
| 3. AI Chat Copilot | 18/18 | Complete   | 2026-11-25 |
| 4. Packaging & E2E | 5/5 | Complete    | 2026-11-26 |
