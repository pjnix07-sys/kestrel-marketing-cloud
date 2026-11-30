/* Marketing Cloud - MC.library and MC.contentTypes (Phase 8, lane P8B). Content is one Library: messages, saved designs for every
   channel, landing pages, blocks and images, plus any type another area registers.
   P8-B: REGISTERING A LIBRARY TYPE. Forms (P8C), Sites (wave 2) and anything else that lives in the Library call, early in their file:
       MC.contentTypes.register({ id: 'form', label: 'Form', plural: 'Forms', order: 90,
         items: function (world) { return [{ id, name, status, tone?, owner?, updated?, meta?, url?, thumb?: { kind: 'text', title, lines[] } }]; },
         open: function (item) {},          // opens the item (a route, or a studio)
         create: function () {},            // the "New" picker calls it for this type
         blurb: 'Capture sign-ups from a page or a pop-up.' })
   Registered types show as a chip in the Library type filter, their items are listed with the rest, and "New" offers them. A type with
   no items() yet shows the plain "not set up" sentence. The call is safe before or after this file loads (MC._pendingContentTypes).
   Pure functions of the world; no clock, no random. Items carry ticks, never dates. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var CT = MC.contentTypes = MC.contentTypes || {};
  var LB = MC.library = MC.library || {};
  var assign = Object.assign;
  var reg = {};

  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function sortBy(a, f) { return a.slice().sort(function (x, y) { var p = f(x), q = f(y); return p < q ? -1 : (p > q ? 1 : 0); }); }

  /* ---------------- the built-in types ---------------- */
  // id, label, plural, order, where it comes from. `design` kinds are studio design kinds (js/studio/model.js).
  LB.TYPES = [
    { id: 'email', label: 'Email', plural: 'Emails', order: 10, designKinds: ['email'], channel: 'email', blurb: 'A message people read in their inbox.' },
    { id: 'sms', label: 'SMS', plural: 'Text messages', order: 20, designKinds: ['sms'], channel: 'sms', blurb: 'A text message with its segment count and opt-out line.' },
    { id: 'push', label: 'Push', plural: 'Push notifications', order: 30, designKinds: ['push'], channel: 'push', blurb: 'A notification on the lock screen.' },
    { id: 'inapp', label: 'In-app', plural: 'In-app messages', order: 40, designKinds: ['inapp'], blurb: 'A message shown inside your app.' },
    { id: 'web', label: 'Web pop-up', plural: 'Web pop-ups', order: 50, designKinds: ['web'], channel: 'web', blurb: 'A banner or pop-up on your site.' },
    { id: 'social', label: 'Social post', plural: 'Social posts', order: 60, designKinds: ['social'], channel: 'social', blurb: 'A post sized and worded for each network.' },
    { id: 'ad', label: 'Ad', plural: 'Ads', order: 70, designKinds: ['ad-search', 'ad-display'], blurb: 'A search ad or a Meta display ad.' },
    { id: 'page', label: 'Landing page', plural: 'Landing pages', order: 80, designKinds: ['page'], blurb: 'A page people land on from an email or an ad.' },
    { id: 'site', label: 'Site', plural: 'Sites', order: 85, builtin: false, blurb: 'A set of pages with shared header and footer.' },
    { id: 'form', label: 'Form', plural: 'Forms', order: 90, builtin: false, blurb: 'Capture sign-ups from a page or a pop-up.' },
    { id: 'block', label: 'Block', plural: 'Blocks', order: 100, blurb: 'A headline, body, offer or button you reuse.' },
    { id: 'image', label: 'Image', plural: 'Images', order: 110, blurb: 'A picture with its rights and alt text.' }
  ];
  var BYID = {};
  LB.TYPES.forEach(function (t) { BYID[t.id] = t; });
  LB.type = function (id) { return reg[id] ? assign({}, BYID[id] || {}, reg[id]) : (BYID[id] || null); };
  LB.label = function (id) { var t = LB.type(id); return t ? t.label : id; };
  LB.typeOfDesignKind = function (kind) {
    for (var i = 0; i < LB.TYPES.length; i++) if ((LB.TYPES[i].designKinds || []).indexOf(kind) >= 0) return LB.TYPES[i].id;
    return null;
  };

  /* ---------------- registry ---------------- */
  CT.register = function (def) {
    if (!isObj(def) || typeof def.id !== 'string' || !/^[a-z][a-z0-9-]{1,30}$/.test(def.id)) return null;
    var base = BYID[def.id];
    reg[def.id] = assign({ label: base ? base.label : def.id, plural: base ? base.plural : def.id, order: base ? base.order : 500, registered: true }, def);
    if (!base) { BYID[def.id] = { id: def.id, label: reg[def.id].label, plural: reg[def.id].plural, order: reg[def.id].order, designKinds: [], blurb: reg[def.id].blurb || '' }; LB.TYPES.push(BYID[def.id]); }
    return reg[def.id];
  };
  CT.get = function (id) { return reg[id] || null; };
  CT.all = function () { return Object.keys(reg).sort().map(function (k) { return reg[k]; }); };
  CT.isRegistered = function (id) { return !!reg[id]; };
  var pend = MC._pendingContentTypes;
  if (Array.isArray(pend)) { MC._pendingContentTypes = []; pend.forEach(function (d) { CT.register(d); }); }

  /* ---------------- item building ---------------- */
  function ownerOf(by) {
    if (!by || by === 'user') return { id: 'user', label: 'You' };
    var a = str(by).replace(/^agent:/, ''), n = MC.team && MC.team.name ? MC.team.name(a) : null;
    return { id: 'agent:' + a, label: n || 'An agent' };
  }
  LB.owner = ownerOf;
  var REV = { draft: ['Draft', 'neutral'], in_review: ['In review', 'agent'], changes: ['Changes requested', 'warn'], approved: ['Approved', 'good'] };

  function designMeta(w, id) { var h = w && w.content && w.content.hub; return (h && h.dmeta && h.dmeta[id]) || {}; }
  LB.designMeta = designMeta;
  LB.folders = function (w) { var h = w && w.content && w.content.hub; return (h && h.folders) || []; };

  // Channels a message runs in (live channel versions); a message that runs nowhere yet counts as an email.
  function messageChannels(w, m) {
    var o = {}, byId = (w.variants && w.variants.byId) || {};
    Object.keys(byId).forEach(function (id) { var v = byId[id]; if (v.messageId === m.id && v.status !== 'retired') o[v.channel] = true; });
    var list = Object.keys(o).sort();
    return list.length ? list : ['email'];
  }

  /* items(world) -> every Library item, unfiltered:
     { key, type, id, name, status, tone, owner:{id,label}, updated (tick|null), meta, thumb, open:{kind,id}, channels?, folder?, template?, attached? } */
  LB.items = function (w) {
    var K = MC.content, out = [];
    if (!w || !w.content) return out;
    if (K && w.content.messages) K.messages(w).forEach(function (m) {
      if (m.archived) return;
      var rv = REV[m.review] || REV.draft, chans = messageChannels(w, m), first = (m.history && m.history[0]) || {}, last = (m.history && m.history[m.history.length - 1]) || {};
      var headId = m.slots && m.slots.headline, img = m.slots && m.slots.image && K.block(w, m.slots.image), hb = headId && K.block(w, headId);
      out.push({ key: 'message:' + m.id, type: chans[0] === 'email' || chans.length > 1 ? 'email' : chans[0], types: chans.slice(), id: m.id, name: m.name, status: rv[0], tone: rv[1], owner: ownerOf(first.by),
        updated: typeof last.tick === 'number' ? last.tick : (typeof first.tick === 'number' ? first.tick : null), kind: 'message',
        meta: 'Message ' + String.fromCharCode(183) + ' runs in ' + chans.map(function (c) { return LB.label(c === 'web' ? 'web' : c) || c; }).join(', '),
        thumb: { kind: 'message', imageId: img && img.value ? img.value.imageId : null, title: hb ? K.textOf(hb) : m.name }, open: { kind: 'message', id: m.id }, channels: chans });
    });
    var ds = w.content.designs;
    if (ds) ds.order.forEach(function (id) {
      var d = ds.byId[id]; if (!d) return;
      var t = LB.typeOfDesignKind(d.kind) || 'email', dm = designMeta(w, id), a = d.attached;
      var att = a && a.kind === 'message' && K ? K.message(w, a.id) : null, pg = a && a.kind === 'page' && MC.landing ? MC.landing.page(w, a.id) : null;
      out.push({ key: 'design:' + id, type: t, id: id, name: d.name || ((MC.studio && MC.studio.model && MC.studio.model.KIND_LABEL[d.kind]) || 'Design'), kind: 'design', designKind: d.kind,
        status: a ? 'In use' : (dm.template ? 'Template' : 'Draft'), tone: a ? 'good' : 'neutral', owner: ownerOf(d.savedBy), updated: typeof d.savedTick === 'number' ? d.savedTick : null,
        meta: 'Design ' + String.fromCharCode(183) + ' version ' + (d.version || 1) + (att ? ' ' + String.fromCharCode(183) + ' for ' + att.name : '') + (pg ? ' ' + String.fromCharCode(183) + ' for ' + pg.title : ''),
        thumb: { kind: 'design', design: d }, open: { kind: 'design', id: id }, folder: dm.folder || null, template: !!dm.template, attached: a || null });
    });
    if (MC.landing && w.content.pages) MC.landing.pages(w).forEach(function (p) {
      var live = MC.landing.isPublished(p), hero = (p.blocks || []).filter(function (b) { return b.type === 'hero'; })[0] || {};
      var vis = MC.landing.visits ? MC.landing.visits(w, p) : ' visits: not enough data yet';
      out.push({ key: 'page:' + p.id, type: 'page', id: p.id, name: p.title, kind: 'page', status: live ? 'Live' : 'Draft', tone: live ? 'good' : 'neutral', owner: ownerOf(p.author),
        updated: typeof p.updatedTick === 'number' ? p.updatedTick : null, url: MC.landing.publicUrl ? MC.landing.publicUrl(w, p) : null,
        meta: 'Page ' + String.fromCharCode(183) + ' /' + p.slug + (live ? ' ' + String.fromCharCode(183) + ' published' : ' ' + String.fromCharCode(183) + ' not published') + ' ' + String.fromCharCode(183) + vis,
        thumb: { kind: 'text', title: hero.headline || p.title, lines: [hero.sub || '', hero.cta || ''] }, open: { kind: 'page', id: p.id } });
    });
    if (K && w.content.blocks) K.blocks(w).forEach(function (b) {
      if (b.archived) return;
      var rv = REV[b.review] || REV.draft, first = (b.history && b.history[0]) || {};
      out.push({ key: 'block:' + b.id, type: 'block', id: b.id, name: K.textOf(b) || (K.KIND_LABEL && K.KIND_LABEL[b.kind]) || 'Block', kind: 'block', blockKind: b.kind, status: b.retired ? 'Retired' : rv[0], tone: b.retired ? 'neutral' : rv[1],
        owner: ownerOf(str(b.author) || first.by), updated: typeof (b.history && b.history.length && b.history[b.history.length - 1].tick) === 'number' ? b.history[b.history.length - 1].tick : null,
        meta: (K.KIND_LABEL && K.KIND_LABEL[b.kind] || 'Block'), thumb: { kind: 'block', imageId: b.kind === 'image' && b.value ? b.value.imageId : null, title: K.textOf(b) }, open: { kind: 'block', id: b.id } });
    });
    if (MC.assets && MC.assets.list) {
      var imgs = []; try { imgs = MC.assets.list(w) || []; } catch (e) { imgs = []; }
      (imgs.rows || imgs).forEach(function (r) {
        if (!r || !r.id) return;
        out.push({ key: 'image:' + r.id, type: 'image', id: r.id, name: r.name || r.alt || r.id, kind: 'image', status: 'In library', tone: 'neutral', owner: ownerOf('user'), updated: null,
          meta: 'Image ' + String.fromCharCode(183) + (r.alt ? ' ' + r.alt : ' no description yet'), thumb: { kind: 'image', imageId: r.id, title: r.alt || r.name }, open: { kind: 'image', id: r.id } });
      });
    }
    CT.all().forEach(function (t) {
      if (typeof t.items !== 'function') return;
      var list = []; try { list = t.items(w) || []; } catch (e) { list = []; }
      list.forEach(function (it) {
        if (!it || it.id === undefined) return;
        var rv = it.tone || 'neutral';
        out.push({ key: t.id + ':' + it.id, type: t.id, id: str(it.id), name: str(it.name) || t.label, kind: 'registered', status: str(it.status) || 'Draft', tone: rv, owner: it.owner && it.owner.label ? it.owner : ownerOf(it.owner),
          updated: typeof it.updated === 'number' ? it.updated : null, url: it.url || null, meta: str(it.meta) || t.label, thumb: it.thumb || { kind: 'text', title: it.name, lines: [] }, open: { kind: 'registered', id: str(it.id), type: t.id } });
      });
    });
    return out;
  };

  /* filter(items, f) f = { type, q, status, owner, folder, show } -> items, newest first (items with no tick last, then by name).
     show: 'all' | 'recent' (the 12 most recently saved) | 'templates' | 'folder' with f.folder. */
  LB.filter = function (items, f) {
    f = f || {};
    var q = str(f.q).trim().toLowerCase(), list = items.filter(function (it) {
      if (f.type && f.type !== 'all' && it.type !== f.type && (it.types || []).indexOf(f.type) < 0) return false;
      if (f.status && it.status !== f.status) return false;
      if (f.owner && it.owner.id !== f.owner) return false;
      if (f.show === 'templates' && !it.template) return false;
      if (f.folder && it.folder !== f.folder) return false;
      if (q && (it.name + ' ' + it.meta + ' ' + it.status).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    function rank(it) { return it.kind === 'block' || it.kind === 'image' ? 1 : 0; }   // what you make first, the parts it is made of after
    list = list.slice().sort(function (a, b) {
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      if ((a.updated === null) !== (b.updated === null)) return a.updated === null ? 1 : -1;
      if (a.updated !== b.updated) return b.updated - a.updated;
      var x = a.name.toLowerCase() + '|' + a.key, y = b.name.toLowerCase() + '|' + b.key;
      return x < y ? -1 : (x > y ? 1 : 0);
    });
    if (f.show === 'recent') list = list.filter(function (it) { return it.updated !== null; }).slice(0, 12);
    return list;
  };
  LB.counts = function (items) {
    var c = { all: items.length };
    LB.TYPES.forEach(function (t) { c[t.id] = 0; });
    items.forEach(function (it) { c[it.type] = (c[it.type] || 0) + 1; (it.types || []).forEach(function (t) { if (t !== it.type) c[t] = (c[t] || 0) + 1; }); });
    return c;
  };
  LB.statuses = function (items) { var o = {}; items.forEach(function (it) { o[it.status] = 1; }); return Object.keys(o).sort(); };
  LB.owners = function (items) { var o = {}; items.forEach(function (it) { o[it.owner.id] = it.owner.label; }); return Object.keys(o).sort().map(function (k) { return { id: k, label: o[k] }; }); };

  /* P8-B: the "+ New" picker in the rail (js/app.js) calls MC.newTypes.<type>; Message and Landing page open Content's own picker. */
  MC.newTypes = MC.newTypes || {};
  function goNew(create) { if (MC.nav && typeof MC.nav.go === 'function') MC.nav.go('content', { tab: 'library', create: create, n: Date.now() }); }
  MC.newTypes.message = function () { goNew('picker'); };
  MC.newTypes.page = function () { goNew('page'); };
})();
