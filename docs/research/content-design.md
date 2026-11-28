# Research: content and design tooling (best in breed)

Scope: email and landing-page design/editing, code editing and client testing, headless content and reuse, brand management and scoring, DAM, creative review/approval, personalisation and localisation, content calendars.
Method note: web search returned mostly vendor pages and G2/listicle comparisons, so feature claims below are vendor-stated unless marked "practice" (widely known behaviour). Verify before quoting. Behaviours only; nothing here is to be copied visually.

## 1. Who sets the bar

| Area | Tools | Why |
|---|---|---|
| Visual email builder | Stripo, Beefree, Unlayer ([comparison](https://www.techloy.com/comparison-of-email-builders-stripo-vs-beefree-vs-unlayer-vs-chamaileon/), [Stripo vs Beefree](https://stripo.email/blog/stripo-vs-beefree-a-comprehensive-comparison-of-email-design-tools/)) | Drag-and-drop with responsive output, saved modules, code editor beside the visual one (Stripo); simple and template-led (Beefree); embeddable SDK (Unlayer). Reviewers say Stripo gets complex for beginners, which is the trap to avoid. |
| Email QA and client testing | Litmus ([G2](https://www.g2.com/compare/litmus-vs-stripo-email)) | Previews across clients and devices, spam/link/accessibility checks, dark mode renders. The category reference for "will it break in Outlook". |
| Code-first email | MJML and Maizzle (practice) | Component syntax compiles to table-based, inlined HTML; the answer to "why does my email look different in Outlook". |
| Web/landing pages | Webflow, Framer, Unbounce (practice) | Canvas with breakpoint overrides, class/token-bound styling, live publish, per-variant testing. |
| Headless content | Contentful, Sanity, Storyblok (practice) | Structured models, references, locales as fields, preview of draft state, scheduled publish, webhooks on publish. |
| Brand and DAM | Frontify, Bynder, Brandfolder ([Frontify overview](https://www.frontify.com/en/guide/brand-management-software), [Frontify vs Bynder](https://frontify.com/en/guide/frontify-vs-bynder)) | Guidelines as living, structured pages; usage tracking; controlled publishing; AI tagging and search. Frontify claims machine-readable guidelines for agents (vendor claim). |
| Proofing and approval | Ziflow, Filestage, Frame.io ([Ziflow vs Frame.io](https://www.ziflow.com/blog/ziflow-vs-frameio), [roundup](https://clickup.com/blog/creative-approval-software)) | Pinned comments on the asset, versions side by side, reviewer decisions per stage, audit trail; Frame.io for frame-accurate video; Ziflow markets rule-based AI pre-checks (vendor claim). |
| Personalisation and localisation | Dynamic Yield, Optimizely, Lokalise/Phrase (practice) | Rule and variable based variants with fallbacks; translation memory, glossary, string-level status, in-context preview. |
| Content calendar | CoSchedule, Asana timelines, Planable (practice) | One calendar of everything by channel, drag to reschedule, status colours, filters by owner/goal. |

## 2. Deep capabilities practitioners rely on

- Email: reusable modules with locked and editable regions; per-device visibility and overrides; dark-mode colour handling; preheader; alt text and text-only version; AMP/interactive optional; CSS inlining and table fallbacks for Outlook; HTML size (Gmail clips near 102 KB, practice); link tracking and UTM defaults; seed-list inbox tests and spam scoring.
- Pages: sections and breakpoints, form blocks wired to consent, A/B variants, load-weight and Core Web Vitals checks, redirects, per-variant analytics.
- Headless: content types with validation, references, locale fallbacks, draft vs published, scheduled publish, version diff and restore, usage ("where is this used"), webhooks, find and replace.
- Brand: voice rules with do/don't examples, banned and required terms, claims with evidence and expiry, logo/colour/type tokens, per-audience tone, approved boilerplate/legal footer.
- DAM: folders plus tags, AI auto-tagging, duplicates, rights and expiry, usage map, replace-in-place updating all uses, derivative renditions per placement, focal point.
- Review: pinned comments, status per reviewer, required vs optional reviewers, stage gates, version compare, comment resolution tracking, due dates, audit trail, share links without login.
- Personalisation: merge fields with fallbacks, conditional blocks by segment, product/recommendation blocks from a feed, preview "as this person".
- Localisation: translation memory, glossary, per-locale approval, length expansion warnings (German, Finnish), right-to-left, locale formats for dates/currency.
- Calendar: month/week/list, swimlanes, drag to move, collision detection, holidays and moments, status filters.

## 3. What makes them easy to use

- Start from a sentence or template, not a blank canvas; blank state offers 3 to 6 starting points.
- Selection-driven inspector: click a block, only its few controls appear; "more" opens depth. Style controls bind to brand tokens, with an explicit "override" that is visible and reversible.
- Direct manipulation with keyboard parity: arrow nudge, duplicate, delete, move up/down; undo/redo always, plus version history as the safety net.
- Constant preview: desktop/phone toggle in the editor itself, not a separate step. Dark mode toggle. "Preview as person" for personalisation.
- Error prevention over error display: lint inline on the block ("this image has no alt text", "this link is untracked", "contrast 3.1, needs 4.5"), with one-click fix.
- Visual and code modes stay in sync; code mode warns when a hand edit cannot round-trip (Stripo-style, per vendor docs) instead of silently losing it.
- Review lives on the asset: comments anchored to a block, resolved state visible, the reviewer sees only what changed since they last looked.
- Saved sections propagate: edit once, see "used in 14 emails", choose update-all or detach.
- Performance feel: optimistic edits, autosave with a quiet "saved" indicator, image upload with immediate local preview.
- Mobile: review and approve on phone is common; full editing on phone is not, and good tools do not pretend.

## 4. Common UX failures to avoid

1. Feature-crowded builders that overwhelm beginners (a common complaint about Stripo and similar; see the reviews linked above).
2. Visual output that breaks in Outlook with no warning until after send.
3. Brand "guidelines" as a PDF that nothing enforces; a score with no explanation or fix.
4. Approval as email threads or a status dropdown with no link to the exact version reviewed.
5. Translations managed as copied duplicates that drift from the source.
6. Personalisation without a visible fallback, so "Hi ," ships.
7. DAM with tags but no usage map, so deleting or replacing an asset is a gamble.
8. Calendars that show only scheduled sends and miss drafts, approvals and collisions.
9. AI that rewrites in place with no diff.

## 5. Agent-first opportunities

- "Make the hero shorter and move the offer up" produces a block-level diff the user accepts or rejects (extends F1). Beats dragging.
- Agent translates from the master, flags length overflow, and keeps locale variants linked so a source edit shows a proposed update per locale.
- Agent pre-reviews against brand, claims, accessibility and Outlook rules before a human sees it; humans only see what needs judgment (cf. vendor rule-based AI proofing in Ziflow, unverified).
- Agent proposes alt text, subject lines, preheaders, crops for every placement, and tags on upload.
- Agent explains a brand score in plain words and fixes the failing line; shows evidence for a claim or refuses to use it.
- Agent keeps the calendar honest: spots collisions, empty weeks against the goal, assets expiring before a send.
- Agent converts pasted HTML or a screenshot into modules mapped to brand tokens.

## 6. Recommendations

Priority: M must, S should, C could.

1. **Inline lint with one-click fixes in the studio** (M, extends F1/D9). Checks: alt text, contrast, link/UTM, size under 100 KB, unsubscribe and footer present, merge field without fallback, Outlook-risky constructs. Acceptance: a seeded email with 5 defects shows all 5 on their blocks; each fix applies in one click and is undoable.
2. **Agent edits as block-level diffs** (M, F1). Acceptance: "make the hero shorter" changes only the hero, shows before/after, and accept/reject is logged and replayable.
3. **Brand score with line-level reasons and fixes** (M, D7/F18). Each deduction names the rule, quotes the line, offers a rewrite. Acceptance: no score is shown without at least one reason, or an explicit "no issues".
4. **Where-used map and update-all/detach for saved sections and assets** (M, F17/F19). Acceptance: replacing an image lists every email/page affected before confirming, and an undo restores all.
5. **Approval anchored to an exact version with block-anchored comments** (M, F11/D15/D8). Reviewer sees "changed since you last looked". Acceptance: approving v3 is invalid once v4 exists; the audit trail names version and reviewer.
6. **Preview as person plus fallbacks** (M, D2/D4/F17). Pick a customer or made-up profile; merge fields render; missing data shows the fallback highlighted. Acceptance: a profile without first name previews the fallback and lint passes only if one exists.
7. **Linked locale variants with drift detection** (S, F12/F17). Translations from the master; when source changes, each locale shows "source changed" with an agent-proposed update. Acceptance: editing the source marks every locale stale; length overflow flagged per placement.
8. **Test-send plus received-copy checks** (S, D9). Send to test addresses; capture rendered screenshot and spam/link result. Acceptance: result attached to the version. Be honest in UI when client rendering is simulated vs real; do not claim Litmus-grade coverage.
9. **Content calendar of everything** (S, F17/D3/F12). Sends, drafts, approvals, asset expiries on one drag-reschedulable calendar with collision flags and swimlanes by channel/goal. Acceptance: dragging a send re-runs collision and approval checks; keyboard path exists (D18).
10. **Visual/code round-trip safety** (S, F1). Switching never loses work; unsupported hand edits are kept in a marked custom block with a warning. Acceptance: import HTML, edit visually, switch back, diff shows no loss.
11. **Claims library with evidence and expiry** (S, F18). Claim used in copy links to evidence; expired evidence blocks approval. Acceptance: expiring a claim lists affected live content.
12. **Starting points, not blank canvas** (S, F1/D16). New content offers a sentence prompt plus 3 to 6 brand-styled templates. Acceptance: first draft in under 3 interactions.
13. **Image placements with focal point and per-placement crops auto-proposed** (S, D10). Acceptance: moving the focal point updates all placement previews live.
14. **Rights, expiry and duplicate detection on assets** (C, F19). Acceptance: asset expiring before a scheduled send raises a warning on that send.
15. **Dark-mode preview toggle** (C, F1). Acceptance: previews switch and lint flags images with transparent backgrounds that vanish.
16. **Embeddable guidelines for agents** (C, F18). Brand rules exposed as structured data the agents read (already the direction; keep the human page generated from the same data so they cannot drift).

## Caveats

Vendor claims (Ziflow ReviewAI, Frontify machine-readable guidelines, Stripo code editor behaviour) are unverified by independent sources in this pass. Client-rendering fidelity needs real client screenshots to be credible; a simulated preview must be labelled as such.
