# Research: data management (model, sources, identity, quality, governance, destinations) and the agents that run it

Scope: how best-in-breed tools let a team define a data model, connect sources, map and transform fields, keep syncs healthy, resolve identity, govern PII and consent, and send data back out; what we have today; what to build, in what order, and which agent owns it. Patterns only; no product's look or wording is copied.

Source confidence. Read from the cited vendor pages in this session: Hightouch (concepts, audience schema, syncs), Braze Cloud Data Ingestion, Segment/Twilio (tracking plan, schema controls, identity, Reverse ETL), RudderStack tracking plans, Fivetran connector page, Airbyte concepts and sync modes, dbt MetricFlow, HubSpot custom-object and limits docs, Klaviyo custom-object docs via search, Snowflake key-pair auth, Salesforce Data Cloud via search results only. Marked "(unverified here)": anything from memory or from third-party summaries. Not reached: Segment's own docs on segment.com (403), Salesforce help pages (error page), Census docs (redirected; only blog and search summaries), Hightouch AI pages (login wall), BigQuery and Databricks connector docs, HubSpot Data Quality Command Center help (search found nothing specific). Re-check those before citing numbers.

Thesis check (CLAUDE.md rule 1). A Data area lets the team hand the agents a data outcome ("get Shopify returns into the model and use them in win-back") and watch them infer, map, test and ask only for the decisions that carry risk (identity merges, PII, spend of API quota). It strengthens the thesis only if the page is plain and agent-led, not an admin console; it breaks it if it becomes a schema IDE with an agent bolted on. Every requirement below is written to keep one sentence and one primary action per page, with depth behind `MC.ui.Details`.

---

## 1. Who sets the bar

