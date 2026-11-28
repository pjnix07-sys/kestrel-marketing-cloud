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
