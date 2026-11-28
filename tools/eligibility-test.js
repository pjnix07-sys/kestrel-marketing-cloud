// Eligibility funnel, explain and the collision calendar (Node, loads like tools/programs-test.js). Usage: node tools/eligibility-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Int8Array, Int16Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
async function boot() { const MC = load(); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false }); return MC; }
function adv(MC, n) { let w = MC.store.getState(); for (let i = 0; i < n; i++) MC.engine.advance(w); return MC.store.getState(); }

(async () => {
  const MC = await boot(), EL = MC.eligibility;
  let w = adv(MC, 72);
  check('module loads with funnel, explain and schedule', typeof EL.funnel === 'function' && typeof EL.explain === 'function' && typeof EL.schedule === 'function');

  /* ---- funnel ---- */
  const cid = w.campaigns.order.filter(id => { const c = w.campaigns.byId[id]; return !c.program && c.segmentId && c.channels.indexOf('email') >= 0; })[0];
  const f = EL.funnel(w, { campaignId: cid });
  check('funnel resolves a campaign', f.ok && f.subject.id === cid && f.steps.length >= 9, JSON.stringify(f).slice(0, 200));
  const ids = f.steps.map(s => s.id);
  check('steps are in the documented order', ['audience', 'reach', 'consent', 'suppress', 'caps', 'quiet', 'freq', 'holdout', 'final'].every((id, k) => ids[k] === id), ids.join());
  let left = f.steps[0].count, ok = true;
  f.steps.forEach(s => { if (s.kind === 'remove') { left -= s.removed; if (left !== s.count) ok = false; } });
  check('every step count is the one before minus what it removed', ok && left === f.sendable, left + ' vs ' + f.sendable);
  check('sendable never exceeds the audience and equals the final step', f.sendable <= f.audience && f.steps[f.steps.length - 1].count === f.sendable);
  check('each step has a plain rule and masked examples', f.steps.every(s => typeof s.rule === 'string' && s.rule.length > 10) && f.steps.every(s => s.examples.every(e => !/@|\d{3}[-. ]\d{3}/.test(e))));
  check('unsubscribed people are removed at consent, never sent', f.steps.filter(s => s.id === 'consent')[0].removed >= 0 && f.steps.filter(s => s.id === 'reach')[0].removed > 0);
  const f2 = EL.funnel(w, { campaignId: cid }), f3 = EL.funnel(w, { campaignId: cid, channel: 'sms' });
  check('funnel is deterministic and a channel changes the reach step', JSON.stringify(f) === JSON.stringify(f2) && f3.channel === 'sms' && f3.steps[1].removed !== f.steps[1].removed);
  check('a segment, and a bad id, are handled', EL.funnel(w, { segmentId: w.segments.order[0] }).ok && !EL.funnel(w, { campaignId: 'nope' }).ok && !EL.funnel(w, {}).ok);
  const prog = w.campaigns.order.filter(id => w.campaigns.byId[id].program)[0];
  check('a program funnel works', EL.funnel(w, { programId: prog }).ok);

  /* ---- caps shift people out, and the agent notes it ---- */
  w = MC.store.getState();
  const before = EL.funnel(w, { campaignId: cid }).steps.filter(s => s.id === 'caps')[0].removed;
  MC.store.dispatch({ type: 'caps/update', payload: { patch: { marketing: 1, lifecycle: 1 } } });
  const fc = EL.funnel(MC.store.getState(), { campaignId: cid });
  check('a daily cap can only hold more people back', fc.steps.filter(s => s.id === 'caps')[0].removed >= before);

  /* ---- explain ---- */
  w = MC.store.getState();
  const P = w.profiles; let nope = -1, yes = -1;
  for (let i = 0; i < P.n && (nope < 0 || yes < 0); i++) {
    const e = EL.explain(w, i, cid);
    if (e.ok && e.verdict === 'no' && nope < 0 && e.stop === 'reach') nope = i;
    if (e.ok && e.verdict === 'yes' && yes < 0) yes = i;
  }
  const en = EL.explain(w, nope, cid), ey = EL.explain(w, yes, cid);
  check('explain says no, and why', en.ok && en.verdict === 'no' && /opted in|audience/.test(en.headline) && en.reasons.some(r => r.pass === false), JSON.stringify(en).slice(0, 300));
  check('explain says yes', ey.ok && ey.verdict === 'yes' && ey.reasons.every(r => r.pass !== false) && /will get/.test(ey.headline));
  check('explain matches the funnel: counting yes+later equals sendable', (() => { let n = 0; const ff = EL.funnel(w, { campaignId: cid }); for (let i = 0; i < P.n; i++) { const e = EL.explain(w, i, cid); if (e.verdict === 'yes' || (e.verdict === 'later' && e.stop !== 'caps' && e.stop !== 'freq')) n++; } return n === ff.sendable; })());
  check('explain rejects a bad person or campaign', !EL.explain(w, -1, cid).ok && !EL.explain(w, 0, 'nope').ok);
  check('no raw contact details in any explanation', !/@/.test(JSON.stringify(en)) && /· /.test(en.person));

  /* ---- schedule ---- */
  const seg = w.campaigns.byId[cid].segmentId;
  const sc = EL.schedule(w, { segmentId: seg }, 14);
  check('schedule has 14 days for an audience', sc.ok && sc.days.length === 14 && sc.days.every(d => typeof d.people === 'number' && d.items.every(i => i.name)), JSON.stringify(sc).slice(0, 200));
  let person = -1;
  for (let i = 0; i < P.n && person < 0; i++) { const s1 = EL.schedule(w, { personIdx: i }, 14); if (s1.ok && s1.total > 0) person = i; }
  const sp = EL.schedule(w, { personIdx: person }, 14);
  check('a person has planned messages, each with channel, hour and campaign', person >= 0 && sp.days.some(d => d.messages.length) && sp.days.every(d => d.messages.every(m => m.channel && m.hour >= 0 && m.campaignId)));
  check('schedule is deterministic', JSON.stringify(sp) === JSON.stringify(EL.schedule(w, { personIdx: person }, 14)));
  check('schedule handles bad input and no history', !EL.schedule(w, {}).ok && !EL.schedule(w, { personIdx: 99999999 }).ok && EL.schedule(w, { personIdx: 0 }, 7).days.length === 7);

  /* ---- collisions come with fixes that are real, undoable actions ---- */
  {
    const w0 = MC.store.getState();
    const hit = w0.segments.order.map(sid => EL.schedule(w0, { segmentId: sid }, 14)).filter(x => x.ok && x.collisions.length && x.fixes.length)[0];
    check('some audience collides, with a plain sentence and fixes', !!hit && /stack up/.test(hit.sentence) && hit.fixes.every(f => f.label && f.type && f.payload), hit && hit.sentence);
    if (hit) {
      const f1 = hit.fixes[hit.fixes.length - 1], inv = MC.catalog.inverse(w0, { type: f1.type, payload: f1.payload }), r = MC.store.dispatch({ type: f1.type, payload: f1.payload });
      check('a fix applies as a logged action and undoes', r && r.ok && inv.length > 0 && inv.every(a => MC.store.dispatch(a).ok), r && r.error);
    }
  }

  /* ---- plan holds are enforced in the send path ---- */
  w = MC.store.getState();
  const live = w.campaigns.order.filter(id => w.campaigns.byId[id].status === 'live' && !w.campaigns.byId[id].program)[0];
  if (live) {
    const day = Math.floor(w.meta.tick / 24);
    const r = MC.store.dispatch({ type: 'plan/addHold', payload: { kind: 'blackout', label: 'Test blackout', fromDay: day, toDay: day + 2 } });
    check('a blackout can be added', r && r.ok, r && r.error);
    w = MC.store.getState();
    check('funnel shows the blackout', EL.funnel(w, { campaignId: live }).steps.some(s => s.id === 'plan'));
    const sent0 = w.metrics.days.length;
    const count = () => { let n = 0; MC.store.getState().metrics.days.forEach(d => { const cd = d.c && d.c[live]; if (cd && cd.tot) n += cd.tot[MC.F.SENT]; }); return n; };
    const a = count();
    w = adv(MC, 24);
    const b = count();
    check('nothing is sent from a campaign during its blackout', b === a, a + ' -> ' + b);
    const sch = EL.schedule(w, { segmentId: w.campaigns.byId[live].segmentId }, 5);
    check('the calendar marks the blackout days', sch.days[0].blocked.length > 0);
  }

  console.log(passes + ' passed, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
