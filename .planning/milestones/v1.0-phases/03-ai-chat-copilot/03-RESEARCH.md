# Phase 3: AI Chat Copilot - Research

**Researched:** 2026-11-25
**Domain:** LLM chat copilot (LiteLLM -> OpenRouter -> Cerebras gpt-oss-120b), structured output, action execution through existing services, FastAPI chat endpoints, Next.js chat dock UI
**Confidence:** MEDIUM (backend integration design HIGH; live structured-output behaviour of gpt-oss-120b via OpenRouter/Cerebras is UNVERIFIED because no API key was available, so the spike is a gated task and the design is built to survive either outcome)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Chat panel **open by default** on first load; open/collapsed remembered in `localStorage`.
- **D-02:** Open at >=1280px: panel **pushes the grid** as a real third column (~340-380px) using the dock slot reserved in Phase 1 D-01. Nothing covered.
- **D-03:** Collapsed: **thin vertical rail** (~32-40px) on the right edge labelled **"Chat"**; click expands; expanded header has a collapse control.
- **D-04:** Below 1280px starts collapsed to the rail; when opened it **overlays** the right edge (no reflow). localStorage preference applies only at desktop widths.
- **D-05:** **Chat bubbles**: user right, assistant ("FinAlly") left, Phase 1 dark palette, compact, no drop shadows.
- **D-06:** Auto-growing textarea (~4 lines); **Enter sends, Shift+Enter newline**; purple `#753991` Send; input and Send **disabled while awaiting** (single in-flight); empty/whitespace not sent.
- **D-07:** Assistant messages render **light markdown** (bold, italics, bullet/numbered lists, inline code, line breaks). Sanitized, no raw HTML. Tables/headings not required.
- **D-08:** Loading indicator = **typing row** (assistant bubble with animated dots) in the log; auto-scroll unless user scrolled up.
- **D-09:** Executed actions = **compact rows under the assistant bubble**, one line per action, numbers mono. E.g. `✓ Bought 5 NVDA @ $892.10 · $4,460.50`, `✓ Added PYPL to watchlist`.
- **D-10:** Trade rows show **quantity · fill price · total**; total = amount actually charged/credited (Phase 2 02-07 rounding) **from the trade result, not recomputed on the client**.
- **D-11:** Failed action = **red row with specific reason** from `TradeError` codes/messages and watchlist service errors. Assistant text also tells the user what happened: failures are fed back so the reply can mention them (PLAN.md section 9).
- **D-12:** Multi-action: run **in order, each independently**; one failure does not stop/rollback others. If an action **depends on an earlier action in the same reply that failed** (same ticker, e.g. `buy 10 PYPL` failed then `sell 5 PYPL`) it is **not attempted**, shown as `skipped: depends on failed Buy 10 PYPL`; continue with the next.
- **D-13:** Order = **trades first, then watchlist changes**.
- **D-14:** Sanity **cap ~10 actions per reply**; beyond cap not executed, shown `skipped: too many actions in one request`.
- **D-15:** On chat action success: same feedback as manual trade (portfolio refetch, Phase 2 D-03 row highlight, watchlist refresh, new rows no flash).
- **D-16:** **Ticker in an action row is clickable** and selects that ticker in the main chart (same selection state).
- **D-17:** Trade **only on explicit request** or **clear agreement to a trade it proposed**. Analysis never triggers trades. System prompt must say so.
- **D-18:** May **add** tickers it recommends/analyzes; **never removes** unless asked.
- **D-19:** Persona "FinAlly, an AI trading assistant"; concise, data-driven, ~2-6 sentences or short bullets, real numbers from context; at most a brief note that money is simulated.
- **D-20:** Prompt context = live portfolio (cash, positions with P&L, watchlist with live prices, total value) built from existing `value_portfolio`/`get_portfolio` path + **last ~20 chat messages** in order.

### Claude's Discretion
- Suggestion chips (AIUI-04): which prompts and when shown.
- Mock mode script (CHAT-08): how `LLM_MOCK=true` picks its deterministic reply; must cover successful trade, watchlist change, failure path, plus default analysis reply.
- LLM failure UX (CHAT-05): timeout length, user-visible copy on OpenRouter error/timeout/malformed JSON; fallback JSON parse per roadmap flag; never 500; still store a sensible assistant message.
- Chat history: how much `GET /api/chat/history` returns; how restored history (incl. stored action rows) renders.
- Persistence on failure: whether a failed LLM call stores user message + error-assistant message.
- Exact bubble/rail/row styling within Phase 1/2 UI-SPEC tokens (now fixed by 03-UI-SPEC.md).

### Deferred Ideas (OUT OF SCOPE)
None. Token streaming, Docker/start scripts and the Playwright E2E suite are out of this phase (Phase 4).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description (abbreviated; see REQUIREMENTS.md) | Research Support |
|----|-----------------------------------------------|------------------|
| CHAT-01 | POST /api/chat: context + history -> LLM -> structured reply, complete JSON | Sections "LLM client", "Prompt", "ChatService flow", "API shapes" |
| CHAT-02 | Structured output `{message, trades, watchlist_changes}` via gpt-oss-120b/Cerebras | "Structured output strategy", spike script |
| CHAT-03 | Auto-execute trades + watchlist changes through existing services, individual results | "Action executor" |
| CHAT-04 | Persist messages + actions in `chat_messages`; history endpoint | "Persistence", "History endpoint" |
| CHAT-05 | Malformed/invalid/failed LLM never 500; user-visible message | "Failure ladder", error copy map |
| CHAT-06 | Trade validation same as manual (same TradeService) | "Action executor" |
| CHAT-07 | Null/invalid tickers fail cleanly | `normalize_ticker`, lenient parse layer |
| CHAT-08 | `LLM_MOCK=true` deterministic incl. trade, watchlist, failure | "Mock client" |
| AIUI-01..04 | Docked collapsible panel, loading, inline action rows, history restore, chips | "Frontend" + 03-UI-SPEC.md |
| TEST-01 / TEST-02 | Backend and frontend unit tests | "Validation Architecture" |
</phase_requirements>

## Summary

The chat phase is mostly **integration glue** over services that already exist. `TradeService.execute(ticker, side, quantity)` already validates raw/untrusted input (it calls `normalize_ticker`, lowercases `side`, runs `parse_quantity`, raises `TradeError` with codes) and takes the shared lock itself; `WatchlistService.add/remove` do likewise. So the chat executor should pass the LLM's raw values straight through and only translate exceptions into action-result dicts. Nothing in the chat path may hold the shared lock across the LLM call.

