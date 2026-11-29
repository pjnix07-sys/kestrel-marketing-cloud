// P7B-W1 tests (Node, loads like tools/team-test.js). Usage: node tools/w1-test.js
// Home you can arrange (layout, pins, role defaults, digest, visits) and Goals with depth (templates, sub-goals, milestones,
// dependencies, tests, plan editing with the Lead's re-check, history, post-mortem). Everything is a logged action; replay matches.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => /^js\/(core|agents|ai)\//.test(s) && fs.existsSync(path.join(root, s)));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float32Array, Map, Set, Promise, WeakMap };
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
const D = (MC, type, payload) => MC.store.dispatch({ type, payload });

(async () => {
  const MC = await boot();
  let w = st(MC);
  const live = MC.missions.list(w).filter(m => m.status !== 'done' && m.status !== 'stopped');
  check('there are live goals to work with', live.length >= 1, live.length);
  const m0 = live[0];

  /* ---- Home layout ---- */
  const L0 = MC.home.layout(w);
  check('default layout is the CMO layout with every section once', L0.role === 'cmo' && L0.order.length === MC.home.SECTIONS.length && new Set(L0.order).size === L0.order.length);
  check('four role layouts differ', new Set(MC.home.ROLES.map(r => r.order.join())).size === 4 && MC.home.ROLES.length === 4);
  let r = D(MC, 'home/layout', { role: 'lifecycle' });
  check('choosing a role layout applies its order and hidden sections', r.ok && MC.home.layout(st(MC)).role === 'lifecycle' && MC.home.layout(st(MC)).hidden.indexOf('revenue') >= 0, JSON.stringify(r));
  const mv = MC.home.move(st(MC), 'goals', 'up');
  r = D(MC, 'home/layout', { order: mv });
  check('moving a section up changes the order (keyboard path)', r.ok && MC.home.layout(st(MC)).order.indexOf('goals') === mv.indexOf('goals') && mv.indexOf('goals') < MC.home.roleDef('lifecycle').order.indexOf('goals'));
  check('an unknown section is refused', D(MC, 'home/layout', { order: ['nope'] }).ok === false);
  r = D(MC, 'home/layout', { hidden: ['activity', 'team'] });
  check('hide sections', r.ok && MC.home.visible(st(MC)).indexOf('activity') < 0 && MC.home.visible(st(MC)).indexOf('team') < 0);
  check('the edge has no move', MC.home.move(st(MC), MC.home.visible(st(MC))[0], 'up') === null);
  r = D(MC, 'home/layout', { reset: true });
  check('reset returns to the role default', r.ok && !MC.home.layout(st(MC)).custom);
  w = st(MC);

  /* ---- pins ---- */
  r = D(MC, 'home/pin', { kind: 'goal', id: m0.id });
  check('pin a goal', r.ok && MC.home.pins(st(MC)).length === 1 && MC.home.pins(st(MC))[0].route === 'missions/' + m0.id, JSON.stringify(r));
  check('pinning twice is refused', D(MC, 'home/pin', { kind: 'goal', id: m0.id }).ok === false);
  const prop = Object.values(st(MC).proposals.byId).find(p => p.status === 'pending');
  if (prop) check('pin an approval', D(MC, 'home/pin', { kind: 'approval', id: prop.id }).ok);
  const prog = Object.values(st(MC).campaigns.byId).find(c => c.program);
  if (prog) check('pin a program', D(MC, 'home/pin', { kind: 'program', id: prog.id }).ok && MC.home.pins(st(MC)).some(p => p.kind === 'program'));
  const rep = MC.reports && MC.reports.reports(st(MC))[0];
  if (rep) check('pin a report', D(MC, 'home/pin', { kind: 'report', id: rep.id }).ok);
  check('pinning something that does not exist is refused', D(MC, 'home/pin', { kind: 'goal', id: 'm-zzz' }).ok === false);
  check('pinnable list excludes what is pinned', !MC.home.pinnable(st(MC)).some(x => x.kind === 'goal' && x.id === m0.id));
  r = D(MC, 'home/pin', { kind: 'goal', id: m0.id, on: false });
  check('unpin', r.ok && !MC.home.isPinned(st(MC), 'goal', m0.id));

  /* ---- digest and visits ---- */
  w = st(MC);
  let d = MC.home.digest(w);
  check('digest has plain sentences', d.lines.length >= 1 && d.lines.every(l => typeof l.text === 'string' && l.text.length > 10), JSON.stringify(d.lines));
  const t0 = st(MC).meta.tick;
  D(MC, 'home/visit', {});
  check('first visit sets the baseline to the last day', MC.home.visit(st(MC)).baseline === Math.max(0, t0 - 24));
  adv(MC, 30);
  D(MC, 'home/visit', {});
  check('a visit hours later moves the baseline to the previous visit', MC.home.visit(st(MC)).baseline === t0, JSON.stringify(MC.home.visit(st(MC))));
  d = MC.home.digest(st(MC));
  check('digest counts from the previous visit', d.since === t0);
  D(MC, 'home/visit', { markRead: true });
  d = MC.home.digest(st(MC));
  check('marking read empties the digest', d.empty === true && /Nothing has changed/.test(d.lines[0].text), JSON.stringify(d.lines));
  check('the digest is pure (same world, same text)', JSON.stringify(MC.home.digest(st(MC))) === JSON.stringify(MC.home.digest(st(MC))));
  check('Lead has a digest duty', MC.team.duties(st(MC), 'lead').some(x => x.id === 'digest' && /changed|Nothing|milestone/.test(x.sentence)), JSON.stringify(MC.team.duties(st(MC), 'lead')));
  w = st(MC);
  const route = MC.ask.route(w, 'what changed since I was last here?', {});
  check('Lead answers "what changed since I was last here"', route.best && route.best.roleId === 'lead' && route.best.skill.id === 'catch-up', JSON.stringify(route.best && route.best.skill.id));
  check('the skill is a pure answer', route.best.skill.run(w, { text: 'x' }).kind === 'answer');

  /* ---- goal templates ---- */
  const tp = MC.missions.goalTemplates(st(MC));
  check('five templates', tp.length === 5);
  tp.forEach(t => { const b = MC.missions.briefBack(t.sentence, {}); check('template "' + t.id + '" reads as its own type', b.template === t.id, t.sentence + ' -> ' + b.template); });
  tp.forEach(t => { const b = MC.missions.briefBack(t.sentence, {}); check('template "' + t.id + '" can start without questions', b.canStart === true, JSON.stringify((b.questions || []).map(q => q.text || q))); });

  /* ---- plan editing ---- */
  w = st(MC);
  const gp = MC.missions.createSync('Win back 300 lapsed customers by Dec 20', w);
  check('create a goal to edit', gp.ok, JSON.stringify(gp));
  const gid = gp.id;
  let g = st(MC).missions.byId[gid];
  const q = g.plan.filter(s => s.status === 'queued' || s.status === 'blocked');
  const copyStep = g.plan.find(s => s.kind === 'copy');
  check('plan has steps to edit', g.plan.length >= 5 && copyStep, g.plan.map(s => s.kind).join());
  let pr = MC.missions.previewPlanEdit(st(MC), gid, { op: 'reassign', stepId: copyStep.id, agentId: 'designer' });
  check('preview says what the Lead would note', pr.ok && /Designer/.test(pr.text) && pr.diff.length === 1, JSON.stringify(pr));
  const logLen = st(MC).log.length;
  r = MC.missions.planEdit(gid, { op: 'reassign', stepId: copyStep.id, agentId: 'designer' });
  g = st(MC).missions.byId[gid];
  check('reassign changes the owner and the Lead re-checks', r.ok && g.plan.find(s => s.id === copyStep.id).agentId === 'designer' && g.log[g.log.length - 1].kind === 'replan' && g.log[g.log.length - 1].diff.length === 1 && /Re-checked the plan/.test(g.log[g.log.length - 1].text), JSON.stringify(r) + (g.log[g.log.length - 1] || {}).text);
  check('the edit is logged', st(MC).log.length === logLen + 1);
  check('reassign to a stranger is refused', MC.missions.planEdit(gid, { op: 'reassign', stepId: copyStep.id, agentId: 'nobody' }).ok === false);
  r = MC.missions.planEdit(gid, { op: 'add', kind: 'guard', title: 'Rest fatigued people first' });
  g = st(MC).missions.byId[gid];
  check('add a step', r.ok && g.plan.some(s => s.title === 'Rest fatigued people first') && g.history.some(h => h.kind === 'plan'), JSON.stringify(r));
  const added = g.plan.find(s => s.title === 'Rest fatigued people first');
  check('the monitor waits for the added step', g.plan.find(s => s.kind === 'monitor').needs.indexOf(added.id) >= 0);
  const idx = g.plan.findIndex(s => s.id === added.id);
  r = MC.missions.planEdit(gid, { op: 'move', stepId: added.id, dir: 'up' });
  check('move or refuse in order (needs must come first)', r.ok === false || st(MC).missions.byId[gid].plan.findIndex(s => s.id === added.id) === idx - 1, JSON.stringify(r));
  check('moving the goal step is refused', MC.missions.planEdit(gid, { op: 'move', stepId: g.plan[1].id, dir: 'up' }).ok === false);
  r = MC.missions.planEdit(gid, { op: 'remove', stepId: added.id });
  g = st(MC).missions.byId[gid];
  check('remove a step and rewire', r.ok && !g.plan.some(s => s.id === added.id) && g.plan.every(s => s.needs.indexOf(added.id) < 0));
  check('the goal step cannot be removed', MC.missions.planEdit(gid, { op: 'remove', stepId: g.plan[0].id }).ok === false);
  check('a plan without a campaign is refused', MC.missions.planEdit(gid, { op: 'remove', stepId: g.plan.find(s => s.kind === 'campaign').id }).ok === false);

  /* ---- milestones, links, tests ---- */
  const today = MC.time.dayOf(st(MC).meta.tick);
  r = D(MC, 'mission/milestone', { id: gid, op: 'add', title: 'Audience found', due: today + 2, stepId: g.plan.find(s => s.kind === 'audience').id });
  check('add milestone', r.ok && st(MC).missions.byId[gid].milestones.length === 1, JSON.stringify(r));
  check('milestone without a name is refused', D(MC, 'mission/milestone', { id: gid, op: 'add', title: ' ' }).ok === false);
  r = D(MC, 'mission/milestone', { id: gid, op: 'add', title: 'Late one', due: today - 3 });
  const ms = st(MC).missions.byId[gid].milestones;
  check('milestone states: open and late', MC.missions.milestoneState(st(MC), st(MC).missions.byId[gid], ms[0]) === 'open' && MC.missions.milestoneState(st(MC), st(MC).missions.byId[gid], ms[1]) === 'late');
  D(MC, 'mission/milestone', { id: gid, op: 'done', milestoneId: ms[1].id });
  check('mark milestone done', MC.missions.milestoneState(st(MC), st(MC).missions.byId[gid], st(MC).missions.byId[gid].milestones[1]) === 'done');
  check('sub-goal', D(MC, 'mission/link', { id: gid, op: 'parent', parentId: m0.id }).ok && MC.missions.children(st(MC), m0.id).some(x => x.id === gid));
  check('a goal cannot be its own parent', D(MC, 'mission/link', { id: m0.id, op: 'parent', parentId: gid }).ok === false);
  check('dependency', D(MC, 'mission/link', { id: gid, op: 'depends', otherId: m0.id }).ok && MC.missions.blockedBy(st(MC), st(MC).missions.byId[gid]).length === 1);
  check('a dependency loop is refused', D(MC, 'mission/link', { id: m0.id, op: 'depends', otherId: gid }).ok === false);
  let pulses = 0; while (MC.engine.pulse() && pulses < 40) pulses++;
  g = st(MC).missions.byId[gid];
  check('a goal waiting on another does not start any step', g.plan.every(s => s.status === 'queued' || s.status === 'blocked') && pulses === 0, g.plan.map(s => s.status).join() + ' pulses ' + pulses);
  const heldStarted = g.plan.some(s => s.status === 'working');
  check('no step is left working while held', !heldStarted);
  D(MC, 'mission/link', { id: gid, op: 'undepend', otherId: m0.id });
  check('removing the dependency frees it', MC.missions.blockedBy(st(MC), st(MC).missions.byId[gid]).length === 0 && MC.missions.hasWork(st(MC)));
  pulses = 0; while (MC.engine.pulse() && pulses < 60) pulses++;
  check('then the work runs', pulses > 0 && st(MC).missions.byId[gid].plan.some(s => s.status === 'done'), pulses);
  const offer = MC.missions.testOffer(st(MC), st(MC).missions.byId[gid], 'variants'), hold = MC.missions.testOffer(st(MC), st(MC).missions.byId[gid], 'holdout');
  check('the Experiment Lead answers with a sized test or says why not', (offer.ok && offer.sentence.length > 20) || /need|campaign|version/.test(offer.error || ''), JSON.stringify(offer).slice(0, 200));
  check('a holdout needs a campaign that is not a draft', hold.ok || /holdout|campaign/i.test(hold.error), JSON.stringify(hold).slice(0, 200));
  const ex = MC.experiments.list(st(MC))[0];
  if (ex) { check('link an existing test', D(MC, 'mission/test', { id: gid, op: 'add', experimentId: ex.id }).ok && MC.missions.testsOf(st(MC), st(MC).missions.byId[gid]).length === 1); }
  else { const o = MC.missions.testOffer(st(MC), m0, 'variants'); if (o.ok) { const cr = D(MC, 'experiment/create', o.payload); check('create then link a goal test', cr.ok && D(MC, 'mission/test', { id: m0.id, op: 'add', experimentId: cr.created[0] }).ok); } }

  /* ---- history and post-mortem ---- */
  const h = MC.missions.history(st(MC), st(MC).missions.byId[gid]);
  check('history lists edits newest first', h.length >= 5 && h.every((x, i) => i === 0 || h[i - 1].tick >= x.tick) && h.some(x => x.kind === 'plan') && h.some(x => x.kind === 'milestone') && h.some(x => x.kind === 'link'));
  check('no post-mortem while running', !st(MC).missions.byId[gid].postmortem);
  check('post-mortem is refused for a running goal', D(MC, 'mission/postmortem', { id: gid, lines: [{ text: 'x y z abc' }] }).ok === false);
  D(MC, 'mission/setStatus', { id: gid, status: 'stopped' });
  adv(MC, 2);
  const pm = st(MC).missions.byId[gid].postmortem;
  check('the Lead writes a post-mortem when a goal ends', pm && pm.by === 'lead' && pm.lines.length >= 2 && /stopped/i.test(pm.lines[0].text), JSON.stringify(pm));
  check('post-mortem is written once', adv(MC, 30) && st(MC).missions.byId[gid].postmortem.tick === pm.tick);
  check('edits to a finished goal are refused', MC.missions.planEdit(gid, { op: 'add', kind: 'guard' }).ok === false);
  const pr2 = MC.ask.route(st(MC), 'post-mortem of the last goal', {});
  check('Lead answers post-mortem questions', pr2.best && pr2.best.skill.id === 'goal-postmortem');

  /* ---- determinism ---- */
  adv(MC, 24 * 3);
  const rv = await MC.replay.verify({});
  check('replay from the log matches', rv.match === true, JSON.stringify(rv.firstDivergence || rv.replayError || {}));
  const A = await boot(), B = await boot();
  [A, B].forEach(M => { adv(M, 24 * 12); });
  check('two boots end with the same post-mortems', JSON.stringify(A.missions.list(st(A)).map(m => m.postmortem || null)) === JSON.stringify(B.missions.list(st(B)).map(m => m.postmortem || null)));
  check('digest covers the home slice', /home: w.home/.test(fs.readFileSync(path.join(root, 'js/core/replay.js'), 'utf8')));
  console.log(`${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
