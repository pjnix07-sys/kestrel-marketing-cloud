'use strict';
// Phase 4 lane B: offer codes. Called from run.js with the shared throwaway Postgres: node test/run.js
module.exports = async function offersTests({ t, c2, pool, connectors, makeCtx, assert }) {
  let ws, tok, viewer;
  const J = (m, u, o) => c2(m, u, { token: tok, ...(o || {}) });
  await t('offers: set up a workspace and a read-only token', async () => {
    const r = await c2('POST', '/api/workspaces', { body: { name: 'Offers' } });
    tok = r.json.token; ws = r.json.workspace.id;
    const tk = await J('POST', '/api/tokens', { body: { role: 'viewer', label: 'v' } });
    viewer = tk.json && tk.json.token;
  });
  const spec = { name: 'Win-back 15%', type: 'percent', value: 15, minSpend: 50, endsAt: '2030-01-01T00:00:00Z', usageLimit: 500 };
  await t('offers: one shared code is stored, unique across offers, and validated', async () => {
    let r = await J('POST', '/api/offers/o-1/codes', { body: { offer: spec, mode: 'shared', code: 'hike15' } });
    assert.equal(r.status, 201); assert.equal(r.json.total, 1); assert.deepEqual(r.json.sample, ['HIKE15']); assert.equal(r.json.where, 'server'); assert.equal(r.json.shopify.status, 'not connected');
    assert.equal((await J('POST', '/api/offers/o-1/codes', { body: { offer: spec, mode: 'shared', code: 'OTHER1' } })).status, 409); // one batch per offer
    assert.equal((await J('POST', '/api/offers/o-2/codes', { body: { offer: spec, mode: 'shared', code: 'HIKE15' } })).status, 409);   // code taken
    assert.equal((await J('POST', '/api/offers/o-3/codes', { body: { offer: spec, mode: 'shared', code: '!!' } })).status, 400);
    assert.equal((await J('POST', '/api/offers/o-3/codes', { body: { offer: { ...spec, type: 'percent', value: 0 }, mode: 'shared', code: 'ZERO0' } })).status, 400);
    assert.equal((await J('POST', '/api/offers/o-3/codes', { body: { offer: spec, mode: 'sometimes' } })).status, 400);
    assert.equal((await J('POST', '/api/offers/bad id/codes', { body: { offer: spec, mode: 'shared', code: 'ABCD' } })).status, 400);
    assert.equal((await c2('POST', '/api/offers/o-9/codes', { token: viewer, body: { offer: spec, mode: 'shared', code: 'VIEW9' } })).status, 403);
    assert.equal((await c2('POST', '/api/offers/o-9/codes', { body: { offer: spec, mode: 'shared', code: 'NOAUTH' } })).status, 401);
  });
  await t('offers: unique codes are distinct, prefixed, paged and exportable', async () => {
    let r = await J('POST', '/api/offers/o-4/codes', { body: { offer: { ...spec, type: 'freeship' }, mode: 'unique', prefix: 'tent', count: 120 } });
    assert.equal(r.status, 201); assert.equal(r.json.total, 120); assert.ok(r.json.sample.every(c => /^TENT-[A-Z2-9]{8}$/.test(c)));
    assert.equal((await J('POST', '/api/offers/o-5/codes', { body: { offer: spec, mode: 'unique', count: 0 } })).status, 400);
    assert.equal((await J('POST', '/api/offers/o-5/codes', { body: { offer: spec, mode: 'unique', count: 999999 } })).status, 400);
    assert.equal((await J('POST', '/api/offers/o-5/codes', { body: { offer: spec, mode: 'unique', count: 5, prefix: 'x' } })).status, 400);
    const p1 = await J('GET', '/api/offers/o-4/codes?limit=100'); assert.equal(p1.json.items.length, 100); assert.equal(p1.json.total, 120); assert.ok(p1.json.next);
    const p2 = await J('GET', '/api/offers/o-4/codes?limit=100&after=' + p1.json.next); assert.equal(p2.json.items.length, 20); assert.equal(p2.json.next, null);
    assert.equal(new Set(p1.json.items.concat(p2.json.items).map(x => x.code)).size, 120);
    const csv = await J('GET', '/api/offers/o-4/codes?format=csv'); assert.equal(csv.status, 200); assert.match(csv.headers['content-type'], /text\/csv/); assert.equal(csv.text.trim().split('\n').length, 121);
    assert.equal((await J('GET', '/api/offers/o-nope/codes')).status, 404);
    const list = await J('GET', '/api/offers'); assert.deepEqual(list.json.map(x => x.offerId).sort(), ['o-1', 'o-4']);
  });
  await t('offers: codes are workspace-scoped', async () => {
    const o = await c2('POST', '/api/workspaces', { body: { name: 'Other' } });
    assert.equal((await c2('GET', '/api/offers/o-1/codes', { token: o.json.token })).status, 404);
    const r = await c2('POST', '/api/offers/o-1/codes', { token: o.json.token, body: { offer: spec, mode: 'shared', code: 'HIKE15' } });
    assert.equal(r.status, 201); // the same code in another workspace is its own
    assert.equal((await J('GET', '/api/offers/o-1/codes')).json.total, 1);
    assert.equal((await c2('GET', '/api/offers', { token: o.json.token })).json.length, 1);
  });
  await t('offers: orders carry discount codes and redemptions are counted from them', async () => {
    const ctx = makeCtx(pool, ws);
    await ctx.insertOrder({ total: 85, source: 'shopify', externalId: 'a1', discountCodes: ['hike15'], discountTotal: 15 });
    await ctx.insertOrder({ total: 40, source: 'shopify', externalId: 'a2', discountCodes: ['HIKE15'], discountTotal: 7 });
    await ctx.insertOrder({ total: 60, source: 'shopify', externalId: 'a3', discountCodes: [], discountTotal: 0 });
    await ctx.insertOrder({ total: 30, source: 'shopify', externalId: 'a4', discountCodes: ['OTHERCODE'], discountTotal: 3 });
    await ctx.insertOrder({ total: 85, source: 'shopify', externalId: 'a1', discountCodes: ['hike15'], discountTotal: 15 }); // the same order again does not count twice
    const r = await J('GET', '/api/offers/o-1/redemptions');
    assert.deepEqual([r.json.redemptions, r.json.revenue, r.json.discount, r.json.codesUsed, r.json.hasCodes], [2, 125, 22, 1, true]);
    const codes = await J('GET', '/api/offers/o-1/codes'); assert.equal(codes.json.items[0].redeemed, 2);
    const none = await J('GET', '/api/offers/o-4/redemptions'); assert.equal(none.json.redemptions, 0);
    assert.equal((await J('GET', '/api/offers/o-77/redemptions')).json.hasCodes, false);
  });
  await t('offers: with Shopify connected the codes become a price rule; a failure keeps the codes', async () => {
    const sh = connectors.get('shopify'), calls = [];
    const reply = (status, body) => ({ status, text: async () => JSON.stringify(body), headers: { get: () => null } });
    let failRule = false;
    sh.fetchImpl = async (url, o = {}) => {
      calls.push({ url, method: o.method || 'GET', body: o.body });
      if (/\/shop\.json$/.test(url)) return reply(200, { shop: { name: 'Test store', currency: 'USD', iana_timezone: 'UTC' } });
      if (/webhooks\.json$/.test(url)) return reply(201, {});
      if (/price_rules\.json$/.test(url) && o.method === 'POST') return failRule ? reply(422, { errors: 'no' }) : reply(201, { price_rule: { id: 987 } });
      if (/price_rules\/987\/(discount_codes|batch)\.json$/.test(url)) return reply(201, {});
      if (/price_rules\/987\.json$/.test(url) && o.method === 'DELETE') return reply(204, {});
      throw new Error('Unmocked ' + url);
    };
    try {
      let r = await J('POST', '/api/connections/shopify', { body: { credentials: { shop: 'test.myshopify.com', accessToken: 'tok', apiSecret: 'sec' } } });
      assert.equal(r.json.status, 'connected');
      r = await J('POST', '/api/offers/o-6/codes', { body: { offer: { name: 'Tents', type: 'percent', value: 10, minSpend: 100, usageLimit: 50 }, mode: 'unique', prefix: 'tnt', count: 150 } });
      assert.equal(r.status, 201); assert.equal(r.json.where, 'shopify'); assert.equal(r.json.shopify.priceRuleId, '987');
      const rule = JSON.parse(calls.find(c => /price_rules\.json$/.test(c.url) && c.method === 'POST').body).price_rule;
      assert.equal(rule.value, '-10.0'); assert.equal(rule.value_type, 'percentage'); assert.equal(rule.target_type, 'line_item'); assert.equal(rule.usage_limit, 50); assert.equal(rule.prerequisite_subtotal_range.greater_than_or_equal_to, '100.00');
      const batches = calls.filter(c => /price_rules\/987\/batch\.json$/.test(c.url)); assert.equal(batches.length, 2);
      assert.equal(JSON.parse(batches[0].body).discount_codes.length, 100); assert.equal(JSON.parse(batches[1].body).discount_codes.length, 50);
      r = await J('POST', '/api/offers/o-7/codes', { body: { offer: { name: 'Free ship', type: 'freeship' }, mode: 'shared', code: 'SHIPFREE' } });
      const sr = JSON.parse(calls.filter(c => /price_rules\.json$/.test(c.url) && c.method === 'POST').pop().body).price_rule;
      assert.equal(sr.target_type, 'shipping_line'); assert.equal(sr.value, '-100.0');
      assert.equal(r.json.where, 'shopify');
      r = await J('POST', '/api/offers/o-8/codes', { body: { offer: { name: 'Gift', type: 'gift' }, mode: 'shared', code: 'GIFTME' } });
      assert.equal(r.json.where, 'server'); assert.equal(r.json.shopify.status, 'skipped');
      failRule = true;
      r = await J('POST', '/api/offers/o-10/codes', { body: { offer: spec, mode: 'shared', code: 'FAILS10' } });
      assert.equal(r.status, 201); assert.equal(r.json.where, 'server'); assert.equal(r.json.shopify.status, 'failed');
      assert.equal((await J('GET', '/api/offers/o-10/codes')).json.total, 1); // codes survived the Shopify failure
      const del = await J('DELETE', '/api/offers/o-6/codes'); assert.equal(del.json.deleted, 150); assert.equal(del.json.shopify, 'deleted');
      assert.equal((await J('GET', '/api/offers/o-6/codes')).status, 404);
      assert.equal((await J('POST', '/api/offers/o-6/codes', { body: { offer: spec, mode: 'shared', code: 'AGAIN6' } })).status, 201); // can start over after delete
      assert.equal((await J('DELETE', '/api/offers/o-none/codes')).json.deleted, 0);
    } finally { sh.fetchImpl = null; }
  });
  await t('offers: no response leaks a token or secret', async () => {
    const r = await J('GET', '/api/offers'); assert.ok(!/accessToken|apiSecret|secret_enc/.test(r.text));
  });
};
