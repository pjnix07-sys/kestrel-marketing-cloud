'use strict';
const crypto = require('node:crypto');
const { http, rawOf } = require('./_util');

const H = (c) => ({ Authorization: 'Bearer ' + c.apiKey, 'Content-Type': 'application/json' });

// Event Webhook: ECDSA (SHA256) over timestamp + rawBody; publicKey is base64 DER SPKI (as shown in SendGrid).
function verifyEcdsa(req, publicKey) {
  const h = req.headers || {};
  const sig = h['x-twilio-email-event-webhook-signature'], ts = h['x-twilio-email-event-webhook-timestamp'];
  if (!sig || !ts || !publicKey) return false;
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(String(publicKey).replace(/-----[^-]+-----|\s/g, ''), 'base64'), format: 'der', type: 'spki' });
    const v = crypto.createVerify('SHA256');
    v.update(Buffer.concat([Buffer.from(ts), rawOf(req)]));
    return v.verify(key, Buffer.from(sig, 'base64'));
  } catch (e) { return false; }
}

const provider = {
  id: 'sendgrid',
  name: 'SendGrid (email)',
  fetchImpl: null,
  channels: ['email'],
  verifyEcdsa,
  fields: [
    { key: 'apiKey', label: 'API key', secret: true, help: 'Needs Mail Send and Sender Authentication read access' },
    { key: 'fromAddress', label: 'From address', secret: false, help: 'A verified sender or an address on an authenticated domain' },
    { key: 'webhookPublicKey', label: 'Event webhook public key', secret: false, help: 'From Settings, Mail Settings, Event Webhook, Signature Verification' },
  ],
  async verify(creds, config) {
    if (!creds.apiKey) return { ok: false, error: 'API key is required' };
    let r;
    try { r = await http(provider, 'https://api.sendgrid.com/v3/whitelabel/domains', { headers: H(creds) }); }
    catch (e) { return { ok: false, error: 'Could not reach SendGrid: ' + e.message }; }
    if (r.status === 401 || r.status === 403) return { ok: false, error: 'SendGrid rejected the API key' };
    if (!r.ok) return { ok: false, error: 'SendGrid returned ' + r.status };
    const n = Array.isArray(r.json) ? r.json.length : 0;
    return { ok: true, hint: n + ' authenticated domain' + (n === 1 ? '' : 's'), config: Object.assign({}, config, { domainCount: n }) };
  },
  async domains(creds) {
    const r = await http(provider, 'https://api.sendgrid.com/v3/whitelabel/domains', { headers: H(creds) });
    if (!r.ok) throw new Error('SendGrid returned ' + r.status);
    return (r.json || []).map((d) => {
      const recs = d.dns ? Object.keys(d.dns).map((k) => ({ record: k, type: String(d.dns[k].type || '').toUpperCase(), name: d.dns[k].host, value: d.dns[k].data, status: d.dns[k].valid ? 'verified' : 'pending' })) : [];
      return { id: String(d.id), name: d.domain, status: d.valid ? 'verified' : 'pending', verified: !!d.valid, records: recs };
    });
  },
  // Asks SendGrid to validate the domain's DNS records again.
  async verifyDomain(creds, id) {
    const r = await http(provider, 'https://api.sendgrid.com/v3/whitelabel/domains/' + encodeURIComponent(id) + '/validate', { method: 'POST', headers: H(creds), body: '{}' });
    return { ok: r.ok };
  },
  async sync() { return { counts: {} }; },
  async send(ctx, creds, config, m) { return provider.sendTest(ctx, creds, config, m); },
  async sendTest(ctx, creds, config, { to, subject, body, html, headers }) {
    if (!creds.fromAddress) return { ok: false, error: 'Add a from address first' };
    let r;
    try {
      r = await http(provider, 'https://api.sendgrid.com/v3/mail/send', { method: 'POST', headers: H(creds), body: JSON.stringify({
        personalizations: [{ to: [{ email: to }] }], from: { email: creds.fromAddress }, subject: subject || 'Test email from Marketing Cloud', ...(headers ? { headers } : {}),
        content: [{ type: 'text/plain', value: body || 'This is a test email.' }].concat(html ? [{ type: 'text/html', value: html }] : []) }) });
    } catch (e) { return { ok: false, error: e.message }; }
    if (r.status !== 202 && !r.ok) return { ok: false, error: (r.json && r.json.errors && r.json.errors[0] && r.json.errors[0].message) || 'SendGrid returned ' + r.status };
    return { ok: true, providerId: (r.headers && r.headers.get && r.headers.get('x-message-id')) || null };
  },
  verifyWebhook(req, creds) { return verifyEcdsa(req, creds && creds.webhookPublicKey); },
  async webhook(ctx, req) {
    const events = Array.isArray(req.body) ? req.body : [];
    for (const e of events) {
      const st = { delivered: 'delivered', bounce: 'bounced', spamreport: 'complained', open: 'opened', click: 'clicked', dropped: 'failed' }[e.event];
      if (st && e.sg_message_id && ctx.recordSendStatus) await ctx.recordSendStatus({ providerId: e.sg_message_id, status: st });
      if (!e.email) continue;
      if (e.event === 'bounce' || e.event === 'dropped' && /bounce|invalid/i.test(e.reason || '') || e.event === 'spamreport') {
        await ctx.suppress({ channel: 'email', address: e.email, reason: e.event === 'spamreport' ? 'complaint' : 'bounce' });
        await ctx.logConsent({ address: e.email, channel: 'email', status: 'unsubscribed', source: 'sendgrid', proof: { event: e.event, sgEventId: e.sg_event_id } });
      }
    }
    return { status: 200, body: { ok: true } };
  },
};
module.exports = provider;
