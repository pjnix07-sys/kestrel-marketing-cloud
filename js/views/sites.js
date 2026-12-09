/* Marketing Cloud - Sites (P8-E): MC.views.sites, the Sites page that lives in Content (a Library type, no rail item).
   One plain sentence and one primary action (New site). A site opens on five tabs: Pages (the tree, and each page's sections, search and share details,
   phone and tablet layout), Shared (header, footer and components with variants), Collections (the catalogue and your own lists), Publish (checks,
   preview link, publish, schedule, versions, address) and Results (visits, sources, page tests). Redirects and the sitemap sit under Details.
   Every change is a logged catalog action (site/*). The sample workspace shows sample visits (labelled); a real workspace reads the server. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var DOT = '·', ELL = '…';
  function h() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function SS() { return MC.sites; }
  function world() { return MC.store.getState(); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } }
  function Btn(p) { var B = MC.ui && MC.ui.Button; return B ? h`<${B} ...${p}>${p.children}<//>` : h`<button type="button" onClick=${p.onClick} disabled=${p.disabled}>${p.children}</button>`; }
  function Pill(p) { var C = MC.ui && MC.ui.StatusPill; return C ? h`<${C} tone=${p.tone}>${p.children}<//>` : h`<span>${p.children}</span>`; }
  function isReal(w) { return !!(w && w.meta && w.meta.real); }
  function Inp(p) {
    var React = R(), st = React.useState(p.value === null || p.value === undefined ? '' : String(p.value)), v = st[0], set = st[1];
    React.useEffect(function () { set(p.value === null || p.value === undefined ? '' : String(p.value)); }, [p.value]);
    return h`<label className="sx-f"><span>${p.label}</span>${p.area ? h`<textarea className="sx-in" rows=${p.rows || 3} value=${v} maxLength=${p.max} onChange=${function (e) { set(e.target.value); if (p.live) p.onChange(e.target.value); }} onBlur=${function () { if (!p.live && v !== String(p.value === null || p.value === undefined ? '' : p.value)) p.onChange(v); }}></textarea>`
      : h`<input className="sx-in" type=${p.type || 'text'} value=${v} maxLength=${p.max} placeholder=${p.placeholder} onChange=${function (e) { set(e.target.value); if (p.live) p.onChange(e.target.value); }} onBlur=${function () { if (!p.live && v !== String(p.value === null || p.value === undefined ? '' : p.value)) p.onChange(v); }} />`}${p.hint ? h`<span className="sx-hint">${p.hint}</span>` : null}</label>`;
  }
  function Sel(p) { return h`<label className="sx-f"><span>${p.label}</span><select className="sx-in" value=${p.value === null || p.value === undefined ? '' : p.value} onChange=${function (e) { p.onChange(e.target.value); }}>${p.options.map(function (o) { return h`<option key=${o[0]} value=${o[0]}>${o[1]}</option>`; })}</select></label>`; }
  function Chk(p) { return h`<label className="sx-opt"><input type="checkbox" checked=${!!p.value} onChange=${function (e) { p.onChange(e.target.checked); }} /> <span>${p.label}</span></label>`; }
  function Msg(p) { return p.text ? h`<p className=${p.ok ? 'sx-ok-line' : 'sx-err'} role=${p.ok ? 'status' : 'alert'}>${p.text}</p>` : null; }

  var memo = { sel: null, tab: 'pages', creating: false, brief: '', page: null, panel: 'sections', device: 'desktop', _newSeen: false, _focusSeen: null };
  function origin(w) { var u = SS().publicUrl(w, null) || ''; return u; }
  function hostOf(w, site) { var u = SS().publicUrl(w, site) || ''; return u.replace(/^https?:\/\//, '').replace(/\/+$/, ''); }
  function who(by) { if (!by || by === 'user') return 'You'; var a = String(by).replace(/^agent:/, ''); return (MC.team && MC.team.name && MC.team.name(a)) || 'An agent'; }
  function ago(w, tick) { if (typeof tick !== 'number') return ''; var d = Math.floor(((w.meta.tick) - tick) / 24); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; }

  /* ---------------- what a visitor sees, drawn from the sections (not the server's HTML) ---------------- */
  function itemsOfList(w, site, b) {
    var c = (site.collections || []).filter(function (x) { return x.id === b.collection; })[0]; if (!c) return [];
    var pf = c.fields.filter(function (f) { return f.type === 'price'; })[0];
    return SS().items(w, site, c).filter(function (i) { return i.status === 'live'; }).slice(0, b.max || 6).map(function (i) { return { name: String(i.values[c.fields[0].id] || i.slug), price: pf ? i.values[pf.id] : null }; });
  }
  function PreviewBlock(p) {
    var b = p.block, w = p.w, site = p.site, comp;
    if (b.type === 'hero') return h`<section className="pv-sec"><h2 className="pv-h1">${b.headline}</h2>${b.sub ? h`<p>${b.sub}</p>` : null}${b.cta && b.cta.label ? h`<span className="pv-btn">${b.cta.label}</span>` : null}</section>`;
    if (b.type === 'products' || b.type === 'list') {
      var items = b.type === 'list' ? itemsOfList(w, site, b) : b.items;
      return h`<section className="pv-sec">${b.title ? h`<h2>${b.title}</h2>` : null}<ul className="pv-grid" style=${p.cols ? { gridTemplateColumns: 'repeat(' + p.cols + ', minmax(0, 1fr))' } : null}>${items.map(function (i, k) { return h`<li key=${k}><strong>${i.name}</strong>${typeof i.price === 'number' ? h`<span>${'$' + i.price.toFixed(2)}</span>` : null}</li>`; })}</ul>${b.type === 'list' && !items.length ? h`<p className="sx-meta">No approved items in this collection yet.</p>` : null}</section>`;
    }
    if (b.type === 'offer') return h`<section className="pv-sec"><div className="pv-offer"><strong>${b.text}</strong>${b.code ? h`<span>Use code ${b.code}</span>` : null}</div></section>`;
    if (b.type === 'faq') return h`<section className="pv-sec">${b.title ? h`<h2>${b.title}</h2>` : null}<dl>${b.items.map(function (i, k) { return h`<div key=${k}><dt>${i.q}</dt><dd>${i.a}</dd></div>`; })}</dl></section>`;
    if (b.type === 'form') return h`<section className="pv-sec">${b.title ? h`<h2>${b.title}</h2>` : null}<div className="pv-form">A form: ${b.slug}. Visitors see it here.</div></section>`;
    if (b.type === 'component') {
      comp = (site.components || []).filter(function (c) { return c.id === b.componentId; })[0]; if (!comp) return null;
      var v = (comp.variants || []).filter(function (x) { return x.id === b.variant; })[0] || comp.variants[0];
      return h`<section className=${'pv-sec pv-cmp pv-cmp-' + (v ? v.style : 'primary')}><h2>${b.title || comp.title}</h2><p>${b.body || comp.body}</p><span className="pv-btn">${b.button || comp.button}</span></section>`;
    }
    return h`<section className="pv-sec"><p className="pv-sign">${b.text}</p></section>`;
  }
  function PagePreview(p) {
    var w = p.w, site = p.site, page = p.page, dev = p.device, bp = dev === 'desktop' ? {} : (page.bp && page.bp[dev]) || {};
    var hide = {}; (bp.hide || []).forEach(function (id) { hide[id] = 1; });
    var links = site.parts.header.links, foot = site.parts.footer;
    return h`<div className=${cx('pv', 'pv-' + dev, bp.small && 'pv-small')} role="group" aria-label=${'Preview of ' + page.title + ' on ' + dev}>
      <div className="pv-head"><strong>${site.parts.header.brand}</strong><span className="pv-nav">${links.map(function (l, i) { var t = l.pageId ? (SS().page(site, l.pageId) || {}).title : l.label; return h`<span key=${i}>${l.label || t}</span>`; })}</span></div>
      ${page.blocks.filter(function (b) { return !hide[b.id]; }).map(function (b) { return h`<${PreviewBlock} key=${b.id} block=${b} w=${w} site=${site} cols=${bp.columns || 0} />`; })}
      ${!page.blocks.length ? h`<section className="pv-sec"><p className="sx-meta">This page has no sections yet.</p></section>` : null}
      <div className="pv-foot">${foot.text}${foot.links.length ? h` ${DOT} ${foot.links.map(function (l) { return l.label; }).join(' ' + DOT + ' ')}` : null}</div></div>`;
  }

  /* ---------------- one page: sections ---------------- */
  var NEW = { hero: { type: 'hero', headline: 'A new headline', sub: '', cta: { label: '', href: '' } }, offer: { type: 'offer', text: 'Write the offer', code: '', ends: '' }, faq: { type: 'faq', title: 'Good to know', items: [{ q: 'A question', a: 'Its answer' }] },
    signoff: { type: 'signoff', text: 'Thank you.' } };
  function pageOptions(site, withEmpty) { var o = withEmpty ? [['', 'No link']] : []; SS().tree(site).forEach(function (e) { o.push([e.path, new Array(e.depth + 1).join('– ') + e.page.title + ' (' + e.path + ')']); }); return o; }
  function BlockEditor(p) {
    var b = p.block, w = p.w, site = p.site;
    function set(patch) { p.onChange(Object.assign({}, b, patch)); }
    function setCta(patch) { set({ cta: Object.assign({}, b.cta || {}, patch) }); }
    var lbl = SS().BLOCK_LABEL[b.type];
    var fx = h`<${Sel} label="Motion when it appears" value=${b.fx || ''} options=${SS().MOTION.map(function (m) { return [m, SS().MOTION_LABEL[m]]; })} onChange=${function (v) { set({ fx: v }); }} />`;
    var body = null;
    if (b.type === 'hero') body = h`<${Inp} label="Headline" value=${b.headline} max=${120} live onChange=${function (v) { set({ headline: v }); }} /><${Inp} label="Text under it" value=${b.sub} max=${300} area rows=${2} live onChange=${function (v) { set({ sub: v }); }} />
      <div className="sx-two"><${Inp} label="Button words" value=${(b.cta || {}).label} max=${30} live onChange=${function (v) { setCta({ label: v }); }} /><${Sel} label="Button goes to" value=${(b.cta || {}).href || ''} options=${pageOptions(site, true).concat((b.cta || {}).href && (b.cta.href.charAt(0) !== '/') ? [[b.cta.href, b.cta.href]] : [])} onChange=${function (v) { setCta({ href: v }); }} /></div>`;
    else if (b.type === 'offer') body = h`<${Inp} label="The offer" value=${b.text} max=${200} live onChange=${function (v) { set({ text: v }); }} /><div className="sx-two"><${Inp} label="Code (optional)" value=${b.code} max=${30} live onChange=${function (v) { set({ code: v }); }} /><${Inp} label="Ends (optional)" value=${b.ends} max=${40} live onChange=${function (v) { set({ ends: v }); }} /></div>`;
    else if (b.type === 'signoff') body = h`<${Inp} label="Sign-off" value=${b.text} max=${200} live onChange=${function (v) { set({ text: v }); }} />`;
    else if (b.type === 'faq') body = h`<${Inp} label="Heading" value=${b.title} max=${80} live onChange=${function (v) { set({ title: v }); }} />${b.items.map(function (it, i) { return h`<div className="sx-two" key=${i}><${Inp} label=${'Question ' + (i + 1)} value=${it.q} max=${120} live onChange=${function (v) { set({ items: b.items.map(function (x, k) { return k === i ? Object.assign({}, x, { q: v }) : x; }) }); }} /><${Inp} label=${'Answer ' + (i + 1)} value=${it.a} max=${400} live onChange=${function (v) { set({ items: b.items.map(function (x, k) { return k === i ? Object.assign({}, x, { a: v }) : x; }) }); }} /></div>`; })}
      <div className="sx-actions"><${Btn} size="sm" disabled=${b.items.length >= 8} onClick=${function () { set({ items: b.items.concat([{ q: 'Another question', a: 'Its answer' }]) }); }}>Add a question<//>${b.items.length > 1 ? h`<${Btn} size="sm" kind="ghost" onClick=${function () { set({ items: b.items.slice(0, -1) }); }}>Remove the last<//>` : null}</div>`;
    else if (b.type === 'products') body = h`<${Inp} label="Heading" value=${b.title} max=${80} live onChange=${function (v) { set({ title: v }); }} />${b.items.map(function (it, i) { return h`<div className="sx-two" key=${i}><${Inp} label=${'Product ' + (i + 1)} value=${it.name} max=${80} live onChange=${function (v) { set({ items: b.items.map(function (x, k) { return k === i ? Object.assign({}, x, { name: v }) : x; }) }); }} /><${Inp} label=${'Price ' + (i + 1)} type="number" value=${it.price} live onChange=${function (v) { set({ items: b.items.map(function (x, k) { return k === i ? Object.assign({}, x, { price: +v }) : x; }) }); }} /></div>`; })}`;
    else if (b.type === 'form') {
      var forms = MC.forms ? MC.forms.forms(w).filter(function (f) { return f.status === 'live'; }) : [];
      body = h`<${Sel} label="Form" value=${b.slug} options=${[['', 'Pick a form']].concat(forms.map(function (f) { return [f.slug, f.name]; }))} onChange=${function (v) { var f = forms.filter(function (x) { return x.slug === v; })[0]; set({ slug: v, formId: f ? f.id : '' }); }} /><${Inp} label="Heading" value=${b.title} max=${80} live onChange=${function (v) { set({ title: v }); }} />${!forms.length ? h`<p className="sx-meta">No live forms yet. Make and publish one in the Library first.</p>` : null}`;
    } else if (b.type === 'component') {
      var c = site.components.filter(function (x) { return x.id === b.componentId; })[0];
      body = h`<${Sel} label="Component" value=${b.componentId} options=${site.components.map(function (x) { return [x.id, x.name]; })} onChange=${function (v) { var nc = site.components.filter(function (x) { return x.id === v; })[0]; set({ componentId: v, variant: nc ? nc.variants[0].id : '' }); }} />
        ${c ? h`<${Sel} label="Variant" value=${b.variant} options=${c.variants.map(function (v) { return [v.id, v.name]; })} onChange=${function (v) { set({ variant: v }); }} />` : null}
        <${Inp} label=${'Heading (blank uses “' + (c ? c.title : '') + '”)'} value=${b.title} max=${80} live onChange=${function (v) { set({ title: v }); }} /><${Inp} label="Button words (blank uses the component’s)" value=${b.button} max=${30} live onChange=${function (v) { set({ button: v }); }} />`;
    } else if (b.type === 'list') body = h`<${Sel} label="Collection" value=${b.collection} options=${site.collections.map(function (x) { return [x.id, x.name]; })} onChange=${function (v) { set({ collection: v }); }} /><${Inp} label="Heading" value=${b.title} max=${80} live onChange=${function (v) { set({ title: v }); }} /><${Inp} label="Show up to" type="number" value=${b.max} live onChange=${function (v) { set({ max: +v }); }} />`;
    return h`<li className="sx-blk" aria-label=${lbl + ' section'}><div className="sx-blk-h"><strong>${lbl}</strong><span className="sx-blk-b">
      <${Btn} size="sm" kind="ghost" disabled=${p.first} aria-label=${'Move ' + lbl + ' section up'} onClick=${p.onUp}>Up<//><${Btn} size="sm" kind="ghost" disabled=${p.last} aria-label=${'Move ' + lbl + ' section down'} onClick=${p.onDown}>Down<//><${Btn} size="sm" kind="ghost" aria-label=${'Remove ' + lbl + ' section'} onClick=${p.onRemove}>Remove<//></span></div>${body}${fx}</li>`;
  }
  function Sections(p) {
    var React = R(), site = p.site, page = p.page, w = p.w, st = React.useState(null), draft = st[0], setDraft = st[1], ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    var blocks = draft || page.blocks, dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(page.blocks);
    React.useEffect(function () { setDraft(null); setMsg(''); }, [page.id, page.updatedTick]);
    function upd(i, nb) { var a = blocks.slice(); a[i] = nb; setDraft(a); }
    function mv(i, d) { var a = blocks.slice(), t = a[i]; a[i] = a[i + d]; a[i + d] = t; setDraft(a); }
    function add(t) { var b = NEW[t] ? clone(NEW[t]) : t === 'component' ? { type: 'component', componentId: (site.components[0] || {}).id, variant: ((site.components[0] || {}).variants || [{}])[0].id } : t === 'list' ? { type: 'list', collection: (site.collections[0] || {}).id, title: 'Our range', max: 6 } : t === 'form' ? { type: 'form', slug: '', formId: '', title: '' } : { type: 'products', title: 'Products', items: [{ name: 'A product', price: 10, href: '' }] }; setDraft(blocks.concat([b])); }
    function save() { var r = dispatch('site/pageUpdate', { id: site.id, pageId: page.id, patch: { blocks: blocks } }); if (r.ok) { setDraft(null); setMsg('Saved.'); } else setMsg(r.error); }
    var types = ['hero', 'products', 'list', 'offer', 'faq', 'form', 'component', 'signoff'].filter(function (t) { return (t !== 'component' || site.components.length) && (t !== 'list' || site.collections.length); });
    return h`<div className="sx-col">
      <ul className="sx-blks" aria-label=${'Sections of ' + page.title}>${blocks.map(function (b, i) { return h`<${BlockEditor} key=${b.id || ('n' + i)} block=${b} w=${w} site=${site} first=${i === 0} last=${i === blocks.length - 1} onChange=${function (nb) { upd(i, nb); }} onUp=${function () { mv(i, -1); }} onDown=${function () { mv(i, 1); }} onRemove=${function () { setDraft(blocks.filter(function (x, k) { return k !== i; })); }} />`; })}</ul>
      <div className="sx-actions" role="group" aria-label="Add a section">${types.map(function (t) { return h`<${Btn} key=${t} size="sm" disabled=${blocks.length >= 12} onClick=${function () { add(t); }}>${'Add ' + SS().BLOCK_LABEL[t].toLowerCase()}<//>`; })}</div>
      <div className="sx-actions"><${Btn} kind="primary" disabled=${!dirty} onClick=${save}>Save the sections<//>${dirty ? h`<${Btn} kind="ghost" onClick=${function () { setDraft(null); setMsg(''); }}>Discard<//>` : null}</div><${Msg} text=${msg} ok=${msg === 'Saved.'} /></div>`;
  }

  /* ---------------- one page: search and share ---------------- */
  function Search(p) {
    var site = p.site, page = p.page, w = p.w, React = R(), ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    var pv = SS().preview(site, page, hostOf(w, site));
    function save(patch) { var r = dispatch('site/pageUpdate', { id: site.id, pageId: page.id, patch: { seo: patch } }); setMsg(r.ok ? '' : r.error); }
    function slug(v) { var r = dispatch('site/pageUpdate', { id: site.id, pageId: page.id, patch: { slug: SS().slugify(v) } }); setMsg(r.ok ? 'Address changed.' : r.error); }
    var live = SS().effective(w, site).live;
    return h`<div className="sx-col">
      <${Inp} label="Search title" value=${page.seo.title} max=${120} placeholder=${page.title} hint=${pv.titleLen + ' characters. Search results cut it near 60.'} onChange=${function (v) { save({ title: v }); }} />
      <${Inp} label="Search description" area rows=${3} value=${page.seo.description} max=${300} hint=${pv.descLen + ' characters. 70 to 160 reads best.'} onChange=${function (v) { save({ description: v }); }} />
      ${site.homeId === page.id ? h`<p className="sx-meta">The home page is always at “/”.</p>` : h`<${Inp} label=${'Address under ' + (SS().pathOf(site, page.parent || '') && page.parent ? SS().pathOf(site, page.parent) : 'the site')} value=${page.slug} max=${60} hint=${live ? 'This page is live. If you change the address the old one redirects to the new one.' : 'Not live yet, so changing it is free.'} onChange=${slug} />`}
      <div className="sx-serp" role="group" aria-label="How it looks in search">
        <p className="sx-k">In a search result</p><p className="sx-serp-url">${pv.url}</p><p className="sx-serp-t">${pv.title || page.title}</p><p className="sx-serp-d">${pv.description || 'No description yet. Search engines will pick some text from the page.'}</p></div>
      <div className="sx-card" role="group" aria-label="How it looks when shared"><p className="sx-k">When shared</p><div className="sx-card-i">${pv.card.image ? 'Picture' : 'No picture yet'}</div><p className="sx-card-h">${pv.card.host}</p><p className="sx-card-t">${pv.card.title}</p><p className="sx-card-d">${pv.card.description}</p></div>
      <${MC.ui.Details} id="sx-seo-adv" summary="Hide from search, canonical address and share picture"><div className="sx-col">
        <${Chk} label="Keep this page out of search engines and the sitemap" value=${page.seo.noindex} onChange=${function (v) { save({ noindex: v }); }} />
        <${Inp} label="Canonical address (https, optional)" value=${page.seo.canonical} max=${300} onChange=${function (v) { save({ canonical: v }); }} />
        <${Inp} label="Share picture address (https, 1200 by 630 works best)" value=${page.seo.ogImage} max=${300} onChange=${function (v) { save({ ogImage: v }); }} />
        <${Chk} label="Leave this page out of the live site" value=${page.hidden} onChange=${function (v) { var r = dispatch('site/pageUpdate', { id: site.id, pageId: page.id, patch: { hidden: v } }); setMsg(r.ok ? '' : r.error); }} /></div><//>
      <${Msg} text=${msg} ok=${msg === 'Address changed.'} /></div>`;
  }

  /* ---------------- one page: phone and tablet ---------------- */
  function Devices(p) {
    var site = p.site, page = p.page, w = p.w, dev = memo.device, React = R(), ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    var bp = (page.bp && page.bp[dev]) || {};
    function save(next) { var all = Object.assign({}, page.bp || {}); if (Object.keys(next).length) all[dev] = next; else delete all[dev]; var r = dispatch('site/pageUpdate', { id: site.id, pageId: page.id, patch: { bp: all } }); setMsg(r.ok ? '' : r.error); }
    function toggleHide(id) { var hide = (bp.hide || []).slice(), i = hide.indexOf(id); if (i >= 0) hide.splice(i, 1); else hide.push(id); var n = Object.assign({}, bp, { hide: hide }); if (!hide.length) delete n.hide; save(n); }
    var grid = page.blocks.some(function (b) { return b.type === 'products' || b.type === 'list'; });
    return h`<div className="sx-col">
      <div className="sx-seg" role="group" aria-label="Screen size">${SS().DEVICES.map(function (d) { return h`<button key=${d} type="button" className=${cx('sx-segb', dev === d && 'is-on')} aria-pressed=${dev === d ? 'true' : 'false'} onClick=${function () { memo.device = d; p.again(); }}>${d === 'desktop' ? 'Desktop' : d === 'tablet' ? 'Tablet' : 'Phone'}</button>`; })}</div>
      ${dev === 'desktop' ? h`<p className="sx-meta">Desktop is the base layout. Tablet and phone start the same and only change where you say.</p>` : h`<fieldset className="sx-fs"><legend>${'Changes for ' + dev + ' only'}</legend>
        ${page.blocks.map(function (b) { return h`<${Chk} key=${b.id} label=${'Hide the ' + SS().BLOCK_LABEL[b.type].toLowerCase() + (b.headline ? ' “' + b.headline.slice(0, 30) + '”' : '')} value=${(bp.hide || []).indexOf(b.id) >= 0} onChange=${function () { toggleHide(b.id); }} />`; })}
        ${grid ? h`<${Sel} label="Product grid columns" value=${bp.columns || ''} options=${[['', 'Same as desktop'], ['1', 'One column'], ['2', 'Two columns']]} onChange=${function (v) { var n = Object.assign({}, bp); if (v) n.columns = +v; else delete n.columns; save(n); }} />` : null}
        <${Chk} label="Smaller headings" value=${bp.small} onChange=${function (v) { var n = Object.assign({}, bp); if (v) n.small = true; else delete n.small; save(n); }} /></fieldset>`}
      <${Msg} text=${msg} />
      <${PagePreview} w=${w} site=${site} page=${page} device=${dev} /></div>`;
  }

  /* ---------------- the Pages tab ---------------- */
  /* P9-C: a thumbnail of the page: its sections as bars, so the tree shows what each page looks like. */
  function Thumb(p) {
    var bars = (p.page.blocks || []).slice(0, 5).map(function (b, i) { var hgt = b.type === 'hero' ? 14 : b.type === 'products' || b.type === 'list' ? 12 : 7; return h`<i key=${i} className=${'sx-th-' + b.type} style=${{ height: hgt + 'px' }}></i>`; });
    return h`<span className="sx-thumb" aria-hidden="true">${bars}</span>`;
  }
  function PageTree(p) {
    var site = p.site, w = p.w, rows = SS().tree(site), React = R(), ms = React.useState(''), msg = ms[0], setMsg = ms[1], ds = React.useState(null), over = ds[0], setOver = ds[1];
    function idxOf(e) { return SS().children(site, e.page.parent || null).map(function (x) { return x.id; }).indexOf(e.page.id); }
    function move(e, parent, index) { var r = dispatch('site/pageMove', { id: site.id, pageId: e.page.id, parent: parent, index: index }); setMsg(r.ok ? '' : r.error); if (r.ok) setTimeout(function () { var b = document.getElementById('sx-sel-' + e.page.id); if (b) b.focus(); }, 30); }
    function up(e) { move(e, e.page.parent || null, idxOf(e) - 1); }
    function down(e) { move(e, e.page.parent || null, idxOf(e) + 1); }
    function indent(e) { var sibs = SS().children(site, e.page.parent || null), i = idxOf(e); if (i > 0) move(e, sibs[i - 1].id, SS().children(site, sibs[i - 1].id).length); }
    function outdent(e) { var par = SS().page(site, e.page.parent); if (par) move(e, par.parent || null, SS().children(site, par.parent || null).map(function (x) { return x.id; }).indexOf(par.id) + 1); }
    function treeKey(ev, e) {   /* P9-C N-8: Alt+arrows move a page, no drag needed */
      if (!ev.altKey) return; var k = ev.key, pg = e.page, home = site.homeId === pg.id; if (home) return;
      if (k === 'ArrowUp') { ev.preventDefault(); up(e); } else if (k === 'ArrowDown') { ev.preventDefault(); down(e); } else if (k === 'ArrowRight') { ev.preventDefault(); indent(e); } else if (k === 'ArrowLeft') { ev.preventDefault(); outdent(e); }
    }
    function drop(target) { var d = memo._drag; setOver(null); memo._drag = null; if (!d || d === target.page.id) return; var e = rows.filter(function (x) { return x.page.id === d; })[0]; if (e) move(e, target.page.parent || null, idxOf(target)); }
    return h`<div className="sx-col"><ul className="sx-tree" aria-label="Pages in this site">${rows.map(function (e) {
      var pg = e.page, on = memo.page === pg.id, i = idxOf(e), sibs = SS().children(site, pg.parent || null).length;
      return h`<li key=${pg.id} className=${cx('sx-trow', on && 'is-on', over === pg.id && 'is-over')} style=${{ paddingLeft: (e.depth * 20) + 'px' }} draggable=${site.homeId !== pg.id ? 'true' : 'false'} onDragStart=${function () { memo._drag = pg.id; }} onDragOver=${function (ev) { ev.preventDefault(); setOver(pg.id); }} onDragLeave=${function () { setOver(null); }} onDrop=${function (ev) { ev.preventDefault(); drop(e); }}>
        <${Thumb} page=${pg} /><button type="button" id=${'sx-sel-' + pg.id} className="sx-tsel" onKeyDown=${function (ev) { treeKey(ev, e); }} aria-current=${on ? 'true' : null} onClick=${function () { memo.page = on ? null : pg.id; memo.panel = 'sections'; p.again(); }}><span className="sx-tt">${pg.title}</span><span className="sx-tp">${e.path}${site.homeId === pg.id ? ' ' + DOT + ' home' : ''}${pg.hidden ? ' ' + DOT + ' hidden' : ''}${pg.seo.noindex ? ' ' + DOT + ' not in search' : ''}${SS().activeTest(site, pg.id) ? ' ' + DOT + ' testing' : ''}</span></button>
        <span className="sx-tb"><${Btn} size="sm" kind="ghost" disabled=${i <= 0 || site.homeId === pg.id} aria-label=${'Move ' + pg.title + ' up'} title="Move up (Alt+Up)" onClick=${function () { up(e); }}>&#8593;<//><${Btn} size="sm" kind="ghost" disabled=${i >= sibs - 1 || site.homeId === pg.id} aria-label=${'Move ' + pg.title + ' down'} title="Move down (Alt+Down)" onClick=${function () { down(e); }}>&#8595;<//><${Btn} size="sm" kind="ghost" disabled=${i <= 0 || e.depth >= 2 || site.homeId === pg.id} aria-label=${'Put ' + pg.title + ' inside the page above'} title="Put inside the page above (Alt+Right)" onClick=${function () { indent(e); }}>&#8677;<//><${Btn} size="sm" kind="ghost" disabled=${!pg.parent} aria-label=${'Move ' + pg.title + ' out one level'} title="Move out one level (Alt+Left)" onClick=${function () { outdent(e); }}>&#8676;<//></span></li>`;
    })}</ul>
      <${Msg} text=${msg} />
      <div className="sx-actions"><${Btn} onClick=${function () { memo.addPage = !memo.addPage; p.again(); }} aria-expanded=${memo.addPage ? 'true' : 'false'}>Add a page<//></div>
      ${memo.addPage ? h`<${AddPage} site=${site} onDone=${function () { memo.addPage = false; p.again(); }} />` : null}</div>`;
  }
  function AddPage(p) {
    var React = R(), site = p.site, ts = React.useState(''), title = ts[0], setTitle = ts[1], ps = React.useState(''), parent = ps[0], setParent = ps[1], ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    function go() { var r = dispatch('site/pageAdd', { id: site.id, page: { title: title, parent: parent || null, blocks: [{ type: 'hero', headline: title, sub: '', cta: { label: '', href: '' } }] } }); if (r.ok) { memo.page = r.created && r.created[0]; p.onDone(); } else setMsg(r.error); }
    return h`<div className="sx-create"><label className="sx-f"><span>Page title</span><input className="sx-in" id="sx-newpage" value=${title} maxLength=${80} onChange=${function (e) { setTitle(e.target.value); }} /></label>
      <${Sel} label="Inside" value=${parent} options=${[['', 'Top level']].concat(SS().tree(site).filter(function (e) { return e.depth < 2; }).map(function (e) { return [e.page.id, e.page.title]; }))} onChange=${setParent} />
      <div className="sx-actions"><${Btn} kind="primary" disabled=${!title.trim()} onClick=${go}>Add page<//><${Btn} kind="ghost" onClick=${p.onDone}>Cancel<//></div><${Msg} text=${msg} /></div>`;
  }
  function PageEditor(p) {
    var site = p.site, page = SS().page(site, memo.page), w = p.w; if (!page) return null;
    var panels = [['sections', 'Sections'], ['search', 'Search and sharing'], ['devices', 'Phone and tablet'], ['more', 'More']];
    var test = SS().activeTest(site, page.id);
    return h`<section className="sx-page" aria-label=${'Editing ' + page.title}>
      <header className="sx-head"><div><h4 className="sx-h4">${page.title}</h4><p className="sx-meta">${SS().pathOf(site, page.id)} ${DOT} edited ${ago(w, page.updatedTick)} by ${who(page.updatedBy)}</p></div>
        <div className="sx-actions"><${Btn} kind="primary" id="sx-edit-page" disabled=${!(MC.studio && MC.studio.sitepage)} onClick=${function () { MC.studio.sitepage.open(site.id, page.id); }}>Edit page<//>${/* one agent channel */ MC.ui && MC.ui.PageAgent && MC.pageAgents ? h`<${MC.ui.PageAgent} id="site" route="content" part="site" object=${{ kind: 'site', id: site.id }} label=${'the site “' + site.name + '”'} roleId="designer" entry="Ask about this site" intro=${function (w2) { return MC.pageAgents.intro.site(w2, site.id); }} />` : null}</div></header>
      <div className="sx-tabs sx-tabs--sub" role="tablist" aria-label="Page sections">${panels.map(function (t) { return h`<button key=${t[0]} type="button" role="tab" aria-selected=${memo.panel === t[0] ? 'true' : 'false'} className=${cx('sx-tab', memo.panel === t[0] && 'is-on')} onClick=${function () { memo.panel = t[0]; p.again(); }}>${t[1]}</button>`; })}</div>
      ${memo.panel === 'sections' ? h`<div className="sx-col"><p className="sx-meta">${plural(page.blocks.length, 'section')}. Edit page opens the studio: click the words, switch to tablet or phone, drag sections.</p>
        <${MC.ui.Details} id="sx-list-edit" summary="Edit the sections as a list (simple)"><div className="sx-split"><${Sections} site=${site} page=${page} w=${w} /><${PagePreview} w=${w} site=${site} page=${page} device="desktop" /></div><//></div>`
        : memo.panel === 'search' ? h`<${Search} site=${site} page=${page} w=${w} />`
        : memo.panel === 'devices' ? h`<${Devices} site=${site} page=${page} w=${w} again=${p.again} />`
        : h`<div className="sx-col"><p className="sx-meta">${test ? 'A headline test is running on this page. See Results.' : 'No test on this page.'}</p>
          <div className="sx-actions"><${Btn} kind="ghost" onClick=${function () { var r = dispatch('site/pageAdd', { id: site.id, page: { title: page.title + ' copy', parent: page.parent || null, blocks: clone(page.blocks).map(function (b) { delete b.id; return b; }), seo: Object.assign({}, page.seo, { description: '' }) } }); if (r.ok) { memo.page = r.created[0]; p.again(); } }}>Duplicate this page<//>
          <${Btn} kind="ghost" disabled=${site.homeId === page.id} onClick=${function () { dispatch('site/update', { id: site.id, patch: { homeId: page.id } }); p.again(); }}>Make it the home page<//>
          <${Btn} kind="ghost" disabled=${site.homeId === page.id} onClick=${function () { if (window.confirm('Remove “' + page.title + '”? You can undo this.')) { var r = dispatch('site/pageRemove', { id: site.id, pageId: page.id }); if (r.ok) { memo.page = null; p.again(); } else window.alert(r.error); } }}>Remove this page<//></div></div>`}
    </section>`;
  }
  function PagesTab(p) {
    var site = p.site, w = p.w, lint = SS().lint(w, site).filter(function (x) { return x.level === 'error'; });
    return h`<div className="sx-col">${lint.length ? h`<ul className="sx-err-list" aria-label="To fix before publishing">${lint.slice(0, 4).map(function (x, i) { return h`<li key=${i}>${x.text}</li>`; })}</ul>` : null}
      <${PageTree} site=${site} w=${w} again=${p.again} /><${PageEditor} site=${site} w=${w} again=${p.again} /></div>`;
  }

  /* ---------------- Shared parts and components ---------------- */
  function LinkRows(p) {
    var site = p.site, list = p.links, opts = [['', 'Pick a page']].concat(SS().pages(site).map(function (pg) { return [pg.id, pg.title]; }));
    function ch(i, patch) { p.onChange(list.map(function (l, k) { return k === i ? Object.assign({}, l, patch) : l; })); }
    return h`<div className="sx-col">${list.map(function (l, i) {
      return h`<div className="sx-lrow" key=${i}><${Inp} label=${'Link ' + (i + 1) + ' words'} value=${l.label} max=${40} onChange=${function (v) { ch(i, { label: v }); }} /><${Sel} label="Goes to" value=${l.pageId || ''} options=${opts} onChange=${function (v) { ch(i, { pageId: v }); }} />
        <span className="sx-tb"><${Btn} size="sm" kind="ghost" disabled=${i === 0} aria-label=${'Move link ' + (i + 1) + ' up'} onClick=${function () { var a = list.slice(); a.splice(i - 1, 0, a.splice(i, 1)[0]); p.onChange(a); }}>Up<//><${Btn} size="sm" kind="ghost" disabled=${i === list.length - 1} aria-label=${'Move link ' + (i + 1) + ' down'} onClick=${function () { var a = list.slice(); a.splice(i + 1, 0, a.splice(i, 1)[0]); p.onChange(a); }}>Down<//><${Btn} size="sm" kind="ghost" aria-label=${'Remove link ' + (i + 1)} onClick=${function () { p.onChange(list.filter(function (x, k) { return k !== i; })); }}>Remove<//></span></div>`; })}
      <div className="sx-actions"><${Btn} size="sm" disabled=${list.length >= 12} onClick=${function () { p.onChange(list.concat([{ label: 'New link', pageId: site.homeId }])); }}>Add a link<//></div></div>`;
  }
  function SharedTab(p) {
    var site = p.site, w = p.w, React = R(), ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    function setParts(part, patch) { var parts = clone(site.parts); parts[part] = Object.assign(parts[part], patch); var r = dispatch('site/update', { id: site.id, patch: { parts: parts } }); setMsg(r.ok ? '' : r.error); }
    function setComps(list) { var r = dispatch('site/update', { id: site.id, patch: { components: list } }); setMsg(r.ok ? '' : r.error); }
    var used = function (c) { var n = 0; SS().pages(site).forEach(function (pg) { if (pg.blocks.some(function (b) { return b.type === 'component' && b.componentId === c.id; })) n++; }); return n; };
    return h`<div className="sx-col">
      <p className="sx-meta">The header and footer are drawn on every page. Change one here and every page changes.</p>
      <fieldset className="sx-fs"><legend>Header</legend><${Inp} label="Name shown at the top" value=${site.parts.header.brand} max=${40} onChange=${function (v) { setParts('header', { brand: v }); }} />
        <${Chk} label="Keep the header at the top while scrolling" value=${site.parts.header.sticky} onChange=${function (v) { setParts('header', { sticky: v }); }} />
        <${LinkRows} site=${site} links=${site.parts.header.links} onChange=${function (l) { setParts('header', { links: l }); }} /></fieldset>
      <fieldset className="sx-fs"><legend>Footer</legend><${Inp} label="Footer text" value=${site.parts.footer.text} max=${200} onChange=${function (v) { setParts('footer', { text: v }); }} />
        <${LinkRows} site=${site} links=${site.parts.footer.links} onChange=${function (l) { setParts('footer', { links: l }); }} /></fieldset>
      <h4 className="sx-h4">Components</h4><p className="sx-meta">A component is a section you reuse on many pages, like a sign-up banner. Edit it once and every page that uses it follows. Each variant is a style you can pick per page.</p>
      ${site.components.map(function (c, ci) {
        function ch(patch) { setComps(site.components.map(function (x, k) { return k === ci ? Object.assign({}, x, patch) : x; })); }
        return h`<fieldset className="sx-fs" key=${c.id}><legend>${c.name + ' · used on ' + plural(used(c), 'page')}</legend>
          <${Inp} label="Name" value=${c.name} max=${40} onChange=${function (v) { ch({ name: v }); }} /><${Inp} label="Heading" value=${c.title} max=${80} onChange=${function (v) { ch({ title: v }); }} /><${Inp} label="Text" value=${c.body} max=${300} onChange=${function (v) { ch({ body: v }); }} />
          <div className="sx-two"><${Inp} label="Button words" value=${c.button} max=${30} onChange=${function (v) { ch({ button: v }); }} /><${Sel} label="Button goes to" value=${c.href} options=${pageOptions(site, true)} onChange=${function (v) { ch({ href: v }); }} /></div>
          <p className="sx-k">Variants</p>${c.variants.map(function (v, vi) { return h`<div className="sx-two" key=${v.id}><${Inp} label=${'Variant ' + (vi + 1) + ' name'} value=${v.name} max=${30} onChange=${function (n) { ch({ variants: c.variants.map(function (x, k) { return k === vi ? Object.assign({}, x, { name: n }) : x; }) }); }} /><${Sel} label="Style" value=${v.style} options=${SS().STYLES.map(function (s) { return [s, s === 'primary' ? 'Filled button' : s === 'outline' ? 'Outlined button' : 'Quiet link']; })} onChange=${function (s) { ch({ variants: c.variants.map(function (x, k) { return k === vi ? Object.assign({}, x, { style: s }) : x; }) }); }} /></div>`; })}
          <div className="sx-actions"><${Btn} size="sm" disabled=${c.variants.length >= 6} onClick=${function () { ch({ variants: c.variants.concat([{ name: 'Variant ' + (c.variants.length + 1), style: 'outline' }]) }); }}>Add a variant<//>
            <${Btn} size="sm" kind="ghost" disabled=${used(c) > 0} onClick=${function () { setComps(site.components.filter(function (x) { return x.id !== c.id; })); }}>${used(c) ? 'In use, so it stays' : 'Remove this component'}<//></div></fieldset>`; })}
      <div className="sx-actions"><${Btn} onClick=${function () { setComps(site.components.concat([{ name: 'New component', title: 'A heading', body: 'A line of text.', button: 'Go', href: '', variants: [{ name: 'Primary', style: 'primary' }] }])); }}>Add a component<//></div>
      <${Msg} text=${msg} /></div>`;
  }

  /* ---------------- Collections ---------------- */
  function CollectionsTab(p) {
    var site = p.site, w = p.w, React = R(), ms = React.useState(''), msg = ms[0], setMsg = ms[1], ns = React.useState(''), nm = ns[0], setNm = ns[1];
    function setColls(list) { var r = dispatch('site/update', { id: site.id, patch: { collections: list } }); setMsg(r.ok ? '' : r.error); return r.ok; }
    var hasCat = site.collections.some(function (c) { return c.source === 'products'; });
    return h`<div className="sx-col"><p className="sx-meta">A collection is a list that makes a page for each item: products, stories, stores, questions. Each item gets its own page from one template. The catalogue collection reads your real products; a new product starts as a draft until you approve it.</p>
      ${site.collections.map(function (c, ci) {
        var items = SS().items(w, site, c), fresh = items.filter(function (i) { return i.fresh; }), live = SS().effective(w, site).live;
        function ch(patch) { return setColls(site.collections.map(function (x, k) { return k === ci ? Object.assign({}, x, patch) : x; })); }
        function approve(ids) { ch({ approved: (c.approved || []).concat(ids) }); }
        var pf = c.fields.filter(function (f) { return f.type === 'price'; })[0];
        return h`<section className="sx-coll" key=${c.id} aria-label=${c.name}><header className="sx-head"><div><h4 className="sx-h4">${c.name}</h4><p className="sx-meta">${plural(items.length, 'item')} ${DOT} pages at /${c.slug}/… ${DOT} ${c.source === 'products' ? 'from your catalogue' : 'your own list'}</p></div>
          ${c.source === 'free' ? h`<${Btn} size="sm" kind="ghost" onClick=${function () { setColls(site.collections.filter(function (x) { return x.id !== c.id; })); }}>Remove list<//>` : null}</header>
          ${fresh.length ? h`<p className="sx-warn" role="status">${plural(fresh.length, 'new product')} from the catalogue ${fresh.length === 1 ? 'is' : 'are'} drafted but not approved: ${fresh.slice(0, 2).map(function (i) { return i.values.fd1; }).join(', ')}. <${Btn} size="sm" onClick=${function () { approve(fresh.map(function (i) { return i.id; })); }}>Approve ${fresh.length === 1 ? 'it' : 'them'}<//></p>` : null}
          <div className="sx-tw"><table className="sx-table"><caption className="sx-sr">${'Items in ' + c.name}</caption><thead><tr><th scope="col">Item</th><th scope="col">Page</th>${pf ? h`<th scope="col">Price</th>` : null}<th scope="col">State</th></tr></thead><tbody>${items.slice(0, 12).map(function (i) {
            var pth = SS().collectionPath(c, i), pub = live && live.bundle && live.bundle.pages.filter(function (x) { return x.path === pth; })[0], cur = i.status === 'live' ? SS().itemPage(site, c, i) : null;
            var changed = pub && cur && JSON.stringify(pub.blocks) !== JSON.stringify(SS().bundle(w, site).pages.filter(function (x) { return x.path === pth; }).map(function (x) { return x.blocks; })[0] || []);
            return h`<tr key=${i.id}><td>${String(i.values[c.fields[0].id])}</td><td>${pth}</td>${pf ? h`<td>${typeof i.values[pf.id] === 'number' ? '$' + i.values[pf.id].toFixed(2) : ''}</td>` : null}<td>${i.status === 'live' ? (changed ? 'Live, changed since published' : 'Live') : 'Draft'}${c.source === 'products' && i.status === 'draft' ? h` <${Btn} size="sm" kind="ghost" aria-label=${'Approve ' + i.values.fd1} onClick=${function () { approve([i.id]); }}>Approve<//>` : null}${c.source === 'free' ? h` <${Btn} size="sm" kind="ghost" aria-label=${(i.status === 'live' ? 'Make draft ' : 'Make live ') + i.values[c.fields[0].id]} onClick=${function () { ch({ items: c.items.map(function (x) { return x.id === i.id ? Object.assign({}, x, { status: x.status === 'live' ? 'draft' : 'live' }) : x; }) }); }}>${i.status === 'live' ? 'Make draft' : 'Make live'}<//>` : null}</td></tr>`; })}</tbody></table></div>
          ${items.length > 12 ? h`<p className="sx-meta">${'and ' + (items.length - 12) + ' more'}</p>` : null}
          ${c.source === 'free' ? h`<${AddItem} coll=${c} onAdd=${function (item) { return ch({ items: c.items.concat([item]) }); }} />` : null}
          <${MC.ui.Details} id=${'sx-tpl-' + c.id} summary="The page each item makes"><div className="sx-col"><${Inp} label="Page title (use {{Field}} for a value)" value=${c.template.title} max=${80} onChange=${function (v) { ch({ template: Object.assign({}, c.template, { title: v }) }); }} /><${Inp} label="Search description" area rows=${2} value=${c.template.description} max=${300} onChange=${function (v) { ch({ template: Object.assign({}, c.template, { description: v }) }); }} />
            <p className="sx-meta">Fields you can use: ${c.fields.map(function (f) { return '{{' + f.name + '}}'; }).join(', ')}. The first section is a hero with the same tokens. Changing a price changes the page and marks it “changed since published” instead of going live by itself.</p></div><//></section>`; })}
      <div className="sx-actions">${hasCat ? null : h`<${Btn} onClick=${function () { setColls(site.collections.concat([{ name: 'Products', slug: 'products', source: 'products' }])); }}>Use my product catalogue<//>`}
        <label className="sx-f sx-inline"><span className="sx-sr">Name of a new list</span><input className="sx-in" placeholder="A list, for example Stories" value=${nm} maxLength=${40} onChange=${function (e) { setNm(e.target.value); }} /></label>
        <${Btn} disabled=${!nm.trim()} onClick=${function () { if (setColls(site.collections.concat([{ name: nm, source: 'free', fields: [{ name: 'Name', type: 'text' }, { name: 'Description', type: 'longtext' }] }]))) setNm(''); }}>Add a list<//></div><${Msg} text=${msg} /></div>`;
  }
  function AddItem(p) {
    var React = R(), c = p.coll, st = React.useState({}), v = st[0], set = st[1];
    var f0 = c.fields[0], f1 = c.fields[1];
    return h`<div className="sx-two"><${Inp} label=${f0.name} value=${v.a || ''} live max=${80} onChange=${function (x) { set(Object.assign({}, v, { a: x })); }} /><${Inp} label=${f1 ? f1.name : 'Details'} value=${v.b || ''} live max=${300} onChange=${function (x) { set(Object.assign({}, v, { b: x })); }} />
      <${Btn} disabled=${!(v.a || '').trim()} onClick=${function () { var values = {}; values[f0.id] = v.a; if (f1) values[f1.id] = v.b || ''; if (p.onAdd({ slug: SS().slugify(v.a), status: 'draft', values: values })) set({}); }}>Add item<//></div>`;
  }

  /* ---------------- Publish ---------------- */
  function PublishTab(p) {
    var site = p.site, w = p.w, React = R(), ms = React.useState(null), res = ms[0], setRes = ms[1], ns = React.useState(''), note = ns[0], setNote = ns[1], hs = React.useState('24'), hrs = hs[0], setHrs = hs[1];
    var eff = SS().effective(w, site), live = eff.live, lint = SS().lint(w, site), errs = lint.filter(function (x) { return x.level === 'error'; }), warns = lint.filter(function (x) { return x.level === 'warn'; });
    var changes = SS().changes(w, site), reviewed = SS().reviewed(site), rv = site.review, preview = SS().isPreviewOnly(w);
    function run(label, r, ok) { setRes(r.ok ? { ok: true, text: ok || label } : { ok: false, text: r.error }); }
    function review() { var r = dispatch('site/review', { id: site.id }); var s2 = SS().site(world(), site.id); run('', r, s2.review && s2.review.verdict === 'pass' ? 'The Reviewer passed this version.' : 'The Reviewer sent it back. The reasons are below.'); }
    function stage() { run('', dispatch('site/stage', SS().stagePayload(world(), site.id)), 'Preview link made.'); }
    function publish() { var r = dispatch('site/publish', SS().publishPayload(world(), site.id, note)); run('', r, 'Published as version ' + ((SS().site(world(), site.id).published || {}).ver) + '.'); if (r.ok) setNote(''); }
    function sched() { run('', dispatch('site/schedule', SS().schedulePayload(world(), site.id, +hrs)), 'Scheduled.'); }
    var stageUrl = SS().stagingUrl(w, site);
    return h`<div className="sx-col">
      <p className="sx-sentence-2" id="sx-pub-sentence">${live ? 'Live as version ' + live.ver + ' (' + (eff.via === 'schedule' ? 'by schedule' : ago(w, live.tick)) + '). ' + (changes && changes.length ? plural(changes.length, 'change') + ' not published yet.' : 'Nothing waiting.') : 'Not live. ' + (errs.length ? plural(errs.length, 'thing') + ' to fix first.' : reviewed ? 'The Reviewer passed this version. You can publish.' : 'Ask the Reviewer to check it, then publish.')}</p>
      ${preview ? h`<p className="sx-meta">This is the sample workspace, so nothing here reaches the public internet. The address below shows what a real one looks like.</p>` : null}
      <ol className="sx-steps">
        <li><strong>1. Fix what blocks it</strong>${errs.length ? h`<ul className="sx-err-list">${errs.map(function (x, i) { return h`<li key=${i}>${x.text}</li>`; })}</ul>` : h`<p className="sx-ok-line">Nothing blocks publishing.</p>`}
          ${warns.length ? h`<${MC.ui.Details} id="sx-warns" summary=${plural(warns.length, 'suggestion')}><ul className="sx-what">${warns.map(function (x, i) { return h`<li key=${i}>${x.text}</li>`; })}</ul><//>` : null}</li>
        <li><strong>2. The Reviewer</strong><p className="sx-meta">${rv ? (reviewed ? 'Passed this version.' : rv.ver !== site.ver ? 'The site changed since the last check.' : 'Sent back.') : 'Not checked yet.'} It looks at claims, consent on forms, links and search basics.</p>
          ${rv && rv.verdict !== 'pass' && rv.ver === site.ver ? h`<ul className="sx-err-list">${rv.reasons.filter(function (r) { return r.level === 'fail'; }).map(function (r, i) { return h`<li key=${i}>${r.text}</li>`; })}</ul>` : null}
          <${Btn} onClick=${review}>${reviewed ? 'Check again' : 'Ask the Reviewer to check'}<//></li>
        <li><strong>3. Preview</strong><p className="sx-meta">A private link to the draft. It shows a Draft ribbon and search engines never see it.</p><div className="sx-actions"><${Btn} onClick=${stage}>${site.stage ? 'Make a fresh preview link' : 'Make a preview link'}<//></div>
          ${site.stage ? h`<label className="sx-f"><span>Preview link (made for version ${site.stage.ver} of the draft)</span><input className="sx-in sx-mono" readOnly value=${stageUrl} aria-label="Preview link" /></label>` : null}</li>
        <li><strong>4. Publish</strong><${Inp} label="What changed (optional, kept in the history)" value=${note} max=${80} live onChange=${setNote} />
          <div className="sx-actions"><${Btn} kind="primary" id="sx-publish" disabled=${!reviewed || errs.length > 0} onClick=${publish}>${live ? 'Publish the changes' : 'Publish the site'}<//>
            <label className="sx-f sx-inline"><span className="sx-sr">When to publish</span><select className="sx-in" value=${hrs} aria-label="Schedule for" onChange=${function (e) { setHrs(e.target.value); }}><option value="1">In an hour</option><option value="24">Tomorrow</option><option value="168">Next week</option></select></label>
            <${Btn} disabled=${!reviewed || errs.length > 0} onClick=${sched}>Schedule it<//>
            ${live ? h`<${Btn} kind="ghost" onClick=${function () { run('', dispatch('site/unpublish', { id: site.id, slug: site.slug }), 'Taken down.'); }}>Take the site down<//>` : null}</div>
          ${site.schedule ? h`<p className="sx-meta" role="status">Scheduled to publish in ${Math.max(0, site.schedule.atTick - w.meta.tick)} hours. <button type="button" className="sx-link" onClick=${function () { run('', dispatch('site/schedule', { id: site.id, slug: site.slug, atTick: null }), 'Schedule cancelled.'); }}>Cancel it</button></p>` : null}
          ${live ? h`<p className="sx-meta">Address: <span className="sx-mono">${SS().publicUrl(w, site)}</span></p>` : null}</li></ol>
      <${Msg} text=${res && res.text} ok=${res && res.ok} />
      ${changes && changes.length ? h`<${MC.ui.Details} id="sx-changes" summary="What would change on the live site"><ul className="sx-what">${changes.slice(0, 20).map(function (c, i) { return h`<li key=${i}>${c.text}</li>`; })}</ul><//>` : null}
      <h4 className="sx-h4">Versions</h4>${site.versions.length ? h`<ul className="sx-vers" aria-label="Published versions">${site.versions.slice().reverse().map(function (v) {
        var cur = site.published && site.published.ver === v.n;
        return h`<li key=${v.n}><div><strong>${'Version ' + v.n}</strong> ${cur ? h`<${Pill} tone="good">Live<//>` : null}<p className="sx-meta">${who(v.by)} ${DOT} ${ago(w, v.tick)} ${DOT} ${plural(v.summary.pages, 'page')}${v.note ? ' ' + DOT + ' ' + v.note : ''}</p><p className="sx-meta">${(v.changes || []).slice(0, 3).join('; ')}</p></div>
          <${Btn} size="sm" disabled=${cur} aria-label=${'Restore version ' + v.n} onClick=${function () { if (window.confirm('Publish version ' + v.n + ' again? This makes a new version.')) { var r = dispatch('site/restore', SS().restorePayload(world(), site.id, v.n)); run('', r, 'Restored as a new version.'); } }}>Restore<//></li>`; })}</ul>` : h`<p className="sx-meta">Nothing published yet.</p>`}
      <${Domain} site=${site} w=${w} /><${Redirects} site=${site} w=${w} /></div>`;
  }
  function Domain(p) {
    var site = p.site, React = R(), ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    return h`<${MC.ui.Details} id="sx-domain" summary="Your own web address"><div className="sx-col">
      <p className="sx-warn">Custom domains are not available yet. You can save the address you want, but nothing connects it: your site stays at the address above. We never pretend a domain is working.</p>
      <${Inp} label="The address you would like (for example www.example.com)" value=${site.domain.host} max=${120} onChange=${function (v) { var r = dispatch('site/update', { id: site.id, patch: { domain: { host: v } } }); setMsg(r.ok ? 'Saved as a wish. Status: not connected.' : r.error); }} />
      <p className="sx-meta">Status: not connected${site.domain.host ? '' : ' (no address saved)'}. When this ships you will add a record at your domain provider and we will show it here with its state.</p><${Msg} text=${msg} ok=${/^Saved/.test(msg)} /></div><//>`;
  }
  function Redirects(p) {
    var site = p.site, w = p.w, React = R(), fs = React.useState(''), from = fs[0], setFrom = fs[1], ts = React.useState(''), to = ts[0], setTo = ts[1], ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    var b = SS().bundle(w, site), map = SS().sitemap(b, 'https://' + hostOf(w, site));
    function save(list) { var r = dispatch('site/update', { id: site.id, patch: { redirects: list } }); setMsg(r.ok ? '' : r.error); return r.ok; }
    return h`<${MC.ui.Details} id="sx-redirects" summary="Redirects and the sitemap"><div className="sx-col">
      <p className="sx-meta">When you change the address of a page that is live, the old address is added here and sends visitors to the new one (a permanent redirect).</p>
      ${site.redirects.length ? h`<ul className="sx-vers" aria-label="Redirects">${site.redirects.map(function (r) { return h`<li key=${r.id}><span><span className="sx-mono">${r.from}</span> goes to <span className="sx-mono">${r.to}</span>${r.auto ? ' (made automatically)' : ''}</span><${Btn} size="sm" kind="ghost" aria-label=${'Remove the redirect from ' + r.from} onClick=${function () { save(site.redirects.filter(function (x) { return x.id !== r.id; })); }}>Remove<//></li>`; })}</ul>` : h`<p className="sx-meta">No redirects.</p>`}
      <div className="sx-two"><${Inp} label="Old address (like /sale)" value=${from} live max=${120} onChange=${setFrom} /><${Sel} label="Goes to" value=${to} options=${[['', 'Pick a page']].concat(pageOptions(site, false))} onChange=${setTo} /></div>
      <div className="sx-actions"><${Btn} disabled=${!from || !to} onClick=${function () { if (save(site.redirects.concat([{ from: from.charAt(0) === '/' ? from : '/' + from, to: to, auto: false }]))) { setFrom(''); setTo(''); } }}>Add a redirect<//></div><${Msg} text=${msg} />
      <p className="sx-k">Sitemap (${plural(map.length, 'page')}, only pages that are not hidden from search)</p><ul className="sx-what sx-mono">${map.slice(0, 12).map(function (u, i) { return h`<li key=${i}>${u}</li>`; })}</ul></div><//>`;
  }

  /* ---------------- Results ---------------- */
  function useRemote(path, key) {
    var React = R(), st = React.useState({ loading: !!path, data: null, error: null }), s = st[0], set = st[1];
    React.useEffect(function () {
      if (!path || !MC.api) { set({ loading: false, data: null, error: null }); return; }
      var dead = false; set({ loading: true, data: null, error: null });
      MC.api.get(path).then(function (j) { if (!dead) set({ loading: false, data: j, error: null }); }, function (e) { if (!dead) set({ loading: false, data: null, error: (e && e.message) || 'Could not load.' }); });
      return function () { dead = true; };
    }, [path, key]);
    return s;
  }
  function DayChart(p) {
    var days = p.days, max = Math.max.apply(null, days.map(function (d) { return d.v; }).concat([1])), W = 600, H = 120, bw = W / Math.max(1, days.length);
    return h`<figure className="sx-chart"><svg viewBox=${'0 0 ' + W + ' ' + (H + 18)} role="img" aria-label=${'Visits per day over ' + days.length + ' days, the most is ' + max}><title>${'Visits per day over ' + days.length + ' days'}</title>
      ${days.map(function (d, i) { var hh = Math.round(d.v / max * H); return h`<rect key=${i} x=${i * bw + 1} y=${H - hh} width=${Math.max(1, bw - 2)} height=${hh} className="sx-bar"><title>${'Day ' + (i + 1) + ': ' + d.v + ' visits'}</title></rect>`; })}
      <line x1="0" y1=${H} x2=${W} y2=${H} className="sx-axis" /><text x="0" y=${H + 14} className="sx-ax-t">${days.length + ' days ago'}</text><text x=${W} y=${H + 14} textAnchor="end" className="sx-ax-t">today</text></svg></figure>`;
  }
  function TestCard(p) {
    var site = p.site, w = p.w, t = p.test, React = R(), ms = React.useState(''), msg = ms[0], setMsg = ms[1], ro = SS().testReadout(w, site, t), pg = SS().page(site, t.pageId);
    function dec(win) { var r = dispatch('site/testDecide', { id: site.id, testId: t.id, winner: win }); setMsg(r.ok ? (win === 'b' ? 'Decided. The challenger headline is in the draft; publish when you are ready.' : 'Decided. The current headline stays.') : r.error); }
    return h`<div className="sx-test" role="group" aria-label=${'Test: ' + t.name}><p><strong>${t.name}</strong> ${DOT} ${pg ? pg.title : ''} ${DOT} ${t.status === 'running' ? 'running ' + t.split + '% see the challenger' : t.status === 'decided' ? 'decided: ' + (t.decision && t.decision.winner === 'b' ? 'challenger' : 'current') : 'stopped'}</p>
      <p className="sx-meta">Current: “${t.baseHeadline}”. Challenger: “${t.headline}”.</p>
      ${t.status === 'running' ? h`<p id=${'sx-test-' + t.id} className=${ro.enough ? 'sx-ok-line' : 'sx-meta'}>${ro.text}</p>
        <div className="sx-actions"><${Btn} size="sm" disabled=${!ro.enough || ro.state === 'same'} onClick=${function () { dec(ro.state === 'worse' ? 'a' : 'b'); }}>${ro.enough && ro.state !== 'same' ? (ro.state === 'worse' ? 'Keep the current headline' : 'Use the challenger') : 'Not enough data yet'}<//><${Btn} size="sm" kind="ghost" onClick=${function () { var r = dispatch('site/testStop', { id: site.id, testId: t.id }); setMsg(r.ok ? 'Stopped.' : r.error); }}>Stop the test<//></div>` : null}
      <${Msg} text=${msg} ok=${/^(Decided|Stopped)/.test(msg)} /></div>`;
  }
  function ResultsTab(p) {
    var site = p.site, w = p.w, real = isReal(w), React = R(), eff = SS().effective(w, site);
    var rem = useRemote(real && eff.live ? '/api/sites/' + encodeURIComponent(site.slug) + '/stats?days=30' : null, site.pubCount), st = real ? null : SS().stats(w, site, 30), sum = SS().summary(w, site);
    var ts = React.useState(''), pageId = ts[0], setPage = ts[1], hs = React.useState(''), head = hs[0], setHead = hs[1], ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    var tests = site.tests || [], cand = SS().pages(site).filter(function (pg) { return pg.blocks.some(function (b) { return b.type === 'hero'; }) && !SS().activeTest(site, pg.id); });
    var target = pageId || (cand[0] && cand[0].id) || '';
    return h`<div className="sx-col">
      <p className="sx-sentence-2" id="sx-res-sentence">${real ? (eff.live ? (rem.loading ? 'Loading visits' + ELL : rem.error ? 'Visits could not be loaded: ' + rem.error : rem.data && rem.data.total ? rem.data.total + ' visits in 30 days across ' + plural(rem.data.pages.length, 'page') + '.' : 'Not enough data yet: the site has had no visits counted.') : 'The site is not live, so there are no visits to count.') : sum.text}</p>
      ${real && rem.data && rem.data.total ? h`<div className="sx-col"><${DayChart} days=${rem.data.byDay.map(function (d) { return { v: d.visits }; })} />
        <div className="sx-tw"><table className="sx-table"><caption className="sx-sr">Visits by page</caption><thead><tr><th scope="col">Page</th><th scope="col">Visits</th></tr></thead><tbody>${rem.data.pages.slice(0, 12).map(function (r) { return h`<tr key=${r.path}><td>${r.path}</td><td>${r.visits}</td></tr>`; })}</tbody></table></div>
        <p className="sx-meta">${rem.data.note}</p></div>` : null}
      ${st ? h`<p className="sx-meta">These numbers are sample data for the sample workspace. A real workspace counts page views on the server, with no cookies.</p><${DayChart} days=${st.days} />
        <div className="sx-tw"><table className="sx-table"><caption className="sx-sr">Visits and sign-ups by page, last 30 days</caption><thead><tr><th scope="col">Page</th><th scope="col">Visits</th><th scope="col">Sign-ups</th><th scope="col">Conversion</th></tr></thead><tbody>${st.rows.map(function (r) { return h`<tr key=${r.path}><td>${r.path}</td><td>${r.visits}</td><td>${r.signups === undefined || r.signups === null ? '–' : r.signups}</td><td>${r.conversion === undefined || r.conversion === null ? '–' : (r.conversion * 100).toFixed(1) + '%'}</td></tr>`; })}</tbody></table></div>
        <${MC.ui.Details} id="sx-sources" summary="Where visits come from"><div className="sx-tw"><table className="sx-table"><caption className="sx-sr">Visits by source</caption><thead><tr><th scope="col">Source</th><th scope="col">Visits</th></tr></thead><tbody>${st.sources.map(function (r) { return h`<tr key=${r.name}><td>${r.name}</td><td>${r.visits}</td></tr>`; })}</tbody></table></div><//>` : null}
      ${!real && !st ? h`<p className="sx-meta">Publish the site to start counting visits.</p>` : null}
      <h4 className="sx-h4">Page tests</h4><p className="sx-meta">A test shows half of visitors a different headline and counts who signs up. It uses a fixed number of visitors decided up front, is read once at the end, and says “not enough data yet” until then.</p>
      ${tests.length ? tests.map(function (t) { return h`<${TestCard} key=${t.id} site=${site} w=${w} test=${t} />`; }) : h`<p className="sx-meta">No tests yet.</p>`}
      ${cand.length ? h`<div className="sx-create"><${Sel} label="Test the headline on" value=${target} options=${cand.map(function (pg) { return [pg.id, pg.title]; })} onChange=${setPage} /><${Inp} label="Challenger headline" value=${head} live max=${120} onChange=${setHead} />
        <div className="sx-actions"><${Btn} kind="primary" disabled=${!head.trim()} onClick=${function () { var r = dispatch('site/testStart', { id: site.id, pageId: target, name: ((SS().page(site, target) || {}).title || 'Page') + ' headline', headline: head, split: 50 }); setMsg(r.ok ? 'Test started.' : r.error); if (r.ok) setHead(''); }}>Start the test<//></div><${Msg} text=${msg} ok=${msg === 'Test started.'} /></div>` : null}</div>`;
  }

  /* ---------------- start a site ---------------- */
  function Creator(p) {
    var React = R(), ts = React.useState(memo.brief || ''), text = ts[0], setText = ts[1], ds = React.useState(null), draft = ds[0], setDraft = ds[1], ms = React.useState(''), msg = ms[0], setMsg = ms[1], w = world();
    function use(d) { var body = Object.assign({}, d); delete body.notes; var r = dispatch('site/create', { site: body }); if (r.ok) { memo.sel = (r.created && r.created[0]) || null; memo.tab = 'pages'; memo.creating = false; memo.page = null; p.onDone(); } else setMsg(r.error); }
    return h`<section className="sx-create" aria-label="Start a site">
      <label className="sx-f"><span>Describe the site you need</span><textarea className="sx-in" rows="2" id="sx-brief" value=${text} maxLength=${300} placeholder="A site for the winter sale, with a trail guide sign-up and a returns page" onChange=${function (e) { setText(e.target.value); memo.brief = e.target.value; }}></textarea></label>
      <div className="sx-actions"><${Btn} kind="primary" disabled=${text.trim().length < 6} onClick=${function () { setDraft(SS().fromBrief(w, text)); setMsg(''); }}>Draft it<//><${Btn} kind="ghost" onClick=${function () { memo.creating = false; p.onDone(); }}>Cancel<//></div>
      ${draft ? h`<div className="sx-draft" role="group" aria-label="Draft site"><p><strong>Designer</strong> drafted “${draft.name}”: ${SS().tree(draft).map(function (e) { return e.page.title; }).join(', ')}.</p><ul className="sx-what">${(draft.notes || []).map(function (n, i) { return h`<li key=${i}>${n}</li>`; })}<li>It is a draft. The Reviewer checks it and you publish it.</li></ul>
        <div className="sx-actions"><${Btn} kind="primary" onClick=${function () { use(draft); }}>Use this draft<//><${Btn} kind="ghost" onClick=${function () { setDraft(null); }}>Not this<//></div></div>` : null}
      <${Msg} text=${msg} /></section>`;
  }

  /* ---------------- one site, and the page ---------------- */
  var TABS = [['pages', 'Pages'], ['shared', 'Shared'], ['collections', 'Collections'], ['publish', 'Publish'], ['results', 'Results']];
  /* P9-C (G-3): what the Designer, Copy Drafter and Insight Analyst propose for this site, each a card with a reason and one decision. */
  function Proposals(p) {
    var React = R(), ds = React.useState({}), done = ds[0], setDone = ds[1], ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    var list = MC.studio && MC.studio.sitepage ? MC.studio.sitepage.siteProposals(p.w, p.site).filter(function (x) { return !done[x.id]; }) : [];
    if (!list.length && !msg) return null;
    function go(x) {
      var r;
      if (x.formFor) { var f = MC.forms.forms(p.w).filter(function (y) { return y.status === 'live'; })[0], pg = SS().page(p.site, x.formFor); if (!f) { setMsg('There is no live form to add. Make one in Forms first.'); return; }
        r = dispatch('site/pageUpdate', { id: p.site.id, pageId: x.formFor, patch: { blocks: pg.blocks.concat([{ type: 'form', slug: f.slug, formId: f.id, title: f.name }]) } }); }
      else r = dispatch(x.act.type, x.act.payload);
      if (r.ok) { var o = Object.assign({}, done); o[x.id] = 1; setDone(o); setMsg(x.title + ': done. Undo is in the log.'); } else setMsg(r.error);
    }
    return h`<section className="sx-props" id="sx-props" aria-label="The team proposes">${list.map(function (x) {
      return h`<div key=${x.id} className="sx-prop"><div><strong>${x.by} proposes: ${x.title}</strong><p className="sx-meta">${x.why}</p></div><div className="sx-actions"><${Btn} kind="primary" size="sm" onClick=${function () { go(x); }}>${x.label}<//><${Btn} kind="ghost" size="sm" onClick=${function () { var o = Object.assign({}, done); o[x.id] = 1; setDone(o); }}>Not now<//></div></div>`; })}<${Msg} text=${msg} ok=${true} /></section>`;
  }
  function SitePage(p) {
    var site = p.site, w = world(), eff = SS().effective(w, site), ch = SS().changes(w, site), tab = p.tab;
    var tone = eff.live ? (ch && ch.length ? 'warn' : 'good') : 'neutral';
    return h`<section className="sx-site" aria-label=${'Site ' + site.name}>
      <header className="sx-head"><div><h3 className="sx-h3">${site.name}</h3><p className="sx-meta">${plural(SS().pages(site).length, 'page')} ${DOT} ${eff.live ? 'live, version ' + eff.live.ver : 'not published'}${site.author && String(site.author).indexOf('agent:') === 0 ? ' ' + DOT + ' drafted by the Designer' : ''}</p></div>
        <${Pill} tone=${tone}>${eff.live ? (ch && ch.length ? 'Live, with unpublished changes' : 'Live') : 'Draft'}<//></header>
      <${Proposals} site=${site} w=${w} again=${p.again} />
      <div className="sx-tabs" role="tablist" aria-label="Site sections">${TABS.map(function (t) { return h`<button key=${t[0]} type="button" role="tab" id=${'sx-tab-' + t[0]} aria-selected=${tab === t[0] ? 'true' : 'false'} aria-controls="sx-panel" className=${cx('sx-tab', tab === t[0] && 'is-on')} onClick=${function () { p.onTab(t[0]); }}>${t[1]}</button>`; })}</div>
      <div id="sx-panel" role="tabpanel" aria-labelledby=${'sx-tab-' + tab}>${tab === 'pages' ? h`<${PagesTab} key=${site.id} site=${site} w=${w} again=${p.again} />` : tab === 'shared' ? h`<${SharedTab} key=${site.id} site=${site} w=${w} />` : tab === 'collections' ? h`<${CollectionsTab} key=${site.id} site=${site} w=${w} />` : tab === 'publish' ? h`<${PublishTab} key=${site.id} site=${site} w=${w} />` : h`<${ResultsTab} key=${site.id} site=${site} w=${w} />`}</div></section>`;
  }
  function Sites(p) {
    var React = R(), ks = React.useState(0), setKick = ks[1];
    var sites = MC.hooks.useSelect(function (x) { return x && x.sites; });
    var w = sites !== undefined ? world() : null;
    if (!w) return h`<p className="sx-meta">Loading${ELL}</p>`;
    var list = SS().sites(w), sum = SS().summary(w, list[0]), focus = (p && p.focus) || {};
    if (focus.new && focus.n !== memo._newSeen) { memo._newSeen = focus.n || true; memo.creating = true; }
    var fk = focus.siteId ? focus.siteId + '|' + focus.n : '';
    if (focus.siteId && fk !== memo._focusSeen) { memo._focusSeen = fk; memo.sel = focus.siteId; if (focus.tab && focus.tab !== 'sites') memo.tab = focus.tab; memo.page = null; }
    var sel = list.filter(function (x) { return x.id === memo.sel; })[0] || list[0] || null;
    function again() { setKick(function (k) { return k + 1; }); }
    var text = sel ? SS().summary(w, sel).text : sum.text;
    return h`<div className="sx">
      <p className="sx-sentence" id="sx-sentence">${text}</p>
      <div className="sx-actions"><${Btn} kind="primary" onClick=${function () { memo.creating = !memo.creating; again(); }} aria-expanded=${memo.creating ? 'true' : 'false'}>New site<//></div>
      ${memo.creating ? h`<${Creator} onDone=${again} />` : null}
      ${list.length > 1 ? h`<div className="sx-list" role="list" aria-label="Sites">${list.map(function (x) { var on = sel && sel.id === x.id; return h`<button key=${x.id} type="button" role="listitem" className=${cx('sx-row', on && 'is-on')} aria-current=${on ? 'true' : null} onClick=${function () { memo.sel = x.id; memo.page = null; again(); }}><span>${x.name}</span><span className="sx-meta">${SS().isLive(w, x) ? 'Live' : 'Draft'}</span></button>`; })}</div>` : null}
      ${sel ? h`<${SitePage} key=${sel.id} site=${sel} tab=${memo.tab} again=${again} onTab=${function (t) { memo.tab = t; again(); }} />` : null}
    </div>`;
  }
  MC.views.sites = Sites;
  SS().ui = memo;   // the Library type (js/core/sites.js) opens and creates through this
})();
