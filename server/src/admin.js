'use strict';
// Phase 7 wave 2 lane W6: admin, customer view and connections-and-data endpoints. All under /api (owner token unless noted).
//   Roles/people: GET/POST /api/admin/roles, DELETE /api/admin/roles/:id, POST /api/admin/tokens/:id/role, GET/POST/PATCH/DELETE /api/admin/people
//   Security:     GET/PUT /api/admin/security (IP allowlist), GET/PUT /api/admin/sso
//   Data:         GET/PUT /api/admin/retention, POST /api/admin/retention/run, GET /api/admin/export, POST /api/admin/import, GET /api/admin/limits
//   Customer:     GET /api/profiles/:id/stream, GET/POST /api/profiles/:id/notes, DELETE /api/notes/:id, POST /api/profiles/:id/merge,
//                 POST /api/identity/:linkId/split, GET /api/identity/candidates, POST /api/profiles/:id/gdpr
//   Connections:  GET/PUT /api/admin/mappings/:connector, GET/PUT /api/admin/schedules/:connector, POST /api/admin/backfill, GET /api/admin/errors,
//                 POST /api/admin/errors/:id/retry|drop, GET /api/admin/webhooks/inbox, GET/PUT /api/admin/data-model, GET/POST/DELETE /api/admin/import-templates
const crypto = require('crypto');
const net = require('net');
const { makeCtx, normEmail, normPhone } = require('./ctx');

const PERMS = ['view', 'campaigns', 'send', 'data', 'connections', 'people', 'export', 'audit', 'admin'];
const UUID = /^[0-9a-f-]{36}$/i;
const SCHEDULE_HOURS = [1, 2, 6, 12, 24, 168];
const RETENTION_KEYS = { eventsDays: 'events', sendsDays: 'sends', auditDays: 'audit_log', webhooksDays: 'webhook_inbox', errorsDays: 'ingest_errors' };
const LIMITS = { profiles: 50000, tokens: 50, webhooks: 20, sendsPerMonth: 100000 };

// What a custom role needs for a request. A token with no custom role is governed by owner/editor/viewer only.
function permFor(method, url) {
  const u = String(url || '').split('?')[0];
  if (/^\/api\/audit/.test(u)) return 'audit';
  if (/^\/api\/(tokens|admin\/(roles|people|security|sso|tokens))/.test(u)) return 'people';
  if (/^\/api\/(dsar|admin\/(export|import))|^\/api\/profiles\/[^/]+\/gdpr/.test(u)) return 'export';
  if (method === 'GET') return 'view';
  if (/^\/api\/send/.test(u)) return 'send';
  if (/^\/api\/connections|^\/api\/admin\/(mappings|schedules|backfill|errors|webhooks|data-model|import-templates)|^\/api\/(quarantine|imports|contracts|sources)/.test(u)) return 'connections';   /* P8-D */
  if (/^\/api\/(profiles|events|consent|suppressions|identity|notes)/.test(u)) return 'data';
  if (/^\/api\/actions/.test(u)) return 'campaigns';
  return 'admin';
}
function maskStr(s) {
  s = String(s);
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return s[0] + '•••@' + s.split('@')[1].replace(/^[^.]+/, '•••');
  if (s.replace(/\D/g, '').length >= 7 && !/[a-z]/i.test(s)) return '•••• ' + s.replace(/\D/g, '').slice(-2);
  return s.length > 200 ? s.slice(0, 200) + '…' : s;
}
// Payloads shown in the inspector are masked: anything that looks like contact data or a credential never leaves the server.
function maskDeep(v, key, depth) {
  depth = depth || 0;
  if (depth > 6) return '…';
  if (Array.isArray(v)) return v.slice(0, 20).map(x => maskDeep(x, key, depth + 1));
  if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v).slice(0, 60)) o[k] = maskDeep(x, k, depth + 1); return o; }
  if (v === null || v === undefined || typeof v === 'boolean' || typeof v === 'number') return v;
  if (key && /(token|secret|password|authorization|signature|key)/i.test(key)) return '•••';
  return maskStr(v);
}
const csvCell = v => { const t = v == null ? '' : String(v instanceof Date ? v.toISOString() : v); return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };

