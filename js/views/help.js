/* Marketing Cloud - Help (Phase 7, lane N1: D16, F25): MC.help.
   Panel      the Help drawer: this screen (what it is for, its three main jobs), keyboard shortcuts (the same list the palette shows),
              glossary, guided walkthroughs per role, and the getting-started checklist. Opens with "?", from the rail's Help button, or
              from the palette. Same place on every page (WCAG 3.2.6).
   Term       <Term id="lift">lift</Term>: a word with its plain-language popover (hover, focus or tap).
   autoLink   puts a small "What is X?" mark after the FIRST use of each glossary term on the page, without rewriting any view's markup
              (the mark is inserted beside the text node, never inside it, so React's own text updates stay safe).
   Checklist  connect, import, brand, first goal, first launch: each ticks when the data exists (MC.commands.checklist), with progress.
   Data and logic live in js/core/commands.js and js/core/glossary.js. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var H = MC.help = MC.help || {};
  var React = window.React, useState = React.useState, useEffect = React.useEffect, useRef = React.useRef;
  var html = MC.html || (window.htm && window.htm.bind(React.createElement));
  var K = MC.commands, G = MC.glossary;
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function ui(n) { var c = MC.ui && MC.ui[n]; return typeof c === 'function' ? c : null; }
  function setUi(p) { MC.uiStore.set(p); }
  function world() { return MC.store && MC.store.getState ? MC.store.getState() : null; }
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } }
  function goTo(route, focus, scroll) { if (MC.ui && MC.ui.goTo) MC.ui.goTo(route, focus, scroll); }

  /* ---------------- glossary popover (plain DOM: marks live beside text React owns) ---------------- */
  var pop = null, popFor = null;
  function closePop() { if (pop && pop.parentNode) pop.parentNode.removeChild(pop); if (popFor) popFor.setAttribute('aria-expanded', 'false'); pop = null; popFor = null; }
  function openPop(anchor, id) {
    var e = G.get(id); if (!e) return;
    if (popFor === anchor) { closePop(); return; }
    closePop();
    var d = document.createElement('div');
    d.className = 'gl-pop'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', e.term); d.id = 'gl-pop';
    var h = document.createElement('p'); h.className = 'gl-pop-t'; h.textContent = e.term; d.appendChild(h);
    var p = document.createElement('p'); p.className = 'gl-pop-s'; p.textContent = e.short; d.appendChild(p);
    if (e.more) { var m = document.createElement('p'); m.className = 'gl-pop-m'; m.textContent = e.more; d.appendChild(m); }
    var a = document.createElement('button'); a.type = 'button'; a.className = 'gl-pop-more'; a.textContent = 'Open in the glossary';
    a.addEventListener('click', function () { closePop(); setUi({ drawer: 'help', helpTab: 'glossary', helpTerm: id }); });
    d.appendChild(a);
    document.body.appendChild(d);
    var r = anchor.getBoundingClientRect(), w = d.offsetWidth, left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left)), top = r.bottom + 6;
    if (top + d.offsetHeight > window.innerHeight - 8) top = Math.max(8, r.top - d.offsetHeight - 6);
    d.style.left = left + 'px'; d.style.top = top + 'px';
    anchor.setAttribute('aria-expanded', 'true'); anchor.setAttribute('aria-controls', 'gl-pop');
    pop = d; popFor = anchor;
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && pop) { var f = popFor; closePop(); if (f && f.focus) f.focus(); } }, true);
  document.addEventListener('pointerdown', function (e) { if (pop && !pop.contains(e.target) && e.target !== popFor && !(popFor && popFor.contains(e.target))) closePop(); }, true);
  document.addEventListener('focusin', function (e) { if (pop && !pop.contains(e.target) && e.target !== popFor) closePop(); });

  function makeMark(id, text) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'gl-mark'; b.setAttribute('data-gl', id); b.setAttribute('data-gl-text', text);
    b.setAttribute('aria-label', 'What is ' + text + '?'); b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-expanded', 'false');
    b.textContent = '?';
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openPop(b, id); });
    return b;
  }
  // <Term id="lift">lift</Term>: explicit use inside a view.
  H.Term = function Term(p) {
    var st = useState(false), on = st[0], setOn = st[1], ref = useRef(null);
    var e = G.get(p.id);
    if (!e) return html`<span>${p.children}</span>`;
    return html`<span className="gl-term"><span>${p.children || e.term}</span>
      <button type="button" ref=${ref} className="gl-mark" aria-label=${'What is ' + e.term + '?'} aria-haspopup="dialog" aria-expanded=${on ? 'true' : 'false'}
        onClick=${function () { openPop(ref.current, p.id); setOn(!on); }}>?</button></span>`;
  };

  var SKIP = 'button, a, label, summary, input, textarea, select, option, kbd, code, pre, script, style, svg, h1, h2, [contenteditable], [data-no-glossary], .gl-mark, .gl-pop, .k-drawer, .k-toasts, .app-search-layer, .rail, .bbar, nav, [role="dialog"], [role="tab"], [role="tablist"], [role="listbox"], [role="combobox"]';
  var MAX_MARKS = 12;
  function scan(root) {
    if (!root || !G) return;
    // drop marks whose text is gone
    Array.prototype.slice.call(root.querySelectorAll('.gl-mark[data-gl]')).forEach(function (m) {
      var prev = m.previousSibling, t = m.getAttribute('data-gl-text');
      if (!prev || prev.nodeType !== 3 || prev.nodeValue.toLowerCase().indexOf(String(t).toLowerCase()) < 0) { if (m === popFor) closePop(); m.parentNode.removeChild(m); }
    });
    var have = {}, n = 0;
    Array.prototype.forEach.call(root.querySelectorAll('.gl-mark[data-gl]'), function (m) { have[m.getAttribute('data-gl')] = 1; n++; });
    if (n >= MAX_MARKS) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: function (node) {
      if (!node.nodeValue || node.nodeValue.length < 4) return NodeFilter.FILTER_REJECT;
      var el = node.parentElement;
      if (!el || el.closest(SKIP)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    } });
    var node, hits = [];
    while ((node = walker.nextNode()) && n + hits.length < MAX_MARKS) {
      var found = G.scan(node.nodeValue, { strict: true });
      for (var i = 0; i < found.length; i++) {
        var f = found[i];
        if (have[f.id]) continue;
        var nx = node.nextSibling;
        if (nx && nx.nodeType === 1 && nx.classList && nx.classList.contains('gl-mark')) continue;
        var cs = window.getComputedStyle(node.parentElement);
        if (cs.display === 'flex' || cs.display === 'grid' || cs.display === 'inline-flex' || cs.display === 'inline-grid') continue;
        have[f.id] = 1; hits.push({ node: node, id: f.id, text: f.text });
        break;
      }
    }
    hits.forEach(function (h) { if (h.node.parentNode) h.node.parentNode.insertBefore(makeMark(h.id, h.text), h.node.nextSibling); });
  }
  H.scan = scan;
  // Watches the page content and links the first use of each term. One scan per quiet moment; never while someone is typing in a field.
  H.autoLink = function (rootId) {
    var timer = null, mo = null;
    function later() { if (timer) return; timer = window.setTimeout(function () { timer = null; var a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return; try { scan(document.getElementById(rootId)); } catch (e) { if (window.console) console.error(e); } }, 350); }
    function attach() {
      var el = document.getElementById(rootId);
      if (!el) { window.setTimeout(attach, 400); return; }
      mo = new MutationObserver(function (list) { if (list.some(function (r) { return !(r.target && r.target.closest && r.target.closest('.gl-pop')); })) later(); });
      mo.observe(el, { childList: true, subtree: true, characterData: true });
      later();
    }
    attach();
  };

  /* ---------------- getting-started checklist ---------------- */
  function useChecklist() {
    var w = MC.hooks.useSelect(function (x) { return x; });
    var senders = 0; try { senders = (MC.real && MC.real.state && MC.real.state.senders || []).length; } catch (e) { senders = 0; }
    return w ? K.checklist(w, { senders: senders }) : null;
  }
  H.Checklist = function Checklist(p) {
    var cl = useChecklist(), Btn = ui('Button');
    if (!cl) return null;
    return html`<section className="hp-check" aria-labelledby="hp-check-h" id="hp-checklist">
      <h3 id="hp-check-h" className="hp-h">Getting started <span className="hp-prog num" role="status">${cl.done} of ${cl.total} done</span></h3>
      <div className="hp-bar" role="progressbar" aria-valuemin="0" aria-valuemax=${cl.total} aria-valuenow=${cl.done} aria-label="Getting started progress"><span style=${{ width: (100 * cl.done / cl.total) + '%' }}></span></div>
      <ol className="hp-steps">
        ${cl.items.map(function (it) {
          return html`<li key=${it.id} className=${cx('hp-step', (it.done || it.waived) && 'is-done')} data-step=${it.id}>
            <span className="hp-tick" aria-hidden="true">${it.done ? 'Done' : it.waived ? 'Skipped' : ''}</span>
            <span className="hp-step-b"><strong>${it.label}</strong><span className="hp-step-s">${it.done ? 'Done.' : it.waived ? 'Skipped.' : it.why}</span></span>
            <span className="hp-step-a">
              ${!it.done && !it.waived ? html`<${Btn} kind="secondary" size="sm" onClick=${function () { setUi({ drawer: null }); goTo(it.go.route, it.go.focus); }}>Open<//>
                <button type="button" className="hp-link" onClick=${function () { dispatch('help/setup', { waive: { id: it.id, on: true } }); }}>Skip</button>` : null}
              ${it.waived && !it.done ? html`<button type="button" className="hp-link" onClick=${function () { dispatch('help/setup', { waive: { id: it.id, on: false } }); }}>Restore</button>` : null}
            </span></li>`;
        })}
      </ol>
      ${p && p.hideable ? html`<button type="button" className="hp-link" onClick=${function () { dispatch('help/setup', { dismissed: true }); }}>Hide the checklist</button>` : null}
      ${cl.dismissed && !(p && p.hideable) ? html`<button type="button" className="hp-link" onClick=${function () { dispatch('help/setup', { dismissed: false }); }}>Show it on Home again</button>` : null}
    </section>`;
  };
  // One line on Home until the checklist is complete or hidden; the full list is in Help.
  H.HomeChecklist = function HomeChecklist() {
    var cl = useChecklist(), Btn = ui('Button');
    if (!cl || cl.dismissed || cl.complete || cl.done >= 3) return null;   // P8-A: gone after three steps; Help keeps the list
    var next = cl.items.filter(function (i) { return !i.done && !i.waived; })[0];
    return html`<section className="hp-home" aria-label="Getting started" id="hp-home">
      <p className="hp-home-t"><strong>Getting started: ${cl.done} of ${cl.total} done.</strong> Next: ${next ? next.label.toLowerCase() : ''}.</p>
      <span className="hp-home-a"><${Btn} kind="secondary" size="sm" onClick=${function () { setUi({ drawer: 'help', helpTab: 'start' }); }}>See the steps<//>
        <button type="button" className="hp-link" onClick=${function () { dispatch('help/setup', { dismissed: true }); }}>Hide</button></span>
    </section>`;
  };

  /* ---------------- the panel ---------------- */
  var TABS = [{ id: 'screen', label: 'This screen' }, { id: 'shortcuts', label: 'Shortcuts' }, { id: 'glossary', label: 'Glossary' }, { id: 'walk', label: 'Walkthroughs' }, { id: 'start', label: 'Getting started' }];
  function Kbd(p) { return html`<kbd className="app-kbd hp-kbd">${p.children}</kbd>`; }

  function ScreenTab() {
    var route = MC.hooks.useUi(function (s) { return s.route; }), Btn = ui('Button');
    var h = K.HELP[route] || K.HELP.home;
    function run(j) {
      setUi({ drawer: null });
      if (j.act === 'new-goal') setUi({ drawer: 'goal' });
      else if (j.act && j.act.indexOf('palette:') === 0) setUi({ drawer: 'search', paletteQuery: j.act.slice(8) });
      else if (j.go) goTo(j.go.route, j.go.focus || null, j.go.scroll);
    }
    return html`<div className="hp-tab">
      <h3 className="hp-h">${h.title}</h3>
      <p className="hp-lead">${h.purpose}</p>
      <h4 className="hp-h2">Three things to do here</h4>
      <ol className="hp-jobs">${h.jobs.map(function (j, i) { return html`<li key=${i}><span>${j.text}</span> <button type="button" className="hp-link" onClick=${function () { run(j); }}>Show me</button></li>`; })}</ol>
      ${h.terms && h.terms.length ? html`<h4 className="hp-h2">Words used on this screen</h4>
        <ul className="hp-chips">${h.terms.map(function (id) { var e = G.get(id); return e ? html`<li key=${id}><button type="button" className="hp-chip" onClick=${function () { setUi({ helpTab: 'glossary', helpTerm: id }); }}>${e.term}</button></li>` : null; })}</ul>` : null}
      <p className="hp-note">Anything you type in the palette that is not a command goes to the Planner. Press <${Kbd}>Ctrl K<//> or <${Kbd}>/<//> to open it.</p>
    </div>`;
  }
  function ShortcutsTab() {
    var groups = [], by = {};
    K.SHORTCUTS.forEach(function (s) { if (!by[s.group]) { by[s.group] = []; groups.push(s.group); } by[s.group].push(s); });
    return html`<div className="hp-tab">
      <p className="hp-lead">The same list the palette shows beside each action. Shortcuts that are a single letter do nothing while you are typing in a field.</p>
      ${groups.map(function (g) {
        return html`<section key=${g} aria-label=${g}><h3 className="hp-h2">${g}</h3>
          <dl className="hp-keys">${by[g].map(function (s) {
            return html`<div key=${s.id}><dt>${s.keys.map(function (k, i) { return html`<span key=${i}>${i ? ' or ' : ''}${k.split(' then ').map(function (x, j) { return html`<span key=${j}>${j ? ' then ' : ''}<${Kbd}>${x}<//></span>`; })}</span>`; })}</dt><dd>${s.text}</dd></div>`;
          })}</dl></section>`;
      })}
    </div>`;
  }
  function GlossaryTab() {
    var term = MC.hooks.useUi(function (s) { return s.helpTerm; });
    var qs = useState(''), q = qs[0], setQ = qs[1];
    var all = G.list().sort(function (a, b) { return a.term < b.term ? -1 : 1; });
    var shown = all.filter(function (e) { return !q.trim() || (e.term + ' ' + e.aka.join(' ') + ' ' + e.short).toLowerCase().indexOf(q.trim().toLowerCase()) >= 0; });
    useEffect(function () { if (term) { var el = document.getElementById('hp-term-' + term); if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ignore */ } } } }, [term]);
    return html`<div className="hp-tab">
      <label className="k-label" htmlFor="hp-gl-q">Find a word</label>
      <input id="hp-gl-q" className="k-input" type="search" value=${q} placeholder="lift, holdout, cap" onChange=${function (e) { setQ(e.target.value); }} />
      <p className="hp-note" role="status">${shown.length} ${shown.length === 1 ? 'word' : 'words'}</p>
      <dl className="hp-gl">${shown.map(function (e) {
        return html`<div key=${e.id} id=${'hp-term-' + e.id} className=${cx('hp-gl-i', term === e.id && 'is-on')}><dt>${e.term}</dt><dd>${e.short}${e.more ? ' ' + e.more : ''}
          ${e.see && e.see.length ? html`<span className="hp-see"> See also: ${e.see.map(function (id, i) { var x = G.get(id); return x ? html`<span key=${id}>${i ? ', ' : ''}<button type="button" className="hp-link" onClick=${function () { setUi({ helpTerm: id }); }}>${x.term}</button></span>` : null; })}</span>` : null}</dd></div>`;
      })}</dl>
    </div>`;
  }
  function WalkTab() {
    var who = MC.hooks.useUi(function (s) { return s.persona || 'admin'; });
    var w = MC.hooks.useSelect(function (x) { return x; });
    var rs = useState(null), pick = rs[0], setPick = rs[1], Btn = ui('Button');
    var role = pick || K.ROLE_OF_PERSONA[who] || 'cmo', W = K.WALKTHROUGHS[role], pr = K.walkProgress(w, role);
    function doStep(s) {
      dispatch('help/walk', { role: role, step: s.id });
      setUi({ drawer: null });
      if (s.act && s.act.indexOf('palette:') === 0) setUi({ drawer: 'search', paletteQuery: s.act.slice(8) });
      else if (s.go) goTo(s.go.route, s.go.focus || null);
    }
    return html`<div className="hp-tab">
      <p className="hp-lead">Pick the work you do. Each step opens the real screen. Your progress is saved with the workspace.</p>
      <div className="hp-roles" role="group" aria-label="Walkthrough for">${Object.keys(K.WALKTHROUGHS).map(function (id) {
        var x = K.WALKTHROUGHS[id]; return html`<button key=${id} type="button" className=${cx('hp-chip', id === role && 'is-on')} aria-pressed=${id === role ? 'true' : 'false'} onClick=${function () { setPick(id); }}>${x.role}</button>`;
      })}</div>
      <h3 className="hp-h">${W.title} <span className="hp-prog num" role="status">${pr.done.length} of ${pr.total}</span></h3>
      <ol className="hp-walk">${W.steps.map(function (s) {
        var done = pr.done.indexOf(s.id) >= 0;
        return html`<li key=${s.id} className=${cx('hp-step', done && 'is-done')}><span className="hp-tick" aria-hidden="true">${done ? 'Done' : ''}</span>
          <span className="hp-step-b"><strong>${s.title}</strong><span className="hp-step-s">${s.text}</span></span>
          <span className="hp-step-a"><${Btn} kind=${done ? 'ghost' : 'secondary'} size="sm" onClick=${function () { doStep(s); }}>${done ? 'Open again' : 'Show me'}<//></span></li>`;
      })}</ol>
      ${pr.done.length ? html`<button type="button" className="hp-link" onClick=${function () { dispatch('help/walk', { role: role, reset: true }); }}>Start this walkthrough again</button>` : null}
    </div>`;
  }

  /* P8-G (HELP-1): Help is one scroll, not five tabs: on this screen (its three jobs), Try this (buttons that do it), the glossary with search, the
     getting-started checklist, walkthroughs and the keyboard shortcuts at the bottom. helpTab and helpTerm still say where to scroll to. */
  function TryThis() {
    var route = MC.hooks.useUi(function (s) { return s.route; }), Btn = ui('Button');
    var h = K.HELP[route] || K.HELP.home;
    function run(j) {
      setUi({ drawer: null });
      if (j.act === 'new-goal') setUi({ drawer: 'goal' });
      else if (j.act && j.act.indexOf('palette:') === 0) setUi({ drawer: 'search', paletteQuery: j.act.slice(8) });
      else if (j.go) goTo(j.go.route, j.go.focus || null, j.go.scroll);
    }
    return html`<section className="hp-sec" id="hp-sec-screen" aria-labelledby="hp-screen-h">
      <h3 className="hp-h" id="hp-screen-h">On this screen: ${h.title}</h3>
      <p className="hp-lead">${h.purpose}</p>
      <h4 className="hp-h2">Try this</h4>
      <ol className="hp-jobs" id="hp-try">${h.jobs.map(function (j, i) { return html`<li key=${i}><span>${j.text}</span> ${Btn ? html`<${Btn} kind="secondary" size="sm" className="hp-try" onClick=${function () { run(j); }}>Do it<//>` : html`<button type="button" className="hp-link hp-try" onClick=${function () { run(j); }}>Do it</button>`}</li>`; })}</ol>
      ${h.terms && h.terms.length ? html`<ul className="hp-chips" aria-label="Words used on this screen">${h.terms.map(function (id) { var e = G.get(id); return e ? html`<li key=${id}><button type="button" className="hp-chip" onClick=${function () { setUi({ helpTerm: id }); var el = document.getElementById('hp-term-' + id); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); }}>${e.term}</button></li>` : null; })}</ul>` : null}
      <p className="hp-note">Anything you type in the palette that is not a command goes to the Planner. Press <${Kbd}>Ctrl K<//> or <${Kbd}>/<//> to open it.</p>
    </section>`;
  }
  H.Panel = function Panel() {
    var tab = MC.hooks.useUi(function (s) { return s.helpTab || 'screen'; }), term = MC.hooks.useUi(function (s) { return s.helpTerm; }), D = ui('Details');
    useEffect(function () {
      var id = { shortcuts: 'hp-sec-keys', glossary: 'hp-sec-gl', walk: 'hp-sec-walk', start: 'hp-sec-start' }[tab];
      if (!id) return;
      var t = window.setTimeout(function () { var el = document.getElementById(id); if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: 'start' }); } catch (e) { /* ignore */ } } }, 60);
      return function () { window.clearTimeout(t); };
    }, [tab, term]);
    return html`<div className="hp" id="help-panel">
      <div className="hp-body hp-scroll" id="hp-body">
        <${TryThis} />
        <section className="hp-sec" id="hp-sec-start" aria-label="Getting started"><${H.Checklist} hideable=${true} /></section>
        <section className="hp-sec" id="hp-sec-gl" aria-labelledby="hp-gl-h"><h3 className="hp-h" id="hp-gl-h">Words</h3><${GlossaryTab} /></section>
        <section className="hp-sec" id="hp-sec-keys" aria-labelledby="hp-keys-h"><h3 className="hp-h" id="hp-keys-h">Keyboard shortcuts</h3><${ShortcutsTab} /></section>
        <section className="hp-sec" id="hp-sec-walk" aria-label="Walkthroughs">${D ? html`<${D} id="hp-walk-d" summary="Walkthroughs by role" open=${tab === 'walk' ? true : null}><${WalkTab} /><//>` : html`<${WalkTab} />`}</section>
      </div>
    </div>`;
  };
  MC.views.help = H.Panel;
})();
