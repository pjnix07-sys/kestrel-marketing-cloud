/* Marketing Cloud - MC.studio.open(): the content studio, a full-screen visual editor for email, landing pages, web banners and in-app
   messages (docs/GAPS-PLAN.md F1). Left: blocks, saved sections and layers. Centre: the canvas. Right: the inspector. Top: device
   switch with per-device overrides, undo and redo, zoom, preview, code, save. "Ask the agent" turns a sentence into edits you accept
   or reject one by one. Every save, attach, saved section and agent review is a logged catalog action (studio/*).
   Open it with MC.studio.open({ designId } | { kind, messageId?, channel?, pageId?, name? }); MC.ui.DesignButton is the entry point.
   Hooks for the render and code lanes: MC.studio.render(doc, device) -> html, MC.studio.sandbox.Frame { html, width, title },
   MC.studio.CodeEditor { doc, device, onChange(doc), onClose() }. When they are absent the preview draws the canvas and Code is unavailable. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  var React = window.React;
  function Mo() { return S.model; }
  function h() { return MC.html.apply(null, arguments); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function Icon(p) { var I = MC.ui && MC.ui.Icon; return I ? h`<${I} name=${p.name} size=${p.size || 16} />` : null; }
  function Btn(p) { var B = MC.ui && MC.ui.Button; return B ? h`<${B} ...${p}>${p.children}<//>` : h`<button type="button" onClick=${p.onClick}>${p.children}</button>`; }
  function dispatch(type, payload) {
    try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  /* QA G F14: a confirmation people can see wherever the builder sits (the same toast every other page uses). undo, when given, runs from the toast. */
  S._toast = function (text, tone, undo) {
    try { if (MC.uiStore && MC.uiStore.addToast) MC.uiStore.addToast({ text: text, tone: tone || 'good', actions: undo ? [{ label: 'Undo', kind: 'run', run: undo }] : [] }); } catch (e) { /* the in-builder bar still says it */ }
  };
  if (MC.icons) {
    if (!MC.icons.tablet) MC.icons.tablet = 'M5 3h14v18H5zM11 18h2';
    if (!MC.icons.desktop) MC.icons.desktop = MC.icons.monitor || 'M3 5h18v11H3zM9 20h6M12 16v4';
  }

  /* ======================= starting points and built-in sections ======================= */
  function brandName(world) { var T = MC.templates, f = T && T.footer ? T.footer(world) : null; return f && f.legal ? f.legal.split('.')[0].replace(/\s+/g, ' ').trim() : 'Your brand'; }
  function footerText(world) { var T = MC.templates, f = T && T.footer ? T.footer(world) : null; return f ? [f.legal, f.address].filter(Boolean).join(' ') : ''; }
  var BUILTIN = [
    { id: 'header', label: 'Header with logo', note: 'Brand colour bar with the name. Locked by the brand.', build: function (t, w) {
      return Mo().make('section', { name: 'Header', lock: 'brand', style: { padding: '20px 32px', background: t.colors.brand }, bind: { background: 'colors.brand' }, children: [
        Mo().make('heading', { props: { html: brandName(w), level: 2 }, style: { align: 'center', color: '#FFFFFF', fontSize: 22, padding: '0' }, bind: {} }, t)] }, t); } },
    { id: 'hero', label: 'Hero', note: 'Picture, headline, a line of words and a button.', build: function (t) {
      return Mo().make('section', { name: 'Hero', style: { padding: '32px', background: t.colors.paper }, bind: { background: 'colors.paper' }, children: [
        Mo().make('image', {}, t),
        Mo().make('heading', { props: { html: 'Trail season starts now', level: 1 } }, t),
        Mo().make('text', { props: { html: 'Lighter packs, warmer layers and the boots that are ready for the first morning out.' } }, t),
        Mo().make('button', { props: { label: 'Shop the collection', href: '{link}' } }, t)] }, t); } },
    { id: 'offer', label: 'Offer', note: 'One clear offer with its end date.', build: function (t) {
      return Mo().make('section', { name: 'Offer', style: { padding: '8px 32px 24px', background: t.colors.paper }, bind: { background: 'colors.paper' }, children: [Mo().make('offer', { props: { text: 'Write the offer in one sentence.' } }, t)] }, t); } },
    { id: 'products', label: 'Two products', note: 'Two columns, each with a product and a button.', build: function (t) {
      var c = function () { return Mo().make('column', { style: { width: '50%' }, children: [Mo().make('product', {}, t), Mo().make('button', { props: { label: 'View', href: '{link}' } }, t)] }, t); };
      return Mo().make('section', { name: 'Products', style: { padding: '16px 32px 24px', background: t.colors.paper }, bind: { background: 'colors.paper' }, children: [Mo().make('columns', { children: [c(), c()] }, t)] }, t); } },
    { id: 'story', label: 'Picture and words', note: 'A picture beside a short paragraph. Good for what it is and why.', build: function (t) {   /* P8-B */
      return Mo().make('section', { name: 'Picture and words', style: { padding: '24px 32px', background: t.colors.paper }, bind: { background: 'colors.paper' }, children: [Mo().make('columns', { children: [
        Mo().make('column', { style: { width: '45%' }, children: [Mo().make('image', {}, t)] }, t),
        Mo().make('column', { style: { width: '55%' }, children: [Mo().make('heading', { props: { html: 'Why it is worth the pack space', level: 2 } }, t), Mo().make('text', { props: { html: 'Two plain sentences about what it does for the person using it.' } }, t)] }, t)] }, t)] }, t); } },
    { id: 'cta', label: 'Call to action', note: 'One line and one button to close the page.', build: function (t) {   /* P8-B */
      return Mo().make('section', { name: 'Call to action', style: { padding: '40px 32px', background: t.colors.brand }, bind: { background: 'colors.brand' }, children: [
        Mo().make('heading', { props: { html: 'Ready when you are', level: 2 }, style: { color: '#FFFFFF', align: 'center' }, bind: {} }, t),
        Mo().make('button', { props: { label: 'Shop now', href: '{link}' }, style: { background: '#FFFFFF', color: t.colors.brand, align: 'center' }, bind: {} }, t)] }, t); } },
    { id: 'footer', label: 'Legal footer', note: 'Address, legal line and unsubscribe. Locked by the brand.', build: function (t, w) {
      return Mo().make('section', { name: 'Footer', lock: 'brand', style: { padding: '20px 32px', background: '#F4F6F0' }, children: [
        Mo().make('text', { props: { html: Mo().sanitiseInline(footerText(w) + ' <a href="{unsubscribe}">Unsubscribe</a>') }, style: { fontSize: 12, color: t.colors.muted, align: 'center', padding: '0' }, bind: { color: 'colors.muted' } }, t)] }, t); } }
  ];
  function builtin(id) { for (var i = 0; i < BUILTIN.length; i++) if (BUILTIN[i].id === id) return BUILTIN[i]; return null; }
  S.builtin = builtin;   /* P9-C: js/studio/draft.js builds on the same built-in sections */
  function add(doc, node) { return Mo().insert(doc, 'root', (doc.root.children || []).length, node); }
  // starter(kind, tokens, world) -> a design with a sensible first layout for the kind.
  S.starter = function (kind, tokens, world, opts) {
    var M = Mo(), t = tokens || M.brandTokens(world), d = M.create(kind, t, opts), B = function (id) { return builtin(id).build(t, world); };
    if (kind === 'email') { d = add(d, B('header')); d = add(d, B('hero')); d = add(d, B('offer')); d = add(d, B('products')); d = add(d, B('footer')); }
    else if (kind === 'page') {
      d = add(d, M.make('section', { name: 'Hero', style: { padding: '72px 48px', background: t.colors.brand }, bind: { background: 'colors.brand' }, children: [
        M.make('heading', { props: { html: 'Meet the new season', level: 1 }, style: { fontSize: 44, color: '#FFFFFF', align: 'center' }, bind: {} }, t),
        M.make('text', { props: { html: 'What it is, who it is for, and why it is worth the pack space.' }, style: { color: '#FFFFFF', align: 'center', fontSize: 18 }, bind: {} }, t),
        M.make('button', { props: { label: 'Shop now', href: '{link}' }, style: { background: '#FFFFFF', color: t.colors.brand, align: 'center' }, bind: {} }, t)] }, t));
      d = add(d, B('products'));
      d = add(d, M.make('section', { name: 'Footer', style: { padding: '24px 48px', background: '#F4F6F0' }, children: [M.make('text', { props: { html: Mo().sanitiseInline(footerText(world)) }, style: { fontSize: 12, align: 'center', color: t.colors.muted }, bind: { color: 'colors.muted' } }, t)] }, t));
    } else if (kind === 'web') {
      d = add(d, M.make('section', { name: 'Banner', style: { padding: '24px 32px', background: t.colors.paper }, bind: { background: 'colors.paper' }, children: [M.make('columns', { children: [
        M.make('column', { style: { width: '55%' }, children: [M.make('heading', { props: { html: 'Winter sale: 20% off', level: 2 } }, t), M.make('text', { props: { html: 'Ends Sunday.' } }, t), M.make('button', { props: { label: 'Shop the sale', href: '{link}' } }, t)] }, t),
        M.make('column', { style: { width: '45%' }, children: [M.make('image', {}, t)] }, t)] }, t)] }, t));
    } else if (kind === 'inapp' && S.onsite) {
      return S.onsite.starter('inapp', 'update', world, opts);   /* lane D: a real in-app starter, with its layout and "when it shows" */
    } else {
      d = add(d, M.make('section', { name: 'Message', style: { padding: '24px', background: t.colors.paper }, bind: { background: 'colors.paper' }, children: [
        M.make('heading', { props: { html: 'Your pack is ready', level: 2 }, style: { fontSize: 22 } }, t), M.make('text', { props: { html: 'Pick up where you left off.' } }, t), M.make('button', { props: { label: 'Open it', href: '{link}' } }, t)] }, t));
    }
    return d;
  };

  // Phase 6 M5 (Phase 5 follow-up): "Design" from a message starts from that message's own blocks, not the generic starter.
  // fromMessage(world, messageId, channel, tokens, opts) -> a design: the brand header, then the message's image, headline, body, offer,
  // button (its call to action), claims and sign-off as studio nodes, then the legal footer. Returns null when the message is gone.
  function esc(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  S.fromMessage = function (world, messageId, channel, tokens, opts) {
    var K = MC.content, M = Mo(), m = world && K && K.message ? K.message(world, messageId) : null;
    if (!m) return null;
    var t = tokens || M.brandTokens(world), r = K.resolve(world, m, channel || 'email'), P = r.parts, d = M.create('email', t, Object.assign({ name: m.name }, opts || {}));
    var kids = [];
    if (P.image && P.image.imageId) kids.push(M.make('image', { props: { imageId: P.image.imageId, alt: P.image.alt || '' } }, t));
    if (P.headline) kids.push(M.make('heading', { props: { html: M.sanitiseInline(esc(P.headline)), level: 1 } }, t));
    if (P.body) kids.push(M.make('text', { props: { html: M.sanitiseInline(esc(P.body)) } }, t));
    if (P.offer && P.offer.text) kids.push(M.make('offer', { props: { text: P.offer.text, code: '', ends: '' } }, t));
    if (P.productId) kids.push(M.make('product', { props: { productId: P.productId, showPrice: true } }, t));
    if (P.cta) kids.push(M.make('button', { props: { label: P.cta, href: '{link}' } }, t));
    (P.claims || []).forEach(function (c) { if (c) kids.push(M.make('text', { props: { html: M.sanitiseInline(esc(c)) }, style: { fontSize: 12, color: t.colors.muted }, bind: { color: 'colors.muted' } }, t)); });
    if (P.signoff) kids.push(M.make('text', { props: { html: M.sanitiseInline(esc(P.signoff)) } }, t));
    d = add(d, builtin('header').build(t, world));
    d = add(d, M.make('section', { name: 'Message', style: { padding: '32px', background: t.colors.paper }, bind: { background: 'colors.paper' }, children: kids }, t));
    d = add(d, builtin('footer').build(t, world));
    return d;
  };

  /* ======================= history ======================= */
  function histReducer(st, a) {
    if (a.type === 'commit') {
      if (a.doc === st.present) return st;
      var now = Date.now(), co = a.key && a.key === st.key && now - st.at < 1200;
      return { past: co ? st.past : st.past.concat([st.present]).slice(-100), present: a.doc, future: [], key: a.key || null, at: now };
    }
    if (a.type === 'undo') return st.past.length ? { past: st.past.slice(0, -1), present: st.past[st.past.length - 1], future: [st.present].concat(st.future), key: null, at: 0 } : st;
    if (a.type === 'redo') return st.future.length ? { past: st.past.concat([st.present]), present: st.future[0], future: st.future.slice(1), key: null, at: 0 } : st;
    if (a.type === 'meta') return Object.assign({}, st, { present: a.doc });   // id and version after a save: not a step
    return st;
  }

  /* ======================= small pieces ======================= */
  function useRole() {
    var by = MC.hooks.useUi ? MC.hooks.useUi(function (s) { return s.persona; }) : null, C = MC.catalog;
    return { edit: !C || !C.can || C.can(by, 'copy'), brand: !C || !C.can || C.can(by, 'legal') };
  }
  var PALETTE = [
    { group: 'Layout', items: [{ id: 'section', type: 'section', label: 'Section', icon: 'layers' }, { id: 'col2', type: 'columns', label: '2 columns', icon: 'split', count: 2 }, { id: 'col3', type: 'columns', label: '3 columns', icon: 'split', count: 3 }] },
    { group: 'Content', items: [{ id: 'heading', type: 'heading', label: 'Heading', icon: 'edit' }, { id: 'text', type: 'text', label: 'Text', icon: 'content' }, { id: 'image', type: 'image', label: 'Image', icon: 'image' },
      { id: 'button', type: 'button', label: 'Button', icon: 'target' }, { id: 'spacer', type: 'spacer', label: 'Spacer', icon: 'minus' }, { id: 'divider', type: 'divider', label: 'Divider', icon: 'minus' }] },
    { group: 'Commerce', items: [{ id: 'product', type: 'product', label: 'Product', icon: 'tag' }, { id: 'offer', type: 'offer', label: 'Offer', icon: 'gift' }] },
    { group: 'Forms', kinds: ['web', 'inapp', 'page'], items: [{ id: 'form', type: 'form', label: 'Form', icon: 'content', note: 'A form from Forms, drawn with its real fields. Click, or drag onto the canvas.' }] },
    { group: 'Advanced', items: [{ id: 'block', type: 'block', label: 'Library block', icon: 'copy' }, { id: 'html', type: 'html', label: 'Custom HTML', icon: 'web' }] }
  ];
  function PaletteItem(p) {
    var it = p.item;
    return h`<button type="button" className="st-pal" id=${'st-add-' + it.id} draggable=${p.disabled ? 'false' : 'true'} disabled=${p.disabled} title=${it.note || ('Add ' + it.label.toLowerCase() + '. Click, or drag onto the canvas.')}
      onDragStart=${function (e) { S.dragging = { kind: 'new', type: it.type, build: p.build }; try { e.dataTransfer.setData('text/plain', it.label); e.dataTransfer.effectAllowed = 'copy'; } catch (x) { /* ignore */ } }}
      onDragEnd=${function () { S.dragging = null; }} onClick=${p.onClick}><${Icon} name=${it.icon || 'layers'} size=${18} /><span>${it.label}</span>${it.badge ? h`<small className="st-pal-badge">${it.badge}</small>` : null}</button>`;
  }

  function FormatBar(p) {
    var ps = React.useState(null), mode = ps[0], setMode = ps[1], rs = React.useRef(null), ts = React.useState({ name: 'first_name', fb: 'there' }), tk = ts[0], setTk = ts[1], us = React.useState('https://'), url = us[0], setUrl = us[1];
    var Pz = MC.personalise, rich = p.rich;
    function keep() { var sel = window.getSelection && window.getSelection(); rs.current = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null; }
    function restore() { var ed = document.querySelector('[data-st-edit]'); if (ed) ed.focus(); var sel = window.getSelection(); if (rs.current && sel) { sel.removeAllRanges(); sel.addRange(rs.current); } }
    function cmd(c, v) { restore(); document.execCommand(c, false, v || null); }
    var tokDef = Pz && Pz.TOKENS ? Pz.TOKENS.filter(function (t) { return t.name === tk.name; })[0] : null, needFb = tokDef && tokDef.fallback !== null, fbOk = !needFb || tk.fb.trim().length > 0;
    return h`<div className="st-fmt" role="toolbar" aria-label="Text formatting" onMouseDown=${function (e) { if (e.target.tagName !== 'INPUT' && e.target.tagName !== 'SELECT') { e.preventDefault(); } }}>
      ${rich ? h`<button type="button" className="st-fmt-b" aria-label="Bold" title="Bold (Ctrl+B)" onClick=${function () { cmd('bold'); }}><b>B</b></button>
        <button type="button" className="st-fmt-b" aria-label="Italic" title="Italic (Ctrl+I)" onClick=${function () { cmd('italic'); }}><i>I</i></button>
        <button type="button" className=${cx('st-fmt-b', mode === 'link' && 'is-on')} aria-label="Link" title="Link" onClick=${function () { keep(); setMode(mode === 'link' ? null : 'link'); }}><${Icon} name="external" size=${14} /></button>` : null}
      ${Pz ? h`<button type="button" className=${cx('st-fmt-b st-fmt-w', mode === 'token' && 'is-on')} id="st-fmt-token" title="Insert a merge token" onClick=${function () { keep(); setMode(mode === 'token' ? null : 'token'); }}>Merge token</button>` : null}
      <button type="button" className="st-fmt-b st-fmt-w st-fmt-done" onClick=${p.onDone}>Done</button>
      ${mode === 'link' ? h`<form className="st-fmt-pop" onSubmit=${function (e) { e.preventDefault(); if (/^(https?:\/\/|mailto:|tel:|\{)/i.test(url) && url !== 'https://') { cmd('createLink', url); setMode(null); } }}>
        <label>Link to<input className="st-in" aria-label="Link address" value=${url} autoFocus onChange=${function (e) { setUrl(e.target.value); }} /></label><${Btn} size="sm" type="submit" kind="primary">Add link<//></form>` : null}
      ${mode === 'token' ? h`<form className="st-fmt-pop" id="st-token-form" onSubmit=${function (e) { e.preventDefault(); if (!fbOk) return; restore(); document.execCommand('insertText', false, Pz.token(tk.name, tokDef && tokDef.fallback === null ? null : tk.fb.trim())); setMode(null); }}>
        <label>Token<select className="st-in" aria-label="Merge token" value=${tk.name} onChange=${function (e) { var d = Pz.TOKENS.filter(function (t) { return t.name === e.target.value; })[0]; setTk({ name: e.target.value, fb: d && d.fallback ? d.fallback : '' }); }}>${Pz.TOKENS.map(function (t) { return h`<option key=${t.name} value=${t.name}>${t.label}</option>`; })}</select></label>
        ${needFb ? h`<label>If there is no value, show<input className=${cx('st-in', !fbOk && 'is-bad')} id="st-token-fb" aria-label="Fallback text" aria-required="true" value=${tk.fb} placeholder="e.g. there" autoFocus onChange=${function (e) { setTk({ name: tk.name, fb: e.target.value }); }} /></label>` : h`<span className="st-f-note">This token never has a blank value.</span>`}
        ${!fbOk ? h`<span className="st-warn" role="alert">A fallback is required, so nobody sees “Hi ,”.</span>` : null}
        <${Btn} size="sm" type="submit" kind="primary" disabled=${!fbOk} id="st-token-add">Insert<//></form>` : null}
    </div>`;
  }

  /* ======================= the studio ======================= */
  function Studio(p) {
    var world = MC.hooks.useSelect(function (x) { return x; }), role = useRole(), M = Mo();
    var init = React.useMemo(function () {
      var d = null;
      if (p.designId) { var rec = world.content && world.content.designs && world.content.designs.byId[p.designId]; if (rec) d = M.fromJSON(clone(rec)); }
      if (!d && p.design) d = M.fromJSON(clone(p.design));   /* P8-B: a design made elsewhere (a template, a described brief) */
      if (!d && p.messageId && !p.pageId) d = S.fromMessage(world, p.messageId, p.channel, M.brandTokens(world), p.name ? { name: p.name } : null);   // Phase 6 M5: the message's own blocks
      if (!d) d = S.starter(p.kind || 'email', M.brandTokens(world), world, { name: p.name || '' });
      return d;
    }, []);
    var hs = React.useReducer(histReducer, { past: [], present: init, future: [], key: null, at: 0 }), hist = hs[0], hd = hs[1], doc = hist.present;
    var ds = React.useState(window.innerWidth < 900 ? 'phone' : 'desktop'), device = ds[0], setDevice = ds[1];
    var zs = React.useState('fit'), zoom = zs[0], setZoom = zs[1];
    var ss = React.useState(null), selectedId = ss[0], setSelected = ss[1];
    var es = React.useState(null), editingId = es[0], setEditing = es[1];
    var ls = React.useState('add'), left = ls[0], setLeft = ls[1];
    var ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var diffs = React.useState({}), diffOn = diffs[0], setDiffOn = diffs[1];
    var sv = React.useState(init.id || init.site ? Mo().toJSON(init) : ''), savedJson = sv[0], setSavedJson = sv[1];
    var cl = React.useState(false), confirmClose = cl[0], setConfirmClose = cl[1];
    var md = React.useState(null), modal = md[0], setModal = md[1];
    var pv = React.useState(false), previewing = pv[0], setPreviewing = pv[1];
    var cm = React.useState(false), codeMode = cm[0], setCodeMode = cm[1];
    var sm0 = React.useState(init.kind === 'page' && !p.full), simple = sm0[0], setSimple = sm0[1];   /* P8-B: pages open in Simple (sections only, brand-locked); the full canvas is one click away */
    var is = React.useState(false), issuesOpen = is[0], setIssuesOpen = is[1];
    var ns = React.useState(window.innerWidth < 900), narrow = ns[0], setNarrow = ns[1];
    var ts = React.useState('canvas'), mtab = ts[0], setMtab = ts[1];
    var rt = React.useState('design'), rtab = rt[0], setRtab = rt[1];   /* lane D: web and in-app get a "When it shows" tab beside the inspector */
    var ons = S.onsite && S.onsite.has(init.kind) ? S.onsite : null;
    var ag = React.useState({ prompt: '', busy: false, result: null, accepted: {} }), agent = ag[0], setAgent = ag[1];
    var root = React.useRef(null), reviews = React.useRef([]);
    var dirty = M.toJSON(doc) !== savedJson; S.dirty = dirty;   /* P9-C: unsaved state is visible in the header and guards the tab */
    var node = selectedId ? M.find(doc, selectedId) : null;
    var issues = React.useMemo(function () { return M.validate(doc); }, [doc]);

    React.useEffect(function () { function r() { setNarrow(window.innerWidth < 900); } window.addEventListener('resize', r); return function () { window.removeEventListener('resize', r); }; }, []);
    React.useEffect(function () { if (selectedId && !M.find(doc, selectedId)) { setSelected(null); setEditing(null); } }, [doc]);
    React.useEffect(function () { if (root.current) root.current.focus(); }, []);

    function commit(fn, key) { var next = fn(doc); hd({ type: 'commit', doc: next, key: key || null }); return next; }
    function isLocked(id) {
      if (!role.edit) return true;
      var path = M.path(doc, id);
      for (var i = 0; i < path.length; i++) { if (path[i].locked) return true; if (path[i].lock === 'brand' && !role.brand) return true; }
      return false;
    }
    function toast(text, tone) { setMsg({ text: text, tone: tone || 'info' }); }
    function patchNode(id, patch, dev, key) { if (isLocked(id) && !(patch.hidden !== undefined && !patch.props && !patch.style)) return; commit(function (d) { return M.update(d, id, patch, dev || null); }, key); }
    function layerPatch(id, patch) { commit(function (d) { return M.update(d, id, patch, null); }); }
    function docPatch(patch, key) { if (role.edit) commit(function (d) { return M.update(d, null, patch); }, key); }

    /* ---- inserting, moving ---- */
    function defaultTarget(type) {
      var cur = selectedId ? M.find(doc, selectedId) : null, parentId = 'root', index = (doc.root.children || []).length;
      if (cur) {
        if (M.isContainer(cur.type) && cur.type !== 'columns' && M.canContain(cur.type, type)) { parentId = cur.id; index = (cur.children || []).length; }
        else { var at = M.parentOf(doc, cur.id); if (at) { parentId = at.parent.id; index = at.index + 1; } }
        var guard = 0;
        while (guard++ < 8) { var pn = M.find(doc, parentId); if (pn && M.canContain(pn.type, type)) break; var up = M.parentOf(doc, parentId); if (!up) { parentId = 'root'; index = (doc.root.children || []).length; break; } parentId = up.parent.id; index = up.index + 1; }
      }
      return { parentId: parentId, index: index };
    }
    function buildNew(it) {
      return function () { return it.count ? M.makeColumns(it.count, doc.tokens) : M.make(it.type, {}, doc.tokens); };
    }
    function insertNode(node0, parentId, index) {
      if (isLocked(parentId)) { toast('That part is locked.', 'warn'); return; }
      var id = M.nextId(doc), next = commit(function (d) { return M.insert(d, parentId, index, node0); });
      if (next === doc || !M.find(next, id)) { toast('That block can’t go there.', 'warn'); return; }
      setSelected(id); setEditing(null);
    }
    function addNew(it, build) { var node0 = build(), t = defaultTarget(node0.type); insertNode(node0, t.parentId, t.index); }
    function onDrop(d, parentId, index) {
      if (d.kind === 'move') { if (isLocked(d.id)) return; commit(function (x) { return M.move(x, d.id, parentId, index); }); setSelected(d.id); }
      else if (d.kind === 'new') insertNode(d.build(), parentId, index);
    }
    function moveBy(id, delta) {
      if (isLocked(id)) return;
      var at = M.parentOf(doc, id); if (!at) return;
      var to = at.index + delta; if (to < 0 || to >= at.parent.children.length) return;
      commit(function (d) { return M.move(d, id, at.parent.id, delta > 0 ? at.index + 2 : at.index - 1); });
    }
    function del(id) {
      if (id === 'root' || isLocked(id)) return;
      var at = M.parentOf(doc, id), sib = at && (at.parent.children[at.index + 1] || at.parent.children[at.index - 1] || at.parent);
      commit(function (d) { return M.remove(d, id); }); setSelected(sib && sib.id !== 'root' ? sib.id : null); setEditing(null);
    }
    function dup(id) { if (id === 'root' || isLocked(id)) return; var nid = M.nextId(doc); commit(function (d) { return M.duplicate(d, id); }); setSelected(nid); }

    /* ---- saved sections ---- */
    function moduleInfo() {
      if (!node) return null;
      var inst = M.closest(doc, node.id, function (n) { return !!n.module; }); if (!inst) return null;
      var mod = world.content && world.content.modules && world.content.modules.byId[inst.module]; if (!mod) return null;
      var uses = 0, ds2 = (world.content.designs || { order: [], byId: {} });
      ds2.order.forEach(function (id) { var seen = false; M.walk(ds2.byId[id], function (n) { if (n.module === mod.id) seen = true; }); if (seen) uses++; });
      var inSaved = doc.id && ds2.byId[doc.id] && JSON.stringify(ds2.byId[doc.id].root).indexOf('"module":"' + mod.id + '"') >= 0; if (!inSaved) uses++;
      function strip(n) { var o = { type: n.type, props: n.props, style: n.style, overrides: n.overrides || {}, hidden: !!n.hidden }; if (n.children) o.children = n.children.map(strip); return o; }
      var dirty2 = JSON.stringify(strip(inst)) !== JSON.stringify(strip(mod.node));
      return { module: mod, uses: uses, dirty: dirty2, instanceId: inst.id };
    }
    function stripModule(n) { var c = clone(n); delete c.module; delete c.moduleVer; delete c.lock; return c; }
    function onAction(name, id) {
      if (name === 'parent') { var at = M.parentOf(doc, id); setSelected(at && at.parent.id !== 'root' ? at.parent.id : null); }
      else if (name === 'up') moveBy(id, -1); else if (name === 'down') moveBy(id, 1);
      else if (name === 'duplicate') dup(id); else if (name === 'delete') del(id);
      else if (name === 'moduleSave') setModal({ kind: 'module', id: id, name: M.label(M.find(doc, id)).replace(/^Section: ?/, '') === 'Section' ? '' : (M.find(doc, id).name || ''), brand: false });
      else if (name === 'moduleUpdate') {
        var mi = moduleInfo(); if (!mi) return;
        var inst = M.find(doc, id), r = dispatch('studio/moduleUpdate', { id: mi.module.id, node: stripModule(inst) });
        if (!r.ok) { toast(r.error, 'crit'); return; }
        var fresh = MC.store.getState().content.modules.byId[mi.module.id];
        commit(function (d) { var out = d; M.walk(d, function (n) { if (n.module === fresh.id) { var c = clone(fresh.node); c.module = fresh.id; c.moduleVer = fresh.ver; if (fresh.brandLocked) c.lock = 'brand'; out = M.replace(out, n.id, c); } }); return out; });
        toast('Updated “' + fresh.name + '” in ' + mi.uses + (mi.uses === 1 ? ' design.' : ' designs.'), 'good');
      } else if (name === 'moduleDetach') {
        commit(function (d) { var n = M.find(d, id), c = clone(n); delete c.module; delete c.moduleVer; return M.replace(d, id, c); }); toast('This copy is now on its own.', 'info');
      }
    }
    function saveModule() {
      var m = modal, nd = M.find(doc, m.id); if (!nd) return;
      var r = dispatch('studio/moduleSave', { module: { name: m.name, node: stripModule(nd), brandLocked: m.brand } });
      if (!r.ok) { setModal(Object.assign({}, m, { error: r.error })); return; }
      var rec = MC.store.getState().content.modules.byId[r.created[0]];
      commit(function (d) { var c = clone(M.find(d, m.id)); c.module = rec.id; c.moduleVer = rec.ver; if (rec.brandLocked) c.lock = 'brand'; return M.replace(d, m.id, c); });
      setModal(null); toast('Saved “' + rec.name + '”. Find it under Saved sections.', 'good');
    }
    function addModule(rec) {
      var c = clone(rec.node); c.module = rec.id; c.moduleVer = rec.ver; if (rec.brandLocked) c.lock = 'brand';
      return c;
    }

    /* ---- the Designer's proposals (P9-C G-2): cards on open, you decide; each applied one is one undo step ---- */
    var pk = React.useState({}), skipped = pk[0], setSkipped = pk[1];
    var proposals = React.useMemo(function () { try { return S.proposals ? S.proposals(doc, world).filter(function (x) { return !skipped[x.id]; }) : []; } catch (e) { return []; } }, [doc, skipped]);
    function skipProposal(id) { var o = Object.assign({}, skipped); o[id] = 1; setSkipped(o); }
    function applyProposal(pr) {
      if (pr.id === 'adapt') { var n = S.proposals.adapt(doc); skipProposal('adapt'); toast(n ? 'Made ' + n + ' drafts (SMS and push). They are in the Library, nothing is sent.' : 'Could not make drafts from these words.', n ? 'good' : 'warn'); return; }
      commit(function (d) { return pr.apply(d); }, 'prop'); skipProposal(pr.id); toast(pr.title + ' is done. Undo with Ctrl+Z.', 'good');
    }

    /* ---- saving ---- */
    function flushReviews(id) { reviews.current.splice(0).forEach(function (r) { dispatch('studio/review', Object.assign({ id: id }, r)); }); }
    function save() {
      if (!role.edit) { toast('Your role can’t edit designs.', 'warn'); return; }
      var r = dispatch('studio/save', { design: doc });
      if (!r.ok) { toast(r.error, 'crit'); return; }
      var id = doc.id || r.created[0], rec = MC.store.getState().content.designs.byId[id];
      if (!doc.id && (p.messageId || p.pageId)) dispatch('studio/attach', { id: id, to: p.pageId ? { kind: 'page', id: p.pageId } : { kind: 'message', id: p.messageId, channel: p.channel || null } });
      var saved = Object.assign({}, doc, { id: id, version: rec.version });
      hd({ type: 'meta', doc: saved }); setSavedJson(M.toJSON(saved)); flushReviews(id);
      if (S.linkOpen) S.linkOpen(id);   /* P9-C: #studio/<id> */
      if (doc.site && S.sitepage) {   /* P9-C: a site page's words go back to the page, a logged site/pageUpdate */
        var sy = S.sitepage.sync(saved);
        if (!sy.ok) { toast('Saved the design, but the page was not updated: ' + sy.error, 'crit'); return saved; }
        S._toast(sy.changed ? 'Saved. The page now reads your changes.' + (sy.dropped ? ' ' + sy.dropped + (sy.dropped === 1 ? ' section' : ' sections') + ' with no words stay only in this design.' : '') : 'Saved.', 'good'); setMsg(null); return saved;
      }
      S._toast('Saved.', 'good'); setMsg(null); if (cp) { try { cp.onSave(); } catch (e) { /* the review is a courtesy */ } } return saved;
    }
    function close(force) {
      if (!force && dirty) { setConfirmClose(true); return; }
      S.close(); if (p.onClose) p.onClose();
    }
    React.useEffect(function () { S._requestClose = function (why) { if (why === 'escape' && confirmClose) setConfirmClose(false); else close(false); }; return function () { S._requestClose = null; }; });

    /* ---- agent ---- */
    function ask(prompt) {
      var q = str(prompt || agent.prompt).trim(); if (!q || agent.busy) return;
      setAgent(Object.assign({}, agent, { prompt: q, busy: true, result: null }));
      S.agent.propose(doc, q).then(function (r) {
        var acc = {}; r.steps.forEach(function (s) { acc[s.id] = true; });
        setAgent({ prompt: q, busy: false, result: r, accepted: acc });
      });
    }
    function finishAgent(apply) {
      var r = agent.result; if (!r) return;
      var acc = r.steps.filter(function (s) { return apply && agent.accepted[s.id]; }), rej = r.steps.filter(function (s) { return !(apply && agent.accepted[s.id]); });
      if (acc.length) { commit(function (d) { return S.agent.apply(d, r.steps, acc.map(function (s) { return s.id; })); }); toast('Applied ' + acc.length + (acc.length === 1 ? ' change.' : ' changes.') + ' Undo with Ctrl+Z.', 'good'); }
      var rev = { prompt: agent.prompt, accepted: acc.map(function (s) { return s.text; }), rejected: rej.map(function (s) { return s.text; }), source: r.source };
      if (doc.id && MC.store.getState().content.designs.byId[doc.id]) dispatch('studio/review', Object.assign({ id: doc.id }, rev)); else reviews.current.push(rev);
      setAgent({ prompt: '', busy: false, result: null, accepted: {} });
    }

    /* ---- keyboard ---- */
    function onKeyDown(e) {
      var t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable), mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (mod && k === 's') { e.preventDefault(); save(); return; }
      if (typing) { if (e.key === 'Escape' && !editingId) { t.blur(); root.current.focus(); } return; }
      if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); hd({ type: 'undo' }); }
      else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); hd({ type: 'redo' }); }
      else if (e.altKey && e.key === 'ArrowUp' && selectedId) { e.preventDefault(); moveBy(selectedId, -1); }
      else if (e.altKey && e.key === 'ArrowDown' && selectedId) { e.preventDefault(); moveBy(selectedId, 1); }
      else if (mod && k === 'd' && selectedId) { e.preventDefault(); dup(selectedId); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId && selectedId !== 'root') { e.preventDefault(); del(selectedId); }
      else if (e.key === 'Enter' && node && ['heading', 'text', 'button', 'offer'].indexOf(node.type) >= 0 && !isLocked(node.id) && !narrow) { e.preventDefault(); setEditing(node.id); }
      else if (e.key === 'Escape') {   /* QA G F14: Escape closes the builder, asking first when there are unsaved changes (like the back arrow) */
        if (e.defaultPrevented || (t && t.closest && t.closest('.k-drawer, .st-modal'))) return;
        if (editingId) setEditing(null); else if (modal) setModal(null); else if (confirmClose) setConfirmClose(false); else if (previewing || codeMode) return; else { e.preventDefault(); close(false); }
      }
    }

    /* ---- text commit ---- */
    function commitText(id, kind, value) {
      setEditing(null);
      var n = M.find(doc, id); if (!n || isLocked(id)) return;
      var key = kind === 'html' ? 'html' : (kind === 'label' ? 'label' : 'text');
      if (n.props[key] === value) return;
      commit(function (d) { var o = {}; o[key] = value; return M.update(d, id, { props: o }, device === 'desktop' || !diffOn[id + device] && !M.hasOverride(n, device) ? null : device); });
      if (root.current) root.current.focus();
    }
    function pickImage(id, rec) {
      var o = { imageId: rec.id }; var n = M.find(doc, id);
      if (!str(n.props.alt).trim() && rec.alt) o.alt = rec.alt;
      patchNode(id, { props: o }, null);
    }

    var modInfo = moduleInfo();
    var editingNode = editingId ? M.find(doc, editingId) : null;
    var canvas = h`<${S.Canvas} doc=${doc} device=${device} zoom=${zoom} selectedId=${selectedId} editingId=${narrow ? null : editingId} isLocked=${isLocked} readonly=${narrow}
      onSelect=${function (id) { setSelected(id); if (id && ons) setRtab('design'); if (editingId && id !== editingId) setEditing(null); }} onStartEdit=${function (id) { if (!narrow) setEditing(id); }}
      onCommitText=${commitText} onStopEdit=${function () { setEditing(null); }} onDrop=${narrow || !role.edit ? function () {} : onDrop} onAction=${onAction} />`;
    var inspector = h`<${S.Inspector} doc=${doc} device=${device} node=${node} locked=${node ? isLocked(node.id) : false} canBrand=${role.brand} world=${world} moduleInfo=${modInfo}
      diffOn=${node ? !!diffOn[node.id + device] : false} onSetDiff=${function (v) { var o = Object.assign({}, diffOn); o[node.id + device] = v; setDiffOn(o); }}
      onPatch=${patchNode} onDocPatch=${docPatch} onClearOverrides=${function (id, dev) { commit(function (d) { return M.clearOverrides(d, id, dev); }); }} onAction=${onAction} onPickImage=${pickImage} />`;
    S._editForm = function (formId) {   /* lane D: the form block's "Edit form": save, close the studio, open the form builder, and come back */
      if (!formId || !S.openForm) return;
      var saved = dirty ? save() : doc; if (!saved) return;
      var id = saved.id; S.close(); if (p.onClose) p.onClose();
      S.openForm({ formId: formId, onClose: function () { if (id) S.open({ designId: id }); } });
    };
    if (ons) { canvas = h`<${ons.Stage} doc=${doc}>${canvas}<//>`; inspector = h`<${ons.Side} doc=${doc} world=${world} tab=${rtab} onTab=${setRtab} readonly=${!role.edit} onDocPatch=${docPatch}>${inspector}<//>`; }
    var modules = world.content && world.content.modules ? world.content.modules.order.map(function (id) { return world.content.modules.byId[id]; }) : [];
    function usesOf(m) { var n = 0, dsl = world.content.designs || { order: [], byId: {} }; dsl.order.forEach(function (id) { var seen = false; M.walk(dsl.byId[id], function (x) { if (x.module === m.id) seen = true; }); if (seen) n++; }); return n; }
    var palette = h`<div className="st-pal-wrap">
      ${simple ? h`<p className="st-f-note" id="st-simple-note">Simple mode: add and arrange whole sections. Text, pictures and buttons inside them stay editable.</p>` : null}
      ${(simple ? [] : PALETTE.filter(function (g) { return !g.kinds || g.kinds.indexOf(doc.kind) >= 0; })).map(function (g) { return h`<section key=${g.group} aria-label=${g.group}><h3 className="st-sec-h">${g.group}</h3><div className="st-pal-grid">${g.items.map(function (it) { var b = buildNew(it); return h`<${PaletteItem} key=${it.id} item=${it} disabled=${!role.edit || narrow} build=${b} onClick=${function () { addNew(it, b); }} />`; })}</div></section>`; })}
      <section aria-label="Sections"><h3 className="st-sec-h">Sections</h3><div className="st-pal-list">
        ${BUILTIN.map(function (b) { var it = { id: 'b-' + b.id, type: 'section', label: b.label, icon: 'layers', note: b.note }; var build = function () { return b.build(doc.tokens, world); };
          return h`<${PaletteItem} key=${b.id} item=${it} disabled=${!role.edit || narrow} build=${build} onClick=${function () { addNew(it, build); }} />`; })}
      </div></section>
      <section aria-label="Saved sections"><h3 className="st-sec-h">Saved sections</h3>
        ${modules.length ? h`<div className="st-pal-list">${modules.map(function (m) { var u = usesOf(m), build = function () { return addModule(m); }; var it = { id: 'm-' + m.id, type: 'section', label: m.name, icon: m.brandLocked ? 'lock' : 'layers', badge: u + (u === 1 ? ' use' : ' uses'), note: 'Used in ' + u + (u === 1 ? ' design' : ' designs') + (m.brandLocked ? '. Locked by the brand.' : '.') };
          return h`<${PaletteItem} key=${m.id} item=${it} disabled=${!role.edit || narrow} build=${build} onClick=${function () { addNew(it, build); }} />`; })}</div>` : h`<p className="st-f-note">Select a section and choose “Save as a reusable section” to reuse it in other designs.</p>`}
      </section></div>`;
    var layers = h`<${S.Layers} doc=${doc} selectedId=${selectedId} isLocked=${isLocked} canBrand=${role.brand} onSelect=${function (id) { setSelected(id); }} onPatch=${layerPatch}
      onMove=${function (id, pid, idx) { if (!isLocked(id)) { commit(function (d) { return M.move(d, id, pid, idx); }); setSelected(id); } }} />`;
    var devBtn = function (d) {
      var c = M.overrideCount(doc, d), icon = d === 'desktop' ? 'desktop' : (d === 'tablet' ? 'tablet' : 'push');
      return h`<button key=${d} type="button" role="radio" aria-checked=${device === d ? 'true' : 'false'} id=${'st-dev-' + d} className=${cx('st-dev', device === d && 'is-on')} onClick=${function () { setDevice(d); }}
        title=${M.DEVICE_LABEL[d] + (c ? ', ' + c + (c === 1 ? ' block differs' : ' blocks differ') : '')}><${Icon} name=${icon} /><span className="st-dev-l">${M.DEVICE_LABEL[d]}</span>${c ? h`<small className="st-dev-n num" aria-label=${c + ' differ'}>${c}</small>` : null}</button>`;
    };
    var warn = issues.filter(function (i) { return i.level === 'warn' || i.level === 'error'; });
    var lintRes = null; try { if (S.lint && S.lint.Panel) lintRes = S.lint.lint(doc, { world: world }); } catch (e) { lintRes = null; }
    /* ---- the agent beside you (js/ui/companion.js): the words of this design as a flat view; what it suggests is drawn next to the block, and Keep goes through commit ---- */
    var CPN = MC.ui && MC.ui.companion, cpOn = !!(CPN && CPN.useBuilder && S.agentView && MC.threads && MC.threads.builderCfg && MC.threads.builderCfg(doc.kind));   /* QA lane G: site pages and landing pages too */
    function lintIssues() {
      return (lintRes ? lintRes.issues : []).map(function (i) {
        var after = null; if (i.fix) { try { after = S.agentView.toFields(S.lint.applyFix(doc, i, { world: world })); } catch (e) { after = null; } }
        return { id: i.id, severity: i.severity, rule: i.rule, title: i.title, detail: i.detail, part: i.nodeId || 'root', fixLabel: i.fix ? i.fix.label : '', after: after };
      });
    }
    var vf = cpOn ? S.agentView.toFields(doc) : null;
    var cp = cpOn ? CPN.useBuilder({ world: world, kind: doc.kind, doc: doc, spec: { companion: { name: doc.kind === 'email' ? 'email' : (doc.kind === 'web' ? 'pop-up' : (doc.kind === 'page' ? 'page' : 'in-app message')), role: 'copy' } }, selId: selectedId || 'root', selLabel: selectedId && vf.nodes[selectedId] ? vf.nodes[selectedId].label : (doc.kind === 'email' ? 'Email' : (doc.kind === 'page' ? 'Page' : 'Message')), fields: vf,
      commit: function (fn) { commit(function (d) { var a = S.agentView.toFields(d), b = fn(a); return S.agentView.apply(d, a, b); }); }, select: function (part) { setSelected(part && part !== 'root' ? part : null); }, announce: function (m) { toast(m, 'info'); }, lintIssues: lintIssues,
      proposals: role.edit ? proposals.map(function (pr) { return { id: pr.id, title: pr.title, why: pr.why, label: pr.id === 'adapt' ? 'Make the drafts' : 'Apply', apply: function () { applyProposal(pr); }, skip: function () { skipProposal(pr.id); } }; }) : [] }) : null;
    /* ---- QA lane G: the one agent does what the buttons do, when asked in words (undo, redo, add a link, add their first name, lay the blocks out) ---- */
    function insertCanvas(kind) {
      var noun = doc.kind === 'email' ? 'email' : (doc.kind === 'page' ? 'page' : 'message');
      if (!role.edit) return { ok: false, text: 'Your role can look at designs but not change them.' };
      var target = selectedId ? M.find(doc, selectedId) : null, free = function (n) { return n && !n.hidden && !isLocked(n.id); };
      if (!(target && (target.type === 'text' || target.type === 'heading') && free(target))) { target = null; M.walk(doc, function (n) { if (!target && n.type === 'text' && free(n)) target = n; }); }
      if (!target) M.walk(doc, function (n) { if (!target && n.type === 'heading' && free(n)) target = n; });
      if (!target) return { ok: false, text: 'There is no text in this ' + noun + ' to put it in. Add a Text block from the list on the left first.' };
      var h0 = str(target.props && target.props.html), lab = M.label(target);
      if (kind === 'link') {
        if (/href="\{link\}"/.test(h0)) return { ok: false, text: 'There is already a link in ' + lab.toLowerCase() + '. Select it to change where it goes.' };
        commit(function (d) { return M.update(d, target.id, { props: { html: M.sanitiseInline(h0 + ' <a href="{link}">See the details</a>') } }); });
        return { ok: true, text: 'Added a link, “See the details”, at the end of ' + lab.toLowerCase() + '. It goes to your tracked link. Undo takes it out.' };
      }
      if (/\{first_name/.test(JSON.stringify(vf ? vf.nodes : {}))) return { ok: false, text: 'Their first name is already in this ' + noun + '. Select it to change the word used when we do not know it.' };
      var plain0 = M.plain(h0), greet = 'Hi {first_name|there}, ';
      commit(function (d) { return M.update(d, target.id, { props: { html: M.sanitiseInline(greet + (plain0 ? h0.replace(/^(\s*)([A-Z])(?=[a-z])/, function (m, a, c) { return a + c.toLowerCase(); }) : '')) } }); });
      return { ok: true, text: 'Added their first name as a greeting at the start of ' + lab.toLowerCase() + ', with “there” for when we do not know it. Undo takes it out.' };
    }
    if (cp) S.bindOps(cp, { canUndo: hist.past.length > 0, canRedo: hist.future.length > 0, insert: insertCanvas, layout: role.edit ? function (q) { ask(q); } : null,
      undo: function () { hd({ type: 'undo' }); return { ok: true, text: 'Undid your last change to this design. Say redo, or press Ctrl+Y, to bring it back.' }; },
      redo: function () { hd({ type: 'redo' }); return { ok: true, text: 'Brought the change back.' }; } });
    var zoomLabel = zoom === 'fit' ? 'Fit' : Math.round(zoom * 100) + '%';
    function stepZoom(dir) { var cur = zoom === 'fit' ? (document.querySelector('.st-frame') && parseFloat(document.querySelector('.st-frame').style.zoom)) || 1 : zoom, nz = Math.max(0.25, Math.min(2, Math.round((cur + dir * 0.25) * 100) / 100)); setZoom(nz); }
    var R = S.render, Code = S.CodeEditor;
    var GC = S.builders && S.builders.GhostCtx;
    return h`<${GC ? GC.Provider : React.Fragment} ...${GC ? { value: cp ? cp.ghost : null } : {}}><div className="st-root" ref=${root} tabIndex="-1" role="dialog" aria-modal="true" aria-label="Design studio" onKeyDown=${onKeyDown}>
      ${codeMode && Code ? h`<${Code} doc=${doc} device=${device} world=${world} onChange=${function (d) { commit(function () { return d; }); }} onClose=${function () { setCodeMode(false); if (root.current) root.current.focus(); }} />` : null}
      <header className="st-top">
        <button type="button" className=${cx('st-close', dirty && 'is-dirty')} id="st-close" aria-label=${dirty ? 'Close the studio. You have unsaved changes' : 'Close the studio'} onClick=${function () { close(false); }}><${Icon} name="arrow-left" /></button>
        <input className="st-name" id="st-name" aria-label="Design name" value=${doc.name} placeholder=${'Untitled ' + M.KIND_LABEL[doc.kind].toLowerCase()} maxLength="80" onChange=${function (e) { docPatch({ name: e.target.value }, 'name'); }} />
        <span className="st-kind">${doc.site ? 'Site page' : M.KIND_LABEL[doc.kind]}</span>${dirty ? h`<span className="st-unsaved" id="st-unsaved" role="status">Unsaved changes</span>` : null}
        <div className="st-devices" role="radiogroup" aria-label="Device">${M.DEVICES.map(devBtn)}</div>
        <div className="st-tools">
          <button type="button" className="st-tool" id="st-undo" aria-label="Undo" title="Undo (Ctrl+Z)" disabled=${!hist.past.length} onClick=${function () { hd({ type: 'undo' }); }}><${Icon} name="undo" /></button>
          <button type="button" className="st-tool" id="st-redo" aria-label="Redo" title="Redo (Ctrl+Y)" disabled=${!hist.future.length} onClick=${function () { hd({ type: 'redo' }); }}><${Icon} name="redo" /></button>
          ${narrow ? null : h`<span className="st-zoom" role="group" aria-label="Zoom"><button type="button" className="st-tool" aria-label="Zoom out" onClick=${function () { stepZoom(-1); }}><${Icon} name="minus" /></button>
            <button type="button" className="st-zoom-v num" title="Fit to the window" onClick=${function () { setZoom('fit'); }}>${zoomLabel}</button><button type="button" className="st-tool" aria-label="Zoom in" onClick=${function () { stepZoom(1); }}><${Icon} name="plus" /></button></span>`}
        </div>
        <div className="st-actions">
          ${lintRes || warn.length ? h`<button type="button" className=${cx('st-chip', (lintRes ? lintRes.counts.error : warn.some(function (i) { return i.level === 'error'; })) && 'is-bad')} id="st-issues" aria-expanded=${issuesOpen ? 'true' : 'false'} onClick=${function () { setIssuesOpen(!issuesOpen); }}>${lintRes ? (lintRes.issues.length ? lintRes.issues.length + ' to check' : 'Checks') : warn.length + ' to check'}</button>` : null}
          <${Btn} size="sm" id="st-preview" onClick=${function () { setPreviewing(true); }}>Preview<//>
          ${doc.kind === 'page' ? h`<${Btn} size="sm" id="st-simple" aria-pressed=${simple ? 'true' : 'false'} title=${simple ? 'Show every block, layer and the code editor' : 'Go back to sections only'} onClick=${function () { setSimple(!simple); if (!simple) setLeft('add'); }}>${simple ? 'Full canvas' : 'Simple mode'}<//>` : null}
          ${narrow || simple ? null : h`<${Btn} size="sm" id="st-code" disabled=${!Code} title=${Code ? 'Edit the HTML and CSS' : 'Code editing is not available yet'} onClick=${function () { if (Code) setCodeMode(true); }}>Code<//>`}
          <${Btn} size="sm" kind="primary" id="st-save" disabled=${!role.edit} onClick=${save}>${dirty ? 'Save' : 'Saved'}<//>
        </div>
      </header>
      ${confirmClose ? h`<div className="st-bar st-bar--warn" role="alertdialog" aria-label="Unsaved changes"><span>You have changes that are not saved.</span>
        <${Btn} size="sm" kind="primary" onClick=${function () { if (save()) close(true); }}>Save and close<//><${Btn} size="sm" onClick=${function () { close(true); }}>Discard<//><${Btn} size="sm" kind="ghost" onClick=${function () { setConfirmClose(false); }}>Keep editing<//></div>` : null}
      ${msg ? h`<div className=${cx('st-bar', 'st-bar--' + msg.tone)} role=${msg.tone === 'crit' ? 'alert' : 'status'}><span>${msg.text}</span><button type="button" className="st-bar-x" aria-label="Dismiss" onClick=${function () { setMsg(null); }}>×</button></div>` : null}
      ${!role.edit ? h`<div className="st-bar st-bar--warn" role="status"><span>Your role can look at designs but not change them.</span></div>` : null}
      ${issuesOpen && S.lint && S.lint.Panel ? h`<div className="st-issues st-issues--panel"><${S.lint.Panel} doc=${doc} world=${world} onApply=${function (nd, label) { if (role.edit) { commit(function () { return nd; }, 'lint'); toast(label + '. Undo brings it back.', 'info'); } }} onSelect=${function (id) { setSelected(id); }} /></div>` : null}
      ${issuesOpen && !(S.lint && S.lint.Panel) && warn.length ? h`<ul className="st-issues" aria-label="Things to check">${warn.map(function (i, k) { return h`<li key=${k}><button type="button" className="st-issue" onClick=${function () { if (i.nodeId) { setSelected(i.nodeId); setIssuesOpen(false); } }}><span className=${cx('st-issue-l', 'is-' + i.level)}>${i.level === 'error' ? 'Fix' : 'Check'}</span>${i.text}</button></li>`; })}</ul>` : null}
      ${role.edit ? h`<form className="st-ask" id="st-ask-form" onSubmit=${function (e) { e.preventDefault(); if (cp) { var q0 = agent.prompt.trim(); if (!q0) return; setAgent(Object.assign({}, agent, { prompt: '' })); cp.ask(q0); } else ask(); }}>
        ${cp && cp.open ? null : h`<label className="st-ask-l" htmlFor="st-ask">Ask the agent</label>
        <input id="st-ask" className="st-in st-ask-in" value=${agent.prompt} placeholder="Make it warmer, move the offer above the products…" disabled=${agent.busy} onChange=${function (e) { setAgent(Object.assign({}, agent, { prompt: e.target.value })); }} />
        <${Btn} size="sm" kind="primary" type="submit" id="st-ask-go" busy=${agent.busy} disabled=${!agent.prompt.trim()}>${agent.busy ? 'Thinking' : 'Ask'}<//>`}${cp ? cp.status : null}</form>` : null}
      ${role.edit && proposals.length && !(cp && cp.open) ? h`<section className="st-props" id="st-props" aria-label="The Designer proposes"><span className="st-props-l"><strong>Designer</strong> proposes</span>
        <ul className="st-props-list">${proposals.map(function (pr) { return h`<li key=${pr.id} className="st-prop"><div><strong>${pr.title}</strong><p className="st-f-note">${pr.why}</p></div>
          <span className="st-prop-acts"><${Btn} size="sm" kind="primary" id=${'st-prop-' + pr.id} onClick=${function () { applyProposal(pr); }}>${pr.id === 'adapt' ? 'Make the drafts' : 'Apply'}<//><${Btn} size="sm" kind="ghost" aria-label=${'Not now: ' + pr.title} onClick=${function () { skipProposal(pr.id); }}>Not now<//></span></li>`; })}</ul></section>` : null}
      ${agent.result ? h`<section className="st-agent" id="st-agent-result" aria-label="Proposed edits">
        <header><h3>${agent.result.steps.length ? 'The agent suggests ' + agent.result.steps.length + (agent.result.steps.length === 1 ? ' change' : ' changes') : 'No changes'}</h3><span className="st-f-note">${agent.result.note}</span></header>
        ${agent.result.steps.length ? h`<ul className="st-steps">${agent.result.steps.map(function (s) {
          return h`<li key=${s.id} className=${cx('st-step', agent.accepted[s.id] && 'is-on')}><label className="st-step-h"><input type="checkbox" checked=${!!agent.accepted[s.id]} onChange=${function (e) { var a = Object.assign({}, agent.accepted); a[s.id] = e.target.checked; setAgent(Object.assign({}, agent, { accepted: a })); }} /><span>${s.text}</span></label>
            <ul className="st-step-d">${s.changes.slice(0, 6).map(function (c, k) { return h`<li key=${k}>${c.text}</li>`; })}${s.changes.length > 6 ? h`<li>…and ${s.changes.length - 6} more</li>` : null}</ul></li>`; })}</ul>` : null}
        <footer>${agent.result.steps.length ? h`<${Btn} size="sm" kind="primary" id="st-agent-apply" disabled=${!agent.result.steps.some(function (s) { return agent.accepted[s.id]; })} onClick=${function () { finishAgent(true); }}>Apply ${agent.result.steps.filter(function (s) { return agent.accepted[s.id]; }).length} of ${agent.result.steps.length}<//>` : null}
          <${Btn} size="sm" id="st-agent-discard" onClick=${function () { finishAgent(false); }}>${agent.result.steps.length ? 'Discard all' : 'Close'}<//></footer></section>` : null}
      ${narrow ? h`<div className="st-mtabs" role="tablist"><button role="tab" type="button" aria-selected=${mtab === 'canvas' ? 'true' : 'false'} className=${cx('st-mtab', mtab === 'canvas' && 'is-on')} onClick=${function () { setMtab('canvas'); }}>Preview</button>
        <button role="tab" type="button" aria-selected=${mtab === 'settings' ? 'true' : 'false'} className=${cx('st-mtab', mtab === 'settings' && 'is-on')} onClick=${function () { setMtab('settings'); }}>Settings</button></div>` : null}
      <div className=${cx('st-work', narrow && 'is-narrow', cp && cp.open && 'has-cp', cp && cp.open && left === 'layers' && 'has-layers')}>
        ${narrow ? null : h`<aside className="st-left" aria-label="Blocks and layers"><div className="st-tabs" role="tablist"><button role="tab" type="button" id="st-tab-add" aria-selected=${left === 'add' ? 'true' : 'false'} className=${cx('st-tab', left === 'add' && 'is-on')} onClick=${function () { setLeft('add'); }}>Add</button>
${simple ? null : h`<button role="tab" type="button" id="st-tab-layers" aria-selected=${left === 'layers' ? 'true' : 'false'} className=${cx('st-tab', left === 'layers' && 'is-on')} onClick=${function () { setLeft('layers'); }}>Layers</button>`}</div>
          <div className="st-left-body">${left === 'add' ? palette : layers}</div></aside>`}
        ${narrow && mtab === 'settings' ? null : h`<main className=${cx('st-center', narrow && 'is-readonly')} aria-label="Canvas">
          ${editingNode && !narrow ? h`<${FormatBar} rich=${editingNode.type === 'text' || editingNode.type === 'heading'} onDone=${function () { var el = document.querySelector('[data-st-edit]'); if (el) el.blur(); else setEditing(null); }} />` : null}
          ${ons ? h`<${ons.LayoutBar} doc=${doc} world=${world} readonly=${!role.edit} onDocPatch=${docPatch} onOpenWhen=${function () { setRtab('when'); if (narrow) setMtab('settings'); }} />` : null}
          ${canvas}</main>`}
        ${narrow && mtab !== 'settings' ? null : h`<aside className="st-right" aria-label="Settings">${inspector}</aside>`}
        ${cp && cp.pane ? cp.pane : null}
      </div>
      ${cp && S.FrameLayer ? h`<${S.FrameLayer} agent=${cp.agent} rootRef=${root} />` : null}
      ${modal ? h`<div className="st-modal-wrap"><form className="st-modal" role="dialog" aria-label="Save as a reusable section" onSubmit=${function (e) { e.preventDefault(); saveModule(); }}>
        <h3>Save as a reusable section</h3><p className="st-f-note">Use it in other designs. If you change it later, you choose whether every copy updates.</p>
        <label className="st-f st-f--wide"><span className="st-f-l">Name</span><input className="st-in" id="st-mod-name" autoFocus value=${modal.name} maxLength="60" onChange=${function (e) { setModal(Object.assign({}, modal, { name: e.target.value, error: null })); }} /></label>
        ${role.brand ? h`<label className="st-check"><input type="checkbox" id="st-mod-brand" checked=${modal.brand} onChange=${function (e) { setModal(Object.assign({}, modal, { brand: e.target.checked })); }} /><span>Lock to the brand (only the Legal and brand approver can change it)</span></label>` : null}
        ${modal.error ? h`<p className="st-warn" role="alert">${modal.error}</p>` : null}
        <div className="st-note-acts"><${Btn} size="sm" kind="primary" type="submit" id="st-mod-save" disabled=${!modal.name.trim()}>Save section<//><${Btn} size="sm" onClick=${function () { setModal(null); }}>Cancel<//></div></form></div>` : null}
      ${previewing ? h`<${PreviewDrawer} doc=${doc} device=${device} onClose=${function () { setPreviewing(false); }} />` : null}
    </div><//>`;
  }

  function PreviewDrawer(p) {
    var D = MC.ui.Drawer, ds = React.useState(p.device), dev = ds[0], setDev = ds[1], M = Mo(), R = S.render, Fr = S.sandbox && S.sandbox.Frame;
    if (!D) return null;
    var Seg = MC.ui.Segmented, w = M.frameWidth(p.doc, dev);
    var body;
    var dk = React.useState(false), dark = dk[0], setDark = dk[1], CF = S.ChannelFrame;
    if (R && Fr) {
      var htmlOut = ''; try { htmlOut = R(p.doc, dev, dark ? { dark: true, preview: true } : { preview: true }); } catch (e) { htmlOut = ''; }
      body = h`<${Fr} html=${htmlOut} width=${w} title=${'Preview on ' + dev} />`;
      if (CF && (p.doc.kind === 'inapp' || p.doc.kind === 'web')) body = h`<${CF} kind=${p.doc.kind} dark=${dark} placement=${p.doc.kind === 'web' ? 'center' : 'center'} layout=${S.onsite ? S.onsite.layoutOf(p.doc) : null} close=${S.onsite ? Object.assign({}, S.onsite.closeOf(p.doc), { drawn: !!(R && Fr) }) : null}>${body}<//>`;   /* P9-C M-3 */
      else if (CF && p.doc.kind === 'email') body = h`<${CF} kind="email" dark=${dark} sender=${'Your brand'} subject=${p.doc.name} preheader=${p.doc.settings && p.doc.settings.preheader}>${body}<//>`;
    } else {
      body = h`<div className="st-pv-static"><div className="st-frame" style=${{ width: w + 'px', background: p.doc.settings.background }}><${StaticTree} doc=${p.doc} device=${dev} /></div></div>`;
    }
    return h`<${D} id="st-preview-drawer" open=${true} onClose=${p.onClose} width=${Math.min(1100, Math.max(w, S.onsite && p.doc.kind === 'web' ? 780 : 0) + 120)} title="Preview on devices" className="st-pv">
      ${Seg ? h`<${Seg} id="st-pv-dev" size="sm" label="Device" value=${dev} onChange=${setDev} options=${M.DEVICES.map(function (d) { return { value: d, label: M.DEVICE_LABEL[d] }; })} />` : null}
      <label className="st-check"><input type="checkbox" id="st-pv-dark" checked=${dark} onChange=${function (e) { setDark(e.target.checked); }} /><span>Dark mode</span></label>
      <p className="st-f-note">Merge tokens are shown as written. The preview is what ${p.doc.kind === 'email' ? 'inboxes' : 'visitors'} get on a ${dev}.</p>${body}<//>`;
  }
  // A read-only drawing of the design (used for the preview when the sandboxed renderer is not loaded).
  function StaticTree(p) {
    var ctx = { isLocked: function () { return true; } };
    return h`<${S.Canvas} doc=${p.doc} device=${p.device} zoom=${1} selectedId=${null} editingId=${null} isLocked=${ctx.isLocked} onSelect=${function () {}} onStartEdit=${function () {}} onCommitText=${function () {}} onStopEdit=${function () {}} onDrop=${function () {}} onAction=${function () {}} />`;
  }

  class Boundary extends React.Component {
    constructor(props) { super(props); this.state = { err: null }; }
    static getDerivedStateFromError(err) { return { err: err }; }
    render() {
      if (this.state.err) return h`<div className="st-root st-crash" role="alert"><p>The studio hit a problem: ${String(this.state.err && this.state.err.message || this.state.err)}</p><button type="button" className="k-btn k-btn--primary" onClick=${function () { S.close(); }}>Close the studio</button></div>`;
      return this.props.children;
    }
  }

  /* ======================= opening and closing ======================= */
  var mount = null;
  /* QA G F1: while a builder is open the page behind it is made inert (so Tab and clicks stay in the builder), but only the page itself: the search palette, help and
     other drawers, and toasts live in the same #app and must keep working (they sit above the builder). */
  var LOCK_SEL = '.app-skip, nav.rail, #app-main, nav.bbar, .cp--home, .cp--page, .cp-dock';
  S._lockApp = function (on) {
    var app = document.getElementById('app'); if (!app) return;
    var list = app.querySelectorAll(LOCK_SEL);
    for (var i = 0; i < list.length; i++) { if (on) list[i].setAttribute('inert', ''); else list[i].removeAttribute('inert'); }
    if (!on) app.removeAttribute('inert');
  };
  /* Going somewhere else (the palette, a g-chord, Back) while a builder is open closes it, asking first when there are unsaved changes. */
  S._requestClose = null;
  S._watchRoute = function (host) {
    var UI = MC.uiStore; if (!UI || !UI.subscribe || !UI.getState) return null;
    var r0 = UI.getState().route, off = UI.subscribe(function () { var r = UI.getState().route; if (r !== r0) { r0 = r; if (S._requestClose) S._requestClose(); } });
    /* Escape with focus outside the builder (the page body after the palette closed) closes it too, unless a drawer or the palette is the thing Escape is for (capture phase: runs before their own handlers) */
    function esc(e) {
      if (e.key !== 'Escape' || e.defaultPrevented || !S._requestClose) return;
      if (host && host.contains(e.target)) return;
      if (UI.getState().drawer || document.querySelector('.k-layer, .app-search-layer')) return;
      e.preventDefault(); S._requestClose('escape');
    }
    document.addEventListener('keydown', esc, true);
    return function () { off(); document.removeEventListener('keydown', esc, true); };
  };
  S.open = function (opts) {
    opts = opts || {};
    if (mount) return;
    if (!MC.html || !window.ReactDOM || !S.model || !S.Canvas) return;
    var host = document.createElement('div'); host.id = 'st-host'; document.body.appendChild(host);
    S._lockApp(true);   /* QA G F1: the page behind is inert; the palette, help, drawers and toasts are not, so Ctrl+K, ?, Escape and the g-chords work here as on any page */
    var prev = document.activeElement;
    var rt = window.ReactDOM.createRoot(host);
    mount = { host: host, root: rt, prev: prev, unsub: S._watchRoute(host) };
    if (opts.designId && S.linkOpen) S.linkOpen(opts.designId);   /* P9-C: studio state is in the address */
    window.addEventListener('beforeunload', S._warnUnsaved);
    /* P8-B: word-first channels (SMS, push, social, ads) open the channel studio (js/studio/channels.js) */
    var w0 = MC.store && MC.store.getState && MC.store.getState(), rec0 = opts.designId && w0 && w0.content && w0.content.designs && w0.content.designs.byId[opts.designId];
    var kind0 = rec0 ? rec0.kind : (opts.design && opts.design.kind) || opts.kind, Comp = S.ChannelStudio && MC.channels && MC.channels.isChannelKind(kind0) ? S.ChannelStudio : Studio;
    rt.render(h`<${Boundary}><${Comp} key=${opts.designId || opts.kind || 'new'} ...${opts} kind=${kind0 || opts.kind} /><//>`);
  };
  S.close = function () {
    if (!mount) return;
    var m = mount; mount = null; if (S.linkClose) S.linkClose(); window.removeEventListener('beforeunload', S._warnUnsaved); S.dirty = false;
    if (m.unsub) { try { m.unsub(); } catch (e) { /* gone */ } }
    try { m.root.unmount(); } catch (e) { /* already gone */ }
    if (m.host.parentNode) m.host.parentNode.removeChild(m.host);
    S._lockApp(false);
    if (m.prev && m.prev.focus && document.contains(m.prev)) { try { m.prev.focus(); } catch (e) { /* gone */ } }
  };
  S.isOpen = function () { return !!mount; };
  S._warnUnsaved = function (e) { if (S.dirty) { e.preventDefault(); e.returnValue = ''; return ''; } };   /* P9-C: leaving with unsaved changes asks first */

  // The saved design attached to a message ({messageId, channel}) or a landing page ({pageId}), if any.
  S.attachedDesign = function (p) {
    var w = MC.store && MC.store.getState && MC.store.getState(), ds = w && w.content && w.content.designs, hit = null;
    if (!ds) return undefined;
    ds.order.forEach(function (id) { var a = ds.byId[id].attached; if (a && ((p.pageId && a.kind === 'page' && a.id === p.pageId) || (p.messageId && !p.pageId && a.kind === 'message' && a.id === p.messageId))) hit = id; });
    return hit || undefined;
  };
  // <DesignButton kind designId messageId channel pageId label size> opens the studio.
  MC.ui = MC.ui || {};
  MC.ui.DesignButton = function DesignButton(p) {
    return h`<${Btn} kind=${p.kindName || 'secondary'} size=${p.size || 'sm'} id=${p.id || 'st-open'} icon=${p.icon} onClick=${function () { S.open({ designId: p.designId || S.attachedDesign(p), kind: p.kind, messageId: p.messageId, channel: p.channel, pageId: p.pageId, name: p.name }); }}>${p.label || 'Design'}<//>`;
  };
})();
