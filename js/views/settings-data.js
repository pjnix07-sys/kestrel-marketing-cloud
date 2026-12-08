/* Marketing Cloud - Settings sections: Connections, Data, Compliance and sending (docs/GAPS-PLAN.md Phase 2).
   Registers three sections with MC.settings.register({id, label, order, Component}). Each Component receives
   {workspace: {id, kind: 'sample'|'real', name}, api: MC.api}. api.get/post/patch/del return Promises of JSON; api.state() -> {waking}.
   Sample workspace: every section works on data derived from the sample world, says "Sample", and writes are off.
   Real workspace: the backend. Credentials go straight from the form to POST /api/connections/:provider and are cleared
   from component state on submit; they are never stored, logged or shown again (only the masked hint comes back). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};

  function html() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function U() { return MC.ui || {}; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function esc(e) { return (e && e.message) || (typeof e === 'string' ? e : 'Something went wrong. Try again.'); }
  function n0(x) { return (Number(x) || 0).toLocaleString('en-US'); }
  function isSample(ws) { return !ws || ws.kind !== 'real'; }
  function apiBase() { return String((MC.config && MC.config.apiBase) || 'https://kestrel-marketing-cloud.onrender.com').replace(/\/+$/, ''); }
  function ago(iso) {
    if (!iso) return 'never';
    var t = new Date(iso).getTime();
    if (!isFinite(t)) return 'never';
    var s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return Math.round(s / 86400) + ' d ago';
  }
  function downloadText(name, text, type) {
    try {
      var a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: type || 'application/json' }));
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    } catch (e) { /* no download in this environment */ }
  }

  /* ---------- shared bits ---------- */
  // Loads once per deps change. fn() returns a Promise (or null to skip, as in the sample workspace).
  function useLoad(fn, deps) {
    var React = R();
    var st = React.useState({ data: null, error: '', loading: true }), s = st[0], set = st[1];
    var tk = React.useState(0), tick = tk[0], setTick = tk[1];
    React.useEffect(function () {
      var live = true, p = fn();
      if (!p) { set({ data: null, error: '', loading: false }); return undefined; }
      set(function (o) { return { data: o.data, error: '', loading: true }; });
      p.then(function (d) { if (live) set({ data: d, error: '', loading: false }); },
        function (e) { if (live) set({ data: null, error: esc(e), loading: false }); });
      return function () { live = false; };
    }, (deps || []).concat([tick]));
    return { data: s.data, error: s.error, loading: s.loading, reload: function () { setTick(function (x) { return x + 1; }); } };
  }
  function Wake(p) {
    var st = p.api && p.api.waking ? { waking: p.api.waking() } : (p.api && p.api.state ? p.api.state() : null);
    return html`<p className="sd-note" role="status">${st && st.waking ? 'Waking the backend. The first request can take up to a minute.' : 'Loading…'}</p>`;
  }
  function Err(p) { return p.text ? html`<p className="sd-err" role="alert">${p.text}</p>` : null; }
  function SampleNote(p) {
    var Pill = U().Pill;
    return html`<p className="sd-sample">${Pill ? html`<${Pill} tone="neutral" size="sm">Sample<//>` : html`<span>Sample</span>`}
      <span>${p.children || 'This is the sample workspace, so everything here is read-only. Create your workspace in Workspace to connect real tools.'}</span></p>`;
  }
  function Head(p) {
    return html`<header className="sd-head"><h2 className="sd-h" id=${p.id}>${p.title}</h2><p className="sd-lead">${p.lead}</p></header>`;
  }
  function Block(p) {
    return html`<section className="sd-block" aria-labelledby=${p.id}>
      <h3 className="sd-h3" id=${p.id}>${p.title}</h3>
      ${p.lead ? html`<p className="sd-lead">${p.lead}</p>` : null}${p.children}</section>`;
  }
  function Tbl(p) {
    var T = U().DataTable;
    if (T) return html`<${T} id=${p.id} label=${p.label} columns=${p.columns} rows=${p.rows} rowKey=${p.rowKey || 'id'} dense=${true} pageSize=${p.pageSize || 10} empty=${p.empty} />`;
    return null;
  }
  function Copy(p) {
    var React = R(), st = React.useState(false), done = st[0], setDone = st[1];
    function go() {
      try { navigator.clipboard.writeText(p.value).then(function () { setDone(true); setTimeout(function () { setDone(false); }, 1500); }); } catch (e) { /* clipboard blocked */ }
    }
    return html`<div className="sd-copy"><label className="k-label" htmlFor=${p.id}>${p.label}</label>
      <div className="sd-copy-row"><input id=${p.id} className="k-input sd-mono" readOnly value=${p.value} onFocus=${function (e) { e.target.select(); }} />
        <button type="button" className="k-btn k-btn--secondary k-btn--sm" onClick=${go}><span className="k-btn-label">${done ? 'Copied' : 'Copy'}</span></button></div>
      ${p.hint ? html`<p className="k-hint">${p.hint}</p>` : null}</div>`;
  }
  function openGoal(text) { try { MC.uiStore.set({ goalPrefill: String(text || ''), drawer: 'goal' }); } catch (e) { /* shell not ready */ } }

  /* ---------- sample world (read-only, deterministic) ---------- */
  function sampleFacts() {
    var w = MC.store && MC.store.getState && MC.store.getState();
    var f = { customers: 6000, orders: 0, visits: 0, email: 0, sms: 0, push: 0, unsub: { email: 0, sms: 0, push: 0 } };
    var P = w && w.profiles;
    if (!P) return f;
    f.customers = P.n;
    var bit = { email: 1, sms: 2, push: 4 };
    for (var i = 0; i < P.n; i++) {
      f.orders += P.orders ? P.orders[i] : 0; f.visits += P.visits30 ? P.visits30[i] : 0;
      Object.keys(bit).forEach(function (ch) {
        if (P.consent[i] & bit[ch]) { if (P.unsub[i] & bit[ch]) f.unsub[ch]++; else f[ch]++; }
      });
    }
    return f;
  }
  function useSampleFacts(ws) {
    var React = R();
    return React.useMemo(function () { return isSample(ws) ? sampleFacts() : null; }, [ws && ws.kind]);
  }

  /* =====================================================================================
     Connections
     ===================================================================================== */
  var PROVIDER_INFO = {
    shopify: { kind: 'Store', brings: 'Customers, orders and products. Shopify registers its own webhooks.', find: 'https://help.shopify.com/en/manual/apps/app-types/custom-apps', findLabel: 'Where to find the token', hook: null },
    resend: { kind: 'Email', brings: 'Test sends, sending domains and DNS status, bounces and complaints.', find: 'https://resend.com/api-keys', findLabel: 'Where to find the key', hook: '/hooks/email/resend/' },
    sendgrid: { kind: 'Email', brings: 'Test sends, authenticated domains, bounces and complaints.', find: 'https://app.sendgrid.com/settings/api_keys', findLabel: 'Where to find the key', hook: '/hooks/email/sendgrid/' },
    twilio: { kind: 'SMS', brings: 'Test texts, and STOP and HELP replies as consent and suppression entries.', find: 'https://console.twilio.com/', findLabel: 'Where to find the SID and token', hook: '/hooks/twilio/' },
    ga4: { kind: 'Web analytics', brings: 'Sessions, page views and conversions by day and source.', find: 'https://support.google.com/analytics/answer/9304153', findLabel: 'How to create a property and service account', hook: null },
    meta: { kind: 'Ads', brings: 'Spend, reach and results by campaign and day, so agents can move budget.', comingNext: true },
    googleads: { kind: 'Ads', brings: 'Spend, clicks and conversions by campaign and day, so agents can move budget.', comingNext: true }
  };
  var ORDER = ['shopify', 'resend', 'sendgrid', 'twilio', 'ga4', 'meta', 'googleads'];
  var SAMPLE_PROVIDERS = [
    { id: 'shopify', name: 'Shopify', fields: [] }, { id: 'resend', name: 'Resend (email)', fields: [] },
    { id: 'sendgrid', name: 'SendGrid (email)', fields: [] }, { id: 'twilio', name: 'Twilio SMS', fields: [] },
    { id: 'ga4', name: 'Google Analytics 4', fields: [] }, { id: 'meta', name: 'Meta Ads', fields: [] }, { id: 'googleads', name: 'Google Ads', fields: [] }
  ];

  function ConnectForm(p) {
    var React = R(), Ui = U();
    var st = React.useState({}), vals = st[0], setVals = st[1];
    var bs = React.useState(false), busy = bs[0], setBusy = bs[1];
    var es = React.useState(''), err = es[0], setErr = es[1];
    var prov = p.provider, info = PROVIDER_INFO[prov.id] || {};
    function submit(ev) {
      ev.preventDefault();
      var creds = vals;
      setVals({}); setBusy(true); setErr(''); // secrets leave component state the moment they are sent
      p.api.post('/api/connections/' + encodeURIComponent(prov.id), { credentials: creds, config: {} }).then(function (row) {
        setBusy(false);
        if (row && row.status === 'connected') p.onSaved(row);
        else setErr((row && row.last_error) || 'That did not verify. Check the details and try again.');
      }, function (e) { setBusy(false); setErr(esc(e)); });
    }
    return html`<form className="sd-form" onSubmit=${submit} autoComplete="off">
      ${prov.fields.map(function (f) {
        var id = 'sd-c-' + prov.id + '-' + f.key, long = /json/i.test(f.key);
        return html`<${Ui.Field} key=${f.key} id=${id} label=${f.label} hint=${f.help}>
          ${long ? html`<textarea id=${id} className="k-input k-textarea sd-mono" rows="4" autoComplete="off" spellCheck="false" value=${vals[f.key] || ''}
              onChange=${function (e) { var v = e.target.value; setVals(function (o) { var n = Object.assign({}, o); n[f.key] = v; return n; }); }}></textarea>`
          : html`<input id=${id} className="k-input" type=${f.secret ? 'password' : 'text'} autoComplete=${f.secret ? 'new-password' : 'off'} spellCheck="false"
              value=${vals[f.key] || ''} onChange=${function (e) { var v = e.target.value; setVals(function (o) { var n = Object.assign({}, o); n[f.key] = v; return n; }); }} />`}
        <//>`;
      })}
      ${info.find ? html`<p className="k-hint"><a href=${info.find} target="_blank" rel="noopener noreferrer">${info.findLabel || 'Where to find these'}</a></p>` : null}
      <${Err} text=${err} />
      <div className="sd-actions">
        <${Ui.Button} type="submit" kind="primary" busy=${busy}>${busy ? 'Checking…' : 'Save and check'}<//>
        <${Ui.Button} kind="ghost" onClick=${p.onCancel} disabled=${busy}>Cancel<//>
      </div>
      <p className="k-hint">Sent straight to the backend and kept encrypted. It is never shown again, only a short hint.</p>
    </form>`;
  }

  function ConnCard(p) {
    var React = R(), Ui = U();
    var prov = p.provider, info = PROVIDER_INFO[prov.id] || prov.info || {}, c = p.conn, sample = p.sample;
    var os = React.useState(false), open = os[0], setOpen = os[1];
    var ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    var bs = React.useState(''), busy = bs[0], setBusy = bs[1];
    var cs = React.useState(false), confirm = cs[0], setConfirm = cs[1];
    var coming = !!(info.comingNext || prov.comingNext);
    var connected = sample ? !!p.sampleLine : (c && c.status === 'connected');
    var failed = !sample && c && c.status === 'error';
    var hookBase = info.hook ? apiBase() + info.hook + (p.workspaceId || '') : null;

    function act(kind) {
      setBusy(kind); setMsg('');
      var path = '/api/connections/' + encodeURIComponent(c.id) + '/' + kind;
      p.api.post(path).then(function (r) {
        setBusy('');
        if (kind === 'sync') {
          var cn = r && r.counts ? Object.keys(r.counts).map(function (k) { return n0(r.counts[k]) + ' ' + k; }).join(', ') : '';
          setMsg(r && r.last_error ? 'Sync failed: ' + r.last_error : 'Synced' + (cn ? ': ' + cn + '.' : '.'));
        } else setMsg(r && r.status === 'connected' ? 'Connection works.' : 'Test failed: ' + ((r && r.last_error) || 'unknown error'));
        p.reload();
      }, function (e) { setBusy(''); setMsg(esc(e)); });
    }
    function remove() {
      setBusy('del');
      p.api.del('/api/connections/' + encodeURIComponent(c.id)).then(function () { setBusy(''); setConfirm(false); p.reload(); },
        function (e) { setBusy(''); setConfirm(false); setMsg(esc(e)); });
    }
    var tone = coming ? 'neutral' : connected ? 'good' : failed ? 'warn' : 'neutral';
    var label = coming ? 'Coming next' : connected ? (sample ? 'Connected (sample)' : 'Connected') : failed ? 'Needs attention' : 'Not connected';
    return html`<li className="sd-conn" data-provider=${prov.id}>
      <div className="sd-conn-top">
        <div><p className="sd-conn-name">${prov.name}</p><p className="sd-conn-kind">${info.kind || ''}</p></div>
        <${Ui.StatusPill} tone=${tone}>${label}<//>
      </div>
      <p className="sd-conn-brings">${info.brings || ''}</p>
      ${sample && p.sampleLine ? html`<p className="sd-conn-meta">${p.sampleLine}</p>` : null}
      ${!sample && c ? html`<p className="sd-conn-meta">${c.hint ? html`<span>${c.hint}</span>` : null}
        <span>Last sync ${ago(c.last_sync_at)}</span></p>` : null}
      ${failed && c.last_error ? html`<p className="sd-err">${c.last_error}</p>` : null}
      ${msg ? html`<p className="sd-note" role="status">${msg}</p>` : null}
      ${!coming ? html`<div className="sd-actions">
        ${sample ? html`${connected ? html`<${Ui.Button} size="sm" disabled=${true} title="Sample workspace">Test<//><${Ui.Button} size="sm" disabled=${true} title="Sample workspace">Sync now<//>
            <${Ui.Button} size="sm" disabled=${true} title="Sample workspace">Disconnect<//>` : html`<${Ui.Button} size="sm" disabled=${true} title="Sample workspace">Connect<//>`}<span className="sd-tag">Sample</span>`
        : c ? html`${confirm ? html`<${Ui.InlineConfirm} id=${'sd-del-' + prov.id} tone="crit" message=${'Disconnect ' + prov.name + '? Credentials are deleted; imported data stays.'} confirmLabel="Disconnect" busy=${busy === 'del'}
              onConfirm=${remove} onCancel=${function () { setConfirm(false); }} />`
          : html`<${Ui.Button} size="sm" busy=${busy === 'test'} onClick=${function () { act('test'); }}>Test<//>
            <${Ui.Button} size="sm" busy=${busy === 'sync'} onClick=${function () { act('sync'); }}>Sync now<//>
            <${Ui.Button} size="sm" kind="ghost" onClick=${function () { setOpen(!open); }}>${open ? 'Close' : 'Replace credentials'}<//>
            <${Ui.Button} size="sm" kind="ghost" onClick=${function () { setConfirm(true); }}>Disconnect<//>`}`
        : html`<${Ui.Button} size="sm" kind="primary" onClick=${function () { setOpen(!open); }} aria-expanded=${open ? 'true' : 'false'}>${open ? 'Close' : 'Connect ' + prov.name}<//>`}
      </div>` : null}
      ${!sample && !coming && open ? html`<${ConnectForm} provider=${prov} api=${p.api} onCancel=${function () { setOpen(false); }}
        onSaved=${function () { setOpen(false); setMsg('Connected. Sync now to bring data in.'); p.reload(); }} />` : null}
      ${hookBase && !sample && c ? html`<${Copy} id=${'sd-hook-' + prov.id} label="Webhook URL" value=${hookBase}
        hint=${prov.id === 'twilio' ? 'Paste this as the messaging webhook so STOP and HELP replies reach consent.' : 'Paste this where ' + prov.name + ' asks for a webhook, so bounces and complaints become suppressions.'} />` : null}
    </li>`;
  }

  function SampleSources(facts) {
    var f = facts || { customers: 6000, orders: 0, sms: 0 };
    return {
      shopify: n0(f.customers) + ' customers and ' + n0(f.orders) + ' orders. Synced 4 min ago.',
      resend: 'Sending domain fernway.example verified. Last event 2 min ago.',
      twilio: n0(f.sms) + ' customers opted in to SMS. Last event 11 min ago.'
    };
  }

  function Connections(p) {
    var React = R(), ws = p.workspace, api = p.api, sample = isSample(ws);
    var facts = useSampleFacts(ws), lines = sample ? SampleSources(facts) : {};
    var provs = useLoad(function () { return sample ? null : api.get('/api/providers'); }, [ws.id, ws.kind]);
    var conns = useLoad(function () { return sample ? null : api.get('/api/connections'); }, [ws.id, ws.kind]);
    var list = sample ? SAMPLE_PROVIDERS : (provs.data || []).filter(function (x) { return x.id !== 'demo'; });
    list = list.slice().sort(function (a, b) { var i = ORDER.indexOf(a.id), j = ORDER.indexOf(b.id); return (i < 0 ? 99 : i) - (j < 0 ? 99 : j); });
    // Channels that are planned but not connected (MC.data.CHANNELS_NEXT, Phase 4 lane C): listed as coming next.
    list = list.concat(((MC.data && MC.data.CHANNELS_NEXT) || []).map(function (c) {
      return { id: 'ch-' + c.id, name: c.label, fields: [], comingNext: true, info: { kind: c.kind, brings: c.brings, comingNext: true } };
    }));
    var by = {}; (conns.data || []).forEach(function (c) { by[c.provider] = c; });
    var live = (conns.data || []).filter(function (c) { return c.status === 'connected'; }).length;
    var lead = sample ? 'Fernway’s store, email and SMS are connected as sample sources.'
      : live ? live + (live === 1 ? ' tool is' : ' tools are') + ' connected. Agents use them as soon as data lands.'
      : 'Connect your store and a sender. Agents plan around what you connect.';
    return html`<div className="sd" data-section="connections">
      <${Head} id="sd-connections-h" title="Connections" lead=${lead} />
      ${sample ? html`<${SampleNote} />` : null}
      ${MC.ui && MC.ui.ConnectionHealth ? html`<${MC.ui.ConnectionHealth} workspace=${ws} api=${api} />` : null}   ${/* Phase 7 N3: status word, reason, freshness, schema drift */''}
      ${!sample && (provs.loading || conns.loading) ? html`<${Wake} api=${api} />` : null}
      <${Err} text=${provs.error || conns.error} />
      ${!sample && !live && !conns.loading && !conns.error ? html`<p className="sd-agent">Start with your store: agents find your customers and products there, then ask you only for decisions.</p>` : null}
      <ul className="sd-conn-list">
        ${list.map(function (pr) {
          return html`<${ConnCard} key=${pr.id} provider=${pr} conn=${by[pr.id]} api=${api} sample=${sample} workspaceId=${ws.id}
            sampleLine=${lines[pr.id]} reload=${conns.reload} />`;
        })}
      </ul>
    </div>`;
  }

  /* =====================================================================================
     Data
     ===================================================================================== */
  // Minimal RFC 4180 parser: quotes, escaped quotes, CRLF, embedded newlines.
  function parseCsv(text) {
    var rows = [], row = [], cell = '', q = false, i = 0, c;
    text = String(text || '').replace(/^﻿/, '');
    for (; i < text.length; i++) {
      c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(function (x) { return x !== ''; })) rows.push(row); row = []; }
      else cell += c;
    }
    row.push(cell); if (row.some(function (x) { return x !== ''; })) rows.push(row);
    return rows;
  }
  function guess(headers, re) { for (var i = 0; i < headers.length; i++) if (re.test(headers[i])) return headers[i]; return ''; }

  function Importer(p) {
    var React = R(), Ui = U();
    var fs = React.useState(null), file = fs[0], setFile = fs[1];
    var ms = React.useState({ email: '', phone: '' }), map = ms[0], setMap = ms[1];
    var cs = React.useState({ email: false, sms: false }), consent = cs[0], setConsent = cs[1];
    var ps = React.useState(''), progress = ps[0], setProgress = ps[1];
    var es = React.useState(''), err = es[0], setErr = es[1];
    var rs = React.useState(null), result = rs[0], setResult = rs[1];
    var bs = React.useState(false), busy = bs[0], setBusy = bs[1];
    function pick(ev) {
      var f = ev.target.files && ev.target.files[0]; setResult(null); setErr('');
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        var rows = parseCsv(rd.result);
        if (rows.length < 2) { setErr('That file has no customer rows.'); setFile(null); return; }
        var h = rows[0].map(function (x) { return String(x).trim(); });
        setFile({ name: f.name, headers: h, rows: rows.slice(1) });
        setMap({ email: guess(h, /e-?mail/i), phone: guess(h, /phone|mobile|cell|sms/i) });
      };
      rd.onerror = function () { setErr('Could not read that file.'); };
      rd.readAsText(f);
    }
    function run() {
      if (!file || busy) return;
      if (!map.email && !map.phone) { setErr('Choose which column holds email or phone.'); return; }
      var hi = file.headers, rows = file.rows.map(function (r) {
        var o = {};
        hi.forEach(function (h, i) {
          var v = r[i] == null ? '' : String(r[i]).trim();
          if (h === map.email) o.email = v; else if (h === map.phone) o.phone = v; else if (h && v !== '') o[h] = v;
        });
        return o;
      });
      var cons = {}; if (consent.email) cons.email = 'subscribed'; if (consent.sms) cons.sms = 'subscribed';
      var tot = { created: 0, updated: 0, skipped: 0 }, CH = 1000, at = 0;
      setBusy(true); setErr(''); setResult(null);
      (function next() {
        if (at >= rows.length) { setBusy(false); setProgress(''); setResult(tot); p.onDone(); return; }
        var chunk = rows.slice(at, at + CH);
        setProgress('Importing ' + n0(Math.min(at + CH, rows.length)) + ' of ' + n0(rows.length) + '…');
        p.api.post('/api/profiles/import', { rows: chunk, consent: cons }).then(function (r) {
          tot.created += r.created || 0; tot.updated += r.updated || 0; tot.skipped += r.skipped || 0; at += CH; next();
        }, function (e) { setBusy(false); setProgress(''); setErr(esc(e) + ' (' + n0(at) + ' rows were imported before this stopped.)'); p.onDone(); });
      })();
    }
    var opts = file ? [{ value: '', label: 'None' }].concat(file.headers.filter(Boolean).map(function (h) { return { value: h, label: h }; })) : [];
    return html`<div className="sd-import">
      <div className="sd-file"><label className="k-label" htmlFor="sd-csv">Customer file (CSV)</label>
        <input id="sd-csv" type="file" accept=".csv,text/csv" onChange=${pick} disabled=${busy || p.disabled} /></div>
      ${file ? html`<div className="sd-map">
        <p className="sd-note">${file.name}: ${n0(file.rows.length)} rows, ${file.headers.length} columns. Other columns come in as attributes.</p>
        <div className="sd-row2">
          <${Ui.Field} id="sd-map-email" label="Email column"><${Ui.Select} id="sd-map-email" options=${opts} value=${map.email} onChange=${function (v) { setMap(Object.assign({}, map, { email: v })); }} /><//>
          <${Ui.Field} id="sd-map-phone" label="Phone column"><${Ui.Select} id="sd-map-phone" options=${opts} value=${map.phone} onChange=${function (v) { setMap(Object.assign({}, map, { phone: v })); }} /><//>
        </div>
        <fieldset className="sd-consent"><legend className="k-label">Do these people have your permission?</legend>
          <${Ui.Checkbox} id="sd-cons-email" label="They agreed to marketing email" checked=${consent.email} onChange=${function (v) { setConsent(Object.assign({}, consent, { email: v })); }} />
          <${Ui.Checkbox} id="sd-cons-sms" label="They agreed to marketing SMS" checked=${consent.sms} onChange=${function (v) { setConsent(Object.assign({}, consent, { sms: v })); }} />
          <p className="k-hint">Leave a box off if you are not sure. Without consent, agents cannot message them on that channel.</p>
        </fieldset>
        <div className="sd-actions"><${Ui.Button} kind="primary" onClick=${run} busy=${busy}>Import ${n0(file.rows.length)} customers<//></div>
      </div>` : null}
      ${progress ? html`<p className="sd-note" role="status">${progress}</p>` : null}
      <${Err} text=${err} />
      ${result ? html`<p className="sd-ok" role="status">Imported: ${n0(result.created)} new, ${n0(result.updated)} updated, ${n0(result.skipped)} skipped (no email or phone).</p>` : null}
    </div>`;
  }

  function ProfileSearch(p) {
    var React = R(), Ui = U();
    var qs = React.useState(''), q = qs[0], setQ = qs[1];
    var rs = React.useState({ items: [], next: null, ran: false }), res = rs[0], setRes = rs[1];
    var es = React.useState(''), err = es[0], setErr = es[1];
    var bs = React.useState(false), busy = bs[0], setBusy = bs[1];
    function load(cursor, append) {
      setBusy(true); setErr('');
      var path = '/api/profiles?limit=25' + (q.trim() ? '&q=' + encodeURIComponent(q.trim()) : '') + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
      p.api.get(path).then(function (r) {
        setBusy(false);
        setRes({ items: (append ? res.items : []).concat(r.items || []), next: r.next_cursor || null, ran: true });
      }, function (e) { setBusy(false); setErr(esc(e)); });
    }
    function chs(c) { return c && typeof c === 'object' ? Object.keys(c).map(function (k) { return k + ': ' + c[k]; }).join(', ') : ''; }
    var cols = [
      { key: 'email', label: 'Email', render: function (r) { return r.email || '–'; } },
      { key: 'phone', label: 'Phone', render: function (r) { return r.phone || '–'; } },
      { key: 'attrs', label: 'Attributes', render: function (r) { var a = r.attrs || {}; var k = Object.keys(a).slice(0, 3); return k.length ? k.map(function (x) { return x + ': ' + a[x]; }).join(', ') : '–'; } },
      { key: 'consent', label: 'Consent', render: function (r) { return chs(r.consent) || 'none recorded'; } }
    ];
    return html`<div className="sd-search">
      <form className="sd-inline" onSubmit=${function (e) { e.preventDefault(); load(null, false); }} role="search">
        <label className="k-label sd-vh" htmlFor="sd-q">Search customers</label>
        <input id="sd-q" className="k-input" type="search" placeholder="Email, phone or attribute" value=${q} onChange=${function (e) { setQ(e.target.value); }} disabled=${p.disabled} />
        <${Ui.Button} type="submit" busy=${busy} disabled=${p.disabled}>Search<//>
      </form>
      <${Err} text=${err} />
      ${res.ran ? html`<${Tbl} id="sd-profiles" label="Customers" columns=${cols} rows=${res.items} rowKey="id" pageSize=${25} empty="No customers match." />
        ${res.next ? html`<div className="sd-actions"><${Ui.Button} size="sm" busy=${busy} onClick=${function () { load(res.next, true); }}>Load more<//></div>` : null}` : null}
    </div>`;
  }

  var FLOW_HINTS = [
    { re: /checkout|cart/i, goal: 'Win back customers who start checkout but do not buy, within 3 days, without discounting more than 10%', ask: 'Set a goal for abandoned checkouts?' },
    { re: /signup|sign_up|customer_created|customers_create|registered/i, goal: 'Welcome every new customer with a first purchase offer, without discounting more than 10%', ask: 'Set a welcome goal?' },
    { re: /browse|product_view|view_item/i, goal: 'Bring back people who viewed a product but did not buy within a week, without discounting more than 10%', ask: 'Set a goal for browsers?' }
  ];
  function flowNote(events) {
    for (var i = 0; i < FLOW_HINTS.length; i++) {
      for (var j = 0; j < events.length; j++) if (FLOW_HINTS[i].re.test(events[j].type) && events[j].count > 0) return { event: events[j].type, hint: FLOW_HINTS[i] };
    }
    return null;
  }

  function sampleData(f) {
    var o = f.orders;
    return {
      sources: [
        { id: 'shopify', source: 'Shopify', rows: f.customers + o, last: '4 min ago', note: 'Customers and orders' },
        { id: 'resend', source: 'Resend', rows: Math.round(f.email * 3.1), last: '2 min ago', note: 'Email delivery events' },
        { id: 'twilio', source: 'Twilio', rows: Math.round(f.sms * 1.4), last: '11 min ago', note: 'SMS delivery and replies' }
      ],
      events: [
        { type: 'product_viewed', count: f.visits, last: '1 min ago' },
        { type: 'checkout_started', count: Math.round(o * 0.6), last: '3 min ago' },
        { type: 'order_placed', count: o, last: '4 min ago' },
        { type: 'email_delivered', count: Math.round(f.email * 3.1), last: '2 min ago' },
        { type: 'sms_delivered', count: Math.round(f.sms * 1.4), last: '11 min ago' }
      ],
      attributes: [
        { key: 'first_name', count: f.customers }, { key: 'tier', count: Math.round(f.customers * 0.8) }, { key: 'last_order_at', count: Math.round(f.customers * 0.7) }
      ],
      counts: { profiles: f.customers, orders: o, events: f.visits + Math.round(o * 1.6) }
    };
  }

  function Data(p) {
    var React = R(), Ui = U(), ws = p.workspace, api = p.api, sample = isSample(ws);
    var facts = useSampleFacts(ws);
    var sum = useLoad(function () { return sample ? null : api.get('/api/summary'); }, [ws.id, ws.kind]);
    var sch = useLoad(function () { return sample ? null : api.get('/api/schema'); }, [ws.id, ws.kind]);
    var sd = sample && facts ? sampleData(facts) : null;
    var counts = sample ? sd.counts : (sum.data && sum.data.counts) || { profiles: 0, orders: 0, events: 0 };
    var events = sample ? sd.events.map(function (e) { return { type: e.type, count: e.count, last: e.last }; })
      : ((sch.data && sch.data.events) || []).map(function (e) { return { type: e.type, count: e.count, last: ago(e.last_at) }; });
    var attrs = sample ? sd.attributes : (sch.data && sch.data.attributes) || [];
    var sources = sample ? sd.sources : ((sum.data && sum.data.freshness && sum.data.freshness.sources) || []).map(function (s) {
      return { id: s.source + s.kind, source: s.source, rows: s.n, last: ago(s.last_at), note: s.kind };
    });
    var note = flowNote(events);
    var loading = !sample && (sum.loading || sch.loading);
    var lead = sample ? n0(counts.profiles) + ' sample customers and ' + n0(counts.orders) + ' orders feed the agents.'
      : counts.profiles || counts.orders ? n0(counts.profiles) + ' customers, ' + n0(counts.orders) + ' orders and ' + n0(counts.events) + ' events.'
      : 'No data yet. Connect your store or import a customer file and agents start from there.';
    var evCols = [
      { key: 'type', label: 'Event', render: function (r) { return html`<span className="sd-mono">${r.type}</span>`; } },
      { key: 'count', label: 'Count', align: 'right', render: function (r) { return n0(r.count); }, sortValue: function (r) { return r.count; }, sort: true },
      { key: 'last', label: 'Last seen' },
      { key: 'used', label: 'Used by', render: function (r) { return 'No flow yet'; } }
    ];
    var srcCols = [
      { key: 'source', label: 'Source' }, { key: 'note', label: 'Brings' },
      { key: 'rows', label: 'Rows', align: 'right', render: function (r) { return n0(r.rows); } }, { key: 'last', label: 'Last data' }
    ];
    return html`<div className="sd" data-section="data">
      <${Head} id="sd-data-h" title="Data" lead=${lead} />
      ${sample ? html`<${SampleNote} />` : null}
      ${loading ? html`<${Wake} api=${api} />` : null}
      <${Err} text=${sum.error || sch.error} />
      ${note ? html`<div className="sd-agent" id="sd-agent-note"><p><strong>${note.event}</strong> arrives, but no flow uses it yet. ${note.hint.ask}</p>
        <div className="sd-actions"><${Ui.Button} kind="primary" size="sm" onClick=${function () { openGoal(note.hint.goal); }}>Set this goal<//></div></div>` : null}
      <${Block} id="sd-sources-h" title="Sources and freshness">
        <${Tbl} id="sd-sources" label="Sources" columns=${srcCols} rows=${sources} rowKey="id" empty="No sources yet. Connect a tool in Connections." />
      <//>
      <${Block} id="sd-events-h" title="Events" lead="What your tools report, and whether a flow uses it.">
        <${Tbl} id="sd-events" label="Event types" columns=${evCols} rows=${events} rowKey="type" empty="No events yet." />
      <//>
      <${Ui.Details} summary="Customer attributes">
        <ul className="sd-attrs">${attrs.map(function (a) { return html`<li key=${a.key}><span className="sd-mono">${a.key}</span><span className="num">${n0(a.count)} customers</span></li>`; })}
          ${attrs.length ? null : html`<li>No attributes yet.</li>`}</ul>
      <//>
      <${Block} id="sd-people-h" title="Customers" lead=${sample ? 'Search is available in your own workspace.' : 'Find a customer by email, phone or attribute.'}>
        <${ProfileSearch} api=${api} disabled=${sample} />
      <//>
      <${Block} id="sd-import-h" title="Import customers" lead="Upload a CSV. It stays in your browser until you press Import.">
        <${Importer} api=${api} disabled=${sample} onDone=${function () { sum.reload(); sch.reload(); }} />
      <//>
    </div>`;
  }

  /* =====================================================================================
     Compliance and sending
     ===================================================================================== */
  var DEFAULT_TOPICS = [
    { id: 'offers', label: 'Offers and sales', description: 'Discounts, early access and seasonal sales', default: true },
    { id: 'new', label: 'New arrivals', description: 'New products and restocks', default: true },
    { id: 'stories', label: 'Stories and guides', description: 'Trip reports and gear advice', default: false }
  ];
  var CH_LABEL = { email: 'Email', sms: 'SMS', push: 'Push' };

  function ConsentSummary(p) {
    var cols = [{ key: 'channel', label: 'Channel' },
      { key: 'subscribed', label: 'Opted in', align: 'right', render: function (r) { return n0(r.subscribed); } },
      { key: 'unsubscribed', label: 'Opted out', align: 'right', render: function (r) { return n0(r.unsubscribed); } },
      { key: 'suppressed', label: 'Suppressed', align: 'right', render: function (r) { return r.suppressed == null ? '–' : n0(r.suppressed); } }];
    return html`<${Tbl} id="sd-consent-sum" label="Consent by channel" columns=${cols} rows=${p.rows} rowKey="channel" empty="No consent records yet." />`;
  }

  function ConsentLog(p) {
    var React = R(), Ui = U();
    var as = React.useState(''), addr = as[0], setAddr = as[1];
    var rs = React.useState(null), rows = rs[0], setRows = rs[1];
    var es = React.useState(''), err = es[0], setErr = es[1];
    var bs = React.useState(false), busy = bs[0], setBusy = bs[1];
    function go(e) {
      e.preventDefault(); if (!addr.trim()) return;
      setBusy(true); setErr('');
      p.api.get('/api/consent?limit=100&address=' + encodeURIComponent(addr.trim())).then(function (r) { setBusy(false); setRows(r || []); },
        function (x) { setBusy(false); setErr(esc(x)); });
    }
    var cols = [{ key: 'at', label: 'When', render: function (r) { return ago(r.at); } }, { key: 'channel', label: 'Channel', render: function (r) { return CH_LABEL[r.channel] || r.channel; } },
      { key: 'status', label: 'Status' }, { key: 'source', label: 'Source' }];
    return html`<div>
      <form className="sd-inline" onSubmit=${go}>
        <label className="k-label sd-vh" htmlFor="sd-cl-addr">Email or phone</label>
        <input id="sd-cl-addr" className="k-input" placeholder="Email or phone" value=${addr} onChange=${function (e) { setAddr(e.target.value); }} disabled=${p.disabled} />
        <${Ui.Button} type="submit" busy=${busy} disabled=${p.disabled}>Show history<//>
      </form>
      <${Err} text=${err} />
      ${rows ? html`<${Tbl} id="sd-consent-log" label="Consent history" columns=${cols} rows=${rows} rowKey="id" empty="No consent history for that address." />` : null}
    </div>`;
  }

  function Suppressions(p) {
    var React = R(), Ui = U();
    var ch = useLoad(function () { return p.sample ? null : p.api.get('/api/suppressions'); }, [p.wsId]);
    var fs = React.useState({ channel: 'email', address: '', reason: '' }), f = fs[0], setF = fs[1];
    var es = React.useState(''), err = es[0], setErr = es[1];
    var bs = React.useState(''), busy = bs[0], setBusy = bs[1];
    function add(e) {
      e.preventDefault(); if (!f.address.trim()) return;
      setBusy('add'); setErr('');
      p.api.post('/api/suppressions', { channel: f.channel, address: f.address.trim(), reason: f.reason.trim() || 'manual' }).then(function () {
        setBusy(''); setF({ channel: f.channel, address: '', reason: '' }); ch.reload(); p.onChange();
      }, function (x) { setBusy(''); setErr(esc(x)); });
    }
    function rm(r) {
      setBusy(r.channel + r.address); setErr('');
      p.api.del('/api/suppressions?channel=' + encodeURIComponent(r.channel) + '&address=' + encodeURIComponent(r.address)).then(function () { setBusy(''); ch.reload(); p.onChange(); },
        function (x) { setBusy(''); setErr(esc(x)); });
    }
    var cols = [{ key: 'address', label: 'Address' }, { key: 'channel', label: 'Channel', render: function (r) { return CH_LABEL[r.channel] || r.channel; } },
      { key: 'reason', label: 'Reason', render: function (r) { return r.reason || '–'; } }, { key: 'at', label: 'Added', render: function (r) { return ago(r.at); } },
      { key: 'rm', label: 'Remove', render: function (r) { return html`<${Ui.Button} size="sm" kind="ghost" busy=${busy === r.channel + r.address} onClick=${function () { rm(r); }} aria-label=${'Remove ' + r.address}>Remove<//>`; } }];
    var rows = (ch.data || []).map(function (r, i) { return Object.assign({ id: r.channel + '|' + r.address }, r); });
    return html`<div>
      <form className="sd-inline sd-inline--wrap" onSubmit=${add}>
        <${Ui.Select} id="sd-sup-ch" label="Channel" options=${[{ value: 'email', label: 'Email' }, { value: 'sms', label: 'SMS' }]} value=${f.channel} onChange=${function (v) { setF(Object.assign({}, f, { channel: v })); }} disabled=${p.sample} />
        <input id="sd-sup-addr" className="k-input" aria-label="Address to suppress" placeholder="Email or phone" value=${f.address} onChange=${function (e) { setF(Object.assign({}, f, { address: e.target.value })); }} disabled=${p.sample} />
        <input id="sd-sup-reason" className="k-input" aria-label="Reason" placeholder="Reason (optional)" value=${f.reason} onChange=${function (e) { setF(Object.assign({}, f, { reason: e.target.value })); }} disabled=${p.sample} />
        <${Ui.Button} type="submit" busy=${busy === 'add'} disabled=${p.sample}>Suppress<//>
      </form>
      <${Err} text=${err || ch.error} />
      ${p.sample ? html`<p className="sd-note">Sample customers who opted out are counted above. Addresses are not listed in the sample.</p>`
        : html`<${Tbl} id="sd-suppressions" label="Suppressions" columns=${cols} rows=${rows} rowKey="id" empty="Nobody is suppressed. STOP replies and bounces appear here." />`}
    </div>`;
  }

  function Dsar(p) {
    var React = R(), Ui = U();
    var es = React.useState(''), email = es[0], setEmail = es[1];
    var cs = React.useState(false), confirm = cs[0], setConfirm = cs[1];
    var ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    var er = React.useState(''), err = er[0], setErr = er[1];
    var bs = React.useState(''), busy = bs[0], setBusy = bs[1];
    function run(action) {
      setBusy(action); setErr(''); setMsg('');
      p.api.post('/api/dsar', { email: email.trim(), action: action }).then(function (r) {
        setBusy(''); setConfirm(false);
        if (action === 'export') {
          downloadText('customer-data-' + Date.now() + '.json', JSON.stringify(r, null, 2));
          setMsg('Exported ' + n0((r.profiles || []).length) + ' profile(s). The file was downloaded.');
        } else {
          var e = r.erased || {};
          setMsg('Erased ' + n0(e.profiles) + ' profile(s) and ' + n0((e.events || 0) + (e.orders || 0) + (e.sends || 0) + (e.consent_log || 0)) + ' related records. They stay on the do-not-contact list.');
        }
        p.onChange();
      }, function (x) { setBusy(''); setConfirm(false); setErr(esc(x)); });
    }
    var ok = /\S+@\S+/.test(email);
    return html`<div>
      <${Ui.Field} id="sd-dsar-email" label="Customer email"><input id="sd-dsar-email" className="k-input" type="email" autoComplete="off" value=${email}
        onChange=${function (e) { setEmail(e.target.value); setConfirm(false); }} disabled=${p.sample} placeholder="name@example.com" /><//>
      ${confirm ? html`<${Ui.InlineConfirm} id="sd-dsar-confirm" tone="crit" message=${'Erase everything for ' + email.trim() + '? This cannot be undone.'} confirmLabel="Erase" busy=${busy === 'erase'}
          onConfirm=${function () { run('erase'); }} onCancel=${function () { setConfirm(false); }} />`
        : html`<div className="sd-actions"><${Ui.Button} disabled=${p.sample || !ok} busy=${busy === 'export'} onClick=${function () { run('export'); }}>Export their data<//>
          <${Ui.Button} kind="danger" disabled=${p.sample || !ok} onClick=${function () { setConfirm(true); }}>Erase their data<//></div>`}
      ${msg ? html`<p className="sd-ok" role="status">${msg}</p>` : null}<${Err} text=${err} />
    </div>`;
  }

  function Legal(p) {
    var React = R(), Ui = U();
    var ws = p.workspace, api = p.api;
    var cur = useLoad(function () { return p.sample ? null : api.get('/api/workspace'); }, [ws.id]);
    var s = (cur.data && cur.data.settings) || {};
    var st = React.useState(null), f = st[0], setF = st[1];
    var ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    var er = React.useState(''), err = er[0], setErr = er[1];
    var bz = React.useState(false), busy = bz[0], setBusy = bz[1];
    var v = f || { legalFooter: s.legalFooter || '', postalAddress: s.postalAddress || '' };
    if (p.sample) v = { legalFooter: 'Fernway Outfitters. You are receiving this because you bought from us or signed up.', postalAddress: '200 Fern Street, Portland, OR 97201' };
    function save(e) {
      e.preventDefault(); setBusy(true); setErr(''); setMsg('');
      api.patch('/api/workspace', { settings: { legalFooter: v.legalFooter.trim(), postalAddress: v.postalAddress.trim() } }).then(function () { setBusy(false); setMsg('Saved.'); setF(null); cur.reload(); },
        function (x) { setBusy(false); setErr(esc(x)); });
    }
    return html`<form className="sd-form" onSubmit=${save}>
      <${Ui.Field} id="sd-legal-footer" label="Footer text" hint="Shown at the bottom of every marketing email."><textarea id="sd-legal-footer" className="k-input k-textarea" rows="3" maxLength="500"
        value=${v.legalFooter} disabled=${p.sample} onChange=${function (e) { setF(Object.assign({}, v, { legalFooter: e.target.value })); }}></textarea><//>
      <${Ui.Field} id="sd-legal-addr" label="Postal address" hint="Required in marketing email by CAN-SPAM and similar laws."><textarea id="sd-legal-addr" className="k-input k-textarea" rows="2" maxLength="300"
        value=${v.postalAddress} disabled=${p.sample} onChange=${function (e) { setF(Object.assign({}, v, { postalAddress: e.target.value })); }}></textarea><//>
      <div className="sd-actions"><${Ui.Button} type="submit" kind="primary" busy=${busy} disabled=${p.sample || !f}>Save<//></div>
      ${msg ? html`<p className="sd-ok" role="status">${msg}</p>` : null}<${Err} text=${err} />
    </form>`;
  }

  function Topics(p) {
    var React = R(), Ui = U();
    var api = p.api;
    var cur = useLoad(function () { return p.sample ? null : api.get('/api/workspace'); }, [p.wsId]);
    var saved = p.sample ? DEFAULT_TOPICS : ((cur.data && cur.data.settings && cur.data.settings.preferenceTopics) || []);
    var st = React.useState(null), draft = st[0], setDraft = st[1];
    var ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    var er = React.useState(''), err = er[0], setErr = er[1];
    var bz = React.useState(false), busy = bz[0], setBusy = bz[1];
    var list = draft || saved;
    function upd(i, patch) { setDraft(list.map(function (t, k) { return k === i ? Object.assign({}, t, patch) : t; })); }
    function add() { setDraft(list.concat([{ id: 'topic-' + (list.length + 1) + '-' + Math.random().toString(36).slice(2, 6), label: '', description: '', default: true }])); }
    function save() {
      var clean = list.filter(function (t) { return t.label.trim(); }).map(function (t) {
        return { id: t.id, label: t.label.trim(), description: (t.description || '').trim(), default: !!t.default };
      });
      setBusy(true); setErr(''); setMsg('');
      api.patch('/api/workspace', { settings: { preferenceTopics: clean } }).then(function () { setBusy(false); setMsg('Saved.'); setDraft(null); cur.reload(); },
        function (x) { setBusy(false); setErr(esc(x)); });
    }
    return html`<div>
      <ul className="sd-topics">${list.map(function (t, i) {
        return html`<li key=${t.id} className="sd-topic">
          <input className="k-input" aria-label=${'Topic name ' + (i + 1)} placeholder="Topic name" value=${t.label} disabled=${p.sample} onChange=${function (e) { upd(i, { label: e.target.value }); }} />
          <input className="k-input" aria-label=${'Topic description ' + (i + 1)} placeholder="What people get" value=${t.description || ''} disabled=${p.sample} onChange=${function (e) { upd(i, { description: e.target.value }); }} />
          <${Ui.Checkbox} id=${'sd-topic-def-' + i} label="On by default" checked=${!!t.default} disabled=${p.sample} onChange=${function (v) { upd(i, { default: v }); }} />
          <${Ui.Button} size="sm" kind="ghost" disabled=${p.sample} onClick=${function () { setDraft(list.filter(function (x, k) { return k !== i; })); }} aria-label=${'Remove topic ' + (t.label || i + 1)}>Remove<//>
        </li>`;
      })}</ul>
      ${list.length || p.sample ? null : html`<p className="sd-note">No topics yet. Without topics, people can only unsubscribe from everything.</p>`}
      <div className="sd-actions"><${Ui.Button} size="sm" disabled=${p.sample} onClick=${add}>Add a topic<//>
        <${Ui.Button} kind="primary" size="sm" busy=${busy} disabled=${p.sample || !draft} onClick=${save}>Save topics<//></div>
      ${msg ? html`<p className="sd-ok" role="status">${msg}</p>` : null}<${Err} text=${err || cur.error} />
    </div>`;
  }

  function Domains(p) {
    var d = useLoad(function () { return p.sample ? null : p.api.get('/api/sending/domains'); }, [p.wsId]);
    var groups = p.sample ? [{ provider: 'resend', domains: [{ id: 'd1', name: 'fernway.example', verified: true, status: 'verified', records: [
      { record: 'SPF', type: 'TXT', name: 'send', value: 'v=spf1 include:amazonses.com ~all', status: 'verified' },
      { record: 'DKIM', type: 'TXT', name: 'resend._domainkey', value: 'p=MIGf…', status: 'verified' }] }] }] : (d.data || []);
    var flat = [];
    groups.forEach(function (g) { (g.domains || []).forEach(function (x) { flat.push({ g: g, d: x }); }); });
    function rec(x, re) { var r = (x.d.records || []).filter(function (y) { return re.test(y.record || ''); }); return r.length ? (r.every(function (y) { return /verif|valid|ok/i.test(y.status || ''); }) ? 'Verified' : 'Pending') : '–'; }
    if (!p.sample && d.loading) return html`<${Wake} api=${p.api} />`;
    return html`<div>
      <${Err} text=${d.error} />
      ${groups.filter(function (g) { return g.error; }).map(function (g) { return html`<p key=${g.provider} className="sd-err">${g.provider}: ${g.error}</p>`; })}
      ${flat.length ? html`<ul className="sd-domains">${flat.map(function (x) {
        return html`<li key=${x.g.provider + x.d.id} className="sd-domain"><div className="sd-domain-top"><span className="sd-conn-name">${x.d.name}</span>
          <span className=${cx('sd-badge', x.d.verified ? 'is-ok' : 'is-wait')}>${x.d.verified ? 'Verified' : 'Not verified yet'}</span></div>
          <p className="sd-conn-meta"><span>via ${x.g.provider}</span><span>SPF ${rec(x, /spf/i)}</span><span>DKIM ${rec(x, /dkim/i)}</span></p>
          ${(x.d.records || []).length ? html`<${U().Details} summary="DNS records">
            <ul className="sd-attrs">${x.d.records.map(function (r, i) { return html`<li key=${i}><span className="sd-mono">${r.type} ${r.name}</span><span className="sd-mono sd-val">${r.value}</span><span>${r.status}</span></li>`; })}</ul><//>` : null}</li>`;
      })}</ul>` : (d.error ? null : html`<p className="sd-note">No sending domain yet. Connect Resend or SendGrid in Connections, then add your domain there.</p>`)}
    </div>`;
  }

  function TestSend(p) {
    var React = R(), Ui = U();
    var fs = React.useState({ channel: 'email', to: '', subject: 'Test from Marketing Cloud', body: 'This is a test message.' }), f = fs[0], setF = fs[1];
    var ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    var er = React.useState(''), err = er[0], setErr = er[1];
    var bz = React.useState(false), busy = bz[0], setBusy = bz[1];
    function send(e) {
      e.preventDefault(); setMsg(''); setErr('');
      var to = f.to.trim().toLowerCase();
      var hit = (p.suppressions || []).filter(function (s) { return s.channel === f.channel && String(s.address).toLowerCase() === to; })[0];
      if (hit) { setErr('That address is suppressed (' + (hit.reason || 'no reason given') + '). Remove it from the list above to send.'); return; }
      setBusy(true);
      p.api.post('/api/send/test', { channel: f.channel, to: f.to.trim(), subject: f.subject, body: f.body }).then(function (r) {
        setBusy(false);
        if (r && r.ok) setMsg('Sent via ' + r.provider + '. Check the inbox.'); else setErr((r && r.error) || 'The send failed.');
      }, function (x) { setBusy(false); setErr(esc(x)); });
    }
    function set(k, v) { var o = Object.assign({}, f); o[k] = v; setF(o); }
    return html`<form className="sd-form" onSubmit=${send}>
      <div className="sd-row2">
        <${Ui.Field} id="sd-ts-ch" label="Channel"><${Ui.Select} id="sd-ts-ch" options=${[{ value: 'email', label: 'Email' }, { value: 'sms', label: 'SMS' }]} value=${f.channel} onChange=${function (v) { set('channel', v); }} disabled=${p.sample} /><//>
        <${Ui.Field} id="sd-ts-to" label=${f.channel === 'sms' ? 'Phone number' : 'Email address'} required=${true}><input id="sd-ts-to" className="k-input" value=${f.to} disabled=${p.sample} onChange=${function (e) { set('to', e.target.value); }} /><//>
      </div>
      ${f.channel === 'email' ? html`<${Ui.Field} id="sd-ts-subj" label="Subject"><input id="sd-ts-subj" className="k-input" value=${f.subject} disabled=${p.sample} onChange=${function (e) { set('subject', e.target.value); }} /><//>` : null}
      <${Ui.Field} id="sd-ts-body" label="Message"><textarea id="sd-ts-body" className="k-input k-textarea" rows="3" value=${f.body} disabled=${p.sample} onChange=${function (e) { set('body', e.target.value); }}></textarea><//>
      <div className="sd-actions"><${Ui.Button} type="submit" kind="primary" busy=${busy} disabled=${p.sample || !f.to.trim()}>Send test<//></div>
      ${msg ? html`<p className="sd-ok" role="status">${msg}</p>` : null}<${Err} text=${err} />
    </form>`;
  }

  /* ---------- sending mode: test (seed list) or live (owner only) ---------- */
  var SEED_MAX = 25;
  function parseSeed(text) {
    var seen = {}, ok = [], bad = [];
    String(text || '').split(/[\s,;]+/).forEach(function (raw) {
      var t = raw.trim(); if (!t) return;
      var em = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t), ph = /^\+?[\d()\-.]{7,20}$/.test(t) && t.replace(/\D/g, '').length >= 7;
      if (!em && !ph) { bad.push(t); return; }
      var k = em ? t.toLowerCase() : t.replace(/[^\d+]/g, '');
      if (!seen[k]) { seen[k] = 1; ok.push(k); }
    });
    return { list: ok, bad: bad };
  }
  function realConsentCounts() {
    var w = MC.store && MC.store.getState && MC.store.getState(), P = w && w.profiles, e = 0, m = 0;
    if (!P) return { email: 0, sms: 0 };
    for (var i = 0; i < P.n; i++) {
      if ((P.consent[i] & 1) && !(P.unsub[i] & 1)) e++;
      if ((P.consent[i] & 2) && !(P.unsub[i] & 2)) m++;
    }
    return { email: e, sms: m };
  }
  function SendingMode(p) {
    var React = R(), Ui = U(), sample = p.sample;
    var q = useLoad(function () { return sample ? null : p.api.get('/api/workspace'); }, [p.wsId, sample]);
    var cn = useLoad(function () { return sample ? null : p.api.get('/api/connections'); }, [p.wsId, sample]);
    var ts = React.useState(null), text = ts[0], setText = ts[1];
    var cs = React.useState(false), confirm = cs[0], setConfirm = cs[1];
    var bs = React.useState(''), busy = bs[0], setBusy = bs[1];
    var ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    var er = React.useState(''), err = er[0], setErr = er[1];
    var settings = (q.data && q.data.settings) || {};
    var saved = settings.seedList || [];
    var mode = sample ? 'sample' : (settings.sendMode === 'live' ? 'live' : 'test');
    var shown = text === null ? saved.join('\n') : text;
    var parsed = parseSeed(shown);
    var senders = (cn.data || []).filter(function (c) { return c.status === 'connected' && ['resend', 'sendgrid', 'twilio'].indexOf(c.provider) >= 0; });
    var isOwner = q.data && q.data.role === 'owner';
    var reason = sample ? '' : !q.data ? '' : !isOwner ? 'Only a workspace owner can switch to live sending.'
      : !cn.data ? '' : !senders.length ? 'Connect an email or SMS sender in Connections first.' : '';
    var counts = React.useMemo(function () { return sample ? { email: 0, sms: 0 } : realConsentCounts(); }, [sample, confirm]);
    function after() { try { if (MC.real && typeof MC.real.refreshSettings === 'function') MC.real.refreshSettings(); } catch (e) { /* bar refreshes on its next poll */ } }
    function patch(body, done) {
      setBusy(done); setErr(''); setMsg('');
      p.api.patch('/api/workspace', { settings: body }).then(function () {
        setBusy(''); setConfirm(false); q.reload(); after(); setMsg(done === 'seed' ? 'Saved. Test messages go to ' + n0(parsed.list.length) + ' address' + (parsed.list.length === 1 ? '' : 'es') + '.' : body.sendMode === 'live' ? 'Live sending is on.' : 'Back to test sending.');
        if (done === 'seed') setText(null);
      }, function (e) { setBusy(''); setConfirm(false); setErr(esc(e)); });
    }
    function saveSeed(ev) {
      ev.preventDefault();
      if (parsed.bad.length) { setErr('These are not an email or phone number: ' + parsed.bad.slice(0, 3).join(', ') + (parsed.bad.length > 3 ? ' and more' : '') + '.'); return; }
      if (parsed.list.length > SEED_MAX) { setErr('The test list holds up to ' + SEED_MAX + ' addresses.'); return; }
      patch({ seedList: parsed.list }, 'seed');
    }
    if (sample) return html`<div className="sd-mode" data-mode="sample"><p className="sd-mode-now"><strong>Sample: nothing is sent.</strong> Nothing here reaches a real person.</p>
      <${Ui.Field} id="sd-seed" label="Test addresses"><textarea id="sd-seed" className="k-input k-textarea" rows="3" disabled value="" placeholder="you@example.com"></textarea><//>
      <div className="sd-actions"><${Ui.Button} disabled=${true}>Switch to live sending<//></div></div>`;
    if (q.loading && !q.data) return html`<${Wake} api=${p.api} />`;
    var live = mode === 'live', over = parsed.list.length > SEED_MAX;
    return html`<div className="sd-mode" data-mode=${mode}>
      <p className="sd-mode-now">${live ? html`<strong>Live sending.</strong> Messages go to real customers who consented.`
        : html`<strong>Test sending.</strong> Messages go only to these addresses while you test.`}</p>
      <${Err} text=${q.error} />
      ${live ? null : html`<form className="sd-seed" onSubmit=${saveSeed} noValidate>
        <${Ui.Field} id="sd-seed" label="Test addresses" hint=${'One email or phone number per line, up to ' + SEED_MAX + '. ' + n0(parsed.list.length) + ' of ' + SEED_MAX + ' entered.'}>
          <textarea id="sd-seed" className="k-input k-textarea" rows="4" value=${shown} placeholder="you@example.com" spellCheck="false"
            onChange=${function (e) { setText(e.target.value); setErr(''); setMsg(''); }}></textarea><//>
        <div className="sd-actions"><${Ui.Button} type="submit" kind="primary" busy=${busy === 'seed'} disabled=${over || text === null}>Save test addresses<//></div>
      </form>`}
      ${live ? html`<div className="sd-actions">${confirm ? null : html`<${Ui.Button} onClick=${function () { patch({ sendMode: 'test' }, 'mode'); }} busy=${busy === 'mode'}>Switch back to test sending<//>`}</div>`
        : confirm ? html`<${Ui.InlineConfirm} id="sd-live-confirm" tone="crit" confirmLabel="Switch to live" busy=${busy === 'mode'}
            message=${'Messages will go to real customers who consented: about ' + n0(counts.email) + ' people with email consent, ' + n0(counts.sms) + ' with SMS.'}
            onConfirm=${function () { patch({ sendMode: 'live' }, 'mode'); }} onCancel=${function () { setConfirm(false); }} />`
        : html`<div className="sd-actions"><${Ui.Button} disabled=${!!reason || !q.data} onClick=${function () { setConfirm(true); }} aria-describedby=${reason ? 'sd-live-why' : null}>Switch to live sending<//></div>`}
      ${reason && !live ? html`<p className="sd-note" id="sd-live-why">${reason}</p>` : null}
      ${msg ? html`<p className="sd-ok" role="status">${msg}</p>` : null}<${Err} text=${err} />
    </div>`;
  }

  // P8-A: one body, two homes. part 'sending' (Settings, "Sending and domains"): sending mode, legal footer, domains, send a test, data
  // requests. part 'consent' (Audiences, "Consent and subscriptions"): consent by channel, ledger, history, suppressions, preference topics.
  function Compliance(p) {
    var React = R(), ws = p.workspace, api = p.api, sample = isSample(ws), part = p.part || 'sending', showC = part !== 'sending', showS = part !== 'consent';
    var facts = useSampleFacts(ws);
    var cons = useLoad(function () { return sample ? null : api.get('/api/consent?limit=500'); }, [ws.id, ws.kind]);
    var sup = useLoad(function () { return sample ? null : api.get('/api/suppressions'); }, [ws.id, ws.kind]);
    var rows;
    if (sample) {
      var f = facts || { email: 0, sms: 0, push: 0, unsub: { email: 0, sms: 0, push: 0 } };
      rows = ['email', 'sms', 'push'].map(function (c) { return { channel: CH_LABEL[c], subscribed: f[c], unsubscribed: f.unsub[c], suppressed: f.unsub[c] }; });
    } else {
      var seen = {}, agg = { email: { s: 0, u: 0 }, sms: { s: 0, u: 0 }, push: { s: 0, u: 0 } };
      (cons.data || []).forEach(function (r) { // newest first; the first entry per address and channel is its current status
        var k = r.channel + '|' + String(r.address).toLowerCase(); if (seen[k]) return; seen[k] = 1;
        var a = agg[r.channel]; if (!a) return;
        if (r.status === 'subscribed') a.s++; else if (r.status === 'unsubscribed') a.u++;
      });
      var sc = {}; (sup.data || []).forEach(function (r) { sc[r.channel] = (sc[r.channel] || 0) + 1; });
      rows = Object.keys(agg).map(function (c) { return { channel: CH_LABEL[c], subscribed: agg[c].s, unsubscribed: agg[c].u, suppressed: sc[c] || 0 }; });
    }
    var total = rows.reduce(function (n, r) { return n + r.subscribed; }, 0);
    var lead = sample ? 'Fernway’s sample customers have consent on file for each channel. Agents only message people who opted in.'
      : total ? 'Agents only message people who opted in and are not suppressed.'
      : 'No consent records yet. Import customers with their consent, and agents can message them.';
    var suppressions = sample ? [] : (sup.data || []);
    function refresh() { cons.reload(); sup.reload(); }
    var sendLead = 'How messages go out: sending mode, your legal footer, sending domains, test sends and data requests. Consent and subscriptions live in Audiences.';
    return html`<div className="sd" data-section=${showC && !showS ? 'consent' : 'compliance'}>
      <${Head} id=${showC && !showS ? 'sd-consent-h' : 'sd-compliance-h'} title=${showC && !showS ? 'Consent and subscriptions' : 'Sending and domains'} lead=${showC && !showS ? lead : sendLead} />
      ${showS && MC.ui && MC.ui.GoLiveEntry ? html`<div className="sd-golive"><${MC.ui.GoLiveEntry} /></div>` : null}
      ${sample ? html`<${SampleNote} />` : null}
      ${!sample && (cons.loading || sup.loading) ? html`<${Wake} api=${api} />` : null}
      <${Err} text=${cons.error || sup.error} />
      ${showS ? html`<${Block} id="sd-mode-h" title="Sending mode"><${SendingMode} api=${api} sample=${sample} wsId=${ws.id} /><//>` : null}
      ${showC ? html`<${Block} id="sd-cs-h" title="Consent by channel"><${ConsentSummary} rows=${rows} /><//>` : null}
      ${showC && MC.views && MC.views.ConsentLedger ? html`<${Block} id="sd-ledger-h" title="Consent ledger and preferences" lead="Who agreed, where it came from, and the proof."><${MC.views.ConsentLedger} /><//>` : null}
      ${showC ? html`<${Block} id="sd-ch-h" title="Consent history" lead="Look up when and how one person gave or withdrew consent."><${ConsentLog} api=${api} disabled=${sample} /><//>` : null}
      ${showC ? html`<${Block} id="sd-sup-h" title="Suppressions" lead="Addresses agents will never message. STOP replies, bounces and complaints land here on their own."><${Suppressions} api=${api} sample=${sample} wsId=${ws.id} onChange=${refresh} /><//>` : null}
      ${showS ? html`<${Block} id="sd-legal-h" title="Legal footer and address"><${Legal} workspace=${ws} api=${api} sample=${sample} /><//>` : null}
      ${showC ? html`<${Block} id="sd-topics-h" title="Preference topics" lead="What people can choose to hear about instead of leaving entirely."><${Topics} api=${api} sample=${sample} wsId=${ws.id} /><//>` : null}
      ${showS ? html`<${Block} id="sd-dom-h" title="Sending domains" lead="Email lands in the inbox only when SPF and DKIM are verified."><${Domains} api=${api} sample=${sample} wsId=${ws.id} /><//>` : null}
      ${showS ? html`<${Block} id="sd-ts-h" title="Send a test" lead="Check a real message arrives. Suppressed addresses are refused."><${TestSend} api=${api} sample=${sample} suppressions=${suppressions} /><//>` : null}
      ${showS ? html`<${Block} id="sd-dsar-h" title="Data requests" lead="Export or erase everything held about one person."><${Dsar} api=${api} sample=${sample} onChange=${refresh} /><//>` : null}
      ${sample ? html`<${SampleNote}>Writes are off in the sample workspace.<//>` : null}
    </div>`;
  }

  /* ---------- registration ---------- */
  var DEFS = [
    { id: 'connections', label: 'Connections', order: 30, Component: Connections },
    { id: 'data', label: 'Data', order: 40, Component: Data },
    { id: 'compliance', label: 'Sending and domains', order: 60, Component: Compliance }
  ];
  MC.settingsData = { sections: DEFS, parseCsv: parseCsv, parseSeed: parseSeed, Connections: Connections, Data: Data /* P8-D: the Data area reuses these two */,
    ConsentPanel: function (q) { return Compliance(Object.assign({}, q, { part: 'consent' })); } };   // P8-A: mounted by Audiences -> Consent and subscriptions
  function register() {
    if (MC.settings && typeof MC.settings.register === 'function') { DEFS.forEach(function (d) { MC.settings.register(d); }); return true; }
    return false;
  }
  if (!register()) {
    // settings.js loads later: it should call MC.settings.drainPending(), or we retry once the page is ready.
    MC.settingsPending = (MC.settingsPending || []).concat(DEFS);
    window.addEventListener('load', register);
  }
})();
