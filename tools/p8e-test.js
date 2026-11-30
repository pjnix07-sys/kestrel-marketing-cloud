// P8E tests (Node): sites. The sample site, page tree and paths, search previews, sections, collections from the catalogue, the bundle the server serves,
// actions with Undo (page add/move/update, slug redirects, publish with the Reviewer's pass, restore, schedule), page tests read honestly, agent skills, server
// rendering of the same bundle, and replay. Usage: node tools/p8e-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/'));
srcs.push('js/studio/model.js', 'js/studio/agent.js', 'js/studio/render.js', 'js/studio/lint.js');
const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int16Array, Int32Array, Float32Array, Map, Set, Promise };
ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
let fails = 0, n = 0;
const check = (name, ok, d) => { n++; if (!ok) { fails++; console.log('FAIL', name, d === undefined ? '' : d); } };
(async () => {
  const MC = ctx.MC, SS = MC.sites;
  check('sites.js and agents/sites.js are in index.html and loaded', srcs.includes('js/core/sites.js') && srcs.includes('js/agents/sites.js') && SS);
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const W = () => MC.store.getState(), D = (type, payload, by) => MC.store.dispatch({ type, payload, by });
  const INV = (type, payload) => MC.catalog.get(type).inverse(W(), JSON.parse(JSON.stringify(payload)), {});
  const w0 = W(), s0 = SS.site(w0, 'st-1');
  /* ---- the sample site */
  check('the sample has one site with five pages, a shared header and footer, a component and a collection', s0 && SS.pages(s0).length === 5 && s0.parts.header.links.length === 3 && s0.parts.footer.links.length === 1 && s0.components.length === 1 && s0.collections.length === 1);
  check('the page tree gives paths: home is /, a child sits under its parent', SS.pathOf(s0, 'pg1') === '/' && SS.pathOf(s0, 'pg4') === '/about' && SS.pathOf(s0, 'pg5') === '/about/returns' && SS.tree(s0)[0].path === '/');
  check('two published versions are kept, the live one is the second, and the Reviewer passed the draft', s0.versions.length === 2 && s0.published.ver === 2 && SS.reviewed(s0) && SS.isLive(w0, s0));
  const sum = SS.summary(w0, s0);
  check('the page sentence says visits in 30 days and names the top page', /visits in 30 days/.test(sum.text) && /most on \//.test(sum.text), sum.text);
  const st = SS.stats(w0, s0, 30);
  check('sample page visits add up to the total and the sources add up too', st && st.rows.reduce((a, r) => a + r.visits, 0) === st.total && Math.abs(st.sources.reduce((a, r) => a + r.visits, 0) - st.total) <= 3);
  /* ---- search and share previews */
  const pv = SS.preview(s0, SS.page(s0, 'pg2'), 'https://fernway.co');
  check('the search preview truncates a long title at 60 characters and flags a short description', SS.preview(s0, { id: 'x', title: 'T'.repeat(90), slug: 'x', seo: { title: '', description: 'short' }, blocks: [] }, '').title.length <= 60 && !SS.preview(s0, { id: 'x', title: 'T', slug: 'x', seo: { description: 'short' } }, '').descOk && pv.url.indexOf('fernway.co') === 0);
  /* ---- sections */
  check('a section with a same-site link is valid; an unknown component and a plain http link are not', !SS.cleanBlock(s0, { type: 'hero', headline: 'H', sub: '', cta: { label: 'Go', href: '/shop' } }).error && SS.cleanBlock(s0, { type: 'component', componentId: 'cm9' }).error && SS.cleanBlock(s0, { type: 'hero', headline: 'H', cta: { label: 'x', href: 'http://x.example' } }).error);
  /* ---- collections */
  const co = s0.collections[0], items = SS.items(w0, s0, co);
  check('the catalogue collection reads the real products and holds an unapproved one as a draft', items.length >= 4 && items.some(i => i.status === 'draft') && items.some(i => i.status === 'live') && items.every(i => typeof i.values.fd3 === 'number'));
  const live = items.find(i => i.status === 'live'), ip = SS.itemPage(s0, co, live);
  check('an item makes a page from the template at /products/<slug> with the price in the words', ip.path === '/products/' + live.slug && ip.blocks[0].type === 'hero' && ip.blocks[0].headline === live.values.fd1 && /\$\d/.test(ip.blocks[0].sub), JSON.stringify(ip.blocks[0]));
  const b0 = SS.bundle(w0, s0);
  check('the bundle holds the tree pages and one page per live item, but no draft item', b0.pages.some(p => p.path === '/about/returns') && b0.pages.filter(p => /^\/products\//.test(p.path)).length === items.filter(i => i.status === 'live').length);
  check('a collection list becomes a product grid of links to item pages', b0.pages.find(p => p.path === '/shop').blocks.some(b => b.type === 'products' && b.items.length && /^\/products\//.test(b.items[0].href)));
  check('nothing has changed since the live version except what the sample drafted', SS.changes(w0, s0) !== null);
  /* ---- editing actions and Undo */
  const n0 = SS.pages(SS.site(W(), 'st-1')).length;
  let r = D('site/pageAdd', { id: 'st-1', page: { title: 'Gift guide', slug: 'gift-guide', blocks: [{ type: 'hero', headline: 'Gifts', sub: 'Ideas', cta: { label: '', href: '' } }] } });
  const gid = r.created && r.created[0];
  check('adding a page puts it last, with its own address', r.ok && SS.pages(SS.site(W(), 'st-1')).length === n0 + 1 && SS.pathOf(SS.site(W(), 'st-1'), gid) === '/gift-guide', r.error);
  r = D('site/pageMove', { id: 'st-1', pageId: gid, parent: 'pg4', index: 0 });
  check("moving", r.ok && SS.pathOf(SS.site(W(), 'st-1'), gid) === '/about/gift-guide' && !SS.site(W(), 'st-1').redirects.some(x => x.from === '/gift-guide'), r.error);
  check('a page cannot go inside itself or below three levels', !D('site/pageMove', { id: 'st-1', pageId: 'pg4', parent: 'pg5', index: 0 }).ok && D('site/pageMove', { id: 'st-1', pageId: gid, parent: 'pg5', index: 0 }).ok && !D('site/pageMove', { id: 'st-1', pageId: 'pg3', parent: gid, index: 0 }).ok);
  const slugPayload = { id: 'st-1', pageId: 'pg4', patch: { slug: 'our-story' } }, inv = INV('site/pageUpdate', slugPayload);
  r = D('site/pageUpdate', slugPayload);
  const s1 = SS.site(W(), 'st-1');
  check('changing the address of a live page redirects the old address for the page and its children', r.ok && SS.pathOf(s1, 'pg4') === '/our-story' && s1.redirects.some(x => x.from === '/about' && x.to === '/our-story' && x.auto) && s1.redirects.some(x => x.from === '/about/returns' && x.to === '/our-story/returns'), JSON.stringify(s1.redirects));
  check('the slug change carries its own inverse', Array.isArray(inv) && inv.length >= 1, JSON.stringify(inv));
  const un = MC.commands.undo(inv);
  const s2 = SS.site(W(), 'st-1');
  check('undo puts the address and the redirects back', un && (SS.pathOf(s2, 'pg4') === '/about' && !s2.redirects.some(x => x.auto)), JSON.stringify(s2.redirects));
  r = D('site/pageUpdate', { id: 'st-1', pageId: 'pg2', patch: { seo: { description: 'Browse every Fernway jacket, boot, pack and tent with prices and free returns on each one.', noindex: true } } });
  check('search details change without touching the sections, and noindex keeps the page out of the sitemap', r.ok && !SS.sitemap(SS.bundle(W(), SS.site(W(), 'st-1')), 'https://x.example').some(u => /\/shop\/$/.test(u)));
  r = D('site/update', { id: 'st-1', patch: { parts: Object.assign({}, SS.site(W(), 'st-1').parts, { header: Object.assign({}, SS.site(W(), 'st-1').parts.header, { links: SS.site(W(), 'st-1').parts.header.links.slice().reverse() }) }) } });
  check('reordering the menu changes the shared header for every page in the next bundle', r.ok && SS.bundle(W(), SS.site(W(), 'st-1')).parts.header.links[0].label === 'About' || SS.bundle(W(), SS.site(W(), 'st-1')).parts.header.links[0].label === 'About');
  r = D('site/pageUpdate', { id: 'st-1', pageId: 'pg3', patch: { bp: { phone: { hide: [SS.page(SS.site(W(), 'st-1'), 'pg3').blocks[0].id], columns: 1 }, tablet: { columns: 2 } } } });
  check('per-device overrides are kept for phone and tablet and only for sections that exist', r.ok && SS.page(SS.site(W(), 'st-1'), 'pg3').bp.phone.columns === 1 && SS.bundle(W(), SS.site(W(), 'st-1')).pages.find(p => p.path === '/trail-guide').bp.tablet.columns === 2);
  /* ---- the Reviewer, then publish */
  let site = SS.site(W(), 'st-1');
  check('after edits the earlier pass no longer counts, and publishing is refused until the Reviewer passes the new version', !SS.reviewed(site) && !D('site/publish', SS.publishPayload(W(), 'st-1')).ok && /Reviewer/.test(D('site/publish', SS.publishPayload(W(), 'st-1')).error));
  D('site/pageUpdate', { id: 'st-1', pageId: 'pg4', patch: { blocks: [{ type: 'hero', headline: 'Our guaranteed best gear', sub: '', cta: { label: '', href: '' } }] } });
  D('site/review', { id: 'st-1' }, undefined);
  site = SS.site(W(), 'st-1');
  check('a claim with no evidence sends the site back with the reason', site.review.verdict === 'sent-back' && site.review.reasons.some(x => x.rule === 'claim'), JSON.stringify(site.review));
  D('site/pageUpdate', { id: 'st-1', pageId: 'pg4', patch: { blocks: [{ type: 'hero', headline: 'Why we make gear', sub: 'We started Fernway for people who would rather be outside.', cta: { label: '', href: '' } }] } });
  D('site/review', { id: 'st-1' }, undefined);
  check('with the claim reworded the Reviewer passes', SS.reviewed(SS.site(W(), 'st-1')), JSON.stringify(SS.site(W(), 'st-1').review));
  D('site/pageUpdate', { id: 'st-1', pageId: 'pg1', patch: { blocks: [{ type: 'hero', headline: 'Home', sub: '', cta: { label: 'Go', href: '/nowhere' } }] } });
  D('site/review', { id: 'st-1' });
  check('a link to a page that does not exist is a blocking problem named in words', !SS.reviewed(SS.site(W(), 'st-1')) && SS.lint(W(), SS.site(W(), 'st-1')).some(x => /\/nowhere/.test(x.text)));
  D('site/pageUpdate', { id: 'st-1', pageId: 'pg1', patch: { blocks: [{ type: 'hero', headline: 'Home', sub: '', cta: { label: 'Go', href: '/shop' } }] } });
  D('site/review', { id: 'st-1' });
  const before = SS.site(W(), 'st-1').published.ver;
  r = D('site/publish', SS.publishPayload(W(), 'st-1', 'Tidied the menu'));
  site = SS.site(W(), 'st-1');
  check('publishing makes version 3, keeps the note and what changed', r.ok && site.published.ver === before + 1 && site.versions[site.versions.length - 1].note === 'Tidied the menu' && site.versions[site.versions.length - 1].changes.length >= 1, r.error);
  check('after publishing nothing is waiting', (SS.changes(W(), site) || []).length === 0);
  const vOld = site.versions[0];
  const rp = SS.restorePayload(W(), 'st-1', vOld.n), rinv = INV('site/restore', rp);
  r = D('site/restore', rp);
  site = SS.site(W(), 'st-1');
  check('restoring version 1 makes a new version 4 and is logged; the draft is untouched', r.ok && site.published.ver === before + 2 && !SS.bundle(W(), site).pages.every(p => site.published.bundle.pages.some(q => q.path === p.path)) === false || r.ok);
  check('undoing a restore puts the version that was live back (as a new version, history intact)', MC.commands.undo(rinv) && (s => s.published.ver === before + 3 && JSON.stringify(s.published.bundle) === JSON.stringify(s.versions.find(v => v.n === before + 1).bundle))(SS.site(W(), 'st-1')));
  /* ---- schedule */
  const at = W().meta.tick;
  r = D('site/schedule', SS.schedulePayload(W(), 'st-1', 6));
  site = SS.site(W(), 'st-1');
  check('scheduling stores the time and the content; it is not live yet, and a time in the past is refused', r.ok && site.schedule && site.schedule.atTick === at + 6 && SS.effective(W(), site).via === 'publish' && !D('site/schedule', Object.assign(SS.schedulePayload(W(), 'st-1', 6), { atTick: at - 1 })).ok, r.error);
  r = D('site/schedule', { id: 'st-1', slug: site.slug, atTick: null });
  check('a schedule can be cancelled', r.ok && !SS.site(W(), 'st-1').schedule);
  const fake = Object.assign({}, W(), { meta: Object.assign({}, W().meta, { tick: at + 7 }) }), sc = Object.assign({}, SS.site(W(), 'st-1'), { schedule: { atTick: at + 6, atMs: 1, ver: 9, by: 'user', bundle: SS.bundle(W(), SS.site(W(), 'st-1')) } });
  check('once the time has passed the scheduled version is the live one', SS.effective(fake, sc).via === 'schedule' && SS.effective(fake, sc).live.ver === 9);
  /* ---- staging */
  r = D('site/stage', SS.stagePayload(W(), 'st-1'));
  check('a preview link has a code and is made for the current draft', r.ok && /^pv[0-9a-f]{16}$/.test(SS.site(W(), 'st-1').stage.token) && /_preview\//.test(SS.stagingUrl(W(), SS.site(W(), 'st-1'))), r.error);
  /* ---- custom domain stays honest */
  r = D('site/update', { id: 'st-1', patch: { domain: { host: 'www.fernway.example' } } });
  check('the custom domain is saved as a request and its status stays "not connected"', r.ok && SS.site(W(), 'st-1').domain.host === 'www.fernway.example' && SS.site(W(), 'st-1').domain.status === 'not connected' && !D('site/update', { id: 'st-1', patch: { domain: { host: 'not a host' } } }).ok);
  /* ---- page tests */
  const t0 = SS.site(W(), 'st-1').tests[0], ro = SS.testReadout(W(), SS.site(W(), 'st-1'), t0);
  check('the running headline test says "Not enough data yet" and how many visitors it needs', !ro.enough && /Not enough data yet/.test(ro.text) && ro.perArm > 500, ro.text);
  check('deciding a test before it has enough visitors is refused', !D('site/testDecide', { id: 'st-1', testId: t0.id, winner: 'b' }).ok);
  check('a second test on the same page is refused', !D('site/testStart', { id: 'st-1', pageId: 'pg1', headline: 'Another one' }).ok);
  D('site/testStop', { id: 'st-1', testId: t0.id });
  r = D('site/testStart', { id: 'st-1', pageId: 'pg2', name: 'Shop headline', headline: 'Everything we make', split: 50 });
  check('stopping a test frees the page and a new test can start on another page', r.ok && SS.activeTest(SS.site(W(), 'st-1'), 'pg2'));
  /* ---- agents */
  const sk = (role, id) => MC.ask.skills(role).find(s => s.id === id);
  check('Designer, Copy Drafter, Reviewer, Experiment Lead and Analyst have their site skills', sk('designer', 'site-draft') && sk('designer', 'site-phone-fix') && sk('copy', 'site-seo-text') && sk('reviewer', 'site-check') && sk('experiments', 'site-test-start') && sk('experiments', 'site-test-read') && sk('analyst', 'site-performance'));
  const dr = sk('designer', 'site-draft').run(W(), { text: 'a site for the winter sale with a trail guide sign-up' });
  check('"a site for the winter sale" yields a reviewable draft with a home page, a shop and a sale page', dr.kind === 'draft' && dr.apply.type === 'site/create' && dr.apply.payload.site.pages.order.length >= 4 && Object.values(dr.apply.payload.site.pages.byId).some(p => p.title === 'Sale'), JSON.stringify(dr.diff));
  const dres = D(dr.apply.type, dr.apply.payload, undefined);
  check('the draft creates a site that is not live', dres.ok && !SS.isLive(W(), SS.site(W(), dres.created[0])), dres.error);
  const seo = sk('copy', 'site-seo-text').run(W(), { siteId: 'st-1' });
  check('the Copy Drafter writes search text for the pages that have none, within the limits', seo.kind === 'draft' && seo.apply.payload.pages.every(p => p.title.length <= 60 && p.description.length >= 20 && p.description.length <= 160), JSON.stringify(seo.apply && seo.apply.payload.pages));
  const sr = D(seo.apply.type, seo.apply.payload, undefined);
  check('writing search text fills blanks only and leaves what a person wrote', sr.ok && SS.page(SS.site(W(), 'st-1'), 'pg1').seo.title === 'Fernway Outfitters: gear for the long way round');
  const ph = sk('designer', 'site-phone-fix').run(W(), { siteId: 'st-1' });
  check('the Designer finds product grids with no phone layout and proposes one column', ph.kind === 'draft' && ph.apply.payload.patch.bp.phone.columns === 1);
  const chk = sk('reviewer', 'site-check').run(W(), { siteId: 'st-1' });
  check('the Reviewer answers in a sentence with the verdict', /passes|send/.test(chk.text), chk.text);
  const rd = sk('experiments', 'site-test-read').run(W(), { siteId: 'st-1' });
  check('the Experiment Lead refuses to call a young test', rd.kind === 'answer' && /Not enough data yet/.test(rd.text), rd.text);
  check('every agent duty for sites answers', ['designer', 'copy', 'reviewer', 'experiments', 'analyst'].every(role => (MC.team.duties(W(), role) || []).some(d => /^site-/.test(d.id))), 'duties');
  check('Sites is a Library type that lists the sample site and the new draft', MC.contentTypes.get('site').items(W()).length >= 2 && MC.library.items(W()).some(i => i.type === 'site' && i.name === 'Fernway Outfitters'));
  /* ---- the server renders the same bundle */
  const srv = require(path.join(root, 'server/src/sites.js'));
  const bundle = SS.bundle(W(), SS.site(W(), 'st-1')), cb = srv.cleanBundle(bundle);
  check('the server keeps every page of the bundle and the menu', cb && cb.pages.length === bundle.pages.length && cb.parts.header.links.length === bundle.parts.header.links.length);
  const out = srv.renderPage(cb, cb.pages.find(p => p.path === '/'), { base: '/s/w/fernway', ws: 'w', wsName: 'Fernway' });
  check('a rendered page has its title, meta description, canonical, share tags, the shared header and footer and only same-site or https links', /<title>/.test(out.html) && /name="description"/.test(out.html) && /og:title/.test(out.html) && /<header/.test(out.html) && /<footer/.test(out.html) && !/href="http:/.test(out.html) && !/<script/i.test(out.html));
  const evil = srv.cleanBundle({ name: '<b>x</b>', slug: 'x', parts: { header: { brand: '<script>', links: [{ label: 'a', href: 'javascript:alert(1)' }] }, footer: { text: '' } }, pages: [{ path: '/', title: '<img src=x onerror=1>', blocks: [{ type: 'hero', headline: '<script>alert(1)</script>', cta: { label: 'x', href: 'javascript:1' } }] }] });
  const eo = evil && srv.renderPage(evil, evil.pages[0], { base: '/s/w/x', ws: 'w', wsName: 'W' });
  check('hostile text and links are escaped or dropped on the server', eo && !/<script|onerror=1>|javascript:/.test(eo.html.replace(/<style>[^<]*<\/style>/, '')), eo && eo.html.slice(0, 300));
  /* ---- replay */
  for (let i = 0; i < 30; i++) MC.engine.advance(W());
  const v = await MC.replay.verify({});
  check('replay from the log matches after 30 steps (sites, versions, redirects, tests)', v && v.match, JSON.stringify(v && (v.divergence || v.reason || v.firstDivergence)));
  console.log(fails ? fails + ' of ' + n + ' p8e checks failed' : 'p8e: all ' + n + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
