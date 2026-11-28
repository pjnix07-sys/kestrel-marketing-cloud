/* Marketing Cloud - layouts, personalisation, languages and test sends (Phase 5, lane L; docs/GAPS-PLAN.md D9).
   Logic lives in js/core/templates.js (MC.templates) and js/core/personalise.js (MC.personalise).
   MC.ui.InboxCheck {m, w}        under the device preview: spam risk, link check, rules and language notes, and "Send a test".
   MC.ui.MessageStudio {messageId} in Compose: the email layout, who sees which block, languages, landing-page templates.
   MC.ui.TokenPicker {}           inserts {first_name|there} style tokens into the text box you were last typing in.
   Agents draft (translations, a suggested rule); nothing changes until you press the button, and each one is a logged action. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.ui = MC.ui || {};
  var R = function () { return window.React; };
  function h() { return MC.html.apply(null, arguments); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function T() { return MC.templates; }
  function Pz() { return MC.personalise; }
  function K() { return MC.content; }
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function Btn(p) { var B = ui('Button'); return B ? h`<${B} ...${p}>${p.children}<//>` : h`<button type="button" onClick=${p.onClick}>${p.children}</button>`; }
  function Det(p) { var D = ui('Details'); return D ? h`<${D} ...${p}>${p.children}<//>` : h`<div>${p.children}</div>`; }
  function dispatch(type, payload) {
    try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  function useWorld() { return MC.hooks.useSelect(function (x) { return x; }); }
  function Status(p) { return p.msg ? h`<p className=${'tp-msg is-' + p.msg.tone} role=${p.msg.tone === 'crit' ? 'alert' : 'status'}>${p.msg.text}</p>` : null; }
  var MARK = { pass: '✓', warn: '!', fail: '×' };

  /* ======================= tokens ======================= */
  var lastField = null;
  try {
    document.addEventListener('focusin', function (e) { var t = e.target; if (t && t.tagName === 'TEXTAREA' && t.closest && t.closest('.ct-edit')) lastField = t; });
  } catch (e) { /* no document in tests */ }
  function insertInto(el, text) {
    var v = el.value, a = el.selectionStart == null ? v.length : el.selectionStart, b = el.selectionEnd == null ? a : el.selectionEnd;
    var setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    setter.call(el, v.slice(0, a) + text + v.slice(b));
    el.selectionStart = el.selectionEnd = a + text.length;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.focus();
  }
  MC.ui.TokenPicker = function TokenPicker() {
    var React = R(), st = React.useState({}), fb = st[0], setFb = st[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    function put(t) {
      var name = t.name, token = Pz().token(name, fb[name] !== undefined ? fb[name] : t.fallback);
      if (!lastField || !document.contains(lastField)) { setMsg('Click in the text you are writing first, then pick a token.'); return; }
      insertInto(lastField, token); setMsg('Added ' + token + '.');
    }
    return h`<div className="tp-tokens" aria-label="Insert a merge token">
      <div className="tp-tok-row">${Pz().TOKENS.map(function (t) {
        return h`<span key=${t.name} className="tp-tok"><button type="button" className="tp-tok-btn" id=${'tp-tok-' + t.name} title=${t.hint} onMouseDown=${function (e) { e.preventDefault(); }} onClick=${function () { put(t); }}>${t.label}</button>
          ${t.fallback === null ? null : h`<label className="tp-fb"><span className="tp-sr">${'If there is no ' + t.label.toLowerCase()}</span><input className="tp-input tp-fb-in" aria-label=${'Fallback for ' + t.label.toLowerCase()} placeholder="fallback"
            value=${fb[t.name] !== undefined ? fb[t.name] : t.fallback} onChange=${function (e) { var n = Object.assign({}, fb); n[t.name] = e.target.value; setFb(n); }} /></label>`}</span>`;
      })}</div>
      <p className="tp-hint">Insert a merge token. The fallback is what a person with no value sees, for example “Hi there”.${msg ? ' ' + msg : ''}</p></div>`;
  };

  /* ======================= inbox check and test send ======================= */
  function SendTest(p) {
    var React = R(), m = p.m, w = p.w, tpl = T();
    var ss = React.useState(0), tick = ss[0], setTick = ss[1];
    var as = React.useState(''), addr = as[0], setAddr = as[1];
    var bs = React.useState(false), busy = bs[0], setBusy = bs[1];
    var rs = React.useState(null), res = rs[0], setRes = rs[1];
    var real = !!(w && w.meta && w.meta.real);
    React.useEffect(function () { if (real) tpl.loadSettings(w).then(function () { setTick(function (x) { return x + 1; }); }); }, [real]);
    var payload = tpl.testPayload(m);
    if (!payload) return h`<p className="tp-hint">${(m.channel === 'push' ? 'Push' : 'This format') + ' is checked on the devices above; test sends cover email and text messages.'}</p>`;
    var all = tpl.testAddresses(w), mine = all.filter(function (a) { return payload.channel === 'sms' ? a.indexOf('@') < 0 : a.indexOf('@') > 0; });
    var to = addr && mine.indexOf(addr) >= 0 ? addr : mine[0] || '';
    function send() {
      if (!real) { setRes({ tone: 'sample', text: 'Sample: nothing is sent.' }); return; }
      if (!to) return;
      setBusy(true); setRes(null);
      var body = { channel: payload.channel, to: to, subject: payload.subject, body: payload.body }; if (payload.html) body.html = payload.html;
      MC.api.request('POST', '/api/send/test', { workspace: w.meta.real.workspaceId, body: body }).then(function (r) {
        setBusy(false);
        if (r.ok && r.data && r.data.ok) setRes({ tone: 'good', text: 'Sent to ' + to + ' through ' + r.data.provider + '. Check the inbox.' });
        else setRes({ tone: 'crit', text: (r.data && r.data.error) || r.error || 'The test did not send.' });
      }, function () { setBusy(false); setRes({ tone: 'crit', text: 'The test did not send.' }); });
    }
    return h`<div className="tp-send" id="tp-send">
      ${real ? (mine.length ? h`<label className="tp-field"><span>Send to</span><select id="tp-send-to" className="tp-input" value=${to} onChange=${function (e) { setAddr(e.target.value); }}>${mine.map(function (a) { return h`<option key=${a} value=${a}>${a}</option>`; })}</select></label>`
        : h`<p className="tp-hint">${all.length || tpl.footer(w).loaded ? 'You have no ' + (payload.channel === 'sms' ? 'phone numbers' : 'email addresses') + ' in your test addresses.' : 'Loading your test addresses.'} Add them under Settings, Sending.</p>`)
        : h`<p className="tp-hint"><strong>Sample: nothing is sent.</strong> A real workspace sends to your own test addresses; here you can see exactly what would go.</p>`}
      <${Btn} kind="secondary" size="sm" id="tp-send-btn" busy=${busy} disabled=${real && !to} onClick=${send}>${real ? 'Send a test' : 'Show what a test would send'}<//>
      <${Status} msg=${res && res.tone !== 'sample' ? res : null} />
      ${!real && res ? h`<div className="tp-would" id="tp-would"><p><strong>Sample: nothing is sent.</strong> A test would go to your test addresses as:</p>
        <dl className="tp-dl"><div><dt>Channel</dt><dd>${payload.channel === 'sms' ? 'Text message' : 'Email'}</dd></div>
          ${payload.subject ? h`<div><dt>Subject</dt><dd>${payload.subject}</dd></div>` : null}
          <div><dt>${payload.channel === 'sms' ? 'Text' : 'Plain-text part'}</dt><dd className="tp-pre">${payload.body}</dd></div>
          ${payload.html ? h`<div><dt>HTML part</dt><dd>${Math.round(payload.html.length / 100) / 10} KB, ${m.layoutSpec ? m.layoutSpec.label + ' layout' : 'layout'}, footer from ${m.footerInfo && m.footerInfo.source === 'sample' ? 'the sample Settings' : 'Settings'}</dd></div>` : null}</dl></div>` : null}
    </div>`;
  }

  MC.ui.InboxCheck = function InboxCheck(p) {
    var m = p.m, w = p.w, tpl = T(), real = !!(w && w.meta && w.meta.real);
    var React = R(), ts = React.useState(0), setTick = ts[1];
    React.useEffect(function () { if (real) tpl.loadSettings(w).then(function () { setTick(function (x) { return x + 1; }); }); }, [real]);
    var sp = tpl.spamCheck(m), lk = tpl.linkCheck(w, m);
    var bad = sp.issues, lbad = lk.rows.filter(function (r) { return !r.ok; });
    var ls = m.locale ? tpl.localeStatus(w, m.messageId, m.locale) : null;
    var rules = m.rules || [];
    function row(x) { return h`<li key=${x.id} className=${'is-' + x.status}><span className="tp-mk" aria-hidden="true">${MARK[x.status]}</span><span><b>${x.title}.</b> ${x.detail}${x.fix && x.status !== 'pass' ? h` <span className="tp-dim">${x.fix}</span>` : null}</span></li>`; }
    return h`<section className="tp-inbox" id="tp-inbox" aria-label="Inbox check">
      <header><h3>Inbox check</h3><span className=${cx('tp-risk', 'is-' + sp.risk)} id="tp-risk">${sp.risk === 'low' ? 'Low' : sp.risk === 'medium' ? 'Medium' : 'High'} spam risk</span></header>
      <p className="tp-line" id="tp-spam-summary">${sp.summary}</p>
      ${bad.length ? h`<ul className="tp-list">${bad.slice(0, 3).map(row)}</ul>` : null}
      <p className=${cx('tp-line', lbad.length && 'is-warn')} id="tp-link-summary">${lk.summary}</p>
      ${lbad.length ? h`<ul className="tp-list">${lbad.map(function (r) { return h`<li key=${r.id} className="is-fail"><span className="tp-mk" aria-hidden="true">${MARK.fail}</span><span><b>${r.label}.</b> ${r.note}</span></li>`; })}</ul>` : null}
      ${ls ? h`<p className=${cx('tp-line', ls.missing.length && 'is-warn')} id="tp-locale-note">${tpl.localeLabel(m.locale)}: ${ls.missing.length ? plural(ls.missing.length, 'piece') + ' not translated yet, shown in English.' : 'every piece is translated.'}${ls.flagged ? ' Waiting for ' + ls.reviewer + ' to review.' : ''}</p>` : null}
      ${rules.length ? h`<ul className="tp-list" id="tp-rules-applied">${rules.map(function (a) { var seg = w.segments && w.segments.byId[a.rule.segmentId], b = K().block(w, a.blockId); return h`<li key=${a.rule.id} className=${a.matched ? 'is-pass' : ''}><span className="tp-mk" aria-hidden="true">${a.matched ? MARK.pass : '–'}</span><span>${a.matched ? m.person.name + ' is in ' : m.person.name + ' is not in '}<b>${seg ? seg.name : 'the audience'}</b>: the ${a.rule.slot} is “${str(K().textOf(b)).slice(0, 60)}”.</span></li>`; })}</ul>` : null}
      <${SendTest} m=${m} w=${w} />
      <${Det} id="tp-all-checks" summary=${'What was checked (' + (sp.items.length + lk.rows.length) + ' checks)'}>
        <ul className="tp-list">${sp.items.map(row)}${lk.rows.map(function (r) { return h`<li key=${'l' + r.id} className=${r.ok ? 'is-pass' : 'is-fail'}><span className="tp-mk" aria-hidden="true">${r.ok ? MARK.pass : MARK.fail}</span><span><b>${r.label}.</b> ${r.note}</span></li>`; })}</ul>
        <p className="tp-hint">Rules only: capital letters, phrases filters watch for, picture to text ratio, a plain-text part, the unsubscribe link and postal address, and the link check from Links. No mailbox provider was asked.</p><//>
    </section>`;
  };

  /* ======================= the studio in Compose ======================= */
  function LayoutPanel(p) {
    var m = p.m, w = p.w, tpl = T(), spec = tpl.layoutSpec(w, m), foot = tpl.footer(w), React = R(), ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var ts = React.useState(0), setTick = ts[1];
    React.useEffect(function () { if (w.meta && w.meta.real) tpl.loadSettings(w).then(function () { setTick(function (x) { return x + 1; }); }); }, [m.id]);
    function pick(id) { var r = dispatch('message/setLayout', { id: m.id, layout: id }); setMsg(r.ok ? { tone: 'good', text: 'Layout changed.' } : { tone: 'crit', text: r.error }); }
    function hero(on) { var r = dispatch('message/setLayout', { id: m.id, layout: spec.id, hide: on ? [] : ['hero'] }); setMsg(r.ok ? null : { tone: 'crit', text: r.error }); }
    function tryHide(id) { var r = dispatch('message/setLayout', { id: m.id, layout: spec.id, hide: [id] }); setMsg(r.ok ? null : { tone: 'crit', text: r.error }); }
    return h`<div className="tp-panel" id="tp-layout">
      <h4 className="tp-h">Email layout</h4>
      <div className="tp-cards" role="radiogroup" aria-label="Email layout">${tpl.LAYOUTS.map(function (l) {
        return h`<button key=${l.id} type="button" role="radio" aria-checked=${spec.id === l.id ? 'true' : 'false'} id=${'tp-layout-' + l.id} className=${cx('tp-card', spec.id === l.id && 'is-on')} onClick=${function () { pick(l.id); }}>
          <span className=${'tp-thumb is-' + l.hero + ' is-' + l.align} aria-hidden="true"><i className="t-logo"></i><i className="t-pic"></i><i className="t-l1"></i><i className="t-l2"></i><i className="t-foot"></i></span>
          <b>${l.label}</b><span className="tp-dim">${l.note}</span></button>`;
      })}</div>
      <ul className="tp-mods" aria-label="Pieces of the email">${tpl.MODULES.map(function (x) {
        return h`<li key=${x.id} className=${x.locked ? 'is-locked' : ''}><span>${x.label}</span>${x.locked ? h`<span className="tp-lock" title=${x.note}>Locked by your brand</span>` : h`<label className="tp-check"><input type="checkbox" id="tp-hero-on" checked=${spec.hero !== 'none'} disabled=${tpl.layout(spec.id).hero === 'none'} onChange=${function (e) { hero(e.target.checked); }} /> Show</label>`}</li>`;
      })}</ul>
      <p className="tp-hint" id="tp-footer-line">${foot.source === 'sample' ? 'Footer (sample Settings): ' : 'Footer (from Settings): '}${[foot.legal, foot.address].filter(Boolean).join(' ') || 'Nothing saved yet. Add your legal line and postal address under Settings, Sending.'}</p>
      <${Status} msg=${msg} />
    </div>`;
  }

  function RulesPanel(p) {
    var m = p.m, w = p.w, React = R(), P = Pz(), rules = P.rulesOf(m);
    var fs = React.useState({ slot: 'headline', segmentId: '', blockId: '' }), f = fs[0], setF = fs[1];
    var ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var segs = w.segments.order.map(function (id) { return w.segments.byId[id]; }).filter(Boolean);
    var want = K().SLOT_KIND[f.slot], blocks = K().blocks(w).filter(function (b) { return b.kind === want && !b.retired && !b.archived && b.id !== m.slots[f.slot]; });
    var sg = P.suggest(w, m);
    function save(next, ok) { var r = dispatch('message/setRules', { id: m.id, rules: next }); setMsg(r.ok ? { tone: 'good', text: ok } : { tone: 'crit', text: r.error }); return r; }
    function add() {
      var segmentId = f.segmentId || (segs[0] && segs[0].id), blockId = f.blockId || (blocks[0] && blocks[0].id);
      save(rules.concat([{ slot: f.slot, segmentId: segmentId, blockId: blockId }]), 'Rule added. Preview as someone in that audience to see it.');
    }
    var seg = function (id) { var s = w.segments.byId[id]; return s ? s.name : 'an audience that no longer exists'; };
    return h`<div className="tp-panel" id="tp-rules">
      <h4 className="tp-h">Who sees which block</h4>
      ${sg ? h`<div className="tp-suggest" id="tp-suggest"><span className="tp-by">Suggested by your agents</span>
        <p>Show “${str(K().textOf(K().block(w, sg.blockId))).slice(0, 70)}” as the headline to <b>${sg.segmentName}</b>; everyone else sees the message as written. <span className="tp-dim">${sg.why}</span></p>
        <${Btn} kind="secondary" size="sm" id="tp-suggest-use" onClick=${function () { save([{ slot: sg.slot, segmentId: sg.segmentId, blockId: sg.blockId }], 'Rule added.'); }}>Use this rule<//></div>` : null}
      ${rules.length ? h`<ul className="tp-rules">${rules.map(function (r, i) {
        return h`<li key=${r.id || i}><span>${r.slot === 'cta' ? 'Button' : r.slot.charAt(0).toUpperCase() + r.slot.slice(1)}: show “${str(K().textOf(K().block(w, r.blockId))).slice(0, 60)}” to <b>${seg(r.segmentId)}</b>, else “${str(K().textOf(K().block(w, m.slots[r.slot]))).slice(0, 40)}”.</span>
          <button type="button" className="tp-link" aria-label=${'Remove rule ' + (i + 1)} onClick=${function () { save(rules.filter(function (x, j) { return j !== i; }), 'Rule removed.'); }}>Remove</button></li>`;
      })}</ul>` : h`<p className="tp-hint">No rules yet: everyone sees the same blocks.</p>`}
      <div className="tp-ruleform">
        <label className="tp-field"><span>Change the</span><select id="tp-rule-slot" className="tp-input" value=${f.slot} onChange=${function (e) { setF({ slot: e.target.value, segmentId: f.segmentId, blockId: '' }); }}>${P.RULE_SLOTS.map(function (s) { return h`<option key=${s} value=${s}>${s === 'cta' ? 'button' : s}</option>`; })}</select></label>
        <label className="tp-field"><span>For</span><select id="tp-rule-seg" className="tp-input" value=${f.segmentId || (segs[0] && segs[0].id) || ''} onChange=${function (e) { setF(Object.assign({}, f, { segmentId: e.target.value })); }}>${segs.map(function (s) { return h`<option key=${s.id} value=${s.id}>${s.name}</option>`; })}</select></label>
        <label className="tp-field"><span>Show</span><select id="tp-rule-block" className="tp-input" value=${f.blockId || (blocks[0] && blocks[0].id) || ''} onChange=${function (e) { setF(Object.assign({}, f, { blockId: e.target.value })); }}>${blocks.map(function (b) { return h`<option key=${b.id} value=${b.id}>${str(K().textOf(b)).slice(0, 60)}</option>`; })}</select></label>
        <${Btn} kind="secondary" size="sm" id="tp-rule-add" disabled=${!blocks.length || !segs.length || rules.length >= 6} onClick=${add}>Add rule<//>
      </div>
      <p className="tp-hint">Previews apply the rules as the person you pick under “Preview as”. Publishing sends the message as written to everyone until a campaign has a version for that audience.</p>
      <${Status} msg=${msg} />
    </div>`;
  }

  function Translator(p) {
    var React = R(), tpl = T(), m = p.m, w = p.w, loc = p.locale;
    var is = React.useState(null), items = is[0], setItems = is[1];
    var bs = React.useState(false), busy = bs[0], setBusy = bs[1];
    var ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    function open(withClaude) {
      setBusy(true);
      var run = withClaude ? tpl.draftTranslation(w, m.id, loc) : Promise.resolve({ source: 'none', items: tpl.units(w, m).map(function (u) { var b = K().block(w, u.blockId), t = tpl.translationOf(b, loc); return { blockId: u.blockId, kind: u.kind, field: u.field, from: u.from, to: t === null ? '' : (u.field === 'value' ? str(t) : str(t[u.field])) }; }) });
      run.then(function (r) {
        setBusy(false); setItems(r.items);
        setMsg({ tone: r.source === 'claude' ? 'good' : 'neutral', text: r.source === 'claude' ? 'Claude drafted these. Read them, change anything, then save.' : (withClaude ? 'Claude is not connected, so nothing is drafted. Write the translations here.' : 'Write the translations here.') });
      });
    }
    function save() {
      var byBlock = {}, errs = null, n = 0;
      items.forEach(function (x) { if (x.to.trim()) { (byBlock[x.blockId] = byBlock[x.blockId] || {})[x.field] = x.to.trim(); } });
      Object.keys(byBlock).forEach(function (id) {
        if (errs) return;
        var b = K().block(w, id), cur = tpl.translationOf(b, loc), texts = byBlock[id];
        var value = tpl.valueWith(b, Object.assign({}, typeof b.value === 'string' ? {} : (cur || {}), texts));
        if (typeof b.value !== 'string') Object.keys(b.value).forEach(function (k) { if (typeof b.value[k] === 'string' && value[k] === undefined) value[k] = b.value[k]; });
        if (cur !== null && JSON.stringify(cur) === JSON.stringify(value)) return;
        var r = dispatch('block/setTranslation', { id: id, locale: loc, value: value });
        if (!r.ok) errs = r.error; else n++;
      });
      if (errs) setMsg({ tone: 'crit', text: errs }); else { setMsg({ tone: 'good', text: n ? 'Saved ' + plural(n, 'translation') + '.' : 'Nothing changed.' }); if (n) setItems(null); }
    }
    if (!items) return h`<div className="tp-actions"><${Btn} kind="secondary" size="sm" id=${'tp-draft-' + loc} busy=${busy} onClick=${function () { open(true); }}>${MC.ai && MC.ai.isOn && MC.ai.isOn() ? 'Draft with Claude' : 'Write translations'}<//>
      <${Status} msg=${msg} /></div>`;
    return h`<div className="tp-trans" id=${'tp-trans-' + loc}><${Status} msg=${msg} />
      ${items.map(function (x, i) {
        return h`<div key=${x.blockId + x.field} className="tp-trow"><p className="tp-from"><span className="tp-dim">${K().KIND_LABEL[x.kind] || x.kind}</span> ${x.from}</p>
          <label className="tp-sr" htmlFor=${'tp-t-' + loc + i}>${'Translation of ' + x.from.slice(0, 40)}</label>
          <textarea id=${'tp-t-' + loc + i} className="tp-input tp-ta" rows="2" value=${x.to} onChange=${function (e) { var v = e.target.value; setItems(items.map(function (y, j) { return j === i ? Object.assign({}, y, { to: v }) : y; })); }}></textarea></div>`;
      })}
      <div className="tp-actions"><${Btn} kind="primary" size="sm" id=${'tp-save-' + loc} onClick=${save}>Save translations<//><${Btn} kind="ghost" size="sm" onClick=${function () { setItems(null); }}>Cancel<//></div></div>`;
  }

  function LocalesPanel(p) {
    var m = p.m, w = p.w, React = R(), tpl = T(), have = tpl.localesOf(w, m.id);
    var ns = React.useState(''), pick = ns[0], setPick = ns[1], rv = React.useState({}), rev = rv[0], setRev = rv[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var avail = tpl.LOCALES.filter(function (l) { return have.indexOf(l.id) < 0; });
    function act(payload, ok) { var r = dispatch('message/setLocale', Object.assign({ id: m.id }, payload)); setMsg(r.ok ? (ok ? { tone: 'good', text: ok } : null) : { tone: 'crit', text: r.error }); }
    return h`<div className="tp-panel" id="tp-locales">
      <h4 className="tp-h">Languages</h4>
      <p className="tp-hint">English (US) is the message as written. Each language you add needs its own text; until a piece is translated it shows in English.</p>
      ${have.map(function (l) {
        var s = tpl.localeStatus(w, m.id, l);
        return h`<div key=${l} className="tp-loc" id=${'tp-loc-' + l}>
          <div className="tp-loc-head"><b>${tpl.localeLabel(l)}</b><span className=${'tp-state is-' + s.state}>${tpl.STATE_LABEL[s.state]}</span><span className="tp-dim">${s.done} of ${s.total} pieces</span>
            <button type="button" className="tp-link" onClick=${function () { act({ locale: l, op: 'remove' }); }}>Remove</button></div>
          <${Translator} m=${m} w=${w} locale=${l} />
          <div className="tp-review">
            ${s.reviewer ? h`<span>${s.reviewed ? 'Reviewed by ' + s.reviewer + '.' : 'A native speaker should check this. Flagged for ' + s.reviewer + '.'}</span>
              ${s.reviewed ? null : h`<${Btn} kind="secondary" size="sm" id=${'tp-reviewed-' + l} onClick=${function () { act({ locale: l, op: 'review' }, 'Marked reviewed.'); }}>Mark reviewed<//>`}
              <button type="button" className="tp-link" onClick=${function () { act({ locale: l, op: 'unflag' }); }}>Clear</button>`
              : h`<label className="tp-field"><span>Needs a native reviewer?</span><input id=${'tp-reviewer-' + l} className="tp-input" placeholder="Reviewer's name" value=${rev[l] || ''} onChange=${function (e) { var n = Object.assign({}, rev); n[l] = e.target.value; setRev(n); }} /></label>
                <${Btn} kind="ghost" size="sm" id=${'tp-flag-' + l} disabled=${!(rev[l] || '').trim()} onClick=${function () { act({ locale: l, op: 'flag', reviewer: rev[l] }, 'Flagged for review.'); }}>Flag for review<//>`}
          </div></div>`;
      })}
      <div className="tp-ruleform"><label className="tp-field"><span>Add a language</span><select id="tp-add-locale" className="tp-input" value=${pick || (avail[0] && avail[0].id) || ''} onChange=${function (e) { setPick(e.target.value); }}>${avail.map(function (l) { return h`<option key=${l.id} value=${l.id}>${l.label}</option>`; })}</select></label>
        <${Btn} kind="secondary" size="sm" id="tp-add-locale-btn" disabled=${!avail.length} onClick=${function () { act({ locale: pick || avail[0].id, op: 'add' }, 'Language added.'); }}>Add<//></div>
      <${Status} msg=${msg} />
    </div>`;
  }

  function PagesPanel(p) {
    var React = R(), tpl = T(), ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    function use(t) {
      var pay = tpl.pagePayload(t.id, t.title + ': ' + p.m.name.slice(0, 40)); pay.page.messageId = p.m.id;
      var r = dispatch('landing/create', pay);
      setMsg(r.ok ? { tone: 'good', text: 'Created the draft page “' + pay.page.title + '”. Edit and publish it from Landing pages.' } : { tone: 'crit', text: r.error });
    }
    return h`<div className="tp-panel" id="tp-pages"><h4 className="tp-h">Landing page from a template</h4>
      <div className="tp-cards">${tpl.PAGE_TEMPLATES.map(function (t) {
        return h`<div key=${t.id} className="tp-card"><b>${t.label}</b><span className="tp-dim">${t.note}</span><${Btn} kind="secondary" size="sm" id=${'tp-page-' + t.id} onClick=${function () { use(t); }}>Use this template<//></div>`;
      })}</div><${Status} msg=${msg} /></div>`;
  }

  MC.ui.MessageStudio = function MessageStudio(p) {
    var w = useWorld(), m = w && w.content ? K().message(w, p.messageId) : null;
    if (!m) return null;
    return h`<${Det} id="tp-studio" summary="Layout, personalisation and languages" className="tp-studio">
      <div className="tp-studio-in"><${LayoutPanel} m=${m} w=${w} /><${RulesPanel} m=${m} w=${w} /><${LocalesPanel} m=${m} w=${w} /><${PagesPanel} m=${m} /></div><//>`;
  };
})();
