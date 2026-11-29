/* Marketing Cloud - Brand depth screens (Phase 7 wave 2, lane W4): brands and sub-brands, tone presets per audience, claim evidence with
   expiry, legal approval records and the compliance report over time. MC.views.brandDepth = { Brands, Evidence, Compliance, Switcher }.
   The Brand & Compliance Reviewer owns the evidence and the report; every change is a logged action (cx/*). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var V = MC.views.brandDepth = MC.views.brandDepth || {};
  var ELL = '…', DOT = '·';
  function h() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function X() { return MC.cdx; }
  function str(x) { return typeof x === 'string' ? x : (x == null ? '' : String(x)); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function clip(s, n) { s = str(s); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + ELL : s; }
  // The world is one mutable root, so subscribe to the slices these screens read and hand back the live world.
  function useW() {
    MC.hooks.useShallow(function (w) { return { a: w.cdx, b: w.content, c: w.assets, d: w.brandBook, e: w.guardrails, f: w.campaigns, g: w.variants, h: w.segments, i: w.gates, j: w.meta && w.meta.tick, k: w.catalog, l: w.prefs }; });
    return MC.store.getState();
  }
  function dispatch(type, payload) {
    try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  function Btn(p) { var C = MC.ui.Button; return C ? h`<${C} ...${p}>${p.children}<//>` : h`<button type="button" onClick=${p.onClick} disabled=${p.disabled}>${p.children}</button>`; }
  function Details(p) { var D = MC.ui.Details; return D ? h`<${D} ...${p}>${p.children}<//>` : h`<details><summary>${p.summary}</summary>${p.children}</details>`; }
  function CD() { return MC.views.contentDepth; }
  function Msg(p) { return CD() ? h`<${CD().Msg} msg=${p.msg} />` : null; }
  function who(id) { return (MC.catalog && MC.catalog.personaName ? MC.catalog.personaName(id) : id) || id; }

  /* ---------------- brand switcher (top of the Brand tab) ---------------- */
  function Switcher() {
    var w = useW();
    if (!w || !X()) return null;
    var bs = X().brands(w), act = X().activeBrand(w);
    if (bs.length < 2) return null;
    return h`<label className="cd-f cd-switch"><span>Brand</span><select id="cd-brand-switch" value=${act.id} onChange=${function (e) { dispatch('cx/brandSwitch', { id: e.target.value }); }}>
      ${bs.map(function (b) { return h`<option key=${b.id} value=${b.id}>${(b.parentId ? '  ' : '') + b.name}</option>`; })}</select></label>`;
  }
  V.Switcher = Switcher;

  /* ---------------- brands and tone ---------------- */
  var BLANK = { name: '', parentId: 'main', primary: '', accent: '', voiceNote: '', legal: '', emoji: 'off', banned: '' };
  function Brands() {
    var React = R(), w = useW(), ms = React.useState(null), msg = ms[0], setMsg = ms[1], fs = React.useState(BLANK), f = fs[0], setF = fs[1], es = React.useState(null), eid = es[0], setEid = es[1];
    if (!w || !X()) return h`<p className="ct-empty">Loading${ELL}</p>`;
    var bs = X().brands(w), act = X().activeBrand(w), segs = (w.segments.order || []).map(function (id) { return w.segments.byId[id]; }).filter(function (s) { return s && !s.archived; }).slice(0, 12);
    var tones = (MC.copy && MC.copy.TONES) || [], msgs = MC.content.messages(w).slice(0, 12), sl = X().slice(w);
    function set(k, v) { var o = Object.assign({}, f); o[k] = v; setF(o); }
    function res(r, ok) { setMsg(r.ok ? { tone: 'good', text: ok } : { tone: 'crit', text: r.error }); return r; }
    function save() {
      var p = { name: f.name, parentId: f.parentId === 'main' ? null : f.parentId, tokens: { primary: f.primary, accent: f.accent }, voiceNote: f.voiceNote, legal: f.legal, emoji: f.emoji,
        banned: f.banned.split(',').map(function (s) { return s.trim(); }).filter(Boolean) };
      if (eid) p.id = eid;
      var r = res(dispatch('cx/brandSave', p), eid ? 'Brand saved.' : 'Brand added. Messages use it once you set it below.');
      if (r.ok) { setF(BLANK); setEid(null); }
    }
    function edit(b) { setEid(b.id); setF({ name: b.name, parentId: b.parentId || 'main', primary: b.tokens.primary, accent: b.tokens.accent, voiceNote: b.voiceNote, legal: b.legal, emoji: b.emoji, banned: (b.banned || []).join(', ') }); }
    return h`<div className="cd">
      <p className="cd-lede" id="cd-brands-sentence">${bs.length > 1 ? plural(bs.length, 'brand') + ' in this workspace. Each message uses one brand, and its score follows that brand’s voice, words and legal line.' : 'One brand today. Add a sub-brand or a second brand when it needs its own colours, voice or legal line.'}</p>
      <ul className="cd-list" aria-label="Brands">${bs.map(function (b) {
        var n = b.main ? msgs.length : Object.keys(sl.brandOf).filter(function (k) { return sl.brandOf[k] === b.id; }).length;
        return h`<li key=${b.id}><span><b>${b.name}</b>${b.id === act.id ? ' (working in this one)' : ''} <span className="cd-dim">${b.parentId ? 'Sub-brand of ' + X().brand(w, b.parentId).name + ' ' + DOT + ' ' : ''}${b.main ? 'The brand book above' : (b.voiceNote ? clip(b.voiceNote, 70) : 'Uses the main voice') + ' ' + DOT + ' emoji ' + b.emoji + (b.legal ? ' ' + DOT + ' own legal line' : '')}${n && !b.main ? ' ' + DOT + ' ' + plural(n, 'message') : ''}</span>
          ${b.tokens && (b.tokens.primary || b.tokens.accent) ? h`<span className="cd-swatches" aria-label="Brand colours">${[b.tokens.primary, b.tokens.accent].filter(Boolean).map(function (c) { return h`<i key=${c} style=${{ background: c }} title=${c}></i>`; })}</span>` : null}</span>
          ${b.main ? null : h`<span className="cd-actions"><${Btn} size="sm" kind="ghost" onClick=${function () { edit(b); }}>Edit<//><${Btn} size="sm" kind="ghost" onClick=${function () { res(dispatch('cx/brandRemove', { id: b.id }), 'Brand removed.'); }}>Remove<//></span>`}</li>`; })}</ul>
      <${Details} summary=${eid ? 'Edit this brand' : 'Add a brand or sub-brand'} open=${eid ? true : undefined} id="cd-brand-form">
        <div className="cd-form"><label className="cd-f"><span>Name</span><input id="cd-br-name" maxLength="50" value=${f.name} onChange=${function (e) { set('name', e.target.value); }} /></label>
          <label className="cd-f"><span>Part of</span><select id="cd-br-parent" value=${f.parentId} onChange=${function (e) { set('parentId', e.target.value); }}>${bs.filter(function (b) { return b.id !== eid; }).map(function (b) { return h`<option key=${b.id} value=${b.id}>${b.name}</option>`; })}</select></label>
          <label className="cd-f"><span>Main colour</span><input id="cd-br-primary" placeholder="#1f6b4a" maxLength="7" value=${f.primary} onChange=${function (e) { set('primary', e.target.value); }} /></label>
          <label className="cd-f"><span>Accent colour</span><input id="cd-br-accent" placeholder="#c2571a" maxLength="7" value=${f.accent} onChange=${function (e) { set('accent', e.target.value); }} /></label>
          <label className="cd-f cd-wide"><span>How it sounds</span><textarea id="cd-br-voice" rows="2" maxLength="400" value=${f.voiceNote} onChange=${function (e) { set('voiceNote', e.target.value); }}></textarea></label>
          <label className="cd-f cd-wide"><span>Legal line for emails</span><input id="cd-br-legal" maxLength="300" value=${f.legal} onChange=${function (e) { set('legal', e.target.value); }} /></label>
          <label className="cd-f"><span>Emoji</span><select id="cd-br-emoji" value=${f.emoji} onChange=${function (e) { set('emoji', e.target.value); }}><option value="off">Off (the default)</option><option value="on">Allowed</option></select></label>
          <label className="cd-f cd-wide"><span>Extra words never to use (commas)</span><input id="cd-br-banned" value=${f.banned} onChange=${function (e) { set('banned', e.target.value); }} /></label>
          <p className="cd-actions"><${Btn} size="sm" kind="secondary" id="cd-br-save" onClick=${save}>${eid ? 'Save brand' : 'Add brand'}<//>${eid ? h`<${Btn} size="sm" kind="ghost" onClick=${function () { setEid(null); setF(BLANK); }}>Cancel<//>` : null}</p></div><//>
      <${Msg} msg=${msg} />
      <section className="cd-sec" aria-labelledby="cd-tone-h"><h3 id="cd-tone-h">Tone for each audience${bs.length > 1 ? ' (' + act.name + ')' : ''}</h3>
        <p className="cd-dim">Set a tone once and the Copy Drafter writes to that audience in it. Blank means the campaign decides.</p>
        <ul className="cd-list">${segs.map(function (s) { var cur = X().toneFor(w, s.id, act.id) || '';
          return h`<li key=${s.id}><span>${s.name}</span><label className="cd-f"><span className="cd-sr">Tone for ${s.name}</span><select value=${cur} data-aud=${s.id} onChange=${function (e) { res(dispatch('cx/toneSet', { audienceId: s.id, brandId: act.id, tone: e.target.value || null }), 'Tone saved.'); }}>
            <option value="">No preset</option>${tones.map(function (t) { return h`<option key=${t} value=${t}>${t.charAt(0).toUpperCase() + t.slice(1)}</option>`; })}</select></label></li>`; })}
          ${segs.length ? null : h`<li className="cd-dim">No audiences yet.</li>`}</ul></section>
      ${bs.length > 1 ? h`<${Details} summary="Which brand each message uses" id="cd-assign"><ul className="cd-list">${msgs.map(function (m) { var cur = X().brandOfMessage(w, m.id).id;
        return h`<li key=${m.id}><span>${m.name}</span><label className="cd-f"><span className="cd-sr">Brand for ${m.name}</span><select value=${cur} onChange=${function (e) { res(dispatch('cx/brandAssign', { messageId: m.id, brandId: e.target.value }), 'Saved.'); }}>${bs.map(function (b) { return h`<option key=${b.id} value=${b.id}>${b.name}</option>`; })}</select></label></li>`; })}</ul><//>` : null}
    </div>`;
  }
  V.Brands = Brands;

  /* ---------------- evidence and legal approvals ---------------- */
  function fingerprint(u8) { var s = ''; for (var i = 0; i < u8.length; i += 7) s += String.fromCharCode(u8[i]); return MC.util.hex8(MC.util.fnv1a(s + ':' + u8.length)); }
  function Evidence() {
    var React = R(), w = useW(), ms = React.useState(null), msg = ms[0], setMsg = ms[1], fs = React.useState({ claimId: '', name: '', kind: 'link', ref: '', expiry: '', size: 0 }), f = fs[0], setF = fs[1];
    var ns = React.useState({}), notes = ns[0], setNotes = ns[1];
    if (!w || !X()) return h`<p className="ct-empty">Loading${ELL}</p>`;
    var rows = X().claimsWithEvidence(w), recs = X().legalRecords(w).slice().reverse().slice(0, 12), real = !!(w.meta && w.meta.real);
    var claimId = f.claimId || (rows[0] && rows[0].claim.id) || '';
    function set(k, v) { var o = Object.assign({}, f); o[k] = v; setF(o); }
    function res(r, ok) { setMsg(r.ok ? { tone: 'good', text: ok } : { tone: 'crit', text: r.error }); return r; }
    function add() {
      var r = res(dispatch('cx/evidenceSave', { claimId: claimId, name: f.name, kind: f.kind, ref: f.ref, expiry: f.expiry, size: f.size || undefined }), 'Evidence added.');
      if (r.ok) setF({ claimId: claimId, name: '', kind: 'link', ref: '', expiry: '', size: 0 });
    }
    function pickFile(e) {
      var file = e.target.files && e.target.files[0]; if (!file) return;
      if (file.size > 5 * 1024 * 1024) { setMsg({ tone: 'crit', text: 'Files up to 5 MB.' }); return; }
      var fr = new FileReader();
      fr.onload = function () { var o = Object.assign({}, f, { kind: 'file', name: f.name || file.name.slice(0, 80), ref: fingerprint(new Uint8Array(fr.result)), size: file.size }); setF(o); };
      fr.readAsArrayBuffer(file);
    }
    return h`<div className="cd">
      <p className="cd-lede" id="cd-ev-sentence">${rows.length ? 'Every approved claim should have evidence behind it. When the evidence expires, copy that uses the claim fails its brand check until it is renewed.' : 'No approved claims yet. Add claims in the brand book, then attach their evidence here.'}</p>
      <ul className="cd-list" aria-label="Claims and evidence">${rows.map(function (x) {
        return h`<li key=${x.claim.id}><span><b>${clip(x.claim.text, 80)}</b> <span className=${cx('cd-pill', x.ev.state === 'ok' ? 'is-good' : (x.ev.state === 'none' ? 'is-dim' : 'is-warn'))}>${{ ok: 'Evidence current', soon: 'Evidence ends in ' + x.ev.days + ' days', expired: 'Evidence expired', none: 'No evidence' }[x.ev.state]}</span>
          ${x.ev.items.map(function (e) { return h`<span key=${e.id} className="cd-ev"><span>${e.name} ${DOT} ${e.kind === 'link' ? e.ref : 'file ' + e.ref}${e.expiry ? ' ' + DOT + ' until ' + e.expiry : ''}</span><${Btn} size="sm" kind="ghost" onClick=${function () { res(dispatch('cx/evidenceRemove', { id: e.id }), 'Evidence removed.'); }}>Remove<//></span>`; })}
          ${(function () { var lr = X().legalStatus(w, 'claim', x.claim.id); return lr ? h`<span className="cd-dim">Legal: ${lr.decision === 'approved' ? 'approved' : 'changes asked'} by ${who(lr.by)}${lr.note ? ' (' + clip(lr.note, 60) + ')' : ''}</span>` : h`<span className="cd-dim">No legal decision recorded.</span>`; })()}</span>
          <span className="cd-actions"><label className="cd-f"><span className="cd-sr">Note for ${x.claim.text}</span><input placeholder="Note (needed to ask for changes)" maxLength="300" value=${notes[x.claim.id] || ''} onChange=${function (e) { var o = Object.assign({}, notes); o[x.claim.id] = e.target.value; setNotes(o); }} /></label>
            <${Btn} size="sm" kind="secondary" onClick=${function () { res(dispatch('cx/legalRecord', { kind: 'claim', ref: x.claim.id, decision: 'approved', note: notes[x.claim.id] || '' }), 'Legal approval recorded. It is permanent and cannot be undone.'); }}>Record approval<//>
            <${Btn} size="sm" kind="ghost" onClick=${function () { res(dispatch('cx/legalRecord', { kind: 'claim', ref: x.claim.id, decision: 'changes', note: notes[x.claim.id] || '' }), 'Recorded: changes asked.'); }}>Ask for changes<//></span></li>`; })}</ul>
      ${rows.length ? h`<${Details} summary="Add evidence" id="cd-ev-add"><div className="cd-form">
        <label className="cd-f"><span>Claim</span><select id="cd-ev-claim" value=${claimId} onChange=${function (e) { set('claimId', e.target.value); }}>${rows.map(function (x) { return h`<option key=${x.claim.id} value=${x.claim.id}>${clip(x.claim.text, 60)}</option>`; })}</select></label>
        <label className="cd-f"><span>Name</span><input id="cd-ev-name" maxLength="80" value=${f.name} onChange=${function (e) { set('name', e.target.value); }} /></label>
        <label className="cd-f"><span>Link</span><input id="cd-ev-ref" placeholder="https://" value=${f.kind === 'link' ? f.ref : ''} onChange=${function (e) { var o = Object.assign({}, f, { kind: 'link', ref: e.target.value, size: 0 }); setF(o); }} /></label>
        <label className="cd-f"><span>Or a file (up to 5 MB)</span><input id="cd-ev-file" type="file" onChange=${pickFile} /></label>
        <label className="cd-f"><span>Evidence expires</span><input id="cd-ev-exp" type="date" value=${f.expiry} onChange=${function (e) { set('expiry', e.target.value); }} /></label>
        <p className="cd-dim">${f.kind === 'file' && f.ref ? 'File ' + f.ref + ' read (' + Math.round(f.size / 1024) + ' KB). ' : ''}${real ? 'Only the name and a fingerprint of the file are kept; keep the file itself in your document store.' : 'Sample workspace: only the name and a fingerprint are kept.'}</p>
        <${Btn} size="sm" kind="secondary" id="cd-ev-save" onClick=${add}>Add evidence<//></div><//>` : null}
      <${Msg} msg=${msg} />
      ${recs.length ? h`<section className="cd-sec" aria-labelledby="cd-lg-h"><h3 id="cd-lg-h">Legal approval records</h3><table className="cd-table"><thead><tr><th scope="col">When</th><th scope="col">What</th><th scope="col">Decision</th><th scope="col">By</th></tr></thead><tbody>
        ${recs.map(function (r) { var c = r.kind === 'claim' ? MC.brand.get(w).claims.filter(function (z) { return z.id === r.ref; })[0] : null, m = r.kind === 'message' ? MC.content.message(w, r.ref) : null;
          return h`<tr key=${r.id}><td>${MC.time.dayLabel(MC.time.dayOf(r.tick), { style: 'short' })}</td><td>${r.kind === 'claim' ? 'Claim: ' + clip(c ? c.text : r.ref, 50) : (r.kind === 'message' ? 'Message: ' + clip(m ? m.name : r.ref, 40) + (r.ver ? ' v' + r.ver : '') : 'Brand book')}</td><td>${r.decision === 'approved' ? 'Approved' : 'Changes asked'}${r.note ? ': ' + clip(r.note, 50) : ''}</td><td>${who(r.by)}</td></tr>`; })}</tbody></table></section>` : null}
    </div>`;
  }
  V.Evidence = Evidence;

  /* ---------------- compliance report ---------------- */
  function Compliance() {
    var w = useW();
    if (!w || !X()) return h`<p className="ct-empty">Loading${ELL}</p>`;
    var s = X().complianceSummary(w), max = s.series.reduce(function (m, r) { return Math.max(m, r.reviewed); }, 1);
    return h`<div className="cd">
      <p className="cd-lede" id="cd-comp-sentence">${s.text} <span className="cd-dim">Read from the Brand &amp; Compliance Reviewer’s logged reviews; as of today.</span></p>
      ${s.series.length ? h`<table className="cd-table" id="cd-comp-table"><caption className="cd-sr">Reviews by week</caption><thead><tr><th scope="col">Week of</th><th scope="col">Reviewed</th><th scope="col">Passed first look</th><th scope="col">Sent back</th><th scope="col">Findings</th><th scope="col">Approved over a finding</th></tr></thead><tbody>
        ${s.series.map(function (r) { return h`<tr key=${r.week}><td>${MC.time.dayLabel(r.from, { style: 'short' })}</td><td><span className="cd-bar-n">${r.reviewed}</span><span className="cd-bar" aria-hidden="true"><i style=${{ width: Math.round(100 * r.reviewed / max) + '%' }}></i></span></td><td>${r.passed} (${r.rate}%)</td><td>${r.sentBack}</td><td>${r.findings}</td><td>${r.overridden}</td></tr>`; })}</tbody></table>`
        : h`<p className="ct-empty">No reviews yet. Once messages and pages go through review, the weekly picture shows here.</p>`}
      <ul className="cd-list"><li><span>Approved claims with no evidence</span><b>${s.claimsNoEvidence} of ${s.claims}</b></li><li><span>Approved claims whose evidence expired</span><b>${s.claimsExpiredEvidence}</b></li>
        <li><span>Banned words in force</span><b>${X().brands(w).reduce(function (n, b) { return n + (b.banned || []).length; }, MC.brand.banned(w).length)}</b></li></ul>
    </div>`;
  }
  V.Compliance = Compliance;
})();
