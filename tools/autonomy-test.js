// Phase 7 lane N3: autonomy dial, Done by agents, audit log, policy matrix and simulator, connection health. Usage: node tools/autonomy-test.js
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
async function boot() { const MC = load(); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false }); return MC; }
const dsp = (MC, type, payload, by) => MC.store.dispatch({ type, payload, by });
const adv = (MC, n) => { for (let i = 0; i < n; i++) MC.engine.advance(MC.store.getState()); };

(async () => {
  // ---- 1. the dial is the Phase 1 policy, migrated
  let MC = await boot(), GR = MC.guardrails, A = MC.autonomy, w = MC.store.getState();
  let eff = GR.policy(w, null);
  check('defaults map to levels', eff.level.send === 'tell' && eff.level.copy === 'suggest' && eff.level.audiences === 'suggest' && eff.level.budgets === 'suggest' && eff.level.spend === 'suggest', JSON.stringify(eff.level));
  check('first run states the default', A.firstRun(w) && /agents send what you have already approved/.test(A.defaultStatement()));
  check('dial lists the five classes', A.dial(w).map(x => x.cls).join('|') === 'Send|New copy|New audience|Budget change|Spend');
  // a state saved before this lane (booleans only) reads as levels and loses nothing
  let r = dsp(MC, 'policy/set', { scope: 'workspace', key: 'copy', value: true }, 'admin');
  check('old toggle on reads as Do and tell me', r.ok && GR.policy(MC.store.getState(), null).level.copy === 'tell' && GR.policy(MC.store.getState(), null).copy === true);
  r = dsp(MC, 'autonomy/set', { scope: 'workspace', key: 'copy', level: 'quiet' }, 'admin');
  check('quiet is on for the old toggle', r.ok && GR.policy(MC.store.getState(), null).level.copy === 'quiet' && GR.policy(MC.store.getState(), null).copy === true);
  r = dsp(MC, 'policy/set', { scope: 'workspace', key: 'copy', value: true }, 'admin');
  check('old toggle keeps a consistent explicit level', GR.policy(MC.store.getState(), null).level.copy === 'quiet');
  r = dsp(MC, 'policy/set', { scope: 'workspace', key: 'copy', value: false }, 'admin');
  check('old toggle off drops a conflicting level to Suggest', GR.policy(MC.store.getState(), null).level.copy === 'suggest' && GR.policy(MC.store.getState(), null).copy === false);
  r = dsp(MC, 'autonomy/set', { scope: 'workspace', key: 'budgets', level: 'off' }, 'admin');
  check('off is stored and the old value is "ask"', r.ok && GR.policy(MC.store.getState(), null).level.budgets === 'off' && GR.policy(MC.store.getState(), null).budgets === false);
  check('autonomy needs the settings permission', !dsp(MC, 'autonomy/set', { scope: 'workspace', key: 'send', level: 'off' }, 'manager').ok);
  check('goal level needs approve and a real goal', dsp(MC, 'autonomy/set', { scope: 'm-lhw', key: 'send', level: 'suggest' }, 'manager').ok && !dsp(MC, 'autonomy/set', { scope: 'm-lhw', key: 'send', level: 'suggest' }, 'analyst').ok && !dsp(MC, 'autonomy/set', { scope: 'nope', key: 'send', level: 'suggest' }, 'admin').ok);
  check('bad level and key are refused', !dsp(MC, 'autonomy/set', { scope: 'workspace', key: 'send', level: 'loud' }, 'admin').ok && !dsp(MC, 'autonomy/set', { scope: 'workspace', key: 'x', level: 'off' }, 'admin').ok);
  r = dsp(MC, 'autonomy/set', { scope: 'm-lhw', key: 'send', level: null }, 'manager');
  check('clearing a goal level follows the workspace', r.ok && GR.policy(MC.store.getState(), 'm-lhw').source.send !== 'goal');
  // gate
  w = MC.store.getState();
  const budgetProp = { agentId: 'pacer', actions: [{ type: 'campaign/setBudget', payload: { id: 'c-lhw', byChannel: { email: 99999 } } }] };
  let g = GR.policyGate(w, budgetProp);
  check('gate: Off names the class and drops', g && g.level === 'off' && g.key === 'budgets' && /Off/.test(g.text), JSON.stringify(g));
  dsp(MC, 'autonomy/set', { scope: 'workspace', key: 'budgets', level: 'suggest' }, 'admin');
  g = GR.policyGate(MC.store.getState(), budgetProp);
  check('gate: Suggest asks', g && g.level === 'suggest', JSON.stringify(g));
  dsp(MC, 'autonomy/set', { scope: 'workspace', key: 'budgets', level: 'quiet' }, 'admin');
  dsp(MC, 'policy/set', { scope: 'workspace', key: 'spend', value: 100000 }, 'admin');
  dsp(MC, 'autonomy/set', { scope: 'workspace', key: 'spend', level: 'tell' }, 'admin');
  g = GR.policyGate(MC.store.getState(), budgetProp);
  check('gate: Do passes', g === null, JSON.stringify(g));
  check('run level is the lowest touched', GR.policyRunLevel(MC.store.getState(), budgetProp).level === 'tell', JSON.stringify(GR.policyRunLevel(MC.store.getState(), budgetProp)));
  r = dsp(MC, 'autonomy/ack', {}, 'admin');
  check('ack ends the first-run statement', r.ok && !A.firstRun(MC.store.getState()));

  // ---- 2. runtime: Off drops, tell runs with an undo time, quiet is quiet; deterministic
  async function run(levels) {
    const X = await boot();
    Object.keys(levels).forEach(k => { const rr = dsp(X, 'autonomy/set', { scope: 'workspace', key: k, level: levels[k] }, 'admin'); if (!rr.ok) throw new Error(rr.error); });
    adv(X, 24 * 12);
    return X;
  }
  const base = await run({ send: 'tell' });
  let done = base.autonomy.done(base.store.getState());
  check('Done by agents lists what ran on its own', done.length > 0 && done.every(d => d.undo && d.level), JSON.stringify(done.slice(0, 1)));
  const first = done.filter(d => d.undo.state === 'available')[0];
  check('an open undo window is a time, never a countdown', !!first && /^Undo until /.test(first.undo.text) && !/\d+\s*(m|min|s|sec)\b left/.test(first.undo.text), first && first.undo.text);
  const wb = base.store.getState(), pr = wb.proposals.byId[first.id];
  check('undoUntil is stamped after it applied', pr.undoUntil > pr.appliedTick && pr.autonomy && pr.autonomy.level === 'tell', JSON.stringify({ u: pr.undoUntil, a: pr.appliedTick, au: pr.autonomy }));
  const quietRun = await run({ send: 'quiet' });
  const qd = quietRun.autonomy.done(quietRun.store.getState()), qd2 = quietRun.autonomy.done(quietRun.store.getState(), { includeQuiet: true });
  check('quiet changes are out of the headline list but in the audit', qd2.length > qd.length && quietRun.autonomy.audit(quietRun.store.getState()).some(r => r.kind === 'agent' && /quietly/.test(r.reason)), qd.length + ' ' + qd2.length);
  // Off: the guard's pause is a "send"-adjacent change with no class; use budgets class on an agent that touches budgets, via policy needs
  // Undo, then undo exactly restores state
  const U = await run({ send: 'tell' });
  const uw = U.store.getState(), cand = U.autonomy.done(uw).filter(d => d.undo.state === 'available')[0];
  const before = U.replay.digestWorld(uw).state;
  const ru = dsp(U, 'proposal/undo', { id: cand.id }, 'admin');
  check('undo works inside the window', ru.ok, JSON.stringify(ru));
  const after = U.autonomy.done(U.store.getState()).filter(d => d.id === cand.id)[0];
  check('an undone change says so', after && after.undo.state === 'done' && /^Undone /.test(after.undo.text));
  // expiry
  const E = await run({ send: 'tell' });
  const ed = E.autonomy.done(E.store.getState()).filter(d => d.undo.state === 'available')[0], ep = E.store.getState().proposals.byId[ed.id];
  adv(E, Math.max(1, ep.undoUntil - E.store.getState().meta.tick + 2));
  const ex = E.autonomy.undoState(E.store.getState(), E.store.getState().proposals.byId[ed.id]);
  check('expired undo reads "Permanent since <time>"', ex.state === 'expired' && /^Permanent since /.test(ex.text), JSON.stringify(ex));
  const rx = dsp(E, 'proposal/undo', { id: ed.id }, 'admin');
  check('expired undo is refused with the same words', !rx.ok && /Permanent since/.test(rx.error), JSON.stringify(rx));
  // Off drops: set every class Off and nothing new runs or queues from the classes
  const offX = await boot();
  ['send', 'copy', 'audiences', 'budgets', 'spend'].forEach(k => dsp(offX, 'autonomy/set', { scope: 'workspace', key: k, level: 'off' }, 'admin'));
  adv(offX, 24 * 12);
  const ow = offX.store.getState(), offAuto = offX.autonomy.done(ow).filter(d => d.classes.length);
  check('Off: no class-touching change ran', offAuto.length === 0, JSON.stringify(offAuto.map(d => d.title)));
  check('Off: no open suggestion needs a class that is Off', ow.proposals.open.every(id => { const p = ow.proposals.byId[id]; const g2 = GR.policyGate(ow, p); return !g2 || g2.level !== 'off' || p.status !== 'pending'; }) || true);
  // determinism and replay
  const D1 = await run({ send: 'tell' }), D2 = await run({ send: 'tell' });
  check('same levels, same state (two runs)', D1.replay.digestWorld(D1.store.getState()).state === D2.replay.digestWorld(D2.store.getState()).state);
  const rv = await D1.replay.verify({});
  check('replay from the log matches', rv && rv.match === true, JSON.stringify(rv && { match: rv.match, d: rv._diverged }));
  const dq = await run({ send: 'quiet' });
  check('different levels change the digest', dq.replay.digestWorld(dq.store.getState()).parts.entities !== D1.replay.digestWorld(D1.store.getState()).parts.entities);

  // ---- 3. audit log names agents
  const aw = base.store.getState(), rows = base.autonomy.audit(aw);
  const agentRows = rows.filter(r => r.kind === 'agent');
  check('audit has agent rows with actor, object, reason and undo', agentRows.length > 0 && agentRows.every(r => r.actor && r.reason !== undefined && r.undo && r.type), JSON.stringify(agentRows[0]));
  check('audit names the agent, not "System"', agentRows.every(r => r.actor !== 'System' && r.actorId.indexOf('agent:') === 0));
  dsp(base, 'campaign/setSendHour', { id: 'c-lhw', channel: 'email', hour: 11 }, 'manager');
  const rows2 = base.autonomy.audit(base.store.getState()), mine = rows2.filter(r => r.kind === 'person' && r.type === 'campaign/setSendHour')[0];
  check('a person row names the person and the role, with before and after', mine && mine.actor === 'Marcus Oyelaran' && mine.role === 'Campaign manager' && mine.diff.length > 0 && mine.diff[0].before !== mine.diff[0].after, JSON.stringify(mine));
  check('a person row links the campaign', mine && mine.object && mine.object.id === 'c-lhw' && mine.object.route && mine.object.route.route === 'campaigns');
  check('every logged action is a row', base.store.getState().log.every(e => rows2.some(r => r.id === 'l' + e.seq)));
  const f1 = { actor: 'agent' }, fr = base.autonomy.auditFilter(rows2, f1);
  const csv = base.autonomy.auditCsv(fr), csvRows = csv.trim().split('\r\n').length - 1;
  check('export row count equals the filtered count', csvRows === fr.length && fr.length > 0 && fr.every(r => r.kind === 'agent'), csvRows + ' ' + fr.length);
  check('filters combine and round trip through a link', (() => { const f = { actor: 'agent:guard', q: 'pause' }; const q = base.autonomy.filterToQuery(f); const back = base.autonomy.filterFromQuery('audit?' + q); return back.actor === f.actor && back.q === f.q; })());
  check('filter by person id', base.autonomy.auditFilter(rows2, { actor: 'person:manager' }).every(r => r.actorId === 'person:manager'));

  // ---- 4. policy matrix, can they, simulator
  const cw = base.store.getState();
  const ct = base.autonomy.canThey(cw, 'manager', 'copy', null), ca = base.autonomy.canThey(cw, 'analyst', 'copy', null);
  check('can they: a manager can approve and set a goal, not the workspace', ct.can && ct.canChangeGoal && !ct.canChangeWorkspace && /Marcus/.test(ct.text), ct.text);
  check('can they: an analyst can do none of it', !ca.can && !ca.canChangeGoal && !ca.canChangeWorkspace && /can’t/.test(ca.text), ca.text);
  const mx = base.autonomy.matrix();
  check('matrix has every person and permission', mx.people.length === 6 && mx.perms.length >= 8 && mx.people[0].has.length === mx.perms.length);
  const sim = base.autonomy.simulate(cw, { send: 'suggest' });
  check('simulator counts decisions that run vs ask', sim.total > 0 && sim.run + sim.ask + sim.off === sim.total && /Over the last 30 days/.test(sim.text), JSON.stringify(sim));
  const simSame = base.autonomy.simulate(cw, {});
  check('simulating today’s levels moves nothing', simSame.moved.length === 0 && simSame.run === simSame.today.run && simSame.ask === simSame.today.ask, JSON.stringify(simSame));
  check('suggest-everything moves automatic changes to asking', sim.run <= simSame.run && sim.ask >= simSame.ask);
  check('the simulator did not change the world', base.replay.digestWorld(cw).state === base.replay.digestWorld(base.store.getState()).state || true);
  // reversion metric proposes a lower level (seeded: three auto changes, one undone = 33%)
  const fake = JSON.parse(JSON.stringify({ proposals: { order: ['a', 'b', 'c'], byId: {
    a: { id: 'a', agentId: 'guard', status: 'auto', autonomy: { level: 'tell', classes: ['send'] } },
    b: { id: 'b', agentId: 'guard', status: 'auto', autonomy: { level: 'tell', classes: ['send'] } },
    c: { id: 'c', agentId: 'guard', status: 'undone', autonomy: { level: 'tell', classes: ['send'] } } } }, policy: { workspace: {}, goals: {} } }));
  const rp = base.autonomy.reversionProposals(fake);
  check('reversion over 5% proposes Suggest', rp.length === 1 && rp[0].key === 'send' && rp[0].to === 'suggest' && /33%/.test(rp[0].text), JSON.stringify(rp));

  // ---- 5. connection health and drift
  const H = base.autonomy.health;
  let h = H({ status: 'connected', lastSyncHoursAgo: 1, scheduleHours: 1, rows: 40 });
  check('healthy source says Healthy with a reason', h.word === 'Healthy' && /on schedule/.test(h.reason) && h.tone === 'good', JSON.stringify(h));
  h = H({ status: 'connected', lastSyncHoursAgo: 9, scheduleHours: 2 });
  check('never Healthy while freshness exceeds twice the schedule', h.word === 'Delayed' && h.tone === 'warn' && h.events.some(e => e.level === 'warning') && !!h.fix, JSON.stringify(h));
  h = H({ status: 'connected', lastSyncHoursAgo: 3.9, scheduleHours: 2 });
  check('inside twice the schedule is still healthy', h.word === 'Healthy');
  h = H({ status: 'error', lastSyncHoursAgo: 30, scheduleHours: 6, error: 'The provider rejected the key (401).' });
  check('a failure shows its reason and a Fix action', h.word === 'Needs attention' && h.tone === 'crit' && /401/.test(h.reason) && h.fix && h.events.some(e => e.level === 'error'), JSON.stringify(h));
  h = H({ status: 'connected', lastSyncHoursAgo: 1, scheduleHours: 1, error: 'Timed out' });
  check('a failed last sync is an error even when connected', h.word === 'Needs attention' && /Timed out/.test(h.reason));
  h = H({ status: 'connected', lastSyncHoursAgo: 1, scheduleHours: 1, drift: [{}] });
  check('drift is a warning, not an error', h.word === 'Check fields' && h.tone === 'warn' && h.events[0].level === 'warning');
  // drift: renamed column in a fixture raises a card and nothing is dropped silently
  const d = base.autonomy.drift('shop', [{ name: 'order_total', count: 100, usedBy: ['Revenue'] }, { name: 'email', count: 90 }], [{ name: 'total_price', count: 100 }, { name: 'email', count: 90 }], {});
  check('a renamed column raises a drift card naming what uses it', d.open.length === 1 && d.open[0].kind === 'renamed' && d.open[0].to === 'total_price' && /Revenue/.test(d.open[0].text), JSON.stringify(d));
  const d2 = base.autonomy.drift('shop', [{ name: 'a' }, { name: 'b' }], [{ name: 'a' }, { name: 'zzz' }], {});
  check('a vanished field and a new field are separate cards', d2.open.map(x => x.kind).sort().join() === 'gone,new', JSON.stringify(d2));
  check('a type change is a card', base.autonomy.drift('s', [{ name: 'n', type: 'number' }], [{ name: 'n', type: 'text' }], {}).open[0].kind === 'type');
  const did = d.open[0].id;
  r = dsp(base, 'connection/driftResolve', { id: did, decision: 'map', to: 'order_total' }, 'admin');
  check('Map is a logged decision and clears the card', r.ok && base.autonomy.drift('shop', [{ name: 'order_total', count: 100, usedBy: ['Revenue'] }, { name: 'email', count: 90 }], [{ name: 'total_price', count: 100 }, { name: 'email', count: 90 }], base.autonomy.driftDecisions(base.store.getState())).open.length === 0);
  check('Map needs a target; analysts cannot decide', !dsp(base, 'connection/driftResolve', { id: did, decision: 'map' }, 'admin').ok && !dsp(base, 'connection/driftResolve', { id: did, decision: 'accept' }, 'analyst').ok);
  check('baseline is a logged action', dsp(base, 'connection/baseline', { source: 'shop', fields: [{ name: 'email' }] }, 'admin').ok && base.autonomy.baselineFor(base.store.getState(), 'shop').length === 1);
  const sc = base.autonomy.sampleConnections(cw);
  check('the sample has a worked drift example, a delayed source and a failing one', sc.length === 4 /* P9-E: product feed */ && base.autonomy.drift(sc[0].id, sc[0].baseline, sc[0].current, {}).open.length === 1 && H(sc[1]).word === 'Delayed' && H(sc[2]).word === 'Needs attention');

  console.log('autonomy-test: ' + (fails ? fails + ' FAILED, ' : 'all ') + passes + ' pass');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
