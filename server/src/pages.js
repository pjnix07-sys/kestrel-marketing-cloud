'use strict';
// Public landing pages: GET /p/:ws/:slug (docs/GAPS-PLAN.md Phase 4, lane C).
// The latest landing/publish or landing/unpublish action for the slug in the workspace's action log decides what is live. The snapshot in
// the log is written by the browser, so nothing in it is trusted: it is rebuilt field by field below (same limits as js/core/landing.js),
// every string is HTML-escaped, links must be https, and the page is sent with a CSP that allows no script, no network and only its own style.
// Content studio (Phase 5b): a snapshot may also carry custom code, snapshot.custom = { html, css, js } (user-written or studio-rendered).
// That code is the user's own and is not escaped; instead the page is served with a CSP `sandbox` (no allow-same-origin) so the document
// has an opaque origin and can never read the API, the app, cookies or storage of any origin. Pages without custom code keep the strict CSP.
const crypto = require('crypto');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/;
const HREF = /^https:\/\/[A-Za-z0-9][A-Za-z0-9.-]*(:\d{1,5})?([/?#][^\s<>"'`\\]*)?$/;
const CTRL = /[\u0000-\u001f\u007f\u2028\u2029]/g;
const LIM = { blocks: 12, headline: 120, sub: 300, cta: 30, href: 300, title: 80, items: 8, name: 80, offer: 200, code: 30, ends: 40, q: 120, a: 400, signoff: 200 };

const STYLE = `*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f4f6f0;color:#112019}
main{max-width:720px;margin:0 auto;padding:32px 20px 48px}section{padding:24px 0;border-top:1px solid #b4c0b5}section:first-child{border-top:0}
h1{font-size:34px;line-height:1.15;margin:0 0 12px}h2{font-size:20px;margin:0 0 12px}p{margin:0 0 12px}
.btn{display:inline-block;background:#1f5c46;color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:2px}
.grid{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px}
.grid li{border:1px solid #b4c0b5;padding:14px;background:#fff}.grid a{color:inherit;text-decoration:none;font-weight:600}.price{display:block;color:#53645a;font-weight:400}
.formframe{width:100%;min-height:420px;border:0;display:block}.offer{background:#d5e4da;padding:16px 20px}.code{font-family:ui-monospace,monospace;font-weight:700;letter-spacing:.04em}
dt{font-weight:600;margin-top:12px}dd{margin:4px 0 0}.sign{color:#2f4137}footer{margin-top:32px;font-size:13px;color:#53645a}
@media (prefers-color-scheme:dark){body{background:#0f1612;color:#e7ebe3}section{border-color:#3a4a41}.grid li{background:#17211b;border-color:#3a4a41}.offer{background:#1f3a2e}.btn{background:#6fbf9a;color:#0f1612}.price,footer,.sign{color:#a8b8ad}}`;
const STYLE_HASH = "'sha256-" + crypto.createHash('sha256').update(STYLE, 'utf8').digest('base64') + "'";
const CSP = `default-src 'none'; style-src ${STYLE_HASH}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'`;
// Custom-code pages: scripts and styles may run, but only inside an opaque-origin sandbox (no allow-same-origin, no forms, no top
// navigation, no modals); nobody can frame them. Subresources must be https or inline.
/* P8-C */ const FORM_CSP = CSP + "; frame-src 'self'";   // a page with a form block may frame our own /f/ form page and nothing else
const CODE_CSP = "sandbox allow-scripts allow-popups-to-escape-sandbox; default-src 'self' 'unsafe-inline' https:; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'";
const CODE_LIM = { html: 200000, css: 100000, js: 100000 };
const BASE_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cross-Origin-Resource-Policy': 'same-origin' };
const CODE_HEADERS = { ...BASE_HEADERS, 'Content-Security-Policy': CODE_CSP };
const HEADERS = { 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cross-Origin-Resource-Policy': 'same-origin' };

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/`/g, '&#96;');
const txt = (v, max) => (typeof v === 'string' ? v : '').replace(CTRL, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const href = v => { const h = typeof v === 'string' ? v.trim() : ''; return h.length <= LIM.href && HREF.test(h) ? h : ''; };

// Rebuild a snapshot from whitelisted fields only; returns { title, blocks } or null.
function clean(snap) {
  if (!snap || typeof snap !== 'object') return null;
  const custom = cleanCustom(snap.custom);
  if (!Array.isArray(snap.blocks) && !custom) return null;
  const title = txt(snap.title, LIM.title); if (!title) return null;
  const blocks = [];
  for (const b of (Array.isArray(snap.blocks) ? snap.blocks : []).slice(0, LIM.blocks)) {
    if (!b || typeof b !== 'object') continue;
    if (b.type === 'hero') {
      const c = b.cta && typeof b.cta === 'object' ? b.cta : {};
      const h = txt(b.headline, LIM.headline);
      if (h) blocks.push({ type: 'hero', headline: h, sub: txt(b.sub, LIM.sub), cta: { label: txt(c.label, LIM.cta), href: href(c.href) } });
    } else if (b.type === 'products' && Array.isArray(b.items)) {
      const items = b.items.slice(0, LIM.items).filter(i => i && typeof i === 'object' && txt(i.name, LIM.name))
        .map(i => ({ name: txt(i.name, LIM.name), price: Number.isFinite(i.price) && i.price >= 0 && i.price <= 100000 ? Math.round(i.price * 100) / 100 : null, href: href(i.href) }));
      if (items.length) blocks.push({ type: 'products', title: txt(b.title, LIM.title), items });
    } else if (b.type === 'offer') {
      const t = txt(b.text, LIM.offer), code = txt(b.code, LIM.code);
      if (t) blocks.push({ type: 'offer', text: t, code: /^[A-Za-z0-9_-]*$/.test(code) ? code : '', ends: txt(b.ends, LIM.ends) });
    } else if (b.type === 'faq' && Array.isArray(b.items)) {
      const items = b.items.slice(0, LIM.items).filter(i => i && typeof i === 'object' && txt(i.q, LIM.q) && txt(i.a, LIM.a)).map(i => ({ q: txt(i.q, LIM.q), a: txt(i.a, LIM.a) }));
      if (items.length) blocks.push({ type: 'faq', title: txt(b.title, LIM.title), items });
    } else if (b.type === 'form') {   /* P8-C: a form shown inside the page, as an iframe to our own /f/ page (the form has its own CSP and its own submit) */
      const slug = typeof b.slug === 'string' && SLUG.test(b.slug) ? b.slug : '';
      if (slug) blocks.push({ type: 'form', slug, formId: txt(b.formId, 40), title: txt(b.title, LIM.title) });
    } else if (b.type === 'signoff') {
      const t = txt(b.text, LIM.signoff);
      if (t) blocks.push({ type: 'signoff', text: t });
    }
  }
  return blocks.length || custom ? { title, blocks, custom } : null;
}
// Custom code: three strings within size limits, or null. Nothing inside is trusted; the sandbox is what contains it.
function cleanCustom(c) {
  if (!c || typeof c !== 'object') return null;
  const out = {};
  for (const k of ['html', 'css', 'js']) {
    const v = typeof c[k] === 'string' ? c[k].replace(/\u0000/g, '') : '';
    if (v.length > CODE_LIM[k]) return null;
    out[k] = v;
  }
  return out.html.trim() || out.css.trim() || out.js.trim() ? out : null;
}

function blockHtml(b, ws) {
  if (b.type === 'hero') {
    return `<section><h1>${esc(b.headline)}</h1>${b.sub ? `<p>${esc(b.sub)}</p>` : ''}${b.cta.label && b.cta.href ? `<p><a class="btn" href="${esc(b.cta.href)}" rel="noopener noreferrer">${esc(b.cta.label)}</a></p>` : ''}</section>`;
  }
  if (b.type === 'products') {
    return `<section>${b.title ? `<h2>${esc(b.title)}</h2>` : ''}<ul class="grid">${b.items.map(i => {
      const name = i.href ? `<a href="${esc(i.href)}" rel="noopener noreferrer">${esc(i.name)}</a>` : `<span>${esc(i.name)}</span>`;
      return `<li>${name}${i.price === null ? '' : `<span class="price">$${esc(i.price.toFixed(2))}</span>`}</li>`;
    }).join('')}</ul></section>`;
  }
  if (b.type === 'offer') return `<section><div class="offer"><p><strong>${esc(b.text)}</strong></p>${b.code ? `<p>Use code <span class="code">${esc(b.code)}</span></p>` : ''}${b.ends ? `<p>${esc(b.ends)}</p>` : ''}</div></section>`;
  if (b.type === 'faq') return `<section>${b.title ? `<h2>${esc(b.title)}</h2>` : ''}<dl>${b.items.map(i => `<dt>${esc(i.q)}</dt><dd>${esc(i.a)}</dd>`).join('')}</dl></section>`;
  if (b.type === 'form') return `<section>${b.title ? `<h2>${esc(b.title)}</h2>` : ''}<iframe class="formframe" src="/f/${esc(ws)}/${esc(b.slug)}?e=1" title="${esc(b.title || 'Form')}" loading="lazy" referrerpolicy="no-referrer"></iframe></section>`;   /* P8-C */
  return `<section><p class="sign">${esc(b.text)}</p></section>`;
}

function render(page, wsName, ws) {
  const c = page.custom;
  if (c) {   // the escaped blocks (if any) first, then the user's own markup, styles and script; only the sandbox CSP contains it
    const css = c.css.replace(/<\/style/gi, '<\\/style'), js = c.js.replace(/<\/script/gi, '<\\/script');
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>${esc(page.title)}</title>${page.blocks.length ? `<style>${STYLE}</style>` : ''}${css ? `<style data-custom>${css}</style>` : ''}</head><body>${page.blocks.length ? `<main>${page.blocks.map(b => blockHtml(b, ws)).join('')}</main>` : ''}${c.html}${js ? `<script>${js}</script>` : ''}</body></html>`;
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>${esc(page.title)}</title><style>${STYLE}</style></head><body><main>${page.blocks.map(b => blockHtml(b, ws)).join('')}<footer>${esc(wsName)}</footer></main></body></html>`;
}
const NOT_FOUND = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Page not found</title></head><body><p>This page is not available.</p></body></html>';

function mount(app, { pool }) {
  app.get('/p/:ws/:slug', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { ws, slug } = req.params;
    reply.headers(HEADERS);   // replaced below with the sandbox headers once we know the page carries custom code
    const gone = () => reply.code(404).type('text/html; charset=utf-8').header('Cache-Control', 'no-store').send(NOT_FOUND);
    if (!UUID.test(ws) || !SLUG.test(slug)) return gone();
    const r = await pool.query("SELECT type, payload FROM actions WHERE workspace_id=$1 AND type IN ('landing/publish','landing/unpublish') AND payload->>'slug'=$2 ORDER BY seq DESC LIMIT 1", [ws, slug]);
    const row = r.rows[0];
    if (!row || row.type !== 'landing/publish') return gone();
    const page = clean(row.payload && row.payload.snapshot);
    if (!page) return gone();
    const w = (await pool.query('SELECT name FROM workspaces WHERE id=$1', [ws])).rows[0];
    if (!w) return gone();
    if (page.custom) reply.headers(CODE_HEADERS);
    else if (page.blocks.some(b => b.type === 'form')) reply.headers({ ...HEADERS, 'Content-Security-Policy': FORM_CSP });   /* P8-C */
    return reply.code(200).type('text/html; charset=utf-8').header('Cache-Control', 'public, max-age=60').send(render(page, w.name, ws));
  });
}
module.exports = { mount, clean, render, CSP, CODE_CSP, blockHtml, STYLE, esc, txt, LIM, BASE_HEADERS /* P8-E: sites reuse the section renderer */ };
