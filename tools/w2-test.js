// Phase 7 wave 2, lane W2: campaign depth (MC.cdepth) and offer depth (MC.offers additions), agents, guardrail. Node, loads like tools/offers-test.js.
// Usage: node tools/w2-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
async function boot() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  await ctx.MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
(async () => {
  const MC = await boot(), CD = MC.cdepth, O = MC.offers, W = () => MC.store.getState(), d = (type, payload) => MC.store.dispatch({ type, payload });
  for (let i = 0; i < 400; i++) { let w = MC.engine.advance(W()); for (let k = 0; k < 20 && MC.missions.hasWork(w); k++) MC.engine.pulse(); }
  check('MC.cdepth and its actions exist', !!CD && ['cdepth/setConvention', 'cdepth/saveTemplate', 'cdepth/setSeed', 'cdepth/setSchedule', 'cdepth/setHoldout', 'cdepth/bulkEdit', 'cdepth/bulkUndo', 'cdepth/clone', 'cdepth/fromTemplate', 'cdepth/lang', 'offer/setPool', 'offer/setStacking'].every(t => !!MC.catalog.get(t)));
  const camps = () => W().campaigns.order.map(id => W().campaigns.byId[id]);
  const drafts = camps().filter(c => c.status === 'draft' && !c.program), live = camps().filter(c => c.status === 'live' && !c.program);
  check('the sample has drafts and live campaigns', drafts.length >= 1 && live.length >= 1, drafts.length + '/' + live.length);

  // ---- naming convention: a suggestion, never a block
  check('no convention means no suggestion', CD.nameCheck(W(), { name: 'x' }).on === false);
  check('a pattern without {name} is refused', !d('cdepth/setConvention', { pattern: '{goal}' }).ok);
  check('set the pattern', d('cdepth/setConvention', { pattern: CD.DEFAULT_PATTERN }).ok && CD.convention(W()) === CD.DEFAULT_PATTERN);
  const nm = CD.nameCheck(W(), { name: 'Trail push', goalType: 'revenue', channels: ['email'], startTick: W().meta.tick });
  check('an off-pattern name gets a suggestion', !nm.ok && /^Revenue \| Trail push \| [A-Z][a-z]{2}$/.test(nm.suggestion), nm.suggestion);
  check('the suggestion itself fits', CD.nameCheck(W(), { name: nm.suggestion, goalType: 'revenue', channels: ['email'], startTick: W().meta.tick }).ok);
  check('naming never blocks creating a campaign', d('cdepth/clone', { id: drafts[0].id, map: { name: 'whatever name' } }).ok);
  check('the duty reports off-convention names in words', MC.team.duties(W(), 'planner').some(x => x.id === 'naming' && /pattern|follow/.test(x.sentence)));

  // ---- clone with mapping (audience swap, offer swap, find and replace), undoable
  const src = drafts[0], before = camps().length, seg2 = W().segments.order.filter(id => id !== src.segmentId)[0];
  const plan = CD.clonePlan(W(), src.id, { segmentId: seg2, find: 'the', replace: 'THE', name: 'Clone one' });
  check('clone plan names what changes', plan.ok && plan.summary.length >= 3 && plan.payload.campaign.segmentId === seg2, JSON.stringify(plan.summary));
  let r = d('cdepth/clone', { id: src.id, map: { segmentId: seg2, name: 'Clone one' } });
  const nid = r.created && r.created[0];
  check('clone makes a draft with the swapped audience and the same messages', r.ok && W().campaigns.byId[nid] && W().campaigns.byId[nid].status === 'draft' && W().campaigns.byId[nid].segmentId === seg2 && CD.activeVariants(W(), nid).length === CD.activeVariants(W(), src.id).length, r.error);
  check('the clone logs one inverse that removes it', (() => { const inv = MC.catalog.inverse(W(), { type: 'cdepth/clone', payload: { id: src.id, map: {} } }); return inv.length === 1 && inv[0].type === 'campaign/remove'; })());
  check('cloning a live campaign starts a draft, not a live copy', (() => { const x = d('cdepth/clone', { id: live[0].id, map: {} }); return x.ok && W().campaigns.byId[x.created[0]].status === 'draft'; })());
  r = d('offer/create', { offer: { name: 'Fifteen', type: 'percent', value: 15, status: 'active' } });
  const of1 = W().offers.order[0];
  r = d('cdepth/clone', { id: src.id, map: { offerId: of1, name: 'Clone offer' } });
  check('clone can swap the offer', r.ok && W().campaigns.byId[r.created[0]].offerId === of1, r.error);
  check('a missing audience is refused', !d('cdepth/clone', { id: src.id, map: { segmentId: 's-nope' } }).ok);

  // ---- templates
  r = d('cdepth/saveTemplate', { name: 'Weekend push', campaignId: src.id });
  const tid = CD.templates(W())[0] && CD.templates(W())[0].id;
  check('save a template from a campaign', r.ok && tid && CD.templates(W())[0].channels.join() === src.channels.join());
  r = d('cdepth/fromTemplate', { id: tid, over: { name: 'From template' } });
  check('start a draft from a template', r.ok && W().campaigns.byId[r.created[0]].name === 'From template' && W().campaigns.byId[r.created[0]].status === 'draft', r.error);
  check('remove a template, and its inverse puts it back', (() => { const inv = MC.catalog.inverse(W(), { type: 'cdepth/removeTemplate', payload: { id: tid } }); const x = d('cdepth/removeTemplate', { id: tid }); const back = inv.every(a => d(a.type, a.payload).ok); return x.ok && back && CD.templates(W()).length === 1; })());

  // ---- test addresses
  check('bad address refused', !d('cdepth/setSeed', { addresses: ['nope'] }).ok);
  check('set and read test addresses (deduped, lowercased)', d('cdepth/setSeed', { addresses: ['A@x.com', 'a@x.com', 'b@x.com'] }).ok && CD.seed(W()).join() === 'a@x.com,b@x.com');
  check('the parser reports bad lines', CD.parseAddresses('a@b.co, bad\nc@d.co').bad.join() === 'bad');

  // ---- per-channel scheduling
  const em = camps().find(c => c.channels.indexOf('email') >= 0 && c.status !== 'completed' && !c.program);
  r = d('cdepth/setSchedule', { id: em.id, channel: 'email', patch: { batches: 3, gapHours: 4, perHour: 5000 } });
  const bp = CD.batchPlan(W(), em.id, 'email');
  check('batches and throttle are saved and planned', r.ok && bp && bp.rows.length === 3 && bp.rows.reduce((a, x) => a + x.people, 0) === bp.people && bp.rows[1].startHour - bp.rows[0].startHour === 4 && /3 batches 4 hours apart/.test(bp.text), JSON.stringify(bp && bp.text));
  check('undo restores the plan', (() => { const inv = MC.catalog.inverse(W(), { type: 'cdepth/setSchedule', payload: { id: em.id, channel: 'email', patch: { batches: 1 } } }); return inv[0].payload.patch.batches === 3; })());
  check('SMS-only limits: social has no sending plan', !d('cdepth/setSchedule', { id: em.id, channel: 'social', patch: { batches: 2 } }).ok);
  check('bad throttle refused', !d('cdepth/setSchedule', { id: em.id, channel: 'email', patch: { perHour: 5 } }).ok);

  // ---- holdout per campaign
  const dr = drafts[0];
  r = d('cdepth/setHoldout', { id: dr.id, pct: 15 });
  check('holdout set on a draft and read back', r.ok && CD.holdoutPct(W(), W().campaigns.byId[dr.id]) === 15 && /never messaged/.test(CD.holdoutInfo(W(), dr.id).text));
  check('holdout can not change on a live campaign', !d('cdepth/setHoldout', { id: live[0].id, pct: 5 }).ok);
  check('holdout over 30 refused', !d('cdepth/setHoldout', { id: dr.id, pct: 40 }).ok);

  // ---- bulk edit: dates, budget, tags, one undo, preview first
  const sch = camps().filter(c => (c.status === 'draft' || c.status === 'scheduled') && !c.program).slice(0, 2).map(c => c.id);
  const snap = JSON.stringify(sch.map(id => [W().campaigns.byId[id].startTick, W().campaigns.byId[id].budget.total]));
  const prev = CD.bulkPlan(W(), sch.concat([live[0].id]), { shiftDays: 2, budgetPct: 10 });
  check('preview lists each campaign and says why one is skipped', prev.length === 3 && prev[2].ok === false && /started/.test(prev[2].why) && prev[0].budget.to > prev[0].budget.from, JSON.stringify(prev[2]));
  r = d('cdepth/bulkEdit', { ids: sch.concat([live[0].id]), edit: { shiftDays: 2, budgetPct: 10, tag: 'Q4 push' } });
  check('bulk edit moves dates, scales budgets, tags, and names the skipped one', r.ok && r.info.done >= 1 && r.info.skipped.length === 1 && W().campaigns.byId[sch[0]].startTick === JSON.parse(snap)[0][0] + 48 && MC.bulk.labelsOf(W(), 'campaign', sch[0]).indexOf('Q4 push') >= 0, r.error || JSON.stringify(r.info));
  const bid = r.info.batchId;
  r = d('cdepth/bulkUndo', { batchId: bid });
  check('one undo puts dates, budgets and tags back', r.ok && JSON.stringify(sch.map(id => [W().campaigns.byId[id].startTick, W().campaigns.byId[id].budget.total])) === snap && MC.bulk.labelsOf(W(), 'campaign', sch[0]).length === 0, r.error);
  check('an edit can only be undone once', !d('cdepth/bulkUndo', { batchId: bid }).ok);
  check('a bulk edit with nothing chosen is refused', !d('cdepth/bulkEdit', { ids: sch, edit: {} }).ok);

  // ---- ROI
  const lv = CD.roi(W(), live[0].id);
  check('ROI reads spend and credited revenue and gives a sentence', lv && lv.spend >= 0 && typeof lv.text === 'string' && lv.text.length > 10, lv && lv.text);
  check('ROI says "not enough" rather than inventing a range', !lv.ready ? /Not enough held-out|Nothing/.test(lv.text) : (lv.incremental.lo <= lv.incremental.mid && lv.incremental.mid <= lv.incremental.hi));
  const rp = CD.roiPlan({ budget: 1000, orders: 50, aov: 80, marginPct: 40 });
  check('ROI planner: break-even and profit', rp.ok && rp.breakEvenOrders === 32 && Math.round(rp.profit) === 600, JSON.stringify(rp));

  // ---- A/B/n and multivariate sizing
  const mv = CD.mvDesign([{ field: 'subject', levels: ['A', 'B'] }, { field: 'cta', levels: ['Go', 'Shop'] }]);
  check('multivariate design is a full factorial of at most six', mv.ok && mv.combos.length === 4 && !CD.mvDesign([{ field: 'subject', levels: ['A', 'B', 'C', 'D'] }, { field: 'cta', levels: ['x', 'y'] }]).ok);
  const sz = CD.sizeTest(W(), live[0].id, live[0].channels.filter(c => MC.CH.OWNED.indexOf(c) >= 0)[0], 3, 0.15, 'click_rate');
  check('the Experiment Lead sizes a 3-arm test or says why not', sz.ok ? (sz.perArm > 0 && sz.total === sz.perArm * 3) : typeof sz.text === 'string', sz.text);

  // ---- languages: nothing invented, review before use
  const lang = await CD.draftTranslation(W(), em.id, 'es-US');
  check('without Claude no translation is invented', lang.source === 'none' && lang.items.length > 0 && lang.items.every(x => x.to === ''));
  check('an empty draft is refused', !d('cdepth/lang', { id: em.id, locale: 'es-US', op: 'draft', items: [] }).ok);
  const items = lang.items.slice(0, 2).map(x => ({ variantId: x.variantId, field: x.field, from: x.from, to: 'Hola' }));
  check('save a draft for review', d('cdepth/lang', { id: em.id, locale: 'es-US', op: 'draft', items }).ok && CD.langState(W(), em.id, 'es-US').state === 'draft');
  check('a draft is waiting: the Copy Drafter duty says so', MC.team.duties(W(), 'copy').some(x => x.id === 'translations' && /waiting/.test(x.sentence)));
  check('approve and remove', d('cdepth/lang', { id: em.id, locale: 'es-US', op: 'approve' }).ok && CD.langState(W(), em.id, 'es-US').state === 'approved' && d('cdepth/lang', { id: em.id, locale: 'es-US', op: 'remove' }).ok);
  check('a broken merge token is refused', (() => { const it = [{ variantId: items[0].variantId, field: items[0].field, from: 'Hi {first_name}', to: 'Hola' }]; return !d('cdepth/lang', { id: em.id, locale: 'es-US', op: 'draft', items: it }).ok; })());

  // ---- deep calendar
  for (const scale of ['week', 'month', 'quarter']) { const cal = CD.calendar(W(), { scale, lane: 'channel' }); check('calendar ' + scale + ' has the right span and lanes', cal.days.length === CD.SCALES[scale].days && cal.lanes.length >= 1); }
  check('swimlanes by goal and status', CD.calendar(W(), { scale: 'month', lane: 'goal' }).lanes.length >= 1 && CD.calendar(W(), { scale: 'month', lane: 'status' }).lanes.length >= 1);
  const mvp = CD.movePreview(W(), dr.id, 1);
  check('a move shows conflicts before it is committed', mvp.ok && mvp.newStart === W().campaigns.byId[dr.id].startTick + 24 && Array.isArray(mvp.conflicts));
  check('a started campaign can not move', CD.movePreview(W(), live[0].id, 1).blocked === true);
  const today = Math.floor(W().meta.tick / 24);
  r = d('plan/addHold', { kind: 'blackout', label: 'Quiet week', fromDay: today + 5, toDay: today + 12 });
  const cal = CD.calendar(W(), { scale: 'quarter' });
  check('a blackout appears on the calendar', r.ok && cal.marks.some(m => m.kind === 'blackout' && m.label === 'Quiet week'));

  // ---- blackout also stops agents changing paid spend (guardrail)
  const paidC = camps().find(c => c.status === 'live' && c.channels.indexOf('social') >= 0 && c.budget.byChannel.social > 0);
  d('plan/removeHold', { id: W().plan.holds[0].id });
  if (paidC) {
    d('plan/addHold', { kind: 'blackout', label: 'Now blackout', fromDay: today, toDay: today + 3 });
    const by = Object.assign({}, paidC.budget.byChannel), other = paidC.channels.filter(c => c !== 'social' && by[c] > 0)[0];
    by.social = by.social + 10; if (other) by[other] = by[other] - 10;
    const g = MC.guardrails.evaluate(W(), { actions: [{ type: 'campaign/setBudget', payload: { id: paidC.id, byChannel: by } }] }, {});
    const bo = g.find(x => x.id === 'blackoutSpend');
    check('a blackout today blocks an agent moving paid budget', bo && !bo.pass && bo.blocking && /Blackout “Now blackout”/.test(bo.detail), JSON.stringify(g.map(x => [x.id, x.pass])));
    const g2 = MC.guardrails.evaluate(W(), { actions: [{ type: 'campaign/setSendHour', payload: { id: paidC.id, channel: 'email', hour: 9 } }] }, {});
    check('and leaves non-spend changes alone', g2.find(x => x.id === 'blackoutSpend').pass);
    const hold = W().plan.holds.filter(h => h.label === 'Now blackout')[0];
    d('plan/removeHold', { id: hold.id });
    const g3 = MC.guardrails.evaluate(W(), { actions: [{ type: 'campaign/setBudget', payload: { id: paidC.id, byChannel: by } }] }, {});
    check('without a blackout the same change passes this check', g3.find(x => x.id === 'blackoutSpend').pass);
    check('the check is in every proposal by default', MC.guardrails.BASE.indexOf('blackoutSpend') >= 0);
  } else check('(no live paid campaign in the sample; blackout guard checked by the paid-channel unit below)', true);
  const gCreate = (() => { d('plan/addHold', { kind: 'blackout', label: 'Create blackout', fromDay: today + 1, toDay: today + 20, channels: ['social'] }); const x = MC.cdepth.blackoutSpend(W(), { actions: [{ type: 'campaign/create', payload: { campaign: { channels: ['social', 'email'], startTick: (today + 3) * 24, budget: { byChannel: { social: 100, email: 50 } } } } }] }); return x; })();
  check('a paid campaign drafted to start inside a blackout is blocked, email-only is not', !gCreate.pass && MC.cdepth.blackoutSpend(W(), { actions: [{ type: 'campaign/create', payload: { campaign: { channels: ['email'], startTick: (today + 3) * 24, budget: { byChannel: { email: 50 } } } } }] }).pass);
  W().plan.holds.filter(h => h.label === 'Create blackout').forEach(h => d('plan/removeHold', { id: h.id }));

  // ---- offers: new fields, stacking, channels, pools, caps, fraud, calendar
  const w0 = W();
  r = d('offer/create', { offer: { name: 'Twenty-five', type: 'percent', value: 25, status: 'active', priority: 3 } });
  const of2 = W().offers.order[1];
  check('offer fields: channels, budget cap, priority, can-combine, exclusive are saved', d('offer/update', { id: of1, patch: { channels: ['email', 'sms'], budgetCap: 500, priority: 2, stackable: true } }).ok && O.get(W(), of1).channels.join() === 'email,sms' && O.get(W(), of1).budgetCap === 500 && O.get(W(), of1).stackable === true);
  check('bad channel and cap refused', !O.specErr(W(), { name: 'x', type: 'percent', value: 10, channels: ['pigeon'] }) === false && !!O.specErr(W(), { name: 'x', type: 'percent', value: 10, budgetCap: -3 }));
  const a = O.get(W(), of1), b = O.get(W(), of2), st = O.stack(W(), a, b);
  check('stacking: the larger discount wins, and says why', st.overlap && !st.together && st.winner.id === of2 && /larger discount wins/.test(st.why), JSON.stringify(st));
  d('offer/update', { id: of2, patch: { stackable: true } });
  check('stacking rule off by default: marked offers still do not combine', !O.stack(W(), O.get(W(), of1), O.get(W(), of2)).together);
  check('stacking rule can be set to allow combining, then they combine with a margin check', d('offer/setStacking', { mode: 'allow' }).ok && O.stack(W(), O.get(W(), of1), O.get(W(), of2)).together === true && typeof O.stack(W(), O.get(W(), of1), O.get(W(), of2)).marginAfter === 'number');
  d('offer/setStacking', { mode: 'best' });
  d('offer/update', { id: of2, patch: { exclusive: true, priority: 1 } });
  check('exclusive: the higher priority applies', O.stack(W(), O.get(W(), of1), O.get(W(), of2)).winner.id === of2 && /exclusive/.test(O.stack(W(), O.get(W(), of1), O.get(W(), of2)).why));
  d('offer/update', { id: of2, patch: { channels: ['push'], exclusive: false } });
  check('offers on different channels never clash', O.stack(W(), O.get(W(), of1), O.get(W(), of2)).overlap === false);
  const tgt = camps().find(c => c.status === 'draft' && c.channels.indexOf('push') >= 0 && !c.program) || drafts[0];
  d('campaign/setOffer', { id: tgt.id, offerId: of1 });
  check('a campaign sending outside the offer’s channels is warned', O.problems(W(), O.get(W(), of1), W().campaigns.byId[tgt.id]).some(t => /only/.test(t)) || tgt.channels.every(c => ['email', 'sms'].indexOf(c) >= 0));
  // pools
  const pr = O.parseCodes(W(), of1, 'code\nspring1\nSPRING2\nspring1\n!!\n');
  check('import parser: header skipped, upper-cased, duplicates and bad lines named', pr.good.join() === 'SPRING1,SPRING2' && pr.bad.length === 2, JSON.stringify(pr));
  r = d('offer/setPool', { id: of1, codes: pr.good });
  check('import a pool, count and export it', r.ok && O.codeList(W(), of1).rows.length === 2 && O.codesCsv(W(), of1) === 'code,offer\r\nSPRING1,Fifteen\r\nSPRING2,Fifteen\r\n');
  check('a code already used by another offer is refused', !d('offer/setPool', { id: of2, codes: ['SPRING1'] }).ok);
  check('undo restores the previous list', (() => { const inv = MC.catalog.inverse(W(), { type: 'offer/setPool', payload: { id: of1, codes: null } }); return inv[0].payload.codes.join() === 'SPRING1,SPRING2'; })());
  d('offer/setCodes', { id: of2, codes: { mode: 'unique', count: 40, prefix: 'tw' } });
  check('export of derived unique codes', O.codesCsv(W(), of2).split('\r\n').length === 42);
  // caps
  d('offer/update', { id: of1, patch: { budgetCap: 1 } });
  check('discount budget: state follows what was given away', O.capState(W(), of1).level === (O.results(W(), of1).given >= 1 ? 'over' : 'ok') && MC.team.duties(W(), 'pacer').some(x => x.id === 'offer-caps'));
  // fraud
  d('offer/setCodes', { id: of1, codes: { mode: 'shared', shared: 'SHAREME' } });
  const fr = O.fraud(W(), of1);
  check('fraud read: a level and a sentence, never an invented number', ['none', 'watch', 'high'].indexOf(fr.level) >= 0 && typeof fr.text === 'string');
  check('no codes means nothing to misuse', O.fraud(W(), W().offers.order.filter(id => id !== of1 && id !== of2)[0] || 'x').level === 'none');
  check('the Steward duty and skill exist', MC.team.duties(W(), 'steward').some(x => x.id === 'code-misuse') && MC.ask.has('steward', 'code-misuse'));
  // calendar
  const oc = O.calendar(W());
  check('offer calendar lists offers with dates and clashes', oc.rows.length >= 1 && oc.rows.every(x => typeof x.startDay === 'number'));
  // decision cards
  const dd = O.decisionDrafts(W(), 2);
  check('offer decisions are plain drafts with actions the runtime can apply (or none yet)', dd.every(x => x.kind === 'offer-decision' && x.actions.length >= 1 && x.target.kind === 'campaign' && x.rationale.length > 20));
  const ag = MC.runtime.def('planner');
  check('the Campaign Manager wrapper is in place and emits the offer actions', ag._w2 === true && ag.emits.indexOf('campaign/setOffer') >= 0 && MC.runtime.def('pacer')._w2 === true);
  // forced decision: make a scheduled campaign clearly better with another offer by checking the draft path directly with a fake suggestion is not needed; check the runtime applies one
  const sched = camps().find(c => c.status === 'scheduled' && !c.program);
  if (sched) {
    const w2 = JSON.parse(JSON.stringify({})); void w2;
    const x = { kind: 'offer-decision', risk: 'medium', target: { kind: 'campaign', id: sched.id }, title: 'Raise test', rationale: 'r', evidence: [], impact: null, diff: [],
      actions: [{ type: 'offer/create', payload: { offer: { name: 'Decision 15', type: 'percent', value: 15, status: 'active' }, tmpId: '$offer1' } }, { type: 'campaign/setOffer', payload: { id: sched.id, offerId: '$offer1' } }] };
    const wc = JSON.parse(JSON.stringify(0)); void wc;
    const ok = MC.catalog.apply(W(), x.actions[0], { origin: 'agent:planner', tick: W().meta.tick });
    check('an agent may create the offer for a decision card, within the margin floor', ok.ok, ok.error);
    if (ok.ok) check('and put it on a scheduled campaign', MC.catalog.apply(W(), { type: 'campaign/setOffer', payload: { id: sched.id, offerId: ok.created[0] } }, { origin: 'agent:planner', tick: W().meta.tick }).ok);
  }
  // the offer decision arrives as a real proposal (fresh workspace), shows as a decision card in Approvals, approving applies it, undo reverses it
  {
    const M2 = await boot(), W2 = () => M2.store.getState(), d2 = (type, payload) => M2.store.dispatch({ type, payload });
    let pend = null; const t0 = W2().meta.tick;
    for (let i = 0; i < 1200 && !pend; i++) { let w = M2.engine.advance(W2()); for (let k = 0; k < 20 && M2.missions.hasWork(w); k++) M2.engine.pulse(); const P = W2().proposals; pend = P.open.map(id => P.byId[id]).filter(x => x && x.kind === 'offer-decision' && x.status === 'pending' && x.tick >= t0)[0] || null; }
    check('the Campaign Manager raised an offer decision as a proposal', !!pend);
    if (pend) {
      const card = M2.collab.decisions(W2()).filter(x => x.id === pend.id)[0];
      check('it is a decision card in Approvals with a title, a reason and what it costs', !!card && /offer|discount|Start|Switch|Raise/i.test(card.title) && card.because.length > 20 && card.cost && card.reversible, JSON.stringify(card && [card.title, card.cost]));
      const cid2 = pend.target.id, was = W2().campaigns.byId[cid2].offer;
      const ap = d2('proposal/approve', { id: pend.id });
      check('approving it puts the offer on the campaign', ap.ok && W2().proposals.byId[pend.id].status === 'applied' && W2().campaigns.byId[cid2].offerId, ap.error || (W2().proposals.byId[pend.id].status + ': ' + W2().proposals.byId[pend.id].reason));
      const un = d2('proposal/undo', { id: pend.id }); check('and it can be undone', un.ok && W2().campaigns.byId[cid2].offer === was, un.error + ' ' + W2().campaigns.byId[cid2].offer + ' vs ' + was);
    }
  }
  // duties and skills
  for (const [role, id] of [['planner', 'naming'], ['planner', 'testlist'], ['planner', 'holdouts'], ['planner', 'blackouts'], ['planner', 'offer-decisions'], ['pacer', 'offer-caps'], ['steward', 'code-misuse'], ['copy', 'translations']])
    check('duty ' + role + '/' + id + ' answers in a sentence', (() => { const x = MC.team.duties(W(), role).find(y => y.id === id); return !!x && x.sentence.length > 10 && MC.team.STATES.indexOf(x.state) >= 0; })());
  for (const [role, id] of [['planner', 'clone'], ['planner', 'campaign-roi'], ['planner', 'name-it'], ['experiments', 'size-test'], ['copy', 'translate-campaign'], ['steward', 'code-misuse'], ['pacer', 'offer-budgets']]) check('skill ' + role + '/' + id, MC.ask.has(role, id));
  const rt = MC.ask.route(W(), 'clone the campaign ' + src.name, {});
  check('"clone <campaign>" routes to the Campaign Manager and offers a draft', rt.best && rt.best.roleId === 'planner' && rt.best.skill.id === 'clone', JSON.stringify(rt.best && [rt.best.roleId, rt.best.skill.id]));
  const rr = MC.ask.route(W(), 'what is the roi of ' + live[0].name, {});
  check('"roi" routes to the return skill', rr.best && rr.best.skill.id === 'campaign-roi');
  // replay determinism: the new slices are in the digest
  const D = MC.util.digest;
  check('new state digests', typeof D(W().cdepth) === 'string' && typeof D(W().offers) === 'string');
  console.log(fails ? 'w2-test: ' + fails + ' FAILED, ' + passes + ' pass' : 'w2-test: all ' + passes + ' pass');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
