/* Marketing Cloud - Settings → Developers (Phase 7, lane N3): scoped API keys, outbound webhooks with a delivery log, and the inbound
   events API. Talks to server/src/devplatform.js (/api/keys, /api/webhooks) through MC.api. A key or a signing secret is shown once,
   in a box that says so, and is gone when the box is closed. The sample workspace has no backend: it shows the same page as a guide.
   js/views/settings.js calls MC.settingsDev.register(MC.settings). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var React = window.React, useState = React.useState, useEffect = React.useEffect, useCallback = React.useCallback;
  var SD = MC.settingsDev = MC.settingsDev || {};

  function html() { return MC.html.apply(null, arguments); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function U(n) { return MC.ui[n]; }
  function Btn(p) { return html`<${U('Button')} ...${p}>${p.children}<//>`; }
  function toast(t, tone) { try { MC.uiStore.addToast({ text: t, tone: tone || 'neutral' }); } catch (e) { /* no ui */ } }
  function when(iso) { try { return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return String(iso || ''); } }

  var SCOPES = [
    { id: 'read', text: 'Read data (profiles, events, orders, summary)' }, { id: 'events:write', text: 'Send events (POST /api/events)' },
    { id: 'profiles:write', text: 'Import profiles' }, { id: 'consent:write', text: 'Record consent and suppressions' }
  ];
  var EVENTS = [
    { id: 'event.tracked', text: 'An event was received' }, { id: 'consent.changed', text: 'Consent changed' }, { id: 'suppression.changed', text: 'Someone was suppressed or released' },
    { id: 'connection.changed', text: 'A connection changed' }, { id: 'send.completed', text: 'A send finished' }, { id: 'profiles.imported', text: 'Profiles were imported' },
    { id: 'audit.entry', text: 'Anything in the audit log' }
  ];

  function useLoad(fn, deps) {
    var st = useState({ loading: true, data: null, error: null }), s = st[0], set = st[1], tk = useState(0), t = tk[0], setT = tk[1];
    useEffect(function () {
      var live = true;
      Promise.resolve().then(fn).then(function (d) { if (live) set({ loading: false, data: d, error: null }); },
        function (e) { if (live) set({ loading: false, data: null, error: e && e.message ? e.message : 'That didn’t load.' }); });
      return function () { live = false; };
    }, (deps || []).concat([t]));
    return { loading: s.loading, data: s.data, error: s.error, reload: function () { setT(t + 1); } };
  }
  function Err(p) { return p.error ? html`<p className="st-err" role="alert">${p.error}</p>` : null; }

  // A secret, once. Copy it, then close the box; it can't be shown again.
  function Reveal(p) {
    var cs = useState(false), copied = cs[0], setCopied = cs[1];
    if (!p.value) return null;
    return html`<div className="dv-reveal" role="alert" id=${p.id}>
      <p className="dv-reveal-t"><strong>${p.title}</strong> It is shown once. Copy it now and keep it somewhere safe; if you lose it, make a new one.</p>
      <code className="dv-secret" tabIndex="0">${p.value}</code>
      <div className="dv-row">
        <${Btn} kind="secondary" size="sm" onClick=${function () { try { navigator.clipboard.writeText(p.value).then(function () { setCopied(true); }); } catch (e) { setCopied(false); } }}>${copied ? 'Copied' : 'Copy'}<//>
        <${Btn} kind="ghost" size="sm" onClick=${p.onClose}>I’ve saved it<//>
      </div>
      ${p.note ? html`<p className="st-quiet">${p.note}</p>` : null}
    </div>`;
  }
  function Checks(p) {
    return html`<fieldset className="dv-checks"><legend className="dv-legend">${p.legend}</legend>${p.options.map(function (o) {
      var on = p.value.indexOf(o.id) >= 0;
      return html`<label key=${o.id} className="dv-check"><input type="checkbox" checked=${on} onChange=${function () { p.onChange(on ? p.value.filter(function (x) { return x !== o.id; }) : p.value.concat([o.id])); }} /><span>${o.text}</span></label>`;
    })}</fieldset>`;
  }

  /* ---------------- API keys ---------------- */
  function Keys(p) {
    var api = p.api, q = useLoad(function () { return api.get('/api/keys'); }, [p.ws]);
    var ls = useState(''), label = ls[0], setLabel = ls[1], ss = useState(['read']), scopes = ss[0], setScopes = ss[1];
    var rv = useState(null), reveal = rv[0], setReveal = rv[1], bs = useState(false), busy = bs[0], setBusy = bs[1], es = useState(null), err = es[0], setErr = es[1];
    function create(e) {
      e.preventDefault(); setBusy(true); setErr(null);
      api.post('/api/keys', { label: label, scopes: scopes }).then(function (r) { setBusy(false); setLabel(''); setReveal({ value: r.key, title: 'New key “' + r.label + '”.' }); q.reload(); },
        function (x) { setBusy(false); setErr(x && x.message || 'Couldn’t make the key.'); });
    }
    function roll(k) {
      api.post('/api/keys/' + k.id + '/roll', { overlapHours: 24 }).then(function (r) { setReveal({ value: r.key, title: 'Replacement for “' + k.label + '”.', note: 'The old key keeps working until ' + when(r.old_key.expires_at) + ', so you can switch over without a gap.' }); q.reload(); },
        function (x) { toast(x && x.message || 'Couldn’t roll the key.', 'crit'); });
    }
    function revoke(k) { api.del('/api/keys/' + k.id).then(function () { toast('Revoked “' + k.label + '”.', 'good'); q.reload(); }, function (x) { toast(x && x.message || 'Couldn’t revoke.', 'crit'); }); }
    var list = q.data || [];
    return html`<div className="st-block" id="dv-keys">
      <h3 className="st-h3">API keys</h3>
      <p className="st-quiet">A key does only what its scopes allow. Use one per tool, so you can revoke one without touching the others.</p>
      <${Reveal} id="dv-key-reveal" value=${reveal && reveal.value} title=${reveal && reveal.title} note=${reveal && reveal.note} onClose=${function () { setReveal(null); }} />
      <${Err} error=${q.error || err} />
      ${list.length ? html`<div className="st-table-wrap"><table className="st-table"><thead><tr><th scope="col">Name</th><th scope="col">Key</th><th scope="col">Can</th><th scope="col">Last used</th><th scope="col">Status</th><th scope="col"><span className="k-sr">Actions</span></th></tr></thead>
        <tbody>${list.map(function (k) {
          var gone = k.status === 'revoked' || k.status === 'expired';
          return html`<tr key=${k.id}><td>${k.label}</td><td><code>${k.prefix}…</code></td><td className="st-wrap">${k.scopes.join(', ')}</td><td>${k.last_used_at ? when(k.last_used_at) : 'Never'}</td>
            <td>${k.status === 'rolling' ? 'Replaced; works until ' + when(k.expires_at) : k.status === 'active' ? 'Active' : k.status === 'revoked' ? 'Revoked ' + when(k.revoked_at) : 'Ended'}</td>
            <td className="dv-acts">${gone ? null : html`<${Btn} kind="ghost" size="sm" onClick=${function () { roll(k); }} disabled=${k.status === 'rolling'}>Roll<//><${Btn} kind="ghost" size="sm" onClick=${function () { revoke(k); }}>Revoke<//>`}</td></tr>`;
        })}</tbody></table></div>` : (q.loading ? html`<p className="st-quiet" role="status">Loading…</p>` : html`<p className="st-quiet">No keys yet.</p>`)}
      <form className="dv-form" onSubmit=${create}>
        <div className="dv-field"><label htmlFor="dv-key-label">Name</label><input id="dv-key-label" className="k-input" value=${label} maxLength="80" placeholder="For example, Website tracker" onChange=${function (e) { setLabel(e.target.value); }} /></div>
        <${Checks} legend="What this key can do" options=${SCOPES} value=${scopes} onChange=${setScopes} />
        <div><${Btn} kind="primary" type="submit" id="dv-key-make" busy=${busy} disabled=${!label.trim() || !scopes.length}>Make a key<//></div>
      </form>
    </div>`;
  }

  /* ---------------- webhooks ---------------- */
  function statusText(d) {
    if (d.status === 'delivered') return 'Delivered';
    if (d.status === 'pending') return 'Retrying' + (d.next_retry_at ? ', next try ' + when(d.next_retry_at) : '');
    return 'Gave up after ' + d.attempts + ' tries';
  }
  function Deliveries(p) {
    var api = p.api, fs = useState(''), st = fs[0], setSt = fs[1];
    var q = useLoad(function () { return api.get('/api/webhooks/deliveries', st ? { status: st } : {}); }, [p.ws, st, p.tick]);
    var ops = useState(null), open = ops[0], setOpen = ops[1];
    function resend(d) { api.post('/api/webhooks/deliveries/' + d.id + '/resend', {}).then(function (r) { toast(r.status === 'delivered' ? 'Delivered.' : 'Tried again; it still failed: ' + (r.last_error || 'no reason given') , r.status === 'delivered' ? 'good' : 'crit'); q.reload(); }, function (x) { toast(x && x.message || 'Couldn’t resend.', 'crit'); }); }
    var list = q.data || [];
    return html`<div className="dv-log" id="dv-log">
      <div className="dv-row"><label htmlFor="dv-log-status" className="dv-inline">Show</label>
        <${U('Select')} id="dv-log-status" size="sm" value=${st} onChange=${setSt} options=${[{ value: '', label: 'All deliveries' }, { value: 'pending', label: 'Retrying' }, { value: 'failed', label: 'Gave up' }, { value: 'delivered', label: 'Delivered' }]} /></div>
      <${Err} error=${q.error} />
      ${list.length ? html`<ul className="dv-list">${list.map(function (d) {
        var bad = d.status !== 'delivered';
        return html`<li key=${d.id} className=${cx('dv-del', bad && 'is-bad')}>
          <div className="dv-del-head"><span className=${cx('dv-state', 'is-' + d.status)}>${statusText(d)}</span><span className="dv-del-type">${d.event_type}${d.test ? ' (test)' : ''}</span><span className="dv-del-when">${when(d.created_at)}</span>
            <${Btn} kind="ghost" size="sm" onClick=${function () { setOpen(open === d.id ? null : d.id); }}>${open === d.id ? 'Hide' : 'Details'}<//>
            <${Btn} kind="secondary" size="sm" onClick=${function () { resend(d); }}>Resend<//></div>
          ${bad && d.last_error ? html`<p className="dv-del-err">${d.last_error}</p>` : null}
          ${open === d.id ? html`<div className="dv-del-body"><p className="st-quiet">Tries: ${d.attempts} of ${d.max_attempts}. Answer: ${d.last_status || 'none'}. Signature header: <code>${d.signature || 'none'}</code></p>
            <p className="dv-h">Request</p><pre className="dv-pre">${JSON.stringify(d.request, null, 2)}</pre><p className="dv-h">Response</p><pre className="dv-pre">${d.response || '(empty)'}</pre></div>` : null}
        </li>`;
      })}</ul>` : (q.loading ? html`<p className="st-quiet" role="status">Loading…</p>` : html`<p className="st-quiet">No deliveries yet. Send a test event from an endpoint above.</p>`)}
    </div>`;
  }
  function Webhooks(p) {
    var api = p.api, q = useLoad(function () { return api.get('/api/webhooks'); }, [p.ws]);
    var us = useState(''), url = us[0], setUrl = us[1], evs = useState(['event.tracked']), events = evs[0], setEvents = evs[1];
    var rv = useState(null), reveal = rv[0], setReveal = rv[1], bs = useState(false), busy = bs[0], setBusy = bs[1], es = useState(null), err = es[0], setErr = es[1], tk = useState(0), tick = tk[0], setTick = tk[1];
    function create(e) {
      e.preventDefault(); setBusy(true); setErr(null);
      api.post('/api/webhooks', { url: url, events: events }).then(function (r) { setBusy(false); setUrl(''); setReveal({ value: r.secret, title: 'Signing secret for ' + r.url + '.' }); q.reload(); },
        function (x) { setBusy(false); setErr(x && x.message || 'Couldn’t add the endpoint.'); });
    }
    function act(path, body, okText, after) { return api.post(path, body || {}).then(function (r) { if (okText) toast(okText(r), 'good'); if (after) after(r); q.reload(); setTick(tick + 1); }, function (x) { toast(x && x.message || 'That didn’t work.', 'crit'); }); }
    var list = q.data || [];
    return html`<div className="st-block" id="dv-hooks">
      <h3 className="st-h3">Webhooks</h3>
      <p className="st-quiet">We send a signed message to your address when something happens. If your address is down we try again, up to 8 times over about 2 days.</p>
      <${Reveal} id="dv-hook-reveal" value=${reveal && reveal.value} title=${reveal && reveal.title} note=${reveal && reveal.note} onClose=${function () { setReveal(null); }} />
      <${Err} error=${q.error || err} />
      ${list.length ? html`<ul className="dv-list">${list.map(function (h) {
        return html`<li key=${h.id} className="dv-ep">
          <div className="dv-ep-head"><code className="dv-url">${h.url}</code><span className=${cx('dv-state', h.enabled ? 'is-delivered' : 'is-off')}>${h.enabled ? 'On' : 'Off'}</span></div>
          <p className="st-quiet">${h.events.join(', ')}. Secret ends in ${h.secret_hint}.${h.rolling_until ? ' The old secret also works until ' + when(h.rolling_until) + '.' : ''}</p>
          <div className="dv-row">
            <${Btn} kind="secondary" size="sm" onClick=${function () { act('/api/webhooks/' + h.id + '/test', {}, function (r) { return r.status === 'delivered' ? 'Test delivered.' : 'Test sent; it failed: ' + (r.last_error || ''); }); }}>Send test event<//>
            <${Btn} kind="ghost" size="sm" onClick=${function () { act('/api/webhooks/' + h.id + '/roll', { overlapHours: 24 }, function () { return 'New secret made. The old one works for 24 more hours.'; }, function (r) { setReveal({ value: r.secret, title: 'New signing secret for ' + r.url + '.', note: r.note }); }); }}>Roll secret<//>
            <${Btn} kind="ghost" size="sm" onClick=${function () { api.patch('/api/webhooks/' + h.id, { enabled: !h.enabled }).then(q.reload); }}>${h.enabled ? 'Turn off' : 'Turn on'}<//>
            <${Btn} kind="ghost" size="sm" onClick=${function () { api.del('/api/webhooks/' + h.id).then(q.reload); }}>Remove<//>
          </div></li>`;
      })}</ul>` : (q.loading ? html`<p className="st-quiet" role="status">Loading…</p>` : html`<p className="st-quiet">No endpoints yet.</p>`)}
      <form className="dv-form" onSubmit=${create}>
        <div className="dv-field"><label htmlFor="dv-hook-url">Address</label><input id="dv-hook-url" className="k-input" type="url" value=${url} placeholder="https://example.com/hooks/marketing-cloud" onChange=${function (e) { setUrl(e.target.value); }} /></div>
        <${Checks} legend="Send me" options=${EVENTS} value=${events} onChange=${setEvents} />
        <div><${Btn} kind="primary" type="submit" id="dv-hook-make" busy=${busy} disabled=${!url.trim() || !events.length}>Add endpoint<//></div>
      </form>
      <h4 className="st-h3 dv-sub">Delivery log</h4>
      <${Deliveries} api=${api} ws=${p.ws} tick=${tick} />
      <${U('Details')} id="dv-verify" summary="How to check a signature">
        <p className="st-quiet">Every request has an <code>MC-Signature</code> header like <code>t=1735689600,v1=5257a8…</code>. Compute HMAC-SHA256 of <code>t + "." + rawBody</code> with your signing secret, compare it to <code>v1</code> in constant time, and reject if <code>t</code> is more than 5 minutes old. While a secret is being rolled the header has two <code>v1</code> values; accept either.</p>
      <//>
    </div>`;
  }

  /* ---------------- inbound events API (documentation) ---------------- */
  function Inbound() {
    var base = (MC.api && MC.api.base && MC.api.base()) || 'https://your-backend.example.com';
    return html`<div className="st-block" id="dv-inbound">
      <h3 className="st-h3">Send events in</h3>
      <p className="st-quiet">Your site or app can send what people do. Use a key with the “Send events” scope. Events show up in the customer view and can start journeys.</p>
      <pre className="dv-pre" tabIndex="0">${'curl -X POST ' + base + '/api/events \\\n  -H "Authorization: Bearer mck_..." \\\n  -H "Content-Type: application/json" \\\n  -d \'{"type":"cart_abandoned","profile":{"email":"sam@example.com"},"props":{"value":84},"at":"2026-11-28T10:00:00Z"}\''}</pre>
      <${U('Details')} id="dv-inbound-more" summary="All fields, batches and errors">
        <ul className="dv-doc">
          <li><code>type</code> (required): the event name, for example <code>order_placed</code>.</li>
          <li><code>profile</code> with <code>email</code> or <code>phone</code> finds or makes the person; or give <code>profile_id</code>. <code>profile.attrs</code> adds attributes.</li>
          <li><code>props</code>: anything about the event. <code>at</code>: when it happened (default: now). <code>source</code>: where it came from (default: api).</li>
          <li><code>POST /api/events/batch</code> takes <code>{"events":[...]}</code>, up to 100, and answers one result per event.</li>
          <li>Answers: 200 with the event id; 400 for a missing field (the message says which); 401 for an unknown or ended key; 403 if the key lacks the scope; 429 if you send too fast, so slow down and retry.</li>
          <li><code>GET /api/schema</code> lists the event types and attributes seen so far, with counts.</li>
        </ul>
      <//>
    </div>`;
  }

  function DevelopersSection(p) {
    var Sec = MC.settings.Section, ws = p.workspace, sample = ws.kind === 'sample';
    return html`<${Sec} id="developers" title="Developers" sample=${sample} lede="Send events in, get events out, and give tools a key that can only do what you choose.">
      ${sample ? html`<p className="st-quiet dv-sample">Keys and webhooks need a real workspace with a backend. Open or make one in Workspace to try them; this is how the page works there.</p>` : html`<${Keys} api=${p.api} ws=${ws.id} /><${Webhooks} api=${p.api} ws=${ws.id} />`}
      <${Inbound} />
    <//>`;
  }
  SD.register = function (S) {
    if (!S || SD._registered === S) return;
    SD._registered = S; S.ORDER.developers = 95;
    S.register({ id: 'developers', label: 'Developers', order: S.ORDER.developers, Component: DevelopersSection });
  };
  if (MC.settings && MC.settings.register) SD.register(MC.settings);
})();
