'use strict';
const crypto = require('node:crypto');
const { http, safeEqual } = require('./_util');

const STOP = ['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT'];
const START = ['START', 'UNSTOP', 'YES'];
const auth = (c) => 'Basic ' + Buffer.from(c.accountSid + ':' + c.authToken).toString('base64');
const twiml = (m) => '<?xml version="1.0" encoding="UTF-8"?><Response>' + (m ? '<Message>' + m.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</Message>' : '') + '</Response>';

const provider = {
  id: 'twilio',
  name: 'Twilio SMS',
  fetchImpl: null,
  channels: ['sms'],
  fields: [
    { key: 'accountSid', label: 'Account SID', secret: false, help: 'Starts with AC' },
    { key: 'authToken', label: 'Auth token', secret: true, help: 'Test credentials work' },
    { key: 'fromNumber', label: 'From number', secret: false, help: 'E.164, like +15551234567 (or use a messaging service)' },
    { key: 'messagingServiceSid', label: 'Messaging service SID', secret: false, help: 'Optional, instead of a from number' },
  ],
  async verify(creds, config) {
    if (!creds.accountSid || !creds.authToken) return { ok: false, error: 'Account SID and auth token are required' };
    let r;
    try { r = await http(provider, 'https://api.twilio.com/2010-04-01/Accounts/' + encodeURIComponent(creds.accountSid) + '.json', { headers: { Authorization: auth(creds) } }); }
    catch (e) { return { ok: false, error: 'Could not reach Twilio: ' + e.message }; }
    if (r.status === 401) return { ok: false, error: 'Twilio rejected the SID or token' };
    if (!r.ok || !r.json) return { ok: false, error: 'Twilio returned ' + r.status };
    if (!creds.fromNumber && !creds.messagingServiceSid) return { ok: false, error: 'Add a from number or messaging service SID' };
    return { ok: true, hint: (r.json.friendly_name || 'Twilio') + ' (' + String(creds.accountSid).slice(0, 4) + '…' + String(creds.accountSid).slice(-4) + ', ' + (r.json.type || 'account') + ')', config: Object.assign({}, config, { accountType: r.json.type }) };
  },
  async sync() { return { counts: {} }; },
  async send(ctx, creds, config, m) { return provider.sendTest(ctx, creds, config, Object.assign({}, m, { statusCallback: config && config.publicUrl })); },
  async sendTest(ctx, creds, config, { to, body, statusCallback }) {
    const p = new URLSearchParams({ To: to, Body: body || 'Test message from Marketing Cloud' });
    if (statusCallback) p.set('StatusCallback', statusCallback);
    if (creds.messagingServiceSid) p.set('MessagingServiceSid', creds.messagingServiceSid); else p.set('From', creds.fromNumber);
    let r;
    try {
      r = await http(provider, 'https://api.twilio.com/2010-04-01/Accounts/' + encodeURIComponent(creds.accountSid) + '/Messages.json', {
        method: 'POST', headers: { Authorization: auth(creds), 'Content-Type': 'application/x-www-form-urlencoded' }, body: p.toString() });
    } catch (e) { return { ok: false, error: e.message }; }
    if (!r.ok) return { ok: false, error: (r.json && r.json.message) || 'Twilio returned ' + r.status };
    return { ok: true, providerId: r.json.sid };
  },
  signature(url, params, token) {
    const data = Object.keys(params || {}).sort().reduce((s, k) => s + k + params[k], url);
    return crypto.createHmac('sha1', token).update(data).digest('base64');
  },
  verifyWebhook(req, creds, config) {
    const sig = req.headers && req.headers['x-twilio-signature'];
    const url = config && config.publicUrl;
    if (!sig || !url || !creds || !creds.authToken) return false;
    return safeEqual(sig, provider.signature(url, req.body || {}, creds.authToken));
  },
  async webhook(ctx, req) {
    const b = req.body || {};
    if (b.MessageSid && b.MessageStatus && b.Body === undefined) { // delivery status callback, not an inbound message
      const st = { delivered: 'delivered', sent: 'sent', undelivered: 'failed', failed: 'failed' }[b.MessageStatus];
      if (st && ctx.recordSendStatus) await ctx.recordSendStatus({ providerId: b.MessageSid, status: st });
      return { status: 200, body: twiml(''), headers: { 'content-type': 'text/xml' } };
    }
    const from = b.From, text = String(b.Body || '').trim().toUpperCase();
    const xml = { 'content-type': 'text/xml' };
    if (!from) return { status: 200, body: twiml(''), headers: xml };
    const profileId = await ctx.upsertProfile({ externalIds: {}, email: null, phone: from, attrs: {}, consent: {} });
    if (STOP.includes(text)) {
      await ctx.suppress({ channel: 'sms', address: from, reason: 'stop_keyword' });
      await ctx.logConsent({ profileId, address: from, channel: 'sms', status: 'unsubscribed', source: 'twilio', proof: { keyword: text, messageSid: b.MessageSid } });
      return { status: 200, body: twiml(''), headers: xml }; // Twilio sends its own opt-out confirmation
    }
    if (START.includes(text)) {
      await ctx.logConsent({ profileId, address: from, channel: 'sms', status: 'subscribed', source: 'twilio', proof: { keyword: text, messageSid: b.MessageSid } });
      return { status: 200, body: twiml('You are subscribed again. Reply STOP to opt out.'), headers: xml };
    }
    if (text === 'HELP') return { status: 200, body: twiml('Reply STOP to unsubscribe. Msg and data rates may apply.'), headers: xml };
    return { status: 200, body: twiml(''), headers: xml };
  },
};
module.exports = provider;
