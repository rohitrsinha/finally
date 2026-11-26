---
phase: 03-ai-chat-copilot
reviewed: 2026-11-25T21:29:45Z
re_reviewed_diff: cf88ede..HEAD
depth: standard
files_reviewed: 56
files_reviewed_list:
  - .env.example
  - backend/app/api/chat.py
  - backend/app/db/repository.py
  - backend/app/llm/__init__.py
  - backend/app/llm/client.py
  - backend/app/llm/mock.py
  - backend/app/llm/parse.py
  - backend/app/llm/prompt.py
  - backend/app/llm/schema.py
  - backend/app/main.py
  - backend/app/services/action_plan.py
  - backend/app/services/chat.py
  - backend/app/services/chat_actions.py
  - backend/pyproject.toml
  - backend/tests/api/conftest.py
  - backend/tests/api/test_chat.py
  - backend/tests/api/test_chat_mock.py
  - backend/tests/db/test_repository_chat.py
  - backend/tests/llm/test_client.py
  - backend/tests/llm/test_mock.py
  - backend/tests/llm/test_parse.py
  - backend/tests/llm/test_prompt.py
  - backend/tests/services/test_action_plan.py
  - backend/tests/services/test_chat_actions.py
  - backend/tests/services/test_chat_narration.py
  - backend/tests/services/test_chat_service.py
  - frontend/app/globals.css
  - frontend/app/page.tsx
  - frontend/components/ChatActionRow.tsx
  - frontend/components/ChatChips.tsx
  - frontend/components/ChatDock.tsx
  - frontend/components/ChatInput.tsx
  - frontend/components/ChatMessage.tsx
  - frontend/components/ChatPanel.tsx
  - frontend/components/ChatRail.tsx
  - frontend/components/PositionsTable.tsx
  - frontend/components/WatchlistPanel.tsx
  - frontend/lib/api.ts
  - frontend/lib/chat.ts
  - frontend/lib/chatCopy.ts
  - frontend/lib/markdown.tsx
  - frontend/lib/portfolio.ts
  - frontend/lib/stream.ts
  - frontend/lib/watchlist.ts
  - frontend/tests/ChatActions.test.tsx
  - frontend/tests/ChatDock.test.tsx
  - frontend/tests/ChatInput.test.tsx
  - frontend/tests/ChatMessage.test.tsx
  - frontend/tests/ChatPanel.test.tsx
  - frontend/tests/PositionsTable.test.tsx
  - frontend/tests/chatStore.test.ts
  - frontend/tests/markdown.test.tsx
  - frontend/tests/portfolio.test.ts
  - frontend/tests/stream.test.ts
  - frontend/tests/terminalLayout.test.tsx
  - frontend/tests/watchlist.test.ts
findings:
  critical: 0
  warning: 7
  info: 9
  total: 16
resolved:
  - CR-01
  - WR-08
  - IN-08
status: issues_found
---

# Phase 03: Code Review Report

**Reviewed:** 2026-11-25T20:53:57Z (full phase); re-reviewed 2026-11-25T21:29:45Z (gap closure, `cf88ede..HEAD`)
**Depth:** standard
**Files Reviewed:** 56
**Status:** issues_found

## Narrative Findings (AI reviewer)

## Summary

I reviewed the phase 03 chat copilot end to end: the LLM contract layer (`schema`, `parse`, `prompt`, `client`, `mock`), the action planner and executor, the chat service state machine and time budget, the chat router, and the frontend chat store and components. The backend suites for the chat scope pass (298 tests) and `ruff check` is clean. Passing tests do not prove the code is correct, though. Several defects only show up across component lifecycles and failure paths, and the current tests mock those paths away.

Key concerns:
- **Frontend (critical):** opening the chat dock again duplicates the whole conversation. Each mount of `ChatPanel` reloads history and prepends it to messages already in the store. On narrow screens, or when the "collapsed" preference is saved, this happens on the very first open.
- **Backend:** an exception partway through executing a multi-action plan throws away the results of trades that already committed. The turn is then reported as `llm_error` with no actions.
- **LLM client:** any HTTP 400 (for example a context-length or content-policy error) turns off structured outputs for the rest of the process.

