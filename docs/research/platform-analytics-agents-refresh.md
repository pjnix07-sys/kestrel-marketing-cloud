# Research refresh: Home, Goals, Agents, Results, Customer, Settings, Help, Search, Mobile (Nov 29)

Purpose: the user says the app "still lacks a lot of depth and has bizarre UX choices". This file extends docs/research/analytics-reporting.md
and docs/research/platform-ux.md (the baseline; not repeated here) with new best-in-breed evidence, an audit of what the live app
shows today, and requirements with MUST/SHOULD and an observable acceptance check (AC). Binding context: CLAUDE.md, docs/PRODUCT.md,
docs/AGENTS-V2.md, docs/UX-STANDARD.md (rule numbers below are UX-STANDARD rows, R1 to R15).

Evidence key: **[S]** a page I fetched and read this pass; **[Q]** from search-result snippets only (re-verify before quoting
externally); **[K]** general product knowledge, not fetched; **[A]** observed in our app this pass (local build served from the repo,
Playwright at 1280x800 and 390x780, sample workspace "Fernway Outfitters", as of Sun Nov 29). Vendor pages are marketing; treat
numbers as indicative. Behaviours only; no look, names or assets to be copied.

## 0. Top findings (read this first)

1. **Home does not pass the ten-second test.** Its headline fuses three facts ("$55.2k from your goals so far · 17 waiting: 1 decision,
   15 suggestions, 1 review") and the page then lists the same queue four times (header, "Waiting on you", "What the team did and
   needs from you", rail badge). [A]
2. **The approval queue is a dump, not a decision surface.** 15 of 17 items are "suggestions", all peers of the one real decision;
   the filter lists legacy agent names (Fatigue Guard, Segment Scout, Variant Optimizer, "lifecycle") that no longer exist as roles,
   plus a person (Priya Raman). Best-in-breed agent products separate "needs your answer" from "review output" and batch the rest
   (Relevance AI Approvals / Escalated / Errors tabs, bulk approve [Q]). [A]
3. **Agents are shown as a roster, not as a workforce with sessions.** Coding-agent products make one unit of delegated work
   inspectable (session log with actions and tools, side-chat that does not interrupt, take-over) [S]; ours shows 5 duplicate
   hand-off lines ("The copy promises a free gift but the offer is no offer", three times) and status words ("Watching"). [A]
4. **Results has no governed layer a marketer can see and no experiment decision record.** Statsig/Optimizely make early peeking safe
   (sequential testing), correct for many metrics (Benjamini-Hochberg), show an exposure/SRM check and an explicit end-of-experiment
   decision (ship, conclude, abandon) [S]. Ours has the readout pieces but no decision log, no "what we learned" library.
5. **Results Overview headlines "credited" revenue and puts the truth (holdout lift -16%, too close to call) in small grey text.** The
   product's strongest honesty feature is the least visible. [A]
6. **The customer page is a log with a consent panel, not a profile.** Competitors lead with identity, properties, segments/audiences
   and journeys they are in, predictions (churn, next order, CLV), and notes (HubSpot record cards, Intercom sidebar, Klaviyo predictive
   fields) [S][Q]. Ours opens with "Browsed products" x5; no audiences, no journeys, no predicted value, no merge/identity view. [A]
7. **Search/palette is good on paper (recents, pins, "Give to the Planner") but invisible**: the rail Search icon has no label until
   hover, the palette is not mentioned on Home, and objects cannot be acted on from results ([K] Linear/Figma lead with verbs).
8. **Settings is a flat list of 16 items** ("Autonomy and approvals", "Audit log", "Compliance and sending", "Developers"...) with
   Agents > Guardrails duplicating Settings > Agents and safety. Admin IA best practice groups by who/what/how-safe. [A][K]
9. **Mobile Results tab bar clips** ("Experiments", "Explore" cut at 390 px) and Approvals leads with an 8-control filter wall before the
   first decision. Phone must be decision-first (UX-STANDARD R10). [A]
10. **Memorable and unmistakably agentic is within reach**: a single "Agent session" object (plan, actions, evidence, questions, undo)
    reused on Home, Goals, Approvals, Customer and Results would make every number and card answer "who did this and why" (section 3).

---

## 1. Home

### 1.1 What best in breed does that we do not
- **One state-of-the-world line plus a ranked "needs you" list, not a digest of counts.** Linear keeps delegated work in the user's own
  views ("My issues") with the agent shown as delegate, and filters/Insights by Delegate to measure agent workload [S
  https://linear.app/docs/agents-in-linear]. Home should answer "what did agents do for me since I left" as a list of finished
  *outcomes* with Undo, not counts of tasks.
- **Live status plus real outcomes per agent in one hub**, with "activate or configure in one click" [S https://www.hubspot.com/agent-hub].
  Salesforce's observability layer adds alerts when an agent misbehaves and recommended improvements [Q
  https://www.salesforce.com/blog/command-center/].
- **Home that reflects goal progress against a plan line with a forecast range** (ours has this; keep it).
- **Pay-per-outcome framing** (HubSpot prices customer agent by resolution, prospecting agent by lead [Q
  https://www.hubspot.com/agent-hub]): the market is moving to "what did the agents deliver", which is our Goals thesis. Home should
  show *delivered* (credited and incremental) not just activity.
- **"Since you were last here"** (we have the digest in js/core/home-layout.js) matches how Notion/Linear inboxes work [K], but ours is
  buried below banner + hero.

### 1.2 Bizarre or awkward in ours (screen, change) [A]
| # | Screen / element | Problem | Change |
|---|---|---|---|
| H1 | Page header: "Home" label then the 40 px headline "$55.2k from your goals so far · 17 waiting: 1 decision, 15 suggestions, 1 review" | Two unrelated facts joined by a dot; a number soup, not a sentence (R1, R12). | Headline = one sentence about the goals ("Your win-back goal is behind pace; one decision gets it back on track."); queue and revenue move to their own labelled blocks. |
| H2 | "Getting started: 4 of 5 done" banner above the page title | Onboarding outranks the product; pushes Home down; "Hide" and "See the steps" compete with the page's primary action. | Move to a one-line row under the hero or into Help once 3 of 5 done; never above the title. |
| H3 | Queue shown four times: header counts, "Waiting on you (17)", "What the team did and needs from you" ("Needs you: Lifecycle Manager has 4 suggestions" x5), rail badge | Same facts repeated; the team block says "has not changed anything in the last day" while "Recent agent work" below lists work from 5 days ago. | One queue (the right column). "What the team did" lists finished outcomes only, with time window stated ("in the last 24 hours: nothing; last change 5 days ago"). |
| H4 | Right column leads with a 3-agent hand-off card and shows 15 low-risk suggestions as full cards | The one real decision is not distinguished from 15 suggestions. | Rank: decisions (blocking a goal) first, one card each; suggestions collapse into one "15 suggestions from 4 agents" row with bulk Approve low-risk. |
| H5 | Goals block: first goal says "Needs your decision" in red *and* "Behind" in red | Two statuses for one object (R5). | One word + reason: "Behind pace: needs your decision on the end date". |
| H6 | Phone (390 px) Home shows the first decision card full-height before any goal | Fine for approvals, but the user never sees goal state without scrolling past 4+ cards. | Phone order: hero sentence, goal progress strip (1 line each), then top decision, then "N more". |
| H7 | Revenue chart y-axis runs to $250k against daily values near $5k; "Monthly plan $222k" is a line | Scale driven by the plan line, flattening the actual series (cumulative vs daily unclear). | State "cumulative" in the title; hover shows daily; consider daily bars + cumulative line; see dataviz skill form rules. |
| H8 | Customisable Home exists (js/core/home-layout.js: role layouts, pins) but is not discoverable on the page | Depth is hidden. | "Arrange Home" in the page overflow; role layouts named in Details. |

### 1.3 Requirements
| ID | Req | AC |
|---|---|---|
| HOME-1 (MUST) | Home headline is a single plain sentence about goal state (R1, R12); queue and revenue are separate labelled blocks. | A cold viewer (ten-second test) names the goal state and the next decision from the first screen; header contains no "·" joined facts (copy lint). |
| HOME-2 (MUST) | One queue on the page. Decisions that block a goal are ranked above suggestions; suggestions group per agent with bulk action for low-risk, reversible items. | e2e: with 1 decision + 15 suggestions, Home shows 1 decision card and 1 grouped row; the same item never renders twice. |
| HOME-3 (MUST) | "What the team did" lists finished outcomes with an as-of window and Undo state; empty state states the last change time. | When no agent action in 24 h, text includes the time of the most recent one and links to it. |
| HOME-4 (MUST) | One status word + reason per goal everywhere (R5). | Home, Goals, Results show identical status text for a goal (extends cross-page consistency test). |
| HOME-5 (SHOULD) | Onboarding checklist never renders above the page title; it collapses to one line after 3 of 5 and hides when done. | e2e at 1280 and 390: title is the first heading in `main`. |
| HOME-6 (SHOULD) | Phone Home order: sentence, goal strip, top decision, "N more". | 390x740 screenshot shows at least one goal's progress and the top decision above the fold (extends R10). |
| HOME-7 (SHOULD) | Home shows *incremental* alongside *credited* revenue when a holdout exists (links to Results). | Hover/focus on the revenue number shows both and the holdout read; numbers match Results. |

Owner: **Insight Analyst** writes the sentence and the "since you were last here" outcomes (it already owns briefs); **Planner** ranks
the queue. Lead session owns layout.

---

## 2. Goals (agentic outcomes)

### 2.1 What best in breed does that we do not
- **Delegation as a first-class verb with clear ownership.** In Linear, assigning an issue to an agent *delegates* it; the human stays
  accountable and the agent appears in assignee menus with its own activity page; agents are not billable seats and cannot do admin
  [S https://linear.app/docs/agents-in-linear]. Our Goals have an implicit owner (Planner) but no "delegated to / accountable" pair.
- **Typed agent activity.** Linear's Agent Interaction Guidelines restrict an agent session to five activity types (thought, action,
  elicitation, response, error) with the elicitation able to render a `select` list or an `auth` prompt; best practice is to acknowledge
  immediately with a thought [Q https://linear.app/developers/agent-interaction, https://linear.app/developers/agent-signals,
  https://linear.app/developers/agent-best-practices]. Our Activity log is facts only (good) but not typed; questions are separate
  cards.
- **One output artefact per task that humans already know how to review.** Copilot coding agent opens a pull request per task and
  gates on rulesets; without write access the session is read-only; session logs show work and tools [S
  https://docs.github.com/en/copilot/concepts/agents/coding-agent/about-coding-agent]. For us the artefact is a campaign/audience/
  content diff or a "plan + what changed" card; the equivalent of "request changes" must exist.
- **Plan visible, work inspectable by step.** Devin's Progress tab lets you click any step to see shell, edits and browser in one view;
  side chats let you ask questions without interrupting; you can stop and take over [S
  https://docs.devin.ai/work-with-devin/devin-session-tools]. Our plan board lists steps ("done", "needs your decision",
  "queued") but a step does not open to its evidence.
- **Pre-flight testing of an agent's behaviour.** Intercom's Fin flow is Train, Test (simulated conversations), Deploy, Analyze;
  Optimize suggestions are grouped by the gap that stopped resolution and generated weekly [Q
  https://www.intercom.com/help/en/articles/12554470-optimize-fin-instantly-with-the-help-of-ai]. A goal could be "dry-run" against
  history: "what would the plan have done last month".
- **Hard limits and usage reminders** (Fin usage reminders and hard caps on resolutions [S
  https://www.intercom.com/help/en/articles/8205718-fin-ai-agent-explained]; Lindy's per-action "Ask for confirmation" toggle [Q
  https://docs.lindy.ai/testing/human-in-the-loop]) matches our authority text; keep it but make limits editable inline.

### 2.2 Bizarre or awkward in ours [A]
| # | Where | Problem | Change |
|---|---|---|---|
| G1 | Goal page header block: Forecast / Deadline / Limits / Target as 4 label-value pairs, then Campaign / Audience / Messages links | Reads like a form; the goal's *story* (what we are doing, what changed, what is blocked) is a scroll away. | Lead with a 3-line story: "Doing: win-back wave 1 to 671 people. Result so far: 62 of 400. Blocked: end date." Put facts in Details. |
| G2 | "Agents may, without asking: send approved messages. They ask first about ..." + Edit | Authority is stated as prose; no scope you can test. | Authority as 4 rows (send, spend, new copy, new audience) with level (observe/propose/act-then-notify/act) per R4; "Edit" opens the dial. |
| G3 | Plan list shows agent names as column headers (Planner, Audience Strategist, ...) with steps below; "Run the win-back through Dec 14: needs your decision" | Who does what is separated from what; hand-offs invisible. | Plan as swimlane or list with agent mark on each step and an arrow when a step is waiting on another agent. |
| G4 | Goals list (#missions) is one live goal and a "Finished and stopped" group with a goal that Missed; no way to compare goals or see a learnings summary | Finished goals do not produce a post-mortem; no "what we learned, what to do next time". | Finished goal opens with a Review: result, what drove it (credited vs incremental), what to carry to the next goal. |
| G5 | "Goal" vocabulary vs `#missions` route and "mission" in code and docs | Visible copy is clean, but hashes/IDs still say missions; share links leak the old word (UX R12 spirit). | Alias `#goals`; keep `#missions` as redirect. |
| G6 | "Review decision" CTA vs "Extend to Dec 14" button on the card | Two primary buttons route to the same decision (R1). | One primary: the decision itself; scroll anchor is unnecessary. |

### 2.3 Requirements
| ID | Req | AC |
|---|---|---|
| GOAL-1 (MUST) | Each goal page opens with a 3-line story (doing / result / blocked) generated from state, then the decision, then plan; facts (deadline, limits, target) live in Details. | Cold reader passes the ten-second test on the Win-back goal; Details collapsed by default (R1). |
| GOAL-2 (MUST) | Every plan step opens an evidence panel: inputs, what the agent looked at, output object link, who reviewed it, undo state. | Click a "done" step: panel shows at least inputs, output link and reviewer; keyboard reachable. |
| GOAL-3 (MUST) | Activity entries carry a type (did / asked / found / hit a problem) and an actor; an "asked" entry is the question card with Select options and the recommended default marked. | Activity filter by type returns only that type; every ask has a recommended option. |
| GOAL-4 (MUST) | A completed goal produces a Review card: target vs result with range, credited vs incremental, top 3 drivers, one proposed next goal. | Finish the sample "Black Friday Early Access" goal: Review shows $38.9k vs $48k and the -16% holdout read. |
| GOAL-5 (SHOULD) | "Dry-run on last 30 days" for a new goal: show what the plan would have done and expected range before approving. | New-goal drawer has a preview state; e2e covers it (R3). |
| GOAL-6 (SHOULD) | Accountability pair on a goal: "You are accountable; Planner is working on it", with a visible hand-over ("take the controls") that pauses agent steps. | Take controls pauses queued steps; replay hash identical (R14, R15). |
| GOAL-7 (SHOULD) | `#goals` route alias and share-link copy contains no "mission". | Link copied from a goal contains `goals`; e2e FORBIDDEN list includes `mission` in URLs of copy actions. |

Owner: **Planner** (stories, reviews, dry-run); **Campaign Manager** and the executing agent attach evidence to each step; **Brand &
Compliance Reviewer** appears as reviewer on any step that sends.

---

## 3. Agents / team (and the cross-cutting "agent session")

### 3.1 What best in breed does that we do not
- **A Tasks surface with Approvals, Escalated and Errors as separate lists, with bulk approve/reject** [Q
  https://relevanceai.com/docs/build/agents/give-your-agent-tasks/tasks-page]. Ours: one "Approvals" list with 8 filters; "Errors" is not
  a state.
- **Per-agent live status and outcomes in one place** (HubSpot Agent Hub [S]); **session trace** (every input, response, reasoning step,
  LLM call, guardrail check) with latency and quality score, plus alerts [Q https://www.salesforce.com/blog/command-center/]. Ours has
  "Run history" but not a trace per decision.
- **Review-before-send as a ramp**: start with a share of conversations, limit hours, or review before sending [Q
  https://www.hubspot.com/products/artificial-intelligence/breeze-ai-agents]. Ours: autonomy levels, not a *ramp* ("10% of sends reviewed
  this week, 100% next week if reversion stays low").
- **Agent can be asked questions without disturbing its work** (Devin side chat, read-only [S]); ours has "Ask an agent" that
  creates a request. Add a read-only "Why?" that never changes state.
- **Take-over** (Devin: stop, open the IDE and terminal, resume [S]; Copilot sessions movable between web, mobile and local [S]).
- **Agents as members with scoped permissions** that admins review under one settings page (Linear AI & Agents [S]). Ours: Guardrails
  tab plus Settings > Agents and safety (duplicated).
- **Pre-deployment tests at volume** (Agentforce Testing Center, separate from production observability [Q]); our repo has
  tools/agent-eval but the user cannot see it. A marketer-facing "Does this agent behave?" card with recent test cases would be
  distinctive.
- **Honest outcomes**: pricing per resolution/lead (HubSpot [Q]) forces a clear definition of "success". Our scorecards (accepted,
  undone, realised impact with ranges) are ahead; surface them on the card, not behind "Work, results, your instructions and what it
  has learned".

### 3.2 Bizarre or awkward in ours [A]
| # | Where | Problem | Change |
|---|---|---|---|
| A1 | Agents header has 6 tabs: Team, Each agent, Activity, Approvals (15), Guardrails, Run history | "Approvals" is also a rail item; "Team" vs "Each agent" is a distinction nobody asked for; 6 tabs for a "dead simple" page (R1). | Tabs: **Team** (board), **Work** (activity + run history), **Rules** (guardrails + autonomy). Approvals only in the rail. |
| A2 | Hand-offs list repeats identical lines (same "Brand & Compliance Reviewer -> Designer: The copy promises a free gift but the offer is no offer" x3 in 4 days) | Looks like a bug or a loop; shows no outcome. | Collapse identical hand-offs ("sent 3 times; unresolved; waiting on Designer since Nov 25") and show the resolution. |
| A3 | Weekly brief bullets are counts ("5 hand-offs between agents", "19 things were waiting on you when this was written") while the page says 17 | Counts without meaning; mismatched numbers. | Brief = 3 outcomes + 1 problem + 1 ask, each linking to evidence; "as of" time on the page. |
| A4 | Agent cards show status words "Needs you", "Watching" in a corner | "Watching" is not a status a marketer acts on. | Status vocabulary: Working on X / Waiting on you / Waiting on <agent> / Idle (nothing due) / Paused. |
| A5 | Approvals filters list "Fatigue Guard", "Segment Scout", "Variant Optimizer", lowercase "lifecycle", and a human "Priya Raman" under "Any from" | Old role names conflict with the 11-role roster (docs/AGENTS-V2.md); a human appears as an agent; one entry is lowercase. | Source list = roster names only + "You and teammates". Lint: every actor id resolves to a roster display name. |
| A6 | Planner shown as a card with "Owns Goals, The quarter" and "Authority: Reads and recommends. Acts on nothing alone." while its duty "Needs you" | Contradiction: the lead agent that "plans" acts on nothing; unclear what a standing duty's "On track" means. | Each duty shows: last run time, what it produced, next due; "On track" replaced by a measured state. |
| A7 | No view of agent *cost and capacity* (runs, Claude calls, backlog) | Marketers cannot tell if the team is saturated. | Per agent: queue length, median time to finish, runs this week (Usage in Settings can link here). |

### 3.3 Requirements
| ID | Req | AC |
|---|---|---|
| AGT-1 (MUST) | One **Agent session** object everywhere: id, agent, goal/object, plan steps, typed activity (thought-like note, action, question, result, error), evidence links, output diff, undo state, reviewer. Same component on Goal, Approvals row, Customer "Agents" tab, Results "why". | Open a session from three different pages; it renders identically; the session id is in the URL and survives reload (R13). |
| AGT-2 (MUST) | Agents page tabs reduced to Team / Work / Rules; Approvals not repeated as a tab. | e2e counts tabs = 3 on the Agents route; rail Approvals still reaches the queue. |
| AGT-3 (MUST) | Status vocabulary: Working on, Waiting on you, Waiting on <agent>, Idle, Paused, with reason; used by rail tooltips, Team, Goals, Home. | Consistency test finds no other status words for agents; "Watching" absent. |
| AGT-4 (MUST) | Repeated identical hand-offs collapse with a count and a resolution state; unresolved ones show age. | Seed the reviewer->designer repeat: UI shows one row "3 times, unresolved since Nov 25". |
| AGT-5 (MUST) | Approvals source filter and every actor label resolve to the roster; human actors are labelled "You" or the person's name in a separate group. | Lint over fixture: no actor outside roster/people; no lowercase agent names. |
| AGT-6 (SHOULD) | **Review ramp** per action class: "Review 100% / 50% / 10% / spot-check weekly"; the ramp moves down only while reversion stays under a threshold the user sets, and says so. | Deterministic on replay; ramp change is a logged action (R14); reversion above threshold raises it back with a decision card. |
| AGT-7 (SHOULD) | **Read-only "Why?"** on any agent output that answers from the session evidence without changing state or creating a request. | "Why?" produces an answer and no new proposal in the audit log. |
| AGT-8 (SHOULD) | **Take the controls**: pausing an agent's step on an object hands the object to the user with the agent's draft attached; resuming re-plans. | Pause then edit then Resume: agent's next step cites the user's edit (preference memory). |
| AGT-9 (SHOULD) | Agent scorecard on the card itself: accepted, undone, impact range, median time to finish, backlog; reversion over 5% raises a suggestion to lower autonomy (platform-ux rec 4). | Seeded scenario shows the suggestion; all numbers drill to rows (R6). |
| AGT-10 (COULD) | "Does this agent behave?" card: last evaluation run from tools/agent-eval with pass/fail by case, visible in Rules. | Card shows case count, failures and date; failing case links to its transcript. |
| AGT-11 (COULD) | Weekly brief is outcome-first and omits empty sections (analytics-reporting rec 9). | Week with no changes produces a 1-line brief "nothing changed; last change Nov 24". |

Owner: **Planner** (arbitration, brief), **Insight Analyst** (scorecards), **Data & Deliverability Steward** (error state, stale data
blocks), **Brand & Compliance Reviewer** (review ramp for copy). Lead session owns the Agent session component.

---

## 4. Results (reports, dashboards, experiments, attribution, explore)

### 4.1 What best in breed does that we do not (new beyond analytics-reporting.md)
**Experiments**
- **Peeking is made safe, and the UI states which method is on.** Statsig: sequential testing "only available with a set target
  duration", SPRT for continuous peeking, confidence level choices 80% to 99%, CUPED on scorecard metrics, Bonferroni and
  Benjamini-Hochberg set in Advanced Settings, first-24-hours view has no intervals "do not make decisions" [S
  https://docs.statsig.com/experiments/interpreting-results/read-results]. Optimizely: intervals widen for the number of looks, then
  narrow; always-valid p-values; false discovery rate control across primary, secondary and monitoring metrics with the primary
  treated separately; FDR "not maintained" when you segment [Q https://certification.optimizely.com/concepts/experimentation/stats-engine-deep-dive/,
  https://support.optimizely.com/hc/en-us/articles/4410283967245].
- **A defined lifecycle with a quality score.** Statsig: hypothesis, power analysis first (its output sets target duration), launch checks
  incl. a quality score that flags thin hypotheses, monitor (events arrive, unit ids match, exposures balanced, no crossover), decide
  (ship a group, stop assignments, conclude or defer, abandon, reset) [S https://docs.statsig.com/experiments/process-overview].
- **Charts that explain the result over time**: cumulative exposure, performance by variant, mean over time (to see novelty and
  seasonality), confidence interval over time showing when it became significant [S
  https://amplitude.com/docs/analytics/charts/experiment-results]. Ours: interval bars per arm, no time view.
- **Segment cuts labelled with their statistical cost** (Optimizely: FDR not maintained; Statsig: exploratory segments via explore) [S][Q].

**Reports, dashboards, explore**
- **A chat agent embedded on every page that edits charts and dashboards, finds existing work before creating duplicates, links every
  claim to its data, and warns it can misread ambiguous questions**; admins monitor all use on an AI Controls page; also answers in Slack
  and Teams [Q https://amplitude.com/docs/amplitude-ai/global-agent-overview]. Ours: "Build me a report" is specified in
  analytics-reporting.md rec 3 but there is no page-level agent that edits a dashboard in place.
- **Scheduled runs of a published artifact** (Hex: schedules hourly to monthly, always run the *published* version with default input
  values, can notify) [Q https://learn.hex.tech/docs/share-insights/scheduled-runs]. Gives a precedent for our digests: a schedule
  runs the saved view, not a draft; state that inputs are defaults.
- **Governed metrics in the BI layer** (Looker's semantic layer defines metrics once in LookML above the warehouse; Looker Studio
  can connect to an Explore as a source) [Q https://cloud.google.com/looker]. Our dictionary (js/core/dictionary.js) exists but its
  definition is not shown on charts.
- **Replay a user's session from the user profile** (Mixpanel "View Replays" on the profile page) [S
  https://docs.mixpanel.com/docs/session-replay]: analytics-to-person drill. We have analytics -> people for funnels; add the reverse
  link on the customer page ("which reports include this person").
- **Dashboards as shareable "boards" with text cards and filters** [K]: a dashboard is a story (text + charts), not only tiles.

### 4.2 Bizarre or awkward in ours [A]
| # | Where | Problem | Change |
|---|---|---|---|
| R1 | Overview hero: "$55.2k credited to your goals so far" in 64 px; the holdout truth ("Black Friday ... -16% ... too close to call") in 11 px grey beside it | Headlines the flattering attributed number; the honest one is hidden. | Hero shows "credited $55.2k, proven added $X (range)" or "not yet provable"; the holdout note becomes the second line at body size. |
| R2 | Overview opens with a goal block, then revenue, then channels: "Email returns 103.6x on $330 of spend" | A 103.6x return on $330 will look like a bug to an expert; no context (organic/CRM attribution on tiny spend). | Mark channels with spend below a threshold as "not comparable"; lead with the comparable ones; show spend share. |
| R3 | Tabs: Overview, Reports, Dashboards, Experiments, Explore (plus a second "Advanced analysis" tab row inside Overview per code) | Two tab rows; "Explore" holds Funnels, Cohorts, Alerts, Why did it move? (a third tab row). | One level of navigation: Overview, Reports (incl. dashboards as a view toggle), Experiments, Explore; sub-tabs become a left list on desktop. |
| R4 | Range control "Last 14 days / 30 days / 60 days / All history" plus "More filters" (collapsed) | No custom range, no compare-to, no filter chips visible; each tab has its own different range options (Explore: 14/30/60; Reports: richer list). | One global range + compare + filter chip row (Amplitude/Mixpanel pattern [K]), shared across tabs and deep-linked. |
| R5 | Phone: tab row overflows ("Experiments", "Explore" clipped) | Hidden content; no scroll cue. | Scrollable with edge fade and `aria-label`, or a select-style switcher under 480 px. |
| R6 | Explore tab "Alerts": sensitivity select + "Most alerts a week" select | Backtest preview is specified in research but not visible in the UI on first read. | Show "would have fired N times in the last 30 days" beside the sensitivity (analytics-reporting rec 8); AC below. |
| R7 | Reports builder uses a sentence/chip reading (good) but "Show / Break down / Only / Period / Compare" chips and the selects are two parallel representations | Duplicate controls. | Chips are the controls (click to edit), not a summary above a form. |
| R8 | No visible definition of "credited", "incremental", "return on spend" on charts | R6 needs source and definition on every number. | Info popover on every metric name: definition, formula, source, as-of, dictionary link. |

### 4.3 Requirements
| ID | Req | AC |
|---|---|---|
| RES-1 (MUST) | Overview hero leads with the honest figure: credited and, where a holdout exists, proven incremental with its range; unproven states say so in body-size text. | With the sample workspace, hero text contains the holdout range; unit test: if interval spans 0 the word "provable" appears. |
| RES-2 (MUST) | Every metric label opens a definition card (name, plain sentence, formula, source, as-of, dictionary link); changed definitions are flagged on dependent reports. | Hover/focus on "Return on spend" shows card in < 100 ms; editing the definition in Settings marks dependent reports "definition changed". |
| RES-3 (MUST) | One range / compare / filter chip row shared by Overview, Reports, Explore and deep-linked; custom dates supported. | Change range on Overview, switch to Explore: same range, same URL params; reload restores (R13). |
| RES-4 (MUST) | Experiment record has stages (Hypothesis, Power, Launch checks, Monitor, Decide) and an end state (ship a variant, conclude, defer, abandon) with a one-sentence decision and a reason saved to a **Learnings** list. | Complete a test: Learnings lists it with decision, effect interval, n; searchable from the palette. |
| RES-5 (MUST) | Experiment readout states the method in plain words ("safe to check any time" vs "check at the planned end date") and cannot show a winner before the planned sample or sequential bound is met; first-day view has no winner language. | Injected under-powered test shows "not enough data" with days remaining; SRM injected on day 1 raises a flag. |
| RES-6 (MUST) | Segment cuts in experiments are labelled "exploratory: more cuts means more false alarms" and show the number of cuts made. | Open 5 segment cuts: label shows "5 cuts looked at". |
| RES-7 (SHOULD) | Experiment time views: cumulative exposure, interval over time, mean over time per variant, with table view (dataviz skill). | Chart shows lines per variant with hover and "View as table"; exposures chart flags uneven split. |
| RES-8 (SHOULD) | A page-level agent ("Ask Insight Analyst") that edits the current report or dashboard (change range, add filter, move/rename tile), finds an existing report before creating a duplicate, and cites every figure with its source. | Ask "move revenue to the top": layout change appears as a diff with Undo; asking for an existing report opens it instead of creating one. |
| RES-9 (SHOULD) | Channel ranking excludes channels under a spend floor from "best" statements and says why. | Email at $330 spend never produces "best"; text names the floor. |
| RES-10 (SHOULD) | Digest schedules run the saved view, state the filter defaults used, and skip empty weeks with a logged reason (Hex precedent [Q]; analytics-reporting rec 9). | Unchanged data sends nothing; the log says "skipped: no change". |
| RES-11 (SHOULD) | Alert rule shows 30-day backtest count beside sensitivity and groups related alerts (analytics-reporting rec 8). | Changing sensitivity changes the count live; two related bursts yield one alert. |
| RES-12 (COULD) | Dashboard text cards (headline + note) so a dashboard can tell a story; the Insight Analyst writes the first draft. | Add a text card; it renders on phone as a section header. |
| RES-13 (COULD) | "Which reports include this person/campaign" reverse lookup from the Customer and Campaign pages. | Customer page lists reports that filter to a segment containing them. |

Owner: **Insight Analyst** (hero, definitions, digests, report-agent), **Experiment Lead** (lifecycle, Learnings, SRM, method text),
**Budget Pacer** (spend floor and incremental ROI view).

---

## 5. Customer view (profile)

### 5.1 What best in breed does that we do not
- **Three-zone record: properties left, timeline centre, associations right, customisable per team, per-user card order** (HubSpot classic
  record; admins set the default per object; newer layout uses Overview/Activities tabs) [Q
  https://knowledge.hubspot.com/object-settings/customize-records].
- **Left rail with Details, events (first seen, last seen, count), segments the person is in, tags, team notes, and partner-app
  panels** (Intercom) [Q https://www.intercom.com/help/en/articles/6988783-get-context-fast-with-user-and-company-profiles]. Event
  rollups (first, last, total) beat a raw list of "Browsed products".
- **Identity as a visible concept**: unified profiles created by match rules, reconciliation rules decide which email shows, unformatted
  values still stored, profiles mutable as rules change (Salesforce Data 360) [Q
  https://trailhead.salesforce.com/content/learn/modules/data-and-identity-in-salesforce-cdp/get-to-know-unified-profiles]. Ours has no
  "this profile is merged from 2 records" view.
- **Predictive fields on the profile**: churn risk, predicted lifetime value, next order date, channel affinity, stored on the profile
  and usable in segments and flows (Klaviyo) [Q https://www.klaviyo.com/solutions/ai/ai-marketing-insights]. Ours has one sentence of
  affinity ("best on SMS, around 7 am").
- **Replay/qualitative context from the person page** (Mixpanel replays) [S].

### 5.2 Bizarre or awkward in ours [A]
| # | Where | Problem | Change |
|---|---|---|---|
| C1 | Header "Mateo A." with "Contact on file, masked" and "customer for 15 months" with "1 order... last 469 days ago" | The first screen cannot say who this is or why they matter; "customer for 15 months" with last order 469 days earlier is confusing. | Header: name, status chip (Lapsed), value (spend, predicted next order), channels reachable, one-line story. |
| C2 | Timeline begins with five "Browsed products" / "Started checkout and left" rows | Low-signal events bury messages and orders. | Group runs ("Browsed products 3 times, Nov 18 to 25"), default filter "Meaningful" (orders, messages, agent actions). |
| C3 | Right column is Consent, Consent record, "What they want to hear" topics (all checkboxes) | Compliance first, relationship last; no audiences, journeys or predicted value. | Right column order: Audiences and journeys they are in (with why), predicted value, then Preferences and Consent as one card with Details. |
| C4 | Agent entry: "Shift 20% of email traffic to 'Trail season runs late...' on Winter Layering Launch" attributed to the person's timeline | A campaign-level optimisation appears as if it happened to them, in bold. | Show as a subdued "campaign changed after they received it" (it is, in detail) and link; do not bold. |
| C5 | No actions: suppress, add to audience, start/exit a journey, export/erase, merge | Customer pages are for action in best tools [K]. | Overflow actions with preview (R3): "Exclude from Holiday Gift Guide", "Add to audience", "Erase". |
| C6 | "Ask an agent" about this person | Not visible on the page. | "Why was Mateo not messaged?" read-only answer (AGT-7) from the skip/cap log already in the timeline. |

### 5.3 Requirements
| ID | Req | AC |
|---|---|---|
| CUST-1 (MUST) | Header answers who/why-it-matters: status chip with reason, spend, predicted next order and value range (when available), reachable channels. | Cold reader states "lapsed hiker, 1 order, SMS only" from the header; every number links to rows (R6). |
| CUST-2 (MUST) | Panel "In these audiences and journeys" with the rule that put them there and the next scheduled message or reason none. | For a person in Lapsed hikers 120d+, panel shows the rule and next send or "suppressed by cap". |
| CUST-3 (MUST) | Timeline groups repeated low-signal events and defaults to meaningful events; filter chips are Everything / Messages / Orders / Agents; search stays. | 5 consecutive browses collapse to one row with count; expand shows all. |
| CUST-4 (MUST) | Preferences and consent are one card below the audiences panel, with Details for the consent record and proof state. | Consent record is collapsed in Simple (R1); changing it is a logged action with Undo. |
| CUST-5 (SHOULD) | Event rollup card: first seen, last seen, count per event type (Intercom pattern). | Counts equal rows in timeline (R6). |
| CUST-6 (SHOULD) | Predictions with intervals (churn risk, next order, value) shown only when n supports it, else "not enough history". | A person with 1 order shows "not enough history"; no uncalibrated percentage (UX-STANDARD decision). |
| CUST-7 (SHOULD) | Actions: add to audience, exclude from campaign, suppress channel, erase, each with a preview and reversibility statement. | Each action previews affected counts and declares reversible/not (R3, R4). |
| CUST-8 (COULD) | Identity card: which source records are merged and which wins per field (Salesforce pattern). | Profile with two merged records lists both and the rule. |
| CUST-9 (COULD) | "Reports and campaigns that include this person." | Reverse lookup lists at least campaigns and audiences. |

Owner: **Audience Strategist** (audiences panel, predictions), **Lifecycle Manager** ("why not messaged", journeys),
**Data & Deliverability Steward** (identity, consent proof).

---

## 6. Settings / admin

### 6.1 What best in breed does that we do not
- **Agents managed as members on one admin page**: installed agents, their scopes and which teams they can access under "AI & Agents";
  agents cannot sign in, reach admin or manage users; not billable seats [S https://linear.app/docs/agents-in-linear]. We split this
  between Settings > Agents and safety, Settings > Autonomy and approvals and Agents > Guardrails.
- **AI controls and usage visibility for admins**: Amplitude admins control Global Agent availability and monitor all user activity on an
  AI Controls page [Q https://amplitude.com/docs/amplitude-ai/global-agent-overview].
- **Per-user vs team vs admin layering**: HubSpot users reorder card layout for themselves while admins set object defaults and
  team views [Q https://knowledge.hubspot.com/object-settings/customize-records]. Ours: one Detail-level toggle; no personal vs
  workspace boundary stated.
- **Usage caps and reminders with hard limits** (Fin [S]); ours has a Usage section but unclear whether it can *stop* anything.
- **Settings IA grouping** (Notion, Linear, Figma settings are split into personal/account, workspace/team, and members/billing) [K];
  not fetched.

### 6.2 Bizarre or awkward in ours [A]
| # | Where | Problem | Change |
|---|---|---|---|
| S1 | Left list of 16 flat items: Workspace, Appearance and detail, Connections, Data, People and access, Compliance and sending, Deliverability, Measurement, Usage, Notifications, Developers, Agents and safety, Autonomy and approvals, Audit log, Reset sample workspace | No grouping; "Reset sample workspace" sits beside "Audit log"; "Agents and safety" and "Autonomy and approvals" are adjacent near-synonyms. | Group under 4 headings: **You** (appearance and detail, notifications), **Workspace** (workspace, people and access, usage), **Data and sending** (connections, data, compliance and sending, deliverability, measurement), **Agents and safety** (autonomy and approvals, guardrails, audit log), then **Developers** and a danger zone with Reset. |
| S2 | First paragraph: "You're in the sample workspace ... Nothing here touches real customers." then a second "SAMPLE" panel repeating it, with "Open now"/"Create your workspace" | Redundant copy; fields disabled ("These are fixed in the sample") with no demonstration of what editing would do. | One sentence; show disabled fields with a "what this changes" line. |
| S3 | Measurement lives in Settings (attribution model, lookback) while attribution views live in Results | Same decision in two places; a marketer changing the model changes every number in the app from Settings. | Settings keeps the default; Results shows the model in use on every figure and lets you compare; a change prompts a preview of how totals move. |
| S4 | Approvals filter "Rules and cover" tab on a page named Approvals; Autonomy in Settings | Where do I change what needs approval? | Approvals page has "Change what asks me" which deep-links to the one Autonomy page. |
| S5 | Roles: Owner / Editor / Viewer tokens ("Give someone access ... Priya (content)") | Three coarse roles; no "what can this person do" preview (platform-ux rec 6). | Role preview sentences; per-area roles can come later. |

### 6.3 Requirements
| ID | Req | AC |
|---|---|---|
| SET-1 (MUST) | Settings navigation is grouped under You / Workspace / Data and sending / Agents and safety / Developers, with Reset in a danger zone at the bottom. | e2e: nav has 5 group headings; Reset is the last item; every previous section reachable in <= 2 clicks. |
| SET-2 (MUST) | One Autonomy and approvals page (not three) reachable from Settings, Agents > Rules and Approvals ("Change what asks me"). | The same URL opens from all three entry points; no duplicate controls (grep: one component). |
| SET-3 (MUST) | Changing attribution model or lookback previews the effect on totals and goal results and is a logged, undoable action. | Change model: preview lists changed numbers; undo restores exact values (replay hash equal). |
| SET-4 (SHOULD) | Agents listed as members: scope, areas they may touch, spend/send limits, last action, pause. | Admin can pause one agent from Settings; Team board reflects it. |
| SET-5 (SHOULD) | Personal vs workspace badge on every setting ("Only you" / "Everyone here"). | Every control carries a badge; lint over the settings registry. |
| SET-6 (SHOULD) | Usage page shows caps with "what happens at the limit" and an alert before hitting it (Fin precedent). | Set a cap in the sample: banner appears at 80% and agents stop spend at 100% (logged). |
| SET-7 (COULD) | Role preview ("what can Priya do") with sentences (platform-ux rec 6). | Selecting a role lists allowed actions in plain sentences. |

Owner: **Data & Deliverability Steward** (data/consent/sending sections), **Planner** (autonomy), **Insight Analyst** (measurement
preview). Lead session owns IA.

---

## 7. Help and onboarding

### 7.1 What best in breed does that we do not
- **Contextual, acting help**: platform-ux recs 12 to 14 stand. New evidence: Amplitude's agent finds existing charts/dashboards and
  links its claims [S]; Intercom Fin's escalation guidance and procedure handoffs show "help that routes" [S]. Our "Help that acts" is
  specified but not built.
- **Real-state checklists that complete themselves** (HubSpot, Linear [K]). Ours is state-driven ("4 of 5 done. Next: set your brand")
  but sits above the page and "set your brand" is a task the Brand Reviewer could do.
- **Test before you trust**: Fin's Test stage and Agentforce Testing Center [Q] suggest a "try it on sample data" first-run for
  agents; our sample workspace is the equivalent, but Help does not say what to try.

### 7.2 Bizarre or awkward in ours [A]
| # | Where | Problem | Change |
|---|---|---|---|
| HLP1 | Help is a drawer with tabs: This screen, Shortcuts, Glossary, Walkthroughs, Getting started | Five tabs for a drawer; "Getting started" also appears as the banner on Home. | Single scroll: "On this screen", "Try this" (1 to 3 actions), Glossary search, Shortcuts at the bottom. |
| HLP2 | Palette, Help and shortcuts are separate doors (rail Search, rail Help, `?`) | A new user cannot tell which to use. | Help is a palette mode: typing "how do I..." in the palette returns steps with a button that opens the target prefilled. |
| HLP3 | Rail icons carry names only on hover/focus (PRODUCT.md §2) | 12 unlabeled icons for a first-time user; mobile has labels only on the bottom bar. | Keep the rail; add a first-run one-time label expand (a "Show labels" toggle in Settings > You, default on for first 3 visits). |
| HLP4 | Tour and walkthrough exist (js/views/tour.js) but the banner CTA is "See the steps" | Walkthroughs overlay real screens, which can obscure. | Checklist step opens the real screen with a one-line anchor note, not an overlay (UX R7). |

### 7.3 Requirements
| ID | Req | AC |
|---|---|---|
| HELP-1 (MUST) | Help opens as one scroll with: on this screen (3 jobs), try this (button that does it), glossary search, shortcuts. | e2e opens Help on each route; each shows >= 1 actionable "Try this" button. |
| HELP-2 (SHOULD) | "How do I ..." in the palette routes to a prefilled screen (e.g. "exclude recent buyers" opens audience builder with the rule). | Three seeded questions open the correct prefilled screens (platform-ux rec 14). |
| HELP-3 (SHOULD) | Optional rail labels (Settings > You), default on for the first 3 visits of a new workspace. | New workspace shows labels; toggle off persists; focus order unchanged. |
| HELP-4 (SHOULD) | The checklist is owned by the Planner: each item has an agent that can do it on request ("Set my brand": Brand Reviewer drafts from the site). | Clicking an item offers "Do it for me" which produces a reviewable proposal. |

Owner: **Planner** (checklist), **Brand & Compliance Reviewer** (brand step). Lead session owns Help IA.

---

## 8. Search and navigation (rail, palette, deep links)

### 8.1 What best in breed does that we do not
- **Command menu runs any action or jumps to any page by name; Cmd/Ctrl+K opens it; `/` opens search across all content** (Linear)
  [Q https://linear.app/changelog/2019-12-18-new-command-menu]; Linear's menu is also contextual (acts on the open issue) [Q
  https://linear.app/changelog/2019-10-07-contextual-command-menu].
- **Notion search**: recents first, "Search all sources with AI", filters by title/author/teamspace [Q https://www.notion.com/help/search].
- **Figma "Actions"**: recent actions, plugins and menu items; Cmd/Ctrl+K [Q https://help.figma.com/hc/en-us/articles/23570416033943-Use-quick-actions].
- **Collaboration surfaces** (Figma comments, multiplayer cursors, comment resolution) [K]: ours has comments (js/views/collab.js) but
  not presence or a "who is looking at this" cue, which matters when agents also edit.
- Ours has most of the mechanics (recents, pins, objects, "Give to the Planner", shortcut hints) but they are hard to see.

### 8.2 Bizarre or awkward in ours [A]
| # | Where | Problem | Change |
|---|---|---|---|
| N1 | Rail: 10 destination icons + Search + Help + Claude + Settings = 14 icons, names on hover only | Dense and mute; Plan, Campaigns, Audiences, Content, Goals, Agents are all icons of similar weight. | Keep PRODUCT.md rail; ensure group separators (Do | Make | Measure | Team), consistent tooltip delay; add one text-labelled entry "Search or ask (Ctrl K)" at first run. |
| N2 | Rail order includes Plan between Goals and Approvals, but PRODUCT.md §2 lists no Plan | Spec drift; Plan sits among objects in the primary rail. | Decide in the product doc; if kept, document its place; otherwise fold under Campaigns > Calendar (it already exists there). |
| N3 | Deep links for agents use `#team`, goals use `#missions`, Results `#analytics` while rail labels say Agents/Goals/Results | URL vocabulary diverges from UI vocabulary (R13). | Alias `#agents`, `#goals`, `#results`. |
| N4 | Palette results for objects are navigation only | Marketers expect verbs ("pause", "duplicate", "ask"). | Per object type, show 2 to 3 verbs in the row (Enter = open, Tab = verbs), each previewed and undoable (platform-ux rec 11). |
| N5 | No breadcrumb or back from Customer except "Back to profiles"; Goal -> Campaign -> Audience loops | Orientation lost after 2 hops. | A compact "from" chip ("From Goal: Win back...") on destination pages; Back restores prior focus. |

### 8.3 Requirements
| ID | Req | AC |
|---|---|---|
| NAV-1 (MUST) | Palette results show verbs for each object type (open, ask, pause/resume, duplicate where valid); verbs preview and log as undoable actions. | "pause Win-back" from the palette pauses with Undo toast; the audit log shows actor "You, palette". |
| NAV-2 (MUST) | URL vocabulary equals UI vocabulary: `#goals`, `#agents`, `#results` (old hashes redirect). | Old links open; copied links use new words; e2e FORBIDDEN list extended. |
| NAV-3 (SHOULD) | Contextual palette: on an object page, the first rows are that object's verbs and "Ask <agent> about this". | On a Goal page the top row is "Steer this goal". |
| NAV-4 (SHOULD) | Rail grouped with separators and one-time labelled first-run hint for Search. | Axe 0 serious; tooltips keep 300 ms/0 ms behaviour (PRODUCT.md §2). |
| NAV-5 (SHOULD) | "From" chip on object pages when reached from another object; Back restores scroll and filters. | Goal -> Campaign -> Back returns to the Goal at the same scroll position. |
| NAV-6 (COULD) | Presence: show "Priya is viewing" or "Copy Drafter is editing" on shared objects; agent edits show as an actor, not a ghost. | Two sessions on one campaign show each other's chip. |

Owner: Lead session (palette and rail are shell). **Planner** receives unmatched text.

---

## 9. Mobile

### 9.1 What best in breed does that we do not
- **Sessions that move between devices and surfaces** (Copilot: web, mobile, local; Devin: shareable session pages) [S].
- **Approvals in chat tools** (Amplitude Global Agent in Slack and Teams returns summaries with links to charts [S]; Relevance AI
  Slack tool approvals [Q https://relevanceai.com/changelog/slack-tool-approvals-approve-or-reject-agent-tools]). A decision card should be
  shareable to a channel.
- **Alerts with the decision attached** rather than a link to a page (Lindy confirmation notifies by email [Q]).

### 9.2 Bizarre or awkward in ours [A]
| # | Where (390 px) | Problem | Change |
|---|---|---|---|
| M1 | Results tab row clips ("Experiments", "Explore") | Content hidden without cue. | See R5. |
| M2 | Approvals leads with Decisions/Inbox/Rules and cover tabs and 8 filter controls, then a decision card with Why/Steps/Affects/Cost/Undo blocks | First decision is far down; card is long. | Decision-first: card with the question, the two answers, one line each of cost/undo; "Details" for Because/Steps/Affects. Filters in a sheet. |
| M3 | Home hero 4 lines of 24 px before any action | Takes a screen. | Hero 1 line + count chip; see HOME-6. |
| M4 | Bottom bar has Home, Goals, Approvals, Results, More (good); Agents under More | Fine; but "Stop everything" is on the Agents page only. | Stop/Resume reachable in <= 2 taps from the bar (platform-ux rec 16) via More. |
| M5 | Goal page forecast and plan stacked | Plan list is long; 6+ steps. | Collapse done steps; show current + next. |

### 9.3 Requirements
| ID | Req | AC |
|---|---|---|
| MOB-1 (MUST) | Approvals phone layout is decision-first: card shows question, two answers, cost, undo statement; all else under Details; filters in a bottom sheet; targets 44 px. | e2e at 360x740 completes an approval with no horizontal scroll (R10); first decision visible without scrolling past filters. |
| MOB-2 (MUST) | Tab rows never clip: scrollable with edge fade or switch to a select under 480 px. | Playwright at 390 px: every tab reachable by tap; axe 0 serious. |
| MOB-3 (SHOULD) | Stop everything and Resume reachable in <= 2 taps from the bottom bar. | e2e at 360x740 performs Stop then Resume and checks the logged action. |
| MOB-4 (SHOULD) | Shareable decision link (opens the decision card with one-tap answer when signed in). | Copy link, open in fresh context: card renders and answers log (R13). |
| MOB-5 (COULD) | Digest notification carries the top decision inline (push/email) with Approve / Not now. | Email fixture contains the decision and a deep link. |

---

## 10. "Unmistakably agentic and memorable" (CLAUDE.md rule 6)

Candidates that fit the thesis and the bans (no theatre, no sparkles):
1. **One Agent session object everywhere (AGT-1)**: any figure, card or timeline row opens a "how this was made" session: the plan,
   evidence, who reviewed, what you can undo. Makes the ten-second test pass on every page.
2. **Honest outcomes**: show *credited vs proven* side by side on Home and Results (RES-1, HOME-7); an agent product that tells you
   when it cannot prove it added revenue is rare and memorable.
3. **Review ramp (AGT-6)**: trust earned in public: "10% of sends are reviewed; reversion 2%; the ramp drops to 0% on Dec 6 unless you
   say no."
4. **Learnings library (RES-4)**: every finished goal and experiment leaves a decision and a lesson that the Planner cites in the next
   plan ("last time urgency beat warmth for lapsed hikers by 6 to 18%"). Compounds over time; competitors rarely do this [K].
5. **"Why wasn't I messaged?" on the Customer page (C6, AGT-7)**: a read-only agent answer grounded in the log.

---

## 11. Tensions to resolve (CLAUDE.md rule 5)
- **Rail vs discoverability**: icons-only (user's Nov 28 direction) vs HLP3/NAV-4 labels. Recommendation: keep icons; labels only as a
  first-run option. Needs the user's call.
- **Plan in the rail** (N2): rail has Plan; PRODUCT.md does not list it.
- **Honesty vs "wow" hero** (R1): putting incremental ahead of credited lowers the headline number. Thesis (real software, real data)
  favours honesty; confirm.
- **Review ramp vs "ask only for real decisions"**: a ramp reintroduces reviews for new actions. Keep it per action class and default
  to the existing autonomy policy.
- **Experiment method**: sequential vs fixed-horizon is a product choice; pick one, document in Details (analytics-reporting tension).
- **Vendor claims**: HubSpot pricing, Agentforce Observability, Fin Optimize and Optimizely are from search snippets or marketing;
  do not quote externally before verification.

## 12. Suggested order of work
1. Fix what makes it look broken: A2/A5 (duplicate hand-offs, legacy agent names), H1/H3/H5 (headline, repeated queue, double status),
   M1/MOB-2 (tab clipping), R1/RES-1 (honest hero). All small, high trust impact.
2. Agent session component (AGT-1) then reuse on Goal steps (GOAL-2) and Customer agents tab.
3. Experiments lifecycle and Learnings (RES-4 to RES-6), then page-level Insight Analyst (RES-8).
4. Customer profile restructure (CUST-1 to CUST-4).
5. Settings regroup (SET-1, SET-2), Help rewrite (HELP-1), palette verbs (NAV-1).

## 13. Sources (read this pass)
Fetched [S]: GitHub Copilot coding agent, Devin session tools, Linear agents docs, Intercom Fin explained, HubSpot Agent Hub page,
Statsig read-results and process-overview, Amplitude experiment results, Mixpanel session replay.
Hex scheduled runs and Amplitude Global Agent (search summaries). Search snippets [Q]: Salesforce Observability blog, Relevance AI tasks, Lindy
human-in-the-loop, Intercom Optimize, Optimizely stats engine, HubSpot record customization, Salesforce unified profiles, Intercom
profile sidebar, Klaviyo predictive, Linear agent interaction/AIG, Linear/Notion/Figma command menus, Looker. Fetch failures (404 or
redirect): Statsig stats-engine overview, Mixpanel boards, Cursor background agents docs, Salesforce Help Agentforce; not used.
