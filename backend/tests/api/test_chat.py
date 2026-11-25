"""POST /api/chat and GET /api/chat/history tests."""

from __future__ import annotations

import asyncio
import json
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from app.llm import ERROR_COPY, MockLLMClient
from tests.api.conftest import FakeLLMClient, StubSource

_KEYS = {"id", "user_message_id", "message", "actions", "error", "created_at"}


def _reply(message="Hello", trades=None, watch=None) -> str:
    return json.dumps(
        {"message": message, "trades": trades or [], "watchlist_changes": watch or []}
    )


@pytest.mark.parametrize(
    "body",
    [{"message": ""}, {"message": "   "}, {"message": 5}, {}, {"message": "x" * 2001}],
)
def test_invalid_message_is_400(make_app, body):
    with TestClient(make_app(source=StubSource())) as c:
        r = c.post("/api/chat", json=body)
    assert r.status_code == 400
    assert r.json()["detail"]["code"] == "invalid_message"


def test_reply_shape(make_app):
    llm = FakeLLMClient([_reply("Looks balanced.")])
    with TestClient(make_app(source=StubSource(), llm=llm)) as c:
        r = c.post("/api/chat", json={"message": "Analyze my portfolio"})
    assert r.status_code == 200
    body = r.json()
    assert set(body) == _KEYS
    assert body["message"] == "Looks balanced."
    assert body["actions"] == []
    assert body["error"] is None


def test_llm_failure_is_200(make_app):
    from app.llm import LLMUnavailable

    llm = FakeLLMClient([LLMUnavailable("boom"), RuntimeError("weird")])
    with TestClient(make_app(source=StubSource(), llm=llm)) as c:
        r = c.post("/api/chat", json={"message": "hi"})
        r2 = c.post("/api/chat", json={"message": "hi again"})
    for resp in (r, r2):
        assert resp.status_code == 200
        assert resp.json()["error"] == "llm_error"
        assert resp.json()["message"] == ERROR_COPY["llm_error"]


def test_malformed_is_200(make_app):
    llm = FakeLLMClient(["not json {"])
    with TestClient(make_app(source=StubSource(), llm=llm)) as c:
        r = c.post("/api/chat", json={"message": "hi"})
    assert r.status_code == 200
    assert r.json()["error"] == "malformed_output"
    assert r.json()["message"] == ERROR_COPY["malformed_output"]


def test_history_order_and_limits(make_app):
    llm = FakeLLMClient([_reply("one"), _reply("two")])
    with TestClient(make_app(source=StubSource(), llm=llm)) as c:
        c.post("/api/chat", json={"message": "first"})
        c.post("/api/chat", json={"message": "second"})
        msgs = c.get("/api/chat/history").json()["messages"]
        assert [m["content"] for m in msgs] == ["first", "one", "second", "two"]
        assert all(isinstance(m["actions"], list) for m in msgs)
        assert [m["role"] for m in msgs] == ["user", "assistant", "user", "assistant"]
        assert len(c.get("/api/chat/history?limit=1").json()["messages"]) == 1
        assert len(c.get("/api/chat/history?limit=0").json()["messages"]) == 1
        assert len(c.get("/api/chat/history?limit=999").json()["messages"]) == 4


def test_unknown_chat_path_json_404(make_app):
    with TestClient(make_app(source=StubSource())) as c:
        r = c.get("/api/chat/unknown")
    assert r.status_code == 404
    assert r.json() == {"detail": "Not found"}


def test_mock_env_builds_mock_client(tmp_path, monkeypatch):
    from app.config import AppConfig
    from app.main import create_app

    monkeypatch.setenv("LLM_MOCK", "true")
    app = create_app(
        AppConfig(db_path=tmp_path / "f.db", static_dir=tmp_path / "none"),
        source=StubSource(),
    )
    assert isinstance(app.state.llm, MockLLMClient)


async def test_health_responsive_during_slow_llm(make_app):
    llm = FakeLLMClient([_reply("slow")], delay=1.0)
    app = make_app(source=StubSource(), llm=llm)
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://t") as ac:
            slow = asyncio.create_task(ac.post("/api/chat", json={"message": "hi"}))
            await asyncio.sleep(0.1)
            start = time.perf_counter()
            r = await ac.get("/api/health")
            elapsed = time.perf_counter() - start
            assert r.status_code == 200
            assert elapsed < 0.5
            assert (await slow).status_code == 200
