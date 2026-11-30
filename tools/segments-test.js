// Segmentation, caps and quiet-hours tests (Node, loads like tools/missions-test.js). Usage: node tools/segments-test.js
// Phase 3 lane L3: time-windowed activity conditions, journey conditions, audience-in-audience (exclusions), saved lists and CSV match,
// the cross-channel daily cap, per-campaign override, and quiet hours in the recipient's time zone, all through logged actions.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float32Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
async function boot() {
  const MC = load();
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  return MC;
}
function adv(MC, n) { const w = MC.store.getState(); for (let i = 0; i < n; i++) MC.engine.advance(w); return MC.store.getState(); }
function act(MC, type, payload) { const r = MC.store.dispatch({ type, payload }); if (!r.ok) throw new Error(type + ': ' + r.error); return r; }
// Max same-class deliveries to one person on one day, from the touch ring, plus how many SMS/push touches landed in the person's local quiet hours.
function ringStats(MC, w) {
  const P = w.profiles, G = MC.guardrails, all = w.campaigns.all || w.campaigns.order, off = (G.tzOffsets(w)), q = w.guardrails.quiet;
  const wsOff = G.workspaceUtc(w), st = MC.data.STATES; let maxDay = 0, localQuiet = 0, sends = 0;
  for (let i = 0; i < P.n; i++) {
    const per = {};
    for (let j = 0; j < 8; j++) {
      const k = i * 8 + j, c = P.touchC[k]; if (c < 0) continue;
      if (P.touchCh[k] > 2) continue; const t = P.touchT[k], key = Math.floor(t / 24) + '|' + G.messageClass(w.campaigns.byId[all[c]]);
      per[key] = (per[key] || 0) + 1; sends++;
      if (P.touchCh[k] === 1 || P.touchCh[k] === 2) {   // sms, push
        const s = st[P.state[i]], u = G.STATE_UTC[typeof s === 'string' ? s : (s.id || s.code)];
        const local = G.localHour(t % 24, (u === undefined ? 0 : u - wsOff));
        if (MC.time.inQuiet(local, q)) localQuiet++;
      }
    }
    Object.keys(per).forEach(k => { if (per[k] > maxDay) maxDay = per[k]; });
  }
  return { maxDay, localQuiet, sends };
}
function digestRing(w) { const P = w.profiles; let h = 2166136261; for (let i = 0; i < P.touchT.length; i += 3) h = Math.imul(h ^ (P.touchT[i] + P.touchC[i] * 7), 16777619) >>> 0; return h; }

