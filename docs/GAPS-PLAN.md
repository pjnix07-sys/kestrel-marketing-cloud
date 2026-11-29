# Gap review and plan to close it (Nov 28)

Six reviewers, each in role, used the live app and read the code: Lifecycle/CRM manager, Content & brand lead,
Campaign & performance manager, Marketing ops admin, Analytics lead, and a CMO paired with a first-time coordinator.
Full reports: docs/review/gaps/*.md (screenshot paths in them point to the review session scratchpad).

Thesis check for this plan: every gap is closed agent-first (an agent does the work and brings you one decision), on
the existing rail, simple by default with depth in Details. Incumbents are the checklist only.

## What the team liked (keep)
- The decision card ("If approved: 24 to 45 win-backs", two buttons, no countdown) is the best moment in the product.
- Honest forecast ranges ("Behind pace: 78 of 400 (73 to 83)"), the universal holdout, content intelligence.
- Phone layout works: no overflow, bottom bar usable.

## The verdict in one paragraph
The agentic loop works for two seeded goals, but a real team could not run its marketing here yet. Three things
block a purchase: (1) **trust**: numbers and statuses disagree between screens and goal intake can silently rewrite
a goal with no spend ceiling; (2) **foundation**: no workspace setup, data connections, people/permissions,
compliance or sending setup, so nothing real can flow in or out; (3) **depth in each job**: lifecycle has no event
triggers or programs library, campaigns have no offers/landing pages/UTMs or plan across goals, content cannot be
created from scratch and has no brand book or review workflow, analytics has no experiments, reports or
incremental view.

## Decisions (answered Nov 28)
1. **Connections: a real backend.** Leave static-only hosting for the connected parts. The sample workspace stays the
   deterministic in-browser world (demo, tests, replay). A **real workspace** mode talks to a small backend service:
   credential storage for connectors, OAuth callbacks, webhook/event intake, a database for real workspace data, and
   scheduled jobs (reports, syncs). Claude stays bring-your-own-key in the browser. Needs from the user before Phase 2:
   a host account and sandbox accounts/keys for the first integrations, entered through the secure credential form,
   never in chat. **Chosen:** Render (web service + Postgres); first integrations Shopify (dev store), email (Resend or
   SendGrid), SMS (Twilio test credentials), then GA4 and ad platforms.
2. **Navigation: a few new rail icons.** **Plan** (quarter, budget across goals, calendar) and **Settings** (full page)
   get their own icons; everything else lands as tabs (Campaigns: Always-on, Offers; Content: Brand, Assets; Results:
   Experiments, Reports).
3. **Scope: all phases, in order,** shipped and live-checked after each phase.

## Phase 0: trust fixes (bugs every reviewer hit) — blocker
| # | Fix | Where |
|---|---|---|
| 0.1 | One status per goal everywhere: Black Friday reads "Done" (Home), "Missed" (Results), "$32.2k (67%)" (Home feed), header "Goal Hit $48k" (campaign). Use `MC.metrics.mission` band and text on every surface and in agent beats. | home.js statusOf, campaigns.js header, missions.js final beat |
| 0.2 | Finished campaigns show no "spend pace / behind plan"; past-date insights ("heading for 90% by Fri Nov 27" on Nov 28) say ended. | campaigns.js, insights |
| 0.3 | Channel ROAS: suppress ranking below a spend and sample floor ("too little spend to rank"), show cost basis; table or log scale instead of a 0 to 180x bar axis. | analytics.js channels |
| 0.4 | Agent impact rows showing "$0, $0 to $0": show "measuring" until there is data. | analytics.js agent impact |
| 0.5 | Copy leaks: "Hi first name" (render tokens with sample values in previews), "1 days", truncated angle labels. | mission.js previews, journey, DotInterval labels |
| 0.6 | Home revenue chart "Goal $222k" has no owner: label it as the monthly plan or remove; Home "Recent agent work" leads with live goals. | home.js |
| 0.7 | One vocabulary for the queue: "decisions" (asks) and "suggestions" (proposals) both under Approvals; counts match. | app.js, console.js |
| 0.8 | Remove "Agents follow built-in rules for now…" banner; say "Running on rules; connect Claude for written explanations" only in Settings. Drop "Demo:" from the role switcher. | console.js, app.js |
| 0.9 | Scheduled promos (Black Friday) are expected events, not anomalies; anomalies offer "Why did this move?" (Phase 6) and "Expected". | analytics.js anomalies |
| 0.10 | Reconcile attributed vs incremental: Results says plainly where credited revenue and holdout lift disagree (Winter Layering credited $34.9k but −42% vs held out). | analytics.js, metrics.js |

## Phase 1: goal intake and control — blocker (CMO, ops)
- **Brief-back before anything runs.** New goal → Planner restates metric, target, deadline, audience, channels it
  will and won't use, **budget ceiling** and worst case; one "Start" button, edit inline. Unparseable or unbounded
  ("spend whatever it takes") becomes a question, never a silent rewrite ("Grow revenue…" became "200 sign-ups").
  New goal box gets optional Budget and Channels fields with examples.
- **"What agents may do without asking" per goal**: sends, spend up to $X, new copy, new audiences, each a toggle with
  the default stated; workspace default shown on first run. Replaces hunting through each agent's settings.
- **Stop everything**: role-gated control in Agents and Settings; freezes sends and agent actions, lists what was in
  flight, one Resume. Logged action.
- **Reversible vs not** shown on every decision and suggestion before approval (from `undoCheck`).
Acceptance: e2e for brief-back on 6 goal phrasings incl. unbounded spend; stop/resume replays exactly.

## Phase 2: workspace foundation — blocker (ops, CMO, lifecycle)
Settings page sections, each with an agent that does the setup and brings you one decision:
- **Workspace setup by interview** (memorable): paste a site URL and upload a customer CSV; agents return brand
  name, colours, voice summary, catalogue categories, three candidate goals with budgets and a first-week plan. A true
  empty workspace exists (not only "Reset sample") with empty states on every page.
- **Connections and data**: sources (store, CRM/customer file, web events, ESP/SMS, ad accounts, warehouse) with last
  sync, rows, freshness and schema drift; **events** (signup, view, add_to_cart, order) and **attributes** with PII
  flags; identity rules (email/phone merge); import/export. Agent proposes "found a cart event with no flow using it".
- **People and permissions**: real roles, approval policy matrix (action × channel × spend threshold → who approves),
  invitations; filterable, exportable **audit log**.
- **Compliance and sending**: consent ledger (channel, source, timestamp, history), suppression lists, DSAR queue,
  legal footer/address, regional rules (GDPR, CCPA, CAN-SPAM, TCPA), **preference center** with topics and frequency,
  one-click unsubscribe, SMS STOP/HELP; sending domains (SPF/DKIM/DMARC status), warm-up plan, bounce/complaint
  thresholds that auto-pause agents. **Transactional vs promotional** message class (bypasses promo caps, never
  agent-edited for offers).
- **Measurement settings**: attribution model and window, click vs view, holdout %, significance, timezone, currency,
  fiscal calendar.
- **Usage and billing**: contacts, sends, Claude cost per goal and per agent, hard cap agents respect.
- **Notifications**: where decisions, failures and cap breaches go; daily digest.

## Phase 3: lifecycle — blocker for CRM
- **Always-on programs** (Campaigns → Always-on): library of welcome, abandoned cart/browse, post-purchase,
  replenishment, birthday, VIP, win-back; each with event trigger, entry/exit/re-entry as fields with audience preview,
  priority when a person qualifies for two, per-program cap and holdout, health. **Lifecycle coverage map**
  (memorable): moments with no flow, and the agent drafts the missing one as a decision.
- **Journey editor**: add/remove/reorder steps; random split, multi-way branch, wait-until-event and time-of-day,
  update-profile/tag/webhook steps; conversion and drop-off per step; time in step; why people exited. Agent changes
  arrive as a journey diff you approve.
- **Caps and quiet hours**: cross-channel daily cap, lifecycle vs marketing split, per-journey override, recipient time
  zone.
- **Segmentation depth**: behavioural, time-windowed conditions (did X in last N days), nested AND/OR, journey-based
  segments, exclusion lists, static vs dynamic, CSV import.

## Phase 4: plan and campaigns — major (campaigns, CMO)
- **Goals → Plan tab**: quarter view of goals with targets, budget envelope per goal and a pool; "Goal X needs $Y,
  campaigns cover $Z, gap $W"; Planner proposes allocation across goals with expected return and ranges; editable
  calendar (drag, holds, blackouts, shipping cutoffs, paydays).
- **Offers and codes** (Campaigns → Offers): offer objects (discount, threshold, eligibility, dates, usage cap, margin
  and stock guardrail), unique codes, redemption and incrementality per offer; agent proposes offer depth with margin
  impact as a decision.
- **Landing pages and links**: agent drafts a page matched to the message, preview, A/B; links table with auto UTMs;
  the readiness item completes itself when the link check passes.
- **Channels**: add search, display, in-app and direct mail (unconnected ones show "Connect" in Settings), per-platform
  paid budgets.
- **Readiness checklist run by agents**: legal (claims rules), consent, creative approved, links, test send tick
  themselves; you see only exceptions. **Conflicts** get one-click fixes ("stagger 2 days", "exclude 559 shared
  people").
- **Draft forecast** ("expected $24k to 34k") before launch; staged rollout (10% first); **post-campaign review**
  written by Insight Analyst that feeds the next brief.

## Phase 5: content — major (content lead)
- **Create from scratch**: new message, new block, upload image; Compose works for new items (dispatches
  `message/create`).
- **Brand book** (Content → Brand): voice pillars, do/don't pairs, preferred/banned terms, approved claims with source,
  owner and expiry, mandatory disclaimers; drafted by the agent from the site and best copy ("Is this how you sound?");
  every draft shows its brand score and the rule that failed. Surfaces the existing `CP.VOICE` and `DEFAULT_CLAIMS`.
- **Review workflow**: one queue (Approvals), reviewer and legal roles, comments, version diff and restore; seeded
  history includes real reviews; signature blocks exempt from fatigue.
- **Assets**: upload, tags, rights and expiry, editable alt text, focal point; agent auto-tags and flags missing alt
  text.
- **Templates and layouts**: email layout, header/footer, landing-page templates, brand-locked modules.
- **Personalisation and localisation**: token picker with fallbacks, dynamic content rules per audience, persona
  preview and test send; locales with translation and reviewer flags.
- "Passes every check" expands to the list of checks and sources.

## Phase 6: measurement — major (analytics, CMO)
- **Experiments** (Results → Experiments): ask a question in a sentence; the agent writes the test card (hypothesis,
  split, sample needed, days to power, guardrail metric), runs it and ends with one decision card. Holdout auto-grows
  when intervals are uninformative. Replaces the 90/5/5 "chance best" readout.
- **Reports** (Results → Reports): saved views, custom date range, period compare, CSV/PDF/link export, and the
  **Monday CMO brief** (memorable): agents write a one-page summary of what moved, what each agent did, what it cost,
  what it needs from you; schedule and send.
- **Why did this move?** on any number or spike: causal decomposition (send, audience mix, channel, holiday,
  tracking) with confidence, or "can't tell".
- **Cohorts, retention and LTV** by acquisition goal; site/app funnel once events exist (Phase 2).
- **Data health** panel: sources feeding each number, freshness, lag.

## Depth and usability additions (Nov 28, from the device-preview request)
The user asked for robust device previews for every channel (in progress in Phase 4: device frames for email, SMS, push,
social, web, in-app, landing pages and direct mail, light/dark, images off, "preview as" a person, side-by-side, and an
agent preview check that lists what to fix per device). A sweep of the app for the same kind of practitioner depth ("see
exactly what will happen before it happens", "inspect the real thing", "do it fast") found these; each is assigned to a phase.
Same rules: agent-first (agents check and propose, you decide), Simple by default, depth in Details.

| # | Addition | What it gives the marketer | Phase |
|---|---|---|---|
| D1 | **Who gets this, and who doesn't** (eligibility funnel) | For any campaign, program or send: audience → consent → suppressions → caps → quiet hours → holdout → final sendable count, each step with the people it removed and why; an agent flags surprises ("caps remove 41% of this audience; move it a day?") | 4 |
| D2 | **Customer view (profile 360)** | One person's full timeline: every message (with its device preview), event, order, consent change and program enrolment; "why did / didn't they get X" explainer; what they will receive in the next 14 days | 4 |
| D3 | **Message collision calendar** | Per audience or person, everything scheduled across campaigns and programs for the next 14 days, with over-messaging highlighted and one-click fixes | 4 |
| D4 | **Dry-run a journey / test a person** | Walk a chosen customer (or a made-up one) through a journey or program step by step with timings, branches taken and messages (previews); projected counts per step before launch | 4 |
| D5 | **What-if before you commit** | Sliders in the goal brief-back and campaign brief (target, deadline, budget, discount, channels) that redraw the forecast range live; the buried Results budget simulator moves here and into Plan | 4 |
| D6 | **Offer impact calculator** | Margin given away vs expected extra orders at each discount depth, with the margin floor marked | 4 |
| D7 | **Variant compare and brand score breakdown** | Two or more variants side by side on the same device, with brand, readability, claims and length scores per line and the agent's suggested edits | 5 |
| D8 | **Version history everywhere** | Timeline with diff and restore for campaigns, journeys, audiences, offers, landing pages and content (not just content), with who/which agent changed what | 5 |
| D9 | **Test sends and inbox checks** | Send any message to your test addresses from the preview; spam-risk and link checks; screenshots of the received message added to the preview | 5 |
| D10 | **Image crop and focal point across placements** | One image previewed in every placement (email hero, square, 4:5, story, banner) with focal point and safe areas | 5 |
| D11 | **Drill into any number** | Click a chart point, bar or table cell to see the underlying people, sends or orders; compare to the previous period | 6 |
| D12 | **Saved views, columns and export** | Save filters on every list and chart, choose columns, export CSV from any table, share a link to a view | 6 |
| D13 | **Command palette that does things** | Search also runs actions ("pause Black Friday", "new audience of trail runners who didn't order", "preview welcome email on phone"); keyboard shortcuts list in Help | 7 |
| D14 | **Bulk actions** | Multi-select in Campaigns, Audiences, Content, Programs and Approvals (pause, archive, tag, approve) with one undo | 7 |
| D15 | **Comments and mentions** | Comment on any campaign, message, audience or goal; mention a colleague; agents reply in thread when asked "why" | 7 |
| D16 | **Getting started checklist and glossary** | A progress checklist for a new workspace (connect, import, brand, first goal, first launch) and a plain-language glossary popover for every term (lift, holdout, interval, cap, segment) | 7 |
| D17 | **Activity notifications and digest** | Per-person notification settings, an in-app notifications list, and a daily digest of what agents did and what needs you | 7 |
| D18 | **Accessibility and comfort** | High-contrast theme, reduced motion, larger text option, full keyboard paths for drag interactions (calendar, journey editor) | 7 |

**Phase 7 (new): usability and collaboration** — D13 to D18, after Phase 6.

## Full depth everywhere (Nov 28, user direction: "content editing should work like an actual design and editing tool including
## script, html, css editing; reporting should allow a marketer to create a custom report and dashboard, etc.")
Every area gets the depth a specialist expects from a dedicated tool, while staying agent-first (agents can do any of it from a
sentence and propose; you can always take the controls) and Simple by default (the power tools open on demand).

Decisions taken (tensions surfaced to the user):
- **Script in email is not possible** (email clients strip JavaScript). Email gets visual + HTML/CSS editing with email-safe
  linting (inlining, table layouts where needed, client support warnings). **HTML/CSS/JS** editing applies to landing pages,
  web banners and in-app content, and user code always runs **sandboxed**: in the editor inside a sandboxed iframe without
  same-origin access; when published, served with `Content-Security-Policy: sandbox allow-scripts …` so it can never reach the
  app, the API or other workspaces.
- **Dashboards vs the "no KPI-tile walls" rule:** user-built dashboards are allowed; tiles follow the dataviz skill (charts with
  context; a single-number tile always carries its comparison and trend). The app's own pages stay free of tile walls.

| # | Area | Full depth | Phase |
|---|---|---|---|
| F1 | **Content studio** | A real design tool for email, landing pages, web and in-app: drag-and-drop canvas (sections, columns, blocks), layers panel, spacing/typography/colour controls bound to brand tokens, per-device overrides (desktop/tablet/phone), undo/redo, saved sections and modules, image tools (crop, resize, focal point), accessibility lint; **code mode** with an HTML/CSS (and JS for web) editor with syntax highlighting, live preview, import HTML, email-safe lint and CSS inlining; switch between visual and code without losing work; device preview and preview check built in; agents edit on request ("make the hero shorter, move the offer up") as a reviewable diff | 5b |
| F2 | **Custom reports** | Report builder: pick metrics and dimensions (campaign, goal, channel, audience, angle, offer, program, day/week/month), filters, date range and compare period, chart type (chosen by the dataviz form heuristic, overridable), table view; save, schedule (email digest), export CSV/PDF, share link; "Build me a report on…" from a sentence by Insight Analyst | 6 |
| F3 | **Custom dashboards** | Arrange saved reports and charts in a grid; per-dashboard filters (date, goal, channel); refresh live; share and schedule; templates (CMO weekly, channel manager, lifecycle) | 6 |
| F4 | **Audience query editor** | Besides the plain builder: an advanced query view (readable expression language over attributes, events and orders with time windows), validation, live counts, reusable snippets | 7 |
| F5 | **Journey canvas** | Free-form canvas editing (drag steps, connect branches, zoom/pan, minimap), comments on steps, copy/paste between journeys | 7 |
| F6 | **Custom agents and rules** | Write your own agent instructions and rules (brand do's, approval thresholds, schedules) per agent; test them on past data before turning on | 7 |
| F7 | **Automation and developer tools** | Webhooks out (events to your systems), inbound API with tokens, custom event and attribute definitions (data model editor), an activity/API log | 7 |

### Full depth, area by area (applies to the whole app; F1–F7 above were examples)
Benchmark for each area: what a specialist would expect from the best dedicated tool for that job. Agent-first and Simple by
default still hold: the agent can do it from a sentence and proposes; the full controls are one step away.

| # | Area | Full depth to add | Phase |
|---|---|---|---|
| F8 | **Home** | Personal home you can arrange (pin goals, reports, approvals, programs); "since you were last here" digest; per-role default layouts (CMO, channel manager, lifecycle, content) | 7 |
| F9 | **Goals** | Goal templates; sub-goals and milestones; dependencies between goals; goal-level experiments and holdouts; full plan editing (add/remove/reorder steps, reassign agents); goal history and post-mortem report | 6–7 |
| F10 | **Plan** | Multiple scenarios side by side; budget by channel × month grid; fiscal-year views; import/export of plans; approvals of plan changes by role | 6 |
| F11 | **Approvals** | Filters, sort and saved views; delegation and out-of-office; SLA timers per role (informational, no countdown pressure); approval rules editor (who approves what above which thresholds); audit trail per decision | 7 |
| F12 | **Campaigns** | Bulk edit; cloning with mapping; campaign templates and naming conventions; multi-language variants; per-channel scheduling (send-time per channel, throttling, batching); seed lists; A/B/n and multivariate set-up; holdout per campaign; ROI calculator; deep calendar (week/month/quarter, swimlanes by channel/goal) | 5b–7 |
| F13 | **Journeys and programs** | Canvas (F5); version history with live-version diff; A/B test at any step; goal and exit events; frequency rules per program; re-entry analytics; simulation over a historical window ("what would have happened last month") | 7 |
| F14 | **Offers** | Code pools import/export; stacking rules; per-channel exclusivity; budget caps on discount spend; redemption fraud signals (shared code abuse); offer calendar | 7 |
| F15 | **Audiences** | Query editor (F4); lookalikes from a seed audience; predictive audiences (likely to buy/churn in N days) with thresholds; audience sync to ad platforms (when connected); size over time; composition charts (region, value, channel reachability, consent); export with field picker; audience comparison | 6–7 |
| F16 | **Customer view** | Full event stream with search; per-message exact version received; merge/split identities; manual consent edits with proof; notes; GDPR export/erase from the profile | 6–7 |
| F17 | **Content** | Studio (F1); content calendar by channel; content sets and campaigns' content kits; dynamic product feeds and recommendations blocks; snippet library; rich text with tables, lists, emoji policy per brand (off by default); global find & replace across blocks with preview | 5b–7 |
| F18 | **Brand** | Multiple brands/sub-brands per workspace; tone presets per audience; claims evidence uploads; legal approval records; brand compliance report over time | 7 |
| F19 | **Assets** | Folders and collections; usage map (where each image is used); bulk upload and tagging; version replace that updates every use; rights alerts | 7 |
| F20 | **Results** | Report builder (F2), dashboards (F3); attribution model comparison side by side; cohort and retention builder; funnel builder from events; anomaly rules and alerts; experiment library with power calculator; drill-down to people (D11); data freshness and lineage per number | 6 |
| F21 | **Agents** | Custom instructions and rules (F6); per-agent performance and cost reports; replay a decision with today's rules; sandbox mode (agent proposes only, scored against what happened); schedules and quiet periods per agent; Claude model choice per agent and spend cap | 7 |
| F22 | **Settings and admin** | SSO/SAML-ready people model, custom roles with permission matrix, IP allowlist (server), data retention policies, workspace export/import, audit log export and webhook stream, multiple workspaces management, billing and usage limits | 7 |
| F23 | **Connections and data** | Field mapping editor per connector; sync schedules; backfill; error queue with retry; webhook inspector (last payloads); custom events/attributes (F7); CSV import templates and saved mappings | 6–7 |
| F24 | **Search and navigation** | Command actions (D13); recent items; favourites; deep links to any state (filters, tabs, selections); keyboard navigation everywhere | 7 |
| F25 | **Help** | Contextual help per screen, glossary (D16), guided walkthroughs per role, "ask the agent how to…" | 7 |
| F26 | **Mobile** | Full approvals, goal status, steering and previews on phone; push notifications for decisions (when installed as an app) | 7 |

Build order: Phase 5 (base content lanes, running) → **Phase 5b: content studio (F1)** → Phase 6 measurement with **F2/F3** → Phase 7
usability, collaboration and power tools (D13–D18, F4–F7).

## Research-backed requirements (Nov 28)
Five research reports set the bar for each area (docs/research/*.md) and the cross-app UX standard (docs/UX-STANDARD.md).
Every phase spec from here on lists the "must" requirements from the matching report and its acceptance checks. The most
important, by phase:
- **Phase 5 / 5b (content):** inline lint with one-click fixes; agent edits as block-level diffs accepted per change; brand score
  always with line reasons and a rewrite; where-used for modules and assets with update-all or detach; approvals anchored to a
  version with block comments and "changed since you looked"; fallbacks required for every merge field; visual/code round-trip
  never loses work.
- **Phase 6 (measurement):** one governed metric dictionary used by reports, dashboards, agents and natural-language answers;
  report builder with live preview and a plain-sentence title; "build me a report" shows its reading as editable chips;
  drill any point to people and save as audience; experiments with a plain power calculator, SRM check and no winner when
  under-powered; as-of time and lineage on every number; attribution models side by side with the spread as the headline;
  digests that skip unchanged weeks.
- **Phase 6–7 (lifecycle and audiences):** one entry panel per program; one cap-and-priority model with visible "skipped (cap)"
  events; journey publish guard; audience builder with live count, sample people and a round-trip query view; consent ledger
  and preference centre with one-click unsubscribe; deliverability health page; predictive/lookalike audiences shown honestly;
  sync log.
- **Phase 6–7 (campaigns and planning):** unified calendar with an undated planned lane; channel × month budget grid with pacing
  and agent-explained reallocation; plain-language offer builder with stacking and caps; controlled UTM vocabulary with a link
  audit; generated launch checklist with waive-with-reason; anchored comments; notification inbox with done/snooze.
- **Phase 7 (platform):** decision-card standard everywhere; per-action autonomy dial; undo-first for low-risk work; escalate
  instead of guess; policy matrix with "can they?" preview; audit log naming agents with diffs; connection health and schema
  drift handling; palette that runs actions; WCAG 2.2 AA gate and two-tap phone approvals; scoped API keys and a webhook log.

## Agents v2 (decided Nov 29)
The agents are redesigned as a role-based team of 11 that maps to a marketing team (docs/AGENTS-V2.md): Lead, Campaign Planner,
Lifecycle Manager (new; absorbs Fatigue Guard and Send-Time Tuner as skills), Audience Strategist, Copy Drafter, Designer
(new), Brand & Compliance Reviewer (new), Experiment Lead, Budget Pacer, Insight Analyst, Data & Deliverability Steward (new).
Each owns an area with standing duties, accepts tasks from anywhere ("Ask an agent"), reviews the others' work where a human
team would, learns your preferences, and has a scorecard. Built next, after Phase 7 wave 1 and before Phase 7 wave 2.

## How we will build it
Same harness as before: the lead prototypes each new surface on real state and looks at it first; Sonnet workers
build lanes with strict file ownership; every phase ends with e2e, smoke (identical twice), missions, metrics,
content, affinity, agent-eval and a live check with screenshots.

| Phase | Lanes (parallel) | Size |
|---|---|---|
| 0 Trust fixes | metrics/analytics · home/goals · campaigns/content copy | S |
| 1 Intake and control | planner/brief-back · autonomy policy + stop · decision reversibility | M |
| 2 Foundation | settings shell + setup interview · connections/data/events · people/audit · compliance/sending/preferences | L |
| 3 Lifecycle | programs + coverage map · journey editor · caps/quiet hours/segmentation | L |
| 4 Plan and campaigns | Plan + budget allocation · offers/codes · landing pages/links/channels · readiness/forecast/rollout/review · device previews · D1–D6 (4b) | L |
| 5 Content | create + assets · brand book + scoring · review workflow + versions · templates/personalisation/locales · D7–D10 | L |
| 5b Content studio | canvas + layers + tokens · code mode (HTML/CSS/JS, sandboxed) · email-safe lint/inlining · agent edits as diffs | L |
| 6 Measurement | experiments · report builder + dashboards (F2–F3) + CMO brief · why-did-this-move + cohorts + data health · D11–D12 | L |
| 7 Usability, collaboration, power tools | command actions + shortcuts · bulk · comments · checklist, glossary, notifications, accessibility · query editor, journey canvas, custom agents, webhooks/API/data model (F4–F7) | L |

Every new world object (offer, program, event, connection, consent record, experiment, report) is a logged catalog
action with deterministic replay, read through `MC.metrics`/selectors, and visible through `MC.ui.Xref` links.

## Phase 8: deep and wide (decided Nov 29)
User direction: "this app still lacks a lot of depth and there's some bizarre UX choices… the content design tool is email only,
landing pages are awkwardly their own nav sub menu, and there's no forms functionality… best in breed content design tools,
including landing pages functionality from Framer and forms functionality from Jotform with integration patterns for forms from
Marketo and HubSpot as our golden rule. Apply similar logic across the entire app. We're also missing a data management section
and agent(s) to allow for the construction and management of a data model(s), connecting to applicable external sources."
Research: docs/research/sites-and-design.md, forms.md, data-management.md, channels-lifecycle-refresh.md,
platform-analytics-agents-refresh.md; audit: docs/AUDIT-UX.md.
Decisions (Nov 29, user picked the recommended option on each):
1. Navigation: Content becomes one hub (Library of every type, one all-channel Design studio, a New type picker; landing pages
   and sites and forms are Library types, not tabs); a new **Data** rail item (Model, Sources, Identity, Quality, Destinations,
   Governance); Connections and Data leave Settings. See PRODUCT.md section 2.
2. Consolidation: Plan becomes Goals → Budget and scenarios (rail loses Plan); one calendar in Campaigns with key dates, holds and
   goal deadlines as layers; one Approvals area (Home and Agents link to it, one count); Experiments set up in Campaigns, read in
   Results; autonomy settings live once in Agents.
3. Results leads with incremental (holdout-measured, with range); credited sits beside it, labelled.
4. Ship Phase 7 wave 2 first, then Phase 8.
New agent: **Data Architect** (builds and evolves the data model, infers schema from sources, proposes mappings, explains
lineage), working with the Data & Deliverability Steward (health, freshness, consent).
