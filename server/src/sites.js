'use strict';
// Public sites (P8-E): GET /s/:ws/:slug/<path>, /sitemap.xml, /robots.txt and the draft preview at /s/:ws/:slug/_preview/:token/<path>.
// The log decides what is live: the newest site/publish, site/restore or site/unpublish for the slug, or a site/schedule whose time has come
// (payload.atMs <= now; a later schedule with atTick null cancels the earlier ones). The snapshot in the log is written by the browser, so nothing in it
// is trusted: it is rebuilt field by field (same section limits as pages.js), every string is escaped, links are https or a path on the same site, and
// the page is sent with a CSP that allows no script and no network, only its own style (hashed per response) and, when a form is on the page, our own /f/ frame.
// Motion is CSS only (fade or slide on enter, hover states) and is switched off by prefers-reduced-motion. A draft preview is never indexed.
// Counters: one row per site, path, day, source and test variant (site_hits). No cookies, no visitor ids, no addresses are kept.
const crypto = require('crypto');
const pages = require('./pages');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/;
const TOKEN = /^pv[0-9a-f]{16}$/;
const PATH = /^(\/[a-z0-9][a-z0-9-]{0,59}){1,4}$/;
const HTTPS = /^https:\/\/[A-Za-z0-9][A-Za-z0-9.-]*(:\d{1,5})?([/?#][^\s<>"'`\\]*)?$/;
const PLACE = 'https://s.invalid';
const LIM = { pages: 400, links: 12, redirects: 200, comps: 20 };
const { esc, txt } = pages;
const MOTION = { fade: 'fx-fade', slide: 'fx-slide' };

const SITE_CSS = `header.sh{display:flex;flex-wrap:wrap;gap:8px 20px;align-items:center;justify-content:space-between;padding:12px 20px;border-bottom:1px solid #b4c0b5;background:inherit}header.sh.sticky{position:sticky;top:0;z-index:5}
.sb{font-weight:700;color:inherit;text-decoration:none}nav ul{display:flex;flex-wrap:wrap;gap:4px 16px;list-style:none;margin:0;padding:0}nav a,footer a{color:inherit;display:inline-block;padding:6px 0}nav a:hover,footer a:hover{text-decoration:underline}
footer.sf{max-width:720px;margin:0 auto;padding:16px 20px 40px;font-size:14px}footer.sf ul{display:flex;flex-wrap:wrap;gap:4px 16px;list-style:none;margin:8px 0 0;padding:0}
.ribbon{position:sticky;top:0;z-index:9;background:#7a4b00;color:#fff;text-align:center;padding:6px 12px;font-weight:600}
.cmp{padding:20px;border:1px solid #b4c0b5}.cmp-outline .btn{background:transparent;color:inherit;border:2px solid currentColor}.cmp-quiet{border:0;background:#d5e4da}.cmp-quiet .btn{background:transparent;color:inherit;padding-left:0;text-decoration:underline}
@keyframes fxf{from{opacity:0}to{opacity:1}}@keyframes fxs{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}.fx-fade{animation:fxf .5s ease both}.fx-slide{animation:fxs .5s ease both}
.btn{transition:opacity .15s}.btn:hover{opacity:.88}a:focus-visible{outline:2px solid currentColor;outline-offset:2px}@media (prefers-reduced-motion:reduce){.fx-fade,.fx-slide{animation:none}.btn{transition:none}}
@media (prefers-color-scheme:dark){header.sh{border-color:#3a4a41}.cmp{border-color:#3a4a41}.cmp-quiet{background:#1f3a2e}.ribbon{background:#c58a2d;color:#0f1612}}`;

const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const sitePath = p => (typeof p === 'string' && (p === '/' || PATH.test(p)) ? p : null);
const norm = (v, max) => txt(v, max);

// An internal link becomes a placeholder https address while the shared section cleaner runs, then goes back to a path.
const toPlace = h => (typeof h === 'string' && h.charAt(0) === '/' && h.charAt(1) !== '/' ? PLACE + h : h);
const fromPlace = h => (typeof h === 'string' && h.indexOf(PLACE) === 0 ? (sitePath(h.slice(PLACE.length) || '/') || '') : h);
function cleanSection(b, comps) {
  if (!isObj(b)) return null;
  const id = typeof b.id === 'string' && /^b\d{1,3}$/.test(b.id) ? b.id : null, fx = MOTION[b.fx] ? b.fx : '';
  if (b.type === 'component') {
    const c = comps.find(x => x.id === b.componentId); if (!c) return null;
    const v = c.variants.find(x => x.id === b.variant) || c.variants[0];
    const href = txt(b.href, 300) || c.href, ok = HTTPS.test(href) || sitePath(href);
    return { type: 'component', id, fx, title: txt(b.title, 80) || c.title, body: txt(b.body, 300) || c.body, button: txt(b.button, 30) || c.button, href: ok ? href : '', style: v ? v.style : 'primary' };
  }
  const copy = JSON.parse(JSON.stringify(b));
  if (copy.cta && isObj(copy.cta)) copy.cta.href = toPlace(copy.cta.href);
  if (Array.isArray(copy.items)) copy.items.forEach(i => { if (isObj(i)) i.href = toPlace(i.href); });
  const r = pages.clean({ title: 'x', blocks: [copy] });
  const o = r && r.blocks[0]; if (!o) return null;
  if (o.cta) o.cta.href = fromPlace(o.cta.href);
  if (o.items && o.type === 'products') o.items.forEach(i => { i.href = fromPlace(i.href); });
  o.id = id; o.fx = fx; return o;
}
function cleanLinks(list) {
  const out = [];
  (Array.isArray(list) ? list : []).slice(0, LIM.links).forEach(l => {
    if (!isObj(l)) return; const label = norm(l.label, 40); if (!label) return;
    const p = sitePath(l.path), h = typeof l.href === 'string' ? l.href.trim() : '';
    if (p) out.push({ label, path: p }); else if (HTTPS.test(h) && h.length <= 300) out.push({ label, href: h });
  });
  return out;
}
function cleanSeo(s) {
  s = isObj(s) ? s : {};
  const url = v => { const t = norm(v, 300); return HTTPS.test(t) ? t : ''; };
  return { title: norm(s.title, 120), description: norm(s.description, 300), canonical: url(s.canonical), noindex: !!s.noindex, ogImage: url(s.ogImage) };
}
// A published bundle, rebuilt from whitelisted fields; null when there is nothing servable.
function cleanBundle(b) {
  if (!isObj(b) || !Array.isArray(b.pages)) return null;
  const comps = (Array.isArray(b.components) ? b.components : []).slice(0, LIM.comps).filter(isObj).map(c => ({
    id: typeof c.id === 'string' && /^cm\d{1,3}$/.test(c.id) ? c.id : '', title: norm(c.title, 80), body: norm(c.body, 300), button: norm(c.button, 30),
    href: (() => { const h = norm(c.href, 300); return HTTPS.test(h) || sitePath(h) ? h : ''; })(),
    variants: (Array.isArray(c.variants) ? c.variants : []).slice(0, 6).filter(isObj).map(v => ({ id: typeof v.id === 'string' && /^v\d{1,2}$/.test(v.id) ? v.id : 'v1', style: ['primary', 'outline', 'quiet'].includes(v.style) ? v.style : 'primary' })) })).filter(c => c.id && c.variants.length);
  const seen = {}, out = [];
  b.pages.slice(0, LIM.pages).forEach(p => {
    if (!isObj(p)) return; const path = sitePath(p.path), title = norm(p.title, 80);
    if (!path || !title || seen[path]) return; seen[path] = 1;
    const blocks = (Array.isArray(p.blocks) ? p.blocks : []).slice(0, 12).map(x => cleanSection(x, comps)).filter(Boolean);
    const bp = {};
    ['tablet', 'phone'].forEach(d => {
      const o = isObj(p.bp) && isObj(p.bp[d]) ? p.bp[d] : null; if (!o) return; const e = {};
      const hide = (Array.isArray(o.hide) ? o.hide : []).filter(x => typeof x === 'string' && /^b\d{1,3}$/.test(x)).slice(0, 12); if (hide.length) e.hide = hide;
      if (o.columns === 1 || o.columns === 2) e.columns = o.columns; if (o.small) e.small = true; if (Object.keys(e).length) bp[d] = e;
    });
    const page = { path, title, seo: cleanSeo(p.seo), blocks, bp };
    if (isObj(p.test) && /^ts\d{1,3}$/.test(p.test.id) && typeof p.test.blockId === 'string' && /^b\d{1,3}$/.test(p.test.blockId)) {
      page.test = { id: p.test.id, split: Math.min(90, Math.max(10, Math.round(+p.test.split || 50))), blockId: p.test.blockId, headline: norm(p.test.headline, 120), cta: norm(p.test.cta, 30) };
    }
    out.push(page);
  });
  if (!out.length) return null;
  const pa = isObj(b.parts) ? b.parts : {}, h = isObj(pa.header) ? pa.header : {}, f = isObj(pa.footer) ? pa.footer : {}, seenR = {}, redirects = [];
  (Array.isArray(b.redirects) ? b.redirects : []).slice(0, LIM.redirects).forEach(r => { if (isObj(r) && PATH.test(r.from) && sitePath(r.to) && r.from !== r.to && !seenR[r.from]) { seenR[r.from] = 1; redirects.push({ from: r.from, to: r.to }); } });
  return { name: norm(b.name, 60) || 'Site', slug: SLUG.test(b.slug) ? b.slug : '', parts: { header: { brand: norm(h.brand, 40), sticky: h.sticky !== false, links: cleanLinks(h.links) }, footer: { text: norm(f.text, 200), links: cleanLinks(f.links) } }, pages: out, redirects, components: comps };
}

function componentHtml(b) {
  return `<section class="cmp cmp-${esc(b.style)}">${b.title ? `<h2>${esc(b.title)}</h2>` : ''}${b.body ? `<p>${esc(b.body)}</p>` : ''}${b.button && b.href ? `<p><a class="btn" href="${esc(b.href)}">${esc(b.button)}</a></p>` : ''}</section>`;
}
function sectionHtml(b, ws) {
  let html = b.type === 'component' ? componentHtml(b) : pages.blockHtml(b, ws);
  const cls = ['b-' + (b.id || 'x'), MOTION[b.fx] || ''].filter(Boolean).join(' ');
  return b.type === 'component' ? html.replace('<section class="cmp', '<section class="' + cls + ' cmp') : html.replace(/^<section/, '<section class="' + cls + '"');
}
function bpCss(page) {
  let css = '';
  const rule = (d, max) => {
    const o = page.bp && page.bp[d]; if (!o) return; let r = '';
    (o.hide || []).forEach(id => { r += `.b-${id}{display:none}`; });
    if (o.columns) page.blocks.forEach(b => { if (b.type === 'products' && b.id) r += `.b-${b.id} .grid{grid-template-columns:repeat(${o.columns},minmax(0,1fr))}`; });
    if (o.small) r += 'h1{font-size:26px}h2{font-size:18px}';
    if (r) css += `@media (max-width:${max}px){${r}}`;
  };
  rule('tablet', 900); rule('phone', 600);
  return css;
}
const hrefFor = (base, p) => (p === '/' ? base + '/' : base + p);
function renderPage(site, page, o) {
  o = o || {}; const base = o.base || '', ws = o.ws || '';
  let blocks = page.blocks;
  if (o.variant === 'b' && page.test) blocks = blocks.map(b => b.id === page.test.blockId && b.type === 'hero' ? { ...b, headline: page.test.headline || b.headline, cta: page.test.cta ? { ...b.cta, label: page.test.cta } : b.cta } : b);
  const pg = { ...page, blocks };
  const nav = l => `<li><a href="${esc(l.path ? hrefFor(base, l.path) : l.href)}"${l.href ? ' rel="noopener noreferrer"' : ''}>${esc(l.label)}</a></li>`;
  const h = site.parts.header, f = site.parts.footer, seo = page.seo || {};
  const title = seo.title || page.title, hasForm = blocks.some(b => b.type === 'form');
  const css = pages.STYLE + SITE_CSS + bpCss(pg);
  const origin = o.origin ? o.origin.replace(/\/+$/, '') : '';
  const canonical = seo.canonical || (origin ? origin + hrefFor(base, page.path) : '');
  const noindex = o.preview || seo.noindex;
  const head = `<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>${esc(title)}</title>`
    + (seo.description ? `<meta name="description" content="${esc(seo.description)}">` : '') + (canonical ? `<link rel="canonical" href="${esc(canonical)}">` : '') + (noindex ? '<meta name="robots" content="noindex, nofollow">' : '')
    + `<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}">` + (seo.description ? `<meta property="og:description" content="${esc(seo.description)}">` : '') + `<meta property="og:site_name" content="${esc(site.name)}">`
    + (seo.ogImage ? `<meta property="og:image" content="${esc(seo.ogImage)}">` : '') + `<meta name="twitter:card" content="${seo.ogImage ? 'summary_large_image' : 'summary'}">`;
  let html = `<!doctype html><html lang="en"><head>${head}<style>${css}</style></head><body>`
    + (o.preview ? '<div class="ribbon" role="status">Draft preview. This is not live and search engines will not see it.</div>' : '')
    + `<header class="sh${h.sticky ? ' sticky' : ''}"><a class="sb" href="${esc(hrefFor(base, '/'))}">${esc(h.brand || site.name)}</a>${h.links.length ? `<nav aria-label="Main"><ul>${h.links.map(nav).join('')}</ul></nav>` : ''}</header>`
    + `<main>${blocks.map(b => sectionHtml(b, ws)).join('')}</main>`
    + `<footer class="sf">${esc(f.text || o.wsName || '')}${f.links.length ? `<ul>${f.links.map(nav).join('')}</ul>` : ''}</footer></body></html>`;
  html = html.replace(/href="https:\/\/s\.invalid(\/[^"]*)"/g, (m, p) => 'href="' + esc(hrefFor(base, p.replace(/&#39;|&quot;|&amp;/g, ''))) + '"');
  // internal links in sections: a bare path (/shop) written by the cleaner is made absolute on this site
  html = html.replace(/href="(\/[a-z0-9][^"]*)"/g, (m, p) => (p.indexOf(base + '/') === 0 || p === base ? m : 'href="' + esc(hrefFor(base, p)) + '"'));
  const hash = "'sha256-" + crypto.createHash('sha256').update(css, 'utf8').digest('base64') + "'";
  const csp = `default-src 'none'; style-src ${hash}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'` + (hasForm ? "; frame-src 'self'" : '');
  return { html, csp };
}
const sitemapXml = (site, origin, base) => '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
  + site.pages.filter(p => !(p.seo && p.seo.noindex)).map(p => `<url><loc>${esc(origin + hrefFor(base, p.path))}</loc></url>`).join('\n') + '\n</urlset>\n';

