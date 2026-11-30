'use strict';
// Phase 9 lane P9E: the JSON-over-HTTPS source: SSRF refusals, encrypted credentials, schema discovery, incremental reads, rejected rows, run history.
module.exports = async function p9eTests({ t, pool, app, assert }) {
  const crypto = require('crypto'), C = require('../src/crypto'), connectors = require('../src/connectors');
  const call = async (method, url, { token, body } = {}) => {
    const r = await app.inject({ method, url, payload: body, headers: token ? { authorization: 'Bearer ' + token } : {} });
    let j; try { j = r.json(); } catch (e) { j = null; } return { status: r.statusCode, json: j, text: r.body };
  };
  const http = connectors.get('http'); let ws, tok, id;
  const KEY = 'feed-key-SECRET-9876543210', URL_ = 'https://feed.fernway.test/api/products?token=urltoken-SECRET-1234';
  const J = (m, u, body) => call(m, u, { token: tok, body });
  let feed = [], calls = [];
  http.resolve = async () => [{ address: '93.184.216.34' }];   // a public address; the SSRF checks still run on it
  http.fetchImpl = async (url, o) => { calls.push({ url, headers: o.headers }); return { status: 200, headers: {}, text: async () => JSON.stringify({ data: { items: feed } }) }; };
  const row = (i, extra) => Object.assign({ sku: 'p-' + i, title: 'Item ' + i, price: String(10 + i) + '.00', updated_at: '2026-11-2' + (i % 9) + 'T10:00:00Z' }, extra || {});

  await t('p9e: set up a workspace and the product object', async () => {
    ws = crypto.randomUUID(); tok = C.newToken();
    await pool.query('INSERT INTO workspaces(id,name) VALUES($1,$2)', [ws, 'P9E']);
    await pool.query('INSERT INTO tokens(workspace_id,hash,role) VALUES($1,$2,$3)', [ws, C.sha256(tok), 'owner']);
    const def = { objects: { products: { key: 'products', name: 'Products', primaryKey: 'sku' } }, fields: {
      'products.sku': { object: 'products', key: 'sku', name: 'SKU', type: 'text', required: true }, 'products.title': { object: 'products', key: 'title', name: 'Title', type: 'text' },
      'products.price': { object: 'products', key: 'price', name: 'Price', type: 'money' } }, relations: {} };
    assert.equal((await J('PUT', '/api/model', { definition: def })).status, 200); assert.equal((await J('POST', '/api/model/publish')).status, 200);
  });
  await t('p9e: SSRF: private, loopback, metadata, credentialed and non-http addresses are refused before any request', async () => {
    const before = calls.length;
    for (const u of ['http://127.0.0.1/x', 'https://10.0.0.5/feed', 'http://169.254.169.254/latest/meta-data', 'https://localhost/feed', 'ftp://example.com/x', 'https://user:pw@example.com/x', 'https://[::1]/x', 'https://example.com:22/x']) {
      const r = await J('POST', '/api/connections/http', { credentials: { url: u }, config: {} });
      assert.equal(r.json.status, 'error', u); assert.ok(r.json.last_error, u);
    }
    assert.equal(calls.length, before, 'no request left the server');
    http.resolve = async () => [{ address: '10.1.2.3' }];   // a public-looking name that resolves inside: refused
    assert.equal((await J('POST', '/api/connections/http', { credentials: { url: 'https://rebind.example.com/x' }, config: {} })).json.status, 'error');
    http.resolve = async () => [{ address: '93.184.216.34' }];
  });
  await t('p9e: connecting stores the address and key encrypted; no response or row shows them; only a host hint comes back', async () => {
    feed = [row(1), row(2), row(3), row(4)];
    const r = await J('POST', '/api/connections/http', { credentials: { url: URL_, auth_header: 'X-Api-Key', auth_value: KEY, records_path: 'data.items' }, config: {} });
    assert.equal(r.json.status, 'connected'); id = r.json.id; assert.equal(r.json.hint, 'feed.fernway.test');
    assert.ok(!r.text.includes(KEY) && !r.text.includes('urltoken'));
    const raw = (await pool.query('SELECT secret_enc, config FROM connections WHERE id=$1', [id])).rows[0];
    assert.ok(!Buffer.from(raw.secret_enc).toString('utf8').includes(KEY) && !Buffer.from(raw.secret_enc).toString('utf8').includes('urltoken'), 'encrypted at rest');
    assert.ok(!JSON.stringify(raw.config).includes(KEY));
    assert.equal(calls.at(-1).headers['X-Api-Key'], KEY, 'the key is sent to the feed');
    assert.ok(!(await J('GET', '/api/connections')).text.includes(KEY));
    assert.ok(!(await J('GET', '/api/sources')).text.includes('urltoken'));
  });
  await t('p9e: the key is not sent on to a different host after a redirect', async () => {
    let n = 0; const keep = http.fetchImpl;
    http.fetchImpl = null; http.transport = async (target) => { n++; if (n === 1) return { status: 302, headers: { location: 'https://other.example.org/x' }, body: '' }; assert.equal(target.headers['X-Api-Key'], undefined); assert.equal(target.url.host, 'other.example.org'); return { status: 200, headers: {}, body: '[]' }; };
    const rows = await http.fetchRows({ url: 'https://feed.fernway.test/a', auth_header: 'X-Api-Key', auth_value: 'k' });
    assert.deepEqual(rows, []); assert.equal(n, 2); http.transport = null; http.fetchImpl = keep;
  });
  await t('p9e: discover learns the fields, a key and a cursor, and keeps the schema', async () => {
    const d = await J('POST', `/api/connections/${id}/discover`);
    assert.equal(d.status, 200); assert.equal(d.json.primaryKey, 'sku'); assert.equal(d.json.cursor, 'updated_at'); assert.equal(d.json.rows, 4);
    assert.deepEqual(d.json.schema.map(f => [f.key, f.type]), [['sku', 'text'], ['title', 'text'], ['price', 'number'], ['updated_at', 'datetime']]);
    const s = (await J('GET', `/api/connections/${id}/schema`)).json.schemas[0]; assert.equal(s.primaryKey, 'sku'); assert.equal(s.fields.length, 4);
  });
  await t('p9e: a feed that is not JSON or has no list says so in plain words', async () => {
    const keep = http.fetchImpl; http.fetchImpl = async () => ({ status: 200, headers: {}, text: async () => '<html>nope</html>' });
    assert.match((await J('POST', `/api/connections/${id}/discover`)).text, /did not return JSON/);
    http.fetchImpl = async () => ({ status: 200, headers: {}, text: async () => '{"data":{"count":3}}' });
    assert.match((await J('POST', `/api/connections/${id}/discover`)).text, /list of records/);
    http.fetchImpl = async () => ({ status: 401, headers: {}, text: async () => '' });
    assert.match((await J('POST', `/api/connections/${id}/discover`)).text, /refused the key/);
    http.fetchImpl = keep;
  });
  await t('p9e: the first run loads everything, the next reads only what changed after the cursor, and a replay creates nothing', async () => {
    const conn = (await pool.query('SELECT secret_enc FROM connections WHERE id=$1', [id])).rows[0]; assert.ok(conn.secret_enc);
    // the cursor and key are chosen with the credentials; re-save them (verify runs again)
    const r0 = await J('POST', '/api/connections/http', { credentials: { url: URL_, auth_header: 'X-Api-Key', auth_value: KEY, records_path: 'data.items', primary_key: 'sku', cursor_field: 'updated_at' }, config: {} });
    id = r0.json.id;
    assert.equal((await J('PUT', `/api/connections/${id}/mapping`, { stream: 'records', target: 'products', mapping: [{ from: 'sku', to: 'products.sku' }, { from: 'title', to: 'products.title' }, { from: 'price', to: 'products.price' }] })).status, 200);
    const a = await J('POST', `/api/connections/${id}/run`, { stream: 'records', limit: 3 });
    assert.equal(a.json.status, 'Completed'); assert.equal(a.json.counts.created, 4); assert.ok(a.json.pages >= 2, 'paged');
    feed.push(row(5, { updated_at: '2026-12-01T00:00:00Z' }));
    const b = await J('POST', `/api/connections/${id}/run`, { stream: 'records' });
    assert.equal(b.json.counts.read, 1); assert.equal(b.json.counts.created, 1);
    const c = await J('POST', `/api/connections/${id}/run`, { stream: 'records', mode: 'full' });
    assert.equal(c.json.counts.created, 0); assert.equal((await pool.query("SELECT count(*)::int n FROM object_records WHERE workspace_id=$1 AND object_key='products'", [ws])).rows[0].n, 5);
  });
  await t('p9e: a row that breaks the contract is held back with its rule and can be fixed and replayed once; run history lists every run', async () => {
    await J('PUT', '/api/contracts', { subject: 'http', enforcement: 'quarantine', rules: { title: { type: 'text', required: true } } });
    feed.push(row(6, { title: '', updated_at: '2026-12-02T00:00:00Z' }), row(7, { updated_at: '2026-12-02T01:00:00Z' }));
    const r = await J('POST', `/api/connections/${id}/run`, { stream: 'records' });
    assert.equal(r.json.status, 'Completed with errors'); assert.equal(r.json.counts.rejected, 1); assert.equal(r.json.counts.created, 1);
    const q = (await J('GET', '/api/quarantine?state=open')).json.items.find(x => x.row && x.row.sku === 'p-6'); assert.ok(q); assert.match(q.reasons[0].text, /title is missing/);
    const fixed = await J('POST', `/api/quarantine/${q.id}/replay`, { row: Object.assign({}, q.row, { title: 'Item 6' }) }); assert.equal(fixed.json.ok, true);
    assert.equal((await pool.query("SELECT count(*)::int n FROM object_records WHERE workspace_id=$1 AND pk='p-6'", [ws])).rows[0].n, 1);
    const runs = (await J('GET', `/api/connections/${id}/runs`)).json.runs; assert.ok(runs.length >= 4); assert.ok(runs.every(x => x.status && x.counts));
  });
  await t('p9e: a 429 from the feed shows Delayed, not Broken', async () => {
    const keep = http.fetchImpl; http.fetchImpl = async () => ({ status: 429, headers: { 'retry-after': '45' }, text: async () => '' });
    const r = await J('POST', `/api/connections/${id}/run`, { stream: 'records' }); assert.equal(r.json.status, 'Delayed'); http.fetchImpl = keep;
  });
  http.resolve = null; http.fetchImpl = null;
};
