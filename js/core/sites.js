/* Marketing Cloud - MC.sites: sites as data (P8-E; docs/research/sites-and-design.md, Framer sections and the page and site MUSTs).
   A site is a set of pages with one header and footer, a page tree, collections (a catalogue, stories, FAQs), reusable components with variants,
   per-page search and share details, per-device overrides, redirects, and a publish history. A page is a list of sections (the same hero, product
   grid, offer, questions, form and sign-off sections as a landing page, plus component and collection-list sections).
   world.sites = { byId, order, ver }   the whole site is in the replay digest. Pure helpers here; every change is a logged catalog action:
     site/create {site, restoreId?} | site/update {id, patch} | site/pageAdd {id, page, restore?, index?} | site/pageUpdate {id, pageId, patch}
     site/pageMove {id, pageId, parent, index} | site/seoFill {id, pages} | site/pageRemove {id, pageId} | site/review {id} | site/stage {id, slug, snapshot, token}
     site/publish {id, slug, snapshot, note?} | site/restore {id, slug, version, snapshot} | site/unpublish {id, slug}
     site/schedule {id, slug, atTick, atMs, snapshot} (atTick null cancels) | site/remove {id}
     site/testStart {id, pageId, name, headline, cta?, split?} | site/testDecide {id, testId, winner} | site/testStop {id, testId}
   The server publishes from the log (server/src/sites.js reads site/publish, site/restore, site/unpublish, site/schedule and site/stage), serves the
   site at /s/<workspace>/<slug>/ with its own CSP, writes the sitemap and answers old addresses with a 301. Sections are plain text and https or
   same-site links only. Motion is a small safe set (fade or slide on enter, hover states), always switched off by prefers-reduced-motion. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var SS = MC.sites = MC.sites || {};
  var assign = Object.assign;

  SS.LIMITS = { name: 60, pages: 200, depth: 3, blocks: 12, links: 12, redirects: 200, comps: 20, colls: 10, fields: 12, items: 200, versions: 12, seoTitle: 60, seoDesc: 160, seoDescMin: 70, label: 40, text: 300, tests: 20 };
  SS.SLUG_RE = /^[a-z0-9][a-z0-9-]{0,59}$/;
  SS.FIELD_TYPES = ['text', 'longtext', 'price', 'number', 'date', 'toggle', 'link', 'image', 'reference'];
  SS.FIELD_LABEL = { text: 'Short text', longtext: 'Long text', price: 'Price', number: 'Number', date: 'Date', toggle: 'Yes or no', link: 'Link', image: 'Picture address', reference: 'Points to another collection' };
  SS.DEVICES = ['desktop', 'tablet', 'phone'];
  SS.DEVICE_WIDTH = { desktop: 1200, tablet: 810, phone: 390 };
  SS.BLOCK_TYPES = ['hero', 'products', 'offer', 'faq', 'signoff', 'form', 'component', 'list'];
  SS.BLOCK_LABEL = { hero: 'Hero', products: 'Product grid', offer: 'Offer', faq: 'Questions', signoff: 'Sign-off', form: 'Form', component: 'Component', list: 'Collection list' };
  SS.MOTION = ['', 'fade', 'slide'];
  SS.MOTION_LABEL = { '': 'None', fade: 'Fade in', slide: 'Slide in' };
  SS.STYLES = ['primary', 'outline', 'quiet'];
  var PLACE = 'https://s.invalid';
  var CTRL = /[\u0000-\u001f\u007f\u2028\u2029]/g;

  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function clean(s, max) { var t = str(s).replace(CTRL, ' ').replace(/\s+/g, ' ').trim(); return max ? t.slice(0, max) : t; }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function LD() { return MC.landing; }
  function T() { return MC.time; }
  function hash(a) { return MC.util ? MC.util.fnv1a(a) : 0; }
  function dayOf(tick) { return T() && T().dayOf ? T().dayOf(tick) : Math.floor(tick / 24); }
  function isReal(w) { return !!(w && w.meta && w.meta.real); }
  SS.str = str; SS.clean = clean;
  SS.slugify = function (s) { var t = str(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/g, ''); return t || 'page'; };

  /* ---------------- lookups ---------------- */
  var EMPTY = { byId: {}, order: [], ver: 0 };
  SS.slice = function (w) { return (w && w.sites) || EMPTY; };
  SS.sites = function (w) { var s = SS.slice(w); return s.order.map(function (id) { return s.byId[id]; }).filter(Boolean); };
  SS.site = function (w, id) { return SS.slice(w).byId[id] || null; };
  SS.bySlug = function (w, slug) { var l = SS.sites(w); for (var i = 0; i < l.length; i++) if (l[i].slug === slug) return l[i]; return null; };
  SS.uniqueSlug = function (w, base, exceptId) {
    var b = SS.slugify(base), s = b, n = 2;
    for (;;) { var hit = SS.bySlug(w, s); if (!hit || hit.id === exceptId) return s; var suf = '-' + (n++); s = b.slice(0, 60 - suf.length).replace(/-+$/g, '') + suf; }
  };
  /* P9-C: a landing page is a one-page site. */
  SS.isLanding = function (site) { return !!site && !!site.pages && site.pages.order.length === 1; };
  SS.landingSites = function (w) { return SS.sites(w).filter(SS.isLanding); };
  SS.page = function (site, id) { return site && site.pages && site.pages.byId[id] || null; };
  SS.pages = function (site) { return site && site.pages ? site.pages.order.map(function (id) { return site.pages.byId[id]; }).filter(Boolean) : []; };
  SS.children = function (site, parent) { return SS.pages(site).filter(function (p) { return (p.parent || null) === (parent || null); }); };
  // The address of a page inside the site: the home page is "/", others are their slugs under their parents'.
  SS.pathOf = function (site, pageId) {
    var p = SS.page(site, pageId); if (!p) return null;
    if (site.homeId === pageId) return '/';
    var seg = [], cur = p, guard = 0;
    while (cur && guard++ < 8) { seg.unshift(cur.slug); cur = cur.parent ? SS.page(site, cur.parent) : null; }
    return '/' + seg.join('/');
  };
  // Depth-first listing: [{ page, depth, path }] with each page after its parent.
  SS.tree = function (site) {
    var out = [];
    (function walk(parent, depth) { SS.children(site, parent).forEach(function (p) { out.push({ page: p, depth: depth, path: SS.pathOf(site, p.id) }); walk(p.id, depth + 1); }); })(null, 0);
    return out;
  };
  SS.pageAtPath = function (site, path) { var l = SS.pages(site); for (var i = 0; i < l.length; i++) if (SS.pathOf(site, l[i].id) === path) return l[i]; return null; };
  SS.nextId = function (prefix, used) { var n = 1; while (used[prefix + n]) n++; return prefix + n; };
  function usedIds(list) { var o = {}; (list || []).forEach(function (x) { if (x && x.id) o[x.id] = 1; }); return o; }
  SS.nextPageId = function (site) { return SS.nextId('pg', site.pages.byId); };
  SS.uniquePageSlug = function (site, parent, base, exceptId) {
    var b = SS.slugify(base), s = b, n = 2;
    for (;;) {
      var hit = SS.children(site, parent).filter(function (p) { return p.slug === s && p.id !== exceptId; })[0];
      if (!hit) return s; var suf = '-' + (n++); s = b.slice(0, 60 - suf.length).replace(/-+$/g, '') + suf;
    }
  };

  /* ---------------- sections ---------------- */
  function hrefFix(b, to) {   // the shared landing validator wants https links; a same-site path is swapped for a placeholder while it runs
    var fix = function (h) { h = str(h); return to ? (h.charAt(0) === '/' && h.charAt(1) !== '/' ? PLACE + h : h) : (h.indexOf(PLACE) === 0 ? h.slice(PLACE.length) || '/' : h); };
    if (b.cta && isObj(b.cta)) b.cta.href = fix(b.cta.href);
    if (Array.isArray(b.items)) b.items.forEach(function (i) { if (isObj(i) && i.href !== undefined) i.href = fix(i.href); });
    return b;
  }
  // One section, cleaned: { block } or { error }.
  SS.cleanBlock = function (site, b) {
    if (!isObj(b)) return { error: 'A section is not valid.' };
    var fx = SS.MOTION.indexOf(str(b.fx)) >= 0 ? str(b.fx) : '';
    if (b.type === 'component') {
      var c = site && (site.components || []).filter(function (x) { return x.id === b.componentId; })[0];
      if (!c) return { error: 'Pick a component that exists.' };
      var v = (c.variants || []).filter(function (x) { return x.id === b.variant; })[0] || c.variants[0];
      return { block: { type: 'component', id: b.id || null, componentId: c.id, variant: v ? v.id : '', title: clean(b.title, 80), body: clean(b.body, 300), button: clean(b.button, 30), href: clean(b.href, 300), fx: fx } };
    }
    if (b.type === 'list') {
      var co = site && (site.collections || []).filter(function (x) { return x.id === b.collection; })[0];
      if (!co) return { error: 'Pick a collection that exists.' };
      return { block: { type: 'list', id: b.id || null, collection: co.id, title: clean(b.title, 80), max: Math.min(12, Math.max(1, Math.round(+b.max || 6))), fx: fx } };
    }
    if (SS.BLOCK_TYPES.indexOf(b.type) < 0 || !LD()) return { error: 'That section type is not available.' };
    var r = LD().normalize([hrefFix(clone(b), true)]);
    if (r.error) return { error: r.error };
    var out = hrefFix(r.blocks[0], false); out.id = b.id || null; out.fx = fx;
    return { block: out };
  };
  SS.blocksError = function (site, blocks) {
    if (!Array.isArray(blocks)) return 'A page needs sections.';
    if (blocks.length > SS.LIMITS.blocks) return 'Pages are limited to ' + SS.LIMITS.blocks + ' sections.';
    for (var i = 0; i < blocks.length; i++) { var r = SS.cleanBlock(site, blocks[i]); if (r.error) return r.error; }
    return null;
  };
  SS.normBlocks = function (site, blocks) {
    var used = {}, out = [];
    (blocks || []).forEach(function (b) { var r = SS.cleanBlock(site, b); if (r.block) { if (r.block.id && /^b\d{1,3}$/.test(r.block.id) && !used[r.block.id]) used[r.block.id] = 1; else r.block.id = null; out.push(r.block); } });
    out.forEach(function (b) { if (!b.id) { b.id = SS.nextId('b', used); used[b.id] = 1; } });
    return out;
  };

  /* ---------------- search and share details ---------------- */
  function cleanSeo(s) {
    s = isObj(s) ? s : {};
    var og = clean(s.ogImage, 300);
    return { title: clean(s.title, 120), description: clean(s.description, 300), canonical: /^https:\/\/[A-Za-z0-9][A-Za-z0-9.-]*(:\d{1,5})?([\/?#][^\s<>"'`\\]*)?$/.test(clean(s.canonical, 300)) ? clean(s.canonical, 300) : '',
      noindex: !!s.noindex, ogImage: /^https:\/\/[A-Za-z0-9][A-Za-z0-9.-]*(:\d{1,5})?([\/?#][^\s<>"'`\\]*)?$/.test(og) ? og : '' };
  }
  SS.cleanSeo = cleanSeo;
  function cut(s, n) { s = str(s); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '').replace(/[ ,.;:-]+$/, '') + '…' : s; }
  // What a search result and a share card would show, with the same truncation search engines apply (about 60 title and 160 description characters).
  SS.preview = function (site, page, origin) {
    var seo = page.seo || {}, title = seo.title || page.title, desc = seo.description || '', path = SS.pathOf(site, page.id) || '/';
    var host = clean(origin, 80).replace(/^https?:\/\//, '') || 'your-site.example';
    return { title: cut(title, SS.LIMITS.seoTitle), titleLen: title.length, description: cut(desc, SS.LIMITS.seoDesc), descLen: desc.length, url: host + (path === '/' ? '' : path.replace(/\//g, ' › ')),
      card: { title: cut(title, 70), description: cut(desc, 110), host: host, image: seo.ogImage || '' }, titleOk: title.length > 0 && title.length <= SS.LIMITS.seoTitle,
      descOk: desc.length >= SS.LIMITS.seoDescMin && desc.length <= SS.LIMITS.seoDesc };
  };

  /* ---------------- cleaning a whole site ---------------- */
  function cleanLinks(site, list) {
    var out = [];
    (Array.isArray(list) ? list : []).slice(0, SS.LIMITS.links).forEach(function (l) {
      if (!isObj(l)) return; var label = clean(l.label, SS.LIMITS.label); if (!label) return;
      var pageId = site.pages.byId[l.pageId] ? l.pageId : null, href = str(l.href).trim();
      if (!pageId && !/^https:\/\/[A-Za-z0-9][A-Za-z0-9.-]*(:\d{1,5})?([\/?#][^\s<>"'`\\]*)?$/.test(href)) return;
      out.push(pageId ? { label: label, pageId: pageId } : { label: label, href: href.slice(0, 300) });
    });
    return out;
  }
  function cleanFields(list) {
    var out = [], used = {};
    (Array.isArray(list) ? list : []).slice(0, SS.LIMITS.fields).forEach(function (f) {
      if (!isObj(f)) return; var name = clean(f.name, 40); if (!name) return;
      var id = typeof f.id === 'string' && /^fd\d{1,3}$/.test(f.id) && !used[f.id] ? f.id : SS.nextId('fd', used); used[id] = 1;
      out.push({ id: id, name: name, type: SS.FIELD_TYPES.indexOf(f.type) >= 0 ? f.type : 'text', ref: f.type === 'reference' && typeof f.ref === 'string' ? f.ref : null });
    });
    return out;
  }
  function cleanValue(f, v) {
    if (f.type === 'toggle') return !!v;
    if (f.type === 'price' || f.type === 'number') return isNum(+v) && str(v) !== '' ? Math.round(+v * 100) / 100 : null;
    if (f.type === 'longtext') return clean(v, 1000);
    return clean(v, 300);
  }
  function cleanCollection(site, c, used) {
    if (!isObj(c)) return null;
    var name = clean(c.name, 40); if (!name) return null;
    var id = typeof c.id === 'string' && /^co\d{1,3}$/.test(c.id) && !used[c.id] ? c.id : SS.nextId('co', used); used[c.id || id] = 1; used[id] = 1;
    var source = c.source === 'products' ? 'products' : 'free', fields = cleanFields(c.fields);
    if (source === 'products') fields = [{ id: 'fd1', name: 'Name', type: 'text', ref: null }, { id: 'fd2', name: 'Description', type: 'longtext', ref: null }, { id: 'fd3', name: 'Price', type: 'price', ref: null }, { id: 'fd4', name: 'Link', type: 'link', ref: null }];
    if (!fields.length) fields = [{ id: 'fd1', name: 'Name', type: 'text', ref: null }, { id: 'fd2', name: 'Description', type: 'longtext', ref: null }];
    var slug = SS.SLUG_RE.test(str(c.slug)) ? c.slug : SS.slugify(name), tpl = isObj(c.template) ? c.template : {};
    var tb = (Array.isArray(tpl.blocks) ? tpl.blocks : []).slice(0, 6);
    if (!tb.length) tb = [{ type: 'hero', headline: '{{Name}}', sub: '{{Description}}', cta: { label: 'See it', href: '' } }];
    var items = [], iused = {};
    if (source === 'free') (Array.isArray(c.items) ? c.items : []).slice(0, SS.LIMITS.items).forEach(function (it) {
      if (!isObj(it)) return;
      var iid = typeof it.id === 'string' && /^it\d{1,4}$/.test(it.id) && !iused[it.id] ? it.id : SS.nextId('it', iused); iused[iid] = 1;
      var vals = {}; fields.forEach(function (f) { vals[f.id] = cleanValue(f, isObj(it.values) ? it.values[f.id] : null); });
      var nm = str(vals[fields[0].id]), isl = SS.SLUG_RE.test(str(it.slug)) ? it.slug : SS.slugify(nm);
      items.push({ id: iid, slug: isl, status: it.status === 'live' ? 'live' : 'draft', values: vals });
    });
    var approved = source === 'products' ? (Array.isArray(c.approved) ? c.approved.filter(function (x) { return typeof x === 'string'; }).slice(0, 300) : []) : [];
    return { id: id, name: name, slug: slug, source: source, fields: fields, items: items, approved: approved, pattern: '/' + slug + '/:slug',
      template: { title: clean(tpl.title, 80) || '{{' + fields[0].name + '}}', description: clean(tpl.description, 300) || '', blocks: tb } };
  }
  function cleanComponents(list) {
    var out = [], used = {};
    (Array.isArray(list) ? list : []).slice(0, SS.LIMITS.comps).forEach(function (c) {
      if (!isObj(c)) return; var name = clean(c.name, 40); if (!name) return;
      var id = typeof c.id === 'string' && /^cm\d{1,3}$/.test(c.id) && !used[c.id] ? c.id : SS.nextId('cm', used); used[id] = 1;
      var vs = [], vu = {};
      (Array.isArray(c.variants) ? c.variants : []).slice(0, 6).forEach(function (v) {
        if (!isObj(v)) return; var vid = typeof v.id === 'string' && /^v\d{1,2}$/.test(v.id) && !vu[v.id] ? v.id : SS.nextId('v', vu); vu[vid] = 1;
        vs.push({ id: vid, name: clean(v.name, 30) || 'Variant', style: SS.STYLES.indexOf(v.style) >= 0 ? v.style : 'primary' });
      });
      if (!vs.length) vs = [{ id: 'v1', name: 'Primary', style: 'primary' }];
      out.push({ id: id, name: name, title: clean(c.title, 80), body: clean(c.body, 300), button: clean(c.button, 30), href: clean(c.href, 300), variants: vs });
    });
    return out;
  }
  // The shape every site has. Pages are cleaned last because links and sections point at components, collections and other pages.
  SS.cleanSite = function (input) {
    var s = isObj(input) ? input : {}, name = clean(s.name, SS.LIMITS.name) || 'My site';
    var out = { id: str(s.id), name: name, slug: SS.SLUG_RE.test(str(s.slug)) ? s.slug : SS.slugify(name), homeId: null, pages: { byId: {}, order: [] }, parts: null, components: [], collections: [], redirects: [], domain: { host: '', status: 'not connected' } };
    out.components = cleanComponents(s.components);
    var cu = {}; out.collections = (Array.isArray(s.collections) ? s.collections : []).slice(0, SS.LIMITS.colls).map(function (c) { return cleanCollection(out, c, cu); }).filter(Boolean);
    var srcPages = isObj(s.pages) && Array.isArray(s.pages.order) ? s.pages.order.map(function (id) { return s.pages.byId && s.pages.byId[id]; }).filter(isObj) : [];
    var used = {};
    srcPages.slice(0, SS.LIMITS.pages).forEach(function (p) {
      var id = typeof p.id === 'string' && /^pg\d{1,3}$/.test(p.id) && !used[p.id] ? p.id : SS.nextId('pg', used); used[id] = 1;
      out.pages.byId[id] = { id: id, title: clean(p.title, 80) || 'Untitled page', slug: SS.SLUG_RE.test(str(p.slug)) ? p.slug : SS.slugify(p.title), parent: typeof p.parent === 'string' ? p.parent : null, blocks: [], seo: cleanSeo(p.seo),
        hidden: !!p.hidden, bp: {}, updatedTick: isNum(p.updatedTick) ? p.updatedTick : 0, updatedBy: str(p.updatedBy) || 'user' };
      out.pages.order.push(id);
    });
    out.pages.order.forEach(function (id) {   // parents must exist, must not loop, and the tree is at most three levels deep
      var p = out.pages.byId[id];
      if (p.parent && (!out.pages.byId[p.parent] || p.parent === id)) p.parent = null;
    });
    out.pages.order.forEach(function (id) { var d = 0, cur = out.pages.byId[id]; while (cur && cur.parent && d < 9) { cur = out.pages.byId[cur.parent]; d++; } if (d >= SS.LIMITS.depth) out.pages.byId[id].parent = null; });
    out.homeId = out.pages.byId[s.homeId] ? s.homeId : (out.pages.order[0] || null);
    out.pages.order.forEach(function (id) {
      var src = s.pages.byId[id] || {}, p = out.pages.byId[id];
      p.blocks = SS.normBlocks(out, src.blocks);
      var seen = {}; p.slug = SS.uniquePageSlug(assign({}, out, { pages: { byId: assign({}, out.pages.byId), order: out.pages.order.filter(function (x) { return x !== id && seen[x] !== 1; }) } }), p.parent, p.slug, id);
      ['tablet', 'phone'].forEach(function (d) {
        var o = isObj(src.bp) && isObj(src.bp[d]) ? src.bp[d] : {}, hide = (Array.isArray(o.hide) ? o.hide : []).filter(function (x) { return p.blocks.some(function (b) { return b.id === x; }); });
        var e = {}; if (hide.length) e.hide = hide.slice(0, 12); if (o.columns === 1 || o.columns === 2) e.columns = o.columns; if (o.small) e.small = true;
        if (Object.keys(e).length) p.bp[d] = e;
      });
    });
    var pa = isObj(s.parts) ? s.parts : {}, h = isObj(pa.header) ? pa.header : {}, f = isObj(pa.footer) ? pa.footer : {};
    out.parts = { header: { brand: clean(h.brand, 40) || name, links: cleanLinks(out, h.links), sticky: h.sticky !== false }, footer: { text: clean(f.text, 200), links: cleanLinks(out, f.links) } };
    var seenR = {};
    (Array.isArray(s.redirects) ? s.redirects : []).slice(0, SS.LIMITS.redirects).forEach(function (r) {
      if (!isObj(r)) return; var a = clean(r.from, 200), b = clean(r.to, 200);
      if (!/^(\/[a-z0-9][a-z0-9-]*){1,4}$/.test(a) || !/^(\/|(\/[a-z0-9][a-z0-9-]*){1,4})$/.test(b) || a === b || seenR[a]) return;
      seenR[a] = 1; out.redirects.push({ id: typeof r.id === 'string' && /^rd\d{1,4}$/.test(r.id) ? r.id : 'rd' + (out.redirects.length + 1), from: a, to: b, auto: !!r.auto });
    });
    if (isObj(s.domain)) { var hst = clean(s.domain.host, 120).toLowerCase(); out.domain = { host: /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(hst) ? hst : '', status: 'not connected' }; }
    out.tests = [];
    (Array.isArray(s.tests) ? s.tests : []).slice(0, SS.LIMITS.tests).forEach(function (t) {
      if (!isObj(t) || !out.pages.byId[t.pageId]) return;
      out.tests.push({ id: typeof t.id === 'string' && /^ts\d{1,3}$/.test(t.id) ? t.id : 'ts' + (out.tests.length + 1), pageId: t.pageId, name: clean(t.name, 60) || 'Headline test', status: ['running', 'decided', 'stopped'].indexOf(t.status) >= 0 ? t.status : 'running',
        startTick: isNum(t.startTick) ? t.startTick : 0, split: Math.min(90, Math.max(10, Math.round(+t.split || 50))), headline: clean(t.headline, 120), cta: clean(t.cta, 30), blockId: str(t.blockId), baseHeadline: clean(t.baseHeadline, 120), baseCta: clean(t.baseCta, 30),
        decision: isObj(t.decision) ? { winner: t.decision.winner === 'b' ? 'b' : 'a', tick: isNum(t.decision.tick) ? t.decision.tick : 0, by: str(t.decision.by) || 'user' } : null });
    });
    ['ver', 'review', 'published', 'versions', 'stage', 'schedule', 'createdTick', 'updatedTick', 'author', 'updatedBy', 'pubCount'].forEach(function (k) { if (s[k] !== undefined) out[k] = clone(s[k]); });
    out.ver = isNum(s.ver) ? s.ver : 1;
    return out;
  };

  /* ---------------- what is live ---------------- */
  // The published record, or the scheduled one once its time has come (the server reads the same rule from the log).
  SS.effective = function (w, site) {
    if (!site) return { live: null, via: null };
    var sc = site.schedule;
    if (sc && isNum(sc.atTick) && w && w.meta && w.meta.tick >= sc.atTick) return { live: { ver: sc.ver, tick: sc.atTick, by: sc.by, note: sc.note || 'Scheduled', bundle: sc.bundle }, via: 'schedule' };
    return { live: site.published || null, via: site.published ? 'publish' : null };
  };
  SS.isLive = function (w, site) { return !!SS.effective(w, site).live; };
  SS.base = function () { return LD() ? LD().base() : 'https://kestrel-marketing-cloud.onrender.com'; };
  SS.publicUrl = function (w, site) {
    if (!site) return '';
    if (isReal(w)) return w.meta.real.workspaceId ? SS.base() + '/s/' + w.meta.real.workspaceId + '/' + site.slug + '/' : '';
    var d = (MC.links && MC.links.domain && MC.links.domain(w)) || 'fernway.co';
    return 'https://' + d + '/s/' + site.slug + '/';
  };
  SS.stagingUrl = function (w, site) {
    if (!site || !site.stage) return '';
    if (isReal(w)) return w.meta.real.workspaceId ? SS.base() + '/s/' + w.meta.real.workspaceId + '/' + site.slug + '/_preview/' + site.stage.token + '/' : '';
    var d = (MC.links && MC.links.domain && MC.links.domain(w)) || 'fernway.co';
    return 'https://preview.' + d + '/s/' + site.slug + '/_preview/' + site.stage.token + '/';
  };
  SS.isPreviewOnly = function (w) { return !isReal(w); };
  // What would change on the live site if you published now, in plain words. null when nothing is live yet.
  SS.changes = function (w, site) {
    var live = SS.effective(w, site).live; if (!live || !live.bundle) return null;
    var cur = SS.bundle(w, site), old = live.bundle, out = [], om = {}, cm = {};
    old.pages.forEach(function (p) { om[p.path] = p; }); cur.pages.forEach(function (p) { cm[p.path] = p; });
    cur.pages.forEach(function (p) { if (!om[p.path]) out.push({ kind: 'added', path: p.path, text: 'New page ' + p.path }); else if (JSON.stringify(om[p.path]) !== JSON.stringify(p)) out.push({ kind: 'changed', path: p.path, text: 'Changed ' + p.path }); });
    old.pages.forEach(function (p) { if (!cm[p.path]) out.push({ kind: 'removed', path: p.path, text: 'Removed ' + p.path }); });
    if (JSON.stringify(old.parts) !== JSON.stringify(cur.parts)) out.push({ kind: 'parts', path: '', text: 'Header or footer changed' });
    if (JSON.stringify(old.redirects) !== JSON.stringify(cur.redirects)) out.push({ kind: 'redirects', path: '', text: 'Redirects changed' });
    return out;
  };
  SS.changedSincePublish = function (w, site) { var c = SS.changes(w, site); return !!(c && c.length); };

  /* ---------------- collections ---------------- */
  function productsOf(w) { return (w && w.catalog && w.catalog.products) || (MC.data && MC.data.PRODUCTS) || []; }
  function shopLink(w, p) { var d = MC.links && MC.links.domain && MC.links.domain(w); return d && LD() ? 'https://' + d + '/' + LD().productSlug(p) : ''; }
  function catName(w, id) { var cs = (w && w.catalog && w.catalog.categories) || []; for (var i = 0; i < cs.length; i++) if (cs[i].id === id) return cs[i].label; return id || ''; }
  // The items of a collection. A catalogue collection reads the real products: a product nobody has approved yet is a draft.
  SS.items = function (w, site, c) {
    if (!c) return [];
    if (c.source === 'products') return productsOf(w).slice(0, 40).map(function (p) {
      var slug = LD() ? LD().productSlug(p) : str(p.id);
      return { id: p.id, slug: SS.slugify(slug), status: (c.approved || []).indexOf(p.id) >= 0 ? 'live' : 'draft', fresh: (c.approved || []).indexOf(p.id) < 0, values: { fd1: p.name, fd2: catName(w, p.cat || p.category), fd3: p.price, fd4: shopLink(w, p) } };
    });
    return c.items || [];
  };
  function fmtVal(f, v) { if (v === null || v === undefined || v === '') return ''; if (f.type === 'price') return '$' + (+v).toFixed(2); if (f.type === 'toggle') return v ? 'Yes' : 'No'; return str(v); }
  function fill(c, item, text) { return str(text).replace(/\{\{\s*([^}]+?)\s*\}\}/g, function (m, name) { var f = c.fields.filter(function (x) { return x.name.toLowerCase() === name.toLowerCase(); })[0]; return f ? fmtVal(f, item.values[f.id]) : ''; }); }
  SS.collectionPath = function (c, item) { return '/' + c.slug + '/' + item.slug; };
  // The page an item makes, from the collection's template: { path, title, seo, blocks }.
  SS.itemPage = function (site, c, item) {
    var blocks = [];
    (c.template.blocks || []).forEach(function (b) {
      var o = clone(b), walk = function (v) { if (typeof v === 'string') return fill(c, item, v); if (Array.isArray(v)) return v.map(walk); if (isObj(v)) { var r = {}; Object.keys(v).forEach(function (k) { r[k] = walk(v[k]); }); return r; } return v; };
      o = walk(o); if (o.cta && o.cta.href && !/^https:\/\//.test(o.cta.href) && o.cta.href.charAt(0) !== '/') o.cta.href = '';
      var r = SS.cleanBlock(site, o); if (r.block && !(r.block.type === 'hero' && !r.block.headline)) blocks.push(r.block);
    });
    var title = clean(fill(c, item, c.template.title), 80) || str(item.values[c.fields[0].id]) || item.slug;
    return { path: SS.collectionPath(c, item), title: title, seo: { title: title, description: clean(fill(c, item, c.template.description), 160), canonical: '', noindex: false, ogImage: '' }, blocks: blocks, from: c.id + ':' + item.id };
  };

  /* ---------------- the published shape ---------------- */
  // What the server stores and serves, and what the preview shows: whitelisted, with collection items turned into pages and tests carried.
  SS.bundle = function (w, site) {
    var pages = [], liveTests = (site.tests || []).filter(function (t) { return t.status === 'running'; });
    SS.tree(site).forEach(function (e) {
      var p = e.page; if (p.hidden) return;
      var pg = { path: e.path, title: p.title, seo: clone(p.seo), blocks: expand(w, site, p.blocks), bp: clone(p.bp || {}) };
      var t = liveTests.filter(function (x) { return x.pageId === p.id; })[0];
      if (t) pg.test = { id: t.id, split: t.split, blockId: t.blockId, headline: t.headline, cta: t.cta };
      pages.push(pg);
    });
    (site.collections || []).forEach(function (c) { SS.items(w, site, c).forEach(function (it) { if (it.status !== 'live') return; var ip = SS.itemPage(site, c, it); pages.push({ path: ip.path, title: ip.title, seo: ip.seo, blocks: expand(w, site, ip.blocks), bp: {} }); }); });
    var links = function (list) { return (list || []).map(function (l) { if (l.pageId) { var pp = SS.pathOf(site, l.pageId); return pp ? { label: l.label, path: pp } : null; } return { label: l.label, href: l.href }; }).filter(Boolean); };
    return { v: 1, name: site.name, slug: site.slug, parts: { header: { brand: site.parts.header.brand, sticky: site.parts.header.sticky, links: links(site.parts.header.links) }, footer: { text: site.parts.footer.text, links: links(site.parts.footer.links) } },
      pages: pages, redirects: (site.redirects || []).map(function (r) { return { from: r.from, to: r.to }; }), components: clone(site.components || []), home: '/' };
  };
  // Collection lists become product grids of links to the item pages.
  function expand(w, site, blocks) {
    return (blocks || []).map(function (b) {
      if (b.type !== 'list') return clone(b);
      var c = (site.collections || []).filter(function (x) { return x.id === b.collection; })[0], items = c ? SS.items(w, site, c).filter(function (i) { return i.status === 'live'; }).slice(0, b.max || 6) : [];
      var pf = c && c.fields.filter(function (f) { return f.type === 'price'; })[0];
      return { type: 'products', id: b.id, fx: b.fx, title: b.title, items: items.map(function (i) { return { name: str(i.values[c.fields[0].id]) || i.slug, price: pf && isNum(+i.values[pf.id]) ? +i.values[pf.id] : null, href: SS.collectionPath(c, i) }; }) };
    }).filter(function (b) { return b.type !== 'products' || b.items.length; });
  }
  SS.sitemap = function (bundle, origin) {
    var o = str(origin).replace(/\/+$/, '');
    return bundle.pages.filter(function (p) { return !(p.seo && p.seo.noindex); }).map(function (p) { return o + (p.path === '/' ? '/' : p.path + '/'); });
  };

  /* ---------------- checks ---------------- */
  // Problems a person can fix, each with the page and a plain sentence. level 'error' stops a publish, 'warn' is advice.
  SS.lint = function (w, site) {
    var out = [], FMx = MC.forms, paths = {};
    SS.tree(site).forEach(function (e) { paths[e.path] = 1; });
    (site.collections || []).forEach(function (c) { SS.items(w, site, c).forEach(function (i) { if (i.status === 'live') paths[SS.collectionPath(c, i)] = 1; }); });
    var tree = SS.tree(site);
    if (!tree.length) out.push({ level: 'error', page: null, text: 'The site has no pages yet.' });
    tree.forEach(function (e) {
      var p = e.page, name = p.title, seo = SS.preview(site, p, '');
      if (!p.blocks.some(function (b) { return b.type === 'hero'; })) out.push({ level: 'error', page: p.id, text: '“' + name + '” has no hero section with a headline.' });
      if (!p.seo.description) out.push({ level: 'warn', page: p.id, text: '“' + name + '” has no search description.' });
      else if (!seo.descOk) out.push({ level: 'warn', page: p.id, text: '“' + name + '” has a description of ' + seo.descLen + ' characters; ' + SS.LIMITS.seoDescMin + ' to ' + SS.LIMITS.seoDesc + ' reads best.' });
      if (seo.titleLen > SS.LIMITS.seoTitle) out.push({ level: 'warn', page: p.id, text: 'The search title of “' + name + '” is ' + seo.titleLen + ' characters and will be cut at ' + SS.LIMITS.seoTitle + '.' });
      if (p.id === site.homeId && p.seo.noindex) out.push({ level: 'warn', page: p.id, text: 'The home page is hidden from search engines.' });
      p.blocks.forEach(function (b) {
        var hrefs = []; if (b.cta) hrefs.push(b.cta.href); if (b.type === 'component') hrefs.push(b.href); (b.items || []).forEach(function (i) { if (i.href) hrefs.push(i.href); });
        hrefs.forEach(function (h) { if (h && h.charAt(0) === '/' && !paths[h]) out.push({ level: 'error', page: p.id, text: '“' + name + '” links to ' + h + ', which is not a page on this site.' }); });
        if (b.type === 'form') { var f = FMx && FMx.forms ? FMx.forms(w).filter(function (x) { return x.slug === b.slug; })[0] : null; if (!f) out.push({ level: 'error', page: p.id, text: '“' + name + '” has a form that no longer exists.' }); else if (f.status !== 'live') out.push({ level: 'error', page: p.id, text: 'The form “' + f.name + '” on “' + name + '” is not live, so visitors would see nothing.' }); }
        if (b.type === 'hero' && b.cta && b.cta.label && !b.cta.href) out.push({ level: 'warn', page: p.id, text: 'The button “' + b.cta.label + '” on “' + name + '” goes nowhere.' });
      });
    });
    var navs = (site.parts.header.links || []).concat(site.parts.footer.links || []);
    navs.forEach(function (l) { if (l.pageId && !SS.page(site, l.pageId)) out.push({ level: 'error', page: null, text: 'A menu link points at a page that was deleted.' }); });
    (site.redirects || []).forEach(function (r) { if (r.to !== '/' && !paths[r.to]) out.push({ level: 'warn', page: null, text: 'The redirect from ' + r.from + ' goes to ' + r.to + ', which is not a page.' }); });
    return out;
  };
  var CLAIM = /\b(guarantee[ds]?|best in (the )?(world|class)|number one|#1|100%|risk[- ]free|clinically|cure[sd]?|miracle|lifetime warranty|never fails?)\b/i;
  function textsOf(blocks) {
    var o = [];
    (blocks || []).forEach(function (b) { ['headline', 'sub', 'title', 'text', 'body', 'button'].forEach(function (k) { if (typeof b[k] === 'string') o.push(b[k]); }); (b.items || []).forEach(function (i) { ['name', 'q', 'a'].forEach(function (k) { if (typeof i[k] === 'string') o.push(i[k]); }); }); });
    return o;
  }
  // The Brand and Compliance Reviewer's gate before a site goes live: claims, consent on forms, accessibility and search basics, with reasons.
  SS.reviewVerdict = function (w, site) {
    var reasons = [], banned = (w && w.guardrails && w.guardrails.brand && w.guardrails.brand.banned) || [];
    SS.lint(w, site).filter(function (x) { return x.level === 'error'; }).forEach(function (x) { reasons.push({ rule: 'lint', level: 'fail', page: x.page, text: x.text }); });
    SS.pages(site).forEach(function (p) {
      var txt = textsOf(p.blocks).join(' \n ');
      banned.forEach(function (b) { if (b && txt.toLowerCase().indexOf(String(b).toLowerCase()) >= 0) reasons.push({ rule: 'banned', level: 'fail', page: p.id, text: '“' + p.title + '” uses “' + b + '”, which the brand rules do not allow.' }); });
      var m = CLAIM.exec(txt); if (m) reasons.push({ rule: 'claim', level: 'fail', page: p.id, text: '“' + p.title + '” says “' + m[0] + '”. A claim like that needs approved evidence first.' });
      p.blocks.forEach(function (b) {
        if (b.type === 'form' && MC.forms) { var f = MC.forms.forms(w).filter(function (x) { return x.slug === b.slug; })[0]; if (f && !MC.forms.reviewed(f)) reasons.push({ rule: 'consent', level: 'fail', page: p.id, text: 'The form “' + f.name + '” on “' + p.title + '” has consent wording the Reviewer has not passed.' }); }
        if (b.type === 'hero' && b.cta && b.cta.href && !b.cta.label) reasons.push({ rule: 'a11y', level: 'fail', page: p.id, text: 'A button on “' + p.title + '” has no label, so a screen reader cannot say where it goes.' });
      });
      if (!p.seo.description && p.id === site.homeId) reasons.push({ rule: 'seo', level: 'note', page: p.id, text: 'The home page has no search description.' });
    });
    var fails = reasons.filter(function (r) { return r.level === 'fail'; });
    return { verdict: fails.length ? 'sent-back' : 'pass', reasons: reasons };
  };
  SS.reviewed = function (site) { return !!(site && site.review && site.review.ver === site.ver && site.review.verdict === 'pass'); };

  /* ---------------- summary sentence and numbers ---------------- */
  var SOURCES = [['Direct', 34], ['Email', 27], ['Search', 21], ['Instagram', 11], ['Friends', 7]];
  // Page views by page for the last `days` days. The sample's numbers come from a stable hash of site, page and day (labelled sample); a real workspace reads the server.
  SS.stats = function (w, site, days) {
    days = days || 30;
    var eff = SS.effective(w, site), live = eff.live; if (isReal(w) || !live) return null;
    var today = dayOf(w.meta.tick), since = dayOf(live.tick), rows = [], total = 0, byDay = {}, src = {};
    (live.bundle ? live.bundle.pages : []).forEach(function (p) {
      var base = 6 + hash(site.id + '|' + p.path) % 14, n = 0;
      if (p.path === '/') base += 20;
      for (var d = today - days + 1; d <= today; d++) { if (d < since) continue; var wk = ((d % 7) + 7) % 7, v = Math.max(0, base + (hash(site.id + p.path + 'd' + d) % 7) - 3 + (wk === 2 || wk === 3 ? 3 : 0)); n += v; byDay[d] = (byDay[d] || 0) + v; }
      rows.push({ path: p.path, title: p.title, visits: n, hasForm: p.blocks.some(function (b) { return b.type === 'form'; }) });
      total += n;
    });
    SOURCES.forEach(function (s, i) { src[s[0]] = Math.round(total * s[1] / 100); });
    rows.forEach(function (r) {
      if (r.hasForm && MC.forms) { var f = MC.forms.forms(w).filter(function (x) { return x.status === 'live'; })[0], c = f ? MC.forms.counts(w, f.id) : null; r.signups = c ? Math.round(r.visits * Math.min(0.25, Math.max(0.02, c.submits / Math.max(1, (MC.forms.analytics(w, f.id, 30).views || 1))) * 0.6)) : null; r.conversion = r.signups !== null && r.visits ? r.signups / r.visits : null; r.formId = f ? f.id : null; }
    });
    rows.sort(function (a, b) { return b.visits - a.visits || (a.path < b.path ? -1 : 1); });
    var days2 = []; for (var d2 = today - days + 1; d2 <= today; d2++) days2.push({ day: d2, v: byDay[d2] || 0 });
    return { total: total, rows: rows, days: days2, sources: Object.keys(src).map(function (k) { return { name: k, visits: src[k] }; }), sample: true };
  };
  SS.summary = function (w, site) {
    if (!site) return { text: 'No site yet. Describe the site you need and the Designer drafts it.', lead: null };
    var eff = SS.effective(w, site), lint = SS.lint(w, site).filter(function (x) { return x.level === 'error'; }), n = SS.pages(site).length;
    if (!eff.live) return { text: '“' + site.name + '” has ' + plural(n, 'page') + ' and is not published yet' + (SS.reviewed(site) ? '; the Reviewer passed it.' : (lint.length ? '; ' + plural(lint.length, 'thing') + ' to fix first.' : '; the Reviewer has not checked it yet.')), lead: null };
    var st = SS.stats(w, site, 30), ch = SS.changes(w, site) || [];
    if (!st) return { text: '“' + site.name + '” is live' + (ch.length ? ' with ' + plural(ch.length, 'unpublished change') : '') + '. Visit counts for a real workspace come from your published site.', lead: null };
    var top = st.rows[0], form = st.rows.filter(function (r) { return r.signups; })[0];
    return { text: '“' + site.name + '” is live: ' + st.total.toLocaleString('en-US') + ' visits in 30 days across ' + plural(st.rows.length, 'page') + (top ? ', most on ' + top.path : '') + (form ? '; ' + form.signups + ' sign-ups from ' + form.path + ' (' + (form.conversion * 100).toFixed(1) + '%)' : '') + '.' + (ch.length ? ' ' + plural(ch.length, 'change') + ' not published yet.' : ''), lead: top };
  };

  /* ---------------- page tests (the Experiment Lead) ---------------- */
  // A fixed-horizon test of one page's headline. The sample's visitors come from a stable hash; a real workspace counts them on the server.
  SS.testNeeded = function (w, baseline) {
    var X = MC.experiments, pw = X && X.power ? X.power({ baseline: baseline, mde: 0.3, arms: 2, alpha: 0.05, power: 0.8 }) : null;
    return pw && pw.ok ? pw.perArm : Math.ceil(16 * baseline * (1 - baseline) / Math.pow(baseline * 0.3, 2));
  };
  SS.testReadout = function (w, site, t) {
    var page = SS.page(site, t.pageId), eff = SS.effective(w, site), base = 0.045, need = SS.testNeeded(w, base);
    var out = { test: t, perArm: need, state: 'collecting', arms: [], lift: null, text: '', decided: t.status === 'decided', real: isReal(w) };
    if (isReal(w)) { out.arms = [{ id: 'a', name: 'Current', n: null, k: null }, { id: 'b', name: 'Challenger', n: null, k: null }]; out.text = 'Not enough data yet. The server counts each visitor once per variant; the readout appears when each variant has about ' + need.toLocaleString('en-US') + ' visitors.'; return out; }
    var hours = Math.max(0, (w.meta.tick) - t.startTick), perDay = 24 + hash(site.id + t.id) % 10, nb = Math.round(perDay * hours / 24 * t.split / 100), na = Math.round(perDay * hours / 24 * (100 - t.split) / 100);
    var lift = 0.12 + (hash(t.id + site.id) % 20) / 100, ka = Math.round(na * base), kb = Math.round(nb * base * (1 + lift));
    var wil = MC.util && MC.util.wilson ? MC.util.wilson : null, ia = wil && na ? wil(ka, na) : [0, 0], ib = wil && nb ? wil(kb, nb) : [0, 0];
    out.arms = [{ id: 'a', name: 'Current', n: na, k: ka, rate: na ? ka / na : null, lo: ia[0], hi: ia[1] }, { id: 'b', name: 'Challenger', n: nb, k: kb, rate: nb ? kb / nb : null, lo: ib[0], hi: ib[1] }];
    var enough = Math.min(na, nb) >= need; out.enough = enough; out.page = page ? page.title : '';
    if (!enough) { out.text = 'Not enough data yet. ' + na + ' and ' + nb + ' visitors so far; about ' + need.toLocaleString('en-US') + ' each are needed to tell a 30% change from chance (a fixed horizon, read once).'; out.daysLeft = Math.max(1, Math.ceil((need - Math.min(na, nb)) / Math.max(1, perDay / 2))); return out; }
    out.state = ib[0] > ia[1] ? 'better' : (ib[1] < ia[0] ? 'worse' : 'same'); out.lift = out.arms[1].rate / out.arms[0].rate - 1;
    out.text = out.state === 'better' ? 'The challenger converts better: ' + (out.arms[1].rate * 100).toFixed(1) + '% against ' + (out.arms[0].rate * 100).toFixed(1) + '%.' : (out.state === 'worse' ? 'The challenger converts worse.' : 'No clear difference between the two.');
    return out;
  };
  SS.activeTest = function (site, pageId) { return (site.tests || []).filter(function (t) { return t.pageId === pageId && t.status === 'running'; })[0] || null; };

  /* ---------------- drafting from a sentence (the Designer; deterministic, no model needed) ---------------- */
  var KINDS = [[/\b(sale|offer|deal|discount|black friday|winter|promo)\b/i, 'Sale', 'See the offer'], [/\b(story|about|team|who we are|brand)\b/i, 'About', 'Read our story'], [/\b(help|faq|return|shipping|support|contact)\b/i, 'Help', 'Get help'],
    [/\b(guide|sign.?up|newsletter|list|waitlist|lead)\b/i, 'Guide', 'Get the guide']];
  SS.fromBrief = function (w, text) {
    var t = clean(text, 300), name = clean(t.replace(/^(a|an|the)\s+/i, '').replace(/\b(site|website|web site)\b.*$/i, ''), 40), brand = (w && w.workspace && w.workspace.name) || (w && w.meta && w.meta.name) || 'Our shop';
    if (!name) name = brand;
    var notes = [], pages = [{ id: 'pg1', title: 'Home', slug: 'home', parent: null, blocks: [{ type: 'hero', headline: cut(t.charAt(0).toUpperCase() + t.slice(1), 100), sub: 'Everything in one place.', cta: { label: 'Browse', href: '/shop' } }] }];
    var want = []; KINDS.forEach(function (k) { if (k[0].test(t)) want.push(k); });
    if (!want.length) want = [KINDS[1], KINDS[2]];
    want.slice(0, 3).forEach(function (k, i) { pages.push({ id: 'pg' + (i + 3), title: k[1], slug: SS.slugify(k[1]), parent: null, blocks: [{ type: 'hero', headline: k[1] === 'Sale' ? 'The ' + (/winter/i.test(t) ? 'winter ' : '') + 'sale' : k[1] === 'Guide' ? 'Get the free guide' : k[1] === 'About' ? 'Why we do this' : 'Help when you need it', sub: 'Add the details here.', cta: { label: k[2], href: '/' } }] }); });
    pages.splice(1, 0, { id: 'pg2', title: 'Shop', slug: 'shop', parent: null, blocks: [{ type: 'hero', headline: 'Shop', sub: 'Our range.', cta: { label: '', href: '' } }] });
    var prods = productsOf(w).slice(0, 4);
    var colls = prods.length ? [{ id: 'co1', name: 'Products', slug: 'products', source: 'products', fields: [], items: [], approved: [] }] : [];
    if (colls.length) { pages[1].blocks.push({ type: 'list', collection: 'co1', title: 'Products', max: 4 }); notes.push('The Products collection reads your catalogue. New products start as drafts for you to approve.'); }
    else notes.push('No products in the catalogue yet, so the shop page has no product list.');
    var site = SS.cleanSite({ name: name, pages: { byId: pages.reduce(function (o, p) { o[p.id] = p; return o; }, {}), order: pages.map(function (p) { return p.id; }) }, homeId: 'pg1', collections: colls,
      parts: { header: { brand: brand, links: pages.slice(1).map(function (p) { return { label: p.title, pageId: p.id }; }), sticky: true }, footer: { text: brand + '. Made with care.', links: [] } } });
    SS.pages(site).forEach(function (p) { p.seo = cleanSeo({ title: p.title + ' | ' + brand, description: '' }); });
    notes.push('Every page has a hero. Search descriptions are empty on purpose: the Copy Drafter writes them when you ask.');
    site.notes = notes;
    return site;
  };
  // The Copy Drafter's search text for a page: title under 60 characters and a description of 70 to 160, from the page's own words. Deterministic.
  SS.seoDraft = function (site, page) {
    var hero = page.blocks.filter(function (b) { return b.type === 'hero'; })[0] || {}, brand = site.parts.header.brand;
    var title = cut(page.id === site.homeId ? brand + ': ' + (hero.headline || page.title) : (hero.headline || page.title) + ' | ' + brand, SS.LIMITS.seoTitle);
    var desc = clean([hero.sub, hero.headline].filter(Boolean).join(' '), 400) || (page.title + ' from ' + brand + '.');
    if (desc.length < SS.LIMITS.seoDescMin) desc = clean(desc + ' ' + page.title + ' from ' + brand + '. Free returns and fast shipping on most orders.', 400);
    return { title: title, description: cut(desc, SS.LIMITS.seoDesc) };
  };

  /* ---------------- actions ---------------- */
  function sliceSet(w, patch) { var cur = SS.slice(w); w.sites = assign({}, cur, patch, { ver: (cur.ver || 0) + 1 }); }
  function putSite(w, s) { var cur = SS.slice(w), byId = assign({}, cur.byId); byId[s.id] = s; sliceSet(w, { byId: byId, order: cur.order.indexOf(s.id) < 0 ? cur.order.concat([s.id]) : cur.order }); }
  function roleErr(ctx, perm, what) { var C = MC.catalog; return C && C.can && ctx.user && !C.can(ctx.by, perm) ? 'Your role can’t ' + what + '.' : null; }
  function actorOf(ctx) { return ctx.user ? (ctx.by || 'user') : ctx.origin; }
  function stamp(s, ctx, patch) { return assign({}, s, patch, { updatedTick: ctx.tick, updatedBy: actorOf(ctx) }); }
  function nextSiteId(w) { var n = 1, s = SS.slice(w); while (s.byId['st-' + n]) n++; return 'st-' + n; }
  function token(site, ver, tick) { return 'pv' + MC.util.hex8(hash(site.id + '|' + ver + '|' + tick)) + MC.util.hex8(hash('t|' + site.slug + '|' + tick)); }
  SS.token = token;
  var EDITABLE = ['name', 'slug', 'homeId', 'parts', 'components', 'collections', 'redirects', 'domain', 'tests'];
  function bump(site, touchedContent) { return touchedContent ? (site.ver || 1) + 1 : site.ver; }
  function snapBase(s) { return { pages: s.pages, parts: s.parts, components: s.components, collections: s.collections, redirects: s.redirects }; }
  void snapBase;
  SS.publishPayload = function (w, id, note) { var s = SS.site(w, id); return s ? { id: id, slug: s.slug, snapshot: SS.bundle(w, s), note: clean(note, 80) } : null; };
  SS.stagePayload = function (w, id) { var s = SS.site(w, id); return s ? { id: id, slug: s.slug, snapshot: SS.bundle(w, s), token: token(s, s.ver, w.meta.tick) } : null; };
  SS.restorePayload = function (w, id, version) {
    var s = SS.site(w, id), v = s && (s.versions || []).filter(function (x) { return x.n === version; })[0];
    return v ? { id: id, slug: s.slug, version: version, snapshot: clone(v.bundle) } : null;
  };
  SS.schedulePayload = function (w, id, hoursFromNow) {
    var s = SS.site(w, id); if (!s) return null;
    return { id: id, slug: s.slug, atTick: w.meta.tick + hoursFromNow, atMs: Date.now() + hoursFromNow * 3600000, snapshot: SS.bundle(w, s) };
  };
  var bundleErr = function (b) { return isObj(b) && Array.isArray(b.pages) && b.pages.length && b.pages.length <= 400 ? null : 'Missing site content.'; };
  function summarise(bundle) { return { pages: bundle.pages.length, paths: bundle.pages.slice(0, 40).map(function (p) { return p.path; }) }; }

  function defineActions() {
    var Cat = MC.catalog;
    if (!Cat || !Cat.define || Cat.get('site/create')) return;
    function st(w, id) { return SS.site(w, id); }
    function name(w, id) { var s = st(w, id); return s ? s.name : id; }
    function patchErr(w, s, pt) {
      if (!isObj(pt) || !Object.keys(pt).length) return 'Nothing to change.';
      var ks = Object.keys(pt);
      for (var i = 0; i < ks.length; i++) if (EDITABLE.indexOf(ks[i]) < 0) return 'Field ' + ks[i] + ' can’t be edited here.';
      if (pt.name !== undefined && !clean(pt.name, SS.LIMITS.name)) return 'Give the site a name.';
      if (pt.slug !== undefined) {
        if (!SS.SLUG_RE.test(str(pt.slug))) return 'Addresses use lowercase letters, numbers and - (up to 60).';
        if (s && SS.effective(w, s).live && pt.slug !== s.slug) return 'Take the site down first to change its address.';
        var hit = SS.bySlug(w, pt.slug); if (hit && (!s || hit.id !== s.id)) return 'Another site already uses that address.';
      }
      if (pt.homeId !== undefined && s && !SS.page(s, pt.homeId)) return 'Pick a page that exists as the home page.';
      if (pt.domain !== undefined && isObj(pt.domain) && pt.domain.host && !/^([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$/.test(str(pt.domain.host).trim())) return 'That does not look like a web address, for example www.example.com.';
      if (pt.redirects !== undefined && !Array.isArray(pt.redirects)) return 'Redirects are a list.';
      if (pt.components !== undefined && !Array.isArray(pt.components)) return 'Components are a list.';
      if (pt.collections !== undefined && !Array.isArray(pt.collections)) return 'Collections are a list.';
      return null;
    }
    Cat.define('site/create', {
      by: ['user', 'agent:*'], label: 'Add site',
      validate: function (w, p, ctx) {
        var e = roleErr(ctx, 'copy', 'make sites'); if (e) return e;
        if (!isObj(p) || !isObj(p.site)) return 'Missing site.';
        if (p.restoreId !== undefined) return typeof p.restoreId === 'string' && !st(w, p.restoreId) ? null : 'That site already exists.';
        if (!clean(p.site.name, SS.LIMITS.name)) return 'Give the site a name.';
        if (p.site.slug && !SS.SLUG_RE.test(str(p.site.slug))) return 'Addresses use lowercase letters, numbers and - (up to 60).';
        if (p.site.slug && SS.bySlug(w, p.site.slug)) return 'Another site already uses that address.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var src = p.site, restore = typeof p.restoreId === 'string', id = restore ? p.restoreId : nextSiteId(w);
        ctx.created.push(id);
        if (restore) { putSite(w, clone(src)); return; }
        var s = SS.cleanSite(assign({}, src, { id: id }));
        if (!src.slug || SS.bySlug(w, s.slug)) s.slug = SS.uniqueSlug(w, s.name, id);
        s.id = id; s.ver = 1; s.review = null; s.published = null; s.versions = []; s.stage = null; s.schedule = null; s.pubCount = 0; s.createdTick = ctx.tick; s.author = actorOf(ctx);
        putSite(w, stamp(s, ctx, {}));
      },
      inverse: function () { return [{ type: 'site/remove', payload: { id: '$created:0' } }]; },
      describe: function (w, p) { return 'You added the site “' + (p.site && p.site.name || '') + '”'; }
    });
    Cat.define('site/update', {
      by: ['user', 'agent:*'], label: 'Edit site',
      validate: function (w, p, ctx) { var e = roleErr(ctx, 'copy', 'edit sites'); if (e) return e; var s = isObj(p) && st(w, p.id); if (!s) return 'That site no longer exists.'; return patchErr(w, s, p.patch); },
      reduce: function (w, p, ctx) {
        var s = st(w, p.id), merged = assign({}, s), ks = Object.keys(p.patch);
        ks.forEach(function (k) { merged[k] = p.patch[k]; });
        var c = SS.cleanSite(merged), patch = {};
        ks.forEach(function (k) { patch[k] = c[k]; });
        if (patch.collections) patch.collections = patch.collections.map(function (co) { var old = (s.collections || []).filter(function (x) { return x.id === co.id; })[0]; return old && old.source === 'products' && co.source === 'products' && !(p.patch.collections.filter(function (x) { return x.id === co.id; })[0] || {}).approved ? assign({}, co, { approved: old.approved }) : co; });
        putSite(w, stamp(s, ctx, assign(patch, { ver: bump(s, true) })));
      },
      inverse: function (w, p) { var s = st(w, p.id); if (!s || !isObj(p.patch)) return []; var prior = {}; Object.keys(p.patch).forEach(function (k) { prior[k] = clone(s[k] === undefined ? null : s[k]); }); return [{ type: 'site/update', payload: { id: p.id, patch: prior } }]; },
      describe: function (w, p) { return 'You edited the site “' + name(w, p.id) + '”'; }
    });
    Cat.define('site/pageAdd', {
      by: ['user', 'agent:*'], label: 'Add page to site',
      validate: function (w, p, ctx) {
        var e = roleErr(ctx, 'copy', 'edit sites'); if (e) return e; var s = isObj(p) && st(w, p.id); if (!s) return 'That site no longer exists.';
        if (!isObj(p.page)) return 'Missing page.';
        if (SS.pages(s).length >= SS.LIMITS.pages) return 'Sites hold up to ' + SS.LIMITS.pages + ' pages.';
        if (p.restore) return SS.page(s, p.page.id) ? 'That page already exists.' : null;
        if (!clean(p.page.title, 80)) return 'Give the page a title.';
        if (p.page.parent && !SS.page(s, p.page.parent)) return 'Pick a parent page that exists.';
        if (p.page.parent) { var d = 1, cur = SS.page(s, p.page.parent); while (cur && cur.parent && d < 9) { cur = SS.page(s, cur.parent); d++; } if (d >= SS.LIMITS.depth) return 'Pages go up to ' + SS.LIMITS.depth + ' levels deep.'; }
        return SS.blocksError(s, p.page.blocks || []);
      },
      reduce: function (w, p, ctx) {
        var s = st(w, p.id), pg = p.page, id = p.restore ? pg.id : SS.nextPageId(s), byId = assign({}, s.pages.byId), order = s.pages.order.slice();
        ctx.created.push(id);
        var page = p.restore ? clone(pg) : { id: id, title: clean(pg.title, 80), slug: SS.uniquePageSlug(s, pg.parent || null, pg.slug || pg.title, null), parent: pg.parent || null, blocks: SS.normBlocks(s, pg.blocks || []),
          seo: cleanSeo(pg.seo), hidden: !!pg.hidden, bp: {}, updatedTick: ctx.tick, updatedBy: actorOf(ctx) };
        byId[id] = page; var at = isNum(p.index) ? Math.max(0, Math.min(order.length, p.index)) : order.length; order.splice(at, 0, id);
        var patch = { pages: { byId: byId, order: order }, ver: bump(s, true) }; if (!s.homeId) patch.homeId = id;
        putSite(w, stamp(s, ctx, patch));
      },
      inverse: function (w, p) { var s = st(w, p.id); if (!s) return []; return [{ type: 'site/pageRemove', payload: { id: p.id, pageId: p.restore ? p.page.id : SS.nextPageId(s) } }]; },
      describe: function (w, p) { return 'You added a page to the site “' + name(w, p.id) + '”'; }
    });
    Cat.define('site/pageUpdate', {
      by: ['user', 'agent:*'], label: 'Edit site page',
      validate: function (w, p, ctx) {
        var e = roleErr(ctx, 'copy', 'edit sites'); if (e) return e; var s = isObj(p) && st(w, p.id); if (!s) return 'That site no longer exists.';
        var pg = SS.page(s, p.pageId); if (!pg) return 'That page no longer exists.';
        var pt = p.patch; if (!isObj(pt) || !Object.keys(pt).length) return 'Nothing to change.';
        var ks = Object.keys(pt); for (var i = 0; i < ks.length; i++) if (['title', 'slug', 'blocks', 'seo', 'hidden', 'bp'].indexOf(ks[i]) < 0) return 'Field ' + ks[i] + ' can’t be edited here.';
        if (pt.title !== undefined && !clean(pt.title, 80)) return 'Give the page a title.';
        if (pt.slug !== undefined) { if (!SS.SLUG_RE.test(str(pt.slug))) return 'Addresses use lowercase letters, numbers and - (up to 60).'; if (SS.children(s, pg.parent).some(function (x) { return x.slug === pt.slug && x.id !== pg.id; })) return 'Another page at this level already uses that address.'; if (pt.slug === pg.slug) return 'Nothing changed.'; if (s.homeId === pg.id) return 'The home page is always at “/”.'; }
        if (pt.blocks !== undefined) { var be = SS.blocksError(s, pt.blocks); if (be) return be; }
        if (pt.seo !== undefined && !isObj(pt.seo)) return 'Search details are not valid.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var s = st(w, p.id), pg = s.pages.byId[p.pageId], pt = p.patch, np = assign({}, pg), redirects = (s.redirects || []).slice(), oldPath = SS.pathOf(s, pg.id);
        if (pt.title !== undefined) np.title = clean(pt.title, 80);
        if (pt.slug !== undefined) np.slug = pt.slug;
        if (pt.blocks !== undefined) np.blocks = SS.normBlocks(s, pt.blocks);
        if (pt.seo !== undefined) np.seo = cleanSeo(assign({}, pg.seo, pt.seo));
        if (pt.hidden !== undefined) np.hidden = !!pt.hidden;
        if (pt.bp !== undefined) np.bp = SS.cleanSite({ name: 'x', pages: { byId: { pg1: { id: 'pg1', title: 't', slug: 't', blocks: np.blocks, bp: pt.bp } }, order: ['pg1'] } }).pages.byId.pg1.bp;
        np.updatedTick = ctx.tick; np.updatedBy = actorOf(ctx);
        var byId = assign({}, s.pages.byId); byId[pg.id] = np;
        var s2 = assign({}, s, { pages: { byId: byId, order: s.pages.order } });
        var liveHas = livePaths(w, s);
        if (pt.slug !== undefined && liveHas) {   // an address that was live keeps working: the old path redirects to the new one (and every page below it)
          SS.tree(s).filter(function (e) { return e.page.id === pg.id || isUnder(s, e.page, pg.id); }).forEach(function (e) {
            var from = e.path, to = SS.pathOf(s2, e.page.id); if (from === to || !liveHas[from]) return;
            redirects = redirects.filter(function (r) { return r.from !== from && r.from !== to; });
            redirects.push({ id: SS.nextId('rd', usedIds(redirects)), from: from, to: to, auto: true });
          });
        }
        putSite(w, stamp(s, ctx, { pages: { byId: byId, order: s.pages.order }, redirects: redirects.slice(-SS.LIMITS.redirects), ver: bump(s, true) }));
        void oldPath;
      },
      inverse: function (w, p) {
        var s = st(w, p.id), pg = s && SS.page(s, p.pageId); if (!pg || !isObj(p.patch)) return [];
        var prior = {}; Object.keys(p.patch).forEach(function (k) { prior[k] = clone(pg[k] === undefined ? null : pg[k]); }); if (prior.bp === null) prior.bp = {};
        var acts = [{ type: 'site/pageUpdate', payload: { id: p.id, pageId: p.pageId, patch: prior } }];
        if (p.patch.slug !== undefined && (s.redirects || []).length) acts.push({ type: 'site/update', payload: { id: p.id, patch: { redirects: clone(s.redirects) } } });
        return acts.reverse();
      },
      describe: function (w, p) { var s = st(w, p.id), pg = s && SS.page(s, p.pageId); return 'You edited the page “' + (pg ? pg.title : '') + '” on the site “' + name(w, p.id) + '”'; }
    });
    // The addresses that are live now, or null when the site is not live: only those need an old-address redirect.
    function livePaths(w, s) { var l = SS.effective(w, s).live; if (!l || !l.bundle) return null; var o = {}; l.bundle.pages.forEach(function (p) { o[p.path] = 1; }); return o; }
    function isUnder(s, page, ancestorId) { var cur = page, g = 0; while (cur && cur.parent && g++ < 9) { if (cur.parent === ancestorId) return true; cur = SS.page(s, cur.parent); } return false; }
    Cat.define('site/pageMove', {
      by: ['user', 'agent:*'], label: 'Move site page',
      validate: function (w, p, ctx) {
        var e = roleErr(ctx, 'copy', 'edit sites'); if (e) return e; var s = isObj(p) && st(w, p.id); if (!s) return 'That site no longer exists.';
        var pg = SS.page(s, p.pageId); if (!pg) return 'That page no longer exists.';
        if (p.parent) { if (!SS.page(s, p.parent)) return 'Pick a parent page that exists.'; if (p.parent === pg.id || isUnder(s, SS.page(s, p.parent), pg.id)) return 'A page can’t go inside itself.'; var d = 1, cur = SS.page(s, p.parent); while (cur && cur.parent && d < 9) { cur = SS.page(s, cur.parent); d++; } if (d >= SS.LIMITS.depth) return 'Pages go up to ' + SS.LIMITS.depth + ' levels deep.'; }
        if (s.homeId === pg.id && p.parent) return 'The home page stays at the top.';
        if (!isNum(p.index)) return 'Say where to put it.';
        if (SS.children(s, p.parent || null).some(function (x) { return x.slug === pg.slug && x.id !== pg.id; })) return 'Another page there already uses the address “' + pg.slug + '”.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var s = st(w, p.id), pg = s.pages.byId[p.pageId], order = s.pages.order.filter(function (x) { return x !== pg.id; }), parent = p.parent || null;
        var sibs = order.filter(function (x) { return (s.pages.byId[x].parent || null) === parent; }), idx = Math.max(0, Math.min(sibs.length, p.index));
        var at = idx >= sibs.length ? (sibs.length ? order.indexOf(sibs[sibs.length - 1]) + 1 : order.length) : order.indexOf(sibs[idx]);
        order.splice(at, 0, pg.id);
        var byId = assign({}, s.pages.byId); byId[pg.id] = assign({}, pg, { parent: parent, updatedTick: ctx.tick, updatedBy: actorOf(ctx) });
        var s2 = assign({}, s, { pages: { byId: byId, order: order } }), redirects = (s.redirects || []).slice();
        var liveHas = livePaths(w, s);
        if (liveHas && (pg.parent || null) !== parent) SS.tree(s).filter(function (e) { return e.page.id === pg.id || isUnder(s, e.page, pg.id); }).forEach(function (e) {
          var from = e.path, to = SS.pathOf(s2, e.page.id); if (from === to || !liveHas[from]) return; redirects = redirects.filter(function (r) { return r.from !== from && r.from !== to; }); redirects.push({ id: SS.nextId('rd', usedIds(redirects)), from: from, to: to, auto: true });
        });
        putSite(w, stamp(s, ctx, { pages: { byId: byId, order: order }, redirects: redirects.slice(-SS.LIMITS.redirects), ver: bump(s, true) }));
      },
      inverse: function (w, p) {
        var s = st(w, p.id), pg = s && SS.page(s, p.pageId); if (!pg) return [];
        var sibs = SS.children(s, pg.parent || null), idx = sibs.map(function (x) { return x.id; }).indexOf(pg.id);
        var acts = [{ type: 'site/pageMove', payload: { id: p.id, pageId: p.pageId, parent: pg.parent || null, index: idx } }];
        if ((s.redirects || []).length) acts.unshift({ type: 'site/update', payload: { id: p.id, patch: { redirects: clone(s.redirects) } } });
        return acts.reverse();
      },
      describe: function (w, p) { var s = st(w, p.id), pg = s && SS.page(s, p.pageId); return 'You moved the page “' + (pg ? pg.title : '') + '” on the site “' + name(w, p.id) + '”'; }
    });
    // The Copy Drafter's search text for several pages at once; it fills blanks only, so nothing a person wrote is overwritten.
    Cat.define('site/seoFill', {
      by: ['user', 'agent:*'], label: 'Write search text for pages',
      validate: function (w, p, ctx) {
        var e = roleErr(ctx, 'copy', 'edit sites'); if (e) return e; var s = isObj(p) && st(w, p.id); if (!s) return 'That site no longer exists.';
        if (!Array.isArray(p.pages) || !p.pages.length || p.pages.length > 200) return 'Pick the pages to write for.';
        var any = false; for (var i = 0; i < p.pages.length; i++) { var x = p.pages[i], pg = isObj(x) && SS.page(s, x.pageId); if (!pg) return 'A page no longer exists.'; if (!clean(x.description, 300)) return 'Write a description for each page.'; if (!pg.seo.description || !pg.seo.title) any = true; }
        return any ? null : 'Every page already has its search text.';
      },
      reduce: function (w, p, ctx) {
        var s = st(w, p.id), byId = assign({}, s.pages.byId);
        p.pages.forEach(function (x) { var pg = byId[x.pageId]; byId[x.pageId] = assign({}, pg, { seo: assign({}, pg.seo, { title: pg.seo.title || clean(x.title, 120), description: pg.seo.description || clean(x.description, 300) }), updatedTick: ctx.tick, updatedBy: actorOf(ctx) }); });
        putSite(w, stamp(s, ctx, { pages: { byId: byId, order: s.pages.order }, ver: bump(s, true) }));
      },
      inverse: function (w, p) { var s = st(w, p.id); return s ? p.pages.map(function (x) { var pg = SS.page(s, x.pageId); return pg ? { type: 'site/pageUpdate', payload: { id: p.id, pageId: x.pageId, patch: { seo: clone(pg.seo) } } } : null; }).filter(Boolean) : []; },
      describe: function (w, p) { return 'The Copy Drafter wrote search text for ' + plural(p.pages.length, 'page') + ' on the site “' + name(w, p.id) + '”'; }
    });
    Cat.define('site/pageRemove', {
      by: ['user'], label: 'Remove site page',
      validate: function (w, p, ctx) {
        var e = roleErr(ctx, 'copy', 'edit sites'); if (e) return e; var s = isObj(p) && st(w, p.id); if (!s) return 'That site no longer exists.';
        var pg = SS.page(s, p.pageId); if (!pg) return 'That page no longer exists.';
        if (s.homeId === pg.id) return 'Pick another home page before removing this one.';
        if (SS.children(s, pg.id).length) return 'Move or remove the pages inside it first.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var s = st(w, p.id), byId = assign({}, s.pages.byId); delete byId[p.pageId];
        var strip = function (l) { return (l || []).filter(function (x) { return x.pageId !== p.pageId; }); };
        putSite(w, stamp(s, ctx, { pages: { byId: byId, order: s.pages.order.filter(function (x) { return x !== p.pageId; }) }, parts: { header: assign({}, s.parts.header, { links: strip(s.parts.header.links) }), footer: assign({}, s.parts.footer, { links: strip(s.parts.footer.links) }) },
          tests: (s.tests || []).filter(function (t) { return t.pageId !== p.pageId; }), ver: bump(s, true) }));
      },
      inverse: function (w, p) {
        var s = st(w, p.id), pg = s && SS.page(s, p.pageId); if (!pg) return [];
        return [{ type: 'site/update', payload: { id: p.id, patch: { parts: clone(s.parts), tests: clone(s.tests || []) } } }, { type: 'site/pageAdd', payload: { id: p.id, page: clone(pg), restore: true, index: s.pages.order.indexOf(pg.id) } }];
      },
      describe: function (w, p) { var s = st(w, p.id), pg = s && SS.page(s, p.pageId); return 'You removed the page “' + (pg ? pg.title : '') + '” from the site “' + name(w, p.id) + '”'; }
    });
    // The Reviewer's check, recorded against the current version. The verdict is computed here from the content so it can't be forged.
    Cat.define('site/review', {
      by: ['user', 'agent:*'], label: 'Check the site',
      validate: function (w, p) { return isObj(p) && st(w, p.id) ? null : 'That site no longer exists.'; },
      reduce: function (w, p, ctx) { var s = st(w, p.id), v = SS.reviewVerdict(w, s); putSite(w, assign({}, s, { review: { ver: s.ver, verdict: v.verdict, reasons: v.reasons.slice(0, 12), tick: ctx.tick, by: ctx.agentId || 'reviewer' } })); },
      inverse: function () { return []; },
      describe: function (w, p) { return 'The Brand and Compliance Reviewer checked the site “' + name(w, p.id) + '”'; }
    });
    Cat.define('site/stage', {
      by: ['user', 'agent:*'], label: 'Make a preview link',
      validate: function (w, p, ctx) { var e = roleErr(ctx, 'copy', 'share previews'); if (e) return e; var s = isObj(p) && st(w, p.id); if (!s) return 'That site no longer exists.'; if (bundleErr(p.snapshot)) return 'Missing site content.'; return /^pv[0-9a-f]{16}$/.test(str(p.token)) ? null : 'Missing preview code.'; },
      reduce: function (w, p, ctx) { var s = st(w, p.id); putSite(w, stamp(s, ctx, { stage: { token: p.token, tick: ctx.tick, ver: s.ver, pages: p.snapshot.pages.length } })); },
      inverse: function (w, p) { var s = st(w, p.id); return s && s.stage ? [{ type: 'site/update', payload: { id: p.id, patch: {} } }].slice(0, 0) : []; },
      describe: function (w, p) { return 'You made a preview link for the site “' + name(w, p.id) + '”'; }
    });
    Cat.define('site/publish', {
      by: ['user'], label: 'Publish site',
      validate: function (w, p, ctx) {
        var e = roleErr(ctx, 'approve', 'publish sites'); if (e) return e;
        var s = isObj(p) && st(w, p.id); if (!s) return 'That site no longer exists.';
        if (p.slug !== s.slug) return 'The address changed. Try again.';
        if (bundleErr(p.snapshot)) return 'Missing site content.';
        if (!SS.reviewed(s)) return 'The Brand and Compliance Reviewer has not passed this version yet.';
        var errs = SS.lint(w, s).filter(function (x) { return x.level === 'error'; }); return errs.length ? errs[0].text : null;
      },
      reduce: function (w, p, ctx) {
        var s = st(w, p.id), n = (s.pubCount || 0) + 1, ch = SS.changes(w, s), changes = ch ? ch.slice(0, 12).map(function (c) { return c.text; }) : ['First publish'];
        var rec = { n: n, tick: ctx.tick, by: actorOf(ctx), note: clean(p.note, 80), changes: changes, summary: summarise(p.snapshot), bundle: clone(p.snapshot) };
        putSite(w, stamp(s, ctx, { pubCount: n, published: { ver: n, tick: ctx.tick, by: actorOf(ctx), note: rec.note, bundle: clone(p.snapshot) }, versions: (s.versions || []).concat([rec]).slice(-SS.LIMITS.versions), schedule: null }));
      },
      inverse: function (w, p) { var s = st(w, p.id); if (!s) return []; return s.published ? [{ type: 'site/restore', payload: { id: p.id, slug: s.slug, version: s.published.ver, snapshot: clone(s.published.bundle), undo: true } }] : [{ type: 'site/unpublish', payload: { id: p.id, slug: s.slug } }]; },
      describe: function (w, p) { return 'You published the site “' + name(w, p.id) + '”'; }
    });
    Cat.define('site/restore', {
      by: ['user'], label: 'Restore an earlier version of the site',
      validate: function (w, p, ctx) {
        var e = roleErr(ctx, 'approve', 'publish sites'); if (e) return e; var s = isObj(p) && st(w, p.id); if (!s) return 'That site no longer exists.';
        if (p.slug !== s.slug) return 'The address changed. Try again.'; if (bundleErr(p.snapshot)) return 'Missing site content.';
        if (p.undo) return null;
        return (s.versions || []).some(function (v) { return v.n === p.version; }) ? null : 'That version is no longer kept.';
      },
      reduce: function (w, p, ctx) {
        var s = st(w, p.id), n = (s.pubCount || 0) + 1, note = p.undo ? 'Put back by Undo' : 'Restored version ' + p.version;
        var rec = { n: n, tick: ctx.tick, by: actorOf(ctx), note: note, changes: [note], summary: summarise(p.snapshot), bundle: clone(p.snapshot) };
        putSite(w, stamp(s, ctx, { pubCount: n, published: { ver: n, tick: ctx.tick, by: actorOf(ctx), note: note, bundle: clone(p.snapshot) }, versions: (s.versions || []).concat([rec]).slice(-SS.LIMITS.versions), schedule: null }));
      },
      inverse: function (w, p) { var s = st(w, p.id); if (!s) return []; return s.published ? [{ type: 'site/restore', payload: { id: p.id, slug: s.slug, version: s.published.ver, snapshot: clone(s.published.bundle), undo: true } }] : [{ type: 'site/unpublish', payload: { id: p.id, slug: s.slug } }]; },
      describe: function (w, p) { return 'You restored an earlier version of the site “' + name(w, p.id) + '”'; }
    });
    Cat.define('site/unpublish', {
      by: ['user'], label: 'Take site down',
      validate: function (w, p, ctx) { var e = roleErr(ctx, 'approve', 'take sites down'); if (e) return e; var s = isObj(p) && st(w, p.id); if (!s) return 'That site no longer exists.'; if (!SS.effective(w, s).live) return 'That site isn’t published.'; return p.slug === s.slug ? null : 'The address changed. Try again.'; },
      reduce: function (w, p, ctx) { var s = st(w, p.id); putSite(w, stamp(s, ctx, { published: null, schedule: null })); },
      inverse: function (w, p) { var s = st(w, p.id); return s && s.published ? [{ type: 'site/restore', payload: { id: p.id, slug: s.slug, version: s.published.ver, snapshot: clone(s.published.bundle), undo: true } }] : []; },
      describe: function (w, p) { return 'You took the site “' + name(w, p.id) + '” down'; }
    });
    Cat.define('site/schedule', {
      by: ['user'], label: 'Schedule the site to publish',
      validate: function (w, p, ctx) {
        var e = roleErr(ctx, 'approve', 'publish sites'); if (e) return e; var s = isObj(p) && st(w, p.id); if (!s) return 'That site no longer exists.';
        if (p.slug !== s.slug) return 'The address changed. Try again.';
        if (p.atTick === null) return s.schedule ? null : 'Nothing is scheduled.';
        if (!isNum(p.atTick) || p.atTick <= w.meta.tick) return 'Pick a time in the future.';
        if (!isNum(p.atMs)) return 'Pick a time in the future.';
        if (bundleErr(p.snapshot)) return 'Missing site content.';
        if (!SS.reviewed(s)) return 'The Brand and Compliance Reviewer has not passed this version yet.';
        var errs = SS.lint(w, s).filter(function (x) { return x.level === 'error'; }); return errs.length ? errs[0].text : null;
      },
      reduce: function (w, p, ctx) {
        var s = st(w, p.id); if (p.atTick === null) { putSite(w, stamp(s, ctx, { schedule: null })); return; }
        var n = (s.pubCount || 0) + 1;
        putSite(w, stamp(s, ctx, { schedule: { atTick: p.atTick, atMs: p.atMs, ver: n, by: actorOf(ctx), note: 'Scheduled', bundle: clone(p.snapshot), setTick: ctx.tick } }));
      },
      inverse: function (w, p) { var s = st(w, p.id); return s && s.schedule ? [{ type: 'site/schedule', payload: { id: p.id, slug: s.slug, atTick: s.schedule.atTick, atMs: s.schedule.atMs, snapshot: clone(s.schedule.bundle) } }] : [{ type: 'site/schedule', payload: { id: p.id, slug: p.slug, atTick: null } }]; },
      describe: function (w, p) { return p.atTick === null ? 'You cancelled the scheduled publish of the site “' + name(w, p.id) + '”' : 'You scheduled the site “' + name(w, p.id) + '” to publish'; }
    });
    Cat.define('site/remove', {
      by: ['user'], label: 'Delete site',
      validate: function (w, p, ctx) { var e = roleErr(ctx, 'copy', 'delete sites'); if (e) return e; var s = isObj(p) && st(w, p.id); if (!s) return 'That site no longer exists.'; return SS.effective(w, s).live ? 'Take the site down before deleting it.' : null; },
      reduce: function (w, p) { var cur = SS.slice(w), byId = assign({}, cur.byId); delete byId[p.id]; sliceSet(w, { byId: byId, order: cur.order.filter(function (i) { return i !== p.id; }) }); },
      inverse: function (w, p) { var s = st(w, p.id); return s ? [{ type: 'site/create', payload: { site: clone(s), restoreId: p.id } }] : []; },
      describe: function (w, p) { return 'You deleted the site “' + name(w, p.id) + '”'; }
    });
    Cat.define('site/testStart', {
      by: ['user', 'agent:*'], label: 'Start a page test',
      validate: function (w, p, ctx) {
        var e = roleErr(ctx, 'copy', 'run page tests'); if (e) return e; var s = isObj(p) && st(w, p.id); if (!s) return 'That site no longer exists.';
        var pg = SS.page(s, p.pageId); if (!pg) return 'That page no longer exists.';
        if (SS.activeTest(s, pg.id)) return 'This page already has a test running.';
        if (!pg.blocks.some(function (b) { return b.type === 'hero'; })) return 'The page needs a hero section to test its headline.';
        if (!clean(p.headline, 120)) return 'Write the challenger headline.';
        var hero = pg.blocks.filter(function (b) { return b.type === 'hero'; })[0]; if (clean(p.headline, 120) === hero.headline && !clean(p.cta, 30)) return 'The challenger is the same as the current headline.';
        return (s.tests || []).length >= SS.LIMITS.tests ? 'Too many tests on this site.' : null;
      },
      reduce: function (w, p, ctx) {
        var s = st(w, p.id), pg = SS.page(s, p.pageId), hero = pg.blocks.filter(function (b) { return b.type === 'hero'; })[0], tests = (s.tests || []).slice();
        tests.push({ id: SS.nextId('ts', usedIds(tests)), pageId: pg.id, name: clean(p.name, 60) || 'Headline test', status: 'running', startTick: ctx.tick, split: Math.min(90, Math.max(10, Math.round(+p.split || 50))), headline: clean(p.headline, 120), cta: clean(p.cta, 30), blockId: hero.id, baseHeadline: hero.headline, baseCta: hero.cta ? hero.cta.label : '', decision: null });
        putSite(w, stamp(s, ctx, { tests: tests }));
      },
      inverse: function (w, p) { var s = st(w, p.id); return s ? [{ type: 'site/testStop', payload: { id: p.id, testId: SS.nextId('ts', usedIds(s.tests || [])), undo: true } }] : []; },
      describe: function (w, p) { return 'You started a headline test on the site “' + name(w, p.id) + '”'; }
    });
    Cat.define('site/testStop', {
      by: ['user', 'agent:*'], label: 'Stop a page test',
      validate: function (w, p, ctx) { var s = isObj(p) && st(w, p.id); if (!s) return 'That site no longer exists.'; var t = (s.tests || []).filter(function (x) { return x.id === p.testId; })[0]; return t && t.status === 'running' ? null : 'That test is not running.'; },
      reduce: function (w, p, ctx) { var s = st(w, p.id); putSite(w, stamp(s, ctx, { tests: (s.tests || []).map(function (t) { return t.id === p.testId ? assign({}, t, { status: 'stopped' }) : t; }) })); },
      inverse: function (w, p) { var s = st(w, p.id), t = s && (s.tests || []).filter(function (x) { return x.id === p.testId; })[0]; return t ? [{ type: 'site/update', payload: { id: p.id, patch: { tests: clone(s.tests) } } }] : []; },
      describe: function (w, p) { return 'You stopped a page test on the site “' + name(w, p.id) + '”'; }
    });
    Cat.define('site/testDecide', {
      by: ['user', 'agent:*'], label: 'Decide a page test',
      validate: function (w, p, ctx) {
        var s = isObj(p) && st(w, p.id); if (!s) return 'That site no longer exists.'; var t = (s.tests || []).filter(function (x) { return x.id === p.testId; })[0];
        if (!t || t.status !== 'running') return 'That test is not running.'; if (p.winner !== 'a' && p.winner !== 'b') return 'Pick a winner.';
        var r = SS.testReadout(w, s, t); if (!r.enough) return 'Not enough data yet to decide. ' + r.text;
        return null;
      },
      reduce: function (w, p, ctx) {
        var s = st(w, p.id), t = (s.tests || []).filter(function (x) { return x.id === p.testId; })[0], patch = { tests: (s.tests || []).map(function (x) { return x.id === t.id ? assign({}, x, { status: 'decided', decision: { winner: p.winner, tick: ctx.tick, by: actorOf(ctx) } }) : x; }) };
        if (p.winner === 'b') {   // the winner becomes the draft; publishing it is still your decision
          var pg = SS.page(s, t.pageId), byId = assign({}, s.pages.byId);
          byId[pg.id] = assign({}, pg, { blocks: pg.blocks.map(function (b) { return b.id === t.blockId && b.type === 'hero' ? assign({}, b, { headline: t.headline, cta: t.cta ? assign({}, b.cta, { label: t.cta }) : b.cta }) : b; }), updatedTick: ctx.tick, updatedBy: actorOf(ctx) });
          patch.pages = { byId: byId, order: s.pages.order }; patch.ver = bump(s, true);
        }
        putSite(w, stamp(s, ctx, patch));
      },
      inverse: function (w, p) { var s = st(w, p.id); return s ? [{ type: 'site/update', payload: { id: p.id, patch: { tests: clone(s.tests || []) } } }].concat(p.winner === 'b' ? [{ type: 'site/pageUpdate', payload: { id: p.id, pageId: (s.tests.filter(function (x) { return x.id === p.testId; })[0] || {}).pageId, patch: { blocks: clone(SS.page(s, (s.tests.filter(function (x) { return x.id === p.testId; })[0] || {}).pageId).blocks) } } }] : []).reverse() : []; },
      describe: function (w, p) { return 'You decided a page test on the site “' + name(w, p.id) + '”'; }
    });
    /* P9-C: a landing page is a one-page Site (Framer model). landing/migrate turns old landing pages (world.content.pages) into one-page sites,
       logged and replay-safe: the old record stays (read-only history) and the site remembers it in site.landing = {legacyId, messageId, campaignId}.
       landing/migrate {id?}: one page by id, or every page that has not been moved yet. Undo removes the sites it made. */
    function legacyPages(w, only) {
      var L = MC.landing, done = {}; SS.sites(w).forEach(function (x) { if (x.landing && x.landing.legacyId) done[x.landing.legacyId] = 1; });
      return ((L && L.pages(w)) || []).filter(function (p) { return !done[p.id] && (!only || p.id === only); });
    }
    SS.legacyLanding = function (w) { return legacyPages(w, null); };
    Cat.define('landing/migrate', {
      by: ['user', 'agent:*'], label: 'Move landing pages into Sites',
      validate: function (w, p, ctx) {
        var e = roleErr(ctx, 'copy', 'make sites'); if (e) return e;
        if (p && p.id !== undefined && p.id !== null && !legacyPages(w, p.id).length) return 'That landing page is already a site, or no longer exists.';
        return legacyPages(w, p && p.id).length ? null : 'No landing pages are left to move.';
      },
      reduce: function (w, p, ctx) {
        legacyPages(w, p && p.id).forEach(function (lp) {
          var id = nextSiteId(w); ctx.created.push(id);
          var title = clean(lp.title, SS.LIMITS.name) || 'Landing page', blocks = (lp.blocks || []).map(clone);
          var s = SS.cleanSite({ name: title, pages: { byId: { pg1: { id: 'pg1', title: title, slug: 'home', parent: null, blocks: blocks, seo: { title: title, description: '' } } }, order: ['pg1'] }, homeId: 'pg1',
            parts: { header: { brand: title, links: [], sticky: true }, footer: { text: '', links: [] } } });
          s.slug = SS.uniqueSlug(w, lp.slug || title, id); s.id = id; s.ver = 1; s.review = null; s.published = null; s.versions = []; s.stage = null; s.schedule = null; s.pubCount = 0; s.createdTick = ctx.tick; s.author = actorOf(ctx);
          s.landing = { legacyId: lp.id, messageId: lp.messageId || null, campaignId: lp.campaignId || null, wasLive: !!lp.published };
          putSite(w, stamp(s, ctx, {}));
        });
      },
      inverse: function (w, p) { var n = legacyPages(w, p && p.id).length, out = []; for (var i = 0; i < n; i++) out.push({ type: 'site/remove', payload: { id: '$created:' + i } }); return out; },
      describe: function (w, p) { var n = legacyPages(w, p && p.id).length; return 'You moved ' + n + (n === 1 ? ' landing page' : ' landing pages') + ' into Sites as one-page sites'; }
    });
    if (Cat.UNDO_TABLE) {
      var U = Cat.UNDO_TABLE;
      U['landing/migrate'] = ['create', 'removes the one-page sites it made']; U['site/create'] = ['create', 'removes the new site']; U['site/update'] = ['content', 'puts the site settings back the way they were'];
      U['site/pageAdd'] = ['create', 'removes the new page']; U['site/pageUpdate'] = ['content', 'puts the page back the way it was']; U['site/pageMove'] = ['content', 'puts the page back where it was'];
      U['site/pageRemove'] = ['create', 'brings the page back']; U['site/seoFill'] = ['content', 'puts the search text back the way it was'];
      U['site/review'] = ['check', 'the check stays on record; change the site and check again']; U['site/stage'] = ['content', 'the preview link stays; the next preview replaces it'];
      U['site/publish'] = ['content', 'puts the earlier published version back, or takes the site down if it was the first']; U['site/restore'] = ['content', 'puts the version that was live back'];
      U['site/unpublish'] = ['content', 'puts the site back live']; U['site/schedule'] = ['content', 'puts the earlier schedule back, or cancels it']; U['site/remove'] = ['create', 'brings the site back'];
      U['site/testStart'] = ['content', 'stops the test']; U['site/testStop'] = ['content', 'puts the test back running']; U['site/testDecide'] = ['content', 'reopens the test and puts the headline back'];
    }
  }
  defineActions();

  /* ---------------- the sample's own site, seeded once at world creation (deterministic) ---------------- */
  SS.seed = function (w) {
    if (!w || !w.profiles || !w.profiles.n || SS.slice(w).order.length) return;
    var off = Math.floor((w.meta.seedTarget || 0) / 24) * 24, tk = function (h) { return h + off; };
    var prods = productsOf(w).slice(0, 4), shop = (MC.links && MC.links.domain && MC.links.domain(w)) || 'fernway.co';
    var blk = function (b) { return b; };
    var pages = [
      { id: 'pg1', title: 'Home', slug: 'home', parent: null, blocks: [blk({ type: 'hero', headline: 'Gear for the long way round', sub: 'Trail-tested jackets, boots and packs, built to last more than one winter.', cta: { label: 'Shop the range', href: '/shop' }, fx: 'fade' }),
        { type: 'component', componentId: 'cm1', variant: 'v1', title: '', body: '', button: '', href: '' }, { type: 'signoff', text: 'Free returns for 60 days.' }], seo: { title: 'Fernway Outfitters: gear for the long way round', description: 'Trail-tested jackets, boots and packs from Fernway Outfitters. Free returns for 60 days on every order.' } },
      { id: 'pg2', title: 'Shop', slug: 'shop', parent: null, blocks: [{ type: 'hero', headline: 'The whole range', sub: 'Everything we make, in one place.', cta: { label: '', href: '' } }, { type: 'list', collection: 'co1', title: 'Products', max: 6 }], seo: { title: 'Shop | Fernway Outfitters', description: 'Browse every Fernway jacket, boot, pack and tent, with prices and free returns on each.' } },
      { id: 'pg3', title: 'Trail guide', slug: 'trail-guide', parent: null, blocks: [{ type: 'hero', headline: 'The free trail guide', sub: 'Fifty day hikes, with a gear list for each.', cta: { label: '', href: '' } }, { type: 'form', formId: 'fm-1', slug: 'trail-guide', title: 'Send me the guide' }], seo: { title: 'Free trail guide | Fernway Outfitters', description: 'Fifty day hikes with a gear list for each, free when you sign up for our trail newsletter.' } },
      { id: 'pg4', title: 'About', slug: 'about', parent: null, blocks: [{ type: 'hero', headline: 'Why we make gear', sub: 'We started Fernway for people who would rather be outside than shopping.', cta: { label: '', href: '' } }, { type: 'faq', title: 'Good to know', items: [{ q: 'Where is it made?', a: 'Our jackets and packs are sewn in small factories we visit every year.' }, { q: 'Can I return it?', a: 'Yes. Returns are free for 60 days.' }] }], seo: { title: 'About Fernway Outfitters', description: '' } },
      { id: 'pg5', title: 'Returns and shipping', slug: 'returns', parent: 'pg4', blocks: [{ type: 'hero', headline: 'Returns and shipping', sub: 'Free returns for 60 days. Orders over $75 ship free.', cta: { label: '', href: '' } }], seo: { title: 'Returns and shipping | Fernway Outfitters', description: 'How returns and shipping work at Fernway: 60 days to return, free shipping over $75.' } }
    ];
    var site = SS.cleanSite({ id: 'st-1', name: 'Fernway Outfitters', slug: 'fernway', homeId: 'pg1', pages: { byId: pages.reduce(function (o, p) { o[p.id] = p; return o; }, {}), order: pages.map(function (p) { return p.id; }) },
      parts: { header: { brand: 'Fernway Outfitters', sticky: true, links: [{ label: 'Shop', pageId: 'pg2' }, { label: 'Trail guide', pageId: 'pg3' }, { label: 'About', pageId: 'pg4' }] }, footer: { text: 'Fernway Outfitters. Made for the long way round.', links: [{ label: 'Returns and shipping', pageId: 'pg5' }] } },
      components: [{ id: 'cm1', name: 'Sign-up banner', title: 'Get the free trail guide', body: 'Fifty day hikes and a gear list for each.', button: 'Send me the guide', href: '/trail-guide', variants: [{ id: 'v1', name: 'Primary', style: 'primary' }, { id: 'v2', name: 'Outline', style: 'outline' }] }],
      collections: [{ id: 'co1', name: 'Products', slug: 'products', source: 'products', approved: prods.slice(0, Math.max(0, prods.length - 1)).map(function (p) { return p.id; }), template: { title: '{{Name}}', description: '{{Description}}. {{Price}} with free returns.', blocks: [{ type: 'hero', headline: '{{Name}}', sub: '{{Description}}. {{Price}}.', cta: { label: 'Buy it', href: '{{Link}}' } }, { type: 'faq', title: 'Good to know', items: [{ q: 'Can I return it?', a: 'Yes. Returns are free for 60 days.' }] }] } }],
      redirects: [{ id: 'rd1', from: '/store', to: '/shop', auto: false }], domain: { host: '' }, tests: [] });
    SS.pages(site).forEach(function (p) { p.updatedTick = tk(-24 * 20); p.updatedBy = 'agent:designer'; });
    site.createdTick = tk(-24 * 40); site.updatedTick = tk(-24 * 2); site.author = 'agent:designer'; site.updatedBy = 'agent:designer'; site.pubCount = 0; site.versions = [];
    var b1 = SS.bundle(w, site); b1.pages = b1.pages.filter(function (p) { return p.path !== '/trail-guide'; });
    site.versions.push({ n: 1, tick: tk(-24 * 30), by: 'user', note: 'First publish', changes: ['First publish'], summary: summarise(b1), bundle: b1 });
    var b2 = SS.bundle(w, site);
    site.versions.push({ n: 2, tick: tk(-24 * 12), by: 'user', note: 'Added the trail guide page', changes: ['New page /trail-guide'], summary: summarise(b2), bundle: b2 });
    site.pubCount = 2; site.published = { ver: 2, tick: tk(-24 * 12), by: 'user', note: 'Added the trail guide page', bundle: clone(b2) };
    site.ver = 3; site.review = { ver: 3, verdict: 'pass', reasons: [], tick: tk(-24 * 2), by: 'reviewer' };
    // a draft change since the last publish: a new product to approve, and a headline test running on the home page
    var hero = site.pages.byId.pg1.blocks[0];
    site.tests = [{ id: 'ts1', pageId: 'pg1', name: 'Home headline', status: 'running', startTick: tk(-24 * 5), split: 50, headline: 'Gear that outlasts the winter', cta: '', blockId: hero.id, baseHeadline: hero.headline, baseCta: hero.cta.label, decision: null }];
    w.sites = { byId: { 'st-1': site }, order: ['st-1'], ver: 1 };
  };

  /* ---------------- Content Library type ---------------- */
  function libraryType() {
    return { id: 'site', label: 'Site', plural: 'Sites', order: 85, blurb: 'A set of pages with a shared header and footer.',
      items: function (w) {
        return SS.sites(w).map(function (s) {
          var eff = SS.effective(w, s), n = SS.pages(s).length, ch = SS.changes(w, s);
          return { id: s.id, name: s.name, status: eff.live ? (ch && ch.length ? 'Live, with changes' : 'Live') : 'Draft', tone: eff.live ? (ch && ch.length ? 'warn' : 'good') : 'neutral', owner: MC.library && MC.library.owner ? MC.library.owner(s.author) : { id: 'user', label: 'You' },
            updated: s.updatedTick, meta: plural(n, 'page') + (eff.live ? ' · version ' + eff.live.ver : ' · not published'), url: eff.live ? SS.publicUrl(w, s) : null,
            thumb: { kind: 'text', title: s.name, lines: SS.tree(s).slice(0, 3).map(function (e) { return e.page.title; }) } };
        });
      },
      open: function (item) { if (SS.ui) { SS.ui.sel = item && item.id; SS.ui.tab = 'pages'; } if (MC.nav && MC.nav.go) MC.nav.go('content', { tab: 'sites', siteId: item && item.id, n: Date.now() }); },
      create: function () { if (SS.ui) SS.ui.creating = true; if (MC.nav && MC.nav.go) MC.nav.go('content', { tab: 'sites', new: true, n: Date.now() }); } };
  }
  if (MC.contentTypes && MC.contentTypes.register) MC.contentTypes.register(libraryType());
  else { MC._pendingContentTypes = MC._pendingContentTypes || []; MC._pendingContentTypes.push(libraryType()); }
  MC.newTypes = MC.newTypes || {};
  MC.newTypes.site = function () { if (SS.ui) SS.ui.creating = true; if (MC.nav && MC.nav.go) MC.nav.go('content', { tab: 'sites', new: true, n: Date.now() }); };   /* P8-E: the rail's + New picker */
})();