function create({ pool }) {
  const NOT_FOUND = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Page not found</title></head><body><p>This page is not available.</p></body></html>';
  const SITE_TYPES = ['site/publish', 'site/restore', 'site/unpublish', 'site/schedule'];
  // What is live for a site address now: { bundle } or null.
  async function liveBundle(ws, slug, now) {
    const r = await pool.query('SELECT type, payload FROM actions WHERE workspace_id=$1 AND type = ANY($2) AND payload->>\'slug\'=$3 ORDER BY seq DESC LIMIT 40', [ws, SITE_TYPES, slug]);
    let cancelled = false;
    for (const row of r.rows) {
      const p = row.payload || {};
      if (row.type === 'site/schedule') {
        if (p.atTick === null || p.atMs === null) { cancelled = true; continue; }
        if (!cancelled && typeof p.atMs === 'number' && p.atMs <= now) return { bundle: cleanBundle(p.snapshot), via: 'schedule' };
        continue;
      }
      if (row.type === 'site/unpublish') return null;
      return { bundle: cleanBundle(p.snapshot), via: 'publish' };
    }
    return null;
  }
  // The newest preview of the site; only its own code opens it, so an older link stops working when a new preview is made.
  async function stagedBundle(ws, slug, token) {
    const r = await pool.query("SELECT payload FROM actions WHERE workspace_id=$1 AND type='site/stage' AND payload->>'slug' = $2 ORDER BY seq DESC LIMIT 1", [ws, slug]);
    return r.rows[0] && r.rows[0].payload.token === token ? cleanBundle(r.rows[0].payload.snapshot) : null;
  }
  const bot = ua => /bot|crawl|spider|slurp|preview|monitor/i.test(ua || '');
  function sourceOf(req) {
    const q = req.query || {}; let s = typeof q.utm_source === 'string' ? q.utm_source : '';
    if (!s && req.headers.referer) { try { s = new URL(req.headers.referer).hostname.replace(/^www\./, ''); } catch (e) { s = ''; } }
    s = s.toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40); return s || 'direct';
  }
  function mountPublic(app) {
    const handler = async (req, reply) => {
      const { ws, slug } = req.params, rest = String(req.params['*'] || '');
      const gone = () => reply.code(404).type('text/html; charset=utf-8').header('Cache-Control', 'no-store').headers(pages.BASE_HEADERS).send(NOT_FOUND);
      if (!UUID.test(ws) || !SLUG.test(slug)) return gone();
      let segs = rest.split('/').filter(Boolean), preview = false, token = '';
      if (segs[0] === '_preview') { if (!TOKEN.test(segs[1] || '')) return gone(); preview = true; token = segs[1]; segs = segs.slice(2); }
      if (segs.length > 5 || !segs.every(s => /^[a-z0-9][a-z0-9-]{0,59}$/.test(s) || /^(sitemap\.xml|robots\.txt)$/.test(s))) return gone();
      let bundle = null;
      if (preview) bundle = await stagedBundle(ws, slug, token); else { const live = await liveBundle(ws, slug, Date.now()); bundle = live && live.bundle; }
      if (!bundle) return gone();
      const w = (await pool.query('SELECT name FROM workspaces WHERE id=$1', [ws])).rows[0]; if (!w) return gone();
      const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0], host = String(req.headers.host || '').replace(/[^a-zA-Z0-9.:-]/g, ''), origin = host ? proto + '://' + host : '';
      const base = '/s/' + ws + '/' + slug + (preview ? '/_preview/' + token : '');
      const last = segs[segs.length - 1];
      if (!preview && last === 'sitemap.xml' && segs.length === 1) return reply.code(200).type('application/xml; charset=utf-8').headers(pages.BASE_HEADERS).header('Cache-Control', 'public, max-age=300').send(sitemapXml(bundle, origin, base));
      if (!preview && last === 'robots.txt' && segs.length === 1) return reply.code(200).type('text/plain; charset=utf-8').headers(pages.BASE_HEADERS).header('Cache-Control', 'public, max-age=300').send('User-agent: *\nAllow: /\n' + (origin ? 'Sitemap: ' + origin + base + '/sitemap.xml\n' : ''));
      const path = segs.length ? '/' + segs.join('/') : '/';
      const page = bundle.pages.find(p => p.path === path);
      if (!page) {
        const rd = bundle.redirects.find(r => r.from === path);
        if (rd) return reply.code(301).header('Location', hrefFor(base, rd.to)).header('Cache-Control', 'public, max-age=300').send('');
        return gone();
      }
      let variant = '';
      if (page.test) { const ua = String(req.headers['user-agent'] || ''), n = parseInt(crypto.createHash('sha1').update(String(req.ip) + '|' + ua + '|' + page.test.id).digest('hex').slice(0, 6), 16) % 100; variant = n < page.test.split ? 'b' : 'a'; }
      const out = renderPage(bundle, page, { base, ws, wsName: w.name, preview, variant, origin });
      reply.headers(pages.BASE_HEADERS).header('Content-Security-Policy', out.csp).code(200).type('text/html; charset=utf-8');
      if (preview) reply.header('Cache-Control', 'no-store').header('X-Robots-Tag', 'noindex, nofollow');
      else if (page.test) reply.header('Cache-Control', 'private, no-store').header('Vary', 'User-Agent');
      else reply.header('Cache-Control', 'public, max-age=60');
      if (!preview && !bot(req.headers['user-agent'])) pool.query("INSERT INTO site_hits(workspace_id, site, path, day, source, variant, hits) VALUES($1,$2,$3,CURRENT_DATE,$4,$5,1) ON CONFLICT (workspace_id, site, path, day, source, variant) DO UPDATE SET hits = site_hits.hits + 1", [ws, slug, path, sourceOf(req), variant]).catch(() => {});
      return reply.send(out.html);
    };
    const cfg = { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } };
    app.get('/s/:ws/:slug', cfg, handler);
    app.get('/s/:ws/:slug/*', cfg, handler);
  }
  function mountApi(api, { err }) {
    api.get('/api/sites/:slug/stats', async (req) => {
      const slug = String(req.params.slug); if (!SLUG.test(slug)) throw err(404, 'site not found');
      const days = Math.min(Math.max(parseInt((req.query || {}).days) || 30, 1), 365);
      const rows = (await pool.query("SELECT path, variant, source, day::text AS day, hits FROM site_hits WHERE workspace_id=$1 AND site=$2 AND day > CURRENT_DATE - $3::int", [req.ws, slug, days])).rows;
      const byPath = {}, bySource = {}, byDay = {}, byVariant = {};
      rows.forEach(r => { byPath[r.path] = (byPath[r.path] || 0) + r.hits; bySource[r.source] = (bySource[r.source] || 0) + r.hits; byDay[r.day] = (byDay[r.day] || 0) + r.hits; if (r.variant) { const k = r.path + '|' + r.variant; byVariant[k] = (byVariant[k] || 0) + r.hits; } });
      const total = rows.reduce((a, r) => a + r.hits, 0);
      return { slug, days, total, pages: Object.keys(byPath).sort((a, b) => byPath[b] - byPath[a] || (a < b ? -1 : 1)).map(p => ({ path: p, visits: byPath[p] })), sources: Object.keys(bySource).sort((a, b) => bySource[b] - bySource[a] || (a < b ? -1 : 1)).map(s => ({ name: s, visits: bySource[s] })),
        byDay: Object.keys(byDay).sort().map(d => ({ day: d, visits: byDay[d] })), variants: Object.keys(byVariant).sort().map(k => { const [path, variant] = k.split('|'); return { path, variant, visits: byVariant[k] }; }),
        note: 'Counts are page views, one per request, with no cookies. Form conversion per page is not counted here yet; forms count their own views and sends.' };
    });
  }
  return { mountPublic, mountApi, liveBundle, stagedBundle };
}
module.exports = { create, cleanBundle, renderPage, sitemapXml, SITE_CSS };
