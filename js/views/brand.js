/* Marketing Cloud - Brand (Content → Brand). MC.views.brandBook, plus MC.ui.BrandScore and MC.ui.VariantCompare.
   One plain sentence and one decision: an agent has read your copy and drafted how you sound; confirm it or edit it. Below that, the
   rules every draft is scored against (voice, words, approved claims) and, under "Compare copy", two or more versions side by side
   on the same device with brand, claims, readability and length scores per line. Everything is saved with the logged action
   brand/update (and guardrails/update for banned words); scores come from MC.brand and change nothing by themselves. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  MC.ui = MC.ui || {};

  var DOT = '·', ELL = '…', EMPTY = [];
  function h() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function B() { return MC.brand; }
  function str(x) { return typeof x === 'string' ? x : (x == null ? '' : String(x)); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function world() { return MC.store && MC.store.getState ? MC.store.getState() : null; }
  function useW() { return MC.hooks.useSelect(function (w) { return w; }); }
  function dispatch(type, payload) {
    try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; }
    catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  function Btn(p) { var C = MC.ui.Button; return C ? h`<${C} ...${p}>${p.children}<//>` : h`<button type="button" onClick=${p.onClick} disabled=${p.disabled}>${p.children}</button>`; }
  function Details(p) { var D = MC.ui.Details; return D ? h`<${D} ...${p}>${p.children}<//>` : h`<details><summary>${p.summary}</summary>${p.children}</details>`; }
  function chLabel(ch) { return (MC.CH && MC.CH.LABEL && MC.CH.LABEL[ch]) || ({ email: 'Email', sms: 'SMS', push: 'Push', social: 'Social', web: 'Web' }[ch]) || ch; }
  function slug() { return 'x' + Math.random().toString(36).slice(2, 8); }   // ids for new rows only; the id is then stored in the logged action

  /* ---------------- a score, with the failing rule and a suggested edit ---------------- */
  // <BrandScore variant={channel, fields, offer?, productId?} world? onApply?(edit) compact? />
  function BrandScore(p) {
    var sw = useW(), w = p.world || sw, res = React_memo(function () { return B().score(w, p.variant); }, [w, p.variant]);
    var band = B().band(res.score);
    return h`<div className=${cx('bk-score', 'is-' + band)}>
      <p className="bk-score-line"><span className="bk-num" aria-label=${'Brand score ' + res.score + ' out of 100'}>${res.score}</span>
        <b>${B().bandLabel(res.score)}</b>
        <span className="bk-dim">${res.failing.length ? ' ' + DOT + ' ' + plural(res.failing.length, 'thing') + ' to fix' : ' ' + DOT + ' Passes your brand rules.'}</span></p>
      <${Fails} res=${res} onApply=${p.onApply} />
      <${Details} summary=${'All ' + res.rules.length + ' brand checks'}>
        <ul className="bk-rules">${res.rules.map(function (r) { return h`<li key=${r.id} className=${'is-' + r.status}><b>${r.label}</b> ${DOT} ${r.status === 'pass' ? 'passed' : r.status === 'warn' ? 'warning' : 'failed'}. ${r.detail}</li>`; })}</ul><//>
    </div>`;
  }
  // Every failing rule with its reason and the agent's rewrite as a reviewable change.
  function Fails(p) {
    var res = p.res;
    if (!res.failing.length) return null;
    return h`<ul className="bk-fails">${res.failing.map(function (r) {
      var ed = res.suggested.filter(function (x) { return x.rule === r.label && r.fix && x.field === r.fix.field; })[0];
      return h`<li key=${r.id} className=${'is-' + r.status}><p><b>${r.label}.</b> ${r.detail}</p>
        ${ed ? h`<${Diff} label=${ed.label} before=${ed.before} after=${ed.value} onApply=${p.onApply ? function () { p.onApply(ed); } : null} />` : h`<p className="bk-dim">No automatic rewrite. Reword it by hand.</p>`}</li>`;
    })}</ul>`;
  }
  // The agent's fix as a reviewable change: what it says now, what it would say, one button to take it.
  function Diff(p) {
    return h`<div className="bk-diff"><p className="bk-k">Suggested rewrite ${DOT} ${p.label}</p>
      <p className="bk-del"><span className="bk-sr">Now: </span><del>${p.before}</del></p>
      <p className="bk-ins"><span className="bk-sr">Rewrite: </span><ins>${p.after}</ins></p>
      ${p.onApply ? h`<${Btn} size="sm" kind="secondary" onClick=${p.onApply}>Use this rewrite<//>` : null}</div>`;
  }
  function React_memo(fn, deps) { return R().useMemo(fn, deps); }
  MC.ui.BrandScore = BrandScore;

  /* ---------------- compare ---------------- */
  var cmpMemo = { campaignId: '', channel: 'email', picked: null, device: '' };
  function Scores(p) {
    var r = p.r;
    return h`<dl className="bk-four">${[['Brand', r.brand], ['Claims', r.claims], ['Reading', r.readability], ['Length', r.length]].map(function (x) {
      return h`<div key=${x[0]} className=${'is-' + B().band(x[1])}><dt>${x[0]}</dt><dd className="bk-num">${x[1]}</dd></div>`; })}</dl>`;
  }
  // <VariantCompare variants=[{id?, name?, channel, fields, offer?, productId?}] world? />: same device, one column each.
  function VariantCompare(p) {
    var React = R(), sw = useW(), w = p.world || sw, P = MC.preview, vs = p.variants || EMPTY, ch = vs.length ? vs[0].channel : 'email';
    var devs = P ? P.devices(P.RENDER_AS && P.RENDER_AS[ch] || ch) : [];
    var ds = React.useState(''), devId = ds[0] || (devs[0] && devs[0].id) || '', setDev = ds[1];
    var cmp = React.useMemo(function () { return B().compare(w, vs); }, [w, vs]);
    var dev = P && P.device(ch, devId);
    function frame(v) {
      if (!P || !dev) return null;
      var m = P.model(w, { variant: v, channel: ch, fields: v.fields, offer: v.offer, productId: v.productId, campaignId: v.campaignId });
      var s = Math.min(1, 300 / dev.w), hh = Math.min(dev.h, 620);
      return h`<div className="bk-frame" style=${{ width: Math.round(dev.w * s), height: Math.round(hh * s) }}>
        <div className="bk-frame-in" role="group" tabIndex="0" aria-label=${chLabel(ch) + ' on ' + dev.label.toLowerCase()} style=${{ width: dev.w, height: dev.h, transform: 'scale(' + s + ')' }}>${P.frame(m, dev, { mode: 'light', images: true, view: 'open', surface: 'lock' })}</div></div>`;
    }
    if (vs.length < 2) return h`<p className="bk-dim">Pick at least two versions to compare.</p>`;
    return h`<div className="bk-cmp">
      ${devs.length > 1 ? h`<label className="bk-pick"><span>Device</span><select value=${devId} onChange=${function (e) { setDev(e.target.value); }}>${devs.map(function (d) { return h`<option key=${d.id} value=${d.id}>${d.label}</option>`; })}</select></label>` : null}
      <div className="bk-cols" style=${{ gridTemplateColumns: 'repeat(' + vs.length + ', minmax(250px, 1fr))' }}>${cmp.items.map(function (it, i) {
        var v = it.variant, r = it.result;
        return h`<section key=${v.id || i} className=${cx('bk-col', i === cmp.best && 'is-best')} aria-label=${v.name || 'Version ' + (i + 1)}>
          <header><h4>${v.name || 'Version ' + (i + 1)}</h4><p className=${'bk-big is-' + B().band(r.score)}><span className="bk-num">${r.score}</span> <span>${i === cmp.best && cmp.items.every(function (o, j) { return j === i || o.result.score < r.score; }) ? 'Best fit for your brand' : B().bandLabel(r.score)}</span></p></header>
          ${frame(v)}
          <${Scores} r=${r} />
          <${Fails} res=${r} onApply=${v.id && w.variants.byId[v.id] && !p.readOnly ? function (ed) { var f = {}; f[ed.field] = ed.value; dispatch('variant/update', { id: v.id, fields: f, note: 'Brand edit: ' + ed.rule }); } : null} />
          ${r.failing.length ? null : h`<p className="bk-dim">Passes every brand rule.</p>`}
          <ul className="bk-lines">${r.lines.map(function (l) {
            return h`<li key=${l.field}><p className="bk-k">${l.label}</p><p className="bk-text">${l.text}</p>
              <p className="bk-mini"><span className=${'is-' + B().band(l.brand)}>Brand ${l.brand}</span><span className=${'is-' + B().band(l.claims)}>Claims ${l.claims}</span>
                <span className=${'is-' + B().band(l.readability)}>${l.grade === null ? 'Reading n/a' : 'Grade ' + l.grade}</span>
                <span className=${'is-' + B().band(l.length)}>${l.len}${l.max ? '/' + l.max : ''} chars</span></p>
              ${l.issues.map(function (is, k) { return h`<p key=${k} className="bk-issue">${is.detail}</p>`; })}
              ${l.edit ? h`<${Diff} label=${l.label} before=${l.text} after=${l.edit.value} onApply=${v.id && w.variants.byId[v.id] && !p.readOnly ? function () { var f = {}; f[l.edit.field] = l.edit.value; dispatch('variant/update', { id: v.id, fields: f, note: 'Brand edit: ' + l.edit.why }); } : null} />` : (l.issues.length ? h`<p className="bk-dim">No automatic rewrite. Reword it by hand.</p>` : null)}</li>`;
          })}</ul>
        </section>`;
      })}</div></div>`;
  }
  MC.ui.VariantCompare = VariantCompare;

  function ComparePanel() {
    var React = R(), w = useW(), st = React.useState(0), setTick = st[1];
    var camps = (w.campaigns.order || Object.keys(w.campaigns.byId)).map(function (id) { return w.campaigns.byId[id]; }).filter(Boolean);
    var withV = camps.filter(function (c) { return Object.keys(w.variants.byId).some(function (id) { var v = w.variants.byId[id]; return v.campaignId === c.id && v.status !== 'retired'; }); });
    var cid = cmpMemo.campaignId && withV.some(function (c) { return c.id === cmpMemo.campaignId; }) ? cmpMemo.campaignId : (withV[0] && withV[0].id) || '';
    var list = Object.keys(w.variants.byId).sort().map(function (id) { return w.variants.byId[id]; }).filter(function (v) { return v.campaignId === cid && v.status !== 'retired'; });
    var chans = []; list.forEach(function (v) { if (chans.indexOf(v.channel) < 0) chans.push(v.channel); });
    var ch = chans.indexOf(cmpMemo.channel) >= 0 ? cmpMemo.channel : chans[0] || 'email';
    var cands = list.filter(function (v) { return v.channel === ch; });
    var picked = (cmpMemo.picked && cmpMemo.key === cid + '|' + ch ? cmpMemo.picked : cands.slice(0, 2).map(function (v) { return v.id; })).filter(function (id) { return cands.some(function (v) { return v.id === id; }); });
    var shown = cands.filter(function (v) { return picked.indexOf(v.id) >= 0; });
    function set(k, v) { cmpMemo[k] = v; setTick(function (n) { return n + 1; }); }
    function toggle(id) { var n = picked.indexOf(id) >= 0 ? picked.filter(function (x) { return x !== id; }) : picked.concat([id]); cmpMemo.picked = n; cmpMemo.key = cid + '|' + ch; setTick(function (x) { return x + 1; }); }
    if (!withV.length) return h`<p className="bk-dim">No campaign copy to compare yet. Once a goal has drafted copy, its versions show up here.</p>`;
    return h`<div className="bk-compare">
      <p className="bk-lede">Put versions of one message next to each other on the same device. Each line is scored against your brand, your approved claims, reading level and length, and the agent suggests the edit.</p>
      <div className="bk-ctrls">
        <label className="bk-pick"><span>Campaign</span><select id="bk-camp" value=${cid} onChange=${function (e) { cmpMemo.picked = null; set('campaignId', e.target.value); }}>${withV.map(function (c) { return h`<option key=${c.id} value=${c.id}>${c.name}</option>`; })}</select></label>
        <label className="bk-pick"><span>Channel</span><select id="bk-chan" value=${ch} onChange=${function (e) { cmpMemo.picked = null; set('channel', e.target.value); }}>${chans.map(function (c) { return h`<option key=${c} value=${c}>${chLabel(c)}</option>`; })}</select></label>
        <fieldset className="bk-chk"><legend>Versions</legend>${cands.map(function (v) { return h`<label key=${v.id}><input type="checkbox" checked=${picked.indexOf(v.id) >= 0} onChange=${function () { toggle(v.id); }} /> ${v.name}</label>`; })}</fieldset>
      </div>
      <${VariantCompare} variants=${shown} world=${w} />
    </div>`;
  }

  /* ---------------- editing helpers ---------------- */
  function Rows(p) {
    var rows = p.rows;
    function upd(i, k, v) { var o = Object.assign({}, rows[i]); o[k] = v; p.onChange(rows.map(function (r, j) { return j === i ? o : r; })); }
    return h`<div className="bk-rows">${rows.map(function (r, i) {
      return h`<div key=${r.id} className="bk-row">${p.fields.map(function (f) {
        var val = f.get ? f.get(r) : str(r[f.k]), id = p.id + '-' + i + '-' + f.k;
        var set = function (e) { upd(i, f.k, f.set ? f.set(e.target.value, r) : e.target.value); };
        return h`<label key=${f.k} className=${cx('bk-f', f.wide && 'is-wide')} htmlFor=${id}><span>${f.label}</span>${f.options
          ? h`<select id=${id} value=${val} onChange=${set}>${f.options(r).map(function (o) { return h`<option key=${o[0]} value=${o[0]}>${o[1]}</option>`; })}</select>`
          : f.area ? h`<textarea id=${id} rows="2" maxLength=${f.max} value=${val} onChange=${set}></textarea>`
          : h`<input id=${id} type=${f.type || 'text'} maxLength=${f.max} value=${val} placeholder=${f.ph} onChange=${set} />`}</label>`;
      })}${p.extra ? p.extra(r) : null}<${Btn} size="sm" kind="ghost" onClick=${function () { p.onChange(rows.filter(function (_, j) { return j !== i; })); }}>Remove<//></div>`;
    })}<${Btn} size="sm" kind="secondary" onClick=${function () { p.onChange(rows.concat([p.blank()])); }}>${p.add}<//></div>`;
  }
  // A section that reads first and edits on request; Save is one logged action.
  function Sec(p) {
    var React = R(), es = React.useState(null), draft = es[0], setDraft = es[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    function save() { var r = p.onSave(draft); if (r && r.ok === false) setMsg(r.error); else { setDraft(null); setMsg(null); } }
    return h`<section className="bk-sec" aria-labelledby=${p.id}>
      <header><h3 id=${p.id}>${p.title}</h3>${draft === null && !p.locked ? h`<${Btn} size="sm" kind="ghost" onClick=${function () { setDraft(p.start()); }}>Edit<//>` : null}</header>
      ${p.hint ? h`<p className="bk-dim">${p.hint}</p>` : null}
      ${draft === null ? p.read : h`<div>${p.edit(draft, setDraft)}
        ${msg ? h`<p className="bk-err" role="alert">${msg}</p>` : null}
        <p className="bk-actions"><${Btn} kind="primary" size="sm" onClick=${save}>Save<//><${Btn} kind="ghost" size="sm" onClick=${function () { setDraft(null); setMsg(null); }}>Cancel<//></p></div>`}
    </section>`;
  }
  function who(id) { return (MC.catalog && MC.catalog.personaName ? MC.catalog.personaName(id) : id) || id; }

  /* ---------------- the decision: is this how you sound? ---------------- */
  function Decision(p) {
    var React = R(), w = p.w, book = p.book, dr = React.useMemo(function () { return B().draft(w); }, [w]);
    var es = React.useState(false), editing = es[0], setEditing = es[1], ts = React.useState(book.voiceNote), note = ts[0], setNote = ts[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var real = !!(w.meta && w.meta.real), d = dr.book;
    function yes() {
      var patch = { confirmed: true, voiceNote: editing ? note : d.voiceNote, pillars: d.pillars, pairs: d.pairs, preferred: d.preferred };
      var r = dispatch('brand/update', { patch: patch }); if (!r.ok) setMsg(r.error);
    }
    return h`<section className="bk-decide" aria-labelledby="bk-decide-h">
      <p className="bk-k"><span className="bk-mark" aria-hidden="true"></span>Brand agent</p>
      <h3 id="bk-decide-h">Is this how you sound?</h3>
      ${d.voiceNote ? h`<p className="bk-voice">${d.voiceNote}</p>` : h`<p className="bk-dim">${real ? 'There wasn’t enough on your site to tell. Describe your voice in a sentence.' : 'Describe your voice in a sentence.'}</p>`}
      ${d.pillars.length ? h`<ul className="bk-pillars">${d.pillars.map(function (x) { return h`<li key=${x.id}><b>${x.title}</b> ${x.text}</li>`; })}</ul>` : null}
      <p className="bk-dim">${dr.evidence.map(function (e) { return e.label + ': ' + e.value; }).join('  ' + DOT + '  ')}</p>
      ${editing ? h`<label className="bk-f is-wide"><span>Your voice, in a sentence or two</span><textarea id="bk-note" rows="2" maxLength=${B().LIMITS.voiceNote} value=${note} onChange=${function (e) { setNote(e.target.value); }}></textarea></label>` : null}
      ${msg ? h`<p className="bk-err" role="alert">${msg}</p>` : null}
      <p className="bk-actions"><${Btn} kind="primary" id="bk-confirm" onClick=${yes} disabled=${editing && !note.trim() || (!editing && !d.voiceNote && !d.pillars.length)}>Yes, this is how we sound<//>
        ${editing ? null : h`<${Btn} kind="ghost" onClick=${function () { setNote(d.voiceNote); setEditing(true); }}>Change it first<//>`}</p>
    </section>`;
  }

  /* ---------------- the book ---------------- */
  function Book() {
    var w = useW(), book = B().get(w), real = !!(w.meta && w.meta.real);
    var offers = (MC.copy && MC.copy.OFFERS || []).filter(function (o) { return o !== 'none'; });
    var products = (w.catalog && w.catalog.products) || [];
    var banned = B().banned(w);
    var React = R(), ws = React.useState(''), word = ws[0], setWord = ws[1], we = React.useState(null), werr = we[0], setWerr = we[1];
    function patch(k) { return function (rows) { var p = {}; p[k] = rows; return dispatch('brand/update', { patch: p }); }; }
    function setBanned(list) { var r = dispatch('guardrails/update', { patch: { brand: { banned: list } } }); setWerr(r.ok ? null : r.error); return r; }
    var expiring = B().expiring(w);
    var refOpts = function (r) { return r.scope === 'offer' ? offers.map(function (o) { return [o, MC.copy.OFFER_LABEL[o] || o]; }) : products.map(function (x) { return [x.id, x.name]; }); };
    function refName(d) { if (d.scope === 'offer') return MC.copy.OFFER_LABEL[d.ref] || d.ref; var x = products.filter(function (q) { return q.id === d.ref; })[0]; return x ? x.name : d.ref; }
    return h`<div className="bk-book">
      ${!book.confirmed ? h`<${Decision} w=${w} book=${book} />` : h`<p className="bk-confirmed">${book.voiceNote ? book.voiceNote : 'Your brand book.'} <span className="bk-dim">Confirmed by ${who(book.confirmedBy || 'you')}.</span></p>`}
      ${expiring.length ? h`<p className="bk-warn" role="status">${expiring.map(function (x) { return '“' + x.claim.text + '” ' + x.st.label.toLowerCase(); }).join('; ')}. Renew the source or the claim stops being allowed.</p>` : null}

      <${Sec} id="bk-voice" title="How you sound" start=${function () { return { voiceNote: book.voiceNote, pillars: book.pillars.map(function (x) { return Object.assign({}, x); }) }; }}
        onSave=${function (d) { return dispatch('brand/update', { patch: { voiceNote: d.voiceNote, pillars: d.pillars } }); }}
        read=${book.pillars.length ? h`<ul className="bk-pillars">${book.pillars.map(function (x) { return h`<li key=${x.id}><b>${x.title}</b> ${x.text}</li>`; })}</ul>` : h`<p className="bk-dim">No voice pillars yet. Press Edit to add one.</p>`}
        edit=${function (d, set) { return h`<div><label className="bk-f is-wide"><span>Your voice, in a sentence or two</span><textarea rows="2" maxLength=${B().LIMITS.voiceNote} value=${d.voiceNote} onChange=${function (e) { set(Object.assign({}, d, { voiceNote: e.target.value })); }}></textarea></label>
          <${Rows} id="bk-pl" rows=${d.pillars} add="Add a pillar" blank=${function () { return { id: slug(), title: '', text: '' }; }} onChange=${function (r) { set(Object.assign({}, d, { pillars: r })); }}
            fields=${[{ k: 'title', label: 'Pillar', max: 60 }, { k: 'text', label: 'What it means', max: 240, wide: true, area: true }]} /></div>`; }} />

      <${Sec} id="bk-words" title="Words" hint="Banned words stop a draft. Preferred words are suggested instead of the ones they replace."
        start=${function () { return { preferred: book.preferred.map(function (x) { return Object.assign({}, x); }) }; }}
        onSave=${function (d) { return dispatch('brand/update', { patch: { preferred: d.preferred } }); }}
        read=${h`<div><p className="bk-k">Never say</p>
          <ul className="bk-chips" aria-label="Banned words">${banned.map(function (b) { return h`<li key=${b}><span>${b}</span><button type="button" aria-label=${'Remove ' + b} onClick=${function () { setBanned(banned.filter(function (x) { return x !== b; })); }}>${'×'}</button></li>`; })}${banned.length ? null : h`<li className="bk-dim">No banned words.</li>`}</ul>
          <form className="bk-add" onSubmit=${function (e) { e.preventDefault(); var t = word.trim(); if (!t) return; if (banned.some(function (b) { return b.toLowerCase() === t.toLowerCase(); })) { setWord(''); return; } var r = setBanned(banned.concat([t])); if (r.ok) setWord(''); }}>
            <label className="bk-f"><span>Add a word or phrase</span><input id="bk-word" value=${word} maxLength="30" onChange=${function (e) { setWord(e.target.value); }} /></label><${Btn} size="sm" kind="secondary" type="submit" onClick=${null}>Ban it<//></form>
          ${werr ? h`<p className="bk-err" role="alert">${werr}</p>` : null}
          <p className="bk-k">Say this, not that</p>
          ${book.preferred.length ? h`<ul className="bk-pref">${book.preferred.map(function (x) { return h`<li key=${x.id}><b>${x.use}</b> instead of ${x.avoid.join(', ')}</li>`; })}</ul>` : h`<p className="bk-dim">None yet.</p>`}
          <p className="bk-dim">Moved here from Agents. The rules agents follow are the same.</p></div>`}
        edit=${function (d, set) { return h`<${Rows} id="bk-pf" rows=${d.preferred} add="Add a preferred word" blank=${function () { return { id: slug(), use: '', avoid: [] }; }} onChange=${function (r) { set({ preferred: r }); }}
          fields=${[{ k: 'use', label: 'Say', max: 40 }, { k: 'avoid', label: 'Instead of (separate with commas)', max: 120, wide: true, get: function (r) { return (r.avoid || []).join(', '); }, set: function (v) { return v.split(',').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 6); } }]} />`; }} />

      <${Sec} id="bk-claims" title="Approved claims" hint="Copy may state these because a source backs them. Anything like them that isn’t listed fails the check. Legal can change this list."
        start=${function () { return { claims: book.claims.map(function (x) { return Object.assign({}, x); }) }; }}
        onSave=${function (d) { return dispatch('brand/update', { patch: { claims: d.claims.map(function (c) { var o = Object.assign({}, c); if (!o.expiry) o.expiry = ''; return o; }) } }); }}
        read=${book.claims.length ? h`<ul className="bk-claims">${book.claims.map(function (c) { var s = B().claimState(c, w); return h`<li key=${c.id}><p><b>${c.text}</b> <span className=${'bk-state is-' + s.state}>${s.label}</span></p>
            <p className="bk-dim">Source: ${c.source || 'none given'} ${DOT} Owner: ${c.owner || 'nobody yet'}</p></li>`; })}</ul>` : h`<p className="bk-dim">${real ? 'No approved claims yet, so any performance or product claim will be flagged. Add the ones you can back.' : 'No approved claims.'}</p>`}
        edit=${function (d, set) { return h`<${Rows} id="bk-cl" rows=${d.claims} add="Add a claim" blank=${function () { return { id: slug(), text: '', source: '', owner: '', expiry: '' }; }} onChange=${function (r) { set({ claims: r }); }}
          fields=${[{ k: 'text', label: 'Claim', max: 200, wide: true }, { k: 'source', label: 'Source', max: 200 }, { k: 'owner', label: 'Owner', max: 60 }, { k: 'expiry', label: 'Expires', type: 'date' }]} />`; }} />

      <${Details} summary="Do and don’t examples, and required wording" id="bk-more">
        <${Sec} id="bk-pairs" title="Do and don’t" start=${function () { return { pairs: book.pairs.map(function (x) { return Object.assign({}, x); }) }; }}
          onSave=${function (d) { return dispatch('brand/update', { patch: { pairs: d.pairs } }); }}
          read=${book.pairs.length ? h`<ul className="bk-pairs">${book.pairs.map(function (x) { return h`<li key=${x.id}><p className="bk-dont"><span className="bk-k">Don’t</span> ${x.dont}</p><p className="bk-do"><span className="bk-k">Do</span> ${x.doText}</p>${x.why ? h`<p className="bk-dim">${x.why}</p>` : null}</li>`; })}</ul>` : h`<p className="bk-dim">None yet.</p>`}
          edit=${function (d, set) { return h`<${Rows} id="bk-pr" rows=${d.pairs} add="Add an example" blank=${function () { return { id: slug(), dont: '', doText: '', why: '' }; }} onChange=${function (r) { set({ pairs: r }); }}
            fields=${[{ k: 'dont', label: 'Don’t', max: 200, wide: true }, { k: 'doText', label: 'Do', max: 200, wide: true }, { k: 'why', label: 'Why', max: 200, wide: true }]} />`; }} />
        <${Sec} id="bk-wording" title="Required wording" hint="Added when a message uses the offer or product. Legal can change this list."
          start=${function () { return { disclaimers: book.disclaimers.map(function (x) { return Object.assign({}, x); }) }; }}
          onSave=${function (d) { return dispatch('brand/update', { patch: { disclaimers: d.disclaimers } }); }}
          read=${book.disclaimers.length ? h`<ul className="bk-pref">${book.disclaimers.map(function (x) { return h`<li key=${x.id}><b>${refName(x)}</b> ${DOT} ${x.text}</li>`; })}</ul>` : h`<p className="bk-dim">None yet.</p>`}
          edit=${function (d, set) { return h`<${Rows} id="bk-dc" rows=${d.disclaimers} add="Add required wording" blank=${function () { return { id: slug(), scope: 'offer', ref: offers[0] || '', text: '' }; }} onChange=${function (r) { set({ disclaimers: r }); }}
            fields=${[{ k: 'scope', label: 'Applies to', options: function () { return [['offer', 'An offer'], ['product', 'A product']]; }, set: function (v, r) { return v; } },
              { k: 'ref', label: 'Which', options: refOpts }, { k: 'text', label: 'Wording', max: 240, wide: true }]} />`; }} />
      <//>
    </div>`;
  }

  function BrandView() {
    var React = R(), ts = React.useState('book'), tab = ts[0], setTab = ts[1], w = useW();
    var book = w ? B().get(w) : null;
    var sentence = !book ? 'Loading' + ELL : book.confirmed ? 'Every draft is scored against this. Say it once here and agents follow it everywhere.' : 'An agent read your copy and wrote down how you sound. Check it, and every draft is scored against it.';
    return h`<div className="bk">
      <p className="bk-sentence">${sentence}</p>
      ${MC.ui.Segmented ? h`<${MC.ui.Segmented} id="bk-tab" size="sm" label="Brand sections" value=${tab} onChange=${setTab} options=${[{ value: 'book', label: 'Brand book' }, { value: 'compare', label: 'Compare copy' }].concat(MC.views.brandDepth ? [{ value: 'brands', label: 'Brands and tone' }, { value: 'evidence', label: 'Evidence and legal' }, { value: 'compliance', label: 'Compliance' }] : [])} />` : null}
      ${/* P7B-W4 */ MC.views.brandDepth && MC.views.brandDepth.Switcher ? h`<${MC.views.brandDepth.Switcher} />` : null}
      ${!w ? null : tab === 'book' ? h`<${Book} />` : tab === 'compare' ? h`<${ComparePanel} />` : tab === 'brands' ? h`<${MC.views.brandDepth.Brands} />` : tab === 'evidence' ? h`<${MC.views.brandDepth.Evidence} />` : h`<${MC.views.brandDepth.Compliance} />`}
    </div>`;
  }
  MC.views.brandBook = BrandView;
})();
