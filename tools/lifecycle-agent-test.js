// Lifecycle Manager and Data & Deliverability Steward tests (Node, loads like tools/lifecycle-test.js). Usage: node tools/lifecycle-agent-test.js
// Agents v2 lane A2: observe/decide are deterministic, proposals are drafts or reviewed changes, duties and skills answer from the world,
// and the email throttle proposal now comes from the Steward (the Fatigue Guard no longer makes it).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => /^js\/(core|agents|ai)\//.test(s));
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
function runOf(MC, id) { const w = st(MC); return MC.runtime.def(id).decide(MC.runtime.def(id).observe(MC.runtime.observeView(w), { tick: w.meta.tick, params: {} }), { world: MC.runtime.observeView(w), tick: w.meta.tick, params: {} }); }

(async () => {
  const MC = await boot();
  check('both agents registered with the role names', MC.runtime.def('lifecycle').name === 'Lifecycle Manager' && MC.runtime.def('steward').name === 'Data & Deliverability Steward');
  check('existing agent ids kept', ['lead', 'planner', 'scout', 'copy', 'guard', 'sendtime', 'pacer', 'optimizer', 'analyst'].every(id => id === 'lead' || MC.runtime.def(id)));
  const pend = (MC._pendingDuties || []), has = (role, id) => MC.team && MC.team.duties ? MC.team.duties(st(MC), role).some(d => d.id === id) : pend.some(d => d.roleId === role && d.def.id === id);
  check('duties registered (directly or pending)', ['coverage', 'health', 'collisions', 'guard'].every(i => has('lifecycle', i)) && ['freshness', 'duplicates', 'consent', 'rates', 'warmup'].every(i => has('steward', i)));
  const skills = (MC._pendingSkills || []);
  check('skills registered (directly or pending)', (MC.ask && MC.ask.skill) || (skills.some(s => s.roleId === 'lifecycle') && skills.some(s => s.roleId === 'steward')));
  if (!MC.team) console.log('note: MC.team not loaded; duties checked from the pending list');

  adv(MC, 60);
  // determinism of observe and decide
  const a = JSON.stringify(runOf(MC, 'lifecycle')), b = JSON.stringify(runOf(MC, 'lifecycle'));
  check('lifecycle decide is deterministic', a === b && a.length > 20);
  const L = runOf(MC, 'lifecycle');
  check('lifecycle proposals are all reviewed', L.proposals.every(p => p.mustQueue));
  check('missing program arrives as a draft program (campaign/create, no live status)', L.proposals.filter(p => p.kind === 'campaign-draft').every(p => p.actions[0].type === 'campaign/create' && !p.actions[0].payload.campaign.status));
  const s1 = JSON.stringify(MC.lifecycleFacts(st(MC))), s2 = JSON.stringify(MC.lifecycleFacts(st(MC)));
  check('lifecycle facts are deterministic', s1 === s2);

  // a draft proposal applies through the catalog by the agent and lands as a draft program
  const gap = L.proposals.filter(p => p.kind === 'campaign-draft')[0];
  if (gap) {
    const before = st(MC).campaigns.order.length;
    const r = MC.store.dispatch({ type: 'campaign/create', payload: gap.actions[0].payload, by: 'agent:lifecycle' });
    check('the Lifecycle Manager may create a draft program', r.ok && st(MC).campaigns.order.length === before + 1 && r.created.some(id => st(MC).campaigns.byId[id] && st(MC).campaigns.byId[id].status === 'draft'), r.error);
  }
  // a priority change is allowed for the agent and refused for another agent
  const pri = L.proposals.filter(p => p.kind === 'program-priority')[0];
  if (pri) {
    const by = MC.catalog.get('campaign/setProgram').by;
    check('only the Lifecycle Manager (not other agents) may edit a program', by.indexOf('agent:lifecycle') >= 0 && by.indexOf('agent:*') < 0 && by.indexOf('agent:copy') < 0);
    const r = MC.store.dispatch({ type: 'campaign/setProgram', payload: pri.actions[0].payload });
    check('the priority change applies', r.ok, r.error);
  }

  // duty functions return the contract shape
  const dutiesOf = role => MC.team && MC.team.duties ? MC.team.duties(st(MC), role) : (MC._pendingDuties || []).filter(d => d.roleId === role).map(d => Object.assign({ id: d.def.id }, d.def.check(st(MC))));
  ['lifecycle', 'steward'].forEach(role => dutiesOf(role).forEach(o => check('duty ' + role + '/' + o.id + ' shape', ['ok', 'watch', 'needs you', 'not set up'].indexOf(o.state) >= 0 && o.sentence.length > 5 && o.route && (typeof o.route === 'string' || typeof o.route.route === 'string'), JSON.stringify(o))));
  check('lifecycle duties are mine, not placeholders', dutiesOf('lifecycle').map(d => d.id).join() === 'coverage,health,collisions,guard,canvas,form-followup,quiet-regions,hook-errors' /* P7B-W3: journey changes and tests; P8-C: form follow-up; P8-F: quiet hours by state, webhook failures */ && dutiesOf('steward').length >= 6 /* P7B-W6: identities (and other lanes' duties) */, dutiesOf('lifecycle').map(d => d.id).join() + ' | steward ' + dutiesOf('steward').map(d => d.id).join());

  // Steward: no signals, no proposal; complaints over the target, a throttle request from the Steward only
  check('steward proposes nothing without signals', runOf(MC, 'steward').proposals.length === 0);
  let r = MC.store.dispatch({ type: 'deliverability/signals', payload: { spamRate: 0.002, source: 'manual' } });
  check('signals saved', r.ok, r.error);
  adv(MC, 30);
  const S = runOf(MC, 'steward');
  check('steward drafts the throttle for complaints over target', S.proposals.length === 1 && S.proposals[0].kind === 'throttle-email' && S.proposals[0].mustQueue && S.proposals[0].actions[0].type === 'deliverability/throttle', JSON.stringify(S.proposals.map(p => p.title)));
  check('steward decide is deterministic', JSON.stringify(runOf(MC, 'steward')) === JSON.stringify(runOf(MC, 'steward')));
  check('the Fatigue Guard no longer proposes the throttle', !runOf(MC, 'guard').proposals.some(p => p.kind === 'throttle-email'));
  const rate = dutiesOf('steward').filter(d => d.id === 'rates')[0];
  check('rates duty says watch above the 0.1% target', rate.state === 'watch' && /0\.2%/.test(rate.sentence), JSON.stringify(rate));
  MC.store.dispatch({ type: 'deliverability/signals', payload: { spamRate: 0.0002, bounceRate: 0.05, source: 'manual' } });
  adv(MC, 30);
  check('bounces over the limit also draft a cap', runOf(MC, 'steward').proposals.some(p => /bounces/.test(p.title)));

  // skills answer from the world
  const sk = (role, id) => MC.ask && MC.ask.skills ? (MC.ask.skills(role) || []).filter(s => s.id === id)[0] : ((MC._pendingSkills || []).filter(s => s.roleId === role && s.skill.id === id)[0] || {}).skill;
  const fresh = sk('steward', 'data-fresh'), why = sk('lifecycle', 'why-not-welcome'), build = sk('lifecycle', 'build-flow'), bnc = sk('steward', 'bounces-up');
  if (fresh) {
    check('skill match scores', fresh.match('is our data fresh?') > 0.5 && why.match('why didn’t Maya get the welcome email?') > 0.5 && build.match('build an abandoned-cart flow') > 0.5 && bnc.match('why are bounces up?') > 0.5 && build.match('hello') === 0);
    const f = fresh.run(st(MC), { text: 'is our data fresh?' });
    check('data-fresh answers with evidence', f.kind === 'answer' && f.text.length > 20 && f.evidence.length > 0);
    const bn = bnc.run(st(MC), { text: 'why are bounces up?' });
    check('bounces-up answers with the numbers', bn.kind === 'answer' && /5%/.test(bn.text), bn.text);
    const bf = build.run(st(MC), { text: 'build an abandoned-cart flow' });
    check('build-flow returns a draft with an apply action (or says one exists)', (bf.kind === 'draft' && bf.apply.type === 'campaign/create') || bf.kind === 'answer', bf.kind);
    const w = st(MC), i = 7;
    const wy = why.run(w, { text: 'why didn’t this person get the welcome email?', personIdx: i });
    check('why-not answers from eligibility and the ledger', wy.kind === 'answer' && wy.text.length > 30, wy.text);
    check('why-not asks which customer when none is named', why.run(w, { text: 'why didn’t she get the welcome?' }).kind === 'question');
  }
  console.log(passes + ' passed, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('CRASH', e.stack); process.exit(2); });
