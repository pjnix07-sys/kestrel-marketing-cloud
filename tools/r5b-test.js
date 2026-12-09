// Round 5 lane B: what the agents write. Golden tests for the rules writer (SMS, email, push), campaign sentence parsing, ledger strings.
// Usage: node tools/r5b-test.js   (loads like tools/studio-test.js; no browser)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s === 'js/config.js');
['js/studio/model.js', 'js/studio/draft.js', 'js/studio/agent.js'].forEach(s => { if (srcs.indexOf(s) < 0) srcs.push(s); });
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  for (const s of srcs) { try { vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s }); } catch (e) { console.log('load error', s, e.message); } }
  return ctx.MC;
}
let fails = 0, passes = 0;
const check = (n, ok, d) => { if (!ok) { fails++; console.log('FAIL', n, d === undefined ? '' : d); } else passes++; };
(async () => {
  const MC = load();
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const w = MC.store.getState();
  const CH = MC.channels, S = MC.studio;
  const phrases = [
    'A text for the gift guide: free shipping on gifts for people who live outside, ends Dec 18',
    'write all of it for the gift guide, free shipping on gifts, ends Dec 18',
    'make the whole text for the weekend jacket sale, 20% off, ends Sunday',
    'write the whole email for the weekend jacket sale, 20% off, ends Sunday',
    'do it for me: a push about 15% off boots until Dec 20',
    'please write me a text message for our new-season gear launch, free shipping, ends Friday',
    'all of it for the winter layers sale: 25% off, through Dec 24',
    'Make the whole push notification for gift cards, free delivery, ends tonight'
  ];
  const BAD = /\b(write|make|all of it|whole|a text for|do it for me|please)\b|…|\.\.\./i;
  for (const kind of ['sms', 'email', 'push']) {
    for (const ph of phrases) {
      let r; try { r = S.draft(w, kind, ph, {}); } catch (e) { r = { err: e.message }; }
      const flat = r && r.design ? JSON.stringify(r.design.channel ? r.design.fields || r.design : r.design) : '';
      const texts = r && r.design ? (kind === 'email' ? [r.design.settings && r.design.settings.preheader, JSON.stringify(r.design.root)].join(' ') : JSON.stringify(r.design.fields || r.design)) : '';
      check(kind + ' drafts: ' + ph.slice(0, 40), !!(r && r.design), JSON.stringify(r).slice(0, 200));
      if (r && r.design) {
        const t = texts.replace(/"(?:id|type|name|imageId|href|style|bind|link|network|ratio|kind|version)":"[^"]*"/g, '');
        check(kind + ' no pasted instruction / ellipsis: ' + ph.slice(0, 40), !BAD.test(t.replace(/\bPlease reply\b/g, '')), t.slice(0, 400));
      }
    }
  }
  if (process.env.SHOW) {
    for (const kind of ['sms', 'email', 'push']) for (const ph of phrases) { const r = S.draft(w, kind, ph, {}); console.log(kind, '|', ph, '=>', r.design ? (kind === 'email' ? r.design.settings.preheader + ' // ' + (function f(n, a) { a = a || []; if (n.props && (n.props.html || n.props.text || n.props.label)) a.push(String(n.props.html || n.props.text || n.props.label).replace(/<[^>]+>/g, '')); (n.children || []).forEach(c => f(c, a)); return a; })(r.design.root).join(' / ') : JSON.stringify(r.design.fields)) : 'Q: ' + r.question); }
  }
  console.log(fails ? 'FAILED ' + fails + ' of ' + (fails + passes) : 'ok ' + passes + ' checks');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
