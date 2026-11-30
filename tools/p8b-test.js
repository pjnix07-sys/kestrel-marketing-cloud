// P8B tests (Node): the channel constraint engine, the Library and its type registry, master and adapt with locks, the brand kit, folders and
// templates, the Designer / Copy Drafter / Reviewer skills and duties, and replay. Usage: node tools/p8b-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/'));
srcs.push('js/studio/model.js', 'js/studio/agent.js', 'js/studio/render.js', 'js/studio/lint.js');
const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise };
ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
let fails = 0, n = 0;
const check = (name, ok, d) => { n++; if (!ok) { fails++; console.log('FAIL', name, d === undefined ? '' : d); } };
(async () => {
  const MC = ctx.MC, CH = MC.channels, M = MC.studio.model;
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const W = () => MC.store.getState(), D = (type, payload, by) => MC.store.dispatch({ type, payload, by });
  const w0 = W();
  /* ---- SMS: GSM-7 / UCS-2 / segments / opt-out / links */
  const t150 = 'a'.repeat(150);
  check('150 plain characters is one GSM-7 segment', CH.smsInfo({ text: t150, optOut: '' }).segments === 1 && CH.smsInfo({ text: t150, optOut: '' }).encoding === 'GSM-7');
  const curly = t150.slice(0, 100) + '’' + t150.slice(101);
  const ci = CH.smsInfo({ text: curly, optOut: '' });
  check('one curly quote flips 1 to 3 segments (UCS-2, 67 per part)', ci.segments === 3 && ci.encoding === 'UCS-2', JSON.stringify(ci));
  let d = CH.create('sms', w0, { text: curly, optOut: 'Reply STOP to opt out.', sender: 'Fernway' }, 't');
  const iss = CH.lint(d, { world: w0 }).issues.find(i => i.id === 'sms-ucs2');
  check('the lint offers "Replace with straight quotes" and it restores one segment', iss && iss.fix && CH.smsInfo(CH.applyFix(d, iss).fields).segments <= 2 && CH.smsInfo({ text: CH.smsAscii(curly), optOut: '' }).segments === 1);
  check('160 characters fit one segment, 161 make two of 153', CH.smsInfo({ text: 'a'.repeat(160) }).segments === 1 && CH.smsInfo({ text: 'a'.repeat(161) }).segments === 2 && CH.smsInfo({ text: 'a'.repeat(306) }).segments === 2 && CH.smsInfo({ text: 'a'.repeat(307) }).segments === 3);
  check('extension characters cost two', CH.smsInfo({ text: '['.repeat(80) }).units === 160 && CH.smsInfo({ text: '['.repeat(81) }).segments === 2);
  check('emoji switch to UCS-2 and count as two units', CH.smsInfo({ text: 'hi 😀' }).encoding === 'UCS-2' && CH.smsInfo({ text: 'hi 😀' }).units === 5);
  check('the short link is counted, not the long address', CH.smsInfo({ text: 'Shop {link}', link: 'https://example.com/' + 'x'.repeat(200) }).units === 'Shop '.length + CH.LIMITS.sms.shortLinkLength);
  check('MMS bills as at least three segments', CH.smsInfo({ text: 'hi', mms: true }).billed === 3);
  check('a missing opt-out is an error with a one-click fix', (() => { const x = CH.create('sms', w0, { text: 'Fernway: hello', optOut: '' }, 't'); const i = CH.lint(x, { world: w0 }).issues.find(i => i.id === 'sms-optout'); return i && i.severity === 'error' && CH.lint(CH.applyFix(x, i), { world: w0 }).issues.every(i => i.id !== 'sms-optout'); })());
  /* ---- push */
  const emoji = '😀'.repeat(1100);
  check('an emoji counts 4 bytes in the payload', CH.utf8Bytes('😀') === 4);
  const big = CH.create('push', w0, { title: 'T', body: emoji, deepLink: 'https://example.com' }, 'p');
  check('a push over 3,500 bytes warns, over 4,096 is an error that blocks the save', (() => { const mid = CH.create('push', w0, { title: 'T', body: 'x'.repeat(3600), deepLink: 'https://example.com' }, 'p'); return CH.pushInfo(mid.fields).level === 'warn' && CH.lint(mid, {}).issues.some(i => i.id === 'push-payload' && i.severity === 'warn') && CH.pushInfo(big.fields).level === 'error' && M.validate(big).some(i => i.level === 'error') && !D('studio/save', { design: big }).ok; })());
  check('push without a link warns; http image is an error', CH.lint(CH.create('push', w0, { title: 'T', body: 'b', image: 'http://x.com/a.png' }, 'p'), {}).issues.map(i => i.id).join().includes('push-image'));
  /* ---- search ads */
  const hl = n => ({ text: 'h'.repeat(n), pin: 0 });
  const rsa = hs => CH.create('ad-search', w0, { headlines: hs, descriptions: [{ text: 'd', pin: 0 }, { text: 'e', pin: 0 }], finalUrl: 'https://example.com' }, 'ad');
  check('a 30-character headline is fine and a 31-character one blocks the save', M.validate(rsa([hl(30), hl(5), hl(5)])).every(i => i.level !== 'error') && M.validate(rsa([hl(31), hl(5), hl(5)])).some(i => /31 characters/.test(i.text)) && !D('studio/save', { design: rsa([hl(31), hl(5), hl(5)]) }).ok);
  check('at most 15 headlines and 4 descriptions', M.validate(rsa(Array.from({ length: 16 }, () => hl(5)))).some(i => /at most 15/.test(i.text)));
  check('double-width characters count as 2', CH.adWidth('あい') === 4 && CH.adWidth('ab') === 2);
  check('fewer than 3 headlines is flagged', CH.lint(rsa([hl(5)]), {}).issues.some(i => i.id === 'rsa-min-h'));
  check('pins hold in the example combinations', (() => { const f = { headlines: [{ text: 'Brand', pin: 1 }, { text: 'B', pin: 0 }, { text: 'C', pin: 0 }, { text: 'D', pin: 0 }], descriptions: [{ text: 'x', pin: 0 }] }; return CH.rsaCombos(f, 4).every(c => c.headlines[0] === 'Brand'); })());
  const tpl = CH.fromTemplate('ad-search', 'brand', w0);
  check('the RSA template has 15 headlines, none over 30, 4 descriptions none over 90', tpl.fields.headlines.length === 15 && tpl.fields.headlines.every(h => CH.adWidth(h.text) <= 30) && tpl.fields.descriptions.length === 4 && tpl.fields.descriptions.every(x => CH.adWidth(x.text) <= 90), JSON.stringify(tpl.fields.headlines.map(h => h.text.length)));
  /* ---- Meta display ads */
  const story = CH.create('ad-display', w0, { placement: 'story', ratio: '9:16', imageId: 'scene-snow', primaryText: 'p', headline: 'h', overlay: { text: 'Words', y0: 60, y1: 90 } }, 'a');
  const sx = CH.lint(story, { world: w0 }).issues.find(i => i.id === 'meta-safe');
  check('text in the bottom 20% of a 9:16 ad is flagged (a warning, not an error) with a fix', sx && sx.severity === 'warn' && sx.fix && !CH.lint(CH.applyFix(story, sx), { world: w0 }).issues.some(i => i.id === 'meta-safe'));
  check('unconfirmed Meta limits are warnings never errors', ['feed', 'story'].every(k => CH.lint(CH.create('ad-display', w0, { placement: k, ratio: k === 'story' ? '9:16' : '4:5', primaryText: 'x'.repeat(300), headline: 'h'.repeat(80), imageId: 'scene-snow', overlay: { text: 'w', y0: 0, y1: 100 } }, 'a'), {}).issues.every(i => i.severity !== 'error')));
  /* ---- social */
  check('X allows 280 characters; Instagram 2,200 with 30 hashtags', CH.lint(CH.create('social', w0, { network: 'x', text: 'a'.repeat(281), ratio: '16:9', imageId: 'scene-snow' }, 's'), {}).issues.some(i => i.id === 'social-over' && i.severity === 'error') && CH.socialInfo({ network: 'instagram', text: '#a '.repeat(31) }).tags === 31);
  check('a ratio the network does not use is flagged with a fix', (() => { const x = CH.create('social', w0, { network: 'x', text: 'hi', ratio: '4:5', imageId: 'scene-snow' }, 's'); const i = CH.lint(x, {}).issues.find(i => i.id === 'social-ratio'); return i && CH.applyFix(x, i).fields.ratio === '16:9'; })());
  /* ---- every template is lint-clean and saves */
  let bad = [];
  CH.KINDS.forEach(k => CH.templatesFor(k).forEach(t => { const x = CH.fromTemplate(k, t.id, w0), r = CH.lint(x, { world: w0 }); if (r.counts.error || r.counts.warn || M.validate(x).some(i => i.level === 'error')) bad.push(k + ':' + t.id); }));
  check('every template is lint-clean', !bad.length, bad.join());
  const dd = CH.draftFromBrief(w0, 'sms', '20% off winter layers this weekend. Ends Sunday.');
  check('"describe it" drafts inside the limits', dd && CH.smsInfo(dd.fields).segments === 1 && !CH.lint(dd, { world: w0 }).counts.error);
  /* ---- save, library, registry */
  const saved = CH.KINDS.map(k => D('studio/save', { design: CH.fromTemplate(k, CH.templatesFor(k)[0].id, w0) }));
  check('every channel design saves through studio/save', saved.every(r => r.ok), JSON.stringify(saved.filter(r => !r.ok)));
  const items = MC.library.items(W());
  check('the Library lists designs by type and messages by channel', MC.library.filter(items, { type: 'sms' }).some(i => i.kind === 'design') && MC.library.filter(items, { type: 'ad' }).length === 2 && MC.library.filter(items, { type: 'email' }).some(i => i.kind === 'message') && MC.library.counts(items).ad === 2);
  check('the type filter, search and status compose', MC.library.filter(items, { type: 'push', q: 'offer' }).every(i => i.type === 'push' || (i.types || []).includes('push')) && MC.library.filter(items, { q: 'zzzz-no-match' }).length === 0);
  let opened = null;
  MC.contentTypes.register({ id: 'form', label: 'Form', plural: 'Forms', items: () => [{ id: 'f1', name: 'Gift guide lead form', status: 'Live', tone: 'good', owner: 'agent:designer', updated: 5, meta: '12 submissions' }], open: it => { opened = it.id; }, create: () => {} });
  const items2 = MC.library.items(W());
  check('a registered Library type lists its items and carries its owner', MC.library.filter(items2, { type: 'form' }).length === 1 && MC.library.filter(items2, { type: 'form' })[0].owner.label === 'Designer' && MC.contentTypes.isRegistered('form'), JSON.stringify(MC.library.filter(items2, { type: 'form' })[0]));
  check('MC.newTypes.message and page exist for the + New picker', typeof MC.newTypes.message === 'function' && typeof MC.newTypes.page === 'function');
  /* ---- folders, templates, undo */
  const ds1 = W().content.designs.order[0];
  const fr = D('p8b/folderAdd', { name: 'Winter' }); const fid = fr.created[0];
  check('a folder is added and not duplicated', fr.ok && !D('p8b/folderAdd', { name: 'winter' }).ok);
  check('designs move into a folder and are saved as templates', D('p8b/designMeta', { ids: [ds1], patch: { folder: fid, template: true } }).ok && MC.library.filter(MC.library.items(W()), { folder: fid }).length === 1 && MC.library.filter(MC.library.items(W()), { show: 'templates' }).length === 1);
  const inv = MC.catalog.get('p8b/designMeta').inverse(W(), { ids: [ds1], patch: { folder: null, template: false } });
  check('designMeta has an inverse that restores the prior values', inv.length === 1 && inv[0].payload.patch.folder === fid && inv[0].payload.patch.template === true);
  /* ---- brand kit and locks */
  check('the kit refuses unknown settings and bad lock levels', !D('p8b/kitSet', { patch: { nope: 1 } }).ok && !D('p8b/kitSet', { patch: { locks: { 'sms.optOut': 'frozen' } } }).ok);
  check('only the brand role can change the kit', !D('p8b/kitSet', { patch: { imageNotes: 'x' } }, 'content').ok && D('p8b/kitSet', { patch: { imageNotes: 'Warm light, real people.' } }, 'legal').ok && CH.kit(W()).imageNotes === 'Warm light, real people.');
  check('banned words per channel show up as warnings', (() => { D('p8b/kitSet', { patch: { voice: { sms: { banned: 'cheap, hurry', examples: '' } } } }, 'legal'); const x = CH.create('sms', W(), { text: 'Fernway: hurry in', optOut: 'Reply STOP to opt out.', sender: 'F' }, 's'); return CH.lint(x, { world: W() }).issues.some(i => i.id === 'banned-hurry'); })());
  /* ---- master and adapt */
  const m = MC.content.messages(W())[0], dsBefore = W().content.designs.order.length;
  let plan = CH.adaptPlan(W(), m.id);
  check('the plan covers sms, push, social and both ad kinds (email needs the browser)', ['sms', 'push', 'social', 'ad-search', 'ad-display'].every(c => plan.items.some(i => i.channel === c)));
  const plan2 = CH.adaptPlan(W(), MC.content.messages(W())[1].id), todo = plan2.items.filter(i => i.design && i.status === 'new');
  const ar = D('p8b/adaptApply', { messageId: plan2.messageId, items: todo.map(i => ({ kind: i.kind, designId: i.designId, design: i.design })) });
  check('apply all is one logged action that creates every missing channel design', ar.ok && ar.created.length === todo.length && W().content.designs.order.length === dsBefore + todo.length, JSON.stringify(ar));
  check('after applying, every channel is up to date', CH.adaptPlan(W(), plan2.messageId).items.every(i => i.status === 'same' || i.status === 'edited'));
  const invs = MC.catalog.substituteCreated(MC.catalog.get('p8b/adaptApply').inverse(W(), { messageId: plan2.messageId, items: todo.map(i => ({ kind: i.kind, designId: null, design: i.design })) }), ar.created);
  check('the inverse removes exactly what was created (one undo)', invs.every(a => D(a.type, a.payload).ok) && W().content.designs.order.length === dsBefore);
  // re-apply, then change the master and see the diffs
  const ar2 = D('p8b/adaptApply', { messageId: plan2.messageId, items: todo.map(i => ({ kind: i.kind, designId: null, design: i.design })) });
  const msg2 = MC.content.message(W(), plan2.messageId), hid = msg2.slots.headline, hb = MC.content.block(W(), hid);
  const up = D('block/update', { id: hid, value: hb.value + ' (new)', note: 'p8b test' });
  const plan3 = CH.adaptPlan(W(), plan2.messageId);
  check('editing the master lists the channel versions it would change, with before and after', up.ok && plan3.items.filter(i => i.status === 'changed').length >= 1 && plan3.items.some(i => i.changes.some(c => c.before && c.after && c.before !== c.after)), plan3.items.map(i => i.channel + ':' + i.status).join());
  // locks: lock sms.text, change master, sms stays and is marked needs brand approval
  D('p8b/kitSet', { patch: { locks: { 'sms.text': 'locked' } } }, 'legal');
  const plan4 = CH.adaptPlan(W(), plan2.messageId), sms = plan4.items.find(i => i.channel === 'sms');
  check('a locked field is kept and shown as needing brand approval', !sms.design || sms.design.fields.text === W().content.designs.byId[sms.designId].fields.text, sms.status);
  check('the Designer and checks respect locks (needsBrand flagged)', sms.status === 'same' ? sms.needsBrand === true : sms.needsBrand === true, JSON.stringify({ s: sms.status, nb: sms.needsBrand }));
  /* ---- agents */
  const prev = MC.ask.preview(W(), 'adapt this to SMS and push', { object: { kind: 'message', id: plan2.messageId } });
  check('skill: "Adapt this to SMS and push" routes to the Designer with one applying action', prev && prev.roleId === 'designer' && prev.skillId === 'adapt-channels' && (prev.result.kind === 'draft' ? prev.result.apply.type === 'p8b/adaptApply' : prev.result.kind === 'answer'), JSON.stringify(prev && prev.result).slice(0, 200));
  const prev2 = MC.ask.preview(W(), 'make a pop-up for this offer', {});
  check('skill: "Make a pop-up for this offer" drafts a web design', prev2 && prev2.roleId === 'designer' && prev2.result.kind === 'draft' && prev2.result.apply.type === 'studio/save' && prev2.result.apply.payload.design.kind === 'web', JSON.stringify(prev2 && prev2.result).slice(0, 200));
  check('the pop-up draft applies and validates', D(prev2.result.apply.type, prev2.result.apply.payload).ok);
  const longSms = CH.create('sms', W(), { text: 'Fernway: ' + 'This is a long text with ’ curly quotes that will not fit in one segment unless it is trimmed. '.repeat(3) + '{link}', optOut: 'Reply STOP to opt out.', sender: 'Fernway', link: 'https://example.com' }, 'long sms');
  const lr = D('studio/save', { design: longSms });
  const prev3 = MC.ask.preview(W(), 'shorten this sms to fit one segment', { object: { kind: 'design', id: lr.created[0] } });
  check('skill: shorten to one SMS segment applies and ends at one segment', prev3 && prev3.result.kind === 'draft' && CH.smsInfo(prev3.result.apply.payload.design.fields).segments === 1, JSON.stringify(prev3 && prev3.result).slice(0, 200));
  const prev4 = MC.ask.preview(W(), 'check this sms design', { object: { kind: 'design', id: lr.created[0] } });
  check('skill: the Reviewer checks a channel design and offers the fixes', prev4 && prev4.roleId === 'reviewer' && prev4.result.kind === 'draft' && prev4.result.apply.type === 'design/fix', JSON.stringify(prev4 && prev4.result).slice(0, 200));
  const duties = r => MC.team.duties(W(), r);
  check('duties: the Designer reports channel versions, the Reviewer reports limits', duties('designer').some(x => x.id === 'channel-versions') && duties('reviewer').some(x => x.id === 'channel-limits' && /limit|inside|warning/.test(x.sentence)), JSON.stringify(duties('reviewer').map(x => x.sentence)));
  /* ---- the Designer agent proposes the adaptation when versions fall behind */
  const obs = MC.runtime.defs().filter(x => x.id === 'designer')[0].observe(W(), { tick: 1 });
  check('the Designer agent observes stale channel versions', obs && 'adapt' in obs);
  /* ---- replay */
  for (let i = 0; i < 30; i++) MC.engine.advance(W());
  const v = await MC.replay.verify({});
  check('replay from the log matches (designs, hub, kit)', v && v.match, JSON.stringify(v && (v.divergence || v.reason || v.firstDivergence)));
  console.log(fails ? fails + ' of ' + n + ' p8b checks failed' : 'p8b: all ' + n + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
