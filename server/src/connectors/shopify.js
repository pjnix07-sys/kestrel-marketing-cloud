'use strict';
const crypto = require('node:crypto');
const { http, hdr, safeEqual, rawOf } = require('./_util');

const API = '2025-10';
const CAP = { customers: 1000, orders: 1000, products: 500 };

const provider = {
  id: 'shopify',
  name: 'Shopify',
  fetchImpl: null,
  fields: [
    { key: 'shop', label: 'Shop domain', secret: false, help: 'Your store address, like your-store.myshopify.com' },
    { key: 'accessToken', label: 'Admin API access token', secret: true, help: 'From a custom app: Settings, Apps and sales channels, Develop apps' },
    { key: 'apiSecret', label: 'API secret key', secret: true, help: 'Used to verify webhooks from Shopify' },
  ],
  CAP,
  base(creds) { return 'https://' + String(creds.shop || '').replace(/^https?:\/\//, '').replace(/\/+$/, ''); },
  headers(creds) { return { 'X-Shopify-Access-Token': creds.accessToken, Accept: 'application/json' }; },

  async verify(creds, config) {
    const shop = String(creds.shop || '').replace(/^https?:\/\//, '').replace(/\/+$/, '');
    if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(shop)) return { ok: false, error: 'Shop domain must look like your-store.myshopify.com' };
    if (!creds.accessToken) return { ok: false, error: 'Access token is required' };
    let r;
    try { r = await http(provider, provider.base({ shop }) + '/admin/api/' + API + '/shop.json', { headers: provider.headers(creds) }); }
    catch (e) { return { ok: false, error: 'Could not reach Shopify: ' + e.message }; }
    if (r.status === 401 || r.status === 403) return { ok: false, error: 'Shopify rejected the access token' };
    if (!r.ok || !r.json || !r.json.shop) return { ok: false, error: 'Shopify returned ' + r.status };
    const s = r.json.shop;
    const out = { ok: true, hint: s.name + ' (' + shop + ')', config: Object.assign({}, config, { shopName: s.name, currency: s.currency, timezone: s.iana_timezone }) };
    if (config && config.publicBase) {
      try { out.config.webhooks = await provider.registerWebhooks(creds, config); } catch (e) { out.config.webhookError = e.message; }
    }
    return out;
  },

  // Registers webhooks pointing at {publicBase}/hooks/shopify/{workspaceId}. Idempotent on 422 (already exists).
  async registerWebhooks(creds, config) {
    const address = String(config.publicBase).replace(/\/+$/, '') + '/hooks/shopify/' + (config.workspaceId || '');
    const out = [];
    for (const topic of ['orders/create', 'checkouts/create', 'customers/create']) {
      const r = await http(provider, provider.base(creds) + '/admin/api/' + API + '/webhooks.json', {
        method: 'POST',
        headers: Object.assign({ 'Content-Type': 'application/json' }, provider.headers(creds)),
        body: JSON.stringify({ webhook: { topic, address, format: 'json' } }),
      });
      out.push({ topic, ok: r.ok || r.status === 422, status: r.status });
    }
    return out;
  },

  async paged(creds, path, key, cap) {
    let url = provider.base(creds) + '/admin/api/' + API + '/' + path;
    const all = [];
    while (url && all.length < cap) {
      const r = await http(provider, url, { headers: provider.headers(creds) });
      if (!r.ok) throw new Error('Shopify ' + path + ' returned ' + r.status);
      all.push(...((r.json && r.json[key]) || []));
      const link = hdr(r, 'link') || '';
      const m = /<([^>]+)>;\s*rel="next"/.exec(link);
      url = m ? m[1] : null;
    }
    return all.slice(0, cap);
  },

  consentOf(c) {
    const map = (x) => !x ? null : x.state === 'subscribed' ? 'subscribed' : (x.state === 'unsubscribed' || x.state === 'redacted') ? 'unsubscribed' : x.state === 'not_subscribed' ? 'unsubscribed' : (x.state === 'pending' ? 'pending' : null);
    const email = map(c.email_marketing_consent), sms = map(c.sms_marketing_consent);
    const consent = {};
    if (email) consent.email = email;
    if (sms) consent.sms = sms;
    if (!email && c.accepts_marketing === true) consent.email = 'subscribed';
    return consent;
  },

  customerAttrs(c) {
    const a = c.default_address || {};
    return { firstName: c.first_name || null, lastName: c.last_name || null, city: a.city || null, region: a.province || null,
      country: a.country_code || null, ordersCount: c.orders_count != null ? c.orders_count : null, totalSpent: c.total_spent != null ? Number(c.total_spent) : null, tags: c.tags || '' };
  },

  async upsertCustomer(ctx, c) {
    const consent = provider.consentOf(c);
    const id = await ctx.upsertProfile({ externalIds: { shopify: String(c.id) }, email: c.email || null, phone: c.phone || null, attrs: provider.customerAttrs(c), consent });
    for (const ch of Object.keys(consent)) {
      await ctx.logConsent({ profileId: id, channel: ch, status: consent[ch], source: 'shopify', proof: { customerId: c.id } });
    }
    return id;
  },

  async upsertOrder(ctx, o) {
    let profileId;
    if (o.customer && o.customer.id) {
      profileId = await ctx.upsertProfile({ externalIds: { shopify: String(o.customer.id) }, email: o.customer.email || o.email || null, phone: o.customer.phone || null, attrs: {}, consent: {} });
    } else if (o.email) {
      profileId = await ctx.upsertProfile({ externalIds: {}, email: o.email, phone: null, attrs: {}, consent: {} });
    }
    await ctx.insertOrder({
      profileId, externalId: String(o.id), total: Number(o.total_price || 0), currency: o.currency, at: o.created_at,
      items: (o.line_items || []).map((l) => ({ sku: l.sku, title: l.title, qty: l.quantity, price: Number(l.price) })), source: 'shopify',
      discountCodes: (o.discount_codes || []).map((d) => d && d.code).filter(Boolean), discountTotal: Number(o.total_discounts || 0),
    });
  },

  /* ---- offer codes (Phase 4): a price rule with discount codes under it ---- */
  priceRuleBody(o) {
    const o2 = o || {}, ship = o2.type === 'freeship';
    const rule = {
      title: String(o2.name || 'Offer').slice(0, 100), target_type: ship ? 'shipping_line' : 'line_item', target_selection: 'all',
      allocation_method: ship ? 'each' : 'across', value_type: o2.type === 'amount' ? 'fixed_amount' : 'percentage',
      value: '-' + (ship ? 100 : Number(o2.value || 0)).toFixed(1), customer_selection: 'all',
      starts_at: o2.startsAt || new Date().toISOString(), once_per_customer: o2.oncePerCustomer !== false,
    };
    if (o2.endsAt) rule.ends_at = o2.endsAt;
    if (o2.usageLimit) rule.usage_limit = Math.floor(o2.usageLimit);
    if (o2.minSpend > 0) rule.prerequisite_subtotal_range = { greater_than_or_equal_to: Number(o2.minSpend).toFixed(2) };
    return { price_rule: rule };
  },
  // Returns { ruleId }. Gift-with-purchase has no single price rule; the caller keeps those codes here only.
  async createPriceRule(creds, offer) {
    const r = await http(provider, provider.base(creds) + '/admin/api/' + API + '/price_rules.json', {
      method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, provider.headers(creds)), body: JSON.stringify(provider.priceRuleBody(offer)),
    });
    if (!r.ok || !r.json || !r.json.price_rule) throw new Error('Shopify price rule returned ' + r.status);
    return { ruleId: String(r.json.price_rule.id) };
  },
  async addDiscountCodes(creds, ruleId, codes) {
    for (let i = 0; i < codes.length; i += 100) {
      const chunk = codes.slice(i, i + 100);
      const one = chunk.length === 1;
      const r = await http(provider, provider.base(creds) + '/admin/api/' + API + '/price_rules/' + encodeURIComponent(ruleId) + (one ? '/discount_codes.json' : '/batch.json'), {
        method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, provider.headers(creds)),
        body: JSON.stringify(one ? { discount_code: { code: chunk[0] } } : { discount_codes: chunk.map((code) => ({ code })) }),
      });
      if (!r.ok) throw new Error('Shopify discount codes returned ' + r.status);
    }
  },
  async deletePriceRule(creds, ruleId) {
    const r = await http(provider, provider.base(creds) + '/admin/api/' + API + '/price_rules/' + encodeURIComponent(ruleId) + '.json', { method: 'DELETE', headers: provider.headers(creds) });
    if (!r.ok && r.status !== 404) throw new Error('Shopify price rule delete returned ' + r.status);
  },

  /* P8-D connector contract v2 */
  rateLimit: { perSecond: 2 },
  streams: [
    { name: 'customers', target: 'people', primaryKey: 'id', cursor: 'updated_at', modes: ['full', 'incremental'], key: 'customers', path: 'customers.json', defaultMapping: [{ from: 'email', to: 'people.email', transform: 'email' }, { from: 'phone', to: 'people.phone', transform: 'phone' }, { from: 'first_name', to: 'people.name' }] },
    { name: 'orders', target: 'orders', primaryKey: 'id', cursor: 'updated_at', modes: ['full', 'incremental'], key: 'orders', path: 'orders.json', defaultMapping: [{ from: 'total_price', to: 'orders.total', transform: 'number' }, { from: 'created_at', to: 'orders.placed_at', transform: 'date' }] },
    { name: 'products', target: 'products', primaryKey: 'id', cursor: 'updated_at', modes: ['full', 'incremental'], key: 'products', path: 'products.json', defaultMapping: [{ from: 'title', to: 'products.name' }] },
  ],
  async discover(creds) { return { streams: provider.streams.map(s => ({ name: s.name, target: s.target, primaryKey: s.primaryKey, cursor: s.cursor, modes: s.modes })) }; },
  // state: { since_id }. Pages by id so the cursor survives restarts; a 429 is thrown with retryAfter so the runner shows Delayed.
  async read({ stream, state, limit, creds }) {
    const s = provider.streams.find(x => x.name === stream); if (!s) throw new Error('Unknown stream ' + stream);
    const lim = Math.min(limit || 250, 250), since = (state && state.since_id) || 0;
    const q = s.name === 'orders' ? 'status=any&' : '';
    const r = await http(provider, provider.base(creds) + '/admin/api/' + API + '/' + s.path + '?' + q + 'limit=' + lim + '&since_id=' + since, { headers: provider.headers(creds) });
    if (r.status === 429) { const e = new Error('Shopify asked us to slow down'); e.status = 429; e.retryAfter = Number(hdr(r, 'retry-after')) || 2; throw e; }
    if (!r.ok) throw new Error('Shopify ' + s.path + ' returned ' + r.status);
    const rows = (r.json && r.json[s.key]) || [];
    return { rows, nextState: rows.length ? { since_id: rows[rows.length - 1].id } : (state || {}), done: rows.length < lim };
  },

  async sync(ctx, creds, config) {
    const counts = { customers: 0, orders: 0, products: 0 };
    for (const c of await provider.paged(creds, 'customers.json?limit=250', 'customers', CAP.customers)) { await provider.upsertCustomer(ctx, c); counts.customers++; }
    for (const o of await provider.paged(creds, 'orders.json?status=any&limit=250', 'orders', CAP.orders)) { await provider.upsertOrder(ctx, o); counts.orders++; }
    const products = await provider.paged(creds, 'products.json?limit=250', 'products', CAP.products);
    for (const p of products) {
      await ctx.insertEvent({ type: 'product_synced', at: p.updated_at || new Date().toISOString(), source: 'shopify',
        props: { productId: String(p.id), title: p.title, vendor: p.vendor, productType: p.product_type, tags: p.tags, price: p.variants && p.variants[0] ? Number(p.variants[0].price) : null, variants: (p.variants || []).length } });
      counts.products++;
    }
    ctx.log('shopify sync ' + JSON.stringify(counts));
    return { counts };
  },

  verifyWebhook(req, creds) {
    const sig = req.headers && req.headers['x-shopify-hmac-sha256'];
    if (!sig || !creds || !creds.apiSecret) return false;
    const expect = crypto.createHmac('sha256', creds.apiSecret).update(rawOf(req)).digest('base64');
    return safeEqual(sig, expect);
  },

  async webhook(ctx, req) {
    const topic = req.headers['x-shopify-topic'] || '';
    const b = req.body || {};
    if (topic === 'orders/create') await provider.upsertOrder(ctx, b);
    else if (topic === 'checkouts/create') {
      let profileId;
      if (b.email) profileId = await ctx.upsertProfile({ externalIds: {}, email: b.email, phone: null, attrs: {}, consent: {} });
      await ctx.insertEvent({ profileId, type: 'checkout_started', at: b.created_at || new Date().toISOString(), source: 'shopify',
        props: { checkoutId: String(b.id), total: Number(b.total_price || 0), currency: b.currency, items: (b.line_items || []).length, url: b.abandoned_checkout_url || null } });
    } else if (topic === 'customers/create') await provider.upsertCustomer(ctx, b);
    else return { status: 200, body: { ok: true, ignored: topic } };
    return { status: 200, body: { ok: true } };
  },
};
module.exports = provider;
