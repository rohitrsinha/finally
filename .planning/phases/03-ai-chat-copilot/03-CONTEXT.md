# Phase 3: AI Chat Copilot - Context

**Gathered:** 2026-11-25
**Status:** Ready for planning

<domain>
## Phase Boundary

The user chats with FinAlly in a docked, collapsible panel. FinAlly analyzes the portfolio and, on request, executes trades and watchlist changes, with each result shown inline.

The phase delivers:
- `POST /api/chat` (portfolio context + recent history → LiteLLM/OpenRouter `gpt-oss-120b` on Cerebras with structured output `{message, trades, watchlist_changes}` → auto-execution through the existing trade and watchlist services → stored in `chat_messages`)
- `GET /api/chat/history`
- `LLM_MOCK=true` deterministic mode
- Graceful handling of malformed LLM output
- The chat panel UI: input, history restore, loading state, inline action confirmations, suggestion chips
- A terminal-wide refresh after chat actions
- Backend and frontend unit tests (CHAT-01..08, AIUI-01..04, TEST-01, TEST-02)

Out of this phase:
- Token streaming (PLAN.md: no streaming)
- Docker, start scripts and the Playwright E2E suite (Phase 4)

</domain>

<decisions>
## Implementation Decisions

### Chat Dock Layout
- **D-01:** The chat panel is **open by default** on first load. Its open/collapsed state is remembered in `localStorage` across reloads.
- **D-02:** When open on desktop (≥1280px), the panel **pushes the grid**. It is a real third grid column on the right, about 340-380px wide, using the dock slot reserved in Phase 1 D-01. Chart and portfolio panels shrink; nothing is covered.
- **D-03:** When collapsed, a **thin vertical rail** (about 32-40px) stays on the right edge, labelled **"Chat"**. Clicking it expands the panel. The expanded panel has a collapse control in its header.
- **D-04:** Below 1280px the panel **starts collapsed to the rail**. When opened at those widths it **overlays** the right edge instead of pushing the grid, so the cramped layout doesn't reflow. The localStorage preference applies only at desktop widths.
- **D-05:** Messages are **chat bubbles**: user on the right, assistant ("FinAlly") on the left, styled within the Phase 1 dark palette (`#1a1a2e`-family surfaces, muted borders, no pure black, no drop shadows). Bubbles stay compact for the narrow panel.
- **D-06:** Input:
  - Auto-growing textarea, up to about 4 lines.
  - **Enter sends; Shift+Enter inserts a newline.**
  - Purple `#753991` Send button (PLAN.md submit colour).
  - Input and Send are **disabled while awaiting a response**, so only one request is in flight. Empty or whitespace-only messages are not sent.
- **D-07:** Assistant messages render **light markdown**: bold, italics, bullet/numbered lists, inline code, line breaks. Sanitized, with no raw HTML. Tables and headings are not required.
- **D-08:** Loading indicator: a **typing row** (an assistant bubble with animated dots) appears in the log where the reply will land. The log auto-scrolls to it and to new messages, unless the user has scrolled up to read history.

### Inline Action Confirmations
- **D-09:** Executed actions appear as **compact rows attached under the assistant bubble** that produced them, one line per action, numbers in the monospace face. Examples:
  - `✓ Bought 5 NVDA @ $892.10 · $4,460.50`
  - `✓ Added PYPL to watchlist`
- **D-10:** Trade rows show **quantity · fill price · total**. The total is the amount actually charged or credited (Phase 2 02-07 rounding: buys round up, sells round down), taken from the trade result, not recomputed on the client.
- **D-11:** A failed action is a **red row with its specific reason**, in the same layout as a success. Example: `✗ Buy 500 TSLA — insufficient cash (need $x, have $y)`. Reasons come from the existing `TradeError` codes and messages and the watchlist service errors. The assistant's text also tells the user what happened: failures are fed back so the reply can mention them (PLAN.md §9).
  - *Clarified after research:* the reply text is generated before the actions run.
  - Required: the action rows carry the authoritative reason, and outcomes are fed into the next turn's history.
  - Planner's discretion: whether a short follow-up narration call corrects the reply text when an action fails or is skipped. The reply must never claim success next to a red row.
