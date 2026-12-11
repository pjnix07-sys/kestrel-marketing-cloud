/* Marketing Cloud - MC.collab: comments on anything, mentions, agent answers, notification inbox, approval rules and cover
   (Phase 7, lane N2; docs/GAPS-PLAN.md D15, D17, F11, docs/UX-STANDARD.md rules 3, 4, 14, 15).

   One model for every object (campaign, program, audience, message, goal, offer, content block). Comments on a message stay in the
   message (js/core/history.js: message/comment, message/resolveComment, so the review flow is untouched); comments on everything
   else live in world.collab.comments. MC.collab.thread() reads both as one list, so the screens never care where a comment is kept.

   State: world.collab = { comments:{byId,order}, inbox:{person:{key:{s,n,until}}}, prefs:{person:{event:{app,digest}}},
   digest:{person:'off'|'daily'|'weekly'}, away:{person:{delegate,until}}, rules:{byId,order}, trail:{key:[{tick,by,what}]},
   seen:{person:{key:n}} }. It is created on first use and changes only through the logged catalog actions at the bottom:
     collab/comment {obj:{kind,id}, text, parent?, anchor?}      collab/resolve {commentId, resolved?}
     collab/suggestEdit {commentId}   collab/editDecision {commentId, op:'approve'|'dismiss'|'undo'}   collab/agentReply {commentId, text}
     collab/inbox {person, key, op:'done'|'reopen'|'snooze'|'unsnooze', until?}   collab/prefs {person, event, app?, digest?}
     collab/digest {person, freq}   collab/away {person, on, delegate?, until?}   collab/rule {id?, action, channel, threshold, approvers}
     collab/ruleRemove {id}   collab/seen {person, key}   collab/defer {person, key, note?}
   Determinism: agent answers, inbox rows, digests and decision facts are pure functions of the world passed in (never the live
   store), so replay reproduces them exactly. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var CB = MC.collab = MC.collab || {};
  var assign = Object.assign;

  function C() { return MC.catalog; }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function clip(s, n) { s = String(s === undefined || s === null ? '' : s); return s.length > n ? MC.util.balanceQuotes(s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…') : s; }
  function num(n) { return Math.round(n).toLocaleString('en-US'); }
  function plural(n, a, b) { return num(n) + ' ' + (n === 1 ? a : b); }
  function clone(o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); }
  function cap1(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function lc1(s) { return s ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  function stamp(t) { return MC.fmt && MC.fmt.stamp ? MC.fmt.stamp(t) : 'hour ' + t; }

  /* ======================= objects ======================= */
  var KIND_LABEL = { campaign: 'Campaign', program: 'Program', segment: 'Audience', message: 'Message', mission: 'Goal', offer: 'Offer', block: 'Content block' };
  CB.KIND_LABEL = KIND_LABEL;
  var HIST_KIND = { campaign: 'campaign', segment: 'audience', message: 'message', offer: 'offer', block: 'block' };

  // A program is a campaign with `program` set; both are stored as kind 'campaign' so one thread follows the object everywhere.
  CB.ref = function (kind, id) { return { kind: kind === 'program' ? 'campaign' : kind, id: id }; };
  CB.refKey = function (o) { return o.kind + ':' + o.id; };
  CB.entity = function (w, o) {
    if (!w || !o || !o.id) return null;
    switch (o.kind) {
      case 'campaign': return (w.campaigns && w.campaigns.byId[o.id]) || null;
      case 'segment': return (w.segments && w.segments.byId[o.id]) || null;
      case 'offer': return (w.offers && w.offers.byId && w.offers.byId[o.id]) || null;
      case 'mission': return (w.missions && w.missions.byId[o.id]) || null;
      case 'message': return MC.content && MC.content.message ? MC.content.message(w, o.id) : null;
      case 'block': return MC.content && MC.content.block ? MC.content.block(w, o.id) : null;
    }
    return null;
  };
  CB.exists = function (w, o) { return !!CB.entity(w, o); };
  CB.nameOf = function (w, o) {
    var e = CB.entity(w, o);
    if (!e) return 'something that was removed';
    if (o.kind === 'block') return '“' + clip(MC.content.textOf(e), 48) + '”';
    if (o.kind === 'mission') return e.title || e.goalText || e.id;
    return e.name || e.title || e.id;
  };
  CB.kindLabel = function (w, o) {
    if (o.kind === 'campaign') { var c = CB.entity(w, o); return c && c.program ? 'Program' : 'Campaign'; }
    return KIND_LABEL[o.kind] || 'Item';
  };
  // Where "Open" goes for an object: [route, focus].
  CB.target = function (w, o) {
    switch (o.kind) {
      case 'campaign': var c = CB.entity(w, o); return c && c.program ? ['campaigns', { mode: 'detail', id: o.id, tab: 'overview' }] : ['campaigns', { mode: 'detail', id: o.id, tab: 'overview' }];
      case 'segment': return ['audiences', { tab: 'segments', segmentId: o.id }];
      case 'message': return ['content', { messageId: o.id }];
      case 'block': return ['content', { blockId: o.id }];
      case 'mission': return ['missions', o.id];
      case 'offer': return ['campaigns', { mode: 'board' }];
    }
    return ['home', null];
  };

  /* ======================= people and agents ======================= */
  var AGENT_NAMES = { optimizer: 'Variant Optimizer', sendtime: 'Send-Time Tuner', pacer: 'Budget Pacer', guard: 'Fatigue Guard',
    scout: 'Segment Scout', copy: 'Copy Drafter', analyst: 'Insight Analyst', planner: 'Campaign Manager' };
  var AGENT_ALIAS = { insight: 'analyst', drafter: 'copy', tuner: 'sendtime', fatigue: 'guard', segment: 'scout', budget: 'pacer', campaign: 'planner', variant: 'optimizer' };
  CB.agentName = function (id) { return AGENT_NAMES[id] || id; };
  CB.who = function (by) {
    if (!by || by === 'user') return 'You';
    if (String(by).indexOf('agent:') === 0) return CB.agentName(String(by).slice(6));
    return C().personaName(by);
  };
  CB.isAgent = function (by) { return typeof by === 'string' && by.indexOf('agent:') === 0; };
  function firstName(p) { return String(p.name || p.id).split(' ')[0].toLowerCase(); }
  // What you can @-mention, for the picker: [{token, label, kind:'person'|'agent', id}].
  CB.mentionables = function () {
    var out = [];
    C().PERSONAS.forEach(function (p) { out.push({ token: firstName(p), label: p.name + ', ' + p.role, kind: 'person', id: p.id }); });
    Object.keys(AGENT_NAMES).forEach(function (id) { out.push({ token: id === 'analyst' ? 'insight' : id, label: AGENT_NAMES[id] + ', agent', kind: 'agent', id: id }); });
    return out;
  };
  // Who a piece of text mentions: {people:[personaId], agents:[agentId]}, in order of first mention, no repeats.
  CB.mentions = function (text) {
    var out = { people: [], agents: [] }, re = /(^|[^\w@])@([A-Za-z][A-Za-z0-9_-]*)/g, m;
    var ps = C().PERSONAS;
    while ((m = re.exec(String(text || '')))) {
      var tok = m[2].toLowerCase(), hit = false;
      for (var i = 0; i < ps.length; i++) {
        if (ps[i].id === tok || firstName(ps[i]) === tok) { if (out.people.indexOf(ps[i].id) < 0) out.people.push(ps[i].id); hit = true; break; }
      }
      if (hit) continue;
      var aid = AGENT_NAMES[tok] ? tok : AGENT_ALIAS[tok];
      if (aid && out.agents.indexOf(aid) < 0) out.agents.push(aid);
    }
    return out;
  };
  // The text without @-tokens, for edit parsing.
  function stripMentions(t) { return String(t || '').replace(/(^|[^\w@])@[A-Za-z][A-Za-z0-9_-]*/g, '$1').replace(/\s+/g, ' ').trim(); }

  /* ======================= state ======================= */
  var EMPTY = { comments: { byId: {}, order: [] }, inbox: {}, prefs: {}, digest: {}, away: {}, rules: { byId: {}, order: [] }, trail: {}, seen: {} };
  CB.slice = function (w) { return (w && w.collab) || EMPTY; };
  function put(w, patch) { w.collab = assign({}, CB.slice(w), patch); }
  function nextSeq(w) { return C()._h.nextSeq(w); }

  /* ======================= threads ======================= */
  // One comment, whichever store it is kept in: {id, by, tick, text, parent, resolved, anchor, ver, edit, via, source, mentions}.
  function norm(c, source) {
    var m = CB.mentions(c.text);
    return { id: c.id, by: c.by, tick: c.tick, text: c.text, parent: c.parent || null, resolved: !!c.resolved, resolvedBy: c.resolvedBy || null, anchor: c.anchor || null,
      ver: c.ver, edit: c.edit || null, via: c.via || null, source: source, mentions: m, refs: c.refs || null };
  }
  CB.thread = function (w, o) {
    var all = [], H = MC.history;
    if (o.kind === 'message') {
      var m = CB.entity(w, o);
      if (m && m.comments) m.comments.forEach(function (c) { all.push(norm(c, 'message')); });
    }
    var cs = CB.slice(w).comments;
    cs.order.forEach(function (id) { var c = cs.byId[id]; if (c.obj.kind === o.kind && c.obj.id === o.id) all.push(norm(c, 'collab')); });
    var top = all.filter(function (c) { return !c.parent; }).sort(function (a, b) { return (a.tick - b.tick) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); }), out = [];
    top.forEach(function (t) {
      out.push(t);
      all.filter(function (r) { return r.parent === t.id; }).sort(function (a, b) { return (a.tick - b.tick) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); }).forEach(function (r) { out.push(r); });
    });
    // replies whose parent is gone are kept at the end so nothing disappears
    all.forEach(function (c) { if (c.parent && out.indexOf(c) < 0) out.push(c); });
    void H;
    return out;
  };
  CB.counts = function (w, o) {
    var t = CB.thread(w, o), open = 0;
    t.forEach(function (c) { if (!c.parent && !c.resolved) open++; });
    return { total: t.length, open: open, threads: t.filter(function (c) { return !c.parent; }).length };
  };
  // Every object that has at least one comment, as refs, in a stable order.
  CB.commented = function (w) {
    var seen = {}, out = [];
    function add(o) { var k = CB.refKey(o); if (!seen[k]) { seen[k] = 1; out.push(o); } }
    var cs = CB.slice(w).comments;
    cs.order.forEach(function (id) { add(cs.byId[id].obj); });
    var ms = w && w.content && w.content.messages;
    if (ms) ms.order.forEach(function (id) { var m = ms.byId[id]; if (m && m.comments && m.comments.length) add({ kind: 'message', id: id }); });
    return out;
  };

  /* ======================= what agents did to an object, for "why" ======================= */
  function touchesObject(p, o) {
    var t = p.target || {};
    if (t.kind === o.kind && t.id === o.id) return true;
    if (o.kind === 'segment' && t.kind === 'segment' && t.id === o.id) return true;
    var acts = p.actions || [];
    for (var i = 0; i < acts.length; i++) {
      var pl = acts[i] && acts[i].payload || {};
      if (pl.id === o.id || pl.campaignId === o.id || pl.segmentId === o.id) return true;
    }
    return false;
  }
  function missionsOf(w, o) {
    var ms = w.missions, out = [];
    if (!ms) return out;
    if (o.kind === 'mission') { var m0 = ms.byId[o.id]; return m0 ? [m0] : out; }
    ms.order.forEach(function (id) {
      var m = ms.byId[id];
      if (!m) return;
      var hit = (m.artifacts || []).some(function (a) { return a.id === o.id; }) || (o.kind === 'campaign' && m.data && m.data.campaignId === o.id) || (o.kind === 'segment' && m.data && m.data.segmentId === o.id);
      if (hit) out.push(m);
    });
    return out;
  }
  function weakest(p) {
    var g = (p.guardrails || []).filter(function (x) { return !x.pass; })[0];
    if (g) return g.label + ': ' + lc1(g.detail || 'it did not pass');
    var i = p.impact;
    if (i && isNum(i.lo) && isNum(i.hi)) return 'how large the effect is: the expected range is ' + (Math.round(i.lo * 10) / 10) + ' to ' + (Math.round(i.hi * 10) / 10) + ' ' + (i.metric || '');
    return 'how long the effect will last';
  }
  // What the agents did on an object, newest first: [{agentId, tick, what, why, looked, unsure, status, proposalId}].
  CB.facts = function (w, o) {
    var out = [], props = (w.proposals && w.proposals.order) || [];
    props.forEach(function (id) {
      var p = w.proposals.byId[id];
      if (!p || !touchesObject(p, o)) return;
      var verb = p.status === 'pending' ? 'suggested' : (p.status === 'auto' ? 'applied' : (p.status === 'applied' ? 'suggested, and ' + (p.decidedBy ? C().personaName(p.decidedBy) : 'a colleague') + ' approved,' : (p.status === 'rejected' ? 'suggested, and it was dismissed,' : 'suggested')));
      out.push({ agentId: p.agentId, tick: p.tick, what: p.title, verb: verb, why: p.rationale || '', looked: (p.evidence || []).map(function (e) { return e.label; }), unsure: weakest(p), status: p.status, proposalId: p.id });
    });
    missionsOf(w, o).forEach(function (m) {
      (m.log || []).forEach(function (l) {
        if (l.kind !== 'did' || !l.agentId || l.agentId === 'lead') return;
        out.push({ agentId: l.agentId, tick: l.tick, what: l.live && MC.metrics ? MC.metrics.beatText(w, l) : l.text, verb: 'did this for the goal “' + clip(m.title, 60) + '”:', why: 'It was a step of the goal “' + clip(m.title, 60) + '”.', looked: [], unsure: 'whether the audience and timing hold as the goal progresses', status: 'done', missionId: m.id });
      });
    });
    var e = CB.entity(w, o);
    if (e && /^agent:/.test(String(e.createdBy || ''))) {
      out.push({ agentId: String(e.createdBy).slice(6), tick: e.createdTick || 0, what: 'made ' + CB.nameOf(w, o), verb: 'made it', why: '', looked: [], unsure: 'whether it matches how you want to say it', status: 'done' });
    }
    out.sort(function (a, b) { return (b.tick - a.tick) || (a.what < b.what ? -1 : 1); });
    return out;
  };

  /* ======================= agent answers (rules; Claude only rewrites them when connected) ======================= */
  function ago(w, t) { return MC.fmt && MC.fmt.rel ? MC.fmt.rel(t, w.meta.tick) : ''; }
  // The answer to "why?" about an object: {agentId, text, facts:[...]}. A plain-sentence reading of the audit trail and proposals.
  CB.why = function (w, o, asked) {
    var fs = CB.facts(w, o), name = CB.nameOf(w, o), pick = null, i;
    if (asked) for (i = 0; i < fs.length; i++) if (fs[i].agentId === asked) { pick = fs[i]; break; }
    if (!pick && !asked) pick = fs[0] || null;
    if (!pick && asked) {
      var other = fs[0];
      return { agentId: asked, facts: fs, text: CB.agentName(asked) + ' has not touched ' + name + '.' + (other ? ' ' + CB.agentName(other.agentId) + ' did, ' + ago(w, other.tick) + ': ' + clip(other.what, 120) + '. Ask them with @' + (other.agentId === 'analyst' ? 'insight' : other.agentId) + '.' : ' No agent has changed or suggested anything here.') };
    }
    if (!pick) return { agentId: 'planner', facts: fs, text: 'No agent has changed or suggested anything on ' + name + ', so there is nothing to explain. If you want something changed, say what and which words, and I will draft it for you to approve.' };
    var parts = [CB.agentName(pick.agentId) + ' ' + pick.verb + ' “' + clip(pick.what, 140) + '” ' + ago(w, pick.tick) + '.'];
    if (pick.why) parts.push('Why: ' + clip(pick.why, 320));
    if (pick.looked && pick.looked.length) parts.push('What it looked at: ' + pick.looked.slice(0, 4).join(', ').toLowerCase() + '.');
    parts.push('What it is least sure about: ' + pick.unsure + '.');
    if (fs.length > 1) parts.push('There ' + (fs.length - 1 === 1 ? 'is 1 earlier action' : 'are ' + (fs.length - 1) + ' earlier actions') + ' on this; the trail lists them.');
    return { agentId: pick.agentId, text: parts.join(' '), facts: fs };
  };

  /* ======================= comment to edit: an agent drafts a reviewable change ======================= */
  var TONES = ['practical', 'adventurous', 'warm', 'urgent'];
  var QUOTED = /[“"']([^”"']{2,80})[”"']/;
  // parseEdit(w, obj, text) -> {agentId, title, because, diff:[{label,before,after}], actions:[{type,payload}], reversible} | null
  CB.parseEdit = function (w, o, text, hintAgent) {
    var t = stripMentions(text), e = CB.entity(w, o), q = QUOTED.exec(t), diff = [], actions = [], agentId = hintAgent && AGENT_NAMES[hintAgent] ? hintAgent : null;
    if (!e) return null;
    var name = CB.nameOf(w, o);
    var isRename = /\b(rename|retitle|call (it|this)|name (it|this)|change (the )?(name|title))\b/i.test(t);
    var toneM = /\btone\b[^.]*\b(practical|adventurous|warm|urgent)\b|\b(practical|adventurous|warm|urgent)\b[^.]*\btone\b/i.exec(t);
    var briefM = /\b(brief|description)\b/i.test(t) && q;
    if (isRename && q) {
      var nn = q[1].trim();
      if (nn === name) return null;
      if (o.kind === 'campaign') { actions.push({ type: 'campaign/update', payload: { id: o.id, patch: { name: nn } } }); }
      else if (o.kind === 'segment') { actions.push({ type: 'segment/update', payload: { id: o.id, name: nn } }); }
      else if (o.kind === 'offer') { actions.push({ type: 'offer/update', payload: { id: o.id, patch: { name: nn } } }); }
      else if (o.kind === 'message') { actions.push({ type: 'message/update', payload: { id: o.id, name: nn } }); }
      if (actions.length) {
        diff.push({ label: 'Name', before: name, after: nn });
        return { agentId: agentId || (o.kind === 'segment' ? 'scout' : o.kind === 'campaign' ? 'planner' : 'copy'), title: 'Rename “' + clip(name, 50) + '” to “' + nn + '”', because: 'You asked for it in a comment.', diff: diff, actions: actions, reversible: 'Undo puts the old name back.' };
      }
    }
    if (toneM && (o.kind === 'campaign' || o.kind === 'message')) {
      var tone = (toneM[1] || toneM[2]).toLowerCase(), cur = o.kind === 'campaign' ? e.tone : (e.tags && e.tags.tone);
      if (cur === tone) return null;
      actions.push(o.kind === 'campaign' ? { type: 'campaign/update', payload: { id: o.id, patch: { tone: tone } } } : { type: 'message/update', payload: { id: o.id, tags: { tone: tone } } });
      diff.push({ label: 'Tone', before: cur || 'not set', after: tone });
      return { agentId: agentId || 'copy', title: 'Set the tone of “' + clip(name, 50) + '” to ' + tone, because: 'You asked for a ' + tone + ' tone in a comment.', diff: diff, actions: actions, reversible: 'Undo puts the old tone back.' };
    }
    if (briefM && o.kind === 'campaign') {
      actions.push({ type: 'campaign/update', payload: { id: o.id, patch: { brief: q[1].trim() } } });
      diff.push({ label: 'Brief', before: clip(e.brief || 'empty', 80), after: q[1].trim() });
      return { agentId: agentId || 'planner', title: 'Change the brief of “' + clip(name, 50) + '”', because: 'You asked for it in a comment.', diff: diff, actions: actions, reversible: 'Undo puts the old brief back.' };
    }
    if (o.kind === 'mission' && t.length >= 8 && (hintAgent === 'planner' || /\b(please|should|make|change|add|drop|focus|avoid|use|prefer|shift|move)\b/i.test(t))) {
      actions.push({ type: 'mission/steer', payload: { id: o.id, text: clip(t, 280) } });
      diff.push({ label: 'Steering', before: 'the current plan', after: clip(t, 120) });
      return { agentId: 'planner', title: 'Steer the goal: ' + clip(t, 90), because: 'You gave this direction in a comment.', diff: diff, actions: actions, reversible: 'Steering rebuilds the unfinished steps of the plan. It can’t be undone, but you can steer again.', irreversible: true };
    }
    return null;
  };

  /* ======================= approval facts, rules and cover ======================= */
  var CLASS_LABEL = { send: 'Sends and launches', spend: 'Spend and budget', audience: 'Audiences', copy: 'Copy and content', offer: 'Offers and discounts', other: 'Everything else' };
  CB.CLASS_LABEL = CLASS_LABEL;
  CB.CLASSES = ['send', 'spend', 'audience', 'copy', 'offer', 'other'];
  var CLASS_ORDER = ['send', 'spend', 'audience', 'offer', 'copy', 'other'];
  function classOfAction(a) {
    var t = a.type || '', row = C().UNDO_TABLE && C().UNDO_TABLE[t];
    if (/^campaign\/setBudget|^campaign\/setAlloc|^plan\//.test(t)) return 'spend';
    if (/^offer\/|^campaign\/setOffer/.test(t)) return 'offer';
    if (/^segment\/|^campaign\/setSegment|^campaign\/suppress|^profiles\/suppress/.test(t)) return 'audience';
    if (/^(message|variant|block)\//.test(t)) return (row && row[0] === 'reach') ? 'send' : 'copy';
    if (row && row[0] === 'reach') return 'send';
    return 'other';
  }
  function campaignReach(w, c) {
    if (!c) return 0;
    var n = 0, s = w.segments && w.segments.byId;
    if (s && s[c.segmentId]) n += s[c.segmentId].count || 0;
    (c.include || []).forEach(function (id) { if (s && s[id]) n += s[id].count || 0; });
    return n;
  }
  function spendDelta(w, actions) {
    var d = 0;
    (actions || []).forEach(function (a) {
      if (a.type !== 'campaign/setBudget' || !a.payload) return;
      var c = w.campaigns && w.campaigns.byId[a.payload.id];
      if (!c) return;
      Object.keys(a.payload.byChannel || {}).forEach(function (ch) { d += (a.payload.byChannel[ch] || 0) - ((c.budget && c.budget.byChannel && c.budget.byChannel[ch]) || 0); });
    });
    return Math.round(d);
  }
  function window2(w, rev, camp) {
    // Undo expiry is a time, never a countdown (docs/UX-STANDARD.md decisions): the first send for drafts, the next edit for settings.
    if (!rev) return { text: 'Undo is available.', at: null };
    if (rev.level === 'final') return { text: 'No undo window: messages that go out cannot be recalled. Undo stops later sends.', at: null };
    if (rev.level === 'until-send') {
      var at = camp && isNum(camp.startTick) && camp.startTick > w.meta.tick ? camp.startTick : null;
      return { text: at !== null ? 'Undo is available until the first send, ' + stamp(at) + '.' : 'Undo is available until the first send.', at: at };
    }
    return { text: 'Undo is available until the thing it changes is edited again.', at: null };
  }
  function rulesList(w) { var r = CB.slice(w).rules; return r.order.map(function (id) { return r.byId[id]; }).filter(Boolean); }
  CB.rules = rulesList;

  // Normalised decisions waiting on someone. Each: {key, type:'proposal'|'ask'|'review', id, title, from, fromName, tick, risk, because,
  //   steps:[string], diff:[{label,before,after}], affected:{people,text}, cost:{amount,text}, reversible:{level,label,detail,window,at},
  //   classes, channel, amount, obj:{kind,id}|null, missionId, expiresTick}
  var memo = { keys: null, val: null };
  CB.decisions = function (w) {
    // Cached on the identity of the slices it reads (copy-on-write), so cards can ask for it freely.
    var keys = [w.proposals, w.missions, w.content, w.collab, w.campaigns, w.segments, w.variants, w.meta && w.meta.tick];
    if (memo.keys && memo.keys.length === keys.length && keys.every(function (k, i) { return k === memo.keys[i]; })) return memo.val;
    var v = decisionsRaw(w); memo.keys = keys; memo.val = v; return v;
  };
  function decisionsRaw(w) {
    var out = [], H = MC.history, M = MC.metrics, A = M && M.asks ? M.asks(w) : { missionAsks: [] };
    ((w.proposals && w.proposals.open) || []).forEach(function (id) {
      var p = w.proposals.byId[id];
      if (!p || p.status !== 'pending' || p.supersededBy) return;
      var rev = C().reversibility ? C().reversibility(w, p) : null, t = p.target || {}, camp = null;
      if (t.kind === 'campaign') camp = w.campaigns.byId[t.id] || null;
      else if (t.kind === 'variant' && w.variants && w.variants.byId[t.id]) camp = w.campaigns.byId[w.variants.byId[t.id].campaignId] || null;
      if (!camp) (p.actions || []).forEach(function (a) { var pl = a && a.payload || {}; var cid = pl.campaignId || (a.type.indexOf('campaign/') === 0 && pl.id); if (!camp && cid && w.campaigns.byId[cid]) camp = w.campaigns.byId[cid]; });
      var classes = [];
      (p.actions || []).forEach(function (a) { var c = classOfAction(a); if (classes.indexOf(c) < 0) classes.push(c); });
      classes.sort(function (a, b) { return CLASS_ORDER.indexOf(a) - CLASS_ORDER.indexOf(b); });
      if (!classes.length) classes.push('other');
      var people = rev && rev.recipients ? rev.recipients : (classes.indexOf('send') >= 0 || classes.indexOf('audience') >= 0 ? campaignReach(w, camp) : 0);
      if (t.kind === 'segment' && w.segments.byId[t.id]) people = Math.max(people, w.segments.byId[t.id].count || 0);
      var sd = spendDelta(w, p.actions), steps = [];
      if (p.journeyDiff && p.journeyDiff.lines) p.journeyDiff.lines.forEach(function (l) { steps.push(l.text); });
      else if (!(p.diff && p.diff.length)) (p.actions || []).forEach(function (a) { var d = C().get(a.type); var s = d && d.describe ? safe(function () { return d.describe(w, a.payload || {}); }) : a.type; steps.push(String(s || a.type).replace(/^You /, '')); });
      out.push({ key: 'p:' + p.id, type: 'proposal', id: p.id, title: p.title, from: 'agent:' + p.agentId, fromName: CB.agentName(p.agentId), tick: p.tick, risk: p.risk || 'low',
        because: p.rationale || p.reason || '', steps: steps.slice(0, 8), diff: (p.diff || []).slice(0, 8), classes: classes, channel: t.channel || (camp && camp.channels && camp.channels.length === 1 ? camp.channels[0] : null),
        amount: sd, affected: { people: people, text: people ? plural(people, 'person', 'people') + ' can be reached.' : 'Nobody is messaged because of this.' },
        cost: { amount: sd, text: sd > 0 ? '+$' + num(sd) + ' of budget' : (sd < 0 ? '$' + num(-sd) + ' of budget moves elsewhere' : 'No change to spend') },
        reversible: rev ? { level: rev.level, label: rev.label, detail: rev.detail, window: window2(w, rev, camp).text, at: window2(w, rev, camp).at } : null,
        obj: t.kind && t.id && CB.exists(w, CB.ref(t.kind, t.id)) ? CB.ref(t.kind, t.id) : (camp ? CB.ref('campaign', camp.id) : null), missionId: p.missionId || null, expiresTick: p.expiresTick, signoffs: p.signoffs || [], agentId: p.agentId });
    });
    (A.missionAsks || []).forEach(function (x) {
      var m = w.missions.byId[x.missionId], a = x.ask, rev = C().askReversibility ? safe(function () { return C().askReversibility(w, m, a); }) : null;
      var camp = m && m.data && m.data.campaignId ? w.campaigns.byId[m.data.campaignId] : null;
      var cls = a.kind === 'launch' ? 'send' : (a.kind === 'behind' || a.kind === 'guardrail' ? 'spend' : (a.kind === 'offer' ? 'offer' : 'other'));
      var ov = (a.fix && a.fix.overrides) || {}, sd = ov.budget && camp ? Math.round(ov.budget - (camp.budget ? camp.budget.total : 0)) : 0;
      var people = rev && rev.recipients ? rev.recipients : (cls === 'send' ? campaignReach(w, camp) : 0);
      out.push({ key: 'a:' + x.missionId + ':' + a.id, type: 'ask', id: a.id, title: a.question, from: 'agent:' + a.agentId, fromName: a.agentId === 'lead' ? 'Planner' : CB.agentName(a.agentId), tick: a.createdTick || 0,
        risk: 'low', because: a.why || '', steps: (a.options || []).map(function (o) { return (o === a.default ? 'Recommended: ' : 'Or: ') + o; }), diff: [], classes: [cls], channel: null, amount: sd,
        affected: { people: people, text: people ? plural(people, 'person', 'people') + ' can be reached.' : 'Nobody is messaged because of this answer.' },
        cost: { amount: sd, text: sd > 0 ? '+$' + num(sd) + ' of budget' : 'No change to spend' }, options: a.options || [], defaultOption: a.default, impact: a.impact || null,
        reversible: rev ? { level: rev.level, label: rev.label, detail: rev.detail, window: window2(w, rev, camp).text, at: window2(w, rev, camp).at } : null,
        obj: { kind: 'mission', id: x.missionId }, missionId: x.missionId, agentId: a.agentId, goalTitle: m ? m.title : '' });
    });
    if (H && H.reviewQueue) H.reviewQueue(w).forEach(function (r) {
      var kind = r.kind === 'message' ? 'message' : 'block', camps = 0;
      var notes = r.note ? 'They wrote: “' + clip(r.note, 140) + '”.' : '';
      out.push({ key: 'r:' + r.kind + ':' + r.id, type: 'review', id: r.id, reviewKind: r.kind, title: 'Review ' + (r.kind === 'message' ? 'the message' : 'the block') + ' ' + r.name, from: r.by, fromName: CB.who(r.by), tick: r.tick, risk: r.legal ? 'medium' : 'low',
        because: (notes || 'It was sent for review before it can be used.') + (r.legal ? ' It makes a claim that needs Legal.' : ''), steps: ['Read it', 'Approve it, or send it back with what to change'], diff: [], classes: ['copy'], channel: null, amount: 0,
        affected: { people: 0, text: 'Nobody is messaged until it is used in a campaign.' }, cost: { amount: 0, text: 'No change to spend' }, legal: r.legal, ver: r.ver, name: r.name,
        reversible: { level: 'undo', label: 'Can be undone', detail: 'You can change the review state again at any time.', window: 'You can reopen the review at any time.', at: null },
        obj: { kind: kind, id: r.id } });
      void camps;
    });
    out.sort(function (a, b) { return (a.tick - b.tick) || (a.key < b.key ? -1 : 1); });
    return out;
  }
  function safe(fn) { try { return fn(); } catch (e) { return null; } }

  function isAway(w, person) {
    var a = CB.slice(w).away[person];
    return !!(a && a.delegate && (a.until === null || a.until === undefined || a.until > w.meta.tick));
  }
  CB.away = function (w, person) { var a = CB.slice(w).away[person]; return isAway(w, person) ? a : null; };
  // Who is out and handing over to this person: [{from, until}].
  CB.coveringFor = function (w, person) {
    var out = [], aw = CB.slice(w).away;
    Object.keys(aw).sort().forEach(function (p) { if (aw[p].delegate === person && isAway(w, p)) out.push({ from: p, until: aw[p].until === undefined ? null : aw[p].until }); });
    return out;
  };
  function ruleMatches(r, d) {
    if (r.action !== 'any' && d.classes.indexOf(r.action) < 0) return false;
    if (r.channel !== 'any' && d.channel && d.channel !== r.channel) return false;
    if (r.channel !== 'any' && !d.channel) return false;
    var th = r.threshold || { kind: 'none', value: 0 };
    if (th.kind === 'spend') return Math.abs(d.amount || 0) >= th.value;
    if (th.kind === 'audience') return ((d.affected && d.affected.people) || 0) >= th.value;
    return true;
  }
  // The rule that decides who approves this decision, or null (then anyone allowed to approve may).
  CB.ruleFor = function (w, d) { var rs = rulesList(w); for (var i = 0; i < rs.length; i++) if (ruleMatches(rs[i], d)) return rs[i]; return null; };
  // Can this person decide it? {ok, why, rule, covering}. Admins can always decide; the persona's own role permission still applies at the action.
  CB.canDecide = function (w, person, d) {
    var p = C().persona(person), perm = d.type === 'review' ? (d.legal ? 'legal' : 'review') : 'approve';
    if (!p) return { ok: false, why: 'Choose who you are working as first.' };
    var roleOk = C().can(person, perm) || (d.type === 'review' && C().can(person, 'approve') && !d.legal);
    if (!roleOk) return { ok: false, why: p.role + 's can read this but not ' + (d.type === 'review' ? 'review it' : 'approve it') + '.' };
    var rule = CB.ruleFor(w, d);
    if (!rule || C().can(person, 'settings')) return { ok: true, why: rule ? 'Admins can approve whatever the rules say.' : 'No rule applies, so anyone allowed to approve can.', rule: rule };
    if (rule.approvers.indexOf(person) >= 0) return { ok: true, why: 'The rule “' + CB.ruleSentence(w, rule) + '” names ' + p.name + '.', rule: rule };
    var cover = null;
    rule.approvers.forEach(function (a) { var aw = CB.slice(w).away[a]; if (!cover && isAway(w, a) && aw.delegate === person) cover = a; });
    if (cover) return { ok: true, why: C().personaName(cover) + ' is away and handed their approvals to ' + p.name + '.', rule: rule, covering: cover };
    return { ok: false, why: 'The rule “' + CB.ruleSentence(w, rule) + '” sends this to ' + rule.approvers.map(function (a) { return C().personaName(a); }).join(' or ') + '.', rule: rule };
  };
  // "can they?" preview: a hypothetical decision {action, channel, amount, people} for a person.
  CB.preview = function (w, person, spec) {
    var d = { type: 'proposal', classes: [spec.action || 'other'], channel: spec.channel && spec.channel !== 'any' ? spec.channel : null, amount: spec.amount || 0, affected: { people: spec.people || 0 } };
    var r = CB.canDecide(w, person, d);
    // A rule that names someone who may not approve at all can never be satisfied: say so.
    if (r.rule) r.rule.approvers.forEach(function (a) { if (!C().can(a, 'approve') && !r.note) r.note = C().personaName(a) + ' is named on this rule but their role cannot approve changes, so only an admin can.'; });
    return r;
  };
  CB.ruleSentence = function (w, r) {
    var th = r.threshold || { kind: 'none' };
    var what = r.action === 'any' ? 'Any change' : CLASS_LABEL[r.action];
    var ch = r.channel !== 'any' ? ' on ' + ((MC.CH && MC.CH.LABEL && MC.CH.LABEL[r.channel]) || r.channel) : '';
    var cond = th.kind === 'spend' ? ' of $' + num(th.value) + ' or more' : (th.kind === 'audience' ? ' reaching ' + num(th.value) + ' or more people' : '');
    return what + ch + cond + ' needs ' + r.approvers.map(function (a) { return C().personaName(a); }).join(' or ');
  };
  // Used by proposal/approve (js/core/catalog.js): a person the rules do not name cannot approve. Returns an error sentence or null.
  CB.approveGate = function (world, proposalId, by) {
    if (!by || !rulesList(world).length) return null;
    var p = world.proposals && world.proposals.byId[proposalId];
    if (!p) return null;
    var d = CB.decisions(world).filter(function (x) { return x.type === 'proposal' && x.id === proposalId; })[0];
    if (!d) return null;
    var r = CB.canDecide(world, by, d);
    return r.ok ? null : r.why;
  };

  /* ======================= decision audit trail and "changed since you last looked" ======================= */
  CB.trail = function (w, d) {
    var out = [], ev = CB.slice(w).trail[d.key] || [];
    if (d.type === 'proposal') {
      var p = w.proposals.byId[d.id];
      if (p) {
        out.push({ tick: p.tick, by: 'agent:' + p.agentId, text: 'suggested this' });
        (p.guardrails || []).forEach(function (g) { if (!g.pass) out.push({ tick: p.tick, by: 'agent:' + p.agentId, text: 'noted a guardrail that did not pass: ' + g.label }); });
        (p.signoffs || []).forEach(function (s) { out.push({ tick: s.tick, by: s.by, text: 'signed off' + (s.note ? ': ' + s.note : '') + '. A second approver is needed.' }); });
        if (p.decidedTick !== undefined && p.status !== 'pending') out.push({ tick: p.decidedTick, by: p.decidedBy || 'user', text: (p.status === 'applied' ? 'approved it' : p.status === 'rejected' ? 'dismissed it (' + (p.dismissReason || 'no reason') + ')' : p.status) + (p.decisionNote ? ': ' + p.decisionNote : '') });
      }
    } else if (d.type === 'ask') {
      out.push({ tick: d.tick, by: d.from, text: 'asked this' });
      var m = w.missions.byId[d.missionId], a = m && (m.asks || []).filter(function (x) { return x.id === d.id; })[0];
      if (a && a.status !== 'open' && a.answer) out.push({ tick: a.answeredTick || d.tick, by: a.by || 'user', text: 'answered “' + a.answer + '”' });
    } else if (d.type === 'review') {
      var ent = CB.entity(w, d.obj);
      if (ent) (ent.history || []).forEach(function (h) { if (h.kind === 'review') out.push({ tick: h.tick, by: h.by || 'user', text: (h.text || 'changed the review state').replace(/^You\s+/, '') + (h.note ? ': ' + h.note : '') }); });
    }
    ev.forEach(function (e) { out.push({ tick: e.tick, by: e.by, text: e.what }); });
    if (d.obj) CB.thread(w, d.obj).filter(function (c) { return !c.parent; }).forEach(function (c) { out.push({ tick: c.tick, by: c.by, text: 'commented: “' + clip(c.text, 90) + '”' }); });
    out.sort(function (a, b) { return a.tick - b.tick; });
    return out;
  };
  // What a person has seen of a decision: comment count, version of what it is about, and how often it was touched. "Changed since" compares.
  CB.activity = function (w, d) {
    var e = d.obj ? CB.entity(w, d.obj) : null;
    return { c: d.obj ? CB.thread(w, d.obj).length : 0, v: e && isNum(e.ver) ? e.ver : 0, t: (CB.slice(w).trail[d.key] || []).length };
  };
  // What changed on a decision since this person last looked: {changed:[sentence]} or null when they have not looked yet or nothing changed.
  CB.changedSince = function (w, person, d) {
    var seen = CB.slice(w).seen[person] && CB.slice(w).seen[person][d.key];
    if (!seen) return null;
    var now = CB.activity(w, d), out = [];
    if (now.c > seen.c) out.push(plural(now.c - seen.c, 'new comment', 'new comments'));
    if (now.v > seen.v) out.push(CB.kindLabel(w, d.obj).toLowerCase() + ' edited (version ' + seen.v + ' to ' + now.v + ')');
    if (now.t > seen.t) out.push(plural(now.t - seen.t, 'new note in the trail', 'new notes in the trail'));
    return out.length ? { changed: out } : null;
  };

  // Decision keys this person has not looked at in their current state (for collab/seen).
  CB.unseen = function (w, person) {
    var sn = CB.slice(w).seen[person] || {};
    return CB.decisions(w).filter(function (d) { var s = sn[d.key], n = CB.activity(w, d); return !s || s.c !== n.c || s.v !== n.v || s.t !== n.t; }).map(function (d) { return d.key; });
  };

  /* ======================= notification inbox (D17) ======================= */
  var EVENTS = [
    { id: 'mention', label: 'Someone mentions you', def: true },
    { id: 'reply', label: 'Someone replies in a thread you are in', def: true },
    { id: 'agent', label: 'An agent answers or proposes a change in your thread', def: true },
    { id: 'ask', label: 'A decision needs you', def: true },
    { id: 'decided', label: 'A decision you commented on is settled', def: true },
    { id: 'done', label: 'Agents change something on their own', def: true }
  ];
  CB.EVENTS = EVENTS;
  CB.prefs = function (w, person) {
    var mine = CB.slice(w).prefs[person] || {}, out = {};
    EVENTS.forEach(function (e) { var m = mine[e.id] || {}; out[e.id] = { app: m.app === undefined ? e.def : !!m.app, digest: m.digest === undefined ? e.def : !!m.digest }; });
    return out;
  };
  CB.digestFreq = function (w, person) { return CB.slice(w).digest[person] || 'daily'; };

  function threadRoots(w) {
    var out = [];
    CB.commented(w).forEach(function (o) {
      if (!CB.exists(w, o)) return;
      var th = CB.thread(w, o);
      th.filter(function (c) { return !c.parent; }).forEach(function (root) {
        var items = [root].concat(th.filter(function (c) { return c.parent === root.id; }));
        out.push({ obj: o, root: root, items: items });
      });
    });
    return out;
  }
  // Every row that could reach this person, before done/snooze: [{key, type, n, tick, title, text, obj, link}]. Sorted newest first.
  CB.inboxAll = function (w, person) {
    var rows = [], prefs = CB.prefs(w, person), nm = function (o) { return CB.nameOf(w, o); }, tickNow = w.meta.tick;
    threadRoots(w).forEach(function (t) {
      var mine = t.items.some(function (c) { return c.by === person; });
      var rel = t.items.filter(function (c) {
        if (c.by === person) return false;
        return c.mentions.people.indexOf(person) >= 0 || mine;
      });
      if (!rel.length) return;
      var last = rel[rel.length - 1], type = last.mentions.people.indexOf(person) >= 0 ? 'mention' : (CB.isAgent(last.by) ? 'agent' : 'reply');
      if (!prefs[type].app) return;
      var verb = type === 'mention' ? 'mentioned you' : (type === 'agent' ? 'answered' : 'replied');
      rows.push({ key: 'thread:' + CB.refKey(t.obj) + ':' + t.root.id, type: type, n: t.items.length, tick: last.tick, who: last.by,
        title: CB.who(last.by) + ' ' + verb + ' on ' + nm(t.obj), text: clip(last.text, 160), obj: t.obj, thread: t.root.id });
    });
    var decisions = CB.decisions(w);
    if (prefs.ask.app) {
      decisions.forEach(function (d) {
        var can = CB.canDecide(w, person, d);
        if (!can.ok) return;
        var rule = CB.ruleFor(w, d), named = rule ? rule.approvers.indexOf(person) >= 0 : true;
        var cover = can.covering ? ' (covering for ' + C().personaName(can.covering) + ')' : '';
        if (rule && !named && !can.covering) return;
        rows.push({ key: 'decision:' + d.key, type: 'ask', n: 1 + (d.obj ? CB.thread(w, d.obj).length : 0), tick: d.tick, who: d.from,
          title: d.fromName + ' needs a decision' + cover, text: clip(d.title, 160), obj: d.obj, decision: d.key });
      });
    }
    if (prefs.decided.app) {
      var pst = w.proposals;
      (pst.order || []).forEach(function (id) {
        var p = pst.byId[id];
        if (!p || (p.status !== 'applied' && p.status !== 'rejected') || p.decidedTick === undefined || tickNow - p.decidedTick > 72) return;
        if (p.decidedBy === person) return;
        var o = p.target && p.target.id && CB.exists(w, CB.ref(p.target.kind, p.target.id)) ? CB.ref(p.target.kind, p.target.id) : null;
        if (!o || !CB.thread(w, o).some(function (c) { return c.by === person; })) return;
        rows.push({ key: 'decided:' + p.id, type: 'decided', n: 1, tick: p.decidedTick, who: p.decidedBy || 'user', title: CB.who(p.decidedBy || 'user') + ' ' + (p.status === 'applied' ? 'approved' : 'dismissed') + ' a change on ' + nm(o), text: clip(p.title, 160), obj: o });
      });
    }
    if (prefs.done.app) {
      var autos = [];
      (w.proposals.order || []).forEach(function (id) { var p = w.proposals.byId[id]; if (p && p.status === 'auto' && p.appliedTick !== undefined && tickNow - p.appliedTick <= 48) autos.push(p); });
      autos.sort(function (a, b) { return b.appliedTick - a.appliedTick; });
      autos.slice(0, 6).forEach(function (p) {
        var o = p.target && p.target.id && CB.exists(w, CB.ref(p.target.kind, p.target.id)) ? CB.ref(p.target.kind, p.target.id) : null;
        rows.push({ key: 'done:' + p.id, type: 'done', n: 1, tick: p.appliedTick, who: 'agent:' + p.agentId, title: CB.agentName(p.agentId) + ' changed something on its own', text: clip(p.title, 160), obj: o, proposalId: p.id });
      });
    }
    rows.sort(function (a, b) { return (b.tick - a.tick) || (a.key < b.key ? -1 : 1); });
    return rows;
  };
  function stateOf(w, person, key) { var s = CB.slice(w).inbox[person]; return s && s[key] || null; }
  // Visible = no state, or new activity since, or a snooze whose time has come.
  function visible(w, row, st) {
    if (!st) return true;
    if (row.n > st.n) return true;
    if (st.s === 'snoozed' && st.until !== null && st.until !== undefined && w.meta.tick >= st.until) return true;
    return false;
  }
  CB.inbox = function (w, person) {
    var all = CB.inboxAll(w, person), rows = [], later = [], done = [];
    all.forEach(function (r) {
      var st = stateOf(w, person, r.key);
      if (visible(w, r, st)) rows.push(assign({ returned: !!st }, r));
      else if (st.s === 'snoozed') later.push(assign({ until: st.until }, r));
      else done.push(r);
    });
    return { rows: rows, snoozed: later, done: done, count: rows.length };
  };
  // The badge number: not done, not snoozed.
  CB.inboxCount = function (w, person) { return CB.inbox(w, person).count; };

  /* ======================= digest in plain sentences (schedule and "skip when unchanged" come from MC.reports, Phase 6 M2) ======================= */
  CB.digest = function (w, person, freq) {
    freq = freq === 'weekly' ? 'weekly' : 'daily';
    var span = freq === 'weekly' ? 168 : 24, since = w.meta.tick - span, lines = [], ib = CB.inbox(w, person), prefs = CB.prefs(w, person), N = 0;
    function on(t) { return prefs[t].digest; }
    var men = ib.rows.filter(function (r) { return r.type === 'mention' && r.tick > since; });
    if (on('mention') && men.length) { lines.push(plural(men.length, 'person mentioned', 'people mentioned') + ' you' + (men.length === 1 ? ' on ' : ', most recently on ') + CB.nameOf(w, men[0].obj) + '.'); N++; }
    var rep = ib.rows.filter(function (r) { return (r.type === 'reply' || r.type === 'agent') && r.tick > since; });
    if ((on('reply') || on('agent')) && rep.length) { lines.push(plural(rep.length, 'thread you are in has', 'threads you are in have') + ' new replies.'); N++; }
    var asks = ib.rows.filter(function (r) { return r.type === 'ask'; });
    if (on('ask') && asks.length) {
      var oldest = asks.reduce(function (a, r) { return Math.min(a, r.tick); }, w.meta.tick), days = Math.floor((w.meta.tick - oldest) / 24);
      lines.push(plural(asks.length, 'decision waits', 'decisions wait') + ' for you' + (days >= 1 ? ', the oldest for ' + plural(days, 'day', 'days') : '') + '.'); N++;
    }
    var dec = ib.rows.filter(function (r) { return r.type === 'decided' && r.tick > since; });
    if (on('decided') && dec.length) { lines.push(plural(dec.length, 'decision', 'decisions') + ' you commented on ' + (dec.length === 1 ? 'was' : 'were') + ' settled.'); N++; }
    var auto = ib.rows.filter(function (r) { return r.type === 'done' && r.tick > since; });
    if (on('done') && auto.length) { lines.push('Agents made ' + plural(auto.length, 'change', 'changes') + ' on their own; each can be undone from Done by agents.'); N++; }
    if (!lines.length) lines.push('Nothing new for you ' + (freq === 'weekly' ? 'this week' : 'since yesterday') + '.');
    var sig = lines.join('|');
    return { subject: (freq === 'weekly' ? 'Your weekly digest' : 'Your daily digest'), lines: lines, empty: N === 0, sig: sig, freq: freq,
      next: MC.reports && MC.reports.digestNext ? safe(function () { return MC.reports.digestNext(w, { cadence: freq, dow: 1, hour: 8, enabled: true, optOut: [], recipients: ['x'], onlyIfChanged: false }); }) : null };
  };

  /* ======================= catalog actions ======================= */
  function personErr(ctx, person, what) {
    if (!C().persona(person)) return 'Choose who you are working as first.';
    if (ctx.user && ctx.by && ctx.by !== person && !C().can(ctx.by, 'settings')) return 'You can only change your own ' + what + '.';
    return null;
  }
  function trailAdd(w, key, ctx, what) {
    var s = CB.slice(w), tr = assign({}, s.trail), list = (tr[key] || []).concat([{ tick: ctx.tick, by: ctx.by || 'user', what: what }]);
    tr[key] = list.slice(-30);
    put(w, { trail: tr });
  }
  function commentPerm(ctx) {
    if (!ctx.user || !ctx.by) return null;
    if (C().can(ctx.by, 'submit') || C().can(ctx.by, 'review') || C().can(ctx.by, 'approve')) return null;
    var p = C().persona(ctx.by);
    return (p ? p.role + 's' : 'This role') + ' can read comments but not write them.';
  }
  function putComment(w, c) {
    var s = CB.slice(w), cs = s.comments, byId = assign({}, cs.byId);
    byId[c.id] = c;
    put(w, { comments: { byId: byId, order: cs.order.indexOf(c.id) < 0 ? cs.order.concat([c.id]) : cs.order } });
  }
  function getComment(w, id) { return CB.slice(w).comments.byId[id] || null; }
  // A comment in either store, found by id: {c, obj, source}.
  function findComment(w, id) {
    var c = getComment(w, id);
    if (c) return { c: c, obj: c.obj, source: 'collab' };
    var ms = w.content && w.content.messages;
    if (ms) for (var i = 0; i < ms.order.length; i++) {
      var m = ms.byId[ms.order[i]];
      var hit = m && (m.comments || []).filter(function (x) { return x.id === id; })[0];
      if (hit) return { c: hit, obj: { kind: 'message', id: m.id }, source: 'message' };
    }
    return null;
  }
  // Appends an agent's reply to a thread, as a comment kept with the collaboration state.
  function agentSay(w, ctx, obj, parentId, agentId, text, extra) {
    var c = assign({ id: 'cm-' + nextSeq(w), obj: { kind: obj.kind, id: obj.id }, by: 'agent:' + agentId, tick: ctx.tick, text: clip(text, 900), parent: parentId, resolved: false, anchor: null }, extra || {});
    putComment(w, c);
    return c;
  }
  // The rule-based reply to a fresh comment: a "why" answer, or a drafted edit, or nothing.
  function react(w, ctx, obj, comment) {
    var ms = CB.mentions(comment.text), asked = ms.agents[0] || null, t = stripMentions(comment.text);
    var edit = (asked || /\b(please|can you|could you|rename|change|set)\b/i.test(t)) && !/\bwhy\b/i.test(t) ? CB.parseEdit(w, obj, comment.text, asked) : null;
    if (edit) {
      agentSay(w, ctx, obj, comment.id, edit.agentId, 'I drafted this change for you to check. Nothing changes until someone approves it.', { edit: { agentId: edit.agentId, title: edit.title, because: edit.because, diff: edit.diff, actions: edit.actions, reversible: edit.reversible, irreversible: !!edit.irreversible, status: 'pending', inverse: null, decidedBy: null, decidedTick: null } });
      return;
    }
    var why = /\bwhy\b|\bhow come\b|\bwhat made\b|\bexplain\b/i.test(t);
    if (why && (asked || ms.people.length === 0)) {
      var a = CB.why(w, obj, asked);
      agentSay(w, ctx, obj, comment.id, a.agentId, a.text);
      return;
    }
    if (asked) agentSay(w, ctx, obj, comment.id, asked, 'I can explain why I did something here (ask “why”), or draft a change from your comment. For a change, say what and which words, for example: rename it to “New name”.');
  }

  function defs() {
    var Cat = C();
    Cat.define('collab/comment', {
      by: ['user'], label: 'Comment',
      entity: function (p) { return p && p.obj ? { kind: p.obj.kind, id: p.obj.id } : undefined; },
      validate: function (w, p, ctx) {
        var e = commentPerm(ctx); if (e) return e;
        if (!isObj(p) || !isObj(p.obj) || !KIND_LABEL[p.obj.kind]) return 'Pick something to comment on.';
        if (!CB.exists(w, p.obj)) return 'That ' + (KIND_LABEL[p.obj.kind] || 'item').toLowerCase() + ' no longer exists.';
        if (typeof p.text !== 'string' || !p.text.trim()) return 'Write a comment first.';
        if (p.text.length > 600) return 'Comments are limited to 600 characters.';
        if (p.parent) {
          var f = findComment(w, p.parent);
          if (!f || f.obj.kind !== p.obj.kind || f.obj.id !== p.obj.id) return 'The comment you are replying to is gone.';
          if (f.c.parent) return 'Reply to the first comment in the thread.';
        }
        if (p.obj.kind === 'message') { var d = Cat.get('message/comment'), er = d.validate(w, { id: p.obj.id, text: p.text, parent: p.parent || undefined, anchor: p.anchor || undefined }, ctx); if (er) return er; }
        return null;
      },
      reduce: function (w, p, ctx) {
        var comment;
        if (p.obj.kind === 'message') {
          var r = Cat.apply(w, { type: 'message/comment', payload: { id: p.obj.id, text: p.text, parent: p.parent || undefined, anchor: p.anchor || undefined } }, { origin: ctx.origin, tick: ctx.tick, by: ctx.by, note: ctx.note });
          if (!r.ok) return r.error;
          var cs = CB.entity(w, p.obj).comments; comment = cs[cs.length - 1];
        } else {
          comment = { id: 'cm-' + nextSeq(w), obj: { kind: p.obj.kind, id: p.obj.id }, by: ctx.by || 'user', tick: ctx.tick, text: p.text.trim(), parent: p.parent || null, resolved: false, anchor: p.anchor || null };
          var o2 = CB.entity(w, p.obj); if (o2 && isNum(o2.ver)) comment.ver = o2.ver;
          putComment(w, comment);
        }
        ctx.created.push(comment.id);
        react(w, ctx, p.obj, comment);
      },
      inverse: function () { return []; },
      describe: function (w, p) { return 'You commented on ' + (p && p.obj ? CB.nameOf(w, p.obj) : 'something'); }
    });
    Cat.define('collab/resolve', {
      by: ['user'], label: 'Resolve or reopen a comment',
      entity: function (p, created) { void created; return undefined; },
      validate: function (w, p, ctx) {
        var e = commentPerm(ctx); if (e) return e;
        var f = p && findComment(w, p.commentId);
        if (!f) return 'That comment is gone.';
        if (f.c.parent) return 'Resolve the first comment in the thread.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var f = findComment(w, p.commentId), on = p.resolved !== false;
        if (f.source === 'message') { var r = Cat.apply(w, { type: 'message/resolveComment', payload: { id: f.obj.id, commentId: p.commentId, resolved: on } }, { origin: ctx.origin, tick: ctx.tick, by: ctx.by }); return r.ok ? undefined : r.error; }
        putComment(w, assign({}, f.c, { resolved: on, resolvedBy: on ? (ctx.by || 'user') : null }));
      },
      inverse: function (w, p) { return [{ type: 'collab/resolve', payload: { commentId: p.commentId, resolved: p.resolved === false } }]; },
      describe: function (w, p) { return 'You ' + (p.resolved === false ? 'reopened' : 'resolved') + ' a comment'; }
    });
    // An agent turns a comment into a reviewable change (rule-based, so replay is exact).
    Cat.define('collab/suggestEdit', {
      by: ['user'], label: 'Turn a comment into an edit',
      validate: function (w, p, ctx) {
        var e = commentPerm(ctx); if (e) return e;
        var f = p && findComment(w, p.commentId);
        if (!f) return 'That comment is gone.';
        if (!CB.exists(w, f.obj)) return 'What you commented on no longer exists.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var f = findComment(w, p.commentId), ms = CB.mentions(f.c.text), edit = CB.parseEdit(w, f.obj, f.c.text, ms.agents[0] || null), parent = f.c.parent || f.c.id;
        if (!edit) { agentSay(w, ctx, f.obj, parent, ms.agents[0] || 'planner', 'I could not tell which change you want. Say what and which words, for example: rename it to “New name”, or set the tone to warm.'); return; }
        agentSay(w, ctx, f.obj, parent, edit.agentId, 'I drafted this change for you to check. Nothing changes until someone approves it.', { edit: { agentId: edit.agentId, title: edit.title, because: edit.because, diff: edit.diff, actions: edit.actions, reversible: edit.reversible, irreversible: !!edit.irreversible, status: 'pending', inverse: null, decidedBy: null, decidedTick: null } });
      },
      inverse: function () { return []; },
      describe: function () { return 'You asked an agent to turn a comment into an edit'; }
    });
    Cat.define('collab/editDecision', {
      by: ['user'], label: 'Decide on a drafted edit',
      validate: function (w, p, ctx) {
        var c = p && getComment(w, p.commentId);
        if (!c || !c.edit) return 'That drafted change is gone.';
        if (['approve', 'dismiss', 'undo'].indexOf(p.op) < 0) return 'Unknown choice.';
        if (ctx.user && ctx.by && !C().can(ctx.by, 'approve')) { var pe = C().persona(ctx.by); return (pe ? pe.role + 's' : 'This role') + ' can’t approve changes.'; }
        if (p.op === 'undo') { if (c.edit.status !== 'applied') return 'Only an applied change can be undone.'; if (c.edit.irreversible) return 'This change can’t be undone.'; return null; }
        if (c.edit.status !== 'pending') return 'Someone already decided on this change.';
        if (p.op === 'approve') {
          // Try every action's own checks against the current world before changing anything.
          for (var i = 0; i < c.edit.actions.length; i++) {
            var a = c.edit.actions[i], d = Cat.get(a.type);
            if (!d) return 'This change is no longer possible.';
            var er = d.validate ? d.validate(w, a.payload, { origin: 'user', user: true, by: ctx.by, tick: ctx.tick, agent: false, created: [] }) : null;
            if (er) return er;
          }
        }
        return null;
      },
      reduce: function (w, p, ctx) {
        var c = getComment(w, p.commentId), ed = assign({}, c.edit);
        if (p.op === 'dismiss') { ed.status = 'dismissed'; ed.decidedBy = ctx.by || 'user'; ed.decidedTick = ctx.tick; putComment(w, assign({}, c, { edit: ed })); return; }
        if (p.op === 'undo') {
          var meta0 = { origin: 'user', tick: ctx.tick, by: ctx.by };
          for (var k = 0; k < ed.inverse.length; k++) { var ru = Cat.apply(w, ed.inverse[k], meta0); if (!ru.ok) return 'Couldn’t undo: ' + ru.error; }
          ed.status = 'undone'; ed.undoneBy = ctx.by || 'user'; ed.undoneTick = ctx.tick; putComment(w, assign({}, c, { edit: ed })); return;
        }
        var inv = [], meta = { origin: 'user', tick: ctx.tick, by: ctx.by };
        for (var i = 0; i < ed.actions.length; i++) {
          var r = Cat.apply(w, clone(ed.actions[i]), meta);
          if (!r.ok) return 'Couldn’t apply: ' + r.error;
          inv = (r.inverse || []).concat(inv);
        }
        ed.status = 'applied'; ed.inverse = inv; ed.decidedBy = ctx.by || 'user'; ed.decidedTick = ctx.tick;
        putComment(w, assign({}, c, { edit: ed }));
      },
      inverse: function () { return []; },
      describe: function (w, p) { return 'You ' + (p.op === 'approve' ? 'approved' : p.op === 'undo' ? 'undid' : 'dismissed') + ' a drafted change'; }
    });
    // Claude's wording of an answer replaces the rule-based text of the same reply (only when connected; the facts do not change).
    Cat.define('collab/agentReply', {
      by: ['user'], label: 'Record an agent answer',
      validate: function (w, p) {
        var c = p && getComment(w, p.commentId);
        if (!c || !CB.isAgent(c.by)) return 'That answer is gone.';
        if (typeof p.text !== 'string' || !p.text.trim()) return 'The answer was empty.';
        return null;
      },
      reduce: function (w, p) { var c = getComment(w, p.commentId); putComment(w, assign({}, c, { text: clip(p.text.trim(), 900), via: 'claude' })); },
      inverse: function () { return []; },
      describe: function () { return 'Claude reworded an agent answer'; }
    });
    Cat.define('collab/inbox', {
      by: ['user'], label: 'Inbox: done, snooze',
      validate: function (w, p, ctx) {
        if (!isObj(p) || typeof p.key !== 'string') return 'Pick a row.';
        var e = personErr(ctx, p.person, 'inbox'); if (e) return e;
        if (['done', 'reopen', 'snooze', 'unsnooze'].indexOf(p.op) < 0) return 'Unknown choice.';
        if (p.until !== undefined && p.until !== null && !(isNum(p.until) && p.until > w.meta.tick)) return 'Pick a time in the future.';
        if (p.op === 'done' || p.op === 'snooze') { if (!CB.inboxAll(w, p.person).some(function (r) { return r.key === p.key; })) return 'That row is gone.'; }
        return null;
      },
      reduce: function (w, p) {
        var s = CB.slice(w), ib = assign({}, s.inbox), mine = assign({}, ib[p.person] || {});
        if (p.op === 'reopen' || p.op === 'unsnooze') delete mine[p.key];
        else {
          var row = CB.inboxAll(w, p.person).filter(function (r) { return r.key === p.key; })[0];
          mine[p.key] = { s: p.op === 'done' ? 'done' : 'snoozed', n: row.n, until: p.op === 'snooze' && p.until !== undefined ? p.until : null };
        }
        ib[p.person] = mine; put(w, { inbox: ib });
      },
      inverse: function (w, p) {
        var st = stateOf(w, p.person, p.key);
        if (!st) return [{ type: 'collab/inbox', payload: { person: p.person, key: p.key, op: p.op === 'done' ? 'reopen' : 'unsnooze' } }];
        return [{ type: 'collab/inbox', payload: { person: p.person, key: p.key, op: st.s === 'done' ? 'done' : 'snooze', until: st.until === null ? undefined : st.until } }];
      },
      describe: function (w, p) { return 'You marked an inbox row ' + ({ done: 'done', reopen: 'not done', snooze: 'for later', unsnooze: 'back in your inbox' })[p.op]; }
    });
    Cat.define('collab/prefs', {
      by: ['user'], label: 'Notification settings',
      validate: function (w, p, ctx) {
        var e = personErr(ctx, p && p.person, 'notification settings'); if (e) return e;
        if (!EVENTS.some(function (x) { return x.id === p.event; })) return 'Unknown notification type.';
        if (p.app === undefined && p.digest === undefined) return 'Nothing to change.';
        return null;
      },
      reduce: function (w, p) {
        var s = CB.slice(w), pr = assign({}, s.prefs), mine = assign({}, pr[p.person] || {}), cur = CB.prefs(w, p.person)[p.event];
        mine[p.event] = { app: p.app === undefined ? cur.app : !!p.app, digest: p.digest === undefined ? cur.digest : !!p.digest };
        pr[p.person] = mine; put(w, { prefs: pr });
      },
      inverse: function (w, p) { var cur = CB.prefs(w, p.person)[p.event]; return [{ type: 'collab/prefs', payload: { person: p.person, event: p.event, app: cur.app, digest: cur.digest } }]; },
      describe: function (w, p) { return 'You changed a notification setting'; }
    });
    Cat.define('collab/digest', {
      by: ['user'], label: 'Digest frequency',
      validate: function (w, p, ctx) { var e = personErr(ctx, p && p.person, 'digest'); if (e) return e; return ['off', 'daily', 'weekly'].indexOf(p.freq) < 0 ? 'Pick off, daily or weekly.' : null; },
      reduce: function (w, p) { var d = assign({}, CB.slice(w).digest); d[p.person] = p.freq; put(w, { digest: d }); },
      inverse: function (w, p) { return [{ type: 'collab/digest', payload: { person: p.person, freq: CB.digestFreq(w, p.person) } }]; },
      describe: function (w, p) { return 'You set your digest to ' + p.freq; }
    });
    Cat.define('collab/away', {
      by: ['user'], label: 'Out of office and cover',
      validate: function (w, p, ctx) {
        var e = personErr(ctx, p && p.person, 'cover'); if (e) return e;
        if (p.on === false) return null;
        if (!C().persona(p.delegate) || p.delegate === p.person) return 'Pick a colleague to cover for you.';
        if (!C().can(p.delegate, 'approve')) return C().personaName(p.delegate) + ' can’t approve changes, so they can’t cover for you.';
        if (p.until !== undefined && p.until !== null && !(isNum(p.until) && p.until > w.meta.tick)) return 'Pick a return time in the future.';
        return null;
      },
      reduce: function (w, p) {
        var aw = assign({}, CB.slice(w).away);
        if (p.on === false) delete aw[p.person]; else aw[p.person] = { delegate: p.delegate, until: p.until === undefined ? null : p.until };
        put(w, { away: aw });
      },
      inverse: function (w, p) {
        var cur = CB.slice(w).away[p.person];
        return [cur ? { type: 'collab/away', payload: { person: p.person, on: true, delegate: cur.delegate, until: cur.until === null ? undefined : cur.until } } : { type: 'collab/away', payload: { person: p.person, on: false } }];
      },
      describe: function (w, p) { return p.on === false ? 'You are back, and cover ended' : 'You are away; ' + C().personaName(p.delegate) + ' covers your approvals'; }
    });
    function ruleErr(w, p, ctx) {
      if (ctx.user && ctx.by && !C().can(ctx.by, 'settings')) return 'Only an admin can change approval rules.';
      if (!isObj(p)) return 'Missing rule.';
      if (p.action !== 'any' && CB.CLASSES.indexOf(p.action) < 0) return 'Pick what the rule is about.';
      if (p.channel !== 'any' && !(MC.CH && MC.CH.LABEL && MC.CH.LABEL[p.channel])) return 'Pick a channel or any channel.';
      var th = p.threshold || { kind: 'none', value: 0 };
      if (['none', 'spend', 'audience'].indexOf(th.kind) < 0 || (th.kind !== 'none' && !(isNum(th.value) && th.value > 0 && th.value <= 1e9))) return 'A threshold needs an amount above zero.';
      if (!Array.isArray(p.approvers) || !p.approvers.length || p.approvers.length > 6 || p.approvers.some(function (a) { return !C().persona(a); })) return 'Pick who approves.';
      var rs = CB.slice(w).rules;
      if (p.id !== undefined && !rs.byId[p.id]) return 'That rule no longer exists.';
      if (p.id === undefined && rs.order.length >= 12) return 'Twelve rules is the limit. Remove one first.';
      return null;
    }
    function putRule(w, rule, remove) {
      var rs = CB.slice(w).rules, byId = assign({}, rs.byId), order = rs.order.slice();
      if (remove) { delete byId[rule.id]; order = order.filter(function (x) { return x !== rule.id; }); }
      else { if (!byId[rule.id]) order.push(rule.id); byId[rule.id] = rule; }
      put(w, { rules: { byId: byId, order: order } });
    }
    Cat.define('collab/rule', {
      by: ['user'], label: 'Approval rule',
      validate: ruleErr,
      reduce: function (w, p, ctx) {
        var id = p.id;
        if (id === undefined) { id = 'rl-' + nextSeq(w); ctx.created.push(id); }
        putRule(w, { id: id, action: p.action, channel: p.channel, threshold: { kind: (p.threshold || {}).kind || 'none', value: (p.threshold && p.threshold.kind !== 'none') ? p.threshold.value : 0 }, approvers: p.approvers.slice(), by: ctx.by || 'user', tick: ctx.tick });
      },
      inverse: function (w, p) {
        if (p.id === undefined) return [{ type: 'collab/ruleRemove', payload: { id: '$created:0' } }];
        var r = CB.slice(w).rules.byId[p.id];
        return r ? [{ type: 'collab/rule', payload: { id: r.id, action: r.action, channel: r.channel, threshold: clone(r.threshold), approvers: r.approvers.slice() } }] : [];
      },
      describe: function (w, p) { return 'You ' + (p.id ? 'changed' : 'added') + ' an approval rule'; }
    });
    Cat.define('collab/ruleRemove', {
      by: ['user'], label: 'Remove approval rule',
      validate: function (w, p, ctx) {
        if (ctx.user && ctx.by && !C().can(ctx.by, 'settings')) return 'Only an admin can change approval rules.';
        return p && CB.slice(w).rules.byId[p.id] ? null : 'That rule is already gone.';
      },
      reduce: function (w, p) { putRule(w, { id: p.id }, true); },
      inverse: function (w, p) { var r = CB.slice(w).rules.byId[p.id]; return r ? [{ type: 'collab/rule', payload: { action: r.action, channel: r.channel, threshold: clone(r.threshold), approvers: r.approvers.slice() } }] : []; },
      describe: function () { return 'You removed an approval rule'; }
    });
    // collab/seen {person, key | keys}: what this person has looked at, so a card can say what changed since. Only writes when something moved.
    Cat.define('collab/seen', {
      by: ['user'], label: 'Mark decisions as seen',
      validate: function (w, p, ctx) {
        var e = personErr(ctx, p && p.person, 'view'); if (e) return e;
        var ks = p.keys || (p.key ? [p.key] : []);
        return !Array.isArray(ks) || !ks.length || ks.length > 200 || ks.some(function (k) { return typeof k !== 'string'; }) ? 'Pick a decision.' : null;
      },
      reduce: function (w, p) {
        var ks = p.keys || [p.key], ds = CB.decisions(w), s = CB.slice(w), sn = assign({}, s.seen), mine = assign({}, sn[p.person] || {});
        ks.forEach(function (k) { var d = ds.filter(function (x) { return x.key === k; })[0]; if (d) mine[k] = CB.activity(w, d); });
        sn[p.person] = mine; put(w, { seen: sn });
      },
      inverse: function () { return []; },
      describe: function () { return 'You marked decisions as seen'; }
    });
    // "Not now" on a decision that has no dismiss of its own (a goal question or content in review): it leaves your list until something changes.
    Cat.define('collab/defer', {
      by: ['user'], label: 'Not now',
      validate: function (w, p, ctx) {
        var e = personErr(ctx, p && p.person, 'decisions'); if (e) return e;
        return CB.decisions(w).some(function (x) { return x.key === p.key; }) ? null : 'That decision is already settled.';
      },
      reduce: function (w, p, ctx) {
        var s = CB.slice(w), ib = assign({}, s.inbox), mine = assign({}, ib[p.person] || {}), d = CB.decisions(w).filter(function (x) { return x.key === p.key; })[0];
        mine['decision:' + p.key] = { s: 'snoozed', n: 1 + (d.obj ? CB.thread(w, d.obj).length : 0), until: null };
        ib[p.person] = mine; put(w, { inbox: ib });
        trailAdd(w, p.key, ctx, 'chose not now' + (p.note ? ': ' + clip(p.note, 120) : ''));
      },
      inverse: function (w, p) { return [{ type: 'collab/inbox', payload: { person: p.person, key: 'decision:' + p.key, op: 'unsnooze' } }]; },
      describe: function () { return 'You chose not now on a decision'; }
    });
    if (Cat.UNDO_TABLE) {
      Cat.UNDO_TABLE['collab/inbox'] = ['setting', 'puts the row back as it was'];
      Cat.UNDO_TABLE['collab/prefs'] = ['setting', 'restores the setting'];
      Cat.UNDO_TABLE['collab/rule'] = ['setting', 'restores the rule'];
      Cat.UNDO_TABLE['collab/ruleRemove'] = ['setting', 'brings the rule back'];
      Cat.UNDO_TABLE['collab/away'] = ['setting', 'restores your cover'];
    }
  }
  if (MC.catalog) defs();
  CB._defs = defs;
})();