function create({ pool, box, connectors, err, audit }) {
  const ipCache = new Map();   // workspace id -> {at, list}
  async function allowlist(ws) {
    const c = ipCache.get(ws);
    if (c && Date.now() - c.at < 5000) return c.list;
    const r = await pool.query('SELECT ip_allowlist FROM workspaces WHERE id=$1', [ws]);
    const list = (r.rows[0] && r.rows[0].ip_allowlist) || [];
    ipCache.set(ws, { at: Date.now(), list }); return list;
  }
  function ipMatches(ip, list) {
    ip = String(ip || '').replace(/^::ffff:/, '');
    const bl = new net.BlockList();
    for (const e of list) {
      const [a, bits] = String(e).split('/');
      const fam = net.isIPv6(a) ? 'ipv6' : 'ipv4';
      try { if (bits === undefined) bl.addAddress(a, fam); else bl.addSubnet(a, Number(bits), fam); } catch (x) { /* skip a bad entry */ }
    }
    const fam = net.isIPv6(ip) ? 'ipv6' : 'ipv4';
    return net.isIP(ip) ? bl.check(ip, fam) : false;
  }
  function cleanEntry(e) {
    e = String(e || '').trim();
    const [a, bits] = e.split('/');
    if (!net.isIP(a)) return null;
    if (bits !== undefined) { const n = Number(bits), max = net.isIPv6(a) ? 128 : 32; if (!/^\d+$/.test(bits) || n < 0 || n > max) return null; }
    return e;
  }
  // Called for every authenticated request, after the token or key is known.
  async function guard(req) {
    const list = await allowlist(req.ws);
    if (list.length && !ipMatches(req.ip, list)) throw err(403, 'This network address isn’t on the workspace’s allowlist.');
    if (req.customRoleId) {
      const r = await pool.query('SELECT perms FROM custom_roles WHERE id=$1', [req.customRoleId]);
      const perms = (r.rows[0] && r.rows[0].perms) || [];
      const need = permFor(req.method, req.routeOptions.url);
      if (!perms.includes(need)) throw err(403, 'Your role doesn’t include the “' + need + '” permission.');
    }
  }
  async function recordError(ws, { source, kind, message, payload }) {
    try {
      await pool.query('INSERT INTO ingest_errors(id,workspace_id,source,kind,message,payload) VALUES($1,$2,$3,$4,$5,$6)', [crypto.randomUUID(), ws, String(source || 'api').slice(0, 60), String(kind || 'event').slice(0, 30), String(message || 'Failed').slice(0, 300), JSON.stringify(payload || {})]);
    } catch (e) { /* the queue must never break the request */ }
  }
  async function recordHook(ws, provider, req, verified, status) {
    try {
      const h = {}; for (const k of ['content-type', 'user-agent', 'x-shopify-topic', 'x-twilio-signature', 'x-shopify-hmac-sha256', 'svix-id']) if (req.headers[k]) h[k] = /signature|hmac/.test(k) ? String(req.headers[k]).slice(0, 6) + '…' : String(req.headers[k]).slice(0, 120);
      await pool.query('INSERT INTO webhook_inbox(id,workspace_id,provider,verified,status,headers,payload) VALUES($1,$2,$3,$4,$5,$6,$7)', [crypto.randomUUID(), ws, provider, !!verified, status, JSON.stringify(h), JSON.stringify(maskDeep(req.body || {}))]);
      await pool.query('DELETE FROM webhook_inbox WHERE workspace_id=$1 AND id NOT IN (SELECT id FROM webhook_inbox WHERE workspace_id=$1 ORDER BY at DESC LIMIT 50)', [ws]);
    } catch (e) { /* inspector only */ }
  }
  // One connection's sync, usable from the schedule runner and from backfill. Returns {ok, counts, error}.
  async function syncOne(ws, conn) {
    const p = connectors.get(conn.provider);
    if (!p || !p.sync || !box) return { ok: false, error: 'This connection can’t sync.' };
    let counts = {}, error = null;
    try { const r = await p.sync(makeCtx(pool, ws), conn.secret_enc ? box.decrypt(conn.secret_enc) : {}, conn.config || {}); counts = (r && r.counts) || {}; } catch (e) { error = String((e && e.message) || e).slice(0, 300); }
    await pool.query("UPDATE connections SET last_sync_at=CASE WHEN $3::text IS NULL THEN now() ELSE last_sync_at END, last_error=$3, status=CASE WHEN $3::text IS NULL THEN 'connected' ELSE 'error' END WHERE workspace_id=$1 AND id=$2", [ws, conn.id, error]);
    await pool.query('INSERT INTO jobs(id,workspace_id,kind,status,result) VALUES($1,$2,$3,$4,$5)', [crypto.randomUUID(), ws, 'sync:' + conn.provider, error ? 'failed' : 'done', JSON.stringify({ counts, error })]);
    if (error) await recordError(ws, { source: conn.provider, kind: 'sync', message: error, payload: { connectionId: conn.id } });
    return { ok: !error, counts, error };
  }
  // Runs every sync that is due by its schedule. Called by the server every minute and directly by tests.
  async function processSchedules(at) {
    const now = at === undefined ? Date.now() : at;
    const docs = (await pool.query("SELECT workspace_id, key, data FROM admin_docs WHERE kind='schedule'")).rows;
    let ran = 0;
    for (const d of docs) {
      const s = d.data || {};
      if (s.paused || !s.everyHours) continue;
      const conn = (await pool.query("SELECT * FROM connections WHERE workspace_id=$1 AND provider=$2 AND status IN ('connected','error')", [d.workspace_id, d.key])).rows[0];
      if (!conn) continue;
      const last = conn.last_sync_at ? new Date(conn.last_sync_at).getTime() : 0;
      if (now - last < s.everyHours * 3600000) continue;
      await syncOne(d.workspace_id, conn); ran++;
    }
    return ran;
  }
  async function applyRetention(ws, dryRun) {
    const pol = (await pool.query('SELECT retention FROM workspaces WHERE id=$1', [ws])).rows[0].retention || {};
    const out = {};
    for (const [k, table] of Object.entries(RETENTION_KEYS)) {
      const days = pol[k]; if (!days) continue;
      const col = table === 'ingest_errors' ? 'at' : 'at';
      const cutoff = new Date(Date.now() - days * 86400000).toISOString();
      const extra = table === 'ingest_errors' ? " AND state<>'open'" : '';
      if (dryRun) out[k] = (await pool.query(`SELECT count(*)::int n FROM ${table} WHERE workspace_id=$1 AND ${col} < $2${extra}`, [ws, cutoff])).rows[0].n;
      else out[k] = (await pool.query(`DELETE FROM ${table} WHERE workspace_id=$1 AND ${col} < $2${extra}`, [ws, cutoff])).rowCount;
    }
    return { dryRun: !!dryRun, policy: pol, removed: out };
  }
  return { guard, ipMatches, cleanEntry, recordError, recordHook, syncOne, processSchedules, applyRetention, permFor, maskDeep, allowlist: ws => { ipCache.delete(ws); } };
}

