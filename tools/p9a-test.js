// Phase 9 lane P9A (Node). Usage: node tools/p9a-test.js
// One create picker (types, sentence parsing, palette verbs), one count selector, no confidence percentages.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => /^js\/(core|agents|ai)\//.test(s) && fs.existsSync(path.join(root, s)));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise, Symbol, Object, Array, String, Number, RegExp, Error, parseInt, parseFloat, isFinite, isNaN };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  vm.runInContext(fs.readFileSync(path.join(root, 'js/ui/create.js'), 'utf8'), ctx, { filename: 'js/ui/create.js' });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
(async () => {
  const MC = load();
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const w = MC.store.getState(), C = MC.create;
  const ids = C.TYPES.map(t => t.id);
  check('picker: one list with Work and Content groups', ['goal', 'campaign', 'audience', 'report'].every(i => C.typeOf(i).group === 'Work') && ['message', 'email', 'sms', 'push', 'ad', 'form', 'site', 'page', 'block'].every(i => C.typeOf(i).group === 'Content'), ids.join());
  check('picker: ids are unique', new Set(ids).size === ids.length);
  const cases = { 'new sms 20% off winter layers': ['sms', '20% off winter layers'], 'design an sms for winter sale': ['sms', 'winter sale'], 'new form': ['form', ''], 'draft an email about the gift guide': ['email', 'the gift guide'], 'create a landing page for trail season': ['page', 'trail season'], 'new push': ['push', ''] };
  Object.keys(cases).forEach(q => { const r = C.parse(q); check('parse: "' + q + '"', r && r.type === cases[q][0] && r.brief === cases[q][1], JSON.stringify(r)); });
  check('parse: goals and audiences keep their own phrases', C.parse('new goal grow sign-ups') === null && C.parse('new audience of trail runners') === null);
  check('parse: other sentences are left alone', C.parse('pause Black Friday') === null && C.parse('newsletter') === null);
  const K = MC.commands, ctx = { route: 'home', persona: 'admin' };
  const row = q => K.parse(w, q, ctx).filter(r => /^create:/.test(r.id))[0];
  const r1 = row('new sms 20% off winter layers');
  check('palette: a sentence gives a filled draft row', r1 && /^Draft: SMS 20% off winter layers/.test(r1.title) && r1.run.create.type === 'sms' && r1.run.create.brief === '20% off winter layers', JSON.stringify(r1 && r1.run));
  check('palette: "new form" and "publish site" resolve', row('new form') && row('new form').run.create.type === 'form' && row('publish site') && row('publish site').run.create.type === 'site');
  let opened = null;
  MC.newTypes.sms = (b) => { opened = b; };
  check('open: a registered creator wins and gets the sentence', C.open('sms', 'hello') === true && opened === 'hello');
  // one selector: the queue is counted once
  const a = MC.metrics.asks(w);
  check('count: suggestions equal the pending proposals the Approvals list shows', a.suggestions === Object.values(w.proposals.byId).filter(p => p.status === 'pending' && !p.supersededBy).length, a.suggestions);
  // no uncalibrated confidence percentages in the impact line
  const ui = fs.readFileSync(path.join(root, 'js/ui/agent-ui.js'), 'utf8');
  check('no confidence percentage in ImpactBadge', !/confidence ' \+ Math/.test(ui));
  console.log(fails ? 'p9a-test: ' + fails + ' failed, ' + passes + ' passed' : 'p9a-test: ' + passes + ' passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
