'use strict';
// P8-C: forms. The public surface (GET /f/:ws/:slug, POST /f/:ws/:slug/submit, POST .../view, GET .../confirm/:token, /f/form.js, /f/embed.js) and the
// owner's management API (/api/forms...). docs/research/forms.md is the spec; docs/BACKEND.md describes where this sits.
//
// What a visitor can reach is deliberately narrow:
//  - a form is served only while the newest form/publish|form/restore action for its address says live, and only if its definition passes the same
//    checks as the builder (formlogic.js) and its consent wording passes the Reviewer's checks; the definition in the log is rebuilt field by field
//  - every render carries a signed, expiring token that binds the form and its version, and a honeypot whose name changes with every render
//  - submit: Origin must be this host or an allowed embed origin, a token is needed, under 2 seconds is spam, a filled honeypot is spam, a repeated
//    payload is spam, 10 a minute per address and 600 an hour per form (429 + Retry-After); spam is stored (30 days) but never reaches a profile,
//    consent, an event, a webhook or the conversion count
//  - the response is the same whether the address is new, known or suppressed (no enumeration, no reflection of suppression)
//  - the page has its own strict CSP: scripts from this origin only, one hashed stylesheet, form-action 'self', no framing unless the form allows it
//  - every stored string is plain text; every output is HTML-escaped; CSV export neutralises spreadsheet formulas
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const qs = require('querystring');
const FL = require('./formlogic');
const { makeCtx, normEmail, normPhone, uuid } = require('./ctx');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FORM_TYPES = ['form/publish', 'form/restore', 'form/close'];
const MIN_MS = 2000, TOKEN_TTL_MS = 2 * 3600 * 1000, FORM_HOURLY = 600, SPAM_DAYS = 30;
const DISPOSABLE = new Set(['mailinator.com', 'guerrillamail.com', '10minutemail.com', 'tempmail.com', 'trashmail.com', 'yopmail.com', 'sharklasers.com', 'getnada.com', 'dispostable.com']);
const ROLE_ADDR = /^(admin|info|support|sales|contact|office|hello|noreply|no-reply|postmaster|webmaster|abuse|billing)@/i;
const BASE_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'cross-origin' };
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/`/g, '&#96;');
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const b64 = b => Buffer.from(b).toString('base64url');
// A snippet of FL (between its markers) is also shipped to the browser as /f/form.js, so the page validates exactly as the server does.
const flSource = (() => { const t = fs.readFileSync(path.join(__dirname, 'formlogic.js'), 'utf8'); return t.slice(t.indexOf('var FL = {};'), t.indexOf('/* FORMLOGIC:END */')); })();
const clientSource = fs.readFileSync(path.join(__dirname, 'form-client.js'), 'utf8');
const embedSource = fs.readFileSync(path.join(__dirname, 'form-embed.js'), 'utf8');
const FORM_JS = '(function(){\n"use strict";\n' + flSource + '\n' + clientSource + '\n})();\n';
const FORM_JS_ETAG = '"' + sha(FORM_JS).slice(0, 20) + '"', EMBED_ETAG = '"' + sha(embedSource).slice(0, 20) + '"';

const CSS = `*{box-sizing:border-box}html,body{margin:0}body{font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--fg)}
.card{max-width:560px;margin:0 auto;padding:24px 20px 32px}.embed body,.embed{background:transparent}.embed .card{padding:12px 4px}
h1{font-size:26px;line-height:1.2;margin:0 0 8px}h2{font-size:20px;margin:16px 0 8px}p{margin:0 0 12px}.intro{color:var(--mut)}
.f{margin:0 0 16px}.row{display:flex;flex-wrap:wrap;gap:0 16px}.w-half{flex:1 1 220px}.w-full{flex:1 1 100%}
label,legend{display:block;font-weight:600;margin:0 0 4px;padding:0}fieldset{border:0;margin:0;padding:0;min-width:0}
input[type=text],input[type=email],input[type=tel],input[type=number],input[type=date],input[type=time],input[type=file],select,textarea{width:100%;min-height:44px;font:inherit;color:inherit;background:var(--in);border:1px solid var(--bd);border-radius:var(--r);padding:8px 10px}
textarea{min-height:96px}input[type=range]{width:100%;min-height:44px}
input:focus-visible,select:focus-visible,textarea:focus-visible,button:focus-visible,a:focus-visible,summary:focus-visible{outline:3px solid var(--ac);outline-offset:2px}
.opt{display:flex;align-items:center;gap:10px;min-height:44px;font-weight:400;margin:0}.opt input{width:22px;height:22px;flex:none;accent-color:var(--ac)}
.stars{display:flex;flex-wrap:wrap;gap:4px}.stars .opt{min-width:44px;justify-content:center;border:1px solid var(--bd);border-radius:var(--r);padding:0 8px}
.help{color:var(--mut);font-size:14px;margin:4px 0 0}.err{color:var(--er);font-size:14px;margin:4px 0 0;font-weight:600}.req{font-weight:400;color:var(--mut)}
.consent{background:var(--sf);border:1px solid var(--bd);border-radius:var(--r);padding:12px 14px}.consent a{color:var(--ac2)}
button.btn{font:inherit;font-weight:600;min-height:48px;padding:10px 22px;border:0;border-radius:var(--r);background:var(--ac);color:var(--onac);cursor:pointer}
button.ghost{background:transparent;color:var(--fg);border:1px solid var(--bd)}button[disabled]{opacity:.6;cursor:default}
.nav{display:flex;gap:12px;align-items:center;margin-top:8px}.bar{height:6px;border-radius:3px;background:var(--bd);overflow:hidden;margin:0 0 16px}.bar>span{display:block;height:100%;background:var(--ac)}
.hp{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}.ok{padding:16px;border:1px solid var(--bd);border-radius:var(--r);background:var(--sf)}
.sum{border:2px solid var(--er);border-radius:var(--r);padding:10px 14px;margin:0 0 16px}.sum p{margin:0 0 4px;font-weight:600}.sum a{color:inherit}
[hidden]{display:none!important}.sr{position:absolute;left:-10000px}.grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px}.tbl{width:100%;border-collapse:collapse}.tbl td,.tbl th{padding:4px}.tbl th{text-align:left;font-weight:600;font-size:14px}
@media (prefers-reduced-motion:no-preference){.ok{animation:in .25s ease-out}@keyframes in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}}`;
function themeCss(t) {
  const lum = hex => { const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const onac = ratio(t.accent, '#ffffff') >= ratio(t.accent, '#0f1612') ? '#ffffff' : '#0f1612';
  // the accent is also used as a text/outline colour on the page background: keep it readable by darkening it (light) or lightening it (dark) until it has 4.5:1
  const shade = (hex, bg, dir) => { let c = hex, i = 0; while (ratio(c, bg) < 4.5 && i++ < 30) { const n = parseInt(c.slice(1), 16), f = dir > 0 ? 1.08 : 0.92, ch = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.max(0, Math.min(255, Math.round(dir > 0 ? v * f + 8 : v * f)))); c = '#' + ch.map(v => v.toString(16).padStart(2, '0')).join(''); } return c; };
  const acL = shade(t.accent, '#f6f8f4', -1), acD = shade(t.accent, '#0f1612', 1);
  const font = t.font === 'serif' ? 'Georgia,"Times New Roman",serif' : 'system-ui,-apple-system,Segoe UI,Roboto,sans-serif';
  return `:root{--bg:#f6f8f4;--fg:#112019;--mut:#4a5b50;--in:#fff;--bd:#8fa196;--sf:#eaf0e8;--er:#a8261b;--ac:${acL};--ac2:${acL};--onac:${ratio(acL, '#ffffff') >= 4.5 ? '#ffffff' : '#0f1612'};--r:${t.radius}px}body{font-family:${font}}` +
    (t.dark ? `@media (prefers-color-scheme:dark){:root{--bg:#0f1612;--fg:#e7ebe3;--mut:#b4c2b8;--in:#17211b;--bd:#6d8176;--sf:#17211b;--er:#ff8f84;--ac:${acD};--ac2:${acD};--onac:#0f1612}}` : '');
}