Known UAT items are not repeated as new findings. These are UAT-1 (chat panel overflow after collapse/expand: `ChatDock`/`ChatRail`/`ChatPanel`/`page.tsx`/`globals.css`) and UAT-2 (user and assistant bubbles both left-aligned: `ChatMessage.tsx`). CR-01 is a separate defect in the same collapse/expand flow as UAT-1, and the gap-closure fix for UAT-1 should address both.

## Critical Issues

### CR-01: Reopening the chat dock duplicates the entire conversation history (RESOLVED in 78c6526)

**Status:** Resolved by `78c6526 fix(03-16): load chat history once and merge by id (CR-01)`. `loadChatHistory` now returns early for `"loading"` and `"loaded"`, and the merge drops restored rows and id collisions. Regression tests are in `ChatDock.test.tsx` (wide and narrow collapse/reopen with non-empty history) and `chatStore.test.ts`. One narrower race remains when history is re-fetched while a send is in flight. It is tracked separately as WR-07.


**File:** `frontend/lib/chat.ts:92-115`, `frontend/components/ChatPanel.tsx:32-34`, `frontend/components/ChatDock.tsx:66-77`
**Issue:** `ChatDock` unmounts `ChatPanel` when collapsed (it renders `ChatRail` instead) and mounts it again on open. Each mount runs `useEffect(() => void loadChatHistory(), [])`. `loadChatHistory` only skips the load while `historyStatus === "loading"`. Once history is `"loaded"`, it fetches again and runs `messages: [...restored, ...s.messages]`, and `s.messages` already holds the previously restored rows. The result:
- Every collapse/expand cycle (and every narrow-to-wide or overlay switch) adds another full copy of history.
- React gets duplicate `key={m.id}` values, so rendering becomes unreliable.
- `restoredCount` points the "Earlier conversation" divider at the wrong place.

This also happens on first use without any collapse. The store defaults to `dockOpen: true, dockWide: true`, so `ChatPanel` mounts first and its effect starts the history load. That happens before `ChatDock`'s `matchMedia` effect, because child effects run before parent effects. That effect then collapses the dock on narrow screens or when the `finally.chat.open=0` preference is set. The user's first open therefore always duplicates history. `ChatDock.test.tsx` mocks `fetchChatHistory` to return `[]`, so its collapse/reopen tests cannot catch this.
**Fix:** Load history once per page and merge by id:
```ts
export async function loadChatHistory(): Promise<void> {
  const { historyStatus } = useChatStore.getState();
  if (historyStatus === "loading" || historyStatus === "loaded") return;
  useChatStore.setState({ historyStatus: "loading" });
  try {
    const wire = await fetchChatHistory(50);
    const restored = wire.map(/* ... */);
    useChatStore.setState((s) => {
      const ids = new Set(restored.map((m) => m.id));
      const live = s.messages.filter((m) => !m.restored && !ids.has(m.id));
      return { messages: [...restored, ...live], restoredCount: restored.length, historyStatus: "loaded" };
    });
  } catch { useChatStore.setState({ historyStatus: "error" }); }
}
```
Alternatively, move the `loadChatHistory()` call into `ChatDock` or `page.tsx`, which stay mounted, and keep `ChatPanel` mounted but hidden. Add a test that resolves history with messages, then collapses and reopens, and asserts that the message ids are unique.

## Warnings

### WR-01: An exception mid-plan drops already-executed trades from the reply and from chat history

**File:** `backend/app/services/chat_actions.py:135`, `backend/app/services/chat.py:193-205`
**Issue:** `ActionExecutor.run` calls `await self.read_state(...)` (three DB reads plus `get_cash_balance`, which can raise `LookupError`) outside the per-action `try` in `_execute`. If that read raises on action N, it happens after actions 1..N-1 have committed trades. The exception then reaches `ChatService.handle`'s `except Exception`, which persists `ERROR_COPY["llm_error"]` with `actions=[]`. The effects:
- The user is told the AI could not answer, even though money moved.
- The frontend skips `applyChatActions` (`reply.error !== null`), so the portfolio is not refreshed.
- The stored assistant row has no actions, so on the next turn the LLM does not know those trades ran. A natural "try again" can buy the same shares twice.

