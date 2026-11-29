// Command palette logic, deep links, favourites, checklist, glossary lint (Phase 7, lane N1). Node, loads like tools/plan-test.js.
// Usage: node tools/n1-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise };
ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
let fails = 0, passes = 0;
function check(name, ok, d) { if (ok) passes++; else { fails++; console.log('FAIL', name, d === undefined ? '' : d); } }
(async () => {
  const MC = ctx.MC, K = MC.commands, G = MC.glossary;
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  let w = MC.store.getState();
  const dsp = (t, p) => MC.store.dispatch({ type: t, payload: p });

  /* typed arguments */
  let r = K.parse(w, 'pause winter', {});
  check('pause <campaign> finds the live campaign', r[0] && r[0].run && r[0].run.dispatch.type === 'campaign/setStatus' && r[0].run.dispatch.payload.status === 'paused' && !r[0].disabled, JSON.stringify(r[0]));
  const camp = r[0].run.dispatch.payload.id;
  const inv = MC.catalog.inverse(w, r[0].run.dispatch);
  const logN = w.log.length;
  const res = dsp('campaign/setStatus', r[0].run.dispatch.payload);
  w = MC.store.getState();
  check('pause runs as a logged action', res.ok && w.log.length === logN + 1 && w.campaigns.byId[camp].status === 'paused', res.error);
  r = K.parse(w, 'resume winter', {});
  check('resume offered for a paused campaign', r[0] && r[0].run.dispatch.payload.status === 'live' && !r[0].disabled);
  inv.forEach(a => dsp(a.type, a.payload)); w = MC.store.getState();
  check('undo (the catalog inverse) restores it', w.campaigns.byId[camp].status === 'live');
  r = K.parse(w, 'pause black friday', {});
  check('a scheduled campaign explains why it cannot pause', r[0] && r[0].disabled && /scheduled/.test(r[0].disabled));
  r = K.parse(w, "new audience of trail runners who didn't order", {});
  check('new audience parses, counts, reads back', r[0] && r[0].run.dispatch.type === 'segment/create' && r[0].count > 0 && /people now/.test(r[0].sub), JSON.stringify(r[0] && r[0].sub));
  const nSeg = w.segments.order.length;
  check('audience action is valid', dsp('segment/create', r[0].run.dispatch.payload).ok && MC.store.getState().segments.order.length === nSeg + 1);
  r = K.parse(w, 'preview welcome email on phone', {});
  check('preview resolves to a device', r[0] && r[0].run.preview && r[0].run.preview.device === 'phone' && r[0].run.preview.variantId, JSON.stringify(r[0]));
  r = K.parse(w, 'open plan scenario b', {});
  check('plan scenario with none saved says so', r[0] && /no scenario/.test(r[0].sub));
  r = K.parse(w, 'what is lift', {});
  check('what is <term> answers from the glossary', r[0] && r[0].kind === 'help' && /Lift/.test(r[0].title));
  r = K.parse(w, 'how do I exclude recent buyers?', {});
  check('seeded question builds an audience', r[0] && r[0].run.dispatch && r[0].run.dispatch.type === 'segment/create' && dsp('segment/create', r[0].run.dispatch.payload).ok);
  r = K.parse(w, 'stop everything', {});
  check('stop everything is one action', r[0] && r[0].run.dispatch.type === 'workspace/freeze');
  r = K.parse(w, 'camp', {});
  check('pages match by prefix with their shortcut', r[0] && r[0].title === 'Campaigns' && r[0].shortcut === 'G then C');
  const a = JSON.stringify(K.parse(w, 'pause winter', {})), b = JSON.stringify(K.parse(w, 'pause winter', {}));
  check('parse is a pure function of world and words', a === b);

  /* shortcuts list matches the palette's own */
  const sc = K.SHORTCUTS.map(s => s.keys.join('|'));
  check('every page has a go-to shortcut in the Help list', K.GOTO.every(g => sc.indexOf('G then ' + g.key.toUpperCase()) >= 0));
  check('shortcut letters are unique', new Set(K.GOTO.map(g => g.key)).size === K.GOTO.length);

  /* favourites: logged, per person, undoable, replayed */
  const pin = { key: 'page:campaigns:{}', label: 'Campaigns', route: 'campaigns', focus: {}, kind: 'page' };
  r = dsp('help/pin', Object.assign({ on: true }, pin));
  w = MC.store.getState();
  check('pin a favourite', r.ok && K.helpOf(w).pins.length === 1);
  check('pinning twice is refused', !dsp('help/pin', Object.assign({ on: true }, pin)).ok);
  check('unpin', dsp('help/pin', { key: pin.key, on: false }).ok && K.helpOf(MC.store.getState()).pins.length === 0);

  /* checklist from real state */
  let cl = K.checklist(w, {});
  check('checklist has five items and ticks from data', cl.total === 5 && cl.items.find(i => i.id === 'goal').done === (w.missions.order.length > 0));
  const empty = { meta: { real: {} }, profiles: { n: 0 }, campaigns: { byId: {}, order: [] }, missions: { order: [], byId: {} } };
  cl = K.checklist(empty, {});
  check('a new empty workspace shows 0 of 5', cl.done === 0 && cl.total === 5, cl.done);
  check('a connected sender ticks Connect without reload', K.checklist(empty, { senders: 1 }).items[0].done === true);
  check('skip a step', dsp('help/setup', { waive: { id: 'brand', on: true } }).ok && K.checklist(MC.store.getState(), {}).items.find(i => i.id === 'brand').waived);
  check('walkthrough progress is logged', dsp('help/walk', { role: 'cmo', step: 'goal' }).ok && K.walkProgress(MC.store.getState(), 'cmo').done.length === 1);

  /* deep links */
  const q = K.encodeFocus('campaigns', { mode: 'detail', id: 'c-wel', tab: 'results', n: 5 });
  check('focus encodes only what differs from default', q === 'id=c-wel&mode=detail&tab=results', q);
  const back = K.decodeFocus('campaigns', q);
  check('and decodes to the same focus', back.id === 'c-wel' && back.mode === 'detail' && back.tab === 'results');
  check('numbers and arrays round-trip', JSON.stringify(K.decodeFocus('analytics', K.encodeFocus('analytics', { range: 90, campaignIds: ['c-a', 'c-b'], channel: 'email' }))) === JSON.stringify({ campaignIds: ['c-a', 'c-b'], channel: 'email', range: 90 }));
  check('numeric-looking text stays text', K.decodeFocus('content', K.encodeFocus('content', { messageId: '12' })).messageId === '12');
  check('splitHash', JSON.stringify(K.splitHash('#team?tab=history')) === JSON.stringify({ path: 'team', route: 'agents', query: 'tab=history' }));

  /* glossary lint: every watched jargon word in the views resolves, and every glossary entry has a plain sentence */
  check('every watched term resolves', G.WATCH.every(t => G.has(t)), G.WATCH.filter(t => !G.has(t)).join(','));
  check('every entry has a sentence and unique id', G.list().every(e => e.short.length > 15 && e.short.length < 200) && new Set(G.list().map(e => e.id)).size === G.list().length);
  check('every see-also resolves', G.list().every(e => e.see.every(id => G.get(id))));
  const bad = [];
  for (const f of fs.readdirSync(path.join(root, 'js/views'))) {
    const src = fs.readFileSync(path.join(root, 'js/views', f), 'utf8');
    for (const m of src.matchAll(/\b(SRM|MDE|ROAS|LTV|CAC|UTM)\b/g)) if (!G.has(m[1])) bad.push(f + ':' + m[1]);
  }
  check('abbreviations printed by views are in the glossary', !bad.length, bad.slice(0, 5).join(', '));
  check('scan finds terms in text', G.scan('The lift over the holdout is shown with an interval').map(x => x.id).join() === 'lift,holdout,interval');
  check('help text exists for every route', K.GOTO.every(g => K.HELP[g.route] && K.HELP[g.route].jobs.length === 3));

  /* replay: the digest covers w.help */
  const d1 = MC.replay.digestWorld(MC.store.getState());
  dsp('help/pin', Object.assign({ on: true }, pin));
  const d2 = MC.replay.digestWorld(MC.store.getState());
  check('the replay digest covers help state', d1.state !== d2.state);
  console.log(fails ? 'FAILED ' + fails + ' of ' + (fails + passes) : 'ok ' + passes + ' checks');
  process.exitCode = fails ? 1 : 0;
})().catch(e => { console.log('RUN FAIL', e.stack); process.exitCode = 1; });
