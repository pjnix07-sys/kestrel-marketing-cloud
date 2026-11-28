// Device preview tests (Node). Usage: node tools/preview-test.js
// Renders every channel x device without errors, checks the preview check finds seeded problems and stays quiet on clean content,
// and that merge tokens are filled. Loads js/core, js/agents, React + htm from vendor/ and js/ui/device-preview.js (pure parts + frames).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/'));
const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise };
ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ['vendor/react.production.min.js', 'vendor/htm.umd.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
vm.runInContext(fs.readFileSync(path.join(root, 'js/ui/device-preview.js'), 'utf8'), ctx, { filename: 'js/ui/device-preview.js' });
const MC = ctx.MC, P = MC.preview;
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
function walk(el, out) {
  if (el == null || el === false) return out;
  if (typeof el === 'string' || typeof el === 'number') { out.text += el + ' '; return out; }
  if (Array.isArray(el)) { el.forEach(x => walk(x, out)); return out; }
  if (el.props) { out.nodes++; if (el.props['aria-label']) out.labels++; walk(el.props.children, out); }
  return out;
}
(async () => {
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const w = MC.store.getState(), K = MC.content;
  const msgs = K.messages(w);
  let frames = 0, bad = [], leaks = [];
  for (const ch of P.CHANNELS.filter(c => c !== 'landing')) {
    for (const mode of ['light', 'dark']) for (const images of [true, false]) {
      for (const m of msgs.slice(0, 6)) {
        const model = P.model(w, { messageId: m.id, channel: ch, campaignId: 'c-' + m.id.split('-')[1] });
        for (const d of P.devices(ch)) for (const extra of [{ view: 'open', surface: 'lock' }, { view: 'inbox', surface: 'shade' }]) {
          try {
            const out = walk(P.frame(model, d, Object.assign({ mode, images }, extra)), { text: '', nodes: 0, labels: 0 }); frames++;
            if (!out.nodes) bad.push(ch + d.id + ' empty');
            if (/\{[a-z_]+(\|[^}]*)?\}/.test(out.text)) leaks.push(ch + ':' + m.id + ':' + out.text.match(/\{[^}]*\}/)[0]);
            if (/could not be drawn/.test(out.text)) bad.push(ch + ':' + d.id + ':' + out.text.slice(0, 80));
          } catch (e) { bad.push(ch + ':' + d.id + ' ' + e.message); }
        }
      }
    }
  }
  check('every channel x device renders (' + frames + ' frames)', bad.length === 0 && frames > 500, bad.slice(0, 3).join('; '));
  check('merge tokens are filled in every frame', leaks.length === 0, leaks.slice(0, 3).join());
  check('frames carry an aria-label', P.frameLabel(P.model(w, { messageId: msgs[0].id, channel: 'email' }), P.device('email', 'phone'), { mode: 'dark', images: false }).indexOf('dark mode') > 0);

  /* tokens and people */
  const f1 = P.fill('Hi {first_name|there}, {product} is {offer}.', { name: 'Ana', product: 'the Ridgeline Boot', offer: '15% off' });
  check('fill with a name', f1.text === 'Hi Ana, the Ridgeline Boot is 15% off.', f1.text);
  const f2 = P.fill('Hi {first_name|there}, welcome.', { name: '' });
  check('fallback used and marked', f2.text === 'Hi there, welcome.' && f2.segs.some(s => s.fallback), f2.text);
  const f3 = P.fill('Hi {first_name}, {city}', { name: '' });
  check('missing fallback and unknown token are reported', f3.missing.includes('first_name') && f3.unknown.includes('city'), JSON.stringify(f3.unknown));
  const none = P.model(w, { messageId: 'msg-wll-a', channel: 'email', personId: 'none' });
  check('no-name person gets the fallback', /Hi there/.test(none.text.body.text) && none.text.body.segs.some(s => s.fallback), none.text.body.text);
  check('audience members are offered by first name', P.people(w, 4).filter(x => x.idx !== undefined).length === 4);

  /* clean content is not flagged */
  const clean = P.model(w, { channel: 'email', fields: { subject: 'Trail season runs late', preheader: 'PrimaLoft insulation.', headline: 'Trail season runs late', body: 'Pack layers you can trust and go farther.', cta: 'Gear up', link: 'https://fernway.co/jacket?utm_source=email&utm_medium=email&utm_campaign=trs', imageId: 'scene-snow', alt: 'Person in a jacket walking through snow' } });
  const rc = P.check(clean);
  check('clean email has nothing to fix', rc.fixes === 0, rc.issues.map(x => x.id + '@' + x.device).join());
  const cleanSms = P.model(w, { channel: 'sms', fields: { sms: 'Fernway: Trail season is here. Shop now: {link} Reply STOP to opt out.', link: 'https://fernway.co/shop?utm_source=sms&utm_medium=sms&utm_campaign=x' } });
  check('clean SMS is one segment', P.check(cleanSms).fixes === 0 && cleanSms.sms.info.segments === 1, JSON.stringify(P.check(cleanSms).issues.map(x => x.id)));
  const cleanPush = P.model(w, { channel: 'push', fields: { pushTitle: 'Trail season is here', pushBody: 'Layers for the first cold snap.', link: 'fernway.co/x' } });
  check('clean push has nothing to fix', P.check(cleanPush).fixes === 0, JSON.stringify(P.check(cleanPush).issues.map(x => x.id)));

  /* seeded problems are found */
  function ids(model, dev) { return P.check(model, dev ? { devices: [dev] } : {}).issues.map(x => x.id + (x.device === 'all' ? '' : '@' + x.device)); }
  const long = 'Our biggest trail season sale of the year starts right now, do not miss out on it';
  const e1 = P.model(w, { channel: 'email', fields: { subject: long, preheader: long + ' and more words to fill the line up completely', headline: 'H', body: 'b', cta: 'Go', imageId: 'scene-snow', alt: '', link: 'https://fernway.co/s' }, footer: { unsubscribe: false }, requireUtm: true });
  const i1 = ids(e1);
  check('email: subject cut on phone', i1.includes('subject-cut@phone'), i1.join());
  check('email: preheader cut on phone', i1.includes('preheader-cut@phone'));
  check('email: missing alt', i1.includes('alt-missing'));
  check('email: no unsubscribe', i1.includes('unsubscribe'));
  check('email: link without UTM', i1.includes('utm'), i1.join());
  check('email: "N things to fix on phone"', /\bto fix on phone\b/.test(P.forKind(P.check(e1), 'phone').text) && P.forKind(P.check(e1), 'phone').fixes.length >= 3);
  const e2 = P.model(w, { channel: 'email', fields: { subject: 'Hi', preheader: 'p', headline: 'A very long headline that runs over a few lines on a phone screen for sure', body: new Array(40).join('Pack layers you can trust and go farther. '), cta: 'Go', imageId: 'scene-snow', alt: 'x', link: 'u' }, image: { fluid: false, width: 800 }, theme: { heading: '#1F5C46', logo: { hasDarkVersion: false } } });
  const i2 = ids(e2);
  check('email: CTA below the fold on phone only', i2.includes('cta-fold@phone') && !i2.some(x => x === 'cta-fold@desktop'), i2.join());
  check('email: image too wide on phone', i2.includes('image-wide@phone'), i2.join());
  check('email: low contrast heading in dark mode', i2.includes('contrast-dark'), i2.join());
  check('email: logo vanishes in dark mode', i2.includes('logo-vanishes'));
  const s1 = P.model(w, { channel: 'sms', fields: { sms: 'Fernway: ' + new Array(12).join('Trail season is here, gear up now! ') + '{link}', link: 'fernway.co/jacket' } });
  const si = ids(s1);
  check('sms: more than one segment', si.includes('sms-segments') && s1.sms.info.segments > 1, si.join());
  check('sms: no STOP line', si.includes('stop'));
  const s2 = P.model(w, { channel: 'sms', fields: { sms: 'Fernway: Trail season — it’s here Reply STOP to opt out.', link: '' } });
  check('sms: Unicode characters switch encoding', s2.sms.info.encoding === 'Unicode' && ids(s2).includes('sms-unicode'));
  check('sms: link is shortened', /frn\.to\//.test(s1.sms.text) && s1.sms.savedChars > 0);
  const p1 = P.model(w, { channel: 'push', fields: { pushTitle: 'A very long push title that cannot possibly fit on one line', pushBody: new Array(30).join('word '), link: 'u' } });
  const pi = ids(p1);
  check('push: title and body cut', pi.includes('push-title-cut@ios') && pi.includes('push-body-cut@android'), pi.join());
  const t1 = P.model(w, { channel: 'web', fields: { socialHeadline: 'Hi {city}', socialText: 'x', cta: 'Go', link: 'u' } });
  check('unfilled merge token flagged', ids(t1).includes('merge-token'));
  const nf = P.model(w, { channel: 'email', personId: 'none', fields: { subject: 's', preheader: 'p', headline: 'Hi {first_name}', body: 'b', cta: 'Go', link: 'u' } });
  check('merge token without fallback flagged for a person with no name', ids(nf).includes('merge-fallback'), ids(nf).join());

  /* seeded messages: deterministic, and the campaign hook reports */
  const a = JSON.stringify(P.check(P.model(w, { messageId: msgs[0].id, channel: 'email' })).issues), b = JSON.stringify(P.check(P.model(w, { messageId: msgs[0].id, channel: 'email' })).issues);
  check('check is deterministic', a === b);
  const cc = P.checkCampaign(w, 'c-lhw');
  check('campaign check reports', typeof cc.ok === 'boolean' && cc.total > 0 && typeof cc.summary === 'string', JSON.stringify(cc.summary));
  check('dark simulation: mid-tone brand colour stays, near-black inverts', P.darkColor('#1F5C46') === '#1F5C46' && P.contrast(P.darkColor('#112019'), P.colours({}, 'dark').bg) > 7);
  const dk = P.check(clean).issues.filter(x => /contrast/.test(x.id));
  check('default theme reads in light and dark', dk.length === 0);
  console.log((fails ? 'FAIL' : 'ok') + ': ' + passes + ' passed, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('CRASH', e.stack); process.exit(1); });
