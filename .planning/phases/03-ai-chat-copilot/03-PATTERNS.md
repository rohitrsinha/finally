# Phase 3: AI Chat Copilot - Pattern Map

**Mapped:** 2026-11-25
**Files analyzed:** 33 (new + modified)
**Analogs found:** 31 / 33 (the LLM client and the markdown renderer have no real analog)

Note: CONTEXT.md overrides RESEARCH.md. D-12 is outcome-based dependency skipping (not the literal same-ticker rule). D-21 adds a confirmation turn for dependent multi-action commands. The pattern excerpts below are structural only; the planner must apply D-12 and D-21 on top of RESEARCH Pattern 4.

## File Classification

### Backend

| New/Modified File | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `backend/app/llm/__init__.py` | package API | n/a | `backend/app/market/__init__.py` (docstring + `__all__`) | exact |
| `backend/app/llm/schema.py` | model | transform | `backend/app/api/portfolio.py` `TradeRequest` (pydantic) | role-match |
| `backend/app/llm/parse.py` | utility | transform | `backend/app/services/trades.py` `parse_quantity` (returns or raises cleanly) plus the market parsers that return `None` | role-match |
| `backend/app/llm/prompt.py` | utility | transform | `backend/app/services/portfolio.py` (`get_portfolio` output is the prompt input) | partial |
| `backend/app/llm/client.py` | service (external API adapter) | request-response | `backend/app/market/massive_client.py` (external API, failures swallowed and logged) and `market/interface.py` (ABC) | role-match |
| `backend/app/llm/mock.py` | service | transform | `backend/app/market/simulator.py` (deterministic, seedable twin of a real source behind the same interface) | role-match |
| `backend/app/services/chat.py` | service | request-response + CRUD | `backend/app/services/trades.py` (class with injected deps, async, `to_thread`, `TradeError` mapping) | exact |
| `backend/app/services/chat.py` (dependency analysis fn, D-12/D-21) | utility | transform | pure-math split in `market/simulator.py` `GBMSimulator` (pure logic separate from asyncio plumbing) | role-match |
| `backend/app/api/chat.py` | route | request-response | `backend/app/api/portfolio.py` | exact |
| `backend/app/db/repository.py` (+`insert_chat_message`, `list_chat_messages`) | repository | CRUD | `insert_snapshot` / `list_snapshots` in the same file | exact |
| `backend/app/main.py` (modify) | config/wiring | n/a | itself (`create_app`) | exact |
| `backend/pyproject.toml` (+litellm, pydantic) | config | n/a | itself | exact |
| `backend/tests/llm/test_parse.py`, `test_prompt.py`, `test_client.py`, `test_mock.py` | test | transform | `backend/tests/services/test_trades.py` (parametrized pure tests) | role-match |
| `backend/tests/services/test_chat.py` / `test_chat_executor.py` | test | request-response | `backend/tests/services/test_trades.py` (`parts` fixture) | exact |
| `backend/tests/api/test_chat.py`, `test_chat_mock.py` | test | request-response | `backend/tests/api/test_trade.py` plus `tests/api/conftest.py` | exact |
| `backend/tests/db/test_repository_chat.py` | test | CRUD | `backend/tests/db/test_repository_snapshots.py` | exact |
| `backend/tests/conftest.py` / `tests/api/conftest.py` (+`FakeLLMClient`) | test fixture | n/a | `StubSource` in `tests/api/conftest.py` | exact |

### Frontend

