# Research refresh: channels, campaigns, journeys, audiences, offers, plan, approvals

Date: Nov 29, 2026. Trigger: the user says the app "still lacks a lot of depth and has bizarre UX choices". Baseline is
docs/research/campaigns-planning.md and docs/research/lifecycle-audiences.md (not repeated here; items they already
require are only cited as "baseline R#"). This file adds what they lack, audits our screens against it, and assigns each
requirement to an agent from docs/AGENTS-V2.md.

Evidence note. Official docs were fetched or searched in this pass; many vendor help centres (Iterable, Salesforce, Klaviyo
article bodies) blocked fetch or returned only navigation, so those claims rest on search-result excerpts of the official
page and are marked (excerpt). Anything not seen on an official page is marked (unverified) and must be checked before it
is quoted in product copy. Patterns only: no vendor look or naming is to be copied (CLAUDE.md rule 8: incumbents are a
capability checklist, never navigation).

Thesis check (rule 1). Each requirement below is a place where a marketer hands an outcome to an agent and sees a plan,
a diff and a decision card, rather than a form or a canvas to operate. Depth lives behind one sentence and one primary
action per page (rule 11). Nothing here adds navigation, timers, playheads or decoration (rules 9, 10).

## 0. How the app looks today (audited from code and the running app)

Screens read: js/views/campaigns.js, programs.js, lifecycle.js, audiences.js, offers.js, plan.js, journey-canvas.js,
inbox.js (Approvals desk), app.js (Approvals page); live app opened with Playwright at 1360x900 (text and layout dump).
Note: a cold load of any page shows "Catching up to today..." with grey skeleton bars for several seconds before content
appears (Campaigns, Audiences, Plan all did); see A4.

Facts that drive the findings:
- Channel model is five values: `MC.CH.ALL = email, sms, push, social, web` with labels "Email, SMS, Push, Social ads, Web ads"
  (js/core/namespace.js:26). No in-app, web push, MMS, social organic, search ads, display ads, direct mail, WhatsApp/RCS.
  Caps UI offers only Email, SMS, Push (lifecycle.js:24).
- Journey step set is eight types: send, wait, waitUntil, decide, branch, random split, update profile (tag only), exit
  (js/core/journey.js:12). No goal step, webhook, audience sync, experiment path, feature flag, or channel decision.
- Offers: four types (percent, amount, freeship, gift); a message can only carry 15%, 25%, free shipping or free gift
  (`O.TIER_NOTE`, js/core/offers.js:42). No BOGO, tiered or threshold, bundle, or unique-code-per-person on a campaign.
- Campaigns page has five tabs: Board, List, Calendar, Always-on, Offers. Campaign detail has six: Overview, Journey,
  Content, Audience, Budget, Activity, plus Readiness and Wrap report.
- Audiences page tabs: Segments, Builder, Profiles, Overlap, Insight. Builder is a separate tab from the list of segments.
- Approvals page: tabs Decisions (17), Inbox (17), Rules and cover; a filter row of seven dropdowns; saved views and export.
- Plan: goals with budget, coverage, a calendar (blackouts), scenarios, a channel-by-month budget grid.

Observed inconsistencies and oddities (each is turned into a requirement below):
1. Lapsed Hiker Win-back is "Live, Nov 7 to Dec 2" in the List but "Live, From Nov 7, no end date" in the Calendar tab.
2. "Welcome series" and "Post-purchase thank-you" are rows in the campaign List and Calendar beside one-off campaigns, and
   also live under the Always-on tab; the same object appears in three places with different shapes.
3. The Calendar tab is a 38-day Gantt with no channel lanes, no day detail, and a single "Peak events" strip.
4. The Approvals header shows a seven-filter bar (type, from, risk, about, waiting on, sort, saved views) above 17 items,
   and "Decisions 17" and "Inbox 17" show the same count, so the user cannot tell which is the work.
5. The Audiences page calls them "10 audiences (groups of customers)" in the sentence and "segments" in the tab; plain-language
   glossary text in the page carries stray "?" glyphs (help affordances rendered as text in the dump).
6. Plan page says "Q4 2026: 2 goals are running on $40.8k" and the Campaigns page says 3 running: goals and campaigns
   count differently and neither says why.

## 1. Cross-cutting: what best in breed does that we do not

