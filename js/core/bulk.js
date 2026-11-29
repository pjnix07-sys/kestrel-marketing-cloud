/* Marketing Cloud - bulk actions (Phase 7 lane N4, D14): pause, resume, archive, restore, tag and approve many things at once,
   with ONE undo for the whole batch. MC.bulk + two logged catalog actions:
     bulk/apply {kind, op, ids, tag?}   kind: campaign | program | audience | content | approval
                                        op:   pause | resume | archive | restore | tag | untag | approve
     bulk/undo  {batchId}               puts every item of that batch back (items that changed since stay as they are and are named)
   Each item runs through the same catalog action a single click would (campaign/setStatus, block/archive, proposal/approve), so
   every rule that guards the single action guards the batch; items that can't change are skipped with a plain reason, never
   half-done silently. Archive and tags are view-level: world.bulk = {seq, order, batches, archived:{coll:{id:true}},
   labels:{coll:{id:[tag]}}}; archived things are hidden from lists (Show archived brings them back) and nothing else changes.
   Replay: the action log holds the ids, so the same batch is re-run in the same order and the digest (replay.js) covers world.bulk. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var C = MC.catalog;
  if (!C || typeof C.define !== 'function') return;
  var B = MC.bulk = MC.bulk || {};
  var assign = Object.assign;
  var MAX_IDS = 200, KEEP = 40, MAX_TAGS = 6;

  /* what each list can do, in the order the bar shows them */
  B.KINDS = {
    campaign: { one: 'campaign', many: 'campaigns', ops: ['pause', 'resume', 'archive', 'restore', 'tag', 'untag'] },
    program: { one: 'program', many: 'programs', ops: ['pause', 'resume', 'archive', 'restore', 'tag', 'untag'] },
    audience: { one: 'audience', many: 'audiences', ops: ['archive', 'restore', 'tag', 'untag'] },
    content: { one: 'item', many: 'items', ops: ['archive', 'restore', 'tag', 'untag'] },
    approval: { one: 'change', many: 'changes', ops: ['approve'] }
  };
  B.OP_LABEL = { pause: 'Pause', resume: 'Resume', archive: 'Archive', restore: 'Restore', tag: 'Add tag', untag: 'Remove tag', approve: 'Approve' };
  var PAST = { pause: 'Paused', resume: 'Resumed', archive: 'Archived', restore: 'Restored', tag: 'Tagged', untag: 'Untagged', approve: 'Approved' };

  function slice(world) { return world.bulk || { seq: 0, order: [], batches: {}, archived: {}, labels: {} }; }
  function plural(n, kind) { var k = B.KINDS[kind] || { one: 'item', many: 'items' }; return n + ' ' + (n === 1 ? k.one : k.many); }
  function cleanTag(t) { return typeof t === 'string' ? t.trim().replace(/\s+/g, ' ').slice(0, 24) : ''; }

  /* -------- reads (pure; safe from views and agents) -------- */
  B.state = function (world) { return slice(world); };
  B.labelsOf = function (world, coll, id) { var l = (slice(world).labels[coll] || {})[id]; return l ? l.slice() : []; };
  B.isArchived = function (world, coll, id) { return !!(slice(world).archived[coll] || {})[id]; };
  B.archivedCount = function (world, coll) { return Object.keys(slice(world).archived[coll] || {}).length; };
  B.allTags = function (world, coll) { var o = {}; var m = slice(world).labels[coll] || {}; Object.keys(m).forEach(function (id) { m[id].forEach(function (t) { o[t] = true; }); }); return Object.keys(o).sort(); };
  B.batch = function (world, id) { return slice(world).batches[id] || null; };
  B.lastBatch = function (world) { var s = slice(world); return s.order.length ? s.batches[s.order[s.order.length - 1]] : null; };

  /* which collection an id lives in, for a list kind */
  function collOf(world, kind, id) {
    if (kind === 'campaign' || kind === 'program') return world.campaigns && world.campaigns.byId[id] ? 'campaign' : null;
    if (kind === 'audience') return world.segments && world.segments.byId[id] ? 'segment' : null;
    if (kind === 'content') {
      var c = world.content || {};
      if (c.blocks && c.blocks.byId[id]) return 'block';
      if (c.messages && c.messages.byId[id]) return 'message';
    }
    return null;
  }
  function entity(world, coll, id) {
    if (coll === 'campaign') return world.campaigns.byId[id];
    if (coll === 'segment') return world.segments.byId[id];
    if (coll === 'block') return world.content.blocks.byId[id];
    if (coll === 'message') return world.content.messages.byId[id];
    return null;
  }
  function nameOf(world, coll, id) {
    var e = entity(world, coll, id);
    if (!e) return id;
    return e.name || e.title || (e.value && typeof e.value === 'string' ? e.value.slice(0, 30) : null) || id;
  }

  /* -------- writes: copy-on-write on the bulk slice only -------- */
  function put(world, patch) { world.bulk = assign({}, slice(world), patch); }
  function setFlag(world, coll, id, on) {
    var s = slice(world), a = assign({}, s.archived), m = assign({}, a[coll]);
    if (on) m[id] = true; else delete m[id];
    a[coll] = m;
    put(world, { archived: a });
  }
  function setLabels(world, coll, id, list) {
    var s = slice(world), l = assign({}, s.labels), m = assign({}, l[coll]);
    if (list && list.length) m[id] = list; else delete m[id];
    l[coll] = m;
    put(world, { labels: l });
  }

  /* one item: returns {ok, why, undo} where undo is a structured step for bulk/undo */
  function runItem(world, kind, op, id, tag, meta) {
    var coll = kind === 'approval' ? 'proposal' : collOf(world, kind, id), r;
    if (!coll) return { ok: false, why: 'it no longer exists' };
    var e = coll === 'proposal' ? (world.proposals && world.proposals.byId[id]) : entity(world, coll, id);
    if (kind === 'program' && !(e && e.program)) return { ok: false, why: 'it is not an always-on program' };
    if (op === 'pause' || op === 'resume') {
      var want = op === 'pause' ? 'paused' : 'live', from = op === 'pause' ? 'live' : 'paused';
      if (e.status !== from) return { ok: false, why: op === 'pause' ? 'it is ' + e.status + ', not live' : 'it is ' + e.status + ', not paused' };
      r = C.apply(world, { type: 'campaign/setStatus', payload: { id: id, status: want } }, meta);
      return r.ok ? { ok: true, undo: { k: 'act', actions: r.inverse } } : { ok: false, why: r.error };
    }
    if (op === 'approve') {
      var p = world.proposals && world.proposals.byId[id];
      if (!p) return { ok: false, why: 'it no longer exists' };
      if (p.risk === 'high') return { ok: false, why: 'high risk changes need two approvers, one at a time' };
      r = C.apply(world, { type: 'proposal/approve', payload: { id: id } }, meta);
      var after = world.proposals.byId[id];
      if (!r.ok) return { ok: false, why: r.error };
      if (!after || (after.status !== 'applied' && after.status !== 'auto')) return { ok: false, why: p.risk === 'high' ? 'high risk changes need two approvers, one at a time' : 'it did not apply' };
      return { ok: true, undo: { k: 'act', actions: [{ type: 'proposal/undo', payload: { id: id } }] } };
    }
    if (op === 'archive' || op === 'restore') {
      var on = op === 'archive';
      if (coll === 'block') {
        if (!!e.archived === on) return { ok: false, why: on ? 'it is already archived' : 'it is not archived' };
        r = C.apply(world, { type: 'block/archive', payload: { id: id, archived: on } }, meta);
        return r.ok ? { ok: true, undo: { k: 'act', actions: r.inverse } } : { ok: false, why: r.error };
      }
      if (B.isArchived(world, coll, id) === on) return { ok: false, why: on ? 'it is already archived' : 'it is not archived' };
      if (on && coll === 'campaign' && (e.status === 'live' || e.status === 'scheduled')) return { ok: false, why: 'it is ' + e.status + ', pause or end it first' };
      if (on && coll === 'segment') {
        var users = (world.campaigns.order || []).map(function (cid) { return world.campaigns.byId[cid]; }).filter(function (c) { return c && c.segmentId === id && (c.status === 'live' || c.status === 'scheduled' || c.status === 'paused'); });
        if (users.length) return { ok: false, why: 'it is used by ' + users[0].name };
      }
      setFlag(world, coll, id, on);
      return { ok: true, undo: { k: 'flag', coll: coll, id: id, was: !on } };
    }
    if (op === 'tag' || op === 'untag') {
      var cur = B.labelsOf(world, coll, id), has = cur.indexOf(tag) >= 0;
      if (op === 'tag') {
        if (has) return { ok: false, why: 'it already has that tag' };
        if (cur.length >= MAX_TAGS) return { ok: false, why: 'it already has ' + MAX_TAGS + ' tags' };
        setLabels(world, coll, id, cur.concat([tag]).sort());
      } else {
        if (!has) return { ok: false, why: 'it does not have that tag' };
        setLabels(world, coll, id, cur.filter(function (t) { return t !== tag; }));
      }
      return { ok: true, undo: { k: 'labels', coll: coll, id: id, was: cur } };
    }
    return { ok: false, why: 'unknown action' };
  }

  function sentence(op, kind, n, tag) {
    var base = PAST[op] + ' ' + plural(n, kind);
    return op === 'tag' || op === 'untag' ? base + ' with “' + tag + '”' : base;
  }

  C.define('bulk/apply', {
    by: ['user'],
    label: 'Change several at once',
    validate: function (world, p, ctx) {
      var k = B.KINDS[p && p.kind];
      if (!k) return 'Choose what to change.';
      if (k.ops.indexOf(p.op) < 0) return 'You can’t ' + String(p.op) + ' ' + k.many + ' here.';
      if (!Array.isArray(p.ids) || !p.ids.length) return 'Select at least one ' + k.one + ' first.';
      if (p.ids.length > MAX_IDS) return 'Select up to ' + MAX_IDS + ' at a time.';
      if ((p.op === 'tag' || p.op === 'untag') && !cleanTag(p.tag)) return 'Type a tag first.';
      if (p.op === 'approve' && ctx.user && C.can && !C.can(ctx.by, 'approve')) return 'Your role can’t approve changes.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var tag = cleanTag(p.tag), meta = { origin: ctx.origin, tick: ctx.tick, by: ctx.by, note: ctx.note };
      var seen = {}, ids = p.ids.filter(function (id) { if (seen[id]) return false; seen[id] = true; return true; });
      var done = [], skipped = [], undo = [];
      ids.forEach(function (id) {
        var r = runItem(world, p.kind, p.op, id, tag, meta);
        if (r.ok) { done.push(id); undo.push(r.undo); }
        else skipped.push({ id: id, name: p.kind === 'approval' ? ((world.proposals.byId[id] || {}).title || id) : (collOf(world, p.kind, id) ? nameOf(world, collOf(world, p.kind, id), id) : id), why: r.why });
      });
      if (!done.length) return 'Nothing changed: ' + (skipped[0] ? skipped[0].name + ' ' + skipped[0].why : 'nothing was selected') + (skipped.length > 1 ? ' (and ' + (skipped.length - 1) + ' more)' : '') + '.';
      var s = slice(world), n = s.seq + 1, bid = 'bk-' + n;
      var batch = { id: bid, kind: p.kind, op: p.op, tag: tag || null, tick: ctx.tick, by: ctx.by || null, text: sentence(p.op, p.kind, done.length, tag), done: done, skipped: skipped, undo: undo, undone: false };
      var batches = assign({}, s.batches), order = s.order.concat([bid]);
      batches[bid] = batch;
      while (order.length > KEEP) { delete batches[order.shift()]; }
      put(world, { seq: n, order: order, batches: batches });
      C.addFeed(world, { tick: ctx.tick, kind: 'user', text: 'You ' + batch.text.charAt(0).toLowerCase() + batch.text.slice(1) + (skipped.length ? ' (' + skipped.length + ' skipped)' : ''), tone: 'neutral', by: ctx.by || undefined });
      ctx.info = { batchId: bid, text: batch.text, done: done.length, skipped: skipped };
    },
    inverse: function () { return []; },   // the whole batch is undone with bulk/undo
    describe: function (world, p) { var ids = Array.isArray(p.ids) ? p.ids : []; return 'You ' + String(B.OP_LABEL[p.op] || p.op).toLowerCase() + ' ' + plural(ids.length, p.kind); }
  });

  C.define('bulk/undo', {
    by: ['user'],
    label: 'Undo a batch',
    validate: function (world, p) {
      var b = p && B.batch(world, p.batchId);
      if (!b) return 'That batch is no longer on the undo list.';
      if (b.undone) return 'That batch was already undone.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var b = B.batch(world, p.batchId), meta = { origin: ctx.origin, tick: ctx.tick, by: ctx.by, note: ctx.note }, back = 0, stuck = [];
      for (var i = b.undo.length - 1; i >= 0; i--) {
        var u = b.undo[i], ok = true;
        if (u.k === 'flag') setFlag(world, u.coll, u.id, u.was);
        else if (u.k === 'labels') setLabels(world, u.coll, u.id, u.was);
        else if (u.k === 'act') { (u.actions || []).forEach(function (a) { var r = C.apply(world, a, meta); if (!r.ok) { ok = false; stuck.push(b.done[i]); } }); }
        if (ok) back++;
      }
      if (!back) return 'Nothing could be put back: it changed again after the batch.';
      var s = slice(world), batches = assign({}, s.batches);
      batches[b.id] = assign({}, b, { undone: true, undoneTick: ctx.tick, notRestored: stuck.length });
      put(world, { batches: batches });
      C.addFeed(world, { tick: ctx.tick, kind: 'undone', text: 'You undid: ' + b.text.charAt(0).toLowerCase() + b.text.slice(1) + (stuck.length ? ' (' + stuck.length + ' had changed since and stayed as they are)' : ''), tone: 'neutral', by: ctx.by || undefined });
      ctx.info = { restored: back, stuck: stuck.length };
    },
    inverse: function () { return []; },
    describe: function (world, p) { var b = B.batch(world, p.batchId); return 'You undid: ' + (b ? b.text : 'a batch'); }
  });
})();