- **D-12 (revised after research):** Multi-action replies:
  - Actions run **in order, each independently**. One failure does not stop or roll back the others (CHAT-03 "reported individually").
  - Dependencies are **outcome-based**. Each action is checked against the state the earlier actions in the same reply *actually* produced. An action is **dependent** (and **skipped**, not attempted) only if it is no longer feasible *because* an earlier action failed.
  - Example: the user holds 14 shares and `buy 6` fails.
    - `sell 15` is skipped, because it needed the failed buy: `— skipped: depends on failed Buy 6 X`.
    - `sell 10` still executes, because it is feasible without the buy.
  - Actions that are infeasible for other reasons fail normally with their own reason (D-11). Independent actions always run.
  - Keep the dependency analysis in one isolated, unit-tested function.
- **D-21 (added after research): confirmation for dependent multi-action commands.**
  - Single-action commands, and multi-action commands whose actions are **independent**, execute immediately (PLAN.md auto-execute, D-17).
  - When a command contains **actions that depend on each other** (e.g. "buy 6 NVDA then sell 15 NVDA"), FinAlly does not execute yet. It first replies with the analyzed plan: the ordered steps and which step depends on which.
  - After the user clearly confirms ("yes", "do it"), it executes the steps as a **daisy chain** in the confirmed order. Each dependent step runs only if its prerequisite succeeded; otherwise it is skipped per D-12.
  - Confirmation follows D-17 "clear agreement". The plan must be in recent history, and the confirmed actions must match the proposed plan.
  - Whether dependency detection happens in the LLM (prompted to propose a plan instead of acting), on the backend (pre-analysis of the returned actions, holding them as a pending plan until the user confirms), or both is for the planner/researcher. The backend must never execute a dependent chain without a confirmation turn.
- **D-13:** Execution order within a reply is **trades first, then watchlist changes**. Buying an off-watchlist ticker already works, because the trade path tracks and prices it (Phase 2 02-08 / GR-01).
- **D-14:** There is a sanity **cap of about 10 actions per reply**. Actions beyond the cap are not executed and show as skipped: `too many actions in one request`.
- **D-15:** When a chat action succeeds, the terminal gives the **same feedback as a manual trade**:
  - The portfolio is refetched; positions, header, heatmap and P&L update without a reload (AIUI-03).
  - The affected position row gets the Phase 2 D-03 highlight.
  - Watchlist changes refresh the watchlist panel, and newly added rows appear without a flash (Phase 1/2 D-17).
- **D-16:** The **ticker in an action row is clickable** and selects that ticker in the main chart, using the same selection state as the watchlist and positions table.

### AI Autonomy & Persona
- **D-17:** FinAlly executes a trade **only on an explicit request** ("buy 5 NVDA") **or clear agreement to a trade it proposed earlier** ("yes, do it"). Analysis questions never trigger trades. The system prompt must say this explicitly.
- **D-18:** Watchlist: FinAlly **may add tickers it is recommending or analyzing** that the user doesn't watch (PLAN.md "manage the watchlist proactively"). It **never removes tickers unless asked**.
- **D-19:** Persona is "FinAlly, an AI trading assistant" (PLAN.md §9). Replies are **concise and data-driven**: about 2-6 sentences or a short bullet list, citing real numbers from the provided context (weights, P&L, cash, prices). No filler; at most a brief note that the money is simulated when relevant.
- **D-20:** Prompt context includes:
  - The live portfolio: cash, positions with P&L, watchlist with live prices, total value. It is built from the existing `value_portfolio` / `get_portfolio` path, so the numbers match the UI.
  - The **last ~20 chat messages** from `chat_messages`, in order.
  Older history stays in the DB and in the UI.