| New/Modified File | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `frontend/lib/chat.ts` (`useChatStore`, `applyChatActions`) | store | event-driven/request-response | `frontend/lib/portfolio.ts` | exact |
| `frontend/lib/api.ts` (+`sendChat`, `fetchChatHistory`) | service | request-response | itself (`executeTrade`, `fetchWatchlist`) | exact |
| `frontend/lib/watchlist.ts` (extracted `loadWatchlist`) | utility | request-response | `load` in `components/WatchlistPanel.tsx` | exact (extraction) |
| `frontend/lib/portfolio.ts` (modify: multi-fill highlight) | store | event-driven | itself (`applyTradeResult`, `noteRecoveredFill`) | exact |
| `frontend/lib/markdown.tsx` | utility | transform | none | none |
| `frontend/components/ChatDock.tsx`, `ChatPanel.tsx`, `ChatRail.tsx` | component | event-driven | `components/Panel.tsx` + `WatchlistPanel.tsx` | role-match |
| `frontend/components/ChatMessage.tsx`, `ChatActionRow.tsx`, `ChatInput.tsx`, `ChatChips.tsx` | component | request-response | `components/TradeBar.tsx` (input/submit), `WatchlistRow.tsx` (memoized row) | role-match |
| `frontend/app/page.tsx` (modify: `.area-chat`, `data-chat`) | page | n/a | itself | exact |
| `frontend/app/globals.css` (modify: third column, rail, overlay) | config | n/a | itself lines 84-155 | exact |
| `frontend/tests/Chat*.test.tsx`, `chatStore.test.ts`, `markdown.test.tsx` | test | n/a | `tests/PnlPanel.test.tsx`, `tests/portfolio.test.ts` | exact |

## Pattern Assignments

### `backend/app/api/chat.py` (route, request-response)

**Analog:** `backend/app/api/portfolio.py`

**Imports and loose request model** (lines 1-26): module docstring, `from __future__ import annotations`, and a pydantic model with `Any` fields so business validation returns a uniform `{code, message}` body.
```python
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

class TradeRequest(BaseModel):
    # Loose types so business validation returns uniform {code, message} bodies.
    ticker: Any
    side: Any
    quantity: Any
```
Use `class ChatRequest(BaseModel): message: Any`.

**Router factory and error mapping** (lines 28-55):
```python
def create_portfolio_router(db_path, cache, trade_service) -> APIRouter:
    router = APIRouter(prefix="/api/portfolio", tags=["portfolio"])

    @router.get("/history")
    def read_history(max_points: int = 2000) -> dict:
        limit = min(max(max_points, 100), 10000)      # clamp query param
        ...
    @router.post("/trade")
    async def trade(body: TradeRequest) -> dict:
        try:
            return await trade_service.execute(body.ticker, body.side, body.quantity)
        except TradeError as e:
            raise HTTPException(status_code=400 if e.code in _BAD_REQUEST else 409,
                                detail=e.to_detail()) from None
    return router
```
Copy: `create_chat_router(chat_service, db_path)` with `prefix="/api/chat"`. `POST ""` calls `service.handle(body.message)` and turns `ValueError` into `HTTPException(400, detail={"code": "invalid_message", "message": ...})`. `GET /history` uses a sync `def` with a clamped `limit` (1..200, default 50). Use a factory only, with no module-level router.

---

### `backend/app/main.py` (modify)

**Analog:** itself.

**Wiring**
- Add the import `from app.api.chat import create_chat_router` beside the other routers (lines 24-26).
- Add an `llm: LLMClient | None = None` kwarg to `create_app`, beside `source=` (lines 45-51). Test-injection pattern: `source = source or create_market_data_source(cache, market_config)`. Mirror it with `llm = llm or create_llm_client_from_env()`, where `LLM_MOCK` selects `MockLLMClient`.
- Build `ChatService` right after `trade_service` (line 61), reusing the same `lock`, `watchlist_service`, `trade_service` and `config.db_path`/`cache`.
- Record it on state as lines 79-85 do: `app.state.chat_service = chat_service`.
- Register the router with the others (lines 87-90) and **before** the `/api` 404 catch-all (lines 92-98):
```python
app.include_router(create_portfolio_router(config.db_path, cache, trade_service))
app.include_router(create_chat_router(chat_service, config.db_path))   # add here
```
- Do not add middleware (docstring lines 7-10).
- Optionally warm the litellm import in `lifespan` as a background task, with the same cancel/suppress pattern as `snap_task` (lines 69-76).

---

### `backend/app/services/chat.py` (service, request-response + CRUD)

**Analog:** `backend/app/services/trades.py`

**Header, imports, logger** (lines 1-18):
```python
"""Single trade path: ..."""
from __future__ import annotations
import asyncio
import logging
from pathlib import Path
from app.db import repository
from app.market import MarketDataSource, PriceCache, normalize_ticker
from app.services.portfolio import get_portfolio
from app.services.trade_errors import TradeError
__all__ = [...]
logger = logging.getLogger(__name__)
```

