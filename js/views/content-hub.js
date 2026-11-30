/* Marketing Cloud - Content hub views (Phase 8, lane P8B). Loaded with Content (js/app.js LAZY.content.also). MC.views.contentHub is the Library:
   one list for everything you make (messages, designs for every channel, landing pages, blocks, images, forms and sites when those areas
   register their type with MC.contentTypes). Properties on it: NewPicker (type picker -> template gallery or "describe it"), AdaptPanel
   (master and adapt: one message, a diff per channel, one undo), KitPanel (brand kit v2 with locks the editor and the agents respect).
   Every change here is a logged catalog action (p8b/*, studio/*, landing/*). Nothing is simulated except what the previews say they simulate. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var React = window.React;
  var h = MC.html, DOT = String.fromCharCode(183), ELL = String.fromCharCode(8230), DASH = String.fromCharCode(8212);
  var EMPTY = [];

  function str(x) { return typeof x === 'string' ? x : (x == null ? '' : String(x)); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function clip(s, n) { s = str(s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + ELL : s; }
  function world() { return MC.store && MC.store.getState ? MC.store.getState() : null; }
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } }
  function useSel(sel) { return MC.hooks.useSelect(function (w) { try { return w ? sel(w) : null; } catch (e) { return null; } }); }
  function Btn(p) { var B = MC.ui && MC.ui.Button; return B ? h`<${B} ...${p}>${p.children}<//>` : h`<button type="button" id=${p.id} onClick=${p.onClick} disabled=${p.disabled}>${p.children}</button>`; }
  function Xr(p) { var C = MC.ui && MC.ui.Xref; return C ? h`<${C} ...${p} />` : null; }
  function Pill(p) { return h`<span className=${cx('ct-pill', 'is-' + (p.tone || 'neutral'))}>${p.children}</span>`; }
  function Scene(p) { var S = MC.ui && MC.ui.Scene; return p.imageId && S ? h`<${S} imageId=${p.imageId} title=${p.title || ''} style=${p.style} />` : null; }
  function role() { var by = MC.hooks.useUi ? MC.hooks.useUi(function (s) { return s.persona; }) : null, C = MC.catalog; return { edit: !C || !C.can || C.can(by, 'copy'), brand: !C || !C.can || C.can(by, 'legal') }; }
  function rel(w, tick) { return MC.fmt && MC.fmt.rel && typeof tick === 'number' && w.meta ? MC.fmt.rel(tick, w.meta.tick) : ''; }
  function openStudio(opts) { if (MC.studio && MC.studio.open) MC.studio.open(opts); }
  var memo = { type: 'all', q: '', status: '', owner: '', show: 'all', folder: '', openBlock: null };

  /* ======================= thumbnails ======================= */
  function nodeText(doc, type) { var out = ''; if (MC.studio && MC.studio.model) MC.studio.model.walk(doc, function (n) { if (!out && n.type === type) out = MC.studio.model.plain(n.props.html || n.props.label || ''); }); return out; }
  function Thumb(p) {
    var t = p.thumb || {}, it = p.item;
    if (t.kind === 'design') {
      var d = t.design, f = d.fields || {}, k = d.kind;
      if (k === 'sms') return h`<span className="ch-th ch-th-sms"><span className="ch-th-bubble">${clip(f.text, 70) || 'Text'}</span></span>`;
      if (k === 'push') return h`<span className="ch-th ch-th-push"><span className="ch-th-notif"><b>${clip(f.title, 30) || 'Title'}</b><span>${clip(f.body, 50)}</span></span></span>`;
      if (k === 'social') return h`<span className="ch-th ch-th-social"><${Scene} imageId=${f.imageId} style=${{ width: '100%', height: 52, objectFit: 'cover', borderRadius: 0 }} /><span className="ch-th-line">${clip(f.text, 48)}</span></span>`;
      if (k === 'ad-search') { var hs = (f.headlines || []).filter(function (x) { return x.text; }).slice(0, 2).map(function (x) { return x.text; }).join(' | '); return h`<span className="ch-th ch-th-serp"><span className="ch-th-ad">Ad</span><b>${clip(hs, 60) || 'Headlines'}</b><span>${clip(((f.descriptions || [])[0] || {}).text, 60)}</span></span>`; }
      if (k === 'ad-display') return h`<span className="ch-th ch-th-social"><${Scene} imageId=${f.imageId} style=${{ width: '100%', height: 52, objectFit: 'cover', borderRadius: 0 }} /><span className="ch-th-line"><b>${clip(f.headline, 30)}</b></span></span>`;
      var tk = (d.tokens && d.tokens.colors) || {}, head = nodeText(d, 'heading') || nodeText(d, 'text'), btn = nodeText(d, 'button');
      return h`<span className="ch-th ch-th-doc" style=${{ background: tk.paper || '#fff' }}><span className="ch-th-band" style=${{ background: tk.brand || '#1F5C46' }}></span><span className="ch-th-head" style=${{ color: tk.ink || '#112019' }}>${clip(head, 44) || M(d.kind)}</span>${btn ? h`<span className="ch-th-btn" style=${{ background: tk.brand || '#1F5C46' }}>${clip(btn, 14)}</span>` : null}</span>`;
    }
    if (t.kind === 'message') return h`<span className="ch-th ch-th-msg">${t.imageId ? h`<${Scene} imageId=${t.imageId} style=${{ width: '100%', height: 44, objectFit: 'cover', borderRadius: 0 }} />` : null}<span className="ch-th-line"><b>${clip(t.title, 46)}</b></span></span>`;
    if (t.kind === 'image' || (t.kind === 'block' && t.imageId)) return h`<span className="ch-th"><${Scene} imageId=${t.imageId} title=${t.title} style=${{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 0 }} /></span>`;
    if (t.kind === 'block') return h`<span className="ch-th ch-th-block"><span className="ch-th-line">${clip(t.title, 78)}</span></span>`;
    return h`<span className="ch-th ch-th-doc"><span className="ch-th-band"></span><span className="ch-th-head"><b>${clip(t.title, 44)}</b></span>${(t.lines || EMPTY).filter(Boolean).slice(0, 1).map(function (l, i) { return h`<span key=${i} className="ch-th-line">${clip(l, 40)}</span>`; })}</span>`;
  }
  function M(kind) { return (MC.studio && MC.studio.model && MC.studio.model.KIND_LABEL[kind]) || 'Design'; }

  /* ======================= opening things ======================= */
  function openItem(it, p) {
    var o = it.open;
    if (o.kind === 'message') p.onOpenMessage(o.id);
    else if (o.kind === 'design') openStudio({ designId: o.id });
    else if (o.kind === 'page') { if (MC.views.landingPages && MC.views.landingPages.select) MC.views.landingPages.select(o.id); p.onOpenPage(o.id); }
    else if (o.kind === 'block') p.onToggleBlock(o.id);
    else if (o.kind === 'image') p.onOpenAssets(o.id);
    else if (o.kind === 'registered') { var t = MC.contentTypes && MC.contentTypes.get(o.type); if (t && typeof t.open === 'function') { try { t.open(it); } catch (e) { /* the owning area reports its own errors */ } } }
  }
  var OPEN_LABEL = { message: 'Open', design: 'Design', page: 'Open', block: 'Where it is used', image: 'Open', registered: 'Open' };

  /* ======================= Library ======================= */
  function Library(p) {
    var st = React.useState(0), bump = st[1];
    var w = useSel(function (x) { return x; }), rl = role();
    var BK = MC.bulk, bsel = BK ? BK.useSelection('content') : null, bshow = BK ? BK.useShowArchived('content') : [false, function () {}];
    var VS = MC.savedViews;
    function set(patch) { Object.assign(memo, patch); bump(function (n) { return n + 1; }); }
    React.useEffect(function () { if (p.type && p.type !== memo.type) set({ type: p.type }); }, [p.type, p.typeKey]);
    if (!w || !w.content) return h`<p className="ct-empty">Loading the library${ELL}</p>`;
    var all = MC.library.items(w), counts = MC.library.counts(all), folders = MC.library.folders(w);
    var tot = MC.metrics && MC.metrics.messages ? MC.metrics.messages(w) : null;
    var f = { type: memo.type, q: memo.q, status: memo.status, owner: memo.owner, show: memo.show === 'recent' || memo.show === 'templates' ? memo.show : 'all', folder: memo.show.indexOf('fd-') === 0 ? memo.show : '' };
    var rows = MC.library.filter(all, f);
    var types = MC.library.TYPES.filter(function (t) { return counts[t.id] > 0 || t.id === 'form' || t.id === 'site' || t.id === 'page' || t.id === 'ad' || (MC.contentTypes && MC.contentTypes.isRegistered(t.id)); }).sort(function (a, b) { return a.order - b.order; });
    var typeInfo = memo.type !== 'all' ? MC.library.type(memo.type) : null;
    var unavailable = typeInfo && !counts[memo.type] && (memo.type === 'form' || memo.type === 'site') ;
    var filtered = !!(memo.q || memo.status || memo.owner || memo.show !== 'all' || memo.type !== 'all');
    var vstate = { q: memo.q || '', f: { type: memo.type === 'all' ? '' : memo.type, status: memo.status, owner: memo.owner, show: memo.show === 'all' ? '' : memo.show }, sort: null, cols: null };
    Object.keys(vstate.f).forEach(function (k) { if (!vstate.f[k]) delete vstate.f[k]; });
    var vspec = { list: 'content', fields: [{ key: 'type', label: 'Type', get: function (r) { return r.type; } }, { key: 'name', label: 'Name', get: function (r) { return r.name; } }, { key: 'status', label: 'Status', get: function (r) { return r.status; } }, { key: 'owner', label: 'Owner', get: function (r) { return r.owner; } }] };
    var vrows = rows.map(function (it) { return { type: MC.library.label(it.type), name: it.name, status: it.status, owner: it.owner.label }; });
    function applyView(n) { var g = n.f || {}; set({ q: n.q || '', type: g.type || 'all', status: g.status || '', owner: g.owner || '', show: g.show || 'all' }); }
    function sel1(id, label, opts, val, on) {
      return h`<label className="ct-filter"><span>${label}</span><select id=${id} className="ct-select" value=${val} onChange=${function (e) { on(e.target.value); }}>${opts.map(function (o) { return h`<option key=${o[0]} value=${o[0]}>${o[1]}</option>`; })}</select></label>`;
    }
    var statusOpts = [['', 'Any status']].concat(MC.library.statuses(all).map(function (s) { return [s, s]; }));
    var ownerOpts = [['', 'Anyone']].concat(MC.library.owners(all).map(function (o) { return [o.id, o.label]; }));
    var showOpts = [['all', 'Everything'], ['recent', 'Recently saved'], ['templates', 'Templates']].concat(folders.map(function (fd) { return [fd.id, 'Folder: ' + fd.name]; }));
    var fs = React.useState(''), newFolder = fs[0], setNewFolder = fs[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    function addFolder() { var r = dispatch('p8b/folderAdd', { name: newFolder }); if (r.ok) { setNewFolder(''); setMsg(null); } else setMsg(r.error); }
    var sentence = !all.length ? 'Nothing here yet. Make a message, a design or a page with New.' : plural(rows.length, 'item') + (filtered ? ' shown of ' + all.length : '') + ' in the library' + (!filtered && tot ? ' (' + plural(tot.messages, 'message') + ', ' + plural(tot.blocks, 'block') + ', ' + plural(tot.channelVersions, 'channel version') + ')' : '') + '. Open one to change it, or press New to make something.';
    return h`<div className="ct-lib ch-lib">
      ${VS ? h`<${VS.Bar} list="content" spec=${vspec} rows=${vrows} shown=${vrows} state=${vstate} label="the library" noFilters=${true} fileName="content-library" onState=${applyView} />` : null}
      <div className="ct-filters" role="search">
        <label className="ct-filter ct-filter-q"><span>Search</span><input id="ct-search" className="ct-input" type="search" placeholder="Names, words, status" value=${memo.q} onChange=${function (e) { set({ q: e.target.value }); }} /></label>
        ${sel1('ct-f-status', 'Status', statusOpts, memo.status, function (v) { set({ status: v }); })}
        ${sel1('ct-f-owner', 'Owner', ownerOpts, memo.owner, function (v) { set({ owner: v }); })}
        ${sel1('ct-f-show', 'Show', showOpts, memo.show, function (v) { set({ show: v }); })}
      </div>
      <div className="ch-chips" role="radiogroup" aria-label="Type" id="ch-types">
        ${[{ id: 'all', label: 'All' }].concat(types).map(function (t) {
          var on = memo.type === t.id, n = t.id === 'all' ? counts.all : (counts[t.id] || 0);
          return h`<button key=${t.id} type="button" role="radio" aria-checked=${on ? 'true' : 'false'} id=${'ch-type-' + t.id} className=${cx('ch-chip', on && 'is-on')} onClick=${function () { set({ type: t.id }); }}>${t.label} <span className="ch-chip-n">${n}</span></button>`;
        })}
      </div>
      <p className="ct-count" id="ct-count" role="status" data-items=${rows.length}>${sentence}</p>
      ${BK && MC.ui.BulkBar ? h`<label className="bk-showarch"><input type="checkbox" id="ct-show-archived" checked=${bshow[0]} onChange=${function (e) { bshow[1](e.target.checked); }} /> Show archived</label><${MC.ui.BulkBar} kind="content" ids=${bsel.ids} onClear=${bsel.clear} />` : null}
      <details className="ch-folders"><summary>Folders</summary>
        <div className="ch-folder-row"><label className="ct-filter"><span>New folder</span><input id="ch-folder-name" className="ct-input" value=${newFolder} maxLength="40" onChange=${function (e) { setNewFolder(e.target.value); }} /></label><${Btn} size="sm" id="ch-folder-add" onClick=${addFolder} disabled=${!rl.edit || !newFolder.trim()}>Add folder<//></div>
        ${msg ? h`<p className="ct-warn" role="alert">${msg}</p>` : null}
        ${folders.length ? h`<ul className="ch-folder-list">${folders.map(function (fd) { return h`<li key=${fd.id}><button type="button" className="ct-link" onClick=${function () { set({ show: fd.id }); }}>${fd.name}</button><button type="button" className="ct-link" aria-label=${'Remove folder ' + fd.name} onClick=${function () { dispatch('p8b/folderRemove', { id: fd.id }); if (memo.show === fd.id) set({ show: 'all' }); }}>Remove</button></li>`; })}</ul>` : h`<p className="ct-meta">Folders hold designs. Move a design into one from its card.</p>`}
      </details>
      ${unavailable && !rows.length ? h`<p className="ct-empty" id="ch-type-unavailable">${typeInfo.plural} are not set up in this workspace yet. ${typeInfo.blurb}</p>` : null}
      <ul className="ch-grid" aria-label="Library items">${rows.map(function (it) {
        return h`<${Card} key=${it.key} it=${it} w=${w} p=${p} rl=${rl} folders=${folders} pick=${bsel} />`;
      })}</ul>
      ${!rows.length && !unavailable ? h`<p className="ct-empty">${filtered ? 'Nothing matches. Clear the search or a filter to see more.' : 'No content yet. Press New to make something.'}</p>` : null}
    </div>`;
  }

  function Card(p) {
    var it = p.it, w = p.w, rl = p.rl, isDesign = it.kind === 'design', pick = p.pick && (it.kind === 'message' || it.kind === 'block') ? p.pick : null;
    var openBlock = it.kind === 'block' && p.p.openBlock === it.id;
    var wu = openBlock && MC.select && MC.select.whereUsed ? MC.select.whereUsed(w, it.id) : null;
    function act(type, payload) { var r = dispatch(type, payload); if (!r.ok && p.p.onMessage) p.p.onMessage(r.error); }
    var type = MC.library.type(it.type), label = type ? type.label : it.type;
    return h`<li className=${cx('ch-card', 'is-' + it.kind)} id=${it.kind === 'block' ? 'ct-blk-' + it.id : 'ch-item-' + it.key.replace(/[^a-zA-Z0-9_-]/g, '_')} data-type=${it.type}>
      <button type="button" className="ch-thumb" aria-label=${'Open ' + it.name} tabIndex="-1" onClick=${function () { openItem(it, p.p); }}><span aria-hidden="true" className="ch-thumb-in"><${Thumb} thumb=${it.thumb} item=${it} /></span></button>
      <div className="ch-card-body">
        <div className="ch-card-head">
          ${pick ? h`<${MC.ui.BulkPick} checked=${pick.has(it.id)} label=${'Select ' + it.name} onChange=${function (on) { pick.toggle(it.id, on); }} />` : null}
          <button type="button" className="ch-card-title" onClick=${function () { openItem(it, p.p); }}>${clip(it.name, 70)}</button>
        </div>
        <p className="ch-card-pills"><span className="ch-type">${it.kind === 'message' ? 'Message' : label}</span><${Pill} tone=${it.tone}>${it.status}<//>${it.template ? h`<${Pill} tone="agent">Template<//>` : null}</p>
        <p className="ct-meta">${it.meta}</p>
        <p className="ct-meta">${it.owner.label}${it.updated !== null ? ' ' + DOT + ' ' + rel(w, it.updated) : ''}${it.folder ? ' ' + DOT + ' in ' + ((p.folders.filter(function (f) { return f.id === it.folder; })[0] || {}).name || 'a folder') : ''}${it.url ? ' ' + DOT + ' ' + it.url : ''}</p>
        <p className="ct-actions ch-card-actions">
          <button type="button" className="ct-link" onClick=${function () { openItem(it, p.p); }}>${OPEN_LABEL[it.kind] || 'Open'}</button>
          ${isDesign ? [
            h`<button key="dup" type="button" className="ct-link" disabled=${!rl.edit} onClick=${function () { var d = JSON.parse(JSON.stringify(w.content.designs.byId[it.id])); delete d.id; delete d.attached; d.name = (d.name || M(d.kind)) + ' copy'; d.version = 0; act('studio/save', { design: d }); }}>Duplicate</button>`,
            h`<button key="tpl" type="button" className="ct-link" disabled=${!rl.edit} onClick=${function () { act('p8b/designMeta', { ids: [it.id], patch: { template: !it.template } }); }}>${it.template ? 'Not a template' : 'Save as template'}</button>`,
            p.folders.length ? h`<label key="mv" className="ch-move"><span className="ct-sr">Move ${it.name} to a folder</span><select className="ct-select ch-move-sel" value=${it.folder || ''} onChange=${function (e) { act('p8b/designMeta', { ids: [it.id], patch: { folder: e.target.value || null } }); }}><option value="">No folder</option>${p.folders.map(function (f) { return h`<option key=${f.id} value=${f.id}>${f.name}</option>`; })}</select></label>` : null
          ] : null}
          ${it.kind === 'message' ? h`<button type="button" className="ct-link" onClick=${function () { p.p.onOpenMessage(it.id, 'adapt'); }}>Adapt to channels</button>` : null}
        </p>
        ${openBlock ? h`<div className="ct-where"><${Xr} kind="block" id=${it.id} className="ct-xref" />${wu && wu.messages && wu.messages.length ? h`<ul>${wu.messages.map(function (m) { return h`<li key=${m.id}><button type="button" className="ct-link" onClick=${function () { p.p.onOpenMessage(m.id); }}>${m.name}</button></li>`; })}</ul>` : h`<p className="ct-muted">Not used in any message yet.</p>`}</div>` : null}
      </div></li>`;
  }

  /* ======================= New: type picker, template gallery, describe it ======================= */
  var PICK = [
    { id: 'message', label: 'Message for every channel', note: 'Write once; the agents adapt it to email, SMS, push, social and ads.', idp: 'ct-new-message', flow: 'message' },
    { id: 'email', label: 'Email', note: 'A designed email.', kind: 'email' }, { id: 'sms', label: 'SMS', note: 'A text with its segment count.', kind: 'sms' },
    { id: 'push', label: 'Push', note: 'A lock-screen notification.', kind: 'push' }, { id: 'inapp', label: 'In-app', note: 'A message inside your app.', kind: 'inapp' },
    { id: 'web', label: 'Web pop-up', note: 'A banner or pop-up on your site.', kind: 'web' }, { id: 'social', label: 'Social post', note: 'Sized and worded per network.', kind: 'social' },
    { id: 'ad', label: 'Ad', note: 'A Google search ad or a Meta display ad.', kind: 'ad-search', alt: 'ad-display' }, { id: 'page', label: 'Landing page', note: 'A page to send people to.', flow: 'page' },
    { id: 'site', label: 'Site', note: 'Pages with a shared header.', flow: 'registered' }, { id: 'form', label: 'Form', note: 'Collect sign-ups.', flow: 'registered' },
    { id: 'block', label: 'Block', note: 'A reusable headline, offer or button.', idp: 'ct-new-block', flow: 'block' }
  ];
  function starterFor(kind, tpl, w) {
    var CHs = MC.channels, M0 = MC.studio.model;
    if (CHs.isChannelKind(kind)) return tpl === 'blank' ? CHs.create(kind, w, {}, '') : CHs.fromTemplate(kind, tpl, w);
    if (tpl === 'blank') return M0.create(kind, M0.brandTokens(w), { name: '' });
    return MC.studio.starter(kind, M0.brandTokens(w), w, { name: '' });
  }
  function briefDesign(kind, brief, w) {
    var CHs = MC.channels, M0 = MC.studio.model;
    if (CHs.isChannelKind(kind)) return CHs.draftFromBrief(w, kind, brief);
    var d = MC.studio.starter(kind, M0.brandTokens(w), w, { name: clip(brief, 40) }), first = str(brief).split(/(?<=[.!?])\s+/)[0] || brief, rest = str(brief).slice(first.length).trim(), done = {};
    function esc(t) { return t.replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
    M0.walk(d, function (n) {
      if (n.type === 'heading' && !done.h) { done.h = 1; d = M0.update(d, n.id, { props: { html: esc(clip(first, 70)) } }); }
      else if (n.type === 'text' && !done.t && M0.plain(n.props.html).length > 20) { done.t = 1; if (rest) d = M0.update(d, n.id, { props: { html: esc(clip(rest, 200)) } }); }
    });
    return d;
  }
  function NewPicker(p) {
    var w = useSel(function (x) { return x; }), rl = role();
    var s0 = React.useState(p.start ? 'gallery' : 'type'), step = s0[0], setStep = s0[1];
    var s1 = React.useState(p.start || null), pick = s1[0], setPick = s1[1];
    var s2 = React.useState(''), brief = s2[0], setBrief = s2[1];
    var s3 = React.useState(null), err = s3[0], setErr = s3[1];
    var s4 = React.useState(''), msgPick = s4[0], setMsgPick = s4[1];
    var s5 = React.useState(''), title = s5[0], setTitle = s5[1];
    if (!w) return null;
    var entry = PICK.filter(function (x) { return x.id === pick; })[0];
    function choose(e) {
      if (e.flow === 'message') { p.onCreate('message'); return; }
      if (e.flow === 'block') { p.onCreate('block'); return; }
      if (e.flow === 'registered') { var t = MC.contentTypes && MC.contentTypes.get(e.id); if (t && typeof t.create === 'function') { p.onClose(); try { t.create(); } catch (x) { /* owner reports */ } } else { setPick(e.id); setStep('gallery'); } return; }
      setPick(e.id); setStep('gallery'); setErr(null);
    }
    function open(design, kind) { p.onClose(); openStudio({ design: design, kind: kind }); }
    function useTemplate(kind, tpl) { var d = starterFor(kind, tpl, w); if (!d) { setErr('That design could not be made.'); return; } open(d, kind); }
    function fromBrief(kind) { if (!brief.trim()) { setErr('Say what it is for in a sentence.'); return; } var d = briefDesign(kind, brief, w); if (!d) { setErr('That design could not be made.'); return; } open(d, kind); }
    function newPage(kind) {
      var d = null, r;
      if (kind === 'message') { if (!msgPick) { setErr('Pick the message the page is for.'); return; } d = MC.landing.draftFor(w, msgPick, null); if (!d) { setErr('That message cannot be turned into a page yet.'); return; } r = dispatch('landing/create', { page: { title: d.title, slug: d.slug, messageId: d.messageId, campaignId: d.campaignId, blocks: d.blocks } }); }
      else { var t = title.trim() || 'New page'; r = dispatch('landing/create', { page: { title: t, blocks: [{ type: 'hero', headline: t, sub: 'One plain sentence about what this page is for.', cta: { label: 'Shop now', href: '' } }] } }); }
      if (!r.ok) { setErr(r.error); return; }
      p.onClose(); p.onPageCreated(r.created[0]);
    }
    var kind = entry && entry.kind, tpls = [], saved = [];
    if (entry && kind) {
      tpls = MC.channels.isChannelKind(kind) ? MC.channels.templatesFor(kind) : [{ id: 'starter', label: 'Starter', note: 'A layout to change, not a blank page.' }];
      saved = MC.library.items(w).filter(function (it) { return it.template && it.designKind === kind; });
    }
    var adKinds = entry && entry.alt ? [entry.kind, entry.alt] : (kind ? [kind] : []);
    return h`<section className="ch-new" id="ch-new" aria-label="Make something new">
      <div className="ch-new-head"><h2 className="ct-h">${step === 'type' ? 'What do you want to make?' : (entry ? 'New ' + entry.label.toLowerCase() : 'New')}</h2>
        <span>${step === 'gallery' ? h`<button type="button" className="ct-link" id="ch-new-back" onClick=${function () { setStep('type'); setErr(null); }}>All types</button>` : null} <button type="button" className="ct-link" id="ch-new-close" onClick=${p.onClose}>Close</button></span></div>
      ${step === 'type' ? h`<ul className="ch-tiles">${PICK.map(function (e) {
        var reg = e.flow === 'registered', t = reg && MC.contentTypes && MC.contentTypes.get(e.id), off = reg && !(t && typeof t.create === 'function');
        return h`<li key=${e.id}><button type="button" id=${e.idp || ('ch-new-' + e.id)} className="ch-tile" disabled=${off || !rl.edit} onClick=${function () { choose(e); }}><b>${e.label}</b><span>${off ? 'Not set up in this workspace yet.' : e.note}</span></button></li>`;
      })}</ul>` : null}
      ${step === 'gallery' && entry && entry.flow === 'page' ? h`<div className="ch-gallery">
        <div className="ch-field"><label htmlFor="ch-page-msg">A page for a message</label><select id="ch-page-msg" className="st-in" value=${msgPick} onChange=${function (e) { setMsgPick(e.target.value); }}><option value="">Pick a message</option>${MC.content.messages(w).map(function (m) { return h`<option key=${m.id} value=${m.id}>${m.name}</option>`; })}</select>
          <${Btn} size="sm" kind="primary" id="ch-page-from-msg" onClick=${function () { newPage('message'); }}>Draft the page<//><p className="ct-meta">The agents draft it from the approved message, offer and claims. It stays a draft until you publish it.</p></div>
        <div className="ch-field"><label htmlFor="ch-page-title">A blank page</label><input id="ch-page-title" className="st-in" value=${title} placeholder="Page name" onChange=${function (e) { setTitle(e.target.value); }} /><${Btn} size="sm" id="ch-page-blank" onClick=${function () { newPage('blank'); }}>Make a blank page<//></div>
        <div className="ch-field"><span>A page in the studio</span><${Btn} size="sm" id="ch-page-studio" onClick=${function () { useTemplate('page', 'starter'); }}>Open a page design<//><p className="ct-meta">Opens in Simple mode: whole sections, locked to your brand. The full canvas is one click away.</p></div></div>` : null}
      ${step === 'gallery' && entry && entry.flow === 'registered' ? h`<p className="ct-empty">${entry.label}s are not set up in this workspace yet. ${entry.note}</p>` : null}
      ${step === 'gallery' && entry && kind ? h`<div className="ch-gallery">
        ${adKinds.map(function (k) {
          var list = MC.channels.isChannelKind(k) ? MC.channels.templatesFor(k) : tpls;
          return h`<div key=${k} className="ch-gal-group"><h3 className="ch-gal-h">${k === 'ad-search' ? 'Google search ad' : (k === 'ad-display' ? 'Meta display ad' : 'Start from')}</h3>
            <ul className="ch-tiles">
              <li><button type="button" className="ch-tile" id=${'ch-tpl-' + k + '-blank'} disabled=${!rl.edit} onClick=${function () { useTemplate(k, 'blank'); }}><b>Blank</b><span>Start empty.</span></button></li>
              ${list.map(function (t) { return h`<li key=${t.id}><button type="button" className="ch-tile" id=${'ch-tpl-' + k + '-' + t.id} disabled=${!rl.edit} onClick=${function () { useTemplate(k, t.id); }}><b>${t.label}</b><span>${t.note}</span></button></li>`; })}
              ${saved.filter(function (s) { return s.designKind === k; }).map(function (s) { return h`<li key=${s.id}><button type="button" className="ch-tile" onClick=${function () { var d = JSON.parse(JSON.stringify(w.content.designs.byId[s.id])); delete d.id; delete d.attached; d.name = d.name + ' copy'; d.version = 0; open(d, k); }}><b>${s.name}</b><span>Your template.</span></button></li>`; })}
            </ul></div>`;
        })}
        <div className="ch-gal-group"><h3 className="ch-gal-h">Or describe it</h3>
          <label className="ct-filter" htmlFor="ch-brief"><span>What is it for?</span></label>
          <textarea id="ch-brief" className="st-in ch-ta" rows="3" value=${brief} placeholder=${'e.g. 20% off winter layers this weekend, ends Sunday'} onChange=${function (e) { setBrief(e.target.value); }}></textarea>
          <p className="ct-actions">${adKinds.map(function (k) { return h`<${Btn} key=${k} kind="primary" size="sm" id=${'ch-brief-go' + (adKinds.length > 1 ? '-' + k : '')} disabled=${!rl.edit} onClick=${function () { fromBrief(k); }}>${adKinds.length > 1 ? 'Draft ' + (k === 'ad-search' ? 'a search ad' : 'a display ad') : 'Draft it'}<//>`; })}</p>
          <p className="ct-meta">The Designer and Copy Drafter draft it inside the channel’s limits, using your brand kit. You see it and change it before anything is saved.</p></div></div>` : null}
      ${err ? h`<p className="ct-warn" role="alert" id="ch-new-err">${err}</p>` : null}
    </section>`;
  }

  /* ======================= Adapt: master and adapt ======================= */
  function wordDiff(a, b) {
    var x = str(a).split(/(\s+)/).filter(Boolean), y = str(b).split(/(\s+)/).filter(Boolean);
    if (x.length > 120 || y.length > 120) return [{ t: 'del', s: str(a) }, { t: 'ins', s: str(b) }];
    var n = x.length, m = y.length, L = [], i, j;
    for (i = 0; i <= n; i++) { L.push(new Array(m + 1)); for (j = 0; j <= m; j++) L[i][j] = 0; }
    for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    var out = [], push = function (t, s) { var l = out[out.length - 1]; if (l && l.t === t) l.s += s; else out.push({ t: t, s: s }); };
    i = 0; j = 0;
    while (i < n && j < m) { if (x[i] === y[j]) { push('same', x[i]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) { push('del', x[i]); i++; } else { push('ins', y[j]); j++; } }
    while (i < n) push('del', x[i++]); while (j < m) push('ins', y[j++]);
    return out;
  }
  function Diff(p) { return h`<span className="ct-diff">${wordDiff(p.a, p.b).map(function (x, i) { return x.t === 'same' ? x.s : h`<${x.t === 'ins' ? 'ins' : 'del'} key=${i}>${x.s}<//>`; })}</span>`; }
  var STATUS = { 'new': ['New', 'agent'], changed: ['Will change', 'warn'], same: ['Up to date', 'good'], edited: ['Has a design', 'neutral'] };
  function AdaptPanel(p) {
    var w = useSel(function (x) { return x; }), rl = role(), us = React.useState(null), undo = us[0], setUndo = us[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    if (!w || !MC.channels) return null;
    var plan = MC.channels.adaptPlan(w, p.messageId, { brandApproved: false });
    if (!plan) return null;
    var todo = plan.items.filter(function (i) { return i.design && (i.status === 'new' || i.status === 'changed'); });
    function apply() {
      var payload = { messageId: p.messageId, items: todo.map(function (i) { return { kind: i.kind, designId: i.designId, design: i.design }; }) };
      var C = MC.catalog, def = C && C.get && C.get('p8b/adaptApply'), inv = def ? def.inverse(w, payload) : [];
      var r = dispatch('p8b/adaptApply', payload);
      if (!r.ok) { setMsg({ tone: 'crit', text: r.error }); return; }
      setUndo(C && C.substituteCreated ? C.substituteCreated(inv, r.created || []) : inv); setMsg({ tone: 'good', text: plural(todo.length, 'channel version') + ' updated in one step.' });
    }
    function undoIt() { (undo || []).forEach(function (a) { dispatch(a.type, a.payload); }); setUndo(null); setMsg({ tone: 'good', text: 'Undone. Every channel version is as it was.' }); }
    return h`<section className="ch-adapt" id="ch-adapt" aria-label="Adapt to every channel">
      <h3 className="ct-h">Every channel</h3>
      <p className="ct-meta" id="ch-adapt-sentence">${todo.length ? plural(todo.length, 'channel version') + (todo.length === 1 ? ' is' : ' are') + ' ready to make or update from this message, each inside its channel’s limits.' : 'Every channel version matches this message.'}</p>
      <ul className="ch-adapt-list">${plan.items.map(function (i) {
        var s = STATUS[i.status] || STATUS.same;
        return h`<li key=${i.channel} className="ch-adapt-row" data-channel=${i.channel} data-status=${i.status}><div className="ch-adapt-h"><b>${i.label}</b><${Pill} tone=${s[1]}>${s[0]}<//>${i.needsBrand ? h`<${Pill} tone="warn">Needs brand approval<//>` : null}
          ${i.designId ? h`<button type="button" className="ct-link" onClick=${function () { openStudio({ designId: i.designId }); }}>Design</button>` : null}</div>
          ${i.changes.length && i.status !== 'same' ? h`<ul className="ch-adapt-ch">${i.changes.slice(0, 5).map(function (c, k) { return h`<li key=${k} className=${c.locked ? 'is-locked' : ''}><span className="ct-k">${c.label}</span> ${c.locked ? h`<span className="ct-muted">Locked by the brand kit; kept as it is. Proposed: ${clip(c.after, 70)}</span>` : (c.before ? h`<${Diff} a=${c.before} b=${c.after} />` : h`<span>${clip(c.after, 120)}</span>`)}</li>`; })}</ul>` : null}
          ${i.status === 'edited' ? h`<p className="ct-meta">The email already has a design, so it is left alone. Open it to update it.</p>` : null}</li>`;
      })}</ul>
      <p className="ct-actions"><${Btn} kind="primary" size="sm" id="ch-adapt-apply" disabled=${!todo.length || !rl.edit} onClick=${apply}>Apply all (${todo.length})<//>${undo ? h`<${Btn} kind="secondary" size="sm" id="ch-adapt-undo" onClick=${undoIt}>Undo<//>` : null}</p>
      ${msg ? h`<p className=${cx('ct-meta', msg.tone === 'crit' && 'ct-warn')} role=${msg.tone === 'crit' ? 'alert' : 'status'} id="ch-adapt-msg">${msg.text}</p>` : null}
    </section>`;
  }

  /* ======================= Brand kit v2 ======================= */
  function KitPanel() {
    var w = useSel(function (x) { return x; }), rl = role(), ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    if (!w || !MC.channels) return null;
    var CHs = MC.channels, kit = CHs.kit(w), imgs = MC.assets && MC.assets.list ? MC.assets.list(w) : [];
    var ds = React.useState(null), draft = ds[0], setDraft = ds[1], d = draft || { logos: kit.logos, voice: kit.voice, legal: kit.legal, imageNotes: kit.imageNotes, locks: kit.locks };
    function upd(path, v) { var n = JSON.parse(JSON.stringify(d)); var o = n; for (var i = 0; i < path.length - 1; i++) { o[path[i]] = o[path[i]] || {}; o = o[path[i]]; } o[path[path.length - 1]] = v; setDraft(n); }
    function save() { var r = dispatch('p8b/kitSet', { patch: { logos: d.logos, voice: d.voice, legal: d.legal, imageNotes: d.imageNotes, locks: d.locks } }); if (r.ok) { setDraft(null); setMsg({ tone: 'good', text: 'Saved. The studio and the agents follow the kit from now on.' }); } else setMsg({ tone: 'crit', text: r.error }); }
    var VCH = [['email', 'Email'], ['sms', 'SMS'], ['push', 'Push'], ['social', 'Social'], ['ad', 'Ads'], ['all', 'Every channel']];
    var D = MC.ui.Details;
    return h`<section className="ch-kit" id="ch-kit" aria-label="Brand kit for every channel"><h2 className="ct-h">Brand kit for every channel</h2>
      <p className="ct-meta">Logos, words to avoid per channel, legal footers per region and locks. A lock is read by the studio and by the agents: a locked field cannot be changed by hand without the brand role, and an agent’s change to it is shown as needing brand approval.</p>
      ${!rl.brand ? h`<p className="ct-warn" role="status">Your role can read the kit but not change it.</p>` : null}
      <${D} id="ch-kit-locks" summary="Locks" open=${true}><ul className="ch-locks">${CHs.LOCKABLE.map(function (l) {
        var cur = d.locks[l[0]] || 'editable';
        return h`<li key=${l[0]}><label htmlFor=${'ch-lock-' + l[0].replace('.', '-')}>${l[1]}</label><select id=${'ch-lock-' + l[0].replace('.', '-')} className="ct-select" value=${cur} disabled=${!rl.brand} onChange=${function (e) { upd(['locks', l[0]], e.target.value); }}>${CHs.LOCK_LEVELS.map(function (k) { return h`<option key=${k} value=${k}>${CHs.LOCK_LABEL[k]}</option>`; })}</select></li>`;
      })}</ul><//>
      <${D} id="ch-kit-voice" summary="Words to avoid and examples, per channel">${VCH.map(function (c) {
        var v = d.voice[c[0]] || { banned: '', examples: '' };
        return h`<div className="ch-voice" key=${c[0]}><label htmlFor=${'ch-voice-' + c[0]}>${c[1]}: words to avoid (comma separated)</label><input id=${'ch-voice-' + c[0]} className="ct-input" value=${v.banned || ''} disabled=${!rl.brand} onChange=${function (e) { upd(['voice', c[0]], { banned: e.target.value, examples: v.examples || '' }); }} />
          <label htmlFor=${'ch-voice-ex-' + c[0]}>${c[1]}: an example that sounds right</label><input id=${'ch-voice-ex-' + c[0]} className="ct-input" value=${v.examples || ''} disabled=${!rl.brand} onChange=${function (e) { upd(['voice', c[0]], { banned: v.banned || '', examples: e.target.value }); }} /></div>`;
      })}<//>
      <${D} id="ch-kit-legal" summary="Legal footers per region">${Object.keys(d.legal).map(function (rg) { return h`<div className="ch-voice" key=${rg}><label htmlFor=${'ch-legal-' + rg}>Footer for ${rg}</label><textarea id=${'ch-legal-' + rg} className="st-in ch-ta" rows="2" value=${d.legal[rg]} disabled=${!rl.brand} onChange=${function (e) { upd(['legal', rg], e.target.value); }}></textarea></div>`; })}<//>
      <${D} id="ch-kit-logos" summary="Logos and image style"><div className="ch-voice">${['light', 'dark', 'mark'].map(function (k) { return h`<label key=${k} className="ct-filter"><span>Logo: ${k === 'mark' ? 'mark only' : k + ' background'}</span><select className="ct-select" value=${d.logos[k] || ''} disabled=${!rl.brand} onChange=${function (e) { upd(['logos', k], e.target.value); }}><option value="">None</option>${imgs.map(function (r) { return h`<option key=${r.id} value=${r.id}>${r.name || r.id}</option>`; })}</select></label>`; })}
        <label htmlFor="ch-kit-notes">Image style notes</label><textarea id="ch-kit-notes" className="st-in ch-ta" rows="2" value=${d.imageNotes || ''} disabled=${!rl.brand} onChange=${function (e) { upd(['imageNotes'], e.target.value); }}></textarea></div><//>
      <p className="ct-actions"><${Btn} kind="primary" size="sm" id="ch-kit-save" disabled=${!rl.brand || !draft} onClick=${save}>Save the kit<//></p>
      ${msg ? h`<p className=${cx('ct-meta', msg.tone === 'crit' && 'ct-warn')} role="status" id="ch-kit-msg">${msg.text}</p>` : null}
    </section>`;
  }

  Library.NewPicker = NewPicker; Library.AdaptPanel = AdaptPanel; Library.KitPanel = KitPanel; Library.memo = memo;
  MC.views.contentHub = Library;
})();