The one genuinely uncertain piece is whether `response_format` (JSON schema) is honoured for `openrouter/openai/gpt-oss-120b` pinned to Cerebras. Docs say: Cerebras supports JSON-schema structured outputs incl. `strict: true` for gpt-oss-120b [CITED: inference-docs.cerebras.ai/capabilities/structured-outputs], OpenRouter says support is **per endpoint** and unknown params may be silently dropped unless `provider.require_parameters: true` [CITED: openrouter.ai/docs/guides/features/structured-outputs]. Third-party reports of gpt-oss-120b ignoring `json_schema` on other hosts exist [LOW: community.groq.com thread]. No source confirms the exact OpenRouter->Cerebras combination, and no key was available, so a ready-to-run spike script is included. The design below is **robust whichever way the spike lands**: always describe the JSON shape in the system prompt, send `response_format` behind a config flag, always run a tolerant extractor + per-item validator, and map every failure to a canonical user-facing message with HTTP 200.

Security note that affects planning: LiteLLM had two PyPI supply-chain compromises (1.82.7/1.82.8 in March 2026; 1.107.0 on 2026-10-21) [CITED: docs.litellm.ai/blog/security-update-march-2026; helpnetsecurity.com/?p=388824]. The skill mandates LiteLLM, so keep it, but **pin an exact version via `uv.lock`, never float, never use 1.82.7/1.82.8/1.107.0**, and keep the LLM call behind a thin adapter so it is swappable.

**Primary recommendation:** Add `litellm` (exact pin) + explicit `pydantic`; implement `app/llm/` (schema, prompt, parse, client, mock) and `app/services/chat.py` (ChatService with injected `LLMClient`), a `create_chat_router`, two repository functions, and a Zustand chat slice + hand-rolled markdown renderer on the frontend. Gate the live spike (human, with key) before finalising the `LLM_USE_RESPONSE_FORMAT` default.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| LLM call, prompt build, output parse | API/Backend (`app/llm`) | - | Key must stay server-side |
| Action execution (trades/watchlist) | API/Backend (`ChatService` -> `TradeService`/`WatchlistService`) | - | Single trade path under shared lock (Phase 2 D-16) |
| Chat persistence | Database (`chat_messages`) | Backend repository | Existing table |
| Per-action result numbers (price, total) | Backend | - | D-10: client never recomputes |
| Markdown rendering + sanitization | Browser | - | Output built as React elements |
| Post-action terminal refresh | Browser (stores) | Backend REST refetch | Frontend refetches `/api/portfolio` + `/api/watchlist` |
| Dock layout / collapse state | Browser (CSS grid + localStorage) | - | UI-SPEC |
| Mock LLM | Backend | - | Same parse/execute pipeline, deterministic raw JSON |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| litellm | exact pin, e.g. `==1.108.16` or `1.111.0` (latest 1.111.0, 2026-11-25) [VERIFIED: pypi.org JSON API] | `acompletion` to OpenRouter | Mandated by cerebras skill/PLAN.md [CITED: .claude/skills/cerebras/SKILL.md]. Releases are very frequent (several per day) and it was compromised twice; pin and review the lock diff |
| pydantic | >=2.11 (already installed 2.12.5 transitively via FastAPI) [VERIFIED: uv pip list] | `ChatReply` schema used as `response_format`; request models | Skill requires it; add as explicit dependency |

### Supporting (frontend)
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| (none new) | - | Markdown: hand-rolled renderer (~80 lines) | Allowed subset is tiny and the sanitization contract is stricter than a library default |
| zustand 5.1.0, vitest 5.1.1, @testing-library/react 16.3.3, user-event 14.6.13 | already in `frontend/package.json` [VERIFIED: package.json] | chat slice + tests | existing |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Hand-rolled markdown | `react-markdown` with `skipHtml`, `allowedElements`, `unwrapDisallowed`, custom `a`/`img` renderers [ASSUMED: option names from training] | Pulls the unified/remark/micromark tree (many deps) and still needs overrides to degrade links/headings/tables to plain text as the UI-SPEC demands. Not worth it |
| LiteLLM | `openai` SDK pointed at OpenRouter | Smaller supply chain, but contradicts the locked skill. Mention only as fallback if LiteLLM becomes untenable |
| Second LLM call to narrate failures | Rows + next-turn history only | See Open Question 1 |

**Installation:**
```bash
cd backend
uv add "litellm==<pinned>" "pydantic>=2.11"   # then commit uv.lock; review the lock diff
```
**Version verification:** `curl -s https://pypi.org/pypi/litellm/json` showed latest 1.111.0 (2026-11-25) with 1.108.x/1.109.x/1.110.x patch lines also active [VERIFIED: PyPI]. litellm requires `python>=3.10,<3.16` and pulls openai, aiohttp, httpx, tiktoken, tokenizers, huggingface-hub, boto3, jinja2 etc.; the wheel alone is ~47 MB [VERIFIED: PyPI metadata], so expect a noticeably larger Docker image (Phase 4 concern, mention in handoff).

## Package Legitimacy Audit

slopcheck could not be installed in this session (the install command was blocked by the sandbox classifier), so per protocol the packages are not slopcheck-verified.

| Package | Registry | Age | Downloads | Source Repo | slopcheck | Disposition |
|---------|----------|-----|-----------|-------------|-----------|-------------|
| litellm | PyPI | years (1.x since 2023) | very high | github.com/BerriAI/litellm | unavailable | Named by the project's own skill and PLAN.md (authoritative). Known compromises of 1.82.7, 1.82.8, 1.107.0. **Planner: add a `checkpoint:human-verify` before `uv add`** to confirm the chosen exact version is not in the compromised set and the lock diff is reviewed |
| pydantic | PyPI | years | very high | github.com/pydantic/pydantic | unavailable | Already installed transitively (2.12.5) [VERIFIED]; making it explicit is low risk |

**Packages removed due to slopcheck [SLOP]:** none (not run).
**Packages flagged [SUS]:** none; litellm carries the supply-chain advisory above instead.

## Architecture Patterns

### System Architecture Diagram

```
 Browser (chat panel)
   |  POST /api/chat {message}            GET /api/chat/history?limit=50
   v                                              |
 create_chat_router ------------------------------+
   |
   v
 ChatService.handle(message)      [chat-level asyncio.Lock: one chat turn at a time]
   |-- validate message (non-empty, <=2000 chars) -> 400 {code,message} on violation
   |-- not configured (no key and not mock) -> canned reply, error="not_configured"
   |-- repo.list_chat_messages(last 20)  (thread)   + repo.insert_chat_message(user)
   |-- build context: get_portfolio + WatchlistService.list_items  (thread / sync read)
   |-- build prompt (system + schema + context, history, user)
   v
 LLMClient.complete(messages) -> raw str      (never holds trade lock)
   |  LiteLLMClient: litellm.acompletion(timeout=30) inside asyncio.wait_for(35)
   |  MockClient: deterministic raw JSON from message text (same downstream pipeline)
   |  exceptions/empty content -> error="llm_error"
   v
 parse_reply(raw) -> ParsedReply | None     (fence strip, raw_decode, lenient per-item)
   |  None / no usable "message" -> error="malformed_output", no actions executed
   v
 ActionExecutor.run(parsed)   trades first, then watchlist; cap 10; dependency skip
   |        TradeService.execute(raw ticker, raw side, raw qty)   (own lock use)
   |        WatchlistService.add/remove(raw ticker)
   v
 [optional] follow-up narration call only if >=1 action failed (Open Question 1)
   v
 repo.insert_chat_message(assistant, content, actions JSON)
   v
 200 {id, message, actions[], error|null, created_at, user_message_id}
   |
 Browser: render bubble + action rows; if any ok -> refreshPortfolio() once,
          highlight affected rows, refetch watchlist, refresh P&L history
```

