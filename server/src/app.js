'use strict';
const Fastify = require('fastify');
const cors = require('@fastify/cors');
const rateLimit = require('@fastify/rate-limit');
const qs = require('querystring');
const crypto = require('crypto');
const { migrate } = require('./db');
const C = require('./crypto');
const { makeCtx, normEmail, normPhone, uuid, CH_FIELD } = require('./ctx');
const connectors = require('./connectors');
const site = require('./site');
const real = require('./realworld');
const DP = require('./devplatform');   // Phase 7 lane N3: API keys and outbound webhooks

const ORIGIN_OK = o => o === 'https://pjnix07-sys.github.io' || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
const SETTINGS_KEYS = ['timezone', 'currency', 'locale', 'fiscal_year_start'];

const ROLES = ['owner', 'editor', 'viewer'];
const ATTR_MODELS = ['last_click', 'first_click', 'linear', 'time_decay', 'position_based', 'data_driven'];

// Validate the structured workspace settings; returns the patch to merge, throws 400 with a plain message.
function validateSettings(cur, b, err) {
  const out = {}, bad = m => err(400, m);
  if (b === null || typeof b !== 'object' || Array.isArray(b)) throw bad('settings must be an object');
  const known = ['timezone', 'currency', 'locale', 'fiscalYearStart', 'attribution', 'holdoutPct', 'notifications', 'preferenceTopics', 'legalFooter', 'postalAddress', 'brand', 'sendMode', 'seedList'];
  for (const k of Object.keys(b)) if (!known.includes(k)) throw bad('Unknown setting: ' + k);
  if (b.timezone !== undefined) {
    try { new Intl.DateTimeFormat('en', { timeZone: String(b.timezone) }); } catch (e) { throw bad('timezone is not a valid time zone'); }
    out.timezone = String(b.timezone);
  }
  if (b.currency !== undefined) { if (!/^[A-Za-z]{3}$/.test(String(b.currency))) throw bad('currency must be a 3-letter code'); out.currency = String(b.currency).toUpperCase(); }
  if (b.locale !== undefined) {
    try { out.locale = Intl.getCanonicalLocales(String(b.locale))[0]; } catch (e) { throw bad('locale is not valid'); }
    if (!out.locale) throw bad('locale is not valid');
  }
  if (b.fiscalYearStart !== undefined) {
    const f = b.fiscalYearStart;
    if (Number.isInteger(f) && f >= 1 && f <= 12) out.fiscalYearStart = f;
    else if (typeof f === 'string' && /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(f)) out.fiscalYearStart = f;
    else throw bad('fiscalYearStart must be a month (1-12) or MM-DD');
  }
  if (b.attribution !== undefined) {
    const a = b.attribution; if (!a || typeof a !== 'object' || Array.isArray(a)) throw bad('attribution must be an object');
    const o = Object.assign({}, cur.attribution || {});
    if (a.model !== undefined) { if (!ATTR_MODELS.includes(a.model)) throw bad('attribution.model must be one of ' + ATTR_MODELS.join(', ')); o.model = a.model; }
    if (a.windowDays !== undefined) { if (!Number.isInteger(a.windowDays) || a.windowDays < 1 || a.windowDays > 365) throw bad('attribution.windowDays must be a whole number from 1 to 365'); o.windowDays = a.windowDays; }
    out.attribution = o;
  }
  if (b.holdoutPct !== undefined) { const h = b.holdoutPct; if (typeof h !== 'number' || !isFinite(h) || h < 0 || h > 50) throw bad('holdoutPct must be a number from 0 to 50'); out.holdoutPct = h; }
  if (b.notifications !== undefined) {
    const n = b.notifications; if (!n || typeof n !== 'object' || Array.isArray(n)) throw bad('notifications must be an object');
    const o = Object.assign({}, cur.notifications || {});
    if (n.email !== undefined) {
      if (n.email === null || n.email === '') o.email = '';
      else if (typeof n.email === 'string' && n.email.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(n.email)) o.email = n.email.trim();
      else throw bad('notifications.email must be an email address');
    }
    if (n.digest !== undefined) { if (!['off', 'daily', 'weekly'].includes(n.digest)) throw bad('notifications.digest must be off, daily or weekly'); o.digest = n.digest; }
    out.notifications = o;
  }
  if (b.brand !== undefined) {
    const br = b.brand;
    if (!br || typeof br !== 'object' || Array.isArray(br) || JSON.stringify(br).length > 8000) throw bad('brand must be an object under 8 KB');
    const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : undefined);
    out.brand = { brandName: str(br.brandName, 120), voice: str(br.voice, 2000),
      colors: Array.isArray(br.colors) ? br.colors.filter(c => /^#[0-9a-f]{3,8}$/i.test(c)).slice(0, 8) : [],
      categories: Array.isArray(br.categories) ? br.categories.filter(c => typeof c === 'string').map(c => c.slice(0, 60)).slice(0, 20) : [] };
  }
  Object.assign(out, real.validateSend(b, err));
  if (b.siteHost !== undefined) {
    const h = b.siteHost && typeof b.siteHost === 'object' ? b.siteHost.host : b.siteHost;
    if (h !== null && (typeof h !== 'string' || !/^[a-z0-9.-]{3,253}$/i.test(h) || h.indexOf('.') < 0)) throw bad('siteHost must be a domain like shop.example.com');
    out.siteHost = h ? { host: h.toLowerCase() } : null;
  }
  ['legalFooter', 'postalAddress'].forEach(k => {
    if (b[k] === undefined) return;
    if (typeof b[k] !== 'string' || b[k].length > 1000) throw bad(k + ' must be text of at most 1000 characters');
    out[k] = b[k].trim();
  });
  if (b.preferenceTopics !== undefined) {
    const t = b.preferenceTopics; if (!Array.isArray(t) || t.length > 20) throw bad('preferenceTopics must be a list of up to 20 topics');
    const ids = new Set();
    out.preferenceTopics = t.map(x => {
      if (!x || typeof x !== 'object') throw bad('Each topic needs an id and a label');
      const id = String(x.id || '').trim(), label = String(x.label || '').trim();
      if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(id)) throw bad('Topic ids use lowercase letters, numbers, - and _ (up to 40)');
      if (ids.has(id)) throw bad('Duplicate topic id: ' + id); ids.add(id);
      if (!label || label.length > 80) throw bad('Each topic needs a label of up to 80 characters');
      const description = x.description === undefined || x.description === null ? '' : String(x.description);
      if (description.length > 300) throw bad('Topic descriptions are limited to 300 characters');
      return { id, label, description, default: !!x.default };
    });
  }
  return out;
}

