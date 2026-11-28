# Research: campaign planning, budget, offers, links, launch, approvals, collaboration, notifications, goals

Scope: planning calendars, budget pacing, promotion engines, landing pages and link/UTM management, launch checklists,
approvals, comments, notifications and digests, goal/OKR tools. Patterns only; no product look or naming is to be copied.
Evidence note: web search returned mostly vendor blogs. Items marked (general knowledge) were not confirmed in this pass
(Talon.One, Workboard/Lattice, Workfront internals, launch-checklist templates); verify before relying on them.

## 1. Who sets the bar
- Asana (work management): calendar and timeline views, approval tasks with approve / request changes / reject, pinned proofing
  comments on images and PDFs; approvals sit on paid tiers. [Asana help](https://help.asana.com/hc/en-us/articles/17972603424283-Giving-feedback-and-approvals), [Asana marketing](https://asana.com/uses/marketing-project-management)
- Adobe Workfront (enterprise campaign planning): plan campaigns, briefs, capacity matching, shareable calendar and timeline. [Smartsheet roundup](https://www.smartsheet.com/content/best-marketing-project-management-software). Proofing detail unverified.
- Funnel (budget pacing): plan per segment vs daily actuals, pacing as a percentage, alerts on cost, budget, pacing, remaining. [Funnel help](https://help.funnel.io/en/articles/12981307-create-a-budget), [Funnel blog](https://funnel.io/blog/ad-spend-tracker)
- Shopify discounts (offer rules, as a mainstream baseline): combination rules, one product discount per line (larger wins), usage limits, 25 automatic discounts cap. [Barn2](https://barn2.com/blog/shopify-bogo/), [Bogos](https://bogos.io/shopify-buy-one-get-one/)
- Rebrandly / Bitly (links): saved UTM presets, batch application per campaign, naming-formula guidance; both weak on governance, so dedicated UTM tools exist. [Rebrandly](https://blog.rebrandly.com/utm-tracking/), [Bitly](https://bitly.com/blog/use-bitly-as-utm-builder/), [comparison](https://trackfunnels.com/learn/utm-parameters/overview-of-popular-utm-management-tools)
- Linear (notifications and triage): inbox rows with done/snooze/open inline, snooze auto-clears on new activity, snoozed items leave the badge count. [Linear changelog](https://linear.app/changelog/2023-01-31-issue-reminders), [design write-up](https://gunpowderlabs.com/2024/12/22/linear-delightful-patterns)
- Figma (comments): threaded, resolve hides from canvas, "show resolved" to reopen, mentions, approvals reuse comments. [Figma help](https://help.figma.com/hc/en-us/articles/360041547593-View-and-manage-comments), [Buzz approvals](https://help.figma.com/hc/en-us/articles/39288847137815-Use-approvals-in-Figma-Buzz)

## 2. Deep capabilities practitioners rely on
Planning and calendar
- One calendar of everything (campaigns, sends, promotions, launches, holidays/retail moments) with swimlanes by channel, goal, brand; week/month/quarter; drag to reschedule; conflict markers.
- Dependencies and critical path from a launch date backwards (asset due, approval due, QA due).
- Campaign briefs as structured objects (objective, audience, offer, channels, budget, KPI), cloned from templates.
Budget
- Plan by channel x month x campaign; actual vs plan daily; pacing % and projected end-of-period spend (linear extrapolation: actual / elapsed days x total days; commonly used, crude).
- Alerts on over/under pacing and remaining budget; reallocation between lines with an audit trail; flighting (front/back-loaded curves).
- Note: ad-platform daily budgets are averages, not hard caps (can overspend a day), so pacing must use real spend, not the setting. [Pacing guides](https://www.ppcadeditor.com/google-ads-budget-pacing/) (vendor/third-party; unofficial).
Offers
- Types: percent/amount off, BOGO/tiered, free shipping, gift, codes (single, pool, unique per person), automatic.
- Eligibility by audience, product, min spend, first order; per-customer and total limits; start/end; stacking and priority rules (one line gets one product discount, larger wins); channel exclusivity; budget cap; fraud signals on shared codes. Per-customer limits across orders often need extra tooling, so state it plainly.
- Margin floor and expected-uplift view before launch.
Landing pages and links
- Page builder with templates, forms, A/B, per-visitor variants; consent and tracking baked in.
- Link layer: short links, QR, UTM presets, controlled vocabularies (dropdowns, not free text), lowercase enforcement, auto-tag all links in a campaign, click reports per link, link-check (404, redirects).
- Governance: a named owner of the convention, audit of parameters (quarterly per Bitly); approval and audit trail are what dedicated tools add.
Launch and approvals
- Launch checklist generated from what the campaign contains (email needs sender auth, unsubscribe, seed test; offer needs margin check; page needs mobile check, links), pass/fail/waive with reason.
- Approvals: stages, per-role rules, thresholds, request changes (not only approve/reject), delegate, out-of-office, audit trail. Comments are feedback, not sign-off: keep decision a separate explicit action.
Collaboration, notifications, goals
- Anchored comments (on a block, a line, a step, a chart point), threads, resolve/reopen, mentions, assign-to-me, visibility to guests.
- Notifications: per-event and per-channel (in-app, email, push) settings; digest; quiet hours; grouping; "needs you" separate from "FYI".
- Goals/OKRs (general knowledge): objective + measurable result + owner, cadence of check-ins with confidence (on track / at risk / off track), auto-updating from data, parent/child alignment, history.

## 3. What makes them easy to use
- Defaults and templates: calendar entries from a template with naming convention filled; UTM values prefilled from campaign, channel, offer; offer type picker with plain-language previews ("20% off orders over 50, once per customer").
- Progressive disclosure: simple form first; stacking, limits, advanced UTM keys behind "More".
- Inline everything: edit dates by dragging, budget cells in place, rename in place; keyboard alternatives for drag.
- Error prevention over error messages: dropdown vocabularies for UTM, margin floor line on discount slider, over-budget warning before save, conflict markers while dragging not after.
- Undo: soft delete and undo toast for notification actions, bulk edits, calendar moves. [Open-source inbox patterns](https://github.com/Lin-Yuying/TaCos/pull/82) (not authoritative).
- Inbox pattern: each item has done, snooze (presets), open; snooze returns on new activity; snoozed items leave counts.
- Previews: "what will this offer cost", "how does the link look", approver sees exactly what will send.
- Empty states that offer the next action; templates seeded from the workspace's own history.
- Performance feel: calendar and lists respond instantly on drag; optimistic updates.
- Accessibility and mobile: approvals and notifications must work on a phone with one thumb; every drag has a keyboard path.

## 4. Common UX failures to avoid
- Calendars that only show items with a due date, so planned-but-undated work vanishes (Asana free-tier criticism, [source](https://postiv.ai/blog/best-content-calendar-software)).
- Free-text UTM fields leading to "Email", "email", "e-mail" splitting reports; governance left to a wiki.
- Approval tools that only offer approve/reject, or make clients need edit rights to resolve comments ([Figma forum](https://forum.figma.com/t/why-cant-dev-seat-resolve-comments/68674)).
- Comments treated as sign-off; no summary of what changed since the reviewer last looked.
- Budget screens showing only totals, no pacing, no projected finish; pacing built on platform settings instead of actual spend.
- Offer rules whose stacking outcome is discovered at checkout; hidden caps (e.g. a 25 automatic-discount limit) found late.
- Notification overload: everything pushed, no digest, no snooze, badge counts that never reach zero.
- Dedicated checklists that are generic and ignored; "launch" gates that cannot be waived with a reason, so people bypass them.
- OKR tools that become manual status-update chores.

## 5. Agent-first opportunities
- "Plan Black Friday for trail runners, 20k budget": agent drafts calendar entries, budget split, offer, links, checklist as one reviewable plan with a diff on every change.
- Pacing: agent explains why spend is off ("paid social is 18% ahead since Tuesday's new audience"), proposes a reallocation as a diff, applies on approval.
- UTM: agent applies and enforces the convention on every link, repairs broken or off-convention links, never asks a human to type a parameter.
- Offer: agent proposes the depth that clears the margin floor, flags stacking conflicts, and simulates redemptions.
- Launch: agent runs the checklist itself (link check, preview, consent, caps) and only escalates failures it cannot fix.
- Approvals: agent routes by rule, summarises what changed since last review, drafts the "request changes" into concrete edits it then applies.
- Comments: tag the agent in a thread ("why this subject line?") and it answers with evidence; a comment asking for a change becomes a proposed edit.
- Notifications: agent writes the digest in plain sentences ("3 things need you") rather than event dumps.
- Goals: progress, confidence and check-in text written from data; agent proposes re-plan when confidence drops.

## 6. Recommendations for our app
Priority: must / should / could. Acceptance checks are observable.

1. Unified calendar with undated "planned" lane, swimlanes (channel/goal/brand), drag-to-reschedule with live conflict markers and keyboard move. Extends F12, D3. Must. Check: an item without a date appears in a lane; dragging onto a collision shows the D3 marker before drop; arrow keys + Enter move an item.
2. Backwards-planned launch date: set a go-live and the plan sets asset, approval and QA due dates; slipping one shows the downstream impact. Extends F12/F9. Should. Check: moving go-live by 2 days moves dependent dates and lists changed items as a diff.
3. Budget grid with pacing: channel x month plan vs actual spend, pacing %, projected end-of-period, alert rules, reallocation with audit. Extends F10, D5. Must. Check: change a cell, see projected end and a log entry; an over-pace channel raises one notification with a fix suggestion.
4. Pacing explained and fixable by agent: "why off plan" sentence plus a reallocation diff. NEW (agent layer on F10). Should. Check: clicking a pacing alert shows a cause sentence and an Apply button that logs one catalog action.
5. Offer builder in plain language with live preview, stacking/priority table, limits (per person and total), channel exclusivity, budget cap, margin-floor line. Extends F14, D6. Must. Check: creating a conflicting offer shows which wins and why before save; cap reached pauses the offer and notifies.
6. Controlled-vocabulary UTM and link layer: workspace convention (allowed source/medium/campaign values), auto-tagging of every link in a campaign, lowercase enforcement, link check (status, redirect), per-link clicks. NEW. Must. Check: a free-text UTM cannot be saved; a campaign with 12 links tags all 12 on launch; a 404 link blocks the checklist.
7. Link and UTM audit: list of off-convention or dead links across live campaigns with one-click agent repair. NEW. Should. Check: seed a bad link; the audit lists it and Repair changes it in one logged action.
8. Generated launch checklist from campaign contents, items pass/fail/waive-with-reason, agent runs automated items first. Extends D16 pattern, D1, D9. Must. Check: an email+offer campaign shows only relevant items; a waive requires a reason and appears in the audit trail.
9. Approvals with request-changes, delegation, thresholds, and a "changed since you last looked" summary; decision is separate from comments. Extends F11, D8. Must. Check: approver sees a diff since their last view; request-changes returns the item to the owner with the notes attached.
10. Anchored comments (on a block, line, step, chart point) with resolve/reopen, mentions, and agent replies when asked; comment-to-edit proposals. Extends D15. Must. Check: resolving hides the thread; "show resolved" restores it; "@agent why" returns an answer linked to evidence.
11. Notification inbox: per-item done/snooze/open, snooze returns on new activity, snoozed excluded from badge, undo toast, needs-you separated from FYI. Extends D17. Must. Check: snooze an item, new comment on it brings it back; badge counts only unsnoozed needs-you.
12. Daily digest in plain sentences, per-person settings, quiet hours, one-tap approve from digest/mobile. Extends D17, F26, F8. Should. Check: digest lists 3 or fewer top items with actions; approving from phone view logs the same action as desktop.
13. Goals with measurable result, owner, confidence (on track / at risk / off track) derived from data with a written reason, history. Extends F9. Should. Check: a goal below forecast flips to at risk with a sentence naming the cause; no manual status update needed.
14. Brief template plus naming convention applied at creation (campaign, offer, audience names), editable per workspace. Extends F12. Should. Check: new campaign name is prefilled from convention; invalid name is explained inline.
15. Calendar of retail moments and holidays by region as read-only layer agents use in planning. NEW. Could. Check: toggling the layer shows moments; agent plans cite them.

## Tensions to surface (rule 5)
- Governance depth (approval rules, UTM vocabularies) vs rule 11 "dead simple first": resolve by defaults on, rules editors inside MC.ui.Details.
- Calendar drag/drop and countdowns: SLA timers (F11) must stay informational, per rule 9, no countdown pressure.
