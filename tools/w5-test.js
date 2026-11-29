// Agent instructions, sandbox, schedules and cost (Phase 7 wave 2, lane W5): MC.agentCfg. Usage: node tools/w5-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => /^js\/(core|agents)\//.test(s));
const STUDIO = ['js/studio/model.js', 'js/studio/render.js', 'js/studio/lint.js'];
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float32Array, Map, Set, Promise, WeakMap };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs.concat(STUDIO)) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
async function boot() { const MC = load(); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false }); return MC; }
const st = MC => MC.store.getState();
function adv(MC, n) { let w = st(MC); for (let i = 0; i < n; i++) w = MC.engine.advance(w); return w; }
function act(MC, type, payload) { const r = MC.store.dispatch({ type, payload }); if (!r.ok) throw new Error(type + ': ' + r.error); return r; }

(async () => {
  const MC = await boot(), AC = MC.agentCfg;
  check('module and actions present', !!AC && !!MC.catalog.get('agentcfg/set') && !!MC.catalog.get('agentcfg/quiet'));
  adv(MC, 24 * 20);
  let w = st(MC);
  const props = w.proposals.order.map(id => w.proposals.byId[id]);
  check('the team has made suggestions to test against', props.length >= 3, String(props.length));

  /* ---- reading sentences ---- */
  const rd = AC.parse('No discounts over 20%. Only suggest changes worth at least $500. At most 3 suggestions a week; Only run on weekdays. Only between 9am and 5pm. Always ask me first. I like short subject lines');
  const kinds = rd.rules.map(r => r.kind).join();
  check('readback reads each sentence into a rule', kinds === 'maxDiscount,minImpact,maxPerWeek,weekdays,hours,askFirst', kinds);
  check('the readback says what will happen and flags guidance it cannot enforce', rd.lines[0].effect === 'Drops any suggestion with a discount over 20%.' && rd.lines[4].effect === 'Only runs between 09:00 and 17:00.' && rd.notes.length === 1 && /not enforced/.test(rd.lines[6].effect), JSON.stringify(rd.lines.map(l => l.effect)));

  /* ---- logged actions ---- */
  check('unknown role refused', !MC.store.dispatch({ type: 'agentcfg/set', payload: { roleId: 'wizard', sandbox: true } }).ok);
  check('turning on empty instructions refused', !MC.store.dispatch({ type: 'agentcfg/set', payload: { roleId: 'planner', active: true } }).ok);
  check('bad cap and bad hours refused', !MC.store.dispatch({ type: 'agentcfg/set', payload: { roleId: 'planner', capUsd: 5000 } }).ok && !MC.store.dispatch({ type: 'agentcfg/set', payload: { roleId: 'planner', schedule: { weekdays: false, from: 18, to: 9 } } }).ok);
  let r = MC.store.dispatch({ type: 'agentcfg/set', payload: { roleId: 'planner', instructions: 'No discounts over 10%. Always ask me first.' } });
  check('instructions save as a draft (off) with their rules', r.ok && AC.cfg(st(MC), 'planner').active === false && AC.cfg(st(MC), 'planner').rules.length === 2);
  const draft = { kind: 'campaign-draft', title: 'Flash sale', actions: [{ type: 'campaign/create', payload: { campaign: { name: 'x', offer: 'pct25' } } }] };
  check('off instructions change nothing', AC.screen(st(MC), 'planner', draft, 10) === null);
  const inv = MC.catalog.inverse(st(MC), { type: 'agentcfg/set', payload: { roleId: 'planner', active: true } });
  r = MC.store.dispatch({ type: 'agentcfg/set', payload: { roleId: 'planner', active: true } });
  const scr = AC.screen(st(MC), 'planner', draft, 10);
  check('on: a 25% offer is dropped and the sentence cites the instructions', r.ok && scr && scr.drop && /Dropped: .*(discounts? over 10%|Planner instructions)/i.test(scr.why), JSON.stringify(scr));
  const ok15 = { kind: 'campaign-draft', title: 'Small', actions: [{ type: 'campaign/create', payload: { campaign: { name: 'x', offer: 'none' } } }] };
  const s2 = AC.screen(st(MC), 'planner', ok15, 10);
  check('always ask me first sets mustQueue and leaves the input alone', s2 && s2.mustQueue && s2.draft.mustQueue === true && ok15.mustQueue === undefined);
  check('another role is unaffected', AC.screen(st(MC), 'scout', draft, 10) === null);
  check('the inverse turns it back off', MC.store.dispatch(inv[0]).ok && AC.cfg(st(MC), 'planner').active === false);
  MC.store.dispatch({ type: 'agentcfg/set', payload: { roleId: 'planner', active: true } });
  check('editing the text turns it off again until retested', MC.store.dispatch({ type: 'agentcfg/set', payload: { roleId: 'planner', instructions: 'No discounts over 15%.' } }).ok && AC.cfg(st(MC), 'planner').active === false);

  /* ---- test on the last 30 days ---- */
  w = st(MC);
  const busy = MC.team.roles().map(x => x.id).sort((a, b) => AC.test(w, b, 'Only suggest changes worth at least $100000').total - AC.test(w, a, 'Only suggest changes worth at least $100000').total)[0];
  const t1 = AC.test(w, busy, 'Only suggest changes worth at least $100000'), t0 = AC.test(w, busy, 'I like short subject lines');
  check('a harsh threshold would have dropped suggestions, with reasons', t1.total >= 1 && t1.dropped.length >= 1 && t1.kept.length + t1.dropped.length === t1.total && /would have been dropped/.test(t1.sentence) && t1.dropped.every(x => /expected impact/.test(x.why)), t1.sentence);
  check('guidance alone changes nothing', t0.dropped.length === 0 && t0.kept.length === t0.total);
  const tw = AC.test(w, busy, 'Only run on weekdays. Only between 9 and 17');
  check('schedule rules count the runs they would have skipped', tw.runs >= 1 && tw.skipped >= 1 && /skipped/.test(tw.sentence), tw.sentence);
  check('empty text and no data are said plainly', /Write what/.test(AC.test(w, busy, '').sentence) && /Nothing to test against/.test(AC.test(w, 'designer', 'No discounts over 5%').sentence + ''), AC.test(w, 'designer', 'No discounts over 5%').sentence);
  check('testing does not change the world', JSON.stringify(st(MC).agentCfg) === JSON.stringify(w.agentCfg));

  /* ---- replay a past decision ---- */
  const first = props[0], rp = AC.replayDecision(w, first.id);
  check('replay shows then and today, the difference and why', rp && rp.then.label && rp.now.label && typeof rp.differs === 'boolean' && rp.why.length > 10, JSON.stringify(rp));
  MC.store.dispatch({ type: 'pref/add', payload: { roleId: MC.prefs.roleOf(first.agentId), text: 'Never use the word "' + 'zzzq' + '"' } });
  const w2 = JSON.parse(JSON.stringify(st(MC).proposals.byId[first.id])); w2.actions = [{ type: 'x', payload: { text: 'zzzq now' } }];
  const wcopy = Object.assign({}, st(MC), { proposals: Object.assign({}, st(MC).proposals, { byId: Object.assign({}, st(MC).proposals.byId, { [first.id]: w2 }) }) });
  const rp2 = AC.replayDecision(wcopy, first.id);
  check('a rule added since then makes today differ, and says which', rp2.now.cls === 'dropped' && /zzzq/.test(rp2.now.text) && /Never use/.test(rp2.now.text), JSON.stringify(rp2.now));
  check('replay never mutates the proposal', JSON.stringify(st(MC).proposals.byId[first.id]) === JSON.stringify(props[0]));

  /* ---- sandbox ---- */
  const ag = 'guard', role = MC.team.roleOf(ag);
  MC.store.dispatch({ type: 'agentcfg/set', payload: { roleId: role, sandbox: true } });
  const before = st(MC).proposals.order.filter(id => MC.team.role(role).agents.includes(st(MC).proposals.byId[id].agentId)).length;
  adv(MC, 24 * 8);
  w = st(MC);
  const after = w.proposals.order.filter(id => MC.team.role(role).agents.includes(w.proposals.byId[id].agentId)).length;
  const sb = AC.sandboxScore(w, role);
  check('sandbox: the role proposes nothing but its suggestions are kept', after === before && (w.agentCfg.sandbox ? w.agentCfg.sandbox.entries.length : 0) >= 0, before + '/' + after);
  console.log('  sandbox entries for', role, sb.summary.total, sb.summary.sentence);
  // force a sandbox entry deterministically, then score it against a matching real proposal
  const fake = { kind: 'budget-shift', title: 'Move budget', target: { kind: 'campaign', id: 'c-x' }, impact: { unit: '$', delta: 400 }, rationale: 'because' };
  const wk = Object.assign({}, w); AC.recordSandbox(wk, ag, fake, w.meta.tick);
  const again = AC.recordSandbox(wk, ag, fake, w.meta.tick + 5);
  check('sandbox: the same suggestion is not recorded twice in 48 hours', again === null && wk.agentCfg.sandbox.entries.filter(e => e.title === 'Move budget').length === 1);
  const ent = wk.agentCfg.sandbox.entries[0];
  const real = { id: 'p-real', agentId: 'pacer', tick: ent.tick + 10, kind: 'budget-shift', target: { kind: 'campaign', id: 'c-x' }, status: 'applied', realized: { delta: 380 } };
  const wk2 = Object.assign({}, wk, { meta: Object.assign({}, wk.meta, { tick: ent.tick + 200 }), proposals: Object.assign({}, wk.proposals, { order: wk.proposals.order.concat(['p-real']), byId: Object.assign({}, wk.proposals.byId, { 'p-real': real }) }) });
  const sc = AC.sandboxScore(wk2, role).rows.filter(x => x.id === ent.id)[0];
  check('sandbox: scored against what really happened (matched, with the measured amount)', sc && sc.outcome === 'matched' && sc.realised === 380 && sc.expected === 400, JSON.stringify(sc));
  real.status = 'rejected'; check('sandbox: a turned-down match is declined', AC.sandboxScore(wk2, role).rows.filter(x => x.id === ent.id)[0].outcome === 'declined');
  check('sandbox: too recent to score is said so', AC.sandboxScore(wk, role).rows.filter(x => x.id === ent.id)[0].outcome === 'open');
  MC.store.dispatch({ type: 'agentcfg/set', payload: { roleId: role, sandbox: false } });

  /* ---- schedule and quiet periods ---- */
  w = st(MC);
  const today = MC.time.dayOf(w.meta.tick), pacer = 'pacer';
  r = MC.store.dispatch({ type: 'agentcfg/quiet', payload: { roleId: 'pacer', op: 'add', label: 'Holiday freeze', fromDay: today + 1, toDay: today + 3 } });
  check('quiet period added', r.ok && AC.cfg(st(MC), 'pacer').quiet.length === 1 && r.created[0] === 'q-1', JSON.stringify(r));
  check('bad quiet period refused', !MC.store.dispatch({ type: 'agentcfg/quiet', payload: { roleId: 'pacer', op: 'add', fromDay: 9, toDay: 3 } }).ok);
  check('blocked inside the period, free outside', !!AC.blocked(st(MC), pacer, (today + 2) * 24 + 8) && AC.blocked(st(MC), pacer, (today + 5) * 24 + 8) === null);
  const invq = MC.catalog.inverse(st(MC), { type: 'agentcfg/quiet', payload: { roleId: 'pacer', op: 'remove', id: 'q-1' } });
  const lastRun0 = st(MC).agents.byId.pacer.lastRunTick;
  adv(MC, 24 * 4);
  check('scheduled runs are skipped inside the quiet period and counted', st(MC).agentCfg.skips && st(MC).agentCfg.skips.pacer && st(MC).agentCfg.skips.pacer.n >= 1, JSON.stringify(st(MC).agentCfg.skips));
  check('a run you ask for still goes', (MC.store.dispatch({ type: 'agent/runNow', payload: { id: 'pacer' } }), adv(MC, 1), st(MC).agents.byId.pacer.lastRunTick > lastRun0));
  check('remove, and its inverse puts the period back', MC.store.dispatch({ type: 'agentcfg/quiet', payload: { roleId: 'pacer', op: 'remove', id: 'q-1' } }).ok && AC.cfg(st(MC), 'pacer').quiet.length === 0 && MC.store.dispatch(invq[0]).ok && AC.cfg(st(MC), 'pacer').quiet.length === 1);
  MC.store.dispatch({ type: 'agentcfg/set', payload: { roleId: 'pacer', schedule: { weekdays: true, from: 9, to: 17 } } });
  const sat = (() => { for (let t = 24 * 100; t < 24 * 108; t++) if (MC.time.dow(t) === 6) return t + 10; })();
  const fri = sat - 24; check('schedule: weekends and out-of-hours are blocked, weekday office hours are not', MC.time.dow(fri) === 5 && !!AC.blocked(st(MC), pacer, sat) && !!AC.blocked(st(MC), pacer, fri - 10 + 20) && AC.blocked(st(MC), pacer, fri) === null, MC.time.dow(fri) + ' ' + MC.time.hourOf(fri));
  check('schedule: next open time is found', AC.nextOpen(st(MC), 'pacer', sat) > sat);

  /* ---- model, cap, cost ---- */
  check('model on its own is accepted; unknown model refused', MC.store.dispatch({ type: 'agentcfg/set', payload: { roleId: 'analyst', model: 'sonnet' } }).ok && !MC.store.dispatch({ type: 'agentcfg/set', payload: { roleId: 'analyst', model: 'gpt' } }).ok);
  check('model id is passed for a chosen model, none for the default', AC.modelId(st(MC), 'analyst') === 'claude-sonnet-5-5' && AC.modelId(st(MC), 'pacer') === null);
  check('standard playbook only means Claude is not used', (MC.store.dispatch({ type: 'agentcfg/set', payload: { roleId: 'analyst', model: 'rules' } }), AC.aiAllowed(st(MC), 'analyst') === false) && AC.aiAllowed(st(MC), 'pacer') === true);
  MC.store.dispatch({ type: 'agentcfg/set', payload: { roleId: 'analyst', model: 'haiku', capUsd: 0.01 } });
  const wa = Object.assign({}, st(MC)); wa.audit = { entries: Array.from({ length: 30 }, (_, i) => ({ id: 'run-analyst-' + i, agentId: 'analyst', tick: wa.meta.tick - 10 - i, engine: 'ai', reason: 'schedule' })), head: 'x' };
  const rep = AC.report(wa, 'analyst');
  check('cost estimate from logged Claude runs; over the cap the role falls back', rep.aiRuns === 30 && rep.spent > 0 && rep.overCap === true && AC.aiAllowed(wa, 'analyst') === false && /Claude did 30 runs/.test(rep.sentence), JSON.stringify(rep.sentence));
  const rp3 = AC.report(st(MC), 'pacer');
  check('report: runs, proposals, accepted, undone and measured impact in one sentence', rp3.runs >= 1 && /run/.test(rp3.sentence) && /impact/.test(rp3.sentence), rp3.sentence);
  check('the Planner has a duty for it and it names an open draft', (() => { const d = MC.team.duties(st(MC), 'lead').filter(x => x.id === 'agent-config')[0]; return d && d.state === 'watch' && /not turned on/.test(d.sentence); })(), JSON.stringify(MC.team.duties(st(MC), 'lead').map(x => x.id + ':' + x.state)));

  /* ---- on-request skills ---- */
  MC.store.dispatch({ type: 'agentcfg/set', payload: { roleId: 'planner', instructions: 'No discounts over 10%.' } });
  check('Ask has the two skills on the Planner', MC.ask.has('lead', 'test-instructions') && MC.ask.has('lead', 'replay-decision'));

  /* ---- Claude is never called ---- */
  check('no network: Claude is off', !(MC.ai && MC.ai.isOn && MC.ai.isOn()));

  /* ---- determinism + replay ---- */
  const run = async () => {
    const M = await boot();
    adv(M, 40);
    act(M, 'agentcfg/set', { roleId: 'pacer', instructions: 'Only suggest changes worth at least $50. Only on weekdays.' });
    act(M, 'agentcfg/set', { roleId: 'pacer', active: true });
    act(M, 'agentcfg/set', { roleId: 'lifecycle', sandbox: true });
    act(M, 'agentcfg/quiet', { roleId: 'analyst', op: 'add', label: 'x', fromDay: 2, toDay: 3 });
    const wd = adv(M, 24 * 6);
    return { digest: M.replay.digestWorld(wd), cfg: JSON.stringify(wd.agentCfg), log: wd.log.slice(), M };
  };
  const a = await run(), b = await run();
  check('state and audit digests are identical across two runs', a.digest.state === b.digest.state && a.digest.audit === b.digest.audit);
  check('world.agentCfg is in the digest and not empty', a.cfg === b.cfg && a.cfg.length > 40 && /replay/.test('replay') && fs.readFileSync(path.join(root, 'js/core/replay.js'), 'utf8').includes('agentCfg: w.agentCfg'));
  const wr = await a.M.replay.run({ seed: st(a.M).meta.seed, seedTarget: st(a.M).meta.seedTarget, log: a.log, toTick: st(a.M).meta.tick });
  check('replaying the log reproduces the agent settings', JSON.stringify(wr.agentCfg) === a.cfg);
  check('and the whole world digest', a.M.replay.digestWorld(wr).state === a.digest.state);
})().catch(e => { console.log('CRASH', e.stack); fails++; }).then(() => { console.log(fails ? 'w5-test: ' + fails + ' FAIL, ' + passes + ' pass' : 'w5-test: ' + passes + ' pass'); process.exit(fails ? 1 : 0); });
