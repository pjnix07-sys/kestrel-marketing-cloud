// P9E: seeded sample (reject queue, destination log), used-by, contracts, retention dry run, discovery, the Architect's standing proposals, hand-off state (Node).
// Usage: node tools/p9e-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => /^js\/(core|agents|ai)\//.test(s) && fs.existsSync(path.join(root, s)));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float32Array, Map, Set, Promise, WeakMap };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
const check = (n, ok, d) => { if (ok) passes++; else { fails++; console.log('FAIL', n, d === undefined ? '' : d); } };
(async () => {
  const MC = load(); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const D = MC.datamodel, st = () => MC.store.getState(), act = (type, payload) => MC.store.dispatch({ type, payload });
  let w = st();
  // M-8 sources
  const src = D.sources(w);
  check('M-8: four sample sources including the JSON feed, each with a key and cursor per stream', src.length === 4 && src.some(s => s.id === 'sample-feed' && s.streams[0].primaryKey === 'sku' && s.streams[0].cursor === 'updated_at'));
  const ds = D.discover(w, 'sample-feed');
  check('M-8: discovery finds typed fields, the key and the cursor', ds.primaryKey === 'sku' && ds.cursor === 'updated_at' && ['money', 'number'].includes(ds.fields.find(f => f.key === 'price').type) && ds.fields.find(f => f.key === 'updated_at').type === 'datetime', ds.text);
  check('M-8: a source has a run history without opening anything', src.every(s => D.runs(w, s.id).length >= 1));
  // M-9 reject queue
  const rq = D.rejectQueue(w);
  check('M-9: three held rows each name the rule they broke; sync health is a separate list', rq.open.length === 3 && rq.open.every(q => q.reasons.length && q.rule) && rq.health.length === 2 && rq.health.every(h => !rq.open.some(q => q.id === h.id)));
  const before = D.slice(w).records.orders ? D.slice(w).records.orders.length : 0;
  let r = act('quality/replay', { id: 'q-s1', row: { order_id: '#10518', person: '', total: '58.00', placed_at: '2026-11-27' } });
  check('M-9: replaying a row that still breaks the rule keeps it open with the reason', r.ok && D.slice(st()).quarantine.byId['q-s1'].state === 'open' && /person is missing/.test(D.slice(st()).quarantine.byId['q-s1'].reasons[0]));
  r = act('quality/replay', { id: 'q-s1', row: { order_id: '#10518', person: 'c-1', total: '58.00', placed_at: '2026-11-27' } });
  check('M-9: the fixed row replays into exactly one record', r.ok && D.slice(st()).quarantine.byId['q-s1'].state === 'replayed' && D.slice(st()).records.orders.length === before + 1);
  check('M-9: a closed row does not replay twice', !act('quality/replay', { id: 'q-s1', row: {} }).ok);
  const cv = D.contractView(st(), 'sample-store');
  check('M-9: a contract is proposed from the rows on open and is not enforced until accepted', cv.state === 'proposed' && cv.ruleCount >= 3 && !D.slice(st()).contracts['sample-store']);
  act('contract/set', { source: 'sample-store', enforcement: 'quarantine', rules: cv.rules });
  check('M-9: accepting makes it enforced', D.contractView(st(), 'sample-store').state === 'enforced');
  // M-10 used by
  w = st();
  const ub = ref => D.usedByText(D.usedBy(w, ref));
  check('M-10: Email and Age are not "Nothing yet"; Email is read by forms and the consent gate; a form that maps a field counts', ub('people.email') !== 'Nothing yet' && /form/.test(ub('people.email')) && /consent/.test(ub('people.email')) && ub('people.age') !== 'Nothing yet', ub('people.email') + ' / ' + ub('people.age'));
  check('M-10: the impact text names the consent check and the messages', /consent check/.test(D.impact(w, 'people.email').text) && /messages/.test(D.impact(w, 'people.email').text), D.impact(w, 'people.email').text);
  check('M-10: a destination that sends a field counts', D.usedBy(w, 'people.state').destinations.length === 1);
  // M-11 retention
  const rt = D.retention(w), rt7 = D.retention(w, { eventsDays: 7, errorsDays: 7 });
  check('M-11: five kinds with held counts; a limit gives a dry run, no limit deletes nothing', rt.length === 5 && rt.every(x => x.wouldRemove === null) && rt7.find(x => x.key === 'eventsDays').wouldRemove > 0 && rt7.find(x => x.key === 'eventsDays').wouldRemove < rt7.find(x => x.key === 'eventsDays').held);
  // D1-D3
  const dd = D.slice(w).destinations, rj = D.destinationRejects(w);
  check('D1/D3: a seeded webhook destination with two runs and one rejected row with the destination\'s message', dd.order.length === 1 && dd.runs.length === 2 && rj.length === 1 && /422/.test(rj[0].error));
  check('D3: a row that still fails stays open; a fixed row is sent', (() => { act('destination/retry-reject', { id: 'dj-1', row: { id: 'c-2041', state: 'Oregon' } }); const still = D.destinationRejects(st())[0].state === 'open'; act('destination/retry-reject', { id: 'dj-1', row: { id: 'c-2041', state: 'OR' } }); return still && D.destinationRejects(st())[0].state === 'sent'; })());
  check('D3: a sent row cannot be retried again', !act('destination/retry-reject', { id: 'dj-1', row: { state: 'OR' } }).ok);
  // G-7 proposals
  MC.engine.step(48);
  const P = st().proposals, kinds = Object.keys(P.byId).map(k => P.byId[k]).filter(p => p.agentId === 'architect').map(p => p.kind);
  check('G-7: contracts, retention and drift each arrive as a proposal with a diff', ['set-contract', 'set-retention', 'resolve-drift'].every(k => kinds.indexOf(k) >= 0), kinds.join());
  const pr = Object.keys(P.byId).map(k => P.byId[k]).filter(p => p.kind === 'set-retention')[0];
  check('G-7: the retention proposal changes nothing until approved and cites the dry run', pr && pr.status === 'pending' && !((st().admin || {}).retention && Object.keys(st().admin.retention).length) && pr.evidence.some(e => /would delete/.test(e.value)));
  // AGT-4
  const TM = MC.team;
  check('AGT-4: a hand-off with no settled object is open and says who it waits for', TM.handoffState(st(), { tick: st().meta.tick - 48, to: 'designer' }).state === 'open' && /waiting for Designer/.test(TM.handoffState(st(), { tick: st().meta.tick - 48, to: 'designer' }).text));
  // G-10: the same Reviewer hand-off repeated is escalated once, then counted, not repeated
  { const G = MC.gates, w0 = st(), t0 = w0.meta.tick, feedN = (w0.feed || []).length, n0 = G.handoffs(w0, -9999).length;
    for (let i = 0; i < 5; i++) MC.catalog.apply(w0, { type: 'gate/handoff', payload: { from: 'reviewer', to: 'designer', reason: 'Copy promises a free gift but the offer is no offer', objectKind: 'proposal', objectId: 'pp-' + i } }, { origin: 'agent:reviewer', tick: t0 + i });
    const hs = G.handoffs(w0, -9999).slice(n0);
    check('G-10: five identical hand-offs leave three entries, the third escalated to a person', hs.length === 3 && hs[2].escalated && hs[2].attempt === 5 && hs[0].attempt === 1, JSON.stringify(hs.map(h => h.attempt)));
    check('G-10: the author asks once, in the feed', (w0.feed || []).length - feedN === 1 && /needs your call/.test(w0.feed[0].text || (w0.feed[w0.feed.length - 1] || {}).text || ''));
    check('G-10: the board says it is waiting on you', /waiting on you/.test(MC.team.handoffState(w0, MC.team.handoffs(w0, -9999).filter(h => h.escalated)[0]).text)); }
  // determinism
  const d1 = MC.util.digest(D.slice(st()));
  check('determinism: the seeded state digests the same twice', d1 === MC.util.digest(D.slice(st())));
  console.log(`p9e-test: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();
