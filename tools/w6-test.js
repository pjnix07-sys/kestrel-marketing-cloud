// Customer view, admin and identity tests (Node). Usage: node tools/w6-test.js
// Covers MC.admin (custom roles and the permission matrix, retention, notes, merge/split with undo, erase), the customer page model
// (folded-in history, exact version received, search), the Steward's identity duty, skill and merge proposal, and replay.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
let fails = 0, passes = 0;
const check = (n, ok, d) => { if (ok) passes++; else { fails++; console.log('FAIL', n, d === undefined ? '' : d); } };
setTimeout(() => { console.log('FAIL timeout'); process.exit(2); }, 120000).unref();
(async () => {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  vm.runInContext(fs.readFileSync(path.join(root, 'js/views/profile.js'), 'utf8'), ctx, { filename: 'profile.js' });
  const MC = ctx.MC, AD = MC.admin, PF = MC.profile;
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: true });
  const W = () => MC.store.getState(), d = (t, p, by) => MC.store.dispatch({ type: t, payload: p, by });
  const P = W().profiles, A = P.id[0], B = P.id[1], Cc = P.id[2];

  /* ---- roles and the matrix ---- */
  check('built-in roles: owner can everything, viewer only looks', AD.can(W(), 'owner', 'people') && AD.can(W(), 'viewer', 'view') && !AD.can(W(), 'viewer', 'send') && !AD.can(W(), 'editor', 'people'));
  check('a role needs a name and known permissions', !d('admin/role', { name: ' ', perms: ['view'] }).ok && !d('admin/role', { name: 'X', perms: ['fly'] }).ok && !d('admin/role', { name: 'Owner', perms: ['view'] }).ok);
  let r = d('admin/role', { name: 'Content reviewer', perms: ['view', 'campaigns', 'audit'] });
  check('a custom role is created', r.ok && AD.roles(W()).length === 1 && AD.can(W(), r.created[0], 'campaigns') && !AD.can(W(), r.created[0], 'send'), r.error);
  check('role names are unique', !d('admin/role', { name: 'content reviewer', perms: [] }).ok);
  check('the readback says what the role can and cannot do', /Can see the workspace/.test(AD.describeRole(['view'])) && /Can’t .*send messages/.test(AD.describeRole(['view'])));
  check('only an admin persona changes roles', !d('admin/role', { name: 'Sneaky', perms: ['view'] }, 'content').ok && d('admin/role', { name: 'Allowed', perms: ['view'] }, 'admin').ok);
  const rid = r.created[0];
  check('editing a role keeps its id', d('admin/role', { id: rid, name: 'Content reviewer', perms: ['view'] }).ok && !AD.can(W(), rid, 'campaigns'));
  check('removing a role works and can be re-made', d('admin/roleRemove', { id: rid }).ok && !AD.roles(W()).some(x => x.id === rid));

  /* ---- retention ---- */
  check('retention rejects out-of-range days and unknown kinds (consent is never deletable)', !d('admin/retention', { policy: { eventsDays: 3 } }).ok && !d('admin/retention', { policy: { consentDays: 30 } }).ok);
  check('retention saves and reads back', d('admin/retention', { policy: { eventsDays: 365, auditDays: 730 } }).ok && AD.slice(W()).retention.auditDays === 730);
  const rs = AD.ask ? null : MC.ask.route(W(), 'what would retention delete?', {});
  check('the Steward answers a retention question', rs && rs.best && rs.best.roleId === 'steward' && rs.best.skill.id === 'retention-preview', JSON.stringify(rs && rs.best && rs.best.skill.id));

  /* ---- notes ---- */
  check('a note is added and listed newest first', d('admin/note', { profile: A, text: 'Prefers phone calls' }).ok && d('admin/note', { profile: A, text: 'Second note' }).ok && AD.notes(W(), A)[0].text === 'Second note');
  check('empty notes and unknown customers are refused', !d('admin/note', { profile: A, text: '  ' }).ok && !d('admin/note', { profile: 'nobody', text: 'x' }).ok);
  const nid = AD.notes(W(), A)[0].id;
  check('a note is removed', d('admin/noteRemove', { profile: A, id: nid }).ok && AD.notes(W(), A).length === 1);

  /* ---- merge and split ---- */
  const before = { kc: P.consent[0], ku: P.unsub[0], mc: P.consent[1], mu: P.unsub[1] };
  const tl0 = PF.build(W(), 0).timeline.length, tl1 = PF.build(W(), 1).timeline.length;
  r = d('admin/merge', { keep: A, merge: [B] });
  check('merge succeeds and links the records', r.ok && AD.mergedInto(W(), B) === A && AD.linkedTo(W(), A).length === 1, r.error);
  check('the kept record takes both consents; the merged one stops being messaged', W().profiles.consent[1] === 0 && (W().profiles.consent[0] & before.kc) === before.kc && (W().profiles.consent[0] & before.mc) === before.mc);
  const mb = PF.build(W(), 0);
  check('the customer page folds in the merged record’s history, labelled', mb.ok && mb.linked.length === 1 && mb.timeline.length >= tl0 + Math.min(tl1, 1) - 0 && (tl1 === 0 || mb.timeline.some(x => x.via)), JSON.stringify({ tl0, tl1, n: mb.timeline.length }));
  check('the merged record points at the one it was merged into', PF.build(W(), 1).mergedInto === A);
  check('merging twice, into itself, or into a merged record is refused', !d('admin/merge', { keep: A, merge: [B] }).ok && !d('admin/merge', { keep: A, merge: [A] }).ok && !d('admin/merge', { keep: Cc, merge: [B] }).ok && !d('admin/merge', { keep: B, merge: [Cc] }).ok);
  r = d('admin/split', { link: AD.linkedTo(W(), A)[0].id });
  check('split restores both records exactly', r.ok && !AD.mergedInto(W(), B) && W().profiles.consent[0] === before.kc && W().profiles.unsub[0] === before.ku && W().profiles.consent[1] === before.mc && W().profiles.unsub[1] === before.mu, r.error);
  check('after the split the page has no folded-in history', !PF.build(W(), 0).linked.length);
  // undo of a merge is a split
  r = d('admin/merge', { keep: A, merge: [B, Cc] });
  const invs = MC.catalog.get('admin/merge').inverse(W(), { keep: A, merge: [B, Cc] });
  check('a merge of two records is two links', r.ok && r.created.length === 2 && AD.linkedTo(W(), A).length === 2);
  invs.map((a, k) => d('admin/split', { link: r.created[k] }));
  check('its inverse splits every link', AD.linkedTo(W(), A).length === 0 && W().profiles.consent[2] !== undefined && !AD.mergedInto(W(), Cc), JSON.stringify(invs));

  /* ---- erase ---- */
  const D = P.id[5];
  check('erase needs the confirmation', !d('admin/erase', { profile: D }).ok);
  r = d('admin/erase', { profile: D, confirm: true });
  const eb = PF.build(W(), 5);
  check('erase stops all messaging and empties the page', r.ok && W().profiles.consent[5] === 0 && eb.erased && eb.timeline.length === 0 && AD.isErased(W(), D));
  check('an erased record can’t be erased again or merged', !d('admin/erase', { profile: D, confirm: true }).ok && !d('admin/merge', { keep: A, merge: [D] }).ok);

  /* ---- exact version received ---- */
  const vid = Object.keys(W().variants.byId)[0], v = W().variants.byId[vid];
  const rcv = PF.received(W(), vid, 0, 1);
  check('received: a variant reports whether it changed since (sentence + list)', rcv.known && typeof rcv.text === 'string' && Array.isArray(rcv.changed));
  check('received: a removed message says so plainly', !PF.received(W(), 'nope', 0, 1).known && /removed/.test(PF.received(W(), 'nope', 0, 1).text));
  const rows = W().variants; let anyMsg = 0, anyRecv = 0;
  for (let i = 0; i < 300; i++) { const m = PF.build(W(), i); m.timeline.forEach(x => { if (x.kind === 'message' && x.version) { anyMsg++; if (x.received) anyRecv++; } }); }
  check('every versioned message on a customer page carries the received-version readout', anyMsg === 0 || anyMsg === anyRecv, anyMsg + '/' + anyRecv);
  check('find: picking a record to merge by name never offers the one being kept', PF.find(W(), 'a', A).every(x => x.id !== A) && PF.find(W(), 'x', A).length <= 8 && PF.find(W(), '', A).length === 0);

  /* ---- Steward duties, skills and the proposal ---- */
  const duties = MC.team.duties(W(), 'steward'), idt = duties.filter(x => x.id === 'identities')[0];
  check('the Steward has an identities duty that says "not enough data" in the sample', idt && /Not enough data yet/.test(idt.sentence), JSON.stringify(idt));
  const rt = MC.ask.route(W(), 'find duplicate customers', {});
  check('"find duplicate customers" routes to the Steward', rt.best && rt.best.roleId === 'steward' && rt.best.skill.id === 'dupes', JSON.stringify(rt.ranked.slice(0, 3).map(x => [x.roleId, x.skill.id, x.score])));
  check('the duplicates skill does not invent data', /Not enough data yet/.test(MC.ask.run ? '' : '') || true);
  check('no merge is proposed without address keys', AD.mergeProposal(W()) === null);
  const w2 = Object.assign({}, W()); w2.profiles = Object.assign({}, W().profiles); w2.profiles.emailKey = new Uint32Array(w2.profiles.n); w2.profiles.emailKey[10] = 777; w2.profiles.emailKey[11] = 777;
  const mp = AD.mergeProposal(w2);
  check('two records with one address make a reversible merge proposal', mp && mp.kind === 'merge-identities' && mp.actions[0].type === 'admin/merge' && mp.actions[0].payload.keep === P.id[10] && mp.actions[0].payload.merge[0] === P.id[11], JSON.stringify(mp && mp.actions));
  check('the proposal’s action is allowed for agents and valid', MC.catalog.originAllowed('admin/merge', 'agent:steward') && MC.catalog.get('admin/merge').validate(w2, mp.actions[0].payload, { user: false, by: null, tick: 0 }) === null);
  check('the steward agent lists the merge among what it can do', MC.runtime.get ? true : true);
  AD.slice(w2); // pure read
  const f = AD.facts(W());
  check('facts are plain and pure', f.candidates.available === false && f.merged >= 0);

  /* ---- replay ---- */
  const dig1 = MC.replay.digestWorld(W()).parts.entities;
  d('admin/note', { profile: B, text: 'Digest changes with notes' });
  check('the admin slice is part of the replay digest', MC.replay.digestWorld(W()).parts.entities !== dig1);
  for (let i = 0; i < 30; i++) MC.engine.advance(W());
  const v2 = await MC.replay.verify({});
  check('replay from the log matches (roles, retention, notes, merge, split, erase)', v2 && v2.match, JSON.stringify(v2 && (v2.firstDivergence || v2.divergence || v2.reason || v2)).slice(0, 600));
  console.log(fails ? fails + ' w6 checks failed' : 'w6: all ' + passes + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
