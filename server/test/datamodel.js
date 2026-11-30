'use strict';
// Phase 8 lane P8D: data model, connector contract v2, runs (backfill, incremental, lock, rate limit), file import, quarantine, identity, governance, destinations.
module.exports = async function dmTests({ t, pool, app, assert }) {
  const crypto = require('crypto'), C = require('../src/crypto'), connectors = require('../src/connectors'), K = require('../src/contract');
  let ws, tok, edTok, connId;
  const call = async (method, url, { token, body } = {}) => {
    const r = await app.inject({ method, url, payload: body, headers: token ? { authorization: 'Bearer ' + token } : {} });
    let j; try { j = r.json(); } catch (e) { j = null; } return { status: r.statusCode, json: j, text: r.body };
  };
  const J = (m, u, body) => call(m, u, { token: tok, body });
  const demo = connectors.get('demo'), dm = app.datamodel;

  await t('p8d: set up a workspace and a demo connection', async () => {
    ws = crypto.randomUUID(); tok = C.newToken(); edTok = C.newToken();
    await pool.query('INSERT INTO workspaces(id,name) VALUES($1,$2)', [ws, 'P8D']);
    await pool.query('INSERT INTO tokens(workspace_id,hash,role) VALUES($1,$2,$3)', [ws, C.sha256(tok), 'owner']);
    await pool.query("INSERT INTO tokens(workspace_id,hash,role) VALUES($1,$2,'editor')", [ws, C.sha256(edTok)]);
    const r = await J('POST', '/api/connections/demo', { credentials: { api_key: 'p8d-secret-key-123456' }, config: {} });
    assert.equal(r.json.status, 'connected'); connId = r.json.id;
  });
  await t('p8d: connector contract v2: every provider conforms; demo and shopify declare streams, cursor, primary key and modes', async () => {
    for (const p of connectors.all()) assert.deepEqual(connectors.conformance(p), [], p.id);
    for (const id of ['demo', 'shopify']) { const p = connectors.get(id); assert.ok(p.streams.length && p.streams.every(s => s.primaryKey && s.cursor && s.modes.length), id); assert.equal(typeof p.read, 'function'); assert.equal(typeof p.discover, 'function'); }
    assert.ok(connectors.conformance({ id: 'x', name: 'x', fields: [], verify() {}, sync() {}, streams: [{ name: 's' }] }).length > 0, 'an incomplete v2 declaration fails');
  });
  await t('p8d: model draft, dry run, publish; duplicate keys block and are named; type change that loses data is refused with examples', async () => {
    const def = { objects: { returns: { key: 'returns', name: 'Returns', primaryKey: 'return_id' } }, fields: {
      'returns.return_id': { object: 'returns', key: 'return_id', name: 'Return ID', type: 'text', required: true }, 'returns.reason': { object: 'returns', key: 'reason', name: 'Reason', type: 'text' },
      'returns.order_id': { object: 'returns', key: 'order_id', name: 'Order', type: 'reference', refObject: 'orders' } }, relations: { r1: { id: 'r1', from: 'returns', to: 'orders', fromField: 'order_id', toField: 'order_id', cardinality: 'many-to-one' } } };
    assert.equal((await call('PUT', '/api/model', { token: edTok, body: { definition: def } })).status, 200);
    assert.equal((await J('PUT', '/api/model', { definition: { objects: { people: { name: 'x' } } } })).status, 400, 'a built-in name is refused');
    assert.equal((await call('POST', '/api/model/publish', { token: edTok })).status, 403, 'publishing is for owners');
    const pub = await J('POST', '/api/model/publish'); assert.equal(pub.status, 200); assert.equal(pub.json.version, 1);
    assert.equal((await J('GET', '/api/model')).json.definition.fields['returns.return_id'].label, 'unreviewed', 'new fields start Unreviewed');
    const dup = await J('POST', '/api/model/records', { object: 'returns', rows: [{ return_id: 'r1' }, { return_id: 'r2' }, { return_id: 'r1' }] });
    assert.equal(dup.status, 409); assert.deepEqual(dup.json.duplicates, ['r1']); assert.match(dup.json.error, /r1/);
    const ok = await J('POST', '/api/model/records', { object: 'returns', rows: [{ return_id: 'r1', reason: '12x' }, { return_id: 'r2', reason: 'small' }, { return_id: 'r3', reason: 'late' }] });
    assert.equal(ok.json.created, 3);
    const draft = JSON.parse(JSON.stringify((await J('GET', '/api/model')).json.definition)); draft.fields['returns.reason'].type = 'number';
    await J('PUT', '/api/model', { definition: draft });
    const dry = await J('POST', '/api/model/dry-run'); assert.equal(dry.json.blocked, true); assert.equal(dry.json.losses[0].count, 3); assert.ok(dry.json.losses[0].examples.length <= 5);
    const bad = await J('POST', '/api/model/publish'); assert.equal(bad.status, 409); assert.ok(bad.json.losses.length);
    assert.equal((await J('GET', '/api/model/versions')).json.length, 1);
    await pool.query("DELETE FROM admin_docs WHERE workspace_id=$1 AND kind='model-draft'", [ws]);
  });
  await t('p8d: backfill reads 5000 rows in pages of 1000 with no duplicates; the next run is incremental and reads only the 3 new rows', async () => {
    demo._rows = []; for (let i = 1; i <= 5000; i++) demo._rows.push({ id: 'i' + i, name: 'Item ' + i, email: 'i' + i + '@x.com', updated_at: i });
    const def = { objects: { items: { key: 'items', name: 'Items', primaryKey: 'id' } }, fields: { 'items.id': { object: 'items', key: 'id', name: 'ID', type: 'text', required: true }, 'items.name': { object: 'items', key: 'name', name: 'Name', type: 'text' }, 'items.email': { object: 'items', key: 'email', name: 'Email', type: 'text' } }, relations: {} };
    await J('PUT', '/api/model', { definition: { objects: { ...(await J('GET', '/api/model')).json.definition.objects, ...def.objects }, fields: { ...(await J('GET', '/api/model')).json.definition.fields, ...def.fields }, relations: (await J('GET', '/api/model')).json.definition.relations } });
    assert.equal((await J('POST', '/api/model/publish')).status, 200);
    const r = await J('POST', `/api/connections/${connId}/run`, { stream: 'items', mode: 'full', limit: 1000 });
    assert.equal(r.status, 200); assert.equal(r.json.status, 'Completed'); assert.ok(r.json.pages >= 5 && r.json.pages <= 6); assert.equal(r.json.counts.created, 5000);
    const n = (await pool.query("SELECT count(*)::int n, count(DISTINCT pk)::int d FROM object_records WHERE workspace_id=$1 AND object_key='items'", [ws])).rows[0]; assert.deepEqual(n, { n: 5000, d: 5000 });
    for (let i = 5001; i <= 5003; i++) demo._rows.push({ id: 'i' + i, name: 'Item ' + i, email: 'i' + i + '@x.com', updated_at: i });
    const r2 = await J('POST', `/api/connections/${connId}/run`, { stream: 'items', limit: 1000 });
    assert.equal(r2.json.counts.read, 3); assert.equal(r2.json.counts.created, 3);
    const runs = (await J('GET', `/api/connections/${connId}/runs`)).json.runs; assert.equal(runs.length, 2); assert.equal(runs[0].mode, 'incremental'); assert.ok(runs[1].state && runs[1].state.after === 5000, 'the cursor is stored with the run');
    const r3 = await J('POST', `/api/connections/${connId}/run`, { stream: 'items', mode: 'full', limit: 1000 });
    assert.equal(r3.json.counts.created, 0, 'replaying the same batch changes nothing'); assert.equal(r3.json.counts.skipped, 5003);
  });
  await t('p8d: one run at a time per source (second trigger gets "already running"); a killed run shows Interrupted', async () => {
    const lock = await pool.connect(); const key = require('crypto').createHash('sha1').update(connId + ':items').digest().readInt32BE(0);
    await lock.query('SELECT pg_advisory_lock($1)', [key]);
    const r = await J('POST', `/api/connections/${connId}/run`, { stream: 'items' }); assert.equal(r.status, 409); await lock.query('SELECT pg_advisory_unlock($1)', [key]); lock.release(); assert.match(JSON.stringify(r.json), /already running/);
    await pool.query("INSERT INTO sync_runs(id,workspace_id,connection_id,stream,status,started_at) VALUES($1,$2,$3,'items','Running', now() - interval '1 hour')", [crypto.randomUUID(), ws, connId]);
    assert.equal(await dm.sweepInterrupted(), 1);
    assert.ok((await J('GET', `/api/connections/${connId}/runs`)).json.runs.some(x => x.status === 'Interrupted'));
  });
  await t('p8d: a 429 shows Delayed (not Broken) and recovers; a bad credential shows Broken with a Fix action; late sync shows Delayed', async () => {
    demo._limited = 1; demo._rows.push({ id: 'late', name: 'L', email: 'l@x.com', updated_at: 6000 });
    const r = await J('POST', `/api/connections/${connId}/run`, { stream: 'items' }); assert.equal(r.json.status, 'Delayed');
    let src = (await J('GET', '/api/sources')).json.sources[0]; assert.equal(src.status, 'Delayed'); assert.match(src.reason, /limit/); assert.equal(src.next, null);
    const r2 = await J('POST', `/api/connections/${connId}/run`, { stream: 'items' }); assert.equal(r2.json.status, 'Completed');
    src = (await J('GET', '/api/sources')).json.sources[0]; assert.equal(src.status, 'Connected');
    await pool.query("UPDATE connections SET last_sync_at = now() - interval '10 hours' WHERE id=$1", [connId]);
    await J('PUT', '/api/admin/schedules/demo', { everyHours: 2, paused: false });
    src = (await J('GET', '/api/sources')).json.sources[0]; assert.equal(src.status, 'Delayed'); assert.equal(src.next, 'Sync now');
    await pool.query("UPDATE connections SET status='error', last_error='The provider rejected the key (401).' WHERE id=$1", [connId]);
    src = (await J('GET', '/api/sources')).json.sources[0]; assert.equal(src.status, 'Broken'); assert.match(src.reason, /rejected the key/); assert.equal(src.next, 'Fix the key');
    await pool.query("UPDATE connections SET status='connected', last_error=NULL, last_sync_at=now() WHERE id=$1", [connId]);
  });
  await t('p8d: test sync shows credentials, five sample rows per stream and an estimate, and writes nothing', async () => {
    const before = (await pool.query('SELECT count(*)::int n FROM object_records WHERE workspace_id=$1', [ws])).rows[0].n;
    const r = await J('POST', `/api/connections/${connId}/test-sync`); assert.equal(r.json.credentials, true); assert.equal(r.json.streams[0].sample.length, 5);
    assert.equal(r.json.written, 0); assert.equal((await pool.query('SELECT count(*)::int n FROM object_records WHERE workspace_id=$1', [ws])).rows[0].n, before);
    const d = await J('POST', `/api/connections/${connId}/discover`); assert.equal(d.json.streams[0].name, 'items');
    assert.equal((await J('PUT', `/api/connections/${connId}/mapping`, { stream: 'items', target: 'items', mapping: [{ from: 'id', to: 'items.id' }, { from: 'x', to: 'items.id' }] })).status, 400, 'two fields to one target');
    assert.equal((await J('PUT', `/api/connections/${connId}/mapping`, { stream: 'items', target: 'items', mapping: [{ from: 'id', to: 'items.id' }, { from: 'name', to: 'items.name' }, { from: 'email', to: 'items.email', transform: 'email' }] })).status, 200);
    assert.equal((await J('GET', `/api/connections/${connId}/mapping`)).json.streams[0].saved, true);
  });
  await t('p8d: file import: 1000 rows with 20 bad imports 980 and lists 20 rejects with reasons; re-import adds nothing; infer flags mixed types', async () => {
    const rows = []; for (let i = 1; i <= 1000; i++) rows.push({ email: i % 50 === 0 ? 'bad-' + i : 'c' + i + '@x.com', first_name: 'N' + i, joined: '2025-01-01', age: i === 7 ? 'old' : String(20 + (i % 40)) });
    const inf = (await J('POST', '/api/imports/infer', { rows })).json; assert.equal(inf.fields.find(f => f.key === 'joined').type, 'datetime'); assert.ok(inf.mixed.includes('age')); assert.equal(inf.fields.find(f => f.key === 'email').suggestLabel, 'personal');
    const mapping = [{ from: 'email', to: 'people.email', transform: 'email' }, { from: 'first_name', to: 'people.first_name' }], rules = { email: { type: 'text', required: true } };
    const prev = (await J('POST', '/api/imports/preview', { rows, mapping, rules })).json; assert.equal(prev.wouldImport, 980); assert.equal(prev.rejectCount, 20); assert.match(prev.rejects[0].reasons[0], /email/);
    const imp = (await J('POST', '/api/imports', { object: 'people', rows, mapping, rules })).json; assert.equal(imp.created, 980); assert.equal(imp.rejected, 20);
    assert.equal((await J('GET', '/api/quarantine?state=open')).json.items.filter(x => x.stream === 'file').length, 20);
    const again = (await J('POST', '/api/imports', { object: 'people', rows, mapping, rules })).json; assert.equal(again.created, 0); assert.equal(again.updated, 980);
    assert.equal((await pool.query('SELECT count(*)::int n FROM profiles WHERE workspace_id=$1', [ws])).rows[0].n, 980);
  });
  await t('p8d: quarantine: a row missing a required field is held; fixing and replaying creates exactly one record', async () => {
    await J('PUT', '/api/contracts', { subject: 'demo', enforcement: 'quarantine', rules: { name: { type: 'text', required: true } } });
    demo._rows = [{ id: 'q1', name: '', email: 'q@x.com', updated_at: 7000 }, { id: 'q2', name: 'Fine', email: 'f@x.com', updated_at: 7001 }];
    const r = await J('POST', `/api/connections/${connId}/run`, { stream: 'items' }); assert.equal(r.json.counts.rejected, 1); assert.equal(r.json.status, 'Completed with errors');
    const q = (await J('GET', '/api/quarantine?state=open')).json.items.find(x => x.row && x.row.id === 'q1'); assert.ok(q); assert.match(q.reasons[0].text, /name is missing/);
    const still = await J('POST', `/api/quarantine/${q.id}/replay`, { row: { id: 'q1', name: '' } }); assert.equal(still.json.ok, false);
    const fixed = await J('POST', `/api/quarantine/${q.id}/replay`, { row: { id: 'q1', name: 'Fixed', email: 'q@x.com' } }); assert.equal(fixed.json.ok, true);
    assert.equal((await pool.query("SELECT count(*)::int n FROM object_records WHERE workspace_id=$1 AND object_key='items' AND pk='q1'", [ws])).rows[0].n, 1);
    assert.equal((await J('POST', `/api/quarantine/${q.id}/replay`, {})).status, 409, 'closed rows do not replay twice');
    await J('PUT', '/api/contracts', { subject: 'demo', enforcement: 'block', rules: { name: { type: 'text', required: true } } });
    demo._rows = [{ id: 'b1', name: '', updated_at: 7100 }, { id: 'b2', name: 'ok', updated_at: 7101 }];
    const b = await J('POST', `/api/connections/${connId}/run`, { stream: 'items' }); assert.equal(b.json.status, 'Failed'); assert.equal((await pool.query("SELECT count(*)::int n FROM object_records WHERE workspace_id=$1 AND pk IN ('b1','b2')", [ws])).rows[0].n, 0, 'Block rejects the batch');
    const g = (await J('POST', '/api/contracts/generate', { rows: [{ a: '1', b: 'x' }, { a: '2', b: 'y' }, { a: 'z', b: 'x' }] })).json; assert.ok(g.needsDecision.includes('a'));
    await J('PUT', '/api/contracts', { subject: 'demo', enforcement: 'quarantine', rules: {} });
    assert.ok((await J('GET', '/api/quality/summary')).json.violations.length >= 1);
  });
  await t('p8d: identity: shared phone does not merge under the default; role addresses never link; merge policy lists the losing value; consent stays conservative', async () => {
    const ctx = require('../src/ctx').makeCtx(pool, ws);
    const a = await ctx.upsertProfile({ email: 'one@x.com', phone: '+15550001', attrs: { first_name: 'Sam' } }), b = await ctx.upsertProfile({ email: 'two@x.com', phone: '+15550001', attrs: { first_name: 'Pat' } });
    assert.notEqual(a, b, 'a shared phone is not unique');
    const i1 = await ctx.upsertProfile({ email: 'info@shop.com', externalIds: { s: '1' } }), i2 = await ctx.upsertProfile({ email: 'info@shop.com', externalIds: { s: '2' } });
    assert.notEqual(i1, i2, 'info@ never links people');
    assert.equal((await J('PUT', '/api/identity/rules', { rules: [{ id: 'phone', unique: false }] })).status, 400, 'one identifier must be unique');
    await J('PUT', '/api/identity/rules', { rules: [{ id: 'email', unique: true }, { id: 'phone', unique: true }], policy: { default: 'newest' } });
    const c = await require('../src/ctx').makeCtx(pool, ws).upsertProfile({ email: 'three@x.com', phone: '+15550001' }); assert.equal(c, a, 'with phone unique the shared number now links');
    await J('PUT', '/api/identity/rules', { rules: [{ id: 'external_id', unique: true }, { id: 'email', unique: true }, { id: 'phone', unique: false }], policy: { default: 'newest' } });
    await pool.query("UPDATE profiles SET consent='{\"email\":\"unsubscribed\"}', updated_at=now()-interval '1 day' WHERE id=$1", [b]);
    await pool.query("UPDATE profiles SET consent='{\"email\":\"subscribed\"}', updated_at=now() WHERE id=$1", [a]);
    const mg = await J('POST', `/api/profiles/${a}/merge`, { mergeIds: [b] }); assert.equal(mg.status, 200);
    const keep = (await pool.query('SELECT attrs, consent FROM profiles WHERE id=$1', [a])).rows[0]; assert.equal(keep.consent.email, 'unsubscribed'); assert.equal(keep.attrs.first_name, 'Sam');
    const links = (await J('GET', '/api/identity/links')).json; assert.equal(links[0].losers[0].field, 'first_name'); assert.equal(links[0].losers[0].lost, 'Pat');
    assert.equal((await J('POST', `/api/identity/${links[0].id}/split`)).status, 200);
    assert.equal((await pool.query('SELECT attrs FROM profiles WHERE id=$1', [b])).rows[0].attrs.first_name, 'Pat', 'split restores both records');
  });
  await t('p8d: governance: labels are owner-only; Personal needs a purpose; Unreviewed fields cannot go to a destination', async () => {
    assert.equal((await call('PUT', '/api/fields/returns/reason/label', { token: edTok, body: { label: 'public' } })).status, 403);
    assert.equal((await J('PUT', '/api/fields/returns/reason/label', { label: 'unreviewed' })).status, 400);
    assert.equal((await J('PUT', '/api/fields/returns/reason/label', { label: 'personal' })).status, 400);
    assert.equal((await J('PUT', '/api/fields/returns/reason/label', { label: 'personal', purposes: ['analytics'] })).status, 200);
    const g = (await J('GET', '/api/governance/summary')).json; assert.ok(g.unreviewed.includes('returns.order_id')); assert.ok(g.agentReadable.includes('returns.reason'));
    assert.equal((await J('POST', '/api/destinations', { name: 'X', kind: 'csv', purpose: 'analytics', fields: ['returns.order_id'] })).status, 400, 'Unreviewed is not sendable');
  });
  await t('p8d: destinations: consent by purpose, diff since last run, row-level rejects with the destination message, retry after the fix', async () => {
    const ids = []; for (let i = 0; i < 4; i++) { const r = (await pool.query("INSERT INTO profiles(id,workspace_id,email,consent,attrs) VALUES($1,$2,$3,$4,$5) RETURNING id", [crypto.randomUUID(), ws, 'dest' + i + '@x.com', JSON.stringify({ email: i < 3 ? 'subscribed' : 'unsubscribed' }), JSON.stringify({ tier: 'gold' })])).rows[0]; ids.push(r.id); }
    const sent = []; let refuse = 'dest1@x.com';
    dm.setFetch(async (url, opts) => { const b = JSON.parse(opts.body); sent.push(b); const bad = refuse && b.added.some(x => x.email === refuse); return { status: bad ? 400 : 200, text: async () => (bad ? 'invalid email domain' : 'ok') }; });
    const d = (await J('POST', '/api/destinations', { name: 'Gift list', kind: 'webhook', url: 'http://hooks.example.com/aud', purpose: 'marketing_email', fields: ['people.email'] })); assert.equal(d.status, 201);
    const pv = (await J('POST', `/api/destinations/${d.json.id}/preview`, { members: ids })).json; assert.equal(pv.inAudience, 4); assert.equal(pv.excluded['no consent'], 1); assert.equal(pv.willSend, 3); assert.equal(pv.added, 3);
    const run = (await J('POST', `/api/destinations/${d.json.id}/run`, { members: ids })).json; assert.equal(run.status, 'Completed with errors'); assert.equal(run.counts.sent, 2); assert.equal(run.rejects.length, 1); assert.match(run.rejects[0].message, /invalid email domain/);
    assert.ok(sent.every(b => b.purpose === 'marketing_email'));
    refuse = null; const retry = (await J('POST', `/api/destinations/${d.json.id}/runs/${run.id}/retry`)).json; assert.equal(retry.succeeded, 1); assert.equal(retry.remaining, 0);
    const pv2 = (await J('POST', `/api/destinations/${d.json.id}/preview`, { members: ids.slice(0, 2) })).json; assert.equal(pv2.added, 0); assert.equal(pv2.removed, 1, 'the diff counts who left the audience');
    assert.equal((await J('POST', '/api/destinations', { name: 'Bad', kind: 'meta', purpose: 'ad_matching' })).status, 400, 'ad platforms are not available yet');
  });
  await t('p8d: no secret or hint of the stored key appears in any new endpoint response', async () => {
    for (const u of ['/api/model', '/api/sources', '/api/contracts', '/api/destinations', '/api/identity/rules', '/api/governance/summary']) assert.ok(!(await J('GET', u)).text.includes('p8d-secret-key'), u);
  });
};