**Constructor injection** (lines 41-64): store `db_path`, `cache`, `lock` and the services as `self._x`. `ChatService.__init__(db_path, cache, trade_service, watchlist_service, llm, *, config...)`.

**Raw values pass straight to the service.** `TradeService.execute(ticker: object, side: object, quantity: object)` (lines 66-80) normalizes the ticker and side and runs `parse_quantity` itself, raising `TradeError(code, message, **extra)`. The executor passes the LLM's raw values through and only translates exceptions into result dicts:
```python
try:
    res = await self._trades.execute(raw["ticker"], raw["side"], raw["quantity"])
    t = res["trade"]   # copy t["price"], t["total"], t["quantity"]; ignore res["portfolio"] (may be None)
except TradeError as e:
    code, reason, extra = e.code, e.message, e.extra   # extra has available_cash / held_quantity
except Exception:
    logger.exception(...)   # -> code "unknown_outcome"
```
`TradeError.to_detail()` is `{code, message, **extra}` (`trade_errors.py` lines 6-14).

**Watchlist** (`services/watchlist.py` lines 12-21, 49-86): `await watchlist.add(raw)` / `.remove(raw)` raise `ValueError` (bad ticker, from `normalize_ticker`), `DuplicateTickerError(.ticker)` or `TickerNotFoundError(.ticker)`. Map these to `invalid_ticker`, `watchlist_duplicate` and `watchlist_not_found`. The router copy in `api/watchlist.py` lines 30-46 gives the human reasons: `"{ticker} is already on your watchlist"` and `"{ticker} is not on your watchlist"`.

**Blocking work off the loop** (trades.py lines 87, 135, 146): `await asyncio.to_thread(repository.fn, self._db_path, ...)`. Use this for `list_chat_messages`, `insert_chat_message` and `get_portfolio` (`services/portfolio.py` line 45, `get_portfolio(db_path, cache)`, sync SQLite). `WatchlistService.list_items()` is sync and cache-backed (`watchlist.py` line 88).

**Locks:** the services take the shared lock internally (trades.py line 82, watchlist.py line 51). Never call them while holding that lock, and never hold it across the LLM call. A separate chat-level `asyncio.Lock` serializes chat turns.

**Pure-logic isolation (D-12/D-21):** put the dependency analysis in one isolated pure function that takes the ordered actions plus the outcomes so far and returns a skip decision. Follow the project split of pure math from asyncio plumbing, as in `GBMSimulator` versus `SimulatorDataSource`. Unit-test it directly.

**Error posture (CONVENTIONS):** background and boundary code catches `Exception`, calls `logger.exception(...)` and keeps going. Lazy %-formatting only. Never put `str(exc)` in a response.

---

### `backend/app/db/repository.py` (+ chat functions)

**Analog:** `insert_snapshot` / `list_snapshots` (lines 226-262).

```python
def insert_snapshot(db_path: Path | str, total_value: float, *,
                    user_id: str = DEFAULT_USER_ID, recorded_at: str | None = None) -> None:
    stamp = recorded_at or datetime.now(UTC).isoformat(timespec="microseconds")
    with connect(db_path) as conn:
        with conn:
            conn.execute("INSERT INTO portfolio_snapshots (id, user_id, total_value, recorded_at) "
                         "VALUES (?, ?, ?, ?)", (str(uuid4()), user_id, float(total_value), stamp))

def list_snapshots(db_path, *, user_id=DEFAULT_USER_ID):
    with connect(db_path) as conn:
        rows = conn.execute("... WHERE user_id = ? ORDER BY recorded_at, rowid", (user_id,)).fetchall()
```
Copy for chat:
- Signature style `(db_path: Path | str, ..., *, user_id: str = DEFAULT_USER_ID)`.
- Microsecond ISO UTC stamp, `str(uuid4())`, `with connect(...) as conn: with conn:`.
- Tuple-placeholder SQL.
- `list_chat_messages(limit)` does `ORDER BY created_at DESC, rowid DESC LIMIT ?`, then reverses to ascending.
- Store `actions` as `json.dumps` text, with `NULL` when empty. Parse defensively on read: bad JSON gives `[]` plus a `logger.warning`.

