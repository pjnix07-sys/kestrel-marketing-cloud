/* Marketing Cloud - Home (#home): MC.views.home.
   Software you use, not a world you watch: one sentence of where the goals stand, the decisions waiting on you,
   each goal as a row with its progress, one revenue chart, and the latest agent work as plain past-tense facts.
   Everything is read from the store (MC.metrics, MC.missions); decisions use the same catalog actions as the Asks
   drawer (mission/answer, proposal cards). Also exports MC.goalUi: the goal row, the decision row and the activity
   facts that the Goals list and the Goal page reuse. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var DASH = '–', DOT = '·', EMPTY = [];

  function html() { return MC.html.apply(null, arguments); }
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function L() { return MC.lead || {}; }
  function ui(name) { return MC.ui && MC.ui[name] ? MC.ui[name] : null; }
  function agentName(id) { return L().agentName ? L().agentName(id) : (MC.ui && MC.ui.agentName ? MC.ui.agentName(id) : id); }
  function Mark(p) { var C = ui('AgentMark'); return C ? html`<${C} id=${p.id} size=${p.size || 14} />` : null; }
  function money(n, compact) { return fin(n) ? (MC.fmt && MC.fmt.money ? MC.fmt.money(n, compact ? { compact: true } : undefined) : '$' + Math.round(n)) : DASH; }
  function num(n) { return fin(n) ? (MC.fmt && MC.fmt.num ? MC.fmt.num(Math.round(n)) : String(Math.round(n))) : DASH; }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : b); }
  function trunc(s, n) { s = String(s || ''); return s.length > n ? MC.util.balanceQuotes(s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…') : s; }
  function lcFirst(s) { s = String(s || ''); return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  function world() { return MC.store && MC.store.getState ? MC.store.getState() : null; }
  function go(route, focus) { if (MC.nav && MC.nav.go) MC.nav.go(route, focus); }
  function openGoalDrawer() { try { MC.uiStore.set({ drawer: 'goal' }); } catch (e) { /* shell not ready */ } }
  function ago(tick, now) { try { return MC.time.relative(tick, now) || ''; } catch (e) { return ''; } }
  function useStoreTick() { return MC.hooks.useSelect(function () { return MC.store.version(); }); }

  /* ======================= facts about one goal (shared) ======================= */
  function liveGoals(w) {
    var list = w && w.missions ? MC.missions.list(w) : EMPTY;
    return list.filter(function (m) { return m.status !== 'stopped'; });
  }
  function openAsksOf(m) { return (m.asks || EMPTY).filter(function (a) { return a.status === 'open'; }); }
  // One status per goal, from MC.metrics.mission (band) plus the goal's own state.
  function statusOf(m) {
    if (m.status === 'stopped') return { text: 'Stopped', tone: 'idle' };
    if (m.status === 'paused') return { text: 'Paused', tone: 'idle' };
    var r = null;
    try { r = MC.metrics.mission(world(), m.id); } catch (e) { r = null; }
    if (r && r.band === 'met') return { text: 'Met', tone: 'done' };
    if (r && r.band === 'missed') return { text: 'Missed', tone: 'idle' };
    if (openAsksOf(m).length) return { text: 'Needs your decision', tone: 'ask' };
    var band = r ? r.band : 'early';
    if (band === 'ahead') return { text: 'Ahead', tone: 'work' };
    if (band === 'behind') return { text: 'Behind', tone: 'work' };
    if (band === 'on') return { text: 'On pace', tone: 'work' };
    return { text: 'Too early', tone: 'work' };
  }
  // P8-A: one vocabulary. Decisions (goal questions and content reviews) block work and need a person; suggestions are agent proposals you can
  // take or leave. "2 decisions and 16 suggestions waiting". The rail badge is the decisions.
  function queueWords(snap) {
    var d = snap ? (snap.missionAsks || EMPTY).length + (snap.reviews || 0) : 0, s = snap ? (snap.proposals || EMPTY).length : 0;
    if (!d && !s) return 'nothing waiting on you';
    return [d ? plural(d, 'decision', 'decisions') : '', s ? plural(s, 'suggestion', 'suggestions') : ''].filter(Boolean).join(' and ') + ' waiting';
  }
  function verdictText(m, r) {
    if (!r || m.status === 'stopped') return '';
    if (r.band === 'met' || r.band === 'missed') return r.text;
    try {
      var f = r.forecast && typeof r.forecast === 'object' ? r.forecast.value : r.forecast;
      /* round 5: the status pill beside this line already says Behind / Ahead / On pace; the sentence does not say it twice */
      return L().voice.verdict(m, { verdict: r.verdict, value: r.value, target: r.target, lo: r.lo, hi: r.hi, forecast: f }).replace(/^(?:Behind|Ahead): heading/, 'Heading').replace(/^On pace for /, 'Heading for ');
    } catch (e) { return r.text || ''; }
  }
  function goalFacts(w, m) {
    var r = null, o = m.objective || {};
    try { r = MC.metrics.mission(w, m.id); } catch (e) { r = null; }
    var value = r ? r.value : (m.progress ? m.progress.value : 0), target = r ? r.target : o.target;
    var fmt = function (v) { return L().fmtMetric ? L().fmtMetric(o.metric, v) : num(v); };
    return {
      m: m, r: r, status: statusOf(m), pct: target > 0 ? Math.max(0, Math.min(1, value / target)) : 0,
      progress: fmt(value) + ' of ' + fmt(target) + ' ' + (L().metricNoun ? L().metricNoun(o.metric) : ''),
      verdict: verdictText(m, r), tone: r ? r.band : 'early', ask: openAsksOf(m)[0] || null
    };
  }
  // Cumulative revenue per day across the goal's campaigns, for MC.charts.GoalProgress (revenue goals only).
  function goalPoints(w, m, r) {
    if (!r || (m.objective || {}).metric !== 'revenue' || !(r.campaignIds || EMPTY).length) return null;
    var days = {}, lo = Infinity, hi = -Infinity;
    r.campaignIds.forEach(function (cid) {
      var a = MC.metrics.attributed(w, cid);
      if (!a) return;
      Object.keys(a.byDay).forEach(function (d) { days[d] = (days[d] || 0) + a.byDay[d]; lo = Math.min(lo, +d); hi = Math.max(hi, +d); });
    });
    if (!isFinite(lo) || hi - lo < 1) return null;
    var pts = [], run = 0;
    for (var d = lo; d <= hi; d++) { run += days[d] || 0; pts.push({ x: d, y: run }); }
    return { points: pts, startDay: lo };
  }
  function Progress(p) {
    var w = p.world, f = p.facts, m = f.m, G = MC.charts && MC.charts.GoalProgress, gp = G && p.compact !== false ? goalPoints(w, m, f.r) : null;
    if (gp && f.r) {
      var fc = f.r.forecast && typeof f.r.forecast === 'object' ? f.r.forecast : null;
      return html`<${G} compact=${true} points=${gp.points} target=${f.r.target} startDay=${gp.startDay} byDay=${m.objective.by}
        forecast=${fc ? { y: fc.value, lo: fc.lo, hi: fc.hi } : null} label=${'Revenue'} />`;
    }
    return html`<span className="gl-bar" role="img" aria-label=${f.progress + ', ' + Math.round(f.pct * 100) + ' percent'}><i style=${{ width: (f.pct * 100).toFixed(1) + '%' }}></i></span>`;
  }

  /* One goal as a row: title, status, progress number against target, verdict, next decision. */
  function GoalRow(p) {
    var w = p.world, f = goalFacts(w, p.m), m = p.m;
    function open(e) { if (e) e.preventDefault(); go('missions', m.id); }
    return html`<li className=${cx('gl-row', 'is-' + f.status.tone)} data-goal=${m.id}>
      <div className="gl-main">
        <h3 className="gl-title"><a href=${'#missions/' + encodeURIComponent(m.id)} onClick=${open}>${m.goalText}</a></h3>
        <p className="gl-meta"><span className=${cx('gl-status', 'is-' + f.status.tone)}>${f.status.text}</span>
          <span className="gl-num">${f.progress}</span></p>
        ${f.verdict ? html`<p className=${cx('gl-verdict', 'is-' + f.tone)}>${f.verdict}</p>` : null}
        ${MC.owner && m.status !== 'done' && m.status !== 'stopped' ? html`<${MC.owner.Row} world=${w} m=${m} />` : null}
        ${(function () { var held = MC.missions.blockedBy ? MC.missions.blockedBy(w, m) : EMPTY, par = m.parentId ? MC.missions.get(w, m.parentId) : null; return held.length || par ? html`<p className="gl-rel">${held.length ? 'Waiting for another goal to finish. ' : ''}${par ? 'Part of ' + trunc(par.goalText, 50) + '.' : ''}</p>` : null; })()}
        ${f.ask ? html`<p className="gl-next"><span>Next decision</span> <a href=${'#missions/' + encodeURIComponent(m.id)} onClick=${open}>${f.ask.question}</a></p>` : null}
        ${m.status !== 'done' && m.status !== 'stopped' && MC.missions.setStatusAndTell ? html`<p className="gl-ctl"><button type="button" className="k-link" data-goal-pause=${m.id} onClick=${function () { MC.missions.setStatusAndTell(m.id, m.status === 'paused' ? 'running' : 'paused'); }}>${m.status === 'paused' ? 'Resume goal' : 'Pause goal'}</button></p>` : null}
      </div>
      <div className="gl-chart"><${Progress} world=${w} facts=${f} /></div>
    </li>`;
  }
  function GoalRows(p) {
    return html`<ul className="gl-list" aria-label="Goals">${p.goals.map(function (m) { return html`<${GoalRow} key=${m.id} world=${p.world} m=${m} />`; })}</ul>`;
  }

  /* ======================= activity: plain past-tense facts ======================= */
  function factsOf(m, w) {
    var out = [], steps = {};
    w = w || (MC.store && MC.store.getState && MC.store.getState());
    (m.plan || EMPTY).forEach(function (s) { steps[s.id] = s; });
    (m.log || EMPTY).forEach(function (b, i) {
      if (b.kind === 'handoff') return;
      if (b.kind === 'thought' && b.agentId !== 'lead') return;
      var bt = b.live && MC.metrics && MC.metrics.beatText ? MC.metrics.beatText(w, b) : b.text, text = b.kind === 'ask' ? 'Asked you: ' + bt : bt;
      out.push({ key: m.id + ':' + i, tick: b.tick, agentId: b.agentId, text: text, kind: b.kind, diff: Array.isArray(b.diff) ? b.diff : null, beat: b, mission: m });
    });
    (m.steers || EMPTY).forEach(function (s, i) { out.push({ key: m.id + ':st' + i, tick: s.tick, agentId: 'you', text: 'You steered: ' + s.text, kind: 'steer', mission: m }); });
    return out;
  }
  function recentFacts(w, goals, n) {
    var all = [];
    goals.forEach(function (m) { all = all.concat(factsOf(m, w)); });
    var isLive = function (f) { return f.mission.status !== 'done' && f.mission.status !== 'stopped' ? 1 : 0; };
    all.sort(function (a, b) { return (isLive(b) - isLive(a)) || (b.tick - a.tick); });
    return all.slice(0, n);
  }
  function FactRow(p) {
    var f = p.fact, now = p.now;
    return html`<li className=${cx('act-row', 'k-' + f.kind)}>
      <span className="act-who">${f.agentId === 'you' ? html`<span className="act-you">You</span>` : html`<${Mark} id=${f.agentId} size=${13} /><span>${agentName(f.agentId)}</span>`}
        <time>${ago(f.tick, now)}</time></span>
      <span className="act-text">${f.text}</span>
      ${p.showGoal && f.mission ? html`<a className="act-goal" href=${'#missions/' + encodeURIComponent(f.mission.id)} onClick=${function (e) { e.preventDefault(); go('missions', f.mission.id); }}>${trunc(f.mission.goalText, 56)}</a>` : null}
      ${p.children}
    </li>`;
  }

  /* ======================= decisions waiting on you ======================= */
  function missionOfProposal(w, x) {
    var X = MC.xref, t = x.target || {}, ms;
    if (x.missionId && w.missions && w.missions.byId[x.missionId]) return w.missions.byId[x.missionId];
    if (!X || !t.kind || !t.id) return null;
    try { ms = X.missionsOf(w, t.kind, t.id); } catch (e) { ms = null; }
    return ms && ms[0] ? ms[0] : null;
  }
  // Reversible or not, before the answer (MC.catalog.reversibility / askReversibility), and one line after it.
  function UndoLine(p) { var C = ui('UndoNote'); return C && p.info ? html`<${C} info=${p.info} />` : null; }
  function reversal(fn) { try { return MC.catalog && typeof fn === 'function' ? fn() : null; } catch (e) { return null; } }
  function confirmToast(text, proposalId) {
    try { MC.uiStore.addToast({ text: text, tone: 'good', actions: proposalId ? [{ label: 'Undo', kind: 'undo', proposalId: proposalId }] : [] }); } catch (e) { /* shell not ready */ }
  }
  function AskRow(p) {
    var React = window.React, es = React.useState(null), msg = es[0], setMsg = es[1], a = p.ask, m = p.m, im = a.impact || {};
    var undoInfo = reversal(function () { return MC.catalog.askReversibility(p.world || MC.store.getState(), m, a); });
    var can = true;
    try { can = MC.catalog.can(MC.uiStore.getState().persona, 'approve'); } catch (e) { can = true; }
    function answer(o) {
      var r = null;
      try { r = MC.missions.answerAndTell(m.id, a.id, o); } catch (e) { r = { ok: false, error: String(e.message || e) }; }
      setMsg(r && r.ok === false ? (r.error || 'That answer did not go through.') : null);
    }
    var D = ui('Details'), imp = (im.lo || im.hi) ? '+' + num(im.lo) + ' to ' + num(im.hi) : '';
    return html`<li className="dec-row" data-ask=${a.id}>
      <p className="dec-from"><${Mark} id=${a.agentId} size=${14} /> <b>${agentName(a.agentId)}</b></p>
      <h3 className="dec-q">${a.question}</h3>
      <div className="dec-act" role="group" aria-label="Your answer">${(a.options || EMPTY).map(function (o) {
        var def = o === a.default;
        return html`<button key=${o} type="button" className=${cx('dec-btn', def && 'is-default')} disabled=${!can} onClick=${function () { answer(o); }}>${o}${def && imp ? html` <span className="dec-imp">${imp}<span className="hm-sr"> ${im.metric || ''}</span></span>` : null}</button>`;
      })}</div>
      ${D ? html`<div className="dec-more"><${D} summary="Why, and how to undo"><p className="dec-why">${a.why || ''}</p><p className="dec-why"><a href=${'#missions/' + encodeURIComponent(m.id)} onClick=${function (e) { e.preventDefault(); go('missions', m.id); }}>${trunc(m.goalText, 64)}</a></p><${UndoLine} info=${undoInfo} /><//></div>` : null}
      ${msg ? html`<p className="dec-err" role="alert">${msg}</p>` : null}
    </li>`;
  }
  // One line per proposal: what, who, why in a sentence. Low-risk ones can be approved here; the rest open in Approvals.
  function PropRow(p) {
    var React = window.React, es = React.useState(null), msg = es[0], setMsg = es[1], x = p.p;
    var undoInfo = reversal(function () { return MC.catalog.reversibility(p.world || MC.store.getState(), x); });
    var can = true;
    try { can = MC.catalog.can(MC.uiStore.getState().persona, 'approve'); } catch (e) { can = true; }
    function approve() {
      var r = null;
      try { r = MC.decisions.approve(x.id); } catch (e) { r = { ok: false, error: String(e.message || e) }; }
      setMsg(r && r.ok === false ? (r.error || 'That did not go through.') : null);
    }
    function dismiss() {
      var r = null;
      try { r = MC.decisions.dismiss(x.id, 'not-now'); } catch (e) { r = { ok: false, error: String(e.message || e) }; }
      setMsg(r && r.ok === false ? (r.error || 'That did not go through.') : null);
    }
    var quick = can && x.risk === 'low';
    var D = ui('Details');
    return html`<li className="dec-row dec-prop" data-proposal=${x.id}>
      <p className="dec-from"><${Mark} id=${x.agentId} size=${14} /> <b>${agentName(x.agentId)}</b></p>
      <h3 className="dec-q dec-q--sm">${x.title}</h3>
      <div className="dec-act">
        ${quick ? html`<button type="button" className="dec-btn is-default" onClick=${approve}>Approve</button>` : null}
        <button type="button" className="dec-btn" onClick=${function () { go('approvals'); }}>${quick ? 'Details' : 'Review'}</button>
        ${can ? html`<button type="button" className="dec-btn" onClick=${dismiss}>Dismiss</button>` : null}
      </div>
      ${D && (x.rationale || undoInfo) ? html`<div className="dec-more"><${D} summary=${'Why' + (x.risk ? ', ' + x.risk + ' risk' : '')}>${x.rationale ? html`<p className="dec-why">${trunc(x.rationale, 200)}</p>` : null}<${UndoLine} info=${undoInfo} /><//></div>` : null}
      ${msg ? html`<p className="dec-err" role="alert">${msg}</p>` : null}
    </li>`;
  }
  // Is the Home brief open in the companion pane? (lane Q: then the decisions it already shows are not listed twice)
  function usePaneOpen() {
    var React = window.React, st = React.useState(0), CP = MC.ui && MC.ui.companion;
    React.useEffect(function () { if (!CP || !CP.subscribe) return undefined; return CP.subscribe(function () { st[1](function (n) { return n + 1; }); }); }, []);
    return !!(CP && CP.isOpen && CP.isOpen('home'));
  }
  // The decisions the brief turn in the Home thread shows right now: { 'a:<goal>:<ask>': 1, 'p:<proposal>': 1 }
  function briefShown(w) {
    try {
      var T = MC.threads, th = T.byKey(w, 'home||'), turn = null, i;
      if (th) for (i = th.turns.length - 1; i >= 0; i--) if (th.turns[i].by === 'agent' && th.turns[i].moment && th.turns[i].moment.id === 'brief') { turn = th.turns[i]; break; }
      return turn && MC.decisions ? MC.decisions.shownKeys(turn) : {};
    } catch (e) { return {}; }
  }
  function Decisions(p) {
    var w = p.world, PC = ui('ProposalCard'), asks = [], props = [];
    var snap = null, paneOpen = usePaneOpen(), inBrief = paneOpen ? briefShown(w) : {}, nBrief = Object.keys(inBrief).length;
    try { snap = MC.metrics.asks(w); } catch (e) { snap = null; }
    if (snap) {
      snap.missionAsks.forEach(function (x) { var m = w.missions.byId[x.missionId]; if (m) asks.push({ ask: x.ask, m: m }); });
      props = snap.proposals;
    }
    var reviews = snap ? (snap.reviews || 0) : 0;
    var n = asks.length + props.length + reviews;   // the one count (MC.metrics.asks): decisions, suggestions and content reviews
    var total = n;
    /* lane Q: while the brief is open beside the page it already shows the decisions worth your time, answerable there. The list here drops those
       and says how many more wait in the inbox, so nothing is on screen twice. Close the pane and the whole list is back. */
    if (nBrief) {
      var shownAsks = asks.filter(function (x) { return inBrief['a:' + x.m.id + ':' + x.ask.id]; }).length, shownProps = props.filter(function (x) { return inBrief['p:' + x.id]; }).length;
      asks = asks.filter(function (x) { return !inBrief['a:' + x.m.id + ':' + x.ask.id]; });
      props = props.filter(function (x) { return !inBrief['p:' + x.id]; });
      n = asks.length + props.length + reviews;
      void shownAsks; void shownProps;
    }
    var nMore = asks.length + props.length + reviews;
    return html`<section className="hm-sec" aria-labelledby="hm-dec-h" data-in-brief=${nBrief ? String(nBrief) : null}>
      <h2 id="hm-dec-h" className="hm-h">Waiting on you${(snap ? snap.missionAsks.length : 0) + reviews ? html` <span className="hm-count">${(snap ? snap.missionAsks.length : 0) + reviews}</span>` : null}</h2>
      ${total ? html`<p className="hm-quiet" id="home-queue-words">${queueWords(snap)}</p>` : null}
      ${nBrief && nMore ? html`<p className="hm-more" id="home-more-inbox"><a href="#approvals" onClick=${function (e) { e.preventDefault(); go('approvals'); }}>${nMore + ' more in the inbox'}</a><span className="hm-quiet"> besides the ${nBrief === 1 ? 'one' : nBrief} in the brief.</span></p>` : null}
      ${nBrief && !nMore ? html`<p className="hm-quiet" id="home-in-brief">${nBrief === 1 ? 'The one decision is' : 'These decisions are'} in the brief beside this page.</p>` : null}
      ${n && !nBrief ? html`<ul className="dec-list">
        ${asks.map(function (x) { return html`<${AskRow} key=${x.m.id + ':' + x.ask.id} ask=${x.ask} m=${x.m} world=${w} />`; })}
        ${props.slice(0, 3).map(function (x) { return html`<${PropRow} key=${x.id} p=${x} world=${w} />`; })}
        ${reviews ? html`<li key="reviews" className="dec-row dec-review" data-review="1"><p className="dec-from"><b>Content review</b></p>
          <h3 className="dec-q dec-q--sm">${plural(reviews, 'message needs', 'messages need')} your review</h3>
          <div className="dec-act"><button type="button" className="dec-btn is-default" onClick=${function () { go('approvals'); }}>Review</button></div></li>` : null}
      </ul>
      ${props.length > 3 ? html`<p className="hm-more"><a href="#approvals" onClick=${function (e) { e.preventDefault(); go('approvals'); }}>${plural(props.length - 3, 'more suggestion', 'more suggestions')} in the inbox</a></p>` : null}`
      : (!total ? html`<p className="hm-quiet">Nothing is waiting on you. Agents ask here when a choice is yours to make.</p>` : null)}
    </section>`;
  }

  /* AV2-A1: "What the team did and needs from you" - the daily brief, plain sentences with links (MC.team.daily). */
  function TeamBrief(p) {
    var d = MC.team && MC.team.daily ? MC.team.daily(p.world) : null;
    if (!d) return null;
    function link(r, text) {
      if (!r) return text;
      var route = typeof r === 'string' ? r : r.route, m = /^missions\/(.+)$/.exec(route);
      return html`<a href=${'#' + (route === 'agents' ? 'team' : route)} onClick=${function (e) { e.preventDefault(); if (m) go('missions', decodeURIComponent(m[1])); else go(route, typeof r === 'object' ? r.focus : undefined); }}>${text}</a>`;
    }
    return html`<section className="hm-sec" aria-labelledby="hm-team-h" id="home-team-brief" data-section="team">
      <h2 id="hm-team-h" className="hm-h">What the team did <a className="hm-all" href="#agents" onClick=${function (e) { e.preventDefault(); go('agents', { tab: 'board' }); }}>The team</a></h2>
      ${d.did.length ? html`<ul className="act-list" aria-label="Done in the last day">${d.did.map(function (x, i) { return html`<li key=${'d' + i}>${link(x.route, x.text)}</li>`; })}</ul>` : (p.facts && p.facts.length ? null : html`<p className="hm-quiet">The team has not changed anything in the last day.</p>`)}
      ${/* P9-A (N-5, G-8): the recent agent work is part of this block, with who did it and when, so Home answers "what did the team do" once */ ''}
      ${p.facts && p.facts.length ? html`<ul className="act-list" aria-label="Recent agent work">${p.facts.map(function (f, i) { return html`<${FactRow} key=${f.key} fact=${f} now=${p.now} showGoal=${p.showGoal && (i === 0 || p.facts[i - 1].mission !== f.mission)} />`; })}</ul>` : null}

    </section>`;
  }

  /* ======================= P7B-W1: the Home you arrange ======================= */
  function routeLink(r, text) {
    if (!r) return text;
    var route = typeof r === 'string' ? r : r.route, m = /^missions\/(.+)$/.exec(route), focus = typeof r === 'object' ? (r.focus || undefined) : undefined;
    return html`<a href=${'#' + (route === 'agents' ? 'team' : route)} onClick=${function (e) { e.preventDefault(); if (m) go('missions', decodeURIComponent(m[1])); else go(route, focus); }}>${text}</a>`;
  }
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }); } catch (e) { return { ok: false, error: String(e.message || e) }; } }
  // The Lead's digest: what changed since you were last here, in plain sentences with links.
  function digestLabel(t) {
    var m;
    if ((m = /^(\d+) new (decision|suggestion)s?/.exec(t))) return m[1] + ' new ' + m[2] + (+m[1] === 1 ? '' : 's');
    if ((m = /^(\d+) (insight|campaign|milestone|goal)s?/.exec(t))) return m[1] + ' ' + m[2] + (+m[1] === 1 ? '' : 's') + (/went live/.test(t) ? ' live' : /finished/.test(t) ? ' finished' : /waiting/.test(t) ? ' waiting' : /passed/.test(t) ? ' late' : '');
    if ((m = /^The team made (\d+) change/.exec(t))) return m[1] + ' team ' + (+m[1] === 1 ? 'change' : 'changes');
    if (/^Goal ended/.test(t)) return 'a goal ended';
    if (/^New goal/.test(t)) return 'a new goal';
    if (/weekly brief/.test(t)) return 'a weekly brief';
    return trunc(t, 36);
  }
  // The Lead's digest: what changed since you were last here, as one line of counts with links (full sentences on hover and in Details).
  function Digest(p) {
    var HM = MC.home, d = HM && HM.digest ? HM.digest(p.world) : null, D = ui('Details');
    if (!d) return null;
    return html`<section className="hm-sec hm-digest" aria-labelledby="hm-dig-h" id="home-digest" data-section="digest">
      <div className="hm-dig-line"><h2 id="hm-dig-h" className="hm-dig-h">Since you were last here</h2>
        <ul className="hm-dig" aria-label="Changes since your last visit">${d.lines.map(function (l, i) { return html`<li key=${i} title=${l.text}>${d.empty ? l.text : routeLink(l.route ? { route: typeof l.route === 'string' ? l.route : l.route.route, focus: l.focus || (l.route && l.route.focus) } : null, digestLabel(l.text))}</li>`; })}</ul>
        ${d.empty ? null : html`<button type="button" className="hm-link" id="home-digest-read" onClick=${function () { dispatch('home/visit', { markRead: true }); }}>Mark as read</button>`}</div>
      ${d.empty || !D ? null : html`<${D} summary="What changed, in full"><div className="act-list">${d.lines.map(function (l, i) { return html`<p key=${i} className="hm-dig-full">${l.text}</p>`; })}</div>${d.more ? html`<p className="hm-more">${plural(d.more, 'more change', 'more changes')}.</p>` : null}<//>`}
    </section>`;
  }
  function Pinned(p) {
    var pins = MC.home.pins(p.world);
    function unpin(x) { dispatch('home/pin', { kind: x.kind, id: x.id, on: false }); }
    var KIND = { goal: 'Goal', report: 'Report', approval: 'Approval', program: 'Program' };
    return html`<section className="hm-sec" aria-labelledby="hm-pin-h" id="home-pinned" data-section="pinned">
      <h2 id="hm-pin-h" className="hm-h">Pinned</h2>
      ${pins.length ? html`<ul className="hm-pins" aria-label="Pinned items">${pins.map(function (x) {
        return html`<li key=${x.kind + x.id} className="hm-pin" data-pin=${x.kind + ':' + x.id}>
          <span className="hm-pin-k">${KIND[x.kind]}</span>
          <span className="hm-pin-main"><b>${routeLink({ route: x.route, focus: x.focus }, trunc(x.title, 80))}</b> <span className="hm-pin-s">${x.sentence}</span></span>
          <button type="button" className="hm-link" aria-label=${'Unpin ' + trunc(x.title, 40)} onClick=${function () { unpin(x); }}>Unpin</button>
        </li>`; })}</ul>`
        : html`<p className="hm-quiet">Pin goals, reports, approvals or programs from Arrange Home, or with Pin on a goal.</p>`}
    </section>`;
  }
  // Arrange Home: role layout, show/hide, move up/down (every move works from the keyboard), pins.
  function Arrange(p) {
    var HM = MC.home, React = window.React, w = p.world, l = HM.layout(w), ps = React.useState(''), pick = ps[0], setPick = ps[1], pn = HM.pinnable(w);
    var msg = React.useState(null), err = msg[0], setErr = msg[1];
    function run(type, payload) { var r = dispatch(type, payload); setErr(r && r.ok === false ? (r.error || 'That did not go through.') : null); return r; }
    function say(text) { try { MC.uiStore.addToast({ text: text, tone: 'good' }); } catch (e) { /* shell not ready */ } }
    function toggle(id) { run('home/layout', { hidden: l.hidden.indexOf(id) >= 0 ? l.hidden.filter(function (x) { return x !== id; }) : l.hidden.concat([id]) }); }
    function move(id, dir) {
      var o = HM.move(w, id, dir);
      if (o && run('home/layout', { order: o }).ok !== false) say(HM.sectionLabel(id) + ' moved ' + dir + '.');
    }
    var vis = l.order.filter(function (id) { return l.hidden.indexOf(id) < 0 && id !== 'waiting'; }), Btn = ui('Button');
    return html`<section className="hm-arr" id="home-arrange" aria-label="Arrange Home">
      <p className="hm-arr-lead">Pick a starting layout, then hide or move sections. Your choices are saved for this workspace.</p>
      <div className="hm-arr-roles" role="group" aria-label="Starting layout">${HM.ROLES.map(function (r) {
        return html`<button key=${r.id} type="button" className=${cx('hm-chip', l.role === r.id && 'is-on')} aria-pressed=${l.role === r.id ? 'true' : 'false'} onClick=${function () { run('home/layout', { role: r.id }); }}>${r.label}</button>`; })}</div>
      <p className="hm-arr-note">${HM.roleDef(l.role).line}${l.custom ? ' You have changed it.' : ''}</p>
      <ol className="hm-arr-list" aria-label="Sections, top to bottom">${l.order.map(function (id) {
        var hidden = l.hidden.indexOf(id) >= 0, vi = vis.indexOf(id), fixed = id === 'waiting';
        return html`<li key=${id} className=${cx('hm-arr-row', hidden && 'is-hidden')} data-sec=${id}>
          <span className="hm-arr-name">${HM.sectionLabel(id)}${hidden ? html` <span className="hm-arr-state">hidden</span>` : null}${fixed ? html` <span className="hm-arr-state">side column</span>` : null}</span>
          <span className="hm-arr-btns">
            <button type="button" className="hm-sq" aria-label=${'Move ' + HM.sectionLabel(id) + ' up'} disabled=${hidden || fixed || vi <= 0} onClick=${function () { move(id, 'up'); }}>Up</button>
            <button type="button" className="hm-sq" aria-label=${'Move ' + HM.sectionLabel(id) + ' down'} disabled=${hidden || fixed || vi < 0 || vi >= vis.length - 1} onClick=${function () { move(id, 'down'); }}>Down</button>
            <button type="button" className="hm-sq" aria-label=${(hidden ? 'Show ' : 'Hide ') + HM.sectionLabel(id)} aria-pressed=${hidden ? 'true' : 'false'} onClick=${function () { toggle(id); }}>${hidden ? 'Show' : 'Hide'}</button>
          </span></li>`; })}</ol>
      <div className="hm-arr-pin">
        <label htmlFor="home-pin-pick">Pin to Home</label>
        <select id="home-pin-pick" value=${pick} onChange=${function (e) { setPick(e.target.value); }}>
          <option value="">Choose a goal, report, approval or program</option>
          ${pn.map(function (x) { return html`<option key=${x.kind + x.id} value=${x.kind + ':' + x.id}>${{ goal: 'Goal', report: 'Report', approval: 'Approval', program: 'Program' }[x.kind]}: ${x.label}</option>`; })}
        </select>
        <button type="button" className="hm-sq hm-sq--wide" id="home-pin-go" disabled=${!pick} onClick=${function () { var a = pick.split(':'); if (run('home/pin', { kind: a[0], id: pick.slice(a[0].length + 1) }).ok !== false) setPick(''); }}>Pin</button>
      </div>
      <div className="hm-arr-foot">
        <button type="button" className="hm-sq hm-sq--wide" id="home-arrange-reset" disabled=${!l.custom} onClick=${function () { run('home/layout', { reset: true }); }}>Reset to the ${HM.roleDef(l.role).label} layout</button>
        <button type="button" className="hm-sq hm-sq--wide" onClick=${p.onClose}>Done</button>
      </div>
      ${err ? html`<p className="dec-err" role="alert">${err}</p>` : null}
    </section>`;
  }

  /* ======================= revenue chart ======================= */
  function RevenueChart(p) {
    var C = MC.charts, fc = null;
    try { fc = MC.select.forecast(p.world, { month: true, metric: 'revenue' }); } catch (e) { fc = null; }
    if (!C || !fc || !(fc.actual || EMPTY).length) return html`<p className="hm-quiet">The revenue line appears once a full day of results is in.</p>`;
    var Ch = C.ForecastChart || C.LineChart;
    return html`<${Ch} actual=${fc.actual} forecast=${fc.points} goal=${fc.goal ? { value: fc.goal, label: 'Monthly plan ' + money(fc.goal, true) } : null} cumulative=${true} height=${220} yFormat="moneyCompact" label="Revenue" />`;
  }

  // "2 goals in progress: 1 is behind pace and 1 is on pace." (statusOf is the one status vocabulary shared with Goals)
  function goalSentence(w, goals) {
    var fin0 = goals.filter(function (m) { return m.status === 'done'; }).length;
    goals = goals.filter(function (m) { return m.status !== 'done'; });
    var by = {}, order = ['Behind', 'On pace', 'Ahead', 'Too early', 'Needs your decision', 'Paused'], n = goals.length, parts = [];
    if (!n) return fin0 ? (fin0 === 1 ? 'Your goal is finished.' : 'All ' + fin0 + ' of your goals are finished.') + ' Give the agents the next one.' : 'No goals in progress.';
    goals.forEach(function (m) { var t = statusOf(m).text; by[t] = (by[t] || 0) + 1; });
    order.forEach(function (k) { if (by[k]) parts.push(by[k] + ' ' + (k === 'Needs your decision' ? 'waiting on your decision' : k === 'Too early' ? 'too early to call' : k === 'Paused' ? 'paused' : (by[k] === 1 ? 'is ' : 'are ') + k.toLowerCase().replace('on pace', 'on pace'))); });
    if (n === 1) return 'Your goal is ' + ({ 'Behind': 'behind pace', 'On pace': 'on pace', 'Ahead': 'ahead of pace', 'Too early': 'too early to call', 'Needs your decision': 'waiting on your decision', 'Paused': 'paused' }[statusOf(goals[0]).text] || 'in progress') + '.';
    return n + ' goals in progress' + (fin0 ? ', ' + fin0 + ' finished' : '') + (parts.length ? ': ' + parts.join(', ').replace(/, ([^,]*)$/, ' and $1') : '') + '.';
  }
  function creditedLine(w, total) {
    var inc = 0, lo = 0, hi = 0, k = 0;
    try { w.campaigns.order.forEach(function (cid) { var c = w.campaigns.byId[cid]; if (!c || c.status === 'draft' || c.status === 'scheduled') return; var r = MC.metrics.reconcile(w, { campaignId: cid }); if (r && r.ready && r.incremental != null) { inc += r.incremental; lo += r.incrementalLo; hi += r.incrementalHi; k++; } }); } catch (e) { k = 0; }
    var rv = null; try { rv = MC.metrics.revenue(w); } catch (e0) { rv = null; }
    var add = k ? MC.metrics.addedText(lo, inc, hi) : null;   // never a range that starts below zero as a result
    return (rv ? money(rv.earned, true) + ' of orders so far this month, ' + money(rv.credited, true) + ' of them credited to a campaign (' + money(rv.goals, true) + ' to your goals)' : money(total, true) + ' credited to your goals so far') +
      (add ? (add.proven ? '; ' + add.text + ' of the credited part was added by the campaigns' : '; how much of the credited part the campaigns added: ' + add.text.charAt(0).toLowerCase() + add.text.slice(1).replace(/\.$/, '')) : '') + '.';
  }

  // The most urgent live goal: an open decision first, then behind pace, then the nearest deadline.
  function urgency(w, m) {
    var r = null, o = m.objective || {};
    if (m.status === 'done') return 9;
    try { r = MC.metrics.mission(w, m.id); } catch (e) { r = null; }
    return openAsksOf(m).length ? 0 : (r && r.band === 'behind' ? 1 : (m.status === 'paused' ? 5 : 2)) + (fin(o.by) ? Math.min(0.9, o.by / 1000) : 0);
  }
  function sortedGoals(w, goals) { return goals.slice().sort(function (a, b) { return urgency(w, a) - urgency(w, b); }); }
  function answerAsk(m, a, o) {
    var r = null;
    try { r = MC.missions.answerAndTell(m.id, a.id, o); } catch (e) { r = { ok: false, error: String(e.message || e) }; }
    return r;
  }
  // The lead goal: its route at compact height, the progress number top right. The decision is answered in "Waiting on you" just below.
  function LeadGoal(p) {
    var w = p.world, m = p.m, f = goalFacts(w, m), Route = ui('Route'), Pace = ui('RoutePace'), Fig = ui('Fig');
    return html`<section className=${cx('gl-row hm-lead', 'is-' + f.status.tone)} data-goal=${m.id} aria-label="Your most urgent goal">
      <div className="hm-lead-h">
        <div className="hm-lead-t"><h2 className="gl-title"><a href=${'#missions/' + encodeURIComponent(m.id)} onClick=${function (e) { e.preventDefault(); go('missions', m.id); }}>${m.goalText}</a></h2>
          <p className="hm-lead-s"><span className=${cx('gl-status', 'is-' + f.status.tone)}>${f.status.text}</span>${f.verdict ? html` <span className=${cx('gl-verdict', 'is-' + f.tone)}>${Fig ? html`<${Fig} agent="home" spec=${{ k: 'goal', id: m.id, part: 'forecast' }}>${f.verdict}<//>` : f.verdict}</span>` : null}</p></div>
        ${Pace ? html`<${Pace} world=${w} m=${m} agent="home" />` : null}
      </div>
      ${MC.owner ? html`<${MC.owner.Line} world=${w} m=${m} since=${true} />` : null}
      ${Route ? html`<${Route} world=${w} m=${m} compact=${true} agent="home" />` : null}
    </section>`;
  }
  function MiniGoal(p) {
    var w = p.world, m = p.m, f = goalFacts(w, m), Mini = ui('MiniRoute'), by = m.objective && fin(m.objective.by) ? (L().dayShort ? L().dayShort(m.objective.by) : '') : '';
    return html`<li className=${cx('gl-row hm-mini', 'is-' + f.status.tone)} data-goal=${m.id}>
      <h3 className="gl-title"><a href=${'#missions/' + encodeURIComponent(m.id)} onClick=${function (e) { e.preventDefault(); go('missions', m.id); }}>${m.goalText}</a></h3>
      ${MC.owner ? html`<${MC.owner.Row} world=${w} m=${m} />` : null}
      ${Mini ? html`<${Mini} world=${w} m=${m} />` : null}
      <p className="hm-mini-n"><b>${f.progress.replace(/ (win-backs|orders|sign-ups|unsubscribes|revenue)$/, '')}</b>${by ? html`<span> by ${by}</span>` : null}${f.ask ? html`<span className="hm-mini-ask"> Needs you</span>` : (m.status === 'done' ? html`<span> ${f.status.text}</span>` : null)}</p>
    </li>`;
  }

  /* ======================= the page ======================= */
  function Home() {
    useStoreTick();
    var React = window.React, ar = React.useState(false), arranging = ar[0], setArranging = ar[1];
    var w = world();
    // P7B-W1: a visit moves the "since you were last here" marker (logged, silent; only when time has passed)
    React.useEffect(function () {
      var w0 = world(), v = w0 && MC.home && MC.home.visit ? MC.home.visit(w0) : null;
      if (w0 && MC.home && (!v || v.last !== w0.meta.tick)) dispatch('home/visit', {});
    }, []);
    if (!w) return html`<section className="v-home"><h1 id="page-title" tabIndex="-1">Home</h1></section>`;
    var goals = sortedGoals(w, liveGoals(w)), now = w.meta.tick, snap = null, total = 0;
    try { snap = MC.metrics.asks(w); } catch (e) { snap = null; }
    var waiting = snap ? snap.count : 0;
    goals.forEach(function (m) { try { var r = MC.metrics.mission(w, m.id); if (r) total += r.revenue || 0; } catch (e) { /* skip */ } });
    var revMonth = null; try { revMonth = MC.metrics.revenue(w); } catch (e) { revMonth = null; }   // round 5: this month's orders (earned) and what part campaigns are credited with, one definition
    /* round 5: the feed never repeats the headline or the decision card: no "Asked you: ..." (it is in Waiting on you), no "Goal set: ..." (it is the title) */
    var facts = recentFacts(w, goals, 14).filter(function (f) { return f.kind !== 'ask' && !/^Goal set:/.test(f.text); }).slice(0, 6), Btn = ui('Button');
    // P8-A (HOME-1): one plain sentence about the state of your goals. The queue and the revenue are their own labelled blocks below.
    var hero = goals.length ? goalSentence(w, goals) : 'No goals yet. Give the agents one and they get started.';
    var newBtn = Btn ? html`<${Btn} kind="primary" onClick=${openGoalDrawer}>New goal<//>` : html`<button type="button" onClick=${openGoalDrawer}>New goal</button>`;
    var arrBtn = html`<button type="button" className="hm-arrange-btn" id="home-arrange-btn" aria-expanded=${arranging ? 'true' : 'false'} aria-controls="home-arrange" onClick=${function () { setArranging(!arranging); }}>Arrange Home</button>`;
    var sections = {
      digest: function () { return html`<${Digest} key="digest" world=${w} />`; },
      pinned: function () { return !arranging && MC.home.pins(w).length === 0 ? null : html`<${Pinned} key="pinned" world=${w} />`; },   /* P9-A: no empty block */
      goals: function () {
        var rest = goals.slice(1);
        if (goals.length && !rest.length) return null;
        return html`<section key="goals" className="hm-sec" aria-labelledby="hm-goals-h" data-section="goals">
          <h2 id="hm-goals-h" className="hm-h">Goals <a className="hm-all" href="#missions" onClick=${function (e) { e.preventDefault(); go('missions'); }}>All goals</a></h2>
          ${goals.length ? html`<ul className="hm-minis" aria-label="Other goals">${rest.map(function (m) { return html`<${MiniGoal} key=${m.id} world=${w} m=${m} />`; })}</ul>` : (function () {
            var E = ui('EmptyState');
            return E ? html`<${E} title="Give the agents a goal" body="Say the outcome, the deadline and any limits. Agents plan it, do the work and ask you only for decisions." action=${newBtn} />` : null;
          })()}
        </section>`;
      },
      team: function () { return html`<${TeamBrief} key="team" world=${w} facts=${facts} now=${now} showGoal=${goals.length > 1} />`; },
      revenue: function () {
        return html`<section key="revenue" className="hm-sec" aria-labelledby="hm-rev-h" data-section="revenue">
          <h2 id="hm-rev-h" className="hm-h">Revenue this month</h2>
          ${goals.length ? html`<p className="hm-rev-big">${(function () { var Fig = ui('Fig'), big = html`<strong className="num">${money(revMonth ? revMonth.earned : total, true)}</strong>`, sub = revMonth && Fig ? html`<span>ordered this month, <${Fig} agent="home" spec=${{ k: 'rev', part: 'goals' }}>${money(revMonth.goals, true)}<//> credited to your goals this month</span>` : html`<span>${revMonth ? 'ordered this month, ' + money(revMonth.goals, true) + ' credited to your goals this month' : 'credited to your goals'}</span>`; return html`${revMonth && Fig ? html`<${Fig} agent="home" spec=${{ k: 'rev', part: 'earned' }}>${big}<//>` : big} ${sub}`; })()} <a href="#results" onClick=${function (e) { e.preventDefault(); go('analytics'); }}>See results</a></p>` : null}
          ${goals.length && ui('Details') ? html`<${ui('Details')} summary="How this is counted"><p className="hm-rev-line" id="home-credited">${creditedLine(w, total)}</p><//>` : null}
          <${RevenueChart} world=${w} />
        </section>`;
      },
      activity: function () {   /* P9-A: merged into "What the team did"; shown alone only when that block is tucked away */
        return MC.home.visible(w).indexOf('team') >= 0 ? null : html`<${TeamBrief} key="activity" world=${w} facts=${facts} now=${now} showGoal=${goals.length > 1} />`;
      }
    };
    var vis = MC.home.visible(w), main = vis.filter(function (id) { return id !== 'waiting' && sections[id]; });
    return html`<section className="v-home" aria-label="Home">
      <header className="hm-head">
        <div>
          <h1 id="page-title" tabIndex="-1">Home</h1>
          <p className="hm-hero">${hero}</p>
        </div>
        <div className="hm-head-actions">${arrBtn}${newBtn}</div>
      </header>
      ${/* P8-A (HOME-5): the one-line getting-started note sits below the title, and goes once three steps are done (Help keeps the list) */ MC.help && MC.help.HomeChecklist ? html`<${MC.help.HomeChecklist} />` : null}
      ${MC.ui && MC.ui.PresenceStrip ? html`<${MC.ui.PresenceStrip} />` : null}
      ${arranging ? html`<${Arrange} world=${w} onClose=${function () { setArranging(false); }} />` : null}
      ${goals.length && vis.indexOf('goals') >= 0 ? html`<${LeadGoal} world=${w} m=${goals[0]} />` : null}
      ${vis.indexOf('waiting') >= 0 ? html`<aside className="hm-side" data-section="waiting"><${Decisions} world=${w} /></aside>` : null}
      <div className="hm-grid">
      <div className="hm-main">${main.map(function (id) { return sections[id](); })}</div>
      </div>
      ${/* P9-A (N-14): the one global sample-workspace affordance; pages no longer each explain it */ (MC.uiStore.getState().workspace || 'sample') === 'sample' ? html`<p className="hm-quiet hm-sample" id="home-sample">You are looking at the sample workspace, a made-up outdoor retailer. <a href="#settings/workspace" onClick=${function (e) { e.preventDefault(); go('settings', 'workspace'); }}>Try it with your data</a></p>` : null}
    </section>`;
  }

  MC.goalUi = { urgency: urgency, GoalRow: GoalRow, GoalRows: GoalRows, Progress: Progress, goalFacts: goalFacts, factsOf: factsOf, FactRow: FactRow, statusOf: statusOf, queueWords: queueWords, liveGoals: liveGoals, AskRow: AskRow, lcFirst: lcFirst };
  MC.views.home = Home;
})();
