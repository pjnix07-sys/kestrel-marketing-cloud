/* Marketing Cloud · Content review (Phase 5 lane K). One queue, shown in Approvals next to agent proposals.
   MC.views.ReviewQueue: every message and block waiting for review, with approve and request changes (a reason is required).
   MC.views.ReviewThread { messageId }: threaded, logged comments on a message, used in Compose and in the queue.
   Claims nobody has approved go to Legal: only the Legal and brand approver (or an admin) can approve them. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var DOT = '·';

  function h() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function persona() { try { return MC.uiStore.getState().persona || 'admin'; } catch (e) { return 'admin'; } }
  function dispatch(type, payload) { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; }
  function rel(w, t) { return MC.fmt && MC.fmt.rel ? MC.fmt.rel(t, w.meta.tick) : ''; }

  function anchorText(w, id) {
    var b = MC.content && MC.content.block(w, id);
    return b ? (MC.content.KIND_LABEL[b.kind] || 'block').toLowerCase() + ' “' + MC.content.textOf(b).slice(0, 48) + '”' : 'a block that was removed';
  }

  // What changed since this person last looked (their last comment or decision), as a short list with before and after.
  function Since(p) {
    var H = MC.history, who = persona(), m = p.m, w = p.w;
    var seen = H.lastSeen(m, who);
    if (seen === null || seen >= m.ver) return null;
    var list = H.changedSince(w, m, seen);
    if (!list.length) return null;
    return h`<div className="rv-since" role="group" aria-label="Changed since you looked">
      <p className="rv-since-h"><b>Changed since you looked</b> ${DOT} version ${seen} to ${m.ver}</p>
      <ul className="rv-since-l">${list.map(function (x, i) {
        return h`<li key=${i}>${H.who(x.by)} ${x.what} <span className="rv-cmeta">${DOT} ${rel(w, x.tick)}</span>
          ${x.diff ? h`<span className="hx-change rv-sd"><span className="hx-before">${x.diff.a}</span><span className="hx-arrow" aria-hidden="true">→</span><span className="hx-after">${x.diff.b}</span></span>` : null}</li>`;
      })}</ul></div>`;
  }

  function Comment(p) {
    var c = p.c, H = MC.history, w = p.w, Btn = MC.ui && MC.ui.Button;
    var rs = R().useState(false), replying = rs[0], setReplying = rs[1];
    var ts = R().useState(''), txt = ts[0], setTxt = ts[1];
    var es = R().useState(null), err = es[0], setErr = es[1];
    function send() {
      var r = dispatch('message/comment', { id: p.messageId, text: txt, parent: c.id });
      if (r.ok) { setTxt(''); setReplying(false); setErr(null); } else setErr(r.error);
    }
    function resolve() { var r = dispatch('message/resolveComment', { id: p.messageId, commentId: c.id, resolved: !c.resolved }); if (!r.ok) setErr(r.error); }
    return h`<li className=${cx('rv-c', c.parent && 'is-reply', c.resolved && 'is-resolved')}>
      <p className="rv-cmeta"><b>${H.who(c.by)}</b> ${DOT} ${rel(w, c.tick)}${c.resolved ? ' ' + DOT + ' resolved' : ''}</p>
      ${c.anchor ? h`<p className="rv-anchor">On ${anchorText(w, c.anchor)}</p>` : null}
      <p className="rv-text">${c.text}</p>
      ${!c.parent && Btn ? h`<span className="rv-ctools">
        <${Btn} kind="ghost" size="sm" onClick=${function () { setReplying(!replying); }}>Reply<//>
        <${Btn} kind="ghost" size="sm" onClick=${resolve}>${c.resolved ? 'Reopen' : 'Resolve'}<//></span>` : null}
      ${replying ? h`<div className="rv-new"><label className="k-sr" htmlFor=${'rv-r-' + c.id}>Your reply</label>
        <textarea id=${'rv-r-' + c.id} className="rv-input" value=${txt} maxLength="600" onChange=${function (e) { setTxt(e.target.value); }} />
        <span className="rv-actions">${Btn ? h`<${Btn} kind="primary" size="sm" disabled=${!txt.trim()} onClick=${send}>Reply<//>` : null}</span></div>` : null}
      ${err ? h`<p className="rv-msg is-crit" role="alert">${err}</p>` : null}
    </li>`;
  }

  function ReviewThread(p) {
    var H = MC.history, Btn = MC.ui && MC.ui.Button;
    var m = MC.hooks.useSelect(function (w) { return w && MC.content ? MC.content.message(w, p.messageId) : null; });
    var ts = R().useState(''), txt = ts[0], setTxt = ts[1];
    var es = R().useState(null), err = es[0], setErr = es[1];
    var w = MC.store.getState();
    if (!m || !w) return null;
    var thread = H.thread(m), as = R().useState(''), anchor = as[0], setAnchor = as[1];
    var blocks = MC.content.blockIdsOf(m).map(function (id) { return MC.content.block(w, id); }).filter(Boolean);
    function send() {
      var r = dispatch('message/comment', { id: m.id, text: txt, anchor: anchor || undefined });
      if (r.ok) { setTxt(''); setErr(null); } else setErr(r.error);
    }
    var can = MC.catalog.can(persona(), 'submit') || MC.catalog.can(persona(), 'review');
    return h`<div className="rv-thread-wrap">
      ${m.review === 'approved' && m.approvedVer !== undefined ? h`<p className=${cx('rv-hint', H.staleApproval(m) && 'rv-stale')}>${H.staleApproval(m)
        ? 'Approved at version ' + m.approvedVer + ', then edited. It is on version ' + m.ver + ' and needs review again.' : 'Approved at version ' + m.approvedVer + '.'}</p>` : null}
      <${Since} m=${m} w=${w} />
      ${thread.length ? h`<ul className="rv-thread" aria-label="Comments">${thread.map(function (c) { return h`<${Comment} key=${c.id} c=${c} w=${w} messageId=${m.id} />`; })}</ul>`
        : h`<p className="rv-empty">No comments yet.</p>`}
      ${can ? h`<div className="rv-new"><label className="k-sr" htmlFor=${'rv-new-' + m.id}>Add a comment</label>
        <label className="rv-hint" htmlFor=${'rv-an-' + m.id}>About</label>
        <select id=${'rv-an-' + m.id} className="k-select" value=${anchor} onChange=${function (e) { setAnchor(e.target.value); }}>
          <option value="">The whole message</option>${blocks.map(function (b) { return h`<option key=${b.id} value=${b.id}>${anchorText(w, b.id)}</option>`; })}</select>
        <textarea id=${'rv-new-' + m.id} className="rv-input" placeholder="Add a comment" value=${txt} maxLength="600" onChange=${function (e) { setTxt(e.target.value); }} />
        <span className="rv-actions">${Btn ? h`<${Btn} kind="secondary" size="sm" disabled=${!txt.trim()} onClick=${send}>Comment<//>` : null}</span></div>`
        : h`<p className="rv-hint">Your role can read comments but not add them.</p>`}
      ${err ? h`<p className="rv-msg is-crit" role="alert">${err}</p>` : null}
    </div>`;
  }

  function Card(p) {
    var it = p.it, H = MC.history, Btn = MC.ui && MC.ui.Button, w = p.w;
    var os = R().useState(false), open = os[0], setOpen = os[1];
    var ns = R().useState(null), mode = ns[0], setMode = ns[1];   // null | 'changes'
    var ts = R().useState(''), note = ts[0], setNote = ts[1];
    var ms = R().useState(null), msg = ms[0], setMsg = ms[1];
    var who = persona();
    var canReview = H.canReview(who), canLegal = MC.catalog.can(who, 'legal');
    var blocked = it.legal && !canLegal;
    var setType = it.kind === 'message' ? 'message/setReview' : 'block/setReview';
    function decide(state) {
      var r = dispatch(setType, { id: it.id, review: state, note: note.trim() || undefined });
      if (!r.ok) setMsg({ tone: 'crit', text: r.error }); else { setMode(null); setNote(''); }
    }
    function openIt() {
      try { MC.uiStore.set({ drawer: null }); } catch (e) { /* noop */ }
      if (MC.nav && MC.nav.go) MC.nav.go('content', it.kind === 'message' ? { messageId: it.id } : { blockId: it.id });
    }
    var last = it.kind === 'message' ? (function () { var m = MC.content.message(w, it.id), th = m ? H.thread(m) : []; return th.length ? th[th.length - 1] : null; })() : null;
    return h`<li className="rv-card" data-review=${it.id}>
      <p className="rv-from">${(it.kind === 'message' ? 'Message' : (MC.content.KIND_LABEL[it.blockKind] || 'Block'))} ${DOT} sent by ${H.who(it.by)} ${DOT} ${rel(w, it.tick)}</p>
      <h3 className="rv-title">${it.name}</h3>
      ${it.stale !== null ? h`<p className="rv-legal">Approved at version ${it.stale}, then edited. It is on version ${it.ver} and needs review again.</p>` : null}
      ${it.kind === 'message' && MC.content.message(w, it.id) ? h`<${Since} m=${MC.content.message(w, it.id)} w=${w} />` : null}
      ${it.note ? h`<p className="rv-last">“${it.note}”</p>` : null}
      ${it.legal ? h`<p className="rv-legal"><b>Needs Legal.</b> ${it.flags[0].text}${it.flags.length > 1 ? ' (and ' + (it.flags.length - 1) + ' more)' : ''}</p>` : null}
      ${last ? h`<p className="rv-last">Latest comment, ${H.who(last.by)}: “${last.text}”</p>` : null}
      <div className="rv-actions">
        ${Btn && canReview ? h`<${Btn} kind="primary" size="sm" disabled=${blocked} onClick=${function () { decide('approved'); }}>Approve<//>
          <${Btn} kind="secondary" size="sm" onClick=${function () { setMode(mode ? null : 'changes'); setMsg(null); }}>Request changes<//>` : null}
        ${Btn ? h`<${Btn} kind="ghost" size="sm" onClick=${openIt}>Open<//>` : null}
        ${it.kind === 'message' && MC.ui && MC.ui.PreviewButton ? h`<${MC.ui.PreviewButton} messageId=${it.id} channel="email" world=${w} label="Preview on devices" />` : null}
        ${it.kind === 'message' ? h`<button type="button" className="hx-link" aria-expanded=${open ? 'true' : 'false'} onClick=${function () { setOpen(!open); }}>${open ? 'Hide comments' : 'Comments (' + it.comments + ')'}</button>` : null}
      </div>
      ${blocked ? h`<p className="rv-hint">Only the Legal and brand approver can approve this. You can comment or request changes.</p>` : null}
      ${!canReview ? h`<p className="rv-hint">Your role can read this but not approve it.</p>` : null}
      ${mode === 'changes' ? h`<div className="rv-note"><label htmlFor=${'rv-n-' + it.id} className="rv-hint">What needs to change? The writer sees this.</label>
        <textarea id=${'rv-n-' + it.id} className="rv-input" value=${note} maxLength="240" onChange=${function (e) { setNote(e.target.value); }} />
        <span className="rv-actions">${Btn ? h`<${Btn} kind="primary" size="sm" disabled=${!note.trim()} onClick=${function () { decide('changes'); }}>Send back<//>` : null}</span></div>` : null}
      ${msg ? h`<p className=${'rv-msg is-' + msg.tone} role="alert">${msg.text}</p>` : null}
      ${open && it.kind === 'message' ? h`<${ReviewThread} messageId=${it.id} />` : null}
    </li>`;
  }

  function ReviewQueue() {
    var H = MC.history, VS = MC.savedViews;
    MC.hooks.useSelect(function (w) { return w ? w.content : null; });
    var vst = VS ? VS.useViewState('approvals') : [null, null], vs = vst[0], setVs = vst[1];
    var w = MC.store.getState();
    if (!w || !H) return null;
    var all = H.reviewQueue(w);
    if (!all.length) return null;
    // Phase 6 M5: saved views and CSV for the review queue
    var vspec = VS ? { list: 'approvals', searchKeys: ['name', 'by'], fields: [
      { key: 'name', label: 'Name', get: function (r) { return r.name; } },
      { key: 'kind', label: 'Type', get: function (r) { return r.kind === 'message' ? 'Message' : 'Block'; }, filter: true },
      { key: 'by', label: 'Sent by', get: function (r) { return H.who(r.by); }, filter: true },
      { key: 'legal', label: 'Needs Legal', get: function (r) { return r.legal ? 'Yes' : 'No'; }, filter: true },
      { key: 'ver', label: 'Version', num: true, get: function (r) { return r.ver; } },
      { key: 'tick', label: 'Sent', num: true, get: function (r) { return r.tick; } }] } : null;
    var q = VS ? VS.apply(all, vspec, vs) : all;
    return h`<section className="rv" aria-labelledby="rv-h">
      <h3 id="rv-h" className="app-asks-sub">Content to review <span className="app-asks-n">${all.length + ' waiting'}</span></h3>
      ${VS ? h`<${VS.Bar} list="approvals" spec=${vspec} rows=${all} shown=${q} state=${vs} label="the review queue" onState=${setVs} />` : null}
      ${VS && !q.length ? h`<p className="rv-hint">Nothing in the queue matches this view.</p>` : null}
      <ul className="rv-list">${q.map(function (it) { return h`<${Card} key=${it.kind + it.id} it=${it} w=${w} />`; })}</ul>
    </section>`;
  }

  MC.views.ReviewQueue = ReviewQueue;
  MC.views.ReviewThread = ReviewThread;
})();
