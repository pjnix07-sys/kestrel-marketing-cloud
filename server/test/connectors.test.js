'use strict';
// Run alone: node test/connectors.test.js (no network; every API call served from fixtures/connectors).
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const C = path.join(__dirname, '../src/connectors');
const shopify = require(C + '/shopify'), twilio = require(C + '/twilio'), resend = require(C + '/resend'),
  sendgrid = require(C + '/sendgrid'), ga4 = require(C + '/ga4'), meta = require(C + '/meta'), googleads = require(C + '/googleads');
const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures/connectors', n + '.json'), 'utf8');

function mockFetch(routes, calls) {
  return async (url, opts) => {
    opts = opts || {};
    calls.push({ url, method: opts.method || 'GET', headers: opts.headers, body: opts.body });
    for (const [re, resp] of routes) {
      if ((re.method || 'GET') !== (opts.method || 'GET')) continue;
      if (!re.test(url)) continue;
      const r = typeof resp === 'function' ? resp(url, opts) : resp;
      return { status: r.status || 200, text: async () => r.body, headers: { get: (k) => (r.headers || {})[k.toLowerCase()] || null } };
    }
    throw new Error('Unrecorded call: ' + (opts.method || 'GET') + ' ' + url);
  };
}
const route = (re, method) => { re.method = method; return re; };
function ctxMock() {
  const c = { profiles: [], orders: [], events: [], suppressions: [], consent: [], logs: [] };
  c.upsertProfile = async (p) => { c.profiles.push(p); return 'p' + c.profiles.length; };
  c.insertOrder = async (o) => { c.orders.push(o); };
  c.insertEvent = async (e) => { c.events.push(e); };
  c.suppress = async (s) => { c.suppressions.push(s); };
  c.logConsent = async (x) => { c.consent.push(x); };
  c.log = (m) => c.logs.push(m);
  return c;
}
const tests = [];
const test = (n, f) => tests.push([n, f]);

