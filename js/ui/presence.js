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
  MC.ui.PresenceStrip = function PresenceStrip() {
    var st = useState(0), set = st[1];
    MC.hooks.useSelect(function () { return MC.store.version(); });
    useEffect(function () { var f = function () { set(function (n) { return n + 1; }); }; return MC.threads ? MC.threads.subscribe(f) : undefined; }, []);
    useEffect(function () { schedule(); });
    var w = MC.store.getState(), list = [];
    try { list = MC.presence.now(w); } catch (e) { report(e); }
    return html`<section className="pz-now" aria-labelledby="pz-now-h" data-section="now">
      <h2 id="pz-now-h" className="pz-h">Right now</h2>
      ${list.length ? html`<ul className="pz-chips" aria-label="What the agents are doing now" tabIndex="0">${list.map(function (c) {
        var l = openLink(c), inner = html`<${Mark} id=${c.agentId} /><span className="pz-chip-t">${c.text}</span>`;
        return html`<li key=${c.id} className=${'pz-chip pz-' + c.kind} data-chip=${c.kind}>${l ? html`<a href=${l.href} onClick=${function (e) { e.preventDefault(); l.run(); }}>${inner}</a>` : html`<span className="pz-chip-in">${inner}</span>`}</li>`;
      })}</ul>` : html`<p className="pz-quiet">Nothing is being worked on this second. The team picks things up as soon as a goal or a send needs it.</p>`}
    </section>`;
  };
})();
