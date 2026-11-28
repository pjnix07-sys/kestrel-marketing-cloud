// Journey editor and engine tests (Node, loads like tools/smoke.js). Usage: node tools/journey-test.js
// Covers: the step model (MC.journey), validation, journey diffs, every step type running in the sim, per-step stats,
// exit on order, saving a live journey, the agent's journey diff approved from Approvals, and determinism.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => /^js\/(core|agents|ai)\//.test(s));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Int16Array, Float32Array, Map, Set, Promise, WeakMap };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
async function boot() { const MC = load(); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false }); return MC; }
const st = MC => MC.store.getState();
function adv(MC, n) { let w = st(MC); for (let i = 0; i < n; i++) w = MC.engine.advance(w); return w; }

const EMAIL = { subject: 'We picked this one for you', preheader: 'Our thanks: free shipping on your next order.', headline: 'Picked with you in mind',
  body: 'Hi {first_name|there}, thank you for exploring with us. We think you will love our new-season gear for the season ahead. Shipping is on us.',
  cta: 'Take a look', link: 'fernway.co/shop', imageId: 'scene-lake', alt: 'Calm alpine lake with a canoe pulled up on the shore' };
const SMS = { sms: 'Fernway: We saved your spot on the trail. Take a look: {link} Reply STOP to opt out.', link: 'fernway.co/shop' };

// The biggest audience in the workspace, so runs have enough people whatever else is in the sample.
function bigSegment(w) { return w.segments.order.map(id => w.segments.byId[id]).sort((a, b) => (b.count || 0) - (a.count || 0) || (a.id < b.id ? -1 : 1))[0].id; }
// A live campaign on the biggest audience with the given journey; returns its id.
function makeLive(MC, steps, opts) {
  opts = opts || {};
  const w = st(MC), t = w.meta.tick;
  const r = MC.store.dispatch({ type: 'campaign/create', payload: { campaign: { name: opts.name || 'Journey test', goal: { type: 'revenue', target: 5000 }, offer: 'freeship',
    channels: ['email', 'sms'], startTick: t + 2, endTick: t + 24 * 30, segmentId: bigSegment(w), journey: { steps, exitOnOrder: !!opts.exitOnOrder },
    budget: { total: 5000, byChannel: { email: 3000, sms: 2000 } } },
    variants: [{ channel: 'email', name: 'A', status: 'live', fields: EMAIL }, { channel: 'sms', name: 'A', status: 'live', fields: SMS }] } });
  if (!r.ok) throw new Error('create: ' + r.error);
  const cid = r.created[0];
  MC.catalog.READY_ITEMS.forEach(item => MC.store.dispatch({ type: 'campaign/setReadiness', payload: { id: cid, item, done: true } }));
  const r2 = MC.store.dispatch({ type: 'campaign/setStatus', payload: { id: cid, status: 'scheduled' } });
  if (!r2.ok) throw new Error('schedule: ' + r2.error);
  return cid;
}
const count = (E, f) => { let n = 0; for (let i = 0; i < E.step.length; i++) if (f(i)) n++; return n; };

