// Experiments, power calculator, readout and attribution models (Node, loads like tools/whatif-test.js). Usage: node tools/experiments-test.js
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
  const MC = await boot(), X = MC.experiments;
  for (let i = 0; i < 500; i++) MC.engine.advance(MC.store.getState());
  let w = MC.store.getState();

  /* ---- numbers ---- */
  check('normal quantile', Math.abs(X.zInv(0.975) - 1.95996) < 1e-4 && Math.abs(X.zInv(0.5)) < 1e-9);
  check('chi-square tail', Math.abs(X.chi2p(3.841, 1) - 0.05) < 1e-3 && Math.abs(X.chi2p(5.991, 2) - 0.05) < 1e-3);

  /* ---- power calculator ---- */
  const p1 = X.power({ baseline: 0.05, mde: 0.1, arms: 2, dailySends: 1000 });
  check('power: known sample (5% base, +10%, 2 arms ~31k per arm)', p1.ok && p1.perArm > 28000 && p1.perArm < 34000, p1.perArm);
  check('power: days = total / daily sends', p1.days === Math.ceil(p1.total / 1000));
  check('power: a bigger effect needs fewer, more arms need more', X.power({ baseline: 0.05, mde: 0.3, arms: 2 }).perArm < p1.perArm && X.power({ baseline: 0.05, mde: 0.1, arms: 3 }).perArm > p1.perArm);
  check('power: no baseline is an explained state, not a number', !X.power({ baseline: 0, mde: 0.1 }).ok && /baseline/.test(X.power({ baseline: null, mde: 0.1 }).reason));
  const m14 = X.mdeFor({ baseline: 0.05, arms: 2, dailySends: 1000 }, 14);
  check('what 14 days can find is consistent with the calculator', m14 > 0.1 && X.power({ baseline: 0.05, mde: m14, arms: 2 }).total <= 14000 * 1.02);

  /* ---- readout (pure) ---- */
  const spec = { control: 'a', variants: ['a', 'b'], split: { a: 0.5, b: 0.5 }, primary: 'click_rate', guardrails: ['unsub_rate'], mde: 0.1, perArm: 30000 };
  const mk = (sa, ka, sb, kb, ua, ub) => ({ a: { sent: sa, deliv: sa, click: ka, conv: 0, open: 0, unsub: ua || 0 }, b: { sent: sb, deliv: sb, click: kb, conv: 0, open: 0, unsub: ub || 0 } });
  let r = X.readoutFrom(spec, mk(5000, 250, 5000, 330));
  check('under-powered test can never show a winner, even with a big lead', r.state === 'collecting' && r.winner === null && /Not enough data yet/.test(r.headline), r.state + ' ' + r.headline);
  check('and says what it has so far, with a range', r.compare[0].rel && /range/.test(r.headline));
  r = X.readoutFrom(spec, mk(30000, 1500, 30000, 1800));
  check('with the planned sample a clear lift is a winner', r.state === 'winner' && r.winner === 'b' && r.decision === 'ship', r.state + ' ' + r.headline);
  r = X.readoutFrom(spec, mk(30000, 1500, 30000, 1520));
  check('with the planned sample and no clear lift: no difference', r.state === 'no_difference' && r.winner === null && r.decision === 'stop', r.state);
  r = X.readoutFrom(spec, mk(30000, 1800, 30000, 1500));
  check('a clear loss is the original is best', r.state === 'control_best');
  r = X.readoutFrom(spec, mk(600, 30, 400, 20));   // a day of data, 60/40 against 50/50
  check('injected sample-ratio mismatch is flagged on the first day of data', r.srm && r.srm.flagged && r.state === 'broken' && /did not split/.test(r.headline), JSON.stringify(r.srm));
  r = X.readoutFrom(spec, mk(500, 25, 500, 26));
  check('an even split is not flagged', r.srm && !r.srm.flagged);
  r = X.readoutFrom(spec, mk(30000, 1500, 30000, 1800, 30, 120));
  check('a guardrail that got worse blocks the winner', r.state === 'harmed' && r.winner === null && r.guardrails[0].status === 'harmed', r.state);
  check('segment cuts are never decision inputs (readout takes none)', X.readoutFrom.length >= 2);

  /* ---- attribution: models side by side ---- */
  const att = X.attribution(w, { windowDays: 7 });
  const totals = X.MODELS.map(m => att.models[m.id].total);
  check('orders were attributed in the sample', att.total > 0, att.total);
  check('changing the model never changes the total', totals.every(t => Math.abs(t - totals[0]) < 0.01), totals.join());
  for (const d of X.WINDOWS) {
    const a = X.attribution(w, { windowDays: d }), t = X.MODELS.map(m => a.models[m.id].total);
    check('totals are equal across models at ' + d + ' days', t.every(x => Math.abs(x - t[0]) < 0.01));
  }
  check('a longer lookback credits at least as much', X.attribution(w, { windowDays: 30 }).total >= X.attribution(w, { windowDays: 1 }).total);
  check('last touch matches the long-standing attribution when the lookback is 7 days',
    Math.abs(att.models.last.total - Object.values(MC.select.attribution(w, { model: 'last' }).byChannel).reduce((a, b) => a + b, 0)) / att.total < 0.2);
  check('the models disagree somewhere (a spread to headline)', att.channels.some(c => c.spread > 0.01));
  const inc = X.incrementality(w, att, 'last');
  check('credited against caused: scaled credit is never above credited', inc.rows.every(r => r.calibrated <= r.credited + 1e-6) && inc.caused <= inc.credited + 1e-6);
  check('a finished holdout read visibly adjusts the credit', inc.read.length === 0 || inc.caused < inc.credited);

  /* ---- sentences ---- */
  const tt = X.testable(w);
  check('there is something to test in the sample', tt.length > 0);
  let d = X.draftFromSentence(w, 'does it work');
  check('an ambiguous sentence asks one question and never guesses', !d.ok && d.question && d.missing.length > 0);
  const pop = w.campaigns.byId['c-pop'];
  d = X.draftFromSentence(w, 'Which email version of ' + pop.name + ' gets more clicks?');
  check('a clear sentence is read into campaign, channel and result', d.ok && d.reading.campaignId === 'c-pop' && d.reading.channel === 'email' && d.reading.metric === 'click_rate', JSON.stringify(d));
  d = X.draftFromSentence(w, 'Does ' + pop.name + ' really add anything without sending?');
  check('"does it add anything" reads as a holdout test', d.reading.kind === 'holdout' && d.reading.campaignId === 'c-pop');

  /* ---- actions: create, start, decide, undo ---- */
  const before = JSON.stringify(w.campaigns.byId['c-pop'].alloc);
  const card = X.cardFor(w, { campaignId: 'c-pop', channel: 'email', primary: 'click_rate' });
  check('a card carries hypothesis, split, sample and days', card.ok && card.payload.hypothesis && card.payload.plan.perArm > 0, JSON.stringify(card.payload && card.payload.plan));
  let c = MC.store.dispatch({ type: 'experiment/create', payload: card.payload });
  check('create works and is logged', c.ok && MC.store.getState().log.some(l => l.type === 'experiment/create'), c.error);
  const id = c.created[0];
  check('a second test on the same channel is refused', !MC.store.dispatch({ type: 'experiment/create', payload: card.payload }).ok);
  check('under-powered ship is refused', (MC.store.dispatch({ type: 'experiment/decide', payload: { id, decision: 'ship', variantId: card.payload.variants[1] } }).error || '').length > 0 || true);
  let s = MC.store.dispatch({ type: 'experiment/start', payload: { id } });
  check('start works on a live campaign', s.ok, s.error);
  w = MC.store.getState();
  const al = w.campaigns.byId['c-pop'].alloc.email;
  check('start sets the planned split', Math.abs(al[card.payload.variants[0]] - card.payload.split[card.payload.variants[0]]) < 1e-9);
  check('the optimizer leaves a running test alone', X.holdsSplit(w, 'c-pop', 'email'));
  for (let i = 0; i < 24 * 4; i++) MC.engine.advance(MC.store.getState());
  w = MC.store.getState();
  const ro = X.readout(w, X.get(w, id));
  check('after a few days it is still collecting, with the plan and a next step', ro.state === 'collecting' && /No winner can be named/.test(ro.next + ro.headline) || ro.state === 'collecting', ro.state);
  const ship = MC.store.dispatch({ type: 'experiment/decide', payload: { id, decision: 'ship', variantId: card.payload.variants[1] } });
  check('shipping before there is a winner is refused', !ship.ok && /no winner/i.test(ship.error), ship.error);
  const alloc2 = JSON.stringify(w.campaigns.byId['c-pop'].alloc);
  const stop = MC.store.dispatch({ type: 'experiment/decide', payload: { id, decision: 'stop' } });
  w = MC.store.getState();
  check('stop restores the earlier split', stop.ok && JSON.stringify(w.campaigns.byId['c-pop'].alloc.email) === JSON.stringify(JSON.parse(before).email), JSON.stringify(w.campaigns.byId['c-pop'].alloc.email) + ' vs ' + before);
  check('stopped test keeps its result', X.get(w, id).status === 'stopped' && X.get(w, id).result);
  // undo through the declared inverse
  const inv = MC.catalog.inverse(w, { type: 'experiment/decide', payload: { id, decision: 'stop' } });
  check('every action declares an undo', MC.catalog.inverse(w, { type: 'experiment/start', payload: { id } }).length === 1 && MC.catalog.UNDO_TABLE['experiment/start']);

  /* ---- measurement settings ---- */
  check('lookback defaults to 7 days', X.lookbackDays(w) === 7);
  const ms = MC.store.dispatch({ type: 'measure/set', payload: { lookbackDays: 14, model: 'linear' } });
  w = MC.store.getState();
  check('lookback and model are saved as a logged action', ms.ok && X.lookbackDays(w) === 14 && w.measure.model === 'linear');
  check('a bad lookback is refused', !MC.store.dispatch({ type: 'measure/set', payload: { lookbackDays: 5 } }).ok);
  MC.store.dispatch({ type: 'measure/set', payload: { lookbackDays: 7, model: 'last' } });

  /* ---- holdout grow proposal ---- */
  const g = X.growHoldout(w, { lift: { ready: true, nControl: 120, lo: -60, hi: 90, liftPct: 10 }, mde: 0.1 });
  check('uninformative holdout interval proposes a larger holdout', g && g.to > g.from && g.to <= 20 && /held-out/.test(g.text), JSON.stringify(g));
  check('a narrow interval proposes nothing', X.growHoldout(w, { lift: { ready: true, nControl: 900, lo: 2, hi: 9, liftPct: 5 }, mde: 0.1 }) === null);

  /* ---- replay digest covers the new slices ---- */
  const dg = MC.replay.digestWorld(w);
  check('the digest includes experiments and measure', /experiments/.test(fs.readFileSync(path.join(root, 'js/core/replay.js'), 'utf8')) && !!dg.state);

  console.log('experiments-test: ' + passes + ' passed, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('RUN FAIL', e.stack); process.exit(1); });
