'use strict';
// Phase 3 R1: endpoints that let the browser run a real workspace as the same product as the sample:
// GET /api/snapshot, GET/POST /api/actions, POST /api/send, GET /api/outcomes. Registered inside the authenticated scope.
const C = require('./crypto');
const { normEmail, normPhone, uuid } = require('./ctx');
const U = require('./unsub');

const SNAPSHOT_CAP = 50000, SNAPSHOT_PAGE = 5000, SNAPSHOT_PAGE_MAX = 20000;
const ACTIONS_PER_POST = 500, ACTION_BYTES = 256 * 1024, ACTIONS_PAGE = 1000, ACTIONS_PAGE_MAX = 5000;
const SEND_CAP = { test: 500, live: 5000 }, SEND_CONCURRENCY = 8;
const OUTCOMES_PAGE = 2000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUBSCRIBED = new Set(['subscribed', 'opted_in', 'opt_in', 'granted', 'true']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CHANNELS = ['email', 'sms'];

const consentOf = (p, ch) => (p.consent && p.consent[ch]) || null;
const isSubscribed = s => s != null && SUBSCRIBED.has(String(s).toLowerCase());
const isUnsubscribed = s => s != null && /^(unsubscribed|opted_out|revoked|denied|false)$/i.test(String(s));

// Masking and hashing: the browser addresses people by profile id and never receives a raw email or phone.
const emailHash = (ws, e) => (e ? C.sha256(ws + ':' + e) : null);
function maskEmail(e) { if (!e) return null; const [u, d] = String(e).split('@'); return (u ? u[0] : '') + '•••@' + (d || ''); }
function maskPhone(p) { if (!p) return null; const s = String(p); return (s[0] === '+' ? '+' : '') + '•••••' + s.replace(/\D/g, '').slice(-2); }
// A value that could carry an address (an @, or 7+ digits) is dropped from anything sent to the browser.
const risky = v => typeof v === 'string' && (v.includes('@') || /\d[\d\s().-]{5,}\d/.test(v));
const BAD_ATTR = /email|phone|mobile|address|street|zip|postal|\bip\b|ip_|dob|birth|password|token|secret|ssn|card|note/i;
function safeAttrs(attrs) {
  const out = {}; let n = 0;
  for (const [k, v] of Object.entries(attrs || {})) {
    if (n >= 20) break;
    if (BAD_ATTR.test(k) || v == null) continue;
    if (typeof v === 'string') { if (!v || v.length > 60 || risky(v)) continue; }
    else if (typeof v !== 'number' && typeof v !== 'boolean') continue;
    out[k] = v; n++;
  }
  return out;
}
function nameOf(a) {
  a = a || {};
  const n = (a.first_name || a.firstName || a.name || '') + ((a.first_name || a.firstName) && (a.last_name || a.lastName) ? ' ' + (a.last_name || a.lastName) : '');
  const s = String(n).trim().slice(0, 80);
  return s && !risky(s) ? s : null;
}
const regionOf = a => { a = a || {}; const r = a.region || a.state || a.province || a.country_code || a.country || null; return r && typeof r === 'string' && !risky(r) ? r.slice(0, 40) : null; };
const day = d => (d instanceof Date ? d : new Date(d)).toISOString().slice(0, 10);

function mount(api, d) {
  const { pool, connectors, credsOf, err, A, ctxFor, needKey, shortErr, unsubKey } = d;

  const wsSettings = async ws => {
    const r = await pool.query('SELECT settings FROM workspaces WHERE id=$1', [ws]);
    const s = (r.rows[0] && r.rows[0].settings) || {};
    return { ...s, sendMode: s.sendMode === 'live' ? 'live' : 'test', seedList: Array.isArray(s.seedList) ? s.seedList : [] };
  };
  const senderFor = async (ws, channel) => {
    const conns = (await pool.query("SELECT * FROM connections WHERE workspace_id=$1 AND status='connected' ORDER BY provider", [ws])).rows;
    for (const c of conns) { const p = connectors.get(c.provider); if (p && (p.send || p.sendTest) && p.channels && p.channels.includes(channel)) return { c, p }; }
    return null;
  };

  // ---------------------------------------------------------------- snapshot
  api.get('/api/snapshot', async (req) => {
    const ws = req.ws, q = req.query || {};
    const limit = Math.min(Math.max(parseInt(q.limit) || SNAPSHOT_PAGE, 1), SNAPSHOT_PAGE_MAX);
    const after = q.cursor ? String(q.cursor) : null;
    if (after && !UUID.test(after)) throw err(400, 'bad cursor');
    const first = !after;
    const total = (await pool.query('SELECT count(*)::int n FROM profiles WHERE workspace_id=$1', [ws])).rows[0].n;
    const done = parseInt(q.loaded) || 0; // pages after the first tell us how many we already sent, to enforce the cap
    const room = Math.max(0, Math.min(limit, SNAPSHOT_CAP - done));
    const rows = room ? (await pool.query(`SELECT id,email,phone,attrs,consent,created_at FROM profiles WHERE workspace_id=$1 ${after ? 'AND id > $3::uuid' : ''} ORDER BY id LIMIT $2`, after ? [ws, room + 1, after] : [ws, room + 1])).rows : [];
    const more = rows.length > room; if (more) rows.pop();
    const ids = rows.map(r => r.id);

    const supp = { email: new Set(), sms: new Set() };
    for (const r of (await pool.query("SELECT channel,address FROM suppressions WHERE workspace_id=$1 AND channel IN ('email','sms')", [ws])).rows) supp[r.channel].add(r.address);

    // Event types: the 30 most common over 60 days, same for every page.
    const types = (await pool.query("SELECT type FROM events WHERE workspace_id=$1 AND at >= now() - interval '60 days' AND profile_id IS NOT NULL GROUP BY type ORDER BY count(*) DESC, type LIMIT 30", [ws])).rows.map(r => r.type);
    const evc = {}; types.forEach(t => { evc[t] = new Array(rows.length).fill(0); });
    const idx = new Map(ids.map((id, i) => [id, i]));
    const agg = new Array(rows.length).fill(null);
    const cats = new Array(rows.length).fill(null);
    if (ids.length) {
      for (const r of (await pool.query("SELECT profile_id, type, count(*)::int n FROM events WHERE workspace_id=$1 AND at >= now() - interval '60 days' AND profile_id = ANY($2::uuid[]) GROUP BY profile_id, type", [ws, ids])).rows)
        if (evc[r.type]) evc[r.type][idx.get(r.profile_id)] = r.n;
      for (const r of (await pool.query('SELECT profile_id, count(*)::int n, COALESCE(sum(total),0)::float spend, min(at) first_at, max(at) last_at FROM orders WHERE workspace_id=$1 AND profile_id = ANY($2::uuid[]) GROUP BY profile_id', [ws, ids])).rows)
        agg[idx.get(r.profile_id)] = r;
      const cc = new Map();
      for (const r of (await pool.query(`SELECT o.profile_id, COALESCE(i->>'category', i->>'product_type', i->>'type') cat, count(*)::int n
        FROM orders o, jsonb_array_elements(CASE WHEN jsonb_typeof(o.items)='array' THEN o.items ELSE '[]'::jsonb END) i
        WHERE o.workspace_id=$1 AND o.profile_id = ANY($2::uuid[]) AND jsonb_typeof(i)='object' GROUP BY 1,2`, [ws, ids])).rows) {
        if (!r.cat) continue;
        const m = cc.get(r.profile_id) || {}; m[r.cat] = r.n; cc.set(r.profile_id, m);
      }
      for (const [pid, m] of cc) { const best = Object.entries(m).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]; cats[idx.get(pid)] = best[0]; }
    }

    const col = () => new Array(rows.length);
    const P = { id: ids, emailHash: col(), emailMasked: col(), phoneMasked: col(), name: col(), region: col(), createdAt: col(),
      consent: { email: col(), sms: col() }, unsub: { email: col(), sms: col() }, attrs: col() };
    const O = { count: col(), spend: col(), aov: col(), firstDay: col(), lastDay: col(), topCategory: col() };
    rows.forEach((r, i) => {
      const e = normEmail(r.email), ph = normPhone(r.phone);
      P.emailHash[i] = emailHash(ws, e); P.emailMasked[i] = maskEmail(e); P.phoneMasked[i] = maskPhone(ph);
      P.name[i] = nameOf(r.attrs); P.region[i] = regionOf(r.attrs); P.createdAt[i] = r.created_at.toISOString();
      const ce = consentOf(r, 'email'), cs = consentOf(r, 'sms');
      P.consent.email[i] = e && isSubscribed(ce) ? 1 : 0; P.consent.sms[i] = ph && isSubscribed(cs) ? 1 : 0;
      P.unsub.email[i] = isUnsubscribed(ce) || (e && supp.email.has(e)) ? 1 : 0; P.unsub.sms[i] = isUnsubscribed(cs) || (ph && supp.sms.has(ph)) ? 1 : 0;
      P.attrs[i] = safeAttrs(r.attrs);
      const a = agg[i];
      O.count[i] = a ? a.n : 0; O.spend[i] = a ? Math.round(a.spend * 100) / 100 : 0; O.aov[i] = a && a.n ? Math.round(a.spend / a.n * 100) / 100 : 0;
      O.firstDay[i] = a ? day(a.first_at) : null; O.lastDay[i] = a ? day(a.last_at) : null; O.topCategory[i] = cats[i];
    });
    const out = { version: 1, page: { count: rows.length, nextCursor: more ? ids[ids.length - 1] : null, totalProfiles: total, cap: SNAPSHOT_CAP, truncated: total > SNAPSHOT_CAP },
      profiles: P, orders: O, events: { windowDays: 60, types, counts: evc } };
    if (first) {
      const cur = await outcomesHead(ws);
      const w = (await pool.query('SELECT id,name,settings FROM workspaces WHERE id=$1', [ws])).rows[0];
      const s = await wsSettings(ws);
      out.workspace = { id: w.id, name: w.name, timezone: s.timezone || null, currency: s.currency || null, locale: s.locale || null, brand: s.brand || null,
        sendMode: s.sendMode, seedCount: s.seedList.length };
      out.senders = [...new Set((await pool.query("SELECT provider FROM connections WHERE workspace_id=$1 AND status='connected'", [ws])).rows
        .flatMap(r => { const p = connectors.get(r.provider); return p && p.channels && (p.send || p.sendTest) ? p.channels : []; }))].sort();
      out.dailyRevenue = (await pool.query(`SELECT to_char(d::date,'YYYY-MM-DD') AS day, COALESCE(sum(o.total),0)::float AS revenue, count(o.id)::int AS orders FROM generate_series(current_date-59, current_date, '1 day') d LEFT JOIN orders o ON o.workspace_id=$1 AND o.at::date=d::date GROUP BY d ORDER BY d`, [ws])).rows;
      const prod = (await pool.query(`SELECT COALESCE(i->>'title', i->>'name', i->>'sku') product, max(COALESCE(i->>'category', i->>'product_type', i->>'type')) category, count(*)::int n
        FROM orders o, jsonb_array_elements(CASE WHEN jsonb_typeof(o.items)='array' THEN o.items ELSE '[]'::jsonb END) i
        WHERE o.workspace_id=$1 AND jsonb_typeof(i)='object' GROUP BY 1 HAVING COALESCE(i->>'title', i->>'name', i->>'sku') IS NOT NULL ORDER BY n DESC, product LIMIT 200`, [ws])).rows;
      out.products = prod.filter(p => !risky(p.product)).map(p => ({ name: p.product, category: p.category || null, orders: p.n }));
      const cm = new Map(); for (const p of out.products) if (p.category) cm.set(p.category, (cm.get(p.category) || 0) + p.orders);
      out.categories = [...cm].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([name, orders]) => ({ name, orders }));
      out.outcomesCursor = cur;
      out.asOf = new Date().toISOString();
    }
    return out;
  });

  // ---------------------------------------------------------------- actions (the real workspace's action log)
  const curSeq = async (db, ws) => (await db.query('SELECT COALESCE(max(seq),0)::int n FROM actions WHERE workspace_id=$1', [ws])).rows[0].n;
  api.get('/api/actions', async (req) => {
    const since = Math.max(parseInt(req.query.since) || 0, 0);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || ACTIONS_PAGE, 1), ACTIONS_PAGE_MAX);
    const rows = (await pool.query('SELECT seq,type,payload,at FROM actions WHERE workspace_id=$1 AND seq > $2 ORDER BY seq LIMIT $3', [req.ws, since, limit + 1])).rows;
    const more = rows.length > limit; if (more) rows.pop();
    return { items: rows.map(r => ({ seq: Number(r.seq), type: r.type, payload: r.payload, at: r.at })), seq: await curSeq(pool, req.ws), more };
  });
  api.post('/api/actions', async (req, reply) => {
    const b = req.body || {}, list = b.actions;
    if (!Array.isArray(list) || !list.length) throw err(400, 'actions must be a non-empty list');
    if (list.length > ACTIONS_PER_POST) throw err(413, 'at most ' + ACTIONS_PER_POST + ' actions per request');
    for (const a of list) {
      if (!a || typeof a !== 'object' || !Number.isInteger(a.seq) || a.seq < 1) throw err(400, 'each action needs a whole-number seq');
      if (typeof a.type !== 'string' || !a.type || a.type.length > 120) throw err(400, 'each action needs a type');
      if (a.payload !== undefined && (a.payload === null || typeof a.payload !== 'object')) throw err(400, 'payload must be an object');
      if (JSON.stringify(a.payload || {}).length > ACTION_BYTES) throw err(413, 'action payload too large');
    }
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SELECT 1 FROM workspaces WHERE id=$1 FOR UPDATE', [req.ws]); // one writer at a time keeps seq gap-free
      const cur = await curSeq(c, req.ws), expect = cur + 1;
      // fromSeq is the client's last known seq (or the first seq it is sending); anything else means it is out of date.
      const fs = b.fromSeq == null ? null : Number(b.fromSeq);
      const bad = list[0].seq !== expect || list.some((a, i) => a.seq !== expect + i) || (fs != null && fs !== cur && fs !== expect);
      if (bad) { await c.query('ROLLBACK'); return reply.code(409).send({ error: 'Action log is at seq ' + cur + '; send actions starting at ' + expect, seq: cur, expected: expect }); }
      for (const a of list) await c.query('INSERT INTO actions(workspace_id,seq,type,payload,at,actor) VALUES($1,$2,$3,$4,$5,$6)', [req.ws, a.seq, a.type, JSON.stringify(a.payload || {}), a.at === undefined ? null : JSON.stringify(a.at), req.actor]);
      await c.query('COMMIT');
      return { ok: true, seq: cur + list.length, appended: list.length };
    } catch (e) { try { await c.query('ROLLBACK'); } catch (x) {} throw e; } finally { c.release(); }
  });

  // ---------------------------------------------------------------- bulk send
  const sendCfg = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };
  api.post('/api/send', sendCfg, async (req) => {
    needKey();
    const ws = req.ws, b = req.body || {};
    const channel = b.channel; if (!CHANNELS.includes(channel)) throw err(400, 'channel must be email or sms');
    const messageRef = String(b.messageRef || '').trim().slice(0, 200); if (!messageRef) throw err(400, 'messageRef is required');
    const content = b.content || {}; if (typeof content !== 'object' || Array.isArray(content)) throw err(400, 'content must be an object');
    if (typeof content.body !== 'string' || !content.body.trim() || content.body.length > 50000) throw err(400, 'content.body is required');
    if (content.subject != null && (typeof content.subject !== 'string' || content.subject.length > 300)) throw err(400, 'content.subject must be text of at most 300 characters');
    if (content.html != null && (typeof content.html !== 'string' || content.html.length > 200000)) throw err(400, 'content.html is too large');
    if (!Array.isArray(b.recipients) || !b.recipients.length) throw err(400, 'recipients must be a list of profile ids');
    const batchId = b.batchId == null ? null : String(b.batchId).slice(0, 120);
    const s = await wsSettings(ws), mode = s.sendMode;
    const cap = SEND_CAP[mode];
    const ids = [...new Set(b.recipients.map(String))];
    if (ids.some(i => !UUID.test(i))) throw err(400, 'recipients must be profile ids');
    if (ids.length > cap) throw err(413, `At most ${cap} recipients per call in ${mode} mode`);
    const sender = await senderFor(ws, channel);
    if (!sender) throw err(409, 'Connect an ' + (channel === 'sms' ? 'SMS' : 'email') + ' sender in Settings first');

    if (batchId) { // idempotency: a retry of the same batch returns the first result and never sends twice
      const ins = await pool.query("INSERT INTO send_batches(workspace_id,batch_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING batch_id", [ws, batchId]);
      if (!ins.rows[0]) {
        const prev = (await pool.query('SELECT status,result FROM send_batches WHERE workspace_id=$1 AND batch_id=$2', [ws, batchId])).rows[0];
        if (prev && prev.status === 'done') return { ...prev.result, replayed: true };
        throw err(409, 'That batch is already being sent');
      }
    }
    try {
      const out = await doSend({ ws, req, channel, messageRef, content, ids, mode, seeds: s.seedList, sender });
      if (batchId) await pool.query("UPDATE send_batches SET status='done', result=$3 WHERE workspace_id=$1 AND batch_id=$2", [ws, batchId, JSON.stringify(out)]);
      return out;
    } catch (e) {
      if (batchId) await pool.query('DELETE FROM send_batches WHERE workspace_id=$1 AND batch_id=$2 AND status<>$3', [ws, batchId, 'done']);
      throw e;
    }
  });

  const publicBase = req => (process.env.PUBLIC_URL || ('https://' + (req.headers['x-forwarded-host'] || req.headers.host))).replace(/\/$/, '');
  async function doSend({ ws, req, channel, messageRef, content, ids, mode, seeds, sender }) {
    const { c, p } = sender, creds = credsOf(c), cfg = c.config || {};
    const send = p.send || p.sendTest;
    const field = channel === 'sms' ? 'phone' : 'email', norm = channel === 'sms' ? normPhone : normEmail;
    const found = new Map((await pool.query('SELECT id,email,phone,consent FROM profiles WHERE workspace_id=$1 AND id = ANY($2::uuid[])', [ws, ids])).rows.map(r => [r.id, r]));
    const supp = new Set((await pool.query('SELECT address FROM suppressions WHERE workspace_id=$1 AND channel=$2', [ws, channel])).rows.map(r => r.address));
    const counts = { requested: ids.length, unknown: 0, noAddress: 0, unsubscribed: 0, suppressed: 0, noConsent: 0, eligible: 0, sent: 0, failed: 0 };
    const dropped = { unknown: [], noAddress: [], unsubscribed: [], suppressed: [], noConsent: [] };
    const eligible = [];
    for (const id of ids) {
      const r = found.get(id);
      if (!r) { counts.unknown++; dropped.unknown.push(id); continue; }
      const a = norm(r[field]);
      if (!a) { counts.noAddress++; dropped.noAddress.push(id); continue; }
      const cs = consentOf(r, channel);
      if (isUnsubscribed(cs)) { counts.unsubscribed++; dropped.unsubscribed.push(id); continue; }
      if (supp.has(a)) { counts.suppressed++; dropped.suppressed.push(id); continue; }
      if (!isSubscribed(cs)) { counts.noConsent++; dropped.noConsent.push(id); continue; }
      eligible.push({ id, to: a });
    }
    counts.eligible = eligible.length;
    const ctx = ctxFor(req);
    let targets, note = null, seedRecipients = null;
    if (mode === 'test') {
      // Test sending: real messages go only to the seed list, one per seed address, never one per person.
      const mine = seeds.map(norm).filter(x => x && (channel === 'sms' ? !x.includes('@') : EMAIL_RE.test(x)));
      const live = mine.filter(x => !supp.has(x));
      seedRecipients = live.length;
      if (!eligible.length) note = 'Test sending: nobody in this audience can be messaged (consent, suppression), so nothing was sent.';
      else if (!live.length) note = 'Test sending: add a ' + (channel === 'sms' ? 'phone number' : 'email address') + ' to your seed list in Settings to receive test messages. Nothing was sent.';
      else note = `Test sending: ${eligible.length} people would receive this; it went only to your ${live.length}-address seed list.`;
      targets = eligible.length ? live.map(to => ({ id: null, to })) : [];
    } else targets = eligible;

    const subject = mode === 'test' && content.subject ? '[Test] ' + content.subject : content.subject;
    const results = new Array(targets.length);
    let n = 0;
    const worker = async () => {
      while (n < targets.length) {
        const i = n++, t = targets[i];
        // Phase 7 N5 (F16): every live marketing email carries its own one-click unsubscribe (RFC 8058 headers) and a link in the body.
        let m = { to: t.to, subject, body: content.body, html: content.html };
        if (channel === 'email' && t.id && unsubKey) {
          const link = U.urlFor(publicBase(req), unsubKey, ws, t.id, 'email'), c2 = U.withBodyLink({ body: content.body, html: content.html }, link);
          m = { to: t.to, subject, body: c2.body, html: c2.html, headers: U.headersFor(link) };
        }
        let r; try { r = await send(ctx, creds, cfg, m); } catch (e) { r = { ok: false, error: shortErr(e) }; }
        results[i] = r || { ok: false, error: 'No result' };
      }
    };
    await Promise.all(Array.from({ length: Math.min(SEND_CONCURRENCY, targets.length) }, worker));
    const failedIds = [];
    for (let i = 0; i < targets.length; i++) {
      const r = results[i], t = targets[i];
      if (r.ok) counts.sent++; else { counts.failed++; if (t.id) failedIds.push(t.id); }
      await pool.query('INSERT INTO sends(id,workspace_id,channel,profile_id,message_ref,status,provider_id,meta) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [uuid(), ws, channel, t.id, messageRef, r.ok ? 'sent' : 'failed', r.providerId || null, JSON.stringify({ provider: c.provider, mode, seed: mode === 'test' ? true : undefined, subject: content.subject ? String(content.subject).slice(0, 200) : undefined, excerpt: String(content.body).slice(0, 500), bodyHash: require('crypto').createHash('sha256').update(String(content.body)).digest('hex').slice(0, 16),   /* P7B-W6: the exact version a person received */ error: r.ok ? null : String(r.error || 'Send failed').slice(0, 300) })]);
    }
    await A(req, 'send.bulk', c.id, `${channel} "${messageRef}" via ${c.provider} (${mode}): ${counts.sent} sent, ${counts.failed} failed, ${counts.eligible} eligible of ${counts.requested}`);
    return { ok: true, mode, substituted: mode === 'test', channel, messageRef, provider: c.provider, counts, seedRecipients, dropped, failedIds, note };
  }

  // ---------------------------------------------------------------- outcomes
  // Cursor = ingestion sequence per stream ({o: orders.seq, e: events.seq, s: send_events.id}); backdated rows are still seen.
  const enc = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  async function outcomesHead(ws) {
    const r = (await pool.query(`SELECT (SELECT COALESCE(max(seq),0) FROM orders WHERE workspace_id=$1)::text o, (SELECT COALESCE(max(seq),0) FROM events WHERE workspace_id=$1)::text e, (SELECT COALESCE(max(id),0) FROM send_events WHERE workspace_id=$1)::text s`, [ws])).rows[0];
    return enc({ o: Number(r.o), e: Number(r.e), s: Number(r.s) });
  }
  api.get('/api/outcomes', async (req) => {
    const ws = req.ws;
    if (!req.query.since) return { cursor: await outcomesHead(ws), orders: [], events: [], sendUpdates: [], more: false }; // start from now
    let cur; try { cur = JSON.parse(Buffer.from(String(req.query.since), 'base64url').toString()); } catch (e) { throw err(400, 'bad since cursor'); }
    if (!cur || [cur.o, cur.e, cur.s].some(x => !Number.isInteger(x) || x < 0)) throw err(400, 'bad since cursor');
    const lim = Math.min(Math.max(parseInt(req.query.limit) || OUTCOMES_PAGE, 1), OUTCOMES_PAGE);
    const o = (await pool.query('SELECT seq,profile_id,total::float total,at,items FROM orders WHERE workspace_id=$1 AND seq > $2 ORDER BY seq LIMIT $3', [ws, cur.o, lim + 1])).rows;
    const e = (await pool.query('SELECT seq,profile_id,type,at FROM events WHERE workspace_id=$1 AND seq > $2 ORDER BY seq LIMIT $3', [ws, cur.e, lim + 1])).rows;
    const s = (await pool.query(`SELECT se.id,se.status,se.at,x.id send_id,x.profile_id,x.message_ref,x.channel FROM send_events se JOIN sends x ON x.id=se.send_id AND x.workspace_id=se.workspace_id
      WHERE se.workspace_id=$1 AND se.id > $2 ORDER BY se.id LIMIT $3`, [ws, cur.s, lim + 1])).rows;
    const more = o.length > lim || e.length > lim || s.length > lim;
    [o, e, s].forEach(a => { if (a.length > lim) a.pop(); });
    // Each stream's cursor is the last row we read (rows without a person are read but not returned), so nothing is skipped or repeated.
    const next = { o: o.length ? Number(o[o.length - 1].seq) : cur.o, e: e.length ? Number(e[e.length - 1].seq) : cur.e, s: s.length ? Number(s[s.length - 1].id) : cur.s };
    return { cursor: enc(next),
      orders: o.filter(r => r.profile_id).map(r => ({ id: String(r.seq), profileId: r.profile_id, total: r.total, at: r.at, items: r.items })),
      events: e.filter(r => r.profile_id).map(r => ({ profileId: r.profile_id, type: r.type, at: r.at })),
      sendUpdates: s.filter(r => r.profile_id).map(r => ({ sendId: r.send_id, profileId: r.profile_id, messageRef: r.message_ref, channel: r.channel, status: r.status, at: r.at })),
      more };
  });
}

// Settings pieces used by PATCH /api/workspace.
function validateSend(b, err) {
  const out = {}, bad = m => err(400, m);
  if (b.sendMode !== undefined) { if (!['test', 'live'].includes(b.sendMode)) throw bad('sendMode must be test or live'); out.sendMode = b.sendMode; }
  if (b.seedList !== undefined) {
    if (!Array.isArray(b.seedList) || b.seedList.length > 25) throw bad('seedList must be a list of up to 25 emails or phone numbers');
    const seen = new Set(); out.seedList = [];
    for (const raw of b.seedList) {
      const s = String(raw == null ? '' : raw).trim();
      let v;
      if (s.includes('@')) { v = normEmail(s); if (!EMAIL_RE.test(v) || v.length > 200) throw bad('Not an email address: ' + s.slice(0, 60)); }
      else { v = normPhone(s); if (!v || !/^\+?\d{7,15}$/.test(v)) throw bad('Not an email or phone number: ' + s.slice(0, 60)); }
      if (!seen.has(v)) { seen.add(v); out.seedList.push(v); }
    }
  }
  return out;
}

module.exports = { mount, validateSend, maskEmail, maskPhone, emailHash };