### Recommended Project Structure
```
backend/app/
├── llm/
│   ├── __init__.py        # public API
│   ├── schema.py          # ChatReply/TradeAction/WatchlistChange (strict, response_format)
│   ├── parse.py           # extract_json(), parse_reply() lenient layer -> ParsedReply
│   ├── prompt.py          # SYSTEM_PROMPT, build_messages(), format_context()
│   ├── client.py          # LLMClient Protocol, LiteLLMClient, LLMUnavailable
│   └── mock.py            # MockLLMClient (keyword script)
├── services/chat.py       # ChatService, ActionExecutor, action result builders
├── api/chat.py            # create_chat_router(chat_service)
└── db/repository.py       # + insert_chat_message, list_chat_messages
frontend/
├── lib/chat.ts            # useChatStore slice, sendChat/fetchChatHistory, types, applyChatActions
├── lib/markdown.tsx       # renderMarkdown(text): ReactNode (hand-rolled, allowed subset)
├── lib/api.ts             # + sendChat, fetchChatHistory
└── components/Chat*.tsx   # ChatDock, ChatPanel, ChatRail, ChatMessage, ChatActionRow, ChatInput, ChatChips
```
`create_app` gains `llm: LLMClient | None = None` (like `source=`) so tests inject a fake; env `LLM_MOCK` selects `MockLLMClient`, otherwise `LiteLLMClient`. Register `create_chat_router` **before** the `/api` JSON 404 catch-all in `main.py`.

### Pattern 1: Structured output with defence in depth (works whichever way the spike lands)
**What:** Three layers. (1) Prompt always contains the exact JSON shape and example, so the model is steered even if `response_format` is dropped. (2) `response_format=ChatReply` sent when `LLM_USE_RESPONSE_FORMAT` (default true until the spike says otherwise). (3) Parsing never trusts the model: strip fences -> `json.JSONDecoder().raw_decode` from first `{` -> lenient dict walk. Strict `ChatReply.model_validate_json` is only a fast path, never required.

```python
# Source: .claude/skills/cerebras/SKILL.md (call shape); litellm exception table: docs.litellm.ai/docs/exception_mapping
from litellm import acompletion   # import lazily, see Pitfall 3
MODEL = "openrouter/openai/gpt-oss-120b"
EXTRA_BODY = {"provider": {"order": ["cerebras"]}}   # add "require_parameters": True only if the spike says to

async def complete(self, messages: list[dict]) -> str:
    kwargs = dict(model=MODEL, messages=messages, reasoning_effort="low",
                  extra_body=EXTRA_BODY, timeout=30, num_retries=0,
                  api_key=os.environ["OPENROUTER_API_KEY"])
    if self._use_response_format:
        kwargs["response_format"] = ChatReply
    try:
        resp = await asyncio.wait_for(acompletion(**kwargs), timeout=35)
    except Exception as exc:                      # litellm.* all subclass openai errors; Timeout is 408
        logger.warning("LLM call failed: %s (status=%s)", type(exc).__name__,
                       getattr(exc, "status_code", None))   # never log str(exc): may echo request details
        raise LLMUnavailable from None
    content = resp.choices[0].message.content
    if not content or not content.strip():
        raise LLMUnavailable
    return content
```
Notes: `num_retries=0` because a retry would blow the 45 s client timeout [ASSUMED: litellm default retries are 0 for acompletion; set explicitly anyway]. gpt-oss is a reasoning model: with a low `max_tokens` the reasoning can consume the budget and leave `content` empty; either omit `max_tokens` or set it generously (>=2000) [ASSUMED]; the spike reports `finish_reason` counts to detect `length`.

### Pattern 2: Strict schema model for `response_format`, lenient model for parsing
```python
# Source: Cerebras strict-mode rules (additionalProperties:false on every object, no minItems/maxItems,
#         no pattern/format/oneOf; root must be an object) [CITED: inference-docs.cerebras.ai/capabilities/structured-outputs]
class TradeAction(BaseModel):
    ticker: str
    side: Literal["buy", "sell"]
    quantity: float
class WatchlistChange(BaseModel):
    ticker: str
    action: Literal["add", "remove"]
class ChatReply(BaseModel):          # sent as response_format; NO defaults/Optional -> strict-friendly
    message: str
    trades: list[TradeAction]
    watchlist_changes: list[WatchlistChange]
```
Keep the schema free of `Optional`, `Field(ge=...)`, `min_length`, defaults and nested `$ref` surprises (anyOf below root is supported, but `format`/`pattern`/`minItems` are not). The prompt says "always include both arrays (empty if nothing)". **Tolerance lives in `parse.py`, not in this model**: parse to plain dicts; `trades`/`watchlist_changes` of `None`/missing/not-a-list become `[]`; each item is kept as a raw dict `{ticker, side, quantity}` / `{ticker, action}` with whatever values arrived (including `null`), because `TradeService.execute` and `normalize_ticker` already reject bad values with clean codes. Items that are not dicts become a failed action `invalid_order`. `message` must be a non-empty `str`; otherwise treat the whole reply as malformed and execute nothing (cannot show confirmation for unexplained actions).

```python
def extract_json(text: str) -> dict | None:
    s = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip(), flags=re.I)
    dec = json.JSONDecoder()
    for i, ch in enumerate(s):
        if ch == "{":
            try:
                obj, _ = dec.raw_decode(s[i:])
            except ValueError:
                continue
            if isinstance(obj, dict):
                return obj
    return None
```

### Pattern 3: ChatService flow and failure ladder (CHAT-05)
`handle()` wraps everything after input validation in `try/except Exception` and always returns a 200 body. Mapping (copy from UI-SPEC, single source of truth in `app/llm/errors.py` or `services/chat.py`):

| Condition | `error` | `message` (stored + returned) |
|-----------|---------|-------------------------------|
| not `LLM_MOCK` and no `OPENROUTER_API_KEY` (check before any call) | `not_configured` | `The AI service isn't configured. Set OPENROUTER_API_KEY, or run with LLM_MOCK=true.` |
| any exception from the client, timeout, empty content | `llm_error` | `FinAlly couldn't get an answer from the AI service. Try again in a moment.` |
| content not recoverable as JSON, or no usable `message` | `malformed_output` | `I couldn't process that response. Try again, or rephrase your request.` |
| ok | `null` | model message |