(async () => {
  /* ---------------- the step model ---------------- */
  let MC = await boot();
  const J = MC.journey;
  check('model loaded', !!J && typeof J.validate === 'function');
  const base = [
    { id: 's1', type: 'entry', next: 's2' }, { id: 's2', type: 'send', channel: 'email', label: 'Welcome email', next: 's3' },
    { id: 's3', type: 'send', channel: 'sms', label: 'SMS nudge', next: 's4' }, { id: 's4', type: 'exit', label: 'Exit' }];
  check('base is valid', J.validate(base, { hasContent: () => true }).errors.length === 0 && MC.catalog.stepsErr(base) === null);
  let steps = J.insertOn(base, 's2', 'next', J.newStep('wait', 's5', null));
  check('insert puts the step on the edge', steps.find(s => s.id === 's2').next === 's5' && steps.find(s => s.id === 's5').next === 's3', JSON.stringify(steps));
  check('remove relinks around the step', J.removeStep(steps, 's5').find(s => s.id === 's2').next === 's3');
  check('entry cannot be removed', J.removeStep(base, 's1').length === base.length);
  check('move later swaps a straight stretch', J.canMoveLater(base, 's2') && J.moveLater(base, 's2').find(s => s.id === 's1').next === 's3' && J.moveLater(base, 's2').find(s => s.id === 's3').next === 's2' && J.moveLater(base, 's2').find(s => s.id === 's2').next === 's4');
  check('move earlier is the mirror', J.moveEarlier(J.moveLater(base, 's2'), 's2').map(s => s.next).join() === base.map(s => s.next).join());
  const bad1 = base.map(s => s.id === 's3' ? J.setEdge(s, 'next', 's2') : s);
  check('loop with no wait is an error', /loops back/.test(MC.catalog.stepsErr(bad1) || ''), MC.catalog.stepsErr(bad1));
  check('loop with a wait is allowed', MC.catalog.stepsErr(J.insertOn(bad1, 's3', 'next', J.newStep('wait', 's9', null))) === null);
  const sp = J.newStep('split', 's6', 's4'); sp.split[0].pct = 30;
  check('split must add up to 100', /add up to 80%/.test(MC.catalog.stepsErr(base.concat([sp])) || ''), MC.catalog.stepsErr(base.concat([sp])));
  const un = base.concat([J.newStep('send', 's7', 's4', { channel: 'push' })]);
  const v1 = J.validate(un, { channels: ['email', 'sms'], hasContent: ch => ch !== 'push' });
  check('unreachable and missing content are flagged', v1.warnings.some(x => x.id === 's7' && /can’t be reached/.test(x.text)) && v1.warnings.some(x => x.id === 's7' && /no push message/.test(x.text)) && v1.warnings.some(x => /doesn’t send on/.test(x.text)), JSON.stringify(v1.warnings));
  const wu = J.newStep('waitUntil', 's8', 's4'); wu.maxH = 0;
  check('wait-until needs a longest wait', /longest wait/.test(MC.catalog.stepsErr(base.concat([wu])) || ''));
  const up = J.newStep('update', 's8', 's4'); up.tag = 'Bad Tag!';
  check('tag names are checked', /tag name/.test(MC.catalog.stepsErr(base.concat([up])) || ''));
  const dl = J.diff(base, steps);
  check('diff reads in plain words', dl.length === 1 && dl[0].op === 'add' && dl[0].text === 'Adds a 2-day wait before the “SMS nudge” step', JSON.stringify(dl));
  const dl2 = J.diff(steps, J.removeStep(steps, 's3'));
  check('diff for a removal', dl2.some(l => l.op === 'remove' && /SMS nudge/.test(l.text)), JSON.stringify(dl2));
  check('diff for an edit', J.diff(steps, steps.map(s => s.id === 's5' ? Object.assign({}, s, { waitH: 72 }) : s))[0].text === 'Changes “Wait 2 days”: wait 2 days to 3 days');

  /* ---------------- saving one undoable action ---------------- */
  const c0 = st(MC).campaigns.byId['c-lhw'], before = JSON.stringify(c0.journey);
  const bad = MC.store.dispatch({ type: 'campaign/setJourney', payload: { id: 'c-lhw', steps: bad1 } });
  check('invalid journey is refused', !bad.ok && /loops back/.test(bad.error), bad.error);
  const cid0 = makeLive(MC, base);
  const saved = MC.store.dispatch({ type: 'campaign/setJourney', payload: { id: cid0, steps, exitOnOrder: true } });
  check('save is one action', saved.ok, saved.error);
  check('save stores steps and exit-on-order', st(MC).campaigns.byId[cid0].journey.steps.length === 5 && st(MC).campaigns.byId[cid0].journey.exitOnOrder === true);
  const inv = MC.catalog.get('campaign/setJourney').inverse(st(MC), { id: cid0, steps, exitOnOrder: true });
  check('inverse restores both', inv.length === 1 && inv[0].payload.steps.length === 5 && inv[0].payload.exitOnOrder === true);
  const sav2 = MC.store.dispatch({ type: 'campaign/setJourney', payload: { id: cid0, steps: base, exitOnOrder: false } });
  check('turning exit-on-order off clears it', sav2.ok && !st(MC).campaigns.byId[cid0].journey.exitOnOrder);
  check('other journeys untouched', JSON.stringify(st(MC).campaigns.byId['c-lhw'].journey) === before);

  /* ---------------- every step type in the sim ---------------- */
  const full = [
    { id: 's1', type: 'entry', next: 's2' },
    { id: 's2', type: 'send', channel: 'email', label: 'Welcome email', next: 's3' },
    { id: 's3', type: 'waitUntil', label: 'Wait for an order', until: { kind: 'event', event: 'order' }, maxH: 48, next: 's4', timeout: 's5' },
    { id: 's4', type: 'update', op: 'tag', tag: 'buyer', next: 's9' },
    { id: 's5', type: 'split', label: 'Split', split: [{ id: 'a', label: 'A', pct: 50, next: 's6' }, { id: 'b', label: 'B', pct: 50, next: 's7' }] },
    { id: 's6', type: 'send', channel: 'sms', label: 'SMS nudge', next: 's9' },
    { id: 's7', type: 'wait', waitH: 24, next: 's8' },
    { id: 's8', type: 'branch', label: 'Branch', cases: [{ id: 'c1', label: 'Clicked', rule: { kind: 'did', event: 'click' }, next: 's9' }], else: 's10' },
    { id: 's9', type: 'exit', label: 'Exit' }, { id: 's10', type: 'exit', label: 'Exit (no click)' }];
  check('full journey validates', MC.catalog.stepsErr(full) === null, MC.catalog.stepsErr(full));
  async function runFull() {
    const M = await boot(), id = makeLive(M, full), w = adv(M, 24 * 8), E = w.enroll[id];
    return { M, w, E, id, stats: M.select.journeyStats(w, id), sum: M.select.journeySummary(w, id) };
  }
  const A = await runFull(), S = A.stats;
  check('people entered', S.s1.entered > 1000, S.s1.entered);
  check('every step ran', ['s2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10'].every(k => S[k].entered > 0), JSON.stringify(Object.keys(S).map(k => k + ':' + S[k].entered)));
  const spl = S.s5.branchPct;
  check('random split lands near 50/50', Math.abs(spl['sp:0'] - 0.5) < 0.05 && Math.abs(spl['sp:0'] + spl['sp:1'] - 1) < 1e-9, JSON.stringify(spl));
  check('split paths add up to the people who reached it', S.s6.entered + S.s7.entered === S.s5.entered, S.s6.entered + '+' + S.s7.entered + ' vs ' + S.s5.entered);
  const tagged = A.E.tags.buyer ? count(A.E, i => A.E.tags.buyer[i]) : 0;
  check('update step tagged exactly the people who got there', tagged === S.s4.entered && tagged > 0, tagged + ' vs ' + S.s4.entered);
  check('wait-until: timeouts waited the full longest wait', S.s3.medianH >= 24 && S.s3.medianH <= 48, S.s3.medianH);
  check('wait-until: some people ordered and moved on', S.s3.branchPct.next > 0 && S.s3.branchPct.next < 1, JSON.stringify(S.s3.branchPct));
  check('wait step holds people for its time', S.s7.medianH === 24, S.s7.medianH);
  check('branch picks the first matching rule', S.s8.branchPct['cs:0'] >= 0 && S.s8.branchPct.else > 0 && Math.abs(S.s8.branchPct['cs:0'] + S.s8.branchPct.else - 1) < 1e-9);
  check('converted counted per step', S.s2.converted + S.s3.converted + S.s6.converted + S.s7.converted > 0);
  check('skipped and held-back reasons are counted', Object.keys(S.s2.skip).length + Object.keys(S.s2.delay).length > 0 && (S.s2.delay.hours || 0) > 0 || S.s2.skip.holdout > 0, JSON.stringify([S.s2.skip, S.s2.delay]));
  check('exit reasons add up to people who left', Object.values(A.sum.why).reduce((a, b) => a + b, 0) === A.sum.left, JSON.stringify(A.sum));
  check('dropped never exceeds entered', Object.keys(S).every(k => S[k].dropped <= S[k].entered));
  const B = await runFull();
  check('deterministic: identical run, identical enrolment', MC.util.digest(A.E) === B.M.util.digest(B.E) && JSON.stringify(A.stats) === JSON.stringify(B.stats));

  /* ---------------- exit on order ---------------- */
  const longWait = [{ id: 's1', type: 'entry', next: 's2' }, { id: 's2', type: 'send', channel: 'email', next: 's3' },
    { id: 's3', type: 'wait', waitH: 400, next: 's4' }, { id: 's4', type: 'exit' }];
  async function runExit(on) {
    const M = await boot(), id = makeLive(M, longWait, { exitOnOrder: on }), w = adv(M, 24 * 6), E = w.enroll[id];
    return { E, sum: M.select.journeySummary(w, id), stats: M.select.journeyStats(w, id) };
  }
  const X1 = await runExit(true), X0 = await runExit(false);
  check('exit on order: nobody who ordered is still inside', count(X1.E, i => (X1.E.flags[i] & 4) && X1.E.step[i] >= 0) === 0);
  check('exit on order: left because of the goal', X1.sum.why.goal > 0 && X1.sum.why.goal === X1.sum.left, JSON.stringify(X1.sum));
  check('without it people who ordered stay in', count(X0.E, i => (X0.E.flags[i] & 4) && X0.E.step[i] >= 0) > 0 && !X0.sum.why.goal);
  check('goal exits are not drops', Object.keys(X1.stats).every(k => X1.stats[k].dropped === 0));

  /* ---------------- wait until a time of day ---------------- */
  const hourly = [{ id: 's1', type: 'entry', next: 's2' }, { id: 's2', type: 'waitUntil', until: { kind: 'hour', hour: 9 }, maxH: 48, next: 's3' },
    { id: 's3', type: 'wait', waitH: 600, next: 's4' }, { id: 's4', type: 'exit' }];
  { const M = await boot(), id = makeLive(M, hourly), w = adv(M, 24 * 3), E = w.enroll[id];
    const inWait = []; for (let i = 0; i < E.step.length; i++) if (E.step[i] === 2) inWait.push(E.since[i] % 24);
    check('time-of-day wait releases people at that hour', inWait.length > 500 && inWait.every(x => x === 9), inWait.length + ' ' + [...new Set(inWait)].join()); }

  /* ---------------- editing a live journey ---------------- */
  { const M = await boot(), id = makeLive(M, full); let w = adv(M, 24 * 3);
    const E = w.enroll[id], inS7 = count(E, i => E.step[i] === 6), inS3 = count(E, i => E.step[i] === 2);
    check('people are inside before the edit', inS3 > 0 && inS7 >= 0);
    const edited = J.removeStep(full, 's3');
    const r = M.store.dispatch({ type: 'campaign/setJourney', payload: { id, steps: edited } });
    w = st(M);
    check('live edit saves', r.ok, r.error);
    check('people on the removed step leave and are counted', count(w.enroll[id], i => w.enroll[id].step[i] >= 0 && w.campaigns.byId[id].journey.steps[w.enroll[id].step[i]].id === 's3') === 0 && M.select.journeySummary(w, id).why.removed === inS3, inS3 + ' ' + JSON.stringify(M.select.journeySummary(w, id).why));
    check('people on other steps keep their step by id', count(w.enroll[id], i => w.enroll[id].step[i] >= 0 && w.campaigns.byId[id].journey.steps[w.enroll[id].step[i]].id === 's7') === inS7);
    w = adv(M, 24 * 3);
    check('the edited journey keeps running', M.select.journeyStats(w, id).s5.entered > 0); }

  /* ---------------- an agent's journey diff, approved in Approvals ---------------- */
  { const M = await boot(); const back = [{ id: 's1', type: 'entry', next: 's2' }, { id: 's2', type: 'send', channel: 'email', label: 'Welcome email', next: 's3' },
      { id: 's3', type: 'send', channel: 'sms', label: 'SMS nudge', next: 's4' }, { id: 's4', type: 'exit' }];
    const id = makeLive(M, back); let w = adv(M, 24 * 4);
    M.runtime.runAgent(st(M), 'guard', st(M).meta.tick, 'runNow'); w = st(M);
    const prs = Object.values(w.proposals.byId).filter(p => p.kind === 'journey-pacing' && p.target.id === id), pr = prs.find(p => p.status === 'pending') || prs[0];
    check('Fatigue Guard proposes a journey change', !!pr && pr.status === 'pending', pr && (pr.status + ' ' + pr.reason));
    if (pr) {
      check('proposal carries a readable journey diff', pr.journeyDiff && pr.journeyDiff.lines.length === 1 && /^Adds a 2-day wait before the “SMS nudge” step$/.test(pr.journeyDiff.lines[0].text), JSON.stringify(pr.journeyDiff));
      check('it always waits for approval', pr.mustQueue === true && pr.actions[0].type === 'campaign/setJourney');
      const live = M.journey.affected(pr.journeyDiff.lines, M.select.journeyStats(w, id));
      check('who is affected now is computable', live.steps.length >= 0 && typeof live.people === 'number');
      const ap = M.store.dispatch({ type: 'proposal/approve', payload: { id: pr.id } });
      check('approve applies the diff', ap.ok && st(M).campaigns.byId[id].journey.steps.length === 5, ap.error);
      const j2 = st(M).campaigns.byId[id].journey.steps;
      check('the new journey has the wait before the SMS', j2.find(s => s.id === 's2').next !== 's3' && j2.some(s => s.type === 'wait' && s.waitH === 48 && s.next === 's3'));
      const un = M.store.dispatch({ type: 'proposal/undo', payload: { id: pr.id } });
      check('undo restores the earlier journey', un.ok && st(M).campaigns.byId[id].journey.steps.length === 4, un.error);
    } }

  console.log(fails ? fails + ' FAILED, ' + passes + ' passed' : 'journey-test: ' + passes + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('RUN FAIL', e.stack); process.exit(1); });