function create({ pool, key, box, connectors, credsOf, dp, production = false }) {
  const secret = key || crypto.randomBytes(32);
  const hmac = s => crypto.createHmac('sha256', secret).update(s).digest('base64url');
  const salt = () => 'forms|' + new Date().toISOString().slice(0, 7);          // IP and user-agent hashes rotate every month
  const hashIp = v => crypto.createHmac('sha256', secret).update(salt() + '|' + String(v || '')).digest('hex').slice(0, 32);
  const now = () => Date.now();

  /* ---------- tokens ---------- */
  // v1.<issuedMs>.<nonce>.<sig>: binds workspace, form id and version. The honeypot's name is derived from the nonce, so it differs on every render.
  function mintToken(ws, form, at = now()) {
    const nonce = crypto.randomBytes(9).toString('base64url');
    return ['v1', at, nonce, hmac(['tok', ws, form.id, form.version, at, nonce].join('|'))].join('.');
  }
  function readToken(tok, ws, form, { anyVersion = false } = {}) {
    const p = String(tok || '').split('.');
    if (p.length !== 4 || p[0] !== 'v1' || !/^\d{10,14}$/.test(p[1]) || !/^[\w-]{8,16}$/.test(p[2])) return null;
    const at = Number(p[1]);
    const okv = anyVersion ? null : hmac(['tok', ws, form.id, form.version, at, p[2]].join('|'));
    let good = false;
    if (anyVersion) { for (let v = form.version; v >= Math.max(1, form.version - 50) && !good; v--) good = safeEq(hmac(['tok', ws, form.id, v, at, p[2]].join('|')), p[3]); } else good = safeEq(okv, p[3]);
    return good ? { at, nonce: p[2] } : null;
  }
  const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  const hpName = nonce => 'hp_' + hmac('hp|' + nonce).slice(0, 8).replace(/[^a-z0-9]/gi, 'x').toLowerCase();
  // Signed prefill link: ?p=<profile id>.<sig>, for the "known visitor" links in our own emails.
  const prefillSig = (ws, pid) => hmac(['prefill', ws, pid].join('|'));
  const prefillToken = (ws, pid) => pid + '.' + prefillSig(ws, pid);
  const readPrefill = (ws, p) => { const m = /^([0-9a-f-]{36})\.([\w-]{20,60})$/i.exec(String(p || '')); return m && safeEq(prefillSig(ws, m[1]), m[2]) ? m[1] : null; };
  const confirmSig = (ws, pid, ch, exp) => hmac(['confirm', ws, pid, ch, exp].join('|'));
  const confirmToken = (ws, pid, ch, exp) => [pid, ch, exp, confirmSig(ws, pid, ch, exp)].join('.');

  /* ---------- the form definition: the newest logged action for the address, rebuilt and re-checked ---------- */
  const seen = new Map();
  function rebuild(snapshot, id, slug) {
    const f = FL.cleanForm(snapshot);
    f.id = String(id).slice(0, 40); f.slug = slug; f.version = Number.isInteger(snapshot && snapshot.version) && snapshot.version >= 1 ? snapshot.version : 1;
    return f;
  }
  const servable = f => !FL.problems(f).some(x => x.level === 'error') && !FL.consentReview(f).some(x => x.level === 'fail');
  async function loadBySlug(ws, slug) {
    if (!UUID.test(ws) || !FL.SLUG_RE.test(slug)) return null;
    const r = (await pool.query("SELECT seq, type, payload FROM actions WHERE workspace_id=$1 AND type = ANY($2) AND payload->>'slug'=$3 ORDER BY seq DESC LIMIT 1", [ws, FORM_TYPES, slug])).rows[0];
    return r ? hydrate(ws, r, slug) : null;
  }
  async function loadById(ws, id) {
    if (!UUID.test(ws) || !/^[\w-]{1,40}$/.test(String(id))) return null;
    const r = (await pool.query("SELECT seq, type, payload FROM actions WHERE workspace_id=$1 AND type = ANY($2) AND payload->>'id'=$3 ORDER BY seq DESC LIMIT 1", [ws, FORM_TYPES, id])).rows[0];
    return r ? hydrate(ws, r, r.payload && r.payload.slug) : null;
  }
  async function hydrate(ws, r, slug) {
    const p = r.payload || {};
    if (!FL.SLUG_RE.test(String(slug || ''))) return null;
    let snap = p.snapshot;
    if (r.type === 'form/close' && !snap) {
      const prev = (await pool.query("SELECT payload FROM actions WHERE workspace_id=$1 AND type IN ('form/publish','form/restore') AND payload->>'id'=$2 ORDER BY seq DESC LIMIT 1", [ws, String(p.id)])).rows[0];
      snap = prev && prev.payload && prev.payload.snapshot;
    }
    if (!snap || typeof snap !== 'object') return null;
    const form = rebuild(snap, p.id, slug);
    form.status = r.type === 'form/close' ? 'closed' : 'live'; form.seq = Number(r.seq); form.ws = ws;
    form.ok = servable(form);
    const k = ws + '|' + form.id;
    if (seen.get(k) !== form.seq) {
      seen.set(k, form.seq); if (seen.size > 5000) seen.clear();
      try {
        await pool.query(`INSERT INTO forms(workspace_id,id,slug,version,definition,status,action_seq) VALUES($1,$2,$3,$4,$5,$6,$7)
          ON CONFLICT (workspace_id,id) DO UPDATE SET slug=EXCLUDED.slug, version=EXCLUDED.version, definition=EXCLUDED.definition, status=EXCLUDED.status, action_seq=EXCLUDED.action_seq, updated_at=now()`,
          [ws, form.id, slug, form.version, JSON.stringify(form), form.status, form.seq]);
      } catch (e) { seen.delete(k); }
    }
    return form;
  }

  /* ---------- rendering ---------- */
  const NOT_FOUND = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Form not found</title></head><body><p>This form is not available.</p></body></html>';
  const closedPage = (msg, css) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>Form closed</title><style>${css}</style></head><body><main class="card"><p class="ok" role="status">${esc(msg)}</p></main></body></html>`;
  function pickLang(form, req) {
    const want = String((req.query && req.query.lang) || '').slice(0, 5), have = Object.keys(form.translations || {});
    if (have.indexOf(want) >= 0) return want;
    for (const part of String(req.headers['accept-language'] || '').split(',')) { const l = part.split(';')[0].trim().slice(0, 5); if (have.indexOf(l) >= 0) return l; if (have.indexOf(l.slice(0, 2)) >= 0) return l.slice(0, 2); }
    return form.settings.language;
  }
  function cspFor(form, css, embed) {
    const hash = "'sha256-" + crypto.createHash('sha256').update(css, 'utf8').digest('base64') + "'";
    const fa = !embed ? "'none'" : (form.embed.origins.length ? form.embed.origins.join(' ') + " 'self'" : '*');
    return `default-src 'none'; script-src 'self'; style-src ${hash}; connect-src 'self'; img-src 'self' data:; font-src 'none'; form-action 'self'; base-uri 'none'; object-src 'none'; frame-ancestors ${fa}`;
  }
  function renderField(f, ctx) {
    const { t, vals, errs } = ctx, id = 'i_' + f.id, tr = (k, d) => t(k + '_' + f.id, d);
    const label = tr('label', f.label), help = tr('help', f.help), ph = tr('ph', f.placeholder);
    const v = vals[f.name] === undefined ? (f.default || '') : vals[f.name], err = errs[f.name];
    const described = ' aria-describedby="' + (help ? 'h_' + f.id + ' ' : '') + 'e_' + f.id + '"';
    const req = f.required ? ' aria-required="true"' : '';
    const wrap = inner => `<div class="f w-${f.width}" data-f="${esc(f.id)}" id="w_${esc(f.id)}">${inner}<p class="err" id="e_${esc(f.id)}" role="alert"${err ? '' : ' hidden'}>${err ? esc(FL.MESSAGES[err] || FL.MESSAGES.format) : ''}</p></div>`;
    const helpHtml = help ? `<p class="help" id="h_${esc(f.id)}">${esc(help)}</p>` : '';
    const lab = `<label for="${id}">${esc(label)}${f.required ? '' : ' <span class="req">(optional)</span>'}</label>`;
    const legend = `<legend>${esc(label)}${f.required ? '' : ' <span class="req">(optional)</span>'}</legend>`;
    const inv = err ? ' aria-invalid="true"' : '';
    switch (f.type) {
      case 'heading': return `<h2 class="f w-full" data-f="${esc(f.id)}">${esc(label)}</h2>`;
      case 'paragraph': return `<p class="f w-full" data-f="${esc(f.id)}">${esc(label)}</p>`;
      case 'hidden': return `<input type="hidden" name="${esc(f.name)}" id="${id}" value="${esc(vals[f.name] !== undefined ? vals[f.name] : (f.source === 'fixed' ? f.value : ''))}" data-src="${esc(f.source)}" data-val="${esc(f.value)}">`;
      case 'textarea': return wrap(lab + `<textarea id="${id}" name="${esc(f.name)}" rows="4" maxlength="${f.maxLength}" placeholder="${esc(ph)}"${req}${described}${inv}>${esc(v)}</textarea>` + helpHtml);
      case 'select': return wrap(lab + `<select id="${id}" name="${esc(f.name)}"${req}${described}${inv}><option value="">Choose…</option>${f.options.map((o, i) => `<option value="${esc(o.value)}"${String(v) === o.value ? ' selected' : ''}>${esc(t('opt_' + f.id + '_' + i, o.label))}</option>`).join('')}</select>` + helpHtml);
      case 'radio': return wrap(`<fieldset${req}${described}>${legend}${f.options.map((o, i) => `<label class="opt"><input type="radio" name="${esc(f.name)}" value="${esc(o.value)}"${String(v) === o.value ? ' checked' : ''}> ${esc(t('opt_' + f.id + '_' + i, o.label))}</label>`).join('')}</fieldset>` + helpHtml);
      case 'checkboxes': { const sel = [].concat(v || []).map(String); return wrap(`<fieldset${req}${described}>${legend}${f.options.map((o, i) => `<label class="opt"><input type="checkbox" name="${esc(f.name)}" value="${esc(o.value)}"${sel.indexOf(o.value) >= 0 ? ' checked' : ''}> ${esc(t('opt_' + f.id + '_' + i, o.label))}</label>`).join('')}</fieldset>` + helpHtml); }
      case 'checkbox': return wrap(`<label class="opt"><input type="checkbox" id="${id}" name="${esc(f.name)}" value="yes"${v === true || v === 'yes' ? ' checked' : ''}${req}${described}> ${esc(label)}</label>` + helpHtml);
      case 'rating': case 'scale': { const out = []; for (let n = f.min; n <= f.max && out.length < 11; n++) out.push(`<label class="opt"><input type="radio" name="${esc(f.name)}" value="${n}"${String(v) === String(n) ? ' checked' : ''}> ${n}</label>`); return wrap(`<fieldset${req}${described}>${legend}<div class="stars">${out.join('')}</div></fieldset>` + helpHtml); }
      case 'slider': return wrap(lab + `<input type="range" id="${id}" name="${esc(f.name)}" min="${f.min}" max="${f.max}" value="${esc(v === '' ? f.min : v)}"${described}>` + helpHtml);
      case 'name': return wrap(`<fieldset${req}${described}>${legend}<div class="grid2"><div><label for="${id}a" class="sr">First name</label><input type="text" id="${id}a" name="${esc(f.name)}__first" autocomplete="given-name" placeholder="First name" value="${esc((v && v.first) || '')}"></div><div><label for="${id}b" class="sr">Last name</label><input type="text" id="${id}b" name="${esc(f.name)}__last" autocomplete="family-name" placeholder="Last name" value="${esc((v && v.last) || '')}"></div></div></fieldset>` + helpHtml);
      case 'address': return wrap(`<fieldset${req}${described}>${legend}<div class="grid2">${[['line1', 'Street address', 'address-line1'], ['city', 'City', 'address-level2'], ['region', 'State or region', 'address-level1'], ['postcode', 'Postal code', 'postal-code'], ['country', 'Country', 'country-name']].map(p => `<div><label for="${id}${p[0]}" class="sr">${p[1]}</label><input type="text" id="${id}${p[0]}" name="${esc(f.name)}__${p[0]}" autocomplete="${p[2]}" placeholder="${p[1]}" value="${esc((v && v[p[0]]) || '')}"></div>`).join('')}</div></fieldset>` + helpHtml);
      case 'table': { const rows = []; for (let r = 0; r < f.rows; r++) rows.push('<tr>' + f.columns.map((c, k) => `<td><label class="sr" for="${id}r${r}c${k}">${esc(c)} row ${r + 1}</label><input type="text" id="${id}r${r}c${k}" name="${esc(f.name)}__r${r}c${k}"></td>`).join('') + '</tr>'); return wrap(`<fieldset${req}>${legend}<table class="tbl"><thead><tr>${f.columns.map(c => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></fieldset>` + helpHtml); }
      case 'file': return wrap(lab + `<input type="file" id="${id}" name="${esc(f.name)}"${f.accept ? ' accept="' + esc(f.accept) + '"' : ''}${described}>` + `<p class="help">Only the file name is saved in this release.</p>` + helpHtml);
      case 'signature': return wrap(lab + `<input type="text" id="${id}" name="${esc(f.name)}" autocomplete="name" placeholder="Type your full name" value="${esc(v)}"${req}${described}${inv}>` + helpHtml);
      default: {
        const type = { email: 'email', phone: 'tel', number: 'number', date: 'date', time: 'time' }[f.type] || 'text';
        const ac = { email: 'email', phone: 'tel' }[f.type] || (/first/.test(f.name) ? 'given-name' : /last/.test(f.name) ? 'family-name' : 'off');
        const extra = (f.type === 'number' ? ` min="${f.min == null ? '' : f.min}" max="${f.max == null ? '' : f.max}" inputmode="decimal"` : '') + (f.type === 'date' ? ` min="${esc(f.minDate)}" max="${esc(f.maxDate)}"` : '') + (f.maxLength ? ` maxlength="${f.maxLength}"` : '');
        return wrap(lab + `<input type="${type}" id="${id}" name="${esc(f.name)}" autocomplete="${ac}" placeholder="${esc(ph)}" value="${esc(v)}"${extra}${req}${described}${inv}>` + helpHtml);
      }
    }
  }
  async function knownFor(ws, pid) {
    if (!pid) return null;
    const p = (await pool.query('SELECT email,phone,attrs FROM profiles WHERE workspace_id=$1 AND id=$2', [ws, pid])).rows[0];
    return p || null;
  }
  const valueFromProfile = (f, p) => { if (!p) return undefined; const m = f.map || ''; if (m === 'email' || f.type === 'email') return p.email || undefined; if (m === 'phone' || f.type === 'phone') return p.phone || undefined; const a = p.attrs || {}; const k = m || f.name; return a[k] === undefined || a[k] === null || typeof a[k] === 'object' ? undefined : String(a[k]); };
  async function renderPage(form, req, { errs = {}, vals = {}, done = null } = {}) {
    const embed = req.query && req.query.e === '1', lang = pickLang(form, req), tx = (form.translations || {})[lang] || {};
    const t = (k, d) => (tx[k] !== undefined && tx[k] !== '' ? tx[k] : d);
    const css = CSS + themeCss(form.theme), token = mintToken(form.ws, form), nonce = token.split('.')[2], hp = hpName(nonce);
    const pid = readPrefill(form.ws, req.query && req.query.p), known = await knownFor(form.ws, pid);
    const prog = form.progressive.enabled && known ? FL.progressive(form, Object.fromEntries(form.fields.map(f => [f.name, valueFromProfile(f, known)]).filter(x => x[1] !== undefined))) : { ask: [], skip: [] };
    const prefill = Object.assign({}, vals);
    form.fields.forEach(f => {
      if (prefill[f.name] !== undefined || FL.DISPLAY[f.type] || f.type === 'hidden' || f.prefill === false) return;   // an explicit Prefill off; otherwise as before. The starting value (f.default) is the fallback in renderField
      const key = f.map || f.name, raw = req.query && typeof req.query[key] === 'string' ? req.query[key] : (req.query && f.map && typeof req.query[f.name] === 'string' ? req.query[f.name] : undefined);
      const fromUrl = raw !== undefined ? FL.txt(raw, 200) : undefined;
      const fromProfile = valueFromProfile(f, known);
      if (fromProfile !== undefined) prefill[f.name] = fromProfile; else if (fromUrl !== undefined && f.type !== 'file' && f.type !== 'checkbox') prefill[f.name] = fromUrl;
    });
    const skipIds = new Set(prog.skip);
    const pages = FL.pages(form), c = form.consent;
    const body = done ? `<p class="ok" role="status" tabindex="-1" id="mcf-done">${esc(done)}</p>` : `<form id="mcf" method="post" action="/f/${esc(form.ws)}/${esc(form.slug)}/submit" novalidate data-ws="${esc(form.ws)}" data-slug="${esc(form.slug)}">
<div class="sum" id="mcf-sum" role="alert" tabindex="-1" hidden></div>
<input type="hidden" name="_t" value="${esc(token)}"><input type="hidden" name="_p" value="${esc(pid ? String(req.query.p) : '')}"><input type="hidden" name="_m" value="">
<div class="hp" aria-hidden="true"><label>Leave this empty <input type="text" name="${hp}" tabindex="-1" autocomplete="off"></label></div>
${pages.map((pg, i) => `<section class="page" data-p="${pg.id}"${pg.title ? ' aria-label="' + esc(pg.title) + '"' : ''}>${pg.title ? `<h2>${esc(t('page_' + pg.id, pg.title))}</h2>` : ''}<div class="row">${pg.fields.filter(f => !skipIds.has(f.id)).map(f => renderField(f, { t, vals: prefill, errs })).join('')}</div>${i === pages.length - 1 ? consentHtml(form, t, errs) : ''}</section>`).join('')}
<div class="nav"><button type="button" class="btn ghost" id="mcf-back" hidden>Back</button><button type="button" class="btn ghost" id="mcf-next" hidden>Next</button><button type="submit" class="btn" id="mcf-submit">${esc(t('submit', form.settings.submitLabel))}</button></div>
</form>`;
    const cfg = { id: form.id, v: form.version, presentation: form.settings.presentation, progress: form.settings.progress === 'none' ? 'none' : 'bar', fields: form.fields.map(f => ({ id: f.id, type: f.type, name: f.name, required: f.required, options: f.options, min: f.min, max: f.max, maxLength: f.maxLength, pattern: f.pattern, minDate: f.minDate, maxDate: f.maxDate, label: f.label, source: f.source, value: f.value, columns: f.columns, rows: f.rows })),
      rules: form.rules, skip: prog.skip, hp, consentRequired: !!(c.enabled && c.required), consentOn: !!c.enabled, channels: c.channels, thanks: form.confirmation, msgs: FL.MESSAGES, embed: !!embed, goodbye: t('thanks', form.confirmation.message), welcome: known && (known.attrs || {}).first_name ? String(known.attrs.first_name).slice(0, 40) : '' };
    const json = JSON.stringify(cfg).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    const welcome = cfg.welcome ? `<p class="intro" id="mcf-welcome">Welcome back, ${esc(cfg.welcome)}. Just a few questions.</p>` : '';
    const html = `<!doctype html><html lang="${esc(lang)}"${embed ? ' class="embed"' : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><meta name="robots" content="noindex"><title>${esc(form.title || 'Form')}</title><style>${css}</style></head><body><main class="card"><h1 id="mcf-title">${esc(t('title', form.title))}</h1>${form.intro ? `<p class="intro">${esc(t('intro', form.intro))}</p>` : ''}${welcome}${body}</main><script type="application/json" id="mcf-cfg">${json}</script><script src="/f/form.js?v=${FORM_JS_ETAG.slice(1, 9)}" defer></script></body></html>`;
    return { html, csp: cspFor(form, css, embed) };
  }
  function consentHtml(form, t, errs) {
    const c = form.consent; if (!c.enabled) return '';
    const text = t('consent', c.text || FL.DEFAULT_CONSENT_TEXT), smsText = t('consent_sms', c.smsText || FL.DEFAULT_SMS_TEXT);
    const priv = c.privacyUrl ? ` <a href="${esc(c.privacyUrl)}" target="_blank" rel="noopener noreferrer">Privacy policy</a>` : '';
    const e = errs._consent ? `<p class="err" role="alert">${esc(FL.MESSAGES.consent)}</p>` : '<p class="err" id="e_consent" role="alert" hidden></p>';
    const email = c.channels.indexOf('email') >= 0 ? `<label class="opt"><input type="checkbox" name="_c_email" value="1"> <span>${esc(text)}</span></label>` : '';
    const sms = c.channels.indexOf('sms') >= 0 ? `<label class="opt"><input type="checkbox" name="_c_sms" value="1"> <span>${esc(smsText)}</span></label>` : '';
    return `<div class="f w-full"><div class="consent" id="w_consent">${email}${sms}<p class="help">${c.sender ? 'From ' + esc(c.sender) + '.' : ''}${priv}</p>${e}</div></div>`;
  }

  /* ---------- the public routes ---------- */
  function mountPublic(app) {
    const send = (reply, code, headers, body, type = 'text/html; charset=utf-8') => reply.code(code).headers(headers).type(type).send(body);
    const isNot = reply => send(reply, 404, { ...BASE_HEADERS, 'Content-Security-Policy': "default-src 'none'", 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' }, NOT_FOUND);
    app.get('/f/form.js', { config: { rateLimit: { max: 300, timeWindow: '1 minute' } } }, async (req, reply) => {
      if (req.headers['if-none-match'] === FORM_JS_ETAG) return reply.code(304).send();
      return reply.code(200).headers({ ...BASE_HEADERS, 'Cache-Control': 'public, max-age=3600', ETag: FORM_JS_ETAG }).type('application/javascript; charset=utf-8').send(FORM_JS);
    });
    app.get('/f/embed.js', { config: { rateLimit: { max: 300, timeWindow: '1 minute' } } }, async (req, reply) => {
      if (req.headers['if-none-match'] === EMBED_ETAG) return reply.code(304).send();
      return reply.code(200).headers({ ...BASE_HEADERS, 'Cache-Control': 'public, max-age=3600', ETag: EMBED_ETAG, 'Access-Control-Allow-Origin': '*' }).type('application/javascript; charset=utf-8').send(embedSource);
    });
    app.get('/f/:ws/:slug', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
      const form = await loadBySlug(req.params.ws, req.params.slug);
      if (!form || !form.ok) return isNot(reply);
      const embed = req.query && req.query.e === '1';
      if (form.status === 'closed' || await isFull(form)) {
        const css = CSS + themeCss(form.theme);
        return send(reply, 200, { ...BASE_HEADERS, 'Content-Security-Policy': cspFor(form, css, embed), 'Cache-Control': 'no-store', ...(embed ? {} : { 'X-Frame-Options': 'DENY' }) }, closedPage(form.settings.closedMessage, css));
      }
      const r = await renderPage(form, req);
      return send(reply, 200, { ...BASE_HEADERS, 'Content-Security-Policy': r.csp, 'Cache-Control': 'private, max-age=0, must-revalidate', ...(embed ? {} : { 'X-Frame-Options': 'DENY' }) }, r.html);
    });
    const confirmPage = (title, inner) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>${CSS}${themeCss({ accent: '#1f5c46', radius: 2, font: 'sans', dark: true })}</style></head><body><main class="card">${inner}</main></body></html>`;
    const confirmHeaders = css => ({ ...BASE_HEADERS, 'Content-Security-Policy': cspFor({ embed: { origins: [] } }, css, false).replace("script-src 'self'", "script-src 'none'"), 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' });
    const cssOf = () => CSS + themeCss({ accent: '#1f5c46', radius: 2, font: 'sans', dark: true });
    // Double opt-in: GET shows a button (mail scanners fetch links, so GET never changes anything); POST records the confirmed consent.
    async function readConfirm(req) {
      const m = /^([0-9a-f-]{36})\.(email|sms)\.(\d{10,14})\.([\w-]{20,60})$/i.exec(String(req.params.token || ''));
      if (!m || !UUID.test(req.params.ws) || !safeEq(confirmSig(req.params.ws, m[1], m[2], m[3]), m[4])) return null;
      return { pid: m[1], ch: m[2], exp: Number(m[3]) };
    }
    app.get('/f/:ws/:slug/confirm/:token', async (req, reply) => {
      const c = await readConfirm(req); if (!c) return isNot(reply);
      const body = c.exp < now() ? '<h1>This link has expired</h1><p>Sign up again and we will send a new one.</p>' : `<h1>Confirm your sign-up</h1><p>One more step. Confirm to start getting messages.</p><form method="post" action="/f/${esc(req.params.ws)}/${esc(req.params.slug)}/confirm/${esc(req.params.token)}"><button class="btn" type="submit">Yes, confirm</button></form>`;
      return send(reply, 200, confirmHeaders(cssOf()), confirmPage('Confirm', body));
    });
    app.post('/f/:ws/:slug/confirm/:token', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
      const c = await readConfirm(req); if (!c) return isNot(reply);
      if (c.exp < now()) return send(reply, 410, confirmHeaders(cssOf()), confirmPage('Expired', '<h1>This link has expired</h1><p>Sign up again and we will send a new one.</p>'));
      const form = await loadBySlug(req.params.ws, req.params.slug);
      const p = (await pool.query('SELECT id,email,phone,consent FROM profiles WHERE workspace_id=$1 AND id=$2', [req.params.ws, c.pid])).rows[0];
      if (p && (p.consent || {})[c.ch] === 'pending') {
        const addr = c.ch === 'sms' ? p.phone : p.email, sup = addr && (await pool.query('SELECT 1 FROM suppressions WHERE workspace_id=$1 AND channel=$2 AND address=$3', [req.params.ws, c.ch, c.ch === 'sms' ? normPhone(addr) : normEmail(addr)])).rows[0];
        if (!sup) await makeCtx(pool, req.params.ws).logConsent({ profileId: p.id, address: addr, channel: c.ch, status: 'subscribed', source: 'double_opt_in', proof: { formId: form && form.id, formVersion: form && form.version, confirmedAt: new Date().toISOString(), ipHash: hashIp(req.ip), uaHash: hashIp(req.headers['user-agent']) } });
      }
      return send(reply, 200, confirmHeaders(cssOf()), confirmPage('Confirmed', '<h1>You are confirmed</h1><p>Thanks. You will hear from us soon.</p>'));   // the same page whether or not there was anything to confirm
    });

    // views, starts and per-field progress: batched beacons, no personal data
    app.post('/f/:ws/:slug/view', { bodyLimit: 16384, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
      const form = await loadBySlug(req.params.ws, req.params.slug); const b = req.body || {};
      if (!form || !form.ok) return reply.code(404).send({ ok: false });
      if (!readToken(b.t, form.ws, form, { anyVersion: true })) return reply.code(400).send({ ok: false, error: 'bad request' });
      const src = String(b.src || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40), dev = b.dev === 'phone' ? 'phone' : 'desktop';
      const vh = sha(salt() + '|' + (req.ip || '') + '|' + String(req.headers['user-agent'] || '')).slice(0, 24);
      if (b.k === 'view') {
        const first = (await pool.query('INSERT INTO form_visitors(workspace_id,form_id,day,vhash) VALUES($1,$2,CURRENT_DATE,$3) ON CONFLICT DO NOTHING', [form.ws, form.id, vh])).rowCount;
        await pool.query(`INSERT INTO form_views(workspace_id,form_id,day,source,device,views,uniques) VALUES($1,$2,CURRENT_DATE,$3,$4,1,$5) ON CONFLICT (workspace_id,form_id,day,source,device) DO UPDATE SET views=form_views.views+1, uniques=form_views.uniques+$5`, [form.ws, form.id, src, dev, first]);
        const vid = String(b.vid || '');
        if (/^[a-z0-9]{16,40}$/.test(vid)) await makeCtx(pool, form.ws).insertEvent({ type: 'form_viewed', props: { formId: form.id, formVersion: form.version, vid, source: src }, source: 'form' });
      } else if (b.k === 'start') {
        await pool.query(`INSERT INTO form_views(workspace_id,form_id,day,source,device,starts) VALUES($1,$2,CURRENT_DATE,$3,$4,1) ON CONFLICT (workspace_id,form_id,day,source,device) DO UPDATE SET starts=form_views.starts+1`, [form.ws, form.id, src, dev]);
      } else if (b.k === 'fields' && b.fields && typeof b.fields === 'object') {
        const names = new Map(form.fields.map(f => [f.name, f.id]));
        for (const [name, s] of Object.entries(b.fields).slice(0, 100)) {
          const fid = names.get(name); if (!fid || !s || typeof s !== 'object') continue;
          const n = x => Math.max(0, Math.min(5, Math.floor(Number(x) || 0)));
          await pool.query(`INSERT INTO form_field_stats(workspace_id,form_id,field,day,reached,filled,errors,ms) VALUES($1,$2,$3,CURRENT_DATE,$4,$5,$6,$7) ON CONFLICT (workspace_id,form_id,field,day) DO UPDATE SET reached=form_field_stats.reached+$4, filled=form_field_stats.filled+$5, errors=form_field_stats.errors+$6, ms=form_field_stats.ms+$7`,
            [form.ws, form.id, fid, n(s.r), n(s.f), n(s.e), Math.max(0, Math.min(600000, Math.floor(Number(s.ms) || 0)))]);
        }
      } else return reply.code(400).send({ ok: false });
      return reply.code(204).headers(BASE_HEADERS).send();
    });

    // the one public write
    app.post('/f/:ws/:slug/submit', { bodyLimit: 65536, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
      const form = await loadBySlug(req.params.ws, req.params.slug);
      if (!form || !form.ok) return reply.code(404).headers(BASE_HEADERS).send({ ok: false, error: 'not found' });
      const origin = req.headers.origin, host = req.headers['x-forwarded-host'] || req.headers.host;
      if (origin && origin !== 'null') { let oh = ''; try { oh = new URL(origin).host; } catch (e) { /* bad */ } if (oh !== host && form.embed.origins.indexOf(origin.toLowerCase()) < 0) return reply.code(403).send({ ok: false, error: 'forbidden' }); }
      const r = await accept(form, req);
      const wantsHtml = !/json/.test(String(req.headers['content-type'] || '')) && !/json/.test(String(req.headers.accept || ''));
      if (wantsHtml && r.status === 200) { const page = await renderPage(form, req, { done: r.body.next.message || form.confirmation.message }); return send(reply, 200, { ...BASE_HEADERS, 'Content-Security-Policy': page.csp, 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' }, page.html); }
      if (wantsHtml && r.status === 422) { const page = await renderPage(form, req, { errs: r.body.errors, vals: r.body.echo || {} }); return send(reply, 422, { ...BASE_HEADERS, 'Content-Security-Policy': page.csp, 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' }, page.html); }
      if (r.retryAfter) reply.header('Retry-After', String(r.retryAfter));
      delete r.body.echo;
      return reply.code(r.status).headers({ ...BASE_HEADERS, 'Cache-Control': 'no-store' }).send(r.body);
    });
  }

  async function isFull(form) {
    const s = form.settings;
    if (s.closeAt && new Date(s.closeAt + 'T23:59:59Z').getTime() < now()) return true;
    if (s.limit) { const n = (await pool.query("SELECT count(*)::int n FROM form_submissions WHERE workspace_id=$1 AND form_id=$2 AND status NOT IN ('spam','deleted')", [form.ws, form.id])).rows[0].n; if (n >= s.limit) return true; }
    return false;
  }
  // Flat urlencoded keys become structured answers (name__first, name__r0c1, repeated checkboxes).
  function answersFrom(form, body) {
    if (body && typeof body.answers === 'object' && body.answers && !Array.isArray(body.answers)) return body.answers;
    const out = {};
    for (const f of form.fields) {
      if (FL.DISPLAY[f.type]) continue;
      if (f.type === 'name') { const o = { first: body[f.name + '__first'], last: body[f.name + '__last'] }; if (o.first || o.last) out[f.name] = o; }
      else if (f.type === 'address') { const o = {}; ['line1', 'city', 'region', 'postcode', 'country'].forEach(k => { if (body[f.name + '__' + k]) o[k] = body[f.name + '__' + k]; }); if (Object.keys(o).length) out[f.name] = o; }
      else if (f.type === 'table') { const rows = []; for (let r = 0; r < f.rows; r++) { const row = f.columns.map((c, k) => body[f.name + '__r' + r + 'c' + k] || ''); if (row.some(Boolean)) rows.push(row); } if (rows.length) out[f.name] = rows; }
      else if (body[f.name] !== undefined) out[f.name] = body[f.name];
    }
    return out;
  }
  const maskEmail = e => { if (!e) return null; const [u, d] = String(e).split('@'); return (u ? u[0] : '') + '•••@' + (d || ''); };

  // The accept path. Returns { status, body, retryAfter? }. Everything a bot could learn is the same for every outcome that stores something.
  async function accept(form, req) {
    const ws = form.ws, b = req.body && typeof req.body === 'object' ? req.body : {};
    const tok = readToken(b._t || b.t, ws, form);
    if (!tok) {
      const old = readToken(b._t || b.t, ws, form, { anyVersion: true });
      return old ? { status: 409, body: { ok: false, error: 'This form was updated. Reload the page and send it again.' } } : { status: 400, body: { ok: false, error: 'Bad request' } };
    }
    if (now() - tok.at > TOKEN_TTL_MS) return { status: 400, body: { ok: false, error: 'This form expired. Reload the page and try again.' } };
    // per-form hourly cap (spam included): protects the owner's inbox and the database
    const hourly = (await pool.query("SELECT count(*)::int n FROM form_submissions WHERE workspace_id=$1 AND form_id=$2 AND at > now() - interval '1 hour'", [ws, form.id])).rows[0].n;
    if (hourly >= FORM_HOURLY) return { status: 429, retryAfter: 60, body: { ok: false, error: 'Too many submissions right now. Try again in a minute.' } };
    if (form.status === 'closed' || await isFull(form)) return { status: 410, body: { ok: false, error: form.settings.closedMessage } };
    const answersByName = answersFrom(form, b), hp = hpName(tok.nonce);
    const meta = cleanMeta(b._m || b.meta);
    const ipHash = hashIp(req.ip), uaHash = hashIp(req.headers['user-agent']);
    // known visitor (signed link): progressive profiling and prefill
    const pid0 = readPrefill(ws, b._p || b.p), known = await knownFor(ws, pid0);
    let vform = form;
    if (known && form.progressive.enabled) {
      const kv = {}; form.fields.forEach(f => { const v = valueFromProfile(f, known); if (v !== undefined) kv[f.name] = v; });
      const skip = new Set(FL.progressive(form, kv).skip);
      vform = Object.assign({}, form, { fields: form.fields.map(f => { if (!skip.has(f.id)) return f; if (answersByName[f.name] === undefined && kv[f.name] !== undefined) answersByName[f.name] = kv[f.name]; return Object.assign({}, f, { required: false }); }) });
    }
    const v = FL.validate(vform, answersByName);
    const spamWhy = (typeof b[hp] === 'string' && b[hp] !== '') || (typeof b.hp === 'string' && b.hp !== '') ? 'honeypot' : (now() - tok.at < MIN_MS ? 'too_fast' : null);
    const flat = JSON.stringify(v.values);
    const payloadHash = sha(form.id + '|' + flat);
    const dup = !spamWhy && (await pool.query("SELECT 1 FROM form_submissions WHERE workspace_id=$1 AND form_id=$2 AND payload_hash=$3 AND at > now() - interval '60 seconds' LIMIT 1", [ws, form.id, payloadHash])).rows[0];
    const why = spamWhy || (dup ? 'duplicate' : null);
    if (!why && !v.ok) {
      const echo = {}; Object.keys(answersByName).forEach(k => { if (typeof answersByName[k] === 'string') echo[k] = answersByName[k].slice(0, 300); });
      return { status: 422, body: { ok: false, errors: v.errors, messages: Object.fromEntries(Object.entries(v.errors).map(([k, c]) => [k, FL.MESSAGES[c] || FL.MESSAGES.format])), echo } };
    }
    const c = form.consent, granted = { email: !!(b._c_email || (b.consent && b.consent.email)), sms: !!(b._c_sms || (b.consent && b.consent.sms)) };
    if (!why && c.enabled && c.required && !granted.email && !granted.sms) return { status: 422, body: { ok: false, errors: { _consent: 'consent' }, messages: { _consent: FL.MESSAGES.consent } } };
    const id = uuid(), source = meta.utm.utm_source || (meta.referrer ? 'referral' : 'direct');
    const hiddenVals = {}; form.fields.forEach(f => { if (f.type === 'hidden' && v.values[f.name] !== undefined) hiddenVals[f.name] = v.values[f.name]; });
    const answers = Object.assign({}, v.values); Object.keys(hiddenVals).forEach(k => delete answers[k]);
    // spam is stored and never acted on
    if (why || !v.ok) {
      try {
        await pool.query(`INSERT INTO form_submissions(id,workspace_id,form_id,form_version,answers,hidden,meta,status,spam_reason,spam_score,source,nonce,payload_hash,ip_hash,ua_hash) VALUES($1,$2,$3,$4,$5,$6,$7,'spam',$8,$9,$10,$11,$12,$13,$14)`,
          [id, ws, form.id, form.version, JSON.stringify(answers), JSON.stringify(hiddenVals), JSON.stringify(meta), why || 'invalid', why === 'honeypot' ? 100 : 60, source, tok.nonce, payloadHash, ipHash, uaHash]);
      } catch (e) { if (e.code === '23505') return { status: 409, body: { ok: false, error: 'This form was already sent. Reload the page to send it again.' } }; throw e; }
      if (dp) dp.emit(ws, 'form.spam', { formId: form.id, submissionId: id, reason: why || 'invalid' });
      return { status: 200, body: { ok: true, id, next: nextOf(form, v.confirm) } };
    }
    // a real submission: identity, then consent, then the event
    const ctx = makeCtx(pool, ws);
    const client = await pool.connect();
    let out;
    try {
      await client.query('BEGIN');
      const emailField = form.fields.filter(f => f.type === 'email')[0], phoneField = form.fields.filter(f => f.type === 'phone')[0];
      const email = emailField && v.values[emailField.name] ? FL.normEmail(v.values[emailField.name]) : (known && known.email ? normEmail(known.email) : null);
      const phone = phoneField && v.values[phoneField.name] ? v.values[phoneField.name] : null;
      if (email) await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [ws + '|' + email]);   // two posts for one address take turns: one profile
      const cc = makeCtx(client, ws);
      const suppressed = {};
      if (email) suppressed.email = !!(await client.query('SELECT 1 FROM suppressions WHERE workspace_id=$1 AND channel=$2 AND address=$3', [ws, 'email', email])).rows[0];
      if (phone) suppressed.sms = !!(await client.query('SELECT 1 FROM suppressions WHERE workspace_id=$1 AND channel=$2 AND address=$3', [ws, 'sms', normPhone(phone)])).rows[0];
      let profile = null, created = false;
      if (email || phone) {
        if (email) profile = (await client.query('SELECT * FROM profiles WHERE workspace_id=$1 AND lower(email)=$2 LIMIT 1', [ws, email])).rows[0] || null;
        if (!profile && phone) profile = (await client.query('SELECT * FROM profiles WHERE workspace_id=$1 AND phone=$2 LIMIT 1', [ws, normPhone(phone)])).rows[0] || null;
      }
      if (!profile && known && pid0) profile = (await client.query('SELECT * FROM profiles WHERE workspace_id=$1 AND id=$2', [ws, pid0])).rows[0] || null;
      const before = profile ? Object.assign({}, profile.attrs || {}) : {}, after = {}, writes = {};
      // write rule: fill blanks only unless the form says overwrite; never overwrite with an empty value
      const attrs = {};
      form.fields.forEach(f => {
        if (FL.DISPLAY[f.type] || !f.map) return;
        const val = v.values[f.name]; if (val === undefined || val === '' || (Array.isArray(val) && !val.length) || f.map === 'email' || f.map === 'phone') return;
        if (form.settings.writeRule === 'overwrite' || before[f.map] === undefined || before[f.map] === null || before[f.map] === '') { attrs[f.map] = typeof val === 'object' ? JSON.stringify(val) : val; }
      });
      Object.assign(after, before, attrs); Object.keys(attrs).forEach(k => { writes[k] = { before: before[k] === undefined ? null : before[k], after: attrs[k] }; });
      if (!profile) {
        if (suppressed.email) { /* a suppressed address is not re-created as a subscriber; the submission is still recorded */ }
        else if (email || phone) { const pidNew = await cc.upsertProfile({ email, phone: phone ? normPhone(phone) : null, attrs, externalIds: {} }); profile = (await client.query('SELECT * FROM profiles WHERE id=$1', [pidNew])).rows[0]; created = true; }
      } else if (Object.keys(attrs).length || (email && !profile.email) || (phone && !profile.phone)) {
        await client.query('UPDATE profiles SET attrs=attrs||$3::jsonb, email=COALESCE(email,$4), phone=COALESCE(phone,$5), updated_at=now() WHERE workspace_id=$1 AND id=$2', [ws, profile.id, JSON.stringify(attrs), email || null, phone ? normPhone(phone) : null]);
      }
      const consent = [];
      const proofBase = { formId: form.id, formVersion: form.version, url: meta.page || null, ipHash, uaHash, at: new Date().toISOString(), lawful: c.lawful };
      if (profile && c.enabled) {
        for (const ch of ['email', 'sms']) {
          if (c.channels.indexOf(ch) < 0 || !granted[ch]) continue;
          const text = ch === 'sms' ? (c.smsText || FL.DEFAULT_SMS_TEXT) : (c.text || FL.DEFAULT_CONSENT_TEXT), addr = ch === 'sms' ? phone : email;
          if (!addr) continue;
          if (suppressed[ch]) { consent.push({ channel: ch, status: 'kept', note: 'No change.' }); continue; }   // suppression always wins; the visitor is told nothing different
          const status = c.doubleOptIn ? 'pending' : 'subscribed';
          await cc.logConsent({ profileId: profile.id, address: addr, channel: ch, status, source: 'form', proof: Object.assign({}, proofBase, { text, textHash: sha(text), channel: ch, topics: c.topics, version: form.version }) });
          consent.push({ channel: ch, status });
        }
      }
      // earlier anonymous activity with this visitor id joins the person
      let merged = 0;
      const vid = String(meta.vid || '');
      if (profile && /^[a-z0-9]{16,40}$/.test(vid)) merged = (await client.query("UPDATE events SET profile_id=$2 WHERE workspace_id=$1 AND profile_id IS NULL AND props->>'vid'=$3", [ws, profile.id, vid])).rowCount;
      await client.query(`INSERT INTO form_submissions(id,workspace_id,form_id,form_version,profile_id,email_norm,answers,hidden,meta,consent,effects,status,source,nonce,payload_hash,ip_hash,ua_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'new',$12,$13,$14,$15,$16)`,
        [id, ws, form.id, form.version, profile ? profile.id : null, email, JSON.stringify(answers), JSON.stringify(hiddenVals), JSON.stringify(Object.assign({}, meta, { dropped: v.dropped, vid: undefined })), JSON.stringify(consent),
          JSON.stringify({ profile: profile ? { id: profile.id, created, changed: writes } : null, suppressed: !!(suppressed.email || suppressed.sms), mergedAnonymousEvents: merged, consent, trigger: 'form_submitted', followUp: form.followUp.welcome ? 'welcome journey' : null }), source, tok.nonce, payloadHash, ipHash, uaHash]);
      if (profile && !(suppressed.email && !profile)) await cc.insertEvent({ profileId: profile.id, type: 'form_submitted', props: { formId: form.id, formVersion: form.version, source, submissionId: id }, source: 'form' });
      await client.query('COMMIT');
      out = { profile, email, consent, created, merged };
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch (x) { /* ignore */ }
      if (e.code === '23505') return { status: 409, body: { ok: false, error: 'This form was already sent. Reload the page to send it again.' } };
      throw e;
    } finally { client.release(); }
    // after the commit: webhook, confirmation mail, notification and autoreply. None of these can fail the submission.
    if (dp) dp.emit(ws, 'form.submitted', { formId: form.id, formVersion: form.version, submissionId: id, source, personId: out.profile ? out.profile.id : null });
    try { await followUp(form, req, id, out); } catch (e) { req.log && req.log.warn && req.log.warn('form follow-up failed: ' + e.message); }
    return { status: 200, body: { ok: true, id, next: nextOf(form, v.confirm) } };
  }
  const nextOf = (form, over) => { const c = over || (form.confirmation.kind === 'redirect' && form.confirmation.url ? { kind: 'redirect', value: form.confirmation.url } : { kind: 'message', value: form.confirmation.message }); return c.kind === 'redirect' ? { type: 'redirect', url: c.value } : { type: 'message', message: c.value }; };
  function cleanMeta(m) {
    if (typeof m === 'string') { try { m = JSON.parse(m); } catch (e) { m = {}; } }
    m = m && typeof m === 'object' ? m : {};
    const utm = {}; ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'].forEach(k => { const x = FL.txt(m.utm && m.utm[k], 100); if (x) utm[k] = x; });
    const url = x => { const s = String(x || '').slice(0, 300); return /^https?:\/\/[^\s<>"']+$/.test(s) ? s.split('#')[0] : ''; };
    return { utm, referrer: url(m.referrer), page: url(m.page), vid: /^[a-z0-9]{16,40}$/.test(String(m.vid || '')) ? m.vid : '', campaign: FL.txt(m.campaign, 60), message: FL.txt(m.message, 60), goal: FL.txt(m.goal, 60),
      device: m.device === 'phone' ? 'phone' : 'desktop', flags: [], ms: Math.max(0, Math.min(3600000, Math.floor(Number(m.ms) || 0))) };
  }
  // mail through whichever sender the workspace has connected; held in test mode (nothing real goes to a visitor while the workspace is in test sending)
  async function mail(ws, to, subject, text) {
    const w = (await pool.query('SELECT settings FROM workspaces WHERE id=$1', [ws])).rows[0];
    if (!w || (w.settings || {}).sendMode !== 'live') return 'held: the workspace is in test sending';
    if (!box || !connectors) return 'not sent: no email provider';
    const conns = (await pool.query("SELECT * FROM connections WHERE workspace_id=$1 AND status='connected'", [ws])).rows;
    const c = conns.find(x => { const p = connectors.get(x.provider); return p && (p.send || p.sendTest) && (!p.channels || p.channels.includes('email')); });
    if (!c) return 'not sent: no email provider connected';
    const p = connectors.get(c.provider), ctx = makeCtx(pool, ws);
    const r = await (p.send || p.sendTest)(ctx, credsOf(c), c.config || {}, { to, subject, body: text });
    return r && r.ok ? 'sent' : 'failed';
  }
  async function followUp(form, req, id, out) {
    const eff = {}, ws = form.ws;
    const origin = (process.env.PUBLIC_URL || ('https://' + (req.headers['x-forwarded-host'] || req.headers.host))).replace(/\/$/, '');
    for (const cs of out.consent) {
      if (cs.status !== 'pending' || !out.profile) continue;
      const exp = now() + 7 * 86400000, link = origin + '/f/' + ws + '/' + form.slug + '/confirm/' + confirmToken(ws, out.profile.id, cs.channel, exp);
      eff.confirmation = cs.channel === 'email' ? await mail(ws, out.email, 'Please confirm your sign-up', 'Confirm your sign-up to start getting messages from ' + (form.consent.sender || 'us') + ':\n\n' + link + '\n\nThis link works for 7 days. If this was not you, ignore this message.') : 'not sent: confirmation by text is not available yet';
    }
    if (form.followUp.notifyEmail) eff.notify = await mail(ws, form.followUp.notifyEmail, 'New response: ' + (form.title || form.id), 'Someone filled in “' + (form.title || form.id) + '”. Open it in Marketing Cloud to see the answers.');
    if (form.followUp.autoreplySubject && out.email && !out.consent.some(x => x.status === 'kept') ) eff.autoreply = await mail(ws, out.email, form.followUp.autoreplySubject, form.followUp.autoreplyBody || form.confirmation.message);
    if (Object.keys(eff).length) await pool.query("UPDATE form_submissions SET effects = effects || $3::jsonb WHERE workspace_id=$1 AND id=$2", [ws, id, JSON.stringify({ mail: eff })]);
  }

  /* ---------- the owner's API ---------- */
  function mountApi(api, { err, A }) {
    const csvCell = v => { let s = v === null || v === undefined ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v)); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const must = async (req) => { const f = await loadById(req.ws, req.params.id); if (!f) throw err(404, 'form not found'); return f; };
    const row = (r, reveal, form) => {
      const ans = Object.assign({}, r.answers || {});
      if (!reveal) form.fields.forEach(f => { if (ans[f.name] !== undefined && (f.type === 'email')) ans[f.name] = maskEmail(ans[f.name]); else if (ans[f.name] !== undefined && f.type === 'phone') ans[f.name] = String(ans[f.name]).replace(/\d(?=\d{2})/g, '•'); });
      return { id: r.id, formVersion: r.form_version, status: r.status, at: r.at, personId: r.profile_id, email: reveal ? r.email_norm : maskEmail(r.email_norm), answers: ans, hidden: r.hidden, source: r.source, meta: r.meta, consent: Array.isArray(r.consent) ? r.consent : [], effects: r.effects, spamReason: r.spam_reason };
    };
    api.get('/api/forms', async (req) => {
      const rows = (await pool.query(`SELECT DISTINCT ON (payload->>'id') payload->>'id' AS id, payload->>'slug' AS slug, type, seq FROM actions WHERE workspace_id=$1 AND type = ANY($2) ORDER BY payload->>'id', seq DESC`, [req.ws, FORM_TYPES])).rows;
      const cnt = (await pool.query("SELECT form_id, count(*) FILTER (WHERE status NOT IN ('spam','deleted'))::int AS submits, count(*) FILTER (WHERE status='spam')::int AS spam, count(*) FILTER (WHERE status='new')::int AS fresh FROM form_submissions WHERE workspace_id=$1 GROUP BY form_id", [req.ws])).rows;
      const by = new Map(cnt.map(c => [c.form_id, c]));
      return rows.map(r => ({ id: r.id, slug: r.slug, status: r.type === 'form/close' ? 'closed' : 'live', submits: (by.get(r.id) || {}).submits || 0, spam: (by.get(r.id) || {}).spam || 0, new: (by.get(r.id) || {}).fresh || 0 }));
    });
    api.get('/api/forms/:id', async (req) => { const f = await must(req); return { id: f.id, slug: f.slug, version: f.version, status: f.status, ok: f.ok, problems: FL.problems(f), review: FL.consentReview(f), definition: f }; });
    api.get('/api/forms/:id/submissions', async (req, reply) => {
      const form = await must(req), q = req.query || {}, limit = Math.min(Math.max(parseInt(q.limit) || 50, 1), 200), p = [req.ws, form.id];
      let w = 'workspace_id=$1 AND form_id=$2';
      if (q.status) { p.push(String(q.status)); w += ` AND status=$${p.length}`; } else w += " AND status <> 'deleted'";
      if (q.source) { p.push(String(q.source)); w += ` AND source=$${p.length}`; }
      if (q.from) { p.push(String(q.from)); w += ` AND at >= $${p.length}::timestamptz`; }
      if (q.to) { p.push(String(q.to)); w += ` AND at <= $${p.length}::timestamptz`; }
      if (q.q) { p.push('%' + String(q.q).toLowerCase() + '%'); w += ` AND (lower(answers::text) LIKE $${p.length} OR lower(coalesce(email_norm,'')) LIKE $${p.length})`; }
      if (q.field && q.value) { p.push(String(q.field)); p.push(String(q.value)); w += ` AND answers->>$${p.length - 1} = $${p.length}`; }
      const reveal = q.reveal === '1' && req.role === 'owner';
      if (q.format === 'csv') {
        const rows = (await pool.query(`SELECT * FROM form_submissions WHERE ${w} ORDER BY at DESC, id LIMIT 5000`, p)).rows;
        const names = form.fields.filter(f => !FL.DISPLAY[f.type]).map(f => f.name), head = ['id', 'at', 'status', 'form_version', 'person', ...names, 'meta_utm_source', 'meta_utm_medium', 'meta_utm_campaign', 'meta_page', 'meta_referrer', 'consent'];
        const lines = [head.join(',')].concat(rows.map(r0 => { const r = row(r0, reveal, form); return [r.id, new Date(r.at).toISOString(), r.status, r.formVersion, r.email, ...names.map(n => (r.answers[n] !== undefined ? r.answers[n] : r.hidden[n])), (r.meta.utm || {}).utm_source, (r.meta.utm || {}).utm_medium, (r.meta.utm || {}).utm_campaign, r.meta.page, r.meta.referrer, (r.consent || []).map(c => c.channel + ':' + c.status).join(' ')].map(csvCell).join(','); }));
        await A(req, 'form.export', form.id, 'Exported ' + rows.length + ' submissions');
        return reply.type('text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="' + form.slug + '-submissions.csv"').send(lines.join('\n') + '\n');
      }
      if (q.cursor) { const c = String(q.cursor).split('|'); p.push(c[0]); p.push(c[1] || ''); w += ` AND (at, id::text) < ($${p.length - 1}::timestamptz, $${p.length})`; }
      const rows = (await pool.query(`SELECT * FROM form_submissions WHERE ${w} ORDER BY at DESC, id DESC LIMIT ${limit + 1}`, p)).rows;
      const page = rows.slice(0, limit);
      if (reveal) await A(req, 'form.reveal', form.id, 'Viewed ' + page.length + ' unmasked submissions');
      return { items: page.map(r => row(r, reveal, form)), next: rows.length > limit ? new Date(page[page.length - 1].at).toISOString() + '|' + page[page.length - 1].id : null };
    });
    api.patch('/api/forms/:id/submissions/:sid', async (req) => {
      const form = await must(req), st = (req.body || {}).status;
      if (!['new', 'handled', 'spam'].includes(st)) throw err(400, 'status must be new, handled or spam');
      if (!UUID.test(req.params.sid)) throw err(404, 'submission not found');
      const cur = (await pool.query('SELECT * FROM form_submissions WHERE workspace_id=$1 AND form_id=$2 AND id=$3', [req.ws, form.id, req.params.sid])).rows[0];
      if (!cur || cur.status === 'deleted') throw err(404, 'submission not found');
      // restoring a false positive acts once: the person, consent and event are created now, exactly as if it had arrived clean
      let restored = null;
      if (cur.status === 'spam' && st !== 'spam') restored = await restoreSpam(form, cur, req);
      await pool.query('UPDATE form_submissions SET status=$3, spam_reason=CASE WHEN $3=\'spam\' THEN COALESCE(spam_reason,\'marked by hand\') ELSE NULL END WHERE workspace_id=$1 AND id=$2', [req.ws, cur.id, st]);
      await A(req, 'form.submission', cur.id, 'Marked ' + st);
      return { ok: true, status: st, restored };
    });
    api.delete('/api/forms/:id/submissions/:sid', async (req) => {
      const form = await must(req);
      if (!UUID.test(req.params.sid)) throw err(404, 'submission not found');
      const r = await pool.query("UPDATE form_submissions SET status='deleted', answers='{}', hidden='{}', meta='{}', email_norm=NULL, effects='{}', consent='[]' WHERE workspace_id=$1 AND form_id=$2 AND id=$3 AND status <> 'deleted'", [req.ws, form.id, req.params.sid]);
      if (!r.rowCount) throw err(404, 'submission not found');
      await A(req, 'form.delete', req.params.sid, 'Erased the answers of one submission');
      return { ok: true };
    });
    api.get('/api/forms/:id/analytics', async (req) => {
      const form = await must(req), q = req.query || {};
      const from = /^\d{4}-\d{2}-\d{2}$/.test(String(q.from)) ? q.from : new Date(now() - 29 * 86400000).toISOString().slice(0, 10), to = /^\d{4}-\d{2}-\d{2}$/.test(String(q.to)) ? q.to : new Date(now()).toISOString().slice(0, 10);
      const v = (await pool.query('SELECT day::text, source, device, views, uniques, starts FROM form_views WHERE workspace_id=$1 AND form_id=$2 AND day BETWEEN $3 AND $4 ORDER BY day', [req.ws, form.id, from, to])).rows;
      const s = (await pool.query("SELECT at::date::text AS day, source, status, count(*)::int n, count(*) FILTER (WHERE profile_id IS NOT NULL AND (effects->'profile'->>'created')='true')::int fresh FROM form_submissions WHERE workspace_id=$1 AND form_id=$2 AND at::date BETWEEN $3 AND $4 GROUP BY 1,2,3", [req.ws, form.id, from, to])).rows;
      const f = (await pool.query('SELECT field, sum(reached)::int reached, sum(filled)::int filled, sum(errors)::int errors, sum(ms)::bigint ms FROM form_field_stats WHERE workspace_id=$1 AND form_id=$2 AND day BETWEEN $3 AND $4 GROUP BY field', [req.ws, form.id, from, to])).rows;
      const views = v.reduce((a, r) => a + r.views, 0), uniques = v.reduce((a, r) => a + r.uniques, 0), starts = v.reduce((a, r) => a + r.starts, 0);
      const good = s.filter(r => r.status !== 'spam' && r.status !== 'deleted'), submits = good.reduce((a, r) => a + r.n, 0), spam = s.filter(r => r.status === 'spam').reduce((a, r) => a + r.n, 0), fresh = good.reduce((a, r) => a + r.fresh, 0);
      const byDay = {}; v.forEach(r => { byDay[r.day] = byDay[r.day] || { day: r.day, views: 0, starts: 0, submits: 0 }; byDay[r.day].views += r.views; byDay[r.day].starts += r.starts; });
      good.forEach(r => { byDay[r.day] = byDay[r.day] || { day: r.day, views: 0, starts: 0, submits: 0 }; byDay[r.day].submits += r.n; });
      const bySource = {}; good.forEach(r => { bySource[r.source || 'direct'] = (bySource[r.source || 'direct'] || 0) + r.n; });
      const names = new Map(form.fields.map(x => [x.id, x]));
      const fields = f.map(x => { const fd = names.get(x.field); return { field: x.field, name: fd ? fd.name : x.field, label: fd ? fd.label : x.field, reached: x.reached, filled: x.filled, errors: x.errors, avgSeconds: x.reached ? Math.round(Number(x.ms) / x.reached / 100) / 10 : null, leaveRate: x.reached ? Math.round((1 - x.filled / x.reached) * 1000) / 1000 : null }; }).sort((a, b) => (b.leaveRate || 0) - (a.leaveRate || 0));
      return { from, to, views, uniqueViews: uniques, starts, submits, spam, conversion: views ? Math.round((submits / views) * 10000) / 10000 : null, newPeople: fresh, knownPeople: submits - fresh,
        spamRate: submits + spam ? Math.round((spam / (submits + spam)) * 1000) / 1000 : 0, note: 'Conversion is submits divided by views. API submits count as submits, not views.', byDay: Object.values(byDay).sort((a, b) => (a.day < b.day ? -1 : 1)), bySource, fields };
    });
    // dry run: what a submission would do, writing nothing
    api.post('/api/forms/:id/test-submit', async (req) => {
      const form = await must(req), b = req.body || {}, v = FL.validate(form, answersFrom(form, b));
      const email = form.fields.filter(f => f.type === 'email').map(f => v.values[f.name]).filter(Boolean)[0];
      const existing = email ? (await pool.query('SELECT id FROM profiles WHERE workspace_id=$1 AND lower(email)=$2 LIMIT 1', [req.ws, email])).rows[0] : null;
      const sup = email ? !!(await pool.query('SELECT 1 FROM suppressions WHERE workspace_id=$1 AND channel=$2 AND address=$3', [req.ws, 'email', email])).rows[0] : false;
      const writes = {}; form.fields.forEach(f => { if (f.map && v.values[f.name] !== undefined && v.values[f.name] !== '' && f.map !== 'email' && f.map !== 'phone') writes[f.map] = v.values[f.name]; });
      return { wrote: false, valid: v.ok, errors: v.errors, dropped: v.dropped, person: email ? (existing ? 'would update the person' : 'would create a person') : 'no email: contact-only', suppressed: sup, attributes: writes,
        consent: form.consent.enabled ? form.consent.channels.map(ch => ({ channel: ch, would: form.consent.doubleOptIn ? 'record pending until confirmed' : 'record consent if the box is ticked' })) : [], events: ['form_submitted'], confirmation: nextOf(form, v.confirm) };
    });
    api.get('/api/forms/:id/prefill-link', async (req) => {
      const form = await must(req), pid = String((req.query || {}).person || '');
      if (!UUID.test(pid)) throw err(400, 'person must be a profile id');
      const base = (process.env.PUBLIC_URL || ('https://' + (req.headers['x-forwarded-host'] || req.headers.host))).replace(/\/$/, '');
      return { url: base + '/f/' + req.ws + '/' + form.slug + '?p=' + prefillToken(req.ws, pid) };
    });
  }
  async function restoreSpam(form, cur, req) {
    const email = cur.email_norm, ctx = makeCtx(pool, form.ws);
    const answers = cur.answers || {};
    const em = form.fields.filter(f => f.type === 'email').map(f => answers[f.name]).filter(Boolean)[0] || email;
    let pid = null;
    if (em) pid = await ctx.upsertProfile({ email: em, attrs: {} });
    if (pid) await ctx.insertEvent({ profileId: pid, type: 'form_submitted', props: { formId: form.id, formVersion: cur.form_version, source: cur.source, submissionId: cur.id, restored: true }, source: 'form' });
    await pool.query('UPDATE form_submissions SET profile_id=$3, email_norm=$4 WHERE workspace_id=$1 AND id=$2', [form.ws, cur.id, pid, em ? FL.normEmail(em) : null]);
    return { personId: pid, event: pid ? 'form_submitted' : null };
  }

  /* ---------- retention ---------- */
  // Answers older than the form's retention are erased (rows kept as counts only); spam older than 30 days goes. Profile consent history is untouched.
  async function applyRetention(ws) {
    const where = ws ? 'WHERE workspace_id=$1' : '';
    const forms = (await pool.query(`SELECT workspace_id, id, definition FROM forms ${where}`, ws ? [ws] : [])).rows;
    const out = { expired: 0, spam: 0 };
    for (const f of forms) {
      const days = ((f.definition || {}).settings || {}).retentionDays || 365;
      out.expired += (await pool.query("UPDATE form_submissions SET status='expired', answers='{}', hidden='{}', meta='{}', email_norm=NULL, effects='{}' WHERE workspace_id=$1 AND form_id=$2 AND at < now() - ($3 || ' days')::interval AND status NOT IN ('expired','deleted','spam')", [f.workspace_id, f.id, String(days)])).rowCount;
    }
    out.spam = (await pool.query(`DELETE FROM form_submissions WHERE status='spam' AND at < now() - interval '${SPAM_DAYS} days' ${ws ? 'AND workspace_id=$1' : ''}`, ws ? [ws] : [])).rowCount;
    if (out.expired || out.spam) await pool.query('INSERT INTO audit_log(workspace_id,actor,action,target,summary) VALUES($1,$2,$3,$4,$5)', [ws || null, 'system', 'forms.retention', null, `Erased answers of ${out.expired} submission(s) and ${out.spam} spam row(s)`]);
    return out;
  }
  return { mountPublic, mountApi, applyRetention, prefillToken, readPrefill, mintToken, readToken, hpName, loadBySlug, confirmToken, FORM_JS, accept };
}
module.exports = { create, FL, esc, CSS };