test('shopify verify + webhook registration', async () => {
  const calls = [];
  shopify.fetchImpl = mockFetch([[/\/shop\.json$/, { body: fx('shopify_shop') }], [route(/webhooks\.json$/, 'POST'), { status: 201, body: '{}' }]], calls);
  const r = await shopify.verify({ shop: 'fern.myshopify.com', accessToken: 'shpat_x' }, { publicBase: 'https://mc.example.com' });
  assert.equal(r.ok, true);
  assert.equal(calls[0].url, 'https://fern.myshopify.com/admin/api/2025-10/shop.json');
  assert.equal(calls.filter((c) => c.method === 'POST').length, 3);
  assert.match(JSON.parse(calls[1].body).webhook.address, /^https:\/\/mc\.example\.com\/hooks\/shopify\//);
  assert.equal((await shopify.verify({ shop: 'evil.com', accessToken: 'x' }, {})).ok, false);
  shopify.fetchImpl = mockFetch([[/shop\.json/, { status: 401, body: '{}' }]], []);
  assert.equal((await shopify.verify({ shop: 'fern.myshopify.com', accessToken: 'bad' }, {})).ok, false);
});

test('shopify sync: Link pagination, consent mapping, orders, products', async () => {
  const calls = [];
  shopify.fetchImpl = mockFetch([
    [/customers\.json\?limit=250$/, { body: fx('shopify_customers_p1'), headers: { link: '<https://fern.myshopify.com/admin/api/2025-10/customers.json?page_info=abc>; rel="next"' } }],
    [/customers\.json\?page_info=abc/, { body: fx('shopify_customers_p2') }],
    [/orders\.json\?status=any/, { body: fx('shopify_orders') }],
    [/products\.json/, { body: fx('shopify_products') }],
  ], calls);
  const ctx = ctxMock();
  const r = await shopify.sync(ctx, { shop: 'fern.myshopify.com', accessToken: 't' }, {});
  assert.deepEqual(r.counts, { customers: 2, orders: 1, products: 1 });
  assert.deepEqual(ctx.profiles[0].consent, { email: 'subscribed', sms: 'unsubscribed' });
  assert.deepEqual(ctx.profiles[1].consent, { email: 'unsubscribed', sms: 'subscribed' });
  assert.equal(ctx.profiles[0].attrs.city, 'Austin');
  assert.equal(ctx.orders[0].total, 42.5);
  assert.equal(ctx.orders[0].externalId, '900');
  assert.equal(ctx.events[0].type, 'product_synced');
  assert.equal(ctx.consent.length, 4);
  assert.equal(calls[0].headers['X-Shopify-Access-Token'], 't');
});

test('shopify webhook signature + topics', async () => {
  const raw = Buffer.from(JSON.stringify({ id: 1, email: 'c@x.com', total_price: '10', created_at: '2026-11-01T00:00:00Z', line_items: [] }));
  const good = crypto.createHmac('sha256', 'sec').update(raw).digest('base64');
  const creds = { apiSecret: 'sec' };
  assert.equal(shopify.verifyWebhook({ headers: { 'x-shopify-hmac-sha256': good }, rawBody: raw }, creds), true);
  assert.equal(shopify.verifyWebhook({ headers: { 'x-shopify-hmac-sha256': good }, rawBody: Buffer.from('{"x":1}') }, creds), false);
  assert.equal(shopify.verifyWebhook({ headers: { 'x-shopify-hmac-sha256': good }, rawBody: raw }, { apiSecret: 'other' }), false);
  assert.equal(shopify.verifyWebhook({ headers: {}, rawBody: raw }, creds), false);
  const ctx = ctxMock();
  await shopify.webhook(ctx, { headers: { 'x-shopify-topic': 'checkouts/create' }, body: JSON.parse(raw) }, creds, {});
  assert.equal(ctx.events[0].type, 'checkout_started');
  await shopify.webhook(ctx, { headers: { 'x-shopify-topic': 'orders/create' }, body: JSON.parse(raw) }, creds, {});
  assert.equal(ctx.orders.length, 1);
  await shopify.webhook(ctx, { headers: { 'x-shopify-topic': 'customers/create' }, body: { id: 5, email: 'n@x.com', email_marketing_consent: { state: 'subscribed' } } }, creds, {});
  assert.equal(ctx.profiles.at(-1).consent.email, 'subscribed');
});

test('twilio verify, sendTest, signature', async () => {
  const calls = [];
  twilio.fetchImpl = mockFetch([[/Accounts\/AC\w+\.json$/, { body: fx('twilio_account') }], [route(/Messages\.json$/, 'POST'), { status: 201, body: fx('twilio_message') }]], calls);
  const creds = { accountSid: 'ACaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', authToken: 'tok', fromNumber: '+15550000' };
  assert.equal((await twilio.verify(creds, {})).ok, true);
  const s = await twilio.sendTest(ctxMock(), creds, {}, { to: '+15551111', body: 'hi' });
  assert.deepEqual([s.ok, s.providerId], [true, 'SM123']);
  const form = new URLSearchParams(calls.at(-1).body);
  assert.equal(form.get('To'), '+15551111'); assert.equal(form.get('From'), '+15550000');
  assert.match(calls.at(-1).headers['Content-Type'], /x-www-form-urlencoded/);
  const url = 'https://mc.example.com/hooks/twilio/ws1', body = { From: '+1555', Body: 'STOP', To: '+1999' };
  const sig = twilio.signature(url, body, 'tok');
  const exp = crypto.createHmac('sha1', 'tok').update(url + 'Body' + 'STOP' + 'From' + '+1555' + 'To' + '+1999').digest('base64');
  assert.equal(sig, exp);
  const cfg = { publicUrl: url };
  assert.equal(twilio.verifyWebhook({ headers: { 'x-twilio-signature': sig }, body }, creds, cfg), true);
  assert.equal(twilio.verifyWebhook({ headers: { 'x-twilio-signature': sig }, body: { ...body, Body: 'HI' } }, creds, cfg), false);
  assert.equal(twilio.verifyWebhook({ headers: { 'x-twilio-signature': sig }, body }, creds, { publicUrl: url + 'x' }), false);
  assert.equal(twilio.verifyWebhook({ headers: {}, body }, creds, cfg), false);
});

test('twilio STOP / START / HELP', async () => {
  for (const kw of ['STOP', 'stopall', ' Unsubscribe ', 'CANCEL', 'END', 'QUIT']) {
    const ctx = ctxMock();
    const r = await twilio.webhook(ctx, { body: { From: '+1555', Body: kw } }, {}, {});
    assert.equal(r.status, 200);
    assert.deepEqual(ctx.suppressions[0], { channel: 'sms', address: '+1555', reason: 'stop_keyword' }, kw);
    assert.equal(ctx.consent[0].status, 'unsubscribed');
  }
  let ctx = ctxMock();
  await twilio.webhook(ctx, { body: { From: '+1555', Body: 'START' } }, {}, {});
  assert.equal(ctx.consent[0].status, 'subscribed'); assert.equal(ctx.suppressions.length, 0);
  ctx = ctxMock();
  const h = await twilio.webhook(ctx, { body: { From: '+1555', Body: 'help' } }, {}, {});
  assert.match(h.body, /<Response><Message>.*STOP/);
  assert.equal(ctx.suppressions.length, 0);
});

test('resend: verify, domains, sendTest, bounce, Svix signatures', async () => {
  const calls = [];
  resend.fetchImpl = mockFetch([[/api\.resend\.com\/domains$/, { body: fx('resend_domains') }], [/domains\/d1$/, { body: fx('resend_domain_d1') }], [route(/emails$/, 'POST'), { body: fx('resend_send') }]], calls);
  const creds = { apiKey: 're_abcdefgh', fromAddress: 'hi@mail.fernway.test' };
  assert.equal((await resend.verify(creds, {})).ok, true);
  const d = await resend.domains(creds);
  assert.equal(d[0].verified, true); assert.equal(d[0].records.length, 2);
  assert.equal((await resend.sendTest(ctxMock(), creds, {}, { to: 'a@x.com' })).providerId, 're_123');
  assert.deepEqual(JSON.parse(calls.at(-1).body).to, ['a@x.com']);
  const secretBytes = crypto.randomBytes(24), secret = 'whsec_' + secretBytes.toString('base64');
  const raw = Buffer.from(JSON.stringify({ type: 'email.bounced', data: { to: ['bad@x.com'], email_id: 'e1' } }));
  const id = 'msg_1', ts = String(Math.floor(Date.now() / 1000));
  const sig = 'v1,' + crypto.createHmac('sha256', secretBytes).update(`${id}.${ts}.${raw}`).digest('base64');
  const req = (over) => ({ headers: Object.assign({ 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': sig }, over), rawBody: raw });
  assert.equal(resend.verifyWebhook(req(), { webhookSecret: secret }), true);
  assert.equal(resend.verifyWebhook(req({ 'svix-signature': 'v1,AAAA ' + sig }), { webhookSecret: secret }), true);
  assert.equal(resend.verifyWebhook(req({ 'svix-signature': 'v1,AAAA' }), { webhookSecret: secret }), false);
  assert.equal(resend.verifyWebhook(req(), { webhookSecret: 'whsec_' + crypto.randomBytes(24).toString('base64') }), false);
  assert.equal(resend.verifyWebhook(req({ 'svix-timestamp': String(Number(ts) - 3600) }), { webhookSecret: secret }), false);
  assert.equal(resend.verifyWebhook({ headers: {}, rawBody: raw }, { webhookSecret: secret }), false);
  const ctx = ctxMock();
  await resend.webhook(ctx, { body: JSON.parse(raw) }, {}, {});
  assert.deepEqual(ctx.suppressions[0], { channel: 'email', address: 'bad@x.com', reason: 'bounce' });
  assert.equal(ctx.consent[0].status, 'unsubscribed');
  const c2 = ctxMock();
  await resend.webhook(c2, { body: { type: 'email.complained', data: { to: 'spam@x.com' } } }, {}, {});
  assert.equal(c2.suppressions[0].reason, 'complaint');
});

test('sendgrid: domains, sendTest, ECDSA signatures, bounce', async () => {
  const calls = [];
  sendgrid.fetchImpl = mockFetch([[/whitelabel\/domains$/, { body: fx('sendgrid_domains') }], [route(/mail\/send$/, 'POST'), { status: 202, body: '', headers: { 'x-message-id': 'mid1' } }]], calls);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pub = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const creds = { apiKey: 'SG.abcdefghij', fromAddress: 'a@fernway.test', webhookPublicKey: pub };
  assert.equal((await sendgrid.verify(creds, {})).ok, true);
  const d = await sendgrid.domains(creds);
  assert.equal(d[0].verified, false); assert.equal(d[0].records.find((r) => r.record === 'dkim1').status, 'pending');
  assert.deepEqual(await sendgrid.sendTest(ctxMock(), creds, {}, { to: 'b@x.com' }), { ok: true, providerId: 'mid1' });
  const raw = Buffer.from(JSON.stringify([{ email: 'bad@x.com', event: 'bounce' }, { email: 'sp@x.com', event: 'spamreport' }, { email: 'ok@x.com', event: 'delivered' }]));
  const ts = '1700000000';
  const sig = crypto.createSign('SHA256').update(Buffer.concat([Buffer.from(ts), raw])).sign(privateKey).toString('base64');
  const hd = { 'x-twilio-email-event-webhook-signature': sig, 'x-twilio-email-event-webhook-timestamp': ts };
  assert.equal(sendgrid.verifyWebhook({ headers: hd, rawBody: raw }, creds), true);
  assert.equal(sendgrid.verifyWebhook({ headers: hd, rawBody: Buffer.concat([raw, Buffer.from(' ')]) }, creds), false);
  assert.equal(sendgrid.verifyWebhook({ headers: { ...hd, 'x-twilio-email-event-webhook-timestamp': '1' }, rawBody: raw }, creds), false);
  const other = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  assert.equal(sendgrid.verifyWebhook({ headers: hd, rawBody: raw }, { webhookPublicKey: other }), false);
  assert.equal(sendgrid.verifyWebhook({ headers: hd, rawBody: raw }, { webhookPublicKey: 'garbage' }), false);
  const ctx = ctxMock();
  await sendgrid.webhook(ctx, { body: JSON.parse(raw) }, creds, {});
  assert.deepEqual(ctx.suppressions.map((s) => s.reason), ['bounce', 'complaint']);
});

test('ga4: JWT shape, verify, sync', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const sa = { client_email: 'svc@proj.iam.gserviceaccount.com', private_key: pem };
  const jwt = ga4.buildJwt(sa, 1700000000000);
  const [h, c, s] = jwt.split('.');
  const dec = (x) => JSON.parse(Buffer.from(x, 'base64url').toString());
  assert.deepEqual(dec(h), { alg: 'RS256', typ: 'JWT' });
  assert.deepEqual(dec(c), { iss: sa.client_email, scope: 'https://www.googleapis.com/auth/analytics.readonly', aud: 'https://oauth2.googleapis.com/token', iat: 1700000000, exp: 1700003600 });
  assert.equal(crypto.createVerify('RSA-SHA256').update(h + '.' + c).verify(publicKey, Buffer.from(s, 'base64url')), true);
  const calls = [];
  ga4.fetchImpl = mockFetch([[route(/oauth2\.googleapis\.com\/token$/, 'POST'), { body: fx('ga4_token') }], [route(/properties\/123:runReport$/, 'POST'), { body: fx('ga4_report') }]], calls);
  const creds = { propertyId: '123', serviceAccountJson: JSON.stringify(sa) };
  assert.equal((await ga4.verify(creds, {})).ok, true);
  assert.match(calls[0].body, /grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer/);
  const ctx = ctxMock();
  const r = await ga4.sync(ctx, creds, {});
  assert.deepEqual(r.counts, { rows: 2 });
  assert.equal(ctx.events[0].type, 'ga4_daily');
  assert.deepEqual(ctx.events[0].props, { date: '2026-11-20', sourceMedium: 'google / organic', source: 'google', medium: 'organic', sessions: 120, conversions: 6, revenue: 310.5 });
  const rb = JSON.parse(calls.at(-1).body);
  assert.equal(rb.dateRanges[0].startDate, '60daysAgo'); assert.equal(calls.at(-1).headers.Authorization, 'Bearer ya29.test');
  assert.equal((await ga4.verify({ propertyId: '1', serviceAccountJson: '{"client_email":"x"}' }, {})).ok, false);
});

test('meta and googleads are coming next', async () => {
  for (const p of [meta, googleads]) {
    assert.equal(p.comingNext, true);
    assert.deepEqual(await p.verify({}, {}), { ok: false, error: 'Coming next: needs an OAuth app' });
    assert.ok(p.fields.length);
  }
});

test('delivery status webhooks record send status', async () => {
  const ctx = ctxMock(); ctx.statuses = []; ctx.recordSendStatus = async (x) => { ctx.statuses.push([x.providerId, x.status]); };
  await resend.webhook(ctx, { body: { type: 'email.delivered', data: { email_id: 're1', to: ['a@x.com'] } } });
  await sendgrid.webhook(ctx, { body: [{ event: 'open', email: 'a@x.com', sg_message_id: 'mid1.filter' }] });
  const r = await twilio.webhook(ctx, { body: { MessageSid: 'SM1', MessageStatus: 'delivered', From: '+15550001' } });
  assert.deepEqual(ctx.statuses, [['re1', 'delivered'], ['mid1.filter', 'opened'], ['SM1', 'delivered']]);
  assert.equal(ctx.profiles.length, 0); assert.equal(r.status, 200); // a status callback is not an inbound message
});
test('resend and sendgrid: verifyDomain asks the provider to look at the DNS records again', async () => {
  const calls = [];
  resend.fetchImpl = mockFetch([[route(/domains\/d1\/verify$/, 'POST'), { body: '{}' }]], calls);
  assert.equal((await resend.verifyDomain({ apiKey: 're_abcdefgh' }, 'd1')).ok, true);
  assert.equal(calls.at(-1).method, 'POST'); assert.match(calls.at(-1).url, /api\.resend\.com\/domains\/d1\/verify$/);
  sendgrid.fetchImpl = mockFetch([[route(/whitelabel\/domains\/77\/validate$/, 'POST'), { body: '{"valid":false}' }]], calls);
  assert.equal((await sendgrid.verifyDomain({ apiKey: 'SG.abcdefghij' }, '77')).ok, true);
  assert.match(calls.at(-1).url, /whitelabel\/domains\/77\/validate$/);
});

test('every provider matches the contract', () => {
  for (const p of [shopify, twilio, resend, sendgrid, ga4, meta, googleads]) {
    for (const k of ['id', 'name', 'fields', 'verify', 'sync', 'webhook', 'verifyWebhook']) assert.ok(p[k], p.id + '.' + k);
    for (const f of p.fields) assert.ok(f.key && f.label && typeof f.secret === 'boolean', p.id + ' field');
  }
});

(async () => {
  let fail = 0;
  for (const [n, f] of tests) {
    try { await f(); console.log('ok   ' + n); } catch (e) { fail++; console.log('FAIL ' + n + '\n  ' + (e.stack || e)); }
  }
  console.log(fail ? fail + ' failed' : 'all ' + tests.length + ' passed');
  process.exit(fail ? 1 : 0);
})();
