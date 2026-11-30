'use strict';
// A JSON feed over HTTPS as a source (P9-E, M-8). One stream of records read from a public address: discover learns the fields, a key and a cursor,
// read pages by the cursor. Reads go through the SSRF-safe fetch (public https only, the resolved address is the one connected to, size and time capped).
// The address and the API key are credentials: stored encrypted, never returned, never logged.
const { fetchSafe } = require('../site');

const MAX_ROWS = 5000;
const get = (o, path) => String(path || '').split('.').filter(Boolean).reduce((a, k) => (a === null || a === undefined ? a : a[k]), o);
const num = (x) => (typeof x === 'number' ? x : /^-?\d+(\.\d+)?$/.test(String(x)) ? Number(x) : NaN);
const isDate = (x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(x);
const cmp = (a, b) => (num(a) === num(a) && num(b) === num(b) ? num(a) - num(b) : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);

function typeOf(vals) {
  const v = vals.filter(x => x !== null && x !== undefined && x !== '');
  if (!v.length) return 'text';
  if (v.every(x => typeof x === 'boolean')) return 'boolean';
  if (v.every(x => typeof x === 'number' || num(x) === num(x))) return 'number';
  if (v.every(isDate)) return 'datetime';
  if (v.some(x => typeof x === 'object')) return 'list';
  return 'text';
}

const provider = {
  id: 'http',
  name: 'JSON feed over HTTPS',
  fetchImpl: null,           // tests: replaces the network, never the address checks
  resolve: null, transport: null,
  fields: [
    { key: 'url', label: 'Feed address', secret: true, help: 'A public https:// address that returns JSON. Private and internal addresses are refused. It may carry a token, so it is stored encrypted.' },
    { key: 'auth_header', label: 'Header name for an API key (optional)', secret: false, help: 'For example X-Api-Key or Authorization.' },
    { key: 'auth_value', label: 'API key (optional)', secret: true, help: 'Sent only to that address, never shown again.' },
    { key: 'records_path', label: 'Where the list is in the answer (optional)', secret: false, help: 'For example data.items. Leave empty when the answer is the list.' },
    { key: 'primary_key', label: 'Field that identifies a record', secret: false, help: 'Discover suggests one.' },
    { key: 'cursor_field', label: 'Field that says when a record changed (optional)', secret: false, help: 'Without it every run reads everything.' },
  ],
  rateLimit: { perSecond: 1 },
  streams: [{ name: 'records', target: 'products', primaryKey: 'id', cursor: 'updated_at', modes: ['full', 'incremental'], defaultMapping: [] }],

  async fetchRows(creds) {
    if (!creds || !creds.url) { const e = new Error('Enter the feed address'); e.status = 400; throw e; }
    const headers = {};
    if (creds.auth_header && creds.auth_value) {
      if (!/^[A-Za-z0-9-]{1,40}$/.test(creds.auth_header) || /^(host|content-length|transfer-encoding|connection)$/i.test(creds.auth_header)) { const e = new Error('That header name is not allowed'); e.status = 400; throw e; }
      headers[creds.auth_header] = String(creds.auth_value).replace(/[\r\n]/g, '');
    }
    let r;
    try { r = await fetchSafe(String(creds.url), { headers, accept: 'application/json', timeoutMs: 8000, resolve: provider.resolve || undefined, transport: provider.fetchImpl ? async (target) => { const x = await provider.fetchImpl(target.url.toString(), { headers: target.headers }); return { status: x.status, headers: x.headers || {}, body: await x.text() }; } : (provider.transport || undefined) }); }
    catch (e) { const x = new Error(e.statusCode === 400 ? e.message : e.statusCode ? e.message : 'Could not reach the feed'); x.status = e.statusCode || 502; throw x; }
    if (r.status === 429) { const e = new Error('The feed asked us to slow down'); e.status = 429; e.retryAfter = Number(r.headers && r.headers['retry-after']) || 30; throw e; }
    if (r.status === 401 || r.status === 403) { const e = new Error('The feed refused the key (' + r.status + ')'); e.status = 401; throw e; }
    if (r.status >= 400) { const e = new Error('The feed answered with an error (' + r.status + ')'); e.status = 502; throw e; }
    let j; try { j = JSON.parse(r.body); } catch (e) { const x = new Error('The feed did not return JSON'); x.status = 422; throw x; }
    let rows = creds.records_path ? get(j, creds.records_path) : j;
    if (!Array.isArray(rows) && rows && typeof rows === 'object') { const k = Object.keys(rows).find(x => Array.isArray(rows[x])); if (k && !creds.records_path) rows = rows[k]; }
    if (!Array.isArray(rows)) { const x = new Error('Could not find a list of records in the answer' + (creds.records_path ? ' at ' + creds.records_path : '. Say where the list is.')); x.status = 422; throw x; }
    return rows.filter(x => x && typeof x === 'object' && !Array.isArray(x)).slice(0, MAX_ROWS);
  },
  async verify(creds) {
    try { const rows = await provider.fetchRows(creds); return { ok: true, hint: new URL(creds.url).host, config: { verified: true, sample: rows.length } }; }
    catch (e) { return { ok: false, error: e.message }; }
  },
  // Learn the schema from the rows: field types, the likeliest key (unique, always present) and cursor (a date that looks like "changed at").
  async discover(creds) {
    const rows = await provider.fetchRows(creds);
    if (!rows.length) return { streams: provider.streams, fields: {}, rows: 0, primaryKey: null, cursor: null, note: 'The feed returned no records to learn from.' };
    const keys = []; rows.slice(0, 500).forEach(r => Object.keys(r).forEach(k => { if (!keys.includes(k)) keys.push(k); }));
    const fields = keys.map(k => {
      const vals = rows.slice(0, 500).map(r => r[k]), filled = vals.filter(x => x !== null && x !== undefined && x !== '');
      return { key: k, type: typeOf(vals), fill: filled.length / vals.length, unique: filled.length > 0 && new Set(filled.map(String)).size === filled.length, sample: filled.slice(0, 3).map(x => typeof x === 'object' ? '…' : String(x)) };
    });
    const pk = (fields.find(f => f.unique && f.fill === 1 && /(^id$|_id$|^sku$|^key$)/i.test(f.key)) || fields.find(f => f.unique && f.fill === 1) || {}).key || null;
    const cursor = (fields.find(f => f.type === 'datetime' && /(updated|modified|changed)/i.test(f.key)) || fields.find(f => f.type === 'datetime') || {}).key || null;
    const stream = { name: 'records', target: 'products', primaryKey: creds.primary_key || pk || 'id', cursor: creds.cursor_field || cursor || null, modes: cursor || creds.cursor_field ? ['full', 'incremental'] : ['full'], defaultMapping: fields.map(f => ({ from: f.key, to: 'products.' + f.key })) };
    return { streams: [stream], fields: { records: fields.map(f => f.key) }, schema: fields, rows: rows.length, primaryKey: stream.primaryKey, cursor: stream.cursor };
  },
  // rows after the cursor, ordered by it, a page at a time. state = { after, offset }.
  async read({ state, limit, creds }) {
    let rows = await provider.fetchRows(creds);
    const cur = creds.cursor_field;
    if (cur) rows = rows.filter(r => r[cur] !== undefined && r[cur] !== null).sort((a, b) => cmp(a[cur], b[cur]));
    const after = state && state.after !== undefined ? state.after : null;
    let rest = cur && after !== null ? rows.filter(r => cmp(r[cur], after) > 0) : rows;
    const off = !cur && state && state.offset ? state.offset : 0;
    if (!cur) rest = rest.slice(off);
    const page = rest.slice(0, limit || 1000), done = page.length >= rest.length;
    const next = cur ? (page.length ? { after: page[page.length - 1][cur] } : (state || {})) : { offset: off + page.length };
    return { rows: page, nextState: next, done };
  },
  async sync() { return { counts: {} }; },   // streams are read by the run framework (read), not pushed
  verifyWebhook() { return false; },
  async webhook() { return { status: 404, body: { ok: false } }; },
};
module.exports = provider;
