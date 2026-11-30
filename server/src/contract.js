'use strict';
// Phase 8 lane P8D: the small pure pieces of data management: type inference, safe transforms, contract validation and generation.
// No I/O here, so the same code is used by CSV import, source reads, webhooks and the tests.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TYPES = ['text', 'number', 'money', 'boolean', 'datetime', 'enum', 'list', 'reference'];
const blank = v => v === null || v === undefined || String(v).trim() === '';

function guessType(values, key) {
  const v = values.filter(x => !blank(x));
  if (!v.length) return { type: 'text', confidence: 0.3, mixed: false };
  const k = { number: 0, boolean: 0, datetime: 0, text: 0, money: 0 };
  for (const x of v) {
    const s = String(x).trim();
    if (/^(true|false|yes|no)$/i.test(s) && typeof x !== 'number') k.boolean++;
    else if (/^[$£€]\s?-?\d[\d,]*(\.\d+)?$/.test(s)) k.money++;
    else if (/^-?\d+(\.\d+)?$/.test(s)) k.number++;
    else if (/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(s)) k.datetime++;
    else k.text++;
  }
  let best = 'text', n = 0;
  for (const t of Object.keys(k)) if (k[t] > n) { n = k[t]; best = t; }
  const mixed = n < v.length;
  if (best === 'number' && /(price|total|amount|spend|revenue|cost|value)/i.test(key || '')) best = 'money';
  let values2 = null;
  if (best === 'text') {
    const u = [...new Set(v.map(String))];
    if (v.length >= 6 && u.length <= Math.max(2, Math.floor(v.length / 3)) && u.length <= 12) { best = 'enum'; values2 = u.sort(); }
  }
  return { type: best, confidence: Math.round((n / v.length) * 100) / 100, mixed, values: values2 };
}
function suggestLabel(key, values) {
  const k = String(key || '').toLowerCase(), v = (values || []).filter(x => !blank(x)).map(String);
  if (/(password|secret|token|api_?key|credential)/.test(k)) return { label: 'secret', why: 'The name looks like a credential.' };
  if (/(health|diagnos|medical|ssn|passport|card|iban|salary|income|religio|ethnic|child|kid|lat|lng|longitude|latitude|gps)/.test(k)) return { label: 'sensitive', why: 'The name suggests health, finances, children or precise location.' };
  if (/(email|phone|mobile|first_?name|last_?name|^name$|full_?name|address|street|zip|postcode|birth|dob|ip_?address)/.test(k) || (v.length && v.filter(x => EMAIL.test(x)).length >= Math.ceil(v.length / 2))) return { label: 'personal', why: 'The name or the sample values look like contact details.' };
  return { label: 'public', why: 'Looks like a plain business attribute.' };
}
// rows: [{col: value}] -> typed fields with fill rate, confidence, uniqueness, a suggested label (never applied) and mixed-type flags.
function infer(rows) {
  rows = (Array.isArray(rows) ? rows : []).slice(0, 1000);
  const cols = []; const seen = new Set();
  for (const r of rows) for (const c of Object.keys(r || {})) if (!seen.has(c)) { seen.add(c); cols.push(c); }
  const fields = cols.map(c => {
    const vals = rows.map(r => (r ? r[c] : undefined)), filled = vals.filter(x => !blank(x)), g = guessType(vals, c);
    const key = String(c).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^([0-9])/, 'f_$1').slice(0, 40) || 'field';
    const sg = suggestLabel(c, filled.slice(0, 50));
    return { column: c, key, type: g.type, confidence: g.confidence, mixed: g.mixed, values: g.values, fill: rows.length ? filled.length / rows.length : 0, sample: filled.slice(0, 3).map(String),
      suggestLabel: sg.label, suggestWhy: sg.why, unique: filled.length > 0 && new Set(filled.map(String)).size === filled.length };
  });
  let pk = null;
  for (const f of fields) if (!pk && f.unique && f.fill === 1 && /(^id$|_id$|^sku$|^key$|number$)/i.test(f.key)) pk = f.key;
  if (!pk) for (const f of fields) if (!pk && f.unique && f.fill === 1) pk = f.key;
  return { rows: rows.length, fields, primaryKey: pk, mixed: fields.filter(f => f.mixed).map(f => f.key) };
}