(async () => {
  let MC = await boot(), S = MC.segments;
  let w = adv(MC, 200), P = w.profiles, d = Math.floor(w.meta.tick / 24);
  const cnt = rule => S.evaluate(w, rule).count;
  const all = P.n;

  // ---- windowed activity
  const NV = MC.data.NEVER;
  let ordWithin30 = 0, never = 0, between = 0;
  for (let i = 0; i < P.n; i++) { if (P.lastOrder[i] === NV) never++; else { const a = d - P.lastOrder[i]; if (a <= 30) ordWithin30++; if (a >= 60 && a <= 120) between++; } }
  check('ordered within 30 days matches lastOrder', cnt({ op: 'all', items: [{ attr: 'ev:ordered', cmp: 'within', value: 30 }] }) === ordWithin30);
  check('did not order in 30 days is the complement', cnt({ op: 'all', items: [{ attr: 'ev:ordered', cmp: 'notWithin', value: 30 }] }) === all - ordWithin30);
  check('ordered 60 to 120 days ago', cnt({ op: 'all', items: [{ attr: 'ev:ordered', cmp: 'between', value: [60, 120] }] }) === between);
  check('never ordered', cnt({ op: 'all', items: [{ attr: 'ev:ordered', cmp: 'never' }] }) === never);
  const recvAny = cnt({ op: 'all', items: [{ attr: 'ev:received', channel: 'any', cmp: 'within', value: 30 }] });
  const recvEm = cnt({ op: 'all', items: [{ attr: 'ev:received', channel: 'email', cmp: 'within', value: 30 }] });
  check('received a message in 30 days exists and email is a subset', recvAny > 0 && recvEm > 0 && recvEm <= recvAny, recvAny + ' ' + recvEm);
  const opened = cnt({ op: 'all', items: [{ attr: 'ev:opened', channel: 'any', cmp: 'within', value: 30 }] });
  check('opened within 30 days is within received', opened > 0 && opened <= recvAny, opened + ' ' + recvAny);
  check('windows widen monotonically', cnt({ op: 'all', items: [{ attr: 'ev:received', channel: 'any', cmp: 'within', value: 7 }] }) <= recvAny);
  check('validate rejects a bad window', S.validate({ op: 'all', items: [{ attr: 'ev:ordered', cmp: 'within', value: 0 }] }).length === 1
    && S.validate({ op: 'all', items: [{ attr: 'ev:ordered', cmp: 'between', value: [9, 3] }] }).length === 1
    && S.validate({ op: 'all', items: [{ attr: 'ev:ordered', channel: 'email', cmp: 'within', value: 5 }] }).length === 1);
  check('words for a windowed condition', S.describe({ op: 'all', items: [{ attr: 'ev:opened', channel: 'email', cmp: 'notWithin', value: 60 }, { attr: 'ev:ordered', cmp: 'within', value: 30 }] }) === 'Didn’t open an email in the last 60 days and ordered in the last 30 days', S.describe({ op: 'all', items: [{ attr: 'ev:opened', channel: 'email', cmp: 'notWithin', value: 60 }] }));
  // nested AND/OR
  const nest = { op: 'all', items: [{ op: 'any', items: [{ attr: 'ev:ordered', cmp: 'within', value: 30 }, { attr: 'ev:clicked', channel: 'email', cmp: 'within', value: 30 }] }, { attr: 'canEmail', cmp: 'is', value: true }] };
  check('nested groups evaluate and validate', S.validate(nest).length === 0 && cnt(nest) > 0 && cnt(nest) <= all);
  const pr = S.parse('opened an email in the last 14 days', w);
  check('parser: opened in last N days', pr.rule.items.length === 1 && pr.rule.items[0].attr === 'ev:opened' && pr.rule.items[0].channel === 'email' && pr.rule.items[0].value === 14, JSON.stringify(pr.rule));
  const pr2 = S.parse("didn't click a text in the last 30 days", w);
  check('parser: did not click in last N days', pr2.rule.items.length === 1 && pr2.rule.items[0].cmp === 'notWithin' && pr2.rule.items[0].channel === 'sms', JSON.stringify(pr2.rule));

  // ---- journeys
  const cid = w.campaigns.order.filter(id => w.enroll && w.enroll[id]).find(id => { const E = w.enroll[id]; let n = 0; for (let i = 0; i < E.step.length; i++) if (E.step[i] !== -1) n++; return n > 100; });
  check('a campaign with enrolment exists', !!cid, w.campaigns.order.join());
  const ent = cnt({ op: 'all', items: [{ attr: 'journey', cmp: 'entered', value: cid }] });
  const entNo = cnt({ op: 'all', items: [{ attr: 'journey', cmp: 'enteredNoOrder', value: cid }] });
  const entYes = cnt({ op: 'all', items: [{ attr: 'journey', cmp: 'enteredAndOrdered', value: cid }] });
  const notEnt = cnt({ op: 'all', items: [{ attr: 'journey', cmp: 'notEntered', value: cid }] });
  check('entered but did not order + entered and ordered = entered', ent > 0 && entNo + entYes === ent && notEnt === all - ent, [ent, entNo, entYes, notEnt].join());
  check('journey words', /ntered “.+” but didn’t order/.test(S.describe({ op: 'all', items: [{ attr: 'journey', cmp: 'enteredNoOrder', value: cid }] })));
  let r = MC.store.dispatch({ type: 'segment/create', payload: { segment: { name: 'Bad', rule: { op: 'all', items: [{ attr: 'journey', cmp: 'entered', value: 'c-nope' }] } } } });
  check('segment/create rejects a missing campaign', !r.ok);

  // ---- audiences inside audiences, exclusions
  r = act(MC, 'segment/create', { segment: { name: 'Email openers', rule: { op: 'all', items: [{ attr: 'ev:opened', channel: 'email', cmp: 'within', value: 90 }] } } });
  w = MC.store.getState();
  const openerId = w.segments.order[w.segments.order.length - 1];
  const openers = S.members(w, openerId), nOp = S.countBits(openers);
  const base = w.segments.order[0], baseBits = S.members(w, base), nBase = S.countBits(baseBits);
  const ex = { op: 'all', items: [{ attr: 'inSegment', cmp: 'in', value: [base] }, { attr: 'inSegment', cmp: 'notIn', value: [openerId] }] };
  const exBits = S.evaluate(w, ex).bits; let inter = 0, exN = 0;
  for (let i = 0; i < P.n; i++) { if (baseBits[i] && openers[i]) inter++; if (exBits[i]) exN++; }
  check('exclusion audience removes exactly the overlap', exN === nBase - inter && nOp > 0, [exN, nBase, inter].join());
  check('audience reference words', S.describe(ex).indexOf('isn’t in “Email openers”') > 0, S.describe(ex));
  r = MC.store.dispatch({ type: 'segment/update', payload: { id: openerId, rule: { op: 'all', items: [{ attr: 'inSegment', cmp: 'in', value: [openerId] }] } } });
  check('an audience can’t include itself', !r.ok && /itself/.test(r.error || ''), r.error);

  // ---- saved (static) lists
  r = act(MC, 'segment/createStatic', { name: 'Snapshot: openers', source: 'rule', rule: { op: 'all', items: [{ attr: 'ev:opened', channel: 'email', cmp: 'within', value: 90 }] } });
  w = MC.store.getState();
  const stId = w.segments.order[w.segments.order.length - 1], st = w.segments.byId[stId];
  check('saved list holds today’s members', st.static && st.count === nOp && S.countBits(S.members(w, stId)) === nOp, st.count + ' ' + nOp);
  const stBefore = S.members(w, stId).slice();
  w = adv(MC, 72);
  const stAfter = S.members(w, stId);
  let same = true; for (let i = 0; i < stAfter.length; i++) if (stAfter[i] !== stBefore[i]) { same = false; break; }
  check('saved list does not drift as the world moves', same);
  check('saved list can’t be edited, only renamed', !MC.store.dispatch({ type: 'segment/update', payload: { id: stId, rule: { op: 'all', items: [] } } }).ok && MC.store.dispatch({ type: 'segment/update', payload: { id: stId, name: 'Openers (May)' } }).ok);
  // CSV
  w = MC.store.getState(); P = w.profiles;
  const rows = ['email,first_name'];
  for (let i = 0; i < 40; i++) rows.push(S.sampleEmail(w, i * 7) + ',x');
  rows.push('nobody@nowhere.test,x'); rows.push(S.sampleEmail(w, 0).toUpperCase() + ',dup');
  const m = S.matchList(w, rows.join('\n'));
  check('csv: rows match by email, ignoring case, counting unknowns and duplicates', m.rows === 42 && m.matched.length === 40 && m.unmatched === 1 && m.duplicates === 1, JSON.stringify({ rows: m.rows, m: m.matched.length, u: m.unmatched, d: m.duplicates }));
  check('csv: unmatched samples are masked', m.sample.length === 1 && m.sample[0].indexOf('nobody') < 0, m.sample.join());
  check('csv: header-less lists and P-ids work', S.matchList(w, 'P-00001\nP-00002\n' + S.sampleEmail(w, 5)).matched.length === 3);
  act(MC, 'segment/createStatic', { name: 'Event signups', source: 'csv', ids: m.matched, label: 'signups.csv', rows: m.rows });
  w = MC.store.getState();
  const csvSeg = w.segments.byId[w.segments.order[w.segments.order.length - 1]];
  check('csv list becomes a static audience', csvSeg.count === 40 && csvSeg.static.source === 'csv' && /Uploaded list/.test(S.describeSegment(csvSeg)), csvSeg.count);
  check('the action log carries the saved list (replay-safe)', w.log.some(e => e.type === 'segment/createStatic'));

  // ---- affinity labels come from the workspace's own categories
  check('sample affinity labels unchanged', S.attr('affHike').label === 'Hiking affinity' && S.attr('affRun').label === 'Trail running affinity' && S.attr('affApparel').label === 'Apparel affinity');
  const cats0 = MC.data.CATEGORIES.slice();
  MC.data.CATEGORIES.length = 0; [['boots', 'Boots'], ['tents', 'Tents']].forEach(c => MC.data.CATEGORIES.push({ id: c[0], label: c[1] }));
  check('a real catalogue relabels the affinity attributes', S.attr('affHike').label === 'Boots affinity' && S.attr('affCamp').label === 'Tents affinity' && !S.attr('affClimb'), S.attr('affHike') && S.attr('affHike').label);
  check('sample-only words (hikers) are not read as the first category elsewhere', S.parse('hikers', w).rule.items.length === 0);
  MC.data.CATEGORIES.length = 0; cats0.forEach(c => MC.data.CATEGORIES.push(c));
  check('labels return with the sample taxonomy', S.attr('affHike').label === 'Hiking affinity');

  // ---- Segment Scout proposes the new kinds (a few days on, so some entrants have ordered)
  const MS = await boot(), ws0 = adv(MS, 330);
  const scout = MS.runtime.defs().filter(x => x.id === 'scout')[0];
  const sctx = { rng: MS.rng.fork(ws0.meta.seed, 'agent:scout', ws0.meta.tick), tick: ws0.meta.tick, params: Object.assign({ lookbackDays: 14, minSupport: 20, minLift: 1.1, maxDepth: 2, topK: 3 }), world: MS.runtime.observeView(ws0), segments: MS.segments, util: MS.util, agentId: 'scout' };
  const so = scout.observe(sctx.world, sctx), sd = scout.decide(so, sctx);
  so.open = [];   // the agent already ran in this world; ask again as if nothing were pending
  const sd2 = scout.decide(so, sctx);
  const jp = sd2.proposals.filter(x => /Entered .*no order yet/.test(x.title));
  check('Scout can propose "entered but did not order" for a live campaign', jp.length === 1 && jp[0].actions[0].payload.segment.rule.items[0].attr === 'journey', sd2.proposals.map(x => x.title).join(' | '));
  const sdw = JSON.stringify(sd2.proposals.map(x => x.title));
  check('Scout is deterministic with the new candidates', sdw === JSON.stringify(scout.decide(Object.assign(scout.observe(sctx.world, sctx), { open: [] }), sctx).proposals.map(x => x.title)));

  // ---- caps and quiet hours: defaults leave the sample world as it was
  const dflt = MC.guardrails.caps(w);
  check('caps default off, quiet hours in workspace zone (sample world unchanged)', dflt.marketing === 0 && dflt.lifecycle === 0 && dflt.tz === 'workspace', JSON.stringify(dflt));
  check('caps/update validates', !MC.store.dispatch({ type: 'caps/update', payload: { patch: { marketing: 99 } } }).ok && !MC.store.dispatch({ type: 'caps/update', payload: { patch: { tz: 'moon' } } }).ok && !MC.store.dispatch({ type: 'caps/update', payload: { patch: {} } }).ok);

  async function run(patch, setup) {
    const M = await boot();
    if (patch) act(M, 'caps/update', { patch });
    if (setup) setup(M);
    const ww = adv(M, 300);
    return { M, w: ww, st: ringStats(M, ww), dg: digestRing(ww) };
  }
  const off = await run(null), capped = await run({ marketing: 1, lifecycle: 1 });
  check('without a cap some people get 2+ messages in a day', off.st.maxDay >= 2, JSON.stringify(off.st));
  check('daily cap of 1: nobody gets two in a day', capped.st.maxDay <= 1 && capped.st.sends > 0 && capped.st.sends < off.st.sends, JSON.stringify([capped.st, off.st.sends]));
  const capped2 = await run({ marketing: 1, lifecycle: 1 });
  check('capped run is deterministic', capped.dg === capped2.dg);
  // per-campaign override: exempt one live campaign; transactional is always exempt
  const G = MC.guardrails;
  check('transactional is exempt, programs are lifecycle, the rest marketing', G.capLimit({ guardrails: { caps: { marketing: 1, lifecycle: 2 } } }, { transactional: true }) === 0
    && G.messageClass({ program: {} }) === 'lifecycle' && G.messageClass({}) === 'marketing'
    && G.capLimit({ guardrails: { caps: { marketing: 1, lifecycle: 2 } } }, { cap: { perDay: 3 } }) === 3 && G.capLimit({ guardrails: { caps: { marketing: 1 } } }, { cap: { exempt: true } }) === 0);
  const live = off.w.campaigns.order.filter(id => off.w.campaigns.byId[id].status === 'live');
  r = MC.store.dispatch({ type: 'campaign/setCap', payload: { id: live[0], cap: { perDay: 99 } } });
  check('campaign/setCap validates', !r.ok);
  const ov = await run({ marketing: 1, lifecycle: 1 }, M => { for (const id of M.store.getState().campaigns.order) if (M.store.getState().campaigns.byId[id].status === 'live') act(M, 'campaign/setCap', { id, cap: { exempt: true, reason: 'Safety recall notice' } }); });
  check('exempting every live campaign restores the uncapped behaviour', ov.st.sends >= capped.st.sends * 0.99 && ov.st.maxDay >= 2, JSON.stringify([ov.st, capped.st]));
  const wsTz = await run({ tz: 'workspace' }), rcTz = await run({ tz: 'recipient' });
  check('quiet hours in the workspace zone let some texts land in a recipient’s night', wsTz.st.localQuiet > 0, JSON.stringify(wsTz.st));
  check('quiet hours in the recipient’s zone: no text or push lands in anyone’s night', rcTz.st.localQuiet === 0 && rcTz.st.sends > 0, JSON.stringify(rcTz.st));
  check('clampHour keeps adaptive sends out of quiet hours for any zone', [-3, 0, 2].every(o => { for (let h = 0; h < 24; h++) if (MC.time.inQuiet(G.localHour(G.clampHour(h, o, { start: 21, end: 8 }), o), { start: 21, end: 8 })) return false; return true; }));

  // ---- replay: the action log reproduces the world
  const rep = capped.M.store.getState();
  check('caps are in the action log', rep.log.some(e => e.type === 'caps/update'));

  console.log('segments-test: ' + (fails ? fails + ' FAILED, ' : 'all ') + passes + ' pass');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ERROR', e && e.stack || e); process.exit(1); });
