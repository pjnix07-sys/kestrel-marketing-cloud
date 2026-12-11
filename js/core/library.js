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
    var moved = {}; if (w.sites && w.sites.byId) Object.keys(w.sites.byId).forEach(function (k) { var sl = w.sites.byId[k].landing; if (sl && sl.legacyId) moved[sl.legacyId] = 1; });   /* P9-B: a migrated landing page is listed once, as its one-page site */
    if (MC.landing && w.content.pages) MC.landing.pages(w).forEach(function (p) {
      if (moved[p.id]) return;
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
        /* P9-B (N-9): a landing page is a one-page Site. A site with exactly one page is listed as a "Landing page", a site with more as a "Site"; both open in the site editor. */
        if (t.id === 'site') { var last = out[out.length - 1], sj = w.sites && w.sites.byId && w.sites.byId[last.id]; if (sj && (MC.sites && MC.sites.isLanding ? MC.sites.isLanding(sj) : (sj.pages && sj.pages.order && sj.pages.order.length === 1))) { last.type = 'page'; last.pageSite = true; last.meta = str(last.meta).replace(/^1 page\b/, 'One page').replace(/^One page/, 'Landing page'); } }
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

  /* ---------------- P9-B: the shape of the default Library ---------------- */
  // Parts are what things are made of (blocks, images); everything else is a thing you ship.
  LB.isPart = function (it) { return !!it && (it.kind === 'block' || it.kind === 'image'); };
  // The campaign a message runs in: from its live channel versions, else the "<Campaign>: angle (A)" name the sample uses. { id, name } | null
  LB.campaignOf = function (w, messageId, name) {
    var byId = (w && w.variants && w.variants.byId) || {}, cs = (w && w.campaigns && w.campaigns.byId) || {}, hit = null;
    Object.keys(byId).sort().forEach(function (id) { var v = byId[id]; if (!hit && v.messageId === messageId && v.campaignId && cs[v.campaignId]) hit = { id: v.campaignId, name: cs[v.campaignId].name }; });
    if (hit) return hit;
    var m = /^(.+?):\s/.exec(str(name));
    if (m) { var ids = Object.keys(cs).sort(); for (var i = 0; i < ids.length; i++) if (cs[ids[i]].name === m[1]) return { id: ids[i], name: m[1] }; }
    return null;
  };
  // Messages written as angles of one idea ("Winter Layering Launch: warmth (B)") fold into one entry with its versions inside.
  var SET_RE = /^(.+?):\s*(.+?)\s*\(([A-Z])\)$/;
  LB.fold = function (items) {
    var sets = {}, out = [];
    items.forEach(function (it) {
      var m = it.kind === 'message' ? SET_RE.exec(it.name) : null;
      if (!m) { out.push(it); return; }
      var k = m[1];
      if (!sets[k]) { sets[k] = { at: out.length, list: [] }; out.push(null); }
      sets[k].list.push({ it: it, label: m[3], angle: m[2] });
    });
    Object.keys(sets).forEach(function (k) {
      var s = sets[k], list = s.list.sort(function (a, b) { return a.label < b.label ? -1 : 1; });
      if (list.length < 2) { out[s.at] = list[0].it; return; }
      var first = list[0].it, upd = null, tones = {}, chans = {};
      list.forEach(function (x) { if (x.it.updated !== null && (upd === null || x.it.updated > upd)) upd = x.it.updated; tones[x.it.status] = 1; (x.it.channels || []).forEach(function (c) { chans[c] = 1; }); });
      var stat = Object.keys(tones).length === 1 ? first.status : 'Mixed';
      out[s.at] = Object.assign({}, first, { key: 'set:' + k, name: k, status: stat, tone: stat === 'Approved' ? 'good' : first.tone, updated: upd,
        types: Object.keys(chans).sort(), channels: Object.keys(chans).sort(),
        meta: 'Message ' + String.fromCharCode(183) + ' ' + list.length + ' versions (' + list.map(function (x) { return x.label + ' ' + x.angle; }).join(', ') + ') ' + String.fromCharCode(183) + ' runs in ' + Object.keys(chans).sort().join(', '),
        versions: list.map(function (x) { return { id: x.it.id, label: x.label, angle: x.angle, name: x.it.name, status: x.it.status, tone: x.it.tone }; }), setName: k });
    });
    return out.filter(Boolean);
  };
  // summary(world) -> { ship, parts, campaigns, review, text }: THE content count. A "thing you ship" is one entry of the default Library:
  // a message with its versions folded in (Winter Layering Launch is one, however many versions it has), a form, a site, a page or a design.
  // Parts (blocks and images) are what things are made of and are counted apart. The page sentence, the chips and the page agent all read this.
  LB.summary = function (w) {
    var every = LB.items(w), ship = LB.fold(every.filter(function (it) { return !LB.isPart(it); })), parts = every.filter(LB.isPart).length;
    var review = ship.filter(function (it) { return it.status === 'In review' || (it.versions || []).some(function (v) { return v.status === 'In review'; }); }).length;
    var campaigns = LB.groups(w, ship).filter(function (g) { return g.id !== 'none'; }).length;
    var n = ship.length;
    return { ship: n, parts: parts, campaigns: campaigns, review: review,
      text: n ? n + (n === 1 ? ' thing' : ' things') + ' you ship' + (campaigns ? ', in ' + campaigns + (campaigns === 1 ? ' campaign' : ' campaigns') : '') + (review ? ', ' + review + ' in review' : '') + '.' : '' };
  };
  // groups(world, items) -> [{ id, name, meta, items[] }]: things you ship grouped by campaign (messages with the designs made for them), then the rest.
  LB.groups = function (w, items) {
    var cs = (w && w.campaigns && w.campaigns.byId) || {}, order = (w && w.campaigns && w.campaigns.order) || [], by = {}, rest = [];
    items.forEach(function (it) {
      var cid = null;
      if (it.kind === 'message') { var c = LB.campaignOf(w, it.id, it.setName || it.name); cid = c && c.id; }
      else if (it.kind === 'design' && it.attached && it.attached.kind === 'message') { var K = MC.content, mm = K && K.message(w, it.attached.id), c2 = mm && LB.campaignOf(w, mm.id, mm.name); cid = c2 && c2.id; }
      if (cid) (by[cid] = by[cid] || []).push(it); else rest.push(it);
    });
    var out = order.filter(function (id) { return by[id]; }).map(function (id) { var c = cs[id]; return { id: id, name: c.name, meta: 'Campaign ' + String.fromCharCode(183) + ' ' + (c.status || 'draft'), items: by[id] }; });
    Object.keys(by).sort().forEach(function (id) { if (order.indexOf(id) < 0) out.push({ id: id, name: cs[id] ? cs[id].name : id, meta: 'Campaign', items: by[id] }); });
    if (rest.length) out.push({ id: 'none', name: 'Not in a campaign yet', meta: 'Sites, pages, forms and designs you made on their own', items: rest });
    return out;
  };

  /* ---------------- P9-B (N-9): a landing page is a one-page site ---------------- */
  // Old landing pages (world.content.pages) that have not moved to Sites yet.
  LB.oldLandingPages = function (w) { if (MC.sites && MC.sites.legacyLanding) return MC.sites.legacyLanding(w); return MC.landing && w && w.content && w.content.pages ? MC.landing.pages(w) : []; };
  // Move every old landing page into a one-page site with the logged action landing/migrate (js/core/sites.js, lane C): replay-safe, one undo. Returns { moved, errors[] }.
  LB.migrateLandingPages = function (ids) {
    var n = LB.oldLandingPages(MC.store.getState()).length, r = MC.store.dispatch({ type: 'landing/migrate', payload: ids && ids.length === 1 ? { id: ids[0] } : {} });
    return r && r.ok ? { moved: (r.created || []).length || n, errors: [] } : { moved: 0, errors: [(r && r.error) || 'The landing pages could not be moved.'] };
  };
  // A new landing page: one question when the brief does not say what a visitor should do (never a placeholder), then a one-page site.
  var INTENTS = [['signup', 'Sign up', /sign[- ]?up|subscribe|join|newsletter|waitlist|list\b/i, 'Join the list and be the first to hear.', 'Sign up'], ['shop', 'Shop', /shop|buy|sale|order|off\b|% ?off|deal|gift/i, 'Free returns on every order.', 'Shop now'],
    ['read', 'Learn more', /guide|learn|read|download|story|about|how to/i, 'Everything you need, in one place.', 'Read the guide']];
  LB.landingIntent = function (brief) { for (var i = 0; i < INTENTS.length; i++) if (INTENTS[i][2].test(str(brief))) return INTENTS[i][0]; return null; };
  LB.landingQuestion = function () { return { text: 'What should a visitor do on this page?', choices: INTENTS.map(function (x) { return { id: x[0], label: x[1] }; }) }; };
  LB.landingDraft = function (w, brief, intent) {
    var b = str(brief).replace(/\s+/g, ' ').trim(), it = INTENTS.filter(function (x) { return x[0] === (intent || LB.landingIntent(b)); })[0];
    if (!b || !it) return null;
    var parts = b.split(/(?<=[.!?])\s+/), head = parts[0].replace(/[.!?]+$/, ''), rest = parts.slice(1).join(' ').trim(), brand = (w && w.workspace && w.workspace.name) || (w && w.meta && w.meta.name) || 'Our shop';
    head = head.charAt(0).toUpperCase() + head.slice(1);
    var href = it[0] === 'shop' ? '/shop' : '/';
    var title = head.length > 40 ? head.slice(0, 40).replace(/\s+\S*$/, '') : head;
    return { name: title, pages: { byId: { pg1: { id: 'pg1', title: title, slug: 'home', parent: null, blocks: [{ type: 'hero', headline: head.slice(0, 100), sub: (rest || it[3]).slice(0, 200), cta: { label: it[4], href: href } }], seo: { title: title + ' | ' + brand, description: '' } } }, order: ['pg1'] }, homeId: 'pg1',
      parts: { header: { brand: brand, links: [], sticky: true }, footer: { text: brand + '. Made with care.', links: [] } } };
  };
  // Lane C (studio and sites) may provide MC.sites.newLandingPage(brief, intent) -> { ok, id }; this is the fallback that makes the same one-page site.
  LB.newLandingPage = function (brief, intent) {
    var w = MC.store.getState(), SP = MC.studio && MC.studio.sitepage;
    if (SP && typeof SP.newLandingPage === 'function') { try { var r0 = SP.newLandingPage({ brief: brief }); if (r0) return Object.assign({ opened: true }, r0); } catch (e) { /* fall back */ } }   /* lane C: makes the one-page site and opens it in the studio */
    var site = LB.landingDraft(w, brief, intent);
    if (!site) return { ok: false, error: 'Say what the page is for in a sentence.' };
    var r = MC.store.dispatch({ type: 'site/create', payload: { site: site } });
    return r && r.ok ? { ok: true, id: (r.created && r.created[0]) || null } : { ok: false, error: (r && r.error) || 'The page could not be made.' };
  };
  LB.openSite = function (id) { var SP = MC.studio && MC.studio.sitepage; if (SP && SP.open && SP.open(id, 'pg1')) return;
     if (MC.sites && MC.sites.ui) { MC.sites.ui.sel = id; MC.sites.ui.tab = 'pages'; } if (MC.nav && MC.nav.go) MC.nav.go('content', { tab: 'sites', siteId: id, n: Date.now() }); };

  /* P8-B: the "+ New" picker in the rail (js/app.js) calls MC.newTypes.<type>; Message and Landing page open Content's own picker. */
  MC.newTypes = MC.newTypes || {};
  function goNew(create) { if (MC.nav && typeof MC.nav.go === 'function') MC.nav.go('content', { tab: 'library', create: create, n: Date.now() }); }
  MC.newTypes.message = function () { goNew('picker'); };
  MC.newTypes.page = function () { goNew('page'); };
})();
