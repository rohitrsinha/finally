# Feature Landscape

**Domain:** AI-powered simulated trading workstation (Bloomberg-style terminal + LLM copilot), single-user, localhost, course demo
**Researched:** 2026-11-23
**Scope:** Locked by planning/PLAN.md. This file classifies features WITHIN that scope and defines expected behavior details.
**Confidence:** MEDIUM. Based on established conventions of retail trading UIs (Robinhood, TradingView, Finviz heatmaps, Bloomberg/Webull-style watchlists) and the project's own contracts. No Context7-style source applies; no web verification was done, so behavior details are conventions, not cited facts.

## Table Stakes

Missing any of these makes the product feel broken or unfinished in a demo.

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Watchlist grid with 10 seeded tickers, price, day change %, flash | Core value of the product | Med | Flash only when price differs from previous tick. Green up, red down, ~500ms CSS fade. Re-trigger on consecutive ticks (remove and re-add class, or key the element). Use `tabular-nums`/monospace so digits do not jitter. Day change % comes from `PriceCache.day_change_percent` (reference price), NOT tick-to-tick change. Colour the % text green/red/neutral (zero = gray). |
| Per-ticker sparkline (frontend-accumulated) | Specified; reinforces "alive" feel | Med | Ring buffer per ticker (e.g. 100-200 points). Starts empty/flat ("filling in progressively" is intended, so show a subtle placeholder line, not a blank hole). Render with lightweight SVG/canvas path, not a full chart instance per row. Colour by net direction since load. |
| Click ticker to select; main chart updates | Specified | Med | Selected row highlighted (accent yellow/blue left border). Default selection = first ticker on load so the chart is never empty. Chart seeded from the same accumulated SSE buffer; keep buffer longer for selected ticker. Lightweight Charts line/area series with `update()` per tick is the right fit. Be honest: history is since page load only (no backend history endpoint exists). |
| Buy/sell via trade bar (ticker, qty, Buy, Sell) | Specified | Low | Market, instant fill, no dialog. Fractional quantity allowed. Ticker input uppercases; prefill from selected ticker. Inline error text for: insufficient cash, insufficient shares, unknown/invalid ticker, qty <= 0. Brief success toast/status line ("Bought 10 AAPL @ 190.12"). Disable buttons while request in flight. |
| Positions table | Specified | Low | Columns: ticker, qty, avg cost, current price, unrealized P&L ($), % change. Current price and P&L update live from SSE (computed client-side from cache prices; avoid refetching `/api/portfolio` each tick). Green/red P&L. Row click selects ticker. Sells to zero remove the row. Empty state: "No positions yet. Place a trade or ask the AI." |
| Header: total value, cash, connection dot | Specified | Low-Med | Total value = cash + sum(qty * live price), recomputed per tick client-side. Dot: green connected, yellow reconnecting (EventSource readyState CONNECTING), red closed/error. Show day or total P&L vs $10,000 start next to total value (cheap, high value). |
| Portfolio heatmap (treemap) | Specified | Med-High | Rect area = position market value (weight), colour = unrealized P&L %, on a diverging scale (deep red - neutral gray - deep green, saturating around +/-5%, not linear to infinity). Label with ticker + P&L %. Hover tooltip with value/qty/P&L. Click selects ticker. Empty state placeholder when no positions (do NOT render an empty chart box). Recharts Treemap with custom content, or a hand-rolled squarified layout. Throttle re-render (e.g. 1/sec) so it does not thrash at 500ms ticks. |
| P&L chart (total value over time) | Specified | Med | Data from `GET /api/portfolio/history` (30s snapshots + post-trade snapshots) on load, then append a live point client-side or re-poll. A fresh DB has few points: show baseline at $10,000 and an empty-state hint until >= 2 points. Reference line at starting value $10,000; line colour green above / red below if cheap. |
| Watchlist add/remove (manual) | Specified | Low | Add input with validation error for unknown ticker (simulator may accept any normalized ticker; Massive may reject). Remove via hover "x". Removing a ticker with an open position must not break the positions table (positions still need prices; see Pitfalls/Dependencies). |
| AI chat panel (collapsible, loading indicator, history) | Specified | Med | Message list with user/assistant bubbles, auto-scroll to bottom, input with Enter to send, disabled input + animated "thinking" indicator while pending. Load history from DB on open (needs a way to fetch it; PLAN.md has only POST `/api/chat`, so either include recent messages in a response or add a small GET - flag for roadmap). Collapsed state persists in memory/localStorage. |
| Inline action confirmations in chat | Specified | Low-Med | Under the assistant message, render structured chips/cards from `actions`: "Bought 10 AAPL @ $190.12" (green), "Sold ...", "Added PYPL to watchlist", and failures in red with the reason ("Insufficient cash: need $X, have $Y"). Success and failure both visible; never silently drop a failed trade. |
| Chat actions refresh the rest of the UI | Implicit | Low | After a chat response with actions, immediately refetch portfolio + watchlist so header, positions, heatmap update with no manual reload. Same for manual trades. |
| Auto-reconnect and recovery | Specified (EventSource) | Low | On reconnect, keep sparkline buffers, resume flashes with no spurious flash storm (first tick after reconnect should not flash all rows). |
| Dark theme with colour scheme | Specified | Low | `#0d1117` base, muted borders, accent yellow `#ecad0a`, blue `#209dd7`, purple `#753991` for submit buttons (Buy/Sell/Send). |
| Loading/initial states | Expected | Low | Skeleton or "--" until first SSE tick; never show NaN, "undefined", or $0.00 total value flash. |
| Number formatting | Expected | Low | 2-dec prices, thousands separators, signed P&L (+/-), consistent colour semantics, fixed-width digits. Fractional quantities trimmed sensibly. |

