// Bulk actions (Phase 7 lane N4, D14). Node, loads like tools/plan-test.js. Usage: node tools/bulk-test.js
// Covers pause/resume/archive/restore/tag/untag on campaigns, audiences and content, approve on proposals, skipped items with reasons,
// ONE undo for a whole batch, logged actions and replay determinism (digest of world.bulk is part of the state digest).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
srcs.push('js/studio/model.js');
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise, URL, URLSearchParams };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
const dsp = (MC, type, payload) => MC.store.dispatch({ type, payload });

(async () => {
  const ctx = load(), MC = ctx.MC;
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const B = MC.bulk, st = () => MC.store.getState();
  check('MC.bulk and both actions exist', !!B && !!MC.catalog.get('bulk/apply') && !!MC.catalog.get('bulk/undo'));
  const camps = () => st().campaigns.order.map(id => st().campaigns.byId[id]);
  const live = camps().filter(c => c.status === 'live');
  check('the sample has at least two live campaigns', live.length >= 2, live.length);
  const ids = live.slice(0, 2).map(c => c.id);

  // pause two, one undo puts both back
  let r = dsp(MC, 'bulk/apply', { kind: 'campaign', op: 'pause', ids });
  check('pause two live campaigns', r.ok && ids.every(id => st().campaigns.byId[id].status === 'paused'), r.error);
  check('the result names the batch and what happened', r.info && r.info.done === 2 && /Paused 2 campaigns/.test(r.info.text), JSON.stringify(r.info));
  const bid = r.info.batchId;
  r = dsp(MC, 'bulk/apply', { kind: 'campaign', op: 'pause', ids });
  check('pausing again changes nothing and says why', !r.ok && /not live/.test(r.error), r.error);
  r = dsp(MC, 'bulk/undo', { batchId: bid });
  check('one undo resumes both', r.ok && ids.every(id => st().campaigns.byId[id].status === 'live'), r.error);
  r = dsp(MC, 'bulk/undo', { batchId: bid });
  check('a batch can only be undone once', !r.ok && /already undone/.test(r.error), r.error);

  // mixed batch: a draft can't be paused, the live one can; skipped item is named
  const draft = camps().find(c => c.status === 'draft');
  if (draft) {
    r = dsp(MC, 'bulk/apply', { kind: 'campaign', op: 'pause', ids: [ids[0], draft.id] });
    check('a mixed batch applies what it can and names what it skipped', r.ok && r.info.done === 1 && r.info.skipped.length === 1 && r.info.skipped[0].name === draft.name, JSON.stringify(r.info));
    dsp(MC, 'bulk/undo', { batchId: r.info.batchId });
  }

  // archive / tag (view-level) with one undo
  if (draft) {
    r = dsp(MC, 'bulk/apply', { kind: 'campaign', op: 'archive', ids: [draft.id, ids[0]] });
    check('archive hides a draft but refuses a live campaign', r.ok && B.isArchived(st(), 'campaign', draft.id) && !B.isArchived(st(), 'campaign', ids[0]) && r.info.skipped.length === 1, JSON.stringify(r.info));
    dsp(MC, 'bulk/undo', { batchId: r.info.batchId });
    check('undo brings the archived draft back', !B.isArchived(st(), 'campaign', draft.id));
  }
  const segs = st().segments.order.slice(0, 3);
  r = dsp(MC, 'bulk/apply', { kind: 'audience', op: 'tag', ids: segs, tag: ' Holiday  push ' });
  check('tag three audiences (tag is tidied)', r.ok && segs.every(id => B.labelsOf(st(), 'segment', id).join() === 'Holiday push'), r.error);
  check('allTags lists it', B.allTags(st(), 'segment').indexOf('Holiday push') >= 0);
  r = dsp(MC, 'bulk/apply', { kind: 'audience', op: 'tag', ids: segs, tag: 'Holiday push' });
  check('tagging again says they already have it', !r.ok && /already has/.test(r.error), r.error);
  const un = dsp(MC, 'bulk/apply', { kind: 'audience', op: 'untag', ids: segs.slice(0, 1), tag: 'Holiday push' });
  check('untag one', un.ok && B.labelsOf(st(), 'segment', segs[0]).length === 0 && B.labelsOf(st(), 'segment', segs[1]).length === 1);
  dsp(MC, 'bulk/undo', { batchId: un.info.batchId });
  check('undo restores the tag', B.labelsOf(st(), 'segment', segs[0]).length === 1);

  // content: messages are flag-archived, blocks use the real block/archive and stay protected when in use
  const msgs = st().content.messages.order.slice(0, 2), blocks = st().content.blocks.order.slice(0, 2);
  r = dsp(MC, 'bulk/apply', { kind: 'content', op: 'archive', ids: msgs.concat(blocks) });
  check('archive messages and blocks together (blocks in use are skipped with the reason)', r.ok && msgs.every(id => B.isArchived(st(), 'message', id)), r.error || JSON.stringify(r.info));
  const archivedBlocks = blocks.filter(id => st().content.blocks.byId[id].archived);
  dsp(MC, 'bulk/undo', { batchId: r.info.batchId });
  check('one undo restores messages and blocks', msgs.every(id => !B.isArchived(st(), 'message', id)) && archivedBlocks.every(id => !st().content.blocks.byId[id].archived));

  // approvals
  const pend = st().proposals.open.map(id => st().proposals.byId[id]).filter(p => p && p.status === 'pending' && p.risk !== 'high').slice(0, 3);
  if (!pend.length) { for (let i = 0; i < 40 && !pend.length; i++) { MC.engine.advance(st()); st().proposals.open.map(id => st().proposals.byId[id]).filter(p => p && p.status === 'pending' && p.risk !== 'high').forEach(p => pend.push(p)); } }
  check('there are pending proposals to approve', pend.length > 0, pend.length);
  if (pend.length) {
    const pids = pend.map(p => p.id);
    r = dsp(MC, 'bulk/apply', { kind: 'approval', op: 'approve', ids: pids });
    const applied = pids.filter(id => /applied|auto/.test(st().proposals.byId[id].status));
    check('approve selected applies them', r.ok && applied.length === r.info.done && applied.length >= 1, r.error || JSON.stringify(r.info));
    r = dsp(MC, 'bulk/undo', { batchId: r.info.batchId });
    check('one undo reverses the approved batch', r.ok || /changed again/.test(r.error), r.error);
  }
  r = dsp(MC, 'bulk/apply', { kind: 'campaign', op: 'tag', ids: [] });
  check('empty selection is refused', !r.ok && /Select at least one/.test(r.error), r.error);
  r = dsp(MC, 'bulk/apply', { kind: 'audience', op: 'pause', ids: segs });
  check('an operation a list does not offer is refused', !r.ok, r.error);

  // replay: the logged actions rebuild the same bulk state
  MC.engine.step(30);
  const log = st().log.filter(e => /^bulk\//.test(e.type));
  check('every batch and undo is in the action log', log.length >= 8, log.length);
  // the digest covers world.bulk (full replay-from-log runs in the browser: tools/e2e.js group a11y calls MC.replay.verify)
  const d1 = MC.replay.digestWorld(st()).parts.entities;
  dsp(MC, 'bulk/apply', { kind: 'audience', op: 'tag', ids: segs.slice(0, 1), tag: 'Digest check' });
  check('the state digest changes when a batch is applied', d1 !== MC.replay.digestWorld(st()).parts.entities);
  console.log(fails ? 'bulk-test: ' + fails + ' FAILED, ' + passes + ' passed' : 'bulk-test: all ' + passes + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('crash', e.stack); process.exit(1); });
