// Always-on programs and the lifecycle coverage map (Node, loads like tools/smoke.js). Usage: node tools/programs-test.js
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
function adv(MC, n) { let w = MC.store.getState(); for (let i = 0; i < n; i++) MC.engine.advance(w); return MC.store.getState(); }

(async () => {
  const MC = await boot(), PR = MC.programs;
  let w = MC.store.getState();

  /* ---- model ---- */
  const n = PR.norm({ trigger: 'No order in 120 days', exit: 'Places an order', reentryDays: 90 });
  check('the old string form still reads as a structured program', n.trigger.type === 'no_order' && n.trigger.days === 120 && n.reentry.mode === 'days' && n.reentry.days === 90 && n.exit.onOrder);
  check('program validation', PR.programErr({ trigger: { type: 'nope' } }) && PR.programErr({ trigger: { type: 'signup', hours: 1 }, priority: 12 }) && !PR.programErr(PR.norm({ trigger: { type: 'signup' } })));
  check('describe uses plain words', /No order in 120 days/.test(PR.describe(w.campaigns.byId['c-lhw'].program).trigger) && /Again after 90 days/.test(PR.describe(w.campaigns.byId['c-lhw'].program).reentry));
  check('eight templates plus lapsing, each with a journey and a valid program', PR.TEMPLATES.length === 9 && PR.TEMPLATES.every(t => !PR.programErr(t.program) && MC.catalog.stepsErr(t.steps(t.channels)) === null));

  /* ---- sample: seeded programs and events ---- */
  const progs = PR.list(w).map(c => c.id);
  check('welcome, post-purchase and the win-back are programs', ['c-wel', 'c-pop', 'c-lhw'].every(id => progs.indexOf(id) >= 0));
  check('event ledger has 60 days of derived events', ['signup', 'checkout', 'browse', 'birthday', 'order'].every(t => w.lifecycle.ev[t] && w.lifecycle.ev[t].t.length > 50));
  const lane = w.lifecycle.ev.checkout;
  check('ledger is sorted by tick', lane.t.every((t, i) => i === 0 || lane.t[i - 1] <= t));
  const pv = PR.preview(w, { program: { trigger: { type: 'checkout_abandoned', hours: 4 } }, channels: ['email'] }, 30);
  check('audience preview counts who would have entered in 30 days', pv.entered > 500 && pv.reachable > 0 && pv.reachable <= pv.entered, JSON.stringify(pv));
  const cov0 = PR.coverage(w), by = {}; cov0.moments.forEach(m => { by[m.id] = m; });
  check('coverage: signup and first order are covered, abandoned checkout is a gap with a size', by.signup.state === 'covered' && by.first_order.state === 'covered' && by.checkout.state === 'gap' && by.checkout.size.n > 1000, JSON.stringify(by.checkout));
  check('the gap asks a plain question', /^No abandoned-checkout flow: [\d,]+ checkouts started without an order in the last 60 days\. Draft one\?$/.test(PR.gapText(by.checkout)), PR.gapText(by.checkout));

  /* ---- running: enrolment, re-entry, exit on order ---- */
  w = adv(MC, 240);
  const wel = PR.stats(w, w.campaigns.byId['c-wel']), pop = PR.stats(w, w.campaigns.byId['c-pop']);
  check('people enter on their trigger, not in bulk', wel.entered > 0 && wel.entered < 400 && pop.entered > 50 && pop.week > 0, JSON.stringify([wel, pop]));
  const E = w.enroll['c-pop'];
  let reached = 0, bad = 0;
  for (let i = 0; i < w.profiles.n; i++) if (E.step[i] !== -1) { reached++; if (!(w.profiles.consent[i] & 1)) bad++; }
  check('only people who can get the program\'s channel enter', reached > 0 && bad === 0, bad);
  check('first order moment is covered with health numbers', PR.coverage(w).moments.filter(m => m.id === 'first_order')[0].entering > 0);

  // priority and re-entry on a throwaway world
  {
    const M2 = await boot(), P2 = M2.programs; let w2 = M2.store.getState();
    const S = M2.sim;
    // find a person in the win-back (priority 4) who is also an email subscriber, and force a welcome event for them
    const lhw = w2.enroll['c-lhw'], P = w2.profiles; let who = -1;
    for (let i = 0; i < P.n && who < 0; i++) if (lhw.step[i] >= 0 && (P.consent[i] & 1) && !(P.unsub[i] & 1)) who = i;
    P2.note(w2, 'signup', who, w2.meta.tick + 1, 0);
    adv(M2, 4);
    w2 = M2.store.getState();
    check('a stronger program (welcome, 6) takes the person from the weaker win-back (4)', w2.enroll['c-wel'].step[who] >= 0 && w2.enroll['c-lhw'].step[who] === -2, JSON.stringify([w2.enroll['c-wel'].step[who], w2.enroll['c-lhw'].step[who]]));
    // same person signs up again: welcome re-entry is never
    P2.note(w2, 'signup', who, w2.meta.tick + 1, 0);
    const before = w2.enroll['c-wel'].pEnter[who];
    adv(M2, 4);
    check('re-entry "never" keeps them out', M2.store.getState().enroll['c-wel'].pEnter[who] === before && (M2.store.getState().enroll['c-wel'].pStat.reentry || 0) + (M2.store.getState().enroll['c-wel'].pStat.alreadyIn || 0) >= 1);
    // an equal-or-stronger program with onConflict skip: person in welcome (6) triggers post-purchase (3, skip)
    const r = M2.store.dispatch({ type: 'campaign/setProgram', payload: { id: 'c-wel', patch: { reentry: { mode: 'always' } } } });
    check('campaign/setProgram edits re-entry', r.ok && M2.store.getState().campaigns.byId['c-wel'].program.reentry.mode === 'always', r.error);
    const u = M2.store.dispatch({ type: 'proposal/undo', payload: {} });   // not a proposal: ignored
    const cur = M2.store.getState().campaigns.byId['c-wel'];
    const bad2 = M2.store.dispatch({ type: 'campaign/setProgram', payload: { id: 'c-wel', patch: { priority: 99 } } });
    check('invalid program edits are refused in plain words', !bad2.ok && /Priority/.test(bad2.error), bad2.error);
    const inv = M2.catalog.inverse(M2.store.getState(), { type: 'campaign/setProgram', payload: { id: 'c-wel', patch: { reentry: { mode: 'never' } } } });
    check('the edit has an inverse that restores the previous value', inv && inv[0] && inv[0].payload.patch.reentry.mode === 'always', JSON.stringify(inv));
    // exit on order
    let pi = -1; const Ew = M2.store.getState().enroll['c-wel'];
    for (let i = 0; i < P.n; i++) if (Ew.step[i] >= 0) { pi = i; break; }
    if (pi >= 0) { M2.store.getState().profiles; S.realBook(M2.store.getState(), pi, 50, M2.store.getState().meta.tick); check('placing an order exits a program with "leaves when they order"', M2.store.getState().enroll['c-wel'].step[pi] === -2); }
  }

  /* ---- the agent drafts the gap as a decision ---- */
  w = adv(MC, 260);
  w = MC.store.getState();
  MC.runtime.runAgent(w, 'planner', w.meta.tick, 'runNow'); w = MC.store.getState();
  const draftProp = w.proposals.order.map(id => w.proposals.byId[id]).filter(p => p.agentId === 'planner' && p.target && p.target.kind === 'moment' && p.status === 'pending')[0];
  check('the Planner proposes a draft program for the biggest gap', !!draftProp && /always-on/.test(draftProp.title) && draftProp.actions[0].type === 'campaign/create', draftProp && draftProp.title);
  if (draftProp) {
    const ar = MC.catalog.dispatchUser(w, { type: 'proposal/approve', payload: { id: draftProp.id } });
    w = MC.store.getState();
    const mine = PR.list(w).filter(c => c.status === 'draft' && c.program.template)[0];
    check('approving it creates a draft program for review', ar.ok && !!mine && mine.endTick - mine.startTick === 365 * 24, ar.error);
    check('a draft program counts on the map as drafted, not as a gap', PR.coverage(w).moments.some(m => m.state === 'draft'));
    const sr = MC.store.dispatch({ type: 'campaign/setStatus', payload: { id: mine.id, status: 'scheduled' } });
    check('it cannot be turned on before the launch checklist is done', !sr.ok && /checklist/i.test(sr.error), sr.error);
  }

  /* ---- real workspace events ---- */
  {
    const M3 = await boot(); const w3 = M3.store.getState(), t0 = w3.lifecycle.ev.checkout.t.length;
    M3.programs.ingestEvent(w3, 5, { type: 'checkout_started' }, w3.meta.tick);
    M3.programs.ingestEvent(w3, 6, { type: 'Signed Up' }, w3.meta.tick);
    check('backend events become ledger events', w3.lifecycle.ev.checkout.t.length === t0 + 1 && w3.lifecycle.ev.signup.i.indexOf(6) >= 0);
  }

  /* ---- determinism ---- */
  const dg = async () => { const M = await boot(); const x = M.store.getState(); for (let i = 0; i < 120; i++) M.engine.advance(x); return M.replay.digestWorld(M.store.getState()).state; };
  check('same seed, same world (digest includes the lifecycle ledger)', (await dg()) === (await dg()));

  console.log(fails ? 'programs-test: ' + fails + ' FAILED, ' + passes + ' pass' : 'programs-test: all ' + passes + ' pass');
  process.exitCode = fails ? 1 : 0;
})().catch(e => { console.log('RUN FAIL', e.stack); process.exitCode = 1; });
