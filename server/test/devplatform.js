'use strict';
// Phase 7 lane N3: scoped API keys, outbound webhooks (signed, retried, logged) and the filtered audit export.
module.exports = async function devplatformTests({ t, c2, pool, app, assert }) {
  const crypto = require('crypto');
  const DP = require('../src/devplatform');
  let tok, ws, readKey, writeKey, ev = [];
  const J = (m, u, o) => c2(m, u, { token: tok, ...(o || {}) });
  const hmac = (secret, ts, body) => crypto.createHmac('sha256', secret).update(ts + '.' + body).digest('hex');
  await t('developers: set up a workspace', async () => {
    // Made directly: POST /api/workspaces allows 10 an hour and the other suites already use most of them.
    const C = require('../src/crypto');
    ws = crypto.randomUUID(); tok = C.newToken();
    await pool.query('INSERT INTO workspaces(id,name) VALUES($1,$2)', [ws, 'Developers']);
    await pool.query('INSERT INTO tokens(workspace_id,hash,role) VALUES($1,$2,$3)', [ws, C.sha256(tok), 'owner']);
  });

  await t('api keys: shown once, stored hashed, scoped, listed without the secret', async () => {
    let r = await J('POST', '/api/keys', { body: { label: 'Reporting', scopes: ['read'] } });
    assert.equal(r.status, 201); readKey = r.json.key;
    assert.match(readKey, /^mck_/); assert.equal(r.json.prefix, readKey.slice(0, 12)); assert.ok(/not shown again/.test(r.json.note));
    const row = (await pool.query('SELECT * FROM api_keys WHERE id=$1', [r.json.id])).rows[0];
    assert.equal(row.hash, require('../src/crypto').sha256(readKey)); assert.ok(!JSON.stringify(row).includes(readKey), 'the key is nowhere in the row');
    r = await J('POST', '/api/keys', { body: { label: 'Tracker', scopes: ['events:write', 'read'] } }); writeKey = r.json.key;
    const list = await J('GET', '/api/keys');
    assert.equal(list.json.length, 2); assert.ok(!list.text.includes(readKey) && !list.text.includes(writeKey) && !/"hash"/.test(list.text));
    assert.equal((await J('POST', '/api/keys', { body: { label: 'x', scopes: ['everything'] } })).status, 400);
    assert.equal((await J('POST', '/api/keys', { body: { label: 'x', scopes: [] } })).status, 400);
    assert.equal((await c2('GET', '/api/keys')).status, 401);
  });
  await t('api keys: a key does only what its scopes allow and never manages access', async () => {
    assert.equal((await c2('GET', '/api/summary', { token: readKey })).status, 200);
    assert.equal((await c2('POST', '/api/events', { token: readKey, body: { type: 'x' } })).status, 403);
    const w = await c2('POST', '/api/events', { token: writeKey, body: { type: 'page_view', profile: { email: 'a@example.com' } } });
    assert.equal(w.status, 200);
    const b = await c2('POST', '/api/events/batch', { token: writeKey, body: { events: [{ type: 'a' }, { type: 'b', props: { n: 1 } }, {}] } });
    assert.equal(b.status, 200); assert.deepEqual(b.json.results.map(x => x.ok), [true, true, false]);
    assert.equal((await c2('POST', '/api/events/batch', { token: writeKey, body: { events: [] } })).status, 400);
    for (const [m, u] of [['GET', '/api/keys'], ['GET', '/api/tokens'], ['GET', '/api/webhooks'], ['PATCH', '/api/workspace'], ['POST', '/api/send/test']]) assert.equal((await c2(m, u, { token: writeKey, body: {} })).status, 403, m + ' ' + u);
    assert.equal((await c2('GET', '/api/summary', { token: 'mck_nope' })).status, 401);
    const used = (await J('GET', '/api/keys')).json.find(k => k.prefix === readKey.slice(0, 12));
    assert.ok(used.last_used_at, 'last used is recorded');
  });
  await t('api keys: roll with overlap, then the old key stops; revoke is immediate', async () => {
    const id = (await J('GET', '/api/keys')).json.find(k => k.prefix === readKey.slice(0, 12)).id;
    assert.equal((await J('POST', '/api/keys/' + id + '/roll', { body: { overlapHours: 500 } })).status, 400);
    const r = await J('POST', '/api/keys/' + id + '/roll', { body: { overlapHours: 24 } });
    assert.equal(r.status, 201); assert.notEqual(r.json.key, readKey); assert.equal(r.json.old_key.status, 'rolling');
    assert.equal((await c2('GET', '/api/summary', { token: readKey })).status, 200, 'old key works during the overlap');
    assert.equal((await c2('GET', '/api/summary', { token: r.json.key })).status, 200, 'new key works');
    assert.equal((await J('POST', '/api/keys/' + id + '/roll', { body: {} })).status, 409);
    await pool.query("UPDATE api_keys SET expires_at = now() - interval '1 minute' WHERE id=$1", [id]);
    assert.equal((await c2('GET', '/api/summary', { token: readKey })).status, 401, 'old key stops when the overlap ends');
    assert.equal((await J('DELETE', '/api/keys/' + r.json.id)).status, 200);
    assert.equal((await c2('GET', '/api/summary', { token: r.json.key })).status, 401);
    assert.equal((await J('DELETE', '/api/keys/' + r.json.id)).status, 404);
  });

  /* ---- webhooks ---- */
  let ep, secret, mode = 'ok', calls = [];
  app.webhooks.setFetch(async (url, o) => {
    calls.push({ url, body: o.body, headers: o.headers, redirect: o.redirect });
    if (mode === 'throw') throw new Error('connect ECONNREFUSED');
    if (mode === '302') return { status: 302, text: async () => '' };
    if (mode === '500') return { status: 500, text: async () => 'boom' };
    return { status: 200, text: async () => 'ok' };
  });
  await t('webhooks: create shows the secret once; it is stored encrypted', async () => {
    assert.equal((await J('POST', '/api/webhooks', { body: { url: 'ftp://x.example.com', events: ['audit.entry'] } })).status, 400);
    assert.equal((await J('POST', '/api/webhooks', { body: { url: 'https://hooks.example.com/in', events: ['nope'] } })).status, 400);
    const r = await J('POST', '/api/webhooks', { body: { url: 'https://hooks.example.com/in', events: ['event.tracked', 'webhook.test'], description: 'CRM' } });
    assert.equal(r.status, 201); ep = r.json.id; secret = r.json.secret; assert.match(secret, /^whsec_/);
    const row = (await pool.query('SELECT * FROM webhook_endpoints WHERE id=$1', [ep])).rows[0];
    assert.ok(!Buffer.from(row.secret_enc).includes(Buffer.from(secret)), 'secret is not stored in clear');
    const list = await J('GET', '/api/webhooks'); assert.ok(!list.text.includes(secret) && list.json[0].secret_hint === secret.slice(-4));
    assert.equal((await c2('POST', '/api/webhooks', { token: writeKey, body: { url: 'https://h.example.com', events: ['*'] } })).status, 403);
  });
  await t('webhooks: test event is signed with a timestamped HMAC the receiver can verify', async () => {
    calls = [];
    const r = await J('POST', '/api/webhooks/' + ep + '/test');
    assert.equal(r.status, 200); assert.equal(r.json.status, 'delivered'); assert.equal(r.json.test, true);
    const c = calls[0], sig = c.headers['mc-signature'], m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(sig);
    assert.ok(m, sig); assert.equal(m[2], hmac(secret, m[1], c.body)); assert.equal(c.redirect, 'manual');
    assert.equal(JSON.parse(c.body).type, 'webhook.test'); assert.equal(c.headers['mc-event-type'], 'webhook.test');
    assert.ok(Math.abs(Date.now() / 1000 - Number(m[1])) < 30);
  });
  await t('webhooks: events fire on the audit trail, only to subscribed endpoints', async () => {
    calls = [];
    await c2('POST', '/api/events', { token: writeKey, body: { type: 'signup' } });
    await new Promise(r => setTimeout(r, 300));
    const got = calls.map(c => JSON.parse(c.body).type);
    assert.deepEqual(got, ['event.tracked'], 'subscribed to event.tracked, not audit.entry');
    assert.equal(calls.length, 1);
  });
  await t('webhooks: a failing endpoint shows status and next retry; backoff grows; it gives up after 8; Resend works once fixed', async () => {
    mode = '500'; calls = [];
    await app.webhooks.emit(ws, 'event.tracked', { n: 1 }, { wait: true });
    let d = (await J('GET', '/api/webhooks/deliveries?status=pending')).json[0];
    assert.equal(d.status, 'pending'); assert.equal(d.attempts, 1); assert.equal(d.last_status, 500); assert.match(d.last_error, /500/); assert.ok(d.next_retry_at, 'next retry is shown');
    const gap = i => (new Date(d.next_retry_at) - new Date(d.last_attempt_at)) / 1000;
    assert.ok(Math.abs(gap() - 60) < 2, 'first retry is a minute out');
    assert.equal(await app.webhooks.processDue(Date.now()), 0, 'not due yet');
    const gaps = [gap()];
    for (let i = 0; i < 6; i++) {
      assert.equal(await app.webhooks.processDue(new Date(d.next_retry_at).getTime() + 1000), 1);
      d = (await J('GET', '/api/webhooks/deliveries?status=pending')).json[0]; gaps.push(gap());
    }
    assert.deepEqual(gaps.map(Math.round), DP.BACKOFF_S, 'retries back off 1m, 5m, 30m, 2h, 6h, 12h, 24h');
    await app.webhooks.processDue(new Date(d.next_retry_at).getTime() + 1000);
    const f = (await J('GET', '/api/webhooks/deliveries?status=failed')).json[0];
    assert.equal(f.status, 'failed'); assert.equal(f.attempts, 8); assert.equal(f.next_retry_at, null);
    mode = 'ok';
    const rs = await J('POST', '/api/webhooks/deliveries/' + f.id + '/resend');
    assert.equal(rs.status, 200); assert.equal(rs.json.status, 'delivered'); assert.equal(rs.json.resends, 1);
    assert.equal((await J('POST', '/api/webhooks/deliveries/' + f.id.replace(/./, '0') + '/resend')).status, 404);
  });
  await t('webhooks: a redirect and a network error are failures with a plain reason', async () => {
    mode = '302'; await app.webhooks.emit(ws, 'event.tracked', {}, { wait: true });
    let d = (await J('GET', '/api/webhooks/deliveries?status=pending')).json[0]; assert.match(d.last_error, /redirected/);
    mode = 'throw'; await app.webhooks.emit(ws, 'event.tracked', {}, { wait: true });
    d = (await J('GET', '/api/webhooks/deliveries?status=pending')).json[0]; assert.match(d.last_error, /ECONNREFUSED/);
    mode = 'ok'; await pool.query("UPDATE webhook_deliveries SET status='delivered' WHERE status='pending'");
  });
  await t('webhooks: rolling the secret signs with both until the overlap ends', async () => {
    const r = await J('POST', '/api/webhooks/' + ep + '/roll', { body: { overlapHours: 48 } });
    assert.equal(r.status, 200); const next = r.json.secret; assert.notEqual(next, secret); assert.ok(r.json.rolling_until);
    assert.equal((await J('POST', '/api/webhooks/' + ep + '/roll', { body: { overlapHours: 999 } })).status, 400);
    calls = []; await J('POST', '/api/webhooks/' + ep + '/test');
    let sigs = [...calls[0].headers['mc-signature'].matchAll(/v1=([0-9a-f]+)/g)].map(x => x[1]), ts = /t=(\d+)/.exec(calls[0].headers['mc-signature'])[1];
    assert.equal(sigs.length, 2); assert.ok(sigs.includes(hmac(secret, ts, calls[0].body)) && sigs.includes(hmac(next, ts, calls[0].body)), 'old and new both verify');
    await pool.query("UPDATE webhook_endpoints SET secret_prev_expires = now() - interval '1 minute' WHERE id=$1", [ep]);
    calls = []; await J('POST', '/api/webhooks/' + ep + '/test');
    sigs = [...calls[0].headers['mc-signature'].matchAll(/v1=([0-9a-f]+)/g)].map(x => x[1]); ts = /t=(\d+)/.exec(calls[0].headers['mc-signature'])[1];
    assert.deepEqual(sigs, [hmac(next, ts, calls[0].body)], 'after the overlap only the new secret signs');
  });
  await t('webhooks: delivery log has request, response and signature (secret redacted); update, disable, delete', async () => {
    const d = (await J('GET', '/api/webhooks/deliveries?endpoint=' + ep)).json[0];
    assert.ok(d.request && d.request.type && d.signature && !/v1=[0-9a-f]{8}/.test(d.signature));
    assert.equal((await J('PATCH', '/api/webhooks/' + ep, { body: { enabled: false } })).json.enabled, false);
    calls = []; const x = await J('POST', '/api/webhooks/' + ep + '/test'); assert.equal(calls.length, 0); assert.match(x.json.last_error, /turned off/);
    assert.equal((await J('PATCH', '/api/webhooks/' + ep, { body: {} })).status, 400);
    assert.equal((await J('DELETE', '/api/webhooks/' + ep)).status, 200);
    assert.equal((await J('GET', '/api/webhooks')).json.length, 0);
  });
  await t('webhooks: private addresses are refused in production', async () => {
    const dp = DP.create({ pool, box: null, production: true }), err = (c, m) => Object.assign(new Error(m), { statusCode: c });
    for (const u of ['https://localhost/x', 'https://127.0.0.1/x', 'https://10.0.0.5/x', 'https://192.168.1.1/x', 'https://169.254.169.254/x', 'https://[::1]/x', 'http://hooks.example.com/x']) assert.throws(() => dp.checkUrl(u, err), u);
    assert.equal(dp.checkUrl('https://hooks.example.com/x', err), 'https://hooks.example.com/x');
  });

  await t('audit: filters and a CSV export with exactly the filtered rows; no secret in any audit line', async () => {
    const all = (await J('GET', '/api/audit?limit=200')).json.items;
    assert.ok(all.some(r => r.action === 'key.create') && all.some(r => r.action === 'webhook.create'));
    const keyOnly = (await J('GET', '/api/audit?action=key.&limit=200')).json.items;
    assert.ok(keyOnly.length >= 3 && keyOnly.every(r => /^key\./.test(r.action)));
    const csv = await J('GET', '/api/audit?action=key.&format=csv');
    assert.match(csv.headers['content-type'], /text\/csv/); assert.equal(csv.text.trim().split('\r\n').length - 1, keyOnly.length);
    assert.equal((await J('GET', '/api/audit?q=zzzznothing')).json.items.length, 0);
    assert.equal((await J('GET', '/api/audit?since=nope')).status, 400);
    assert.ok(!JSON.stringify(all).includes(secret) && !JSON.stringify(all).includes(writeKey));
  });
};
