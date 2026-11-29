/* Marketing Cloud - Query editor (Phase 7, lane N5, F4): MC.views.QueryEditor.
   The advanced view of an audience: the same rule as the builder, written as text (js/core/query.js). Edit in either place and the other follows,
   because both hold one definition. It says what is wrong in plain words and where, reads the audience back as one sentence with a live count,
   shows a few real people (masked), and keeps reusable snippets (logged actions). Mounted inside the Builder under "Edit as a query".
   props: { rule, onRule(rule), onOpenProfile(idx), disabled }. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  function R() { return window.React; }
  function h() { return MC.html.apply(null, arguments); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function num(n) { return MC.fmt ? MC.fmt.num(Math.round(n)) : String(Math.round(n)); }
  function world() { return MC.store.getState(); }
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } }

  function Snippets(p) {
    var React = R(), Btn = ui('Button'), snips = MC.hooks.useSelect(function (w) { return w.snippets; }), list = (snips && snips.list) || [];
    var ns = React.useState(''), name = ns[0], setName = ns[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    function save() {
      var r = dispatch('snippet/save', { name: name.trim(), text: p.text });
      setMsg(r.ok ? { good: true, text: 'Saved. Use it anywhere in a query as @' + name.trim() + '.' } : { good: false, text: r.error });
      if (r.ok) setName('');
    }
    return h`<div className="qe-snips">
      <p className="qe-muted">A snippet is a saved piece of a query. Write <code>@name</code> to use it; it is expanded where it sits.</p>
      ${list.length ? h`<ul className="qe-snip-list">${list.map(function (s) {
        return h`<li key=${s.name}><code className="qe-code">@${s.name}</code> <span className="qe-muted">${s.text.replace(/\s+/g, ' ')}</span>
          <${Btn} kind="ghost" size="sm" onClick=${function () { p.onInsert('@' + s.name); }}>Insert<//>
          <${Btn} kind="ghost" size="sm" onClick=${function () { dispatch('snippet/remove', { name: s.name }); }}>Remove<//></li>`;
      })}</ul>` : h`<p className="qe-muted">No snippets yet.</p>`}
      <div className="qe-snip-new">
        <label className="qe-label" htmlFor="qe-snip-name">Save this query as a snippet</label>
        <div className="qe-row"><input id="qe-snip-name" className="qe-input" type="text" value=${name} placeholder="lapsed_hikers" maxLength="30" onChange=${function (e) { setName(e.target.value); setMsg(null); }} />
          <${Btn} kind="secondary" size="sm" id="qe-snip-save" disabled=${!name.trim() || !p.text.trim() || !p.ok} onClick=${save}>Save snippet<//></div>
        ${msg ? h`<p className=${msg.good ? 'qe-ok' : 'qe-err'} role="status">${msg.text}</p>` : null}
      </div>
    </div>`;
  }

  function QueryEditor(p) {
    var React = R(), Q = MC.query, Btn = ui('Button'), Details = ui('Details');
    var snips = MC.hooks.useSelect(function (w) { return w.snippets; });   // re-parse when a snippet changes
    var canonNow = React.useMemo(function () { return JSON.stringify(Q.canon(p.rule)); }, [p.rule]);
    var printed = React.useMemo(function () { return Q.print(p.rule, world()); }, [canonNow]);
    var st = React.useState(printed.text), text = st[0], setText = st[1];
    var emitted = React.useRef(canonNow), ta = React.useRef(null);
    var settled = MC.hooks.useDebounced(text, 300);
    // The builder changed the rule: show it as text (unless this very editor just sent it).
    React.useEffect(function () { if (canonNow !== emitted.current) { emitted.current = canonNow; setText(printed.text); } }, [canonNow]);
    var parsed = React.useMemo(function () { return Q.parse(settled, world()); }, [settled, snips]);
    // The text changed to something valid: tell the builder (once per distinct definition).
    React.useEffect(function () {
      if (!parsed.ok || printed.lossy) return;
      var c = JSON.stringify(parsed.rule);
      if (c !== emitted.current) { emitted.current = c; p.onRule(parsed.rule); }
    }, [parsed]);
    var typing = text !== settled;
    var live = React.useMemo(function () { return parsed.ok ? { rb: Q.readback(world(), parsed.rule), sm: Q.sample(world(), parsed.rule, 6) } : null; }, [parsed]);
    var prev = React.useRef(null); if (live) prev.current = live;
    var shown = live || prev.current, err = !parsed.ok ? parsed.errors[0] : null;

    function insert(t) {
      var el = ta.current, a = el ? el.selectionStart : text.length, b = el ? el.selectionEnd : text.length;
      var next = text.slice(0, a) + t + text.slice(b);
      setText(next);
      setTimeout(function () { if (el) { el.focus(); el.setSelectionRange(a + t.length, a + t.length); } }, 0);
    }
    function applyFix() {
      if (!err || !err.fix || err.fix.replace === undefined) return;
      setText(text.slice(0, err.start) + err.fix.replace + text.slice(err.end));
    }
    if (printed.lossy) {
      return h`<div className="qe" id="qe-root"><p className="qe-muted" id="qe-lossy">${printed.why} The builder above is where to change it.</p></div>`;
    }
    var line = err ? (text.slice(0, err.start).split('\n').length) : 0, col = err ? err.start - (text.lastIndexOf('\n', err.start - 1) + 1) + 1 : 0;
    return h`<div className="qe" id="qe-root">
      <label className="qe-label" htmlFor="qe-text">Query</label>
      <textarea id="qe-text" ref=${ta} className=${'qe-text' + (err ? ' is-bad' : '')} rows="5" spellCheck="false" value=${text} disabled=${p.disabled}
        aria-invalid=${err ? 'true' : 'false'} aria-describedby=${'qe-hint' + (err ? ' qe-error' : '')}
        placeholder=${'orders >= 2 and last_order_days > 120\nnot opened email within 30 days'}
        onChange=${function (e) { setText(e.target.value); }} />
      <p className="qe-muted" id="qe-hint">One condition per line, joined with <code>and</code> or <code>or</code>. Brackets group. Names like <code>region</code>, <code>spend</code>, <code>last_order_days</code>; activity like <code>ordered within 30 days</code>.</p>
      ${err ? h`<div className="qe-error" id="qe-error" role="alert"><p><strong>${err.message}</strong></p>
        <p className="qe-muted">${err.end > err.start ? 'Line ' + line + ', character ' + col + '.' : ''}</p>
        ${err.fix && err.fix.replace !== undefined ? h`<${Btn} kind="secondary" size="sm" id="qe-fix" onClick=${applyFix}>Use “${err.fix.replace}”<//>` : null}</div>` : null}
      ${shown ? h`<div className=${'qe-read' + (typing || err ? ' is-stale' : '')} id="qe-read" aria-live="polite">
        <p className="qe-sentence" id="qe-sentence">${shown.rb.errors.length ? shown.rb.errors[0] : shown.rb.sentence}</p>
        <p className="qe-count num" id="qe-count"><strong>${shown.rb.count === null ? '–' : num(shown.rb.count)}</strong> ${shown.rb.count === 1 ? 'person' : 'people'} of ${num(shown.rb.total)}${typing || err ? ' (previous count while you type)' : ''}</p>
        ${shown.sm.people.length ? h`<p className="qe-label">A few of them</p><ul className="qe-people" id="qe-people">${shown.sm.people.map(function (x) {
          return h`<li key=${x.idx}><button type="button" className="qe-link" onClick=${function () { if (p.onOpenProfile) p.onOpenProfile(x.idx); }}>${x.label}</button> <span className="qe-muted num">${x.id}</span></li>`; })}</ul>` : null}
      </div>` : null}
      ${Details ? h`<${Details} id="qe-snips" summary="Snippets"><${Snippets} text=${text} ok=${parsed.ok && !!text.trim()} onInsert=${insert} /><//>` : null}
      ${Details ? h`<${Details} id="qe-help" summary="What you can write"><table className="qe-vocab"><caption className="qe-muted">Names and examples</caption><thead><tr><th scope="col">Name</th><th scope="col">Kind</th><th scope="col">Example</th></tr></thead><tbody>
        ${Q.vocabulary(world()).map(function (v) { return h`<tr key=${v.name}><td><code>${v.name}</code></td><td>${v.kind}</td><td><code>${v.example}</code></td></tr>`; })}</tbody></table><//>` : null}
    </div>`;
  }
  MC.views.QueryEditor = QueryEditor;
})();
