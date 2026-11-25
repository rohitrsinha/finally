"""Chat turn orchestration: context, LLM call, failure ladder, execution, D-21 plans.

Public API: ``ChatService``, ``PLAN_COPY``, ``TURN_BUDGET``, ``outcome_note``,
``confirmation_summary``.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from app.db import repository
from app.llm import (
    ERROR_COPY,
    LLMClient,
    LLMUnavailable,
    build_messages,
    format_context,
    parse_reply,
)
from app.llm.prompt import build_narration_messages
from app.market import PriceCache
from app.services.action_plan import is_affirmative
from app.services.chat_actions import ActionExecutor
from app.services.portfolio import get_portfolio
from app.services.watchlist import WatchlistService

__all__ = [
    "ChatService",
    "PLAN_COPY",
    "TURN_BUDGET",
    "outcome_note",
    "confirmation_summary",
]

logger = logging.getLogger(__name__)

HISTORY_LIMIT = 20  # D-20
MAX_MESSAGE_CHARS = 2000
PLAN_TTL_SECONDS = 600
TURN_BUDGET = 40.0  # seconds from entering handle; the client aborts at 45s
ACTION_RESERVE = 10.0  # kept free for actions + persistence after the LLM call
PERSIST_RESERVE = 1.0  # kept free at the end for the assistant insert
LLM_CLIENT_TIMEOUT = 25.0
NARRATION_TIMEOUT = 10.0  # cap for the optional outcome-narration call (D-11)

PLAN_COPY = (
    "These steps depend on each other, so nothing has run yet. Reply **yes** to run them "
    "in order; a step is skipped if the step it needs fails."
)


def confirmation_summary(results: list[dict]) -> str:
    """Deterministic text for a confirmed-plan turn."""
    ok = sum(1 for r in results if r.get("status") == "ok")
    failed = sum(1 for r in results if r.get("status") == "failed")
    skipped = sum(1 for r in results if r.get("status") == "skipped")
    return f"Ran the confirmed plan: {ok} done, {failed} failed, {skipped} skipped."


def outcome_note(results: list[dict]) -> str | None:
    """Note appended to the reply when any executed action did not succeed (D-11)."""
    bad = sum(1 for r in results if r.get("status") != "ok")
    if not bad:
        return None
    return f"**Note:** {bad} of {len(results)} actions did not complete; see the details below."


def _now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="microseconds")


class ChatService:
    """One chat turn at a time: validate, call the LLM, execute, persist, reply.

    D-21 state machine: a dependent multi-action reply is never executed. It is stored as
    ``status: "proposed"`` rows on the assistant message. That plan is pending while it is the
    latest assistant message and younger than ``plan_ttl``. Only an affirmative user turn
    (``is_affirmative``) executes the stored actions (no LLM call); any other user turn goes
    through the LLM and, if it produces a dependent plan again (even an identical one), the plan
    is re-proposed. Any later assistant message consumes the pending plan.

    Time budget: the deadline is taken on entry to ``handle`` (lock waiting counts). The LLM is
    hard-capped by ``min(25s client timeout, remaining - ACTION_RESERVE)`` (<= 30s with the
    client's 5s backstop); actions only start while ``loop.time() + action_start_min <=
    deadline - PERSIST_RESERVE`` and are otherwise skipped with ``skipped_timeout``; narration
    needs ``remaining >= NARRATION_TIMEOUT + PERSIST_RESERVE``. Worst case ~39-40s < 45s.
    """

    def __init__(
        self,
        db_path: Path,
        cache: PriceCache,
        executor: ActionExecutor,
        watchlist_service: WatchlistService,
        llm: LLMClient,
        *,
        history_limit: int = HISTORY_LIMIT,
        plan_ttl: float = PLAN_TTL_SECONDS,
        turn_budget: float = TURN_BUDGET,
    ) -> None:
        self._db_path = db_path
        self._cache = cache
        self._executor = executor
        self._watchlist = watchlist_service
        self._llm = llm
        self._history_limit = history_limit
        self._plan_ttl = plan_ttl
        self._turn_budget = turn_budget
        self._chat_lock = asyncio.Lock()  # never the shared trade lock
        self._deadline: float = 0.0

    # -- helpers ---------------------------------------------------------------------

    @staticmethod
    def _validate(message: object) -> str:
        if not isinstance(message, str):
            raise ValueError("Message must be 1-2000 characters")
        text = message.strip()
        if not text or len(text) > MAX_MESSAGE_CHARS:
            raise ValueError("Message must be 1-2000 characters")
        return text

    def _remaining(self, deadline: float | None = None) -> float:
        d = self._deadline if deadline is None else deadline
        return d - asyncio.get_running_loop().time()

    def deadline_remaining(self) -> float:
        """Seconds left in the current turn (for narration checks)."""
        return self._remaining()

    def _pending_plan(self, history: list[dict]) -> dict | None:
        if not history:
            return None
        last = history[-1]
        if last.get("role") != "assistant":
            return None
        if not any(a.get("status") == "proposed" for a in last.get("actions") or []):
            return None
        try:
            created = datetime.fromisoformat(last["created_at"])
            if created.tzinfo is None:
                created = created.replace(tzinfo=UTC)
        except (KeyError, TypeError, ValueError):
            return None
        if (datetime.now(UTC) - created).total_seconds() > self._plan_ttl:
            return None
        return last

    async def _persist_reply(
        self, user_row: dict | None, content: str, actions: list[dict], error: str | None
    ) -> dict:
        try:
            row = await asyncio.to_thread(
                repository.insert_chat_message,
                self._db_path,
                "assistant",
                content,
                actions or None,
            )
            msg_id, created = row["id"], row["created_at"]
        except Exception:
            logger.exception("Failed to persist assistant chat message")
            msg_id, created = str(uuid4()), _now_iso()
        return {
            "id": msg_id,
            "user_message_id": user_row["id"] if user_row else str(uuid4()),
            "message": content,
            "actions": actions,
            "error": error,
            "created_at": created,
        }

    async def _call_llm(self, messages: list[dict[str, str]]) -> str:
        cap = min(LLM_CLIENT_TIMEOUT, self._remaining() - ACTION_RESERVE)
        if cap < 1.0:
            raise LLMUnavailable("no time budget left")
        return await asyncio.wait_for(self._llm.complete(messages, timeout=cap), cap + 0.5)

    # -- turn ------------------------------------------------------------------------

    async def handle(self, message: object) -> dict:
        """Run one chat turn and return the response contract dict."""
        text = self._validate(message)
        loop = asyncio.get_running_loop()
        deadline = loop.time() + self._turn_budget
        async with self._chat_lock:
            self._deadline = deadline
            user_row: dict | None = None
            try:
                history = await asyncio.to_thread(
                    repository.list_chat_messages, self._db_path, self._history_limit
                )
                user_row = await asyncio.to_thread(
                    repository.insert_chat_message, self._db_path, "user", text
                )
                return await self._turn(text, history, user_row, deadline)
            except Exception:
                logger.exception("Chat turn failed")
                return await self._persist_reply(
                    user_row, ERROR_COPY["llm_error"], [], "llm_error"
                )

    async def _turn(self, text: str, history: list[dict], user_row: dict, deadline: float) -> dict:
        run_deadline = deadline - PERSIST_RESERVE

        pending = self._pending_plan(history)
        if pending is not None and is_affirmative(text):
            actions, steps = self._executor.from_stored(pending["actions"])
            results = await self._executor.run(actions, steps=steps, deadline=run_deadline)
            return await self._persist_reply(
                user_row, confirmation_summary(results), results, None
            )

        if not self._llm.available:
            return await self._failure(user_row, "not_configured")

        portfolio = await asyncio.to_thread(get_portfolio, self._db_path, self._cache)
        watchlist = await asyncio.to_thread(self._watchlist.list_items)
        messages = build_messages(format_context(portfolio, watchlist), history, text)
        try:
            raw = await self._call_llm(messages)
        except (LLMUnavailable, TimeoutError, asyncio.TimeoutError):
            return await self._failure(user_row, "llm_error")
        except Exception:
            logger.exception("LLM call failed")
            return await self._failure(user_row, "llm_error")

        parsed = parse_reply(raw)
        if parsed is None:
            return await self._failure(user_row, "malformed_output")

        plan = await self._executor.plan(parsed.trades, parsed.watchlist_changes)
        if plan.needs_confirmation:
            rows = self._executor.proposed_rows(plan)
            return await self._persist_reply(user_row, PLAN_COPY, rows, None)

        results = await self._executor.run(plan.actions, plan.over_cap, deadline=run_deadline)
        content = parsed.message
        note = outcome_note(results)
        if note is not None:
            narrated = await self._narrate(text, parsed.message, results)
            content = narrated if narrated is not None else f"{content}\n\n{note}"
        return await self._persist_reply(user_row, content, results, None)

    async def _narrate(self, user_text: str, draft: str, results: list[dict]) -> str | None:
        """Rewrite the reply from real outcomes (D-11); None means use the outcome note.

        Only the narration ``message`` is used: any trades/watchlist_changes are discarded.
        """
        if not self._llm.supports_narration:
            return None
        if not any(r.get("status") in ("failed", "skipped") for r in results):
            return None
        remaining = self.deadline_remaining()
        if remaining < NARRATION_TIMEOUT + PERSIST_RESERVE:
            return None
        cap = min(NARRATION_TIMEOUT, remaining - PERSIST_RESERVE)
        try:
            raw = await asyncio.wait_for(
                self._llm.complete(
                    build_narration_messages(user_text, draft, results), timeout=cap
                ),
                cap + 0.5,
            )
        except (LLMUnavailable, TimeoutError, asyncio.TimeoutError):
            return None
        except Exception as exc:
            logger.warning("Narration call failed: %s", type(exc).__name__)
            return None
        parsed = parse_reply(raw)
        if parsed is None or not parsed.message.strip():
            return None
        return parsed.message

    async def _failure(self, user_row: dict, code: str) -> dict:
        return await self._persist_reply(user_row, ERROR_COPY[code], [], code)
