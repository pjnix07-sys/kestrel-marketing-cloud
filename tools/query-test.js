// Audience query language tests (Node, loads like tools/segments-test.js). Usage: node tools/query-test.js
// Phase 7 lane N5 (F4): parse and print round-trip with the builder's rules, plain-language errors with a position, the readback sentence,
// sampled people, snippets as logged actions, and determinism. Every rule below is also a rule the builder can hold.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => /^js\/(core|agents|ai)\//.test(s));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float32Array, Map, Set, Promise, WeakMap };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }

(async () => {
  const MC = load();
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const w = () => MC.store.getState(), Q = MC.query, S = MC.segments;
  check('query module loaded', !!Q && typeof Q.parse === 'function');
  const seg0 = w().segments.byId[w().segments.order[0]], seg1 = w().segments.byId[w().segments.order[1]];
  const camp = w().campaigns.byId[w().campaigns.order[0]];

  /* ---- builder rule -> text -> same rule ---- */
  const rules = [
    { op: 'all', items: [{ attr: 'orders', cmp: 'gte', value: 2 }] },
    { op: 'all', items: [{ attr: 'lastOrderDays', cmp: 'gt', value: 120 }, { attr: 'spend', cmp: 'gte', value: 300 }] },
    { op: 'any', items: [{ attr: 'region', cmp: 'in', value: [S.attr('region').values[0].value, S.attr('region').values[1].value] }, { attr: 'tier', cmp: 'notIn', value: [S.attr('tier').values[0].value] }] },
    { op: 'all', items: [{ attr: 'prop', cmp: 'gte', value: 0.4 }, { attr: 'canEmail', cmp: 'is', value: true }, { attr: 'canSms', cmp: 'is', value: false }] },
    { op: 'all', items: [{ attr: 'ev:ordered', cmp: 'within', value: 30 }, { attr: 'ev:opened', cmp: 'notWithin', value: 14, channel: 'email' }, { attr: 'ev:clicked', cmp: 'never', channel: 'sms' }] },
    { op: 'all', items: [{ attr: 'ev:ordered', cmp: 'between', value: [30, 90] }, { attr: 'ev:received', cmp: 'within', value: 7, channel: 'any' }] },
    { op: 'all', items: [{ attr: 'age', cmp: 'between', value: [25, 44] }, { op: 'any', items: [{ attr: 'visits30', cmp: 'gte', value: 3 }, { attr: 'aov', cmp: 'lt', value: 80 }] }] },
    { op: 'all', items: [{ attr: 'inSegment', cmp: 'notIn', value: [seg0.id] }, { attr: 'inSegment', cmp: 'in', value: [seg0.id, seg1.id] }] },
    { op: 'all', items: [{ attr: 'journey', cmp: 'enteredNoOrder', value: camp.id }, { attr: 'journey', cmp: 'notEntered', value: camp.id }] },
    { op: 'all', items: [{ attr: 'bestHr', cmp: 'between', value: [17, 21] }, { attr: 'engRate', cmp: 'gte', value: 0.35 }, { attr: 'ltv', cmp: 'gte', value: 480 }] }
  ];
  rules.forEach((r, k) => {
    const pr = Q.print(r, w());
    const back = Q.parse(pr.text, w());
    check('round trip ' + k + ' parses', back.ok, pr.text + ' :: ' + JSON.stringify(back.errors));
    if (!back.ok) return;
    check('round trip ' + k + ' is the same definition', JSON.stringify(back.rule) === JSON.stringify(Q.canon(r)), pr.text + '\n' + JSON.stringify(back.rule) + '\n' + JSON.stringify(Q.canon(r)));
    check('round trip ' + k + ' validates', S.validate(back.rule).length === 0);
    // text -> rule -> text is stable too
    check('text is stable ' + k, Q.print(back.rule, w()).text === pr.text, pr.text);
    // and means the same people
    check('same people ' + k, S.evaluate(w(), back.rule).count === S.evaluate(w(), r).count);
  });

  /* ---- hand-written text, including precedence and synonyms ---- */
  let p = Q.parse('orders >= 2 and region = ' + S.attr('region').values[0].label + ' or spend > $500', w());
  check('and binds tighter than or', p.ok && p.rule.op === 'any' && p.rule.items.length === 2 && p.rule.items[0].op === 'all' && p.rule.items[1].attr === 'spend', JSON.stringify(p));
  p = Q.parse('NOT ordered WITHIN 30 days AND last_order_days > 60', w());
  check('keywords are not case sensitive', p.ok && p.rule.items[0].cmp === 'notWithin' && p.rule.items[1].cmp === 'gt', JSON.stringify(p));
  p = Q.parse('ordered in the last 45 days', w());
  check('"in the last N days" is within', p.ok && p.rule.items[0].cmp === 'within' && p.rule.items[0].value === 45, JSON.stringify(p));
  p = Q.parse('can_email and not can_sms', w());
  check('bare yes/no names', p.ok && p.rule.items[0].value === true && p.rule.items[1].value === false, JSON.stringify(p));
  p = Q.parse('propensity >= 40% and churn_risk < 0.2', w());
  check('percent and decimal both read', p.ok && Math.abs(p.rule.items[0].value - 0.4) < 1e-9 && p.rule.items[1].value === 0.2, JSON.stringify(p));
  p = Q.parse('', w());
  check('empty text is everyone', p.ok && p.rule.items.length === 0);
  p = Q.parse('((orders >= 2))', w());
  check('extra brackets flatten', p.ok && p.rule.items.length === 1 && p.rule.items[0].attr === 'orders', JSON.stringify(p));

  /* ---- plain-language errors with a position ---- */
  const bad = [
    ['regon is ' + S.attr('region').values[0].label, /region/, 'misspelt name suggests the real one'],
    ['region is Atlantis', /Pick from/, 'unknown value lists the choices'],
    ['orders >=', /number/, 'missing number'],
    ['orders >= 2 and', /needs another condition/, 'dangling and'],
    ['(orders >= 2', /never closed/, 'open bracket'],
    ['orders >= 2)', /closing bracket/, 'stray bracket'],
    ['ordered within', /number/, 'missing days'],
    ['ordered within 900 days', /1 to 730/, 'window too long'],
    ['orders is yes', /number/, 'type mismatch'],
    ['spend >= 5%', /percentage/, 'percent on a money field'],
    ['prop >= 40', /percentage/, 'percentage written as a whole number'],
    ['in audience "Nope nope"', /no audience called/, 'unknown audience'],
    ['journey "Nope nope" entered', /no campaign or journey/, 'unknown journey'],
    ['ordered email within 7 days', /Orders don.t have a channel/, 'channel on orders'],
    ['age between 50 and 20', /starts after it ends/, 'backwards range'],
    ['orders >= 2 @@', /can.t read/, 'stray character'],
    ['@nothing', /no saved snippet/, 'unknown snippet'],
    ['"unclosed', /never closed/, 'open quote'],
    ['orders >= 2 spend >= 3', /Join conditions/, 'missing joiner']
  ];
  bad.forEach(([text, re, why]) => {
    const r = Q.parse(text, w());
    check('error: ' + why, !r.ok && r.errors.length === 1 && re.test(r.errors[0].message) && typeof r.errors[0].start === 'number' && r.errors[0].end >= r.errors[0].start, text + ' => ' + JSON.stringify(r));
  });
  const near = Q.parse('regon is West', w());
  check('misspelling comes with a fix', !near.ok && near.errors[0].fix && near.errors[0].fix.replace === 'region', JSON.stringify(near));
  check('error position points at the word', near.errors[0].start === 0 && near.errors[0].end === 5);

  /* ---- readback and samples ---- */
  const rb = Q.readback(w(), rules[1]);
  check('readback is one sentence with the count', rb.errors.length === 0 && /^People matching: /.test(rb.sentence) && rb.sentence.indexOf(String(rb.count)) > 0 && rb.count === S.evaluate(w(), rules[1]).count, rb.sentence);
  check('readback of nothing says everyone', /^Everyone/.test(Q.readback(w(), { op: 'all', items: [] }).sentence));
  const sm = Q.sample(w(), rules[0], 6);
  check('sample is real people from the rule', sm.people.length === Math.min(6, sm.count) && sm.people.every(x => S.compile(rules[0], w())(x.idx)));
  check('sample never shows a raw address', sm.people.every(x => !/@[a-z]/i.test(x.label) || /•/.test(x.label)));
  check('vocabulary lists names with examples', Q.vocabulary(w()).length > 15 && Q.vocabulary(w()).every(v => v.example && v.name));

  /* ---- snippets are logged actions and expand where used ---- */
  const dispatch = (type, payload) => MC.store.dispatch({ type, payload });
  let r = dispatch('snippet/save', { name: 'lapsed_buyers', text: 'orders >= 1 and last_order_days > 120' });
  check('snippet saves', r.ok, r.error);
  r = dispatch('snippet/save', { name: 'Bad Name', text: 'orders >= 1' });
  check('snippet name rule', !r.ok && /lowercase/.test(r.error), r.error);
  r = dispatch('snippet/save', { name: 'broken', text: 'orders >=' });
  check('snippet must parse', !r.ok && /doesn.t read as a query/.test(r.error), r.error);
  p = Q.parse('@lapsed_buyers and can_email', w());
  check('snippet expands in place', p.ok && p.rule.items.length === 3 && p.rule.items[0].attr === 'orders' && p.rule.items[2].attr === 'canEmail', JSON.stringify(p));
  check('snippet result counts like the inline text', S.evaluate(w(), p.rule).count === S.evaluate(w(), Q.parse('orders >= 1 and last_order_days > 120 and can_email', w()).rule).count);
  check('snippet is in the world and the log', w().snippets.list.length === 1 && w().log.some(e => e.type === 'snippet/save'));
  const lenBefore = w().snippets.list.length;
  r = dispatch('snippet/save', { name: 'lapsed_buyers', text: 'orders >= 3' });
  check('saving the same name replaces it', r.ok && w().snippets.list.length === lenBefore && w().snippets.list[0].text === 'orders >= 3');
  const inv = MC.catalog.inverse(w(), { type: 'snippet/save', payload: { name: 'lapsed_buyers', text: 'orders >= 4' } });
  check('snippet change has an inverse', inv.length === 1 && inv[0].payload.text === 'orders >= 3');
  r = dispatch('snippet/remove', { name: 'lapsed_buyers' });
  check('snippet removes', r.ok && w().snippets.list.length === 0);
  p = Q.parse('@lapsed_buyers', w());
  check('removed snippet is an error', !p.ok);

  /* ---- a query saves as a segment through the normal action ---- */
  p = Q.parse('orders >= 2 and can_email', w());
  r = dispatch('segment/create', { segment: { name: 'Query test', rule: p.rule } });
  check('a parsed rule saves as a segment', r.ok, r.error);
  const sid = r.created && r.created[0];
  check('saved segment prints back to the same text', Q.print(w().segments.byId[sid].rule, w()).text === Q.print(p.rule, w()).text);

  /* ---- replay-from-log determinism (same actions, same digest) ---- */
  const d1 = MC.replay.digestWorld(w()).state;
  const MC2 = load(); await MC2.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const lg = w().log.slice(); for (const e of lg) { const x = MC2.catalog.dispatchUser(MC2.store.getState(), { type: e.type, payload: e.payload, by: e.by || null }); if (!x.ok) check('replay applies ' + e.type, false, x.error); }
  check('same actions give the same snippet state', JSON.stringify(MC2.store.getState().snippets) === JSON.stringify(w().snippets));

  console.log((fails ? 'FAILED ' : 'ok ') + passes + ' checks passed' + (fails ? ', ' + fails + ' failed' : ''));
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
