/* Marketing Cloud - the go-live parts the Data steward answers with (Lane S; the logic is in js/core/golive.js).
   golive     the checklist: sender connected; SPF, DKIM and DMARC with the record to copy and "Check again"; test addresses; "Send me a test of
              <campaign>" (a real POST in a real workspace, to the test addresses only); then "Ask me to switch to live".
   golivedec  the decision: exactly who the next send would reach, and "Switch to live" (owner only, one confirmation).
   Real workspace: every row is read from the server (connections, domains and DMARC, workspace settings). Sample workspace: the same path as a
   walk-through with example values, and one button that practises a send going badly; nothing here pretends to send.
   Also: the "Take me live" entry on Settings, Sending and domains (a MC.ui.PageAgent), and the list of held sends (MC.ui.HeldSends) used by Deliverability. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.ui = MC.ui || {};
  var React = window.React, html = MC.html || (window.htm && window.htm.bind(React.createElement));
  if (!React || !html) return;
  var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef, assign = Object.assign;
  var UI = MC.ui;

  function G() { return MC.golive; }
  function T() { return MC.threads; }
  function world() { return MC.store.getState(); }
  function report(e) { if (window.console && console.error) console.error(e); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function Btn(p) { var B = ui('Button'); return B ? html`<${B} ...${p}>${p.children}<//>` : html`<button type="button" onClick=${p.onClick} disabled=${p.disabled}>${p.children}</button>`; }
  function toast(t) { try { MC.uiStore.addToast(t); } catch (e) { report(e); } }
  function num(n) { return MC.fmt && MC.fmt.num ? MC.fmt.num(Math.round(n)) : String(Math.round(n)); }
  function plural(n, a, b) { return num(n) + ' ' + (n === 1 ? a : (b || a + 's')); }
  function isReal() { var w = world(); return !!(w && w.meta && w.meta.real); }
  function api() { return MC.api; }
  function wsId() { return MC.real && MC.real.workspaceId ? MC.real.workspaceId() : null; }
  function resolve(p, key, outcome) { try { if (p.thread && p.turn) T().resolve(p.thread.id, p.turn.id, key, outcome); } catch (e) { report(e); } }
  function resolved(p, key) { return p.turn && p.turn.resolved ? p.turn.resolved[key] : undefined; }
  function useWorldTick() { return MC.hooks && MC.hooks.useSelect ? MC.hooks.useSelect(function (w) { return w && w.golive ? w.golive.v : 0; }) : 0; }

  /* ======================= what the server says (real workspace) ======================= */
  var SENDERS = { resend: 'email', sendgrid: 'email', twilio: 'sms' }, PNAME = { resend: 'Resend', sendgrid: 'SendGrid', twilio: 'Twilio' };
  // -> { loading, error, senders: [{provider, channel}], seeds: [..], mode, role, domains: [{provider, id, name, verified, records: [...]}], dmarc: [...], reload(), check(), checking }
  function useReady(real) {
    var st = useState({ loading: real, error: '', conns: null, ws: null, groups: null, dmarc: null, checking: false, sms: null, smsErr: '', smsBusy: false }), s = st[0], setS = st[1];
    var alive = useRef(true); useEffect(function () { alive.current = true; return function () { alive.current = false; }; }, []);
    var connsRef = useRef([]);
    function patch(o) { if (alive.current) setS(function (x) { return assign({}, x, o); }); }
    function load() {
      var id = wsId(); if (!real || !id) return Promise.resolve([]);
      return Promise.all([api().request('GET', '/api/connections', { workspace: id }), api().request('GET', '/api/workspace', { workspace: id })]).then(function (r) {
        var list = r[0].ok ? (r[0].data || []) : []; connsRef.current = list;
        patch({ loading: false, conns: list, ws: r[1].ok ? r[1].data : null, error: !r[0].ok ? r[0].error : (!r[1].ok ? r[1].error : '') });
        return list;
      });
    }
    // Text messages: what kind of number Twilio is sending from and whether carriers approved it (read from the server, which asks Twilio). Nothing is sent.
    function smsCheck(list) {
      var id = wsId(); if (!real || !id) return Promise.resolve();
      if (!(list || connsRef.current).some(function (c) { return c.status === 'connected' && c.provider === 'twilio'; })) { patch({ sms: null, smsErr: '' }); return Promise.resolve(); }
      patch({ smsBusy: true });
      return api().request('POST', '/api/sending/sms/check', { workspace: id, body: {} }).then(function (r) {
        var row = r.ok && r.data && Array.isArray(r.data.senders) ? r.data.senders.filter(function (x) { return x.provider === 'twilio'; })[0] || null : null;
        patch({ smsBusy: false, sms: row && !row.error ? row : null, smsErr: row ? (row.error || '') : (r.ok ? '' : (r.error || 'Could not read the text sender just now.')) });
      });
    }
    function check() {
      var id = wsId(); if (!real || !id) return Promise.resolve();
      patch({ checking: true });
      return Promise.all([api().request('POST', '/api/sending/domains/check', { workspace: id, body: {} }), smsCheck()]).then(function (rs) {
        var r = rs[0];
        if (r.ok && r.data) patch({ checking: false, groups: r.data.providers || [], dmarc: r.data.dmarc || [] });
        else patch({ checking: false, error: r.error || 'Could not check the domain just now.' });
      });
    }
    useEffect(function () { if (!real) return; load().then(function () { return check(); }); }, [real]);
    var conns = s.conns || [], settings = (s.ws && s.ws.settings) || {};
    var senders = conns.filter(function (c) { return c.status === 'connected' && SENDERS[c.provider]; }).map(function (c) { return { provider: c.provider, channel: SENDERS[c.provider] }; });
    var domains = [];
    (s.groups || []).forEach(function (g) { (g.domains || []).forEach(function (d) { domains.push(assign({ provider: g.provider }, d)); }); });
    return { loading: s.loading, error: s.error, senders: senders, seeds: settings.seedList || [], mode: settings.sendMode === 'live' ? 'live' : 'test', role: s.ws ? s.ws.role : null,
      domains: domains, groupErrors: (s.groups || []).filter(function (g) { return g.error; }), dmarc: s.dmarc || [], checking: s.checking, loaded: !!s.ws, reload: load, check: check,
      sms: s.sms, smsErr: s.smsErr, smsBusy: s.smsBusy, smsConnected: senders.some(function (x) { return x.channel === 'sms'; }) };
  }
  // SPF, DKIM, DMARC for one domain: [{id, label, status: 'verified'|'pending'|'missing'|'unknown', recs: [{type, host, value}]}]
  function authRows(d, dm) {
    var recs = d.records || [], out = [];
    function kind(re) { return recs.filter(function (r) { return re.test(r.record || '') || re.test(r.name || ''); }); }
    function status(list) { return !list.length ? 'missing' : list.every(function (r) { return /verif|valid|ok/i.test(r.status || ''); }) ? 'verified' : 'pending'; }
    var spf = kind(/spf/i), dkim = kind(/dkim/i), rest = recs.filter(function (r) { return spf.indexOf(r) < 0 && dkim.indexOf(r) < 0; });
    function map(list) { return list.map(function (r) { return { type: r.type, host: r.name, value: r.value, status: r.status }; }); }
    out.push({ id: 'spf', label: 'SPF', status: spf.length ? status(spf) : (rest.length ? status(rest) : 'missing'), recs: map(spf.length ? spf : rest) });
    out.push({ id: 'dkim', label: 'DKIM', status: status(dkim), recs: map(dkim) });
    var dstat = dm ? (dm.status === 'verified' ? 'verified' : dm.status === 'missing' ? 'missing' : 'unknown') : 'unknown';
    out.push({ id: 'dmarc', label: 'DMARC', status: dstat, recs: dm && dm.suggested ? [{ type: dm.suggested.type, host: dm.suggested.host, value: dm.suggested.value }] : [], optional: true, policy: dm && dm.policy });
    return out;
  }
  var WORD = { verified: 'Verified', pending: 'Waiting for DNS', missing: 'Not set up', unknown: 'Not checked' };

  function copy(text, label) {
    function done() { toast({ text: 'Copied ' + label + '.', tone: 'good', actions: [] }); }
    try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(done, function () { fallback(); }); return; } } catch (e) { /* fall through */ }
    fallback();
    function fallback() {
      try { var ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta); done(); }
      catch (e) { toast({ text: 'Could not copy. Select the value and copy it.', tone: 'crit', actions: [] }); }
    }
  }

  function Chip(p) { return html`<span className=${cx('gol-chip', 'is-' + p.status)}>${p.children}</span>`; }

  function Record(p) {
    var r = p.rec;
    return html`<div className="gol-rec">
      <p className="gol-rec-h"><span className="gol-rec-type">${r.type}</span> <span className="gol-rec-host">${r.host}</span></p>
      <div className="gol-rec-v"><code className="gol-val">${r.value}</code>
        <${Btn} kind="secondary" size="sm" onClick=${function () { copy(r.value, p.label + ' value'); }} aria-label=${'Copy the ' + p.label + ' value'}>Copy value<//>
        <${Btn} kind="ghost" size="sm" onClick=${function () { copy(r.host, p.label + ' name'); }} aria-label=${'Copy the ' + p.label + ' name'}>Copy name<//></div>
    </div>`;
  }

  /* ======================= the checklist ======================= */
  var SAMPLE_PROVIDER = 'Resend';   // the walk-through names one provider and its examples match it (Resend sends through Amazon SES, which is why its SPF value names amazonses.com)
  var SAMPLE_DONE = { sender: 'Done: Resend is connected.', domain: 'Done: fernway.example is verified. SPF, DKIM and DMARC all pass.', seed: 'Done: 2 test addresses saved.', test: 'Done: the test went to your 2 test addresses.',
    'sms-sender': 'Done: Twilio is connected and carriers approved the number.', 'sms-rules': 'Done: STOP and HELP replies reach this app.', 'sms-consent': 'Done: the people who agreed to texts are counted.', 'sms-test': 'Done: the test text went to your test number.' };
  var SAMPLE_REC = {
    spf: [{ type: 'TXT', host: 'send', value: 'v=spf1 include:amazonses.com ~all' }],
    dkim: [{ type: 'TXT', host: 'resend._domainkey', value: 'p=MIGfMA0GCSqGSIb3DQEBAQUAA4GN…' }],
    dmarc: [{ type: 'TXT', host: '_dmarc', value: 'v=DMARC1; p=none; rua=mailto:dmarc@fernway.example; fo=1' }]
  };
  function smsCampaigns(w) {
    return (w.campaigns.order || []).map(function (id) { return w.campaigns.byId[id]; }).filter(function (c) { return c && !c.program && (c.channels || []).indexOf('sms') >= 0 && c.status !== 'completed'; });
  }
  var REGCHIP = { approved: 'verified', pending: 'pending', rejected: 'missing', not_registered: 'missing', unknown: 'unknown' };
  function isPhone(x) { return String(x).indexOf('@') < 0 && /\d{6,}/.test(String(x)); }
  function emailCampaigns(w) {
    return (w.campaigns.order || []).map(function (id) { return w.campaigns.byId[id]; }).filter(function (c) { return c && !c.program && (c.channels || []).indexOf('email') >= 0 && c.status !== 'completed'; });
  }

  var STEP_AT = {};   // which step each go-live pane is on (UI only)
  function GoLive(p) {
    useWorldTick();
    var part = p.part, real = isReal(), w = world(), rd = useReady(real), G0 = G();
    var camps = real ? emailCampaigns(w) : [];
    var cs = useState(part.campaignId || (camps[0] && camps[0].id) || ''), campId = cs[0], setCamp = cs[1];
    var ts = useState(''), testMsg = ts[0], setTestMsg = ts[1], tb = useState(false), testBusy = tb[0], setTestBusy = tb[1];
    var ss = useState(''), seedText = ss[0], setSeedText = ss[1], sb = useState(false), seedBusy = sb[0], setSeedBusy = sb[1], se = useState(''), seedErr = se[0], setSeedErr = se[1];
    var ps = useState(''), practiceMsg = ps[0], setPracticeMsg = ps[1];
    var launchCamp = part.mode === 'launch' && part.campaignId ? w.campaigns.byId[part.campaignId] : null, launchSms = !launchCamp || (launchCamp.channels || []).indexOf('sms') >= 0;   // a launch pane for an email-only campaign has no text steps
    var smsCamps = real ? smsCampaigns(w).filter(function (c) { return !launchCamp || c.id === launchCamp.id; }) : [];
    var sc0 = useState((smsCamps[0] && smsCamps[0].id) || ''), smsCampId = sc0[0], setSmsCamp = sc0[1];
    var st0 = useState(''), smsMsg = st0[0], setSmsMsg = st0[1], sb0 = useState(false), smsBusy = sb0[0], setSmsBusy = sb0[1];
    var testedKey = 'tested', tested = resolved(p, testedKey) === 'applied', smsTested = resolved(p, 'tested-sms') === 'applied';
    var camp = w.campaigns.byId[campId] || null;
    var emailSender = rd.senders.some(function (s) { return s.channel === 'email'; });
    var dom = rd.domains[0] || null, auth = dom ? authRows(dom, rd.dmarc.filter(function (m) { return m.domain === String(dom.name).toLowerCase(); })[0]) : [];
    var spfOk = auth.length && auth[0].status === 'verified', dkimOk = auth.length && auth[1].status === 'verified';
    var seeds = rd.seeds.filter(function (x) { return String(x).indexOf('@') >= 0; });
    var sendOk = emailSender, domOk = !!(dom && spfOk && dkimOk), seedOk = seeds.length > 0;
    // text messages: the rows show when Twilio is connected (or a campaign wants to send texts); they gate going live only once Twilio is connected
    var smsIn = real && launchSms && (rd.smsConnected || smsCamps.length > 0), reg = rd.sms && rd.sms.registration ? G().smsRegistration(rd.sms.registration, rd.sms.sender && rd.sms.sender.kind) : null;
    var phones = rd.seeds.filter(isPhone), smsPeople = G().smsConsent(w), stopHelp = rd.sms && rd.sms.stopHelp;
    var smsSenderOk = rd.smsConnected && !(reg && reg.blocks), smsRulesOk = rd.smsConnected && !(stopHelp && stopHelp.wired === false), smsConsentOk = smsPeople.people > 0;
    var smsOk = !smsIn || !rd.smsConnected || (smsSenderOk && smsRulesOk && smsConsentOk && smsTested);
    var ready = real ? (sendOk && domOk && seedOk && tested && smsOk) : false;

    function sendTest() {
      if (!campId) { setTestMsg('Pick a campaign first.'); return; }
      setTestBusy(true); setTestMsg('');
      MC.real.sendTest(campId, 'email').then(function (r) {
        setTestBusy(false);
        if (r.ok) { setTestMsg('Sent to ' + plural(r.sent, 'test address', 'test addresses') + '. Check the inbox' + (r.failed ? '; ' + r.failed + ' did not go: ' + r.note : '') + '.'); resolve(p, testedKey, 'applied'); }
        else setTestMsg(r.error || 'The test did not go.');
      }, function () { setTestBusy(false); setTestMsg('The test did not go.'); });
    }
    function sendSmsTest() {
      if (!smsCampId) { setSmsMsg('Pick a campaign first.'); return; }
      setSmsBusy(true); setSmsMsg('');
      MC.real.sendTest(smsCampId, 'sms').then(function (r) {
        setSmsBusy(false);
        if (r.ok) { setSmsMsg('Sent to ' + plural(r.sent, 'test number', 'test numbers') + '. Check the phone' + (r.failed ? '; ' + r.failed + ' did not go: ' + r.note : '') + '.'); resolve(p, 'tested-sms', 'applied'); }
        else setSmsMsg(r.error || 'The test text did not go.');
      }, function () { setSmsBusy(false); setSmsMsg('The test text did not go.'); });
    }
    function saveSeed(ev) {
      ev.preventDefault();
      var parsed = MC.settingsData && MC.settingsData.parseSeed ? MC.settingsData.parseSeed(seedText) : { list: seedText.split(/[\s,;]+/).filter(Boolean), bad: [] };
      if (parsed.bad.length) { setSeedErr('Not an email address or phone number: ' + parsed.bad.slice(0, 2).join(', ') + '.'); return; }
      var list = rd.seeds.concat(parsed.list).filter(function (x, i, a) { return a.indexOf(x) === i; });
      if (list.length > 25) { setSeedErr('The test list holds up to 25 addresses.'); return; }
      setSeedBusy(true); setSeedErr('');
      api().request('PATCH', '/api/workspace', { workspace: wsId(), body: { settings: { seedList: list } } }).then(function (r) {
        setSeedBusy(false);
        if (!r.ok) { setSeedErr(r.error || 'That did not save.'); return; }
        setSeedText(''); rd.reload(); try { MC.real.refreshSettings(); } catch (e) { report(e); }
      });
    }
    function askLive() { try { G0.speakDecision(p.thread ? { route: p.thread.route, object: p.thread.object, part: p.thread.part, label: p.thread.label, roleId: 'steward', builder: null } : null); resolve(p, 'asked', 'applied'); } catch (e) { report(e); } }
    function practice() {
      var r = G0.practice();
      if (!r || !r.ok) { setPracticeMsg((r && r.error) || 'That did not go through.'); return; }
      setPracticeMsg('done'); resolve(p, 'practice', 'applied');
    }

    var asked = resolved(p, 'asked') === 'applied';
    var held = G0.held(w);

    // ---- the rows (real) ----
    var rows = [];
    if (real) {
      rows.push({ id: 'sender', ok: sendOk, label: sendOk ? rd.senders.filter(function (s) { return s.channel === 'email'; }).map(function (s) { return PNAME[s.provider]; }).join(' and ') + ' is connected' : 'Connect a sender', body: sendOk ? null : html`<p className="gol-sub">Connect Resend or SendGrid with an API key. It is stored encrypted and never shown again.</p>
        <${Btn} kind="primary" size="sm" className="gol-connect" onClick=${function () { MC.nav.go('data', 'sources'); }}>Open Connections<//>` });
      rows.push({ id: 'domain', ok: domOk, label: !dom ? 'Prove your sending domain' : (domOk ? dom.name + ' is verified' : 'Verify ' + dom.name),
        body: html`<div>${!dom ? html`<p className="gol-sub">${emailSender ? 'Add your domain at ' + (rd.senders.filter(function (s) { return s.channel === 'email'; }).map(function (s) { return PNAME[s.provider]; })[0] || 'your sender') + ', then check again.' : 'Connect a sender first; its domains show here.'}</p>` : null}
          ${rd.groupErrors.map(function (g) { return html`<p key=${g.provider} className="gol-err" role="alert">${PNAME[g.provider] || g.provider}: ${g.error}</p>`; })}
          ${auth.length ? html`<ul className="gol-auth">${auth.map(function (a) {
            var open = a.status !== 'verified' && a.recs.length;
            return html`<li key=${a.id} className="gol-auth-r" data-check=${a.id} data-status=${a.status}>
              <p className="gol-auth-h"><b>${a.label}</b> <${Chip} status=${a.status}>${WORD[a.status]}<//>${a.optional ? html` <span className="gol-opt">recommended</span>` : null}${a.policy && a.status === 'verified' ? html` <span className="gol-opt">policy ${a.policy}</span>` : null}</p>
              ${open ? html`<div className="gol-recs">${a.recs.map(function (r, i) { return html`<${Record} key=${i} rec=${r} label=${a.label} />`; })}</div>` : null}
            </li>`; })}</ul>` : null}
          <div className="gol-acts"><${Btn} kind=${domOk ? 'secondary' : 'primary'} size="sm" className="gol-check" busy=${rd.checking} onClick=${function () { rd.check(); }}>Check again<//></div></div>` });
      rows.push({ id: 'seed', ok: seedOk, label: seedOk ? plural(seeds.length, 'test address', 'test addresses') + ' saved' : 'Add your test addresses',
        body: html`<form className="gol-seed" onSubmit=${saveSeed} noValidate>
          ${seedOk ? html`<p className="gol-sub">${seeds.slice(0, 3).join(', ')}${seeds.length > 3 ? ' and ' + (seeds.length - 3) + ' more' : ''}. Tests and test-mode sends go only here.</p>` : html`<p className="gol-sub">Tests go only to these addresses, never to a customer.</p>`}
          <div className="gol-seed-r"><label className="gol-sr" htmlFor="gol-seed-in">${smsIn ? 'Email address or phone number to add' : 'Email address to add'}</label>
            <input id="gol-seed-in" className="k-input gol-in" type="text" autoComplete="off" spellCheck="false" value=${seedText} placeholder=${smsIn ? 'you@example.com or +15551234567' : 'you@example.com'} onChange=${function (e) { setSeedText(e.target.value); setSeedErr(''); }} />
            <${Btn} type="submit" kind="secondary" size="sm" busy=${seedBusy} disabled=${!seedText.trim()}>Add<//></div>
          ${seedErr ? html`<p className="gol-err" role="alert">${seedErr}</p>` : null}</form>` });
      rows.push({ id: 'test', ok: tested, label: tested ? 'Test sent' : 'Send yourself a test',
        body: html`<div>${part.campaignId ? null : html`<div className="gol-pick"><label className="gol-lbl" htmlFor="gol-camp">Campaign</label>
          <select id="gol-camp" className="k-select gol-sel" value=${campId} onChange=${function (e) { setCamp(e.target.value); }}>${camps.length ? camps.map(function (c) { return html`<option key=${c.id} value=${c.id}>${c.name}</option>`; }) : html`<option value="">No email campaign yet</option>`}</select></div>`}
          <div className="gol-acts"><${Btn} kind=${sendOk && domOk && seedOk && !tested ? 'primary' : 'secondary'} size="sm" className="gol-test" busy=${testBusy} disabled=${!sendOk || !seedOk || !campId || rd.mode === 'live'} onClick=${sendTest}>${camp ? 'Send me a test of ' + (camp.name.length > 36 ? camp.name.slice(0, 35) + '…' : camp.name) : 'Send me a test'}<//></div>
          ${rd.mode === 'live' ? html`<p className="gol-sub">Sending is live. Tests go out only while sending is in test mode.</p>` : (!sendOk || !seedOk ? html`<p className="gol-sub">Needs a sender and a test address first.</p>` : html`<p className="gol-sub">It goes to your ${plural(seeds.length, 'test address', 'test addresses')} only, marked “[Test]”.</p>`)}
          ${testMsg ? html`<p className=${cx('gol-msg', /^Sent/.test(testMsg) ? 'is-good' : 'is-crit')} role="status">${testMsg}</p>` : null}</div>` });
      if (smsIn) {
        // ---- text messages: the same walk, for SMS ----
        var snd = rd.sms && rd.sms.sender || {}, inUrl = rd.sms && rd.sms.inbound && rd.sms.inbound.url;
        rows.push({ id: 'sms-sender', ok: rd.smsConnected ? smsSenderOk : false, opt: !rd.smsConnected,
          label: !rd.smsConnected ? 'Connect Twilio to send texts' : (reg ? reg.label : (rd.smsBusy ? 'Reading your text sender from Twilio' : 'Twilio is connected for texts')),
          body: !rd.smsConnected ? html`<div><p className="gol-sub">Texts go out through Twilio, with a from number or a messaging service. The auth token is stored encrypted and never shown again.</p>
              <${Btn} kind="secondary" size="sm" className="gol-connect" onClick=${function () { MC.nav.go('data', 'sources'); }}>Open Connections<//></div>`
            : html`<div>${rd.sms ? html`<p className="gol-sub">Sending from <b>${snd.number || 'your messaging service'}</b>, ${G().smsKindWords(snd.kind)}.</p>` : null}
              ${reg ? html`<p className="gol-sub" data-reg=${reg.status}><${Chip} status=${REGCHIP[reg.status]}>${reg.chip}<//> ${reg.text}${rd.sms.registration.detail && reg.status !== 'rejected' ? ' ' + rd.sms.registration.detail : ''}</p>` : null}
              ${rd.smsErr ? html`<p className="gol-err" role="alert">${rd.smsErr}</p>` : null}
              <div className="gol-acts"><${Btn} kind=${smsSenderOk ? 'secondary' : 'primary'} size="sm" className="gol-sms-check" busy=${rd.smsBusy || rd.checking} onClick=${function () { rd.check(); }}>Check again<//></div></div>` });
        if (rd.smsConnected) {
          rows.push({ id: 'sms-rules', ok: smsRulesOk, label: smsRulesOk ? 'STOP and HELP are handled' : 'Point Twilio at this app so STOP works',
            body: html`<div><p className="gol-sub">A reply of ${G().STOP_WORDS.join(', ')} turns texts off for that person at once, and I log it as consent. HELP gets a reply that says how to stop.</p>
              ${stopHelp && stopHelp.wired === true ? html`<p className="gol-sub">Twilio sends replies to this app. Confirmed.</p>` : null}
              ${stopHelp && stopHelp.wired === false && inUrl ? html`<div className="gol-rec"><p className="gol-rec-h">Twilio is not sending replies here yet. In Twilio, set the incoming message webhook of your number or messaging service to this address.</p>
                <div className="gol-rec-v"><code className="gol-val">${inUrl}</code><${Btn} kind="secondary" size="sm" onClick=${function () { copy(inUrl, 'the webhook address'); }} aria-label="Copy the webhook address">Copy address<//></div></div>` : null}
              ${!stopHelp || stopHelp.wired === null ? html`<p className="gol-sub">I could not read where Twilio sends replies. The handling above is built in.</p>` : null}</div>` });
          rows.push({ id: 'sms-consent', ok: smsConsentOk, label: smsConsentOk ? plural(smsPeople.people, 'person', 'people') + ' agreed to texts' : 'Nobody has agreed to texts yet',
            body: html`<p className="gol-sub">${smsConsentOk ? 'Only they get a text, out of ' + num(smsPeople.total) + ' people, and never anyone who replied STOP.' : 'Collect text consent on a form, or import it with proof of consent, before the first text.'}</p>` });
          rows.push({ id: 'sms-test', ok: smsTested, label: smsTested ? 'Test text sent' : 'Send yourself a test text',
            body: html`<div>${part.campaignId ? null : html`<div className="gol-pick"><label className="gol-lbl" htmlFor="gol-sms-camp">Campaign</label>
              <select id="gol-sms-camp" className="k-select gol-sel" value=${smsCampId} onChange=${function (e) { setSmsCamp(e.target.value); }}>${smsCamps.length ? smsCamps.map(function (c) { return html`<option key=${c.id} value=${c.id}>${c.name}</option>`; }) : html`<option value="">No text campaign yet</option>`}</select></div>`}
              <div className="gol-acts"><${Btn} kind=${smsSenderOk && smsRulesOk && smsConsentOk && !smsTested ? 'primary' : 'secondary'} size="sm" className="gol-sms-test" busy=${smsBusy} disabled=${!phones.length || !smsCampId || rd.mode === 'live'} onClick=${sendSmsTest}>${smsCampId && w.campaigns.byId[smsCampId] ? 'Send me a test text of ' + (w.campaigns.byId[smsCampId].name.length > 30 ? w.campaigns.byId[smsCampId].name.slice(0, 29) + '…' : w.campaigns.byId[smsCampId].name) : 'Send me a test text'}<//></div>
              ${rd.mode === 'live' ? html`<p className="gol-sub">Sending is live. Tests go out only while sending is in test mode.</p>` : (!phones.length ? html`<p className="gol-sub">Add a phone number to your test list above first. It takes numbers like +15551234567.</p>` : html`<p className="gol-sub">It goes to your ${plural(phones.length, 'test number', 'test numbers')} only, marked “[Test]”.</p>`)}
              ${smsMsg ? html`<p className=${cx('gol-msg', /^Sent/.test(smsMsg) ? 'is-good' : 'is-crit')} role="status">${smsMsg}</p>` : null}</div>` });
        }
      }
    } else {
      // ---- the walk-through (sample) ----
      var nx = G0.nextSend(w), nm = nx ? nx.name : 'your campaign';
      rows.push({ id: 'sender', ok: null, label: 'Connect ' + SAMPLE_PROVIDER, body: html`<p className="gol-sub">In your own workspace you connect ${SAMPLE_PROVIDER} (or SendGrid) with an API key. It is stored encrypted and never shown again.</p>` });
      rows.push({ id: 'domain', ok: null, label: 'Prove your sending domain', body: html`<div><p className="gol-sub">${SAMPLE_PROVIDER} gives you three DNS records for fernway.example. Each shows the exact value to copy, and I check again when you ask. These are examples.</p>
        <ul className="gol-auth">${['spf', 'dkim', 'dmarc'].map(function (k) { return html`<li key=${k} className="gol-auth-r" data-check=${k}><p className="gol-auth-h"><b>${k.toUpperCase()}</b> <${Chip} status="unknown">Example<//>${k === 'dmarc' ? html` <span className="gol-opt">recommended</span>` : null}</p>
          ${k === 'spf' ? html`<div className="gol-recs"><${Record} rec=${SAMPLE_REC[k][0]} label=${k.toUpperCase()} /></div>` : null}</li>`; })}</ul></div>` });
      rows.push({ id: 'seed', ok: null, label: 'Add your test addresses', body: html`<p className="gol-sub">Up to 25 emails or phone numbers. Tests go only to these, never to a customer.</p>` });
      rows.push({ id: 'test', ok: null, label: 'Send yourself a test', body: html`<p className="gol-sub">In your own workspace this sends “${nm}” to your test addresses, marked “[Test]”. Nothing is sent from the sample workspace.</p>` });
      var sp0 = G0.smsConsent(w);
      if (launchSms) {
      rows.push({ id: 'sms-sender', ok: null, label: 'Connect Twilio and a sender number', body: html`<p className="gol-sub">For texts you connect Twilio with a from number or a messaging service. I then read what kind of number it is, a toll-free number or a local 10DLC one, and whether carriers approved it. US carriers block texts from a number that is not registered.</p>` });
      rows.push({ id: 'sms-rules', ok: null, label: 'Confirm STOP and HELP', body: html`<p className="gol-sub">A reply of ${G0.STOP_WORDS.join(', ')} turns texts off for that person at once. HELP gets a reply that says how to stop. I check that Twilio sends those replies to this app.</p>` });
      rows.push({ id: 'sms-consent', ok: null, label: 'See who agreed to texts', body: html`<p className="gol-sub">${sp0.people ? 'In this sample workspace ' + plural(sp0.people, 'person', 'people') + ' agreed to texts. Only they would get one, and never anyone who replied STOP.' : 'Nobody in this sample workspace has agreed to texts.'}</p>` });
      rows.push({ id: 'sms-test', ok: null, label: 'Send yourself a test text', body: html`<p className="gol-sub">In your own workspace this sends the text to the phone numbers on your test list, marked “[Test]”. Nothing is sent from the sample workspace.</p>` });
      }
    }

    /* round 5: one step at a time. The step you are on follows your progress until you move it; the pane header says "Step 2 of 6". */
    var firstOpen = rows.findIndex(function (r) { return real && !r.ok && !r.opt; });
    var stepKey = (p.thread ? p.thread.id : 'x') + ':' + (part.mode || '') + ':' + (part.campaignId || ''), sst = useState(STEP_AT[stepKey] === undefined ? null : STEP_AT[stepKey]), stepSet = sst[0];
    function setStep(i) { STEP_AT[stepKey] = i; sst[1](i); }   // kept outside the component: a resolved turn re-mounts it, and you stay on your step
    var total = rows.length, defIdx = real ? (firstOpen >= 0 ? firstOpen : total - 1) : 0, curI = Math.max(0, Math.min(total - 1, stepSet === null ? defIdx : stepSet));
    useEffect(function () { if (STEP_AT[stepKey] === undefined && !(real && rd.loading) && total) setStep(defIdx); }, [rd.loading, total]);   // the step you opened on stays put when it turns green; you move on with Next step
    useEffect(function () {
      var CP = MC.ui && MC.ui.companion; if (!CP || !CP.setNote || !total) return undefined;
      CP.setNote('Step ' + (curI + 1) + ' of ' + total);
      return function () { CP.setNote(''); };
    }, [curI, total]);
    if (real && rd.loading) return html`<div className="gl" data-part="golive" data-state="loading"><p className="cp-state">Reading your connections and your sending domain.</p></div>`;
    var r = rows[curI] || rows[0], state = r ? (r.ok === null ? 'example' : (r.ok ? 'done' : 'todo')) : 'done', last = curI >= total - 1;
    var goStep = function (i) { setStep(Math.max(0, Math.min(total - 1, i))); };
    return html`<div className="gl" data-part="golive" data-mode=${real ? 'real' : 'sample'} data-ready=${ready ? 'true' : 'false'} data-step=${curI + 1} data-steps=${total}>
      ${real ? null : html`<p className="gol-tag">Walk-through. Nothing is sent from the sample workspace.</p>`}
      ${rows.map(function (r2, i) {
        var st2 = r2.ok === null ? 'example' : (r2.ok ? 'done' : 'todo');
        /* every step stays in the page (so state is readable); only the current one is shown */
        return html`<section key=${r2.id} hidden=${i !== curI} className=${cx('gol-row', 'gol-step', 'is-' + st2)} data-row=${r2.id} data-state=${st2} aria-labelledby=${'gol-step-h-' + r2.id}>
          <h3 className="gol-row-h" id=${'gol-step-h-' + r2.id}><span className=${cx('gol-mark', 'is-' + st2)} aria-hidden="true">${st2 === 'done' ? '\u2713' : (i + 1)}</span><b>${r2.label}</b><span className="gol-sr">${' (step ' + (i + 1) + ' of ' + total + (real ? (st2 === 'done' ? ', done' : ', to do') : '') + ')'}</span></h3>
          ${r2.body || null}
          ${!real && SAMPLE_DONE[r2.id] ? html`<p className="gol-done" data-sample-done=${r2.id}><span className="gol-mark is-done" aria-hidden="true">\u2713</span> ${SAMPLE_DONE[r2.id]} <span className="gol-opt">example</span></p>` : null}
        </section>`;
      })}
      <div className="gol-nav" role="group" aria-label="Steps">
        <${Btn} kind="ghost" size="sm" className="gol-back" disabled=${curI <= 0} onClick=${function () { goStep(curI - 1); }}>Back<//>
        ${last ? null : html`<${Btn} kind=${state === 'todo' ? 'secondary' : 'primary'} size="sm" className="gol-next" onClick=${function () { goStep(curI + 1); }}>${state === 'todo' ? 'Skip for now' : 'Next step'}<//>`}
      </div>
      ${last ? (real ? html`<div className="gol-go">
        ${ready && !asked && rd.mode !== 'live' ? html`<${Btn} kind="primary" size="sm" className="gol-ask-live" onClick=${askLive}>Ask me to switch to live<//>`
          : (rd.mode === 'live' ? html`<p className="gol-sub">Sending is live.</p>` : (asked ? html`<p className="cp-state">I asked for your decision below.</p>` : html`<p className="gol-sub">The last step appears here when the rest is done.</p>`))}</div>`
        : html`<div className="gol-go"><${Btn} kind="primary" size="sm" className="gol-practice" onClick=${practice} disabled=${resolved(p, 'practice') === 'applied' && held.length > 0}>Show me what the team does if a send goes badly<//>
          ${practiceMsg === 'done' || held.length ? html`<p className="gol-msg is-good" role="status" id="gol-practice-note">${held.length ? 'I paused \u201c' + G0.sendName(w, G0.sends(w).filter(function (x) { return x.ref === held[0].ref; })[0]) + '\u201d: ' + (held[0].reason || 'it crossed a limit') + '. It is in your inbox, with Undo.' : 'The practice send is fine, so nothing was paused.'}</p>
            <${Btn} kind="ghost" size="sm" onClick=${function () { MC.nav.go('approvals'); }}>Open the inbox<//>` : html`<p className="gol-sub">A practice send of 400 emails with made-up results, to show the same watcher the real workspace has.</p>`}</div>`) : null}
    </div>`;
  }

  /* ======================= the decision ======================= */
  function GoLiveDecision(p) {
    useWorldTick();
    var part = p.part, real = isReal(), w = world(), rd = useReady(real), G0 = G(), nx = G0.nextSend(w);
    var cs = useState(false), confirm = cs[0], setConfirm = cs[1], bs = useState(''), busy = bs[0], setBusy = bs[1], es = useState(''), err = es[0], setErr = es[1];
    var st = resolved(p, 'live');
    var isOwner = rd.role === 'owner', live = rd.mode === 'live';
    function setMode(mode) {
      setBusy(mode); setErr('');
      api().request('PATCH', '/api/workspace', { workspace: wsId(), body: { settings: { sendMode: mode } } }).then(function (r) {
        setBusy(''); setConfirm(false);
        if (!r.ok) { setErr((r.data && (r.data.message || r.data.error)) || r.error || 'That did not go through.'); return; }
        try { MC.real.refreshSettings(); } catch (e) { report(e); }
        rd.reload(); if (mode === 'live') resolve(p, 'live', 'applied'); else resolve(p, 'live', 'undone');
        toast({ text: mode === 'live' ? 'Sending is live.' : 'Back to test sending.', tone: 'good', actions: mode === 'live' ? [{ label: 'Undo', kind: 'run', run: function () { setMode('test'); } }] : [] });
      });
    }
    var table = nx && nx.rows.length ? html`<table className="cp-tbl gol-tbl"><caption className="cp-sr">Who the next send reaches</caption><thead className="cp-sr"><tr><th scope="col">Send</th><th scope="col">People</th></tr></thead>
      <tbody>${nx.rows.map(function (r) { return html`<tr key=${r.channel}><th scope="row">${nx.name}, ${r.label}</th><td className="num">${num(r.sendable)} of ${num(r.audience)} in the audience</td></tr>`; })}</tbody></table>` : null;
    if (!real) return html`<div className="gl gol-dec" data-part="golivedec" data-mode="sample">${table}
      <p className="gol-sub">In your own workspace an owner approves this here. Until then it stays in test mode, and a test mode send reaches only the test addresses.</p></div>`;
    return html`<div className="gl gol-dec" data-part="golivedec" data-mode="real">${table}
      ${live || st === 'applied' ? html`<p className="cp-state" role="status">Sending is live. I watch every send and pause one that bounces or draws complaints.</p>
          <div className="gol-acts"><${Btn} kind="secondary" size="sm" className="gol-back" busy=${busy === 'test'} onClick=${function () { setMode('test'); }}>Switch back to test sending<//></div>`
        : (!rd.loaded ? html`<p className="cp-state">Reading your role.</p>`
          : (!isOwner ? html`<p className="gol-sub">Only a workspace owner can switch sending to live. Ask an owner to open this page.</p>`
            : (confirm ? html`<${ui('InlineConfirm')} id="gol-confirm" tone="crit" confirmLabel="Switch to live" busy=${busy === 'live'} message=${'Switch to live? ' + (nx ? plural(nx.total, 'person', 'people') + ' may get the next send.' : 'Nothing is scheduled yet.')}
                onConfirm=${function () { setMode('live'); }} onCancel=${function () { setConfirm(false); }} />`
              : html`<div className="gol-acts"><${Btn} kind="primary" size="sm" className="gol-live" onClick=${function () { setConfirm(true); }}>Switch to live<//>
                  <${Btn} kind="ghost" size="sm" className="gol-stay" onClick=${function () { resolve(p, 'live', 'dismissed'); }}>Stay in test<//></div>`)))}
      ${st === 'dismissed' && !live ? html`<p className="cp-state">Staying in test sending.</p>` : null}
      ${err ? html`<p className="gol-err" role="alert">${err}</p>` : null}</div>`;
  }

  function register() {
    var CP = MC.ui.companion; if (!CP || !CP.register || register.done) return;
    register.done = true; CP.register('golive', GoLive); CP.register('golivedec', GoLiveDecision);
  }
  register();

  /* ======================= held sends (Deliverability) ======================= */
  UI.HeldSends = function HeldSends() {
    useWorldTick();
    var w = world(), G0 = G(), held = G0 ? G0.held(w) : [], sends = G0 ? G0.sends(w).filter(function (r) { return !r.test; }) : [];
    if (!held.length && !sends.length) return null;
    var Det = ui('Details');
    function resume(h) { var r = MC.store.dispatch({ type: 'send/hold', payload: { ref: h.ref, held: false } }); if (!r || !r.ok) toast({ text: (r && r.error) || 'That did not go through.', tone: 'crit', actions: [] }); else toast({ text: 'Resumed.', tone: 'good', actions: [{ label: 'Undo', kind: 'run', run: function () { return MC.store.dispatch({ type: 'send/hold', payload: { ref: h.ref, campaignId: h.campaignId, channel: h.channel, held: true, reason: h.reason } }); } }] }); }
    return html`<section className="gol-held" id="dl-sends" aria-labelledby="gol-held-h">
      <h3 className="dl-h3" id="gol-held-h">Sends, and what came back</h3>
      ${held.length ? html`<ul className="gol-held-l">${held.map(function (h) {
        var rec = w.golive && w.golive.sends[h.ref];
        return html`<li key=${h.ref} className="gol-held-r" data-ref=${h.ref}><span className="gol-held-t"><b>${rec ? G0.sendName(w, rec) : 'A send'}</b> is paused. ${h.reason || ''}</span>
          <${Btn} kind="secondary" size="sm" className="gol-resume" onClick=${function () { resume(h); }}>Resume<//></li>`; })}</ul>` : null}
      ${sends.length ? html`<table className="dl-table gol-sends"><caption className="dl-muted">Delivery results, newest first</caption>
        <thead><tr><th scope="col">Send</th><th scope="col">Sent</th><th scope="col">Delivered</th><th scope="col">Opened</th><th scope="col">Clicked</th><th scope="col">Bounced</th><th scope="col">Complaints</th></tr></thead>
        <tbody>${sends.slice(0, 8).map(function (r) { return html`<tr key=${r.ref} data-ref=${r.ref}><th scope="row">${G0.sendName(w, r)}${r.practice ? ' (practice)' : ''}</th><td className="num">${num(r.sent)}</td><td className="num">${num(r.delivered)}</td><td className="num">${num(r.opened)}</td><td className="num">${num(r.clicked)}</td><td className="num">${num(r.bounced)}</td><td className="num">${num(r.complained)}</td></tr>`; })}</tbody></table>` : null}
    </section>`;
  };

  /* ======================= the entry on Settings ======================= */
  UI.GoLiveEntry = function GoLiveEntry() {
    var PA = ui('PageAgent'); if (!PA || !G()) return null;
    var real = isReal();
    return html`<${PA} id="golive" route="settings" object=${{ kind: 'sending', id: 'golive' }} part="sending" label="going live" roleId="steward" className="gol-entry"
      entry=${real ? 'Take me live' : 'Walk me through going live'} intro=${G().intro} />`;
  };
})();
