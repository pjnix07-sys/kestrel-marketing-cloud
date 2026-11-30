'use strict';
// Phase 7 lane N3: developer platform. Scoped API keys (shown once, rolled with overlap) and outbound webhooks (signed, retried,
// with a delivery log). Routes live in the owner-authenticated scope; keys and webhook secrets are never returned after creation.
//   Keys:      GET/POST /api/keys, POST /api/keys/:id/roll, DELETE /api/keys/:id
//   Webhooks:  GET/POST /api/webhooks, PATCH/DELETE /api/webhooks/:id, POST /api/webhooks/:id/test, POST /api/webhooks/:id/roll,
//              GET /api/webhooks/deliveries, POST /api/webhooks/deliveries/:id/resend, GET /api/webhooks/events
// Signature header:  MC-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>[,v1=<same with the previous secret>]
const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const C = require('./crypto');

const SCOPES = ['read', 'events:write', 'profiles:write', 'consent:write'];
const EVENTS = ['event.tracked', 'consent.changed', 'suppression.changed', 'connection.changed', 'send.completed', 'profiles.imported', 'audit.entry', 'webhook.test', 'form.submitted', 'form.spam', 'form.closed' /* P8-C */];
const BACKOFF_S = [60, 300, 1800, 7200, 21600, 43200, 86400];   // after attempt 1..7; the 8th failure gives up
const MAX_ATTEMPTS = BACKOFF_S.length + 1;
const MAX_OVERLAP_H = 168;
const UUID = /^[0-9a-f-]{36}$/i;

// What an API key may call. Anything not listed is for people (owner/editor tokens) only.
function scopeFor(method, url) {
  if (method === 'GET') return /^\/api\/(tokens|keys|webhooks)(\/|$)/.test(url) ? null : 'read';
  if (url === '/api/events' || url === '/api/events/batch') return 'events:write';
  if (url === '/api/profiles/import') return 'profiles:write';
  if (url === '/api/consent' || url === '/api/suppressions') return 'consent:write';
  return null;
}
const actionToEvent = a => a === 'event.track' ? 'event.tracked' : /^consent\./.test(a) ? 'consent.changed' : /^suppression\./.test(a) ? 'suppression.changed'
  : /^connection\./.test(a) ? 'connection.changed' : /^send\.(bulk|test)$/.test(a) ? 'send.completed' : a === 'profiles.import' ? 'profiles.imported' : null;

