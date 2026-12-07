/* Marketing Cloud - the companion pane (L0 prototype of G1, G3 and G4; docs/NEXT-AGENTIC.md). The agent works beside you where you are.
   One collapsible pane on the right (a bottom sheet under 600 px) with one thread per context: Home, or the open design and its selected part.
   Quiet by default: collapsed it is one status line; it opens when you click it or when a moment (js/core/moments.js) has something for you.
   You can reply in the same thread ("shorter", "keep the price"); each turn goes to MC.ask skills through MC.threads and comes back as COMPONENTS.

   The component registry (G3): MC.ui.companion.register(type, Component) / MC.ui.companion.parts. The agent picks from it; there is no free HTML.
   Shipped: diff (before/after; Keep or Drop per pending edit, Keep all, or one Apply), chart (revenue with forecast), metric (a large number with a label),
   link (to an object), options (buttons: reply, act or answer), did (what the team already did, with Undo). A new type needs a cleaner in
   MC.threads.parts (data) and a renderer here (look). A renderer gets { part, turn, thread, host, index } and returns markup.

   Surfaces: Home (MC.ui.CompanionHost, mounted once in app.js) and the SMS builder (the shell, js/studio/builder.js, mounts the pane and the status line and draws
   presence and pending edits on the frame through MC.ui.companion.useBuilder). Presence is shown only while an agent is really working (a Claude call in flight);
   a rules answer is instant, so it lands with a "what I did" trail and no animation (rule 9). Nothing here saves a design: Keep goes through the builder's own undoable set. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.ui = MC.ui || {};
  var React = window.React, html = MC.html || (window.htm && window.htm.bind(React.createElement));
  if (!React || !html) return;
  var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef;
  var assign = Object.assign;
  var CP = MC.ui.companion = MC.ui.companion || {};
  var registry = CP.parts = CP.parts || {};
  CP.register = function (type, Comp) { registry[type] = Comp; return Comp; };

  function T() { return MC.threads; }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function world() { return MC.store && MC.store.getState ? MC.store.getState() : null; }
  function report(e) { if (window.console && console.error) console.error(e); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function Btn(p) { var B = ui('Button'); return B ? html`<${B} ...${p}>${p.children}<//>` : html`<button type="button" onClick=${p.onClick} disabled=${p.disabled}>${p.children}</button>`; }
  function Mark(p) { var C = ui('AgentMark'); return C ? html`<${C} id=${p.id} size=${p.size || 14} />` : null; }
  function toast(t) { try { MC.uiStore.addToast(t); } catch (e) { report(e); } }
  function goTo(route, focus) { if (MC.nav && MC.nav.go) MC.nav.go(route, focus); }
  function agentColor(id) { return ui('agentColor') ? MC.ui.agentColor(id) : '#4C6573'; }

  /* ======================= pane open state (UI only) ======================= */
  var openBy = {}, subs = [];
  function emit() { subs.slice().forEach(function (f) { try { f(); } catch (e) { report(e); } }); }
  CP.isOpen = function (surface) { return !!openBy[surface]; };
  CP.setOpen = function (surface, v) { if (!!openBy[surface] !== !!v) { openBy[surface] = !!v; emit(); } };
  CP.subscribe = function (f) { subs.push(f); return function () { subs = subs.filter(function (x) { return x !== f; }); }; };
  // re-renders on: pane open/close, live work starting or ending, a moment speaking
  function useCp() {
    var st = useState(0), set = st[1];
    useEffect(function () {
      var f = function () { set(function (n) { return n + 1; }); };
      var u1 = CP.subscribe(f), u2 = T() ? T().subscribe(f) : null, u3 = MC.moments ? MC.moments.subscribe(f) : null;
      return function () { u1(); if (u2) u2(); if (u3) u3(); };
    }, []);
  }
  // a moment speaks: open the pane it spoke in
  function useOpenOnMoment(surface, info) {
    useEffect(function () {
      if (!MC.moments) return undefined;
      return MC.moments.subscribe(function (m) {
        var th = T().get(world(), m.threadId);
        if (th && th.key === T().key(info)) CP.setOpen(surface, true);
      });
    }, [surface, T() && T().key(info)]);
  }

  /* ======================= a word-level diff (also used on the phone frame) ======================= */
  function wordDiff(a, b) {
    var x = String(a || '').split(/(\s+)/).filter(Boolean), y = String(b || '').split(/(\s+)/).filter(Boolean), n = x.length, m = y.length, i, j;
    if (n * m > 40000) return [{ t: 'del', v: a }, { t: 'ins', v: b }];
    var L = []; for (i = 0; i <= n; i++) { L.push(new Array(m + 1).fill(0)); }
    for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    var same = 0; for (var q = 0; q < n; q++) if (y.indexOf(x[q]) >= 0 && !/^\s+$/.test(x[q])) same++;
    if (same < 0.35 * Math.max(1, x.filter(function (t) { return !/^\s+$/.test(t); }).length)) return [{ t: 'del', v: String(a || '') }, { t: 'ins', v: String(b || '') }];
    var out = [], push = function (t, v) { var l = out[out.length - 1]; if (l && l.t === t) l.v += v; else out.push({ t: t, v: v }); };
    i = 0; j = 0;
    while (i < n && j < m) {
      if (x[i] === y[j]) { push('same', x[i]); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) { push('del', x[i]); i++; }
      else { push('ins', y[j]); j++; }
    }
    while (i < n) push('del', x[i++]);
    while (j < m) push('ins', y[j++]);
    return out;
  }
  CP.wordDiff = wordDiff;
  // DiffText: the marked change. Removed words are struck through and shown in the "removed" colour, added words underlined; never colour alone.
  function DiffText(p) {
    var segs = wordDiff(p.before, p.after);
    return html`<span className=${cx('cp-dt', p.className)}>${segs.map(function (s, i) {
      return s.t === 'del' ? html`<del key=${i} className="cp-del"><span className="cp-sr">removed: </span>${s.v}</del>` : (s.t === 'ins' ? html`<ins key=${i} className="cp-ins"><span className="cp-sr">added: </span>${s.v}</ins>` : html`<span key=${i}>${s.v}</span>`);
    })}</span>`;
  }
  CP.DiffText = DiffText;

  /* ======================= running a logged action from a button ======================= */
  function runAct(act) {
    var w = world(), inv = [], r;
    if (act.type === 'mission/answer' && MC.missions && MC.missions.answer) {
      r = MC.missions.answer(act.payload.id, act.payload.askId, act.payload.answer);
      return { ok: !!(r && r.ok !== false), error: r && r.error, undo: [] };
    }
    try { inv = MC.catalog.inverse(w, act) || []; } catch (e) { inv = []; }
    r = MC.store.dispatch(act);
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'That did not go through.' };
    return { ok: true, undo: MC.catalog.substituteCreated(inv, r.created || []) };
  }
  function afterAct(label, r) {
    toast({ text: label, tone: 'good', actions: r.undo && r.undo.length && MC.commands && MC.commands.undo ? [{ label: 'Undo', kind: 'run', run: function () { return MC.commands.undo(r.undo, { toast: toast }); } }] : [] });
  }

  /* ======================= the registry: how each part looks ======================= */
  function resolvedOf(turn, key) { return (turn.resolved || {})[key]; }

  CP.register('diff', function DiffPart(p) {
    var part = p.part, turn = p.turn, th = p.thread, host = p.host, apply = part.apply, idx = p.index;
    if (apply) {
      var key = 'apply:' + idx, st = resolvedOf(turn, key);
      function doApply() {
        var r = runAct(apply);
        if (!r.ok) { toast({ text: r.error, tone: 'crit', actions: [] }); return; }
        T().resolve(th.id, turn.id, key, 'applied'); afterAct('Done. The change is in.', r);
        if (part.then) goTo(part.then.route, part.then.focus);
      }
      return html`<div className="cp-diff" role="group" aria-label="What would change">
        <table className="cp-tbl"><caption className="cp-sr">What would change</caption><thead className="cp-sr"><tr><th scope="col">What</th><th scope="col">Now</th><th scope="col">After</th></tr></thead>
          <tbody>${part.items.map(function (it) { return html`<tr key=${it.key}><th scope="row">${it.label}</th><td className="cp-was">${it.before}</td><td className="cp-now">${it.after}</td></tr>`; })}</tbody></table>
        ${st ? html`<p className="cp-state">${st === 'applied' ? 'Applied.' : 'Not applied.'}</p>` : html`<div className="cp-acts"><${Btn} kind="primary" size="sm" onClick=${doApply}>Apply<//><${Btn} kind="ghost" size="sm" onClick=${function () { T().resolve(th.id, turn.id, key, 'dismissed'); }}>Not now<//></div>`}
      </div>`;
    }
    // pending edits on the open object
    var pend = T().pending(world(), th.objectKey), mine = {};
    pend.forEach(function (x) { if (x.turnId === turn.id) mine[x.key] = true; });
    var openItems = part.items.filter(function (it) { return mine[it.key] && !(host && host.stale && host.stale(it)); });
    return html`<div className="cp-diff" role="group" aria-label="Suggested changes">
      <ul className="cp-edits">${part.items.map(function (it) {
        var st = resolvedOf(turn, it.key), isOpen = !!mine[it.key], stale = isOpen && host && host.stale && host.stale(it), status = st === 'kept' ? 'Kept' : (st === 'dropped' ? 'Dropped' : (stale ? 'You changed this since. Ask again for a new one.' : (!isOpen ? 'Replaced by a newer suggestion.' : '')));
        return html`<li key=${it.key} className=${cx('cp-edit', st && 'is-' + st, stale && 'is-stale', !isOpen && !st && 'is-old')} data-field=${it.field || ''}>
          <p className="cp-edit-l">${it.label}</p>
          <p className="cp-edit-t"><${DiffText} before=${it.before} after=${it.after} /></p>
          ${status ? html`<p className="cp-state">${status}</p>` : null}
          ${isOpen && !stale && host ? html`<div className="cp-acts">
            <${Btn} kind="primary" size="sm" className="cp-keep" onClick=${function () { host.keep([it]); }} aria-label=${'Keep the change to ' + it.label.toLowerCase()}>Keep<//>
            <${Btn} kind="secondary" size="sm" className="cp-drop" onClick=${function () { host.drop([it]); }} aria-label=${'Drop the change to ' + it.label.toLowerCase()}>Drop<//>
            ${it.part && host.select ? html`<${Btn} kind="ghost" size="sm" onClick=${function () { host.select(it.part); }}>Show<//>` : null}</div>` : null}
        </li>`;
      })}</ul>
      ${openItems.length > 1 && host ? html`<div className="cp-acts"><${Btn} kind="primary" size="sm" className="cp-keep-all" onClick=${function () { host.keep(openItems); }}>Keep all (${openItems.length})<//><${Btn} kind="ghost" size="sm" className="cp-drop-all" onClick=${function () { host.drop(openItems); }}>Drop all<//></div>` : null}
    </div>`;
  });

  CP.register('metric', function MetricPart(p) {
    return html`<p className="cp-metric"><strong className="num cp-metric-v">${p.part.value}</strong> <span className="cp-metric-l">${p.part.label}${p.part.note ? ' · ' + p.part.note : ''}</span></p>`;
  });

  CP.register('link', function LinkPart(p) {
    var l = p.part;
    return html`<p className="cp-link"><a href=${'#' + l.route} onClick=${function (e) { e.preventDefault(); goTo(l.route, l.focus); }}>${l.label}</a></p>`;
  });

  CP.register('chart', function ChartPart(p) {
    var C = MC.charts, fc = null;
    if (p.part.chart === 'revenue') { try { fc = MC.select.forecast(world(), { month: true, metric: 'revenue' }); } catch (e) { fc = null; } }
    if (!C || !fc || !(fc.actual || []).length) return html`<p className="cp-state">The chart appears once a full day of results is in.</p>`;
    var Ch = C.ForecastChart || C.LineChart, money = function (n) { return MC.fmt.money(n, { compact: true }); };
    return html`<figure className="cp-chart"><${Ch} actual=${fc.actual} forecast=${fc.points} goal=${fc.goal ? { value: fc.goal, label: 'Plan' } : null} cumulative=${true} height=${170} yFormat="moneyCompact" label="Revenue" />
      ${p.part.caption ? html`<figcaption className="cp-cap">${p.part.caption}</figcaption>` : null}</figure>`;
  });

  CP.register('options', function OptionsPart(p) {
    var part = p.part, turn = p.turn, th = p.thread, host = p.host, key = 'o' + p.index, st = resolvedOf(turn, key), Det = ui('Details');
    function pick(o, i) {
      if (o.reply) { host.reply(o.reply); return; }
      if (o.ctx) { host.redo(o.ctx, turn); return; }
      if (o.act) {
        var r = runAct(o.act);
        if (!r.ok) { toast({ text: r.error, tone: 'crit', actions: [] }); return; }
        T().resolve(th.id, turn.id, key, 'picked');
        afterAct((o.label.replace(/\s\+[\d,]+ to [\d,]+.*$/, '')) + ': done.' + (part.undo ? ' ' + part.undo : ''), r);
      }
    }
    var buttons = part.options.some(function (o) { return o.reply; }) && !p.latest ? null : html`<div className="cp-acts" role="group" aria-label=${part.title || 'Choices'}>${part.options.map(function (o, i) {
      return html`<${Btn} key=${i} size="sm" kind=${o.primary ? 'primary' : 'secondary'} disabled=${!!st} onClick=${function () { pick(o, i); }}>${o.label}<//>`;
    })}</div>`;
    return html`<div className=${cx('cp-opts', part.title && 'is-decision')}>
      ${part.title ? html`<p className="cp-q">${part.agentId ? html`<${Mark} id=${part.agentId} size=${13} /> ` : null}${part.title}</p>` : null}
      ${buttons}
      ${st ? html`<p className="cp-state">Done.</p>` : null}
      ${part.why && Det ? html`<${Det} summary="Why, and how to undo"><p className="cp-why-t">${part.why}</p>${part.undo ? html`<p className="cp-why-t">${part.undo}</p>` : null}<//>` : null}
    </div>`;
  });

  CP.register('did', function DidPart(p) {
    var part = p.part, turn = p.turn, th = p.thread;
    return html`<div className="cp-did"><p className="cp-q">${part.title || 'Done by the team'}</p>
      <ul className="cp-did-l">${part.items.map(function (it, i) {
        var key = 'u' + p.index + '.' + i, st = resolvedOf(turn, key);
        function undo() { var r = runAct(it.undo); if (!r.ok) { toast({ text: r.error, tone: 'crit', actions: [] }); return; } T().resolve(th.id, turn.id, key, 'undone'); toast({ text: 'Undone: ' + it.text.slice(0, 80), tone: 'good', actions: [] }); }
        return html`<li key=${i} className="cp-did-r"><span className="cp-did-t">${it.agentId ? html`<${Mark} id=${it.agentId} size=${13} /> ` : null}${it.text}</span>
          ${st ? html`<span className="cp-state">Undone</span>` : (it.undo ? html`<${Btn} size="sm" kind="secondary" onClick=${undo} aria-label=${'Undo: ' + it.text.slice(0, 60)}>Undo<//>` : null)}</li>`;
      })}</ul></div>`;
  });

  /* ======================= one turn ======================= */
  function Trail(p) {
    var r = p.turn.result || {}, steps = r.steps || [], brain = p.turn.brain === 'claude' ? 'Written by Claude.' : 'Written by rules.';
    if (!steps.length) return null;
    return html`<details className="cp-trail" open=${!!p.open}><summary>What I did</summary><ol className="cp-steps">${steps.map(function (s, i) { return html`<li key=${i}>${s}</li>`; })}</ol><p className="cp-brain">${brain}</p></details>`;
  }
  function AgentTurn(p) {
    var th = p.thread, turn = p.turn, live = T().live(th.id), working = live && live.turnId === turn.id, role = T().shortRole(turn.roleId);
    if (working) {
      var field = live.field ? { text: 'Message' }[live.field] || '' : '';
      return html`<li className="cp-turn is-agent is-working" data-turn=${turn.id}>
        <p className="cp-who"><${Mark} id=${T().agentOf(turn.roleId)} size=${14} /> <b>${role}</b></p>
        <p className="cp-say" role="status">${live.text === 'brief' ? role + ' is writing your brief.' : role + ' is ' + (live.field ? 'editing your ' + (live.part && live.part !== 'text' ? live.part : 'message').toLowerCase() : 'working on it') + '.'}</p>
        <ol className="cp-steps cp-live" aria-label="What is happening now">${live.steps.map(function (s, i) { return html`<li key=${i}>${s}</li>`; })}</ol></li>`;
    }
    var res = turn.result || { parts: [] };
    return html`<li className=${cx('cp-turn', 'is-agent', turn.moment && 'is-moment')} data-turn=${turn.id} data-role=${turn.roleId}>
      <p className="cp-who"><${Mark} id=${T().agentOf(turn.roleId)} size=${14} /> <b>${role}</b></p>
      <p className="cp-say">${turn.text}</p>
      ${res.parts.map(function (part, i) {
        var R = registry[part.type];
        return R ? html`<${R} key=${i} part=${part} index=${i} turn=${turn} thread=${th} host=${p.host} latest=${p.latest} />` : null;
      })}
      ${turn.moment && turn.moment.why ? html`<p className="cp-why">Why now: ${turn.moment.why}</p>` : null}
      <${Trail} turn=${turn} open=${p.latest && !turn.moment} />
    </li>`;
  }
  function YouTurn(p) { return html`<li className="cp-turn is-you" data-turn=${p.turn.id}><p className="cp-you"><span className="cp-sr">You said: </span>${p.turn.text}</p></li>`; }

  /* ======================= status line, header and pane ======================= */
  function statusOf(w, info, th) {
    var live = th && T().live(th.id), role = T().shortRole(th ? th.roleId : (info.builder ? 'copy' : 'lead'));
    if (live) return role + ' is ' + (live.field ? 'editing your ' + (info.partLabel || 'message').toLowerCase() : 'working') + '.';
    var last = th ? T().latestAgentTurn(th) : null;
    if (last) {
      var pend = T().pending(w, th.objectKey).length;
      if (pend) return role + ' suggests ' + (pend === 1 ? 'a change' : pend + ' changes') + '. Keep or drop it.';
      return role + ': ' + last.text;
    }
    return info.builder ? role + ' is looking at your ' + (info.partLabel || 'message').toLowerCase() + '. Ask for a change.' : role + ' has nothing for you yet.';
  }
  function Status(p) {   // the one collapsed line
    useCp();
    var w = world(), info = p.info, th = T().byKey(w, T().key(info)), open = CP.isOpen(p.surface), text = statusOf(w, info, th), live = th && T().live(th.id);
    var agent = th ? T().agentOf(th.roleId) : (info.builder ? 'copy' : 'lead');
    return html`<button type="button" className=${cx('cp-strip', p.className, open && 'is-open', live && 'is-working')} id=${'cp-toggle-' + p.surface} aria-expanded=${open ? 'true' : 'false'} aria-controls=${'cp-pane-' + p.surface}
      onClick=${function () { CP.setOpen(p.surface, !open); }}>
      <${Mark} id=${agent} size=${14} /><span className="cp-strip-t">${text}</span><span className="cp-strip-a">${open ? 'Hide' : 'Open'}</span></button>`;
  }
  function Pane(p) {
    useCp();
    var w = world(), info = p.info, surface = p.surface, th = T().byKey(w, T().key(info)), host = p.host, logRef = useRef(null), inRef = useRef(null);
    var ts = useState(''), text = ts[0], setText = ts[1];
    var role = th ? th.roleId : (info.builder ? 'copy' : 'lead'), turns = th ? th.turns : [], lastAgent = T().latestAgentTurn(th), n = turns.length;
    useEffect(function () { var el = logRef.current; if (!el) return; var ts = el.querySelectorAll('.cp-turn.is-agent'), last = ts[ts.length - 1]; el.scrollTop = last ? Math.max(0, last.offsetTop - 8) : 0; }, [n, th && th.id, lastAgent && lastAgent.brain]);
    function send(t) { t = String(t || '').trim(); if (t.length < 2) return; setText(''); host.send(t); }
    var h = host;
    var steps = assign({}, h, { reply: send, redo: function (c, turn) { var prior = null; for (var i = 0; i < turns.length; i++) if (turns[i].id === turn.id && i > 0) prior = turns[i - 1]; host.send(prior ? prior.text : 'Help me with this', c); } });
    var title = T().shortRole(role) + ', looking at ' + (th ? th.label : info.label);
    return html`<aside className=${cx('cp', 'cp--' + surface, p.className)} id=${'cp-pane-' + surface} aria-label=${'Companion. ' + title} data-surface=${surface}>
      <header className="cp-head">
        <${Mark} id=${T().agentOf(role)} size=${16} />
        <h2 className="cp-title" id=${'cp-title-' + surface}>${title}</h2>
        <button type="button" className="cp-x" aria-label="Collapse the companion" onClick=${function () { CP.setOpen(surface, false); var b = document.getElementById('cp-toggle-' + surface); if (b) b.focus(); }}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg></button>
      </header>
      <ol className="cp-log" ref=${logRef} role="log" aria-live="polite" aria-relevant="additions text" aria-label="Conversation" tabIndex="0">
        ${turns.length ? turns.map(function (t) { return t.by === 'you' ? html`<${YouTurn} key=${t.id} turn=${t} />` : html`<${AgentTurn} key=${t.id} thread=${th} turn=${t} host=${steps} latest=${lastAgent && lastAgent.id === t.id} />`; })
          : html`<li className="cp-empty">${info.builder ? 'Ask for a change to the ' + (info.partLabel || 'message').toLowerCase() + ', for example “make it shorter”. I will show it on the phone and you decide.' : 'Ask the team something, or wait: I will tell you when something needs you.'}</li>`}
      </ol>
      <form className="cp-reply" onSubmit=${function (e) { e.preventDefault(); send(text); }}>
        <label className="cp-sr" htmlFor=${'cp-in-' + surface}>${'Reply to ' + T().shortRole(role)}</label>
        <input id=${'cp-in-' + surface} ref=${inRef} className="cp-in" type="text" autoComplete="off" maxLength="400" value=${text} onChange=${function (e) { setText(e.target.value); }}
          placeholder=${info.builder ? 'Reply: “shorter”, “keep the price”' : 'Ask the team'} />
        <${Btn} kind="primary" size="sm" type="submit" className="cp-send" disabled=${text.trim().length < 2}>Send<//>
      </form>
    </aside>`;
  }
  CP.Status = Status;
  CP.Pane = Pane;

  /* ======================= Home ======================= */
  var HOME = { route: 'home', object: null, part: '', label: 'Home', builder: null };
  function homeHost() {
    return {
      send: function (t, extra) { return T().send(HOME, t, extra); },
      keep: function () {}, drop: function () {}, stale: function () { return false; }
    };
  }
  MC.ui.CompanionHost = function CompanionHost(p) {
    useCp();
    var w = world(), route = p.route, on = route === 'home' && !!(w && w.meta);
    var open = CP.isOpen('home'), host = useRef(null);
    if (!host.current) host.current = homeHost();
    useOpenOnMoment('home', HOME);
    useEffect(function () {
      if (!on || !MC.moments) return;
      var r = MC.moments.fire('home-open', HOME);
      if (r && r.shown) CP.setOpen('home', true);
    }, [on]);
    useEffect(function () {
      var b = document.body;
      b.classList.toggle('cp-open', on && open); b.classList.toggle('cp-strip-on', on && !open);
      return function () { b.classList.remove('cp-open'); b.classList.remove('cp-strip-on'); };
    }, [on, open]);
    if (!on) return null;
    return open ? html`<${Pane} surface="home" info=${HOME} host=${host.current} />` : html`<div className="cp-dock"><${Status} surface="home" info=${HOME} /></div>`;
  };

  /* ======================= builders (the shell calls this) ======================= */
  /* useBuilder({ world, kind, doc, selId, selLabel, fields, commit, select, spec }) ->
       { info, host, agent, ask(text), onSave(res, doc), pane, status, open }
     `agent` goes to the frame: { pending: {field: {item, threadId, turnId, key}}, presence: {field, part, label, color}|null, keep(fields), drop(fields) }. */
  CP.useBuilder = function (o) {
    useCp();
    MC.hooks.useSelect(function (x) { return x && x.threads; });   // the store mutates the world in place: the threads slice is what changes
    var cfg = o.spec && o.spec.companion, w = world() || o.world, seq = useRef(null);
    if (seq.current === null) seq.current = o.doc.id || ('new-' + ((w.threads && w.threads.seq) || 0));
    var objId = seq.current;   // fixed for this open, so a first Save (which gives the design an id) does not lose the thread
    var object = { kind: o.kind, id: objId }, objectKey = T().objectKey(object), partLabel = o.selLabel || 'Message';
    var info = { route: 'studio', object: object, part: o.selId || 'text', label: 'your ' + (cfg && cfg.name || o.kind) + ': ' + partLabel, partLabel: partLabel, builder: o.kind, fields: o.fields, roleId: cfg && cfg.role || 'copy' };
    var fieldsRef = useRef(o.fields); fieldsRef.current = o.fields;
    var ctxRef = useRef(info); ctxRef.current = info;
    function current(field) { return T().getPath(fieldsRef.current, field); }
    function applyItems(items, outcome) {
      var list = items.filter(Boolean);
      if (!list.length) return;
      if (outcome === 'kept') o.commit(function (cur) { var x = cur; list.forEach(function (it) { x = T().setPath(x, it.field, it.value !== undefined ? it.value : it.after); }); return x; });
      var pend = T().pending(world(), objectKey);
      list.forEach(function (it) { var pd = pend.filter(function (q) { return q.item.field === it.field; })[0]; if (pd) T().resolve(pd.threadId, pd.turnId, pd.key, outcome); });
      if (outcome === 'kept' && o.announce) o.announce(list.length === 1 ? 'Kept the change. Undo brings your version back.' : 'Kept ' + list.length + ' changes. Undo brings your version back.');
    }
    var host = {
      send: function (t, extra) { CP.setOpen('builder', true); return T().send(assign({}, ctxRef.current, { fields: fieldsRef.current }), t, extra); },
      keep: function (items) { applyItems(items, 'kept'); }, drop: function (items) { applyItems(items, 'dropped'); },
      stale: function (it) { return !!it.field && current(it.field) !== it.before; },
      select: o.select
    };
    var pend = {}, pending = T().pending(w, objectKey);
    pending.forEach(function (x) { var lv = T().live(x.threadId); if (lv && lv.turnId === x.turnId) return; if (x.item.field && current(x.item.field) === x.item.before) pend[x.item.field] = x; });
    var working = T().workingOn(w, objectKey)[0] || null;
    var presence = working ? { field: working.field, part: working.part, roleId: working.roleId, label: T().shortRole(working.roleId) + ' is editing', color: agentColor(T().agentOf(working.roleId)) } : null;
    var agent = { pending: pend, presence: presence, color: agentColor(T().agentOf(info.roleId)), keep: function (fields) { applyItems(fields.map(function (f) { return pend[f] && pend[f].item; }), 'kept'); }, drop: function (fields) { applyItems(fields.map(function (f) { return pend[f] && pend[f].item; }), 'dropped'); } };
    useOpenOnMoment('builder', info);
    var open = CP.isOpen('builder');
    return {
      info: info, host: host, agent: agent, open: open, objectKey: objectKey,
      ask: function (text) { return host.send(text); },
      onSave: function (res, doc, extra) { if (MC.moments) MC.moments.fire('save', ctxRef.current, assign({ doc: doc, res: res }, extra || {})); },
      pane: open ? html`<${Pane} surface="builder" info=${info} host=${host} />` : null,
      status: html`<${Status} surface="builder" info=${info} className="cp-strip--bar" />`
    };
  };
})();
