'use strict';
// Go-live readiness for sending: POST /api/sending/domains/check asks each connected email provider to look at the sending
// domain's DNS records again, lists the domains with their SPF and DKIM records (as the provider reports them), and looks up
// the domain's DMARC record in DNS (providers do not report DMARC). Nothing is sent. The DNS lookup is replaceable for tests.
const dns = require('node:dns');

const DOMAIN_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

// 'v=DMARC1; p=none; rua=...' -> { policy, rua } or null when the text is not a DMARC record.
function parseDmarc(txt) {
  const t = String(txt || '').trim();
  if (!/^v=DMARC1\s*(;|$)/i.test(t)) return null;
  const tags = {};
  t.split(';').forEach((kv) => { const i = kv.indexOf('='); if (i > 0) tags[kv.slice(0, i).trim().toLowerCase()] = kv.slice(i + 1).trim(); });
  return { policy: (tags.p || '').toLowerCase(), rua: tags.rua || null };
}

// The record we suggest: monitor first (p=none), reports to the sending domain's own dmarc mailbox.
function suggestDmarc(domain) {
  return { record: 'DMARC', type: 'TXT', name: '_dmarc', host: '_dmarc.' + domain, value: 'v=DMARC1; p=none; rua=mailto:dmarc@' + domain + '; fo=1' };
}

async function dmarcFor(domain, resolveTxt) {
  const name = String(domain || '').toLowerCase().trim();
  if (!DOMAIN_RE.test(name)) return { domain: name, status: 'unknown', found: null, suggested: null, error: 'Not a domain name' };
  let rows = [];
  try { rows = await resolveTxt('_dmarc.' + name); }
  catch (e) {
    if (!/ENOTFOUND|ENODATA|NXDOMAIN/i.test((e && (e.code || e.message)) || '')) return { domain: name, status: 'unknown', found: null, suggested: suggestDmarc(name), error: 'Could not look up DNS just now' };
    rows = [];
  }
  const found = rows.map((r) => (Array.isArray(r) ? r.join('') : String(r))).map((t) => ({ t, p: parseDmarc(t) })).find((x) => x.p);
  if (!found) return { domain: name, status: 'missing', found: null, suggested: suggestDmarc(name) };
  return { domain: name, status: 'verified', found: found.t, policy: found.p.policy || 'none', suggested: null };
}

function mount(api, { pool, connectors, credsOf, err, A, needKey, shortErr, resolveTxt }) {
  const resolve = resolveTxt || ((n) => dns.promises.resolveTxt(n));
  api.post('/api/sending/domains/check', async (req) => {
    needKey();
    const conns = (await pool.query("SELECT * FROM connections WHERE workspace_id=$1 AND status='connected'", [req.ws])).rows;
    const providers = [], names = new Set();
    for (const c of conns) {
      const p = connectors.get(c.provider); if (!p || !p.domains) continue;
      const creds = credsOf(c), cfg = c.config || {};
      try {
        let list = await p.domains(creds, cfg);
        if (p.verifyDomain) {   // ask the provider to look again at what is not verified yet, then read it back
          let asked = 0;
          for (const d of list) if (!d.verified && asked++ < 5) { try { await p.verifyDomain(creds, d.id); } catch (e) { /* the read-back below says what it says */ } }
          if (asked) list = await p.domains(creds, cfg);
        }
        list.forEach((d) => d.name && names.add(String(d.name).toLowerCase()));
        providers.push({ provider: c.provider, domains: list });
      } catch (e) { providers.push({ provider: c.provider, domains: [], error: shortErr(e) }); }
    }
    const dmarc = [];
    for (const n of [...names].slice(0, 10)) dmarc.push(await dmarcFor(n, resolve));
    await A(req, 'send.domains.check', null, `Checked sending domains: ${[...names].join(', ') || 'none'}`);
    return { providers, dmarc };
  });
  // Text messages: which sender is connected, what kind of number it is, and whether carriers have approved it. Read from the provider; nothing is sent.
  api.post('/api/sending/sms/check', async (req) => {
    needKey();
    const conns = (await pool.query("SELECT * FROM connections WHERE workspace_id=$1 AND status='connected'", [req.ws])).rows;
    const out = [];
    for (const c of conns) {
      const p = connectors.get(c.provider); if (!p || !p.senderStatus) continue;
      try { out.push({ provider: c.provider, ...(await p.senderStatus(credsOf(c), c.config || {})) }); }
      catch (e) { out.push({ provider: c.provider, error: shortErr(e) }); }
    }
    await A(req, 'send.sms.check', null, `Checked text message senders: ${out.map((x) => x.provider).join(', ') || 'none'}`);
    return { senders: out };
  });
}

module.exports = { mount, parseDmarc, suggestDmarc, dmarcFor };