Persist the user message and the assistant message in all four cases (UI-SPEC recommendation; keeps history coherent). When building the LLM history, **drop assistant rows whose content equals one of the three canonical error strings**, so errors are not fed back to the model. Never put `str(exc)`, stack, or HTTP status in a response.

Optional degrade step inside `LiteLLMClient`: if the call raises `BadRequestError`/`UnsupportedParamsError` and `response_format` was sent, retry **once** without it (schema stays in the prompt) and remember that for the process lifetime. Cheap insurance if OpenRouter/Cerebras rejects the schema (e.g. strict-mode keyword rejection) instead of ignoring it.

### Pattern 4: ActionExecutor (D-12..D-14, CHAT-03/06/07)
Order: `trades` (in model order) then `watchlist_changes` (in model order); a single counter over the combined list; the 11th and later actions are `skipped` with `code="skipped_cap"` and are **not executed**. Each action is wrapped independently.

```python
# result dict == UI-SPEC consumption shape (frontend must not recompute anything)
{"kind": "trade", "status": "ok", "ticker": "NVDA", "side": "buy", "quantity": 5.0,
 "price": 892.1, "total": 4460.5}                                   # from result["trade"]
{"kind": "trade", "status": "failed", "ticker": "TSLA", "side": "buy", "quantity": 500.0,
 "code": "insufficient_cash", "reason": "Not enough cash to buy 500 TSLA",
 "have": 10000.0, "need": 120275.0}
{"kind": "trade", "status": "skipped", "ticker": "PYPL", "side": "sell", "quantity": 5.0,
 "code": "skipped_dependency", "depends_on": {"side": "buy", "quantity": 10.0, "ticker": "PYPL"}}
{"kind": "watchlist", "status": "ok", "ticker": "PYPL", "watchlist_action": "add"}
{"kind": "watchlist", "status": "failed", "ticker": "AAPL", "watchlist_action": "add",
 "code": "watchlist_duplicate", "reason": "AAPL is already on your watchlist"}
```
Exception mapping (verified against current code):
- Trade: `TradeError` -> `code=e.code`, `reason=e.message`; `extra["available_cash"]` -> `have`; `extra["held_quantity"]` -> `held`; `need` is **not** produced by the repository (only `available_cash`), so compute it informationally as `ceil_to_cent(qty * cache.get_price(ticker))` when a price exists, else omit (UI falls back to `insufficient cash`). Codes seen: `invalid_ticker, invalid_side, invalid_quantity, trade_too_small, insufficient_cash, insufficient_shares, no_price`. Any other `Exception` -> `code="unknown_outcome"` (the DB may have committed; UI copy `status unknown - check your positions`), `logger.exception`.
- Watchlist: `ValueError` from `normalize_ticker` -> `invalid_ticker`; `DuplicateTickerError` -> `watchlist_duplicate`; `TickerNotFoundError` -> `watchlist_not_found`; other `Exception` -> `watchlist_error` + log. Add `action` validation: not `add`/`remove` -> `invalid_order`.
- Echo the ticker for display as the normalized value if it normalizes, else the raw value when it is a string, else `null` (UI renders no ticker button for null).
- Dependency rule (D-12, literal reading): before running a **trade**, if an earlier **trade** in the same reply with the same normalized ticker has `status=="failed"`, skip it with `depends_on` = that earlier trade's `{side, quantity, ticker}`. Watchlist actions are independent of trades (so `add NVDA` still runs after a failed `buy NVDA`). See Open Question 2 for the narrower alternative.
- Do NOT recompute `total`; copy `result["trade"]["total"]`/`["price"]`/`["quantity"]`. Ignore `result["portfolio"]` (client refetches once).
- Never call the services while holding any lock; they take the shared lock internally. GR-01 (price wait outside the lock for untracked buys, up to `price_wait`=2 s each) means a reply with several off-watchlist buys can take several seconds; keep this in mind for the 45 s client timeout (10-action cap x 2 s = 20 s worst case after a <=30 s LLM call; consider an overall action phase budget or run LLM timeout 25-30 s).

### Pattern 5: Prompt and context (D-17..D-20)
System message = persona + rules + schema/example + context. Context text is rebuilt every turn (never stored):
```
Cash: $6,420.50 | Total value: $10,512.30 | Unrealized P&L: +$512.30
Positions: NVDA 4 sh, avg $880.00, now $892.10, P&L +$48.40 (+1.4%), weight 33.9%
Watchlist: AAPL $191.20, ... (PENDING if no price)
```
Build from `get_portfolio(db_path, cache)` (sync, run via `asyncio.to_thread`) and `WatchlistService.list_items()` (sync, cache-backed; `price` is `None` while pending). Compute weights from `market_value / total_value` server-side so the model quotes the same numbers as the UI. Rules to state explicitly: execute only on explicit request or clear agreement to a proposal in the preceding messages; analysis never trades; may add tickers it recommends; never remove unless asked; refuse nothing silently; quantities up to 4 decimals; tickers uppercase; always output the JSON object only with both arrays; do not claim a trade happened unless it is in `trades`; money is simulated (brief, only when relevant).
History: last 20 rows, oldest first, role/content only. **Append an outcome summary to each assistant history item** built from its stored `actions` (e.g. `[Executed: bought 5 NVDA @ 892.10; FAILED: buy 500 TSLA - insufficient cash]`), so "yes, do it" works and the model does not repeat an already-executed trade. Truncate any single history content to ~2000 chars. The user's new message is last; it is also what the mock keys off.

### Pattern 6: Mock client (CHAT-08) — same pipeline, deterministic raw JSON
`MockLLMClient.complete(messages)` reads the last `user` message and returns a **raw JSON string** that then goes through the real `parse_reply` and executor (so the parse + execute + persist path is exercised in E2E). Rules, case-insensitive, first match wins:

| Trigger | Output |
|---------|--------|
| contains `mock:error` | raise `LLMUnavailable` -> `llm_error` path |
| contains `mock:malformed` | return `"not json {"` -> `malformed_output` path |
| contains `mock:multi` | trades `[buy 500 TSLA (fails: cash), sell 1 TSLA (skipped: dependency), buy 1 AAPL (ok)]`, watchlist add `PYPL` |
| regex `\b(buy|sell)\s+([\d.]+)\s+([A-Za-z.\-]+)` | one trade with parsed values (so chip `Buy 5 NVDA` succeeds; `Buy 500 TSLA` fails with insufficient cash; `Sell 999 AAPL` fails insufficient shares; null ticker case via `buy 5 null`-style bait returns `"ticker": null`) |
| regex `\b(add|remove)\s+([A-Za-z.\-]+)\s+(to|from)` | one watchlist change (chip `Add PYPL to my watchlist` succeeds) |
| contains `risk` | analysis text, no actions |
| default (incl. `Analyze my portfolio`) | analysis text citing the context numbers if present, no actions |

