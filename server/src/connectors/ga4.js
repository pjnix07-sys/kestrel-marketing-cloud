'use strict';
const crypto = require('node:crypto');
const { http, b64url } = require('./_util');

const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

function parseKey(creds) {
  const sa = typeof creds.serviceAccountJson === 'string' ? JSON.parse(creds.serviceAccountJson) : creds.serviceAccountJson;
  if (!sa || !sa.client_email || !sa.private_key) throw new Error('Service account JSON needs client_email and private_key');
  return sa;
}
function buildJwt(sa, now) {
  const iat = Math.floor((now || Date.now()) / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: sa.token_uri || TOKEN_URL, iat, exp: iat + 3600 }));
  const sig = crypto.createSign('RSA-SHA256').update(head + '.' + claim).sign(sa.private_key);
  return head + '.' + claim + '.' + b64url(sig);
}

const provider = {
  id: 'ga4',
  name: 'Google Analytics 4',
  fetchImpl: null,
  buildJwt,
  fields: [
    { key: 'propertyId', label: 'Property ID', secret: false, help: 'Numeric id from GA4 Admin, Property details' },
    { key: 'serviceAccountJson', label: 'Service account JSON', secret: true, help: 'Paste the key file; add its email as a Viewer on the property' },
  ],
  async token(creds) {
    const sa = parseKey(creds);
    const body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: buildJwt(sa) });
    const r = await http(provider, sa.token_uri || TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() });
    if (!r.ok || !r.json || !r.json.access_token) throw new Error('Google rejected the service account' + (r.json && r.json.error_description ? ': ' + r.json.error_description : ''));
    return r.json.access_token;
  },
  async report(creds, token, days) {
    const pid = String(creds.propertyId).replace(/^properties\//, '');
    const r = await http(provider, 'https://analyticsdata.googleapis.com/v1beta/properties/' + pid + ':runReport', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ dateRanges: [{ startDate: days + 'daysAgo', endDate: 'today' }], dimensions: [{ name: 'date' }, { name: 'sessionSourceMedium' }],
        metrics: [{ name: 'sessions' }, { name: 'conversions' }, { name: 'totalRevenue' }], limit: 10000 }) });
    if (!r.ok) throw new Error((r.json && r.json.error && r.json.error.message) || 'GA4 returned ' + r.status);
    return r.json || {};
  },
  async verify(creds, config) {
    if (!creds.propertyId || !creds.serviceAccountJson) return { ok: false, error: 'Property ID and service account JSON are required' };
    try {
      const sa = parseKey(creds);
      const rep = await provider.report(creds, await provider.token(creds), 1);
      return { ok: true, hint: 'Property ' + creds.propertyId + ' via ' + sa.client_email, config: Object.assign({}, config, { rowsSeen: (rep.rows || []).length }) };
    } catch (e) { return { ok: false, error: e.message }; }
  },
  async sync(ctx, creds) {
    const rep = await provider.report(creds, await provider.token(creds), 60);
    let n = 0;
    for (const row of rep.rows || []) {
      const [d, sm] = row.dimensionValues.map((x) => x.value);
      const [sessions, conversions, revenue] = row.metricValues.map((x) => Number(x.value));
      const at = d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8) + 'T00:00:00Z';
      const [source, medium] = sm.split(' / ');
      await ctx.insertEvent({ type: 'ga4_daily', at, source: 'ga4', props: { date: at.slice(0, 10), sourceMedium: sm, source, medium, sessions, conversions, revenue } });
      n++;
    }
    ctx.log('ga4 sync rows ' + n);
    return { counts: { rows: n } };
  },
  async webhook() { return { status: 404, body: { error: 'no webhooks' } }; },
  verifyWebhook() { return false; },
};
module.exports = provider;
