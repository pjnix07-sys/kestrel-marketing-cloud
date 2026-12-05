# UX audit, round 2 (Nov 30): after Phase 8

Verdict being tested: "deep and wide", best-in-breed per area (Framer for sites, Jotform plus Marketo/HubSpot patterns for forms,
the best tool per area), dead-simple by default, agents doing the work.

Method: Playwright against https://pjnix07-sys.github.io/kestrel-marketing-cloud/ (branch claude/phase-9, sample workspace). Every
rail area and tab was opened at 1440x900 light; dark and 390x844 were captured for the new surfaces (Content, form builder, site,
studio, Data, Campaigns, Agents) and for every rail route on phone (overflow, tab clipping, target sizes measured). Flows run:
New picker; palette verbs; form from template + builder + Responses/Results/Share; site Pages/Shared/Collections/Publish/Results
+ page edit; studio for SMS, push, in-app, web pop-up, social, search ad, email; Adapt to channels; Data model, sources, mapping,
identity, quality, destinations, governance; plan a campaign end to end (example, draft plan, create draft, all six tabs); journey
editor; offers; experiments; reports; audiences builder and customer profile; Approvals; Agents team/activity/guardrails; Settings;
Help. No JS page errors on any route. Screenshots (all under
`/tmp/claude-0/-home-user-kestrel-marketing-cloud/cbde7910-1a47-5716-97f6-c1d6bcbc808a/scratchpad/audit2/`, cited by file name):
`r-<route>[-tab].png` desktop, `m-<route>.png` phone, `dk-*.png` dark, `studio-*.png`, `form-*.png`, `site-*.png`.

Not exercised: publishing for real and a real public form submit (sample workspace only previews; Share says so), connecting a
real source, live sends, the Claude connect dialog, a second run of the landing-page editor (see N-9: it is not a page editor).
Where a requirement could not be tried in the sample it is listed as "unverifiable", not as met.

Severity: blocker = a marketer cannot complete a normal job; major = wrong structure or missing standard capability; minor = polish.
IDs: R1-x = round-1 status, M-x = unmet MUST, N-x = new awkward UX, S-x = shallow spot, G-x = agentic gap. Owning roles are the
agent roles in AGENTS-V2 (they own the surface, the build lane owns the code; see section 6).

---

## 0. Top 15 (read first)

| # | Finding | Sev | Id |
|---|---|---|---|
| 1 | Sites: a page is edited as a stacked form of sections with a wireframe preview, not in the studio canvas; page tree is text rows with Up/Down/In/Out buttons; no thumbnails, no per-page canvas, no breakpoints in the editor. Framer bar not met. | blocker | M-1, S-1 |
| 2 | Two page systems: New > Landing page is "A page for a message" with a native select of 18 messages, the library shows "Landing page 0", while the real pages live in Sites. | major | N-9 |
| 3 | The in-app and web pop-up designs open in the email canvas (a 360 px white box, "Open it" button) with no device frame, dimmed app, close control or position; push/SMS/social previews are single cards. Preview frames (R16) unmet for 3 of 6 channels. | major | M-3 |
| 4 | Designer drafts ignore the brief: SMS and social echo the sentence, in-app and email return a stock layout with the placeholder "Write the offer in one sentence." and no preheader, 2 checks open on arrival. | major | G-1 |
| 5 | No master-and-adapt: "Adapt to channels" opens the old 4,000 px Compose page with an 18-name message picker; A/B/C versions are still separate messages. | blocker | M-2, R1-U1, R1-U2 |
| 6 | Approvals: 19,892 px (35,581 px on phone). "Decisions" renders the 18 suggestions under the 2 decisions and every card prints Because/Change/Affects/Cost/Undo twice. Phone cards put a wall of detail before the buttons. | major | N-1, M-14 |
| 7 | Create paths are inconsistent: rail "+" offers 7 types, Content > New 12, palette resolves none of "new form", "new email", "design an sms", "publish site". Form from "+" opens an existing live form's editor under the new-form panel. | major | N-2, N-3 |
| 8 | Content > Library is one 4,177 px flat grid of 72 cards: 45 blocks and 6 images drown 18 messages, 1 site, 2 forms; no list view, no thumbnails by type grouping, no "my work" default. | major | N-4 |
| 9 | Data: connectors stop at Shopify, Email, SMS; warehouse/ads sources are text under "Coming next". The reject queue holds sync errors, not rejected rows; all three contracts say "No rules yet". | major | M-8, M-9 |
| 10 | Campaign plan is still a five-channel form with a hard-coded product list, no "what kind of send" first, no holdout, no staged rollout; a "Weekend sale" drafts as a 15-day campaign. | major | M-5, R1-U7, R1-S4 |
| 11 | Forms are strong but not wired through: no consent-to-audience trace, "Where it is used: not on any landing page" for a form that a site page embeds; counts disagree (51 vs 54, v1 vs v2). | major | N-6, M-6 |
| 12 | Site headline says "8 pages", the tree "5 pages"; Home shows "testing" without a result; page test needs "about 4,226 each" at 67 visitors, with no agent proposing a better test. | minor | N-7 |
| 13 | Phone: tabs now show a chevron (fixed), but Content has 90 targets under 32 px, Agents 77, Content is 14,097 px, studio has no palette access. | major | N-12 |
| 14 | Agents are present in Data and Forms (Architect, Designer proposals) but absent in the studio, site editor, journey editor and campaign plan: one "Ask the agent" line, no proposals beside the work. | major | G-2..G-6 |
| 15 | Experiments exist twice (Campaigns > Experiments and Results > Experiments); both empty in the sample, so stages, power, decide cannot be seen. | minor | R1-I6, M-12 |

---

## 1. Round-1 items: status

Fixed (verified live):

