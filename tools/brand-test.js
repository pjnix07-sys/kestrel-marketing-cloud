// Brand book and brand scoring tests (Node, loads like tools/content-test.js). Usage: node tools/brand-test.js
// Covers Phase 5 lane J: the book surfaces the old CP.VOICE / DEFAULT_CLAIMS, edits are logged and undoable and feed the copy
// checks, scores name the failing rule with a suggested edit, expired claims fail, required wording is found, compare lines up.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/'));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
function act(MC, type, payload, by) { return MC.catalog.dispatchUser(MC.store.getState(), { type, payload, by }); }

(async () => {
  const MC = load();
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  let w = MC.store.getState(), B = MC.brand, CP = MC.copy;

  /* ---- the book shows what was hidden ---- */
  let book = B.get(w);
  check('book has the voice pillars from the old hidden list', book.pillars.length === CP.VOICE.pillars.length && book.pillars[0].title === CP.VOICE.pillars[0].title);
  check('book has the do and don\'t pairs', book.pairs.length === CP.VOICE.pairs.length && book.pairs[0].doText === CP.VOICE.pairs[0].doText);
  check('claims carry source, owner and expiry', book.claims.length >= 3 && book.claims.every(c => c.source && c.owner) && book.claims.some(c => c.expiry));
  check('required wording is seeded', book.disclaimers.length >= 1);
  check('book starts unconfirmed (one decision to make)', book.confirmed === false);
  check('no slice before the first edit', !w.brandBook);
  for (let i = 0; i < 480; i++) MC.engine.advance(MC.store.getState());   // day 20: the sample is mid-November
  w = MC.store.getState();
  const exp = B.expiring(w);
  check('the claim expiring within 30 days is flagged', exp.length === 1 && exp[0].claim.id === 'field-tested' && exp[0].st.state === 'soon', JSON.stringify(exp.map(x => [x.claim.id, x.st])));

  /* ---- scoring ---- */
  const good = { channel: 'sms', offer: 'none', fields: { sms: 'Frost is coming, {first_name|there}. Fresh gear for the trail is in. Reply STOP to opt out.' } };
  const rg = B.score(w, good);
  check('clean copy scores high', rg.score >= 85 && rg.failing.length === 0, JSON.stringify(rg.failing.map(f => f.id)));
  const bad = { channel: 'sms', offer: 'none', fields: { sms: 'CHEAP jackets, guaranteed! Our team says act now. Reply STOP to opt out.' } };
  const rb = B.score(w, bad);
  check('banned words fail with a rule and a suggested edit', rb.failing.some(f => f.id === 'banned' && f.status === 'fail') && rb.suggested.length > 0 && rb.suggested[0].value !== bad.fields.sms, JSON.stringify(rb.failing.map(f => f.id)));
  check('bad copy scores lower', rb.score < rg.score - 20, rb.score + ' vs ' + rg.score);
  check('preferred word suggestion', rb.failing.some(f => f.id === 'preferred') && rb.suggested.some(s => /crew/.test(s.value)), JSON.stringify(rb.suggested));
  check('lines are scored four ways', rb.lines.length === 1 && ['brand', 'claims', 'readability', 'length'].every(k => typeof rb.lines[0][k] === 'number'));
  check('the bad line has a lower brand score and an edit', rb.lines[0].brand < 60 && rb.lines[0].edit && rb.lines[0].issues.length >= 2, JSON.stringify(rb.lines[0].issues));
  const claim = { channel: 'push', offer: 'none', fields: { pushTitle: 'Waterproof to 10,000m', pushBody: 'The best jacket ever made is back.' } };
  const rc = B.score(w, claim);
  check('unbacked claims fail', rc.failing.some(f => f.id === 'claims') && rc.claims < 100 && rc.lines.some(l => l.claims < 100), JSON.stringify(rc.failing.map(f => f.id)));
  const ok = { channel: 'push', offer: 'none', fields: { pushTitle: 'Warm for the first frost', pushBody: 'PrimaLoft insulation, field-tested by the Fernway crew.' } };
  check('an approved claim is not flagged', !B.score(w, ok).failing.some(f => f.id === 'claims'));
  const dis = { channel: 'email', offer: 'pct25', fields: { subject: 'Take 25% off the trail', preheader: 'Through Friday', headline: 'Take 25% off', body: 'Take 25% off through Friday. Shop the gear you need.', cta: 'Shop now' } };
  const rd = B.score(w, dis);
  check('missing required wording is found, with a fix', rd.failing.some(f => f.id === 'disclaimer') && rd.suggested.some(s => /gift cards/.test(s.value)), JSON.stringify(rd.failing.map(f => f.id)));
  const dis2 = Object.assign({}, dis, { fields: Object.assign({}, dis.fields, { body: dis.fields.body + ' Excludes gift cards.' }) });
  check('with the wording present it passes', !B.score(w, dis2).failing.some(f => f.id === 'disclaimer'));
  check('same input, same score', JSON.stringify(B.score(w, bad)) === JSON.stringify(B.score(w, bad)));

  /* ---- every sample variant scores without throwing, and ids stay deterministic ---- */
  const vs = Object.values(w.variants.byId);
  let n = 0; for (const v of vs) { const r = B.score(w, v); if (typeof r.score === 'number' && r.score >= 0 && r.score <= 100) n++; }
  check('every variant scores in 0..100', n === vs.length, n + '/' + vs.length);

  /* ---- edits are logged, undoable, and feed the checks ---- */
  let r = act(MC, 'brand/update', { patch: { voiceNote: 'x'.repeat(401) } });
  check('long voice note rejected', !r.ok);
  r = act(MC, 'brand/update', { patch: { nope: 1 } });
  check('unknown field rejected', !r.ok);
  r = act(MC, 'brand/update', { patch: { claims: [{ id: 'a', text: 'Bad', expiry: 'soon' }] } });
  check('bad expiry rejected', !r.ok);
  r = act(MC, 'brand/update', { patch: { claims: book.claims.concat([{ id: 'ul', text: 'Ships from Bend, Oregon', source: 'Warehouse list', owner: 'Dana Whitfield', expiry: '' }]) } }, 'content');
  check('content lead can\'t change claims (legal does)', !r.ok && /role/i.test(r.error || ''), r.error);
  r = act(MC, 'brand/update', { patch: { claims: book.claims.concat([{ id: 'ul', text: 'Ships from Bend, Oregon', source: 'Warehouse list', owner: 'Dana Whitfield', expiry: '' }]) } }, 'legal');
  check('legal adds an approved claim', r.ok, r.error);
  w = MC.store.getState();
  check('slice is saved and versioned', w.brandBook && w.brandBook.ver === 1 && B.get(w).claims.length === book.claims.length + 1);
  check('the approved claims reach the copy checks', w.guardrails.brand.claims.length === book.claims.length + 1 && w.guardrails.brand.claims.some(c => c.id === 'ul'));
  r = act(MC, 'brand/update', { patch: { confirmed: true } });
  check('confirm is one logged action', r.ok && MC.store.getState().brandBook.confirmed === true && MC.store.getState().brandBook.confirmedTick !== undefined);
  check('it is described in plain words', /confirmed how your brand sounds/.test(MC.catalog.get('brand/update').describe(w, { patch: { confirmed: true } })));
  const inv = MC.catalog.get('brand/update').inverse(MC.store.getState(), { patch: { pillars: [{ id: 'z', title: 'Z' }], confirmed: true } });
  check('the inverse restores the previous values', inv.length === 1 && inv[0].payload.patch.pillars.length === B.get(MC.store.getState()).pillars.length && inv[0].payload.patch.confirmed === true);
  r = act(MC, 'brand/update', { patch: { pillars: [{ id: 'p1', title: 'Short', text: 'Be short.' }] } });
  check('pillars edit', r.ok && B.get(MC.store.getState()).pillars.length === 1);
  /* expired claims drop out of the checks */
  r = act(MC, 'brand/update', { patch: { claims: [{ id: 'old', text: 'Free returns within 60 days', source: 'old policy', owner: 'Dana', expiry: '2026-11-01' }] } }, 'legal');
  w = MC.store.getState();
  check('expired claim leaves the live list', r.ok && B.liveClaims(w).length === 0 && w.guardrails.brand.claims.length === 0 && B.claimState(B.get(w).claims[0], w).state === 'expired');
  const rexp = B.score(w, { channel: 'sms', offer: 'none', fields: { sms: 'Free returns within 60 days. Reply STOP to opt out.' } });
  check('copy using an expired claim fails', rexp.failing.some(f => f.id === 'expired' && f.status === 'fail'), JSON.stringify(rexp.failing.map(f => f.id)));

  /* ---- the agent's draft ---- */
  const d = B.draft(w);
  check('draft returns a book and evidence', d.book && Array.isArray(d.book.pairs) && d.evidence.length >= 1 && d.book.confirmed === false);
  const d1 = JSON.stringify(B.draft(w));
  check('draft is deterministic', d1 === JSON.stringify(B.draft(w)));

  /* ---- compare ---- */
  const cmp = B.compare(w, [good, bad]);
  check('compare returns one result per variant and a best', cmp.items.length === 2 && cmp.best === 0 && cmp.fields[0] === 'sms');

  /* ---- replay ---- */
  const MC2 = load(); await MC2.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false }); for (let i = 0; i < 480; i++) MC2.engine.advance(MC2.store.getState());
  const lg = MC.store.getState().log.filter(e => /^brand\//.test(e.type));
  check('four brand actions logged', lg.length >= 4, lg.length);
  lg.forEach(e => MC2.catalog.dispatchUser(MC2.store.getState(), { type: e.type, payload: e.payload, by: e.by || null }));
  check('replayed slice matches', MC2.util.digest(MC2.store.getState().brandBook) === MC.util.digest(MC.store.getState().brandBook));

  console.log(fails ? fails + ' failed, ' + passes + ' passed' : 'brand: all ' + passes + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
