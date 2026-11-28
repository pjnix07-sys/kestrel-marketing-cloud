// Templates, personalisation, locales and test-send checks (Phase 5 lane L). Usage: node tools/templates-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/'));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise, Object, Array, String, Number, RegExp, Error, Symbol, Intl, parseInt, parseFloat, isNaN, isFinite, TextEncoder, TextDecoder };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(n, ok, d) { if (ok) passes++; else { fails++; console.log('FAIL', n, d === undefined ? '' : d); } }
(async () => {
  const MC = load(); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const act = (type, payload) => MC.catalog.dispatchUser(MC.store.getState(), { type, payload });
  const w0 = MC.store.getState(), T = MC.templates, Pz = MC.personalise, K = MC.content;
  const m = K.messages(w0)[0];
  check('default layout classic', T.layoutSpec(w0, m).id === 'classic');
  check('layout change', act('message/setLayout', { id: m.id, layout: 'editorial' }).ok && T.layoutSpec(MC.store.getState(), K.message(MC.store.getState(), m.id)).hero === 'inset');
  check('locked module refused', !act('message/setLayout', { id: m.id, layout: 'editorial', hide: ['footer'] }).ok);
  check('hide picture allowed', act('message/setLayout', { id: m.id, layout: 'editorial', hide: ['hero'] }).ok);
  check('unknown layout refused', !act('message/setLayout', { id: m.id, layout: 'nope' }).ok);
  // locales
  check('add locale', act('message/setLocale', { id: m.id, locale: 'fr-CA', op: 'add' }).ok);
  check('add twice refused', !act('message/setLocale', { id: m.id, locale: 'fr-CA', op: 'add' }).ok);
  let st = T.localeStatus(MC.store.getState(), m.id, 'fr-CA');
  check('needs translation', st.state === 'needs_translation' && st.total > 0, JSON.stringify(st.state));
  const u = T.units(MC.store.getState(), K.message(MC.store.getState(), m.id)).filter(x => x.kind === 'headline')[0];
  check('translation drops tokens refused', !act('block/setTranslation', { id: 'b-bd-camp-1', locale: 'fr-CA', value: 'Bonjour, le poêle.' }).ok);
  check('translation saved', act('block/setTranslation', { id: u.blockId, locale: 'fr-CA', value: 'Bonjour' }).ok);
  st = T.localeStatus(MC.store.getState(), m.id, 'fr-CA');
  check('partial', st.state === 'partial' && st.done === 1, st.state);
  const r = K.render(MC.store.getState(), m.id, 'email', { locale: 'fr-CA' });
  check('render uses translation', r.fields.headline === 'Bonjour', r.fields.headline);
  check('flag needs reviewer name', !act('message/setLocale', { id: m.id, locale: 'fr-CA', op: 'flag', reviewer: '' }).ok);
  check('flag reviewer', act('message/setLocale', { id: m.id, locale: 'fr-CA', op: 'flag', reviewer: 'Camille' }).ok && T.localeStatus(MC.store.getState(), m.id, 'fr-CA').flagged);
  check('draft without Claude is empty', (await T.draftTranslation(MC.store.getState(), m.id, 'fr-CA')).source === 'none');
  // rules
  const w1 = MC.store.getState(), seg = Object.keys(w1.segments.byId).filter(id => /Cold/.test(w1.segments.byId[id].name))[0];
  const hb = K.blocks(w1).filter(b => b.kind === 'headline' && b.id !== m.slots.headline)[0];
  check('rule bad block refused', !act('message/setRules', { id: m.id, rules: [{ slot: 'body', segmentId: seg, blockId: hb.id }] }).ok);
  check('rule set', act('message/setRules', { id: m.id, rules: [{ slot: 'headline', segmentId: seg, blockId: hb.id }] }).ok);
  const w2 = MC.store.getState(), bits = MC.segments.members(w2, seg);
  let inIdx = -1, outIdx = -1; for (let i = 0; i < w2.profiles.n && (inIdx < 0 || outIdx < 0); i++) { if (bits[i] && inIdx < 0) inIdx = i; if (!bits[i] && outIdx < 0) outIdx = i; }
  const a = Pz.render(w2, m.id, 'email', {}, { idx: inIdx }), b = Pz.render(w2, m.id, 'email', {}, { idx: outIdx }), c = Pz.render(w2, m.id, 'email', {}, { name: 'Sam' });
  check('rule shows block to members', a.fields.headline !== b.fields.headline && a.rules[0].matched, a.fields.headline + ' | ' + b.fields.headline);
  check('else shows the normal block', !b.rules[0].matched && !c.rules[0].matched);
  check('tokens', Pz.token('first_name', 'there') === '{first_name|there}' && Pz.token('link', 'x') === '{link}' && Pz.withoutFallback('Hi {first_name}, {first_name|there}').length === 1);
  // spam and links
  const mk = (text) => ({ base: 'email', channel: 'email', text: Object.fromEntries(Object.entries(text).map(([k, v]) => [k, { text: v }])), footer: { unsubscribe: true }, image: null, link: { raw: '' }, footerInfo: T.footer(w2) });
  const bad = T.spamCheck(mk({ subject: 'FREE MONEY NOW!!!', headline: 'WINNER click here', body: 'Act now, risk-free!' }));
  check('spam high', bad.risk === 'high' && bad.items.some(x => x.id === 'caps' && x.status === 'fail'), bad.risk);
  const good = T.spamCheck(mk({ subject: 'Layers for the first frost', headline: 'Layers for the first frost', body: 'The Summit Insulated Jacket is built for cold mornings on the ridge. Light, warm and easy to pack, with a pocket for your gloves.' }));
  check('spam low', good.risk === 'low', good.risk + JSON.stringify(good.issues.map(x => x.id)));
  const nounsub = T.spamCheck(Object.assign(mk({ subject: 'Hi', body: 'x' }), { footer: { unsubscribe: false } }));
  check('missing unsubscribe fails', nounsub.items.some(x => x.id === 'unsub' && x.status === 'fail'));
  check('sms without STOP fails', T.spamCheck({ base: 'sms', channel: 'sms', text: { sms: { text: 'Hi there' } }, sms: { stop: false }, footer: {} }).items.some(x => x.id === 'stop' && x.status === 'fail'));
  const lk = T.linkCheck(w2, { base: 'email', link: { raw: 'fernway.co/shop' }, text: { cta: { text: 'Shop now' } }, campaignId: null });
  check('link check runs', Array.isArray(lk.rows) && lk.rows.length >= 2, JSON.stringify(lk));
  check('no link fails', !T.linkCheck(w2, { base: 'email', link: { raw: '' }, text: {} }).ok);
  const pay = T.testPayload(Object.assign(mk({ subject: 'S', headline: 'H <b>', body: 'B', cta: 'Go' }), { layoutSpec: T.layoutSpec(w2, m), link: { url: 'https://fernway.co/x' }, brand: { name: 'Fernway' } }));
  check('test payload', pay.channel === 'email' && /^\[Test\]/.test(pay.subject) && pay.html.indexOf('H &lt;b&gt;') > 0 && /Unsubscribe/.test(pay.body) && pay.body.indexOf('200 Fern Street') > 0);
  check('push has no test payload', T.testPayload({ base: 'push', text: {} }) === null);
  // landing templates
  const lp = act('landing/create', T.pagePayload('sale'));
  check('landing template creates a page', lp.ok, lp.error);
  T.PAGE_TEMPLATES.forEach(t => check('template valid ' + t.id, !MC.landing.blocksError(t.blocks), MC.landing.blocksError(t.blocks)));
  // undo/inverse
  const inv = MC.catalog.inverse(MC.store.getState(), { type: 'message/setRules', payload: { id: m.id, rules: [] } });
  check('rules inverse restores', inv.length === 1 && inv[0].payload.rules.length === 1);
  console.log(fails ? 'FAILED ' + fails : 'OK', passes + ' passed');
  process.exit(fails ? 1 : 0);
})();
