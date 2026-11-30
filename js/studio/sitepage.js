/* Marketing Cloud - MC.studio.sitepage (P9-C): a site page is edited in the studio canvas, one editor (AUDIT-UX-2 M-1, S-1, N-9, M-4).
   The page's sections (hero, offer, questions, form, products, component, sign-off) become studio sections; the site header and footer are shared and
   locked; a form section draws the real form fields. Saving in the studio saves the design (studio/save) and writes the words back to the page
   (site/pageUpdate), so publish, search and tests keep reading the same sections. Breakpoints: hiding a section on tablet or phone is the page's own
   per-device layout. A landing page is a one-page site: newLandingPage() makes one and opens it here; landing/migrate (js/core/sites.js) moves old ones.
   Deep link: #studio/<designId> opens the design (written by open, read on load and on hashchange). Pure helpers first, then the entry points. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  var SP = S.sitepage = S.sitepage || {};
  function M() { return S.model; }
  function SS() { return MC.sites; }
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function esc(t) { return str(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function inl(t) { return M().sanitiseInline(esc(t)); }
  function plain(n) { return n ? M().plain(n.props && n.props.html) : ''; }
  function first(sec, type, from) { var hit = null; M().walk(sec, function (n) { if (!hit && n !== sec && n.type === type && (!from || from(n))) hit = n; }); return hit; }
  function all(sec, type) { var out = []; M().walk(sec, function (n) { if (n !== sec && n.type === type) out.push(n); }); return out; }

  /* ---------------- the form, drawn for real (read-only markup inside the canvas) ---------------- */
  // formData(world, block) -> the form as plain data the canvas draws (the markup in formHtml is what the preview and publish use).
  SP.formData = function (w, b) {
    var f = MC.forms && (MC.forms.bySlug(w, b.slug) || MC.forms.form(w, b.formId)), L = MC.formlogic; if (!f || !L) return null;
    var def = L.cleanForm(f);
    return { fields: def.fields.filter(function (x) { return x.type !== 'hidden' && x.type !== 'pagebreak' && x.type !== 'heading' && x.type !== 'paragraph'; }).map(function (x) { return { label: x.label, required: !!x.required, placeholder: x.placeholder || '', tall: x.type === 'textarea', options: (x.options || []).slice(0, 4).map(function (o) { return o.label; }) }; }),
      consent: def.consent && def.consent.enabled ? def.consent.text : '', submit: def.settings.submitLabel || 'Send' };
  };
  SP.formHtml = function (w, b) {
    var f = MC.forms && (MC.forms.bySlug(w, b.slug) || MC.forms.form(w, b.formId)), L = MC.formlogic;
    if (!f || !L) return '<p style="margin:0;color:#53645A">The form “' + esc(b.slug) + '” is not available. Pick another in the page’s sections list.</p>';
    var def = L.cleanForm(f), rows = def.fields.filter(function (x) { return x.type !== 'hidden' && x.type !== 'pagebreak'; }).map(function (x) {
      if (x.type === 'heading') return '<h3 style="margin:12px 0 4px;font-size:16px">' + esc(x.label) + '</h3>';
      if (x.type === 'paragraph') return '<p style="margin:0 0 8px">' + esc(x.label) + '</p>';
      var lab = '<label style="display:block;font-weight:600;margin:0 0 4px">' + esc(x.label) + (x.required ? '' : ' <span style="font-weight:400;color:#53645A">(optional)</span>') + '</label>';
      var box = x.type === 'textarea' ? '<div style="height:64px;border:1px solid #6E7F73;border-radius:6px;background:#fff"></div>'
        : (x.options && x.options.length ? '<div style="color:#53645A">' + x.options.slice(0, 4).map(function (o) { return '<span style="display:inline-block;margin:0 12px 4px 0">&#9675; ' + esc(o.label) + '</span>'; }).join('') + '</div>'
          : '<div style="height:40px;border:1px solid #6E7F73;border-radius:6px;background:#fff;padding:9px 12px;color:#6E7F73;box-sizing:border-box">' + esc(x.placeholder || '') + '</div>');
      return '<div style="margin:0 0 12px">' + lab + box + '</div>';
    }).join('');
    var consent = def.consent && def.consent.enabled ? '<p style="margin:0 0 12px;color:#112019"><span style="display:inline-block;width:14px;height:14px;border:1px solid #6E7F73;border-radius:3px;vertical-align:-2px;margin-right:8px;background:#fff"></span>' + esc(def.consent.text) + '</p>' : '';
    return '<div style="max-width:520px;margin:0 auto;text-align:left">' + rows + consent + '<div style="display:inline-block;background:' + esc(def.theme && def.theme.accent || '#1F5C46') + ';color:#fff;font-weight:700;padding:12px 24px;border-radius:' + (def.theme ? +def.theme.radius || 6 : 6) + 'px">' + esc(def.settings.submitLabel || 'Send') + '</div></div>';
  };
  function gridHtml(items) {
    if (!items.length) return '<p style="margin:0;color:#53645A">Nothing to show here yet.</p>';
    return '<div style="display:flex;flex-wrap:wrap;gap:12px;justify-content:center">' + items.map(function (i) {
      return '<div style="flex:1 1 200px;max-width:260px;border:1px solid #B4C0B5;border-radius:8px;padding:12px;text-align:left"><strong style="display:block">' + esc(i.name) + '</strong>' + (typeof i.price === 'number' ? '<span style="color:#53645A">$' + i.price.toFixed(2) + '</span>' : '') + '</div>';
    }).join('') + '</div>';
  }

  /* The studio only accepts https:, mailto: and {link}; a page's own relative links ('/shop') are drawn with the site's address and written back as paths. */
  function origin(w, site) { var u = ''; try { u = SS().publicUrl(w, site) || ''; } catch (e) { u = ''; } return u.replace(/\/+$/, '').replace(/(\/p\/[^/]+)?$/, ''); }
  function hrefIn(w, site, v) { v = str(v); if (!v) return '{link}'; if (v.charAt(0) === '/') return (origin(w, site) || 'https://fernway.co') + v; return v; }
  function hrefOut(w, site, v, keep) { v = str(v).trim(); var o = origin(w, site) || 'https://fernway.co'; if (v.indexOf(o + '/') === 0) return v.slice(o.length); if (/^https:\/\//.test(v)) return v; return keep && v === '{link}' ? '' : ''; }
  /* ---------------- blocks to studio sections ---------------- */
  function sec(t, name, kids, style) { return M().make('section', { name: name, style: Object.assign({ padding: '40px 48px', background: t.colors.paper }, style || {}), bind: style && style.background ? {} : { background: 'colors.paper' }, children: kids }, t); }
  function h2(t, text, lvl) { return M().make('heading', { props: { html: inl(text), level: lvl || 2 }, style: { align: 'center' } }, t); }
  function para(t, text, extra) { return M().make('text', { props: { html: inl(text) }, style: Object.assign({ align: 'center' }, extra || {}) }, t); }
  function withSb(node, b) { node.props = Object.assign({}, node.props, { sb: b.id, sbType: b.type }); return node; }
  SP.sectionFor = function (w, site, b, t) {
    var K = M(), node;
    if (b.type === 'hero') {
      var kids = [K.make('heading', { props: { html: inl(b.headline), level: 1 }, style: { fontSize: 44, color: '#FFFFFF', align: 'center' }, bind: {} }, t)];
      if (b.sub) kids.push(K.make('text', { props: { html: inl(b.sub) }, style: { color: '#FFFFFF', align: 'center', fontSize: 18 }, bind: {} }, t));
      if (b.cta && b.cta.label) kids.push(K.make('button', { props: { label: b.cta.label, href: hrefIn(w, site, b.cta.href) }, style: { background: '#FFFFFF', color: t.colors.brand, align: 'center' }, bind: {} }, t));
      node = sec(t, 'Hero', kids, { padding: '72px 48px', background: t.colors.brand });
    } else if (b.type === 'offer') {
      node = sec(t, 'Offer', [K.make('offer', { props: { text: b.text, code: b.code || '', ends: b.ends || '' } }, t)]);
    } else if (b.type === 'signoff') {
      node = sec(t, 'Sign-off', [para(t, b.text, { fontSize: 14, color: t.colors.muted })], { padding: '24px 48px' });
    } else if (b.type === 'faq') {
      var q = []; if (b.title) q.push(h2(t, b.title));
      (b.items || []).forEach(function (i) { q.push(K.make('heading', { props: { html: inl(i.q), level: 3 }, style: { fontSize: 18, align: 'left' } }, t)); q.push(K.make('text', { props: { html: inl(i.a) } }, t)); });
      node = sec(t, 'Questions', q);
    } else if (b.type === 'form') {
      var ft = []; if (b.title) ft.push(h2(t, b.title));
      ft.push(K.make('html', { props: { html: SP.formHtml(w, b), formSlug: b.slug, form: SP.formData(w, b) || undefined } }, t));
      node = sec(t, 'Form', ft, { background: '#F4F6F0' });
    } else if (b.type === 'products' || b.type === 'list') {
      var items = b.type === 'products' ? (b.items || []) : (function () {
        var c = (site.collections || []).filter(function (x) { return x.id === b.collection; })[0]; if (!c) return [];
        var pf = c.fields.filter(function (f) { return f.type === 'price'; })[0];
        return SS().items(w, site, c).filter(function (i) { return i.status === 'live'; }).slice(0, b.max || 6).map(function (i) { return { name: str(i.values[c.fields[0].id]), price: pf && typeof +i.values[pf.id] === 'number' && isFinite(+i.values[pf.id]) ? +i.values[pf.id] : null }; });
      })();
      var pk = []; if (b.title) pk.push(h2(t, b.title)); pk.push(K.make('html', { props: { html: gridHtml(items), grid: items.map(function (i) { return { name: str(i.name), price: typeof i.price === 'number' ? i.price : null }; }) } }, t));
      node = sec(t, b.type === 'list' ? 'Collection list' : 'Products', pk);
    } else if (b.type === 'component') {
      var c2 = (site.components || []).filter(function (x) { return x.id === b.componentId; })[0] || {};
      var ck = [h2(t, b.title || c2.title || ''), para(t, b.body || c2.body || '')], lab = b.button || c2.button;
      if (lab) ck.push(K.make('button', { props: { label: lab, href: hrefIn(w, site, b.href || c2.href) }, style: { align: 'center' } }, t));
      node = sec(t, c2.name || 'Component', ck, { background: '#F4F6F0' });
    } else node = sec(t, 'Section', [para(t, '')]);
    node.props = Object.assign({}, node.props, { sb: b.id, sbType: b.type });
    return node;
  };
  function shared(t, site, which) {
    var K = M(), part = site.parts[which], links = (part.links || []).map(function (l) { return l.label; }).join('   ·   ');
    if (which === 'header') return K.make('section', { name: 'Site header (shared)', locked: true, props: { shared: 'header' }, style: { padding: '18px 48px', background: t.colors.paper }, bind: { background: 'colors.paper' }, children: [
      K.make('heading', { props: { html: inl(part.brand), level: 2 }, style: { fontSize: 22, padding: '0' } }, t), K.make('text', { props: { html: inl(links) }, style: { fontSize: 14, padding: '0', color: t.colors.muted }, bind: { color: 'colors.muted' } }, t)] }, t);
    return K.make('section', { name: 'Site footer (shared)', locked: true, props: { shared: 'footer' }, style: { padding: '24px 48px', background: '#F4F6F0' }, children: [
      K.make('text', { props: { html: inl([part.text, links].filter(Boolean).join('   ·   ')) }, style: { fontSize: 12, align: 'center', color: t.colors.muted, padding: '0' }, bind: { color: 'colors.muted' } }, t)] }, t);
  }
  // docFor(world, site, page) -> a 'page' design that carries doc.site = { siteId, pageId }.
  SP.docFor = function (w, site, page) {
    var K = M(), t = K.brandTokens(w), d = K.create('page', t, { name: page.title });
    d.site = { siteId: site.id, pageId: page.id };
    d = K.insert(d, 'root', 0, shared(t, site, 'header'));
    page.blocks.forEach(function (b) { d = K.insert(d, 'root', (d.root.children || []).length, SP.sectionFor(w, site, b, t)); });
    d = K.insert(d, 'root', (d.root.children || []).length, shared(t, site, 'footer'));
    ['tablet', 'phone'].forEach(function (dev) {
      var hide = ((page.bp || {})[dev] || {}).hide || [];
      (d.root.children || []).forEach(function (s) { if (hide.indexOf(s.props && s.props.sb) >= 0) d = K.update(d, s.id, { hidden: true }, dev); });
    });
    return d;
  };

  /* ---------------- studio sections back to blocks ---------------- */
  
  // blocksFrom(doc, page) -> { blocks, bp, added, dropped }: what the page's sections and per-device layout become after a studio edit.
  SP.blocksFrom = function (doc, page, w, site) {
    w = w || MC.store.getState(); site = site || (doc.site && SS().site(w, doc.site.siteId));
    function href(v) { return hrefOut(w, site, v); }
    var K = M(), orig = {}, blocks = [], added = 0, dropped = 0;
    page.blocks.forEach(function (b) { orig[b.id] = b; });
    (doc.root.children || []).forEach(function (s) {
      if (s.props && s.props.shared) return;
      var b = s.props && orig[s.props.sb], nb = null;
      if (b) {
        nb = clone(b);
        if (b.type === 'hero') { var hd = first(s, 'heading'), tx = first(s, 'text'), bt = first(s, 'button'); if (hd) nb.headline = plain(hd); nb.sub = tx ? plain(tx) : ''; nb.cta = bt ? { label: str(bt.props.label), href: href(bt.props.href) } : { label: '', href: '' }; }
        else if (b.type === 'offer') { var of = first(s, 'offer'); if (of) { nb.text = str(of.props.text); nb.code = str(of.props.code); nb.ends = str(of.props.ends); } }
        else if (b.type === 'signoff') { var sg = first(s, 'text'); if (sg) nb.text = plain(sg); }
        else if (b.type === 'faq') {
          var hs = all(s, 'heading'), ts = all(s, 'text'), items = []; if (b.title) nb.title = hs.length ? plain(hs[0]) : '';
          var qs = b.title ? hs.slice(1) : hs; qs.forEach(function (q, i) { if (plain(q) || (ts[i] && plain(ts[i]))) items.push({ q: plain(q), a: ts[i] ? plain(ts[i]) : '' }); }); if (items.length) nb.items = items;
        } else if (b.type === 'component') {
          var cc = (site && site.components || []).filter(function (x) { return x.id === b.componentId; })[0] || {}, ch = first(s, 'heading'), cp = first(s, 'text'), cb = first(s, 'button');
          var ov = function (cur, now, dflt) { return now === (cur || dflt || '') ? cur : (now === (dflt || '') ? '' : now); };
          if (ch) nb.title = ov(b.title, plain(ch), cc.title); if (cp) nb.body = ov(b.body, plain(cp), cc.body);
          if (cb) { nb.button = ov(b.button, str(cb.props.label), cc.button); nb.href = ov(b.href, href(cb.props.href), cc.href); }
        } else if ((b.type === 'form' || b.type === 'products' || b.type === 'list') && b.title !== undefined) { var th = first(s, 'heading'); if (th) nb.title = plain(th); }
      } else {
        // a section made in the studio: a headline with words becomes a hero; an offer becomes an offer; anything else stays only in the design.
        var hd2 = first(s, 'heading'), of2 = first(s, 'offer'), tx2 = first(s, 'text'), bt2 = first(s, 'button');
        if (of2 && str(of2.props.text).trim()) { nb = { type: 'offer', text: str(of2.props.text).trim(), code: str(of2.props.code), ends: str(of2.props.ends) }; added++; }
        else if (hd2 && plain(hd2).trim()) { nb = { type: 'hero', headline: plain(hd2).trim(), sub: tx2 ? plain(tx2) : '', cta: { label: bt2 ? str(bt2.props.label) : '', href: bt2 ? href(bt2.props.href) : '' } }; added++; }
        else dropped++;
      }
      if (nb) { nb._sec = s.id; blocks.push(nb); }
    });
    var bp = clone(page.bp || {});
    ['tablet', 'phone'].forEach(function (dev) {
      var hide = []; blocks.forEach(function (nb) { var sec0 = M().find(doc, nb._sec); if (sec0 && nb.id && ((sec0.overrides || {})[dev] || {}).hidden) hide.push(nb.id); });
      var cur = bp[dev] || {}; if (hide.length) cur.hide = hide; else delete cur.hide;
      if (Object.keys(cur).length) bp[dev] = cur; else delete bp[dev];
    });
    blocks.forEach(function (nb) { delete nb._sec; });
    return { blocks: blocks, bp: bp, added: added, dropped: dropped };
  };
  // The design saved for a page, if any.
  SP.designFor = function (w, siteId, pageId) {
    var ds = w && w.content && w.content.designs, hit = null;
    if (!ds) return null;
    ds.order.forEach(function (id) { var d = ds.byId[id]; if (d && d.site && d.site.siteId === siteId && d.site.pageId === pageId) hit = d; });
    return hit;
  };
  // sync(world, doc) -> { ok, error?, changed } after the design is saved: writes the words back to the page (a logged site/pageUpdate).
  SP.sync = function (doc) {
    var w = MC.store.getState(), site = doc.site && SS().site(w, doc.site.siteId), page = site && SS().page(site, doc.site.pageId);
    if (!page) return { ok: false, error: 'That page no longer exists.' };
    var r = SP.blocksFrom(doc, page);
    if (!r.blocks.length) return { ok: false, error: 'A page needs at least one section.' };
    if (JSON.stringify(r.blocks) === JSON.stringify(page.blocks) && JSON.stringify(r.bp) === JSON.stringify(page.bp || {})) return { ok: true, changed: false, added: r.added, dropped: r.dropped };
    var res = MC.store.dispatch({ type: 'site/pageUpdate', payload: { id: site.id, pageId: page.id, patch: { blocks: r.blocks, bp: r.bp } } }) || { ok: false, error: 'No response.' };
    return { ok: !!res.ok, error: res.error, changed: true, added: r.added, dropped: r.dropped };
  };

  /* ---------------- entry points ---------------- */
  // open(siteId, pageId): the saved design when it still matches the page, else a fresh one drawn from the page's sections.
  SP.open = function (siteId, pageId) {
    var w = MC.store.getState(), site = SS().site(w, siteId), page = site && SS().page(site, pageId);
    if (!page || !S.open) return false;
    var rec = SP.designFor(w, siteId, pageId), fresh = null;
    if (rec) { try { var back = SP.blocksFrom(M().fromJSON(clone(rec)), page); if (JSON.stringify(back.blocks) === JSON.stringify(page.blocks)) fresh = rec; } catch (e) { fresh = null; } }
    if (fresh) S.open({ designId: fresh.id, kind: 'page', full: true });
    else S.open({ design: Object.assign(SP.docFor(w, site, page), rec ? { id: rec.id, version: rec.version } : {}), kind: 'page', full: true });
    return true;
  };
  // newLandingPage({ name, messageId, campaignId, brief }) -> the new one-page site's id; it opens in the studio. Nothing is placeholder text: the hero
  // says what the brief says, and the page waits for words the brief did not give (the Designer asks one question in the studio instead of guessing).
  SP.newLandingPage = function (o) {
    o = o || {}; var w = MC.store.getState(), name = str(o.name || o.brief || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) return { ok: false, error: 'Say what the page is for in a few words.' };
    var head = name.charAt(0).toUpperCase() + name.slice(1), brand = (MC.channels && MC.channels.brandName && MC.channels.brandName(w)) || 'Our shop';
    var res = MC.store.dispatch({ type: 'site/create', payload: { site: { name: name, pages: { byId: { pg1: { id: 'pg1', title: head, slug: 'home', parent: null, blocks: [{ type: 'hero', headline: head.slice(0, 100), sub: str(o.brief) && o.brief !== name ? str(o.brief).slice(0, 280) : '', cta: { label: '', href: '' } }], seo: { title: head, description: '' } } }, order: ['pg1'] }, homeId: 'pg1',
      parts: { header: { brand: brand, links: [], sticky: true }, footer: { text: '', links: [] } } } } }) || { ok: false, error: 'No response.' };
    if (!res.ok) return res;
    var id = res.created && res.created[0]; if (id && (o.messageId || o.campaignId)) MC.store.dispatch({ type: 'site/update', payload: { id: id, patch: {} } });
    if (id && o.open !== false) SP.open(id, 'pg1');
    return { ok: true, id: id, pageId: 'pg1' };
  };
  // The Library "Landing page" type: one-page sites. Lane B lists these; this is the one definition of "a landing page".
  SP.landingPages = function (w) { return SS().landingSites(w); };


  /* ---------------- proposals on a site (G-3): the Designer and the Insight Analyst, each with the numbers and one decision ---------------- */
  // siteProposals(world, site) -> [{ id, by, title, why, act: { type, payload }, label }]; a pure function of the world.
  SP.siteProposals = function (w, site) {
    var out = [], pages = SS().pages(site), SSx = SS();
    var blank = pages.filter(function (pg) { return !pg.hidden && !str(pg.seo && pg.seo.description).trim(); });
    if (blank.length) out.push({ id: 'seo', by: 'Copy Drafter', title: 'Write search text for ' + blank.length + (blank.length === 1 ? ' page' : ' pages'), why: 'Pages with no description show whatever a search engine picks. It fills blanks only; nothing you wrote changes.',
      label: 'Write it', act: { type: 'site/seoFill', payload: { id: site.id, pages: blank.map(function (pg) { var d = SSx.seoDraft(site, pg); return { pageId: pg.id, title: d.title, description: d.description }; }) } } });
    var st = SSx.stats(w, site, 30);
    if (st && st.rows.length > 2) {
      var low = st.rows.filter(function (r) { return r.path !== '/' && r.visits >= 60; }).sort(function (a, b) { return (a.signups || 0) / a.visits - (b.signups || 0) / b.visits; })[0];
      if (low && !low.hasForm) {
        var pg = SSx.pageAtPath(site, low.path);
        if (pg && !SSx.activeTest(site, pg.id) && pg.blocks.some(function (b) { return b.type === 'hero'; })) out.push({ id: 'low-' + pg.id, by: 'Insight Analyst', title: low.path + ' gets visits but nothing to do', why: low.visits + ' visits in 30 days and no form or offer on the page (sample numbers). The Designer would add the sign-up form from your live forms.',
          label: 'Add the form', act: null, formFor: pg.id });
      }
    }
    return out.slice(0, 3);
  };

  /* ---------------- deep link: #studio/<designId> ---------------- */
  var prevHash = null;
  S.linkOpen = function (id) { try { if (/^#studio\//.test(location.hash)) return; prevHash = location.hash || '#content'; window.history.pushState(null, '', '#studio/' + encodeURIComponent(id)); } catch (e) { /* no history */ } };
  S.linkClose = function () { try { if (/^#studio\//.test(location.hash)) window.history.replaceState(null, '', prevHash || '#content'); prevHash = null; } catch (e) { /* no history */ } };
  function fromHash() {
    var m = /^#studio\/([^/?]+)/.exec(location.hash || ''); if (!m) return;
    var id = decodeURIComponent(m[1]), tries = 0;
    (function go() {
      var w = MC.store && MC.store.getState && MC.store.getState();
      if (S.isOpen && S.isOpen()) return;
      if (w && w.content && w.content.designs && w.content.designs.byId[id] && S.open) { prevHash = '#content'; S.open({ designId: id, kind: w.content.designs.byId[id].kind }); return; }
      if (w && w.content && w.content.designs && ++tries > 3) { try { window.history.replaceState(null, '', '#content'); } catch (e) { /* none */ } return; }
      if (tries < 40) { tries++; setTimeout(go, 100); }
    })();
  }
  if (window.addEventListener) {
    window.addEventListener('hashchange', function () { setTimeout(fromHash, 0); });
    window.addEventListener('load', function () { setTimeout(fromHash, 300); });
  }
})();
