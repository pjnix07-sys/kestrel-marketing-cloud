// Round 6 lane F tests (Node): history counts read live, one content count, the campaign sentence's offer (golden cases), "How did you get this?" figures.
// Usage: node tools/r6f-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/'));
srcs.push('js/studio/model.js', 'js/studio/agent.js', 'js/studio/render.js', 'js/studio/lint.js');
const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Int8Array, Float32Array, Map, Set, Promise, WeakMap };
ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
let fails = 0, n = 0;
const check = (name, ok, d) => { n++; if (!ok) { fails++; console.log('FAIL', name, d === undefined ? '' : d); } };
(async () => {
  const MC = ctx.MC, B = MC.cbrief, X = MC.metrics;
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const W = () => MC.store.getState(), w0 = W();

  /* 1. history lines that carry a count read it live; stored text states its date */
  const m = w0.missions.byId['m-lhw'], found = m.log.filter(b => b.live && b.live.k === 'aud');
  check('seeded "Found" line carries a live audience figure', found.length === 1 && found[0].live.sid === 's-lapsed', JSON.stringify(found.map(b => b.live)));
  check('its stored text states its date ("743 on Dec 5"-style), never "today"', /^Found the lapsed hikers: [\d,]+ on [A-Z][a-z]{2} \d+; /.test(found[0].text) && !/today/.test(found[0].text), found[0].text);
  const live = X.beatText(w0, found[0]), au = X.audience(w0, 's-lapsed', { channel: 'email' });
  check('beatText reads MC.metrics.audience today', live === 'Found the lapsed hikers: ' + MC.fmt.num(au.size) + ' today; ' + MC.fmt.num(au.reachable) + ' (' + MC.fmt.pct(au.reachable / au.size, 0) + ') can be reached by email.', live);
  check('the seeded stored figure is the same definition as the live one (no 743 vs 685)', found[0].text.indexOf(MC.fmt.num(au.size)) >= 0, found[0].text + ' | ' + au.size);
  const sel = MC.select.missions ? null : null; void sel;
  const view = MC.select.missionView ? MC.select.missionView(w0, 'm-lhw') : null;
  const bvText = view && view.beats ? view.beats.map(b => b.text).join('\n') : null;
  check('the goal view (select.missionView) shows the live line', bvText === null || bvText.indexOf('Found the lapsed hikers: ' + MC.fmt.num(au.size) + ' today') >= 0, bvText && bvText.slice(0, 300));
  const bfe = w0.missions.byId['m-bfe'], f2 = bfe.log.filter(b => b.live && b.live.k === 'aud')[0];
  check('the second goal’s "Found" line is live too and keeps its tail sentence', f2 && /They get first access\.$/.test(X.beatText(w0, f2)) && /today; /.test(X.beatText(w0, f2)), f2 && X.beatText(w0, f2));
  const wv = m.log.filter(b => b.live && b.live.k === 'wave')[0];
  check('"Wave 1 is ..." reads the campaign as it stands', wv && /^Wave 1 is “Lapsed Hiker Win-back”: /.test(X.beatText(w0, wv)) && X.beatText(w0, wv).indexOf(MC.fmt.money(w0.campaigns.byId['c-lhw'].budget.total)) >= 0, wv && X.beatText(w0, wv));
  // a beat with no live figure is returned as stored
  check('a plain beat is unchanged', X.beatText(w0, m.log[0]) === m.log[0].text);
  // a live goal created now writes dated text plus a live figure (replay-safe: the figure is derived, not stored)
  const cr = MC.missions.createSync('Win back 300 lapsed hikers before Dec 28 without discounting more than 15%', W());
  check('createSync still works', !!cr, cr && cr.error);

  /* 2. one content count */
  const S = MC.library.summary(w0), items = MC.library.items(w0), ship = MC.library.fold(items.filter(i => !MC.library.isPart(i)));
  check('library summary: ship = folded things, parts counted apart', S.ship === ship.length && S.parts === items.filter(MC.library.isPart).length && S.ship > 0 && S.ship < MC.metrics.messages(w0).messages, JSON.stringify(S));
  check('library summary sentence says the count once and names campaigns and review', new RegExp('^' + S.ship + ' things you ship, in ' + S.campaigns + ' campaigns?(, \\d+ in review)?\\.$').test(S.text), S.text);
  const pa = MC.pageAgents && MC.ask ? null : null; void pa;

  /* 4. the campaign sentence: any "N% off" within the margin guardrail is an offer (golden cases) */
  const P = (t) => B.parse(t, w0);
  const g = (t) => { const r = P(t); return { offer: r.patch.offer || null, pct: r.patch.offerPct || null, said: r.said.filter(x => /% off|free shipping|free gift/.test(x)), q: r.question }; };
  const eq = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got) + ' != ' + JSON.stringify(want));
  eq('15% off is the 15% tier', g('Weekend sale by email, 15% off, $2k'), { offer: 'pct15', pct: 15, said: ['15% off'], q: null });
  eq('25% off is the 25% tier', g('Weekend sale by email, 25% off, $2k'), { offer: 'pct25', pct: 25, said: ['25% off'], q: null });
  const t20 = g('Weekend sale by email, 20% off, $2k');
  check('20% off is an offer; it is planned at the nearest depth and says so', t20.offer === 'pct25' && t20.pct === 20 && /^20% off \(planned as 25% off/.test(t20.said[0]) && t20.q === null, JSON.stringify(t20));
  const t10 = g('Flash sale by text, 10 percent off, $1k');
  check('"10 percent off" is an offer (planned as 15%)', t10.offer === 'pct15' && t10.pct === 10 && /^10% off \(planned as 15% off/.test(t10.said[0]), JSON.stringify(t10));
  check('"a 12% discount" is an offer', g('Spring sale by email with a 12% discount, $2k').pct === 12);
  check('"take 5% off" is an offer', g('take 5% off boots by email $500').pct === 5);
  const t40 = P('Big sale by email, 40% off, $3k');
  check('40% off breaks the margin floor: not set, one question names the deepest that fits', !t40.patch.offer && !t40.patch.offerPct && /^40% off takes the margin to \d+%, below your 30% floor\. Up to 2\d% off fits\./.test(t40.question || ''), JSON.stringify([t40.patch.offer, t40.question]));
  check('the guardrail question wins over the budget question', /margin/.test(P('Big sale by email, 40% off').question || ''));
  check('"15% holdout" is never an offer', !P('Launch sale by email $2k, 15% holdout, start with 10% first').patch.offer && P('Launch sale by email $2k, 15% holdout, start with 10% first').patch.holdoutPct === 15);
  check('"25% of customers" is not an offer', !P('email 25% of customers $1k').patch.offer);
  eq('free shipping still works', g('Free shipping weekend by email, $2k'), { offer: 'freeship', pct: null, said: ['free shipping'], q: null });
  eq('a free gift still works', g('Free gift with purchase, email, $2k'), { offer: 'gift', pct: null, said: ['a free gift'], q: null });
  check('a percent beats free shipping when both are said', g('Free shipping and 15% off by email $2k').offer === 'pct15');
  check('transactional messages carry no offer', !P('order confirmation email with 10% off next order $100').patch.offer);
  check('parse stays pure', JSON.stringify(P('Weekend sale by email, 20% off, $2k')) === JSON.stringify(P('Weekend sale by email, 20% off, $2k')));
  const og = B.offerGuard(w0, 15, null);
  check('offerGuard: 15% fits and is exact, deepest is the largest whole percent that fits', og.ok && og.exact && og.tier === 'pct15' && B.offerGuard(w0, og.deepest, null).ok && !B.offerGuard(w0, og.deepest + 1, null).ok, JSON.stringify(og));

  /* 5. "How did you get this?" */
  const E = MC.explain, ok = (name, spec, re) => { const f = E.figure(w0, spec); check(name, !!f && re.test(f.text + ' ' + f.steps.join(' ')), f && f.text); return f; };
  const fa = ok('explain audience: definition, the live size and reachable', { k: 'audience', id: 's-lapsed', ch: 'email' }, new RegExp(MC.fmt.num(au.size) + ' people match .*; ' + MC.fmt.num(au.reachable) + ' of them agreed to get email'));
  check('explain audience: accessible name is "N people, R reachable by email, how was this counted?"', fa.name === MC.fmt.num(au.size) + ' people, ' + MC.fmt.num(au.reachable) + ' reachable by email, how was this counted?', fa.name);
  check('explain audience: links to the audience', fa.link.route === 'audiences' && fa.link.focus.segmentId === 's-lapsed');
  const mr = X.mission(w0, 'm-lhw');
  const fg = ok('explain goal value: the definition and the live value', { k: 'goal', id: 'm-lhw', part: 'value' }, new RegExp('win-back is someone who had not ordered in 120 days.*' + MC.fmt.num(mr.value) + ' of 400'));
  check('explain goal value: name', fg.name === MC.fmt.num(mr.value) + ' win-backs, how was this counted?', fg.name);
  const ff = ok('explain forecast: says the same forecast Home shows', { k: 'goal', id: 'm-lhw', part: 'forecast' }, new RegExp('heading for ' + MC.fmt.num(mr.forecast.value) + ' of 400'));
  check('explain forecast: links to the campaign', ff.link.route === 'campaigns' && ff.link.focus.id === 'c-lhw');
  const rv = X.revenue(w0);
  ok('explain revenue earned', { k: 'rev', part: 'earned' }, new RegExp(MC.fmt.money(rv.earned, { compact: true }).replace('$', '\\$') + ' ordered'));
  ok('explain revenue credited to goals', { k: 'rev', part: 'goals' }, /credited to the campaigns your goals run|to the campaigns your goals run/);
  const cm = X.campaign(w0, 'c-lhw');
  ok('explain campaign orders', { k: 'conv', id: 'c-lhw' }, new RegExp('^Orders from clicks .*' + MC.fmt.num(cm.conversions) + ' orders'));
  check('explain: an unknown figure is null, not a crash', E.figure(w0, { k: 'audience', id: 'nope' }) === null && E.figure(w0, { k: 'wat' }) === null && E.figure(null, {}) === null);
  const res = E.result(w0, { k: 'audience', id: 's-lapsed', ch: 'email' }), cl = MC.threads.clean(res);
  check('explain result is a valid thread result (text, steps, one link)', cl.text.length > 40 && cl.steps.length >= 3 && cl.parts.length === 1 && cl.parts[0].type === 'link', JSON.stringify(cl).slice(0, 200));
  check('explain is deterministic', JSON.stringify(E.result(w0, { k: 'goal', id: 'm-lhw', part: 'value' })) === JSON.stringify(E.result(w0, { k: 'goal', id: 'm-lhw', part: 'value' })));
  // only the thread turn is written
  const before = W().log.length, sp = MC.threads.speak({ route: 'home', object: null, part: '', label: 'Home' }, 'analyst', cl);
  const kinds = W().log.slice(before).map(a => a.type);
  check('saying it writes only thread actions', sp.ok && kinds.length >= 1 && kinds.every(t => /^thread\//.test(t)), kinds.join());

  console.log(fails ? 'FAILED ' + fails + ' of ' + n : 'r6f-test: all ' + n + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FATAL', e && e.stack || e); process.exit(1); });
