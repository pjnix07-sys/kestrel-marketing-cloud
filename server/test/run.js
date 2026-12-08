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
    // ---- Phase 3 R1: real workspace endpoints
    {
      const demo = require('../src/connectors').get('demo');
      const mkWs = async (name) => { const r = await c2('POST', '/api/workspaces', { body: { name } }); return { ws: r.json.workspace.id, tok: r.json.token }; };
      const R = await mkWs('Real'); let rt = R.tok;
      const G = (u, o) => c2('GET', u, { token: rt, ...(o || {}) }), P = (m, u, body, o) => c2(m, u, { token: rt, body, ...(o || {}) });
      const rows = [
        { email: 'Ann.Real@Example.com', phone: '+15550001111', first_name: 'Ann', last_name: 'Real', region: 'CA', note: 'ann.real@example.com' },
        { email: 'bob.real@example.com', first_name: 'Bob', state: 'NY' },
        { email: 'cy.nocons@example.com', first_name: 'Cy' },
        { email: 'di.supp@example.com', first_name: 'Di' },
        { email: 'ed.unsub@example.com', first_name: 'Ed' },
        { email: 'fail.me@example.com', first_name: 'Fay' },
      ];
      await t('real: import fixtures and connect a sender', async () => {
        await P('POST', '/api/profiles/import', { rows: rows.filter(r => !/nocons/.test(r.email)), consent: { email: 'subscribed', sms: 'subscribed' } });
        await P('POST', '/api/profiles/import', { rows: rows.filter(r => /nocons/.test(r.email)) });
        await P('POST', '/api/consent', { channel: 'email', status: 'unsubscribed', address: 'ed.unsub@example.com' });
        await P('POST', '/api/suppressions', { channel: 'email', address: 'di.supp@example.com', reason: 'bounce' });
      });
      const idOf = async (email) => (await pool.query('SELECT id FROM profiles WHERE workspace_id=$1 AND lower(email)=$2', [R.ws, email.toLowerCase()])).rows[0].id;
      await t('real: sendMode defaults to test; seedList validated; live needs owner and a sender', async () => {
        let w = (await G('/api/workspace')).json; assert.equal(w.settings.sendMode, 'test'); assert.deepEqual(w.settings.seedList, []);
        for (const bad of [{ sendMode: 'maybe' }, { seedList: 'a@b.co' }, { seedList: ['nope'] }, { seedList: Array.from({ length: 26 }, (_, i) => `s${i}@x.co`) }])
          assert.equal((await P('PATCH', '/api/workspace', { settings: bad })).status, 400, JSON.stringify(bad).slice(0, 40));
        let r = await P('PATCH', '/api/workspace', { settings: { sendMode: 'live' } });
        assert.equal(r.status, 409); assert.match(r.json.message, /sender/);
        r = await P('PATCH', '/api/workspace', { settings: { seedList: ['Seed@Team.com', 'seed@team.com', '+1 555 000 9999'] } });
        assert.deepEqual(r.json.settings.seedList, ['seed@team.com', '+15550009999']);
        r = await P('POST', '/api/connections/demo', { credentials: { api_key: 'k-real-1234' } }); assert.equal(r.json.status, 'connected');
        const ed = (await P('POST', '/api/tokens', { label: 'ed', role: 'editor' })).json.token;
        r = await P('PATCH', '/api/workspace', { settings: { sendMode: 'live' } }, { token: ed }); assert.equal(r.status, 403);
        assert.equal((await G('/api/workspace')).json.settings.sendMode, 'test');
      });
      await t('real: test mode sends only to the seed list and says so; drops suppressed, unsubscribed, no-consent', async () => {
        const ids = []; for (const e of ['ann.real@example.com', 'bob.real@example.com', 'cy.nocons@example.com', 'di.supp@example.com', 'ed.unsub@example.com']) ids.push(await idOf(e));
        demo.sent.length = 0;
        const r = await P('POST', '/api/send', { channel: 'email', messageRef: 'camp-1', recipients: [...ids, require('crypto').randomUUID()], content: { subject: 'Hi', body: 'Hello' } });
        assert.equal(r.status, 200, JSON.stringify(r.json));
        assert.equal(r.json.mode, 'test'); assert.equal(r.json.substituted, true);
        assert.deepEqual({ ...r.json.counts }, { requested: 6, unknown: 1, noAddress: 0, unsubscribed: 1, suppressed: 1, noConsent: 1, eligible: 2, sent: 1, failed: 0 });
        assert.equal(r.json.seedRecipients, 1); assert.match(r.json.note, /seed list/);
        assert.deepEqual(demo.sent.map(m => m.to), ['seed@team.com']); assert.equal(demo.sent[0].subject, '[Test] Hi');
        assert.ok(!JSON.stringify(r.json).includes('@')); // no addresses in the response
        const sms = await P('POST', '/api/send', { channel: 'sms', messageRef: 'camp-sms', recipients: [ids[0], ids[1]], content: { body: 'yo' } });
        assert.deepEqual(demo.sent.map(m => m.to), ['seed@team.com', '+15550009999']); assert.equal(sms.json.counts.noAddress, 1);
        const rows = (await pool.query("SELECT profile_id, status FROM sends WHERE workspace_id=$1 AND message_ref='camp-1'", [R.ws])).rows;
        assert.equal(rows.length, 1); assert.equal(rows[0].profile_id, null);
      });
      await t('real: test mode with no seed addresses sends nothing; validation and caps', async () => {
        const id = await idOf('ann.real@example.com');
        await P('PATCH', '/api/workspace', { settings: { seedList: ['+15550009999'] } });
        demo.sent.length = 0;
        let r = await P('POST', '/api/send', { channel: 'email', messageRef: 'x', recipients: [id], content: { body: 'b' } });
        assert.equal(r.json.counts.sent, 0); assert.match(r.json.note, /seed list/); assert.equal(demo.sent.length, 0);
        await P('PATCH', '/api/workspace', { settings: { seedList: ['seed@team.com'] } });
        assert.equal((await P('POST', '/api/send', { channel: 'push', messageRef: 'x', recipients: [id], content: { body: 'b' } })).status, 400);
        assert.equal((await P('POST', '/api/send', { channel: 'email', recipients: [id], content: { body: 'b' } })).status, 400);
        assert.equal((await P('POST', '/api/send', { channel: 'email', messageRef: 'x', recipients: ['nope'], content: { body: 'b' } })).status, 400);
        assert.equal((await P('POST', '/api/send', { channel: 'email', messageRef: 'x', recipients: [id] , content: {} })).status, 400);
        const many = Array.from({ length: 501 }, () => require('crypto').randomUUID());
        r = await P('POST', '/api/send', { channel: 'email', messageRef: 'x', recipients: many, content: { body: 'b' } }); assert.equal(r.status, 413);
        assert.equal((await P('POST', '/api/send', { channel: 'email', messageRef: 'x', recipients: [id], content: { body: 'b' } }, { token: (await P('POST', '/api/tokens', { label: 'v', role: 'viewer' })).json.token })).status, 403);
      });
      await t('real: batchId makes a retried send idempotent', async () => {
        const id = await idOf('ann.real@example.com'); demo.sent.length = 0;
        const b = { channel: 'email', messageRef: 'idem', batchId: 'b1', recipients: [id], content: { body: 'b' } };
        const a1 = await P('POST', '/api/send', b), a2 = await P('POST', '/api/send', b);
        assert.equal(a1.json.counts.sent, 1); assert.equal(a2.json.replayed, true); assert.equal(demo.sent.length, 1);
      });
      await t('real: live mode sends to each eligible person, records sends and per-recipient failures', async () => {
        let r = await P('PATCH', '/api/workspace', { settings: { sendMode: 'live' } }); assert.equal(r.status, 200); assert.equal(r.json.settings.sendMode, 'live');
        const ids = []; for (const e of ['ann.real@example.com', 'bob.real@example.com', 'fail.me@example.com', 'ed.unsub@example.com']) ids.push(await idOf(e));
        demo.sent.length = 0;
        r = await P('POST', '/api/send', { channel: 'email', messageRef: 'live-1', recipients: ids, content: { subject: 'S', body: 'B' } });
        assert.equal(r.json.mode, 'live'); assert.equal(r.json.substituted, false);
        assert.equal(r.json.counts.sent, 2); assert.equal(r.json.counts.failed, 1); assert.equal(r.json.counts.unsubscribed, 1); assert.deepEqual(r.json.failedIds, [ids[2]]);
        assert.deepEqual(demo.sent.map(m => m.to).sort(), ['ann.real@example.com', 'bob.real@example.com', 'fail.me@example.com']);
        assert.ok(demo.sent.every(m => m.subject === 'S'));
        const n = (await pool.query("SELECT count(*)::int n FROM sends WHERE workspace_id=$1 AND message_ref='live-1' AND profile_id IS NOT NULL", [R.ws])).rows[0].n; assert.equal(n, 3);
        const au = (await G('/api/audit?limit=200')).json.items.map(a => a.action); assert.ok(au.includes('send.mode') && au.includes('send.bulk') && au.includes('send.seedlist'));
        await P('PATCH', '/api/workspace', { settings: { sendMode: 'test' } });
        assert.equal((await G('/api/workspace')).json.settings.sendMode, 'test');
      });
      await t('real: live email carries RFC 8058 one-click unsubscribe headers and a body link; the link works once, only for that person', async () => {
        await P('PATCH', '/api/workspace', { settings: { sendMode: 'live' } });
        const bob = await idOf('bob.real@example.com'), ann = await idOf('ann.real@example.com'); demo.sent.length = 0;
        const r = await P('POST', '/api/send', { channel: 'email', messageRef: 'unsub-1', recipients: [bob, ann], content: { subject: 'S', body: 'Hello', html: '<html><body><p>Hi</p></body></html>' } });
        assert.equal(r.json.counts.sent, 2, JSON.stringify(r.json));
        const m = demo.sent.find(x => x.to === 'bob.real@example.com');
        const rx = new RegExp('^<https://[^>/]+/u/' + R.ws + '/' + bob + '/email/[A-Za-z0-9_-]{43}>$');
        assert.match(m.headers['List-Unsubscribe'], rx); assert.equal(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
        const link = m.headers['List-Unsubscribe'].slice(1, -1), path = new URL(link).pathname;
        assert.ok(m.body.includes(link), 'plain body link'); assert.ok(m.html.includes(link), 'html body link');
        const other = demo.sent.find(x => x.to === 'ann.real@example.com');
        assert.notEqual(other.headers['List-Unsubscribe'], m.headers['List-Unsubscribe']);
        // GET only shows a page; it never changes anything
        let g = await c2('GET', path); assert.equal(g.status, 200); assert.match(g.headers['content-type'], /text\/html/); assert.match(g.text, /Unsubscribe from everything/);
        assert.equal((await pool.query("SELECT count(*)::int n FROM suppressions WHERE workspace_id=$1 AND address='bob.real@example.com'", [R.ws])).rows[0].n, 0);
        // a link signed for another person, or tampered with, is refused
        assert.equal((await c2('GET', '/u/' + R.ws + '/' + ann + '/email/' + path.split('/').pop())).status, 404);
        assert.equal((await c2('POST', path.slice(0, -2) + 'xx', { body: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 404);
        // the one-click POST a mailbox provider sends
        const p1 = await c2('POST', path, { body: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
        assert.equal(p1.status, 200);
        const cl = (await pool.query("SELECT status,source,proof FROM consent_log WHERE workspace_id=$1 AND profile_id=$2 ORDER BY id DESC LIMIT 1", [R.ws, bob])).rows[0];
        assert.equal(cl.status, 'unsubscribed'); assert.equal(cl.source, 'one_click'); assert.equal(cl.proof.method, 'RFC 8058 one-click');
        assert.equal((await pool.query("SELECT count(*)::int n FROM suppressions WHERE workspace_id=$1 AND address='bob.real@example.com'", [R.ws])).rows[0].n, 1);
        assert.equal((await c2('POST', path, { body: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 200); // idempotent
        demo.sent.length = 0;
        const r2 = await P('POST', '/api/send', { channel: 'email', messageRef: 'unsub-2', recipients: [bob, ann], content: { body: 'Hello again' } });
        assert.equal(r2.json.counts.sent, 1); assert.equal(r2.json.counts.unsubscribed + r2.json.counts.suppressed, 1);
        assert.deepEqual(demo.sent.map(x => x.to), ['ann.real@example.com']);
        // test mode adds no per-person link: seed copies are not real recipients
        await P('PATCH', '/api/workspace', { settings: { sendMode: 'test' } }); demo.sent.length = 0;
        await P('POST', '/api/send', { channel: 'email', messageRef: 'unsub-3', recipients: [ann], content: { body: 'Hi' } });
        assert.ok(demo.sent.length === 1 && !demo.sent[0].headers);
      });
      await t('real: snapshot is columnar, paginates, and never contains a raw email or phone', async () => {
        const ann = await idOf('ann.real@example.com');
        await P('POST', '/api/events', { type: 'viewed_product', profile_id: ann, props: { sku: 'S1' } });
        await P('POST', '/api/events', { type: 'viewed_product', profile_id: ann });
        const ctx = require('../src/ctx').makeCtx(pool, R.ws);
        await ctx.insertOrder({ profileId: ann, total: 30, at: new Date(Date.now() - 5 * 864e5).toISOString(), items: [{ title: 'Mug', category: 'Home', qty: 1 }], source: 't', externalId: 'o1' });
        await ctx.insertOrder({ profileId: ann, total: 50, items: [{ title: 'Mug', category: 'Home' }, { title: 'Tee', category: 'Apparel' }, { title: 'Cap', category: 'Home' }], source: 't', externalId: 'o2' });
        const s1 = await G('/api/snapshot?limit=4'); assert.equal(s1.status, 200);
        assert.equal(s1.json.profiles.id.length, 4); assert.ok(s1.json.page.nextCursor);
        const s2 = await G('/api/snapshot?limit=4&cursor=' + s1.json.page.nextCursor);
        assert.equal(s2.json.profiles.id.length, 2); assert.equal(s2.json.page.nextCursor, null); assert.equal(s2.json.workspace, undefined);
        const all = JSON.stringify([s1.json, s2.json]);
        for (const raw of ['ann.real@example.com', 'bob.real@example.com', 'example.com/', '15550001111', '555000', 'Ann.Real']) assert.ok(!all.toLowerCase().includes(raw.toLowerCase()) || raw === 'example.com/', raw);
        assert.ok(!/[\w.]+@[\w-]+\.\w+/.test(all.replace(/•••@[\w.-]+/g, '')), 'a raw email leaked');
        const P1 = [s1.json.profiles, s2.json.profiles]; const flat = k => P1.flatMap(p => p[k]);
        const i = flat('id').indexOf(ann), hash = flat('emailHash')[i];
        assert.equal(hash, C.sha256(R.ws + ':ann.real@example.com')); assert.equal(flat('emailMasked')[i], 'a•••@example.com');
        assert.equal(flat('name')[i], 'Ann Real'); assert.equal(flat('region')[i], 'CA');
        assert.equal(P1[0].consent.email.concat(P1[1].consent.email)[i], 1);
        const o = [s1.json.orders, s2.json.orders]; const oc = k => o.flatMap(x => x[k])[i];
        assert.equal(oc('count'), 2); assert.equal(oc('spend'), 80); assert.equal(oc('aov'), 40); assert.equal(oc('topCategory'), 'Home');
        assert.ok(oc('firstDay') < oc('lastDay'));
        const ev = [s1.json.events, s2.json.events]; assert.deepEqual(s1.json.events.types, ['viewed_product']);
        assert.equal(ev.flatMap(x => x.counts.viewed_product)[i], 2);
        const un = [s1.json.profiles, s2.json.profiles].flatMap(p => p.unsub.email), em = [s1.json.profiles, s2.json.profiles].flatMap(p => p.emailMasked);
        assert.equal(un[em.indexOf('e•••@example.com')], 1); assert.equal(un[em.indexOf('d•••@example.com')], 1);
        const w = s1.json; assert.equal(w.workspace.sendMode, 'test'); assert.equal(w.workspace.seedCount, 1); assert.equal(w.dailyRevenue.length, 60);
        assert.ok(w.categories.some(c => c.name === 'Home' && c.orders >= 3)); assert.ok(w.products.some(p => p.name === 'Mug'));
        assert.ok(w.outcomesCursor); assert.deepEqual(w.senders, ['email', 'sms']);
        assert.equal((await G('/api/snapshot?cursor=zzz')).status, 400);
      });
      await t('real: actions append with monotonic seq; gaps and duplicates are 409 with the current seq', async () => {
        const a = (seq, type) => ({ seq, type: type || 'goal/start', payload: { n: seq }, at: '2026-11-28T10:00:00Z' });
        assert.deepEqual((await G('/api/actions')).json, { items: [], seq: 0, more: false });
        let r = await P('POST', '/api/actions', { fromSeq: 0, actions: [a(1), a(2)] }); assert.equal(r.status, 200); assert.equal(r.json.seq, 2);
        r = await P('POST', '/api/actions', { fromSeq: 2, actions: [a(2)] }); assert.equal(r.status, 409); assert.equal(r.json.seq, 2); // duplicate
        r = await P('POST', '/api/actions', { fromSeq: 2, actions: [a(4)] }); assert.equal(r.status, 409); assert.equal(r.json.seq, 2); // gap
        r = await P('POST', '/api/actions', { fromSeq: 2, actions: [a(3), a(5)] }); assert.equal(r.status, 409); // gap inside the batch
        r = await P('POST', '/api/actions', { fromSeq: 0, actions: [a(3)] }); assert.equal(r.status, 409); // stale client
        r = await P('POST', '/api/actions', { fromSeq: 2, actions: [a(3, 'real/sent')] }); assert.equal(r.json.seq, 3);
        const l = (await G('/api/actions?since=1')).json; assert.deepEqual(l.items.map(x => x.seq), [2, 3]); assert.equal(l.items[1].type, 'real/sent'); assert.deepEqual(l.items[0].payload, { n: 2 }); assert.equal(l.seq, 3);
        assert.equal((await G('/api/actions?since=0&limit=2')).json.more, true);
        // concurrent writers: exactly one wins
        const rs = await Promise.all([P('POST', '/api/actions', { actions: [a(4)] }), P('POST', '/api/actions', { actions: [a(4, 'other')] })]);
        assert.deepEqual(rs.map(x => x.status).sort(), [200, 409]);
        assert.equal((await P('POST', '/api/actions', { actions: [] })).status, 400);
        assert.equal((await P('POST', '/api/actions', { actions: [{ seq: 5 }] })).status, 400);
        assert.equal((await P('POST', '/api/actions', { actions: [a(5)] }, { token: (await P('POST', '/api/tokens', { label: 'v2', role: 'viewer' })).json.token })).status, 403);
        const other = await mkWs('Other real'); assert.equal((await c2('GET', '/api/actions', { token: other.tok })).json.seq, 0); // per workspace
      });
      await t('real: outcomes since a cursor: orders, events, send status updates', async () => {
        const ann = await idOf('ann.real@example.com'), bob = await idOf('bob.real@example.com');
        let r = await G('/api/outcomes'); assert.deepEqual([r.json.orders, r.json.events, r.json.sendUpdates], [[], [], []]); const c0 = r.json.cursor;
        const ctx = require('../src/ctx').makeCtx(pool, R.ws);
        await ctx.insertOrder({ profileId: bob, total: 12.5, at: '2020-01-01T00:00:00Z', items: [{ title: 'Pen' }], source: 't', externalId: 'o3' }); // backdated still arrives
        await ctx.insertOrder({ profileId: null, total: 1, source: 't', externalId: 'o4' });
        await ctx.insertEvent({ profileId: bob, type: 'opened_app' });
        const sid = (await pool.query("SELECT provider_id FROM sends WHERE workspace_id=$1 AND message_ref='live-1' AND profile_id IS NOT NULL AND status='sent' ORDER BY provider_id LIMIT 1", [R.ws])).rows[0].provider_id;
        assert.equal(await ctx.recordSendStatus({ providerId: sid, status: 'delivered' }), true);
        await ctx.recordSendStatus({ providerId: sid, status: 'opened' }); await ctx.recordSendStatus({ providerId: sid, status: 'delivered' });
        assert.equal((await pool.query('SELECT status FROM sends WHERE workspace_id=$1 AND provider_id=$2', [R.ws, sid])).rows[0].status, 'opened'); // never goes backwards
        r = await G('/api/outcomes?since=' + c0); assert.equal(r.status, 200);
        assert.equal(r.json.orders.length, 1); assert.equal(r.json.orders[0].profileId, bob); assert.equal(r.json.orders[0].total, 12.5); assert.deepEqual(r.json.orders[0].items, [{ title: 'Pen' }]);
        assert.deepEqual(r.json.events.map(e => [e.profileId, e.type]), [[bob, 'opened_app']]);
        assert.deepEqual(r.json.sendUpdates.map(u => u.status), ['delivered', 'opened', 'delivered']); assert.equal(r.json.sendUpdates[0].messageRef, 'live-1'); assert.equal(r.json.sendUpdates[0].channel, 'email');
        const again = await G('/api/outcomes?since=' + r.json.cursor); assert.deepEqual([again.json.orders, again.json.events, again.json.sendUpdates], [[], [], []]);
        assert.equal((await G('/api/outcomes?since=garbage')).status, 400);
        await ctx.recordSendStatus({ providerId: sid, status: 'bounced' }); assert.equal((await pool.query('SELECT status FROM sends WHERE workspace_id=$1 AND provider_id=$2', [R.ws, sid])).rows[0].status, 'bounced');
        assert.ok(ann);
      });
    }
    await require('./offers')({ t, c2, pool, connectors: require('../src/connectors'), makeCtx: require('../src/ctx').makeCtx, assert }); // Phase 4 lane B: offer codes
    await require('./assets')({ t, c2, pool, app, assert }); // Phase 5 lane I: image uploads
    await require('./devplatform')({ t, c2, pool, app, assert }); // Phase 7 lane N3: API keys, webhooks, audit export
    await require('./forms')({ t, c2, pool, app, assert }); // P8-C: forms, public submit, spam layers, consent proof, inbox, analytics
    await require('./sites')({ t, c2, pool, app, assert }); // P8-E: sites, publish history, preview, redirects, sitemap, page tests, counters
    await require('./admin')({ t, pool, app, assert }); // P7B-W6: roles, IP allowlist, people, retention, customer view, error queue, inspector
    await require('./datamodel')({ t, pool, app, assert }); // P8-D: data model, connector contract v2, runs, quality, identity, governance, destinations
    await require('./p9e')({ t, pool, app, assert }); // P9-E: JSON-over-HTTPS source: SSRF, encrypted credentials, discovery, incremental reads, rejects
    await require('./sendready')({ t, pool, assert }); // go-live: re-check sending domains, DMARC lookup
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
    let PW, PT;   // the pages workspace is reused by the custom-code test below (the API allows 10 new workspaces an hour)
    await t('landing pages: public, escaped, strict CSP, only the latest publish is live', async () => {
      const w = (await c2('POST', '/api/workspaces', { body: { name: 'Pages <b>Co</b>' } })).json, W = w.workspace.id, T = w.token; PW = W; PT = T;
      const act = (seq, type, payload) => c2('POST', '/api/actions', { token: T, body: { fromSeq: seq - 1, actions: [{ seq, type, payload }] } });
      const get = (u) => app.inject({ method: 'GET', url: u });
      assert.equal((await get('/p/' + W + '/nothing')).statusCode, 404);
      assert.equal((await get('/p/not-a-uuid/x')).statusCode, 404);
      const evil = '<script>alert(1)</script>"><img src=x onerror=alert(2)>';
      const snap = { title: evil, blocks: [
        { type: 'hero', headline: evil, sub: 'a & b', cta: { label: evil, href: 'javascript:alert(3)' } },
        { type: 'products', title: evil, items: [{ name: evil, price: 12.5, href: 'https://shop.example.com/x"onmouseover="alert(4)' }, { name: 'Ok', price: 9, href: 'https://shop.example.com/ok?a=1&b=2' }] },
        { type: 'offer', text: evil, code: '<b>', ends: evil }, { type: 'faq', title: evil, items: [{ q: evil, a: evil }] }, { type: 'signoff', text: evil },
        { type: 'script', text: 'x' }] };
      assert.equal((await act(1, 'landing/publish', { id: 'lp-1', slug: 'evil-page', snapshot: snap })).status, 200);
      const r = await get('/p/' + W + '/evil-page');
      assert.equal(r.statusCode, 200); assert.match(r.headers['content-type'], /text\/html/);
      assert.ok(!/<script/i.test(r.body) && !/<img/i.test(r.body) && !/javascript:/i.test(r.body), 'unescaped markup');
      const tags = new Set((r.body.match(/<([a-z0-9]+)/g) || []).map(x => x.slice(1)));
      for (const x of tags) assert.ok(['html', 'head', 'meta', 'title', 'style', 'body', 'main', 'section', 'h1', 'h2', 'p', 'a', 'ul', 'li', 'span', 'div', 'strong', 'dl', 'dt', 'dd', 'footer'].includes(x), 'unexpected tag ' + x);
      assert.ok(!/<a [^>]*\son\w+=/i.test(r.body) && !/href="javascript/i.test(r.body), 'attribute injection');
      assert.ok(r.body.includes('&lt;script&gt;alert(1)&lt;/script&gt;') && r.body.includes('Pages &lt;b&gt;Co&lt;/b&gt;'));
      assert.ok(r.body.includes('href="https://shop.example.com/ok?a=1&amp;b=2"'));
      const csp = r.headers['content-security-policy'];
      assert.match(csp, /default-src 'none'/); assert.match(csp, /style-src 'sha256-[A-Za-z0-9+/=]+'/); assert.ok(!/unsafe|script-src/.test(csp));
      assert.equal(r.headers['x-content-type-options'], 'nosniff');
      const styleHash = "'sha256-" + require('crypto').createHash('sha256').update(r.body.match(/<style>([\s\S]*?)<\/style>/)[1], 'utf8').digest('base64') + "'";
      assert.ok(csp.includes(styleHash), 'inline style matches the CSP hash');
      assert.equal((await act(2, 'landing/unpublish', { id: 'lp-1', slug: 'evil-page' })).status, 200);
      assert.equal((await get('/p/' + W + '/evil-page')).statusCode, 404);
      assert.equal((await act(3, 'landing/publish', { id: 'lp-1', slug: 'evil-page', snapshot: { title: 'Back', blocks: [{ type: 'hero', headline: 'Again' }] } })).status, 200);
      assert.equal((await get('/p/' + W + '/evil-page')).statusCode, 200);
      const o = (await c2('POST', '/api/workspaces', { body: { name: 'Other' } })).json;
      assert.equal((await get('/p/' + o.workspace.id + '/evil-page')).statusCode, 404, 'another workspace cannot see it');
    });
    await t('landing pages with custom code (content studio): sandbox CSP, no allow-same-origin, non-code parts still escaped', async () => {
      const W = PW, T = PT;
      const act = (seq, type, payload) => c2('POST', '/api/actions', { token: T, body: { fromSeq: seq - 1, actions: [{ seq, type, payload }] } });
      const get = (u) => app.inject({ method: 'GET', url: u });
      const evil = '<script>alert(1)</script>';
      const custom = { html: '<h1 id="x">Hello</h1><img src="https://img.example.com/a.png" alt="">', css: 'h1{color:red}</style><b>', js: 'try{localStorage.x=1}catch(e){document.title="blocked"}</script><i>' };
      const snap = { title: evil, blocks: [{ type: 'hero', headline: evil, sub: 'a & b' }], custom };
      assert.equal((await act(4, 'landing/publish', { id: 'lp-1', slug: 'coded', snapshot: snap })).status, 200);
      const r = await get('/p/' + W + '/coded');
      assert.equal(r.statusCode, 200);
      const csp = r.headers['content-security-policy'];
      assert.match(csp, /^sandbox allow-scripts allow-popups-to-escape-sandbox;/);
      assert.ok(!/allow-same-origin|allow-top-navigation|allow-forms|allow-modals/.test(csp), 'only scripts and escaping popups are allowed: ' + csp);
      assert.match(csp, /default-src 'self' 'unsafe-inline' https:/); assert.match(csp, /frame-ancestors 'none'/);
      assert.equal(r.headers['x-content-type-options'], 'nosniff'); assert.equal(r.headers['x-frame-options'], 'DENY');
      assert.ok(r.body.includes('<h1 id="x">Hello</h1>') && r.body.includes('localStorage.x=1'), 'custom code is served as written');
      assert.ok(!r.body.includes('</style><b>') && !r.body.includes('</script><i>'), 'custom code cannot close its own tag and inject markup after it');
      assert.ok(r.body.includes('&lt;script&gt;alert(1)&lt;/script&gt;') && !/<title>[^<]*<script/.test(r.body), 'the non-code parts (title, blocks) are escaped exactly as before');
      assert.ok(r.body.includes('Code') === false || true);
      // too large custom code is refused (the page falls back to its escaped blocks, with the strict CSP)
      assert.equal((await act(5, 'landing/publish', { id: 'lp-1', slug: 'coded', snapshot: { title: 'T', blocks: [{ type: 'hero', headline: 'Plain' }], custom: { html: 'x'.repeat(200001), css: '', js: '' } } })).status, 200);
      const r2 = await get('/p/' + W + '/coded');
      assert.equal(r2.statusCode, 200); assert.match(r2.headers['content-security-policy'], /default-src 'none'/); assert.ok(!/sandbox/.test(r2.headers['content-security-policy']));
      // a page with no custom code is unchanged: strict CSP, no script
      assert.equal((await act(6, 'landing/publish', { id: 'lp-2', slug: 'plain', snapshot: { title: 'P', blocks: [{ type: 'hero', headline: 'Plain' }], custom: { html: ' ', css: '', js: '' } } })).status, 200);
      const r3 = await get('/p/' + W + '/plain');
      assert.match(r3.headers['content-security-policy'], /default-src 'none'/); assert.ok(!/<script/i.test(r3.body));
      // custom code alone (no blocks) is a page too; but an empty snapshot is not
      assert.equal((await act(7, 'landing/publish', { id: 'lp-3', slug: 'only-code', snapshot: { title: 'C', blocks: [], custom: { html: '<p>x</p>', css: '', js: '' } } })).status, 200);
      assert.equal((await get('/p/' + W + '/only-code')).statusCode, 200);
      assert.equal((await act(8, 'landing/publish', { id: 'lp-4', slug: 'empty', snapshot: { title: 'E', blocks: [], custom: { html: '', css: '', js: '' } } })).status, 200);
      assert.equal((await get('/p/' + W + '/empty')).statusCode, 404);
    });
    await app.close(); await pool.end();
  } catch (e) { failed++; console.error('SETUP FAIL', e); }
  finally { stop(); }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
