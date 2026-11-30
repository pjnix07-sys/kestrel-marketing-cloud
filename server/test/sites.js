'use strict';
// P8-E: sites. Called from run.js with the shared throwaway Postgres: node test/run.js
// A published bundle is served at /s/:ws/:slug/<path> with its own CSP; the log decides what is live (publish, restore, unpublish, schedule); redirects answer 301;
// the sitemap lists only indexed pages; a draft preview needs its code and is never indexed; a page test splits visitors without cookies; hostile text is escaped.
module.exports = async function sitesTests({ t, c2, pool, app, assert }) {
  const crypto = require('crypto');
  const C = require('../src/crypto');
  let ws, tok, seq = 0;
  const get = (url, headers) => app.inject({ method: 'GET', url, headers: { 'user-agent': 'Mozilla/5.0 test', 'x-forwarded-for': '198.51.100.' + (1 + (seq % 200)), ...(headers || {}) } });
  const act = (type, payload) => { seq++; return c2('POST', '/api/actions', { token: tok, body: { fromSeq: seq - 1, actions: [{ seq, type, payload }] } }); };
  const hero = (id, h, cta) => ({ type: 'hero', id, headline: h, sub: 'Sub text', cta: cta || { label: 'Shop', href: '/shop' } });
  const bundle = (over = {}) => ({ name: 'Fernway', slug: 'fernway', parts: { header: { brand: 'Fernway', sticky: true, links: [{ label: 'Shop', path: '/shop' }, { label: 'Out', href: 'https://example.com/x' }, { label: 'Bad', href: 'javascript:alert(1)' }] }, footer: { text: 'Footer text', links: [] } },
    pages: [{ path: '/', title: 'Home', seo: { title: 'Fernway home', description: 'A description of the home page that is long enough to be useful.', ogImage: 'https://img.example.com/og.png' }, blocks: [hero('b1', 'Gear for the long way', { label: 'Shop', href: '/shop' }), { type: 'products', id: 'b2', title: 'Range', items: [{ name: 'Boot', price: 120, href: '/products/boot' }] }, { type: 'component', id: 'b3', componentId: 'cm1', variant: 'v2', title: '', body: '', button: '', href: '' }], bp: { phone: { hide: ['b3'], columns: 1 }, tablet: { columns: 2 } } },
      { path: '/shop', title: 'Shop', seo: { noindex: false }, blocks: [hero('b1', 'Shop it')] }, { path: '/secret', title: 'Secret', seo: { noindex: true }, blocks: [hero('b1', 'Secret')] },
      { path: '/products/boot', title: 'Boot', seo: {}, blocks: [hero('b1', 'Boot', { label: '', href: '' })] }],
    redirects: [{ from: '/store', to: '/shop' }, { from: '/bad', to: 'https://evil.example' }], components: [{ id: 'cm1', title: 'Join', body: 'Get the guide', button: 'Go', href: '/shop', variants: [{ id: 'v1', style: 'primary' }, { id: 'v2', style: 'outline' }] }], ...over });

  await t('sites: set up a workspace and publish a site', async () => {
    ws = crypto.randomUUID(); tok = C.newToken();
    await pool.query('INSERT INTO workspaces(id,name) VALUES($1,$2)', [ws, 'Sites Co']);
    await pool.query('INSERT INTO tokens(workspace_id,hash,role) VALUES($1,$2,$3)', [ws, C.sha256(tok), 'owner']);
    assert.equal((await get('/s/' + ws + '/fernway/')).statusCode, 404, 'nothing is live before the first publish');
    assert.equal((await act('site/publish', { id: 'st-1', slug: 'fernway', snapshot: bundle() })).status, 200);
    const r = await get('/s/' + ws + '/fernway/');
    assert.equal(r.statusCode, 200); assert.match(r.headers['content-type'], /text\/html/);
  });
  await t('sites: the page has its title, description, share tags, the shared header and footer, and a strict CSP', async () => {
    const r = await get('/s/' + ws + '/fernway/'), b = r.body, csp = r.headers['content-security-policy'];
    assert.match(b, /<title>Fernway home<\/title>/); assert.match(b, /name="description" content="A description/); assert.match(b, /property="og:title"/); assert.match(b, /og:image" content="https:\/\/img\.example\.com\/og\.png"/);
    assert.match(b, /<header class="sh sticky">/); assert.match(b, /<footer class="sf">Footer text/); assert.match(b, /href="\/s\/[0-9a-f-]+\/fernway\/shop"/, 'internal links are made absolute on the site');
    assert.ok(!/<script/i.test(b) && !/javascript:/.test(b), 'no script, and the javascript: link is dropped');
    assert.match(csp, /default-src 'none'/); assert.match(csp, /style-src 'sha256-/); assert.match(csp, /form-action 'none'/); assert.match(csp, /frame-ancestors 'none'/); assert.ok(!/script-src|unsafe-inline/.test(csp));
    assert.equal(r.headers['x-frame-options'], 'DENY'); assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.match(b, /@media \(prefers-reduced-motion:reduce\)\{\.fx-fade/, 'motion is switched off by prefers-reduced-motion');
    const sha = "'sha256-" + crypto.createHash('sha256').update(b.match(/<style>([\s\S]*?)<\/style>/)[1], 'utf8').digest('base64') + "'";
    assert.ok(csp.includes(sha), 'the style block is the one the CSP hashes');
  });
  await t('sites: per-device layout becomes media queries for the sections that exist; a component renders its variant', async () => {
    const b = (await get('/s/' + ws + '/fernway/')).body;
    assert.match(b, /@media \(max-width:600px\)\{\.b-b3\{display:none\}\.b-b2 \.grid\{grid-template-columns:repeat\(1,/); assert.match(b, /@media \(max-width:900px\)\{\.b-b2 \.grid\{grid-template-columns:repeat\(2,/);
    assert.match(b, /class="b-b3 cmp cmp-outline"/); assert.match(b, /Get the guide/);
  });
  await t('sites: nested and collection pages are served; unknown paths 404; the sitemap lists only indexed pages; robots points at it', async () => {
    assert.equal((await get('/s/' + ws + '/fernway/products/boot')).statusCode, 200); assert.equal((await get('/s/' + ws + '/fernway/nope')).statusCode, 404);
    assert.equal((await get('/s/' + ws + '/fernway/a/b/c/d/e/f')).statusCode, 404);
    const sm = await get('/s/' + ws + '/fernway/sitemap.xml'); assert.equal(sm.statusCode, 200); assert.match(sm.headers['content-type'], /xml/);
    assert.ok(sm.body.includes('/shop</loc>') && sm.body.includes('/products/boot</loc>') && !sm.body.includes('/secret'), 'noindex pages stay out of the sitemap');
    assert.match((await get('/s/' + ws + '/fernway/robots.txt')).body, /Sitemap: .*\/sitemap\.xml/);
    assert.match((await get('/s/' + ws + '/fernway/secret')).body, /noindex/);
  });
  await t('sites: an old address answers 301 to the new one; a redirect to another site is dropped', async () => {
    const r = await get('/s/' + ws + '/fernway/store'); assert.equal(r.statusCode, 301); assert.match(r.headers.location, /\/s\/[0-9a-f-]+\/fernway\/shop$/);
    assert.equal((await get('/s/' + ws + '/fernway/bad')).statusCode, 404);
  });
  await t('sites: the newest publish wins; restore and unpublish decide too; another slug or workspace never leaks', async () => {
    await act('site/publish', { id: 'st-1', slug: 'fernway', snapshot: bundle({ pages: [{ path: '/', title: 'Second', blocks: [hero('b1', 'Version two')] }], redirects: [] }) });
    assert.match((await get('/s/' + ws + '/fernway/')).body, /Version two/); assert.equal((await get('/s/' + ws + '/fernway/shop')).statusCode, 404);
    await act('site/restore', { id: 'st-1', slug: 'fernway', version: 1, snapshot: bundle() });
    assert.match((await get('/s/' + ws + '/fernway/')).body, /Gear for the long way/);
    assert.equal((await get('/s/' + ws + '/other/')).statusCode, 404); assert.equal((await get('/s/' + crypto.randomUUID() + '/fernway/')).statusCode, 404);
    await act('site/unpublish', { id: 'st-1', slug: 'fernway' }); assert.equal((await get('/s/' + ws + '/fernway/')).statusCode, 404);
    await act('site/publish', { id: 'st-1', slug: 'fernway', snapshot: bundle() }); assert.equal((await get('/s/' + ws + '/fernway/')).statusCode, 200);
  });
  await t('sites: a scheduled publish goes live when its time comes and a cancel stops it', async () => {
    const later = bundle({ pages: [{ path: '/', title: 'Scheduled', blocks: [hero('b1', 'Scheduled version')] }] });
    await act('site/schedule', { id: 'st-1', slug: 'fernway', atTick: 99, atMs: Date.now() + 3600000, snapshot: later });
    assert.match((await get('/s/' + ws + '/fernway/')).body, /Gear for the long way/, 'not yet');
    await act('site/schedule', { id: 'st-1', slug: 'fernway', atTick: 99, atMs: Date.now() - 1000, snapshot: later });
    assert.match((await get('/s/' + ws + '/fernway/')).body, /Scheduled version/, 'its time has come');
    await act('site/schedule', { id: 'st-1', slug: 'fernway', atTick: null, atMs: null });
    assert.match((await get('/s/' + ws + '/fernway/')).body, /Gear for the long way/, 'cancelled schedules never go live');
    await act('site/publish', { id: 'st-1', slug: 'fernway', snapshot: bundle() });
  });
  await t('sites: a draft preview needs its own code, shows a Draft ribbon, is never indexed and is not cached', async () => {
    const tokn = 'pv' + crypto.randomBytes(8).toString('hex'), draft = bundle({ pages: [{ path: '/', title: 'Draft home', blocks: [hero('b1', 'Draft headline')] }] });
    await act('site/stage', { id: 'st-1', slug: 'fernway', token: tokn, snapshot: draft });
    const r = await get('/s/' + ws + '/fernway/_preview/' + tokn + '/');
    assert.equal(r.statusCode, 200); assert.match(r.body, /Draft headline/); assert.match(r.body, /class="ribbon"/); assert.match(r.body, /noindex/); assert.equal(r.headers['x-robots-tag'], 'noindex, nofollow'); assert.match(r.headers['cache-control'], /no-store/);
    assert.match(r.body, /href="\/s\/[0-9a-f-]+\/fernway\/_preview\/pv[0-9a-f]{16}\/"/, 'links stay inside the preview');
    assert.equal((await get('/s/' + ws + '/fernway/_preview/pv0000000000000000/')).statusCode, 404, 'a wrong code opens nothing');
    assert.match((await get('/s/' + ws + '/fernway/')).body, /Gear for the long way/, 'the live site is untouched');
    const tok2 = 'pv' + crypto.randomBytes(8).toString('hex'); await act('site/stage', { id: 'st-1', slug: 'fernway', token: tok2, snapshot: draft });
    assert.equal((await get('/s/' + ws + '/fernway/_preview/' + tokn + '/')).statusCode, 404, 'a new preview replaces the old link');
  });
  await t('sites: hostile text is escaped, bad links and sections are dropped', async () => {
    const evil = bundle({ name: '<b>x</b>', pages: [{ path: '/', title: '<img src=x onerror=alert(1)>', seo: { title: '"><script>alert(1)</script>', description: '<svg onload=1>' }, blocks: [hero('b1', '<script>alert(1)</script>', { label: 'x', href: 'javascript:alert(1)' }), { type: 'unknown' }, { type: 'component', componentId: 'cm9' }] }, { path: '/../etc', title: 'x', blocks: [hero('b1', 'x')] }], redirects: [] });
    await act('site/publish', { id: 'st-1', slug: 'fernway', snapshot: evil });
    const b = (await get('/s/' + ws + '/fernway/')).body.replace(/<style>[\s\S]*?<\/style>/, '');
    assert.ok(!/<script|<img|<svg|javascript:/i.test(b), b.slice(0, 400)); assert.ok(b.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.equal((await get('/s/' + ws + '/fernway/..%2Fetc')).statusCode, 404);
    await act('site/publish', { id: 'st-1', slug: 'fernway', snapshot: bundle() });
  });
  await t('sites: a page test splits visitors by address and browser without cookies, keeps each visitor on one side, and does not cache', async () => {
    const tb = bundle({ pages: [{ path: '/', title: 'Home', blocks: [hero('b1', 'Current headline')], test: { id: 'ts1', split: 50, blockId: 'b1', headline: 'Challenger headline', cta: '' } }] });
    await act('site/publish', { id: 'st-1', slug: 'fernway', snapshot: tb });
    const seen = { a: 0, b: 0 };
    for (let i = 0; i < 40; i++) { const h = { 'x-forwarded-for': '203.0.113.' + (i + 1), 'user-agent': 'Browser ' + i }, r = await get('/s/' + ws + '/fernway/', h), r2 = await get('/s/' + ws + '/fernway/', h);
      assert.equal(r.body, r2.body, 'the same visitor sees the same page'); assert.ok(!r.headers['set-cookie'], 'no cookies'); assert.match(r.headers['cache-control'], /no-store/); if (/Challenger headline/.test(r.body)) seen.b++; else seen.a++; }
    assert.ok(seen.a >= 8 && seen.b >= 8, 'both sides get visitors: ' + JSON.stringify(seen));
    await act('site/publish', { id: 'st-1', slug: 'fernway', snapshot: bundle() });
  });
  await t('sites: page views are counted per path, day and source, never for bots or previews, and the owner API reads them', async () => {
    await new Promise(r => setTimeout(r, 200));
    await pool.query('DELETE FROM site_hits WHERE workspace_id=$1', [ws]);
    await get('/s/' + ws + '/fernway/shop?utm_source=Newsletter'); await get('/s/' + ws + '/fernway/shop', { referer: 'https://www.google.com/search?q=boots' }); await get('/s/' + ws + '/fernway/shop');
    await get('/s/' + ws + '/fernway/shop', { 'user-agent': 'Googlebot/2.1' });
    await new Promise(r => setTimeout(r, 300));
    const r = await c2('GET', '/api/sites/fernway/stats?days=30', { token: tok });
    assert.equal(r.status, 200); assert.equal(r.json.total, 3, 'the bot was not counted'); assert.equal(r.json.pages[0].path, '/shop');
    const src = Object.fromEntries(r.json.sources.map(s => [s.name, s.visits])); assert.equal(src.newsletter, 1); assert.equal(src['google.com'], 1); assert.equal(src.direct, 1);
    assert.match(r.json.note, /no cookies/); assert.equal((await c2('GET', '/api/sites/fernway/stats')).status, 401);
    const cols = (await pool.query("SELECT column_name FROM information_schema.columns WHERE table_name='site_hits'")).rows.map(x => x.column_name);
    assert.ok(!cols.some(c => /ip|ua|visitor|cookie/.test(c)), 'no visitor identifiers are stored: ' + cols.join(','));
  });
};
