// P9D tests (Node): plan a campaign from a sentence (kind, holdout, rollout, weekend dates), paid stub, seeded experiments, offers convert, replay.
// Usage: node tools/p9d-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/'));
srcs.push('js/studio/model.js', 'js/studio/agent.js', 'js/studio/render.js', 'js/studio/lint.js');
const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Int8Array, Float32Array, Map, Set, Promise, WeakMap };
ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
let fails = 0, n = 0;
const check = (name, ok, d) => { n++; if (!ok) { fails++; console.log('FAIL', name, d === undefined ? '' : d); } };
(async () => {
  const MC = ctx.MC, B = MC.cbrief;
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const W = () => MC.store.getState(), D = (type, payload) => MC.store.dispatch({ type, payload });
  const w0 = W(), today = Math.floor(w0.meta.tick / 24);
  /* M-5: one sentence */
  const a = B.parse('Weekend sale by email and text, $4k', w0);
  check('sentence: kind, channels, budget, name', a.patch.sendKind === 'oneoff' && a.patch.channels.join() === 'email,sms' && a.patch.budget === 4000 && /^Weekend sale/.test(a.patch.name), JSON.stringify(a.patch));
  check('sentence: "weekend" is a Saturday start and a two-day run', MC.time.displayCalendar(a.patch.startDay).dow === 6 && a.patch.endDay - a.patch.startDay === 2 && a.patch.startDay > today, JSON.stringify(a.patch));
  check('sentence: with the budget given the Campaign Manager asks nothing', a.question === null);
  const b = B.parse('A weekend sale by email', w0);
  check('sentence: a missing budget is the one question asked', /budget/.test(b.question || ''), b.question);
  check('sentence: recurring, event and transactional kinds are read', B.parse('newsletter every Monday by email $1k', w0).patch.sendKind === 'recurring' && B.parse('email when someone abandons a cart $500', w0).patch.sendKind === 'event' && B.parse('order confirmation email', w0).patch.sendKind === 'transactional');
  check('sentence: holdout and staged start are read', (() => { const r = B.parse('Launch sale by email $2k, 15% holdout, start with 10% first', w0).patch; return r.holdoutPct === 15 && r.rollout && r.rollout.pct === 10; })());
  check('parse is pure: same text and world, same answer', JSON.stringify(B.parse('Weekend sale by email and text, $4k', w0)) === JSON.stringify(a));
  /* create with send kind, holdout, rollout and the paid stub as logged actions */
  const brief = Object.assign(B.defaults(w0), a.patch, { channels: ['email', 'social'], holdoutPct: 15, rollout: { pct: 10, hours: 24 }, objective: 'leads' });
  const cr = D('campaign/create', { campaign: { name: brief.name, goal: brief.goal, startTick: brief.startDay * 24 + 9, endTick: brief.endDay * 24, segmentId: null, channels: brief.channels, tone: 'practical', offer: 'none', budget: { total: 4000, byChannel: { email: 400, social: 3600 } }, brief } });
  check('campaign/create from the brief works', cr.ok, cr.error);
  const id = cr.created[0], ex = B.extras(brief, id, W());
  check('extras: holdout, rollout and one paid object for social, all catalog actions', ex.map(x => x.type).join() === 'cdepth/setHoldout,campaign/setRollout,chx/put', ex.map(x => x.type).join());
  const rs = ex.map(x => D(x.type, x.payload));
  check('every extra applies', rs.every(r => r.ok), JSON.stringify(rs.filter(r => !r.ok)));
  const c = W().campaigns.byId[id];
  check('the draft carries holdout 15, a 10% rollout and a paid objective', c.holdoutPct === 15 && c.rollout && c.rollout.pct === 10, JSON.stringify([c.holdoutPct, c.rollout]));
  const paid = MC.chx.list(W(), 'paid', id);
  check('the paid stub has the objective and a learning state', paid.length === 1 && paid[0].objective === 'leads' && paid[0].groups[0].learning && paid[0].groups[0].learning.state === 'learning', JSON.stringify(paid.map(o => o.objective)));
  const tr = B.extras(Object.assign(B.defaults(W()), { sendKind: 'transactional', channels: ['email'] }), id, W());
  check('transactional keeps no holdout or rollout and no paid object', tr.map(x => x.type).join() === 'chx/setSendKind', tr.map(x => x.type).join());
  check('no holdout needs a reason', !D('cdepth/setHoldout', { id, pct: 0, reason: '' }).ok && D('cdepth/setHoldout', { id, pct: 0, reason: 'seasonal sale, no clean control' }).ok);
  /* N-15: a new draft is not auto-checked */
  check('a new draft has no checks ticked', !Object.values(W().campaigns.byId[id].readiness || {}).some(x => x && x.done));
  /* M-12: seeded tests */
  const xs = W().experiments;
  check('M-12: one running and one decided test are in the sample', xs && xs.order.length === 2 && xs.order.some(i => xs.byId[i].status === 'running') && xs.order.some(i => xs.byId[i].status === 'decided' && xs.byId[i].decision && xs.byId[i].result), JSON.stringify(xs && xs.order));
  /* S-8: convert a legacy offer */
  const leg = MC.offers.legacy(W());
  check('S-8: older campaign offers are listed as legacy', leg.length >= 1, leg.length);
  const o0 = leg[0], draftUsers = MC.offers.campaignsOf(W(), o0.id).filter(x => x.status === 'draft' || x.status === 'scheduled');
  const cv = D('offer/create', { offer: { name: o0.name, type: o0.type, value: o0.value, status: 'active', minSpend: 0, caps: { perPerson: 1, total: null } } });
  check('S-8: converting makes a stored offer', cv.ok && MC.offers.list(W()).length >= 1, cv.error);
  if (draftUsers.length) check('S-8: a draft that used the old setting moves to the new offer', D('campaign/setOffer', { id: draftUsers[0].id, offerId: cv.created[0] }).ok);
  /* replay */
  for (let i = 0; i < 30; i++) MC.engine.advance(W());
  const v = await MC.replay.verify({});
  check('replay from the log matches', v && v.match, JSON.stringify(v && (v.divergence || v.reason || v.firstDivergence)));
  console.log(fails ? fails + ' of ' + n + ' p9d checks failed' : 'p9d: all ' + n + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
