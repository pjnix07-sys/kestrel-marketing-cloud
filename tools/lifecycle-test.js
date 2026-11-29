// Lifecycle and audience depth tests (Node, loads like tools/journey-test.js). Usage: node tools/lifecycle-test.js
// Phase 7 lane N5: cap rules with rolling windows and what a step does when capped (skip / wait / drop) with the "skipped (cap)" event in the
// customer view and the journey stats, the transactional bypass, the publish guard (a failing and a passing fixture per rule), people mid-flow,
// program exit when no longer matching, the consent ledger and preference choices, deliverability and the throttle an agent proposes, determinism.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => /^js\/(core|agents|ai)\//.test(s));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float32Array, Map, Set, Promise, WeakMap };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs.concat(['js/views/profile.js'])) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
async function boot() { const MC = load(); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false }); return MC; }
const st = MC => MC.store.getState();
function adv(MC, n) { let w = st(MC); for (let i = 0; i < n; i++) w = MC.engine.advance(w); return w; }
function act(MC, type, payload) { const r = MC.store.dispatch({ type, payload }); if (!r.ok) throw new Error(type + ': ' + r.error); return r; }
const EMAIL = { subject: 'We picked this one for you', preheader: 'Our thanks: free shipping on your next order.', headline: 'Picked with you in mind',
  body: 'Hi {first_name|there}, thank you for exploring with us. We think you will love our new-season gear for the season ahead. Shipping is on us.',
  cta: 'Take a look', link: 'fernway.co/shop', imageId: 'scene-lake', alt: 'Calm alpine lake with a canoe pulled up on the shore' };
function bigSegment(w) { return w.segments.order.map(id => w.segments.byId[id]).sort((a, b) => (b.count || 0) - (a.count || 0) || (a.id < b.id ? -1 : 1))[0].id; }
function makeLive(MC, steps, opts) {
  opts = opts || {};
  const w = st(MC), t = w.meta.tick;
  const camp = { name: opts.name || 'Cap test', goal: { type: 'revenue', target: 5000 }, offer: 'freeship', channels: ['email'], startTick: t + 2, endTick: t + 24 * 30,
    segmentId: bigSegment(w), journey: { steps }, budget: { total: 5000, byChannel: { email: 5000 } } };
  const r = MC.store.dispatch({ type: 'campaign/create', payload: { campaign: camp, variants: [{ channel: 'email', name: 'A', status: 'live', fields: EMAIL }] } });
  if (!r.ok) throw new Error('create: ' + r.error);
  const cid = r.created[0];
  if (opts.transactional) { const x = MC.store.dispatch({ type: 'campaign/setCap', payload: { id: cid, cap: { transactional: true } } }); if (!x.ok) throw new Error(x.error); }
  MC.catalog.READY_ITEMS.forEach(item => MC.store.dispatch({ type: 'campaign/setReadiness', payload: { id: cid, item, done: true } }));
  const r2 = MC.store.dispatch({ type: 'campaign/setStatus', payload: { id: cid, status: 'scheduled' } });
  if (!r2.ok) throw new Error('schedule: ' + r2.error);
  return cid;
}
const two = (onCap) => [{ id: 's1', type: 'entry', next: 's2' }, { id: 's2', type: 'send', channel: 'email', label: 'First', next: 's3' },
  { id: 's3', type: 'send', channel: 'email', label: 'Second', next: 's4', ...(onCap ? { onCap } : {}) }, { id: 's4', type: 'exit', label: 'Exit' }];