function privateHost(h) {
  h = String(h).toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) return true;
  if (net.isIPv4(h)) { const [a, b] = h.split('.').map(Number); return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127); }
  if (net.isIPv6(h)) return h === '::1' || h === '::' || /^f[cd]/.test(h) || /^fe80/.test(h) || /^::ffff:/.test(h);
  return false;
}
function create({ pool, box, production = false, fetchImpl = null, now = () => Date.now() }) {
  const st = { fetch: fetchImpl };
  const sign = (secret, t, body) => crypto.createHmac('sha256', secret).update(t + '.' + body).digest('hex');
  const newSecret = () => 'whsec_' + crypto.randomBytes(24).toString('base64url');
  const checkUrl = (u, err) => {
    let x; try { x = new URL(String(u)); } catch (e) { throw err(400, 'That doesn’t look like a web address.'); }
    if (x.protocol !== 'https:' && !(x.protocol === 'http:' && !production)) throw err(400, 'Webhook addresses must start with https://.');
    if (x.username || x.password) throw err(400, 'Leave the user name and password out of the address.');
    if (production && privateHost(x.hostname)) throw err(400, 'That address points inside a private network, which webhooks can’t reach.');
    return x.toString().slice(0, 500);
  };

  async function attempt(id) {
    const d = (await pool.query('SELECT * FROM webhook_deliveries WHERE id=$1', [id])).rows[0];
    if (!d) return null;
    const ep = (await pool.query('SELECT * FROM webhook_endpoints WHERE id=$1', [d.endpoint_id])).rows[0];
    const t0 = now();
    let status = null, error = null, snippet = null;
    if (!ep || !ep.enabled) error = 'The endpoint is turned off.';
    else {
      const body = JSON.stringify({ id: d.event_id, type: d.event_type, created: new Date(d.created_at).toISOString(), test: d.test, data: d.payload });
      const t = String(Math.floor(t0 / 1000)), secret = box.decrypt(ep.secret_enc).secret;
      let sig = 't=' + t + ',v1=' + sign(secret, t, body);
      if (ep.secret_prev_enc && ep.secret_prev_expires && new Date(ep.secret_prev_expires).getTime() > t0) sig += ',v1=' + sign(box.decrypt(ep.secret_prev_enc).secret, t, body);
      try {
        if (production) { const host = new URL(ep.url).hostname; const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }); if (addrs.some(a => privateHost(a.address))) throw new Error('The address resolves to a private network.'); }
        const f = st.fetch || globalThis.fetch;
        const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 10000);
        try {
          const r = await f(ep.url, { method: 'POST', redirect: 'manual', signal: ac.signal, body, headers: { 'content-type': 'application/json', 'user-agent': 'MarketingCloud-Webhooks/1', 'mc-signature': sig, 'mc-event-id': d.event_id, 'mc-event-type': d.event_type } });
          status = r.status; snippet = String(await r.text().catch(() => '')).slice(0, 300);
          if (status >= 300 && status < 400) error = 'The endpoint redirected (' + status + '). Webhooks don’t follow redirects; use the final address.';
          else if (status >= 400) error = 'The endpoint answered ' + status + '.';
        } finally { clearTimeout(timer); }
      } catch (e) { error = String(e && e.name === 'AbortError' ? 'The endpoint took longer than 10 seconds.' : (e && e.message) || e).slice(0, 300); }
      d.last_signature = sig.replace(/v1=[0-9a-f]+/g, 'v1=…');
    }
    const ok = status !== null && status >= 200 && status < 300 && !error, attempts = d.attempts + 1;
    let next = null, ds = 'delivered';
    if (!ok) { if (attempts >= MAX_ATTEMPTS) ds = 'failed'; else { ds = 'pending'; next = new Date(t0 + BACKOFF_S[attempts - 1] * 1000).toISOString(); } }
    await pool.query('UPDATE webhook_deliveries SET status=$2, attempts=$3, next_retry_at=$4, last_status=$5, last_error=$6, last_response=$7, last_signature=$8, last_attempt_at=$9, delivered_at=$10 WHERE id=$1',
      [id, ds, attempts, next, status, ok ? null : error, snippet, d.last_signature || null, new Date(t0).toISOString(), ok ? new Date(t0).toISOString() : null]);
    return (await pool.query('SELECT * FROM webhook_deliveries WHERE id=$1', [id])).rows[0];
  }
  // Queue one delivery per subscribed endpoint, then try each once now. Never throws: a webhook problem must not break the request.
  async function emit(ws, type, data, opts = {}) {
    try {
      const eps = (await pool.query("SELECT id FROM webhook_endpoints WHERE workspace_id=$1 AND enabled AND ($2 = ANY(events) OR '*' = ANY(events))", [ws, type])).rows;
      const ids = [];
      for (const ep of eps) {
        const id = crypto.randomUUID();
        await pool.query('INSERT INTO webhook_deliveries(id,workspace_id,endpoint_id,event_id,event_type,payload,test,next_retry_at) VALUES($1,$2,$3,$4,$5,$6,$7,now())', [id, ws, ep.id, crypto.randomUUID(), type, JSON.stringify(data || {}), !!opts.test]);
        ids.push(id);
      }
      if (opts.wait) for (const id of ids) await attempt(id); else ids.forEach(id => attempt(id).catch(() => {}));
      return ids.length;
    } catch (e) { return 0; }
  }
  // The retry worker: everything pending whose time has come. Called every 15 seconds by the server and directly by tests.
  async function processDue(at) {
    const rows = (await pool.query("SELECT id FROM webhook_deliveries WHERE status='pending' AND next_retry_at <= $1 ORDER BY next_retry_at LIMIT 50", [new Date(at === undefined ? now() : at).toISOString()])).rows;
    for (const r of rows) await attempt(r.id);
    return rows.length;
  }
  return { emit, attempt, processDue, checkUrl, setFetch: f => { st.fetch = f; }, newSecret, sign };
}

