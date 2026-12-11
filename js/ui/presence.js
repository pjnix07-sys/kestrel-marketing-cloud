/* Marketing Cloud - the "Right now" strip on Home (Lane U): MC.ui.PresenceStrip. One line of chips, one per thing an agent is really doing this moment
   (MC.presence.now): role mark, a plain verb phrase, a link to the goal, campaign or thread. Nothing here is animated or staged; the chips come and go as the
   engine's own state changes. Also keeps hand-offs in their threads (MC.presence.sync), once per change of the world. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.ui = MC.ui || {};
  var React = window.React, html = MC.html;
  if (!React || !html) return;
  var useEffect = React.useEffect, useState = React.useState;
  function report(e) { if (window.console && console.error) console.error(e); }
  function go(route, focus) { if (MC.nav && MC.nav.go) MC.nav.go(route, focus); }
  function Mark(p) { var C = MC.ui.AgentMark; return C ? html`<${C} id=${p.id} size=${14} />` : null; }

  // hand-offs: derived from the log, written once each (thread/handoff). Runs after the store settles, never inside a dispatch.
  var queued = false;
  function schedule() {
    if (queued) return; queued = true;
    setTimeout(function () { queued = false; try { MC.presence.sync(); } catch (e) { report(e); } }, 0);
  }
  var wired = false;
  function wire() { if (wired || !MC.store || !MC.store.subscribe || !MC.presence) return; wired = true; MC.store.subscribe(schedule); schedule(); }
  wire(); if (!wired) window.addEventListener('load', wire);

  function openLink(c) {
    var l = c.link || {};
    if (l.route) return { href: '#' + l.route + (typeof l.focus === 'string' ? '/' + encodeURIComponent(l.focus) : ''), run: function () { go(l.route, l.focus); } };
    if (l.pane === 'home') return { href: '#home', run: function () { if (MC.ui.companion) MC.ui.companion.setOpen('home', true); } };
    return null;
  }
  function usePhone() {
    var mq = window.matchMedia ? window.matchMedia('(max-width: 599.98px)') : null, st = useState(mq ? mq.matches : false);
    useEffect(function () { if (!mq) return undefined; var f = function () { st[1](mq.matches); }; if (mq.addEventListener) mq.addEventListener('change', f); else mq.addListener(f); return function () { if (mq.removeEventListener) mq.removeEventListener('change', f); else mq.removeListener(f); }; }, []);
    return st[0];
  }
  MC.ui.PresenceStrip = function PresenceStrip() {
    var st = useState(0), set = st[1];
    MC.hooks.useSelect(function () { return MC.store.version(); });
    useEffect(function () { var f = function () { set(function (n) { return n + 1; }); }; return MC.threads ? MC.threads.subscribe(f) : undefined; }, []);
    useEffect(function () { schedule(); });
    var w = MC.store.getState(), list = [];
    try { list = MC.presence.now(w); } catch (e) { report(e); }
    /* Round 7 lane I: on a phone the chips collapse to one line ("3 agents working"); a tap opens them */
    var ph = usePhone(), ex = useState(false), expanded = ex[0], setExpanded = ex[1], fold = ph && list.length > 1, shown = !fold || expanded;
    var who = {}; list.forEach(function (c) { who[c.agentId || c.id] = 1; });
    var nWho = Math.max(1, Object.keys(who).length);
    return html`<section className=${'pz-now' + (fold ? ' is-fold' : '')} aria-labelledby="pz-now-h" data-section="now">
      <h2 id="pz-now-h" className="pz-h">Right now</h2>
      ${fold ? html`<button type="button" className="pz-fold" id="pz-fold" aria-expanded=${expanded ? 'true' : 'false'} aria-controls="pz-chips" onClick=${function () { setExpanded(!expanded); }}><span>${nWho + (nWho === 1 ? ' agent' : ' agents') + ' working'}</span><span className="pz-fold-a">${expanded ? 'Hide' : 'Show'}</span></button>` : null}
      ${list.length && shown ? html`<ul className="pz-chips" id="pz-chips" aria-label="What the agents are doing now" tabIndex="0">${list.map(function (c) {
        var l = openLink(c), inner = html`<${Mark} id=${c.agentId} /><span className="pz-chip-t">${c.text}</span>`;
        return html`<li key=${c.id} className=${'pz-chip pz-' + c.kind} data-chip=${c.kind}>${l ? html`<a href=${l.href} onClick=${function (e) { e.preventDefault(); l.run(); }}>${inner}</a>` : html`<span className="pz-chip-in">${inner}</span>`}</li>`;
      })}</ul>` : list.length ? null : html`<p className="pz-quiet">Nothing is being worked on this second. The team picks things up as soon as a goal or a send needs it.</p>`}
    </section>`;
  };
})();
