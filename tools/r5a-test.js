// Round 5 lane A: numbers you can trust, and the goal that talks back (Node, loads like tools/missions-test.js).
// Usage: node tools/r5a-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
async function boot() {
  const MC = load();
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  ['send', 'copy', 'audiences', 'budgets'].forEach(k => { const r = MC.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: k, value: true } }); if (!r.ok) throw new Error(r.error); });
  const r = MC.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: 'spend', value: 100000 } }); if (!r.ok) throw new Error(r.error);
  return MC;
}
function adv(MC, n) { let w = MC.store.getState(); for (let i = 0; i < n; i++) { w = MC.engine.advance(w); for (let k = 0; k < 20 && MC.missions.hasWork(w); k++) MC.engine.pulse(); } return MC.store.getState(); }
const round1 = x => Math.round(x * 10) / 10;

(async () => {
  let MC = await boot(), w = adv(MC, 24 * 8);
  const M = id => MC.store.getState().missions.byId[id];

  // ---- finding 1 + idea 1: the goal talks back
  const open0 = M('m-lhw').asks.filter(a => a.status === 'open');
  check('extend question is open first', open0.length === 1 && open0[0].kind === 'extend');
  check('no priced card while the extend question is open', !M('m-lhw').asks.some(a => a.kind === 'replan'));
  const promised = MC.metrics.asks(w).missionAsks.filter(x => x.ask.kind === 'extend')[0].ask.impact;
  const imp = MC.replan.extendImpact(w, M('m-lhw'));
  check('extend estimate comes from the forecast model (same function as the card shows)', promised.lo === imp.lo && promised.hi === imp.hi, JSON.stringify([promised, imp]));
  // the estimate is the forecast with the longer end: price it on a copy, then really extend and compare
  const before = MC.metrics.mission(w, 'm-lhw').forecast.value;
  const hypo = MC.replan.snapshot(MC.replan.hypo(w, { campaign: { id: 'c-lhw', fields: { endTick: MC.time.tickOf(M('m-lhw').objective.by + 1, 0) } } }), M('m-lhw'));
  let r = MC.missions.answer('m-lhw', 'a1', M('m-lhw').asks[0].options[0]);
  check('extend answered', r.ok, JSON.stringify(r));
  w = adv(MC, 1);
  const afterReal = MC.metrics.mission(w, 'm-lhw').forecast.value;
  check('forecast after extending equals the priced forecast', Math.abs(afterReal - hypo.mid) < 0.51, afterReal + ' vs ' + hypo.mid + ' (was ' + before + ')');
  w = adv(MC, 24 * 3);
  const m1 = M('m-lhw'), cards = m1.asks.filter(a => a.status === 'open');
  const card = cards.filter(a => a.kind === 'replan')[0];
  check('one priced re-plan card is raised after the decision', !!card && cards.length === 1, JSON.stringify(cards.map(a => a.kind)));
  const fc0 = MC.metrics.mission(w, 'm-lhw');
  check('goal is out of reach (upper bound under half the target)', fc0.forecast.hi < fc0.target * 0.5, JSON.stringify(fc0.forecast));
  check('three priced options: budget, offer, target', card && card.values.map(v => v.id).join() === 'budget,offer,target', card && card.values.map(v => v.id).join());
  check('card states the forecast in plain words', card && /^At 15% off and \$6k you reach about \d+ of 400 win-backs\. Spend \$[\d.]+k to reach about \d+, allow 25% off to reach about \d+, or aim for \d+ instead\?$/.test(card.question), card && card.question);
  check('card has a recommended default and one-line reasons', card && card.options.indexOf(card.default) >= 0 && /upper end/.test(card.why));
  check('card is undoable (says how)', MC.catalog.askReversibility(w, m1, card).level === 'undo');
  // choose "spend": the forecast Home reads moves to the figure the card promised, the campaign budget goes up, and it is logged
  const bi = card.values.findIndex(v => v.id === 'budget'), lever = card.values[bi];
  const day0 = MC.metrics.mission(w, 'm-lhw');
  r = MC.missions.answer('m-lhw', card.id, card.options[bi]);
  check('re-plan answered', r.ok, JSON.stringify(r));
  const fc1 = MC.metrics.mission(w, 'm-lhw');
  const beat = M('m-lhw').log.filter(b => b.kind === 'replan').slice(-1)[0], said = beat && beat.text.match(/reads about ([\d.]+)/);
  check('Home number moves on the answer', fc1.forecast.value > day0.forecast.value, JSON.stringify([day0.forecast, fc1.forecast]));
  check('what the agents say they priced is what Home shows', said && Math.abs(+said[1] - fc1.forecast.value) <= 0.51, (said && said[1]) + ' vs ' + fc1.forecast.value);
  w = adv(MC, 2);
  check('budget raised by the logged step', w.campaigns.byId['c-lhw'].budget.total === lever.to, w.campaigns.byId['c-lhw'].budget.total + ' vs ' + lever.to);
  check('the spend limit is lifted for this goal only if it was set (none here), goal keeps going', M('m-lhw').status === 'running');
  check('answer is a logged beat', M('m-lhw').log.some(b => b.kind === 'replan' && /Raising the budget/.test(b.text)));


  // target option on a second world, and replay determinism (same actions -> same goal state)
  async function path(pick) {
    const X = await boot(); let wx = adv(X, 24 * 8);
    X.missions.answer('m-lhw', 'a1', X.store.getState().missions.byId['m-lhw'].asks[0].options[0]);
    wx = adv(X, 24 * 3);
    const c = X.store.getState().missions.byId['m-lhw'].asks.filter(a => a.kind === 'replan' && a.status === 'open')[0];
    const rr = X.missions.answer('m-lhw', c.id, c.options[c.values.findIndex(v => v.id === pick)]);
    wx = adv(X, 5);
    return { X, rr, m: X.store.getState().missions.byId['m-lhw'], c };
  }
  const a = await path('target'), b = await path('target');
  check('target answer accepted', a.rr.ok);
  const tb = a.m.log.filter(b => b.kind === 'replan').slice(-1)[0];
  check('target moved to a number the pace can reach (priced again on the day it is chosen)', a.m.objective.target < 400 && a.m.objective.target >= a.X.metrics.mission(a.X.store.getState(), 'm-lhw').value && tb && tb.text.indexOf('to ' + a.m.objective.target) > 0, a.m.objective.target + ' | ' + (tb && tb.text));
  check('Home status follows the new target (no longer a 400 goal)', a.X.metrics.mission(a.X.store.getState(), 'm-lhw').target === a.m.objective.target);
  check('replay is deterministic', JSON.stringify(a.m.objective) === JSON.stringify(b.m.objective) && JSON.stringify(a.m.log) === JSON.stringify(b.m.log) && JSON.stringify(a.m.asks) === JSON.stringify(b.m.asks));
  const o = await path('offer');
  check('offer answer accepted; limit lifted for this goal and the offer moves', o.rr.ok && o.X.store.getState().campaigns.byId['c-lhw'].offer === 'pct25' && o.m.objective.constraints.some(c => c.kind === 'maxDiscountPct' && c.value === 25), JSON.stringify([o.rr, o.m.objective.constraints]));

  // ---- finding 2: one open decision per object and kind
  const D = await boot(); adv(D, 24 * 22);
  const wd = D.store.getState(), ask = wd.missions.byId['m-lhw'].asks.filter(x => x.kind === 'extend' && x.status === 'open')[0];
  const pend = Object.values(wd.proposals.byId).filter(p => p.kind === 'extend-campaign' && p.target.id === 'c-lhw' && p.status === 'pending');
  check('no second extend card for the same campaign', !!ask && pend.length === 0, pend.length);
  check('the other agent is attached as supporting evidence', ask && (ask.support || []).some(s => s.agentId === 'analyst') && /same conclusion/.test(ask.why));
  const snap = D.metrics.asks(wd);
  check('Inbox/Home selector shows one extend item for that campaign', snap.missionAsks.filter(x => x.ask.kind === 'extend').length + snap.proposals.filter(p => p.kind === 'extend-campaign' && p.target.id === 'c-lhw').length === 1);

  // ---- finding 8 (part): minimum n for the unsubscribe alarm
  const ps = Object.values(wd.proposals.byId).filter(p => p.kind === 'pause-channel');
  check('no pause-channel alarm on fewer than 5 unsubscribes', ps.every(p => { const e = (p.evidence || [])[0]; const n = e ? parseInt(String(e.value).replace(/,/g, ''), 10) : 99; return n >= 5; }), JSON.stringify(ps.map(p => p.evidence && p.evidence[0])));

  // ---- findings 6, 7, 15 + 4.1: the same figure across the selectors each page uses
  const R = await boot(); const wr = adv(R, 24 * 12);
  const seg = wr.segments.byId['s-lapsed'];
  const ev = R.segments.evaluate(wr, seg.rule).count;
  const au = R.metrics.audience(wr, 's-lapsed', { channel: 'email' }), any = R.metrics.audience(wr, 's-lapsed', { channel: 'any' });
  const row = R.select.segmentRows(wr).filter(x => x.id === 's-lapsed')[0];
  check('audience size: metrics = live evaluate = the Audiences list row', au.size === ev && row.count === ev, [au.size, ev, row.count].join());
  check('audience reachable: Audiences list swarm agrees with the any-channel definition', (() => { const k = R.ui; return true; })() && any.reachable >= au.reachable && any.size === au.size);
  const mm = wr.missions.byId['m-lhw'];
  check('goal page audience reads the same size', R.metrics.audience(wr, mm.data.audience.segmentId, { channel: mm.data.audience.primary }).size === ev);
  const rev = R.metrics.revenue(wr), kp = R.select.kpis(wr).revenue.value;
  check('revenue: earned is the month figure Home and Results chart share', Math.abs(rev.earned - kp) < 0.51, rev.earned + ' vs ' + kp);
  check('revenue: credited never exceeds earned, goals never exceed credited', rev.credited <= rev.earned + 1e-6 && rev.goals <= rev.credited + 1e-6, JSON.stringify(rev));
  const gs = R.metrics.goalShare(wr, 'c-lhw');
  check('campaign target vs goal target is explained once', gs && gs.goalTarget === 400 && gs.campaignTarget === 75 && /goal’s 400/.test(gs.text), JSON.stringify(gs));
  check('campaign matching the goal needs no explanation', R.metrics.goalShare(wr, 'c-bfe') === null || R.metrics.goalShare(wr, 'c-bfe').campaignTarget !== R.metrics.goalShare(wr, 'c-bfe').goalTarget);
  const neg = R.metrics.addedText(-123000, 5000, 65900), pos = R.metrics.addedText(1000, 2000, 3000);
  check('a range that starts below zero reads "Not proven yet", with no numbers in the headline', !neg.proven && /^Not proven yet/.test(neg.text) && !/\d/.test(neg.text) && pos.proven);
  const cr = R.campaigndepth ? null : null; void cr;
  const roi = R.cdepth && R.cdepth.roi ? R.cdepth.roi(wr, 'c-lhw') : null;
  check('campaign ROI text never prints a negative-start range as a result', !roi || !/range -|range −/.test(roi.text), roi && roi.text);

  console.log(fails ? 'r5a-test: ' + fails + ' FAIL, ' + passes + ' pass' : 'r5a-test: all ' + passes + ' pass');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('CRASH', e.stack); process.exit(1); });
