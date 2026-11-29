/* Marketing Cloud - MC.home (P7B-W1): the Home you can arrange, and the Lead's "since you were last here" digest.
   World slice `home` { role, order, hidden, pins, visit:{last, baseline} } (absent = defaults). Changes only through the logged
   catalog actions home/layout, home/pin and home/visit, so replay reproduces it. Everything else here is a pure function of the
   world it is given (never the store): layout(), pins(), digest(). The digest is owned by the Lead (the Planner role): it is a
   standing duty, an on-request skill ("what changed since I was last here?") and the first thing Home shows.
   Sections can be pinned items (goals, reports, approvals, programs), hidden and reordered; every move has a keyboard path in the
   view (buttons, not only drag). Four role layouts (CMO, channel manager, lifecycle, content) are the defaults. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var H = MC.home = MC.home || {};
  var EMPTY = [];

  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function tryDo(fn, d) { try { var r = fn(); return r === undefined ? d : r; } catch (e) { return d; } }
  function clip(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; }
  function lc(s) { s = String(s || ''); return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }

  /* ======================= sections and role layouts ======================= */
  H.SECTIONS = [
    { id: 'digest', label: 'Since you were last here' }, { id: 'pinned', label: 'Pinned' }, { id: 'goals', label: 'Goals' },
    { id: 'team', label: 'What the team did' }, { id: 'revenue', label: 'Revenue this month' }, { id: 'activity', label: 'Recent agent work' },
    { id: 'waiting', label: 'Waiting on you' }
  ];
  H.ROLES = [
    { id: 'cmo', label: 'CMO', order: ['digest', 'waiting', 'goals', 'pinned', 'revenue', 'team', 'activity'], hidden: [], line: 'Goals, decisions and revenue first.' },
    { id: 'channel', label: 'Channel manager', order: ['digest', 'pinned', 'revenue', 'goals', 'waiting', 'activity', 'team'], hidden: ['team'], line: 'Revenue and live work first; the team summary is tucked away.' },
    { id: 'lifecycle', label: 'Lifecycle', order: ['digest', 'pinned', 'waiting', 'team', 'goals', 'activity', 'revenue'], hidden: ['revenue'], line: 'Programs, what the team changed and decisions first.' },
    { id: 'content', label: 'Content', order: ['digest', 'waiting', 'pinned', 'activity', 'team', 'goals', 'revenue'], hidden: ['revenue'], line: 'Reviews and recent agent work first.' }
  ];
  var SECTION_IDS = H.SECTIONS.map(function (s) { return s.id; });
  var ROLE_IDS = H.ROLES.map(function (r) { return r.id; });
  H.MAX_PINS = 12;
  H.PIN_KINDS = ['goal', 'report', 'approval', 'program'];
  H.sectionLabel = function (id) { for (var i = 0; i < H.SECTIONS.length; i++) if (H.SECTIONS[i].id === id) return H.SECTIONS[i].label; return id; };
  H.roleDef = function (id) { for (var i = 0; i < H.ROLES.length; i++) if (H.ROLES[i].id === id) return H.ROLES[i]; return H.ROLES[0]; };
  function slice(w) { return (w && w.home) || null; }
  function fullOrder(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (id) { if (SECTION_IDS.indexOf(id) >= 0 && out.indexOf(id) < 0) out.push(id); });
    SECTION_IDS.forEach(function (id) { if (out.indexOf(id) < 0) out.push(id); });
    return out;
  }
  // The arrangement in force: { role, order, hidden, pins, custom } (custom = you changed it from the role's default).
  H.layout = function (w) {
    var s = slice(w) || {}, role = ROLE_IDS.indexOf(s.role) >= 0 ? s.role : 'cmo', d = H.roleDef(role);
    var order = fullOrder(s.order || d.order), hidden = (s.hidden || d.hidden).filter(function (id) { return SECTION_IDS.indexOf(id) >= 0; });
    return { role: role, order: order, hidden: hidden, pins: (s.pins || EMPTY).slice(), custom: !!(s.order || s.hidden) };
  };
  H.visible = function (w) { var l = H.layout(w); return l.order.filter(function (id) { return l.hidden.indexOf(id) < 0; }); };
  // Moving a section one place among the visible main sections ('waiting' always stays in the side column) (the keyboard path for drag). Returns the new full order, or null at the edge.
  H.move = function (w, id, dir) {
    var l = H.layout(w), vis = l.order.filter(function (x) { return l.hidden.indexOf(x) < 0 && x !== 'waiting'; }), i = vis.indexOf(id), j = dir === 'up' ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= vis.length) return null;
    var a = l.order.indexOf(vis[i]), b = l.order.indexOf(vis[j]), o = l.order.slice(), t = o[a];
    o[a] = o[b]; o[b] = t;
    return o;
  };

  /* ======================= pins ======================= */
  function proposalOf(w, id) { return w && w.proposals && w.proposals.byId[id] || null; }
  // Resolve a pin to what Home shows, or null when the thing is gone: { kind, id, title, sentence, route, focus }.
  H.resolvePin = function (w, pin) {
    if (!pin) return null;
    var x;
    if (pin.kind === 'goal') {
      x = w.missions && w.missions.byId[pin.id];
      if (!x) return null;
      var r = tryDo(function () { return MC.metrics.mission(w, x.id); }, null);
      return { kind: 'goal', id: pin.id, title: x.goalText, sentence: x.status === 'done' || x.status === 'stopped' ? (x.status === 'done' ? 'Finished.' : 'Stopped.') : (r && r.text ? r.text : 'In progress.'), route: 'missions/' + x.id };
    }
    if (pin.kind === 'report') {
      x = MC.reports && MC.reports.get ? MC.reports.get(w, 'reports', pin.id) || MC.reports.get(w, 'dashboards', pin.id) : null;
      return x ? { kind: 'report', id: pin.id, title: x.name || x.title || 'Report', sentence: 'Open it in Results.', route: 'analytics', focus: { tab: 'reports' } } : null;
    }
    if (pin.kind === 'approval') {
      x = proposalOf(w, pin.id);
      return x ? { kind: 'approval', id: pin.id, title: x.title, sentence: x.status === 'pending' && !x.supersededBy ? 'Waiting for your decision.' : ('Already ' + (x.status === 'auto' ? 'done by the team' : x.status) + '.'), route: 'approvals' } : null;
    }
    if (pin.kind === 'program') {
      x = w.campaigns && w.campaigns.byId[pin.id];
      return x && x.program ? { kind: 'program', id: pin.id, title: x.name, sentence: (x.status === 'live' ? 'Live' : x.status.charAt(0).toUpperCase() + x.status.slice(1)) + '. ' + plural(tryDo(function () { return MC.programs.inProgram ? MC.programs.inProgram(w, x.id) : 0; }, 0) || 0, 'person', 'people') + ' in it.', route: 'campaigns', focus: { mode: 'detail', id: x.id } } : null;
    }
    return null;
  };
  H.pins = function (w) { return H.layout(w).pins.map(function (p) { return H.resolvePin(w, p); }).filter(Boolean); };
  H.isPinned = function (w, kind, id) { return H.layout(w).pins.some(function (p) { return p.kind === kind && p.id === id; }); };
  // What could be pinned, for the "Pin something" picker: [{ kind, id, label }].
  H.pinnable = function (w) {
    var out = [], l = H.layout(w);
    function add(kind, id, label) { if (!l.pins.some(function (p) { return p.kind === kind && p.id === id; })) out.push({ kind: kind, id: id, label: clip(label, 80) }); }
    ((w.missions && w.missions.order) || EMPTY).forEach(function (id) { var m = w.missions.byId[id]; if (m && m.status !== 'stopped') add('goal', id, m.goalText); });
    tryDo(function () { return MC.reports.reports(w); }, EMPTY).forEach(function (r) { add('report', r.id, r.name || 'Report'); });
    tryDo(function () { return MC.reports.dashboards(w); }, EMPTY).forEach(function (r) { add('report', r.id, (r.name || 'Dashboard') + ' (dashboard)'); });
    ((w.proposals && w.proposals.open) || EMPTY).forEach(function (id) { var p = proposalOf(w, id); if (p && p.status === 'pending' && !p.supersededBy) add('approval', id, p.title); });
    ((w.campaigns && w.campaigns.order) || EMPTY).forEach(function (id) { var c = w.campaigns.byId[id]; if (c && c.program) add('program', id, c.name); });
    return out;
  };

  /* ======================= the digest (the Lead's) ======================= */
  H.visit = function (w) { var s = slice(w); return s && s.visit ? s.visit : null; };
  // The time the digest counts from: the start of your previous visit, or the last day when you have not been here before.
  H.since = function (w) {
    var v = H.visit(w), t = w && w.meta ? w.meta.tick : 0;
    return v && isNum(v.baseline) ? v.baseline : Math.max(0, t - 24);
  };
  // [{ text, route, focus? }] plain sentences; { lines, since, empty }. Pure.
  H.digest = function (w, since) {
    var t = w && w.meta ? w.meta.tick : 0, lines = [];
    since = isNum(since) ? since : H.since(w);
    var M = w.missions, T = MC.time;
    function ago() { return tryDo(function () { return T.relative(since, t); }, ''); }
    // goals that ended
    ((M && M.order) || EMPTY).forEach(function (id) {
      var m = M.byId[id];
      if (m.postmortem && m.postmortem.tick > since) lines.push({ text: 'Goal ended: “' + clip(m.goalText, 70) + '”. ' + m.postmortem.lines[0].text, route: 'missions/' + id });
    });
    // goals started
    ((M && M.order) || EMPTY).forEach(function (id) {
      var m = M.byId[id];
      if (m.createdTick > since && m.status !== 'stopped') lines.push({ text: 'New goal: “' + clip(m.goalText, 70) + '”.', route: 'missions/' + id });
    });
    // decisions opened
    var opened = 0, first = null;
    ((M && M.order) || EMPTY).forEach(function (id) { ((M.byId[id].asks) || EMPTY).forEach(function (a) { if (a.status === 'open' && a.createdTick > since) { opened++; if (!first) first = { id: id, a: a }; } }); });
    var pend = ((w.proposals && w.proposals.open) || EMPTY).map(function (id) { return proposalOf(w, id); }).filter(function (p) { return p && p.status === 'pending' && !p.supersededBy && (p.tick || 0) > since; });
    if (opened) lines.push({ text: plural(opened, 'new decision') + ' for you' + (first ? ', starting with “' + clip(first.a.question, 80) + '”' : '') + '.', route: first ? 'missions/' + first.id : 'approvals' });
    if (pend.length) lines.push({ text: plural(pend.length, 'new suggestion') + ' to approve, such as “' + clip(pend[0].title, 70) + '”.', route: 'approvals' });
    // changes the team made
    var made = [];
    ((w.proposals && w.proposals.order) || EMPTY).forEach(function (id) {
      var p = proposalOf(w, id), at = p && (isNum(p.appliedTick) ? p.appliedTick : p.decidedTick);
      if (p && (p.status === 'auto' || p.status === 'applied') && isNum(at) && at > since) made.push(p);
    });
    if (made.length) lines.push({ text: 'The team made ' + plural(made.length, 'change') + (made.some(function (p) { return p.status === 'auto'; }) ? ' (' + made.filter(function (p) { return p.status === 'auto'; }).length + ' on their own, each with Undo)' : '') + '; the latest: ' + lc(clip(made[made.length - 1].title, 80)) + '.', route: 'approvals' });
    // campaigns that started or ended
    var live = [], done = [];
    ((w.campaigns && w.campaigns.order) || EMPTY).forEach(function (id) {
      var c = w.campaigns.byId[id];
      if (c.status === 'live' && c.startTick > since && c.startTick <= t) live.push(c);
      if (c.status === 'completed' && c.endTick > since && c.endTick <= t) done.push(c);
    });
    if (live.length) lines.push({ text: plural(live.length, 'campaign') + ' went live: ' + live.slice(0, 2).map(function (c) { return c.name; }).join(', ') + '.', route: 'campaigns', focus: { mode: 'detail', id: live[0].id } });
    if (done.length) lines.push({ text: plural(done.length, 'campaign') + ' finished: ' + done.slice(0, 2).map(function (c) { return c.name; }).join(', ') + '.', route: 'campaigns', focus: { mode: 'detail', id: done[0].id } });
    // insights and the weekly brief
    var ins = ((w.insights) || EMPTY).filter(function (i) { return i && isNum(i.tick) && i.tick > since && i.tick <= t; });
    if (ins.length) lines.push({ text: plural(ins.length, 'insight') + ' from the Insight Analyst' + (ins[ins.length - 1].title ? ', latest: ' + lc(clip(ins[ins.length - 1].title, 80)) : '') + '.', route: 'analytics' });
    var br = MC.team && MC.team.latestBrief ? MC.team.latestBrief(w) : null;
    if (br && br.tick > since) lines.push({ text: 'A new weekly brief is ready: ' + br.title + '.', route: { route: 'agents', focus: { tab: 'board' } } });
    // goals waiting on other goals, milestones overdue
    var held = 0, late = 0, today = tryDo(function () { return T.dayOf(t); }, 0);
    ((M && M.order) || EMPTY).forEach(function (id) {
      var m = M.byId[id];
      if (m.status === 'done' || m.status === 'stopped') return;
      if (tryDo(function () { return MC.missions.blockedBy(w, m).length; }, 0)) held++;
      (m.milestones || EMPTY).forEach(function (x) { if (!x.done && isNum(x.due) && x.due < today && x.due * 24 > since) late++; });
    });
    if (late) lines.push({ text: plural(late, 'milestone') + ' passed its date without being reached.', route: 'missions' });
    if (held) lines.push({ text: plural(held, 'goal') + (held === 1 ? ' is' : ' are') + ' waiting for another goal to finish.', route: 'missions' });
    var empty = !lines.length;
    if (empty) lines.push({ text: 'Nothing has changed since you were last here' + (ago() ? ' (' + ago() + ')' : '') + '.', route: null });
    return { since: since, lines: lines.slice(0, 8), more: Math.max(0, lines.length - 8), empty: empty };
  };

  /* ======================= standing duty and on-request skills (the Lead) ======================= */
  var duty = { id: 'digest', label: 'Keep Home current and say what changed', check: function (w) {
    var d = H.digest(w), n = d.empty ? 0 : d.lines.length + d.more;
    var late = 0, held = 0, today = MC.time.dayOf(w.meta.tick);
    ((w.missions && w.missions.order) || EMPTY).forEach(function (id) {
      var m = w.missions.byId[id];
      if (m.status === 'done' || m.status === 'stopped') return;
      if (MC.missions.blockedBy(w, m).length) held++;
      (m.milestones || EMPTY).forEach(function (x) { if (!x.done && isNum(x.due) && x.due < today) late++; });
    });
    if (late) return { state: 'watch', sentence: plural(late, 'milestone') + ' past its date.', route: 'missions' };
    return { state: 'ok', sentence: n ? plural(n, 'thing') + ' changed since your last visit; the digest is on Home.' : 'Nothing changed since your last visit.' + (held ? ' ' + plural(held, 'goal') + ' waiting on another goal.' : ''), route: 'home' };
  } };
  if (MC.team && MC.team.duty) MC.team.duty('lead', duty); else (MC._pendingDuties = MC._pendingDuties || []).push(['lead', duty]);

  function has(t, re) { return re.test(String(t || '').toLowerCase()); }
  function skill(roleId, def) { if (MC.ask && MC.ask.skill) MC.ask.skill(roleId, def); else (MC._pendingSkills = MC._pendingSkills || []).push([roleId, def]); }
  skill('lead', {
    id: 'catch-up', label: 'What changed since I was last here?',
    match: function (t) { return has(t, /\b(since (i|we) (was|were|last)|catch me up|what('s| is| has)? (new|changed|happened)|what did i miss|bring me up to speed)\b/) ? 0.92 : 0; },
    run: function (w) {
      var d = H.digest(w);
      return { kind: 'answer', text: d.lines.map(function (l) { return l.text; }).join(' '), evidence: d.lines.filter(function (l) { return l.route; }).slice(0, 4).map(function (l) { return { label: clip(l.text, 50), route: typeof l.route === 'string' ? l.route : l.route.route, focus: l.focus || (l.route && l.route.focus) || {} }; }) };
    }
  });
  skill('lead', {
    id: 'goal-postmortem', label: 'How did a goal go?',
    match: function (t) { return has(t, /\b(post.?mortem|how did (the|that|our|my) .*goal (go|do)|what did we learn from)\b/) ? 0.9 : 0; },
    run: function (w) {
      var ended = ((w.missions && w.missions.order) || EMPTY).map(function (id) { return w.missions.byId[id]; }).filter(function (m) { return m && (m.status === 'done' || m.status === 'stopped'); });
      if (!ended.length) return { kind: 'answer', text: 'No goal has ended yet. The post-mortem is written the day one does.' };
      var m = ended[ended.length - 1], pm = m.postmortem || (MC.missions.buildPostmortem ? MC.missions.buildPostmortem(w, m) : null);
      return { kind: 'answer', text: '“' + clip(m.goalText, 70) + '”: ' + (pm ? pm.lines.slice(0, 4).map(function (l) { return l.text; }).join(' ') : 'No post-mortem yet.'), evidence: [{ label: 'Open the goal', route: 'missions/' + m.id, focus: {} }] };
    }
  });
  skill('experiments', {
    id: 'goal-test', label: 'Test or hold out on a goal',
    match: function (t) { return has(t, /\b(test|holdout|hold out|a\/b)\b/) && has(t, /\bgoal\b/) ? 0.85 : 0; },
    run: function (w) {
      var live = ((w.missions && w.missions.order) || EMPTY).map(function (id) { return w.missions.byId[id]; }).filter(function (m) { return m && m.status !== 'done' && m.status !== 'stopped'; });
      if (!live.length) return { kind: 'answer', text: 'There is no goal in progress to test.' };
      var m = live[0], o = MC.missions.testOffer(w, m, 'variants'), h = MC.missions.testOffer(w, m, 'holdout');
      return { kind: 'answer', text: o.ok ? o.sentence : (h.ok ? h.sentence : o.error), evidence: [{ label: 'Open the goal and add the test', route: 'missions/' + m.id, focus: {} }] };
    }
  });

  /* ======================= logged actions ======================= */
  var C = MC.catalog, assign = Object.assign;
  function normList(l) { return l === null || l === undefined ? null : (Array.isArray(l) ? l : false); }
  if (C && C.define) {
    C.define('home/layout', {
      by: ['user'], label: 'Arrange Home',
      validate: function (w, p) {
        p = p || {};
        if (p.role !== undefined && ROLE_IDS.indexOf(p.role) < 0) return 'Pick one of the layouts.';
        var o = normList(p.order), h = normList(p.hidden);
        if (o === false || h === false) return 'Sections must be a list.';
        if ((o || EMPTY).some(function (id) { return SECTION_IDS.indexOf(id) < 0; }) || (h || EMPTY).some(function (id) { return SECTION_IDS.indexOf(id) < 0; })) return 'That section does not exist.';
        if (p.role === undefined && o === null && h === null && !p.reset) return 'Nothing to change.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var s = assign({ role: 'cmo', order: null, hidden: null, pins: [], visit: null }, w.home || {});
        if (p.reset) { s.order = null; s.hidden = null; }
        if (p.role !== undefined) { s.role = p.role; if (p.order === undefined && p.hidden === undefined) { s.order = null; s.hidden = null; } }
        if (p.order !== undefined) s.order = p.order === null ? null : fullOrder(p.order);
        if (p.hidden !== undefined) s.hidden = p.hidden === null ? null : p.hidden.filter(function (id, i, a) { return a.indexOf(id) === i; });
        s.updatedTick = ctx.tick;
        w.home = s;
      },
      inverse: function (w) { var s = w.home || {}; return [{ type: 'home/layout', payload: { role: ROLE_IDS.indexOf(s.role) >= 0 ? s.role : 'cmo', order: s.order || null, hidden: s.hidden || null } }]; },
      describe: function (w, p) { return p && p.role ? 'You switched Home to the ' + H.roleDef(p.role).label + ' layout' : (p && p.reset ? 'You reset Home to its default layout' : 'You rearranged Home'); }
    });
    C.define('home/pin', {
      by: ['user'], label: 'Pin to Home',
      validate: function (w, p) {
        p = p || {};
        if (H.PIN_KINDS.indexOf(p.kind) < 0) return 'You can pin goals, reports, approvals and programs.';
        var on = p.on !== false, have = H.isPinned(w, p.kind, p.id);
        if (on && have) return 'Already pinned.';
        if (!on && !have) return 'That is not pinned.';
        if (on && !H.resolvePin(w, { kind: p.kind, id: p.id })) return 'That no longer exists.';
        if (on && H.layout(w).pins.length >= H.MAX_PINS) return 'Home keeps up to ' + H.MAX_PINS + ' pins. Unpin one first.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var s = assign({ role: 'cmo', order: null, hidden: null, pins: [], visit: null }, w.home || {}), on = p.on !== false;
        s.pins = on ? (s.pins || []).concat([{ kind: p.kind, id: String(p.id) }]) : (s.pins || []).filter(function (x) { return !(x.kind === p.kind && x.id === p.id); });
        s.updatedTick = ctx.tick;
        w.home = s;
      },
      inverse: function (w, p) { return [{ type: 'home/pin', payload: { kind: p.kind, id: p.id, on: p.on === false } }]; },
      describe: function (w, p) { var x = H.resolvePin(w, { kind: p.kind, id: p.id }); return (p.on === false ? 'You unpinned ' : 'You pinned ') + (x ? '“' + clip(x.title, 50) + '”' : 'an item') + (p.on === false ? ' from Home' : ' to Home'); }
    });
    // A visit: the digest counts from the start of your previous visit. Not shown in the feed; replayed like every action.
    C.define('home/visit', {
      by: ['user'], label: 'Open Home',
      validate: function () { return null; },
      reduce: function (w, p, ctx) {
        var s = assign({ role: 'cmo', order: null, hidden: null, pins: [], visit: null }, w.home || {}), v = s.visit;
        if (p && p.markRead) s.visit = { last: ctx.tick, baseline: ctx.tick };
        else if (!v) s.visit = { last: ctx.tick, baseline: Math.max(0, ctx.tick - 24) };
        else s.visit = { last: ctx.tick, baseline: ctx.tick - v.last >= 3 ? v.last : v.baseline };
        w.home = s;
      },
      inverse: function () { return []; },
      describe: function (w, p) { return p && p.markRead ? 'You marked the digest as read' : 'You opened Home'; }
    });
    if (C.UNDO_TABLE) {
      C.UNDO_TABLE['home/layout'] = ['setting', 'puts the earlier arrangement back'];
      C.UNDO_TABLE['home/pin'] = ['setting', 'pins or unpins it again'];
      C.UNDO_TABLE['home/visit'] = ['setting', 'only moves the digest marker'];
    }
  }
})();