**Schema** (`backend/app/db/schema.py` lines 62-69): the `chat_messages` columns are `id, user_id, role CHECK IN ('user','assistant'), content NOT NULL, actions TEXT, created_at NOT NULL`. No migration is needed.

---

### `backend/app/llm/client.py`, `mock.py`, `__init__.py`

**Analog:** the `app/market` package (`interface.py` ABC, `simulator.py` and `massive_client.py` as interchangeable implementations, `factory.py` env selection, `__init__.py` with docstring and `__all__`).
- Define an `LLMClient` ABC or Protocol with `async complete(messages) -> str` and an `available` property.
- `LiteLLMClient` and `MockLLMClient` are the two implementations. `MockLLMClient` returns a raw JSON string that goes through the real `parse_reply` and executor.
- Env selection goes in a `create_*` factory, following the CLAUDE.md convention of factories with the `create_` prefix. Invalid env values log `logger.warning("Ignoring invalid %s=%r; using %s", ...)` and fall back (see `MarketDataConfig.from_env` in `market/factory.py`).
- Factories take their dependencies as arguments, with no module-level singletons.
- Use `acompletion` only, with a lazy `litellm` import off the loop, per RESEARCH Pattern 1 and the cerebras skill: `model="openrouter/openai/gpt-oss-120b"`, `reasoning_effort="low"`, `extra_body={"provider": {"order": ["cerebras"]}}`.
- Log the exception class and status only.

---

### `backend/tests/*` (tests)

**Fixture analog (services):** `backend/tests/services/test_trades.py` lines 1-25:
```python
@pytest.fixture
def parts(tmp_path):
    path = tmp_path / "finally.db"
    init_db(path)
    cache = PriceCache(); cache.update("AAPL", 100.0)
    source = StubSource()
    svc = TradeService(path, cache, source, asyncio.Lock(), price_wait=0.05)
    return path, cache, source, svc
```
Build `ChatService` the same way with real `TradeService` and `WatchlistService` over a tmp DB, plus a `FakeLLMClient` (a queue of raw strings or exceptions). `asyncio_mode = "auto"`, so write plain `async def test_...`.

**Fixture analog (API):** `backend/tests/api/conftest.py` has `StubSource(MarketDataSource)`, `make_app(source=None, static_dir=None, snapshot_interval=30.0)` and `client`. Extend `make_app` with an `llm=None` kwarg forwarded to `create_app(llm=...)`. Put `FakeLLMClient` beside `StubSource`.

**API test style:** `tests/api/test_trade.py` uses small helpers (`_db(app)`, `_trade(c, ...)`) with `TestClient(app)` as a context manager so lifespan runs.

**Repo test style:** `tests/db/test_repository_snapshots.py`, with `init_db(tmp_path / "f.db")`, explicit `recorded_at=` stamps to test ordering, and a raw `sqlite3` check on stored values.

---

### `frontend/lib/chat.ts` (store, request-response + event-driven)

**Analog:** `frontend/lib/portfolio.ts`

**Store and side-effect pattern** (lines 1-5, 54-96):
```ts
import { create } from "zustand";
import { apiJson, executeTrade } from "@/lib/api";
import { useTerminalStore } from "@/lib/store";

export const usePortfolioStore = create<PortfolioState>(() => ({ portfolio: null, error: false, lastFill: null }));

export function applyTradeResult(res: TradeResult): void {
  usePortfolioStore.setState((s) => ({
    ...,
    lastFill: { ticker: res.trade.ticker, side: res.trade.side, seq: (s.lastFill?.seq ?? 0) + 1, at: Date.now() },
  }));
  if (res.portfolio === null) void refreshPortfolio();
}
export function noteRecoveredFill(ticker, side) { ... }
export function refreshPortfolio(): Promise<void> { return fetchOnce(); }
export function resetPortfolioForTests(): void { ... }
```
Copy:
- A separate `useChatStore = create<ChatState>(...)` with module-level actions (`sendMessage`, `loadHistory`, `applyChatActions`).
- A `resetChatForTests()` export.
- Never subscribe to the price store (UI-SPEC performance rule).

**`applyChatActions` (live replies only):**
- When there is at least one ok trade, record the fills and call `refreshPortfolio()` once.
- When there is at least one ok watchlist action, call `loadWatchlist()`.
- Selecting a ticker from an action row uses `useTerminalStore.getState().select(ticker)` (`store.ts` line 233).

