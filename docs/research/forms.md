# Research: forms (builder, logic, submissions, consent, identity, triggers, embeds)

Scope: what a best-in-breed forms capability needs for Marketing Cloud, which has **no forms today**. Golden rules: Jotform for builder
experience and depth; Marketo and HubSpot for how forms plug into the marketing system (identity, consent, triggers, analytics).

Source confidence. Read this session from search results of official pages: Jotform help (layouts, conditions, limits, embeds, prefill),
Marketo developer docs (Forms 2.0 API, Lead Tracking) and Marketo community threads, HubSpot knowledge base (consent, progressive fields,
non-HubSpot forms, form analytics). Where a claim comes from practitioner knowledge or community posts, it is marked "(unverified here)"
or "(community)". Marketo and HubSpot pages were seen as search summaries, not full-page reads; verify before copying exact limits.
No Jotform page on auto-delete or on Tables/Reports internals was retrieved; those rows are marked.

## 1. Who sets the bar

| Tool | Best at | What we copy |
|---|---|---|
| Jotform | The builder: drag/drop, 2 layouts, 100+ field types, rich conditions, payments, signature, approvals, limits, reports | Builder UX and depth |
| Marketo | Forms as the front door to lead scoring and Smart Campaigns; progressive profiling; Munchkin cookie identity; JS API | Identity merge, "fills out form" triggers, program status, JS embed API |
| HubSpot | Forms write straight to CRM properties; consent and subscription types on the form; analytics with views and conversion rate; collected (non-HubSpot) forms | Field to property mapping, consent options, form analytics, capture from forms we did not build |

## 2. Jotform: builder and depth

