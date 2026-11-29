/* Marketing Cloud - comments on any object (Phase 7, lane N2; D15). MC.views.CommentThread {obj:{kind,id}, anchors?} is the one thread
   used everywhere (campaign, program, audience, message, goal, offer): mentions of people and agents, agent answers to "why", resolve and
   reopen, and "turn into an edit" (an agent drafts a reviewable change). MC.views.Comments {kind, id} is the compact disclosure that
   the pages mount ("Comments (2)"). All writes are the logged collab/* catalog actions (js/core/collab.js). */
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
  function toast(text, tone, actions) { try { MC.uiStore.addToast({ text: text, tone: tone || 'good', actions: actions || [] }); } catch (e) { /* shell not ready */ } }

  // Text with @mentions marked, as nodes.
  function Rich(p) {
    var parts = String(p.text || '').split(/((?:^|[^\w@])@[A-Za-z][A-Za-z0-9_-]*)/g), CB = MC.collab, all = CB.mentionables();
    return h`<span>${parts.map(function (s, i) {
      var m = /^([^@]*)@([A-Za-z][A-Za-z0-9_-]*)$/.exec(s);
      if (!m) return s;
      var tok = m[2].toLowerCase(), hit = all.filter(function (x) { return x.token === tok || x.id === tok; })[0];
      if (!hit) return s;
      return h`<span key=${i}>${m[1]}<span className=${cx('cb-mention', hit.kind === 'agent' && 'is-agent')} title=${hit.label}>@${hit.token}</span></span>`;
    })}</span>`;
  }

  function EditCard(p) {
    var c = p.c, ed = c.edit, w = p.w, Btn = MC.ui && MC.ui.Button, can = MC.catalog.can(persona(), 'approve');
    var es = R().useState(null), err = es[0], setErr = es[1];
    function go(op) { var r = dispatch('collab/editDecision', { commentId: c.id, op: op }); if (!r.ok) setErr(r.error); else { setErr(null); if (op === 'approve') toast('Applied: ' + ed.title + '.', 'good', ed.irreversible ? [] : [{ label: 'Undo', kind: 'dispatch', action: { type: 'collab/editDecision', payload: { commentId: c.id, op: 'undo' } } }]); } }
    var state = { pending: null, applied: 'Applied by ' + MC.collab.who(ed.decidedBy) + ' ' + DOT + ' ' + rel(w, ed.decidedTick || 0), dismissed: 'Dismissed by ' + MC.collab.who(ed.decidedBy), undone: 'Applied, then undone by ' + MC.collab.who(ed.undoneBy) }[ed.status];
    return h`<div className="cb-edit" role="group" aria-label="Drafted change">
      <p className="cb-edit-h"><b>${ed.title}</b></p>
      <p className="cb-edit-w">Because: ${ed.because}</p>
      ${ed.diff.map(function (d, i) { return h`<span key=${i} className="hx-change"><span className="hx-ck">${d.label}</span><span className="hx-before">${d.before}</span><span className="hx-arrow" aria-hidden="true">→</span><span className="hx-after">${d.after}</span></span>`; })}
      <p className="cb-edit-w">${ed.reversible}</p>
      ${state ? h`<p className="cb-edit-w">${state}</p>` : null}
      ${Btn && can ? h`<span className="rv-actions">
        ${ed.status === 'pending' ? h`<${Btn} kind="primary" size="sm" onClick=${function () { go('approve'); }}>Approve<//><${Btn} kind="ghost" size="sm" onClick=${function () { go('dismiss'); }}>Not now<//>` : null}
        ${ed.status === 'applied' && !ed.irreversible ? h`<${Btn} kind="secondary" size="sm" onClick=${function () { go('undo'); }}>Undo<//>` : null}</span>`
        : (ed.status === 'pending' ? h`<p className="rv-hint">Your role can read this but not approve it.</p>` : null)}
      ${err ? h`<p className="rv-msg is-crit" role="alert">${err}</p>` : null}
    </div>`;
  }

  function Item(p) {
    var c = p.c, w = p.w, Btn = MC.ui && MC.ui.Button, CB = MC.collab;
    var rs = R().useState(false), replying = rs[0], setReplying = rs[1];
    var ts = R().useState(''), txt = ts[0], setTxt = ts[1];
    var es = R().useState(null), err = es[0], setErr = es[1];
    var agent = CB.isAgent(c.by), canWrite = MC.catalog.can(persona(), 'submit') || MC.catalog.can(persona(), 'review') || MC.catalog.can(persona(), 'approve');
    function send() {
      var r = dispatch('collab/comment', { obj: p.obj, text: txt, parent: c.parent || c.id });
      if (r.ok) { setTxt(''); setReplying(false); setErr(null); MC.collabAi && MC.collabAi(p.obj, r.created && r.created[0]); } else setErr(r.error);
    }
    function resolve() { var r = dispatch('collab/resolve', { commentId: c.id, resolved: !c.resolved }); if (!r.ok) setErr(r.error); }
    function toEdit() { var r = dispatch('collab/suggestEdit', { commentId: c.id }); if (!r.ok) setErr(r.error); }
    return h`<li className=${cx('rv-c', 'cb-c', c.parent && 'is-reply', c.resolved && 'is-resolved', agent && 'is-agent')} data-comment=${c.id}>
      <p className="rv-cmeta"><b>${CB.who(c.by)}</b>${agent ? h` <span className="cb-tag">agent${c.via === 'claude' ? ', reworded by Claude' : ''}</span>` : null} ${DOT} ${rel(w, c.tick)}${c.resolved ? ' ' + DOT + ' resolved' : ''}</p>
      ${c.anchor && p.anchorText ? h`<p className="rv-anchor">On ${p.anchorText(c.anchor)}</p>` : null}
      <p className="rv-text"><${Rich} text=${c.text} /></p>
      ${c.edit ? h`<${EditCard} c=${c} w=${w} />` : null}
      ${Btn && canWrite ? h`<span className="rv-ctools">
        <${Btn} kind="ghost" size="sm" onClick=${function () { setReplying(!replying); }}>Reply<//>
        ${!c.parent ? h`<${Btn} kind="ghost" size="sm" onClick=${resolve}>${c.resolved ? 'Reopen' : 'Resolve'}<//>` : null}
        ${!agent && !c.edit && c.source === 'collab' || (!agent && p.obj.kind === 'message') ? h`<${Btn} kind="ghost" size="sm" onClick=${toEdit}>Turn into an edit<//>` : null}</span>` : null}
      ${replying ? h`<div className="rv-new"><label className="k-sr" htmlFor=${'cb-r-' + c.id}>Your reply</label>
        <textarea id=${'cb-r-' + c.id} className="rv-input" value=${txt} maxLength="600" onChange=${function (e) { setTxt(e.target.value); }} />
        <span className="rv-actions">${Btn ? h`<${Btn} kind="primary" size="sm" disabled=${!txt.trim()} onClick=${send}>Reply<//>` : null}</span></div>` : null}
      ${err ? h`<p className="rv-msg is-crit" role="alert">${err}</p>` : null}
    </li>`;
  }

  function Composer(p) {
    var Btn = MC.ui && MC.ui.Button, CB = MC.collab, o = p.obj, w = p.w;
    var ts = R().useState(''), txt = ts[0], setTxt = ts[1];
    var es = R().useState(null), err = es[0], setErr = es[1];
    var as = R().useState(''), anchor = as[0], setAnchor = as[1];
    var id = 'cb-new-' + o.kind + '-' + o.id;
    function send() {
      var r = dispatch('collab/comment', { obj: o, text: txt, anchor: anchor || undefined });
      if (r.ok) { setTxt(''); setErr(null); MC.collabAi && MC.collabAi(o, r.created && r.created[0]); } else setErr(r.error);
    }
    function mention(e) { var v = e.target.value; if (v) setTxt((txt + (txt && !/\s$/.test(txt) ? ' ' : '') + '@' + v + ' ').slice(0, 600)); e.target.value = ''; }
    var can = MC.catalog.can(persona(), 'submit') || MC.catalog.can(persona(), 'review') || MC.catalog.can(persona(), 'approve');
    if (!can) return h`<p className="rv-hint">Your role can read comments but not add them.</p>`;
    return h`<div className="rv-new">
      <label className="k-sr" htmlFor=${id}>Add a comment</label>
      ${p.anchors && p.anchors.length ? h`<label className="rv-hint" htmlFor=${id + '-an'}>About</label>
        <select id=${id + '-an'} className="k-select" value=${anchor} onChange=${function (e) { setAnchor(e.target.value); }}>
          <option value="">The whole message</option>${p.anchors.map(function (a) { return h`<option key=${a.id} value=${a.id}>${a.text}</option>`; })}</select>` : null}
      <textarea id=${id} className="rv-input" placeholder="Add a comment. Type @ to mention a person or an agent; ask an agent “why?”" value=${txt} maxLength="600" onChange=${function (e) { setTxt(e.target.value); }} />
      <span className="rv-actions">
        <label className="k-sr" htmlFor=${id + '-m'}>Mention someone</label>
        <select id=${id + '-m'} className="k-select cb-mention-pick" defaultValue="" onChange=${mention}>
          <option value="">Mention…</option>${CB.mentionables().map(function (m) { return h`<option key=${m.token} value=${m.token}>${m.label}</option>`; })}</select>
        ${Btn ? h`<${Btn} kind="secondary" size="sm" disabled=${!txt.trim()} onClick=${send}>Comment<//>` : null}</span>
      ${err ? h`<p className="rv-msg is-crit" role="alert">${err}</p>` : null}
    </div>`;
  }

  function CommentThread(p) {
    var CB = MC.collab;
    MC.hooks.useSelect(function (w) { return w ? [w.collab, w.content && w.content.messages] : null; }, function (a, b) { return !!a && !!b && a[0] === b[0] && a[1] === b[1]; });
    var w = MC.store.getState();
    if (!w || !CB) return null;
    var th = CB.thread(w, p.obj), blocks = null, anchorText = null;
    if (p.obj.kind === 'message' && MC.content) {
      var m = CB.entity(w, p.obj);
      anchorText = function (id) { var b = MC.content.block(w, id); return b ? (MC.content.KIND_LABEL[b.kind] || 'block').toLowerCase() + ' “' + MC.content.textOf(b).slice(0, 48) + '”' : 'a block that was removed'; };
      blocks = m ? MC.content.blockIdsOf(m).map(function (id) { return MC.content.block(w, id) ? { id: id, text: anchorText(id) } : null; }).filter(Boolean) : null;
    }
    return h`<div className="cb-thread" data-thread=${p.obj.kind + ':' + p.obj.id}>
      ${th.length ? h`<ul className="rv-thread" aria-label="Comments">${th.map(function (c) { return h`<${Item} key=${c.id} c=${c} w=${w} obj=${p.obj} anchorText=${anchorText} />`; })}</ul>`
        : h`<p className="rv-empty">No comments yet. Write one, mention a colleague, or ask an agent why.</p>`}
      <${Composer} obj=${p.obj} w=${w} anchors=${blocks} />
    </div>`;
  }

  // The compact disclosure pages mount: "Comments (n)", open count, expands the thread in place.
  function Comments(p) {
    var CB = MC.collab, o = CB ? CB.ref(p.kind, p.id) : null;
    var os = R().useState(!!p.open), open = os[0], setOpen = os[1];
    MC.hooks.useSelect(function (w) { return w ? [w.collab, w.content && w.content.messages] : null; }, function (a, b) { return !!a && !!b && a[0] === b[0] && a[1] === b[1]; });
    var w = MC.store.getState();
    if (!w || !o || !CB.exists(w, o)) return null;
    var n = CB.counts(w, o), label = 'Comments' + (n.total ? ' (' + n.total + ')' : '') + (n.open ? ', ' + n.open + ' open' : '');
    var pid = 'cb-panel-' + o.kind + '-' + o.id;
    return h`<section className=${cx('cb', p.className)} aria-label="Comments">
      <button type="button" className="hx-link cb-toggle" aria-expanded=${open ? 'true' : 'false'} aria-controls=${pid} onClick=${function () { setOpen(!open); }}>${open ? 'Hide comments' : label}</button>
      ${open ? h`<div id=${pid}><${CommentThread} obj=${o} /></div>` : null}
    </section>`;
  }

  /* Claude, when connected, rewords an agent's rule-based answer in the thread. The facts stay the same (the prompt carries only the
     rule-based answer); the result is a logged collab/agentReply, so replay is exact. */
  MC.collabAi = function (obj, commentId) {
    try {
      var AI = MC.ai, w = MC.store.getState(), CB = MC.collab;
      if (!AI || !AI.isOn || !AI.isOn() || !commentId) return;
      var th = CB.thread(w, obj), reply = th.filter(function (c) { return c.parent === commentId && CB.isAgent(c.by) && !c.edit; })[0];
      if (!reply) return;
      var q = th.filter(function (c) { return c.id === commentId; })[0];
      AI.call({ system: 'You are a marketing agent answering a colleague in a comment thread. Rewrite the draft answer in plain, short sentences in the past tense. Use only the facts in the draft. Do not add numbers, percentages or claims. No emoji.',
        user: 'Question: ' + (q ? q.text : '') + '\n\nDraft answer: ' + reply.text, maxTokens: 400, kind: 'task' }).then(function (r) {
        var t = r && r.ok && r.data && (typeof r.data === 'string' ? r.data : r.data.text || r.data.content);
        if (typeof t === 'string' && t.trim()) dispatch('collab/agentReply', { commentId: reply.id, text: t });
      });
    } catch (e) { /* the rule-based answer stands */ }
  };

  MC.views.CommentThread = CommentThread;
  MC.views.Comments = Comments;
  MC.views.CommentRich = Rich;
})();
