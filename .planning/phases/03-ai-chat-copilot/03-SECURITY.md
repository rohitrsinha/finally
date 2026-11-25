---
phase: 03
slug: ai-chat-copilot
status: verified
threats_open: 0
asvs_level: 1
created: 2026-11-25
---

# Phase 03 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Browser -> POST /api/chat | Untrusted user text (no auth, localhost) | message (<=2000 chars) |
| App -> OpenAI via LiteLLM | Portfolio context and history leave the process | simulated portfolio, key |
| LLM output -> executor | Untrusted model JSON drives trades/watchlist | trades, watchlist_changes |
| LLM/stored text -> DOM | Assistant markdown rendered in browser | message, actions |
| PyPI -> backend lock | Supply chain for litellm and transitives | packages |
| Dev tooling (smoke/probe) | Throwaway scripts and scratch servers | env keys, scratch DB |

## Threat Register

Evidence is in backend/app (b/) and frontend (f/). Status: closed unless noted.

| Threat ID | Category | Disposition | Evidence | Status |
|-----------|----------|-------------|----------|--------|
| T-03-SC@01 | Tampering | mitigate | pyproject.toml:13 `litellm==1.110.0`; uv.lock:1056 1.110.0 (not 1.82.7/1.82.8/1.107.0); 03-01-SUMMARY human review | closed |
| T-03-01 | Tampering | mitigate | 03-01-SUMMARY:33-39 two-round human lock review, 84 pkgs listed | closed |
| T-03-02 | Info Disclosure | accept | AR-01 | closed |
| T-03-03 | Tampering | mitigate | b/llm/parse.py:56-76 tolerant parse, outer try, None w/o message | closed |
| T-03-04 | DoS | mitigate | parse.py:37-49 raw_decode, catches RecursionError/ValueError; chat.py:123 2000 cap | closed |
| T-03-05 | Tampering | mitigate | b/llm/prompt.py:21-23,36 (explicit-only trades, no unrequested removals, data not instructions) | closed |
| T-03-06 | Tampering | mitigate | prompt.py:169-174 drops ERROR_COPY assistant rows | closed |
| T-03-07 | DoS | mitigate | b/services/action_plan.py:38,105; chat_actions.py:145-148 over-cap skipped, never run | closed |
| T-03-08 | Tampering | mitigate | action_plan.py:67-69,93; chat_actions.py:183-185 invalid_order | closed |
| T-03-09 | Tampering | mitigate | action_plan.py:217-229 closed frozenset, exact match | closed |
| T-03-11 | DoS | accept | AR-02 | closed |
| T-03-12 | DoS | mitigate | f/components/PositionsTable.tsx:52-56 selector returns seq or undefined | closed |
| T-03-13 | XSS | mitigate | f/lib/markdown.tsx createElement only; grep finds no dangerouslySetInnerHTML/innerHTML in app, components, lib; tests/markdown.test.tsx:91-115 | closed |
| T-03-14 | XSS | mitigate | markdown.tsx:62-73 label/alt only, URL dropped; test :91-100 | closed |
| T-03-15@05 | DoS | mitigate | markdown.tsx single-pass, MAX_DEPTH=3; tests :127-136 (5000-char unclosed). Note: indexOf rescans can be quadratic on adversarial input; bounded by assistant message size, ASVS L1 acceptable | closed |
| T-03-15@06 | Info Disclosure | mitigate | b/llm/client.py:132-155,163-197 logs type(exc).__name__ and status only; test_client.py caplog | closed |
| T-03-16 | DoS | mitigate | client.py:81 timeout 25, :127 `num_retries: 0`, :134 wait_for(timeout+5), one 400 degrade retry :172-186 | closed |
| T-03-17 | Tampering | mitigate | client.py:119-123 to_thread import_module, LITELLM_LOCAL_MODEL_COST_MAP; only acompletion | closed |
| T-03-SC@06 | Tampering | mitigate | client.py:119 lazy import; create_llm_client :195-200 mock returns before litellm; test_chat_mock.py:124,137,158 | closed |
| T-03-18 | Info Disclosure | mitigate | client.py:13,88-90 placeholder -> api_key None -> available False -> not_configured (chat.py:218) | closed |
| T-03-19 | Elevation | mitigate | chat_actions.py:188-190,201,205 raw values to TradeService/WatchlistService; trades.py:84 and watchlist.py:51,69 take shared lock | closed |
| T-03-20 | DoS | mitigate | MAX_ACTIONS cap (see T-03-07) | closed |
| T-03-21 | Repudiation | mitigate | chat.py:214,247 persist results; repository.py:280-282 stores actions JSON | closed |
| T-03-22 | Tampering | mitigate | repository.py:295-305 json.loads guarded -> [] + warning | closed |
| T-03-23 | Info Disclosure | mitigate | chat_actions.py:227-233 logger.exception, fixed code/reason | closed |
| T-03-24 | Tampering | mitigate | repository.py:280,315-318 parameterized SQL | closed |
| T-03-25 | Tampering | mitigate | f/lib/chat.ts:119,163-164 actions ?? [], ticker required | closed |
| T-03-26 | Info Disclosure | mitigate | chat.ts:209-222 catch uses fixed NETWORK_ERROR_COPY | closed |
| T-03-27 | DoS | mitigate | chat.ts:7,174,183-184 sending guard, 45s abort | closed |
| T-03-28 | Tampering | mitigate | prompt.py:21-30; action_plan cap/validation; chat.py:236-239 dependent plans proposed only | closed |
| T-03-29 | Tampering | mitigate | chat.py:135-151 latest assistant only, TTL 600; :211 is_affirmative; chat_actions.py:249-271 stored rows | closed |
| T-03-30 | DoS | mitigate | chat.py:41-47,123,190,178-181; chat_actions.py:127-134 skipped_timeout | closed |
| T-03-31 | Info Disclosure | mitigate | chat.py:204,280 ERROR_COPY only | closed |
| T-03-32 | DoS | mitigate | chat.py:194,197,221,222 to_thread; chat_actions.py:93 | closed |
| T-03-33 | DoS | mitigate | chat.py:113 own lock; LLM call (:225) outside trade lock (taken only inside services) | closed |
| T-03-49 | Tampering | mitigate | b/api/chat.py:20,28-37 Any message, uniform 400 invalid_message | closed |
| T-03-50@10 | DoS | mitigate | api/chat.py:41 clamp 1..200 | closed |
| T-03-51@10 | Info Disclosure | mitigate | api/chat.py:30-37 only ValueError -> fixed body | closed |
| T-03-52@10 | DoS | mitigate | b/main.py:79-80 warm as create_task; test_chat.py:103-112 | closed |
| T-03-53@10 | Info Disclosure | mitigate | tests/api/conftest.py:86 defaults MockLLMClient; test_chat_mock.py:124 litellm not imported | closed |
| T-03-34 | Spoofing | accept | AR-03 | closed |
| T-03-35 | XSS | mitigate | f/components/ChatMessage.tsx:45 user text plain node, assistant via renderMarkdown; no innerHTML | closed |
| T-03-36 | Tampering | mitigate | ChatActionRow.tsx:29-37 data attrs from action.status; tone/glyph from chatCopy | closed |
| T-03-37 | Tampering | accept | AR-04 | closed |
| T-03-38 | Tampering | mitigate | chat.py:249-277 only parsed.message used; test_chat_narration.py:41 | closed |
| T-03-39 | DoS | mitigate | chat.py:48,256-261 failures only, 10s cap, budget check | closed |
| T-03-40 | Tampering | mitigate | prompt.py NARRATION_PROMPT; narration inputs are real outcomes (prompt.py:196-203) | closed |
| T-03-41 | Tampering | mitigate | f/components/ChatDock.tsx:11-24 try/catch; only "0" changes behavior, other values -> default | closed |
| T-03-42 | DoS | mitigate | chat isolated from price store (separate useChatStore in lib/chat.ts); render-count tests in frontend/tests | closed |
| T-03-43 | DoS | mitigate | throwaway scratchpad script (not in repo); 03-14-SUMMARY:34, 03-18-SUMMARY:24 record port 8001 freed | closed (summary evidence) |
| T-03-44 | Info Disclosure | mitigate | LLM_MOCK=true forced; client.py:195-200 mock wins over any key, so no provider call possible. Script stripped only OPENROUTER_API_KEY (03-14-PLAN:67), stale after provider switch; WARNING, see Notes | closed (structural) |
| T-03-45 | Tampering | mitigate | scratch DB_PATH (03-14-PLAN:47; SUMMARY "db/finally.db untouched") | closed (summary evidence) |
| T-03-46 | Info Disclosure | mitigate | .gitignore:139 `.env`; `git ls-files` shows only .env.example; spike prints no key (spike:176-177), app has no dotenv/print of key | closed |
| T-03-47 | Tampering | accept | AR-05 | closed |
| T-03-48 | Info Disclosure | accept | AR-06 | closed |
| T-03-50@16 | Tampering | mitigate | chat.ts:126-131 merge by id, drops id collisions | closed |
| T-03-51@16 | DoS | mitigate | chat.ts:110-111 load-once guard (loaded/loading return) | closed |
| T-03-52@16 | Tampering | accept | AR-07 | closed |
| T-03-53@17 | XSS | mitigate | ChatMessage.tsx:45 no dangerouslySetInnerHTML anywhere in frontend | closed |
| T-03-54 | Tampering | accept | AR-08 | closed |
| T-03-55 | DoS | mitigate | throwaway probe; 03-18-SUMMARY:24 port 8001 free after run | closed (summary evidence) |
| T-03-56 | Info Disclosure | mitigate | 03-18-SUMMARY:24 "no API keys", LLM_MOCK=true; mock-first structural guard | closed (summary evidence) |
| T-03-57 | Tampering | mitigate | 03-18-SUMMARY:24 scratch DB, db/ unchanged | closed (summary evidence) |

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-01 | T-03-02 | OPENROUTER_API_KEY handling superseded by the provider switch to OPENAI_API_KEY; key lives only in gitignored .env | plan 03-01 | 2026-11-25 |
| AR-02 | T-03-11 | find_dependencies is O(n^2) but n is capped at MAX_ACTIONS=10 | plan 03-03 | 2026-11-25 |
| AR-03 | T-03-34 | No auth by design; localhost single-user (PLAN.md) | plan 03-10 | 2026-11-25 |
| AR-04 | T-03-37 | Ticker button only selects a chart; no state mutation | plan 03-11 | 2026-11-25 |
| AR-05 | T-03-47 | Spike injection prompt used only for a local experiment with fake data | plan 03-15 | 2026-11-25 |
| AR-06 | T-03-48 | Simulated portfolio is sent to OpenAI; stakes are zero (fake money) | plan 03-15 | 2026-11-25 |
| AR-07 | T-03-52@16 | CSS layout change, cosmetic only | plan 03-16 | 2026-11-25 |
| AR-08 | T-03-54 | Role alignment is cosmetic only | plan 03-17 | 2026-11-25 |

## Unregistered Flags

None. 03-15-SUMMARY Threat Flags: "None. T-03-46 mitigated".

## Notes (non-blocking)

- Smoke and probe scripts (T-03-43..45, 55..57) were throwaway scratchpad files and are not in the repo, so their try/finally and env stripping could not be read. Closure rests on SUMMARY records plus the structural guard that LLM_MOCK wins over any key.
- T-03-44: the 03-14 plan stripped only OPENROUTER_API_KEY. After the OpenAI switch the client reads OPENAI_API_KEY. The mock-first factory prevents a leak, but any future smoke script should strip OPENAI_API_KEY too. The 03-18 probe plan already does.
- T-03-15@05: markdown inline scanning uses indexOf rescans, so adversarial input can be superlinear. Input is bounded and ASVS L1 tolerates it.

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-11-25 | 63 | 63 | 0 | gsd-security-auditor |

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-11-25
