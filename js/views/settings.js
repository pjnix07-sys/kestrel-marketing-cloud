/* Marketing Cloud - Settings (#settings, #settings/<section>) and the real-workspace views (MC.real).
   One page, section links on the left (a select on phones), one section on the right. Sections register themselves:
     MC.settings.register({ id, label, order, Component })      Component receives { workspace: {id, kind: 'sample' | 'real', name}, api: MC.api }
   Built here: Workspace (switcher, details, setup interview), Appearance and detail, People and access, Measurement, Usage,
   Notifications, Agents and safety, Reset sample workspace. js/views/settings-data.js (Connections, Data, Compliance and sending)
   is loaded with this view and registers its own sections; a missing file never breaks the page.
   The sample workspace (Fernway) is the default and works with no backend; every section says "Sample" there. A real workspace
   talks to the backend through MC.api (js/core/api.js). Secrets typed here never enter the browser's storage. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var React = window.React;
  var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef, useMemo = React.useMemo, useCallback = React.useCallback;
  var DOT = '·', ELL = '…';

  function html() { return MC.html.apply(null, arguments); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function U(name) { return MC.ui && MC.ui[name] ? MC.ui[name] : null; }
  function api() { return MC.api; }
  function num(n) { return fin(n) ? (MC.fmt && MC.fmt.num ? MC.fmt.num(Math.round(n)) : String(Math.round(n))) : '–'; }
  function money(n, compact) { return fin(n) ? (MC.fmt && MC.fmt.money ? MC.fmt.money(n, compact ? { compact: true } : undefined) : '$' + Math.round(n)) : '–'; }
  function plural(n, a, b) { return (fin(n) ? num(n) : n) + ' ' + (n === 1 ? a : (b || a + 's')); }
  function report(e) { if (window.console && console.error) console.error(e); }
  function useUi(sel) { return MC.hooks.useUi(sel); }
  function selWorkspace(s) { return s.workspace || 'sample'; }
  function go(route, focus) { if (MC.nav && MC.nav.go) MC.nav.go(route, focus); }

  // Re-renders when the backend client changes (workspace list, "waking" state).
  function useApiTick() {
    var st = useState(0), set = st[1];
    useEffect(function () { return api().subscribe(function () { set(function (n) { return n + 1; }); }); }, []);
  }
  function currentWorkspace() { return api().activeWorkspace(); }

  function ago(iso) {
    var t = iso ? new Date(iso).getTime() : NaN;
    if (!fin(t)) return '';
    var s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return plural(Math.floor(s / 60), 'minute') + ' ago';
    if (s < 86400) return plural(Math.floor(s / 3600), 'hour') + ' ago';
    if (s < 86400 * 45) return plural(Math.floor(s / 86400), 'day') + ' ago';
    return new Date(t).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
  }
  function dateTime(iso) {
    try { return new Date(iso).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return String(iso || ''); }
  }

  // Runs fn() (a promise of data) on mount and when deps change; { loading, data, error, reload }.
  function useLoad(fn, deps) {
    var st = useState({ loading: true, data: null, error: null }), s = st[0], set = st[1];
    var tick = useState(0), t = tick[0], setT = tick[1];
    useEffect(function () {
      var live = true;
      set(function (x) { return { loading: true, data: x.data, error: null }; });
      Promise.resolve().then(fn).then(function (d) { if (live) set({ loading: false, data: d, error: null }); },
        function (e) { if (live) set({ loading: false, data: null, error: e && e.message ? e.message : 'That didn’t load.', status: e && e.status }); });
      return function () { live = false; };
    }, (deps || []).concat([t]));
    return { loading: s.loading, data: s.data, error: s.error, status: s.status, reload: function () { setT(t + 1); } };
  }

  /* ---------------- small shared pieces ---------------- */
  function WakeNote() {
    useApiTick();
    if (!api().waking()) return null;
    return html`<p className="st-wake" role="status">Waking the backend${ELL} The first request after a quiet spell can take up to a minute.</p>`;
  }
  function Err(p) {
    if (!p.error) return null;
    return html`<p className="st-err" role="alert">${p.error}${p.onRetry ? html` <button type="button" className="st-link" onClick=${p.onRetry}>Try again</button>` : null}</p>`;
  }
  function Loading(p) { return html`<p className="st-quiet" role="status">${p.text || 'Loading'}${ELL}</p>`; }
  function SampleTag() { return html`<span className="st-tag" title="Fernway Outfitters is a made-up brand. Everything here is sample data.">Sample</span>`; }
  function Btn(p) {
    var B = U('Button');
    return B ? html`<${B} ...${p}>${p.children}<//>` : html`<button type="button" onClick=${p.onClick} disabled=${p.disabled}>${p.children}</button>`;
  }
  function Field(p) {
    var F = U('Field');
    return F ? html`<${F} ...${p}>${p.children}<//>` : html`<label>${p.label}${p.children}</label>`;
  }
  function Select(p) {
    var S = U('Select');
    return S ? html`<${S} ...${p} />` : null;
  }
  function TextInput(p) {
    var T = U('TextInput');
    return T ? html`<${T} ...${p} />` : html`<input id=${p.id} value=${p.value || ''} onChange=${function (e) { p.onChange(e.target.value); }} />`;
  }
  function Details(p) {
    var D = U('Details');
    return D ? html`<${D} ...${p}>${p.children}<//>` : html`<div>${p.children}</div>`;
  }
  function Section(p) {
    // The common frame: title, one plain sentence, optional primary action, then the content.
    return html`<div className="st-sec" id=${'st-sec-' + p.id}>
      <header className="st-sec-head">
        <h2 className="st-h2" id=${'st-h-' + p.id} tabIndex="-1">${p.title}${p.sample ? html` <${SampleTag} />` : null}</h2>
        ${p.lede ? html`<p className="st-lede">${p.lede}</p>` : null}
      </header>
      ${p.children}
    </div>`;
  }
  function Row(p) {
    return html`<div className="st-row"><dt>${p.label}</dt><dd>${p.children}</dd></div>`;
  }
  function download(name, text, type) {
    try {
      var blob = new Blob([text], { type: type || 'text/csv;charset=utf-8' });
      var url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = name; a.rel = 'noopener';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    } catch (e) { report(e); }
  }
  function csvCell(v) {
    var s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;   // spreadsheet formulas never run from an export
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCsv(header, rows) {
    return [header.map(csvCell).join(',')].concat(rows.map(function (r) { return r.map(csvCell).join(','); })).join('\r\n') + '\r\n';
  }
  function toast(text, tone) { try { MC.uiStore.addToast({ text: text, tone: tone || 'neutral' }); } catch (e) { /* no ui */ } }

  /* ======================= section registry ======================= */
  var S = MC.settings = MC.settings || {};
  var reg = S._reg = S._reg || {}, regSubs = S._subs = S._subs || [];
  S.register = function (def) {
    if (!def || typeof def.id !== 'string' || typeof def.Component !== 'function') return false;
    reg[def.id] = { id: def.id, label: String(def.label || def.id), order: fin(def.order) ? def.order : 100, Component: def.Component };
    regSubs.slice().forEach(function (fn) { try { fn(); } catch (e) { report(e); } });
    return true;
  };
  S.list = function () {
    return Object.keys(reg).map(function (k) { return reg[k]; }).sort(function (a, b) { return (a.order - b.order) || (a.label < b.label ? -1 : 1); });
  };
  S.subscribe = function (fn) { regSubs.push(fn); return function () { var i = regSubs.indexOf(fn); if (i >= 0) regSubs.splice(i, 1); }; };
  /* round 5: the Sending and domains tab is #settings/sending; #settings/compliance stays as an alias that opens (and is rewritten to) the same tab */
  S.ALIAS = { sending: 'compliance' };
  S.slug = function (id) { return id === 'compliance' ? 'sending' : id; };
  S.go = function (id) { go('settings', S.slug(id)); };
  /* P8-A: Settings is workspace administration only: Workspace, Appearance and detail, People and access, Sending and domains,
     Notifications, Developers, Audit log, Usage (then Reset). Other sections still exist but sit inside one of these (GROUPS),
     moved to the area that owns them (MOVED: a link opens that area), or are hidden once the Data area exists. */
  S.GROUPS = { workspace: ['measurement', 'retention', 'export'], people: ['roles', 'security'], compliance: ['deliverability'], usage: ['limits'] };
  S.MOVED = {   // old section id -> where it lives now ({ route, focus, label })
    agents: { route: 'agents', focus: { tab: 'guardrails' }, label: 'Agents, Guardrails' },
    autonomy: { route: 'agents', focus: { tab: 'guardrails' }, label: 'Agents, Guardrails' },
    consent: { route: 'audiences', focus: { tab: 'consent' }, label: 'Audiences, Consent and subscriptions' }
  };
  S.dataAreaReady = function () { return !!MC.datamodel; };   // P8D's model loads eagerly; until it does, Connections and Data stay here
  S.MOVED_TO_DATA = { connections: 'sources', data: 'sources' };
  S.visible = function () {
    var kids = {}; Object.keys(S.GROUPS).forEach(function (k) { S.GROUPS[k].forEach(function (c) { kids[c] = k; }); });
    return S.list().filter(function (x) {
      if (kids[x.id] || S.MOVED[x.id]) return false;
      if (S.MOVED_TO_DATA[x.id] && S.dataAreaReady()) return false;
      return true;
    });
  };
  S.loadData = function () { return loadDataSections(); };
  S.workspace = function () { return currentWorkspace(); };
  S.Section = Section; S.WakeNote = WakeNote;   // shared frame and note for sections in other files
  S.ORDER = { workspace: 10, appearance: 20, connections: 30, data: 40, people: 50, compliance: 60, measurement: 70, usage: 80, notifications: 90, agents: 100, reset: 110 };

  // The data sections' file is loaded with this view; a missing or failing file is ignored.
  var dataLoad = null;
  function loadDataSections() {
    if (dataLoad) return dataLoad;
    var q = '?v=' + encodeURIComponent(MC.BUILD || '0');
    dataLoad = new Promise(function (resolve) {
      try {
        var l = document.createElement('link');
        l.rel = 'stylesheet'; l.href = 'css/views/settings-data.css' + q; l.setAttribute('data-lazy', 'settings-data');
        document.head.appendChild(l);
        var sc = document.createElement('script');
        sc.src = 'js/views/settings-data.js' + q;
        sc.onload = function () { resolve(true); };
        sc.onerror = function () { sc.remove(); resolve(false); };
        document.body.appendChild(sc);
      } catch (e) { report(e); resolve(false); }
    });
    return dataLoad;
  }

  /* ======================= CSV import (shared: MC.importCsv) ======================= */
  // RFC 4180 reader: quoted fields, doubled quotes, CRLF or LF, a BOM. Returns { header: [...], rows: [[...]] }.
  function parseCsv(text) {
    text = String(text || '').replace(/^﻿/, '');
    var rows = [], row = [], f = '', i = 0, q = false, n = text.length;
    // sniff the delimiter on the first line
    var first = text.split(/\r?\n/)[0] || '', delim = ',';
    [';', '\t'].forEach(function (d) { if (first.split(d).length > first.split(delim).length) delim = d; });
    while (i < n) {
      var c = text.charAt(i);
      if (q) {
        if (c === '"') { if (text.charAt(i + 1) === '"') { f += '"'; i += 2; continue; } q = false; i++; continue; }
        f += c; i++; continue;
      }
      if (c === '"' && f === '') { q = true; i++; continue; }
      if (c === delim) { row.push(f); f = ''; i++; continue; }
      if (c === '\r') { i++; continue; }
      if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; i++; continue; }
      f += c; i++;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    rows = rows.filter(function (r) { return r.some(function (x) { return String(x).trim() !== ''; }); });
    var header = (rows.shift() || []).map(function (h) { return String(h).trim(); });
    return { header: header, rows: rows };
  }
  var ROLE_GUESS = [
    ['email', /^(e-?mail|email address|e-?mail address)$/i], ['phone', /^(phone|mobile|cell|telephone|phone number|mobile number)$/i],
    ['consent', /(consent|opt.?in|subscribed|accepts.?marketing|marketing.?ok|newsletter)/i]
  ];
  function guessRole(h) {
    for (var i = 0; i < ROLE_GUESS.length; i++) if (ROLE_GUESS[i][1].test(h)) return ROLE_GUESS[i][0];
    if (/email/i.test(h)) return 'email';
    if (/(phone|mobile)/i.test(h)) return 'phone';
    return 'attr';
  }
  function guessMapping(header) {
    var seen = {};
    return header.map(function (h) {
      var r = guessRole(h);
      if ((r === 'email' || r === 'phone' || r === 'consent') && seen[r]) r = 'attr';
      if (r !== 'attr') seen[r] = true;
      return r;
    });
  }
  var YES = /^(y|yes|true|1|t|subscribed|opted.?in|opt.?in|granted|on|x)$/i;
  function attrKey(h) { return String(h).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'field'; }
  // rows (arrays) + header + mapping -> {email, phone, consent: bool|null, ...attrs}
  function shapeRows(parsed, mapping) {
    var attrNames = parsed.header.map(attrKey);
    return parsed.rows.map(function (r) {
      var o = {}, consent = null;
      for (var c = 0; c < parsed.header.length; c++) {
        var v = r[c] == null ? '' : String(r[c]).trim(), m = mapping[c];
        if (m === 'email') o.email = v; else if (m === 'phone') o.phone = v;
        else if (m === 'consent') consent = YES.test(v);
        else if (m === 'attr' && v !== '') o[attrNames[c]] = v;
      }
      o.__consent = consent;
      return o;
    });
  }
  // Uploads shaped rows in chunks. opts: {workspace, consentDefault: 'subscribed' | null, onProgress(done, total)}.
  // Rows marked as consenting (or all rows when consentDefault is set) go in with email/SMS consent 'subscribed'; the rest without any.
  var EMAIL_OK = /^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/;
  function runImport(shaped, opts) {
    opts = opts || {};
    var yes = [], rest = [], bad = 0;
    shaped.forEach(function (r) {
      if (r.email !== undefined && !EMAIL_OK.test(r.email)) r.email = '';
      if (r.phone !== undefined && String(r.phone).replace(/\D/g, '').length < 7) r.phone = '';
      if (!r.email && !r.phone) { bad++; return; }
      var c = r.__consent; var o = Object.assign({}, r); delete o.__consent;
      if (c === true || (c === null && opts.consentDefault === 'subscribed')) yes.push(o); else rest.push(o);
    });
    var jobs = [], SIZE = 500, total = shaped.length - bad, done = 0, tot = { created: 0, updated: 0, skipped: bad };
    for (var i = 0; i < yes.length; i += SIZE) jobs.push({ rows: yes.slice(i, i + SIZE), consent: { email: 'subscribed', sms: 'subscribed' } });
    for (var j = 0; j < rest.length; j += SIZE) jobs.push({ rows: rest.slice(j, j + SIZE), consent: {} });
    var chain = Promise.resolve({ ok: true });
    jobs.forEach(function (job) {
      chain = chain.then(function (prev) {
        if (!prev.ok) return prev;
        return api().request('POST', '/api/profiles/import', { workspace: opts.workspace, body: job, timeout: 90000 }).then(function (r) {
          if (!r.ok) return { ok: false, error: r.error };
          tot.created += (r.data && r.data.created) || 0; tot.updated += (r.data && r.data.updated) || 0; tot.skipped += (r.data && r.data.skipped) || 0;
          done += job.rows.length;
          if (opts.onProgress) opts.onProgress(done, total);
          return { ok: true };
        });
      });
    });
    return chain.then(function (r) { return r.ok ? { ok: true, created: tot.created, updated: tot.updated, skipped: tot.skipped } : { ok: false, error: r.error, done: done, created: tot.created, updated: tot.updated, skipped: tot.skipped }; });
  }
  var ROLE_LABEL = { email: 'Email', phone: 'Phone', consent: 'Agreed to marketing', attr: 'Keep as a detail', skip: 'Ignore' };

  // <CsvImporter workspace=id onDone({created, updated, skipped}) compact /> : choose a file, check the columns, import.
  function CsvImporter(p) {
    var st = useState({ file: null, parsed: null, mapping: [], error: null }), s = st[0], set = st[1];
    var consent = useState('no'), consentDefault = consent[0], setConsent = consent[1];
    var run = useState(null), prog = run[0], setProg = run[1];
    var res = useState(null), result = res[0], setResult = res[1];
    var fileRef = useRef(null);
    var ws = p.workspace || api().active();

    function pick(file) {
      setResult(null);
      if (!file) return;
      if (file.size > 25 * 1024 * 1024) { set({ file: null, parsed: null, mapping: [], error: 'That file is over 25 MB. Split it and import the parts.' }); return; }
      var rd = new FileReader();
      rd.onerror = function () { set({ file: null, parsed: null, mapping: [], error: 'That file couldn’t be read.' }); };
      rd.onload = function () {
        var parsed = parseCsv(String(rd.result || ''));
        if (!parsed.header.length || !parsed.rows.length) { set({ file: null, parsed: null, mapping: [], error: 'No rows found. The first line should be column names.' }); return; }
        set({ file: file.name, parsed: parsed, mapping: guessMapping(parsed.header), error: null });
      };
      rd.readAsText(file);
    }
    function setRole(i, v) { set(function (x) { var m = x.mapping.slice(); m[i] = v; return Object.assign({}, x, { mapping: m }); }); }
    var hasId = s.parsed && (s.mapping.indexOf('email') >= 0 || s.mapping.indexOf('phone') >= 0);
    var hasConsentCol = s.mapping.indexOf('consent') >= 0;
    function start() {
      var shaped = shapeRows(s.parsed, s.mapping);
      setProg({ done: 0, total: shaped.length });
      runImport(shaped, { workspace: ws, consentDefault: hasConsentCol ? null : (consentDefault === 'yes' ? 'subscribed' : null),
        onProgress: function (d, t) { setProg({ done: d, total: t }); } }).then(function (r) {
        setProg(null);
        setResult(r);
        if (r.ok && p.onDone) p.onDone(r);
      });
    }
    var preview = s.parsed ? s.parsed.rows.slice(0, 3) : [];
    if (result && result.ok) {
      return html`<div className="st-import" role="status">
        <p className="st-big">${plural(result.created, 'customer')} added${result.updated ? ', ' + num(result.updated) + ' updated' : ''}${result.skipped ? ', ' + num(result.skipped) + ' skipped (no email or phone)' : ''}.</p>
        <${Btn} kind="ghost" size="sm" onClick=${function () { setResult(null); set({ file: null, parsed: null, mapping: [], error: null }); }}>Import another file<//>
      </div>`;
    }
    return html`<div className="st-import">
      <div className="st-drop">
        <input ref=${fileRef} id=${(p.id || 'csv') + '-file'} className="st-file" type="file" accept=".csv,text/csv,text/plain" onChange=${function (e) { pick(e.target.files && e.target.files[0]); e.target.value = ''; }} />
        <label htmlFor=${(p.id || 'csv') + '-file'} className="k-btn k-btn--secondary k-btn--md st-file-btn"><span className="k-btn-label">${s.parsed ? 'Choose a different file' : 'Choose a CSV file'}</span></label>
        <span className="st-quiet">${s.parsed ? s.file + ': ' + plural(s.parsed.rows.length, 'row') : 'One row per customer, with a header line. It stays in your browser until you import.'}</span>
      </div>
      <${Err} error=${s.error} />
      ${s.parsed ? html`<div className="st-map">
        <p className="st-lede">We matched your columns. Change any that look wrong.</p>
        <div className="st-map-list" role="group" aria-label="Column matches">
          ${s.parsed.header.map(function (h, i) {
            return html`<div className="st-map-row" key=${i}>
              <label className="st-map-name" htmlFor=${(p.id || 'csv') + '-col-' + i}>${h || 'Column ' + (i + 1)}</label>
              <span className="st-map-sample">${preview.map(function (r) { return r[i]; }).filter(Boolean).join(', ').slice(0, 60)}</span>
              <${Select} id=${(p.id || 'csv') + '-col-' + i} size="sm" value=${s.mapping[i]} onChange=${function (v) { setRole(i, v); }}
                options=${Object.keys(ROLE_LABEL).map(function (k) { return { value: k, label: ROLE_LABEL[k] }; })} />
            </div>`;
          })}
        </div>
        ${hasConsentCol ? html`<p className="st-quiet">Rows marked yes, true or 1 are imported as agreeing to marketing email and SMS. Everyone else is imported but never messaged.</p>`
          : html`<fieldset className="st-consent"><legend className="st-label">Did these customers agree to marketing messages?</legend>
            <label className="st-radio"><input type="radio" name=${(p.id || 'csv') + '-consent'} checked=${consentDefault === 'no'} onChange=${function () { setConsent('no'); }} /> Not confirmed: import them, but don’t message them</label>
            <label className="st-radio"><input type="radio" name=${(p.id || 'csv') + '-consent'} checked=${consentDefault === 'yes'} onChange=${function () { setConsent('yes'); }} /> Yes, they have opted in to email and SMS</label>
          </fieldset>`}
        ${hasId ? null : html`<p className="st-err" role="alert">Match one column to Email or Phone so each row is a person.</p>`}
        ${result && !result.ok ? html`<${Err} error=${(result.error || 'The import stopped.') + (result.done ? ' ' + num(result.done) + ' rows were imported before it stopped.' : '')} />` : null}
        <div className="st-actions">
          <${Btn} kind="primary" id=${(p.id || 'csv') + '-go'} busy=${!!prog} disabled=${!hasId || !!prog} onClick=${start}>${prog ? 'Importing ' + num(prog.done) + ' of ' + num(prog.total) : 'Import ' + plural(s.parsed.rows.length, 'customer')}<//>
        </div>
        <${WakeNote} />
      </div>` : null}
    </div>`;
  }
  MC.importCsv = { parse: parseCsv, guess: guessMapping, shape: shapeRows, run: runImport, Component: CsvImporter, ROLES: ROLE_LABEL };

  /* ======================= setup interview: what the agents propose from a site ======================= */
  var GENERIC_TITLE = /^(home|homepage|welcome|shop|store|official site|online store|index)$/i;
  var HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
  function cleanText(s, max) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max || 200); }
  function brandNameFrom(site, typed) {
    var n = cleanText(site && site.siteName, 60);
    if (n) return n;
    var parts = cleanText(site && site.title, 160).split(/\s+[|–—\-:·]\s+/).map(function (x) { return x.trim(); }).filter(Boolean);
    for (var i = 0; i < parts.length; i++) if (!GENERIC_TITLE.test(parts[i]) && parts[i].length <= 40) return parts[i];
    return cleanText(typed, 60);
  }
  function titleCase(s) { return String(s).replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b([a-z])/g, function (m) { return m.toUpperCase(); }); }
  var CAT_SEG = /^(collections?|categor(y|ies)|c|shop|department|departments|products?-category|browse)$/i;
  var CAT_SKIP = /^(all|new|sale|sales|gift-?cards?|frontpage|home|cart|account|login|search|pages?|blogs?|news|about|contact|help|policies|products?)$/i;
  function categoriesFrom(site) {
    var out = [], seen = {};
    function add(label) {
      label = cleanText(label, 30);
      var k = label.toLowerCase();
      if (!label || seen[k] || CAT_SKIP.test(label.replace(/\s+/g, '-')) || /\d|\ball\b|\b(bfcm|black friday|cyber|sale|gift)\b/i.test(label) || out.length >= 8) return;
      seen[k] = true; out.push(label);
    }
    ((site && site.links) || []).forEach(function (u) {
      var path = '';
      try { path = new URL(u, 'https://x.invalid').pathname; } catch (e) { path = String(u); }
      var seg = path.split('/').filter(Boolean);
      for (var i = 0; i < seg.length - 1; i++) if (CAT_SEG.test(seg[i])) { add(titleCase(decodeURIComponent(seg[i + 1]))); break; }
    });
    if (out.length < 3) ((site && site.headings) || []).forEach(function (h) {
      h = cleanText(h, 40);
      if (h && h.split(' ').length <= 3 && h.length <= 24 && !/[.!?]$/.test(h) && !/^(home|menu|search|cart|log ?in|sign ?in|subscribe|shop|about|contact|welcome)/i.test(h)) add(titleCase(h));
    });
    return out;
  }
  // A plain summary of how the site talks, from the text itself. No model needed.
  function voiceFromText(text) {
    var t = cleanText(text, 1500);
    if (t.length < 80) return '';
    var sentences = t.match(/[A-Z][^.!?]{14,}[.!?]/g) || [];   // real sentences only: menus and labels have no end marks
    var bits = [];
    if (sentences.length >= 3) {
      var avg = Math.round(sentences.join(' ').split(/\s+/).length / sentences.length);
      if (avg <= 40) bits.push(avg <= 11 ? 'short, plain sentences (about ' + avg + ' words each)' : avg <= 18 ? 'clear sentences of moderate length (about ' + avg + ' words)' : 'longer, more descriptive sentences (about ' + avg + ' words)');
    }
    var lc = ' ' + t.toLowerCase().replace(/[^a-z' ]/g, ' ') + ' ';
    function cnt(re) { return (lc.match(re) || []).length; }
    var you = cnt(/ (you|your|you're|you'll) /g), we = cnt(/ (we|our|we're|us) /g), contr = (t.match(/\b\w+'(s|re|ll|ve|t|d)\b/g) || []).length;
    var excl = (t.match(/!/g) || []).length;
    if (you > we && you >= 2) bits.push('speaks to the reader as “you”'); else if (we > 2) bits.push('speaks as “we”');
    if (contr >= 3) bits.push('uses contractions');
    bits.push(excl >= 3 ? 'sounds upbeat, with exclamation marks' : 'sounds calm, with few exclamation marks');
    var out = bits.join('; ');
    return out.charAt(0).toUpperCase() + out.slice(1) + '.';
  }
  // Claude-written when connected through MC.ai; resolves null otherwise (the rules summary stands).
  function voiceFromClaude(site) {
    var AI = MC.ai;
    if (!AI || typeof AI.isOn !== 'function' || !AI.isOn() || typeof AI.call !== 'function') return Promise.resolve(null);
    var sample = cleanText(site.textSample, 1500);
    if (sample.length < 80) return Promise.resolve(null);
    var user = 'Page title: ' + cleanText(site.title, 120) + '\nHeadings: ' + (site.headings || []).slice(0, 8).map(function (h) { return cleanText(h, 80); }).join(' | ') + '\nText from the site:\n' + sample;
    return AI.call({
      system: 'You summarise a brand’s writing voice for a marketing team in one or two plain sentences, from the website text given. Describe tone, sentence style and what they avoid. No marketing clichés, no quotes from the text longer than three words.',
      user: user, kind: 'task', maxTokens: 300, effort: 'low', timeoutMs: 12000,
      schema: { type: 'object', additionalProperties: false, required: ['voice'], properties: { voice: { type: 'string' } } }
    }).then(function (r) { var v = r && r.ok && r.data && typeof r.data.voice === 'string' ? cleanText(r.data.voice, 400) : ''; if (v && AI.noteRun) AI.noteRun('task'); return v || null; }, function () { return null; });
  }
  function buildProposal(site, typedName) {
    var colors = ((site && site.colors) || []).filter(function (c) { return HEX.test(String(c)); }).slice(0, 6);
    return { brandName: brandNameFrom(site, typedName), colors: colors, voice: voiceFromText(site && site.textSample), categories: categoriesFrom(site), logo: site && site.logo ? String(site.logo) : '' };
  }

  function Swatch(p) {
    return html`<span className="st-swatch" style=${{ background: p.color }} title=${p.color} role="img" aria-label=${'Colour ' + p.color}></span>`;
  }

  // The decision card: "Use these?"
  function BrandCard(p) {
    var st = useState(p.proposal), v = st[0], setV = st[1];
    var ed = useState(false), editing = ed[0], setEditing = ed[1];
    function setList(k, text) { setV(function (x) { var o = Object.assign({}, x); o[k] = text.split(/[,\n]/).map(function (s) { return s.trim(); }).filter(Boolean).slice(0, k === 'colors' ? 6 : 10); return o; }); }
    var badColors = v.colors.filter(function (c) { return !HEX.test(c); });
    return html`<section className="st-decide" aria-labelledby="st-brand-h">
      <p className="st-from">${p.from}</p>
      <h3 className="st-h3" id="st-brand-h">${p.found ? 'Found your brand colours and voice from your site. Use these?' : 'We couldn’t read much from that site. Add what you know.'}</h3>
      ${editing ? html`<div className="st-edit">
        <${Field} id="st-b-name" label="Brand name"><${TextInput} id="st-b-name" value=${v.brandName} maxLength=${60} onChange=${function (x) { setV(Object.assign({}, v, { brandName: x })); }} /><//>
        <${Field} id="st-b-colors" label="Colours" hint="Hex codes, separated by commas. Up to 6."><${TextInput} id="st-b-colors" value=${v.colors.join(', ')} onChange=${function (x) { setList('colors', x); }} /><//>
        <${Field} id="st-b-voice" label="Voice"><${U('TextArea')} id="st-b-voice" rows=${3} maxLength=${400} value=${v.voice} onChange=${function (x) { setV(Object.assign({}, v, { voice: x })); }} /><//>
        <${Field} id="st-b-cats" label="Catalogue categories" hint="Separated by commas."><${TextInput} id="st-b-cats" value=${v.categories.join(', ')} onChange=${function (x) { setList('categories', x); }} /><//>
        ${badColors.length ? html`<p className="st-err" role="alert">${badColors.join(', ')} ${badColors.length === 1 ? 'isn’t' : 'aren’t'} a hex colour like #2D5BFF.</p>` : null}
      </div>` : html`<dl className="st-facts">
        <${Row} label="Brand name">${v.brandName || html`<span className="st-quiet">Not found</span>`}<//>
        <${Row} label="Colours">${v.colors.length ? html`<span className="st-swatches">${v.colors.map(function (c) { return html`<${Swatch} key=${c} color=${c} />`; })}<span className="st-quiet">${v.colors.join(' ')}</span></span>` : html`<span className="st-quiet">Not found</span>`}<//>
        <${Row} label="Voice">${v.voice || html`<span className="st-quiet">Not enough text on the page to tell</span>`}<//>
        <${Row} label="Categories">${v.categories.length ? html`<span className="st-chips">${v.categories.map(function (c) { return html`<span className="st-chip" key=${c}>${c}</span>`; })}</span>` : html`<span className="st-quiet">Not found</span>`}<//>
      </dl>`}
      <div className="st-actions">
        <${Btn} kind="primary" id="st-brand-use" disabled=${badColors.length > 0} onClick=${function () { p.onUse(Object.assign({}, v, { colors: v.colors.filter(function (c) { return HEX.test(c); }) })); }}>Use these<//>
        <${Btn} kind="secondary" onClick=${function () { setEditing(!editing); }}>${editing ? 'Done editing' : 'Edit'}<//>
        <${Btn} kind="ghost" onClick=${p.onSkip}>Skip<//>
      </div>
    </section>`;
  }

  var STEPS = ['Your site', 'Your customers', 'Your tools'];
  function Stepper(p) {
    return html`<ol className="st-steps" aria-label="Setup steps">
      ${STEPS.map(function (s, i) {
        return html`<li key=${s} className=${cx('st-step', i + 1 === p.step && 'is-on', i + 1 < p.step && 'is-done')} aria-current=${i + 1 === p.step ? 'step' : null}><span className="st-step-n">${i + 1}</span> ${s}</li>`;
      })}
    </ol>`;
  }

  // Create your workspace: 1) name + site -> agents propose the brand, 2) customers CSV, 3) connect tools.
  function Interview(p) {
    var st = useState({ step: 1, name: '', url: '', wsId: null, busy: false, error: null, proposal: null, found: false, brand: null, imported: null }), s = st[0], set = st[1];
    function patch(o) { set(function (x) { return Object.assign({}, x, o); }); }
    useApiTick();

    function ensureWorkspace(name) {
      if (s.wsId) return Promise.resolve({ ok: true, id: s.wsId });
      return api().createWorkspace(name);
    }
    function look(e) {
      if (e && e.preventDefault) e.preventDefault();
      var name = cleanText(s.name, 120);
      if (!name) { patch({ error: 'Give the workspace a name.' }); return; }
      patch({ busy: true, error: null });
      ensureWorkspace(name).then(function (w) {
        if (!w.ok) { patch({ busy: false, error: w.error }); return; }
        if (!cleanText(s.url)) { patch({ busy: false, wsId: w.id, proposal: null, found: false, step: 1.5 }); return; }
        patch({ wsId: w.id });
        // The website host becomes the link store address (links fall back to it), so the link check passes without extra setup.
        try { var hostOf = MC.links && MC.links.cleanDomain(cleanText(s.url, 500).replace(/^(?!https?:\/\/)/i, 'https://')); if (hostOf && !MC.links.domainError(hostOf)) { api().local(w.id, 'siteHost', { host: hostOf }); api().request('PATCH', '/api/workspace', { body: { settings: { siteHost: hostOf } }, workspace: w.id }).catch(function () { /* local copy stays */ }); } } catch (e) { /* optional */ }
        return api().request('POST', '/api/site/inspect', { workspace: w.id, body: { url: cleanText(s.url, 500) }, timeout: 30000 }).then(function (r) {
          if (!r.ok) { patch({ busy: false, wsId: w.id, error: (r.error || 'Couldn’t read that page.') + ' You can continue without it.', step: 1 }); return; }
          var prop = buildProposal(r.data, name);
          var found = !!(prop.colors.length || prop.voice || prop.categories.length || (r.data && (r.data.siteName || r.data.title)));
          patch({ proposal: prop, found: found, step: 1.5, busy: false });
          voiceFromClaude(r.data).then(function (v) { if (v) set(function (x) { return x.proposal ? Object.assign({}, x, { proposal: Object.assign({}, x.proposal, { voice: v }) }) : x; }); });
        });
      });
    }
    function useBrand(b) {
      api().local(s.wsId, 'brand', b);
      // Also kept on the server so it follows the workspace to any browser; the local copy is the fallback.
      api().request('PATCH', '/api/workspace', { body: { settings: { brand: b } }, workspace: s.wsId }).catch(function () { /* local copy stays */ });
      if (b && b.brandName && b.brandName !== cleanText(s.name, 120)) { /* keep the workspace name the person typed; the brand name is its own field */ }
      patch({ brand: b, step: 2 });
    }
    function skipBrand() { patch({ step: 2 }); }
    function open(to) {
      // Navigate first: switching the active workspace reloads the page, and the reload must land where the person is going.
      if (p.onDone) p.onDone();
      if (to === 'connections') { MC.uiStore.set({ setupPending: true }); go('settings', 'connections'); } else go('home');
      api().setActive(s.wsId);
    }
    var connectionsReady = !!(MC.settings && MC.settings.list().some(function (x) { return x.id === 'connections'; }));

    return html`<section className="st-interview" aria-label="Create your workspace">
      <${Stepper} step=${Math.floor(s.step)} />
      ${s.step === 1 ? html`<form className="st-form" onSubmit=${look}>
        <h3 className="st-h3">Tell us about your business.</h3>
        <p className="st-lede">Agents read your public website and bring back your brand colours, voice and product categories for you to confirm.</p>
        <${Field} id="st-iv-name" label="Workspace name" required=${true}><${TextInput} id="st-iv-name" value=${s.name} maxLength=${120} autoComplete="organization" placeholder="Acme Outfitters" onChange=${function (x) { patch({ name: x }); }} /><//>
        <${Field} id="st-iv-url" label="Website" hint="Optional. Only the public pages are read."><${TextInput} id="st-iv-url" value=${s.url} type="url" inputMode="url" autoComplete="url" placeholder="https://www.example.com" onChange=${function (x) { patch({ url: x }); }} /><//>
        <${Err} error=${s.error} />
        <${WakeNote} />
        <div className="st-actions">
          <${Btn} kind="primary" type="submit" id="st-iv-go" busy=${s.busy}>${s.busy ? (s.wsId ? 'Reading your site' + ELL : 'Creating your workspace' + ELL) : (cleanText(s.url) ? 'Look at my site' : 'Continue')}<//>
          ${s.wsId && !s.busy ? html`<${Btn} kind="ghost" onClick=${function () { patch({ step: 1.5, proposal: null, found: false, error: null }); }}>Continue without it<//>` : null}
          <${Btn} kind="ghost" onClick=${p.onCancel}>Cancel<//>
        </div>
      </form>` : null}
      ${s.step === 1.5 ? html`<${BrandCard} key="brand" proposal=${s.proposal || { brandName: cleanText(s.name, 60), colors: [], voice: '', categories: [] }} found=${s.found}
          from=${s.url ? 'From ' + cleanText(s.url, 80) : 'Your brand'} onUse=${useBrand} onSkip=${skipBrand} />` : null}
      ${s.step === 2 ? html`<div className="st-form">
        <h3 className="st-h3">Bring in your customers.</h3>
        <p className="st-lede">Upload a CSV of your customers. You match the columns here, then it’s imported. Skip this if you’ll connect your store instead.</p>
        <${CsvImporter} id="st-iv-csv" workspace=${s.wsId} onDone=${function (r) { patch({ imported: r }); }} />
        <div className="st-actions">
          <${Btn} kind=${s.imported ? 'primary' : 'ghost'} id="st-iv-next" onClick=${function () { patch({ step: 3 }); }}>${s.imported ? 'Continue' : 'Skip for now'}<//>
        </div>
      </div>` : null}
      ${s.step === 3 ? html`<div className="st-form">
        <h3 className="st-h3">Connect your tools.</h3>
        <p className="st-lede">Connect the store and the email or SMS service you send with. Agents start working from what arrives.</p>
        <ul className="st-list"><li>Your store (Shopify): customers, orders and products</li><li>Email (Resend or SendGrid) and SMS (Twilio): sending and consent</li><li>Google Analytics 4: sessions and conversions</li></ul>
        <div className="st-actions">
          <${Btn} kind="primary" id="st-iv-connect" onClick=${function () { open(connectionsReady ? 'connections' : 'home'); }}>${connectionsReady ? 'Connect your tools' : 'Open your workspace'}<//>
          ${connectionsReady ? html`<${Btn} kind="ghost" onClick=${function () { open('home'); }}>Skip, open Home<//>` : null}
        </div>
      </div>` : null}
    </section>`;
  }

  /* ======================= Workspace ======================= */
  var CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'JPY', 'CHF', 'SEK', 'NOK', 'DKK', 'MXN', 'BRL', 'INR', 'SGD'];
  var LOCALES = ['en-US', 'en-GB', 'en-CA', 'en-AU', 'de-DE', 'fr-FR', 'fr-CA', 'es-ES', 'es-MX', 'it-IT', 'nl-NL', 'pt-BR', 'sv-SE', 'ja-JP'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function zones() {
    var z = [];
    try { z = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []; } catch (e) { z = []; }
    if (!z.length) z = ['America/Los_Angeles', 'America/Denver', 'America/Chicago', 'America/New_York', 'Europe/London', 'Europe/Berlin', 'Asia/Tokyo', 'Australia/Sydney'];
    if (z.indexOf('UTC') < 0) z = ['UTC'].concat(z);
    return z;
  }
  function browserZone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; } }
  function opts(list, extra) {
    var l = list.slice();
    if (extra && l.indexOf(extra) < 0) l.unshift(extra);
    return l.map(function (x) { return { value: x, label: x }; });
  }

  function WorkspaceDetails(p) {
    var ws = p.workspace;
    var q = useLoad(function () { return api().get('/api/workspace', null, { workspace: ws.id }); }, [ws.id]);
    var form = useState(null), f = form[0], setF = form[1];
    var saving = useState(false), busy = saving[0], setBusy = saving[1];
    var msg = useState(null), note = msg[0], setNote = msg[1];
    useEffect(function () {
      if (!q.data) return;
      var s = q.data.settings || {};
      setF({ name: q.data.name || '', timezone: s.timezone || browserZone(), currency: s.currency || 'USD', locale: s.locale || 'en-US', fiscal: String(s.fiscalYearStart || 1).replace(/^\d\d-\d\d$/, function (m) { return String(parseInt(m, 10)); }) });
    }, [q.data]);
    if (q.loading && !q.data) return html`<${Loading} /><${WakeNote} />`;
    if (q.error) return html`<${Err} error=${q.error} onRetry=${q.reload} />`;
    if (!f) return null;
    var canEdit = q.data.role === 'owner' || q.data.role === 'editor';
    function set(k, v) { setF(function (x) { var o = Object.assign({}, x); o[k] = v; return o; }); setNote(null); }
    function save(e) {
      e.preventDefault();
      if (!cleanText(f.name)) { setNote({ bad: true, text: 'The workspace needs a name.' }); return; }
      setBusy(true); setNote(null);
      api().request('PATCH', '/api/workspace', { workspace: ws.id, body: { name: cleanText(f.name, 120), settings: { timezone: f.timezone, currency: f.currency, locale: f.locale, fiscalYearStart: parseInt(f.fiscal, 10) } } }).then(function (r) {
        setBusy(false);
        if (!r.ok) { setNote({ bad: true, text: r.error }); return; }
        api().renameWorkspace(ws.id, r.data.name);
        setNote({ text: 'Saved.' }); q.reload();
      });
    }
    return html`<form className="st-form st-grid" onSubmit=${save}>
      <${Field} id="st-w-name" label="Workspace name"><${TextInput} id="st-w-name" value=${f.name} maxLength=${120} disabled=${!canEdit} onChange=${function (v) { set('name', v); }} /><//>
      <${Field} id="st-w-tz" label="Time zone" hint="Send times, reports and quiet hours follow this."><${Select} id="st-w-tz" value=${f.timezone} disabled=${!canEdit} options=${opts(zones(), f.timezone)} onChange=${function (v) { set('timezone', v); }} /><//>
      <${Field} id="st-w-cur" label="Currency"><${Select} id="st-w-cur" value=${f.currency} disabled=${!canEdit} options=${opts(CURRENCIES, f.currency)} onChange=${function (v) { set('currency', v); }} /><//>
      <${Field} id="st-w-loc" label="Language and region"><${Select} id="st-w-loc" value=${f.locale} disabled=${!canEdit} options=${opts(LOCALES, f.locale)} onChange=${function (v) { set('locale', v); }} /><//>
      <${Field} id="st-w-fy" label="Fiscal year starts in"><${Select} id="st-w-fy" value=${f.fiscal} disabled=${!canEdit} options=${MONTHS.map(function (m, i) { return { value: String(i + 1), label: m }; })} onChange=${function (v) { set('fiscal', v); }} /><//>
      <div className="st-actions st-span">
        <${Btn} kind="primary" type="submit" id="st-w-save" busy=${busy} disabled=${!canEdit}>Save<//>
        ${note ? html`<span className=${note.bad ? 'st-err' : 'st-ok'} role=${note.bad ? 'alert' : 'status'}>${note.text}</span>` : null}
        ${canEdit ? null : html`<span className="st-quiet">This access is read-only.</span>`}
      </div>
    </form>`;
  }

  function WorkspaceRow(p) {
    var w = p.w, cf = useState(false), confirm = cf[0], setConfirm = cf[1];
    var IC = U('InlineConfirm');
    return html`<li className=${cx('st-ws', p.active && 'is-on')}>
      <div className="st-ws-main">
        <span className="st-ws-name">${w.name}</span>
        <span className="st-quiet">${w.sample ? 'Sample data, no backend needed' : 'Created ' + ago(w.created)}</span>
      </div>
      ${p.active ? html`<span className="st-ws-now" aria-label="Open now">Open now</span>` : html`<${Btn} kind="secondary" size="sm" id=${'st-open-' + w.id} onClick=${function () { p.onOpen(w.id); }}>Open<//>`}
      ${!w.sample ? (confirm && IC ? html`<${IC} id=${'st-forget-' + w.id} tone="crit" message="Remove it from this browser? Its data stays on the server."
        confirmLabel="Remove" onConfirm=${function () { api().forgetWorkspace(w.id); }} onCancel=${function () { setConfirm(false); }} />`
        : html`<${Btn} kind="ghost" size="sm" onClick=${function () { setConfirm(true); }}>Remove from this browser<//>`) : null}
    </li>`;
  }

  function WorkspaceSection(p) {
    useApiTick();
    var ws = p.workspace;
    var iv = useState(false), interview = iv[0], setInterview = iv[1];
    var list = [{ id: 'sample', name: 'Fernway Outfitters', sample: true }].concat(api().workspaces());
    function open(id) { api().setActive(id); toast(id === 'sample' ? 'Opened the sample workspace.' : 'Opened ' + (api().activeWorkspace().name) + '.', 'good'); }
    if (interview) {
      return html`<${Section} id="workspace" title="Create your workspace" lede="Agents do the setup. You confirm what they found.">
        <${Interview} onCancel=${function () { setInterview(false); }} onDone=${function () { setInterview(false); }} />
      <//>`;
    }
    return html`<${Section} id="workspace" title="Workspace" sample=${ws.kind === 'sample'}
        lede=${ws.kind === 'sample' ? 'A made-up outdoor retailer.' : 'Your workspace: its name, time zone and currency.'}>
      <div className="st-block">
        <ul className="st-ws-list" aria-label="Workspaces">${list.map(function (w) { return html`<${WorkspaceRow} key=${w.id} w=${w} active=${w.id === ws.id} onOpen=${open} />`; })}</ul>
        <div className="st-actions"><${Btn} kind=${ws.kind === 'sample' ? 'primary' : 'secondary'} id="st-create-ws" onClick=${function () { setInterview(true); }}>Create your workspace<//></div>
      </div>
      <div className="st-block">
        <h3 className="st-h3">Details</h3>
        ${ws.kind === 'sample' ? html`<dl className="st-facts">
          <${Row} label="Name">Fernway Outfitters (fictional)<//>
          <${Row} label="Time zone">Pacific Time<//>
          <${Row} label="Currency">US dollars<//>
          <${Row} label="Language and region">English (US)<//>
          <${Row} label="Fiscal year starts in">January<//>
        </dl><p className="st-quiet">Fixed in the sample.</p>`
        : html`<${WorkspaceDetails} key=${ws.id} workspace=${ws} />`}
      </div>
    <//>`;
  }

  /* ======================= Appearance and detail ======================= */
  function AppearanceSection(p) {
    var Theme = U('ThemeControl'), Detail = U('DetailControl'), A11y = U('A11yControl');   // A11yControl: Phase 7 lane N4 (js/ui/a11y.js)
    return html`<${Section} id="appearance" title="Appearance and detail" lede="How Marketing Cloud looks and how much it shows. This is saved in this browser.">
      <div className="st-block">
        <h3 className="st-h3">Theme</h3>
        ${Theme ? html`<${Theme} id="st-theme" block=${true} />` : null}
      </div>
      <div className="st-block">
        <h3 className="st-h3">Detail level</h3>
        ${Detail ? html`<${Detail} id="st-detail" block=${true} />` : null}
        <p className="st-quiet">Simple keeps advanced figures and controls one click away. Detailed opens them everywhere.</p>
      </div>
      ${A11y ? html`<div className="st-block">
        <h3 className="st-h3">Accessibility</h3>
        <${A11y} id="st-a11y" />
      </div>` : null}
    <//>`;
  }

  /* ======================= People and access ======================= */
  function selFeed(w) { return w ? w.feed : null; }
  var FEED_KIND = { 'agent-applied': 'Agent change applied', approved: 'Decision approved', rejected: 'Decision dismissed', undone: 'Change undone', user: 'Change by a person',
    proposed: 'Agent suggestion', proposal: 'Agent suggestion', expired: 'Suggestion expired' };
  // rows: [{key, when, who, what, detail}]
  function AuditLog(p) {
    var qs = useState(''), q = qs[0], setQ = qs[1];
    var shown = useState(30), n = shown[0], setN = shown[1];
    var rows = p.rows || [];
    var term = q.trim().toLowerCase();
    var filtered = term ? rows.filter(function (r) { return (r.who + ' ' + r.what + ' ' + r.detail).toLowerCase().indexOf(term) >= 0; }) : rows;
    return html`<div className="st-audit">
      <div className="st-audit-bar">
        <label className="k-sr" htmlFor="st-audit-q">Filter the audit log</label>
        <input id="st-audit-q" className="k-input st-audit-q" type="search" placeholder="Filter by person, action or detail" value=${q} onChange=${function (e) { setQ(e.target.value); setN(30); }} />
        <${Btn} kind="secondary" size="sm" id="st-audit-csv" disabled=${!filtered.length} onClick=${function () {
          download('audit-log.csv', toCsv(['When', 'Who', 'Action', 'Detail'], filtered.map(function (r) { return [r.whenText, r.who, r.what, r.detail]; })));
        }}>Export CSV<//>
      </div>
      ${p.loading && !rows.length ? html`<${Loading} />` : null}
      <${Err} error=${p.error} onRetry=${p.onRetry} />
      ${!p.loading && !p.error && !filtered.length ? html`<p className="st-quiet">${term ? 'Nothing matches that filter.' : 'Nothing has been recorded yet.'}</p>` : null}
      ${filtered.length ? html`<div className="st-table-wrap"><table className="st-table">
        <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">Detail</th></tr></thead>
        <tbody>${filtered.slice(0, n).map(function (r) {
          return html`<tr key=${r.key}><td className="st-nowrap">${r.whenText}</td><td>${r.who}</td><td>${r.what}</td><td className="st-wrap">${r.detail}</td></tr>`;
        })}</tbody>
      </table></div>` : null}
      <div className="st-actions">
        ${filtered.length > n ? html`<${Btn} kind="ghost" size="sm" onClick=${function () { setN(n + 50); }}>Show more<//>` : null}
        ${p.hasMore && filtered.length <= n ? html`<${Btn} kind="ghost" size="sm" busy=${p.loading} onClick=${p.onMore}>Load older entries<//>` : null}
      </div>
    </div>`;
  }

  // The sample workspace's record: what people and agents did, newest first.
  function SampleAudit() {
    var feed = MC.hooks.useSelect(selFeed) || [];
    var rows = useMemo(function () {
      var out = [];
      for (var i = 0; i < feed.length && out.length < 400; i++) {
        var e = feed[i];
        if (!e || e.kind === 'insight') continue;
        out.push({ key: 'f' + (e.id || i), whenText: MC.fmt && MC.fmt.stamp ? MC.fmt.stamp(e.tick) : String(e.tick),
          who: e.by ? MC.catalog.personaName(e.by) : (e.agentId && MC.ui.agentName ? MC.ui.agentName(e.agentId) : 'System'),
          what: FEED_KIND[e.kind] || titleCase(e.kind || 'update'), detail: cleanText(e.text, 160) });
      }
      return out;
    }, [feed]);
    return html`<${AuditLog} rows=${rows} />`;
  }

  var ROLE_TEXT = {
    owner: 'Owner: everything, including who has access',
    editor: 'Editor: everything except access and deleting the workspace',
    viewer: 'Viewer: can look, can’t change anything'
  };
  function copyText(text) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; }); } catch (e) { /* fall through */ }
    return Promise.resolve(false);
  }

  function RealPeople(p) {
    var ws = p.workspace;
    var q = useLoad(function () { return api().get('/api/tokens', null, { workspace: ws.id }); }, [ws.id]);
    var st = useState({ label: '', role: 'editor', busy: false, error: null, fresh: null, copied: false }), s = st[0], set = st[1];
    var del = useState(null), delId = del[0], setDel = del[1];
    var IC = U('InlineConfirm');
    function patch(o) { set(function (x) { return Object.assign({}, x, o); }); }
    useEffect(function () { return function () { /* the new token only ever lived in this component's state */ }; }, []);
    function create(e) {
      e.preventDefault();
      var label = cleanText(s.label, 80);
      if (!label) { patch({ error: 'Name the person or tool this access is for.' }); return; }
      patch({ busy: true, error: null });
      api().request('POST', '/api/tokens', { workspace: ws.id, body: { label: label, role: s.role } }).then(function (r) {
        if (!r.ok) { patch({ busy: false, error: r.error }); return; }
        patch({ busy: false, label: '', fresh: { label: r.data.label, role: r.data.role, token: r.data.token }, copied: false });
        q.reload();
      });
    }
    function revoke(id) {
      api().request('DELETE', '/api/tokens/' + encodeURIComponent(id), { workspace: ws.id }).then(function (r) {
        setDel(null);
        if (!r.ok) { patch({ error: r.error }); return; }
        q.reload();
      });
    }
    if (q.loading && !q.data) return html`<${Loading} /><${WakeNote} />`;
    if (q.status === 403) return html`<p className="st-quiet">Only an owner can see who has access. You can still read the audit log below.</p>`;
    if (q.error) return html`<${Err} error=${q.error} onRetry=${q.reload} />`;
    var list = q.data || [];
    return html`<div className="st-block">
      <ul className="st-people" aria-label="People and tokens">
        ${list.map(function (t) {
          return html`<li className="st-person" key=${t.id}>
            <div className="st-ws-main"><span className="st-ws-name">${t.label || (t.role === 'owner' ? 'Workspace owner' : 'Unnamed')}${t.current ? html` <span className="st-tag">This browser</span>` : null}</span>
              <span className="st-quiet">${(ROLE_TEXT[t.role] || t.role).split(':')[0]} ${DOT} ${t.last_used_at ? 'last used ' + ago(t.last_used_at) : 'never used'} ${DOT} created ${ago(t.created_at)}</span></div>
            ${delId === t.id && IC ? html`<${IC} id=${'st-rev-' + t.id} tone="crit" message=${t.current ? 'This is the access this browser is using. Remove it and you’re locked out.' : 'Remove this access? Anyone using it is signed out.'}
              confirmLabel="Remove" onConfirm=${function () { revoke(t.id); }} onCancel=${function () { setDel(null); }} />`
              : html`<${Btn} kind="ghost" size="sm" onClick=${function () { setDel(t.id); }}>Remove<//>`}
          </li>`;
        })}
      </ul>
      ${s.fresh ? html`<div className="st-fresh" role="status">
        <p className="st-big">Access for ${s.fresh.label} is ready. Copy it now: it can’t be shown again.</p>
        <div className="st-token-row"><input className="k-input st-token" readOnly=${true} value=${s.fresh.token} aria-label="New access token" onFocus=${function (e) { e.target.select(); }} autoComplete="off" />
          <${Btn} kind="primary" size="sm" onClick=${function () { copyText(s.fresh.token).then(function (ok) { patch({ copied: ok }); }); }}>${s.copied ? 'Copied' : 'Copy'}<//></div>
        <${Btn} kind="ghost" size="sm" onClick=${function () { patch({ fresh: null }); }}>I’ve saved it<//>
      </div>` : null}
      <form className="st-form st-inline" onSubmit=${create}>
        <${Field} id="st-tok-label" label="Give someone access"><${TextInput} id="st-tok-label" value=${s.label} maxLength=${80} placeholder="Name or tool, e.g. Priya (content)" onChange=${function (v) { patch({ label: v }); }} /><//>
        <${Field} id="st-tok-role" label="Role"><${Select} id="st-tok-role" value=${s.role} options=${['owner', 'editor', 'viewer'].map(function (r) { return { value: r, label: ROLE_TEXT[r] }; })} onChange=${function (v) { patch({ role: v }); }} /><//>
        <${Btn} kind="primary" type="submit" id="st-tok-go" busy=${s.busy}>Create access<//>
      </form>
      <${Err} error=${s.error} />
    </div>`;
  }

  function RealAudit(p) {
    var ws = p.workspace;
    var st = useState({ rows: [], cursor: null, more: false, loading: true, error: null }), s = st[0], set = st[1];
    function load(cursor) {
      set(function (x) { return Object.assign({}, x, { loading: true, error: null }); });
      api().request('GET', '/api/audit', { workspace: ws.id, query: { limit: 100, cursor: cursor } }).then(function (r) {
        if (!r.ok) { set(function (x) { return Object.assign({}, x, { loading: false, error: r.error }); }); return; }
        var rows = (r.data.items || []).map(function (e) { return { key: 'a' + e.id, whenText: dateTime(e.at), who: /^token:/.test(e.actor || '') ? 'Access ' + e.actor.slice(6) : (e.actor || 'System'), what: titleCase(String(e.action || '').replace(/\./g, ' ')), detail: cleanText(e.summary, 160) }; });
        set(function (x) { return { rows: cursor ? x.rows.concat(rows) : rows, cursor: r.data.next_cursor, more: !!r.data.next_cursor, loading: false, error: null }; });
      });
    }
    useEffect(function () { load(null); }, [ws.id]);
    return html`<${AuditLog} rows=${s.rows} loading=${s.loading} error=${s.error} hasMore=${s.more} onMore=${function () { load(s.cursor); }} onRetry=${function () { load(null); }} />`;
  }

  function PeopleSection(p) {
    var ws = p.workspace, Persona = U('PersonaSwitch');
    return html`<${Section} id="people" title="People and access" sample=${ws.kind === 'sample'}
        lede=${ws.kind === 'sample' ? 'Try the workspace as different team members to see what each role can approve and change.' : 'Everyone gets their own access. Owners manage it; editors work; viewers look.'}>
      ${ws.kind === 'sample'
        ? html`<div className="st-block"><${Persona} id="st-persona" /></div>`
        : html`<${RealPeople} key=${ws.id} workspace=${ws} />`}
      <div className="st-block">
        <${Details} id="st-audit-details" summary="Audit log">
          ${ws.kind === 'sample' ? html`<p className="st-quiet">The full log, with agents named, filters and export, is in <a href="#settings/audit" className="st-link" onClick=${function (e) { e.preventDefault(); go('settings', 'audit'); }}>Audit log</a>.</p>` : html`<${RealAudit} key=${ws.id} workspace=${ws} />`}
        <//>
      </div>
    <//>`;
  }

  /* ======================= Measurement ======================= */
  var ATTR_MODELS = [
    { value: 'last_click', label: 'Last click: all credit to the last thing they clicked' }, { value: 'first_click', label: 'First click: all credit to the first' },
    { value: 'linear', label: 'Linear: shared equally' }, { value: 'time_decay', label: 'Time decay: more credit to recent touches' },
    { value: 'position_based', label: 'Position based: first and last count most' }, { value: 'data_driven', label: 'Data driven: weighted by what the data shows' }
  ];
  function RealMeasurement(p) {
    var ws = p.workspace;
    var q = useLoad(function () { return api().get('/api/workspace', null, { workspace: ws.id }); }, [ws.id]);
    var fs = useState(null), f = fs[0], setF = fs[1];
    var bs = useState(false), busy = bs[0], setBusy = bs[1];
    var ns = useState(null), note = ns[0], setNote = ns[1];
    useEffect(function () {
      if (!q.data) return;
      var s = q.data.settings || {}, a = s.attribution || {};
      setF({ model: a.model || 'last_click', windowDays: fin(a.windowDays) ? a.windowDays : 7, holdoutPct: fin(s.holdoutPct) ? s.holdoutPct : 5 });
    }, [q.data]);
    if (q.loading && !q.data) return html`<${Loading} /><${WakeNote} />`;
    if (q.error) return html`<${Err} error=${q.error} onRetry=${q.reload} />`;
    if (!f) return null;
    var can = q.data.role !== 'viewer';
    function set(k, v) { setF(function (x) { var o = Object.assign({}, x); o[k] = v; return o; }); setNote(null); }
    function save(e) {
      e.preventDefault();
      if (!fin(f.windowDays) || f.windowDays < 1 || f.windowDays > 365 || Math.floor(f.windowDays) !== f.windowDays) { setNote({ bad: true, text: 'The window is a whole number of days from 1 to 365.' }); return; }
      if (!fin(f.holdoutPct) || f.holdoutPct < 0 || f.holdoutPct > 50) { setNote({ bad: true, text: 'Holdout is a percentage from 0 to 50.' }); return; }
      setBusy(true);
      api().request('PATCH', '/api/workspace', { workspace: ws.id, body: { settings: { attribution: { model: f.model, windowDays: f.windowDays }, holdoutPct: f.holdoutPct } } }).then(function (r) {
        setBusy(false); setNote(r.ok ? { text: 'Saved.' } : { bad: true, text: r.error }); if (r.ok) q.reload();
      });
    }
    var NI = U('NumberInput');
    return html`<form className="st-form st-grid" onSubmit=${save}>
      <${Field} id="st-m-model" label="Attribution model" hint="How credit for an order is shared between messages and ads."><${Select} id="st-m-model" value=${f.model} disabled=${!can} options=${ATTR_MODELS} onChange=${function (v) { set('model', v); }} /><//>
      <${Field} id="st-m-win" label="Attribution window" hint="Orders count if they follow a message or ad within this many days."><${NI} id="st-m-win" min=${1} max=${365} step=${1} suffix="days" value=${f.windowDays} disabled=${!can} onChange=${function (v) { set('windowDays', v); }} /><//>
      <${Field} id="st-m-hold" label="Holdout" hint="The share of each audience kept from every message so results can be compared with people who weren’t messaged."><${NI} id="st-m-hold" min=${0} max=${50} step=${1} suffix="%" value=${f.holdoutPct} disabled=${!can} onChange=${function (v) { set('holdoutPct', v); }} /><//>
      <${Field} id="st-m-sig" label="Confidence"><p className="st-static">95% ranges on every comparison</p><//>
      <div className="st-actions st-span">
        <${Btn} kind="primary" type="submit" id="st-m-save" busy=${busy} disabled=${!can}>Save<//>
        ${note ? html`<span className=${note.bad ? 'st-err' : 'st-ok'} role=${note.bad ? 'alert' : 'status'}>${note.text}</span>` : null}
      </div>
    </form>`;
  }
  // Phase 6 M3: the sample workspace's attribution model and lookback are real settings (logged, undoable); every attribution table reads them.
  function SampleMeasure() {
    var w = MC.hooks.useShallow(function (x) { return { m: x.measure, t: x.meta.universalHoldoutPct }; }), m = w.m || {}, X = MC.experiments;
    if (!X) return null;
    var S = U('Select');
    return html`<${Field} id="st-sm-model" label="Attribution model" hint="How credit for an order is shared between the messages and ads before it."><${S} id="st-sm-model" value=${m.model || 'last'} options=${X.MODELS.map(function (q) { return { value: q.id, label: q.label + ': ' + q.text }; })} onChange=${function (v) { MC.store.dispatch({ type: 'measure/set', payload: { model: v } }); }} /><//>
      <${Field} id="st-sm-win" label="Attribution lookback" hint="Orders count if they follow a message or ad within this many days. Can be undone."><${S} id="st-sm-win" value=${X.lookbackDays(MC.store.getState())} options=${X.WINDOWS.map(function (d) { return { value: d, label: d + (d === 1 ? ' day' : ' days') }; })} onChange=${function (v) { MC.store.dispatch({ type: 'measure/set', payload: { lookbackDays: +v } }); }} /><//>`;
  }
  function MeasurementSection(p) {
    var ws = p.workspace, M = MC.metrics || {};
    return html`<${Section} id="measurement" title="Measurement" sample=${ws.kind === 'sample'}
        lede=${ws.kind === 'sample' ? 'How the sample workspace counts results. These are fixed here so every figure matches across the app.' : 'How results are counted: who gets credit for an order, and what it’s compared with.'}>
      ${ws.kind === 'sample' ? html`<div className="st-block"><div className="st-form st-grid"><${SampleMeasure} /></div><dl className="st-facts">
          <${Row} label="Holdout">${(M.holdoutLabel && (MC.store && MC.store.getState ? MC.store.getState() : null) ? M.holdoutLabel((MC.store && MC.store.getState ? MC.store.getState() : null)) : M.HOLDOUT_LABEL) || '5% held out'} of every audience<//>
          <${Row} label="Confidence">95% ranges on every comparison<//>
        </dl>
        <${Details} summary="How these are defined"><p className="st-quiet">${(M.DEFINITIONS && M.DEFINITIONS.revenue) || ''}</p><p className="st-quiet">${(M.DEFINITIONS && M.DEFINITIONS.lift) || ''}</p><//>
        <p className="st-quiet">Open a workspace of your own to set the holdout and connect real orders.</p></div>`
        : html`<div className="st-block"><${RealMeasurement} key=${ws.id} workspace=${ws} /></div>`}
    <//>`;
  }

  /* ======================= Usage ======================= */
  function useAiUsage() {
    var st = useState(function () { return MC.ai && MC.ai.usage ? MC.ai.usage() : null; }), s = st[0], set = st[1];
    useEffect(function () {
      if (!MC.ai || !MC.ai.subscribe) return undefined;
      var un = MC.ai.subscribe(function () { set(MC.ai.usage ? MC.ai.usage() : null); });
      return function () { if (typeof un === 'function') un(); };
    }, []);
    return s;
  }
  function ClaudeUsage() {
    var u = useAiUsage(), on = !!(MC.ai && MC.ai.isOn && MC.ai.isOn());
    if (!u) return null;
    return html`<div className="st-block">
      <h3 className="st-h3">Claude in this browser</h3>
      <p className="st-quiet">${on ? 'Connected. Calls use your own key and are counted here from when you opened this page.' : 'Not connected, so agents run on rules and nothing is spent. Connect Claude from the plug icon in the rail.'}</p>
      <dl className="st-facts">
        <${Row} label="Calls">${num(u.calls)}<//>
        <${Row} label="Agent runs">${num(u.agentRuns)}<//>
        <${Row} label="Requests">${num(u.tasks)}<//>
        <${Row} label="Estimated cost">${u.cost < 0.005 ? 'under $0.01' : 'about $' + u.cost.toFixed(2)}<//>
      </dl>
    </div>`;
  }
  function RealUsage(p) {
    var ws = p.workspace;
    var q = useLoad(function () { return api().get('/api/usage', null, { workspace: ws.id }); }, [ws.id]);
    if (q.loading && !q.data) return html`<${Loading} /><${WakeNote} />`;
    if (q.error) return html`<${Err} error=${q.error} onRetry=${q.reload} />`;
    var d = q.data || {}, by = (d.sends && d.sends.by_channel) || {}, chans = Object.keys(by);
    return html`<div className="st-block">
      <dl className="st-facts">
        <${Row} label="Customers">${num(d.profiles)}<//>
        <${Row} label="Events">${num(d.events)}<//>
        <${Row} label="Orders">${num(d.orders)}<//>
        <${Row} label="Connections">${num(d.connections)}<//>
        <${Row} label=${'Messages sent' + (d.sends && d.sends.month ? ' in ' + monthName(d.sends.month) : ' this month')}>${num(d.sends ? d.sends.total : 0)}${chans.length ? html` <span className="st-quiet">(${chans.map(function (c) { return c + ' ' + num(by[c]); }).join(', ')})</span>` : null}<//>
      </dl>
    </div>`;
  }
  function UsageSection(p) {
    var ws = p.workspace;
    var w = MC.hooks.useSelect(function (x) { return x ? x.profiles && x.profiles.n : null; });
    return html`<${Section} id="usage" title="Usage" sample=${ws.kind === 'sample'}
        lede=${ws.kind === 'sample' ? 'What the sample workspace holds, and what Claude has used in this browser.' : 'What this workspace holds and has sent, and what Claude has used in this browser.'}>
      ${ws.kind === 'sample' ? html`<div className="st-block"><dl className="st-facts">
          <${Row} label="Customers">${fin(w) ? num(w) : '–'}<//>
          <${Row} label="History">60 days of sample campaigns<//>
        </dl></div>` : html`<${RealUsage} key=${ws.id} workspace=${ws} />`}
      <${ClaudeUsage} />
    <//>`;
  }

  /* ======================= Notifications ======================= */
  var NOTIFY_OPTS = [{ value: 'all', label: 'Every update' }, { value: 'changes', label: 'Only changes it makes' }, { value: 'silent', label: 'Don’t notify me' }];
  function RealNotifications(p) {
    var ws = p.workspace;
    var q = useLoad(function () { return api().get('/api/workspace', null, { workspace: ws.id }); }, [ws.id]);
    var fs = useState(null), f = fs[0], setF = fs[1];
    var bs = useState(false), busy = bs[0], setBusy = bs[1];
    var ns = useState(null), note = ns[0], setNote = ns[1];
    useEffect(function () { if (q.data) { var n = (q.data.settings || {}).notifications || {}; setF({ email: n.email || '', digest: n.digest || 'off' }); } }, [q.data]);
    if (q.loading && !q.data) return html`<${Loading} /><${WakeNote} />`;
    if (q.error) return html`<${Err} error=${q.error} onRetry=${q.reload} />`;
    if (!f) return null;
    var can = q.data.role !== 'viewer';
    function set(k, v) { setF(function (x) { var o = Object.assign({}, x); o[k] = v; return o; }); setNote(null); }
    function save(e) {
      e.preventDefault();
      var email = cleanText(f.email, 200);
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setNote({ bad: true, text: 'That doesn’t look like an email address.' }); return; }
      setBusy(true);
      api().request('PATCH', '/api/workspace', { workspace: ws.id, body: { settings: { notifications: { email: email || null, digest: f.digest } } } }).then(function (r) {
        setBusy(false); setNote(r.ok ? { text: 'Saved.' } : { bad: true, text: r.error }); if (r.ok) q.reload();
      });
    }
    return html`<form className="st-form st-grid" onSubmit=${save}>
      <${Field} id="st-n-email" label="Send decisions and alerts to" hint="Decisions waiting on you, failed sends and cap breaches."><${TextInput} id="st-n-email" type="email" autoComplete="email" value=${f.email} disabled=${!can} placeholder="you@example.com" onChange=${function (v) { set('email', v); }} /><//>
      <${Field} id="st-n-digest" label="Summary email"><${Select} id="st-n-digest" value=${f.digest} disabled=${!can} options=${[{ value: 'off', label: 'Off' }, { value: 'daily', label: 'Every morning' }, { value: 'weekly', label: 'Once a week' }]} onChange=${function (v) { set('digest', v); }} /><//>
      <div className="st-actions st-span">
        <${Btn} kind="primary" type="submit" id="st-n-save" busy=${busy} disabled=${!can}>Save<//>
        ${note ? html`<span className=${note.bad ? 'st-err' : 'st-ok'} role=${note.bad ? 'alert' : 'status'}>${note.text}</span>` : null}
      </div>
    </form>`;
  }
  function SampleNotifications() {
    var notify = useUi(function (s) { return s.notify; }) || {};
    return html`<div className="st-block">
      <h3 className="st-h3">When an agent makes a change</h3>
      <div className="st-grid">${(MC.AGENT_IDS || []).map(function (id) {
        return html`<${Field} key=${id} id=${'st-notify-' + id} label=${MC.ui.agentName ? MC.ui.agentName(id) : id}>
          <${Select} id=${'st-notify-' + id} size="sm" value=${notify[id] || 'changes'} options=${NOTIFY_OPTS} onChange=${function (v) { MC.uiStore.setNotify(id, v); }} /><//>`;
      })}</div>
      <p className="st-quiet">Changes show as a short summary at the bottom of the screen. Saved in this browser.</p>
    </div>`;
  }
  function NotificationsSection(p) {
    var ws = p.workspace;
    return html`<${Section} id="notifications" title="Notifications" sample=${ws.kind === 'sample'}
        lede=${ws.kind === 'sample' ? 'Choose how much each agent tells you as it works.' : 'Where decisions, failures and cap breaches go.'}>
      ${ws.kind === 'sample' ? html`<${SampleNotifications} />` : html`<div className="st-block"><${RealNotifications} key=${ws.id} workspace=${ws} /></div>`}
      ${/* P8-A: the approvals Inbox lives here: mentions, replies, snoozed items and the digest */ MC.views && MC.views.Inbox ? html`<div className="st-block" id="st-inbox"><h3 className="st-h3">Your inbox and digest</h3><${MC.views.Inbox} /></div>` : null}
    <//>`;
  }

  /* ======================= Agents and safety ======================= */
  function AgentsSection(p) {
    var ws = p.workspace, Stop = U('StopControl'), Policy = U('PolicyEditor');
    if (ws.kind !== 'sample') {
      return html`<${Section} id="agents" title="Agents and safety" lede="Nothing is running in this workspace yet. The stop switch and what agents may do without asking appear here as soon as they are working."><//>`;
    }
    return html`<${Section} id="agents" title="Agents and safety" sample=${true} lede="Stop every agent in one click, and set what they may do without asking.">
      <div className="st-block">
        <h3 className="st-h3">In an emergency</h3>
        ${Stop ? html`<${Stop} id="st-stop" />` : null}
        <p className="st-quiet">Holds every send and every agent step until you resume. Suggestions still queue.</p>
      </div>
      <div className="st-block">
        <h3 className="st-h3">What agents may do without asking</h3>
        <p className="st-quiet">Four levels for each kind of action, set in <a href="#settings/autonomy" className="st-link" onClick=${function (e) { e.preventDefault(); go('settings', 'autonomy'); }}>Autonomy and approvals</a>. A goal can set its own.</p>
        ${MC.autonomy ? html`<p className="st-quiet" id="st-policy">${MC.autonomy.summary(MC.store.getState(), null)}</p>` : (Policy ? html`<${Policy} scope="workspace" id="st-policy" />` : null)}
      </div>
    <//>`;
  }

  /* ======================= Reset sample workspace ======================= */
  function ResetSection(p) {
    var ws = p.workspace;
    var cf = useState(false), confirm = cf[0], setConfirm = cf[1];
    var bs = useState(false), busy = bs[0], setBusy = bs[1];
    var IC = U('InlineConfirm');
    function restart() {
      setBusy(true);
      var done = function () { setBusy(false); setConfirm(false); if (MC.uiStore.clearToasts) MC.uiStore.clearToasts(); toast('The sample workspace is back to where it started.', 'good'); };
      try {
        var r = MC.engine && typeof MC.engine.restart === 'function' ? MC.engine.restart(MC.SEED) : null;
        if (r && typeof r.then === 'function') r.then(done, function (e) { report(e); done(); }); else done();
      } catch (e) { report(e); done(); }
    }
    return html`<${Section} id="reset" title="Reset sample workspace" sample=${true}
        lede=${ws.kind === 'sample' ? 'Clear every change you and the agents have made and start the sample again.' : 'Clear every change in the sample workspace. Your own workspace isn’t touched.'}>
      <div className="st-block">
        ${confirm && IC ? html`<${IC} id="st-reset-confirm" tone="crit" busy=${busy} message="Reset the sample data? This clears every change you and the agents have made."
            confirmLabel="Reset" cancelLabel="Cancel" onConfirm=${restart} onCancel=${function () { setConfirm(false); }} />`
          : html`<${Btn} kind="danger" id="st-reset" disabled=${!(MC.engine && MC.engine.restart)} onClick=${function () { setConfirm(true); }}>Reset sample workspace${ELL}<//>`}
      </div>
    <//>`;
  }

  S.register({ id: 'workspace', label: 'Workspace', order: S.ORDER.workspace, Component: WorkspaceSection });
  S.register({ id: 'appearance', label: 'Appearance and detail', order: S.ORDER.appearance, Component: AppearanceSection });
  S.register({ id: 'people', label: 'People and access', order: S.ORDER.people, Component: PeopleSection });
  S.register({ id: 'measurement', label: 'Measurement', order: S.ORDER.measurement, Component: MeasurementSection });
  S.register({ id: 'usage', label: 'Usage', order: 105 /* P8-A: last of the eight */, Component: UsageSection });
  S.register({ id: 'notifications', label: 'Notifications', order: S.ORDER.notifications, Component: NotificationsSection });
  S.register({ id: 'agents', label: 'Agents and safety', order: S.ORDER.agents, Component: AgentsSection });
  S.register({ id: 'reset', label: 'Reset sample workspace', order: S.ORDER.reset, Component: ResetSection });
  // Phase 7 lane N3: Autonomy and approvals, Audit log (agents-admin.js) and Developers (settings-dev.js) register here.
  if (MC.agentsAdmin && MC.agentsAdmin.register) MC.agentsAdmin.register(S);
  if (MC.settingsDev && MC.settingsDev.register) MC.settingsDev.register(S);
  if (MC.settingsAdmin && MC.settingsAdmin.register) MC.settingsAdmin.register(S);   /* P7B-W6 */
  if (MC.settingsN5 && MC.settingsN5.register) MC.settingsN5.register(S);   // Phase 7 N5: Deliverability (js/views/deliverability.js)

  /* ======================= a real workspace: Home and honest empty pages (MC.real) ======================= */
  function monthName(ym) { var m = /^(\d{4})-(\d\d)$/.exec(ym || ''); return m ? new Date(+m[1], +m[2] - 1, 1).toLocaleDateString([], { month: 'long', year: 'numeric' }) : String(ym || ''); }
  function sectionOr(id, fallback) { return S.list().some(function (x) { return x.id === id; }) ? id : fallback; }

  function RealHome() {
    useApiTick();
    var wsId = useUi(selWorkspace), ws = currentWorkspace();
    useEffect(function () { if (MC.uiStore.getState().setupPending) MC.uiStore.set({ setupPending: false }); }, []);   // the setup banner has done its job once Home is open
    var q = useLoad(function () { return api().get('/api/summary', null, { workspace: wsId }); }, [wsId]);
    var LC = MC.charts && MC.charts.LineChart, D = q.data;
    var days = D && D.revenue_by_day ? D.revenue_by_day.slice(-30) : [];
    var rev = 0, ord = 0;
    days.forEach(function (d) { rev += d.revenue || 0; ord += d.orders || 0; });
    var counts = (D && D.counts) || {}, fresh = (D && D.freshness) || { sources: [], connections: [] };
    var latest = null, latestFrom = '';
    (fresh.sources || []).forEach(function (s) { var t = s.last_at ? new Date(s.last_at).getTime() : NaN; if (fin(t) && (latest === null || t > latest)) { latest = t; latestFrom = s.source; } });
    (fresh.connections || []).forEach(function (c) { var t = c.last_sync_at ? new Date(c.last_sync_at).getTime() : NaN; if (fin(t) && (latest === null || t > latest)) { latest = t; latestFrom = c.provider; } });
    var hasData = (counts.profiles || 0) + (counts.orders || 0) > 0;
    var connected = (counts.connections || 0) > 0;
    var steps = [
      { id: 'connect', text: 'Connect your store and your email or SMS service', done: connected, to: sectionOr('connections', 'workspace'), cta: 'Connect your store' },
      { id: 'import', text: 'Bring in your customers', done: (counts.profiles || 0) > 0, to: sectionOr('data', 'workspace'), cta: 'Import customers' },
      { id: 'goal', text: 'Set your first goal', done: false, to: null }
    ];
    var nextStep = steps.filter(function (x) { return !x.done && x.to; })[0] || null;
    var chart = null;
    if (LC && rev > 0 && days.length > 1) {
      chart = html`<${LC} series=${[{ id: 'revenue', label: 'Revenue', points: days.map(function (d, i) { return { x: i, y: d.revenue || 0 }; }) }]}
        xFormat=${function (i) { var d = days[Math.round(i)]; if (!d) return ''; try { return new Date(d.day + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' }); } catch (e) { return d.day; } }}
        yFormat="moneyCompact" height=${200} ariaLabel=${'Revenue per day, last 30 days, ' + money(rev) + ' in total'} xLabel="Day" />`;
    }
    return html`<section className="st-realhome" aria-labelledby="page-title">
      <header className="st-rh-head">
        <h1 id="page-title" tabIndex="-1" className="st-rh-h1">Home</h1>
        ${q.loading && !D ? html`<p className="st-rh-hero" role="status">Loading ${ws.name}${ELL}</p><${WakeNote} />`
          : q.error ? html`<p className="st-rh-hero">${ws.name}</p><${Err} error=${q.error} onRetry=${q.reload} />`
          : html`<p className="st-rh-hero">${hasData
            ? ws.name + ': ' + plural(counts.profiles || 0, 'customer') + ', ' + plural(ord, 'order') + ' and ' + money(rev) + ' in revenue over the last 30 days.'
            : ws.name + ' is ready for its first data.'}</p>`}
      </header>
      ${D ? html`<p className="st-rh-fresh">${latest !== null ? 'Newest data arrived ' + ago(new Date(latest).toISOString()) + (latestFrom ? ' from ' + latestFrom : '') + '.' : 'No data has arrived yet.'}</p>` : null}
      ${chart ? html`<div className="st-rh-chart">${chart}</div>` : null}
      ${D ? html`<section className="st-rh-next" aria-labelledby="st-rh-next-h">
        <h2 className="st-h3" id="st-rh-next-h">Next</h2>
        <ol className="st-todo">${steps.map(function (x) {
          return html`<li key=${x.id} className=${cx('st-todo-item', x.done && 'is-done', !x.done && nextStep && nextStep.id === x.id && 'is-next')}>
            <span className="st-todo-mark" aria-hidden="true">${x.done ? '✓' : ''}</span><span>${x.text}${x.done ? html`<span className="k-sr"> (done)</span>` : null}</span></li>`;
        })}</ol>
        ${nextStep ? html`<div className="st-actions"><${Btn} kind="primary" id="st-rh-cta" onClick=${function () { go('settings', nextStep.to); }}>${nextStep.cta}<//></div>` : null}
      </section>` : null}
      ${D && (fresh.sources || []).length ? html`<${Details} summary="Where the data comes from">
        <div className="st-table-wrap"><table className="st-table"><thead><tr><th scope="col">Source</th><th scope="col">Kind</th><th scope="col" className="st-num">Rows</th><th scope="col">Newest</th></tr></thead>
        <tbody>${fresh.sources.map(function (s, i) { return html`<tr key=${i}><td>${s.source}</td><td>${s.kind}</td><td className="st-num">${num(s.n)}</td><td>${s.last_at ? ago(s.last_at) : '–'}</td></tr>`; })}</tbody></table></div>
      <//>` : null}
    </section>`;
  }

  var EMPTY = {
    missions: { title: 'Goals', head: 'No goals yet', body: 'This workspace has no goals yet. Set a goal and agents will plan it, build the campaigns and come to you only for real decisions.' },
    campaigns: { title: 'Campaigns', head: 'No campaigns yet', body: 'This workspace has no campaigns yet. Set a goal and agents will build them.' },
    audiences: { title: 'Audiences', head: 'No audiences yet', body: 'This workspace has no audiences yet. Once your customers are in, agents suggest the groups worth messaging.' },
    content: { title: 'Content', head: 'No content yet', body: 'This workspace has no content yet. Agents write the messages for the campaigns they build.' },
    analytics: { title: 'Results', head: 'No results yet', body: 'Results appear here once campaigns have gone out.' },
    agents: { title: 'Agents', head: 'Your agents are ready', body: 'They start as soon as there is a goal. Everything they do shows up here.' },
    approvals: { title: 'Inbox', head: 'Nothing is waiting for you', body: 'When an agent needs a decision, it shows up here.' }
  };
  function RealEmpty(p) {
    var e = EMPTY[p.route] || EMPTY.campaigns, E = U('EmptyState');
    return html`<section className="st-empty" aria-labelledby="page-title">
      <h1 id="page-title" tabIndex="-1" className="app-page-title">${e.title}</h1>
      ${E ? html`<${E} title=${e.head} body=${e.body} action=${p.route === 'approvals' ? null : html`<${Btn} kind="primary" onClick=${function () { go('settings', sectionOr('data', 'workspace')); }}>Bring in your data<//>`} />`
        : html`<p>${e.body}</p>`}
    </section>`;
  }
  function RealView(p) { return p.route === 'home' ? html`<${RealHome} />` : html`<${RealEmpty} route=${p.route} />`; }
  MC.real = Object.assign(MC.real || {}, { View: RealView, Home: RealHome, Empty: RealEmpty });

  /* ======================= the page ======================= */
  function Boundary(props) { React.Component.call(this, props); this.state = { error: null }; }
  Boundary.prototype = Object.create(React.Component.prototype);
  Boundary.prototype.constructor = Boundary;
  Boundary.getDerivedStateFromError = function (error) { return { error: error }; };
  Boundary.prototype.componentDidCatch = function (e) { report(e); };
  Boundary.prototype.render = function () {
    var self = this;
    if (!this.state.error) return this.props.children;
    return html`<div className="st-sec"><p className="st-err" role="alert">This section hit an error. The rest of Settings still works.
      <button type="button" className="st-link" onClick=${function () { self.setState({ error: null }); }}>Try again</button></p></div>`;
  };

  function useRegistry() {
    var st = useState(0), set = st[1];
    useEffect(function () { return S.subscribe(function () { set(function (n) { return n + 1; }); }); }, []);
  }
  function SetupBanner(p) {
    var pending = useUi(function (s) { return !!s.setupPending; });
    if (!pending || p.workspace.kind !== 'real') return null;
    return html`<div className="st-banner" role="status"><span>Connect what you use, then open your workspace.</span>
      <${Btn} kind="primary" size="sm" id="st-open-home" onClick=${function () { MC.uiStore.set({ setupPending: false }); go('home'); }}>Open Home<//></div>`;
  }

  function SettingsPage() {
    useApiTick(); useRegistry();
    var wsId = useUi(selWorkspace), want = useUi(function (s) { return s.settingsSection || null; });
    useEffect(function () { loadDataSections(); }, []);
    useEffect(function () { return function () { if (MC.real && MC.real.refreshSettings && MC.real.isReal()) MC.real.refreshSettings(); }; }, []);   // sending mode / seed list may have changed
    var ws = currentWorkspace(), list = S.visible();
    var wantId = String(want || '').split('?')[0];
    var rawWant = wantId;
    useEffect(function () { if (rawWant === 'compliance') { try { MC.uiStore.set({ settingsSection: 'sending' }); window.history.replaceState(null, '', '#settings/sending'); } catch (e) { /* no history */ } } }, [rawWant]);
    wantId = S.ALIAS[wantId] || wantId;   // Phase 7 N3: a section link may carry filters after a ? (audit?actor=agent); they are read where they are used
    var parentOf = {}; Object.keys(S.GROUPS).forEach(function (k) { S.GROUPS[k].forEach(function (c) { parentOf[c] = k; }); });
    var moved = S.MOVED[wantId] || (S.MOVED_TO_DATA[wantId] && S.dataAreaReady() ? { route: 'data', focus: { tab: S.MOVED_TO_DATA[wantId] }, label: 'Data' } : null);
    useEffect(function () { if (moved) go(moved.route, moved.focus); }, [wantId, !!moved]);   // old links open the area that owns it now
    if (parentOf[wantId]) wantId = parentOf[wantId];
    var cur = list.filter(function (x) { return x.id === wantId; })[0] || list[0];
    var kids = cur && S.GROUPS[cur.id] ? S.list().filter(function (x) { return S.GROUPS[cur.id].indexOf(x.id) >= 0; }) : [];
    function pick(id) { go('settings', S.slug(id)); }
    // A deep link to a section that isn't registered yet (its file is still loading) waits; once everything is in, fall back.
    var Comp = cur ? cur.Component : null;
    return html`<section className="st" aria-labelledby="page-title">
      <header className="app-page-head">
        <h1 id="page-title" tabIndex="-1" className="app-page-title">Settings</h1>
        <p className="app-page-lede">${ws.kind === 'sample' ? 'Sample workspace: nothing here touches real customers.' : ws.name + '. Your workspace, your data.'}</p>
        ${MC.ui && MC.ui.LeadAgent && !(cur && cur.id === 'compliance') /* Sending and domains (id compliance) has its own agent: the go-live walk-through */ ? html`<div className="st-head-acts"><${MC.ui.LeadAgent} route="settings" label="your settings" /></div>` : null}
      </header>
      <${SetupBanner} workspace=${ws} />
      <div className="st-layout">
        <nav className="st-nav" aria-label="Settings sections">
          <ul className="st-nav-list">${list.map(function (x) {
            var on = cur && x.id === cur.id;
            return html`<li key=${x.id}><a href=${'#settings/' + S.slug(x.id)} id=${'st-nav-' + x.id} className=${cx('st-nav-link', on && 'is-on')} aria-current=${on ? 'page' : null}
              onClick=${function (e) { e.preventDefault(); pick(x.id); }}>${x.label}</a></li>`;
          })}
          <li className="st-nav-out"><a href="#agents" id="st-nav-agents-out" className="st-nav-link" onClick=${function (e) { e.preventDefault(); go('agents', { tab: 'guardrails' }); }}>What agents may do alone: Agents, Guardrails</a></li></ul>
        </nav>
        <div className="st-pick">
          <label className="k-sr" htmlFor="st-pick-sel">Settings section</label>
          <${Select} id="st-pick-sel" value=${cur ? cur.id : ''} options=${list.map(function (x) { return { value: x.id, label: x.label }; })} onChange=${pick} />
        </div>
        <div className="st-body">
          ${Comp ? html`<${Boundary} key=${cur.id + ':' + ws.id}><${Comp} workspace=${ws} api=${MC.api} /><//>` : null}
          ${kids.map(function (k) { var KC = k.Component; return html`<div key=${k.id} className="st-kid" id=${'st-kid-' + k.id}><${Details} id=${'st-kid-d-' + k.id} summary=${k.label} open=${want === k.id}><${Boundary} key=${k.id + ':' + ws.id}><${KC} workspace=${ws} api=${MC.api} /><//><//></div>`; })}
        </div>
      </div>
    </section>`;
  }
  MC.views.settings = SettingsPage;
})();
