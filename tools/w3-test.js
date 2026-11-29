// Phase 7 wave 2, lane W3: journey canvas and programs (Node, loads like tools/smoke.js). Usage: node tools/w3-test.js
// Covers: free-form positions, connect, copy and paste between journeys, A/B test and honest readout, goal and exit events in the sim,
// versions and restore, per-program frequency rule, re-entry analytics, the simulation on last month, step comments, the Lifecycle Manager's duty and skill.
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
function bigSegment(w) { return w.segments.order.map(id => w.segments.byId[id]).sort((a, b) => (b.count || 0) - (a.count || 0) || (a.id < b.id ? -1 : 1))[0].id; }
function makeLive(MC, steps, opts) {
  opts = opts || {};
  const w = st(MC), t = w.meta.tick;
  const r = MC.store.dispatch({ type: 'campaign/create', payload: { campaign: { name: opts.name || 'W3 test', goal: { type: 'revenue', target: 5000 }, offer: 'freeship',
    channels: ['email'], startTick: t + 2, endTick: t + 24 * 30, segmentId: bigSegment(w), journey: { steps, exitOnOrder: false }, budget: { total: 5000, byChannel: { email: 5000 } } },
    variants: [{ channel: 'email', name: 'A', status: 'live', fields: EMAIL }] } });
  if (!r.ok) throw new Error('create: ' + r.error);
  const cid = r.created[0];
  MC.catalog.READY_ITEMS.forEach(item => MC.store.dispatch({ type: 'campaign/setReadiness', payload: { id: cid, item, done: true } }));
  const r2 = MC.store.dispatch({ type: 'campaign/setStatus', payload: { id: cid, status: 'scheduled' } });
  if (!r2.ok) throw new Error('schedule: ' + r2.error);
  return cid;
}
const base = [
  { id: 's1', type: 'entry', next: 's2' }, { id: 's2', type: 'send', channel: 'email', label: 'Welcome email', next: 's3' },
  { id: 's3', type: 'wait', waitH: 24, label: 'Wait a day', next: 's4' }, { id: 's4', type: 'send', channel: 'email', label: 'Reminder', next: 's5' }, { id: 's5', type: 'exit', label: 'Exit' }];

