---
phase: 03-ai-chat-copilot
plan: 01
subsystem: infra
tags: [litellm, openai, pydantic, uv, supply-chain]
requires: []
provides:
  - litellm==1.110.0 exact pin, openai==3.55.1 exact pin, explicit pydantic>=2.11
affects: [03-14, 03-15]
tech-stack:
  added: [litellm 1.110.0, openai 3.55.1]
key-files:
  modified: [backend/pyproject.toml, backend/uv.lock]
key-decisions:
  - "litellm==1.110.0 (uploaded 2026-11-18, 7 days old, not yanked, not in compromised set)"
  - "openai pinned to 3.55.1 (7.07 days old) instead of resolver pick 3.59.0 (<1 day old)"
requirements-completed: [CHAT-02]
duration: n/a
completed: 2026-11-25
---

# Phase 3 Plan 01: LiteLLM dependency Summary

litellm 1.110.0 and openai 3.55.1 are exact-pinned (plus explicit pydantic>=2.11) in the backend uv project, after a two-round blocking human supply-chain review.

## Approved versions
- litellm==1.110.0 (earliest upload 2026-11-18T01:35Z; not 1.82.7/1.82.8/1.107.0)
- openai==3.55.1 (uploaded 2026-11-18T16:05Z)
- pydantic>=2.11 (locked 2.14.4, pydantic-core 2.50.5)

## Preview history
1. First preview: litellm 1.110.0 with resolver-chosen openai 3.59.0 (uploaded about 1 day earlier).
2. Human requested an openai release at least 7 days old. Second preview pinned openai==3.55.1 (newest meeting the age rule, satisfies litellm's `openai>=2.20.0,<4`).
3. Human approved the second preview exactly. The installed uv.lock matched the scratch preview package-for-package (84 packages, 45 added, 9 changed, 0 removed).

## Findings
- httpx2, httpcore2 (by Tom Christie, pydantic/httpx2) are pulled by openai 3.x and huggingface-hub. httpx2-jsfetch is required only by httpx2 under marker `sys_platform == 'emscripten'` (Pyodide); it is never installed on macOS or Linux.
- Accepted transitive packages under 7 days old: boto3/botocore 1.44.11, regex 2026.11.24, filelock 4.3.1, charset-normalizer 3.5.3, certifi 2026.11.20, pydantic 2.14.4 / pydantic-core 2.50.5.
- Added packages (45): aiohappyeyeballs, aiohttp, aiosignal, attrs, boto3, botocore, charset-normalizer, fastuuid, filelock, frozenlist, fsspec, h2, hf-xet, hpack, httpcore2, httpx2, httpx2-jsfetch, huggingface-hub, hyperframe, importlib-metadata, jinja2, jiter, jmespath, jsonschema, jsonschema-specifications, litellm, markupsafe, multidict, openai, propcache, pydantic-settings, python-dateutil, referencing, regex, requests, rpds-py, s3transfer, six, sniffio, tiktoken, tokenizers, tqdm, truststore, yarl, zipp.
- Changed: anyio 4.16.0, certifi 2026.11.20, click 8.5.1, idna 3.20, pydantic 2.14.4, pydantic-core 2.50.5, python-dotenv 1.2.4, typing-extensions 4.16.0, typing-inspection 0.4.5.

## Verification
- Grep gate: exact `litellm==` pin present, compromised versions absent.
- `uv run python -c "import litellm"` reports 1.110.0.
- `uv run --extra dev pytest -q`: 537 passed, 1 warning (pydantic 2.14.4 and the other bumps did not regress the suite).
- `ruff check app/ tests/`: all checks passed.

## Deviations from Plan
Extra `openai==3.55.1` pin added at the human's request (not in the original plan). Otherwise none.

## Self-Check: PASSED
