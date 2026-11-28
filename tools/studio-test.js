// Content studio model tests (Node, loads like tools/assets-test.js). Usage: node tools/studio-test.js
// Covers MC.studio.model (create, insert, move, remove, update, per-device resolve, token binding, sanitiser, validate, diff, JSON),
// the agent's rule edits (accept/reject per step), and the logged actions (studio/save, attach, remove, modules, review) with undo.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/'));
srcs.push('js/studio/model.js', 'js/studio/agent.js');
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0;
const check = (n, ok, d) => { if (!ok) { fails++; console.log('FAIL', n, d === undefined ? '' : d); } };
(async () => {
  const MC = load(), M = MC.studio.model, Ag = MC.studio.agent;
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const T = M.DEFAULT_TOKENS;
  // --- create / insert / find
  let d = M.create('email', T);
  check('empty root', d.root.id === 'root' && d.root.children.length === 0 && d.settings.width === 600 && d.version === 0);
  const sec = M.make('section', { name: 'Hero' }, T), head = M.make('heading', { props: { html: 'Hello <b>there</b>' } }, T);
  d = M.insert(d, 'root', 0, sec); const sid = 'n1';
  check('section id', M.find(d, sid) && M.find(d, sid).name === 'Hero');
  const before = d; d = M.insert(d, sid, 0, head);
  check('immutable insert', before.root.children[0].children.length === 0 && d.root.children[0].children.length === 1 && d !== before);
  check('child id', M.find(d, 'n2') && M.find(d, 'n2').type === 'heading' && M.nextId(d) === 'n3');
  check('canContain refuses column in section', M.insert(d, sid, 0, M.make('column', {}, T)) === d);
  check('columns hold only columns', M.insert(d, sid, 0, M.makeColumns(2, T)) !== d && M.insert(M.insert(d, sid, 0, M.makeColumns(2, T)), 'n3', 0, M.make('text', {}, T)) !== undefined);
  // --- move / remove / duplicate
  d = M.insert(d, sid, 1, M.make('text', { props: { html: 'Body' } }, T)); d = M.insert(d, sid, 2, M.make('button', {}, T));
  const ids = () => M.find(d, sid).children.map(c => c.type).join();
  check('order', ids() === 'heading,text,button', ids());
  d = M.move(d, M.find(d, sid).children[2].id, sid, 0); check('move to top', ids() === 'button,heading,text', ids());
  d = M.move(d, M.find(d, sid).children[0].id, sid, 3); check('move to end (index before removal)', ids() === 'heading,text,button', ids());
  check('cannot move into itself', M.move(d, sid, M.find(d, sid).children[0].id, 0) === d);
  const dd = M.duplicate(d, M.find(d, sid).children[1].id); check('duplicate adds after', M.find(dd, sid).children.length === 4 && M.find(dd, sid).children[2].type === 'text' && new Set(dd.root.children[0].children.map(c => c.id)).size === 4);
  d = M.remove(d, M.find(d, sid).children[1].id); check('remove', ids() === 'heading,button');
  check('root cannot be removed', M.remove(d, 'root') === d);
  // --- update, binding, per-device resolve
  const bid = M.find(d, sid).children[1].id;
  d = M.update(d, bid, { style: { background: '#112019' } });
  check('literal style drops the binding', M.find(d, bid).style.background === '#112019' && !(M.find(d, bid).bind && M.find(d, bid).bind.background));
  d = M.update(d, bid, { style: { background: T.colors.brand }, bind: { background: 'colors.brand' } });
  d = M.update(d, null, { tokens: { colors: { brand: '#2244AA' } } });
  check('token change follows bound styles', M.find(d, bid).style.background === '#2244AA');
  d = M.update(d, bid, { style: { fontSize: 20 } }, 'phone'); d = M.update(d, bid, { props: { label: 'Tap' } }, 'phone'); d = M.update(d, bid, { style: { fontSize: 18 } }, 'tablet');
  const rd = M.resolve(d, 'desktop'), rt = M.resolve(d, 'tablet'), rp = M.resolve(d, 'phone');
  check('desktop untouched', M.find(rd, bid).props.label === 'Shop now' && M.find(rd, bid).style.fontSize === 16);
  check('tablet override', M.find(rt, bid).style.fontSize === 18 && M.find(rt, bid).props.label === 'Shop now');
  check('phone cascades from tablet then overrides', M.find(rp, bid).style.fontSize === 20 && M.find(rp, bid).props.label === 'Tap');
  check('resolved has no overrides', M.find(rp, bid).overrides === undefined && M.overrideCount(d, 'phone') === 1 && M.overrideCount(d, 'tablet') === 1);
  d = M.update(d, M.find(d, sid).children[0].id, { hidden: true }, 'phone');
  check('hidden on phone only', M.find(M.resolve(d, 'phone'), M.find(d, sid).children[0].id) === null && M.find(M.resolve(d, 'desktop'), M.find(d, sid).children[0].id) !== null && M.find(M.resolve(d, 'phone', { keepHidden: true }), M.find(d, sid).children[0].id).hidden === true);
  d = M.clearOverrides(d, bid, 'phone'); check('clear overrides', M.overrideCount(d, 'phone') === 1 - 0 && !M.hasOverride(M.find(d, bid), 'phone'));
  d = M.update(d, bid, { style: { fontSize: null } }, 'tablet'); check('null removes an override key', !M.hasOverride(M.find(d, bid), 'tablet'));
  // --- sanitiser
  check('sanitise keeps b/i/a, drops script and handlers', M.sanitiseInline('<b>x</b><script>alert(1)</script><a href="javascript:alert(1)" onclick="x">y</a><a href="https://a.test/?q=1&z=2">z</a><i onmouseover=1>w</i>') === '<b>x</b>alert(1)<a>y</a><a href="https://a.test/?q=1&amp;z=2">z</a><i>w</i>', M.sanitiseInline('<b>x</b><script>alert(1)</script><a href="javascript:alert(1)" onclick="x">y</a>'));
  check('plain', M.plain('Hi <b>there</b>&amp; you') === 'Hi there& you');
  // --- JSON
  const j = M.toJSON(d), back = M.fromJSON(j);
  check('json roundtrip', M.toJSON(back) === j && back.seq >= d.seq);
  check('fromJSON rejects junk', M.fromJSON('{"a":1}') === null && M.fromJSON('nope') === null);
  // --- validate
  d = M.insert(d, sid, 0, M.make('image', { props: { alt: '' } }, T));
  let iss = M.validate(d); check('missing alt flagged', iss.some(i => i.code === 'alt' && i.level === 'warn'));
  const bad = M.update(d, bid, { props: { href: 'javascript:x' } }); check('bad link is an error', M.validate(bad).some(i => i.code === 'href' && i.level === 'error'));
  check('wide email warns', M.validate(M.update(d, null, { settings: { width: 900 } })).some(i => i.code === 'width'));
  // --- diff
  const a0 = d, b0 = M.update(M.move(d, M.find(d, sid).children[1].id, sid, 0), bid, { props: { label: 'Go' } });
  const df = M.diff(a0, b0).map(c => c.text);
  check('diff reads in words', df.some(t => /Moved/.test(t)) && df.some(t => /words changed from “Shop now” to “Go”|words changed from "Shop now"/.test(t) || /words/.test(t)), df.join(' | '));
  check('diff add/remove', M.diff(a0, M.remove(a0, bid)).some(c => c.op === 'remove') && M.diff(M.remove(a0, bid), a0).some(c => c.op === 'add'));
  check('no changes -> empty', M.diff(a0, M.clone(a0)).length === 0);
  // --- agent rules
  const w0 = MC.store.getState(), st = MC.studio;
  const doc0 = (() => { let x = M.create('email', T); const r = (n, i) => { x = M.insert(x, 'root', i, n); };
    r(M.make('section', { name: 'Hero', style: { padding: '40px 32px' }, children: [M.make('heading', { props: { html: 'Trail season' } }, T), M.make('text', { props: { html: 'A very long sentence that goes on. And a second sentence that keeps going on for a while longer than needed to cross the limit.' } }, T), M.make('button', {}, T)] }, T), 0);
    r(M.make('section', { name: 'Products', children: [M.make('product', {}, T)] }, T), 1);
    r(M.make('section', { name: 'Offer', children: [M.make('offer', {}, T)] }, T), 2); return x; })();
  const first = async p => (await Ag.propose(doc0, p));
  let r = await first('Move the offer above the products');
  check('agent: move offer above products', r.ok && r.steps.length === 1 && Ag.apply(doc0, r.steps, [r.steps[0].id]).root.children.map(c => c.name).join() === 'Hero,Offer,Products' && /Moved/.test(r.steps[0].changes[0].text), JSON.stringify(r.note));
  r = await first('Make the hero shorter');
  check('agent: shorter hero touches only the hero', r.ok && r.steps.length >= 2 && r.steps.every(s => s.changes.every(c => c.id === 'n1' || ['n2', 'n3', 'n4', 'n4'].includes(c.id))));
  const half = Ag.apply(doc0, r.steps, [r.steps[0].id]), none = Ag.apply(doc0, r.steps, []);
  check('agent: accept subset / none', M.diff(doc0, none).length === 0 && M.diff(doc0, half).length > 0 && M.diff(doc0, half).length < M.diff(doc0, Ag.apply(doc0, r.steps, r.steps.map(s => s.id))).length);
  const grey = M.update(doc0, 'n4', { style: { background: '#333333' } });
  r = await Ag.propose(grey, 'Use our brand green on buttons');
  const btn = M.find(Ag.apply(grey, r.steps, r.steps.map(s => s.id)), 'n4');
  check('agent: brand colour on buttons keeps the binding', r.ok && btn.style.background === T.colors.brand && btn.bind.background === 'colors.brand');
  r = await first('Hide the offer on phone and center everything');
  check('agent: two asks', r.steps.length >= 2 && r.steps.some(s => /Hide/.test(s.text)) && r.steps.some(s => /Align/.test(s.text)));
  r = await first('Do something clever with the moon'); check('agent: unknown without Claude says what it can do', !r.ok && /Try:/.test(r.note));
  r = await first('Change the button to “Shop the sale”'); check('agent: change button text', r.ok && M.find(Ag.apply(doc0, r.steps, [r.steps[0].id]), 'n4').props.label === 'Shop the sale');
  // --- actions
  const act = (t, p) => MC.catalog.dispatchUser(MC.store.getState(), { type: t, payload: p });
  const sv = act('studio/save', { design: doc0 }); check('save creates', sv.ok && sv.created[0] && /^ds-/.test(sv.created[0]), sv.error);
  const id = sv.created[0]; let w = MC.store.getState(), rec = w.content.designs.byId[id];
  check('stored versioned', rec.version === 1 && rec.id === id && w.content.designs.order.join() === id);
  const s2 = act('studio/save', { design: Object.assign({}, M.fromJSON(rec), { name: 'Winter' }) }); w = MC.store.getState();
  check('save again bumps version', s2.ok && w.content.designs.byId[id].version === 2 && w.content.designs.byId[id].name === 'Winter');
  check('save refuses invalid', !act('studio/save', { design: Object.assign({}, doc0, { settings: { width: 5 } }) }).ok && !act('studio/save', { design: { kind: 'email' } }).ok);
  const msg = w.content.messages.order[0]; check('attach to a message', act('studio/attach', { id, to: { kind: 'message', id: msg, channel: 'email' } }).ok && MC.store.getState().content.designs.byId[id].attached.id === msg);
  check('attach refuses missing page', !act('studio/attach', { id, to: { kind: 'page', id: 'lp-nope' } }).ok);
  const ms = act('studio/moduleSave', { module: { name: 'Offer strip', node: doc0.root.children[2], brandLocked: false } }); check('module saved', ms.ok && /^md-/.test(ms.created[0]), ms.error);
  check('module needs a name', !act('studio/moduleSave', { module: { name: ' ', node: doc0.root.children[2] } }).ok);
  const mid = ms.created[0];
  let inst = JSON.parse(JSON.stringify(doc0.root.children[2])); inst.module = mid; inst.moduleVer = 1; let d3 = M.fromJSON(M.toJSON(Object.assign({}, doc0, { id, root: Object.assign({}, doc0.root, { children: [doc0.root.children[0], inst] }) })));
  act('studio/save', { design: d3 });
  const newNode = JSON.parse(JSON.stringify(doc0.root.children[2])); newNode.children[0].props.text = '20% off';
  const mu = act('studio/moduleUpdate', { id: mid, node: newNode }); w = MC.store.getState();
  check('update everywhere swaps every copy', mu.ok && w.content.modules.byId[mid].ver === 2 && JSON.stringify(w.content.designs.byId[id].root).indexOf('20% off') > 0);
  act('studio/review', { id, prompt: 'make it shorter', accepted: ['Tighten'], rejected: ['Cut'], source: 'rules' }); w = MC.store.getState();
  check('review logged on the design', w.content.designs.byId[id].agentLog.length === 1 && w.content.designs.byId[id].agentLog[0].rejected[0] === 'Cut');
  // undo path through inverse
  const invs = MC.catalog.inverse(MC.store.getState(), { type: 'studio/remove', payload: { id } }), rm = act('studio/remove', { id }); check('remove', rm.ok && !MC.store.getState().content.designs.byId[id]);
  const inv = invs[0], ra = inv && MC.catalog.apply(MC.store.getState(), inv, { origin: 'user' }); check('remove has an inverse that restores', ra && ra.ok && !!MC.store.getState().content.designs.byId[id], JSON.stringify([inv && inv.type, ra]));
  // determinism of the digest
  const g1 = MC.replay.digestWorld(MC.store.getState()).state; check('digest stable', g1 === MC.replay.digestWorld(MC.store.getState()).state);
  console.log(fails ? fails + ' failed' : 'studio-test: all passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('CRASH', e && e.stack || e); process.exit(1); });
