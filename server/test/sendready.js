'use strict';
// Go-live readiness: POST /api/sending/domains/check (re-verify with the provider, read SPF/DKIM back, look up DMARC in DNS). No network:
// the provider is the demo connector with fake domains, DNS is a fake resolver.
module.exports = async function sendReadyTests({ t, pool, assert }) {
  const crypto = require('crypto'), C = require('../src/crypto');
  const { buildApp } = require('../src/app'), connectors = require('../src/connectors'), SR = require('../src/sendready');
  const dnsTable = {};
  const resolveTxt = async (name) => { if (name in dnsTable) return dnsTable[name]; const e = new Error('queryTxt ENOTFOUND ' + name); e.code = 'ENOTFOUND'; throw e; };
  const app = await buildApp({ pool, secretKey: process.env.SECRET_KEY, resolveTxt });
  const ws = crypto.randomUUID(), tok = C.newToken();
  await pool.query('INSERT INTO workspaces(id,name) VALUES($1,$2)', [ws, 'Ready']);
  await pool.query('INSERT INTO tokens(workspace_id,hash,role) VALUES($1,$2,$3)', [ws, C.sha256(tok), 'owner']);
  const call = async (method, url, body, token) => {
    const r = await app.inject({ method, url, payload: body, headers: { authorization: 'Bearer ' + (token || tok) } });
    let j; try { j = r.json(); } catch (e) { j = null; } return { status: r.statusCode, json: j };
  };
  const demo = connectors.get('demo'), keep = { domains: demo.domains, verifyDomain: demo.verifyDomain };
  let verified = false; const asked = [];
  demo.domains = async () => [{ id: 'd1', name: 'Mail.Fernway.example', status: verified ? 'verified' : 'pending', verified,
    records: [{ record: 'SPF', type: 'TXT', name: 'send', value: 'v=spf1 include:amazonses.com ~all', status: verified ? 'verified' : 'pending' },
      { record: 'DKIM', type: 'TXT', name: 'resend._domainkey', value: 'p=MIGfMA0', status: verified ? 'verified' : 'pending' }] }];
  demo.verifyDomain = async (creds, id) => { asked.push(id); verified = true; return { ok: true }; };
  try {
    await t('sendready: parses DMARC records and suggests a monitoring record', async () => {
      assert.deepEqual(SR.parseDmarc('v=DMARC1; p=quarantine; rua=mailto:a@b.co'), { policy: 'quarantine', rua: 'mailto:a@b.co' });
      assert.equal(SR.parseDmarc('v=spf1 -all'), null);
      const s = SR.suggestDmarc('x.co'); assert.equal(s.host, '_dmarc.x.co'); assert.match(s.value, /^v=DMARC1; p=none; rua=mailto:dmarc@x\.co/);
    });
    await t('sendready: no sender connected gives nothing to check', async () => {
      const r = await call('POST', '/api/sending/domains/check', {});
      assert.equal(r.status, 200); assert.deepEqual(r.json, { providers: [], dmarc: [] });
    });
    await t('sendready: asks the provider to verify again, reads SPF and DKIM back, and finds DMARC missing with the record to add', async () => {
      assert.equal((await call('POST', '/api/connections/demo', { credentials: { api_key: 'k-ready-1234' } })).json.status, 'connected');
      const r = await call('POST', '/api/sending/domains/check', {});
      assert.equal(r.status, 200, JSON.stringify(r.json));
      assert.deepEqual(asked, ['d1']);
      const d = r.json.providers[0].domains[0]; assert.equal(d.verified, true); assert.equal(d.records.length, 2);
      assert.equal(r.json.dmarc.length, 1); const m = r.json.dmarc[0];
      assert.equal(m.domain, 'mail.fernway.example'); assert.equal(m.status, 'missing'); assert.equal(m.suggested.host, '_dmarc.mail.fernway.example');
      assert.match(m.suggested.value, /v=DMARC1/);
    });
    await t('sendready: a published DMARC record is found; a lookup failure is "unknown", not "missing"', async () => {
      dnsTable['_dmarc.mail.fernway.example'] = [['v=DMARC1; p=reject; ', 'rua=mailto:r@fernway.example']];
      let r = await call('POST', '/api/sending/domains/check', {});
      assert.equal(r.json.dmarc[0].status, 'verified'); assert.equal(r.json.dmarc[0].policy, 'reject'); assert.equal(r.json.dmarc[0].suggested, null);
      const bad = await SR.dmarcFor('mail.fernway.example', async () => { const e = new Error('timeout'); e.code = 'ETIMEOUT'; throw e; });
      assert.equal(bad.status, 'unknown'); assert.ok(bad.suggested);
      assert.equal((await SR.dmarcFor('not a domain', resolveTxt)).status, 'unknown');
    });
    await t('sendready: an API error from the provider is reported for it, not thrown', async () => {
      demo.domains = async () => { throw new Error('boom'); };
      const r = await call('POST', '/api/sending/domains/check', {});
      assert.equal(r.status, 200); assert.match(r.json.providers[0].error, /boom/); assert.deepEqual(r.json.dmarc, []);
    });
    await t('sendready: viewers cannot ask for a check; the check is audited', async () => {
      const vt = (await call('POST', '/api/tokens', { label: 'v', role: 'viewer' })).json.token;
      assert.equal((await call('POST', '/api/sending/domains/check', {}, vt)).status, 403);
      const a = (await pool.query("SELECT summary FROM audit_log WHERE workspace_id=$1 AND action='send.domains.check'", [ws])).rows;
      assert.ok(a.length >= 1);
    });
    await t('sendready: text messages: number type, registration, and where STOP and HELP land, read from Twilio', async () => {
      const twilio = connectors.get('twilio'), keepF = twilio.fetchImpl, SID = 'AC' + 'a'.repeat(32), PN = 'PN' + 'b'.repeat(32);
      let tfv = [{ status: 'PENDING_REVIEW' }], smsUrl = null;
      twilio.fetchImpl = async (url) => {
        const j = (o, st) => ({ status: st || 200, text: async () => JSON.stringify(o), headers: { get: () => null } });
        if (/Accounts\/AC\w+\.json$/.test(url)) return j({ friendly_name: 'Acme', type: 'Full' });
        if (/IncomingPhoneNumbers\.json/.test(url)) return j({ incoming_phone_numbers: [{ sid: PN, phone_number: '+18885550100', sms_url: smsUrl }] });
        if (/Tollfree\/Verifications/.test(url)) return j({ verifications: tfv });
        throw new Error('Unrecorded call: ' + url);
      };
      try {
        const empty = await call('POST', '/api/sending/sms/check', {});
        assert.equal(empty.status, 200); assert.deepEqual(empty.json, { senders: [] });
        const c = await call('POST', '/api/connections/twilio', { credentials: { accountSid: SID, authToken: 'tok', fromNumber: '+18885550100' } });
        assert.equal(c.json.status, 'connected', JSON.stringify(c.json));
        let r = await call('POST', '/api/sending/sms/check', {});
        assert.equal(r.status, 200, JSON.stringify(r.json));
        const s = r.json.senders[0]; assert.equal(s.provider, 'twilio'); assert.equal(s.sender.kind, 'tollfree'); assert.equal(s.registration.status, 'pending'); assert.match(s.registration.detail, /waiting to be reviewed|being reviewed/);
        assert.equal(s.stopHelp.handled, true); assert.equal(s.stopHelp.wired, false);
        tfv = [{ status: 'TWILIO_APPROVED' }]; smsUrl = s.inbound.url;
        r = await call('POST', '/api/sending/sms/check', {}); assert.equal(r.json.senders[0].registration.status, 'approved'); assert.equal(r.json.senders[0].stopHelp.wired, true);
        tfv = [{ status: 'TWILIO_REJECTED', rejection_reason: 'Opt-in proof missing' }];
        r = await call('POST', '/api/sending/sms/check', {}); assert.equal(r.json.senders[0].registration.status, 'rejected'); assert.match(r.json.senders[0].registration.detail, /Opt-in proof/);
        tfv = [];
        r = await call('POST', '/api/sending/sms/check', {}); assert.equal(r.json.senders[0].registration.status, 'not_registered');
        const vt = (await call('POST', '/api/tokens', { label: 'v2', role: 'viewer' })).json.token;
        assert.equal((await call('POST', '/api/sending/sms/check', {}, vt)).status, 403);
        assert.ok((await pool.query("SELECT 1 FROM audit_log WHERE workspace_id=$1 AND action='send.sms.check'", [ws])).rows.length >= 1);
      } finally { twilio.fetchImpl = keepF; }
    });
  } finally { demo.domains = keep.domains; demo.verifyDomain = keep.verifyDomain; await app.close(); }
};
