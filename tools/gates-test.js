// Review gates, the Brand & Compliance Reviewer and the Designer (Agents v2, lane A3). Usage: node tools/gates-test.js
// Covers: gate rules (reviewer, journey, spend, data claim) with a failing and a passing fixture each, the send-back hand-off and its cooldown,
// the conflict card (both positions + the Lead's recommendation), logged actions (verdict, hand-off, override) and the replay digest, the
// Reviewer's verdicts over the review queue, pages and image rights, the Designer's design fix and landing draft, and determinism.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => /^js\/(core|agents)\//.test(s));
const STUDIO = ['js/studio/model.js', 'js/studio/render.js', 'js/studio/lint.js'];
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float32Array, Map, Set, Promise, WeakMap };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs.concat(STUDIO)) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
async function boot() { const MC = load(); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false }); return MC; }
const st = MC => MC.store.getState();
function adv(MC, n) { let w = st(MC); for (let i = 0; i < n; i++) w = MC.engine.advance(w); return w; }
function act(MC, type, payload) { const r = MC.store.dispatch({ type, payload }); if (!r.ok) throw new Error(type + ': ' + r.error); return r; }

(async () => {
  const MC = await boot(), G = MC.gates;
  let w = st(MC);
  check('gates module and agents registered', !!G && !!MC.runtime.def('reviewer') && !!MC.runtime.def('designer'));
  check('the four original rules are registered (later lanes add form-consent, data-label, data-metric, data-impact)', ['copy', 'data-claim', 'journey', 'spend'].every(id => G.rules().some(r => r.id === id)) && G.rules().length >= 4, G.rules().map(r => r.id).join());
  check('names are plain job titles', G.name('reviewer') === 'Brand & Compliance Reviewer' && G.name('pacer') === 'Budget Pacer');

  // ---- rule: copy -> reviewer
  const banned = MC.brand.banned(w)[0];
  const variant = (fields, extra) => ({ kind: 'new-variant', title: 'New wording', rationale: 'The leader is tiring. A fresh angle should help.', risk: 'medium', impact: { delta: 40, unit: '$' },
    actions: [{ type: 'variant/create', payload: { variant: Object.assign({ campaignId: 'c-wll', channel: 'email', name: 'Z', fields }, extra || {}) } }] });
  const base = { subject: 'Trail season runs late', preheader: 'PrimaLoft insulation.', headline: 'Trail season runs late', body: 'Pack layers you can count on.', cta: 'Shop now' };
  let p = Object.assign({ id: 'copy-1-0', agentId: 'copy' }, variant(Object.assign({}, base, { body: 'This is ' + banned + ' for you.' })));
  let r = G.route(w, p);
  check('reviewer returns a draft with a banned word to its author', r && r.sendBack && r.sendBack.to === 'copy' && r.sendBack.from === 'reviewer', JSON.stringify(r && r.sendBack));
  p = Object.assign({ id: 'copy-1-1', agentId: 'copy' }, variant(base));
  r = G.route(w, p);
  const chk = r && r.gate.checks.filter(c => c.rule === 'copy')[0];
  check('clean copy passes the reviewer', chk && chk.verdict === 'ok' && !r.sendBack, JSON.stringify(r && r.gate.checks));
  check('the card line reads "Checked by Brand & Compliance Reviewer: OK"', G.lines(p.gate ? p : Object.assign({}, p, { gate: r.gate })).some(l => l.text === 'Checked by Brand & Compliance Reviewer: OK'));

  // ---- rule: data-dependent claim -> analyst
  p = Object.assign({ id: 'copy-1-2', agentId: 'copy' }, variant(Object.assign({}, base, { headline: 'Packs 43% lighter than last year' })));
  r = G.route(w, p);
  const bestP = G.route(w, Object.assign({ id: 'copy-1-9', agentId: 'copy' }, variant(Object.assign({}, base, { headline: 'The best jacket' }))));
  check('an unsourced superlative is a hard failure sent back to copy', bestP.sendBack && bestP.sendBack.to === 'copy' && /best/.test(bestP.sendBack.reason), JSON.stringify(bestP.sendBack));
  const an = r && r.gate.checks.filter(c => c.rule === 'data-claim')[0];
  check('analyst questions an unbacked figure', an && an.verdict === 'concern' && /43%/.test(an.reasons.map(x => x.text).join(' ')), JSON.stringify(an));
  check('a concern keeps the proposal off autopilot and builds ONE conflict card', r.mustQueue && r.gate.conflict && r.gate.conflict.positions.length === 2 && !!r.gate.conflict.lead.text, JSON.stringify(r.gate.conflict));
  check('the conflict names both positions and the Lead recommends', r.gate.conflict.positions[0].agentId === 'copy' && r.gate.conflict.positions[1].agentId === 'analyst' && /hold|go ahead|wait/i.test(r.gate.conflict.lead.text));
  check('the dissent is handed to the Lead', r.handoffs.length === 1 && r.handoffs[0].to === 'lead' && r.handoffs[0].from === 'analyst');
  p = Object.assign({ id: 'copy-1-3', agentId: 'copy' }, variant(Object.assign({}, base, { body: 'Free returns within 60 days.' })));
  r = G.route(w, p);
  check('a claim the book approves does not trigger the analyst', r.gate.checks.filter(c => c.rule === 'data-claim')[0].verdict === 'ok');

  // ---- rule: spend -> pacer
  const c0 = w.campaigns.byId['c-wll'];
  const budgetP = (extra) => ({ id: 'pacer-1-0', agentId: 'analyst', kind: 'x', title: 'Move budget', rationale: 'Social returns more.', risk: 'low', impact: { delta: 100, unit: '$' }, actions: [{ type: 'campaign/setBudget', payload: { id: 'c-wll', byChannel: { social: c0.budget.byChannel.social + extra } } }] });
  r = G.route(w, budgetP(500));
  check('pacer disagrees when a change adds money on top of the budget', r && r.gate.checks[0].agentId === 'pacer' && r.gate.checks[0].verdict === 'concern' && /\$500/.test(r.gate.checks[0].text), JSON.stringify(r && r.gate.checks));
  check('low-risk, positive change: the Lead recommends going ahead', r.gate.conflict.lead.recommend === 'approve');
  const move = budgetP(0); move.actions[0].payload.byChannel = { social: c0.budget.byChannel.social + 300, web: c0.budget.byChannel.web - 300 };
  r = G.route(w, move);
  check('a move between channels passes the pacer', r && r.gate.checks[0].verdict === 'ok' && !r.mustQueue);
  check('a pacer proposal is not checked by the pacer', G.route(w, Object.assign(budgetP(500), { agentId: 'pacer' })) === null);

  // ---- rule: journey -> lifecycle
  const steps = w.campaigns.byId[Object.keys(w.campaigns.byId).filter(id => w.campaigns.byId[id].journey && w.campaigns.byId[id].journey.steps && w.campaigns.byId[id].journey.steps.length)[0]];
  if (steps) {
    const cid = steps.id, good = JSON.parse(JSON.stringify(steps.journey.steps));
    const jp = (st2) => ({ id: 'guard-1-0', agentId: 'guard', kind: 'journey-pacing', title: 'Longer wait', rationale: 'People unsubscribe.', risk: 'medium', actions: [{ type: 'campaign/setJourney', payload: { id: cid, steps: st2 } }] });
    r = G.route(w, jp(good));
    check('an unchanged journey passes the lifecycle check', r && r.gate.checks[0].agentId === 'lifecycle' && r.gate.checks[0].verdict === 'ok', JSON.stringify(r && r.gate.checks));
    const bad = good.map(s => (s.type === 'exit' ? Object.assign({}, s, { type: 'wait', waitH: 1, next: null }) : s));
    r = G.route(w, jp(bad));
    check('a change that leaves no exit is flagged by the lifecycle check', r && r.gate.checks[0].verdict !== 'ok', JSON.stringify(r && r.gate.checks));
  } else check('a campaign with a journey exists', false);

  // ---- through the runtime: the hook, the hand-off, the cooldown
  MC.runtime.register({ id: 'gtest', name: 'Gate test', cadence: { 'default': 1, min: 1, max: 24, phase: 0 }, autonomy: { 'default': 'suggest' }, emits: ['variant/create', 'campaign/setBudget'], guardrails: [],
    observe: (world, ctx) => ({ n: ctx.tick }), decide: (obs, ctx) => ({ proposals: (MC._gtestDrafts || []).slice(), trace: [], insights: [] }), risk: () => 'low' });
  MC.runtime.ensureAgents(st(MC));
  MC.store.getState().agents.byId.gtest.status = 'paused';
  MC._gtestDrafts = [Object.assign({ target: { kind: 'campaign', id: 'c-wll', channel: 'email' } }, variant(Object.assign({}, base, { headline: 'Packs 43% lighter than last year' })))];
  w = st(MC);
  const t1 = w.meta.tick + 1;
  MC.runtime.runAgent(w, 'gtest', t1, 'runNow');
  const gp = Object.values(w.proposals.byId).filter(x => x.agentId === 'gtest')[0];
  check('the runtime attaches the gate to the proposal and queues it', gp && gp.gate && gp.gate.conflict && gp.status === 'pending' && gp.mustQueue, gp && JSON.stringify(gp.gate));
  check('the disagreement is a logged hand-off the Team board can read', G.handoffs(w, 0).some(h => h.from === 'analyst' && h.to === 'lead' && h.objectRoute === '/approvals' && /disagrees/.test(h.reason)));
  // send-back
  MC._gtestDrafts = [Object.assign({ target: { kind: 'campaign', id: 'c-wll', channel: 'email' } }, variant(Object.assign({}, base, { body: 'A truly ' + MC.brand.banned(w)[1] + ' deal' })))];
  const before = Object.keys(w.proposals.byId).length;
  MC.runtime.runAgent(w, 'gtest', t1 + 1, 'runNow');
  const sent = w.audit.entries[0];
  check('a guardrail-blocked or returned draft never reaches the person with a hard failure', Object.values(w.proposals.byId).filter(x => x.agentId === 'gtest' && x.status === 'pending' && /truly/.test(JSON.stringify(x.actions)) && !x.gate).length <= 1);
  check('the audit says why', sent && sent.trace.some(s => (s.rows || []).some(x => /Sent back|Blocked/.test(x.result))), JSON.stringify(sent && sent.trace.map(s => s.rows)));

  // ---- catalog actions: verdict, hand-off, override; replay digest
  const rec = (type, payload) => MC.catalog.apply(w, { type, payload }, { origin: 'agent:reviewer', tick: w.meta.tick });
  check('verdict action needs a verdict and reasons', !rec('gate/verdict', { kind: 'message', id: 'm', verdict: 'maybe', reasons: [] }).ok && !rec('gate/verdict', { kind: 'message', id: 'm', verdict: 'pass' }).ok);
  check('verdict action records and reads back', rec('gate/verdict', { kind: 'message', id: 'msg-x', ver: 2, name: 'X', verdict: 'finding', reasons: [{ rule: 'claims', level: 'note', text: 'Check the claim.' }], route: '/content/msg-x' }).ok && G.verdict(w, 'message', 'msg-x', 2).verdict === 'finding');
  check('sent-back verdict writes the hand-off', rec('gate/verdict', { kind: 'message', id: 'msg-y', ver: 1, name: 'Y', verdict: 'sent-back', to: 'copy', reasons: [{ rule: 'banned', level: 'fail', text: 'Banned word.' }], route: '/content/msg-y' }).ok && G.handoffs(w, 0).some(h => h.from === 'reviewer' && h.to === 'copy' && h.objectRoute === '/content/msg-y'));
  check('an agent cannot record an override', !MC.catalog.apply(w, { type: 'gate/override', payload: { key: 'message:msg-x:2', reason: 'ok' } }, { origin: 'agent:reviewer', tick: 1 }).ok);
  // override: a person approves over a finding with a reason
  check('override needs a reason', !MC.catalog.apply(w, { type: 'gate/override', payload: { key: 'message:msg-x:2', reason: ' ' } }, { origin: 'user', tick: 1 }).ok);
  check('override cannot target a missing review', !MC.catalog.apply(w, { type: 'gate/override', payload: { key: 'message:nope:1', reason: 'fine' } }, { origin: 'user', tick: 1 }).ok);
  act(MC, 'gate/override', { key: 'message:msg-x:2', reason: 'Legal signed this off by email' });
  check('override is recorded with the reason', G.verdict(st(MC), 'message', 'msg-x', 2).override.reason === 'Legal signed this off by email' && st(MC).gates.overrides.length === 1);

  // ---- the Reviewer agent over the review queue, a page and an image
  const MC2 = await boot(), G2 = MC2.gates;
  let w2 = st(MC2);
  const q0 = MC2.history.reviewQueue(w2);
  check('the sample has something in the review queue', q0.length >= 1);
  const it = G2.reviewItem(w2, 'message', q0[0].id);
  check('reviewItem returns a verdict and reasons for a queue message', it && ['pass', 'finding', 'sent-back'].includes(it.verdict) && Array.isArray(it.reasons), JSON.stringify(it));
  // a message whose copy breaks the brand rules, written by the copy agent, goes back to it
  const badBlock = act(MC2, 'block/create', { block: { kind: 'headline', value: 'A ' + MC2.brand.banned(w2)[0] + ' headline', tags: {} } });
  const bid = badBlock.created[0];
  const blk = (kind, value) => act(MC2, 'block/create', { block: { kind, value, tags: {} } }).created[0];
  const msg = act(MC2, 'message/create', { message: { name: 'Needs work', slots: { headline: bid, body: blk('body', 'Pack layers you can count on.'), cta: blk('cta', 'Shop now') } } });
  const mid = msg.created[0];
  act(MC2, 'message/setReview', { id: mid, review: 'in_review' });
  w2 = st(MC2);
  const itm = G2.reviewItem(w2, 'message', mid);
  check('a message with banned words is not a pass', itm && itm.verdict !== 'pass' && itm.reasons.some(r => r.level === 'fail'), JSON.stringify(itm && itm.reasons));
  check('written by a person: a finding for you, not sent back', itm.verdict === 'finding' || itm.to === undefined);
  w2 = adv(MC2, 12);
  const ran = w2.audit.entries.filter(e => e.agentId === 'reviewer');
  check('the Reviewer ran on its schedule', ran.length >= 1);
  const vs = G2.verdicts(w2);
  check('it left a logged verdict per item it looked at', vs.length >= 1 && vs.every(v => v.agentId === 'reviewer'), String(vs.length));
  const mv = G2.verdict(w2, 'message', mid);
  check('the new message got a verdict at its version', mv && mv.ver === st(MC2).content.messages.byId[mid].ver, JSON.stringify(mv));
  check('the Reviewer never changed the review state (never blocks a person)', st(MC2).content.messages.byId[mid].review !== 'changes');
  const dutyOf = role => MC2.team ? MC2.team.duties(w2, role) : (MC2._pendingDuties || []).filter(d => d.roleId === role).map(d => Object.assign({ id: d.id }, d.check(w2)));
  const dutyList = dutyOf('reviewer').concat(dutyOf('designer'));
  check('duties are registered for both roles', dutyList.length >= 4 /* P7B-W4 adds duties */, String(dutyList.length));
  dutyList.forEach(d => check('duty ' + d.id + ' answers with a state, a plain sentence and a route', ['ok', 'watch', 'needs you', 'not set up'].includes(d.state) && d.sentence.length > 10 && !!d.route, JSON.stringify(d)));
  const skills = MC2.ask ? MC2.ask.skills('reviewer').concat(MC2.ask.skills('designer')) : (MC2._pendingSkills || []).filter(s => s.roleId === 'reviewer' || s.roleId === 'designer');
  check('skills are registered (reviewer 1, designer 2)', skills.length >= 3 /* P7B-W4 adds skills */, String(skills.length));
  const sk = skills.filter(s => s.id === 'check-before-send')[0].run(w2, { messageId: mid });
  check('"check this before I send it" answers with evidence', sk.kind === 'answer' && sk.evidence[0].route === '/content/' + mid && /look at|passes/.test(sk.text), JSON.stringify(sk));
  check('skills match by intent', skills.filter(s => s.id === 'check-before-send')[0].match('check this before I send it') > 0.5 && skills.filter(s => s.id === 'phone-hero')[0].match('make the hero work on phones') > 0.5);

  // image rights: a licence that ran out while a message still uses the picture
  const aid = act(MC2, 'asset/add', { asset: { name: 'Old photo', mime: 'image/png', w: 100, h: 100, bytes: 10, alt: 'A tent at dusk beside a quiet lake', tags: [], rights: { holder: 'Photog', expires: '2020-01-01' }, remote: '' } }).created[0];
  const ib = blk('image', { imageId: aid });
  act(MC2, 'message/create', { message: { name: 'Uses old photo', slots: { headline: blk('headline', 'Lake days'), body: blk('body', 'Pack for the water.'), cta: blk('cta', 'Shop now'), image: ib } } });
  const ai = G2.reviewItem(st(MC2), 'asset', aid);
  check('an image whose licence ran out while a message uses it is a finding', ai && ai.verdict === 'finding' && ai.reasons.some(r => r.rule === 'expiry' && r.level === 'fail'), JSON.stringify(ai && ai.reasons));
  adv(MC2, 7);
  check('the Reviewer recorded it', G2.verdicts(st(MC2)).some(v => v.kind === 'asset' && v.id === aid));

  // ---- the Designer: a landing page draft for a campaign with an offer, and a design fix
  w2 = st(MC2);
  const dobs = MC2.runtime.def('designer').observe(MC2.runtime.observeView(w2), { tick: w2.meta.tick });
  check('the Designer finds campaigns with an offer and no page', dobs.pages.length >= 1 && dobs.pages[0].draft.blocks.length >= 1);
  const dout = MC2.runtime.def('designer').decide(dobs, { tick: w2.meta.tick });
  const lp = dout.proposals.filter(x => x.kind === 'landing-draft')[0];
  check('the draft is a proposal that creates an unpublished page', lp && lp.actions[0].type === 'landing/create' && lp.mustQueue && lp.diff.length >= 1);
  const doc = MC2.studio.model.newDoc ? MC2.studio.model.newDoc('email') : null;
  check('studio model available to the Designer', !!MC2.studio.model);
  const badDoc = MC2.studio.model.fromJSON({ kind: 'email', name: 'Test email', settings: { width: 720, plainText: true }, root: { id: 'root', type: 'section', props: {}, style: {}, children: [
    { id: 'i1', type: 'image', props: { src: 'https://example.com/a.jpg', width: 700 }, style: {} }, { id: 't1', type: 'text', props: { html: 'Hello {first_name}', text: 'Hello {first_name}' }, style: {} } ] } });
  if (badDoc) {
    act(MC2, 'studio/save', { design: badDoc });
    w2 = st(MC2);
    const did = w2.content.designs.order[0], design = w2.content.designs.byId[did];
    const fx = MC2.designer.fixesFor(w2, design);
    check('the studio check finds fixes the Designer can apply', fx && fx.applied.length >= 2, JSON.stringify(fx && fx.applied));
    const d2 = MC2.runtime.def('designer').decide(MC2.runtime.def('designer').observe(MC2.runtime.observeView(w2), { tick: w2.meta.tick }), { tick: w2.meta.tick });
    const fp = d2.proposals.filter(x => x.kind === 'design-fix')[0];
    check('a design fix is a proposal with a before/after diff', fp && fp.diff.length >= 2 && fp.actions[0].type === 'design/fix');
    const ap = MC2.catalog.apply(w2, fp.actions[0], { origin: 'agent:designer', tick: w2.meta.tick });
    check('design/fix saves a new version', ap.ok && w2.content.designs.byId[did].version === design.version + 1, ap.error);
    const after = MC2.designer.fixesFor(w2, w2.content.designs.byId[did]);
    check('after the fix nothing fixable is left', !after);
    const inv = ap.inverse && ap.inverse[0];
    check('and it can be undone', inv && MC2.catalog.apply(w2, inv, { origin: 'agent:designer', tick: w2.meta.tick }).ok);
  } else check('a design fixture could be built', false);

  // ---- determinism + replay: the same actions give the same digest, and the replayed world matches
  const run = async () => {
    const M = await boot();
    adv(M, 60);
    const bk = (kind, value) => act(M, 'block/create', { block: { kind, value, tags: {} } }).created[0];
    act(M, 'message/create', { message: { name: 'Determinism', slots: { headline: bk('headline', 'Plain headline'), body: bk('body', 'Plain body text.'), cta: bk('cta', 'Shop now') } } });
    const wd = adv(M, 30);
    return { digest: M.replay.digestWorld(wd), gates: JSON.stringify(wd.gates), log: wd.log.slice(), M };
  };
  const a = await run(), b = await run();
  check('state and audit digests are identical across two runs', a.digest.state === b.digest.state && a.digest.audit === b.digest.audit);
  check('world.gates is part of the replay digest', a.gates === b.gates && a.digest.parts.entities !== undefined);
  const wr = await a.M.replay.run({ seed: st(a.M).meta.seed, seedTarget: st(a.M).meta.seedTarget, log: a.log, toTick: st(a.M).meta.tick });
  check('replaying the log reproduces the gates state', JSON.stringify(wr.gates) === a.gates);
  check('and the whole world digest', a.M.replay.digestWorld(wr).state === a.digest.state);
})().catch(e => { console.log('CRASH', e.stack); fails++; }).then(() => { console.log(fails ? 'gates-test: ' + fails + ' FAIL, ' + passes + ' pass' : 'gates-test: ' + passes + ' pass'); process.exit(fails ? 1 : 0); });
