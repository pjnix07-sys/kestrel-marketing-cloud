/* Marketing Cloud - MC.landing: landing pages built from content blocks (docs/GAPS-PLAN.md Phase 4, lane C).
   A page is data: { id, slug, title, messageId, blocks, status, ver, published } kept in world.content.pages = {byId, order}
   (so replay digests it with the rest of content). Blocks are hero, product grid, offer, FAQ and sign-off; every block is
   plain text and https links only, because the same blocks are rendered as a public page by the backend (GET /p/:ws/:slug,
   server/src/pages.js) from the snapshot carried in the logged landing/publish action. server/src/pages.js repeats the
   limits below: change them together.
   Pure helpers only. State changes are catalog actions (landing/*, js/core/catalog.js block "links"). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var L = MC.landing = MC.landing || {};

  L.BLOCK_TYPES = ['hero', 'products', 'offer', 'faq', 'signoff', 'form' /* P8-C */];
  L.BLOCK_LABEL = { hero: 'Hero', products: 'Product grid', offer: 'Offer', faq: 'Questions', signoff: 'Sign-off', form: 'Form' /* P8-C */ };
  L.LIMITS = { blocks: 12, headline: 120, sub: 300, cta: 30, href: 300, title: 80, items: 8, name: 80, offer: 200, code: 30, ends: 40, q: 120, a: 400, signoff: 200, pageTitle: 80, slug: 60 };
  L.SLUG_RE = /^[a-z0-9][a-z0-9-]{0,59}$/;
  var HREF_RE = /^https:\/\/[A-Za-z0-9][A-Za-z0-9.-]*(:\d{1,5})?([\/?#][^\s<>"'`\\]*)?$/;
  var CTRL = /[\u0000-\u001f\u007f\u2028\u2029]/g;

  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function clean(s) { return str(s).replace(CTRL, ' ').replace(/\s+/g, ' ').trim(); }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function links() { return MC.links || {}; }

  /* ---------------- slugs ---------------- */
  L.slugify = function (s) {
    var t = str(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, L.LIMITS.slug).replace(/-+$/g, '');
    return t || 'page';
  };

  /* ---------------- lookups ---------------- */
  var EMPTY = { byId: {}, order: [] };
  L.slice = function (w) { return (w && w.content && w.content.pages) || EMPTY; };
  L.page = function (w, id) { return L.slice(w).byId[id] || null; };
  L.pages = function (w) { var s = L.slice(w); return s.order.map(function (id) { return s.byId[id]; }).filter(Boolean); };
  L.bySlug = function (w, slug) { var s = L.slice(w); for (var i = 0; i < s.order.length; i++) if (s.byId[s.order[i]].slug === slug) return s.byId[s.order[i]]; return null; };
  L.uniqueSlug = function (w, base, exceptId) {
    var b = L.slugify(base), slug = b, n = 2;
    for (;;) {
      var hit = L.bySlug(w, slug);
      if (!hit || hit.id === exceptId) return slug;
      var suffix = '-' + (n++);
      slug = b.slice(0, L.LIMITS.slug - suffix.length).replace(/-+$/g, '') + suffix;
    }
  };
  L.isPublished = function (p) { return !!(p && p.published); };
  // True when the draft differs from what is live.
  L.changedSincePublish = function (p) {
    if (!p || !p.published) return false;
    return JSON.stringify({ t: p.title, b: p.blocks }) !== JSON.stringify({ t: p.published.title, b: p.published.blocks });
  };
  L.pageForMessage = function (w, messageId) {
    var all = L.pages(w).filter(function (p) { return p.messageId === messageId; });
    for (var i = 0; i < all.length; i++) if (all[i].published) return all[i];
    return all[0] || null;
  };
  // The page a campaign's messages send people to: one made for the campaign, else one made for the message; a live page wins over a draft.
  L.pageForVariant = function (w, v) {
    if (!v) return null;
    var all = L.pages(w).filter(function (p) { return (p.campaignId && p.campaignId === v.campaignId) || (v.messageId && p.messageId === v.messageId); });
    for (var i = 0; i < all.length; i++) if (all[i].published) return all[i];
    return all[0] || null;
  };
  L.pageForCampaign = function (w, cid) {
    var all = L.pages(w).filter(function (p) { return p.campaignId === cid; });
    for (var i = 0; i < all.length; i++) if (all[i].published) return all[i];
    return all[0] || null;
  };
  L.base = function () { return String((MC.config && MC.config.apiBase) || 'https://kestrel-marketing-cloud.onrender.com').replace(/\/+$/, ''); };
  // The address people visit. Real workspace: the backend renders it. Sample: an address on the sample store, shown as a preview only.
  L.publicUrl = function (w, page) {
    if (!page) return '';
    var real = w && w.meta && w.meta.real;
    if (real) return real.workspaceId ? L.base() + '/p/' + real.workspaceId + '/' + page.slug : '';
    var d = (links().domain && links().domain(w)) || 'fernway.co';
    return 'https://' + d + '/p/' + page.slug;
  };
  L.isPreviewOnly = function (w) { return !(w && w.meta && w.meta.real); };

  /* ---------------- blocks: normalise and validate (same rules as server/src/pages.js) ---------------- */
  function hrefOk(h) { return h === '' || (h.length <= L.LIMITS.href && HREF_RE.test(h)); }
  function nextBlockId(used) { var n = 1; while (used['b' + n]) n++; return 'b' + n; }
  // Returns { blocks } (cleaned copies with stable ids) or { error }.
  L.normalize = function (input) {
    var LM = L.LIMITS;
    if (!Array.isArray(input) || !input.length) return { error: 'A page needs at least one block.' };
    if (input.length > LM.blocks) return { error: 'Pages are limited to ' + LM.blocks + ' blocks.' };
    var used = {}, out = [], i, k;
    for (i = 0; i < input.length; i++) {
      var b = input[i];
      if (!isObj(b) || L.BLOCK_TYPES.indexOf(b.type) < 0) return { error: 'Block ' + (i + 1) + ' is not a hero, product grid, offer, FAQ, form or sign-off.' };
      var o = { type: b.type }, id = typeof b.id === 'string' && /^b\d{1,3}$/.test(b.id) && !used[b.id] ? b.id : null;
      if (b.type === 'hero') {
        o.headline = clean(b.headline); o.sub = clean(b.sub);
        if (!o.headline) return { error: 'The hero needs a headline.' };
        if (o.headline.length > LM.headline) return { error: 'Hero headlines are limited to ' + LM.headline + ' characters.' };
        if (o.sub.length > LM.sub) return { error: 'The hero text is limited to ' + LM.sub + ' characters.' };
        var cta = isObj(b.cta) ? b.cta : {};
        o.cta = { label: clean(cta.label), href: str(cta.href).trim() };
        if (o.cta.label.length > LM.cta) return { error: 'Button labels are limited to ' + LM.cta + ' characters.' };
        if (!hrefOk(o.cta.href)) return { error: 'The button link must start with https://.' };
      } else if (b.type === 'products') {
        o.title = clean(b.title);
        if (o.title.length > LM.title) return { error: 'Product grid titles are limited to ' + LM.title + ' characters.' };
        if (!Array.isArray(b.items) || !b.items.length) return { error: 'Add at least one product to the grid.' };
        if (b.items.length > LM.items) return { error: 'A product grid holds up to ' + LM.items + ' products.' };
        o.items = [];
        for (k = 0; k < b.items.length; k++) {
          var it = b.items[k];
          if (!isObj(it)) return { error: 'A product in the grid is not valid.' };
          var nm = clean(it.name), price = it.price;
          if (!nm || nm.length > LM.name) return { error: 'Each product needs a name of up to ' + LM.name + ' characters.' };
          if (!isNum(price) || price < 0 || price > 100000) return { error: 'Each product needs a price between 0 and 100,000.' };
          var href = str(it.href).trim();
          if (!hrefOk(href)) return { error: 'Product links must start with https://.' };
          var pid = clean(it.productId).slice(0, 60);
          o.items.push({ productId: pid, name: nm, price: Math.round(price * 100) / 100, href: href });
        }
      } else if (b.type === 'offer') {
        o.text = clean(b.text); o.code = clean(b.code); o.ends = clean(b.ends);
        if (!o.text) return { error: 'Write the offer sentence.' };
        if (o.text.length > LM.offer) return { error: 'Offer text is limited to ' + LM.offer + ' characters.' };
        if (o.code.length > LM.code || !/^[A-Za-z0-9_-]*$/.test(o.code)) return { error: 'Offer codes use letters, numbers, - and _ (up to ' + LM.code + ').' };
        if (o.ends.length > LM.ends) return { error: 'The end note is limited to ' + LM.ends + ' characters.' };
      } else if (b.type === 'faq') {
        o.title = clean(b.title);
        if (o.title.length > LM.title) return { error: 'Question titles are limited to ' + LM.title + ' characters.' };
        if (!Array.isArray(b.items) || !b.items.length) return { error: 'Add at least one question.' };
        if (b.items.length > LM.items) return { error: 'Up to ' + LM.items + ' questions per block.' };
        o.items = [];
        for (k = 0; k < b.items.length; k++) {
          var qa = b.items[k], q = isObj(qa) ? clean(qa.q) : '', a = isObj(qa) ? clean(qa.a) : '';
          if (!q || !a) return { error: 'Each question needs an answer.' };
          if (q.length > LM.q) return { error: 'Questions are limited to ' + LM.q + ' characters.' };
          if (a.length > LM.a) return { error: 'Answers are limited to ' + LM.a + ' characters.' };
          o.items.push({ q: q, a: a });
        }
      } else if (b.type === 'form') {   /* P8-C: a form shown in the page; the server renders it as an iframe to /f/<workspace>/<slug> */
        o.formId = clean(b.formId).slice(0, 40); o.slug = clean(b.slug); o.title = clean(b.title);
        if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(o.slug)) return { error: 'Pick the form to show.' };
        if (o.title.length > LM.title) return { error: 'Form headings are limited to ' + LM.title + ' characters.' };
      } else {
        o.text = clean(b.text);
        if (!o.text) return { error: 'Write the sign-off.' };
        if (o.text.length > LM.signoff) return { error: 'Sign-offs are limited to ' + LM.signoff + ' characters.' };
      }
      if (id) used[id] = 1;
      o.id = id;
      out.push(o);
    }
    out.forEach(function (o) { if (!o.id) { o.id = nextBlockId(used); used[o.id] = 1; } });
    return { blocks: out };
  };
  L.blocksError = function (blocks) { var r = L.normalize(blocks); return r.error || null; };
  // A page can go live with a headline, and nothing that is only a placeholder.
  L.publishError = function (title, blocks) {
    var t = clean(title);
    if (!t) return 'Give the page a title.';
    var r = L.normalize(blocks);
    if (r.error) return r.error;
    if (!r.blocks.some(function (b) { return b.type === 'hero'; })) return 'Add a hero with a headline before publishing.';
    return null;
  };
  L.titleError = function (t) {
    t = clean(t);
    if (!t) return 'Give the page a title.';
    if (t.length > L.LIMITS.pageTitle) return 'Page titles are limited to ' + L.LIMITS.pageTitle + ' characters.';
    return null;
  };
  L.slugError = function (w, slug, exceptId) {
    if (typeof slug !== 'string' || !L.SLUG_RE.test(slug)) return 'Addresses use lowercase letters, numbers and - (up to ' + L.LIMITS.slug + ').';
    var hit = L.bySlug(w, slug);
    if (hit && hit.id !== exceptId) return 'Another page already uses that address.';
    return null;
  };
  L.publishPayload = function (w, id) {
    var p = L.page(w, id);
    return p ? { id: id, slug: p.slug, snapshot: { title: p.title, blocks: clone(p.blocks) } } : null;
  };
  L.unpublishPayload = function (w, id) { var p = L.page(w, id); return p ? { id: id, slug: p.slug } : null; };

  /* ---------------- the agent's draft ---------------- */
  var SHOP_PAGES = ['shop', 'sale', 'gifts', 'new', 'collections'];
  L.SHOP_PAGES = SHOP_PAGES;
  function products(w) { return (w && w.catalog && w.catalog.products) || (MC.data && MC.data.PRODUCTS) || []; }
  function productById(w, id) { var ps = products(w); for (var i = 0; i < ps.length; i++) if (ps[i].id === id) return ps[i]; return null; }
  L.productSlug = function (p) { return p ? str(p.id).replace(/^p-/, '') : ''; };
  function shopHref(w, slug) { var d = links().domain && links().domain(w); return d ? 'https://' + d + '/' + slug : ''; }
  function productItem(w, p) { return { productId: p.id, name: p.name, price: p.price, href: shopHref(w, L.productSlug(p)) }; }
  // Text a stranger can read: the personal greeting and merge tokens go; the sentence still starts with a capital.
  function plain(t, w, parts) {
    var s = str(t).replace(/\b(?:hi|hello|hey)\s+\{first_name[^}]*\}\s*[,!:]?\s*/ig, '').replace(/\{first_name[^}]*\}\s*[,:]?\s*/g, '');
    s = s.replace(/\{product\}/g, parts && parts.productName ? parts.productName : 'our gear').replace(/\{offer\}/g, parts && parts.offerText ? parts.offerText : '').replace(/\{link\}/g, '');
    s = clean(s);
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  }
  function firstSentences(t, max) {
    var s = clean(t), m = s.match(/^(?:[^.!?]*[.!?]+\s*){1,2}/), out = m ? m[0].trim() : s;
    if (out.length > max) out = out.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
    return out;
  }
  function faqQuestion(text) {
    if (/return/i.test(text)) return 'What is the returns policy?';
    if (/ship|deliver/i.test(text)) return 'How does shipping work?';
    if (/warrant|guarantee/i.test(text)) return 'Is it covered?';
    if (/insulat|waterproof|fabric|material|merino|carbon/i.test(text)) return 'What is it made of?';
    return 'What else should I know?';
  }
  // draftFor(world, messageId, campaignId?) -> { title, slug, messageId, campaignId, blocks, notes, by } or null. Deterministic: the same message always gives the same draft.
  L.draftFor = function (w, messageId, campaignId) {
    var K = MC.content, m = K && K.message(w, messageId), camp = campaignId && w.campaigns && w.campaigns.byId[campaignId];
    if (!m) return null;
    var r = K.resolve(w, m, 'email');
    if (r.error) return null;
    var P = r.parts, notes = [], blocks = [], prod = P.productId ? productById(w, P.productId) : null;
    if (!prod && camp && camp.productFocus) prod = productById(w, camp.productFocus);
    if (!prod) {
      // the product focus of a campaign that sends this message
      var vs = w.variants && w.variants.byId || {};
      sortedKeys(vs).some(function (id) {
        var v = vs[id];
        if (v.messageId !== messageId || v.status === 'retired') return false;
        var c = w.campaigns.byId[v.campaignId];
        if (c && c.productFocus && productById(w, c.productFocus)) { prod = productById(w, c.productFocus); return true; }
        return false;
      });
    }
    var offerText = P.offer ? clean(P.offer.text) : '';
    var tokenParts = { productName: prod ? prod.name : '', offerText: offerText };
    var heroHref = prod ? shopHref(w, L.productSlug(prod)) : shopHref(w, 'shop');
    if (!heroHref) notes.push('Add your store address in Links so the buttons go to your shop.');
    blocks.push({ type: 'hero', headline: plain(P.headline, w, tokenParts).slice(0, L.LIMITS.headline), sub: firstSentences(plain(P.body, w, tokenParts), 240),
      cta: { label: clean(P.cta).slice(0, L.LIMITS.cta) || 'Shop now', href: heroHref } });
    // product grid: the product on the message and its neighbours; with no product, the top product of each category
    var ps = products(w), items = [];
    if (prod) {
      items.push(prod);
      ps.forEach(function (p) { if (p.cat === prod.cat && p.id !== prod.id && items.length < 4) items.push(p); });
    } else {
      var seen = {};
      ps.forEach(function (p) { if (!seen[p.cat] && items.length < 4) { seen[p.cat] = 1; items.push(p); } });
    }
    if (items.length) blocks.push({ type: 'products', title: prod ? 'Pairs well with it' : 'Start here', items: items.map(function (p) { return productItem(w, p); }) });
    else notes.push('No products in the catalogue yet, so no product grid.');
    if (offerText) blocks.push({ type: 'offer', text: offerText, code: '', ends: '' });
    var faq = [];
    (P.claims || []).forEach(function (c) { var a = clean(c); if (a && faq.length < 4) faq.push({ q: faqQuestion(a), a: /[.!?]$/.test(a) ? a : a + '.' }); });
    if (P.offer && P.offer.type === 'freeship' && faq.length < 4) faq.push({ q: 'Is shipping free?', a: offerText });
    if (faq.length) blocks.push({ type: 'faq', title: 'Good to know', items: faq });
    else notes.push('There are no approved claims on this message, so there is no FAQ. Answers come only from claims you have approved.');
    if (P.signoff) blocks.push({ type: 'signoff', text: clean(P.signoff).slice(0, L.LIMITS.signoff) });
    var nr = L.normalize(blocks);
    if (nr.error) return null;
    var name = camp ? camp.name : m.name;
    return { title: name.slice(0, L.LIMITS.pageTitle), slug: L.uniqueSlug(w, name), messageId: messageId, campaignId: camp ? camp.id : null, blocks: nr.blocks, notes: notes, by: 'agent:copy', productId: prod ? prod.id : null };
  };
  // Campaigns that are not finished and have no page: the agent offers a draft for each, built from the campaign's lead message.
  // Newest first, at most `max`. -> [{ campaignId, campaignName, messageId }]
  L.suggestions = function (w, max) {
    var out = [];
    if (!MC.content || !w.campaigns) return out;
    var order = (w.campaigns.order || []).slice().sort(function (a, b) { return (w.campaigns.byId[b].startTick || 0) - (w.campaigns.byId[a].startTick || 0) || (a < b ? -1 : 1); });
    var vs = (w.variants && w.variants.byId) || {}, vids = sortedKeys(vs);
    order.forEach(function (cid) {
      var c = w.campaigns.byId[cid];
      if (!c || c.status === 'completed' || c.program || L.pageForCampaign(w, cid)) return;
      var lead = null, covered = false;
      vids.forEach(function (vid) {
        var v = vs[vid];
        if (v.campaignId !== cid || !v.messageId || v.status === 'retired') return;
        if (L.pageForMessage(w, v.messageId)) covered = true;
        if (!lead) lead = v.messageId;
      });
      if (lead && !covered) out.push({ campaignId: cid, campaignName: c.name, messageId: lead });
    });
    return typeof max === 'number' ? out.slice(0, max) : out;
  };
})();
