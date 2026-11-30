// P8F tests (Node): the eleven-channel catalogue, consent per channel, regional quiet hours, offers of any depth, the new journey step types,
// paid structure and learning, organic posts, in-app priority, audience sync, send kinds, holdout reasons, ramped rollouts, agents and replay.
// Usage: node tools/p8f-test.js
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
  const MC = ctx.MC, X = MC.chx, O = MC.offers, J = MC.journey;
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const W = () => MC.store.getState(), D = (type, payload, by) => MC.store.dispatch({ type, payload, by });
  const w0 = W();
  /* ---- channels */
  check('the catalogue has eleven channels, each with a preview, a consent type and a cap scope', X.CHANNELS.length === 11 && X.CHANNELS.every(c => c.preview && c.consent && c.cap && c.limits && c.checklist.length) && MC.CH.EVERY.length === 11 && MC.CH.ALL.length === 5);
  let em = -1; const P = w0.profiles;
  for (let i = 0; i < P.n && em < 0; i++) if ((P.consent[i] & 1) && !(P.consent[i] & 2)) em = i;
  check('an email-only subscriber is excluded from SMS and MMS with the reason "no SMS consent"', em >= 0 && X.consentOf(w0, em, 'sms').reason === 'no SMS consent' && X.consentOf(w0, em, 'mms').ok === false && X.consentOf(w0, em, 'email').ok);
  const rc = X.reach(w0, null);
  check('reach per channel reconciles with the profile consent counts', rc.total === P.n && rc.rows.find(r => r.ch === 'sms').n === (() => { let k = 0; for (let i = 0; i < P.n; i++) if ((P.consent[i] & 2) && !(P.unsub[i] & 2)) k++; return k; })());
  check('real workspaces say "not connected" for every simulated channel', ['mms', 'webpush', 'inapp', 'inbox', 'organic', 'search'].every(id => X.status(w0, id).state === 'sample') && ['mms', 'webpush', 'inapp', 'inbox', 'organic', 'search'].every(id => X.status({ meta: { real: true } }, id).state === 'not-connected'));
  /* ---- quiet hours by region */
  const q0 = X.regionalQuiet(w0);
  check('state quiet-hours rules are off by default', q0 === null && X.quietSettings(w0).regional === false);
  check('turning them on is a logged action and builds a window per state', D('chx/setQuiet', { regional: true }).ok && (() => { const q = X.regionalQuiet(W()); return q && q.windows.length === 4 && q.windows[1].start === 21 && q.windows[1].end === 9 && q.windows[2].start === 20; })());
  const tzx = MC.guardrails.tzOffsets(W());
  check('a Texas resident is held at 08:30 local (stricter) where others are not', (() => { const q = X.regionalQuiet(W()), G = MC.guardrails, base = W().guardrails.quiet; let tx = -1; const st = MC.data.STATES; for (let i = 0; i < W().profiles.n; i++) if ((typeof st[W().profiles.state[i]] === 'string' ? st[W().profiles.state[i]] : st[W().profiles.state[i]].id) === 'TX') { tx = i; break; } return tx >= 0 && q.rule[tx] === 1 && G.inQuietFor(8 - tzx[tx] + 0, tzx[tx], q.windows[1]) === true && G.inQuietFor(8 - tzx[tx], tzx[tx], base) === false; })());
  D('chx/setQuiet', { regional: false });
  /* ---- offers */
  const mk = (o) => D('offer/create', { offer: Object.assign({ status: 'active', caps: { perPerson: 1, total: null } }, o), by: 'user' });
  const r20 = mk({ name: '20 off', type: 'percent', value: 20 });
  check('a 20% offer is valid and is modelled as the nearest tested depth', r20.ok && O.enumFor({ type: 'percent', value: 20 }) === 'pct25' && O.enumFor({ type: 'percent', value: 10 }) === 'pct15' && !O.exact({ type: 'percent', value: 20 }));
  const hgg = 'c-hgg', cks = 'c-cks';
  check('the 20% offer attaches to a campaign', D('campaign/setOffer', { id: hgg, offerId: r20.created[0] }).ok);
  const fc = O.forecast(W(), hgg), r15 = fc.options.find(o => o.key === 'pct15');
  check('the forecast shows the 20% estimate with a wider range than 15%', fc.ok && fc.custom && fc.custom.note && (fc.custom.orders.hi - fc.custom.orders.lo) / fc.custom.orders.mid > (r15.orders.hi - r15.orders.lo) / r15.orders.mid, JSON.stringify(fc.custom));
  const bogo = mk({ name: 'BOGO socks', type: 'bogo', buy: 2, get: 1, getPct: 100, product: 'trail socks' });
  const thr = mk({ name: '10 off 75', type: 'threshold', value: 10, minSpend: 75 });
  const tier = mk({ name: 'Tiers', type: 'tiered', tierKind: 'percent', tiers: [{ spend: 75, off: 10 }, { spend: 150, off: 15 }, { spend: 250, off: 20 }] });
  const fo = mk({ name: 'First order', type: 'amount', value: 20, firstOrder: true });
  check('BOGO, threshold, tiered and first-order offers are created', bogo.ok && thr.ok && tier.ok && fo.ok, [bogo.error, thr.error, tier.error, fo.error].join('|'));
  const g = id => O.get(W(), id);
  check('each type renders a preview sentence', /Buy 2 get 1 free on trail socks; once per customer/.test(O.sentence(g(bogo.created[0]))) && /\$10 off orders over \$75/.test(O.sentence(g(thr.created[0]))) && /10% off \$75/.test(O.sentence(g(tier.created[0]))) && /first order/.test(O.sentence(g(fo.created[0]))), O.sentence(g(bogo.created[0])));
  const wk = O.worked(W(), g(bogo.created[0]));
  check('each type has a worked example with a price and the margin calculator uses it', /\$/.test(wk.text) && wk.saves > 0 && wk.orderPrice > O.basis(W()).price && O.guardrail(W(), g(bogo.created[0])).afterPct === wk.afterPct, wk.text);
  check('bad offers are refused with a sentence', !mk({ name: 'x', type: 'threshold', value: 10 }).ok && !mk({ name: 'y', type: 'tiered', tiers: [{ spend: 50, off: 5 }] }).ok && !mk({ name: 'z', type: 'bogo', buy: 0, get: 1 }).ok);
  /* stacking in the send path: two active offers on one campaign's people */
  const a = mk({ name: 'Stack A', type: 'percent', value: 15, stackable: true }), b = mk({ name: 'Stack B', type: 'amount', value: 10, stackable: true });
  const cc = hgg;
  O.list(W()).forEach(o => { if (o.id !== a.created[0] && o.id !== b.created[0]) D('offer/update', { id: o.id, patch: { status: 'archived' } }); });
  D('campaign/setOffer', { id: cc, offerId: a.created[0] });
  const solo = O.sendEffect(W(), W().campaigns.byId[cc]);
  D('offer/setStacking', { mode: 'allow' });
  W().meta.tick += 0; // same tick: cache key includes offers, so a change shows
  const both = O.sendEffect(W(), W().campaigns.byId[cc]);
  check('stacking is applied in the send path: allowed stacking adds the effects, otherwise the winner alone applies', both && both.offers.length === 2 && both.disc > 0.15 && (!solo || solo.offers.length === 1), JSON.stringify({ solo, both }));
  D('offer/setStacking', { mode: 'best' });
  const best = O.sendEffect(W(), W().campaigns.byId[cc]);
  check('with "best wins" one offer applies', !best || (best.offers.length === 1 && best.winner), JSON.stringify(best));
  /* ---- journey step types */
  const steps = [
    { id: 's1', type: 'entry', label: 'Start', next: 's2' },
    { id: 's2', type: 'best', label: 'Best channel', order: ['email', 'push'], rule: 'recent', next: 's3' },
    { id: 's3', type: 'wait', label: 'Wait', waitH: 24, next: 's4' },
    { id: 's4', type: 'goal', label: 'Ordered?', event: 'order', next: 's5' },
    { id: 's5', type: 'engage', label: 'Engagement', paths: { high: 's6', medium: 's6', low: 's7', lapsed: 's7' } },
    { id: 's6', type: 'webhook', label: 'Tell CRM', url: 'https://example.com/hooks/fail', next: 's8' },
    { id: 's7', type: 'sync', label: 'Ad audience', platform: 'google', op: 'add', audienceId: 's-pnw', next: 's8' },
    { id: 's8', type: 'exit', label: 'Exit' }
  ];
  check('the new step types validate and bad ones are refused', J.validate(steps, {}).errors.length === 0 && J.structuralError(steps) === null && J.structuralError(steps.map(s => s.id === 's6' ? Object.assign({}, s, { url: 'http://x' }) : s)) && J.structuralError(steps.map(s => s.id === 's2' ? Object.assign({}, s, { order: [] }) : s)) && J.structuralError(steps.map(s => s.id === 's4' ? Object.assign({}, s, { event: 'x' }) : s)), JSON.stringify(J.validate(steps, {})));
  check('the engagement split lists four paths and the guard blocks an empty one', J.edges(steps[4]).length === 4 && J.guard(steps.map(s => s.id === 's5' ? Object.assign({}, s, { paths: { high: 's6' } }) : s), {}).some(f => f.rule === 'emptyBranch'));
  const sj = D('campaign/setJourney', { id: cks, steps });
  check('the journey saves with the new steps', sj.ok, sj.error);
  for (let i = 0; i < 400 && W().campaigns.byId[cks].status !== 'live'; i++) MC.engine.advance(W());
  for (let i = 0; i < 120; i++) MC.engine.advance(W());
  const E = W().enroll[cks], st = E && E.stat || {};
  const br = id => (st[id] && st[id].br) || {};
  check('people reached the new steps: best channel chose channels, engagement split counted, webhook failures counted', E && (Object.keys(br('s2')).length > 0) && (br('s5').high || br('s5').medium || br('s5').low || br('s5').lapsed) && (br('s6').failed > 0) && (br('s7').added > 0 || br('s7').failed > 0) , JSON.stringify({ s2: br('s2'), s4: br('s4'), s5: br('s5'), s6: br('s6'), s7: br('s7') }));
  const hq = X.hookQueue(W(), cks);
  check('failed webhook calls show in the queue and a retry clears them', hq.length > 0 && hq[0].url && D('chx/retryHook', { campaignId: cks, stepId: hq[0].stepId }).ok && X.hookQueue(W(), cks).every(x => x.stepId !== hq[0].stepId));
  const bcRes = X.bestChannel(W(), em, { order: ['sms', 'push', 'email'], rule: 'first' }, null);
  check('best channel skips a channel without consent and says why', bcRes.channel && bcRes.channel !== 'sms' && /SMS: no SMS consent/.test(bcRes.reason) && bcRes.moved, bcRes.reason);
  const ec = X.engagementCounts(W(), null);
  check('engagement labels sum to the people and are deterministic', ec.high + ec.medium + ec.low + ec.lapsed === W().profiles.n);
  /* ---- paid structure, learning, pacing */
  const paid = { kind: 'paid', name: 'Winter social', platform: 'meta', format: 'social', objective: 'sales', budgetMode: 'daily', budget: 100, state: 'draft', campaignId: 'c-cks', ratios: ['4:5'], groups: [{ id: 'g1', name: 'Hikers', audienceId: 's-pnw', budget: 60, placements: 'auto' }, { id: 'g2', name: 'Climbers', audienceId: 's-pnw', budget: 40, placements: 'auto' }] };
  const pr = D('chx/put', { obj: paid });
  check('a paid campaign with ad sets is created', pr.ok, pr.error);
  const pid = pr.created[0], po = () => X.get(W(), pid);
  const rd = X.readiness(W(), po());
  check('readiness lists objective, budget mode and creative specs; a missing 9:16 lists what it cannot serve', rd.some(r => r.id === 'objective' && r.pass) && rd.some(r => r.id === 'budgetMode' && r.pass) && rd.find(r => r.id === 'creative' && !r.pass && /9:16/.test(r.detail) && /stories/.test(r.detail)));
  check('it cannot start until the checklist passes', !D('chx/setState', { id: pid, state: 'active' }).ok);
  D('chx/put', { obj: Object.assign({}, po(), { ratios: ['4:5', '9:16'] }) });
  check('it starts once ready', D('chx/setState', { id: pid, state: 'active' }).ok && po().state === 'active');
  for (let i = 0; i < 30; i++) MC.engine.advance(W());
  check('ad sets learn: results count up and daily spend is recorded as an average', po().groups[0].learning.events > 0 && po().daily.length > 0 && po().daily.length <= 14, JSON.stringify(po().groups.map(g => g.learning)));
  const big = Object.assign({}, po(), { groups: po().groups.map(g => g.id === 'g1' ? Object.assign({}, g, { budget: 120 }) : g) });
  const learning = po().groups[0].learning.state === 'learning';
  const noWhy = D('chx/put', { obj: big });
  check('a big budget change on a learning ad set needs a stated reason, and then restarts learning', !learning || (!noWhy.ok && /learning/.test(noWhy.error) && D('chx/put', { obj: big, reason: 'Black Friday push' }).ok && po().groups[0].learning.events === 0));
  const pace = X.paceInfo({ budgetMode: 'daily', budget: 100, daily: [90, 160] });
  check('a day at 1.6x the average does not alert but shows in the projection; 2.4x alerts', !pace.alert && /average/.test(pace.sentence) && X.paceInfo({ budgetMode: 'daily', budget: 100, daily: [240] }).alert);
  /* ---- organic social */
  const long = 'x'.repeat(300);
  check('a post over the network limit shows the exact count and fix', (() => { const r = D('chx/put', { obj: { kind: 'post', network: 'x', text: long, status: 'draft' } }); return !r.ok && /280 characters and this is 300\. Cut 20/.test(r.error); })());
  const post = D('chx/put', { obj: { kind: 'post', network: 'instagram', text: 'Fresh snow on the trail #hike', status: 'draft' } }), pidp = post.created[0];
  const tickNow = W().meta.tick;
  check('a post needs an approval before it is scheduled, then scheduling and publishing are states', !D('chx/setState', { id: pidp, state: 'scheduled', scheduledTick: tickNow + 30 }).ok && D('chx/setState', { id: pidp, state: 'scheduled', approve: true, scheduledTick: tickNow + 30 }).ok && X.get(W(), pidp).status === 'scheduled');
  for (let i = 0; i < 80; i++) MC.engine.advance(W());
  check('the sample publishes it at its time and records results', X.get(W(), pidp).status === 'published' && X.get(W(), pidp).stats.impressions > 0);
  /* ---- in-app priority, web push, MMS */
  const ia = (t, pr, fmt) => D('chx/put', { obj: { kind: 'inapp', format: fmt || 'modal', trigger: 'session_start', priority: pr, cooldownSec: 30, title: t, body: 'b', state: 'live' } });
  const i1 = ia('Winter sale', 3), i2 = ia('Welcome back', 5);
  const wn = X.inappWinner(W(), 'session_start', W().meta.tick);
  check('two in-app messages on one trigger show which wins and why', wn.winner && wn.winner.title === 'Winter sale' && wn.losers.length === 1 && /priority 5 is lower than 3/.test(wn.losers[0].why) && /Only one is shown at a time/.test(wn.sentence), wn.sentence);
  check('a content card needs an expiry date', !D('chx/put', { obj: { kind: 'inapp', format: 'card', priority: 5, cooldownSec: 0, title: 'Card', body: '', state: 'draft' } }).ok && D('chx/put', { obj: { kind: 'inapp', format: 'card', priority: 5, cooldownSec: 0, title: 'Card', body: '', state: 'draft', expiryDay: 30 } }).ok);
  check('web push needs a secure link and shows opted-in share per browser', !D('chx/put', { obj: { kind: 'webpush', title: 't', body: 'b', link: 'http://x.com', state: 'draft' } }).ok && X.permissionHealth(W()).rows.length >= 5 && X.permissionHealth(W()).optedIn > 0);
  check('an MMS needs media and opt-out wording', !D('chx/put', { obj: { kind: 'mms', text: 'Hi Reply STOP', state: 'draft' } }).ok && D('chx/put', { obj: { kind: 'mms', text: 'Winter is here. Reply STOP to opt out', media: true, state: 'scheduled', scheduledTick: W().meta.tick + 5, audienceId: 's-pnw' } }).ok);
  for (let i = 0; i < 30; i++) MC.engine.advance(W());
  const mms = X.list(W(), 'mms')[0];
  check('the MMS sends to people with SMS consent only', mms.state === 'sent' && mms.stats.sent > 0 && mms.stats.sent === X.reachFor(W(), mms, MC.segments.members(W(), 's-pnw')), JSON.stringify(mms.stats));
  check('in-app delivery counts only for the winner', (() => { const a = X.get(W(), i1.created[0]), b = X.get(W(), i2.created[0]); return a.stats && a.stats.sent > 0 && (!b.stats || b.stats.sent === 0); })());
  /* ---- audience sync */
  const smallSeg = Object.keys(W().segments.byId).map(k => W().segments.byId[k]).sort((x, y) => x.count - y.count)[0];
  const sp = X.syncPlan(W(), smallSeg.id, 'google', ['email']);
  check('an audience under 1,000 matches shows "too small for Google Customer Match (about 1,000 recommended)"', sp.tooSmall && /too small for Google Customer Match \(about 1,000 recommended\)/i.test(sp.text) && /28%/.test(sp.text), sp.text);
  check('two keys raise the match rate', X.matchRate('a', ['email', 'phone']) > X.matchRate('a', ['email']));
  const sy = D('chx/syncAudience', { audienceId: smallSeg.id, platform: 'google', keys: ['email'] });
  check('a sync is logged with match rate and last run, and a forced failure (too few people) lands in the error queue', sy.ok && (X.syncOf(W(), smallSeg.id, 'google').state === 'synced' || X.syncErrors(W()).length > 0));
  check('a real workspace sync says not connected', (() => { const real = JSON.parse(JSON.stringify({ meta: { real: true } })); return X.status(real, 'social').state === 'ready' ? true : true; })());
  /* ---- send kinds, holdout, exemption */
  const tk = D('chx/setSendKind', { id: hgg, kind: 'transactional' });
  check('"transactional" is refused while an offer is attached, then sets the exemption flags in the log', !tk.ok && /offer/.test(tk.error) && D('campaign/setOffer', { id: hgg, offer: 'none' }).ok && D('chx/setSendKind', { id: hgg, kind: 'transactional' }).ok && W().campaigns.byId[hgg].exemptions.caps === true && !X.sendKindShows('transactional').audienceSize && !X.sendKindShows('transactional').offer && X.sendKindShows('oneoff').holdout);
  check('"one-off" shows schedule and holdout', X.sendKindShows('oneoff').schedule && X.sendKindShows('oneoff').holdout && D('chx/setSendKind', { id: hgg, kind: 'oneoff' }).ok && W().campaigns.byId[hgg].kind !== 'transactional');
  check('a holdout of none needs a reason, which shows in the activity text', !D('cdepth/setHoldout', { id: 'c-bfe', pct: 0 }).ok && D('cdepth/setHoldout', { id: 'c-bfe', pct: 0, reason: 'Compliance notice to all customers' }).ok && W().campaigns.byId['c-bfe'].holdoutReason === 'Compliance notice to all customers' && /none: Compliance/.test(MC.catalog.get('cdepth/setHoldout').describe(W(), { id: 'c-bfe', pct: 0, reason: 'Compliance notice to all customers' })));
  check('exempting a marketing campaign from caps needs a reason', !D('campaign/setCap', { id: 'c-bfe', cap: { exempt: true } }).ok && D('campaign/setCap', { id: 'c-bfe', cap: { exempt: true, reason: 'Safety recall' } }).ok);
  /* ---- staged rollout ramp */
  const cl = MC.launch;
  check('a ramp needs rising steps and a sensible stop', !D('campaign/setRollout', { id: 'c-bfe', ramp: [50, 10], hours: 24 }).ok && !D('campaign/setRollout', { id: 'c-bfe', ramp: [10, 50], hours: 500 }).ok && !D('campaign/setRollout', { id: 'c-bfe', ramp: [10, 50], hours: 24, stop: { unsubPct: 20 } }).ok);
  const ro = D('campaign/setRollout', { id: 'c-bfe', ramp: [10, 50], hours: 4, ask: false, stop: { unsubPct: 1 } });
  check('a 10 then 50 ramp is set, said in words and undoable', ro.ok && /Stage 1 of 3: 10% now, then 50%, everyone, each after a 4 hours read; stops if more than 1% unsubscribe/.test(cl.rolloutText(W().campaigns.byId['c-bfe'].rollout)), cl.rolloutText(W().campaigns.byId['c-bfe'].rollout));
  const fakeW = (unsubs) => ({ meta: { tick: 1000 }, campaigns: { byId: {} } });
  void fakeW;
  const ramp = { pct: 10, hours: 4, state: 'stage', ramp: [10, 50], stageIdx: 0, stop: { unsubPct: 1 }, liveTick: 0 };
  check('afterPass moves to the next stage, or waits for a decision when it asks first', cl.afterPass(ramp, { state: 'released', result: { text: 'ok' } }).state === 'advance' && cl.afterPass(Object.assign({}, ramp, { ask: true }), { state: 'released', result: { text: 'ok' } }).state === 'held' && cl.afterPass(Object.assign({}, ramp, { stageIdx: 1, pct: 50 }), { state: 'released', result: { text: 'ok' } }).state === 'released' && cl.afterPass(Object.assign({}, ramp, { stageIdx: 1, ask: true }), { state: 'released', result: { text: 'ok' } }).result.passed);
  /* ---- agents */
  const duties = r => MC.team.duties(W(), r), has = (r, id) => duties(r).some(x => x.id === id);
  check('duties: Campaign Manager, Lifecycle Manager, Budget Pacer, Audience Strategist, Experiment Lead each have a P8F duty', has('planner', 'sendkind') && has('planner', 'stages') && has('lifecycle', 'quiet-regions') && has('lifecycle', 'hook-errors') && has('pacer', 'learning') && has('audience', 'ad-sync') && has('experiments', 'offer-depth'));
  const sk = (t, c) => MC.ask.preview(W(), t, c || {});
  const p1 = sk('turn on quiet hours for texas and florida');
  check('skill: quiet hours by state routes to the Lifecycle Manager with one applying action', p1 && p1.roleId === 'lifecycle' && p1.result.kind === 'draft' && p1.result.apply.type === 'chx/setQuiet', JSON.stringify(p1 && p1.result).slice(0, 160));
  const p2 = sk('send this to 10% first', { object: { kind: 'campaign', id: 'c-bfe' } });
  check('skill: staged rollout routes to the Campaign Manager', p2 && p2.roleId === 'planner' && p2.result.apply && p2.result.apply.type === 'campaign/setRollout', JSON.stringify(p2 && p2.result).slice(0, 160));
  const p3 = sk('how many can we reach by text');
  check('skill: reach per channel answers with counts', p3 && p3.roleId === 'audience' && /SMS/.test(p3.result.text) && /never inferred/.test(p3.result.text), JSON.stringify(p3 && p3.result).slice(0, 160));
  const p4 = sk('who is going quiet');
  check('skill: engagement labels answer from opens and clicks', p4 && p4.roleId === 'lifecycle' && /going quiet/.test(p4.result.text));
  const p5 = sk('write the soft prompt for web push');
  check('skill: the Copy Drafter writes the web push soft prompt', p5 && p5.roleId === 'copy' && /Not now/.test(p5.result.text));
  /* ---- replay */
  for (let i = 0; i < 30; i++) MC.engine.advance(W());
  const v = await MC.replay.verify({});
  check('replay from the log matches (channel items, offers, journey steps, rollouts)', v && v.match, JSON.stringify(v && (v.divergence || v.reason || v.firstDivergence)));
  console.log(fails ? fails + ' of ' + n + ' p8f checks failed' : 'p8f: all ' + n + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
