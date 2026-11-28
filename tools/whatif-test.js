// Journey dry-run, what-if forecasts and the offer calculator (Node, loads like tools/smoke.js). Usage: node tools/whatif-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
async function boot() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Int8Array, Int16Array, Float32Array, Map, Set, Promise, WeakMap };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  await ctx.MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
(async () => {
  const MC = await boot(), W = MC.whatif;
  let w = MC.store.getState();
  for (let i = 0; i < 300; i++) w = MC.engine.advance(w);
  w = MC.store.getState();
  const digest = () => [MC.store.getState() === w, w.campaigns, w.variants, w.segments, w.meta.tick].map(x => typeof x === 'object' ? JSON.stringify(x).length : x).join('|');
  const d0 = digest();
  const real = Object.assign({}, w, { meta: Object.assign({}, w.meta, { real: { tz: 'UTC' } }) });
  const cks = w.campaigns.byId['c-cks'], wel = w.campaigns.byId['c-wel'];

  /* ---- D4: the walk ---- */
  const ppl = W.pickPeople(w, cks, 6);
  check('people to test with are real audience members, first name only', ppl.length === 6 && ppl.every(p => !/@|\d{3}-/.test(p.label)));
  const p0 = W.personFrom(w, ppl[0].idx);
  const a = W.dryRun(w, cks, p0, { behaviour: 'click' }), b = W.dryRun(w, cks, p0, { behaviour: 'click' });
  check('the walk is deterministic', JSON.stringify(a) === JSON.stringify(b));
  check('it starts at the entry and ends', a.ok && a.rows[0].type === 'entry' && a.end && a.end.hours >= 0);
  check('times only move forward', a.rows.every((r, i) => i === 0 || r.at >= a.rows[i - 1].at));
  const ig = W.dryRun(w, cks, p0, { behaviour: 'ignore' });
  const dec = r => r.rows.filter(x => x.type === 'decide').map(x => x.branch).join();
  check('what the person does changes the branch (opened? yes vs no)', /Yes/.test(dec(a)) && /No/.test(dec(ig)), dec(a) + ' | ' + dec(ig));
  const ordr = W.dryRun(w, cks, W.madeUp({}), { behaviour: 'order', exitOnOrder: true });
  check('ordering ends the journey when it exits on order', ordr.end.kind === 'order' || ordr.end.kind === 'exit', ordr.end.text);
  // consent: no SMS means the SMS step is skipped with the reason
  const smsJourney = W.dryRun(w, cks, W.madeUp({ can: { email: false, sms: false, push: false } }), {});
  check('no consent: sends are skipped and say why', smsJourney.rows.filter(r => r.type === 'send').every(r => r.status === 'skipped' && /never agreed/.test(r.why)));
  // quiet hours shift an SMS/push to the morning
  const steps = [{ id: 's1', type: 'entry', next: 's2' }, { id: 's2', type: 'send', channel: 'push', next: 's3' }, { id: 's3', type: 'exit' }];
  const cp = Object.assign({}, cks, { channels: ['email', 'push'], journey: { steps }, sendHour: { push: 23 } });
  const night = W.dryRun(w, cp, W.madeUp({ can: { push: true } }), { startTick: Math.floor(w.meta.tick / 24) * 24 + 23 });
  const sendRow = night.rows.filter(r => r.type === 'send')[0];
  check('quiet hours hold a push to the morning, in the person’s own time', sendRow && sendRow.shifts.length > 0 && /quiet hours/.test(sendRow.shifts[0]), JSON.stringify(sendRow && sendRow.shifts));
  // unsaved draft steps are what is tested
  const draft = steps.slice(0, 2).concat([{ id: 's3', type: 'wait', waitH: 48, next: 's4' }, { id: 's4', type: 'exit' }]);
  check('an unsaved draft is walked as drawn', W.dryRun(w, cks, p0, { steps: draft }).rows.some(r => r.type === 'wait'));
  check('a split sends a real person the way the live journey does', (() => { const sp = [{ id: 'a', type: 'entry', next: 'b' }, { id: 'b', type: 'split', split: [{ id: 'x', label: 'A', pct: 50, next: 'c' }, { id: 'y', label: 'B', pct: 50, next: 'c' }] }, { id: 'c', type: 'exit' }];
    const r = W.dryRun(w, cks, p0, { steps: sp }), x = MC.util.fnv1a(w.profiles.id[p0.idx] + '|' + cks.id + '|b') % 100; return r.rows[1].splitPicked === (x < 50 ? 'x' : 'y'); })());
  const prog = W.dryRun(w, wel, W.personFrom(w, ppl[1].idx), {});
  check('programs walk too', prog.ok && prog.rows.length > 2);
  check('nothing was dispatched or changed', digest() === d0);

  /* ---- D4: projected counts ---- */
  const pr = W.project(w, cks), prw = W.project(w, wel);
  check('projection: ranges that hold the middle, first step is the audience', pr.ok && Object.values(pr.rows).every(r => r.unknown || (r.enter.lo <= r.enter.mid && r.enter.mid <= r.enter.hi)) && pr.rows.s1.enter.mid === Math.round(pr.treated));
  check('projection: sends never exceed people reaching the step', Object.keys(pr.rows).every(id => !pr.rows[id].sends || pr.rows[id].sends.mid <= pr.rows[id].enter.mid + 1));
  check('projection: a program is per week', prw.ok && prw.program && prw.perWeek > 0);
  check('projection: not enough history says so instead of guessing', (() => { const w2 = Object.assign({}, w, { metrics: Object.assign({}, w.metrics, { days: [] }) }); const r = W.project(w2, cks); return r.ok && r.notes.length > 0 && Object.values(r.rows).some(x => x.unknown); })());
  check('rates need real history', W.rates(w, 'email').ok && !W.rates(Object.assign({}, w, { metrics: { days: [] } }), 'email').ok);

  /* ---- D5: what-if ---- */
  const today = MC.time.dayOf(w.meta.tick);
  const g = { metric: 'revenue', template: 'event', target: 20000, byDay: today + 14, budget: 5000, discountCap: null, channels: ['email', 'sms', 'push'] };
  const f1 = W.goalForecast(w, g), f2 = W.goalForecast(w, Object.assign({}, g, { budget: 10000 })), f3 = W.goalForecast(w, Object.assign({}, g, { channels: ['email'] }));
  check('goal forecast: a range with the middle inside it, and a chance against the target', f1.ok && f1.lo <= f1.mid && f1.mid <= f1.hi && f1.chance >= 0 && f1.chance <= 1);
  check('more budget moves the forecast, one channel less changes it', f2.ok && f2.mid > f1.mid && f3.ok && f3.mid !== f1.mid, f1.mid + ' ' + f2.mid + ' ' + f3.mid);
  check('a later deadline never forecasts less', W.goalForecast(w, Object.assign({}, g, { byDay: today + 24 })).mid >= f1.mid);
  check('a tighter discount limit changes the offer and the range', W.goalForecast(w, Object.assign({}, g, { discountCap: 0 })).mid !== f1.mid);
  check('goal forecast: honest when inputs are missing', !W.goalForecast(w, Object.assign({}, g, { budget: null })).ok && !W.goalForecast(w, Object.assign({}, g, { metric: 'unsubs' })).ok && !W.goalForecast(w, Object.assign({}, g, { channels: [] })).ok);
  check('goal forecast: other goals read in their own units', (() => { const r = W.goalForecast(w, { metric: 'reactivations', template: 'winback', target: 300, byDay: today + 14, budget: 3000, channels: ['email', 'sms'] }); return r.ok && r.unit === 'count'; })());
  const draftC = w.campaigns.byId['c-hgg'];
  const base = { budget: draftC.budget.total, days: Math.round((draftC.endTick - draftC.startTick) / 24), offer: draftC.offer || 'none', channels: draftC.channels };
  const c0 = W.campaignForecast(w, draftC, base), c1 = W.campaignForecast(w, draftC, Object.assign({}, base, { budget: base.budget * 2 })), c2 = W.campaignForecast(w, draftC, Object.assign({}, base, { channels: base.channels.slice(0, 1) }));
  check('campaign forecast matches the launch forecast when nothing changes', c0.ok && Math.abs(c0.mid - MC.launch.forecast(w, draftC).mid) < 1e-6 * c0.mid + 1);
  check('campaign forecast: more budget, more revenue; fewer channels, less', c1.ok && c1.mid > c0.mid && c2.ok && c2.mid < c0.mid, [c0.mid, c1.mid, c2.mid].join(' '));
  check('campaign forecast: switching the offer changes the range and keeps it ordered', (() => { const r = W.campaignForecast(w, draftC, Object.assign({}, base, { offer: 'pct25' })); return r.ok && r.mid !== c0.mid && r.lo <= r.mid && r.mid <= r.hi; })());
  check('real workspace: no audience, no simulated forecast', (() => { const r = W.goalForecast(real, g); return !r.ok && /audience/.test(r.reason); })());
  check('real workspace: history only (or an honest reason)', (() => { const r = W.goalForecast(real, Object.assign({}, g, { segmentId: w.segments.order[0] })); return r.ok ? r.basis === 'history' : !!r.reason; })());

  /* ---- D6: offer calculator ---- */
  const oc = W.offerCurve(w, 'c-hgg');
  check('curve: depths 0 to 40 with extra orders rising and margin after falling', oc.ok && oc.rows.length === 9 && oc.rows.every((r, i) => i === 0 || (r.extra.mid >= oc.rows[i - 1].extra.mid && r.marginAfter <= oc.rows[i - 1].marginAfter)));
  check('curve: the margin floor is marked where a percent offer reaches it', oc.floorDepth > 0 && oc.rows.every(r => r.floorOk === (r.depth <= oc.floorDepth)), oc.floorDepth);
  check('curve: it agrees with the Planner’s numbers at the depths we measured', (() => { const f = MC.offers.forecast(w, 'c-hgg'), o = f.options.filter(x => x.key === 'pct15')[0], r = oc.rows.filter(x => x.depth === 15)[0]; return Math.abs(o.extra.mid - r.extra.mid) < 0.5 && Math.abs(o.net.mid - r.net.mid) < 1; })());
  check('curve: ranges are ordered', oc.rows.every(r => r.net.lo <= r.net.mid && r.net.mid <= r.net.hi));
  check('real workspace: stops at the deepest discount it has history for, or says why', (() => { const r = W.offerCurve(real, null); return r.ok ? r.basis === 'history' && r.rows.every(x => x.depth <= r.maxDepth) : !!r.reason; })());
  check('real workspace without history: an honest reason', (() => { const w2 = Object.assign({}, real, { campaigns: Object.assign({}, w.campaigns, { order: [], byId: {} }) }); const r = W.offerCurve(w2, null); return !r.ok && !!r.reason; })());
  check('still nothing changed', digest() === d0);

  console.log(passes + ' passed, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ERROR', e && e.stack || e); process.exit(1); });
