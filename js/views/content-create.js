/* Marketing Cloud · Content: create from scratch, and the image library (Phase 5, lane I).
   MC.views.contentCreate = { Create, Assets }. Loaded the first time Content needs it (js/views/content.js), with css/views/content-create.css.
   Create: "New message" and "New block", blank or from a brief ("Copy Drafter writes 3 options"; Claude when connected, rules otherwise).
   Everything is made with the ordinary logged actions block/create and message/create; nothing here keeps state of its own.
   Assets: upload, tags, rights and expiry, alt text, focal point; the agent's tags and flags; one image shown in every placement (D10). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var V = MC.views.contentCreate = MC.views.contentCreate || {};

  var EMPTY = [], ELL = '…', DOT = '·';
  function h() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function has(o, n) { return !!o && typeof o[n] === 'function'; }
  function str(x) { return typeof x === 'string' ? x : (x == null ? '' : String(x)); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function K() { return MC.content; }
  function AS() { return MC.assets; }
  function world() { return MC.store && has(MC.store, 'getState') ? MC.store.getState() : null; }
  function dispatch(type, payload) {
    try {
      if (!MC.store || !has(MC.store, 'dispatch')) return { ok: false, error: 'The workspace is still starting up.' };
      return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  function useSel(sel) { return MC.hooks.useSelect(function (w) { try { return w ? sel(w) : null; } catch (e) { return null; } }); }
  function Btn(p) {
    var B = MC.ui && MC.ui.Button;
    if (B) return h`<${B} ...${p}>${p.children}<//>`;
    return h`<button type="button" className="k-btn" onClick=${p.onClick} disabled=${!!p.disabled || !!p.busy}>${p.children}</button>`;
  }
  function Details(p) { var D = MC.ui && MC.ui.Details; return D ? h`<${D} summary=${p.summary} open=${p.open}>${p.children}<//>` : h`<div>${p.children}</div>`; }
  function Mark(p) { var A = MC.ui && MC.ui.AgentMark; return A ? h`<${A} id=${p.id} size=${p.size || 13} />` : null; }
  function isReal() { return !!(MC.api && MC.api.isReal && MC.api.isReal()); }

  /* ======================= create: message and block ======================= */
  var KIND_OPTS = [['headline', 'Headline'], ['body', 'Body'], ['cta', 'Button'], ['signoff', 'Sign-off'], ['claim', 'Claim'], ['image', 'Image']];
  var DRAFTABLE = { headline: 1, body: 1, cta: 1 };
  var STARTER = { headline: 'New headline', body: 'Write what this message says.', cta: 'Shop now' };
  function limitOf(kind) { var cp = MC.copy || {}; return kind === 'cta' ? (cp.LIMITS && cp.LIMITS.cta) || 28 : (kind === 'headline' ? 120 : 600); }
  function toneOf(brief, w) {
    var t = (MC.copy && MC.copy.TONES) || [];
    try { var rb = MC.ai && MC.ai.tasks && MC.ai.tasks.ruleBrief ? MC.ai.tasks.ruleBrief(brief, w) : null; if (rb && t.indexOf(rb.tone) >= 0) return rb; } catch (e) { /* plain defaults */ }
    return { tone: 'practical', productFocus: null };
  }
  // Copy Drafter: three options for each kind asked for. Always resolves, with [] when nothing could be written.
  function draft(kinds, text, count) {
    var w = world(), rb = toneOf(text, w);
    var T = MC.ai && MC.ai.tasks;
    if (!T || !has(T, 'writeBlocks')) return Promise.resolve({});
    return Promise.all(kinds.map(function (kind) {
      return T.writeBlocks({ kind: kind, tone: rb.tone, productId: rb.productFocus || undefined, notes: text, count: count || 3, seedKey: 'new:' + kind + ':' + text.length }).then(function (l) { return l || []; }, function () { return []; });
    })).then(function (all) { var o = {}; kinds.forEach(function (k, i) { o[k] = all[i]; }); return o; });
  }
  function Options(p) {
    var list = p.list || EMPTY;
    if (!list.length) return h`<p className="cc-muted">Copy Drafter could not write a ${p.label.toLowerCase()} from that. Write one yourself below.</p>`;
    return h`<fieldset className="cc-opts"><legend className="cc-k">${p.label}</legend>
      ${list.map(function (o, i) {
        return h`<label key=${i} className=${cx('cc-opt', p.pick === i && 'is-on')}><input type="radio" name=${'cc-pick-' + p.kind} checked=${p.pick === i} onChange=${function () { p.onPick(i); }} /><span>${o.value}</span></label>`;
      })}</fieldset>`;
  }

  function Create(p) {
    var React = R(), isMsg = p.kind === 'message';
    var st = React.useState({ name: '', mode: 'blank', brief: '', kind: 'headline', text: '', imageId: '', alt: '', drafts: null, pick: {}, busy: false, err: '' });
    var s = st[0], setS = st[1];
    function set(patch) { setS(function (c) { return Object.assign({}, c, patch); }); }
    var assets = useSel(function (w) { return w.assets; });
    var w = world(), imgs = w && AS() ? AS().list(w) : EMPTY;
    var kinds = isMsg ? ['headline', 'body', 'cta'] : [s.kind];
    var canDraft = isMsg || DRAFTABLE[s.kind];
    var fromBrief = s.mode === 'brief' && canDraft;
    function write() {
      if (!s.brief.trim()) return set({ err: 'Say what this is for first: who it is for, what you are offering, any deadline.' });
      set({ busy: true, err: '' });
      draft(kinds.filter(function (k) { return DRAFTABLE[k]; }), s.brief.trim(), 3).then(function (d) {
        var any = Object.keys(d).some(function (k) { return d[k].length; });
        var pick = {}; Object.keys(d).forEach(function (k) { pick[k] = 0; });
        set({ busy: false, drafts: d, pick: pick, text: !isMsg && d[s.kind] && d[s.kind][0] ? d[s.kind][0].value : s.text, err: any ? '' : 'Nothing came back. Write it yourself below.' });
      });
    }
    function valueFor(kind) {
      var d = s.drafts && s.drafts[kind];
      if (fromBrief && d && d[s.pick[kind] || 0]) return d[s.pick[kind] || 0];
      return { kind: kind, value: STARTER[kind], tags: {} };
    }
    function imageBlockId(imageId, alt) {
      var KK = K(), w2 = world(), have = KK.blocks(w2).filter(function (b) { return b.kind === 'image' && b.value && b.value.imageId === imageId && !b.archived && !b.retired; })[0];
      if (have) return { ok: true, id: have.id };
      var r = dispatch('block/create', { block: { kind: 'image', value: { imageId: imageId, alt: alt }, tags: {} }, note: 'Added from the image library' });
      return r.ok ? { ok: true, id: r.created && r.created[0] } : { ok: false, error: r.error };
    }
    function make() {
      var KK = K(), note = fromBrief ? 'Drafted by Copy Drafter from a brief, picked by you' : 'Started from scratch';
      if (isMsg) {
        if (!s.name.trim()) return set({ err: 'Give the message a name.' });
        var slots = {}, i, k, r;
        for (i = 0; i < kinds.length; i++) {
          k = kinds[i]; var v = valueFor(k);
          r = dispatch('block/create', { block: { kind: k, value: v.value, tags: v.tags || {} }, note: note });
          if (!r.ok) return set({ err: r.error });
          slots[k] = r.created && r.created[0];
        }
        if (s.imageId) { var im = AS().get(world(), s.imageId), ib = imageBlockId(s.imageId, im ? im.alt : ''); if (!ib.ok) return set({ err: ib.error }); slots.image = ib.id; }
        r = dispatch('message/create', { message: { name: s.name.trim(), slots: slots, tags: {} }, note: note });
        if (!r.ok) return set({ err: r.error });
        return p.onDone({ kind: 'message', id: r.created && r.created[0] });
      }
      if (s.kind === 'image') {
        if (!s.imageId) return set({ err: 'Pick an image from the library.' });
        var im2 = AS().get(world(), s.imageId), b = imageBlockId(s.imageId, s.alt.trim() || (im2 ? im2.alt : ''));
        return b.ok ? p.onDone({ kind: 'block', id: b.id }) : set({ err: b.error });
      }
      var text = s.text.trim(), tags = fromBrief && s.drafts && s.drafts[s.kind] && s.drafts[s.kind][s.pick[s.kind] || 0] && s.drafts[s.kind][s.pick[s.kind] || 0].value === text ? s.drafts[s.kind][s.pick[s.kind]].tags : {};
      var r2 = dispatch('block/create', { block: { kind: s.kind, value: text, tags: tags || {} }, note: note });
      return r2.ok ? p.onDone({ kind: 'block', id: r2.created && r2.created[0] }) : set({ err: r2.error });
    }
    var max = limitOf(s.kind);
    return h`<section className="cc-create" aria-labelledby="cc-create-h">
      <header className="cc-head"><h2 id="cc-create-h" className="cc-h">${isMsg ? 'New message' : 'New block'}</h2>
        <p className="cc-muted">${isMsg ? 'A message is a headline, body and button made from reusable blocks. Start blank, or describe it and let Copy Drafter write three options for each.'
          : 'A block is one reusable piece, like a headline or a button. Write it, or let Copy Drafter write three options.'}</p></header>
      ${isMsg ? h`<label className="cc-field"><span className="cc-k">Name</span><input id="cc-name" className="ct-input" maxLength="80" value=${s.name} placeholder="Winter layers, launch week" onChange=${function (e) { set({ name: e.target.value, err: '' }); }} /></label>`
        : h`<label className="cc-field"><span className="cc-k">Kind</span><select id="cc-kind" className="ct-select" value=${s.kind} onChange=${function (e) { set({ kind: e.target.value, drafts: null, err: '', mode: DRAFTABLE[e.target.value] ? s.mode : 'blank' }); }}>${KIND_OPTS.map(function (o) { return h`<option key=${o[0]} value=${o[0]}>${o[1]}</option>`; })}</select></label>`}
      ${s.kind === 'image' && !isMsg ? null : h`<div className="cc-seg" role="group" aria-label="How to start">
        <button type="button" className=${cx('cc-segb', s.mode === 'blank' && 'is-on')} aria-pressed=${s.mode === 'blank' ? 'true' : 'false'} onClick=${function () { set({ mode: 'blank', err: '' }); }}>${isMsg ? 'Start blank' : 'Write it myself'}</button>
        ${canDraft ? h`<button type="button" className=${cx('cc-segb', s.mode === 'brief' && 'is-on')} aria-pressed=${s.mode === 'brief' ? 'true' : 'false'} onClick=${function () { set({ mode: 'brief', err: '' }); }}>From a brief</button>` : null}</div>`}
      ${fromBrief ? h`<div className="cc-brief">
        <label className="cc-field"><span className="cc-k">What is it for?</span>
          <textarea id="cc-brief" className="ct-ta" rows="3" maxLength="600" value=${s.brief} placeholder="Warm base layers for first-frost hikers, 15% off until Sunday" onChange=${function (e) { set({ brief: e.target.value, err: '' }); }}></textarea></label>
        <p className="ct-actions"><${Btn} kind="secondary" busy=${s.busy} onClick=${write}>${s.busy ? 'Writing' + ELL : 'Copy Drafter writes 3 options'}<//><${Mark} id="copy" /></p>
        ${s.drafts ? h`<div className="cc-drafts">${kinds.filter(function (k) { return DRAFTABLE[k]; }).map(function (k) {
          return h`<${Options} key=${k} kind=${k} label=${k === 'cta' ? 'Button' : k.charAt(0).toUpperCase() + k.slice(1)} list=${s.drafts[k]} pick=${s.pick[k] || 0}
            onPick=${function (i) { var pk = Object.assign({}, s.pick); pk[k] = i; set(isMsg ? { pick: pk } : { pick: pk, text: s.drafts[k][i].value }); }} />`; })}</div>` : null}</div>` : null}
      ${!isMsg && s.kind !== 'image' && (s.mode === 'blank' || s.drafts) ? h`<label className="cc-field"><span className="cc-k">Text <span className=${cx('cc-count', s.text.length > max && 'is-over')}>${s.text.length}/${max}</span></span>
        <textarea id="cc-text" className="ct-ta" rows=${s.kind === 'body' ? 4 : 2} value=${s.text} onChange=${function (e) { set({ text: e.target.value, err: '' }); }}></textarea></label>` : null}
      ${(isMsg || s.kind === 'image') ? h`<div className="cc-field"><span className="cc-k">${isMsg ? 'Image (optional)' : 'Image'}</span>
        <div className="cc-picks" role="radiogroup" aria-label="Image">
          ${isMsg ? h`<button type="button" role="radio" aria-checked=${!s.imageId ? 'true' : 'false'} className=${cx('cc-pickb', !s.imageId && 'is-on')} onClick=${function () { set({ imageId: '' }); }}>None</button>` : null}
          ${imgs.map(function (a) {
            return h`<button key=${a.id} type="button" role="radio" aria-checked=${s.imageId === a.id ? 'true' : 'false'} title=${a.name} className=${cx('cc-pickb', 'cc-pickimg', s.imageId === a.id && 'is-on')}
              onClick=${function () { set({ imageId: a.id, alt: a.alt }); }}><span className="cc-thumb"><${Pic} rec=${a} /></span><span className="cc-pickname">${a.name}</span></button>`; })}</div></div>` : null}
      ${s.err ? h`<p className="ct-msg is-crit" role="alert">${s.err}</p>` : null}
      <p className="ct-actions"><${Btn} kind="primary" id="cc-make" onClick=${make}>${isMsg ? 'Create message' : 'Add to library'}<//><${Btn} kind="ghost" onClick=${p.onClose}>Cancel<//></p>
      ${isMsg && s.mode === 'blank' ? h`<p className="cc-muted">You get three starter lines you then rewrite in Compose.</p>` : null}
    </section>`;
  }

  /* ======================= pictures ======================= */
  // One image, filling its box: an upload as <img>, a built-in illustration as the usual scene, or a plain placeholder.
  function Pic(p) {
    var a = p.rec, S = MC.ui && MC.ui.Scene, url = a.source === 'scene' ? '' : AS().urlOf(a);
    if (a.source === 'scene') return S ? h`<${S} imageId=${a.id} title=${a.alt} style=${p.style || { borderRadius: 0, height: '100%', objectFit: 'cover' }} />` : null;
    if (!url) return h`<span className="cc-nopic" role="img" aria-label=${a.name + ': picture not available in this session'}>${isReal() ? 'Loading' : 'Not saved'}</span>`;
    return h`<img src=${url} alt=${a.alt || ''} className="cc-img" style=${p.style} referrerPolicy="no-referrer" draggable="false" />`;
  }

  // D10: the same image in every place it will run, cropped around the focal point, with the platform's covered areas marked.
  function Placements(p) {
    var a = p.rec, f = p.focal, A = AS();
    var notes = A.PLACEMENTS.map(function (pl) { return { pl: pl, crop: A.cropRect(a, pl.ratio, f), notes: A.placementNotes(a, pl, f) }; });
    var worry = notes.filter(function (n) { return n.notes.some(function (x) { return x.level === 'warn'; }); }).length;
    return h`<section className="cc-places" aria-labelledby="cc-places-h">
      <h3 id="cc-places-h" className="ct-h">Where it will run</h3>
      <p className="cc-muted">${worry ? plural(worry, 'placement needs', 'placements need') + ' a look. Move the focal point to change every crop at once.' : 'Every placement keeps the focal point in view.'}</p>
      <ul className="cc-pl-grid">${notes.map(function (n) {
        var pl = n.pl, s = pl.safe, at = { x: (f.x - n.crop.x) / n.crop.w, y: (f.y - n.crop.y) / n.crop.h };
        return h`<li key=${pl.id} className="cc-pl">
          <div className="cc-frame" style=${{ aspectRatio: String(pl.ratio) }} role="img" aria-label=${pl.label + ' crop of ' + a.name}>
            ${a.source === 'scene' ? h`<${Pic} rec=${a} style=${A.cropStyle(n.crop)} />` : (A.urlOf(a) ? h`<img src=${A.urlOf(a)} alt="" className="cc-img" style=${A.cropStyle(n.crop)} referrerPolicy="no-referrer" draggable="false" />` : h`<${Pic} rec=${a} />`)}
            ${s.t ? h`<span className="cc-safe" style=${{ top: 0, left: 0, right: 0, height: s.t * 100 + '%' }}></span>` : null}
            ${s.b ? h`<span className="cc-safe" style=${{ bottom: 0, left: 0, right: 0, height: s.b * 100 + '%' }}></span>` : null}
            ${s.r ? h`<span className="cc-safe" style=${{ top: 0, bottom: 0, right: 0, width: s.r * 100 + '%' }}></span>` : null}
            <span className="cc-dot" style=${{ left: Math.max(2, Math.min(98, at.x * 100)) + '%', top: Math.max(2, Math.min(98, at.y * 100)) + '%' }}></span>
          </div>
          <p className="cc-pl-name">${pl.label}</p>
          <ul className="cc-pl-notes">${n.notes.map(function (x, i) { return h`<li key=${i} className=${'is-' + x.level}>${x.text}</li>`; })}</ul>
        </li>`; })}</ul>
      <p className="cc-muted">The shaded bands are covered by the app or by the headline; keep the subject out of them. The dot is your focal point.</p>
    </section>`;
  }

  /* ======================= assets ======================= */
  function Flags(p) {
    return h`<ul className="cc-flags">${p.flags.map(function (f) { return h`<li key=${f.id} className=${'is-' + f.level}><${Mark} id="copy" size=${12} /> ${f.text}</li>`; })}</ul>`;
  }

  function Detail(p) {
    var React = R(), a = p.rec, A = AS(), w = world();
    var init = function () { return { name: a.name, alt: a.alt || '', tags: (a.tags || EMPTY).join(', '), holder: (a.rights && a.rights.holder) || '', expires: (a.rights && a.rights.expires) || '', fx: a.focal.x, fy: a.focal.y }; };
    var st = React.useState(init), s = st[0], setS = st[1];
    var ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var cs = React.useState(false), confirm = cs[0], setConfirm = cs[1];
    function set(patch) { setS(function (c) { return Object.assign({}, c, patch); }); setMsg(null); }
    React.useEffect(function () { setS(init()); setConfirm(false); }, [a.id, a.name, a.alt, JSON.stringify(a.tags), JSON.stringify(a.rights), a.focal.x, a.focal.y]);
    var tags = s.tags.split(',').map(function (t) { return t.trim(); }).filter(Boolean);
    var dirty = s.name !== a.name || s.alt !== (a.alt || '') || tags.join('|') !== (a.tags || EMPTY).join('|') || s.holder !== ((a.rights && a.rights.holder) || '') || s.expires !== ((a.rights && a.rights.expires) || '') || s.fx !== a.focal.x || s.fy !== a.focal.y;
    var focal = { x: s.fx, y: s.fy };
    var trial = Object.assign({}, a, { alt: s.alt, rights: { holder: s.holder, expires: s.expires } });
    var flags = A.flags(w, trial), used = A.messagesUsing(w, a.id), usedB = A.blocksUsing(w, a.id);
    var scene = a.source === 'scene';
    function save() {
      var patch = { id: a.id };
      if (s.name !== a.name) patch.name = s.name;
      if (s.alt !== (a.alt || '')) patch.alt = s.alt;
      if (tags.join('|') !== (a.tags || EMPTY).join('|')) patch.tags = tags;
      if (s.holder !== ((a.rights && a.rights.holder) || '') || s.expires !== ((a.rights && a.rights.expires) || '')) patch.rights = { holder: s.holder, expires: s.expires };
      if (s.fx !== a.focal.x || s.fy !== a.focal.y) patch.focal = { x: s.fx, y: s.fy };
      var r = dispatch('asset/update', patch);
      setMsg(r.ok ? { tone: 'good', text: 'Saved.' } : { tone: 'crit', text: r.error });
    }
    function pickPoint(e) {
      var box = e.currentTarget.getBoundingClientRect();
      if (!box.width || !box.height) return;
      set({ fx: Math.round(Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * 100) / 100, fy: Math.round(Math.max(0, Math.min(1, (e.clientY - box.top) / box.height)) * 100) / 100 });
    }
    function makeBlock() {
      var r = dispatch('block/create', { block: { kind: 'image', value: { imageId: a.id, alt: s.alt.trim() || a.alt || '' }, tags: {} }, note: 'Added from the image library' });
      setMsg(r.ok ? { tone: 'good', text: 'Added to the library as an image block. Swap it into a message in Compose.' } : { tone: 'crit', text: r.error });
    }
    function remove() {
      var r = dispatch('asset/remove', { id: a.id });
      if (r.ok) p.onClose(); else { setMsg({ tone: 'crit', text: r.error }); setConfirm(false); }
    }
    return h`<section className="cc-detail" aria-labelledby="cc-detail-h">
      <header className="cc-d-head"><h3 id="cc-detail-h" className="cc-h">${a.name}</h3><${Btn} kind="ghost" size="sm" onClick=${p.onClose}>Close<//></header>
      <div className="cc-d-grid">
        <div className="cc-d-pic">
          <div className="cc-focal" onClick=${pickPoint} role="presentation" style=${{ aspectRatio: a.w + ' / ' + a.h }}>
            <${Pic} rec=${a} style=${{ borderRadius: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
            <span className="cc-dot cc-dot-big" style=${{ left: s.fx * 100 + '%', top: s.fy * 100 + '%' }}></span>
          </div>
          <p className="cc-muted">Click the picture to set the focal point: what must stay in view when it is cropped.</p>
          <div className="cc-sliders">
            <label className="cc-field"><span className="cc-k">Focal point, left to right</span><input type="range" min="0" max="1" step="0.01" value=${s.fx} onChange=${function (e) { set({ fx: +e.target.value }); }} /></label>
            <label className="cc-field"><span className="cc-k">Focal point, top to bottom</span><input type="range" min="0" max="1" step="0.01" value=${s.fy} onChange=${function (e) { set({ fy: +e.target.value }); }} /></label>
          </div>
        </div>
        <div className="cc-d-form">
          ${flags.length ? h`<${Flags} flags=${flags} />` : h`<p className="cc-ok"><${Mark} id="copy" size=${12} /> Alt text and rights look fine.</p>`}
          <label className="cc-field"><span className="cc-k">Name</span><input className="ct-input" maxLength="80" value=${s.name} onChange=${function (e) { set({ name: e.target.value }); }} /></label>
          <label className="cc-field"><span className="cc-k">Alt text <span className="cc-count">${s.alt.length}/300</span></span>
            <textarea className="ct-ta" rows="2" maxLength="300" value=${s.alt} placeholder="Say what the picture shows, in a sentence" onChange=${function (e) { set({ alt: e.target.value }); }}></textarea></label>
          <label className="cc-field"><span className="cc-k">Tags, separated by commas</span><input className="ct-input" value=${s.tags} placeholder="winter, jacket, hero" onChange=${function (e) { set({ tags: e.target.value }); }} /></label>
          ${(a.auto || EMPTY).length ? h`<p className="cc-auto"><${Mark} id="copy" size=${12} /> <span className="cc-k">Copy Drafter tagged</span> ${(a.auto || EMPTY).map(function (t) { return h`<span key=${t} className="ct-pill">${t}</span>`; })}</p>` : null}
          ${scene ? h`<p className="cc-muted">Rights: ${a.rights.holder}.</p>` : h`<div className="cc-two">
            <label className="cc-field"><span className="cc-k">Rights holder</span><input className="ct-input" maxLength="120" value=${s.holder} placeholder="Photographer, agency or our own" onChange=${function (e) { set({ holder: e.target.value }); }} /></label>
            <label className="cc-field"><span className="cc-k">Licence runs out</span><input className="ct-input" type="date" value=${s.expires} onChange=${function (e) { set({ expires: e.target.value }); }} /></label></div>`}
          <p className="ct-actions"><${Btn} kind="primary" disabled=${!dirty} onClick=${save}>Save changes<//><${Btn} kind="secondary" onClick=${makeBlock}>Make an image block<//>
            ${!scene ? (confirm ? h`<span className="cc-confirm">Remove this image? <${Btn} kind="danger" size="sm" onClick=${remove}>Yes, remove<//><${Btn} kind="ghost" size="sm" onClick=${function () { setConfirm(false); }}>Keep<//></span>`
              : h`<${Btn} kind="ghost" onClick=${function () { setConfirm(true); }}>Remove<//>`) : null}</p>
          ${msg ? h`<p className=${'ct-msg is-' + msg.tone} role=${msg.tone === 'crit' ? 'alert' : 'status'}>${msg.text}</p>` : null}
          <${Details} summary="Details">
            <dl className="cc-dl">
              <dt>File</dt><dd>${a.source === 'scene' ? 'Built-in illustration' : (A.MIME_LABEL[a.mime] || a.mime) + ', ' + a.w + ' × ' + a.h + ' px, ' + Math.max(1, Math.round(a.bytes / 1024)) + ' KB'}</dd>
              <dt>Used in</dt><dd>${used.length ? used.map(function (m) { return m.name; }).join(', ') : (usedB.length ? plural(usedB.length, 'image block') + ', not in a message yet' : 'Nothing yet')}</dd>
              ${A.isSampleOnly(a) ? h`<dt>Storage</dt><dd>Sample workspace: kept in this tab only, not saved.</dd>` : (a.remote ? h`<dt>Storage</dt><dd>On your workspace server.</dd>` : null)}
            </dl>
          <//>
        </div>
      </div>
      <${Placements} rec=${trial} focal=${focal} />
    </section>`;
  }

  function Assets(p) {
    var React = R(), A = AS();
    var ass = useSel(function (w) { return w.assets; }), cont = useSel(function (w) { return w.content; }), tickRef = useSel(function (w) { return w.meta && w.meta.tick; });
    useSel(function (w) { return w.cdx; });   /* P7B-W4: folders and collections re-render the library */
    var st = React.useState({ sel: p.openId || null, q: '', show: 'all', busy: false, msg: null, drag: false }), s = st[0], setS = st[1];
    var inp = React.useRef(null);
    function set(patch) { setS(function (c) { return Object.assign({}, c, patch); }); }
    var w = world();
    if (!w || !A) return h`<p className="ct-empty">Loading${ELL}</p>`;
    var list = A.list(w), attention = A.attention(w), need = {};
    attention.forEach(function (x) { need[x.asset.id] = x.flags; });
    var q = s.q.trim().toLowerCase();
    var rows = list.filter(function (a) {
      if (s.show === 'attention' && !need[a.id]) return false;
      if (s.show === 'uploads' && a.source === 'scene') return false;
      if (s.folder && MC.cdx && (MC.cdx.folderOf(w, a.id) || '') !== s.folder) return false;   /* P7B-W4 */
      if (s.coll && MC.cdx && (MC.cdx.collectionsOf(w, a.id).map(function (c) { return c.id; }).indexOf(s.coll) < 0)) return false;
      return !q || (a.name + ' ' + (a.tags || EMPTY).join(' ') + ' ' + (a.auto || EMPTY).join(' ') + ' ' + str(a.alt)).toLowerCase().indexOf(q) >= 0;
    });
    var selRec = s.sel ? A.get(w, s.sel) : null;
    if (selRec && selRec.removed) selRec = null;
    function upload(files) {
      var f = files && files[0]; if (!f) return;
      set({ busy: true, msg: null });
      A.upload(f).then(function (r) {
        set(r.ok ? { busy: false, sel: r.id, msg: { tone: 'good', text: r.sample ? 'Added for this session. Sample uploads are not saved.' : 'Uploaded. Add alt text and the rights holder next.' } } : { busy: false, msg: { tone: 'crit', text: r.error } });
      });
      if (inp.current) inp.current.value = '';
    }
    var real = isReal(), nUp = list.filter(function (a) { return a.source !== 'scene'; }).length;
    return h`<div className="cc-assets"
        onDragOver=${function (e) { e.preventDefault(); if (!s.drag) set({ drag: true }); }} onDragLeave=${function () { set({ drag: false }); }}
        onDrop=${function (e) { e.preventDefault(); set({ drag: false }); upload(e.dataTransfer && e.dataTransfer.files); }}>
      <header className="cc-a-head">
        <div><p className="cc-lead">Your pictures, with alt text, rights and a focal point so they crop well everywhere.</p>
          <p className="cc-muted">${real ? 'Uploads are stored on your workspace server. PNG, JPEG, WebP or GIF, up to 2 MB.' : 'Sample workspace: uploads stay in this tab and are not saved. PNG, JPEG, WebP or GIF, up to 2 MB.'}</p></div>
        <div className="ct-actions"><input ref=${inp} id="cc-file" className="ct-sr" type="file" accept=${A.ACCEPT} aria-label="Choose an image to upload" onChange=${function (e) { upload(e.target.files); }} />
          <${Btn} kind="primary" id="cc-upload" busy=${s.busy} onClick=${function () { if (inp.current) inp.current.click(); }}>${s.busy ? 'Uploading' + ELL : 'Upload image'}<//></div>
      </header>
      ${s.drag ? h`<p className="cc-drop" role="status">Drop the image to upload it</p>` : null}
      ${s.msg ? h`<p className=${'ct-msg is-' + s.msg.tone} role=${s.msg.tone === 'crit' ? 'alert' : 'status'}>${s.msg.text}</p>` : null}
      ${attention.length ? h`<section className="cc-attn" aria-labelledby="cc-attn-h"><h3 id="cc-attn-h" className="ct-h"><${Mark} id="copy" size=${12} /> Needs a look (${attention.length})</h3>
        <ul>${attention.slice(0, 6).map(function (x) {
          return h`<li key=${x.asset.id}><button type="button" className="ct-link" onClick=${function () { set({ sel: x.asset.id }); }}>${x.asset.name}</button><span className="cc-muted"> ${DOT} ${x.flags.map(function (f) { return f.text.split('. ')[0].replace(/\.$/, ''); }).join('; ')}</span></li>`; })}</ul>
        ${attention.length > 6 ? h`<button type="button" className="ct-link" onClick=${function () { set({ show: 'attention' }); }}>Show all ${attention.length}</button>` : null}</section>`
        : (nUp ? h`<p className="cc-ok"><${Mark} id="copy" size=${12} /> Every image has alt text and a clear licence.</p>` : null)}
      <div className="ct-filters">
        <label className="ct-filter ct-filter-q"><span>Search</span><input className="ct-input" type="search" placeholder="Name, tag, colour" value=${s.q} onChange=${function (e) { set({ q: e.target.value }); }} /></label>
        <label className="ct-filter"><span>Show</span><select className="ct-select" value=${s.show} onChange=${function (e) { set({ show: e.target.value }); }}>
          <option value="all">All images</option><option value="attention">Needs a look</option><option value="uploads">My uploads</option></select></label>