| Round-1 id | Was | Now |
|---|---|---|
| I-1 / PRODUCT.md rail | 10 rail items incl. Plan | Rail is New, Home, Goals, Approvals, Campaigns, Audiences, Data, Content, Results, Agents + Search/Help/Claude/Settings. Plan is Goals "Budget and scenarios" (`r-goals.png`). |
| I-2 landing pages as a tab | Tab with one page | No Landing tab; Site, Form, Landing page, Block are Library types (`content-new.png`). Remaining issue: N-9. |
| I-3 / S-3 design front door | Editor only from a message | Content > New opens a studio for Email, SMS, Push, In-app, Web pop-up, Social, Ad (`studio-*.png`). Remaining: M-2, M-3. |
| S-1 forms do not exist | None | Form builder, Responses, Results, Share, consent block, reviewer gate, templates (`form-new.png`, `formL-*.png`). |
| I-4 Approvals triplicated | 3 homes, 3 counts | One rail Approvals, badge counts blocking items only (2), Home says "2 decisions and 18 suggestions". Agents has no Approvals tab. Residual: N-1. |
| I-5 Plan / calendar duplication | Two calendars, Plan rail item | One calendar in Campaigns (Week/Month/Quarter, By channel/By goal). |
| I-7 Settings junk drawer | 14 sections | 8 sections (Workspace, Appearance, People, Sending and domains, Notifications, Developers, Audit log, Usage); consent moved to Audiences, data to Data (`r-settings.png`). |
| I-8 14 agent cards for 11 roles | Duplicates | Team shows "12 roles"; hand-offs collapse to "3 times, since 5 days ago". Residual: the Activity filter still lists "Lifecycle Manager (tune send times)" and "(rest over-messaged people)" as separate agents. |
| U-14 / MOB-2 tab clipping | "Landing p" clipped | Tab rows scroll with a chevron cue (`m-data.png`). |
| U-9 journey canvas cramped | Clipped strip | Canvas fills the width with minimap, zoom, keyboard help (`cd-Journey_and_co.png`). Residual: N-10. |
| S-4 channels hard-coded | 5 only | Ad types and in-app/pop-up exist in the studio; the campaign plan is still 5 (M-5). |
| U-15 report builder | One measure | Measure, breakdown (10), period, compare, chart, table, CSV (`reports.png`). Residual: no filters row (S-9). |
| C-9 sample mode kills exploration | Controls disabled | Data, forms, sites, Share and Publish are explorable; Share says what is preview-only. |

Remaining (still true, cite round 1):

| Round-1 id | Status | Evidence |
|---|---|---|
| U-1, U-2 Compose is a 4,000 px page; versions are separate messages | Remains. "Adapt to channels" opens it (`adapt.png`). | M-2 |
| U-3 Preview by channel is repetitive strike-through rewrites | Remains in Compose; not re-checked in studio. | adapt.png |
| U-4 inline New panels push content | Remains and worsened: New picker, New SMS panel and New form panel all stack above a 4,500 px library (`new-SMS.png`). | N-4 |
| U-7 plan form: two primary buttons, 24-item select, five channels | Remains (`cp-plan.png`). | M-5 |
| U-8 campaign detail tabs | Improved to 6 tabs; Journey and Content merged into a 2,590 px tab (`cd-Journey_and_co.png`). | N-10 |
| U-11 Offers "None yet" under the suggestion with "Used by older campaigns 4" | Remains: Offers 0, four older offers set on campaigns, not objects (`offer-new.png`). | S-8 |
| U-12 audience builder opens with the whole base and no conditions | Remains: "6,000 people, No conditions yet" (`aud-builder.png`). | S-6 |
| U-16 "Email returns 108.3x on $332" next to "-15% (range -56% to +62%)" | Remains on Results Overview. | S-10 |
| U-17 Experiments empty state | Remains: "No tests yet" in both Campaigns and Results; no seeded test. | M-12 |
| U-6 studio palette lacks Form, Video, Countdown, Menu, Social follow | Remains for email and page (`studio-check.png`). Form block exists only in the site editor. | M-4 |
| U-18 agent cards repeat "Finished: ..." | Not seen; cards now show duties and status. Fixed. | |
| C-3 tabs vs buttons on Agents/Settings | Remains: Agents Team/Activity/Guardrails are buttons with no role=tab (measured: role null). | N-11 |
| C-1 page chrome | Improved but Data, Approvals and Agents use a 56 px title, Content a 28 px title with a different action row. | N-11 |
| C-5 five preview components | Now more: Compose cards, devices drawer, campaign variants, SMS bubble, push lock screen, social card, site wireframe. None shared. | M-3 |
| A-1, A-2, A-3 agents absent where work happens | Partly: Designer/Architect appear in Forms, Data. Still absent in studio/site/journey. | G-2..G-6 |
| A-10 memorable agentic moment on Home | Home headline "Your goal is waiting on your decision." with a decision card is good, but "What the team did: The team has not changed anything in the last day" is the only agent-work block and is empty (`r-home.png`). | G-8 |

---

## 2. Unmet MUST requirements (verified in the live app)

### 2.1 sites-and-design.md

**M-1 R5 (MUST): pages edited in the studio canvas, one editor.** [blocker] Site > Pages > click "Trail guide" opens an inline
"Sections" list (Hero, Form, with Up/Down/Remove, text fields, a select for button link, "Motion when it appears") beside a
wireframe preview in which the form is a dashed box "A form: trail-guide. Visitors see it here." Tabs: Sections, Search and sharing,
Phone and tablet, More. Not the studio canvas; no drag, no click-to-edit on the preview, no Layers, no Code. Fix: "Edit page"
opens the studio (`kind:'page'`) at desktop/tablet/phone, with site header/footer locked as shared sections, the five old block
types as saved sections, and a real form render. Role: Designer. Evidence: `site-page.png`, `dk-site.png`.

