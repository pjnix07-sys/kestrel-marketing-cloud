# UX depth and information-architecture audit (Nov 29)

Verdict being tested: "this app still lacks a lot of depth and there's some bizarre UX choices: the content design tool is email
only, landing pages are awkwardly their own nav sub menu, there's no forms functionality. Go deep and wide."

Method: Playwright against the live site (https://pjnix07-sys.github.io/kestrel-marketing-cloud/), sample workspace, 1440x900 and
390x844, light and dark. Every rail item, every tab, and the key flows were opened: new goal drawer, goal detail, plan a campaign,
campaign detail (7 tabs), always-on programs, new program, offers, audience builder, upload a list, content compose, new message,
new block, preview on devices, the visual studio, landing pages, reports, dashboards, experiments, explore, agents (6 tabs),
approvals (3 tabs), plan, all 14 settings sections. Screenshots are under
`/tmp/claude-0/-home-user-kestrel-marketing-cloud/cbde7910-1a47-5716-97f6-c1d6bcbc808a/scratchpad/audit/` (file names are cited
below; `-d` suffix = desktop light, `m-` = 390 px, `dk-` = dark). Not exercised: the connect-a-source flow (the sample workspace
makes every Connections control read-only, see C-9), live sending, and the Claude connect dialog.

Confirmed from the code and docs, not only the UI: `docs/research/forms.md` states "Marketing Cloud has **no forms today**"; no
route, rail item, studio block or Content tab mentions forms. The studio model has four design kinds only
(`js/studio/model.js:42`: `email | page | web | inapp`).

Severity: blocker = a marketer cannot complete a normal job; major = wrong structure or a missing standard capability; minor =
polish. IDs are stable so they can be turned into tasks.

---

## 0. Top 15 (read this first)

| # | Finding | Sev | Section |
|---|---|---|---|
| 1 | No forms at all: no sign-up/lead/preference form builder, no submissions, no embeds, no "submitted a form" trigger or segment rule. | blocker | S-1 |
| 2 | Landing pages live as a Content tab and show ONE draft; no list of pages, no create, no per-page analytics, no form block. | blocker | I-2, S-2 |
| 3 | The visual editor is only reachable from inside a message's Compose page ("Design this email") and a landing-page card; there is no design library, no entry from the rail, and no SMS/push/social editor. | blocker | I-3, S-3 |
| 4 | Content is built as one email-first message; other channels are auto-derived previews with "suggested rewrite" strikethroughs, not editable per channel. | major | S-3 |
| 5 | Approvals exists three times (rail, Home panel, Agents tab) with three different counts (17 / 15 / 19). | major | I-4 |
| 6 | Calendar exists twice (Plan page and Campaigns > Calendar); budget exists in Plan, in each campaign, and in Goals. Plan is a tenth rail item that PRODUCT.md never specified. | major | I-5 |
| 7 | Results holds authoring surfaces (Experiments, Dashboards builder, Alerts) and an 8-tab "Explore" whose sub-tabs are indistinguishable from the top tabs. | major | I-6 |
| 8 | Settings is a 14-section junk drawer containing operational areas (Consent and preference topics, Deliverability, Connections, Data, Measurement) that marketers use daily. | major | I-7 |
| 9 | Journeys are only reachable inside one campaign or one program; no journey list, no cross-journey view, a cramped clipped canvas. | major | S-5 |
| 10 | Campaign plan form and channel set are hard-coded to five channels (email, SMS, push, social, web ads); search, display, in-app and direct mail are "Connect to use" dead ends. | major | S-4 |
| 11 | Agents are not present where work happens: Designer and Brand Reviewer show "Not on a mission"; Compose, Landing and Audiences have a bare "Ask" link instead of an agent working beside you. | major | A-1..A-4 |
| 12 | The Agents page lists 14 cards for "11 roles"; Lifecycle Manager appears three times. | major | I-8 |
| 13 | Page chrome is inconsistent: Campaigns/Audiences/Results use a 56 px title, Content/Settings a small one; primary buttons sit in three different places. | minor | C-1 |
| 14 | Phone: tab strips clip ("Landing p", "Explore") with no scroll cue; Content opens on a filter stack instead of content; the studio hides its palette. | major | U-14 |
| 15 | Sample mode makes whole areas dead: every Connections button and Settings control is disabled, so the connect-a-source and settings flows cannot be tried. | major | C-9 |

---

## 1. Information architecture problems

### I-1 Proposed IA (within rule 10: icon rail, names on hover, bottom bar on phone, no top bar, no labelled object sidebar)

Principle: the rail is **jobs a marketer does**, in the order they happen; each area owns its objects end to end (a landing page
is Content, but Content is a place with its own object list, not a tab strip); admin things leave Settings; agent surfaces
live inside the area they own and the Agents page is only the team's control room.

Rail (top to bottom; 8 jobs + utilities), proposed:

| Rail item | Replaces | Inside (in-area "object switcher", an in-page segmented control, never a second sidebar) |
|---|---|---|
| **+ New** (was New goal) | New goal drawer | One drawer: Goal (default), Campaign, Message, Landing page, Form, Audience, Report. Each also reachable from the palette by sentence. |
| **Home** | Home | Unchanged. Waiting-on-you panel stays, but is a view of Approvals, not a copy. |
| **Goals** | Goals + Plan | Goals list/detail; **Plan** (quarter budget, scenarios, plan calendar) becomes a "Plan" view of Goals. Removes the 10th rail item. |
| **Approvals** | Approvals, Agents > Approvals, Settings > Autonomy | Decisions, Inbox, Rules and cover, Applied by agents (history). One place for what agents did and what waits. |
| **Campaigns** | Campaigns, Always-on, Offers | Board, List, Calendar (the only calendar), **Journeys** (always-on programs and every campaign journey in one list with the canvas), Offers. |
| **Audiences** | Audiences, Settings > Consent | Segments, Builder (opens from New segment, not a tab), Profiles, Overlap, Insight, **Consent and subscriptions** (preference topics, suppressions, ledger). |
| **Content** (rename: **Studio**? keep "Content") | Content, Landing pages, Assets, Brand, Templates | Library (all kinds: messages, pages, forms, blocks, images), Brand, Assets, Intelligence. Library is filtered by a type control: Messages / Landing pages / Forms / Blocks / Images. One **Design** entry opens the editor for any type. |
| **Results** | Results | Overview, Reports (builder + saved + schedules), Dashboards, Explore (funnels, cohorts, alerts, why). **Experiments move to Campaigns** (they are authored there; Results only reads them). |
| **Agents** | Agents | Team, Each agent (11 cards, one per role), Run history, Guardrails (link to Settings > Autonomy as the single home). Hand-offs shown across areas. |
| Bottom: Search, Help, **Data** (Connections, sources, sync health; was Settings > Connections/Data), Settings | | Settings keeps: Workspace, Appearance and detail, People and access, Sending and domains, Notifications, Developers, Audit log, Usage. |

Net effect: 9 rail items (was 10 plus Search/Help/Claude/Settings), no object orphaned, nothing duplicated, Forms and Landing
pages are first-class Content types, Journeys are first-class in Campaigns.

Required cross-links (the object appears once, is referenced everywhere): campaign detail shows its message/page/form by link;
a page's detail shows the campaigns, forms and goals that point at it; a form's detail shows the segment and journey it feeds.

### I-2 Landing pages are a Content tab that behaves like a single-record screen. [major/blocker] Content > Landing pages
Evidence: lp-0.png, lp-2full.png, c-compose-full.png.
- Tab holds one agent draft ("Use this draft / Not now"), then after accepting, a stack: page list of one row, a preview, Publish,
  Preview on devices, Design, Edit page, Version history, **Links and tracking** (UTM table for a campaign) and **Channels and what
  is not connected yet** (a channel catalogue). Two of those four blocks are not about landing pages at all.
- The only other way to make a page is "Landing page from a template" (three templates) buried inside Compose
  (c-compose-full.png), under Languages.
- Tab strip is Library / Compose / Brand / Assets / Landing pages / Intelligence: a mixture of object types (Library, Assets,
  Landing pages), a verb (Compose) and analytics (Intelligence). Landing pages are the only object type with its own tab and no
  list, filters, search, status or saved views, while messages have all of them.
- Best-in-breed (Unbounce, HubSpot, Klaviyo, Mailchimp): a Pages list with status, URL, owner, traffic, conversion, A/B; "Create
  page" from template/blank/agent brief; editor; publish with domain and path; per-page analytics.
- Fix: Library becomes the one list with a type filter; a page is a Library item with its own detail (Design, Settings: address,
  SEO, tracking; Performance: visits, conversion, source; Used by: campaigns). Move "Links and tracking" to campaign Readiness and
  Settings > Measurement; move the channel catalogue to Data.

### I-3 The design tool has no front door. [blocker] Content > Compose; Campaign > Content; Landing pages
Evidence: c-studio.png, cp-detail-3.png, lp-2full.png.
- The editor (a capable canvas with sections, commerce blocks, layers, code, brand tokens, tablet/phone) opens only from "Design
  this email" in Compose, "Open in Content Studio" in a campaign's Content tab, or "Design" on a page. It is called "Content Studio",
  "Design this email", "Design", "visual editor": four names. There is no designs list, no templates gallery, no recents, no
  "start from blank", no folder or tags, no way to see which designs exist.
- Rail icon is a pencil labelled Content, which implies a text editor; the strongest tool in the product is invisible.
- Fix: Content > Library lists designs (thumbnail cards for email, page, form, web, in-app). **Design** is the single verb.
  "New" in Content opens a type picker: Email, SMS, Push, Landing page, Form, Pop-up/web, In-app, Social post, then template or
  describe-it (agent). Rename to **Design** everywhere.

### I-4 Approvals triplicated, with conflicting counts. [major]
Evidence: home-d.png ("17 waiting"), approvals-0-Decisions-d.png (17), ag-Approvals.png ("Approvals 15", Needs you 15 / Applied 37 /
Dismissed), ag-0 ("19 things were waiting on you when this was written"), Settings > Autonomy and approvals, Approvals > Rules and cover.
- Rail Approvals (Decisions, Inbox, Rules and cover) vs Agents > Approvals (Needs you, Applied by agents, History) vs Home
  "Waiting on you". Same objects, different filters, different counts, different action layout.
- Two "rules" homes: Approvals > Rules and cover (who can approve) and Settings > Autonomy and approvals / Agents > Guardrails
  (what agents may do). A user cannot tell which governs.
- Fix: one Approvals area (see I-1). Agents > Approvals tab deleted; Agents links to it. Autonomy lives once (Agents >
  Guardrails) and Settings links there. "Inbox" (a digest preference) belongs in Notifications, not as a main tab next to Decisions.

### I-5 Plan vs Campaigns calendar vs budgets. [major]
Evidence: plan.png, campaigns-2-Calendar-d.png, cp-detail-5.png.
- Plan has a calendar, Campaigns has a Calendar tab, both with different content (Plan adds key dates and holds; Campaigns adds peak
  events). Budget is edited on Plan (per goal), in each campaign's Budget tab, and in Goals.
- Plan duplicates New goal at top right and lists the same goals as Goals. It is a quarter-budget tool filed as a nav item that
  PRODUCT.md rail order does not include.
- Fix: Plan becomes a view in Goals ("Budget and scenarios"); one calendar in Campaigns that shows key dates, holds and goal
  deadlines as layers.

### I-6 Results mixes reading and authoring; Explore hides four tools behind one tab. [major]
Evidence: rs-exp.png, rs-explore.png, analytics-4..8 (Explore sub-tabs: Funnels, Cohorts, Alerts, Why did it move).
- Experiments is where tests are written ("Write the test"), yet variants live in Compose and campaigns (cp-detail-3.png).
  Dashboards starts as three templates; Reports has "Your reports: none yet" under the builder.
- Top tabs (Overview/Reports/Dashboards/Experiments/Explore) plus Explore's own tabs (Funnels/Cohorts/Alerts/Why) is two tab
  strips deep; Playwright sees 13 tabs in Results. A first-time user cannot find Alerts or Cohorts.
- Fix: Results tabs: Overview, Reports, Dashboards, Funnels, Cohorts, Alerts (promote). Experiments to Campaigns (author) with a
  read-only summary in Results. "Why did it move?" becomes an action on any chart.

### I-7 Settings holds operational areas. [major]
Evidence: st-Connections.png, st-Compliance_and_sending.png.
Sections: Workspace, Appearance and detail, Connections, Data, People and access, Compliance and sending, Deliverability,
Measurement, Usage, Notifications, Developers, Agents and safety, Autonomy and approvals, Audit log, Reset sample workspace.
- "Compliance and sending" is a ~2,400 px scroll containing sending mode, consent by channel, consent ledger, double opt-in,
  suppressions, legal footer, **preference topics**, sending domains, "send a test", and data requests. Preference topics and
  suppressions are audience work; send a test is campaign work; sending domains are deliverability (another section).
- "Agents and safety" and "Autonomy and approvals" are two sections for the same dial (I-4).
- "Connections" and "Data" are separate and the Connect Claude rail button is a third entry point for "connect".
- Fix: Data (rail, bottom): Sources, Fields and schema, Sync health, Identity. Audiences: Consent. Content/Campaigns: sending test
  in readiness. Settings: only workspace-level administration.

### I-8 The Agents page does not match the 11-role team. [major] Agents > Each agent
Evidence: ag-Eachagent.png. 14 cards: Lifecycle Manager shows three times as "(rest over-messaged people)", "(tune send times)" and
plain; Planner and Designer appear; "Not on a mission" on four cards. AGENTS-V2 says 11 roles. A user counts 14 and cannot say who owns
what. Fix: 11 cards, skills nested inside the role, each with duties, last work, next work, autonomy, and "Give it a task".

### I-9 Orphans and odd nesting. [minor/major]
- Offers is a Campaigns tab, but offers are also chosen in the campaign brief and priced in Plan. Fine as an object; needs list-to-use
  links (it has "Used by older campaigns", good) and a place in Library for offer blocks.
- Templates (programs) appear only after "New program" (cp-newprog); landing templates only in Compose; email templates not at all.
  Fix: one Templates gallery per type inside the New picker.
- Brand (voice, colours) lives in Content; the studio duplicates brand colours and fonts in its own inspector (c-studio.png).
  Fix: one source, studio inspector links to Brand.
- Assets (images) sit beside Library but the studio has its own image handling; no folders, no video, no files, uploads "stay in this
  tab and are not saved" in sample.
- Help > Getting started checklist and Home banner "Getting started: 4 of 5 done" duplicate (home-d.png).

---

## 2. Bizarre or awkward UX choices, by screen

Format: **ID area / route, severity.** What I saw, why it is wrong, best-in-breed, fix. Evidence in brackets.

**U-1 Content, Compose, blocker.** One 4,000 px page: message picker (a native select of 18 names, "Winter Layering Launch: trail season (A)"),
merge tokens, blocks with Swap, a hidden "Layout, personalisation and languages" disclosure, "Design this email", "Preview by
channel" disclosure, publish to campaign at the very bottom, review thread, changes. Two competing ways to edit the same email: text blocks
on the left and the visual editor behind a button. [c-compose-full.png] Best-in-breed: one editor per message (Klaviyo/Braze) with
channel tabs and a right-hand preview. Fix: Compose becomes the editor: channel tabs (Email, SMS, Push, Social, Web, In-app) each editable;
visual mode and block mode are a toggle on the same document; publish/send sits in a sticky header.

**U-2 Content, Compose, major.** A message is named "{Campaign}: {angle} (A)" and the selector lists A/B/C versions as separate messages.
Versions of one message should be variants inside one message. [c-compose-full.png, content-0-Library-d.png]

**U-3 Content, Preview by channel, major.** Each channel card shows a score, "Required wording. Add 'Warmth depends on layers and
conditions.'" and a red-strikethrough "suggested rewrite" of the whole body, repeated per channel with no one-click apply per field
and a tiny layout. Dense and repetitive (5 times the same legal sentence). [c-compose-full.png] Fix: one issues list with Apply fix; channel
previews collapse to tabs.

**U-4 Content, New message / New block, minor.** Opens inline above the library (pushes content), Escape does not close it, and the
New block panel stayed open when another action started. Modal or drawer expected. [c-newblock.png, c-devices.png]

**U-5 Content, Landing pages, major.** The draft preview is clipped by a fixed-height frame mid-section ("Every order ships with a free
gift." cut off) so you approve a page you cannot fully see. [lp-0.png] Fix: full-height preview or open in editor.

**U-6 Studio, major.** Editor chrome works but: Back arrow has no label or unsaved state; "4 to check" is a red pill with no explanation until
clicked; the palette has Library block, Custom HTML, Header, Hero, Legal footer but **no Form, Input, Checkbox, Social follow, Video,
Countdown, Table, Menu, Accordion, Carousel**. Image is a placeholder illustration with blue dots (sample asset). Page kind is a long
scroll with no multi-page, no site structure. [c-studio.png, dk-studio.png] Dark mode of the canvas turns the email image dark but not
the product card, mixing modes. [dk-studio.png]

**U-7 Campaigns, plan form, major.** "Create draft campaign" (disabled, primary look, top right) and "Draft plan" (bottom) are both primary; the huge
page title ("New campaign plan") is larger than the rest of the app; product focus is a native select with 24 products; no
way to choose a landing page or form as the destination; channels cannot include search, display, in-app, direct mail. [cp-plan.png]
Fix: one primary; brief as a conversation with the Campaign Manager ("what are you trying to do?") plus the form as Details.

**U-8 Campaigns, detail, major.** Seven tabs (Overview, Readiness, Journey, Content, Audience, Budget, Activity) on a draft that has
"Continue planning" and "Schedule..." both heavy. Content tab shows variants per channel as score rings (50, 69, 50) with
"?" tooltips and a "New variant" text link that does not look clickable; no inline edit. [cp-detail-3.png] Readiness lists "4 of 5 checks
done", good, but fixes lead out of the page.

**U-9 Campaigns, Journey tab, major.** Canvas is crammed into a 1,300 px strip and cropped horizontally (the last step "Wait 3 days"
cut), each step shows "0 in step", and below it **"What each step sends" repeats all three versions for every step** (3x4 cards).
Three yellow "Worth a look" overlap warnings come before the canvas. [cp-detail-2.png] Best-in-breed (Braze Canvas, Klaviyo flows,
Customer.io): full-width zoomable canvas, side inspector, validation in a panel. Fix: canvas takes the page; overlap warnings as a
badge; step contents in the inspector.

**U-10 Campaigns, Always-on, minor.** "Customer moments" timeline wraps to a second row with "Birthday" orphaned; amber banner states one
gap while eight rows below also show gaps; each program has only Pause and Rules (no Open, no canvas link, no stats). [cp-alwayson.png]

**U-11 Campaigns, Offers, minor.** "Offers 0 / None yet" appears directly under "The Planner suggests" while "Used by older campaigns 4" sits
below; confusing hierarchy. New offer form's Cancel is at the top while Make offer is at the bottom. [cp-newoffer.png]

**U-12 Audiences, Builder, major.** Opens with 6,000 people (the whole base) and an empty rule list with "No conditions yet"; the live
chart wall (reachability, propensity, churn, LTV, tier, channel, region) is shown before any rule exists. Jargon on the surface:
"Counted in 1 ms", "Edit as a query (advanced)". "New segment" on the Segments tab and the Builder tab are two entries to the same screen. Builder is a tab
rather than a workflow. [au-builder.png, audiences-1-Builder-d.png]

**U-13 Audiences, Profiles, minor.** Table has Propensity, Churn, LTV, Best hour columns with `?` glossary icons in header; no column chooser
visible, no row open on click in my run (clicking a row did not open the profile within 4 s). [audiences-2-Profiles-d.png]

**U-14 Phone, major.** Tab strips overflow with no scroll cue ("Landing p", "Explore", "Dashboards Experiments" touching) [m-content.png,
m-analytics.png]; Content opens with Saved views, Search, Show, More filters and Show archived stacked above the first message; the studio on
phone shows the canvas with a Preview/Settings split and no way to add blocks [m-studio.png]; Results page title wraps three lines.
Standard UX-10 asks decisions usable at 360; most authoring is not.

**U-15 Results, Reports, major.** Report builder is one measure x one breakdown x one period; no filters row, no chart type, no multiple
measures, no schedule/email, no pivot; "Ask the Analyst" is a centered underlined link above a sentence box. "Your reports" empty
list sits under the builder, not above. The report page title is a sentence that changes with the selects. [rs-report-run.png]

**U-16 Results, Overview, minor.** "Email returns 103.6x on $330 of spend" next to "-16% (range -56% to +61%)": two scales of
precision on one page, and the first hero ($55.2k "credited") contradicts the holdout sentence below it. Overview is a 2,400 px scroll
of 8 sections. [rs-overview.png, dk-analytics.png]

**U-17 Results, Experiments, major.** Empty state placeholder "Popular products email" refers to a message that does not exist; there are no
tests and no way to start from a variant already in a campaign; the page is 90% blank. [rs-exp.png]

**U-18 Agents, Each agent, major.** Each card repeats "Finished: ..." for goals that ended ("On Hit $48k on Black Friday Early Access"
three times on a Nov 29 workspace); "Not on a mission" on four; 0 changes applied on nine. It reads as stale, not working.
[ag-Eachagent.png]

**U-19 Home, minor.** Headline "$55.2k from your goals so far . 17 waiting: 1 decision, 15 suggestions, 1 review" mixes revenue and a
queue in a single H1; "Needs you: ..." five repeated link rows duplicate the right-hand queue. [home-d.png]

**U-20 Plan, minor.** Planner suggestion card, quarter bar, goal cards, "Scenarios" with a primary "Try another split", channel table, calendar,
holds, executive view: six sections, three primary-looking buttons. [plan.png]

**U-21 Settings, Connections, major.** Order is: sample notice, "Connection health" (three error examples), then the connection list; all
buttons greyed in sample; "Coming next" for Meta/Google Ads while the UI elsewhere offers social/web ads as connected channels. [st-Connections.png]

---

## 3. Shallow areas: where a marketer hits a wall

### S-1 Forms (does not exist). [blocker]
Missing, in order of marketer need:
1. Builder: field types (text, email, phone, select, checkbox, consent, date, hidden, file), multi-step, layout, conditional logic,
   validation, styling from brand, success message and redirect.
2. Placements: embedded block in a landing page, email form block, pop-up/slide-in/banner with triggers (time, scroll, exit, page), hosted
   standalone page, in-app.
3. Identity and consent: field mapping to profile fields, double opt-in, consent text and ledger entry with the form version and source,
   preference-center form, progressive profiling, spam protection (honeypot, rate limit).
4. Triggers: "Submitted form X" as a journey entry, goal event, segment rule ("filled form in last 30 days"), and attribution source.
5. Submissions: table with export, resubmission handling, duplicate-identity merge, errors, and form analytics (views, starts,
   completions, abandon by field).
6. Agent: "build me a sign-up form that feeds the welcome series" produces a form, a segment rule and a journey entry for review.
Where it goes: Content Library type "Form"; studio kind `form`; Audiences > Consent for subscription forms; Campaigns > Journeys entry.
Research already exists (docs/research/forms.md) and is unused.

### S-2 Landing pages / sites. [blocker]
Single draft; no page list, create-from-blank, URL/path/domain, SEO fields, A/B test, per-page analytics, form block, thank-you
page, preview of published state, redirects, UTM binding to a campaign, personalised sections by segment, locale versions, publish
schedule or unpublish. "Publishing in sample shows an example address" (fine) but no real hosting story is visible. Related:
no multi-page microsite or product page templates. See I-2.

### S-3 Content and design. [blocker]
- Email-only visual editor. No SMS composer (segments, 160/70 count, link shortening, opt-out wording, MMS), no push composer (title,
  body, image, deep link, actions, platform preview), no social post/ad creative, no web banner/pop-up (kind `web` exists but is not
  offered in any entry), no in-app (kind `inapp` exists, not offered), no WhatsApp/RCS, no direct mail.
- No template library (blank, saved templates, brand templates, "from agent"), no saved sections gallery visible (the palette has
  "SAVED SECTIONS" at the bottom, off-screen).
- No dynamic content blocks in the editor beyond a product and an offer block; no product recommendations/feeds, no countdown,
  no coupon, no AMP, no personalised hero by segment (the "Who sees which block" rule exists in Compose, not in the editor).
- No versioning compare, no comments on the canvas, no approval step inside the editor, no accessibility checker summary (only "4 to
  check"), no test send from the editor (only "Show what a test would send" in the device preview; sample mode sends nothing).
- Assets: six built-in illustrations, upload (not saved in sample), no folders, tags, stock search, video/PDF, AI image generation,
  alt-text agent, or usage list.
- Brand: voice and tone check exists (good), but no logo/colour/font editor in Brand (it is in the studio inspector), no
  guidelines for imagery.
- Library: messages-and-blocks list works (search, saved views, CSV), but no thumbnails, no folders, no duplicate/ clone, no bulk move.

### S-4 Campaigns. [major]
- Channels limited to email, SMS, push, social ads, web ads in brief; no search/display/in-app/direct mail/WhatsApp; no budget
  split by channel at brief time beyond one number.
- No campaign templates, clone, or "campaign from last year"; no multi-wave scheduling or recurrence; no send windows or time zones at the campaign
  level; no seed/test list management; no approval chain editor on a campaign; no UTM/tracking edit (it is under Content).
- Offers: no codes pool, usage limits visible only after creation, no tiered offers.
- Board: columns Draft/Scheduled/Live; no Paused/Completed lanes visible on the first screen; "Welcome series Nov 7 - Nov 6" shows an end date
  before its start (campaigns-0 text) [campaigns-0-Board-d.png].
- Calendar is read-only for always-on and view-only for key dates; no create-on-drag.

### S-5 Journeys. [major]
Only reachable through a campaign or program; no journey list; no entry/exit conditions editor, goals/conversion, frequency caps
per journey, A/B split with stats, wait-until with events, webhook step, update-profile step visibility, simulation; canvas clipped;
no minimap or zoom; no versioning of live journeys. "Always-on" programs expose Pause and Rules but not the journey canvas.

### S-6 Audiences. [major]
Strong: rule builder, overlap, insight, predictive scores, upload CSV. Missing: folders/tags search on builder, lookalike
creation flow (suggestions exist, no manual), sync to ad platforms, audience refresh schedule visible at creation, exclusion
reasons, size over time chart (7d change only), export with field picker (CSV exists), per-person timeline (profile exists but did not
open from the table in my run), custom fields/events management (data model editing is absent), suppression lists (in Settings),
**form submitters** (no forms). "Upload a list" is read-only in sample and has no field-mapping step. [au-upload.png]

### S-7 Results. [major]
No scheduled reports/emailed digests UI (Inbox digest exists only for approvals), no goal/KPI alerts builder (alerts are
read-only), no attribution model chooser (a single credited vs incremental stance), no custom dimensions, no benchmarks, no cross-
channel path/journey analysis, no email/SMS engagement drill (opens, clicks by link), no heatmap for pages, no sharing/permissions on
dashboards other than "Copy link", no export to Sheets/warehouse. Experiments: no way to start from an existing variant, no
sample-size calculator surface, no multivariate. Explore funnels have only a "Follow" picker.

### S-8 Goals and Plan. [minor/major]
Goal creation takes a single sentence, a budget and channels (good) but no goal type chooser (revenue, reactivation, list growth,
launch), no KPI baseline preview, no "similar goals before" evidence. Goal detail is long (plan board, why-this-choice, step detail)
and good; steering, however, is a comment box rather than structured controls (change deadline, budget, constraints).

### S-9 Data and Settings. [major]
Connections: Shopify, Resend, SendGrid, Twilio, GA4 only; four "Coming next". No CSV/warehouse import, no event schema editor, no
webhooks UI visible without Developers, no identity rules, no data mapping UI beyond "Map order_total to total_price". Sample
workspace disables all of it (C-9).

---

## 4. Agentic gaps (thesis: agents do the work, you decide)

**A-1 Designer is absent where design happens. [major]** The Designer role exists in AGENTS-V2 but the studio has only an "Ask the agent"
text bar and a "4 to check" pill; the Agents page says "Not on a mission". Expected: opening any design offers "Designer fixed 3 issues on
phone, 1 needs you" with a diff; a brief produces layouts to choose from; "make the hero work on phones" as a chip. [c-studio.png,
ag-Eachagent.png]

**A-2 Landing pages: the agent drafts one, then stops. [major]** After "Use this draft" nothing proposes a form, an A/B test, a segment
variant, or a UTM fix. The agent should propose the page, the form that lives on it, the journey entry that follows a submission, and the
test, as one reviewable bundle (UX-15). [lp-0.png, lp-2full.png]

**A-3 Compose: Copy Drafter and Brand Reviewer are shown as checks, not collaborators. [major]** "Swap" per block and a red/green rewrite
per channel; no "draft three alternatives", "shorten for SMS", "translate" or "apply to all channels" inline; the Ask link in the header is
a bare underlined word. Ten-second test fails: a cold viewer cannot say who wrote this headline. [c-compose-full.png]

**A-4 Audiences: Segment Scout speaks in a banner, not in the builder. [major]** "4 segment suggestions" (good) but the Builder's
"Describe your audience" box says "Build rules" while a disabled button hides the agent's work; show which suggestions overlap a drafted rule,
size trade-offs, and let the user say "like Sam but in the Northwest".

**A-5 Campaign plan: agent answers a form. [major]** The Campaign Manager waits for a form to be filled, then drafts. Expected: tell the
agent the outcome, it asks only the missing 2 questions, then shows the plan; the form is the Details view. [cp-plan.png]

**A-6 Journeys and always-on: gaps are listed, not filled. [major]** Five open moments with "Draft one" buttons is correct but one-by-one;
the Lifecycle Manager should present a ranked coverage plan (abandoned checkout first, $ at stake) and one "Approve the three" decision.
[cp-alwayson.png]

**A-7 Results: no "why" in the page. [minor]** "Why did it move?" is a hidden Explore tab. Anomaly cards on Home link into it; every
chart should offer the Insight Analyst's one-line explanation and "Build me a report on this" (the sentence box exists in Reports only).

**A-8 Agents area is a report, not a team surface. [major]** The Team tab shows a weekly brief with "5 hand-offs" prose; the user cannot
hand a task to an agent from this page except via the global drawer; no per-agent "Give a task", "What I have learned about you"
(AGENTS-V2 principle 6), or scorecard visible on the card (it shows "0 changes applied"). [ag-0.png, ag-Eachagent.png]

**A-9 Forms and data stewards: none.** Data & Deliverability Steward has no surface outside the Agents list; connection health (three failing
sources) sits in Settings read-only instead of being a decision card in Approvals with "Reconnect". [st-Connections.png]

**A-10 Memorable moment missing (rule 6).** Nothing in the first 10 seconds on Home shows an agent doing creative work live. Suggest a
"Made for you" strip on Home showing a freshly built landing page, form and email for the next campaign, each with Approve or Edit.

---

## 5. Consistency issues

**C-1 Page chrome. [minor]** Campaigns, Audiences, Results, Plan, Agents: 56 px title, subtitle, tabs. Content: 28 px title, subtitle, buttons,
tabs on the same row. Settings: 36 px title, left section list. Goals: the title is the goal sentence at 40 px. The primary action is
top right on Campaigns, Plan and Home, inline beside subtitle on Content, bottom of form on Audiences/Builder. [campaigns-0-Board-d.png,
content-0-Library-d.png, audiences-1-Builder-d.png]

**C-2 Naming. [minor]** "Content Studio" / "Design this email" / "Design" / "visual editor"; "Compose" (tab) vs "Compose" (verb in "Open in
Compose"); "Goals" vs "Missions" in URLs (`#missions`) and the plan; "Approvals" vs "Decisions" vs "Inbox" vs "Waiting on you";
"Suggestions" vs "Proposals"; "Audiences" (page) vs "Segments" (tab) vs "Audience" (campaign field); "Programs" vs "Always-on" vs "Lifecycle";
"Landing pages" vs "Pages" vs "Page". Pick one noun per object.

**C-3 Tabs vs buttons. [minor]** Content tabs are real tabs; Agents "tabs" are buttons without role=tab (Playwright found none); Settings
sections are a list of buttons; Campaign detail tabs are tabs but "Comments" and "Version history" are bottom links. Keyboard rule UX-8
requires one pattern.

**C-4 Empty states. [minor]** Offers "None yet" under suggestions; Reports "No saved reports yet" under the builder; Experiments "No tests yet" with
a made-up message; Landing pages before the draft has no empty state; Always-on shows prose for gaps while the other rows show
numbers. Use one empty-state pattern: sentence, primary button, agent offer.

**C-5 Previews. [major]** At least five different preview components: Compose channel cards, Preview on devices drawer, campaign
Content rings, journey step cards, landing preview frame, studio Preview. They differ in device set, person picker, light/dark toggle and
checks. One preview component everywhere.

**C-6 Actions. [minor]** Primary action colours and labels vary: "Use this draft", "Approve", "Create segment", "Make offer", "Save segment",
"Save journey", "Draft plan", "Create draft campaign". Disabled primaries look enabled (green-grey, same fill). Save vs Create vs Make
vs Use should be one verb per intent.

**C-7 Status vocabulary (UX-5). [minor]** Campaigns: Draft/Scheduled/Live/At risk/Off track/On track/Completed/Ended; Goals: Behind/Missed/Needs
your decision/Too early/behind (lowercase on Plan); messages: Approved/Draft; agents: Idle/Needs your decision. Lowercase and
capitalised variants of the same word on Goals and Plan. [plan.png, home-d.png]

**C-8 Jargon on first view. [minor]** "Counted in 1 ms", "Propensity", "Churn", "Cadence caps", "holdout", "preflight", "Link rules", "RFC 8058" appear
in Simple detail level; some have `?` glossary, many do not.

**C-9 Sample mode kills exploration. [major]** Settings and Connections: every control disabled with "Sample" tags and grey buttons; "Switch to live
sending" disabled; uploads not saved. The product thesis is a product you use, but the demo does not let a new user try the five
most common set-up jobs (connect a source, upload a list, send a test, verify a domain, invite a person). Fix: make sample sandbox
actions work against fake providers (a connect flow with a fake OAuth, a test send that lands in an in-app inbox viewer).

**C-10 Mobile and dark. [minor]** Bottom bar More sheet works but the studio and Plan tables do not adapt. Dark mode: Results and Home are good
(dk-analytics.png); studio canvas content mixes light/dark (U-6); status pills in dark keep amber on dark with weak contrast
(dk-analytics.png "Behind"/"Missed").

---

## 6. Suggested build order (to answer "deep and wide")

1. **Design hub (I-2, I-3, S-3).** Content Library with type filter and thumbnails; one **New** picker (Email, SMS, Push, Landing page,
   Form, Pop-up, In-app); expose `web` and `inapp` kinds that already exist; SMS and push composers.
2. **Forms (S-1)** as a studio kind and Library type, with submission table, consent mapping, journey and segment triggers; agent builds the
   bundle (form + segment + journey entry).
3. **Landing pages (S-2)**: list, create, domain/path, analytics, form block, A/B; remove the link-tracking and channel-catalogue blocks.
4. **IA consolidation (I-4..I-8):** one Approvals, one calendar, Plan into Goals, Experiments into Campaigns, Data out of Settings, 11
   agent cards.
5. **Journeys list and full-width canvas (S-5, U-9).**
6. **Agents beside the work (A-1..A-10)**, then the sample sandbox (C-9) so all of it can be tried.

Acceptance for each: UX-STANDARD rules 1, 2, 3, 15 verified by e2e; screenshots at 1440 and 390 in light and dark.
