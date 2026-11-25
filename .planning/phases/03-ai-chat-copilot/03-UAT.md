---
status: testing
phase: 03-ai-chat-copilot
source: [03-01-SUMMARY.md, 03-02-SUMMARY.md, 03-03-SUMMARY.md, 03-04-SUMMARY.md, 03-05-SUMMARY.md, 03-06-SUMMARY.md, 03-07-SUMMARY.md, 03-08-SUMMARY.md, 03-09-SUMMARY.md, 03-10-SUMMARY.md, 03-11-SUMMARY.md, 03-12-SUMMARY.md, 03-13-SUMMARY.md, 03-14-SUMMARY.md, 03-15-SUMMARY.md, 03-16-SUMMARY.md, 03-17-SUMMARY.md, 03-18-SUMMARY.md, 03-REVIEW-FIX.md]
started: 2026-11-25T23:55:00Z
updated: 2026-11-26T00:40:00Z
---

## Current Test

number: 10
name: Real AI chat round trip (OpenAI)
expected: |
  With OPENAI_API_KEY set and LLM_MOCK unset, ask "How is my portfolio doing?" and then "buy 2 NVDA".
  Both get a reply in a few seconds. The second shows a green "Bought 2 NVDA @ $…" row inline,
  and NVDA appears in positions and the cash in the header drops.
awaiting: user response

## Tests

Tests 1-9 were auto-verified with Playwright (headless Chromium, fresh scratch DB, LLM_MOCK=true, SIMULATOR_SEED=1) against the build at HEAD b57739c.

### 1. Cold Start Smoke Test
expected: Server boots from scratch on a fresh DB, seeds it, health returns ok, no errors in the log
result: pass
auto: '{"status":"ok","market_data":"SimulatorDataSource"}, seeded=True, no Traceback/ERROR'

### 2. First load
expected: Connection indicator LIVE, 10 default tickers streaming, $10,000.00 cash
result: pass
auto: status=live rows=10 cash=$10,000.00

### 3. Chat trade executes inline
expected: "buy 1 AAPL" shows a succeeded action row, the AAPL position appears, cash drops
result: pass
auto: '"Bought 1 AAPL @ $190.00 · $190.00", AAPL row present, cash $9,810.00'

### 4. Chat watchlist change
expected: "add PYPL to my watchlist" shows a succeeded row and PYPL appears in the watchlist
result: pass
auto: '"Added PYPL to watchlist", PYPL row present'

### 5. Mixed results shown inline
expected: A multi-action reply shows each action's outcome; a failed trade shows its reason (insufficient cash) next to the succeeded ones
result: pass
auto: '"Buy 500 TSLA — insufficient cash (need $124,935.00, have $9,810.00)", "Bought 1 AAPL", "Add PYPL — already on your watchlist"'

### 6. Action ticker links (WR-04)
expected: A watched or held ticker in an action row is clickable and selects the main chart. A ticker that is neither watched nor held is plain text.
result: pass
auto: 'AAPL click selected the chart; "Sell 1 QQQQ — no shares held" rendered QQQQ as plain text (0 buttons)'

### 7. AI service error
expected: When the AI fails, a friendly error bubble appears and the input stays usable
result: pass
auto: '"FinAlly couldn''t get an answer from the AI service. Try again in a moment.", send enabled'

### 8. History persists without duplicates
expected: After a reload, the conversation comes back once, with one "Earlier conversation" divider
result: pass
auto: 10 messages before, 10 restored, 10 unique ids, divider=1

### 9. Stream stays healthy
expected: Still LIVE after all of the above, no uncaught page errors
result: pass
auto: status=live, pageerrors=[]

### 10. Real AI chat round trip (OpenAI)
expected: With OPENAI_API_KEY set and LLM_MOCK unset, "How is my portfolio doing?" and then "buy 2 NVDA" both get a reply in a few seconds. The second shows a green "Bought 2 NVDA @ $…" row inline, NVDA appears in positions and cash drops.
result: [pending]

### 11. Lists in AI replies (WR-06)
expected: Ask the real AI "Give me 3 numbered steps to reduce my portfolio risk, with a blank line between each step". The steps render as one numbered list (1, 2, 3), not three separate lists that each start at 1.
result: [pending]

### 12. Many tabs stay LIVE
expected: Open FinAlly in 7 or more tabs of your normal browser and switch between them. Every tab you look at shows LIVE within a second or two, with prices ticking.
result: [pending]

### 13. Chat panel look and feel
expected: The chat panel looks like part of the terminal: your bubbles on the right, FinAlly on the left with action rows, loading indicator while waiting, collapse/expand smooth, and nothing feels janky while prices stream.
result: [pending]

## Summary

total: 13
passed: 9
issues: 0
pending: 4
skipped: 0
blocked: 0

## Gaps

- truth: "With the user's real .env (MASSIVE_API_KEY set), the terminal shows live prices"
  status: failed
  reason: "User reported: Still not online.... getting following error; ERROR:app.market.massive_client:Massive poll failed (2 in a row, next attempt in 60s): 404 page not found"
  severity: blocker
  test: 10
  root_cause: "Two causes. (1) Code bug: get_snapshot_all was passed the SnapshotMarketType enum member; the SDK formats it into the path, giving /v2/snapshot/locale/global/markets/SnapshotMarketType.STOCKS/tickers -> 404. Fixed in 4cc1a7c (pass 'stocks'; regression test checks the URL). (2) Account limit: with the correct URL the user's key gets 403 NOT_AUTHORIZED 'You are not entitled to this data' - the snapshot endpoint needs a paid Massive plan. A one-time actionable log hint is now emitted."
  artifacts:
    - path: "backend/app/market/massive_client.py"
      issue: "enum member formatted into URL (fixed 4cc1a7c)"
  missing: []
  resolution: "User decision: auto-fallback, and show in the UI that the data is simulated. Implemented in 787288b (FallbackMarketDataSource: on 401/403 key rejection switch to the simulator on the same cache/tickers; data_status in /api/health and SSE `source` event) and 6829a83 (header SIMULATED DATA badge; warning glyph + tooltip reason after a fallback). Verified end-to-end with the user's real key: health reports simulator/simulated/reason, indicator LIVE, prices ticking, badge shown."
  status_after_fix: resolved
  debug_session: ""
