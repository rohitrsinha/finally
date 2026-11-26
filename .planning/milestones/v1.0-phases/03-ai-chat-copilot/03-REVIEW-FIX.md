---
phase: 03-ai-chat-copilot
fixed_at: 2026-11-25T23:45:00Z
review_path: .planning/phases/03-ai-chat-copilot/03-REVIEW.md
iteration: 1
findings_in_scope: 7
fixed: 7
skipped: 0
status: all_fixed
---

# Phase 03: Code Review Fix Report

**Fixed at:** 2026-11-25T23:45:00Z
**Source review:** .planning/phases/03-ai-chat-copilot/03-REVIEW.md
**Iteration:** 1

**Summary:**
- Findings in scope: 7 (WR-01..WR-07; CR-01, WR-08 and IN-08 were already resolved, and Info findings are out of scope)
- Fixed: 7 (WR-03 is a partial fix: client side only, see below)
- Skipped: 0

**Gates after all fixes:** frontend `vitest` 275/275 passed, `tsc --noEmit` clean, `npm run build` succeeded. Backend `pytest` 543 passed, `ruff check` clean.

## Fixed Issues

### WR-01: An exception mid-plan drops already-executed trades from the reply and from chat history

**Files modified:** `backend/app/services/chat_actions.py`, `backend/tests/services/test_chat_actions.py`
**Commit:** 8a26407
**Applied fix:** Moved each action's state read, runtime skip and execution into a new `_run_one` helper. The state read is wrapped in its own `try`. If the read fails, that action gets a `failed` row with code `state_unavailable` and the reason "Not run: your account could not be read". The run then continues, so rows from actions that already committed are returned and persisted. I did not reuse the reviewer's suggested `unknown_outcome` code: the service was never called, so the outcome is known (nothing ran). The frontend shows the reason text through its default branch.
**Regression test:** `test_state_read_failure_keeps_earlier_results`. The second `read_state` call raises `OperationalError`. The test checks that the first buy is still `ok` and that only that position exists.
**Status:** fixed: requires human verification (state-handling logic)

### WR-02: Any HTTP 400 permanently disables structured outputs for the process

**Files modified:** `backend/app/llm/client.py`, `backend/tests/llm/test_client.py`
**Commit:** 500b25c
**Applied fix:** Added `_rejects_response_format()`. It returns true for `UnsupportedParamsError`. It returns false for `ContextWindowExceededError` and `ContentPolicyViolationError`. For any other 400 or `BadRequestError`, it returns true only when the message mentions `response_format`, `json_schema` or "structured output". The message is inspected but never logged. Other 400s now fail the call without a retry, and structured outputs stay on.
**Regression tests:** `test_retry_without_response_format` now uses a realistic rejection message. The new parametrized `test_unrelated_400_keeps_response_format` checks that a context-window error and a generic 400 make one call only and that `response_format` is still sent on the next call.
**Status:** fixed: requires human verification (detection relies on provider message wording)

### WR-03: After the client times out, the resync can run before the server finishes executing trades

**Files modified:** `frontend/lib/chat.ts`, `frontend/tests/chatStore.test.ts`
**Commit:** 3b88e17
**Applied fix:** After an abort or network error, the client resyncs right away as before. It now also refreshes the portfolio and watchlist again at 5s and 15s (`RESYNC_DELAYS_MS`). A new failure replaces the pending timers, and `resetChatForTests` clears them.
**Not applied (needs a design decision):**
- **Server-side deadline.** The reviewer also suggested bounding the trade-lock wait and price wait with the turn deadline. That means adding a deadline parameter to `TradeService.execute`, which the manual trade route also uses, and handling cancellation safely around the lock and the price wait. Wrapping the call in `asyncio.wait_for` is not safe: the commit runs in `to_thread`, so a cancelled await can still commit while the row reports a timeout. The executor already refuses to start an action unless `price_wait + 0.5s` remains, and lock holders are short DB operations.
- **History reload after abort.** Reloading chat history after an abort to show the server's real reply was also not done. `loadChatHistory` only runs from `idle`/`error`, and forcing a reload needs a product decision on how to reconcile the local error bubble.
**Regression test:** "resyncs again after a delay to catch actions the server committed late (WR-03)". It uses fake timers and checks 1, 2 and 3 refreshes at 0s, 5s and 15s, with none after that.
**Status:** fixed (partial: client side only)

### WR-04: Chat action ticker buttons select arbitrary or unwatched symbols, leaving a blank chart

**Files modified:** `frontend/components/ChatActionRow.tsx`, `frontend/tests/ChatActions.test.tsx`
**Commit:** fb62755
**Applied fix:** `ChatActionRow` subscribes to `watchlist` and `held` in the terminal store. A ticker segment renders as the select button only when the ticker is watched or held. Otherwise it renders as plain bold text with no `data-testid`, so raw strings with spaces never end up in test ids. The existing button test now seeds the watchlist.
**Regression test:** "renders unwatched, unheld or invalid tickers as plain text (WR-04)". It covers an invalid ticker, a removed ticker, and a held ticker that is still clickable.
**Status:** fixed

### WR-05: The planner and the executor normalise `side` differently

**Files modified:** `backend/app/services/trades.py`, `backend/tests/services/test_trades.py`, `backend/tests/services/test_chat_actions.py`
**Commit:** 0fd6f80
**Applied fix:** `TradeService.execute` now uses `side.strip().lower()`, the same as `action_plan._plan_one`. Validation still lives only in the service. A side like `" Buy "` now succeeds on the manual trade route too, which is a harmless widening.
**Regression tests:** `test_side_is_stripped_like_the_planner` (service) and `test_padded_side_executes_directly` (executor, direct path).
**Status:** fixed

### WR-06: Blank-line-separated ordered lists render as several lists that all start at 1

**Files modified:** `frontend/lib/markdown.tsx`, `frontend/tests/markdown.test.tsx`
**Commit:** 5501cce
**Applied fix:** `OL_RE` now captures the item number. On a blank line, the renderer looks ahead and keeps the current list open when the next non-blank line is an item of the same kind. An ordered list whose first number is not 1 gets a `start` attribute. Bullet lists separated by blank lines are also merged.
**Regression tests:** "keeps blank-line-separated numbered steps in one list" and "keeps the model's starting number when a list is split by prose".
**Status:** fixed: requires human verification (parser logic)

### WR-07: Re-fetching history while a send is in flight still duplicates the turn

**Files modified:** `frontend/lib/chat.ts`, `frontend/tests/chatStore.test.ts`
**Commit:** d96b09e
**Applied fix:** The success path of `sendChatMessage` is now idempotent. If `reply.user_message_id` is already in the store (restored by a history retry), the local bubble is dropped instead of renamed. If `reply.id` is already present, the assistant row is not appended. `applyChatActions` still runs, because restored rows never refresh the terminal.
**Regression tests:** two tests follow the reviewer's sequence: history `error`, send in flight, retry restores U (and A), then the reply resolves. Both check that ids are unique (`["U", "A"]`). I confirmed both tests fail against the pre-fix code.
**Status:** fixed: requires human verification (state merge logic)

---

_Fixed: 2026-11-25T23:45:00Z_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_
