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
  /* P8-D connector contract v2: streams (what can be read), cursor and primary key per stream, modes, rate limit, discover, read(stream, state) */
  rateLimit: { perSecond: 10 },
  streams: [{ name: 'items', target: 'items', primaryKey: 'id', cursor: 'updated_at', modes: ['full', 'incremental'], defaultMapping: [{ from: 'id', to: 'items.id' }, { from: 'name', to: 'items.name' }, { from: 'email', to: 'items.email', transform: 'email' }] }],
  _rows: [], _limited: 0,
  async discover() { return { streams: demo.streams, fields: { items: ['id', 'name', 'email', 'updated_at'] } }; },
  // rows are ordered by updated_at; the state is the last cursor value read. { rows, nextState, done }
  async read({ stream, state, limit }) {
    if (demo._limited > 0) { demo._limited--; const e = new Error('Demo rate limit'); e.status = 429; e.retryAfter = 30; throw e; }
    const after = (state && state.after) || 0, rows = demo._rows.filter(r => r.updated_at > after).sort((a, b) => a.updated_at - b.updated_at).slice(0, limit || 1000);
    return { rows, nextState: rows.length ? { after: rows[rows.length - 1].updated_at } : (state || {}), done: rows.length < (limit || 1000) };
  },
  async sendTest(ctx, creds, config, m) { demo.sent.push(m); if (m && m.to && /fail/.test(m.to)) return { ok: false, error: 'Demo send failed' }; return { ok: true, providerId: 'demo-' + (++demo._n) }; },
  async send(ctx, creds, config, m) { return demo.sendTest(ctx, creds, config, m); }
};
const providers = { demo };
for (const f of fs.readdirSync(__dirname)) {
  if (f === 'index.js' || !f.endsWith('.js')) continue;
  try { const p = require(path.join(__dirname, f)); if (p && p.id) providers[p.id] = p; } catch (e) { console.error('connector load failed', f, e.message); }
}
// Shared contract check: every provider declares fields, verify and sync; a v2 provider also declares streams with a primary key, a cursor and modes, discover and read.
function conformance(p) {
  const bad = [];
  if (!p || !p.id || !p.name || !Array.isArray(p.fields)) bad.push('id, name and fields');
  if (typeof p.verify !== 'function') bad.push('verify');
  if (typeof p.sync !== 'function' && typeof p.read !== 'function') bad.push('sync or read');
  if (p.streams) {
    if (typeof p.discover !== 'function') bad.push('discover');
    for (const s of p.streams) { if (!s.name || !s.primaryKey || !s.cursor || !Array.isArray(s.modes) || !s.modes.length) bad.push('stream ' + (s.name || '?') + ' needs name, primaryKey, cursor, modes'); }
    if (p.streams.some(s => (s.modes || []).length) && typeof p.read !== 'function') bad.push('read');
  }
  return bad;
}
module.exports = { conformance, get: id => providers[id], all: () => Object.values(providers), register: p => { providers[p.id] = p; } };
