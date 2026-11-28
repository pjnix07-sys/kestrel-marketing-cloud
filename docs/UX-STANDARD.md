# UX standard (binding for every area; from docs/research/platform-ux.md, Nov 28)
Every screen, flow and agent interaction meets these rules. A change that breaks one is not done. Reviews check them.

## Rules
| # | Rule | Acceptance check |
|---|---|---|
| 1 | **One sentence, one primary action** per page; depth in Details (CLAUDE.md 11). | Page has exactly one primary button; Details collapsed by default. |
| 2 | **Say what the agents are doing and why** (ten-second test). | Cold reader names current work and reason from the first screen. |
| 3 | **Preview before commit**: any change that sends, spends or alters data shows effect, count and diff first. | Action has a preview state; e2e covers it. |
| 4 | **Reversibility stated** on every action; undo window shown; irreversible ones ask. | Each catalog action declares reversible/not and window; UI shows it. |
| 5 | **One status vocabulary**: one word plus reason, same word everywhere for the same object. | Cross-page consistency test (extends Phase 0.1) finds no conflicts. |
| 6 | **Every number links to its source** (drill to people, sends, orders; freshness shown). | Click any figure reaches underlying rows; as-of time present. |
| 7 | **Empty, loading, error, partial states designed**: empty has a sentence and an action; error says cause and fix. | Per-page state checklist passes in e2e fixtures. |
| 8 | **Keyboard complete**: all functions without a mouse, logical order, visible unobscured focus, palette reaches every page and common action. | Scripted Tab/Enter run per page; axe 0 serious. |
| 9 | **Targets and contrast**: 24x24 minimum (44 on phone), 4.5:1 text, 3:1 UI, never colour alone, reduced motion respected. | Automated contrast and size lint; manual theme check. |
| 10 | **Responsive**: decisions and status usable at 360 px; no hover-only content. | e2e at 360x740 on Home, Goals, Approvals. |
| 11 | **Fast feel**: feedback < 100 ms; skeleton > 300 ms; INP <= 200 ms; no layout jump. | Timed checks in smoke; thresholds enforced. |
| 12 | **Plain language**: product voice, glossary for jargon, no emoji or sparkle, past-tense facts. | Copy lint for banned words and unglossed terms. |
| 13 | **Everything shareable and saveable**: lists have saved views, columns, CSV export; state deep-linkable. | Reload on a copied URL restores filters and selection. |
| 14 | **Every change logged and attributable** (actor, reason, diff) with deterministic replay. | Smoke identical twice; audit shows actor and diff. |
| 15 | **Agent can do it from a sentence; human can take the controls** (and vice versa) with the same object. | For each area, a palette/intent sentence produces a reviewable proposal. |


## Decisions on the research tensions
- **Undo-first for low-risk work:** reversible, low-risk agent actions that the autonomy policy allows run and appear under
  "Done by agents" with Undo and its expiry time (a time, never a ticking countdown, per CLAUDE.md rule 9). Irreversible or
  over-threshold actions wait for a decision.
- **No uncalibrated confidence percentages:** agents state what they looked at and what they are least sure about; ranges
  come from the models (intervals), never invented percentages.
- **Vendor benchmarks** in the research are starting points to tune, not evidence.

Area research (best-in-breed patterns, requirements with acceptance checks): docs/research/content-design.md,
analytics-reporting.md, lifecycle-audiences.md, campaigns-planning.md, platform-ux.md. Claims marked [K] / "known" /
"unverified here" there are from general knowledge and must be re-verified before being stated as fact.