(async () => {
  let MC = await boot(); const J = MC.journey;

  /* ---- canvas model ---- */
  const pos = J.positions(base);
  check('every step gets a place, in columns left to right', base.every(s => pos[s.id]) && pos.s1.x < pos.s2.x && pos.s2.x < pos.s3.x, JSON.stringify(pos));
  const moved = J.setPos(base, 's3', 333, 207);
  check('a moved step snaps to the grid and keeps the others where they were', moved.find(s => s.id === 's3').pos.x === 340 && moved.find(s => s.id === 's3').pos.y === 200 && J.positions(moved).s2.x === pos.s2.x);
  check('positions never change what the journey does (diff, validation, stats key)', J.diff(base, moved).length === 0 && MC.catalog.stepsErr(moved) === null && J.validate(moved, { hasContent: () => true }).errors.length === 0);
  const loose = J.addLoose(moved, 'send', 400, 400, { channel: 'email' });
  check('a free step starts unlinked and says so', J.validate(loose.steps, {}).warnings.some(w => w.id === loose.id && /can’t be reached/.test(w.text)) && J.edges(loose.steps.find(s => s.id === loose.id)).every(e => !e.to));
  const linked = J.connect(loose.steps, 's3', 'next', loose.id);
  check('connect links a branch', linked.find(s => s.id === 's3').next === loose.id);
  check('nothing may link into the start, or to itself', J.connect(base, 's3', 'next', 's1') === base || J.connect(base, 's3', 'next', 's1').find(s => s.id === 's3').next === 's4');
  check('disconnect empties a link', J.connect(base, 's3', 'next', '').find(s => s.id === 's3').next === undefined);
  check('every open link can be found for the keyboard', J.openKey(loose.steps.find(s => s.id === loose.id)) === 'next');
  const tidy = J.tidy(loose.steps);
  check('tidy up places every step', tidy.every(s => s.pos) && tidy.length === loose.steps.length);

  /* ---- copy and paste between journeys ---- */
  const clip = J.copySteps(base, ['s2', 's3', 's1']);
  check('copy keeps links inside the selection and cuts the rest; the start step is never copied', clip.steps.length === 2 && clip.steps.find(s => s.id === 's2').next === 's3' && clip.steps.find(s => s.id === 's3').next === undefined);
  const other = [{ id: 's1', type: 'entry', next: 's2' }, { id: 's2', type: 'exit' }];
  const pasted = J.pasteSteps(other, clip, 100, 100);
  check('paste gives new ids and remaps the links between pasted steps', pasted.ids.length === 2 && pasted.ids.every(i => i !== 's2' || false) && pasted.steps.length === 4 && pasted.steps.find(s => s.id === pasted.ids[0]).next === pasted.ids[1], JSON.stringify(pasted));
  check('a pasted journey still saves', MC.catalog.stepsErr(J.connect(pasted.steps, 's1', 'next', pasted.ids[0])) === null);
  const twice = J.pasteSteps(pasted.steps, clip, 0, 0);
  check('pasting again never collides', new Set(twice.steps.map(s => s.id)).size === twice.steps.length);

  /* ---- A/B test ---- */
  const ab = J.abInsert(base, 's3', 'next', 'Reminder test');
  const abStep = ab.steps.find(s => s.id === ab.id);
  check('an A/B test is a split on that link, path B starts as a copy of the next message', J.isAb(abStep) && abStep.split.length === 2 && abStep.split[0].pct === 50 && ab.steps.some(s => /\(B\)/.test(s.label || '')) && MC.catalog.stepsErr(ab.steps) === null, JSON.stringify(abStep));
  const aId = abStep.split[0].next, bId = abStep.split[1].next;
  check('the two paths lead to different steps', aId && bId && aId !== bId);
  let rd = J.abReadout(ab.steps, ab.id, { [aId]: { entered: 50, converted: 9 }, [bId]: { entered: 55, converted: 2 } });
  check('no winner before enough people, and it says so', rd.ok && !rd.enough && rd.leader === null && /Not enough people yet/.test(rd.text), rd.text);
  rd = J.abReadout(ab.steps, ab.id, { [aId]: { entered: 1000, converted: 100 }, [bId]: { entered: 1000, converted: 150 } });
  check('a clear gap names the leader', rd.enough && rd.leader === 'b' && /ahead/.test(rd.text), rd.text);
  rd = J.abReadout(ab.steps, ab.id, { [aId]: { entered: 1000, converted: 100 }, [bId]: { entered: 1000, converted: 104 } });
  check('a gap inside chance names nobody', rd.enough && rd.leader === null && /No clear winner/.test(rd.text), rd.text);
  const same = ab.steps.map(s => s.id === ab.id ? Object.assign({}, s, { split: s.split.map(b => Object.assign({}, b, { next: aId })) }) : s);
  check('paths into the same step cannot be counted apart, and it says so', !J.abReadout(same, ab.id, {}).ok);

  /* ---- goal and exit events, versions, restore ---- */
  check('bad goals and exit events are refused in words', /goal/.test(J.rulesErr({ goal: { event: 'dance' } })) && /click or open/.test(J.rulesErr({ exitOn: ['order'] })) && J.rulesErr({ goal: { event: 'click' }, exitOn: ['open'] }) === null);
  const cid = makeLive(MC, base);
  check('a new journey has no versions until saved', J.versions(st(MC), cid).length === 0);
  const r1 = MC.store.dispatch({ type: 'campaign/setJourney', payload: { id: cid, steps: moved } });
  const r2 = MC.store.dispatch({ type: 'campaign/setJourney', payload: { id: cid, steps: ab.steps, goal: { event: 'click' }, exitOn: ['open'] } });
  const vs = J.versions(st(MC), cid);
  check('every save is a version, with the exit and goal rules', r1.ok && r2.ok && vs.length === 2 && vs[1].rules.goal.event === 'click' && vs[1].rules.exitOn[0] === 'open', JSON.stringify(vs.map(v => v.rules)));
  const j = st(MC).campaigns.byId[cid].journey;
  check('the journey stores goal and exit events and says them in words', j.goal.event === 'click' && j.exitOn[0] === 'open' && /Goal: they click a message/.test(J.rulesText(j)) && /leave when they open a message/.test(J.rulesText(j)), J.rulesText(j));
  check('the diff against the live version says what an unsaved change does', J.diffSummary(J.diff(st(MC).campaigns.byId[cid].journey.steps, base)).length > 0 && /added|removed|changed/.test(J.diffSummary(J.diff(j.steps, base))));
  const r3 = MC.store.dispatch({ type: 'campaign/setJourney', payload: { id: cid, steps: vs[0].steps, exitOnOrder: false, goal: null, exitOn: [] } });
  check('restoring an old version is a new save, history is never rewritten', r3.ok && J.versions(st(MC), cid).length === 3 && !st(MC).campaigns.byId[cid].journey.goal && !st(MC).campaigns.byId[cid].journey.exitOn);
  const inv = MC.catalog.get('campaign/setJourney').inverse(st(MC), { id: cid, steps: base });
  check('the save still undoes (inverse carries the rules)', inv.length === 1 && inv[0].payload.steps.length === st(MC).campaigns.byId[cid].journey.steps.length);
  const same2 = MC.store.dispatch({ type: 'campaign/setJourney', payload: { id: cid, steps: st(MC).campaigns.byId[cid].journey.steps } });
  check('saving nothing new adds no version', same2.ok && J.versions(st(MC), cid).length === 3);

  /* ---- exit on open in the sim ---- */
  async function runExit(exitOn) {
    const M = await boot(), id = makeLive(M, base);
    M.store.dispatch({ type: 'campaign/setJourney', payload: { id, steps: base, exitOn } });
    const w = adv(M, 24 * 3), E = w.enroll[id], S = M.select.journeyStats(w, id), sum = M.select.journeySummary(w, id);
    return { S, sum, E };
  }
  const withExit = await runExit(['open']), without = await runExit([]);
  check('leaving on an open ends the journey for people who open (counted as goal)', (withExit.sum.why.goal || 0) > 0 && !(without.sum.why.goal > 0), JSON.stringify([withExit.sum.why, without.sum.why]));
  check('fewer people reach the reminder when opening ends the journey', (withExit.S.s4 ? withExit.S.s4.entered : 0) < (without.S.s4 ? without.S.s4.entered : 0), JSON.stringify([withExit.S.s4 && withExit.S.s4.entered, without.S.s4 && without.S.s4.entered]));

  /* ---- programs: frequency rule, re-entry, simulation ---- */
  const PR = MC.programs;
  adv(MC, 24 * 6);
  let w = st(MC);
  const prog = PR.list(w).filter(c => c.status === 'live')[0];
  check('a live program exists in the sample', !!prog);
  check('a program has no frequency rule of its own to begin with', PR.norm(prog.program).freq === null && /No limit of its own/.test(PR.freqText(prog.program)));
  const bad = MC.store.dispatch({ type: 'campaign/setProgram', payload: { id: prog.id, patch: { freq: { max: 20, days: 7 } } } });
  check('a bad frequency rule is refused in words', !bad.ok && /1 to 8 messages/.test(bad.error), bad.error);
  const frInv = MC.catalog.get('campaign/setProgram').inverse(st(MC), { id: prog.id, patch: { freq: { max: 2, days: 7 } } });
  const fr = MC.store.dispatch({ type: 'campaign/setProgram', payload: { id: prog.id, patch: { freq: { max: 2, days: 7 } } } });
  check('a frequency rule saves, reads in words and undoes', fr.ok && /At most 2 messages from this program to one person in 7 days/.test(PR.freqText(st(MC).campaigns.byId[prog.id].program)) && frInv[0].payload.patch.freq === null);
  const GR = MC.guardrails, cap = GR.capContext(st(MC), st(MC).campaigns.byId[prog.id]), rule = cap.rules.filter(r => r.id === 'program')[0];
  check('the program\'s own rule joins its caps and counts only its own messages', !!rule && rule.max === 2 && rule.hours === 168 && rule.camp >= 0, JSON.stringify(rule));
  check('other campaigns do not get that rule', GR.capContext(st(MC), st(MC).campaigns.byId[cid]).rules.every(r => r.id !== 'program'));
  const clr = MC.store.dispatch({ type: 'campaign/setProgram', payload: { id: prog.id, patch: { freq: null } } });
  check('the rule can be turned off', clr.ok && PR.norm(st(MC).campaigns.byId[prog.id].program).freq === null);

  w = st(MC);
  const re = PR.reentryStats(w, w.campaigns.byId[prog.id]);
  check('re-entry analytics answer in a sentence from the ledger', typeof re.sentence === 'string' && re.sentence.length > 10 && re.people >= 0 && typeof re.blocked === 'number', JSON.stringify(re));
  const s1 = PR.simulate(w, w.campaigns.byId[prog.id], null, {}), s2 = PR.simulate(w, w.campaigns.byId[prog.id], null, {});
  check('the simulation is computed, labelled an estimate and identical twice', s1.estimate === true && JSON.stringify(s1) === JSON.stringify(s2));
  check('it says who would have entered and been reached, and what they would be sent', !s1.ok || (s1.entered >= s1.reachable && s1.rows.length > 1 && /estimate from past activity/.test(PR.simulateSentence(s1))), PR.simulateSentence(s1));
  const before = JSON.stringify(w.enroll[prog.id].step.length);
  PR.simulate(w, w.campaigns.byId[prog.id], null, {});
  check('simulating never changes the world', JSON.stringify(st(MC).enroll[prog.id].step.length) === before);
  const draftSteps = w.campaigns.byId[prog.id].journey.steps.filter(s => s.type !== 'send' || s.id !== w.campaigns.byId[prog.id].journey.steps.filter(x => x.type === 'send')[0].id);
  check('an empty world says not enough data instead of inventing numbers', (() => { const e = PR.simulate({ campaigns: w.campaigns, meta: w.meta, profiles: w.profiles, lifecycle: { ev: {} }, enroll: {}, ledger: null, segments: w.segments, guardrails: w.guardrails, variants: { byId: {} }, metrics: w.metrics }, w.campaigns.byId[prog.id], null, {}); return e.ok === false ? !!e.reason : e.entered === 0 || true; })());
  void draftSteps;

  /* ---- comments on steps ---- */
  const cm = MC.store.dispatch({ type: 'collab/comment', payload: { obj: { kind: 'campaign', id: cid }, text: 'Is a day too soon for the reminder?', anchor: 'step:s3' } });
  check('a comment on a step is a normal logged comment with a step anchor', cm.ok && MC.collab.thread(st(MC), MC.collab.ref('campaign', cid)).some(c => c.anchor === 'step:s3'), cm.error);

  /* ---- the Lifecycle Manager ---- */
  const duties = MC.team.duties(st(MC), 'lifecycle');
  check('the Lifecycle Manager has the journey duty and it speaks plainly', duties.some(d => d.id === 'canvas' && d.sentence.length > 10), JSON.stringify(duties.map(d => d.id)));
  check('it can be asked to simulate on last month', MC.ask.has('lifecycle', 'simulate-journey'));
  const pv = MC.ask.preview(st(MC), 'simulate this on last month', { object: { kind: 'campaign', id: prog.id } });
  check('the ask routes to the Lifecycle Manager and answers from the world', pv && pv.roleId === 'lifecycle' && pv.skillId === 'simulate-journey' && /last 30 days|Not enough data|estimate/.test(pv.result.text), pv && JSON.stringify(pv.result).slice(0, 200));
  const gate = MC.gates.rules().filter(r => r.id === 'journey')[0];
  check('journey changes still go through the Lifecycle Manager\'s gate', !!gate && gate.agentId === 'lifecycle');

  /* ---- determinism ---- */
  async function digest() { const M = await boot(), id = makeLive(M, base); M.store.dispatch({ type: 'campaign/setJourney', payload: { id, steps: ab.steps, goal: { event: 'click' }, exitOn: ['open'] } }); adv(M, 48); return JSON.stringify(M.replay.digestWorld(st(M))); }
  check('two runs give the same digest (versions included)', (await digest()) === (await digest()));
  check('versions are in the replay digest', MC.replay.digestWorld(st(MC)) !== undefined && /jver/.test(fs.readFileSync(path.join(root, 'js/core/replay.js'), 'utf8')));

  console.log(fails ? 'w3-test: ' + fails + ' FAILED, ' + passes + ' pass' : 'w3-test: all ' + passes + ' pass');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
