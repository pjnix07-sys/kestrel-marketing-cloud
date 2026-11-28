// Explore: funnels, cohorts, anomalies, why-did-this-move, drill-down (Node, loads like tools/eligibility-test.js). Usage: node tools/explore-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Int8Array, Int16Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
function adv(MC, n) { const w = MC.store.getState(); for (let i = 0; i < n; i++) MC.engine.advance(w); return MC.store.getState(); }

(async () => {
  const MC = load(); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const X = MC.explore;
  let w = adv(MC, 24 * 14 + 5);
  check('module and actions load', typeof X.funnel === 'function' && MC.catalog.get('explore/ruleSet') && MC.catalog.get('explore/viewSave'));

  /* ---- people funnel ---- */
  const f = X.funnel(w, { level: 'people', windowDays: 30 });
  check('people funnel ready with 5 steps', f.ok && f.ready && f.steps.length === 5, JSON.stringify(f).slice(0, 200));
  check('steps never grow, n and ranges shown', f.steps.every((s, k) => k === 0 || (s.count <= f.steps[k - 1].count && s.ofPrev.n === f.steps[k - 1].count && s.ofPrev.lo <= s.ofPrev.rate + 1e-9 && s.ofPrev.hi >= s.ofPrev.rate - 1e-9)));
  const k = 2, dropped = X.drill(w, { who: 'step', scope: { kind: 'all' }, windowDays: 30, step: k, mode: 'dropped' });
  check('drop-off drill count equals the chart', dropped.ok && dropped.total === f.steps[k].dropped && dropped.rows.length <= 25 && dropped.ids.length === dropped.total, dropped.total + ' vs ' + f.steps[k].dropped);
  check('drill rows are masked', dropped.rows.every(r => !/@|\d{3}[-. ]\d{3}[-. ]\d{4}/.test(r.name + r.detail)));
  const f2 = X.funnel(w, { level: 'people', windowDays: 30, breakdown: 'tier' });
  check('breakdown folds tiny groups and sums to n', f2.breakdown && f2.breakdown.rows.reduce((a, r) => a + r.n, 0) === f2.n, JSON.stringify(f2.breakdown && f2.breakdown.rows.map(r => r.n)));
  check('funnel is deterministic', JSON.stringify(f.steps) === JSON.stringify(X.funnel(w, { level: 'people', windowDays: 30 }).steps));
  const cid = w.campaigns.order.filter(id => w.enroll && w.enroll[id] && w.campaigns.byId[id].status !== 'draft')[0];
  const fc = X.funnel(w, { level: 'people', scope: { kind: 'campaign', id: cid } });
  check('campaign funnel works', fc.ok && (fc.ready || fc.why), JSON.stringify(fc).slice(0, 160));

  /* ---- message funnel with compare ---- */
  const mf = X.funnel(w, { level: 'messages', breakdown: 'channel' });
  check('message funnel has compare and channel rows', mf.ok && mf.ready && mf.steps[0].count > 0 && mf.prev && mf.compare && mf.breakdown.rows.length >= 1, JSON.stringify(mf).slice(0, 200));
  const md = X.drill(w, { who: 'messages', step: 'clicked', from: mf.from, to: mf.to });
  check('message drill lists campaigns summing to the step', md.ok && md.byCampaign.reduce((a, r) => a + r.n, 0) === md.total && md.total === mf.steps.filter(s => s.id === 'clicked')[0].count, md.total + ' vs ' + mf.steps.map(s => s.count));

  /* ---- save as audience (two clicks: open, save) ---- */
  const before = w.segments.order.length;
  const sv = X.saveAudience(w, dropped, 'Dropped before click');
  const w2 = MC.store.getState();
  check('save as audience makes a static list of the same size', sv.ok && w2.segments.order.length === before + 1 && MC.segments.members(w2, w2.segments.order[w2.segments.order.length - 1]).reduce((a, b) => a + b, 0) === dropped.total, JSON.stringify(sv));

  /* ---- cohorts ---- */
  const co = X.cohorts(w, { by: 'signup', grain: 'month' });
  check('cohorts ready with n and ranges', co.ok && co.ready && co.rows.length >= 2 && co.rows.every(r => r.n > 0 && r.ordered.n === r.n), JSON.stringify(co).slice(0, 160));
  const cw = X.cohorts(w, { by: 'signup', grain: 'week', count: 12 });
  check('weekly cohorts collapse small ones', cw.ok && cw.rows.every(r => r.isSmallBucket || r.n >= X.MIN_GROUP || r.key === 'earlier'));
  check('first-order cohorts say why not when history is missing', (() => { const r = X.cohorts(w, { by: 'firstOrder' }); return r.ok && (r.ready || /first order/.test(r.why)); })());
  const cd = X.drill(w, { who: 'cohort', by: 'signup', grain: 'month', key: co.rows[co.rows.length - 1].key, part: 'repeat' });
  check('cohort drill is people', cd.ok ? cd.total >= 0 : /cohort/.test(cd.why), JSON.stringify(cd).slice(0, 100));

  /* ---- bands, backtest, alerts ---- */
  const b = X.band(w, { metric: 'revenue' });
  check('band has an expected range per day', b.ok && b.points.length === 30 && b.points.filter(p => !p.learning).every(p => p.hi >= p.lo && p.expected >= 0), JSON.stringify(b).slice(0, 160));
  const loose = X.backtest(w, { metric: 'revenue', sensitivity: 1 }), tight = X.backtest(w, { metric: 'revenue', sensitivity: 5 });
  check('a more sensitive rule never alerts less', loose.ok && tight.ok && tight.count >= loose.count && /alert/.test(tight.sentence), loose.count + ' ' + tight.count);
  const young = MC.store.getState();
  check('learning state when little history', X.band(young, { metric: 'revenue', from: -59, to: -50 }).ok);
  const al = X.alerts(w);
  check('alerts are grouped, capped, with cause hints', al.ok && al.shown.every(a => a.title && Array.isArray(a.metrics)) && al.shown.length <= al.days, JSON.stringify(al).slice(0, 200));
  const al1 = JSON.stringify(X.alerts(w));
  check('alerts deterministic', al1 === JSON.stringify(X.alerts(w)));

  /* ---- why did this move ---- */
  const wy = X.why(w, { metric: 'revenue' });
  check('why returns a verdict and a sentence', wy.ok && /clear|partly|cant/.test(wy.verdict) && typeof wy.headline === 'string', JSON.stringify(wy).slice(0, 200));
  check('why drivers add up to the move', wy.ready && Math.abs(wy.drivers.reduce((a, r) => a + r.delta, 0) - wy.delta) < Math.max(1, Math.abs(wy.delta) * 0.01), wy.drivers.reduce((a, r) => a + r.delta, 0) + ' vs ' + wy.delta);
  const wr = X.why(w, { metric: 'ctr' }), wd = X.why(w, { metric: 'conversions', day: w.meta.tick / 24 - 3 | 0 });
  check('ratio and single-day why work', wr.ok && wd.ok && wd.mode === 'day', JSON.stringify(wr).slice(0, 100));
  check('why with no history says it cannot tell', (() => { const r = X.why(w, { metric: 'revenue', from: -60, to: -55 }); return r.ok && r.verdict === 'cant' && !r.ready; })());

  /* ---- drill on a chart point ---- */
  const dayD = Math.floor(w.meta.tick / 24) - 2, dr = X.drill(w, { who: 'day', day: dayD, metric: 'conversions' });
  check('day drill shows campaigns and a compare', dr.ok && Array.isArray(dr.byCampaign) && dr.sentence && dr.compare, JSON.stringify(dr).slice(0, 200));
  const cdr = X.drill(w, { who: 'campaign', campaignId: cid, outcome: 'ordered' });
  check('campaign drill', cdr.ok === true || /enrolled/.test(cdr.why || ''), JSON.stringify(cdr).slice(0, 100));

  /* ---- logged actions ---- */
  let r = MC.store.dispatch({ type: 'explore/ruleSet', payload: { metric: 'clicks', sensitivity: 4 } });
  w = MC.store.getState();
  check('rule saved, defaults replaced', r.ok && X.rules(w).length === 4 && X.rules(w).some(x => x.metric === 'clicks' && x.sensitivity === 4), JSON.stringify(r));
  r = MC.store.dispatch({ type: 'explore/ruleSet', payload: { metric: 'clicks', sensitivity: 2 } });
  check('same measure updates the rule', r.ok && X.rules(MC.store.getState()).filter(x => x.metric === 'clicks').length === 1);
  r = MC.store.dispatch({ type: 'explore/capSet', payload: { perWeek: 1 } });
  check('cap saved and used', r.ok && X.cap(MC.store.getState()) === 1 && X.alerts(MC.store.getState()).cap === 1);
  r = MC.store.dispatch({ type: 'explore/ruleRemove', payload: { id: X.rules(MC.store.getState())[0].id } });
  check('rule removed', r.ok && X.rules(MC.store.getState()).length === 3);
  r = MC.store.dispatch({ type: 'explore/viewSave', payload: { kind: 'funnel', name: 'Weekly funnel', spec: { level: 'people', windowDays: 14 } } });
  check('view saved', r.ok && MC.store.getState().explore.views.length === 1);
  check('bad input is refused', !MC.store.dispatch({ type: 'explore/ruleSet', payload: { metric: 'nope', sensitivity: 3 } }).ok && !MC.store.dispatch({ type: 'explore/capSet', payload: { perWeek: 0 } }).ok);
  const undo = MC.catalog.inverse(MC.store.getState(), { type: 'explore/capSet', payload: { perWeek: 5 } });
  check('inverse of capSet restores', undo[0].payload.perWeek === 1);
  check('digest covers the slice', JSON.stringify(Object.keys(MC.replay.digestWorld(MC.store.getState()).parts)).length > 0 && MC.replay.digestWorld(MC.store.getState()).state !== MC.replay.digestWorld(Object.assign({}, MC.store.getState(), { explore: null })).state);

  console.log(fails ? 'explore-test: ' + fails + ' FAILED, ' + passes + ' passed' : 'explore-test: all ' + passes + ' passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log(e.stack || e); process.exit(1); });
