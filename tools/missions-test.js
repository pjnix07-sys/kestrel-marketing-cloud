// Mission engine tests (Node, loads like tools/smoke.js). Usage: node tools/missions-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
// Engine tests run with the workspace policy open (agents may do everything without asking) so they measure the engine;
// the autonomy-policy section below boots with the real defaults (boot(true)).
async function boot(defaults) {
  const MC = load();
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  if (!defaults) ['send', 'copy', 'audiences', 'budgets'].forEach(k => { const r = MC.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: k, value: true } }); if (!r.ok) throw new Error(r.error); });
  if (!defaults) { const r = MC.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: 'spend', value: 100000 } }); if (!r.ok) throw new Error(r.error); }
  return MC;
}
// One world tick, then one work pulse (the logged mission/work action) if any mission has work pending.
function pulse(MC) { const w = MC.store.getState(); if (!MC.missions.hasWork(w) || MC.guardrails.frozen(w)) return false; const r = MC.store.dispatch({ type: 'mission/work', payload: {}, by: null }); if (!r.ok) throw new Error(r.error); return true; }
function adv(MC, n) { let w = MC.store.getState(); for (let i = 0; i < n; i++) { MC.engine.advance(w); pulse(MC); } return w; }
const MC_ok = r => !!(r && r.ok);
const mission = (MC, id) => MC.store.getState().missions.byId[id];

