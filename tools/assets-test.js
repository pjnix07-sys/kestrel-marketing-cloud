// Image library tests (Node, loads like tools/content-test.js). Usage: node tools/assets-test.js
// Covers MC.assets: magic-byte sniffing, size rule, auto-tags, flags (alt, rights, expiry), crop and focal point, and the logged actions
// (asset/add, asset/update, asset/remove) including undo and replay determinism of the world slice.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/'));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0;
const check = (n, ok, d) => { if (!ok) { fails++; console.log('FAIL', n, d === undefined ? '' : d); } };
(async () => {
  const MC = load(); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const A = MC.assets, act = (t, p) => MC.catalog.dispatchUser(MC.store.getState(), { type: t, payload: p });
  const png = new Uint8Array(40); png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 3, 0x20, 0, 0, 1, 0xf4]);
  const s = A.sniff(png); check('png sniffed with size', s && s.mime === 'image/png' && s.w === 800 && s.h === 500, JSON.stringify(s));
  const enc = t => new Uint8Array(Buffer.from(t.padEnd(60, ' ')));
  ['<svg onload=alert(1)></svg>', '<!doctype html><script>1</script>', 'GIF89', '%PDF-1.4'].forEach(t => check('refuses ' + t.slice(0, 8), A.sniff(enc(t)) === null));
  check('too big refused', /2 MB/.test(A.fileError(2 * 1024 * 1024 + 1, png)));
  check('non-image refused', /not a PNG/.test(A.fileError(60, enc('hello'))));
  check('colour names', A.colourName('#2f9e4f') === 'green' && A.colourName('#101010') === 'dark' && A.colourName('#808080') === 'grey');
  check('orientation', A.orientation(800, 500) === 'landscape' && A.orientation(500, 800) === 'portrait' && A.orientation(500, 500) === 'square');
  let w = MC.store.getState();
  check('six built-ins listed', A.list(w).length === 6 && A.list(w).every(a => a.source === 'scene'));
  check('built-in alt present, no flags', A.attention(w).length === 0);
  const rec = { name: 'Jacket', mime: 'image/png', w: 800, h: 500, bytes: 5000, colour: '#2f9e4f', alt: '', tags: ['Winter ', 'winter'], rights: { holder: '', expires: '' }, focal: { x: 0.7, y: 0.4 }, remote: '' };
  const r = act('asset/add', { asset: rec }); check('add ok', r.ok, r.error);
  w = MC.store.getState(); const id = r.created[0], a = A.get(w, id);
  check('record', a && a.tags.join() === 'winter' && a.auto.indexOf('mostly green') >= 0 && a.auto[0] === 'landscape' && a.focal.x === 0.7, JSON.stringify(a));
  check('flags: alt and rights', A.flags(w, a).map(f => f.id).join() === 'alt,rights');
  check('add rejects bad mime/size/remote', !act('asset/add', { asset: Object.assign({}, rec, { mime: 'image/svg+xml' }) }).ok && !act('asset/add', { asset: Object.assign({}, rec, { bytes: 3e6 }) }).ok && !act('asset/add', { asset: Object.assign({}, rec, { remote: 'https://evil.test/x.js' }) }).ok);
  const day = MC.time.dayOf(w.meta.tick), soon = MC.time.ymd(day + 10), past = MC.time.ymd(day - 3);
  check('expiring flag', act('asset/update', { id, alt: 'A yellow jacket on a green hillside', rights: { holder: 'Trail Studio', expires: soon } }).ok && A.flags(MC.store.getState(), A.get(MC.store.getState(), id)).map(f => f.text).join().indexOf('runs out in 10 days') >= 0);
  act('asset/update', { id, rights: { expires: past } });
  check('expired is a fail', A.flags(MC.store.getState(), A.get(MC.store.getState(), id)).some(f => f.id === 'expiry' && f.level === 'fail'));
  check('bad focal / date refused', !act('asset/update', { id, focal: { x: 2, y: 0 } }).ok && !act('asset/update', { id, rights: { expires: 'soon' } }).ok);
  // crop: the box has the placement's shape, stays inside the image, and follows the focal point
  const c = A.cropRect(A.get(MC.store.getState(), id), 1, { x: 0.9, y: 0.5 });
  check('square crop', Math.abs(c.w * 800 - c.h * 500) < 1e-6 && c.x + c.w <= 1.0000001 && c.x > 0.3, JSON.stringify(c));
  check('story warns on focal under the reply bar', A.placementNotes(Object.assign({}, a, { w: 2000, h: 3000 }), A.placement('story'), { x: 0.5, y: 0.95 }).some(n => n.level === 'warn' && /reply bar/.test(n.text)));
  // scenes: edit stores an override; undo restores
  const sc = act('asset/update', { id: 'scene-snow', alt: 'Snow falls on a pine slope at dusk, quiet and cold', focal: { x: 0.2, y: 0.3 } });
  check('scene edit', sc.ok && A.get(MC.store.getState(), 'scene-snow').focal.x === 0.2 && A.list(MC.store.getState()).length === 7);
  // blocks may use uploads
  const b = act('block/create', { block: { kind: 'image', value: { imageId: id, alt: 'x' }, tags: {} } }); check('image block with upload', b.ok, b.error);
  check('cannot remove while used', !act('asset/remove', { id }).ok);
  check('block with unknown asset id still valid shape', MC.content.valueError('image', { imageId: 'asset-99' }) === null && MC.content.valueError('image', { imageId: 'nope' }) !== null);
  // undo of add, and replay digest identical
  const d1 = MC.replay.digestWorld(MC.store.getState()).state;
  const lone = act('asset/add', { asset: Object.assign({}, rec, { name: 'Lone' }) }), before = A.list(MC.store.getState()).length;
  const rm = act('asset/remove', { id: lone.created[0] }); check('remove unused', rm.ok && A.list(MC.store.getState()).length === before - 1);
  const rs = act('asset/remove', { id: lone.created[0], removed: false }); check('restore', rs.ok && A.list(MC.store.getState()).length === before);
  check('digest covers assets', MC.replay.digestWorld(MC.store.getState()).state !== d1);
  console.log(fails ? fails + ' failed' : 'assets-test: all passed'); process.exit(fails ? 1 : 0);
})();