function mountApi(api, { pool, box, dp, err, A, needKey }) {
  const ownerOnly = req => { if (req.role !== 'owner') throw err(403, 'Only an owner can manage developer settings'); };
  const prefixOf = k => k.slice(0, 12);
  const keyPub = r => ({ id: r.id, label: r.label, prefix: r.prefix, scopes: r.scopes, created_at: r.created_at, last_used_at: r.last_used_at, expires_at: r.expires_at, revoked_at: r.revoked_at,
    status: r.revoked_at ? 'revoked' : (r.expires_at && new Date(r.expires_at) <= new Date() ? 'expired' : (r.expires_at ? 'rolling' : 'active')) });
  const cleanScopes = s => { if (!Array.isArray(s) || !s.length) throw err(400, 'Pick at least one scope.'); const u = [...new Set(s.map(String))]; const bad = u.find(x => !SCOPES.includes(x)); if (bad) throw err(400, 'Unknown scope: ' + bad + '. Scopes are ' + SCOPES.join(', ') + '.'); return u; };
  const overlapH = v => { const h = v === undefined || v === null ? 24 : Number(v); if (!(h >= 0 && h <= MAX_OVERLAP_H)) throw err(400, 'The overlap can be 0 to ' + MAX_OVERLAP_H + ' hours (7 days).'); return h; };

  /* ---- API keys ---- */
  api.get('/api/keys', async (req) => { ownerOnly(req); return (await pool.query('SELECT * FROM api_keys WHERE workspace_id=$1 ORDER BY created_at, id', [req.ws])).rows.map(keyPub); });
  async function makeKey(ws, label, scopes, expiresAt) {
    const key = 'mck_' + crypto.randomBytes(32).toString('base64url'), id = crypto.randomUUID();
    const r = await pool.query('INSERT INTO api_keys(id,workspace_id,label,prefix,hash,scopes,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *', [id, ws, label, prefixOf(key), C.sha256(key), scopes, expiresAt || null]);
    return { ...keyPub(r.rows[0]), key, note: 'Copy this key now; it is not shown again.' };
  }
  api.post('/api/keys', async (req, reply) => {
    ownerOnly(req);
    const b = req.body || {}, label = String(b.label || '').trim().slice(0, 80);
    if (!label) throw err(400, 'label is required');
    const scopes = cleanScopes(b.scopes);
    if ((await pool.query('SELECT count(*)::int n FROM api_keys WHERE workspace_id=$1 AND revoked_at IS NULL', [req.ws])).rows[0].n >= 50) throw err(409, 'Too many keys; revoke some first');
    const out = await makeKey(req.ws, label, scopes, null);
    await A(req, 'key.create', out.id, 'Created API key "' + label + '" (' + scopes.join(', ') + ')');
    reply.code(201); return out;
  });
  api.post('/api/keys/:id/roll', async (req, reply) => {
    ownerOnly(req);
    if (!UUID.test(req.params.id)) throw err(404, 'key not found');
    const h = overlapH((req.body || {}).overlapHours);
    const old = (await pool.query('SELECT * FROM api_keys WHERE workspace_id=$1 AND id=$2 AND revoked_at IS NULL', [req.ws, req.params.id])).rows[0];
    if (!old) throw err(404, 'key not found');
    if (old.expires_at) throw err(409, 'This key is already being replaced.');
    const out = await makeKey(req.ws, old.label, old.scopes, null);
    await pool.query("UPDATE api_keys SET expires_at=now() + ($3 || ' hours')::interval, rolled_to=$4 WHERE workspace_id=$1 AND id=$2", [req.ws, old.id, String(h), out.id]);
    await A(req, 'key.roll', old.id, 'Rolled API key "' + old.label + '"; the old one works for ' + h + ' more hours');
    reply.code(201); return { ...out, old_key: keyPub((await pool.query('SELECT * FROM api_keys WHERE id=$1', [old.id])).rows[0]) };
  });
  api.delete('/api/keys/:id', async (req) => {
    ownerOnly(req);
    if (!UUID.test(req.params.id)) throw err(404, 'key not found');
    const r = await pool.query('UPDATE api_keys SET revoked_at=now() WHERE workspace_id=$1 AND id=$2 AND revoked_at IS NULL RETURNING label', [req.ws, req.params.id]);
    if (!r.rows[0]) throw err(404, 'key not found');
    await A(req, 'key.revoke', req.params.id, 'Revoked API key "' + r.rows[0].label + '"');
    return { ok: true };
  });

  /* ---- webhooks ---- */
  const epPub = r => ({ id: r.id, url: r.url, description: r.description, events: r.events, enabled: r.enabled, secret_hint: r.secret_hint, created_at: r.created_at,
    rolling_until: r.secret_prev_expires && new Date(r.secret_prev_expires) > new Date() ? r.secret_prev_expires : null });
  const cleanEvents = e => { if (!Array.isArray(e) || !e.length) throw err(400, 'Pick at least one event.'); const u = [...new Set(e.map(String))]; const bad = u.find(x => x !== '*' && !EVENTS.includes(x)); if (bad) throw err(400, 'Unknown event: ' + bad); return u; };
  const delPub = r => ({ id: r.id, endpoint_id: r.endpoint_id, event_id: r.event_id, event_type: r.event_type, test: r.test, status: r.status, attempts: r.attempts, max_attempts: MAX_ATTEMPTS,
    next_retry_at: r.status === 'pending' ? r.next_retry_at : null, last_status: r.last_status, last_error: r.last_error, response: r.last_response, signature: r.last_signature, request: { type: r.event_type, data: r.payload },
    resends: r.resends, created_at: r.created_at, last_attempt_at: r.last_attempt_at, delivered_at: r.delivered_at });
  api.get('/api/webhooks/events', async () => ({ events: EVENTS, scopes: SCOPES, backoff_seconds: BACKOFF_S, max_attempts: MAX_ATTEMPTS }));
  api.get('/api/webhooks', async (req) => { ownerOnly(req); return (await pool.query('SELECT * FROM webhook_endpoints WHERE workspace_id=$1 ORDER BY created_at, id', [req.ws])).rows.map(epPub); });
  api.post('/api/webhooks', async (req, reply) => {
    ownerOnly(req); needKey();
    const b = req.body || {}, url = dp.checkUrl(b.url, err), events = cleanEvents(b.events);
    if ((await pool.query('SELECT count(*)::int n FROM webhook_endpoints WHERE workspace_id=$1', [req.ws])).rows[0].n >= 20) throw err(409, 'Too many endpoints; remove some first');
    const secret = dp.newSecret(), id = crypto.randomUUID();
    const r = await pool.query('INSERT INTO webhook_endpoints(id,workspace_id,url,description,events,secret_enc,secret_hint) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *', [id, req.ws, url, String(b.description || '').slice(0, 200) || null, events, box.encrypt({ secret }), secret.slice(-4)]);
    await A(req, 'webhook.create', id, 'Added webhook endpoint ' + url);
    reply.code(201); return { ...epPub(r.rows[0]), secret, note: 'Copy this signing secret now; it is not shown again.' };
  });
  api.patch('/api/webhooks/:id', async (req) => {
    ownerOnly(req);
    if (!UUID.test(req.params.id)) throw err(404, 'endpoint not found');
    const b = req.body || {}, sets = [], p = [req.ws, req.params.id];
    if (b.url !== undefined) { p.push(dp.checkUrl(b.url, err)); sets.push('url=$' + p.length); }
    if (b.events !== undefined) { p.push(cleanEvents(b.events)); sets.push('events=$' + p.length); }
    if (b.enabled !== undefined) { p.push(!!b.enabled); sets.push('enabled=$' + p.length); }
    if (b.description !== undefined) { p.push(String(b.description || '').slice(0, 200) || null); sets.push('description=$' + p.length); }
    if (!sets.length) throw err(400, 'Nothing to change.');
    const r = await pool.query('UPDATE webhook_endpoints SET ' + sets.join(',') + ' WHERE workspace_id=$1 AND id=$2 RETURNING *', p);
    if (!r.rows[0]) throw err(404, 'endpoint not found');
    await A(req, 'webhook.update', req.params.id, 'Changed webhook endpoint ' + r.rows[0].url);
    return epPub(r.rows[0]);
  });
  api.delete('/api/webhooks/:id', async (req) => {
    ownerOnly(req);
    if (!UUID.test(req.params.id)) throw err(404, 'endpoint not found');
    const r = await pool.query('DELETE FROM webhook_endpoints WHERE workspace_id=$1 AND id=$2 RETURNING url', [req.ws, req.params.id]);
    if (!r.rows[0]) throw err(404, 'endpoint not found');
    await A(req, 'webhook.delete', req.params.id, 'Removed webhook endpoint ' + r.rows[0].url);
    return { ok: true };
  });
  api.post('/api/webhooks/:id/roll', async (req) => {
    ownerOnly(req); needKey();
    if (!UUID.test(req.params.id)) throw err(404, 'endpoint not found');
    const h = overlapH((req.body || {}).overlapHours), ep = (await pool.query('SELECT * FROM webhook_endpoints WHERE workspace_id=$1 AND id=$2', [req.ws, req.params.id])).rows[0];
    if (!ep) throw err(404, 'endpoint not found');
    const secret = dp.newSecret();
    const r = await pool.query("UPDATE webhook_endpoints SET secret_prev_enc=secret_enc, secret_prev_expires=now() + ($3 || ' hours')::interval, secret_enc=$4, secret_hint=$5 WHERE workspace_id=$1 AND id=$2 RETURNING *", [req.ws, ep.id, String(h), box.encrypt({ secret }), secret.slice(-4)]);
    await A(req, 'webhook.roll', ep.id, 'Rolled the signing secret for ' + ep.url + '; the old one signs too for ' + h + ' more hours');
    return { ...epPub(r.rows[0]), secret, note: 'Copy this signing secret now; it is not shown again. Both secrets sign requests until ' + new Date(r.rows[0].secret_prev_expires).toISOString() + '.' };
  });
  api.post('/api/webhooks/:id/test', async (req) => {
    ownerOnly(req); needKey();
    if (!UUID.test(req.params.id)) throw err(404, 'endpoint not found');
    const ep = (await pool.query('SELECT * FROM webhook_endpoints WHERE workspace_id=$1 AND id=$2', [req.ws, req.params.id])).rows[0];
    if (!ep) throw err(404, 'endpoint not found');
    const id = crypto.randomUUID();
    await pool.query('INSERT INTO webhook_deliveries(id,workspace_id,endpoint_id,event_id,event_type,payload,test,next_retry_at) VALUES($1,$2,$3,$4,$5,$6,true,now())', [id, req.ws, ep.id, crypto.randomUUID(), 'webhook.test', JSON.stringify({ message: 'This is a test event from Marketing Cloud.' })]);
    return delPub(await dp.attempt(id));
  });
  api.get('/api/webhooks/deliveries', async (req) => {
    ownerOnly(req);
    const p = [req.ws], q = req.query || {}; let w = 'workspace_id=$1';
    if (q.endpoint) { if (!UUID.test(q.endpoint)) throw err(400, 'bad endpoint'); p.push(q.endpoint); w += ' AND endpoint_id=$' + p.length; }
    if (q.status) { if (!['pending', 'delivered', 'failed'].includes(q.status)) throw err(400, 'status is pending, delivered or failed'); p.push(q.status); w += ' AND status=$' + p.length; }
    p.push(Math.min(parseInt(q.limit) || 50, 200));
    return (await pool.query('SELECT * FROM webhook_deliveries WHERE ' + w + ' ORDER BY created_at DESC, id LIMIT $' + p.length, p)).rows.map(delPub);
  });
  api.post('/api/webhooks/deliveries/:id/resend', async (req) => {
    ownerOnly(req); needKey();
    if (!UUID.test(req.params.id)) throw err(404, 'delivery not found');
    const r = await pool.query("UPDATE webhook_deliveries SET resends=resends+1, status='pending', attempts=LEAST(attempts, $3) WHERE workspace_id=$1 AND id=$2 RETURNING id", [req.ws, req.params.id, MAX_ATTEMPTS - 1]);
    if (!r.rows[0]) throw err(404, 'delivery not found');
    const row = await dp.attempt(req.params.id);
    await A(req, 'webhook.resend', req.params.id, 'Resent a webhook delivery');
    return delPub(row);
  });
}
module.exports = { create, mountApi, scopeFor, actionToEvent, SCOPES, EVENTS, BACKOFF_S, MAX_ATTEMPTS, privateHost };