## Differentiators

Not required, but they raise the "impressive demo" bar. Prioritize cheap ones.

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| AI executes trades from natural language ("buy 10 AAPL", "sell half my TSLA", "rebalance to equal weight") | The headline agentic demo | Med | Mostly prompt + context quality. Provide portfolio context (cash, positions, live prices) in the system prompt so the model can compute quantities. Validate each trade through the same path as manual trades. |
| AI proactive watchlist management ("add some semiconductor names") | Shows tool-style autonomy | Low | Same structured output, `watchlist_changes`. |
| Portfolio analysis in chat (concentration risk, best/worst performer, P&L summary) | Makes the copilot useful beyond trading | Low | Pure prompt/context; no extra feature code. |
| Chat reflects results back to the LLM on trade failure | Spec calls for error inclusion | Med | Simplest: append failure notes to the response shown to user. Re-calling the LLM to rephrase is optional; skip unless time permits. |
| Subtle live polish: flash intensity scaled by move size, market-event ticks (2-5% shock) get stronger flash | Enhances "alive" terminal feel (core value) | Low | CSS class variants only. |
| Heatmap/positions/chart cross-selection (click anywhere selects ticker) | Cohesive terminal feel | Low | Shared selected-ticker state. |
| Trade bar prefilled from selected ticker plus quick qty buttons (1/10/100, "max") | Speed of demo trading | Low | Optional "max" computed from cash/price. |
| Snapshot recorded immediately after trade so P&L chart steps right away | Responsive feel | Low | Backend already specified. |
| Price tick count / last-update indicator, small "SIM" vs "LIVE" data-source badge | Honesty about data source | Low | Needs health or portfolio endpoint to expose source; optional. |
| Keyboard shortcuts (focus trade bar, toggle chat) | Terminal vibe | Low | Defer unless spare time. |
| Chat suggestion chips on empty state ("Analyze my portfolio", "Buy 5 NVDA") | Guides demo, avoids blank-chat paralysis | Low | Cheap and high demo value. |
| Resizable/dense panel layout (CSS grid) | Bloomberg feel | Med | A fixed well-composed grid is enough; do not build drag-and-drop. |

## Anti-Features

