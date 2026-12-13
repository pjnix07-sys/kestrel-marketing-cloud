// Round 8 lane J tests (Node): program health wording, goal share sentence, "Not proven yet" explanation, balanced parentheses in cut text.
// Usage: node tools/r8j-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise, WeakMap };
ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
let fails = 0, n = 0;
const check = (name, ok, d) => { n++; if (!ok) { fails++; console.log('FAIL', name, d === undefined ? '' : d); } };
(async () => {
  const MC = ctx.MC, M = MC.metrics, U = MC.util;
  /* ---- wording ---- */
  check('began this month: first month running', M.programCompare(5, null, true) === 'first month running');
  check('began before this month, nothing last month: none last month', M.programCompare(5, 0, false) === 'none last month');
  check('began before this month, a couple last month: only N', M.programCompare(5, 2, false) === 'only 2 last month');
  check('never says first month for an older program', !/first month/.test(M.programCompare(5, 0, false) + M.programCompare(5, 1, false) + M.programCompare(5, null, false)));
  check('up / down / same', M.programCompare(20, 10, false) === 'up on last month' && M.programCompare(5, 10, false) === 'down on last month' && M.programCompare(10, 10, false) === 'about the same as last month');
  /* ---- on the seeded world ---- */
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const w = MC.store.getState();
  const progs = w.campaigns.order.map(id => w.campaigns.byId[id]).filter(c => c.program);
  check('world has programs', progs.length > 0);
  const mo = MC.time.monthOf(Math.floor(w.meta.tick / 24));
  progs.forEach(c => {
    const ph = M.programHealth(w, c);
    if (!ph) { check('health for ' + c.id + ' absent only with a real target', !!(c.goal && c.goal.userSet)); return; }
    const startedBefore = Math.floor(c.startTick / 24) < mo.fromDay;
    check('program ' + c.id + ' text is a sentence with no dangling bracket', /this month/.test(ph.text) && !/[(]$/.test(ph.text), ph.text);
    if (startedBefore) check('program ' + c.id + ' started before this month never reads first month', !/first month/.test(ph.text), ph.text);
  });
  /* ---- goal share sentence ---- */
  const gs = M.goalShare(w, 'c-lhw');
  check('share states a number of the goal, never a trailing bracket', gs && /^(\d[\d,]* of the goal’s 400|None of the goal’s 400 yet)/.test(gs.text) && !/\($/.test(gs.text) && !/share of/.test(gs.text), gs && gs.text);
  /* ---- Not proven yet explains what is missing ---- */
  const f = MC.explain.figure(w, { k: 'rev', part: 'added' });
  check('added figure exists and names days of data and the held-out group', f && /days?/.test(f.text) && /held-out/.test(f.text + f.steps.join(' ')), f && f.text);
  if (f && /Not proven yet/.test(f.name)) check('not proven says what is missing', /More days|more days/.test(f.text) && /held-out/.test(f.text), f.text);
  /* ---- cut text keeps brackets whole ---- */
  const cut = U.clip('This campaign covers a share of the goal (the goal counts every campaign that works toward it) and more text', 50);
  check('clip never ends inside an open bracket', (cut.match(/\(/g) || []).length === (cut.match(/\)/g) || []).length && !/\(…?$/.test(cut), cut);
  check('firstSentence keeps a full stop inside brackets', U.firstSentence('Share of the goal (see Plan. it counts all). Next sentence.') === 'Share of the goal (see Plan. it counts all).');
  check('balanceParens leaves balanced text alone', U.balanceParens('a (b) c…') === 'a (b) c…');
  console.log(fails ? fails + ' of ' + n + ' FAILED' : 'r8j: all ' + n + ' passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
