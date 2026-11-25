"""Chat message repository tests."""

import logging
import sqlite3

import pytest

from app.db import init_db, repository


@pytest.fixture
def db(tmp_path):
    p = tmp_path / "f.db"
    init_db(p)
    return p


def _raw(db, sql, params=()):
    c = sqlite3.connect(db)
    rows = c.execute(sql, params).fetchall()
    c.commit()
    c.close()
    return rows


def test_insert_user_message_stores_null_actions(db):
    m = repository.insert_chat_message(db, "user", "hi")
    assert m["role"] == "user" and m["content"] == "hi" and m["actions"] == []
    assert len(m["id"]) == 36
    assert "." in m["created_at"]
    assert _raw(db, "SELECT actions FROM chat_messages")[0][0] is None


def test_insert_with_actions_roundtrip(db):
    acts = [{"kind": "trade", "status": "ok"}]
    m = repository.insert_chat_message(db, "assistant", "ok", acts)
    assert m["actions"] == acts
    assert '"kind"' in _raw(db, "SELECT actions FROM chat_messages")[0][0]
    assert repository.list_chat_messages(db)[0]["actions"] == acts


def test_empty_actions_stored_null(db):
    repository.insert_chat_message(db, "assistant", "x", [])
    assert _raw(db, "SELECT actions FROM chat_messages")[0][0] is None


def test_bad_role(db):
    with pytest.raises(ValueError):
        repository.insert_chat_message(db, "system", "x")


def test_limit_and_order(db):
    repository.insert_chat_message(db, "user", "a", created_at="2026-01-01T00:00:01+00:00")
    repository.insert_chat_message(db, "user", "b", created_at="2026-01-01T00:00:02+00:00")
    repository.insert_chat_message(db, "user", "c", created_at="2026-01-01T00:00:02+00:00")
    out = repository.list_chat_messages(db, limit=2)
    assert [m["content"] for m in out] == ["b", "c"]


def test_invalid_json_reads_empty(db, caplog):
    repository.insert_chat_message(db, "assistant", "x")
    _raw(db, "UPDATE chat_messages SET actions = 'not json'")
    with caplog.at_level(logging.WARNING):
        assert repository.list_chat_messages(db)[0]["actions"] == []
    assert "invalid actions JSON" in caplog.text


def test_non_list_json_reads_empty(db):
    repository.insert_chat_message(db, "assistant", "x")
    _raw(db, "UPDATE chat_messages SET actions = '{\"a\": 1}'")
    assert repository.list_chat_messages(db)[0]["actions"] == []


@pytest.mark.parametrize("limit", [0, -3])
def test_nonpositive_limit(db, limit):
    repository.insert_chat_message(db, "user", "a")
    assert repository.list_chat_messages(db, limit=limit) == []
