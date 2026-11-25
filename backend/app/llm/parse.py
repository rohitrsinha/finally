"""Tolerant parser for raw LLM output.

``parse_reply`` never raises: any text either yields a ``ParsedReply`` with a
non-empty message or ``None`` (in which case nothing is executed).
"""

from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass

from .schema import ChatReply

logger = logging.getLogger(__name__)

_FENCE_START = re.compile(r"^\s*```[A-Za-z0-9_-]*\s*\n?")
_FENCE_END = re.compile(r"\n?\s*```\s*$")


@dataclass(frozen=True, slots=True)
class ParsedReply:
    """Message plus raw (unvalidated) trade and watchlist items."""

    message: str
    trades: list[object]
    watchlist_changes: list[object]


def extract_json(text: str) -> dict | None:
    """Find the first JSON object in ``text`` (fenced or surrounded by prose)."""
    try:
        if not isinstance(text, str) or not text.strip():
            return None
        body = _FENCE_END.sub("", _FENCE_START.sub("", text, count=1), count=1)
        decoder = json.JSONDecoder()
        idx = body.find("{")
        while idx != -1:
            try:
                obj, _ = decoder.raw_decode(body, idx)
            except (ValueError, RecursionError):
                obj = None
            if isinstance(obj, dict):
                return obj
            idx = body.find("{", idx + 1)
    except (RecursionError, ValueError):
        return None
    return None


def _as_list(value: object) -> list[object]:
    return list(value) if isinstance(value, list) else []


def parse_reply(raw: str) -> ParsedReply | None:
    """Parse model output into a ParsedReply, or None when unusable."""
    try:
        data: dict | None
        try:
            data = ChatReply.model_validate_json(raw).model_dump()
        except Exception:
            data = extract_json(raw)
        if data is None:
            return None
        message = data.get("message")
        if not isinstance(message, str) or not message.strip():
            return None
        return ParsedReply(
            message=message.strip(),
            trades=_as_list(data.get("trades")),
            watchlist_changes=_as_list(data.get("watchlist_changes")),
        )
    except Exception:
        logger.debug("parse_reply failed", exc_info=True)
        return None
