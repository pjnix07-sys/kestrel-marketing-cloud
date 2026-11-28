'use strict';
// Throwaway Postgres + fastify.inject. Usage: node test/run.js
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), assert = require('assert');
const BIN = '/usr/lib/postgresql/16/bin';
const asRoot = process.getuid && process.getuid() === 0;

function freePort() { return new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); }); }
function sh(args, opts = {}) { // run a postgres binary, as the postgres user when we are root
  const cmd = asRoot ? 'runuser' : args[0]; const a = asRoot ? ['-u', 'postgres', '--', ...args] : args.slice(1);
  const r = spawnSync(cmd, a, { encoding: 'utf8', ...opts });
  if (r.status !== 0) throw new Error(args.join(' ') + ' failed: ' + r.stderr + r.stdout);
  return r.stdout;
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-pg-'));
  if (asRoot) { execFileSync('chown', ['postgres', dir]); }
  const data = path.join(dir, 'data'); const port = await freePort();
  let started = false, failed = 0, passed = 0;
  const stop = () => { if (started) { try { sh([BIN + '/pg_ctl', '-D', data, '-m', 'immediate', 'stop']); } catch (e) {} } fs.rmSync(dir, { recursive: true, force: true }); };
  const t = async (name, fn) => { try { await fn(); passed++; console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e.stack || e).split('\n').slice(0, 4).join('\n     ')); } };
  try {
    sh([BIN + '/initdb', '-D', data, '-U', 'postgres', '--auth=trust', '-E', 'UTF8']);
    sh([BIN + '/pg_ctl', '-D', data, '-o', `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories=${dir}`, '-w', '-l', path.join(dir, 'pg.log'), 'start']);
    started = true;
    process.env.DATABASE_URL = `postgres://postgres@127.0.0.1:${port}/postgres`;
    process.env.SECRET_KEY = require('crypto').randomBytes(32).toString('hex');
    const { makePool, migrate } = require('../src/db');
    const { buildApp } = require('../src/app');
    const C = require('../src/crypto');
    const pool = makePool();
    const app = await buildApp({ pool, secretKey: process.env.SECRET_KEY, logger: !!process.env.DEBUG });
    const call = async (method, url, { token, body, headers } = {}) => {
      const r = await app.inject({ method, url, payload: body, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(headers || {}) } });
      let j; try { j = r.json(); } catch (e) { j = null; }
      return { status: r.statusCode, json: j, text: r.body, headers: r.headers };
    };
    const bodies = []; const orig = call; // collect every response body for the secret scan
    const c2 = async (...a) => { const r = await orig(...a); bodies.push(r.text); return r; };
    const SECRET = 'sk_live_SUPERSECRET_1234567890';
    let ws, tok, connId;

    await t('workspace creation returns token once; 401 without/invalid token', async () => {
      const r = await c2('POST', '/api/workspaces', { body: { name: 'Acme' } });
      assert.equal(r.status, 201); tok = r.json.token; ws = r.json.workspace.id;
      assert.ok(tok && tok.length >= 43);
      const h = (await pool.query('SELECT hash FROM tokens WHERE workspace_id=$1', [ws])).rows[0].hash;
      assert.equal(h, C.sha256(tok)); assert.notEqual(h, tok);
      assert.equal((await c2('GET', '/api/workspace')).status, 401);
      assert.equal((await c2('GET', '/api/workspace', { token: 'nope' })).status, 401);
      const w = await c2('GET', '/api/workspace', { token: tok });
      assert.equal(w.status, 200); assert.equal(w.json.name, 'Acme');
    });
    await t('workspace PATCH settings', async () => {
      const r = await c2('PATCH', '/api/workspace', { token: tok, body: { timezone: 'Europe/London', currency: 'GBP' } });
      assert.equal(r.json.settings.currency, 'GBP');
    });
    await t('tokens are workspace-scoped', async () => {
      const o = await c2('POST', '/api/workspaces', { body: { name: 'Other' } });
      const r = await c2('GET', '/api/profiles', { token: o.json.token });
      assert.equal(r.json.items.length, 0);
    });
    await t('CORS allow and deny', async () => {
      const ok = async o => (await app.inject({ method: 'GET', url: '/health', headers: { origin: o } })).headers['access-control-allow-origin'];
      assert.equal(await ok('https://pjnix07-sys.github.io'), 'https://pjnix07-sys.github.io');
      assert.equal(await ok('http://localhost:8080'), 'http://localhost:8080');
      assert.equal(await ok('http://127.0.0.1:3000'), 'http://127.0.0.1:3000');
      assert.equal(await ok('https://evil.example'), undefined);
      assert.equal(await ok('http://localhost.evil.com'), undefined);
      const pre = await app.inject({ method: 'OPTIONS', url: '/api/profiles', headers: { origin: 'https://pjnix07-sys.github.io', 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization' } });
      assert.ok(pre.statusCode < 300);
    });
    await t('crypto round trip, tamper detection, key validation', async () => {
      const box = C.make(C.loadKey(process.env.SECRET_KEY));
      const b = box.encrypt({ a: SECRET }); assert.ok(!b.toString('utf8').includes(SECRET));
      assert.deepEqual(box.decrypt(b), { a: SECRET });
      b[b.length - 1] ^= 1; assert.throws(() => box.decrypt(b));
      assert.throws(() => C.loadKey(undefined, true)); assert.throws(() => C.loadKey('abcd', false));
      assert.equal(C.loadKey(Buffer.alloc(32, 1).toString('base64')).length, 32);
    });
    await t('demo connector: bad key, verify, stored encrypted, never returned', async () => {
      let r = await c2('POST', '/api/connections/demo', { token: tok, body: { credentials: { api_key: 'bad' } } });
      assert.equal(r.json.status, 'error');
      r = await c2('POST', '/api/connections/demo', { token: tok, body: { credentials: { api_key: SECRET }, config: { shop: 'x' } } });
      assert.equal(r.status, 200); assert.equal(r.json.status, 'connected'); connId = r.json.id;
      assert.deepEqual(Object.keys(r.json).sort(), ['hint', 'id', 'last_error', 'last_sync_at', 'provider', 'status']);
      const row = (await pool.query('SELECT secret_enc FROM connections WHERE id=$1', [connId])).rows[0];
      assert.ok(Buffer.isBuffer(row.secret_enc) && !row.secret_enc.toString('latin1').includes(SECRET));
      const l = await c2('GET', '/api/connections', { token: tok });
      assert.equal(l.json.length, 1);
      assert.equal((await c2('POST', `/api/connections/${connId}/test`, { token: tok })).json.status, 'connected');
    });
    await t('demo sync populates profiles/orders/events; summary and schema', async () => {
      const r = await c2('POST', `/api/connections/${connId}/sync`, { token: tok }); if (r.json.last_error) console.log(r.json);
      assert.equal(r.json.counts.profiles, 1); assert.ok(r.json.last_sync_at);
      await c2('POST', `/api/connections/${connId}/sync`, { token: tok }); // idempotent
      const s = await c2('GET', '/api/summary', { token: tok });
      assert.equal(s.json.counts.profiles, 1); assert.equal(s.json.counts.orders, 1);
      assert.equal(s.json.revenue_by_day.length, 60);
      assert.equal(s.json.revenue_by_day.reduce((a, d) => a + d.revenue, 0), 42.5);
      assert.ok(s.json.freshness.sources.some(x => x.source === 'demo'));
      const sc = await c2('GET', '/api/schema', { token: tok });
      assert.ok(sc.json.events.some(e => e.type === 'demo_synced' && e.count === 2));
      assert.ok(sc.json.attributes.some(a => a.key === 'tier'));
      assert.equal((await c2('GET', '/api/orders', { token: tok })).json.length, 1);
    });
    await t('webhook: signature required, suppression + consent log', async () => {
      const url = `/hooks/demo/${ws}`;
      assert.equal((await c2('POST', url, { body: { unsubscribe: 'Demo@example.com' } })).status, 401);
      assert.equal((await c2('POST', `/hooks/demo/${require('crypto').randomUUID()}`, { headers: { 'x-demo-sig': 'ok' }, body: {} })).status, 404);
      assert.equal((await c2('POST', `/hooks/nosuch/${ws}`, { headers: { 'x-demo-sig': 'ok' }, body: {} })).status, 404);
      const r = await c2('POST', url, { headers: { 'x-demo-sig': 'ok' }, body: { unsubscribe: 'Demo@example.com' } });
      assert.equal(r.status, 200);
      const s = await c2('GET', '/api/suppressions', { token: tok });
      assert.ok(s.json.some(x => x.address === 'demo@example.com' && x.channel === 'email'));
      const cl = await c2('GET', '/api/consent?address=demo@example.com', { token: tok });
      assert.equal(cl.json[0].status, 'unsubscribed');
    });
    await t('CSV import upserts, logs consent source csv-import', async () => {
      const rows = [{ email: 'A@x.com', first_name: 'Ann', city: 'Leeds' }, { email: 'b@x.com', phone: '+44 7700 900001', first_name: 'Bob' }, { email: 'a@x.com', plan: 'pro' }, { first_name: 'NoContact' }];
      const r = await c2('POST', '/api/profiles/import', { token: tok, body: { rows, consent: { email: 'subscribed' } } });
      assert.deepEqual(r.json, { created: 2, updated: 1, skipped: 1 });
      const p = await c2('GET', '/api/profiles?q=ann', { token: tok });
      assert.equal(p.json.items.length, 1); assert.equal(p.json.items[0].attrs.plan, 'pro'); assert.equal(p.json.items[0].consent.email, 'subscribed');
      const cl = (await pool.query("SELECT count(*)::int n FROM consent_log WHERE workspace_id=$1 AND source='csv-import'", [ws])).rows[0].n;
      assert.equal(cl, 3);
      const big = await c2('POST', '/api/profiles/import', { token: tok, body: { rows: new Array(10001).fill({ email: 'z@z.com' }) } });
      assert.equal(big.status, 413);
      const pg = await c2('GET', '/api/profiles?limit=2', { token: tok }); assert.ok(pg.json.next_cursor);
      const pg2 = await c2('GET', '/api/profiles?limit=2&cursor=' + pg.json.next_cursor, { token: tok });
      assert.equal(pg2.json.items.length, 1);
    });
    await t('suppression add/list/remove; send/test honours it', async () => {
      assert.equal((await c2('POST', '/api/suppressions', { token: tok, body: { channel: 'email', address: 'Blocked@X.com', reason: 'manual' } })).status, 200);
      assert.ok((await c2('GET', '/api/suppressions', { token: tok })).json.some(x => x.address === 'blocked@x.com'));
      let r = await c2('POST', '/api/send/test', { token: tok, body: { to: 'blocked@x.com' } });
      assert.equal(r.status, 409);
      r = await c2('POST', '/api/send/test', { token: tok, body: { to: 'ok@x.com', subject: 's', body: 'b' } });
      assert.equal(r.json.ok, true); assert.equal(r.json.provider, 'demo');
      assert.equal((await pool.query('SELECT count(*)::int n FROM sends WHERE workspace_id=$1', [ws])).rows[0].n, 1);
      const d = await c2('DELETE', '/api/suppressions?channel=email&address=blocked@x.com', { token: tok });
      assert.equal(d.json.removed, 1);
    });
    await t('events track + list', async () => {
      const r = await c2('POST', '/api/events', { token: tok, body: { type: 'viewed', profile: { email: 'b@x.com' }, props: { sku: 1 } } });
      assert.ok(r.json.id && r.json.profile_id);
      assert.equal((await c2('GET', '/api/events?type=viewed', { token: tok })).json.length, 1);
    });
    await t('DSAR export then erase', async () => {
      const ex = await c2('POST', '/api/dsar', { token: tok, body: { email: 'b@x.com', action: 'export' } });
      assert.equal(ex.json.profiles.length, 1); assert.equal(ex.json.events.length, 1); assert.ok(ex.json.consent_log.length >= 1);
      const er = await c2('POST', '/api/dsar', { token: tok, body: { email: 'B@x.com', action: 'erase' } });
      assert.equal(er.json.erased.profiles, 1);
      const ex2 = await c2('POST', '/api/dsar', { token: tok, body: { email: 'b@x.com', action: 'export' } });
      assert.equal(ex2.json.profiles.length, 0); assert.equal(ex2.json.events.length, 0);
      assert.equal((await c2('POST', '/api/dsar', { token: tok, body: { action: 'export' } })).status, 400);
    });
    await t('audit log records writes, scoped to workspace', async () => {
      const r = await c2('GET', '/api/audit?limit=200', { token: tok });
      const acts = r.json.items.map(i => i.action);
      for (const a of ['workspace.create', 'workspace.update', 'connection.save', 'connection.sync', 'profiles.import', 'suppression.add', 'send.test', 'event.track', 'dsar.export', 'dsar.erase', 'webhook.receive'])
        assert.ok(acts.includes(a), 'missing audit ' + a);
      assert.ok(r.json.items.every(i => !i.summary || !i.summary.includes(SECRET)));
    });
    await t('viewer role cannot write', async () => {
      const tk = C.newToken(); await pool.query("INSERT INTO tokens(workspace_id,hash,role) VALUES($1,$2,'viewer')", [ws, C.sha256(tk)]);
      assert.equal((await c2('GET', '/api/summary', { token: tk })).status, 200);
      assert.equal((await c2('POST', '/api/suppressions', { token: tk, body: { channel: 'email', address: 'q@q.com' } })).status, 403);
    });
    await t('tokens: list never shows the token, create once, roles enforced, last owner protected', async () => {
      let r = await c2('GET', '/api/tokens', { token: tok });
      assert.equal(r.status, 200); assert.ok(r.json.length >= 1);
      for (const x of r.json) { assert.deepEqual(Object.keys(x).sort(), ['created_at', 'current', 'id', 'label', 'last_used_at', 'role']); }
      assert.equal(r.json.filter(x => x.current).length, 1);
      assert.ok(!r.text.includes(tok) && !r.text.includes(C.sha256(tok)));
      const owner = r.json.find(x => x.current);
      r = await c2('POST', '/api/tokens', { token: tok, body: { label: 'Ed', role: 'editor' } });
      assert.equal(r.status, 201); assert.ok(r.json.token && r.json.token.length >= 43); const ed = r.json, edTok = r.json.token;
      assert.equal((await c2('POST', '/api/tokens', { token: tok, body: { label: 'x', role: 'god' } })).status, 400);
      assert.equal((await c2('POST', '/api/tokens', { token: tok, body: { role: 'viewer' } })).status, 400);
      r = await c2('POST', '/api/tokens', { token: tok, body: { label: 'Vi', role: 'viewer' } }); const viTok = r.json.token, vi = r.json;
      assert.ok(!JSON.stringify((await c2('GET', '/api/tokens', { token: tok })).json).includes(edTok));
      // editor: can write data, cannot touch tokens
      assert.equal((await c2('POST', '/api/suppressions', { token: edTok, body: { channel: 'email', address: 'e@e.com' } })).status, 200);
      assert.equal((await c2('GET', '/api/tokens', { token: edTok })).status, 403);
      assert.equal((await c2('POST', '/api/tokens', { token: edTok, body: { label: 'z', role: 'owner' } })).status, 403);
      assert.equal((await c2('DELETE', '/api/tokens/' + owner.id, { token: edTok })).status, 403);
      // viewer: read only, no tokens
      assert.equal((await c2('GET', '/api/usage', { token: viTok })).status, 200);
      assert.equal((await c2('GET', '/api/tokens', { token: viTok })).status, 403);
      assert.equal((await c2('PATCH', '/api/workspace', { token: viTok, body: { name: 'Hax' } })).status, 403);
      // cannot delete the last owner (even yourself); can once there are two
      assert.equal((await c2('DELETE', '/api/tokens/' + owner.id, { token: tok })).status, 409);
      assert.equal((await c2('DELETE', '/api/tokens/' + ed.id, { token: tok })).status, 200);
      assert.equal((await c2('GET', '/api/summary', { token: edTok })).status, 401);
      assert.equal((await c2('DELETE', '/api/tokens/' + ed.id, { token: tok })).status, 404);
      const o2 = (await c2('POST', '/api/tokens', { token: tok, body: { label: 'Second owner', role: 'owner' } })).json;
      assert.equal((await c2('DELETE', '/api/tokens/' + owner.id, { token: o2.token })).status, 200);
      assert.equal((await c2('GET', '/api/summary', { token: tok })).status, 401);
      assert.equal((await c2('DELETE', '/api/tokens/' + o2.id, { token: o2.token })).status, 409);
      await c2('DELETE', '/api/tokens/' + vi.id, { token: o2.token });
      tok = o2.token; // carry on with the surviving owner
      const acts = (await c2('GET', '/api/audit?limit=200', { token: tok })).json.items.map(i => i.action);
      assert.ok(acts.includes('token.create') && acts.includes('token.delete'));
      assert.equal((await c2('DELETE', '/api/tokens/not-a-uuid', { token: tok })).status, 404);
    });
    await t('workspace settings: structured patch validated and merged', async () => {
      const ok = { timezone: 'Europe/London', currency: 'gbp', locale: 'en-GB', fiscalYearStart: '04-06', attribution: { model: 'linear', windowDays: 14 }, holdoutPct: 10,
        notifications: { email: 'ops@example.com', digest: 'weekly' }, preferenceTopics: [{ id: 'offers', label: 'Offers', description: 'Sales', default: true }, { id: 'news', label: 'News' }] };
      let r = await c2('PATCH', '/api/workspace', { token: tok, body: { settings: ok } });
      assert.equal(r.status, 200); const s = r.json.settings;
      assert.equal(s.currency, 'GBP'); assert.equal(s.locale, 'en-GB'); assert.equal(s.fiscalYearStart, '04-06'); assert.equal(s.holdoutPct, 10);
      assert.deepEqual(s.attribution, { model: 'linear', windowDays: 14 }); assert.deepEqual(s.notifications, { email: 'ops@example.com', digest: 'weekly' });
      assert.deepEqual(s.preferenceTopics[1], { id: 'news', label: 'News', description: '', default: false });
      r = await c2('PATCH', '/api/workspace', { token: tok, body: { settings: { attribution: { windowDays: 30 }, fiscalYearStart: 1 } } });
      assert.deepEqual(r.json.settings.attribution, { model: 'linear', windowDays: 30 }); assert.equal(r.json.settings.timezone, 'Europe/London'); // partial merge keeps the rest
      const bads = [{ timezone: 'Mars/Base' }, { currency: 'POUNDS' }, { locale: 'x' }, { fiscalYearStart: 13 }, { fiscalYearStart: '13-01' }, { attribution: { model: 'magic' } },
        { attribution: { windowDays: 0 } }, { attribution: { windowDays: 1.5 } }, { holdoutPct: 80 }, { holdoutPct: '5' }, { notifications: { email: 'nope' } }, { notifications: { digest: 'hourly' } },
        { preferenceTopics: [{ id: 'A B', label: 'x' }] }, { preferenceTopics: [{ id: 'a', label: 'x' }, { id: 'a', label: 'y' }] }, { preferenceTopics: [{ id: 'a' }] }, { preferenceTopics: 'x' }, { surprise: 1 }];
      for (const b of bads) assert.equal((await c2('PATCH', '/api/workspace', { token: tok, body: { settings: b } })).status, 400, JSON.stringify(b));
      assert.equal((await c2('GET', '/api/workspace', { token: tok })).json.settings.attribution.windowDays, 30);
    });
    await t('usage counts', async () => {
      const r = await c2('GET', '/api/usage', { token: tok });
      assert.equal(r.status, 200);
      for (const k of ['profiles', 'events', 'orders', 'connections']) assert.equal(typeof r.json[k], 'number');
      assert.equal(r.json.profiles, (await c2('GET', '/api/summary', { token: tok })).json.counts.profiles);
      assert.equal(r.json.sends.total, 1); assert.deepEqual(r.json.sends.by_channel, { email: 1 }); assert.match(r.json.sends.month, /^\d{4}-\d\d$/);
      await pool.query("INSERT INTO sends(id,workspace_id,channel,status,at) VALUES($1,$2,'sms','sent',now()-interval '90 days')", [require('crypto').randomUUID(), ws]);
      assert.equal((await c2('GET', '/api/usage', { token: tok })).json.sends.total, 1); // older than this month is excluded
      assert.equal((await c2('GET', '/api/usage')).status, 401);
    });
    await t('site inspect refuses private, loopback, link-local and bad URLs (SSRF)', async () => {
      const bad = ['http://127.0.0.1/', 'http://127.0.0.1:8080/x', 'http://10.1.2.3/', 'http://172.16.0.1/', 'http://192.168.1.1/', 'http://169.254.169.254/latest/meta-data/', 'http://localhost/',
        'http://localhost:3000/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[fe80::1]/', 'http://0.0.0.0/', 'http://2130706433/', 'http://foo.internal/', 'http://intranet/',
        'file:///etc/passwd', 'ftp://example.com/', 'http://user:pw@example.com/', 'http://example.com:22/', 'javascript:alert(1)'];
      for (const url of bad) { const r = await c2('POST', '/api/site/inspect', { token: tok, body: { url } }); assert.equal(r.status, 400, url + ' -> ' + r.status + ' ' + r.text); }
      assert.equal((await c2('POST', '/api/site/inspect', { token: tok, body: {} })).status, 400);
      assert.equal((await c2('POST', '/api/site/inspect', { body: { url: 'https://example.com' } })).status, 401);
      const S = require('../src/site');
      for (const ip of ['127.0.0.1', '10.0.0.1', '100.64.0.1', '169.254.169.254', '172.31.255.255', '192.168.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fc00::1', 'fd12::1', 'fe80::1', '::ffff:10.0.0.1', '::ffff:7f00:1', '2001:db8::1'])
        assert.ok(S.isBlockedIp(ip), ip);
      for (const ip of ['8.8.8.8', '93.184.216.34', '172.32.0.1', '2606:4700:4700::1111']) assert.ok(!S.isBlockedIp(ip), ip);
      // a hostname that RESOLVES to a private address is refused (DNS rebinding / internal names)
      await assert.rejects(() => S.checkTarget('http://evil.example.com/', async () => [{ address: '10.0.0.5' }]), /not a public website/);
      await assert.rejects(() => S.checkTarget('http://mixed.example.com/', async () => [{ address: '8.8.8.8' }, { address: '127.0.0.1' }]), /not a public website/);
    });
    await t('site inspect: redirects re-checked, caps, parsing', async () => {
      const S = require('../src/site');
      const resolve = async h => [{ address: h === 'shop.example.com' || h === 'other.example.com' ? '93.184.216.34' : h === 'sneaky.example.com' ? '192.168.5.5' : '93.184.216.34' }];
      const page = `<!doctype html><html><head><title>Fern &amp; Way</title><meta name="description" content="Plants for small homes"><meta property="og:site_name" content="Fernway">
        <meta property="og:image" content="/img/og.png"><meta name="theme-color" content="#2d6a4f"><style>:root{--brand:#E76F51;--bg:#ffffff;--ink:#222} a{color:#e76f51} .x{color:#888888;background:#f4a261}</style></head>
        <body><script>var x='<h1>no</h1>'</script><h1>Plants that stay alive</h1><h2>Shop <b>ferns</b></h2><p>Hello &amp; welcome to our shop.</p>
        <a href="/products/boston-fern">a</a><a href="/collections/low-light#top">b</a><a href="/about">no</a><a href="https://elsewhere.com/products/x">no</a><a href="mailto:a@b.c">no</a><a href="/products/boston-fern">dup</a></body></html>`;
      const ok = async (target) => ({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: page });
      const r = await S.inspect('https://shop.example.com/', { resolve, transport: ok });
      assert.equal(r.title, 'Fern & Way'); assert.equal(r.description, 'Plants for small homes'); assert.equal(r.siteName, 'Fernway');
      assert.equal(r.logo, 'https://shop.example.com/img/og.png');
      assert.deepEqual(r.colors, ['#2d6a4f', '#e76f51', '#f4a261']); // theme-color first, grays and white dropped, most frequent next
      assert.deepEqual(r.headings, ['Plants that stay alive', 'Shop ferns']);
      assert.ok(r.textSample.includes('Hello & welcome') && !r.textSample.includes('<') && !r.textSample.includes('var x'));
      assert.deepEqual(r.links, ['https://shop.example.com/products/boston-fern', 'https://shop.example.com/collections/low-light']);
      // redirects to private targets are refused at every hop
      for (const loc of ['http://169.254.169.254/latest/meta-data/', 'http://localhost/admin', 'http://127.0.0.1:8080/', 'http://10.0.0.1/', 'http://sneaky.example.com/']) {
        const seen = [];
        const tr = async (target) => { seen.push(target.url.hostname); return target.url.hostname === 'shop.example.com' ? { status: 302, headers: { location: loc }, body: '' } : ok(); };
        await assert.rejects(() => S.inspect('https://shop.example.com/', { resolve, transport: tr }), /not a public website/, loc);
        assert.deepEqual(seen, ['shop.example.com'], 'must not request ' + loc);
      }
      // a relative redirect and a public redirect are followed; more than 3 hops is refused
      let hops = 0;
      const rel = async (target) => (hops++ < 2 ? { status: 301, headers: { location: '/next' + hops }, body: '' } : ok());
      assert.equal((await S.inspect('https://shop.example.com/', { resolve, transport: rel })).title, 'Fern & Way');
      const loop = async () => ({ status: 302, headers: { location: 'https://other.example.com/' }, body: '' });
      await assert.rejects(() => S.inspect('https://shop.example.com/', { resolve, transport: loop }), /Too many redirects/);
      // non-HTML and error statuses
      await assert.rejects(() => S.inspect('https://shop.example.com/', { resolve, transport: async () => ({ status: 200, headers: { 'content-type': 'application/pdf' }, body: '' }) }), /not a web page/);
      await assert.rejects(() => S.inspect('https://shop.example.com/', { resolve, transport: async () => ({ status: 500, headers: {}, body: '' }) }), /error/);
      // route end to end with the injected transport; status codes from the error helper pass through
      const app3 = await buildApp({ pool, secretKey: process.env.SECRET_KEY, siteOpts: { resolve, transport: ok } });
      const via = await app3.inject({ method: 'POST', url: '/api/site/inspect', headers: { authorization: 'Bearer ' + tok }, payload: { url: 'shop.example.com' } });
      assert.equal(via.statusCode, 200); assert.equal(via.json().siteName, 'Fernway');
      await app3.close();
    });
    await t('site inspect: real transport caps body at 2 MB and times out', async () => {
      // 127.0.0.1 is blocked by design, so drive the transport directly against a local server.
      const http = require('http'); const S = require('../src/site');
      const srv = http.createServer((q, res) => {
        if (q.url === '/slow') return; // never answers
        res.writeHead(200, { 'content-type': 'text/html' }); res.write('<html><head><title>Big</title></head><body>');
        const chunk = Buffer.alloc(64 * 1024, 'a'); let n = 0; const iv = setInterval(() => { if (res.destroyed || n++ > 100) { clearInterval(iv); res.destroyed || res.end(); } else res.write(chunk); }, 1);
        res.on('close', () => clearInterval(iv));
      }).listen(0, '127.0.0.1'); await new Promise(r => srv.on('listening', r));
      const port = srv.address().port;
      const mk = p => ({ url: new URL('http://127.0.0.1:' + port + p), ip: '127.0.0.1' });
      // reach the default transport through fetchPage with a resolver check bypassed by a stub that returns it
      const big = await S.fetchPage('http://example.com/', { resolve: async () => ['93.184.216.34'], transport: async (t, d) => S._transport(mk('/'), d) }).catch(e => e);
      assert.ok(big.html && big.html.length <= 2 * 1024 * 1024 && big.html.length > 1024 * 1024, 'body capped near 2 MB, got ' + (big.html && big.html.length));
      const t0 = Date.now();
      await assert.rejects(() => S.fetchPage('http://example.com/', { timeoutMs: 600, resolve: async () => ['93.184.216.34'], transport: async (t, d) => S._transport(mk('/slow'), d) }), /too long/);
      assert.ok(Date.now() - t0 < 3000);
      srv.close(); srv.closeAllConnections && srv.closeAllConnections();
    });
    await t('no response ever contained a stored secret or token hash', async () => {
      assert.ok(bodies.length > 20);
      for (const b of bodies) { assert.ok(!b.includes(SECRET)); assert.ok(!b.includes('secret_enc')); }
    });
    await t('delete connection', async () => {
      assert.equal((await c2('DELETE', `/api/connections/${connId}`, { token: tok })).status, 200);
      assert.equal((await c2('GET', '/api/connections', { token: tok })).json.length, 0);
    });
    await t('migrations idempotent on second boot', async () => {
      const before = (await pool.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n;
      assert.deepEqual(await migrate(pool), []);
      const app2 = await buildApp({ pool, secretKey: process.env.SECRET_KEY });
      assert.equal((await app2.inject({ method: 'GET', url: '/health' })).statusCode, 200);
      assert.equal((await pool.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n, before);
      await app2.close();
    });
    await t('production refuses to start without SECRET_KEY', async () => {
      await assert.rejects(() => buildApp({ pool, secretKey: undefined, production: true }), /SECRET_KEY/);
    });
    await app.close(); await pool.end();
  } catch (e) { failed++; console.error('SETUP FAIL', e); }
  finally { stop(); }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
