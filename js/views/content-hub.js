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
  function clip(s, n) { s = str(s).replace(/\s+/g, ' ').trim(); return s.length > n ? MC.util.balanceQuotes(s.slice(0, n - 1).replace(/\s+\S*$/, '') + ELL) : s; }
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
  var memo = { type: 'all', q: '', status: '', owner: '', show: 'all', folder: '', openBlock: null, view: 'ship', layout: 'groups' };
  var ADDR = { type: 'all', view: 'ship', layout: 'groups', status: '', owner: '', show: 'all', q: '' };   /* QA G F8: what the address carries (the default of each is left out) */   /* P9-B: view = ship | parts, layout = groups | list */

  /* ======================= thumbnails ======================= */
  function nodeText(doc, type) { var out = ''; if (MC.studio && MC.studio.model) MC.studio.model.walk(doc, function (n) { if (!out && n.type === type) out = MC.studio.model.plain(n.props.html || n.props.label || ''); }); return out; }
  function Thumb(p) {
    var t = p.thumb || {}, it = p.item;
    if (t.kind === 'design') {
      var d = t.design, f = d.fields || {}, k = d.kind;
      if (k === 'sms') return h`<span className="ch-th ch-th-sms"><span className="ch-phone"><span className="ch-th-bubble">${clip(f.text, 90) || 'Text'}</span></span></span>`;
      if (k === 'push') return h`<span className="ch-th ch-th-push"><span className="ch-phone"><span className="ch-th-notif"><b>${clip(f.title, 30) || 'Title'}</b><span>${clip(f.body, 60)}</span></span></span></span>`;
      if (k === 'social') return h`<span className="ch-th ch-th-social"><${Scene} imageId=${f.imageId} style=${{ width: '100%', flex: '1 1 auto', minHeight: 0, height: 'auto', objectFit: 'cover', borderRadius: 0 }} /><span className="ch-th-line">${clip(f.text, 48)}</span></span>`;
      if (k === 'ad-search') { var hs = (f.headlines || []).filter(function (x) { return x.text; }).slice(0, 2).map(function (x) { return x.text; }).join(' | '); return h`<span className="ch-th ch-th-serp"><span className="ch-th-ad">Ad</span><b>${clip(hs, 60) || 'Headlines'}</b><span>${clip(((f.descriptions || [])[0] || {}).text, 60)}</span></span>`; }
      if (k === 'ad-display') return h`<span className="ch-th ch-th-social"><${Scene} imageId=${f.imageId} style=${{ width: '100%', flex: '1 1 auto', minHeight: 0, height: 'auto', objectFit: 'cover', borderRadius: 0 }} /><span className="ch-th-line"><b>${clip(f.headline, 30)}</b></span></span>`;
      var tk = (d.tokens && d.tokens.colors) || {}, head = nodeText(d, 'heading') || nodeText(d, 'text'), btn = nodeText(d, 'button');
      return h`<span className="ch-th ch-th-doc" style=${{ background: tk.paper || '#fff' }}><span className="ch-th-band" style=${{ background: tk.brand || 'var(--moss)' }}></span><span className="ch-th-head" style=${{ color: tk.ink || 'var(--ink)' }}>${clip(head, 44) || M(d.kind)}</span>${btn ? h`<span className="ch-th-btn" style=${{ background: tk.brand || 'var(--moss)' }}>${clip(btn, 14)}</span>` : null}</span>`;
    }
    if (t.kind === 'message') return h`<span className="ch-th ch-th-msg">${t.imageId ? h`<${Scene} imageId=${t.imageId} style=${{ width: '100%', flex: '1 1 auto', minHeight: 0, height: 'auto', objectFit: 'cover', borderRadius: 0 }} />` : null}<span className="ch-th-line"><b>${clip(t.title, 46)}</b></span></span>`;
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
    else if (o.kind === 'registered' && it.pageSite && MC.studio && MC.studio.sitepage && MC.studio.sitepage.open && MC.studio.sitepage.open(it.id, 'pg1')) { /* P9-B: a landing page opens in the page studio */ }
    else if (o.kind === 'registered') { var t = MC.contentTypes && MC.contentTypes.get(o.type); if (t && typeof t.open === 'function') { try { t.open(it); } catch (e) { /* the owning area reports its own errors */ } } }
  }
  var OPEN_LABEL = { message: 'Open', design: 'Design', page: 'Open', block: 'Where it is used', image: 'Open', registered: 'Open' };

  /* ======================= Library ======================= */
  /* P9-B (N-4): the default view is "Things you ship": messages grouped by campaign with their versions folded inside, then sites, pages, forms and
     designs. Blocks and images are Parts, one click away. List is a flat table with columns. New opens as a drawer (content.js). */
  function Library(p) {
    var st = React.useState(0), bump = st[1];
    var w = useSel(function (x) { return x; }), rl = role();
    var BK = MC.bulk, bsel = BK ? BK.useSelection('content') : null, bshow = BK ? BK.useShowArchived('content') : [false, function () {}];
    var VS = MC.savedViews;
    /* QA G F8: the Library's type, view, layout, filters and search are part of the address (#content?type=sms&layout=list), so a copied link, reload, Back and Forward keep them */
    var fc = MC.hooks.useUi ? (MC.hooks.useUi(function (u) { return u.focus && u.focus.content; }) || {}) : {};
    function set(patch) {
      Object.assign(memo, patch);
      if ('type' in patch && p.onType) { try { p.onType(patch.type); } catch (e) { /* the parent only mirrors it */ } }   /* QA round: the page keeps the same type, so it never pushes the old one back */
      var fp = {}; Object.keys(patch).forEach(function (k) { if (k in ADDR) fp[k] = patch[k] === ADDR[k] || patch[k] === '' || patch[k] === null || patch[k] === undefined ? null : patch[k]; });
      if (Object.keys(fp).length && MC.uiStore && MC.uiStore.setFocus) { try { MC.uiStore.setFocus('content', fp); } catch (e) { /* the address is a convenience */ } }
      bump(function (n) { return n + 1; });
    }
    React.useEffect(function () { if (p.type && p.type !== memo.type && !(p.type === 'all' && memo.view === 'parts')) set({ type: p.type, view: p.type === 'block' || p.type === 'image' ? 'parts' : 'ship' }); }, [p.type, p.typeKey]);
    var akey = Object.keys(ADDR).map(function (k) { return fc[k] == null ? '' : String(fc[k]); }).join('|');
    React.useEffect(function () {   // the address says how the Library looks: apply it when it differs (a link, a reload, Back, Forward)
      var patch = {}; Object.keys(ADDR).forEach(function (k) { var want = fc[k] == null || fc[k] === '' ? ADDR[k] : String(fc[k]); if (memo[k] !== want) patch[k] = want; });
      if (Object.keys(patch).length) { Object.assign(memo, patch); bump(function (n) { return n + 1; }); }
    }, [akey]);
    if (!w || !w.content) return h`<p className="ct-empty">Loading the library${ELL}</p>`;
    var LBr = MC.library, view = memo.view === 'parts' ? 'parts' : 'ship', layout = memo.layout === 'list' ? 'list' : 'groups';
    var every = LBr.items(w), shipAll = LBr.fold(every.filter(function (it) { return !LBr.isPart(it); })), partsAll = every.filter(LBr.isPart);
    var pool = view === 'parts' ? partsAll : shipAll, counts = LBr.counts(pool), folders = LBr.folders(w);
    var tot = MC.metrics && MC.metrics.messages ? MC.metrics.messages(w) : null;
    var f = { type: memo.type, q: memo.q, status: memo.status, owner: memo.owner, show: memo.show === 'recent' || memo.show === 'templates' ? memo.show : 'all', folder: memo.show.indexOf('fd-') === 0 ? memo.show : '' };
    var rows = LBr.filter(pool, f);
    var types = LBr.TYPES.filter(function (t) { return view === 'parts' ? (t.id === 'block' || t.id === 'image') : (t.id !== 'block' && t.id !== 'image' && (counts[t.id] > 0 || ['form', 'site', 'page', 'ad'].indexOf(t.id) >= 0 || (MC.contentTypes && MC.contentTypes.isRegistered(t.id)))); }).sort(function (a, b) { return a.order - b.order; });
    var typeInfo = memo.type !== 'all' ? LBr.type(memo.type) : null;
    var filtered = !!(memo.q || memo.status || memo.owner || memo.show !== 'all' || memo.type !== 'all');
    var groups = view === 'ship' && layout === 'groups' ? LBr.groups(w, rows) : null;
    var vstate = { q: memo.q || '', f: { type: memo.type === 'all' ? '' : memo.type, status: memo.status, owner: memo.owner, show: memo.show === 'all' ? '' : memo.show }, sort: null, cols: null };
    Object.keys(vstate.f).forEach(function (k) { if (!vstate.f[k]) delete vstate.f[k]; });
    var vspec = { list: 'content', fields: [{ key: 'type', label: 'Type', get: function (r) { return r.type; } }, { key: 'name', label: 'Name', get: function (r) { return r.name; } }, { key: 'status', label: 'Status', get: function (r) { return r.status; } }, { key: 'owner', label: 'Owner', get: function (r) { return r.owner; } }] };
    var vrows = rows.map(function (it) { return { type: LBr.label(it.type), name: it.name, status: it.status, owner: it.owner.label }; });
    function applyView(n) { var g = n.f || {}; set({ q: n.q || '', type: g.type || 'all', status: g.status || '', owner: g.owner || '', show: g.show || 'all' }); }
    function sel1(id, label, opts, val, on) {
      return h`<label className="ct-filter"><span>${label}</span><select id=${id} className="ct-select" value=${val} onChange=${function (e) { on(e.target.value); }}>${opts.map(function (o) { return h`<option key=${o[0]} value=${o[0]}>${o[1]}</option>`; })}</select></label>`;
    }
    var statusOpts = [['', 'Any status']].concat(LBr.statuses(pool).map(function (s) { return [s, s]; }));
    var ownerOpts = [['', 'Anyone']].concat(LBr.owners(pool).map(function (o) { return [o.id, o.label]; }));
    var showOpts = [['all', 'Everything'], ['recent', 'Recently saved'], ['templates', 'Templates']].concat(folders.map(function (fd) { return [fd.id, 'Folder: ' + fd.name]; }));
    var fs = React.useState(''), newFolder = fs[0], setNewFolder = fs[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    function addFolder() { var r = dispatch('p8b/folderAdd', { name: newFolder }); if (r.ok) { setNewFolder(''); setMsg(null); } else setMsg(r.error); }
    var nCamp = groups ? groups.filter(function (g) { return g.id !== 'none'; }).length : 0;
    var sentence = !every.length ? 'Nothing here yet. Press New to make something.'
      : view === 'parts' ? (filtered ? plural(rows.length, 'part') + ' of ' + pool.length + '. ' : '') + 'Open one to see where it is used.'
      : (filtered ? rows.length + ' of ' + pool.length + ' things you ship.' : (MC.library.summary(w).text || plural(rows.length, 'thing') + ' you ship.'));
    var old = LBr.oldLandingPages ? LBr.oldLandingPages(w) : [];
    function migrate() { var r = LBr.migrateLandingPages(); setMsg(r.errors.length ? r.errors.join(' ') : (r.moved === 1 ? 'The landing page is now a one-page site.' : r.moved + ' landing pages are now one-page sites.')); bump(function (n) { return n + 1; }); }
    function cardOf(it) { return layout === 'list' && view === 'ship' ? h`<${Row} key=${it.key} it=${it} w=${w} p=${p} rl=${rl} pick=${bsel} />` : h`<${Card} key=${it.key} it=${it} w=${w} p=${p} rl=${rl} folders=${folders} pick=${bsel} />`; }
    return h`<div className="ct-lib ch-lib">
      <div className="ch-views">
        <div className="ch-segs" role="radiogroup" aria-label="What to show">
          <${Seg} id="ch-view-ship" on=${view === 'ship'} onClick=${function () { set({ view: 'ship', type: 'all' }); }}>Things you ship <span className="ch-chip-n">${shipAll.length}</span><//>
          <${Seg} id="ch-view-parts" on=${view === 'parts'} onClick=${function () { set({ view: 'parts', type: 'all' }); }}>Parts <span className="ch-chip-n">${partsAll.length}</span><//></div>
        ${view === 'ship' ? h`<div className="ch-segs" role="radiogroup" aria-label="Layout">
          <${Seg} id="ch-layout-groups" on=${layout === 'groups'} onClick=${function () { set({ layout: 'groups' }); }}>By campaign<//>
          <${Seg} id="ch-layout-list" on=${layout === 'list'} onClick=${function () { set({ layout: 'list' }); }}>List<//></div>` : null}
      </div>
      <div className="ct-filters" role="search">
        <label className="ct-filter ct-filter-q"><span>Search</span><input id="ct-search" className="ct-input" type="search" placeholder="Names, words, status" value=${memo.q} onChange=${function (e) { set({ q: e.target.value }); }} /></label>
        ${MC.ui.Details ? h`<${MC.ui.Details} id="ch-more-filters" summary=${'More filters' + (memo.status || memo.owner || memo.show !== 'all' ? ' (in use)' : '')} open=${memo.status || memo.owner || memo.show !== 'all' ? true : null}><div className="ct-filters ch-filters-in">${sel1('ct-f-status', 'Status', statusOpts, memo.status, function (v) { set({ status: v }); })}${sel1('ct-f-owner', 'Owner', ownerOpts, memo.owner, function (v) { set({ owner: v }); })}${sel1('ct-f-show', 'Show', showOpts, memo.show, function (v) { set({ show: v }); })}</div><//>`
          : h`<div className="ct-filters">${sel1('ct-f-status', 'Status', statusOpts, memo.status, function (v) { set({ status: v }); })}${sel1('ct-f-owner', 'Owner', ownerOpts, memo.owner, function (v) { set({ owner: v }); })}${sel1('ct-f-show', 'Show', showOpts, memo.show, function (v) { set({ show: v }); })}</div>`}
      </div>
      <div className="ch-chips" role="radiogroup" aria-label="Type" id="ch-types">
        ${[{ id: 'all', label: 'All' }].concat(types).map(function (t) {
          var on = memo.type === t.id, n = t.id === 'all' ? counts.all : (counts[t.id] || 0);
          return h`<button key=${t.id} type="button" role="radio" aria-checked=${on ? 'true' : 'false'} id=${'ch-type-' + t.id} className=${cx('ch-chip', on && 'is-on')} onClick=${function () { set({ type: t.id }); }}>${t.label} <span className="ch-chip-n">${n}</span></button>`;
        })}
      </div>
      <p className=${'ct-count' + (!filtered && view === 'ship' ? ' hm-sr' : '')} id="ct-count" role="status" data-items=${rows.length}>${sentence}</p>
      ${old.length ? h`<p className="ct-meta ch-migrate" id="ch-migrate">${plural(old.length, 'older landing page')} ${old.length === 1 ? 'is' : 'are'} not a site yet. A landing page is a one-page site, so it opens in the same editor. <${Btn} size="sm" id="ch-migrate-go" disabled=${!rl.edit} onClick=${migrate}>Move to Sites<//></p>` : null}
      ${msg ? h`<p className="ct-warn" role="status" id="ch-lib-msg">${msg}</p>` : null}
      ${BK && MC.ui.BulkBar ? h`<${MC.ui.BulkBar} kind="content" ids=${bsel.ids} onClear=${bsel.clear} />` : null}
      ${!rows.length && typeInfo && memo.type !== 'all' && !memo.q && !memo.status && !memo.owner && memo.show === 'all' ? h`<div className="ct-empty" id="ch-type-unavailable"><p>No ${typeInfo.plural.toLowerCase()} yet. ${typeInfo.blurb}</p>${p.onNew ? h`<p className="ct-actions"><${Btn} size="sm" kind="primary" id="ch-type-new" disabled=${!rl.edit} onClick=${function () { p.onNew(typeInfo.id); }}>New ${typeInfo.label.toLowerCase()}<//></p>` : null}</div>` : null}
      ${groups ? h`<div className="ch-groups">${groups.map(function (g) {
        return h`<section key=${g.id} className="ch-group" aria-labelledby=${'ch-g-' + g.id}><h3 className="ch-group-h" id=${'ch-g-' + g.id}>${g.name} <span className="ch-group-n">${g.meta} ${DOT} ${plural(g.items.length, 'item')}</span></h3>
          <ul className="ch-grid" aria-label=${g.name + ' items'}>${g.items.map(cardOf)}</ul></section>`;
      })}</div>` : (layout === 'list' && view === 'ship' && rows.length ? h`<div className="ch-table" role="table" aria-label="Library items"><div className="ch-trow ch-thead" role="row"><span role="columnheader">Name</span><span role="columnheader">Type</span><span role="columnheader">Status</span><span role="columnheader">Owner</span><span role="columnheader">Changed</span><span role="columnheader"><span className="ct-sr">Open</span></span></div>
          <ul className="ch-grid is-list" aria-label="Library items">${rows.map(cardOf)}</ul></div>` : (rows.length ? h`<ul className="ch-grid" aria-label="Library items">${rows.map(cardOf)}</ul>` : null))}
      ${!rows.length && !(typeInfo && memo.type !== 'all' && !filtered) ? h`<p className="ct-empty">${filtered ? 'Nothing matches. Clear the search or a filter to see more.' : 'No content yet. Press New to make something.'}</p>` : null}
      <div className="ch-foot">
      ${BK && MC.ui.BulkBar ? h`<label className="bk-showarch"><input type="checkbox" id="ct-show-archived" checked=${bshow[0]} onChange=${function (e) { bshow[1](e.target.checked); }} /> Show archived</label>` : null}
      <${MC.ui.Details || 'details'} id="ch-folders" summary="Folders"><div className="ch-folder-row"><label className="ct-filter"><span>New folder</span><input id="ch-folder-name" className="ct-input" value=${newFolder} maxLength="40" onChange=${function (e) { setNewFolder(e.target.value); }} /></label><${Btn} size="sm" id="ch-folder-add" onClick=${addFolder} disabled=${!rl.edit || !newFolder.trim()}>Add folder<//></div>
        ${folders.length ? h`<ul className="ch-folder-list">${folders.map(function (fd) { return h`<li key=${fd.id}><button type="button" className="ct-link" onClick=${function () { set({ show: fd.id }); }}>${fd.name}</button><button type="button" className="ct-link" aria-label=${'Remove folder ' + fd.name} onClick=${function () { dispatch('p8b/folderRemove', { id: fd.id }); if (memo.show === fd.id) set({ show: 'all' }); }}>Remove</button></li>`; })}</ul>` : h`<p className="ct-meta">Folders hold designs. Move a design into one from its card.</p>`}<//>
      ${VS ? h`<${VS.Bar} list="content" spec=${vspec} rows=${vrows} shown=${vrows} state=${vstate} label="the library" noFilters=${true} fileName="content-library" onState=${applyView} />` : null}
      </div>
    </div>`;
  }

  function Seg(q) { return h`<button type="button" id=${q.id} role="radio" aria-checked=${q.on ? 'true' : 'false'} className=${cx('ch-seg', q.on && 'is-on')} onClick=${q.onClick}>${q.children}</button>`; }
  function Versions(p) {
    var it = p.it;
    if (!it.versions || !it.versions.length) return null;
    return h`<p className="ch-versions" aria-label="Versions of this message"><span className="ct-k">Versions</span> ${it.versions.map(function (v) { return h`<button key=${v.id} type="button" className="ct-link ch-ver" onClick=${function () { p.p.onOpenMessage(v.id); }}><b>${v.label}</b> ${v.angle}</button>`; })}</p>`;
  }

  /* One flat table row: name, type, status, owner, changed. */
  function Row(p) {
    var it = p.it, w = p.w, type = MC.library.type(it.type), label = it.kind === 'message' ? 'Message' : (type ? type.label : it.type);
    return h`<li className=${cx('ch-card', 'ch-row', 'is-' + it.kind)} data-type=${it.type} id=${'ch-item-' + it.key.replace(/[^a-zA-Z0-9_-]/g, '_')} role="row">
      <span className="ch-r-name" role="cell"><button type="button" className="ch-card-title" onClick=${function () { openItem(it, p.p); }}>${clip(it.name, 70)}</button><span className="ct-meta">${it.versions ? plural(it.versions.length, 'version') : clip(it.meta, 60)}</span></span>
      <span className="ch-r-c" role="cell" data-label="Type"><span className="ch-type">${label}</span></span>
      <span className="ch-r-c" role="cell" data-label="Status"><${Pill} tone=${it.tone}>${it.status}<//></span>
      <span className="ch-r-c" role="cell" data-label="Owner">${it.owner.label}</span>
      <span className="ch-r-c" role="cell" data-label="Changed">${it.updated !== null ? rel(w, it.updated) : DASH}</span>
      <span className="ch-r-c" role="cell"><button type="button" className="ct-link" onClick=${function () { openItem(it, p.p); }}>${OPEN_LABEL[it.kind] || 'Open'}<span className="ct-sr"> ${it.name}</span></button></span></li>`;
  }

  function agentMark(o, size) {   /* the agent's mark beside its name; a person gets a plain dot */
    var id = o && /^agent:/.test(o.id) ? o.id.replace(/^agent:/, '') : null;
    return id && MC.ui.AgentMark ? h`<${MC.ui.AgentMark} id=${id} size=${size || 14} />` : h`<span className="ch-you" aria-hidden="true"></span>`;
  }
  function Card(p) {
    var it = p.it, w = p.w, rl = p.rl, isDesign = it.kind === 'design', pick = p.pick && (it.kind === 'message' || it.kind === 'block') && !it.versions ? p.pick : null;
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
        <p className="ch-card-pills"><${Pill} tone=${it.tone}>${it.status}<//><span className="ch-type">${it.kind === 'message' ? 'Message' : label}</span>${it.template ? h`<${Pill} tone="agent">Template<//>` : null}</p>
        <p className="ct-meta ch-owner">${agentMark(it.owner, 14)}<span>${it.owner.label}${it.updated !== null ? ' ' + DOT + ' ' + rel(w, it.updated) : ''}</span></p>
        <${Versions} it=${it} p=${p} />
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
    { id: 'ad', label: 'Ad', note: 'A Google search ad or a Meta display ad.', kind: 'ad-search', alt: 'ad-display' }, { id: 'page', label: 'Landing page', note: 'A one-page site people land on from an email or an ad.', flow: 'page' },
    { id: 'site', label: 'Site', note: 'Several pages with one header and footer.', flow: 'registered' }, { id: 'form', label: 'Form', note: 'Collect sign-ups.', flow: 'registered' },
    { id: 'block', label: 'Block', note: 'A reusable headline, offer or button.', idp: 'ct-new-block', flow: 'block' }
  ];
  function starterFor(kind, tpl, w) {
    var CHs = MC.channels, M0 = MC.studio.model;
    if (CHs.isChannelKind(kind)) return tpl === 'blank' ? CHs.create(kind, w, {}, '') : CHs.fromTemplate(kind, tpl, w);
    if (tpl === 'blank') return M0.create(kind, M0.brandTokens(w), { name: '' });
    if (MC.studio.onsite && MC.studio.onsite.has(kind)) return MC.studio.onsite.starter(kind, tpl, w, { name: '' });   /* builders lane D: web and in-app starters */
    return MC.studio.starter(kind, M0.brandTokens(w), w, { name: '' });
  }
  /* G-1: the drafts come from the brief. Lane C may provide MC.studio.draftFromBrief(world, kind, brief) (brand voice, a picture from Assets, a link from the campaign);
     this is the fallback. Nothing a person must delete: no example.com, no "Write the offer" slots. When the brief has too little to write from, ask one question. */
  var KIND_ASK = { sms: 'What is the offer, and when does it end?', push: 'What is the offer, and when does it end?', social: 'What is the post about, and what should people do?', 'ad-search': 'What are you selling, and what is the offer?', 'ad-display': 'What are you selling, and what is the offer?', email: 'What is the offer, and who is it for?', inapp: 'What is the offer, and who is it for?', web: 'What is the offer, and who is it for?', page: 'What is the offer, and who is it for?' };
  function briefGap(kind, brief) { var n = str(brief).trim().split(/\s+/).filter(Boolean).length; return n < 4 ? (KIND_ASK[kind] || 'Say a little more about it.') : null; }
  function storeLink(w) { var u = w && w.workspace && (w.workspace.storeUrl || w.workspace.url); return u ? str(u).replace(/^https?:\/\//, '') : ''; }
  function briefDesign(kind, brief, w) {
    var CHs = MC.channels, M0 = MC.studio.model, d = null;
    if (MC.studio && typeof MC.studio.draftFromBrief === 'function') { try { d = MC.studio.draftFromBrief(w, kind, brief); } catch (e) { d = null; } if (d) return d; }
    if (CHs.isChannelKind(kind)) {
      d = CHs.draftFromBrief(w, kind, brief);
      if (d && d.fields) { var f = d.fields, link = storeLink(w), al = MC.assets && MC.assets.list ? MC.assets.list(w) : null, img = al ? (al.rows || al)[0] : null;
        ['link', 'deepLink', 'finalUrl'].forEach(function (k) { if (/example\.com/.test(str(f[k]))) f[k] = link ? 'https://' + link : ''; });
        if (str(f.text).indexOf('{link}') >= 0 && !f.link) f.text = str(f.text).replace(/\s*\{link\}/, '');
        if (kind === 'social' && !f.imageId && img && img.id) f.imageId = img.id; }
      return d;
    }
    d = MC.studio.starter(kind, M0.brandTokens(w), w, { name: clip(brief, 40) });
    var first = str(brief).split(/(?<=[.!?])\s+/)[0] || brief, rest = str(brief).slice(first.length).trim(), done = {};
    function esc(t) { return t.replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
    M0.walk(d, function (n) {
      if (n.type === 'heading' && !done.h) { done.h = 1; d = M0.update(d, n.id, { props: { html: esc(clip(first, 70)) } }); }
      else if (n.type === 'text' && !done.t && M0.plain(n.props.html).length > 20) { done.t = 1; if (rest) d = M0.update(d, n.id, { props: { html: esc(clip(rest, 200)) } }); }
    });
    return d;
  }
  function TplThumb(p) {   /* M-4: a thumbnail of the template itself, not just its name */
    var d = null; try { d = starterFor(p.kind, p.id, p.w); } catch (e) { d = null; }
    return h`<span className="ch-tile-pv" aria-hidden="true">${d ? h`<${Thumb} thumb=${{ kind: 'design', design: d }} item=${{}} />` : null}</span>`;
  }
  function NewPicker(p) {
    var w = useSel(function (x) { return x; }), rl = role();
    var s0 = React.useState(p.start ? 'gallery' : 'type'), step = s0[0], setStep = s0[1];
    var s1 = React.useState(p.start || null), pick = s1[0], setPick = s1[1];
    var s2 = React.useState(''), brief = s2[0], setBrief = s2[1];
    var s3 = React.useState(null), err = s3[0], setErr = s3[1];
    var s4 = React.useState(''), msgPick = s4[0], setMsgPick = s4[1];
    var s6 = React.useState(null), ask = s6[0], setAsk = s6[1];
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
    function fromBrief(kind) { if (!brief.trim()) { setErr('Say what it is for in a sentence.'); return; } var gap = briefGap(kind, brief); if (gap) { setErr(gap); return; } var d = briefDesign(kind, brief, w); if (!d) { setErr('That design could not be made.'); return; } open(d, kind); }
    function newLanding(intent) {
      if (!brief.trim() || briefGap('page', brief)) { setErr(KIND_ASK.page); return; }
      var LBr = MC.library, it = intent || LBr.landingIntent(brief);
      var SPx = MC.studio && MC.studio.sitepage && MC.studio.sitepage.newLandingPage;
      if (!it && !SPx) { setAsk(LBr.landingQuestion()); setErr(null); return; }   /* with the studio's creator the Designer asks inside the page; this is the fallback */
      var r = LBr.newLandingPage(brief, it);
      if (!r || !r.ok) { setErr((r && r.error) || 'The page could not be made.'); return; }
      p.onClose(); if (r.id && !r.opened) LBr.openSite(r.id);
    }
    var kind = entry && entry.kind, tpls = [], saved = [];
    if (entry && kind) {
      tpls = MC.channels.isChannelKind(kind) ? MC.channels.templatesFor(kind) : (MC.studio.onsite && MC.studio.onsite.has(kind) ? MC.studio.onsite.templatesFor(kind) : [{ id: 'starter', label: 'Starter', note: 'A layout to change, not a blank page.' }]);
      saved = MC.library.items(w).filter(function (it) { return it.template && it.designKind === kind; });
    }
    var adKinds = entry && entry.alt ? [entry.kind, entry.alt] : (kind ? [kind] : []);
    return h`<section className="ch-new" id="ch-new" aria-label="Make something new">
      <div className="ch-new-head"><h2 className="ct-h">${step === 'type' ? 'What do you want to make?' : (entry ? 'New ' + entry.label.toLowerCase() : 'New')}</h2>
        <span>${step === 'gallery' ? h`<button type="button" className="ct-link" id="ch-new-back" onClick=${function () { setStep('type'); setErr(null); }}>All types</button>` : null} <button type="button" className="ct-link" id="ch-new-close" onClick=${p.onClose}>Close</button></span></div>
      ${step === 'type' ? (MC.ui.CreatePicker && MC.create ? h`<div className="ch-shared-pick"><${MC.ui.CreatePicker} idp="ct" onPick=${function (t) { var e = PICK.filter(function (x) { return x.id === t.id; })[0]; if (e && t.group === 'Content') choose(e); else { p.onClose(); MC.create.open(t.id); } }} />
        <h3 className="ch-gal-h">More channels</h3><ul className="ch-tiles">${PICK.filter(function (e) { return !MC.create.typeOf(e.id); }).map(function (e) { return h`<li key=${e.id}><button type="button" id=${'ch-new-' + e.id} className="ch-tile" disabled=${!rl.edit} onClick=${function () { choose(e); }}><b>${e.label}</b><span>${e.note}</span></button></li>`; })}</ul></div>`
      : h`<ul className="ch-tiles">${PICK.map(function (e) {
        var reg = e.flow === 'registered', t = reg && MC.contentTypes && MC.contentTypes.get(e.id), off = reg && !(t && typeof t.create === 'function');
        return h`<li key=${e.id}><button type="button" id=${e.idp || ('ch-new-' + e.id)} className="ch-tile" disabled=${off || !rl.edit} onClick=${function () { choose(e); }}><b>${e.label}</b><span>${off ? 'Not set up in this workspace yet.' : e.note}</span></button></li>`;
      })}</ul>`) : null}
      ${step === 'gallery' && entry && entry.flow === 'page' ? h`<div className="ch-gallery" id="ch-page-flow">
        <div className="ch-field"><label htmlFor="ch-page-brief">What is the page for?</label><textarea id="ch-page-brief" className="sx-in ch-ta" rows="3" value=${brief} placeholder="e.g. Sign-ups for the free trail guide" onChange=${function (e) { setBrief(e.target.value); setAsk(null); }}></textarea>
          ${ask ? h`<div className="ch-ask" role="group" aria-labelledby="ch-ask-q"><p id="ch-ask-q"><b>${ask.text}</b></p><p className="ct-actions">${ask.choices.map(function (c) { return h`<${Btn} key=${c.id} size="sm" id=${'ch-ask-' + c.id} onClick=${function () { newLanding(c.id); }}>${c.label}<//>`; })}</p></div>`
            : h`<${Btn} size="sm" kind="primary" id="ch-page-go" disabled=${!rl.edit} onClick=${function () { newLanding(null); }}>Make the page<//>`}
          <p className="ct-meta">The Designer makes a one-page site from it and opens it to edit. It stays a draft until you publish it.</p></div></div>` : null}
      ${step === 'gallery' && entry && entry.flow === 'registered' ? h`<p className="ct-empty">${entry.label}s are not set up in this workspace yet. ${entry.note}</p>` : null}
      ${step === 'gallery' && entry && kind ? h`<div className="ch-gallery">
        ${adKinds.map(function (k) {
          var list = MC.channels.isChannelKind(k) ? MC.channels.templatesFor(k) : tpls;
          return h`<div key=${k} className="ch-gal-group"><h3 className="ch-gal-h">${k === 'ad-search' ? 'Google search ad' : (k === 'ad-display' ? 'Meta display ad' : 'Start from')}</h3>
            <ul className="ch-tiles">
              <li><button type="button" className="ch-tile ch-tile-th" id=${'ch-tpl-' + k + '-blank'} disabled=${!rl.edit} onClick=${function () { useTemplate(k, 'blank'); }}><span className="ch-tile-pv" aria-hidden="true"><span className="ch-th ch-th-blank"></span></span><b>Blank</b><span>Start empty.</span></button></li>
              ${list.map(function (t) { return h`<li key=${t.id}><button type="button" className="ch-tile ch-tile-th" id=${'ch-tpl-' + k + '-' + t.id} disabled=${!rl.edit} onClick=${function () { useTemplate(k, t.id); }}><${TplThumb} kind=${k} id=${t.id} w=${w} /><b>${t.label}</b><span>${t.note}</span></button></li>`; })}
              ${saved.filter(function (s) { return s.designKind === k; }).map(function (s) { return h`<li key=${s.id}><button type="button" className="ch-tile ch-tile-th" onClick=${function () { var d = JSON.parse(JSON.stringify(w.content.designs.byId[s.id])); delete d.id; delete d.attached; d.name = d.name + ' copy'; d.version = 0; open(d, k); }}><span className="ch-tile-pv" aria-hidden="true"><${Thumb} thumb=${s.thumb} item=${s} /></span><b>${s.name}</b><span>Your template.</span></button></li>`; })}
            </ul></div>`;
        })}
        <div className="ch-gal-group"><h3 className="ch-gal-h">Or describe it</h3>
          <label className="ct-filter" htmlFor="ch-brief"><span>What is it for?</span></label>
          <textarea id="ch-brief" className="sx-in ch-ta" rows="3" value=${brief} placeholder=${'e.g. 20% off winter layers this weekend, ends Sunday'} onChange=${function (e) { setBrief(e.target.value); }}></textarea>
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
  /* The per-channel rows of an adapt plan (read-only). Used by the panel under Compose and by the master-and-adapt view. */
  function AdaptRows(p) {
    var plan = p.plan;
    return h`<ul className="ch-adapt-list">${plan.items.map(function (i) {
      var s = STATUS[i.status] || STATUS.same;
      return h`<li key=${i.channel} className="ch-adapt-row" data-channel=${i.channel} data-status=${i.status}><div className="ch-adapt-h"><b>${i.label}</b><${Pill} tone=${s[1]}>${s[0]}<//>${i.needsBrand ? h`<${Pill} tone="warn">Needs brand approval<//>` : null}
        ${i.designId ? h`<button type="button" className="ct-link" onClick=${function () { openStudio({ designId: i.designId }); }}>Design</button>` : null}</div>
        ${i.changes.length && i.status !== 'same' ? h`<ul className="ch-adapt-ch">${i.changes.slice(0, 5).map(function (c, k) { return h`<li key=${k} className=${c.locked ? 'is-locked' : ''}><span className="ct-k">${c.label}</span> ${c.locked ? h`<span className="ct-muted">Locked by the brand kit; kept as it is. Proposed: ${clip(c.after, 70)}</span>` : (c.before ? h`<${Diff} a=${c.before} b=${c.after} />` : h`<span>${clip(c.after, 120)}</span>`)}</li>`; })}</ul>` : null}
        ${i.status === 'edited' ? h`<p className="ct-meta">The email already has a design, so it is left alone. Open it to update it.</p>` : null}</li>`;
    })}</ul>`;
  }
  function applyPlan(plan, onMsg, onUndo) {
    var w = world(), todo = plan.items.filter(function (i) { return i.design && (i.status === 'new' || i.status === 'changed'); });
    var payload = { messageId: plan.messageId, items: todo.map(function (i) { return { kind: i.kind, designId: i.designId, design: i.design }; }) };
    var C = MC.catalog, def = C && C.get && C.get('p8b/adaptApply'), inv = def ? def.inverse(w, payload) : [];
    var r = dispatch('p8b/adaptApply', payload);
    if (!r.ok) { onMsg({ tone: 'crit', text: r.error }); return false; }
    onUndo(C && C.substituteCreated ? C.substituteCreated(inv, r.created || []) : inv); onMsg({ tone: 'good', text: plural(todo.length, 'channel version') + ' updated in one step.' });
    return true;
  }
  function AdaptPanel(p) {
    var w = useSel(function (x) { return x; }), rl = role(), us = React.useState(null), undo = us[0], setUndo = us[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    if (!w || !MC.channels) return null;
    var plan = MC.channels.adaptPlan(w, p.messageId, { brandApproved: false });
    if (!plan) return null;
    var todo = plan.items.filter(function (i) { return i.design && (i.status === 'new' || i.status === 'changed'); });
    function apply() { applyPlan(plan, setMsg, setUndo); }
    function undoIt() { (undo || []).forEach(function (a) { dispatch(a.type, a.payload); }); setUndo(null); setMsg({ tone: 'good', text: 'Undone. Every channel version is as it was.' }); }
    return h`<section className="ch-adapt" id="ch-adapt" aria-label="Adapt to every channel">
      <h3 className="ct-h">Every channel</h3>
      <p className="ct-meta" id="ch-adapt-sentence">${todo.length ? plural(todo.length, 'channel version') + (todo.length === 1 ? ' is' : ' are') + ' ready to make or update from this message, each inside its channel’s limits.' : 'Every channel version matches this message.'}</p>
      <${AdaptRows} plan=${plan} />
      <p className="ct-actions"><${Btn} kind="primary" size="sm" id="ch-adapt-apply" disabled=${!todo.length || !rl.edit} onClick=${apply}>Apply all (${todo.length})<//>${undo ? h`<${Btn} kind="secondary" size="sm" id="ch-adapt-undo" onClick=${undoIt}>Undo<//>` : null}</p>
      ${msg ? h`<p className=${cx('ct-meta', msg.tone === 'crit' && 'ct-warn')} role=${msg.tone === 'crit' ? 'alert' : 'status'} id="ch-adapt-msg">${msg.text}</p>` : null}
    </section>`;
  }

  /* ======================= Master and adapt (M-2) ======================= */
  /* One master, a Versions rail. Edit the master once; each version shows what it inherits, what it words itself, and the exact diff the edit would make,
     before anything is saved. "Save and update every version" saves the master and makes the channel designs in one step. A/B/C are versions of one message. */
  var ACHANNELS = [['email', 'Email'], ['sms', 'SMS'], ['push', 'Push'], ['social', 'Social'], ['web', 'Web pop-up']];
  var FIELD_BY_CH = { email: ['subject', 'preheader', 'headline', 'body', 'cta'], sms: ['sms'], push: ['pushTitle', 'pushBody'], social: ['socialHeadline', 'socialText'], web: ['socialHeadline', 'socialText', 'cta'] };
  var FIELD_NAME = { subject: 'Subject', preheader: 'Preheader', headline: 'Headline', body: 'Body', cta: 'Button', sms: 'Text', pushTitle: 'Title', pushBody: 'Body', socialHeadline: 'Headline', socialText: 'Post text' };
  var MASTER_SLOTS = [['headline', 'Headline', 2], ['body', 'Body', 4], ['offer', 'Offer', 2], ['cta', 'Button', 1]];
  var adaptDraft = {};   // messageId -> { slot: text }
  function blockText(b) { var v = b && b.value; return b && b.kind === 'offer' ? (v && typeof v === 'object' ? str(v.text) : str(v)) : (typeof v === 'string' ? v : ''); }
  function draftWorldOf(w, m, draft) {
    var c = w.content, byId = Object.assign({}, c.blocks.byId), any = false;
    Object.keys(draft).forEach(function (slot) {
      var id = m.slots && m.slots[slot], b = id && byId[id];
      if (b && draft[slot] !== blockText(b)) { byId[id] = Object.assign({}, b, { value: b.kind === 'offer' ? Object.assign({}, b.value, { text: draft[slot] }) : draft[slot] }); any = true; }
    });
    return any ? Object.assign({}, w, { content: Object.assign({}, c, { blocks: { byId: byId, order: c.blocks.order } }) }) : w;
  }
  function renderOf(w, id, ch) { try { var r = MC.content.render(w, id, ch, {}); return r && !r.error ? (r.fields || {}) : {}; } catch (e) { return {}; } }
  function AdaptView(p) {
    var st = React.useState(0), bump = st[1], w = useSel(function (x) { return x; }), rl = role();
    var us = React.useState(null), undo = us[0], setUndo = us[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var K = MC.content;
    if (!w || !w.content || !K || !MC.channels) return h`<p className="ct-empty">Loading${ELL}</p>`;
    var m = K.message(w, p.messageId);
    if (!m) return h`<p className="ct-empty">That message no longer exists. Pick another from the library.</p>`;
    var draft = adaptDraft[m.id] || {}, dw = draftWorldOf(w, m, draft), dirty = dw !== w;
    var mm = SET.exec(m.name), siblings = mm ? K.messages(w).filter(function (x) { var q = SET.exec(x.name); return q && q[1] === mm[1] && !x.archived; }) : [m];
    var title = mm && siblings.length > 1 ? mm[1] : m.name;
    function edit(slot, text) { var n = Object.assign({}, adaptDraft[m.id] || {}); var id = m.slots[slot], b = id && K.block(w, id); if (b && text === blockText(b)) delete n[slot]; else n[slot] = text; adaptDraft[m.id] = n; bump(function (x) { return x + 1; }); }
    function discard() { delete adaptDraft[m.id]; bump(function (x) { return x + 1; }); }
    var plan = MC.channels.adaptPlan(dirty ? dw : w, m.id, { brandApproved: false });
    var todo = plan ? plan.items.filter(function (i) { return i.design && (i.status === 'new' || i.status === 'changed'); }) : [];
    var rows = ACHANNELS.map(function (c) {
      var a = renderOf(w, m.id, c[0]), b = renderOf(dw, m.id, c[0]), ov = (m.channelOverrides && m.channelOverrides[c[0]]) || {}, own = Object.keys(ov).filter(function (k) { return ov[k]; });
      var diffs = (FIELD_BY_CH[c[0]] || []).filter(function (f) { return str(a[f]) !== str(b[f]); }).map(function (f) { return { f: f, a: str(a[f]), b: str(b[f]) }; });
      return { ch: c[0], label: c[1], own: own, diffs: diffs, text: str(b[(FIELD_BY_CH[c[0]] || ['subject'])[0]]) };
    });
    var nChanged = rows.filter(function (r) { return r.diffs.length; }).length;
    function saveAll() {
      var errs = [];
      Object.keys(draft).forEach(function (slot) { var id = m.slots[slot], b = id && K.block(world(), id); if (!b) return; var value = b.kind === 'offer' ? Object.assign({}, b.value, { text: draft[slot] }) : draft[slot]; var r = dispatch('block/update', { id: b.id, value: value, note: 'Edited once in master and adapt' }); if (!r.ok) errs.push(r.error); });
      if (errs.length) { setMsg({ tone: 'crit', text: errs[0] }); return; }
      delete adaptDraft[m.id];
      var plan2 = MC.channels.adaptPlan(world(), m.id, { brandApproved: false });
      if (plan2 && plan2.items.some(function (i) { return i.design && (i.status === 'new' || i.status === 'changed'); })) { if (applyPlan(plan2, setMsg, setUndo)) bump(function (x) { return x + 1; }); }
      else { setMsg({ tone: 'good', text: 'Saved. Every version already matches.' }); bump(function (x) { return x + 1; }); }
    }
    function undoIt() { (undo || []).forEach(function (a) { dispatch(a.type, a.payload); }); setUndo(null); setMsg({ tone: 'good', text: 'The channel versions are as they were. The master edit stays in its history.' }); }
    return h`<div className="ch-ma" id="ch-ma">
      <nav className="ch-crumbs" aria-label="Where you are"><button type="button" className="ct-link" id="ch-crumb-lib" onClick=${p.onBack}>Content</button><span aria-hidden="true">/</span><button type="button" className="ct-link" onClick=${p.onBack}>Library</button><span aria-hidden="true">/</span><span aria-current="page">${title}</span></nav>
      <header className="ch-ma-head"><div><h2 className="ct-msgname" id="ch-ma-title">${title}</h2>
        <p className="ct-meta" id="ch-ma-sentence">${dirty ? (nChanged ? 'Your edit changes ' + plural(nChanged, 'message version') + (todo.length ? ' and ' + plural(todo.length, 'channel design') : '') + '. Nothing is saved until you press Save.' : 'Your edit does not change any version yet.') : 'Edit the master once. Each channel version below inherits it unless it has its own words.'}</p></div>
        <p className="ct-actions"><button type="button" className="ct-link" id="ch-ma-compose" onClick=${function () { p.onOpenMessage(m.id); }}>Review, comments and publish</button></p></header>
      ${siblings.length > 1 ? h`<div className="ch-segs" role="tablist" aria-label="Versions of this message">${siblings.map(function (x) { var q = SET.exec(x.name); return h`<button key=${x.id} type="button" role="tab" aria-selected=${x.id === m.id ? 'true' : 'false'} id=${'ch-ma-v-' + x.id} className=${cx('ch-seg', x.id === m.id && 'is-on')} onClick=${function () { p.onAdapt(x.id); }}><b>${q ? q[3] : ''}</b> ${q ? q[2] : x.name}</button>`; })}</div>` : null}
      <div className="ch-ma-grid">
        <section className="ch-ma-master" aria-label="The master"><h3 className="ct-h">Master</h3>
          ${MASTER_SLOTS.filter(function (s) { return m.slots && m.slots[s[0]]; }).map(function (s) {
            var b = K.block(w, m.slots[s[0]]), cur = draft[s[0]] !== undefined ? draft[s[0]] : blockText(b), used = K.usedCount ? K.usedCount(w, b.id) : 1;
            return h`<div key=${s[0]} className=${cx('ct-slot', draft[s[0]] !== undefined && 'is-dirty')}><label htmlFor=${'ch-ma-f-' + s[0]} className="ct-k">${s[1]}</label>
              <textarea id=${'ch-ma-f-' + s[0]} className="ct-ta" rows=${s[2]} maxLength=${s[0] === 'body' ? 600 : 160} value=${cur} disabled=${!rl.edit} onChange=${function (e) { edit(s[0], e.target.value); }}></textarea>
              ${used > 1 ? h`<p className="ct-meta">Also used in ${plural(used - 1, 'other place')}. Saving changes it everywhere.</p>` : null}</div>`;
          })}
          <p className="ct-actions"><${Btn} kind="primary" id="ch-ma-save" disabled=${!dirty || !rl.edit} onClick=${saveAll}>${dirty ? 'Save and update every version' + (todo.length ? ' (' + todo.length + ' designs)' : '') : 'Save and update every version'}<//>
            ${dirty ? h`<${Btn} kind="ghost" id="ch-ma-discard" onClick=${discard}>Discard<//>` : null}${undo ? h`<${Btn} kind="secondary" id="ch-ma-undo" onClick=${undoIt}>Undo the channel versions<//>` : null}</p>
          ${msg ? h`<p className=${cx('ct-meta', msg.tone === 'crit' && 'ct-warn')} role=${msg.tone === 'crit' ? 'alert' : 'status'} id="ch-ma-msg">${msg.text}</p>` : null}
        </section>
        <section className="ch-ma-vers" aria-label="Versions" id="ch-ma-versions"><h3 className="ct-h">Versions</h3>
          <ul className="ch-ma-list">${rows.map(function (r) {
            return h`<li key=${r.ch} className=${cx('ch-ma-row', r.diffs.length && 'is-changing')} data-channel=${r.ch} data-changes=${r.diffs.length}>
              <div className="ch-adapt-h"><b>${r.label}</b>${r.diffs.length ? h`<${Pill} tone="warn">Will change<//>` : h`<${Pill} tone="good">Up to date<//>`}
                ${r.own.length ? h`<${Pill} tone="neutral">Own words: ${r.own.join(', ')}<//>` : h`<${Pill} tone="neutral">Inherits everything<//>`}</div>
              ${r.diffs.length ? h`<ul className="ch-adapt-ch">${r.diffs.map(function (d) { return h`<li key=${d.f}><span className="ct-k">${FIELD_NAME[d.f] || d.f}</span> <${Diff} a=${d.a} b=${d.b} /></li>`; })}</ul>` : h`<p className="ct-meta">${clip(r.text, 110)}</p>`}</li>`;
          })}</ul>
          <h3 className="ct-h">Designs made from it</h3>
          ${plan ? h`<p className="ct-meta" id="ch-adapt-sentence">${todo.length ? plural(todo.length, 'design') + (dirty ? ' would be ' : ' are ') + 'made or updated, each inside its channel’s limits.' : 'Every channel design matches this message.'}</p><${AdaptRows} plan=${plan} />` : null}
          ${!dirty && todo.length ? h`<p className="ct-actions"><${Btn} kind="secondary" size="sm" id="ch-adapt-apply" disabled=${!rl.edit} onClick=${function () { if (applyPlan(plan, setMsg, setUndo)) bump(function (x) { return x + 1; }); }}>Apply all (${todo.length})<//></p>` : null}
        </section>
      </div></div>`;
  }
  var SET = /^(.+?):\s*(.+?)\s*\(([A-Z])\)$/;

  /* ======================= Brand kit v2 ======================= */
  /* S-3: an asset picker with thumbnails (not a native select). Also exported as MC.views.assetPicker for the studio. */
  function AssetPicker(p) {
    var st = React.useState(false), open = st[0], setOpen = st[1], w = world(), al = w && MC.assets && MC.assets.list ? MC.assets.list(w) : [], imgs = (al && al.rows) || al || [];
    var cur = imgs.filter(function (r) { return r.id === p.value; })[0];
    return h`<div className="ch-ap"><span className="ct-k">${p.label}</span>
      <button type="button" className="ch-ap-btn" id=${p.id} aria-expanded=${open ? 'true' : 'false'} disabled=${p.disabled} onClick=${function () { setOpen(!open); }}>${cur ? h`<span className="ch-ap-th"><${Scene} imageId=${cur.id} title=${cur.alt || cur.name || ''} style=${{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 0 }} /></span>` : null}<span>${cur ? (cur.name || cur.id) : 'None. Choose a picture'}</span></button>
      ${open ? h`<ul className="ch-ap-grid" role="listbox" aria-label=${p.label}>
        <li><button type="button" role="option" aria-selected=${!p.value ? 'true' : 'false'} className="ch-ap-opt" onClick=${function () { p.onChange(''); setOpen(false); }}><span className="ch-ap-th"></span><span>None</span></button></li>
        ${imgs.map(function (r) { return h`<li key=${r.id}><button type="button" role="option" aria-selected=${r.id === p.value ? 'true' : 'false'} className=${cx('ch-ap-opt', r.id === p.value && 'is-on')} onClick=${function () { p.onChange(r.id); setOpen(false); }}><span className="ch-ap-th"><${Scene} imageId=${r.id} title=${r.alt || r.name || ''} style=${{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 0 }} /></span><span>${clip(r.name || r.alt || r.id, 28)}</span></button></li>`; })}</ul>` : null}</div>`;
  }
  function StudioBrand() {   /* M-4b: the studio reads these from the brand book; edit them there, not in the inspector */
    var w = world(), M0 = MC.studio && MC.studio.model, t = w && M0 && M0.brandTokens ? M0.brandTokens(w) : null;
    if (!t) return null;
    var cols = t.colors || {}, fonts = t.fonts || {};
    var fl = Object.keys(fonts).map(function (k) { return k + ': ' + str(fonts[k]).split(',')[0]; });
    return h`<div className="ch-kit-studio" id="ch-kit-studio"><h3 className="ct-h">What the studio takes from the brand book</h3>
      <p className="ct-meta">Colours${fl.length ? ' and fonts' : ''} in every design start from the brand book above. Change them there and the studio follows; a design that picks its own colour is flagged as off brand.</p>
      <ul className="ch-swatches">${Object.keys(cols).slice(0, 8).map(function (k) { return h`<li key=${k}><span className="ch-sw" style=${{ background: cols[k] }}></span>${k} <span className="ct-meta">${cols[k]}</span></li>`; })}</ul>
      ${fl.length ? h`<p className="ct-meta">${fl.join(' · ')}</p>` : null}</div>`;
  }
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
      <${D} id="ch-kit-legal" summary="Legal footers per region">${Object.keys(d.legal).map(function (rg) { return h`<div className="ch-voice" key=${rg}><label htmlFor=${'ch-legal-' + rg}>Footer for ${rg}</label><textarea id=${'ch-legal-' + rg} className="sx-in ch-ta" rows="2" value=${d.legal[rg]} disabled=${!rl.brand} onChange=${function (e) { upd(['legal', rg], e.target.value); }}></textarea></div>`; })}<//>
      <${D} id="ch-kit-logos" summary="Logos and image style"><div className="ch-voice">${['light', 'dark', 'mark'].map(function (k) { return h`<${AssetPicker} key=${k} id=${'ch-logo-' + k} label=${'Logo: ' + (k === 'mark' ? 'mark only' : k + ' background')} value=${d.logos[k] || ''} disabled=${!rl.brand} onChange=${function (v) { upd(['logos', k], v); }} />`; })}
        <label htmlFor="ch-kit-notes">Image style notes</label><textarea id="ch-kit-notes" className="sx-in ch-ta" rows="2" value=${d.imageNotes || ''} disabled=${!rl.brand} onChange=${function (e) { upd(['imageNotes'], e.target.value); }}></textarea></div><//>
      <${StudioBrand} />
      <p className="ct-actions"><${Btn} kind="primary" size="sm" id="ch-kit-save" disabled=${!rl.brand || !draft} onClick=${save}>Save the kit<//></p>
      ${msg ? h`<p className=${cx('ct-meta', msg.tone === 'crit' && 'ct-warn')} role="status" id="ch-kit-msg">${msg.text}</p>` : null}
    </section>`;
  }

  MC.views.assetPicker = AssetPicker;
  Library.NewPicker = NewPicker; Library.AdaptPanel = AdaptPanel; Library.AdaptView = AdaptView; Library.KitPanel = KitPanel; Library.memo = memo;
  MC.views.contentHub = Library;
})();