A `sqlite3.OperationalError` (database locked or busy while a snapshot or manual trade writes) is enough to trigger this.
**Fix:** Keep each action's work inside its own failure boundary so partial results always come back:
```python
else:
    try:
        state = await self.read_state([a.ticker] if a.ticker else [])
    except Exception:
        logger.exception("chat action state read failed")
        row = _describe(a, "failed")
        row.update(code="unknown_outcome" if a.kind == "trade" else "watchlist_error",
                   reason="The action could not be checked")
        failed_prior.append(a); statuses[a.index] = "failed"
        results.append(row); continue
```
Also add a test where `read_state` raises on the second action and assert that the first action's `ok` row is persisted and returned.

### WR-02: Any HTTP 400 permanently disables structured outputs for the process

**File:** `backend/app/llm/client.py:151-159`
**Issue:** When structured output is on (`with_format`), any exception whose class name is `BadRequestError` or `UnsupportedParamsError`, or whose `status_code == 400`, is treated as "the model rejected `response_format`". The code then sets `self._use_response_format = False` for the rest of the process. LiteLLM's `ContextWindowExceededError` and `ContentPolicyViolationError` are both 400-status `BadRequestError` subclasses. One long conversation or one moderated prompt therefore turns off JSON-schema mode for every later turn. That increases malformed or non-JSON replies (`malformed_output`) until the server restarts. The retry also re-sends a request that will fail again for the same reason (context too long).
**Fix:** Only downgrade when the error is actually about `response_format`, and make the downgrade apply to the current call only, or expire after a time limit:
```python
msg = str(exc).lower()
rejected = with_format and (
    type(exc).__name__ == "UnsupportedParamsError"
    or (status == 400 and ("response_format" in msg or "json_schema" in msg))
)
```

### WR-03: After the client times out, the resync can run before the server finishes executing trades

**File:** `frontend/lib/chat.ts:161-200`, `backend/app/services/chat.py:185-190`, `backend/app/services/chat_actions.py:126-146`
**Issue:** The client aborts at 45s and immediately calls `refreshPortfolio()`/`loadWatchlist()`. The server's 40s budget starts before `_chat_lock` is acquired, but each action's execution is not bounded by the deadline. `TradeService.execute` waits on the shared trade lock with no timeout, and then up to `price_wait`. A slow lock holder, or a second tab's chat turn, can push an action past the client abort. The server then commits trades after the UI has shown "Couldn't reach the server", and the resync that already ran misses them. The positions table and cash stay stale until some other refresh happens, and the stored assistant reply (with the real outcomes) is never shown in this session.
**Fix:** After an abort or network error, run the resync again after a delay (for example 5s and 15s), and reload chat history merged by id (see CR-01). On the server, wrap each `_execute` in `asyncio.wait_for(..., max(0, deadline - loop.time()))`. Do not wrap the commit itself, which must stay atomic. Apply the bound to the lock wait and price wait, for example by passing a deadline into `TradeService.execute`.

### WR-04: Chat action ticker buttons select arbitrary or unwatched symbols, leaving a blank chart

