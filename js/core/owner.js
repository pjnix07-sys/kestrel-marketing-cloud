/* Marketing Cloud - MC.owner (Round 8, lane K): every goal has one lead agent who says what it is doing and what changed since you looked.
     MC.owner.of(world, goal)        -> { roleId, agentId, name }   derived from the goal's metric: win-backs -> Lifecycle Manager, revenue -> Campaign Manager,
                                                                     sign-ups -> Audience Strategist, anything else -> Lead. Pure.
     MC.owner.standing(world, goal)  -> "is sending “X” by email ..." one sentence of what it is doing this minute (MC.presence, else the plan). Pure.
     MC.owner.since(world, goal, mark) -> { text, empty, first } what changed since `mark` ({tick, value, forecast, sent}); a null mark counts from the goal's start. Pure.
     MC.owner.mark(id) / MC.owner.touch(world, goal)   the per-goal "last opened" marker. UI state kept in this browser (localStorage), never logged,
                                                        so replay stays exact. touch() is called when you leave a goal page.
     MC.owner.Line / MC.owner.Since   React pieces: the owner's mark, name and standing sentence; the since-you-looked sentence. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var O = MC.owner = MC.owner || {};
  var KEY = 'mc.goalSeen.v1', mem = {};

  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function L() { return MC.lead || {}; }
  function clip(s, n) { s = String(s || ''); return s.length > n ? (MC.util && MC.util.balanceQuotes ? MC.util.balanceQuotes(s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…') : s.slice(0, n - 1) + '…') : s; }
  function lcf(s) { s = String(s || ''); return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  function ucf(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
  function num(n) { return MC.fmt && MC.fmt.num ? MC.fmt.num(Math.round(n)) : String(Math.round(n)); }
  function day(tick) { return Math.floor(tick / 24); }
  function dayName(tick) { try { return L().dayShort(day(tick)); } catch (e) { return 'day ' + day(tick); } }
  function fm(m, v) { return L().fmtMetric ? L().fmtMetric(m.objective.metric, v) : num(v); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }

  /* ---------------- who ---------------- */
  var BY_METRIC = { reactivations: 'lifecycle', revenue: 'planner', signups: 'audience' };
  O.of = function (w, m) {
    var roleId = BY_METRIC[m && m.objective && m.objective.metric] || 'lead', A = MC.ask || {};
    return { roleId: roleId, agentId: A.agentOf ? A.agentOf(roleId) : roleId, name: roleId === 'lead' ? 'Lead' : (A.roleName ? A.roleName(roleId) : roleId) };
  };

  /* ---------------- what it is doing this minute ---------------- */
  function campaignIds(w, m) {
    var out = [];
    (m.artifacts || []).forEach(function (a) { if (a.kind === 'campaign' && w.campaigns && w.campaigns.byId[a.id]) out.push(a.id); });
    if (!out.length && m.data && m.data.campaignId) out.push(m.data.campaignId);
    return out;
  }
  function stripWho(t) { return String(t || '').replace(/^\S+(?: \S+)? (?=is )/, ''); }
  O.standing = function (w, m) {
    var ask = (m.asks || []).filter(function (a) { return a.status === 'open'; })[0], now = [], cids = campaignIds(w, m), i, p;
    if (m.status === 'done') return 'has finished this goal.';
    if (m.status === 'stopped') return 'stopped when you stopped the goal.';
    if (m.status === 'paused') return 'is paused until you resume the goal.';
    try { now = MC.presence && MC.presence.now ? MC.presence.now(w) : []; } catch (e) { now = []; }
    for (i = 0; i < now.length; i++) { p = now[i]; if (p.kind === 'step' && p.link && p.link.focus === m.id) return stripWho(p.text) + '.'; }
    for (i = 0; i < now.length; i++) {
      p = now[i];
      if (p.kind === 'send' && cids.indexOf(String(p.id).split(':')[1]) >= 0) return stripWho(p.text).replace(/^is sending/, 'is sending') + '.' + (ask ? ' One decision needs you.' : '');
    }
    if (ask) return 'is waiting on you: ' + lcf(clip(ask.question, 80)).replace(/\?$/, '') + '.';
    var next = (m.plan || []).filter(function (s) { return s.status === 'queued' && !s.held; })[0];
    if (m.phase === 'monitoring' || !next) return 'is checking the results every morning.';
    return 'is lining up the next step: ' + lcf(clip(next.title, 70)).replace(/\.$/, '') + '.';
  };

  /* ---------------- last opened (UI state, this browser) ---------------- */
  function store() { try { return window.localStorage || null; } catch (e) { return null; } }
  function readAll() {
    var s = store(), raw, o;
    try { raw = s && s.getItem(KEY); o = raw ? JSON.parse(raw) : null; } catch (e) { o = null; }
    return o && typeof o === 'object' ? o : mem;
  }
  O.mark = function (id) { var x = readAll()[id]; return x && fin(x.tick) ? x : null; };
  function snap(w, m) {
    var r = null, f = null;
    try { r = MC.metrics.mission(w, m.id); } catch (e) { r = null; }
    if (r) f = r.forecast && typeof r.forecast === 'object' ? r.forecast.value : r.forecast;
    return { tick: w.meta.tick, value: r && fin(r.value) ? r.value : (m.progress ? m.progress.value || 0 : 0), forecast: fin(f) ? Math.round(f) : null, sent: r && fin(r.sent) ? r.sent : 0, paused: m.status === 'paused' };
  }
  O.touch = function (w, m) {
    if (!w || !m || !w.meta) return;
    var all = readAll(), s = store(), c = {}, k;
    for (k in all) c[k] = all[k];
    c[m.id] = snap(w, m);
    mem = c;
    try { if (s) s.setItem(KEY, JSON.stringify(c)); } catch (e) { /* kept in memory */ }
  };
  O.snapshot = snap;

  /* ---------------- what changed ---------------- */
  var LABEL = { reactivations: 'won back', revenue: 'revenue', orders: 'orders', signups: 'sign-ups', unsubs: 'unsubscribes' };
  function sg(n) { return (n > 0 ? '+' : n < 0 ? '−' : '') ; }
  O.since = function (w, m, mark) {
    var now = snap(w, m), first = !mark || mark.tick > now.tick, base = first ? { tick: m.createdTick || 0, value: 0, forecast: null, sent: 0, paused: false } : mark;
    var o = m.objective, label = LABEL[o.metric] || 'progress', nums = [], acts = [], i, d;
    if (first) {
      nums.push(fm(m, now.value) + ' ' + label);
      if (now.sent) nums.push(num(now.sent) + ' ' + (now.sent === 1 ? 'message' : 'messages') + ' sent');
    } else {
      d = now.value - base.value;
      if (Math.abs(d) >= 0.5 || (o.metric === 'revenue' && Math.abs(d) >= 1)) nums.push(label + ' ' + sg(d) + fm(m, Math.abs(d)) + ' (' + fm(m, base.value) + ' to ' + fm(m, now.value) + ')');
      if (fin(now.forecast) && fin(base.forecast) && now.forecast !== base.forecast) nums.push('forecast ' + fm(m, base.forecast) + ' to ' + fm(m, now.forecast));
      if (now.sent > base.sent) nums.push(num(now.sent - base.sent) + ' more ' + (now.sent - base.sent === 1 ? 'message' : 'messages') + ' sent');
    }
    var t0 = base.tick, answered = (m.asks || []).filter(function (a) { return a.status === 'answered' && fin(a.answeredTick) && a.answeredTick > t0; });
    answered.slice(0, 2).forEach(function (a) { acts.push((a.by === 'you' || a.by === 'user' || !a.by ? 'you' : 'the team') + ' chose “' + clip(a.answer, 40) + '”'); });
    var steers = (m.steers || []).filter(function (s) { return fin(s.tick) && s.tick > t0; });
    if (steers.length) acts.push('you steered it: “' + clip(steers[steers.length - 1].text, 46) + '”');
    var did = 0; (m.log || []).forEach(function (b) { if (b.kind === 'did' && b.tick > t0 && b.agentId && b.agentId !== 'lead') did++; });
    var fresh = (m.asks || []).filter(function (a) { return a.status === 'open' && fin(a.createdTick) && a.createdTick > t0; }).length;
    if (did) acts.push(plural(did, 'step') + ' finished');
    var replans = (m.log || []).filter(function (b) { return b.kind === 'replan' && b.tick > t0; }).length;
    if (replans) acts.push('the plan was changed');
    if (m.status === 'paused' && !base.paused) acts.push('it is paused');
    if (m.status === 'paused' ? false : base.paused) acts.push('it was resumed');
    if (first) fresh = (m.asks || []).filter(function (a) { return a.status === 'open'; }).length;
    if (fresh) acts.push(fresh === 1 ? (first ? 'one decision needs you' : 'a new decision needs you') : fresh + (first ? ' decisions need you' : ' new decisions need you'));
    acts = acts.slice(0, 3);
    var from = first ? 'Since it started on ' + dayName(base.tick) : 'Since you looked on ' + dayName(base.tick), text;
    if (!nums.length && !acts.length) return { text: first ? 'Nothing has happened yet since it started on ' + dayName(base.tick) + '.' : 'Nothing has changed since you looked on ' + dayName(base.tick) + '.', empty: true, first: first };
    text = first ? from + ': ' + nums.join(', ') + '.' : ucf(nums.join(', ')) + (nums.length ? '.' : '');
    if (acts.length) { var a = acts.join(', ').replace(/, ([^,]*)$/, ' and $1'); text += (text ? ' ' : '') + ucf(a) + '.'; }
    return { text: text, empty: false, first: first, from: from };
  };

  /* ---------------- React pieces ---------------- */
  function R() { return window.React; }
  function html() { return MC.html.apply(null, arguments); }
  function Mark(p) { var C = MC.ui && MC.ui.AgentMark; return C ? html`<${C} id=${p.id} size=${p.size || 14} />` : null; }
  // props: world, m, since (also draw the since-you-looked sentence), mark (use this marker instead of the stored one), name (show "Name, for goal" form)
  O.Line = function (p) {
    var o = O.of(p.world, p.m), st = O.standing(p.world, p.m), mk = p.mark !== undefined ? p.mark : O.mark(p.m.id), sn = p.since ? O.since(p.world, p.m, mk) : null;
    return html`<div className=${'own own-line' + (p.className ? ' ' + p.className : '')} data-owner=${o.roleId}>
      <p className="own-now"><${Mark} id=${o.agentId} /><b className="own-name">${o.name}</b> <span className="own-st">${st}</span></p>
      ${sn ? html`<p className=${'own-since' + (sn.empty ? ' is-quiet' : '')}>${sn.text}</p>` : null}
    </div>`;
  };
  O.Since = function (p) {
    var sn = O.since(p.world, p.m, p.mark !== undefined ? p.mark : O.mark(p.m.id));
    return html`<p className=${'own-since' + (sn.empty ? ' is-quiet' : '') + (p.className ? ' ' + p.className : '')}>${sn.text}</p>`;
  };
  // A one-line version for lists: the mark, the name, and the since sentence.
  O.Row = function (p) {
    var o = O.of(p.world, p.m), sn = O.since(p.world, p.m, p.mark !== undefined ? p.mark : O.mark(p.m.id));
    return html`<p className=${'own own-row' + (p.className ? ' ' + p.className : '')} data-owner=${o.roleId}><${Mark} id=${o.agentId} size=${13} /><span><b className="own-name">${o.name}</b> ${sn.text}</span></p>`;
  };
  O.Mark = Mark;
})();
