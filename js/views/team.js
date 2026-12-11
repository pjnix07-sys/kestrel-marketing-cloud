/* Marketing Cloud - Team board (Agents v2, lane A1): the Agents page's first tab, MC.views.teamBoard.
   One card per role (11): what it does, its standing duties and their state, who it is waiting on, what it may do alone.
   Depth (current work, this week, scorecard, what it learned) sits in MC.ui.Details. Above the cards: this week's brief,
   decisions to lower an agent's autonomy when too many of its changes were undone, and the hand-offs between teammates.
   Reads MC.team (pure functions of the world); the only write is the logged autonomy/set and brief/weekly actions. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var EMPTY = [];

  function html() { return MC.html.apply(null, arguments); }
  function world() { return MC.store && MC.store.getState ? MC.store.getState() : null; }
  function ui(n) { return MC.ui && MC.ui[n] ? MC.ui[n] : null; }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function go(route, focus) {
    if (!MC.nav || !MC.nav.go) return;
    if (typeof route === 'object' && route) { focus = route.focus; route = route.route; }
    var m = /^missions\/(.+)$/.exec(route || '');
    if (m) { MC.nav.go('missions', decodeURIComponent(m[1])); return; }
    MC.nav.go(route, focus);
  }
  function hashOf(r) {
    if (!r) return '#';
    var route = typeof r === 'string' ? r : r.route;
    return '#' + (route === 'agents' ? 'team' : route);
  }
  function Jump(p) {
    var r = p.to;
    if (!r) return html`<span>${p.children}</span>`;
    return html`<a className=${p.className || 'tb-link'} href=${hashOf(r)} onClick=${function (e) { e.preventDefault(); go(r); }}>${p.children}</a>`;
  }
  function Details(p) { var D = ui('Details'); return D ? html`<${D} id=${p.id} summary=${p.summary}>${p.children}<//>` : html`<div>${p.children}</div>`; }
  function ago(tick, now) { try { return MC.time.relative(tick, now) || ''; } catch (e) { return ''; } }
  var STATE_WORD = { ok: 'Fine', watch: 'Check', 'needs you': 'Waiting on you', 'not set up': 'Not set up' };   /* P8-G (AGT-3): no 'On track' or 'Watching'; the card's own status uses MC.sessions.roleStatus */
  var STATE_CLS = { ok: 'ok', watch: 'watch', 'needs you': 'need', 'not set up': 'off' };

  function Dutyrow(p) {
    var d = p.d;
    return html`<li className=${'tb-duty is-' + STATE_CLS[d.state]} data-duty=${d.id} data-state=${d.state}>
      <span className="tb-duty-state">${STATE_WORD[d.state]}</span>
      <span className="tb-duty-t"><strong>${d.label}.</strong> <${Jump} to=${d.route}>${d.sentence || 'Nothing to report.'}<//></span>
    </li>`;
  }

  function clipTxt(t, n) { t = String(t || ''); return t.length > n ? MC.util.balanceQuotes(t.slice(0, n - 1) + '…') : t; }
  function dailyCounts(w, role, days) {   /* changes this role's agents made per day (24 ticks a day), oldest first */
    var out = [], P = w && w.proposals, now = w && w.meta ? w.meta.tick : 0, i;
    for (i = 0; i < days; i++) out.push(0);
    if (!P) return out;
    (P.order || EMPTY).forEach(function (pid) {
      var q = P.byId[pid]; if (!q || role.agents.indexOf(q.agentId) < 0 || ['auto', 'applied', 'undone'].indexOf(q.status) < 0) return;
      var t = typeof q.appliedTick === 'number' ? q.appliedTick : (typeof q.decidedTick === 'number' ? q.decidedTick : null);
      if (t === null) return;
      var d = days - 1 - Math.floor((now - t) / 24); if (d >= 0 && d < days) out[d]++;
    });
    return out;
  }
  function RoleCard(p) {
    var w = p.w, r = p.role, TM = MC.team;
    var ds = TM.duties(w, r.id), state = TM.roleState(ds), work = TM.work(w, r.id), waiting = TM.waiting(w, r.id), wk = TM.week(w, r.id);
    var sc = TM.scorecard(w, r.id), auth = TM.authority(w, r.id), Mark = ui('AgentMark'), Prefs = ui('PrefsEditor');
    var prefs = MC.prefs && MC.prefs.list ? (function () { try { return MC.prefs.list(w, r.id) || EMPTY; } catch (e) { return EMPTY; } })() : null;
    var wait0 = waiting[0];
    var onFirst = r.agents[0], names = r.agents.length > 1 ? r.agents.map(function (a) { return TM.skillName(a); }).filter(Boolean) : [];
    var hid = 'tb-' + r.id + '-h', rs = MC.sessions ? MC.sessions.roleStatus(w, r.id) : { status: 'idle', word: STATE_WORD[state] };
    var now = (work.items[0] && work.items[0].text) || (wait0 ? wait0.text : '') || (ds.filter(function (d) { return d.state !== 'ok' && d.sentence; })[0] || {}).sentence || 'Idle, nothing due.';
    var days = dailyCounts(w, r, 14), Sp = MC.charts && MC.charts.Sparkline;
    return html`<article className=${'tb-card is-' + STATE_CLS[state]} id=${'tb-' + r.id} data-role=${r.id} data-state=${state} aria-labelledby=${hid}>
      <header className="tb-card-h">
        ${Mark ? html`<${Mark} id=${onFirst} size=${18} badge=${true} />` : null}
        <h3 id=${hid} className="tb-role">${r.title}</h3>
        <p className="tb-state" data-status=${rs.status}><span className="tb-chip" aria-hidden="true"></span>${rs.word}</p>
      </header>
      <p className="tb-now">${clipTxt(now, 90)}</p>
      <p className="tb-act">${Sp ? html`<${Sp} values=${days} width=${96} height=${22} ariaLabel=${'Changes per day over two weeks, ' + wk.done + ' this week'} />` : null}<span className="tb-act-n num"><strong>${wk.done}</strong> this week</span></p>
      ${MC.views.SessionButton && MC.sessions ? html`<p className="tb-sess"><${MC.views.SessionButton} id=${MC.sessions.idOf.role(r.id)} route="agents" btnId=${'tb-sess-' + r.id}>Open session<//></p>` : null}
      <${Details} id=${'tb-' + r.id + '-duties'} summary="Job, duties and what it may do alone">
        <p className="tb-job">${r.job}</p>
        <p className="tb-owns"><span className="tb-k">Owns</span> ${r.owns.map(function (o, i) { return html`<span key=${o.route + o.label}>${i ? ', ' : ''}<${Jump} to=${o.route}>${o.label}<//></span>`; })}</p>
        <ul className="tb-duties" aria-label=${'Standing duties of ' + r.title}>${ds.map(function (d) { return html`<${Dutyrow} key=${d.id} d=${d} />`; })}</ul>
        <p className="tb-wait"><span className="tb-k">Waiting on</span> ${wait0 ? html`<span><strong>${wait0.who}</strong>: <${Jump} to=${wait0.route}>${wait0.text}<//>${waiting.length > 1 ? ' and ' + (waiting.length - 1) + ' more' : ''}</span>` : 'Nothing.'}</p>
        <p className="tb-auth"><span className="tb-k">Authority</span> ${auth}</p>
      <//>
      <${Details} id=${'tb-' + r.id + '-more'} summary="Work, results, your instructions and what it has learned">
        <div className="tb-more">
          ${names.length ? html`<p><span className="tb-k">Also does</span> ${names.join(', ')}.</p>` : null}
          <p><span className="tb-k">Skills you can ask for</span> ${r.skills.join('; ')}.</p>
          <div><p className="tb-k">Working on</p>
            ${work.items.length ? html`<ul className="tb-list">${work.items.map(function (x, i) { return html`<li key=${i}><${Jump} to=${x.route}>${x.text}<//></li>`; })}</ul>` : html`<p>Nothing right now.</p>`}</div>
          <p><span className="tb-k">This week</span> ${TM.weekText(wk)}</p>
          <p><span className="tb-k">Scorecard</span> ${TM.scoreText(sc)}</p>
          <div><p className="tb-k">How it works for you</p>
            ${MC.ui && MC.ui.AgentConfig ? html`<${MC.ui.AgentConfig} roleId=${r.id} />` : null}</div>
          <div><p className="tb-k">What it has learned about how you like things</p>
            ${Prefs ? html`<${Prefs} roleId=${r.id} />` : (prefs && prefs.length ? html`<ul className="tb-list">${prefs.map(function (x) { return html`<li key=${x.id}>${x.text}</li>`; })}</ul>`
              : html`<p>Nothing yet. When you dismiss a suggestion with a reason or edit a draft, it remembers.</p>`)}</div>
        </div>
      <//>
    </article>`;
  }

  function lowerAutonomy(x, setMsg) {
    var r = MC.store.dispatch({ type: 'autonomy/set', payload: { scope: 'workspace', key: x.key, level: x.to || 'suggest' } });
    setMsg(r && r.ok === false ? (r.error || 'That did not go through.') : 'Done. ' + (MC.team.name(x.agentId)) + ' now asks first.');
  }
  function ReversionCard(p) {
    var x = p.x, React = window.React, ms = React.useState(null), msg = ms[0], setMsg = ms[1], Btn = ui('Button');
    var cls = MC.guardrails && MC.guardrails.policyKey ? (MC.guardrails.policyKey(x.key) || {}).cls : x.key;
    return html`<li className="tb-rev" data-reversion=${x.agentId}>
      <p className="tb-rev-t">${x.text}</p>
      <div className="tb-rev-a">
        ${Btn ? html`<${Btn} kind="primary" size="sm" onClick=${function () { lowerAutonomy(x, setMsg); }}>Set ${cls} to Suggest<//>` : html`<button type="button" onClick=${function () { lowerAutonomy(x, setMsg); }}>Set ${cls} to Suggest</button>`}
        <a className="tb-link" href="#team" onClick=${function (e) { e.preventDefault(); go('agents', { tab: 'guardrails' }); }}>Review all limits</a>
      </div>
      ${msg ? html`<p role="status" className="tb-note">${msg}</p>` : null}
    </li>`;
  }

  function Brief(p) {
    var w = p.w, TM = MC.team, b = TM.latestBrief(w), React = window.React, ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    function write() {
      var r = MC.store.dispatch({ type: 'brief/weekly', payload: TM.buildWeekly(MC.store.getState()) });
      setMsg(r && r.ok === false ? (r.error || 'That did not go through.') : null);
    }
    var all = TM.briefs(w).slice().reverse().slice(1, 5);
    return html`<section className="tb-sec" aria-labelledby="tb-brief-h">
      <h3 id="tb-brief-h" className="tb-h">Weekly brief</h3>
      ${b ? html`<div className="tb-brief" data-brief=${b.id}><p className="tb-brief-t">${b.title}</p>
        <ul className="tb-list">${b.lines.map(function (l, i) { return html`<li key=${i}>${l.route ? html`<${Jump} to=${l.route}>${l.text}<//>` : l.text}</li>`; })}</ul></div>`
        : html`<p className="tb-none">The Planner writes the first brief on Monday morning.</p>`}
      <${Details} id="tb-brief-more" summary="Earlier briefs and write one now">
        <div className="tb-more">
          ${all.length ? all.map(function (x) { return html`<div key=${x.id}><p className="tb-k">${x.title}</p><ul className="tb-list">${x.lines.map(function (l, i) { return html`<li key=${i}>${l.text}</li>`; })}</ul></div>`; }) : html`<p>No earlier briefs.</p>`}
          <p><button type="button" className="tb-btn" id="tb-brief-now" onClick=${write}>Write this week’s brief now</button></p>
          ${msg ? html`<p role="alert" className="tb-note">${msg}</p>` : null}
        </div>
      <//>
    </section>`;
  }

  function Handoffs(p) {
    var w = p.w, TM = MC.team, now = w.meta.tick, hs0 = TM.handoffs(w, now - 168);
    // P8-A: identical hand-offs (same from, to and reason) collapse into one row with a count and when the first one happened
    var hs = [], byKey = {};
    hs0.forEach(function (h) {
      var k = (h.from || '') + '|' + (h.to || '') + '|' + (h.reason || '');
      if (byKey[k]) { byKey[k].n++; if (h.tick < byKey[k].first) byKey[k].first = h.tick; if (h.tick > byKey[k].tick) { var f0 = byKey[k].first, n0 = byKey[k].n; byKey[k] = Object.assign({}, h, { n: n0, first: f0 }); hs[hs.indexOf(hs.filter(function (x) { return (x.from || '') + '|' + (x.to || '') + '|' + (x.reason || '') === k; })[0])] = byKey[k]; } return; }
      byKey[k] = Object.assign({}, h, { n: 1, first: h.tick }); hs.push(byKey[k]);
    });
    var shown = hs.slice(0, 5);
    return html`<section className="tb-sec" aria-labelledby="tb-hand-h">
      <h3 id="tb-hand-h" className="tb-h">Hand-offs this week</h3>
      ${shown.length ? html`<ul className="tb-hands" id="tb-handoffs">${shown.map(function (h, i) {
        var st = TM.handoffState(w, h);
        var from = h.from && TM.role(h.from) ? TM.role(h.from).title : (TM.name(h.fromAgent) || 'A teammate'), to = h.to && TM.role(h.to) ? TM.role(h.to).title : null;
        return html`<li key=${i} className="tb-hand"><span className="tb-hand-who">${from}${to ? html` <span aria-hidden="true">→</span><span className="tb-sr"> to </span> ${to}` : ''}</span>
          <span className="tb-hand-r"><${Jump} to=${h.objectRoute}>${h.reason}<//></span> <span className="tb-hand-t num">${h.n > 1 ? h.n + ' times, since ' + ago(h.first, now) : ago(h.tick, now)}</span> <span className=${'tb-hand-state is-' + st.state} data-state=${st.state}>${st.text}</span></li>`;
      })}</ul>${hs.length > shown.length ? html`<p className="tb-none">${plural(hs.length - shown.length, 'more hand-off')} this week.</p>` : null}`
        : html`<p className="tb-none">No hand-offs yet this week. They appear when one teammate passes work to another.</p>`}
    </section>`;
  }

  function Board() {
    MC.hooks.useSelect(function () { return MC.store.version(); });
    var w = world(), TM = MC.team;
    if (!w || !TM) return html`<p className="cn-muted">Loading the team…</p>`;
    var revs = TM.allReversions(w), roles = TM.roles();
    var needs = 0; roles.forEach(function (r) { if (TM.roleState(TM.duties(w, r.id)) === 'needs you') needs++; });
    var asks = 0, sugg = 0; try { var aq = MC.metrics.asks(w); asks = aq.decisions; sugg = aq.suggestions; } catch (e) { asks = 0; }   /* P8-A: decisions and suggestions, counted apart */
    return html`<div className="tb" id="team-board">
      <p className="tb-lede">${asks ? plural(asks, 'decision') + ' ' + (asks === 1 ? 'needs' : 'need') + ' you' : 'Nothing is waiting on you'}${sugg ? ' and ' + plural(sugg, 'suggestion') + ' ' + (sugg === 1 ? 'is' : 'are') + ' open' : ''}. <${Jump} to=${'approvals'}>Open the inbox<//></p>
      ${revs.length ? html`<section className="tb-sec" aria-labelledby="tb-rev-h"><h3 id="tb-rev-h" className="tb-h">Decisions for you</h3>
        <ul className="tb-revs">${revs.map(function (x) { return html`<${ReversionCard} key=${x.agentId + x.key} x=${x} />`; })}</ul></section>` : null}
      ${MC.views.SessionHost ? html`<${MC.views.SessionHost} route="agents" />` : null}
      <div className="tb-grid">${roles.map(function (r) { return html`<${RoleCard} key=${r.id} role=${r} w=${w} />`; })}</div>
      ${/* Lane R: visible memory (G7) */ ui('LearnedPanel') ? html`<${ui('LearnedPanel')} />` : null}
      <${Details} id="tb-week" summary="Weekly brief and hand-offs"><div className="tb-top"><${Brief} w=${w} /><${Handoffs} w=${w} /></div><//>
      <p className="tb-none"><${Jump} to=${{ route: 'agents', focus: { tab: 'team' } }}>Settings, limits and run history for each skill<//></p>
    </div>`;
  }

  MC.views.teamBoard = Board;
})();
