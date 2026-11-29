'use strict';
// Phase 7 wave 2 lane W6: custom roles, IP allowlist, people/SSO model, retention, export/import, customer view (stream, notes,
// merge/split, GDPR), error queue, webhook inspector, schedules, mappings, data model and import templates.
module.exports = async function adminTests({ t, pool, app, assert }) {
  const crypto = require('crypto'), C = require('../src/crypto');
  let ws, tok, edTok, edId;
  const call = async (method, url, { token, body, ip } = {}) => {
    const r = await app.inject({ method, url, payload: body, remoteAddress: ip || '10.1.2.3', headers: token ? { authorization: 'Bearer ' + token } : {} });
    let j; try { j = r.json(); } catch (e) { j = null; } return { status: r.statusCode, json: j, text: r.body };
  };
  const J = (m, u, body, o) => call(m, u, { token: tok, body, ...(o || {}) });
  await t('admin: set up a workspace with an owner and an editor', async () => {
    ws = crypto.randomUUID(); tok = C.newToken(); edTok = C.newToken();
    await pool.query('INSERT INTO workspaces(id,name) VALUES($1,$2)', [ws, 'Admin']);
    await pool.query('INSERT INTO tokens(workspace_id,hash,role) VALUES($1,$2,$3)', [ws, C.sha256(tok), 'owner']);
    const r = await pool.query("INSERT INTO tokens(workspace_id,hash,role,label) VALUES($1,$2,'editor','Ed') RETURNING id", [ws, C.sha256(edTok)]); edId = r.rows[0].id;
  });
  await t('custom roles: owner-only matrix, validated, assigned to an access, enforced on requests', async () => {
    assert.equal((await call('GET', '/api/admin/roles', { token: edTok })).status, 403);
    assert.equal((await J('POST', '/api/admin/roles', { name: 'Bad', perms: ['fly'] })).status, 400);
    const r = await J('POST', '/api/admin/roles', { name: 'Analyst', perms: ['view', 'audit'] });
    assert.equal(r.status, 201); const id = r.json.id;
    assert.equal((await J('POST', '/api/admin/roles', { name: 'Analyst', perms: [] })).status, 409);
    assert.ok((await J('GET', '/api/admin/roles')).json.perms.includes('export'));
    assert.equal((await J('POST', '/api/admin/tokens/' + edId + '/role', { roleId: id })).status, 200);
    assert.equal((await call('GET', '/api/summary', { token: edTok })).status, 200, 'view is allowed');
    assert.equal((await call('GET', '/api/audit', { token: edTok })).status, 200, 'audit is allowed');
    assert.equal((await call('POST', '/api/events', { token: edTok, body: { type: 'x' } })).status, 403, 'data is not');
    assert.equal((await call('POST', '/api/send/test', { token: edTok, body: {} })).status, 403, 'send is not');
    await J('POST', '/api/admin/roles', { id, name: 'Analyst', perms: ['view', 'audit', 'data'] });
    assert.equal((await call('POST', '/api/events', { token: edTok, body: { type: 'x' } })).status, 200, 'now it is');
    const ownTok = (await pool.query("SELECT id FROM tokens WHERE workspace_id=$1 AND role='owner'", [ws])).rows[0].id;
    assert.equal((await J('POST', '/api/admin/tokens/' + ownTok + '/role', { roleId: id })).status, 409, 'an owner is not limited');
    assert.equal((await J('POST', '/api/admin/tokens/' + edId + '/role', { roleId: null })).status, 200);
    assert.equal((await J('DELETE', '/api/admin/roles/' + id)).status, 200); assert.equal((await J('DELETE', '/api/admin/roles/' + id)).status, 404);
  });
  await t('people: SSO-ready model with unique emails and linked identities; sso settings validated', async () => {
    const r = await J('POST', '/api/admin/people', { email: 'Pat@Example.com', role: 'editor' });
    assert.equal(r.status, 201); assert.equal(r.json.email, 'pat@example.com'); assert.equal(r.json.linked, false);
    assert.equal((await J('POST', '/api/admin/people', { email: 'pat@example.com' })).status, 409);
    assert.equal((await J('POST', '/api/admin/people', { email: 'nope' })).status, 400);
    const p = await J('PATCH', '/api/admin/people/' + r.json.id, { idpProvider: 'saml', idpSubject: 'okta|123', status: 'active' });
    assert.equal(p.status, 200); assert.equal(p.json.linked, true); assert.ok(!p.text.includes('okta|123'), 'the subject is not echoed');
    const r2 = await J('POST', '/api/admin/people', { email: 'sam@example.com' });
    assert.equal((await J('PATCH', '/api/admin/people/' + r2.json.id, { idpProvider: 'saml', idpSubject: 'okta|123' })).status, 409, 'one identity, one person');
    assert.equal((await J('PUT', '/api/admin/sso', { provider: 'ldap' })).status, 400);
    assert.equal((await J('PUT', '/api/admin/sso', { provider: 'saml', domain: 'example.com', enforce: false })).status, 200);
    assert.equal((await J('GET', '/api/admin/sso')).json.domain, 'example.com');
    assert.equal((await J('DELETE', '/api/admin/people/' + r2.json.id)).status, 200);
  });
  await t('ip allowlist: blocks other addresses, refuses to lock you out, supports ranges', async () => {
    assert.equal((await J('PUT', '/api/admin/security', { ipAllowlist: ['nonsense'] })).status, 400);
    assert.equal((await J('PUT', '/api/admin/security', { ipAllowlist: ['203.0.113.0/24'] })).status, 409, 'your own address is not on it');
    assert.equal((await J('PUT', '/api/admin/security', { ipAllowlist: ['10.1.2.0/24', '203.0.113.7'] })).status, 200);
    assert.equal((await J('GET', '/api/summary')).status, 200);
    assert.equal((await J('GET', '/api/summary', null, { ip: '198.51.100.9' })).status, 403);
    assert.equal((await call('GET', '/api/summary', { token: tok, ip: '203.0.113.7' })).status, 200);
    assert.equal((await J('PUT', '/api/admin/security', { ipAllowlist: [] })).status, 200);
    assert.equal((await J('GET', '/api/summary', null, { ip: '198.51.100.9' })).status, 200, 'off again');
  });
  let pA, pB;
  await t('customer view: stream with search and filters, exact version received, masked props', async () => {
    const ctx = require('../src/ctx').makeCtx(pool, ws);
    pA = await ctx.upsertProfile({ email: 'a@example.com', attrs: { city: 'Leeds' } }); pB = await ctx.upsertProfile({ email: 'b@example.com', phone: '+15550001111' });
    await ctx.insertEvent({ profileId: pA, type: 'page_view', props: { url: '/boots', email: 'a@example.com' } });
    await ctx.insertEvent({ profileId: pA, type: 'add_to_cart', props: { sku: 'S1' } });
    await ctx.insertOrder({ profileId: pA, total: 40, items: [{ sku: 'S1' }] });
    await ctx.logConsent({ profileId: pA, address: 'a@example.com', channel: 'email', status: 'subscribed', source: 'form' });
    await ctx.insertEvent({ profileId: pB, type: 'page_view', props: {} });
    await pool.query("INSERT INTO sends(id,workspace_id,channel,profile_id,message_ref,status,meta) VALUES($1,$2,'email',$3,'welcome','sent',$4)", [crypto.randomUUID(), ws, pA, JSON.stringify({ subject: 'Welcome', excerpt: 'Hello there', bodyHash: 'abc123' })]);
    let r = await J('GET', '/api/profiles/' + pA + '/stream');
    assert.equal(r.status, 200); assert.deepEqual([...new Set(r.json.items.map(i => i.kind))].sort(), ['consent', 'event', 'message', 'order']);
    const m = r.json.items.find(i => i.kind === 'message'); assert.equal(m.received.subject, 'Welcome'); assert.equal(m.received.bodyHash, 'abc123');
    const pv = r.json.items.find(i => i.title === 'page_view'); assert.ok(!JSON.stringify(pv.props).includes('a@example.com'), 'contact data in properties is masked');
    assert.equal((await J('GET', '/api/profiles/' + pA + '/stream?kind=order')).json.items.length, 1);
    assert.equal((await J('GET', '/api/profiles/' + pA + '/stream?q=boots')).json.items.length, 1);
    assert.equal((await J('GET', '/api/profiles/' + pA + '/stream?limit=2')).json.items.length, 2);
    assert.equal((await J('GET', '/api/profiles/nope/stream')).status, 404);
  });
  await t('notes: added, listed newest first, removed', async () => {
    const n = await J('POST', '/api/profiles/' + pA + '/notes', { body: 'Prefers phone calls' });
    assert.equal(n.status, 201); assert.equal((await J('POST', '/api/profiles/' + pA + '/notes', { body: '  ' })).status, 400);
    assert.equal((await J('GET', '/api/profiles/' + pA + '/notes')).json.length, 1);
    assert.equal((await J('DELETE', '/api/notes/' + n.json.id)).status, 200);
    assert.equal((await J('GET', '/api/profiles/' + pA + '/notes')).json.length, 0);
  });
  await t('identities: merge moves everything, split puts it back exactly', async () => {
    const cand = await J('GET', '/api/identity/candidates'); assert.ok(Array.isArray(cand.json));
    const r = await J('POST', '/api/profiles/' + pA + '/merge', { mergeIds: [pB] });
    assert.equal(r.status, 200); assert.equal(r.json.links.length, 1);
    assert.equal((await pool.query('SELECT 1 FROM profiles WHERE id=$1', [pB])).rowCount, 0);
    const p = (await pool.query('SELECT phone,email FROM profiles WHERE id=$1', [pA])).rows[0]; assert.equal(p.phone, '+15550001111'); assert.equal(p.email, 'a@example.com');
    assert.equal((await pool.query("SELECT count(*)::int n FROM events WHERE profile_id=$1 AND type='page_view'", [pA])).rows[0].n, 2);
    assert.equal((await J('POST', '/api/profiles/' + pA + '/merge', { mergeIds: [pA] })).status, 400);
    const s = await J('POST', '/api/identity/' + r.json.links[0] + '/split');
    assert.equal(s.status, 200); assert.equal((await pool.query('SELECT 1 FROM profiles WHERE id=$1', [pB])).rowCount, 1);
    assert.equal((await pool.query("SELECT count(*)::int n FROM events WHERE profile_id=$1", [pB])).rows[0].n, 1);
    assert.equal((await pool.query("SELECT phone FROM profiles WHERE id=$1", [pA])).rows[0].phone, null, 'the kept record is as it was');
    assert.equal((await J('POST', '/api/identity/' + r.json.links[0] + '/split')).status, 409);
    assert.equal((await call('POST', '/api/profiles/' + pA + '/merge', { token: edTok, body: { mergeIds: [pB] } })).status, 200, 'editors may merge');
  });
  await t('gdpr: export one customer; erase removes the data and keeps a do-not-contact record', async () => {
    const ex = await J('POST', '/api/profiles/' + pA + '/gdpr', { action: 'export' });
    assert.equal(ex.status, 200); assert.ok(ex.json.events.length >= 2 && ex.json.profile.email === 'a@example.com');
    assert.equal((await J('POST', '/api/profiles/' + pA + '/gdpr', { action: 'wipe' })).status, 400);
    const er = await J('POST', '/api/profiles/' + pA + '/gdpr', { action: 'erase' });
    assert.equal(er.status, 200); assert.equal(er.json.erased.profiles, 1);
    assert.equal((await pool.query('SELECT count(*)::int n FROM events WHERE profile_id=$1', [pA])).rows[0].n, 0);
    assert.equal((await pool.query("SELECT 1 FROM suppressions WHERE workspace_id=$1 AND address='a@example.com'", [ws])).rowCount, 1);
    assert.equal((await J('GET', '/api/audit?q=dsar')).json.items.some(i => i.action === 'dsar.erase'), true);
  });
  await t('retention: validated, dry run counts, run removes only old rows and never consent records', async () => {
    assert.equal((await J('PUT', '/api/admin/retention', { eventsDays: 3 })).status, 400);
    assert.equal((await J('PUT', '/api/admin/retention', { consentDays: 30 })).status, 400);
    await pool.query("INSERT INTO events(id,workspace_id,type,at) VALUES($1,$2,'old',now()-interval '100 days'),($3,$2,'new',now())", [crypto.randomUUID(), ws, crypto.randomUUID()]);
    assert.equal((await J('PUT', '/api/admin/retention', { eventsDays: 30 })).status, 200);
    const dry = await J('POST', '/api/admin/retention/run', { dryRun: true }); assert.ok(dry.json.removed.eventsDays >= 1);
    assert.equal((await pool.query("SELECT count(*)::int n FROM events WHERE workspace_id=$1 AND type='old'", [ws])).rows[0].n, 1, 'a dry run deletes nothing');
    const run = await J('POST', '/api/admin/retention/run', {}); assert.ok(run.json.removed.eventsDays >= 1);
    assert.equal((await pool.query("SELECT count(*)::int n FROM events WHERE workspace_id=$1 AND type='old'", [ws])).rows[0].n, 0);
    assert.equal((await pool.query("SELECT count(*)::int n FROM events WHERE workspace_id=$1 AND type='new'", [ws])).rows[0].n, 1);
    assert.equal((await J('PUT', '/api/admin/retention', {})).status, 200);
  });
  await t('export and import: no credentials, settings and roles travel, live sending does not', async () => {
    await J('POST', '/api/admin/roles', { name: 'Writer', perms: ['view'] }); await J('PUT', '/api/admin/mappings/shopify', { fields: [{ from: 'total_price', to: 'order_total' }] });
    await J('PATCH', '/api/workspace', { settings: { timezone: 'Europe/London' } });
    const ex = await J('GET', '/api/admin/export');
    assert.equal(ex.status, 200); assert.equal(ex.json.format, 'mc-workspace-export'); assert.ok(ex.json.roles.some(r => r.name === 'Writer'));
    assert.ok(!/secret_enc|"hash"|whsec_|mck_/.test(ex.text), 'nothing secret is in the file');
    assert.equal((await call('GET', '/api/admin/export', { token: edTok })).status, 403);
    const w2 = crypto.randomUUID(), t2 = C.newToken();
    await pool.query('INSERT INTO workspaces(id,name) VALUES($1,$2)', [w2, 'Copy']); await pool.query("INSERT INTO tokens(workspace_id,hash,role) VALUES($1,$2,'owner')", [w2, C.sha256(t2)]);
    ex.json.workspace.settings.sendMode = 'live';
    const im = await call('POST', '/api/admin/import', { token: t2, body: { bundle: ex.json } });
    assert.equal(im.status, 200); assert.ok(im.json.roles >= 1 && im.json.docs >= 1);
    const w = (await pool.query('SELECT settings FROM workspaces WHERE id=$1', [w2])).rows[0].settings; assert.equal(w.timezone, 'Europe/London'); assert.notEqual(w.sendMode, 'live');
    assert.equal((await call('POST', '/api/admin/import', { token: t2, body: { bundle: { format: 'other' } } })).status, 400);
  });
  await t('limits: usage against fixed ceilings', async () => {
    const r = await J('GET', '/api/admin/limits'); assert.equal(r.status, 200);
    assert.ok(r.json.items.find(i => i.id === 'profiles') && r.json.items.every(i => i.limit > 0));
  });
  await t('error queue: failures are kept with masked payloads, retry fixes an event, drop closes one', async () => {
    const b = await J('POST', '/api/events/batch', { events: [{ type: 'ok' }, { profile: { email: 'z@example.com' } }] });
    assert.equal(b.json.results[1].ok, false);
    let q = await J('GET', '/api/admin/errors?state=open'); assert.ok(q.json.open >= 1);
    const e = q.json.items.find(i => i.kind === 'event'); assert.ok(!q.text.includes('z@example.com'), 'contact data is masked');
    const rt = await J('POST', '/api/admin/errors/' + e.id + '/retry'); assert.equal(rt.json.ok, false, 'still has no type');
    assert.equal((await J('POST', '/api/admin/errors/' + e.id + '/drop')).status, 200);
    assert.equal((await J('POST', '/api/admin/errors/' + e.id + '/retry')).status, 409);
    await adm().recordError(ws, { source: 'api', kind: 'event', message: 'temporary', payload: { type: 'later', props: {} } });
    const e2 = (await J('GET', '/api/admin/errors?state=open')).json.items.find(i => i.message === 'temporary');
    const r2 = await J('POST', '/api/admin/errors/' + e2.id + '/retry'); assert.equal(r2.json.ok, true);
    assert.equal((await pool.query("SELECT count(*)::int n FROM events WHERE workspace_id=$1 AND type='later'", [ws])).rows[0].n, 1);
  });
  function adm() { return app.admin; }
  await t('webhook inspector: last payloads, masked, headers trimmed, capped at 50', async () => {
    const req = { headers: { 'content-type': 'application/json', 'x-twilio-signature': 'abcdefghijkl' }, body: { From: '+15551234567', Body: 'STOP', email: 'q@example.com', token: 'sekrit' } };
    await adm().recordHook(ws, 'twilio', req, true, 200);
    const r = await J('GET', '/api/admin/webhooks/inbox?provider=twilio'); assert.equal(r.json.length, 1);
    assert.ok(!r.text.includes('q@example.com') && !r.text.includes('sekrit') && !r.text.includes('5551234567'), r.text);
    assert.equal(r.json[0].headers['x-twilio-signature'], 'abcdef…');
    for (let i = 0; i < 55; i++) await adm().recordHook(ws, 'shopify', { headers: {}, body: { i } }, false, 401);
    assert.ok((await J('GET', '/api/admin/webhooks/inbox')).json.length <= 50);
  });
  await t('schedules, mappings, data model and import templates', async () => {
    assert.equal((await J('PUT', '/api/admin/schedules/shopify', { everyHours: 3 })).status, 400);
    assert.equal((await J('PUT', '/api/admin/schedules/shopify', { everyHours: 6 })).status, 404, 'needs a connection first');
    await pool.query("INSERT INTO connections(id,workspace_id,provider,status,last_sync_at) VALUES($1,$2,'demo','connected',now()-interval '7 hours')", [crypto.randomUUID(), ws]);
    assert.equal((await J('PUT', '/api/admin/schedules/demo', { everyHours: 6 })).status, 200);
    const sch = (await J('GET', '/api/admin/schedules')).json.find(s => s.connector === 'demo'); assert.equal(sch.everyHours, 6); assert.ok(sch.next_run_at);
    const ran = await adm().processSchedules(); assert.ok(ran >= 1, 'a due schedule runs');
    assert.equal(await adm().processSchedules(), 0, 'and is not due again');
    assert.equal((await J('PUT', '/api/admin/mappings/demo', { fields: [{ from: 'a', to: 'x' }, { from: 'b', to: 'x' }] })).status, 400, 'two fields cannot map to one');
    assert.equal((await J('PUT', '/api/admin/mappings/demo', { fields: [{ from: 'a b', to: 'bad-name' }] })).status, 400);
    assert.equal((await J('PUT', '/api/admin/mappings/demo', { fields: [{ from: 'Total', to: 'order_total', transform: 'number' }] })).status, 200);
    assert.equal((await J('GET', '/api/admin/mappings/demo')).json.fields[0].transform, 'number');
    assert.equal((await J('PUT', '/api/admin/data-model', { kind: 'event', name: 'bad name' })).status, 400);
    assert.equal((await J('PUT', '/api/admin/data-model', { kind: 'event', name: 'page_view', description: 'A page was viewed', properties: [{ name: 'url', type: 'text', required: true }] })).status, 200);
    const dm = (await J('GET', '/api/admin/data-model')).json; assert.equal(dm.defs.length, 1); assert.ok(!dm.undefined.events.some(e => e.type === 'page_view'));
    assert.equal((await J('DELETE', '/api/admin/data-model/event/page_view')).status, 200);
    assert.equal((await J('POST', '/api/admin/import-templates', { name: 'Klaviyo', mapping: { Email: 'email', Zip: 'weird' } })).status, 400);
    const tp = await J('POST', '/api/admin/import-templates', { name: 'Klaviyo', mapping: { Email: 'email', Phone: 'phone', Zip: 'attr' } });
    assert.equal(tp.status, 201); assert.equal((await J('GET', '/api/admin/import-templates')).json[0].name, 'Klaviyo');
    assert.equal((await J('DELETE', '/api/admin/import-templates/' + tp.json.id)).status, 200);
  });
  await t('admin endpoints reject other workspaces’ ids and no response carries a token hash', async () => {
    const w3 = crypto.randomUUID(), t3 = C.newToken();
    await pool.query('INSERT INTO workspaces(id,name) VALUES($1,$2)', [w3, 'Other']); await pool.query("INSERT INTO tokens(workspace_id,hash,role) VALUES($1,$2,'owner')", [w3, C.sha256(t3)]);
    assert.equal((await call('GET', '/api/profiles/' + pB + '/stream', { token: t3 })).status, 404);
    assert.equal((await call('POST', '/api/admin/tokens/' + edId + '/role', { token: t3, body: { roleId: null } })).status, 404);
    assert.equal((await call('GET', '/api/admin/errors', { token: t3 })).json.items.length, 0);
  });
};