Select the mock with `LLM_MOCK` in {`true`,`1`,`yes`} (case-insensitive); **mock takes precedence over a present API key**. The mock must never import litellm. Because it parses the user text, keep its output deterministic (no timestamps/random).

### Pattern 7: Persistence and API shapes
Repository (match existing style: functions take `db_path`, use `connect`, UUID ids, ISO timestamps UTC):
```python
def insert_chat_message(db_path, role: str, content: str, actions: list[dict] | None = None,
                        *, created_at: str | None = None, user_id=DEFAULT_USER_ID) -> dict: ...
def list_chat_messages(db_path, limit: int = 50, *, user_id=DEFAULT_USER_ID) -> list[dict]:
    # SELECT ... ORDER BY created_at DESC, rowid DESC LIMIT ?  then reverse -> ascending
```
`actions` is stored as JSON text (`json.dumps`), `NULL` for user messages and for assistant messages with no actions? Store `[]`-> store `NULL` when empty to keep rows small; reader returns `[]` for NULL on assistant rows. Timestamps with microseconds so ordering is stable; tie-break by implicit `rowid`. Parse stored JSON defensively (bad JSON -> `[]`, log).

`POST /api/chat` body `{message: str}` (loose type, validate manually like `TradeRequest`): non-string / blank after strip / >2000 chars -> **400** `{"code": "invalid_message", "message": ...}`. Success **200**:
```json
{"id": "uuid", "user_message_id": "uuid", "message": "...", "actions": [ ...action dicts... ],
 "error": null, "created_at": "2026-11-25T12:00:00.123456+00:00"}
```
`error` in `{null, "not_configured", "llm_error", "malformed_output"}`. `GET /api/chat/history?limit=50` -> `{"messages": [{"id","role","content","actions","created_at"}]}` ascending; clamp `limit` to 1..200, default 50 (UI-SPEC: most recent 50). Error assistant messages carry no flag in history (UI-SPEC: restore as ordinary bubbles).

### Pattern 8: Frontend integration points (verified against code)
- `lib/api.ts`: add `sendChat(message, signal)` and `fetchChatHistory(limit=50)`; `AbortController` 45 s in the store action; map thrown `ApiError`/`TypeError`/`AbortError` to the client-network copy (`Couldn't reach the server...`) and, per UI-SPEC, trigger one silent `refreshPortfolio()` + watchlist refetch because actions may have run.
- **Gap 1: `lastFill` is a single `{ticker, side, seq, at}`.** `PositionsTable.tsx:53,63` highlights only the row whose ticker equals `lastFill.ticker`; `PnlPanel.tsx:16` refetches history on `lastFill.seq`. A reply with several ok trades must highlight each affected row. Plan a small extension (e.g. add `lastFills: Record<string, number>` seq-per-ticker, or call a new `noteFills(fills[])` that also bumps one `seq`) without breaking the manual-trade path/tests. `noteRecoveredFill(ticker, side)` exists for single fills.
- **Gap 2: watchlist refetch lives inside `WatchlistPanel.tsx` (`load` callback with `fetchWatchlist().then(setWatchlist)`).** Extract to `lib/watchlist.ts` (`loadWatchlist()`), reuse from the panel and from chat (`refreshAfterActions`). `setWatchlist` already resolves selection and handles price seeding; no-flash-on-mount is preserved because rows only flash on SSE price deltas.
- Selecting a ticker from an action row: `useTerminalStore.getState().select(ticker)`; `resolveSelection` keeps held tickers selectable. For a non-watchlist, non-held ticker (failed row) selection may be reset on the next `setWatchlist`/`syncHeld`; acceptable, but mention in tests.
- Grid CSS: `globals.css` currently has `grid-template-columns: 320px 1fr 0px` at >=1024px; replace the `0px` track per UI-SPEC and add `data-chat` attribute handling in `page.tsx`. No grid transition (jank risk on Lightweight Charts, per UI-SPEC).
- Chat store must not subscribe to the price store; memoize `ChatMessage` by id.

