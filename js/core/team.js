/* Marketing Cloud - MC.team (Agents v2, lane A1): the team of 12 roles above the agents.
   A role is a job on a marketing team: what it owns, its standing duties (checked against the world, in plain sentences),
   its on-request skills and the agent ids that do the work. Agent ids never change (saved worlds and replay depend on them);
   roles are a layer on top, and MC.team.name(agentId) is the one helper for the name a person sees.
   Everything here is a pure function of the world it is given (never the store). The only state is world.team.briefs,
   written by the logged catalog action brief/weekly. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var TM = MC.team = MC.team || {};
  var EMPTY = [];

  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function C() { return MC.catalog; }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function lc(s) { s = String(s || ''); return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  function money(n) { return MC.fmt && MC.fmt.money ? MC.fmt.money(n) : '$' + Math.round(n); }
  function list(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function tryDo(fn, dflt) { try { var r = fn(); return r === undefined ? dflt : r; } catch (e) { return dflt; } }

  /* ======================= the twelve roles (P8-D added the Data Architect) ======================= */
  // classes: the autonomy-dial action classes (guardrails POLICY_KEYS) this role acts under.
  var ROLES = [
    { id: 'lead', title: 'Planner', job: 'Team lead. Turns a goal into a plan, assigns the steps and re-plans when results drift.',
      agents: ['lead'], classes: [],
      owns: [{ label: 'Goals', route: 'missions' }, { label: 'The quarter', route: 'plan' }],
      skills: ['Plan next quarter', 'What should we do next week?'] },
    { id: 'planner', title: 'Campaign Manager', job: 'Campaign manager. Drafts campaigns, runs launch checklists and learns from each one.',
      agents: ['planner'], classes: ['send', 'spend'],
      owns: [{ label: 'Campaigns', route: 'campaigns' }, { label: 'The calendar', route: 'plan' }],
      skills: ['Plan a campaign for a date', 'Draft an event campaign'] },
    { id: 'lifecycle', title: 'Lifecycle Manager', job: 'Keeps always-on programs and journeys complete, healthy and kind to people.',
      agents: ['lifecycle', 'guard', 'sendtime'], classes: ['send'],
      owns: [{ label: 'Programs and journeys', route: 'campaigns' }, { label: 'Caps and quiet hours', route: 'agents' }],
      skills: ['Rest over-messaged people', 'Tune send times', 'Build an abandoned-cart flow', 'Why did someone not get a message?'] },
    { id: 'audience', title: 'Audience Strategist', job: 'Finds, builds and maintains the audiences you message.',
      agents: ['scout'], classes: ['audiences'],
      owns: [{ label: 'Audiences', route: 'audiences' }],
      skills: ['Find people likely to buy', 'Suggest a new segment'] },
    { id: 'copy', title: 'Copy Drafter', job: 'Copywriter. Writes and refreshes copy in your brand voice.',
      agents: ['copy'], classes: ['copy'],
      owns: [{ label: 'Messages and blocks', route: 'content' }],
      skills: ['Three subject lines', 'Make it shorter', 'Rewrite in another angle'] },
    { id: 'designer', title: 'Designer', job: 'Builds layouts and landing pages and keeps templates on brand.',
      agents: ['designer'], classes: ['copy'],
      owns: [{ label: 'Designs and landing pages', route: 'content' }],
      skills: ['Make the hero work on phones', 'A landing page for an offer'] },
    { id: 'reviewer', title: 'Brand & Compliance Reviewer', job: 'Checks every message, page and asset before it can go out.',
      agents: ['reviewer'], classes: [],
      owns: [{ label: 'The review queue', route: 'approvals' }],
      skills: ['Check this before I send it'] },
    { id: 'experiments', title: 'Experiment Lead', job: 'Designs tests, reads results honestly and calls winners only when earned.',
      agents: ['optimizer'], classes: ['send'],
      owns: [{ label: 'Experiments and variants', route: 'analytics' }],
      skills: ['Does urgency beat warmth?', 'Is this test conclusive?'] },
    { id: 'pacer', title: 'Budget Pacer', job: 'Keeps spend on plan and moves budget to what is working.',
      agents: ['pacer'], classes: ['budgets', 'spend'],
      owns: [{ label: 'Budgets', route: 'plan' }],
      skills: ['Move budget to what is working'] },
    { id: 'analyst', title: 'Insight Analyst', job: 'Explains what moved, keeps reports current and writes reviews.',
      agents: ['analyst'], classes: [],
      owns: [{ label: 'Results and reports', route: 'analytics' }],
      skills: ['Why did Tuesday drop?', 'Build me a report'] },
    /* P8-D: the 12th role. Builds and changes the model; the Steward (below) watches it. */
    { id: 'architect', title: 'Data Architect', job: 'Builds the data model: infers it from a source, proposes mappings and changes as diffs, and explains where a number comes from.',
      agents: ['architect'], classes: [],
      owns: [{ label: 'The data model', route: 'data' }, { label: 'Mappings and identity rules', route: 'data' }],
      skills: ['Add a loyalty tier from Shopify tags', 'Where does this number come from?', 'What breaks if I remove this field?'] },
    { id: 'steward', title: 'Data & Deliverability Steward', job: 'Watches data health: freshness, rejects, duplicates and consent, and sender health.',
      agents: ['steward'], classes: ['send'],
      owns: [{ label: 'Data and sender health', route: 'data' }],
      skills: ['Is our data fresh?', 'Why are bounces up?'] }
  ];
  var BYROLE = {}, ROLE_OF = {}, ROLE_NAME = {};
  ROLES.forEach(function (r) { BYROLE[r.id] = r; r.agents.forEach(function (a) { ROLE_OF[a] = r.id; }); });
  // Names the existing agents had before roles (still matched when reading old text, never shown).
  var OLD_NAMES = { guard: 'Fatigue Guard', sendtime: 'Send-Time Tuner', scout: 'Segment Scout', optimizer: 'Variant Optimizer', planner: 'Campaign Manager' };
  var SKILL_NAME = { guard: 'Rest over-messaged people', sendtime: 'Tune send times' };

  TM.roles = function () { return ROLES.slice(); };
  TM.role = function (roleId) { return BYROLE[roleId] || null; };
  TM.roleOf = function (agentId) { return ROLE_OF[agentId] || null; };
  TM.agentIds = function () { return Object.keys(ROLE_OF).sort(); };
  // The one name a person sees for an agent: its role's plain job title. 'user' is You.
  TM.name = function (agentId) {
    if (agentId === 'user') return 'You';
    var r = BYROLE[ROLE_OF[agentId]];
    return r ? r.title : null;
  };
  // What the agent does inside its role when the role has several (Lifecycle Manager: rest people, tune send times).
  TM.skillName = function (agentId) { return SKILL_NAME[agentId] || null; };
  TM.agentsOfName = function (text) {
    // Agent ids whose role title (or older name) appears in the text, for reading hand-off sentences.
    var out = [];
    text = String(text || '');
    Object.keys(ROLE_OF).sort().forEach(function (a) {
      var t = TM.name(a);
      if ((t && text.indexOf(t) >= 0) || (OLD_NAMES[a] && text.indexOf(OLD_NAMES[a]) >= 0)) out.push(a);
    });
    return out;
  };

  /* ======================= duties ======================= */
  // duty(roleId, { id, label, check(world) -> { state: 'ok'|'watch'|'needs you'|'not set up', sentence, route } })
  var duties = {};
  TM.STATES = ['ok', 'watch', 'needs you', 'not set up'];
  TM.duty = function (roleId, def) {
    if (!BYROLE[roleId] || !def || !def.id || typeof def.check !== 'function') return null;
    var l = duties[roleId] = duties[roleId] || [];
    var d = { id: def.id, label: def.label || def.id, check: def.check, fallback: !!def.fallback };
    for (var i = 0; i < l.length; i++) if (l[i].id === d.id) { l[i] = d; return d; }
    l.push(d);
    return d;
  };
  function drain() {
    var p = MC._pendingDuties;
    if (!Array.isArray(p) || !p.length) return;
    MC._pendingDuties = [];
    p.forEach(function (x) {
      if (!x) return;
      if (Array.isArray(x)) TM.duty(x[0], x[1]);
      else if (x.roleId) TM.duty(x.roleId, x.def || x);
    });
  }
  TM.drain = drain;

  function normRoute(r) { return r ? (typeof r === 'string' ? { route: r } : r) : null; }
  // Evaluated duties for a role. Placeholders only show while the role has no real duty.
  TM.duties = function (world, roleId) {
    drain();
    var l = duties[roleId] || EMPTY, real = l.filter(function (d) { return !d.fallback; });
    return (real.length ? real : l).map(function (d) {
      var r = tryDo(function () { return d.check(world); }, null);
      if (!r || TM.STATES.indexOf(r.state) < 0) r = { state: 'watch', sentence: 'Could not check this right now.', route: null };
      return { id: d.id, label: d.label, state: r.state, sentence: String(r.sentence || ''), route: normRoute(r.route) };
    });
  };
  // Worst state across a role's duties, for the card's one-word state.
  TM.roleState = function (list) {
    var rank = { 'needs you': 3, watch: 2, 'not set up': 1, ok: 0 }, best = 'ok', any = false;
    list.forEach(function (d) { any = true; if (rank[d.state] > rank[best]) best = d.state; });
    if (!any) return 'not set up';
    if (list.every(function (d) { return d.state === 'not set up'; })) return 'not set up';
    return best;
  };

  /* ======================= small readers over the world ======================= */
  function tickOf(w) { return w && w.meta ? w.meta.tick : 0; }
  function agentEnt(w, id) { return w && w.agents && w.agents.byId[id] || null; }
  function registered(id) { return !!(MC.runtime && MC.runtime.def && MC.runtime.def(id)); }
  function proposalsOf(w, ids, fn) {
    var P = w && w.proposals, out = [];
    if (!P) return out;
    (P.order || EMPTY).forEach(function (pid) { var p = P.byId[pid]; if (p && ids.indexOf(p.agentId) >= 0 && (!fn || fn(p))) out.push(p); });
    return out;
  }
  function pendingOf(w, ids) {
    var P = w && w.proposals, out = [];
    if (!P) return out;
    (P.open || EMPTY).forEach(function (pid) { var p = P.byId[pid]; if (p && p.status === 'pending' && !p.supersededBy && ids.indexOf(p.agentId) >= 0) out.push(p); });
    return out;
  }
  function liveMissions(w) {
    var M = w && w.missions;
    return M && M.order ? M.order.map(function (id) { return M.byId[id]; }).filter(function (m) { return m && m.status !== 'stopped' && m.status !== 'done'; }) : EMPTY;
  }
  function stepsOf(w, ids) {
    var out = [];
    liveMissions(w).forEach(function (m) {
      (m.plan || EMPTY).forEach(function (s) { if (ids.indexOf(s.agentId) >= 0) out.push({ m: m, s: s }); });
    });
    return out;
  }
  function openAsksOf(w, ids) {
    var out = [];
    liveMissions(w).forEach(function (m) { (m.asks || EMPTY).forEach(function (a) { if (a.status === 'open' && ids.indexOf(a.agentId) >= 0) out.push({ m: m, a: a }); }); });
    return out;
  }
  function appliedTick(p) { return isNum(p.appliedTick) ? p.appliedTick : (isNum(p.decidedTick) ? p.decidedTick : 0); }

  /* ======================= built-in duties (read the world; other lanes add theirs) ======================= */
  function campaignsBy(w, fn) { return w && w.campaigns ? w.campaigns.order.map(function (id) { return w.campaigns.byId[id]; }).filter(function (c) { return c && fn(c); }) : EMPTY; }
  TM.duty('lead', { id: 'goals', label: 'Keep every goal moving', check: function (w) {
    var ms = liveMissions(w), asks = 0;
    ms.forEach(function (m) { asks += (m.asks || EMPTY).filter(function (a) { return a.status === 'open'; }).length; });
    if (!ms.length) return { state: 'not set up', sentence: 'No goals in progress. Give the team a goal to start.', route: 'missions' };
    if (asks) return { state: 'needs you', sentence: plural(ms.length, 'goal') + ' running; ' + plural(asks, 'decision') + ' waiting on you.', route: 'missions' };
    return { state: 'ok', sentence: plural(ms.length, 'goal') + ' running, nothing waiting on you.', route: 'missions' };
  } });
  TM.duty('lead', { id: 'brief', label: 'Write the weekly brief', check: function (w) {
    var b = TM.latestBrief(w);
    return b ? { state: 'ok', sentence: 'Latest brief: ' + b.title + '.', route: { route: 'agents', focus: { tab: 'board' } } }
      : { state: 'watch', sentence: 'The first weekly brief is written on Monday morning.', route: { route: 'agents', focus: { tab: 'board' } } };
  } });
  TM.duty('planner', { id: 'calendar', label: 'Keep the campaign calendar full', check: function (w) {
    var live = campaignsBy(w, function (c) { return c.status === 'live'; }), sched = campaignsBy(w, function (c) { return c.status === 'scheduled'; });
    var drafts = campaignsBy(w, function (c) { return c.status === 'draft'; });
    if (!live.length && !sched.length && !drafts.length) return { state: 'watch', sentence: 'No campaigns yet.', route: 'campaigns' };
    return { state: 'ok', sentence: plural(live.length, 'campaign') + ' live, ' + sched.length + ' scheduled, ' + plural(drafts.length, 'draft') + '.', route: 'campaigns' };
  } });
  var MOMENT_WORD = { signup: 'Welcome', checkout: 'Cart', first_order: 'Post-purchase', lapsed: 'Win-back', browse: 'Browse', repeat: 'Reorder' };
  TM.duty('lifecycle', { id: 'coverage', label: 'Keep lifecycle coverage complete', fallback: true, check: function (w) {
    if (!MC.programs || !MC.programs.coverage) return { state: 'not set up', sentence: 'Lifecycle coverage is not available.', route: 'campaigns' };
    var cv = MC.programs.coverage(w), on = [], off = [];
    cv.moments.forEach(function (m) {
      var word = MOMENT_WORD[m.id];
      if (!word) return;
      (m.state === 'covered' ? on : off).push(word);
    });
    var route = { route: 'campaigns', focus: { tab: 'always-on' } };
    if (!on.length && !cv.programs) return { state: 'not set up', sentence: 'No always-on programs yet: ' + list(off.map(lc)) + ' are missing.', route: route };
    var s = (on.length ? list(on) + (on.length === 1 ? ' is' : ' are') + ' live' : 'Nothing key is live') + (off.length ? '; ' + list(off.map(lc)) + (off.length === 1 ? ' is' : ' are') + ' missing' : '') + '.';
    return { state: off.length ? 'watch' : 'ok', sentence: s, route: route };
  } });
  TM.duty('audience', { id: 'audiences', label: 'Keep audiences useful', fallback: true, check: function (w) {
    var n = w && w.segments ? w.segments.order.length : 0;
    return n ? { state: 'ok', sentence: plural(n, 'audience') + ' in use.', route: 'audiences' } : { state: 'not set up', sentence: 'No audiences yet.', route: 'audiences' };
  } });
  TM.duty('copy', { id: 'drafts', label: 'Keep copy fresh', fallback: true, check: function (w) {
    var n = pendingOf(w, ['copy']).length;
    return n ? { state: 'needs you', sentence: plural(n, 'draft') + ' waiting for you.', route: 'approvals' } : { state: 'ok', sentence: 'No copy drafts waiting.', route: 'content' };
  } });
  TM.duty('experiments', { id: 'tests', label: 'Run and read tests', fallback: true, check: function (w) {
    var n = campaignsBy(w, function (c) { return c.status === 'live'; }).filter(function (c) { return w.variants.order.filter(function (v) { var x = w.variants.byId[v]; return x && x.campaignId === c.id && x.status === 'live'; }).length > 1; }).length;
    return n ? { state: 'ok', sentence: plural(n, 'live campaign') + ' with variants competing.', route: 'analytics' } : { state: 'watch', sentence: 'No live campaign has variants competing yet.', route: 'analytics' };
  } });
  TM.duty('pacer', { id: 'pacing', label: 'Keep spend on plan', fallback: true, check: function (w) {
    var n = campaignsBy(w, function (c) { return c.status === 'live'; }).length, p = pendingOf(w, ['pacer']).length;
    if (p) return { state: 'needs you', sentence: plural(p, 'budget change') + ' waiting for you.', route: 'approvals' };
    return n ? { state: 'ok', sentence: 'Watching the budgets of ' + plural(n, 'live campaign') + '.', route: 'plan' } : { state: 'watch', sentence: 'No live campaigns to pace.', route: 'plan' };
  } });
  TM.duty('analyst', { id: 'insights', label: 'Explain what moved', fallback: true, check: function (w) {
    var t = tickOf(w), n = (w.insights || EMPTY).filter(function (i) { return i && isNum(i.tick) && i.tick > t - 168; }).length;
    return n ? { state: 'ok', sentence: plural(n, 'insight') + ' this week.', route: 'analytics' } : { state: 'ok', sentence: 'Nothing unusual this week.', route: 'analytics' };
  } });
  ['designer', 'reviewer', 'steward'].forEach(function (rid) {
    TM.duty(rid, { id: 'start', label: 'Standing duties', fallback: true, check: function () {
      return registered(BYROLE[rid].agents[0]) ? { state: 'ok', sentence: 'On duty. Duties appear here as it checks things.', route: BYROLE[rid].owns[0].route }
        : { state: 'not set up', sentence: 'Not switched on yet.', route: BYROLE[rid].owns[0].route };
    } });
  });
  drain();

  /* ======================= authority, in words ======================= */
  var DOES = { send: 'send', copy: 'publish copy', audiences: 'change audiences', budgets: 'change budgets', spend: 'spend money' };
  var DOING = { send: 'sending', copy: 'publishing copy', audiences: 'changing audiences', budgets: 'changing budgets', spend: 'spending money' };
  TM.authority = function (world, roleId) {
    var r = BYROLE[roleId];
    if (!r) return '';
    if (!r.classes.length) return roleId === 'reviewer' ? 'Reviews and sends work back. Never blocks you: you can approve over a finding.' : 'Reads and recommends. Acts on nothing alone.';
    var GR = MC.guardrails, eff = GR && GR.policy ? tryDo(function () { return GR.policy(world, null); }, null) : null;
    if (!eff || !eff.level) return 'Asks before it acts.';
    var alone = [], asks = [], never = [];
    r.classes.forEach(function (k) {
      var lv = eff.level[k];
      if (lv === 'off') never.push(DOES[k]); else if (GR.levelDoes(lv)) alone.push(DOES[k]); else asks.push(DOING[k]);
    });
    var parts = [];
    if (alone.length) parts.push('May ' + list(alone) + ' alone, then shows it with Undo');
    if (asks.length) parts.push((parts.length ? 'asks' : 'Asks') + ' before ' + list(asks));
    if (never.length) parts.push((parts.length ? 'will not' : 'Will not') + ' ' + list(never));
    return parts.join('; ') + '.';
  };

  /* ======================= scorecard ======================= */
  TM.scorecard = function (world, roleId) {
    var r = BYROLE[roleId], out = { accepted: 0, auto: 0, undone: 0, rejected: 0, proposed: 0, expected: null, realized: null, lo: null, hi: null, measuring: 0, ran: 0 };
    if (!r) return out;
    r.agents.forEach(function (id) {
      var a = agentEnt(world, id), s = a && a.stats;
      if (!s) return;
      out.accepted += s.applied || 0; out.auto += s.auto || 0; out.undone += s.undone || 0; out.rejected += s.rejected || 0; out.proposed += s.proposed || 0; out.ran += s.runs || 0;
    });
    var imp = tryDo(function () { return MC.select && MC.select.agentImpact ? MC.select.agentImpact(world) : null; }, null);
    if (imp) imp.rows.forEach(function (x) {
      if (r.agents.indexOf(x.agentId) < 0) return;
      if (x.status === 'measuring') out.measuring++;
      if (x.status === 'realized' && x.conclusive && isNum(x.realized)) {
        out.realized = (out.realized || 0) + x.realized;
        out.lo = (out.lo || 0) + (isNum(x.realizedLo) ? x.realizedLo : x.realized);
        out.hi = (out.hi || 0) + (isNum(x.realizedHi) ? x.realizedHi : x.realized);
      }
    });
    return out;
  };
  TM.scoreText = function (sc) {
    var done = sc.accepted + sc.auto;
    if (!done && !sc.proposed) return 'No track record yet.';
    var s = plural(done, 'change') + ' accepted' + (sc.auto ? ' (' + sc.auto + ' on their own)' : '') + ', ' + sc.undone + ' undone';
    if (sc.realized !== null) s += '; realised ' + money(sc.realized) + ' (range ' + money(sc.lo) + ' to ' + money(sc.hi) + ')';
    else if (sc.measuring) s += '; impact still measuring on ' + sc.measuring;
    return s + '.';
  };

  /* ======================= current work, waiting on, results this week ======================= */
  TM.work = function (world, roleId) {
    var r = BYROLE[roleId], ids = r ? r.agents : EMPTY;
    var props = pendingOf(world, ids), steps = stepsOf(world, ids).filter(function (x) { return x.s.status === 'working' || x.s.status === 'blocked'; });
    var reviews = roleId === 'reviewer' && MC.history && MC.history.reviewCount ? tryDo(function () { return MC.history.reviewCount(world); }, 0) : 0;
    var items = [];
    steps.slice(0, 3).forEach(function (x) { items.push({ text: x.s.title, route: { route: 'missions/' + x.m.id } }); });
    props.slice(0, 3).forEach(function (p) { items.push({ text: p.title, route: 'approvals' }); });
    if (reviews) items.push({ text: plural(reviews, 'item') + ' to review', route: 'approvals' });
    return { items: items, proposals: props.length, steps: steps.length, reviews: reviews };
  };
  // [{ who: 'You' | role title, text, route }]: what the role is waiting on.
  TM.waiting = function (world, roleId) {
    var r = BYROLE[roleId], ids = r ? r.agents : EMPTY, out = [];
    var p = pendingOf(world, ids);
    if (p.length) out.push({ who: 'You', text: plural(p.length, 'suggestion') + ' to approve', route: 'approvals' });
    openAsksOf(world, ids).slice(0, 2).forEach(function (x) { out.push({ who: 'You', text: x.a.question || 'A decision', route: 'missions/' + x.m.id }); });
    stepsOf(world, ids).filter(function (x) { return x.s.status === 'blocked' && !(x.m.asks || EMPTY).some(function (a) { return a.status === 'open' && a.agentId === x.s.agentId; }); })
      .slice(0, 2).forEach(function (x) { out.push({ who: 'a teammate', text: x.s.note || x.s.title, route: 'missions/' + x.m.id }); });
    TM.handoffs(world, tickOf(world) - 72).forEach(function (h) {
      if (ids.indexOf(h.fromAgent) >= 0 && h.to && h.to !== roleId && out.length < 4) out.push({ who: BYROLE[h.to] ? BYROLE[h.to].title : 'a teammate', text: h.reason, route: h.objectRoute });
    });
    return out.slice(0, 4);
  };
  TM.week = function (world, roleId) {
    var r = BYROLE[roleId], t = tickOf(world), since = t - 168, done = [], rev = 0;
    proposalsOf(world, r ? r.agents : EMPTY, function (p) { return p.status === 'auto' || p.status === 'applied' || p.status === 'undone'; }).forEach(function (p) {
      if (appliedTick(p) >= since) done.push(p);
    });
    var undone = done.filter(function (p) { return p.status === 'undone'; }).length;
    return { done: done.length, undone: undone, titles: done.slice(-3).reverse().map(function (p) { return p.title; }), revenue: rev };
  };
  TM.weekText = function (wk) {
    if (!wk.done) return 'Nothing changed this week.';
    return plural(wk.done, 'change') + ' this week' + (wk.undone ? ', ' + wk.undone + ' undone' : '') + (wk.titles.length ? ': ' + wk.titles.join('; ') : '') + '.';
  };

  /* ======================= hand-offs ======================= */
  // [{ tick, from: roleId, to: roleId|null, fromAgent, reason, objectRoute }] since a tick, newest first.
  TM.handoffs = function (world, sinceTick) {
    var out = [], M = world && world.missions;
    sinceTick = isNum(sinceTick) ? sinceTick : tickOf(world) - 168;
    if (M && M.order) M.order.forEach(function (id) {
      var m = M.byId[id];
      (m.log || EMPTY).forEach(function (b) {
        if (b.kind !== 'handoff' || !(b.tick >= sinceTick)) return;
        var to = null;
        TM.agentsOfName(b.text).forEach(function (a) { if (ROLE_OF[a] !== ROLE_OF[b.agentId]) to = ROLE_OF[a]; });
        out.push({ tick: b.tick, from: ROLE_OF[b.agentId] || null, fromAgent: b.agentId, to: to, reason: b.text, objectRoute: 'missions/' + m.id, objectKind: 'mission', objectId: m.id });
      });
    });
    var G = MC.gates && MC.gates.handoffs ? tryDo(function () { return MC.gates.handoffs(world, sinceTick); }, null) : null;
    (G || EMPTY).forEach(function (h) {
      if (!h) return;
      out.push({ tick: h.tick, from: ROLE_OF[h.from] || h.from, fromAgent: h.from, to: ROLE_OF[h.to] || h.to, reason: h.reason, objectRoute: h.objectRoute || null, objectKind: h.objectKind || null, objectId: h.objectId || null, attempt: h.attempt || 1, escalated: !!h.escalated });
    });
    out.sort(function (a, b) { return (b.tick - a.tick) || (a.reason < b.reason ? -1 : (a.reason > b.reason ? 1 : 0)); });
    return out;
  };

  /* P9-E (AGT-4): a hand-off is open until the thing it was about is settled. Pure read: a later passing verdict on the object, or a finished goal, resolves it. */
  TM.handoffState = function (world, h) {
    var now = tickOf(world);
    if (h && h.objectKind === 'mission' && world.missions && world.missions.byId[h.objectId]) {
      var m = world.missions.byId[h.objectId];
      if (m.status === 'done' || m.status === 'completed' || m.status === 'archived') return { state: 'resolved', text: 'Resolved: the goal is finished' };
      return { state: 'open', text: 'Open ' + Math.max(0, Math.round((now - h.tick) / 24)) + ' days, goal still running' };
    }
    if (h && h.objectKind && h.objectId && MC.gates && MC.gates.verdict) {
      var v = tryDo(function () { return MC.gates.verdict(world, h.objectKind, h.objectId); }, null);
      if (v && v.tick >= h.tick && v.verdict === 'pass') return { state: 'resolved', text: 'Resolved: the reviewer passed the new version' };
    }
    var days = Math.max(0, Math.round((now - h.tick) / 24));
    if (h && h.escalated) return { state: 'open', text: 'Sent back 3 times: waiting on you' };
    return { state: 'open', text: 'Open ' + (days === 0 ? 'today' : days + (days === 1 ? ' day' : ' days')) + ', waiting for ' + ((h.to && BYROLE[h.to]) ? BYROLE[h.to].title : 'a teammate') };
  };

  /* ======================= reversion rule: surfaced as a decision ======================= */
  // Cards proposing a lower autonomy level for the agents of a role (MC.autonomy computes the ratio; over 5% proposes lowering).
  TM.reversions = function (world, roleId) {
    var r = BYROLE[roleId];
    if (!r || !MC.autonomy || !MC.autonomy.reversionProposals) return [];
    return tryDo(function () { return MC.autonomy.reversionProposals(world, null); }, EMPTY)
      .filter(function (x) { return r.agents.indexOf(x.agentId) >= 0; })
      .map(function (x) { return { key: x.key, agentId: x.agentId, to: x.to, rate: x.rate, ran: x.ran, undone: x.undone, text: x.text.replace(/by [^(]+ were undone/, 'by ' + (BYROLE[roleId].title) + ' were undone') }; });
  };
  TM.allReversions = function (world) {
    var out = [];
    ROLES.forEach(function (r) { TM.reversions(world, r.id).forEach(function (x) { out.push(Object.assign({ roleId: r.id }, x)); }); });
    return out;
  };

  /* ======================= briefs ======================= */
  TM.briefs = function (world) {
    var T = world && world.team;
    return T && T.briefs ? T.briefs.order.map(function (id) { return T.briefs.byId[id]; }).filter(Boolean) : EMPTY;
  };
  TM.latestBrief = function (world) { var b = TM.briefs(world); return b.length ? b[b.length - 1] : null; };

  function activeRoles(world, since) {
    var per = {};
    ROLES.forEach(function (r) { var wk = TM.week(world, r.id); if (wk.done) per[r.id] = wk; });
    return per;
  }
  // The weekly CMO brief as plain data. Real workspaces: only what the data shows ("not enough data yet" when it shows nothing).
  TM.buildWeekly = function (world) {
    var t = tickOf(world), day = MC.time ? MC.time.dayOf(t) : Math.floor(t / 24), per = activeRoles(world), lines = [], ids = Object.keys(per).sort();
    var total = 0; ids.forEach(function (id) { total += per[id].done; });
    var asks = tryDo(function () { return MC.metrics.asks(world); }, null);
    var title = 'Week of ' + (MC.time && MC.time.dayLabel ? MC.time.dayLabel(day, { style: 'short' }) : 'day ' + day);
    if (total) lines.push({ text: ids.length === 1 ? BYROLE[ids[0]].title + ' made ' + plural(total, 'change') + ' this week.' : 'The agents made ' + plural(total, 'change') + ' this week: ' + list(ids.map(function (id) { return BYROLE[id].title + ' (' + per[id].done + ')'; })) + '.', route: { route: 'agents', focus: { tab: 'activity' } } });
    var realised = 0, lo = 0, hi = 0, any = false;
    ROLES.forEach(function (r) { var sc = TM.scorecard(world, r.id); if (sc.realized !== null) { any = true; realised += sc.realized; lo += sc.lo; hi += sc.hi; } });
    if (any) lines.push({ text: 'Measured impact so far: ' + money(realised) + ' (range ' + money(lo) + ' to ' + money(hi) + ').', route: { route: 'agents', focus: { tab: 'board' } } });
    var ms = liveMissions(world);
    if (ms.length) lines.push({ text: plural(ms.length, 'goal') + (ms.length === 1 ? ' was' : ' were') + ' in progress when this was written.', route: 'missions' });
    var hs = TM.handoffs(world, t - 168).length;
    if (hs) lines.push({ text: plural(hs, 'hand-off') + ' between agents.', route: { route: 'agents', focus: { tab: 'board' } } });
    var rev = TM.allReversions(world);
    rev.forEach(function (x) { lines.push({ text: x.text, route: { route: 'agents', focus: { tab: 'board' } } }); });
    var n = asks ? asks.count : 0;
    lines.push({ text: n ? plural(n, 'thing') + (n === 1 ? ' was' : ' were') + ' waiting on you when this was written.' : 'Nothing was waiting on you when this was written.', route: 'approvals' });
    if (!total && !ms.length && !any) lines.unshift({ text: 'Not enough data yet to say how the week went.', route: null });
    return { week: Math.floor(day / 7), day: day, tick: t, title: title, lines: lines };
  };
  // Monday 7 am (the clock's weekday 1) the Lead writes the week's brief through the catalog (replay applies the same).
  TM.tick = function (world, t) {
    if (!MC.time || MC.time.hourOf(t) !== 7 || MC.time.dow(t) !== 1 || !C()) return;
    var day = MC.time.dayOf(t), wk = Math.floor(day / 7), T = world.team;
    if (T && T.briefs && T.briefs.byId['b-' + wk]) return;
    if (t < 24 * 7) return;
    var b = tryDo(function () { return TM.buildWeekly(world); }, null);
    if (!b || (world.meta && world.meta.real && b.lines.length < 2 && b.lines[0] && !b.lines[0].route)) return;
    C().apply(world, { type: 'brief/weekly', payload: b }, { origin: 'agent:lead', tick: t });
  };

  // The daily "what the team did and needs from you" for Home: plain sentences with links.
  TM.daily = function (world) {
    var t = tickOf(world), since = t - 24, did = [], need = [];
    ROLES.forEach(function (r) {
      var done = proposalsOf(world, r.agents, function (p) { return (p.status === 'auto' || p.status === 'applied') && appliedTick(p) >= since; });
      if (done.length) did.push({ text: r.title + ': ' + (done.length === 1 ? lc(done[0].title) : plural(done.length, 'change') + ', latest ' + lc(done[done.length - 1].title)), route: 'approvals', roleId: r.id });
    });
    ROLES.forEach(function (r) {
      var p = pendingOf(world, r.agents);
      if (p.length) need.push({ text: r.title + ' ' + (p.length === 1 ? 'asks: ' + lc(p[0].title) : 'has ' + plural(p.length, 'suggestion') + ' for you'), route: 'approvals', roleId: r.id });
    });
    liveMissions(world).forEach(function (m) {
      (m.asks || EMPTY).forEach(function (a) { if (a.status === 'open') need.push({ text: (TM.name(a.agentId) || 'The team') + ' asks: ' + (a.question || 'a decision on ' + (m.title || 'a goal')), route: 'missions/' + m.id, roleId: ROLE_OF[a.agentId] || null }); });
    });
    TM.allReversions(world).forEach(function (x) { need.push({ text: x.text, route: { route: 'agents', focus: { tab: 'board' } }, roleId: x.roleId }); });
    return { did: did.slice(0, 4), need: need.slice(0, 5), moreNeed: Math.max(0, need.length - 5) };
  };

  /* ======================= the logged action ======================= */
  if (C() && C().define) C().define('brief/weekly', {
    by: ['user', 'agent:*'],
    label: 'Write the weekly brief',
    validate: function (world, p) {
      if (!p || !isNum(p.week) || !isNum(p.tick) || !Array.isArray(p.lines) || !p.lines.length) return 'A brief needs a week and at least one line.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var T = world.team || { briefs: { byId: {}, order: [] } }, id = 'b-' + p.week, byId = Object.assign({}, T.briefs.byId), order = T.briefs.order.slice();
      byId[id] = { id: id, week: p.week, day: p.day, tick: p.tick, title: String(p.title || 'Weekly brief'), lines: p.lines.map(function (l) { return { text: String(l.text || ''), route: l.route || null }; }), by: ctx.origin };
      if (order.indexOf(id) < 0) order.push(id);
      world.team = Object.assign({}, T, { briefs: { byId: byId, order: order.slice(-12) } });
    },
    inverse: function () { return []; },
    describe: function (world, p) { return 'The Planner wrote the weekly brief: ' + (p && p.title || ''); }
  });
})();
