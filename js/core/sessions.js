/* Marketing Cloud - MC.sessions: the one "agent session" model (P8-G; docs/research/platform-analytics-agents-refresh.md AGT-1, GOAL-2, GOAL-3).
   A session is one unit of delegated work, made readable: who did it, the plan it sits in, what it did in typed entries (did / asked / found /
   hit a problem), the evidence behind it, what it made, who reviewed it, what can be undone and who it handed work to. The same object is shown on
   a goal step, on the Team board and on the customer page (js/views/session.js), so every "who did this and why" has one answer.
   Every function is a pure read of the world passed in (never the store); ids are plain strings so the address can carry them (?session=<id>):
     g.<missionId>.<stepId>   one step of a goal           r.<roleId>   what a role is doing and has done lately           p.<profileIdx>   what the agents did to or for one person */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.sessions = MC.sessions || {};
  var EMPTY = [];

  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function tickOf(w) { return w && w.meta ? w.meta.tick : 0; }
  function tryDo(fn, d) { try { var r = fn(); return r === undefined ? d : r; } catch (e) { return d; } }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function clip(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; }
  function nameOf(agentId) { return tryDo(function () { return MC.team.name(agentId); }, null) || agentId; }
  function roleOfAgent(agentId) { return tryDo(function () { return MC.team.roleOf(agentId); }, null); }

  /* ---------------- the four kinds of entry ---------------- */
  S.TYPES = [{ id: 'did', label: 'Did' }, { id: 'asked', label: 'Asked' }, { id: 'found', label: 'Found' }, { id: 'problem', label: 'Hit a problem' }];
  S.TYPE_WORD = { did: 'Did', asked: 'Asked', found: 'Found', problem: 'Hit a problem', handoff: 'Handed over' };
  // A goal beat kind or a proposal state, as one of the four (hand-offs are their own plain kind and appear in every filter except "Asked").
  S.typeOfBeat = function (kind) {
    if (kind === 'did') return 'did';
    if (kind === 'ask') return 'asked';
    if (kind === 'replan' || kind === 'problem' || kind === 'error') return 'problem';
    if (kind === 'handoff') return 'handoff';
    return 'found';
  };

  /* ---------------- ids ---------------- */
  S.idOf = { step: function (mid, sid) { return 'g.' + mid + '.' + sid; }, role: function (rid) { return 'r.' + rid; }, person: function (idx) { return 'p.' + idx; } };
  S.parse = function (id) {
    var m = /^g\.([\w-]+)\.([\w-]+)$/.exec(String(id || ''));
    if (m) return { kind: 'step', mission: m[1], step: m[2] };
    m = /^r\.([\w-]+)$/.exec(String(id || ''));
    if (m) return { kind: 'role', role: m[1] };
    m = /^p\.(\d+)$/.exec(String(id || ''));
    if (m) return { kind: 'person', idx: +m[1] };
    return null;
  };
  S.get = function (w, id) {
    var p = S.parse(id);
    if (!p) return null;
    if (p.kind === 'step') return S.forStep(w, p.mission, p.step);
    if (p.kind === 'role') return S.forRole(w, p.role);
    return S.forPerson(w, p.idx);
  };

  /* ---------------- reviewer: who checked what this made ---------------- */
  var CUSTOMER_FACING = { copy: 1, rewrite: 1, campaign: 1, offer: 1, channel: 1, extend: 1, launch: 1, message: 1, send: 1 };
  function reviewerOf(w, m, s) {
    var G = MC.gates, rn = nameOf('reviewer');
    if (!s.artifact && !CUSTOMER_FACING[s.kind]) return { name: null, state: 'none', text: 'Not customer-facing, so nothing needed a review.' };
    var ids = [], X = MC.xref;
    if (s.artifact && s.artifact.kind === 'message') ids.push(s.artifact.id);
    var cid = s.artifact && s.artifact.kind === 'campaign' ? s.artifact.id : (m.data && m.data.campaignId);
    if (cid && X && X.messagesOfCampaign) tryDo(function () { X.messagesOfCampaign(w, cid).forEach(function (x) { if (ids.indexOf(x.id) < 0) ids.push(x.id); }); }, null);
    var vs = [];
    ids.forEach(function (id) { var v = tryDo(function () { return G.forItem(w, 'message', id); }, null); if (v) vs.push(v); });
    if (!vs.length) return { name: CUSTOMER_FACING[s.kind] ? rn : null, state: CUSTOMER_FACING[s.kind] ? 'pending' : 'none', text: CUSTOMER_FACING[s.kind] ? 'Messages from this step are checked by ' + rn + ' before they can send.' : 'Nothing here needed a review.' };
    var bad = vs.filter(function (v) { return v.verdict !== 'pass'; });
    return { name: nameOf(vs[0].agentId || 'reviewer'), state: bad.length ? 'finding' : 'pass',
      text: bad.length ? plural(bad.length, 'message') + ' of ' + vs.length + ' ' + (bad.length === 1 ? 'needs' : 'need') + ' a look: ' + clip((bad[0].reasons && bad[0].reasons[0]) || 'see the Review queue', 90) : 'Checked ' + plural(vs.length, 'message') + ': OK.' };
  }

  /* ---------------- one step of a goal ---------------- */
  var ART_LABEL = { segment: 'Audience', campaign: 'Campaign', message: 'Message', variant: 'Message version', landing: 'Landing page' };
  function artifactName(w, a) {
    if (!a) return '';
    var o = a.kind === 'segment' ? w.segments && w.segments.byId[a.id] : a.kind === 'campaign' ? w.campaigns && w.campaigns.byId[a.id] : a.kind === 'message' ? tryDo(function () { return MC.content.message(w, a.id); }, null) : null;
    return o && o.name ? o.name : (ART_LABEL[a.kind] || 'Output');
  }
  S.forStep = function (w, mid, sid) {
    var m = w && w.missions && w.missions.byId[mid], s = m && (m.plan || EMPTY).filter(function (x) { return x.id === sid; })[0];
    if (!m || !s) return null;
    var now = tickOf(w), byId = {};
    (m.plan || EMPTY).forEach(function (x) { byId[x.id] = x; });
    var activity = [];
    (m.log || EMPTY).forEach(function (b, i) {
      var mine = b.agentId === s.agentId, ty = S.typeOfBeat(b.kind);
      if (!mine && !(ty === 'handoff' && String(b.text || '').indexOf(nameOf(s.agentId)) >= 0)) return;
      activity.push({ id: 'b' + i, tick: b.tick, type: ty, actor: nameOf(b.agentId), text: b.text });
    });
    (m.asks || EMPTY).forEach(function (a) {
      if (a.stepId !== s.id && !(a.agentId === s.agentId && !a.stepId)) return;
      activity.push({ id: 'a' + a.id, tick: isNum(a.tick) ? a.tick : (isNum(a.createdTick) ? a.createdTick : now), type: 'asked', actor: nameOf(a.agentId), text: a.question,
        ask: { options: (a.options || EMPTY).slice(), recommended: a.default || null, status: a.status, answer: a.answer || null, why: a.why || '' } });
    });
    if (s.status === 'blocked' && !activity.some(function (e) { return e.ask && e.ask.status === 'open'; })) activity.push({ id: 'blk', tick: now, type: 'problem', actor: nameOf(s.agentId), text: s.note || 'Waiting on something before it can go on.' });
    // beats without a tick of their own keep the order they were written in
    activity.sort(function (a, b) { return (a.tick - b.tick) || (a.id < b.id ? -1 : 1); });
    var evidence = [];
    (s.needs || EMPTY).forEach(function (n) { var x = byId[n]; if (x) evidence.push({ label: 'Input: ' + x.title, value: x.note || (x.status === 'done' ? 'Done' : 'Not done yet') }); });
    var d = s.decision;
    if (d && (d.options || EMPTY).length) evidence.push({ label: 'Looked at', value: d.options.map(function (o) { return o.label + (o.value ? ' (' + o.value + ')' : ''); }).join('; ') });
    if (d && d.chose) evidence.push({ label: 'Chose', value: d.chose + (d.why ? ': ' + d.why : '') });
    if (s.note) evidence.push({ label: 'Result', value: s.note });
    var outputs = [];
    if (s.artifact) outputs.push({ label: (ART_LABEL[s.artifact.kind] || 'Output') + ': ' + artifactName(w, s.artifact), kind: s.artifact.kind, id: s.artifact.id });
    var made = (s.actions || EMPTY).length;
    var undo = s.status !== 'done' ? { state: 'none', text: s.status === 'working' ? 'Still working. Nothing is final until the step is done.' : 'Nothing has been done yet.' }
      : made ? { state: 'available', text: 'Made ' + plural(made, 'change') + '. Each one can be undone from its own page' + (outputs.length ? ', linked above' : '') + '.' }
      : { state: 'none', text: 'This step only read or decided; there is nothing to undo.' };
    var hand = activity.filter(function (e) { return e.type === 'handoff'; }).map(function (e) { return { tick: e.tick, text: e.text }; });
    return { id: S.idOf.step(mid, sid), kind: 'step', agentId: s.agentId, roleId: roleOfAgent(s.agentId), agentName: nameOf(s.agentId),
      title: s.title, object: { label: m.title || m.goalText, route: 'missions', focus: m.id },
      status: s.status, statusWord: { done: 'Done', working: 'Working', blocked: 'Waiting on you', queued: 'Queued', skipped: 'Skipped' }[s.status] || s.status,
      plan: (m.plan || EMPTY).map(function (x) { return { id: x.id, title: x.title, status: x.status, agentName: nameOf(x.agentId), here: x.id === s.id }; }),
      activity: activity, evidence: evidence, outputs: outputs, reviewer: reviewerOf(w, m, s), undo: undo, handoffs: hand, startedTick: s.startedTick, doneTick: s.doneTick };
  };

  /* ---------------- one role: what it is doing and has done lately ---------------- */
  function proposalsOf(w, agentIds) {
    var PR = w && w.proposals && w.proposals.byId || {};
    return Object.keys(PR).map(function (k) { return PR[k]; }).filter(function (p) { return p && agentIds.indexOf(p.agentId) >= 0; });
  }
  function targetOutput(w, p) {
    var t = p.target; if (!t || !t.id) return null;
    var nm = t.kind === 'campaign' && w.campaigns.byId[t.id] ? w.campaigns.byId[t.id].name : (t.kind === 'segment' && w.segments.byId[t.id] ? w.segments.byId[t.id].name : (ART_LABEL[t.kind] || 'Item'));
    return { label: (ART_LABEL[t.kind] || 'Item') + ': ' + nm, kind: t.kind, id: t.id };
  }
  S.forRole = function (w, roleId) {
    var TM = MC.team, r = TM && TM.role(roleId);
    if (!r) return null;
    var now = tickOf(w), ps = proposalsOf(w, r.agents), work = TM.work(w, roleId), wait = TM.waiting(w, roleId);
    var activity = [];
    ps.forEach(function (p) {
      var t = isNum(p.decidedTick) ? p.decidedTick : p.tick;
      if (p.status === 'applied' || p.status === 'auto' || p.status === 'approved') activity.push({ id: 'p' + p.id, tick: t, type: 'did', actor: nameOf(p.agentId), text: p.title, proposalId: p.id });
      else if (p.status === 'pending') activity.push({ id: 'p' + p.id, tick: p.tick, type: 'asked', actor: nameOf(p.agentId), text: p.title, proposalId: p.id, ask: { options: ['Approve', 'Not now'], recommended: p.risk === 'high' ? 'Not now' : 'Approve', status: 'open', answer: null, why: p.rationale || '' } });
      else if (p.status === 'undone' || p.status === 'rejected') activity.push({ id: 'p' + p.id, tick: t, type: 'problem', actor: nameOf(p.agentId), text: (p.status === 'undone' ? 'Undone: ' : 'Turned down: ') + p.title, proposalId: p.id });
    });
    var M = w.missions;
    if (M && M.order) M.order.forEach(function (id) {
      (M.byId[id].log || EMPTY).forEach(function (b, i) {
        if (r.agents.indexOf(b.agentId) < 0 || b.kind === 'ask') return;
        activity.push({ id: 'm' + id + i, tick: b.tick, type: S.typeOfBeat(b.kind), actor: nameOf(b.agentId), text: b.text });
      });
    });
    activity.sort(function (a, b) { return (b.tick - a.tick) || (a.id < b.id ? -1 : 1); });
    activity = activity.slice(0, 14);
    var latest = ps.filter(function (p) { return p.status === 'applied' || p.status === 'auto'; }).sort(function (a, b) { return (b.decidedTick || b.tick) - (a.decidedTick || a.tick); })[0] || null;
    var pend = ps.filter(function (p) { return p.status === 'pending'; });
    var focusP = pend[0] || latest;
    var evidence = focusP ? (focusP.evidence || EMPTY).slice(0, 6).map(function (e) { return { label: e.label, value: e.value }; }) : [];
    if (focusP && focusP.rationale) evidence.unshift({ label: 'Why', value: clip(focusP.rationale, 220) });
    var outputs = [];
    ps.filter(function (p) { return p.status === 'applied' || p.status === 'auto'; }).slice(0, 4).forEach(function (p) { var o = targetOutput(w, p); if (o && !outputs.some(function (x) { return x.id === o.id; })) outputs.push(o); });
    var undoP = latest && latest.inverse && latest.status !== 'undone' ? latest : null;
    var undo = undoP ? { state: 'available', text: 'The last change, “' + clip(undoP.title, 70) + '”, can be undone.', proposalId: undoP.id } : { state: 'none', text: 'Nothing recent to undo.' };
    var rv = tryDo(function () { return MC.gates.verdicts(w); }, EMPTY).filter(function (v) { return r.agents.indexOf(v.agentId) < 0; });
    var waitingOn = wait.length ? wait[0] : null;
    var status = !work.items.length && !wait.length ? 'idle' : (waitingOn && waitingOn.who === 'You' ? 'waiting-you' : (waitingOn ? 'waiting-agent' : 'working'));
    var hand = tryDo(function () { return TM.handoffs(w, now - 168); }, EMPTY).filter(function (h) { return r.agents.indexOf(h.fromAgent) >= 0 || h.to === roleId; })
      .slice(0, 5).map(function (h) { return { tick: h.tick, text: (h.from && TM.role(h.from) ? TM.role(h.from).title : 'A teammate') + (h.to && TM.role(h.to) ? ' to ' + TM.role(h.to).title : '') + ': ' + h.reason }; });
    return { id: S.idOf.role(roleId), kind: 'role', agentId: r.agents[0], roleId: roleId, agentName: r.title, title: r.job,
      object: { label: 'Agents', route: 'agents', focus: null }, status: status, statusWord: S.statusWord(status, waitingOn, work.items[0]),
      plan: work.items.map(function (x, i) { return { id: 'w' + i, title: x.text, status: 'working', agentName: r.title, here: i === 0 }; })
        .concat(wait.map(function (x, i) { return { id: 'q' + i, title: x.text, status: 'blocked', agentName: x.who, here: false }; })),
      activity: activity, evidence: evidence, outputs: outputs, reviewer: { name: nameOf('reviewer'), state: roleId === 'reviewer' ? 'none' : 'pass', text: roleId === 'reviewer' ? 'This role does the reviewing.' : 'Copy, journey, spend and claims changes are checked by their gate before they reach you.' + (rv.length ? '' : '') },
      undo: undo, handoffs: hand, reviews: rv.length };
  };
  // The one status vocabulary (AGT-3): Working on <x> / Waiting on you / Waiting on <agent> / Idle / Paused.
  S.statusWord = function (status, waitingOn, firstWork) {
    if (status === 'paused') return 'Paused';
    if (status === 'waiting-you') return 'Waiting on you';
    if (status === 'waiting-agent') return 'Waiting on ' + (waitingOn && waitingOn.who ? waitingOn.who : 'a teammate');
    if (status === 'working') return 'Working on ' + clip(firstWork ? firstWork.text : 'its duties', 48);
    return 'Idle, nothing due';
  };
  // For a role: its status word from the world (paused when every one of its agents is paused).
  S.roleStatus = function (w, roleId) {
    var TM = MC.team, r = TM && TM.role(roleId);
    if (!r) return { status: 'idle', word: 'Idle, nothing due' };
    var paused = r.agents.length && r.agents.every(function (a) { var e = w.agents && w.agents.byId[a]; return e && e.status === 'paused'; });
    var work = TM.work(w, roleId), wait = TM.waiting(w, roleId), first = wait[0];
    var status = paused ? 'paused' : (!work.items.length && !wait.length ? 'idle' : (first && first.who === 'You' ? 'waiting-you' : (first ? 'waiting-agent' : 'working')));
    return { status: status, word: S.statusWord(status, first, work.items[0]) };
  };

  /* ---------------- one person: what the agents did to or for them ---------------- */
  S.forPerson = function (w, idx) {
    var P = w && w.profiles;
    if (!P || !(idx >= 0 && idx < P.n)) return null;
    var activity = [], outputs = [], hand = [];
    var PR = w.proposals && w.proposals.byId || {};
    Object.keys(PR).forEach(function (k) {
      var p = PR[k];
      if (!p || !p.actions) return;
      var direct = p.actions.some(function (a) { return a && a.payload && Array.isArray(a.payload.idx) && a.payload.idx.indexOf(idx) >= 0; });
      if (!direct) return;
      var t = isNum(p.decidedTick) ? p.decidedTick : p.tick, done = p.status === 'applied' || p.status === 'auto' || p.status === 'approved';
      activity.push({ id: 'p' + p.id, tick: t, type: done ? 'did' : (p.status === 'undone' ? 'problem' : 'asked'), actor: nameOf(p.agentId), text: p.title + (done ? '' : ' (' + p.status + ')'), proposalId: p.id });
      var o = targetOutput(w, p); if (o && !outputs.some(function (x) { return x.id === o.id; })) outputs.push(o);
    });
    // a campaign change after they received it: shown once, as context, never as something that happened to them
    var enr = tryDo(function () { return MC.profile.build(w, idx).timeline; }, EMPTY).filter(function (x) { return x.kind === 'agent'; });
    enr.forEach(function (x) { if (!activity.some(function (a) { return a.text === x.title; })) activity.push({ id: x.id, tick: x.t, type: 'found', actor: x.detail || 'An agent', text: x.title, context: true }); });
    activity.sort(function (a, b) { return (b.tick - a.tick) || (a.id < b.id ? -1 : 1); });
    var n = activity.filter(function (a) { return !a.context; }).length;
    return { id: S.idOf.person(idx), kind: 'person', agentId: 'lead', roleId: null, agentName: 'The team', title: n ? plural(n, 'thing') + ' the agents did for or to this customer.' : 'The agents have not acted on this customer directly.',
      object: { label: 'this customer', route: 'audiences', focus: { profileIdx: idx } }, status: 'idle', statusWord: n ? 'Done' : 'Nothing to report',
      plan: [], activity: activity.slice(0, 12), evidence: [], outputs: outputs.slice(0, 5), reviewer: null,
      undo: { state: 'none', text: n ? 'Each change can be undone from the Approvals list or the campaign it belongs to.' : 'Nothing to undo.' }, handoffs: hand };
  };

  /* ---------------- read-only "Why?" (AGT-7): answers from the session, never changes anything ---------------- */
  S.why = function (sess) {
    if (!sess) return 'There is nothing to explain yet.';
    var lines = [];
    var did = sess.activity.filter(function (e) { return e.type === 'did'; })[0];
    if (sess.evidence.length) lines.push(sess.evidence.slice(0, 3).map(function (e) { return e.label.replace(/:$/, '') + ': ' + e.value; }).join('. ') + '.');
    if (did) lines.push(sess.agentName + ' ' + String(did.text).replace(/^./, function (c) { return c.toLowerCase(); }));
    if (sess.reviewer && sess.reviewer.text) lines.push(sess.reviewer.text);
    return lines.length ? lines.join(' ') : 'There is not enough recorded to say why. Nothing was changed by asking.';
  };
})();
