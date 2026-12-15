/* Marketing Cloud - Ask the team (Agents v2, lane A4): MC.ui.AskHost (the panel, mounted once in app.js), MC.ui.AskButton (on every object page),
   MC.ui.openAsk(), MC.ui.PrefsEditor ("What I've learned about how you like things"). The brain is js/core/ask.js and js/core/prefs.js; this file
   is only the panel. Nothing here changes anything until you press Apply; every change goes through the logged catalog, with Undo in the toast. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.ui = MC.ui || {};
  var React = window.React, html = MC.html || (window.htm && window.htm.bind(React.createElement));
  var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef;
  var assign = Object.assign;
  function ui(n) { return MC.ui && MC.ui[n]; }
  function A() { return MC.ask; }
  function world() { return MC.store && MC.store.getState ? MC.store.getState() : null; }
  function report(e) { if (window.console && console.error) console.error(e); }
  function Btn(p) { var B = ui('Button'); return B ? html`<${B} ...${p}>${p.children}<//>` : html`<button type="button" onClick=${p.onClick}>${p.children}</button>`; }

  /* ---------------- where you are: the object the page is about ---------------- */
  function currentObject() {
    var s = MC.uiStore.getState(), route = s.route, f = (s.focus && s.focus[route]) || {}, w = world();
    if (!w) return null;
    if (route === 'campaigns' && f.id && w.campaigns.byId[f.id]) return { kind: 'campaign', id: f.id };
    if (route === 'audiences' && f.segmentId && w.segments.byId[f.segmentId]) return { kind: 'segment', id: f.segmentId };
    if (route === 'content' && f.blockId) return { kind: 'block', id: f.blockId };
    if (route === 'content' && f.variantId) return { kind: 'variant', id: f.variantId };
    return null;
  }
  function objectName(o) {
    var w = world(); if (!o || !w) return '';
    try {
      if (o.kind === 'campaign') return (w.campaigns.byId[o.id] || {}).name || '';
      if (o.kind === 'segment') return (w.segments.byId[o.id] || {}).name || '';
      var x = A().objOf(w, { object: o }); return x ? x.name : '';
    } catch (e) { return ''; }
  }

  /* ---------------- open and close (a tiny store of its own; the panel is not workspace state) ---------------- */
  var req = null, subs = [];
  MC.ui.openAsk = function (r) {
    r = r || {};
    req = { text: r.text || '', roleId: r.roleId || null, object: r.object === undefined ? currentObject() : r.object, route: r.route || (MC.uiStore.getState().route), n: (req ? req.n : 0) + 1 };
    subs.slice().forEach(function (f) { f(); });
  };
  MC.ui.closeAsk = function () { req = null; subs.slice().forEach(function (f) { f(); }); };
  function useReq() {
    var st = useState(0), set = st[1];
    useEffect(function () { var f = function () { set(function (n) { return n + 1; }); }; subs.push(f); return function () { subs = subs.filter(function (x) { return x !== f; }); }; }, []);
    return req;
  }
  // Ask from anywhere with Ctrl/Cmd+Shift+A is not added: the palette ("ask ...") and the Ask buttons are the doors.

  function toast(t) { try { MC.uiStore.addToast(t); } catch (e) { report(e); } }
  function goTo(route, focus) { if (MC.ui.goTo) MC.ui.goTo(route, focus || null); }

  /* ---------------- one result ---------------- */
  var BRAIN = { claude: 'Written by Claude', rules: 'Rules' };
  function Result(p) {
    var it = p.item, res = it.result || {}, edits = useState({}), ed = edits[0], setEd = edits[1];
    var os = useState(res.options && res.options.length ? 0 : null), pick = os[0], setPick = os[1];
    useEffect(function () { setEd({}); setPick(res.options && res.options.length ? 0 : null); }, [it.id, it.brain]);
    var Det = ui('Details'), done = it.status === 'applied' || it.status === 'discarded' || it.status === 'answered';
    var roleName = A().roleName(it.roleId);
    function optText(i) { return ed['o' + i] !== undefined ? ed['o' + i] : res.options[i].text; }
    function apply() {
      var idx = res.options && res.options.length ? pick : null, edited = null;
      if (idx !== null && ed['o' + idx] !== undefined && ed['o' + idx] !== res.options[idx].text) edited = { before: res.options[idx].text, after: ed['o' + idx].trim() };
      var r;
      if (edited && edited.after) {   // the line you edited is what gets applied, and the edit teaches the role something
        var a0 = res.options[idx].apply, w0 = world(), a1 = swap(a0, edited.after), inv = [];
        try { inv = MC.catalog.inverse(w0, a1) || []; } catch (e) { inv = []; }
        var d = MC.store.dispatch(a1);
        r = d && d.ok ? (MC.store.dispatch({ type: 'ask/resolve', payload: { id: it.id, outcome: 'applied' } }), { ok: true, created: d.created || [], undo: MC.catalog.substituteCreated(inv, d.created || []), then: res.then }) : { ok: false, error: (d && d.error) || 'That didn’t apply.' };
      } else r = A().apply(it.id, idx === null ? undefined : idx);
      if (!r.ok) { toast({ text: r.error, tone: 'crit', actions: [] }); return; }
      var learned = null;
      if (edited && MC.prefs) {
        var f = MC.prefs.fromEdit(it.roleId, edited.before, edited.after);
        if (f) { var pr = MC.store.dispatch({ type: 'pref/add', payload: { roleId: f.roleId, text: f.text, rule: f.rule || undefined, source: 'edited' } }); if (pr && pr.ok) learned = f.text; }
      }
      toast({ text: 'Done. ' + roleName + ' made the change.' + (learned ? ' ' + roleName + ' will remember: ' + learned : ''), tone: 'good',
        actions: r.undo && r.undo.length ? [{ label: 'Undo', kind: 'run', run: function () { return MC.commands.undo(r.undo, { toast: toast }); } }] : [] });
      if (r.then) goTo(r.then.route, r.then.focus);
      p.onChanged();
    }
    function discard() { A().discard(it.id); p.onChanged(); }
    function read() { A().markRead(it.id); p.onChanged(); }
    var canApply = (res.apply || (res.options && res.options.some(function (o) { return o.apply; }))) && !done;
    return html`<section className="ask-card" aria-labelledby=${'ask-r-' + it.id} data-kind=${res.kind} data-status=${it.status}>
      <p className="ask-who" id=${'ask-r-' + it.id}>${roleName}${it.status === 'ready' || done ? '' : ''}
        <span className="ask-brain" data-brain=${it.brain}>${BRAIN[it.brain] || 'Rules'}</span></p>
      <p className="ask-said">${it.text}</p>
      <p className="ask-text">${res.text}</p>
      ${res.options && res.options.length && res.kind === 'draft' ? html`<fieldset className="ask-opts" disabled=${done}>
        <legend className="ask-legend">Pick one. You can edit the words before you use them.</legend>
        ${res.options.map(function (o, i) {
          return html`<div key=${i} className=${'ask-opt' + (pick === i ? ' is-on' : '')}>
            <input type="radio" name=${'ask-pick-' + it.id} id=${'ask-o-' + it.id + '-' + i} checked=${pick === i} onChange=${function () { setPick(i); }} aria-label=${'Use option ' + (i + 1)} />
            <input className="ask-opt-text" type="text" value=${optText(i)} aria-label=${'Option ' + (i + 1) + ', editable'} maxLength="200" onFocus=${function () { setPick(i); }}
              onChange=${function (e) { var v = e.target.value, k = 'o' + i; setEd(function (x) { var y = assign({}, x); y[k] = v; return y; }); }} />
            ${o.note ? html`<span className="ask-opt-note">${o.note}</span>` : null}
          </div>`;
        })}
      </fieldset>` : null}
      ${res.options && res.options.length && res.kind === 'question' && !done ? html`<div className="ask-answers" role="group" aria-label="Choose">
        ${res.options.map(function (o, i) { return html`<${Btn} key=${i} kind="secondary" onClick=${function () { p.onPickQuestion(it, o); }}>${o.label}<//>`; })}</div>` : null}
      ${res.diff && res.diff.length ? html`<table className="ask-diff"><caption className="ask-sr">What will change</caption><thead><tr><th scope="col">What</th><th scope="col">Now</th><th scope="col">After you apply</th></tr></thead><tbody>
        ${res.diff.map(function (d, i) { return html`<tr key=${i}><th scope="row">${d.label}</th><td>${d.before}</td><td className="ask-after">${d.after}</td></tr>`; })}</tbody></table>` : null}
      ${res.evidence && res.evidence.length ? html`<ul className="ask-ev" aria-label="Where this comes from">${res.evidence.map(function (e, i) {
        return html`<li key=${i}><a href="#" onClick=${function (ev) { ev.preventDefault(); p.onClose(); goTo(e.route, e.focus); }}>${e.label}</a></li>`; })}</ul>` : null}
      <div className="ask-actions">
        ${canApply ? html`<${Btn} kind="primary" onClick=${apply}>${res.options && res.options.length ? 'Use this one' : 'Apply'}<//><${Btn} kind="ghost" onClick=${discard}>Discard<//>` : null}
        ${!done && !canApply && res.kind !== 'question' ? html`<${Btn} kind="secondary" onClick=${read}>Got it<//>` : null}
        ${done ? html`<span className="ask-state" role="status">${it.status === 'applied' ? 'Applied. Undo is in the notice, and in History.' : (it.status === 'discarded' ? 'Discarded. Nothing changed.' : 'Read.')}</span>` : null}
      </div>
      ${Det ? html`<${Det} summary="How this was made"><p className="ask-small">${BRAIN[it.brain] === 'Rules' ? 'The ' + roleName + ' used its standard playbook on your workspace data. Connect Claude in Settings and it will write this itself, checked against your brand book and the numbers.' : roleName + ' asked Claude, grounded in your workspace numbers, then checked every number and your banned words before showing it.'} The request, the result and your decision are in History.</p><//>` : null}
    </section>`;
  }
  function swap(apply, text) {
    var a = JSON.parse(JSON.stringify(apply));
    if (a.type === 'variant/update') { var k = Object.keys(a.payload.fields)[0]; a.payload.fields[k] = text; }
    else if (a.type === 'block/create') a.payload.block.value = text;
    else if (a.type === 'block/update') a.payload.value = text;
    return a;
  }

  /* ---------------- the panel ---------------- */
  var EXAMPLES = ['three subject lines for this', 'why did Tuesday drop?', 'build me a report on email click rate by campaign', 'plan a gift guide for Dec 10', 'find trail runners who haven’t ordered'];
  function AskHost() {
    var r = useReq(), D = ui('Drawer');
    var ts = useState(''), text = ts[0], setText = ts[1];
    var rs = useState(null), role = rs[0], setRole = rs[1];
    var ls = useState(null), lastId = ls[0], setLast = ls[1];
    var bs = useState(0), bump = bs[1];
    MC.hooks.useSelect(function (x) { return x.ask; }); var w = world();
    useEffect(function () { if (r) { setText(r.text || ''); setRole(r.roleId || null); setLast(null); if (r.text && r.roleId) setTimeout(function () { /* a typed role+text from the palette runs at once */ go(r.text, r.roleId, r.object); }, 0); } }, [r && r.n]);
    if (!D || !r) return null;
    var obj = r.object, ctxBase = { object: obj || undefined, route: r.route };
    function go(t, roleId, o) {
      var q = (t === undefined ? text : t).trim(); if (q.length < 3) return;
      var res = A().ask(q, assign({}, o === undefined ? ctxBase : { object: o || undefined, route: r.route }, roleId ? { roleId: roleId, pinned: true } : (role ? { roleId: role, pinned: true } : {})));
      if (!res.ok) { toast({ text: res.error, tone: 'crit', actions: [] }); return; }
      setLast(res.id); bump(function (n) { return n + 1; });
    }
    function pickQuestion(it, o) {
      A().markRead(it.id);
      var res = A().ask(it.text, assign({}, it.ctx, o.ctx || {}), {});
      if (res.ok) setLast(res.id);
    }
    function close() { MC.ui.closeAsk(); }
    var items = A().items(w, obj ? { object: obj } : {}).slice(0, 6), cur = lastId ? A().get(w, lastId) : null, older = items.filter(function (x) { return !cur || x.id !== cur.id; });
    var roles = A().ROLES.filter(function (x) { return A().skills(x.id).length; });
    var title = obj ? 'Ask the team about ' + (objectName(obj) || 'this') : 'Ask the team';
    return html`<${D} open=${true} onClose=${close} title=${title} id="ask-panel" width=${460} initialFocus="#ask-input">
      <div className="ask">
        <form className="ask-form" onSubmit=${function (e) { e.preventDefault(); go(); }}>
          <label className="ask-label" htmlFor="ask-input">What do you want done or explained?</label>
          <div className="ask-row"><input id="ask-input" className="ask-input" type="text" value=${text} onChange=${function (e) { setText(e.target.value); }} autoComplete="off" maxLength="400"
            placeholder=${obj ? 'Three subject lines for this, or make it shorter' : 'Why did Tuesday drop?'} />
            <${Btn} kind="primary" type="submit">Ask<//></div>
        </form>
        <${ui('Details') || 'div'} summary=${role ? 'Asking ' + A().roleName(role) + ' (change)' : 'Choose who does it (or leave it to the team)'} open=${!!role && false}>
          <div className="ask-roles" role="group" aria-label="Who should do it">
            <${Btn} kind=${role ? 'ghost' : 'secondary'} size="sm" aria-pressed=${role ? 'false' : 'true'} onClick=${function () { setRole(null); }}>Choose for me<//>
            ${roles.map(function (x) { return html`<${Btn} key=${x.id} kind=${role === x.id ? 'secondary' : 'ghost'} size="sm" aria-pressed=${role === x.id ? 'true' : 'false'} onClick=${function () { setRole(x.id); }}>${A().roleName(x.id)}<//>`; })}
          </div>
        <//>
        ${cur ? html`<${Result} item=${cur} onClose=${close} onChanged=${function () { bump(function (n) { return n + 1; }); }} onPickQuestion=${pickQuestion} />` : html`<div className="ask-empty">
          <p className="ask-text">Say it in a sentence. ${role ? A().roleName(role) + ' takes it.' : 'The right person on the team takes it.'} You see the result first. Nothing changes until you press Apply.</p>
          <ul className="ask-examples" aria-label="Try one of these">${EXAMPLES.map(function (x) { return html`<li key=${x}><button type="button" className="ask-ex" onClick=${function () { setText(x); go(x); }}>${x}</button></li>`; })}</ul></div>`}
        ${older.length ? html`<${ui('Details') || 'div'} summary=${'Earlier asks (' + older.length + ')'}><ul className="ask-older">${older.map(function (x) {
          return html`<li key=${x.id}><button type="button" className="ask-ex" onClick=${function () { setLast(x.id); }}>${x.text}</button> <span className="ask-small">${A().roleName(x.roleId)} · ${x.status === 'ready' ? 'waiting for you' : x.status}</span></li>`; })}</ul><//>` : null}
      </div>
    <//>`;
  }
  MC.ui.AskHost = AskHost;

  /* ---------------- the Ask button on object pages ---------------- */
  // <AskButton object={{kind:'campaign', id}} label="Ask" text="three subject lines for this" />
  function AskButton(p) {
    return html`<${Btn} kind=${p.kind || 'ghost'} size=${p.size || 'sm'} data-ask-button="true" onClick=${function () { MC.ui.openAsk({ text: '', object: p.object || currentObject(), roleId: p.roleId || null }); }}
      aria-label=${p['aria-label'] || ((p.label || 'Ask') + ': about ' + (objectName(p.object) || 'this'))}>${p.label || 'Ask'}<//>`;
  }
  MC.ui.AskButton = AskButton;

  /* ---------------- What I've learned about how you like things ---------------- */
  function PrefsEditor(p) {
    var roleId = p.roleId; MC.hooks.useSelect(function (x) { return x.prefs; }); MC.hooks.useSelect(function (x) { return x.guardrails; }); var w = world();
    var ts = useState(''), text = ts[0], setText = ts[1];
    var es = useState(null), editing = es[0], setEditing = es[1];
    var er = useState(''), err = er[0], setErr = er[1];
    var list = MC.prefs ? MC.prefs.list(w, roleId) : [], roleName = A() ? A().roleName(roleId) : 'This role';
    function add(e) {
      if (e) e.preventDefault();
      var r = MC.store.dispatch({ type: 'pref/add', payload: { roleId: roleId, text: text, source: 'said' } });
      if (!r.ok) { setErr(r.error); return; }
      setErr(''); setText('');
    }
    function save(it) { var r = MC.store.dispatch({ type: 'pref/edit', payload: { id: it.id, text: editing.text } }); if (!r.ok) setErr(r.error); else { setErr(''); setEditing(null); } }
    function remove(it) {
      var r = MC.store.dispatch({ type: 'pref/remove', payload: { id: it.id } });
      if (r.ok) toast({ text: roleName + ' forgot: ' + it.text, tone: 'neutral', actions: [{ label: 'Undo', kind: 'run', run: function () { return MC.store.dispatch({ type: 'pref/add', payload: { roleId: it.roleId, text: it.text, source: it.source } }); } }] });
    }
    var SRC = { said: 'You said', dismissed: 'From a dismissal', edited: 'From an edit', brand: 'From your brand book' };
    return html`<div className="pf" data-pref-role=${roleId}>
      <h4 className="pf-h">What ${roleName} has learned about how you like things</h4>
      ${list.length ? html`<ul className="pf-list">${list.map(function (it) {
        var mine = editing && editing.id === it.id;
        return html`<li key=${it.id} className="pf-item">
          ${mine ? html`<input className="pf-input" type="text" aria-label="Edit this preference" value=${editing.text} maxLength="160" onChange=${function (e) { setEditing({ id: it.id, text: e.target.value }); }} />
              <${Btn} size="sm" kind="primary" onClick=${function () { save(it); }}>Save<//><${Btn} size="sm" kind="ghost" onClick=${function () { setEditing(null); setErr(''); }}>Cancel<//>`
            : html`<span className="pf-text">${it.text}</span>
              <span className="pf-meta">${SRC[it.source] || ''}${it.enforced ? ' · applied automatically' : ' · noted'}</span>
              ${it.derived ? html`<a href="#" className="pf-link" onClick=${function (e) { e.preventDefault(); goTo(it.route.route, it.route.focus); }}>Edit in Brand book</a>`
                : html`<${Btn} size="sm" kind="ghost" onClick=${function () { setEditing({ id: it.id, text: it.text }); }} aria-label=${'Edit: ' + it.text}>Edit<//><${Btn} size="sm" kind="ghost" onClick=${function () { remove(it); }} aria-label=${'Forget: ' + it.text}>Forget<//>`}`}
        </li>`; })}</ul>`
        : html`<p className="pf-empty">Nothing yet. Tell ${roleName} how you like things, or dismiss one of its suggestions and say why.</p>`}
      <form className="pf-add" onSubmit=${add}>
        <label className="pf-label" htmlFor=${'pf-add-' + roleId}>Teach ${roleName} something</label>
        <div className="ask-row"><input id=${'pf-add-' + roleId} className="pf-input" type="text" value=${text} maxLength="160" placeholder="For example: no discounts over 20%" onChange=${function (e) { setText(e.target.value); }} />
          <${Btn} type="submit" size="sm" kind="secondary" disabled=${text.trim().length < 3}>Add<//></div>
      </form>
      ${err ? html`<p className="pf-err" role="alert">${err}</p>` : null}
    </div>`;
  }
  MC.ui.PrefsEditor = PrefsEditor;
})();
