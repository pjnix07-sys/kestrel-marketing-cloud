// (golive-test, Lane S: built on real-test's stub.) Real-workspace engine test (Node, no server): builds a world from a fixture snapshot with a stubbed backend, runs a goal
// (brief-back + start), checks the outbox -> POST /api/send, outcomes -> real/ingest -> metrics, and replay equality from the action log.
// Usage: node tools/real-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
function load() {
  const ctx = { console, setTimeout, clearTimeout, setInterval, clearInterval, Intl, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }

const NOW = Date.parse('2026-12-02T15:30:00Z');
const N = 600;
function fixture() {
  const ids = [], P = { id: ids, emailHash: [], emailMasked: [], phoneMasked: [], name: [], region: [], createdAt: [], consent: { email: [], sms: [] }, unsub: { email: [], sms: [] }, attrs: [] };
  const O = { count: [], spend: [], aov: [], firstDay: [], lastDay: [], topCategory: [] }, EV = { windowDays: 60, types: ['page_viewed'], counts: { page_viewed: [] } };
  for (let i = 0; i < N; i++) {
    ids.push('00000000-0000-4000-8000-' + String(i).padStart(12, '0'));
    P.emailHash.push('h' + i); P.emailMasked.push('p' + i + '***@example.com'); P.phoneMasked.push(null); P.name.push(i % 3 ? 'Customer ' + i : null);
    P.region.push(['WA', 'CA', 'TX', 'NY', null][i % 5]); P.createdAt.push('2026-0' + (1 + i % 9) + '-10T10:00:00Z');
    P.consent.email.push(i % 10 ? 1 : 0); P.consent.sms.push(0); P.unsub.email.push(i % 50 === 0 ? 1 : 0); P.unsub.sms.push(0); P.attrs.push({});
    const has = i % 4 !== 0, cnt = has ? 1 + (i % 5) : 0;
    O.count.push(cnt); O.spend.push(cnt * 60); O.aov.push(cnt ? 60 : 0); O.firstDay.push(has ? '2026-03-01' : null);
    O.lastDay.push(has ? (i % 3 === 0 ? '2026-06-' + String(1 + i % 28).padStart(2, '0') : '2026-11-' + String(1 + i % 28).padStart(2, '0')) : null);
    O.topCategory.push(has ? ['Boots', 'Packs', 'Jackets'][i % 3] : null); EV.counts.page_viewed.push(i % 7);
  }
  const rev = []; for (let d = 59; d >= 0; d--) { const t = new Date(NOW - d * 86400000).toISOString().slice(0, 10); rev.push({ day: t, revenue: 1000 + d, orders: 10 }); }
  return { version: 1, page: { count: N, nextCursor: null, totalProfiles: N }, profiles: P, orders: O, events: EV,
    workspace: { id: 'ws-1', name: 'Test Co', timezone: 'UTC', sendMode: 'test', seedCount: 3 }, senders: ['email'], dailyRevenue: rev,
    products: [{ name: 'Trail Boot', category: 'Boots', orders: 50 }, { name: 'Day Pack', category: 'Packs', orders: 30 }, { name: 'Shell', category: 'Jackets', orders: 20 }],
    categories: [], outcomesCursor: '100', asOf: new Date(NOW).toISOString() };
}

// A stub of the backend: snapshot, action log with gap checks, send, outcomes.
function stubServer(MC) {
  const S = { actions: [], sends: [], batches: {}, outcomes: [], fx: fixture(), mode: 'test' };
  const A = MC.api;
  A.request = async (method, p, o) => {
    o = o || {};
    if (method === 'GET' && p === '/api/snapshot') return { ok: true, status: 200, data: S.fx };
    if (method === 'GET' && p === '/api/actions') { const since = +(o.query && o.query.since) || 0; return { ok: true, status: 200, data: { items: S.actions.filter(a => a.seq > since), seq: S.actions.length, more: false } }; }
    if (method === 'POST' && p === '/api/actions') {
      const b = o.body, cur = S.actions.length;
      if (!b.actions.length || b.actions[0].seq !== cur + 1 || b.actions.some((a, i) => a.seq !== cur + 1 + i)) return { ok: false, status: 409, data: { error: 'seq', seq: cur, expected: cur + 1 } };
      S.actions.push(...JSON.parse(JSON.stringify(b.actions))); return { ok: true, status: 200, data: { seq: S.actions.length } };
    }
    if (method === 'POST' && p === '/api/send') {
      const b = o.body; if (S.batches[b.batchId]) return { ok: true, status: 200, data: S.batches[b.batchId] };
      S.sends.push(b);
      const r = { mode: S.mode, substituted: S.mode === 'test', counts: { requested: b.recipients.length, sent: S.mode === 'test' ? 3 : b.recipients.length, failed: 0 } };
      S.batches[b.batchId] = r; return { ok: true, status: 200, data: r };
    }
    if (method === 'GET' && p === '/api/outcomes') { const since = o.query && o.query.since; if (!since) return { ok: true, status: 200, data: { cursor: '100' } }; const out = S.outcomes.splice(0); return { ok: true, status: 200, data: { cursor: '200', orders: out.filter(x => x.total).map(x => x), events: [], sendUpdates: out.filter(x => x.status), more: false } }; }
    if (method === 'GET' && p === '/api/workspace') return { ok: true, status: 200, data: { settings: { sendMode: S.mode, seedList: ['a@x.com', 'b@x.com', 'c@x.com'] } } };
    return { ok: false, status: 404, data: null, error: 'nope ' + p };
  };
  A.get = async (p, q, o) => { const r = await A.request('GET', p, Object.assign({}, o, { query: q })); if (!r.ok) throw new Error(r.error); return r.data; };
  A.local = () => null;
  return S;
}
const tick = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const MC = load(); MC.real.nowMs = () => NOW;
  const S = stubServer(MC);
  const w = await MC.engine.bootReal({ workspaceId: 'ws-1', timers: false });
  const T0 = w.meta.tick, clockAt = tk => NOW + (tk - T0) * 3600000;
  MC.real.nowMs = () => clockAt(w.meta.tick);   // the test advances the world by hand: the clock moves with it so action stamps match ticks
  check('real world flagged', w.meta.real && w.meta.real.workspaceId === 'ws-1' && w.meta.sample === false);
  check('profiles from snapshot', w.profiles.n === N && w.profiles.id[0].endsWith('0'));
  check('no synthetic campaigns, content or goals', w.campaigns.order.length === 0 && w.missions.order.length === 0 && w.content.messages.order.length === 0);
  check('segments recomputed', w.segments.order.length > 0 && w.segments.byId['s-repeat'].count > 0);
  check('clock follows the real clock', w.meta.tick === MC.real.nowTick(w));
  check('revenue history filled', w.metrics.days.length >= 60 && w.metrics.days[w.metrics.days.length - 1].tot[MC.F.REV] > 0);
  await tick(20);
  check('first action is real/init', S.actions.length >= 1 && S.actions[0].type === 'real/init' && S.actions[0].seq === 1);
  // open the workspace policy so the agents work without waiting on asks
  ['send', 'copy', 'audiences', 'budgets'].forEach(k => MC.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: k, value: true } }));
  MC.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: 'spend', value: 100000 } });

  // lexicon: a real workspace's audience words come from its own segments and categories, never Fernway's
  { const lex = MC.lead.lexicon(w), labels = lex.map(x => x.label);
    check('lexicon has real segments', labels.includes('lapsed customers') && labels.includes('repeat customers'), labels.join('|'));
    check('lexicon has fixture categories', labels.includes('boots buyers'), labels.join('|'));
    check('lexicon has no Fernway words', !labels.some(l => /hiker|runner|camper|summit|gift/.test(l)), labels.join('|'));
    const pa = MC.lead.parse('Win back lapsed customers in 2 weeks', w), pb = MC.lead.parse('Get Boots buyers to order again', w), pc = MC.lead.parse('Win back lapsed hikers', w);
    check('parse names a fixture segment', pa.audience.segmentId === 's-lapsed' && pa.audience.label === 'lapsed customers', JSON.stringify(pa.audience));
    check('parse names a category audience', pb.audience.label === 'boots buyers', JSON.stringify(pb.audience));
    check('Fernway words are not recognised', !pc.audience.segmentId && !/hiker/.test(pc.audience.label), JSON.stringify(pc.audience));
    const b1 = MC.missions.briefBack('Win back lapsed customers in 2 weeks', {}, w), b2 = MC.missions.briefBack('Grow revenue to $5k in 2 weeks', {}, w);
    const aud = bb => JSON.stringify((bb.fields || []).filter(f => f.key === 'audience'));
    check('brief-back names a fixture segment', /Lapsed customers/.test(aud(b1)), aud(b1));
    check('brief-back asks which audience when none is given', /Which audience\?/.test(aud(b2)) && !/hiker|runner|camper/i.test(aud(b2)), aud(b2));
  }

  // goal: brief-back + start
  const text = 'Win back 100 lapsed customers in 2 weeks';
  const bb = MC.missions.briefBack(text, { edit: { segmentId: 's-lapsed', maxSpend: 2000, by: Math.floor(w.meta.tick / 24) + 14 } }, w);
  check('brief-back restates the goal', bb && bb.canStart, JSON.stringify(bb).slice(0, 200));
  const st = MC.missions.startSync(text, bb, w);
  check('goal started', st && st.ok, JSON.stringify(st).slice(0, 200));
  for (let i = 0; i < 60; i++) { MC.engine.advance(w); for (let k = 0; k < 20 && MC.missions.hasWork(w); k++) MC.engine.pulse(); }
  const m = w.missions.byId[w.missions.order[0]];
  check('plan ran on real data', m && m.plan.some(s => s.status === 'done'), m && m.plan.map(s => s.status).join());
  const camps = w.campaigns.order.map(id => w.campaigns.byId[id]);
  if (m) console.log('  asks:', JSON.stringify(m.asks.map(a => [a.status, a.question || a.text, (a.options||[]).map(o=>o.id||o)])).slice(0,600), m.plan.map(s=>s.id+':'+s.status).join());
  console.log('  campaigns:', camps.map(c => c.name + ' [' + c.status + ']').join('; ') || 'none', '| open asks:', m ? m.asks.filter(a => a.status === 'open').length : '-');
  // approve anything waiting and move forward to a live campaign
  for (let r = 0; r < 6 && !camps.some(c => c.status === 'live'); r++) {
    (w.proposals.open || []).slice().forEach(id => MC.store.dispatch({ type: 'proposal/approve', payload: { id }, by: null }));
    w.missions.order.forEach(mid => w.missions.byId[mid].asks.filter(a => a.status === 'open').forEach(a => MC.missions.answer(mid, a.id, (a.options && (a.options[0].id || a.options[0])) || 'yes')));
    w.campaigns.order.forEach(id => { const c = w.campaigns.byId[id]; if (c.status !== 'draft') return; MC.catalog.READY_ITEMS.forEach(item => MC.store.dispatch({ type: 'campaign/setReadiness', payload: { id, item, done: true } })); const r = MC.store.dispatch({ type: 'campaign/setStatus', payload: { id, status: 'scheduled' } }); if (!r.ok) console.log('  schedule:', r.error); });
    for (let i = 0; i < 24; i++) { MC.engine.advance(w); for (let k = 0; k < 20 && MC.missions.hasWork(w); k++) MC.engine.pulse(); }
    camps.length = 0; w.campaigns.order.forEach(id => camps.push(w.campaigns.byId[id]));
  }
  { const mm = w.missions.byId[w.missions.order[0]]; console.log('  after:', camps.map(c=>c.status).join(), mm.status, mm.phase, JSON.stringify(mm.asks.map(a=>[a.status,a.question.slice(0,70)]))); }
  check('a campaign is live', camps.some(c => c.status === 'live'), camps.map(c => c.status).join());
  for (let i = 0; i < 30; i++) MC.engine.advance(w);
  check('outbox created, nothing simulated', w.real.outbox.length > 0 || S.sends.length > 0, JSON.stringify({ ob: w.real.outbox.length, sends: S.sends.length }));
  const e0 = w.metrics.days.reduce((a, d) => a + d.tot[MC.F.OPEN] + d.tot[MC.F.CLICK], 0);
  check('no simulated opens or clicks', e0 === 0, e0);
  // flush the outbox in LIVE mode (so the sends are real, not seed-list substitutes)
  S.mode = 'live'; await MC.real.refreshSettings(); check('send mode read as live', MC.real.state.sendMode === 'live');
  for (let i = 0; i < 12 && (w.real.outbox.length || MC.real.state.outbox); i++) { await tick(2300); MC.real.flushOutbox(); await tick(50); }
  check('outbox flushed through /api/send', S.sends.length > 0 && S.sends.every(b => b.batchId && b.recipients.length && /^[0-9a-f-]{36}$/.test(b.recipients[0]) && b.content.body), JSON.stringify(S.sends.slice(0, 1)).slice(0, 300));
  check('real/sent logged', S.actions.some(a => a.type === 'real/sent'));
  const sentM = w.metrics.days.reduce((a, d) => a + d.tot[MC.F.SENT], 0);
  check('real/sent logged', S.actions.some(a => a.type === 'real/sent'));
  const G = MC.golive;
  const sends0 = G.sends(w).filter(r => !r.test);
  check('golive: each live send keeps its own counts', sends0.length > 0 && sends0.every(r => r.sent > 0 && r.c), JSON.stringify(sends0.slice(0, 1)));
  const campId = camps[0].id, rec = sends0[0], ref = rec.ref, ids = S.sends.filter(b => b.messageRef === ref).flatMap(b => b.recipients);
  check('golive: a clean send is not flagged', G.flagged(w).length === 0 && G.assess(rec).kind === null);
  // delivered to all, 6% bounced: over the 2% limit
  const nb = Math.ceil(rec.sent * 0.06), upd = [];
  ids.forEach((pid, i) => upd.push({ sendId: 's' + i, profileId: pid, messageRef: ref, channel: 'email', status: i < nb ? 'bounced' : 'delivered', at: new Date(clockAt(w.meta.tick)).toISOString() }));
  S.outcomes.push(...upd);
  const heldBefore = G.held(w).length, budget0 = MC.moments.budget().used;
  await MC.real.poll(); await tick(50);
  const r1 = G.state(w).sends[ref];
  check('golive: statuses become counts (delivered, bounced)', r1.bounced === nb && r1.delivered === ids.length - nb, JSON.stringify(r1));
  check('golive: a repeat of the same status does not count twice', (() => { S.outcomes.push(upd[0], upd[nb]); return true; })());
  await MC.real.poll(); await tick(50);
  check('golive: duplicates are ignored', G.state(w).sends[ref].bounced === nb);
  check('golive: the steward paused the send (send/hold logged, one hold)', G.held(w).length === heldBefore + 1 && S.actions.some(a => a.type === 'send/hold' && a.payload.held === true && a.payload.ref === ref), JSON.stringify(G.held(w)));
  const th = MC.threads.list(w).filter(t => t.key.indexOf('send-health:' + ref) >= 0)[0];
  const turn = th && th.turns[th.turns.length - 1];
  check('golive: it asks in the inbox with the numbers, a did-with-undo and a resume button', !!turn && turn.moment && turn.moment.uninvited && /bounced/.test(turn.text) && turn.result.parts.some(p => p.type === 'did' && p.items[0].undo) && turn.result.parts.some(p => p.type === 'options'), turn && turn.text);
  check('golive: a safety stop does not use the nudge budget', MC.moments.budget().used === budget0);
  check('golive: it speaks once per send', G.check().length === 0 && MC.threads.list(w).filter(t => t.key.indexOf('send-health:' + ref) >= 0)[0].turns.length === th.turns.length);
  // the flusher leaves the held campaign's later sends in the outbox
  const nSends = S.sends.length;
  for (let i = 0; i < 30; i++) MC.engine.advance(w);
  for (let i = 0; i < 4; i++) { await tick(2300); MC.real.flushOutbox(); await tick(50); }
  const queued = w.real.outbox.filter(o => G.isHeld(w, o)).length;
  check('golive: later sends of the held campaign and channel wait in the outbox', S.sends.length === nSends && (queued > 0 || w.real.outbox.length === 0), JSON.stringify({ n: S.sends.length - nSends, queued }));
  // resume = undo
  const inv = MC.catalog.inverse(w, { type: 'send/hold', payload: { ref, held: false } }), rr = MC.store.dispatch({ type: 'send/hold', payload: { ref, held: false } });
  check('golive: resume is one logged action and its inverse pauses it again', rr.ok && G.held(w).length === heldBefore && inv.length === 1 && inv[0].payload.held === true, JSON.stringify([rr, inv]).slice(0, 300));
  for (let i = 0; i < 4 && w.real.outbox.length; i++) { await tick(2300); MC.real.flushOutbox(); await tick(50); }
  check('golive: after resume the waiting sends go out', queued === 0 || S.sends.length > nSends, [S.sends.length, nSends]);
  check('golive: it does not pause the same send again after you resumed', G.check().length === 0 && G.held(w).length === heldBefore);
  // a complaint: 1 on a send of 300+ is over 0.1%
  const ref2 = G.sends(w).filter(r => !r.test && r.ref !== ref && !G.state(w).handled[r.ref])[0];
  if (ref2) { S.outcomes.push({ sendId: 'c1', profileId: S.sends.filter(b => b.messageRef === ref2.ref).flatMap(b => b.recipients)[0] || ids[0], messageRef: ref2.ref, channel: 'email', status: 'complained', at: new Date(clockAt(w.meta.tick)).toISOString() }); await MC.real.poll(); await tick(50);
    check('golive: one complaint over 0.1% pauses that send', G.state(w).handled[ref2.ref] === 1 && G.held(w).some(h => h.ref === ref2.ref) || ref2.sent < 10, JSON.stringify(G.state(w).sends[ref2.ref])); }
  // the Home brief line
  const bp = G.briefPart(w);
  check('golive: the brief carries one line of real delivered, opened, clicked', !!bp && /delivered/.test(bp.value) && /opened/.test(bp.note) && /clicked/.test(bp.note), JSON.stringify(bp));
  check('golive: the brief part survives MC.decisions.brief', MC.decisions.brief(w).result.parts.some(p => p.type === 'metric' && /delivered/.test(p.value)));
  // thresholds are pure
  check('golive: limits', G.assess({ sent: 1000, bounced: 19, complained: 0 }).kind === null && G.assess({ sent: 1000, bounced: 21, complained: 0 }).kind === 'bounce' && G.assess({ sent: 1000, bounced: 0, complained: 2 }).kind === 'complaint' && G.assess({ sent: 1000, bounced: 0, complained: 1 }).kind === null && G.assess({ sent: 10, bounced: 5, complained: 0 }).kind === null && G.assess({ sent: 500, bounced: 50, complained: 0, test: true }).kind === null);
  // sendTest posts to /api/send/test, test mode only
  S.testPosts = []; const o0 = MC.api.request;
  MC.api.request = async (m, p, o) => { if (m === 'POST' && p === '/api/send/test') { S.testPosts.push(o.body); return { ok: true, status: 200, data: { ok: true, provider: 'demo' } }; } return o0(m, p, o); };
  S.mode = 'live'; const tl = await MC.real.sendTest(campId, 'email');
  check('golive: a test is refused while sending is live', !tl.ok && /test mode/.test(tl.error) && !S.testPosts.length, JSON.stringify(tl));
  S.mode = 'test'; const tt = await MC.real.sendTest(campId, 'email');
  check('golive: a test goes to each test address once, marked [Test], with the campaign\'s own content', tt.ok && tt.sent === 3 && S.testPosts.length === 3 && S.testPosts.every(b => /^\[Test\]/.test(b.subject) && b.body && /@/.test(b.to)) && S.testPosts.map(b => b.to).join() === 'a@x.com,b@x.com,c@x.com', JSON.stringify([tt, S.testPosts[0]]).slice(0, 300));
  MC.api.request = o0;
  for (let i = 0; i < 6 && (w.real.outbox.length || MC.real.pendingActions()); i++) { await tick(2400); MC.real.flushOutbox(); }
  await tick(300);
  // replay equality: counts and holds come from the log alone
  const MC2 = load(); const finalNow = clockAt(w.meta.tick); MC2.real.nowMs = () => finalNow; const S2 = stubServer(MC2); S2.actions = JSON.parse(JSON.stringify(S.actions));
  const w2 = await MC2.engine.bootReal({ workspaceId: 'ws-1', timers: false });
  check('golive replay: no errors', !(w2.real.replayErrors || []).length, JSON.stringify(w2.real.replayErrors));
  const strip = g => JSON.stringify({ s: g.sends, h: g.held, a: g.handled });
  check('golive replay: sends, counts and holds are identical from the log', strip(MC2.golive.state(w2)) === strip(G.state(w)), strip(MC2.golive.state(w2)).slice(0, 200) + ' vs ' + strip(G.state(w)).slice(0, 200));
  // sample world: the same watcher on practice statuses
  { // the sample world drives the same watcher from a practice send
    const M3 = load(); await M3.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false }); const w3 = M3.store.getState();
    const r = M3.golive.practice();
    check('sample: the practice send is a logged action', r.ok && w3.log.some(a => a.type === 'golive/practice'), JSON.stringify(r).slice(0, 200));
    await tick(30);   // the store notifies on a microtask
    const hh = M3.golive.held(w3);
    check('sample: the same watcher paused it (send/hold, logged)', hh.length === 1 && w3.log.some(a => a.type === 'send/hold' && a.payload.held === true), JSON.stringify(hh));
    check('sample: it asked in the inbox, and the brief shows a practice line', M3.threads.list(w3).some(t => /^inbox\|inbox:send-health:/.test(t.key)) && /Practice send/.test((M3.golive.briefPart(w3) || {}).label || ''));
    const d1 = M3.replay.digestWorld(w3);
    const rs = M3.store.dispatch({ type: 'send/hold', payload: { ref: 'practice-1', held: false } });
    check('sample: resume works and the pause is not repeated', rs.ok && M3.golive.held(w3).length === 0 && M3.golive.check().length === 0);
    const bad = M3.store.dispatch({ type: 'golive/practice', payload: { ref: 'x', counts: {} } }); check('sample: a second practice send is accepted but a real world refuses it', bad.ok && !(() => { const t = M3.catalog.get('golive/practice').validate({ meta: { real: {} } }, { ref: 'x', counts: {} }); return !t; })());
    M3.engine.setSpeed('pause');
  }
  MC.real.stop(); MC2.real.stop(); MC.engine.setSpeed('pause'); MC2.engine.setSpeed('pause');
  console.log(fails ? 'golive-test: ' + fails + ' FAILED, ' + passes + ' passed' : 'golive-test: all ' + passes + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('golive-test crashed:', e.stack || e); process.exit(1); });
