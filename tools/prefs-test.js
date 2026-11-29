// Preference memory (AV2-A4): MC.prefs. Usage: node tools/prefs-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Int8Array, Int16Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
function adv(MC, n) { for (let i = 0; i < n; i++) MC.engine.advance(MC.store.getState()); return MC.store.getState(); }
async function world() { const MC = load(); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false }); return MC; }

(async () => {
  const MC = await world(), P = MC.prefs, S = MC.store;
  check('API present', typeof P.list === 'function' && typeof P.apply === 'function' && MC.catalog.get('pref/add') && MC.catalog.get('pref/edit') && MC.catalog.get('pref/remove'));
  adv(MC, 30);
  /* ---- reading sentences ---- */
  check('parse: discount ceiling', JSON.stringify(P.parse('No discounts over 20%')) === '{"kind":"maxDiscount","value":20}');
  check('parse: exclamation marks', P.parse('never use exclamation marks').kind === 'noExclaim');
  check('parse: a word', JSON.stringify(P.parse('Don\'t use the word "cheap"')) === '{"kind":"avoidWord","word":"cheap"}');
  check('parse: a channel', P.parse('no SMS suggestions').channel === 'sms');
  check('parse: plain note has no rule', P.parse('I like short subject lines') === null);

  /* ---- logged actions ---- */
  let r = S.dispatch({ type: 'pref/add', payload: { roleId: 'planner', text: 'No discounts over 20%', source: 'said' } });
  check('add works', r.ok && r.created[0] === 'pf-1', JSON.stringify(r));
  check('list per role', P.list(S.getState(), 'planner').length === 1 && P.list(S.getState(), 'copy').filter(x => !x.derived).length === 0);
  check('rule read from the sentence', S.getState().prefs.items[0].rule.kind === 'maxDiscount' && P.list(S.getState(), 'planner')[0].enforced === true);
  check('duplicate refused', !S.dispatch({ type: 'pref/add', payload: { roleId: 'planner', text: 'no discounts over 20%' } }).ok);
  check('unknown role refused', !S.dispatch({ type: 'pref/add', payload: { roleId: 'wizard', text: 'x y z' } }).ok);
  check('bad rule refused', !S.dispatch({ type: 'pref/add', payload: { roleId: 'copy', text: 'something', rule: { kind: 'maxDiscount', value: 900 } } }).ok);
  r = S.dispatch({ type: 'pref/edit', payload: { id: 'pf-1', text: 'No discounts over 15%' } });
  check('edit re-reads the rule', r.ok && S.getState().prefs.items[0].rule.value === 15);
  const inv = MC.catalog.inverse(S.getState(), { type: 'pref/remove', payload: { id: 'pf-1' } });
  r = S.dispatch({ type: 'pref/remove', payload: { id: 'pf-1' } });
  check('remove, and its inverse puts it back', r.ok && P.list(S.getState(), 'planner').length === 0 && S.dispatch(inv[0]).ok && P.list(S.getState(), 'planner').length === 1);
  check('brand banned words show as a derived entry', (() => { const b = MC.brand.banned(S.getState()); return !b.length || P.list(S.getState(), 'copy').some(x => x.source === 'brand'); })());

  /* ---- apply: drop, adjust, cite ---- */
  const w = S.getState();   // planner has "no discounts over 15%"
  const big = { kind: 'campaign-draft', title: 'Flash sale', actions: [{ type: 'campaign/create', payload: { campaign: { name: 'x', offer: 'pct25' } } }] };
  const small = { kind: 'campaign-draft', title: 'Small', actions: [{ type: 'campaign/create', payload: { campaign: { name: 'x', offer: 'pct15' } } }] };
  const none = { kind: 'campaign-draft', title: 'None', actions: [{ type: 'campaign/create', payload: { campaign: { name: 'x', offer: 'none' } } }] };
  const a1 = P.apply(w, 'planner', big), a2 = P.apply(w, 'planner', small), a3 = P.apply(w, 'planner', none);
  check('25% is dropped and cites the words', a1 && a1.drop && /No discounts over 15%/.test(a1.why) && /^pf-/.test(a1.pref.id), JSON.stringify(a1));
  check('15% and no offer pass untouched', a2 === null && a3 === null);
  check('another role is unaffected', P.apply(w, 'scout', big) === null);
  check('guard and sendtime share the Lifecycle Manager role', P.roleOf('guard') === 'lifecycle' && P.roleOf('sendtime') === 'lifecycle' && P.roleOf('scout') === 'audience');
  S.dispatch({ type: 'pref/add', payload: { roleId: 'copy', text: 'Never use exclamation marks' } });
  const ex = { kind: 'copy-block', title: 'New hook', rationale: 'Because.', actions: [{ type: 'block/create', payload: { block: { kind: 'headline', value: 'Big news! Shop now!' } } }] };
  const ad = P.apply(S.getState(), 'copy', ex);
  check('exclamation marks are adjusted and cited', ad && ad.draft.actions[0].payload.block.value === 'Big news. Shop now.' && /exclamation/.test(ad.draft.rationale) && ad.draft.pref.id, JSON.stringify(ad));
  check('apply does not change its input', ex.actions[0].payload.block.value === 'Big news! Shop now!');
  S.dispatch({ type: 'pref/add', payload: { roleId: 'copy', text: 'Don\'t use the word "cheap"' } });
  check('a word drops a draft that uses it', !!(P.apply(S.getState(), 'copy', { kind: 'k', actions: [{ type: 'block/create', payload: { block: { kind: 'headline', value: 'Cheap gear' } } }] }) || {}).drop);
  check('apply is deterministic', JSON.stringify(P.apply(S.getState(), 'copy', ex)) === JSON.stringify(P.apply(S.getState(), 'copy', ex)));

  /* ---- learning from what you do ---- */
  const fd = P.fromDismiss(S.getState(), { id: 'x-1', agentId: 'scout' }, 'No more tiny audiences');
  check('a dismissal reason becomes a preference for the right role', fd && fd.roleId === 'audience' && fd.source === 'dismissed' && fd.from === 'x-1');
  check('empty reason learns nothing', P.fromDismiss(S.getState(), { id: 'x', agentId: 'scout' }, '  ') === null);
  check('removing exclamation marks is learned as a rule', P.fromEdit('copy', 'Hurry, last day!', 'Hurry, last day.').rule.kind === 'noExclaim');
  check('shortening is learned as a note', (P.fromEdit('copy', 'Order your jacket today and save big on every single item', 'Order your jacket today') || {}).text === 'Prefers shorter wording.');
  check('no change learns nothing', P.fromEdit('copy', 'same', 'same') === null);

  /* ---- the runtime hook: a preference stops an agent proposing ---- */
  {
    const M2 = await world(); adv(M2, 24 * 3);
    const base = M2.store.getState();
    M2.store.dispatch({ type: 'pref/add', payload: { roleId: 'planner', text: 'Never suggest campaign-draft', rule: { kind: 'avoidKind', proposalKind: 'campaign-draft' } } });
    for (const id of ['planner']) M2.runtime.runAgent(M2.store.getState(), id, M2.store.getState().meta.tick, 'runNow');
    const w2 = M2.store.getState();
    check('planner drafts nothing while the preference stands', !w2.proposals.order.some(pid => w2.proposals.byId[pid].agentId === 'planner' && w2.proposals.byId[pid].kind === 'campaign-draft' && w2.proposals.byId[pid].tick === w2.meta.tick));
    void base;
  }

  /* ---- determinism: same actions, same digest ---- */
  const run = async () => { const M = await world(); adv(M, 30); M.store.dispatch({ type: 'pref/add', payload: { roleId: 'copy', text: 'Never use exclamation marks' } }); M.store.dispatch({ type: 'pref/edit', payload: { id: 'pf-1', text: 'Never use exclamation marks!!' } }); adv(M, 48); return M.replay.digestWorld(M.store.getState()).state; };
  const d1 = await run(), d2 = await run();
  check('two runs give one digest', d1 === d2, d1 + ' / ' + d2);
  check('digest covers prefs', (() => { const a = MC.replay.digestWorld(S.getState()).state; S.dispatch({ type: 'pref/add', payload: { roleId: 'pacer', text: 'Keep a reserve' } }); return a !== MC.replay.digestWorld(S.getState()).state; })());

  console.log(fails ? `${fails} failed, ${passes} passed` : `prefs-test: ${passes} checks passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('CRASH', e.stack); process.exit(1); });
