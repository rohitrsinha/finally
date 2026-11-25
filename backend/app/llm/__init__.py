"""LLM contract layer for FinAlly chat.

Public API:
    ChatReply, TradeAction, WatchlistChange - strict response_format schema
    extract_json, parse_reply, ParsedReply   - tolerant output parsing
    SYSTEM_PROMPT, ERROR_COPY, format_context, summarize_actions, build_messages
                                             - prompt/context/history builders
    LLMClient, LLMConfig, LLMUnavailable, LiteLLMClient, MockLLMClient,
    create_llm_client                        - client boundary (litellm imported lazily)
"""

from .client import (
    LiteLLMClient,
    LLMClient,
    LLMConfig,
    LLMUnavailable,
    create_llm_client,
)
from .mock import MockLLMClient
from .parse import ParsedReply, extract_json, parse_reply
from .prompt import (
    ERROR_COPY,
    SYSTEM_PROMPT,
    build_messages,
    format_context,
    summarize_actions,
)
from .schema import ChatReply, TradeAction, WatchlistChange

__all__ = [
    "ERROR_COPY",
    "SYSTEM_PROMPT",
    "build_messages",
    "format_context",
    "summarize_actions",
    "ChatReply",
    "TradeAction",
    "WatchlistChange",
    "ParsedReply",
    "extract_json",
    "parse_reply",
    "LLMClient",
    "LLMConfig",
    "LLMUnavailable",
    "LiteLLMClient",
    "MockLLMClient",
    "create_llm_client",
]
