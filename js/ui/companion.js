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
  var notes = {};   // a short line beside the pane title, such as "Step 2 of 6" (UI only)
  CP.setNote = function (text) { text = String(text || ''); if (notes.all !== text) { notes.all = text; emit(); } };
  CP.note = function () { return notes.all || ''; };
  CP.subscribe = function (f) { subs.push(f); return function () { subs = subs.filter(function (x) { return x !== f; }); }; };
  // re-renders on: pane open/close, live work starting or ending, a moment speaking
  function useCp() {
    var st = useState(0), set = st[1];
    useEffect(function () {
      var f = function () { set(function (n) { return n + 1; }); };
      var u1 = CP.subscribe(f), u2 = T() ? T().subscribe(f) : null, u3 = MC.moments ? MC.moments.subscribe(f) : null;
      f();   // a child may have set the pane note before this subscription existed
      return function () { u1(); if (u2) u2(); if (u3) u3(); };
    }, []);
  }
  // a moment speaks: open the pane it spoke in
  function useOpenOnMoment(surface, info) {
    useEffect(function () {
      if (!MC.moments) return undefined;
      return MC.moments.subscribe(function (m) {
        var th = T().get(world(), m.threadId);
        var phone = window.matchMedia && window.matchMedia('(max-width: 599.98px)').matches;
        if (th && th.key === T().key(info) && !(surface === 'home' && (m.uninvited || m.id === 'brief' || m.id === 'recap')) && !(phone && surface === 'home' && m.uninvited)) CP.setOpen(surface, true);   // phones: a brief or a nudge waits as one line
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
  // How much of the old text a change replaces: 0 to 1. A rewrite (most words changed) reads badly as a word diff, so it is shown as the new text.
  function changeFrac(a, b) {
    var segs = wordDiff(a, b), words = function (v) { return String(v || '').split(/\s+/).filter(Boolean).length; }, del = 0, ins = 0, same = 0;
    segs.forEach(function (x) { var n = words(x.v); if (x.t === 'del') del += n; else if (x.t === 'ins') ins += n; else same += n; });
    var o = same + del, n = same + ins;
    return Math.max(o ? del / o : 0, n ? ins / n : 0);
  }
  CP.changeFrac = changeFrac;
  CP.isRewrite = function (a, b) { return !!String(a || '').trim() && changeFrac(a, b) >= 0.4; };
  // ChangeText: a small edit is the marked word diff; a rewrite is the NEW text with a quiet "Changed" marker and a "Show what changed" toggle.
  function ChangeText(p) {
    var st = useState(false), show = st[0], setShow = st[1], rewrite = CP.isRewrite(p.before, p.after);
    if (!rewrite) return html`<${DiffText} before=${p.before} after=${p.after} className=${p.className} />`;
    return html`<span className=${cx('cp-ct', p.className)}>
      ${show ? html`<${DiffText} before=${p.before} after=${p.after} />` : html`<span className="cp-ct-new">${p.after}</span>`}
      <span className="cp-ct-bar"><span className="cp-ct-mark">${show ? 'Changes shown' : 'Changed'}</span>
        <button type="button" className="cp-ct-tog" aria-pressed=${show ? 'true' : 'false'} onClick=${function (e) { e.stopPropagation(); setShow(!show); }}>${show ? 'Hide what changed' : 'Show what changed'}</button></span></span>`;
  }
  CP.ChangeText = ChangeText;
  function sizeLine(before, after, units) {
    if (typeof after !== 'string') return 'changes';
    if (units && before) return units[0] + ' ' + String.fromCharCode(8594) + ' ' + units[1] + ' characters';
    var a = Array.from(String(before || '')).length, b = Array.from(after).length;
    return before ? a + ' ' + String.fromCharCode(8594) + ' ' + b + ' characters' : 'new, ' + b + ' characters';
  }

  /* ======================= running a logged action from a button ======================= */
  function runAct(act) {
    var w = world(), inv = [], r;
    if (act.type === 'mission/answer' && MC.missions && MC.missions.answerAndTell) {   // answers a goal question the same way on every surface: one sentence, one Undo
      r = MC.missions.answerAndTell(act.payload.id, act.payload.askId, act.payload.answer);
      return { ok: !!(r && r.ok !== false), error: r && r.error, undo: [], told: true };
    }
    try { inv = MC.catalog.inverse(w, act) || []; } catch (e) { inv = []; }
    r = MC.store.dispatch(act);
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'That did not go through.' };
    return { ok: true, undo: MC.catalog.substituteCreated(inv, r.created || []) };
  }
  function afterAct(label, r) {
    if (r && r.told) return;   // the action already said what happened, with its Undo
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
    /* round 5 (finding 11): a delegated task is a ledger: one list of what was done, each part with its effect and "Undo this part"; Keep all and Drop all are one bar pinned under the conversation */
    if (turn.intent && turn.intent.delegate && host) {
      var Detl = ui('Details');
      return html`<div className="cp-diff cp-ledger" role="group" aria-label="What was done">
        <ol className="cp-edits r5b-ledger">${part.items.map(function (it, i) {
          var st = resolvedOf(turn, it.key), isOpen = !!mine[it.key], stale = isOpen && host.stale && host.stale(it), status = st === 'kept' ? 'Kept' : (st === 'dropped' ? 'Undone' : (stale ? 'You changed this since.' : (!isOpen ? 'Replaced by a newer suggestion.' : '')));
          var words = html`<p className="cp-edit-t"><${ChangeText} before=${it.before} after=${it.after} /></p>`;
          return html`<li key=${it.key} className=${cx('cp-edit', 'r5b-row', st && 'is-' + st, stale && 'is-stale', !isOpen && !st && 'is-old', isOpen && !stale && !st && 'is-pending')} data-field=${it.field || ''}>
            <span className="r5b-n" aria-hidden="true">${i + 1}</span>
            <div className="r5b-body">
              <p className="cp-edit-s"><b className="cp-edit-l">${it.label}</b> <span className="cp-edit-n">${sizeLine(it.before, it.after, it.units)}</span></p>
              ${status ? html`<p className="cp-state">${status}</p>` : null}
              ${Detl ? html`<${Detl} summary="The words">${words}<//>` : words}
              ${isOpen && !stale ? html`<div className="cp-acts"><${Btn} kind="ghost" size="sm" className="cp-drop r5b-undo" onClick=${function () { host.drop([it]); }} aria-label=${'Undo this part: ' + it.label.toLowerCase()}>Undo this part<//>
                ${it.part && host.select ? html`<${Btn} kind="ghost" size="sm" onClick=${function () { host.select(it.part); }}>Show on the frame<//>` : null}</div>` : null}
            </div></li>`;
        })}</ol></div>`;
    }
    return html`<div className="cp-diff" role="group" aria-label="Suggested changes">
      <ul className="cp-edits">${part.items.map(function (it) {
        var st = resolvedOf(turn, it.key), isOpen = !!mine[it.key], stale = isOpen && host && host.stale && host.stale(it), status = st === 'kept' ? 'Kept' : (st === 'dropped' ? 'Dropped' : (stale ? 'You changed this since. Ask again for a new one.' : (!isOpen ? 'Replaced by a newer suggestion.' : '')));
        var Det = ui('Details'), words = html`<p className="cp-edit-t"><${ChangeText} before=${it.before} after=${it.after} /></p>`;
        return html`<li key=${it.key} className=${cx('cp-edit', st && 'is-' + st, stale && 'is-stale', !isOpen && !st && 'is-old', isOpen && !stale && !st && 'is-pending')} data-field=${it.field || ''}>
          <p className="cp-edit-s"><b className="cp-edit-l">${it.label}</b> <span className="cp-edit-n">${sizeLine(it.before, it.after, it.units)}</span></p>
          ${status ? html`<p className="cp-state">${status}</p>` : null}
          ${isOpen && !stale && host ? html`<div className="cp-acts">
            <${Btn} kind="primary" size="sm" className="cp-keep" onClick=${function () { host.keep([it]); }} aria-label=${'Keep the change to ' + it.label.toLowerCase()}>Keep<//>
            <${Btn} kind="secondary" size="sm" className="cp-drop" onClick=${function () { host.drop([it]); }} aria-label=${'Drop the change to ' + it.label.toLowerCase()}>Drop<//>
            ${it.part && host.select ? html`<${Btn} kind="ghost" size="sm" onClick=${function () { host.select(it.part); }}>Show on the frame<//>` : null}</div>` : null}
          ${Det ? html`<${Det} summary="The words">${words}<//>` : words}
        </li>`;
      })}</ul>
      ${openItems.length > 1 && host ? html`<div className="cp-acts"><${Btn} kind="primary" size="sm" className="cp-keep-all" onClick=${function () { host.keep(openItems); }}>Keep all (${openItems.length})<//><${Btn} kind="ghost" size="sm" className="cp-drop-all" onClick=${function () { host.drop(openItems); }}>Drop all<//></div>` : null}
    </div>`;
  });

  CP.register('metric', function MetricPart(p) {
    return html`<p className="cp-metric"><strong className="num cp-metric-v">${p.part.value}</strong> <span className="cp-metric-l">${p.part.label}${p.part.note ? ' · ' + p.part.note : ''}</span></p>`;
  });

  /* QA round: a command any agent understands runs through the palette's own runner, so it does exactly what the palette does */
  function cmdEnv() {
    return { go: function (r, f) { goTo(r, f); }, toast: toast,
      openGoal: function (text) { try { MC.uiStore.set({ drawer: 'goal', goalPrefill: text || null }); } catch (e) { report(e); } },
      openHelp: function (h) { if (MC.ui && MC.ui.openHelp) MC.ui.openHelp(h); },
      preview: function (req) { if (MC.ui && MC.ui.openPreview) MC.ui.openPreview(req); },
      openAsk: function (a) { if (MC.ui && MC.ui.openAsk) MC.ui.openAsk({ text: a.text, roleId: a.roleId, object: null }); } };
  }
  function runCmd(it) { try { return MC.commands.run(it.run, cmdEnv()); } catch (e) { report(e); return { ok: false }; } }
  CP.runCmd = runCmd;
  CP.register('commands', function CommandsPart(p) {
    var part = p.part, turn = p.turn, th = p.thread, Btn = ui('Button');
    return html`<div className="cp-cmds">${part.items.map(function (it, i) {
      var key = 'c' + p.index + '-' + i, st = resolvedOf(turn, key);
      return html`<div className="cp-cmd" key=${key}>
        <${Btn} kind=${i === 0 ? 'primary' : 'secondary'} size="sm" id=${'cp-cmd-' + it.id.replace(/[^a-z0-9-]+/gi, '-')} disabled=${!!it.disabled || st === 'picked'}
          onClick=${function () { var r = runCmd(it); if (r && r.ok !== false) T().resolve(th.id, turn.id, key, 'picked'); }}>${st === 'picked' && !it.auto ? 'Done: ' + it.title : it.title}<//>
        ${it.disabled || it.sub ? html`<p className="cp-cmd-sub">${it.disabled || it.sub}</p>` : null}</div>`;
    })}</div>`;
  });
  // After a send: a command marked auto (open a page, a drawer, your undo) runs at once, like pressing Enter in the palette.
  CP.autoRun = function (info) {
    try {
      var th = T().byKey(world(), T().key(info)), turn = T().latestAgentTurn(th);
      if (!turn || !/^fd-/.test(turn.skillId || '') || !turn.result) return;
      (turn.result.parts || []).forEach(function (pt, pi) { if (pt.type === 'commands' && pt.items[0] && pt.items[0].auto && !pt.items[0].disabled) { runCmd(pt.items[0]); T().resolve(th.id, turn.id, 'c' + pi + '-0', 'picked'); } });
    } catch (e) { report(e); }
  };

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

  // When every button of a decision acts on something that is no longer open (answered or approved on another page), say so instead of offering it.
  function decidedElsewhere(w, options) {
    var acts = (options || []).filter(function (o) { return o.act; }), said = null;
    if (!w || !acts.length) return null;
    var all = acts.every(function (o) {
      var a = o.act, pl = a.payload || {}, m, ask, x;
      if (a.type === 'mission/answer') {
        m = w.missions && w.missions.byId && w.missions.byId[pl.id]; ask = m && (m.asks || []).filter(function (q) { return q.id === pl.askId; })[0];
        if (ask && ask.status !== 'open') { said = 'Answered: ' + (ask.answer || 'decided') + '.'; return true; }
        return false;
      }
      if (a.type === 'proposal/approve' || a.type === 'proposal/reject') {
        x = w.proposals && w.proposals.byId && w.proposals.byId[pl.id];
        if (x && x.status !== 'pending') { said = x.status === 'applied' || x.status === 'auto' ? 'Approved.' : 'Decided.'; return true; }
      }
      return false;
    });
    return all ? said : null;
  }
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
    if (MC.hooks && MC.hooks.useSelect && MC.store && MC.store.version) MC.hooks.useSelect(function () { return MC.store.version(); });   // decided somewhere else: this card must show it
    var gone = decidedElsewhere(world(), part.options);
    var buttons = gone ? null : part.options.some(function (o) { return o.reply; }) && !p.latest ? null : html`<div className="cp-acts" role="group" aria-label=${part.title || 'Choices'}>${part.options.map(function (o, i) {
      return html`<${Btn} key=${i} size="sm" kind=${o.primary ? 'primary' : 'secondary'} disabled=${!!st} onClick=${function () { pick(o, i); }}>${o.label}<//>`;
    })}</div>`;
    return html`<div className=${cx('cp-opts', part.title && 'is-decision')}>
      ${part.title ? html`<p className="cp-q">${part.agentId ? html`<${Mark} id=${part.agentId} size=${13} /> ` : null}${part.title}</p>` : null}
      ${buttons}
      ${gone ? html`<p className="cp-state" role="status">${gone}</p>` : (st ? html`<p className="cp-state">Done.</p>` : null)}
      ${part.why && Det ? html`<${Det} summary="Why, and how to undo"><p className="cp-why-t">${part.why}</p>${part.undo ? html`<p className="cp-why-t">${part.undo}</p>` : null}<//>` : null}
    </div>`;
  });

  /* Lane U: a delegated task: each part, in order, with where it stands. Stop ends it and keeps what landed. */
  CP.register('task', function TaskPart(p) {
    var part = p.part, th = p.thread, lv = th && T().taskLive(th.id), running = part.state === 'running' && !!lv && lv.turnId === p.turn.id;
    var WORD = { queued: 'Waiting', working: 'Writing', done: 'On the frame', skipped: 'Left to you' };
    var plain = part.state === 'done' && !part.items.some(function (x) { return x.state === 'skipped'; });   /* all landed: the cards below say it all */
    return html`<div className=${cx('cp-task', 'pz-task', 'is-' + (running ? 'running' : part.state))} data-task=${part.state}>
      ${plain ? null : html`<ol className="cp-task-l pz-task-l" aria-label=${'Parts of the task: ' + part.done + ' of ' + part.total + ' done'}>${part.items.map(function (it, i) { return html`<li key=${i} className=${cx('pz-task-i', 'is-' + it.state)}><span className="pz-task-n">${it.label}</span> <span className="pz-task-s">${it.note || WORD[it.state]}</span></li>`; })}</ol>`}
      ${running ? html`<div className="cp-acts"><${Btn} kind="secondary" size="sm" className="pz-stop" id="cp-stop" onClick=${function () { T().stopTask(th.id); }}>Stop<//><span className="pz-task-h">Stop keeps what is already on the frame.</span></div>` : null}</div>`;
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

  /* ---- three versions to pick from ---- */
  function pct(x) { return (x * 100).toFixed(1).replace(/\.0$/, '') + '%'; }
  // true when every version has an estimate and the ranges all overlap: then the model cannot tell them apart and per-version numbers say nothing
  CP.noRealDifference = function (items) {
    var ps = (items || []).map(function (v) { return v.predict; });
    if (ps.length < 2 || ps.some(function (x) { return !x; })) return false;
    return Math.max.apply(null, ps.map(function (x) { return x.lo; })) <= Math.min.apply(null, ps.map(function (x) { return x.hi; }));
  };
  CP.NO_DIFF = 'The copy model sees no real difference between these; pick on voice.';
  CP.register('variants', function VariantsPart(p) {
    var part = p.part, turn = p.turn, host = p.host, st = resolvedOf(turn, 'vars');
    return html`<div className="cp-vars" role="group" aria-label=${part.title || 'Versions'}>
      ${part.title ? html`<p className="cp-q">${part.title}</p>` : null}
      ${CP.noRealDifference(part.items) ? html`<p className="cp-var-d cp-var-same">${CP.NO_DIFF}</p>` : null}
      <ol className="cp-var-l">${part.items.map(function (v, i) {
        var pr = CP.noRealDifference(part.items) ? null : v.predict, on = resolvedOf(turn, 'var:' + v.key) === 'picked';
        return html`<li key=${v.key} className=${cx('cp-var', on && 'is-picked')} data-variant=${v.key}>
          <p className="cp-var-h"><b>${v.label}</b><span className="cp-var-n">${v.chars} characters</span></p>
          <p className="cp-var-t">${v.edits[0].after}</p>
          <p className="cp-var-d">${v.how}</p>
          ${pr ? html`<p className="cp-var-p">Copy model: score ${pr.score}${pr.delta ? ' (' + (pr.delta > 0 ? '+' : '') + pr.delta + ' vs now)' : ''}, click rate about ${pct(pr.lo)} to ${pct(pr.hi)}. An estimate, not a test.</p>` : null}
          ${st && !on ? null : (on ? html`<p className="cp-state">Picked. Keep or drop it on the frame.</p>` : html`<div className="cp-acts"><${Btn} kind=${i === 0 ? 'primary' : 'secondary'} size="sm" className="cp-var-use" onClick=${function () { host.pickVariant(v, turn, p.thread); }} aria-label=${'Use ' + v.label.toLowerCase()}>Use this one<//></div>`)}</li>`;
      })}</ol>
      ${!st ? html`<div className="cp-acts"><${Btn} kind="ghost" size="sm" onClick=${function () { host.dismissVariants(turn, p.thread); }}>None of these<//></div>` : (st === 'dismissed' ? html`<p className="cp-state">Not used.</p>` : null)}
    </div>`;
  });

  /* ---- what a review found (the same findings are pinned on the frame) ---- */
  CP.register('findings', function FindingsPart(p) {
    var part = p.part, turn = p.turn, host = p.host;
    return html`<ol className="cp-finds" aria-label="What the review found">${part.items.map(function (x) {
      var st = resolvedOf(turn, 'f:' + x.key), stale = host && host.findingStale && host.findingStale(x);
      return html`<li key=${x.key} className=${cx('cp-find', 'is-' + x.severity, (st || stale) && 'is-done')} data-finding=${x.key}>
        <span className="cp-pin" aria-hidden="true">${x.n}</span>
        <div className="cp-find-b"><p className="cp-find-t"><b>${x.title}</b> <span className="cp-find-c">${x.category}</span></p>
          ${x.detail ? html`<p className="cp-find-d">${x.detail}</p>` : null}
          ${st ? html`<p className="cp-state">${st === 'fixed' ? 'Fix is on the frame.' : 'Dismissed.'}</p>` : (stale ? html`<p className="cp-state">Already changed.</p>` : html`<div className="cp-acts">
            ${x.fix && host ? html`<${Btn} kind="secondary" size="sm" className="cp-fix" onClick=${function () { host.fixFinding(x, turn, p.thread); }}>${x.fixLabel || 'Fix it'}<//>` : null}
            ${x.part && host && host.select ? html`<${Btn} kind="ghost" size="sm" onClick=${function () { host.select(x.part); }}>Show<//>` : null}
            ${host ? html`<${Btn} kind="ghost" size="sm" onClick=${function () { host.dismissFinding(x, turn, p.thread); }} aria-label=${'Dismiss: ' + x.title}>Dismiss<//>` : null}</div>`)}</div></li>`;
    })}</ol>`;
  });

  /* ---- adapt to other channels ---- */
  var KIND_NAME = { sms: 'text message', push: 'push notification', social: 'social post' };
  CP.register('adapt', function AdaptPart(p) {
    var part = p.part, turn = p.turn, host = p.host, res = turn.resolved || {}, made = Object.keys(res).filter(function (k) { return /^adapt:/.test(k) && res[k] === 'made'; }).map(function (k) { var m = /^adapt:([a-z]+):(.+)$/.exec(k); return m ? { kind: m[1], id: m[2] } : null; }).filter(Boolean);
    var done = res['adapt'] === 'applied';
    return html`<div className="cp-adapt">
      <p className="cp-adapt-s">${part.kinds.map(function (k) { return KIND_NAME[k]; }).join(', ')}</p>
      ${done ? html`<ul className="cp-adapt-l">${made.map(function (m) { return html`<li key=${m.id}><span>${KIND_NAME[m.kind] || m.kind}</span> <${Btn} kind="secondary" size="sm" className="cp-adapt-open" onClick=${function () { host.openDraft(m); }} aria-label=${'Open the ' + (KIND_NAME[m.kind] || m.kind) + ' draft'}>Open the draft<//></li>`; })}
        ${!made.length ? html`<li className="cp-state">None of them had enough to go on. Add the offer and the date, then ask again.</li>` : null}</ul>` : html`<div className="cp-acts"><${Btn} kind="primary" size="sm" className="cp-adapt-go" onClick=${function () { host.adapt(part, turn, p.thread); }}>Make the drafts<//></div>`}
    </div>`;
  });

  /* ======================= one turn ======================= */
  function Trail(p) {
    var r = p.turn.result || {}, steps = (r.steps || []).filter(function (x) { return typeof x === 'string' && x.trim(); }), brain = p.turn.brain === 'claude' ? 'Written by Claude.' : 'Written by rules.';
    if (!steps.length) return null;   // never an empty "What I did"
    return html`<details className="cp-trail" open=${!!p.open}><summary>What I did</summary><ol className="cp-steps">${steps.map(function (s, i) { return html`<li key=${i}>${s}</li>`; })}</ol><p className="cp-brain">${brain}</p></details>`;
  }
  function AgentTurn(p) {
    var th = p.thread, turn = p.turn, live = T().live(th.id), working = live && live.turnId === turn.id, role = T().shortRole(turn.roleId);
    if (working && !live.task) {
      var field = live.field ? { text: 'Message' }[live.field] || '' : '';
      return html`<li className="cp-turn is-agent is-working" data-turn=${turn.id}>
        <p className="cp-who"><${Mark} id=${T().agentOf(turn.roleId)} size=${14} /> <b>${role}</b></p>
        <p className="cp-say" role="status">${live.text === 'brief' ? role + ' is writing your brief.' : role + ' is ' + (live.field ? 'editing your ' + (live.part && live.part !== 'text' ? live.part : 'message').toLowerCase() : 'working on it') + '.'}</p>
        ${live.steps.length ? html`<ol className="cp-steps cp-live" aria-label="What is happening now">${live.steps.map(function (s, i) { return html`<li key=${i}>${s}</li>`; })}</ol>` : null}</li>`;
    }
    var res = turn.result || { parts: [] };
    return html`<li className=${cx('cp-turn', 'is-agent', turn.moment && 'is-moment', turn.handoff && 'pz-handoff', working && 'is-working')} data-turn=${turn.id} data-role=${turn.roleId} data-handoff=${turn.handoff ? turn.handoff.ref : undefined}>
      <p className="cp-who"><${Mark} id=${T().agentOf(turn.roleId)} size=${14} /> <b>${role}</b>${turn.handoff ? html` <span className="pz-from">handed over by ${T().shortRole(turn.handoff.from)}</span>` : null}</p>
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
    if (live && live.task) return role + ' is ' + live.task.now + ': ' + (live.task.i + 1) + ' of ' + live.task.total + '. Stop keeps what landed.';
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
    /* Round 7 lane I: in a builder the sentence shows only while an agent is really working (and then it wraps, never cut); the rest of the time the button is just the way to the pane */
    if (p.surface === 'builder' && open && !live) return null;   /* the pane is open: it is the one channel, nothing else is drawn */
    if (p.surface === 'builder' && !live) { var pn = th ? T().pending(w, th.objectKey).length : 0; text = pn ? (pn === 1 ? '1 change to keep or drop' : pn + ' changes to keep or drop') : 'Agent'; }
    var agent = th ? T().agentOf(th.roleId) : (info.builder ? 'copy' : 'lead');
    return html`<button type="button" className=${cx('cp-strip', p.className, open && 'is-open', live && 'is-working')} id=${'cp-toggle-' + p.surface} data-working=${live ? 'true' : 'false'} aria-expanded=${open ? 'true' : 'false'} aria-controls=${'cp-pane-' + p.surface}
      onClick=${function () { CP.setOpen(p.surface, !open); }}>
      <${Mark} id=${agent} size=${14} /><span className="cp-strip-t">${text}</span><span className="cp-strip-a">${open ? 'Hide' : 'Open'}</span></button>`;
  }
  // This session's Claude calls and what they cost (MC.ai usage), shown only while Claude is on.
  function Usage() {
    var st = useState(0), set = st[1];
    useEffect(function () { return MC.ai && MC.ai.subscribe ? MC.ai.subscribe(function () { set(function (n) { return n + 1; }); }) : undefined; }, []);
    var on = false, u = null; try { on = !!(MC.ai && MC.ai.isOn && MC.ai.isOn()); u = on && MC.ai.usage ? MC.ai.usage() : null; } catch (e) { on = false; }
    if (!on || !u) return null;
    var c = u.cost || 0, money = c < 0.005 ? 'under $0.01' : 'about $' + c.toFixed(2);
    return html`<p className="cp-usage">This session: ${u.calls || 0} Claude ${(u.calls || 0) === 1 ? 'call' : 'calls'} ${String.fromCharCode(183)} ${money}</p>`;
  }
  CP.Usage = Usage;
  var QUICK = ['Shorter', 'Make three versions', 'Check this'];
  // phones: the pane is a half-height sheet with the frame visible above it; drag the grip, or press it, to take the whole screen
  var sheet = { full: false, h: 0 };
  function setSheetVar(px) { try { document.documentElement.style.setProperty('--cp-sheet-h', px ? px + 'px' : '0px'); } catch (e) { /* no document */ } }
  function Grab(p) {
    var ref = useRef(null);
    function apply(h) { var el = p.paneRef.current; if (!el) return; var max = window.innerHeight - 56, min = 140; h = Math.max(min, Math.min(max, h)); el.style.height = h + 'px'; sheet.h = h; setSheetVar(h); }
    function onDown(e) {
      var el = p.paneRef.current; if (!el) return; var y0 = e.clientY, h0 = el.getBoundingClientRect().height, moved = false;
      function mv(ev) { if (Math.abs(ev.clientY - y0) > 4) moved = true; apply(h0 + (y0 - ev.clientY)); }
      function up() { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); if (!moved) toggle(); }
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    }
    function toggle() { var el = p.paneRef.current; if (!el) return; sheet.full = !sheet.full; el.classList.toggle('is-full', sheet.full); el.style.height = ''; var h = el.getBoundingClientRect().height; sheet.h = h; setSheetVar(sheet.full ? 0 : h); if (ref.current) ref.current.setAttribute('aria-expanded', sheet.full ? 'true' : 'false'); }
    return html`<button type="button" className="cp-grab" ref=${ref} aria-expanded="false" aria-label="Resize the conversation. Drag, or press to fill the screen or go back to half" onPointerDown=${onDown}
      onKeyDown=${function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } else if (e.key === 'ArrowUp') { e.preventDefault(); apply((p.paneRef.current ? p.paneRef.current.getBoundingClientRect().height : 300) + 60); } else if (e.key === 'ArrowDown') { e.preventDefault(); apply((p.paneRef.current ? p.paneRef.current.getBoundingClientRect().height : 300) - 60); } }}><span className="cp-grab-i" aria-hidden="true"></span></button>`;
  }
  function Pane(p) {
    useCp();
    var paneRef = useRef(null);
    useEffect(function () {
      if (p.surface !== 'builder') return undefined;
      var el = paneRef.current, ph = window.matchMedia && window.matchMedia('(max-width: 599.98px)').matches;
      if (ph && el) { sheet.full = false; setSheetVar(el.getBoundingClientRect().height); }
      return function () { setSheetVar(0); };
    }, []);
    var w = world(), info = p.info, surface = p.surface, th = T().byKey(w, T().key(info)), host = p.host, logRef = useRef(null), inRef = useRef(null);
    var ts = useState(''), text = ts[0], setText = ts[1];
    var role = th ? th.roleId : (info.builder ? 'copy' : 'lead'), turns = th ? th.turns : [], lastAgent = T().latestAgentTurn(th), n = turns.length;
    useEffect(function () { var el = logRef.current; if (!el) return; var ts = el.querySelectorAll('.cp-turn.is-agent'), last = ts[ts.length - 1]; el.scrollTop = last ? Math.max(0, last.offsetTop - 8) : 0; }, [n, th && th.id, lastAgent && lastAgent.brain]);
    function send(t) { t = String(t || '').trim(); if (t.length < 2) return; setText(''); var r = host.send(t); CP.autoRun(info); return r; }
    var h = host;
    var steps = assign({}, h, { reply: send, redo: function (c, turn) { var prior = null; for (var i = 0; i < turns.length; i++) if (turns[i].id === turn.id && i > 0) prior = turns[i - 1]; host.send(prior ? prior.text : 'Help me with this', c); } });
    var title = T().shortRole(role) + ', looking at ' + (th ? th.label : info.label);
    return html`<aside className=${cx('cp', 'cp--' + surface, p.className)} id=${'cp-pane-' + surface} aria-label=${'Companion. ' + title} data-surface=${surface} ref=${paneRef} onKeyDown=${function (e) { if (e.key === 'Escape' && !e.defaultPrevented) { CP.setOpen(surface, false); var tb = document.getElementById('cp-toggle-' + surface); if (tb) tb.focus(); } }}>
      ${surface === 'builder' ? html`<${Grab} paneRef=${paneRef} />` : null}
      <header className="cp-head">
        <${Mark} id=${T().agentOf(role)} size=${16} />
        <h2 className="cp-title" id=${'cp-title-' + surface}>${title}</h2>${CP.note() ? html`<span className="cp-note" id=${'cp-note-' + surface}>${CP.note()}</span>` : null}
        <button type="button" className="cp-x" aria-label="Collapse the companion" onClick=${function () { CP.setOpen(surface, false); var b = document.getElementById('cp-toggle-' + surface); if (b) b.focus(); }}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg></button>
      </header>
      ${host.proposals && host.proposals.length ? html`<section className="cp-props" aria-label="The Designer suggests"><p className="cp-q">The Designer suggests</p>
        <ul className="cp-prop-l">${host.proposals.map(function (x) { return html`<li key=${x.id} className="cp-prop"><p className="cp-find-t"><b>${x.title}</b></p><p className="cp-find-d">${x.why}</p>
          <div className="cp-acts"><${Btn} kind="secondary" size="sm" id=${'cp-prop-' + x.id} onClick=${x.apply}>${x.label}<//><${Btn} kind="ghost" size="sm" onClick=${x.skip} aria-label=${'Not now: ' + x.title}>Not now<//></div></li>`; })}</ul></section>` : null}
      ${p.first || null}
      <ol className="cp-log" ref=${logRef} role="log" aria-live="polite" aria-relevant="additions text" aria-label="Conversation" tabIndex="0">
        ${turns.length ? turns.map(function (t) { return t.by === 'you' ? html`<${YouTurn} key=${t.id} turn=${t} />` : html`<${AgentTurn} key=${t.id} thread=${th} turn=${t} host=${steps} latest=${lastAgent && lastAgent.id === t.id} />`; })
          : html`<li className="cp-empty">${info.builder ? 'Ask for a change to the ' + (info.partLabel || 'message').toLowerCase() + ', for example “make it shorter”. I will show it on the phone and you decide.' : 'Ask the team something, or wait: I will tell you when something needs you.'}</li>`}
      </ol>
      ${(function () {   /* round 5: one pinned bar for what a delegated task left on the frame */
        if (!th) return null;
        var ledger = T().pending(w, th.objectKey).filter(function (x) { var tn = th.turns.filter(function (y) { return y.id === x.turnId; })[0]; return tn && tn.intent && tn.intent.delegate && !(host.stale && host.stale(x.item)); });
        if (!ledger.length) return null;
        var items = ledger.map(function (x) { return x.item; }), n = items.length;
        return html`<div className="r5b-bar" id="cp-ledger-bar" role="group" aria-label="What is waiting on the frame">
          <span className="r5b-bar-t">${n === 1 ? '1 change is on the frame.' : n + ' changes are on the frame.'}</span>
          <${Btn} kind="primary" size="sm" className="cp-keep-all" onClick=${function () { host.keep(items); }}>${n === 1 ? 'Keep it' : 'Keep all (' + n + ')'}<//>
          <${Btn} kind="secondary" size="sm" className="cp-drop-all" onClick=${function () { host.drop(items); }}>${n === 1 ? 'Drop it' : 'Drop all'}<//></div>`;
      })()}
      ${info.builder && host.delegate ? html`<div className="pz-do-row"><${Btn} kind="primary" size="sm" className="pz-do" id="cp-delegate" disabled=${!!(th && T().taskLive(th.id))} onClick=${function () { var t = text.trim(); setText(''); host.delegate(t.length >= 2 ? t : ''); }}>Do it for me<//><span className="pz-do-h">${text.trim().length >= 2 ? 'Does every part of what you typed.' : 'Writes every part, one at a time. Type what it is about first, or leave it.'}</span></div>` : null}
      ${info.builder ? html`<div className="cp-quick" role="group" aria-label="Quick asks">${QUICK.concat(host.canAdapt ? ['Adapt to SMS, push and social'] : []).map(function (q) { return html`<button key=${q} type="button" className="cp-chip" onClick=${function () { send(q); }}>${q}</button>`; })}</div>` : null}
      <form className="cp-reply" onSubmit=${function (e) { e.preventDefault(); send(text); }}>
        <label className="cp-sr" htmlFor=${'cp-in-' + surface}>${'Reply to ' + T().shortRole(role)}</label>
        <input id=${'cp-in-' + surface} ref=${inRef} className="cp-in" type="text" autoComplete="off" maxLength="400" value=${text} onChange=${function (e) { setText(e.target.value); }}
          placeholder=${info.builder ? (turns.length ? 'Reply: “shorter”, “keep the price”' : (info.askHint || 'Ask for a change: “shorter”, “keep the price”')) : 'Ask the team'} />
        <${Btn} kind="primary" size="sm" type="submit" className="cp-send" disabled=${text.trim().length < 2}>Send<//>
      </form>
      <${Usage} />
      ${/* lane Q: the quiet nudge budget line (CP.footer is set in js/views/inbox.js; hidden until one nudge is used) */ CP.footer ? html`<${CP.footer} />` : null}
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
  // Round 6: "How did you get this?" speaks one rules turn in the Home thread and opens the pane (nothing else is logged; the same text twice in a row is said once)
  CP.sayHome = function (res) {
    var th = T().byKey(world(), T().key(HOME)), last = th && th.turns.length ? th.turns[th.turns.length - 1] : null;
    if (!(last && last.by === 'agent' && last.result && last.result.text === T().clean(res).text)) T().speak(HOME, 'analyst', T().clean(res));
    CP.setOpen('home', true);
    return true;
  };
  MC.ui.CompanionHost = function CompanionHost(p) {
    useCp();
    var w = world(), route = p.route, on = route === 'home' && !!(w && w.meta);
    var open = CP.isOpen('home'), host = useRef(null);
    if (!host.current) host.current = homeHost();
    useOpenOnMoment('home', HOME);
    useEffect(function () {
      if (!on || !MC.moments) return;
      var r = MC.moments.fire('home-open', HOME);
      void r;   // round 5: Home's pane starts closed. The page already speaks in the lead's voice; the brief waits one tap away in the strip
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
  /* useBuilder({ world, kind, doc, selId, selLabel, fields, commit(fn on fields), select(part), spec, lintIssues() }) ->
       { info, host, agent, ask(text), onSave(), pane, status, open, ghost }
     `fields` is the object the agent edits: a builder's own fields, or a view of the document that the shell translates back in `commit`.
     `agent` goes to the frame: { pending: {field: {item, threadId, turnId, key}}, presence: {field, part, label, color}|null, pins: [finding], variants,
       color, inline, keep(fields), drop(fields), fixPin(f), dismissPin(f), pickVariant(v), dismissVariants() }.
     lintIssues() -> [{ id, severity, rule, title, detail, field?, part?, fixLabel?, after?: fields-after-the-fix }] from the builder's own checks. */
  var cleared = {};   // objectKey -> the findings turn the last clean save superseded (UI only)
  function sameBefore(cur, before) {
    if (typeof cur === 'string') return cur === before;
    if (cur === undefined || cur === null || cur === '') return before === '' || before === 'empty';
    return T().show(cur) === before;
  }
  CP.useBuilder = function (o) {
    useCp();
    MC.hooks.useSelect(function (x) { return x && x.threads; });   // the store mutates the world in place: the threads slice is what changes
    var cfg = o.spec && o.spec.companion, bcfg = T().builderCfg(o.kind) || {}, w = world() || o.world, seq = useRef(null);
    if (seq.current === null) seq.current = o.doc.id || ('new-' + ((w.threads && w.threads.seq) || 0));
    var objId = seq.current;   // fixed for this open, so a first Save (which gives the design an id) does not lose the thread
    var object = { kind: o.kind, id: objId }, objectKey = T().objectKey(object), partLabel = o.selLabel || 'Message';
    var info = { route: 'studio', object: object, part: o.selId || 'text', label: 'your ' + (cfg && cfg.name || o.kind) + ': ' + partLabel, partLabel: partLabel, builder: o.kind, fields: o.fields, roleId: cfg && cfg.role || 'copy', askHint: o.spec && o.spec.askHint || '' };
    var fieldsRef = useRef(o.fields); fieldsRef.current = o.fields;
    info.getFields = function () { return fieldsRef.current; };   /* Lane U: the fields as they are now, so a delegated task can see you took a part over */
    var keptRef = useRef({});   // field -> { kept, was, role }: what the user kept, until they change it
    // Learning from edits: when someone changes words an agent wrote and they kept, the change (once they pause) goes to MC.learn.noteEdit, a logged pref/add. Undoing back to the old text learns nothing.
    useEffect(function () {
      var timers = [];
      Object.keys(keptRef.current).forEach(function (f) {
        var k = keptRef.current[f], cur = T().getPath(o.fields, f);
        if (typeof cur !== 'string' || cur === k.kept) return;
        if (cur === k.was) { delete keptRef.current[f]; return; }
        timers.push(window.setTimeout(function () {
          var now = T().getPath(fieldsRef.current, f), rec = keptRef.current[f];
          if (!rec || typeof now !== 'string' || now === rec.kept) return;
          delete keptRef.current[f];
          try { if (MC.learn && MC.learn.noteEdit && now !== rec.was) MC.learn.noteEdit(rec.role, rec.kept, now); } catch (e) { report(e); }
        }, 1500));
      });
      return function () { timers.forEach(function (t) { window.clearTimeout(t); }); };
    }, [JSON.stringify(o.fields)]);
    var ctxRef = useRef(info); ctxRef.current = info;
    var oRef = useRef(o); oRef.current = o;
    function current(field) { return T().getPath(fieldsRef.current, field); }
    function issuesNow(forAsk) {
      var raw = []; try { raw = oRef.current.lintIssues ? oRef.current.lintIssues() || [] : []; } catch (e) { report(e); raw = []; }
      var cctx = { builder: o.kind, fields: fieldsRef.current };
      return raw.map(function (i) {
        var fix = i.after ? T().diffItems(fieldsRef.current, i.after, cctx) : null;
        return { id: i.id, severity: i.severity, rule: i.rule, title: i.title, detail: i.detail, part: i.part || (i.field ? (T().partOfField ? T().partOfField(cctx, i.field) : '') : ''), fixLabel: i.fixLabel, fix: fix && fix.length ? fix : undefined };
      });
    }
    function applyItems(items, outcome) {
      var list = items.filter(Boolean);
      if (!list.length) return;
      if (outcome === 'kept') o.commit(function (cur) { var x = cur; list.forEach(function (it) { x = T().setPath(x, it.field, it.value !== undefined ? it.value : it.after); }); return x; });
      if (outcome === 'kept') list.forEach(function (it) { if (typeof (it.value !== undefined ? it.value : it.after) === 'string') keptRef.current[it.field] = { kept: it.value !== undefined ? it.value : it.after, was: it.before, role: roleOf() }; });
      var pend = T().pending(world(), objectKey);
      list.forEach(function (it) { var pd = pend.filter(function (q) { return q.item.field === it.field; })[0]; if (pd) T().resolve(pd.threadId, pd.turnId, pd.key, outcome); });
      if (outcome === 'kept' && o.announce) o.announce(list.length === 1 ? 'Kept the change. Undo brings your version back.' : 'Kept ' + list.length + ' changes. Undo brings your version back.');
    }
    function roleOf() { return cfg && cfg.role || 'copy'; }
    function scrollTo(part, field) {   // bring the part into view in the frame, once the shell has had a chance to draw it
      if (!part && !field) return;
      if (part === 'root') return;
      window.setTimeout(function () { try { var el = (part && (document.querySelector('[data-bid="' + part + '"]') || document.querySelector('[data-node-id="' + part + '"]'))) || (field && document.querySelector('[data-pending="' + field + '"]')); if (el && el.scrollIntoView) el.scrollIntoView({ block: window.innerWidth < 600 ? 'start' : 'center', inline: 'nearest' }); } catch (e) { /* no layout */ } }, 30);
    }
    function threadOf(turn, thread) { return thread && thread.id ? thread : (turn && turn.threadId ? T().get(world(), turn.threadId) : T().byKey(world(), T().key(ctxRef.current))); }
    var host = {
      send: function (t, extra) { CP.setOpen('builder', true); return T().send(assign({}, ctxRef.current, { fields: fieldsRef.current, issues: /\b(check|review|proofread|wrong|problems?)\b/i.test(t) ? issuesNow() : undefined }), t, extra); },
      delegate: function (t) { CP.setOpen('builder', true); return T().delegate(assign({}, ctxRef.current, { fields: fieldsRef.current }), t || 'Do it for me'); },
      keep: function (items) { applyItems(items, 'kept'); }, drop: function (items) { applyItems(items, 'dropped'); },
      stale: function (it) { return !!it.field && !sameBefore(current(it.field), it.before); },
      select: function (part) { if (o.select) o.select(part); scrollTo(part); }, canAdapt: !!bcfg.source,
      findingStale: function (x) { return !!(x.fix && x.fix.length && x.fix.every(function (it) { return !sameBefore(current(it.field), it.before); })); },
      fixFinding: function (x, turn, thread) {
        var th = threadOf(turn, thread), items = (x.fix || []).map(function (it) { return assign({}, it, { before: T().show(current(it.field) === undefined ? '' : current(it.field)) }); });
        if (!items.length) return;
        T().speak(ctxRef.current, 'reviewer', { text: x.fixLabel ? x.fixLabel + '. Keep it or drop it.' : 'The fix for “' + x.title + '”. Keep it or drop it.', steps: ['Took the fix from the check “' + x.title + '”', 'Wrote it as a change you can keep or drop'], parts: [{ type: 'diff', items: items }] });
        if (th) T().resolve(th.id, turn.id, 'f:' + x.key, 'fixed');
        CP.setOpen('builder', true);
      },
      dismissFinding: function (x, turn, thread) { var th = threadOf(turn, thread); if (th) T().resolve(th.id, turn.id, 'f:' + x.key, 'dismissed'); },
      pickVariant: function (v, turn, thread) {
        var th = threadOf(turn, thread), items = v.edits.map(function (e) { var cur = current(e.field); return { key: e.field, label: e.label, part: e.part, field: e.field, before: typeof cur === 'string' ? cur : T().show(cur), after: e.after, value: e.after }; });
        T().speak(ctxRef.current, roleOf(), { text: v.label + '. Keep it or drop it.', steps: ['You picked “' + v.label + '”', 'Put it on the frame as a change you can keep or drop'], parts: [{ type: 'diff', items: items }] });
        if (th) { T().resolve(th.id, turn.id, 'var:' + v.key, 'picked'); T().resolve(th.id, turn.id, 'vars', 'picked'); }
      },
      dismissVariants: function (turn, thread) { var th = threadOf(turn, thread); if (th) T().resolve(th.id, turn.id, 'vars', 'dismissed'); },
      adapt: function (part, turn, thread) {
        var S = MC.studio, th = threadOf(turn, thread), src = bcfg.source ? bcfg.source(fieldsRef.current) : part.source, made = 0, w2 = world();
        if (!S || !S.draft || !th) return;
        part.kinds.forEach(function (k) {
          var r = null; try { r = S.draft(w2, k, src, {}); } catch (e) { report(e); }
          if (!r || !r.design) return;
          r.design.name = (oRef.current.doc.name || cfg && cfg.name || 'Design') + ' ' + String.fromCharCode(183) + ' ' + ({ sms: 'SMS', push: 'Push', social: 'Social' }[k] || k);
          var res = MC.store.dispatch({ type: 'studio/save', payload: { design: r.design } });
          if (res && res.ok && res.created && res.created[0]) { made++; T().resolve(th.id, turn.id, 'adapt:' + k + ':' + res.created[0], 'made'); }
        });
        T().resolve(th.id, turn.id, 'adapt', 'applied');
        toast({ text: made ? 'Made ' + made + (made === 1 ? ' draft' : ' drafts') + ' in the Library. Nothing is sent.' : 'There was not enough to make a draft.', tone: made ? 'good' : 'warn', actions: [] });
      },
      openDraft: function (m) {
        var S = MC.studio; if (!S || !S.open) return;
        if (S.dirty) { toast({ text: 'Save this design first, then open the draft from the Library.', tone: 'warn', actions: [] }); return; }
        try { S.close(); } catch (e) { report(e); }
        S.open({ designId: m.id });
      }
    };
    var pend = {}, pending = T().pending(w, objectKey);
    pending.forEach(function (x) { var lv = T().live(x.threadId); if (lv && lv.turnId === x.turnId && !lv.task) return; if (x.item.field && sameBefore(current(x.item.field), x.item.before)) pend[x.item.field] = x; });
    var seenRef = useRef({}), fresh = Object.keys(pend).filter(function (f) { return !seenRef.current[f + '|' + pend[f].turnId]; });
    useEffect(function () { if (fresh.length) { fresh.forEach(function (f) { seenRef.current[f + '|' + pend[f].turnId] = 1; }); scrollTo(pend[fresh[0]].item.part, fresh[0]); } });
    // the studio's own proposals live in the pane while it is open (never the same one twice: a shortening the agent already shows as a pending change is dropped)
    host.proposals = (o.proposals || []).filter(function (x) { return !(x.id === 'shorten' && Object.keys(pend).length); });
    var working = T().workingOn(w, objectKey)[0] || null;
    var presence = working ? { field: working.field, part: working.part, roleId: working.roleId, label: T().shortRole(working.roleId) + ' is editing', color: agentColor(T().agentOf(working.roleId)) } : null;
    // the newest review and the newest three versions on this object: the frame pins and the small multiples come from the log
    var pins = [], variants = null, bestF = null, bestV = null;
    function newer(x, y) { return !y || x.t.tick > y.t.tick || (x.t.tick === y.t.tick && (x.th.id.length > y.th.id.length || (x.th.id.length === y.th.id.length && x.th.id > y.th.id) || (x.th.id === y.th.id && x.i > y.i))); }
    T().list(w).filter(function (t) { return t.objectKey === objectKey; }).forEach(function (th) {
      th.turns.forEach(function (tn, i) {
        if (tn.by !== 'agent' || !tn.result) return;
        var c = { th: th, t: tn, i: i };
        if (tn.result.parts.some(function (pt) { return pt.type === 'findings'; }) && newer(c, bestF)) bestF = c;
        if (tn.result.parts.some(function (pt) { return pt.type === 'variants'; }) && newer(c, bestV)) bestV = c;
      });
    });
    if (bestF && cleared[objectKey] !== bestF.t.id) bestF.t.result.parts.forEach(function (pt) { if (pt.type === 'findings') pt.items.forEach(function (x) { if (!(bestF.t.resolved || {})['f:' + x.key] && !host.findingStale(x)) pins.push(assign({ turnId: bestF.t.id, threadId: bestF.th.id }, x)); }); });
    if (bestV && !(bestV.t.resolved || {}).vars) { var vp = bestV.t.result.parts.filter(function (pt) { return pt.type === 'variants'; })[0]; variants = { turnId: bestV.t.id, threadId: bestV.th.id, title: vp.title, field: vp.field, part: vp.part, items: vp.items, turn: bestV.t, thread: bestV.th }; }
    var ledgerN = Object.keys(pend).filter(function (f) { var th2 = T().get(w, pend[f].threadId), tn = th2 && th2.turns.filter(function (y) { return y.id === pend[f].turnId; })[0]; return tn && tn.intent && tn.intent.delegate; }).length;   /* round 5: changes a delegated task left are a ledger */
    var agent = { ledger: ledgerN >= 2, pending: pend, presence: presence, pins: pins, variants: variants, inline: !!bcfg.inline, color: agentColor(T().agentOf(info.roleId)), keep: function (fields) { applyItems(fields.map(function (f) { return pend[f] && pend[f].item; }), 'kept'); }, drop: function (fields) { applyItems(fields.map(function (f) { return pend[f] && pend[f].item; }), 'dropped'); },
      fixPin: function (x) { host.fixFinding(x, { id: x.turnId }, { id: x.threadId }); }, dismissPin: function (x) { host.dismissFinding(x, { id: x.turnId }, { id: x.threadId }); }, pickVariant: function (v) { host.pickVariant(v, variants.turn, variants.thread); }, dismissVariants: function () { host.dismissVariants(variants.turn, variants.thread); } };
    var ghost = {
      on: T().claudeOn(),
      pathOf: function (bid, type) { var es = T().entries({ builder: o.kind, fields: fieldsRef.current }); var e = es.filter(function (x) { return x.part === bid && (type ? x.type === type : /^(text|body|title|caption|headline|description|line|cta|question)$/.test(x.type || 'text')); })[0]; return e ? e.path : ''; },
      suggest: function (path, value) { return T().ghost(assign({}, ctxRef.current, { fields: T().setPath(fieldsRef.current, path, value) }), path, value); },
      accept: function (path, text) { T().ghostAccepted(assign({}, ctxRef.current, { fields: fieldsRef.current }), path, text); }
    };
    useOpenOnMoment('builder', info);
    var open = CP.isOpen('builder');
    return {
      info: info, host: host, agent: agent, ghost: ghost, open: open, objectKey: objectKey,
      ask: function (text) { return host.send(text); },
      // Saving runs the review: free (you asked for it by saving). The most serious fixable finding is waiting on the frame; every finding is pinned.
      onSave: function () {
        var list = issuesNow().filter(function (i) { return i.severity !== 'info'; }), key = T().key(ctxRef.current);
        if (!list.length) { var thc = T().byKey(world(), key); var last = thc ? T().latestAgentTurn(thc) : null; if (last) cleared[objectKey] = last.id; return { shown: false }; }
        var rank = { error: 0, warn: 1 }, fixable = list.filter(function (i) { return i.fix; }).sort(function (a, b) { return (rank[a.severity] - rank[b.severity]) || (a.id < b.id ? -1 : 1); }), top = fixable[0] || null;
        var sig = list.map(function (i) { return i.id; }).sort().join('+'), th = T().byKey(world(), key), seen = th && th.turns.some(function (t) { return t.by === 'agent' && t.moment && t.moment.id === 'save-review' && t.moment.sig === sig; });
        if (seen) return { shown: false };
        var fp = T().findingsPart(list.map(function (i) { return i === top ? assign({}, i, { fix: undefined, fixLabel: '' }) : i; }));
        var serious = (top || list[0]).severity === 'error', head = top || list[0], more = list.length - 1;
        var parts = []; if (top) parts.push({ type: 'diff', items: top.fix }); parts.push(fp);
        var r = T().speak(ctxRef.current, 'reviewer', { text: cap1(head.title + '. ' + (head.detail || '')).slice(0, 200), steps: ['Ran the checks on what you saved', more > 0 ? 'Found ' + list.length + ' things; the most serious first' : 'Found one thing to fix', top ? 'Wrote the fix for it' : 'No automatic fix for it'], parts: parts },
          { id: 'save-review', sig: sig, why: serious ? 'You just saved, and this check would stop it going out.' : 'You just saved, and this is worth fixing before it goes out.', uninvited: false });
        CP.setOpen('builder', true);
        return { shown: !!(r && r.ok) };
      },
      pane: open ? html`<${Pane} surface="builder" info=${info} host=${host} />` : null,
      status: html`<${Status} surface="builder" info=${info} className="cp-strip--bar" />`
    };
  };
  function cap1(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
})();
