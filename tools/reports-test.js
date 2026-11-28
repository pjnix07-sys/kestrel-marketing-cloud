// Report builder, dashboards and digests tests (Node, loads like tools/assets-test.js). Usage: node tools/reports-test.js
// Covers MC.reports: spec normalisation and titles, live numbers (rows add up, rates are not averaged, compare period, empty states),
// the sentence reader (chips, one question, saved == manual), share links, CSV == table, the logged actions with undo and replay,
// dashboards (tile filters) and digests (skip unchanged, preview, opt-out).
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
setTimeout(() => { console.log('FAIL timeout'); process.exit(2); }, 90000).unref();
(async () => {
  const MC = load(); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: true });
  const R = MC.reports, act = (t, p) => MC.store.dispatch({ type: t, payload: p });
  let w = MC.store.getState();
  // spec and words
  const d = R.defaultSpec();
  check('default is 30 days vs previous', d.range.days === 30 && d.compare === 'prev' && d.metrics[0] === 'revenue');
  check('norm repairs junk', R.norm({ metrics: ['nope'], dim: 'x', range: { days: -3 } }).metrics[0] === 'revenue' && R.norm({ dim: 'x' }).dim === 'none');
  check('title is a sentence', /^Revenue by channel, over the last 30 days, compared with the 30 days before$/.test(R.title(w, { metrics: ['revenue'], dim: 'channel' })), R.title(w, { metrics: ['revenue'], dim: 'channel' }));
  check('specErr', R.specErr({ metrics: [] }) && R.specErr({ metrics: ['revenue'], dim: 'zzz' }) && !R.specErr(R.defaultSpec()));
  // numbers
  const res = R.run(w, { metrics: ['revenue'], dim: 'channel' });
  check('runs with a compare period', !res.empty && res.range.prev && res.range.days === 30);
  const rows = res.rows.filter(r => !r.rest), rest = res.rows.find(r => r.rest);
  const sum = rows.reduce((a, r) => a + r.cells.revenue.v, 0) + (rest ? rest.cells.revenue.v : 0);
  check('channel rows plus "not credited" equal the total', Math.abs(sum - res.total.revenue.v) < 0.5, sum + ' vs ' + res.total.revenue.v);
  const day = R.run(w, { metrics: ['revenue'], dim: 'day' }), tot = day.points.reduce((a, p) => a + p.cells.revenue.v, 0);
  check('days add up to the total', Math.abs(tot - day.total.revenue.v) < 0.5 && day.points.length === 30);
  const rate = R.run(w, { metrics: ['ctr'], dim: 'day' }), cs = MC.select.series(w, { metric: 'clicks', fromDay: rate.range.from, toDay: rate.range.to }).reduce((a, p) => a + p.value, 0), ss = MC.select.series(w, { metric: 'sends', fromDay: rate.range.from, toDay: rate.range.to }).reduce((a, p) => a + p.value, 0);
  check('a rate is total clicks over total sends, not an average of days', ss > 0 ? Math.abs(rate.total.ctr.v - cs / ss) < 1e-9 : rate.total.ctr.v === null);
  for (const dm of ['week', 'month', 'campaign', 'goal', 'audience', 'offer', 'program', 'none']) { const r = R.run(w, { metrics: ['revenue', 'conversions'], dim: dm }); check('dim ' + dm + ' runs', !r.empty && typeof R.summary(w, r) === 'string' && R.chartFor(r).kind !== 'none', dm + ' ' + r.empty); }
  check('no matching campaigns is an empty state, not zeros', /No campaigns match/.test(R.run(w, { metrics: ['revenue'], filters: { goalId: 'nope' } }).empty));
  check('no earlier history drops the compare with a note', R.run(w, { metrics: ['revenue'], range: { days: 'all' } }).notes.some(n => /earlier history/.test(n)));
  check('chart heuristic', R.chartFor(day).kind === 'line' && R.chartFor(res).kind === 'bar' && R.chartFor(R.run(w, { metrics: ['revenue'] })).kind === 'trend' && R.chartFor(R.run(w, { metrics: ['revenue'], dim: 'channel', chart: 'table' })).kind === 'table');
  // pinned as-of reproduces the same numbers
  const pinned = R.shareSpec(w, { metrics: ['revenue'], dim: 'channel' });
  const a1 = JSON.stringify(R.run(w, pinned).total);
  act('report/save', { spec: R.defaultSpec() });
  check('share link round trips and reproduces numbers', JSON.stringify(R.parseShare(encodeURIComponent(JSON.stringify(R.compact(pinned))))) === JSON.stringify(R.norm(pinned)) && a1 === JSON.stringify(R.run(MC.store.getState(), R.parseShare(encodeURIComponent(JSON.stringify(R.compact(pinned))))).total));
  // CSV equals the table
  const t = R.table(res), csv = R.csv(w, res).trim().split('\r\n');
  check('CSV has the table\'s columns and rows', csv.length === t.rows.length + 1 && csv[0].split(',').length >= t.columns.length && csv[1].indexOf(t.rows[0].raw.label) === 0, csv[1]);
  // the sentence reader
  const p1 = R.parse(w, 'Build me a report on revenue by channel for the last 14 days');
  check('bare "revenue" asks which definition (one question)', p1.questions.length === 1 && /revenue/i.test(p1.questions[0].text) && p1.questions[0].options.length === 2);
  const spec1 = R.applyPatch(p1.spec, p1.questions[0].options[1].patch), manual = R.norm({ metrics: ['revenue_credited'], dim: 'channel', range: { days: 14 }, compare: 'prev' });
  check('answering gives exactly the manually built report', JSON.stringify(spec1) === JSON.stringify(manual), JSON.stringify(spec1));
  const p2 = R.parse(w, 'email click rate by campaign for Winter Layering last 7 days no comparison');
  check('reads metric, breakdown, channel, campaign, period, compare', p2.spec.metrics[0] === 'ctr' && p2.spec.dim === 'campaign' && p2.spec.filters.channel === 'email' && p2.spec.filters.campaignIds[0] === 'c-wll' && p2.spec.range.days === 7 && p2.spec.compare === 'none' && !p2.questions.length, JSON.stringify(p2.spec));
  const p3 = R.parse(w, 'orders for the Zebra Stripes thing');
  check('unknown names ask, never guess', p3.questions.length === 1 && p3.spec.filters.campaignIds.length === 0);
  check('defaults are labelled as defaults', p2.chips.find(c => c.id === 'dim').source === 'said' && R.parse(w, 'revenue credited').chips.find(c => c.id === 'period').source === 'default');
  // actions: save, update, undo, remove, replay
  const spec = R.norm({ metrics: ['conversions'], dim: 'campaign' });
  let r = act('report/save', { name: 'Orders by campaign', spec }); check('save', r.ok, r.error);
  const id = r.created[0];
  check('saved report listed', R.get(MC.store.getState(), 'reports', id).spec.dim === 'campaign' && R.reportTitle(MC.store.getState(), R.get(MC.store.getState(), 'reports', id)) === 'Orders by campaign');
  check('bad spec refused', !act('report/save', { spec: { metrics: [] } }).ok && !act('report/save', { id: 'rep-zz', spec }).ok);
  const inv = MC.catalog.inverse(MC.store.getState(), { type: 'report/save', payload: { id, name: 'x', spec: R.defaultSpec() } });
  act('report/save', { id, name: 'x', spec: R.defaultSpec() }); inv.forEach(a => act(a.type, a.payload));
  check('undo restores the report', R.get(MC.store.getState(), 'reports', id).name === 'Orders by campaign' && R.get(MC.store.getState(), 'reports', id).spec.dim === 'campaign');
  // dashboards
  const tpl = R.templateById('cmo'), ids = tpl.tiles.map(x => act('report/save', { name: x.title, spec: Object.assign(R.defaultSpec(), x.spec) }).created[0]);
  const dr = act('dashboard/save', { name: 'CMO weekly', template: 'cmo', tiles: tpl.tiles.map((x, i) => ({ reportId: ids[i], span: x.span, ignore: x.ignore })), filters: { days: 7, goalId: '', channel: 'email' } });
  check('dashboard saves', dr.ok, dr.error);
  const dash = R.get(MC.store.getState(), 'dashboards', dr.created[0]), tile0 = dash.tiles[0], tile3 = dash.tiles[3], rep0 = R.get(MC.store.getState(), 'reports', tile0.reportId);
  check('dashboard filters reach tiles that do not opt out', R.tileSpec(rep0, tile0, dash).range.days === 7 && R.tileSpec(rep0, tile0, dash).filters.channel === 'email');
  check('a tile can keep its own range and says so', R.tileSpec(R.get(MC.store.getState(), 'reports', tile3.reportId), tile3, dash).range.days === 56 && R.tileIgnores(tile3, dash).join() === 'date range');
  check('a report on a dashboard cannot be removed', !act('report/remove', { id: tile0.reportId }).ok);
  check('dashboard needs real reports', !act('dashboard/save', { name: 'x', tiles: [{ reportId: 'rep-nope' }] }).ok);
  // digests
  w = MC.store.getState();
  const dg = act('digest/save', { target: { kind: 'dashboard', id: dr.created[0] }, cadence: 'daily', hour: 8, recipients: ['Boss@Example.com', 'boss@example.com'], onlyIfChanged: true });
  check('digest saves with deduped lower-case recipients', dg.ok && R.get(MC.store.getState(), 'digests', dg.created[0]).recipients.length === 1, dg.error);
  check('digest rejects bad address', !act('digest/save', { target: { kind: 'report', id }, cadence: 'daily', hour: 8, recipients: ['nope'] }).ok);
  const dgId = dg.created[0], pv = R.digestPreview(MC.store.getState(), R.get(MC.store.getState(), 'digests', dgId));
  check('preview names the next send and its content', pv.tick > MC.store.getState().meta.tick && pv.content.items.length === 4 && /Daily digest/.test(pv.content.subject) && pv.action === 'send', JSON.stringify([pv.tick, pv.action, pv.why]));
  // run the clock past two Mondays 8 am
  MC.engine.step(72);
  const g = R.get(MC.store.getState(), 'digests', dgId);
  check('digest ran on its schedule', g.history.length >= 2 && g.history[g.history.length - 1].status === 'prepared' && g.lastRun.tick % 24 === 8, JSON.stringify(g.history));
  // unchanged data is skipped: force the signature to match
  const w2 = MC.store.getState(); const sigNow = R.digestContent(w2, g).sig;
  check('digest content signature is stable within a tick', sigNow === R.digestContent(w2, g).sig);
  act('digest/optOut', { id: dgId, email: 'boss@example.com' });
  check('opt-out leaves nobody to send to, so the preview skips', R.digestPreview(MC.store.getState(), R.get(MC.store.getState(), 'digests', dgId)).action === 'skip');
  const skipW = MC.store.getState(), d0 = R.get(skipW, 'digests', dgId);
  const fake = Object.assign({}, d0, { optOut: [], lastSig: R.digestContent(skipW, d0).sig });
  check('same numbers as the last digest means skipped, no change', R.digestPreview(skipW, fake).action === 'skip' && /Nothing has changed/.test(R.digestPreview(skipW, fake).why));
  // replay determinism of the slice
  const live = MC.store.getState(), dig = MC.replay.digestWorld(live);
  const rep = await MC.replay.run({ seed: live.meta.seed, seedTarget: live.meta.seedTarget, log: live.log, toTick: live.meta.tick });
  // (the whole-world digest also covers other lanes' state; this checks the reports slice and that it is part of the digest)
  check('replay reaches the same reports, dashboards and digests', MC.util.digest(rep.reports) === MC.util.digest(live.reports) && !!live.reports.digests.order.length);
  const m2 = Object.assign({}, live, { reports: undefined }); check('the world digest covers reports', MC.replay.digestWorld(live).parts.entities !== MC.replay.digestWorld(m2).parts.entities);
  console.log(fails ? fails + ' FAILED' : 'reports-test: all passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('crash', e.stack); process.exit(1); });