**File:** `frontend/components/ChatActionRow.tsx:57-68`, `frontend/lib/chatCopy.ts:45`, `backend/app/services/chat_actions.py:53-54`
**Issue:** Every ticker segment is rendered as a button that calls `useTerminalStore.getState().select(s.value)` with no check. The value comes from `display_ticker`. For an invalid LLM ticker, that is the raw string (e.g. `"Apple Inc"`, or any text up to the model's length). It also includes tickers that were just removed by "Removed X from watchlist" and failed buys of untracked symbols. `select` accepts any string (`store.ts:233`), so `ChartPanel` renders a chart for a ticker with no stream and no history, and stays blank. The raw string also ends up in `data-testid="chat-action-ticker-${s.value}"`, including spaces.
**Fix:** Only render a ticker as a button when it is selectable, and otherwise render plain text:
```tsx
const selectable = useTerminalStore((st) => st.watchlist?.includes(s.value) || st.held.includes(s.value));
```
Alternatively, on the backend, set the row's `ticker` to `None` for invalid tickers and send the raw text in a separate `raw_ticker` field for display only.

### WR-05: The planner and the executor normalise `side` differently

**File:** `backend/app/services/action_plan.py:80-82` vs `backend/app/services/trades.py` (`execute`: `s = side.lower()`)
**Issue:** `_plan_one` strips and lowercases `side`, but `TradeService.execute` only lowercases it. For an LLM side such as `"buy "` or `" Sell"`:
- Dependency analysis (D-21) and `runtime_skip` (D-12) treat the action as a valid buy or sell, and can flag or skip other actions because of it.
- The same action then fails with `invalid_side` when executed directly.
- On the confirmation path it succeeds, because `proposed_rows` stores the planner's normalised `side` and `from_stored` re-submits that.

So the same LLM output behaves differently depending on which path it takes. This contradicts the module's claim that "the services remain the single validation point".
**Fix:** Normalise in one place. Either strip in `TradeService.execute` (`s = side.strip().lower() if isinstance(side, str) else side`), or have `_plan_one` mark a side that is not exactly `buy`/`sell` as invalid (`invalid_code="invalid_side"`) so the plan matches what will execute.

### WR-06: Blank-line-separated ordered lists render as several lists that all start at 1

**File:** `frontend/lib/markdown.tsx:117, 130-145, 170-174, 176-186`
**Issue:** `OL_RE` drops the item number and blank lines call `flushList()`. LLMs often separate numbered steps with blank lines (`"1. Buy 5 NVDA\n\n2. Sell 2 META"`), and that renders as two `<ol>` elements that each show "1.". In a trading copilot, a reply showing "1. ... 1. ... 1." for an ordered plan is misleading, especially next to the D-21 step-numbered action rows.
**Fix:** Capture the number and emit `start` on the first item, and/or keep the list open across a single blank line when the next non-blank line continues it:
```ts
const OL_RE = /^\s{0,3}(\d+)\.\s+(.*)$/;
// list = { ordered, start: Number(m[1]), items: [] } ... createElement("ol", { start: list.start, ... })
```

## Info

### IN-01: `from_stored` crashes the whole turn on a malformed `step`, and cap rows disappear on confirm

**File:** `backend/app/services/chat_actions.py:240, 237-239`
**Issue:** `int(r.get("step", 0))` raises `TypeError` if `step` is `None`, and the turn falls through to the generic `llm_error`. Over-cap rows (`skipped_cap`) shown in the proposal are dropped from the confirmation results, so the "Ran the confirmed plan" summary never mentions them.
**Fix:** Use `int(r.get("step") or 0)` in a try block, and carry `skipped_cap` rows through to the confirmation results.

### IN-02: The mock trade regex grabs prose as a quantity

**File:** `backend/app/llm/mock.py:27-29`
**Issue:** `([0-9]*\.?[0-9]+|\S+)` matches "should I buy more AAPL" as a trade with quantity `"more"`, and "sell some time to think" as `sell some TIME`. Under `LLM_MOCK=true`, an E2E prompt worded like that produces a spurious failed-trade row instead of the analysis reply.
**Fix:** Allow only numeric quantities or the explicit invalid-quantity test tokens, for example `([0-9]*\.?[0-9]+|-[0-9.]+|abc)`.

### IN-03: The error copy is wrong when a request times out waiting for the lock

**File:** `backend/app/services/chat.py:188-190, 177-180`
**Issue:** The turn deadline starts before `_chat_lock` is acquired. A turn that waited more than about 29s (another tab) gets `LLMUnavailable("no time budget left")` and the copy "couldn't get an answer from the AI service", even though no LLM call was made. This is documented as intentional, but the copy is misleading.
**Fix:** Return a distinct `busy` error copy when `cap < 1.0` is caused by waiting for the lock.

### IN-04: The `need` amount uses a stale price

**File:** `backend/app/services/chat_actions.py:192-198`
**Issue:** `need` is computed from the `read_state` price taken before `TradeService.execute`, which re-reads the cache under the lock. The "need $X, have $Y" shown to the user can differ from the price the check actually used.
**Fix:** Include the price and required amount in the `insufficient_cash` `TradeError.extra` from `apply_trade` and use those.

### IN-05: Dead code in `run`

**File:** `backend/app/services/chat_actions.py:141`
**Issue:** `dep.pop("price", None)` has no effect because `_base_row` never sets `price`.
**Fix:** Remove the line.

### IN-06: An orphan assistant error row is written when the history read fails

**File:** `backend/app/services/chat.py:193-205`
**Issue:** If `list_chat_messages` raises, `user_row` is still `None`. `_persist_reply` then writes an assistant error message without the matching user message, and the response gets a fake `user_message_id` (a random UUID).
**Fix:** Skip persisting the assistant row when `user_row is None`, or insert the user message before reading history. Reading history first is the reason `history[-1]` excludes the current turn, so if you swap the order, exclude the current turn from history explicitly.

### IN-07: `LLM_MOCK` parsing is inconsistent with `_bool_env`

**File:** `backend/app/llm/client.py:78`
**Issue:** `LLM_MOCK` is parsed with an inline set and logs no warning for invalid values (for example `LLM_MOCK=ture` quietly runs the real client). `LLM_USE_RESPONSE_FORMAT` goes through `_bool_env`, which does warn. This goes against the project convention of logging "Ignoring invalid %s=%r".
**Fix:** `mock = _bool_env("LLM_MOCK", False)`.

## Gap-closure re-review (2026-11-25)

**Scope:** `git diff cf88ede..HEAD -- frontend/` (commits `6336eff`, `78c6526`, `ec79f93`, `d5736f2`, `698845e`). Files: `app/globals.css`, `lib/chat.ts`, `components/ChatMessage.tsx`, `lib/stream.ts`, and the tests `terminalLayout`, `ChatDock`, `chatStore`, `ChatMessage` and `stream`. The 5 changed test files pass (55 tests).

**Assessment:**
- **CR-01 is resolved** for the reported flow (collapse/expand and narrow first-open). The `"loaded"` early return is the actual fix. The `!m.restored` filter in the merge is now only defensive, because the only path that re-runs the merge is from `"error"`, and that state never holds restored rows. One race with an in-flight send remains (WR-07).
- **Grid change (UAT-1):** this is correct. Every flexible track is `minmax(0, 1fr)`, every grid area has `min-width: 0`, and the fixed widths in the UI-SPEC are unchanged. I found no regression.
- **Bubble alignment (UAT-2):** this is correct. `justify-end`/`justify-start` on the row plus `ml-auto`/`mr-auto` on the column is redundant but harmless. `w-fit max-w-full` keeps the bubble inside the 88% column. The action rows (`w-full`) stretch to the column width, which is what we want.
- **Hidden-tab SSE pause:**
  - I found no timer leak. `hideTimer` is cleared on show and the backoff `timer` is cleared on pause.
  - There is no double-open. `paused` blocks `ensureStream`, and resume clears `paused` before `open`.
  - It is SSR-safe. `document` is guarded in `ensureStream`, and `onVisibilityChange` only runs from a DOM event.
  - The OFFLINE timer is cleared on pause, so a hidden tab never escalates to OFFLINE.
  - Two gaps remain: a tab that loads hidden never releases its connection (WR-08), and one test does not cover the branch it is named after (IN-08).

### WR-07: Re-fetching history while a send is in flight still duplicates the turn

**File:** `frontend/lib/chat.ts:109-115` (history merge), `frontend/lib/chat.ts:169-183` (send success path), `backend/app/services/chat.py:194-200`
**Issue:** The merge-by-id only dedupes in one direction. History rows win over live messages that are already in the store, but `sendChatMessage` never checks for rows that history has already restored. Here is a sequence that is reachable:
1. The first history load fails, so `historyStatus` is `"error"`.
2. The user sends a message. `local-1` is appended and the LLM call takes several seconds.
3. During that call, the user clicks **Retry** (`ChatPanel.tsx:146`), or collapses and reopens the dock. Either action remounts `ChatPanel` and calls `loadChatHistory()`, which is allowed from `"error"`.
4. The server has already inserted the user row `U` (`chat.py:197`, before the LLM call), so `U` comes back as a restored row. `local-1` survives the filter because its id differs.
5. The reply arrives. `local-1` is renamed to `U`, which gives two `U` rows and a duplicate React key. The user's message appears twice, once above the "Earlier conversation" divider and once below it.

If the server finishes before the GET reads the DB but the POST response has not reached the client yet, the assistant row `A` is restored too, and the reply appends `A` a second time.
**Fix:** Make the reply path idempotent as well, or defer the history load while a send is pending:
```ts
// sendChatMessage success
useChatStore.setState((s) => {
  const known = new Set(s.messages.filter((m) => m.restored).map((m) => m.id));
  const msgs = s.messages
    .filter((m) => !(m.id === localId && known.has(reply.user_message_id)))
    .map((m) => (m.id === localId ? { ...m, id: reply.user_message_id } : m));
  if (!known.has(reply.id)) msgs.push({ id: reply.id, role: "assistant", /* ... */ });
  return { messages: msgs, unread: s.dockOpen ? s.unread : true };
});
```
Add a test that puts history in `"error"`, starts a send, resolves a retried history that contains `U`, then resolves the reply, and asserts that the ids are unique.

### WR-08: A tab opened in the background never releases its SSE connection

**Status:** RESOLVED in 8350dcd (ensureStream starts paused when the document is hidden).

**File:** `frontend/lib/stream.ts:108-119`
**Issue:** The pause is only armed from a `visibilitychange` event. A tab opened with middle-click or Cmd+click starts out with `document.visibilityState === "hidden"`, and no event fires until the user switches to it. `ensureStream` opens the stream right away and never schedules `pause`. Opening several tickers or links in background tabs, the most common way to get more than 6 tabs, therefore still pins one HTTP/1.1 connection per tab. The visible tab then sits on RECONNECTING, which is the bug that `698845e` set out to fix. The same applies to a tab that is restored hidden at browser startup.
**Fix:** Check the initial state when the stream is first set up:
```ts
if (!visibilityBound && typeof document !== "undefined") {
  document.addEventListener("visibilitychange", onVisibilityChange);
  visibilityBound = true;
  if (document.visibilityState === "hidden") onVisibilityChange();
}
```
Or skip opening entirely when the page starts hidden: set `paused = true` and let the first `visible` event open the stream. Add a test that sets `visibilityState` to `"hidden"` before `ensureStream` and asserts that the stream closes after `HIDDEN_CLOSE_MS`.

### IN-08: The "cancels a pending backoff retry while hidden" test never exercises the timer-only branch

**Status:** RESOLVED in 8350dcd (test now queues the retry before the grace period ends).

**File:** `frontend/tests/stream.test.ts:183-195`
**Issue:** After `emitError(2)`, the backoff timer is 1000ms, but the test advances `HIDDEN_CLOSE_MS` (3000ms). The retry fires first and opens a new `EventSource`, so `pause()` closes a live `es`. The `timer && !es` branch of `pause()` (`stream.ts:86-87`) is never reached. `expect(last().closed)` passes because the second instance was closed, not because a pending retry was cancelled. The test name claims coverage it does not provide.
**Fix:** Make the backoff longer than the grace period before hiding. For example, fail three times so the backoff reaches 4000ms or more, or assert `FakeEventSource.instances.length` before and after the grace period to prove that no retry opened while hidden.

### IN-09: The paused tab reports LIVE, and a resumed stream that hangs never escalates to OFFLINE

**File:** `frontend/lib/stream.ts:83-106`
**Issue:**
- `pause()` leaves `status` at `"live"` with `stale: false`, even though no frames arrive. Anything that reads the status while the tab is hidden is told the data is live, for example a future background snapshot, `document.title`, or a notification.
- On resume, `open(..., true)` sets `"reconnecting"` without arming the OFFLINE timer. If the new `EventSource` stays in `CONNECTING` without firing `onerror`, which is exactly what happens when the per-origin connection pool is exhausted, the header shows yellow RECONNECTING forever instead of escalating to OFFLINE after 10s.
- Every tab switch longer than 3s also briefly flashes RECONNECTING and marks prices stale. That is acceptable, but it should be documented.

**Fix:** In `pause()`, set the status to `"reconnecting"`, or to a dedicated `"paused"` status. In `onVisibilityChange`, call `noteFailure()`, or arm `offlineTimer`, right after `open(...)` on resume. `onopen` clears it.

### IN-10: Alignment tests assert class strings, not layout

**File:** `frontend/tests/ChatMessage.test.tsx` (alignment block), `frontend/tests/terminalLayout.test.tsx` (CSS regex contract)
**Issue:** The UAT-2 tests check for `justify-end`, `ml-auto` and `w-fit` substrings, and the layout test regex-parses `globals.css`. jsdom does no layout, so these tests pin the implementation, not the behaviour. A refactor that keeps the same visual result breaks them, and a Tailwind purge or config issue that drops the classes passes them. They are acceptable as tripwires, but the real-browser check in 03-18 remains the only actual verification.
**Fix:** Add a Playwright assertion comparing `boundingBox().x + width` of a user bubble against the chat log's right edge, and the same for an assistant bubble against the left edge, after collapse and expand.

---

_Reviewed: 2026-11-25T20:53:57Z (full phase); 2026-11-25T21:29:45Z (gap-closure re-review)_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
