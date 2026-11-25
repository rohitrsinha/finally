"""LLM client boundary: real LiteLLM -> OpenAI adapter and factory.

The chat service only talks to ``LLMClient.complete(messages) -> str``. litellm is
imported lazily (off the event loop) and never in mock mode.
"""

from __future__ import annotations

import asyncio
import importlib
import logging
import os
from abc import ABC, abstractmethod
from dataclasses import dataclass

from .schema import ChatReply

logger = logging.getLogger(__name__)

MODEL = "openai/gpt-4.1-mini"
_PLACEHOLDER_KEY = "your-openai-api-key-here"
# Always a response_format rejection, whatever the message says.
_UNSUPPORTED_CLASS_NAMES = {"UnsupportedParamsError"}
# 400-status subclasses that are about the prompt, never about response_format.
_NOT_FORMAT_CLASS_NAMES = {"ContextWindowExceededError", "ContentPolicyViolationError"}
_FORMAT_HINTS = ("response_format", "json_schema", "structured output")


class LLMUnavailable(Exception):  # noqa: N818 - name fixed by the plan contract
    """The LLM could not produce a usable reply (config, provider, timeout, empty)."""


class LLMClient(ABC):
    """Contract used by the chat service."""

    @property
    @abstractmethod
    def available(self) -> bool:
        """False when not configured (no key and mock off)."""

    @property
    def supports_narration(self) -> bool:
        """Whether the client can produce free-form narration (False for the mock)."""
        return True

    @abstractmethod
    async def complete(
        self, messages: list[dict[str, str]], *, timeout: float | None = None
    ) -> str:
        """Return the raw model output string; raise LLMUnavailable on failure."""

    async def warm(self) -> None:
        """Optional pre-load hook; default no-op."""
        return None


def _bool_env(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return default
    value = raw.strip().lower()
    if value in {"true", "1", "yes"}:
        return True
    if value in {"false", "0", "no"}:
        return False
    logger.warning("Ignoring invalid %s=%r; using %s", name, raw, default)
    return default


def _rejects_response_format(exc: Exception, status: object) -> bool:
    """True only when the provider rejected ``response_format`` itself.

    Any other 400 (context too long, content policy) must not turn structured outputs
    off for the rest of the process, and retrying it without the format would just fail
    again. The message is inspected but never logged (it may echo the request).
    """
    name = type(exc).__name__
    if name in _UNSUPPORTED_CLASS_NAMES:
        return True
    if name in _NOT_FORMAT_CLASS_NAMES:
        return False
    if status != 400 and name != "BadRequestError":
        return False
    msg = str(exc).lower()
    return any(h in msg for h in _FORMAT_HINTS)


@dataclass(frozen=True)
class LLMConfig:
    """Env-driven LLM configuration."""

    mock: bool
    api_key: str | None
    use_response_format: bool
    timeout: float = 25.0

    @classmethod
    def from_env(cls) -> LLMConfig:
        """Build config from LLM_MOCK, OPENAI_API_KEY and optional tuning vars."""
        mock = os.environ.get("LLM_MOCK", "").strip().lower() in {"true", "1", "yes"}
        key = (os.environ.get("OPENAI_API_KEY") or "").strip()
        api_key = None if not key or key == _PLACEHOLDER_KEY else key
        return cls(
            mock=mock,
            api_key=api_key,
            use_response_format=_bool_env("LLM_USE_RESPONSE_FORMAT", True),
        )


class LiteLLMClient(LLMClient):
    """Real adapter calling OpenAI gpt-4.1-mini via LiteLLM (see the cerebras-inference skill, now OpenAI-based)."""

    def __init__(self, config: LLMConfig) -> None:
        self._config = config
        self._use_response_format = config.use_response_format
        self._litellm: object | None = None

    @property
    def available(self) -> bool:
        return self._config.api_key is not None

    async def _load(self) -> object:
        if self._litellm is None:
            # Avoid an import-time network fetch of the model cost map.
            os.environ.setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")
            self._litellm = await asyncio.to_thread(importlib.import_module, "litellm")
        return self._litellm

    async def warm(self) -> None:
        """Pre-import litellm off the event loop; failures are logged, not raised."""
        try:
            await self._load()
        except Exception as exc:
            logger.warning("LLM warm-up failed: %s", type(exc).__name__)

    def _kwargs(self, messages: list[dict[str, str]], timeout: float, with_format: bool) -> dict:
        kwargs: dict[str, object] = {
            "model": MODEL,
            "messages": messages,
            "timeout": timeout,
            "num_retries": 0,
            "api_key": self._config.api_key,
        }
        if with_format:
            kwargs["response_format"] = ChatReply
        return kwargs

    async def _call(self, litellm: object, kwargs: dict, timeout: float) -> str:
        coro = litellm.acompletion(**kwargs)  # type: ignore[attr-defined]
        resp = await asyncio.wait_for(coro, timeout + 5)
        content = resp.choices[0].message.content
        if not isinstance(content, str) or not content.strip():
            raise LLMUnavailable("empty content")
        return content

    async def complete(
        self, messages: list[dict[str, str]], *, timeout: float | None = None
    ) -> str:
        if not self.available:
            raise LLMUnavailable("not configured")
        t = timeout or self._config.timeout
        try:
            litellm = await self._load()
        except Exception as exc:
            logger.warning("LLM import failed: %s", type(exc).__name__)
            raise LLMUnavailable("import failed") from None
        with_format = self._use_response_format
        try:
            return await self._call(litellm, self._kwargs(messages, t, with_format), t)
        except LLMUnavailable:
            raise
        except Exception as exc:
            status = getattr(exc, "status_code", None)
            rejected = with_format and _rejects_response_format(exc, status)
            if not rejected:
                logger.warning("LLM call failed: %s (status=%s)", type(exc).__name__, status)
                raise LLMUnavailable("provider error") from None
            logger.warning("LLM rejected response_format (%s); retrying without", type(exc).__name__)
            self._use_response_format = False
        try:
            return await self._call(litellm, self._kwargs(messages, t, False), t)
        except LLMUnavailable:
            raise
        except Exception as exc:
            logger.warning(
                "LLM call failed: %s (status=%s)",
                type(exc).__name__,
                getattr(exc, "status_code", None),
            )
            raise LLMUnavailable("provider error") from None


def create_llm_client(config: LLMConfig | None = None) -> LLMClient:
    """Select the mock (wins over a key) or the real client from env."""
    config = config or LLMConfig.from_env()
    if config.mock:
        from .mock import MockLLMClient

        return MockLLMClient()
    return LiteLLMClient(config)
