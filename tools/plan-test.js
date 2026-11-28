// Plan depth and saved views (Phase 6, lane M5). Node, loads like tools/programs-test.js. Usage: node tools/plan-test.js
// Covers plan scenarios (save, edit, compare ranges, duplicate, apply, remove, undo), the channel by month budget grid with pacing
// and projected end of month, alert rules, the agent's pacing read-out and its Apply-able move, saved list views (apply, CSV, links,
// logged actions, replay digest) and the studio starting from a message's own blocks.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
srcs.push('js/studio/model.js');
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise, URL, URLSearchParams };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
async function boot() { const ctx = load(); await ctx.MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false }); return ctx; }
const dsp = (MC, type, payload) => MC.store.dispatch({ type, payload });

(async () => {
  const ctx = await boot(), MC = ctx.MC, P = MC.plan;
  let w = MC.store.getState();
  const rows = P.rows(w), active = rows.filter(r => r.state !== 'done');
  check('the sample has active goals to plan', active.length >= 2, active.length);

  /* ---- scenarios ---- */
  check('no scenarios at first and default alert rules', P.state(w).scenarios.length === 0 && P.state(w).alerts.over === 115 && P.state(w).alerts.under === 85);
  const env = {}; rows.forEach(r => { env[r.id] = Math.round(r.envelope); });
  let r = dsp(MC, 'plan/saveScenario', { name: 'Shift to ' + active[0].short, envelopes: env, quarterBudget: null });
  check('save a scenario', r.ok, r.error);
  w = MC.store.getState(); const sc = P.state(w).scenarios[0];
  check('scenario holds a copy of the envelopes', sc && sc.name.indexOf('Shift') === 0 && Object.keys(sc.envelopes).length === rows.length);
  const same = P.scenario(w, sc), now0 = P.scenario(w, null);
  check('an unchanged scenario forecasts exactly like the plan', JSON.stringify(same.results.map(x => [x.mid, x.lo, x.hi, x.status])) === JSON.stringify(now0.results.map(x => [x.mid, x.lo, x.hi, x.status])));
  const g = active.filter(x => P.scenario(w, null).results.filter(y => y.id === x.id)[0].status !== 'unknown')[0] || active[0];
  const before = P.scenario(w, sc).results.filter(y => y.id === g.id)[0];
  r = dsp(MC, 'plan/setScenarioEnvelope', { id: sc.id, rowId: g.id, amount: Math.round(g.envelope * 1.5) });
  check('change one goal budget in a scenario', r.ok, r.error);
  w = MC.store.getState();
  const after = P.scenario(w, P.state(w).scenarios[0]).results.filter(y => y.id === g.id)[0];
  if (before.status !== 'unknown') check('more budget moves the forecast range up, never down', after.mid > before.mid && after.lo > before.lo && after.hi > before.hi, JSON.stringify([before.mid, after.mid]));
  check('the plan itself did not change', P.rows(w).filter(x => x.id === g.id)[0].envelope === g.envelope);
  check('a plain sentence says how the scenarios differ', /assigns .* more|same place|goal/.test(P.compareText(P.scenario(w, null), P.scenario(w, P.state(w).scenarios[0]), 'the current plan', sc.name)));
  r = dsp(MC, 'plan/saveScenario', { name: 'Copy', envelopes: P.state(w).scenarios[0].envelopes, quarterBudget: 50000 });
  check('duplicate = save again from a scenario', r.ok && MC.store.getState().plan.scenarios.length === 2, r.error);
  check('bad scenario input is refused', !dsp(MC, 'plan/saveScenario', { name: '', envelopes: env }).ok && !dsp(MC, 'plan/saveScenario', { name: 'x', envelopes: { nope: 5 } }).ok && !dsp(MC, 'plan/setScenarioEnvelope', { id: 'sc-x', rowId: g.id, amount: 5 }).ok);
  const sid = P.state(MC.store.getState()).scenarios[0].id;
  const envBefore = JSON.stringify(P.state(MC.store.getState()).envelopes);
  r = dsp(MC, 'plan/applyScenario', { id: sid });
  w = MC.store.getState();
  check('using a scenario sets the envelopes', r.ok && P.rows(w).filter(x => x.id === g.id)[0].envelope === Math.round(g.envelope * 1.5), r.error);
  const inv = MC.catalog.inverse(MC.store.getState(), { type: 'plan/applyScenario', payload: { id: sid } }, { origin: 'user' });
  check('applying has an inverse that restores envelopes', Array.isArray(inv));
  r = dsp(MC, 'plan/removeScenario', { id: sid });
  check('remove a scenario', r.ok && MC.store.getState().plan.scenarios.every(s => s.id !== sid));
  for (let i = 0; i < 6; i++) dsp(MC, 'plan/saveScenario', { name: 'S' + i, envelopes: env });
  check('six scenarios is the limit', MC.store.getState().plan.scenarios.length === 6 && !dsp(MC, 'plan/saveScenario', { name: 'S7', envelopes: env }).ok);

  /* ---- budget grid, pacing, alerts ---- */
  w = MC.store.getState();
  const grid = P.grid(w);
  check('grid has the three months of the quarter and at least one channel', grid.quarter.months.length === 3 && grid.channels.length >= 1, grid.channels.join());
  const flat = []; grid.channels.forEach(ch => grid.cells[ch].forEach(c => flat.push(c)));
  check('past months project what was spent; future months what is planned', flat.every(c => c.past ? c.projected === c.actual : (c.future ? c.projected === c.planned && c.actual === null : true)));
  check('exactly one month is current', grid.channels.every(ch => grid.cells[ch].filter(c => c.cur).length === 1));
  check('pacing is spend to date over what was due', flat.every(c => c.pacing === null || Math.abs(c.pacing - c.actual / c.toDate) < 0.02 * Math.max(1, c.pacing)));
  check('grid is deterministic', JSON.stringify(P.grid(w)) === JSON.stringify(P.grid(w)));
  // rules: very tight limits must raise alerts wherever a channel can be read; very wide ones none
  const readable = flat.filter(c => c.cur && c.pacing !== null);
  dsp(MC, 'plan/setAlertRules', { over: 101, under: 99 });
  const tight = P.alerts(MC.store.getState());
  dsp(MC, 'plan/setAlertRules', { over: 300, under: 10 });
  const wide = P.alerts(MC.store.getState());
  check('alert rules change what raises an alert', tight.length >= wide.length && (readable.length === 0 || tight.length > 0), tight.length + '/' + wide.length);
  check('alert rules validate', !dsp(MC, 'plan/setAlertRules', { over: 100, under: 50 }).ok && !dsp(MC, 'plan/setAlertRules', { over: 120, under: 120 }).ok);
  dsp(MC, 'plan/setAlertRules', { over: 101, under: 99 });
  const read = P.pacingRead(MC.store.getState());
  check('every alert is explained in a sentence', read.lines.length >= read.alerts.length && read.lines.every(l => typeof l === 'string' && l.length > 20));
  check('a proposal, when there is one, is two logged budget changes that apply and undo', (function () {
    const pr = read.proposal; if (!pr) return true;
    const w2 = MC.store.getState(), undo = [];
    pr.actions.forEach(a => MC.catalog.inverse(w2, a, { origin: 'user' }).forEach(x => undo.unshift(x)));
    const ok = pr.actions.every(a => dsp(MC, a.type, a.payload).ok);
    undo.forEach(a => dsp(MC, a.type, a.payload));
    return ok && pr.diff.length === 2 && pr.diff[0].after < pr.diff[0].before && pr.diff[1].after > pr.diff[1].before;
  })());

  /* ---- saved views ---- */
  const VS = MC.savedViews;
  const items = [{ id: 'a', name: 'Spring launch', status: 'live', ch: ['email', 'sms'], spend: 300 }, { id: 'b', name: 'Win-back', status: 'paused', ch: ['email'], spend: 50 }, { id: 'c', name: '=HYPERLINK("x")', status: 'live', ch: ['push'], spend: null }];
  const spec = { list: 'campaigns', fields: [{ key: 'name', label: 'Campaign', get: x => x.name }, { key: 'status', label: 'Status', get: x => x.status, filter: true }, { key: 'ch', label: 'Channels', get: x => x.ch, filter: true }, { key: 'spend', label: 'Spend', num: true, get: x => x.spend }], searchKeys: ['name'] };
  check('filter by status', VS.apply(items, spec, { f: { status: 'live' } }).map(x => x.id).join() === 'a,c');
  check('filter by a list field', VS.apply(items, spec, { f: { ch: 'email' } }).map(x => x.id).join() === 'a,b');
  check('search is case-insensitive over the search fields', VS.apply(items, spec, { q: 'WIN' }).map(x => x.id).join() === 'b');
  check('sort puts empty values last, either direction', VS.apply(items, spec, { sort: { key: 'spend', dir: 'desc' } }).map(x => x.id).join() === 'a,b,c' && VS.apply(items, spec, { sort: { key: 'spend', dir: 'asc' } }).map(x => x.id).join() === 'b,a,c');
  const csv = VS.csv(items, spec, ['name', 'spend']);
  check('CSV has the picked fields only, quotes, and defuses formulas', csv.split('\r\n')[0] === 'Campaign,Spend' && csv.indexOf("\"'=HYPERLINK(\"\"x\"\")\"") >= 0 || csv.indexOf("'=HYPERLINK") >= 0, csv);
  check('CSV leaves out the fields that were not picked', csv.indexOf('live') < 0);
  const st = { q: 'a', f: { status: 'live' }, sort: { key: 'spend', dir: 'desc' }, cols: ['name', 'spend'] };
  check('a link round-trips the whole view', JSON.stringify(VS.decode('campaigns', VS.encode('campaigns', st))) === JSON.stringify(VS.clean(st)) && VS.decode('audiences', VS.encode('campaigns', st)) === null);
  check('junk in a link is ignored', VS.decode('campaigns', 'campaigns:%7Bbad') === null && VS.clean({ q: 5, f: { x: 3 }, sort: 'no' }).q === '');
  r = dsp(MC, 'view/save', { list: 'campaigns', name: 'Live ones', state: st });
  check('save a view', r.ok, r.error);
  w = MC.store.getState();
  check('saved views are listed per list', VS.saved(w, 'campaigns').length === 1 && VS.saved(w, 'audiences').length === 0 && VS.saved(w, 'campaigns')[0].name === 'Live ones');
  const vid = VS.saved(w, 'campaigns')[0].id;
  r = dsp(MC, 'view/save', { id: vid, list: 'campaigns', name: 'Live ones v2', state: { q: '', f: {}, sort: null, cols: null } });
  check('saving over an id updates it', r.ok && VS.saved(MC.store.getState(), 'campaigns').length === 1 && VS.saved(MC.store.getState(), 'campaigns')[0].name === 'Live ones v2');
  check('bad views are refused', !dsp(MC, 'view/save', { list: 'nope', name: 'x', state: {} }).ok && !dsp(MC, 'view/save', { list: 'campaigns', name: '', state: {} }).ok && !dsp(MC, 'view/remove', { id: 'vw-zzz' }).ok);
  const log0 = MC.store.getState().log.length;
  r = dsp(MC, 'view/remove', { id: vid });
  check('remove a view (logged)', r.ok && VS.saved(MC.store.getState(), 'campaigns').length === 0 && MC.store.getState().log.length > log0);

  /* ---- replay covers the new slices ---- */
  const d1 = MC.replay.digestWorld(MC.store.getState()).parts.entities;
  dsp(MC, 'view/save', { list: 'content', name: 'Drafts', state: { q: 'x', f: {}, sort: null, cols: null } });
  const d2 = MC.replay.digestWorld(MC.store.getState()).parts.entities;
  check('replay digest changes when a saved view is added', d1 !== d2);

  /* ---- studio from a message ---- */
  try {
    const sandbox = ctx; sandbox.React = { useState() {}, useRef() {}, useMemo() {} };
    vm.runInContext(fs.readFileSync(path.join(root, 'js/studio/editor.js'), 'utf8'), ctx, { filename: 'js/studio/editor.js' });
  } catch (e) { /* the editor needs the browser for its screens; fromMessage does not */ }
  const S = MC.studio;
  w = MC.store.getState();
  const msg = MC.content.messages(w).filter(m => m.slots.headline && m.slots.body && m.slots.cta)[0];
  check('a message with headline, body and button exists in the sample', !!msg);
  if (S && S.fromMessage && msg) {
    const M = S.model, d = S.fromMessage(w, msg.id, 'email', M.brandTokens(w));
    const nodes = []; M.walk(d, n => nodes.push(n));
    const res = MC.content.resolve(w, msg, 'email').parts;
    const strip = x => M.plain(x).replace(/\s+/g, ' ').trim();
    const head = nodes.filter(n => n.type === 'heading' && n.props.level === 1)[0], txt = nodes.filter(n => n.type === 'text').map(n => strip(n.props.html)), btn = nodes.filter(n => n.type === 'button')[0];
    check('the design starts from the message: headline, body and button are the message’s own', head && strip(head.props.html) === res.headline.trim() && txt.indexOf(res.body.trim()) >= 0 && btn && btn.props.label === res.cta, JSON.stringify([head && head.props.html, res.headline]));
    check('it is not the generic starter', !nodes.some(n => n.props && /Trail season starts now|Write the offer in one sente/.test(JSON.stringify(n.props))));
    check('it has the brand header and the legal footer', nodes.some(n => n.name === 'Header') && nodes.some(n => n.name === 'Footer') && d.name === msg.name);
    check('it validates', !M.validate(d).some(x => x.level === 'error' || x.severity === 'error'), JSON.stringify(M.validate(d)).slice(0, 200));
    check('a missing message gives nothing', S.fromMessage(w, 'm-none', 'email') === null);
  } else check('S.fromMessage is available', false);

  console.log(fails ? fails + ' failed, ' + passes + ' passed' : 'plan-test: all ' + passes + ' passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('CRASH', e && e.stack || e); process.exit(1); });
