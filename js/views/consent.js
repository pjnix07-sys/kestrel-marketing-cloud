/* Marketing Cloud - consent ledger and preference choices (Phase 7, lane N5, F16): MC.views.ConsentLedger and MC.views.PersonConsent.
   ConsentLedger is the workspace view (Settings → Compliance and sending): who can be messaged, how many of them have a recorded proof, the
   newest changes, and the rules for new consent. PersonConsent is one person's record on the customer view: state, source and proof per channel,
   a change that needs proof, their topics and how often they want to hear from you, and their history. Everything is a logged action
   (consent/record, consent/prefs, consent/settings) and can be undone. */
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
  function stamp(t) { return t == null ? 'Before this workspace' : (MC.time && MC.time.stampLabel ? MC.time.stampLabel(t) : String(t)); }
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } }
  function Btn(p) { var B = ui('Button'); return h`<${B} ...${p}>${p.children}<//>`; }
  function Msg(p) { return p.msg ? h`<p className=${cx('lc-msg', p.msg.good ? 'is-good' : 'is-crit')} role="status">${p.msg.text}</p>` : null; }
  var STATE_TEXT = { granted: 'Opted in', withdrawn: 'Withdrawn', none: 'No consent' };
  var CHN = { email: 'Email', sms: 'SMS', push: 'Push' };

  function ConsentLedger() {
    var React = R(), CS = MC.consent, Table = ui('DataTable');
    MC.hooks.useSelect(function (w) { return w.consent ? w.consent.ver : 0; });
    MC.hooks.useSelect(function (w) { return w.rev ? w.rev.profiles : 0; });
    var w = world(), cov = CS.coverage(w), set = CS.settings(w), log = ((w.consent && w.consent.log) || []).slice(-12).reverse();
    var ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    function setDoi(v) { var r = dispatch('consent/settings', { patch: { doubleOptIn: v } }); setMsg(r.ok ? { good: true, text: v ? 'Saved. New email sign-ups must confirm by email first.' : 'Saved.' } : { good: false, text: r.error }); }
    return h`<div className="lc-consent" id="lc-consent">
      <p className="lc-muted">Consent is a record: who agreed, on which channel, where it came from and the proof. People who came in with your customer list have a consent flag but no separate proof until you record one.</p>
      <table className="lc-table" id="lc-cov"><caption className="lc-muted">Who you can message</caption>
        <thead><tr><th scope="col">Channel</th><th scope="col">Opted in</th><th scope="col">With a recorded proof</th><th scope="col">On the customer list only</th></tr></thead>
        <tbody>${['email', 'sms', 'push'].map(function (c) { return h`<tr key=${c}><th scope="row">${CHN[c]}</th><td className="num">${num(cov[c].consented)}</td><td className="num">${num(cov[c].withProof)}</td><td className="num">${num(cov[c].onFileOnly)}</td></tr>`; })}</tbody></table>
      <label className="lc-check"><input type="checkbox" id="lc-doi" checked=${set.doubleOptIn} onChange=${function (e) { setDoi(e.target.checked); }} />
        <span>Ask new email sign-ups to confirm by email first (double opt-in)</span></label>
      <${Msg} msg=${msg} />
      <p className="lc-muted" id="lc-oneclick"><strong>One-click unsubscribe.</strong> In live sending every marketing email carries the List-Unsubscribe and List-Unsubscribe-Post headers (RFC 8058) and an unsubscribe link in the body. Either one records the withdrawal here with its source, and the person is not sent anything more.</p>
      <h3 className="lc-h3">Latest changes</h3>
      ${log.length ? h`<table className="lc-table" id="lc-log"><thead><tr><th scope="col">When</th><th scope="col">Person</th><th scope="col">Channel</th><th scope="col">Now</th><th scope="col">Source</th><th scope="col">Proof</th></tr></thead><tbody>
        ${log.map(function (e) { var idx = w.profiles.id.indexOf ? Array.prototype.indexOf.call(w.profiles.id, e.person) : -1;
          return h`<tr key=${e.id}><td>${stamp(e.tick)}</td><td>${idx >= 0 ? h`<button type="button" className="lc-link" onClick=${function () { MC.nav.go('audiences', { profileIdx: idx }); }}>${MC.profile ? MC.profile.displayName(w, idx) : e.person}</button>` : e.person}</td><td>${CHN[e.channel]}</td><td>${STATE_TEXT[e.state]}</td><td>${CS.SOURCE_TEXT[e.source] || e.source}</td><td>${e.proof}</td></tr>`; })}</tbody></table>`
        : h`<p className="lc-muted">No changes recorded yet. Edit a person’s consent on their customer page, and it shows up here.</p>`}
    </div>`;
  }

  function PersonConsent(p) {
    var React = R(), CS = MC.consent, Select = ui('Select');
    MC.hooks.useSelect(function (w) { return w.consent ? w.consent.ver : 0; });
    MC.hooks.useSelect(function (w) { return w.rev ? w.rev.profiles : 0; });
    var w = world(), i = p.idx, id = w.profiles.id[i], set = CS.settings(w), pf = (w.consent && w.consent.prefs && w.consent.prefs[id]) || {};
    var ed = React.useState(null), edit = ed[0], setEdit = ed[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    function record() {
      var r = dispatch('consent/record', { idx: i, channel: edit.channel, state: edit.state, source: 'manual', proof: edit.proof });
      setMsg(r.ok ? { good: true, text: 'Recorded with your proof.' } : { good: false, text: r.error });
      if (r.ok) setEdit(null);
    }
    function topic(tid, on) { var t = {}; t[tid] = on; var r = dispatch('consent/prefs', { idx: i, topics: t }); setMsg(r.ok ? { good: true, text: 'Saved their choice.' } : { good: false, text: r.error }); }
    function freq(ch, v) { var f = {}; f[ch] = v; var r = dispatch('consent/prefs', { idx: i, freq: f }); setMsg(r.ok ? { good: true, text: 'Saved their choice.' } : { good: false, text: r.error }); }
    var hist = CS.history(w, i).slice(0, 6);
    return h`<section className="pf-card" aria-labelledby="pf-cl-h" id="pf-consent-ledger">
      <h2 className="pf-h2" id="pf-cl-h">Consent record</h2>
      <ul className="lc-rows">${['email', 'sms', 'push'].map(function (ch) {
        var rec = CS.recordFor(w, i, ch);
        return h`<li key=${ch} className="lc-row"><strong>${CHN[ch]}</strong><span className="lc-row-text">${STATE_TEXT[rec.state]}. ${rec.sourceText}${rec.tick != null ? ', ' + stamp(rec.tick) : ''}. <span className="lc-muted">${rec.proof}</span></span>
          <${Btn} kind="ghost" size="sm" onClick=${function () { setEdit({ channel: ch, state: rec.state === 'granted' ? 'withdrawn' : 'granted', proof: '' }); setMsg(null); }}>Change<//></li>`; })}</ul>
      ${edit ? h`<div className="lc-add" role="group" aria-label="Change consent with proof">
        <div><label className="lc-label" htmlFor="lc-ed-state">${CHN[edit.channel]} consent</label>
          <${Select} id="lc-ed-state" value=${edit.state} options=${[{ value: 'granted', label: 'Opted in' }, { value: 'withdrawn', label: 'Withdrawn' }, { value: 'none', label: 'No consent' }]} onChange=${function (v) { setEdit(Object.assign({}, edit, { state: v })); }} /></div>
        <div><label className="lc-label" htmlFor="lc-ed-proof">How do you know? (required)</label>
          <input id="lc-ed-proof" className="lc-input" type="text" maxLength="300" value=${edit.proof} placeholder="Signed up at the counter, form 214" onChange=${function (e) { setEdit(Object.assign({}, edit, { proof: e.target.value })); }} /></div>
        <${Btn} kind="primary" id="lc-ed-save" disabled=${edit.proof.trim().length < 5} onClick=${record}>Record change<//>
        <${Btn} kind="ghost" onClick=${function () { setEdit(null); }}>Cancel<//></div>` : null}
      <h3 className="lc-h3">What they want to hear</h3>
      <fieldset className="lc-fieldset"><legend className="lc-muted">Topics</legend>${set.topics.map(function (t) {
        return h`<label key=${t.id} className="lc-check"><input type="checkbox" checked=${!(pf.topics && pf.topics[t.id] === false)} onChange=${function (e) { topic(t.id, e.target.checked); }} /><span>${t.label}</span></label>`; })}</fieldset>
      <div className="lc-row-inline">${['email', 'sms', 'push'].map(function (ch) {
        return h`<div key=${ch}><label className="lc-label" htmlFor=${'lc-fq-' + ch}>${CHN[ch]} frequency</label>
          <${Select} id=${'lc-fq-' + ch} value=${(pf.freq && pf.freq[ch]) || 'all'} options=${CS.FREQ.map(function (f) { return { value: f.id, label: f.label }; })} onChange=${function (v) { freq(ch, v); }} /></div>`; })}</div>
      <${Msg} msg=${msg} />
      ${hist.length ? h`<h3 className="lc-h3">History</h3><ul className="lc-list">${hist.map(function (e) { return h`<li key=${e.id}>${stamp(e.tick)}: ${CHN[e.channel]} ${STATE_TEXT[e.state].toLowerCase()} (${CS.SOURCE_TEXT[e.source] || e.source}). ${e.proof}</li>`; })}</ul>` : null}
    </section>`;
  }
  MC.views.ConsentLedger = ConsentLedger; MC.views.PersonConsent = PersonConsent;
})();
