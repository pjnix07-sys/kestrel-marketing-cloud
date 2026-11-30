/* Marketing Cloud - the agent session component (P8-G; docs/research/platform-analytics-agents-refresh.md AGT-1, GOAL-2, GOAL-3, AGT-7).
   MC.views.AgentSession renders one session from MC.sessions (js/core/sessions.js): who, the plan it sits in, typed activity (Did / Asked / Found /
   Hit a problem) with a filter, the evidence, what it made (links), who reviewed it, what can be undone and who it handed work to. It is the same
   component on a goal step (Goals), on the Team board and in the customer's Agents tab, so the same session looks the same wherever it opens.
   MC.views.SessionHost mounts whichever session the address names (?session=<id>) on a page and offers Close. "Why?" answers from the recorded
   evidence only: it never changes anything and never creates a request. The one write here is Undo, the existing logged proposal/undo. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var EMPTY = [];

  function h() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function world() { return MC.store && MC.store.getState ? MC.store.getState() : null; }
  function ago(tick, now) { try { return MC.time.relative(tick, now) || ''; } catch (e) { return ''; } }
  function go(route, focus) { try { MC.nav.go(route, focus); } catch (e) { /* no nav */ } }
  var SW = { done: 'Done', working: 'Working', blocked: 'Waiting on you', queued: 'Queued', skipped: 'Skipped' };

  function Entry(p) {
    var e = p.e, now = p.now, a = e.ask;
    return h`<li className=${cx('as-ent', 'is-' + e.type, e.context && 'is-ctx')} data-type=${e.type}>
      <span className="as-type">${MC.sessions.TYPE_WORD[e.type] || e.type}</span>
      <span className="as-ent-b"><span className="as-actor">${e.actor}</span> ${e.text}
        ${a ? h`<span className="as-opts" aria-label="Options">${a.options.map(function (o) {
          var rec = a.recommended === o, chosen = a.answer === o;
          return h`<span key=${o} className=${cx('as-opt', rec && 'is-rec', chosen && 'is-chosen')}>${o}${rec ? h` <small>Recommended</small>` : null}${chosen ? h` <small>Chosen</small>` : null}</span>`;
        })}</span>` : null}
        ${a && a.why ? h`<span className="as-why">${a.why}</span>` : null}
      </span>
      <span className="as-when num">${ago(e.tick, now)}</span>
    </li>`;
  }

  function AgentSession(p) {
    var React = R(), S = MC.sessions, w = p.world || world();
    var fs = React.useState('all'), filter = fs[0], setFilter = fs[1];
    var ws = React.useState(null), whyText = ws[0], setWhy = ws[1];
    var us = React.useState(null), msg = us[0], setMsg = us[1];
    var sess = React.useMemo(function () { return S.get(w, p.id); }, [w, p.id]);
    if (!sess) return h`<section className="as" id="as-missing"><p className="as-none">This session is no longer available.</p></section>`;
    var Mark = ui('AgentMark'), Btn = ui('Button'), Link = MC.ui && MC.ui.Xlink;
    var now = w.meta.tick, hid = 'as-h-' + sess.id.replace(/[^\w-]/g, '-');
    var acts = sess.activity.filter(function (e) { return filter === 'all' || e.type === filter || (filter !== 'asked' && e.type === 'handoff' && false); });
    var counts = {}; S.TYPES.forEach(function (t) { counts[t.id] = sess.activity.filter(function (e) { return e.type === t.id; }).length; });
    function doUndo() {
      var r = MC.store.dispatch({ type: 'proposal/undo', payload: { id: sess.undo.proposalId } });
      setMsg(r && r.ok ? { tone: 'good', text: 'Undone. The change is back as it was.' } : { tone: 'crit', text: (r && r.error) || 'That could not be undone.' });
    }
    var planShown = sess.plan.length > 6 ? sess.plan.filter(function (s, i) { return s.here || s.status === 'working' || s.status === 'blocked' || i >= sess.plan.length - 2; }) : sess.plan;
    return h`<section className=${cx('as', 'is-' + sess.kind)} id=${'as-' + sess.id.replace(/[^\w-]/g, '-')} data-session=${sess.id} aria-labelledby=${hid}>
      <header className="as-head">
        <h3 className="as-h" id=${hid}>${Mark && sess.agentId ? h`<${Mark} id=${sess.agentId} size=${15} /> ` : null}${sess.agentName}<span className=${cx('as-status', 'is-' + sess.status)}>${sess.statusWord}</span></h3>
        <p className="as-title">${sess.title}</p>
        ${sess.object ? h`<p className="as-on">On <a href="#" onClick=${function (e) { e.preventDefault(); if (sess.object.route === 'missions') go('missions', sess.object.focus); else go(sess.object.route, sess.object.focus); }}>${sess.object.label}</a></p>` : null}
        ${p.onClose ? h`<button type="button" className="as-close" id="as-close" onClick=${p.onClose}>Close</button>` : null}
      </header>
      ${sess.plan.length ? h`<div className="as-sec"><h4 className="as-k">Plan</h4>
        <ol className="as-plan" aria-label="Plan">${planShown.map(function (s) { return h`<li key=${s.id} className=${cx('as-step', 'is-' + s.status, s.here && 'is-here')} aria-current=${s.here ? 'step' : undefined}>
          <span className="as-step-s">${SW[s.status] || s.status}</span> <span className="as-step-t">${s.title}</span> <span className="as-step-a">${s.agentName}</span></li>`; })}</ol></div>` : null}
      <div className="as-sec"><h4 className="as-k">What it did</h4>
        <div className="as-filter" role="group" aria-label="Filter by kind of entry">
          <button type="button" className=${cx('as-chip', filter === 'all' && 'is-on')} aria-pressed=${filter === 'all'} id="as-f-all" onClick=${function () { setFilter('all'); }}>All ${sess.activity.length}</button>
          ${S.TYPES.map(function (t) { return h`<button key=${t.id} type="button" className=${cx('as-chip', filter === t.id && 'is-on')} aria-pressed=${filter === t.id} id=${'as-f-' + t.id} onClick=${function () { setFilter(t.id); }}>${t.label} ${counts[t.id]}</button>`; })}
        </div>
        ${acts.length ? h`<ul className="as-act" aria-label="Activity">${acts.map(function (e) { return h`<${Entry} key=${e.id} e=${e} now=${now} />`; })}</ul>` : h`<p className="as-none">Nothing of this kind yet.</p>`}
      </div>
      <div className="as-sec"><h4 className="as-k">Evidence</h4>
        ${sess.evidence.length ? h`<dl className="as-ev">${sess.evidence.map(function (x, i) { return h`<div key=${i}><dt>${x.label}</dt><dd>${x.value}</dd></div>`; })}</dl>` : h`<p className="as-none">Nothing recorded beyond the activity above.</p>`}
      </div>
      <div className="as-sec as-cols">
        <div><h4 className="as-k">Made</h4>
          ${sess.outputs.length ? h`<ul className="as-out">${sess.outputs.map(function (o) { return h`<li key=${o.kind + o.id}>${Link ? h`<${Link} kind=${o.kind} id=${o.id}>${o.label}<//>` : o.label}</li>`; })}</ul>` : h`<p className="as-none">Nothing made yet.</p>`}</div>
        <div><h4 className="as-k">Checked by</h4>
          <p className="as-rev" data-state=${sess.reviewer ? sess.reviewer.state : 'none'}>${sess.reviewer ? (sess.reviewer.name ? sess.reviewer.name + '. ' : '') + sess.reviewer.text : 'No review needed.'}</p></div>
        <div><h4 className="as-k">Undo</h4>
          <p className="as-undo">${sess.undo.text}</p>
          ${sess.undo.proposalId && Btn ? h`<${Btn} kind="secondary" size="sm" id="as-undo" onClick=${doUndo}>Undo that change<//>` : null}</div>
      </div>
      ${sess.handoffs.length ? h`<div className="as-sec"><h4 className="as-k">Hand-offs</h4><ul className="as-hands">${sess.handoffs.map(function (x, i) { return h`<li key=${i}>${x.text} <span className="as-when num">${ago(x.tick, now)}</span></li>`; })}</ul></div>` : null}
      <div className="as-foot">
        ${Btn ? h`<${Btn} kind="ghost" size="sm" id="as-why" onClick=${function () { setWhy(whyText === null ? S.why(sess) : null); }}>${whyText === null ? 'Why?' : 'Hide why'}<//>` : null}
        <span className="as-note">Why? only reads what was recorded. It changes nothing and asks nothing.</span>
      </div>
      ${whyText !== null ? h`<p className="as-whytext" role="status" id="as-whytext">${whyText}</p>` : null}
      ${msg ? h`<p className=${cx('as-msg', 'is-' + msg.tone)} role="status">${msg.text}</p>` : null}
    </section>`;
  }
  MC.views.AgentSession = AgentSession;

  // Opens a session on the page the person is on: the id goes into that page's address (?session=<id>) so it survives a reload and can be shared.
  MC.views.openSession = function (route, id) { try { MC.uiStore.setFocus(route, { session: id }); } catch (e) { /* no ui */ } };
  MC.views.closeSession = function (route) { try { MC.uiStore.setFocus(route, { session: null }); } catch (e) { /* no ui */ } };

  function SessionHost(p) {
    var route = p.route, id = MC.hooks.useUi(function (s) { var f = s.focus && s.focus[route]; return f && f.session || null; });
    MC.hooks.useSelect(function (w) { return w && w.meta ? w.meta.tick : 0; });
    MC.hooks.useSelect(function (w) { return w && w.log ? w.log.length : 0; });
    if (!id || !MC.sessions.parse(id)) return null;
    return h`<div className="as-host" id="as-host"><${AgentSession} id=${id} onClose=${function () { MC.views.closeSession(route); }} /></div>`;
  }
  MC.views.SessionHost = SessionHost;

  /* One "Open session" button, the same everywhere. */
  MC.views.SessionButton = function SessionButton(p) {
    var Btn = ui('Button'), route = p.route || (MC.uiStore.getState().route);
    function open() { MC.views.openSession(route, p.id); var el = document.getElementById('as-host'); if (el && el.scrollIntoView) setTimeout(function () { var e2 = document.getElementById('as-host'); if (e2) e2.scrollIntoView({ block: 'nearest' }); }, 60); }
    return Btn ? h`<${Btn} kind=${p.kind || 'ghost'} size="sm" id=${p.btnId} onClick=${open}>${p.children || 'Open session'}<//>` : h`<button type="button" id=${p.btnId} onClick=${open}>${p.children || 'Open session'}</button>`;
  };
})();
