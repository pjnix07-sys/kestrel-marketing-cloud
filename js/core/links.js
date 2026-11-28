/* Marketing Cloud - MC.links: link tagging, the link check and the channel list (docs/GAPS-PLAN.md Phase 4, lane C).
   Every link in a message gets UTM parameters from one workspace convention (world.content.linkConvention, edited with the
   logged action links/setConvention). Nothing here changes a variant: the tagged address is computed from the variant's
   link, its campaign and its channel, so the table and the check always agree with what would be sent.
   MC.links.check(world, campaignId) is what the "Links and UTMs checked" readiness item reads:
     { campaignId, ok, total, passing, rows, failing, summary, evidence }
   A link passes when its address resolves, it carries utm_source, utm_medium and utm_campaign, and, if it points at one of our
   landing pages, that page is published. Sample: the address is matched against the sample store's products and pages.
   Real workspace: nothing is fetched from here; the address must be on the store address saved in the convention. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var L = MC.links = MC.links || {};

  var SAMPLE_DOMAIN = 'fernway.co';
  L.SAMPLE_DOMAIN = SAMPLE_DOMAIN;
  L.MEDIUM = { email: 'email', sms: 'sms', push: 'push', social: 'paid_social', web: 'display', search: 'cpc', display: 'display', inapp: 'in-app', directmail: 'direct-mail' };
  L.DEFAULT_CONVENTION = { campaign: 'name', content: 'variant', domain: null };
  L.CAMPAIGN_NAMING = ['name', 'id'];
  L.CONTENT_NAMING = ['variant', 'message', 'none'];

  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function isReal(w) { return !!(w && w.meta && w.meta.real); }
  function LP() { return MC.landing || {}; }
  function slug(s) { return str(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/g, ''); }
  L.slug = slug;

  /* ---------------- convention ---------------- */
  L.convention = function (w) {
    var c = w && w.content && w.content.linkConvention, o = {};
    sortedKeys(L.DEFAULT_CONVENTION).forEach(function (k) { o[k] = c && c[k] !== undefined ? c[k] : L.DEFAULT_CONVENTION[k]; });
    return o;
  };
  // The store address links point at: the saved one, or the sample store's. A real workspace with none saved has no domain.
  L.domain = function (w) {
    var d = L.convention(w).domain;
    if (d) return d;
    return isReal(w) ? L.siteHost(w) : SAMPLE_DOMAIN;
  };
  // Phase 4b H: the website host the person gave in the setup interview (kept in the browser for the workspace).
  // A real workspace with no saved link rules falls back to it so the link check passes without extra setup.
  L.siteHost = function (w) {
    try {
      var id = w && w.meta && w.meta.real && w.meta.real.workspaceId, api = MC.api;
      var h = id && api && api.local ? api.local(id, 'siteHost') : null;
      h = h && typeof h.host === 'string' ? L.cleanDomain(h.host) : null;
      return h && !L.domainError(h) ? h : null;
    } catch (e) { return null; }
  };
  L.domainError = function (d) {
    if (d === null || d === '') return null;
    if (typeof d !== 'string' || d.length > 80) return 'The store address is a domain like shop.example.com.';
    if (!/^(?=.{1,80}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(d)) return 'Use just the domain, like shop.example.com (no https:// or path).';
    return null;
  };
  L.cleanDomain = function (d) {
    if (typeof d !== 'string') return d;
    return d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
  };

  /* ---------------- addresses ---------------- */
  var URL_RE = /^(?:(https?):\/\/)?([^\/?#\s]+)([^?#\s]*)(?:\?([^#\s]*))?(?:#(\S*))?$/i;
  // parse('fernway.co/trail-boot?a=1') -> { scheme, host, path, query: [[k, v]], hash } or null
  L.parse = function (u) {
    var m = URL_RE.exec(str(u).trim());
    if (!m || !/^[a-z0-9.-]+(:\d+)?$/i.test(m[2]) || m[2].indexOf('.') < 0) return null;
    var q = [];
    if (m[4]) m[4].split('&').forEach(function (kv) { if (!kv) return; var i = kv.indexOf('='); q.push(i < 0 ? [kv, null] : [kv.slice(0, i), kv.slice(i + 1)]); });
    return { scheme: (m[1] || 'https').toLowerCase(), host: m[2].toLowerCase(), path: m[3] || '', query: q, hash: m[5] || '' };
  };
  L.build = function (p) {
    var q = p.query.map(function (kv) { return kv[1] === null ? kv[0] : kv[0] + '=' + kv[1]; }).join('&');
    return p.scheme + '://' + p.host + (p.path || '') + (q ? '?' + q : '') + (p.hash ? '#' + p.hash : '');
  };
  function enc(v) { return encodeURIComponent(v).replace(/%2D/g, '-'); }

  /* ---------------- where a link lands ---------------- */
  // Resolve a page address of ours: { page } when the path is /p/<slug> (sample) or /p/<workspace>/<slug> (real).
  function pageOfAddress(w, p) {
    if (!p) return null;
    var segs = p.path.split('/').filter(Boolean), real = isReal(w), lp = LP();
    if (!lp.bySlug) return null;
    if (real) {
      var base = lp.base ? L.parse(lp.base()) : null;
      if (!base || p.host !== base.host || segs.length !== 3 || segs[0] !== 'p' || segs[1] !== (w.meta.real.workspaceId || '')) return null;
      return lp.bySlug(w, segs[2]);
    }
    if (p.host !== (L.domain(w) || SAMPLE_DOMAIN) || segs.length !== 2 || segs[0] !== 'p') return null;
    return lp.bySlug(w, segs[1]);
  }
  function pathKnown(w, p) {
    var segs = p.path.split('/').filter(Boolean), s0 = segs[0];
    if (!segs.length) return true;
    if (segs.length > 1) return false;
    if ((LP().SHOP_PAGES || []).indexOf(s0) >= 0) return true;
    var cats = (w.catalog && w.catalog.categories) || [], ps = (w.catalog && w.catalog.products) || [], i;
    for (i = 0; i < cats.length; i++) if (cats[i].id === s0) return true;
    for (i = 0; i < ps.length; i++) if (String(ps[i].id).replace(/^p-/, '') === s0) return true;
    return false;
  }

  // destination(world, variant) -> { raw, url, kind, page, parsed }
  //   kind 'page' (one of our landing pages), 'shop' (the store) or 'other' (any other address); page is the page object or null.
  // A published page matched to the variant's message becomes its destination; a draft page never does.
  L.destination = function (w, v) {
    var raw = str(v && v.fields && v.fields.link).trim(), lp = LP(), page = null, mp = v && lp.pageForVariant ? lp.pageForVariant(w, v) : null;
    if (mp && mp.published && lp.publicUrl) {
      var pu = lp.publicUrl(w, mp);
      if (pu) return { raw: raw, url: pu, kind: 'page', page: mp, parsed: L.parse(pu), viaMessage: true };
    }
    if (!raw) return { raw: raw, url: '', kind: 'none', page: null, parsed: null };
    var p = L.parse(raw);
    if (!p) return { raw: raw, url: raw, kind: 'other', page: null, parsed: null };
    // The sample store's placeholder address is re-pointed to the workspace's own store address in a real workspace.
    if (isReal(w) && p.host === SAMPLE_DOMAIN && L.domain(w)) p = { scheme: p.scheme, host: L.domain(w), path: p.path, query: p.query, hash: p.hash };
    page = pageOfAddress(w, p);
    var dom = L.domain(w);
    return { raw: raw, url: L.build(p), kind: page ? 'page' : (dom && p.host === dom ? 'shop' : 'other'), page: page, parsed: p };
  };

  /* ---------------- tagging ---------------- */
  // utmFor(world, variant) -> { source, medium, campaign, content }
  L.utmFor = function (w, v) {
    var conv = L.convention(w), c = w.campaigns && w.campaigns.byId[v.campaignId], ch = v.channel;
    var out = { source: slug(ch) || 'unknown', medium: L.MEDIUM[ch] || slug(ch) || 'other',
      campaign: conv.campaign === 'id' ? slug(c ? c.id : v.campaignId) : slug(c ? c.name : v.campaignId), content: '' };
    if (conv.content === 'variant') out.content = slug(v.name || v.id);
    else if (conv.content === 'message') out.content = slug(v.messageId || v.name || v.id);
    return out;
  };
  // tagged(world, variant) -> the full address with UTM parameters, or '' when the variant has no link.
  // Parameters already on the address are kept, never overwritten.
  L.tagged = function (w, v) {
    var d = L.destination(w, v);
    if (!d.parsed) return d.url;
    var u = L.utmFor(w, v), p = { scheme: d.parsed.scheme, host: d.parsed.host, path: d.parsed.path, hash: d.parsed.hash, query: d.parsed.query.slice() };
    var have = {}; p.query.forEach(function (kv) { have[kv[0]] = 1; });
    [['utm_source', u.source], ['utm_medium', u.medium], ['utm_campaign', u.campaign], ['utm_content', u.content]].forEach(function (kv) {
      if (kv[1] && !have[kv[0]]) p.query.push([kv[0], enc(kv[1])]);
    });
    return L.build(p);
  };
  L.hasUtm = function (url) {
    var p = L.parse(url);
    if (!p) return false;
    var have = {}; p.query.forEach(function (kv) { have[kv[0]] = kv[1]; });
    return !!(have.utm_source && have.utm_medium && have.utm_campaign);
  };

  /* ---------------- the table and the check ---------------- */
  function chLabel(ch) { var c = MC.CH && MC.CH.LABEL && MC.CH.LABEL[ch]; return c || ch; }
  function campVariants(w, cid) {
    var vs = (w.variants && w.variants.byId) || {}, out = [];
    sortedKeys(vs).forEach(function (id) { var v = vs[id]; if (v.campaignId === cid && v.status !== 'retired') out.push(v); });
    return out;
  }
  function rowFor(w, v) {
    var d = L.destination(w, v), url = L.tagged(w, v), checks = [], addrOk, note = '';
    var dom = L.domain(w), real = isReal(w);
    if (d.kind === 'none') { addrOk = false; note = 'This message has no link.'; }
    else if (!d.parsed) { addrOk = false; note = 'This is not a web address.'; }
    else if (d.kind === 'page') { addrOk = true; }
    else if (real) {
      if (!dom) { addrOk = false; note = 'Add your store address in the link rules so links go to your shop.'; }
      else if (d.parsed.host !== dom) { addrOk = false; note = 'This goes to ' + d.parsed.host + ', not your store (' + dom + ').'; }
      else addrOk = true;
    } else {
      addrOk = d.parsed.host === dom && pathKnown(w, d.parsed) || (d.parsed.host === dom && !!pageOfAddress(w, d.parsed));
      if (!addrOk) note = d.parsed.host !== dom ? 'This goes to ' + d.parsed.host + ', not the store.' : 'No page at /' + d.parsed.path.replace(/^\/+/, '') + '.';
    }
    checks.push({ id: 'address', ok: !!addrOk, label: 'Address works', note: addrOk ? (real ? 'On your store address. Not fetched from here.' : 'Found in the store.') : note });
    var utmOk = !!url && L.hasUtm(url);
    checks.push({ id: 'tracking', ok: utmOk, label: 'Tracking tags', note: utmOk ? 'Source, medium and campaign are set.' : 'Missing utm_source, utm_medium or utm_campaign.' });
    // does the address point at one of our pages (by address or because the message has a published page)?
    var pageTarget = d.kind === 'page' || (d.parsed && d.parsed.path.split('/').filter(Boolean)[0] === 'p');
    if (pageTarget) {
      var pg = d.page, pubOk = !!(pg && pg.published);
      checks.push({ id: 'page', ok: pubOk, label: 'Lands on a published page', note: pubOk ? 'Page “' + pg.title + '” is published.' : (pg ? 'The page “' + pg.title + '” is still a draft.' : 'There is no such page.') });
      if (!pg && addrOk) { checks[0].ok = false; checks[0].note = 'There is no page at this address.'; addrOk = false; }
    }
    var ok = checks.every(function (c) { return c.ok; });
    var failNote = '';
    checks.forEach(function (c) { if (!c.ok && !failNote) failNote = c.note; });
    return { variantId: v.id, name: v.name, channel: v.channel, channelLabel: chLabel(v.channel), messageId: v.messageId || null,
      destination: d.kind === 'none' ? '' : (d.kind === 'page' && d.page ? d.page.title : (d.parsed ? d.parsed.host + (d.parsed.path || '') : d.raw)),
      kind: d.kind, pageId: d.page ? d.page.id : null, raw: d.raw, url: url, utm: L.utmFor(w, v), checks: checks, ok: ok, note: ok ? '' : failNote };
  }
  // table(world, campaignId) -> [row]; one row per live or draft variant of the campaign.
  L.table = function (w, cid) { return campVariants(w, cid).map(function (v) { return rowFor(w, v); }); };

  L.check = function (w, cid) {
    var rows = L.table(w, cid), good = rows.filter(function (r) { return r.ok; }), bad = rows.filter(function (r) { return !r.ok; });
    var ok = rows.length > 0 && !bad.length, summary, evidence;
    if (!rows.length) { summary = 'There are no messages to check yet.'; evidence = 'No message versions yet.'; }
    else if (ok) {
      summary = rows.length === 1 ? 'The link checks out.' : 'All ' + rows.length + ' links check out.';
      var pages = rows.filter(function (r) { return r.kind === 'page'; }).length;
      evidence = rows.length + ' link' + (rows.length === 1 ? '' : 's') + ' with source, medium and campaign tags' + (pages ? '; ' + pages + ' land on a published page' : '') + '.';
    } else {
      summary = bad.length + ' of ' + rows.length + ' link' + (rows.length === 1 ? '' : 's') + ' need' + (bad.length === 1 ? 's' : '') + ' attention.';
      evidence = bad.slice(0, 3).map(function (r) { return r.channelLabel + ' ' + r.name + ': ' + r.note; }).join(' ');
    }
    return { campaignId: cid, ok: ok, total: rows.length, passing: good.length, rows: rows, failing: bad, summary: summary, evidence: evidence };
  };

  /* ---------------- channels ---------------- */
  // channels(world) -> [{ id, label, connected, owned, hint }]. The five channels the simulator runs are connected; the
  // channels in MC.data.CHANNELS_NEXT are listed as "connect to use". They never enter MC.CH or the simulator.
  L.channels = function (w) {
    var out = [], CH = MC.CH || { ALL: [], OWNED: [], LABEL: {} };
    (CH.ALL || []).forEach(function (id) { out.push({ id: id, label: CH.LABEL[id] || id, connected: true, owned: (CH.OWNED || []).indexOf(id) >= 0, hint: '' }); });
    ((MC.data && MC.data.CHANNELS_NEXT) || []).forEach(function (c) {
      out.push({ id: c.id, label: c.label, connected: false, owned: false, kind: c.kind, brings: c.brings, hint: 'Connect to use' });
    });
    return out;
  };
  L.unconnected = function (w) { return L.channels(w).filter(function (c) { return !c.connected; }); };
})();