| Area | Best in breed | What to learn |
|---|---|---|
| Data model builder | Hightouch audience schema | One parent model (the thing that becomes an audience member, e.g. Users, Households, Accounts) with a primary key; related models joined by a foreign key; event models (timestamp column plus join key, named Object + Verb); relationships carry explicit cardinality (1:many, 1:1, many:1, many-to-many) and the docs warn that a wrong cardinality duplicates or drops parent rows; attributes get aliases, descriptions, visibility, a privacy level (Unreviewed by default, Approved, Redacted, Sync-only, Sync-blocked, Blocked); reusable traits (lifetime spend, days since last login); validation checks key uniqueness, join-key type match and audience counts against the warehouse [Hightouch schema](https://docs.hightouch.com/customer-studio/schema), [concepts](https://docs.hightouch.com/getting-started/concepts) |
| Semantic layer | dbt MetricFlow | Entities (primary, foreign) are the join edges; joins are derived from entity types so fan-out and chasm joins are avoided; dimensions typed categorical or time; metrics typed simple, ratio, derived, cumulative, conversion [dbt MetricFlow](https://docs.getdbt.com/docs/build/about-metricflow). Our `MC.dict` already plays this role for metrics. |
| Custom objects in marketing tools | HubSpot, Klaviyo, Braze | HubSpot: association type must be defined before records are linked, labelled associations, custom unique-identifier properties usable instead of record IDs, limits tracked per object, association and property, and an 80% near-limit warning; custom objects are an Enterprise feature [HubSpot custom objects](https://developers.hubspot.com/docs/api/crm/crm-custom-objects), [limits](https://knowledge.hubspot.com/data-management/track-crm-data-limits). Klaviyo: data source records mapped to object properties by JSONPath, unmapped fields kept on the record until a mapping is added, records link to profiles by email, phone, external ID or Klaviyo ID, bulk API only (no forms or CSV), 500 records per request and 4 MB, caps per profile and per record, object data usable in segments, flow triggers, filters and splits (search summary of Klaviyo help and API docs; object-to-object links are recent, check [Klaviyo custom objects](https://developers.klaviyo.com/en/reference/custom_objects_api_overview)). Braze catalogs: item-level data (products, offers, events) from CSV or API, read in messages through Liquid, back-in-stock and price-drop triggers [Braze catalogs](https://www.braze.com/docs/user_guide/personalization_and_dynamic_content/catalogs/). |
| Warehouse ingestion into the marketing tool | Braze Cloud Data Ingestion | Sources: Snowflake, Redshift, BigQuery, Databricks, Fabric, and S3/GCS/Azure Blob; scheduled syncs from every 5 minutes to monthly (15 minutes default in the dashboard), an on-demand trigger API, one sync at a time per integration; each source row carries exactly one identifier type (external ID, alias, Braze ID, email, phone) and email wins when both are present; limits stated plainly (500M rows a run, 250 attributes per row, 1 MB per row); sync logs record errors with the external ID [Braze CDI](https://www.braze.com/docs/user_guide/data/cloud_ingestion/). |
| Source-of-truth pipelines | Fivetran, Airbyte | Fivetran: add connection by source, destination and an embedded guide; "Save for later" for partial setup; "Save and Test"; fixed interval or cron; delay threshold; statuses Active, Broken, Delayed, Incomplete, Paused; historical re-sync with a visible Historical marker; optional data checks that sample about 10,000 rows to compare source and destination [Fivetran connectors](https://fivetran.com/docs/getting-started/fivetran-dashboard/connectors). Airbyte: stream selection, schema propagation setting for drift, five sync modes (incremental append, incremental append plus deduped, full refresh append, full refresh overwrite, overwrite plus deduped); incremental needs a cursor, deduped needs a primary key [Airbyte concepts](https://docs.airbyte.com/platform/using-airbyte/core-concepts/), [sync modes](https://docs.airbyte.com/platform/using-airbyte/core-concepts/sync-modes/). |
| Event contracts | Segment Protocols, RudderStack | Segment tracking plan: events and traits with typed properties (any, array, object, boolean, integer, number, string, null, date-time), required or optional, enums, regex, versioned events, labels; plan can be generated from events seen in the last 24 hours, 7 days or 30 days with types inferred unless a property shows several types; CSV import up to 2,000 rules [Segment tracking plan](https://www.twilio.com/docs/segment/protocols/tracking-plan/). Enforcement is a dial: drop unplanned events, block events failing the common JSON schema (missing required, wrong type, bad regex), blocking happens at ingestion and not for device-mode destinations, blocked events can be forwarded to a quarantine source or Slack [Segment schema controls](https://www.twilio.com/docs/segment/protocols/enforce/schema-configuration) (via search summary). RudderStack: each event validated against the plan version the SDK reports; violation context travels downstream so transformations can filter or fix [RudderStack tracking plans](https://www.rudderstack.com/docs/data-governance/tracking-plans/). |
| Identity resolution | Segment Unify, Salesforce Data Cloud | Segment: identifiers (userId, anonymousId, email, device and cookie IDs, custom external IDs), case-insensitive with first casing canonical, ID rules to enforce uniqueness and choose which external IDs and sources can create links, merge protection against non-unique anonymous IDs (mechanism not documented on the page I could read) [Segment identity](https://www.twilio.com/docs/segment/unify/identity-resolution/). Data Cloud: match rules group records, reconciliation rules pick the best value per field to build a unified profile; AI auto-mapping suggestions during harmonisation; calculated insights (lifetime value) stored as objects built in a builder or SQL (search summary of [Data 360 architecture](https://developer.salesforce.com/docs/data/data-cloud-dev/guide/dc-architecture.html) and [object model](https://developer.salesforce.com/docs/data/data-cloud-dev/guide/dc-object-model.html); confirm in the help pages). |
| Destinations and reverse ETL | Hightouch, Census, Segment Reverse ETL | Hightouch syncs: type (object, event, audience), mode (insert, update, upsert, archive), mapping from columns to destination fields, record matching, schedule (manual, interval, time, cron, API, dbt or Fivetran trigger, sequences); change-data-capture diff sends only added, changed and removed rows; delete behaviour chosen (nothing, clear fields, delete record); a single-row test with editable values showing request and response; run view with rows queried, operation counts, accepted and rejected rows; rejected tab with the destination's error; health Healthy, Warning, Pending, Disabled; run statuses Completed with errors, Interrupted, Aborted, Failed; recovery by full resync, reset CDC, clear and fill (with a duplicate warning); per-sync alerts [Hightouch syncs](https://docs.hightouch.com/syncs/overview). Census: entities as the curated sets of warehouse data, audiences built on entities with relationships (incl. many-to-many), audience syncs that create and maintain the list in the destination (search summary of [Census entities](https://getcensus.com/blog/census-entities-make-your-most-important-data-available-for-everyone), [Audience Syncs](https://docs.getcensus.com/syncs/audience-syncs); not read directly). Segment Reverse ETL: warehouse query to destinations, sync history and reset, alerts [Segment RETL](https://www.twilio.com/docs/segment/connections/reverse-etl/). |
| Warehouse auth | Snowflake | Service users with key-pair auth, private key stays with the client, public key assigned to the user, rotation with an overlap window (24 hours by default for named key pairs) [Snowflake key-pair](https://docs.snowflake.com/en/user-guide/key-pair-auth). BigQuery (service account JSON or OAuth) and Databricks (personal access token or OAuth M2M) work similarly (unverified here). |

What the leaders agree on, in one line each:
1. The model is a small set of nouns (one core entity, a few related objects, events) with explicit keys and cardinality, not a free-for-all table.
2. Every field has a type, a plain name, a description and a sensitivity label, and unknown fields wait for review rather than flowing downstream.
3. A source is "connected" only after a test; setup can be saved half-done; first load and later loads are different things (historical versus incremental).
4. Syncs show their health with a status word, a delay threshold, row-level rejects with the destination's own error, and a way to retry that warns about duplicates.
5. Identity has rules, not just a merge button: which identifiers count, which are unique, which source wins per field, and merges that can be undone.
6. Quality is checked at the door (contract violations) and over time (freshness, volume), with the blocking level chosen per source.

## 2. What makes them easy to use

- Detect, then confirm. Segment builds a plan from the last 24 hours, 7 days or 30 days of real events; Airbyte and Fivetran list what the source offers and you pick; Data Cloud suggests mappings. Nobody starts from a blank schema.
- Test before trust: "Save and Test" (Fivetran), single-row test with the request and response shown (Hightouch), "validate key uniqueness and compare audience counts to the warehouse" (Hightouch). Our equivalent is a dry run with counts and a sample of real rows.
- Plain status words with a reason and a next action (Active, Delayed, Broken, Paused), a delay threshold derived from the schedule, not a raw timestamp.
- Business names over column names (aliases, descriptions, entity labels such as People or Households) so marketers build audiences without SQL.
- Dangerous options default to safe: new, unreviewed fields do not flow to destinations (Hightouch's "Unreviewed" privacy level); schema drift is propagated only for new columns by default (Airbyte and Fivetran policies, unverified here beyond the Airbyte concept page).
- Limits shown as limits, with a near-limit warning (HubSpot 80%).

## 3. Common failures to avoid

- Custom-object features gated behind an API or an Enterprise plan so a marketer cannot define one (HubSpot Enterprise, Klaviyo API-only ingest).
- A model editor that needs the user to understand joins; cardinality mistakes silently duplicate rows. Fix: pick relationships from sentences and verify with a count.
- Schema drift handled silently or by breaking the sync. Fix: a decision card with the changed field, what uses it, and the options.
- Sync failures that say "failed" without the row, the destination message and a retry. (Our own lifecycle research lists "sync jobs that fail silently".)
- Identity as a button: manual merge only, no rules, no undo, no "why were these merged".
- PII labelled once at setup and never again; consent stored apart from the field that carries it.
- Freshness shown as a timestamp with no verdict; volume drops not noticed until a campaign sends to the wrong people.
- Connectors that need credentials in a browser and then leak them in logs. Our model (encrypted at rest, masked hints, never returned) is correct and must extend to warehouse keys.

## 4. How AI and agents assist today (and where it stops)

- Schema inference from observed events with type detection (Segment tracking-plan generation, above).
- Mapping suggestions (Data Cloud auto-mapping, per search summary; Fivetran and Airbyte discover streams but do not map semantically).
- Natural-language audiences are common (our lifecycle research cites Hightouch's describe-an-audience agent). I did not find, in readable official pages, a vendor that lets an agent build and evolve the data model itself, explain lineage in words, or own freshness as a standing duty. That is the gap this product can own, with the guardrail that every change is a reviewable diff.
- Where AI must stop: PII classification is a suggestion until a human confirms; identity merges above a threshold; anything that deletes data or widens who can see a field.

---

## 5. What we have today (read from the code)

| Area | Today | Evidence |
|---|---|---|
| Model | Fixed: profiles (email, phone, external_ids, attrs jsonb, consent jsonb), orders (total, items jsonb, source, external_id), events (type, props jsonb, source). No user-defined objects, no types, no relationships, no catalogue or product object beyond the sample's `D.PRODUCTS`. | `server/migrations/001_init.sql`; `js/core/data.js` (sample world is generated: profiles, products, categories, campaigns); `js/core/real.js` builds the same fixed world from `/api/snapshot` |
| Schema view | Observed only: event types with counts and last seen; attribute keys with how many customers have them. No types, descriptions, owners, required flags, or PII labels. | `server/src/app.js` `GET /api/schema`; `js/views/settings-data.js` Data block ("Events", attributes list) |
| Sources | Connections: Shopify, Resend, SendGrid, Twilio, GA4 (real); Meta and Google Ads stubs. A provider file exports `{id, name, fields, verify, sync, webhook, verifyWebhook, sendTest?, domains?}`; `sync(ctx, creds)` calls `ctx.upsertProfile`, `insertOrder`, `insertEvent`. Mapping is hard-coded inside each connector. | `server/src/connectors/index.js`, `shopify.js` (caps: 1000 customers, 1000 orders, 500 products per sync); `server/src/ctx.js` |
| Files | CSV import in the browser: unmapped columns become attributes. No column mapping step, no type inference, no preview of rejects. | `js/views/settings-data.js` Importer ("Other columns come in as attributes") |
| Schedules and jobs | A 60 s interval runs `admin.processSchedules` for connection syncs; manual `POST /api/connections/:id/sync`; a `jobs` row is written per sync. No per-sync cursor or state, no backfill versus incremental, no run history beyond a job row and `last_sync_at`/`last_error`. | `server/src/index.js`, `server/src/app.js` (~line 345), `server/src/admin.js` |
| Errors | `ingest_errors` (source, kind, message, payload, state open/resolved/dropped, retries) with retry and drop endpoints. This is the seed of a reject queue. | `server/migrations/007_admin.sql`, `server/src/admin.js` (~lines 458 to 485) |
| Identity | Match on lower(email), then phone, then any external ID inside `upsertProfile`: one fixed rule, first match wins, no conflict handling. Manual merge (up to 10 into one) with a snapshot and split (`identity_links`), a candidates endpoint. Steward counts duplicate addresses. | `server/src/ctx.js`, `server/src/admin.js` (merge, split, `/api/identity/candidates`), `js/agents/steward.js` `duplicates()` |
| Quality | Steward duties: freshness (sample or real source states via `MC.dict` source states), schema drift decisions (`MC.autonomy` `drift`, `driftDecisions`), duplicate people, consent-ledger anomalies, deliverability. No validation rules, no tracking plan, no volume anomaly detection, no null/format checks. | `js/agents/steward.js`, `js/core/autonomy.js`, `js/core/dictionary.js` (freshness `setFreshness`, `lineage`) |
| Lineage | Metric lineage exists: `MC.dict.lineage(world, id)` returns sources, as-of, lag, rows, feeds, path. No field-level lineage, no "which audiences and journeys use this field". | `js/core/dictionary.js` |
| Governance | Consent log with source and proof, suppressions, DSAR export/erase, retention policy per table (events, sends, audit, webhooks, errors), audit log, roles, IP allow-list. No field sensitivity labels, no purposes per field, no field-level access, snapshot excludes raw email/phone but this is hard-coded. | `server/src/admin.js` (`RETENTION_KEYS`, gdpr), `js/core/ledger.js` (per-person message history), `GET /api/snapshot` in `docs/BACKEND.md` |
| Destinations | Audience sync appears in lifecycle research as a target but no destination framework exists; outbound is sends (email, SMS) and outbound developer webhooks (`webhook_endpoints`, `webhook_deliveries`). | `server/migrations/006_developer_platform.sql`, `docs/research/lifecycle-audiences.md` rec. 10 |
| Agent | Data & Deliverability Steward: watches, summarises, proposes email throttle; never builds anything. No agent can change the model or map a source. | `js/agents/steward.js`, `docs/AGENTS-V2.md` |
| UI home | Settings → Connections and Settings → Data, inside a long Settings page. Note: `js/views/connect.js` is the Connect Claude panel, not data connections. | `js/views/settings-data.js`, `js/views/connect.js` |

Constraint that shapes everything: the real workspace is a logged-action world rebuilt from a columnar snapshot (`MC.real`); sample and real run the same product, and replay must stay deterministic (CLAUDE.md engineering note). The snapshot carries "non-sensitive attrs" and fixed order columns only. A flexible model therefore has two halves: a definition (small, versioned, logged as catalog actions, replayable) and records (large, server-side, delivered through the snapshot and outcomes feed). Do not put record data in the action log.

---

## 6. Ranked gap list

Ranked by user value times thesis fit times feasibility on Fastify + Postgres.

| # | Gap | Why it ranks here |
|---|---|---|
| 1 | No place to see and own "the data": the model, where each field comes from, who uses it | The user's explicit miss; everything else hangs off it. Cheap first step: read-only model view over what we already know. |
| 2 | No custom objects (products/catalogue, subscriptions, loyalty, returns, stores) with typed attributes and relationships | Lifecycle programs need them (back in stock, replenishment, price drop appear in lifecycle research rec. 13). Today anything beyond profile attrs is lost in `attrs` jsonb. |
| 3 | No field mapping or transformation layer; mapping is baked into each connector | Blocks every new source; also blocks CSV beyond "unknown columns become attributes". |
| 4 | No data-quality contract: no types, required, validation, violations, quarantine | Bad data silently reaches audiences and sends; the Steward cannot say "this feed is broken" with evidence. |
| 5 | No sync run history, cursors, backfill vs incremental, row-level rejects | Silent failure risk; needed before any larger source is safe. |
| 6 | Governance: no PII classification, purposes, field-level access, retention per field | Agents and exports can see everything; compliance and the "agents obey the same rules" principle need labels to enforce. |
| 7 | Identity rules and merge policy: only first-match upsert and manual merge | Duplicates inflate counts and bounces; multi-source ingestion makes it worse. |
| 8 | Warehouse and file-storage sources (Snowflake, BigQuery, Databricks, S3/GCS, Postgres) | The best-in-breed ingestion path for teams that already have a warehouse; larger scope, so after the framework. |
| 9 | Destinations and reverse ETL (audiences and traits out to ad platforms, CRM, warehouse) | Completes the loop and matches the "audiences on any object" pattern; rests on 2, 3 and 5. |
| 10 | Computed traits and calculated insights defined by users (lifetime spend, days since last order) | Today these are code (`MC.metrics`, `MC.dict`); users cannot add one. Fits the dictionary's governed-metric approach. |
| 11 | Webhooks/SDK/API ingestion with a tracking plan (our own events from the shop's site and app) | Real-time behavioural data for triggers; needs a quality gate first (4). |
| 12 | Lineage at field level and impact analysis ("changing this breaks 2 audiences and 1 journey") | Makes edits safe and gives the agent something to explain. |

## 7. Requirements

Convention: MUST ships in the stage named; SHOULD later or when capacity allows. Each has an observable acceptance check, runnable in `tools/smoke.js`, `tools/e2e.js` or a new `tools/data-test.js`. All state changes are logged catalog actions (CLAUDE.md), and the sample workspace shows every screen working on sample data, labelled as sample.

### 7.1 Model

- **M1 MUST. Model page that reads the live model.** Lists objects (People, Orders, Events plus any custom object) with row counts, last update, and the fields each carries with type, fill rate, and where it came from. Accept: opening Data → Model in the sample lists People, Orders, Events with counts equal to `MC.metrics` and the attribute list from `/api/schema`; in the e2e test the count on the page equals the snapshot count.
- **M2 MUST. Typed attributes.** Types: text, number, money, boolean, date-time, enum (allowed values), list, reference to another object. Each has a plain name, description, required flag and a sensitivity label (section 7.6). Accept: changing a type that would lose data (text to number with non-numeric values) is refused with a count of offending rows and 5 examples.
- **M3 MUST. Custom objects.** A person can add an object (for example Product, Subscription, Return, Store) with a primary key, a display name, typed attributes, and a relationship to People or Orders with cardinality (one-to-one, one-to-many, many-to-one, many-to-many through a link). Accept: define Return (many-to-one to Order), load 3 sample rows, and see them on the person's page timeline and in an audience condition "has a return in the last 30 days".
- **M4 MUST. Cardinality is verified, not trusted.** After a relationship is defined the dry run reports orphan rows (child with no parent), duplicate keys and fan-out ("each person has 1.4 orders on average"). Accept: a fixture with a duplicate primary key blocks activation and names the key values.
- **M5 MUST. Events as first-class.** Event types have a typed property list, a plain description, a source, and an "in use by" list (flows, audiences). Accept: an event used by a live journey cannot be deleted; the dialog names the journey.
- **M6 SHOULD. Computed traits.** A trait is a named formula over an object or events (count, sum, last, first, days since, with a window) stored with its definition, version and dependents; it resolves through `MC.dict` so reports and agents read the same number. Accept: defining "days since last order" yields identical values on the person page, in an audience condition and in an agent answer for the same person (extends `tools/dictionary-test.js`).
- **M7 SHOULD. Model versions.** Every model change is a draft that shows a diff (added, changed, removed fields; objects affected; counts of audiences and journeys using them), then a publish; undo within the version history. Accept: publish then undo restores the previous definition byte for byte; replay of the action log reproduces the same model digest across two runs.
- **M8 COULD. Semantic join help.** For many-to-many and through-relationships, show the path and warn that links are fragile when an intermediate object changes (Hightouch pattern). Accept: removing a link object lists dependent relationships first.

### 7.2 Sources

- **S1 MUST. One source list with a status word.** Each source shows Connected, Syncing, Delayed, Broken or Paused with a reason and the next action in one sentence, and the last good sync time. Accept: forcing a bad credential in a connector fixture changes the status to Broken with the provider's plain message and a Fix button; a source that misses its expected interval by the delay threshold shows Delayed (Fivetran status set as the model).
- **S2 MUST. Connector contract v2.** Every connector declares: auth fields, available streams (what can be read), cursor field per stream, primary key per stream, supported modes (full, incremental), rate limits, and a default mapping to the model. `verify`, `discover`, `read(stream, state)`, `webhook`. Accept: the demo connector passes a shared contract test; Shopify, GA4 and the others are ported without behaviour change (`server/test/run.js` fixtures still pass).
- **S3 MUST. Save partial, test, then sync.** A source can be saved half-configured, tested (credentials, permissions, a sample of rows, the count of rows it would read), then run. Accept: the Test result for a fixture shows credential check, 5 sample rows per stream and a row estimate before any record is written.
- **S4 MUST. File sources with a mapping step.** CSV and later S3/GCS upload: detect columns and types from the first 1,000 rows, propose the mapping, show a preview of N rows as they would land, list rejects (bad email, bad date, duplicate key) with row numbers, import. Accept: a 1,000-row CSV with 20 bad rows imports 980 and shows 20 rejects with reasons, downloadable; re-importing the same file creates no duplicates.
- **S5 MUST. Credentials never leave the server.** Warehouse keys and tokens are stored encrypted (existing AES-256-GCM) and never returned; setup shows scopes asked for and a read-only role recommendation. Accept: the existing test "no secret is ever returned or logged" is extended to every new field marked `secret`.
- **S6 SHOULD. Warehouse sources.** Snowflake (key-pair per [Snowflake docs](https://docs.snowflake.com/en/user-guide/key-pair-auth)), BigQuery (service account), Postgres/Redshift (read-only user, SSL), Databricks (token) as read-only sources: choose a table or a query, a primary key and an updated-at cursor, then map. Accept: against a throwaway Postgres in `server/test/run.js`, a table with an `updated_at` cursor loads incrementally and a deleted row is handled per the chosen delete policy.
- **S7 SHOULD. Webhook and SDK/API ingestion with an endpoint per source** (verified signatures, replay inbox already exists in `webhook_inbox`). Accept: a signed test event lands in Events with the source tagged; an unsigned one is stored as rejected and never reaches the model.
- **S8 SHOULD. SaaS catalogue shown honestly.** Connectors not built are listed as "coming next" with what they would bring (the current Connections pattern), and the Data Architect agent (section 10) can say which supported export or CSV gets the same data in today. Accept: no catalogue entry is clickable-to-connect unless its `verify` exists.

### 7.3 Mapping and transformation

- **T1 MUST. Field mapping table.** Source field, target attribute, type, transform, sample before and after, and a confidence note when suggested. Required target fields without a source are flagged. Accept: mapping a Shopify customer `phone` to `phone` shows the normalised E.164-like result for 5 sample rows.
- **T2 MUST. Small, safe transform set.** Trim, lowercase, normalise email and phone, parse date with a stated format and time zone, cast type, map values (lookup table), concatenate, split, default if empty, JSONPath into nested payloads (Klaviyo pattern), hash. No arbitrary code in stage 1. Accept: each transform has a fixture with an edge case (empty, wrong type, time zone boundary).
- **T3 MUST. Keys and upsert rules per object.** Primary key, behaviour on conflict (replace, keep newest by updated-at, fill blanks only), and how deletes are treated (ignore, soft-delete, remove). Accept: replaying the same batch twice yields identical rows; out-of-order updates keep the newest.
- **T4 SHOULD. Unmapped fields are kept, not lost.** Like Klaviyo, fields with no mapping stay on the raw record and appear when a mapping is added later. Accept: add a mapping for a previously ignored field and see its historical values populate without a re-pull (from stored raw payloads within retention).
- **T5 SHOULD. SQL or expression transforms for warehouse sources** (read-only, run in the source). Accept: a query is validated with `EXPLAIN`/dry run and cannot write.

### 7.4 Sync schedules, backfill, incremental

- **Y1 MUST. Every sync has a run history.** Run id, trigger (schedule, manual, webhook), started, duration, rows read, created, updated, skipped, rejected, status (Completed, Completed with errors, Failed, Interrupted), and the state (cursor) it ended with. Accept: after a run, the page shows counts that equal the rows in Postgres for the stream; a killed run shows Interrupted and resumes from its last cursor.
- **Y2 MUST. First load versus incremental.** A source starts with a backfill (bounded window, progress, pausable), then switches to incremental by cursor. Accept: with a 5,000-row fixture and a cap of 1,000 per page the backfill completes across pages with no duplicates and then an incremental run reads only the 3 new rows.
- **Y3 MUST. Schedule control in plain words** ("every hour", "every day at 06:00 in the store's time zone") with a minimum interval per plan and one run at a time per source (Braze). Accept: two overlapping triggers produce one run and one "already running" message.
- **Y4 MUST. Rate-limit and quota respect** with backoff and a visible "waiting for Shopify's limit" state instead of failure. Accept: a 429 fixture shows Delayed, not Broken, and recovers.
- **Y5 SHOULD. Recovery actions with warnings.** Re-sync from a date, reset cursor, and clear-and-refill, each saying plainly whether duplicates are possible (Hightouch pattern). Accept: reset cursor shows the expected row count and requires confirmation; an idempotent stream shows no warning.
- **Y6 SHOULD. Drift handling policy per source**: allow new fields as unreviewed, block, or ask (extends the existing drift decisions in `MC.autonomy`). Accept: a new column in a fixture appears as an Unreviewed field on the model page and is not available to audiences or destinations until approved.

### 7.5 Identity

- **I1 MUST. Identity rules page.** Choose identifiers in priority order (external ID, email, phone, device or cookie ID later), mark which must be unique, and which sources may create links. Default: email and external ID unique; phone not unique; shared-inbox and role addresses (info@, support@) flagged. Accept: with two people sharing a phone number, phone does not merge them under the default rules and the page says why.
- **I2 MUST. Merge policy per field.** Newest wins, source priority, or keep the first non-empty, per attribute (Data Cloud's reconciliation idea, search summary). Accept: merge fixture with conflicting `first_name` follows the policy and lists the losing value in the merge record.
- **I3 MUST. Every merge is explainable and reversible.** A person's page shows "merged from 2 records because the same email, on Nov 3, undo". Already supported structurally by `identity_links` and split. Accept: split restores both records including consent and orders attributed before the merge.
- **I4 MUST. Consent survives a merge conservatively.** If either record opted out of a channel, the merged profile is opted out until a person decides. Accept: merge fixture with one unsubscribed record yields unsubscribed.
- **I5 SHOULD. Automatic merges within a stated confidence, queue the rest.** High-confidence matches (same verified email) merge on ingest; fuzzy matches (same name and postcode) go to a review queue with the evidence. Accept: the fuzzy fixture is queued, not merged.
- **I6 SHOULD. Anonymous-to-known stitching** once web/SDK events arrive, with protection for shared devices (Segment's "merge protection" concept; mechanism not verified). Accept: a device ID seen with 6 different emails is flagged and not used as a merge key.
- **I7 COULD. Households and accounts as a parent object** (Hightouch Users, Households, Accounts). Accept: an audience can be built on Households with a count.

### 7.6 Quality

- **Q1 MUST. Contract per source and event.** Types, required fields, allowed values, patterns, ranges, uniqueness; generated from observed data (last 24 hours, 7 days or 30 days, per Segment's pattern) and then edited. Accept: generating a contract from a fixture of 1,000 events yields the right types and flags a property with mixed types for a human decision.
- **Q2 MUST. Enforcement dial per source:** Observe, Quarantine invalid rows, Block (reject the batch). Default for new sources: Quarantine. Quarantined rows land in a reject queue (extends `ingest_errors`) with the reason, can be fixed and replayed, or dropped. Accept: a row missing a required email goes to the queue; fixing it and replaying creates exactly one record.
- **Q3 MUST. Freshness and volume checks with a verdict.** Per source and per object: expected interval from the schedule, delay threshold; volume compared with the trailing baseline (day-of-week aware) with a stated band; a one-sentence verdict. Accept: a fixture with zero orders for 2 days against a baseline of 20 a day raises "Orders stopped arriving from Shopify 2 days ago", the Steward duty goes to watch, and a decision card appears.
- **Q4 MUST. Pre-flight before a destination or audience uses a field.** A field marked Unreviewed, mostly null (below a stated fill rate) or recently drifted shows a warning on the audience builder. Accept: building an audience on a 12%-filled field shows "only 12% of people have this".
- **Q5 SHOULD. Field profiling.** Distinct count, null rate, min/max, top values, distribution drift week over week, shown on the field with a sparkline per `docs/PRODUCT.md` dataviz rules (table view available). Accept: the table view of each chart equals the numbers in the tooltip.
- **Q6 SHOULD. Cross-source reconciliation** ("Shopify revenue vs GA4 purchases, last 7 days: 3.1% apart"), echoing Fivetran's sampled data checks. Accept: a seeded 10% discrepancy is reported with both numbers and a likely cause.
- **Q7 SHOULD. Alerts that route to the Approvals list or notifications, never only to a log**; each alert says what stopped, what it affects and the action. Accept: a Broken source creates one item, not one per retry.

### 7.7 Lineage

- **L1 MUST. Field and object "used by".** From any field: sources that fill it, transforms applied, audiences, journeys, metrics, destinations that read it. Accept: the used-by list for `orders.total` includes the revenue metric (from `MC.dict.lineage`) and each audience condition that references it.
- **L2 MUST. Impact before change.** Any model edit, mapping change or source removal runs the used-by check and lists what would change, with counts of people affected. Accept: removing a field used by a live journey is blocked until the journey is edited, naming the journey.
- **L3 SHOULD. "Where did this value come from?"** On a person's page, any attribute shows its source, last write and the previous value (the ledger idea in `js/core/ledger.js`, applied to profile attributes). Accept: change a value through two sources and the page shows both writes in order.
- **L4 SHOULD. Plain-language lineage answer** from the Data Architect agent with the path and the freshness at each hop. Accept: asking "why did the Tuesday revenue number change?" returns the sync or mapping edit that moved it, with a link to the run.

### 7.8 Governance

- **G1 MUST. Sensitivity label on every field**: Public/non-sensitive, Personal (name, email, phone, address), Sensitive (health, finances, precise location, children), Credentials/secrets (blocked). Default for new fields: Unreviewed, which means not usable in audiences, messages, agent prompts or destinations until reviewed (Hightouch's privacy levels as the model). The Data Architect suggests a label with evidence; a person confirms. Accept: a new field named `date_of_birth` is suggested Personal, stays Unreviewed, and an audience referencing it is refused with the reason.
- **G2 MUST. Purpose and consent binding.** Each Personal field and each channel lists the purposes it may be used for (service messages, marketing email, marketing SMS, ad matching, analytics); a destination declares a purpose; a sync only sends people whose consent covers that purpose. Accept: a destination with purpose "ad matching" excludes people without that consent and reports the count removed ("eligibility funnel", lifecycle rec. 2).
- **G3 MUST. What agents may read.** Agent prompts and Ask-an-agent answers receive only fields labelled usable; Sensitive fields are masked unless a person grants a one-time reveal that is logged. Accept: an agent trace for a goal never contains an Unreviewed or Sensitive field value (test on the prompt capture in `tools/agent-eval`).
- **G4 MUST. Retention per object and per field class**, extending the current per-table policy, with a dry run showing rows that would go. Accept: dry run counts equal the delete counts; DSAR erase also clears raw stored payloads and quarantine rows for that person.
- **G5 SHOULD. Access by role**: who can view or edit the model, see Personal fields, approve a destination. Accept: a member role sees masked emails on the Data pages and cannot publish a model.
- **G6 SHOULD. Audit trail of every data change** (model edits, mapping edits, label changes, identity rules, destination approvals, reveals) in the existing audit log with before and after. Accept: each action in this document writes an `audit_log` row with the actor (person or agent name).
- **G7 SHOULD. Data export and portability**: model definition as JSON, records per object as CSV. Accept: export then import into an empty workspace reproduces the model digest.

### 7.9 Destinations and syncs out

- **D1 MUST. A destination is a purpose-bound, approved target.** Stage 1: audiences and traits out as CSV download, webhook (already built), and the warehouse as a write-back later. Each destination shows mapping, purpose, schedule, and last run. Accept: an approved webhook destination sends an audience diff (added, removed) with counts matching the audience change since the last run.
- **D2 MUST. Preview and test sync.** Dry run shows who would be added and removed, the people removed for consent or suppression with counts, and a single-row test that displays the request and response (Hightouch pattern). Accept: preview counts equal the actual run counts in a smoke test (same acceptance as lifecycle rec. 2).
- **D3 MUST. Sync log with row-level rejects**, destination error text and retry; added/removed since last run; no silent failure. Accept: a forced 400 for one row appears as one reject with the destination's message and succeeds after fixing and retrying.
- **D4 SHOULD. Destinations catalogue**: ad platforms (customer match lists), CRM, support desk, analytics, warehouse (reverse of S6). Accept: each has `verify`, `mapping`, `diff`, and a fixture test.
- **D5 SHOULD. Delete behaviour chosen explicitly** per destination (leave, clear fields, remove from list). Accept: removing a person from an audience triggers the chosen behaviour in the fixture.
- **D6 COULD. Real-time triggers out** on events (for example "order refunded" to the support desk).

### 7.10 Agent assistance (applies across)

- **A1 MUST. Every agent action on data is a reviewable diff** (before, after, affected counts, evidence, uncertainty) in the Approvals list unless inside the standing authority in section 10. Accept: a proposed mapping appears with sample before/after rows and a confidence note, and Approve applies exactly that diff.
- **A2 MUST. "Which brain ran" is shown** (Claude or rules), per `docs/AGENTS-V2.md`; the rules fallback can still infer types, flag drift and compute freshness. Accept: with Claude disconnected, the Data Architect still builds a typed field list from a CSV.
- **A3 SHOULD. Natural-language modelling** ("track returns, each linked to an order, with a reason and an amount") yields a draft object, relationships and a mapping, shown as a diff with a dry-run count. Accept: the draft equals the hand-built Return object from M3 in a golden test.
- **A4 SHOULD. Anomaly explanations** ("orders from Shopify dropped 63% since 14:00; the last webhook delivery failed signature checks; reconnect or rotate the secret"). Accept: the explanation names the failing signal and links to the run or webhook inbox entry.

---

## 8. Proposed IA: a Data section

### 8.1 Where it sits in the rail (CLAUDE.md rule 10, `docs/PRODUCT.md` section 2)

Add one item, **Data**, to the minimal icon rail (name on hover and focus, accessible name "Data", no label column, no top bar). Position: between **Audiences** and **Content** (people and audiences are the first consumers of the data), so the order becomes New goal, Home, Goals, Approvals, Campaigns, Audiences, **Data**, Content, Results, Agents. Icon: a stacked-cylinder or table glyph, not a sparkle or AI icon; no emoji. Phone bottom bar stays Home, Goals, Approvals, Results, More; Data is listed in the More sheet with its name.

Tension to surface (rule 5): `docs/PRODUCT.md` fixes the rail order and the Nov 28 direction asks for "dead simple navigation"; adding a ninth object item is a deliberate change. The alternative is to keep Data inside Settings and deepen the two existing sections. Recommendation: add the rail item, because Settings is where users look for configuration, not for the thing agents work on, and the Steward and Data Architect need an owned home that Approvals and Home can link into. Settings keeps only workspace-level items; Settings → Connections and Settings → Data become links that open Data → Sources and Data → Model (route redirects, no duplicate UI). Needs the user's decision before building.

Rule 8 check: this is a capability area behind the rail, not an incumbent's navigation copied; no labelled sidebar, no object tree.

### 8.2 Page shape (rule 11, UX-STANDARD)

Data opens on **Overview**: one plain sentence with the verdict ("Your data is fresh and 3 things need a look", or "Everything is fresh; the Data Architect is waiting on your decision about Returns") and one primary action ("Review 3 items" or "Add a source"). Under it, tabs (the pattern the Audiences page already uses):

| Tab | Plain job | Beginner view | Depth (`MC.ui.Details`, open in Detailed) |
|---|---|---|---|
| **Overview** | Is the data healthy and what is being worked on | Verdict sentence, a row per source (status word, freshness, rows today), items needing a decision, what the Architect did this week | Volume and freshness charts (dataviz skill: line with baseline band, table view), run history across sources |
| **Model** | What we know about each customer and how it connects | Cards for People, Orders, Events and custom objects with counts and the key fields; "Add something to track" (sentence or pick a template: Products, Returns, Subscriptions, Stores, Loyalty) | Field table (type, source, fill rate, label, used by), relationship editor with cardinality and orphan check, computed traits, version history and diff |
| **Sources** | Where data comes from | List with status words, "Connect a source" (catalogue with what each brings), per-source page: test, mapping, schedule, run history | Streams, cursors, backfill progress, drift policy, raw payload sample, credentials scopes |
| **Identity** | How we tell people apart | One sentence ("We match people by email, then phone; 41 look like duplicates"), review queue of proposed merges with evidence | Rule order, uniqueness, merge policy per field, merge history with undo, shared-identifier flags |
| **Quality** | Is the data right | Open problems in plain words with a fix, quarantine count | Contracts per source and event, enforcement dial, reject queue, profiling, reconciliation |
| **Destinations** | Where data goes out | Destinations with purpose, last run, people sent, "Add a destination" | Mapping, preview/test sync, run log with rejects, delete behaviour |
| **Governance** | What we may do with it | Sensitivity labels needing review, consent by purpose, retention in one sentence | Field label table, purposes, retention policy and dry run, role access, audit trail, what agents can read |

Rules: seven tabs is the maximum; Overview, Model and Sources are the default beginner path. Identity, Quality and Governance open from Overview items when something needs attention, and stay in the tab bar for advanced users (hide tabs with nothing to show behind "More" in Simple detail, never remove them). Every page leads with its answer and one action; jargon (cursor, cardinality, upsert, CDC) gets a short gloss on first use.

Where existing material moves: Settings → Connections to Sources; Settings → Data (events, attributes, customers search, CSV import) to Model and Sources; customer search stays reachable from Audiences → Profiles; Consent ledger, suppressions, DSAR and retention stay in Settings → Compliance and sending in stage 1, with Governance linking to them (avoids a risky move), and consolidate later.

### 8.3 Cross-links (so it reads as one product)

- Home daily brief and Approvals carry Data items (a drift decision, a proposed mapping) with the same card as other agents.
- Audience builder shows field sensitivity, fill rate and "who fills this" in the field picker.
- A person's page shows "where this value came from".
- Results: metric lineage (`MC.dict.lineage`) links into Data → Sources.
- The Agents page shows Data Architect and Steward duties like any other role.

### 8.4 Ten-second test (rule 4)

A cold viewer on Data → Overview should say: "The team is keeping my store, email and SMS data in sync; returns were just added to the model; one field needs my yes before it can be used." Overview therefore shows the last three things the Architect did, in plain past-tense facts, not a status wall.

### 8.5 Thesis-safe visual notes

No KPI-tile walls: Overview is a list of sources with sparklines, not tiles. The model view may use a simple node-and-link diagram for relationships (a diagram, not decoration), keyboard-navigable with a list equivalent. No gradients, glassmorphism, curved stripes, emoji or sparkle icons. Charts follow the dataviz skill: baseline band for volume, direct labels, table view, hover tooltips.

---

## 9. What would make this unmistakably agentic and memorable (rule 6)

1. **"Hand it a source, get a model."** Drop in a CSV, paste a Shopify or warehouse connection, or say "we also sell subscriptions", and watch the Architect return, within seconds on real data, a proposed model: objects, typed fields, keys, relationships, a mapping with before/after rows, sensitivity labels with reasons, and the first audience it unlocks ("people whose subscription renews in 7 days: 312"). The person says yes or edits; nothing else is asked. This is the memorable moment; incumbents make you build the schema first.
2. **Data that defends itself.** The Steward notices that orders stopped, names the cause, pauses the affected journeys' use of that data with a request, and tells you what it will do when the feed returns. Not a dashboard, a colleague.
3. **Every number has a story.** "Where did this come from?" on any value or metric opens a plain path (source, sync, mapping, transform, last change) written by the agent from lineage, not a raw graph.
4. **Agents use the data safely and visibly.** An agent's evidence card shows which fields it used and their labels; a Sensitive field never appears in a prompt. That is a trust feature competitors do not show.
5. **The model grows from goals.** When the Planner plans "win back lapsed hikers" and the model has no returns or reviews, the plan includes a step "Data Architect: add returns" and a decision card, so data work is part of marketing work rather than a prerequisite.

---

## 10. Proposed agent design

Today the Data & Deliverability Steward watches (freshness, drift, duplicates, consent, deliverability) and never builds. Add one agent and sharpen the split. Roster becomes twelve; names stay plain job titles (`docs/AGENTS-V2.md` principle 1). Alternative considered: one expanded Steward. Rejected because building and changing the model is a different risk class from watching it, and AGENTS-V2 principle 5 wants a second pair of eyes (builder proposes, guardian checks).

### 10.1 Data Architect (new)

Owns: the data model (objects, fields, relationships, computed traits), source mappings, identity rules, tracking contracts, and destination mappings.

Standing duties (each with a state shown on its card):
1. **Model coverage.** Compares what flows (events seen, attributes seen, columns in sources) with the model; proposes adding objects and fields; reports "3 fields arrive and are not modelled".
2. **Mapping upkeep.** When a source drifts (new, renamed, retyped field) proposes the mapping change with sample rows; keeps required targets filled.
3. **Contract upkeep.** Generates and updates tracking contracts from observed data and proposes tightening when a field is always present and always one type.
4. **Label hygiene.** Suggests sensitivity labels and purposes for Unreviewed fields with the evidence (name, sample shape, fill rate), never self-approving.
5. **Identity tuning.** Reviews the merge queue, proposes rule changes when the same false match recurs, and reports duplicate rate trend.
6. **Lineage and impact.** Keeps the used-by graph current and writes the impact note on any change.

On-request skills (Ask an agent anywhere, per AGENTS-V2 section 5):
- "Add returns to the model" (natural-language modelling, A3).
- "Connect this file / this table" (schema inference, type detection, mapping, dry run).
- "Why does this customer have two records?" and "Where did this value come from?" (lineage in words).
- "What would break if I remove this field?" (impact).
- "Make a computed trait: days since last order" (defines it, registers it with `MC.dict`).
- "Get this audience into our ad platform" (proposes a destination mapping and the purpose check).

Inputs it reads: the model, `/api/schema`, source streams and samples, reject queue, `MC.dict.lineage`, audiences and journeys that reference fields. Outputs: diffs, never direct writes, except where authority below allows.

Authority (shown on its card and set with the autonomy dial):
- May do alone, then show with Undo: add an Unreviewed field the source already delivers; add a description or alias; build a draft (unpublished) model change; run dry runs and test syncs against read-only sources; generate a contract draft.
- Must ask: publish any model change; create or delete an object; change a field's type or key; change a mapping that is live; change identity rules or merge policy; approve or change a sensitivity label; connect a new source or destination; start a backfill over a stated row or quota cost; anything that deletes or reveals data.
- Must never: widen who can see a field, send data to a destination whose purpose and consent check has not passed, bypass quarantine, merge people automatically below the confidence threshold, or put an Unreviewed or Sensitive value into a prompt.
- Limits: a cap per day on new fields and on rows read in dry runs; one open model change at a time (a draft), so people review one coherent diff.

Review gates:
- Model change touching a field used by a live journey or audience: gate to **Lifecycle Manager** and **Audience Strategist** (impact check) before it reaches the person.
- Any label, purpose or destination: gate to **Brand & Compliance Reviewer** (consent and purposes) and to the **Data & Deliverability Steward** (will this break freshness or consent).
- Metrics-affecting change (a mapping that moves revenue): gate to **Insight Analyst** (does the number change, and does `MC.dict` stay consistent; drift stamps via `MC.dict.drift`).
- Disagreement between agents surfaces as one decision card with both positions (existing mechanism).

Scorecard: proposals accepted and undone, time from "source connected" to "first audience built", fields modelled versus fields arriving, mappings that later failed, labels a human reversed, mistakes owned up.

### 10.2 Data & Deliverability Steward (existing, refocused)

Keeps: sync freshness, drift detection (now the decision goes to the Architect for the fix), duplicates, consent-ledger anomalies, bounce and complaint thresholds and the email throttle.

Adds standing duties: **volume anomaly** (Q3), **reject queue health** (rate of quarantined rows, repeated causes), **source status** (Delayed, Broken with reason, credential expiry or rotation due), **reconciliation** (Q6), **retention and consent coverage** (field labels with no purpose; people eligible for a destination purpose; DSAR backlog).

On-request: "Is our data fresh?", "Why are Shopify orders missing?", "Why are bounces up?" (existing), "Which sources are at risk this week?".

Authority: may pause a source's schedule after repeated failures and say so (low risk, undoable); everything affecting sending stays a request, as now ("never pauses sending on its own").

### 10.3 Hand-offs (examples)

- Steward → Architect: "Shopify added `return_reason`; 4,100 orders carry it. Proposed field and mapping attached."
- Architect → Audience Strategist: "Returns object published; audiences can now use 'returned in last 30 days' (count 212)."
- Architect → Reviewer: "`date_of_birth` suggested Personal for marketing email only; needs your check."
- Insight Analyst → Steward: "Revenue by day differs from GA4 by 9%; check reconciliation."

### 10.4 Implementation notes inside our constraints

- Both agents are pure functions of the world they are given (like `js/agents/steward.js`), emit proposals with `actions: [{type, payload}]` using new catalog actions: `model/define-object`, `model/add-field`, `model/relate`, `model/publish`, `map/set`, `contract/set`, `label/set`, `identity/rule`, `destination/define`. All logged and replayed.
- Real workspaces: definitions live in the action log (small); records and run state live on the server; the snapshot gains a `model` block (definition digest and per-object counts) so the browser world shows the same fields.
- Determinism: dry-run results and samples are inputs captured at proposal time (stored in the proposal evidence), so replaying the log never calls a source.
- Claude-first with rules fallback: type inference, label suggestion and drift diffing are rules; naming, descriptions, natural-language modelling and explanations use Claude; both validated against the model schema before a proposal is shown.
- Add to `tools/agent-eval/run.js`: golden cases for (a) CSV to model, (b) drift to mapping change, (c) label suggestion never self-approved, (d) no Sensitive value in the prompt capture.

---

## 11. Server work and staged scope (Fastify 5, Postgres 16, Render)

Facts that bound the plan (`docs/BACKEND.md`): one web service on the free plan that sleeps, one Postgres, plain CommonJS, no queue system, in-process `setInterval` loops (webhook retry 15 s, schedules 60 s, retention). Warehouse reads and larger syncs need more than a sleeping free web service.

### 11.1 Architecture additions

1. **Model store (migration 008).** `data_objects(workspace_id, key, name, kind, primary_key, status, version)`, `data_fields(workspace_id, object_key, key, type, required, enum, description, label, purposes, source_ref, status)`, `data_relations(workspace_id, from_object, to_object, from_field, to_field, cardinality, label)`, `model_versions(workspace_id, version, definition jsonb, diff jsonb, actor, at)`. Records for custom objects: one table `object_records(workspace_id, object_key, pk, data jsonb, source, updated_at, raw jsonb)` with a unique index on `(workspace_id, object_key, pk)` and GIN on `data` for audience conditions; promote hot fields to typed columns later. Stage 1 avoids per-object DDL on purpose (simple, safe, backup-friendly); the cost is slower filters, acceptable at prototype scale.
2. **Connector framework v2.** Extend the provider contract with `discover(creds)`, `read({stream, state, limit})` returning `{rows, nextState, done}`, per-stream `cursor`, `primaryKey`, `defaultMapping`, `rateLimit`. Existing `verify/sync/webhook` stay; `sync` becomes a thin wrapper over `read` + mapping. The `ctx` gains `writeRecords(object, rows, policy)` which applies mapping, validation (contract), upsert, quarantine and counts in one place, so connectors stop writing SQL.
3. **Mapping storage.** `source_mappings(workspace_id, connection_id, stream, target_object, mapping jsonb, transforms jsonb, version, status)` plus `source_state(connection_id, stream, state jsonb, updated_at)` for cursors.
4. **Sync runs.** `sync_runs(id, workspace_id, connection_id, stream, trigger, started_at, finished_at, status, counts jsonb, state_before jsonb, state_after jsonb, error)` replacing the single `jobs` row per sync; keep `jobs` for others. Run-level lock with a Postgres advisory lock so one run per source (Y3). Runs checkpoint every page so an interrupted run resumes (Y1).
5. **Quarantine.** Generalise `ingest_errors` with `object`, `stream`, `row jsonb`, `reasons jsonb`, and a replay endpoint; keep existing endpoints working.
6. **Contracts.** `contracts(workspace_id, subject, subject_kind, rules jsonb, enforcement, version)`; validator is a small pure module (types, required, enum, regex, range, unique) shared by CSV import, webhooks and `read`. Violations counted per rule per day in `contract_stats` for the Quality tab.
7. **Identity.** `identity_rules(workspace_id, rules jsonb, version)`; `upsertProfile` becomes rule-driven (priority list, uniqueness, shared-identifier detection); keep `identity_links` and split. `identity_candidates` queue for fuzzy matches.
8. **Governance.** Label and purpose live on `data_fields`; a `fieldAccess(role, label)` helper masks values in API responses and snapshot builders (replaces the hard-coded "non-sensitive subset" in `GET /api/snapshot`); extend the existing audit and retention code.
9. **Destinations.** `destinations(id, workspace_id, kind, config, secret_enc, purpose, mapping jsonb, schedule, status)`, `destination_runs`, `destination_state(destination_id, membership snapshot or hash set)` for diffing added/removed. Start with webhook and file; the existing `webhook_endpoints` and delivery retry loop are the template.
10. **Scheduler and workers.** Stage 1: keep the in-process loop but convert it to a claim-based queue over `sync_runs` (`SELECT ... FOR UPDATE SKIP LOCKED`), safe for more than one instance. Stage 3: a Render background worker service (same repo, `node src/worker.js`) for warehouse reads and larger backfills so web requests never carry them ([Render background workers](https://render.com/docs/background-workers), unverified here; check plan and cost). Postgres is the queue; no Redis required until volume demands.
11. **Security.** Warehouse credentials encrypted as now; required read-only roles; outbound host allow-list per connection; private-key fields (Snowflake) handled as multi-line secrets; statement timeout and row caps on every read; query validation for SQL sources; never log row payloads; per-workspace limits on rows per run and per day.

### 11.2 API sketch (all under `/api`, ws implied by token)

- Model: `GET/PUT /api/model` (definition + draft), `POST /api/model/dry-run`, `POST /api/model/publish`, `GET /api/model/versions`, `GET /api/model/impact?target=`.
- Sources: `GET /api/sources` (connections with status and next run), `POST /api/connections/:id/discover`, `POST /api/connections/:id/test` (extended: sample rows and counts), `GET/PUT /api/connections/:id/mapping`, `POST /api/connections/:id/run`, `GET /api/connections/:id/runs`, `POST /api/connections/:id/reset`.
- Files: `POST /api/imports/infer` (upload sample, returns types and proposed mapping), `POST /api/imports/preview`, `POST /api/imports` (run with rejects returned).
- Quality: `GET/PUT /api/contracts`, `POST /api/contracts/generate?source=&window=`, `GET /api/quality/summary`, `GET /api/quarantine`, `POST /api/quarantine/:id/replay`.
- Identity: `GET/PUT /api/identity/rules`, `GET /api/identity/queue`, existing merge/split.
- Governance: `PUT /api/fields/:object/:field/label`, `GET /api/governance/summary`.
- Destinations: `GET/POST/PATCH /api/destinations`, `POST /api/destinations/:id/preview`, `POST /api/destinations/:id/test-row`, `POST /api/destinations/:id/run`, `GET /api/destinations/:id/runs`.
- Snapshot additions: `model` block and custom-object fields on profiles and, later, object counts per person.

### 11.3 Stages

Estimates assume one engineer-equivalent working with agents; counted in focused working weeks, rough. Each stage ends demoable on the real workspace and the sample, with the checks in CLAUDE.md passing (`node tools/smoke.js 500`, `node tools/missions-test.js`, `node tools/agent-eval/run.js`, e2e).

**Stage 0 (about 1 week). The surface and the read-only truth.**
Add the Data rail item and the seven-tab shell with Overview, a read-only Model (objects from the fixed model, fields from `/api/schema`, fill rates), Sources (existing connections with status words, last run, freshness from `/api/summary`), redirects from Settings → Connections and Data. Steward gains source-status and volume-anomaly duties from existing data (`jobs`, `events`). No migration except none. Delivers requirements M1, S1 (partly), Q3 (volume and freshness from existing data), L1 (partial: metric lineage). Proves the IA and the ten-second test before building systems (rule 2).

**Stage 1 (about 3 to 4 weeks). Model, mapping, runs, quality at the door.**
Migration 008: model store, `object_records`, `source_mappings`, `source_state`, `sync_runs`, quarantine columns, `contracts`, field labels. Contract validator module. Connector contract v2 with `ctx.writeRecords`; port Shopify first (orders, customers, products as an object), then GA4; keep Resend, SendGrid, Twilio on the old path. CSV import gets the infer, map, preview, rejects flow (S4). Model editor for custom objects with draft, diff, dry run and publish (M2 to M5, M7). Data Architect agent v1 (rules brain: types, mapping from CSV and Shopify, label suggestions, contract generation) with Steward duties extended. Sensitivity labels with Unreviewed default enforced in audience builder and agent prompts (G1, G3). Run history and Overview verdicts (Y1, Y3, Q2, Q3, Q4). Accept: requirements marked MUST in 7.1 to 7.4, 7.6, 7.8 (G1, G3, G4 dry run), A1, A2.

**Stage 2 (about 3 weeks). Identity, lineage, destinations out.**
Rule-driven `upsertProfile`, identity rules page, merge policy, merge queue (I1 to I5). Impact analysis and used-by across audiences, journeys, metrics (L1, L2), field-level provenance on the person page (L3). Destinations: webhook and CSV with purpose and consent filter, preview with eligibility funnel, test row, run log with rejects, diff-based syncs (D1 to D3). Computed traits through `MC.dict` (M6). Claude-first Architect: natural-language modelling and lineage explanations (A3, A4, L4). Governance: purposes, role masking, per-field retention (G2, G4, G5, G6).

**Stage 3 (about 4 to 6 weeks, optional by demand). Warehouses and more sources.**
Background worker on Render; Postgres source (also the test vehicle), then BigQuery and Snowflake (S6), S3/GCS file drop, SDK/webhook ingestion with tracking plans and enforcement dial (S7, Q1, Q2 at full strength), backfill progress and recovery actions (Y2, Y5, Y6), reconciliation (Q6), real destinations (ad platform customer match, CRM) one at a time (D4, D5). Databricks last (unverified auth specifics; budget extra). Free-plan sleep and memory limits make this stage dependent on a paid instance.

**Explicitly not now:** a visual ETL canvas, arbitrary user code in transforms, real-time streaming at scale, a built-in warehouse, cross-workspace identity graphs, B2B account hierarchies beyond a simple Account object, reverse-ETL to dozens of SaaS destinations. Each would add navigation and admin weight that cuts against the thesis.

### 11.4 Risks and mitigations

- **JSONB records scale and filter speed.** Mitigation: per-object row caps, GIN indexes, promote fields to columns when an audience uses them; revisit with real load.
- **Free-plan sleep** breaks schedules. Mitigation: show "waking" state; schedule catch-up on boot; recommend a paid instance before Stage 3.
- **Model changes break live journeys.** Mitigation: L2 impact gate, drafts, Undo, review gates.
- **Agent overreach on PII.** Mitigation: Unreviewed default, G3 prompt capture test, authority limits.
- **Deterministic replay.** Mitigation: only definitions in the action log; captured evidence for dry runs; digest check in `tools/smoke.js` extended to the model block (identical across two runs).
- **Credential risk for warehouses.** Mitigation: read-only roles, encrypted at rest, scope text, allow-listed hosts, row and time caps.
- **Scope creep toward a generic ETL tool.** Mitigation: every feature must serve an audience, a journey or a metric; the Stage 3 "not now" list.

## 12. Decisions needed from the user

1. Add Data as a rail item (recommended) or keep it inside Settings? (section 8.1)
2. One new agent (Data Architect) alongside a refocused Steward (recommended), or expand the Steward only?
3. Is Stage 0 first (the surface on real state, per rule 2) before any migration? Recommended: yes.
4. Which custom objects matter first for the sample and the demo: Products/catalogue, Returns, Subscriptions, Stores, Loyalty?
5. Are warehouse sources (Stage 3) a launch need or a later promise? They require a paid Render instance and a worker.

## 13. Sources

Read in this session: [Hightouch concepts](https://docs.hightouch.com/getting-started/concepts), [Hightouch audience schema](https://docs.hightouch.com/customer-studio/schema), [Hightouch syncs](https://docs.hightouch.com/syncs/overview), [Braze Cloud Data Ingestion](https://www.braze.com/docs/user_guide/data/cloud_ingestion/), [Braze catalogs](https://www.braze.com/docs/user_guide/personalization_and_dynamic_content/catalogs/), [Segment tracking plan](https://www.twilio.com/docs/segment/protocols/tracking-plan/), [Segment identity resolution](https://www.twilio.com/docs/segment/unify/identity-resolution/), [Segment Reverse ETL](https://www.twilio.com/docs/segment/connections/reverse-etl/), [RudderStack tracking plans](https://www.rudderstack.com/docs/data-governance/tracking-plans/), [Fivetran connectors](https://fivetran.com/docs/getting-started/fivetran-dashboard/connectors), [Airbyte concepts](https://docs.airbyte.com/platform/using-airbyte/core-concepts/), [Airbyte sync modes](https://docs.airbyte.com/platform/using-airbyte/core-concepts/sync-modes/), [dbt MetricFlow](https://docs.getdbt.com/docs/build/about-metricflow), [HubSpot custom objects](https://developers.hubspot.com/docs/api/crm/crm-custom-objects), [Snowflake key-pair auth](https://docs.snowflake.com/en/user-guide/key-pair-auth).
Seen through search summaries only (verify before quoting): [Segment schema controls](https://www.twilio.com/docs/segment/protocols/enforce/schema-configuration), [Salesforce Data 360 architecture](https://developer.salesforce.com/docs/data/data-cloud-dev/guide/dc-architecture.html), [Salesforce object model](https://developer.salesforce.com/docs/data/data-cloud-dev/guide/dc-object-model.html), [Census entities](https://getcensus.com/blog/census-entities-make-your-most-important-data-available-for-everyone), [Census audience syncs](https://docs.getcensus.com/syncs/audience-syncs), [Klaviyo custom objects API](https://developers.klaviyo.com/en/reference/custom_objects_api_overview), [HubSpot CRM limits](https://knowledge.hubspot.com/data-management/track-crm-data-limits).
Internal: `CLAUDE.md`, `docs/PRODUCT.md`, `docs/AGENTS-V2.md`, `docs/BACKEND.md`, `docs/research/lifecycle-audiences.md`, and the code files named in section 5.