${/* P7B-W4: folders and collections */ MC.cdx && (MC.cdx.folders(w).length || MC.cdx.collections(w).length) ? h`<label className="ct-filter"><span>Folder</span><select id="cd-filter-folder" className="ct-select" value=${s.folder || ''} onChange=${function (e) { set({ folder: e.target.value }); }}><option value="">All folders</option>${MC.cdx.folders(w).map(function (f) { return h`<option key=${f.id} value=${f.id}>${MC.cdx.folderPath(w, f.id)}</option>`; })}</select></label>
          <label className="ct-filter"><span>Collection</span><select id="cd-filter-coll" className="ct-select" value=${s.coll || ''} onChange=${function (e) { set({ coll: e.target.value }); }}><option value="">All images</option>${MC.cdx.collections(w).map(function (c) { return h`<option key=${c.id} value=${c.id}>${c.name}</option>`; })}</select></label>` : null}
        <span className="ct-count" aria-live="polite">${plural(rows.length, 'image')}</span>
      </div>
      ${nUp ? null : h`<p className="cc-muted">No uploads yet. The six illustrations below are built in; upload your own photos to use them in messages.</p>`}
      <ul className="cc-grid">${rows.map(function (a) {
        var f = need[a.id];
        return h`<li key=${a.id}><button type="button" className=${cx('cc-card', s.sel === a.id && 'is-on')} aria-pressed=${s.sel === a.id ? 'true' : 'false'} onClick=${function () { set({ sel: s.sel === a.id ? null : a.id }); }}>
          <span className="cc-card-pic"><${Pic} rec=${a} /></span>
          <span className="cc-card-name">${a.name}</span>
          <span className="cc-card-meta">${a.source === 'scene' ? 'Built in' : (A.isSampleOnly(a) ? 'Sample, not saved' : A.MIME_LABEL[a.mime])}${f ? '' : ''}</span>
          ${f ? h`<span className=${cx('ct-pill', 'is-warn')}>${f.some(function (x) { return x.id === 'alt'; }) ? 'Alt text' : (f.some(function (x) { return x.id === 'expiry'; }) ? 'Licence' : 'Rights')}</span>` : null}
        </button></li>`; })}</ul>
      ${rows.length ? null : h`<p className="ct-empty">No images match.</p>`}
      ${MC.views.assetsDepth ? h`<${MC.views.assetsDepth.Panel} rows=${rows} sel=${s.sel} onSelect=${function (id) { set({ sel: id }); }} />` : null}
      ${selRec ? h`<${Detail} key=${selRec.id} rec=${selRec} onClose=${function () { set({ sel: null }); }} />` : null}
    </div>`;
  }

  V.Create = Create;
  V.Assets = Assets;
  V.Pic = Pic;
})();
