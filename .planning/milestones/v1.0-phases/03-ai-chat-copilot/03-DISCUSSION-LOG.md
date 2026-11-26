# Phase 3: AI Chat Copilot - Discussion Log

> **This is an audit trail only.** Planning, research and execution agents must not use it as input.
> The decisions are captured in CONTEXT.md. This log keeps the alternatives that were considered.

**Date:** 2026-11-25
**Phase:** 03-ai-chat-copilot
**Areas discussed:** Chat dock layout, Inline action cards, AI autonomy & persona
**Areas offered but not selected:** Chips, mock & failures (left to Claude's discretion)

---

## Chat Dock Layout

| Question | Options | Selected |
|----------|---------|----------|
| Open or collapsed on first load? | Open by default (state in localStorage) / Collapsed by default / You decide | Open by default |
| How does it share the screen? | Pushes the grid / Overlays the right edge / You decide | Pushes the grid |
| What remains when collapsed? | Thin vertical rail with "AI" label / Header button only / You decide | Other: like the rail option, but labelled "Chat" |
| Tablet widths (<1280px)? | Auto-collapse to rail, overlay when opened / Same as desktop / You decide | Auto-collapse to rail |
| Message styling? | Terminal log style / Chat bubbles / You decide | Chat bubbles |
| Input behaviour? | Enter sends, Shift+Enter newline / Single-line input / You decide | Enter sends, Shift+Enter newline |
| Markdown in assistant messages? | Light markdown / Plain text only / Full markdown incl. tables | Light markdown |
| Loading indicator? | Typing row in the log / Spinner on Send button / You decide | Typing row in the log |

**Notes:** The user chose bubbles over the recommended terminal-log style, and asked for the rail to be labelled "Chat" instead of "AI".

---

## Inline Action Cards

| Question | Options | Selected |
|----------|---------|----------|
| How do actions appear? | Compact rows under the reply / Small cards / You decide | Compact rows |
| Failed action look? | Red row with reason / Muted row, AI explains / You decide | Red row with reason |
| Terminal-wide feedback on chat fills? | Reuse manual-trade feedback / Chat only / You decide | Reuse manual-trade feedback |
| Clickable rows? | Click selects ticker / Not clickable / You decide | Click selects ticker |
| Multi-action failure policy? | Run each independently / Stop at first failure / All-or-nothing | Other: "Run each independently, if they are not dependent. If result of one action depends on previous run, then state so and move to next one" |
| Execution order? | Watchlist first, then trades / Trades first / You decide | Trades first |
| Show $ total on trade rows? | Yes, qty · price · total / Qty and price only / You decide | Yes |
| Sanity cap on actions per reply? | Cap and report / No cap / You decide | Cap and report |

**Follow-up clarifications:**
- Dependency semantics. Asked: "Skip dependents with reason" vs "Attempt anyway, but annotate". The user chose **skip dependents with reason**. A dependency is an earlier failed action in the same reply on the same ticker.
- Trades-first ordering. I pointed out that "add PYPL and buy 10" will run the buy first, which works because of 02-08. The user chose to **keep trades first**.

---

## AI Autonomy & Persona

| Question | Options | Selected |
|----------|---------|----------|
| When should FinAlly execute a trade? | Explicit ask or clear agreement / Explicit commands only / Proactive | Explicit ask or clear agreement |
| Should FinAlly edit the watchlist on its own? | Add tickers it discusses / Only when asked / Fully proactive | Add tickers it discusses |
| How should replies sound? | Concise, data-driven / Detailed analyst / You decide | Concise, data-driven |
| How much history in each prompt? | Last ~20 messages / Last ~6 messages / You decide | Last ~20 messages |

---

## Claude's Discretion

- Suggestion chip prompts and when they are visible (AIUI-04)
- Mock mode trigger script (CHAT-08)
- LLM timeout and error/malformed-output copy and behaviour (CHAT-05)
- Size of the chat history endpoint, and how restored history renders
- Whether to store messages when the LLM call fails
- Exact styling within the UI-SPEC tokens (to be set by `/gsd-ui-phase 3`)

## Deferred Ideas

None.

---

## Post-research clarifications (2026-11-25)

| Question | Options | Selected |
|----------|---------|----------|
| How should failed actions be reflected in the reply text? | 1 call + rows, 2nd call on failure / Single call only / Always two calls | Other: "On a multi task command, first perform dependency analysis. Verify with user and then daisy chain dependent task" |
| Which actions count as dependent? | Only sell after failed buy / Any later trade, same ticker | Other: "Check for dependency. E.g. user has 14 shares, buy 6 fails → sell 15 skipped, sell 10 executed. Analyze dependencies, then decide to skip or execute." |
| Which commands need a confirmation step? | Only multi-action with dependencies / Any multi-action / Every trade | Only multi-action with dependencies |
| Outcome-based dependency rule correct? | Yes, outcome-based / Adjust | Yes, outcome-based |

**Result:** D-12 revised (outcome-based dependency), D-21 added (plan + confirm + daisy chain for dependent multi-action commands), D-11 clarified (narration call left to the planner; the reply must not claim success next to a red row).