function mount(api, { pool, box, connectors, err, A, adm, makeCtxFor }) {
  const owner = req => { if (req.role !== 'owner') throw err(403, 'Only an owner can do this'); };
  const uuidOr404 = (id, what) => { if (!UUID.test(String(id))) throw err(404, (what || 'item') + ' not found'); return id; };
  const doc = async (ws, kind, key) => { const r = await pool.query('SELECT data FROM admin_docs WHERE workspace_id=$1 AND kind=$2 AND key=$3', [ws, kind, key]); return r.rows[0] ? r.rows[0].data : null; };
  const putDoc = (ws, kind, key, data) => pool.query('INSERT INTO admin_docs(workspace_id,kind,key,data) VALUES($1,$2,$3,$4) ON CONFLICT (workspace_id,kind,key) DO UPDATE SET data=EXCLUDED.data, updated_at=now()', [ws, kind, key, JSON.stringify(data)]);
  const docs = async (ws, kind) => (await pool.query('SELECT key,data,updated_at FROM admin_docs WHERE workspace_id=$1 AND kind=$2 ORDER BY key', [ws, kind])).rows;
  const str = (v, n, what) => { const s = String(v == null ? '' : v).trim(); if (!s) throw err(400, what + ' is required'); return s.slice(0, n); };

  /* ---------- custom roles and the people model ---------- */
  api.get('/api/admin/roles', async (req) => {
    owner(req);
    const roles = (await pool.query('SELECT r.id,r.name,r.perms,r.created_at,(SELECT count(*)::int FROM tokens t WHERE t.custom_role_id=r.id) tokens,(SELECT count(*)::int FROM people p WHERE p.custom_role_id=r.id) people FROM custom_roles r WHERE r.workspace_id=$1 ORDER BY r.name', [req.ws])).rows;
    return { perms: PERMS, roles };
  });
  api.post('/api/admin/roles', async (req, reply) => {
    owner(req);
    const b = req.body || {}, name = str(b.name, 60, 'name');
    const perms = [...new Set((Array.isArray(b.perms) ? b.perms : []).map(String))];
    const bad = perms.find(p => !PERMS.includes(p)); if (bad) throw err(400, 'Unknown permission: ' + bad);
    if (b.id) {
      uuidOr404(b.id, 'role');
      const r = await pool.query('UPDATE custom_roles SET name=$3, perms=$4 WHERE workspace_id=$1 AND id=$2 RETURNING id,name,perms', [req.ws, b.id, name, perms]);
      if (!r.rows[0]) throw err(404, 'role not found');
      await A(req, 'role.update', b.id, 'Changed role "' + name + '"'); return r.rows[0];
    }
    if ((await pool.query('SELECT count(*)::int n FROM custom_roles WHERE workspace_id=$1', [req.ws])).rows[0].n >= 20) throw err(409, 'Up to 20 custom roles');
    let r; try { r = await pool.query('INSERT INTO custom_roles(id,workspace_id,name,perms) VALUES($1,$2,$3,$4) RETURNING id,name,perms', [crypto.randomUUID(), req.ws, name, perms]); }
    catch (e) { if (e.code === '23505') throw err(409, 'A role with that name already exists'); throw e; }
    await A(req, 'role.create', r.rows[0].id, 'Created role "' + name + '"');
    reply.code(201); return r.rows[0];
  });
  api.delete('/api/admin/roles/:id', async (req) => {
    owner(req); uuidOr404(req.params.id, 'role');
    const r = await pool.query('DELETE FROM custom_roles WHERE workspace_id=$1 AND id=$2 RETURNING name', [req.ws, req.params.id]);
    if (!r.rows[0]) throw err(404, 'role not found');
    await A(req, 'role.delete', req.params.id, 'Deleted role "' + r.rows[0].name + '"'); return { ok: true };
  });
  api.post('/api/admin/tokens/:id/role', async (req) => {
    owner(req); uuidOr404(req.params.id, 'token');
    const rid = (req.body || {}).roleId || null;
    const t = (await pool.query('SELECT id,role FROM tokens WHERE workspace_id=$1 AND id=$2', [req.ws, req.params.id])).rows[0];
    if (!t) throw err(404, 'token not found');
    if (rid) {
      if (t.role === 'owner') throw err(409, 'An owner’s access can’t be limited by a custom role. Make it an editor or viewer first.');
      uuidOr404(rid, 'role');
      if (!(await pool.query('SELECT 1 FROM custom_roles WHERE workspace_id=$1 AND id=$2', [req.ws, rid])).rows[0]) throw err(404, 'role not found');
    }
    await pool.query('UPDATE tokens SET custom_role_id=$3 WHERE workspace_id=$1 AND id=$2', [req.ws, t.id, rid]);
    await A(req, 'role.assign', t.id, rid ? 'Gave an access a custom role' : 'Removed a custom role from an access'); return { ok: true, roleId: rid };
  });
  const personPub = r => ({ id: r.id, email: r.email, name: r.name, role: r.role, custom_role_id: r.custom_role_id, status: r.status, idp_provider: r.idp_provider, linked: !!r.idp_subject, created_at: r.created_at, last_seen_at: r.last_seen_at });
  api.get('/api/admin/people', async (req) => { owner(req); return (await pool.query('SELECT * FROM people WHERE workspace_id=$1 ORDER BY lower(email)', [req.ws])).rows.map(personPub); });
  api.post('/api/admin/people', async (req, reply) => {
    owner(req); const b = req.body || {}, email = normEmail(b.email);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw err(400, 'Enter an email address');
    if (!['owner', 'editor', 'viewer'].includes(b.role || 'viewer')) throw err(400, 'role must be owner, editor or viewer');
    let r; try { r = await pool.query('INSERT INTO people(id,workspace_id,email,name,role,custom_role_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING *', [crypto.randomUUID(), req.ws, email, b.name ? String(b.name).slice(0, 120) : null, b.role || 'viewer', b.roleId || null]); }
    catch (e) { if (e.code === '23505') throw err(409, 'That person is already listed'); if (e.code === '23503' || e.code === '22P02') throw err(400, 'Unknown custom role'); throw e; }
    await A(req, 'person.invite', r.rows[0].id, 'Added ' + maskStr(email) + ' as ' + r.rows[0].role);
    reply.code(201); return personPub(r.rows[0]);
  });
  // Linking an identity provider subject is the SSO-ready part: no provider has to exist for the model to be filled in.
  api.patch('/api/admin/people/:id', async (req) => {
    owner(req); uuidOr404(req.params.id, 'person'); const b = req.body || {}, sets = [], p = [req.ws, req.params.id];
    const add = (col, v) => { p.push(v); sets.push(`${col}=$${p.length}`); };
    if (b.role !== undefined) { if (!['owner', 'editor', 'viewer'].includes(b.role)) throw err(400, 'role must be owner, editor or viewer'); add('role', b.role); }
    if (b.roleId !== undefined) add('custom_role_id', b.roleId || null);
    if (b.status !== undefined) { if (!['invited', 'active', 'suspended'].includes(b.status)) throw err(400, 'status must be invited, active or suspended'); add('status', b.status); }
    if (b.idpProvider !== undefined) add('idp_provider', b.idpProvider ? String(b.idpProvider).slice(0, 60) : null);
    if (b.idpSubject !== undefined) add('idp_subject', b.idpSubject ? String(b.idpSubject).slice(0, 200) : null);
    if (!sets.length) throw err(400, 'Nothing to change');
    let r; try { r = await pool.query(`UPDATE people SET ${sets.join(', ')} WHERE workspace_id=$1 AND id=$2 RETURNING *`, p); }
    catch (e) { if (e.code === '23505') throw err(409, 'That identity is linked to someone else'); if (e.code === '23503') throw err(400, 'Unknown custom role'); throw e; }
    if (!r.rows[0]) throw err(404, 'person not found');
    await A(req, 'person.update', req.params.id, 'Updated ' + maskStr(r.rows[0].email)); return personPub(r.rows[0]);
  });
  api.delete('/api/admin/people/:id', async (req) => {
    owner(req); uuidOr404(req.params.id, 'person');
    const r = await pool.query('DELETE FROM people WHERE workspace_id=$1 AND id=$2 RETURNING email', [req.ws, req.params.id]);
    if (!r.rows[0]) throw err(404, 'person not found');
    await A(req, 'person.remove', req.params.id, 'Removed ' + maskStr(r.rows[0].email)); return { ok: true };
  });
  api.get('/api/admin/sso', async (req) => { owner(req); return (await doc(req.ws, 'sso', 'default')) || { provider: '', domain: '', enforce: false, ready: true }; });
  api.put('/api/admin/sso', async (req) => {
    owner(req); const b = req.body || {};
    const d = { provider: ['', 'saml', 'oidc'].includes(b.provider || '') ? (b.provider || '') : (() => { throw err(400, 'provider must be saml or oidc'); })(), domain: String(b.domain || '').toLowerCase().slice(0, 120), enforce: !!b.enforce, ready: true };
    if (d.domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d.domain)) throw err(400, 'Enter a domain like example.com');
    await putDoc(req.ws, 'sso', 'default', d); await A(req, 'sso.update', null, 'SSO settings saved'); return d;
  });

  /* ---------- IP allowlist ---------- */
  api.get('/api/admin/security', async (req) => { owner(req); return { ipAllowlist: (await pool.query('SELECT ip_allowlist FROM workspaces WHERE id=$1', [req.ws])).rows[0].ip_allowlist, yourIp: String(req.ip).replace(/^::ffff:/, '') }; });
  api.put('/api/admin/security', async (req) => {
    owner(req); const b = req.body || {};
    if (!Array.isArray(b.ipAllowlist) || b.ipAllowlist.length > 50) throw err(400, 'ipAllowlist must be a list of up to 50 addresses or ranges');
    const list = []; for (const e of b.ipAllowlist) { const c = adm.cleanEntry(e); if (!c) throw err(400, '“' + String(e).slice(0, 40) + '” isn’t an address or range like 203.0.113.0/24'); if (!list.includes(c)) list.push(c); }
    // Never lock yourself out: the address making this request must be allowed unless the owner says they know.
    const me = String(req.ip).replace(/^::ffff:/, '');
    if (list.length && !b.confirmLockout && !adm.ipMatches(me, list)) throw err(409, 'Your own address (' + me + ') isn’t on that list, so you would be locked out. Add it, or confirm.');
    await pool.query('UPDATE workspaces SET ip_allowlist=$2 WHERE id=$1', [req.ws, list]); adm.allowlist(req.ws);
    await A(req, 'security.ip', null, list.length ? 'IP allowlist set to ' + list.length + ' entr' + (list.length === 1 ? 'y' : 'ies') : 'IP allowlist turned off');
    return { ipAllowlist: list, yourIp: me };
  });

  /* ---------- retention, export/import, limits ---------- */
  api.get('/api/admin/retention', async (req) => { owner(req); return { policy: (await pool.query('SELECT retention FROM workspaces WHERE id=$1', [req.ws])).rows[0].retention || {}, keys: Object.keys(RETENTION_KEYS), neverDeleted: ['consent_log', 'suppressions'] }; });
  api.put('/api/admin/retention', async (req) => {
    owner(req); const b = req.body || {}, pol = {};
    for (const k of Object.keys(RETENTION_KEYS)) if (b[k] !== undefined && b[k] !== null && b[k] !== '') {
      const n = Number(b[k]); if (!Number.isInteger(n) || n < 7 || n > 3650) throw err(400, k + ' must be a whole number of days from 7 to 3650');
      pol[k] = n;
    }
    for (const k of Object.keys(b)) if (!(k in RETENTION_KEYS)) throw err(400, 'Unknown retention setting: ' + k + '. Consent records and suppressions are never deleted by retention.');
    await pool.query('UPDATE workspaces SET retention=$2 WHERE id=$1', [req.ws, JSON.stringify(pol)]);
    await A(req, 'retention.update', null, 'Retention: ' + (Object.keys(pol).map(k => k.replace('Days', '') + ' ' + pol[k] + 'd').join(', ') || 'keep everything')); return { policy: pol };
  });
  api.post('/api/admin/retention/run', async (req) => {
    owner(req); const dry = !!(req.body || {}).dryRun;
    const r = await adm.applyRetention(req.ws, dry);
    if (!dry) await A(req, 'retention.run', null, 'Removed ' + Object.values(r.removed).reduce((a, b) => a + b, 0) + ' old records');
    return r;
  });
  const BUNDLE_KINDS = ['mapping', 'schedule', 'datadef', 'template', 'sso'];
  api.get('/api/admin/export', async (req, reply) => {
    owner(req);
    const w = (await pool.query('SELECT id,name,settings,retention,ip_allowlist,created_at FROM workspaces WHERE id=$1', [req.ws])).rows[0];
    const roles = (await pool.query('SELECT id,name,perms FROM custom_roles WHERE workspace_id=$1 ORDER BY name', [req.ws])).rows;
    const dd = (await pool.query("SELECT kind,key,data FROM admin_docs WHERE workspace_id=$1 ORDER BY kind,key", [req.ws])).rows;
    const actions = (await pool.query('SELECT seq,type,payload,at,actor FROM actions WHERE workspace_id=$1 ORDER BY seq', [req.ws])).rows;
    const people = (await pool.query('SELECT email,name,role,status FROM people WHERE workspace_id=$1 ORDER BY lower(email)', [req.ws])).rows;
    const n = (await pool.query('SELECT (SELECT count(*)::int FROM profiles WHERE workspace_id=$1) profiles', [req.ws])).rows[0];
    await A(req, 'workspace.export', null, 'Exported the workspace settings and action log');
    reply.header('content-disposition', 'attachment; filename="workspace-export.json"');
    // Connection credentials are never part of an export: they are encrypted at rest and stay on the server.
    return { format: 'mc-workspace-export', version: 1, exportedAt: new Date().toISOString(), workspace: { name: w.name, settings: w.settings, retention: w.retention, ipAllowlist: w.ip_allowlist }, roles, people, docs: dd, actions, counts: { profiles: n.profiles, note: 'Customer records are not in this file; export them from the customer view or Data.' }, excludes: ['credentials', 'tokens', 'api keys', 'webhook secrets'] };
  });
  api.post('/api/admin/import', async (req) => {
    owner(req); const b = (req.body || {}).bundle;
    if (!b || b.format !== 'mc-workspace-export' || b.version !== 1) throw err(400, 'That isn’t a workspace export file.');
    const done = { settings: false, retention: false, roles: 0, docs: 0, actions: 0, skipped: [] };
    if (b.workspace && b.workspace.settings && typeof b.workspace.settings === 'object') {
      const s = { ...b.workspace.settings }; delete s.sendMode;   // going live is a decision made here, never carried over by a file
      await pool.query('UPDATE workspaces SET settings=settings||$2::jsonb WHERE id=$1', [req.ws, JSON.stringify(s)]); done.settings = true;
    }
    if (b.workspace && b.workspace.retention && typeof b.workspace.retention === 'object') { await pool.query('UPDATE workspaces SET retention=$2 WHERE id=$1', [req.ws, JSON.stringify(b.workspace.retention)]); done.retention = true; }
    for (const r of (Array.isArray(b.roles) ? b.roles : []).slice(0, 20)) {
      const perms = (Array.isArray(r.perms) ? r.perms : []).filter(p => PERMS.includes(p));
      const x = await pool.query('INSERT INTO custom_roles(id,workspace_id,name,perms) VALUES($1,$2,$3,$4) ON CONFLICT (workspace_id,name) DO UPDATE SET perms=EXCLUDED.perms', [crypto.randomUUID(), req.ws, String(r.name || '').slice(0, 60) || 'Role', perms]); done.roles += x.rowCount;
    }
    for (const d of (Array.isArray(b.docs) ? b.docs : []).slice(0, 500)) { if (!BUNDLE_KINDS.includes(d.kind) || typeof d.key !== 'string') { done.skipped.push(String(d.kind)); continue; } await putDoc(req.ws, d.kind, d.key.slice(0, 120), d.data || {}); done.docs++; }
    const have = (await pool.query('SELECT count(*)::int n FROM actions WHERE workspace_id=$1', [req.ws])).rows[0].n;
    if (Array.isArray(b.actions) && b.actions.length && have === 0) {
      let seq = 0; const c = await pool.connect();
      try { await c.query('BEGIN'); for (const a of b.actions.slice(0, 50000)) { seq++; await c.query('INSERT INTO actions(workspace_id,seq,type,payload,at,actor) VALUES($1,$2,$3,$4,$5,$6)', [req.ws, seq, String(a.type).slice(0, 80), JSON.stringify(a.payload || {}), a.at == null ? null : JSON.stringify(a.at), a.actor || null]); } await c.query('COMMIT'); done.actions = seq; }
      catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    } else if (Array.isArray(b.actions) && b.actions.length) done.skipped.push('actions (this workspace already has its own history)');
    await A(req, 'workspace.import', null, 'Imported settings from an export file'); return done;
  });
  api.get('/api/admin/limits', async (req) => {
    const w = req.ws, one = async (q) => (await pool.query(q, [w])).rows[0];
    const c = await one(`SELECT (SELECT count(*)::int FROM profiles WHERE workspace_id=$1) profiles,(SELECT count(*)::int FROM tokens WHERE workspace_id=$1) tokens,(SELECT count(*)::int FROM webhook_endpoints WHERE workspace_id=$1) webhooks,(SELECT count(*)::int FROM sends WHERE workspace_id=$1 AND at >= date_trunc('month', now())) sends,(SELECT count(*)::int FROM events WHERE workspace_id=$1) events`);
    const rows = [['profiles', 'Customers', c.profiles, LIMITS.profiles], ['sends', 'Messages this month', c.sends, LIMITS.sendsPerMonth], ['tokens', 'Access tokens', c.tokens, LIMITS.tokens], ['webhooks', 'Outbound webhooks', c.webhooks, LIMITS.webhooks]];
    return { plan: 'Prototype', items: rows.map(([id, label, used, limit]) => ({ id, label, used, limit, pct: Math.round(used / limit * 1000) / 10 })), events: c.events, note: 'Limits are the prototype’s fixed ceilings. No billing is connected.' };
  });

  /* ---------- customer view: stream, notes, identities, GDPR ---------- */
  const profileOr404 = async (req) => {
    uuidOr404(req.params.id, 'customer');
    const r = (await pool.query('SELECT * FROM profiles WHERE workspace_id=$1 AND id=$2', [req.ws, req.params.id])).rows[0];
    if (!r) throw err(404, 'customer not found'); return r;
  };
  api.get('/api/profiles/:id/stream', async (req) => {
    const prof = await profileOr404(req), q = req.query || {}, limit = Math.min(parseInt(q.limit) || 100, 300);
    const ws = req.ws, id = prof.id, items = [];
    const before = q.before ? new Date(q.before) : null; if (before && isNaN(before)) throw err(400, 'bad before');
    const since = q.since ? new Date(q.since) : null; if (since && isNaN(since)) throw err(400, 'bad since');
    const W = (col) => { let w = ''; const p = []; if (before) { p.push(before.toISOString()); w += ` AND ${col} < $${p.length + 2}`; } if (since) { p.push(since.toISOString()); w += ` AND ${col} >= $${p.length + 2}`; } return { w, p }; };
    let x = W('at');
    for (const r of (await pool.query(`SELECT id,type,at,props,source FROM events WHERE workspace_id=$1 AND profile_id=$2${x.w} ORDER BY at DESC LIMIT 300`, [ws, id, ...x.p])).rows) items.push({ id: 'e' + r.id, kind: 'event', at: r.at, title: r.type, detail: r.source || '', props: maskDeep(r.props) });
    for (const r of (await pool.query(`SELECT id,total,at,items,source FROM orders WHERE workspace_id=$1 AND profile_id=$2${x.w} ORDER BY at DESC LIMIT 300`, [ws, id, ...x.p])).rows) items.push({ id: 'o' + r.id, kind: 'order', at: r.at, title: 'Order', detail: 'Total ' + r.total + (r.source ? ' via ' + r.source : ''), props: { items: Array.isArray(r.items) ? r.items.length : 0 } });
    for (const r of (await pool.query(`SELECT id,channel,message_ref,status,at,meta FROM sends WHERE workspace_id=$1 AND profile_id=$2${x.w} ORDER BY at DESC LIMIT 300`, [ws, id, ...x.p])).rows) {
      const m = r.meta || {};
      items.push({ id: 's' + r.id, kind: 'message', at: r.at, title: r.channel + ' message ' + r.status, detail: r.message_ref || '', received: { subject: m.subject || null, excerpt: m.excerpt || null, bodyHash: m.bodyHash || null, provider: m.provider || null } });
    }
    for (const r of (await pool.query(`SELECT id,channel,status,source,at,proof FROM consent_log WHERE workspace_id=$1 AND profile_id=$2${x.w} ORDER BY at DESC LIMIT 300`, [ws, id, ...x.p])).rows) items.push({ id: 'c' + r.id, kind: 'consent', at: r.at, title: r.channel + ' consent ' + r.status, detail: r.source || '', props: maskDeep(r.proof) });
    let list = items;
    if (q.kind) list = list.filter(i => i.kind === q.kind);
    if (q.q) { const t = String(q.q).toLowerCase(); list = list.filter(i => (i.title + ' ' + i.detail + ' ' + JSON.stringify(i.props || {})).toLowerCase().includes(t)); }
    list.sort((a, b) => new Date(b.at) - new Date(a.at));
    const more = list.length > limit; list = list.slice(0, limit);
    return { items: list, next_before: more ? new Date(list[list.length - 1].at).toISOString() : null };
  });
  api.get('/api/profiles/:id/notes', async (req) => { await profileOr404(req); return (await pool.query('SELECT id,body,actor,at FROM profile_notes WHERE workspace_id=$1 AND profile_id=$2 ORDER BY at DESC', [req.ws, req.params.id])).rows; });
  api.post('/api/profiles/:id/notes', async (req, reply) => {
    await profileOr404(req); const body = str((req.body || {}).body, 2000, 'The note');
    const r = await pool.query('INSERT INTO profile_notes(id,workspace_id,profile_id,body,actor) VALUES($1,$2,$3,$4,$5) RETURNING id,body,actor,at', [crypto.randomUUID(), req.ws, req.params.id, body, req.actor]);
    await A(req, 'profile.note', req.params.id, 'Added a note'); reply.code(201); return r.rows[0];
  });
  api.delete('/api/notes/:id', async (req) => {
    uuidOr404(req.params.id, 'note');
    const r = await pool.query('DELETE FROM profile_notes WHERE workspace_id=$1 AND id=$2 RETURNING profile_id', [req.ws, req.params.id]);
    if (!r.rows[0]) throw err(404, 'note not found'); await A(req, 'profile.note.remove', r.rows[0].profile_id, 'Removed a note'); return { ok: true };
  });
  const MOVE = ['events', 'orders', 'sends', 'consent_log'];
  api.post('/api/profiles/:id/merge', async (req) => {
    const keep = await profileOr404(req), ids = [...new Set(((req.body || {}).mergeIds || []).map(String))].filter(x => x !== keep.id);
    if (!ids.length || ids.length > 10) throw err(400, 'Pick 1 to 10 customers to merge in');
    ids.forEach(i => uuidOr404(i, 'customer'));
    const c = await pool.connect(), links = [];
    try {
      await c.query('BEGIN');
      await c.query('SELECT 1 FROM workspaces WHERE id=$1 FOR UPDATE', [req.ws]);
      let cur = (await c.query('SELECT * FROM profiles WHERE workspace_id=$1 AND id=$2', [req.ws, keep.id])).rows[0];
      for (const mid of ids) {
        const m = (await c.query('SELECT * FROM profiles WHERE workspace_id=$1 AND id=$2', [req.ws, mid])).rows[0];
        if (!m) throw err(404, 'customer not found');
        const moved = {}; for (const t of MOVE) moved[t] = (await c.query(`SELECT ${t === 'consent_log' ? 'id' : 'id'} FROM ${t} WHERE workspace_id=$1 AND profile_id=$2`, [req.ws, mid])).rows.map(r => r.id);
        const before = { external_ids: cur.external_ids, email: cur.email, phone: cur.phone, attrs: cur.attrs, consent: cur.consent };
        // The kept record wins; gaps are filled from the other. A person who unsubscribed anywhere stays unsubscribed.
        const consent = { ...m.consent, ...cur.consent };
        for (const [ch, st] of Object.entries({ ...m.consent, ...cur.consent })) if ([m.consent[ch], cur.consent[ch]].some(s => /unsub|revok|denied|withdrawn/i.test(String(s || '')))) consent[ch] = [m.consent[ch], cur.consent[ch]].find(s => /unsub|revok|denied|withdrawn/i.test(String(s || '')));
        /* P8-D: merge policy per field (newest wins by default, or the kept record, or the first value); the losing value is listed in the merge record */
        const pol = ((await c.query('SELECT policy FROM identity_rules WHERE workspace_id=$1', [req.ws])).rows[0] || {}).policy || { default: 'newest' };
        const attrsOut = { ...m.attrs, ...cur.attrs }, losers = [];
        for (const k of Object.keys(m.attrs || {})) {
          const av = (cur.attrs || {})[k], bv = m.attrs[k]; if (av === undefined || av === null || av === '' || bv === undefined || bv === null || bv === '' || JSON.stringify(av) === JSON.stringify(bv)) continue;
          const how = pol[k] || pol.default || 'newest', mNewer = new Date(m.updated_at) > new Date(cur.updated_at), win = how === 'newest' ? (mNewer ? bv : av) : av;
          attrsOut[k] = win; losers.push({ field: k, kept: win, lost: win === av ? bv : av, policy: how });
        }
        await c.query('UPDATE profiles SET external_ids=$3, email=COALESCE(email,$4), phone=COALESCE(phone,$5), attrs=$6, consent=$7, updated_at=now() WHERE workspace_id=$1 AND id=$2',
          [req.ws, keep.id, JSON.stringify({ ...m.external_ids, ...cur.external_ids }), m.email, m.phone, JSON.stringify(attrsOut), JSON.stringify(consent)]);
        for (const t of MOVE) await c.query(`UPDATE ${t} SET profile_id=$3 WHERE workspace_id=$1 AND profile_id=$2`, [req.ws, mid, keep.id]);
        await c.query('UPDATE profile_notes SET profile_id=$3 WHERE workspace_id=$1 AND profile_id=$2', [req.ws, mid, keep.id]);
        await c.query('DELETE FROM profiles WHERE workspace_id=$1 AND id=$2', [req.ws, mid]);
        const link = crypto.randomUUID();
        await c.query('INSERT INTO identity_links(id,workspace_id,keep_id,merged_id,snapshot,actor) VALUES($1,$2,$3,$4,$5,$6)', [link, req.ws, keep.id, mid, JSON.stringify({ merged: m, keepBefore: before, moved, losers }), req.actor]);
        links.push(link);
        cur = (await c.query('SELECT * FROM profiles WHERE workspace_id=$1 AND id=$2', [req.ws, keep.id])).rows[0];
      }
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    await A(req, 'identity.merge', keep.id, 'Merged ' + ids.length + ' customer record' + (ids.length === 1 ? '' : 's') + ' into one');
    return { ok: true, keepId: keep.id, links };
  });
  api.post('/api/identity/:linkId/split', async (req) => {
    uuidOr404(req.params.linkId, 'merge');
    const l = (await pool.query('SELECT * FROM identity_links WHERE workspace_id=$1 AND id=$2', [req.ws, req.params.linkId])).rows[0];
    if (!l) throw err(404, 'merge not found'); if (l.undone_at) throw err(409, 'That merge was already undone');
    const s = l.snapshot, m = s.merged, c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('INSERT INTO profiles(id,workspace_id,external_ids,email,phone,attrs,consent,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,now())', [m.id, req.ws, JSON.stringify(m.external_ids), m.email, m.phone, JSON.stringify(m.attrs), JSON.stringify(m.consent), m.created_at]);
      for (const t of MOVE) if ((s.moved[t] || []).length) await c.query(`UPDATE ${t} SET profile_id=$3 WHERE workspace_id=$1 AND id = ANY($2::${t === 'consent_log' ? 'bigint' : 'uuid'}[])`, [req.ws, s.moved[t], m.id]);
      const kb = s.keepBefore; await c.query('UPDATE profiles SET external_ids=$3, email=$4, phone=$5, attrs=$6, consent=$7, updated_at=now() WHERE workspace_id=$1 AND id=$2', [req.ws, l.keep_id, JSON.stringify(kb.external_ids), kb.email, kb.phone, JSON.stringify(kb.attrs), JSON.stringify(kb.consent)]);
      await c.query('UPDATE identity_links SET undone_at=now() WHERE id=$1', [l.id]);
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK'); if (e.code === '23505') throw err(409, 'That customer record already exists again'); throw e; } finally { c.release(); }
    await A(req, 'identity.split', l.keep_id, 'Split a merged customer record back apart'); return { ok: true, restoredId: m.id, keepId: l.keep_id };
  });
  api.get('/api/identity/links', async (req) => (await pool.query('SELECT id,keep_id,merged_id,actor,at,undone_at,snapshot->\'losers\' AS losers FROM identity_links WHERE workspace_id=$1 ORDER BY at DESC LIMIT 200', [req.ws])).rows);
  api.get('/api/identity/candidates', async (req) => {
    const rows = (await pool.query(`SELECT lower(email) k, array_agg(id ORDER BY created_at) ids, 'email' basis FROM profiles WHERE workspace_id=$1 AND email IS NOT NULL GROUP BY lower(email) HAVING count(*)>1
      UNION ALL SELECT phone k, array_agg(id ORDER BY created_at), 'phone' FROM profiles WHERE workspace_id=$1 AND phone IS NOT NULL GROUP BY phone HAVING count(*)>1 LIMIT 100`, [req.ws])).rows;
    return rows.map(r => ({ basis: r.basis, ids: r.ids, hint: maskStr(r.k) }));
  });
  api.post('/api/profiles/:id/gdpr', async (req) => {
    const prof = await profileOr404(req), action = (req.body || {}).action;
    if (!['export', 'erase'].includes(action)) throw err(400, 'action must be export or erase');
    const ws = req.ws, id = prof.id, by = t => pool.query(`SELECT * FROM ${t} WHERE workspace_id=$1 AND profile_id=$2`, [ws, id]).then(r => r.rows);
    if (action === 'export') {
      await A(req, 'dsar.export', id, 'Exported one customer’s data');
      return { profile: prof, events: await by('events'), orders: await by('orders'), consent_log: await by('consent_log'), sends: await by('sends'), notes: await by('profile_notes') };
    }
    const del = {}; for (const t of ['events', 'orders', 'sends', 'consent_log', 'profile_notes']) del[t] = (await pool.query(`DELETE FROM ${t} WHERE workspace_id=$1 AND profile_id=$2`, [ws, id])).rowCount;
    const ctx = makeCtxFor(req);   // keep a do-not-contact record so erased people are not re-imported and mailed
    if (prof.email) { await ctx.suppress({ channel: 'email', address: prof.email, reason: 'dsar-erase' }); del.consent_log += (await pool.query('DELETE FROM consent_log WHERE workspace_id=$1 AND lower(address)=lower($2)', [ws, prof.email])).rowCount; }
    if (prof.phone) await ctx.suppress({ channel: 'sms', address: prof.phone, reason: 'dsar-erase' });
    await pool.query('DELETE FROM identity_links WHERE workspace_id=$1 AND (keep_id=$2 OR merged_id=$2)', [ws, id]);
    del.profiles = (await pool.query('DELETE FROM profiles WHERE workspace_id=$1 AND id=$2', [ws, id])).rowCount;
    await A(req, 'dsar.erase', id, 'Erased one customer'); return { erased: del };
  });

  /* ---------- connections and data ---------- */
  api.get('/api/admin/mappings/:connector', async (req) => ({ connector: req.params.connector, fields: ((await doc(req.ws, 'mapping', req.params.connector)) || {}).fields || [] }));
  api.put('/api/admin/mappings/:connector', async (req) => {
    const list = (req.body || {}).fields; if (!Array.isArray(list) || list.length > 100) throw err(400, 'fields must be a list of up to 100 mappings');
    const TR = ['none', 'lowercase', 'uppercase', 'trim', 'number', 'date'], seen = new Set();
    const fields = list.map(f => {
      const from = str(f && f.from, 80, 'Each mapping needs a source field'), to = str(f && f.to, 80, 'Each mapping needs a target field');
      if (!/^[a-z][a-z0-9_]*$/i.test(to)) throw err(400, 'Target fields use letters, numbers and _ only: ' + to);
      if (seen.has(to)) throw err(400, 'Two fields map to ' + to); seen.add(to);
      const tr = f.transform || 'none'; if (!TR.includes(tr)) throw err(400, 'transform must be one of ' + TR.join(', '));
      return { from, to, transform: tr };
    });
    await putDoc(req.ws, 'mapping', String(req.params.connector).slice(0, 60), { fields }); await A(req, 'mapping.update', req.params.connector, 'Saved ' + fields.length + ' field mappings for ' + req.params.connector); return { connector: req.params.connector, fields };
  });
  api.get('/api/admin/schedules', async (req) => {
    const conns = (await pool.query('SELECT id,provider,status,last_sync_at FROM connections WHERE workspace_id=$1 ORDER BY provider', [req.ws])).rows;
    const sch = Object.fromEntries((await docs(req.ws, 'schedule')).map(d => [d.key, d.data]));
    return conns.map(c => { const s = sch[c.provider] || { everyHours: null, paused: false }; const next = s.everyHours && !s.paused ? new Date((c.last_sync_at ? new Date(c.last_sync_at).getTime() : Date.now()) + s.everyHours * 3600000).toISOString() : null; return { connectionId: c.id, connector: c.provider, status: c.status, last_sync_at: c.last_sync_at, everyHours: s.everyHours || null, paused: !!s.paused, next_run_at: next }; });
  });
  api.put('/api/admin/schedules/:connector', async (req) => {
    const b = req.body || {}, h = b.everyHours === null || b.everyHours === '' ? null : Number(b.everyHours);
    if (h !== null && !SCHEDULE_HOURS.includes(h)) throw err(400, 'everyHours must be one of ' + SCHEDULE_HOURS.join(', ') + ' or empty for manual only');
    if (!(await pool.query('SELECT 1 FROM connections WHERE workspace_id=$1 AND provider=$2', [req.ws, req.params.connector])).rows[0]) throw err(404, 'Connect it first');
    const d = { everyHours: h, paused: !!b.paused }; await putDoc(req.ws, 'schedule', req.params.connector, d);
    await A(req, 'schedule.update', req.params.connector, req.params.connector + ': ' + (h ? 'every ' + h + ' hours' + (d.paused ? ' (paused)' : '') : 'manual only')); return d;
  });
  api.post('/api/admin/backfill', async (req) => {
    needKeyOk(); const b = req.body || {}, since = new Date(b.since);
    if (isNaN(since) || since > new Date()) throw err(400, 'Pick a start date in the past');
    if (Date.now() - since.getTime() > 3 * 365 * 86400000) throw err(400, 'Backfill reaches back at most 3 years');
    const conn = (await pool.query('SELECT * FROM connections WHERE workspace_id=$1 AND (id::text=$2 OR provider=$2)', [req.ws, String(b.connectionId || b.connector || '')])).rows[0];
    if (!conn) throw err(404, 'connection not found');
    const cfg = { ...(conn.config || {}), since: since.toISOString(), backfill: true };
    const r = await adm.syncOne(req.ws, { ...conn, config: cfg });
    await A(req, 'backfill.run', conn.id, conn.provider + ' backfill from ' + since.toISOString().slice(0, 10) + (r.ok ? ' done' : ' failed'));
    return { ok: r.ok, counts: r.counts, error: r.error, since: since.toISOString() };
  });
  function needKeyOk() { if (!box) throw err(503, 'Server has no SECRET_KEY configured'); }
  api.get('/api/admin/errors', async (req) => {
    const st = req.query.state, p = [req.ws]; let w = 'workspace_id=$1'; if (st) { p.push(String(st)); w += ' AND state=$2'; }
    const rows = (await pool.query(`SELECT id,source,kind,message,payload,state,retries,at,resolved_at FROM ingest_errors WHERE ${w} ORDER BY at DESC LIMIT 200`, p)).rows;
    return { items: rows.map(r => ({ ...r, payload: maskDeep(r.payload) })), open: rows.filter(r => r.state === 'open').length };
  });
  api.post('/api/admin/errors/:id/retry', async (req) => {
    uuidOr404(req.params.id, 'error');
    const e = (await pool.query('SELECT * FROM ingest_errors WHERE workspace_id=$1 AND id=$2', [req.ws, req.params.id])).rows[0];
    if (!e) throw err(404, 'error not found'); if (e.state === 'resolved' || e.state === 'dropped') throw err(409, 'That one is already closed');
    let ok = false, msg = null;
    try {
      if (e.kind === 'event') {
        const b = e.payload || {}; if (typeof b.type !== 'string' || !b.type) throw new Error('The event has no type, so it can’t be retried. Drop it.');
        const ctx = makeCtxFor(req); let pid = b.profile_id || null;
        if (!pid && b.profile && (b.profile.email || b.profile.phone)) pid = await ctx.upsertProfile({ email: b.profile.email, phone: b.profile.phone, attrs: b.profile.attrs || {} });
        await ctx.insertEvent({ profileId: pid, type: b.type, at: b.at, props: b.props || {}, source: b.source || 'retry' }); ok = true;
      } else if (e.kind === 'sync') {
        needKeyOk(); const conn = (await pool.query('SELECT * FROM connections WHERE workspace_id=$1 AND id=$2', [req.ws, (e.payload || {}).connectionId])).rows[0];
        if (!conn) throw new Error('The connection was removed.');
        const r = await adm.syncOne(req.ws, conn); ok = r.ok; msg = r.error;
        // syncOne records a fresh error on failure; fold it into this one so the queue doesn't grow on every retry
        if (!ok) await pool.query("DELETE FROM ingest_errors WHERE workspace_id=$1 AND id<>$2 AND kind='sync' AND payload->>'connectionId'=$3 AND state='open' AND at > now() - interval '1 minute'", [req.ws, e.id, conn.id]);
      } else throw new Error('Nothing to retry for this kind. Drop it once you’ve looked at it.');
    } catch (x) { msg = String(x.message || x).slice(0, 300); }
    await pool.query('UPDATE ingest_errors SET retries=retries+1, state=$3, message=COALESCE($4,message), resolved_at=CASE WHEN $3=\'resolved\' THEN now() ELSE NULL END WHERE workspace_id=$1 AND id=$2', [req.ws, e.id, ok ? 'resolved' : 'open', ok ? null : msg]);
    await A(req, 'error.retry', e.id, (ok ? 'Retried and fixed: ' : 'Retried, still failing: ') + e.kind); return { ok, state: ok ? 'resolved' : 'open', message: ok ? null : msg };
  });
  api.post('/api/admin/errors/:id/drop', async (req) => {
    uuidOr404(req.params.id, 'error');
    const r = await pool.query("UPDATE ingest_errors SET state='dropped', resolved_at=now() WHERE workspace_id=$1 AND id=$2 AND state='open' RETURNING id", [req.ws, req.params.id]);
    if (!r.rows[0]) throw err(404, 'error not found or already closed'); await A(req, 'error.drop', req.params.id, 'Dropped an error'); return { ok: true };
  });
  api.get('/api/admin/webhooks/inbox', async (req) => {
    const p = [req.ws]; let w = 'workspace_id=$1'; if (req.query.provider) { p.push(String(req.query.provider)); w += ' AND provider=$2'; }
    return (await pool.query(`SELECT id,provider,verified,status,headers,payload,at FROM webhook_inbox WHERE ${w} ORDER BY at DESC LIMIT 50`, p)).rows;
  });
  api.get('/api/admin/data-model', async (req) => {
    const defs = await docs(req.ws, 'datadef');
    const seenE = (await pool.query('SELECT type, count(*)::int count FROM events WHERE workspace_id=$1 GROUP BY type', [req.ws])).rows;
    const seenA = (await pool.query('SELECT k key, count(*)::int count FROM profiles, jsonb_object_keys(attrs) k WHERE workspace_id=$1 GROUP BY k', [req.ws])).rows;
    const items = defs.map(d => ({ id: d.key, ...d.data }));
    const defined = new Set(items.map(i => i.kind + ':' + i.name));
    return { defs: items, undefined: { events: seenE.filter(e => !defined.has('event:' + e.type)), attributes: seenA.filter(a => !defined.has('attribute:' + a.key)) } };
  });
  api.put('/api/admin/data-model', async (req) => {
    const b = req.body || {}, kind = b.kind, name = String(b.name || '').trim();
    if (!['event', 'attribute'].includes(kind)) throw err(400, 'kind must be event or attribute');
    if (!/^[a-z][a-z0-9_]{0,59}$/i.test(name)) throw err(400, 'Names use letters, numbers and _ (up to 60), starting with a letter');
    const TY = ['text', 'number', 'boolean', 'date', 'list'];
    const d = { kind, name, description: String(b.description || '').slice(0, 300), type: kind === 'attribute' ? (TY.includes(b.type) ? b.type : 'text') : undefined, pii: !!b.pii,
      properties: kind === 'event' ? (Array.isArray(b.properties) ? b.properties.slice(0, 30).map(x => ({ name: String(x.name || '').slice(0, 60), type: TY.includes(x.type) ? x.type : 'text', required: !!x.required })).filter(x => /^[a-z][a-z0-9_]*$/i.test(x.name)) : []) : undefined };
    await putDoc(req.ws, 'datadef', kind + ':' + name, d); await A(req, 'datamodel.update', kind + ':' + name, 'Defined ' + kind + ' ' + name); return d;
  });
  api.delete('/api/admin/data-model/:kind/:name', async (req) => {
    const r = await pool.query("DELETE FROM admin_docs WHERE workspace_id=$1 AND kind='datadef' AND key=$2", [req.ws, req.params.kind + ':' + req.params.name]);
    if (!r.rowCount) throw err(404, 'definition not found'); await A(req, 'datamodel.remove', req.params.name, 'Removed a definition'); return { ok: true };
  });
  api.get('/api/admin/import-templates', async (req) => (await docs(req.ws, 'template')).map(d => ({ id: d.key, ...d.data })));
  api.post('/api/admin/import-templates', async (req, reply) => {
    const b = req.body || {}, name = str(b.name, 80, 'name'), m = b.mapping;
    if (!m || typeof m !== 'object' || Array.isArray(m) || Object.keys(m).length > 100) throw err(400, 'mapping must be an object of CSV column to field');
    const ROLES = ['email', 'phone', 'consent', 'attr', 'skip'], map = {};
    for (const [col, role] of Object.entries(m)) { if (!ROLES.includes(role)) throw err(400, 'Each column maps to email, phone, consent, attr or skip'); map[String(col).slice(0, 100)] = role; }
    const id = crypto.randomUUID(); await putDoc(req.ws, 'template', id, { name, mapping: map, consentDefault: b.consentDefault || null });
    await A(req, 'template.save', id, 'Saved import template "' + name + '"'); reply.code(201); return { id, name, mapping: map };
  });
  api.delete('/api/admin/import-templates/:id', async (req) => {
    const r = await pool.query("DELETE FROM admin_docs WHERE workspace_id=$1 AND kind='template' AND key=$2", [req.ws, req.params.id]);
    if (!r.rowCount) throw err(404, 'template not found'); await A(req, 'template.remove', req.params.id, 'Removed an import template'); return { ok: true };
  });
}
module.exports = { create, mount, PERMS, permFor, maskDeep, LIMITS };
