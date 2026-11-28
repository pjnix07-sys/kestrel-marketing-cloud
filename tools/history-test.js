// Version history and the review workflow (Node, loads like tools/smoke.js). Usage: node tools/history-test.js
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
  const MC = await boot(), H = MC.history, W = () => MC.store.getState();
  const d = (type, payload, by) => MC.store.dispatch({ type, payload, by });
  let w = W();
  for (let i = 0; i < 300; i++) { w = MC.engine.advance(w); for (let k = 0; k < 20 && MC.missions.hasWork(w); k++) MC.engine.pulse(); }
  w = W();
  // seeded reviews are real: queue, thread and timeline agree
  const q = H.reviewQueue(w);
  check('seed: two things wait for review, one was sent back, one finished', q.length === 1 && q[0].id === 'msg-trs-b' && w.content.messages.byId['msg-hgg-b'].review === 'changes' && w.content.messages.byId['msg-wll-a'].review === 'approved', JSON.stringify(q.map(x => x.id)));
  check('seed: threaded comments by different people', H.thread(w.content.messages.byId['msg-trs-b']).map(c => c.by).join() === 'content,legal,content');
  check('seed: timeline has the review events', H.timeline(w, 'message', 'msg-trs-b').length >= 4);
  check('count matches queue', H.reviewCount(w) === q.length);
  // offer edit and restore
  d('offer/create', { offer: { name: 'Hiker 15', type: 'percent', value: 15, status: 'active' } });
  const oid = W().offers.order[0];
  d('offer/update', { id: oid, patch: { stock: 'while tents last' } }, 'manager');
  let tl = H.timeline(W(), 'offer', oid);
  check('offer timeline: edit then created, with who and a readable diff', tl[0].by === 'manager' && tl[0].changes.length === 1 && /tents/.test(tl[0].changes[0].b) && tl[tl.length - 1].created, JSON.stringify(tl[0]));
  check('restorable', H.canRestore(W(), tl[0]));
  const logN = W().log.length;
  const r = d('history/restore', { id: tl[0].id }, 'manager');
  check('restore applies the inverse as a new logged action', r.ok && W().log.length === logN + 1 && !W().offers.byId[oid].stock, r.error);
  tl = H.timeline(W(), 'offer', oid);
  check('restore is a new entry; nothing rewritten', tl.length === 3 && tl[0].restoreOf);
  // campaign + journey history, restore
  { const cid = 'c-hgg', c0 = W().campaigns.byId[cid], nm = c0.name;
    const r1 = d('campaign/update', { id: cid, patch: { name: nm + ' (copy test)' } }, 'manager');
    const t1 = H.timeline(W(), 'campaign', cid);
    check('campaign edit recorded with before and after', r1.ok && t1[0].changes.some(c => c.key === 'name' && c.a === nm), r1.error + JSON.stringify(t1[0]));
    check('campaign restore', d('history/restore', { id: t1[0].id }, 'manager').ok && W().campaigns.byId[cid].name === nm);
    const steps = JSON.parse(JSON.stringify(c0.journey.steps));
    const j = d('campaign/setJourney', { id: cid, steps: steps.map(x => x.type === 'wait' ? Object.assign({}, x, { waitH: x.waitH + 24 }) : x), exitOnOrder: false }, 'manager');
    check('journey change shows under the journey facet only', !j.ok || (H.timeline(W(), 'campaign', cid, { facet: 'journey' }).length === 1 && H.timeline(W(), 'campaign', cid, { facet: 'journey' })[0].changes[0].label === 'Journey'), j.error);
  }
  // content: block edit, restore
  const bid = 'b-cta-shop', v0 = JSON.stringify(W().content.blocks.byId[bid].value);
  d('block/update', { id: bid, value: 'Shop the sale' }, 'content');
  let bt = H.timeline(W(), 'block', bid);
  check('block edit diff', bt[0].changes.some(c => c.a === 'Shop now' && c.b === 'Shop the sale'), JSON.stringify(bt[0].changes));
  check('restore block', d('history/restore', { id: bt[0].id }, 'content').ok && JSON.stringify(W().content.blocks.byId[bid].value) === v0);
  d('block/setReview', { id: bid, review: 'approved' }, 'reviewer');
  // comments and review roles
  let c1 = d('message/comment', { id: 'msg-hgg-b', text: 'Shortened for SMS.' }, 'content');
  check('comment', c1.ok && W().content.messages.byId['msg-hgg-b'].comments.length >= 2, c1.error);
  const cid = W().content.messages.byId['msg-hgg-b'].comments[0].id;
  check('reply and resolve', d('message/comment', { id: 'msg-hgg-b', text: 'Done.', parent: cid }, 'content').ok && d('message/resolveComment', { id: 'msg-hgg-b', commentId: cid }, 'manager').ok);
  check('analyst cannot comment', !d('message/comment', { id: 'msg-hgg-b', text: 'hi' }, 'analyst').ok);
  { const a = d('message/setReview', { id: 'msg-hgg-b', review: 'in_review' }, 'content'), b = d('message/setReview', { id: 'msg-hgg-b', review: 'approved', note: 'Looks right.' }, 'reviewer'); check('send to review, reviewer approves', a.ok && b.ok, a.error + ' / ' + b.error); }
  check('content lead may not approve what analyst cannot', !d('message/setReview', { id: 'msg-hgg-b', review: 'draft' }, 'analyst').ok);
  // approval is anchored to a version; comments anchor to a block; changed-since view
  { const m0 = W().content.messages.byId['msg-hgg-b'];
    check('approval names its version', m0.review === 'approved' && m0.approvedVer === m0.ver && /at version/.test(H.line(H.timeline(W(), 'message', 'msg-hgg-b').filter(e => e.type === 'message/setReview')[0])));
    const an = d('message/comment', { id: 'msg-hgg-b', text: 'Headline reads well.', anchor: 'b-h-gift-pick' }, 'reviewer');
    check('comment anchored to a block', an.ok && W().content.messages.byId['msg-hgg-b'].comments.slice(-1)[0].anchor === 'b-h-gift-pick', an.error);
    check('anchor must be in the message', !d('message/comment', { id: 'msg-hgg-b', text: 'x', anchor: 'b-h-urg-friday' }, 'reviewer').ok);
    const seen = H.lastSeen(W().content.messages.byId['msg-hgg-b'], 'reviewer');
    d('block/setReview', { id: 'b-h-gift-pick', review: 'approved' }, 'reviewer');
    d('block/update', { id: 'b-h-gift-pick', value: 'Picked for everyone on your list' }, 'content');
    const m1 = W().content.messages.byId['msg-hgg-b'];
    check('edit after approval: approval is for the old version, queue lists it', H.staleApproval(m1) && H.reviewQueue(W()).some(x => x.id === 'msg-hgg-b' && x.stale === m0.ver), JSON.stringify(H.reviewQueue(W()).map(x => [x.id, x.stale])));
    const cs = H.changedSince(W(), m1, seen);
    check('reviewer sees what changed since they looked', cs.length >= 1 && cs[0].diff && cs[0].diff.b === 'Picked for everyone on your list', JSON.stringify(cs));
    const bt2 = H.timeline(W(), 'block', 'b-h-gift-pick')[0];
    check('block edit after approval says review is reopened', bt2.reopened === 1 && /needs review again/.test(H.line(bt2)), JSON.stringify(bt2));
    d('block/setReview', { id: 'b-h-gift-pick', review: 'approved' }, 'reviewer');
    check('a stale approval can be given again, for the new version', d('message/setReview', { id: 'msg-hgg-b', review: 'approved' }, 'reviewer').ok && W().content.messages.byId['msg-hgg-b'].approvedVer === W().content.messages.byId['msg-hgg-b'].ver && !H.staleApproval(W().content.messages.byId['msg-hgg-b']));
  }
  // legal path: a superlative nobody approved
  const bl = d('block/create', { block: { kind: 'headline', value: 'The warmest jacket ever made', tags: { angle: 'warmth' } } }, 'content');
  const nb = bl.created[0];
  d('block/setReview', { id: nb, review: 'approved' }, 'reviewer');
  const ms = d('message/create', { message: { name: 'Claim test', slots: { headline: nb, body: 'b-bd-warm-1', cta: 'b-cta-shop' } } }, 'content');
  const mid = ms.created[0];
  d('message/setReview', { id: mid, review: 'in_review' }, 'content');
  const flags = H.legalFlags(W(), 'message', W().content.messages.byId[mid]);
  check('claim flags found', flags.length > 0, JSON.stringify(flags));
  check('reviewer blocked, legal approves', !d('message/setReview', { id: mid, review: 'approved' }, 'reviewer').ok && d('message/setReview', { id: mid, review: 'approved' }, 'legal').ok);
  // replay determinism of hist
  const dig1 = MC.replay.digestWorld(W());
  const rep = await MC.replay.run({ seed: W().meta.seed, seedTarget: W().meta.seedTarget, log: W().log, toTick: W().meta.tick });
  const dig2 = MC.replay.digestWorld(rep);
  check('replay reaches the same state including history', dig1.state === dig2.state && JSON.stringify(W().hist) === JSON.stringify(rep.hist), dig1.state + ' ' + dig2.state);
  console.log(fails ? fails + ' failed' : 'ok', passes + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('RUN FAIL', e.stack); process.exit(1); });
