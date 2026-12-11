/* Marketing Cloud - MC.moments: agents speak up at the right moment, and never more than you allow (G2, L0 prototype).
   A MOMENT is something you just did (opened Home, saved a design). The moment bus turns it into one short agent turn in the companion thread for
   where you are, saying WHY NOW. Two kinds:
     - free moments (the Home brief, a pre-publish check): they are asked for by the act itself, so they do not use the budget;
     - nudges (uninvited): at most MC.moments.config.max per session (default 3, "balanced"); the next one is refused with reason 'budget'.
   Each moment fires at most once per trigger (its dedupe key). The budget lives in memory for the page session, not in the world: what an
   agent said is a logged thread/say (so replay is exact); how many times it may interrupt you this session is not world state.
   API: MC.moments.fire(id, info, args) -> {ok, shown, reason?, threadId?, turnId?}; nudge(spec); budget(); reset(); subscribe(fn) (fn gets the last moment).
   Wired now: 'home-open' (the brief) and 'save' (a one-line review when the builder's checks find something, with the fix as a diff component). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var M = MC.moments = MC.moments || {};
  var T = function () { return MC.threads; };
  function world() { return MC.store.getState(); }
  function report(e) { if (window.console && console.error) console.error(e); }
  function cap(s, n) { s = typeof s === 'string' ? s : ''; return s.length > n ? MC.util.balanceQuotes(s.slice(0, n - 1) + '…') : s; }

  M.config = { max: 3 };
  var used = 0, fired = {}, subs = [], last = null;
  M.budget = function () { return { max: M.config.max, used: used, left: Math.max(0, M.config.max - used) }; };
  M.setMax = function (n) { M.config.max = Math.max(0, Math.min(10, n | 0)); };
  M.reset = function () { used = 0; fired = {}; last = null; };
  M.last = function () { return last; };
  M.subscribe = function (f) { subs.push(f); return function () { subs = subs.filter(function (x) { return x !== f; }); }; };
  function announce(m) { last = m; subs.slice().forEach(function (f) { try { f(m); } catch (e) { report(e); } }); }

  // speak(spec) -> {ok, shown, reason?}. spec: {id, dedupe?, info (thread context), roleId, result, why, uninvited?: true (default) | false}
  function speak(spec) {
    var uninvited = spec.uninvited !== false, dk = (spec.dedupe || spec.id) + '@' + T().key(spec.info);
    if (fired[dk]) return { ok: true, shown: false, reason: 'already' };
    if (uninvited && used >= M.config.max) return { ok: true, shown: false, reason: 'budget' };
    var r = T().speak(spec.info, spec.roleId, T().clean(spec.result), { id: spec.id, why: spec.why, uninvited: uninvited });
    if (!r.ok) return { ok: false, shown: false, reason: r.error || 'failed' };
    fired[dk] = true;
    if (uninvited) used++;
    announce({ id: spec.id, threadId: r.threadId, turnId: r.turnId, uninvited: uninvited, at: Date.now() });
    return { ok: true, shown: true, threadId: r.threadId, turnId: r.turnId };
  }
  // nudge(spec): an uninvited, budgeted moment. The caller says why now.
  M.nudge = function (spec) { return speak(Object.assign({}, spec, { uninvited: true })); };

  /* ---- the moments ---- */
  var defs = {};
  M.define = function (id, fn) { defs[id] = fn; };
  M.fire = function (id, info, args) {
    var f = defs[id];
    if (!f) return { ok: false, shown: false, reason: 'unknown' };
    try { return f(info, args || {}) || { ok: true, shown: false, reason: 'nothing' }; } catch (e) { report(e); return { ok: false, shown: false, reason: 'error' }; }
  };

  // Opening Home: the daily brief (G6). Free (you opened the app). Once per session. MC.decisions.brief adds what the team did (with Undo) and the two
  // decisions worth your time, a decision card first.
  var HOME_INFO = { route: 'home', object: null, part: '', label: 'Home', builder: null };
  M.HOME = HOME_INFO;
  M.define('home-open', function (info) {
    var w = world(), b = MC.decisions && MC.decisions.brief ? MC.decisions.brief(w) : T().brief(w), res = speak({ id: 'brief', info: info, roleId: b.roleId, result: b.result, why: b.why, uninvited: false });
    if (res.shown && T().claudeOn()) T().polishBrief(res.threadId, res.turnId);
    return res;
  });

  // A new simulated day: the end-of-day recap in the Home thread. Free: a day ending is not something that interrupts you.
  M.define('day-end', function (info, args) {
    if (!MC.decisions || !MC.decisions.recap) return { ok: true, shown: false, reason: 'nothing' };
    var w = world(), r = MC.decisions.recap(w), day = Math.floor(w.meta.tick / 24);
    return speak({ id: 'recap', dedupe: 'recap:' + day, info: HOME_INFO, roleId: r.roleId, result: r.result, why: r.why, uninvited: false });
  });

  // Saving a design: if the checks find something, say so in one line and offer the fix. Counts against the budget (you did not ask).
  // args: { doc, res (MC.channels.lint result) }. The fix is a pending diff on the open object: Keep or Drop, nothing is saved by it.
  M.define('save', function (info, args) {
    var CH = MC.channels, res = args.res, doc = args.doc;
    if (!CH || !res || !doc || !res.issues || !res.issues.length) return { ok: true, shown: false, reason: 'clean' };
    var rank = { error: 0, warn: 1, info: 2 }, fixable = res.issues.filter(function (i) { return i.fix && i.severity !== 'info'; });
    fixable.sort(function (a, b) { return (rank[a.severity] - rank[b.severity]) || (a.id < b.id ? -1 : 1); });
    var top = fixable[0];
    if (!top) return { ok: true, shown: false, reason: 'nothing to fix' };
    var after = null;
    try { after = CH.applyFix(doc, top); } catch (e) { report(e); return { ok: true, shown: false, reason: 'no fix' }; }
    var items = [], bf = doc.fields || {}, af = (after && after.fields) || {}, show = T().show;
    Object.keys(af).sort().forEach(function (k) {
      if (JSON.stringify(af[k]) === JSON.stringify(bf[k]) || /^(link)$/.test(k) && typeof af[k] !== 'string') return;
      items.push({ key: k, label: ((args.labels || {})[k]) || k.replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, function (c) { return c.toUpperCase(); }), part: args.partOf ? args.partOf(k) : undefined, field: k, before: show(bf[k]), after: show(af[k]), value: af[k] });
    });
    if (!items.length) return { ok: true, shown: false, reason: 'no change' };
    var more = fixable.length - 1, serious = top.severity === 'error';
    var text = cap(top.title + '. ' + (top.detail || ''), 200);
    return speak({ id: 'save-review', dedupe: 'save:' + fixable.map(function (i) { return i.id; }).join('+'), info: info, roleId: 'reviewer',
      why: serious ? 'You just saved, and this check would stop it going out.' : 'You just saved, and this is worth fixing before it goes out.',
      result: { text: text, steps: ['Ran the checks on what you saved', 'Found ' + (more > 0 ? (more + 1) + ' things to fix; this one first' : 'one thing to fix'), 'Wrote the fix'], parts: [{ type: 'diff', items: items }] } });
  });

  /* ======================= the contexts the active surfaces talk in ======================= */
  M.goalInfo = function (m) { return { route: 'goal', object: { kind: 'goal', id: m.id }, part: '', label: cap(m.goalText, 60), roleId: 'lead', builder: null }; };
  M.INBOX = { route: 'inbox', object: { kind: 'inbox', id: 'all' }, part: '', label: 'your inbox', roleId: 'lead', builder: null };
  M.itemInfo = function (key, label, roleId) { return { route: 'inbox', object: { kind: 'inbox', id: key }, part: '', label: cap(label, 60), roleId: roleId || 'lead', builder: null, ctx: { roleId: roleId || 'lead' } }; };
  M.launchInfo = function (c) { return { route: 'campaigns', object: { kind: 'campaign', id: c.id }, part: 'launch', label: 'launching ' + cap(c.name, 50), roleId: 'planner', builder: null, ctx: { roleId: 'planner' } }; };
  M.planInfo = function () { return { route: 'campaigns', object: { kind: 'plan', id: 'new' }, part: '', label: 'your campaign brief', roleId: 'planner', builder: null, ctx: { roleId: 'planner' } }; };
  function uiState() { try { return MC.uiStore.getState(); } catch (e) { return {}; } }

  /* ---- pause: you have been looking at a page for a while and there is something worth saying (budgeted) ---- */
  M.config.idleMs = 20000;
  M.define('pause', function (info, args) {
    args = args || {};
    var w = world(), ui = uiState(), route = args.route || ui.route, goalId = args.goalId || (route === 'missions' ? ui.missionFocus : null), D = MC.decisions;
    if (route === 'approvals' && D) {
      var cards = D.find(w), lows = [];
      try { lows = MC.collab.decisions(w).filter(function (d) { return d.type === 'proposal' && d.risk === 'low' && MC.collab.canDecide(w, (ui.persona || 'admin'), d).ok; }); } catch (e) { lows = []; }
      if (cards.length) {
        var c = cards[0];
        return M.nudge({ id: 'pause-inbox', dedupe: 'pause-inbox:' + c.key, info: M.INBOX, roleId: 'lead', why: 'You have been on your inbox for a while, and two agents disagree.',
          result: { text: 'Two agents disagree: ' + c.title + '. Both sides are in your inbox with my recommendation.', steps: ['Compared the pending proposals', 'Found two that cannot both go ahead'], parts: [{ type: 'decision', key: c.key, kind: c.kind, title: c.title, ids: c.ids, positions: c.positions, evidence: c.evidence, recommendation: c.recommendation, options: c.options }] } });
      }
      if (lows.length > 1) {
        var ids = lows.map(function (d) { return d.id; }).slice(0, 12);
        return M.nudge({ id: 'pause-inbox', dedupe: 'pause-inbox:lows:' + ids.join(','), info: M.INBOX, roleId: 'lead', why: 'You have been on your inbox for a while, and these are all low risk.',
          result: { text: plural(ids.length, 'low-risk suggestion looks', 'low-risk suggestions look') + ' fine to me. Approve them together?', steps: ['Read each suggestion', 'Kept the low-risk ones'], parts: [{ type: 'options', options: [{ label: 'Approve all ' + ids.length + ' low-risk', primary: true, act: { type: 'proposal/approveMany', payload: { ids: ids } } }], undo: 'Each change keeps its own Undo.' }] } });
      }
      return { ok: true, shown: false, reason: 'nothing' };
    }
    if (route === 'missions' && goalId && w.missions && w.missions.byId[goalId]) {
      var m = w.missions.byId[goalId], r = null, ask = (m.asks || []).filter(function (a) { return a.status === 'open'; })[0];
      try { r = MC.metrics.mission(w, m.id); } catch (e2) { r = null; }
      if (ask) return M.nudge({ id: 'pause-goal', dedupe: 'pause-goal:' + m.id + ':' + ask.id, info: M.goalInfo(m), roleId: 'lead', why: 'You have been on this goal for a while, and a question of yours is holding it up.',
        result: { text: 'A decision is holding this goal: ' + ask.question, steps: ['Read the open question'], parts: [{ type: 'options', title: ask.question, agentId: ask.agentId, options: (ask.options || []).slice(0, 3).map(function (o) { return { label: o, primary: o === ask.default, act: { type: 'mission/answer', payload: { id: m.id, askId: ask.id, answer: o } } }; }) }] } });
      if (r && r.band === 'behind') return M.nudge({ id: 'pause-goal', dedupe: 'pause-goal:' + m.id + ':behind', info: M.goalInfo(m), roleId: 'lead', why: 'You have been on this goal for a while, and it is behind pace.',
        result: { text: 'This goal is behind pace. I can show what would make it miss, with a step for each.', steps: ['Compared the pace with the target'], parts: [{ type: 'options', options: [{ label: 'What would make this miss?', primary: true, reply: 'What would make this miss?' }] }] } });
    }
    return { ok: true, shown: false, reason: 'nothing' };
  });
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }

  /* ---- metric-move: a goal's forecast crossed behind or ahead (budgeted) ---- */
  M.define('metric-move', function (info, args) {
    args = args || {};
    var w = world(), m = w.missions && w.missions.byId[args.goalId];
    if (!m) return { ok: true, shown: false, reason: 'nothing' };
    var r = null; try { r = MC.metrics.mission(w, m.id); } catch (e) { r = null; }
    var WORD = { behind: 'behind pace', on: 'on pace', ahead: 'ahead of pace' }, o = m.objective || {}, f = r && r.forecast && typeof r.forecast === 'object' ? r.forecast.value : (r ? r.forecast : null), tail = '';
    try { if (typeof f === 'number' && isFinite(f)) tail = ' At this pace it ends near ' + MC.lead.fmtMetric(o.metric, f) + ' against ' + MC.lead.fmtMetric(o.metric, o.target) + '.'; } catch (e2) { tail = ''; }
    var worse = args.to === 'behind';
    return M.nudge({ id: 'metric-move', dedupe: 'metric:' + m.id + ':' + args.from + '>' + args.to + '@' + Math.floor(w.meta.tick / 24), info: M.goalInfo(m), roleId: 'lead',
      why: 'The forecast moved from ' + (WORD[args.from] || args.from) + ' to ' + (WORD[args.to] || args.to) + ' since you last looked.',
      result: { text: cap('“' + cap(m.goalText, 70) + '” is now ' + (WORD[args.to] || args.to) + '.' + tail, 300), steps: ['Compared the forecast with the target', 'Saw it cross the pace line'],
        parts: [{ type: 'options', options: worse ? [{ label: 'What would make this miss?', primary: true, reply: 'What would make this miss?' }, { label: 'Open the goal', reply: 'How is it going?' }] : [{ label: 'How is it going?', reply: 'How is it going?' }] }] } });
  });

  /* ---- publish: launch pre-flight (free: you asked to go live). The agent fixes what policy lets it fix, and asks about the rest. ---- */
  M.define('publish', function (info, args) {
    args = args || {};
    var w = world(), c = w.campaigns && w.campaigns.byId[args.campaignId], D = MC.decisions;
    if (!c || !D) return { ok: true, shown: false, reason: 'nothing' };
    var pf = D.preflight(w, c), undoOf = [], doneText = [], failed = null;
    pf.fix.forEach(function (f) {
      if (failed) return;
      var inv = []; try { inv = MC.catalog.inverse(world(), { type: f.type, payload: f.payload }) || []; } catch (e) { inv = []; }
      var r = MC.store.dispatch({ type: f.type, payload: f.payload });
      if (!r || !r.ok) { failed = (r && r.error) || 'That fix did not go through.'; return; }
      undoOf.push({ text: f.text, undo: inv[0] ? { type: inv[0].type, payload: inv[0].payload } : null });
      doneText.push(f.text);
    });
    var after = D.preflight(world(), world().campaigns.byId[c.id]);
    // one row per fix, each with its own Undo (the inverse of exactly that action)
    var fixedRows = pf.fix.map(function (f, i) { return { id: 'fix' + i, label: f.label || 'Fix', status: 'fixed', detail: f.text + '.', undo: (undoOf[i] || {}).undo || undefined }; });
    var finalRows = after.rows;
    var order = { fixed: 0, ask: 1, pass: 2 }, rowsOut = fixedRows.concat(finalRows).sort(function (a, b) { return (order[a.status] || 0) - (order[b.status] || 0); });
    var asks = after.asks, parts = [{ type: 'preflight', campaignId: c.id, summary: after.nAsk ? plural(after.nAsk, 'thing needs', 'things need') + ' you.' : 'Ready to go.', rows: rowsOut }];
    if (asks[0]) {
      var a = asks[0], opts = [];
      if (a.fix && a.fix.kind === 'review') opts.push({ label: 'Ask Legal to review it', primary: true, act: { type: 'launch/requestReview', payload: { id: c.id } } });
      parts.push({ type: 'options', title: a.label.replace(/\?$/, '') + ': ' + String(a.detail).replace(/\.+$/, '') + '.', options: opts.concat([{ label: 'Why is this a problem?', reply: 'Why is ' + a.label.toLowerCase().replace(/\?$/, '') + ' a problem?' }]) });
      parts.push({ type: 'link', label: 'Open the launch checklist', route: 'campaigns', focus: { mode: 'detail', id: c.id, tab: 'readiness' } });
    }
    var summary = (doneText.length ? 'I made ' + plural(doneText.length, 'fix', 'fixes') + ' for you. ' : 'Nothing needed fixing. ') + (after.nAsk ? plural(after.nAsk, 'thing needs', 'things need') + ' you before it can go.' : 'It is ready to schedule.');
    return speak({ id: 'preflight', dedupe: 'preflight:' + c.id + ':' + w.meta.tick, info: M.launchInfo(c), roleId: 'planner', uninvited: false,
      why: 'You asked to schedule this campaign.',
      result: { text: summary + (failed ? ' One fix did not go through: ' + failed : ''), steps: ['Read the launch checklist and the guardrails'].concat(doneText.length ? doneText : ['Found nothing I am allowed to fix']), parts: parts } });
  });

  /* ======================= watchers: what turns real events into moments ======================= */
  var started = false, lastActive = Date.now(), lastDay = null, lastTick = null, bands = {}, idleTimer = null;
  function checkMetrics(w) {
    var list = []; try { list = MC.missions.list(w); } catch (e) { return; }
    list.forEach(function (m) {
      if (m.status === 'stopped' || m.status === 'done') { delete bands[m.id]; return; }
      var r = null; try { r = MC.metrics.mission(w, m.id); } catch (e2) { r = null; }
      var band = r && r.band; if (band !== 'behind' && band !== 'on' && band !== 'ahead') return;
      var was = bands[m.id]; bands[m.id] = band;
      if (was && was !== band && (band === 'behind' || was === 'behind' || band === 'ahead' || was === 'ahead')) M.fire('metric-move', M.goalInfo(m), { goalId: m.id, from: was, to: band });
    });
  }
  function onStore() {
    var w = world(); if (!w || !w.meta) return;
    var tick = w.meta.tick; if (tick === lastTick) return; lastTick = tick;
    var day = Math.floor(tick / 24);
    if (lastDay === null) { lastDay = day; checkMetrics(w); return; }
    if (day > lastDay) { lastDay = day; M.fire('day-end', HOME_INFO, { day: day }); }
    checkMetrics(w);
  }
  M.checkIdle = function () {
    if (typeof document !== 'undefined' && document.hidden) return null;
    if (Date.now() - lastActive < M.config.idleMs) return null;
    lastActive = Date.now();   // one look per stretch of idleness
    return M.fire('pause', null, {});
  };
  // M.start(): begin watching (idempotent). Called by the app once it has booted.
  M.start = function () {
    if (started) return; started = true;
    try { var w0 = world(); if (w0 && w0.meta) { lastTick = w0.meta.tick; lastDay = Math.floor(w0.meta.tick / 24); checkMetrics(w0); } } catch (e) { report(e); }
    try { if (MC.store && MC.store.subscribe) MC.store.subscribe(function () { try { onStore(); } catch (e2) { report(e2); } }); } catch (e3) { report(e3); }
    if (typeof document !== 'undefined' && document.addEventListener) {
      var touch = function () { lastActive = Date.now(); };
      ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(function (ev) { document.addEventListener(ev, touch, { passive: true, capture: true }); });
      if (typeof window.setInterval === 'function') idleTimer = window.setInterval(function () { try { M.checkIdle(); } catch (e4) { report(e4); } }, 4000);
    }
  };
  M.touch = function () { lastActive = Date.now(); };
  M._setBand = function (id, band) { bands[id] = band; };   // for tests: pretend the goal was last seen in this band
})();