(async () => {
  let MC = await boot();
  const G = MC.guardrails, J = MC.journey;

  /* ---------------- cap rules ---------------- */
  check('cap rule validation', G.capRulesErr([{ channel: 'email', type: 'any', max: 2, days: 7 }]) === null && /1 to 8/.test(G.capRulesErr([{ channel: 'email', type: 'any', max: 9, days: 7 }])) && /window/.test(G.capRulesErr([{ channel: 'email', type: 'any', max: 2, days: 5 }])) && /email, SMS/.test(G.capRulesErr([{ channel: 'fax', type: 'any', max: 2, days: 7 }])));
  let r = MC.store.dispatch({ type: 'caps/update', payload: { patch: { rules: [{ id: 'r1', channel: 'email', type: 'any', max: 1, days: 1 }] } } });
  check('caps/update saves rules as a logged action', r.ok && G.capRules(st(MC)).length === 1 && st(MC).log.some(e => e.type === 'caps/update'), r.error);
  check('summary lists weekly, daily and custom rules as one set', G.capSummary(st(MC)).map(x => x.source).join() === 'weekly,weekly,weekly,daily,daily,rule');
  check('bad rules are refused', !MC.store.dispatch({ type: 'caps/update', payload: { patch: { rules: [{ channel: 'email', type: 'any', max: 0, days: 1 }] } } }).ok);
  check('journey validates onCap', J.structuralError(two('maybe')) !== null && J.structuralError(two('skip')) === null && J.structuralError(two()) === null);

  // skip: the second email is skipped for capped people; they carry on and finish
  let cid = makeLive(MC, two('skip'));
  adv(MC, 40);
  let w = st(MC), E = w.enroll[cid], stat = E.stat['s3'] || { skip: {} };
  check('people entered', E && E.entered > 100, E && E.entered);
  check('skip: step stats count "skipped (cap)"', (stat.skip.cap || 0) > 50, JSON.stringify(stat));
  check('skip: people carried on to the exit', (E.stat.s4 && E.stat.s4.entered || 0) > 50, JSON.stringify(E.stat.s4));
  const ledgerSkipped = MC.ledger.people(w, { campaignId: cid, kind: 'skipped' });
  check('skip: the ledger holds a skipped event per person', ledgerSkipped.n > 50 && ledgerSkipped.n <= (stat.skip.cap || 0), ledgerSkipped.n);
  const pi = ledgerSkipped.idx[0], per = MC.ledger.person(w, pi), sk = per.events.filter(e => e.type === 'skipped')[0];
  check('skip: the customer view data shows it', !!sk && /Skipped \(cap\)/.test(sk.text) && sk.campaignId === cid, JSON.stringify(sk));
  const tl = MC.profile.build(w, pi);
  check('skip: the customer timeline has a "Skipped (cap)" item', tl.ok && tl.timeline.some(x => /Skipped \(cap\)/.test(x.title)), tl.timeline && tl.timeline.map(x => x.title).join('|'));

  // wait (default) keeps old behaviour: held, not skipped
  MC = await boot(); act(MC, 'caps/update', { patch: { rules: [{ id: 'r1', channel: 'email', type: 'any', max: 1, days: 1 }] } });
  cid = makeLive(MC, two()); adv(MC, 40); w = st(MC); E = w.enroll[cid];
  check('wait: people are held, not skipped', ((E.stat.s3 && E.stat.s3.delay.cap) || 0) > 50 && !(E.stat.s3.skip.cap));
  check('wait: no skipped events', MC.ledger.people(w, { campaignId: cid, kind: 'skipped' }).n === 0);

  // drop: skipped and out of the journey
  MC = await boot(); act(MC, 'caps/update', { patch: { rules: [{ id: 'r1', channel: 'email', type: 'any', max: 1, days: 1 }] } });
  cid = makeLive(MC, two('drop')); adv(MC, 40); w = st(MC); E = w.enroll[cid];
  check('drop: they left because of the cap', (E.stat.s3.why.capped || 0) > 50 && (E.stat.s4 ? E.stat.s4.entered : 0) < (E.stat.s3.why.capped || 0) / 3, JSON.stringify(E.stat.s3));
  const dropped = MC.ledger.people(w, { campaignId: cid, kind: 'skipped' }).idx[0], pe = MC.ledger.person(w, dropped);
  check('drop: the customer view says they left capped', pe.events.some(e => e.type === 'exited' && /capped/.test(e.text)));

  // transactional bypass: never held, and counted
  MC = await boot(); act(MC, 'caps/update', { patch: { rules: [{ id: 'r1', channel: 'email', type: 'any', max: 1, days: 1 }] } });
  cid = makeLive(MC, two('skip'), { transactional: true }); adv(MC, 40); w = st(MC); E = w.enroll[cid];
  check('bypass: transactional is never skipped by a rule', !(E.stat.s3.skip.cap) && (E.stat.s4 && E.stat.s4.entered) > 50);
  check('bypass: every use is counted in the step stats', (E.stat.s3.delay.bypass || 0) > 50, JSON.stringify(E.stat.s3.delay));

  // the funnel sees rules, the dry run says what the step does
  MC = await boot(); act(MC, 'caps/update', { patch: { rules: [{ id: 'r1', channel: 'email', type: 'any', max: 1, days: 1 }] } });
  cid = makeLive(MC, two('skip')); adv(MC, 40); w = st(MC);
  const fun = MC.eligibility.funnel(w, { campaignId: cid });
  check('funnel counts people held by a rule', fun && !fun.error && JSON.stringify(fun).indexOf('caps') > 0, fun && fun.error);

  /* ---------------- the publish guard: one failing and one passing fixture per rule ---------------- */
  const ok = [{ id: 's1', type: 'entry', next: 's2' }, { id: 's2', type: 'send', channel: 'email', next: 's3' }, { id: 's3', type: 'waitUntil', until: { kind: 'event', event: 'order' }, maxH: 72, next: 's4', timeout: 's4' }, { id: 's4', type: 'exit' }];
  const good = { hasUnsubscribe: () => true, audienceCount: 500, overlaps: [] };
  const rules = f => f.map(x => x.rule);
  check('guard: a clean journey has no findings', J.guard(ok, good).length === 0, JSON.stringify(J.guard(ok, good)));
  check('guard unsubscribe: fails without the link', rules(J.guard(ok, Object.assign({}, good, { hasUnsubscribe: () => false }))).includes('unsubscribe') && J.guard(ok, Object.assign({}, good, { hasUnsubscribe: () => false })).some(f => f.severity === 'block'));
  check('guard unsubscribe: passes with it', !rules(J.guard(ok, good)).includes('unsubscribe'));
  const emptyB = [{ id: 's1', type: 'entry', next: 's2' }, { id: 's2', type: 'decide', rule: { kind: 'opened' }, yes: 's3' }, { id: 's3', type: 'exit' }];
  check('guard emptyBranch: fails with a dead path (decide)', rules(J.guard(emptyB, good)).includes('emptyBranch'));
  const emptySplit = [{ id: 's1', type: 'entry', next: 's2' }, { id: 's2', type: 'split', split: [{ id: 'a', pct: 50, next: 's3' }, { id: 'b', pct: 50 }] }, { id: 's3', type: 'exit' }];
  check('guard emptyBranch: fails with a dead split path', rules(J.guard(emptySplit, good)).includes('emptyBranch'));
  const okB = [{ id: 's1', type: 'entry', next: 's2' }, { id: 's2', type: 'decide', rule: { kind: 'opened' }, yes: 's3', no: 's3' }, { id: 's3', type: 'exit' }];
  check('guard emptyBranch: passes when both paths lead somewhere', !rules(J.guard(okB, good)).includes('emptyBranch'));
  const noTo = ok.map(s => s.id === 's3' ? { id: 's3', type: 'waitUntil', until: { kind: 'event', event: 'order' }, maxH: 72, next: 's4' } : s);
  check('guard noTimeout: warns with no timeout path', J.guard(noTo, good).some(f => f.rule === 'noTimeout' && f.severity === 'warn'));
  check('guard noTimeout: passes with one', !rules(J.guard(ok, good)).includes('noTimeout'));
  const noExit = [{ id: 's1', type: 'entry', next: 's2' }, { id: 's2', type: 'send', channel: 'email', next: 's2b' }, { id: 's2b', type: 'wait', waitH: 24, next: 's2' }];
  check('guard noExit: blocks when no exit can be reached', J.guard(noExit, good).some(f => f.rule === 'noExit' && f.severity === 'block'));
  check('guard noExit: passes with an exit', !rules(J.guard(ok, good)).includes('noExit'));
  check('guard zeroAudience: blocks at zero', J.guard(ok, Object.assign({}, good, { audienceCount: 0 })).some(f => f.rule === 'zeroAudience' && f.severity === 'block'));
  check('guard zeroAudience: passes above zero', !rules(J.guard(ok, good)).includes('zeroAudience'));
  check('guard overlap: warns with a live program that shares people', J.guard(ok, Object.assign({}, good, { overlaps: [{ id: 'x', name: 'Welcome', people: 120 }] })).some(f => f.rule === 'overlap' && f.severity === 'warn' && /120/.test(f.text)));
  check('guard overlap: passes with none', !rules(J.guard(ok, good)).includes('overlap'));
  // every shipped program template passes the guard untouched
  MC = await boot(); w = st(MC);
  const tpls = MC.programs.TEMPLATES || [];
  let tplFail = [];
  (tpls.length ? tpls : []).forEach(t => { try { const steps = t.steps(['email', 'sms']); const g = J.guard(steps, good).filter(f => f.severity === 'block'); if (g.length) tplFail.push(t.id + ': ' + g[0].text); } catch (e) { tplFail.push(t.id + ' ' + e.message); } });
  check('every program template passes the guard untouched', tplFail.length === 0 && tpls.length > 0, tplFail.join(' | ') + ' templates=' + tpls.length);

  /* ---------------- people mid-flow ---------------- */
  const old = [{ id: 's1', type: 'entry', next: 's2' }, { id: 's2', type: 'send', channel: 'email', next: 's3' }, { id: 's3', type: 'wait', waitH: 48, next: 's4' }, { id: 's4', type: 'exit' }];
  const stats = { s2: { inStep: 10 }, s3: { inStep: 40 } };
  let mf = J.midFlow(old, J.removeStep(old, 's3'), stats);
  check('midFlow: removed step makes people leave, by default', mf.leave.length === 1 && mf.leave[0].people === 40 && /40 people leave/.test(mf.sentence), mf.sentence);
  mf = J.midFlow(old, J.removeStep(old, 's3'), stats, { moveRemoved: true });
  check('midFlow: or move them onward', mf.move.length === 1 && mf.move[0].people === 40 && /move/.test(mf.sentence));
  mf = J.midFlow(old, old.map(s => s.id === 's3' ? Object.assign({}, s, { waitH: 24 }) : s), stats);
  check('midFlow: a changed wait carries people on', mf.carry.length === 1 && /new wait/.test(mf.carry[0].change) && /carry on/.test(mf.sentence));
  check('midFlow: no change, nobody affected', /Nobody inside/.test(J.midFlow(old, old, stats).sentence));
  // saving with moveRemoved really moves people
  MC = await boot();
  const three = [{ id: 's1', type: 'entry', next: 's2' }, { id: 's2', type: 'wait', waitH: 72, next: 's3' }, { id: 's3', type: 'send', channel: 'email', next: 's4' }, { id: 's4', type: 'exit', label: 'Exit' }];
  cid = makeLive(MC, three); adv(MC, 12); w = st(MC); E = w.enroll[cid];
  let inWait = 0; for (let i = 0; i < E.step.length; i++) if (E.step[i] === 1) inWait++;
  check('some people are waiting at s2', inWait > 20, inWait);
  const without = J.removeStep(three, 's2');
  const stats2 = MC.select.journeyStats(w, cid);
  check('midFlow on a real campaign counts the waiting people', MC.programs.midFlow(w, w.campaigns.byId[cid], without, {}).leave[0].people === stats2.s2.inStep);
  act(MC, 'campaign/setJourney', { id: cid, steps: without, moveRemoved: true });
  w = st(MC); E = w.enroll[cid]; let stillIn = 0; for (let i = 0; i < E.step.length; i++) if (E.step[i] >= 0) stillIn++;
  check('moveRemoved keeps them in the journey', stillIn >= inWait, stillIn + ' vs ' + inWait);

  /* ---------------- program entry panel, exit when no longer matching ---------------- */
  MC = await boot(); w = st(MC);
  const prog = w.campaigns.order.map(id => w.campaigns.byId[id]).find(c => c.program);
  if (prog) {
    const ep = MC.programs.entryPanel(w, prog);
    check('entry panel: trigger, filter, re-entry, exit and goal in plain words', ep.trigger && ep.filter && ep.reentry && ep.exit && ep.goal && /estimate/i.test(ep.estimateText) && /^[A-Z]/.test(ep.sentence), JSON.stringify(ep));
    check('entry panel: the estimate is the preview', ep.estimate.entered === MC.programs.preview(w, { program: prog.program, segmentId: prog.segmentId, include: prog.include, suppress: prog.suppress, channels: prog.channels }, 30).entered);
    check('priority list is ordered strongest first', MC.programs.priorityList(w).every((x, k, a) => !k || a[k - 1].priority >= x.priority));
    const pg = MC.programs.publishGuard(w, prog, prog.journey.steps);
    check('publish guard runs on a real program', Array.isArray(pg));
    r = MC.store.dispatch({ type: 'campaign/setProgram', payload: { id: prog.id, patch: { exit: { onOrder: true, onUnmatch: true } } } });
    check('exit when no longer matching saves as an action', r.ok && MC.programs.norm(st(MC).campaigns.byId[prog.id].program).exit.onUnmatch === true, r.error);
  } else check('a program exists in the sample', false);

  /* ---------------- consent ledger and preferences ---------------- */
  MC = await boot(); w = st(MC);
  const P = () => st(MC).profiles; const i0 = 5, id0 = P().id[i0], bit = MC.CH.BIT.sms;
  check('before any record the person is "on file"', MC.consent.recordFor(w, i0, 'email').basis === 'on-file');
  r = MC.store.dispatch({ type: 'consent/record', payload: { idx: i0, channel: 'sms', state: 'granted', source: 'manual' } });
  check('a manual change needs proof', !r.ok && /proof/i.test(r.error), r.error);
  r = MC.store.dispatch({ type: 'consent/record', payload: { idx: i0, channel: 'sms', state: 'granted', source: 'manual', proof: 'Signed up at the Portland pop-up, form 214' } });
  check('a manual change with proof is recorded', r.ok && (P().consent[i0] & bit) && !(P().unsub[i0] & bit), r.error);
  let rec = MC.consent.recordFor(st(MC), i0, 'sms');
  check('the record carries source, proof, time', rec.basis === 'ledger' && rec.source === 'manual' && /form 214/.test(rec.proof) && rec.tick === st(MC).meta.tick);
  r = MC.store.dispatch({ type: 'consent/record', payload: { idx: i0, channel: 'sms', state: 'withdrawn', source: 'one_click', proof: 'Clicked unsubscribe in a message' } });
  check('a one-click unsubscribe withdraws consent', r.ok && (P().unsub[i0] & bit) && MC.consent.stateOf(st(MC), i0, 'sms') === 'withdrawn');
  check('history keeps both entries, newest first', MC.consent.history(st(MC), i0).map(e => e.state).join() === 'withdrawn,granted');
  const inv = MC.catalog.inverse(st(MC), { type: 'consent/record', payload: { idx: i0, channel: 'sms', state: 'granted', source: 'manual', proof: 'Again, form 215 at the counter' } });
  check('a consent change has an inverse that restores the state', inv.length === 1 && inv[0].payload.state === 'withdrawn' && inv[0].payload.source === 'undo');
  check('a send traces back to its consent record', MC.consent.traceSend(st(MC), i0, 'sms', st(MC).meta.tick).source === 'one_click');
  const cov = MC.consent.coverage(st(MC));
  check('coverage separates proof from on-file flags', cov.email.consented > 0 && cov.email.onFileOnly === cov.email.consented - cov.email.withProof);
  r = MC.store.dispatch({ type: 'consent/prefs', payload: { idx: 7, topics: { offers: false }, freq: { email: 'weekly' } } });
  check('topic and frequency choices save', r.ok && st(MC).consent.prefs[P().id[7]].topics.offers === false, r.error);
  check('unknown topics are refused', !MC.store.dispatch({ type: 'consent/prefs', payload: { idx: 7, topics: { nonsense: true } } }).ok);
  // choices apply at send time: person 7 opted out of offers, so a marketing campaign skips them
  MC = await boot(); w = st(MC);
  const sample = []; const Pw = w.profiles;
  const seg = w.segments.byId[bigSegment(w)], bits = MC.segments.members(w, seg.id);
  for (let i = 0; i < Pw.n && sample.length < 300; i++) if (bits[i]) sample.push(i);
  sample.forEach(i => act(MC, 'consent/prefs', { idx: i, topics: { offers: false } }));
  cid = makeLive(MC, two()); adv(MC, 30); E = st(MC).enroll[cid];
  check('people who switched the topic off are skipped with their own reason', (E.stat.s2.skip.preference || 0) >= 100, JSON.stringify(E.stat.s2.skip));
  // transactional ignores topic choices
  MC = await boot(); w = st(MC);
  const bits2 = MC.segments.members(w, bigSegment(w)); const s2 = []; for (let i = 0; i < w.profiles.n && s2.length < 300; i++) if (bits2[i]) s2.push(i);
  s2.forEach(i => act(MC, 'consent/prefs', { idx: i, topics: { offers: false } }));
  cid = makeLive(MC, two(), { transactional: true }); adv(MC, 30); E = st(MC).enroll[cid];
  check('transactional messages ignore topic choices', !(E.stat.s2.skip.preference));

  /* ---------------- deliverability ---------------- */
  MC = await boot(); w = st(MC); const D = MC.deliverability;
  check('no data entered: healthy, honest about it', D.verdict(w).word === 'Healthy' && /No complaint data/.test(D.verdict(w).reason) && D.proposeThrottle(w) === null);
  check('missing authentication is at risk with a fix', D.verdict(w, { spf: true, dkim: false, dmarc: null }).word === 'At risk' && /DKIM/.test(D.verdict(w, { spf: true, dkim: false, dmarc: null }).next));
  adv(MC, 60);
  act(MC, 'deliverability/signals', { spamRate: 0.0025, bounceRate: 0.004, source: 'postmaster' });
  const v = D.verdict(st(MC), { spf: true, dkim: true, dmarc: true });
  check('a seeded 0.25% complaint rate is "at risk"', v.word === 'At risk' && v.tone === 'warn' && /0\.25%/.test(v.reason), JSON.stringify(v));
  const prop = D.proposeThrottle(st(MC));
  check('and calls for a throttle proposal', prop && prop.dailyCap >= 100 && /0\.25%/.test(prop.reason), JSON.stringify(prop));
  adv(MC, 12);
  const pend = (st(MC).proposals.open || []).map(id => st(MC).proposals.byId[id]).filter(p => p && p.kind === 'throttle-email');
  const anyThrottle = Object.keys(st(MC).proposals.byId).map(id => st(MC).proposals.byId[id]).filter(p => p.kind === 'throttle-email');
  check('the guard agent proposes it, queued for a person', anyThrottle.length >= 1 && anyThrottle[0].actions[0].type === 'deliverability/throttle' && anyThrottle[0].status === 'pending', anyThrottle.length + ' ' + (anyThrottle[0] && anyThrottle[0].status));
  act(MC, 'deliverability/signals', { spamRate: 0.0035, source: 'postmaster' });
  check('0.35% is "stop sending"', D.verdict(st(MC)).word === 'Stop sending' && D.verdict(st(MC)).tone === 'crit');
  // the throttle caps email for real
  MC = await boot(); cid = makeLive(MC, two()); act(MC, 'deliverability/throttle', { dailyCap: 100, reason: 'test' });
  adv(MC, 24 * 6); w = st(MC);
  const sent = D.dailyEmail(w, 4).filter(x => x.sent > 0);
  check('the throttle holds email to the daily cap', sent.length > 0 && sent.every(x => x.sent <= 100 + 5) && sent.some(x => x.sent >= 90), JSON.stringify(sent));
  check('most of the audience is still waiting (the cap, not a failure)', w.enroll[cid].step.filter(x => x === 1).length > 1000);
  act(MC, 'deliverability/warmup', { on: true, startVol: 200 });
  check('warm-up plan grows to full volume', D.warmupPlan(200, 6).map(x => x.cap).join() === '200,280,392,549,768,1076');


  /* ---------------- predictive, lookalike, composition, comparison ---------------- */
  MC = await boot(); w = st(MC);
  const I = MC.insight, nP = w.profiles.n;
  const cv = I.curve(w, 'prop');
  check('threshold curve: volume falls as the threshold rises, lift rises', cv.points.length === 19 && cv.points.every((p, k, a) => !k || a[k - 1].count >= p.count) && cv.points.filter(p => p.lift !== null).slice(-1)[0].lift >= cv.points[0].lift && /estimate/i.test(cv.note), JSON.stringify(cv.points.slice(0, 2)));
  check('threshold curve count matches the audience engine', cv.points[4].count === MC.segments.evaluate(w, { op: 'all', items: [{ attr: 'prop', cmp: 'gte', value: cv.points[4].threshold }] }).count);
  const dr = I.drivers(w, 'prop');
  check('drivers: ranked by strength, with the not-a-cause note', dr.drivers.length === 6 && dr.drivers.every((d, k, a) => !k || a[k - 1].strength >= d.strength) && /not causes/.test(dr.note));
  const bigId = bigSegment(w), seedBits = MC.segments.members(w, bigId);
  const look = I.lookalike(w, seedBits);
  check('lookalike: ranks candidates outside the seed, best first', look.ranked.length === nP - look.seed && look.sim[0] >= look.sim[look.sim.length - 1] && !seedBits[look.ranked[0]]);
  check('lookalike: reach versus similarity — moving the slider changes count and lift', look.curve.length >= 6 && look.curve[0].count < look.curve[look.curve.length - 1].count && look.curve[0].similarity >= look.curve[look.curve.length - 1].similarity);
  const k2 = Math.min(1000, look.ranked.length), pk1 = I.pick(w, look, 200), pk2 = I.pick(w, look, k2);
  check('lookalike: pick returns that many people with their lift', pk1.count === 200 && pk2.count === k2 && pk1.ids.length === 200 && pk1.similarity >= pk2.similarity);
  // a tiny seed warns
  const tiny = new Uint8Array(nP); let tn = 0; for (let i = 0; i < nP && tn < 12; i++) { tiny[i] = 1; tn++; }
  check('a tiny seed shows a warning', I.lookalike(w, tiny).warnings.some(x => x.id === 'small' && /12 people/.test(x.text)));
  check('an empty seed is blocked', I.lookalike(w, new Uint8Array(nP)).warnings[0].severity === 'block');
  const stale = new Uint8Array(nP); for (let i = 0; i < nP; i++) if (w.profiles.lastOrder[i] === MC.data.NEVER) stale[i] = 1;
  check('a seed of people who never ordered warns it is stale', I.lookalike(w, stale).warnings.some(x => x.id === 'stale'));
  // saving a lookalike goes through the normal logged action
  r = MC.store.dispatch({ type: 'segment/createStatic', payload: { name: 'Lookalike test', source: 'csv', ids: pk1.ids, label: 'Lookalike of the biggest audience' } });
  check('a lookalike saves as a list through segment/createStatic', r.ok && st(MC).segments.byId[r.created[0]].count === 200, r.error);
  const comp = I.composition(w, seedBits);
  check('composition adds up', comp.count === seedBits.reduce((a, b) => a + b, 0) && comp.region.reduce((a, x) => a + x.value, 0) === comp.count && comp.value.reduce((a, x) => a + x.value, 0) === comp.count && comp.consent[0].yes + comp.consent[0].withdrawn + comp.consent[0].none === comp.count);
  const other = MC.segments.members(w, w.segments.order[1]);
  const cmp = I.compare(w, seedBits, other);
  check('compare: overlap is consistent both ways', cmp.both + cmp.onlyA === cmp.a.count && cmp.both + cmp.onlyB === cmp.b.count && Math.abs(cmp.overlapOfA * cmp.a.count - cmp.both) < 1e-6);

  /* ---------------- determinism: same actions, same state ---------------- */
  const runOnce = async () => {
    const M = await boot();
    M.store.dispatch({ type: 'caps/update', payload: { patch: { rules: [{ id: 'r1', channel: 'email', type: 'any', max: 1, days: 1 }] } } });
    const c = makeLive(M, two('skip'));
    M.store.dispatch({ type: 'consent/prefs', payload: { idx: 3, topics: { offers: false } } });
    adv(M, 48);
    return MC_digest(M, c);
  };
  function MC_digest(M, c) { const x = M.replay.digestWorld(st(M)); return x.state + '|' + x.audit + '|' + JSON.stringify(st(M).enroll[c].stat); }
  const a = await runOnce(), b = await runOnce();
  check('two runs give identical state, ledger and step stats', a === b);

  console.log((fails ? 'FAILED ' : 'ok ') + passes + ' checks passed' + (fails ? ', ' + fails + ' failed' : ''));
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
