/* Marketing Cloud - the command palette (Phase 7, lane N1: D13, F24). This is the old search dialog, evolved: it still finds goals,
   campaigns, audiences, messages, blocks, agents and customers (MC.search, from app.js), and now also runs actions with typed arguments
   ("pause Black Friday", "new audience of trail runners who didn't order", "preview welcome email on phone", "open Plan scenario B"),
   opens any page, shows the shortcut beside each action, keeps favourites and recents, and hands unmatched words to the Planner as a goal
   or question. Every change goes through the logged catalog (MC.commands.run), with an Undo in the toast. The words -> candidates logic is
   js/core/commands.js (pure); this file is only the dialog, the global keys, the preview host and the address (deep link) writer.
   Open: Ctrl or Cmd + K, or "/". Other keys: "?" help, "n" new goal, "g" then a letter to go to a page (MC.commands.SHORTCUTS). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.ui = MC.ui || {};
  var K = MC.commands, React = window.React;
  var html = MC.html || (window.htm && window.htm.bind(React.createElement));
  var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef, useMemo = React.useMemo;
  var ELL = '…';
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function ui(n) { var c = MC.ui && MC.ui[n]; return typeof c === 'function' ? c : null; }
  function report(e) { if (window.console && console.error) console.error(e); }
  function setUi(p) { MC.uiStore.set(p); }
  function world() { return MC.store && MC.store.getState ? MC.store.getState() : null; }
  function persona() { var s = MC.uiStore.getState(); return s.persona || 'admin'; }
  function Icon(p) { var I = ui('Icon'); return I ? html`<${I} name=${p.name} size=${p.size || 16} />` : null; }
  var KIND = { ask: 'Ask', action: 'Do', page: 'Go to', help: 'Help', object: '', planner: 'Planner', pin: '', recent: '' };

  /* ---------------- where an object lives (for favourites and recents) ---------------- */
  function objectNav(kind, id) {
    if (kind === 'mission') return { route: 'missions', focus: { id: id } };
    if (kind === 'campaign') return { route: 'campaigns', focus: { mode: 'detail', id: id, tab: 'overview' } };
    if (kind === 'segment') return { route: 'audiences', focus: { tab: 'segments', segmentId: id } };
    if (kind === 'message') return { route: 'content', focus: { messageId: id, tab: 'compose' } };
    if (kind === 'block') return { route: 'content', focus: { blockId: id, tab: 'library' } };
    if (kind === 'agent') return { route: 'agents', focus: { tab: 'activity', agentId: id } };
    if (kind === 'person') return { route: 'audiences', focus: { tab: 'profiles', profileIdx: parseInt(id, 10) } };
    return null;
  }

  /* ---------------- preview host: a message or campaign on a device, opened from the palette ---------------- */
  var previewReq = null, previewSubs = [];
  MC.ui.openPreview = function (req) { previewReq = req; previewSubs.slice().forEach(function (f) { f(); }); };
  function PreviewHost() {
    var st = useState(0), tick = st[1];
    useEffect(function () { previewSubs.push(function () { tick(function (n) { return n + 1; }); }); return function () { previewSubs = []; }; }, []);
    var D = ui('DevicePreviewDialog');
    if (!D || !previewReq) return null;
    var r = previewReq, w = world(), v = r.variantId && w && w.variants ? w.variants.byId[r.variantId] : null;
    var title = 'Preview on ' + (r.device === 'ios' || r.device === 'android' ? 'phone' : r.device);
    return html`<${D} open=${true} onClose=${function () { previewReq = null; tick(function (n) { return n + 1; }); }} title=${title}
      messageId=${r.messageId} variant=${v || undefined} campaignId=${r.campaignId} channel=${r.channel} initialDevices=${[r.device]} />`;
  }

  /* ---------------- going places ---------------- */
  function scrollToId(id) {
    var tries = 0;
    (function look() {
      var el = document.getElementById(id);
      if (el) { try { el.scrollIntoView({ block: 'start' }); } catch (e) { /* ignore */ } return; }
      if (++tries < 40) window.requestAnimationFrame(look);
    })();
  }
  function goTo(route, focus, scroll) {
    var nav = MC.nav && MC.nav.go; if (!nav) return;
    if (route === 'missions') nav('missions', focus && focus.id ? focus.id : null);
    else if (route === 'settings') nav('settings', focus && focus.section ? focus.section : null);
    else nav(route, focus || null);
    if (scroll) scrollToId(scroll);
  }
  MC.ui.goTo = goTo;
  function toast(t) { try { MC.uiStore.addToast(t); } catch (e) { report(e); } }
  function openHelp(p) { setUi({ drawer: 'help', helpTab: (p && p.tab) || 'screen', helpTerm: (p && p.term) || null }); }
  MC.ui.openHelp = openHelp;
  function copyLink() {
    var url = '';
    try { url = window.location.href; navigator.clipboard.writeText(url).then(function () { toast({ text: 'Link copied. It opens exactly this view.', tone: 'good', actions: [] }); }, function () { toast({ text: url, tone: 'neutral', actions: [] }); }); }
    catch (e) { toast({ text: url || 'Couldn’t copy the link.', tone: 'neutral', actions: [] }); }
  }
  MC.ui.copyLink = copyLink;

  /* ---------------- the dialog ---------------- */
  function pinOf(it) {
    if (it.pin) return it.pin;
    if (it.kind === 'object') { var n = objectNav(it.objKind, it.objId); return n ? { key: 'obj:' + it.objKind + ':' + it.objId, label: it.title, route: n.route, focus: n.focus, kind: it.objKind } : null; }
    return null;
  }
  function currentViewPin() {
    var s = MC.uiStore.getState(), w = world(), route = s.route, f = s.focus[route] || {}, title = (K.HELP[route] || {}).title || route;
    var focus = {}; Object.keys(f).forEach(function (k) { if (typeof f[k] === 'string' || (typeof f[k] === 'number' && isFinite(f[k]))) focus[k] = f[k]; });
    delete focus.n;
    if (route === 'missions' && s.missionFocus) { focus = { id: s.missionFocus }; var m = w && w.missions && w.missions.byId[s.missionFocus]; if (m) title = 'Goal: ' + String(m.goalText || m.title || '').slice(0, 50); }
    else if (route === 'campaigns' && f.id && w && w.campaigns.byId[f.id]) title = 'Campaign: ' + w.campaigns.byId[f.id].name;
    else if (f.tab) title = title + ': ' + f.tab.charAt(0).toUpperCase() + f.tab.slice(1);
    return { key: 'view:' + route + ':' + JSON.stringify(focus), label: title.slice(0, 80), route: route, focus: focus, kind: 'view' };
  }

  function buildList(q, pins) {
    var w = world(), s = MC.uiStore.getState(), rows = [], ctx = { route: s.route, persona: persona() };
    if (!w) return rows;
    var text = q.trim();
    if (!text) {
      var rec = K.recents().filter(function (r) { return !(r.run && r.run.go && r.run.go.route === s.route && !(r.run.go.focus && Object.keys(r.run.go.focus).length)); });
      if (rec.length) rows.push({ head: 'Recent' });
      rec.forEach(function (r) {
        rows.push({ id: 'rec:' + r.key, kind: 'recent', title: r.label, sub: r.sub || (r.text ? 'Typed earlier' : ''), run: r.run, text: r.text, recKey: r.key, shortcut: '' });
      });
      if (pins.length) rows.push({ head: 'Favourites' });
      pins.forEach(function (p) { rows.push({ id: 'pin:' + p.key, kind: 'pin', title: p.label, sub: 'Favourite', pin: p, run: { go: { route: p.route, focus: p.focus || null } }, pinned: true, shortcut: '' }); });
      var sg = K.suggested(w, ctx), cur = currentViewPin(), isPinned = pins.some(function (p) { return p.key === cur.key; });
      rows.push({ head: 'Do' });
      sg.actions.forEach(function (a) { rows.push(a); });
      rows.push({ id: 'pin:view', kind: 'action', group: 'Do', title: isPinned ? 'Unpin this view from favourites' : 'Pin this view as a favourite', sub: cur.label, shortcut: '', reversible: true, undoWindow: 'Undo any time', run: { pinView: true } });
      rows.push({ head: 'Go to' });
      sg.pages.forEach(function (p) { rows.push(p); });
      return rows;
    }
    var parsed = K.parse(w, text, ctx);
    var objs = [];
    try { var S = MC.search; if (S) S.run(S.index(w), text).forEach(function (e, i) { objs.push({ id: 'obj:' + e.kind + ':' + e.id, kind: 'object', objKind: e.kind, objId: e.id, group: S.noun[e.kind], title: e.label, sub: e.sub, score: 30 - i, shortcut: '', verbs: K.verbs ? K.verbs(w, e.kind, e.id) : [], run: { obj: { kind: e.kind, id: e.id } } }); }); } catch (e1) { report(e1); }
    var all = parsed.concat(objs).sort(function (a, b) { return (b.score - a.score); });
    var seen = {};
    all.forEach(function (r) { if (seen[r.id]) return; seen[r.id] = 1; r.pinned = pins.some(function (p) { var pp = pinOf(r); return pp && p.key === pp.key; }); rows.push(r); });
    // Whatever matched nothing is not a dead end: it goes to the Planner as a goal or a question, and the Planner shows what it understood first.
    if (text.length >= 4) {
      var q2 = K.isQuestion(text);
      rows.push({ id: 'planner', kind: 'planner', group: 'Planner', title: (q2 ? 'Ask the Planner: ' : 'Give to the Planner: ') + text, shortcut: 'Shift Enter',
        sub: 'It reads this as a goal or a question and shows what it understood. Nothing runs until you press Start.', run: { goal: text } });
    }
    return rows;
  }

  function Palette() {
    var drawer = MC.hooks.useUi(function (s) { return s.drawer; }), open = drawer === 'search';
    var who = MC.hooks.useUi(function (s) { return s.persona || 'admin'; });
    var pinsAll = MC.hooks.useSelect(function (w) { return w && w.help ? w.help.pins : null; });
    var qs = useState(''), q = qs[0], setQ = qs[1];
    var cs = useState(0), cur = cs[0], setCur = cs[1];
    var vss = useState(-1), vi = vss[0], setVi = vss[1];   /* P8-G: which verb of the current object row Tab has reached */
    var ms = useState(0), bump = ms[0], setBump = ms[1];
    var inp = useRef(null), prev = useRef(null), t0 = useRef(0);
    var pins = useMemo(function () { return (pinsAll || []).filter(function (p) { return (p.by || null) === who; }); }, [pinsAll, who]);
    var deferred = MC.hooks.useDebounced ? MC.hooks.useDebounced(q, 90) : q;
    var rows = useMemo(function () { return open ? buildList(q === '' ? '' : deferred, pins) : []; }, [open, deferred, q === '', pins, bump]);
    var sel = rows.filter(function (r) { return !r.head; });
    useEffect(function () {
      if (!open) return undefined;
      prev.current = document.activeElement; setQ(MC.uiStore.getState().paletteQuery || ''); setCur(0);
      if (MC.uiStore.getState().paletteQuery) setUi({ paletteQuery: null });
      var raf = window.requestAnimationFrame(function () { if (inp.current) inp.current.focus(); });
      return function () {
        window.cancelAnimationFrame(raf);
        var b = prev.current;
        if (b && b.focus && document.contains(b)) { try { b.focus(); } catch (e) { /* gone */ } }
      };
    }, [open]);
    useEffect(function () { setCur(0); }, [deferred]);
    useEffect(function () { setVi(-1); }, [cur, deferred]);
    useEffect(function () {
      var el = open && document.getElementById('app-search-opt-' + cur);
      if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ignore */ } }
    }, [cur, open, rows]);
    var host = html`<${PreviewHost} />`;
    if (!open) return host;
    function close() { setUi({ drawer: null }); }
    function env() {
      return { go: function (r, f, s) { goTo(r, f, s); }, openGoal: function (text) { setUi({ drawer: 'goal', goalPrefill: text || null }); }, openHelp: openHelp,
        preview: function (req) { MC.ui.openPreview(req); }, toast: toast, setQuery: function (t) { setQ(t); }, copyLink: copyLink,
        openAsk: function (a) { if (MC.ui.openAsk) MC.ui.openAsk({ text: a.text, roleId: a.roleId, object: null }); } /* AV2-A4 */ };
    }
    function remember(it, text) {
      if (it.kind === 'planner' || !it.title) return;
      var isNav = it.run && (it.run.go || it.run.obj);
      if (isNav && it.kind !== 'recent') K.pushRecent({ key: it.id, label: it.title, sub: it.sub, kind: it.kind, run: it.run.obj ? { go: objectGo(it.run.obj) } : it.run });
      else if (it.run && !it.run.help && text) K.pushRecent({ key: 'q:' + text.toLowerCase(), label: text, kind: 'typed', text: text });
    }
    function objectGo(o) { var n = objectNav(o.kind, o.id); return n ? { route: n.route, focus: n.focus } : null; }
    function choose(it, forcePlanner) {
      if (!it) { if (forcePlanner && q.trim().length >= 4) { close(); setUi({ drawer: 'goal', goalPrefill: q.trim() }); } return; }
      if (forcePlanner && q.trim().length >= 4) { close(); setUi({ drawer: 'goal', goalPrefill: q.trim() }); return; }
      if (it.disabled) { toast({ text: it.disabled, tone: 'warn', actions: [] }); return; }
      if (it.kind === 'recent' && it.text) { setQ(it.text); return; }
      if (it.kind === 'recent' && it.run && it.run.go) { close(); remember(it, q.trim()); goTo(it.run.go.route, it.run.go.focus, it.run.go.scroll); return; }
      if (!it.run) return;
      if (it.run.obj) {
        close(); remember(it, q.trim());
        if (it.run.obj.kind === 'person') { goTo('audiences', { profileIdx: parseInt(it.run.obj.id, 10), tab: 'profiles' }); return; }
        if (MC.xref) MC.xref.go(it.run.obj.kind, it.run.obj.id);
        return;
      }
      if (it.run.pinView) {
        var cp = currentViewPin(), on = !pins.some(function (p) { return p.key === cp.key; }), r = K.togglePin(cp, on);
        if (r && r.ok) toast({ text: on ? 'Pinned “' + cp.label + '”.' : 'Unpinned.', tone: 'good', actions: [{ label: 'Undo', kind: 'run', run: function () { K.togglePin(cp, !on); } }] });
        else toast({ text: (r && r.error) || 'Couldn’t change favourites.', tone: 'crit', actions: [] });
        setBump(function (n) { return n + 1; }); return;
      }
      var res = K.run(it.run, env());
      if (res && res.stay) { if (inp.current) inp.current.focus(); return; }
      remember(it, q.trim());
      if (res && (res.ok || it.run.dispatch)) close();
      else if (res && !res.ok) { /* the toast says why; stay open */ }
      if (it.run.go || it.run.create || it.run.goal !== undefined || it.run.help || it.run.preview || it.run.copyLink || it.run.ask) close();
    }
    function runVerb(vb) {
      if (vb.disabled) { toast({ text: vb.disabled, tone: 'warn', actions: [] }); return; }
      var res = K.run(vb.run, env());
      if (res && (res.ok || vb.run.dispatch || vb.run.ask)) close();
    }
    function pinToggle(it) {
      var p = pinOf(it); if (!p) return;
      var on = !pins.some(function (x) { return x.key === p.key; }), r = K.togglePin(p, on);
      if (!r || !r.ok) toast({ text: (r && r.error) || 'Couldn’t change favourites.', tone: 'crit', actions: [] });
      setBump(function (n) { return n + 1; });
    }
    function onKey(ev) {
      if (ev.key === 'Escape') { ev.preventDefault(); close(); }
      else if (ev.key === 'ArrowDown') { ev.preventDefault(); setCur(sel.length ? (cur + 1) % sel.length : 0); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); setCur(sel.length ? (cur + sel.length - 1) % sel.length : 0); }
      else if (ev.key === 'Home' && ev.ctrlKey) { ev.preventDefault(); setCur(0); }
      else if (ev.key === 'Enter') { ev.preventDefault(); if (vi >= 0 && sel[cur] && sel[cur].verbs && sel[cur].verbs[vi]) { runVerb(sel[cur].verbs[vi]); return; } choose(sel[cur], ev.shiftKey); }
      else if ((ev.key === 'p' || ev.key === 'P' || ev.key === 'π') && ev.altKey) { ev.preventDefault(); if (sel[cur]) pinToggle(sel[cur]); }
      else if (ev.key === 'Backspace' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); setQ(''); }
      else if (ev.key === 'Tab') {
        ev.preventDefault();
        var vr = sel[cur] && sel[cur].verbs;   /* P8-G: Tab walks the verbs of the current object; past the last one it returns to the row (Enter opens) */
        if (vr && vr.length) setVi(ev.shiftKey ? (vi < 0 ? vr.length - 1 : vi - 1) : (vi + 1 >= vr.length ? -1 : vi + 1));
        else if (inp.current) inp.current.focus();
      }
    }
    var typed = q.trim();
    var status = typed ? (sel.length ? sel.length + (sel.length === 1 ? ' result' : ' results') : 'No matches') : 'Recent, favourites, actions and pages';
    var idx = -1;
    return html`<div className="app-search-layer k-layer pal-layer">
      <div className="k-scrim" onClick=${close} aria-hidden="true"></div>
      <div id="app-search" className="app-search pal" role="dialog" aria-modal="true" aria-label="Command palette" onKeyDown=${onKey}>
        <div className="app-search-bar"><${Icon} name="search" size=${18} />
          <input id="app-search-input" ref=${inp} className="app-search-input" type="text" role="combobox" autoComplete="off" spellCheck="false"
            aria-expanded="true" aria-controls="app-search-list" aria-autocomplete="list" aria-activedescendant=${sel.length ? 'app-search-opt-' + cur : undefined}
            aria-label="Search or type a command" placeholder="Search, or type a command such as pause Black Friday"
            value=${q} onChange=${function (e) { setQ(e.target.value); }} />
          <button type="button" className="app-search-esc" onClick=${close} aria-label="Close the palette">Esc</button>
        </div>
        <p className="app-search-status" role="status" aria-live="polite">${status}</p>
        <ul id="app-search-list" className="app-search-list pal-list" role="listbox" aria-label="Results">
          ${rows.map(function (it, k) {
            if (it.head) return html`<li key=${'h-' + it.head} className="pal-head" role="presentation">${it.head}</li>`;
            idx++;
            var i = idx, on = i === cur, noun = !typed ? '' : (it.kind === 'object' ? it.group : (KIND[it.kind] || it.group || ''));
            return html`<li key=${it.id} id=${'app-search-opt-' + i} role="option" aria-selected=${on ? 'true' : 'false'} aria-disabled=${it.disabled ? 'true' : undefined} data-kind=${it.kind} data-id=${it.id}
                className=${cx('app-search-opt', 'pal-opt', on && 'is-cur', it.disabled && 'is-off')} onMouseMove=${function () { if (cur !== i) setCur(i); }} onClick=${function () { choose(it); }}>
              <span className="app-search-kind">${noun}</span>
              <span className="app-search-t">${it.title}${it.pinned ? html`<span className="pal-pinned"> (favourite)</span>` : null}</span>
              ${it.shortcut ? html`<span className="pal-keys" aria-label=${'Shortcut ' + it.shortcut}>${String(it.shortcut).split(' then ').map(function (kk, j) { return html`<span key=${j}>${j ? html`<span className="pal-then"> then </span>` : null}<kbd className="app-kbd pal-kbd">${kk}</kbd></span>`; })}</span>` : null}
              ${on && it.verbs && it.verbs.length ? html`<span className="pal-verbs" role="group" aria-label=${'Verbs for ' + it.title}>${it.verbs.map(function (vb, j) { return html`<button key=${vb.id} type="button" tabIndex="-1" id=${'pal-verb-' + vb.id} className=${cx('pal-verb', vi === j && 'is-cur')} aria-pressed=${vi === j ? 'true' : 'false'} onMouseDown=${function (e) { e.preventDefault(); }} onClick=${function (e) { e.stopPropagation(); runVerb(vb); }}>${vb.title}</button>`; })}<span className="pal-verbs-hint">Tab for verbs</span></span>` : null}
              <span className="app-search-sub">${it.sub}${it.reversible && !it.disabled && it.undoWindow ? (/[.!?]$/.test(it.sub || '') ? ' ' : '. ') + it.undoWindow + '.' : ''}</span>
            </li>`;
          })}
        </ul>
        <p className="pal-foot"><kbd className="app-kbd">Enter</kbd> run <kbd className="app-kbd">Tab</kbd> verbs <kbd className="app-kbd">Alt P</kbd> favourite <kbd className="app-kbd">Shift Enter</kbd> ask the Planner <a href="#" className="pal-help" onClick=${function (e) { e.preventDefault(); close(); openHelp({ tab: 'shortcuts' }); }}>All shortcuts</a></p>
      </div>
      ${host}
    </div>`;
  }
  MC.ui.Palette = Palette;

  /* ---------------- global keys: one invoke key everywhere, "?" for help, "n" for a new goal, "g" then a letter to go to a page ---------------- */
  function typing(t) { return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); }
  MC.ui.usePaletteKeys = function () {
    var cs = useState(false), chord = cs[0], setChord = cs[1];
    useEffect(function () {
      var timer = null, armed = false;
      function disarm() { armed = false; setChord(false); if (timer) { window.clearTimeout(timer); timer = null; } }
      function on(e) {
        if (e.defaultPrevented) return;
        var d = MC.uiStore.getState().drawer;
        var cmdK = (e.metaKey || e.ctrlKey) && !e.altKey && (e.key === 'k' || e.key === 'K');
        if (cmdK) {
          if (d && d !== 'search') return;
          e.preventDefault(); disarm(); setUi({ drawer: d === 'search' ? null : 'search' }); return;
        }
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (typing(e.target)) return;
        if (e.key === '/') { if (d && d !== 'search') return; e.preventDefault(); setUi({ drawer: 'search' }); return; }
        if (d) return;
        if (armed) {
          var g = K.gotoKey(String(e.key).toLowerCase()); disarm();
          if (g) { e.preventDefault(); goTo(g.route, null); }
          return;
        }
        if (e.key === 'g' || e.key === 'G') { armed = true; setChord(true); timer = window.setTimeout(disarm, 1500); return; }
        if (e.key === '?') { e.preventDefault(); openHelp({ tab: 'screen' }); return; }
        if (e.key === 'n' || e.key === 'N') { e.preventDefault(); setUi({ drawer: 'goal' }); }
      }
      document.addEventListener('keydown', on);
      return function () { document.removeEventListener('keydown', on); if (timer) window.clearTimeout(timer); };
    }, []);
    return chord;
  };
  // A small status line while the "g" key waits for the second key (input feedback, not a countdown).
  MC.ui.ChordHint = function ChordHint() {
    var cs = useState(false), on = cs[0], setOn = cs[1];
    useEffect(function () {
      function k(e) { if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'g' || e.key === 'G') && !typing(e.target) && !MC.uiStore.getState().drawer) { setOn(true); window.setTimeout(function () { setOn(false); }, 1500); } else setOn(false); }
      document.addEventListener('keydown', k, true);
      return function () { document.removeEventListener('keydown', k, true); };
    }, []);
    if (!on) return null;
    return html`<p className="pal-chord" role="status">Go to: ${K.GOTO.map(function (g) { return g.key.toUpperCase() + ' ' + g.label; }).join(', ')}</p>`;
  };

  /* ---------------- recents: pages and things you open, kept in this browser ---------------- */
  function visitKey(s, w) {
    var route = s.route, f = s.focus[route] || {}, label = (K.HELP[route] || {}).title || route, id = '', sub = 'Page', go = { route: route, focus: null };
    if (route === 'missions' && s.missionFocus) { var m = w && w.missions && w.missions.byId[s.missionFocus]; id = s.missionFocus; label = m ? String(m.goalText || m.title || 'Goal').slice(0, 60) : 'Goal'; sub = 'Goal'; go = { route: 'missions', focus: { id: id } }; }
    else if (route === 'campaigns' && f.mode === 'detail' && f.id) { var c = w && w.campaigns && w.campaigns.byId[f.id]; if (!c) return null; id = f.id; label = c.name; sub = 'Campaign'; go = { route: 'campaigns', focus: { mode: 'detail', id: id, tab: 'overview' } }; }
    else if (route === 'audiences' && f.segmentId) { var sg = w && w.segments && w.segments.byId[f.segmentId]; if (!sg) return null; id = f.segmentId; label = sg.name; sub = 'Audience'; go = { route: 'audiences', focus: { tab: 'segments', segmentId: id } }; }
    return { key: 'visit:' + route + ':' + id, label: label, sub: sub, kind: id ? 'object' : 'page', run: { go: go } };
  }
  MC.ui.startRecents = function () {
    var last = '';
    function visit() { try { var w = world(); if (!w) return; var v = visitKey(MC.uiStore.getState(), w); if (v && v.key !== last) { last = v.key; K.pushRecent(v); } } catch (e) { /* convenience only */ } }
    MC.uiStore.subscribe(visit);
    visit();
  };

  /* ---------------- deep links: the address always opens the view you are looking at ---------------- */
  /* QA G F16: only what the page is showing goes in the address. A campaign id left in the focus from an earlier detail page is not part of the list, calendar or board. */
  function addressFocus(route, f) {
    f = f || {};
    if (route === 'campaigns' && f.mode !== 'detail') { var o = {}; Object.keys(f).forEach(function (k) { o[k] = f[k]; }); o.id = null; o.tab = 'overview'; return o; }
    if (route === 'content' && f.tab && f.tab !== 'library') { var c = {}; Object.keys(f).forEach(function (k) { if (['type', 'view', 'layout', 'status', 'owner', 'show', 'q'].indexOf(k) < 0) c[k] = f[k]; }); return c; }   // the Library's filters belong to the Library tab
    return f;
  }
  MC.ui.startDeepLinks = function () {
    var timer = null;
    function write() {
      timer = null;
      try {
        if (/^#studio\//.test(window.location.hash || '')) return;   // a builder owns the address while it is open (MC.studio.linkOpen)
        var s = MC.uiStore.getState(), cur = K.splitHash(window.location.hash);
        var want = K.hashFor(s.route, cur.path, addressFocus(s.route, s.focus[s.route]), { open: s.drawer === 'help', tab: s.helpTab, term: s.helpTerm });
        var bare = '#' + (K.HASH_OF[s.route] || s.route);
        if (!window.location.hash && want === bare) return;      // a bare address stays bare until there is something to say
        if (want !== window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search + want);
      } catch (e) { /* no history */ }
    }
    MC.uiStore.subscribe(function () { if (timer) window.clearTimeout(timer); timer = window.setTimeout(write, 150); });
    timer = window.setTimeout(write, 700);   // once after load, so a restored address keeps its query
  };
})();
