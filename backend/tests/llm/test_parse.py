"""Tests for the strict LLM schema and the tolerant reply parser."""

from __future__ import annotations

import json

import pytest

from app.llm.parse import ParsedReply, extract_json, parse_reply
from app.llm.schema import ChatReply

CLEAN = '{"message":"hi","trades":[],"watchlist_changes":[]}'
CLEAN_DICT = {"message": "hi", "trades": [], "watchlist_changes": []}


@pytest.mark.parametrize(
    "text",
    [
        CLEAN,
        "```json\n" + CLEAN + "\n```",
        "```\n" + CLEAN + "\n```",
        "Sure! Here you go:\n" + CLEAN,
        "Here: " + CLEAN + " hope that helps",
    ],
)
def test_extract_json_finds_object(text: str) -> None:
    assert extract_json(text) == CLEAN_DICT


@pytest.mark.parametrize("text", ["not json {", "", "[1,2]", "null", "   "])
def test_extract_json_none(text: str) -> None:
    assert extract_json(text) is None


def test_parse_clean_reply() -> None:
    assert parse_reply(CLEAN) == ParsedReply(message="hi", trades=[], watchlist_changes=[])


@pytest.mark.parametrize(
    "payload",
    [
        {"message": "hi", "trades": None, "watchlist_changes": []},
        {"message": "hi", "watchlist_changes": []},
        {"message": "hi", "trades": "oops", "watchlist_changes": []},
    ],
)
def test_parse_bad_trades_become_empty(payload: dict) -> None:
    result = parse_reply(json.dumps(payload))
    assert result is not None
    assert result.trades == []
    assert result.watchlist_changes == []


def test_parse_missing_watchlist_changes() -> None:
    result = parse_reply('{"message": "hi"}')
    assert result == ParsedReply(message="hi", trades=[], watchlist_changes=[])


def test_parse_keeps_items_verbatim() -> None:
    payload = {
        "message": "ok",
        "trades": [{"ticker": None, "side": "buy", "quantity": "5"}, 7, "AAPL"],
        "watchlist_changes": [None, {"ticker": "PYPL", "action": "add"}],
    }
    result = parse_reply(json.dumps(payload))
    assert result is not None
    assert result.trades == payload["trades"]
    assert result.watchlist_changes == payload["watchlist_changes"]


@pytest.mark.parametrize(
    "payload",
    [
        {"trades": []},
        {"message": None},
        {"message": 5},
        {"message": "   "},
        {"message": ["x"]},
    ],
)
def test_parse_unusable_message_is_none(payload: dict) -> None:
    assert parse_reply(json.dumps(payload)) is None


def test_parse_strips_message() -> None:
    result = parse_reply('{"message": "  hello \\n"}')
    assert result is not None
    assert result.message == "hello"


def test_parse_valid_schema_fast_path() -> None:
    raw = json.dumps(
        {
            "message": "Buying",
            "trades": [{"ticker": "AAPL", "side": "buy", "quantity": 2}],
            "watchlist_changes": [{"ticker": "PYPL", "action": "add"}],
        }
    )
    result = parse_reply(raw)
    assert result is not None
    assert result.trades == [{"ticker": "AAPL", "side": "buy", "quantity": 2.0}]
    assert result.watchlist_changes == [{"ticker": "PYPL", "action": "add"}]


@pytest.mark.parametrize(
    "raw",
    ["{" * 5000, "}{", "null", "[" * 5000, '{"message":' * 2000, "x" * 100000, "\x00", "```"],
)
def test_parse_never_raises(raw: str) -> None:
    assert parse_reply(raw) is None


def test_schema_required_and_no_defaults() -> None:
    schema = ChatReply.model_json_schema()
    assert schema["required"] == ["message", "trades", "watchlist_changes"]
    assert "default" not in json.dumps(schema)
    assert schema["additionalProperties"] is False
