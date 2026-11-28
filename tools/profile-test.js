// Customer view data model (Node, loads like tools/smoke.js). Usage: node tools/profile-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
(async () => {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  vm.runInContext(fs.readFileSync(path.join(root, 'js/views/profile.js'), 'utf8'), ctx, { filename: 'js/views/profile.js' });
  const MC = ctx.MC, PF = MC.profile;
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  let w = MC.store.getState();
  for (let i = 0; i < 400; i++) { w = MC.engine.advance(w); for (let k = 0; k < 20 && MC.missions.hasWork(w); k++) MC.engine.pulse(); }
  w = MC.store.getState();
  check('module and view are registered', !!PF && typeof PF.build === 'function' && typeof MC.views.profile === 'function');
  // masking
  check('addresses are masked', PF.mask('jo.smith@example.com') === 'j•••@e•••.com' && !/smith|example/.test(PF.mask('jo.smith@example.com')));
  check('phone numbers are masked', PF.mask('+1 (555) 010-4477') === '•••• 77' && PF.mask('Maya R.') === 'Maya R.');
  check('already masked stays', PF.mask('j***@gmail.com') === 'j***@gmail.com');
  // every shape
  const P = w.profiles, bad = [];
  let withTouch = 0, noHistory = 0, withEvents = 0, withProg = 0, leaks = 0;
  const kinds = {};
  for (let i = 0; i < P.n; i += (i < 200 ? 1 : 7)) {
    let m;
    try { m = PF.build(w, i); } catch (e) { bad.push(i + ': ' + e.message); continue; }
    if (!m.ok || !m.header || !Array.isArray(m.timeline) || !Array.isArray(m.programs) || !Array.isArray(m.engagement)) { bad.push(i + ' shape'); continue; }
    const H = m.header;
    if (!H.name || !H.contact || H.consent.length !== 4 || !H.consent.every(c => c.label && c.text && ['yes', 'no', 'none', 'resting', 'unsubscribed'].indexOf(c.state) >= 0)) bad.push(i + ' header');
    if (!m.timeline.every(x => x.id && Number.isFinite(x.t) && x.title && ['message', 'activity', 'consent', 'agent'].indexOf(x.kind) >= 0)) bad.push(i + ' timeline item');
    for (let k = 1; k < m.timeline.length; k++) if (m.timeline[k - 1].t < m.timeline[k].t) { bad.push(i + ' order'); break; }
    if (JSON.stringify(m.header).indexOf('@') >= 0) leaks++;
    if (m.timeline.some(x => x.kind === 'message')) withTouch++;
    if (m.timeline.some(x => x.kind === 'activity')) withEvents++;
    if (m.programs.length) withProg++;
    if (!m.timeline.length) noHistory++;
    m.timeline.forEach(x => { kinds[x.kind] = 1; });
    PF.FILTERS.forEach(f => { if (!PF.filter(m.timeline, f[0]).every(x => f[0] === 'all' || x.kind === f[0])) bad.push(i + ' filter ' + f[0]); });
  }
  check('every person builds without crashing, with the right shape', bad.length === 0, bad.slice(0, 5).join(' | '));
  check('the sample has people with messages, events and programs, and people with no history', withTouch > 50 && withEvents > 20 && noHistory > 0 && withProg > 0, JSON.stringify({ withTouch, withEvents, noHistory, withProg }));
  check('no address in any header', leaks === 0);
  check('out of range and bad ids are refused, not thrown', !PF.build(w, -1).ok && !PF.build(w, P.n).ok && !PF.build(w, 1.5).ok && !PF.build(w, NaN).ok);
  // a person with touches: messages carry the campaign and, when it exists, a variant to preview
  let hit = -1; for (let i = 0; i < P.n && hit < 0; i++) if (P.touchC[i * 8] >= 0) hit = i;
  const mh = PF.build(w, hit), msg = mh.timeline.filter(x => x.kind === 'message');
  check('messages carry channel, campaign and a previewable variant', msg.length > 0 && msg.every(x => x.channel && x.campaignId && x.detail) && msg.some(x => x.variant && x.variant.channel === x.channel), JSON.stringify(msg[0]).slice(0, 200));
  // consent changes and rests from the log, and release through the same action
  const before = PF.build(w, hit).header.consent.filter(c => c.state === 'resting').length;
  const r1 = MC.store.dispatch({ type: 'profiles/suppress', payload: { channel: 'email', idx: [hit], untilTick: MC.store.getState().meta.tick + 48 } });
  const m2 = PF.build(MC.store.getState(), hit);
  check('a rest shows as a consent event and as resting', r1.ok && m2.timeline.some(x => x.kind === 'consent' && /Rested from Email/.test(x.title)) && m2.header.consent.find(c => c.channel === 'email').state === (P.consent[hit] & 1 ? (P.unsub[hit] & 1 ? 'unsubscribed' : 'resting') : 'none'), r1.error);
  MC.store.dispatch({ type: 'profiles/release', payload: { channel: 'email', idx: [hit] } });
  check('release shows too', PF.build(MC.store.getState(), hit).timeline.some(x => x.kind === 'consent' && /Released/.test(x.title)));
  // real-style names: a raw address as the display name is never shown
  const w2 = MC.store.getState(); const nm0 = w2.profiles.name[hit];
  w2.profiles.name[hit] = 'private.person@mail.example';
  const mr = PF.build(w2, hit);
  check('a raw address used as a name is masked everywhere', !/private|mail\.example/.test(JSON.stringify(mr.header)), mr.header.name + ' ' + mr.header.contact);
  w2.profiles.name[hit] = nm0;
  // lane E integration: real MC.eligibility (it ships with the core) read through the adapters, and stubs for the failure paths
  const E0 = MC.eligibility;
  if (E0) {
    const nd0 = PF.nextDays(w2, hit, 14), wn0 = PF.whyNot(w2, hit, w2.campaigns.order[0]);
    check('real schedule and explain read through the adapters', nd0 && Array.isArray(nd0.items) && nd0.items.every(m => Number.isFinite(m.day) && m.channel && m.name) && wn0 && wn0.ok && ['yes', 'later', 'no'].indexOf(wn0.verdict) >= 0 && wn0.text && Array.isArray(wn0.reasons), JSON.stringify([nd0 && nd0.items.length, wn0]).slice(0, 300));
    check('unknown campaign and person are answered, not thrown', PF.whyNot(w2, hit, 'nope').ok === false && PF.nextDays(w2, -5) === null);
  }
  MC.eligibility = { schedule: () => ({ ok: true, sentence: 'Two planned.', collisions: [{}], days: [{ day: 3, level: 'over', messages: [{ day: 3, channel: 'email', name: 'Welcome', hour: 10 }, { day: 3, channel: 'sms', name: 'Restock', shifted: 'plan' }] }] }),
    explain: () => ({ ok: true, verdict: 'no', headline: 'They will not get it: cap.', reasons: [{ id: 'caps', label: 'Caps', pass: false, checked: true, text: 'Over the cap.' }, { id: 'x', pass: true, checked: false, text: '' }] }) };
  const nd = PF.nextDays(w2, hit, 14), wn = PF.whyNot(w2, hit, 'c-wel');
  check('schedule and explain adapters read the documented shapes', nd && nd.items.length === 2 && nd.items[0].day === 3 && nd.items[0].crowded && nd.items[1].shifted && nd.over === 1 && wn && wn.ok && !wn.will && wn.reasons.length === 1 && wn.text === 'They will not get it: cap.', JSON.stringify([nd && nd.items.length, wn]));
  MC.eligibility = { schedule: () => { throw new Error('x'); }, explain: () => { throw new Error('x'); } };
  check('a failing eligibility call does not crash the page model', PF.nextDays(w2, hit) === null && PF.whyNot(w2, hit, 'c-wel').ok === false);
  delete MC.eligibility;
  check('next 14 days and why-not are hidden without MC.eligibility', PF.nextDays(w2, hit) === null && PF.whyNot(w2, hit, 'c-wel') === null);
  MC.eligibility = E0; if (!E0) delete MC.eligibility;
  check('page link', PF.href(12) === '#audiences/profile/12');
  console.log(fails ? fails + ' FAILED, ' + passes + ' passed' : 'profile-test: ' + passes + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('CRASH', e.stack); process.exit(1); });
