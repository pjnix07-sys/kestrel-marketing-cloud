/* Marketing Cloud - MC.history: version history and the content review workflow (Phase 5, lane K).

   Version history (D8). Every catalog action that changes a campaign, journey, program, audience, offer, landing page,
   message or content block is noted in world.hist as it is applied: who (a person or an agent), when, what changed
   (readable before and after), and the inverse that puts it back. It is derived from the same action log, so replay
   rebuilds it exactly. Restore is a normal logged action (history/restore) that applies the stored inverse as a new
   change: history is never rewritten.

   Review workflow. Comments on a message are threaded and logged (message/comment, message/resolveComment). The review
   queue is every message and block waiting for review, with the Legal path when the copy makes a claim nobody has
   approved. Approvals shows this queue next to agent proposals; there is no second system.

   world.hist = { n, entries: [ { id, tick, by, type, kind, eid, facet, ref, text, note, changes:[{key,label,a,b}], inv, restoreOf } ] }
   kind is campaign | variant | audience | offer | page | block | message; facet marks journey / program changes on a campaign. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var H = MC.history = MC.history || {};
  var assign = Object.assign;

  var MAX_ENTRIES = 500, INV_MAX = 3000, VAL_MAX = 240, MAX_CHANGES = 8;
  var IGNORE = { ver: 1, updatedBy: 1, updatedTick: 1, history: 1, createdTick: 1, createdBy: 1, count: 1, countDay: 1, countHist: 1,
    predicted: 1, comments: 1, pendingShare: 1, stats: 1, enrolled: 1 };
  // Actions that change nothing the timeline cares about, or that change every tick.
  var SKIP = { 'campaign/setReadiness': 1, 'links/setConvention': 1 };
  var ALWAYS = { 'message/setReview': 1, 'block/setReview': 1, 'message/comment': 1, 'message/resolveComment': 1, 'variant/setReview': 1 };

  function C() { return MC.catalog; }
  function U() { return MC.util; }
  function K() { return MC.content; }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function clip(s, n) { s = String(s === undefined || s === null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }

  /* ---------------- what an action touches ---------------- */
  var KINDS = { campaign: 'campaign', variant: 'variant', segment: 'audience', offer: 'offer', landing: 'page', block: 'block', message: 'message' };
  H.KIND_LABEL = { campaign: 'Campaign', variant: 'Channel version', audience: 'Audience', offer: 'Offer', page: 'Landing page', block: 'Content block', message: 'Message' };
  var CREATES = { 'campaign/create': 1, 'variant/create': 1, 'segment/create': 1, 'segment/createStatic': 1, 'offer/create': 1, 'landing/create': 1, 'block/create': 1, 'message/create': 1 };

  function classify(type, p) {
    var m = /^([a-z]+)\/(.+)$/.exec(type);
    if (!m || !KINDS[m[1]] || SKIP[type]) return null;
    var kind = KINDS[m[1]], id = null, facet = null;
    if (CREATES[type]) id = null;
    else if (isObj(p) && typeof p.id === 'string') id = p.id;
    if (!CREATES[type] && !id) return null;
    if (type === 'campaign/setJourney') facet = 'journey';
    else if (type === 'campaign/setProgram') facet = 'program';
    return { kind: kind, id: id, facet: facet };
  }

  function getEnt(w, kind, id) {
    if (!w || !id) return null;
    switch (kind) {
      case 'campaign': return (w.campaigns && w.campaigns.byId[id]) || null;
      case 'variant': return (w.variants && w.variants.byId[id]) || null;
      case 'audience': return (w.segments && w.segments.byId[id]) || null;
      case 'offer': return (w.offers && w.offers.byId && w.offers.byId[id]) || null;
      case 'page': return (MC.landing && MC.landing.page) ? MC.landing.page(w, id) : null;
      case 'block': return K() ? K().block(w, id) : null;
      case 'message': return K() ? K().message(w, id) : null;
    }
    return null;
  }
  H.entity = getEnt;
  function nameOf(w, kind, e) {
    if (!e) return '';
    if (kind === 'block') return K() ? '“' + clip(K().textOf(e), 48) + '”' : e.id;
    return e.name || e.title || e.label || e.id;
  }
  H.nameOf = function (w, kind, id) { var e = getEnt(w, kind, id); return e ? nameOf(w, kind, e) : id; };

  /* ---------------- readable values ---------------- */
  var LABELS = { name: 'Name', title: 'Title', slug: 'Address', status: 'Status', review: 'Review', segmentId: 'Audience', messageId: 'Message', campaignId: 'Campaign',
    startTick: 'Starts', endTick: 'Ends', sendHour: 'Send time', budget: 'Budget', goal: 'Goal', alloc: 'Traffic split', channels: 'Channels', offer: 'Offer',
    offerId: 'Offer', tone: 'Tone', rule: 'Who is in it', journey: 'Journey', value: 'Wording', blocks: 'Page content', steps: 'Steps', capPerDay: 'Daily cap',
    cap: 'Daily cap', holdoutPct: 'Holdout', exitOnOrder: 'Leave on order', published: 'Published', archived: 'Archived', retired: 'Retired',
    productFocus: 'Product', fields: 'Wording', program: 'Program', include: 'Extra audiences', suppress: 'Excluded audiences', share: 'Share' };
  function humanize(k) {
    var s = String(k).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function label(k) { return LABELS[k] || humanize(k); }
  var ID_STORES = [['campaigns', 'name'], ['segments', 'name'], ['variants', 'name']];
  function resolveId(w, v) {
    if (typeof v !== 'string' || v.length > 40) return null;
    var i, s;
    for (i = 0; i < ID_STORES.length; i++) { s = w[ID_STORES[i][0]]; if (s && s.byId && s.byId[v]) return s.byId[v][ID_STORES[i][1]] || null; }
    if (w.offers && w.offers.byId && w.offers.byId[v]) return w.offers.byId[v].name || null;
    if (K()) {
      var m = K().message(w, v); if (m) return m.name;
      var b = K().block(w, v); if (b) return '“' + clip(K().textOf(b), 40) + '”';
    }
    if (MC.landing && MC.landing.page) { var pg = MC.landing.page(w, v); if (pg) return pg.title; }
    return null;
  }
  function blockSummary(b) {
    if (!isObj(b)) return String(b);
    var t = b.headline || b.title || b.text || b.sub || (b.cta && b.cta.label) || (b.items && b.items.length && (b.items.length + ' items')) || '';
    return (b.type || 'block') + (t ? ': ' + clip(t, 40) : '');
  }
  function stepLabel(s) {
    if (!isObj(s)) return String(s);
    var t = s.label || s.type || s.id;
    if (s.type === 'wait' && isNum(s.waitH)) t = 'Wait ' + (s.waitH % 24 === 0 ? (s.waitH / 24) + (s.waitH === 24 ? ' day' : ' days') : s.waitH + ' h');
    else if (s.type === 'send' && s.channel) t = (MC.CH && MC.CH.LABEL && MC.CH.LABEL[s.channel] || s.channel) + (s.label && s.label !== s.type ? ': ' + s.label : '');
    return t;
  }
  function show(w, kind, key, v) {
    if (v === undefined || v === null) return 'None';
    if (typeof v === 'boolean') return v ? 'Yes' : 'No';
    if (typeof v === 'number') {
      if (/Tick$/.test(key) && MC.fmt && MC.fmt.stamp) return MC.fmt.stamp(v);
      if (/budget/i.test(key) && MC.fmt && MC.fmt.money) return MC.fmt.money(v);
      return String(Math.round(v * 1000) / 1000);
    }
    if (typeof v === 'string') { var n = resolveId(w, v); return clip(n || v, VAL_MAX); }
    if (Array.isArray(v)) {
      if (!v.length) return 'None';
      if (key === 'blocks' && kind === 'page') return clip(v.map(blockSummary).join(' / '), VAL_MAX * 2);
      if (key === 'steps') return clip(v.map(stepLabel).join(' → '), VAL_MAX * 2);
      return clip(v.map(function (x) { return isObj(x) ? (x.name || x.label || x.id || JSON.stringify(x)) : show(w, kind, key, x); }).join(', '), VAL_MAX);
    }
    if (isObj(v)) {
      if (key === 'journey') return v.steps ? show(w, kind, 'steps', v.steps) + (v.exitOnOrder ? ' (leaves on order)' : '') : 'journey';
      if (key === 'rule' && MC.segments && MC.segments.describe) { try { return clip(MC.segments.describe(v, w), VAL_MAX); } catch (e) { /* fall through */ } }
      if (kind === 'block' && key === 'value') return clip(K() ? K().textOf({ kind: 'text', value: v }) || JSON.stringify(v) : JSON.stringify(v), VAL_MAX);
      return clip(JSON.stringify(v), VAL_MAX);
    }
    return clip(v, VAL_MAX);
  }
  function blockValueText(w, kind, v) {
    if (typeof v === 'string') return v;
    if (isObj(v)) return v.text || v.short || v.label || v.name || v.imageId || v.productId || JSON.stringify(v);
    return String(v);
  }
  var CUSTOM_WHOLE = { journey: 1, rule: 1, blocks: 1, steps: 1, value: 1 };
  function pushChange(out, w, kind, key, lab, a, b) {
    var sa, sb;
    if (kind === 'block' && key === 'value') { sa = clip(blockValueText(w, kind, a), VAL_MAX * 2); sb = clip(blockValueText(w, kind, b), VAL_MAX * 2); }
    else { sa = show(w, kind, key, a); sb = show(w, kind, key, b); }
    if (sa === sb) sb = sb + ' (details changed)';
    out.push({ key: key, label: lab, a: sa, b: sb });
  }
  function diffEnts(w, kind, a, b) {
    var out = [], keys = {}, i;
    Object.keys(a || {}).forEach(function (k) { keys[k] = 1; });
    Object.keys(b || {}).forEach(function (k) { keys[k] = 1; });
    sortedKeys(keys).forEach(function (k) {
      if (IGNORE[k]) return;
      var x = a ? a[k] : undefined, y = b ? b[k] : undefined;
      if (U().canon(x) === U().canon(y)) return;
      if (isObj(x) && isObj(y) && !CUSTOM_WHOLE[k] && Object.keys(x).length + Object.keys(y).length <= 24) {
        var sub = {};
        Object.keys(x).forEach(function (s) { sub[s] = 1; }); Object.keys(y).forEach(function (s) { sub[s] = 1; });
        sortedKeys(sub).forEach(function (s) {
          if (U().canon(x[s]) === U().canon(y[s])) return;
          var slot = k === 'slots';
          pushChange(out, w, kind, s, slot ? label(s) : label(k) + ': ' + humanize(s).toLowerCase(), x[s], y[s]);
        });
        return;
      }
      pushChange(out, w, kind, k, label(k), x, y);
    });
    return out.slice(0, MAX_CHANGES);
  }

  /* ---------------- recording (called from MC.catalog.apply) ---------------- */
  function actorOf(ctx) { return ctx.user ? (ctx.by || 'user') : ctx.origin; }
  var restoring = null;

  H.begin = function (world, action, ctx) {
    var type = action.type, p = action.payload || {}, c = classify(type, p);
    if (!c) return null;
    var def = C().get(type), text = null;
    try { text = def && def.describe ? def.describe(world, p) : null; } catch (e) { text = null; }
    return { c: c, type: type, p: p, before: c.id ? getEnt(world, c.kind, c.id) : null, text: text };
  };
  H.end = function (world, tok, ctx, inv) {
    var c = tok.c, id = c.id || (ctx.created && ctx.created[0]) || null, after = id ? getEnt(world, c.kind, id) : null;
    if (!id || !after && !CREATES[tok.type] && !/\/remove$/.test(tok.type)) return;
    var created = !!CREATES[tok.type];
    var changes = created || !after ? [] : diffEnts(world, c.kind, tok.before, after);
    var always = !!ALWAYS[tok.type] || created || /\/remove$/.test(tok.type);
    if (!changes.length && !always) return;
    var hist = world.hist || { n: 0, entries: [] };
    var invs = null;
    if (/\/setReview$/.test(tok.type)) {
      if (tok.before && tok.before.review !== (tok.p || {}).review) invs = [{ type: tok.type, payload: { id: id, review: tok.before.review || 'draft' } }];
    } else if (!created && inv && inv.length && inv.length <= 3 && JSON.stringify(inv).length <= INV_MAX) invs = U().clone(inv);
    var e = { id: 'h' + (hist.n + 1), tick: ctx.tick, by: actorOf(ctx), type: tok.type, kind: c.kind, eid: id, text: tok.text || tok.type, changes: changes };
    if (c.facet) e.facet = c.facet;
    // An approval names the exact version it covers; an edit after approval reopens review and the entry says so.
    var cur = after || tok.before;
    if (/\/setReview$/.test(tok.type) && cur) e.ver = cur.ver;
    else if (tok.before && tok.before.review === 'approved' && after && after.review !== 'approved') e.reopened = tok.before.ver;
    var ref = c.kind === 'variant' ? ((after || tok.before) && (after || tok.before).campaignId) : null;
    if (c.kind === 'page' && after && after.campaignId) ref = after.campaignId;
    if (ref) e.ref = ref;
    if (tok.p && typeof tok.p.note === 'string' && tok.p.note.trim()) e.note = clip(tok.p.note.trim(), 240);
    if (tok.type === 'message/comment' && tok.p) e.note = clip(String(tok.p.text || ''), 240);
    if (invs) e.inv = invs;
    if (restoring) e.restoreOf = restoring;
    if (created) e.created = true;
    var list = hist.entries.concat([e]);
    if (list.length > MAX_ENTRIES) list = list.slice(list.length - MAX_ENTRIES);
    world.hist = { n: hist.n + 1, entries: list };
  };

  /* ---------------- reading the timeline ---------------- */
  H.slice = function (w) { return (w && w.hist) || { n: 0, entries: [] }; };
  H.who = function (by) {
    if (!by || by === 'user') return 'You';
    if (typeof by === 'string' && by.indexOf('agent:') === 0) return (C() && C().agentName) ? C().agentName(by.slice(6)) : by.slice(6);
    return C().personaName(by);
  };
  H.isAgent = function (by) { return typeof by === 'string' && by.indexOf('agent:') === 0; };
  // "edited the offer “X”": the catalog's own sentence, without the leading "You".
  H.line = function (e) {
    var t = String(e.text || '').replace(/^You\s+/, '');
    t = t.charAt(0).toLowerCase() + t.slice(1);
    if (e.ver && /setReview$/.test(e.type || '') && /approved/.test(t)) t += ' at version ' + e.ver;
    if (e.reopened) t += '. Approval of version ' + e.reopened + ' no longer counts, so it needs review again';
    return t;
  };

  // Newest first. For a campaign this includes its channel versions, journey and program changes.
  H.timeline = function (w, kind, id, opts) {
    opts = opts || {};
    var list = H.slice(w).entries, out = [], i, e;
    for (i = list.length - 1; i >= 0; i--) {
      e = list[i];
      var mine = (e.kind === kind && e.eid === id) || (kind === 'campaign' && e.ref === id);
      if (!mine) continue;
      if (opts.facet && e.facet !== opts.facet) continue;
      if (opts.noFacet && e.facet) continue;
      out.push(e);
    }
    var ent = getEnt(w, kind, id);
    if (ent && !opts.facet) {
      var has = out.some(function (x) { return x.created; });
      var ct = isNum(ent.createdTick) ? ent.createdTick : null, cb = ent.createdBy || ent.author || null;
      if (!has && ct !== null) out.push({ id: 'created:' + id, tick: ct, by: cb === 'user' || !cb ? 'user' : cb, kind: kind, eid: id, created: true, text: 'created ' + (H.KIND_LABEL[kind] || 'it').toLowerCase() + ' ' + nameOf(w, kind, ent), changes: [], synthetic: true });
    }
    return opts.limit ? out.slice(0, opts.limit) : out;
  };

  var NO_RESTORE = { 'message/comment': 1, 'message/resolveComment': 1 };
  // Can this entry be put back? Needs a stored inverse, and the thing it touches must still exist (unless it was a removal).
  H.canRestore = function (w, e) {
    if (!e || e.synthetic || e.created || NO_RESTORE[e.type] || !e.inv || !e.inv.length) return false;
    if (e.type === 'history/restore') return false;
    return !!getEnt(w, e.kind, e.eid) || /\/remove$/.test(e.type);
  };
  // Is the entry's change still what the thing looks like (nothing later touched the same fields)?
  H.isLatest = function (w, e) {
    var list = H.slice(w).entries, i;
    for (i = list.length - 1; i >= 0; i--) {
      if (list[i].id === e.id) return true;
      if (list[i].kind === e.kind && list[i].eid === e.eid) return false;
    }
    return true;
  };

  /* ---------------- review: comments, legal path, queue ---------------- */
  var REVIEWER_PERMS = ['review', 'copy'];
  H.canReview = function (by) { return REVIEWER_PERMS.some(function (p) { return C().can(by, p); }); };

  // Claims nobody has approved: failing "claims" checks on any channel of a message, or a claim block itself.
  H.legalFlags = function (w, kind, ent) {
    var out = [], K0 = K();
    if (!ent || !K0) return out;
    if (kind === 'block') { if (ent.kind === 'claim') out.push({ text: 'This is a claim. Legal approves claims.' }); return out; }
    var seen = {};
    (MC.CH && MC.CH.ALL || []).forEach(function (ch) {
      var r; try { r = K0.render(w, ent.id, ch); } catch (e) { return; }
      (r && r.checks || []).forEach(function (x) {
        if (x.id === 'claims' && x.status === 'fail' && !seen[x.detail]) { seen[x.detail] = 1; out.push({ channel: ch, text: x.detail }); }
      });
    });
    return out;
  };
  H.reviewCount = function (w) {
    var c = w && w.content, n = 0;
    if (!c) return 0;
    if (c.messages) c.messages.order.forEach(function (id) { var m = c.messages.byId[id]; if (m && (m.review === 'in_review' || H.staleApproval(m)) && !m.retired && !m.archived) n++; });
    if (c.blocks) c.blocks.order.forEach(function (id) { var b = c.blocks.byId[id]; if (b && b.review === 'in_review' && !b.retired && !b.archived) n++; });
    return n;
  };
  function lastReviewEntry(ent, state) {
    var hh = ent.history || [], i;
    for (i = hh.length - 1; i >= 0; i--) if (hh[i].kind === 'review' && hh[i].review === state) return hh[i];
    return null;
  }
  // An approval covers one version. If the message changed since (for example a block in it was edited), it needs a look again.
  H.staleApproval = function (ent) { return !!ent && ent.review === 'approved' && ent.approvedVer !== undefined && ent.approvedVer < ent.ver; };
  // What changed on a message after version `ver`: its own history entries plus the wording of edited blocks.
  H.changedSince = function (w, m, ver) {
    var out = [], K0 = K();
    (m.history || []).forEach(function (e) {
      if (!(e.ver > ver) || e.kind === 'review' || e.kind === 'create') return;
      var b = e.blockId ? K0.block(w, e.blockId) : null, diff = null, what;
      if (e.kind === 'block' && b) {
        what = 'edited the ' + (K0.KIND_LABEL[b.kind] || 'block').toLowerCase();
        var hh = b.history || [], i;
        for (i = hh.length - 1; i > 0; i--) if (hh[i].tick === e.tick && hh[i].value !== undefined) { diff = { a: blockValueText(w, b.kind, hh[i - 1].value), b: blockValueText(w, b.kind, hh[i].value) }; break; }
      } else if (e.kind === 'slot') what = 'swapped the ' + e.slot;
      else if (e.kind === 'override') what = 'changed the ' + e.channel + ' ' + e.slot;
      else if (e.kind === 'edit') what = 'renamed or retagged it';
      else what = 'changed it';
      out.push({ ver: e.ver, by: e.by, tick: e.tick, what: what, diff: diff });
    });
    return out;
  };
  // The version this person last looked at: where they last commented or decided.
  H.lastSeen = function (m, by) {
    var v = null;
    (m.comments || []).forEach(function (c) { if (c.by === by && c.ver !== undefined) v = Math.max(v === null ? 0 : v, c.ver); });
    (m.history || []).forEach(function (e) { if (e.kind === 'review' && e.by === by && e.ver !== undefined) v = Math.max(v === null ? 0 : v, e.ver); });
    return v;
  };
  H.reviewQueue = function (w) {
    var c = w && w.content, out = [];
    if (!c) return out;
    function add(kind, e) {
      var sub = lastReviewEntry(e, 'in_review');
      var flags = H.legalFlags(w, kind, e);
      out.push({ kind: kind, id: e.id, name: nameOf(w, kind, e), tick: sub ? sub.tick : e.updatedTick, by: sub ? (sub.by || 'user') : (e.author || 'user'),
        note: sub && sub.note || null, flags: flags, legal: flags.length > 0, comments: (e.comments || []).length, open: (e.comments || []).filter(function (x) { return !x.resolved; }).length,
        blockKind: kind === 'block' ? e.kind : null, stale: H.staleApproval(e) ? e.approvedVer : null, ver: e.ver });
    }
    if (c.messages) c.messages.order.forEach(function (id) { var m = c.messages.byId[id]; if (m && (m.review === 'in_review' || H.staleApproval(m)) && !m.retired && !m.archived) add('message', m); });
    if (c.blocks) c.blocks.order.forEach(function (id) { var b = c.blocks.byId[id]; if (b && b.review === 'in_review' && !b.retired && !b.archived) add('block', b); });
    out.sort(function (a, b) { return (a.tick - b.tick) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
    return out;
  };
  // Comments in one flat, oldest-first thread order: each top-level comment followed by its replies.
  H.thread = function (ent) {
    var cs = (ent && ent.comments) || [], top = cs.filter(function (x) { return !x.parent; }), out = [];
    top.forEach(function (t) { out.push(t); cs.forEach(function (r) { if (r.parent === t.id) out.push(r); }); });
    return out;
  };

  /* ---------------- actions ---------------- */
  function defineActions() {
    var Cat = C();
    if (!Cat || Cat.get('history/restore')) return;
    function perm(ctx, what) {
      if (!ctx.user || !ctx.by) return null;
      var x = Cat.persona(ctx.by);
      if (x && (Cat.can(ctx.by, 'submit') || Cat.can(ctx.by, 'review'))) return null;
      return (x ? x.role + 's' : 'This role') + ' can’t ' + what + '.';
    }
    function putMsg(world, m) {
      var c = world.content, byId = assign({}, c.messages.byId); byId[m.id] = m;
      world.content = assign({}, c, { messages: { byId: byId, order: c.messages.order } });
    }
    function mname(world, id) { var m = K().message(world, id); return m ? '“' + m.name + '”' : 'a message'; }

    Cat.define('history/restore', {
      by: ['user'],
      label: 'Restore earlier version',
      validate: function (world, p, ctx) {
        var e = H.slice(world).entries.filter(function (x) { return x.id === p.id; })[0];
        if (!e) return 'That change is no longer in the history.';
        if (!H.canRestore(world, e)) return 'That change can’t be put back.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var e = H.slice(world).entries.filter(function (x) { return x.id === p.id; })[0];
        var prev = restoring; restoring = e.id;
        try {
          for (var i = 0; i < e.inv.length; i++) {
            var r = Cat.apply(world, U().clone(e.inv[i]), { origin: ctx.origin, tick: ctx.tick, by: ctx.by });
            if (!r.ok) return 'Couldn’t restore: ' + r.error;
          }
        } finally { restoring = prev; }
        ctx.info = { restored: e.id };
      },
      inverse: function () { return []; },
      describe: function (world, p) {
        var e = H.slice(world).entries.filter(function (x) { return x.id === p.id; })[0];
        return 'You restored ' + (e ? H.nameOf(world, e.kind, e.eid) : 'an earlier version') + ' to how it was before “' + (e ? H.line(e) : 'a change') + '”';
      }
    });

    Cat.define('message/comment', {
      by: ['user', 'agent:*'],
      label: 'Comment on a message',
      entity: function (p) { return { kind: 'message', id: p.id }; },
      validate: function (world, p, ctx) {
        var e = perm(ctx, 'comment'); if (e) return e;
        var m = K().message(world, p.id);
        if (!m) return 'That message no longer exists.';
        if (typeof p.text !== 'string' || !p.text.trim()) return 'Write a comment first.';
        if (p.text.length > 600) return 'Comments are limited to 600 characters.';
        if (p.parent !== undefined && p.parent !== null) {
          var pc = (m.comments || []).filter(function (x) { return x.id === p.parent; })[0];
          if (!pc) return 'The comment you are replying to is gone.';
          if (pc.parent) return 'Reply to the first comment in the thread.';
        }
        if (p.anchor !== undefined && p.anchor !== null && K().blockIdsOf(m).indexOf(p.anchor) < 0) return 'That block is not part of this message.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var m = K().message(world, p.id), cs = (m.comments || []).slice();
        var id = p.id + ':c' + (cs.length + 1);
        // ver: the message version the comment was written on; anchor: the block it is about (null for the whole message).
        cs.push({ id: id, by: ctx.user ? (ctx.by || 'user') : ctx.origin, tick: ctx.tick, ver: m.ver, text: p.text.trim(), parent: p.parent || null, anchor: p.anchor || null, resolved: false });
        putMsg(world, assign({}, m, { comments: cs }));
      },
      inverse: function () { return []; },
      describe: function (world, p) { return 'You commented on ' + mname(world, p.id); }
    });

    Cat.define('message/resolveComment', {
      by: ['user'],
      label: 'Resolve a comment',
      entity: function (p) { return { kind: 'message', id: p.id }; },
      validate: function (world, p, ctx) {
        var e = perm(ctx, 'resolve comments'); if (e) return e;
        var m = K().message(world, p.id);
        if (!m) return 'That message no longer exists.';
        var c = (m.comments || []).filter(function (x) { return x.id === p.commentId; })[0];
        if (!c) return 'That comment is gone.';
        if (c.parent) return 'Resolve the first comment in the thread.';
        if (!!c.resolved === (p.resolved !== false)) return p.resolved === false ? 'That thread is already open.' : 'That thread is already resolved.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var m = K().message(world, p.id), on = p.resolved !== false;
        putMsg(world, assign({}, m, { comments: (m.comments || []).map(function (x) { return x.id === p.commentId ? assign({}, x, { resolved: on, resolvedBy: on ? (ctx.by || 'user') : null }) : x; }) }));
      },
      inverse: function (world, p) { return [{ type: 'message/resolveComment', payload: { id: p.id, commentId: p.commentId, resolved: p.resolved === false } }]; },
      describe: function (world, p) { return 'You ' + (p.resolved === false ? 'reopened' : 'resolved') + ' a comment on ' + mname(world, p.id); }
    });
  }
  defineActions();

  /* ---------------- seed: a few real reviews in the sample's history ---------------- */
  // Run once while the sample is generated (js/core/data.js). Uses the entities' own history and comments plus matching timeline
  // entries, so the queue, the thread and the timeline agree. Deterministic: ticks come from the entities, nothing is random.
  H.seedReviews = function (world) {
    var c = world.content, K0 = K();
    if (!c || !c.messages || !K0) return;
    function msg(id) { return c.messages.byId[id]; }
    var entries = [], n = 0;
    function note(e, tick, by, type, text, extra) { n++; entries.push(assign({ id: 'h' + n, tick: tick, by: by, type: type, kind: 'message', eid: e.id, text: text, changes: [] }, extra || {})); }
    function put(m) { c.messages.byId[m.id] = m; }
    function review(m, state, by, tick, noteText) {
      m = assign({}, m, { review: state, history: (m.history || []).concat([{ ver: m.ver, kind: 'review', review: state, by: by, tick: tick, note: noteText || null }]) });
      return m;
    }
    function comment(m, id, by, tick, text, parent, resolved, anchorId) {
      var cs = (m.comments || []).concat([{ id: m.id + ':c' + ((m.comments || []).length + 1), by: by, tick: tick, ver: m.ver, text: text, parent: parent || null, anchor: anchorId || null, resolved: !!resolved }]);
      return assign({}, m, { comments: cs });
    }
    var mn = function (m) { return 'the message “' + m.name + '”'; };
    var t0 = (world.meta && world.meta.tick) || 0;
    // 1. Waiting for review, with a legal question open: a performance claim in the copy.
    var a = msg('msg-trs-b');
    if (a) {
      var ta = t0 - 30;
      a = review(a, 'in_review', 'content', ta, 'Ready for a look. New short headline for trail shoes.');
      a = comment(a, 0, 'content', ta + 1, 'Reworked the body for the shoe launch. I kept “Field-tested by the Fernway crew” from the claims list.', null, false, 'b-cl-tested');
      a = comment(a, 0, 'legal', ta + 5, 'Can we show where the field-testing is documented? I want the source on file before this goes out.', a.comments[0].id, false, 'b-cl-tested');
      a = comment(a, 0, 'content', ta + 8, 'It is the 2025 crew test log. I will link it in the brand book claim. Marking this for you.', a.comments[0].id);
      put(a);
      note(a, ta, 'content', 'message/setReview', 'sent ' + mn(a) + ' to review', { note: 'Ready for a look. New short headline for trail shoes.' });
      note(a, ta + 1, 'content', 'message/comment', 'commented on ' + mn(a), { note: a.comments[0].text });
      note(a, ta + 5, 'legal', 'message/comment', 'commented on ' + mn(a), { note: a.comments[1].text });
      note(a, ta + 8, 'content', 'message/comment', 'commented on ' + mn(a), { note: a.comments[2].text });
    }
    // 2. Sent back: changes asked for, with the reason on the thread.
    var b = msg('msg-hgg-b');
    if (b) {
      var tb = t0 - 52;
      b = review(b, 'in_review', 'content', tb, null);
      b = review(b, 'changes', 'manager', tb + 6, 'The gift line is too long for SMS and push. Shorten it, then send it back.');
      b = comment(b, 0, 'manager', tb + 6, 'The gift line runs over the SMS limit. Can the SMS use the shorter headline?', null, false, 'b-h-gift-pick');
      put(b);
      note(b, tb, 'content', 'message/setReview', 'sent ' + mn(b) + ' to review');
      note(b, tb + 6, 'manager', 'message/setReview', 'asked for changes to ' + mn(b), { note: 'The gift line is too long for SMS and push. Shorten it, then send it back.' });
      note(b, tb + 6, 'manager', 'message/comment', 'commented on ' + mn(b), { note: b.comments[0].text });
    }
    // 3. Approved after review: a finished review stays in the history.
    var d = msg('msg-wll-a');
    if (d) {
      var td = d.createdTick + 2;
      d = review(d, 'in_review', 'content', td, 'First look at the winter layering test.');
      d = comment(d, 0, 'legal', td + 3, 'PrimaLoft is a brand we are licensed to name. Fine to use.', null, true);
      d = review(d, 'approved', 'legal', td + 4, 'Approved. The claim is on the list.'); d.approvedVer = d.ver;
      put(d);
      note(d, td, 'content', 'message/setReview', 'sent ' + mn(d) + ' to review', { note: 'First look at the winter layering test.' });
      note(d, td + 3, 'legal', 'message/comment', 'commented on ' + mn(d), { note: d.comments[0].text });
      note(d, td + 4, 'legal', 'message/setReview', 'approved ' + mn(d), { note: 'Approved. The claim is on the list.', ver: d.ver });
    }
    entries.sort(function (x, y) { return (x.tick - y.tick) || (x.id < y.id ? -1 : 1); });
    entries.forEach(function (e, i) { e.id = 'h' + (i + 1); });
    world.hist = { n: entries.length, entries: entries };
  };
})();
