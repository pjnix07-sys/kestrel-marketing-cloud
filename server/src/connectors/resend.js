'use strict';
const crypto = require('node:crypto');
const { http, safeEqual, rawOf } = require('./_util');

const H = (c) => ({ Authorization: 'Bearer ' + c.apiKey, 'Content-Type': 'application/json' });

// Svix: signed content "id.timestamp.body", key = base64(secret without whsec_), header "v1,sig v1,sig".
function verifySvix(req, secret, toleranceSec) {
  const h = req.headers || {};
  const id = h['svix-id'], ts = h['svix-timestamp'], sigs = h['svix-signature'];
  if (!id || !ts || !sigs || !secret) return false;
  const tol = toleranceSec == null ? 300 : toleranceSec;
  if (tol && Math.abs(Date.now() / 1000 - Number(ts)) > tol) return false;
  const key = Buffer.from(String(secret).replace(/^whsec_/, ''), 'base64');
  const expect = crypto.createHmac('sha256', key).update(id + '.' + ts + '.' + rawOf(req).toString('utf8')).digest('base64');
  return String(sigs).split(' ').some((p) => { const [v, s] = p.split(','); return v === 'v1' && s && safeEqual(s, expect); });
}

const provider = {
  id: 'resend',
  name: 'Resend (email)',
  fetchImpl: null,
  channels: ['email'],
  verifySvix,
  fields: [
    { key: 'apiKey', label: 'API key', secret: true, help: 'From resend.com/api-keys (full access to list domains)' },
    { key: 'fromAddress', label: 'From address', secret: false, help: 'An address on a verified domain, like hello@yourbrand.com' },
    { key: 'webhookSecret', label: 'Webhook signing secret', secret: true, help: 'Starts with whsec_, from the Resend webhook page' },
  ],
  async verify(creds, config) {
    if (!creds.apiKey) return { ok: false, error: 'API key is required' };
    let r;
    try { r = await http(provider, 'https://api.resend.com/domains', { headers: H(creds) }); }
    catch (e) { return { ok: false, error: 'Could not reach Resend: ' + e.message }; }
    if (r.status === 401 || r.status === 403) return { ok: false, error: 'Resend rejected the API key' };
    if (!r.ok) return { ok: false, error: 'Resend returned ' + r.status };
    const list = (r.json && r.json.data) || [];
    return { ok: true, hint: list.length + ' domain' + (list.length === 1 ? '' : 's') + ', key ' + String(creds.apiKey).slice(0, 5) + '…', config: Object.assign({}, config, { domainCount: list.length }) };
  },
  async domains(creds) {
    const r = await http(provider, 'https://api.resend.com/domains', { headers: H(creds) });
    if (!r.ok) throw new Error('Resend returned ' + r.status);
    const out = [];
    for (const d of (r.json && r.json.data) || []) {
      const det = await http(provider, 'https://api.resend.com/domains/' + d.id, { headers: H(creds) });
      const j = (det.ok && det.json) || d;
      out.push({ id: d.id, name: d.name, status: j.status, verified: j.status === 'verified',
        records: (j.records || []).map((x) => ({ record: x.record, type: x.type, name: x.name, value: x.value, status: x.status })) });
    }
    return out;
  },
  // Asks Resend to look at the DNS records again (a domain that is already verified is left alone).
  async verifyDomain(creds, id) {
    const r = await http(provider, 'https://api.resend.com/domains/' + encodeURIComponent(id) + '/verify', { method: 'POST', headers: H(creds), body: '{}' });
    return { ok: r.ok };
  },
  async sync() { return { counts: {} }; },
  async send(ctx, creds, config, m) { return provider.sendTest(ctx, creds, config, m); },
  async sendTest(ctx, creds, config, { to, subject, body, html, headers }) {
    if (!creds.fromAddress) return { ok: false, error: 'Add a from address first' };
    let r;
    try {
      r = await http(provider, 'https://api.resend.com/emails', { method: 'POST', headers: H(creds),
        body: JSON.stringify({ from: creds.fromAddress, to: [to], subject: subject || 'Test email from Marketing Cloud', text: body || 'This is a test email.', ...(html ? { html } : {}), ...(headers ? { headers } : {}) }) });
    } catch (e) { return { ok: false, error: e.message }; }
    if (!r.ok) return { ok: false, error: (r.json && r.json.message) || 'Resend returned ' + r.status };
    return { ok: true, providerId: r.json.id };
  },
  verifyWebhook(req, creds) { return verifySvix(req, creds && creds.webhookSecret); },
  async webhook(ctx, req) {
    const e = req.body || {};
    const st = { 'email.sent': 'sent', 'email.delivered': 'delivered', 'email.bounced': 'bounced', 'email.complained': 'complained', 'email.opened': 'opened', 'email.clicked': 'clicked' }[e.type];
    if (st && e.data && e.data.email_id && ctx.recordSendStatus) await ctx.recordSendStatus({ providerId: e.data.email_id, status: st });
    const to = e.data && (Array.isArray(e.data.to) ? e.data.to[0] : e.data.to);
    if (!to) return { status: 200, body: { ok: true } };
    if (e.type === 'email.bounced' || e.type === 'email.complained') {
      const reason = e.type === 'email.bounced' ? 'bounce' : 'complaint';
      await ctx.suppress({ channel: 'email', address: to, reason });
      await ctx.logConsent({ address: to, channel: 'email', status: 'unsubscribed', source: 'resend', proof: { event: e.type, emailId: e.data.email_id } });
    }
    return { status: 200, body: { ok: true } };
  },
};
module.exports = provider;
