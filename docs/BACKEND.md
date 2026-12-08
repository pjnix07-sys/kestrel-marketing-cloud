# Backend (Phase 2 foundation; binding)

Why: the user chose real connections (docs/GAPS-PLAN.md, Decisions). The static app stays on GitHub Pages; the sample
workspace stays the deterministic in-browser world (demo, tests, replay). A **real workspace** talks to this backend.

## Shape
- `server/` in this repo: Node 22, Fastify 5, `pg` (Postgres 16). No build step; plain CommonJS. `server/package.json`
  with `start` = `node src/index.js`, `test` = `node test/run.js`.
- Render: the existing web service `kestrel-marketing-cloud` (srv-dc5dek0u01pc738c1gt0, free plan, autodeploy from
  `main`) is re-pointed to `rootDir: server`, build `npm ci`, start `npm start`, health check `/health`. A Render
  Postgres (free) provides `DATABASE_URL`. Server secrets (`SECRET_KEY` for credential encryption) are generated on
  Render, never in the repo, chat or the cloud environment.
- URL: https://kestrel-marketing-cloud.onrender.com (free plan sleeps; the app shows "Waking the backend…" up to 60 s).
  The frontend reads the base URL from `MC.config.apiBase` (js/config.js).

## Security model (prototype, single owner per workspace, no shared org)
- `POST /api/workspaces` creates a workspace and returns an **owner token** once (random 32 bytes, stored hashed).
  The browser keeps it (localStorage, per workspace). Every `/api/*` call sends `Authorization: Bearer <token>`.
- Integration credentials are posted by the user's browser to the backend from Settings → Connections, encrypted at
  rest with AES-256-GCM (`SECRET_KEY`), never returned to the browser (only masked hints), never logged.
- CORS: only `https://pjnix07-sys.github.io` and `http://localhost:*`.
- Webhooks are verified per provider (Shopify HMAC, Twilio signature, Resend/SendGrid signing where available).
- Every write is appended to `audit_log` (workspace, actor, action, target, at, summary). Rate limit per token.

## Data model (migrations in `server/migrations/*.sql`, applied at boot, idempotent)
workspaces(id, name, created_at, settings jsonb) · tokens(workspace_id, hash, role, created_at, last_used_at) ·
connections(id, workspace_id, provider, status, config jsonb, secret_enc bytea, hint, last_sync_at, last_error) ·
profiles(id, workspace_id, external_ids jsonb, email, phone, attrs jsonb, consent jsonb, created_at, updated_at) ·
events(id, workspace_id, profile_id, type, at, props jsonb, source) · orders(id, workspace_id, profile_id, total, at,
items jsonb, source, external_id) · consent_log(workspace_id, profile_id, channel, status, source, at, proof jsonb) ·
suppressions(workspace_id, channel, address, reason, at) · actions(workspace_id, seq, type, payload, at, actor) · send_events · send_batches · sends(id, workspace_id, channel, profile_id, message_ref,
status, provider_id, at, meta jsonb) · audit_log(...) · jobs(id, workspace_id, kind, run_at, status, result jsonb).

## API (JSON; all under /api; `:ws` implied by token)
- `GET /health` · `POST /api/workspaces` · `GET/PATCH /api/workspace` (name, timezone, currency, locale, fiscal year).
- Connections: `GET /api/connections` · `POST /api/connections/:provider` (credentials + config; verifies live, stores
  encrypted) · `POST /api/connections/:id/test` · `POST /api/connections/:id/sync` · `DELETE /api/connections/:id`.
- Data: `GET /api/profiles?q&limit&cursor` · `POST /api/profiles/import` (CSV rows from the browser) ·
  `GET /api/events?type&since` · `POST /api/events` (server-side track) · `GET /api/orders` · `GET /api/summary`
  (counts, revenue by day, freshness per source) · `GET /api/schema` (event types and attributes seen, with counts).
