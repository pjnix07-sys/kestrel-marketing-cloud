# The agent team, redesigned (decided Nov 29: role-based team of 11; built Nov 29)

Question from the user: "What do the agents do in the app? I suspect it isn't enough… make sure the agents are meaningful and
designed to reflect how an agent should help a marketer and a marketing team."

## 1. What the agents do today (from the code)
| Agent | What it actually does | Area |
|---|---|---|
| **Lead** (orchestrator) | Turns a goal sentence into a plan, brief-back, re-plans on steering and drift, writes the activity log | Goals |
| **Campaign Manager** | Drafts a campaign from a brief (audience, channels, budget, journey, content, forecast); drafts event campaigns; proposes the biggest lifecycle gap; suggests an offer | Campaigns |
| **Segment Scout** | Finds 1–2-condition rules whose members bought more; proposes new segments | Audiences |
| **Copy Drafter** | Writes headline/body blocks in the winning angle when the leader tires; drafts landing pages | Content |
| **Variant Optimizer** | Thompson sampling across variants; pauses losers; tests a headline block everywhere | Live campaigns |
| **Fatigue Guard** | Rests over-messaged people; asks to pause a channel when unsubscribes jump; retires worn-out blocks; proposes journey waits | Live campaigns |
| **Send-Time Tuner** | Moves sends to the hours people open | Live campaigns |
| **Budget Pacer** | Keeps spend on plan; shifts budget toward the best marginal return inside a campaign | Live campaigns |
| **Insight Analyst** | Flags unusual days, warns when a campaign will miss, suggests extensions, names the best segment weekly, writes post-campaign reviews | Results |

## 2. Diagnosis
1. **Built for the old app.** Five of nine agents tune live campaigns. The depth added since (programs and journeys, offers,
   landing pages, the brand book, assets, the studio, experiments, reports and dashboards, plan scenarios, consent,
   deliverability, data and connections, reviews) mostly has **no agent responsible for it**: the work is either manual or a
   one-off "suggestion" bolted onto Planner or Copy Drafter.
2. **They react; they don't own outcomes.** Each agent runs on a cadence and emits proposals. None has standing
   responsibilities you can see ("keeps lifecycle coverage complete", "keeps every send compliant"), a backlog, or a measure
   of how well it is doing that job.
3. **You can't ask them for anything.** Apart from New goal and Steer, there is no way to hand an agent a task from where you
   are ("draft three subject lines for this", "why did Tuesday drop?", "check this page before I publish").
4. **They don't learn from you.** Approvals, rejections ("not a good idea"), edits and brand choices are recorded but never
   change what an agent proposes next.
5. **The team is invisible as a team.** Hand-offs exist inside a goal's plan only; there is no picture of who is working on
   what across the workspace, what they are waiting on, or what they finished this week.
6. **Claude is under-used.** With Claude connected, only planning, copy and a few explanations use it; review, analysis,
   design edits and answers are rules-only.

## 3. What an agent should be for a marketer (design principles)
1. **A role, not a feature.** Each agent maps to a job a marketing team actually has, with a clear area it owns.
2. **Standing duties + on-request skills.** It does its job continuously (and says what it did), and it accepts tasks from you
   anywhere in the app.
3. **Delegated authority, stated.** What it may do alone, what it must ask, and its spend/send limits are visible on its
   card and set with the autonomy dial (Phase 7 N3). Low-risk work: done, then shown with Undo.
4. **Shows its work.** Every output has a reason, the evidence, the options it weighed and what it is least sure about; never
   invented confidence.
5. **Works as a team.** Hand-offs are explicit ("Reviewer → Copy Drafter: two claims need a source"), visible across goals,
   and nobody's work ships unchecked by another agent where a human team would check it (copy → brand/compliance review;
   journey → lifecycle check; spend → budget check).
6. **Learns your preferences.** Rejections with a reason, edits you make to its drafts and brand-book changes become
   preferences it applies next time (visible and editable as "What I've learned about how you like things").
7. **Accountable.** A scorecard per agent: proposals accepted, undone, realised impact with ranges, time saved, and mistakes
   it owned up to.
8. **Escalates, never guesses.** Ambiguity becomes a question; conflicts between agents become a decision card with both
   positions.