async function buildApp({ pool, secretKey, production = false, logger = false, siteOpts = null, webhookFetch = null, resolveTxt = null } = {}) {
  const key = C.loadKey(secretKey, production);
  const box = key ? C.make(key) : null;
  const app = Fastify({ logger: logger ? { level: 'info', redact: ['req.headers.authorization'] } : false, bodyLimit: 10 * 1024 * 1024, trustProxy: true });
  await migrate(pool);

  await app.register(cors, {
    origin: (o, cb) => cb(null, !o || ORIGIN_OK(o)),
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'], allowedHeaders: ['Authorization', 'Content-Type'], maxAge: 600
  });
  await app.register(rateLimit, {
    global: true, max: 300, timeWindow: '1 minute',
    keyGenerator: r => { const a = r.headers.authorization; return a ? 't:' + C.sha256(a) : 'ip:' + r.ip; }
  });

  // Keep raw bodies for webhook signature checks; parse JSON and urlencoded ourselves.
  const parser = (kind) => (req, body, done) => {
    req.rawBody = body;
    if (!body) return done(null, {});
    try { done(null, kind === 'json' ? JSON.parse(body) : qs.parse(body)); } catch (e) { e.statusCode = 400; done(e); }
  };
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, parser('json'));
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, parser('form'));

  app.get('/health', async () => ({ ok: true }));

  const dp = DP.create({ pool, box, production, fetchImpl: webhookFetch });
  app.decorate('webhooks', dp);
  const audit = async (ws, actor, action, target, summary) => {
    await pool.query('INSERT INTO audit_log(workspace_id,actor,action,target,summary) VALUES($1,$2,$3,$4,$5)', [ws, actor, action, target || null, summary || null]);
    // Outbound webhooks: every audit entry is an event, and the well-known ones also go out under their own name. Webhook and key changes don't loop.
    if (ws && box && !/^(webhook|key)\./.test(action)) {
      const data = { action, target: target || null, summary: summary || null, actor: actor || null };
      const named = DP.actionToEvent(action);
      if (named) dp.emit(ws, named, data);
      dp.emit(ws, 'audit.entry', data);
    }
  };

  const needKey = () => { if (!box) { const e = new Error('Server has no SECRET_KEY configured'); e.statusCode = 503; throw e; } };
  const pub = r => ({ id: r.id, provider: r.provider, status: r.status, hint: r.hint, last_sync_at: r.last_sync_at, last_error: r.last_error });
  const providerOr404 = id => { const p = connectors.get(id); if (!p || (production && id === 'demo')) { const e = new Error('Unknown provider'); e.statusCode = 404; throw e; } return p; };
  const err = (code, msg) => { const e = new Error(msg); e.statusCode = code; return e; };
  const adm = require('./admin').create({ pool, box, connectors, err });   /* P7B-W6: admin, customer view, connections and data */
  app.decorate('admin', adm);
  const shortErr = e => String((e && e.message) || e).slice(0, 300);

  // ---- public: workspace creation, webhooks
  app.post('/api/workspaces', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (req, reply) => {
    const name = String((req.body && req.body.name) || '').trim().slice(0, 120);
    if (!name) throw err(400, 'name is required');
    const id = uuid(), token = C.newToken();
    await pool.query('INSERT INTO workspaces(id,name) VALUES($1,$2)', [id, name]);
    await pool.query('INSERT INTO tokens(workspace_id,hash,role) VALUES($1,$2,$3)', [id, C.sha256(token), 'owner']);
    await audit(id, 'system', 'workspace.create', id, 'Workspace created: ' + name);
    reply.code(201);
    return { workspace: { id, name }, token, role: 'owner', note: 'Store this token now; it is not shown again.' };
  });

  async function hook(req, reply) {
    const { provider, ws } = req.params;
    const p = connectors.get(provider);
    if (!p || !/^[0-9a-f-]{36}$/.test(ws)) return reply.code(404).send({ error: 'not found' });
    const { rows } = await pool.query('SELECT * FROM connections WHERE workspace_id=$1 AND provider=$2', [ws, provider]);
    const c = rows[0];
    if (!c || c.status === 'disconnected') return reply.code(404).send({ error: 'not found' });
    const creds = c.secret_enc && box ? box.decrypt(c.secret_enc) : {};
    let ok = false;
    try { ok = !!(await p.verifyWebhook(req, creds, c.config || {})); } catch (e) { ok = false; }
    if (!ok) { adm.recordHook(ws, provider, req, false, 401); return reply.code(401).send({ error: 'bad signature' }); }   /* P7B-W6 */
    const ctx = makeCtx(pool, ws, { logger: req.log });
    adm.recordHook(ws, provider, req, true, 200);   /* P7B-W6: webhook inspector */
    const r = await p.webhook(ctx, req, creds, c.config || {});
    await audit(ws, 'webhook:' + provider, 'webhook.receive', c.id, 'Webhook from ' + provider);
    if (r && r.headers) Object.keys(r.headers).forEach(k => reply.header(k, r.headers[k]));
    return reply.code((r && r.status) || 200).send((r && r.body) || { ok: true });
  }
  app.post('/hooks/email/:provider/:ws', hook);
  app.post('/hooks/:provider/:ws', hook);

  // ---- public landing pages (Phase 4 lane C): no token; GET /p/:ws/:slug renders a published page with a strict CSP
  require('./pages').mount(app, { pool });
  const sites = require('./sites').create({ pool });   /* P8-E: public sites at /s/:ws/:slug (owner stats in the token scope below) */
  sites.mountPublic(app);
  // ---- one-click unsubscribe and the preference page (Phase 7 lane N5, RFC 8058): public, signed links, see server/src/unsub.js
  require('./unsub').mount(app, { pool, key });
  // ---- forms (P8-C): the public form page, its script, the embed loader and the one public write (POST /f/:ws/:slug/submit); owner API mounted below
  const forms = require('./forms').create({ pool, key, box, connectors, credsOf: c => (c.secret_enc && box ? box.decrypt(c.secret_enc) : {}), dp, production });
  app.decorate('forms', forms);
  forms.mountPublic(app);
  // ---- image assets (Phase 5 lane I): public GET /a/:ws/:id (see server/src/assets.js); uploads are in the token scope below
  require('./assets').mountPublic(app, { pool });

  // ---- authenticated scope
  await app.register(async (api) => {
    api.addHook('preHandler', async (req) => {
      if (req.method === 'OPTIONS' || (req.method === 'POST' && req.routeOptions.url === '/api/workspaces')) return;
      const h = req.headers.authorization || '';
      const m = /^Bearer (\S+)$/.exec(h);
      if (!m) throw err(401, 'missing token');
      const hash = C.sha256(m[1]);
      if (m[1].startsWith('mck_')) {   // a scoped API key (Phase 7 N3): hashed lookup, live until revoked or its overlap ends, only the scopes it was given
        const k = await pool.query('UPDATE api_keys SET last_used_at=now() WHERE hash=$1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now()) RETURNING id, workspace_id, scopes, prefix', [hash]);
        if (!k.rows[0]) throw err(401, 'invalid token');
        const need = DP.scopeFor(req.method, req.routeOptions.url);
        if (!need) throw err(403, 'API keys can\u2019t do this. It needs a person\u2019s token.');
        if (!k.rows[0].scopes.includes(need)) throw err(403, 'This key doesn\u2019t have the ' + need + ' scope.');
        req.ws = k.rows[0].workspace_id; req.role = 'key'; req.keyId = k.rows[0].id; req.actor = 'key:' + k.rows[0].prefix;
        await adm.guard(req);   /* P7B-W6: IP allowlist */
        return;
      }
      const r = await pool.query('UPDATE tokens SET last_used_at=now() WHERE hash=$1 RETURNING id, workspace_id, role, custom_role_id', [hash]);
      if (!r.rows[0]) throw err(401, 'invalid token');
      req.ws = r.rows[0].workspace_id; req.role = r.rows[0].role; req.tokenId = r.rows[0].id; req.actor = 'token:' + hash.slice(0, 8);
      req.customRoleId = r.rows[0].custom_role_id || null;
      if (req.method !== 'GET' && req.role === 'viewer') throw err(403, 'read-only token');
      await adm.guard(req);   /* P7B-W6: IP allowlist and custom role permissions */
    });
    const A = (req, action, target, summary) => audit(req.ws, req.actor, action, target, summary);
    const ctxFor = req => makeCtx(pool, req.ws, { logger: req.log });

    api.get('/api/workspace', async (req) => {
      const r = await pool.query('SELECT id,name,created_at,settings FROM workspaces WHERE id=$1', [req.ws]);
      const w = r.rows[0]; w.settings = { ...w.settings, sendMode: w.settings.sendMode === 'live' ? 'live' : 'test', seedList: w.settings.seedList || [] };
      return { ...w, role: req.role };
    });
    api.patch('/api/workspace', async (req) => {
      const b = req.body || {}; const s = {};
      for (const k of SETTINGS_KEYS) if (b[k] !== undefined) s[k] = String(b[k]).slice(0, 80);
      if (b.settings !== undefined) {
        const cur = (await pool.query('SELECT settings FROM workspaces WHERE id=$1', [req.ws])).rows[0].settings || {};
        Object.assign(s, validateSettings(cur, b.settings, err));
      }
      const name = b.name !== undefined ? String(b.name).trim().slice(0, 120) : null;
      if (name === '') throw err(400, 'name cannot be empty');
      const prev = (await pool.query('SELECT settings FROM workspaces WHERE id=$1', [req.ws])).rows[0].settings || {};
      const wasLive = prev.sendMode === 'live';
      if (s.sendMode === 'live' && !wasLive) { // going live is an explicit, owner-only decision with a working sender
        if (req.role !== 'owner') throw err(403, 'Only an owner can switch to live sending');
        const conns = (await pool.query("SELECT provider FROM connections WHERE workspace_id=$1 AND status='connected'", [req.ws])).rows;
        if (!conns.some(c => { const p = connectors.get(c.provider); return p && p.channels && (p.send || p.sendTest); })) throw err(409, 'Connect an email or SMS sender before switching to live sending');
      }
      const r = await pool.query('UPDATE workspaces SET name=COALESCE($2,name), settings=settings||$3::jsonb WHERE id=$1 RETURNING id,name,created_at,settings', [req.ws, name, JSON.stringify(s)]);
      await A(req, 'workspace.update', req.ws, 'Updated ' + Object.keys({ ...(name ? { name } : {}), ...s }).join(', '));
      if (s.sendMode && (s.sendMode === 'live') !== wasLive) await A(req, 'send.mode', req.ws, s.sendMode === 'live' ? 'Switched to live sending' : 'Switched back to test sending');
      if (s.seedList) await A(req, 'send.seedlist', req.ws, 'Seed list set to ' + s.seedList.length + ' address' + (s.seedList.length === 1 ? '' : 'es'));
      const w = r.rows[0]; w.settings = { ...w.settings, sendMode: w.settings.sendMode === 'live' ? 'live' : 'test', seedList: w.settings.seedList || [] };
      return w;
    });

    // ---- people and access (owner only)
    const ownerOnly = req => { if (req.role !== 'owner') throw err(403, 'Only an owner can manage access'); };
    const tokPub = r => ({ id: r.id, label: r.label, role: r.role, created_at: r.created_at, last_used_at: r.last_used_at });
    api.get('/api/tokens', async (req) => {
      ownerOnly(req);
      return (await pool.query('SELECT id,label,role,created_at,last_used_at FROM tokens WHERE workspace_id=$1 ORDER BY created_at, id', [req.ws]))
        .rows.map(r => ({ ...tokPub(r), current: r.id === req.tokenId }));
    });
    api.post('/api/tokens', async (req, reply) => {
      ownerOnly(req);
      const b = req.body || {}; const label = String(b.label || '').trim().slice(0, 80);
      if (!label) throw err(400, 'label is required');
      if (!ROLES.includes(b.role)) throw err(400, 'role must be owner, editor or viewer');
      const n = (await pool.query('SELECT count(*)::int n FROM tokens WHERE workspace_id=$1', [req.ws])).rows[0].n;
      if (n >= 50) throw err(409, 'Too many tokens; remove some first');
      const token = C.newToken();
      const r = await pool.query('INSERT INTO tokens(workspace_id,hash,role,label) VALUES($1,$2,$3,$4) RETURNING id,label,role,created_at,last_used_at', [req.ws, C.sha256(token), b.role, label]);
      await A(req, 'token.create', r.rows[0].id, `Created ${b.role} token "${label}"`);
      reply.code(201);
      return { ...tokPub(r.rows[0]), token, note: 'Copy this token now; it is not shown again.' };
    });
    api.delete('/api/tokens/:id', async (req) => {
      ownerOnly(req);
      if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) throw err(404, 'token not found');
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        await c.query('SELECT 1 FROM workspaces WHERE id=$1 FOR UPDATE', [req.ws]); // serialise concurrent deletes
        const t = (await c.query('SELECT id,role,label FROM tokens WHERE workspace_id=$1 AND id=$2', [req.ws, req.params.id])).rows[0];
        if (!t) { await c.query('ROLLBACK'); throw err(404, 'token not found'); }
        if (t.role === 'owner') {
          const owners = (await c.query("SELECT count(*)::int n FROM tokens WHERE workspace_id=$1 AND role='owner'", [req.ws])).rows[0].n;
          if (owners <= 1) { await c.query('ROLLBACK'); throw err(409, 'You cannot remove the last owner token'); }
        }
        await c.query('DELETE FROM tokens WHERE workspace_id=$1 AND id=$2', [req.ws, t.id]);
        await c.query('COMMIT');
        await A(req, 'token.delete', t.id, `Removed ${t.role} token "${t.label || ''}"`);
        return { ok: true };
      } catch (e) { try { await c.query('ROLLBACK'); } catch (x) {} throw e; } finally { c.release(); }
    });

    // ---- site inspection (agents read a public website to propose brand setup)
    api.post('/api/site/inspect', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
      const url = String((req.body && req.body.url) || '').trim();
      if (!url) throw err(400, 'url is required');
      const out = await site.inspect(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : 'https://' + url, siteOpts || {});
      await A(req, 'site.inspect', null, 'Read ' + url.slice(0, 120));
      return out;
    });

    api.get('/api/usage', async (req) => {
      const w = req.ws;
      const one = async (q) => (await pool.query(q, [w])).rows;
      const [c] = await one(`SELECT (SELECT count(*)::int FROM profiles WHERE workspace_id=$1) profiles,(SELECT count(*)::int FROM events WHERE workspace_id=$1) events,(SELECT count(*)::int FROM orders WHERE workspace_id=$1) orders,(SELECT count(*)::int FROM connections WHERE workspace_id=$1) connections`);
      const sends = await one("SELECT channel, count(*)::int n FROM sends WHERE workspace_id=$1 AND at >= date_trunc('month', now()) GROUP BY channel ORDER BY channel");
      const by = {}; let total = 0; for (const s of sends) { by[s.channel] = s.n; total += s.n; }
      return { profiles: c.profiles, events: c.events, orders: c.orders, connections: c.connections, sends: { month: new Date().toISOString().slice(0, 7), total, by_channel: by } };
    });

    // ---- connections
    api.get('/api/providers', async () => connectors.all().filter(p => !(production && p.id === 'demo'))
      .map(p => ({ id: p.id, name: p.name, fields: p.fields, domains: !!p.domains, sendTest: !!p.sendTest, comingNext: !!p.comingNext })));
    api.get('/api/connections', async (req) =>
      (await pool.query('SELECT id,provider,status,hint,last_sync_at,last_error FROM connections WHERE workspace_id=$1 ORDER BY provider', [req.ws])).rows);
    api.post('/api/connections/:provider', async (req) => {
      needKey();
      const p = providerOr404(req.params.provider);
      const b = req.body || {}; const creds = b.credentials || {};
      // Server-known config the providers need: where their webhooks land (Shopify registers them; Twilio signs the full URL).
      const base = (process.env.PUBLIC_URL || ('https://' + (req.headers['x-forwarded-host'] || req.headers.host))).replace(/\/$/, '');
      const hookPath = (p.id === 'resend' || p.id === 'sendgrid') ? '/hooks/email/' + p.id + '/' : '/hooks/' + p.id + '/';
      const config = Object.assign({}, b.config || {}, { workspaceId: req.ws, publicBase: base, publicUrl: base + hookPath + req.ws });
      let v;
      try { v = await p.verify(creds, config); } catch (e) { v = { ok: false, error: shortErr(e) }; }
      const status = v.ok ? 'connected' : 'error';
      const enc = box.encrypt(creds);
      const r = await pool.query(`INSERT INTO connections(id,workspace_id,provider,status,config,secret_enc,hint,last_error) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT (workspace_id,provider) DO UPDATE SET status=EXCLUDED.status, config=EXCLUDED.config, secret_enc=EXCLUDED.secret_enc, hint=EXCLUDED.hint, last_error=EXCLUDED.last_error
        RETURNING id,provider,status,hint,last_sync_at,last_error`,
        [uuid(), req.ws, p.id, status, JSON.stringify(v.ok ? (v.config || config) : config), enc, v.ok ? (v.hint || null) : null, v.ok ? null : (v.error || 'Verification failed')]);
      await A(req, 'connection.save', r.rows[0].id, p.id + ' ' + status);
      return r.rows[0];
    });
    const loadConn = async (req) => {
      const r = await pool.query('SELECT * FROM connections WHERE workspace_id=$1 AND id=$2', [req.ws, req.params.id]);
      if (!r.rows[0]) throw err(404, 'connection not found');
      return r.rows[0];
    };
    const credsOf = c => (c.secret_enc ? box.decrypt(c.secret_enc) : {});
    api.post('/api/connections/:id/test', async (req) => {
      needKey(); const c = await loadConn(req); const p = providerOr404(c.provider);
      let v; try { v = await p.verify(credsOf(c), c.config || {}); } catch (e) { v = { ok: false, error: shortErr(e) }; }
      const r = await pool.query('UPDATE connections SET status=$3, last_error=$4, hint=COALESCE($5,hint), config=COALESCE($6::jsonb,config) WHERE workspace_id=$1 AND id=$2 RETURNING id,provider,status,hint,last_sync_at,last_error',
        [req.ws, c.id, v.ok ? 'connected' : 'error', v.ok ? null : (v.error || 'Verification failed'), v.ok ? v.hint || null : null, v.ok && v.config ? JSON.stringify(v.config) : null]);
      await A(req, 'connection.test', c.id, c.provider + (v.ok ? ' ok' : ' failed'));
      return r.rows[0];
    });
    api.post('/api/connections/:id/sync', async (req) => {
      needKey(); const c = await loadConn(req); const p = providerOr404(c.provider);
      let counts = {}, error = null;
      try { const r = await p.sync(ctxFor(req), credsOf(c), c.config || {}); counts = (r && r.counts) || {}; } catch (e) { error = shortErr(e); }
      const r = await pool.query('UPDATE connections SET last_sync_at=CASE WHEN $3::text IS NULL THEN now() ELSE last_sync_at END, last_error=$3, status=CASE WHEN $3::text IS NULL THEN \'connected\' ELSE \'error\' END WHERE workspace_id=$1 AND id=$2 RETURNING id,provider,status,hint,last_sync_at,last_error', [req.ws, c.id, error]);
      if (error) await adm.recordError(req.ws, { source: c.provider, kind: 'sync', message: error, payload: { connectionId: c.id } });   /* P7B-W6: error queue */
      await pool.query('INSERT INTO jobs(id,workspace_id,kind,status,result) VALUES($1,$2,$3,$4,$5)', [uuid(), req.ws, 'sync:' + c.provider, error ? 'failed' : 'done', JSON.stringify({ counts, error })]);
      await A(req, 'connection.sync', c.id, c.provider + (error ? ' failed' : ' ' + JSON.stringify(counts)));
      return { ...r.rows[0], counts };
    });
    api.delete('/api/connections/:id', async (req) => {
      const c = await loadConn(req);
      await pool.query('DELETE FROM connections WHERE workspace_id=$1 AND id=$2', [req.ws, c.id]);
      await A(req, 'connection.delete', c.id, c.provider + ' removed');
      return { ok: true };
    });

    // ---- data
    api.get('/api/profiles', async (req) => {
      const { q, cursor } = req.query; const limit = Math.min(Math.max(parseInt(req.query.limit) || 50, 1), 200);
      const p = [req.ws]; let w = 'workspace_id=$1';
      if (q) { p.push('%' + String(q).toLowerCase() + '%'); w += ` AND (lower(email) LIKE $${p.length} OR phone LIKE $${p.length} OR lower(attrs::text) LIKE $${p.length})`; }
      if (cursor) { const [t, id] = Buffer.from(cursor, 'base64url').toString().split('|'); p.push(t, id); w += ` AND (created_at, id) < ($${p.length - 1}::timestamptz, $${p.length}::uuid)`; }
      p.push(limit + 1);
      const rows = (await pool.query(`SELECT id,external_ids,email,phone,attrs,consent,created_at,updated_at FROM profiles WHERE ${w} ORDER BY created_at DESC, id DESC LIMIT $${p.length}`, p)).rows;
      const more = rows.length > limit; if (more) rows.pop();
      const last = rows[rows.length - 1];
      return { items: rows, next_cursor: more && last ? Buffer.from(last.created_at.toISOString() + '|' + last.id).toString('base64url') : null };
    });
    api.post('/api/profiles/import', async (req) => {
      const b = req.body || {}; const rows = b.rows;
      if (!Array.isArray(rows)) throw err(400, 'rows must be an array');
      if (rows.length > 10000) throw err(413, 'max 10000 rows per import');
      const consent = b.consent || {};
      const c = await pool.connect(); let created = 0, updated = 0, skipped = 0;
      try {
        await c.query('BEGIN');
        const ctx = makeCtx(c, req.ws);
        for (const row of rows) {
          if (!row || typeof row !== 'object') { skipped++; continue; }
          const { email, phone, ...rest } = row;
          const e = normEmail(email), ph = normPhone(phone);
          if (!e && !ph) { skipped++; continue; }
          const attrs = {}; for (const [k, v] of Object.entries(rest)) if (v !== '' && v != null) attrs[k] = v;
          const cons = {}; if (e && consent.email) cons.email = consent.email; if (ph && consent.sms) cons.sms = consent.sms;
          const before = (await c.query('SELECT count(*)::int n FROM profiles WHERE workspace_id=$1', [req.ws])).rows[0].n;
          const id = await ctx.upsertProfile({ email: e, phone: ph, attrs, consent: cons });
          const after = (await c.query('SELECT count(*)::int n FROM profiles WHERE workspace_id=$1', [req.ws])).rows[0].n;
          after > before ? created++ : updated++;
          for (const [ch, st] of Object.entries(cons)) await ctx.logConsent({ profileId: id, address: ch === 'email' ? e : ph, channel: ch, status: st, source: 'csv-import', proof: { import: true } });
        }
        await c.query('COMMIT');
      } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
      await A(req, 'profiles.import', null, `Imported ${created} new, ${updated} updated, ${skipped} skipped`);
      return { created, updated, skipped };
    });
    api.get('/api/events', async (req) => {
      const { type, since } = req.query; const limit = Math.min(parseInt(req.query.limit) || 100, 500);
      const p = [req.ws]; let w = 'workspace_id=$1';
      if (type) { p.push(type); w += ` AND type=$${p.length}`; }
      if (since) { const d = new Date(since); if (isNaN(d)) throw err(400, 'bad since'); p.push(d.toISOString()); w += ` AND at>=$${p.length}`; }
      p.push(limit);
      return (await pool.query(`SELECT id,profile_id,type,at,props,source FROM events WHERE ${w} ORDER BY at DESC LIMIT $${p.length}`, p)).rows;
    });
    api.post('/api/events', async (req) => {
      const b = req.body || {}; if (!b.type) throw err(400, 'type is required');
      const ctx = ctxFor(req); let pid = b.profile_id || null;
      if (!pid && b.profile && (b.profile.email || b.profile.phone)) pid = await ctx.upsertProfile({ email: b.profile.email, phone: b.profile.phone, attrs: b.profile.attrs || {} });
      const id = await ctx.insertEvent({ profileId: pid, type: b.type, at: b.at, props: b.props || {}, source: b.source || 'api' });
      await A(req, 'event.track', id, b.type);
      return { id, profile_id: pid };
    });
    // Phase 7 N3: up to 100 events in one call (same shape as POST /api/events); each is accepted or rejected on its own.
    api.post('/api/events/batch', async (req) => {
      const list = (req.body || {}).events;
      if (!Array.isArray(list) || !list.length || list.length > 100) throw err(400, 'events must be a list of 1 to 100 events');
      const ctx = ctxFor(req), results = [];
      for (const b of list) {
        if (!b || typeof b.type !== 'string' || !b.type) { results.push({ ok: false, error: 'type is required' }); await adm.recordError(req.ws, { source: 'api', kind: 'event', message: 'type is required', payload: b && typeof b === 'object' ? b : {} }); continue; }   /* P7B-W6: error queue */
        let pid = b.profile_id || null;
        if (!pid && b.profile && (b.profile.email || b.profile.phone)) pid = await ctx.upsertProfile({ email: b.profile.email, phone: b.profile.phone, attrs: b.profile.attrs || {} });
        results.push({ ok: true, id: await ctx.insertEvent({ profileId: pid, type: b.type, at: b.at, props: b.props || {}, source: b.source || 'api' }), profile_id: pid });
      }
      await A(req, 'event.track', null, 'Batch of ' + results.filter(x => x.ok).length + ' events');
      return { results };
    });
    api.get('/api/orders', async (req) => {
      const limit = Math.min(parseInt(req.query.limit) || 100, 500);
      return (await pool.query('SELECT id,profile_id,total,at,items,source,external_id FROM orders WHERE workspace_id=$1 ORDER BY at DESC LIMIT $2', [req.ws, limit])).rows;
    });
    api.get('/api/summary', async (req) => {
      const w = req.ws, one = async (t) => (await pool.query(t, [w])).rows;
      const [c] = await one(`SELECT (SELECT count(*)::int FROM profiles WHERE workspace_id=$1) profiles,(SELECT count(*)::int FROM events WHERE workspace_id=$1) events,(SELECT count(*)::int FROM orders WHERE workspace_id=$1) orders,(SELECT count(*)::int FROM suppressions WHERE workspace_id=$1) suppressions,(SELECT count(*)::int FROM connections WHERE workspace_id=$1) connections`);
      const revenue = await one(`SELECT to_char(d::date,'YYYY-MM-DD') AS day, COALESCE(sum(o.total),0)::float AS revenue, count(o.id)::int AS orders FROM generate_series(current_date-59, current_date, '1 day') d LEFT JOIN orders o ON o.workspace_id=$1 AND o.at::date=d::date GROUP BY d ORDER BY d`);
      const fresh = await one(`SELECT source, max(at) last_at, count(*)::int n, kind FROM (SELECT coalesce(source,'unknown') source, at, 'events' kind FROM events WHERE workspace_id=$1 UNION ALL SELECT coalesce(source,'unknown'), at, 'orders' FROM orders WHERE workspace_id=$1) x GROUP BY source, kind ORDER BY source`);
      const conns = await one('SELECT provider, status, last_sync_at FROM connections WHERE workspace_id=$1 ORDER BY provider');
      return { counts: c, revenue_by_day: revenue, freshness: { sources: fresh, connections: conns } };
    });
    api.get('/api/schema', async (req) => {
      const events = (await pool.query('SELECT type, count(*)::int count, max(at) last_at FROM events WHERE workspace_id=$1 GROUP BY type ORDER BY count DESC', [req.ws])).rows;
      const attributes = (await pool.query('SELECT k key, count(*)::int count FROM profiles, jsonb_object_keys(attrs) k WHERE workspace_id=$1 GROUP BY k ORDER BY count DESC', [req.ws])).rows;
      return { events, attributes };
    });

    // ---- compliance
    api.get('/api/consent', async (req) => {
      const p = [req.ws]; let w = 'workspace_id=$1';
      if (req.query.channel) { p.push(req.query.channel); w += ` AND channel=$${p.length}`; }
      if (req.query.address) { p.push(String(req.query.address).trim().toLowerCase()); w += ` AND lower(address)=$${p.length}`; }
      p.push(Math.min(parseInt(req.query.limit) || 100, 500));
      return (await pool.query(`SELECT id,profile_id,address,channel,status,source,at,proof FROM consent_log WHERE ${w} ORDER BY id DESC LIMIT $${p.length}`, p)).rows;
    });
    api.post('/api/consent', async (req) => {
      const b = req.body || {};
      if (!b.channel || !b.status || !(b.profile_id || b.address)) throw err(400, 'channel, status and profile_id or address are required');
      const ctx = ctxFor(req);
      await ctx.logConsent({ profileId: b.profile_id, address: b.address, channel: b.channel, status: b.status, source: b.source || 'api', proof: b.proof || {} });
      if (b.status === 'unsubscribed' && b.address) await ctx.suppress({ channel: b.channel, address: b.address, reason: 'unsubscribed' });
      await A(req, 'consent.log', b.profile_id || null, `${b.channel} ${b.status}`);
      return { ok: true };
    });
    api.get('/api/suppressions', async (req) =>
      (await pool.query('SELECT channel,address,reason,at FROM suppressions WHERE workspace_id=$1 ORDER BY at DESC LIMIT 1000', [req.ws])).rows);
    api.post('/api/suppressions', async (req) => {
      const b = req.body || {}; if (!b.channel || !b.address) throw err(400, 'channel and address are required');
      await ctxFor(req).suppress({ channel: b.channel, address: b.address, reason: b.reason || 'manual' });
      await A(req, 'suppression.add', null, b.channel + ' address suppressed');
      return { ok: true };
    });
    api.delete('/api/suppressions', async (req) => {
      const b = (req.body && req.body.address) ? req.body : req.query;
      if (!b.channel || !b.address) throw err(400, 'channel and address are required');
      const a = b.channel === 'sms' ? normPhone(b.address) : normEmail(b.address);
      const r = await pool.query('DELETE FROM suppressions WHERE workspace_id=$1 AND channel=$2 AND address=$3', [req.ws, b.channel, a]);
      await A(req, 'suppression.remove', null, b.channel + ' address removed');
      return { ok: true, removed: r.rowCount };
    });
    api.post('/api/dsar', async (req) => {
      const b = req.body || {}; const e = normEmail(b.email), ph = normPhone(b.phone);
      if (!e && !ph) throw err(400, 'email or phone is required');
      if (!['export', 'erase'].includes(b.action)) throw err(400, 'action must be export or erase');
      const profs = (await pool.query('SELECT * FROM profiles WHERE workspace_id=$1 AND (($2::text IS NOT NULL AND lower(email)=$2) OR ($3::text IS NOT NULL AND phone=$3))', [req.ws, e, ph])).rows;
      const ids = profs.map(p => p.id);
      const by = t => pool.query(`SELECT * FROM ${t} WHERE workspace_id=$1 AND profile_id = ANY($2::uuid[])`, [req.ws, ids]).then(r => r.rows);
      if (b.action === 'export') {
        const out = { profiles: profs, events: await by('events'), orders: await by('orders'), consent_log: await by('consent_log'), sends: await by('sends') };
        await A(req, 'dsar.export', null, `Exported ${profs.length} profile(s)`);
        return out;
      }
      const del = {};
      for (const t of ['events', 'orders', 'sends', 'consent_log']) del[t] = (await pool.query(`DELETE FROM ${t} WHERE workspace_id=$1 AND profile_id = ANY($2::uuid[])`, [req.ws, ids])).rowCount;
      if (e) del.consent_log += (await pool.query('DELETE FROM consent_log WHERE workspace_id=$1 AND lower(address)=$2', [req.ws, e])).rowCount;
      const fs8 = (await pool.query("UPDATE form_submissions SET status='deleted', answers='{}', hidden='{}', meta='{}', email_norm=NULL, effects='{}', consent='[]', profile_id=NULL WHERE workspace_id=$1 AND (profile_id = ANY($2::uuid[]) OR ($3::text IS NOT NULL AND email_norm=$3))", [req.ws, ids, e])).rowCount;   /* P8-C: form answers go with the person */
      if (fs8) del.form_submissions = fs8;
      del.profiles = (await pool.query('DELETE FROM profiles WHERE workspace_id=$1 AND id = ANY($2::uuid[])', [req.ws, ids])).rowCount;
      const ctx = ctxFor(req); // keep a do-not-contact record so erased people are not re-imported and mailed
      if (e) await ctx.suppress({ channel: 'email', address: e, reason: 'dsar-erase' });
      if (ph) await ctx.suppress({ channel: 'sms', address: ph, reason: 'dsar-erase' });
      await A(req, 'dsar.erase', null, `Erased ${del.profiles} profile(s)`);
      return { erased: del };
    });

    // ---- sending
    api.post('/api/send/test', async (req) => {
      needKey();
      const b = req.body || {}; const channel = b.channel || 'email';
      if (!b.to) throw err(400, 'to is required');
      const to = channel === 'sms' ? normPhone(b.to) : normEmail(b.to);
      const sup = await pool.query('SELECT reason FROM suppressions WHERE workspace_id=$1 AND channel=$2 AND address=$3', [req.ws, channel, to]);
      if (sup.rows[0]) throw err(409, 'Address is suppressed (' + (sup.rows[0].reason || 'no reason') + ')');
      const conns = (await pool.query("SELECT * FROM connections WHERE workspace_id=$1 AND status='connected'" + (b.connection ? ' AND (id::text=$2 OR provider=$2)' : ''), b.connection ? [req.ws, b.connection] : [req.ws])).rows;
      const c = conns.find(x => { const p = connectors.get(x.provider); return p && p.sendTest && (!b.channel || !p.channels || p.channels.includes(channel)); });
      if (!c) throw err(400, 'No connected provider can send this test');
      const p = connectors.get(c.provider);
      let r; try { r = await p.sendTest(ctxFor(req), credsOf(c), c.config || {}, { to, subject: b.subject, body: b.body, html: typeof b.html === 'string' && b.html.length <= 200000 ? b.html : undefined }); } catch (e) { r = { ok: false, error: shortErr(e) }; }
      await pool.query('INSERT INTO sends(id,workspace_id,channel,message_ref,status,provider_id,meta) VALUES($1,$2,$3,$4,$5,$6,$7)', [uuid(), req.ws, channel, 'test', r.ok ? 'sent' : 'failed', r.providerId || null, JSON.stringify({ provider: c.provider, error: r.ok ? null : r.error })]);
      await A(req, 'send.test', c.id, `${channel} test via ${c.provider}: ${r.ok ? 'sent' : 'failed'}`);
      return { ok: !!r.ok, provider: c.provider, providerId: r.providerId || null, error: r.ok ? null : (r.error || 'Send failed') };
    });
    api.get('/api/sending/domains', async (req) => {
      needKey();
      const conns = (await pool.query("SELECT * FROM connections WHERE workspace_id=$1 AND status='connected'", [req.ws])).rows;
      const out = [];
      for (const c of conns) {
        const p = connectors.get(c.provider); if (!p || !p.domains) continue;
        try { out.push({ provider: c.provider, domains: await p.domains(credsOf(c), c.config || {}) }); } catch (e) { out.push({ provider: c.provider, domains: [], error: shortErr(e) }); }
      }
      return out;
    });
    require('./sendready').mount(api, { pool, connectors, credsOf, err, A, needKey, shortErr, resolveTxt });   // go-live: re-check domains, DMARC lookup
    real.mount(api, { pool, connectors, credsOf, err, A, ctxFor, needKey, shortErr, unsubKey: key });
    require('./admin').mount(api, { pool, box, connectors, err, A, adm, makeCtxFor: ctxFor });   /* P7B-W6 */
    /* P8-D: data model, mappings, runs, quality, identity rules, governance, destinations */
    const dm = require('./datamodel').create({ pool, box, connectors, err, dp, makeCtxFor: ws => makeCtx(pool, ws) });
    app.decorate('datamodel', dm); dm.mount(api, { A }); dm.sweepInterrupted().catch(() => {});
    DP.mountApi(api, { pool, box, dp, err, A, needKey });   // Phase 7 lane N3: /api/keys and /api/webhooks
    forms.mountApi(api, { err, A });   /* P8-C: forms, submissions, analytics */
    sites.mountApi(api, { err });   /* P8-E: GET /api/sites/:slug/stats */
    require('./offers').mount(api, { pool, connectors, credsOf, err, A, shortErr });   // Phase 4 lane B: offer codes
    require('./assets').mountApi(api, { pool, err, A });   // Phase 5 lane I: image uploads (png/jpeg/webp/gif, 2 MB, magic bytes)
    // Audit log: filter by actor, action prefix, text and dates; format=csv exports exactly the filtered rows.
    api.get('/api/audit', async (req, reply) => {
      const q = req.query || {}, csv = q.format === 'csv', limit = csv ? 5000 : Math.min(parseInt(q.limit) || 50, 200), p = [req.ws, limit + 1]; let w = 'workspace_id=$1';
      if (q.cursor) { p.push(q.cursor); w += ` AND id < $${p.length}`; }
      if (q.actor) { p.push(String(q.actor)); w += ` AND actor=$${p.length}`; }
      if (q.action) { p.push(String(q.action).replace(/[%_]/g, '') + '%'); w += ` AND action LIKE $${p.length}`; }
      if (q.q) { p.push('%' + String(q.q).replace(/[%_]/g, '') + '%'); w += ` AND (summary ILIKE $${p.length} OR action ILIKE $${p.length} OR actor ILIKE $${p.length})`; }
      for (const [k, op] of [['since', '>='], ['until', '<']]) if (q[k]) { const d = new Date(q[k]); if (isNaN(d)) throw err(400, 'bad ' + k); p.push(d.toISOString()); w += ` AND at ${op} $${p.length}`; }
      const rows = (await pool.query(`SELECT id,actor,action,target,at,summary FROM audit_log WHERE ${w} ORDER BY id DESC LIMIT $2`, p)).rows;
      const more = rows.length > limit; if (more) rows.pop();
      if (csv) {
        const cell = v => { const t = v == null ? '' : String(v instanceof Date ? v.toISOString() : v); return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
        reply.header('content-type', 'text/csv; charset=utf-8');
        return 'When,Actor,Action,Target,Summary\r\n' + rows.map(r => [r.at, r.actor, r.action, r.target, r.summary].map(cell).join(',')).join('\r\n') + '\r\n';
      }
      return { items: rows, next_cursor: more ? String(rows[rows.length - 1].id) : null };
    });
  });

  app.setErrorHandler((e, req, reply) => {
    const code = e.statusCode || 500;
    if (code >= 500) req.log.error({ err: e.message }, 'request failed');
    reply.code(code).send({ error: code >= 500 && code !== 503 ? 'internal error' : e.message });
  });
  return app;
}
module.exports = { buildApp };