### Markdown renderer: recommendation = hand-rolled
Contract (03-UI-SPEC) is a tiny allowed set (`p, strong, em, ul, ol, li, code, pre>code, br`) with everything else degraded to literal text. Implement `renderMarkdown(text): ReactNode[]`:
1. Split fenced blocks (```` ``` ````) -> `<pre><code>` with the raw text as a child.
2. Remaining text split into lines; group consecutive `- `/`* ` lines into `<ul>`, `1. ` lines into `<ol>`; other lines grouped into paragraphs (single newline -> `<br/>`); blank line separates `<p>`.
3. Headings: strip leading `#{1,6}\s` and show as a paragraph. Tables, blockquotes (`>`), hr: left as literal text.
4. Inline tokenizer over a string producing React nodes: `` `code` `` first, then `**bold**`/`__bold__`, then `*italic*`/`_italic_` (non-greedy, no nesting beyond bold>italic); links `[label](url)` -> just `label`; images `![alt](url)` -> `alt`; everything else is a plain string child (React escapes it), so `<script>` and `<img onerror>` appear as inert text.
5. No `dangerouslySetInnerHTML`, no URL ever reaches the DOM. Memoize with `useMemo` keyed on message id.
Test with the UI-SPEC adversarial strings plus unclosed markers (`**bold`), nested lists, very long unbroken tokens.

### Anti-Patterns to Avoid
- **Importing `litellm` at module top level.** Import is slow (seconds) and pulls the whole tree; it would also run in every test. Import inside `LiteLLMClient` on first use, off the loop (`await asyncio.to_thread(importlib.import_module, "litellm")`), ideally warmed in `lifespan` as a background task when not mock. Consider `LITELLM_LOCAL_MODEL_COST_MAP=True` to avoid a network fetch of the cost map at import [ASSUMED: documented LiteLLM env var].
- **Calling sync `completion` in a handler** or holding the shared trade lock while awaiting the LLM.
- **Trusting `response_format`** or doing `ChatReply.model_validate_json(...)` as the only parse; a single bad item (null ticker) must not discard the message or the other actions.
- **Validating tickers/sides/quantities twice with different rules.** Pass raw values to the services; they are the single source of validation.
- **Letting the model see canned error strings as assistant turns**, or leaking `str(exc)`.
- **Executing on a reply with no usable `message`.**

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Ticker validation | regex in chat code | `normalize_ticker` (via `TradeService`/`WatchlistService`) | Already rejects `None`/non-str/too long |
| Trade validation, rounding, locking, untracked-buy price wait | chat-specific trade logic | `TradeService.execute` | Phase 2 D-16 single path; GR-01/02/03 handled |
| Watchlist add/remove with rollback | direct repository writes | `WatchlistService.add/remove` | Lock + compensation + source sync |
| Portfolio numbers for the prompt | own P&L math | `get_portfolio` / `value_portfolio` | Must match UI |
| JSON repair | custom state machine | `json.JSONDecoder.raw_decode` + fence strip; if still failing -> malformed copy | Don't invent a tolerant JSON parser |
| LLM provider plumbing | raw HTTP to OpenRouter | LiteLLM `acompletion` (mandated) behind a thin `LLMClient` | Skill requirement |
| Markdown | full CommonMark parser | the small allowed-subset renderer above | Sanitization contract is stricter than libraries |

## Common Pitfalls

### Pitfall 1: `response_format` silently ignored (or rejected) on the Cerebras route
**What goes wrong:** model returns prose or fenced JSON; or OpenRouter 400s on the schema.
**Why:** OpenRouter support is per endpoint; unknown params may be dropped unless `require_parameters: true`; Cerebras strict mode rejects `minItems/maxItems/pattern/format/oneOf` and requires `additionalProperties:false` on every object [CITED: both docs above].
**Avoid:** schema in the prompt always; fenced/prose-tolerant extractor; one-shot retry without `response_format` on 400; spike decides `require_parameters`.
**Warning signs:** spike strict-valid < 95%, `BadRequestError` counts, fallback-parse rate > 0.

### Pitfall 2: Empty `content` from a reasoning model
gpt-oss spends tokens on reasoning; with a small `max_tokens`, `finish_reason="length"` and empty content. Do not set a low `max_tokens`; treat empty content as `llm_error`.

### Pitfall 3: Event-loop blocking
First `import litellm` and any sync call stall the whole loop, freezing the 500 ms SSE stream (core value). Lazy import off-loop; only `acompletion`; DB reads/writes via `asyncio.to_thread`; `get_portfolio` is sync SQLite -> `to_thread`.

### Pitfall 4: Double execution / history confusion on "yes, do it"
Without outcome summaries in history the model re-proposes or repeats trades. Include executed/failed summaries per assistant turn; serialize chat turns with a chat-level `asyncio.Lock`.

### Pitfall 5: Timeout stacking
LLM 30 s + up to 10 actions with 2 s price waits + persistence vs the 45 s client abort. Use LLM timeout 25-30 s, no retries, and keep the cap at 10; the client's post-timeout silent refresh covers the rare overrun. Starlette does not cancel a running handler on client disconnect, so trades finish and are stored even if the browser gave up [ASSUMED: standard uvicorn/Starlette behaviour for non-streaming endpoints].

### Pitfall 6: Multi-fill highlight and watchlist refresh gaps (see Pattern 8)
Existing `lastFill` single-slot and the in-component watchlist loader will not satisfy D-15/AIUI-03 for multi-action replies without the small refactors listed.

### Pitfall 7: Prompt-injection / hallucinated tickers
LLM output is untrusted. The cap (10), per-item validation and zero-confirmation design are intentional (PLAN.md). Trades on fabricated tickers fail with `no_price` after the 2 s wait; the orphan sweep (GR-02) cleans tracked leftovers. Instruct the model to only trade tickers the user named or that are in context.

## Code Examples

### ChatService core (sketch)
```python
# Source: derived from existing services in backend/app/services (verified in this session)
async def handle(self, message: object) -> dict:
    text = self._validate(message)            # raises ValueError -> router -> 400
    async with self._chat_lock:
        history = await asyncio.to_thread(repository.list_chat_messages, self._db, 20)
        user_row = await asyncio.to_thread(repository.insert_chat_message, self._db, "user", text)
        err, parsed, content = None, None, ""
        if not self._llm.available:
            err = "not_configured"
        else:
            try:
                ctx = await self._build_context()
                raw = await self._llm.complete(build_messages(ctx, history, text))
                parsed = parse_reply(raw)
                if parsed is None:
                    err = "malformed_output"
            except LLMUnavailable:
                err = "llm_error"
            except Exception:
                logger.exception("chat turn failed")
                err = "llm_error"
        actions = await self._executor.run(parsed) if parsed else []
        content = parsed.message if parsed else ERROR_COPY[err]
        row = await asyncio.to_thread(repository.insert_chat_message, self._db, "assistant",
                                      content, actions or None)
        return {"id": row["id"], "user_message_id": user_row["id"], "message": content,
                "actions": actions, "error": err, "created_at": row["created_at"]}
```

### Router
```python
def create_chat_router(service: ChatService, db_path: Path) -> APIRouter:
    router = APIRouter(prefix="/api/chat", tags=["chat"])
    @router.post("")
    async def chat(body: ChatRequest) -> dict:          # ChatRequest.message: Any
        try:
            return await service.handle(body.message)
        except ValueError as e:
            raise HTTPException(400, detail={"code": "invalid_message", "message": str(e)}) from None
    @router.get("/history")
    def history(limit: int = 50) -> dict:
        return {"messages": repository.list_chat_messages(db_path, min(max(limit, 1), 200))}
    return router
```

### Frontend: apply chat actions (live replies only)
```ts
// after sendChat resolves with reply
const okTrades = reply.actions.filter(a => a.kind === "trade" && a.status === "ok");
const okWatch  = reply.actions.some(a => a.kind === "watchlist" && a.status === "ok");
if (okTrades.length) { noteFills(okTrades); await refreshPortfolio(); }   // once
if (okWatch) await loadWatchlist();                                     // extracted loader
```

## Runtime State Inventory
Not a rename/refactor phase: omitted. (Greenfield additions; `chat_messages` table already exists and is empty.)

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Prompt-only JSON ("respond in JSON") | JSON-schema `response_format` (+strict) | 2024-25 | Use it, but still validate (per-endpoint support) |
| Floating `litellm` | Exact pin + lockfile review | after March and October 2026 compromises | Pin; human-verify |

**Deprecated/outdated:** `litellm.InvalidRequestError` (deprecated alias of `BadRequestError`).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | gpt-oss-120b via OpenRouter pinned to Cerebras honours `response_format` json_schema | Pattern 1 | Mitigated by prompt schema + fallback parser + one-shot retry without `response_format`; spike resolves |
| A2 | `acompletion` default `num_retries` is 0; explicit `num_retries=0`/`timeout=` kwargs honoured | Pattern 1 | Slow failures; backstop `asyncio.wait_for(35)` covers it |
| A3 | Reasoning budget can exhaust small `max_tokens` leaving empty content | Pitfall 2 | Low; we avoid low `max_tokens` anyway |
| A4 | `LITELLM_LOCAL_MODEL_COST_MAP=True` avoids import-time network fetch | Anti-patterns | Minor startup latency |
| A5 | Starlette doesn't cancel non-streaming handlers on disconnect | Pitfall 5 | If it did, trades could be cut mid-flight; mitigate by `asyncio.shield` around execute+persist |
| A6 | `react-markdown` option names (`skipHtml`, `allowedElements`, `unwrapDisallowed`) | Alternatives | Irrelevant; not recommended |
| A7 | litellm `response_format=<PydanticClass>` is converted to a strict json_schema (docs page did not state this) | Pattern 2 | If not strict, the model gets a looser schema; the lenient parser handles it. Spike reveals via validity rate |
| A8 | litellm wheel size/dep weight implies a larger Docker image | Standard Stack | Phase 4 image size only |
| A9 | Chosen D-12 dependency rule (same-ticker, trade->trade) matches user intent | Pattern 4 | See Open Question 2 |

## Open Questions (RESOLVED)

1. **Follow-up narration call when an action fails (D-11 "failures are fed back so the reply can mention them")**
   - Known: a single LLM call produces `message` before any trade runs, so it cannot know outcomes. Rows already show failures; the next turn's history will contain them.
   - Recommendation: v1 = single call + rows + outcome-in-history (simple, deterministic, mock-friendly). Add a conditional second plain-text call (reasoning low, 15 s timeout, falls back to the original message) only if the user wants the reply text itself to mention failures. Keep it as a separable plan task; skipped in mock mode. Planner should confirm with the user if D-11 is read strictly.
   - **RESOLVED-BY-PLAN: 03-09, 03-12.** D-11 (clarified in CONTEXT) is guaranteed deterministically in 03-09 (intent-only prompt wording + appended outcome note); 03-12 adds the conditional narration call (failures/skips only, <=10s, inside the 40s turn budget, skipped in mock mode, deterministic fallback).
2. **Dependency-skip scope (D-12)**: literal rule (any later same-ticker trade after a failed same-ticker trade is skipped) can wrongly skip a deliberate fallback like `buy 500 TSLA` (failed) then `buy 5 TSLA`. Narrower rule: skip only a **sell** after a failed **buy** of that ticker. Recommendation: implement the literal rule for D-12 compliance, isolate it in one function so it is a one-line change.
   - **RESOLVED (superseded by CONTEXT D-12, revised after research).** The rule is outcome-based, not same-ticker: skip only an action that became infeasible because an earlier action failed. Implemented as pure `runtime_skip` / `find_dependencies` in 03-03 and applied in 03-07; D-21 confirmation for dependent chains in 03-09.
3. **Final `LLM_USE_RESPONSE_FORMAT` and `require_parameters` defaults** depend on the live spike (needs a human with a key).
   - **RESOLVED-BY-PLAN: 03-15.** Defaults start as true/false (03-06); the human-gated spike in 03-15 applies the decision rule and updates them.
4. **Exact litellm pin** (1.111.0 is newest, but only hours old; a version >= several days old and not 1.107.0 is prudent). Human decision at the verify checkpoint.
   - **RESOLVED-BY-PLAN: 03-01.** Candidate = newest non-yanked release >= 7 days old outside the compromised set, previewed with `uv add --no-sync`, approved at a blocking-human checkpoint before install.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| uv | backend deps/tests | yes | at `/Users/rohitsinha/.local/bin/uv` | - |
| Python | backend | yes | 3.13.3 system / project requires >=3.12 | - |
| Node + vitest | frontend tests | yes (node_modules present, vitest 5.1.1) | - | - |
| OPENROUTER_API_KEY / `.env` | live spike and real chat | **no** | - | `LLM_MOCK=true`; spike is a human-gated task |
| slopcheck | package audit | no (install blocked) | - | human-verify checkpoint before `uv add litellm` |
| Network to PyPI | `uv add` | yes (PyPI JSON reachable) | - | - |

**Missing with no fallback:** none for unit-test work. **Missing with fallback:** live LLM (use fakes + mock).

## Spike specification (gated task)

Script written (not run, needs a key): `.planning/phases/03-ai-chat-copilot/spike/structured_output_spike.py` (the "injection" prompt in it is an intentional test case, not an instruction).

- Run (human, key in env only, never committed): `cd backend && OPENROUTER_API_KEY=... uv run --with "litellm==<pin>" python ../.planning/phases/03-ai-chat-copilot/spike/structured_output_spike.py`
- Three variants to run: default (A: `response_format` on), `--no-response-format` (B), `--require-parameters` (C). 20 prompts each (analysis x4, buy x2, sell x1, oversize sell/buy x2, agree-to-suggestion x2 with history, watchlist add/remove/duplicate x3, null/invalid ticker bait x2, multi-action x2, injection, junk `?`).
- Reports: errors by class, empty-content %, strict-schema-valid %, fallback-parse-recovered %, tolerant (message present) %, latency p50/p95, `finish_reason` counts, and warnings for trades on non-trade prompts / agreement not producing a trade.
- Decision rule: strict-valid >= 95% -> `LLM_USE_RESPONSE_FORMAT=true` default (add `require_parameters` only if variant C is clean and A shows drops); 70-95% -> keep on, rely on fallback; < 70% or dominated by 4xx -> default `false` (variant B). Also record p95 latency to confirm the 30 s timeout is generous and whether ~2-4 s typical.
- Plan consequence: the spike gates only the **default flag and `require_parameters`**; all other tasks are unblocked because the design does not depend on the outcome.

## Validation Architecture

(`workflow.nyquist_validation` is false in `.planning/config.json`; included because the orchestrator requested it. TEST-01/TEST-02 are phase requirements.)

### Test Framework
| Property | Value |
|----------|-------|
| Backend | pytest 9.0.2 + pytest-asyncio (auto mode), FastAPI TestClient; fixtures `make_app`, `client` in `backend/tests/api/conftest.py` |
| Frontend | vitest 5.1.1 + @testing-library/react 16.3.3 + user-event, jsdom; tests in `frontend/tests/*.test.ts(x)` |
| Quick run | `cd backend && uv run --extra dev pytest tests/llm tests/services/test_chat.py tests/api/test_chat.py -x` ; `cd frontend && npx vitest run tests/chat*` |
| Full suite | `cd backend && uv run --extra dev pytest` ; `cd frontend && npm test` |

### Phase Requirements -> Test Map
| Req | Behavior | Type | Command / file | Exists |
|-----|----------|------|----------------|--------|
| CHAT-01/02 | prompt builder includes portfolio, last 20 history, schema; LLM call kwargs (model, extra_body, reasoning_effort, timeout) via fake `acompletion` monkeypatch | unit | `tests/llm/test_prompt.py`, `tests/llm/test_client.py` | Wave 0 |
| CHAT-02/05 | parse: clean JSON, fenced JSON, prose+JSON, truncated JSON, `trades: null`, missing arrays, string qty, null ticker, non-dict items, no `message` | unit | `tests/llm/test_parse.py` | Wave 0 |
| CHAT-03/06 | executor order trades-then-watchlist, independent failure, dependency skip, cap 10, real services against tmp DB + stub source | service | `tests/services/test_chat_executor.py` | Wave 0 |
| CHAT-07 | null/invalid ticker rows `invalid_ticker`, no exception | service | same | Wave 0 |
| CHAT-04 | repository insert/list ordering, JSON actions round-trip, limit clamp, bad JSON tolerance | db | `tests/db/test_repository_chat.py` | Wave 0 |
| CHAT-05 | fake LLM raising / timing out (`asyncio.sleep` > timeout) / returning garbage / empty -> 200 with canonical copy, `error` flag, both messages stored; not-configured path | api | `tests/api/test_chat.py` | Wave 0 |
| CHAT-01/04 | `POST /api/chat` shape, 400 on blank/non-string/>2000, `GET /api/chat/history` order + limit, history excludes nothing | api | same | Wave 0 |
| CHAT-08 | mock script: every chip, `mock:multi`, `mock:error`, `mock:malformed`, determinism (same input -> same output), litellm never imported (`"litellm" not in sys.modules` after a mock-only app run) | unit+api | `tests/llm/test_mock.py`, `tests/api/test_chat_mock.py` | Wave 0 |
| CHAT-01 | no event-loop blocking: during a slow fake LLM call the SSE/`/api/health` endpoint still answers | api | `tests/api/test_chat.py::test_llm_call_does_not_block_loop` | Wave 0 |
| AIUI-01/02 | panel states: rail/open, collapse persistence (localStorage), overlay <1280, Enter/Shift+Enter, disabled while in flight, typing row, optimistic user bubble, error bubble, chips only when empty and disappear after first message, history restore + divider, history error + retry | component | `tests/ChatPanel.test.tsx` | Wave 0 |
| AIUI-03 | action rows for ok/failed/skipped (copy, testids, data attrs, raw numbers, ticker button selects ticker); post-action refresh: one `refreshPortfolio`, multi-row highlight, watchlist refetch, no refresh for restored history, silent refresh on network failure | component/store | `tests/ChatActions.test.tsx`, `tests/chatStore.test.ts` | Wave 0 |
| AIUI-04 / D-07 | markdown: allowed subset renders; `<script>`, `<img onerror>`, `[x](javascript:alert(1))`, headings, tables degrade to inert text; no `<a>`/`<img>`/`<script>` in DOM | unit | `tests/markdown.test.tsx` | Wave 0 |
| perf | chat components do not re-render on price ticks | component | `tests/ChatPanel.test.tsx` (render counter) | Wave 0 |

### Sampling Rate
- Per task commit: quick commands above; per wave: both full suites; phase gate: full suites green plus `ruff check app/ tests/`.
- Live-key behaviour (success criterion 5) is a **manual/human-gated check** using the spike script and one real chat round-trip; not in CI.

### Wave 0 Gaps
- `backend/tests/llm/` (new package with `__init__.py`), `FakeLLMClient` fixture in `tests/conftest.py` (queue of raw strings/exceptions), `create_app(llm=...)` kwarg.
- `frontend/tests/helpers/` additions: mock `fetch` helper for chat endpoints.
- No new framework installs needed.

## Security Domain

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2/V3 Auth/Session | no | single-user localhost by design (PLAN.md) |
| V4 Access Control | no | single user |
| V5 Input Validation | yes | message type/length check; LLM output treated as untrusted and validated by `normalize_ticker`/`parse_quantity`/side check inside services |
| V6 Cryptography | no | none; API key only in env |
| V7 Error handling/logging | yes | never return/log exception strings that may echo request data; log class + status code only; never log the key or full prompts at INFO |
| V10/V13 Output encoding / API | yes | markdown renderer builds React elements, no raw HTML, links not rendered |

### Known Threat Patterns
| Pattern | STRIDE | Mitigation |
|---------|--------|------------|
| Prompt injection via user text causing unintended trades | Tampering | System prompt rules; 10-action cap; same validation as manual trades; simulated money |
| Hallucinated/null/oversized values from LLM | Tampering | per-item validation in services; failed rows, not exceptions |
| XSS via assistant markdown | Tampering/Elevation | allowed-element whitelist, React escaping, no `dangerouslySetInnerHTML`, tests with adversarial strings |
| API key leakage in errors/logs | Info disclosure | key read from env at call time; sanitized error mapping |
| Supply-chain compromise of litellm | Tampering | exact pin + lockfile + human verify; avoid 1.82.7/1.82.8/1.107.0 |
| Resource abuse (unbounded message, history) | DoS | 2000-char cap, history limit clamp, last-20 prompt window, 30 s timeout, serialized turns |

## Sources

### Primary (HIGH confidence)
- Project code read in this session: `backend/app/services/{trades,trade_errors,watchlist,portfolio}.py`, `app/db/{schema,repository}.py`, `app/main.py`, `app/api/{portfolio,watchlist}.py`, `app/market/interface.py`, `frontend/lib/{api,portfolio,store}.ts`, `components/{WatchlistPanel,PositionsTable,PnlPanel}.tsx`, `app/globals.css`
- `.claude/skills/cerebras/SKILL.md`; 03-CONTEXT.md; 03-UI-SPEC.md
- https://inference-docs.cerebras.ai/capabilities/structured-outputs.md (gpt-oss-120b supports JSON schema incl. strict; strict-mode keyword limits)
- https://openrouter.ai/docs/guides/features/structured-outputs.md (per-endpoint support, `require_parameters`, error on unsupported)
- https://docs.litellm.ai/docs/exception_mapping (exception classes/bases)
- PyPI JSON API for litellm (versions, dates, dependencies, wheel size)

### Secondary (MEDIUM confidence)
- https://docs.litellm.ai/blog/security-update-march-2026 and https://www.helpnetsecurity.com/?p=388824 (compromised litellm versions 1.82.7/1.82.8 and 1.107.0)
- https://docs.litellm.ai/docs/completion/json_mode (Pydantic class as `response_format`; conversion/strictness not documented)

### Tertiary (LOW confidence)
- https://community.groq.com/t/structured-outputs-ignored-by-openai-gpt-oss-120b/687 and an aggregator blog on OpenRouter structured output (reports of gpt-oss-120b ignoring json_schema on other hosts; not the Cerebras route)

## Metadata

**Confidence breakdown:**
- Standard stack: MEDIUM (litellm versioning verified; legitimacy gate pending human check)
- Architecture/executor/persistence: HIGH (derived directly from existing code)
- Structured-output behaviour on the target route: LOW until spike runs; design neutralizes the risk
- Frontend integration gaps: HIGH (verified in code)
- Pitfalls: MEDIUM

**Research date:** 2026-11-25
**Valid until:** ~7 days for litellm version/advisory facts; 30 days for the rest
