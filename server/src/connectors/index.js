'use strict';
// Registry: each provider file in this folder exports { id, name, fields, verify, sync, webhook, verifyWebhook, sendTest?, domains? }.
const fs = require('fs'), path = require('path');
const demo = {
  id: 'demo', name: 'Demo (tests)', channels: ['email', 'sms'], sent: [], _n: 0,
  fields: [{ key: 'api_key', label: 'API key', secret: true, help: 'Any value; "bad" fails verification.' }],
  async verify(creds, config) {
    if (!creds || !creds.api_key || creds.api_key === 'bad') return { ok: false, error: 'Invalid key' };
    return { ok: true, hint: '…' + String(creds.api_key).slice(-4), config: Object.assign({}, config, { verified: true }) };
  },
  async sync(ctx, creds) {
    const id = await ctx.upsertProfile({ externalIds: { demo: 'd1' }, email: 'demo@example.com', attrs: { first_name: 'Demo', tier: 'gold' }, consent: { email: 'subscribed' } });
    await ctx.insertOrder({ profileId: id, total: 42.5, externalId: 'demo-o1', source: 'demo', items: [{ sku: 'A', qty: 1 }] });
    await ctx.insertEvent({ profileId: id, type: 'demo_synced', props: { plan: 'pro' }, source: 'demo' });
    return { counts: { profiles: 1, orders: 1, events: 1 } };
  },
  verifyWebhook(req) { return req.headers['x-demo-sig'] === 'ok'; },
  async webhook(ctx, req) {
    const b = req.body || {};
    if (b.unsubscribe) { await ctx.suppress({ channel: 'email', address: b.unsubscribe, reason: 'demo-unsubscribe' }); await ctx.logConsent({ address: b.unsubscribe, channel: 'email', status: 'unsubscribed', source: 'demo-webhook', proof: {} }); }
    return { status: 200, body: { ok: true } };
  },
  async sendTest(ctx, creds, config, m) { demo.sent.push(m); if (m && m.to && /fail/.test(m.to)) return { ok: false, error: 'Demo send failed' }; return { ok: true, providerId: 'demo-' + (++demo._n) }; },
  async send(ctx, creds, config, m) { return demo.sendTest(ctx, creds, config, m); }
};
const providers = { demo };
for (const f of fs.readdirSync(__dirname)) {
  if (f === 'index.js' || !f.endsWith('.js')) continue;
  try { const p = require(path.join(__dirname, f)); if (p && p.id) providers[p.id] = p; } catch (e) { console.error('connector load failed', f, e.message); }
}
module.exports = { get: id => providers[id], all: () => Object.values(providers), register: p => { providers[p.id] = p; } };
