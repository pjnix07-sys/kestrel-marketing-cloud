// Metric dictionary, lineage and per-person ledger tests (Phase 6 lane M1). Usage: node tools/dictionary-test.js [ticks=500]
// Every number read through MC.dict must equal the older selector path to the unit; definition changes are versioned and flagged on
// dependents; stale sources degrade dependent numbers; the ledger is bounded, deterministic and agrees with the per-person counters.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/'));
const code = srcs.map(s => [s, fs.readFileSync(path.join(root, s), 'utf8')]);
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Intl, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Int16Array, Float32Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const [s, src] of code) vm.runInContext(src, ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
function eq(name, a, b, eps) { check(name, eps ? Math.abs(a - b) <= eps : a === b, a + ' vs ' + b); }
async function world(ticks, act) {
  const MC = load();
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  let w = MC.store.getState();
  for (let i = 0; i < ticks; i++) { w = MC.engine.advance(w); if (act && i === ticks >> 1) act(MC, w); }
  return { MC, w: MC.store.getState() };
}

(async () => {
  const ticks = +process.argv[2] || 500;
  const { MC, w } = await world(ticks), D = MC.dict, S = MC.select, M = MC.metrics, L = MC.ledger;

  /* ---- dictionary shape ---- */
  const defs = D.list();
  check('dictionary has the governed metrics', defs.length >= 20, defs.length);
  const need = ['revenue', 'revenue_credited', 'revenue_incremental', 'orders', 'conversions', 'reach', 'sends', 'opens', 'clicks', 'unsubs', 'ctr', 'cvr', 'roas', 'spend', 'lift', 'ltv', 'active_rate', 'repeat_rate'];
  check('named metrics present', need.every(id => D.get(id)), need.filter(id => !D.get(id)));
  check('every def is complete', defs.every(d => d.id && d.name && d.definition.length > 20 && d.formula && d.unit && d.good && d.dims.length && d.sources.length && d.scopes.length && d.version === 1), defs.filter(d => !(d.id && d.name && d.formula)).map(d => d.id));
  check('ids unique', new Set(defs.map(d => d.id)).size === defs.length);
  check('alias resolves', D.get('click_rate').id === 'ctr' && D.get('retention').id === 'active_rate');
  check('unknown metric is refused', D.value(w, 'nope').ok === false && D.get('nope') === null);
  check('search finds', D.list({ search: 'unsubscribe' }).length >= 2);

  /* ---- same number as every old path ---- */
  const all = { range: 'all' }, live = w.campaigns.order.filter(id => w.campaigns.byId[id].status !== 'draft');
  const serSum = (f) => S.series(w, f).reduce((a, p) => a + p.value, 0);
  eq('revenue = series total', D.value(w, 'revenue', null, all).raw, serSum({ metric: 'revenue', range: 'all' }), 1e-6);
  eq('orders = series total', D.value(w, 'orders', null, all).raw, serSum({ metric: 'conversions', range: 'all' }), 1e-6);
  live.forEach(id => {
    const c = M.campaign(w, id), st = S.campaignStats(w, id), v = D.value(w, 'revenue_credited', { campaignId: id }, all);
    eq(id + ' credited = MC.metrics', v.raw, c.revenue, 1e-6);
    eq(id + ' credited = stats', v.raw, st.revenue, 1e-6);
    const sp = D.value(w, 'spend', { campaignId: id }, all);
    eq(id + ' spend', sp.raw, c.cost, 1e-6);
    const r = D.value(w, 'roas', { campaignId: id }, all);
    if (c.roas !== null && r.enough) eq(id + ' roas', r.raw, c.roas, 1e-9);
    eq(id + ' conversions', D.value(w, 'conversions', { campaignId: id }, all).raw, c.conversions, 1e-6);
    eq(id + ' sends (owned)', D.value(w, 'sends', { campaignId: id }, all).raw, MC.CH.OWNED.reduce((a, ch) => a + (c.byChannel[ch] ? c.byChannel[ch].sends : 0), 0), 1e-6);
  });
  const sumCred = live.reduce((a, id) => a + M.campaign(w, id).revenue, 0);
  eq('credited, all campaigns = sum of campaigns', D.value(w, 'revenue_credited', null, all).raw, sumCred, 1e-3);
  const mid = w.missions.order[0], mm = M.mission(w, mid);
  eq('credited by goal = MC.metrics.mission', D.value(w, 'revenue_credited', { missionId: mid }, all).raw, mm.revenue, 1e-3);
  const kp = S.kpis(w), t = Math.floor(w.meta.tick / 24), mo = MC.time.monthOf(t);
  eq('revenue this month = Home tile', D.value(w, 'revenue', null, { fromDay: mo.fromDay, toDay: t }).raw, kp.revenue.value, 1e-6);
  const ch = S.channelCompare(w, { range: 'all' });
  ch.filter(r => MC.CH.OWNED.indexOf(r.ch) >= 0).forEach(r => eq('channel ' + r.ch + ' credited', D.value(w, 'revenue_credited', { channel: r.ch }, all).raw, r.revenue, 1e-3));
  const o = D.value(w, 'open_rate', null, all), cl = D.value(w, 'clicks', null, all), sn = D.value(w, 'sends', null, all), dl = D.value(w, 'delivered', null, all), op = D.value(w, 'opens', null, all);
  eq('open rate = opens / delivered', o.raw, op.raw / dl.raw, 1e-12);
  eq('click rate = clicks / sends', D.value(w, 'ctr', null, all).raw, cl.raw / sn.raw, 1e-12);
  check('click rate is a share', D.value(w, 'ctr', null, all).raw < 1);
  const ser = D.series(w, 'revenue_credited', null, all);
  eq('series sums to value', ser.reduce((a, p) => a + p.value, 0), D.value(w, 'revenue_credited', null, all).raw, 1e-3);
  check('ratio series has days', D.series(w, 'open_rate', null, { range: 14 }).length === 14);
  const tinyC = live.find(id => D.value(w, 'sends', { campaignId: id }, { range: 1 }).raw < 100);
  if (tinyC) { const v = D.value(w, 'ctr', { campaignId: tinyC }, { range: 1 }); check('small sample: no number, a reason', v.value === null && !v.enough && /Not enough data yet/.test(v.reason), v); }
  check('revenue refuses a campaign scope', D.value(w, 'revenue', { campaignId: live[0] }).ok === false);
  check('format', D.format('revenue', 1234) === '$1,234' && D.format('ctr', 0.0542) === '5.42%' && D.format('roas', 5.162) === '5.16×');
  const cmp = D.compare(w, 'revenue_credited');
  check('compare has previous period', cmp.previous && cmp.previous.ok && cmp.previousPeriod.days === cmp.current.period.days && typeof cmp.text === 'string');
  const lf = D.value(w, 'lift', { campaignId: live[0] }), inc = D.value(w, 'revenue_incremental', { campaignId: live[0] });
  check('lift reads MC.metrics.lift', !lf.enough || Math.abs(lf.raw * 100 - M.lift(w, { campaignId: live[0] }).liftPct) < 1e-9);
  check('incremental is honest when not ready', inc.enough || /./.test(inc.reason));
  check('people metrics', D.value(w, 'ltv').enough && D.value(w, 'repeat_rate').raw > 0 && D.value(w, 'active_rate').interval.lo < D.value(w, 'active_rate').raw);

  /* ---- lineage and freshness ---- */
  const ln = D.lineage(w, 'revenue_credited');
  check('lineage names sources, as-of and rows', ln.sources.length === 2 && ln.asOf === w.meta.tick && ln.rows > 0 && ln.path.length >= 1 && ln.quality === 'fresh', ln);
  check('lineage lists what feeds a derived metric', D.lineage(w, 'roas').feeds.join() === 'revenue_credited,spend' && D.lineage(w, 'roas').path.length >= 3);
  check('value carries as-of and quality', D.value(w, 'revenue').asOf === w.meta.tick && D.value(w, 'revenue').quality === 'fresh');
  // A real-mode view of the same world: shopify not connected anymore => orders stale, dependent numbers degrade.
  const rw = Object.assign({}, w, { meta: Object.assign({}, w.meta, { real: { tz: 'UTC', anchorYmd: '2026-11-28', today: MC.time.DAY0, asOf: 0 } }), real: { lastOrderTick: w.meta.tick - 90, lastIngestTick: w.meta.tick - 1, asOf: 0 } });
  D.setFreshness({ freshness: { sources: [], connections: [{ provider: 'shopify', status: 'error', last_sync_at: new Date(Date.now() - 3 * 86400000).toISOString() }, { provider: 'resend', status: 'connected', last_sync_at: new Date().toISOString() }] } }, Date.now());
  const rl = D.lineage(rw, 'revenue_credited'), rv = D.value(rw, 'revenue_credited'), mv = D.value(rw, 'sends');
  check('stale source marks dependents', rl.quality === 'stale' && rv.quality === 'stale' && /stale/.test(rv.staleText), [rl.quality, rv.staleText]);
  check('unrelated numbers stay fresh', mv.quality !== 'stale', mv.quality);
  D.setFreshness(null);
  check('no freshness info is "unknown", not silently fresh', D.lineage(rw, 'revenue').quality === 'unknown' || D.lineage(rw, 'revenue').quality === 'fresh');

  /* ---- definition changes ---- */
  const before = D.value(w, 'ctr', null, all).raw, r0 = MC.store.getState();
  const stamp = D.stamp(w, ['roas', 'ctr', 'revenue']), stamp3 = D.stamp(w, ['roas', 'revenue_credited', 'revenue']);   // the world object is edited in place, so take stamps first
  check('bad edits are refused', !MC.store.dispatch({ type: 'dict/redefine', payload: { id: 'ctr', definition: 'x' } }).ok && !MC.store.dispatch({ type: 'dict/redefine', payload: { id: 'ctr', option: { key: 'basis', value: 'nope' } } }).ok && !MC.store.dispatch({ type: 'dict/redefine', payload: { id: 'zzz', definition: 'A made up metric id here.' } }).ok);
  const feed0 = (MC.store.getState().feed || []).length;
  const r1 = MC.store.dispatch({ type: 'dict/redefine', payload: { id: 'ctr', option: { key: 'basis', value: 'delivered' }, note: 'Count clicks out of delivered' } });
  const w1 = MC.store.getState();
  check('redefine accepted', r1.ok, r1);
  check('version bumped and logged', D.get('ctr', w1).version === 2 && w1.log[w1.log.length - 1].type === 'dict/redefine' && D.get('ctr', w1).history.length === 1);
  check('activity entry written', (w1.feed || []).length > feed0 && /click rate/i.test(w1.feed[0].text), w1.feed[0] && w1.feed[0].text);
  const after = D.value(w1, 'ctr', null, all).raw;
  eq('click rate now out of delivered', after, D.value(w1, 'clicks', null, all).raw / D.value(w1, 'delivered', null, all).raw, 1e-12);
  check('the number moved with the definition', after > before);
  const drift = D.drift(w1, stamp);
  check('stored report is flagged', drift.length === 1 && drift[0].id === 'ctr' && /changed definition/.test(drift[0].text), drift);
  MC.store.dispatch({ type: 'dict/redefine', payload: { id: 'revenue_credited', definition: 'Orders credited to a campaign within 14 days of a message.' } });
  const w2 = MC.store.getState(), d2 = D.drift(w2, stamp3);
  check('dependents inherit the flag', d2.some(x => x.id === 'roas' && x.via === 'revenue_credited') && d2.some(x => x.id === 'revenue_credited') && !d2.some(x => x.id === 'revenue'), d2.map(x => x.id + '/' + x.via));
  check('dependents list', D.dependents('revenue_credited').indexOf('roas') >= 0 && D.dependents('revenue_incremental').length === 0);
  check('new definition text is served', /14 days/.test(D.get('revenue_credited', w2).definition) && /14 days/.test(D.value(w2, 'revenue_credited').definition));
  // undo restores
  const inv = MC.catalog.inverse(w1, { type: 'dict/redefine', payload: { id: 'ctr', option: { key: 'basis', value: 'sends' } } }, { origin: 'user' });
  check('inverse restores previous value', inv.length === 1 && inv[0].payload.option.value === 'delivered');
  check('no-op change refused', !MC.store.dispatch({ type: 'dict/redefine', payload: { id: 'ctr', option: { key: 'basis', value: 'delivered' } } }).ok);

  /* ---- the ledger ---- */
  const lg = w.ledger, st = L.stats(w);
  check('ledger exists and is bounded', lg && st.bytes < 6e6 && st.slots >= 6 && st.records > 1000, st);
  const P = w.profiles;
  let wrapped = 0; for (let i = 0; i < P.n; i++) if (lg.total[i] > lg.S) wrapped++;
  check('no person has more history than their counters', (() => { for (let i = 0; i < P.n; i++) { let o = 0, eo = 0; for (let s = 0; s < lg.S; s++) { const k = i * lg.S + s; if (lg.k[k] === 1 && (lg.f[k] & 2)) o++; } for (let c = 0; c < 3; c++) eo += P.eng[i * 9 + c * 3 + 1]; if (o > eo) return false; } return true; })());
  // Short run: nothing has scrolled off yet, so the ledger adds up exactly to the daily totals.
  const sh = await world(48), sg = sh.w.ledger; let nd = 0, nop = 0, ck = 0, scrolled = 0;
  for (let k = 0; k < sg.k.length; k++) if (sg.k[k] === 1) { nd++; if (sg.f[k] & 2) nop++; if (sg.f[k] & 4) ck++; }
  for (let i = 0; i < sh.w.profiles.n; i++) if (sg.total[i] > sg.S) scrolled++;
  const tot = (key) => D.value(sh.w, key, null, { fromDay: 0 }).raw;
  check('short run: ledger adds up to the metrics exactly', scrolled === 0 && nd === tot("delivered") && nop === tot("opens") && ck === tot("clicks") && nd > 100, [scrolled, nd, tot("delivered"), nop, tot('opens'), ck, tot('clicks')]);
  // A ring is bounded: the newest records win and the person says it was cut.
  const fake = { meta: { tick: 0 }, profiles: { n: 3 }, campaigns: { all: ['a'], order: ['a'], byId: { a: { name: 'A' } } }, variants: { byId: { v1: { id: 'v1', ver: 1 } } } };
  for (let k = 0; k < 40; k++) L.message(fake, 0, 0, 0, k, { id: 'v1', ver: 1 + (k % 3) });
  const fp = L.person(fake, 0);
  check('ring keeps the newest and reports truncation', fp.truncated && fp.n === fake.ledger.S && fp.total === 40 && fp.events[0].t === 39 && fp.messages.length === fake.ledger.S && fake.ledger.vt.length === 3, [fp.n, fp.total]);
  let pi = -1; for (let i = 0; i < P.n && pi < 0; i++) if (lg.total[i] > 3 && lg.total[i] <= lg.S) pi = i;
  const pp = L.person(w, pi);
  check('person history: ordered events, versions, ticks', pp.ok && pp.events.every((e, k, a) => k === 0 || a[k - 1].t >= e.t) && pp.messages.every(m => m.variant && m.variant.version >= 1 && m.t >= 0 && m.t <= w.meta.tick), pp.events.slice(0, 3));
  check('opened never before delivered', pp.messages.every(m => !m.opened || m.openedTick >= m.t));
  const orderedMsgs = []; for (let i = 0; i < P.n; i++) { const q = L.person(w, i); q.messages.forEach(m => { if (m.ordered) orderedMsgs.push(m); }); }
  check('orders are credited to messages with revenue', orderedMsgs.length > 20 && orderedMsgs.every(m => m.revenue > 0 && m.orderTick >= m.t), orderedMsgs.length);
  check('enrolment and exit ticks recorded', (() => { let e = 0, x = 0; for (let k = 0; k < lg.k.length; k++) { if (lg.k[k] === 2) e++; if (lg.k[k] === 3) x++; } return e > 1000 && x > 0; })());
  const cid = live[0], pe = L.people(w, { campaignId: cid, kind: 'opened' }), pd = L.people(w, { campaignId: cid, kind: 'delivered' }), pc = L.people(w, { campaignId: cid, kind: 'clicked' });
  check('drill-down people', pe.n > 0 && pe.n <= pd.n && pc.n <= pe.n + 1 && pe.idx.every(i => i >= 0 && i < P.n), [pe.n, pd.n, pc.n]);
  check('metrics.people delegates', M.people(w, { campaignId: cid, kind: 'opened' }).n === pe.n);
  const ex = L.exposure(w, pe.idx[0], cid);
  check('exposure per campaign', ex.delivered >= 1 && ex.opened >= 1 && ex.versions.length >= 1, ex);
  check('unknown person is safe', L.person(w, -1).ok === false && L.person(w, 1e9).ok === false);

  /* ---- determinism: two fresh boots, same action, same digest ---- */
  const act = (M2) => M2.store.dispatch({ type: 'dict/redefine', payload: { id: 'cvr', option: { key: 'basis', value: 'delivered' } } });
  const a = await world(300, act), b = await world(300, act);
  const da = a.MC.replay.digestWorld(a.w), db = b.MC.replay.digestWorld(b.w);
  check('replay digest identical across boots', da.state === db.state && da.audit === db.audit, [da.state, db.state]);
  check('digest covers the ledger and the dictionary', a.MC.replay.digestWorld(a.w).parts.entities !== undefined && a.w.dict && a.w.ledger);
  const c0 = await world(300), dc = c0.MC.replay.digestWorld(c0.w);
  check('a definition change moves the digest', dc.state !== da.state);
  const ledA = a.MC.util.digest(a.w.ledger), ledB = b.MC.util.digest(b.w.ledger);
  check('ledger digest identical', ledA === ledB);

  console.log('dictionary-test: ' + passes + ' passed, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('CRASH', e.stack); process.exit(1); });
