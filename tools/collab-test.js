// Collaboration and approvals tests (Node). Usage: node tools/collab-test.js
// Covers MC.collab: comments on any object (and the message store), mentions, agent "why" answers, comment-to-edit with undo,
// the inbox (done, snooze, returns on new activity, badge), digest, approval rules with the "can they?" preview and cover,
// decision facts, "changed since", and replay of all of it.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/'));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0;
const check = (n, ok, d) => { if (!ok) { fails++; console.log('FAIL', n, d === undefined ? '' : d); } };
setTimeout(() => { console.log('FAIL timeout'); process.exit(2); }, 120000).unref();
(async () => {
  const MC = load(); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: true });
  const CB = MC.collab, W = () => MC.store.getState(), d = (t, p, by) => MC.store.dispatch({ type: t, payload: p, by });
  const camp = { kind: 'campaign', id: W().campaigns.order[0] }, seg = { kind: 'segment', id: W().segments.order[0] }, msgId = W().content.messages.order[0], msg = { kind: 'message', id: msgId };
  // mentions
  const m = CB.mentions('thanks @Priya and @marcus, @copy why? @insight @nobody');
  check('mentions: people by first name, agents by id or alias', m.people.join() === 'content,manager' && m.agents.join() === 'copy,analyst', JSON.stringify(m));
  // comments on every kind of object
  for (const o of [camp, seg, msg, { kind: 'mission', id: W().missions.order[0] }]) {
    const r = d('collab/comment', { obj: o, text: 'Looks right to me.' }, 'content');
    check('comment on ' + o.kind, r.ok, r.error);
    check('thread reads it back (' + o.kind + ')', CB.thread(W(), o).some(c => c.text === 'Looks right to me.' && c.by === 'content'));
  }
  check('message comments stay in the message', W().content.messages.byId[msgId].comments.some(c => c.text === 'Looks right to me.'));
  check('analyst cannot comment', !d('collab/comment', { obj: camp, text: 'hi' }, 'analyst').ok);
  check('empty comment refused', !d('collab/comment', { obj: camp, text: '  ' }, 'content').ok);
  check('missing object refused', !d('collab/comment', { obj: { kind: 'campaign', id: 'zzz' }, text: 'hi' }, 'content').ok);
  // agent answers why
  let r = d('collab/comment', { obj: camp, text: '@copy why did you suggest that?' }, 'manager');
  let th = CB.thread(W(), camp), ans = th.filter(c => c.by === 'agent:copy').pop();
  check('agent answers a why question in the thread', r.ok && ans && /Why:|has not touched|nothing to explain/.test(ans.text) && ans.parent === r.created[0], ans && ans.text);
  check('answer names what it is least sure about or says it did nothing', /least sure|has not touched|nothing to explain/.test(ans.text), ans.text);
  const root1 = th.filter(c => !c.parent)[0].id;
  check('reply goes under the first comment', d('collab/comment', { obj: camp, text: 'Thanks.', parent: root1 }, 'manager').ok && CB.thread(W(), camp).some(c => c.parent === root1 && c.text === 'Thanks.'));
  check('resolve and reopen', d('collab/resolve', { commentId: root1 }, 'manager').ok && CB.counts(W(), camp).open === CB.counts(W(), camp).threads - 1 && d('collab/resolve', { commentId: root1, resolved: false }, 'manager').ok);
  // comment to edit
  const before = W().campaigns.byId[camp.id].name;
  r = d('collab/comment', { obj: camp, text: '@planner please rename it to "Trail Season Launch"' }, 'manager');
  const edit = CB.thread(W(), camp).filter(c => c.edit).pop();
  check('a comment becomes a drafted change, nothing applied yet', r.ok && edit && edit.edit.status === 'pending' && W().campaigns.byId[camp.id].name === before, JSON.stringify(edit && edit.edit));
  check('a role that cannot approve cannot apply it', !d('collab/editDecision', { commentId: edit.id, op: 'approve' }, 'content').ok);
  check('approve applies it', d('collab/editDecision', { commentId: edit.id, op: 'approve' }, 'manager').ok && W().campaigns.byId[camp.id].name === 'Trail Season Launch');
  check('undo restores it', d('collab/editDecision', { commentId: edit.id, op: 'undo' }, 'manager').ok && W().campaigns.byId[camp.id].name === before);
  d('collab/comment', { obj: seg, text: 'rename this to “Cold weather hikers”' }, 'content');
  const sc = CB.thread(W(), seg).filter(c => c.id && !c.edit && c.by === 'content').pop();
  check('suggestEdit on a plain comment drafts a change', d('collab/suggestEdit', { commentId: sc.id }, 'content').ok && CB.thread(W(), seg).some(c => c.edit && c.edit.diff[0].after === 'Cold weather hikers'));
  d('collab/comment', { obj: camp, text: '@copy do something nice' }, 'manager');
  check('an unclear request gets a question, not a guess', /could not tell|I can explain/.test(CB.thread(W(), camp).filter(c => c.by === 'agent:copy').pop().text));
  // inbox
  d('collab/comment', { obj: camp, text: '@dana can you look at this?' }, 'manager');
  let ib = CB.inbox(W(), 'admin'), row = ib.rows.filter(x => x.type === 'mention')[0];
  check('a mention reaches the person', !!row, JSON.stringify(ib.rows.map(x => x.type)));
  const n0 = ib.count;
  check('done hides the row and the badge drops', d('collab/inbox', { person: 'admin', key: row.key, op: 'done' }, 'admin').ok && CB.inboxCount(W(), 'admin') === n0 - 1);
  check('a new comment brings it back', (d('collab/comment', { obj: camp, text: '@dana ping', parent: row.thread }, 'manager'), CB.inbox(W(), 'admin').rows.some(x => x.key === row.key && x.returned)));
  const row2 = CB.inbox(W(), 'admin').rows.filter(x => x.key === row.key)[0], n1 = CB.inboxCount(W(), 'admin');
  check('snooze removes it from the badge', d('collab/inbox', { person: 'admin', key: row2.key, op: 'snooze' }, 'admin').ok && CB.inboxCount(W(), 'admin') === n1 - 1 && CB.inbox(W(), 'admin').snoozed.length === 1);
  d('collab/comment', { obj: camp, text: '@dana again', parent: row.thread }, 'manager');
  check('snoozed returns on new activity', CB.inbox(W(), 'admin').rows.some(x => x.key === row2.key));
  check('undo of done (reopen) works', d('collab/inbox', { person: 'admin', key: row2.key, op: 'done' }, 'admin').ok && d('collab/inbox', { person: 'admin', key: row2.key, op: 'reopen' }, 'admin').ok && CB.inbox(W(), 'admin').rows.some(x => x.key === row2.key));
  check('you cannot change someone else\'s inbox', !d('collab/inbox', { person: 'admin', key: row2.key, op: 'done' }, 'content').ok);
  check('settings per event type remove rows', d('collab/prefs', { person: 'admin', event: 'mention', app: false }, 'admin').ok && !CB.inbox(W(), 'admin').rows.some(x => x.type === 'mention'));
  d('collab/prefs', { person: 'admin', event: 'mention', app: true }, 'admin');
  const dg = CB.digest(W(), 'admin', 'daily');
  check('digest is plain sentences', dg.lines.length >= 1 && dg.lines.every(l => /[.]$/.test(l)) && dg.sig.length > 0, dg.lines.join(' | '));
  check('digest frequency is a setting', d('collab/digest', { person: 'admin', freq: 'weekly' }, 'admin').ok && CB.digestFreq(W(), 'admin') === 'weekly' && !d('collab/digest', { person: 'admin', freq: 'hourly' }, 'admin').ok);
  // decisions and the standard
  const ds = CB.decisions(W());
  check('every decision has because, affects, cost, undo and a window', ds.length > 0 && ds.every(x => x.because !== undefined && x.affected && x.cost && x.reversible && x.reversible.window), JSON.stringify(ds.filter(x => !x.reversible).map(x => x.key)));
  check('decision keys cover asks, suggestions and reviews', ['ask', 'proposal', 'review'].every(t => ds.some(x => x.type === t)), ds.map(x => x.type).join());
  // changed since
  const dd = ds.find(x => x.obj);
  check('no "changed since" before the first look', CB.changedSince(W(), 'manager', dd) === null);
  check('seen is recorded', d('collab/seen', { person: 'manager', keys: [dd.key] }, 'manager').ok);
  d('collab/comment', { obj: dd.obj, text: 'A new thought on this.' }, 'content');
  const cs = CB.changedSince(W(), 'manager', CB.decisions(W()).find(x => x.key === dd.key));
  check('a new comment shows as changed since you looked', cs && /new comment/.test(cs.changed.join()), JSON.stringify(cs));
  check('the trail names who did what', CB.trail(W(), CB.decisions(W()).find(x => x.key === dd.key)).length >= 1);
  // rules and cover
  const prop = ds.find(x => x.type === 'proposal');
  check('no rules: anyone who can approve can', CB.canDecide(W(), 'manager', prop).ok && !CB.canDecide(W(), 'analyst', prop).ok);
  check('only an admin edits rules', !d('collab/rule', { action: 'any', channel: 'any', threshold: { kind: 'none' }, approvers: ['legal'] }, 'manager').ok);
  r = d('collab/rule', { action: 'any', channel: 'any', threshold: { kind: 'none' }, approvers: ['legal'] }, 'admin');
  check('an admin adds a rule', r.ok && CB.rules(W()).length === 1);
  check('can-they preview: named person yes, other no', CB.preview(W(), 'legal', { action: 'copy' }).ok && !CB.preview(W(), 'manager', { action: 'copy' }).ok);
  check('admin always can', CB.preview(W(), 'admin', { action: 'copy' }).ok);
  const pid = prop.id;
  check('the catalog enforces the rule on approve', /Elena|rule/.test(d('proposal/approve', { id: pid }, 'manager').error || ''), JSON.stringify(d('proposal/approve', { id: pid }, 'manager')));
  check('away needs a colleague who can approve', !d('collab/away', { person: 'legal', on: true, delegate: 'analyst' }, 'legal').ok && !d('collab/away', { person: 'legal', on: true, delegate: 'legal' }, 'legal').ok);
  check('legal goes away and manager covers', d('collab/away', { person: 'legal', on: true, delegate: 'manager' }, 'legal').ok && CB.preview(W(), 'manager', { action: 'copy' }).ok && CB.coveringFor(W(), 'manager').length === 1);
  check('back again ends cover', d('collab/away', { person: 'legal', on: false }, 'legal').ok && !CB.preview(W(), 'manager', { action: 'copy' }).ok);
  check('rule removal is admin only and works', !d('collab/ruleRemove', { id: CB.rules(W())[0].id }, 'manager').ok && d('collab/ruleRemove', { id: CB.rules(W())[0].id }, 'admin').ok && CB.rules(W()).length === 0);
  check('threshold rule matches by spend', (d('collab/rule', { action: 'spend', channel: 'any', threshold: { kind: 'spend', value: 1000 }, approvers: ['manager'] }, 'admin'), CB.preview(W(), 'content', { action: 'spend', amount: 5000 }).ok === false && CB.preview(W(), 'content', { action: 'spend', amount: 100 }).ok === false));
  // replay
  for (let i = 0; i < 30; i++) MC.engine.advance(W());
  const v = await MC.replay.verify({});
  check('replay from the log matches (comments, inbox, rules, cover)', v && v.match, JSON.stringify(v && (v.divergence || v.reason)));
  console.log(fails ? fails + ' collab checks failed' : 'collab: all checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
