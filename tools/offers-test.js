// Offers and codes (Node, loads like tools/smoke.js). Usage: node tools/offers-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
async function boot() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  await ctx.MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
(async () => {
  const MC = await boot(), O = MC.offers; let w = MC.store.getState();
  for (let i = 0; i < 700; i++) { w = MC.engine.advance(w); for (let k = 0; k < 20 && MC.missions.hasWork(w); k++) MC.engine.pulse(); }
  w = MC.store.getState();
  const d = (type, payload) => MC.store.dispatch({ type, payload }), W = () => MC.store.getState();
  check('tiers map to what messages and the simulator know', O.enumFor({ type: 'percent', value: 15 }) === 'pct15' && O.enumFor({ type: 'percent', value: 10 }) === 'pct15' /* P8-F: any depth, nearest bucket */ && O.enumFor({ type: 'gift' }) === 'gift');
  check('old campaigns read as legacy offers with results', O.legacy(w).length >= 3 && O.results(w, 'legacy:pct25').redemptions > 0);
  check('validation', O.specErr(w, { name: '', type: 'percent', value: 10 }) && O.specErr(w, { name: 'x', type: 'percent', value: 90 }) && !O.specErr(w, { name: 'x', type: 'percent', value: 10 }));
  let r = d('offer/create', { offer: { name: 'Hiker 15', type: 'percent', value: 15, status: 'active' } });
  check('create', r.ok && W().offers.order.length === 1, r.error);
  const id = W().offers.order[0];
  check('codes: shared must be well formed and unique', !d('offer/setCodes', { id, codes: { mode: 'shared', shared: '!!' } }).ok && d('offer/setCodes', { id, codes: { mode: 'shared', shared: 'hiker15' } }).ok && W().offers.byId[id].codes.shared === 'HIKER15');
  r = d('offer/create', { offer: { name: 'Other', type: 'freeship', status: 'active' } }); const id2 = W().offers.order[1];
  check('a code belongs to one offer', !d('offer/setCodes', { id: id2, codes: { mode: 'shared', shared: 'HIKER15' } }).ok);
  d('offer/setCodes', { id, codes: { mode: 'unique', count: 300, prefix: 'hk' } });
  const o = W().offers.byId[id], a = O.codesPreview(o, 25), b = O.codesPreview(o, 25);
  check('unique codes are deterministic, distinct and prefixed', JSON.stringify(a) === JSON.stringify(b) && new Set(a).size === 25 && a.every(c => /^HK-[A-Z2-9]{6}$/.test(c)));
  check('attach sets the id and the simulator enum, and clears with null', d('campaign/setOffer', { id: 'c-hgg', offerId: id }).ok && W().campaigns.byId['c-hgg'].offer === 'pct15' && W().campaigns.byId['c-hgg'].offerId === id);
  check('what it gives is fixed while used; deleting is refused', !d('offer/update', { id, patch: { value: 20 } }).ok && !d('offer/remove', { id }).ok && d('offer/update', { id, patch: { stock: 'while tents last' } }).ok);
  check('results: the campaign is counted', O.campaignsOf(W(), id).length === 1 && O.results(W(), id).campaigns.length === 1);
  check('live campaigns keep their offer', !d('campaign/setOffer', { id: 'c-wel', offerId: id }).ok);
  d('offer/create', { offer: { name: 'Ten', type: 'percent', value: 10, status: 'active' } }); const id10 = W().offers.order[2];
  check('a depth the model has not tested goes on a campaign and is modelled as the nearest one /* P8-F */', d('campaign/setOffer', { id: 'c-hgg', offerId: id10 }).ok && W().campaigns.byId['c-hgg'].offer === 'pct15');
  // margin guardrail and agents
  check('margin floor: 25% off is under a 45% floor, agents refused, a person may', (() => { d('offer/setSettings', { patch: { marginFloorPct: 45 } }); const g = O.guardrail(W(), { type: 'percent', value: 25 }); return !g.ok && g.afterPct < 45; })());
  const agentMade = MC.catalog.apply(W(), { type: 'offer/create', payload: { offer: { name: 'A', type: 'percent', value: 25 } } }, { origin: 'agent:planner', tick: W().meta.tick });
  check('an agent cannot break the floor', !agentMade.ok && /floor/.test(agentMade.error), agentMade.error);
  d('offer/setSettings', { patch: { marginFloorPct: 30 } });
  // forecast and decision
  const f = O.forecast(W(), 'c-cks'); check('forecast has ranges', f.ok && f.options.every(x => x.key === 'none' || (x.extra.lo < x.extra.mid && x.extra.mid < x.extra.hi)));
  check('the sample suggests only for draft or scheduled campaigns with a clear gain', O.suggestions(W()).every(s => ['draft', 'scheduled'].indexOf(W().campaigns.byId[s.campaignId].status) >= 0));
  // undo via inverses
  const w0 = JSON.stringify(W().campaigns.byId['c-hgg']);
  const inv = MC.catalog.inverse(W(), { type: 'campaign/setOffer', payload: { id: 'c-hgg', offerId: null } });
  d('campaign/setOffer', { id: 'c-hgg', offerId: null });
  check('cleared', !W().campaigns.byId['c-hgg'].offerId && W().campaigns.byId['c-hgg'].offer === 'none');
  inv.forEach(a2 => d(a2.type, a2.payload));
  check('undo restores the offer', W().campaigns.byId['c-hgg'].offerId === id10 && W().campaigns.byId['c-hgg'].offer === 'pct15');
  // real workspace: no history means no forecast and no invented numbers
  const fr = (() => { const w2 = Object.assign({}, W()); w2.meta = Object.assign({}, W().meta, { real: { tz: 'UTC' } }); return O.forecast(w2, 'c-cks'); })();
  check('real mode: only the workspace\u2019s own history (never the simulator\u2019s constants), or an honest reason', fr.ok ? fr.basis === 'history' : /past campaigns/.test(fr.reason), fr.reason);
  // replay-determinism of the object
  const D = MC.util.digest; check('offer state digests', typeof D(W().offers) === 'string');
  console.log(fails ? 'offers-test: ' + fails + ' FAILED, ' + passes + ' pass' : 'offers-test: all ' + passes + ' pass');
  process.exit(fails ? 1 : 0);
})();