### Claude's Discretion
- **Suggestion chips (AIUI-04):** which prompts (e.g. "Analyze my portfolio", "Buy 5 NVDA", "What's my biggest risk?"), and when they show. For example, they could show on an empty conversation and stay visible above the input, or be hidden after the first message. Clicking one sends it immediately.
- **Mock mode script (CHAT-08):** how `LLM_MOCK=true` picks its deterministic reply (e.g. keyword triggers for buy, sell, watchlist and a guaranteed failure path, plus a default analysis reply). It must cover a successful trade, a watchlist change and a failure path, so the Phase 4 E2E has stable hooks.
- **LLM failure UX (CHAT-05):** timeout length, and the user-visible copy when OpenRouter errors out, times out, or returns malformed/invalid JSON. The fallback JSON parse is per the roadmap research flag. This path must never return a 500 and must still store a sensible assistant message.
- **Chat history:** how much `GET /api/chat/history` returns, and how the panel renders history restored on load (including the action rows stored in `chat_messages.actions`).
- **Persistence on failure:** whether a failed LLM call stores the user message plus an error-assistant message.
- Exact bubble, rail and row styling, spacing and widths within the Phase 1/2 UI-SPEC tokens. A UI-SPEC for this phase is produced by `/gsd-ui-phase 3`.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Product spec (locked contract)
- `planning/PLAN.md`: the relevant sections are
  - §2 UX (AI chat panel)
  - §7 schema (`chat_messages`: role, content, actions JSON)
  - §8 API (`POST /api/chat`)
  - §9 LLM integration (flow, structured output schema, auto-execution, system prompt guidance, LLM mock mode)
  - §10 frontend layout (AI chat panel docked/collapsible)
  - §12 LLM test cases
- `.planning/REQUIREMENTS.md`: CHAT-01..08, AIUI-01..04, TEST-01, TEST-02
- `.planning/ROADMAP.md`: Phase 3 goal, success criteria, and the research flag. The flag asks for a spike on `response_format` structured output for gpt-oss-120b via OpenRouter/Cerebras, using the cerebras skill and about 20 live prompts, while keeping a fallback JSON parse.
- `.planning/PROJECT.md`: core value (the smooth stream must not jank while chat is in use) and constraints.

### LLM integration
- `.claude/skills/cerebras/SKILL.md`: **MUST be used**. It covers LiteLLM `completion(model="openrouter/openai/gpt-oss-120b", response_format=<PydanticModel>, reasoning_effort="low", extra_body={"provider": {"order": ["cerebras"]}})`, and says `litellm` + `pydantic` must be added to the uv project.
- `.env.example`: `OPENROUTER_API_KEY`, `LLM_MOCK`.

### Prior phase decisions
- `.planning/phases/01-live-streaming-terminal/01-CONTEXT.md`: D-01 grid with the reserved chat dock slot, D-03 panel styling, D-05/D-06 typography and number formatting, D-12 selection accent, D-17 no flash on mount.
- `.planning/phases/01-live-streaming-terminal/01-UI-SPEC.md`: design tokens, spacing, typography, colour, data-testid contract.
- `.planning/phases/02-trading-portfolio/02-CONTEXT.md`: D-03 fill feedback and row highlight, and D-16 single trade path under the shared lock (the chat MUST call the same `TradeService`).
- `.planning/phases/02-trading-portfolio/02-UI-SPEC.md`: trade error copy table (reuse for failed-action reasons), `trade-notice` and test ids.
- `.planning/phases/02-trading-portfolio/02-REVIEW.md` and `02-REVIEW-FIX.md`: GR-01 (untracked-buy price wait outside the lock), GR-02 (orphan cleanup / `orphan_ttl`), GR-03 (`unknown_outcome`). These matter for batched chat trades on new tickers.
- `.planning/phases/02-trading-portfolio/02-0*-SUMMARY.md`: what Phase 2 built (trade result shape, `trade_too_small`, `portfolio: null` handling).

### Research
- `.planning/research/PITFALLS.md`: LLM structured output, null/invalid tickers, event-loop blocking.
- `.planning/research/ARCHITECTURE.md`: api → services → (db, cache, llm) layering; `backend/app/llm/` package.
- `.planning/research/STACK.md`, `.planning/research/FEATURES.md`: chat table-stakes behaviour.