### 1.1 One send pipeline with the same guardrails on every channel
- Braze separates two controls on purpose: delivery-speed limits (messages per minute, shareable or per channel) and
  per-person frequency caps. Caps can be channel-specific, category-specific, tag-filtered or any-channel; a campaign can opt
  out when scheduling; in-app messages and Content Cards are excluded from global caps and have their own trigger cooldown
  (default 30 seconds) and priority. [Braze rate limiting and frequency capping](https://www.braze.com/docs/user_guide/messaging/messaging_fundamentals/frequency_capping), [FAQ](https://braze.com/docs/user_guide/messaging/messaging_fundamentals/frequency_capping/faq), [message prioritization](https://www.braze.com/docs/message_prioritization), [know before you send](https://www.braze.com/docs/user_guide/engagement_tools/messaging_fundamentals/know_before_send/) (excerpts).
- OneSignal: caps apply to push only, are rolling windows, capped sends are dropped not queued, a message can override and the
  override still counts. [OneSignal frequency capping](https://documentation.onesignal.com/docs/frequency-capping) (excerpt).
- Customer.io: a rate limit (how fast one automation sends) is distinct from a message frequency limit (how often the workspace
  messages one person); a message held by a rate limit expires after 24 h and is marked undeliverable, so the cost of a limit is
  visible. [Customer.io types of campaigns](https://docs.customer.io/messaging/send/types-of-campaigns-and-broadcasts.md) (excerpt).
- Klaviyo: quiet hours are checked before Smart Sending, then the window decides skip or send; SMS quiet hours use profile
  time zone, then phone area code; US state-level hours are an opt-in toggle; default 24 h smart-sending window with a choice
  of counting campaign messages, flow messages, or both. [Klaviyo SMS quiet hours](https://help.klaviyo.com/hc/en-us/articles/4408737146651-Guide-to-SMS-and-MMS-Quiet-Hours-in-Flows) (excerpt).
- Attentive: quiet hours layered by subscriber location with stricter handling for TX, FL, OK; in mixed journeys email steps
  follow the SMS quiet-hours behaviour. [Attentive quiet hours](https://help.attentivemobile.com/hc/en-us/articles/360052557251) (excerpt). Federal TCPA window is 9 pm to 8 am recipient local time. [Twilio](https://www.twilio.com/en-us/blog/products/launches/introducing-compliance-toolkit) (excerpt).

What we lack: our caps list handles email, SMS, push only (lifecycle.js:24); no separate delivery-speed limit; no per-step
"skipped (cap)" visible on the campaign; quiet hours are one global rule (21:00 to 08:00, sms and push) with no region
rules; no state-level rule, no explicit transactional exemption.

### 1.2 Channel-native objects, not "a message with a channel flag"
Every strong tool treats each channel as its own object with its own constraints and previews:
- Braze in-app: slideup, modal, full-screen; triggered only by SDK events (session start, push click, purchase, custom event);
  highest priority wins when several qualify; one modal at a time on web. [Braze in-app messages](https://braze.com/docs/user_guide/channels/in_app_messages/), [triggering](https://braze.com/docs/developer_guide/in_app_messages/triggering_messages) (excerpts).
- Braze Content Cards: persistent feed cards managed from the dashboard (recipients, timing) once the SDK is in; poor fit for
  time-critical messages because they depend on device sync. [Braze Content Cards](https://www.braze.com/docs/user_guide/message_building_by_channel/content_cards/).
- OneSignal: web push, in-app and push in one journey; a soft permission prompt built as an in-app message that precedes the
  system prompt; if a user opts out of one channel the journey skips that channel's steps and continues. [OneSignal journeys](https://documentation.onesignal.com/docs/journeys-overview), [prompt for push permissions](https://documentation.onesignal.com/docs/en/prompt-for-push-permissions) (excerpt).
- Klaviyo and Attentive treat SMS and MMS as one object with segment-length and media rules and explicit-consent proof
  (consent from email does not count). [Klaviyo SMS compliance basics](https://help.klaviyo.com/hc/en-us/articles/7956171032091-Basics-SMS-compliance) (excerpt).

What we lack: no in-app, web push, MMS, social organic; our "Social ads" and "Web ads" channels are a spend line, not
objects with a structure (see 1.4).

### 1.3 Intelligence that chooses for you, with limits stated
- Braze "Optimize with BrazeAI": single-send picks a winner after an experiment window (4, 24, 72 h or custom); multi-send keeps
  shifting traffic, rechecks every 12 h, and stops when it is 95% sure more testing will not improve conversion by more than
  1% of the current rate; needs a conversion event and re-eligibility of 24 h or more; optional no-message control group.
  [Braze optimize with BrazeAI](https://www.braze.com/docs/user_guide/brazeai/intelligence/intelligent_selection/). (The page does not use the term "Intelligent Selection"; do not use that name in our copy.)
- Iterable: Channel Decisioning (was Channel Optimization) picks email, SMS or push per person and respects opt-outs; Send
  Time Decisioning models refresh weekly and are bypassed when an API call sets `sendAt`; Brand Affinity labels each person by
  engagement with the brand and reports sentiment by campaign. [Iterable Nova overview](https://support.iterable.com/hc/en-us/articles/360052990091-Nova-Intelligence-Overview), [AI category](https://support.iterable.com/hc/en-us/categories/19957763695636-Iterable-AI-and-Experimentation) (excerpts).
- Salesforce: journey splits on Einstein Send Time (each contact at their best time) and Einstein Engagement Frequency
  (route by how engaged they are); both need scoring turned on first. [Trailhead: build a journey campaign](https://trailhead.salesforce.com/en/content/learn/modules/journey-builder-campaigns/build-a-journey-campaign) (excerpt).

What we lack: we have Thompson sampling (Variant Optimizer) and send-time (Send-Time Tuner), but no per-person channel
choice, no engagement-tier split step, no engagement label per person, no stated stop rule or control group on the optimizer.

### 1.4 Paid media is a structure, not a budget line
- Meta: three levels. Campaign = objective; ad set = audience, placements, schedule, optimisation event, budget; ad = creative.
  Advantage campaign budget moves one central budget to the best ad sets in real time; all ad sets share the bid strategy.
  Learning phase: about 50 optimisation events in a 7-day window after the last significant edit; significant edits reset it.
  [Meta Marketing API: Advantage+ campaigns](https://developers.facebook.com/docs/marketing-api/advantage-campaigns), [Advantage campaign budget](https://developers.facebook.com/docs/marketing-api/bidding/guides/advantage-campaign-budget); learning phase threshold from third-party summaries, [Jon Loomer](https://www.jonloomer.com/learning-phase/) (unverified against Meta's own help page; Loomer reports 10 events and 3 days on his account).
- Google Ads: campaign type is the blueprint (Search, Display, Performance Max, Demand Gen, Shopping, Video); it fixes networks,
  ad types, features and available bid strategies; the budget is the campaign's financial boundary. [Google Ads campaign types](https://support.google.com/google-ads/answer/2567043), [API overview](https://developers.google.com/google-ads/api/docs/campaigns/overview).
- Audience sync (Customer Match): hashed (SHA-256), normalised emails and E.164 phones; recommended minimum about 1,000 users;
  match rate is shown and two or three match keys raise list size by 28% and 35%. Meta Custom Audiences work the same way
  (minimum size, match rate: unverified here). [Google Customer Match](https://support.google.com/google-ads/answer/7474166), [match rates](https://support.google.com/google-ads/answer/10534785).
- Daily budgets on both platforms are averages, not hard caps (baseline research); pacing must read real spend.

What we lack: "Social ads" and "Web ads" are two channel values with a budget; no objective, ad set, placement, creative
spec (aspect ratios, character limits), learning-phase state, audience-sync match rate, search keywords/negatives, or
platform-specific policy check.

### 1.5 Programs and campaigns as one container
- HubSpot campaigns: a campaign is a container for assets (emails, pages, workflows, lists), has a budget and goal, a start and
  end date that put it on the marketing calendar (no dates, not on the calendar), and a UTM that defaults tracking URLs;
  an asset belongs to one campaign except workflows and lists. [HubSpot create campaigns](https://knowledge.hubspot.com/campaigns/create-campaigns).
- Marketo: program (container with channel, tokens, cost, member statuses) holds smart campaigns; a smart campaign is Smart
  List (filters evaluated in batch; triggers fire in real time) + Flow (send, change status, score, notify, wait, choice) +
  Schedule; programs clone whole with assets and tokens; cloning across programs leaves references that must be fixed by
  hand. [Marketo smart campaigns](https://experienceleague.adobe.com/en/docs/marketo-learn/tutorials/programs-and-campaigns/understanding-smart-campaigns) (excerpt).
- Salesforce: re-entry is a journey-level setting (no re-entry; re-entry only after exit; re-entry anytime) and applies to every
  version; a goal lets people leave early; exit criteria can use subscription data. Entry sources can be shared across journeys.
  [Trailhead](https://trailhead.salesforce.com/en/content/learn/modules/journey-builder-campaigns/build-a-journey-campaign) (excerpt).

What we lack: our campaign is a container with journey, content, audience, budget; a program is a campaign-shaped thing with
"no end date". Missing: HubSpot-style asset roll-up with reuse rules ("this block is used in 4 campaigns"), a member-status
model per campaign (invited, sent, engaged, converted) as in Marketo, and campaign templates that clone with their tokens.

### 1.6 Calendar and approvals tools (planning and sign-off)
- Planable: approval modes set per workspace (none, optional, required, multi-level); multi-level is sequential
  (creative, legal, CMO, client); required approval stops publishing until signed; 42% of agency workspaces use required or
  multi-level (vendor data). [Planable content approvals](https://planable.io/guides/content-approvals-in-planable/), [approval process](https://help.planable.io/hc/en-us/sections/21798857002780-Approval-process) (excerpts).
- HubSpot calendar: items without both dates are invisible on the calendar (a documented trap we must not copy).
- CoSchedule (colour labels, projects, task templates): not retrieved in this pass; treat all CoSchedule claims as (unverified).

## 2. Area findings

Format per area: Best in breed we lack; Awkward in ours (screen, change); Requirements (MUST/SHOULD, acceptance check);
Owner agent and what it does. Requirement ids are stable (e.g. CMP-1).

---
### 2.1 Campaigns

Best in breed we lack
- A campaign type chosen first, which sets what the rest of the form asks (Google: campaign type fixes ad types and bidding;
  Meta: objective fixes ad set options). Ours opens one planner for everything with five preset "starters" (Win back, Weekend
  sale, Launch).
- Per-campaign delivery controls: rate limit, opt out of caps with a warning, control group with no message (Braze), control
  percentage and re-eligibility window on the campaign itself.
- Asset roll-up and one-campaign-per-asset rule (HubSpot); campaign member statuses (Marketo).
- Staged rollout with a holdback: send to 10%, wait for the optimiser's read, then release (Braze single-send experiment window
  of 4/24/72 h). We have staged rollouts as an Campaign Manager duty but no visible control.
- Two-sided clarity between one-off, recurring and event-triggered sends (Customer.io: campaigns, API-triggered broadcasts,
  transactional) so the right guardrails apply: transactional bypass caps and consent-for-marketing, marketing never may.

Awkward in ours
- C1. Campaigns page has five tabs and the Always-on tab and the Offers tab are different objects from "campaigns". Always-on
  programs also appear in List and Calendar (inconsistency 2). Change: Campaigns shows one-off and event campaigns only;
  programs live in a "Programs" scope switch inside the same page (not a new nav item) and never appear in the dated Calendar
  except as a thin "always on" lane. Offers move into the campaign (attach) and into Plan (library), not a Campaigns tab.
- C2. List vs Calendar disagree on end dates (inconsistency 1). Change: one date model: `start`, `end|null`, shown identically,
  with "ongoing" as an explicit word in both.
- C3. Detail has eight tabs (Overview, Journey, Content, Audience, Budget, Activity, Readiness, Wrap report). Violates "one
  plain sentence and one primary action". Change: Overview = outcome sentence + next action; Content, Audience, Journey, Budget
  become sections in one scrolling page with an anchor strip; Readiness is the launch dialog; Wrap report appears after end.
- C4. Board columns Draft, Scheduled, Live, Completed treat paused as Live; paused is a state the user must act on. Change:
  "Needs you" lane first (paused, failed checks, held for approval), then the four columns.
- C5. Card menu actions are "Duplicate brief" and "Move back to draft": jargon. Change: "Copy this campaign", "Unschedule".

Requirements
- CMP-1 MUST: campaign start asks one question first ("What kind of send is this?": one-off, recurring, triggered by an
  event, transactional) and the follow-ups change with the answer. Accept: choosing "transactional" hides audience-size and
  offer steps and sets the marketing-consent and cap exemption flags in the log; choosing "one-off" shows schedule and holdout.
- CMP-2 MUST: every campaign has a holdout (default 5%, editable, "none" needs a reason) and the result reports lift against
  holdout. Accept: wrap report shows control vs treated conversion with an interval; a campaign with holdout "none" shows the
  reason in Activity.
- CMP-3 MUST: staged rollout control on the campaign: first slice, read window (4, 24, 72 h or custom), then automatic release
  or hold for decision. Accept: a 10% first slice sends 10% then raises one decision card with the read; no timer UI (rule 9),
  the card shows "read available at", not a countdown.
- CMP-4 MUST: per-campaign "limits" panel inside MC.ui.Details: send rate per hour, which caps applied, exemptions with who
  approved. Accept: exempting a marketing send from caps requires a reason and shows in Approvals; default is "caps apply".
- CMP-5 MUST: one date model and one status vocabulary across Board, List, Calendar, Plan and Home. Accept: a contract test
  compares `end` for every campaign across the four views; Plan "goals running" and Campaigns "running" counts explain the
  difference in a hover sentence.
- CMP-6 SHOULD: campaign template library that clones content, audience rule, journey, UTM and checklist with tokens (Marketo
  program clone) and lists every reference it rewired. Accept: cloning a campaign shows a diff "changed 6 references".
- CMP-7 SHOULD: asset roll-up on the campaign ("2 emails, 1 push, 1 page, 3 blocks, 1 offer") with reuse warnings ("this
  block is also live in Welcome series"). Accept: editing a shared block shows the list of live uses before save.
- CMP-8 SHOULD: campaign member status per person (planned, sent, opened, clicked, converted, suppressed with reason) on the
  Audience section. Accept: a person opened from a campaign shows each status change with the time and rule.

Owner: Campaign Manager. Duties: ask the type question from the goal ("this is a one-off"), propose holdout and staged
rollout, run the launch checklist, post the wrap review into the next brief, keep dates consistent. Hand-offs: Reviewer on
copy, Lifecycle Manager on any program change, Budget Pacer on spend, Experiment Lead on holdout sizing.

---
### 2.2 Journeys and programs

Best in breed we lack
- Step vocabulary: Braze lists Audience Paths (up to 8 groups, first match wins, evaluated at the moment of arrival), Action
  Paths, Decision Split, Experiment Paths with a Winning Path, Context, Delay, Feature Flag, Message, Send to Destination,
  User Update, Agent, Content Optimizer. [Braze Canvas](https://www.braze.com/docs/user_guide/engagement_tools/canvas/), [Audience Paths](https://www.braze.com/docs/user_guide/engagement_tools/canvas/canvas_components/audience_paths/).
- Entry types with defaults that protect people: Customer.io enters segment-triggered once by default and event-triggered on
  every event by default, with "once within a period" and "every re-match"; important-date triggers (birthday, renewal) repeat
  monthly or yearly; webhook triggers carry data, not people. [Customer.io triggers](https://docs.customer.io/journeys/campaign-triggers/).
- Iterable/Salesforce/OneSignal: goal as exit condition; journey-level re-entry that applies to all versions; skipping a
  channel's steps when the person has opted out of that channel and carrying on.
- Journey-wide controls: Braze quiet hours (workspace) and re-eligibility; Klaviyo "skip if sent recently".
- Version history, drafts and "edit after launch" are first-class (Braze lists Canvas version history, save drafts, edit
  Canvases after launch).

Our code has: wait, wait-until, decide, multi-way branch, random split, update tag, exit; entry panel; publish guard; person
test; simulation; versions; AB tests. That is a good core. Gaps:
- No Goal as a first-class object (exit when converted is a flag `exitOnOrder`).
- No send-to-destination (webhook, audience sync to an ad platform), no event emission, no profile attribute set beyond a tag.
- No "channel decision" step and no engagement-tier split.
- No per-step "if capped: skip / wait / drop" shown on the step in the canvas list (the Programs editor has a conflict
  option "Wait up to 3 days / skip"; it is under Details).
- Single-channel steps only: no "send in the best channel for this person with fallback" step.

Awkward in ours
- J1. Programs, journey canvas, entry panel, guards, funnel, test, caps, priority, cap pressure live on three screens
  (Programs, Campaigns detail Journey tab, Audiences Insight tab holds lifecycle). The lifecycle module (lifecycle.js)
  renders caps, predictive, lookalike, composition, compare, insight: audience science and cap rules together. Change: caps and
  priority belong with Programs ("What limits messages" at the top of the Always-on scope); predictive and lookalike belong in
  Audiences.
- J2. Programs are edited as a form (Editor with category, re-entry, exit selects) while campaign journeys use the canvas
  (Edit the journey button opens the campaign). Change: one Program page: a sentence ("Welcome: everyone who joins the email
  list gets 3 emails over 7 days; leaves when they order") with the canvas inline and the entry panel as the sentence's
  editable words.
- J3. Journey step labels are internal ("Decide", "Multi-way branch", "Random split", "Update profile / Add or remove a tag").
  Change: "If / otherwise", "Match the first rule", "Test two paths", "Mark them as ..." with the hint line visible.
- J4. No visible "who is here now" overlay on the canvas by default (baseline R14 asks for "only paths with people"). Verify
  in the canvas screen before building (not opened in this pass).

Requirements
- JRN-1 MUST: Goal step/condition as an object: "Goal: places an order within 14 days" evaluated continuously, exits the
  person, and the program reports goal rate. Accept: a seeded buyer leaves the journey at the next evaluation with an exit
  reason "reached goal"; reports show goal rate with interval.
- JRN-2 MUST: Entry panel offers date-based entry (birthday, renewal, trial end, "7 days before event") with once/monthly/
  yearly repeat, and a webhook/API entry for transactional triggers (order shipped), each with its default stated. Accept:
  creating a birthday program yields a "once a year" re-entry and a preview of next 14 days of entrants.
- JRN-3 MUST: Per-step "if the person is capped, quiet-hours blocked, or has no consent for this channel": skip step,
  wait up to N, or use the next channel; the default is shown on every send step. Accept: a capped person produces a
  "skipped (cap)" or "moved to push (SMS not consented)" event visible on the person timeline.
- JRN-4 MUST: "Best channel" send step (email, SMS, push, in-app) choosing per person with fallback order and a stated rule
  ("most recent channel they engaged with" unless a model is connected), respecting consent and caps. Accept: preview for a
  person shows the chosen channel and the reason.
- JRN-5 SHOULD: Engagement split (high, medium, low, lapsed) on a person label we compute (see AUD-6), mirroring Salesforce
  Engagement Frequency split and Iterable Brand Affinity labels. Accept: split sizes sum to the entering count; label shown on
  person page with the evidence.
- JRN-6 SHOULD: Send-to-destination step (webhook, add to ad audience, add to CRM list) with a dry-run payload preview.
  Accept: a step with a failing URL shows in the error queue with a retry; the payload preview names the exact fields.
- JRN-7 SHOULD: Experiment path with stated stop rule and a control path with no message (Braze). Accept: the step shows
  "stops when 95% sure further testing cannot improve conversion by more than 1% of current" or our chosen numbers, and the
  winner decision lands as one decision card.
- JRN-8 MUST: Re-entry is a program-level setting that applies to every version, with a plain sentence of its effect
  (Salesforce wording as model: "no re-entry", "only after they leave", "any time, even if already in"). Accept: changing it
  on a live program shows who is affected and requires approval.
- JRN-9 SHOULD: plain-language step names and a "hint" on every step visible without hover. Accept: no step label in the
  canvas uses the words Decide, Multi-way, Update profile; a copy test lists forbidden words.
- JRN-10 SHOULD: Program health row: entered, in progress, goal rate, drop-off step, cap skips per day. Accept: a cap-heavy
  program shows "34% of welcome emails skipped by caps this week" and a fix card.

Owner: Lifecycle Manager. Duties: build programs from a sentence, keep coverage complete (cart, browse, post-purchase,
win-back, birthday, back-in-stock, price-drop), review each live edit for people in flight, tune caps and quiet hours, handle
collisions. Hand-offs: Copy Drafter for each message, Reviewer for consent/footers, Audience Strategist for entry
audiences, Experiment Lead for splits.

---
### 2.3 Audiences

Best in breed we lack
- Lists vs segments is explicit in Klaviyo: lists are static, segments are dynamic and update in real time; AND/OR logic is
  plain; conditions can be cloned. Ours has "segments" with static uploads flagged beside dynamic ones. [Klaviyo lists vs segments](https://help.klaviyo.com/hc/en-us/articles/115005061447).
- Audience as the entry trigger: segment entry/exit as a journey trigger (Klaviyo, Customer.io attribute-or-segment).
- Ad-platform audience sync with match rate, minimum size, key choice (Google Customer Match); Meta Custom Audiences
  (unverified).
- Warehouse-native: Hightouch re-evaluates audiences as data changes with sampled previews and overlap (baseline).
- Engagement labels (Iterable Brand Affinity) and engagement scoring (Salesforce) as ready audiences ("highly engaged",
  "going quiet").
- Suppression audiences: global exclusions applied everywhere with a visible "excluded N for ..." (we have eligibility
  funnel; check how suppression audiences are authored).

Awkward in ours
- A1. A "Builder" tab separate from "Segments": the main action (make an audience) requires leaving the list; results show the
  count only inside the builder. Change: "New audience" opens the builder in a side panel on the list with the live count and
  a sampled 8 people; Builder tab is removed.
- A2. Tabs mix four jobs: Segments (manage), Builder (author), Profiles (people), Overlap and Insight (analysis). Change: Audiences
  = list; click an audience = detail with Who, Overlap, Over time, Where used; People search is the global Search.
- A3. Naming: "audience", "segment", "list" and "group of customers" in one sentence. Change: one word, "Audience"; static
  ones say "Fixed list".
- A4. Cold-load skeleton wait on Audiences (a few seconds); the list renders only after catch-up. Change: render last known
  state immediately with an "as of" label (rule 9 says no theatre; skeletons that persist look like loading simulation).
- A5. Scout suggestions occupy the top of the list ("4 segment suggestions") above the user's own audiences, so the first
  thing on the screen is the agent's, not the user's. Keep (thesis) but collapse to one line "Audience Strategist suggests 4"
  that opens a panel, so the list is visible in the first viewport.

Requirements
- AUD-1 MUST: audience builder is a panel on the list with a live debounced count, previous count greyed, sampled people,
  readback sentence and a query view that round-trips (baseline R6, restated because it is still a separate tab). Accept: a
  user can create an audience without leaving the list; edit in either view gives identical JSON.
- AUD-2 MUST: Audience destinations: "Use in" shows campaigns, programs, ad platforms and suppression use, with delete
  blocked or warned when live. Accept: deleting an audience used by a live program shows the programs and requires choosing
  "freeze as fixed list" or "cancel".
- AUD-3 MUST: ad-platform sync object per audience: platform, hashing keys used (email, phone, both), match rate, active size,
  minimum-size warning (about 1,000 for Google), last sync added/removed, error queue. Accept: a 600-person audience shows
  "too small for Google Customer Match (about 1,000 recommended)"; a forced failure appears with a retry.
- AUD-4 MUST: Static vs dynamic stated in the name column ("Fixed list" pill) and a convert action "Make this a rule" or
  "Freeze today's members". Accept: freezing logs one action and keeps the count.
- AUD-5 SHOULD: suppression audiences as first-class ("Never message", "Recent complainers", "Employees") applied everywhere,
  authored in one place, each showing who was excluded where. Accept: a campaign funnel shows "excluded: Employees (12)".
- AUD-6 SHOULD: computed engagement labels per person per channel (highly engaged, active, going quiet, lapsed) with the
  evidence (opens, clicks, orders in 90 days) and ready-made audiences from them. Accept: the label on a person page cites
  the counts; the audience updates daily; deterministic across two runs.
- AUD-7 SHOULD: "reach by channel" on every audience: how many can be emailed, texted, pushed, shown in-app, matched on Google,
  Meta. Accept: counts reconcile with eligibility funnel; difference reasons listed.
- AUD-8 SHOULD: event-recipe snippets in the builder ("did X at least twice in 30 days, not Y") as plain-language chips.
  Accept: each recipe renders as a readback sentence without SQL.

Owner: Audience Strategist. Duties: maintain audiences and sync health, propose lookalikes and predictive audiences with
curves, keep suppression hygiene, answer "find people likely to buy boots". Hand-offs: Data & Deliverability Steward for sync
failures and consent; Lifecycle Manager for entry audiences.

---
### 2.4 Offers

Best in breed we lack
- Types (baseline): percent, amount, BOGO, tiered, free shipping, gift; codes single, pool, unique per person; stacking and
  priority; limits per person and total; budget cap; margin floor.
- Our hard limit: only 15%, 25%, free shipping and free gift can be put on a message (offers.js `O.TIER_NOTE`). Any other
  offer is code-only. This is the single largest depth gap in this area: marketers need "10% off orders over $75", "buy two
  get one", "$20 off first order", "tiered spend" on messages.
- Offer-level eligibility: audience, product/collection, minimum spend, first order only, channel exclusivity, dates, with a
  plain-language preview.
- Redemption telemetry: redemptions vs budget, margin per redemption, incremental vs cannibalised (we have OfferCalc).

Awkward in ours
- O1. Offers live as a tab inside Campaigns and as a "tier" enum on a campaign; the library, the attached offer and the
  guardrail are three places. Change: Offers is a library in Plan (money) and a picker in the campaign Overview; the Campaigns
  tab goes away (C1).
- O2. The "tier" model forces rounding: an offer of 20% cannot be sent (`enumFor` returns null unless 15 or 25). Change: let
  messages carry any offer value; the tier enum is an internal bucket for the simulator, not a user limit.
- O3. Row layout: each offer is a row with "Edit the offer" in a collapsed Details; the main action per offer is hidden.
  Change: the row's primary action is "Use in a campaign", the edit form opens in a side panel.
- O4. Margin guardrail and cost calculator are in Details at the page bottom; they should decide the form, not follow it.
  Change: margin-floor line shown live on the depth slider in the editor.

Requirements
- OFR-1 MUST: any offer type and value can be attached to a message; the simulator buckets internally and says "modelled as
  the nearest tested depth" when exact depth is untested. Accept: a 20% offer attaches to a campaign and the forecast shows
  an estimate with a wider range than 15% or 25%.
- OFR-2 MUST: add BOGO, spend threshold ("$X off orders over $Y"), tiered, and first-order-only types with plain-language
  previews ("Buy 2 get 1 free on trail socks; once per customer"). Accept: each type renders a preview sentence and a worked
  example with a price; the margin calculator uses the worked example.
- OFR-3 MUST: stacking and priority table across all active offers: which wins for a given cart/person, shown before save.
  Accept: creating a conflicting offer lists the winner and reason (baseline R5).
- OFR-4 MUST: code kinds: single shared, pool, unique per person (we have a Codes section), with redemption count, fraud
  signal on shared codes, and cap-reached pauses the offer. Accept: cap reached sends one notification and pauses; test
  seeds that.
- OFR-5 SHOULD: channel exclusivity and audience limits ("SMS subscribers only") on the offer, enforced at send. Accept: a
  campaign using an SMS-only offer in email is blocked in Readiness with the fix.
- OFR-6 SHOULD: offer test: the Experiment Lead can A/B discount depth with holdout and report incremental margin, not only
  conversion. Accept: result shows incremental revenue minus discount cost, with interval.

Owner: Budget Pacer (margin floor) with Campaign Manager (attach). Budget Pacer: keeps depth above margin floor, proposes
lower depth when the optimizer finds no lift, pauses at cap; Campaign Manager: proposes an offer when the goal needs one and
the audience is price-sensitive. Experiment Lead owns the depth test.

---
### 2.5 Channels

Best-in-breed channel matrix (what a marketer expects per channel, with the source) and where we stand:

| Channel | Must have for depth | Source | Ours |
|---|---|---|---|
| Email | authenticated sender, one-click unsubscribe, seed/preview per client, dark-mode and mobile preview, plain-text part, sent-version archive, link check | baseline lifecycle R9, R11; [Google sender guidelines](https://support.google.com/a/answer/14229414) (excerpt) | partial (deliverability page, readiness) |
| SMS / MMS | explicit SMS-specific consent with proof, quiet hours by recipient, state rules, segment-length counter, media for MMS, keyword auto-replies, STOP/HELP, short links | [Klaviyo](https://help.klaviyo.com/hc/en-us/articles/7956171032091-Basics-SMS-compliance), [Attentive](https://help.attentivemobile.com/hc/en-us/articles/360052557251) (excerpts) | SMS only; no MMS; quiet hours global |
| Push (mobile) | permission rate, soft-prompt, deep link, rich media, collapse key, TTL, frequency cap | [OneSignal](https://documentation.onesignal.com/docs/en/prompt-for-push-permissions) (excerpt) | push exists; no permission state, no TTL |
| Web push | browser support differences (Chrome, Firefox, Safari incl. iOS 16.4+, Edge), prompt timing, opt-in rate | [OneSignal web push](https://documentation.onesignal.com/docs/en/web-push-setup) (excerpt) | absent |
| In-app | slideup / modal / full-screen; SDK-event triggers; priority; cooldown (30 s default in Braze); one at a time on web | [Braze](https://braze.com/docs/developer_guide/in_app_messages/triggering_messages) (excerpt) | absent |
| Content cards / inbox | persistent card, expiry, dismissal, no cap, not for time-critical | [Braze Content Cards](https://www.braze.com/docs/user_guide/message_building_by_channel/content_cards/) | absent |
| Social organic | scheduling, per-network format, approval chain, comments, link in bio | [Planable](https://planable.io/guides/content-approvals-in-planable/) (excerpt) | absent (Social ads only) |
| Paid social | objective, ad set, placements, creative specs, learning phase, audience sync, budget mode | [Meta docs](https://developers.facebook.com/docs/marketing-api/advantage-campaigns) | one line "Social ads" |
| Paid search | campaign type, keywords/match types, negatives, responsive ads, budget as average | [Google](https://support.google.com/google-ads/answer/2567043) | absent (Web ads only) |
| Display / video / PMax / Demand Gen | asset groups, audience signals, placements | [Google](https://developers.google.com/google-ads/api/docs/campaigns/overview) | one line "Web ads" |

Awkward in ours
- H1. Channel labels "Social ads" and "Web ads" conflate platform with format; a marketer reads "Web ads" as display or
  search or retargeting. Change: show platform and format ("Meta feed", "Google Search", "Google Display").
- H2. Channels are checkboxes on the planner; they carry no constraints. Change: choosing a channel adds that channel's
  required fields as checklist items (SMS: consent audience, quiet hours; paid: objective, daily budget, creative specs).
- H3. Caps screen offers three channels only.

Requirements
- CHN-1 MUST: extend channel model to email, SMS, MMS, push, web push, in-app, content card (inbox), social organic, paid social
  (platform), paid search, display/video. Each channel is an object with required fields, preview, limits and consent type.
  Accept: `MC.CH.ALL` includes them; contract test shows each channel has a preview, a consent type and a cap scope.
- CHN-2 MUST: consent type per channel (email marketing, SMS marketing, push, web push) with proof; SMS consent is never
  inferred from email consent. Accept: an email-only subscriber is excluded from an SMS campaign with reason "no SMS consent".
- CHN-3 MUST: quiet hours by recipient local time with per-region rules (US federal 9 pm to 8 am as the floor; state-level
  opt-in; stricter regions listed), applied before caps, evaluated at send time, and email steps in a mixed journey that sits
  behind an SMS step follow the same rule when the user chooses. Accept: a send queued at 21:30 recipient time is held to
  08:00 and logged "held (quiet hours)"; order check: quiet hours then cap (Klaviyo order).
- CHN-4 MUST: SMS composer shows segment count, encoding warning (emoji doubles cost), link shortening, STOP language and
  MMS media limits. Accept: a 190-character message shows "2 segments"; adding an emoji recounts.
- CHN-5 SHOULD: in-app and content-card objects: type (slideup, modal, full, card), trigger event, priority, cooldown,
  expiry, dismissal, with a device preview (we have `device-preview.js`). Accept: two eligible in-app messages on one trigger
  show which wins and why; a card shows expiry date.
- CHN-6 SHOULD: web push and push permission health: opted-in share, soft-prompt message template, per-browser limits.
  Accept: the page shows opted-in % per platform and a soft-prompt draft the Copy Drafter writes.
- CHN-7 SHOULD: delivery-speed limit separate from frequency cap (per hour), shown on each campaign. Accept: setting a limit
  shows projected finish time of the send; held messages older than 24 h are marked undeliverable (Customer.io model).
- CHN-8 SHOULD: channel decision at program level ("best channel") that learns from engagement (JRN-4). Accept as JRN-4.
- CHN-9 COULD: social organic calendar items with per-network character and media rules, using the same approval chain.
  Accept: a post exceeding a network limit shows the exact count and fix.

Owner: Channel work splits; Campaign Manager owns channel choice per campaign; Lifecycle Manager owns caps/quiet hours;
Data & Deliverability Steward owns sender health, consent proof and SMS compliance; Designer owns per-channel previews and
specs; Copy Drafter owns per-channel copy limits.

---
### 2.6 Paid media (social, search, display) as part of Campaigns and Plan

Best in breed we lack: structure (1.4); audience sync (AUD-3); creative specs; learning-phase state; budgets that are averages.

Awkward in ours
- P1. Plan's "Budget by channel and month" grid shows Social ads and Web ads rows as numbers only; there is no way to see
  what runs inside them.
- P2. Budget Pacer shifts budget "inside a campaign"; the shift is not explained at ad-set or placement level, because there
  is none.

Requirements
- PAD-1 MUST: paid campaign has an objective (sales, leads, traffic, awareness), an audience (our Audience object), budget
  mode (daily average vs lifetime), schedule, placements (automatic by default) and creative set (Content blocks sized per
  placement). Accept: the Readiness list for a paid channel contains objective, budget mode and creative specs, each pass/
  fail.
- PAD-2 MUST: "learning" state on each paid ad group: events needed vs collected and a warning that a significant edit resets
  learning ("about 50 optimisation events in 7 days" labelled as platform-reported guidance, to be verified against the
  platform). Accept: editing budget by more than a stated threshold on a learning ad group needs a confirm with the reason.
- PAD-3 MUST: pacing uses real spend and says the platform daily budget is an average. Accept: a day with 1.6x average spend
  does not raise an alert by itself but shows in the projection.
- PAD-4 SHOULD: search structure for text ads: themes, keywords with match types and negatives drafted by an agent and
  reviewed as a diff. Accept: negative keywords shared across campaigns appear as one list.
- PAD-5 SHOULD: creative spec checker: aspect ratios, text limits, safe zones, per placement, run by the Designer.
  Accept: a 1:1 image missing a 9:16 variant lists the placements it cannot serve.

Owner: Budget Pacer (budget, pacing, learning guardrail) with Campaign Manager (structure) and Designer (creative specs).

---
### 2.7 Plan and calendar

Best in breed we lack
- HubSpot's trap (no dates, no calendar presence) confirms baseline R1: undated planned work must show. Ours Plan has a
  coverage list but a Calendar tab inside Plan and a separate Calendar tab inside Campaigns: two calendars.
- Calendars by channel lane and by goal, with day cells showing volume and conflicts, filters by channel/owner/status, a
  colour per goal; drag to reschedule with live conflict markers (baseline R1).
- Backward plan from go-live (baseline R2).
- Marketing calendar items other than campaigns: content (blog, social), events, promotions, blackouts, sender warm-up
  days (data steward), launch freezes.

Awkward in ours
- L1. Two calendars (Campaigns Calendar tab; Plan calendar with blackouts). Change: one Calendar inside Plan; Campaigns
  shows a small "when" strip on each card. Remove the Campaigns Calendar tab.
- L2. Campaigns Calendar is a Gantt without channel lanes; always-on programs appear as bars "From Nov 7, no end date".
  Change: lanes by channel with day cells; always-on becomes a quiet lane; hover shows volume and cap pressure.
- L3. Plan page opens with "2 goals are running on $40.8k. $7.3k is not assigned." and a Planner suggestion above the goals;
  good (one sentence, one action). But "Scenarios", "Budget by channel and month" and "Executive" are long stacked sections.
  Change: keep sentence + suggestion, move scenarios and the grid into MC.ui.Details, add Calendar here as the main body.
- L4. Peak events strip is the only external context. Add regional retail moments and holiday layer (baseline R15) and sender
  warm-up days.

Requirements
- PLN-1 MUST: one calendar of campaigns, programs (as lane), content items, offers' dates, blackouts, events, warm-up,
  launch freezes; undated planned items in a "Not yet scheduled" lane. Accept: items without dates are visible; filters by
  channel, goal, owner; keyboard move (arrows + Enter).
- PLN-2 MUST: day cell shows planned volume per channel and cap pressure ("SMS: 38% of people near their weekly cap"); conflicts
  mark before drop. Accept: dragging onto a heavy SMS day shows the marker before drop and the fix "move to Tuesday".
- PLN-3 SHOULD: go-live backward plan (baseline R2) with approval due dates feeding Approvals so reviewers see due dates as
  information, not countdown (rule 9). Accept: slipping go-live shows the downstream diff.
- PLN-4 SHOULD: budget grid editable in place, channel x month x paid structure, with pacing and projected end (baseline R3)
  and "platform budget is an average" label (PAD-3). Accept: edit one cell -> projected end and one log entry.
- PLN-5 SHOULD: calendar subscriptions (iCal export) and a read-only share link for stakeholders. Accept: the exported feed
  lists the same items as the page (unverified vendor behaviour; our own spec).

Owner: Campaign Manager (calendar and gaps) and Lead/Planner (quarter and goals); Budget Pacer (grid); Data & Deliverability
Steward (warm-up and freezes).

---
### 2.8 Approvals

Best in breed we lack
- Approval mode per workspace and per content type (none, optional, required, multi-level sequential) and per channel
  (Planable). Ours: a Rules and cover tab plus review gates by agents; confirm the rule editor offers required and
  multi-level per type before claiming parity (not opened in this pass).
- Role chain examples: creative, legal, CMO, client. Ours has Legal flag and agent reviewer.
- "Request changes" with notes, delegation, out-of-office cover (baseline R9).

Awkward in ours
- V1. The page opens on a seven-control filter bar for 17 items. A person with 17 things needs the three that block money or
  sends first. Change: the default view is "Needs your decision" (1 decision) with each item's one-line consequence; filters
  collapse behind "Filter".
- V2. Tabs "Decisions 17" and "Inbox 17" both show 17; they are two lists of the same count with unclear difference. Change: one
  list with sections: "Blocking something" (decisions), "To approve" (content reviews), "FYI" (suggestions). Snooze and done on
  each (baseline R11).
- V3. Approval cards are long: Because, Steps, Affects, Cost, Undo, Edit, Not now, Comments, Who did what. Good content, wrong
  order. Change: lead with the question and the two buttons, put Because/Affects/Cost in one line each, History in Details.
- V4. The page badge in the rail shows 17 including 15 agent suggestions. Suggestions are not approvals; they inflate the
  badge. Change: badge counts only items that block something; suggestions show in the page, not the rail.
- V5. No batch actions or per-type auto-approval presets visible on first view (the autonomy dial exists elsewhere).

Requirements
- APR-1 MUST: default view is the blocking items only, sorted by consequence (money, people reached, deadline), with the
  question and primary action visible without opening. Accept: the first viewport shows at most three cards and no filter
  bar; counts reconcile with the rail badge.
- APR-2 MUST: rail badge counts only blocking decisions and reviews assigned to me; suggestions are counted separately inside
  the page. Accept: seeded 1 decision + 15 suggestions + 1 review shows badge 2.
- APR-3 MUST: approval rules per content type and channel: none, optional, required, multi-level sequence with named role and
  threshold (spend above $X, audience above N, new claim). Rules editor inside MC.ui.Details. Accept: a $12k send requires
  Finance when the threshold is $10k; the rule's text appears on the card.
- APR-4 MUST: request-changes with the changes applied by the owner agent as a diff, and "changed since you last looked"
  summary (baseline R9). Accept: approver sees a diff; resubmission increments version and names what changed.
- APR-5 SHOULD: delegation and out-of-office cover; an expiring approval returns to the next approver with a reason, no countdown.
  Accept: setting cover for Dec 20-27 routes new items and lists them in the cover's view.
- APR-6 SHOULD: one-tap approve from phone for items with no required edits, same logged action as desktop (baseline R12).
  Accept: logged action ids equal.
- APR-7 SHOULD: social organic and paid creative approvals with pinned comments on the image (Planable/Asana proofing).
  Accept: a comment pinned to an image region appears in the diff and resolves on the owner's edit.

Owner: Brand & Compliance Reviewer (first-pass gate and routing), Lead (arbitration), with Campaign Manager (owner of the
item). Reviewer: sends back with reasons and concrete edits; Copy Drafter redrafts on "sent back" (AGENTS-V2 notes this is
not yet built; make it a MUST once APR-4 lands).

---
## 3. UX patterns: how the best make depth easy (concrete takeaways)

1. Defaults carry safety and are visible: Customer.io states the default re-entry per trigger; Klaviyo states default smart-
   sending window (24 h) and quiet-hours defaults. Ours: show the default with a sentence and a "change" link on every
   guard (re-entry, caps, quiet hours, holdout).
2. Order of operations is stated: quiet hours, then caps/Smart Sending, then send (Klaviyo). Show a single "Why this was or was
   not sent" line per person (baseline R12 of lifecycle) with that order.
3. A sentence for each setting that says its effect, with a count: "Entry: every time someone places an order (about 31 a
   day)". Ours has EntryPanel; extend to Offers, Caps, Holdout.
4. Typed objects with required fields per type (Google campaign type; Braze in-app types) instead of a universal form.
5. Priority and cooldown are explicit where messages compete (Braze in-app). Show "winner and why" in the preview.
6. Match rate and minimum size shown where the audience is used (Google). Show reach per channel on every audience.
7. One container with roll-up (HubSpot campaign). One place to see "everything in this campaign".
8. Approval is a mode, not a mood: a setting per workspace and per type (Planable). One card, two buttons, diff on change.
9. Stop rules in plain words for optimisers (Braze 95% / 1%). Say what ends an experiment.
10. Calendars show planned-but-undated work (counter-example HubSpot).

## 4. Where Claude and agents make this easy (rule 6: unmistakably agentic and memorable)

- "What would make this unmistakably agentic and memorable?": the user types "Black Friday for trail runners, $20k" and gets
  one reviewable pack: campaign type question answered by the Campaign Manager, audience diff from the Audience Strategist,
  offer within the margin floor, SMS/email/push copy per channel from the Copy Drafter, paid structure (objective, ad
  group, creative sizes) from the Designer and Budget Pacer, a program change from the Lifecycle Manager, and the Reviewer's
  verdict, shown as one plan with each agent's hand-off and a single approval card. The memorable moment is the hand-off
  chain on the Plan page: Campaign Manager asks the Reviewer, the Reviewer sends two claims back to Copy Drafter, Copy Drafter
  returns edits, Reviewer passes, the user approves once.
- "Why didn't Sam get the welcome?" answered by the Lifecycle Manager with the ordered reasons (consent, quiet hours, cap,
  entry filter) and a fix.
- Sync Watcher behaviour inside the Audience Strategist: a failed Meta/Google sync becomes "Custom audience dropped to 612:
  too small; add phone as a second key (about +28% list size, Google guidance)".
- Offer simulator that proposes the cheapest depth that clears the margin floor and the holdout size to prove it.

## 5. Prioritised build order (MUST items first)

1. A4 (cold-load) and V1/V2/V4/APR-1/APR-2: Approvals default view and badge (cheap, high user value, fixes "bizarre").
2. CMP-5/C1/C2/L1: one date model, one calendar, programs out of the campaign list.
3. OFR-1/OFR-2: lift the 15/25 tier limit and add BOGO/threshold/first-order types.
4. CHN-1/CHN-2/CHN-3: channel model, consent per channel, quiet hours by region.
5. JRN-1/JRN-3/JRN-8: goal, skip behaviour, re-entry as program-level.
6. AUD-1/AUD-3/AUD-4: audience builder as panel, sync object, static vs dynamic.
7. PAD-1/PAD-2/PAD-3: paid structure and pacing truth.
8. CMP-1/CMP-2/CMP-3: campaign types, holdout, staged rollout.
9. The SHOULD items by area.

## 6. Tensions to surface (rule 5)

- Depth vs rule 11 ("dead simple first"): typed channels and campaign types add fields. Resolution proposed: ask one question,
  fill defaults, show required fields as a checklist, tuck rules into MC.ui.Details. Needs the lead's decision.
- Rule 8 (incumbent clouds are a checklist, never the navigation) vs the Campaigns tab set Board/List/Calendar/Always-on/
  Offers, which resembles an incumbent object tree: propose collapsing to Board/List and moving the rest as in C1, L1, O1.
- Rule 9 (no countdowns) vs staged rollout read windows and approval due dates: show timestamps ("read at 14:00"), never a
  timer.
- Claude-first vs deterministic replay: "best channel" and engagement labels must be computed deterministically from logged
  events; Claude may explain, not decide, unless the result is logged as a catalog action.
- Sources and fabrication: Meta learning-phase thresholds, CoSchedule behaviours, Iterable Brand Affinity mechanics and Meta
  Custom Audience minimums were not confirmed on official pages in this pass; do not state them as product copy until verified.

## 7. Source list (as consulted)

- Braze: [Canvas](https://www.braze.com/docs/user_guide/engagement_tools/canvas/), [Audience Paths](https://www.braze.com/docs/user_guide/engagement_tools/canvas/canvas_components/audience_paths/), [Content Cards](https://www.braze.com/docs/user_guide/message_building_by_channel/content_cards/), [Optimize with BrazeAI](https://www.braze.com/docs/user_guide/brazeai/intelligence/intelligent_selection/), [frequency capping](https://www.braze.com/docs/user_guide/messaging/messaging_fundamentals/frequency_capping), [in-app](https://braze.com/docs/user_guide/channels/in_app_messages/).
- Customer.io: [triggers](https://docs.customer.io/journeys/campaign-triggers/), [types of campaigns and broadcasts](https://docs.customer.io/journeys/types-of-campaigns-and-broadcasts).
- Iterable: [Nova overview](https://support.iterable.com/hc/en-us/articles/360052990091-Nova-Intelligence-Overview) (direct fetch of journeys and Brand Affinity pages returned 403).
- Klaviyo: [quiet hours](https://help.klaviyo.com/hc/en-us/articles/4408737146651-Guide-to-SMS-and-MMS-Quiet-Hours-in-Flows), [SMS compliance](https://help.klaviyo.com/hc/en-us/articles/7956171032091-Basics-SMS-compliance), [lists vs segments](https://help.klaviyo.com/hc/en-us/articles/115005061447).
- Attentive: [quiet hours](https://help.attentivemobile.com/hc/en-us/articles/360052557251). Postscript TCPA: [blog](https://postscript.io/blog/what-is-the-tcpa-a-complete-guide-for-sms-marketing-compliance) (excerpt).
- OneSignal: [journeys](https://documentation.onesignal.com/docs/journeys-overview), [frequency capping](https://documentation.onesignal.com/docs/frequency-capping), [web push](https://documentation.onesignal.com/docs/en/web-push-setup).
- Meta: [Advantage+ campaigns](https://developers.facebook.com/docs/marketing-api/advantage-campaigns), [campaign budget](https://developers.facebook.com/docs/marketing-api/bidding/guides/advantage-campaign-budget). Google Ads: [campaign types](https://support.google.com/google-ads/answer/2567043), [Customer Match](https://support.google.com/google-ads/answer/7474166), [match rates](https://support.google.com/google-ads/answer/10534785).
- HubSpot: [campaigns](https://knowledge.hubspot.com/campaigns/create-campaigns). Marketo: [smart campaigns](https://experienceleague.adobe.com/en/docs/marketo-learn/tutorials/programs-and-campaigns/understanding-smart-campaigns). Salesforce: [Trailhead journey campaign](https://trailhead.salesforce.com/en/content/learn/modules/journey-builder-campaigns/build-a-journey-campaign) (help.salesforce.com page did not load).
- Planable: [approvals guide](https://planable.io/guides/content-approvals-in-planable/). CoSchedule: not retrieved.
