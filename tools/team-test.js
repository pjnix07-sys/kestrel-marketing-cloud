// MC.team tests (Node, loads like tools/lifecycle-test.js). Usage: node tools/team-test.js
// Agents v2 lane A1: the 12 roles, names, duties (register, pending drain, evaluated from the world), authority words, scorecard,
// hand-offs, the weekly brief (logged action, deterministic, once a week), the daily brief and the reversion decision.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => /^js\/(core|agents|ai)\//.test(s) && fs.existsSync(path.join(root, s)));
function load(pre) {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float32Array, Map, Set, Promise, WeakMap };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  if (pre) vm.runInContext(pre, ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
async function boot(pre) { const MC = load(pre); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false }); return MC; }
const st = MC => MC.store.getState();
function adv(MC, n) { let w = st(MC); for (let i = 0; i < n; i++) w = MC.engine.advance(w); return w; }

(async () => {
  const IDS = ['lead', 'planner', 'lifecycle', 'audience', 'copy', 'designer', 'reviewer', 'experiments', 'pacer', 'analyst', 'architect', 'steward'];
  // a duty registered before MC.team loads is drained from MC._pendingDuties
  const MC = await boot("window.MC = { _pendingDuties: [['steward', { id: 'early', label: 'Early duty', check: function () { return { state: 'ok', sentence: 'Registered early.', route: 'settings' }; } }]] };");
  let w = st(MC);
  check('twelve roles in order (P8-D adds architect)', JSON.stringify(MC.team.roles().map(r => r.id)) === JSON.stringify(IDS), MC.team.roles().map(r => r.id).join());
  check('every role has title, job, owns, skills, agents', MC.team.roles().every(r => r.title && r.job && r.owns.length && r.skills.length && r.agents.length));
  check('agent ids map to roles (guard and sendtime are lifecycle skills)', MC.team.roleOf('guard') === 'lifecycle' && MC.team.roleOf('sendtime') === 'lifecycle' && MC.team.roleOf('scout') === 'audience' && MC.team.roleOf('optimizer') === 'experiments' && MC.team.roleOf('nobody') === null);
  check('names are role titles everywhere', MC.team.name('guard') === 'Lifecycle Manager' && MC.team.name('scout') === 'Audience Strategist' && MC.team.name('optimizer') === 'Experiment Lead' && MC.team.name('user') === 'You'
    && MC.catalog.agentName('guard') === 'Lifecycle Manager' && MC.lead.agentName('optimizer') === 'Experiment Lead');
  check('existing agent ids unchanged', ['optimizer', 'sendtime', 'pacer', 'guard', 'analyst', 'copy', 'scout', 'planner'].every(id => w.agents.byId[id]));
  const early = MC.team.duties(w, 'steward').filter(d => d.id === 'early')[0];
  check('pending duties are drained', !!early && early.sentence === 'Registered early.' && early.route.route === 'settings', JSON.stringify(early));
  MC.team.duty('copy', { id: 'x', label: 'X', check: () => ({ state: 'needs you', sentence: 'x', route: 'content' }) });
  MC.team.duty('copy', { id: 'x', label: 'X2', check: () => ({ state: 'watch', sentence: 'y', route: 'content' }) });
  const cd = MC.team.duties(w, 'copy').filter(d => d.id === 'x');
  check('a duty id registers once (re-registering replaces)', cd.length === 1 && cd[0].label === 'X2');
  MC.team.duty('analyst', { id: 'boom', label: 'Boom', check: () => { throw new Error('nope'); } });
  check('a throwing duty becomes a watch sentence, never an error', MC.team.duties(w, 'analyst').some(d => d.id === 'boom' && d.state === 'watch'));
  check('every role evaluates to valid duty states', IDS.every(id => { const ds = MC.team.duties(w, id); return ds.length && ds.every(d => MC.team.STATES.indexOf(d.state) >= 0 && typeof d.sentence === 'string'); }));
  check('authority is plain words and follows the dial', /Asks before/.test(MC.team.authority(w, 'copy')) && /Acts on nothing/.test(MC.team.authority(w, 'analyst')), MC.team.authority(w, 'copy'));
  const r = MC.store.dispatch({ type: 'autonomy/set', payload: { scope: 'workspace', key: 'copy', level: 'tell' } });
  check('authority changes when the dial changes', r.ok && /May publish copy alone/.test(MC.team.authority(st(MC), 'copy')), MC.team.authority(st(MC), 'copy'));
  const sc = MC.team.scorecard(w, 'lifecycle');
  check('scorecard has counts and no invented numbers when nothing measured', typeof sc.accepted === 'number' && (sc.realized === null || typeof sc.realized === 'number') && typeof MC.team.scoreText(sc) === 'string');

  // briefs: Monday 7 am writes one brief per week through the logged catalog action; deterministic across two runs
  const run = async () => { const M = await boot(); const w2 = adv(M, 24 * 16); return { M, w: w2 }; };
  const A = await run(), B = await run();
  const ba = A.M.team.briefs(A.w), bb = B.M.team.briefs(B.w);
  check('weekly briefs are written (one per week)', ba.length >= 1 && new Set(ba.map(b => b.week)).size === ba.length, ba.length);
  check('briefs are deterministic', JSON.stringify(ba) === JSON.stringify(bb));
  check('digest covers the team slice', A.M.replay.digestWorld(A.w).parts.entities !== undefined && /team/.test(fs.readFileSync(path.join(root, 'js/core/replay.js'), 'utf8')));
  check('a brief has plain lines and a decision line', ba[0].lines.length >= 2 && ba[0].lines.every(l => typeof l.text === 'string' && l.text.length > 5) && /waiting on you|need/.test(ba[ba.length - 1].lines.map(l => l.text).join(' ')), JSON.stringify(ba[0] && ba[0].lines));
  const before = A.M.team.briefs(st(A.M)).length;
  const wr = A.M.store.dispatch({ type: 'brief/weekly', payload: A.M.team.buildWeekly(st(A.M)) });
  check('"write now" is a logged action', wr.ok);
  check('brief/weekly rejects an empty payload', A.M.store.dispatch({ type: 'brief/weekly', payload: { week: 1, tick: 1, lines: [] } }).ok === false);

  // daily brief, hand-offs and the reversion decision
  const d = A.M.team.daily(A.w);
  check('daily brief has did/need arrays of linked sentences', Array.isArray(d.did) && Array.isArray(d.need) && d.need.concat(d.did).every(x => x.text && x.route));
  check('hand-offs read from goal logs', Array.isArray(A.M.team.handoffs(A.w, 0)) && A.M.team.handoffs(A.w, 0).every(h => h.reason && h.tick >= 0));
  const W = st(A.M), ag = W.agents.byId.guard, P = W.proposals;
  const fake = [];
  for (let i = 0; i < 4; i++) fake.push({ id: 'p-fake' + i, agentId: 'guard', status: i < 2 ? 'undone' : 'auto', title: 'Rested people', appliedTick: W.meta.tick - 5, autonomy: { level: 'tell', classes: ['send'] }, kind: 'fatigue-suppress', target: null });
  const byId = Object.assign({}, P.byId); fake.forEach(p => { byId[p.id] = p; });
  const W2 = Object.assign({}, W, { proposals: Object.assign({}, P, { byId, order: P.order.concat(fake.map(p => p.id)) }) });
  const rev = A.M.team.reversions(W2, 'lifecycle');
  check('reversion rule: >5% undone proposes lowering autonomy, named by role', rev.length === 1 && rev[0].to === 'suggest' && /Lifecycle Manager/.test(rev[0].text) && rev[0].rate === 0.5, JSON.stringify(rev));
  check('no reversion card when nothing was undone', A.M.team.reversions(A.w, 'copy').length === 0);

  console.log(`team-test: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
