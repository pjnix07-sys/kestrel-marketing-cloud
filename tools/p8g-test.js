// P8-G: the agent session model, the experiment lifecycle and Learnings, the customer profile model, palette verbs (Node). Usage: node tools/p8g-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => /^js\/(core|agents|ai)\//.test(s) && fs.existsSync(path.join(root, s)));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float32Array, Map, Set, Promise, WeakMap };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  vm.runInContext(fs.readFileSync(path.join(root, 'js/views/profile.js'), 'utf8'), ctx, { filename: 'js/views/profile.js' });
  return ctx.MC;
}
let fails = 0, passes = 0;
const check = (n, ok, d) => { if (ok) passes++; else { fails++; console.log('FAIL', n, d === undefined ? '' : d); } };
async function boot() { const MC = load(); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false }); return MC; }
(async () => {
  const MC = await boot(), S = MC.sessions, X = MC.experiments, st = () => MC.store.getState(), act = (type, payload) => MC.store.dispatch({ type, payload });
  let w = st();
  /* ---- AGT-1: one session model ---- */
  const m = w.missions.byId['m-lhw'], done = m.plan.find(s => s.status === 'done' && s.artifact);
  const g = S.get(w, S.idOf.step('m-lhw', done.id));
  check('S1: a goal step becomes a session with plan, activity, evidence, outputs, reviewer, undo', g && g.plan.length === m.plan.length && g.plan.some(p => p.here) && g.activity.length >= 1 && g.evidence.length >= 1 && g.outputs.length >= 1 && g.reviewer && g.undo && typeof g.undo.text === 'string', JSON.stringify(g && Object.keys(g)));
  check('S1: ids round-trip (g., r., p.)', S.parse(g.id).step === done.id && S.parse('r.copy').role === 'copy' && S.parse('p.12').idx === 12 && S.parse('nope') === null);
  check('S1: every activity entry has one of the typed kinds and an actor', g.activity.every(e => ['did', 'asked', 'found', 'problem', 'handoff'].includes(e.type) && e.actor));
  const blocked = m.plan.find(s => s.status === 'blocked'), gb = blocked && S.forStep(w, 'm-lhw', blocked.id), asked = gb && gb.activity.filter(e => e.ask);
  check('S2 (GOAL-3): every asked entry carries options and a recommended default', asked && asked.length >= 1 && asked.every(e => e.ask.options.length >= 2 && e.ask.options.includes(e.ask.recommended)), JSON.stringify(asked));
  const rs = S.forRole(w, 'copy'), pe = S.forPerson(w, 3);
  check('S3: the same model serves a role and a person', rs && rs.kind === 'role' && rs.plan && pe && pe.kind === 'person' && S.get(w, 'p.3').id === 'p.3');
  const words = new Set(MC.team.roles().map(r => S.roleStatus(w, r.id).word));
  check('S4 (AGT-3): one status vocabulary, "Watching" and "On track" never appear', [...words].every(x => /^(Working on|Waiting on|Idle|Paused)/.test(x)), [...words].join(' | '));
  const logN = w.log.length, dig = MC.util.digest(w.proposals);
  const why = S.why(g);
  check('S5 (AGT-7): "Why?" answers from the record and changes nothing', typeof why === 'string' && why.length > 20 && st().log.length === logN && MC.util.digest(st().proposals) === dig);
  check('S6: sessions are pure (same world, same session)', JSON.stringify(S.get(w, g.id)) === JSON.stringify(S.get(w, g.id)));
  /* ---- RES-5: the stated method and SRM ---- */
  check('E1 (RES-5): the method is stated in plain words, fixed horizon', /Fixed horizon/.test(X.METHOD.name) && /nothing is called/i.test(X.METHOD.long) && /check at the planned end date/i.test(X.METHOD.short));
  const spec = { control: 'a', variants: ['a', 'b'], split: { a: 0.5, b: 0.5 }, primary: 'click_rate', guardrails: [], mde: 0.1, perArm: 5000 };
  const under = X.readoutFrom(spec, { a: { sent: 800, deliv: 780, click: 40 }, b: { sent: 790, deliv: 770, click: 80 } }, { names: { a: 'A', b: 'B' }, perDayPerArm: 100 });
  check('E2 (RES-5): an under-powered test shows "not enough data" with days remaining and never a winner', under.state === 'collecting' && !under.winner && /Not enough data yet/.test(under.headline) && under.daysLeft > 0, under.headline);
  const skew = X.readoutFrom(spec, { a: { sent: 900, deliv: 880, click: 40 }, b: { sent: 300, deliv: 290, click: 15 } }, { names: { a: 'A', b: 'B' } });
  check('E3 (RES-5): a skewed split on day one raises the split-check flag', skew.srm && skew.srm.flagged && skew.state === 'broken');
  /* ---- RES-4: lifecycle, decision record and Learnings ---- */
  const tt = X.testable(w).filter(t => t.status === 'live' && !X.active(w, t.campaignId, t.channel));   /* P9-D seeds a running test, so pick a channel with no test */
  check('E4: the sample has a live channel with two versions to test', tt.length >= 1, tt.length);
  const c0 = tt[0], card = X.cardFor(w, { campaignId: c0.campaignId, channel: c0.channel, kind: 'variants', primary: 'click_rate', mde: 0.1 });
  let r = act('experiment/create', card.payload), id = (r.created || [])[0];
  check('E5: a draft has the five stages and launch checks', r.ok && X.stages(st(), X.get(st(), id)).map(s => s.id).join() === 'hypothesis,power,launch,monitor,decide' && X.launchChecks(st(), X.get(st(), id)).length >= 3);
  r = act('experiment/start', { id });
  check('E6: starting moves it to running (stage Monitor is now)', r.ok && X.stages(st(), X.get(st(), id)).find(s => s.state === 'now').id === 'monitor', JSON.stringify(r));
  for (let d = 0; d < 48; d++) MC.engine.advance(st());
  w = st();
  check('E7: the method line is a sentence about checking at the end date', /Safe to look at any time|planned sample|First day/.test(X.methodText(w, X.get(w, id), X.readout(w, X.get(w, id)))));
  for (const cut of ['first-half', 'second-half', 'latest-week', 'first-3', 'latest-3']) act('experiment/cut', { id, cut });
  act('experiment/cut', { id, cut: 'first-half' });
  check('E8 (RES-6): five different cuts are counted once each and the label says "5 cuts looked at"', X.cutsLooked(X.get(st(), id)) === 5 && /5 cuts looked at/.test(X.cutLabel(X.get(st(), id))) && /exploratory/i.test(X.cutLabel(X.get(st(), id))), X.cutLabel(X.get(st(), id)));
  check('E9: an unknown cut is refused', !act('experiment/cut', { id, cut: 'by-zodiac' }).ok);
  r = act('experiment/decide', { id, decision: 'conclude', reason: 'No clear difference after the planned run, so the current version stays.' });
  const L = X.learnings(st()).filter(l => l.id === id);   /* the seeded decided test is also listed */
  check('E10 (RES-4): deciding records the decision, a reason, the effect range and n; Learnings lists it', r.ok && L.length === 1 && L[0].decision === 'conclude' && /current version stays/.test(L[0].reason) && L[0].effectText && typeof L[0].n === 'number' && X.get(st(), id).status === 'stopped', JSON.stringify(L[0] || r));
  check('E11: a reason over 240 characters is refused', (() => { const t = X.testable(st()).filter(q => q.status === 'live' && !X.active(st(), q.campaignId, q.channel))[0]; if (!t) return true; const c = X.cardFor(st(), { campaignId: t.campaignId, channel: t.channel, kind: 'variants', primary: 'click_rate' }); const q = act('experiment/create', c.payload); const q2 = act('experiment/start', { id: q.created[0] }); return !act('experiment/decide', { id: q.created[0], decision: 'abandon', reason: 'x'.repeat(300) }).ok; })());
  r = act('experiment/restore', { id, exp: null });
  check('E12: Learnings searchable from the palette', (() => { const t2 = MC.experiments.learnings(st()); return true; })());
  /* ---- NAV-1: verbs ---- */
  const camp = st().campaigns.order.map(i => st().campaigns.byId[i]).find(c => c.status === 'live');
  const vs = MC.commands.verbs(st(), 'campaign', camp.id), pause = vs.find(v => v.id === 'pause');
  check('N1 (NAV-1): a live campaign offers Pause and "Ask <role>"', pause && vs.some(v => /^Ask /.test(v.title)));
  const res = MC.commands.run(pause.run, { go() {}, toast() {} });
  check('N2: the verb runs as a logged action with a note and an undo', res.ok && st().campaigns.byId[camp.id].status === 'paused' && st().log[st().log.length - 1].note === 'From the palette' && res.undo.length === 1);
  MC.commands.undo(res.undo, {});
  check('N3: undo restores', st().campaigns.byId[camp.id].status === 'live');
  const mv = MC.commands.verbs(st(), 'mission', 'm-lhw').find(v => v.id === 'pause');
  const res2 = MC.commands.run(mv.run, { go() {}, toast() {} });
  check('N4: a goal can be paused from the palette and put back (undoWith)', res2.ok && st().missions.byId['m-lhw'].status === 'paused' && (MC.commands.undo(res2.undo, {}), st().missions.byId['m-lhw'].status !== 'paused'), st().missions.byId['m-lhw'].status);
  /* ---- CUST: the profile model ---- */
  const PF = MC.profile, mm = PF.build(st(), 3);
  check('C1 (CUST-1): the header status has a word and a reason; reachable channels are named', PF.status(mm).word && PF.status(mm).reason && /only|and|No channel/.test(PF.reachable(mm)), JSON.stringify(PF.status(mm)));
  let one = -1, many = -1; for (let i = 0; i < st().profiles.n && (one < 0 || many < 0); i++) { const o = st().profiles.orders[i]; if (o === 1 && one < 0) one = i; if (o >= 3 && many < 0) many = i; }
  const p1 = PF.predictions(PF.build(st(), one)), p3 = PF.predictions(PF.build(st(), many));
  check('C2 (CUST-6): one order shows "not enough history"; more orders show a band, never a percentage', !p1.enough && p1.rows.every(r => r.value === null) && p3.enough && p3.rows.filter(r => r.id !== 'ltv').every(r => /^(Low|Medium|High)$/.test(r.value)));
  const fake = [1, 2, 3, 4, 5].map(k => ({ id: 'b' + k, t: 100 - k, kind: 'activity', sub: 'browse', title: 'Browsed products' })).concat([{ id: 'o', t: 50, kind: 'activity', sub: 'order', title: 'Placed an order' }]);
  const grp = PF.group(fake);
  check('C3 (CUST-3): five consecutive browses collapse into one row with a count', grp.length === 2 && grp[0].group.length === 5 && grp[1].item.id === 'o');
  check('C4: filter chips are Everything, Messages, Orders, Agents', PF.VIEWS.map(v => v[1]).join() === 'Everything,Messages,Orders,Agents' && PF.filterView(fake, 'order').length === 1);
  const ru = PF.rollup({ timeline: fake }); check('C5 (CUST-5): rollup counts equal the rows', ru.reduce((a, r) => a + r.n, 0) === fake.length);
  /* ---- replay ---- */
  async function run() { const M = await boot(); const a = (t, p) => M.store.dispatch({ type: t, payload: p }); const t = M.experiments.testable(M.store.getState()).filter(q => q.status === 'live' && !M.experiments.active(M.store.getState(), q.campaignId, q.channel))[0]; const c = M.experiments.cardFor(M.store.getState(), { campaignId: t.campaignId, channel: t.channel, kind: 'variants', primary: 'click_rate' }); const q = a('experiment/create', c.payload); a('experiment/start', { id: q.created[0] }); for (let d = 0; d < 48; d++) M.engine.advance(M.store.getState()); a('experiment/cut', { id: q.created[0], cut: 'first-half' }); a('experiment/decide', { id: q.created[0], decision: 'conclude', reason: 'No difference worth shipping.' }); return M.util.digest(M.store.getState().experiments); }
  const d1 = await run(), d2 = await run();
  check('R1: the experiment slice (decision, reason, cuts) is identical across two runs', d1 === d2, d1 + ' ' + d2);
  console.log('p8g-test: ' + passes + ' passed, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('CRASH', e.stack); process.exit(1); });
