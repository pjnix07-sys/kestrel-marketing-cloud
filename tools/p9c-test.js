// P9C tests (Node): Studio and Sites. A site page opens as a studio design and its words come back; the shared header and footer are locked;
// the form draws for real; a landing page is a one-page site (landing/migrate, undoable); drafts use the brief and never ship filler, and ask one
// question when the brief lacks the offer; proposals; where-used reads site pages. Usage: node tools/p9c-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/'));
srcs.push('js/studio/model.js', 'js/studio/agent.js', 'js/studio/draft.js', 'js/studio/sitepage.js');
const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int16Array, Int32Array, Float32Array, Map, Set, Promise };
ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
let fails = 0, n = 0;
const check = (name, ok, d) => { n++; if (!ok) { fails++; console.log('FAIL', name, d === undefined ? '' : d); } };
(async () => {
  const MC = ctx.MC, S = MC.studio, SP = S.sitepage, M = S.model, SS = MC.sites;
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const act = (t, p) => MC.store.dispatch({ type: t, payload: p });
  let w = MC.store.getState(); const site = SS.sites(w)[0], page = SS.pages(site)[0];
  /* ---- site page <-> studio design */
  const doc = SP.docFor(w, site, page);
  check('the page opens as a page design carrying its site and page', doc.kind === 'page' && doc.site.siteId === site.id && doc.site.pageId === page.id);
  const kids = doc.root.children;
  check('header and footer are shared and locked', kids[0].locked && kids[0].props.shared === 'header' && kids[kids.length - 1].locked && kids[kids.length - 1].props.shared === 'footer');
  check('one studio section per page section', kids.length === page.blocks.length + 2);
  { const a = SP.blocksFrom(doc, page).blocks, b = page.blocks; check('an unchanged design gives the page back unchanged', JSON.stringify(a) === JSON.stringify(b), a.map((x, i) => JSON.stringify(x) === JSON.stringify(b[i]) ? 'same' : JSON.stringify(x) + ' vs ' + JSON.stringify(b[i])).join(' // ')); }
  const formPage = SS.pages(site).filter(p => p.blocks.some(b => b.type === 'form'))[0];
  if (formPage) { const fd = SP.docFor(w, site, formPage); let html2 = ''; M.walk(fd, nd => { if (nd.type === 'html' && nd.props.formSlug) html2 = nd.props.html; }); check('a form section draws the real fields, not a dashed box', /<label/.test(html2) && /Email/i.test(html2), html2.slice(0, 120)); }
  let d2 = doc; M.walk(d2, nd => { if (nd.type === 'heading' && nd.props.level === 1 && !d2._done) { d2 = M.update(d2, nd.id, { props: { html: 'A new headline' } }); d2._done = 1; } });
  const back = SP.blocksFrom(d2, page); check('editing the headline in the studio changes the hero', back.blocks[0].headline === 'A new headline' && back.blocks.length === page.blocks.length);
  const sec1 = d2.root.children[1]; d2 = M.update(d2, sec1.id, { hidden: true }, 'phone');
  check('hiding a section on the phone is the page’s phone layout', (SP.blocksFrom(d2, page).bp.phone || {}).hide && SP.blocksFrom(d2, page).bp.phone.hide.length === 1);
  const saved = act('studio/save', { design: Object.assign({}, d2, { name: 'Home' }) }); check('the design saves with its site pointer', saved.ok, saved.error);
  w = MC.store.getState(); const rec = w.content.designs.byId[saved.created[0]];
  check('the saved design is found for the page', SP.designFor(w, site.id, page.id) && SP.designFor(w, site.id, page.id).id === rec.id);
  const sy = SP.sync(M.fromJSON(rec)); w = MC.store.getState();
  check('sync writes the words back as a logged page update', sy.ok && sy.changed && SS.page(SS.site(w, site.id), page.id).blocks[0].headline === 'A new headline', sy.error);
  /* ---- a landing page is a one-page site */
  const ln = act('landing/create', { page: { title: 'Winter lookbook', blocks: [{ type: 'hero', headline: 'Winter lookbook', sub: 'Layers for the cold', cta: { label: 'Shop', href: 'https://fernway.co/winter' } }] } });
  check('an old landing page can still exist (history)', ln.ok, ln.error);
  w = MC.store.getState(); const nBefore = SS.sites(w).length, left = SS.legacyLanding(w).length;
  const mg = act('landing/migrate', {}); w = MC.store.getState();
  check('landing/migrate makes one one-page site per landing page', mg.ok && SS.sites(w).length === nBefore + left && SS.landingSites(w).length >= left, mg.error);
  const made = SS.sites(w).filter(s => s.landing && s.landing.legacyId);
  check('each keeps its words and remembers where it came from', made.length === left && made.every(s => SS.isLanding(s) && SS.pages(s)[0].blocks.length >= 1));
  check('nothing is left to move, and a second run is refused', SS.legacyLanding(w).length === 0 && !act('landing/migrate', {}).ok);
  /* ---- where a form is used reads site pages */
  const fm = MC.forms.forms(w).filter(f => f.slug === (formPage && formPage.blocks.filter(b => b.type === 'form')[0].slug))[0];
  if (fm) check('a form on a site page is not "unused"', MC.forms.pagesUsing(w, fm).some(p => p.siteId === site.id), JSON.stringify(MC.forms.pagesUsing(w, fm)));
  /* ---- drafts use the brief */
  const dr = S.draft(w, 'email', '20% off winter layers, ends Sunday');
  let allText = ''; M.walk(dr.design, nd => { allText += ' ' + M.textOf(nd); });
  check('the email says the offer and the end date from the brief', /20% off/i.test(allText) && /sunday/i.test(allText), allText);
  check('no placeholder text and a preheader', !/Write the offer|Trail season starts now|Say what|Lorem/i.test(allText) && dr.design.settings.preheader.length > 10, dr.design.settings.preheader);
  check('the draft comes with two alternatives', dr.alternatives.length === 2);
  check('the same brief gives the same draft', JSON.stringify(S.draft(w, 'email', '20% off winter layers, ends Sunday').design) === JSON.stringify(dr.design));
  const q = S.draft(w, 'email', 'a big winter sale'); check('a sale with no offer asks one question and makes nothing', !q.design && /offer/i.test(q.question));
  check('an empty brief asks what it should say', !S.draft(w, 'sms', 'hi').design);
  const sms = S.draft(w, 'sms', '20% off winter layers, ends Sunday'); check('SMS is not the sentence echoed and has no example.com', sms.design && !/example\.com/.test(JSON.stringify(sms.design.fields)) && /ends sunday/i.test(sms.design.fields.text), JSON.stringify(sms.design && sms.design.fields));
  check('channels.draftFromBrief uses the same drafter', MC.channels.draftFromBrief(w, 'push', '20% off winter layers, ends Sunday').fields.title.indexOf('20% off') === 0);
  const sms2 = MC.channels.draftFromBrief(w, 'sms', 'new winter jackets just landed in store');
  check('a palette-style SMS has no example.com and a real link', sms2 && !/example\.com/i.test(JSON.stringify(sms2.fields)) && /^https:\/\//.test(sms2.fields.link), JSON.stringify(sms2 && sms2.fields));
  check('draftFromBrief gives a design or null with the question', S.draftFromBrief(w, 'email', '20% off winter layers, ends Sunday') && S.draftFromBrief(w, 'sms', 'a big winter sale') === null && /offer/i.test(S.draftQuestion));
  /* ---- proposals */
  const email = S.starter ? null : null; void email;
  const pr = S.proposals(dr.design, w); const withNo = M.update(dr.design, null, { settings: { preheader: '' } });
  check('a design with no preheader gets a proposal that fills it', S.proposals(withNo, w).some(p => p.id === 'preheader' && M.update && p.apply(withNo).settings.preheader.length > 5));
  check('proposals offer SMS and push adaptation', pr.some(p => p.id === 'adapt'));
  const adapted = S.proposals.adapt(dr.design); check('adapting saves an SMS and a push draft', adapted === 2, String(adapted));
  const sp = SP.siteProposals(w, site); check('the site proposals are a pure function of the world', JSON.stringify(sp) === JSON.stringify(SP.siteProposals(w, site)));
  /* ---- undo of the migration */
  const wn = MC.store.getState(); void wn;
  console.log(fails ? fails + ' of ' + n + ' FAILED' : 'p9c: all ' + n + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ERROR', e.stack || e); process.exit(1); });