(async () => {
  let MC = await boot(), w = MC.store.getState();
  // ---- seeds
  check('seed count', w.missions.order.length === 2);
  const s1 = mission(MC, 'm-lhw'), s2 = mission(MC, 'm-bfe');
  check('seed1 waiting with one ask', s1.status === 'waiting' && s1.asks.filter(a => a.status === 'open').length === 1);
  check('seed2 monitoring with replan beat', s2.phase === 'monitoring' && s2.log.some(b => b.kind === 'replan'));
  check('seed artifacts linked', s1.artifacts.some(a => a.id === 'c-lhw') && s2.artifacts.some(a => a.id === 'c-bfe'));

  // ---- parser
  const day = d => MC.time.simDayOfYmd(d);
  const P = t => MC.lead.parse(t, w);
  let p = P('Win back 400 lapsed hikers before Dec 15 without discounting more than 15%');
  check('p1', p.template === 'winback' && p.metric === 'reactivations' && p.target === 400 && p.by === day('2026-12-14') && p.constraints.some(c => c.kind === 'maxDiscountPct' && c.value === 15), JSON.stringify(p));
  p = P('Hit $48k on Black Friday Early Access');
  check('p2', p.template === 'event' && p.metric === 'revenue' && p.target === 48000 && p.event && p.event.day === 20, JSON.stringify(p));
  p = P('Get to $20,000 in sales by Friday, no SMS');
  check('p3', p.metric === 'revenue' && p.target === 20000 && p.constraints.some(c => c.kind === 'excludeChannel' && c.value === 'sms') && p.byGiven, JSON.stringify(p));
  p = P('Launch the Summit Insulated Jacket and drive 250 orders by Dec 10, spend under $3k');
  check('p4', p.template === 'launch' && p.target === 250 && p.by === day('2026-12-10') && p.constraints.some(c => c.kind === 'maxSpend' && c.value === 3000), JSON.stringify(p));
  p = P('Reactivate gift givers in 2 weeks with no discounts');
  check('p5', p.template === 'winback' && p.audience.segmentId === 's-gift' && p.constraints.some(c => c.kind === 'maxDiscountPct' && c.value === 0) && p.by === w.meta.tick / 24 + 14, JSON.stringify(p));
  p = P('Protect the list: keep unsubscribes under 40 through the end of the month, max 2 emails a week');
  check('p6', p.template === 'protect' && p.metric === 'unsubs' && p.target === 40 && p.constraints.some(c => c.kind === 'maxSendsPerWeek' && c.value === 2), JSON.stringify(p));
  p = P('Grow Summit & Peak members by 20% by Dec 20');
  check('p7', p.template === 'grow' && p.growthPct === 20 && p.by === day('2026-12-20'), JSON.stringify(p));
  p = P('Get 300 new sign-ups before Cyber Monday');
  check('p8', p.template === 'grow' && p.target === 300 && p.by === 22, JSON.stringify(p));
  p = P('Win back lapsed customers');
  check('p9', p.template === 'winback' && p.missing.indexOf('target') >= 0 && p.missing.indexOf('deadline') >= 0, JSON.stringify(p));
  p = P('Make the holidays great');
  check('p10', p.missing.indexOf('goal') >= 0, JSON.stringify(p));
  p = P('Sell $5k of trail runner gear by next week, email only');
  check('p11', p.target === 5000 && p.audience.segmentId === 's-runners' && ['sms', 'push', 'social', 'web'].every(c => p.constraints.some(x => x.value === c)) && p.by === w.meta.tick / 24 + 7, JSON.stringify(p));
  p = P('Drive 120 orders from car campers within 10 days, skip push and ads, discount at most 10%');
  check('p12', p.target === 120 && p.audience.segmentId === 's-campers' && p.constraints.some(c => c.value === 'push') && p.constraints.some(c => c.value === 'social') && p.constraints.some(c => c.kind === 'maxDiscountPct' && c.value === 10), JSON.stringify(p));
  p = P('Reach $30k by Dec 1 and keep the discount under 20% off, no more than 3 sends per week');
  check('p13', p.target === 30000 && p.constraints.some(c => c.kind === 'maxSendsPerWeek' && c.value === 3) && p.constraints.some(c => c.kind === 'maxDiscountPct' && c.value === 20), JSON.stringify(p));

  // ---- plan creation + full execution to monitoring (immediate, no waiting on ticks)
  let r = MC.missions.createSync('Win back 400 lapsed hikers before Dec 15 without discounting more than 15%');
  check('create ok', r.ok && r.id, JSON.stringify(r));
  let m = mission(MC, r.id);
  check('plan forms over ticks, not at once', m.plan.every(s => s.status === 'queued' || s.status === 'blocked') && m.phase !== 'monitoring');
  // §2 clock: one dependency level per work pulse; independent steps together
  check('world clock runs in real time, missions on a 1 s pulse', MC.engine.PACE_MS === 3600000 && MC.engine.SPEEDS.live === 3600000 && MC.engine.DEFAULT_SPEED === 'live' && MC.engine.PULSE_MS === 1000);
  adv(MC, 1); m = mission(MC, r.id);
  check('level 1 (goal) claimed and run in one tick', m.plan[0].status === 'done' && m.plan[1].status === 'queued', m.plan.map(s => s.status).join());
  adv(MC, 1); m = mission(MC, r.id);
  check('level 2 (audience) next tick, not the same tick', m.plan[1].status === 'done' && m.plan[2].status === 'queued');
  adv(MC, 1); m = mission(MC, r.id);
  check('level 3 (campaign)', m.plan[2].status === 'done' && m.plan[3].status === 'queued');
  adv(MC, 1); m = mission(MC, r.id);
  check('independent steps run together in one tick', [3, 4, 5, 6].every(i => m.plan[i].status === 'done') && new Set([3, 4, 5, 6].map(i => m.plan[i].doneTick)).size === 1 && m.plan[7].status === 'queued', m.plan.map(s => s.status).join());
  adv(MC, 2); m = mission(MC, r.id);
  check('whole plan in six levels (six ticks)', m.phase === 'monitoring' && m.plan.every(s => s.status === 'done' || s.status === 'skipped'), m.phase);
  adv(MC, 40); m = mission(MC, r.id);
  check('reaches monitoring event-driven', m.phase === 'monitoring' && m.status === 'running' && m.plan.every(s => s.status === 'done' || s.status === 'skipped'), JSON.stringify(m.plan.map(s => s.kind + ':' + s.status)));
  const cid = (m.artifacts.filter(a => a.kind === 'campaign')[0] || {}).id;
  w = MC.store.getState();
  const camp = w.campaigns.byId[cid];
  check('real draft campaign', camp && camp.status === 'draft' && camp.offer !== 'pct25');
  const vs = MC.catalog.variantsOf(w, cid);
  check('variants in review', vs.length > 0 && vs.every(v => v.review === 'in_review'));
  check('launch ask is non-blocking', m.asks.some(a => a.kind === 'launch' && a.status === 'open' && a.blocking === false));
  check('no ticks/seeds in beats', !m.log.some(b => /\b(tick|seed|simulat)/i.test(b.text)));
  adv(MC, 24 * 3);
  m = mission(MC, r.id);
  check('daily check-in beats', m.lastCheckDay !== null && m.log.some(b => b.agentId === 'analyst'));

  // ---- guardrail block -> ask -> answer
    w = MC.store.getState();
  r = MC.missions.createSync('Hit $10k in revenue by Dec 3, SMS only');
  adv(MC, 40);
  m = mission(MC, r.id);
  const blocked = m.plan.filter(s => s.status === 'blocked')[0];
  const ask = m.asks.filter(a => a.status === 'open' && a.kind === 'guardrail')[0];
  check('guardrail blocks and asks', !!blocked && blocked.kind === 'campaign' && ask && m.status === 'waiting', JSON.stringify(m.plan.map(s => s.kind + ':' + s.status)) + ' ' + (w.guardrails && w.guardrails.maxDailySpend));
  if (ask) {
    const ar = MC.missions.answer(m.id, ask.id, ask.options[0]); adv(MC, 40);
    check('answer ok', ar.ok, ar.error);
    m = mission(MC, m.id);
    check('continues after answer', m.phase === 'monitoring' || m.plan.some(s => s.kind === 'campaign' && s.status === 'done'), JSON.stringify(m.plan.map(s => s.kind + ':' + s.status)));
  }
  // clarifying ask
  r = MC.missions.createSync('Win back lapsed customers');
  adv(MC, 5);
  m = mission(MC, r.id);
  const ca = m.asks.filter(a => a.status === 'open')[0];
  check('clarifying ask from Lead', ca && ca.agentId === 'lead' && m.plan[0].status === 'blocked');
  if (ca) { MC.missions.answer(m.id, ca.id, ca.options[1]); adv(MC, 3); m = mission(MC, m.id); const ca2 = m.asks.filter(a => a.status === 'open')[0]; if (ca2) MC.missions.answer(m.id, ca2.id, ca2.options[1]); adv(MC, 40); m = mission(MC, m.id); check('clarified mission proceeds', m.phase === 'monitoring', m.phase + ' ' + m.status); }

  // ---- steer -> replan
  r = MC.missions.createSync('Hit $12k in revenue by Dec 8 with a Cyber Monday push');
  adv(MC, 40);
  m = mission(MC, r.id);
  const before = m.plan.length;
  const sr = MC.missions.steer(m.id, 'no SMS and keep the discount under 10%');
  adv(MC, 40);
  m = mission(MC, m.id);
  const c2 = w.campaigns.byId[(m.artifacts.filter(a => a.kind === 'campaign')[0] || {}).id];
  check('steer adds steps and beats', sr.ok && m.plan.length > before && m.log.some(b => b.kind === 'replan'), JSON.stringify(sr));
  check('steer constraints', m.objective.constraints.some(c => c.kind === 'excludeChannel' && c.value === 'sms') && m.objective.constraints.some(c => c.kind === 'maxDiscountPct' && c.value === 10));
  w = MC.store.getState();
  const c3 = w.campaigns.byId[c2.id];
  check('steer acts on artifacts', c3.channels.indexOf('sms') < 0 && (MC.lead.OFFER_PCT[c3.offer] || 0) <= 10, JSON.stringify([c3.channels, c3.offer]));
  MC.missions.steer(m.id, 'pause until Monday');
  check('pause', mission(MC, m.id).status === 'paused');

  // ---- selectors
  const rows = MC.select.missions(MC.store.getState());
  check('selector rows', rows.length >= 4 && rows[0].progress && rows[0].objective.text);
  check('selector detail', MC.select.mission(MC.store.getState(), 'm-lhw').beats.length > 0 && MC.select.missionAsks(MC.store.getState()).length >= 1 && MC.select.missionAgents(MC.store.getState()).length === 9);

  // ---- seeded ask answer executes real extend
  MC.missions.answer('m-lhw', 'a1', mission(MC, 'm-lhw').asks[0].options[0]);
  adv(MC, 40);
  const lhw = mission(MC, 'm-lhw');
  check('seed ask answered runs to monitoring', lhw.phase === 'monitoring', JSON.stringify(lhw.plan.map(s => s.kind + ':' + s.status)));
  adv(MC, 24 * 5);


  // ---- §5 decisions: every executed step records what the agent weighed
  const decOk = d => d && Array.isArray(d.options) && d.options.length >= 1 && d.options.every(o => o.label && typeof o.value === 'string' && typeof o.note === 'string') && typeof d.chose === 'string' && d.chose && typeof d.why === 'string' && d.why.length > 5;
  {
    let M2 = await boot(), rr = M2.missions.createSync('Win back 400 lapsed hikers before Dec 15 without discounting more than 15%');
    adv(M2, 14);
    const mm = M2.store.getState().missions.byId[rr.id];
    check('every finished step has a decision', mm.plan.every(s => decOk(s.decision)), JSON.stringify(mm.plan.filter(s => !decOk(s.decision)).map(s => s.kind)));
    const dk = k => (mm.plan.filter(s => s.kind === k)[0] || {}).decision;
    check('scout weighs candidate audiences with sizes', dk('audience').options.length >= 2 && dk('audience').options.every(o => /people/.test(o.value)));
    check('copy weighs angles with lift or history', dk('copy').options.length >= 2 && dk('copy').options.every(o => typeof o.value === 'string' && o.value.length));
    check('guard weighs thresholds with people affected', dk('guard').options.length >= 3 && dk('guard').options.every(o => /\d/.test(o.value)));
    check('send-time weighs hours with open shares', dk('sendtime').options.filter(o => /% of opens/.test(o.value)).length >= 2);
    check('pacer weighs channels by next-dollar return', dk('pacer').options.length >= 2 && dk('pacer').options.every(o => /next dollar/.test(o.value)));
    check('decision on the step is linked from its beat', mm.log.some(b => b.stepId && mm.plan.some(s => s.id === b.stepId && s.decision)));
    check('no $0.00 return beat', !mm.log.some(b => /\$0\.00/.test(b.text)) && !mm.plan.some(s => /\$0\.00/.test(JSON.stringify(s.decision))), mm.log.filter(b => /\$0\.00/.test(b.text)).map(b => b.text).join('|'));
    // §5 forecast verdict on mission progress
    const v = M2.missions.verdict(M2.store.getState(), mm);
    check('verdict shape', v && ['value', 'target', 'forecast', 'lo', 'hi', 'by'].every(k => typeof v[k] === 'number') && ['on pace', 'behind', 'ahead', 'too early'].includes(v.verdict) && v.by === mm.objective.by, JSON.stringify(v));
    check('verdict stored on progress by the monitor step', mm.progress && ['on pace', 'behind', 'ahead', 'too early'].includes(mm.progress.verdict) && mm.progress.by === mm.objective.by, JSON.stringify(mm.progress));
    M2.metrics.mission = () => ({ value: 100, forecast: { value: 312, lo: 260, hi: 365 } });
    const v2 = M2.missions.verdict(M2.store.getState(), mm);
    check('verdict reads MC.metrics.mission when present', v2.value === 100 && v2.forecast === 312 && v2.lo === 260 && v2.hi === 365 && /312/.test(v2.text) && /260/.test(v2.text), JSON.stringify(v2));
    // §5 asks count: MC.metrics.asks wins when present
    const wA = M2.store.getState(), cnt = M2.missions.openAskCount(wA), real = M2.metrics.asks;
    check('open asks come from MC.metrics.asks when present', typeof real !== 'function' || cnt === real(wA).count, cnt);
    M2.metrics.asks = () => ({ count: 7 });
    check('openAskCount follows the metrics selector', M2.missions.openAskCount(wA) === 7);
    M2.metrics.asks = real; if (typeof real !== 'function') delete M2.metrics.asks;
    delete M2.metrics.mission;
    // waiting for sign-off always has an ask behind it
    const launchOpen = () => mission(M2, rr.id).asks.some(a => a.kind === 'launch' && a.status === 'open');
    check('draft campaign has an open sign-off ask', launchOpen());
    const la = mission(M2, rr.id).asks.filter(a => a.kind === 'launch')[0];
    M2.missions.answer(rr.id, la.id, 'Not yet');
    check('answered "not yet" has no open ask right away', !launchOpen());
    adv(M2, 24 * 4);
    check('sign-off ask comes back after a "not yet"', launchOpen());
    // a plan with no hand-off step still raises the ask
    const w3 = M2.store.getState(), base = M2.lead.plan(w3, 'Hit $9k in revenue by Dec 9');
    const pl = base.plan.filter(s => s.kind !== 'handoff').map(s => Object.assign({}, s, { needs: s.needs.filter(n => base.plan.find(x => x.id === n).kind !== 'handoff') }));
    const cr = M2.store.dispatch({ type: 'mission/create', payload: { goalText: 'Hit $9k in revenue by Dec 9', title: base.title, objective: base.objective, plan: pl, asks: [], data: base.data, brain: 'rules' } });
    check('plan without hand-off created', cr.ok, cr.error);
    adv(M2, 12);
    const m3 = mission(M2, cr.created[0]), beat3 = m3.log.filter(b => /needs your sign-off/.test(b.text))[0];
    check('no hand-off step still raises the sign-off ask', m3.phase === 'monitoring' && m3.asks.some(a => a.kind === 'launch' && a.status === 'open'), m3.phase + JSON.stringify(m3.asks.map(a => a.kind + a.status)));
    check('"waiting for sign-off" appears only with an open ask', !beat3 || m3.asks.some(a => a.kind === 'launch'));
  }

  // ---- §5 steering: diff beats; removing a channel removes it everywhere
  {
    let M3 = await boot(), rr = M3.missions.createSync('Hit $12k in revenue by Dec 8 with a Cyber Monday push');
    adv(M3, 10);
    let mm = mission(M3, rr.id), c0 = M3.store.getState().campaigns.byId[mm.data.campaignId];
    check('campaign starts with sms', c0.channels.indexOf('sms') >= 0 && M3.catalog.variantsOf(M3.store.getState(), c0.id, 'sms').length > 0);
    M3.missions.steer(rr.id, 'skip SMS, spend under $2k and discounts under 10%');
    adv(M3, 10);
    const w4 = M3.store.getState(); mm = mission(M3, rr.id); const c1 = w4.campaigns.byId[c0.id];
    check('sms gone from campaign channels', c1.channels.indexOf('sms') < 0);
    check('sms gone from budget, alloc, send hours, paused map', !('sms' in c1.budget.byChannel) && !('sms' in c1.alloc) && !('sms' in c1.sendHour) && !('sms' in c1.channelPaused));
    check('sms gone from the journey', !c1.journey.steps.some(s => s.channel === 'sms') && JSON.stringify(c1.journey.steps).indexOf('sms') < 0);
    check('sms gone from published messages', M3.catalog.variantsOf(w4, c1.id).every(v => v.channel !== 'sms'));
    check('sms gone from mission notes', (mm.data.channels || []).indexOf('sms') < 0 && ((mm.data.content || {}).channels || []).indexOf('sms') < 0 && (!mm.data.optimalSplit || !('sms' in mm.data.optimalSplit)));
    check('budget total respects the spend limit', c1.budget.total <= 2000, c1.budget.total);
    check('later steps (rewrite) do not bring sms back', M3.catalog.variantsOf(w4, c1.id).every(v => v.channel !== 'sms') && mm.plan.every(s => s.status === 'done' || s.status === 'skipped'));
    const diffs = mm.log.filter(b => b.diff && b.diff.length);
    check('steering beats carry diffs {what, from, to}', diffs.length >= 3 && diffs.every(b => b.diff.every(d => d.what && typeof d.from === 'string' && typeof d.to === 'string')), JSON.stringify(diffs.map(b => b.diff)));
    check('channel diff names the removal', diffs.some(b => b.diff.some(d => d.what === 'Channels' && /SMS/.test(d.from) && !/SMS/.test(d.to))));
    check('offer and budget diffs', diffs.some(b => b.diff.some(d => d.what === 'Offer')) && diffs.some(b => b.diff.some(d => /udget/.test(d.what) && /\$2,000/.test(d.to))));
    check('pacer pushes back on the spend cut (disagree beat with both sides + resolution)', mm.log.some(b => b.kind === 'disagree' && b.agentId === 'pacer' && b.sides.length === 2 && b.sides.every(x => x.position) && b.resolution), JSON.stringify(mm.log.filter(b => b.kind === 'disagree')));
    check('no sms mention in later beats about the campaign channels', !mm.log.slice(-3).some(b => /email, sms/i.test(b.text)));
    // "no SMS" given in the goal itself never puts sms in
    let r4 = M3.missions.createSync('Hit $10k in revenue by Dec 8, skip SMS'); adv(M3, 10);
    const m4 = mission(M3, r4.id), c4 = M3.store.getState().campaigns.byId[m4.data.campaignId];
    check('goal-time "skip SMS" keeps sms out', c4.channels.indexOf('sms') < 0 && M3.catalog.variantsOf(M3.store.getState(), c4.id, 'sms').length === 0 && !JSON.stringify(c4.journey.steps).includes('sms'));
    // the new catalog action refuses to empty a campaign
    const w6 = M3.store.getState(), cd = w6.campaigns.byId[c1.id];
    const ra = M3.catalog.apply(w6, { type: 'campaign/dropChannel', payload: { id: cd.id, channel: 'email' } }, { origin: 'agent:planner' });
    check('agents may not drop channels outside a mission', !ra.ok, ra.error);
    let rl = null;
    cd.channels.slice().forEach(ch => { rl = M3.catalog.apply(M3.store.getState(), { type: 'campaign/dropChannel', payload: { id: cd.id, channel: ch } }, { origin: 'agent:planner', mission: true }); });
    check('a campaign always keeps one channel', M3.store.getState().campaigns.byId[cd.id].channels.length === 1 && rl && !rl.ok);
  }

  // ---- §5 disagreement: Fatigue Guard vs the send
  {
    let M4 = await boot(), w5 = M4.store.getState();
    const P = w5.profiles;
    for (let i = 0; i < P.n; i++) for (let k = 0; k < 21; k++) P.sent7[i * 21 + k] = i % 3 === 0 ? 2 : 0;   // a third of everyone is over a 3 a week limit
    let rr = M4.missions.createSync('Win back 400 lapsed hikers before Dec 15, no more than 3 emails a week');
    adv(M4, 10);
    const mm = mission(M4, rr.id), dis = mm.log.filter(b => b.kind === 'disagree' && b.agentId === 'guard')[0];
    check('Fatigue Guard disagrees with the proposed send', !!dis && dis.sides.length === 2 && dis.sides.some(x => x.agentId === 'guard') && dis.sides.some(x => x.agentId === 'copy' || x.agentId === 'planner') && /rest|Guard/i.test(dis.resolution), JSON.stringify(mm.log.filter(b => b.agentId === 'guard')));
    check('the disagreement is resolved by real suppression', mm.plan.filter(s => s.kind === 'guard')[0].actions.some(a => a.type === 'profiles/suppress' && a.count > 0));
    // Budget Pacer pushes back on asking for more budget
    const rm = M4.lead.remediate(M4.store.getState(), mm, { pace: 0.5, forecast: 200, target: 400, daysLeft: 6, campaignId: null, replans: 2, linked: false, pacer: { marginal: 0.4, lowCh: 'push', hiCh: 'email' } });
    const pd = rm.beats.filter(b => b.kind === 'disagree')[0];
    check('Pacer pushes back on an over-budget ask', pd && pd.agentId === 'pacer' && pd.sides.length === 2 && pd.resolution && rm.asks.length === 1 && /Budget Pacer/.test(rm.asks[0].why), JSON.stringify(rm));
    const rm2 = M4.lead.remediate(M4.store.getState(), mm, { pace: 0.5, forecast: 200, target: 400, daysLeft: 6, campaignId: null, replans: 2, linked: false, pacer: { marginal: 1.8, lowCh: 'push', hiCh: 'email' } });
    check('Pacer agrees when more budget pays back', !rm2.beats.some(b => b.kind === 'disagree') && /agrees/.test(rm2.asks[0].why));
  }

  // ---- work pulse: steps advance without the world clock; stops when idle; replay reproduces it
  {
    const P = await boot();
    const r5 = P.missions.createSync('Win back 400 lapsed hikers before Dec 15 without discounting more than 15%');
    const t0 = P.store.getState().meta.tick, log0 = P.store.getState().log.length;
    check('pulse pending after create', P.missions.hasWork(P.store.getState()));
    let pulses = 0; while (P.missions.hasWork(P.store.getState()) && pulses < 40) { P.engine.pulse(); pulses++; }
    let pm = mission(P, r5.id), pw = P.store.getState();
    check('pulses advance steps without advancing meta.tick', pw.meta.tick === t0 && pm.phase === 'monitoring' && pm.plan.every(s => s.status === 'done' || s.status === 'skipped'), pw.meta.tick + ' ' + t0 + ' ' + pm.phase);
    check('whole plan takes six pulses (one level each)', pulses >= 6 && pulses <= 8, String(pulses));
    check('every pulse is a logged mission/work action', pw.log.length - log0 === pulses && pw.log.slice(log0).every(e => e.type === 'mission/work' && e.tick === t0), pw.log.slice(log0).map(e => e.type).join());
    check('pulse stops when idle', !P.missions.hasWork(pw) && P.engine.pulse() === false && !P.engine.pulsePending() && pw.log.length - log0 === pulses);
    const lenIdle = pw.log.length; P.engine.pulse(); P.engine.pulse();
    check('idle pulses log nothing', P.store.getState().log.length === lenIdle);
    check('validate rejects work when idle', !P.store.dispatch({ type: 'mission/work', payload: {}, by: null }).ok);
    // answering / steering re-arms the pulse
    const r6 = P.missions.createSync('Hit $10k in revenue by Dec 3, SMS only');
    let g = 0; while (P.missions.hasWork(P.store.getState()) && g++ < 40) P.engine.pulse();
    const m6 = mission(P, r6.id), ask6 = m6.asks.filter(a => a.status === 'open' && a.blocking)[0];
    if (ask6) {
      check('blocked mission is idle', !P.missions.hasWork(P.store.getState()));
      P.missions.answer(m6.id, ask6.id, ask6.options[0]);
      check('answer re-arms the pulse', P.missions.hasWork(P.store.getState()));
      g = 0; while (P.missions.hasWork(P.store.getState()) && g++ < 40) P.engine.pulse();
    }
    P.engine.advance(P.store.getState()); // a world tick adds no step work by itself
    // replay: tick, pulses and user actions in one log reproduce the digest
    P.engine.advance(P.store.getState());
    const lv = P.store.getState(), ldig = P.replay.digestWorld(lv).state;
    check('log contains pulses', lv.log.filter(e => e.type === 'mission/work').length >= 6);
    const prep = await P.replay.run({ seed: lv.meta.seed, seedTarget: lv.meta.seedTarget, log: lv.log.slice(), toTick: lv.meta.tick });
    check('replay of a log with pulses reproduces the digest', P.replay.digestWorld(prep).state === ldig, ldig + ' ' + P.replay.digestWorld(prep).state);
    check('replay had no diverging action', !prep._diverged, JSON.stringify(prep._diverged));
  }

  // ---- lane B: autonomy policy and Stop everything
  {
    const M = await boot(true); let w = M.store.getState();
    const GR = M.guardrails, F = M.F;
    const sentSoFar = () => { const x = M.store.getState(); let s = 0; x.metrics.days.forEach(d => { s += d.tot[F.SENT] + d.tot[F.IMPR]; }); return s; };
    // defaults: approved sends yes, everything new asks
    let eff = GR.policy(w, null);
    check('policy defaults', eff.send === true && eff.copy === false && eff.audiences === false && eff.budgets === false && eff.spend === 0 && eff.source.copy === 'default', JSON.stringify(eff));
    // a copy proposal asks by default, and not once the policy allows it
    const copyProp = { agentId: 'copy', actions: [{ type: 'variant/create', payload: { variant: { campaignId: 'c-lhw' } } }] };
    const gate = GR.policyGate(w, copyProp);
    check('new copy asks by default', !!gate && gate.key === 'copy', JSON.stringify(gate));
    let r = M.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: 'copy', value: true }, by: 'admin' });
    check('workspace policy set', r.ok && GR.policy(M.store.getState(), null).copy === true && GR.policyGate(M.store.getState(), copyProp) === null, JSON.stringify(r));
    // per-goal override and clear
    r = M.store.dispatch({ type: 'policy/set', payload: { scope: 'm-lhw', key: 'copy', value: false }, by: 'manager' });
    check('goal override wins', r.ok && GR.policy(M.store.getState(), 'm-lhw').copy === false && GR.policy(M.store.getState(), 'm-lhw').source.copy === 'goal' && GR.policy(M.store.getState(), 'm-bfe').copy === true);
    check('goal override gates a goal campaign', !!GR.policyGate(M.store.getState(), copyProp) && GR.policyGate(M.store.getState(), copyProp).goal === 'm-lhw');
    r = M.store.dispatch({ type: 'policy/set', payload: { scope: 'm-lhw', key: 'copy', value: null }, by: 'manager' });
    check('clearing an override follows the workspace', r.ok && GR.policy(M.store.getState(), 'm-lhw').source.copy === 'workspace');
    // validation and roles
    check('workspace policy needs settings permission', !M.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: 'send', value: false }, by: 'manager' }).ok);
    check('goal policy needs approve permission', !M.store.dispatch({ type: 'policy/set', payload: { scope: 'm-lhw', key: 'send', value: false }, by: 'analyst' }).ok);
    check('policy rejects bad key, value and goal', !M.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: 'x', value: true }, by: 'admin' }).ok && !M.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: 'spend', value: -5 }, by: 'admin' }).ok && !M.store.dispatch({ type: 'policy/set', payload: { scope: 'nope', key: 'send', value: true }, by: 'admin' }).ok);
    // spend ceiling per day
    const c = w.campaigns.byId['c-bfe'], tot = c.budget.total, ch = Object.keys(c.budget.byChannel)[0];
    const up = { agentId: 'pacer', actions: [{ type: 'campaign/setBudget', payload: { id: 'c-bfe', byChannel: { [ch]: c.budget.byChannel[ch] + 2000 } } }] };
    check('more money asks while the daily limit is $0', GR.policyGate(M.store.getState(), up) && GR.policyNeeds(M.store.getState(), up).keys.indexOf('spend') >= 0, JSON.stringify(GR.policyNeeds(M.store.getState(), up)));
    M.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: 'budgets', value: true }, by: 'admin' });
    M.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: 'spend', value: 100000 }, by: 'admin' });
    check('a high enough daily limit lets it through', GR.policyGate(M.store.getState(), up) === null, JSON.stringify(GR.policyGate(M.store.getState(), up)));
    M.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: 'budgets', value: false }, by: 'admin' });
    M.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: 'spend', value: 0 }, by: 'admin' });
    M.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: 'copy', value: false }, by: 'admin' });

    // Stop everything (let agents settle in first so autopilot has things to do)
    for (let i = 0; i < 100; i++) M.engine.advance(M.store.getState());
    w = M.store.getState();
    const autoBefore = Object.values(w.proposals.byId).filter(x => x.status === 'auto').length;
    check('analyst cannot stop everything', !M.store.dispatch({ type: 'workspace/freeze', payload: { on: true }, by: 'analyst' }).ok);
    check('resume with nothing stopped is refused', !M.store.dispatch({ type: 'workspace/freeze', payload: { on: false }, by: 'manager' }).ok);
    const sent0 = sentSoFar();
    M.engine.advance(M.store.getState()); M.engine.advance(M.store.getState());
    const flowing = sentSoFar() - sent0;
    r = M.store.dispatch({ type: 'workspace/freeze', payload: { on: true, reason: 'Wrong offer in the copy' }, by: 'manager' });
    check('stop everything', r.ok && GR.frozen(M.store.getState()) && M.store.getState().freeze.reason === 'Wrong offer in the copy', JSON.stringify(r));
    check('stopping twice is refused', !M.store.dispatch({ type: 'workspace/freeze', payload: { on: true }, by: 'manager' }).ok);
    const sent1 = sentSoFar(), w1 = M.store.getState(), m1 = w1.missions, tick1 = w1.meta.tick;
    for (let i = 0; i < 150; i++) M.engine.advance(M.store.getState());
    check('no sends go out while stopped', flowing > 0 && sentSoFar() === sent1, flowing + ' ' + (sentSoFar() - sent1));
    check('no pulse and no mission steps while stopped', M.engine.pulse() === false && M.store.getState().missions === m1);
    const wf = M.store.getState(), autoDuring = Object.values(wf.proposals.byId).filter(x => x.status === 'auto').length;
    check('no agent change applies on its own while stopped', autoDuring === autoBefore, autoBefore + ' ' + autoDuring);
    const sum = GR.freezeSummary(wf), heldIds = GR.heldProposals(wf);
    check('held items are counted', sum.on && sum.sends >= 1 && sum.proposals === heldIds.length && sum.steps >= sum.proposals && heldIds.length > 0 && heldIds.every(id => wf.proposals.byId[id].status === 'pending' && wf.proposals.byId[id].reason.indexOf('Held') === 0), JSON.stringify(sum));
    check('proposals still queue while stopped', Object.values(wf.proposals.byId).some(x => x.tick > tick1 && x.status === 'pending'));
    const dg = M.replay.digestWorld(M.store.getState()).state;
    // resume
    r = M.store.dispatch({ type: 'workspace/freeze', payload: { on: false }, by: 'manager' });
    const wr = M.store.getState();
    check('resume lists what was held and releases it', r.ok && !GR.frozen(wr) && wr.freeze.last && wr.freeze.last.released.sends === sum.sends && wr.freeze.last.released.proposals === heldIds.length && GR.heldProposals(wr).length === 0 && heldIds.every(id => wr.proposals.byId[id].status !== 'pending' || wr.proposals.byId[id].held === false), JSON.stringify(wr.freeze));
    const sent2 = sentSoFar(); for (let i = 0; i < 6; i++) M.engine.advance(M.store.getState());
    check('sends carry on after resume', sentSoFar() > sent2 && M.missions.hasWork(M.store.getState()) === M.missions.hasWork(M.store.getState()));
    // stop/resume replays exactly
    const live = M.store.getState(), ldig = M.replay.digestWorld(live).state;
    check('freeze and policy are in the state digest', M.replay.digestWorld(live).parts.entities !== M.replay.digestWorld(Object.assign({}, live, { freeze: undefined, policy: undefined })).parts.entities);
    const rep = await M.replay.run({ seed: live.meta.seed, seedTarget: live.meta.seedTarget, log: live.log.slice(), toTick: live.meta.tick });
    check('stop and resume replay exactly', M.replay.digestWorld(rep).state === ldig && !rep._diverged, JSON.stringify(rep._diverged) + ldig + ' ' + M.replay.digestWorld(rep).state);
    check('two freezes and a policy in the log', live.log.filter(e => e.type === 'workspace/freeze').length === 2 && live.log.some(e => e.type === 'policy/set'));
  }

  // ---- lane C: reversible or not, before you approve (MC.catalog.reversibility / askReversibility)
  {
    const M = await boot(); let w = M.store.getState();
    for (let i = 0; i < 72; i++) M.engine.advance(w);
    w = M.store.getState();
    const CT = M.catalog, dig0 = M.replay.digestWorld(w).state;
    const pend = Object.values(w.proposals.byId).filter(p => p.status === 'pending');
    const byKind = k => pend.find(p => p.kind === k);
    // every action type an agent can propose has a row in the table
    const types = new Set(); Object.values(w.proposals.byId).forEach(p => p.actions.forEach(a => types.add(a.type)));
    check('undo table covers every proposed action type', [...types].every(t => CT.UNDO_TABLE[t]), [...types].filter(t => !CT.UNDO_TABLE[t]).join());
    const st = byKind('send-time'), rv = st && CT.reversibility(w, st);
    check('setting change on a live campaign: undo, says what comes back', rv && rv.level === 'undo' && /back to 9 am/.test(rv.text) && /already sent stay sent/.test(rv.text), rv && rv.text);
    const bt = byKind('block-test'), rb = bt && CT.reversibility(w, bt);
    check('new live copy on a live campaign: final, with a head count', rb && rb.level === 'final' && rb.recipients > 0 && new RegExp('go out to about ' + rb.recipients.toLocaleString('en-US') + ' people').test(rb.label) && /^Can’t be undone/.test(rb.label), rb && rb.text);
    const cd = byKind('campaign-draft'), rc = cd && CT.reversibility(w, cd);
    check('draft campaign: undoable until the first send', rc && rc.level === 'until-send' && /^Can be undone until the first send/.test(rc.text) && /nothing sends/.test(rc.text), rc && rc.text);
    const rt = byKind('retarget'), rr = rt && CT.reversibility(w, rt);
    check('adding an audience to a live campaign is final and high risk needs a second person', rr && rr.level === 'final' && rr.recipients > 0 && /second person/.test(rr.text), rr && rr.text);
    const ns = byKind('new-segment'), rn = ns && CT.reversibility(w, ns);
    check('a new segment is plainly undoable', rn && rn.level === 'undo' && /removes the new segment/.test(rn.text), rn && rn.text);
    const ts = Object.values(w.proposals.byId).find(p => p.kind === 'fatigue-suppress'), rs = ts && CT.reversibility(w, ts);
    check('resting people says how many come back', rs && rs.level === 'undo' && /lets \d+ (people|person) be messaged again/.test(rs.text), rs && rs.text);
    // goal decisions
    const ask = (mid, i) => w.missions.byId[mid].asks[i];
    const al = CT.askReversibility(w, w.missions.byId['m-bfe'], ask('m-bfe', 0));
    check('launch ask: until the first send, nothing sends yet, says how many it reaches', al.level === 'until-send' && /Nothing sends until you schedule/.test(al.text) && /about [\d,]+ people/.test(al.text), al.text);
    const ae = CT.askReversibility(w, w.missions.byId['m-lhw'], ask('m-lhw', 0));
    check('extend ask: undoable, restores the end date', ae.level === 'undo' && /restores the previous end date/.test(ae.text), ae.text);
    const gm = { data: { campaignId: 'c-lhw' } };
    const ag = CT.askReversibility(w, gm, { kind: 'guardrail', options: ['Lower it to $2,000', 'Stop here'], fix: { overrides: { budget: 2000 } } });
    check('guardrail ask: changes the draft only', ag.level === 'until-send' && /Lowers the draft’s budget to \$2,000/.test(ag.text) && /nothing sends/.test(ag.text), ag.text);
    const af = CT.askReversibility(w, gm, { kind: 'goal-field', field: 'target', options: [] });
    check('goal-field ask: setup only', af.level === 'undo' && /Nothing sends/.test(af.text), af.text);
    check('unknown ask kinds still say nothing sends', CT.askReversibility(w, gm, { kind: 'info' }).level === 'undo');
    // pure: no state change, replay untouched
    check('reversibility reads state only', M.replay.digestWorld(M.store.getState()).state === dig0);
    // after approval the card can say how to undo
    const ap = M.store.dispatch({ type: 'proposal/approve', payload: { id: st.id }, by: null });
    const after = CT.reversibility(M.store.getState(), M.store.getState().proposals.byId[st.id]);
    check('approved change keeps an "after" line with the way back', ap.ok && /^To undo, press Undo/.test(after.after), JSON.stringify([ap, after]));
    check('final after-line says sent messages stay sent', /can’t be recalled/.test(rb.after), rb.after);
  }

  // ---- brief-back intake (Phase 1 lane A): the Planner restates the goal before anything runs; unreadable or unbounded lines are questions
  {
    const BM = await boot(), bw = BM.store.getState(), bb = (t, o) => BM.missions.briefBack(t, o || {}, bw);
    const q = b => b.questions.join(',');
    let b = bb('Grow revenue as much as you can this quarter, spend whatever it takes');
    check('bb1 revenue goal read as revenue, not sign-ups', b.metric === 'revenue', b.metric);
    check('bb1 unreadable target is a question', q(b).indexOf('target') >= 0 && !b.fields.filter(f => f.key === 'target')[0].text);
    check('bb1 unbounded spend is a question, start off', q(b).indexOf('budget') >= 0 && b.unbounded && !b.canStart && b.maxSpend === null);
    check('bb1 a ceiling answer keeps the target question open', !bb('Grow revenue as much as you can this quarter, spend whatever it takes', { edit: { maxSpend: 8000 } }).canStart);
    b = bb('Win back 300 lapsed customers before Dec 20 without discounting more than 10%');
    check('bb2 reads metric, target, deadline, discount', b.metric === 'reactivations' && b.objective === null && q(b) === 'budget' && b.fields.filter(f => f.key === 'discount')[0].value === 10, q(b));
    check('bb2 asks for a ceiling when none given', !b.canStart && b.maxSpend === null && b.worstCase === '');
    b = bb('Win back 300 lapsed customers before Dec 20 without discounting more than 10%', { edit: { maxSpend: 2500 } });
    check('bb2 start allowed with ceiling', b.canStart && b.objective.target === 300 && b.constraints.some(c => c.kind === 'maxSpend' && c.value === 2500) && b.constraints.some(c => c.kind === 'maxDiscountPct' && c.value === 10));
    check('bb2 worst case states the ceiling', /At most \$2,500 spent.*you get 0 win-backs/.test(b.worstCase), b.worstCase);
    b = bb('Get more sign-ups');
    check('bb3 no number or date: target, deadline and budget are questions', q(b) === 'target,deadline,budget' && !b.canStart, q(b));
    b = bb('Hit $30k from the Holiday Gift Guide by Dec 22 with at most $5k spend, no SMS');
    check('bb4 fully specified can start', b.canStart && b.objective.metric === 'revenue' && b.objective.target === 30000 && b.maxSpend === 5000 && b.skip.indexOf('sms') >= 0 && b.use.indexOf('sms') < 0, q(b));
    check('bb4 sms excluded in constraints', b.constraints.some(c => c.kind === 'excludeChannel' && c.value === 'sms'));
    b = bb('Hit $30k from the Holiday Gift Guide by Dec 22 with at most $5k spend', { channels: ['email', 'push'], budget: 3000 });
    check('bb4 form channels and budget apply (budget field wins)', b.use.join() === 'email,push' && b.maxSpend === 3000, b.use.join() + ' ' + b.maxSpend);
    b = bb('Protect the list: keep unsubscribes under 0.3% this month');
    check('bb5 a rate becomes a question about people, no spend needed', b.metric === 'unsubs' && q(b) === 'target' && !b.needsSpend && /contacts/.test(b.fields.filter(f => f.key === 'target')[0].question));
    b = bb('Protect the list: keep unsubscribes under 0.3% this month', { edit: { target: 18 } });
    check('bb5 answered protect goal starts without a ceiling', b.canStart && b.maxSpend === null && !b.constraints.some(c => c.kind === 'maxSpend') && /Nothing is spent/.test(b.worstCase));
    b = bb('Launch the Basecamp stove to trail runners by Dec 10');
    check('bb6 launch without a target asks for it and the ceiling', b.metric === 'orders' && q(b) === 'target,budget', q(b));
    check('bb deadline in the past is a question', q(bb('Hit $30k by Nov 1 with at most $5k spend')).indexOf('deadline') >= 0);
    check('bb unreadable deadline text is refused by the parser', BM.lead.parseDeadline(bw, 'whenever') === null && BM.lead.parseDeadline(bw, 'Dec 20').day === BM.time.simDayOfYmd('2026-12-20'));
    // start: the confirmed values win, no hidden defaults, nothing runs before Start
    const nBefore = bw.missions.order.length;
    check('briefBack changes no state', BM.store.getState().missions.order.length === nBefore);
    b = bb('Get more sign-ups', { edit: { target: 150, by: BM.time.simDayOfYmd('2026-12-18'), maxSpend: 1200 } });
    check('bb3 answered', b.canStart && b.objective.target === 150, q(b));
    const bs = BM.missions.startSync('Get more sign-ups', b, bw);
    const bm = bs.ok && mission(BM, bs.id);
    check('start creates the mission with the confirmed objective', bs.ok && bm.objective.target === 150 && bm.objective.metric === 'signups' && bm.objective.by === BM.time.simDayOfYmd('2026-12-18')
      && bm.objective.constraints.some(c => c.kind === 'maxSpend' && c.value === 1200), bs.error);
    check('start with an open question is refused', !BM.missions.startSync('Get more sign-ups', bb('Get more sign-ups'), bw).ok);
    // the goal's spend ceiling holds: the drafted campaign and later agent raises stay within it
    adv(BM, 24 * 6);
    const bm2 = mission(BM, bs.id), bc = bm2.data && bm2.data.campaignId && BM.store.getState().campaigns.byId[bm2.data.campaignId];
    check('campaign made for the goal stays within the ceiling', !!bc && bc.budget.total <= 1200, bc && bc.budget.total);
    if (bc) {
      const by = Object.assign({}, bc.budget.byChannel), k = Object.keys(by)[0]; by[k] += 5000;
      const rr = BM.catalog.apply(BM.store.getState(), { type: 'campaign/setBudget', payload: { id: bc.id, byChannel: by } }, { origin: 'agent:pacer', tick: BM.store.getState().meta.tick, mission: true });
      check('an agent raising it past the ceiling is refused', !rr.ok && /ask you first/.test(rr.error || ''), JSON.stringify(rr.error));
    }
    // same inputs, same result, twice, and replay agrees
    async function bbRun() { const X = await boot(); const bx = X.missions.briefBack('Win back 300 lapsed customers before Dec 20', { edit: { maxSpend: 2500 } }, X.store.getState()); X.missions.startSync('Win back 300 lapsed customers before Dec 20', bx, X.store.getState()); adv(X, 48); return X; }
    const X1 = await bbRun(), X2 = await bbRun(), xs = X1.store.getState();
    check('brief-back start is deterministic', X1.replay.digestWorld(xs).state === X2.replay.digestWorld(X2.store.getState()).state);
    const xrep = await X1.replay.run({ seed: xs.meta.seed, seedTarget: xs.meta.seedTarget, log: xs.log.slice(), toTick: xs.meta.tick });
    check('brief-back start replays exactly', X1.replay.digestWorld(xrep).state === X1.replay.digestWorld(xs).state && !xrep._diverged);
  }

  // ---- determinism + replay
  async function scenario() {
    const M = await boot();
    M.missions.createSync('Win back 400 lapsed hikers before Dec 15 without discounting more than 15%');
    adv(M, 30);
    M.missions.createSync('Hit $9k in revenue by Dec 5');
    adv(M, 30);
    M.missions.steer(M.store.getState().missions.order.slice(-1)[0], 'no push');
    adv(M, 24 * 4);
    return M;
  }
  const A = await scenario(), B = await scenario();
  const dig = M => ({ s: M.replay.digestWorld(M.store.getState()).state, m: M.util.digest(M.store.getState().missions) });
  const da = dig(A), db = dig(B);
  check('deterministic digests', da.s === db.s && da.m === db.m, JSON.stringify([da, db]));
  const live = A.store.getState();
  check('state digest covers missions', A.replay.digestWorld(live).parts.entities !== undefined && JSON.stringify(Object.keys(live.meta)).indexOf('seedTarget') >= 0);
  A.data.seedTarget = 0; // a different boot date must not change replay
  const rep = await A.replay.run({ seed: live.meta.seed, seedTarget: live.meta.seedTarget, log: live.log.slice(), toTick: live.meta.tick });
  const dr = { s: A.replay.digestWorld(rep).state, m: A.util.digest(rep.missions) };
  check('replay equality', dr.s === da.s && dr.m === da.m, JSON.stringify([dr, da]));

  // ---- autonomy policy on goal steps
  {
    const TXT = 'Win back 300 lapsed customers before Dec 20';
    const run = async (setup) => {
      const X = await boot(true), r = X.missions.createSync(TXT); if (!r.ok) throw new Error(r.error);
      const id = X.store.getState().missions.order.slice(-1)[0];
      if (setup) setup(X, id);
      adv(X, 12); return { X, id };
    };
    const openPolicy = (X, id) => mission(X, id).asks.filter(a => a.kind === 'policy' && a.status === 'open')[0];
    // 1 ask raised when the policy says ask (the default for new copy, audiences and budgets)
    let { X: P1, id: p1 } = await run();
    let a1 = openPolicy(P1, p1), pm = mission(P1, p1);
    check('pol1 ask raised on the first thing that asks', !!a1 && a1.blocking && /^This goal is set to ask before /.test(a1.why), JSON.stringify(a1));
    check('pol1 ask has options incl. allow from now on', !!a1 && a1.options.indexOf('Allow for this goal from now on') >= 0);
    check('pol1 step is blocked and goal waiting', !!a1 && pm.plan.filter(s => s.id === a1.stepId)[0].status === 'blocked' && pm.status === 'waiting');
    check('pol1 nothing was created behind the ask', !!a1 && a1.policyKey === 'audiences' ? !pm.data.campaignId : true);
    // 2 per-goal override lets the step proceed with no ask for that line
    let { X: P2, id: p2 } = await run((X, id) => {
      ['audiences', 'copy', 'budgets'].forEach(k => { const r = X.store.dispatch({ type: 'policy/set', payload: { scope: id, key: k, value: true } }); if (!r.ok) throw new Error(r.error); });
    });
    check('pol2 no policy ask when allowed', !mission(P2, p2).asks.some(a => a.kind === 'policy'), JSON.stringify(mission(P2, p2).asks.map(a => a.kind)));
    check('pol2 goal proceeds to monitoring', mission(P2, p2).phase === 'monitoring', mission(P2, p2).phase + ' ' + mission(P2, p2).status);
    // 3 yes proceeds once; allow-from-now-on sets the goal override and the same line is not asked again
    const key1 = a1.policyKey;
    check('pol3 answer yes proceeds without an override', MC_ok(P1.missions.answer(p1, a1.id, 'Yes, go ahead')) && !((P1.store.getState().policy || {}).goals || {})[p1]);
    adv(P1, 12);
    let seen = {}, guard = 0, ans = openPolicy(P1, p1);
    while (ans && guard++ < 10) { seen[ans.policyKey] = (seen[ans.policyKey] || 0) + 1; P1.missions.answer(p1, ans.id, 'Allow for this goal from now on'); adv(P1, 12); ans = openPolicy(P1, p1); }
    const ov = ((P1.store.getState().policy || {}).goals || {})[p1] || {};
    check('pol3 allow from now on sets the goal override', Object.keys(seen).length > 0 && Object.keys(seen).every(k => ov[k] === true), JSON.stringify([seen, ov]));
    check('pol3 each line asked once', Object.keys(seen).every(k => seen[k] === 1), JSON.stringify(seen));
    check('pol3 policy/set is in the log for that goal', P1.store.getState().log.some(e => e.type === 'policy/set' && e.payload && e.payload.scope === p1));
    check('pol3 workspace default unchanged', P1.guardrails.policy(P1.store.getState(), null)[key1] === false);
    check('pol3 goal reaches monitoring', mission(P1, p1).phase === 'monitoring', mission(P1, p1).phase + ' ' + mission(P1, p1).status);
    // 4 skip leaves the step skipped, not done
    let { X: P4, id: p4 } = await run(); const a4 = openPolicy(P4, p4);
    P4.missions.answer(p4, a4.id, 'Skip this step');
    check('pol4 skip marks the step skipped', mission(P4, p4).plan.filter(s => s.id === a4.stepId)[0].status === 'skipped');
    // 5 spend limit: a goal that may change budgets but spends only $1 a day still asks before extending
    const mk = (setup) => run(setup);
    // 6 seeded goals keep their ask and behaviour under the default policy
    const S = await boot(true), sl = mission(S, 'm-lhw');
    check('pol6 seeded win-back ask remains', sl.asks.filter(a => a.status === 'open').length === 1 && sl.asks[0].id === 'a1');
    S.missions.answer('m-lhw', 'a1', sl.asks[0].options[0]); adv(S, 40);
    check('pol6 seeded ask answer still runs to monitoring with no extra ask', mission(S, 'm-lhw').phase === 'monitoring' && !mission(S, 'm-lhw').asks.some(a => a.kind === 'policy'), JSON.stringify(mission(S, 'm-lhw').plan.map(s => s.kind + ':' + s.status)));
    // 7 frozen: no step advances, policy or not
    const F = await boot(), fr = F.missions.createSync(TXT), fid = F.store.getState().missions.order.slice(-1)[0];
    const fz = F.store.dispatch({ type: 'workspace/freeze', payload: { on: true, reason: 'test' } });
    const before = JSON.stringify(mission(F, fid).plan.map(s => s.status)); adv(F, 8);
    check('pol7 frozen goal does not advance', fz.ok && JSON.stringify(mission(F, fid).plan.map(s => s.status)) === before, fz.error);
    // 8 deterministic replay of a run with asks, answers and an override
    const live = P1.store.getState(), dg = P1.replay.digestWorld(live);
    const rp = await P1.replay.run({ seed: live.meta.seed, seedTarget: live.meta.seedTarget, log: live.log.slice(), toTick: live.meta.tick });
    check('pol8 replay equality with asks and overrides', P1.replay.digestWorld(rp).state === dg.state && P1.util.digest(rp.missions) === P1.util.digest(live.missions) && JSON.stringify(rp.policy) === JSON.stringify(live.policy));
    const live4 = P4.store.getState(), rp4 = await P4.replay.run({ seed: live4.meta.seed, seedTarget: live4.meta.seedTarget, log: live4.log.slice(), toTick: live4.meta.tick });
    check('pol8 replay equality with an open ask', P4.util.digest(rp4.missions) === P4.util.digest(live4.missions));
  }
  console.log(fails ? 'missions-test: ' + fails + ' FAIL, ' + passes + ' pass' : 'missions-test: all ' + passes + ' pass');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('RUN FAIL', e.stack); process.exit(1); });
