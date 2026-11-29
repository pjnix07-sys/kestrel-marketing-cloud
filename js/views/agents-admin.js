/* Marketing Cloud - Autonomy, audit and policy screens (Phase 7, lane N3). Reusable pieces on MC.ui, plus two Settings sections.
     MC.ui.AutonomyDial {scope: 'workspace' | goalId, id}   four levels per action class; replaces the Phase 1 toggles (same policy state)
     MC.ui.DoneByAgents {limit}                              what agents did on their own, with Undo and the time Undo ends
     MC.ui.AuditLog {}                                       who did what, to what, before/after, why, Undo; filters, CSV, deep links
     MC.ui.PolicyMatrix {}                                   who can do what, "can they?", and "run this on the last 30 days"
     MC.ui.ConnectionHealth {workspace, api}                 one status word with reason, freshness, error vs warning, schema drift
   Sections registered with Settings (js/views/settings.js calls MC.agentsAdmin.register(MC.settings)): "Autonomy and approvals", "Audit log".
   All state changes are logged catalog actions (autonomy/set, autonomy/ack, proposal/undo, connection/*). Rule 9: undo windows are shown as a time. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var React = window.React;
  var useState = React.useState, useEffect = React.useEffect, useMemo = React.useMemo, useRef = React.useRef;
  var AA = MC.agentsAdmin = MC.agentsAdmin || {};
  MC.ui = MC.ui || {};

  function html() { return MC.html.apply(null, arguments); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function A() { return MC.autonomy; }
  function U(n) { return MC.ui[n]; }
  function toast(text, tone) { try { MC.uiStore.addToast({ text: text, tone: tone || 'neutral' }); } catch (e) { /* no ui */ } }
  function persona() { try { return MC.uiStore.getState().persona || 'admin'; } catch (e) { return 'admin'; } }
  function Btn(p) { return html`<${U('Button')} ...${p}>${p.children}<//>`; }
  function stamp(t) { return MC.fmt.stamp(t); }
  function dispatch(type, payload, ok) {
    var r = MC.store.dispatch({ type: type, payload: payload });
    if (!r.ok) toast(r.error || 'That didn’t save.', 'crit'); else if (ok) toast(ok, 'good');
    return r;
  }
  // Re-render on the slices this lane reads; returns the live world.
  function useWorld() {
    MC.hooks.useSelect(function (w) { return w && w.policy; });
    MC.hooks.useSelect(function (w) { return w && w.proposals; });
    MC.hooks.useSelect(function (w) { return w && w.log; });
    MC.hooks.useSelect(function (w) { return w && w.autonomy; });
    MC.hooks.useSelect(function (w) { return w && w.meta && w.meta.tick; });
    MC.hooks.useUi(function (s) { return s.persona || 'admin'; });
    return MC.store.getState();
  }
  function go(route, focus) { if (MC.nav && MC.nav.go) MC.nav.go(route, focus); }

  /* ======================= the dial ======================= */
  function AutonomyDial(p) {
    var scope = p.scope || 'workspace', id = p.id || ('dial-' + scope), w = useWorld(), GR = MC.guardrails;
    if (!w) return null;
    var goal = scope === 'workspace' ? null : scope, rows = A().dial(w, goal), can = MC.catalog.can(persona(), goal ? 'approve' : 'settings');
    var first = !goal && A().firstRun(w);
    var own = goal ? rows.filter(function (r) { return r.source === 'goal'; }) : [];
    function set(key, level) { dispatch('autonomy/set', { scope: scope, key: key, level: level }); }
    return html`<div className="aa-dial" id=${id}>
      ${first ? html`<div className="aa-first" role="note">
        <p className="aa-first-text"><strong>Where this starts.</strong> ${A().defaultStatement()}</p>
        <${Btn} kind="secondary" size="sm" id=${id + '-ack'} disabled=${!can} onClick=${function () { dispatch('autonomy/ack', {}, 'Saved. You can change any of these at any time.'); }}>Keep these defaults<//>
      </div>` : null}
      <p className="aa-sum" id=${id + '-sum'}>${A().summary(w, goal)}</p>
      ${rows.map(function (r) {
        var gid = id + '-' + r.key;
        return html`<fieldset key=${r.key} className="aa-row" id=${gid} disabled=${!can}>
          <legend className="aa-legend">${r.cls}${r.source === 'goal' ? html` <span className="aa-own">set for this goal</span>` : null}</legend>
          <div className="aa-levels" role="radiogroup" aria-label=${r.cls + ' autonomy'}>
            ${GR.LEVELS.map(function (l) {
              var on = r.level === l.id;
              return html`<label key=${l.id} className=${cx('aa-level', on && 'is-on', 'aa-level--' + l.id)}>
                <input type="radio" name=${gid} value=${l.id} checked=${on} onChange=${function () { set(r.key, l.id); }} />
                <span>${l.label}</span></label>`;
            })}
          </div>
          <p className="aa-plain">${r.plain}</p>
          ${r.kind === 'money' ? html`<div className="aa-limit">
            <label className="aa-limit-label" htmlFor=${gid + '-limit'}>Daily limit without asking</label>
            <${U('NumberInput')} id=${gid + '-limit'} size="sm" prefix="$" min=${0} max=${100000} step=${50} value=${r.limit} disabled=${!can}
              onChange=${function (v) { if (v !== null && Math.floor(v) === v && v !== r.limit) dispatch('policy/set', { scope: scope, key: 'spend', value: v }); }} />
          </div>` : null}
        </fieldset>`;
      })}
      ${goal && own.length ? html`<div className="aa-foot"><${Btn} kind="ghost" size="sm" disabled=${!can} onClick=${function () { own.forEach(function (r) { set(r.key, null); }); }}>Follow the workspace again<//></div>` : null}
      ${goal ? html`<p className="aa-note">${own.length ? 'This goal has its own levels.' : 'This goal follows the workspace levels.'}</p>` : null}
      ${can ? null : html`<p className="aa-note">Your role can’t change this. Switch “Viewing as” in Settings.</p>`}
    </div>`;
  }

  /* ======================= Done by agents ======================= */
  function DoneByAgents(p) {
    var w = useWorld(), qs = useState(false), quiet = qs[0], setQuiet = qs[1];
    var rows = useMemo(function () { return w ? A().done(w, { includeQuiet: quiet }) : []; }, [w, w && w.proposals, w && w.meta.tick, quiet]);
    var allQuiet = w ? A().done(w, { includeQuiet: true }).length - A().done(w, {}).length : 0;
    if (!w) return null;
    var shown = rows.slice(0, p.limit || 12), can = MC.catalog.can(persona(), 'approve');
    function undo(id) { var r = dispatch('proposal/undo', { id: id }, 'Undone.'); return r; }
    return html`<div className="aa-done" id=${p.id || 'aa-done'}>
      ${shown.length ? html`<ul className="aa-done-list">${shown.map(function (d) {
        var open = d.undo.state === 'available';
        return html`<li key=${d.id} className="aa-done-row">
          <div className="aa-done-main">
            <span className="aa-done-title">${d.title}</span>
            <span className="aa-done-meta">${MC.ui.agentName ? MC.ui.agentName(d.agentId) : d.agentId}, ${stamp(d.tick)}${d.level === 'quiet' ? ', done quietly' : ''}</span>
          </div>
          <div className="aa-done-undo">
            <span className=${cx('aa-undo-text', 'is-' + d.undo.state)}>${d.undo.text}</span>
            ${open ? html`<${Btn} kind="secondary" size="sm" disabled=${!can} onClick=${function () { undo(d.id); }}>Undo<//>` : null}
          </div>
        </li>`;
      })}</ul>` : html`<p className="aa-empty">Nothing yet. When an agent does something on its own, it shows here with Undo.</p>`}
      ${allQuiet > 0 ? html`<div className="aa-foot"><${U('Checkbox')} id=${(p.id || 'aa-done') + '-quiet'} label=${'Include ' + allQuiet + ' done quietly'} checked=${quiet} onChange=${setQuiet} /></div>` : null}
      ${rows.length > shown.length ? html`<p className="aa-note">Showing the latest ${shown.length} of ${rows.length}. The rest are in the audit log.</p>` : null}
    </div>`;
  }

  /* ======================= audit log ======================= */
  function readFilter() { var raw = ''; try { raw = MC.uiStore.getState().settingsSection || ''; } catch (e) { raw = ''; } return A().filterFromQuery(raw); }
  function writeFilter(f) {
    var q = A().filterToQuery(f), raw = 'audit' + (q ? '?' + q : '');
    try { MC.uiStore.set({ settingsSection: raw }); window.history.replaceState(null, '', '#settings/' + encodeURIComponent(raw)); } catch (e) { /* no history */ }
  }
  function download(name, text) {
    try {
      var url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a');
      a.href = url; a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    } catch (e) { /* no download */ }
  }
  function DiffCell(p) {
    if (!p.diff || !p.diff.length) return html`<span className="aa-dim">No field changes recorded</span>`;
    return html`<ul className="aa-diff">${p.diff.map(function (d, i) { return html`<li key=${i}><span className="aa-diff-k">${d.label}</span> <span className="aa-diff-b">${d.before === null ? 'none' : d.before}</span> <span aria-label="became">to</span> <span className="aa-diff-a">${d.after === null ? 'none' : d.after}</span></li>`; })}</ul>`;
  }
  function AuditLog(p) {
    var w = useWorld(), fs = useState(readFilter), f = fs[0], setF = fs[1], ns = useState(40), n = ns[0], setN = ns[1];
    useEffect(function () { var onHash = function () { setF(readFilter()); }; window.addEventListener('hashchange', onHash); return function () { window.removeEventListener('hashchange', onHash); }; }, []);
    var all = useMemo(function () { return w ? A().audit(w) : []; }, [w, w && w.log, w && w.proposals, w && w.meta.tick]);
    var rows = useMemo(function () { return A().auditFilter(all, f); }, [all, f]);
    var actors = useMemo(function () { return A().auditActors(all); }, [all]);
    var types = useMemo(function () { var s = {}; all.forEach(function (r) { s[r.type] = r.label; }); return Object.keys(s).sort().map(function (k) { return { value: k, label: s[k] }; }); }, [all]);
    var can = MC.catalog.can(persona(), 'approve');
    function upd(k, v) { var nf = Object.assign({}, f); if (v) nf[k] = v; else delete nf[k]; setF(nf); setN(40); writeFilter(nf); }
    if (!w) return null;
    return html`<div className="aa-audit" id="aa-audit">
      <div className="aa-bar">
        <div className="aa-field"><label htmlFor="aa-audit-q">Search</label>
          <input id="aa-audit-q" className="k-input" type="search" placeholder="Person, agent, campaign or word" value=${f.q || ''} onChange=${function (e) { upd('q', e.target.value); }} /></div>
        <div className="aa-field"><label htmlFor="aa-audit-actor">Who</label>
          <${U('Select')} id="aa-audit-actor" value=${f.actor || ''} onChange=${function (v) { upd('actor', v); }}
            options=${[{ value: '', label: 'Everyone' }, { value: 'agent', label: 'Any agent' }, { value: 'person', label: 'Any person' }].concat(actors.map(function (a) { return { value: a.id, label: a.label }; }))} /></div>
        <div className="aa-field"><label htmlFor="aa-audit-type">What</label>
          <${U('Select')} id="aa-audit-type" value=${f.type || ''} onChange=${function (v) { upd('type', v); }} options=${[{ value: '', label: 'Any change' }].concat(types)} /></div>
        <${Btn} kind="secondary" size="sm" id="aa-audit-csv" disabled=${!rows.length} onClick=${function () { download('audit-log.csv', A().auditCsv(rows)); }}>Export ${rows.length} ${rows.length === 1 ? 'row' : 'rows'}<//>
      </div>
      <p className="aa-note" id="aa-audit-count" role="status">${rows.length === all.length ? all.length + ' entries.' : rows.length + ' of ' + all.length + ' entries match.'} ${Object.keys(f).length ? 'This view has its own link: copy the address to share it.' : ''}</p>
      ${rows.length ? html`<div className="st-table-wrap"><table className="st-table aa-table">
        <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What changed</th><th scope="col">Before and after</th><th scope="col">Why</th><th scope="col">Undo</th></tr></thead>
        <tbody>${rows.slice(0, n).map(function (r) {
          return html`<tr key=${r.id} className=${'aa-r--' + r.kind}>
            <td className="st-nowrap">${stamp(r.tick)}</td>
            <td><span className="aa-actor">${r.actor}</span><span className="aa-role">${r.kind === 'agent' ? 'Agent' : r.role || 'Person'}</span></td>
            <td className="st-wrap">${r.text}${r.object ? html` <a href="#" className="aa-link" onClick=${function (e) { e.preventDefault(); if (r.object.route) go(r.object.route.route, r.object.route.focus); }}>${r.object.label}</a>` : null}</td>
            <td><${DiffCell} diff=${r.diff} /></td>
            <td className="st-wrap">${r.reason || html`<span className="aa-dim">No reason given</span>`}</td>
            <td>${r.undo ? html`<span className=${cx('aa-undo-text', 'is-' + r.undo.state)}>${r.undo.text}</span>${r.undo.state === 'available' ? html` <${Btn} kind="ghost" size="sm" disabled=${!can} onClick=${function () { dispatch('proposal/undo', { id: r.undo.pid }, 'Undone.'); }}>Undo<//>` : null}` : html`<span className="aa-dim">Not undoable here</span>`}</td>
          </tr>`;
        })}</tbody></table></div>` : html`<p className="aa-empty">${all.length ? 'Nothing matches those filters.' : 'Nothing has been recorded yet.'}</p>`}
      ${rows.length > n ? html`<div className="aa-foot"><${Btn} kind="ghost" size="sm" onClick=${function () { setN(n + 60); }}>Show more<//></div>` : null}
    </div>`;
  }

  /* ======================= policy matrix, can they, simulator ======================= */
  function CanThey() {
    var w = useWorld(), ps = useState('manager'), who = ps[0], setWho = ps[1], ks = useState('budgets'), key = ks[0], setKey = ks[1];
    if (!w) return null;
    var r = A().canThey(w, who, key, null);
    return html`<div className="aa-can" id="aa-can">
      <div className="aa-bar">
        <div className="aa-field"><label htmlFor="aa-can-who">Person</label>
          <${U('Select')} id="aa-can-who" value=${who} onChange=${setWho} options=${A().people().map(function (x) { return { value: x.id, label: x.name + ', ' + x.role }; })} /></div>
        <div className="aa-field"><label htmlFor="aa-can-key">Action</label>
          <${U('Select')} id="aa-can-key" value=${key} onChange=${setKey} options=${MC.guardrails.POLICY_KEYS.map(function (k) { return { value: k.key, label: k.cls }; })} /></div>
      </div>
      <p className="aa-answer" id="aa-can-answer" role="status"><strong>${r.can ? 'Yes. ' : 'Not on their own. '}</strong>${r.text}</p>
    </div>`;
  }
  function Simulator() {
    var w = useWorld(), GR = MC.guardrails;
    var st = useState({}), lv = st[0], setLv = st[1], rs = useState(null), res = rs[0], setRes = rs[1];
    if (!w) return null;
    var dial = A().dial(w, null);
    function run() { setRes(A().simulate(MC.store.getState(), lv)); }
    return html`<div className="aa-sim" id="aa-sim">
      <p className="aa-note">Pick levels to try. Nothing is saved. This replays the last 30 days of agent proposals against them.</p>
      <div className="aa-sim-grid">${dial.map(function (r) {
        return html`<div key=${r.key} className="aa-field"><label htmlFor=${'aa-sim-' + r.key}>${r.cls}</label>
          <${U('Select')} id=${'aa-sim-' + r.key} size="sm" value=${lv[r.key] || r.level} onChange=${function (v) { var o = Object.assign({}, lv); o[r.key] = v; setLv(o); setRes(null); }}
            options=${GR.LEVELS.map(function (l) { return { value: l.id, label: l.label }; })} /></div>`;
      })}</div>
      <div className="aa-foot"><${Btn} kind="secondary" size="sm" id="aa-sim-run" onClick=${run}>Run on the last 30 days<//></div>
      ${res ? html`<div className="aa-sim-out" id="aa-sim-out" role="status">
        <p className="aa-answer">${res.text}</p>
        ${res.total ? html`<dl className="aa-sim-nums">
          <div><dt>Would run on their own</dt><dd>${res.run}</dd></div><div><dt>Would ask you</dt><dd>${res.ask}</dd></div><div><dt>Would be dropped</dt><dd>${res.off}</dd></div>
          <div><dt>Today they run</dt><dd>${res.today.run}</dd></div>
        </dl>` : null}
        ${res.moved.length ? html`<ul className="aa-moved">${res.moved.map(function (m) { return html`<li key=${m.id}>${m.title}: ${m.from === 'run' ? 'runs' : m.from === 'ask' ? 'asks' : 'dropped'} today, would ${m.to === 'run' ? 'run' : m.to === 'ask' ? 'ask' : 'be dropped'}.</li>`; })}</ul>` : null}
      </div>` : null}
    </div>`;
  }
  function PolicyMatrix() {
    var m = A().matrix();
    return html`<div className="aa-matrix" id="aa-matrix">
      <div className="st-table-wrap"><table className="st-table aa-mx">
        <caption className="k-sr">Who has which permission</caption>
        <thead><tr><th scope="col">Person</th>${m.perms.map(function (x) { return html`<th key=${x.id} scope="col" title=${x.text}>${x.id}</th>`; })}</tr></thead>
        <tbody>${m.people.map(function (r) {
          return html`<tr key=${r.id}><th scope="row"><span className="aa-actor">${r.name}</span><span className="aa-role">${r.role}</span></th>${r.has.map(function (h, i) { return html`<td key=${i} className=${h ? 'aa-yes' : 'aa-no'}><span aria-hidden="true">${h ? '✓' : '–'}</span><span className="k-sr">${h ? 'Can' : 'Can’t'} ${m.perms[i].text}</span></td>`; })}</tr>`;
        })}</tbody></table></div>
      <p className="aa-note">Approve covers approving, dismissing and undoing agent changes and setting levels on a goal. Settings covers the workspace levels.</p>
    </div>`;
  }

  /* ======================= connection health ======================= */
  function realHours(iso) { var t = iso ? new Date(iso).getTime() : NaN; return isFinite(t) ? Math.max(0, (Date.now() - t) / 3600000) : null; }
  function useConnections(ws, api) {
    var st = useState({ loading: !!ws && ws.kind !== 'sample', rows: [], schema: null, error: null, n: 0 }), s = st[0], set = st[1];
    useEffect(function () {
      if (!ws || ws.kind === 'sample') { set({ loading: false, rows: [], schema: null, error: null, n: s.n }); return; }
      var live = true;
      Promise.all([api.get('/api/connections'), api.get('/api/schema')]).then(function (r) {
        if (live) set({ loading: false, rows: r[0] || [], schema: r[1] || { events: [], attributes: [] }, error: null, n: s.n });
      }, function (e) { if (live) set({ loading: false, rows: [], schema: null, error: e && e.message ? e.message : 'Couldn’t load connections.', n: s.n }); });
      return function () { live = false; };
    }, [ws && ws.id, s.n]);
    return { state: s, reload: function () { set(function (x) { return Object.assign({}, x, { n: x.n + 1, loading: true }); }); } };
  }
  function fieldsOfSchema(schema) {
    if (!schema) return [];
    return (schema.attributes || []).map(function (a) { return { name: 'attr.' + a.key, count: a.count }; }).concat((schema.events || []).map(function (e) { return { name: 'event.' + e.type, count: e.count }; }));
  }
  function DriftCard(p) {
    var d = p.d, can = MC.catalog.can(persona(), 'settings'), ms = useState(d.to || ''), to = ms[0], setTo = ms[1];
    function decide(decision) { dispatch('connection/driftResolve', { id: d.id, decision: decision, to: decision === 'map' ? (to || d.field) : undefined }, decision === 'accept' ? 'Accepted. Reports use the new field.' : decision === 'map' ? 'Mapped.' : 'Ignored. Nothing will use it.'); }
    return html`<li className="aa-drift" id=${'aa-drift-' + d.id.replace(/[^a-z0-9]+/gi, '-')}>
      <p className="aa-drift-text"><span className="aa-warn-tag">Field changed</span> ${d.text}</p>
      <div className="aa-drift-actions">
        <${Btn} kind="secondary" size="sm" disabled=${!can} onClick=${function () { decide('accept'); }}>Accept<//>
        <${Btn} kind="secondary" size="sm" disabled=${!can} onClick=${function () { decide('map'); }}>${d.kind === 'renamed' ? 'Map “' + d.field + '” to “' + d.to + '”' : 'Map'}<//>
        <${Btn} kind="ghost" size="sm" disabled=${!can} onClick=${function () { decide('ignore'); }}>Ignore<//>
      </div>
    </li>`;
  }
  function HealthCard(p) {
    var c = p.conn, h = A().health(Object.assign({}, c, { drift: p.drift.open })), tone = h.tone;
    return html`<li className=${cx('aa-health', 'is-' + tone)} id=${'aa-health-' + c.id}>
      <div className="aa-health-head">
        <span className="aa-health-name">${c.provider}</span>
        <${U('Pill')} tone=${tone === 'crit' ? 'crit' : tone === 'warn' ? 'warn' : tone === 'good' ? 'good' : 'neutral'}>${h.word}<//>
      </div>
      <p className="aa-health-reason">${h.reason}</p>
      <p className="aa-health-fresh">${h.fresh}.</p>
      ${h.events.length ? html`<ul className="aa-events">${h.events.map(function (e, i) { return html`<li key=${i} className=${'aa-ev aa-ev--' + e.level}><span className="aa-ev-tag">${e.level === 'error' ? 'Error' : 'Warning'}</span> ${e.text}</li>`; })}</ul>` : null}
      ${h.fix && p.onFix ? html`<div className="aa-foot"><${Btn} kind=${tone === 'crit' ? 'primary' : 'secondary'} size="sm" onClick=${function () { p.onFix(c, h.fix); }}>${h.fix.label}<//></div>` : null}
      ${p.drift.open.length ? html`<ul className="aa-drift-list">${p.drift.open.map(function (d) { return html`<${DriftCard} key=${d.id} d=${d} />`; })}</ul>` : null}
      ${p.baselineNeeded ? html`<p className="aa-note">Field changes aren’t being watched yet. <button type="button" className="st-link" onClick=${p.onBaseline}>Use today’s fields as the baseline</button></p>` : null}
    </li>`;
  }
  function ConnectionHealth(p) {
    var ws = p.workspace || (MC.api && MC.api.activeWorkspace ? MC.api.activeWorkspace() : { kind: 'sample', id: 'sample' }), sample = !ws || ws.kind === 'sample', w = useWorld();
    var cn = useConnections(ws, p.api || MC.api), s = cn.state;
    if (!w) return null;
    var decisions = A().driftDecisions(w), cards = [];
    if (sample) {
      A().sampleConnections(w).forEach(function (c) { cards.push({ conn: c, drift: A().drift(c.id, c.baseline, c.current, decisions), baselineNeeded: false }); });
    } else {
      var base = A().baselineFor(w, 'workspace'), cur = fieldsOfSchema(s.schema), dr = base ? A().drift('workspace', base, cur, decisions) : { open: [], decided: [] };
      s.rows.forEach(function (r, i) {
        cards.push({ conn: { id: r.id, provider: r.provider, status: r.status, lastSyncHoursAgo: realHours(r.last_sync_at), scheduleHours: 24, error: r.last_error },
          drift: i === 0 ? dr : { open: [], decided: [] }, baselineNeeded: i === 0 && !base && cur.length > 0 });
      });
    }
    function fix(c, f) {
      if (sample) { go('settings', 'connections'); return; }
      if (f.kind === 'sync') (p.api || MC.api).post('/api/connections/' + encodeURIComponent(c.id) + '/sync', {}).then(function () { toast('Sync started.', 'good'); cn.reload(); }, function (e) { toast(e && e.message || 'Sync failed.', 'crit'); });
      else go('settings', 'connections');
    }
    function baseline() { dispatch('connection/baseline', { source: 'workspace', fields: fieldsOfSchema(s.schema) }, 'Saved. Changes to these fields will show here.'); }
    var worst = cards.reduce(function (m, c) { var h = A().health(Object.assign({}, c.conn, { drift: c.drift.open })); return Math.max(m, h.tone === 'crit' ? 2 : h.tone === 'warn' ? 1 : 0); }, 0);
    return html`<section className="aa-conns" id="aa-conns" aria-labelledby="aa-conns-h">
      <h3 className="st-h3" id="aa-conns-h">Connection health</h3>
      ${s.loading ? html`<p className="st-quiet" role="status">Checking connections…</p>` : null}
      ${s.error ? html`<p className="st-err" role="alert">${s.error}</p>` : null}
      ${!s.loading && !s.error && !cards.length ? html`<p className="aa-empty">No connections yet. Connect your store below and its health shows here.</p>` : null}
      ${cards.length ? html`<p className="aa-note">${worst === 2 ? 'Something needs attention.' : worst === 1 ? 'Everything is connected; one thing is worth a look.' : 'Everything is syncing on schedule.'}${sample ? ' These are examples in the sample workspace.' : ''}</p>` : null}
      <ul className="aa-health-list">${cards.map(function (c) { return html`<${HealthCard} key=${c.conn.id} conn=${c.conn} drift=${c.drift} baselineNeeded=${c.baselineNeeded} onFix=${fix} onBaseline=${baseline} />`; })}</ul>
    </section>`;
  }

  /* ======================= sections ======================= */
  function Intro(p) { return html`<div className="st-block"><h3 className="st-h3">${p.title}</h3>${p.lede ? html`<p className="st-quiet">${p.lede}</p>` : null}${p.children}</div>`; }
  function AutonomySection(p) {
    var Sec = MC.settings.Section, ws = p.workspace;
    return html`<${Sec} id="autonomy" title="Autonomy and approvals" sample=${ws.kind === 'sample'} lede="Choose how much agents do on their own, for each kind of action.">
      <${Intro} title="What agents do on their own" lede="Off, Suggest, Do and tell me, or Do quietly. A goal can set its own.">
        <${AutonomyDial} scope="workspace" id="aa-dial-ws" />
      <//>
      <${Intro} title="Done by agents" lede="Changes agents made without asking. Undo works until the time shown, then they are permanent.">
        <${DoneByAgents} />
      <//>
      ${MC.ui.AgentConfigSection ? html`<${MC.ui.AgentConfigSection} />` : null}
      <div className="st-block"><${U('Details')} id="aa-policy-details" summary="Who can do what, and try a change on the last 30 days">
        <h3 className="st-h3">Can they?</h3><${CanThey} />
        <h3 className="st-h3">Who has which permission</h3><${PolicyMatrix} />
        <h3 className="st-h3">Try different levels</h3><${Simulator} />
      <//></div>
    <//>`;
  }
  function AuditSection(p) {
    var Sec = MC.settings.Section, ws = p.workspace;
    return html`<${Sec} id="audit" title="Audit log" sample=${ws.kind === 'sample'} lede="Everything people and agents changed: who, what, before and after, why, and how to undo it.">
      <${AuditLog} />
    <//>`;
  }

  AA.register = function (S) {
    if (!S || AA._registered === S) return;
    AA._registered = S;
    S.ORDER.autonomy = 101; S.ORDER.audit = 102;
    S.register({ id: 'autonomy', label: 'Autonomy and approvals', order: S.ORDER.autonomy, Component: AutonomySection });
    S.register({ id: 'audit', label: 'Audit log', order: S.ORDER.audit, Component: AuditSection });
  };
  MC.ui.AutonomyDial = AutonomyDial; MC.ui.DoneByAgents = DoneByAgents; MC.ui.AuditLog = AuditLog; MC.ui.PolicyMatrix = PolicyMatrix;
  MC.ui.CanThey = CanThey; MC.ui.PolicySimulator = Simulator; MC.ui.ConnectionHealth = ConnectionHealth;
  if (MC.settings && MC.settings.register) AA.register(MC.settings);
})();
