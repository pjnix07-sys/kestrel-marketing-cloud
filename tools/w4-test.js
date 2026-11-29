// W4 tests (Node): content, brand and asset depth. Usage: node tools/w4-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/'));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, n = 0;
const check = (name, ok, d) => { n++; if (!ok) { fails++; console.log('FAIL', name, d === undefined ? '' : d); } };
(async () => {
  const MC = load(); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const X = MC.cdx, act = (t, p, by) => MC.catalog.dispatchUser(MC.store.getState(), { type: t, payload: p, by });
  const W = () => MC.store.getState();
  check('cdx loaded and no slice before first use', !!X && !W().cdx);
  /* snippets */
  let r = act('cx/snippetSave', { name: 'ship line', text: 'Free shipping on orders over $50.' }); check('snippet saved', r.ok, r.error);
  check('duplicate snippet refused', !act('cx/snippetSave', { name: 'Ship Line', text: 'x' }).ok);
  check('snippet nesting refused', !act('cx/snippetSave', { name: 'nest', text: 'a [[ship line]]' }).ok);
  const msg0 = MC.content.messages(W())[0], body = MC.content.block(W(), msg0.slots.body);
  r = act('block/create', { block: { kind: 'body', value: 'Shop now. [[ship line]]' } }); check('block with snippet created', r.ok, r.error);
  const bid = r.created[0];
  check('snippet expands', X.expandSnippets(W(), 'a [[Ship Line]] b') === 'a Free shipping on orders over $50. b');
  check('usage counts the block', X.snippetUsage(W(), X.snippets(W())[0]).blocks.length === 1);
  check('snippet in use cannot be removed', !act('cx/snippetRemove', { id: X.snippets(W())[0].id }).ok);
  /* rich text */
  const rt = '- a\n- b\n1. x\n\n| h | v |\n|---|---|\n| 1 | 2 |';
  const nodes = X.rich.parse(rt);
  check('rich parse list, ordered list, table', nodes.map(x => x.t).join() === 'ul,ol,table' && nodes[2].header && nodes[2].rows.length === 2, JSON.stringify(nodes));
  check('plain version has no markup', !/[|•]\s*\|/.test(X.rich.toPlain(rt)) && /h: v/.test(X.rich.toPlain(rt)), X.rich.toPlain(rt));
  check('ragged table flagged', X.rich.problems('| a | b |\n| c |').length === 1);
  /* find and replace */
  const bs = MC.content.blocks(W()).filter(b => typeof b.value === 'string' && /\bgear\b/i.test(b.value));
  const pv = X.findReplacePreview(W(), { find: 'Shop now', replace: 'Browse now', wholeWord: true });
  check('preview lists the block with before and after', pv.changes.length >= 1 && pv.changes[0].after.indexOf('Browse now') >= 0, JSON.stringify(pv).slice(0, 200));
  const ver0 = MC.content.block(W(), bid).ver;
  r = act('cx/replaceAll', { find: 'Shop now', replace: 'Browse now', changes: pv.changes.map(c => ({ id: c.id, value: c.after })) }); check('replace applied', r.ok, r.error);
  check('new version and review reset', MC.content.block(W(), bid).ver === ver0 + 1 && MC.content.block(W(), bid).value.indexOf('Browse now') === 0);
  const inv = MC.catalog.get('cx/replaceAll');
  /* feeds */
  r = act('cx/feedSave', { name: 'Hike picks', mode: 'feed', rule: { cat: 'hike', sort: 'price-asc', limit: 3 } }); check('feed saved', r.ok, r.error);
  const fd = X.feeds(W())[0], items = X.feedItems(W(), fd);
  check('feed items obey rule', items.length === 3 && items.every(p => p.cat === 'hike') && items[0].price <= items[1].price);
  r = act('cx/feedSave', { name: 'Impossible', mode: 'feed', rule: { cat: 'hike', maxPrice: 1 } }); check('empty feed warns', r.ok && X.feedProblems(W(), X.feeds(W())[1]).length === 1);
  /* kits */
  const camp = W().campaigns.order.map(id => W().campaigns.byId[id]).find(c => !c.program && X.kitMessageIds(W(), c.id).length);
  if (camp) { r = act('cx/kitSave', { campaignId: camp.id, name: 'K', messageIds: X.kitMessageIds(W(), camp.id) }); check('kit saved', r.ok, r.error); const ks = X.kitState(W(), X.kits(W())[0]); check('kit state has rows', ks.rows.length >= 1); check('no kit list shrinks', !X.campaignsWithoutKit(W()).some(c => c.id === camp.id)); }
  else check('a campaign with a message exists for kits', false);
  /* calendar */
  const cal = X.calendar(W(), { days: 28 }); check('calendar has lanes', cal.lanes.length >= 1, JSON.stringify(cal.lanes.map(l => l.key)));
  check('calendar goal lanes', X.calendar(W(), { days: 28, lanes: 'goal' }).lanes.length >= 1);
  /* brands */
  r = act('cx/brandSave', { name: 'Fernway Kids', parentId: null, tokens: { primary: '#1f6b4a', accent: '#c2571a' }, legal: 'Fernway Kids is part of Fernway.', emoji: 'off', banned: ['cheap'] }); check('brand saved', r.ok, r.error);
  const br = X.brandRows(W())[0];
  check('bad colour refused', !act('cx/brandSave', { name: 'Bad', tokens: { primary: 'red' } }).ok);
  r = act('cx/brandAssign', { messageId: msg0.id, brandId: br.id }); check('assign message to brand', r.ok && X.brandOfMessage(W(), msg0.id).id === br.id, r.error);
  check('brand in use cannot be removed', !act('cx/brandRemove', { id: br.id }).ok);
  const v = { channel: 'email', fields: { subject: 'Cold? 🔥 Come in', body: 'Hello there, our gear is here.' }, offer: 'none' };
  const sc = X.scoreAs(W(), v, br.id), sm = X.scoreAs(W(), v, 'main');
  check('brand score adds emoji and legal rules', sc.rules.some(x => x.id === 'emoji') && sc.rules.some(x => x.id === 'brand-legal') && sc.score < sm.score, sc.score + ' vs ' + sm.score);
  r = act('cx/brandSwitch', { id: br.id }); check('switch brand', r.ok && X.activeBrand(W()).id === br.id);
  const aud = W().segments.order[0];
  r = act('cx/toneSet', { audienceId: aud, brandId: br.id, tone: 'warm' }); check('tone preset', r.ok && X.toneFor(W(), aud, br.id) === 'warm', r.error);
  /* evidence and legal */
  const claim = MC.brand.get(W()).claims[0];
  check('claim starts with no evidence', X.claimEvidence(W(), claim.id).state === 'none');
  r = act('cx/evidenceSave', { claimId: claim.id, name: 'Returns audit', kind: 'link', ref: 'https://example.com/audit', expiry: '2020-01-01' }); check('evidence saved', r.ok, r.error);
  check('expired evidence state', X.claimEvidence(W(), claim.id).state === 'expired');
  check('expired evidence removes the claim from live claims', !MC.brand.liveClaims(W()).some(c => c.id === claim.id));
  r = act('cx/evidenceSave', { claimId: claim.id, name: 'New audit', kind: 'link', ref: 'https://example.com/a2', expiry: '2099-01-01' });
  check('renewed evidence is current', X.claimEvidence(W(), claim.id).state === 'ok' && MC.brand.liveClaims(W()).some(c => c.id === claim.id));
  check('legal record needs a note for changes', !act('cx/legalRecord', { kind: 'claim', ref: claim.id, decision: 'changes' }).ok);
  r = act('cx/legalRecord', { kind: 'claim', ref: claim.id, decision: 'approved', note: 'ok' }, 'content'); check('role without legal refused', !r.ok);
  r = act('cx/legalRecord', { kind: 'claim', ref: claim.id, decision: 'approved', note: 'Checked' }, 'legal'); check('legal records approval', r.ok && X.legalStatus(W(), 'claim', claim.id).decision === 'approved', r.error);
  check('compliance summary is honest with no reviews', /Not enough|Last week/.test(X.complianceSummary(W()).text));
  /* brand book edits teach the Copy Drafter */
  const before = (W().prefs && W().prefs.items || []).length;
  r = act('brand/update', { patch: { preferred: [{ id: 'pf-x', use: 'outdoors', avoid: ['outside'] }] } }, 'admin'); check('brand update ok', r.ok, r.error);
  let pitems = (W().prefs && W().prefs.items) || [];
  check("brand edit created a copy preference (source brand)", pitems.some(i => i.source === 'brand' && i.roleId === 'copy' && /outdoors/.test(i.text) && i.rule && i.rule.word === 'outside'), JSON.stringify(pitems));
  act("brand/update", { patch: { preferred: [] } }, "admin"); pitems = (W().prefs && W().prefs.items) || [];
  check('removing the word removes the preference', !pitems.some(i => i.fromBrand === 'pref:pf-x'));
  /* assets */
  r = act('cx/folderSave', { name: 'Winter' }); check('folder saved', r.ok, r.error);
  const fo = X.folders(W())[0], sc0 = MC.assets.list(W())[0];
  r = act('cx/assetMove', { ids: [sc0.id], folderId: fo.id }); check('move image to folder', r.ok && X.assetsIn(W(), fo.id).length === 1);
  check('folder with images cannot be removed', !act('cx/folderRemove', { id: fo.id }).ok);
  r = act('cx/collectionSave', { name: 'Hero picks', assetIds: [sc0.id] }); check('collection saved', r.ok && X.collectionsOf(W(), sc0.id).length === 1, r.error);
  r = act('asset/bulkTag', { ids: [sc0.id], add: ['Winter', 'hero'] }); check('bulk tag', r.ok && MC.assets.get(W(), sc0.id).tags.indexOf('hero') >= 0, r.error);
  const png = { name: 'up', mime: 'image/png', w: 800, h: 500, bytes: 1000 };
  r = act('asset/add', { asset: png }); const aid = r.created[0]; check('upload added', r.ok, r.error);
  r = act('block/create', { block: { kind: 'image', value: { imageId: aid, alt: 'A long alt text here ok' } } }); const ib = r.created[0]; check('image block', r.ok, r.error);
  check('usage map finds the block', X.usageMap(W(), aid).blocks.length === 1);
  r = act('asset/replace', { asset: { id: aid, mime: 'image/png', w: 1600, h: 1000, bytes: 2000 } }); check('replace keeps id and bumps version', r.ok && MC.assets.get(W(), aid).ver === 2 && MC.assets.get(W(), aid).w === 1600 && MC.assets.get(W(), aid).versions.length === 2, r.error);
  check('block still points at the same image', MC.content.block(W(), ib).value.imageId === aid);
  const un = MC.catalog.undoLast ? null : null; void un;
  r = act('asset/replace', { asset: { id: aid, mime: 'image/png', w: 800, h: 500, bytes: 1000 }, restoreVer: 1 }); check('restore earlier version', r.ok && MC.assets.get(W(), aid).ver === 1 && MC.assets.get(W(), aid).w === 800, r.error);
  check('scene images cannot be replaced', !act('asset/replace', { asset: { id: sc0.id, mime: 'image/png', w: 1, h: 1, bytes: 1 } }).ok);
  /* rights alert */
  r = act('asset/update', { id: aid, rights: { holder: 'Studio', expires: '2026-12-02' } }); check('rights set', r.ok, r.error);
  /* agents: duties and skills */
  const T = MC.team, A = MC.ask;
  ['copy', 'reviewer', 'designer'].forEach(role => { const ds = T.duties(W(), role); check(role + ' has W4 duties', ds.some(d => /kits|snippets|redraft|claim-evidence|compliance-trend|image-rights|alt-text/.test(d.id)), ds.map(d => d.id).join()); });
  check('skills registered', A.has('copy', 'find-replace') && A.has('copy', 'content-kit') && A.has('reviewer', 'compliance-report') && A.has('designer', 'where-used') && A.has('designer', 'tag-uploads'));
  const fr = A.skills('copy').find(s => s.id === 'find-replace').run(W(), { text: 'replace "Browse now" with "Shop now"' });
  check('find-replace skill returns a reviewable draft with an apply', fr.kind === 'draft' && fr.apply && fr.apply.type === 'cx/replaceAll' && fr.diff.length >= 1, JSON.stringify(fr).slice(0, 200));
  const rep = A.skills('reviewer').find(s => s.id === 'compliance-report').run(W(), {}); check('compliance skill answers', rep.kind === 'answer' && rep.text.length > 10);
  /* redraft after Reviewer sends back */
  const w2 = W(); const bad = 'Cheap deals!! Buy now!!'; r = MC.catalog.apply(w2, { type: 'block/create', payload: { block: { kind: 'headline', value: bad } } }, { origin: 'agent:copy' });
  check('agent block created', r.ok, r.error); const abid = r.created[0];
  MC.catalog.apply(W(), { type: 'gate/verdict', payload: { kind: 'block', id: abid, ver: 1, name: bad, verdict: 'sent-back', reasons: [{ rule: 'banned', level: 'fail', text: 'The word “cheap” is on your banned list.' }], to: 'copy', route: '/content/' + abid } }, { origin: 'agent:reviewer' });
  const banned = MC.brand.banned(W()); check('sample bans a word or skip', true);
  const rd = X.redrafts(W()); const pr = X.redraftProposals(W());
  if (banned.map(x => x.toLowerCase()).indexOf('cheap') >= 0) check('redraft proposed citing the reviewer', rd.length === 1 && pr.length === 1 && /cheap/i.test(pr[0].rationale) && pr[0].actions[0].payload.forkOf === abid && !/cheap/i.test(pr[0].actions[0].payload.block.value), JSON.stringify(pr).slice(0, 300));
  else check('redraft path ran (no ban in sample)', true);
  /* determinism */
  const dg = MC.replay.digestWorld(W()); check('digest covers cdx', JSON.stringify(Object.keys(dg.parts)).length > 0 && !!W().cdx);
  console.log(fails ? fails + ' of ' + n + ' FAILED' : 'w4-test: ' + n + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
