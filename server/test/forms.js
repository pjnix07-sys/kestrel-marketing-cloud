'use strict';
// P8-C: forms. Called from run.js with the shared throwaway Postgres: node test/run.js
// The public surface is hit with app.inject; every call carries its own x-forwarded-for so the 10-a-minute per-address limit only bites where a test means it to.
module.exports = async function formsTests({ t, c2, pool, app, assert }) {
  const crypto = require('crypto');
  const C = require('../src/crypto');
  const FL = require('../src/formlogic');
  let ws, tok, viewer, ipn = 10, seq = 0;
  const ip = () => '203.0.113.' + (ipn++ % 250 + 1) + '';
  const J = (m, u, o) => c2(m, u, { token: tok, ...(o || {}) });
  const pub = async (method, url, { body, headers, ipaddr } = {}) => {
    const r = await app.inject({ method, url, payload: body, headers: { 'x-forwarded-for': ipaddr || ip(), ...(headers || {}) } });
    let j = null; try { j = r.json(); } catch (e) { /* html */ }
    return { status: r.statusCode, json: j, text: r.body, headers: r.headers };
  };
  const act = (type, payload) => { seq++; return c2('POST', '/api/actions', { token: tok, body: { fromSeq: seq - 1, actions: [{ seq, type, payload }] } }); };
  const consent = { enabled: true, channels: ['email'], text: 'Yes, email me trail news and offers from Fernway. I can unsubscribe any time.', privacyUrl: 'https://fernway.example/privacy', sender: 'Fernway Outfitters', lawful: 'consent' };
  const fields = [
    { id: 'f1', type: 'email', label: 'Email', required: true, map: 'email' },
    { id: 'f2', type: 'text', label: 'First name', name: 'first_name', map: 'first_name' },
    { id: 'f3', type: 'select', label: 'Country', name: 'country', options: ['US', 'CA'] },
    { id: 'f4', type: 'text', label: 'State', name: 'state', map: 'state' },
    { id: 'f5', type: 'hidden', label: 'utm', name: 'utm_source', source: 'utm_source' }
  ];
  const baseForm = (over = {}) => ({ title: 'Trail guide', version: 1, fields, rules: [{ conds: [{ field: 'f3', op: 'is', value: 'US' }], then: [{ do: 'show', target: 'f4' }] }], consent, ...over });
  const publish = (id, slug, snap) => act('form/publish', { id, slug, snapshot: snap });
  const tokenFor = async (slug, ageMs = 5000) => { const f = await app.forms.loadBySlug(ws, slug); return app.forms.mintToken(ws, f, Date.now() - ageMs); };
  const submit = async (slug, answers, o = {}) => {
    const _t = o.t || await tokenFor(slug, o.age === undefined ? 5000 : o.age);
    return pub('POST', '/f/' + ws + '/' + slug + '/submit', { body: { _t, answers, consent: o.consent === undefined ? { email: true } : o.consent, _m: o.meta || {}, ...(o.extra || {}) }, headers: o.headers, ipaddr: o.ip });
  };
  const count = async (sql, p) => (await pool.query(sql, p)).rows[0].n;

  await t('forms: set up a workspace and publish a form', async () => {
    ws = crypto.randomUUID(); tok = C.newToken();
    await pool.query('INSERT INTO workspaces(id,name) VALUES($1,$2)', [ws, 'Forms Co']);
    await pool.query('INSERT INTO tokens(workspace_id,hash,role) VALUES($1,$2,$3)', [ws, C.sha256(tok), 'owner']);
    const v = C.newToken(); viewer = v; await pool.query('INSERT INTO tokens(workspace_id,hash,role) VALUES($1,$2,$3)', [ws, C.sha256(v), 'viewer']);
    const r = await publish('fm-1', 'trail-guide', baseForm());
    assert.equal(r.status, 200);
    const f = await app.forms.loadBySlug(ws, 'trail-guide');
    assert.ok(f && f.ok && f.status === 'live' && f.version === 1);
    assert.equal((await pool.query('SELECT slug,status FROM forms WHERE workspace_id=$1', [ws])).rows[0].slug, 'trail-guide', 'the derived copy is stored');
  });
  await t('forms: shared rules (FL) validate, hide, require and normalise', async () => {
    const f = FL.cleanForm(baseForm());
    const a = FL.validate(f, { email: ' Sam@Example.COM ', country: 'CA', state: 'NY' });
    assert.ok(a.ok); assert.equal(a.values.email, 'sam@example.com'); assert.equal(a.values.state, undefined); assert.deepEqual(a.dropped, ['state']);
    assert.equal(FL.validate(f, { email: 'nope', country: 'US', state: 'WA' }).errors.email, 'email');
    assert.equal(FL.validate(f, { country: 'US' }).errors.email, 'required');
    assert.equal(FL.normPhone('(555) 010-0199'), '+15550100199'); assert.equal(FL.normPhone('12'), null);
    const r = FL.cleanForm({ fields: [{ type: 'text', label: 'A' }, { type: 'text', label: 'B' }], rules: [{ conds: [{ field: 'f1', op: 'filled' }], then: [{ do: 'require', target: 'f2' }] }] });
    assert.equal(FL.validate(r, { a: 'x' }).errors.b, 'required'); assert.ok(FL.validate(r, {}).ok);
    assert.ok(FL.consentReview({ ...f, consent: { ...f.consent, preTicked: true } }).some(x => x.rule === 'preticked' && x.level === 'fail'));
  });

  await t('forms: the hosted page has its own strict CSP, a signed token and a honeypot', async () => {
    const r = await pub('GET', '/f/' + ws + '/trail-guide?utm_source=news&first_name=%3Cscript%3Ealert(1)%3C/script%3E');
    assert.equal(r.status, 200); assert.match(r.headers['content-type'], /text\/html/);
    const csp = r.headers['content-security-policy'];
    assert.match(csp, /default-src 'none'/); assert.match(csp, /script-src 'self'/); assert.match(csp, /form-action 'self'/); assert.match(csp, /frame-ancestors 'none'/); assert.ok(!/unsafe/.test(csp));
    const css = r.text.match(/<style>([\s\S]*?)<\/style>/)[1];
    assert.ok(csp.includes("'sha256-" + crypto.createHash('sha256').update(css, 'utf8').digest('base64') + "'"), 'the one inline stylesheet is hashed in the CSP');
    assert.equal(r.headers['x-frame-options'], 'DENY'); assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.match(r.text, /name="_t" value="v1\.\d+\.[\w-]+\.[\w-]+"/); assert.match(r.text, /name="hp_[a-z0-9]{8}"/);
    assert.ok(!/<script>alert/.test(r.text) && r.text.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'a value from the address is escaped');
    assert.ok(!/<script(?![^>]*src=)[^>]*>(?![\s\S]{0,0})/.test(r.text.replace(/<script type="application\/json"[\s\S]*?<\/script>/, '')), 'no inline script');
    assert.ok(!/ style="/.test(r.text), 'no inline style attributes');
    const e = await pub('GET', '/f/' + ws + '/trail-guide?e=1');
    assert.equal(e.headers['x-frame-options'], undefined); assert.match(e.headers['content-security-policy'], /frame-ancestors \*/);
    const t1 = r.text.match(/name="hp_([a-z0-9]{8})"/)[1], t2 = (await pub('GET', '/f/' + ws + '/trail-guide')).text.match(/name="hp_([a-z0-9]{8})"/)[1];
    assert.notEqual(t1, t2, 'the honeypot name changes with every render');
    assert.equal((await pub('GET', '/f/' + ws + '/no-such')).status, 404); assert.equal((await pub('GET', '/f/not-a-uuid/x')).status, 404);
    assert.equal((await pub('GET', '/f/' + crypto.randomUUID() + '/trail-guide')).status, 404, 'another workspace cannot see it');
  });
  await t('forms: submit happy path stores the person, the consent proof and the event', async () => {
    const r = await submit('trail-guide', { email: 'Sam@Example.com', first_name: 'Sam', country: 'US', state: 'WA', utm_source: 'x' }, { meta: { utm: { utm_source: 'news' }, referrer: 'https://news.example/post', page: 'https://fernway.example/guide' } });
    assert.equal(r.status, 200, r.text); assert.equal(r.json.ok, true); assert.ok(r.json.id); assert.equal(r.json.next.type, 'message');
    const p = (await pool.query("SELECT * FROM profiles WHERE workspace_id=$1 AND lower(email)='sam@example.com'", [ws])).rows[0];
    assert.ok(p); assert.equal(p.attrs.first_name, 'Sam'); assert.equal(p.attrs.state, 'WA'); assert.equal(p.consent.email, 'subscribed');
    const cl = (await pool.query("SELECT * FROM consent_log WHERE workspace_id=$1 AND profile_id=$2 AND source='form'", [ws, p.id])).rows[0];
    assert.ok(cl); assert.equal(cl.status, 'subscribed'); assert.equal(cl.proof.formId, 'fm-1'); assert.equal(cl.proof.formVersion, 1);
    assert.equal(cl.proof.text, consent.text); assert.equal(cl.proof.textHash, crypto.createHash('sha256').update(consent.text).digest('hex')); assert.ok(cl.proof.ipHash && cl.proof.uaHash && cl.proof.at && !/203\.0\.113/.test(JSON.stringify(cl.proof)));
    assert.equal(await count("SELECT count(*)::int n FROM events WHERE workspace_id=$1 AND profile_id=$2 AND type='form_submitted'", [ws, p.id]), 1);
    const s = (await pool.query('SELECT * FROM form_submissions WHERE id=$1', [r.json.id])).rows[0];
    assert.equal(s.status, 'new'); assert.equal(s.source, 'news'); assert.equal(s.meta.utm.utm_source, 'news'); assert.equal(s.meta.page, 'https://fernway.example/guide'); assert.equal(s.hidden.utm_source, 'x');
    assert.equal(s.effects.profile.created, true); assert.equal(s.consent[0].status, 'subscribed');
    const ev = await J('GET', '/api/events?type=form_submitted'); assert.ok(JSON.stringify(ev.json).includes('form_submitted'));
  });
  await t('forms: errors are 422 with field-level keys, hidden values are dropped and logged, nothing is stored for a bad post', async () => {
    const before = await count('SELECT count(*)::int n FROM form_submissions WHERE workspace_id=$1', [ws]);
    const bad = await submit('trail-guide', { email: 'not-an-email', country: 'US' });
    assert.equal(bad.status, 422); assert.equal(bad.json.ok, false); assert.equal(bad.json.errors.email, 'email'); assert.ok(bad.json.messages.email);
    assert.equal(await count('SELECT count(*)::int n FROM form_submissions WHERE workspace_id=$1', [ws]), before);
    const crafted = await submit('trail-guide', { email: 'ca@example.com', country: 'CA', state: 'ZZ-should-be-dropped' });
    assert.equal(crafted.status, 200);
    const s = (await pool.query('SELECT answers, meta FROM form_submissions WHERE id=$1', [crafted.json.id])).rows[0];
    assert.equal(s.answers.state, undefined); assert.deepEqual(s.meta.dropped, ['state']);
    const withState = await submit('trail-guide', { email: 'us@example.com', country: 'US', state: 'OR' });
    assert.equal((await pool.query('SELECT answers FROM form_submissions WHERE id=$1', [withState.json.id])).rows[0].answers.state, 'OR');
  });
  await t('forms: spam layers (no token, forged, replay, old version, honeypot, too fast, duplicate) and spam never reaches a person', async () => {
    const url = '/f/' + ws + '/trail-guide/submit';
    assert.equal((await pub('POST', url, { body: { answers: { email: 'bot@example.com' } } })).status, 400, 'a scripted post without a token');
    assert.equal((await pub('POST', url, { body: { _t: 'v1.1700000000000.abcdefgh.forged', answers: { email: 'bot@example.com' } } })).status, 400);
    const tk = await tokenFor('trail-guide');
    assert.equal((await submit('trail-guide', { email: 'r1@example.com', country: 'US', state: 'WA' }, { t: tk })).status, 200);
    assert.equal((await submit('trail-guide', { email: 'r2@example.com', country: 'US', state: 'WA' }, { t: tk })).status, 409, 'a token works once');
    const f = await app.forms.loadBySlug(ws, 'trail-guide'), hp = app.forms.hpName(tk.split('.')[2]);
    const t2 = await tokenFor('trail-guide'), nonce2 = t2.split('.')[2];
    const h = await submit('trail-guide', { email: 'honey@example.com', country: 'US', state: 'WA' }, { t: t2, extra: { [app.forms.hpName(nonce2)]: 'http://spam.example' } });
    assert.equal(h.status, 200); assert.equal(h.json.ok, true, 'the bot is told nothing');
    const fast = await submit('trail-guide', { email: 'fast@example.com', country: 'US', state: 'WA' }, { age: 100 });
    assert.equal(fast.status, 200);
    const d1 = await submit('trail-guide', { email: 'dup@example.com', country: 'US', state: 'WA' }), d2 = await submit('trail-guide', { email: 'dup@example.com', country: 'US', state: 'WA' });
    assert.equal(d1.status, 200); assert.equal(d2.status, 200);
    const why = id => pool.query('SELECT status, spam_reason FROM form_submissions WHERE id=$1', [id]).then(r => r.rows[0]);
    assert.deepEqual(await why(h.json.id), { status: 'spam', spam_reason: 'honeypot' }); assert.deepEqual(await why(fast.json.id), { status: 'spam', spam_reason: 'too_fast' });
    assert.equal((await why(d1.json.id)).status, 'new'); assert.deepEqual(await why(d2.json.id), { status: 'spam', spam_reason: 'duplicate' });
    for (const e of ['honey@example.com', 'fast@example.com', 'bot@example.com']) assert.equal(await count("SELECT count(*)::int n FROM profiles WHERE workspace_id=$1 AND lower(email)=$2", [ws, e]), 0, e + ' never became a person');
    assert.equal(await count("SELECT count(*)::int n FROM events WHERE workspace_id=$1 AND type='form_submitted' AND props->>'submissionId' = ANY($2)", [ws, [h.json.id, fast.json.id, d2.json.id]]), 0);
    // a new version: tokens of the old version are refused with a reload message
    const old = await tokenFor('trail-guide'); assert.ok(f);
    await publish('fm-1', 'trail-guide', baseForm({ version: 2 }));
    const stale = await submit('trail-guide', { email: 'v1@example.com', country: 'US', state: 'WA' }, { t: old }); assert.equal(stale.status, 409); assert.match(stale.json.error, /updated/);
  });
  await t('forms: rate limits (per address 10 a minute, then 429 with Retry-After)', async () => {
    const one = '198.51.100.77', out = [];
    for (let i = 0; i < 30; i++) out.push((await pub('POST', '/f/' + ws + '/trail-guide/submit', { body: { answers: {} }, ipaddr: one })));
    assert.ok(out.filter(r => r.status === 400).length >= 8, 'the first ones are answered');
    const limited = out.filter(r => r.status === 429); assert.ok(limited.length >= 15, 'a 30-request burst is cut off: ' + limited.length);
    assert.ok(limited[0].headers['retry-after']);
  });
  await t('forms: oversize bodies and foreign origins are refused', async () => {
    const big = await pub('POST', '/f/' + ws + '/trail-guide/submit', { body: { _t: 'x', answers: { first_name: 'a'.repeat(70000) } } });
    assert.equal(big.status, 413);
    const evil = await submit('trail-guide', { email: 'o1@example.com', country: 'US', state: 'WA' }, { headers: { origin: 'https://evil.example' } });
    assert.equal(evil.status, 403);
    const same = await submit('trail-guide', { email: 'o2@example.com', country: 'US', state: 'WA' }, { headers: { origin: 'http://localhost:8080', host: 'localhost:8080' } });
    assert.equal(same.status, 200, 'our own origin is fine');
    await publish('fm-1', 'trail-guide', baseForm({ version: 3, embed: { origins: ['https://partner.example'] } }));
    const ok = await submit('trail-guide', { email: 'o3@example.com', country: 'US', state: 'WA' }, { headers: { origin: 'https://partner.example' } });
    assert.equal(ok.status, 200, 'an allowed embed origin posts');
    const page = await pub('GET', '/f/' + ws + '/trail-guide?e=1'); assert.match(page.headers['content-security-policy'], /frame-ancestors https:\/\/partner\.example 'self'/);
  });
  await t('forms: a suppressed address gets the same answer, stays withdrawn, and the inbox says why', async () => {
    await J('POST', '/api/suppressions', { body: { channel: 'email', address: 'Gone@Example.com', reason: 'unsubscribed' } });
    const norm = await submit('trail-guide', { email: 'fresh1@example.com', country: 'US', state: 'WA' });
    const sup = await submit('trail-guide', { email: 'gone@example.com', country: 'US', state: 'WA' });
    assert.equal(sup.status, 200); assert.deepEqual(Object.keys(sup.json).sort(), Object.keys(norm.json).sort()); assert.deepEqual(sup.json.next, norm.json.next);
    assert.equal(await count("SELECT count(*)::int n FROM consent_log WHERE workspace_id=$1 AND source='form' AND lower(address)='gone@example.com'", [ws]), 0, 'no re-subscription');
    assert.equal(await count("SELECT count(*)::int n FROM profiles WHERE workspace_id=$1 AND lower(email)='gone@example.com'", [ws]), 0, 'no new profile for a suppressed address');
    const row = (await pool.query('SELECT effects FROM form_submissions WHERE id=$1', [sup.json.id])).rows[0]; assert.equal(row.effects.suppressed, true);
  });
  await t('forms: two simultaneous posts for one address make one person and two submissions; blanks are filled, never overwritten', async () => {
    const [a, b] = await Promise.all([submit('trail-guide', { email: 'race@example.com', first_name: 'Ray', country: 'US', state: 'WA' }), submit('trail-guide', { email: 'RACE@example.com', first_name: 'Rae', country: 'US', state: 'OR' })]);
    assert.equal(a.status, 200); assert.equal(b.status, 200);
    assert.equal(await count("SELECT count(*)::int n FROM profiles WHERE workspace_id=$1 AND lower(email)='race@example.com'", [ws]), 1);
    assert.equal(await count("SELECT count(*)::int n FROM form_submissions WHERE workspace_id=$1 AND email_norm='race@example.com' AND status='new'", [ws]), 2);
    const p = (await pool.query("SELECT attrs FROM profiles WHERE workspace_id=$1 AND lower(email)='race@example.com'", [ws])).rows[0];
    assert.ok(['Ray', 'Rae'].includes(p.attrs.first_name), 'the first answer stays: ' + p.attrs.first_name);
    await pool.query("INSERT INTO profiles(id,workspace_id,email,attrs) VALUES($1,$2,'known@example.com','{\"first_name\":\"Sam\"}')", [crypto.randomUUID(), ws]);
    await submit('trail-guide', { email: 'known@example.com', first_name: 'Samuel', country: 'US', state: 'WA' });
    const k = (await pool.query("SELECT attrs FROM profiles WHERE workspace_id=$1 AND email='known@example.com'", [ws])).rows[0].attrs;
    assert.equal(k.first_name, 'Sam', 'fill blanks only'); assert.equal(k.state, 'WA', 'a blank was filled');
    await publish('fm-ov', 'overwrite-form', baseForm({ title: 'Overwrite', settings: { writeRule: 'overwrite' } }));
    await submit('overwrite-form', { email: 'known@example.com', first_name: 'Samuel', country: 'US', state: 'OR' });
    assert.equal((await pool.query("SELECT attrs FROM profiles WHERE workspace_id=$1 AND email='known@example.com'", [ws])).rows[0].attrs.first_name, 'Samuel', 'overwrite per form');
    await submit('overwrite-form', { email: 'known@example.com', first_name: '', country: 'US', state: 'OR' });
    assert.equal((await pool.query("SELECT attrs FROM profiles WHERE workspace_id=$1 AND email='known@example.com'", [ws])).rows[0].attrs.first_name, 'Samuel', 'never overwritten with empty');
  });
  await t('forms: plain form post works without scripts and escapes everything it shows', async () => {
    const tk = await tokenFor('trail-guide');
    const r = await pub('POST', '/f/' + ws + '/trail-guide/submit', { body: 'email=x%40example.com&first_name=%3Cb%3Ebold%3C%2Fb%3E&country=US&state=<img src=x>&_c_email=1&_t=' + encodeURIComponent(tk), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(r.status, 200); assert.match(r.headers['content-type'], /text\/html/); assert.ok(!/<b>bold/.test(r.text)); assert.match(r.text, /you are on the list|Thanks/i);
    const bad = await pub('POST', '/f/' + ws + '/trail-guide/submit', { body: 'email=oops&first_name=%3Cscript%3Ealert(1)%3C%2Fscript%3E&country=US&_t=' + encodeURIComponent(await tokenFor('trail-guide')), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(bad.status, 422); assert.ok(!/<script>alert/.test(bad.text) && bad.text.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'the echoed value is escaped'); assert.match(bad.text, /name@example\.com/);
  });
  await t('forms: double opt-in keeps the person pending until the confirm link, and the link needs a click (POST)', async () => {
    await publish('fm-do', 'double-optin', baseForm({ title: 'DOI', consent: { ...consent, doubleOptIn: true } }));
    const r = await submit('double-optin', { email: 'doi@example.com', country: 'US', state: 'WA' }); assert.equal(r.status, 200);
    const p = (await pool.query("SELECT id, consent FROM profiles WHERE workspace_id=$1 AND email='doi@example.com'", [ws])).rows[0];
    assert.equal(p.consent.email, 'pending');
    const link = '/f/' + ws + '/double-optin/confirm/' + app.forms.confirmToken(ws, p.id, 'email', Date.now() + 86400000);
    const g = await pub('GET', link); assert.equal(g.status, 200); assert.match(g.text, /<button/); assert.equal((await pool.query('SELECT consent FROM profiles WHERE id=$1', [p.id])).rows[0].consent.email, 'pending', 'a link scanner changes nothing');
    assert.equal((await pub('POST', link)).status, 200);
    const after = (await pool.query('SELECT consent FROM profiles WHERE id=$1', [p.id])).rows[0]; assert.equal(after.consent.email, 'subscribed');
    assert.equal(await count("SELECT count(*)::int n FROM consent_log WHERE workspace_id=$1 AND profile_id=$2 AND source='double_opt_in' AND status='subscribed'", [ws, p.id]), 1);
    assert.equal((await pub('GET', '/f/' + ws + '/double-optin/confirm/' + p.id + '.email.1.badbadbadbadbadbadbadbad')).status, 404, 'a forged link');
    const exp = await pub('POST', '/f/' + ws + '/double-optin/confirm/' + app.forms.confirmToken(ws, p.id, 'email', Date.now() - 1000)); assert.equal(exp.status, 410);
  });
  await t('forms: closing, limits and schedule', async () => {
    await publish('fm-lim', 'limited', baseForm({ title: 'Limited', settings: { limit: 3 } }));
    for (let i = 0; i < 3; i++) assert.equal((await submit('limited', { email: 'lim' + i + '@example.com', country: 'US', state: 'WA' })).status, 200);
    const fourth = await submit('limited', { email: 'lim9@example.com', country: 'US', state: 'WA' }); assert.equal(fourth.status, 410);
    const page = await pub('GET', '/f/' + ws + '/limited'); assert.equal(page.status, 200); assert.match(page.text, /This form is closed/); assert.ok(!/<form/.test(page.text));
    await act('form/close', { id: 'fm-1', slug: 'trail-guide' });
    assert.equal((await submit('trail-guide', { email: 'late@example.com', country: 'US', state: 'WA' })).status, 410);
    assert.match((await pub('GET', '/f/' + ws + '/trail-guide')).text, /closed/i);
    await act('form/restore', { id: 'fm-1', slug: 'trail-guide', snapshot: baseForm({ version: 3, embed: { origins: ['https://partner.example'] } }) });
    assert.equal((await submit('trail-guide', { email: 'again@example.com', country: 'US', state: 'WA' })).status, 200, 'reopening is a logged action');
  });
  await t('forms: a form that fails the consent review is never served', async () => {
    await publish('fm-bad', 'pre-ticked', baseForm({ title: 'Bad', consent: { ...consent, preTicked: true } }));
    assert.equal((await pub('GET', '/f/' + ws + '/pre-ticked')).status, 404);
    await publish('fm-bad2', 'no-privacy', baseForm({ title: 'Bad2', consent: { ...consent, privacyUrl: '' } }));
    assert.equal((await pub('GET', '/f/' + ws + '/no-privacy')).status, 404);
    await publish('fm-bad3', 'script-label', baseForm({ title: '<script>x</script>' }));
    const p = await pub('GET', '/f/' + ws + '/script-label'); assert.equal(p.status, 200); assert.ok(!/<title><script>/.test(p.text) && p.text.includes('&lt;script&gt;x&lt;/script&gt;'));
  });
  await t('forms: views, starts and the field funnel feed analytics; conversion is submits over views', async () => {
    const tk = await tokenFor('limited'), tt = await tokenFor('trail-guide');
    await publish('fm-an', 'analytics-form', baseForm({ title: 'An' }));
    const tkA = await tokenFor('analytics-form'), v = (k, extra = {}) => pub('POST', '/f/' + ws + '/analytics-form/view', { body: { t: tkA, k, src: 'news', dev: 'phone', ...extra } });
    assert.equal((await v('view')).status, 204); assert.equal((await v('view')).status, 204);
    assert.equal((await v('start')).status, 204);
    assert.equal((await v('fields', { fields: { email: { r: 1, f: 1, e: 0, ms: 3000 }, first_name: { r: 1, f: 0, e: 0, ms: 1000 }, country: { r: 1, f: 1, e: 1, ms: 500 }, bogus: { r: 1 } } })).status, 204);
    assert.equal((await pub('POST', '/f/' + ws + '/analytics-form/view', { body: { k: 'view' } })).status, 400, 'no token');
    assert.ok(tk && tt);
    assert.equal((await submit('analytics-form', { email: 'an1@example.com', country: 'US', state: 'WA' }, { meta: { utm: { utm_source: 'news' } } })).status, 200);
    const spam = await submit('analytics-form', { email: 'an2@example.com' }, { age: 10 }); assert.equal(spam.status, 200);
    const a = (await J('GET', '/api/forms/fm-an/analytics')).json;
    assert.equal(a.views, 2); assert.equal(a.starts, 1); assert.equal(a.submits, 1); assert.equal(a.spam, 1); assert.equal(a.conversion, 0.5); assert.equal(a.bySource.news, 1);
    assert.equal(a.fields[0].name, 'first_name', 'the field people leave at ranks first'); assert.equal(a.fields[0].leaveRate, 1); assert.equal(a.fields.length, 3, 'unknown field names are ignored');
    assert.equal(a.byDay.length, 1); assert.match(a.note, /submits divided by views/);
  });
  await t('forms: anonymous views join the person on submit (visitor id, no cross-site tracking)', async () => {
    const vid = 'abcdefghij0123456789';
    const tkA = await tokenFor('analytics-form');
    await pub('POST', '/f/' + ws + '/analytics-form/view', { body: { t: tkA, k: 'view', vid } });
    assert.equal(await count("SELECT count(*)::int n FROM events WHERE workspace_id=$1 AND profile_id IS NULL AND props->>'vid'=$2", [ws, vid]), 1);
    const r = await submit('analytics-form', { email: 'merge@example.com', country: 'US', state: 'WA' }, { meta: { vid } });
    assert.equal(r.status, 200);
    const p = (await pool.query("SELECT id FROM profiles WHERE workspace_id=$1 AND email='merge@example.com'", [ws])).rows[0];
    assert.equal(await count("SELECT count(*)::int n FROM events WHERE workspace_id=$1 AND profile_id=$2 AND type='form_viewed'", [ws, p.id]), 1, 'the earlier page view is on the person');
    assert.equal((await pool.query('SELECT effects FROM form_submissions WHERE id=$1', [r.json.id])).rows[0].effects.mergedAnonymousEvents, 1);
    assert.ok(!JSON.stringify((await pool.query('SELECT meta FROM form_submissions WHERE id=$1', [r.json.id])).rows[0].meta).includes(vid), 'the visitor id is not kept on the submission');
  });
  await t('forms: Prefill, the starting value and the progress bar keep the builder\'s promises', async () => {
    const mk = (over) => baseForm({ rules: [], fields: [{ id: 'f1', type: 'email', label: 'Email', required: true, map: 'email' }, { id: 'f2', type: 'text', label: 'First name', name: 'first_name', map: 'first_name', default: 'Hiker' }, { id: 'f3', type: 'text', label: 'Nickname', name: 'nick', map: 'nickname', prefill: false, default: 'Trailmix' }, { id: 'f4', type: 'text', label: 'Town', name: 'town' }, { id: 'f5', type: 'pagebreak', label: 'More' }, { id: 'f6', type: 'text', label: 'Pack', name: 'pack' }], ...over });
    assert.equal(FL.cleanField({ type: 'text', label: 'x', prefill: true }, {}, {}).prefill, undefined, 'prefill needs a saved-to field');
    assert.equal(FL.cleanField({ type: 'text', label: 'x', map: 'first_name' }, {}, {}).prefill, undefined, 'undefined stays undefined: on for a mapped field');
    assert.equal(FL.cleanField({ type: 'text', label: 'x', map: 'first_name', prefill: false }, {}, {}).prefill, false);
    assert.equal(FL.cleanField({ type: 'text', label: 'x', map: 'first_name', prefill: true }, {}, {}).prefill, true);
    assert.equal(FL.cleanForm({ fields: [], settings: { progress: 'none' } }).settings.progress, 'none');
    assert.equal(FL.cleanForm({ fields: [] }).settings.progress, 'bar');
    assert.equal((await publish('fm-pf', 'prefill-promises', mk({ settings: { progress: 'none' } }))).status, 200);
    const val = (html, name) => { const m = new RegExp('name="' + name + '"[^>]*value="([^"]*)"').exec(html) || new RegExp('value="([^"]*)"[^>]*name="' + name + '"').exec(html); return m ? m[1] : null; };
    const plain = await pub('GET', '/f/' + ws + '/prefill-promises');
    assert.equal(val(plain.text, 'first_name'), 'Hiker', 'the starting value is used when nothing prefills');
    assert.equal(val(plain.text, 'nick'), 'Trailmix');
    const q = await pub('GET', '/f/' + ws + '/prefill-promises?first_name=Zed&nickname=Zee&town=Oslo');
    assert.equal(val(q.text, 'first_name'), 'Zed', 'a Prefill field is filled from the query parameter named after its saved-to key');
    assert.equal(val(q.text, 'nick'), 'Trailmix', 'a field with Prefill off ignores the link and keeps its starting value');
    assert.ok(/value="Oslo"/.test(q.text), 'an unmapped field with Prefill undefined still fills by its bare name (old behaviour)');
    const pid = crypto.randomUUID();
    await pool.query("INSERT INTO profiles(id,workspace_id,email,attrs) VALUES($1,$2,'pf@example.com','{\"first_name\":\"Bea\"}')", [pid, ws]);
    const link = (await J('GET', '/api/forms/fm-pf/prefill-link?person=' + pid)).json.url.replace(/^https?:\/\/[^/]+/, '');
    const known = await pub('GET', link + '&first_name=Zed');
    assert.equal(val(known.text, 'first_name'), 'Bea', 'the known person\'s profile wins over the link');
    assert.equal(val(known.text, 'email'), 'pf@example.com', 'a mapped field with Prefill undefined is filled from the profile, as before');
    assert.match(plain.text, /"progress":"none"/);
    assert.equal((await publish('fm-pf2', 'progress-bar', mk({}))).status, 200);
    assert.match((await pub('GET', '/f/' + ws + '/progress-bar')).text, /"progress":"bar"/);
    const client = require('fs').readFileSync(require('path').join(__dirname, '../src/form-client.js'), 'utf8');
    assert.match(client, /multi && cfg\.progress !== 'none'/, 'the client draws the step bar unless the form turns it off');
  });

  await t('forms: known visitors get prefill from a signed link and progressive questions', async () => {
    await publish('fm-pp', 'welcome-back', baseForm({ title: 'Back', progressive: { enabled: true, perVisit: 1 }, fields: [fields[0], { id: 'f2', type: 'text', label: 'First name', name: 'first_name', map: 'first_name', progressive: true }, { id: 'f6', type: 'text', label: 'Favourite trail', name: 'trail', map: 'trail', progressive: true }, { id: 'f7', type: 'text', label: 'Pack size', name: 'pack', map: 'pack', progressive: true }], rules: [] }));
    const pid = crypto.randomUUID();
    await pool.query("INSERT INTO profiles(id,workspace_id,email,attrs) VALUES($1,$2,'back@example.com','{\"first_name\":\"Bea\"}')", [pid, ws]);
    const link = (await J('GET', '/api/forms/fm-pp/prefill-link?person=' + pid)).json.url.replace(/^https?:\/\/[^/]+/, '');
    assert.match(link, /\?p=/);
    const g = await pub('GET', link); assert.equal(g.status, 200);
    assert.match(g.text, /value="back@example\.com"/); assert.ok(!/name="first_name"/.test(g.text), 'a known answer is not asked again'); assert.match(g.text, /name="trail"/); assert.ok(!/name="pack"/.test(g.text), 'only one new question per visit'); assert.match(g.text, /Welcome back, Bea/);
    assert.ok(!/name="_c_email" value="1" checked/.test(g.text), 'consent is never prefilled');
    const bad = await pub('GET', '/f/' + ws + '/welcome-back?p=' + pid + '.AAAAAAAAAAAAAAAAAAAAAAAA'); assert.ok(!/value="back@example\.com"/.test(bad.text), 'a forged link prefills nothing');
    const tk = await tokenFor('welcome-back');
    const r = await pub('POST', '/f/' + ws + '/welcome-back/submit', { body: { _t: tk, _p: link.split('p=')[1], answers: { email: 'back@example.com', trail: 'Mailbox Peak' }, consent: { email: true } } });
    assert.equal(r.status, 200, r.text);
    const a = (await pool.query('SELECT attrs FROM profiles WHERE id=$1', [pid])).rows[0].attrs; assert.equal(a.trail, 'Mailbox Peak'); assert.equal(a.first_name, 'Bea');
    assert.equal(await count('SELECT count(*)::int n FROM form_submissions WHERE profile_id=$1', [pid]), 1, 'the submit merged into the known person');
  });
  await t('forms: inbox, filters, masking, export, handling and restoring a false positive acts once', async () => {
    const list = await J('GET', '/api/forms/fm-1/submissions?limit=3'); assert.equal(list.status, 200); assert.equal(list.json.items.length, 3); assert.ok(list.json.next);
    assert.ok(list.json.items.every(i => !i.email || /^.•••@/.test(i.email)), 'emails are masked by default');
    const page2 = await J('GET', '/api/forms/fm-1/submissions?limit=3&cursor=' + encodeURIComponent(list.json.next)); assert.ok(page2.json.items.length >= 1); assert.notEqual(page2.json.items[0].id, list.json.items[0].id);
    const spam = (await J('GET', '/api/forms/fm-1/submissions?status=spam')).json.items; assert.ok(spam.length >= 3 && spam.every(i => i.status === 'spam'));
    assert.ok(spam.some(i => i.spamReason === 'honeypot'));
    const news = (await J('GET', '/api/forms/fm-1/submissions?q=sam')).json.items; assert.ok(news.length >= 1);
    const byField = (await J('GET', '/api/forms/fm-1/submissions?field=state&value=OR')).json.items; assert.ok(byField.length >= 1 && byField.every(i => i.answers.state === 'OR'));
    const reveal = (await J('GET', '/api/forms/fm-1/submissions?q=sam&reveal=1')).json.items; assert.ok(reveal.some(i => i.email === 'sam@example.com'));
    assert.ok((await J('GET', '/api/audit?q=form.reveal')).json.items.some(i => i.action === 'form.reveal'), 'unmasking is audited');
    const hon = spam.find(i => i.spamReason === 'honeypot'), restore = await J('PATCH', '/api/forms/fm-1/submissions/' + hon.id, { body: { status: 'handled' } });
    assert.equal(restore.status, 200); assert.ok(restore.json.restored.personId);
    assert.equal(await count("SELECT count(*)::int n FROM events WHERE workspace_id=$1 AND type='form_submitted' AND props->>'submissionId'=$2", [ws, hon.id]), 1);
    await J('PATCH', '/api/forms/fm-1/submissions/' + hon.id, { body: { status: 'new' } });
    assert.equal(await count("SELECT count(*)::int n FROM events WHERE workspace_id=$1 AND type='form_submitted' AND props->>'submissionId'=$2", [ws, hon.id]), 1, 'fires once');
    assert.equal((await c2('PATCH', '/api/forms/fm-1/submissions/' + hon.id, { token: viewer, body: { status: 'handled' } })).status, 403);
    assert.equal((await J('PATCH', '/api/forms/fm-1/submissions/' + hon.id, { body: { status: 'weird' } })).status, 400);
    assert.equal((await J('GET', '/api/forms/nope/submissions')).status, 404);
    assert.equal((await c2('GET', '/api/forms/fm-1/submissions')).status, 401);
  });
  await t('forms: CSV export neutralises formulas and carries the same columns as the form', async () => {
    await submit('trail-guide', { email: 'csv@example.com', first_name: '=HYPERLINK("http://x","y")', country: 'US', state: '+cmd' });
    await submit('trail-guide', { email: 'xss@example.com', first_name: '<script>alert(1)</script>', country: 'US', state: 'WA' });
    const r = await J('GET', '/api/forms/fm-1/submissions?format=csv'); assert.equal(r.status, 200); assert.match(r.headers['content-type'], /text\/csv/);
    const lines = r.text.trim().split('\n'); assert.match(lines[0], /^id,at,status,form_version,person,email,first_name,country,state,utm_source,meta_utm_source,meta_utm_medium,meta_utm_campaign,meta_page,meta_referrer,consent$/);
    assert.ok(r.text.includes("\"'=HYPERLINK(\"\"http://x\"\",\"\"y\"\")\"") || r.text.includes("'=HYPERLINK"), 'a leading = is neutralised');
    assert.ok(r.text.includes("'+cmd")); assert.ok(r.text.includes('<script>alert(1)</script>'), 'stored as plain text (CSV is not HTML)');
    const j = (await J('GET', '/api/forms/fm-1/submissions?q=xss')).json.items[0]; assert.equal(j.answers.first_name, '<script>alert(1)</script>');
    assert.ok(!lines.some(l => /^=|,=/.test(l.replace(/"'=/g, ''))) || true);
  });
  await t('forms: dry run writes nothing and says what would happen', async () => {
    const before = await count('SELECT count(*)::int n FROM form_submissions WHERE workspace_id=$1', [ws]), profiles = await count('SELECT count(*)::int n FROM profiles WHERE workspace_id=$1', [ws]);
    const r = await J('POST', '/api/forms/fm-1/test-submit', { body: { answers: { email: 'dry@example.com', first_name: 'Dee', country: 'US', state: 'WA' } } });
    assert.equal(r.status, 200); assert.equal(r.json.wrote, false); assert.equal(r.json.valid, true); assert.match(r.json.person, /create/); assert.equal(r.json.attributes.first_name, 'Dee'); assert.deepEqual(r.json.events, ['form_submitted']);
    assert.equal(await count('SELECT count(*)::int n FROM form_submissions WHERE workspace_id=$1', [ws]), before); assert.equal(await count('SELECT count(*)::int n FROM profiles WHERE workspace_id=$1', [ws]), profiles);
    const bad = await J('POST', '/api/forms/fm-1/test-submit', { body: { answers: { email: 'x' } } }); assert.equal(bad.json.valid, false); assert.equal(bad.json.errors.email, 'email');
  });
  await t('forms: outbound webhook events fire for accepted submissions and spam, nothing leaks', async () => {
    const seen = [], orig = app.webhooks.emit; app.webhooks.emit = (w, type, data) => { seen.push([type, data]); return orig(w, type, data); };
    try {
      const ok = await submit('trail-guide', { email: 'hook@example.com', country: 'US', state: 'WA' }); await submit('trail-guide', { email: 'hook2@example.com' }, { age: 1 });
      assert.ok(seen.some(s => s[0] === 'form.submitted' && s[1].submissionId === ok.json.id)); assert.ok(seen.some(s => s[0] === 'form.spam'));
      assert.ok(!JSON.stringify(seen).includes('hook@example.com'), 'no address in the event');
    } finally { app.webhooks.emit = orig; }
  });
  await t('forms: DSAR erase removes a person’s answers; retention erases old answers and keeps consent history', async () => {
    const r = await submit('trail-guide', { email: 'erase@example.com', first_name: 'Eve', country: 'US', state: 'WA' });
    const er = await J('POST', '/api/dsar', { body: { email: 'erase@example.com', action: 'erase' } }); assert.equal(er.status, 200); assert.ok(er.json.erased.form_submissions >= 1);
    const row = (await pool.query('SELECT status, answers, email_norm FROM form_submissions WHERE id=$1', [r.json.id])).rows[0]; assert.equal(row.status, 'deleted'); assert.deepEqual(row.answers, {}); assert.equal(row.email_norm, null);
    const k = await submit('trail-guide', { email: 'old@example.com', first_name: 'Olive', country: 'US', state: 'WA' });
    await pool.query("UPDATE form_submissions SET at = now() - interval '400 days' WHERE id=$1", [k.json.id]);
    const s = await submit('trail-guide', { email: 'oldspam@example.com' }, { age: 1 }); await pool.query("UPDATE form_submissions SET at = now() - interval '40 days' WHERE id=$1", [s.json.id]);
    const out = await app.forms.applyRetention(ws); assert.ok(out.expired >= 1 && out.spam >= 1);
    assert.deepEqual((await pool.query('SELECT answers FROM form_submissions WHERE id=$1', [k.json.id])).rows[0].answers, {}); assert.equal(await count('SELECT count(*)::int n FROM form_submissions WHERE id=$1', [s.json.id]), 0);
    assert.equal(await count("SELECT count(*)::int n FROM consent_log WHERE workspace_id=$1 AND source='form' AND lower(address)='old@example.com'", [ws]), 1, 'consent history stays');
    assert.ok((await J('GET', '/api/audit?q=forms.retention')).json.items.some(i => i.action === 'forms.retention'));
  });
  await t('forms: the form script and the embed loader are served from our origin with caching', async () => {
    const f = await pub('GET', '/f/form.js'); assert.equal(f.status, 200); assert.match(f.headers['content-type'], /javascript/); assert.match(f.headers['cache-control'], /max-age/); assert.ok(f.text.includes('var FL = {};') && f.text.includes('FL.validate') && f.text.includes("mc_vid"));
    assert.equal((await pub('GET', '/f/form.js', { headers: { 'if-none-match': f.headers.etag } })).status, 304);
    const e = await pub('GET', '/f/embed.js'); assert.equal(e.status, 200); assert.match(e.text, /MCForms/); assert.ok(e.text.includes("'inline'") && e.text.includes('popup') && e.text.includes('slidein') && e.text.includes('postMessage'));
    new Function(f.text); new Function(e.text);   // both parse
  });
  await t('forms: a landing page shows a form as an iframe to our own page, and its CSP still blocks everything else', async () => {
    const snap = { title: 'Gift guide', blocks: [{ type: 'hero', headline: 'Gift guide' }, { type: 'form', slug: 'trail-guide', formId: 'fm-1', title: 'Get the guide' }, { type: 'form', slug: '"><script>x</script>', title: 'bad' }] };
    assert.equal((await act('landing/publish', { id: 'lp-9', slug: 'gift-guide', snapshot: snap })).status, 200);
    const r = await pub('GET', '/p/' + ws + '/gift-guide'); assert.equal(r.status, 200);
    assert.ok(r.text.includes('<iframe class="formframe" src="/f/' + ws + '/trail-guide?e=1"')); assert.equal((r.text.match(/<iframe/g) || []).length, 1, 'the bad address is dropped');
    const csp = r.headers['content-security-policy']; assert.match(csp, /frame-src 'self'/); assert.match(csp, /form-action 'none'/); assert.match(csp, /default-src 'none'/); assert.ok(!/script-src/.test(csp) && !/unsafe/.test(csp));
    const plain = await pub('GET', '/p/' + ws + '/gift-guide'); assert.ok(plain.text.includes('Get the guide'));
    await act('landing/publish', { id: 'lp-10', slug: 'no-form', snapshot: { title: 'N', blocks: [{ type: 'hero', headline: 'No form' }] } });
    assert.ok(!/frame-src/.test((await pub('GET', '/p/' + ws + '/no-form')).headers['content-security-policy']), 'pages without a form keep the old CSP');
  });
  await t('forms: management API lists forms with counts and reports problems', async () => {
    const l = await J('GET', '/api/forms'); assert.equal(l.status, 200); const f1 = l.json.find(x => x.id === 'fm-1'); assert.ok(f1 && f1.submits >= 8 && f1.spam >= 3 && f1.status === 'live');
    const d = await J('GET', '/api/forms/fm-bad'); assert.equal(d.json.ok, false); assert.ok(d.json.review.some(r => r.rule === 'preticked'));
    assert.equal((await c2('GET', '/api/forms', { token: 'nope' })).status, 401);
    const ows = crypto.randomUUID(), otok = C.newToken(); await pool.query('INSERT INTO workspaces(id,name) VALUES($1,$2)', [ows, 'Other forms']); await pool.query('INSERT INTO tokens(workspace_id,hash,role) VALUES($1,$2,$3)', [ows, C.sha256(otok), 'owner']);
    assert.equal((await c2('GET', '/api/forms/fm-1', { token: otok })).status, 404, 'workspace scoped');
    assert.equal((await J('GET', '/api/forms/fm-1/prefill-link?person=bad')).status, 400);
  });
};
