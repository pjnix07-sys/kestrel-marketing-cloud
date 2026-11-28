/* Marketing Cloud · Version history (D8, Phase 5 lane K). MC.views.History { kind, id, facet?, noFacet?, label?, limit? }.
   A timeline of changes to one campaign, journey, program, audience, offer, landing page, message or block, read from
   world.hist (js/core/history.js): who or which agent, when, what changed, a readable before and after, and Restore.
   Restore dispatches history/restore, which puts the earlier value back as a new logged change. History is never rewritten. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var DOT = '·';

  function h() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }

  function Change(p) {
    var c = p.c;
    return h`<div className="hx-change"><span className="hx-ck">${c.label}</span>
      <span className="hx-before"><span className="k-sr">Before: </span>${c.a}</span>
      <span className="hx-arrow" aria-hidden="true">→</span>
      <span className="hx-after"><span className="k-sr">After: </span>${c.b}</span></div>`;
  }

  function Row(p) {
    var React = R(), H = MC.history, e = p.e, w = p.w;
    var os = React.useState(false), open = os[0], setOpen = os[1];
    var cs = React.useState(false), ask = cs[0], setAsk = cs[1];
    var ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var who = H.who(e.by), agent = H.isAgent(e.by);
    var when = MC.fmt && MC.fmt.rel ? MC.fmt.rel(e.tick, w.meta.tick) : '';
    var Btn = MC.ui && MC.ui.Button;
    var can = H.canRestore(w, e);
    var later = can && !H.isLatest(w, e);
    function restore() {
      var r = MC.store.dispatch({ type: 'history/restore', payload: { id: e.id } });
      setAsk(false);
      if (r && r.ok) setMsg({ tone: 'good', text: 'Put back. It shows as a new change above.' });
      else setMsg({ tone: 'crit', text: (r && r.error) || 'That could not be put back.' });
    }
    return h`<li className=${cx('hx-row', agent && 'is-agent')}>
      <p className="hx-line"><b className="hx-who">${who}</b>${agent ? h`<span className="hx-tag">agent</span>` : null} ${H.line(e)}
        <span className="hx-when">${DOT} ${when}</span>${e.restoreOf ? h`<span className="hx-tag">restore</span>` : null}</p>
      ${e.note ? h`<p className="hx-note">“${e.note}”</p>` : null}
      <div className="hx-tools">
        ${e.changes && e.changes.length ? h`<button type="button" className="hx-link" aria-expanded=${open ? 'true' : 'false'} onClick=${function () { setOpen(!open); }}>${open ? 'Hide the change' : 'See the change'}</button>` : null}
        ${can && Btn && !ask ? h`<${Btn} kind="ghost" size="sm" onClick=${function () { setAsk(true); setMsg(null); }}>Restore the version before this<//>` : null}
      </div>
      ${open ? h`<div className="hx-diff">${e.changes.map(function (c, i) { return h`<${Change} key=${i} c=${c} />`; })}</div>` : null}
      ${ask ? h`<div className="hx-confirm" role="group" aria-label="Confirm restore">
        <p>Put this back to how it was before “${H.line(e)}”? ${later ? 'Later changes to it will be replaced. ' : ''}This is saved as a new change, so nothing is lost.</p>
        <span className="hx-btns">${Btn ? h`<${Btn} kind="primary" size="sm" onClick=${restore}>Restore<//><${Btn} kind="ghost" size="sm" onClick=${function () { setAsk(false); }}>Cancel<//>` : null}</span></div>` : null}
      ${msg ? h`<p className=${'hx-msg is-' + msg.tone} role=${msg.tone === 'crit' ? 'alert' : 'status'}>${msg.text}</p>` : null}
    </li>`;
  }

  function History(p) {
    var React = R(), H = MC.history, Details = MC.ui && MC.ui.Details;
    var hist = MC.hooks.useSelect(function (w) { return w ? w.hist : null; });
    var ent = MC.hooks.useSelect(function (w) { return w ? H.entity(w, p.kind, p.id) : null; });
    var lm = React.useState(8), limit = lm[0], setLimit = lm[1];
    var w = MC.store.getState();
    if (!w || !H) return null;
    var all = H.timeline(w, p.kind, p.id, { facet: p.facet, noFacet: p.noFacet });
    var real = all.filter(function (x) { return !x.synthetic; }).length;
    var shown = all.slice(0, limit);
    var summary = (p.label || 'Version history') + (real ? ' (' + plural(real, 'change') + ')' : '');
    var body = h`<div className="hx" data-hist=${p.kind + ':' + p.id}>
      ${all.length ? h`<ol className="hx-list">${shown.map(function (e) { return h`<${Row} key=${e.id} e=${e} w=${w} />`; })}</ol>`
        : h`<p className="hx-empty">No changes recorded yet. Edits, and what agents change, show up here with a way back.</p>`}
      ${all.length > limit ? h`<button type="button" className="hx-link" onClick=${function () { setLimit(limit + 12); }}>${'Show ' + Math.min(12, all.length - limit) + ' more'}</button>` : null}
    </div>`;
    if (p.bare || !Details) return body;
    return h`<${Details} id=${'hx-' + p.kind + '-' + p.id + (p.facet ? '-' + p.facet : '')} summary=${summary}>${body}<//>`;
  }
  MC.views.History = History;
})();
