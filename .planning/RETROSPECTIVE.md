# Project Retrospective

*A living document updated after each milestone. Lessons feed forward into future planning.*

## Milestone: v1.0 — MVP

**Shipped:** 2026-11-26
**Phases:** 4 | **Plans:** 42 | **Sessions:** not tracked

### What Was Built
- A live streaming terminal: batched SSE feeding an external store, 500ms flashes, progressive sparklines, a main chart and a three-state connection indicator
- Market-order trading with SQLite persistence, snapshots, a heatmap, a P&L chart and a live positions table
- An AI copilot (LiteLLM → OpenAI gpt-4.1-mini, strict structured output) that auto-executes trades and watchlist changes through the same services as the UI
- Single-container Docker packaging, idempotent start/stop scripts, and a 7-test Playwright E2E suite in an isolated compose stack

### What Worked
- Vertical MVP phases: a running app existed from Phase 1, and every later phase was a demoable increment.
- Reusing the existing, well-tested market data layer unchanged (155 tests, 99% coverage) as the foundation.
- Code review → gap-closure plans caught real money bugs before they shipped (CR-01: sub-cent trades moved no cash).
- Gating the LLM design on a live structured-output spike (03-15) instead of assuming provider support.
- One shared lock and one TradeService for both manual and AI trades, so there was one validation path and no cross-path races.

### What Was Inefficient
- Phase 3 grew to 18 plans, including 3 gap-closure plans for UI issues (grid reflow, bubble alignment) that a browser check earlier in the phase would have caught.
- The Phase 1 Docker build was deferred after repeated network failures. That left Phase 1 verification open for two phases.
- The LLM provider switch mid-milestone meant documentation churn across PLAN.md, CLAUDE.md, the requirements and the skill.
- About 36 commits were review, gap or fix follow-ups. The review loop paid off, but each round added overhead.
- The `summary-extract` one-liners were empty for most plans, so accomplishments had to be written by hand at close.

### Patterns Established
- Router and service factories with injected dependencies, and no module-level singletons.
- Tracked tickers = watchlist ∪ held positions, with an orphan sweep.
- Rounding against the user plus a minimum trade value for money paths.
- A deterministic `LLM_MOCK` for E2E, and a TCP proxy to simulate SSE disconnects in Playwright.
- Hidden browser tabs release their SSE connection, which avoids exhausting the per-host connection pool.

### Key Lessons
1. Prove the Docker image in the phase that introduces it. Deferring it leaves verification debt open across phases.
2. Do a real-browser layout check before a UI phase gate, not after.
3. Spike any external API capability (such as structured output) before designing around it.
4. Keep the `one_liner` field populated in SUMMARY frontmatter, so milestone close can extract accomplishments automatically.
5. Cross-platform scripts need a run on the real platform. Container parse checks are not enough (OPS-04).

### Cost Observations
- Model mix: not tracked (profile "balanced"; integration checker on sonnet)
- Sessions: not tracked
- Notable: 253 commits over 3 days for ~14k LOC including tests

---

## Cross-Milestone Trends

### Process Evolution

| Milestone | Sessions | Phases | Key Change |
|-----------|----------|--------|------------|
| v1.0 | — | 4 | Vertical MVP slices, with code review → gap-closure plans in each phase |

### Cumulative Quality

| Milestone | Tests | Coverage | Zero-Dep Additions |
|-----------|-------|----------|-------------------|
| v1.0 | 538 backend + 269 frontend + 7 E2E | market layer 99%; rest not measured | — |

### Top Lessons (Verified Across Milestones)

1. (Cross-validation starts with the next milestone.)
