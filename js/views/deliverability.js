/* Marketing Cloud - Deliverability (Phase 7, lane N5): Settings → Deliverability, MC.views.deliverability.
   One verdict and the next thing to do, then the evidence: sender authentication (SPF, DKIM, DMARC) with the records to add, spam complaints
   against the 0.1% target and the 0.3% limit, bounces, the warm-up plan and the daily email limit. Numbers come from what someone enters from
   Google Postmaster Tools or the sending provider (nothing is invented); the guard agent drafts a throttle for you to review when complaints
   pass the target. Reads MC.deliverability (js/core/deliverability.js); changes are logged actions. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  function R() { return window.React; }
  function h() { return MC.html.apply(null, arguments); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function num(n) { return MC.fmt ? MC.fmt.num(Math.round(n)) : String(Math.round(n)); }
  function world() { return MC.store.getState(); }
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } }
  function Btn(p) { var B = ui('Button'); return h`<${B} ...${p}>${p.children}<//>`; }
  var STAT = { good: 'Passing', warn: 'Needs attention', crit: 'Past the limit', unknown: 'Not known' };

  // From /api/sending/domains: { spf, dkim, dmarc } as true (every record verified), false (a record is missing or pending) or null (not reported).
  function authFrom(groups) {
    var out = { spf: null, dkim: null, dmarc: null }, recs = [];
    (groups || []).forEach(function (g) { (g.domains || []).forEach(function (d) { (d.records || []).forEach(function (r) { recs.push(r); }); }); });
    ['spf', 'dkim', 'dmarc'].forEach(function (k) {
      var m = recs.filter(function (r) { return new RegExp(k, 'i').test(r.record || ''); });
      if (m.length) out[k] = m.every(function (r) { return /verif|valid|ok/i.test(r.status || ''); });
    });
    return out;
  }
  function useAuth(p) {
    var React = R(), st = React.useState({ auth: p.sample ? { spf: true, dkim: true, dmarc: null } : { spf: null, dkim: null, dmarc: null }, records: [], loaded: p.sample });
    React.useEffect(function () {
      if (p.sample || !p.api) return undefined;
      var live = true;
      p.api.get('/api/sending/domains').then(function (g) {
        if (!live) return;
        var recs = []; (g || []).forEach(function (x) { (x.domains || []).forEach(function (d) { (d.records || []).forEach(function (r) { if (!/verif|valid|ok/i.test(r.status || '')) recs.push(r); }); }); });
        st[1]({ auth: authFrom(g), records: recs, loaded: true });
      }, function () { if (live) st[1]({ auth: { spf: null, dkim: null, dmarc: null }, records: [], loaded: true }); });
      return function () { live = false; };
    }, [p.wsId]);
    return st[0];
  }

  function Verdict(p) {
    var v = p.verdict, prop = MC.deliverability.proposeThrottle(world());
    return h`<section className=${cx('dl-verdict', 'is-' + v.tone)} id="dl-verdict" aria-labelledby="dl-verdict-h">
      <p className="dl-word" id="dl-verdict-h"><span className="dl-dot" aria-hidden="true"></span>${v.word}</p>
      <p className="dl-reason" id="dl-reason">${v.reason}</p>
      <p className="dl-next" id="dl-next"><strong>Next:</strong> ${v.next}</p>
      ${prop ? h`<div className="dl-propose" id="dl-propose"><p>${prop.reason}</p>
        <${Btn} kind="primary" id="dl-throttle-now" onClick=${function () { var r = dispatch('deliverability/throttle', { dailyCap: prop.dailyCap, reason: prop.reason }); if (!r.ok) p.onMsg({ good: false, text: r.error }); else p.onMsg({ good: true, text: 'Email is capped at ' + num(prop.dailyCap) + ' a day. Undo it from the log if you change your mind.' }); }}>Cap email at ${num(prop.dailyCap)} a day<//>
        <span className="dl-muted"> The guard agent drafts this for you in the inbox too.</span></div>` : null}
    </section>`;
  }

  function Signals(p) {
    var React = R(), st = React.useState({ spam: '', bounce: '', source: 'postmaster' }), d = st[0], setD = st[1], Select = ui('Select');
    var cur = MC.deliverability.state(world()).signals;
    function save() {
      var spam = parseFloat(d.spam) / 100, bounce = d.bounce === '' ? undefined : parseFloat(d.bounce) / 100;
      var r = dispatch('deliverability/signals', { spamRate: spam, bounceRate: bounce, source: d.source });
      p.onMsg(r.ok ? { good: true, text: 'Saved.' } : { good: false, text: r.error });
    }
    return h`<div className="dl-form" role="group" aria-label="Enter what the mailbox provider shows">
      <p className="dl-muted">Mailbox providers publish these in Google Postmaster Tools or Yahoo Sender Hub, and your sending provider shows them too. Enter the latest numbers as percentages.${cur ? ' Last entered ' + (MC.time ? MC.time.stampLabel(cur.asOf) : '') + ': complaints ' + MC.deliverability.pct(cur.spamRate) + '.' : ''}</p>
      <div className="dl-row">
        <div><label className="dl-label" htmlFor="dl-spam">Spam complaints (%)</label><input id="dl-spam" className="dl-input" inputMode="decimal" value=${d.spam} placeholder="0.05" onChange=${function (e) { setD(Object.assign({}, d, { spam: e.target.value })); }} /></div>
        <div><label className="dl-label" htmlFor="dl-bounce">Bounces (%, optional)</label><input id="dl-bounce" className="dl-input" inputMode="decimal" value=${d.bounce} placeholder="0.8" onChange=${function (e) { setD(Object.assign({}, d, { bounce: e.target.value })); }} /></div>
        <div><label className="dl-label" htmlFor="dl-source">From</label><${Select} id="dl-source" value=${d.source} options=${[{ value: 'postmaster', label: 'Postmaster Tools or Sender Hub' }, { value: 'provider', label: 'My sending provider' }, { value: 'manual', label: 'My own count' }]} onChange=${function (v) { setD(Object.assign({}, d, { source: v })); }} /></div>
        <${Btn} kind="secondary" id="dl-save" disabled=${!(parseFloat(d.spam) >= 0)} onClick=${save}>Save numbers<//>
      </div></div>`;
  }

  function Evidence(p) {
    var v = p.verdict;
    return h`<table className="dl-table" id="dl-rows"><caption className="dl-muted">What the verdict is based on</caption>
      <thead><tr><th scope="col">Check</th><th scope="col">Now</th><th scope="col">Status</th><th scope="col">What it means</th></tr></thead>
      <tbody>${v.rows.map(function (r) { return h`<tr key=${r.id}><th scope="row">${r.label}</th><td className="num">${r.value}</td><td><span className=${cx('dl-chip', 'is-' + (r.status === 'good' ? 'good' : r.status === 'warn' ? 'warn' : r.status === 'crit' ? 'crit' : 'unknown'))}>${STAT[r.status] || r.status}</span></td><td>${r.note}</td></tr>`; })}</tbody></table>`;
  }

  function Warmup() {
    var React = R(), D = MC.deliverability, w = world(), ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    if (!w || !w.meta) return null;   // the workspace is reloading (a real workspace swaps its world)
    var s = D.state(w);
    var plan = D.warmupPlan((s.warmup && s.warmup.startVol) || 200, 10);
    var on = !!(s.warmup && s.warmup.on), day = Math.floor(w.meta.tick / 24);
    function toggle() { var r = dispatch('deliverability/warmup', { on: !on, startVol: 200 }); setMsg(r.ok ? { good: true, text: on ? 'Warm-up ended.' : 'Warm-up started. Email grows from 200 a day.' } : { good: false, text: r.error }); }
    return h`<div id="dl-warmup"><p className="dl-muted">A new sending domain starts with small volumes and grows about 40% a day, so mailbox providers learn to trust it. While warm-up is on, the daily email limit follows this plan and everything over it waits for tomorrow.</p>
      <${Btn} kind="secondary" id="dl-warm-toggle" onClick=${toggle}>${on ? 'End warm-up' : 'Start warm-up'}<//>
      ${msg ? h`<p className=${cx('dl-msg', msg.good ? 'is-good' : 'is-crit')} role="status">${msg.text}</p>` : null}
      <table className="dl-table"><caption className="dl-muted">${on ? 'Today’s limit: ' + num(D.capToday(w, day)) + ' emails' : 'The plan, if you start it'}</caption><thead><tr><th scope="col">Day</th><th scope="col">Emails at most</th></tr></thead>
        <tbody>${plan.map(function (x) { return h`<tr key=${x.day}><td className="num">${x.day}</td><td className="num">${num(x.cap)}</td></tr>`; })}</tbody></table></div>`;
  }

  function Page(p) {
    var React = R(), sample = !p.workspace || p.workspace.kind !== 'real', Sec = MC.settings && MC.settings.Section;
    MC.hooks.useSelect(function (w) { return w && w.deliverability ? w.deliverability.ver : 0; });
    MC.hooks.useSelect(function (w) { return w && w.meta ? w.meta.tick : 0; });
    var au = useAuth({ sample: sample, api: p.api, wsId: p.workspace && p.workspace.id }), ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    if (!world() || !world().meta) return null;   // the workspace is reloading
    var w = world(), D = MC.deliverability, v = D.verdict(w, au.auth), s = D.state(w);
    var body = h`<div className="dl" id="dl">
      <${Verdict} verdict=${v} onMsg=${setMsg} />
      ${msg ? h`<p className=${cx('dl-msg', msg.good ? 'is-good' : 'is-crit')} role="status">${msg.text}</p>` : null}
      <${Evidence} verdict=${v} />
      ${/* Lane S: sends the steward paused, and what came back */ MC.ui && MC.ui.HeldSends ? h`<${MC.ui.HeldSends} />` : null}
      ${au.records.length ? h`<div id="dl-fixes"><h3 className="dl-h3">Records to add</h3><p className="dl-muted">Add these at your DNS provider, then check again.</p>
        <ul className="dl-records">${au.records.map(function (r, k) { return h`<li key=${k}><strong>${r.record}</strong> <code>${r.type} ${r.name}</code> <code className="dl-val">${r.value}</code></li>`; })}</ul></div>` : null}
      ${s.throttle ? h`<p className="dl-now" id="dl-throttle">Email is capped at <strong className="num">${num(s.throttle.dailyCap)}</strong> a day. ${s.throttle.reason}
        <${Btn} kind="ghost" size="sm" id="dl-lift" onClick=${function () { dispatch('deliverability/throttle', { dailyCap: null }); }}>Lift the limit<//></p>` : null}
      <${MC.ui.Details} id="dl-signals" summary="Enter what Postmaster Tools or your provider shows"><${Signals} onMsg=${setMsg} /><//>
      <${MC.ui.Details} id="dl-warm" summary="Warm-up for a new sending domain"><${Warmup} /><//>
    </div>`;
    return Sec ? h`<${Sec} id="deliverability" title="Deliverability" sample=${sample} lede="Is your email landing in the inbox, and what to do if not.">${body}<//>` : body;
  }
  MC.views.deliverability = Page;

  // Settings registers this as a section (settings.js calls MC.settingsN5.register(MC.settings), like the Developers section).
  var N5 = MC.settingsN5 = MC.settingsN5 || {};
  N5.register = function (S) {
    if (!S || N5._registered === S) return;
    N5._registered = S; S.ORDER.deliverability = 62;
    S.register({ id: 'deliverability', label: 'Deliverability', order: 62, Component: Page });
  };
  if (MC.settings && MC.settings.register) N5.register(MC.settings);
})();
