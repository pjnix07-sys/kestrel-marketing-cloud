# Research: lifecycle, journeys, audiences, consent, deliverability

Scope: journey/flow builders, always-on programs and triggers, frequency capping and priority, audience builders and query editors, CDP and reverse ETL sync, predictive and lookalike audiences, customer 360, consent and preference centres, deliverability. Patterns only; no product's branding, look or names are to be copied. Extends F4, F5, F13, F15, F16, F23, D1 to D4 in docs/GAPS-PLAN.md.

Source confidence: the Braze, Customer.io, Hightouch, Iterable and Google/Yahoo points below were read from the cited pages in this session. Other claims are from general practitioner knowledge and are marked "(unverified here)". Several sender-requirement sources are vendor blogs; check Google's and Yahoo's own guidelines before shipping compliance claims.

## 1. Who sets the bar

- Braze (Canvas): the broadest step vocabulary: message, delay, decision split, audience paths, action paths, experiment paths, feature flag, send to destination, user update, agent; plus preview user paths and test sends. [docs](https://www.braze.com/docs/user_guide/engagement_tools/canvas/)
- Customer.io: the clearest trigger and re-entry model (attribute/segment, event, form, important date, geofence, object, webhook; once, every re-match, fixed interval, once within a period; exit when a person stops matching). [docs](https://docs.customer.io/journeys/campaign-triggers/)
- Iterable: the clearest cap semantics: caps per channel and message type, a capped person gets a "send skip" event and moves on, quiet hours evaluated before the cap, SMS quiet hours on by default, per-campaign override. [docs](https://support.iterable.com/hc/en-us/articles/28145709731348-Frequency-Optimization)
- Adobe Journey Optimizer: the most explicit conflict handling: priority scores, rule sets, capping across journeys and campaigns. [docs](https://experienceleague.adobe.com/en/docs/journey-optimizer/using/conflict-prioritization/gs-conflict-prioritization)
- Hightouch (Customer Studio): warehouse-native audiences re-evaluated as data changes, sampled previews, overlap and composition insights, describe-an-audience agent, sync to destinations. [docs](https://docs.hightouch.com/audiences/overview)
- Klaviyo and Segment/mParticle (unverified here): Klaviyo for segment-with-live-count, smart sending and predictive fields; Segment/mParticle for a profile timeline and identity resolution; OneTrust/Usercentrics for consent records. Check these before citing.
- Deliverability: Google Postmaster Tools and Yahoo Sender Hub for reputation; Google guidance is spam rate below 0.1%, never 0.3% or higher, plus RFC 8058 one-click unsubscribe. [summary](https://support.google.com/a/answer/14229414)

## 2. Deep capabilities practitioners rely on

Journeys and programs
- Entry by event, attribute/segment change, date offset, webhook, form, schedule; re-entry policy stated plainly (once, every time, once per N days); entry filters; exit conditions evaluated continuously.
- Step set: message, wait (duration, until date, until time-of-day, until event), yes/no and multi-way split, random A/B/n split, action wait ("wait for purchase up to 3 days"), update profile, add to audience, webhook, hand to human, goal.
- Step-level stats on the canvas (entered, in progress, exited, converted), path preview for a chosen person, test send, version publish with live-diff.
- Transactional versus marketing separation; send-time optimisation; holdout/control at the program level.

Caps and priority
- Caps by channel and message type, per day/week/rolling window; transactional bypass that is explicit and audited; quiet hours by recipient local time; cross-journey priority score; "what happens when capped" (skip, delay, drop) chosen per step.

Audiences
- Conditions on attributes, events with counts and windows ("did X at least twice in 30 days, did not do Y"), orders, membership in other audiences, predicted scores; nested AND/OR groups; live count with change since yesterday; sampled preview of real people; overlap and composition; static versus dynamic; size over time; saved snippets.
- Query mode that round-trips with the builder; validation with plain errors.
- Sync: destinations (ad platforms, CRM, messaging), mapping, schedule, per-sync log, match rate, failed rows with retry, "what changed since last sync" (added/removed).
- Predictive: score with explainable top drivers, threshold chosen from a lift or volume curve. Lookalike: seed audience, size slider trading reach against similarity, seed-quality warnings (too small, too stale).

Customer 360
- Single timeline (events, messages with the exact version sent, orders, consent changes, enrolments), identity merge/split with history, computed traits, "why in/not in audience X", "why did/didn't they get Y", upcoming messages, privacy export/erase.

Consent and preferences
- Consent per channel, purpose and address with source, timestamp and proof; double opt-in; suppression lists; regional rules (GDPR, CASL, TCPA quiet hours); preference centre where people pick topics and frequency instead of all-or-nothing; one-click unsubscribe; consent applied at send time, not just at audience time.

Deliverability
- Authentication status (SPF, DKIM, DMARC) with copy-paste fixes; domain and IP warm-up schedule that caps daily volume; complaint, bounce and unsubscribe rates against thresholds; engagement-based sunset; seed and inbox placement tests; list hygiene (role addresses, typos, bounces); per-mailbox-provider view; automatic throttling.

## 3. What makes them easy to use

- Defaults carry the safety: re-entry "once", caps on, quiet hours on for SMS (Iterable), exit when no longer matching (Customer.io). People opt out of protection, not into it.
- Counts everywhere: audience count live as you type; trigger preview of recent matching events (Customer.io shows latest 50 in 30 days, labelled an estimate); step-level projected volume.
- Path preview for one person before launch (Braze); test person with a fake profile.
- Plain-language rules: each trigger option has a one-line effect; "Every re-match" explains the exit-then-rematch behaviour.
- Progressive disclosure: builder first, query view second; step settings in a side drawer; advanced options collapsed.
- Templates for the 8 to 10 programs everyone needs (welcome, abandoned cart, post-purchase, win-back, replenishment, birthday, back in stock, price drop).
- Error prevention: block publish when a step has no exit, a split has an empty branch, a message has no unsubscribe, a wait has no timeout, or the audience is zero; warn about overlap with other programs.
- Undo and version history on the canvas; draft versus live with diff; changes to a live journey say what happens to people mid-flow.
- Keyboard: arrow keys move between steps, Enter opens, Delete removes with undo; every drag has a menu equivalent. Mobile: read, pause, approve; not edit.
- Performance feel: debounce counts (300 to 500 ms), show previous count greyed while recomputing, never block typing.

## 4. Common UX failures to avoid

- Canvas as spaghetti: no auto-layout, no minimap, giant journeys nobody can read. Fix with auto-layout, collapsed groups, "show only paths with people".
- Counts that silently disagree (builder 12,400, send 9,100). Fix: eligibility funnel (D1) is the one source.
- Caps and priority hidden in admin settings so people discover them when a send is "missing". Fix: show cap effect on the campaign itself.
- Consent as a checkbox with no provenance; preference centre that is only "unsubscribe all".
- Editing a live journey with unclear effect on people in flight.
- Query builders that accept anything and return zero; or require SQL for ordinary needs.
- Deliverability dashboards full of metrics with no verdict or next action; DNS errors shown as raw records.
- Predictive scores as black boxes with no threshold guidance.
- Sync jobs that fail silently.

## 5. Agent-first opportunities

- Sentence to journey: "Win back people who bought once and went quiet for 90 days, 3 emails over 2 weeks, stop if they buy" produces a canvas, audience, caps, exits and previews as a reviewable diff, with projected counts per step.
- Sentence to audience with a plain-language readback ("people who ordered trail shoes in the last year, not in the last 30 days, consented to email: 4,180") and the query view for checking.
- Collision and fatigue agent: proposes cap or timing changes with the people affected, one click to apply (D3).
- Deliverability agent: reads auth and complaint signals, pauses or throttles itself, and writes a one-line verdict with a fix; runs warm-up as an always-on program.
- Consent auditor: finds sends reaching people with missing or stale proof and proposes suppression.
- Journey doctor: finds dead branches, steps where most people drop, and proposes an edit with a simulation over a historical window (F13).
- Sync watcher: explains failed rows and fixes mappings.
- Agents must obey the same caps, consent and quiet hours as people; they cannot bypass them, only propose a flagged exception for a human decision.

## 6. Recommendations

1. Entry, re-entry and exit as one plain panel on every program: trigger type, entry filter, re-entry (once / every time / once per N days), exit when no longer matching, goal event; each option with a one-line effect and a live "recent matches" estimate labelled as an estimate. Extends F13. Must. Accept: a user can state who enters and when they leave without opening docs; preview shows recent matching people.
2. Eligibility funnel on every program, campaign and audience sync, with removed counts per reason (consent, suppression, cap, quiet hours, holdout), and the same funnel used at send time. Extends D1. Must. Accept: preview count equals actual sent count within a stated tolerance in a smoke test.
3. Cap and priority model: caps per channel and message type, rolling windows; priority score per program; per-step "if capped: skip / wait / drop"; transactional bypass is explicit and logged; quiet hours by recipient local time, on by default for SMS. Extends F13 and D3. Must. Accept: a capped person produces a visible "skipped (cap)" event and continues; deterministic replay passes.
4. Per-person dry run: choose or invent a customer and walk the journey with timings, branches and message previews; projected counts per step before launch. Extends D4. Must. Accept: result lists each step reached and why branches were taken.
5. Journey publish guard: block or warn on missing unsubscribe, empty branch, step with no timeout, zero audience, overlap with another live program; live edit shows what happens to people in flight (keep on old version / move). Extends F5/F13. Must. Accept: each rule has a failing and passing fixture.
6. Audience builder with a live count (debounced, previous value greyed), sampled people preview, change-since-yesterday, and a query view that round-trips with the builder, with plain-language validation errors and a one-sentence readback. Extends F4/F15. Must. Accept: edit in either view yields identical definitions; invalid queries explain the fix.
7. Audience insight: overlap with other audiences, composition (region, value, channel reachability, consent), size over time, and "why is this person in/out". Extends F15/D2. Should. Accept: the explainer names the failing condition for a chosen person.
8. Predictive and lookalike audiences with transparency: show the threshold on a volume-versus-lift curve, top drivers, seed-quality warnings, and a reach-versus-similarity slider; label as estimates. Extends F15. Should. Accept: moving the slider redraws count and expected lift; a tiny seed shows a warning.
9. Consent ledger and preference centre: per channel, purpose and address with source, timestamp and proof; double opt-in option; topic and frequency choices; one-click unsubscribe (RFC 8058 header plus body link) on every marketing email; consent checked again at send time; regional quiet-hour rules. Extends F16. Must. Accept: every send in the audit log can be traced to a consent record; email fixtures include the list-unsubscribe headers.
10. Sync with a log: per-destination mapping, schedule, added/removed since last run, match rate, failed rows with retry and plain reasons; no silent failures; audience sync steps usable inside journeys. Extends F15/F23. Should. Accept: a forced failure appears in the error queue with a retry.
11. Deliverability health page with one verdict and next action: authentication status with copy-ready fixes, complaint rate against 0.1% target and 0.3% limit, bounce and unsubscribe trends, warm-up schedule that caps volume, sunset policy for unengaged people, and automatic throttling by the agent. NEW (links F23). Must. Accept: a seeded 0.25% complaint rate shows "at risk" and triggers a throttle proposal.
12. Customer view timeline stores the exact message version received, upcoming 14-day schedule, identity merge/split with history, and privacy export/erase. Extends D2/F16. Should. Accept: open any send and see what that person received.
13. Program templates (welcome, cart, post-purchase, win-back, replenishment, back in stock, price drop) with sensible caps and exits pre-set, each created from a sentence by an agent and shown as a diff. Extends F13. Should. Accept: each template passes the publish guard untouched.
14. Journey canvas accessibility and scale: auto-layout, minimap, collapse groups, "only paths with people" filter, keyboard navigation, menu equivalents for drag, phone is read/pause/approve only. Extends F5/D18. Should. Accept: a 40-step journey remains navigable by keyboard alone.
15. Historical simulation: replay a journey or audience change over the last 30 days to show who would have entered, been capped or converted. Extends F13. Could. Accept: simulation uses logged data and is deterministic across two runs.

Thesis check: each item makes agents plan, do and ask for a decision while a person sees who is reached and why; nothing here is a navigation surface, only depth behind one-sentence pages.