**Gap, multi-fill highlight (RESEARCH Gap 1):** `LastFill` (portfolio.ts lines 40-45) is a single slot. Extend it additively, for example a `noteFills(fills[])` that bumps a single `seq` and adds a per-ticker map. `PositionsTable.tsx` lines 53/63 and `PnlPanel.tsx` line 16 consume `lastFill`, so keep the manual-trade path and its tests green.

---

### `frontend/lib/api.ts` (modify)

**Analog:** `executeTrade`, `addTicker` (lines 49-58, 37-44):
```ts
export function executeTrade(body): Promise<TradeResult> {
  return apiJson<TradeResult>("/api/portfolio/trade", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
```
Add `sendChat(message, signal?)` using the same shape. `apiJson` passes `...init`, so `signal` works. Add `fetchChatHistory(limit = 50)`. The error type is `ApiError(status, detail)` (lines 4-12). Map `ApiError`, `TypeError` and `AbortError` to the client-network copy in the store.

---

### `frontend/lib/watchlist.ts` (extraction)

**Analog:** `components/WatchlistPanel.tsx` lines 17-23:
```ts
const load = useCallback(() => {
  const { setWatchlist, setWatchlistError } = useTerminalStore.getState();
  fetchWatchlist().then((items) => setWatchlist(items)).catch(() => setWatchlistError(true));
}, []);
```
Extract to `export function loadWatchlist()` and have the panel call it. The behaviour is unchanged. `tests/WatchlistPanel.*.test.tsx` must still pass.

---

### Chat components (`ChatPanel`, `ChatDock`, `ChatRail`, `ChatMessage`, `ChatActionRow`, `ChatInput`, `ChatChips`)

**Panel chrome:** `components/Panel.tsx` (title bar `h-7`, `border-line bg-panel`, `rounded-[4px]`, `text-[11px] font-semibold uppercase tracking-[0.08em] text-muted`). Reuse `Panel` for the open state, or copy its classes into `ChatPanel` if the log needs its own scroll container, since `Panel` uses `overflow-auto` on the body.

**States:**
- Empty state: `components/EmptyState.tsx` takes `heading`, `body`, `testId`. The chat empty state needs a second body line plus chips, so extend it or wrap it.
- Shimmer bubbles: `components/Shimmer.tsx` (`className`, `testId`).
- Retry pattern: `WatchlistPanel.tsx` lines 30-41, a `Couldn't load...` message with a `Retry` button, `text-primary hover:bg-panel-hover`. Reuse it for `chat-history-error` / `chat-history-retry`.

**Selectors:** use primitive Zustand selectors as in `WatchlistPanel` (`useTerminalStore((s) => s.watchlist)`). Wrap `ChatMessage` and `ChatActionRow` in `React.memo`, keyed by message id (see `WatchlistRow.tsx`). `TradeBar.tsx` is the analog for the input/submit and in-flight disable behaviour (read it when planning `ChatInput`).

**Page wiring (`app/page.tsx`)** (lines 17-35): add a sibling `<div className="area-chat" data-testid="chat-area"><ChatDock /></div>` after `area-portfolio`, and a `data-chat` attribute on `<main className="terminal-grid">`. The existing areas are `area-watch flex min-h-0 flex-col`, `area-chart`, `area-trade`, `area-portfolio`.

**CSS (`app/globals.css`)**
- Lines 125-131: `@media (min-width: 1024px) { .terminal-grid { grid-template-columns: 320px 1fr 0px; grid-template-areas: "header header header" "watch chart chat" ... } }`. The `chat` area already exists, so replace the `0px` track.
- Lines 147-150: `@media (min-width: 1280px) { .terminal-grid { grid-template-columns: 360px 1fr 0px; } }`.
- Per UI-SPEC: 1024-1279px uses a `32px` third column, >=1280px open uses `340px`, >=1600px open uses `360px`, collapsed uses `32px`. Select by `[data-chat="open|collapsed"]`.
- Add `.terminal-grid > .area-chat { grid-area: chat; min-height: 0; min-width: 0 }`, with no grid-track transition.
- `@media (prefers-reduced-motion: reduce)` is at lines 153-158. Add the typing-dot animation to that block.

---