/* ---------- transforms: a small safe set, no user code ---------- */
function normPhone(v) { const s = String(v == null ? '' : v).trim(); if (!s) return null; const plus = s[0] === '+'; let d = s.replace(/\D/g, ''); if (!d) return null; if (!plus && d.length === 10) d = '1' + d; return '+' + d; }
function transform(id, v, opt = {}) {
  const e = blank(v);
  switch (id) {
    case 'trim': return e ? null : String(v).trim();
    case 'lowercase': return e ? null : String(v).trim().toLowerCase();
    case 'email': { if (e) return null; const x = String(v).trim().toLowerCase(); return EMAIL.test(x) ? x : null; }
    case 'phone': return e ? null : normPhone(v);
    case 'number': { if (e) return null; const n = Number(String(v).replace(/[$£€,\s]/g, '')); return Number.isFinite(n) ? n : null; }
    case 'date': {
      if (e) return null;
      const s = String(v).trim(), m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(s);
      if (!m) { const t = Date.parse(s); return Number.isFinite(t) ? new Date(t).toISOString() : null; }
      let ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
      if (m[7] && m[7] !== 'Z') { const sign = m[7][0] === '-' ? -1 : 1, hh = +m[7].slice(1, 3), mm = +m[7].replace(':', '').slice(3, 5); ms -= sign * (hh * 60 + mm) * 60000; }
      else if (!m[7] && opt.offsetHours) ms -= opt.offsetHours * 3600000;
      return new Date(ms).toISOString();
    }
    case 'default': return e ? (opt.value === undefined ? null : opt.value) : v;
    case 'hash': return e ? null : 'h_' + require('crypto').createHash('sha256').update(String(v)).digest('hex').slice(0, 16);
    case 'map': { if (e) return null; const t = opt.table || {}; return Object.prototype.hasOwnProperty.call(t, String(v)) ? t[String(v)] : (opt.fallback === undefined ? v : opt.fallback); }
    case 'concat': return e ? null : String(v) + (opt.with || '');
    case 'split': { if (e) return null; const p = String(v).split(opt.sep || ' '); return p[opt.index || 0] === undefined ? null : p[opt.index || 0].trim(); }
    case 'jsonpath': { if (v === null || v === undefined) return null; let cur = v; for (const part of String(opt.path || '').split('.').filter(Boolean)) { if (cur == null) return null; cur = cur[part]; } return cur === undefined ? null : cur; }
    default: return e ? null : v;
  }
}
const TRANSFORMS = ['none', 'trim', 'lowercase', 'email', 'phone', 'number', 'date', 'default', 'hash', 'map', 'concat', 'split', 'jsonpath'];

/* ---------- contracts: types, required, enum, pattern, range, uniqueness ---------- */
function typeOk(type, v) {
  if (blank(v)) return true;
  switch (type) {
    case 'number': case 'money': return Number.isFinite(Number(String(v).replace(/[$£€,]/g, '')));
    case 'boolean': return typeof v === 'boolean' || /^(true|false|yes|no|0|1)$/i.test(String(v));
    case 'datetime': return Number.isFinite(Date.parse(String(v)));
    case 'list': return Array.isArray(v) || typeof v === 'string';
    default: return true;
  }
}
// rules: {field: {type, required, values:[...], pattern, min, max, unique}}; returns {valid:[rows], rejects:[{row, index, reasons:[{rule, text}]}]}
function validate(rows, rules) {
  const valid = [], rejects = [], uniq = {};
  (rows || []).forEach((r, i) => {
    const why = [];
    for (const [k, rl] of Object.entries(rules || {})) {
      const v = r ? r[k] : undefined, b = blank(v);
      if (rl.required && b) { why.push({ rule: k + ':required', text: k + ' is missing' }); continue; }
      if (b) continue;
      if (rl.type && !typeOk(rl.type, v)) why.push({ rule: k + ':type', text: k + ' should be ' + (rl.type === 'datetime' ? 'a date' : 'a ' + rl.type) });
      if (rl.values && rl.values.length && !rl.values.includes(String(v))) why.push({ rule: k + ':values', text: k + ' is not one of the allowed values' });
      if (rl.pattern) { let ok = true; try { ok = new RegExp(rl.pattern).test(String(v)); } catch (e) { ok = true; } if (!ok) why.push({ rule: k + ':pattern', text: k + ' is in the wrong format' }); }
      if (rl.min !== undefined && Number(v) < rl.min) why.push({ rule: k + ':min', text: k + ' is below ' + rl.min });
      if (rl.max !== undefined && Number(v) > rl.max) why.push({ rule: k + ':max', text: k + ' is above ' + rl.max });
      if (rl.type === 'text' && /email/.test(k) && !EMAIL.test(String(v).trim())) why.push({ rule: k + ':email', text: k + ' is not a valid email' });
      if (rl.unique) { const key = k + '|' + String(v); if (uniq[key]) why.push({ rule: k + ':unique', text: k + ' is a duplicate of row ' + uniq[key] }); else uniq[key] = i + 1; }
    }
    if (why.length) rejects.push({ row: r, index: i + 1, reasons: why }); else valid.push(r);
  });
  return { valid, rejects };
}
// A contract generated from observed rows; a property with mixed types is flagged for a human decision rather than guessed.
function generate(rows) {
  const inf = infer(rows), rules = {};
  for (const f of inf.fields) rules[f.key] = { type: f.type, required: f.fill === 1, values: f.type === 'enum' ? f.values : undefined, unique: f.unique && f.fill === 1 ? true : undefined, needsDecision: f.mixed ? true : undefined };
  return { rules, rows: inf.rows, needsDecision: inf.mixed };
}
// Apply a mapping [{from, to, transform, opt}] to a source row -> a target row keyed by the "to" attribute key (after the dot).
function applyMapping(row, mapping) {
  const out = {};
  for (const m of mapping || []) { if (!m.to) continue; const key = String(m.to).split('.').pop(); out[key] = transform(m.transform || 'none', row ? row[m.from] : undefined, m.opt || {}); }
  return out;
}
module.exports = { infer, guessType, suggestLabel, transform, TRANSFORMS, validate, generate, applyMapping, typeOk, blank, TYPES, EMAIL };