**M-2 R17 (MUST): master and adapt.** [blocker] "Adapt to channels" on any message card navigates to
`#content?messageId=…` (the Compose page of round 1: message list of 18 names, merge tokens, blocks with Swap, "Preview by
channel (each channel gets its own version, rendered from this message)"). Editing the offer once does not list the versions it
would change or a per-version diff; "Holiday Gift Guide: gifting (A)" and "(B)" remain separate messages. Fix: master creative
with a "Versions" rail (Email, SMS, Push, Social, Pop-up, Ad) showing which fields are inherited vs overridden; a master edit
proposes a diff per version (agent); versions A/B/C become variants inside one message. Role: Designer + Copy Drafter.
Evidence: `adapt.png`, `r-content-Library.png`.

**M-3 R16 (MUST): preview frames per channel, always visible.** [major] Observed: SMS single grey bubble (good segment math);
push iPhone/Android/Collapsed toggle (good); social a single card; in-app and web pop-up show the email canvas at 360 px with no
device frame, dimmed app, close button, placement or landscape; no dark-mode toggle in email preview; no lock-screen expanded for
SMS. Fix: one `ChannelFrame` component used by studio, Compose, campaign variants and approvals. Role: Designer.
Evidence: `studio-Inapp.png`, `studio-Socialpost.png`, `sms-draft.png`, `studio-Push.png`.

**M-4 R14 (MUST): studio gallery and New design from any channel.** [major] New covers all channels, but there is no gallery: no
thumbnails of templates, no recents inside the studio, the in-app "Starter: A layout to change" is one tile. "Ad 0" and
"Landing page 0" appear as filters with nothing in them, so a marketer cannot see what exists. Studio state is not in the URL
(`#content` while a design is open; Back arrow has no unsaved indicator). Fix: Library type "Ad" shows search and display ads;
templates gallery with thumbnails per type; deep link `#studio/<id>`. Role: Designer. Evidence: `content-new.png`,
`new-SMS.png`, `studio-Ad.png`.

**R6 (MUST) forms, R7 (MUST) preview and restore, R9 (MUST) SEO.** Mostly met in the sample: version list with Restore, "Make a
preview link", Search and sharing tab, redirects and sitemap collapsed under Publish. Unverifiable: SERP card and OG preview
(not opened), custom domain behind "Your own web address". Evidence: `site-Publish.png`.

**M-4b R19 (MUST) brand kit v2 into studio.** [minor] Studio inspector still carries its own six brand colours and five system
fonts (Georgia, Arial, Verdana, Trebuchet, Courier) instead of the Brand book fonts and logo variants; edits there diverge from
Brand. Evidence: `studio-check.png`. Role: Designer.

**R23 (MUST) page analytics tied to goals.** Met at site level (visits, sign-ups, conversion per page, "Where visits come from");
page header sentence present ("21 sign-ups from /trail-guide (12.7%)"). Gap: no drop-off by scroll depth and no goal link.
**R24 (MUST) variants wired to the Experiment Lead.** Site page tests exist ("Home headline … testing") with a fixed horizon; no
email/push/ad variant test from the studio and no Experiment Lead proposal visible. See G-5.

### 2.2 forms.md (F1-F5, L, S, A, C, I, T, E)

Met in the live UI: F1 (object, status, versions), F2 (13 types + more), F3 (live-preview builder, hidden fields), F4 (layout
choice, auto), F5 (describe a form, 8 templates), L1/L2 (rules, limits), L5 (hidden fields), S1 (inbox with status, source,
filters, CSV), C1/C3/C5 (unticked consent, reviewer gate "wording passes"), A1/A2 (views, starts, submit rate 21%, "Where people
leave" bars with table view), A3 (3 ordered, $479 credited, 0 unsubscribed), I1 ("40 new people and 11 people we already knew"),
E1 (hosted address). Not met or not verifiable:

**M-6a S2 (MUST): each submission shows "what happened".** [major] Responses table shows WHEN, WHO (masked), ANSWERS, FROM,
STATUS only (`formL-Responses.png`). No profile link, no consent recorded, no journeys entered, no before/after. Fix: row opens
a drawer with the person link and the outcome list. Role: Lifecycle Manager (outcome), Data Architect (before/after).

**M-6b T2/T3 (MUST): "submitted form" trigger and audience condition.** [major] Share says "Nothing starts when someone sends it
yet. Ask the Lifecycle Manager to wire a welcome, or add a program in Campaigns" and offers only "Save the people who sent it as
an audience". No "Add welcome journey" action on the form, no form entry in New program. Fix: one button "Send a welcome when
someone submits" (Lifecycle Manager proposal with preview), form trigger in the journey Entry panel. Evidence: `formL-Share.png`.

**M-6c E2 (MUST): form block on pages shown in "Where it is used".** [minor] "Trail guide sign-up" is embedded in the live
/trail-guide page, yet Share says "Not on a landing page, so it is unused" (landing pages = old system, N-9). Fix: where-used reads
site pages. Evidence: `formL-Share.png` vs `site-page.png`.

**M-6d I3 (MUST): field mapping visible in the builder.** [minor] Builder shows "EMAIL · SAVED TO EMAIL", good; no type
compatibility check or "create new attribute" affordance seen; no Data model link per field. Role: Data Architect.

**S6/C4/L4 (unverifiable).** Retention field exists ("Keep answers for (days)"); region-aware consent, prefill and signed links
sit inside the collapsed "Logic, steps, limits, theme and translations" and were not run in the sample.

**Data hygiene on forms.** "Responses (51)" vs "54 responses" (spam included), "Live version 1" vs "Reviewer: passed version
2", Designer proposes removing "Phone number" but the proposal is a button "Review change" that jumps back to the library top.
Role: Designer. Evidence: `formL-Responses.png`, `formL-Share.png`, `form-new.png`.

### 2.3 data-management.md

**M-8 S2 (MUST): connector contract v2 / S4 file source.** [major] Three connectors (Shopify, Email service, SMS service).
Snowflake, BigQuery, Databricks, Postgres, S3/GCS, Meta Ads, Google Ads are "Coming next, not available yet". CSV exists
under "Bring in a file (CSV)" (collapsed; not run). Best-in-breed (Segment, Hightouch, Braze CDI) starts with the warehouse.
Fix: ship at least one warehouse or HTTP/SFTP source in sample with a test, schema discover, cursor and primary key per stream
(the Shopify card already shows "customers into people · cursor updated_at · key id"). Role: Data Architect.
Evidence: `r-data-Sources.png`, `data-mapping.png`.

**M-9 Q1/Q2/Y1 (MUST): contract per source, quarantine reject queue, run history.** [major] Quality shows three contracts "No rules
yet" with Observe/Quarantine/Block, but the "Reject queue" contains two rows that are source-health messages ("Last sync was 9
hours ago"), not rejected records, with a Retry button. Run history was not found on Sources (behind "Mapping, runs and schedule";
the panel showed mapping and no run list in the first screen). Fix: the reject queue shows rows with the failed rule and
Replay; sync health is its own list; "Generate from observed rows" runs on open and proposes contracts. Role: Data & Deliverability
Steward. Evidence: `r-data-Quality.png`.

**M-10 L1/L2 (MUST): used-by and impact before change.** [major] Model table "Used by": Email, Name, Phone, State, Age "Nothing
yet" although Email gates every email send and Age feeds audiences in the sample; only Region (2), Loyalty (1) and consent
fields show counts. Used-by omits consent gating, forms (the Trail guide form maps to email, first_name, phone) and destinations.
Fix: include forms, consent, destinations, studio personalisation tokens; "removing this affects" preview. Role: Data Architect.
Evidence: `r-data-Model.png`.

**M-11 G4 (MUST): retention per object and a dry run.** [minor] Governance says "No retention limit is set" and sends the user
to Settings > Compliance and sending, which no longer exists (Settings has 8 sections; consent is in Audiences). Dead pointer.
Fix: retention table on Governance with dry-run counts. Also "A one-time reveal of a masked field is not available yet" (G3).
Evidence: `r-data-Governance.png`.

**D1/D2/D3 (MUST) destinations.** [major] "Nothing leaves this workspace yet"; CSV and Webhook listed. No preview/dry-run
count, no test sync, no sync log could be seen because none exists in the sample. Fix: seed one webhook destination with a
run log and one rejected row so the pattern can be seen and tested. Role: Data & Deliverability Steward.

**M1-M5, T1-T3, I1-I4, S1.** Met enough to use: typed fields, 5 objects incl. custom (Products, Loyalty membership), relationships
(4), events and computed traits (collapsed), mapping table with transforms and "Sure?" confidence, identity order with unique
flags, merge policy, "Try two records", source status words with next action. The sample has no emails ("Not in the sample") so
identity cannot be exercised on real values.

### 2.4 channels-lifecycle-refresh.md

**M-5 CMP-1, CMP-2, CMP-3 (MUST): campaign start question, holdout, staged rollout.** [major] "Plan a campaign" opens the form (name,
goal, product focus, audience, budget, dates, 5 channels, tone, offer, learned-from). "What kind of send is this?" exists but
is inside the Budget and limits tab, after creation. No holdout field in the brief and no rollout control. The sample Weekend
sale drafts with dates Dec 2 to Dec 16 (15 days) and a three-way email split fixed at 20/50/30. Fix: ask the send kind first
(conversation with the Campaign Manager), then show holdout and rollout in Details; infer dates from "weekend". Role: Campaign
Manager. Evidence: `cp-plan.png`, `cp-plan-drafted.png`, `cd-Budget_and_lim.png`.

**CMP-4, CMP-5.** Limits panel is in Budget and limits (met). One status vocabulary: Home "Needs your decision / Behind",
Results "Behind / Missed", Goals "Needs your decision"; campaign "Draft" and Agents "Waiting on you". Consistent enough; the Agents
status words ("Idle, nothing due", "Check", "Fine") differ from AGT-3.

**M-7 JRN-1..JRN-4 (MUST).** [minor] Present in the Add a step list ("Goal check", "Send in the best channel", "Wait until",
"Split by engagement", "Add to an ad audience", "Call a webhook"). Unverified: JRN-3 per-step cap/quiet/no-consent behaviour and
JRN-8 re-entry sentence were not found on first view (inside "Goal and exit events", collapsed).

**AUD-1 (MUST): audience builder is a panel with a live count and sampled people.** [major] Builder opens with "No conditions
yet", "6,000 people, 100% of 6,000", 12 charts, and does not show people. Fix: open with the agent's best guess or the sentence
box; show a sample of 5 people and the delta. Role: Audience Strategist. Evidence: `aud-builder.png`.

**AUD-2/AUD-3/AUD-4.** "Use in campaign" exists; ad-platform sync object (match rate, hashing keys) not found; "Fixed list" pill
not verified. Destinations on Data say Meta/Google are "Coming next".

**OFR-1..OFR-3 (MUST).** Met in the form: BOGO, spend over, tiers, first order only, margin floor math. Not seen: stacking and
priority table across active offers (OFR-3), unique code pools with fraud limits. "Offers 0" even though four offers are used by
campaigns (S-8).

**CHN-1/CHN-4 (MUST).** SMS composer shows segments, UCS-2 warning and STOP language, locked opt-out (met). CHN-1 channels list:
no MMS or web push as first-class channels; "Send with a picture (MMS bills as 3 segments)" is a checkbox. CHN-3 quiet hours: not
visible in the SMS composer.

**PAD-1..PAD-3 (MUST).** No paid campaign object: Social ads and Web ads are plan channels with budget; no objective, learning
state or platform pacing note (Ad studio is creative only). Role: Campaign Manager + Budget Pacer.

**PLN-1/PLN-2 (MUST) one calendar with cap pressure.** One calendar (Week/Month/Quarter, by channel/by goal). Cap pressure per day
not seen. Evidence: `r-campaigns-Calendar.png`.

**APR-1..APR-4 (MUST).** APR-2 met (badge counts blocking). APR-1 not met: default view mixes blocking and suggestions in one
19,892 px list; see N-1. APR-4 "request changes applied by the owner agent as a diff" exists for message review ("Request
changes"); not verified end to end.

### 2.5 platform-analytics-agents-refresh.md

**M-14 MOB-1 (MUST): Approvals phone layout is decision-first.** [major] At 390 px the first card prints headline, rationale,
Impact, undo text, then a bordered "Because / Steps / Affects" panel; the Approve button is below the fold. Page is 35,581 px.
Fix: question, two answers, cost, undo line; everything else in Details; filters in a bottom sheet. Evidence: `m-approvals.png`.

**M-12 RES-4/RES-5/RES-6 (MUST): experiment record, stages, method statement.** [major] Cannot be verified: Campaigns > Experiments
and Results > Experiments are empty ("No tests yet"). The site page test card states the method ("fixed horizon, read once") which
is good. Fix: seed one running and one decided experiment in the sample; Results shows read-only, Campaigns authors (remove the
duplicate tab or make Results link only). Role: Experiment Lead. Evidence: `exp-new.png`, `r-results-Experiments.png`.

**RES-1, RES-3.** RES-1 met (honest "Not proven yet … between -$178k and $44k"). RES-3 shared range chip row: Overview has
Range + "More filters"; Reports uses its own Period control; Funnels/Cohorts have separate controls (screens differ).
**RES-2** definition cards: `?` glyphs are present; not each metric label opens one.

**CUST-1 (MUST) customer header.** [minor] Profile header: "Lapsed?, last order 470 days ago. 1 order, $141 spent." plus channel
summary; no status chip with reason, no predicted next order or value range ("Not enough history"). CUST-2..4 met (tabs
Activity, Audiences and journeys, Predictions, Orders, Agents; grouped timeline "Show each one"; filters Everything/Messages/Orders/
Agents). The `?` glossary mark sits inside the headline sentence. Evidence: `aud-profile.png`.

**AGT-1 (MUST) one Agent session object.** [major] Cards say "Open session"; sessions and "Run history" (Activity) coexist; typed
activity (note, action, question, result, error) not distinguishable in the Activity stream (all rows are "Campaign Manager · 3h
ago · How it decided"). **AGT-2** tabs reduced to three (Team, Activity, Guardrails), but they are buttons, not tabs (N-11).
**AGT-4** repeated hand-offs collapse with a count; no resolution state or age shown beyond "since 5 days ago". **AGT-5** Activity
filter lists "Lifecycle Manager (tune send times)" as an actor.

**SET-1/SET-2.** SET-1 grouped nav partly met (8 sections, flat list, no group headings, Reset in the list). SET-2 one Autonomy
page: Settings links "What agents may do alone: Agents, Guardrails" (met).

**NAV-1 (MUST) palette verbs per object.** [major] Palette resolves "pause" (campaign verbs, good), "create segment" (New
audience), "open data model" (Data) but "new form", "new email", "design an sms", "publish site" fall to "Give to the Planner".
Fix: add create verbs for every New type; "open <object>" for forms, sites, designs. Role: Planner. Evidence: `palette-form.png`.

**NAV-2 URL vocabulary.** Hashes are `#goals #approvals #campaigns #audiences #data #content #results #agents` (met), but
Content states use opaque query strings (`#content?new=true&tab=forms`, `?siteId=st-1&tab=sites`, `?messageId=…`) and the studio
has none (M-4).

**HELP-1.** Help opens as a dialog with Help for this screen, Shortcuts, Glossary, Walkthroughs, Product tour, Getting started;
"Try this" button not verified. **HOME-3** "What the team did": empty with "has not changed anything in the last day" while Recent
agent work below lists 6 items; two blocks answer the same question (N-5).

---

## 3. New bizarre or awkward UX from Phase 8

**N-1 Approvals is one 19,892 px scroll with duplicated card bodies.** [major] Route #approvals > Decisions. 2 decisions then
"Content to review" and 18 suggestion cards, each with a card (Why, Expected impact, Guardrails, Changes) and a second detached
panel repeating Because, Change, Affects, Cost, Undo, Edit, Not now, Comments, Who did what. Tabs "Needs you 15 / Applied by agents
37 / History" are in the DOM and mislabel counts (15 vs "18 suggestions" vs 2 decisions). One suggestion shows "+$1 revenue over 3
days ($0 to $1) · confidence 80%" (UX-STANDARD bans uncalibrated confidence). Fix: list rows (one line each) that expand; decisions
first; suggestions grouped per agent with bulk approve for low-risk; drop the second panel. Role: Planner (owns the queue); each
proposing agent owns its row copy. Evidence: `r-approvals-top.png`, `r-approvals-mid.png`, `m-approvals.png`.

**N-2 Three different create menus.** [major] Rail "+" lists Goal, Campaign, Message, Landing page, Form, Audience, Report. Content
> New lists Message for every channel, Email, SMS, Push, In-app, Web pop-up, Social post, Ad, Landing page, Site, Form, Block. Palette
lists neither. PRODUCT.md section 2 says "+" is the type picker. Fix: one picker component, used by "+", Content New and
palette; add Site, Email, SMS, Push, Ad, Block to "+" (grouped Work / Content). Evidence: `new-menu2.png`, `content-new.png`,
`palette-form.png`.

**N-3 New form opens an existing form.** [major] Rail "+" > Form or Content > New > Form lands on `#content?new=true&tab=forms`
showing the "Describe the form you need" panel stacked above the live "Trail guide sign-up" editor, its tabs and a "New form"
primary button that duplicates the page action; Cancel leaves the old form open. Fix: a new draft opens alone; the form list is
the left list. Evidence: `form-new.png`.

**N-4 Content Library is a dump.** [major] 72 items in one grid: 18 messages with A/B/C variants as separate cards, 45 blocks
(headline, body, button each a card with a "Where it is used" link), 6 images, 1 site, 2 forms; filter chips in one row; "Folders",
"Snippets, product feeds, find and replace, rich text", "Saved views and export", "Content calendar", "Kits" as collapsed bars above
and below. New panels push the grid. Fix: default view "Things you ship" (messages grouped by campaign with variants inside,
forms, sites, designs); blocks and images behind "Parts". List view with columns. New as a drawer. Role: Copy Drafter (blocks),
Designer (designs). Evidence: `r-content-Library.png`, `new-SMS.png`.

**N-5 Home double-answers.** [minor] "Since you were last here" (3 underlined links), "Goals", "Pinned (empty)", "Revenue this month",
"What the team did (empty)" and "Recent agent work (6 rows)". Fix: delete "What the team did" or merge with Recent agent work; hide empty
Pinned. Evidence: `r-home.png`.

**N-6 Counts and versions disagree.** [minor] Site 8 vs 5 pages; form 51 vs 54 responses; "Live version 1" vs "Reviewer passed
version 2"; Home says 18 suggestions, Approvals "Needs you 15". Fix: one selector per count, contract test (extends CMP-5).
Evidence: `site-0.png`, `formL-Responses.png`, `formL-Share.png`.

**N-7 Nested tab strips and rail identity inside Content.** [minor] Content has Library/Brand/Assets/Insights tabs; opening a site
adds Pages/Shared/Collections/Publish/Results below while "Library" stays selected; opening a form adds Build/Responses/Results/Share;
within a page, Sections/Search and sharing/Phone and tablet/More. Three tab strips deep, as in round-1 I-6. Fix: object pages
get a header with breadcrumb (Content / Sites / Fernway) and one tab strip. Evidence: `site-page.png`.

**N-8 "Up / Down / In / Out" text buttons.** [minor] Page tree, form fields and header links reorder with text buttons; drag handles
exist on form fields only. Disabled ones look like links. Fix: drag with keyboard handle (F3 already specifies), "Indent/Outdent"
icons with tooltips. Evidence: `site-0.png`, `form-new.png`.

**N-9 Landing page vs site page.** [major] New > Landing page is "A page for a message" (select of 18 messages, "Draft the page");
library filter "Landing page 0"; Site pages live separately with their own editor; a form's "Where it is used" reads only the
old landing pages. A marketer cannot tell which to use. Fix: retire "Landing page" as a type; New > Page asks "add to which
site (or a new one-page site)?" and uses the studio. Role: Designer. Evidence: `new-landing.png`.

**N-10 Campaign detail: one 2,590 px tab for Journey and Content.** [minor] Canvas at 60% with ~80 px nodes and half the frame
empty; three stacked "Worth a look" notices ("5248 people are also in the live program …", i.e. the whole base, for Welcome and
Post-purchase); then Variant lists with score rings, "New variant" and "Design" per variant. Fix: collapse overlap notices into
one line with a count and "Set priorities"; canvas fits to content. Role: Lifecycle Manager. Evidence: `cd-Journey_and_co.png`.

**N-11 Inconsistent chrome and roles.** [minor] Agents Team/Activity/Guardrails and Settings sections are buttons with no tab role
(measured); Data and Approvals and Agents use a 56 px title, Content/Forms a 28 px title with a different action row; primary action
placement differs (Home top right, Content beside tabs, Data top right "Look at 3 things" plus a link). Fix: one `PageHeader`
and `Tabs` component. Evidence: `r-agents.png`, `r-data.png`, `r-content-Library.png`.

**N-12 Phone.** [major] Measured at 390 px: page width never overflows; Content 14,097 px with 90 targets under 32 px, Agents 12,094
px and 77, Data 16, Home 15, Approvals 12; Results, Data and Audiences tab rows scroll (cue present). Studio phone: toolbar wraps
to two rows, the Add palette is replaced by "Preview / Settings" tabs and cannot add a block; the CTA placeholder "Write the offer
in one sentence." is the only offer affordance. Evidence: `m-studio.png`, `m-content.png`, `m-agents.png`.

**N-13 Draft placeholders shipped as content.** [minor] Studio email draft contains "Write the offer in one sentence." and two
"Choose a product" slots; SMS draft sets Link address `https://example.com/`; social draft says "No picture"; in-app draft says "Pick up
where you left off. Open it". An agent should leave nothing a person must delete. See G-1. Evidence: `studio-check.png`,
`sms-draft.png`.

**N-14 Sample-mode seams.** [minor] "This is the sample workspace" labels appear on Data, Settings, Share, Results; the Settings
"Create your workspace" and Assets upload ("stay in this tab and are not saved") break flows halfway. Acceptable for sample, but add
a single global affordance ("Try it with your data") rather than per-page notes. Evidence: `r-content-Assets.png`.

**N-15 Test sends on a draft.** [minor] A newly created draft campaign shows "Test send to the seed list: Sent each of 8 messages to the
5 seed addresses. Campaign Manager, just now" and "Legal approved: Read 8 messages … just now", while the Overview says "Agents never
change drafts". Checks that finish instantly on creation read as theatre (CLAUDE.md rule 9). Fix: show "Ready to run" and run on
schedule request. Role: Campaign Manager. Evidence: `cd-Readiness.png`.

---

## 4. Shallow spots vs best-in-breed

**S-1 Sites vs Framer.** [blocker]
Have: site object, page tree with nesting, shared header/footer, components with variants, collections from the catalogue (24
products, 21 drafts to approve), publish checklist with reviewer, preview link, versions with Restore, schedule publish, redirects
and sitemap, page tests, per-page visits.
Wall: no canvas (M-1), no breakpoints editing (the "Phone and tablet" tab is a settings list), no interactions or effects
beyond a 3-value "Motion when it appears", no CMS template editor on a canvas ("The page each item makes" is a form), no
page thumbnails in the tree, no localisation switch on pages, no pinned comments, no custom-domain flow verification
(collapsed). Fix: studio for pages (Designer); page tree with thumbnails and drag (Designer); where-used on components
(Designer). Evidence: `site-0.png`, `site-Collections.png`, `site-Publish.png`.

**S-2 Forms vs Jotform and HubSpot/Marketo.** [major]
Have more than expected: rules, steps, hidden fields, consent block, reviewer, spam held back, field-level drop-off.
Wall: builder has no drag between pages (Steps) or theme preview beyond accent and radius; no payment, signature, file upload,
appointment or product-list fields in the palette (More question types not opened); no conditional-logic visual (rules are a
list under a collapsed Details); no integration pickers (Marketo "form field to lead field", HubSpot "form submissions to
lists"): the closest is "Save the people who sent it as an audience"; no embed-snippet preview was opened (E1 AC); no A/B on a form.
Fix: rule builder as sentences with a preview; "When someone submits" connectors (welcome journey, tag, audience, owner
notification, webhook); template gallery with thumbnails. Role: Designer, Lifecycle Manager. Evidence: `form-logic.png`,
`formL-Share.png`.

**S-3 Studio vs Canva / Braze / Klaviyo.** [major]
Have: 7 channel editors, constraint engine for SMS (GSM/UCS-2), push bytes, search ad strength (14/15 headlines, pins), social
aspect ratios, email checks (preheader, picture width, Fix all), phone/tablet/desktop, layers, code, agent line.
Wall: no preview as a named person ("Preview as Sam" exists in campaign content only), no dark email preview, no pinned comments,
no component/saved-section management beyond a hint "Select a section and choose Save", no image generation or crop-by-focal-point
in the editor, no video or countdown, no social carousel or multiple posts, no per-network caption tailoring (one textarea), no
asset picker with thumbnails (a native select "No picture"). Fix: asset picker modal with thumbnails and focal crop (Designer);
network tabs for social that rewrite captions (Copy Drafter). Evidence: `studio-Socialpost.png`, `studio-Ad.png`.

**S-4 Campaigns vs Braze Canvas / Iterable / Klaviyo flows.** [major] Journey canvas is capable (13 step types, copy/paste, tidy,
minimap, keyboard) but the first-view nodes are tiny, branches show no per-branch share until live ("0 in step"), "What would
have happened last month" is collapsed, and a campaign has no variant-level holdout reporting. Plan flow is a form first.
Fix: see M-5, N-10. Role: Campaign Manager, Lifecycle Manager.

**S-5 Data vs Segment / Hightouch / Fivetran.** [major] Sources: three connectors, no schema discovery for a warehouse, no
field-level sync preview of "before and after" in the Sources card (mapping table has Sure?), no per-run diff. Destinations:
none live, no sync log. Quality: freshness chart is good; volume only for orders; no schema-drift timeline though "3 fields arrive
and are not modelled" is a drift signal. Fix: M-8, M-9; add a "Schema changes" feed. Role: Data Architect, Steward.

**S-6 Audiences vs Klaviyo / Braze segments.** [major] Builder (U-12 remains); Upload a list (not reachable from this route in my
run: no button named "Upload a list" on the Audiences tab); no predictive audience builder with named models beyond Propensity/Churn/LTV
charts; Overlap tab is a single view; consent tab good (Show history, Suppress, Remove). Fix: sentence-first builder, sample people.
Role: Audience Strategist. Evidence: `aud-builder.png`.

**S-7 Results vs Amplitude / Looker.** [minor] Reports has measure, breakdown, compare; no filter, no second measure, no chart type
choice, no pivot. Dashboards are three templates "Use CMO weekly". Funnels/Cohorts exist. "Why did this move?" sits on every alert
and chart (good). Fix: filters row and "Add measure"; Analyst drafts the report from a sentence (the Reports tab does "Ask for a
report in a sentence"). Role: Insight Analyst. Evidence: `reports.png`.

**S-8 Offers.** [minor] "Offers 0 / None yet" above "Used by older campaigns 4": offers are not objects. Make "Convert to offer"
one click on each older card; stacking table (OFR-3). Role: Campaign Manager. Evidence: `offer-new.png`.

**S-9 Approvals vs Asana/Linear inbox.** See N-1.

**S-10 Results headline scales.** [minor] "Email returns 108.3x on $332 of spend" (credited) beside "-15% (range -56% to +62%)" holdout.
Fix: one measure per sentence. Evidence: `r-results.png`.

**S-11 Settings and Sending.** [minor] 8 sections but "Sending and domains" still carries sending mode, test sends, domains,
footer; Workspace shows "Data retention" and "Export and import" next to Measurement. Fine for now; add group headings (SET-1).

---

## 5. Agentic gaps (where an agent should do or offer the work)

**G-1 Designer drafts do not use the brief or the brand.** [major] SMS: appends "20% off winter layers this weekend, ends Sunday"
+ "{link}" with example.com; Social: copies the sentence into the post, no picture chosen from the library; In-app: stock title;
Email: stock "Trail season starts now" with no preheader. Expected: audience-aware copy in the brand voice, picture from Assets, a
link from the campaign, passing checks, plus two alternatives. Role: Designer + Copy Drafter (+ Brand Reviewer before it appears).

**G-2 Studio: "Ask the agent" is one line.** [major] No suggestions on open ("2 to check" is a pill), no "Fix all" proposals as agent
work, no "adapt to SMS and push" offer after email save, no accessibility/contrast pass. Fix: on open, the Designer shows
three proposals (shorten hero, add preheader, adapt to SMS/push) as cards. Evidence: `studio-check.png`.

**G-3 Sites: Designer proposes, then waits.** [major] The site card says "drafted by the Designer"; "1 suggestion" under Publish is
collapsed; there is no "Designer proposes: add a returns FAQ to /shop" or SEO fixes applied as a diff; the Reviewer pass is one
line. Fix: a "Proposals" strip on the site header (Designer, Insight Analyst: a poorly converting page). Evidence: `site-Publish.png`.

**G-4 Forms: the Designer's single proposal is a text link.** [major] "Designer proposes removing Phone number … Open its results to see
why, then decide" with a Review change button: should show the 34% completion, the drop-off bar, the predicted lift and Approve
inline. Also no agent wires the welcome journey (M-6b) or maps new fields (Data Architect). Evidence: `form-new.png`.

**G-5 Experiment Lead absent from creative.** [major] No "Test this subject line/headline/pop-up" action in the studio or message,
no experiment seeded; Experiment Lead only appears as an approval ("Move traffic off a losing headline"). Fix: "Test this" on any
headline; Lead proposes the design with power. Evidence: `r-approvals-mid.png`, `exp-new.png`.

**G-6 Journey and plan: agents are labels.** [major] Plan a campaign: the Campaign Manager answers a form with "Draft plan". The
journey editor has no "Ask the Lifecycle Manager to add a win-back branch" and overlap notices are static. Fix: a sentence box on
the plan page ("tell me about the campaign") that fills the form as a preview; journey step suggestions. Role: Campaign Manager,
Lifecycle Manager.

**G-7 Data Architect is good but passive.** [minor] One proposal banner and a "Review the mapping" button; does not offer to generate
contracts ("No rules yet" for 3 sources), classify "Unreviewed" fields, or propose retention. Fix: three standing proposals:
contracts, retention, drift. Role: Data Architect.

**G-8 Home does not show agents working.** [major] The ten-second test passes for goals and decisions but not for agent work: "What the
team did" is empty; Recent agent work is 5 days old (the newest item is "yesterday"). With live data, the Planner/Designer could
show "Designer drafted the Gift guide waitlist form 3d ago" as a done item with Undo. Fix: fold Recent agent work into "What the
team did" with Undo state. Evidence: `r-home.png`.

**G-9 Approvals do not batch.** [minor] 18 suggestions with one Approve each; low-risk reversible ones ("Draft: …(always-on)", "Can
be undone until the first send") should be "Approve all 11 low-risk drafts". Role: Planner.

**G-10 Brand & Compliance Reviewer loop.** [minor] The same hand-off ("copy promises a free gift but the offer is no offer") repeats
3 times over 5 days with no owner resolution; the Designer should fix or ask. Role: Designer. Evidence: `r-agents.png`.

**G-11 Palette is not agentic for creation.** [major] NAV-1: "new form", "design an sms" go to the Planner as free text; they should
open the right draft panel pre-filled ("Draft: SMS 20% off winter layers" with the sentence), showing the preview before commit.
Role: Planner. Evidence: `palette-form.png`.

---

## 6. Suggested build plan: 5 parallel lanes, non-overlapping files

Ownership is by file prefix so lanes do not touch each other's files; shared components go in lane A first (merge order A, then
the rest), and any cross-lane edit is a request to the owner. CLAUDE.md checks apply to each lane (smoke 500 twice, missions-test,
agent-eval, e2e), screenshot per update.

**Lane A: Shell, shared components, create flows (Planner).**
Own: `js/ui/*`, `js/app.js`, rail/palette code in `js/core/*` that builds nav, `css/*`, `js/views/help.js`, `js/views/home.js`,
`js/views/settings*.js`, `js/views/inbox.js` (Approvals).
Do: N-1 (approvals rows, one-line list, decisions first, bulk low-risk, phone decision-first, remove confidence %), N-2/N-3/G-11
(one picker component and palette create verbs for Goal, Campaign, Email, SMS, Push, Ad, Form, Site, Page, Audience, Report),
N-5, N-6 (count selectors), N-11 (PageHeader, Tabs with roles, 28 px title), N-12 (targets 44 px on phone), G-8, G-9, N-14.
Acceptance: palette sentences open filled drafts; Approvals under 4,000 px for the sample; tabs have role=tab everywhere.

**Lane B: Content hub and Library (Copy Drafter, Designer for cards).**
Own: `js/views/content.js`, `content-hub.js`, `content-create.js`, `content-depth.js`, `assets-depth.js`, `brand*.js`,
`templates.js`, `collab.js`.
Do: N-4 (Things you ship vs Parts, list view, New as drawer), M-2 (master and adapt with Versions rail, diffs, variants inside
one message), M-4 (gallery, Ad and Page types in the library), N-7 breadcrumb headers, N-9 (retire Landing page type, move to
Sites), M-4b brand kit link, S-3 asset picker, G-1 draft quality hooks (calls into lane C).
Acceptance: change the offer once and see the per-version diff; Library default shows messages grouped by campaign.

**Lane C: Studio and Sites (Designer).**
Own: `js/studio/*`, `js/views/sites.js`, `landing.js`, `forms.js`.
Do: M-1/S-1 (page editing in the studio: canvas, breakpoints, shared header/footer locks, real form render, thumbnails and drag
for the page tree, N-8), M-3 (one `ChannelFrame`: in-app and pop-up device frame with dimmed app and close control, lock
screen, dark inbox), G-1/G-2/N-13 (brief-aware drafts, no placeholders, proposals on open), M-6a..d, N-3 form draft isolation,
S-2 (submit connectors, rule sentence builder), G-3/G-4 proposals, studio deep links `#studio/<id>` and unsaved state.
Acceptance: open a site page in the studio at three breakpoints and publish; submit a test form and see "what happened".

**Lane D: Campaigns, Audiences, Results (Campaign Manager, Lifecycle Manager, Audience Strategist, Insight Analyst, Experiment Lead).**
Own: `js/views/campaigns.js`, `campaign-depth.js`, `programs.js`, `lifecycle.js`, `journey-canvas.js`, `offers.js`,
`audiences.js`, `consent.js`, `profile.js`, `analytics.js`, `explore.js`, `reports.js`, `experiments.js`, `plan.js`, `whatif.js`.
Do: M-5 (send kind first, holdout, rollout, dates from sentence, plan-from-a-sentence G-6), N-10 (journey layout, overlap notice),
N-15, S-6/AUD-1 (sentence-first builder with sample people), S-8, M-12 (seed experiments, one place), S-7 (filters, add measure),
S-10, CUST-1 header, PAD-1 stub objects, G-5 "Test this", G-10.
Acceptance: plan "weekend sale" from a sentence, see holdout and send kind in the first screen.

**Lane E: Data, Agents, engine, tests (Data Architect, Data & Deliverability Steward).**
Own: `js/views/data.js`, `settings-data.js`, `connect.js`, `deliverability.js`, `team.js`, `agents-admin.js`, `agent-config.js`,
`session.js`, `js/agents/*`, `js/ai/*`, `js/core/*` data and metrics (not nav), `server/*`, `tools/*`, `docs/*` (except this file).
Do: M-8 (one warehouse/HTTP source with schema discovery and test), M-9 (real reject queue with replay, contracts generated on
open, run history on Sources), M-10 (used-by across forms, consent, destinations), M-11, D1..D3 (seeded destination with log), G-7,
AGT-1/AGT-4 (typed activity, resolution state), merge duplicate Lifecycle Manager skills in the Activity filter, agent hooks
for G-1..G-6 as catalog actions with replay, and e2e coverage for each fixed item above (form submit, site publish, studio
channels, adapt diff, approvals length, palette verbs).
Acceptance: smoke 500 identical twice; e2e covers the 10 flows listed; Data "Used by" non-empty for Email, Age.

Order: Lane A ships components first (days 1-2), B/C/D in parallel, E starts with data and tests and backfills agent hooks as
B/C/D need them. Review gate for every lane: rule 6, "what makes this unmistakably agentic and memorable?"; for Studio and Sites
the memorable moment is "you describe a site and watch the Designer lay the pages out in the canvas, then approve in one decision".
