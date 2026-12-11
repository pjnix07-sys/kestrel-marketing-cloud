// Round 7 lane H tests (Node): integer-aware chart ticks, one definition of credited revenue and its explanations, plan copy and split.
// Usage: node tools/r7h-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise, WeakMap };
ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
vm.runInContext(fs.readFileSync(path.join(root, 'js/ui/charts.js'), 'utf8'), ctx, { filename: 'js/ui/charts.js' });
let fails = 0, n = 0;
const check = (name, ok, d) => { n++; if (!ok) { fails++; console.log('FAIL', name, d === undefined ? '' : d); } };
(async () => {
  const MC = ctx.MC, U = MC.charts.util;
  /* ---- ticks ---- */
  const labels = (t, f) => t.ticks.map(f || (v => MC.fmt.num(v)));
  const uniq = a => a.length === new Set(a).size;
  let t = U.niceTicks(0, 3, 5, [0, 1, 2, 3]);
  check('integer data over 0..3 gets whole-number ticks only', t.ticks.every(Number.isInteger) && uniq(labels(t)), JSON.stringify(t));
  t = U.niceTicks(0, 3, 5);
  check('without the flag fractional ticks are still allowed (rates)', t.ticks.some(v => !Number.isInteger(v)) || t.step >= 1, JSON.stringify(t));
  t = U.uniqueTicks(0, 3, 5, [0.4, 1.2, 2.9], v => String(Math.round(v)));
  check('uniqueTicks falls back to whole numbers when printed labels would repeat', uniq(labels(t, v => String(Math.round(v)))) && t.ticks.every(Number.isInteger), JSON.stringify(t));
  t = U.uniqueTicks(0, 1, 4, [0.1, 0.5], v => v.toFixed(2));
  check('uniqueTicks keeps fractional ticks for rates when labels differ', t.ticks.some(v => !Number.isInteger(v)), JSON.stringify(t));
  t = U.niceTicks(0, 1, 3, [0, 1]);
  check('0..1 integer data has exactly the ticks 0 and 1', t.ticks.join() === '0,1', JSON.stringify(t));
  t = U.niceTicks(0, 2500, 5, [0, 2500]);
  check('large integer ranges keep their normal nice step', t.ticks.length >= 3 && t.step >= 500, JSON.stringify(t));
  check('allInt', U.allInt([1, 2, 3]) && !U.allInt([1, 2.5]) && !U.allInt([]));

  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const w = MC.store.getState(), X = MC.metrics;
  /* ---- revenue: one definition, labelled spans ---- */
  const month = X.revenue(w), all = X.revenue(w, { fromDay: MC.time.DAY0 });
  check('credited since the start is never less than this month, and never above earned', all.goals >= month.goals - 1e-6 && all.credited <= all.earned + 1e-6, JSON.stringify([month, all]));
  const r = X.mission(w, 'm-lhw');
  const f = MC.explain.figure(w, { k: 'rev', part: 'goal', id: 'm-lhw' });
  check('goal figure explanation names the span and the month-only Home figure', f && /since they started/.test(f.text) && /this month only/.test(f.text) && f.name.indexOf(MC.fmt.money(r.revenue, { compact: true })) === 0, f && f.text);
  const fa = MC.explain.figure(w, { k: 'rev', part: 'goalsAll' });
  check('every-goal figure explanation says since the start and gives this month', fa && /since they started/.test(fa.text) && /this month/.test(fa.text), fa && fa.text);
  const cid = (w.missions.byId['m-lhw'].artifacts.filter(a => a.kind === 'campaign')[0] || {}).id;
  const fc = cid ? MC.explain.figure(w, { k: 'rev', part: 'campaign', id: cid }) : null;
  check('campaign return on spend explanation divides credited by cost', !cid || (fc && /divided by what it cost/.test(fc.text)), fc && fc.text);
  const fv = cid ? MC.explain.figure(w, { k: 'conv', id: cid }) : null;
  check('orders from clicks explanation says which are the won-back ones', !cid || (fv && /won back/.test(fv.text)), fv && fv.text);
  check('explain.figure(rev goal) is deterministic', JSON.stringify(f) === JSON.stringify(MC.explain.figure(w, { k: 'rev', part: 'goal', id: 'm-lhw' })));

  /* ---- planner: the offer and end date in the copy, the split in one line ---- */
  const parsed = MC.cbrief.parse('Gift guide by email and push, free shipping on gifts, ends Dec 18, $3k', w), br = Object.assign(MC.cbrief.defaults(w), parsed.patch), pn = MC.planner.plan(w, br);
  const lead = pn.sections.content.variants.map(v => v.fields.subject || v.fields.pushTitle || v.fields.sms);
  check('every lead line carries the offer and the end date', lead.length >= 4 && lead.every(x => /free shipping/i.test(x) && /Dec 18/.test(x)), JSON.stringify(lead));
  check('lead lines fit their limit', pn.sections.content.variants.every(v => (v.fields.subject || '').length <= 60 && (v.fields.pushTitle || '').length <= 40), JSON.stringify(lead));
  check('the channel split is one line from reach', /^Split by reach: /.test(pn.sections.budget.line) && pn.sections.budget.line.indexOf('\n') < 0, pn.sections.budget.line);
  check('no "$0.00" is printed in the plan trace', JSON.stringify(pn.trace).indexOf('$0.00') < 0);
  const pn2 = MC.planner.plan(w, br);
  check('planning is deterministic', JSON.stringify(pn.sections.content.variants) === JSON.stringify(pn2.sections.content.variants) && pn.sections.budget.line === pn2.sections.budget.line);
  const sms = MC.planner.plan(w, Object.assign({}, br, { channels: ['sms'], budget: 1500 }));
  const smsT = sms.sections.content.variants.map(v => v.fields.sms);
  check('an SMS keeps its link and carries offer and date', smsT.every(x => /free shipping/i.test(x) && /Dec 18/.test(x) && /\{link\}/.test(x) && x.length <= 160), JSON.stringify(smsT));
  const noOffer = MC.planner.plan(w, Object.assign({}, br, { offer: 'none' }));
  check('without an offer the copy is left as it was', noOffer.sections.content.variants.every(v => !/Ends Dec 18/.test(JSON.stringify(v.fields))), '');
  console.log(fails ? 'r7h-test: ' + fails + ' FAILED of ' + n : 'r7h-test: all ' + n + ' passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