### 2.1 Builder UX
- Drag and drop elements into three columns: Basic, Payments, Widgets. [Field overview](https://www.jotform.com/help/46-quick-overview-of-form-fields/)
- Two layouts. Classic groups questions on one or several pages and allows CSS and styling; Card shows one question at a time, is mobile
  first, and has built-in colour palettes, background images, icons, a Welcome page and a floating feedback button, with no custom CSS.
  Some fields do not exist in Card; switching shows a notice, and Jotform advises hiding rather than deleting fields that already have
  submissions. [Cards or Classic](https://www.jotform.com/help/494-cards-or-classic-which-one-should-i-use/),
  [Change layout](https://www.jotform.com/help/493-how-to-change-the-form-layout/)
- Jotform has no built-in switch of layout by device; a community workaround nests two forms. (Our opportunity: one form, one-question-at-a-time
  on phones by default, all-on-page on desktop, automatic.)
- Settings are tabs: Build, Settings (Conditions, Emails, Thank-you, Limits), Publish, Reports. Preview on desktop and phone. (unverified here for
  exact tab names)

### 2.2 Field types (what the field palette must cover)
Basic: short text, long text, email, phone, number, name, address, date, time, birth date, dropdown, single choice (radio), multiple choice
(checkbox), scale rating, star rating, slider, spinner, file upload (drag and drop), image, heading, paragraph, page break, divider, hidden field,
captcha, input table, matrix, signature, appointment/booking slot. Payments: 30+ gateways incl. PayPal, Stripe, Square, Apple/Google Pay; Product
List, subscriptions, donations, coupons, tax, shipping. Widgets: video, maps, social, fillable PDFs, etc.
Sources: [Field types](https://jotform.com/features/field-types), [Form fields](https://www.jotform.com/enterprise/features/forms/form-fields/),
[Signature](https://www.jotform.com/enterprise/features/forms/electronic-signature-form/), [File upload](https://www.jotform.com/enterprise/features/forms/file-upload/),
[Input table](https://www.jotform.com/enterprise/features/forms/input-table/), [Overview of fields](https://www.jotform.com/help/46-quick-overview-of-form-fields/).

### 2.3 Conditional logic
Settings -> Conditions offers these types: **Show/Hide field**, **Update/Calculate field** (assign a value or compute, e.g. total donations), **Enable/Require/Mask
field**, **Skip to / Hide a page**, **Change thank-you page or redirect**, **Send email based on answers**. Jotform AI can write a condition from a sentence.
Sources: [Smart forms](https://www.jotform.com/help/57-smart-forms-using-conditional-logic), [Conditional logic blog](https://www.jotform.com/blog/how-to-use-conditional-logic-for-more-efficient-forms/),
[Set conditions with AI](https://www.jotform.com/help/how-to-set-conditions-with-jotform-ai/).
Pattern: `IF all/any of (field operator value) THEN action`, multiple rules, ordered, with "else" implied by re-evaluation on every change.

### 2.4 Multi-page, progress, validation, prefill, hidden fields
- Page breaks create pages; a progress bar and per-page next/back; Card form is one question per page; conditional page skipping (above).
- Validation: required, type (email/phone/number), min/max, regex-like masks, allowed file types and sizes, unique answer; messages per field. (unverified here for full list)
- Prefill from URL parameters: key = field unique name, value = prefill; hidden fields prefill the same way; the "Clear hidden field values" setting
  can discard values; the URL shows the parameters. [Prefill](https://www.jotform.com/help/71-Prepopulating-Fields-to-Your-JotForm-via-URL-Parameters),
  [hidden fields thread](https://www.jotform.com/answers/444550-Empty-hidden-fields-filled-from-URL-params).
- Prefill also works on lightbox/feedback via query string or `iframeParameters`. [Parameters in lightbox](https://www.jotform.com/help/83-adding-parameters-in-lightbox-and-feedback-forms)

### 2.5 Limits, scheduling, spam
- Close a form automatically at a submission count, at a date and time, or whichever comes first, with a custom message. No built-in daily reset of the
  limit. [Limit submissions](https://www.jotform.com/help/137-how-to-limit-submissions-in-a-form)
- Spam: CAPTCHA field or reCAPTCHA widget; "unique submission" by browser or IP. A honeypot is not confirmed in current docs. Spam counts against the
  monthly submission quota (a pain point). [Prevent automated submissions](https://www.jotform.com/answers/1294199-how-can-i-prevent-automated-submissions),
  [Spam and limits](https://www.jotform.com/answers/2883659-spam-forms-affecting-monthly-limit)
- Usage limits: submissions, storage, signed documents are plan quotas; deleting does not free the usage count. [Usage and limits](https://www.jotform.com/help/408-understanding-your-account-usage-and-limits/)

### 2.6 After submit
- Notification email to the owner(s) and an autoresponder to the respondent, with field merge tags and conditional routing; thank-you page or redirect,
  conditionally. [Conditional email routing](https://www.jotform.com/ai/features/conditional-email-routing/)
- Approvals (workflow with approver steps), PDF generation, Tables (spreadsheet view of submissions), Inbox, Reports (visual reports and a submissions
  report with filters), integrations (100+) and webhooks, GDPR mode (anonymise and encrypted submissions), HIPAA tier, translations (multilingual forms),
  accessibility options, and templates (10,000+) and themes. (unverified here: the pages for these were not retrieved; they are standard Jotform features.)

### 2.7 Embeds
Publish tab: share link, iframe, JS embed, lightbox (opens on click), feedback button (fixed tab that opens a modal). Forms always render in an iframe;
script conflicts are common and support recommends the plain iframe. [Lightbox](https://www.jotform.com/help/220-how-to-create-a-lightbox-form/),
[Feedback and lightbox](https://www.jotform.com/blog/custom-feedback-buttons-and-lightbox-forms).

### 2.8 What Jotform lacks that we can beat
No marketing identity (a submission is a row, not a person with consent and history), no program/journey triggers, drop-off is weak, spam eats quota,
no per-field consent proof. These are our wedge: a form is the front door to a **person**.

## 3. Marketo: how forms integrate

- **Forms 2.0 JS API.** `MktoForms2.loadForm(baseUrl, munchkinId, formId, cb)` renders an embedded form; `whenReady`, `onValidate`, `onSubmit`, `onSuccess`,
  `submit()`, `vals()`, `setValues()`, `addHiddenFields()`; use `whenReady` for listeners outside `loadForm`, handlers must be idempotent on pages with several
  forms. [Forms API reference](https://experienceleague.adobe.com/en/docs/marketo-developer/marketo/javascriptapi/forms-api-reference),
  [Examples](https://experienceleague.adobe.com/en/docs/marketo-developer/marketo/javascriptapi/examples), [onSuccess gotchas (community)](https://experienceleaguecommunities.adobe.com/adobe-marketo-engage-27/forms-2-0-onsuccess-callback-appears-to-fire-twice-on-a-form-submission-165958)
- **Progressive profiling.** Enable in form settings, drag fields into the progressive area, choose how many to show at a time; fields already known are
  replaced by the next unknown ones; fields outside the block always show. Visibility rules inside progressive blocks are a known trouble spot
  (if the first block is hidden and empty, later fields never appear). [Tips and tricks](https://experienceleague.adobe.com/en/docs/events/the-skill-exchange-recordings/marketo/feb2021/forms-tips-and-tricks),
  [Visibility with progressive (community)](https://experienceleaguecommunities.adobe.com/adobe-marketo-engage-27/progressive-profiling-caution-when-using-visibility-rules-190743).
  Lesson for us: never make required or conditional logic depend on a field that may be hidden by profiling; evaluate known values first, then logic.
- **Hidden fields and attribution.** Hidden fields capture UTM, referrer, page, campaign, and a cookie value; set by URL parameter or JS; pre-filled for known leads
  (autofill) with the option "do not override existing". (unverified here for exact UI labels)
- **Visibility rules.** Show field B if field A equals X; used for state-by-country. (see Tips and tricks above)
- **Identity.** Munchkin sets `_mkto_trk`, creating an anonymous lead; on form submit the cookie's anonymous activity merges into the known lead; per browser, so a new
  browser starts anonymous again. Dedupe key for form posts is email (plus partition/brand in some set-ups); tracked-email click links (`mkt_tok`) tie the visitor to the
  recipient so a form fill resolves to the same person. [Lead Tracking API](https://experienceleague.adobe.com/en/docs/marketo-developer/marketo/javascriptapi/lead-tracking),
  [Dedupe (community)](https://experienceleaguecommunities.adobe.com/adobe-marketo-engage-27/native-de-dupe-behavior-for-form-submissions-147088),
  [Munchkin cookie (community)](https://experienceleaguecommunities.adobe.com/marketo-27/clearing-the-munchkin-cookie-and-the-tracking-mkt-tok-from-a-form-post-147493)
- **Triggers and program membership.** Smart campaign trigger "Fills Out Form" with constraints (Web Page, Source URL, Referrer); always constrain by page or
  you catch other programs. A form fill adds the person to the program and sets the first status of the program's channel; program status drives CRM campaign status.
  Flow steps: change score, add to list, change data value, send email, interesting moment, request campaign. [Community: fills out form scoping and status](https://experienceleaguecommunities.adobe.com/adobe-marketo-engage-27/fills-out-form-trigger-but-isn-t-created-by-197632),
  [status on form fill (community)](https://experienceleaguecommunities.adobe.com/adobe-marketo-engage-27/why-lead-fall-into-member-status-even-if-ony-status-registered-in-smart-campaign-182235)
- **Landing page vs embedded.** Marketo landing pages get the form natively with follow-up page and prefill; external pages use embed code and need Munchkin and (for
  prefill and progressive) extra set-up. [Progressive on external pages (community)](https://experienceleaguecommunities.adobe.com/adobe-marketo-engage-27/progressive-profiling-required-fields-and-hide-fields-on-non-marketo-lps-181207)
- **Double opt-in.** No official first-class feature found; practitioners build it with a hidden "confirmed" field, a confirmation email with a link to a confirm page, and
  a campaign that flips the opt-in flag. [Community thread](https://nation.marketo.com/t5/product-discussions/form-submission-due-to-data-field-request-double-opt-in-before/m-p/323036)
- **Pitfalls to design out:** triggers firing for people who did not submit; trigger and filter races when activities arrive in the same second; unscoped triggers.

## 4. HubSpot: how forms integrate

- **Forms write properties.** Each field maps to a contact (or company/deal/ticket) property; the form defines what is collected, the property is the memory. (unverified
  here for the exact editor text; widely documented)
- **Progressive fields** (legacy editor): a queued field shows only when the contact has no current or past value; cannot combine with "always create contacts for new email";
  HubSpot advises keeping Email on every form so dedupe works; interacts with "pre-populate known values" (known values show for normal fields; queued fields replace known ones).
  [Progressive fields](https://knowledge.hubspot.com/forms/use-progressive-fields-in-forms)
- **Dependent fields:** show a field when another field has a value; consent privacy element could not be made dependent on country (community ask), workaround is a dependent
  checkbox plus a workflow that sets legal basis. [Idea thread](https://community.hubspot.com/t5/HubSpot-Ideas/Allow-GDPR-Consent-form-field-to-be-dependent-field/idc-p/190915)
- **Consent and subscription types.** "Data privacy options": collect consent per subscription type (opted in / not opted in or out / opted out, three states), add several subscription
  checkboxes to one form, include a privacy policy statement; consent through forms covers marketing email, not SMS. [Notice and consent](https://knowledge.hubspot.com/forms/add-notice-and-consent-information-to-your-hubspot-form),
  [Default GDPR language](https://knowledge.hubspot.com/privacy-and-consent/set-default-notice-and-consent-language-for-gdpr-enabled-forms-documents-and-meetings),
  [GDPR playbook](https://www.hubspot.com/data-privacy/gdpr/hubspot-product-playbook). Records "legal basis for processing" and "legal basis explanation".
- **After submit options:** thank-you message or redirect, notification emails to users, follow-up email to the submitter, add to list, set lifecycle stage, enrol in workflow,
  create a record. Workflows start on "Form submission" (specific form, optional page filter). (unverified here, standard HubSpot behaviour)
- **Collected forms (non-HubSpot).** With the tracking code, HubSpot captures plain HTML `<form>` submissions on your site: not in an iframe, no JS bound to submit, no hidden fields
  collected, no sensitive fields, present at initial page load, partial submissions possible on failed validation, up to 10,000 such forms; viewable and exportable on the form page.
  [Use non-HubSpot forms](https://knowledge.hubspot.com/forms/use-non-hubspot-forms)
- **Analytics.** Views, submissions, conversion rate = submissions / views; API submissions count as submissions but not views; refreshed about every 40 minutes; repeat submissions
  inflate counts versus unique contacts; breakdown new vs existing contacts and by source. [Analyze submissions](https://knowledge.hubspot.com/forms/analyze-form-submissions-data)
- **Identity.** Contacts dedupe on email; the `hubspotutk` cookie ties earlier anonymous page views to the contact once the email is submitted. (unverified here; documented HubSpot behaviour)
- **Embeds.** Embed script (JS) or raw HTML (developer), standalone page, pop-up form (exit intent, scroll depth, time, banner and slide-in), form API v3 for server submits.
  (unverified here)

## 5. Cross-tool patterns (the synthesis)

1. A form is a **door into a person record**, not a table. Submit = identify + record consent + set attributes + fire triggers + attribute source, in one logged unit.
2. Two depths: simple (one-question cards, six field types, one-click publish) and full (logic, calculations, payments, signatures, API).
3. Known-visitor handling is the differentiator: prefill what we know, ask only what we do not (progressive), never re-ask consented fields.
4. Consent is captured per purpose and channel with the exact words shown, version and proof stored.
5. Analytics at field level: views -> starts -> field-by-field progress -> submits, and **what happened to those people next**.
6. Embedding must work on pages we did not build, with a stable JS API for events.

## 6. Where Marketing Cloud is today (from our code)

| Area | What exists | Evidence |
|---|---|---|
| Landing pages | Block pages (hero, products, offer, FAQ, sign-off) published as a logged `landing/publish` action; strict CSP with `form-action 'none'` and no script; custom-code pages in a CSP sandbox with `form-action 'none'` and opaque origin | `js/core/landing.js`, `server/src/pages.js` |
| Public endpoints | `GET /p/:ws/:slug` (120/min), `/a/:ws/:id`, unsubscribe `/u/:ws/:pid/:ch/:sig` (signed), `/hooks/...` (provider verified), `POST /api/workspaces` (10/h). **No public write endpoint a visitor can POST a form to** | `server/src/app.js`, `unsub.js` |
| Consent | Ledger per person, channel and purpose; sources enumerated (manual, import, preference_centre, one_click, body_link, double_opt_in, sms_stop, undo); settings.doubleOptIn; topics and frequency prefs; actions `consent/record`, `consent/prefs`, `consent/settings`. **No `form` source, no consent text/version in the proof** | `js/core/consent.js` |
| Real workspace | Server profiles(email, phone, attrs, consent), events, consent_log, suppressions, audit_log; client replays a logged action stream; every user action appended to `/api/actions` | `docs/BACKEND.md`, `js/core/real.js` |
| Triggers | Programs have trigger types (e.g. `no_order`, event-based); journeys have `entry` and `waitUntil` event steps. **No "submitted form X" trigger or event** | `js/core/programs.js`, `js/core/journey.js` |
| Rail | Home, Goals, Approvals, Campaigns, Audiences, Content, Results, Agents + Search, Help, Claude, Settings | `docs/PRODUCT.md` section 2, `js/app.js` |
| Agents | 11 roles incl. Designer, Brand & Compliance Reviewer, Lifecycle Manager, Data & Deliverability Steward, Insight Analyst; Ask an agent anywhere; review gates | `docs/AGENTS-V2.md` |

Implication: the landing renderer deliberately forbids forms (`form-action 'none'`). Forms need a **separate, narrow public surface** (own route, own CSP, own tokenised
submit endpoint) rather than loosening the landing page CSP.

## 7. Ranked gap list

| # | Gap | Why it ranks | Source of bar |
|---|---|---|---|
| 1 | No public submit endpoint, no capture of a person from outside | Without it nothing else matters | all three |
| 2 | No form object, builder or published form | Core capability | Jotform |
| 3 | No identity resolution on submit (dedupe on email, merge anonymous cookie activity) | Duplicates poison audiences and consent | Marketo, HubSpot |
| 4 | Consent not captured per form with exact text, version and proof; no `form` consent source | Legal exposure; our consent ledger is ready for it | HubSpot |
| 5 | No "submitted form" event to programs, journeys, goals, audiences | Forms would be dead ends | Marketo |
| 6 | No spam protection and rate limits on a public write path | Abuse and cost | Jotform, ours |
| 7 | No submissions inbox | Teams need to see and act on entries | Jotform Tables/Inbox |
| 8 | No form analytics (views, starts, field drop-off, conversion, downstream revenue) | Insight Analyst has nothing to read | HubSpot, Jotform |
| 9 | No conditional logic, multi-page, validation | Depth like a dedicated tool | Jotform |
| 10 | No prefill, hidden fields, UTM and referrer capture, progressive profiling | Beginner-simple but smart | Marketo, HubSpot |
| 11 | No embeds (JS, iframe, lightbox, slide-in) and no JS events API | External sites | Jotform, Marketo |
| 12 | No capture from forms we did not build | Coverage of existing sites | HubSpot |
| 13 | Payments, e-signature, file upload, approvals | Depth, later waves | Jotform |
| 14 | Translations, themes, templates, accessibility audit | Quality | Jotform |
| 15 | Outbound webhooks and data retention per form | Dev platform and GDPR | Jotform, HubSpot |

## 8. Product shape (thesis check)

Thesis effect: forms make **agents capture people, not just message them**; you state "get 500 trail-guide sign-ups this month" as a Goal, the Designer builds the form and
page, the Reviewer checks the consent words, the Lifecycle Manager wires the welcome journey, the Insight Analyst reports drop-off, and you approve only the real decisions
(the form going live; consent wording). Forms are things agents make, not a standalone form-builder app.

Ten-second test: Form page header reads "Trail guide sign-up: 412 people this month, 38% finish. Most leave at Phone number. Designer proposes removing it. [Review change]".

What would make it unmistakably agentic and memorable (rule 6):
- Describe the form in one sentence; the Designer drafts it from brand book, offer and goal, with the Reviewer's consent check shown inline before you see it.
- "Drop-off fixer": the Insight Analyst finds the field where people leave and proposes a one-click variant; the Experiment Lead runs it as a test with holdout.
- Each submission shows a person's whole story: the ad or email that brought them, what the form changed on their profile, which journey they entered and what they bought after.
- Known visitors never see a field we already know (shown as "Welcome back, Sam: just one question").

## 9. Requirements

MUST = ship in the first release; SHOULD = next wave. Each has an observable acceptance check ("AC").

### 9.1 Form object and builder
- **F1 MUST** A Form is data in the world slice (e.g. `world.content.forms {byId, order}`) with id, slug, name, status (draft, live, closed), version, pages, fields, rules, settings, consent block,
  confirmation, follow-up, embed settings. State changes are catalog actions (`form/create`, `form/update`, `form/publish`, `form/close`, `form/restore`), replay deterministic.
  AC: create, edit, publish a form, replay the log from empty: world digest identical across two runs (`node tools/smoke.js 500`).
- **F2 MUST** Field palette, simple default: short text, long text, email, phone, number, date, dropdown, single choice, multiple choice, checkbox (single), rating, heading/paragraph,
  hidden, consent. Detailed (in `MC.ui.Details`): name, address, time, scale, slider, file upload, signature, input table, page break. Later (SHOULD): payment, product list, appointment.
  AC: each type renders in builder, preview and published form; each has a unit test for normalise, validate, and submit round-trip.
- **F3 MUST** Builder is a live preview on the real form (no separate canvas): add field by click or drag, reorder by drag and keyboard (arrow keys with a move handle), inline edit label,
  per-field settings (required, help text, placeholder, width, map to property).
  AC: e2e adds, reorders by keyboard only, edits, publishes; accessible names on every control.
- **F4 MUST** Two presentations from one form: **Steps** (one question per screen, mobile first) and **Page** (all on one screen); default auto (Steps on phones, Page on desktop), override per form.
  AC: same form at 390 px and 1280 px shows different layouts; submission payload identical.
- **F5 MUST** Describe-a-form: a sentence creates a draft (Designer), always as a reviewable draft. AC: "newsletter sign-up with first name and interests" yields email + first name + topic checkboxes mapped to
  consent topics and a consent block.
- **F6 SHOULD** Templates (sign-up, preference update, event registration, contact us, lead magnet download, survey, waitlist, quote request) and themes that read the brand book
  (colours, type, radius, voice). AC: switching theme changes form and keeps content; contrast check passes in light and dark.
- **F7 SHOULD** Undo and version history, side-by-side diff of draft versus live, restore. Reuse existing version patterns from landing pages (`changedSincePublish`).
- **F8 SHOULD** Translations: per-language label set, language picked from the browser or URL, fallback to default; Copy Drafter proposes translations.

### 9.2 Logic, validation, prefill
- **L1 MUST** Rules: `IF all/any (field op value) THEN` show/hide field, show/hide page, skip to page, require, change confirmation (message or redirect), set a value. Operators: is, is not, contains,
  starts with, is empty, is filled, greater/less than, before/after (dates). Evaluated client-side for UX and **again server-side on submit** (hidden fields' values are dropped; hidden required fields are not required).
  AC: a form with "if Country is US, show State" submits with state when shown; a crafted POST with state while hidden has it discarded and logged.
- **L2 MUST** Validation per type (email shape and MX-free check, phone to E.164, number range, text length, regex in Details, date range), friendly messages beside the field, first-error focus, same rules server-side.
  AC: invalid email returns 422 with field-level errors; client and server give the same message keys.
- **L3 SHOULD** Calculations (sum, multiply, tiers) and "update field" rules for quote forms. AC: quantity x price shows total live and matches server recomputation.
- **L4 MUST** Prefill: from a known person (signed link in our emails, `?p=` token, or first-party cookie) and from URL parameters; known values show prefilled (editable); consent never prefilled as granted.
  AC: link from an email opens the form with first name and email set; the submit merges into that person.
- **L5 MUST** Hidden fields with sources: URL parameter, UTM set (source, medium, campaign, term, content), referrer, landing page, form page URL, campaign id, message id, goal id, a fixed value.
  Stored on the submission and mapped to profile attributes only if mapped. AC: visit with `?utm_source=news` yields `utm_source=news` on the submission and in the inbox.
- **L6 SHOULD** Progressive profiling: for a known person, replace already-known fields with the next unmapped ones (up to N), never replace email or consent; when logic references a skipped field,
  use the stored value. (Lesson from Marketo trouble with visibility rules.) AC: second visit shows two new questions and not the answered ones; rules still evaluate.
- **L7 SHOULD** Submission limits and schedule: close at N submissions or at a date, whichever first; per-person limit; message when closed; reopen is a logged action.
  AC: with limit 3, the fourth POST returns 410 and the page shows the closed message.

### 9.3 Submissions inbox
- **S1 MUST** A Submissions view per form (Inbox): newest first, status (new, handled, spam, deleted), person link, source/campaign, answers, consent shown, time; search; filters (date, status, source, field value);
  bulk actions (mark handled, mark spam, delete, export). Reads from server in a real workspace; sample workspace shows a deterministic sample.
  AC: submit twice (one spam via honeypot): inbox shows one new and one spam; export CSV has the same columns as filters.
- **S2 MUST** Each submission links to the person's profile and shows "what happened": profile fields changed (before and after), consent recorded, programs/journeys entered, audience added, welcome sent.
  AC: opening a submission lists at least the consent entry and the journey it started.
- **S3 SHOULD** Notifications: send to people or an agent (Slack-like channel, email) when a form gets a submission, with conditional routing by answer; a daily digest instead for busy forms.
  AC: rule "if Topic is Wholesale, notify sales" fires only for that answer.
- **S4 SHOULD** Edit and delete (DSAR): delete a submission and, on request, the person's data via the existing `POST /api/dsar`. AC: erase removes answers and file uploads and writes an audit entry.
- **S5 SHOULD** Approvals workflow for submissions that need a decision (membership applications): states, approver, comment. (Jotform Approvals.)
- **S6 MUST** Retention per form: keep answers N days (default 365) then delete or anonymise; file uploads separately. AC: job `forms/retention` removes expired answers and logs counts; profile consent history stays.

### 9.4 Analytics
- **A1 MUST** Form analytics (Results and on the form): views (unique), starts (first field interaction), submits, conversion rate = submits / views (same definition as HubSpot, said in a plain gloss),
  by day, by source/campaign, by device, new versus known people, spam rate. API/server submits counted as submits but not views. AC: counts reconcile with the submissions table within one event.
- **A2 MUST** Field-level funnel: reached, filled, errors, time spent, abandoned-at; "leaves here" highlighted; the chart follows the dataviz skill (sorted horizontal bars or a funnel as bars, table view, hover).
  AC: a field with 40 percent exit ranks first and appears in the page sentence.
- **A3 MUST** Downstream: revenue and orders from people who submitted (credited versus incremental, with holdout where possible), unsubscribe within 30 days, first-message open rate.
  AC: numbers come from `MC.metrics`, not computed in the view.
- **A4 SHOULD** A/B test of a form (variant fields or copy) run by the Experiment Lead through existing experiments with a holdout. AC: winner declared only when the existing experiment rule says so.
- **A5 SHOULD** Alert (Insight Analyst) when conversion falls below the form's own 14-day range or spam rate spikes.

### 9.5 Consent
- **C1 MUST** A form with any marketing channel capture has a consent block: purpose, channel(s), exact text, link to the privacy policy, unticked checkbox by default (never pre-ticked), version id.
  Submitting records `consent/record` with source `form`, proof = {formId, formVersion, textHash, text, url, ip hash, user agent hash, at}. AC: ledger entry shows the exact wording the person saw even after the form is edited.
- **C2 MUST** Add `form` to `CS.SOURCES` and `CS.SOURCE_TEXT` ("Signed up on a form"); consent is per channel and topic mapped to `consent.settings.topics` (HubSpot's per-subscription-type pattern). SMS consent needs its own
  checkbox and text. AC: email-only consent never enables SMS.
- **C3 MUST** Double opt-in honours `consent.settings.doubleOptIn`: submit records `none` pending, sends a confirmation message, the confirm link records `double_opt_in` granted; the person is not messaged marketing before that;
  confirmation expires (default 7 days). Marketo shows this is not a native feature elsewhere, so ship it ourselves. AC: with the setting on, sends to a pending person are blocked with reason "awaiting confirmation".
- **C4 MUST** Region-aware: show the consent block always by default (simple, safe); optional "only for these countries" in Details. Never infer silently. Consent text for GDPR regions requires a lawful-basis field on the form
  (consent, legitimate interest for transactional, contract). AC: a form without a consent block cannot add a person to marketing audiences (they are recorded as contact-only).
- **C5 MUST** Brand & Compliance Reviewer gate: a form cannot be published until the Reviewer has passed consent copy (specific, unbundled, plain words, no pre-ticked, privacy link present, sender named),
  an agent verdict recorded. AC: a form with a pre-ticked consent box is sent back with the reason.
- **C6 SHOULD** Preference update form type reuses the preference centre (topics and frequency). AC: submit changes `consent/prefs`.
- **C7 MUST** Withdrawals via form or message go through the same ledger; suppression always wins.

### 9.6 Identity and dedupe
- **I1 MUST** On submit: normalise email (trim, lower-case, Unicode normalise; plus-addressing kept), phone to E.164; look up profile by normalised email hash within the workspace; if found, update mapped attributes
  per the form's **write rule** (fill blanks only by default; "overwrite" per field in Details; never overwrite with empty); if not, create. Never create duplicates from concurrent posts (unique constraint on `(workspace_id, email_norm)`).
  AC: two simultaneous POSTs with the same email yield one profile and two submissions.
- **I2 MUST** Anonymous-to-known: a first-party visitor id cookie (`mc_vid`, first party on the customer's domain when embedded; scoped token when on our hosted page) recorded on page and form views; on submit, earlier events with
  that id attach to the person. No cross-site tracking. Consent for the cookie follows the site's own banner (SHOULD honour a `consent` flag in the embed). AC: view page, then submit; the earlier page view appears in the person's timeline.
- **I3 MUST** Field mapping UI: every field maps to a profile attribute (existing schema from `GET /api/schema`) or creates a new one; type compatibility is checked; mapping is visible in the form and in the inbox.
  Owner: Data & Deliverability Steward proposes mapping, you approve. AC: mapping an email field to a number attribute is refused.
- **I4 SHOULD** Merge on conflict (email matches one person, phone another): flag as a data-quality card to the Steward, never auto merge two profiles that both have order history.
- **I5 MUST** Bot-submitted and unsubscribed emails: a submission for a suppressed address records the submission, does not re-subscribe, and tells the visitor neutrally ("Thanks"), without confirming whether the address is suppressed.
  AC: suppressed address submits; consent remains withdrawn, inbox shows reason.

### 9.7 Triggers into goals, programs, journeys, audiences
- **T1 MUST** Emit an event `form_submitted {formId, formVersion, source}` into the event ledger on every accepted submission (and `form_viewed`, `form_started` for analytics, not for triggers).
  AC: event visible in the person's timeline and `GET /api/events?type=form_submitted`.
- **T2 MUST** Program trigger `submitted form` (with form, optional answer conditions and page/source filter, constrained by default to that form, so unscoped triggers cannot happen -- a Marketo pitfall) and journey entry `submitted form`
  plus journey step `wait until submits form`. Existing re-entry and cap rules apply. AC: new program trigger in the programs list; sample person enters on submit within one work pulse.
- **T3 MUST** Audience conditions: "submitted form X (in last N days)", "answered Y on form X", "form source = Z". AC: audience count updates after a submission.
- **T4 MUST** Goal linkage: a Goal can have a lead capture target ("500 sign-ups"); progress counts distinct new people from the form; goal page shows the form as one of its parts.
  AC: goal progress line moves when submissions arrive.
- **T5 SHOULD** Form-driven actions: add to audience, set attribute, assign owner, create a task for a human, send immediate confirmation (transactional), ask an agent to follow up. All logged catalog actions with Undo where low risk.
- **T6 SHOULD** Program/campaign status: forms attached to a campaign set the person's campaign membership and first status (Marketo pattern). AC: report shows "registered" count for the campaign.

### 9.8 Server endpoints
New module `server/src/forms.js` mounted like `pages.js`; migration `008_forms.sql`: `forms` (workspace_id, id, slug, version, definition jsonb, status), `form_submissions`
(id, workspace_id, form_id, form_version, profile_id, answers jsonb, hidden jsonb, status, ip_hash, ua_hash, at, spam_score), `form_views` (aggregated counters per day/source plus unique visitor hashes), `form_files`.
Definitions are published by the existing logged-action path (`form/publish`) and **re-validated field by field on the server** (same pattern as `pages.js clean`).

| Endpoint | Purpose | Notes |
|---|---|---|
| `GET /f/:ws/:slug` | Hosted form page | Own strict CSP: `form-action 'self'`, scripts from our origin only (hash/nonce), no framing unless embed allowed; `Cache-Control` short; 404 if not live |
| `GET /f/:ws/:slug/embed.js` | Loader script for external sites | Creates an iframe (default) pointing at `/f/.../frame` and exposes `MCForms` events API; versioned, SRI-friendly, `Cache-Control: public` |
| `GET /f/:ws/:slug/frame` | The iframe document | `frame-ancestors` set from the form's allowed domains list (default: any, with warning) |
| `POST /f/:ws/:slug/submit` | **Public submit** | JSON or form-encoded; max body 64 KB (files handled separately); CORS `*` limited to the form's allowed origins when set; returns `{ok, id, next}` with a generic error shape |
| `POST /f/:ws/:slug/view` | Record view/start/field events (beacon) | Batched, sampled, rate-limited, no PII |
| `POST /f/:ws/:slug/upload` | Signed upload target for file fields | Type sniffing, size cap, virus scan hook (SHOULD), private storage, never served from our origin |
| `GET /api/forms`, `GET/PATCH/DELETE /api/forms/:id` | Authenticated management | Owner token; audit entries |
| `GET /api/forms/:id/submissions?status&q&cursor` | Inbox | Cursor paged; masked emails by default |
| `PATCH /api/forms/:id/submissions/:sid` | Mark handled/spam | Audited |
| `GET /api/forms/:id/analytics?from&to` | Views, starts, submits, funnel | Aggregates only |
| `POST /api/forms/:id/test-submit` | Dry run of mapping, logic, consent, triggers | Writes nothing; returns what would happen |
| Webhooks | `form.submitted`, `form.spam`, `form.closed` through existing `/api/webhooks` (devplatform) | HMAC signed, retry with backoff |

Spam and abuse (MUST on the public write path):
- **SP1** Layered: honeypot field (hidden, name varies per render), time-to-submit minimum (reject under 2 s), per-render signed token with expiry (anti-replay, binds form version), per-IP and per-form rate limits
  (suggest 10/min/IP, 600/hour/form, then 429 with `Retry-After`), duplicate payload detection, disposable-domain and role-address flags (flag, not reject), optional CAPTCHA (Turnstile/hCaptcha/reCAPTCHA) enabled automatically
  when spam score or rate crosses a threshold (so beginners get no puzzle by default). AC: scripted POST without token gets 400; a 30-request burst gets 429; honeypot-filled submission is stored as spam, not counted in conversion.
- **SP2** Spam never reaches profiles, journeys, or sends and never counts toward conversion; it is stored (default 30 days) so false positives can be restored. AC: restore from spam creates the profile and fires the trigger once.
- **SP3** Hard limits: 100 fields, 50 pages, 2 MB answers, 10 files of 10 MB, answer text strip control chars, **all output escaped** (reuse `esc`/`txt` from `pages.js`), no HTML in labels. AC: `<script>` in a text answer shows as text in inbox, email notifications and export (CSV formula injection neutralised with a leading apostrophe).
- **SP4** Origin and CSRF: submit accepts only requests that carry the render token; cookies are not needed for auth. Embedding allow-list; `Referrer-Policy: no-referrer` plus explicit UTM capture from our own script.
- **SP5** Privacy: IP and user agent stored only as salted hashes (rotating monthly) unless the form's consent text covers them; DSAR deletes by person.
- **SP6** Email enumeration: the same response whether the address is new, known or suppressed (I5).
- Tests mirror `server/test/run.js`: fixtures for logic, consent, dedupe, rate limit, spam, XSS strings, oversize bodies.

### 9.9 Embedding
- **E1 MUST** Hosted link `https://.../f/:ws/:slug` and iframe snippet; copy buttons in Publish, live preview of the snippet. AC: pasting the iframe into a blank HTML page shows a working form on a third-party origin.
- **E2 MUST** Forms as a **block on our landing pages**: a new landing block type `form` (references a formId) rendered by `server/src/pages.js` as an iframe to `/f/...` (landing CSP keeps `form-action 'none'`,
  add `frame-src` for our own origin only). `L.BLOCK_TYPES` and the server whitelist change together (the existing "repeat limits" rule). AC: a published page shows the form; page CSP still blocks every other script and form post.
- **E3 SHOULD** JS embed with display modes: inline, popup (button or time/scroll/exit-intent trigger), slide-in, top banner; frequency rules (once per visit/week), suppress for known submitters, mobile rules. Events: `ready`, `view`, `start`, `fieldChange`,
  `validationError`, `submit`, `success`, `close` through `window.MCForms.on(...)` and `postMessage`; `MCForms.prefill({...})`, `MCForms.setHidden(name, value)`, `MCForms.open()`. Mirrors Marketo's `whenReady/onSuccess/onValidate` model. AC: host page script receives `success` with submission id.
- **E4 SHOULD** Capture from forms we did not build (HubSpot's "collected forms"): a snippet with an opt-in selector list that observes plain `<form>` submit on the customer's site and posts hidden-field-free, non-sensitive fields to a "Captured form" object
  (same pipeline, `source=captured`), with a denylist for password, card, health fields. Consent can only be recorded if the form has a consent checkbox we can read. AC: a static form on a test page appears in the inbox and creates a contact-only person.
- **E5 SHOULD** Native webhook/API in: customers' own backends POST to `/api/forms/:id/ingest` with an API key (server to server), counted as submits not views.
- **E6 SHOULD** Accessibility baseline on every output: labels bound to inputs, error summary with focus, `aria-live` for validation and confirmation, 4.5:1 contrast checked against theme, keyboard only complete, reduced motion, 44 px targets, no CAPTCHA that blocks assistive tech;
  a pre-publish accessibility check by the Reviewer (existing review gate). AC: axe run in e2e on hosted and embedded form returns zero serious violations.

### 9.10 Payments, signature, files (depth waves)
- **P1 SHOULD** File upload field (types, size, count; stored private; shown in inbox with scan state). **P2 SHOULD** E-signature field (typed or drawn; stored with timestamp and hash of the document text and consent to e-sign; not marketed as legally qualified in all jurisdictions).
- **P3 COULD** Payments through the connected processor (Stripe first), product list, coupon, tax; payment status on the submission; never store card data. Defer; our product is marketing, not commerce.

## 10. Navigation (CLAUDE.md rule 10)

Constraint: minimal icon rail, no labelled sidebar of objects, no new top bar. Eight working icons already.
Options considered:
1. New rail icon "Forms". Pro: discoverable. Con: a ninth item; reads as an incumbent-style object list (rule 8).
2. **Recommended: Forms live inside Content** (the rail's Content icon) as a segmented tab "Pages | Forms | Assets" (the landing pages already live there). Submissions open from the form page and surface as: Home brief
   ("38 new sign-ups, 3 need a look"), Audiences (people, with `Joined via` column), Results (form conversion and funnel next to campaign results), Approvals (consent wording, going live), and in Search (palette: "New form", "Form: Trail guide").
3. Goal-first creation: "New goal" can end in a form; a Goal's detail shows its form beneath the plan. Forms are born from goals more often than from a blank builder.
Tension to surface (rule 5): Content is already wide; if forms usage grows, move to option 1 later. Do not put a labelled Forms item anywhere on the phone bottom bar; it lives under More -> Content.
Page rule (rule 11): the Forms tab opens on one sentence ("2 forms live, 412 sign-ups this month") and one primary action ("New form"); logic, mapping, consent versions, retention are in `MC.ui.Details`.

## 11. Agents and skills

| Agent | Duty for forms | New skills (Ask an agent) |
|---|---|---|
| **Designer** | Builds the form (and the page around it) from a brief, brand book, offer; chooses Steps/Page; fixes mobile issues; applies theme | `form.draft` (from sentence), `form.restyle`, `form.fix-mobile`, `form.shorten` (remove fields to reduce drop-off) |
| **Copy Drafter** | Labels, helper text, error text, confirmation message, welcome email text, translations | `form.copy`, `form.translate` |
| **Brand & Compliance Reviewer** | Gate before publish: consent wording, lawful basis, unbundled choices, no pre-ticked box, privacy link, sender named, accessibility, claims; flags expiring wording | `form.consent-check`, `form.a11y-check` |
| **Data & Deliverability Steward** | Maps fields to attributes, proposes new attributes, watches duplicates, disposable addresses, bounce on welcome, spam rate, suppression collisions, sync of ingested forms | `form.map-fields`, `form.dedupe-review`, `form.spam-review` |
| **Lifecycle Manager** | Wires follow-up: welcome journey, confirmation, double opt-in email, program trigger, re-entry rules, caps | `form.wire-followup`, `form.preference-form` |
| **Audience Strategist** | Creates "submitted form X" audiences, lookalikes of high-value sign-ups, form source segments | `form.audience` |
| **Insight Analyst** | Reads drop-off per field, source quality (sign-up to purchase), spam anomalies; weekly "form health" line in the brief; explains why conversion moved | `form.dropoff`, `form.explain-change`, `form.source-quality` |
| **Experiment Lead** | Tests form variants (shorter form, step vs page, headline) with holdouts | `form.test` |
| **Campaign Manager** | Attaches a form as the response mechanism of a campaign or event, sets status on registration | `form.attach-to-campaign` |
| **Budget Pacer** | Cost per sign-up by channel | reads `form_submitted` credited by source |
| **Planner (Lead)** | Splits a lead-capture goal into steps: audience, form, page, review, journey | plan template "Capture sign-ups" |

Hand-offs (visible in the Activity log, plain voice): Planner -> Designer ("form drafted: 4 fields"); Designer -> Reviewer ("consent wording needs the privacy link"); Reviewer -> Copy Drafter (sent back with reason);
Steward -> Lifecycle Manager ("fields mapped, welcome journey can start"); Insight Analyst -> Designer ("38% leave at Phone number; remove it?").
Review gate (AGENTS-V2): form publish needs Reviewer pass; consent text change after publish creates a new version and needs a new pass; mapping changes need Steward pass; spend-bearing form ads need Budget Pacer.
Authority: Designer drafts alone; publishing to a public URL always asks you (a real decision); removing a field or editing consent wording always asks; spam handling and tagging are done-then-shown with Undo.

## 12. Build order

1. **Wave 1 (MUST core):** form object and catalog actions, builder (core palette, Steps/Page), consent block with `form` source and ledger proof, `POST /f/:ws/:slug/submit` with layered spam protection and rate limits, dedupe on email,
   `form_submitted` event, program/journey/audience triggers, inbox, basic analytics, hosted page and iframe, landing `form` block, Reviewer gate. Sample workspace runs the same code with sample submissions (labelled) and deterministic replay.
2. **Wave 2:** conditional logic (all types), prefill and hidden fields and UTM, double opt-in, progressive profiling, JS embed with popups and events API, notifications, retention, field-level analytics, A/B tests, translations, templates and themes.
3. **Wave 3:** collected forms from external sites, file upload, signature, calculations, approvals, payments, server-to-server ingest, outbound webhooks per form, advanced accessibility reporting.

## 13. Open questions (ask, do not guess)

1. Rail: accept forms under Content (recommended) or add a ninth rail icon?
2. Do we host the iframe under `kestrel-marketing-cloud.onrender.com` (shared origin with the API) or a separate origin/domain for forms? A separate origin is safer for cookies and CSP; custom domains are a later item.
3. Is `mc_vid` first-party cookie acceptable given the consent stance (default off until the site's own banner says yes)?
4. Payment scope: marketing capture only, or order forms too?
5. Where does a form created for a landing page live when that page is deleted (orphan retention rule)?

## 14. Acceptance summary (checks to wire into tools)

- `node tools/smoke.js 500`: forms in sample world, zero audit errors, identical across two runs.
- New `tools/forms-test.js`: logic evaluation, validation parity client versus server, consent proof, double opt-in, dedupe, triggers.
- `server/test/run.js` additions: submit happy path, 422, 429, spam, honeypot, token replay, oversize, XSS strings, CORS allow-list, DSAR erase, retention job.
- `tools/agent-eval/run.js` cases: Designer drafts a form from a sentence with consent block; Reviewer rejects pre-ticked consent; Analyst names the leave-here field; Steward refuses mismatched mapping.
- `NODE_PATH=$(npm root -g) node tools/e2e.js`: build form by keyboard, publish, submit from a third-party origin iframe, see person, consent, event and journey entry; axe zero serious.
