"""Tests for LLMConfig, LiteLLMClient and the factory (fake litellm injected)."""

from __future__ import annotations

import asyncio
import logging
import sys
import types

import pytest

from app.llm import ChatReply, LiteLLMClient, LLMConfig, LLMUnavailable, create_llm_client
from app.llm.mock import MockLLMClient

SECRET = "sk-secret-123"


class BadRequestError(Exception):
    status_code = 400


class ContextWindowExceededError(BadRequestError):
    pass


class Timeout(Exception):  # noqa: N818 - mimics litellm class name
    pass


class APIConnectionError(Exception):
    pass


def _resp(content):
    msg = types.SimpleNamespace(content=content)
    return types.SimpleNamespace(choices=[types.SimpleNamespace(message=msg)])


def _install(monkeypatch, behavior):
    mod = types.ModuleType("litellm")
    mod.calls = []

    async def acompletion(**kwargs):
        mod.calls.append(kwargs)
        return await behavior(kwargs, len(mod.calls))

    mod.acompletion = acompletion
    monkeypatch.setitem(sys.modules, "litellm", mod)
    return mod


def _cfg(**kw):
    base = {
        "mock": False,
        "api_key": SECRET,
        "use_response_format": True,
    }
    base.update(kw)
    return LLMConfig(**base)


@pytest.fixture(autouse=True)
def _clean_env(monkeypatch):
    for n in ("LLM_MOCK", "OPENAI_API_KEY", "OPENROUTER_API_KEY", "LLM_USE_RESPONSE_FORMAT"):
        monkeypatch.delenv(n, raising=False)


def test_from_env_defaults():
    c = LLMConfig.from_env()
    assert (c.mock, c.api_key, c.use_response_format) == (False, None, True)


@pytest.mark.parametrize("v", ["true", "TRUE", "1", "Yes"])
def test_mock_values(monkeypatch, v):
    monkeypatch.setenv("LLM_MOCK", v)
    assert LLMConfig.from_env().mock is True


@pytest.mark.parametrize("v", ["", "   ", "your-openai-api-key-here"])
def test_blank_key(monkeypatch, v):
    monkeypatch.setenv("OPENAI_API_KEY", v)
    assert LLMConfig.from_env().api_key is None


def test_no_openrouter_fallback(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", SECRET)
    assert LLMConfig.from_env().api_key is None


def test_flags(monkeypatch, caplog):
    monkeypatch.setenv("LLM_USE_RESPONSE_FORMAT", "no")
    c = LLMConfig.from_env()
    assert c.use_response_format is False
    monkeypatch.setenv("LLM_USE_RESPONSE_FORMAT", "maybe")
    with caplog.at_level(logging.WARNING):
        assert LLMConfig.from_env().use_response_format is True
    assert "LLM_USE_RESPONSE_FORMAT" in caplog.text


def test_factory():
    assert isinstance(create_llm_client(_cfg(mock=True)), MockLLMClient)
    assert create_llm_client(_cfg(api_key=None)).available is False
    assert create_llm_client(_cfg()).available is True


async def test_call_shape(monkeypatch):
    async def ok(kw, n):
        return _resp("hello")

    mod = _install(monkeypatch, ok)
    out = await LiteLLMClient(_cfg()).complete([{"role": "user", "content": "x"}])
    assert out == "hello"
    kw = mod.calls[0]
    assert kw["model"] == "openai/gpt-4.1-mini"
    assert "reasoning_effort" not in kw and "extra_body" not in kw
    assert kw["response_format"] is ChatReply
    assert kw["num_retries"] == 0 and kw["timeout"] == 25.0 and kw["api_key"] == SECRET


async def test_options(monkeypatch):
    async def ok(kw, n):
        return _resp("hello")

    mod = _install(monkeypatch, ok)
    c = LiteLLMClient(_cfg(use_response_format=False))
    await c.complete([])
    assert "response_format" not in mod.calls[0]


@pytest.mark.parametrize("exc", [Timeout("t"), APIConnectionError("c")])
async def test_provider_errors(monkeypatch, exc):
    async def boom(kw, n):
        raise exc

    _install(monkeypatch, boom)
    with pytest.raises(LLMUnavailable):
        await LiteLLMClient(_cfg()).complete([])


@pytest.mark.parametrize("content", [None, "  "])
async def test_empty(monkeypatch, content):
    async def ok(kw, n):
        return _resp(content)

    _install(monkeypatch, ok)
    with pytest.raises(LLMUnavailable):
        await LiteLLMClient(_cfg()).complete([])


async def test_not_configured():
    with pytest.raises(LLMUnavailable):
        await LiteLLMClient(_cfg(api_key=None)).complete([])


async def test_retry_without_response_format(monkeypatch):
    async def beh(kw, n):
        if "response_format" in kw:
            raise BadRequestError("response_format json_schema is not supported")
        return _resp("fine")

    mod = _install(monkeypatch, beh)
    c = LiteLLMClient(_cfg())
    assert await c.complete([]) == "fine"
    assert len(mod.calls) == 2
    assert await c.complete([]) == "fine"
    assert len(mod.calls) == 3 and "response_format" not in mod.calls[2]


@pytest.mark.parametrize(
    "exc",
    [
        ContextWindowExceededError("maximum context length exceeded (response_format set)"),
        BadRequestError("Invalid value for 'messages'"),
    ],
)
async def test_unrelated_400_keeps_response_format(monkeypatch, exc):
    """WR-02: a 400 that is not about response_format must not downgrade the client."""
    async def beh(kw, n):
        if n == 1:
            raise exc
        return _resp("fine")

    mod = _install(monkeypatch, beh)
    c = LiteLLMClient(_cfg())
    with pytest.raises(LLMUnavailable):
        await c.complete([])
    assert len(mod.calls) == 1
    assert await c.complete([]) == "fine"
    assert "response_format" in mod.calls[1]


async def test_hang_backstop(monkeypatch):
    async def hang(kw, n):
        await asyncio.sleep(10)

    _install(monkeypatch, hang)
    real = asyncio.wait_for

    async def quick(aw, timeout):
        # The production backstop is timeout + 5; shrink it so the test is fast.
        return await real(aw, timeout - 5 + 0.3)

    monkeypatch.setattr("app.llm.client.asyncio.wait_for", quick)
    loop = asyncio.get_running_loop()
    start = loop.time()
    with pytest.raises(LLMUnavailable):
        await LiteLLMClient(_cfg()).complete([], timeout=0.2)
    assert loop.time() - start < 2


async def test_no_leak_in_logs(monkeypatch, caplog):
    async def boom(kw, n):
        raise Timeout(f"secret detail {SECRET}")

    _install(monkeypatch, boom)
    with caplog.at_level(logging.DEBUG):
        with pytest.raises(LLMUnavailable):
            await LiteLLMClient(_cfg()).complete([{"role": "user", "content": "private"}])
    assert SECRET not in caplog.text and "secret detail" not in caplog.text
    assert "Timeout" in caplog.text


def test_mock_mode_never_imports_litellm(monkeypatch):
    monkeypatch.delitem(sys.modules, "litellm", raising=False)
    create_llm_client(_cfg(mock=True))
    assert "litellm" not in sys.modules
