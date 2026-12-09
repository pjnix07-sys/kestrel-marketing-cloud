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
  // Go-live for text messages: what kind of sender this is and whether US carriers will deliver from it, read from Twilio. Nothing is sent.
  // kind: tollfree | longcode (10DLC) | shortcode | service | unknown. registration.status: approved | pending | rejected | not_registered | unknown.
  async senderStatus(creds, config) {
    const base = 'https://api.twilio.com/2010-04-01/Accounts/' + encodeURIComponent(creds.accountSid);
    const out = { sender: { kind: 'unknown', number: creds.fromNumber || null, service: creds.messagingServiceSid || null }, registration: { status: 'unknown', detail: '' },
      inbound: { url: (config && config.publicUrl) || null, wired: null }, stopHelp: { handled: true, keywords: STOP.slice(), help: true, wired: null } };
    const get = async (url) => { try { const r = await http(provider, url, { headers: { Authorization: auth(creds) } }); return r.ok ? r.json : null; } catch (e) { return null; } };
    const wired = (u) => (out.inbound.url ? String(u || '').replace(/\/$/, '') === String(out.inbound.url).replace(/\/$/, '') : null);
    if (creds.messagingServiceSid) {
      out.sender.kind = 'service';
      const svc = await get('https://messaging.twilio.com/v1/Services/' + encodeURIComponent(creds.messagingServiceSid));
      if (svc) { out.inbound.wired = wired(svc.inbound_request_url); out.stopHelp.wired = out.inbound.wired; }
      const comp = await get('https://messaging.twilio.com/v1/Services/' + encodeURIComponent(creds.messagingServiceSid) + '/Compliance/Usa2p');
      const row = comp && (Array.isArray(comp.compliance) ? comp.compliance[0] : (comp.campaign_status ? comp : null));
      if (row) {
        const st = String(row.campaign_status || '').toUpperCase();
        out.registration = st === 'VERIFIED' ? { status: 'approved', detail: 'The 10DLC campaign is approved.' }
          : st === 'FAILED' ? { status: 'rejected', detail: row.failure_reason || (row.errors && row.errors[0] && row.errors[0].description) || 'The 10DLC campaign was not approved.' }
          : st ? { status: 'pending', detail: 'The 10DLC campaign is ' + (st === 'IN_PROGRESS' ? 'being reviewed' : 'waiting to be reviewed') + '.' }
          : { status: 'unknown', detail: '' };
      } else if (comp) out.registration = { status: 'not_registered', detail: 'No 10DLC campaign is attached to this messaging service.' };
      return out;
    }
    const num = String(creds.fromNumber || '').replace(/[^\d+]/g, '');
    if (/^\+1(800|833|844|855|866|877|888)\d{7}$/.test(num)) out.sender.kind = 'tollfree';
    else if (/^\+1\d{10}$/.test(num)) out.sender.kind = 'longcode';
    else if (/^\d{5,6}$/.test(num)) out.sender.kind = 'shortcode';
    const list = num ? await get(base + '/IncomingPhoneNumbers.json?PhoneNumber=' + encodeURIComponent(num)) : null;
    const pn = list && Array.isArray(list.incoming_phone_numbers) ? list.incoming_phone_numbers[0] : null;
    if (list && !pn) out.registration = { status: 'unknown', detail: 'This number is not on your Twilio account.' };
    if (pn) { out.inbound.wired = wired(pn.sms_url); out.stopHelp.wired = out.inbound.wired; }
    if (out.sender.kind === 'tollfree' && pn) {
      const v = await get('https://messaging.twilio.com/v1/Tollfree/Verifications?TollfreePhoneNumberSid=' + encodeURIComponent(pn.sid));
      const row = v && Array.isArray(v.verifications) ? v.verifications[0] : null;
      if (v && !row) out.registration = { status: 'not_registered', detail: 'No toll-free verification has been submitted for this number.' };
      else if (row) {
        const st = String(row.status || '').toUpperCase();
        out.registration = st === 'TWILIO_APPROVED' ? { status: 'approved', detail: 'Toll-free verification is approved.' }
          : st === 'TWILIO_REJECTED' ? { status: 'rejected', detail: row.rejection_reason || 'Toll-free verification was rejected.' }
          : { status: 'pending', detail: 'Toll-free verification is ' + (st === 'IN_REVIEW' ? 'being reviewed' : 'waiting to be reviewed') + '.' };
      }
    } else if (out.sender.kind === 'longcode') out.registration = { status: 'unknown', detail: 'A local number needs a 10DLC campaign, which Twilio attaches through a messaging service. Add one to see its status here.' };
    else if (out.sender.kind === 'shortcode') out.registration = { status: 'unknown', detail: 'A short code is approved by carriers through Twilio. Its status is not shown here.' };
    return out;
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
