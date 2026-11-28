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
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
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
  function SampleTag() { return html`<span className="st-tag" title="Fernway Outfitters is a fictional brand. Everything here is simulated.">Sample</span>`; }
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
  S.go = function (id) { go('settings', id); };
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
  function runImport(shaped, opts) {
    opts = opts || {};
    var yes = [], rest = [];
    shaped.forEach(function (r) {
      var c = r.__consent; var o = Object.assign({}, r); delete o.__consent;
      if (c === true || (c === null && opts.consentDefault === 'subscribed')) yes.push(o); else rest.push(o);
    });
    var jobs = [], SIZE = 500, total = shaped.length, done = 0, tot = { created: 0, updated: 0, skipped: 0 };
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
      if (!label || seen[k] || CAT_SKIP.test(label.replace(/\s+/g, '-')) || out.length >= 8) return;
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
    var sentences = t.split(/(?<=[.!?])\s+/).filter(function (x) { return x.split(' ').length >= 3; });
    var words = t.split(/\s+/).length, avg = Math.round(words / Math.max(1, sentences.length));
    var lc = ' ' + t.toLowerCase().replace(/[^a-z' ]/g, ' ') + ' ';
    function cnt(re) { return (lc.match(re) || []).length; }
    var you = cnt(/ (you|your|you're|you'll) /g), we = cnt(/ (we|our|we're|us) /g), contr = cnt(/\b\w+'(s|re|ll|ve|t|d)\b/g);
    var excl = (t.match(/!/g) || []).length;
    var bits = [];
    bits.push(avg <= 11 ? 'short, plain sentences (about ' + avg + ' words each)' : avg <= 18 ? 'clear sentences of moderate length (about ' + avg + ' words)' : 'longer, more descriptive sentences (about ' + avg + ' words)');
    if (you > we) bits.push('speaks to the reader as “you”'); else if (we > 2) bits.push('speaks as “we”');
    if (contr >= 3) bits.push('uses contractions');
    bits.push(excl >= 3 ? 'sounds upbeat, with exclamation marks' : 'sounds calm, with few exclamation marks');
    return 'Writes with ' + bits.slice(0, -1).join(', ') + ' and ' + bits[bits.length - 1] + '.';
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
        ${badColors.length ? html`<p className="st-err" role="alert">${badColors.join(', ')} ${badColors.length === 1 ? 'isn’t' : 'aren’t'} a hex colour like #1F5C46.</p>` : null}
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
      if (b && b.brandName && b.brandName !== cleanText(s.name, 120)) { /* keep the workspace name the person typed; the brand name is its own field */ }
      patch({ brand: b, step: 2 });
    }
    function skipBrand() { patch({ step: 2 }); }
    function open(to) {
      api().setActive(s.wsId);
      if (p.onDone) p.onDone();
      if (to === 'connections') { MC.uiStore.set({ setupPending: true }); go('settings', 'connections'); } else go('home');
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
          <${Btn} kind=${s.imported ? 'primary' : 'secondary'} id="st-iv-next" onClick=${function () { patch({ step: 3 }); }}>${s.imported ? 'Continue' : 'Skip for now'}<//>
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
        lede=${ws.kind === 'sample' ? 'You’re looking at the sample workspace, a made-up outdoor retailer. Create your own to work with real customers.' : 'Your workspace: its name, time zone and currency.'}>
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
        </dl><p className="st-quiet">These are fixed in the sample so every number stays the same for everyone. Open or create your own workspace to change them.</p>`
        : html`<${WorkspaceDetails} key=${ws.id} workspace=${ws} />`}
      </div>
    <//>`;
  }