## 4. Proposed team (roles mapped to a marketing team)
| Role (agent) | Owns | Standing duties | On request |
|---|---|---|---|
| **Lead** (team lead / strategist) | Goals, the quarter | Plans goals, re-plans on drift, writes the weekly **CMO brief**, arbitrates conflicts between agents | "Plan Q1", "what should we do next week?" |
| **Campaign Manager** (campaign manager) | Campaigns, calendar | Drafts campaigns for goals and calendar gaps, runs launch checklists, staged rollouts, post-campaign review into the next brief | "Plan a gift guide for Dec 10" |
| **Lifecycle Manager** (NEW; absorbs Fatigue Guard + Send-Time Tuner as skills) | Programs, journeys, caps, quiet hours | Keeps lifecycle coverage complete, watches program health, resolves cap/priority collisions, protects people from over-messaging, tunes send times, guards journey publishes | "Build an abandoned-cart flow", "why didn't Sam get the welcome?" |
| **Audience Strategist** (Segment Scout, expanded) | Audiences | Finds and maintains segments, predictive and lookalike audiences, overlap and audience health, suppression hygiene | "Find people likely to buy boots this month" |
| **Copy Drafter** (copywriter) | Messages and blocks | Writes and refreshes copy in the brand voice, translations, personalisation fallbacks | "Three subject lines for this", "make it shorter" |
| **Designer** (NEW) | Studio designs, landing pages, assets | Builds layouts from briefs, fixes preview-check issues per device, crops and tags images, keeps templates on brand | "Make the hero work on phones", "a landing page for this offer" |
| **Brand & Compliance Reviewer** (NEW) | The review queue | First-pass review of every message, page and asset: brand voice, claims and sources, disclaimers, consent and footers, accessibility; flags expiring claims and image rights; sends work back with reasons | "Check this before I send it" |
| **Experiment Lead** (Variant Optimizer, expanded) | Experiments, variants, holdouts | Designs and powers tests, runs bandits where right, reads results honestly, grows holdouts, calls winners only when earned | "Does urgency beat warmth for lapsed hikers?" |
| **Budget Pacer** (media and budget) | Plan grid, budgets, offers' margin | Paces spend across goals and channels, proposes reallocations and scenarios, guards the margin floor on offers | "Move budget to what's working" |
| **Insight Analyst** (analyst) | Results, reports, dashboards, alerts | Explains anomalies ("why did this move"), keeps digests and dashboards current, reconciles credited vs incremental, writes reviews | "Build me a report on…", "why did Tuesday drop?" |
| **Data & Deliverability Steward** (NEW) | Connections, data health, consent, sender health | Watches sync freshness and schema drift, duplicate identities, consent ledger, bounces/complaints and warm-up; pauses risky sending and asks | "Is our data fresh?", "why are bounces up?" |

Eleven roles (three new, two expanded, two folded in as skills). The names stay plain job titles.

## 5. Cross-cutting capabilities to build
- **Ask an agent, anywhere.** An "Ask" control on every object and in the palette routes a request to the right agent (or lets
  you pick), returns a reviewable result (diff, draft, answer with evidence) and logs it.
- **Team page as a working board.** Each agent: role, what it owns, standing duties with their state, current work, queue,
  what it is waiting on (you or another agent), this week's results, scorecard, authority, learned preferences.
- **Agent-to-agent review gates.** Copy → Reviewer; journey changes → Lifecycle Manager; spend → Budget Pacer; data-dependent
  claims → Analyst. Disagreements surface as one decision card with both positions.
- **Preference memory.** Reasons you give when dismissing, edits to drafts, and brand choices become explicit preferences per
  agent (editable, deterministic, logged).
- **Briefs.** Daily "what the team did and needs from you" on Home; weekly CMO brief from the Lead.
- **Claude-first when connected.** Every agent reasons and writes with Claude (validated, grounded, guardrailed), with the
  rules brain as the fallback; Run history says which brain ran.

## 6. How this fits the build
Phase 7 wave 1 (running) adds the autonomy dial, audit, comments and the palette, which this design uses. Proposed next:
**Agents v2** as its own phase before Phase 7 wave 2: roster and roles (3 new agents, 2 expanded), Ask-an-agent, team board,
review gates, preference memory, briefs, scorecards, Claude-first reasoning — then Phase 7 wave 2 builds the remaining depth
with each area's agent designed in from the start.

## 7. Status (built Nov 29)
- Built: MC.team (11 roles, duties, authority in words, scorecards, hand-offs, reversion cards), the Team board as the first Agents
  tab, the daily brief on Home and the weekly brief (logged, Monday 7 am); new agents Lifecycle Manager, Data & Deliverability
  Steward, Brand & Compliance Reviewer, Designer; review gates with one decision card for disagreements; Ask an agent anywhere
  (palette and every object page, Claude-first with rules fallback, says which brain wrote it); preference memory (dismiss reasons
  and draft edits become editable preferences, cited on cards); expanded duties and proposals for Audience Strategist, Experiment
  Lead, Campaign Manager, Insight Analyst, Budget Pacer and Copy Drafter.
- Naming: the goal-level lead keeps its established name "Planner"; the campaign role is "Campaign Manager" so the two never clash.
- Not yet: brand-book edits do not create preferences automatically (banned words show as a read-only preference); the
  Reviewer's "sent back" verdict is advisory (the Copy Drafter does not yet redraft on it); the reversion card uses all-time
  counts (at least 3 changes, over 5% undone) rather than a strict 30-day window; Pacer, Campaign Manager and Experiment Lead
  proposals rarely fire in the sample workspace because its traffic is small.
