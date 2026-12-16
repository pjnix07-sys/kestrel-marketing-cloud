/* Marketing Cloud - the agent inside a work page, coach mode and visible memory (Lane R of the active-agents round).
   MC.ui.PageAgent: one quiet button on a page ("Ask about this audience") that opens the companion pane (MC.ui.companion.Pane, surface "page") with the
     page as context: route, the open object and a few facts. The agent speaks first once, with things to try; replies refine the answer in the same
     thread. MC.ui.pageAsk(id, text, extra) opens a page's pane and asks it something (a "Why?" button on a chart does this).
   Coach mode (G9, MC.coach in js/core/page-agents.js): after an agent suggestion the pane shows one line of why it works and "Show me how", which
     lists the steps with links to the real screens (the same idea as the Help walkthroughs: each step opens the real thing). After you accept five
     suggestions of one kind the tips for that kind stop (coach/fade is logged); "Turn off tips" is coach/set.
   Visible memory (G7, MC.learn): MC.ui.LearnedPanel is "What the team has learned about you" on the Team page: each preference as one plain
     sentence with its evidence, status (learned, applied, off), and Keep using, Turn off and Edit.
   The parts the agent answers with (segment, walk, story, goal, ftest) are drawn in js/ui/page-parts.js. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.ui = MC.ui || {};
  var React = window.React, html = MC.html || (window.htm && window.htm.bind(React.createElement));
  if (!React || !html) return;
  var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef, assign = Object.assign;
  var UI = MC.ui;

  function T() { return MC.threads; }
  function CP() { return MC.ui.companion; }
  function world() { return MC.store.getState(); }
  function report(e) { if (window.console && console.error) console.error(e); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function Btn(p) { var B = ui('Button'); return B ? html`<${B} ...${p}>${p.children}<//>` : html`<button type="button" onClick=${p.onClick} disabled=${p.disabled}>${p.children}</button>`; }
  function toast(t) { try { MC.uiStore.addToast(t); } catch (e) { report(e); } }
  function goTo(route, focus) { if (MC.nav && MC.nav.go) MC.nav.go(route, focus); }
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } }
  UI.act = dispatch;

  /* ======================= the page agent ======================= */
  var agents = {};
  // Say one result in a page agent's thread, unless the newest turn already says exactly that (a second tap on the same number adds nothing).
  function sayOnce(info, res) {
    var th = T().byKey(world(), T().key(info)), last = th && th.turns.length ? th.turns[th.turns.length - 1] : null;
    if (last && last.by === 'agent' && last.result && last.result.text === T().clean(res).text) return;
    T().speak(info, 'analyst', T().clean(res));
  }
  UI.sayOnce = sayOnce;
  /* "How did you get this?" (Round 6, MC.explain): tap a headline number and the page agent states what it means, re-derives it live and links to the rows.
     `agent` is the page agent's id, or 'home' for the Home brief. Returns false when there is nowhere to say it. */
  UI.explainNumber = function (agent, spec) {
    var w = world(), res = MC.explain && MC.explain.result ? MC.explain.result(w, spec) : null;
    if (!res) return false;
    if (agent === 'home') return CP().sayHome ? CP().sayHome(res) : false;
    if (/^goal:/.test(agent)) {   // Round 7: the goal page answers in the goal's own thread (agent "goal:<id>")
      var gm = w.missions && w.missions.byId[agent.slice(5)];
      if (!gm || !MC.moments || !MC.moments.goalInfo) return false;
      sayOnce(MC.moments.goalInfo(gm), res); CP().setOpen('goal', true); return true;
    }
    var a = agents[agent];
    return a && a.say ? a.say(res) : false;
  };
  // <Fig agent="home" spec={{ k: 'audience', id, ch }}>683</Fig>: the number, as it always looked, that answers "how was this counted?" when tapped.
  /* QA G F11: tapping a number opens the pane with the answer and moves focus into it; Escape closes it and focus goes back to the number you tapped (it also closes from the number itself). */
  var figOrigin = null;
  function surfaceOfAgent(agent) { return agent === 'home' ? 'home' : (/^goal:/.test(agent) ? 'goal' : 'page'); }
  function focusPane(surface, fig) {
    figOrigin = { el: fig, surface: surface };
    var n = 0;
    (function tick() {
      var pane = document.getElementById('cp-pane-' + surface);
      if (pane) { var log = pane.querySelector('.cp-log'), t = log || pane; try { if (!log) pane.setAttribute('tabindex', '-1'); t.focus({ preventScroll: true }); } catch (e) { /* not focusable */ } return; }
      if (++n < 15) window.requestAnimationFrame(tick);
    })();
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !figOrigin) return;
      var o = figOrigin, pane = document.getElementById('cp-pane-' + o.surface);
      if (pane && pane.contains(e.target) && !e.defaultPrevented) { figOrigin = null; window.setTimeout(function () { if (o.el && document.contains(o.el)) { try { o.el.focus(); } catch (x) { /* gone */ } } }, 40); }   // after the pane has closed and put focus on its own button
    }, true);
  }
  UI.Fig = function (p) {
    var w = world(), label = MC.explain ? MC.explain.label(w, p.spec) : 'How was this counted?';
    if (typeof p.children === 'string') {   // the name always contains the words on screen (WCAG 2.5.3)
      var vis = p.children.replace(/[.\s]+$/, '');
      if (vis && label.toLowerCase().indexOf(vis.toLowerCase()) < 0) label = vis + ', how was this counted?';
    }
    return html`<button type="button" className=${cx('fig', p.className)} data-fig=${p.spec.k} aria-label=${label} onClick=${function (e) { e.preventDefault(); e.stopPropagation(); var fig = e.currentTarget; if (UI.explainNumber(p.agent, p.spec)) focusPane(surfaceOfAgent(p.agent), fig); }}
      onKeyDown=${function (e) { var sf = surfaceOfAgent(p.agent); if (e.key === 'Escape' && !e.defaultPrevented && CP().isOpen && CP().isOpen(sf)) { e.preventDefault(); e.stopPropagation(); CP().setOpen(sf, false); } }}>${p.children}</button>`;
  };
  UI.pageAsk = function (id, text, extra) { var a = agents[id]; if (!a) return false; a.ask(text, extra); return true; };
  UI.pageOpen = function (id) { var a = agents[id]; if (!a) return false; a.open(); return true; };

  // An agent that spoke here unasked (a moment) is shown on the quiet entry until you open the pane: UI-only, never logged
  var seenTurns = {};
  function markSeen(info) { var th = T().byKey(world(), T().key(info)); if (th) th.turns.forEach(function (t) { seenTurns[th.id + ':' + t.id] = 1; }); }
  function freshOf(th) { return th ? th.turns.filter(function (t) { return t.moment && t.moment.uninvited && !seenTurns[th.id + ':' + t.id]; }) : []; }

  function PageAgent(p) {
    MC.hooks.useSelect(function (x) { return x && x.threads; });
    var st = useState(false), open = st[0], setOpen = st[1], cp = CP(), th0 = null;
    var info = { route: p.route, object: p.object || null, part: p.part || '', label: p.label, roleId: p.roleId || 'lead', builder: null };
    var w = world(), key = T().key(info), th = T().byKey(w, key);
    var infoRef = useRef(info); infoRef.current = info;
    var introRef = useRef(p.intro); introRef.current = p.intro;
    var fieldsRef = useRef(p.fieldsFrom); fieldsRef.current = p.fieldsFrom;
    function withFields(extra) {
      var cur = T().byKey(world(), T().key(infoRef.current)), f = fieldsRef.current ? fieldsRef.current(cur) : null;
      return assign({}, infoRef.current, { fields: (extra && extra.fields) || f || undefined });
    }
    function seed() {
      var ww = world(), cur = T().byKey(ww, T().key(infoRef.current));
      if (cur && cur.turns.some(function (t) { return !t.moment; })) return;   // the first thing you open already has a conversation
      var res = introRef.current ? introRef.current(ww) : null;
      // an agent already spoke up here unasked (a moment): only add the starters, so the one line it said is not said again
      if (res && cur && cur.turns.length) {
        var said = {}; cur.turns.forEach(function (t) { ((t.result && t.result.parts) || []).forEach(function (pp) { (pp.options || []).forEach(function (o) { if (o.reply) said[o.reply] = 1; }); }); });
        var more = (res.parts || []).filter(function (x) { return x.type === 'options'; }).map(function (x) { return assign({}, x, { options: x.options.filter(function (o) { return !said[o.reply]; }) }); }).filter(function (x) { return x.options.length; });
        if (Object.keys(said).length) more = [];   // its own chips (Walk me through, Why?, Test it) stay the newest buttons on screen
        res = { text: 'Anything else? Pick one, or ask in your own words.', steps: [], parts: more };
      }
      if (res && res.parts && !res.parts.length && cur && cur.turns.length) res = null;
      if (res) { try { var sp = T().speak(infoRef.current, infoRef.current.roleId, T().clean(res)); if (sp && sp.ok && MC.pageAgents && MC.pageAgents.polish && T().claudeOn()) MC.pageAgents.polish(sp.threadId, sp.turnId, {}); /* Claude-first wording; the rules line stays if it fails */ } catch (e) { report(e); } }
    }
    var host = useRef(null);
    if (!host.current) host.current = { send: function (t, extra) { return T().send(withFields(extra), t, extra); }, keep: function () {}, drop: function () {}, stale: function () { return false; } };
    function openIt() { seed(); setOpen(true); cp.setOpen('page', true); markSeen(infoRef.current); }
    useEffect(function () {
      agents[p.id] = { open: openIt, ask: function (text, extra) { openIt(); return host.current.send(text, extra); },
        say: function (res) { sayOnce(infoRef.current, res); openIt(); return true; } };   /* Round 6: "How did you get this?" speaks one rules turn, then opens the pane */
      return function () { if (agents[p.id]) delete agents[p.id]; };
    }, [p.id]);
    useEffect(function () {
      var b = document.body;
      b.classList.toggle('cp-open', open); b.classList.toggle('cp-page-open', open);
      return function () { b.classList.remove('cp-open'); b.classList.remove('cp-page-open'); };
    }, [open]);
    useEffect(function () { if (!open && MC.walkthrough) MC.walkthrough.clear(); }, [open]);
    function close() { setOpen(false); cp.setOpen('page', false); }
    var Pane = cp && cp.Pane;
    var fresh = !open ? freshOf(th) : [], who = fresh.length ? T().shortRole(fresh[0].roleId || info.roleId) : '';
    return html`<span className=${cx('pa', p.className)}>
      <button type="button" className=${cx('pa-entry', fresh.length && 'is-new')} id="cp-toggle-page" data-page-agent=${p.id} data-new=${fresh.length ? String(fresh.length) : undefined} aria-expanded=${open ? 'true' : 'false'} aria-controls="cp-pane-page" onClick=${function () { open ? close() : openIt(); }}>${fresh.length ? html`<span className="pa-new">${who} has something to say</span>` : p.entry}</button>
      ${open && Pane ? html`<${PagePane} Pane=${Pane} info=${info} host=${host.current} onClose=${close} />` : null}
    </span>`;
  }
  function PagePane(p) {
    useEffect(function () {   // the pane's own collapse button sets the shared open flag: follow it
      var u = CP().subscribe(function () { if (!CP().isOpen('page')) p.onClose(); });
      CP().setOpen('page', true);
      return u;
    }, []);
    var Pane = p.Pane;
    return html`<${Pane} surface="page" info=${p.info} host=${p.host} />`;
  }
  UI.PageAgent = PageAgent;
  /* QA round: pages with no agent of their own (Goals, Inbox, the Campaigns board, Agents, Settings) get the Lead, who understands the same
     commands as every other agent (MC.frontDoor), so there is no page you cannot direct the team from. */
  function leadIntro(w) {
    var r = MC.frontDoor && MC.frontDoor.match ? MC.frontDoor.match(w, 'help', {}) : null;
    return { text: 'Tell me what you want done from here: go to a page, pause or resume a campaign or goal, undo, approve all low-risk, or start something new.', steps: [], parts: r ? r.parts : [] };
  }
  UI.LeadAgent = function LeadAgent(p) {
    return html`<${PageAgent} id=${'lead-' + p.route} route=${p.route} part="lead" label=${p.label} roleId="lead" entry="Ask the Lead" intro=${leadIntro} />`;
  };
  // <PageAsk id="data" text="connect this file x.csv">Ask the team to model this</PageAsk>: a quiet button that asks the page's agent something, in its own pane (one agent channel).
  UI.PageAsk = function (p) {
    return html`<${Btn} kind=${p.kind || 'ghost'} size="sm" data-page-ask=${p.id} onClick=${function () { if (!UI.pageAsk(p.id, p.text)) toast({ text: 'Open the page agent first.', tone: 'neutral', actions: [] }); }}>${p.children}<//>`;
  };
  // <PageMoment id="page-results" args={...} />: when the page opens, ask MC.moments whether its agent has something worth saying unasked (budgeted, once per trigger)
  UI.PageMoment = function (p) {
    var key = p.id + '|' + JSON.stringify(p.args || {});
    useEffect(function () { if (MC.moments && MC.moments.fire) { try { MC.moments.fire(p.id, null, p.args || {}); } catch (e) { report(e); } } }, [key]);
    return null;
  };

  /* ======================= coach and learned parts ======================= */
  function Coach(p) {
    var part = p.part, w = world(), st = useState(false), how = st[0], setHow = st[1];
    var K = MC.coach, show = K && K.shows(w, part.kind);
    useEffect(function () {   // five accepted suggestions of this kind: the tips for it stop, and that is logged once
      var w2 = world();
      if (K && K.enabled(w2) && !K.faded(w2, part.kind) && K.accepted(w2, part.kind) >= K.FADE_AFTER) dispatch('coach/fade', { kind: part.kind });
    });
    if (!show) return null;
    return html`<div className="cp-coach" data-coach=${part.kind}>
      <p className="cp-coach-t"><strong>Why this works:</strong> ${part.why}</p>
      <div className="cp-acts">
        <${Btn} kind="ghost" size="sm" className="cp-coach-how" aria-expanded=${how ? 'true' : 'false'} onClick=${function () { setHow(!how); }}>${how ? 'Hide the steps' : 'Show me how'}<//>
        <${Btn} kind="ghost" size="sm" className="cp-coach-off" onClick=${function () { dispatch('coach/set', { on: false }); toast({ text: 'Tips are off. You can turn them back on under What the team has learned.', tone: 'good', actions: [] }); }}>Turn off tips<//>
      </div>
      ${how ? html`<ol className="cp-coach-steps" aria-label="Do it yourself">${part.how.map(function (h, i) {
        return html`<li key=${i}>${h.text}${h.route ? html` <button type="button" className="cp-link-btn" onClick=${function () { goTo(h.route, h.focus); }}>Open it</button>` : null}</li>`;
      })}</ol>` : null}
    </div>`;
  }
  function Learned(p) {
    return html`<div className="cp-learned" data-learned=${p.part.items.map(function (x) { return x.key; }).join(' ')}>${p.part.items.map(function (x) {
      return html`<p key=${x.key} className="cp-learned-t">${x.line} <button type="button" className="cp-link-btn" onClick=${function () { goTo('agents', { tab: 'board' }); }}>Change</button></p>`;
    })}</div>`;
  }
  function registerParts() {
    var cp = CP(); if (!cp || !cp.register) return;
    cp.register('coach', Coach);
    cp.register('learned', Learned);
  }
  registerParts();

  /* ======================= What the team has learned ======================= */
  var STATUS = { learned: 'Learned', applied: 'Applied', off: 'Turned off' };
  function Row(p) {
    var x = p.x, L = MC.learn, es = useState(false), editing = es[0], setEditing = es[1], ts = useState(x.text), text = ts[0], setText = ts[1], er = useState(''), err = er[0], setErr = er[1];
    var id = 'lp-' + x.key.replace(/[^a-z0-9]+/gi, '-');
    function save() {
      var r = L.edit(x.key, { text: text }); if (!r.ok) { setErr(r.error); return; }
      setErr(''); setEditing(false);
    }
    function mode(m) { var r = L.edit(x.key, { mode: m }); if (!r.ok) setErr(r.error); }
    function undoable(label, r) { toast({ text: label, tone: 'good', actions: r.created !== undefined && MC.commands && MC.commands.undo ? [] : [] }); }
    var locked = !!x.locked, told = x.source === 'told';
    return html`<li className=${cx('lp-row', 'is-' + x.status)} data-key=${x.key} data-status=${x.status} id=${id}>
      <div className="lp-main">
        ${editing ? html`<label className="lp-edit"><span className="lp-sr">Edit what ${MC.threads.shortRole(x.roleId)} learned</span>
          <input className="k-input" type="text" value=${text} maxLength="160" onChange=${function (e) { setText(e.target.value); }} /></label>`
          : html`<p className="lp-text">${x.text}</p>`}
        <p className="lp-meta"><span className=${cx('lp-pill', 'is-' + x.status)}>${STATUS[x.status]}</span>
          <span>${MC.threads.shortRole(x.roleId)}</span>${x.source === 'edits' ? html`<span>${x.n} ${x.n === 1 ? 'time' : 'times'}: ${x.kept} kept, ${x.dropped} dropped</span>` : null}
          ${x.source === 'dismissals' ? html`<span>${x.n} dismissed</span>` : null}${told ? html`<span>You told ${MC.threads.shortRole(x.roleId)}</span>` : null}${x.edited ? html`<span>Reworded by you</span>` : null}
          ${x.used ? html`<span>Used in ${x.used} ${x.used === 1 ? 'answer' : 'answers'}</span>` : null}${x.mode === 'ask' && !x.off ? html`<span>Ask first</span>` : null}</p>
        ${err ? html`<p className="lp-err" role="alert">${err}</p>` : null}
      </div>
      <div className="lp-acts">
        ${locked ? html`<${Btn} kind="ghost" size="sm" onClick=${function () { goTo(x.route.route, x.route.focus); }}>Change in the brand book<//>`
          : editing ? html`<${Btn} kind="primary" size="sm" className="lp-save" onClick=${save}>Save<//><${Btn} kind="ghost" size="sm" onClick=${function () { setEditing(false); setText(x.text); setErr(''); }}>Cancel<//>`
          : html`${x.off ? html`<${Btn} kind="secondary" size="sm" className="lp-on" onClick=${function () { L.confirm(x.key); }}>Turn on again<//>`
              : html`${x.status !== 'applied' || !x.confirmed ? html`<${Btn} kind="secondary" size="sm" className="lp-keep" onClick=${function () { L.confirm(x.key); }}>Keep using<//>` : null}
                <${Btn} kind="ghost" size="sm" className="lp-off" onClick=${function () { if (told) { dispatch('pref/remove', { id: x.prefId }); } else L.forget(x.key); }}>${told ? 'Forget' : 'Turn off'}<//>`}
            ${!told ? html`<${Btn} kind="ghost" size="sm" className="lp-edit-b" onClick=${function () { setEditing(true); }}>Edit<//>` : null}
            ${!told && !x.off && x.canApply ? html`<${Btn} kind="ghost" size="sm" className="lp-mode" onClick=${function () { mode(x.mode === 'ask' ? 'use' : 'ask'); }}>${x.mode === 'ask' ? 'Just do it' : 'Ask me first'}<//>` : null}`}
      </div>
    </li>`;
  }
  function LearnedPanel() {
    MC.hooks.useSelect(function () { return MC.store.version(); });
    var w = world(), L = MC.learn, K = MC.coach;
    if (!w || !L) return null;
    var items = L.list(w), D = ui('Details'), on = K ? K.enabled(w) : true;
    var body = html`<div className="lp" id="learned-panel">
      <p className="lp-lede">${items.length ? 'The team learns from what you keep, drop and dismiss. Each line is something it now does differently, and you can change or turn off any of them.'
        : 'Nothing yet. Keep or drop a few of the team’s suggestions and it will remember how you like things, and say so here.'}</p>
      ${items.length ? html`<ul className="lp-list" aria-label="What the team has learned">${items.map(function (x) { return html`<${Row} key=${x.key} x=${x} />`; })}</ul>` : null}
      <div className="lp-coach"><label className="lp-coach-l"><input type="checkbox" id="lp-coach-on" checked=${on} onChange=${function (e) { dispatch('coach/set', { on: !!e.target.checked }); }} />
        <span>Coach tips: explain why each suggestion works and show me how</span></label>
        <p className="lp-meta">The tips for one kind of suggestion stop once you have accepted five of them.</p></div>
    </div>`;
    var n = items.filter(function (x) { return !x.off; }).length;
    var sum = 'What the team has learned about you' + (n ? ' (' + n + ')' : '');
    return html`<section className="lp-sec" aria-label="What the team has learned about you">${D ? html`<${D} id="learned-d" summary=${sum}>${body}<//>` : body}</section>`;
  }
  UI.LearnedPanel = LearnedPanel;
})();
