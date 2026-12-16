/* Marketing Cloud - application shell (docs/PRODUCT.md section 2, Phase 8 lane P8A): the icon rail (+ New picker, Home, Goals,
   Approvals, Campaigns, Audiences, Data, Content, Results, Agents), the phone bottom bar, the Asks drawer (mission asks first, then proposals),
   a New goal drawer, theme, batched autopilot toasts, bare-hash router (#missions, #missions/<id>, #team and the
   artifact routes), error boundaries, boot. Sample tenant: Fernway Outfitters (fictional). No clock, pace or
   playback controls anywhere: the product is live software reacting to real state. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var root = document.getElementById('app');

  /* ---------------- library guard ---------------- */
  function bootMessage(title, body) {
    if (!root) return;
    while (root.firstChild) root.removeChild(root.firstChild);
    var card = document.createElement('div');
    card.className = 'app-boot app-boot--error';
    card.setAttribute('role', 'alert');
    var h = document.createElement('p');
    h.className = 'app-boot-title';
    h.textContent = title;
    var p = document.createElement('p');
    p.className = 'app-boot-body';
    p.textContent = body;
    card.appendChild(h);
    card.appendChild(p);
    root.appendChild(card);
  }
  if (!window.React || !window.ReactDOM || typeof window.htm !== 'function' || typeof window.ReactDOM.createRoot !== 'function') {
    bootMessage("Couldn't load the interface libraries.", "Check your connection and reload.");
    return;
  }
  if (!MC.store || typeof MC.store.subscribe !== 'function' || !MC.uiStore || typeof MC.uiStore.getState !== 'function') {
    bootMessage("Marketing Cloud couldn't start.", 'A core file failed to load. Reload the page; if it keeps happening, the deployment is incomplete.');
    return;
  }

  var React = window.React;
  var html = MC.html || window.htm.bind(React.createElement);
  var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef, useMemo = React.useMemo;
  var DOT = '·';
  var ELL = '…';

  function cx() {
    var out = [];
    for (var i = 0; i < arguments.length; i++) { if (arguments[i]) out.push(arguments[i]); }
    return out.join(' ');
  }
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function plural1(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function ui(name) { var c = MC.ui && MC.ui[name]; return typeof c === 'function' ? c : null; }
  function Icon(p) { var I = ui('Icon'); return I ? html`<${I} name=${p.name} size=${p.size || 16} />` : null; }
  function useSel(sel, eq) {
    if (MC.hooks && typeof MC.hooks.useSelect === 'function') return MC.hooks.useSelect(sel, eq);
    return undefined;
  }
  function useUi(sel, eq) { return MC.hooks.useUi(sel, eq); }
  function useMedia(q) {
    if (MC.hooks && typeof MC.hooks.useMedia === 'function') return MC.hooks.useMedia(q);
    return false;
  }
  function setUi(patch) { MC.uiStore.set(patch); }
  function go(route, focus) { if (MC.nav && MC.nav.go) MC.nav.go(route, focus); }
  function agentName(id) { var t = MC.team && MC.team.name ? MC.team.name(id) : null; return t || (MC.ui && MC.ui.agentName ? MC.ui.agentName(id) : id); }   /* P8-A: role names everywhere */

  /* ---------------- on-demand views: a view's script and stylesheet load the first time its route opens ---------------- */
  var VQ = '?v=' + encodeURIComponent(MC.BUILD || '0');
  var LAZY = {
    missions: { js: 'mission', css: 'mission' }, plan: { js: 'plan', css: 'plan' }, campaigns: { js: 'campaigns', css: 'campaigns' }, content: { js: 'content', css: 'content', also: [{ js: 'content-hub', view: 'contentHub' }] } /* P8-B: the Library, New picker and brand kit load with Content */,
    audiences: { js: 'audiences', css: 'audiences', also: [{ js: 'profile', css: 'profile', view: 'profile' }] }, analytics: { js: 'analytics', css: 'analytics', also: [{ js: 'reports', css: 'reports', view: 'reports' }] },   // Phase 6 M2: Reports and Dashboards tabs load with Results
    agents: { js: 'console', css: 'console' }, connect: { js: 'connect' }, tour: { js: 'tour' },
    data: { js: 'data', css: 'data' },   /* P8-A: the Data area (P8D builds js/views/data.js; until then a plain placeholder stands in) */
    settings: { js: 'settings', css: 'settings' }   // also draws Home and the empty pages while a real workspace is open (MC.real)
  };
  var lazyState = {}, lazySubs = [], lazyVer = 0;
  function lazyNotify() { lazyVer++; lazySubs.slice().forEach(function (fn) { try { fn(lazyVer); } catch (e) { report(e); } }); }
  function lazyReady(key) {
    if (key === 'connect') return !!MC.connect;
    if (key === 'tour') return !!MC.tour;
    var def = LAZY[key], ok = !!(MC.views && typeof MC.views[key] === 'function');
    if (ok && def && def.also) def.also.forEach(function (a) { if (!(MC.views && typeof MC.views[a.view] === 'function')) ok = false; });   // the customer page loads with Audiences
    return ok;
  }
  function addTag(tag, attrs) {
    var el = document.createElement(tag);
    Object.keys(attrs).forEach(function (k) { if (attrs[k] !== undefined) el[k] = attrs[k]; });
    // Phase 7 N4: view stylesheets go in before css/a11y.css so the accessibility layer always has the last word
    var a11y = tag === 'link' ? document.querySelector('link[href^="css/a11y.css"]') : null;
    if (a11y) document.head.insertBefore(el, a11y); else document.head.appendChild(el);
    return el;
  }
  function loadLazy(key) {
    var def = LAZY[key];
    if (!def || lazyReady(key)) return Promise.resolve();
    var st = lazyState[key];
    if (st && st.promise && !st.error) return st.promise;
    st = lazyState[key] = { error: false };
    var parts = [new Promise(function (resolve, reject) {
      var sc = document.createElement('script');
      sc.src = 'js/views/' + def.js + '.js' + VQ;
      sc.onload = function () { resolve(); };
      sc.onerror = function () { sc.remove(); reject(new Error('Could not load ' + key)); };
      document.body.appendChild(sc);
    })];
    if (def.css && !document.querySelector('link[data-lazy="' + key + '"]')) {
      parts.push(new Promise(function (resolve) {
        addTag('link', { rel: 'stylesheet', href: 'css/views/' + def.css + '.css' + VQ, onload: resolve, onerror: resolve }).setAttribute('data-lazy', key);
      }));
    }
    (def.also || []).forEach(function (a) {
      parts.push(new Promise(function (resolve, reject) {
        var sc = document.createElement('script');
        sc.src = 'js/views/' + a.js + '.js' + VQ;
        sc.onload = function () { resolve(); };
        sc.onerror = function () { sc.remove(); reject(new Error('Could not load ' + key)); };
        document.body.appendChild(sc);
      }));
      if (a.css && !document.querySelector('link[data-lazy="' + a.view + '"]')) {
        parts.push(new Promise(function (resolve) {
          addTag('link', { rel: 'stylesheet', href: 'css/views/' + a.css + '.css' + VQ, onload: resolve, onerror: resolve }).setAttribute('data-lazy', a.view);
        }));
      }
    });
    st.promise = Promise.all(parts).then(function () { lazyNotify(); }, function (e) { st.error = true; lazyNotify(); throw e; });
    st.promise.catch(function () { /* reported through lazyStatus */ });
    return st.promise;
  }
  MC.loadView = function (key) { return loadLazy(key); };   // P8-A: other views (Audiences -> Consent) pull in another view's code on demand
  function lazyStatus(key) {
    if (lazyReady(key)) return 'ready';
    if (!LAZY[key]) return 'missing';
    return lazyState[key] && lazyState[key].error ? 'error' : 'loading';
  }
  function useLazyVersion() {
    var st = useState(lazyVer);
    useEffect(function () { lazySubs.push(st[1]); st[1](lazyVer); return function () { var i = lazySubs.indexOf(st[1]); if (i >= 0) lazySubs.splice(i, 1); }; }, []);
    return st[0];
  }
  // After boot, fetch the other views' files into the HTTP cache when the browser is idle (no parsing, no execution).
  function prefetchViews() {
    var keys = ['missions', 'campaigns', 'content', 'audiences', 'analytics', 'agents'], i = 0;
    function one() {
      if (i >= keys.length) return;
      var def = LAZY[keys[i++]];
      try {
        addTag('link', { rel: 'prefetch', as: 'script', href: 'js/views/' + def.js + '.js' + VQ });
        addTag('link', { rel: 'prefetch', as: 'style', href: 'css/views/' + def.css + '.css' + VQ });
      } catch (e) { /* prefetch is an optimisation only */ }
      idle(one);
    }
    idle(one);
  }
  function idle(fn) {
    if (window.requestIdleCallback) window.requestIdleCallback(fn, { timeout: 4000 });
    else window.setTimeout(fn, 1200);
  }
  // Input modality: lets the page heading take focus after navigation without a ring for pointer users.
  (function trackInput() {
    var d = document.documentElement;
    document.addEventListener('keydown', function (e) { if (e.key !== 'Shift' && e.key !== 'Control' && e.key !== 'Alt' && e.key !== 'Meta') d.setAttribute('data-input', 'keyboard'); }, true);
    document.addEventListener('pointerdown', function () { d.setAttribute('data-input', 'pointer'); }, true);
  })();

  var TITLES = { settings: 'Settings', missions: 'Goals', plan: 'Goals', data: 'Data', home: 'Home', approvals: 'Inbox', agents: 'Agents', campaigns: 'Campaigns', content: 'Content', audiences: 'Audiences', analytics: 'Results' };
  function openGoal() { setUi({ drawer: 'goal' }); }
  var THEMES = [
    { value: 'system', label: 'System', icon: 'monitor', ariaLabel: 'System theme' },
    { value: 'light', label: 'Light', icon: 'sun', ariaLabel: 'Light theme' },
    { value: 'dark', label: 'Dark', icon: 'moon', ariaLabel: 'Dark theme' }
  ];

  /* ---------------- selectors (module-level, stable) ---------------- */
  function selReady(w) { return !!w; }
  function selPeople(w) { return w ? w.profiles.n : -1; }
  function selProposals(w) { return w ? w.proposals : null; }
  function selCampaigns(w) { return w ? w.campaigns : null; }
  function selRoute(s) { return s.route; }
  function selDrawer(s) { return s.drawer; }
  function selTheme(s) { return s.theme; }
  function selWorkspace(s) { return s.workspace || 'sample'; }   // 'sample' or a real workspace id (js/core/api.js)
  function isReal() { return (MC.uiStore.getState().workspace || 'sample') !== 'sample'; }
  function selMissions(w) { return w ? w.missions : null; }
  function selMissionFocus(s) { return s.missionFocus || null; }
  // P8-A: the rail badge counts decisions that need a person (goal questions and content reviews). Agent suggestions are counted
  // apart and labelled (selSuggestCount, queueWords). MC.metrics.asks(w).count stays the total of both.
  function selSuggestCount(w) { try { var r = w && MC.metrics && MC.metrics.asks ? MC.metrics.asks(w) : null; return r && fin(r.suggestions) ? r.suggestions : 0; } catch (e) { return 0; } }
  function selAskCount(w) {
    if (!w) return 0;
    try {
      if (MC.metrics && typeof MC.metrics.asks === 'function') {
        var r = MC.metrics.asks(w);
        if (r && fin(r.decisions)) return r.decisions;
        if (fin(r)) return r;
        if (Array.isArray(r)) return r.length;
        if (r && fin(r.count)) return r.count;
        if (r && fin(r.total)) return r.total;
        if (r && fin(r.n)) return r.n;
      }
    } catch (e) { report(e); }
    return 0;
  }
  function isLive(m) { return !!m && m.status !== 'done' && m.status !== 'stopped'; }
  function liveMissions(slice) {
    return slice && slice.order ? slice.order.map(function (id) { return slice.byId[id]; }).filter(isLive) : [];
  }
  function missionGoal(m) { return m ? (m.goalText || m.title || 'Untitled goal') : ''; }

  function report(e) { if (window.console && console.error) console.error(e); }

  /* ---------------- team personas: "Viewing as" (a synthetic team; persisted in this browser) ---------------- */
  var PERSONA_KEY = 'mc.persona.v1';
  (function initPersona() {
    var id = 'admin';
    try { var raw = window.localStorage && window.localStorage.getItem(PERSONA_KEY); if (raw && MC.catalog.persona(raw)) id = raw; } catch (e) { /* storage unavailable */ }
    MC.uiStore.set({ persona: id, decisionNotes: {} });
  })();
  function selPersona(s) { return s.persona || 'admin'; }
  function setPersona(id) {
    if (!MC.catalog.persona(id)) return;
    try { if (window.localStorage) window.localStorage.setItem(PERSONA_KEY, id); } catch (e) { /* ignore */ }
    setUi({ persona: id });
  }
  function roleLine(c) {
    var p = c.perms || [], can = [];
    if (p.indexOf('approve') >= 0) can.push('approve decisions');
    if (p.indexOf('copy') >= 0) can.push('sign off copy');
    if (p.indexOf('legal') >= 0) can.push('clear legal review');
    if (p.indexOf('schedule') >= 0) can.push('schedule sends');
    if (p.indexOf('settings') >= 0) can.push('change settings');
    return can.length ? c.role + ' can ' + can.join(', ').replace(/, ([^,]*)$/, ' and $1') + '.' : c.role + ' can view everything but not approve or change anything.';
  }
  function PersonaSwitch(p) {
    var who = useUi(selPersona);
    var cur = MC.catalog.persona(who);
    return html`<div className="app-persona">
      <label className="app-persona-label" htmlFor=${p.id || 'app-persona'}>Viewing as</label>
      <span className="k-select-wrap k-select-wrap--sm"><select id=${p.id || 'app-persona'} className="k-select" value=${who}
          onChange=${function (ev) { setPersona(ev.target.value); }}>
        ${MC.catalog.PERSONAS.map(function (x) { return html`<option key=${x.id} value=${x.id}>${x.name + ', ' + x.role}</option>`; })}
      </select></span>
      ${cur && cur.perms.indexOf('approve') < 0 ? html`<span className="app-persona-note">Read only: can't approve or schedule.</span>` : null}
      <span className="app-persona-note app-persona-demo">${cur ? roleLine(cur) : ''}</span>
    </div>`;
  }
  function canDo(perm) { return MC.catalog.can(MC.uiStore.getState().persona || 'admin', perm); }
  function DecisionNote(p) {
    var notes = useUi(function (s) { return s.decisionNotes; }) || {};
    var who = useUi(selPersona);
    if (!MC.catalog.can(who, 'approve')) return html`<p className="app-decide-ro">Your role can read this but not approve or dismiss it.</p>`;
    return html`<div className="app-decide">
      <label className="k-sr" htmlFor=${'note-' + p.id}>Note on your decision (optional)</label>
      <input id=${'note-' + p.id} className="k-input app-decide-input" type="text" maxLength="240" placeholder="Add a note for the record (optional)"
        value=${notes[p.id] || ''} onChange=${function (ev) { var v = ev.target.value, n = Object.assign({}, MC.uiStore.getState().decisionNotes); n[p.id] = v; setUi({ decisionNotes: n }); }} />
      ${p.risk === 'high' ? html`<p className="app-decide-hint">${(p.signoffs && p.signoffs.length)
        ? 'Signed off by ' + p.signoffs.map(function (x) { return MC.catalog.personaName(x.by); }).join(', ') + '. Needs a second approver.'
        : 'High risk: needs two different approvers.'}</p>` : null}
    </div>`;
  }
  function DecisionMeta(p) {
    var now = useSel(function (w) { return w.meta.tick; });
    var x = p.p;
    var T = MC.time;
    var when = (x.decidedTick !== undefined && T && T.relative) ? T.relative(x.decidedTick, now) : '';
    var line = null;
    if (x.status === 'applied') line = 'Approved by ' + (x.decidedBy ? MC.catalog.personaName(x.decidedBy) : 'a colleague');
    else if (x.status === 'rejected') line = 'Dismissed by ' + (x.decidedBy ? MC.catalog.personaName(x.decidedBy) : 'a colleague');
    else if (x.status === 'expired') line = 'Expired unreviewed after 48 hours';
    if (!line) return null;
    var why = x.decisionNote || (x.status === 'rejected' && x.dismissReason ? ({ 'not-now': 'Not now', wrong: 'Not a good idea', other: 'Other' })[x.dismissReason] : null);
    return html`<p className="app-decided">${line}${when ? ' ' + DOT + ' ' + when : ''}${why ? html`<span className="app-decided-why">${' ' + DOT + ' ' + why}</span>` : null}</p>`;
  }
  MC.ui = MC.ui || {};
  MC.ui.PersonaSwitch = PersonaSwitch; MC.ui.DecisionNote = DecisionNote; MC.ui.DecisionMeta = DecisionMeta;

  function ThemeControl(p) {
    var theme = useUi(selTheme) || 'system';
    var Seg = ui('Segmented');
    if (!Seg) return null;
    var opts = THEMES.map(function (o) { return Object.assign({}, o, { iconOnly: !p.block, title: o.label }); });
    return html`<${Seg} id=${p.id || 'app-theme'} label="Theme" size="sm" block=${!!p.block} options=${opts} value=${theme}
      onChange=${function (v) { setUi({ theme: v }); }} />`;
  }

  /* ---------------- router: #missions, #missions/<id>, #team and the artifact routes ----------------
     The store owns the route state and the plain hashes. This layer adds the mission hashes without touching it:
     programmatic navigation sets state and uses pushState (no hashchange round trip), and back/forward or a typed
     hash is reconciled by applyHash(). #home (or no hash) is Home; #approvals is the Approvals page. */
  var storeGo = MC.nav.go;
  if (MC.nav.ROUTES) ['missions', 'plan', 'approvals', 'settings', 'data'].forEach(function (r) { if (MC.nav.ROUTES.indexOf(r) < 0) MC.nav.ROUTES.push(r); });
  // P8-A (NAV-2): the address says what the screen says. #goals, #approvals, #campaigns, #audiences, #data, #content, #results, #agents.
  // The old words (#missions, #team, #analytics, #plan) still open the right page and are rewritten to the new ones.
  var HASH_WORD = { approvals: 'inbox', missions: 'goals', analytics: 'results', agents: 'agents', team: 'agents', plan: 'goals/budget' };
  function hashFor(route) { return HASH_WORD[route] || route; }
  function navTo(route, focusPatch, hash) {
    MC.uiStore.set(function (s) {
      var out = { route: route };
      if (focusPatch && typeof focusPatch === 'object') {
        var f = Object.assign({}, s.focus);
        f[route] = Object.assign({}, s.focus[route], focusPatch);
        out.focus = f;
      }
      return out;
    });
    try { if (window.location.hash !== '#' + hash) window.history.pushState(null, '', '#' + hash); } catch (e) { /* no history */ }
  }
  /* QA G F16: the Help drawer is not part of a page's history entry. Before going anywhere, take ?help= out of the entry being left, so Back never brings it back. */
  function leaveHelp() {
    try {
      var hh = String(window.location.hash || ''), i = hh.indexOf('?');
      if (i < 0 || !/(^|[?&])help=/.test(hh.slice(i))) return;
      var keep = hh.slice(i + 1).split('&').filter(function (kv) { return kv && !/^(help|term)=/.test(kv); }).join('&');
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search + hh.slice(0, i) + (keep ? '?' + keep : ''));
    } catch (e) { /* no history */ }
  }
  MC.nav.go = function (route, focus) {
    leaveHelp();
    if (route === 'home') { setUi({ missionFocus: null }); navTo('home', null, 'home'); return; }
    if (route === 'approvals' || route === 'inbox') { setUi({ missionFocus: null, drawer: null }); navTo('approvals', null, 'inbox'); return; }
    if (route === 'plan') { MC.nav.go('missions', 'budget'); return; }   // P8-A: Plan is Goals, "Budget and scenarios"
    if (route === 'missions') {
      var id = typeof focus === 'string' ? focus : (focus && typeof focus === 'object' && focus.id) || null;
      if (id === 'budget') { setUi({ missionFocus: null, goalsView: 'budget' }); navTo('missions', null, 'goals/budget'); return; }
      setUi({ missionFocus: id, goalsView: null });
      navTo('missions', null, id ? 'goals/' + encodeURIComponent(id) : 'goals');
      return;
    }
    if (route === 'analytics' || route === 'results') { navTo('analytics', Object.assign({ shareSpec: null, dashId: null }, focus && typeof focus === 'object' ? focus : {}), 'results' + (focus && focus.tab && focus.tab !== 'overview' ? '/' + focus.tab : '')); return; }
    if (route === 'data') {   // P8-A: the Data area (P8D). #data or #data/<tab>
      var dtab = typeof focus === 'string' ? focus : (focus && typeof focus === 'object' && focus.tab) || null;
      setUi({ missionFocus: null, drawer: null });
      navTo('data', { tab: dtab, section: focus && typeof focus === 'object' ? focus.section || null : null }, 'data' + (dtab ? '/' + encodeURIComponent(dtab) : ''));
      return;
    }
    if (route === 'settings') {
      var sec = typeof focus === 'string' ? focus : (focus && typeof focus === 'object' && focus.section) || null;
      setUi({ missionFocus: null, drawer: null, settingsSection: sec });
      navTo('settings', null, sec ? 'settings/' + encodeURIComponent(sec) : 'settings');
      return;
    }
    if (route === 'team' || route === 'agents') { navTo('agents', focus, 'agents'); return; }
    if (route === 'audiences') {   // the customer page: #audiences/profile/<idx> (js/views/profile.js); any other way in clears it
      var pi = focus && typeof focus === 'object' && typeof focus.profileIdx === 'number' ? focus.profileIdx : null;
      var f2 = Object.assign({}, focus || {}); if (!('profileIdx' in f2)) f2.profileIdx = null;
      navTo('audiences', f2, pi !== null ? 'audiences/profile/' + pi : 'audiences');
      return;
    }
    if (route === 'content' && focus && focus.home) {   // P8: the rail's Content starts at the Library: replace (not merge) the focus
      MC.uiStore.set(function (s) { var f = Object.assign({}, s.focus); f.content = { home: (s.focus.content && s.focus.content.home || 0) + 1 }; return { route: 'content', focus: f }; });
      try { if (window.location.hash !== '#content') window.location.hash = '#content'; } catch (e) { /* no location */ }
      return;
    }
    if (route === 'content') {   // QA G F8: no hashchange round trip, so a tab or Library filter set by a link is not wiped by the reconcile below; the address is written from the focus
      navTo('content', focus && typeof focus === 'object' ? focus : null, 'content');
      return;
    }
    storeGo(route, focus);
  };
  function applyHash() {
    var h = '';
    try { h = String(window.location.hash || '').replace(/^#/, ''); } catch (e) { h = ''; }
    h = h.split('?')[0];   // Phase 7 N1: the part after ? is the page's deep-link query, restored by MC.commands.restore below
    var parts = h.split('/'), r = parts[0];
    if (!r || r === 'home') { MC.uiStore.set({ route: 'home', missionFocus: null }); return; }
    if (r === 'approvals') { MC.uiStore.set({ route: 'approvals', missionFocus: null }); try { window.history.replaceState(null, '', '#inbox'); } catch (e) { /* no history */ } return; }   /* #approvals is an alias; #inbox is the address */
    if (r === 'inbox') { MC.uiStore.set({ route: 'approvals', missionFocus: null }); return; }   /* lane Q: #inbox is the agent inbox, the first tab of Approvals */
    if (r === 'plan') { MC.uiStore.set({ route: 'missions', missionFocus: null, goalsView: 'budget' }); try { window.history.replaceState(null, '', '#goals/budget'); } catch (e) { /* no history */ } return; }
    if (r === 'data') {   // P8-A
      var dt = null; try { dt = parts[1] ? decodeURIComponent(parts[1]) : null; } catch (e) { dt = null; }
      MC.uiStore.set(function (st) { var f = Object.assign({}, st.focus); f.data = Object.assign({}, f.data, { tab: dt }); return { route: 'data', missionFocus: null, focus: f }; });
      return;
    }
    if ((r === 'analytics' || r === 'results') && !parts[1]) {   // P8-A: #results (the old #analytics is rewritten)
      MC.uiStore.set(function (st) { var f = Object.assign({}, st.focus); f.analytics = Object.assign({}, f.analytics, { tab: 'overview', shareSpec: null, dashId: null }); return { route: 'analytics', missionFocus: null, focus: f }; });
      if (r === 'analytics') { try { window.history.replaceState(null, '', '#results'); } catch (e) { /* no history */ } }
      return;
    }
    if ((r === 'analytics' || r === 'results') && parts[1]) {   // Phase 6 M2: #results/<tab>[/<report or dashboard>] opens that Results tab (a shared report link restores its filters)
      var atab = ['reports', 'dashboards', 'experiments', 'explore', 'funnels', 'cohorts', 'alerts'].indexOf(parts[1]) >= 0 ? parts[1] : 'overview', apatch = { tab: atab, shareSpec: null, dashId: null };
      if (r === 'analytics') { try { window.history.replaceState(null, '', '#results/' + parts.slice(1).join('/')); } catch (e) { /* no history */ } }
      if (atab === 'reports' && parts[2] && MC.reports) apatch.shareSpec = MC.reports.parseShare(parts[2]);
      if (atab === 'dashboards' && parts[2]) { try { apatch.dashId = decodeURIComponent(parts[2]); } catch (e) { apatch.dashId = null; } }
      MC.uiStore.set(function (st) { var f = Object.assign({}, st.focus); f.analytics = Object.assign({}, f.analytics, apatch); return { route: 'analytics', missionFocus: null, focus: f }; });
      return;
    }
    if (r === 'audiences') {   // #audiences/profile/<idx> opens the customer page
      var pidx = parts[1] === 'profile' && /^\d+$/.test(parts[2] || '') ? parseInt(parts[2], 10) : null;
      MC.uiStore.set(function (st) {
        var f = Object.assign({}, st.focus), a = Object.assign({}, f.audiences, { profileIdx: pidx });
        if (pidx !== null) a.tab = 'profiles';
        f.audiences = a;
        return { route: 'audiences', missionFocus: null, focus: f };
      });
      return;
    }
    if (r === 'settings') {
      var sec = null;
      try { sec = parts[1] ? decodeURIComponent(parts[1]) : null; } catch (e) { sec = null; }
      MC.uiStore.set({ route: 'settings', missionFocus: null, settingsSection: sec });
      return;
    }
    if (r === 'missions' || r === 'goals') {   // P8-A: #goals, #goals/budget, #goals/<id>; the old #missions is rewritten
      var id = null;
      try { id = parts[1] ? decodeURIComponent(parts[1]) : null; } catch (e) { id = null; }
      var budget = id === 'budget';
      MC.uiStore.set({ route: 'missions', missionFocus: budget ? null : id, goalsView: budget ? 'budget' : null });
      try { if (r === 'missions') window.history.replaceState(null, '', '#goals' + (id ? '/' + encodeURIComponent(id) : '')); } catch (e) { /* ignore */ }
    } else if (r === 'team' || r === 'agents') {
      MC.uiStore.set({ route: 'agents', missionFocus: null });
      try { if (r === 'team') window.history.replaceState(null, '', '#agents'); } catch (e) { /* ignore */ }
    }
  }
  var applyPath = applyHash;
  /* QA G F8/F16: Back, Forward or a typed address is the whole truth about the page. Content's tab, Library filters and any message left in its focus that the address does
     not name are cleared (the query below then sets what it names); and Help closes unless the address says it is open, so it never rides along across history steps. */
  var CONTENT_ADDR = ['tab', 'type', 'view', 'layout', 'status', 'owner', 'show', 'q', 'messageId', 'variantId', 'blockId'];
  applyHash = function () {
    applyPath();
    try {
      var hs = MC.commands && MC.commands.splitHash ? MC.commands.splitHash(window.location.hash) : null;
      if (hs && hs.route === 'content' && MC.commands.parseQuery) {
        var raw = MC.commands.parseQuery(hs.query), clear = {};
        CONTENT_ADDR.forEach(function (k) { var cur = (MC.uiStore.getState().focus.content || {})[k]; if (!(k in raw) && cur !== null && cur !== undefined) clear[k] = null; });
        if (Object.keys(clear).length) MC.uiStore.setFocus('content', clear);
      }
      if (MC.uiStore.getState().drawer === 'help' && !/[?&]help=/.test(window.location.hash || '')) MC.uiStore.set({ drawer: null });
    } catch (e) { report(e); }
    try { if (MC.commands && MC.commands.restore) MC.commands.restore(window.location.hash); } catch (e) { report(e); }
  };
  applyHash();
  window.addEventListener('hashchange', applyHash);   // registered after the store's own handler, so it has the last word
  /* QA G F8: Back to an entry the address writer rewrote (replaceState) fires popstate but no hashchange, so the route is reconciled here too */
  window.addEventListener('popstate', function () { var s0 = MC.commands && MC.commands.splitHash ? MC.commands.splitHash(window.location.hash) : null; if (s0 && s0.route && s0.route !== MC.uiStore.getState().route && s0.route !== 'studio') { try { MC.uiStore.set({ route: s0.route }); } catch (e) { report(e); } } applyHash(); });
  /* QA G F16: a goal stays "focused" only while you are on Goals; leaving it never leaves a goal id behind in the state or the address */
  (function () {
    var prev = MC.uiStore.getState().route;
    MC.uiStore.subscribe(function () { var u = MC.uiStore.getState(); if (u.route !== prev) { var from = prev; prev = u.route; if (from === 'missions' && u.route !== 'missions' && u.missionFocus) MC.uiStore.set({ missionFocus: null }); } });
  })();

  /* ---------------- Connect Claude (phone menu sheet) ---------------- */
  function ConnectButton() {
    useLazyVersion();
    var C = MC.connect && MC.connect.TopButton;
    if (C) return html`<${C} />`;
    return html`<button type="button" id="app-connect-btn" className="cx-top" aria-label="Connect Claude"
        onClick=${function () { setUi({ drawer: 'connect' }); loadLazy('connect'); }}><span className="cx-top-label">Connect Claude</span></button>`;
  }


  /* ---------------- side rail (docs/PRODUCT.md §2): icons only; the name shows on hover and keyboard focus ---------------- */
  if (!MC.icons.data) MC.icons.data = 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6';
  // P8-A (PRODUCT.md section 2): Plan left the rail (it is Goals, "Budget and scenarios"); Data joined it.
  var NAV = [
    { route: 'home', label: 'Home', icon: 'home' },
    { route: 'missions', label: 'Goals', icon: 'goals' },
    { route: 'approvals', label: 'Inbox', icon: 'inbox', count: true },
    { route: 'campaigns', label: 'Campaigns', icon: 'campaigns' },
    { route: 'audiences', label: 'Audiences', icon: 'audiences' },
    { route: 'data', label: 'Data', icon: 'data' },
    { route: 'content', label: 'Content', icon: 'content' },
    { route: 'analytics', label: 'Results', icon: 'analytics' },
    { route: 'agents', label: 'Agents', icon: 'agents' }
  ];

  /* ---------------- "+ New": one type picker (Goal is the default) ----------------
     Each type opens its own creator. Lanes that own a creator register it as MC.newTypes.<type> = function () {...};
     until then the item opens the existing screen for that type. A type nobody can make yet is shown, disabled, and says so. */
  MC.newTypes = MC.newTypes || {};
  function clickSoon(sel, tries) {   // open the screen's own "New ..." button once it has drawn
    var n = 0, t = window.setInterval(function () {
      var b = document.querySelector(sel);
      if (b) { window.clearInterval(t); b.click(); } else if (++n > (tries || 30)) window.clearInterval(t);
    }, 100);
  }
  /* P9-A (N-2): the picker is the one shared component in js/ui/create.js (MC.create, MC.ui.CreatePicker); the rail and the phone sheet render it. */
  function NewList(p) { var P = ui('CreatePicker'); return P ? html`<${P} idp=${p.idp} onDone=${p.onDone} />` : null; }
  var SETTINGS_ITEM = { route: 'settings', label: 'Settings', icon: 'settings' };
  var DETAILS = [{ value: 'simple', label: 'Simple' }, { value: 'detailed', label: 'Detailed' }];
  function selDetailLevel(s) { return s.detail || 'simple'; }

  function RailTip(p) { return html`<span className="rail-tip" aria-hidden="true">${p.children}</span>`; }

  function RailLink(p) {
    var route = useUi(selRoute);
    var n = useSel(selAskCount) || 0;
    var on = route === p.item.route || (p.item.route === 'home' && route === 'home');
    var count = p.item.count ? n : 0;
    var label = p.item.label + (count ? ', ' + count + ' waiting' : '');
    return html`<a href=${'#' + hashFor(p.item.route)} id=${'rail-' + p.item.route}
        className=${cx('rail-item', on && 'is-on')} aria-label=${label} aria-current=${on ? 'page' : null}
        onClick=${function (e) { e.preventDefault(); go(p.item.route, p.item.route === 'content' ? { home: 1 } : undefined); /* P8: the rail returns Content to its Library, not the last site or form opened */ }}>
      <${Icon} name=${p.item.icon} size=${20} />
      ${count ? html`<span className="rail-badge num" aria-hidden="true">${count > 99 ? '99+' : count}</span>` : null}
      <${RailTip}>${p.item.label}${count ? ' (' + count + ')' : ''}<//>
    </a>`;
  }

  function RailButton(p) {
    return html`<button type="button" ref=${p.btnRef} id=${p.id} className=${cx('rail-item', p.on && 'is-on', p.className)} aria-label=${p.label}
        aria-haspopup=${p.popup ? 'dialog' : null} aria-expanded=${p.popup ? (p.on ? 'true' : 'false') : null} onClick=${p.onClick}>
      <${Icon} name=${p.icon} size=${20} />${p.dot ? html`<span className=${cx('rail-dot', p.dot)} aria-hidden="true"></span>` : null}
      <${RailTip}>${p.tip || p.label}<//>
    </button>`;
  }

  function DetailControl(p) {
    var level = useUi(selDetailLevel);
    var Seg = ui('Segmented');
    if (!Seg) return null;
    return html`<${Seg} id=${p.id || 'app-detail'} label="Detail level" size="sm" block=${!!p.block} options=${DETAILS} value=${level}
      onChange=${function (v) { setUi({ detail: v }); }} />`;
  }
  MC.ui.ThemeControl = ThemeControl; MC.ui.DetailControl = DetailControl;   // used by the Settings page (js/views/settings.js)

  /* ---------------- Stop everything: the banner on every page (Phase 1) ---------------- */
  function FreezeBanner() {
    var GR = MC.guardrails, SC = ui('StopControl'), Details = ui('Details');
    var s = MC.hooks.useShallow(function (w) { var x = GR.freezeSummary(w); return { on: x.on, since: x.since, reason: x.reason, sends: x.sends, steps: x.steps, proposals: x.proposals }; });
    if (!s || !s.on) return null;
    var w = MC.store.getState();
    var live = (w.campaigns.order || []).filter(function (id) { return w.campaigns.byId[id] && w.campaigns.byId[id].status === 'live'; }).map(function (id) { return w.campaigns.byId[id].name; });
    var held = GR.heldProposals(w).map(function (id) { return w.proposals.byId[id].title; });
    var who = s.since !== null ? MC.ui.freezeStamp(s.since) : '';
    return html`<section className="app-freeze" id="freeze-banner" role="status" aria-label="Everything is stopped">
      <div className="app-freeze-row">
        <p className="app-freeze-text"><strong>Everything is stopped</strong> since ${who}. ${MC.ui.heldLine(s)}.${s.reason ? ' Reason: ' + s.reason + '.' : ''}</p>
        ${SC ? html`<${SC} variant="resume" id="freeze-resume" />` : null}
      </div>
      ${Details ? html`<${Details} summary="What is held">
        <ul className="app-freeze-list">
          ${live.map(function (n, i) { return html`<li key=${'c' + i}>Sends for ${n} are not going out</li>`; })}
          ${held.map(function (n, i) { return html`<li key=${'p' + i}>Agent change waiting: ${n}</li>`; })}
          ${s.steps - s.proposals > 0 ? html`<li>${s.steps - s.proposals === 1 ? '1 goal step is' : (s.steps - s.proposals) + ' goal steps are'} paused where they are</li>` : null}
        </ul>
        <p className="app-menu-note">Resume lets sends and goal steps carry on from then. Nothing missed is replayed. Held changes go back to the inbox for you to decide.</p>
      <//>` : null}
    </section>`;
  }

  function HelpContent(p) {
    function open(tab) { p.onDone(); setUi({ drawer: 'help', helpTab: tab, helpTerm: null }); }
    return html`<div className="app-menu app-help">
      <h2 className="app-menu-heading">Help</h2>
      <button type="button" className="app-menu-item" id=${(p.idp || 'app') + '-help-screen'} onClick=${function () { open('screen'); }}><span>Help for this screen</span></button>
      <button type="button" className="app-menu-item" onClick=${function () { open('shortcuts'); }}><span>Keyboard shortcuts</span></button>
      <button type="button" className="app-menu-item" onClick=${function () { open('glossary'); }}><span>Glossary</span></button>
      <button type="button" className="app-menu-item" onClick=${function () { open('walk'); }}><span>Walkthroughs by role</span></button>
      <button type="button" className="app-menu-item" id=${(p.idp || 'app') + '-take-tour'} onClick=${function () { p.onDone(); startTour(); }}><span>Product tour</span></button>
      <button type="button" className="app-menu-item" onClick=${function () { open('start'); }}><span>Getting started checklist</span></button>
      <p className="app-menu-note"><kbd className="app-kbd">?</kbd> opens Help anywhere. <kbd className="app-kbd">Ctrl K</kbd> or <kbd className="app-kbd">/</kbd> opens the command palette.</p>
    </div>`;
  }

  function RailPop(p) {
    var anchor = useRef(null);
    var st = useState(false), open = st[0], setOpen = st[1];
    var Pop = ui('Popover');
    function close() { setOpen(false); }
    return html`<div className="rail-pop">
      <${RailButton} btnRef=${anchor} id=${p.id} icon=${p.icon} label=${p.label} className=${p.className} popup=${true} on=${open} onClick=${function () { setOpen(!open); }} />
      ${Pop ? html`<${Pop} anchorRef=${anchor} open=${open} onClose=${close} label=${p.label} placement="right-end" width=${p.width || 320} id=${p.id + '-menu'}>
        ${p.render(close)}
      <//>` : null}
    </div>`;
  }

  function ClaudeRailButton() {
    var a = MC.ai;
    var st = useState(function () { return a && a.getState ? a.getState() : null; }), g = st[0] || {};
    useEffect(function () {
      if (!a || typeof a.subscribe !== 'function') return undefined;
      var un = a.subscribe(function (x) { st[1](x || (a.getState && a.getState()) || null); });
      return function () { if (typeof un === 'function') un(); };
    }, []);
    var on = g.state === 'on' || g.state === 'expiring', wait = g.state === 'connecting' || g.state === 'expired' || g.state === 'expiring';
    return html`<${RailButton} id="app-connect-btn" icon="plug" label=${on ? 'Claude, connected. Open connection settings' : 'Connect Claude'}
      tip=${on ? 'Claude connected' : 'Connect Claude'} dot=${wait ? 'is-wait' : (on ? 'is-on' : null)}
      onClick=${function () { setUi({ drawer: 'connect' }); loadLazy('connect'); }} />`;
  }

  function Rail() {
    return html`<nav className="rail" aria-label="Main">
      <a className="rail-mark" href="#home" aria-label="Marketing Cloud, Home" onClick=${function (e) { e.preventDefault(); go('home'); }}>
        <svg viewBox="0 0 64 64" width="26" height="26" fill="none" aria-hidden="true">
          <g stroke="currentColor" strokeWidth="5" strokeLinecap="round">
            <path d="M6 12c22 0 26 20 42 20" /><path d="M6 25c18 0 24 7 42 7" /><path d="M6 39c18 0 24-7 42-7" /><path d="M6 52c22 0 26-20 42-20" />
          </g>
          <circle className="app-mark-node" cx="52" cy="32" r="7" />
        </svg>
        <${RailTip}>Marketing Cloud<//>
      </a>
      <${RailPop} id="app-new" icon="plus" label="New" className="rail-new" width=${300} render=${function (close) { return html`<${NewList} onDone=${close} />`; }} />
      <div className="rail-group">${NAV.map(function (it) { return html`<${RailLink} key=${it.route} item=${it} />`; })}</div>
      <div className="rail-group rail-foot">
        <${RailButton} id="app-search-btn" icon="search" label="Search" tip="Search ( / )" onClick=${openSearch} />
        <${RailPop} id="app-help" icon="help" label="Help" width=${300} render=${function (close) { return html`<${HelpContent} onDone=${close} />`; }} />
        <${ClaudeRailButton} />
        <${RailLink} item=${SETTINGS_ITEM} />
      </div>
    </nav>`;
  }

  var BOTTOM = ['home', 'missions', 'approvals', 'analytics'];
  function BottomBar() {
    var route = useUi(selRoute), drawer = useUi(selDrawer);
    var n = useSel(selAskCount) || 0;
    return html`<nav className="bbar" aria-label="Main">
      ${NAV.filter(function (it) { return BOTTOM.indexOf(it.route) >= 0; }).map(function (it) {
        var on = route === it.route && drawer !== 'menu';
        var count = it.count ? n : 0;
        return html`<a key=${it.route} href=${'#' + hashFor(it.route)} id=${'bbar-' + it.route} className=${cx('bbar-item', on && 'is-on')} aria-current=${on ? 'page' : null}
            aria-label=${it.label + (count ? ', ' + count + ' waiting' : '')} onClick=${function (e) { e.preventDefault(); go(it.route); }}>
          <${Icon} name=${it.icon} size=${20} />${count ? html`<span className="rail-badge num" aria-hidden="true">${count > 99 ? '99+' : count}</span>` : null}
          <span className="bbar-label" aria-hidden="true">${it.label}</span></a>`;
      })}
      <button type="button" id="app-menu-btn" className=${cx('bbar-item', drawer === 'menu' && 'is-on')} aria-label="More" onClick=${function () { setUi({ drawer: 'menu' }); }}>
        <${Icon} name="menu" size=${20} /><span className="bbar-label" aria-hidden="true">More</span></button>
    </nav>`;
  }

  function queueLine() {
    try { var w = MC.store.getState(); return MC.goalUi && MC.goalUi.queueWords ? MC.goalUi.queueWords(MC.metrics.asks(w)) : ''; } catch (e) { return ''; }
  }
  function ApprovalsPage() {
    var n = useSel(selAskCount) || 0, sg = useSel(selSuggestCount) || 0;
    // P8-A: the one Approvals page. The rail badge is the decisions; suggestions are counted apart and labelled.
    var lede = n ? plural1(n, 'decision needs', 'decisions need') + ' you' + (sg ? '; ' + plural1(sg, 'suggestion', 'suggestions') + ' can wait.' : '.')
      : (sg ? 'Nothing is blocked. ' + plural1(sg, 'suggestion', 'suggestions') + ' to take or leave.' : 'Nothing is waiting for you.');
    return html`<section className="app-page app-approvals-page">
      ${ui('PageHeader') ? html`<${ui('PageHeader')} title="Inbox" lede=${lede} actions=${ui('LeadAgent') ? html`<${ui('LeadAgent')} route="approvals" label="your Inbox" />` : null} />` : html`<header className="app-page-head"><h1 id="page-title" tabIndex="-1" className="app-page-title">Inbox</h1><p className="app-page-lede">${lede}</p></header>`}
      ${MC.views && MC.views.ApprovalsDesk ? html`<${MC.views.ApprovalsDesk}><${AsksPanel} /><//>` : html`<${AsksPanel} />`}
    </section>`;
  }

  /* ---------------- approvals drawer ---------------- */
  var RISKS = [{ value: 'low', label: 'Low risk' }, { value: 'medium', label: 'Medium risk' }, { value: 'high', label: 'High risk' }];
  var HISTORY_STATUSES = { applied: 1, rejected: 1, expired: 1, superseded: 1, undone: 1, stale: 1 };
  var HISTORY_FILTERS = [{ value: '', label: 'All decisions' }, { value: 'applied', label: 'Approved' }, { value: 'rejected', label: 'Dismissed' },
    { value: 'expired', label: 'Expired unreviewed' }, { value: 'undone', label: 'Undone' }];
  var EMPTY_TEXT = {
    needs: { title: 'Nothing needs you right now.', body: 'Agents on Suggest will queue changes here.' },
    applied: { title: 'No agent changes yet.', body: 'Agents on Autopilot apply changes that pass every guardrail. They show up here so you can review or undo them.' },
    history: { title: 'No decisions yet.', body: 'Proposals you approve or dismiss, and ones that expire or stop applying, are kept here.' }
  };

  function proposalLists(props) {
    var out = { needs: [], applied: [], history: [] };
    if (!props || !props.byId) return out;
    (props.open || []).forEach(function (id) { var x = props.byId[id]; if (x && x.status === 'pending' && !x.supersededBy) out.needs.push(x); });
    (props.order || []).forEach(function (id) {
      var x = props.byId[id];
      if (!x) return;
      if (x.status === 'auto') out.applied.push(x);
      else if (HISTORY_STATUSES[x.status]) out.history.push(x);
    });
    return out;
  }

  function ProposalFallback(p) {
    var x = p.p;
    return html`<article className="app-prop-fallback">
      <p className="app-prop-agent">${agentName(x.agentId)} ${DOT} ${x.risk ? x.risk + ' risk' : ''}</p>
      <h3>${x.title}</h3>
      ${x.rationale ? html`<p>${x.rationale}</p>` : null}
    </article>`;
  }

  /* ---------------- P9-A (N-1): one-line suggestion rows that expand; the card body appears once ---------------- */
  function agentGroups(list) {
    var by = {}, order = [];
    list.forEach(function (x) { var k = agentName(x.agentId); if (!by[k]) { by[k] = { id: x.agentId, items: [] }; order.push(k); } by[k].items.push(x); });   /* one group per role name (two skills of one role are one group) */
    return order.map(function (id) { return by[id]; });
  }
  function impactWords(pr) {
    var im = pr && pr.impact, IB = MC.ui && MC.ui.impactText;
    if (!im || !fin(im.delta)) return '';
    return IB ? IB(im).replace(/ over [\d.]+ days?$/, '') : '';
  }
  function SuggestionRow(p) {
    var x = p.p, Btn = ui('Button'), PC = ui('ProposalCard'), Details = ui('Details'), bsel = p.bsel;
    var os = useState(false), open = os[0], setOpen = os[1];
    var es = useState(null), err = es[0], setErr = es[1];
    var now = useSel(function (w) { return w.meta.tick; });
    var bodyId = 'ap-body-' + String(x.id).replace(/[^a-zA-Z0-9_-]/g, '-');
    function approve() {
      var r = MC.decisions.approve(x.id);
      if (!r || !r.ok) { setErr((r && r.error) || "Couldn't approve this change."); return; }
    }
    var impact = impactWords(x), when = MC.fmt && MC.fmt.rel && fin(x.tick) ? MC.fmt.rel(x.tick, now) : '';
    var tgt = x.target || {}, wNow = MC.store.getState(), thumb = null, AM = ui('AgentMark');
    if (tgt.kind === 'campaign' && ui('CampaignThumb') && ui('leadVariant')(wNow, tgt.id)) thumb = html`<${ui('CampaignThumb')} id=${tgt.id} world=${wNow} />`;
    else if (tgt.kind === 'segment' && ui('audienceReach') && wNow.segments && wNow.segments.byId[tgt.id]) {
      var rc = ui('audienceReach')(wNow, tgt.id);
      if (rc) thumb = html`<span className="ap-aud" aria-hidden="true"><b className="num">${rc.total.toLocaleString('en-US')}</b><${ui('DotSwarm')} total=${rc.total} reach=${rc.reach} max=${20} /></span>`;
    }
    return html`<article className=${cx('ap-row', open && 'is-open')} data-risk=${x.risk} aria-label=${x.title}>
      <div className="ap-line">
        ${p.canApprove && bsel && x.risk !== 'high' && ui('BulkPick') ? html`<${ui('BulkPick')} checked=${bsel.has(x.id)} label=${'Select: ' + x.title} onChange=${function (on) { bsel.toggle(x.id, on); }} />` : null}
        ${AM ? html`<${AM} id=${x.agentId} size=${11} badge=${true} />` : null}
        ${thumb}
        <button type="button" className="ap-main" aria-expanded=${open ? 'true' : 'false'} aria-controls=${bodyId} onClick=${function () { setOpen(!open); }}>
          <span className="ap-title">${x.title}</span>
          <span className="ap-meta"><span className=${'ap-risk is-' + x.risk}>${(x.risk || 'low') + ' risk'}</span>${when ? html`<span>${when}</span>` : null}</span>
          <span className="ap-det">Details</span>
        </button>
        ${p.canApprove && Btn ? html`<${Btn} kind=${x.risk === 'low' ? 'primary' : 'secondary'} size="sm" className="ap-approve" aria-label=${'Approve' + (impact ? ', ' + impact : '') + ': ' + x.title} onClick=${approve}><span>Approve</span>${impact ? html`<span className="ap-imp">${impact}</span>` : null}<//>` : null}
      </div>
      ${err ? html`<p className="app-msg app-msg--crit" role="alert">${err}</p>` : null}
      ${open ? html`<div className="ap-body" id=${bodyId}>
        ${PC ? html`<${PC} id=${x.id} showTarget=${true} flat=${true} />` : html`<${ProposalFallback} p=${x} />`}
        <${DecisionNote} id=${x.id} risk=${x.risk} signoffs=${x.signoffs} />
        ${Details && MC.ui.DecisionFacts ? html`<${Details} summary="Who did what, cost and undo"><${MC.ui.DecisionFacts} dkey=${'p:' + x.id} noBecause=${!!x.rationale} /><//>` : null}
      </div>` : null}
    </article>`;
  }

  function ApprovalsPanel(pp) {
    var props = useSel(selProposals);
    var hideIds = (pp && pp.hideIds) || null;
    var only = (pp && pp.only) || 'needs', sfx = only === 'past' ? '-past' : '';   /* unique ids: the list is on the page twice (suggestions, past) */   /* P9-A (N-1): 'needs' = suggestion rows grouped by agent; 'past' = Applied by agents and History */
    var tabSt = useState(only === 'past' ? 'applied' : 'needs'), tab = tabSt[0], setTab = tabSt[1];
    var agSt = useState(''), agentF = agSt[0], setAgentF = agSt[1];
    var rkSt = useState(''), riskF = rkSt[0], setRiskF = rkSt[1];
    var hsSt = useState(''), histF = hsSt[0], setHistF = hsSt[1];
    var who = useUi(selPersona);
    var canApprove = MC.catalog.can(who, 'approve');
    var cfSt = useState(false), confirm = cfSt[0], setConfirm = cfSt[1];
    var msgSt = useState(null), msg = msgSt[0], setMsg = msgSt[1];
    var moreSt = useState(30), limit = moreSt[0], setLimit = moreSt[1];
    var holdSt = useState(false), hold = holdSt[0], setHold = holdSt[1];
    var bsel = MC.bulk && MC.bulk.useSelection ? MC.bulk.useSelection('approval') : null;   // Phase 7 N4: pick several, Approve selected, one undo (js/ui/bulk.js)
    var lists = useMemo(function () {
      var l = proposalLists(props);
      if (hideIds) l.needs = l.needs.filter(function (x) { return !hideIds[x.id]; });
      return l;
    }, [props, hideIds]);
    var Tabs = ui('Tabs'), PC = ui('ProposalCard'), Empty = ui('EmptyState'), IC = ui('InlineConfirm'), Btn = ui('Button'), NewPill = ui('NewItemsPill');

    var base = lists[tab] || [];
    var agentIds = [];
    base.forEach(function (x) { if (agentIds.indexOf(x.agentId) < 0) agentIds.push(x.agentId); });
    var filtered = base.filter(function (x) {
      return (!agentF || x.agentId === agentF) && (!riskF || x.risk === riskF) && (tab !== 'history' || !histF || x.status === histF);
    });
    var frozen = MC.hooks.useFrozen ? MC.hooks.useFrozen(filtered, { key: 'id', freeze: hold }) : { items: filtered, pending: 0, reveal: function () {} };
    var shown = frozen.items.slice(0, limit);
    // the same set, from the same rule, as the Inbox offers (MC.decisions.lowRisk): the ones held back are named, not approved
    var lowSet = tab === 'needs' && canApprove && MC.decisions && MC.decisions.lowRisk ? MC.decisions.lowRisk(MC.store.getState(), who) : { ids: [], held: [], drafts: false };
    var lowIds = lowSet.ids.filter(function (id) { return filtered.some(function (x) { return x.id === id; }); });
    var lowHeld = lowSet.held.filter(function (h) { return filtered.some(function (x) { return x.id === h.id; }); });

    function switchTab(t) { setHistF(''); setTab(t); setConfirm(false); setMsg(null); setLimit(30); setAgentF(''); setRiskF(''); }
    function approveLow() {
      var r = MC.decisions.approveLowRisk(lowIds.slice(), { noun: lowSet.drafts ? 'draft' : 'suggestion' });
      setConfirm(false);
      setMsg({ tone: r.ok ? 'good' : 'crit', text: r.text || "Couldn't approve these changes." });
    }

    function approveIds(ids, who2) {   /* P9-A (G-9): one decision for a whole group of low-risk, reversible changes; one Undo */
      var r = MC.decisions.approveLowRisk(ids.slice(), { noun: 'change' });
      setMsg({ tone: r.ok ? 'good' : 'crit', text: r.ok ? r.text.replace(/\.$/, '') + (who2 ? ' from ' + who2 : '') + '.' : (r.text || "Couldn't approve these changes.") });
    }
    var tabs = only === 'past' ? [
      { id: 'applied', label: 'Applied by agents', count: lists.applied.length },
      { id: 'history', label: 'History' }
    ] : null;
    var e = EMPTY_TEXT[tab];
    return html`<div className="app-approvals">
      ${Tabs && tabs ? html`<${Tabs} id="approvals-tabs" label="Past agent changes" tabs=${tabs} value=${tab} onChange=${switchTab} panelId="approvals-panel" />` : null}
      <div id="approvals-panel" role=${tabs ? 'tabpanel' : null} aria-labelledby=${tabs ? 'approvals-tabs-' + tab : null} className="app-approvals-panel">
        ${tab === 'history' && base.length ? html`<div className="app-filters" role="group" aria-label="Filter decisions">
          <label className="k-sr" htmlFor=${'approvals-status' + sfx}>Decision</label>
          <span className="k-select-wrap k-select-wrap--sm"><select id=${'approvals-status' + sfx} className="k-select" value=${histF}
              onChange=${function (ev) { setHistF(ev.target.value); }}>
            ${HISTORY_FILTERS.map(function (f) { return html`<option key=${f.value} value=${f.value}>${f.label}</option>`; })}
          </select></span>
        </div>` : null}
        ${base.length > 1 && tab !== 'history' ? html`<div className="app-filters" role="group" aria-label="Filter proposals">
          <label className="k-sr" htmlFor=${'approvals-agent' + sfx}>Agent</label>
          <span className="k-select-wrap k-select-wrap--sm"><select id=${'approvals-agent' + sfx} className="k-select" value=${agentF}
              onChange=${function (ev) { setAgentF(ev.target.value); }}>
            <option value="">All agents</option>
            ${agentIds.map(function (a) { return html`<option key=${a} value=${a}>${agentName(a)}</option>`; })}
          </select></span>
          <label className="k-sr" htmlFor=${'approvals-risk' + sfx}>Risk</label>
          <span className="k-select-wrap k-select-wrap--sm"><select id=${'approvals-risk' + sfx} className="k-select" value=${riskF}
              onChange=${function (ev) { setRiskF(ev.target.value); }}>
            <option value="">Any risk</option>
            ${RISKS.map(function (r) { return html`<option key=${r.value} value=${r.value}>${r.label}</option>`; })}
          </select></span>
        </div>` : null}
        ${tab === 'needs' && lowIds.length && Btn ? html`<div className="app-bulk">
          ${confirm && IC ? html`<${IC} id="approvals-bulk-confirm" message=${'Approve ' + lowIds.length + ' low-risk ' + (lowSet.drafts ? 'draft' : 'suggestion') + (lowIds.length === 1 ? '' : 's') + '? Each can be undone.' + (lowHeld.length ? ' ' + lowHeld.length + ' held back: ' + lowHeld.slice(0, 2).map(function (h) { return h.title + ' (' + String(h.why).replace(/[.]+$/, '') + ')'; }).join('; ') + '.' : '')}
              confirmLabel="Approve" cancelLabel="Cancel" onConfirm=${approveLow} onCancel=${function () { setConfirm(false); }} />`
            : html`<${Btn} id="approvals-bulk" kind="secondary" size="sm" icon="check" onClick=${function () { setConfirm(true); setMsg(null); }}>${'Approve all low-risk (' + lowIds.length + ')'}<//>`}
        </div>` : null}
        ${msg ? html`<p className=${'app-msg app-msg--' + msg.tone} role="status">${msg.text}</p>` : null}
        ${frozen.pending > 0 && NewPill ? html`<div className="app-newpill"><${NewPill} count=${frozen.pending} onClick=${frozen.reveal}
            label=${frozen.pending + (frozen.pending === 1 ? ' new proposal' : ' new proposals')} /></div>` : null}
        ${tab === 'needs' && canApprove && bsel && ui('BulkBar') ? html`<${ui('BulkBar')} kind="approval" ids=${bsel.ids} onClear=${bsel.clear} />` : null}
        ${shown.length && tab === 'needs' ? html`<div className="ap-groups" onMouseEnter=${function () { setHold(true); }} onMouseLeave=${function () { setHold(false); }}
            onFocus=${function () { setHold(true); }} onBlur=${function (ev) { if (!ev.currentTarget.contains(ev.relatedTarget)) setHold(false); }}>
          ${agentGroups(shown).map(function (g) {
            var low = canApprove ? g.items.filter(function (x) { return x.risk === 'low' && lowSet.ids.indexOf(x.id) >= 0; }) : [];
            return html`<section key=${g.id} className="ap-group" aria-label=${agentName(g.id) + ', ' + plural1(g.items.length, 'suggestion', 'suggestions')}>
              <h4 className="ap-group-h"><span>${agentName(g.id)}</span><span className="ap-group-n">${plural1(g.items.length, 'suggestion', 'suggestions')}</span>
                ${low.length > 1 && Btn ? html`<${Btn} kind="ghost" size="sm" className="ap-group-bulk" onClick=${function () { approveIds(low.map(function (x) { return x.id; }), agentName(g.id)); }}>${'Approve ' + low.length + ' low-risk'}<//>` : null}</h4>
              <ul className="app-prop-list">${g.items.map(function (x) {
                return html`<li key=${x.id}><${SuggestionRow} p=${x} canApprove=${canApprove} bsel=${bsel} /></li>`;
              })}</ul>
            </section>`;
          })}
        </div>` : (shown.length ? html`<ul className="app-prop-list">
          ${shown.map(function (x) {
            return html`<li key=${x.id}>
              ${PC ? html`<${PC} id=${x.id} showTarget=${true} />` : html`<${ProposalFallback} p=${x} />`}
              ${tab === 'history' ? html`<${DecisionMeta} p=${x} />` : null}</li>`;
          })}
        </ul>` : (Empty ? html`<${Empty} icon=${tab === 'needs' ? 'check-circle' : 'inbox'}
            title=${base.length ? 'No proposals match these filters.' : e.title} body=${base.length ? 'Clear a filter to see more.' : e.body} />` : null))}
        ${frozen.items.length > limit && Btn ? html`<div className="app-more-row"><${Btn} kind="ghost" size="sm" id="approvals-more"
            onClick=${function () { setLimit(limit + 30); }}>${'Show more (' + (frozen.items.length - limit) + ')'}<//></div>` : null}
      </div>
    </div>`;
  }

  /* ---------------- asks drawer: mission asks first (answer in place), then agent proposals ---------------- */
  function leadName(id) { return id === 'lead' ? 'Lead' : agentName(id); }
  function nfmt(v) { return typeof v === 'number' && isFinite(v) ? Math.round(v).toLocaleString('en-US') : String(v); }
  function AskCard(p) {
    var m = p.m, a = p.a;
    var ms = useState(null), msg = ms[0], setMsg = ms[1];
    var who = useUi(selPersona);
    var can = MC.catalog.can(who, 'approve');
    function answer(o) {
      var r = null;
      try { r = MC.missions && MC.missions.answerAndTell ? MC.missions.answerAndTell(m.id, a.id, o) : null; } catch (e) { report(e); }
      if (!r) setMsg("Couldn't send that answer.");
      else if (r.ok === false) setMsg(r.error || "Couldn't send that answer.");
    }
    var imp = a.impact || {};
    var AskDetails = ui('Details'), undoInfo = null, UndoNote = MC.ui && MC.ui.UndoNote;   // reversible or not, before the answer (MC.catalog.askReversibility)
    try { undoInfo = MC.catalog.askReversibility(MC.store.getState(), m, a); } catch (e) { undoInfo = null; }
    return html`<article className="app-ask" aria-label=${'Ask from ' + leadName(a.agentId)}>
      <p className="app-ask-from">${ui('AgentMark') ? html`<${ui('AgentMark')} id=${a.agentId} size=${11} badge=${true} />` : null}<span>${leadName(a.agentId)}<span className="app-ask-sep"> ${DOT} </span>${missionGoal(m)}</span></p>
      <h3 className="app-ask-q">${a.question}</h3>
      <div className="app-ask-opts" role="group" aria-label="Your answer">
        ${(a.options || []).map(function (o) {
          var def = o === a.default;
          return html`<button key=${o} type="button" className=${cx('app-ask-btn', def && 'is-default')} disabled=${!can} onClick=${function () { answer(o); }}><span>${o}${def ? html`<span className="k-sr"> (default)</span>` : null}</span>${def && (imp.lo || imp.hi) ? html`<span className="app-ask-impactb" title=${'Expected impact' + (imp.metric ? ' on ' + imp.metric : '')}>${'+' + nfmt(imp.lo) + ' to ' + nfmt(imp.hi)}<span className="k-sr">${imp.metric ? ' ' + imp.metric : ''}</span></span>` : null}</button>`;
        })}
      </div>
      ${can ? null : html`<p className="app-ask-note">Your role can read this but not answer it.</p>`}
      ${msg ? html`<p className="app-ask-note" role="alert">${msg}</p>` : null}
      ${/* P9-A (N-1): the decision and its buttons come first; the reasons and the audit trail sit behind one disclosure, once */ null}
      ${AskDetails ? html`<${AskDetails} summary="Why, what it affects and undo">
        ${a.why ? html`<p className="app-ask-why">${a.why}</p>` : null}
        ${UndoNote && undoInfo ? html`<${UndoNote} info=${undoInfo} />` : null}
        ${MC.ui.DecisionFacts ? html`<${MC.ui.DecisionFacts} dkey=${'a:' + m.id + ':' + a.id} noBecause=${!!a.why} />` : null}
      <//>` : html`${a.why ? html`<p className="app-ask-why">${a.why}</p>` : null}`}
      <button type="button" className="app-ask-open" onClick=${function () { setUi({ drawer: null }); go('missions', m.id); }}>Open goal</button>
    </article>`;
  }
  // The mission a proposal belongs to: its own missionId, else the mission that made the campaign or audience it targets.
  function missionOfProposal(w, x) {
    var X = MC.xref, t = x.target || {}, ms;
    if (x.missionId && w.missions && w.missions.byId[x.missionId]) return w.missions.byId[x.missionId];
    if (!X || !t.kind || !t.id) return null;
    ms = X.missionsOf(w, t.kind, t.id).filter(isLive);
    return ms[0] || null;
  }
  function AsksPanel() {
    var slice = useSel(selMissions);
    var props = useSel(selProposals);
    var w = MC.store.getState();
    var groups = useMemo(function () {
      var out = [], byM = {}, loose = {};
      liveMissions(slice).forEach(function (m) {
        var g = { m: m, asks: [], props: [] };
        (m.asks || []).forEach(function (a) { if (a.status === 'open') g.asks.push(a); });
        byM[m.id] = g; out.push(g);
      });
      ((props && props.open) || []).forEach(function (id) {
        var x = props.byId[id];
        if (!x || x.status !== 'pending' || x.supersededBy || !w) return;
        var m = missionOfProposal(w, x);
        /* P9-A (N-1): suggestions are rows grouped by agent below; a goal section holds only that goal's decisions */
      });
      return { list: out.filter(function (g) { return g.asks.length; }), taken: loose };
    }, [slice, props]);
    var PC = ui('ProposalCard'), Details = ui('Details'), nSug = useSel(selSuggestCount) || 0;   /* N-6: one selector for the suggestion count */
    // Phase 7 N2: the approvals desk's filter, sort and saved view (js/views/inbox.js) narrow and order these lists.
    var dctx = MC.ui.DeskCtx ? window.React.useContext(MC.ui.DeskCtx) : null, hiddenByDesk = {};
    if (dctx && (dctx.filtered || dctx.sorted)) {
      var rk = function (key) { return dctx.rank(key); };
      groups = { taken: groups.taken, list: groups.list.map(function (g) {
        var asks = g.asks.filter(function (a) { return dctx.keep('a:' + g.m.id + ':' + a.id); }), pr = g.props.filter(function (x) { return dctx.keep('p:' + x.id); });
        g.props.forEach(function (x) { if (!dctx.keep('p:' + x.id)) hiddenByDesk[x.id] = 1; });
        if (dctx.sorted) { asks = asks.slice().sort(function (a, b) { return rk('a:' + g.m.id + ':' + a.id) - rk('a:' + g.m.id + ':' + b.id); }); pr = pr.slice().sort(function (a, b) { return rk('p:' + a.id) - rk('p:' + b.id); }); }
        return { m: g.m, asks: asks, props: pr };
      }).filter(function (g) { return g.asks.length || g.props.length; }) };
      ((props && props.open) || []).forEach(function (id) { if (!dctx.keep('p:' + id)) hiddenByDesk[id] = 1; });
    }
    var anyAsk = groups.list.some(function (g) { return g.asks.length; });
    return html`<div className="app-asks">
      ${!anyAsk && groups.list.length ? html`<p className="app-asks-none">No goal needs a decision from you.</p>` : null}
      ${groups.list.length ? groups.list.map(function (g) {
        return html`<section key=${g.m.id} aria-labelledby=${'asks-m-' + g.m.id} className="app-asks-sec app-asks-mission" data-mission=${g.m.id}>
          <h3 id=${'asks-m-' + g.m.id} className="app-asks-sub app-asks-msub"><a href=${'#missions/' + encodeURIComponent(g.m.id)} onClick=${function (e) { e.preventDefault(); setUi({ drawer: null }); go('missions', g.m.id); }}>${missionGoal(g.m)}</a>
            <span className="app-asks-n">${(g.asks.length + g.props.length) + ' waiting'}</span></h3>
          ${g.asks.length ? html`<ul className="app-ask-list">${g.asks.map(function (a) { return html`<li key=${g.m.id + ':' + a.id}><${AskCard} m=${g.m} a=${a} /></li>`; })}</ul>` : null}
        </section>`;
      }) : html`<section aria-labelledby="asks-h" className="app-asks-sec"><h3 id="asks-h" className="app-asks-sub">From your goals</h3><p className="app-asks-none">No goal needs a decision from you.</p></section>`}
      ${/* Phase 5 lane K: content waiting for review sits in the same queue */ null}
      ${MC.views && MC.views.ReviewQueue ? html`<section className="app-asks-sec"><${MC.views.ReviewQueue} /></section>` : null}
      <section aria-labelledby="props-h" className="app-asks-sec">
        <h3 id="props-h" className="app-asks-sub">${'Suggestions' + (nSug ? ' (' + nSug + ')' : '')}</h3>
        <${ApprovalsPanel} only="needs" hideIds=${Object.keys(hiddenByDesk).length ? hiddenByDesk : null} />
      </section>
      <${Details} id="ap-past" summary="Applied by agents and history"><${ApprovalsPanel} only="past" /><//>
    </div>`;
  }

  /* ---------------- global search (Cmd/Ctrl+K or "/"): missions, campaigns, audiences, messages, blocks, agents ---------------- */
  var KIND_NOUN = { mission: 'Goal', campaign: 'Campaign', segment: 'Audience', message: 'Message', block: 'Block', agent: 'Agent', person: 'Customer' };
  var KIND_RANK = { mission: 0, campaign: 1, segment: 2, message: 3, agent: 4, block: 5, person: 6 };
  function plainText(t) { return String(t || '').replace(/\{(\w+)(?:\|([^}]*))?\}/g, function (x, n, fb) { return fb || n.replace(/_/g, ' '); }); }
  function clip(t, n) { t = String(t || ''); return t.length > n ? MC.util.balanceQuotes(t.slice(0, n - 1).replace(/\s+\S*$/, '') + ELL) : t; }
  function buildIndex(w) {
    var out = [], K = MC.content, X = MC.xref;
    if (!w) return out;
    function add(kind, id, label, sub, extra) { out.push({ kind: kind, id: id, label: label, sub: sub, hay: (label + ' ' + (extra || '') + ' ' + KIND_NOUN[kind]).toLowerCase() }); }
    (X ? X.missions(w) : []).forEach(function (m) {
      add('mission', m.id, missionGoal(m), 'Goal' + (isLive(m) ? '' : ', ' + m.status), m.title + ' ' + (m.objective ? m.objective.metric : ''));
    });
    if (w.campaigns) (w.campaigns.order || Object.keys(w.campaigns.byId)).forEach(function (id) {
      var c = w.campaigns.byId[id]; if (c) add('campaign', id, c.name, 'Campaign, ' + c.status, (c.channels || []).join(' ') + ' ' + (c.goal ? c.goal.type : ''));
    });
    if (w.segments) (w.segments.order || Object.keys(w.segments.byId)).forEach(function (id) {
      var sg = w.segments.byId[id]; if (sg) add('segment', id, sg.name, 'Audience, ' + nfmt(sg.count) + ' people', '');
    });
    if (K && w.content && w.content.messages) {
      K.messages(w).forEach(function (m) { add('message', m.id, m.name, 'Message', Object.keys(m.tags || {}).map(function (k) { return m.tags[k]; }).join(' ')); });
      K.blocks(w).forEach(function (b) {
        if (b.archived) return;
        var txt = plainText(K.textOf(b));
        add('block', b.id, clip(txt, 90), 'Block, ' + ((K.KIND_LABEL && K.KIND_LABEL[b.kind]) || b.kind).toLowerCase(), txt + ' ' + Object.keys(b.tags || {}).map(function (k) { return b.tags[k]; }).join(' '));
      });
    }
    var seen = {};
    try { (MC.runtime && MC.runtime.defs ? MC.runtime.defs() : []).forEach(function (d) { seen[d.id] = 1; add('agent', d.id, agentName(d.id), 'Agent', d.id + ' ' + (d.name || '') + ' ' + (d.short || '') + ' ' + (d.role || d.description || '')); /* AV2: skill names (e.g. Fatigue Guard) still find their role */ }); } catch (e) { /* no runtime */ }
    if (!seen.lead) add('agent', 'lead', 'Lead', 'Agent', 'lead plans missions');
    return out;
  }
  function searchScore(e, words) {
    var l = e.label.toLowerCase(), sc = 0;
    for (var i = 0; i < words.length; i++) {
      var wd = words[i], at = e.hay.indexOf(wd);
      if (at < 0) return -1;
      sc += l.indexOf(wd) === 0 ? 30 : (l.indexOf(' ' + wd) >= 0 ? 20 : (l.indexOf(wd) >= 0 ? 12 : (e.hay.indexOf(' ' + wd) >= 0 ? 6 : 2)));
    }
    return sc;
  }
  // Customers by ID or name (a customer's page is #audiences/profile/<idx>); only when the text is long enough to mean something.
  // Masked contact lines are searched as the masked text, never an address.
  function peopleMatches(q) {
    var w = MC.store.getState(), P = w && w.profiles, out = [];
    if (!P || q.length < 3) return out;
    for (var i = 0; i < P.n && out.length < 4; i++) {
      var nm = String(P.name[i] || ''), id = String(P.id[i] || '');
      if (id.toLowerCase().indexOf(q) < 0 && nm.toLowerCase().indexOf(q) < 0) continue;
      var shown = nm;
      if (/@/.test(nm)) shown = nm.charAt(0) + '\u2022\u2022\u2022@\u2022\u2022\u2022';   // never an address
      else if (nm.replace(/\D/g, '').length >= 7 && !/[a-z]/i.test(nm)) shown = '\u2022\u2022\u2022\u2022 ' + nm.replace(/\D/g, '').slice(-2);
      out.push({ kind: 'person', id: String(i), label: shown || id, sub: 'Customer ' + id, hay: '' });
    }
    return out;
  }
  function runSearch(index, q) {
    q = String(q || '').trim().toLowerCase();
    var words = q.split(/\s+/).filter(Boolean), res = [];
    if (!words.length) {
      index.forEach(function (e) { if (e.kind === 'mission' && e.sub === 'Mission') res.push({ e: e, s: 0 }); });
      return res.map(function (r) { return r.e; }).slice(0, 8);
    }
    index.forEach(function (e) { var sc = searchScore(e, words); if (sc >= 0) res.push({ e: e, s: sc }); });
    peopleMatches(q).forEach(function (e) { res.push({ e: e, s: 1 }); });
    res.sort(function (a, b) { return (b.s - a.s) || (KIND_RANK[a.e.kind] - KIND_RANK[b.e.kind]) || (a.e.label < b.e.label ? -1 : a.e.label > b.e.label ? 1 : 0); });
    return res.slice(0, 14).map(function (r) { return r.e; });
  }
  function openSearch() { setUi({ drawer: 'search' }); }
  // Phase 7 N1: the search dialog became the command palette (js/ui/palette.js). The index and ranking stay here and are shared as MC.search.
  MC.search = { index: buildIndex, run: runSearch, noun: KIND_NOUN };
  function SearchDialog() { var P = ui('Palette'); return P ? html`<${P} />` : null; }
  function useSearchHotkey() { var f = MC.ui && MC.ui.usePaletteKeys; if (f) f(); }   // Ctrl/Cmd+K, "/", "?", "n", "g" then a letter (js/ui/palette.js)

  /* ---------------- new goal drawer ---------------- */
  function NewGoalPanel() {
    var ts = useState(''), text = ts[0], setText = ts[1];
    var bs = useState(false), busy = bs[0], setBusy = bs[1];
    var es = useState(''), err = es[0], setErr = es[1];
    function submit(ev) {
      if (ev) ev.preventDefault();
      var g = text.trim();
      if (g.length < 8) { setErr('Describe the outcome you want in a sentence.'); return; }
      if (!MC.missions || typeof MC.missions.create !== 'function') { setErr('Missions are still loading. Try again in a moment.'); return; }
      setBusy(true); setErr('');
      var done = function (r) {
        setBusy(false);
        if (r && r.ok) { setText(''); setUi({ drawer: null }); go('missions', r.id || null); }
        else setErr((r && r.error) || "Couldn't start that goal.");
      };
      try { var r = MC.missions.create(g); if (r && typeof r.then === 'function') r.then(done, function (e) { report(e); done(null); }); else done(r); }
      catch (e) { report(e); done(null); }
    }
    return html`<form className="app-goal" onSubmit=${submit}>
      <p className="app-goal-lead">Describe the outcome you want, a deadline and any limits, in one sentence. The agents plan it, start the work and ask you before anything risky.</p>
      <label className="k-label" htmlFor="app-goal-text">Goal</label>
      <textarea id="app-goal-text" className="k-input k-textarea app-goal-text" rows="4" maxLength="300" value=${text} aria-describedby=${err ? 'app-goal-err' : null}
        placeholder="Win back 300 lapsed customers before Dec 20 without discounting more than 10%"
        onChange=${function (e) { setText(e.target.value); }}
        onKeyDown=${function (e) { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(e); }}></textarea>
      ${err ? html`<p id="app-goal-err" className="k-error" role="alert">${err}</p>` : null}
      <div className="app-goal-actions">
        <button type="submit" id="app-goal-go" className="k-btn k-btn--primary k-btn--md" disabled=${busy} aria-busy=${busy ? 'true' : 'false'}><span className="k-btn-label">${busy ? 'Planning' + ELL : 'Start'}</span></button>
        <span className="app-goal-hint">Ctrl or Cmd + Enter</span>
      </div>
    </form>`;
  }

  /* ---------------- compact menu sheet (phone and narrow tablet) ---------------- */
  function MenuStop(p) {
    var SC = ui('StopControl');
    var on = useSel(function (w) { return !!(w && MC.guardrails && MC.guardrails.frozen(w)); });
    return html`<${SC} variant=${on ? 'resume' : 'stop'} id="app-menu-stop" onDone=${p.onDone} />`;
  }
  function MenuContent() {
    var route = useUi(selRoute);
    var n = useSel(selAskCount) || 0;
    function closeMenu() { setUi({ drawer: null }); }
    return html`<div className="app-menu-sheet">
      <section className="app-menu-section" aria-label="New"><${NewList} idp="app-menu" onDone=${closeMenu} /></section>
      <section className="app-menu-section" aria-label="Sections">
        <ul className="app-menu-list">
          ${NAV.map(function (a) {
            return html`<li key=${a.route}><a href=${'#' + hashFor(a.route)} id=${'app-menu-nav-' + a.route} className=${cx('app-menu-item', route === a.route && 'is-on')}
                onClick=${function (e) { e.preventDefault(); closeMenu(); go(a.route); }}><${Icon} name=${a.icon} size=${18} /><span>${a.label}${a.count && n ? ' (' + n + ')' : ''}</span></a></li>`;
          })}
          <li><a href="#settings" id="app-menu-nav-settings" className=${cx('app-menu-item', route === 'settings' && 'is-on')}
              onClick=${function (e) { e.preventDefault(); closeMenu(); go('settings'); }}><${Icon} name="settings" size=${18} /><span>Settings</span></a></li>
          <li><button type="button" className="app-menu-item" onClick=${function () { closeMenu(); openSearch(); }}><${Icon} name="search" size=${18} /><span>Search</span></button></li>
        </ul>
      </section>
      ${/* Phase 7 N4 (F26): Stop everything / Resume is two taps from the bottom bar: More, then this button */ ui('StopControl') ? html`<section className="app-menu-section" aria-label="Stop everything"><${MenuStop} onDone=${closeMenu} /></section>` : null}
      <section className="app-menu-section" aria-label="Connect Claude"><${ConnectButton} /></section>
      <section className="app-menu-section"><${HelpContent} idp="app-menu" onDone=${closeMenu} /></section>
    </div>`;
  }

  /* ---------------- error boundary + view host ---------------- */
  function ErrorBoundary(props) {
    React.Component.call(this, props);
    this.state = { error: null };
  }
  ErrorBoundary.prototype = Object.create(React.Component.prototype);
  ErrorBoundary.prototype.constructor = ErrorBoundary;
  ErrorBoundary.getDerivedStateFromError = function (error) { return { error: error }; };
  ErrorBoundary.prototype.componentDidCatch = function (error, info) { report(error); if (info && info.componentStack) report(info.componentStack); };
  ErrorBoundary.prototype.render = function () {
    var self = this;
    if (!this.state.error) return this.props.children;
    var err = this.state.error;
    return html`<section className="app-fault" role="alert">
      <h1 id="page-title" tabIndex="-1" className="app-fault-title">This view hit an error.</h1>
      <p>The rest of Marketing Cloud keeps running, and your agents are unaffected.</p>
      <div className="app-fault-actions">
        <button type="button" className="k-btn k-btn--primary k-btn--md" id="app-reload-view"
          onClick=${function () { self.setState({ error: null }); if (self.props.onReload) self.props.onReload(); }}><span className="k-btn-label">Reload view</span></button>
      </div>
      <details className="app-fault-details">
        <summary>Details</summary>
        <pre>${String((err && (err.stack || err.message)) || err)}</pre>
      </details>
    </section>`;
  };

  function Unbuilt(p) {
    var Empty = ui('EmptyState');
    var title = TITLES[p.route] || 'This area';
    var failed = p.failed;
    var body = failed ? "Check your connection, then try again." : 'Check back after the next deployment.';
    return html`<section className="app-unbuilt">
      <h1 id="page-title" tabIndex="-1" className="app-page-h1">${title}</h1>
      ${Empty ? html`<${Empty} icon="sparkle" title=${failed ? "This view didn't load." : 'This area is still being built.'} body=${body} />`
        : html`<p>${failed ? "This view didn't load." : 'This area is still being built.'}</p>`}
      ${failed ? html`<button type="button" className="k-btn k-btn--primary k-btn--md" id="app-view-retry" onClick=${p.onRetry}><span className="k-btn-label">Try again</span></button>` : null}
    </section>`;
  }

  // Placeholder blocks in the shape of the Command Center, shown while the world or a view's code is on its way.
  function Skeleton(p) {
    return html`<section className="app-skel" aria-busy="true">
      <h1 id="page-title" tabIndex="-1" className="app-skel-title">${p.title}</h1>
      <p className="app-skel-status" role="status">${p.status || ''}</p>
      <div className="app-skel-lanes" aria-hidden="true">
        <span className="sk sk-lane"></span><span className="sk sk-lane sk-w70"></span><span className="sk sk-lane sk-w50"></span><span className="sk sk-lane sk-w60"></span>
      </div>
    </section>`;
  }

  // Real workspaces: the sending mode is always visible (a safety rail, not a status badge). Live sending shows nothing.
  function RealBar() {
    var st = useState(MC.real ? MC.real.state : null), set = st[1];
    useEffect(function () { return MC.real && MC.real.subscribe ? MC.real.subscribe(function () { set(MC.real.state); }) : undefined; }, []);
    var s = st[0];
    if (!s || !s.ready) return null;
    if (s.conflict) return html`<div className="app-realbar app-realbar--warn" role="alert" id="app-realbar"><span>This workspace changed in another tab.</span>
      <button type="button" className="k-btn k-btn--secondary k-btn--sm" onClick=${function () { window.location.reload(); }}><span className="k-btn-label">Reload</span></button></div>`;
    if (s.sendMode === 'live') return s.error ? html`<div className="app-realbar app-realbar--warn" role="status" id="app-realbar"><span>${s.error}</span></div>` : null;
    var n = s.seedCount | 0;
    return html`<div className="app-realbar" role="status" id="app-realbar"><span>Test sending: messages go only to your test addresses (${n === 0 ? 'no addresses yet' : n + (n === 1 ? ' address' : ' addresses')}). Switch to live sending in${' '}
      <a href="#settings/sending" onClick=${function (e) { e.preventDefault(); go('settings', 'sending'); }}>Settings → Sending and domains</a>.</span></div>`;
  }

  /* P8-A: the Data rail item always opens somewhere real. This stands in only while js/views/data.js (P8D) is not in the build. */
  function DataPlaceholder() {
    var Btn = ui('Button');
    return html`<section className="app-page app-data-soon" aria-labelledby="page-title">
      <header className="app-page-head">
        <h1 id="page-title" tabIndex="-1" className="app-page-title">Data</h1>
        <p className="app-page-lede">Where your customer data comes from, what it looks like and how it is kept clean. The full Data area is not in this build yet; your connections and imports are in Settings for now.</p>
      </header>
      ${Btn ? html`<${Btn} kind="primary" id="data-soon-go" onClick=${function () { go('settings', 'connections'); }}>Open connections in Settings<//>` : null}
    </section>`;
  }
  function RealRoute(p) { var V = MC.real.View; return html`<${V} route=${p.route} />`; }
  function ViewHost(p) {
    var rs = useState(0), reloads = rs[0], setReloads = rs[1];
    useLazyVersion();
    // A real workspace renders the normal views on its own world. Only while it has no customers yet do Home and the empty pages
    // of js/views/settings.js (MC.real) stand in, so the first thing to do is bringing data in.
    var people = useSel(selPeople);
    var real = useUi(selWorkspace) !== 'sample' && p.route !== 'settings' && !(people > 0);
    var key = real ? 'settings' : p.route;
    var status = p.route === 'approvals' && !real ? 'ready' : lazyStatus(key);
    var View = real ? (MC.real && MC.real.View ? RealRoute : null) : (p.route === 'approvals' ? ApprovalsPage : (MC.views && typeof MC.views[p.route] === 'function' ? MC.views[p.route] : null));
    // If the missions view can't load, the legacy Command Center stands in rather than a dead end.
    if (p.route === 'missions' && !View && status === 'error' && MC.views && typeof MC.views.home === 'function') { View = MC.views.home; status = 'ready'; }
    var was = useRef(status);
    useEffect(function () {
      if (status === 'loading') loadLazy(key);
    }, [key, status, reloads]);
    useEffect(function () {
      // The heading the skeleton showed was replaced by the real one: put focus back on it if it was lost.
      if (was.current === 'loading' && status === 'ready') {
        var a = document.activeElement;
        if (!a || a === document.body) { var h = document.getElementById('page-title'); if (h) { try { h.focus({ preventScroll: true }); } catch (e) { h.focus(); } } }
      }
      was.current = status;
    }, [status]);
    if (status === 'loading') return html`<${Skeleton} title=${TITLES[p.route] || 'Loading'} status=${'Loading ' + (TITLES[p.route] || 'this view') + '…'} />`;
    if (status === 'error' && p.route === 'data') return html`<${DataPlaceholder} />`;   // P8-A: until the Data area ships its own view
    if (status === 'error') return html`<${Unbuilt} route=${p.route} failed=${true} onRetry=${function () { delete lazyState[key]; setReloads(reloads + 1); lazyNotify(); }} />`;
    return html`<${ErrorBoundary} key=${p.route + ':' + (real ? 'real' : 'x') + ':' + reloads} onReload=${function () { setReloads(reloads + 1); }}>
      ${View ? html`<${View} route=${p.route} />` : html`<${Unbuilt} route=${p.route} />`}
    <//>`;
  }

  /* ---------------- boot ---------------- */
  var PHASES = [
    { id: 'profiles', label: 'Loading 6,000 customer profiles' },
    { id: 'history', label: 'Loading 60 days of campaign history' },
    { id: 'scores', label: 'Scoring propensity, churn and lifetime value' },
    { id: 'agents', label: 'Starting the agents' },
    { id: 'catchup', label: 'Catching up to today' }
  ];
  function BootCard(p) {
    var idx = -1;
    PHASES.forEach(function (ph, i) { if (ph.id === p.phase) idx = i; });
    if (p.error) {
      return html`<section className="app-bootcard app-bootcard--error" role="alert">
        <h1 id="page-title" tabIndex="-1" className="app-page-h1">Marketing Cloud couldn't load ${MC.api && MC.api.isReal && MC.api.isReal() ? 'your workspace' : 'the sample workspace'}.</h1>
        <p>${p.error}</p>
        <button type="button" className="k-btn k-btn--primary k-btn--md" id="app-boot-retry" onClick=${p.onRetry}><span className="k-btn-label">Try again</span></button>
      </section>`;
    }
    var realLabels = { profiles: 'Loading your customers', history: 'Replaying your activity', catchup: 'Catching up to now' };
    var label = MC.api && MC.api.isReal && MC.api.isReal() && realLabels[p.phase] ? realLabels[p.phase] + ELL : (idx >= 0 ? PHASES[idx].label : (MC.api && MC.api.isReal && MC.api.isReal() ? 'Loading your workspace' : 'Loading Fernway Outfitters'));
    return html`<${Skeleton} title=${TITLES[p.route] || 'Home'} status=${label.slice(-1) === ELL ? label : label + ELL} />`;
  }

  var bootState = { phase: null, error: null, started: false };
  var bootSubs = [];
  function setBoot(patch) {
    bootState = Object.assign({}, bootState, patch);
    bootSubs.slice().forEach(function (fn) { fn(bootState); });
  }
  function bootError(e) {
    var m = String((e && e.message) || e || '');
    var miss = /^(MC\.[A-Za-z0-9_.]+) missing/.exec(m);
    if (miss) return 'Part of the app (' + miss[1] + ") isn't included in this deployment yet, so the sample data can't load. Reload once every file has been published.";
    if (MC.api && MC.api.isReal && MC.api.isReal()) return 'Your workspace didn’t load: ' + (m || 'the backend didn’t answer') + '. Check the connection and try again.';
    return 'Something went wrong while loading the sample data: ' + m;
  }
  // Switching between the sample and a real workspace (or between two) starts a fresh page: each runs its own world.
  var bootedWs = (MC.uiStore.getState().workspace || 'sample');
  MC.uiStore.subscribe(function () {
    var cur = MC.uiStore.getState().workspace || 'sample';
    if (cur !== bootedWs) { bootedWs = cur; try { window.location.reload(); } catch (e) { report(e); } }
  });
  function startBoot() {
    setBoot({ started: true, error: null, phase: 'profiles' });
    try {
      if (MC.engine && typeof MC.engine.boot === 'function') {
        var wsReal = MC.api && MC.api.isReal && MC.api.isReal();
        var r = wsReal ? MC.engine.bootReal({ workspaceId: MC.api.active(), onPhase: function (ph) { setBoot({ phase: typeof ph === 'string' ? ph : (ph && ph.phase) || bootState.phase }); } }) : MC.engine.boot({ seed: MC.SEED, onPhase: function (ph) { setBoot({ phase: typeof ph === 'string' ? ph : (ph && ph.phase) || bootState.phase }); } });
        if (r && typeof r.then === 'function') {
          r.then(function () { setBoot({ phase: 'done' }); },
            function (e) { report(e); setBoot({ error: bootError(e) }); });
        } else { setBoot({ phase: 'done' }); }
        return;
      }
      if (MC.data && typeof MC.data.generate === 'function') {
        // Engine not available: show a still snapshot of the sample data (no agents).
        window.setTimeout(function () {
          try { MC.store.init(MC.data.generate(MC.SEED)); setBoot({ phase: 'done' }); }
          catch (e) { report(e); setBoot({ error: bootError(e) }); }
        }, 0);
        return;
      }
      setBoot({ error: 'Part of this deployment is missing, so there is no sample data to show yet.' });
    } catch (e) {
      report(e);
      setBoot({ error: bootError(e) });
    }
  }
  function useBoot() {
    var st = useState(bootState);
    useEffect(function () {
      var fn = function (s) { st[1](s); };
      bootSubs.push(fn);
      return function () { var i = bootSubs.indexOf(fn); if (i >= 0) bootSubs.splice(i, 1); };
    }, []);
    return st[0];
  }

  /* ---------------- toasts: autopilot actions only, batched (§11.3) ---------------- */
  function viewFor(item) {
    var e = item.entity;
    if (e && e.kind === 'campaign') return { route: 'campaigns', focus: { mode: 'detail', id: e.id, tab: 'overview' } };
    if (e && e.kind === 'variant') return { route: 'content', focus: { variantId: e.id } };
    if (e && e.kind === 'segment') return { route: 'audiences', focus: { tab: 'segments', segmentId: e.id } };
    return { route: 'agents', focus: { tab: 'activity', agentId: item.agentId || 'optimizer' } };
  }
  // "Send-Time Tuner adjusted 3 campaigns": verb per agent, counted over distinct targets.
  var AGENT_VERB = {
    optimizer: 'rebalanced variants in', sendtime: 'adjusted send times for', pacer: 'repaced budgets for',
    guard: 'eased message frequency in', copy: 'added drafts to', scout: 'refined', analyst: 'flagged', planner: 'drafted'
  };
  function targetKey(it) {
    var e = it.entity;
    return e && e.id ? e.kind + ':' + e.id : (it.proposalId || it.id);
  }
  function batchToast(items) {
    if (items.length === 1) {
      var it = items[0], v = viewFor(it), actions = [];
      if (it.proposalId) actions.push({ label: 'Undo', kind: 'undo', proposalId: it.proposalId });
      actions.push({ label: 'View', kind: 'view', route: v.route, focus: v.focus });
      return { text: it.text, tone: 'agent', actions: actions };
    }
    var byAgent = {}, agents = [];
    items.forEach(function (it) {
      var a = it.agentId || 'agent';
      if (!byAgent[a]) { byAgent[a] = { targets: {}, kinds: {}, n: 0 }; agents.push(a); }
      byAgent[a].targets[targetKey(it)] = 1;
      byAgent[a].kinds[it.entity && it.entity.kind ? it.entity.kind : 'item'] = 1;
      byAgent[a].n++;
    });
    var review = [{ label: 'Review', kind: 'review' }];
    if (agents.length === 1) {
      var a = agents[0], g = byAgent[a], kinds = Object.keys(g.kinds), nT = Object.keys(g.targets).length;
      var noun = kinds.length === 1 && kinds[0] === 'campaign' ? (nT === 1 ? 'campaign' : 'campaigns')
        : kinds.length === 1 && kinds[0] === 'segment' ? (nT === 1 ? 'segment' : 'segments') : null;
      var text = noun && AGENT_VERB[a] ? agentName(a) + ' ' + AGENT_VERB[a] + ' ' + nT + ' ' + noun
        : agentName(a) + ' made ' + g.n + ' changes';
      return { text: text, tone: 'agent', actions: review };
    }
    var names = agents.map(agentName);
    var who = names.length === 2 ? names[0] + ' and ' + names[1] : names.slice(0, 2).join(', ') + ' and ' + (names.length - 2) + ' more';
    return { text: who + ' made ' + items.length + ' changes on Autopilot', tone: 'agent', actions: review };
  }
  var TOAST_WINDOW_MS = 6000;
  function watchToasts() {
    var lastTick = null, seenTop = null, pending = [], timer = null;
    function topId(w) { return w.feed && w.feed.length ? w.feed[0].id : null; }
    function flush() {
      timer = null;
      var items = pending; pending = [];
      if (items.length) MC.uiStore.addToast(batchToast(items));
    }
    MC.store.subscribe(function () {
      var w = MC.store.getState();
      if (!w || !w.meta || isReal()) return;   // the sample world's agents are not this workspace's
      var t = w.meta.tick;
      if (lastTick === null || t < lastTick) {   // first world or a reset
        lastTick = t; seenTop = topId(w); pending = [];
        if (timer !== null) { window.clearTimeout(timer); timer = null; }
        return;
      }
      if (t === lastTick) return;
      lastTick = t;
      var feed = w.feed || [];
      var fresh = [];
      for (var i = 0; i < feed.length && i < 400; i++) {
        if (feed[i].id === seenTop) break;
        fresh.push(feed[i]);
      }
      seenTop = topId(w);
      var notify = MC.uiStore.getState().notify || {};
      fresh.forEach(function (it) {
        if (it.kind !== 'agent-applied') return;
        if ((notify[it.agentId] || 'changes') === 'silent') return;
        pending.push(it);
      });
      if (pending.length && timer === null) timer = window.setTimeout(flush, TOAST_WINDOW_MS);
    });
  }

  /* ---------------- contract dev panel (only when something is missing) ---------------- */
  function DevCheck() {
    var ready = useSel(selReady);
    var missing = useMemo(function () {
      if (!ready) return [];
      try { return ((MC.contract && MC.contract.check ? MC.contract.check().missing : []) || []).filter(function (m) { return !/^MC\.views\.(\w+)$/.test(m) || !LAZY[RegExp.$1] || m === 'MC.views.home'; }); } catch (e) { return []; }
    }, [ready]);
    if (!missing.length) return null;
    return html`<details className="app-devcheck">
      <summary>${'Build check: ' + missing.length + (missing.length === 1 ? ' piece' : ' pieces') + ' of the app ' + (missing.length === 1 ? "isn't" : "aren't") + ' loaded yet'}</summary>
      <p>Parts of Marketing Cloud that depend on these show a fallback until they ship.</p>
      <ul>${missing.map(function (m) { return html`<li key=${m}><code>${m}</code></li>`; })}</ul>
    </details>`;
  }

  /* ---------------- guided first run (js/views/tour.js, loaded only when it can start) ---------------- */
  function tourEligible() {
    if (isReal()) return false;
    try { if (navigator.webdriver && !window.MC_TOUR_FORCE) return false; } catch (e) { /* ignore */ }
    var h = String(window.location.hash || '').replace(/^#/, '');
    if (h && h !== 'home' && h !== 'missions' && h !== 'goals') return false;
    var f = MC.uiStore.getState().firstRun;
    return !f || (!f.done && !f.skipped);
  }
  function startTour() {
    loadLazy('tour').then(function () { if (MC.tour && MC.tour.start) MC.tour.start(); }, report);
  }
  var tourWanted = tourEligible();

  /* ---------------- app ---------------- */
  function focusMain() {
    var t = document.getElementById('page-title') || document.getElementById('app-main');
    if (t && t.focus) t.focus();
  }
  function App() {
    var boot = useBoot();
    var ready = useSel(selReady);
    var realWs = useUi(selWorkspace) !== 'sample';
    var rawRoute = useUi(selRoute) || 'missions';
    var route = rawRoute;
    var drawer = useUi(selDrawer);
    var theme = useUi(selTheme);
    var focus = useUi(selMissionFocus);
    var slice = useSel(selMissions);
    var compact = useMedia('(max-width: 759.98px)');
    var Drawer = ui('Drawer'), Toasts = ui('ToastHost');
    var first = useRef(true);
    useLazyVersion();
    useSearchHotkey();
    useEffect(function () { if (ready && MC.moments && MC.moments.start) MC.moments.start(); }, [ready]);   /* lane Q: the watchers behind the moments (idle, a new day, a goal crossing its pace line) */
    useEffect(function () {
      if (!ready) return undefined;
      if (tourWanted) loadLazy('tour').catch(report);
      var t = window.setTimeout(prefetchViews, 2500);
      return function () { window.clearTimeout(t); };
    }, [ready]);

    useEffect(function () { MC.uiStore.applyTheme(theme); }, [theme]);
    var goalTitle = null;
    if (route === 'missions' && focus && slice && slice.byId && slice.byId[focus]) goalTitle = missionGoal(slice.byId[focus]);
    useEffect(function () {
      try { document.title = (goalTitle || TITLES[route] || 'Home') + ' \u00b7 Marketing Cloud'; } catch (e) { /* no document */ }
    }, [route, goalTitle]);
    useEffect(function () {
      if (first.current) { first.current = false; return undefined; }
      // A route change is a person's navigation: start at the top and move focus to the page heading.
      var raf = window.requestAnimationFrame(function () {
        try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
        var h = document.getElementById('page-title');
        if (h && h.focus) { try { h.focus({ preventScroll: true }); } catch (e) { h.focus(); } }
      });
      return function () { window.cancelAnimationFrame(raf); };
    }, [route, focus]);
    useEffect(function () { if (!compact && drawer === 'menu') setUi({ drawer: null }); }, [compact]);

    function closeDrawer() { setUi({ drawer: null }); }
    return html`<div className=${cx('app-shell', compact && 'is-compact')}>
      <button type="button" className="app-skip" onClick=${focusMain}>Skip to content</button>
      ${compact ? null : html`<${Rail} />`}
      <main id="app-main" className=${cx('app-main', 'app-main--' + route)} tabIndex="-1">
        ${realWs && ready ? html`<${RealBar} />` : null}
        ${ready ? html`<${FreezeBanner} />` : null}
        ${ready || (realWs && route === 'settings') ? html`<${ViewHost} route=${route} />` : html`<${BootCard} phase=${boot.phase} route=${route} error=${boot.error} onRetry=${startBoot} />`}
        <${DevCheck} />
      </main>
      ${Drawer ? html`<${Drawer} id="approvals-drawer" open=${drawer === 'approvals'} onClose=${closeDrawer} title="Asks" width=${480}>
        <${AsksPanel} />
      <//>` : null}
      ${Drawer ? html`<${Drawer} id="goal-drawer" open=${drawer === 'goal'} onClose=${closeDrawer} title="New goal" width=${440} initialFocus="#gi-text">
        ${MC.ui && MC.ui.GoalIntake ? html`<${MC.ui.GoalIntake} onStarted=${function (id) { setUi({ drawer: null }); go('missions', id); }} onCancel=${closeDrawer} />` : html`<${NewGoalPanel} />`}
      <//>` : null}
      ${Drawer && MC.connect ? html`<${Drawer} id="connect-drawer" open=${drawer === 'connect'} onClose=${closeDrawer} title=${MC.connect.TITLE || 'Connect Claude'} initialFocus=${MC.connect.INITIAL_FOCUS} width=${400}>
        <${MC.connect.Panel} onClose=${closeDrawer} />
      <//>` : null}
      ${Drawer ? html`<${Drawer} id="app-menu" side="bottom" open=${drawer === 'menu'} onClose=${closeDrawer} title="Menu">
        <${MenuContent} />
      <//>` : null}
      ${Drawer && MC.help ? html`<${Drawer} id="help-drawer" open=${drawer === 'help'} onClose=${closeDrawer} title="Help" width=${540}>
        <${MC.help.Panel} />
      <//>` : null}
      <${SearchDialog} />
      ${/* AV2-A4 */ MC.ui && MC.ui.AskHost ? html`<${MC.ui.AskHost} />` : null}
      ${/* L0: the companion pane (Home) */ ready && MC.ui && MC.ui.CompanionHost ? html`<${MC.ui.CompanionHost} route=${route} />` : null}
      ${MC.ui && MC.ui.ChordHint ? html`<${MC.ui.ChordHint} />` : null}
      ${compact ? html`<${BottomBar} />` : null}
      ${Toasts ? html`<${Toasts} />` : null}
      ${MC.explore && MC.explore.DrillHost ? html`<${MC.explore.DrillHost} />` : null}
      ${MC.tour && MC.tour.Host ? html`<${MC.tour.Host} />` : null}
    </div>`;
  }

  /* ---------------- mount ---------------- */
  try { MC.uiStore.applyTheme(MC.uiStore.getState().theme); } catch (e) { report(e); }
  try {
    var reactRoot = window.ReactDOM.createRoot(root);
    reactRoot.render(html`<${App} />`);
  } catch (e) {
    report(e);
    bootMessage("Marketing Cloud couldn't start.", 'The interface failed to render. Reload the page to try again.');
    return;
  }
  watchToasts();
  /* P8-A (MOB-2): a tab strip that scrolls shows a chevron while more tabs are out of sight, so no tab is silently clipped */
  (function tabCues() {
    var pending = false;
    function mark(el) { el.setAttribute('data-more', el.scrollWidth > el.clientWidth + 2 && el.scrollLeft + el.clientWidth < el.scrollWidth - 2 ? '1' : '0'); }
    function sweep() { pending = false; var els = document.querySelectorAll('.k-tabs, .ct-tabs'); for (var i = 0; i < els.length; i++) { mark(els[i]); if (!els[i].__cue) { els[i].__cue = 1; els[i].addEventListener('scroll', function (e) { mark(e.currentTarget); }, { passive: true }); } } }
    function soon() { if (!pending) { pending = true; window.requestAnimationFrame(sweep); } }
    try { new MutationObserver(soon).observe(root, { childList: true, subtree: true }); window.addEventListener('resize', soon); soon(); } catch (e) { report(e); }
  })();
  try {   // Phase 7 N1: deep links in the address, recent items, and glossary marks on the first use of each term
    if (MC.ui.startDeepLinks) MC.ui.startDeepLinks();
    if (MC.ui.startRecents) MC.ui.startRecents();
    if (MC.help && MC.help.autoLink) MC.help.autoLink('app-main');
  } catch (e) { report(e); }
  loadLazy('connect').catch(report);
  // Let the boot card paint before the (synchronous) world generation starts.
  window.requestAnimationFrame(function () { window.setTimeout(startBoot, 0); });
})();