| Anti-Feature | Why Avoid | What to Do Instead |
|--------------|-----------|-------------------|
| Limit/stop orders, order book, partial fills, fees, margin, shorting | Out of scope; multiplies portfolio math | Market orders only; reject sells exceeding holdings with a clear error. |
| Trade confirmation dialogs (manual and AI) | Deliberate design choice for fluid demo | Instant fill plus toast / inline chat confirmation. |
| Token-by-token chat streaming | Spec: complete JSON; Cerebras is fast | Loading indicator, then full message. |
| WebSockets | SSE is sufficient | Keep EventSource with named `prices` event listener. |
| Authentication, accounts, multi-user UI | Single-user localhost | Keep hardcoded `user_id="default"`. |
| Full-featured charting (indicators, drawing tools, candlesticks, timeframes 1D/1W/1Y) | No historical data source; huge scope | Line/area chart of since-load price; clearly labeled. Do not fake historical data. |
| Persisted price history / backfill DB | Not in spec; adds storage and migration | Sparklines/chart are in-memory since page load. |
| News feed, fundamentals, earnings, analyst data | No data source; scope creep | AI chat gives commentary from portfolio context only. |
| Real-money brokerage integration, tax lots, realized-P&L accounting reports | Out of scope | Track avg cost and unrealized P&L; trades table is the log. |
| Price alerts / notifications | Not specified | Skip. |
| Drag-and-drop layout editor, theming switcher, light mode | Cost with no demo payoff | One tuned dark layout. |
| Mobile-first layout | Spec says desktop-first, tablet functional | Basic responsive stacking only. |
| Chat tool-calling loops / multi-step agent reasoning, portfolio what-if simulator | Spec is single structured-output call | One LLM call, execute actions, return. |
| Cloud deploy, Terraform, production hardening | Out of scope for this milestone | Local Docker only. |
| Per-tick full REST refetch of portfolio | Wastes network and causes jank (violates core value) | Fetch portfolio on load and after trades; derive live values from SSE prices client-side. |

## Feature Dependencies

```
Backend app entry + SSE mount + SQLite init
  -> Watchlist API -> Watchlist panel (flash, sparkline, day %)
        -> Selected ticker state -> Main chart
        -> Watchlist add/remove -> market source ticker sync
  -> Portfolio trade API -> Trade bar -> Positions table
        -> Heatmap (needs positions + live prices)
        -> Snapshots (30s task + post-trade) -> History API -> P&L chart
        -> Header total value / cash (needs positions + live prices)
  -> Chat API (needs portfolio + watchlist services, trade validation reuse, LLM client, chat_messages)
        -> Chat panel -> Inline action chips
        -> Post-chat UI refresh (needs shared portfolio/watchlist state store)
Shared SSE price store (frontend) -> everything above that shows live prices
LLM_MOCK -> deterministic chat E2E
```

Key notes:
- A single frontend price store fed by one EventSource is the dependency of nearly every panel; build it first.
- Chat trades MUST reuse the manual trade service (one validation path), so the trade service precedes chat.
- Removing a watchlist ticker that has a position: market source must still price it (keep tickers = watchlist UNION positions), otherwise positions table and total value go stale. Decide this explicitly.
- P&L chart depends on snapshots existing; seed or record an initial snapshot at startup so the chart is not empty on first view.
- Chat history load needs an endpoint or response shape not listed in PLAN.md.

## MVP Recommendation

Prioritize (in build order):
1. Shared SSE price store + connection status + watchlist with flash, day %, sparklines (this is the core value).
2. Trade API + trade bar + positions table + header totals.
3. Selected-ticker main chart; watchlist add/remove.
4. Heatmap + P&L chart (with empty states).
5. AI chat with inline action chips, post-chat UI refresh, mock mode.
6. Cheap differentiators: chat suggestion chips, selected-ticker prefill, flash intensity for shock events.

Defer: keyboard shortcuts, data-source badge, quick-qty buttons, LLM re-call on trade failure.

## Sources

- planning/PLAN.md (locked spec) and .planning/PROJECT.md (contracts, out-of-scope list) - HIGH confidence for scope
- Conventions from retail/pro trading UIs (Robinhood, TradingView, Finviz heatmap, Bloomberg-style watchlists) - MEDIUM/LOW confidence (training knowledge, not re-verified this session)