### Codebase
- `.planning/codebase/CONVENTIONS.md`: router factories, ruff, error handling. The map predates Phases 1 and 2 (user chose not to refresh it), so trust the code over the map.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `backend/app/services/trades.py`: `TradeService.execute(ticker, side, quantity)`. This is the single trade path (D-16): shared lock, `parse_quantity`, untracked-buy tracking with a price wait outside the lock (GR-01), orphan cleanup (GR-02). It returns the trade result with the charged `total` and `portfolio`, which may be `None`. It raises `TradeError` with codes such as `insufficient_cash`, `insufficient_shares`, `no_price`, `trade_too_small` and `invalid_quantity`. Chat trades MUST go through it.
- `backend/app/services/trade_errors.py`: `TradeError` codes and messages. Map these to failed-action reasons (D-11).
- `backend/app/services/watchlist.py`: `WatchlistService` add/remove under its lock, with rollback, raising `DuplicateTickerError` / `TickerNotFoundError`. Chat watchlist changes MUST go through it.
- `backend/app/services/portfolio.py`: `value_portfolio` / `get_portfolio`. Build the LLM portfolio context from these so the numbers match the UI.
- `backend/app/db/schema.py`: the `chat_messages` table already exists in the schema (id, user_id, role, content, actions JSON, created_at). `backend/app/db/repository.py` needs chat insert and list functions.
- `backend/app/market/interface.py`: `normalize_ticker()` rejects non-strings and invalid tickers. Use it on every LLM-provided ticker so a `null` ticker fails cleanly (CHAT-05).
- `frontend/lib/portfolio.ts`: `refreshPortfolio()`, `applyTradeResult`, `noteRecoveredFill` / last-fill highlight. Reuse these for D-15.
- `frontend/lib/store.ts`: `useTerminalStore` selection state (D-16), watchlist state, no-flash-on-mount logic.
- `frontend/lib/api.ts`: `apiJson`, `ApiError`. Add `sendChat` and `fetchChatHistory`.
- `frontend/lib/format.ts`: money, quantity and percent formatting for action rows (D-10).
- `frontend/components/Panel.tsx`, `PanelStates.tsx`, `EmptyState.tsx`, `Shimmer.tsx`: panel chrome and states for the chat panel.

### Established Patterns
- Router factories `create_*_router(deps)` are registered in `create_app` (`backend/app/main.py`), before the `/api` JSON 404 catch-all and the static mount. Add `create_chat_router(...)`.
- Blocking work never runs on the event loop: SQLite runs via `asyncio.to_thread`, and the LiteLLM `completion` call must be async (`acompletion`) or run in a thread.
- Invalid input raises `ValueError` / `TradeError` at the boundary. Parsers return `None` instead of raising. Logging uses lazy %-formatting.
- Frontend: Zustand stores with primitive selectors, memoized rows, stable `data-testid`s for the Phase 4 E2E.

### Integration Points
- `frontend/app/page.tsx` `.terminal-grid` and the grid CSS in `frontend/app/globals.css`: add the chat dock area and third column (D-02), the collapsed rail (D-03), and the <1280px overlay behaviour (D-04).
- `backend/app/main.py` lifespan builds `TradeService`, `WatchlistService`, `SnapshotService` and the cache. The chat service needs all of them plus the LLM client and the `LLM_MOCK` flag.
- After chat actions, the frontend must refresh the portfolio and watchlist (AIUI-03) from the actions in the `/api/chat` response.

</code_context>

<specifics>
## Specific Ideas

- Action row format: `✓ Bought 5 NVDA @ $892.10 · $4,460.50`, `✓ Added PYPL to watchlist`, `✗ Buy 500 TSLA — insufficient cash (need $x, have $y)`, `— skipped: depends on failed Buy 10 PYPL`, `— skipped: too many actions in one request`.
- Collapsed rail label is the word **"Chat"**.
- "Yes, do it" after a FinAlly suggestion should execute the suggested trade, so the last ~20 messages must carry enough context for that.

</specifics>

<deferred>
## Deferred Ideas

None. The discussion stayed within phase scope. Suggestion chips, mock-mode script and LLM failure UX were not discussed and are left to Claude's discretion (see above), not deferred.

</deferred>

---

*Phase: 03-ai-chat-copilot*
*Context gathered: 2026-11-25*