### Frontend tests

**Analog:** `tests/PnlPanel.test.tsx` and `tests/portfolio.test.ts`.
```ts
vi.mock("@/lib/api", () => ({ apiJson: vi.fn(), executeTrade: vi.fn() }));
import { apiJson } from "@/lib/api";
const mocked = vi.mocked(apiJson);
beforeEach(() => { resetPortfolioForTests(); mocked.mockReset(); });
```
- Mock `@/lib/api` including `sendChat` and `fetchChatHistory`.
- Reset every store in `beforeEach` (`resetPortfolioForTests`, `resetStoreForTests`, plus the new `resetChatForTests`).
- Count `apiJson` calls by path, as `historyCalls()` does in `PnlPanel.test.tsx` lines 46-48. Use the same approach to assert `/api/portfolio` is fetched once per reply.
- Component tests use `@testing-library/react` with `vi.hoisted` mocks for the charts. The chat panel does not need chart mocks, but the page-level grid tests do.

---

## Shared Patterns

### Raw-value passthrough and single validation point
**Source:** `backend/app/services/trades.py` lines 66-80 and `backend/app/services/watchlist.py` lines 49-50.
**Apply to:** `services/chat.py` executor. Never re-validate tickers, sides or quantities in chat code. Pass raw LLM values to `TradeService.execute` and `WatchlistService.add/remove`, and map their exceptions.

### Error mapping to uniform `{code, message}`
**Source:** `trade_errors.py` lines 6-14 plus the router mapping in `api/portfolio.py` lines 18, 46-53.
**Apply to:** `api/chat.py` (400 for an invalid message) and the action-result dicts.
Action result shape from RESEARCH Pattern 4 matches the UI contract: `{kind, status: ok|failed|skipped, ticker, side?, quantity?, price?, total?, watchlist_action?, code?, reason?, need?, have?, held?, depends_on?}`.
`TradeError.extra` carries `available_cash` (use as `have`) and `held_quantity` (use as `held`).

### Blocking work off the event loop
**Source:** `trades.py` lines 87, 135, 146 (`asyncio.to_thread`). **Apply to:** all repository and `get_portfolio` calls in the chat service. LLM calls use only `acompletion`.

### Logging
**Source:** `trades.py` line 18, 101, 148. `logger = logging.getLogger(__name__)` with lazy %-formatting and `logger.exception` for unexpected failures.

### Factories, not singletons
**Source:** `create_portfolio_router(...)`, `create_watchlist_router(service)`, `create_market_data_source(cache, config)`. **Apply to:** `create_chat_router` and the LLM client factory.

### Module style
Every module has a docstring and `from __future__ import annotations`. Double quotes, line length 100, ruff rules E, F, I, N, W, full annotations, and PEP 604 unions.

### Frontend store pattern
**Source:** `lib/portfolio.ts` (module-level actions around a `create()` store, `reset*ForTests`). **Apply to:** `lib/chat.ts`.

## No Analog Found

| File | Role | Data Flow | Reason |
|---|---|---|---|
| `backend/app/llm/client.py` (`LiteLLMClient` internals) | adapter | request-response | No existing LLM or async external-HTTP code. Only `massive_client.py` is a loose structural analog (thread-wrapped sync SDK). Use `.claude/skills/cerebras/SKILL.md` and RESEARCH Pattern 1. |
| `backend/app/llm/parse.py` (`extract_json`, lenient walk) | utility | transform | No JSON-recovery code exists. Use RESEARCH Pattern 2 (`raw_decode` plus fence strip). |
| `frontend/lib/markdown.tsx` | utility | transform | No markdown or React-element tokenizer exists. Use the RESEARCH "Markdown renderer" spec and the UI-SPEC contract (allowed elements only, no `dangerouslySetInnerHTML`). |
| D-21 pending-plan confirmation state | service logic | state machine | No analog. Decide where plans are held (LLM-prompted, or a backend pending plan derived from stored history/actions). Whichever is chosen, the backend must never execute a dependent chain without a confirmation turn. |

## Metadata

**Analog search scope:** `backend/app/{api,services,db,market}`, `backend/tests/{api,services,db}`, `frontend/{app,lib,components,tests}`
**Files read:** about 25
**Pattern extraction date:** 2026-11-25