- Compliance: `GET/POST /api/consent` · `GET/POST/DELETE /api/suppressions` · `POST /api/dsar` (export/erase a profile).
- Sending: `POST /api/send/test` (email via Resend or SendGrid, SMS via Twilio) · `GET /api/sending/domains` (from the
  email provider: SPF/DKIM status).
- Go live (agents-live-send round): `POST /api/sending/domains/check` (needs the `send` permission; nothing is sent) asks each
  connected email provider to verify its sending domains again (Resend `POST /domains/:id/verify`, SendGrid `POST
  /whitelabel/domains/:id/validate`), reads them back, and looks up each domain's DMARC record in DNS. Returns
  `{providers: [{provider, domains: [{id, name, verified, records: [{record, type, name, value, status}]}], error?}], dmarc: [{domain,
  status: verified|missing|unknown, found, policy?, suggested: {type, name, host, value} | null}]}`. The suggested record is a
  monitoring DMARC (`p=none`, reports to `dmarc@<domain>`). Audited as `send.domains.check`. Connectors may implement
  `verifyDomain(creds, id)`. The browser also uses `POST /api/send/test` (one call per seed address, test mode only), `PATCH
  /api/workspace` (`seedList`, `sendMode`) and `GET /api/outcomes` `sendUpdates` (`delivered, opened, clicked, bounced,
  complained`), which the client turns into per-send counts (world.golive, js/core/golive.js). A send whose bounces pass 2% or whose
  complaints pass 0.1% is paused client-side by the steward (`send/hold`, logged, undoable): the outbox flusher then stops posting its
  remaining batches (earlier batches replay idempotently by `batchId` when it is resumed).
- **Real workspace (Phase 3; migration 003)**. Settings via `PATCH /api/workspace` `{settings:{sendMode, seedList}}`:
  `sendMode` is `test` (default) or `live`; `seedList` is up to 25 emails or phone numbers (normalised, de-duplicated).
  Switching to `live` needs an owner token and at least one connected email or SMS sender (409 otherwise) and is audited
  (`send.mode`, `send.seedlist`).
  - `GET /api/snapshot?limit&cursor` builds the in-browser world. Columnar, paged by profile id (default 5000 per page, max
    20000, hard cap 50000 profiles; follow `page.nextCursor`). Every page: `profiles` {id, emailHash (sha256 of
    `workspaceId:email`), emailMasked, phoneMasked, name, region, createdAt, consent.{email,sms} and unsub.{email,sms}
    as 0/1, attrs (non-sensitive subset)}, `orders` {count, spend, aov, firstDay, lastDay, topCategory}, `events`
    {windowDays:60, types, counts[type][i]}. First page only: `workspace` {id, name, timezone, currency, locale, brand,
    sendMode, seedCount}, `senders` (channels with a connected provider), `dailyRevenue` (60 days), `products`,
    `categories`, `outcomesCursor`, `asOf`. Raw emails and phones are never included; address people by profile id.
  - `GET /api/actions?since=&limit=` -> `{items:[{seq,type,payload,at}], seq, more}`; `POST /api/actions`
    `{fromSeq, actions:[{seq,type,payload,at}]}` (max 500) appends to the workspace's action log. Seq is per workspace,
    gap-free: the first action must be `current+1` and the rest consecutive; `fromSeq` is the client's last known seq (or
    the first seq it sends). Anything else is `409 {error, seq, expected}` so the client reloads and replays. Writers are
    serialised, so two racing posts of the same seq yield one 200 and one 409.
  - `POST /api/send` `{channel: email|sms, messageRef, recipients:[profileId], content:{subject?, body, html?}, batchId?}`.
    Server resolves addresses and drops unknown, no-address, unsubscribed, suppressed and no-consent profiles. In test mode
    it ignores the people and sends once per seed-list address of that channel (subject prefixed `[Test]`), and the reply
    says so (`substituted:true`, `seedRecipients`, `note`); with no seed address nothing is sent. Live mode sends to each
    eligible person through the connected provider (`send`, defaulting to `sendTest`), 8 at a time. Caps per call: 500
    recipients in test, 5000 live (413), 30 calls a minute. Reply: `{mode, substituted, counts:{requested, unknown,
    noAddress, unsubscribed, suppressed, noConsent, eligible, sent, failed}, dropped:{...profile ids}, failedIds, note}`;
    no addresses. Sends rows are written (seed sends have no profile id). A repeated `batchId` returns the first result
    (`replayed:true`) and never sends twice.
  - `GET /api/outcomes?since=cursor` -> `{cursor, orders:[{id,profileId,total,at,items}], events:[{profileId,type,at}],
    sendUpdates:[{sendId,profileId,messageRef,channel,status,at}], more}`. Omit `since` to get a cursor at "now" (the
    snapshot also carries one). Cursors are ingestion sequences, so backdated orders still arrive; follow `more`.
    Send statuses (delivered, opened, clicked, bounced, complained, failed) come from Resend, SendGrid and Twilio webhooks
    and only move forward (bounce, complaint and failure are final).
