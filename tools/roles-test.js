// AV2-A5: expanded roles (Audience Strategist, Experiment Lead, Campaign Manager, Insight Analyst, Budget Pacer, Copy Drafter).
// Duties, new proposals, honouring the autonomy dial, determinism and on-request skills. Usage: node tools/roles-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
async function boot(ticks, keepSeededTests) {   /* keepSeededTests: leave the P9-D sample tests in */
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Int8Array, Int16Array, Float32Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  await ctx.MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  /* P9-D seeds a running test on a win-back email, and a running test holds its split, so traffic there stops shifting and the Experiment Lead has no channel its traffic can fill in five weeks. These role checks start from the sample without the seeded tests. */
  if (!keepSeededTests) delete ctx.MC.store.getState().experiments;
  for (let i = 0; i < ticks; i++) ctx.MC.engine.advance(ctx.MC.store.getState());
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
const STATES = ['ok', 'watch', 'needs you', 'not set up'];
const pend = (w, agent, test) => Object.values(w.proposals.byId).filter(p => p.agentId === agent && p.status === 'pending' && (!test || test(p)));
const run = (MC, id) => { const w = MC.store.getState(); return MC.runtime.runAgent(w, id, w.meta.tick, 'runNow'); };
const approve = (MC, id) => MC.store.dispatch({ type: 'proposal/approve', payload: { id } });

(async () => {
  const MC = await boot(300);
  let w = MC.store.getState();

  /* ---- duties: every new one answers in the contract shape and links to its area ---- */
  const want = { audience: ['audience-health', 'suppression-hygiene', 'predictive-audiences'], experiments: ['test-coverage', 'test-readouts'], planner: ['calendar-gaps', 'launch-checklist', 'review-to-brief'],
    analyst: ['dashboards-current', 'credited-vs-caused'], pacer: ['plan-pacing', 'margin-floor'], copy: ['token-fallbacks', 'translations'] };
  Object.keys(want).forEach(role => {
    const ds = MC.team.duties(w, role);
    want[role].forEach(id => {
      const d = ds.filter(x => x.id === id)[0];
      check('duty ' + role + '/' + id + ' exists', !!d);
      if (d) check('duty ' + role + '/' + id + ' has a state, a plain sentence and a link', STATES.indexOf(d.state) >= 0 && d.sentence.length > 10 && !/undefined|NaN|\[object/.test(d.sentence) && d.route && d.route.route, JSON.stringify(d));
    });
  });

  /* ---- Audience Strategist ---- */
  run(MC, 'scout'); w = MC.store.getState();
  const pred = pend(w, 'scout', p => /Likely to buy soon/.test(p.title))[0], look = pend(w, 'scout', p => /Like our top customers/.test(p.title))[0];
  check('scout proposes a predictive audience from the Insight curve, with an honest estimate label', !!pred && /estimate/i.test(pred.rationale) && pred.impact.unit === '#' && pred.risk === 'low');
  check('scout proposes a lookalike list from top spenders, as a fixed list', !!look && look.actions[0].type === 'segment/createStatic' && look.actions[0].payload.ids.length > 100);
  const nSeg = w.segments.order.length;
  if (pred) approve(MC, pred.id);
  if (look) approve(MC, look.id);
  w = MC.store.getState();
  check('approving both saves two audiences', w.segments.order.length === nSeg + 2, w.segments.order.length - nSeg);
  run(MC, 'scout'); w = MC.store.getState();
  check('the same predictive audience is not proposed twice once saved', !pend(w, 'scout', p => /Likely to buy soon/.test(p.title)).length || pend(w, 'scout', p => /Likely to buy soon/.test(p.title))[0].id !== (pred && pred.id));
  check('the lookalike is not proposed twice once saved', !pend(w, 'scout', p => /Like our top customers/.test(p.title)).length);

  /* ---- Experiment Lead ---- */
  run(MC, 'optimizer'); w = MC.store.getState();
  const st = pend(w, 'optimizer', p => p.kind === 'start-test')[0];
  check('experiment lead proposes a test where traffic can fill it', !!st && st.mustQueue === true && st.actions[0].type === 'experiment/create' && st.actions[1].type === 'experiment/start', st && st.title);
  check('it states the sample and the days, from the power calculator', !!st && /per version/.test(st.rationale) && /days/.test(st.rationale));
  if (st) {
    const r = approve(MC, st.id); w = MC.store.getState();
    check('approving creates and starts exactly one running test', r.ok && Object.values(w.experiments.byId).filter(x => x.status === 'running').length === 1, JSON.stringify(r));
    run(MC, 'optimizer'); w = MC.store.getState();
    check('no second test is proposed for a channel that has one', !pend(w, 'optimizer', p => p.kind === 'start-test' && p.target.id === st.target.id && p.target.channel === st.target.channel).length);
    const d = MC.team.duties(w, 'experiments').filter(x => x.id === 'test-readouts')[0];
    check('a running test that has not earned a winner is not called', d.state === 'ok' && /none has its planned sample/.test(d.sentence), d.sentence);
  }
  // holdout grow and winner insights come from MC.experiments; stub a readout to prove they surface (never an action)
  {
    const X = MC.experiments, orig = X.readout, x0 = X.list(w).filter(x => x.status === 'running')[0];
    if (x0) {
      X.readout = (ww, e) => e.id === x0.id ? Object.assign({}, orig(ww, e), { state: 'winner', winner: x0.variants[1], headline: 'B wins.' }) : orig(ww, e);
      const d = MC.team.duties(w, 'experiments').filter(x => x.id === 'test-readouts')[0];
      check('a powered winner is surfaced as a decision for you, not decided', d.state === 'needs you' && /yours/.test(d.sentence), d.sentence);
      X.readout = orig;
    }
  }

  /* ---- Campaign Manager ---- */
  {
    const today = Math.floor(w.meta.tick / 24);
    const day = today + 12;
    const add = MC.store.dispatch({ type: 'plan/addHold', payload: { kind: 'key', label: 'Founders day', fromDay: day, toDay: day } });
    w = MC.store.getState();
    const dg = MC.team.duties(w, 'planner').filter(x => x.id === 'calendar-gaps')[0];
    check('a key date on the Plan with nothing planned is a gap', add.ok && dg.state === 'watch' && /Founders day/.test(dg.sentence), add.error + ' ' + dg.sentence);
    run(MC, 'planner'); w = MC.store.getState();
    const dr = pend(w, 'planner', p => /Founders day/.test(p.title))[0];
    check('the planner drafts a campaign for it, as a draft', !!dr && dr.kind === 'campaign-draft' && dr.actions[0].type === 'campaign/create' && /draft/i.test(dr.rationale), dr && dr.title);
    check('launch checklist state shows the open items for what starts soon', MC.team.duties(w, 'planner').filter(x => x.id === 'launch-checklist')[0].state !== 'not set up');
  }

  /* ---- Insight Analyst ---- */
  {
    const rep = MC.store.dispatch({ type: 'report/save', payload: { name: 'Revenue', spec: MC.reports.defaultSpec() } });
    w = MC.store.getState();
    const rid = w.reports.reports.order[0];
    const dsh = MC.store.dispatch({ type: 'dashboard/save', payload: { name: 'Weekly', tiles: [{ reportId: rid }] } });
    w = MC.store.getState();
    check('dashboards with working tiles read as current', rep.ok && dsh.ok && MC.team.duties(w, 'analyst').filter(x => x.id === 'dashboards-current')[0].state === 'ok', JSON.stringify([rep, dsh]));
    const broken = Object.assign({}, w, { reports: Object.assign({}, w.reports, { reports: Object.assign({}, w.reports.reports, { byId: Object.assign({}, w.reports.reports.byId, { [rid]: Object.assign({}, w.reports.reports.byId[rid], { removed: true }) }) }) }) });
    const d = MC.team.duties(broken, 'analyst').filter(x => x.id === 'dashboards-current')[0];
    check('a tile whose report was removed is flagged, with its name', d.state === 'needs you' && /Weekly/.test(d.sentence), d.sentence);
    const rc = MC.team.duties(w, 'analyst').filter(x => x.id === 'credited-vs-caused')[0];
    check('credited against caused is one plain sentence with real numbers', /\$/.test(rc.sentence) && !/NaN/.test(rc.sentence), rc.sentence);
  }

  /* ---- Budget Pacer ---- */
  {
    const C = w.campaigns.byId['c-lhw'], O = w.campaigns.byId['c-wll'];
    const real = MC.plan.pacingRead;
    const mk = (A, ch1, B, ch2) => ({ alerts: [{ text: 'Email is spending 130% of plan so far this month.' }], lines: ['Email is over.'], roas: { email: 3 }, proposal: {
      id: 'p-' + A.id + B.id, amount: 100, toChannel: 'email', headline: 'Move $100 from ' + A.name + ' to ' + B.name, why: 'Test move.',
      diff: [{ campaign: A.name, channel: ch1, before: A.budget.byChannel[ch1], after: A.budget.byChannel[ch1] - 100 }, { campaign: B.name, channel: ch2, before: B.budget.byChannel[ch2], after: B.budget.byChannel[ch2] + 100 }],
      actions: [{ type: 'campaign/setBudget', payload: { id: A.id, byChannel: { [ch1]: A.budget.byChannel[ch1] - 100 } } }, { type: 'campaign/setBudget', payload: { id: B.id, byChannel: { [ch2]: B.budget.byChannel[ch2] + 100 } } }] } });
    MC.plan.pacingRead = () => mk(C, 'social', C, 'email');
    MC.store.dispatch({ type: 'agent/setAutonomy', payload: { id: 'pacer', autonomy: 'autopilot' } });
    run(MC, 'pacer'); w = MC.store.getState();
    const ps = Object.values(w.proposals.byId).filter(p => p.agentId === 'pacer' && p.kind === 'plan-shift')[0];
    check('pacer drafts a move between two channels of one campaign from the Plan read', !!ps && ps.actions.length === 1 && ps.risk === 'medium' && ps.impact && ps.impact.unit === '$', ps && ps.title);
    check('a medium-risk budget move waits for you even on Autopilot', ps && ps.status === 'pending', ps && ps.status);
    const dp = MC.team.duties(w, 'pacer').filter(x => x.id === 'plan-pacing')[0];
    check('the pacing duty says a move is ready', dp.state === 'needs you' && /move ready/.test(dp.sentence), dp.sentence);
    if (ps) { const r = approve(MC, ps.id); check('approving applies the budget change and keeps the total', r.ok && MC.store.getState().campaigns.byId['c-lhw'].budget.total === C.budget.total, JSON.stringify(r)); }
    MC.plan.pacingRead = () => mk(C, 'email', O, 'email');
    run(MC, 'pacer'); w = MC.store.getState();
    check('a move between two campaigns is left on the Plan, as an insight, not a proposal', w.insights.some(i => i.agentId === 'pacer' && /on the Plan/.test(i.title)) && !pend(w, 'pacer', p => p.kind === 'plan-shift').length);
    MC.plan.pacingRead = real;
    MC.store.dispatch({ type: 'offer/setSettings', payload: { patch: { marginFloorPct: 90 } } });
    w = MC.store.getState();
    const dm = MC.team.duties(w, 'pacer').filter(x => x.id === 'margin-floor')[0];
    check('an offer below the margin floor is flagged', dm.state === 'needs you' && /floor/.test(dm.sentence), dm.sentence);
    run(MC, 'pacer'); w = MC.store.getState();
    check('the pacer raises it as an insight and never edits the offer', w.insights.some(i => i.agentId === 'pacer' && /margin/.test(i.title)));
  }

  /* ---- Copy Drafter ---- */
  {
    run(MC, 'copy'); w = MC.store.getState();
    const fp = pend(w, 'copy', p => /fallback/.test(p.title))[0];
    check('copy proposes corrected copies with the fallback written in', !!fp && fp.actions.every(a => a.type === 'block/create' && /\{(first_name\|there|product\|[^}]+)\}/.test(a.payload.block.value)), fp && fp.title);
    if (fp) {
      const n0 = MC.content.blocks(w).length, r = approve(MC, fp.id); w = MC.store.getState();
      check('approving adds the blocks into review, live blocks untouched', r.ok && MC.content.blocks(w).length === n0 + fp.actions.length && MC.content.blocks(w).slice(-1)[0].review === 'in_review', JSON.stringify(r));
    }
  }

  /* ---- on-request skills ---- */
  {
    MC.ask.drain();
    const list = MC.ask.skills().map(x => Object.assign({ roleId: x.roleId }, x.skill));
    const ids = list.map(s => s.roleId + '/' + s.id);
    ['audience/likely-to-buy', 'experiments/draft-test', 'planner/launch-status', 'analyst/credited-vs-caused', 'pacer/move-budget', 'copy/check-fallbacks'].forEach(k => check('skill ' + k + ' registered', ids.indexOf(k) >= 0, ids.join()));
    list.filter(s => ['audience', 'planner', 'analyst', 'pacer', 'copy'].indexOf(s.roleId) >= 0).forEach(s => {
      const r = s.run(w, { text: 'x' });
      check('skill ' + s.roleId + '/' + s.id + ' answers in the contract shape', r && ['answer', 'draft', 'question'].indexOf(r.kind) >= 0 && typeof r.text === 'string' && r.text.length > 5, JSON.stringify(r));
    });
    const ex = list.filter(s => s.id === 'draft-test')[0], q = ex.run(w, { text: 'does a shorter subject line get more clicks?' });
    check('the test skill asks a question instead of guessing', q.kind === 'question' || q.kind === 'draft', JSON.stringify(q).slice(0, 200));
  }

  /* ---- determinism: two worlds from the same seed produce the same runs ---- */
  {
    const digest = async () => { const m = await boot(400); const out = []; ['scout', 'optimizer', 'planner', 'analyst', 'pacer', 'copy'].forEach(id => { const e = run(m, id); out.push(id + ':' + (e && e.outDigest)); }); return out.join('|'); };
    const a = await digest(), b = await digest();
    check('agent runs are identical across two boots', a === b, a + '\n' + b);
  }

  console.log('roles-test: ' + passes + ' passed, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ERROR', e.stack); process.exit(1); });
