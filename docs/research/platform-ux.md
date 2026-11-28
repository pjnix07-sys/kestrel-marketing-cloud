# Platform UX research: agent UX, admin, connectors, dev tools, palette, onboarding, help, a11y, mobile, performance

Scope: patterns only; no branding or visuals copied. Sources marked [S] were read in this pass; items marked [K] are from
general product knowledge and should be re-verified before we cite them externally. Plan items: F#/D#/phase from docs/GAPS-PLAN.md.

## 1. Who sets the bar
- **Agent/copilot UX**: the six-pattern set in [Smashing, Designing for Agentic AI](https://smashingmagazine.com/2026/02/designing-agentic-ai-practical-ux-patterns/) [S]
  (intent preview, autonomy dial, rationale, confidence, audit+undo, escalation); [NN/g's 10 heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/) [S]
  as the baseline (status, control and freedom, error prevention); Microsoft's 18 Human-AI guidelines [K] (accept, reject, edit, undo, override); coding-agent
  products [K] for plan-then-diff review and per-action permission tiers.
- **Admin/roles/audit**: mature B2B consoles (workspace/org admin of Google Workspace, Atlassian, GitHub, Okta-style tools) [K]: role matrix, SSO/SCIM, audit log with filter/export/stream.
- **Connectors**: [Fivetran](https://fivetran.com/docs/using-fivetran/fivetran-dashboard/connectors/status) [S] (status tab, sync history split into extract/process/load, events typed Action/Error/Sync/Warning, configurable schema-change handling);
  Segment-style delivery debugger and CDP source/destination catalogs [K].
- **Developer tools**: [Stripe webhooks/Workbench](https://docs.stripe.com/webhooks) [S] (delivery list with Delivered/Pending/Failed, next retry time, Resend up to 15 days, secret rolling with a 7-day overlap,
  signature + timestamp replay protection, test-trigger CLI, 3-day exponential retries).
- **Command palette/keyboard**: [Superhuman's palette write-up](https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/), Linear, VS Code ([guidelines](https://code.visualstudio.com/api/ux-guidelines/command-palette)): shortcut shown beside every action, one global invoke key, recents first.
- **Accessibility/performance**: [WCAG 2.2](https://www.w3.org/TR/WCAG22/) [S] and [Core Web Vitals INP](https://web.dev/articles/inp) [S] (good <= 200 ms at p75).

## 2. Deep capabilities practitioners rely on
- **Agent work**: plan before acting; per-action-type autonomy (observe, propose, act with confirmation, act then notify); chronological action log with status and per-action undo that states its window; "because you said X, I did Y" rationale; a visible scope ("what I do and don't handle"); escalation that asks instead of guessing.
- **Admin**: custom roles over a permission matrix; approval policy by action x threshold; invitations, SSO/SCIM; audit log with actor (human or agent), before/after, filter, export, stream; data retention; workspace export; billing caps.
- **Connectors**: catalog by category with search; OAuth-first connect; per-field mapping with type inference and sample values; sync schedule, backfill, last-sync/rows/freshness; error queue with retry; schema-drift alerts with approve/ignore; test connection.
- **Dev tools**: scoped, revocable API keys shown once with last-used and prefix; test vs live; webhook endpoint list with event-type subscriptions, delivery log with request/response, replay, signing secret rotation with overlap; idempotency and duplicate handling guidance; request log filterable by key/status.
- **Palette**: fuzzy search over navigation, objects and actions; typed arguments ("pause Black Friday"); recents; shortcut hints; context-aware commands.
- **Onboarding/help**: checklist tied to real state, sample/empty workspace, contextual help, glossary, searchable docs, "ask" box.

## 3. What makes them easy to use (observable patterns)
- **Preview then commit**: agent plan shown as numbered steps with Proceed / Edit / Do it myself [S]. For config-like changes show a real diff, not a summary [K, DEV/UX essays from search].
- **Undo beats approval for low-risk, frequent work**; approval is reserved for irreversible or costly steps, otherwise reviewers fatigue [K, search results]. Time-limited undo displays its window [S].
- **Autonomy is a per-action dial with defaults stated** [S]. Track reversion rate; high reversion (>5% suggested) disables automation for that task [S, vendor benchmark, treat as a heuristic].
- **Status is always one word plus a reason** (Healthy, Delayed since 09:10, Needs attention: field renamed). Fivetran's separation of Error (breaks syncs) from Warning (may need fixing) is worth copying [S].
- **Secrets**: shown once, prefix kept, last-used shown, roll with overlap window [S].
- **Delivery logs answer "did it arrive, what did you send, when is the next retry"** in one row, with Resend [S].
- **Palette**: same invoke key everywhere, opens fast (target < 100 ms) [K], shows shortcut beside each action, recents first.
- **Accessibility as structure, not polish**: WCAG 2.2 AA adds focus-not-obscured (2.4.11), dragging alternatives (2.5.7), 24x24 CSS px targets or spacing (2.5.8), consistent help placement (3.2.6), redundant entry (3.3.7), accessible authentication (3.3.8) [S].
- **Perception of speed**: acknowledge input within 100 ms, skeletons where layout is known, optimistic updates for logged actions with rollback, INP <= 200 ms [S].

## 4. Common failures to avoid
1. Approval prompts for everything (fatigue; reviewer cannot actually catch the error) [K].
2. Summaries instead of diffs; "AI did something" with no object link.
3. Undo that silently expires, or exists only in a log nobody opens.
4. Confidence numbers that are uncalibrated decoration.
5. Role matrices with 80 unexplained toggles; no "what can this person do" preview.
6. Connectors that show "Connected" while data is stale or a field silently changed type; schema drift surfaced only after reports break [S: drift alerting is a standing Fivetran community request].
7. API keys that cannot be scoped, or webhooks with no delivery log.
8. Command palettes that only navigate, hide shortcuts, or ignore recents.
9. Onboarding tours over empty screens; checklists that do not detect completion.
10. Drag-only interactions (calendar, journey canvas) with no keyboard path (fails 2.5.7); tooltips as the only label; colour-only status.
11. Spinners with no status text over 1 s; layout jump on load.
12. Mobile that is a squeezed desktop: approvals needing a table or hover.

## 5. Agent-first opportunities
- **Setup by sentence, review as a diff**: "connect my store and map fields" yields a mapping table the agent filled, with low-confidence rows flagged first; the human fixes only those.
- **Policy by sentence**: "agents may spend up to $200 a day on email without asking, ask for anything on ads" becomes a visible rule row (action x channel x threshold) with a test against past decisions (extends F6, F11).
- **Self-diagnosing connections and webhooks**: agent reads the delivery log, names the cause (302 redirect, expired token, renamed column), proposes the fix, and offers Resend once fixed.
- **Role and audit questions**: "who changed the holiday audience last week and why" answered from the audit log with links.
- **Palette as the intent box**: unmatched text is handed to the Planner as a goal or question, with the same brief-back.
- **Help that acts**: "how do I exclude recent buyers?" opens the audience builder prefilled, not an article.
- **Mobile**: a decision card with plan summary, reversibility, cost, one-tap Approve/Not now, and "ask why".

## 6. Recommendations for our app
Priority: M = must, S = should, C = could. Each has an acceptance check (AC).

**Agent UX**
1. **Decision card standard (M, extends Phase 1 brief-back, F11).** Every ask shows: what will happen (numbered steps or diff), who/what it touches (count), cost, reversible or not with undo window, the agent's reason in "because X" form, and Approve / Edit / Not now. AC: e2e asserts all six fields on every ask type in the catalog; a cold viewer passes the 10-second test (say what and why).
2. **Per-action autonomy dial with stated defaults (M, Phase 1 "what agents may do").** Four levels per action class (send, spend, new copy, new audience) in goal and workspace scope; first-run shows default. AC: changing a level changes whether the next matching action is queued or executed, deterministic on replay.
3. **Undo-first for low risk (M, extends D14, Phase 1 reversibility).** Reversible actions execute then appear in a "Done by agents" list with Undo showing remaining window; only irreversible/over-threshold actions wait. AC: undo restores state exactly (replay hash equal); expired undo shows "permanent since 14:02".
4. **Reversion and override metrics per agent (S, F21).** Show acceptance, override, reversion rate; reversion >5% on an action class proposes lowering its autonomy. AC: metric visible in Agents Details; proposal appears in a seeded scenario.
5. **Escalate instead of guess (M, Phase 1).** Ambiguous input produces a question with 2-3 options and a recommended default; never a silent rewrite. AC: the six-phrasing brief-back test includes an ambiguous case that yields a question.

**Admin, audit, roles**
6. **Policy matrix with "can they?" preview (M, F11, F22).** Role x permission and action x channel x threshold; picking a person shows effective permissions in plain sentences; "simulate this approval policy on last 30 days" (F6 test). AC: simulator returns count of decisions that would have auto-approved vs escalated.
7. **Audit log that names agents (M, Phase 2).** Actor (person or agent), object link, before/after diff, reason, undo link; filters and CSV export; deep link to a filtered view (D12). AC: every catalog action appears with actor and diff; export row count equals filtered count.

**Connections and developer tools**
8. **Connection health card (M, F23).** One status word with reason, last sync, rows, freshness, next sync, plus typed events (error vs warning). AC: forced failure shows reason plus a Fix action within one render; healthy source never shows "Connected" while freshness exceeds its schedule x2.
9. **Field mapping with confidence and drift handling (S, F23).** Auto-mapped table, lowest confidence first, sample values, type check; on drift show "new column / renamed / type changed" with Accept, Map, Ignore, and which reports use it. AC: renaming a column in a fixture raises a drift card and does not silently drop data.
10. **Webhook and API key hygiene (S, F7).** Keys: scoped, shown once, prefix, last used, revoke; webhooks: subscribed events, signed with timestamp, delivery log (status, request, response, next retry), Resend, secret roll with overlap (<= 7 days), test event button. AC: failed delivery visible with next retry time; Resend succeeds after endpoint fixed; old secret works until overlap ends.

**Palette, onboarding, help**
11. **Palette that does things and shows shortcuts (M, D13, F24).** One global key; objects, pages, actions with arguments; recents first; shortcut beside each action; unmatched text goes to the Planner. AC: opens in < 100 ms on 500-object state; "pause <campaign>" executes as a logged, undoable action; list matches Help shortcuts page.
12. **Checklist driven by real state, plus true empty workspace (M, D16, Phase 2).** Items complete when the underlying data exists; each empty state has one sentence and one primary action. AC: new empty workspace shows checklist 0/5; connecting a source ticks item without reload.
13. **Contextual help and glossary (S, D16, F25).** "?" on each page opens a short explanation and glossary terms inline (hover/focus/tap); consistent placement on every page (WCAG 3.2.6). AC: every term used in UI copy resolves to a glossary entry (lint).
14. **Help that acts (C, F25).** "Ask how to" returns steps with a button that opens the target screen prefilled. AC: three seeded questions open correct prefilled screens.

**Accessibility, mobile, performance**
15. **WCAG 2.2 AA gate (M, D18).** Keyboard path for every drag (calendar, journey, reorder), visible focus not obscured by the rail or bars, 24x24 px targets, status never colour-only, reduced motion, high contrast, 200% zoom without loss. AC: automated axe run (0 serious) in e2e plus a manual keyboard script per page in the check list.
16. **Phone approvals (M, F26).** Decision card works at 360 px with no horizontal scroll and 44 px targets for primary actions; approve, not now, ask why, stop everything reachable in <= 2 taps from the bottom bar. AC: e2e at 360x740 completes an approval and a Stop/Resume.
17. **Performance budget (S, new).** Input feedback < 100 ms, INP p75 <= 200 ms, skeleton for any async view over 300 ms, no layout shift on data arrival. AC: smoke adds a timed interaction check (route change, palette open, approve) with thresholds; failures listed.

## 7. Cross-app UX standard (every area must meet)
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

## Tensions to surface
- **Undo-first vs approval-everything**: the research favours executing low-risk work with undo; our "ask only for real decisions" supports this but needs the autonomy dial (rec 2) to be explicit, and rule 9 (no countdowns) means undo windows are shown as a time of expiry, not a ticking timer.
- **Confidence percentages** are in the agentic-UX literature [S] but uncalibrated numbers mislead; recommend a scope statement and plain "least sure about" list instead of a percentage until calibrated.
- Vendor benchmarks (acceptance >85%, reversion >5%, escalation 5-15%) are illustrative, not evidence; treat as starting thresholds to tune.
