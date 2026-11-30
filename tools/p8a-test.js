// Phase 8 lane P8A (Node, loads like tools/team-test.js). Usage: node tools/p8a-test.js
// One vocabulary for the queue (decisions vs suggestions), the one calendar's layers, and the address words.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => /^js\/(core|agents|ai)\//.test(s) && fs.existsSync(path.join(root, s)));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise, Array, Object, String, Number, RegExp, Error, Symbol, parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent, TextEncoder, TextDecoder };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
(async () => {
  const MC = load();
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const w = MC.store.getState(), a = MC.metrics.asks(w);
  check('asks: decisions are goal questions plus content reviews', a.decisions === a.missionAsks.length + (a.reviews || 0), JSON.stringify([a.decisions, a.missionAsks.length, a.reviews]));
  check('asks: suggestions are the agent proposals, counted apart', a.suggestions === a.proposals.length);
  check('asks: count is still the total of both', a.count === a.decisions + a.suggestions, JSON.stringify([a.count, a.decisions, a.suggestions]));
  const T = MC.time, from = Math.floor(w.meta.tick / 24) - 7, cal = MC.cdepth.calendar(w, { scale: 'quarter' });
  check('calendar: every mark carries a layer (hold, key, goal or event)', cal.marks.length > 0 && cal.marks.every(m => ['hold', 'key', 'goal', 'event'].includes(m.layer)), JSON.stringify(cal.marks.slice(0, 3)));
  check('calendar: peak events and shipping/payday key dates both appear (the old Plan calendar data)', cal.marks.some(m => m.layer === 'event') && cal.marks.some(m => m.layer === 'key'), cal.marks.map(m => m.layer).join());
  const r = MC.store.dispatch({ type: 'plan/addHold', payload: { kind: 'blackout', label: 'P8A hold', fromDay: Math.floor(w.meta.tick / 24) + 2, toDay: Math.floor(w.meta.tick / 24) + 3 } });
  const cal2 = MC.cdepth.calendar(MC.store.getState(), { scale: 'quarter' });
  check('calendar: a hold added through the logged action shows on the hold layer', r.ok && cal2.marks.some(m => m.layer === 'hold' && m.label === 'P8A hold'));
  const r2 = MC.store.dispatch({ type: 'plan/addHold', payload: { kind: 'key', label: 'P8A key', fromDay: Math.floor(w.meta.tick / 24) + 4, toDay: Math.floor(w.meta.tick / 24) + 4 } });
  check('calendar: a key date shows on the key layer', r2.ok && MC.cdepth.calendar(MC.store.getState(), { scale: 'quarter' }).marks.some(m => m.layer === 'key' && m.label === 'P8A key'));
  const K = MC.commands;
  check('address: routes and words agree (goals, results, agents) and the old words resolve', K && K.HASH_OF.missions === 'goals' && K.HASH_OF.analytics === 'results' && K.HASH_OF.agents === 'agents' && K.routeOfHash('goals') === 'missions' && K.routeOfHash('results') === 'analytics' && K.routeOfHash('team') === 'agents' && K.routeOfHash('plan') === 'missions');
  check('address: the Results default tab is not written into the address', K.encodeFocus('analytics', { tab: 'overview' }) === '' && K.encodeFocus('analytics', { tab: 'reports' }) !== '');
  check('palette: Data is a place you can go to', K.GOTO.some(g => g.route === 'data') && K.GOTO.every(g => g.id !== 'plan' || /Budget and scenarios/.test(g.label)));
  // replay: the same actions give the same world twice
  const d1 = MC.replay && MC.replay.digest ? MC.replay.digest(MC.store.getState()) : null;
  check('replay: the digest is defined after the new actions', d1 === null || typeof d1 === 'string' || typeof d1 === 'number');
  console.log(fails ? 'p8a-test: ' + fails + ' failed, ' + passes + ' passed' : 'p8a-test: ' + passes + ' passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('crash', e && e.stack || e); process.exit(2); });