- Audit: `GET /api/audit?limit&cursor`.
- Webhooks (public, verified): `/hooks/shopify/:ws`, `/hooks/twilio/:ws` (STOP/HELP → suppression + consent log),
  `/hooks/email/:provider/:ws` (bounce/complaint → suppression).

## Connectors (first set; each: verify, sync, webhooks, test)
| Provider | Credentials the user enters in Connections | Brings in |
|---|---|---|
| Shopify (dev store) | shop domain + Admin API access token (custom app) | customers, orders, products; webhooks orders/create, checkouts/create, customers/create |
| Email: Resend or SendGrid | API key | test sends, domains and DNS status, bounces/complaints |
| SMS: Twilio | Account SID + Auth Token (test credentials work) | test SMS, STOP/HELP keywords |
| GA4 | property id + service-account JSON (Data API) | sessions, page views, conversions by day/source |
| JSON feed over HTTPS (P9-E) | feed address (encrypted, may carry a token), optional header name and API key, where the list is, key and cursor fields | one stream `records` read by cursor; `POST /api/connections/:id/discover` learns fields, key and cursor and stores them (`source_schema`); reads use the SSRF-safe fetch (public http(s) only, resolved IP connected to, key dropped on cross-host redirect) |
| Ad platforms (Meta, Google Ads) | OAuth; listed as "coming next" in Connections with what they will bring | spend by campaign/day (later) |

## Frontend (Phase 2 surfaces)
- **Settings** (own rail icon, `#settings`): Workspace · Connections · Data (events, attributes, profiles import) ·
  People and access (tokens/roles, audit log) · Compliance and sending (consent, suppressions, preference topics,
  domains, DSAR) · Measurement · Usage (Claude calls per goal/agent, contacts, sends) · Notifications. The sample
  workspace shows every section working on sample data, clearly labelled sample; a real workspace shows live data.
- **Workspace switcher** in Settings → Workspace: "Sample: Fernway Outfitters" or "Your workspace" (create, by
  interview: name, website URL → the backend fetches the page and agents propose brand name, colours, voice summary
  and catalogue categories; customer CSV upload; then connections).
- In a real workspace the engine runs in live mode: no synthetic customers or orders; profiles, orders and events come
  from `/api`; sends go through `/api/send`; agents and missions work on that data with the same catalog actions.
  (Full live-mode parity grows over Phases 3–6; Phase 2 delivers data in, consent, suppressions and test sends.)

## Tests
`server/test/run.js` against a throwaway local Postgres (pg_ctl in /usr/lib/postgresql/16/bin): workspace + token
auth, encryption round trip and no secret ever returned, CORS, each connector's verify/sync/webhook against recorded
fixtures (no live calls in tests), CSV import, consent/suppression from webhooks, audit entries.
