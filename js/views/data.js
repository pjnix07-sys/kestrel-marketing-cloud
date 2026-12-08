/* Marketing Cloud - Data (route 'data'; Phase 8, lane P8D). One plain sentence and one primary action, then six tabs:
   Model (objects, attributes, relationships, events, traits) · Sources (status, mapping, schedules, runs) · Identity (match rules, merge policy)
   · Quality (freshness, volume, contracts, reject queue) · Destinations (purpose-bound syncs out) · Governance (labels, purposes, who can read what).
   The Data Architect builds and the Steward watches; both show their work here. Everything reads MC.datamodel (pure functions of the world);
   every change is a logged catalog action. The sample workspace works on sample data and says so; a real workspace reads the backend too.
   Settings → Connections and Settings → Data now open the matching tab here. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var EMPTY = [];

  function h() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function DM() { return MC.datamodel; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function fmtNum(n) { return MC.fmt && MC.fmt.num ? MC.fmt.num(Math.round(n)) : String(Math.round(n)); }
  function plural(n, a, b) { return fmtNum(n) + ' ' + (n === 1 ? a : (b || a + 's')); }
  function pct(x) { return x === null || x === undefined ? 'Not in the sample' : Math.round(x * 100) + '%'; }
  function useWorld() { return MC.hooks.useSelect(function (w) { return w; }); }
  function dispatch(type, payload) {
    try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  function go(route, focus) { try { MC.nav.go(route, focus); } catch (e) { window.location.hash = '#' + route; } }
  function isReal() { return !!(MC.api && MC.api.isReal && MC.api.isReal()); }
  function ago(hours) { return hours === 0 ? 'under an hour ago' : hours === 1 ? 'an hour ago' : hours < 48 ? hours + ' hours ago' : Math.round(hours / 24) + ' days ago'; }
  function stamp(t) { return MC.fmt && MC.fmt.stamp ? MC.fmt.stamp(t) : 'hour ' + t; }
  function slugKey(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^([0-9])/, 'f_$1').slice(0, 40); }
  function useFocus() {
    var f = MC.hooks.useUi(function (s) { return s.focus && s.focus.data; });
    return f || {};
  }
  function setFocus(patch) {
    try {
      if (MC.uiStore && MC.uiStore.setFocus) MC.uiStore.setFocus('data', patch);
      else MC.uiStore.set(function (s) { var f = Object.assign({}, s.focus || {}); f.data = Object.assign({}, f.data || {}, patch); return { focus: f }; });
    } catch (e) { /* focus is a convenience */ }
  }

  /* ---------------- small parts ---------------- */
  function Btn(p) { var B = ui('Button'); return B ? h`<${B} ...${p} />` : h`<button type="button" onClick=${p.onClick}>${p.children}</button>`; }
  function Details(p) { var D = ui('Details'); return D ? h`<${D} summary=${p.summary} id=${p.id}>${p.children}<//>` : h`<div>${p.children}</div>`; }
  function Msg(p) { return p.text ? h`<p className=${cx('dm-msg', p.tone === 'bad' && 'is-bad')} role=${p.tone === 'bad' ? 'alert' : 'status'}>${p.text}</p>` : null; }
  function Tone(p) {   // a status word with a dot (never colour alone)
    var P = ui('StatusPill');
    var tone = { Connected: 'good', Syncing: 'accent', Delayed: 'warn', Broken: 'crit', Paused: 'neutral', published: 'neutral', draft: 'signal', Unreviewed: 'warn' }[p.word] || p.tone || 'neutral';
    return P ? h`<${P} tone=${tone}>${p.word}<//>` : h`<span>${p.word}</span>`;
  }
  function LabelPill(p) {
    var l = DM().LABELS.filter(function (x) { return x.id === p.label; })[0] || DM().LABELS[0];
    var tone = p.label === 'unreviewed' ? 'warn' : p.label === 'secret' ? 'crit' : p.label === 'sensitive' ? 'signal' : p.label === 'personal' ? 'neutral' : 'good';
    var P = ui('StatusPill');
    return P ? h`<${P} tone=${tone} title=${l.text}>${l.label}<//>` : h`<span>${l.label}</span>`;
  }
  function Table(p) {
    var T = ui('DataTable');
    return T ? h`<${T} id=${p.id} label=${p.label} columns=${p.columns} rows=${p.rows} rowKey=${p.rowKey || 'id'} dense=${true} pageSize=${p.pageSize || 12} empty=${p.empty} />` : null;
  }
  function Block(p) {
    return h`<section className="dm-block" aria-labelledby=${p.id}><h3 className="dm-h3" id=${p.id}>${p.title}</h3>${p.lead ? h`<p className="dm-lead">${p.lead}</p>` : null}${p.children}</section>`;
  }
  function SampleNote(p) {
    var P = ui('Pill');
    return h`<p className="dm-sample">${P ? h`<${P} tone="neutral" size="sm">Sample<//>` : null}<span>${p.children || 'This is the sample workspace: the data is made up, and runs and syncs are examples.'}</span></p>`;
  }
  function Sel(p) {
    var S = ui('Select');
    return S ? h`<${S} id=${p.id} size=${p.size || 'sm'} value=${p.value} options=${p.options} onChange=${p.onChange} aria-label=${p.label} disabled=${p.disabled} placeholder=${p.placeholder} allowEmpty=${p.allowEmpty} />` : null;
  }
  function Inp(p) {
    var T = ui('TextInput');
    return T ? h`<${T} id=${p.id} size=${p.size || 'sm'} value=${p.value} onChange=${p.onChange} aria-label=${p.label} placeholder=${p.placeholder} maxLength=${p.maxLength} />` : null;
  }
  function Fld(p) { var F = ui('Field'); return F ? h`<${F} id=${p.id} label=${p.label} hint=${p.hint} error=${p.error}>${p.children}<//>` : h`<div>${p.children}</div>`; }
  function opts(list, mapper) { return list.map(mapper); }

  // The existing Settings sections are reused inside this page: their file loads on demand.
  var sdState = { p: null, ok: false };
  function loadSettingsData() {
    if (sdState.p) return sdState.p;
    var q = '?v=' + encodeURIComponent(MC.BUILD || '0');
    sdState.p = new Promise(function (resolve) {
      try {
        if (MC.settingsData && MC.settingsData.Connections) { sdState.ok = true; resolve(true); return; }
        if (!document.querySelector('link[data-lazy="settings-data"]')) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/views/settings-data.css' + q; l.setAttribute('data-lazy', 'settings-data'); document.head.appendChild(l); }
        var sc = document.createElement('script'); sc.src = 'js/views/settings-data.js' + q;
        sc.onload = function () { sdState.ok = !!(MC.settingsData && MC.settingsData.Connections); resolve(sdState.ok); };
        sc.onerror = function () { sc.remove(); resolve(false); };
        document.body.appendChild(sc);
      } catch (e) { resolve(false); }
    });
    return sdState.p;
  }
  function Legacy(p) {   // p.part: 'Connections' | 'Data'
    var React = R(), st = React.useState(sdState.ok), ok = st[0], setOk = st[1];
    React.useEffect(function () { var live = true; loadSettingsData().then(function (v) { if (live) setOk(!!v); }); return function () { live = false; }; }, []);
    var C = ok && MC.settingsData ? MC.settingsData[p.part] : null;
    if (!C) return h`<p className="dm-note">Loading${'…'}</p>`;
    var ws = MC.api && MC.api.activeWorkspace ? MC.api.activeWorkspace() : { id: 'sample', kind: 'sample', name: 'Fernway Outfitters' };
    return h`<${C} workspace=${ws} api=${MC.api} />`;
  }

  // Server data for real workspaces (null in the sample): { data, error, loading, reload }.
  function useApi(path, deps) {
    var React = R(), st = React.useState({ data: null, error: '', loading: false }), s = st[0], set = st[1], tk = React.useState(0), tick = tk[0], setTick = tk[1];
    React.useEffect(function () {
      if (!isReal() || !path) { set({ data: null, error: '', loading: false }); return undefined; }
      var live = true; set(function (o) { return { data: o.data, error: '', loading: true }; });
      MC.api.get(path).then(function (d) { if (live) set({ data: d, error: '', loading: false }); }, function (e) { if (live) set({ data: null, error: (e && e.message) || 'The backend did not answer.', loading: false }); });
      return function () { live = false; };
    }, (deps || []).concat([path, tick]));
    return { data: s.data, error: s.error, loading: s.loading, reload: function () { setTick(function (x) { return x + 1; }); } };
  }

  /* =====================================================================================
     Header: the verdict, the primary action, what the Architect did lately
     ===================================================================================== */
  function facts(w, serverSources) {
    var d = DM(), items = [], src = serverSources || d.sources(w), bad = src.filter(function (s) { return s.status === 'Broken' || s.status === 'Delayed'; }), s = d.slice(w);
    if (s.draft) items.push({ text: 'A model change is waiting to be published', tab: 'model', first: true });
    var un = d.governance(w).unreviewed.length; if (un) items.push({ text: plural(un, 'field needs', 'fields need') + ' a label', tab: 'governance' });
    if (bad.length) items.push({ text: bad[0].name + ' is ' + bad[0].status.toLowerCase(), tab: 'sources' });
    var cov = d.coverage(w).length; if (cov) items.push({ text: plural(cov, 'field arrives', 'fields arrive') + ' and ' + (cov === 1 ? 'is' : 'are') + ' not modelled', tab: 'sources' });
    var rj = d.rejects(w), open = rj.quarantined.filter(function (x) { return x.state === 'open'; }).length + rj.errors.filter(function (x) { return x.state === 'open'; }).length;
    if (open) items.push({ text: plural(open, 'item') + ' in the reject queue', tab: 'quality' });
    var id = d.identitySummary(w); if (id.candidates.length) items.push({ text: plural(id.candidates.length, 'possible duplicate'), tab: 'identity' });
    return { items: items, fresh: !bad.length, sources: src };
  }
  function ArchitectStrip(p) {
    var w = p.world, P = w.proposals, rows = [];
    ((P && P.order) || EMPTY).forEach(function (id) { var x = P.byId[id]; if (x && (x.agentId === 'architect' || (x.agentId === 'steward' && /data|source|field/i.test(x.title || ''))) && rows.length < 6) rows.push(x); });
    var open = rows.filter(function (x) { return x.status === 'pending'; });
    var done = rows.filter(function (x) { return x.status === 'applied' || x.status === 'auto'; }).slice(0, 3);
    var vers = DM().slice(w).versions.slice(-2).reverse();
    return h`<div className="dm-strip" id="dm-architect" role="region" aria-label="What the Data Architect is doing">
      <p className="dm-strip-h"><strong>Data Architect</strong> ${open.length ? h`<span>${plural(open.length, 'proposal')} waiting for you</span>` : h`<span>nothing waiting on you</span>`}</p>
      <ul className="dm-strip-list">
        ${open.slice(0, 2).map(function (x) { return h`<li key=${x.id}>Proposed: ${x.title} <a href="#approvals">Review</a></li>`; })}
        ${done.map(function (x) { return h`<li key=${x.id}>Did: ${x.title}</li>`; })}
        ${vers.map(function (v) { return h`<li key=${'v' + v.version}>Published model version ${v.version}: ${v.summary}</li>`; })}
        ${!open.length && !done.length && !vers.length ? h`<li>It has not changed anything yet. It reads what arrives, drafts mappings and labels, and asks you before anything is published.</li>` : null}
      </ul>
    </div>`;
  }

  var TABS = [{ id: 'model', label: 'Model' }, { id: 'sources', label: 'Sources' }, { id: 'identity', label: 'Identity' }, { id: 'quality', label: 'Quality' }, { id: 'destinations', label: 'Destinations' }, { id: 'governance', label: 'Governance' }];
  var TAB_IDS = TABS.map(function (t) { return t.id; });

  function DataView() {
    var w = useWorld(), focus = useFocus(), tab = TAB_IDS.indexOf(focus.tab) >= 0 ? focus.tab : 'model';
    var srvSrc = useApi('/api/sources', []);
    if (!w || !w.profiles) return h`<section className="v-data"><h1 id="page-title" tabIndex="-1" className="dm-title">Data</h1><p className="dm-sub">Loading${'…'}</p></section>`;
    var sources = isReal() ? (srvSrc.data && srvSrc.data.sources ? srvSrc.data.sources.map(normServer) : EMPTY) : null;
    var f = facts(w, isReal() ? (sources || []) : null), Tabs = ui('Tabs');
    var sentence = isReal() && !sources ? 'Loading your sources' + '…'
      : f.items.length ? 'Your data is ' + (f.fresh ? 'fresh' : 'not all fresh') + ' and ' + plural(f.items.length, 'thing needs', 'things need') + ' a look.'
      : (isReal() && !sources.length) ? 'Connect your store and the team starts building your model from it.' : 'Everything is fresh and in the model.';
    var primary = f.items.length ? { label: f.items[0].text.indexOf('model change') >= 0 ? 'Review the model change' : 'Look at ' + (f.items.length === 1 ? '1 thing' : f.items.length + ' things'), tab: f.items[0].tab }
      : { label: 'Add a source', tab: 'sources' };
    function setTab(t) { setFocus({ tab: t, field: null, source: null }); }
    var body = tab === 'sources' ? h`<${SourcesTab} world=${w} server=${srvSrc} sources=${sources} />`
      : tab === 'identity' ? h`<${IdentityTab} world=${w} />`
      : tab === 'quality' ? h`<${QualityTab} world=${w} />`
      : tab === 'destinations' ? h`<${DestinationsTab} world=${w} />`
      : tab === 'governance' ? h`<${GovernanceTab} world=${w} />`
      : h`<${ModelTab} world=${w} focus=${focus} />`;
    return h`<section className="v-data" data-tab=${tab}>
      <header className="dm-header">
        <div className="dm-head-main">
          <h1 id="page-title" tabIndex="-1" className="dm-title">Data</h1>
          <p className="dm-sub" id="dm-sentence">${sentence}</p>
          ${f.items.length ? h`<ul className="dm-items" aria-label="Things that need a look">${f.items.slice(0, 4).map(function (it) { return h`<li key=${it.text}><button type="button" className="dm-link" onClick=${function () { setTab(it.tab); }}>${it.text}</button></li>`; })}</ul>` : null}
        </div>
        <div className="dm-head-act">
          <${Btn} kind="primary" id="dm-primary" onClick=${function () { setTab(primary.tab); }}>${primary.label}<//>
          ${ui('AskButton') ? h`<${ui('AskButton')} label="Ask the Data Architect" roleId="architect" text="" />` : null}
          ${ui('PageMoment') ? h`<${ui('PageMoment')} id="page-data" />` : null}
          ${/* Lane R: a changed field or an import, asked about */ ui('PageAgent') && MC.pageAgents ? h`<${ui('PageAgent')} id="data" route="data" part="data" label="your data" roleId="steward" entry="Ask about this data" intro=${MC.pageAgents.intro.data} />` : null}
        </div>
      </header>
      ${isReal() ? null : h`<${SampleNote} />`}
      ${/* Lane R: a field that changed at a source, in plain words, with the one-click fix */ ui('DriftAgent') ? h`<${ui('DriftAgent')} />` : null}
      <${ArchitectStrip} world=${w} />
      <div className="dm-tabs-wrap">${Tabs ? h`<${Tabs} id="dm-tabs" label="Data sections" tabs=${TABS} value=${tab} onChange=${setTab} />` : null}</div>
      <div className="dm-panel" role="tabpanel" id=${'dm-panel-' + tab} aria-labelledby=${'dm-tabs-' + tab}>${body}</div>
    </section>`;
  }

  function normServer(s) {   // the backend's source row, in the shape the tabs use
    return { id: s.id, conn: s.provider, name: s.name || s.provider, kind: s.kind || '', status: s.status, reason: s.reason || '', next: s.next || null, everyHours: s.everyHours || null, paused: s.status === 'Paused',
      lastSyncHoursAgo: s.lastSyncHoursAgo, rows: s.rows || 0, streams: s.streams || [], fields: s.fields || [], drift: [], mapped: !!s.mapped, lastRun: s.lastRun || null, sample: false, server: true };
  }

  /* =====================================================================================
     Model
     ===================================================================================== */
  function csvRows(text) {   // small CSV reader: header row, quoted cells, up to 200 rows
    var rows = [], row = [], cell = '', q = false, i, c;
    text = String(text || '').replace(/^﻿/, '');
    for (i = 0; i < text.length; i++) {
      c = text.charAt(i);
      if (q) { if (c === '"') { if (text.charAt(i + 1) === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text.charAt(i + 1) === '\n') i++; row.push(cell); cell = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = []; }
      else cell += c;
    }
    row.push(cell); if (row.length > 1 || row[0] !== '') rows.push(row);
    if (!rows.length) return [];
    var head = rows[0].map(function (x) { return String(x).trim(); });
    return rows.slice(1, 201).map(function (r) { var o = {}; head.forEach(function (k, j) { o[k] = r[j] === undefined ? '' : r[j]; }); return o; });
  }

  /* The data model drawn as a diagram: objects as nodes, the real relationships as lines (many-to-one ends on the "one" side). */
  var NODE_POS = { people: [50, 50], orders: [14, 22], events: [86, 22], products: [14, 80], loyalty: [86, 80] };
  var EXTRA_POS = [[50, 14], [50, 88], [30, 50], [70, 50]];
  function posOf(objs, key) { var i = objs.findIndex(function (o) { return o.key === key; }); return i < 0 ? null : (NODE_POS[key] || EXTRA_POS[i % EXTRA_POS.length]); }
  function ModelLinks(p) {
    var lines = (p.rels || EMPTY).map(function (r) { var a = posOf(p.objs, r.from), b = posOf(p.objs, r.to); return a && b ? { id: r.id, a: a, b: b, many: r.cardinality === 'many-to-one' } : null; }).filter(Boolean);
    return h`<svg className="dm-links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">${lines.map(function (l) { return h`<line key=${l.id} x1=${l.a[0]} y1=${l.a[1]} x2=${l.b[0]} y2=${l.b[1]} vectorEffect="non-scaling-stroke" />`; })}</svg>`;
  }
  function ObjectCard(p) {
    var o = p.o, P = ui('Pill');
    var pos = NODE_POS[o.key] || EXTRA_POS[(p.i || 0) % EXTRA_POS.length];
    return h`<li className=${cx('dm-obj', p.on && 'is-on')} data-object=${o.key} style=${{ '--x': pos[0] + '%', '--y': pos[1] + '%' }}>
      <button type="button" className="dm-obj-btn" aria-pressed=${p.on ? 'true' : 'false'} onClick=${p.onPick}>
        <span className="dm-obj-name">${o.name}</span>
        <span className="dm-obj-rows num">${o.rows ? fmtNum(o.rows) + (o.rows === 1 ? ' row' : ' rows') : 'No rows yet'}</span>
        <span className="dm-obj-tags">${plural(o.fieldCount, 'field')}${o.kind === 'custom' ? ' · yours' : ''}${o.status === 'draft' ? ' · draft' : ''}${o.sample && o.kind === 'custom' ? ' · sample' : ''}</span>
      </button>
    </li>`;
  }

  function ModelTab(p) {
    var React = R(), w = p.world, d = DM(), objs = d.objects(w), s = d.slice(w);
    var sel = React.useState(p.focus.object || 'people'), obj = sel[0], setObj = sel[1];
    var addSt = React.useState(false), adding = addSt[0], setAdding = addSt[1];
    var msgSt = React.useState({ text: '', tone: '' }), msg = msgSt[0], setMsg = msgSt[1];
    var cur = objs.filter(function (o) { return o.key === obj; })[0] || objs[0];
    var rels = d.relationships(w), dry = d.dryRun(w), df = d.diff(w), facts0 = d.facts(w);
    function act(type, payload, ok) { var r = dispatch(type, payload); setMsg(r.ok ? { text: ok || 'Done.', tone: '' } : { text: r.error || 'That didn’t work.', tone: 'bad' }); return r; }
    var sentence = 'What you know about each customer: ' + plural(facts0.people, 'person', 'people') + ', ' + plural(facts0.orders, 'order') + ' and ' + plural(objs.filter(function (o) { return o.kind === 'custom'; }).length, 'object') + ' you added.';
    return h`<div className="dm-model">
      <p className="dm-lead" id="dm-model-sentence">${sentence}</p>
      <div className="dm-actions">
        <${Btn} kind=${df.empty ? 'secondary' : 'ghost'} id="dm-add-object" onClick=${function () { setAdding(!adding); }} aria-expanded=${adding ? 'true' : 'false'}>Add something to track<//>
        ${ui('AskButton') ? h`<${ui('AskButton')} label="Describe it to the Architect" roleId="architect" text="add returns to the model" />` : null}
      </div>
      <${Msg} text=${msg.text} tone=${msg.tone} />
      ${adding ? h`<${AddObject} world=${w} onDone=${function (k) { setAdding(false); if (k) setObj(k); setMsg({ text: 'Added as a draft. Publish it when you are ready.', tone: '' }); }} />` : null}
      ${s.draft ? h`<${DraftPanel} world=${w} diff=${df} dry=${dry} onMsg=${setMsg} />` : null}
      <div className="dm-diagram"><${ModelLinks} objs=${objs} rels=${rels} cur=${cur && cur.key} />
        <ul className="dm-objs" aria-label="Objects">${objs.map(function (o, i) { return h`<${ObjectCard} key=${o.key} o=${o} i=${i} on=${o.key === (cur && cur.key)} onPick=${function () { setObj(o.key); }} />`; })}</ul></div>
      ${cur ? h`<${ObjectDetail} key=${cur.key} world=${w} o=${cur} onMsg=${setMsg} onGone=${function () { setObj('people'); }} focusField=${p.focus.field} />` : null}
      <${Details} summary=${'Relationships (' + rels.length + ')'}>
        <${Relationships} world=${w} rels=${rels} dry=${dry} objs=${objs} onMsg=${setMsg} />
      <//>
      <${Details} summary="Events">
        <${Events} world=${w} />
      <//>
      <${Details} summary="Computed traits">
        <${Traits} world=${w} onMsg=${setMsg} />
      <//>
      <${Details} summary=${'Model versions (' + s.versions.length + ')'}>
        ${s.versions.length ? h`<ul className="dm-plain">${s.versions.slice().reverse().map(function (v) { return h`<li key=${v.version}><strong>Version ${v.version}</strong> · ${stamp(v.tick)} · ${v.summary} <${Btn} size="sm" kind="ghost" onClick=${function () { act('model/restore', { version: v.version }, 'Restored the model from before version ' + v.version + '.'); }}>Restore the version before<//></li>`; })}</ul>`
          : h`<p className="dm-note">Nothing published yet. Every change starts as a draft and shows what it changes before it goes live.</p>`}
      <//>
    </div>`;
  }

  function DraftPanel(p) {
    var df = p.diff, dry = p.dry, d = DM(), w = p.world;
    function pub() { var r = dispatch('model/publish', {}); p.onMsg(r.ok ? { text: 'Published. The new fields start Unreviewed: review them in Governance before anything uses them.', tone: '' } : { text: r.error, tone: 'bad' }); }
    function drop() { var r = dispatch('model/discard', {}); p.onMsg(r.ok ? { text: 'Draft discarded.', tone: '' } : { text: r.error, tone: 'bad' }); }
    var rows = df.added.map(function (x) { return { id: 'a' + x.kind + x.key, kind: 'Added', what: x.kind.replace(/s$/, '') + ' ' + x.name }; })
      .concat(df.changed.map(function (x) { return { id: 'c' + x.kind + x.key, kind: 'Changed', what: x.kind.replace(/s$/, '') + ' ' + x.name }; }))
      .concat(df.removed.map(function (x) { return { id: 'r' + x.kind + x.key, kind: 'Removed', what: x.kind.replace(/s$/, '') + ' ' + x.name }; }));
    return h`<div className="dm-draft" id="dm-draft" role="region" aria-label="Draft model changes">
      <p className="dm-draft-h"><strong>Draft:</strong> ${d.diffText(df)}. Nothing uses it until you publish.</p>
      <ul className="dm-plain">${rows.slice(0, 12).map(function (r) { return h`<li key=${r.id}><span className="dm-tag">${r.kind}</span> ${r.what}</li>`; })}</ul>
      <p className=${cx('dm-note', dry.blocked && 'is-bad')} role=${dry.blocked ? 'alert' : null}>${dry.text}</p>
      <div className="dm-actions"><${Btn} kind="primary" id="dm-publish" onClick=${pub} disabled=${dry.blocked}>Publish<//><${Btn} kind="ghost" id="dm-discard" onClick=${drop}>Discard the draft<//></div>
    </div>`;
  }

  function AddObject(p) {
    var React = R(), d = DM(), st = React.useState(''), name = st[0], setName = st[1], es = React.useState('');
    var err = es[0], setErr = es[1];
    function useTpl(t) {
      var r = dispatch('model/define-object', { key: t.key, name: t.name, template: t.id });
      if (!r.ok) setErr(r.error); else p.onDone(t.key);
    }
    function own() {
      var key = slugKey(name); if (!key) { setErr('Give it a name.'); return; }
      var r = dispatch('model/define-object', { key: key, name: name.trim(), primaryKey: 'id' });
      if (!r.ok) setErr(r.error); else p.onDone(key);
    }
    var have = d.objects(p.world).map(function (o) { return o.key; });
    return h`<div className="dm-add" id="dm-add-panel">
      <p className="dm-lead">Pick what you want to track. The Architect fills in the fields; you can change them before anything goes live.</p>
      <ul className="dm-tpls">${d.TEMPLATES.map(function (t) { return h`<li key=${t.id}><button type="button" className="dm-tpl" disabled=${have.indexOf(t.key) >= 0} onClick=${function () { useTpl(t); }}><strong>${t.name}</strong><span>${have.indexOf(t.key) >= 0 ? 'Already in the model' : t.blurb}</span></button></li>`; })}</ul>
      <div className="dm-inline"><${Fld} id="dm-new-name" label="Or name your own object"><${Inp} id="dm-new-name" label="Object name" value=${name} onChange=${setName} placeholder="For example Warranties" /><//><${Btn} onClick=${own}>Add<//></div>
      <${Msg} text=${err} tone="bad" />
    </div>`;
  }

  function ObjectDetail(p) {
    var React = R(), w = p.world, d = DM(), o = p.o, attrs = d.attributes(w, o.key), s = d.slice(w);
    var fs = React.useState(p.focusField || null), field = fs[0], setField = fs[1];
    var ns = React.useState(false), addF = ns[0], setAddF = ns[1];
    var rs = React.useState(false), rowsOpen = rs[0], setRowsOpen = rs[1];
    var custom = o.kind === 'custom' && !o.builtinSample;
    var rows = (s.records[o.key] || EMPTY);
    var cols = [
      { key: 'name', label: 'Field', render: function (r) { return h`<button type="button" className="dm-link" onClick=${function () { setField(r.ref); }}>${r.name}</button>`; } },
      { key: 'type', label: 'Type', render: function (r) { return (d.TYPES.filter(function (t) { return t.id === r.type; })[0] || {}).label || r.type; } },
      { key: 'fill', label: 'Filled', align: 'right', render: function (r) { return pct(r.fill); } },
      { key: 'label', label: 'Label', render: function (r) { return h`<${LabelPill} label=${r.label} />`; } },
      { key: 'source', label: 'Comes from' },
      { key: 'used', label: 'Used by', align: 'right', render: function (r) { var u = d.usedBy(w, r.ref); return d.usedByCount(u) ? d.usedByText(u) : 'Nothing yet'; } },
      { key: 'status', label: '', render: function (r) { return r.status === 'draft' ? h`<${Tone} word="draft" />` : null; } }
    ];
    return h`<div className="dm-detail" data-object-detail=${o.key}>
      <div className="dm-detail-h"><h3 className="dm-h3" id=${'dm-obj-' + o.key}>${o.name}</h3><span className="dm-note">${o.description} Key: ${o.primaryKey}.</span></div>
      <${Table} id=${'dm-fields-' + o.key} label=${o.name + ' fields'} columns=${cols} rows=${attrs} rowKey="ref" pageSize=${10} empty="No fields yet." />
      ${field ? h`<${FieldPanel} world=${w} refKey=${field} onClose=${function () { setField(null); }} onMsg=${p.onMsg} />` : null}
      <div className="dm-actions">
        ${o.kind === 'custom' ? h`<${Btn} size="sm" onClick=${function () { setAddF(!addF); }} id="dm-add-field">Add a field<//>` : h`<${Btn} size="sm" onClick=${function () { setAddF(!addF); }} id="dm-add-field">Add a field<//>`}
        ${custom ? h`<${Btn} size="sm" kind="ghost" onClick=${function () { setRowsOpen(!rowsOpen); }} id="dm-load-rows">Load sample rows<//>` : null}
        ${custom ? h`<${Btn} size="sm" kind="ghost" onClick=${function () { var r = dispatch('model/remove-object', { key: o.key }); p.onMsg(r.ok ? { text: o.name + ' removed from the draft.', tone: '' } : { text: r.error, tone: 'bad' }); if (r.ok) p.onGone(); }}>Remove ${o.name}<//>` : null}
      </div>
      ${addF ? h`<${AddField} world=${w} object=${o.key} onDone=${function (m) { setAddF(false); p.onMsg(m); }} />` : null}
      ${rowsOpen ? h`<${LoadRows} world=${w} object=${o} onDone=${function (m) { setRowsOpen(false); p.onMsg(m); }} />` : null}
      ${custom && rows.length ? h`<${Details} summary=${'Rows held (' + rows.length + ')'}><${Table} id=${'dm-rows-' + o.key} label=${o.name + ' rows'} columns=${attrs.map(function (a) { return { key: a.key, label: a.name }; })} rows=${rows.map(function (r, i) { return Object.assign({ _i: i }, r); })} rowKey="_i" pageSize=${8} empty="No rows." /><//>` : null}
      ${o.kind === 'custom' && o.builtinSample ? h`<${SampleRows} world=${w} o=${o} attrs=${attrs} />` : null}
    </div>`;
  }

  function SampleRows(p) {
    var w = p.world, rows = [];
    if (p.o.key === 'products') rows = (w.catalog.products || EMPTY).slice(0, 5).map(function (x) { return { id: x.id, name: x.name, category: x.cat, price: MC.fmt.money(x.price), margin: Math.round(x.margin * 100) + '%' }; });
    else if (p.o.key === 'loyalty' && w.profiles) {
      var P = w.profiles, tiers = (MC.data && MC.data.TIERS) || [];
      for (var i = 0; i < Math.min(5, P.n); i++) rows.push({ person: String(P.id[i]), tier: (tiers[P.tier[i]] || {}).label || '', points: fmtNum(P.spend[i]) });
    }
    if (!rows.length) return null;
    return h`<${Details} summary="First rows"><${Table} id=${'dm-sample-' + p.o.key} label="First rows" columns=${p.attrs.map(function (a) { return { key: a.key, label: a.name }; })} rows=${rows.map(function (r, i) { return Object.assign({ _i: i }, r); })} rowKey="_i" pageSize=${5} empty="No rows." /><//>`;
  }

  function AddField(p) {
    var React = R(), d = DM(), st = React.useState({ name: '', type: 'text', enumText: '', required: false, ref: 'people' }), v = st[0], set = st[1], es = React.useState(''), err = es[0], setErr = es[1];
    function save() {
      var key = slugKey(v.name); if (!key) { setErr('Give the field a name.'); return; }
      var pl = { object: p.object, key: key, name: v.name.trim(), type: v.type, required: v.required };
      if (v.type === 'enum') pl.enum = v.enumText.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
      if (v.type === 'reference') pl.refObject = v.ref;
      var r = dispatch('model/add-field', pl);
      if (!r.ok) setErr(r.error); else p.onDone({ text: 'Added “' + v.name.trim() + '” as a draft. It starts Unreviewed: nothing can use it until you review it.', tone: '' });
    }
    return h`<div className="dm-form">
      <${Fld} id="dm-nf-name" label="Field name"><${Inp} id="dm-nf-name" label="Field name" value=${v.name} onChange=${function (x) { set(Object.assign({}, v, { name: x })); }} placeholder="For example Loyalty points" /><//>
      <${Fld} id="dm-nf-type" label="Type"><${Sel} id="dm-nf-type" label="Type" value=${v.type} options=${d.TYPES.map(function (t) { return { value: t.id, label: t.label }; })} onChange=${function (x) { set(Object.assign({}, v, { type: x })); }} /><//>
      ${v.type === 'enum' ? h`<${Fld} id="dm-nf-enum" label="Allowed values (comma separated)"><${Inp} id="dm-nf-enum" label="Allowed values" value=${v.enumText} onChange=${function (x) { set(Object.assign({}, v, { enumText: x })); }} /><//>` : null}
      ${v.type === 'reference' ? h`<${Fld} id="dm-nf-ref" label="Links to"><${Sel} id="dm-nf-ref" label="Links to" value=${v.ref} options=${d.objects(p.world).map(function (o) { return { value: o.key, label: o.name }; })} onChange=${function (x) { set(Object.assign({}, v, { ref: x })); }} /><//>` : null}
      <${ui('Checkbox')} id="dm-nf-req" label="Required" checked=${v.required} onChange=${function (x) { set(Object.assign({}, v, { required: x })); }} />
      <${Msg} text=${err} tone="bad" />
      <div className="dm-actions"><${Btn} kind="primary" size="sm" id="dm-nf-save" onClick=${save}>Add to the draft<//></div>
    </div>`;
  }

  function LoadRows(p) {
    var React = R(), st = React.useState(''), text = st[0], setText = st[1], es = React.useState(''), err = es[0], setErr = es[1], d = DM();
    var attrs = d.attributes(p.world, p.object.key), head = attrs.map(function (a) { return a.key; }).join(',');
    function load() {
      var rows = csvRows(text); if (!rows.length) { setErr('Paste a header row and at least one row.'); return; }
      var r = dispatch('model/load-rows', { object: p.object.key, rows: rows });
      if (!r.ok) setErr(r.error); else { var s = d.slice(p.world); p.onDone({ text: 'Loaded ' + plural(rows.length, 'row') + '. Rows that do not fit the fields go to the reject queue in Quality.', tone: '' }); }
    }
    return h`<div className="dm-form">
      <${Fld} id="dm-rows-text" label="Paste rows as CSV" hint=${'First line is the column names: ' + head}><${ui('TextArea')} id="dm-rows-text" rows=${5} value=${text} onChange=${setText} /><//>
      <${Msg} text=${err} tone="bad" />
      <div className="dm-actions"><${Btn} kind="primary" size="sm" id="dm-rows-load" onClick=${load}>Load rows<//></div>
    </div>`;
  }

  function FieldPanel(p) {
    var React = R(), w = p.world, d = DM(), a = d.attribute(w, p.refKey), es = React.useState('');
    if (!a) return null;
    var u = d.usedBy(w, a.ref), ln = d.lineage(w, a.ref), im = d.impact(w, a.ref), pf = d.preflight(w, a.ref), custom = !a.core;
    function remove() { var r = dispatch('model/remove-field', { ref: a.ref }); p.onMsg(r.ok ? { text: 'Removed from the draft.', tone: '' } : { text: r.error, tone: 'bad' }); if (r.ok) p.onClose(); }
    return h`<div className="dm-field" id="dm-field-panel" role="region" aria-label=${'About ' + a.name}>
      <div className="dm-detail-h"><h4 className="dm-h4">${a.name}</h4><${Btn} size="sm" kind="ghost" onClick=${p.onClose}>Close<//></div>
      <p className="dm-note">${a.description}</p>
      <p className="dm-lineage" id="dm-lineage">${ln.text}</p>
      <ul className="dm-plain">
        <li><strong>Used by:</strong> ${d.usedByText(u)}</li>
        <li><strong>If you changed it:</strong> ${im.text}${im.blocking.length ? ' A live journey uses it, so removing it is blocked.' : ''}</li>
        ${pf.warns.length ? h`<li className="is-warn"><strong>Before you use it:</strong> ${pf.warns.join(' ')}</li>` : null}
        ${a.enum ? h`<li><strong>Allowed values:</strong> ${a.enum.slice(0, 12).join(', ')}</li>` : null}
      </ul>
      ${custom ? h`<div className="dm-actions"><${Btn} size="sm" kind="ghost" onClick=${remove}>Remove this field<//></div>` : null}
    </div>`;
  }

  function Relationships(p) {
    var d = DM(), w = p.world;
    var drMap = {}; p.dry.relations.forEach(function (r) { drMap[r.id] = r; });
    var cols = [
      { key: 'text', label: 'Relationship', render: function (r) { return d.relationText(r, w); } },
      { key: 'cardinality', label: 'Kind', render: function (r) { return (d.CARDINALITIES.filter(function (c) { return c.id === r.cardinality; })[0] || {}).label; } },
      { key: 'check', label: 'Check', render: function (r) { var x = drMap[r.id]; return x ? x.note : ''; } },
      { key: 'status', label: '', render: function (r) { return r.status === 'draft' ? h`<${Tone} word="draft" />` : null; } }
    ];
    var React = R(), st = React.useState({ from: p.objs[0] ? p.objs[0].key : '', to: 'people', field: '', card: 'many-to-one' }), v = st[0], set = st[1], es = React.useState(''), err = es[0], setErr = es[1];
    var fromAttrs = v.from ? d.attributes(w, v.from) : [];
    function relate() {
      var r = dispatch('model/relate', { from: v.from, to: v.to, fromField: v.field || (fromAttrs[0] && fromAttrs[0].key), cardinality: v.card });
      if (!r.ok) setErr(r.error); else { setErr(''); p.onMsg({ text: 'Relationship added to the draft.', tone: '' }); }
    }
    return h`<div className="dm-rels">
      <${RelDiagram} world=${w} rels=${p.rels} objs=${p.objs} />
      <${Table} id="dm-rels" label="Relationships" columns=${cols} rows=${p.rels} rowKey="id" pageSize=${8} empty="No relationships yet." />
      <p className="dm-note">${p.dry.text}</p>
      <div className="dm-inline">
        <${Sel} id="dm-rel-from" label="From object" value=${v.from} options=${p.objs.map(function (o) { return { value: o.key, label: o.name }; })} onChange=${function (x) { set(Object.assign({}, v, { from: x, field: '' })); }} />
        <${Sel} id="dm-rel-field" label="Linking field" value=${v.field} placeholder="Field" allowEmpty=${true} options=${fromAttrs.map(function (a) { return { value: a.key, label: a.name }; })} onChange=${function (x) { set(Object.assign({}, v, { field: x })); }} />
        <${Sel} id="dm-rel-card" label="Kind" value=${v.card} options=${d.CARDINALITIES.map(function (c) { return { value: c.id, label: c.label }; })} onChange=${function (x) { set(Object.assign({}, v, { card: x })); }} />
        <${Sel} id="dm-rel-to" label="To object" value=${v.to} options=${p.objs.map(function (o) { return { value: o.key, label: o.name }; })} onChange=${function (x) { set(Object.assign({}, v, { to: x })); }} />
        <${Btn} size="sm" onClick=${relate} id="dm-rel-add">Relate<//>
      </div>
      <${Msg} text=${err} tone="bad" />
    </div>`;
  }

  // A small node-and-link diagram. The table beside it is the keyboard and screen-reader equivalent.
  function RelDiagram(p) {
    var objs = p.objs, n = objs.length, W = 640, Hh = Math.max(180, 60 + Math.ceil(n / 3) * 70), pos = {};
    objs.forEach(function (o, i) { var col = i % 3, row = Math.floor(i / 3); pos[o.key] = { x: 40 + col * 200, y: 30 + row * 70 }; });
    return h`<figure className="dm-diagram" aria-label="Relationship diagram">
      <svg viewBox=${'0 0 ' + W + ' ' + Hh} role="img" aria-label=${'Diagram of ' + n + ' objects and ' + p.rels.length + ' relationships. The table below lists the same relationships.'} width="100%" style=${{ maxWidth: W }}>
        ${p.rels.map(function (r) {
          var a = pos[r.from], b = pos[r.to]; if (!a || !b) return null;
          return h`<g key=${r.id}><line x1=${a.x + 70} y1=${a.y + 18} x2=${b.x + 70} y2=${b.y + 18} className=${cx('dm-edge', r.status === 'draft' && 'is-draft')} /><circle cx=${(a.x + b.x) / 2 + 70} cy=${(a.y + b.y) / 2 + 18} r="3" className="dm-edge-dot" /></g>`;
        })}
        ${objs.map(function (o) { var q = pos[o.key]; return h`<g key=${o.key}><rect x=${q.x} y=${q.y} width="140" height="36" rx="4" className=${cx('dm-node', o.kind === 'custom' && 'is-custom', o.status === 'draft' && 'is-draft')} /><text x=${q.x + 70} y=${q.y + 22} textAnchor="middle" className="dm-node-t">${o.name}</text></g>`; })}
      </svg>
    </figure>`;
  }

  function Events(p) {
    var d = DM(), evs = d.events(p.world);
    var cols = [
      { key: 'name', label: 'Event', render: function (r) { return h`<span><strong>${r.name}</strong><br /><span className="dm-note">${r.description}</span></span>`; } },
      { key: 'props', label: 'Properties', render: function (r) { return r.props.length ? r.props.map(function (x) { return x.key + ' (' + x.type + ')'; }).join(', ') : 'None'; } },
      { key: 'source', label: 'Source' },
      { key: 'used', label: 'In use by', render: function (r) { return r.inUse.length ? r.inUse.map(function (x) { return x.name; }).slice(0, 3).join(', ') + (r.inUse.length > 3 ? ' and ' + (r.inUse.length - 3) + ' more' : '') : 'Nothing yet'; } }
    ];
    return h`<${Table} id="dm-events" label="Events" columns=${cols} rows=${evs} rowKey="key" pageSize=${8} empty="No events." />`;
  }
  function Traits(p) {
    var React = R(), d = DM(), tr = d.traits(p.world), st = React.useState(''), name = st[0], setName = st[1], fs = React.useState('days_since'), fn = fs[0], setFn = fs[1];
    function add() { var key = slugKey(fn + '_order'), r = dispatch('model/trait', { key: slugKey(name) || key, name: name.trim() || 'Days since last order', fn: fn, of: 'order' }); p.onMsg(r.ok ? { text: 'Trait added to the draft.', tone: '' } : { text: r.error, tone: 'bad' }); if (r.ok) setName(''); }
    return h`<div>
      <ul className="dm-plain">${tr.map(function (t) { return h`<li key=${t.key}><strong>${t.name}</strong> <span className="dm-note">${t.formula}${t.builtin ? ' · built in' : ''}</span></li>`; })}</ul>
      <div className="dm-inline"><${Inp} id="dm-trait-name" label="Trait name" value=${name} onChange=${setName} placeholder="Days since last order" />
        <${Sel} id="dm-trait-fn" label="Formula" value=${fn} options=${[{ value: 'days_since', label: 'Days since' }, { value: 'count', label: 'Count of' }, { value: 'sum', label: 'Sum of' }, { value: 'first', label: 'First' }, { value: 'last', label: 'Last' }]} onChange=${setFn} />
        <${Btn} size="sm" onClick=${add}>Add trait<//></div>
    </div>`;
  }

  /* =====================================================================================
     Sources
     ===================================================================================== */
  function SourceRow(p) {
    var s = p.s, d = DM(), spark = ui('Sparkline') || (MC.charts && MC.charts.Sparkline);
    var runs = s.sample ? d.runs(p.world, s.id).slice(0, 8).reverse() : [];
    var tone = { Connected: 'ok', Delayed: 'warn', Broken: 'bad', Paused: 'off' }[s.status] || 'off';
    var ago = typeof s.lastSyncHoursAgo === 'number' ? s.lastSyncHoursAgo : null, every = s.everyHours || 0;
    var fresh = ago === null || !every ? null : Math.max(0.04, 1 - Math.min(1, ago / (every * 3)));
    var freshWord = ago === null ? '' : (ago <= 1 ? 'synced within the hour' : 'synced ' + ago + ' hours ago');
    return h`<li className=${cx('dm-src', p.open && 'is-open')} data-source=${s.id}>
      <div className="dm-src-row">
        <div className="dm-src-id"><span className=${'dm-dot is-' + tone} aria-hidden="true"></span><div><p className="dm-src-name">${s.name}</p><p className="dm-note">${s.kind}</p></div></div>
        <p className="dm-src-count num" aria-label=${(s.rows ? fmtNum(s.rows) : 'No') + ' rows'}><strong>${s.rows ? fmtNum(s.rows) : '0'}</strong><span>rows</span></p>
        <div className="dm-fresh">${fresh !== null ? h`<span className=${'dm-fresh-bar is-' + tone} role="img" aria-label=${'Freshness: ' + freshWord}><span style=${{ width: Math.round(fresh * 100) + '%' }}></span></span><span className="dm-note">${freshWord}${every ? ', every ' + every + (every === 1 ? ' hour' : ' hours') : ''}</span>` : null}</div>
        <span className="dm-src-btns"><${Tone} word=${s.status} />
          ${s.next ? h`<${Btn} size="sm" kind="primary" onClick=${p.onFix}>${s.next}<//>` : null}
          <${Btn} size="sm" kind="ghost" onClick=${p.onOpen} aria-expanded=${p.open ? 'true' : 'false'}>${p.open ? 'Close' : 'Details'}<//>
        </span>
      </div>
      ${s.status !== 'Connected' ? h`<p className="dm-src-reason">${s.reason}</p>` : null}
      ${runs.length ? h`<${Details} summary="Latest runs"><ul className="dm-runs-mini" aria-label=${'Latest runs of ' + s.name}>${runs.slice(-3).reverse().map(function (r) { return h`<li key=${r.id}>${stamp(r.tick)} · ${r.status}${r.error ? ': ' + r.error : ', ' + fmtNum(r.read) + ' read, ' + fmtNum(r.created) + ' new, ' + fmtNum(r.rejected) + ' rejected'}</li>`; })}</ul>${spark ? h`<${MC.charts.Sparkline} values=${runs.map(function (r) { return r.read; })} width=${96} height=${22} ariaLabel=${'Rows read in the last ' + runs.length + ' runs'} />` : null}<//>` : null}
      ${p.open ? h`<${SourceDetail} world=${p.world} s=${s} onMsg=${p.onMsg} />` : null}
    </li>`;
  }

  function SourcesTab(p) {
    var React = R(), w = p.world, d = DM(), real = isReal();
    var os = React.useState(null), open = os[0], setOpen = os[1], ms = React.useState({ text: '', tone: '' }), msg = ms[0], setMsg = ms[1];
    var list = real ? (p.sources || EMPTY) : d.sources(w);
    var live = list.filter(function (s) { return s.status === 'Connected'; }).length;
    var cov = d.coverage(w);
    function sync(s) { var r = dispatch('data/run', { source: s.id, mode: 'incremental' }); setMsg(r.ok ? { text: 'Synced ' + s.name + '. See the run history under it.', tone: '' } : { text: r.error, tone: 'bad' }); }
    function fix(s) {
      if (s.status === 'Broken') { go('settings', { section: 'connections' }); return; }
      if (s.status === 'Paused') { var r1 = dispatch('admin/schedule', { connector: s.conn, everyHours: s.everyHours, paused: false }); setMsg(r1.ok ? { text: s.name + ' resumed.', tone: '' } : { text: r1.error, tone: 'bad' }); return; }
      if (real) { MC.api.post('/api/connections/' + encodeURIComponent(s.id) + '/sync').then(function () { p.server.reload(); setMsg({ text: 'Sync started.', tone: '' }); }, function (e) { setMsg({ text: e.message, tone: 'bad' }); }); return; }
      sync(s);
    }
    return h`<div className="dm-sources">
      <p className="dm-lead" id="dm-sources-sentence">${list.length ? plural(live, 'source') + ' healthy of ' + list.length + '.' : 'No source is connected yet. Connect your store and the team starts from there.'}</p>
      <${Msg} text=${msg.text} tone=${msg.tone} />
      ${p.server && p.server.error ? h`<${Msg} text=${p.server.error} tone="bad" />` : null}
      ${!list.length && !real ? h`<p className="dm-note">Nothing connected.</p>` : null}
      <ul className="dm-src-list" aria-label="Sources">
        ${list.map(function (s) { return h`<${SourceRow} key=${s.id} s=${s} world=${w} open=${open === s.id} onOpen=${function () { setOpen(open === s.id ? null : s.id); }} onFix=${function () { fix(s); }} onMsg=${setMsg} />`; })}
      </ul>
      ${cov.length ? h`<div className="dm-agent" id="dm-coverage"><p><strong>${plural(cov.length, 'field arrives', 'fields arrive')}</strong> from ${cov[0].sourceName} and ${cov.length === 1 ? 'is' : 'are'} not in the model: ${cov.map(function (c) { return c.field; }).join(', ')}. The Data Architect has drafted a mapping for you to approve in Approvals.</p><div className="dm-actions"><a className="k-btn k-btn--secondary k-btn--sm" href="#approvals">Review the mapping</a></div></div>` : null}
      <${Details} summary="Connect a source or change credentials"><${Legacy} part="Connections" /><//>
      <${Details} summary="Bring in a file (CSV)"><${FileSource} world=${w} /><//>
      <${Details} summary="Customer search, events and attributes"><${Legacy} part="Data" /><//>
      <${Block} id="dm-next-h" title="Coming next" lead="These are not available yet. Nothing here pretends to be connected.">
        <ul className="dm-plain" id="dm-coming">${d.COMING_SOURCES.map(function (c) { return h`<li key=${c.id}><strong>${c.name}</strong> <span className="dm-note">${c.text}</span></li>`; })}</ul>
      <//>
    </div>`;
  }

  function SourceDetail(p) {
    var React = R(), w = p.world, d = DM(), s = p.s, stream0 = s.streams[0] || { name: 'default', target: 'people', modes: ['full'] };
    var saved = d.slice(w).maps[s.id];
    var fields0 = saved ? saved.fields : d.proposeMapping(w, stream0.target, s.fields);
    var st = React.useState(fields0.map(function (f) { return { from: f.from, to: f.to || '', transform: f.transform || 'none', confidence: f.confidence }; })), map = st[0], setMap = st[1];
    var ts = React.useState(null), test = ts[0], setTest = ts[1], ss = React.useState(String(s.everyHours || 24)), every = ss[0], setEvery = ss[1];
    var runs = s.sample ? d.runs(w, s.id) : EMPTY;
    var attrs = []; d.objects(w).forEach(function (o) { d.attributes(w, o.key).forEach(function (a) { attrs.push(a); }); });
    var sample = d.sampleRowsFor(s.id), ds = React.useState(null), disc = ds[0], setDisc = ds[1];
    function setRow(i, patch) { setMap(map.map(function (m, j) { return j === i ? Object.assign({}, m, patch) : m; })); }
    function save() {
      var r = dispatch('map/set', { source: s.id, stream: stream0.name, target: stream0.target, fields: map.map(function (m) { return { from: m.from, to: m.to || null, transform: m.transform, confidence: m.confidence }; }), conflict: 'newest' });
      p.onMsg(r.ok ? { text: 'Mapping saved for ' + s.name + '.', tone: '' } : { text: r.error, tone: 'bad' });
    }
    function runTest() {   // credentials ok, five sample rows per stream, a row estimate; nothing is written
      var rows = s.id === 'sample-store' ? [{ total_price: '58.00', email: ' Ada@Example.com ', sku: 'p-trail-boot' }, { total_price: '129.50', email: 'sam@example.com', sku: 'p-day-pack' }, { total_price: '', email: 'bad-email', sku: 'p-lantern' }] : d.sampleRowsFor(s.id);
      setTest({ ok: s.status !== 'Broken', rows: d.previewMapping(w, map.map(function (m) { return { from: m.from, to: m.to, transform: m.transform }; }), rows, 5), estimate: s.rows });
    }
    function schedule(paused) { var r = dispatch('admin/schedule', { connector: s.conn, everyHours: Number(every) || null, paused: !!paused }); p.onMsg(r.ok ? { text: paused ? 'Paused.' : 'Schedule saved.', tone: '' } : { text: r.error, tone: 'bad' }); }
    var hours = (MC.admin && MC.admin.SCHEDULE_HOURS) || [[1, 'Every hour'], [24, 'Every day']];
    var mcols = [
      { key: 'from', label: 'Source field', render: function (r) { return h`<span className="dm-mono">${r.from}</span>`; } },
      { key: 'to', label: 'Goes to', render: function (r) { return h`<${Sel} id=${'dm-map-to-' + r.i} label=${'Where ' + r.from + ' goes'} value=${r.to} placeholder="Leave out" allowEmpty=${true} options=${attrs.map(function (a) { return { value: a.ref, label: a.object + ' · ' + a.name, disabled: !a.usable && !a.core }; })} onChange=${function (x) { setRow(r.i, { to: x }); }} />`; } },
      { key: 'transform', label: 'Change it', render: function (r) { return h`<${Sel} id=${'dm-map-tf-' + r.i} label=${'Transform for ' + r.from} value=${r.transform} options=${d.TRANSFORMS.map(function (t) { return { value: t.id, label: t.label }; })} onChange=${function (x) { setRow(r.i, { transform: x }); }} />`; } },
      { key: 'conf', label: 'Sure?', render: function (r) { return r.confidence ? Math.round(r.confidence * 100) + '%' : ''; } }
    ];
    var rcols = [
      { key: 'tick', label: 'Started', render: function (r) { return stamp(r.tick); } }, { key: 'trigger', label: 'By' },
      { key: 'read', label: 'Read', align: 'right', render: function (r) { return fmtNum(r.read); } }, { key: 'created', label: 'New', align: 'right', render: function (r) { return fmtNum(r.created); } },
      { key: 'updated', label: 'Updated', align: 'right', render: function (r) { return fmtNum(r.updated); } }, { key: 'rejected', label: 'Rejected', align: 'right', render: function (r) { return fmtNum(r.rejected); } },
      { key: 'status', label: 'Result', render: function (r) { return h`<span>${r.status}${r.error ? ': ' + r.error : ''}</span>`; } }
    ];
    return h`<div className="dm-src-detail">
      <${Block} id=${'dm-streams-' + s.id} title="What it can read">
        <ul className="dm-plain">${s.streams.map(function (x) { return h`<li key=${x.name}><strong>${x.name}</strong> into ${x.target} <span className="dm-note">· cursor ${x.cursor || 'none'} · key ${x.primaryKey || 'none'} · ${(x.modes || []).join(' and ')} · ${x.limit || ''}</span></li>`; })}</ul>
      <//>
      ${s.conn === 'http' ? h`<${Block} id=${'dm-disc-' + s.id} title="Find its fields" lead="The backend reads a few rows from the address, works out each field's type and suggests the key and the cursor. Nothing is written.">
        <div className="dm-actions"><${Btn} size="sm" kind="primary" id=${'dm-disc-btn-' + s.id} onClick=${function () { setDisc(d.discover(w, s.id)); }}>Find its fields<//></div>
        ${disc ? h`<div className="dm-test" role="status" id=${'dm-disc-out-' + s.id}><p>${disc.text}</p>
          <${Table} id=${'dm-disc-tbl-' + s.id} label="Fields found" columns=${[{ key: 'key', label: 'Field', render: function (r) { return h`<span className="dm-mono">${r.key}${r.key === disc.primaryKey ? ' (key)' : ''}${r.key === disc.cursor ? ' (cursor)' : ''}</span>`; } }, { key: 'type', label: 'Looks like' }, { key: 'fill', label: 'Filled', align: 'right', render: function (r) { return pct(r.fill); } }, { key: 'label', label: 'Suggested label', render: function (r) { return r.label + ' (you review it)'; } }]} rows=${disc.fields.map(function (f) { return Object.assign({ id: f.key }, f); })} rowKey="id" pageSize=${8} /></div>` : null}
      <//>` : null}
      <${Block} id=${'dm-map-' + s.id} title="Field mapping" lead=${s.fields.length ? 'Pick where each field goes. “Change it” cleans the value on the way in.' : 'No fields have arrived yet, so there is nothing to map.'}>
        ${s.fields.length ? h`<${Table} id=${'dm-maptable-' + s.id} label="Field mapping" columns=${mcols} rows=${map.map(function (m, i) { return Object.assign({ i: i, id: 'm' + i }, m); })} rowKey="id" pageSize=${12} empty="No fields." />` : null}
        <div className="dm-actions"><${Btn} kind="primary" size="sm" id=${'dm-map-save-' + s.id} onClick=${save} disabled=${!s.fields.length}>Save mapping<//><${Btn} size="sm" kind="ghost" id=${'dm-map-test-' + s.id} onClick=${runTest} disabled=${!s.fields.length}>Test with sample rows<//></div>
        ${test ? h`<div className="dm-test" role="status"><p><strong>${test.ok ? 'Credentials work.' : 'Credentials failed, so this is a preview only.'}</strong> About ${fmtNum(test.estimate)} rows would be read. Nothing was written. Three sample rows, before and after:</p>
          <${Table} id=${'dm-test-' + s.id} label="Sample rows before and after" columns=${[{ key: 'b', label: 'Before', render: function (r) { return h`<span className="dm-mono">${JSON.stringify(r.before)}</span>`; } }, { key: 'a', label: 'After', render: function (r) { return h`<span className="dm-mono">${JSON.stringify(r.after)}</span>`; } }]} rows=${test.rows.map(function (r, i) { return Object.assign({ id: 't' + i, b: r.before, a: r.after }, r); })} rowKey="id" pageSize=${5} /></div>` : null}
      <//>
      <${Block} id=${'dm-sched-' + s.id} title="Schedule">
        <div className="dm-inline"><${Sel} id=${'dm-every-' + s.id} label="How often" value=${every} options=${hours.map(function (x) { return { value: String(x[0]), label: x[1] }; })} onChange=${setEvery} />
          <${Btn} size="sm" onClick=${function () { schedule(false); }}>Save schedule<//>
          <${Btn} size="sm" kind="ghost" onClick=${function () { schedule(!s.paused); }}>${s.paused ? 'Resume' : 'Pause'}<//></div>
        <p className="dm-note">One run at a time per source. A first load reads history in pages and then switches to changes only.</p>
      <//>
      ${s.sample ? h`<${Block} id=${'dm-runs-' + s.id} title="Run history"><${Table} id=${'dm-runtable-' + s.id} label="Run history" columns=${rcols} rows=${runs} rowKey="id" pageSize=${6} empty="No runs yet." /><//>` : null}
    </div>`;
  }

  // S4: a file source with a mapping step: detect columns and types, propose the mapping, list rejects with row numbers, then import.
  function FileSource(p) {
    var React = R(), d = DM(), st = React.useState(null), res = st[0], setRes = st[1], es = React.useState(''), err = es[0], setErr = es[1], an = React.useState({}), answers = an[0], setAnswers = an[1];
    // Lane R: answering the Architect's question changes where the column goes, live
    function answer(col, to) { setAnswers(Object.assign({}, answers, (function () { var o = {}; o[col] = true; return o; })())); setRes(Object.assign({}, res, { map: res.map.map(function (m) { return m.from === col ? Object.assign({}, m, { to: to === col ? 'new:' + col : to, confidence: to ? 1 : 0, note: to ? 'You confirmed this.' : 'You left it out.' }) : m; }) })); }
    function pick(ev) {
      var f = ev.target.files && ev.target.files[0]; setErr(''); setRes(null); setAnswers({});
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        var rows = csvRows(rd.result); if (!rows.length) { setErr('That file has no rows.'); return; }
        var inf = d.infer(rows), map = d.proposeMapping(p.world, 'people', inf.fields.map(function (x) { return x.column; }));
        var rules = { email: { type: 'text' }, id: { type: 'text' } }, ruleFields = {};
        map.forEach(function (m) { if (m.to) { var a = d.attribute(p.world, m.to); ruleFields[m.from] = { type: a && a.type !== 'enum' && a.type !== 'reference' ? a.type : 'text', required: a && a.required }; } });
        var v = d.validate(rows.map(function (r) { var o = {}; Object.keys(r).forEach(function (k) { o[k] = (ruleFields[k] && map.filter(function (m) { return m.from === k; })[0].transform !== 'none') ? d.transform(map.filter(function (m) { return m.from === k; })[0].transform, r[k]) : r[k]; }); return o; }), ruleFields);
        // a row with an email column that is not an email is a reject
        var emailCol = map.filter(function (m) { return m.to === 'people.email'; })[0];
        var rejects = v.rejects.slice();
        if (emailCol) rows.forEach(function (r, i) { var val = String(r[emailCol.from] || '').trim(); if (val && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val) && !rejects.some(function (x) { return x.index === i + 1; })) rejects.push({ index: i + 1, row: r, reasons: [emailCol.from + ' is not a valid email'] }); });
        setRes({ name: f.name, inf: inf, map: map, total: rows.length, rejects: rejects.sort(function (a, b) { return a.index - b.index; }), rows: rows });
      };
      rd.readAsText(f);
    }
    function download() {
      if (!res) return; var lines = ['row,reason'].concat(res.rejects.map(function (r) { return r.index + ',"' + r.reasons.join('; ').replace(/"/g, '""') + '"'; }));
      try { var a = document.createElement('a'), url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })); a.href = url; a.download = 'rejects.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 1000); } catch (e) { /* no download here */ }
    }
    var cols = [
      { key: 'column', label: 'Column', render: function (r) { return h`<span className="dm-mono">${r.column}</span>`; } },
      { key: 'type', label: 'Looks like', render: function (r) { return r.type + (r.mixed ? ' (mixed: you decide)' : ''); } },
      { key: 'fill', label: 'Filled', align: 'right', render: function (r) { return pct(r.fill); } },
      { key: 'to', label: 'Goes to', render: function (r) { var m = res.map.filter(function (x) { return x.from === r.column; })[0]; return m && m.to ? (/^new:/.test(m.to) ? 'A new field' : m.to) : 'Left out'; } },
      { key: 'suggestLabel', label: 'Suggested label', render: function (r) { return r.suggestLabel + ' (you review it)'; } }
    ];
    return h`<div className="dm-file" id="dm-file">
      <p className="dm-note">Pick a CSV. It stays in your browser until you import. You see the columns, the types, where each would go and the rows that would be rejected first.</p>
      <input type="file" accept=".csv,text/csv" id="dm-file-input" onChange=${pick} aria-label="Choose a CSV file" />
      <${Msg} text=${err} tone="bad" />
      ${res ? h`<div>
        ${ui('MappingAgent') ? h`<${ui('MappingAgent')} res=${res} answers=${answers} onAnswer=${answer} />` : null}
        <p className="dm-lead" id="dm-file-sum">${plural(res.total, 'row')} read; ${plural(res.total - res.rejects.length, 'row')} would import and ${plural(res.rejects.length, 'row')} would be rejected.</p>
        <${Table} id="dm-file-cols" label="Columns found" columns=${cols} rows=${res.inf.fields.map(function (f) { return Object.assign({ id: f.key }, f); })} rowKey="id" pageSize=${10} />
        ${res.rejects.length ? h`<${Details} summary=${'Rejected rows (' + res.rejects.length + ')'}><ul className="dm-plain">${res.rejects.slice(0, 20).map(function (r) { return h`<li key=${r.index}>Row ${r.index}: ${r.reasons.join('; ')}</li>`; })}</ul><${Btn} size="sm" onClick=${download}>Download the list<//><//>` : null}
        <div className="dm-actions">${ui('AskButton') ? h`<${ui('AskButton')} label="Ask the Architect to model this" roleId="architect" text=${'connect this file ' + res.name} />` : null}
          <p className="dm-note">To import people from this file, use “Customer search, events and attributes” below: it keeps the consent step.</p></div>
      </div>` : null}
    </div>`;
  }

  /* =====================================================================================
     Identity
     ===================================================================================== */
  function IdentityTab(p) {
    var React = R(), w = p.world, d = DM(), sum = d.identitySummary(w), AD = MC.admin;
    var ms = React.useState({ text: '', tone: '' }), msg = ms[0], setMsg = ms[1];
    var rs = React.useState(sum.rules), rules = rs[0], setRules = rs[1], ps = React.useState(sum.policy), policy = ps[0], setPolicy = ps[1];
    var ta = React.useState({ a: { email: 'sam@example.com', phone: '555 010 2000', first_name: 'Sam', updated: 1, consent: { email: 'subscribed' } }, b: { email: 'Sam@Example.com', phone: '(555) 010-2000', first_name: 'Samuel', updated: 2, consent: { email: 'unsubscribed' } } }), tp = ta[0], setTp = ta[1];
    function save() { var r = dispatch('identity/rule', { rules: rules, policy: policy }); setMsg(r.ok ? { text: 'Identity rules saved.', tone: '' } : { text: r.error, tone: 'bad' }); }
    function move(i, dir) { var j = i + dir; if (j < 0 || j >= rules.length) return; var c = rules.slice(); var t = c[i]; c[i] = c[j]; c[j] = t; setRules(c); }
    var match = d.match(rules, tp.a, tp.b), merged = match.match ? d.mergeRecords(policy, tp.a, tp.b) : null;
    var fields = ['first_name', 'email', 'phone'];
    function setRec(which, k, v) { var n = Object.assign({}, tp); n[which] = Object.assign({}, tp[which]); if (k === 'consent') n[which].consent = { email: v }; else n[which][k] = v; setTp(n); }
    var lead = sum.available ? (sum.candidates.length ? plural(sum.candidates.length, 'possible duplicate') + ' to review. People are matched by ' + rules.filter(function (r) { return r.unique; }).map(function (r) { return ({ external_id: 'store customer ID', email: 'email', phone: 'phone' })[r.id]; }).join(' and ') + '.' : 'No possible duplicates right now. People are matched by ' + rules.filter(function (r) { return r.unique; }).map(function (r) { return ({ external_id: 'store customer ID', email: 'email', phone: 'phone' })[r.id]; }).join(' and ') + '.')
      : 'We match people by ' + rules.filter(function (r) { return r.unique; }).map(function (r) { return ({ external_id: 'store customer ID', email: 'email', phone: 'phone' })[r.id]; }).join(' and ') + ', in that order. The sample has no email addresses, so there is nothing to match yet: try two records below.';
    return h`<div className="dm-identity">
      <p className="dm-lead" id="dm-identity-sentence">${lead}</p>
      <${Msg} text=${msg.text} tone=${msg.tone} />
      ${sum.candidates.length ? h`<${Block} id="dm-queue-h" title="Possible duplicates">
        <ul className="dm-plain">${sum.candidates.slice(0, 10).map(function (c) { return h`<li key=${c.keep + c.merge}>Two records with the same address (${c.keep}, ${c.merge}). <${Btn} size="sm" onClick=${function () { var r = dispatch('admin/merge', { keep: c.keep, merge: [c.merge] }); if (r.ok) dispatch('identity/decide', { keep: c.keep, merge: c.merge, decision: 'merge' }); setMsg(r.ok ? { text: 'Merged. You can split them again from the customer page.', tone: '' } : { text: r.error, tone: 'bad' }); }}>Merge<//> <${Btn} size="sm" kind="ghost" onClick=${function () { var r = dispatch('identity/decide', { keep: c.keep, merge: c.merge, decision: 'keep' }); setMsg(r.ok ? { text: 'Kept separate.', tone: '' } : { text: r.error, tone: 'bad' }); }}>Keep separate<//></li>`; })}</ul>
      <//>` : null}
      <${Block} id="dm-rules-h" title="Match rules" lead="Identifiers are tried in this order. Only unique identifiers link people; a shared phone number or an address like info@ never does.">
        <ol className="dm-rules" id="dm-rules">${rules.map(function (r, i) {
          var info = d.IDENTIFIERS.filter(function (x) { return x.id === r.id; })[0];
          return h`<li key=${r.id}><span className="dm-rule-name">${info.label}</span>
            <${ui('Checkbox')} id=${'dm-rule-u-' + r.id} label="Must be unique" checked=${r.unique} onChange=${function (x) { setRules(rules.map(function (q) { return q.id === r.id ? { id: q.id, unique: x } : q; })); }} />
            <${Btn} size="sm" kind="ghost" aria-label=${'Move ' + info.label + ' up'} disabled=${i === 0} onClick=${function () { move(i, -1); }}>Up<//><${Btn} size="sm" kind="ghost" aria-label=${'Move ' + info.label + ' down'} disabled=${i === rules.length - 1} onClick=${function () { move(i, 1); }}>Down<//></li>`;
        })}</ol>
      <//>
      <${Block} id="dm-policy-h" title="When two records disagree" lead="Which value wins when two records are merged. Consent is always kept conservatively: if either person opted out, the merged person is opted out.">
        <div className="dm-inline"><${Fld} id="dm-pol-default" label="By default"><${Sel} id="dm-pol-default" label="Default merge policy" value=${policy.default || 'newest'} options=${[{ value: 'newest', label: 'Newest value wins' }, { value: 'priority', label: 'Source priority' }, { value: 'first', label: 'Keep the first value' }]} onChange=${function (x) { setPolicy(Object.assign({}, policy, { default: x })); }} /><//>
          <${Btn} kind="primary" size="sm" id="dm-identity-save" onClick=${save}>Save identity rules<//></div>
      <//>
      <${Details} summary="Try two records">
        <p className="dm-note">See whether two records would be treated as one person under the rules above, and what the merged record would hold. Nothing is saved.</p>
        <div className="dm-two">${['a', 'b'].map(function (wch) {
          return h`<div key=${wch} className="dm-rec"><p className="dm-h4">Record ${wch.toUpperCase()}</p>
            ${fields.map(function (f) { return h`<${Fld} key=${f} id=${'dm-rec-' + wch + f} label=${f.replace('_', ' ')}><${Inp} id=${'dm-rec-' + wch + f} label=${'Record ' + wch + ' ' + f} value=${tp[wch][f]} onChange=${function (v) { setRec(wch, f, v); }} /><//>`; })}
            <${Fld} id=${'dm-rec-' + wch + 'c'} label="Email consent"><${Sel} id=${'dm-rec-' + wch + 'c'} label=${'Record ' + wch + ' email consent'} value=${(tp[wch].consent || {}).email || ''} options=${[{ value: 'subscribed', label: 'Subscribed' }, { value: 'unsubscribed', label: 'Unsubscribed' }]} onChange=${function (v) { setRec(wch, 'consent', v); }} /><//></div>`;
        })}</div>
        <p className=${cx('dm-verdict', match.match && 'is-match')} id="dm-match-verdict" role="status"><strong>${match.match ? 'Same person.' : 'Separate people.'}</strong> ${match.why}</p>
        ${merged ? h`<ul className="dm-plain" id="dm-merge-result"><li>Merged first name: <strong>${merged.record.first_name}</strong>${merged.losers.length ? h` (lost: ${merged.losers.map(function (l) { return l.field + ' “' + l.lost + '” by ' + l.policy; }).join(', ')})` : null}</li><li>Merged email consent: <strong>${(merged.record.consent || {}).email || 'none'}</strong></li></ul>` : null}
      <//>
      <${Block} id="dm-merges-h" title="Merge history" lead="Every merge can be undone from the customer's page.">
        ${sum.merges.length ? h`<ul className="dm-plain">${sum.merges.slice(-8).reverse().map(function (l) { return h`<li key=${l.id}>${l.undone ? 'Split' : 'Merged'} ${l.merged} into ${l.keep} · ${stamp(l.tick)}${l.undone ? '' : h` <${Btn} size="sm" kind="ghost" onClick=${function () { var r = dispatch('admin/split', { link: l.id }); setMsg(r.ok ? { text: 'Split apart again.', tone: '' } : { text: r.error, tone: 'bad' }); }}>Undo<//>`}</li>`; })}</ul>` : h`<p className="dm-note">No merges yet.</p>`}
      <//>
    </div>`;
  }

  /* =====================================================================================
     Quality
     ===================================================================================== */
  function QualityTab(p) {
    var React = R(), w = p.world, d = DM(), s = d.slice(w);
    var ms = React.useState({ text: '', tone: '' }), msg = ms[0], setMsg = ms[1];
    var src = d.sources(w), vol = d.volume(w), rj = d.rejects(w), rq = d.rejectQueue(w);
    var open = rq.open, health = rq.health;
    var errs = rj.errors.filter(function (x) { return x.state === 'open'; });
    function srcName(id) { var x = src.filter(function (y) { return y.id === id; })[0]; return x ? x.name : id; }
    var fixed = React.useState({}), edit = fixed[0], setEdit = fixed[1];
    var LC = MC.charts && MC.charts.LineChart;
    var chart = null;
    if (vol.series.length >= 8 && LC) {
      var days = vol.days || vol.series.map(function (_, i) { return i; }), n = vol.series.length;
      var band = days.map(function (x, i) { return { x: x, lo: vol.orders.lo, hi: vol.orders.hi }; });
      chart = h`<${LC} series=${[{ id: 'orders', label: 'Orders a day', points: vol.series.map(function (y, i) { return { x: days[i], y: y }; }) }]} band=${{ points: band }} bandLabel="Usual range" height=${160} xFormat=${function (x) { return MC.fmt && MC.fmt.dayShort ? MC.fmt.dayShort(x) : String(x); }} yFormat="int" ariaLabel="Orders a day against the usual range" />`;
    }
    function setEnf(srcId, v) { var r = dispatch('contract/set', { source: srcId, enforcement: v, rules: (s.contracts[srcId] || {}).rules || {} }); setMsg(r.ok ? { text: 'Contract updated.', tone: '' } : { text: r.error, tone: 'bad' }); }
    function gen(sr) {
      var rows = d.sampleRowsFor(sr.id);
      var c = d.contractFrom(rows), r = dispatch('contract/set', { source: sr.id, enforcement: (s.contracts[sr.id] || {}).enforcement || 'quarantine', rules: c.rules });
      setMsg(r.ok ? { text: 'Contract generated from ' + plural(c.rows, 'observed row') + '.' + (c.needsDecision.length ? ' These columns mix types and need your decision: ' + c.needsDecision.join(', ') + '.' : ''), tone: c.needsDecision.length ? 'bad' : '' } : { text: r.error, tone: 'bad' });
    }
    var vr = vol.orders && vol.orders.enough ? vol.orders.verdict : 'Not enough data yet to judge volume: I need about 8 days of orders.';
    var lead = open.length ? plural(open.length, 'row') + ' held back by a contract, waiting for you. ' + vr : 'Nothing is waiting in the reject queue. ' + vr;
    var viol = {}; open.concat(rj.quarantined.filter(function (x) { return x.state !== 'open'; })).forEach(function (q) { (q.reasons || []).forEach(function (r) { var k = String(r).replace(/ in row.*$/, ''); viol[k] = (viol[k] || 0) + 1; }); });
    return h`<div className="dm-quality">
      <p className="dm-lead" id="dm-quality-sentence">${lead}</p>
      <${Msg} text=${msg.text} tone=${msg.tone} />
      <${Block} id="dm-fresh-h" title="Freshness and volume" lead="Each source against the schedule it should keep, and orders against the usual range for the day of the week.">
        <ul className="dm-plain" id="dm-fresh">${src.map(function (x) { return h`<li key=${x.id}><${Tone} word=${x.status} /> <strong>${x.name}</strong> ${x.reason}</li>`; })}</ul>
        ${chart ? h`<div className="dm-chart">${chart}</div>` : null}
        <p className="dm-verdict" id="dm-volume-verdict">${vr}</p>
      <//>
      <${Block} id="dm-reject-h" title="Reject queue" lead="Rows a contract held back, with the rule each one broke. Fix a row and replay it, or drop it. Replaying creates exactly one record.">
        ${!open.length ? h`<p className="dm-note" id="dm-rejects-empty">No rows are being held back.</p>` : null}
        ${open.length ? h`<ul className="dm-rejects" id="dm-rejects">${open.slice(0, 10).map(function (q) {
          var e = edit[q.id] === undefined ? JSON.stringify(q.row) : edit[q.id];
          return h`<li key=${q.id} data-reject=${q.id}><p><strong>${srcName(q.source)}</strong> · ${q.object} · row ${q.index}</p><p className="dm-reject-why"><span className="dm-note">Broke the rule:</span> ${(q.reasons || []).join('; ')}</p>
            <${Fld} id=${'dm-rj-' + q.id} label="Corrected row (JSON)"><${Inp} id=${'dm-rj-' + q.id} label="Corrected row" value=${e} onChange=${function (v) { var n = Object.assign({}, edit); n[q.id] = v; setEdit(n); }} /><//>
            <div className="dm-actions"><${Btn} size="sm" kind="primary" onClick=${function () { var row; try { row = JSON.parse(e); } catch (x) { setMsg({ text: 'That is not valid JSON.', tone: 'bad' }); return; } var r = dispatch('quality/replay', { id: q.id, row: row }); var now = r.ok && d.slice(MC.store.getState()).quarantine.byId[q.id]; setMsg(r.ok ? (now && now.state === 'replayed' ? { text: 'Replayed: it is now one record.', tone: '' } : { text: 'Still broken: ' + ((now && now.reasons) || []).join('; '), tone: 'bad' }) : { text: r.error, tone: 'bad' }); }}>Fix and replay<//>
              <${Btn} size="sm" kind="ghost" onClick=${function () { var r = dispatch('quality/drop', { id: q.id }); setMsg(r.ok ? { text: 'Dropped.', tone: '' } : { text: r.error, tone: 'bad' }); }}>Drop<//></div></li>`;
        })}</ul>` : null}
      <//>
      <${Block} id="dm-health-h" title="Sync problems" lead="Sources that are late or broken. These are not rejected rows: fix the source and they clear.">
        ${!health.length && !errs.length ? h`<p className="dm-note" id="dm-health-empty">Every source is syncing on time.</p>` : null}
        ${health.length ? h`<ul className="dm-plain" id="dm-health">${health.map(function (x) { return h`<li key=${x.id}><${Tone} word=${x.status} /> <strong>${x.name}</strong> ${x.reason}</li>`; })}</ul>` : null}
        ${errs.length ? h`<ul className="dm-plain">${errs.slice(0, 6).map(function (x) { return h`<li key=${x.id}><strong>${x.source}</strong>: ${x.message} <${Btn} size="sm" kind="ghost" onClick=${function () { var r = dispatch('admin/errorRetry', { id: x.id }); setMsg(r.ok ? { text: 'Retried. A retry can add rows twice if the first attempt partly worked.', tone: '' } : { text: r.error, tone: 'bad' }); }}>Retry<//></li>`; })}</ul>` : null}
      <//>
      <${Block} id="dm-contract-h" title="Contracts" lead="What each source must look like. The dial decides what happens to rows that break the rules.">
        <ul className="dm-contracts">${src.map(function (x) {
          var c = d.contractFor(w, x.id), cv = d.contractView(w, x.id);
          return h`<li key=${x.id} data-contract=${x.id}><span className="dm-src-name">${x.name}</span>
            <span className="dm-note" id=${'dm-contract-n-' + x.id}>${cv.state === 'enforced' ? plural(cv.ruleCount, 'rule') + ', enforced' : cv.state === 'proposed' ? plural(cv.ruleCount, 'rule') + ' proposed from ' + plural(cv.rows, 'observed row') + ', not enforced yet' : 'No rows to learn from yet'}</span>
            <${Sel} id=${'dm-enf-' + x.id} label=${'Enforcement for ' + x.name} value=${c.enforcement} options=${d.ENFORCEMENT.map(function (e) { return { value: e.id, label: e.label }; })} onChange=${function (v) { setEnf(x.id, v); }} />
            ${cv.state === 'proposed' ? h`<${Btn} size="sm" kind="primary" onClick=${function () { gen(x); }}>Accept these rules<//>` : null}
            ${cv.state === 'proposed' ? h`<${Details} summary="What the rules say"><ul className="dm-plain">${Object.keys(cv.rules).map(function (k) { var r = cv.rules[k]; return h`<li key=${k}><span className="dm-mono">${k}</span>: ${r.type}${r.required ? ', always present' : ''}${r.unique ? ', unique' : ''}${r.values ? ', one of ' + r.values.join(', ') : ''}${r.humanCheck ? '. Mixed types: you decide.' : ''}</li>`; })}</ul><//>` : null}</li>`;
        })}</ul>
        <p className="dm-note">${d.ENFORCEMENT.map(function (e) { return e.label + ': ' + e.text; }).join(' ')}</p>
        ${Object.keys(viol).length ? h`<${Details} summary="Rule violations"><ul className="dm-plain">${Object.keys(viol).sort().map(function (k) { return h`<li key=${k}>${k}: ${plural(viol[k], 'time')}</li>`; })}</ul><//>` : null}
      <//>
    </div>`;
  }

  /* =====================================================================================
     Destinations
     ===================================================================================== */
  function DestinationsTab(p) {
    var React = R(), w = p.world, d = DM(), s = d.slice(w), dd = s.destinations;
    var ms = React.useState({ text: '', tone: '' }), msg = ms[0], setMsg = ms[1], as = React.useState(false), adding = as[0], setAdding = as[1], pv = React.useState({}), previews = pv[0], setPv = pv[1];
    var list = dd.order.map(function (id) { return dd.byId[id]; });
    function preview(x) { var r = d.destinationPreview(w, x), t = d.destinationTestRow(w, x), n = Object.assign({}, previews); n[x.id] = { pv: r, test: t }; setPv(n); }
    function run(x) { var r = dispatch('destination/run', { id: x.id }); setMsg(r.ok ? { text: 'Ran ' + x.name + '. This is the sample: nothing left the browser.', tone: '' } : { text: r.error, tone: 'bad' }); var n = Object.assign({}, previews); delete n[x.id]; setPv(n); }
    var lead = list.length ? plural(list.length, 'destination') + ' set up. Each one has a purpose, and only people whose consent covers it are sent.' : 'Nothing leaves this workspace yet. A destination sends an audience somewhere you choose, for one stated purpose.';
    return h`<div className="dm-dest">
      <p className="dm-lead" id="dm-dest-sentence">${lead}</p>
      <${Msg} text=${msg.text} tone=${msg.tone} />
      <div className="dm-actions"><${Btn} kind=${list.length ? 'secondary' : 'primary'} id="dm-dest-add" onClick=${function () { setAdding(!adding); }}>Add a destination<//></div>
      ${adding ? h`<${AddDestination} world=${w} onDone=${function (m) { setAdding(false); setMsg(m); }} />` : null}
      <ul className="dm-dests" aria-label="Destinations">${list.map(function (x) {
        var last = dd.runs.filter(function (r) { return r.destination === x.id; })[0], pr = previews[x.id], kind = d.DESTINATION_KINDS.filter(function (k) { return k.id === x.kind; })[0], purpose = d.PURPOSES.filter(function (q) { return q.id === x.purpose; })[0];
        var seg = w.segments.byId[x.audience];
        return h`<li key=${x.id} className="dm-dest-item" data-destination=${x.id}>
          <div className="dm-src-top"><div><p className="dm-src-name">${x.name}</p><p className="dm-note">${kind ? kind.label : x.kind} · ${seg ? seg.name : 'audience gone'} · for ${purpose ? purpose.label.toLowerCase() : x.purpose}</p></div><span className="dm-note">${last ? 'Last run ' + stamp(last.tick) : 'Never run'}</span></div>
          ${last ? h`<p className="dm-note">Last run: ${plural(last.added, 'added')}, ${plural(last.removed, 'removed')}${last.excluded ? ', ' + plural(last.excluded, 'person', 'people') + ' left out for consent' : ''}. ${last.note}</p>` : null}
          <${DestLog} world=${w} dest=${x} onMsg=${setMsg} />
          <div className="dm-actions"><${Btn} size="sm" onClick=${function () { preview(x); }}>Preview<//><${Btn} size="sm" kind="primary" onClick=${function () { run(x); }}>Run now<//>
            <${Btn} size="sm" kind="ghost" onClick=${function () { var r = dispatch('destination/remove', { id: x.id }); setMsg(r.ok ? { text: 'Removed.', tone: '' } : { text: r.error, tone: 'bad' }); }}>Remove<//></div>
          ${pr && pr.pv.ok ? h`<div className="dm-test" role="status"><p><strong>${fmtNum(pr.pv.inAudience)}</strong> in the audience, <strong>${fmtNum(pr.pv.excludedTotal)}</strong> left out (${pr.pv.excluded['no consent']} without consent for ${purpose ? purpose.label.toLowerCase() : 'this purpose'}, ${pr.pv.excluded.unsubscribed} unsubscribed), <strong>${fmtNum(pr.pv.willSend)}</strong> would be sent: ${plural(pr.pv.added, 'added')} and ${plural(pr.pv.removed, 'removed')} since the last run.</p>
            ${pr.test && pr.test.ok ? h`<${Details} summary="One-row test: the request that would go out"><pre className="dm-pre">${JSON.stringify(pr.test.request, null, 2)}</pre><p className="dm-note">${pr.test.response}</p><//>` : null}</div>` : null}
        </li>`;
      })}</ul>
      <${Block} id="dm-dest-next" title="Kinds of destination" lead="CSV and webhook work now. The others are listed so you can see what is coming.">
        <ul className="dm-plain">${d.DESTINATION_KINDS.map(function (k) { return h`<li key=${k.id}><strong>${k.label}</strong> <span className="dm-note">${k.ready ? k.text : k.text}</span></li>`; })}</ul>
      <//>
    </div>`;
  }

  // D3: the run log with row-level rejects: the destination's own message, a corrected row, and a retry.
  function DestLog(p) {
    var React = R(), d = DM(), runs = d.slice(p.world).destinations.runs.filter(function (r) { return r.destination === p.dest.id; });
    var es = React.useState({}), edit = es[0], setEdit = es[1];
    if (!runs.length) return null;
    var nRej = runs.reduce(function (n, r) { return n + (r.rejects || EMPTY).filter(function (j) { return j.state === 'open'; }).length; }, 0);
    return h`<${Details} summary=${'Run log (' + runs.length + ' runs' + (nRej ? ', ' + plural(nRej, 'row') + ' rejected' : '') + ')'} id=${'dm-dlog-' + p.dest.id}>
      <ul className="dm-plain" id=${'dm-dlog-list-' + p.dest.id}>${runs.slice(0, 6).map(function (r) {
        return h`<li key=${r.id}>${stamp(r.tick)} · ${r.status} · ${plural(r.added, 'added')}, ${plural(r.removed, 'removed')}
          ${(r.rejects || EMPTY).map(function (j) {
            var e = edit[j.id] === undefined ? JSON.stringify(j.row) : edit[j.id];
            return h`<div key=${j.id} className="dm-reject-row" data-dreject=${j.id}><p><strong>${j.ref}</strong> ${j.state === 'sent' ? h`<span className="dm-note">· fixed and sent</span>` : h`<span className="dm-reject-why">· ${j.error}</span>`}</p>
              ${j.state === 'open' ? h`<${Fld} id=${'dm-dj-' + j.id} label="Corrected row (JSON)"><${Inp} id=${'dm-dj-' + j.id} label="Corrected row" value=${e} onChange=${function (v) { var n = Object.assign({}, edit); n[j.id] = v; setEdit(n); }} /><//>
                <div className="dm-actions"><${Btn} size="sm" kind="primary" onClick=${function () { var row; try { row = JSON.parse(e); } catch (x) { p.onMsg({ text: 'That is not valid JSON.', tone: 'bad' }); return; } var rr = dispatch('destination/retry-reject', { id: j.id, row: row }); p.onMsg(rr.ok ? { text: 'Retried (sample: nothing was sent). If the row now passes, it is marked sent.', tone: '' } : { text: rr.error, tone: 'bad' }); }}>Fix and retry<//></div>` : null}</div>`;
          })}</li>`;
      })}</ul>
    <//>`;
  }

  function AddDestination(p) {
    var React = R(), d = DM(), w = p.world, segs = w.segments.order.map(function (id) { return w.segments.byId[id]; }).filter(Boolean);
    var st = React.useState({ name: '', kind: 'csv', url: '', purpose: 'marketing_email', audience: segs[0] ? segs[0].id : '', fields: [] }), v = st[0], set = st[1], es = React.useState(''), err = es[0], setErr = es[1];
    var usable = []; d.attributes(w, 'people').forEach(function (a) { if (d.isUsable(w, a.ref, 'destination') && a.key !== 'id') usable.push(a); });
    function save() { var r = dispatch('destination/define', { name: v.name || 'Audience export', kind: v.kind, url: v.url, purpose: v.purpose, audience: v.audience, fields: v.fields }); if (!r.ok) setErr(r.error); else p.onDone({ text: 'Destination added. Preview it before the first run.', tone: '' }); }
    return h`<div className="dm-form" id="dm-dest-form">
      <${Fld} id="dm-d-name" label="Name"><${Inp} id="dm-d-name" label="Destination name" value=${v.name} onChange=${function (x) { set(Object.assign({}, v, { name: x })); }} placeholder="Gift guide readers" /><//>
      <${Fld} id="dm-d-kind" label="Kind"><${Sel} id="dm-d-kind" label="Kind" value=${v.kind} options=${d.DESTINATION_KINDS.map(function (k) { return { value: k.id, label: k.label + (k.ready ? '' : ' (coming next)'), disabled: !k.ready }; })} onChange=${function (x) { set(Object.assign({}, v, { kind: x })); }} /><//>
      ${v.kind === 'webhook' ? h`<${Fld} id="dm-d-url" label="Webhook address (https)"><${Inp} id="dm-d-url" label="Webhook address" value=${v.url} onChange=${function (x) { set(Object.assign({}, v, { url: x })); }} placeholder="https://example.com/hooks/audience" /><//>` : null}
      <${Fld} id="dm-d-purpose" label="Purpose" hint="Only people whose consent covers this are sent."><${Sel} id="dm-d-purpose" label="Purpose" value=${v.purpose} options=${d.PURPOSES.map(function (q) { return { value: q.id, label: q.label }; })} onChange=${function (x) { set(Object.assign({}, v, { purpose: x })); }} /><//>
      <${Fld} id="dm-d-aud" label="Audience"><${Sel} id="dm-d-aud" label="Audience" value=${v.audience} options=${segs.map(function (g) { return { value: g.id, label: g.name }; })} onChange=${function (x) { set(Object.assign({}, v, { audience: x })); }} /><//>
      <fieldset className="dm-fieldset"><legend className="k-label">Fields to send (only usable ones are listed)</legend>${usable.slice(0, 12).map(function (a) { return h`<${ui('Checkbox')} key=${a.ref} id=${'dm-df-' + a.key} label=${a.name} checked=${v.fields.indexOf(a.ref) >= 0} onChange=${function (on) { set(Object.assign({}, v, { fields: on ? v.fields.concat([a.ref]) : v.fields.filter(function (x) { return x !== a.ref; }) })); }} />`; })}</fieldset>
      <${Msg} text=${err} tone="bad" />
      <div className="dm-actions"><${Btn} kind="primary" size="sm" id="dm-d-save" onClick=${save}>Add destination<//></div>
    </div>`;
  }

  // M-11 / G4: retention per kind of record with a dry run before anything is deleted.
  function RetentionBlock(p) {
    var React = R(), w = p.world, d = DM(), cur = (w.admin && w.admin.retention) || {};
    var st = React.useState({}), draft = st[0], setDraft = st[1], ms = React.useState({ text: '', tone: '' }), msg = ms[0], setMsg = ms[1];
    var pol = Object.assign({}, cur); Object.keys(draft).forEach(function (k) { if (draft[k] === '') delete pol[k]; else pol[k] = Number(draft[k]); });
    var rows = d.retention(w, pol), set = Object.keys(cur).length;
    function save() { var o = {}; rows.forEach(function (r) { if (r.days !== null && r.days >= 7) o[r.key] = r.days; }); var r = dispatch('admin/retention', { policy: o }); setMsg(r.ok ? { text: 'Saved. Older records are removed on a schedule; consent records are always kept.', tone: '' } : { text: r.error, tone: 'bad' }); if (r.ok) setDraft({}); }
    var cols = [
      { key: 'label', label: 'Kind of record', render: function (r) { return h`<span><strong>${r.label}</strong> <span className="dm-note">${r.text}</span></span>`; } },
      { key: 'held', label: 'Held now', align: 'right', render: function (r) { return r.counted ? fmtNum(r.held) : 'Counted by the server'; } },
      { key: 'days', label: 'Keep for (days)', render: function (r) { return h`<${Inp} id=${'dm-ret-' + r.key} label=${'Days to keep ' + r.label} value=${draft[r.key] !== undefined ? draft[r.key] : (r.current === null ? '' : String(r.current))} placeholder=${'Forever (suggest ' + r.suggest + ')'} onChange=${function (v) { var n = Object.assign({}, draft); n[r.key] = v.replace(/[^0-9]/g, ''); setDraft(n); }} />`; } },
      { key: 'would', label: 'Dry run: would be deleted', align: 'right', render: function (r) { return r.days === null ? 'Kept forever' + (r.wouldRemoveAtSuggest === null ? '' : '; at ' + r.suggest + ' days: ' + fmtNum(r.wouldRemoveAtSuggest)) : r.wouldRemove === null ? 'Counted by the server' : fmtNum(r.wouldRemove) + (r.estimate ? ' (estimate)' : ''); } }
    ];
    return h`<${Block} id="dm-ret-h" title="Retention" lead=${set ? 'Kept for the time you set. Consent records are never deleted by retention.' : 'No retention limit is set, so records are kept until you delete them. The table shows what each limit would delete before you save it.'}>
      <${Msg} text=${msg.text} tone=${msg.tone} />
      <${Table} id="dm-retention" label="Retention by kind of record" columns=${cols} rows=${rows.map(function (r) { return Object.assign({ id: r.key }, r); })} rowKey="id" pageSize=${10} />
      <div className="dm-actions"><${Btn} size="sm" kind="primary" id="dm-ret-save" onClick=${save}>Save retention<//></div>
      <p className="dm-note">Consent records and erasure requests live in Audiences, under Consent. A one-time reveal of a masked field is not available yet.${isReal() ? '' : ' In the sample the counts are worked out from the records it holds.'}</p>
    <//>`;
  }

  /* =====================================================================================
     Governance
     ===================================================================================== */
  function GovernanceTab(p) {
    var React = R(), w = p.world, d = DM(), g = d.governance(w), ms = React.useState({ text: '', tone: '' }), msg = ms[0], setMsg = ms[1], ed = React.useState({}), edit = ed[0], setEdit = ed[1];
    var need = g.unreviewed.length + g.noPurpose.length;
    var lead = g.unreviewed.length ? plural(g.unreviewed.length, 'field is', 'fields are') + ' Unreviewed and cannot be used until you label ' + (g.unreviewed.length === 1 ? 'it' : 'them') + '.' : g.noPurpose.length ? plural(g.noPurpose.length, 'Personal field has', 'Personal fields have') + ' no purpose, so nothing may use ' + (g.noPurpose.length === 1 ? 'it' : 'them') + '.' : 'Every field has a label and a purpose. Agents read only the fields marked not sensitive or personal.';
    function save(a) {
      var v = edit[a.ref] || {}, label = v.label || (a.label === 'unreviewed' ? 'public' : a.label), purposes = v.purposes || (a.purposes.length ? a.purposes : (label === 'personal' ? ['service'] : []));
      var r = dispatch('label/set', { ref: a.ref, label: label, purposes: purposes });
      setMsg(r.ok ? { text: a.name + ' is now ' + (d.LABELS.filter(function (l) { return l.id === label; })[0] || {}).label.toLowerCase() + '.', tone: '' } : { text: r.error, tone: 'bad' });
    }
    var queue = g.unreviewed.concat(g.noPurpose.filter(function (a) { return g.unreviewed.indexOf(a) < 0; }));
    var all = g.attributes;
    var cols = [
      { key: 'name', label: 'Field', render: function (r) { return r.object + ' · ' + r.name; } }, { key: 'label', label: 'Label', render: function (r) { return h`<${LabelPill} label=${r.label} />`; } },
      { key: 'purposes', label: 'May be used for', render: function (r) { return r.purposes.length ? r.purposes.map(function (x) { return (d.PURPOSES.filter(function (q) { return q.id === x; })[0] || {}).label; }).join(', ') : (r.label === 'personal' ? 'No purpose yet' : 'Anything'); } },
      { key: 'agent', label: 'Agents may read', render: function (r) { return d.isUsable(w, r.ref, 'agent') ? 'Yes' : 'No'; } }
    ];
    var rt = g.retention || {}, rk = Object.keys(rt);
    return h`<div className="dm-gov">
      <p className="dm-lead" id="dm-gov-sentence">${lead}</p>
      <${Msg} text=${msg.text} tone=${msg.tone} />
      ${queue.length ? h`<${Block} id="dm-review-h" title="Needs your review" lead="New fields start Unreviewed. Pick a label and the purposes the field may be used for. The Data Architect suggests; only you approve.">
        <ul className="dm-review" id="dm-review">${queue.slice(0, 8).map(function (a) {
          var v = edit[a.ref] || {}, label = v.label || (a.label === 'unreviewed' ? 'public' : a.label), purposes = v.purposes || (a.purposes.length ? a.purposes : (label === 'personal' ? ['service'] : []));
          return h`<li key=${a.ref}><p><strong>${a.object} · ${a.name}</strong> <span className="dm-note">${a.type}${a.description ? ' · ' + a.description : ''}</span></p>
            <div className="dm-inline"><${Sel} id=${'dm-lb-' + a.ref} label=${'Label for ' + a.name} value=${label} options=${d.LABELS.filter(function (l) { return l.id !== 'unreviewed'; }).map(function (l) { return { value: l.id, label: l.label }; })} onChange=${function (x) { var n = Object.assign({}, edit); n[a.ref] = Object.assign({}, v, { label: x }); setEdit(n); }} />
              <${Sel} id=${'dm-pu-' + a.ref} label=${'Purpose for ' + a.name} value=${purposes[0] || ''} placeholder="Purpose" allowEmpty=${true} options=${d.PURPOSES.map(function (q) { return { value: q.id, label: q.label }; })} onChange=${function (x) { var n = Object.assign({}, edit); n[a.ref] = Object.assign({}, v, { label: label, purposes: x ? [x] : [] }); setEdit(n); }} />
              <${Btn} size="sm" kind="primary" onClick=${function () { save(a); }}>Save<//></div></li>`;
        })}</ul>
      <//>` : null}
      <${Block} id="dm-labels-h" title="Every field" lead="What may use each field. Agents never get a field that is Unreviewed, Sensitive or Credentials.">
        <${Table} id="dm-labels" label="Field labels" columns=${cols} rows=${all} rowKey="ref" pageSize=${10} />
      <//>
      <${RetentionBlock} world=${w} />
    </div>`;
  }

  MC.views.data = DataView;
})();
