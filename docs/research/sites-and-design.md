# Research: Sites, pages and one design studio for every channel (Framer as the golden rule)

Date: 2026-11-29. Author: product research pass. Scope: what Framer does that marketers feel, how the best multi-channel design tools handle email, SMS, push, in-app, social, ads and web personalisation, where Sites and the Studio belong in our navigation, and what we must build.

Method and honesty note. Framer pages were fetched from framer.com in their markdown form (the `?md` pages and `llms.txt`); the pages are marketing-level and several do not state details (marked "not stated" below). Other products come from official help centres where the fetch worked and from search summaries otherwise; where only vendor-adjacent or third-party sources were found I say so. Numbers for Meta safe zones and push display truncation are third-party and disagree: treat them as defaults to be checked against the platform's own guide before we ship them as hard limits. Existing repo research (docs/research/content-design.md) already covers email builders, DAM, proofing and localisation tools; this document does not repeat it, it adds the pages/sites and multi-channel layers.

Inputs read: CLAUDE.md, docs/PRODUCT.md, docs/AGENTS-V2.md, docs/research/content-design.md, then code: js/studio/* (model, editor, render, lint, agent, code, canvas), js/views/landing.js, js/views/content.js, js/core/landing.js, js/core/copy.js, js/core/team.js, js/app.js (rail), server/src/pages.js.

---

## 0. The verdict, in plain terms

The user is right on all three counts, and the code confirms it.

1. **The studio is email-only in practice.** The document model supports four kinds (`MC.studio.model.KINDS = email, page, web, inapp`), but the only entry points are `Design this email` (js/views/content.js:608) and `Design` on a landing page (js/views/landing.js:133). `web` (banner) and `inapp` have a starter layout but no way in from anywhere. SMS, push and social have composers (Compose tab, js/core/copy.js limits: sms 160, push title 40 / body 120, social text 125 / headline 40) and a text preview, but no design surface, no per-device preview of how they look on a lock screen or in a feed, and no brand kit applied.
2. **Pages are a second-class tab.** Landing pages are the seventh tab inside Content (`TABS = library, compose, calendar, kits, brand, assets, landing, intelligence`), built from five fixed block types (hero, product grid, offer, FAQ, sign-off), a 12-block cap, plain text only, `https` links only, and a server that renders a snapshot at `/p/:ws/:slug`. There is one page body, no breakpoints in the page editor (the studio has them, the Landing tab does not), no forms, no site, no navigation, no metadata, no redirects, no locales, no variants, no collections, no custom domain. A "site" does not exist as an object.
3. **Depth gap versus the golden rule.** Framer treats a site as a living, collaborative, versioned product with a CMS, components with variants, breakpoints, effects, forms, SEO, localisation, experiments and one-click publishing with staging. We have the seed of two of those (blocks, one publish path).

Thesis check (CLAUDE.md rule 1): this research should make the product more agentic, not more tool-like. The thesis-aligned shape is: a marketer hands a goal to agents; the Designer builds the page, the email and the ad set from the same brand and the same offer; Copy Drafter writes into them; the Reviewer gates them; the Experiment Lead tests them; and the person only decides. The Studio is where those agents' output is edited by hand when a person wants to; it is never a place the person must go to get work done.

---

## 1. What Framer does that matters for marketers

Sources: Framer feature pages in markdown: [site management](https://www.framer.com/features/site-management), [llms.txt index](https://framer.com/llms.txt), [CMS](https://www.framer.com/cms/?md), [design](https://www.framer.com/design/?md), [collaboration](https://www.framer.com/collaborate/?md), [AI](https://www.framer.com/ai/?md), [SEO](https://www.framer.com/seo/?md), [Convert (experiments)](https://www.framer.com/convert/?md), [localisation help](https://www.framer.com/help/localization/?md), [landing pages solution](https://www.framer.com/solutions/landing-pages/?md), [multi-reference update](https://www.framer.com/updates/cms-references). Third-party reviews of limits and plans ([dev.to review](https://dev.to/jangwook_kim_e31e7291ad98/framer-review-2026-the-ai-website-builder-designers-actually-want-complete-guide-33gn), [G2 features](https://www.g2.com/products/framer/features)) are cited only where flagged.

For each capability: what the user sees, and what we should learn.

### 1.1 Pages and site structure
- A project is a **site**: a page tree on the canvas with a page list, each page having its own path, title and settings; pages can be hidden per locale. New pages can be duplicated, so campaign pages are made by "duplicate, reuse sections, change the message" ([landing pages](https://www.framer.com/solutions/landing-pages/?md)).
- Shared parts (navbar, footer) are components used on every page; editing one updates all instances.
- Learn: the unit a marketer thinks in is the **site and its pages**, with shared parts, not a flat list of one-off documents. Our pages have a slug and nothing else in common.

### 1.2 CMS collections
- A collection has typed fields: text, image, rich text (markdown, code blocks, quotes, tables), date, reference, toggle, icon, colour, file, link; slugs and titles are auto-set; up to 100K items ([CMS](https://www.framer.com/cms/?md); a third-party review lists lower plan caps, [dev.to](https://dev.to/jangwook_kim_e31e7291ad98/framer-review-2026-the-ai-website-builder-designers-actually-want-complete-guide-33gn), unverified).
- Items can be drafted, previewed and published; status fields such as Draft and Live are shown. Scheduled publish is not stated on Framer's page (Webflow does state it, see 2.7).
- A **collection page** is a template mapped to fields; the URL pattern (`/resources/:slug/`) and the page title and description can take field values (`{{Title}}`); SEO tags and schema generate per item.
- **Collection lists** on any page can be filtered and sorted (search, tabs, toggles, dropdowns; multiple sort rules). **References** link collections; multi-reference fields link tags and categories ([update](https://www.framer.com/updates/cms-references)).
- Import by CSV (an agent reads the columns, builds the schema, maps fields, fills items), Google Sheets and Airtable sync, and bulk prompts across hundreds of items.
- Learn: a marketing site is mostly **repeating things**: products, offers, stores, events, stories, FAQs. In our product those already exist as data (catalog products, offers, content blocks, claims). The Framer-equivalent is "collections backed by our own objects", not a second CMS to maintain.

### 1.3 Components and variants
- Reusable components with **variants** (hover, pressed, size, theme) and **properties** (text, image, boolean, link, variant picker exposed on each instance), so an instance is customised without detaching ([design](https://www.framer.com/design/?md)). Variants can be wired to interactions (hover, click) and to breakpoints. Third-party review: components with variants matching breakpoints respond automatically (search summary of Framer pages; mark as vendor-stated).
- Code components (React) with visual controls, plus a marketplace of components and plugins ([developers](https://www.framer.com/developers/components-introduction?md)).
- Learn: our `saved sections` (MC.studio modules, with `brandLocked`) are the right seed. Missing: exposed properties and variants, and "where used".

### 1.4 Breakpoints and layout
- Desktop base with tablet and phone breakpoints (example widths in Framer's own copy: 810 and 390). Stacks (auto-layout) snap, scale and respond; grids include bento and masonry; type size, spacing, visibility and image crops differ per breakpoint; the AI agent can "make this responsive" ([design](https://www.framer.com/design/?md)).
- Learn: we have the right model (`overrides.tablet/phone`, `resolve(doc, device)`), and the studio canvas has a device toggle. The Landing tab editor does not use it.

### 1.5 Interactions and effects
- Scroll, appear and hover animations, scroll effects, tickers, SVG animation, sticky navbars, animated menus, carousels, click/hover/tap interactions, shaders, blur, blend modes, 3D transforms, masks, custom cursors ([design](https://www.framer.com/design/?md)).
- For a marketer the relevant ones are: appear-on-scroll, sticky header, carousel for products/testimonials, overlay/modal on click, hover states on buttons, marquee of logos. The rest is designer polish.
- Learn: Rule 9 (no theatre) and Rule 10 (no decorative gradients, glass) apply to our own UI chrome, not to what a customer builds. But we should offer a **small, safe, accessible set** (with `prefers-reduced-motion` honoured) rather than free-form effects, because the page is served under a strict CSP.

### 1.6 Forms on pages
- Framer lets you connect forms to landing pages ([landing pages](https://www.framer.com/solutions/landing-pages/?md)); the page does not state submission destinations, validation or integrations, so I cannot report specifics. Practitioner knowledge (marked "practice"): a form component with field types, required/validation, success message or redirect, spam protection, and a destination (email, sheet, CRM, webhook).
- Webflow Optimize, Unbounce and Instapage all treat forms and popups/sticky bars as first-class conversion surfaces ([Unbounce dynamic text replacement doc](https://documentation.unbounce.com/hc/en-us/articles/203661004) says DTR works on pages, popups and sticky bars).
- Learn: for us a form is the strongest agentic hook: a submission is a **consented identity event** that creates or updates a profile, joins an audience and can start a journey. Our `server/src/pages.js` currently sets `form-action 'none'` in the CSP and never accepts input; this is the single biggest functional gap on pages.

### 1.7 SEO and metadata
- Per-page title and description, CMS-driven values, OG image upload (1200 x 630), automatic sitemap and robots.txt (with upload of your own), separate toggles for search-engine indexing and internal-search indexing, JSON-LD via head code (article, product, event), automatic 301 redirects between old and new URLs with ordered priority, an agent-run SEO audit that ranks issues and applies approved fixes (metadata, headings, alt text, internal links), an AI-search readiness ("AEO") scanner and an `llms.txt` ([SEO](https://www.framer.com/seo/?md)).
- Learn: marketers expect a **SERP and social-share preview** beside the fields, an audit with fixes, and redirects when a slug changes. We have a slug and title only.

### 1.8 Localisation
- Add locales; set the default; hide pages per locale; **Auto Translate** keeps translations in step as content is edited on canvas and in the CMS; automatic locale routing combines browser language and device timezone; **localised page paths** (URLs translated, shipped December 2025 per search summary of Framer's changelog); hreflang and language attributes; RTL layout; a Localization view with filters for CMS items ([localisation help](https://www.framer.com/help/localization/?md)). Third-party review calls depth "basic" (dev.to, unverified).
- Learn: our content blocks already have `i18n` values (`K.valueOf(block, locale)`), so locale is half modelled for messages; none exists for pages.

### 1.9 A/B tests and analytics
- Via the Convert add-on: page variants (headline, styles, layout), traffic split, a chosen conversion goal, a probability-to-be-best readout (example 62.4%) and an estimated days-to-winner; visual funnels; visitor-triggered overlays and variant switches with simple "parameter equals value" conditions; winners served instantly. Analytics are cookie-free and privacy-first, with traffic sources, page reports and filters ([Convert](https://www.framer.com/convert/?md), [analytics](https://www.framer.com/analytics?md)).
- Webflow Optimize adds personalisation and account-based targeting, scheduled/draft campaigns and statistical significance ([Webflow update](https://webflow.com/updates/maximize-conversions-with-webflow-optimize), [Samsara story](https://webflow.com/customers/samsara)). Unbounce Smart Traffic routes each visitor to the variant likeliest to convert; Instapage AdMap ties each ad to its post-click page ([Instapage comparison](https://instapage.com/solutions/instapage-vs-unbounce/); both from vendor or competitor pages).
- Learn: we already have a bandit and honest-stats engine (Variant Optimizer, Experiment Lead). Page variants must feed it, rather than build a second system.

### 1.10 Publishing, staging, domains, rollback
- Each publish is an **atomic, immutable deploy** swapped in with zero downtime; staging gets its own `framer.app` URL; every change autosaves and **any earlier version can be restored**; password protection for client/partner review; automated SSL; free Framer subdomain or custom domain; 301 redirects and custom headers ([site management](https://www.framer.com/features/site-management), [publishing](https://www.framer.com/publish/?md)).
- Learn: our `landing/publish` is already an immutable logged snapshot (strong), but there is no staging URL, no restore-from-history UI, no domain, no password.

### 1.11 Collaboration and review
- Branches (a copy of the project; agents can also work in branches), a staging preview URL per branch, press **C** to comment pinned to an element with threads and resolve, roles (full editors who can publish; viewers who can comment), review and sign-off before merge to main, merges logged in a changelog; team workspaces, guest editors, invite links, SSO ([collaboration](https://www.framer.com/collaborate/?md)). Webflow adds restricting teammates by site, page, collection (locale "coming soon") and branch staging on Enterprise ([search summary of Webflow collaboration](https://webflow.com/feature/collaboration), the page itself failed to fetch).
- Learn: "an agent works on a branch; a person reviews; merge publishes" is exactly our approval model. We should call a branch what it is for marketers: a **draft with a preview link**.

### 1.12 AI features
- An agent plans first ("hero, releases, research themes, closing CTA"), builds editable pages, sections, copy and visuals on the real canvas, can be given context by selecting layers and `@`-mentioning pages, collections, styles and assets, uploads and URLs; it can do CMS bulk work (create collections, import from Notion/WordPress/APIs/files); it reviews before publishing (contrast, typos, alt text, SEO gaps, inconsistent styles); work can be moved to a branch; "every change is editable on the canvas"; external agents (Claude Code, Cursor, Codex) can connect ([AI](https://www.framer.com/ai/?md), [CMS](https://www.framer.com/cms/?md)). Translation is not mentioned on the AI page; localisation page says Auto Translate exists.
- Learn: Framer's agent is a **builder on a canvas**; ours is a **team that owns outcomes and asks for decisions**. We should keep the part that matters (plan shown first, `@` context, branch-then-approve, review-before-publish) and add what Framer does not have: standing duties, goals, measurement.

### 1.13 Where Framer is weak for us (do not copy)
- It is a design-first canvas; the marketer has to know what to build. Our promise is the opposite.
- No audience or consent model; forms go to inboxes and sheets. No journeys. No multi-channel reuse of one brand and one offer.
- Experiments and funnels are a paid add-on; for us they are core.

---

## 2. Best-in-breed patterns for one studio across channels

### 2.1 What the leaders have in common
Across Canva, Figma (Buzz), Braze, Iterable, Customer.io, Beefree/Stripo, Webflow and the ad platforms the shared pattern is:

1. **One brand kit, many surfaces.** Logos, colours, fonts and voice are defined once and every surface inherits them; admins restrict what others may change ([Canva Brand Controls](https://www.canva.com/help/brand-control/), [locks](https://www.canva.com/help/brand-template-locks/)).
2. **Templates with locks.** Designers lock logo, type and layout; marketers edit only the parts that should change; locks have three levels (editable, position-only, fully locked) ([Canva locks](https://www.canva.com/help/brand-template-locks/); [Figma Buzz](https://www.figma.com/blog/introducing-figma-buzz/)).
3. **Resize and adapt, not redraw.** A design is built once and adapted to every format: Canva Magic Switch ([brand page](https://www.canva.com/solutions/brand-management-tools/), vendor-stated), Figma Buzz size sets as variants in one component set and **bulk create from a spreadsheet** where each column maps to a named layer ([Figma Buzz forum notes](https://forum.figma.com/ask-the-community-7/configurable-templates-in-figma-buzz-56490), practitioner-sourced).
4. **A composer per channel, one content model.** Iterable has five template types (email, in-app, push, SMS, web push) in one template experience ([Iterable community post](https://community.iterable.com/bulletin-bazaar-5/welcome-to-the-all-new-template-experience-791)); Braze has per-channel editors with a drag-and-drop editor for in-app plus HTML for custom ([Braze in-app docs](https://www.braze.com/docs/user_guide/message_building_by_channel/in-app_messages/create/)).
5. **Constraints shown while you type, not after.** Counters, segment counts, payload size, truncation previews, safe-zone overlays.
6. **Preview where it will be seen.** Device frame, inbox list, lock screen, feed, Stories safe zone, dark mode; test send.
7. **Approval on the exact version**, comments pinned to elements, audit trail (see content-design.md section 1 for proofing tools).

### 2.2 Per channel: constraints, previews and what a studio must do

| Channel | Constraints that must be enforced live | Preview that matters | Notes from best-in-breed |
|---|---|---|---|
| **Email** | Width 600; Gmail clips near 102 KB; alt text; plain-text part; unsubscribe and postal address; merge fallbacks; dark-mode handling; Outlook-safe constructs. We already lint most of this (js/studio/lint.js, with an honest "previews are simulated" note) | Inbox row (sender, subject, preheader), open email on desktop/phone, dark mode, "as this person" | Beefree saved and synced rows; AI alt text; roles and approvals on paid plans ([Beefree features](https://beefree.io/features), vendor). Stripo roles and AMP forms ([Stripo AMP](https://stripo.email/amp-support)). Litmus-style client matrix is the benchmark |
| **Landing page / site** | Core Web Vitals weight; heading order; contrast; form consent; slug uniqueness; title and description lengths; OG image size; every link `https` and tracked | Desktop, tablet, phone; SERP card; social share card; with variant and locale toggles | Framer, Webflow, Unbounce (see 1 and 2.7) |
| **SMS / MMS** | GSM-7: 160 single, 153 per part when concatenated; any non-GSM character (curly quote, emoji, CJK) switches the whole message to UCS-2: 70 single, 67 per part; extension characters (`| ^ € { } [ ] ~ \`) cost two; MMS media bills as multiple segments (Customer.io says three); opt-out language and sender identity; quiet hours ([Customer.io encoding](https://docs.customer.io/messaging/channels/sms/character-encoding/), [Bird segment guide](https://bird.com/docs/guides/sms/character-limits), [Customer.io billing](https://docs.customer.io/accounts/billing/sms-billing.md)) | A phone thread bubble with sender, link preview and character/segment counter; "this costs 2 segments because of one curly quote, fix" | Customer.io states it helps calculate segments as you write ([send messages](https://docs.customer.io/messaging/channels/sms/send-messages/)). Our current limit is a flat 160 characters (copy.js), which is wrong for UCS-2 and concatenation |
| **Push (mobile and web)** | Whole payload 4 KB (APNs and FCM), measured in UTF-8 bytes (an emoji is 4 bytes), nothing truncates it for you; Braze keeps 3,807 bytes max and recommends titles and bodies of roughly 30-40 characters per line; image is a URL, not bytes; up to a few action buttons; deep link ([Braze push best practices](https://www.braze.com/docs/user_guide/message_building_by_channel/push/best_practices/), [Braze payload size](https://braze.com/docs/help/help_articles/push/reducing_payload_size), [OneSignal safety margin of 3,500](https://documentation.onesignal.com/docs/osnotification-payload)). Per-OS display truncation was not confirmed by a primary source in this pass: assume ~2 lines of body expanded and show "may be cut off" | Lock screen collapsed and expanded on iOS and Android, a web-push toast, notification-centre list | Rich-notification image, action buttons and deep link are the depth; payload bytes and Liquid-rendered length are what bite (Braze says the counter does not count Liquid) |
| **In-app (modal, full screen, slide-up, banner, email capture, custom HTML)** | Types and their limits: Braze offers fullscreen, modal (both drag-and-drop or classic), slide-up (classic), custom HTML (classic), email-capture form, up to two buttons, auto-dismiss up to 60 s or manual, `https` images only, a close control is required on custom code, one-way conversion from drag-and-drop to HTML, device and orientation targeting ([Braze in-app](https://www.braze.com/docs/user_guide/message_building_by_channel/in-app_messages/create/)) | Device frame with the app behind it dimmed, portrait and landscape, small and large phone, tablet | Templates gallery (onboarding, email capture, offer, seasonal), reusable colour profiles, multi-page flows |
| **Social post (organic)** | Per-network text limits and image ratios; hashtag and mention handling; link behaviour | Feed card per network with "see more" cut-off | Canva and Figma Buzz are the benchmark for making many sizes from one design |
| **Display / social ad (Meta and others)** | Feed 4:5 or 1:1, Stories and Reels 9:16; keep text and logos out of the top ~14% and bottom ~20-35% and about 6% per side (sources disagree, verify against Meta's own guide); primary text shows ~125 characters before "See more", headline ~40 (third-party summaries, [Shopify guide](https://www.shopify.com/blog/facebook-ad-sizes), [safe zone guide](https://adnova.ai/blogs/meta-ad-safe-zones-guide)); an Ads Manager preview option shades the safe zones | Per-placement preview with a safe-zone overlay | One master creative cropped per placement with focal point; text-heavy creative flagged |
| **Search ad (Google RSA)** | Up to 15 headlines of 30 characters, up to 4 descriptions of 90, two 15-character path fields; not every asset shows, so you **pin** text that must always appear; double-width characters count as 2 ([Google Ads help](https://support.google.com/google-ads/answer/7684791)) | Mock results with random combinations; strength meter | The studio shape here is a list of assets with counters and pins, not a canvas |
| **Web personalisation (banner, popup, sticky bar, inline swap)** | Targeting rule, frequency cap, dismiss control, no layout shift, accessible focus trap, consent for cookies | Page with the overlay on at three breakpoints; the "no match" fallback state | Unbounce dynamic text replacement works on pages, popups and sticky bars and pairs with ad keywords ([doc](https://documentation.unbounce.com/hc/en-us/articles/203661004)); Webflow Optimize personalisation ([update](https://webflow.com/updates/maximize-conversions-with-webflow-optimize)) |

### 2.3 Brand kits (what to copy)
- Canva: kit of logos, colours, fonts, voice, plus **Brand Controls** (limit fonts, colours, content, templates), **locks** on templates, **approvals** optional or mandatory with named approvers (rules per member are Enterprise) ([Canva help](https://www.canva.com/help/brand-control/), [approvals text on brand management page](https://www.canva.com/solutions/brand-management-tools/)). A Canva help note says its AI will not edit partially locked elements after the first generation: a useful rule for ours (agents respect locks; a lock is visible to the agent).
- Figma Buzz: brand templates are published by designers and instantiated by marketers; variable modes drive themes; bulk create from a sheet ([Buzz](https://www.figma.com/buzz/), [announcement](https://www.figma.com/blog/introducing-figma-buzz/)).
- Beefree: brand settings and saved or synced rows ([set up your brand](https://beefree.io/why-beefree/set-up-your-brand), vendor).
- Ours: `MC.studio.model.brandTokens(world)` reads the brand book; modules can be `brandLocked`. Gaps: logo variants, voice per channel, locked regions inside a template, image rules, and an agent that reads the kit as structured data.

### 2.4 The one-studio shape (recommendation)
- **One document model, many surfaces.** Keep `Design = {kind, tokens, root}`; add kinds `sms`, `push`, `social`, `ad-display`, `ad-search`, `site-page` (a page that belongs to a site) and fold `web` into `popup/banner`. A surface is a **template of constraints + a preview frame + a default structure**, not a different editor.
- **The "master and adapt" flow.** A campaign has one **creative brief** (offer, angle, audience, brand kit). Each channel gets a **version** derived from it. Editing the master shows which versions it would change; the Designer proposes the adaptation per channel as a diff (content-design.md section 5 already specifies block-level agent diffs).
- **Channel inspector** replaces the generic inspector when a text-only channel is selected: SMS shows segments and cost; push shows payload bytes and lock-screen preview; search ad shows asset list with pins; display shows safe-zone overlay.
- **Preview is always on**, as a pane, not a modal step (content-design.md section 3).
- **Constraints are lint rules** with one-click fixes, as the email lint already does. The channel limit table is data (we already have `CP.LIMITS`), extended with bytes and segments.

---

## 3. Information architecture

### 3.1 How leading products place sites/pages and design
| Product | Where pages/sites live | Where design lives | Lesson |
|---|---|---|---|
| Framer, Webflow | The product **is** the site; pages are the top-level object | Same canvas | A site builder owns the whole product; not our shape |
| HubSpot Marketing Hub | "Content" menu groups Website Pages, Landing Pages, Blog, plus Navigation menus under Content settings ([HubSpot menus doc](https://knowledge.hubspot.com/website-pages/set-up-your-site-s-navigation-menus)); email is under "Marketing" | Separate editors per type | Pages sit beside, not inside, email; but the menu is the labelled-sidebar-of-objects style that our rule 8 rejects |
| Unbounce, Instapage | Pages are the product, with variants, popups and sticky bars as siblings | One builder | Conversion surfaces (page, popup, bar) are grouped, not email |
| Braze, Iterable, Customer.io | Messaging tools; "landing pages" are largely absent or secondary; templates and content blocks are a shared library across channels ([Iterable](https://community.iterable.com/bulletin-bazaar-5/welcome-to-the-all-new-template-experience-791)) | Per-channel editors off one template library | Cross-channel template library is first-class |
| Canva, Figma Buzz | Design is the product; every output is a "design" with a format | One studio | One surface for all formats and brand kit |

I could not retrieve primary navigation docs for Klaviyo or Mailchimp in this pass (search returned comparisons only); I do not use them as evidence.

Pattern: products that do both pages and messaging either make **pages first-class** (HubSpot) or **omit them** (the messaging tools). Nobody puts landing pages as one tab among message tools, and none of the design-led products make the design tool a sub-tab of "content".

### 3.2 Recommendation for our icon rail (CLAUDE.md rule 10: minimal icon rail, names on hover/focus, bottom bar on phones, no labelled sidebar of objects, no top bar)

Current rail order: Home, Goals, Plan, Approvals, Campaigns, Audiences, Content, Results, Agents (js/app.js:376-386).

Recommended change, in one sentence: **add two rail items, "Sites" and "Studio", and reduce "Content" to the library of words, images and brand.** Keeping the rail minimal means each item must earn its place by being a place people actually return to; these two do.

1. **Sites** (new rail item, icon: a browser window). Contains the site(s), their pages, collections, forms and submissions, SEO, redirects, domains and publish history. First screen: the one plain sentence ("Your site has 7 pages, 2 live. The Designer drafted a page for the winter offer.") and the primary action (Open the drafted page or New page). Detail (collections, redirects, domains) in `MC.ui.Details`. Rationale: it is the user's explicit complaint; it has its own object lifecycle (publish, staging, domain, locale) that does not fit under Content; and the Framer golden rule says the site is a product area, not a tab.
2. **Studio** (new rail item, icon: a frame or artboard). A **gallery of everything designed** (emails, pages, ads, push, SMS, in-app, social) with filters by channel and goal, a "New design" that starts from an offer or a sentence, and the editor opens full screen from here **and from anywhere** via the existing `DesignButton`. First screen sentence: "12 designs, 3 waiting on your decision." Rationale: Canva and Figma Buzz make one design surface; the user said the tool is email-only, which a visible entry point for every channel fixes. The editor stays a full-screen overlay (as now), so Studio is the shelf and the pickers, not a second editor.
3. **Content** stays, shrunk to Library (blocks), Compose (copy per channel), Calendar, Kits, Assets, Brand, Intelligence. Its Landing pages tab is **removed**; a redirect `#content/landing` goes to Sites. Brand is the brand kit and is the one place Studio and Sites inherit from; a "Brand" link in Studio's header jumps there.
4. Rail count goes from 9 to 11 items on desktop. If that is too many for rule 10's spirit, the alternative is to merge the two: **one rail item "Studio" with a top-level switch "Designs | Sites"**. I recommend two separate items because they differ in lifecycle and mental model, and because the phone bottom bar already has a More sheet. This is a **tension to confirm with the user** (rule 5): two items versus one. Default if no answer: two items, with Studio on the phone More sheet and Sites in the main bar only if it replaces nothing.
5. Cross-links, not duplication: a campaign's detail shows "Designs" (its email, SMS, push, ads) and "Page" (its landing page) as rows that open in Studio and Sites; an offer's page shows the same. Approvals lists designs and pages like any other pending decision.

Acceptance (IA): a cold viewer, without help, can find where to create a landing page and where to design a push notification in under 10 seconds (rule 4); neither is under Content; the rail shows names on hover and focus; keyboard order is unchanged except two new stops.

---

## 4. Gap list against our app, ranked

What exists (read in code): studio with email/page/web/inapp kinds, tokens bound to the brand book, sections/columns/text/heading/image/button/spacer/divider/product/offer/html/block nodes, per-device overrides, locks, saved sections (modules) that update everywhere, lint with one-click fixes and an honest simulation note, agent edits with accept/reject, code mode, undo, versions via `studio/save` and `studio/review`. Landing: five block types, publish snapshot, strict-CSP server render at `/p/:ws/:slug`, links/UTM check. Team: Designer, Reviewer, Copy Drafter, Experiment Lead, Insight Analyst, Data & Deliverability Steward.

| # | Gap | Evidence in code | Framer / best-in-breed | Severity |
|---|---|---|---|---|
| G1 | **No site object**: no page tree, shared header/footer, navigation, domain | `MC.landing` is a flat list of pages | Framer site; HubSpot menus | Critical |
| G2 | **Landing editor is not the studio**: pages have 5 block types and no breakpoints, while studio supports full layout | views/landing.js uses `NEW_BLOCK` of five types; studio `kind:'page'` is a second path to the same slug | One canvas in Framer | Critical |
| G3 | **No forms**: public pages cannot collect anything; CSP `form-action 'none'` | server/src/pages.js | Forms, Unbounce, Instapage | Critical |
| G4 | **Studio entry only for email and page**; no SMS, push, social, ad, in-app, popup surfaces; `web`/`inapp` starters unreachable | content.js:608, landing.js:133 | Canva, Braze, Iterable | Critical |
| G5 | **No per-channel constraints beyond a flat limit**: SMS 160 chars (ignores UCS-2 and concatenation), push by characters not bytes, no ad asset limits, no safe zones | copy.js `CP.LIMITS` | Customer.io, Braze, Google RSA, Meta | High |
| G6 | **No collections** (products, offers, stories, FAQs) driving pages | landing blocks hold copies of product name and price (`items: [{productId, name, price}]`) | Framer CMS | High |
| G7 | **No SEO and share settings** beyond title and slug; no SERP or OG preview; no sitemap; no redirects when a slug changes | landing/update patch is title, slug, message, campaign | Framer SEO | High |
| G8 | **No page experiments**: no variants of a page, no connection to Experiment Lead | experiments are about message variants | Framer Convert, Unbounce, Webflow Optimize | High |
| G9 | **No locales on pages or designs** | content blocks have `i18n`, pages and designs do not | Framer localisation | High |
| G10 | **No staging or preview link, no restore UI, no password, no custom domain** | publish writes a logged snapshot only | Framer publish | High |
| G11 | **No master-to-channels adaptation** (one brief, many creatives) and no bulk create from data | each design is independent | Figma Buzz, Canva Magic Switch | High |
| G12 | **Components have no properties or variants; no where-used** | modules replace whole subtree | Framer components | Medium |
| G13 | **No effects or interactions** beyond what custom HTML allows | none | Framer | Medium (offer a small safe set) |
| G14 | **No page analytics** (views, conversion, drop-off) tied to a goal | none | Framer analytics and funnels | High (needed for agentic loop) |
| G15 | **No pinned comments on a design or page** (Phase 7 comments exist on objects) | collab.js is object-level | Framer, Ziflow | Medium |
| G16 | **No web personalisation surface** (banner/popup/sticky bar targeted by audience) | `web` kind exists without runtime | Webflow Optimize, Unbounce | Medium |
| G17 | **Brand kit lacks logo variants, per-channel voice, locked regions, agent-readable form** | brandTokens: 6 colours, 2 fonts, radius, spacing | Canva Brand Controls | Medium |
| G18 | **No preview "as person", no dark-mode, no lock-screen/feed frames** | studio device toggle only | Braze, Meta | Medium |
| G19 | **Navigation**: pages as a Content tab, design hidden as a button | content.js TABS | HubSpot, Canva | Critical (user verdict) |

---

## 5. Requirements

Convention: **MUST** blocks the redesign; **SHOULD** is the depth bar. Each has an acceptance check observable in the running app (the sample workspace). All state changes are logged catalog actions with inverses (CLAUDE.md engineering section); replay deterministic; assets `?v=MC.BUILD`.

### 5.1 Navigation and structure
- **R1 (MUST) Sites and Studio on the rail.** Add rail items Sites and Studio; remove the Landing pages tab from Content with a redirect. Acceptance: rail shows both with names on hover and focus; `#content` has no Landing tab; old links open Sites; phone bottom bar reaches both in two taps; e2e finds `rail-sites` and `rail-studio`.
- **R2 (MUST) Ten-second test for each page.** Sites and Studio each lead with one plain sentence and one primary action. Acceptance: a cold viewer can say what the agents drafted and what is waiting on them from the first screen without scrolling.
- **R3 (SHOULD) Campaign and offer pages link to their designs and page.** Acceptance: a campaign detail lists its designs per channel and its page; each opens in Studio or Sites in one click.

### 5.2 Sites
- **R4 (MUST) A site is an object** with a page tree, shared header and footer (saved sections used on every page), navigation menu, and a home page. Acceptance: editing the header on one page updates all pages; reordering the menu changes every page after publish; undo restores it.
- **R5 (MUST) Pages are edited in the studio canvas** (one editor), with the five old block types available as saved sections. Acceptance: opening an existing page from Sites opens the studio at desktop, tablet and phone; migration keeps published pages identical (digest of rendered HTML unchanged).
- **R6 (MUST) Forms.** A form block with typed fields (email, name, consent checkbox with the exact consent text, plus optional fields), validation, success message or redirect, and a spam guard. Submission creates or updates a profile through the consent ledger, joins an audience, and can start a journey. Acceptance: submitting the published page's form in the sample workspace shows a new profile in Audiences with a consent record naming the page and the version, and a journey enrolment when chosen; a form without a consent checkbox is blocked by lint; CSP is relaxed only for same-site submission (`form-action` to our endpoint) and still forbids script on non-custom pages.
- **R7 (MUST) Publish with preview link and restore.** Each publish is an immutable version; each draft has a share/preview URL; any earlier version can be restored; one-click unpublish. Acceptance: the version list shows who or which agent published and what changed; restore creates a new version and is logged; the preview link shows a "Draft" ribbon and is not indexed.
- **R8 (SHOULD) Custom domain and password protection**, shown honestly as "needs DNS" with the exact records, and disabled in the sample workspace with a clear label (we do not own domains there). Acceptance: the domain field validates and shows pending/verified states from the connector status.
- **R9 (MUST) SEO and sharing per page**: title, description (length guidance), slug with automatic redirect from the old slug, OG image, index toggle, canonical, and a live SERP card and a social card preview; sitemap and robots generated by the server. Acceptance: renaming a slug leaves a 301 from the old path (visible in Details > Redirects) and the sitemap lists only indexed, published pages; the SERP card truncates as search engines do.
- **R10 (SHOULD) Collections** backed by our objects first (products from the catalog, offers, claims/FAQs), then free-form collections. A collection page is a template with a URL pattern; lists filter and sort. Acceptance: adding a product to the catalog makes a draft product page appear for review; changing a price updates the page's price block and flags the page as "changed since published" rather than silently going live.
- **R11 (SHOULD) Redirect manager and 404 report.** Acceptance: a list with order, add and delete; a published page that links to a missing page is flagged by lint.
- **R12 (SHOULD) Locales.** A site has a default locale and others; pages and collection items hold per-locale text linked to the source; changing the source marks each locale stale; localised paths and hreflang are emitted. Acceptance: the Copy Drafter proposes a translation per locale as a diff; a page with a stale locale cannot publish that locale without an explicit "publish stale" choice; RTL flips layout for `ar` and `he`.
- **R13 (SHOULD) Small safe effect set**: appear on scroll, sticky header, hover states, carousel, accordion, overlay on click; all honour `prefers-reduced-motion` and keyboard operation; no auto-playing motion longer than 5 s. Acceptance: lint reports any motion without a reduced-motion rule.

### 5.3 Studio (all channels)
- **R14 (MUST) Studio gallery and New design from any channel.** Channels: email, landing/site page, SMS, push, in-app (modal, full screen, slide-up, email capture), banner/popup/sticky bar, social post, display ad, search ad. Acceptance: for each channel, New design gives a starter in under 3 interactions and opens an editor with that channel's frame; designs list by channel and goal.
- **R15 (MUST) Channel constraint engine as data and lint.** Extend `CP.LIMITS` to a table with SMS encoding (GSM-7, UCS-2, extension chars, segments, MMS), push bytes, in-app close control and button count, ad ratios and safe zones, RSA 15 x 30 / 4 x 90 with pins. Show counters in the inspector and issues on the block with one-click fixes. Acceptance: pasting a curly quote into a 150-character SMS flips the counter from 1 to 3 segments and offers "Replace with straight quote" which restores 1; a push with an emoji-heavy title shows the byte total and a warning above 3,500 bytes; a 9:16 ad with text in the bottom 20% is flagged with the shaded overlay on; an RSA with a 31-character headline blocks save of that headline.
- **R16 (MUST) Preview frames per channel**, always visible: inbox row and open email (dark toggle), phone thread, lock screen collapsed and expanded, device frame with dimmed app for in-app (portrait and landscape), feed card with "see more" cut-off, Stories frame with safe zones, search results mock with combinations. Previews state when they are simulated (extend `SIM_NOTE`). Acceptance: each frame renders from the real design, not a screenshot; switching frame never changes the document; test-send exists for email, SMS and push to the signed-in person's own contact.
- **R17 (MUST) Master and adapt.** A campaign brief produces a master creative and per-channel versions. Editing the master lists the versions it would change and opens a diff per version. Acceptance: change the offer text once and see six pending diffs (email, SMS, push, banner, ad, page); applying all is one logged action with one undo.
- **R18 (SHOULD) Bulk create from data**: map columns (CSV or audience attribute or catalog) to named layers and generate N designs for review, as in Figma Buzz. Acceptance: 20 product rows make 20 social tiles in one action, each lint-clean or flagged.
- **R19 (MUST) Brand kit v2** feeding Studio and Sites: logo variants (light, dark, mark), colours with roles, fonts, voice per channel (examples and banned words), legal footers per region, image style notes, and **locks** (editable, position-only, locked) on template regions that the editor and the agents both respect. Acceptance: a locked region cannot be changed by hand without the brand role, and a Designer proposal that touches it is shown as "needs brand approval" (rule: agents respect locks, as in Canva's AI note).
- **R20 (SHOULD) Components with properties and variants and a where-used list.** Acceptance: a button component with variants (primary, secondary) and a label property is used on three pages; editing the component updates all; "Used in 3" opens the list; detach is explicit and undoable.
- **R21 (SHOULD) Pinned comments and "changed since you last looked"** on designs and pages (builds on collab comments). Acceptance: press C, click an element, comment; the reviewer sees only what changed since their last view; approving version N is invalid when N+1 exists.
- **R22 (SHOULD) Web personalisation surface**: banner, popup and sticky bar with an audience rule, frequency cap and dismiss control, rendered on published pages via the same-site script allowed by CSP, with a no-match fallback. Acceptance: a visitor in the target audience sees it; others do not; the frequency cap holds across visits; every overlay has a keyboard-reachable close.

### 5.4 Measurement and experiments
- **R23 (MUST) Page analytics tied to goals**: views, unique visitors (cookie-free), form conversions, source and campaign (from UTM), drop-off by section scroll depth. Acceptance: the page header states the answer in one sentence ("412 visits, 38 signups, 9.2%, best from the winter email"), with a chart per the dataviz rules and a table view; numbers come from `MC.metrics`, not invented.
- **R24 (MUST) Page and creative variants wired to the Experiment Lead**: any page, email, push or ad can have variants; traffic split by the existing bandit or fixed test; honest probability and interval; winner proposed only when earned; losing variants retired with Undo. Acceptance: starting a headline test on a page lists it in Analytics > Experiments; a visitor sees one variant consistently; ending the test publishes the winner as a new version.
- **R25 (SHOULD) Ad-to-page map** (Instapage AdMap style): each ad or email link shows the page it lands on and a mismatch warning when the headline promise differs from the page headline. Acceptance: a campaign view shows the chain ad > page > form > journey with counts.

---

## 6. Agents: who does what in this area, and new skills

Current roster (docs/AGENTS-V2.md section 4): Designer (owns Designs and landing pages), Copy Drafter, Brand & Compliance Reviewer, Experiment Lead, Insight Analyst, Data & Deliverability Steward, Campaign Manager, Lifecycle Manager, Audience Strategist, Budget Pacer, Lead/Planner. Team skills for Designer today: "Make the hero work on phones", "A landing page for an offer" (js/core/team.js:44-47). The team board's `owns` for Designer points at route `content`; it must point at Studio and Sites.

| Agent | Standing duties in this area | On-request skills (new unless marked existing) | Authority and gates |
|---|---|---|---|
| **Designer** | Keeps every live design and page on brand and responsive; adapts the master to each channel when the brief or offer changes; proposes a page for any campaign or offer without one; keeps the site's navigation and sitemap tidy; fixes lint issues per device | `Build a landing page for this offer` (existing, extend to a full page with form), `Adapt this to SMS, push, banner and ad` (master and adapt), `Make this responsive` (existing), `Turn this screenshot or HTML into modules`, `Bulk create from this sheet or catalog`, `Make a popup or sticky bar for audience X`, `Propose a site structure for this brand`, `Resize for every ad placement with focal point` | May create drafts and propose diffs; never publishes alone; respects locks |
| **Copy Drafter** | Writes into the designed slots per channel within limits (SMS segments, push bytes, RSA assets, ad primary text), keeps locales in step | `Three subject lines` (existing), `Write 15 RSA headlines under 30 characters with pins`, `Translate this page and flag length overflow`, `Shorten this to fit one SMS segment`, `Write alt text and SEO title and description`, `Write the form's consent text from our approved wording` | Proposes diffs; uses claims library only |
| **Brand & Compliance Reviewer** | First-pass review of every page, form, design and ad before approval: brand voice, claims with evidence, consent text on forms, accessibility (contrast, alt, focus, reduced motion), image rights, SEO sanity, payload and safe-zone checks | `Check this page before I publish`, `Audit my site for accessibility and SEO`, `Is this form compliant for the EU and US?` | Can send back with reasons; a page with a form cannot publish without a Reviewer pass |
| **Experiment Lead** | Proposes and runs page and creative tests, reads them honestly, publishes winners as new versions | `Test this headline on the page`, `Which of these three ads should get the budget?`, `Is this page test conclusive?` | Winner promotion is a decision card unless autonomy dial allows |
| **Insight Analyst** | Explains page and creative performance, attributes form signups to channels, flags pages whose conversion dropped, writes the post-launch review | `Why did this page's conversion fall?`, `Which creative drives most incremental signups?`, `Build a report on the winter campaign pages` | Read-only plus proposals |
| **Data & Deliverability Steward** | Watches form submissions for spam, bounces from form signups, consent integrity, domain and DNS status, SMS and push sender health | `Is the signup form feeding clean data?`, `Is the domain verified?` | Can pause a form on abuse and asks |
| **Campaign Manager** | Ensures each campaign has designs for every selected channel and a landing page where the goal needs one; checks the chain ad > page > form > journey | `Plan the winter launch end to end` | Orchestrates the above via hand-offs |
| **Lifecycle Manager** | Connects form submissions and in-app capture to journeys; welcomes new form leads | `Welcome new signups from this page` | Journey publish gate |
| **Audience Strategist** | Builds audiences for popups and page personalisation rules | `Who should see this banner?` | Proposes |
| **Budget Pacer** | Uses page conversion to shift ad budget; stops spend to a page that is down or unpublished | `Pause ads that send traffic to a broken page` | Spend guard |

Hand-off examples that make it unmistakably agentic (rule 6): Campaign Manager asks Designer for the page; Designer builds from the offer and brand; Copy Drafter fills; Reviewer sends back "the guarantee claim has no evidence"; Copy Drafter redrafts; Reviewer passes; Experiment Lead proposes two headlines; the person approves one card; Insight Analyst reports the result in the Sites header sentence. The person made one decision. This is the memorable part Framer cannot offer, and it is what the Sites and Studio first screens should show (as facts, not narration, per PRODUCT.md section 1).

New agent capabilities required (engineering view):
1. **Structured brand kit read** so agents can obey tokens and locks (R19).
2. **Constraint engine API** (R15) shared by lint, the composer and the agents so a draft is born within limits.
3. **Master-to-channel adaptation** as a deterministic rules path and a Claude path, with block-level diffs (content-design.md section 5).
4. **Site tools** for agents: create page, add section, set SEO fields, create redirect, add form, with the same catalog actions the UI uses (so replay stays exact).
5. **Form review rule set** for the Reviewer (consent text present, purpose stated, no pre-ticked box, region-aware wording).
6. **Preference memory** for design choices ("always put the offer above the fold on phones") from accepted/rejected diffs (AGENTS-V2 preference memory).
7. **Evaluation cases** for `tools/agent-eval/run.js`: every new skill gets a case with expected observable outputs (a page with a form created, a push within 3,500 bytes, an RSA with no headline over 30).

---

## 7. Suggested build order (each step ships something a person can see)

1. **R1, R2, G19**: rail items, Sites and Studio shells with the plain-sentence headers, redirect of the old Landing tab, existing pages listed in Sites, existing designs listed in Studio. (Experience first: look at it live before building more.)
2. **R14, R16 (SMS, push, in-app, banner)** using the existing composers and previews, then R15 constraints as lint. This removes "email-only" fastest.
3. **R5, R6, R7**: pages open in the studio; forms with consent; versions and preview link. This is the Framer-feeling jump.
4. **R4, R9, R10**: site object, SEO and redirects, product collection.
5. **R17, R19**: master and adapt, brand kit v2.
6. **R23, R24, R12**: analytics, page experiments, locales.
7. **R20-R22, R25, R13, R18, R8** as depth.

Each step: screenshot of the real app (rule 3), then `node tools/smoke.js 500` (identical across two runs), `node tools/missions-test.js`, `node tools/agent-eval/run.js`, and `NODE_PATH=$(npm root -g) node tools/e2e.js`; bump `MC.BUILD` and every `?v=` together.

---

## 8. Tensions and open questions for the lead (rule 5)

1. **Two rail items versus one.** Sites and Studio separately (recommended) or one item with a Designs/Sites switch. Rail grows to 11 icons.
2. **Forms versus the strict-CSP public page.** Forms need a same-site POST endpoint and a consent write path; this loosens `form-action 'none'` and creates the first public write surface. It needs a security review (rate limits, spam guard, no script on non-custom pages). It is the most valuable and the riskiest item.
3. **One editor for pages versus the Landing tab's simple blocks.** Beginner-simplicity (rule 11) says keep a "simple page" mode of five blocks; depth says full canvas. Proposed: pages open in the studio in a Simple mode (sections only, brand-locked) with the full canvas one click away in Details/Detailed.
4. **Custom domains in a sample workspace.** We cannot truly serve them; the UI must say so rather than imply they work (rule 9 spirit: live software, not theatre).
5. **Effects versus visual bans.** Rule 10 bans decorative gradients and glass for our own UI. Customer pages are the customer's design; offering shaders and blur would undercut the product voice. Proposal: provide only the safe motion set in R13.
6. **Per-OS push display truncation and Meta safe-zone margins were not confirmed from primary sources** in this pass. The constraint table must cite Apple, Android and Meta guides before values ship as hard errors; until then show them as warnings.
7. **Primary-source gaps.** Framer pages do not state form destinations, scheduled CMS publishing or exact A/B stats method; Webflow's collaboration page failed to fetch; Klaviyo and Mailchimp navigation were not retrievable. None of the requirements above depends on them.

---

## 9. Source list (consolidated)

Framer: [llms.txt](https://framer.com/llms.txt), [site management](https://www.framer.com/features/site-management), [CMS](https://www.framer.com/cms/?md), [design](https://www.framer.com/design/?md), [collaborate](https://www.framer.com/collaborate/?md), [AI](https://www.framer.com/ai/?md), [SEO](https://www.framer.com/seo/?md), [Convert](https://www.framer.com/convert/?md), [localisation help](https://www.framer.com/help/localization/?md), [landing pages](https://www.framer.com/solutions/landing-pages/?md), [CMS references update](https://www.framer.com/updates/cms-references), [code components](https://www.framer.com/developers/components-introduction?md). Third-party: [dev.to review](https://dev.to/jangwook_kim_e31e7291ad98/framer-review-2026-the-ai-website-builder-designers-actually-want-complete-guide-33gn), [G2](https://www.g2.com/products/framer/features).
Webflow: [Optimize update](https://webflow.com/updates/maximize-conversions-with-webflow-optimize), [Samsara](https://webflow.com/customers/samsara), [publishing localised content](https://webflow.com/webflow-way/localization/publishing-localized-content), [collaboration](https://webflow.com/feature/collaboration), [Optimize checklist](https://university.webflow.com/resources/optimize-checklist).
Unbounce, Instapage: [Unbounce DTR](https://documentation.unbounce.com/hc/en-us/articles/203661004), [Instapage vs Unbounce](https://instapage.com/solutions/instapage-vs-unbounce/), [Instapage DTR](https://instapage.com/features/dynamic-text-replacement).
Canva, Figma: [Brand controls](https://www.canva.com/help/brand-control/), [Brand template locks](https://www.canva.com/help/brand-template-locks/), [brand management](https://www.canva.com/solutions/brand-management-tools/), [Figma Buzz](https://www.figma.com/buzz/), [Buzz intro](https://www.figma.com/blog/introducing-figma-buzz/), [Buzz templates forum](https://forum.figma.com/ask-the-community-7/configurable-templates-in-figma-buzz-56490), [TechCrunch on Sites and Buzz](https://techcrunch.com/2025/05/07/figma-releases-new-ai-powered-tools-for-creating-site-app-prototypes-and-marketing-assets) (Figma Sites specifics not verified).
Messaging: [Braze in-app](https://www.braze.com/docs/user_guide/message_building_by_channel/in-app_messages/create/), [Braze push best practices](https://www.braze.com/docs/user_guide/message_building_by_channel/push/best_practices/), [Braze payload size](https://braze.com/docs/help/help_articles/push/reducing_payload_size), [Customer.io SMS encoding](https://docs.customer.io/messaging/channels/sms/character-encoding/), [Customer.io SMS send](https://docs.customer.io/messaging/channels/sms/send-messages/), [Customer.io SMS billing](https://docs.customer.io/accounts/billing/sms-billing.md), [Bird SMS limits](https://bird.com/docs/guides/sms/character-limits), [Iterable template experience](https://community.iterable.com/bulletin-bazaar-5/welcome-to-the-all-new-template-experience-791), [OneSignal payload](https://documentation.onesignal.com/docs/osnotification-payload).
Email: [Beefree features](https://beefree.io/features), [Beefree brand](https://beefree.io/why-beefree/set-up-your-brand), [Stripo AMP](https://stripo.email/amp-support).
Ads: [Google RSA help](https://support.google.com/google-ads/answer/7684791), [Shopify Meta ad sizes](https://www.shopify.com/blog/facebook-ad-sizes), [Meta safe zones guide](https://adnova.ai/blogs/meta-ad-safe-zones-guide) (third-party).
IA: [HubSpot navigation menus](https://knowledge.hubspot.com/website-pages/set-up-your-site-s-navigation-menus).
Repo: CLAUDE.md, docs/PRODUCT.md, docs/AGENTS-V2.md, docs/research/content-design.md, js/studio/*, js/views/landing.js, js/views/content.js, js/core/landing.js, js/core/copy.js, js/core/team.js, js/app.js, server/src/pages.js.
