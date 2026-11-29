/* Marketing Cloud - MC.cdx: content, brand and asset depth (Phase 7 wave 2, lane W4; docs/GAPS-PLAN.md F17, F18, F19).
   One world slice, world.cdx (in the replay digest), changed only by the logged catalog actions defined here (prefix cx/):
     content   snippets (reusable text, used as [[name]] in a block, expanded when a message renders), content kits per campaign,
               product feeds and recommendation lists, global find and replace (cx/replaceAll, new block versions with one undo)
     brand     brands and sub-brands (tokens, voice, legal footer, emoji policy), tone presets per audience, claim evidence with expiry,
               legal approval records; the compliance report over time is computed from the Reviewer's logged verdicts (no new state)
     assets    folders, collections, which folder an image sits in (version replace and bulk tagging live in assets.js)
   Rules for this file: every read is a pure function of the world it is given (never the store); nothing reads a clock but world ticks;
   nothing random. Owners: Copy Drafter (content), Brand & Compliance Reviewer (brand, evidence, compliance), Designer (assets). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var X = MC.cdx = MC.cdx || {};
  var assign = Object.assign;

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function clip(s, n) { s = str(s); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; }
  function K() { return MC.content; }
  function T() { return MC.time; }
  function C() { return MC.catalog; }
  function esc(s) { return str(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function permErr(ctx, perm, what) { var Cat = C(); return Cat && Cat.can && ctx.user && ctx.by && !Cat.can(ctx.by, perm) ? 'Your role can’t ' + what + '.' : null; }

  /* ======================= state ======================= */
  var EMPTY = { seq: 0, snippets: { byId: {}, order: [] }, kits: { byId: {}, order: [] }, feeds: { byId: {}, order: [] }, brands: { byId: {}, order: [] },
    evidence: { byId: {}, order: [] }, folders: { byId: {}, order: [] }, collections: { byId: {}, order: [] },
    active: null, brandOf: {}, tones: {}, legal: [], assetFolder: {} };
  X.slice = function (w) { return (w && w.cdx) || EMPTY; };
  function coll(w, key) { return X.slice(w)[key] || EMPTY[key]; }
  function list(w, key) { var s = coll(w, key); return s.order.map(function (id) { return s.byId[id]; }).filter(Boolean); }
  function nextId(world, pre) {
    var s = X.slice(world), n = (s.seq || 0) + 1;
    world.cdx = assign({}, s, { seq: n });
    return pre + '-' + n;
  }
  function putColl(world, key, rec) {
    var s = X.slice(world), c = s[key] || EMPTY[key], byId = assign({}, c.byId), o = {};
    byId[rec.id] = rec;
    o[key] = { byId: byId, order: c.order.indexOf(rec.id) < 0 ? c.order.concat([rec.id]) : c.order };
    world.cdx = assign({}, s, o);
  }
  function dropColl(world, key, id) {
    var s = X.slice(world), c = s[key] || EMPTY[key], byId = assign({}, c.byId), o = {};
    delete byId[id];
    o[key] = { byId: byId, order: c.order.filter(function (x) { return x !== id; }) };
    world.cdx = assign({}, s, o);
  }
  function putMap(world, key, k, v) {
    var s = X.slice(world), m = assign({}, s[key] || {}), o = {};
    if (v === null || v === undefined) delete m[k]; else m[k] = v;
    o[key] = m; world.cdx = assign({}, s, o);
  }
  function putField(world, key, v) { var o = {}; o[key] = v; world.cdx = assign({}, X.slice(world), o); }

  X.snippets = function (w) { return list(w, 'snippets'); };
  X.kits = function (w) { return list(w, 'kits'); };
  X.feeds = function (w) { return list(w, 'feeds'); };
  X.folders = function (w) { return list(w, 'folders'); };
  X.collections = function (w) { return list(w, 'collections'); };
  X.evidenceList = function (w) { return list(w, 'evidence'); };
  X.legalRecords = function (w) { return X.slice(w).legal.slice(); };
  X.brandRows = function (w) { return list(w, 'brands'); };

  /* ======================= generic collection actions ======================= */
  // def: { key, noun, label, perm?, clean(world, p, existing, ctx) -> {err}|{rec}, canRemove?(world, rec) -> err, pre }
  function defineColl(Cat, name, def) {
    var save = 'cx/' + name + 'Save', remove = 'cx/' + name + 'Remove';
    function entity(p, created) { var id = (p && (p.id || (p.record && p.record.id))) || (created && created[0]); return id ? { kind: def.noun, id: id } : undefined; }
    Cat.define(save, {
      by: ['user'], label: def.label,
      entity: entity,
      validate: function (world, p, ctx) {
        var e = def.perm ? permErr(ctx, def.perm, def.permWhat || 'change this') : null; if (e) return e;
        if (!isObj(p)) return 'Missing details.';
        if (p.record) return isObj(p.record) && typeof p.record.id === 'string' ? null : 'Nothing to restore.';
        var ex = p.id ? coll(world, def.key).byId[p.id] : null;
        if (p.id && !ex) return 'That ' + def.noun + ' no longer exists.';
        var r = def.clean(world, p, ex, ctx);
        return r.err || null;
      },
      reduce: function (world, p, ctx) {
        if (p.record) { putColl(world, def.key, clone(p.record)); return; }
        var ex = p.id ? coll(world, def.key).byId[p.id] : null, r = def.clean(world, p, ex, ctx);
        if (ex) { putColl(world, def.key, assign({}, ex, r.rec, { id: ex.id, editedTick: ctx.tick })); return; }
        var id = nextId(world, def.pre);
        ctx.created.push(id);
        putColl(world, def.key, assign({}, r.rec, { id: id, createdTick: ctx.tick, by: ctx.by || ctx.origin }));
      },
      inverse: function (world, p) {
        if (p.record) return [{ type: remove, payload: { id: p.record.id } }];
        var ex = p.id ? coll(world, def.key).byId[p.id] : null;
        return ex ? [{ type: save, payload: { record: clone(ex) } }] : [{ type: remove, payload: { id: '$created:0' } }];
      },
      describe: function (world, p) {
        var n = p.record ? p.record.name : (p.name || (p.id && (coll(world, def.key).byId[p.id] || {}).name) || '');
        return 'You ' + (p.id || p.record ? 'edited' : 'added') + ' the ' + def.noun + (n ? ' “' + clip(n, 40) + '”' : '');
      }
    });
    Cat.define(remove, {
      by: ['user'], label: 'Remove ' + def.noun,
      entity: function (p) { return p && p.id ? { kind: def.noun, id: p.id } : undefined; },
      validate: function (world, p, ctx) {
        var e = def.perm ? permErr(ctx, def.perm, def.permWhat || 'change this') : null; if (e) return e;
        var rec = isObj(p) && coll(world, def.key).byId[p.id];
        if (!rec) return 'That ' + def.noun + ' is already gone.';
        return def.canRemove ? def.canRemove(world, rec) : null;
      },
      reduce: function (world, p) { dropColl(world, def.key, p.id); },
      inverse: function (world, p) { var rec = coll(world, def.key).byId[p.id]; return rec ? [{ type: save, payload: { record: clone(rec) } }] : []; },
      describe: function (world, p) { var r = coll(world, def.key).byId[p.id]; return 'You removed the ' + def.noun + (r ? ' “' + clip(r.name, 40) + '”' : ''); }
    });
    if (Cat.UNDO_TABLE) {
      Cat.UNDO_TABLE[save] = ['content', 'restores the previous ' + def.noun];
      Cat.UNDO_TABLE[remove] = ['content', 'brings the ' + def.noun + ' back'];
    }
  }
  function nameErr(p, max, what) {
    if (typeof p.name !== 'string' || !p.name.trim()) return 'Give the ' + what + ' a name.';
    if (p.name.trim().length > max) return 'Names are limited to ' + max + ' characters.';
    return null;
  }

  /* ======================= snippets: [[name]] in a block expands when a message renders ======================= */
  var SNIP_RE = /\[\[([a-z0-9][a-z0-9 \-]{0,38})\]\]/gi;
  function slugName(n) { return str(n).trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 40); }
  X.snippetByName = function (w, name) {
    var n = slugName(name), l = X.snippets(w);
    for (var i = 0; i < l.length; i++) if (slugName(l[i].name) === n) return l[i];
    return null;
  };
  // Replaces [[name]] with the snippet's text (one level; unknown names stay as typed so they show in review).
  X.expandSnippets = function (w, text) {
    var t = str(text);
    if (t.indexOf('[[') < 0 || !w || !w.cdx) return t;
    return t.replace(SNIP_RE, function (m, n) { var s = X.snippetByName(w, n); return s ? s.text : m; });
  };
  // Blocks (and the messages that use them) that carry [[name]].
  X.snippetUsage = function (w, snip) {
    var re = new RegExp('\\[\\[' + esc(slugName(snip.name)).replace(/ /g, '\\s+') + '\\]\\]', 'i'), K0 = K(), blocks = [], msgs = {};
    if (!K0 || !w.content) return { blocks: [], messages: [] };
    K0.blocks(w).forEach(function (b) {
      if (b.archived || b.retired || typeof b.value !== 'string' || !re.test(b.value)) return;
      blocks.push(b);
      K0.messagesUsing(w, b.id).forEach(function (m) { msgs[m.id] = m; });
    });
    return { blocks: blocks, messages: sortedKeys(msgs).map(function (k) { return msgs[k]; }) };
  };
  X.snippetToken = function (snip) { return '[[' + slugName(snip.name) + ']]'; };

  /* ======================= rich text: lists and tables in a body block =======================
     "- item" bullet, "1. item" numbered, "| a | b |" table (a "|---|" second row marks the header). Everything else is a paragraph.
     SMS, push and social get a plain-text version so nothing shows raw markup. */
  X.rich = {};
  X.rich.parse = function (text) {
    var lines = str(text).split(/\r?\n/), out = [], cur = null;
    function flush() { if (cur) { out.push(cur); cur = null; } }
    lines.forEach(function (ln) {
      var t = ln.replace(/\s+$/, ''), m;
      if (!t.trim()) { flush(); return; }
      if ((m = /^\s*[-*•]\s+(.*)$/.exec(t))) { if (!cur || cur.t !== 'ul') { flush(); cur = { t: 'ul', items: [] }; } cur.items.push(m[1]); return; }
      if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(t))) { if (!cur || cur.t !== 'ol') { flush(); cur = { t: 'ol', items: [] }; } cur.items.push(m[1]); return; }
      if (/^\s*\|.*\|\s*$/.test(t)) {
        if (!cur || cur.t !== 'table') { flush(); cur = { t: 'table', rows: [], header: false }; }
        var cells = t.trim().replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); });
        if (cells.every(function (c) { return /^:?-{2,}:?$/.test(c); })) { if (cur.rows.length === 1) cur.header = true; return; }
        cur.rows.push(cells); return;
      }
      if (!cur || cur.t !== 'p') { flush(); cur = { t: 'p', text: '' }; }
      cur.text += (cur.text ? ' ' : '') + t.trim();
    });
    flush();
    return out;
  };
  X.rich.has = function (text) { return /(^|\n)\s*([-*•]\s+|\d+[.)]\s+|\|.*\|\s*(\n|$))/.test(str(text)); };
  X.rich.toPlain = function (text) {
    if (!X.rich.has(text)) return str(text);
    return X.rich.parse(text).map(function (n) {
      if (n.t === 'p') return n.text;
      if (n.t === 'ul') return n.items.map(function (i) { return '• ' + i; }).join(' ');
      if (n.t === 'ol') return n.items.map(function (i, k) { return (k + 1) + '. ' + i; }).join(' ');
      return n.rows.map(function (r) { return r.join(': '); }).join('; ');
    }).join(' ');
  };
  // Problems a person should fix: a table whose rows have different widths, an empty list item.
  X.rich.problems = function (text) {
    var out = [];
    X.rich.parse(text).forEach(function (n) {
      if (n.t === 'table') {
        var w0 = n.rows[0] ? n.rows[0].length : 0;
        if (n.rows.some(function (r) { return r.length !== w0; })) out.push('A table row has a different number of columns from the first row.');
        if (n.rows.length > 8) out.push('Tables over 8 rows get hard to read on a phone.');
      }
      if ((n.t === 'ul' || n.t === 'ol') && n.items.some(function (i) { return !i.trim(); })) out.push('A list has an empty item.');
    });
    return out;
  };

  /* ======================= find and replace across blocks (preview first) ======================= */
  var TEXT_KINDS = { headline: 1, body: 1, cta: 1, claim: 1, signoff: 1 };
  function findRe(p) {
    var f = str(p.find);
    if (!f) return null;
    var src = esc(f);
    if (p.wholeWord && /^[\w' -]+$/.test(f)) src = '\\b' + src + '\\b';
    return new RegExp(src, p.caseSensitive ? 'g' : 'gi');
  }
  // preview(world, {find, replace, caseSensitive?, wholeWord?}) -> { changes:[{id, kind, before, after, hits, messages, error}], skipped:[...] }
  X.findReplacePreview = function (w, p) {
    var out = { changes: [], skipped: [], total: 0 };
    var re = findRe(p || {}), K0 = K();
    if (!re || !K0 || !w.content) return out;
    var rep = str(p.replace);
    K0.blocks(w).forEach(function (b) {
      if (!TEXT_KINDS[b.kind] || typeof b.value !== 'string') return;
      var hits = (b.value.match(re) || []).length;
      if (!hits) return;
      var name = clip(b.value, 50);
      if (b.retired || b.archived) { out.skipped.push({ id: b.id, name: name, why: 'It is ' + (b.retired ? 'retired' : 'archived') + '.' }); return; }
      var after = b.value.replace(re, function () { return rep; });
      var err = K0.valueError(b.kind, after);
      if (err) { out.skipped.push({ id: b.id, name: name, why: err }); return; }
      out.changes.push({ id: b.id, kind: b.kind, before: b.value, after: after, hits: hits, messages: K0.usedCount(w, b.id) });
      out.total += hits;
    });
    return out;
  };

  /* ======================= product feeds and recommendations ======================= */
  X.FEED_SORTS = { 'price-asc': 'Lowest price first', 'price-desc': 'Highest price first', margin: 'Best margin first', name: 'A to Z' };
  X.productsOf = function (w) { return (w && w.catalog && w.catalog.products) || []; };
  X.categoriesOf = function (w) { return (w && w.catalog && w.catalog.categories) || []; };
  // The products a feed shows right now. mode 'recommend' leaves out the products in `exclude` (what the message is already about)
  // and, with basis 'complements', picks from other categories than the one being sold.
  X.feedItems = function (w, feed, opts) {
    opts = opts || {};
    var r = feed.rule || {}, ex = opts.exclude || [], l = X.productsOf(w).filter(function (p) {
      if (r.cat && p.cat !== r.cat && p.category !== r.cat) return false;
      if (isFinite(r.maxPrice) && r.maxPrice > 0 && p.price > r.maxPrice) return false;
      return ex.indexOf(p.id) < 0;
    });
    if (feed.mode === 'recommend' && feed.basis === 'complements' && opts.basisProductId) {
      var base = X.productsOf(w).filter(function (p) { return p.id === opts.basisProductId; })[0];
      if (base) l = l.filter(function (p) { return (p.cat || p.category) !== (base.cat || base.category); });
    }
    var s = r.sort || 'margin';
    l = l.slice().sort(function (a, b) {
      var d = s === 'price-asc' ? a.price - b.price : s === 'price-desc' ? b.price - a.price : s === 'name' ? (a.name < b.name ? -1 : 1) : (b.margin || 0) - (a.margin || 0);
      return d || (a.id < b.id ? -1 : 1);
    });
    return l.slice(0, r.limit || 4);
  };
  X.feedProblems = function (w, feed) {
    var out = [], items = X.feedItems(w, feed);
    if (!items.length) out.push('Nothing matches this feed right now, so a block that shows it would be empty. Pick a fallback product or widen the rule.');
    else if (items.length < (feed.rule && feed.rule.limit || 4)) out.push('Only ' + plural(items.length, 'product') + ' match; the block will show fewer than ' + (feed.rule.limit || 4) + '.');
    if (feed.fallbackId && !X.productsOf(w).some(function (p) { return p.id === feed.fallbackId; })) out.push('The fallback product no longer exists.');
    return out;
  };

  /* ======================= content kits per campaign ======================= */
  // kitFor(world, campaignId) -> the messages a campaign's variants were made from (a kit nobody saved by hand).
  X.kitMessageIds = function (w, campaignId) {
    var seen = {}, out = [], v = (w.variants && w.variants.byId) || {};
    sortedKeys(v).forEach(function (id) { var x = v[id]; if (x.campaignId === campaignId && x.messageId && x.status !== 'retired' && !seen[x.messageId]) { seen[x.messageId] = 1; out.push(x.messageId); } });
    return out;
  };
  // state of a kit: per message and channel whether it renders, its review state and failing checks; what the campaign still misses.
  X.kitState = function (w, kit) {
    var K0 = K(), c = w.campaigns && w.campaigns.byId[kit.campaignId], rows = [], covered = {};
    (kit.messageIds || []).forEach(function (mid) {
      var m = K0 && K0.message(w, mid);
      if (!m) { rows.push({ id: mid, name: mid, missing: true, review: null, channels: [], fails: 0 }); return; }
      var chans = [], fails = 0;
      ((c && c.channels) || MC.CH.OWNED || []).forEach(function (ch) {
        var r; try { r = K0.render(w, mid, ch, { campaignId: kit.campaignId }); } catch (e) { return; }
        if (!r || r.error || !r.fields) return;
        var any = sortedKeys(r.fields).some(function (k) { return str(r.fields[k]).trim(); });
        if (!any) return;
        var f = K0.failing(r).length; fails += f; covered[ch] = 1;
        chans.push({ channel: ch, fails: f });
      });
      rows.push({ id: mid, name: m.name, review: m.review, channels: chans, fails: fails, ver: m.ver });
    });
    var want = c ? c.channels.filter(function (ch) { return MC.CH.OWNED.indexOf(ch) >= 0; }) : [];
    var missing = want.filter(function (ch) { return !covered[ch]; });
    var unapproved = rows.filter(function (r) { return !r.missing && r.review !== 'approved'; }).length;
    return { rows: rows, missingChannels: missing, unapproved: unapproved, ready: !!rows.length && !missing.length && !unapproved && !rows.some(function (r) { return r.fails || r.missing; }), campaign: c || null };
  };
  // Campaigns that are live or scheduled with no saved kit (and no linked message).
  X.campaignsWithoutKit = function (w) {
    var have = {}; X.kits(w).forEach(function (k) { have[k.campaignId] = 1; });
    return ((w.campaigns && w.campaigns.order) || []).map(function (id) { return w.campaigns.byId[id]; }).filter(function (c) {
      return c && !c.program && (c.status === 'live' || c.status === 'scheduled' || c.status === 'draft') && !have[c.id];
    });
  };

  /* ======================= the content calendar ======================= */
  // calendar(world, { startDay, days, lanes: 'channel'|'goal' }) -> { startDay, days, lanes:[{key, label, entries:[{id, kind, label, start, end, status, route, movable}]}], collisions:[{lane, day, ids}] }
  X.calendar = function (w, o) {
    o = o || {};
    var t0 = T().dayOf(w.meta.tick), start = isInt(o.startDay) ? o.startDay : t0, days = Math.max(7, Math.min(120, o.days || 28)), end = start + days;
    var by = o.lanes === 'goal' ? 'goal' : 'channel', lanes = {}, order = [], collisions = [];
    function lane(key, label) { if (!lanes[key]) { lanes[key] = { key: key, label: label, entries: [] }; order.push(key); } return lanes[key]; }
    function inWin(a, b) { return b >= start && a < end; }
    var CHL = (MC.CH && MC.CH.LABEL) || {}, GL = (C() && C().GOAL_LABEL) || {};
    ((w.campaigns && w.campaigns.order) || []).forEach(function (cid) {
      var c = w.campaigns.byId[cid];
      if (!c || c.program || c.status === 'completed' && c.endTick < start * 24) return;
      var a = T().dayOf(c.startTick), b = T().dayOf(Math.max(c.startTick, c.endTick - 1));
      if (!inWin(a, b)) return;
      var movable = c.status === 'draft' || c.status === 'scheduled';
      var e = { id: c.id, kind: 'campaign', label: c.name, start: a, end: b, status: c.status, route: { route: 'campaigns', focus: { mode: 'detail', id: c.id, tab: 'overview' } }, movable: movable };
      if (by === 'goal') lane((c.goal && c.goal.type) || 'other', GL[c.goal && c.goal.type] || 'Other').entries.push(e);
      else (c.channels || []).forEach(function (ch) { lane(ch, CHL[ch] || ch).entries.push(assign({}, e, { channel: ch })); });
    });
    // drafts and reviews waiting (placed on the day they last changed)
    var K0 = K();
    if (K0 && w.content) K0.messages(w).forEach(function (m) {
      if (m.review === 'approved' || m.archived) return;
      var d = T().dayOf(m.updatedTick || w.meta.tick);
      if (d < start - 14) d = Math.max(start, t0);
      if (!inWin(d, d)) return;
      lane('drafts', 'Drafts and reviews').entries.push({ id: m.id, kind: 'draft', label: m.name, start: d, end: d, status: m.review, route: { route: 'content', focus: { messageId: m.id } }, movable: false });
    });
    // claims and image licences that run out
    if (MC.brand && MC.brand.get) MC.brand.get(w).claims.forEach(function (c) {
      if (!c.expiry) return; var d = T().dayOfYmd(c.expiry);
      if (d !== null && inWin(d, d)) lane('expiries', 'Claims and licences').entries.push({ id: 'claim-' + c.id, kind: 'expiry', label: 'Claim ends: ' + clip(c.text, 36), start: d, end: d, status: d < t0 ? 'expired' : 'soon', route: { route: 'content', focus: { tab: 'brand' } }, movable: false });
    });
    if (MC.assets && MC.assets.list) MC.assets.list(w).forEach(function (a) {
      var e = a.rights && a.rights.expires; if (!e) return; var d = T().dayOfYmd(e);
      if (d !== null && inWin(d, d)) lane('expiries', 'Claims and licences').entries.push({ id: 'asset-' + a.id, kind: 'expiry', label: 'Licence ends: ' + clip(a.name, 30), start: d, end: d, status: d < t0 ? 'expired' : 'soon', route: { route: 'content', focus: { tab: 'assets' } }, movable: false });
    });
    // collisions: two campaigns that start the same day on the same channel
    if (by === 'channel') order.forEach(function (k) {
      var seen = {};
      lanes[k].entries.filter(function (e) { return e.kind === 'campaign'; }).forEach(function (e) { (seen[e.start] = seen[e.start] || []).push(e.id); });
      sortedKeys(seen).forEach(function (d) { if (seen[d].length > 1) collisions.push({ lane: k, day: +d, ids: seen[d] }); });
    });
    var rank = { drafts: 8, expiries: 9 };
    order.sort(function (a, b) { return (rank[a] || 0) - (rank[b] || 0) || (a < b ? -1 : 1); });
    order.forEach(function (k) { lanes[k].entries.sort(function (a, b) { return a.start - b.start || (a.id < b.id ? -1 : 1); }); });
    return { startDay: start, days: days, lanes: order.map(function (k) { return lanes[k]; }), collisions: collisions };
  };

  /* ======================= brands, tone presets, evidence, legal ======================= */
  X.MAIN_BRAND = 'main';
  X.brands = function (w) {
    var main = { id: 'main', name: (w && w.meta && w.meta.brandName) || (w && w.meta && w.meta.real ? 'Your brand' : 'Fernway Outfitters'), parentId: null, main: true, tokens: { primary: '', accent: '' }, voiceNote: '', legal: '', emoji: 'off', banned: [] };
    return [main].concat(X.brandRows(w));
  };
  X.brand = function (w, id) { var l = X.brands(w); for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return l[0]; };
  X.activeBrand = function (w) { var a = X.slice(w).active; return X.brand(w, a || 'main'); };
  X.brandOfMessage = function (w, messageId) { var id = X.slice(w).brandOf[messageId]; return X.brand(w, id || 'main'); };
  X.EMOJI = ['off', 'on'];
  X.TONE_AUDIENCE_DEFAULT = 'practical';
  X.toneFor = function (w, audienceId, brandId) {
    var t = X.slice(w).tones;
    return t[(brandId || 'main') + '|' + audienceId] || t['main|' + audienceId] || null;
  };
  X.tonePresets = function (w) {
    var t = X.slice(w).tones, out = [];
    sortedKeys(t).forEach(function (k) { var p = k.split('|'); out.push({ key: k, brandId: p[0], audienceId: p[1], tone: t[k] }); });
    return out;
  };
  // Evidence for a claim: { state: 'none'|'ok'|'soon'|'expired', items, nextExpiry }. Any evidence without an expiry counts as current.
  X.claimEvidence = function (w, claimId) {
    var items = X.evidenceList(w).filter(function (e) { return e.claimId === claimId; }), t = T().dayOf(w.meta.tick), best = null, any = false;
    items.forEach(function (e) {
      var d = e.expiry ? T().dayOfYmd(e.expiry) : null, left = d === null ? null : d - t;
      if (left === null) { any = true; best = best === null ? Infinity : best; return; }
      if (left >= 0) { any = true; best = best === null || left > best ? left : best; }
    });
    if (!items.length) return { state: 'none', items: items, nextExpiry: null, days: null };
    if (!any) return { state: 'expired', items: items, nextExpiry: null, days: null };
    return { state: best !== Infinity && best <= 30 ? 'soon' : 'ok', items: items, days: best === Infinity ? null : best };
  };
  // Claims in the brand book with their evidence, for the Reviewer's duty and the report.
  X.claimsWithEvidence = function (w) {
    return MC.brand.get(w).claims.map(function (c) { return { claim: c, ev: X.claimEvidence(w, c.id) }; });
  };
  X.legalStatus = function (w, kind, ref) {
    var l = X.slice(w).legal.filter(function (r) { return r.kind === kind && r.ref === ref; });
    return l.length ? l[l.length - 1] : null;
  };
  // Compliance over time, from the Reviewer's logged verdicts: one row per week { week, from, to, reviewed, passed, sentBack, findings, overridden, rate }.
  X.complianceSeries = function (w) {
    var G = MC.gates, vs = G && G.verdicts ? G.verdicts(w) : [], by = {};
    vs.forEach(function (v) {
      var wk = Math.floor(T().dayOf(v.tick) / 7), r = by[wk] = by[wk] || { week: wk, reviewed: 0, passed: 0, sentBack: 0, findings: 0, overridden: 0 };
      r.reviewed++; if (v.verdict === 'pass') r.passed++; else if (v.verdict === 'sent-back') r.sentBack++; else r.findings++;
      if (v.override) r.overridden++;
    });
    return sortedKeys(by).map(function (k) { return +k; }).sort(function (a, b) { return a - b; }).map(function (k) {
      var r = by[k]; r.from = k * 7; r.to = k * 7 + 6; r.rate = r.reviewed ? Math.round(100 * r.passed / r.reviewed) : null; return r;
    });
  };
  // What the report says in a sentence, never a number without its reason.
  X.complianceSummary = function (w) {
    var s = X.complianceSeries(w), cl = X.claimsWithEvidence(w);
    var noEv = cl.filter(function (x) { return x.ev.state === 'none'; }).length, expEv = cl.filter(function (x) { return x.ev.state === 'expired'; }).length;
    return { series: s, claimsNoEvidence: noEv, claimsExpiredEvidence: expEv, claims: cl.length,
      text: s.length < 1 ? 'Not enough reviews yet to show a trend.' : 'Last week ' + s[s.length - 1].passed + ' of ' + s[s.length - 1].reviewed + ' reviewed items passed on the first look.' };
  };

  /* ======================= assets: folders, collections, usage map, rights alerts ======================= */
  X.folderOf = function (w, assetId) { return X.slice(w).assetFolder[assetId] || null; };
  X.folderPath = function (w, id) {
    var out = [], seen = {}, f = coll(w, 'folders').byId[id];
    while (f && !seen[f.id]) { seen[f.id] = 1; out.unshift(f.name); f = f.parentId ? coll(w, 'folders').byId[f.parentId] : null; }
    return out.join(' / ');
  };
  X.assetsIn = function (w, folderId) { return MC.assets.list(w).filter(function (a) { return (X.folderOf(w, a.id) || null) === (folderId || null); }); };
  X.collectionsOf = function (w, assetId) { return X.collections(w).filter(function (c) { return (c.assetIds || []).indexOf(assetId) >= 0; }); };
  // usage(world, assetId) -> where an image is used: blocks, messages, campaigns (through their variants), landing pages, designs.
  X.usageMap = function (w, assetId) {
    var A = MC.assets, K0 = K(), blocks = A.blocksUsing(w, assetId), msgs = A.messagesUsing(w, assetId), camps = {}, pages = [], designs = [];
    msgs.forEach(function (m) {
      var v = (w.variants && w.variants.byId) || {};
      sortedKeys(v).forEach(function (id) { var x = v[id]; if (x.messageId === m.id && x.campaignId && x.status !== 'retired') camps[x.campaignId] = (w.campaigns.byId[x.campaignId]) || null; });
    });
    if (MC.landing && MC.landing.pages) MC.landing.pages(w).forEach(function (pg) { if (JSON.stringify(pg.blocks || []).indexOf(assetId) >= 0) pages.push(pg); });
    var ds = (w.content && w.content.designs) || null;
    if (ds) ds.order.forEach(function (id) { var d = ds.byId[id]; if (d && JSON.stringify(d).indexOf(assetId) >= 0) designs.push(d); });
    void K0;
    return { blocks: blocks, messages: msgs, campaigns: sortedKeys(camps).map(function (k) { return camps[k]; }).filter(Boolean), pages: pages, designs: designs,
      total: blocks.length + msgs.length + pages.length + designs.length };
  };
  // Images whose licence ends before a campaign that uses them finishes, or has already ended: [{asset, campaign, daysShort, expired}]
  X.rightsAlerts = function (w) {
    var out = [], t = T().dayOf(w.meta.tick);
    MC.assets.list(w).forEach(function (a) {
      var e = a.rights && a.rights.expires; if (!e || a.removed) return;
      var d = T().dayOfYmd(e); if (d === null) return;
      var u = X.usageMap(w, a.id);
      u.campaigns.forEach(function (c) {
        if (c.status === 'completed') return;
        var cend = T().dayOf(c.endTick - 1);
        if (d < cend) out.push({ asset: a, campaign: c, expiresDay: d, campaignEndDay: cend, expired: d < t, daysShort: cend - d });
      });
      if (!u.campaigns.length && u.messages.length && d - t <= 30) out.push({ asset: a, campaign: null, expiresDay: d, campaignEndDay: null, expired: d < t, daysShort: 0, messages: u.messages.length });
    });
    out.sort(function (a, b) { return (a.expired === b.expired ? 0 : a.expired ? -1 : 1) || a.expiresDay - b.expiresDay || (a.asset.id < b.asset.id ? -1 : 1); });
    return out;
  };

  /* ======================= brand-scoped score (extends MC.brand.score) ======================= */
  // Scores a variant for one brand: the book's rules, plus that brand's own banned words, emoji policy and legal footer.
  X.scoreAs = function (w, variant, brandId) {
    var b = X.brand(w, brandId || 'main'), B = MC.brand, res;
    var w2 = w;
    if (b && !b.main && (b.banned || []).length) {
      var g = (w.guardrails && w.guardrails.brand) || {};
      w2 = assign({}, w, { guardrails: assign({}, w.guardrails, { brand: assign({}, g, { banned: (g.banned || []).concat(b.banned) }) }) });
    }
    res = B.score(w2, variant);
    var f = variant.fields || {}, all = sortedKeys(f).map(function (k) { return str(f[k]); }).join(' \n ');
    var extra = [];
    if (b && b.emoji !== 'on' && /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(all)) extra.push({ id: 'emoji', group: 'brand', label: 'Emoji policy', status: 'warn', detail: b.name + ' keeps emoji off. Take them out.', fix: null });
    if (b && b.legal && all.toLowerCase().indexOf(b.legal.toLowerCase().slice(0, 40)) < 0 && variant.channel === 'email') extra.push({ id: 'brand-legal', group: 'claims', label: 'Brand legal line', status: 'warn', detail: 'Add ' + b.name + '’s legal line: “' + clip(b.legal, 80) + '”.', fix: null });
    if (!extra.length) return assign(res, { brandId: b && b.id });
    var rules = res.rules.concat(extra), failing = res.failing.concat(extra), score = Math.max(0, res.score - extra.length * 10);
    return assign({}, res, { rules: rules, failing: failing, score: score, brandId: b && b.id });
  };

  /* ======================= brand book edits teach the Copy Drafter (follow-up) ======================= */
  // Rebuilds the preferences derived from the book (source 'brand', fromBrand key). Called from brand/update after the book changes,
  // so undo and redo keep them in step. Pure on the world it is given.
  X.syncBrandPrefs = function (world, ctx) {
    var P = MC.prefs; if (!P) return;
    var book = MC.brand.get(world), items = (world.prefs && world.prefs.items) || [], seq = (world.prefs && world.prefs.seq) || 0;
    var keep = items.filter(function (x) { return !(x.source === 'brand' && x.fromBrand); });
    var want = [];
    (book.preferred || []).forEach(function (p) {
      if (!p.use || !(p.avoid || []).length) return;
      var a = p.avoid.filter(Boolean);
      want.push({ key: 'pref:' + p.id, text: ('Say “' + p.use + '” rather than ' + a.map(function (x) { return '“' + x + '”'; }).join(', ') + '.').slice(0, 160), rule: a.length === 1 && a[0].length >= 2 ? { kind: 'avoidWord', word: a[0].toLowerCase() } : null });
    });
    if (book.confirmed && book.voiceNote) want.push({ key: 'voice', text: ('Voice: ' + book.voiceNote).slice(0, 160), rule: null });
    (book.claims || []).slice(0, 6).forEach(function (c) { if (c.expiry && MC.brand.claimState(c, world).state === 'expired') want.push({ key: 'claim:' + c.id, text: ('Don’t use the expired claim “' + clip(c.text, 60) + '”.').slice(0, 160), rule: { kind: 'avoidWord', word: c.text.toLowerCase().slice(0, 30) } }); });
    var existing = {};
    items.forEach(function (x) { if (x.source === 'brand' && x.fromBrand) existing[x.fromBrand] = x; });
    var added = [], room = 30 - keep.filter(function (x) { return x.roleId === 'copy'; }).length;
    want.forEach(function (x) {
      if (room <= 0) return;
      var ex = existing[x.key];
      if (ex && ex.text === x.text) { added.push(ex); room--; return; }
      seq++; room--;
      added.push({ id: 'pf-' + seq, roleId: 'copy', text: x.text, source: 'brand', rule: x.rule, tick: ctx.tick, by: ctx.by || null, fromBrand: x.key });
    });
    var next = keep.concat(added);
    if (JSON.stringify(next) === JSON.stringify(items)) return;
    world.prefs = { seq: seq, items: next };
  };

  /* ======================= redraft after the Reviewer sends copy back (follow-up) ======================= */
  // redrafts(world) -> [{ blockId, verdict, reasons:[text], text, kind }]: blocks the Reviewer sent back to the Copy Drafter that have no newer fork yet.
  X.redrafts = function (w) {
    var G = MC.gates, K0 = K(), B = MC.brand, out = [], done = {};
    if (!G || !G.verdicts || !K0 || !w.content) return out;
    K0.blocks(w).forEach(function (b) { if (b.forkOf) done[b.forkOf + '@' + b.createdTick] = 1; });
    function hasFork(blockId, tick) { return K0.blocks(w).some(function (b) { return b.forkOf === blockId && b.createdTick >= tick; }); }
    G.verdicts(w).forEach(function (v) {
      if (v.verdict !== 'sent-back' || v.to !== 'copy' || v.override) return;
      var ids = [];
      if (v.kind === 'block') ids = [v.id];
      else if (v.kind === 'message') { var m = K0.message(w, v.id); if (m) ids = K0.blockIdsOf(m); }
      ids.forEach(function (id) {
        var b = K0.block(w, id);
        if (!b || b.retired || b.archived || typeof b.value !== 'string' || !TEXT_KINDS[b.kind] || String(b.author || '').indexOf('agent:copy') !== 0) return;
        if (hasFork(id, v.tick)) return;
        var res = B.score(w, { channel: 'email', fields: { subject: clip(b.value, 120), body: b.value }, offer: 'none' });
        var edit = (res.suggested || []).filter(function (s) { return s.field === 'body' && s.value !== b.value; })[0] || (res.suggested || []).filter(function (s) { return s.field === 'subject'; })[0];
        var text = edit && edit.field === 'body' ? edit.value : b.value;
        // a hard banned word the checks name: take it out by hand
        B.banned(w).forEach(function (bw) { text = text.replace(new RegExp('\\b' + esc(bw) + '\\b', 'gi'), '').replace(/\s{2,}/g, ' ').replace(/\s+([.,!?])/g, '$1').trim(); });
        if (/!/.test(text) && (v.reasons || []).some(function (r) { return /exclam/i.test(r.text); })) text = text.replace(/!+/g, '.');
        if (!text || text === b.value || K0.valueError(b.kind, text)) return;
        out.push({ blockId: id, kind: b.kind, verdictKey: v.key, reasons: (v.reasons || []).map(function (r) { return r.text; }).slice(0, 3), before: b.value, text: text, tick: v.tick });
      });
    });
    return out;
  };
  X.redraftProposals = function (w) {
    var rs = X.redrafts(w).slice(0, 3), K0 = K();
    if (!rs.length) return [];
    return [{
      kind: 'redraft-after-review', risk: 'low', mustQueue: true, horizon: 0, target: { kind: 'library', id: 'redraft' },
      title: 'Redraft ' + plural(rs.length, 'block') + ' the Reviewer sent back',
      rationale: 'The Brand & Compliance Reviewer sent this copy back: ' + rs.map(function (r) { return '“' + clip(r.before, 40) + '” (' + clip(r.reasons[0] || 'needs changes', 90) + ')'; }).join('; ') + '. I wrote a corrected version of each as a new version for review; the originals are not touched.',
      evidence: rs.map(function (r) { return { label: K0.KIND_LABEL[r.kind], value: clip(r.reasons[0] || 'Needs changes', 80) }; }),
      impact: null,
      actions: rs.map(function (r) { return { type: 'block/create', payload: { block: { kind: r.kind, value: r.text, tags: clone((K0.block(w, r.blockId) || {}).tags || {}) }, forkOf: r.blockId, note: 'Redrafted after review: ' + clip(r.reasons[0] || 'needs changes', 140) } }; }),
      diff: rs.map(function (r) { return { label: K0.KIND_LABEL[r.kind], before: clip(r.before, 70), after: clip(r.text, 70) }; })
    }];
  };

  /* ======================= catalog actions ======================= */
  function define() {
    var Cat = C();
    if (!Cat || !Cat.define || Cat.get('cx/snippetSave')) return;

    defineColl(Cat, 'snippet', { key: 'snippets', noun: 'snippet', label: 'Save snippet', pre: 'sn', perm: 'copy', permWhat: 'change the snippet library',
      clean: function (world, p, ex) {
        var e = nameErr(p, 40, 'snippet'); if (e) return { err: e };
        if (!/^[a-z0-9][a-z0-9 \-]{0,38}$/i.test(p.name.trim())) return { err: 'Snippet names use letters, numbers, spaces and dashes.' };
        if (typeof p.text !== 'string' || !p.text.trim()) return { err: 'Write the snippet text.' };
        if (p.text.length > 400) return { err: 'Snippets are limited to 400 characters.' };
        if (/\[\[/.test(p.text)) return { err: 'A snippet can’t contain another snippet.' };
        var dup = X.snippetByName(world, p.name); if (dup && (!ex || dup.id !== ex.id)) return { err: 'There is already a snippet called “' + dup.name + '”.' };
        return { rec: { name: p.name.trim(), text: p.text.trim(), ver: ((ex && ex.ver) || 0) + 1 } };
      },
      canRemove: function (world, rec) { var u = X.snippetUsage(world, rec); return u.blocks.length ? 'Used in ' + plural(u.blocks.length, 'block') + '. Take it out of those first.' : null; } });

    defineColl(Cat, 'kit', { key: 'kits', noun: 'content kit', label: 'Save content kit', pre: 'kit', perm: 'copy', permWhat: 'change content kits',
      clean: function (world, p) {
        var e = nameErr(p, 60, 'kit'); if (e) return { err: e };
        if (!world.campaigns.byId[p.campaignId]) return { err: 'Pick a campaign.' };
        if (!Array.isArray(p.messageIds) || p.messageIds.length > 12) return { err: 'A kit holds up to 12 messages.' };
        for (var i = 0; i < p.messageIds.length; i++) if (!K().message(world, p.messageIds[i])) return { err: 'A message in this kit no longer exists.' };
        if (p.notes !== undefined && (typeof p.notes !== 'string' || p.notes.length > 240)) return { err: 'Notes are limited to 240 characters.' };
        return { rec: { name: p.name.trim(), campaignId: p.campaignId, messageIds: p.messageIds.slice(), notes: str(p.notes).trim() } };
      } });

    defineColl(Cat, 'feed', { key: 'feeds', noun: 'product feed', label: 'Save product feed', pre: 'fd', perm: 'copy', permWhat: 'change product feeds',
      clean: function (world, p) {
        var e = nameErr(p, 50, 'feed'); if (e) return { err: e };
        if (p.mode !== 'feed' && p.mode !== 'recommend') return { err: 'Pick a feed or a recommendation list.' };
        var r = isObj(p.rule) ? p.rule : {};
        if (r.sort !== undefined && !X.FEED_SORTS[r.sort]) return { err: 'Unknown sort order.' };
        if (r.limit !== undefined && !(isInt(r.limit) && r.limit >= 1 && r.limit <= 12)) return { err: 'Show between 1 and 12 products.' };
        if (r.maxPrice !== undefined && r.maxPrice !== null && !(typeof r.maxPrice === 'number' && r.maxPrice > 0 && r.maxPrice < 100000)) return { err: 'The price limit must be a positive number.' };
        if (r.cat && !X.productsOf(world).some(function (x) { return (x.cat || x.category) === r.cat; })) return { err: 'No product is in that category.' };
        if (p.fallbackId && !X.productsOf(world).some(function (x) { return x.id === p.fallbackId; })) return { err: 'The fallback product doesn’t exist.' };
        return { rec: { name: p.name.trim(), mode: p.mode, basis: p.basis === 'complements' ? 'complements' : 'popular', fallbackId: p.fallbackId || null,
          rule: { cat: r.cat || null, maxPrice: r.maxPrice || null, sort: r.sort || 'margin', limit: r.limit || 4 } } };
      } });

    defineColl(Cat, 'folder', { key: 'folders', noun: 'folder', label: 'Save folder', pre: 'fo', perm: 'copy', permWhat: 'organise images',
      clean: function (world, p, ex) {
        var e = nameErr(p, 40, 'folder'); if (e) return { err: e };
        var par = p.parentId || null;
        if (par) {
          if (!coll(world, 'folders').byId[par]) return { err: 'The parent folder no longer exists.' };
          var seen = {}, f = coll(world, 'folders').byId[par];
          while (f) { if (ex && f.id === ex.id) return { err: 'A folder can’t sit inside itself.' }; if (seen[f.id]) break; seen[f.id] = 1; f = f.parentId ? coll(world, 'folders').byId[f.parentId] : null; }
          if (X.folderPath(world, par).split(' / ').length >= 4) return { err: 'Folders go up to 4 levels deep.' };
        }
        var dup = X.folders(world).filter(function (x) { return (x.parentId || null) === par && x.name.toLowerCase() === p.name.trim().toLowerCase() && (!ex || x.id !== ex.id); })[0];
        if (dup) return { err: 'There is already a folder called “' + dup.name + '” here.' };
        return { rec: { name: p.name.trim(), parentId: par } };
      },
      canRemove: function (world, rec) {
        if (X.folders(world).some(function (f) { return f.parentId === rec.id; })) return 'This folder has folders inside it. Move or remove those first.';
        var n = Object.keys(X.slice(world).assetFolder).filter(function (k) { return X.slice(world).assetFolder[k] === rec.id; }).length;
        return n ? plural(n, 'image') + ' sit in this folder. Move them out first.' : null;
      } });

    defineColl(Cat, 'collection', { key: 'collections', noun: 'collection', label: 'Save collection', pre: 'co', perm: 'copy', permWhat: 'organise images',
      clean: function (world, p) {
        var e = nameErr(p, 40, 'collection'); if (e) return { err: e };
        if (!Array.isArray(p.assetIds) || p.assetIds.length > 100) return { err: 'A collection holds up to 100 images.' };
        for (var i = 0; i < p.assetIds.length; i++) if (!MC.assets.get(world, p.assetIds[i])) return { err: 'An image in this collection no longer exists.' };
        return { rec: { name: p.name.trim(), assetIds: p.assetIds.filter(function (x, i2, a) { return a.indexOf(x) === i2; }) } };
      } });

    defineColl(Cat, 'brand', { key: 'brands', noun: 'brand', label: 'Save brand', pre: 'br', perm: 'copy', permWhat: 'change brands',
      clean: function (world, p, ex) {
        var e = nameErr(p, 50, 'brand'); if (e) return { err: e };
        if (p.parentId && p.parentId !== 'main' && !coll(world, 'brands').byId[p.parentId]) return { err: 'The parent brand no longer exists.' };
        if (ex && p.parentId === ex.id) return { err: 'A brand can’t be its own parent.' };
        var t = isObj(p.tokens) ? p.tokens : {};
        ['primary', 'accent'].forEach(function (k) { if (t[k] && !/^#[0-9a-f]{6}$/i.test(t[k])) e = 'Colours look like #1f6b4a.'; });
        if (e) return { err: e };
        if (p.voiceNote !== undefined && (typeof p.voiceNote !== 'string' || p.voiceNote.length > 400)) return { err: 'The voice note is limited to 400 characters.' };
        if (p.legal !== undefined && (typeof p.legal !== 'string' || p.legal.length > 300)) return { err: 'The legal line is limited to 300 characters.' };
        if (p.emoji !== undefined && X.EMOJI.indexOf(p.emoji) < 0) return { err: 'Emoji is on or off.' };
        if (p.banned !== undefined && (!Array.isArray(p.banned) || p.banned.length > 30 || p.banned.some(function (x) { return typeof x !== 'string' || !x.trim() || x.length > 30; }))) return { err: 'Up to 30 banned words of 30 characters.' };
        var dup = X.brands(world).filter(function (b) { return b.name.toLowerCase() === p.name.trim().toLowerCase() && (!ex || b.id !== ex.id); })[0];
        if (dup) return { err: 'There is already a brand called “' + dup.name + '”.' };
        return { rec: { name: p.name.trim(), parentId: p.parentId || null, tokens: { primary: t.primary || '', accent: t.accent || '' }, voiceNote: str(p.voiceNote).trim(), legal: str(p.legal).trim(),
          emoji: p.emoji || 'off', banned: (p.banned || []).map(function (x) { return x.trim(); }) } };
      },
      canRemove: function (world, rec) {
        if (X.brandRows(world).some(function (b) { return b.parentId === rec.id; })) return 'This brand has sub-brands. Remove or move those first.';
        var n = Object.keys(X.slice(world).brandOf).filter(function (k) { return X.slice(world).brandOf[k] === rec.id; }).length;
        return n ? plural(n, 'message') + ' use this brand. Move them to another brand first.' : null;
      } });

    defineColl(Cat, 'evidence', { key: 'evidence', noun: 'evidence', label: 'Add claim evidence', pre: 'ev', perm: 'legal', permWhat: 'add claim evidence',
      clean: function (world, p) {
        var e = nameErr(p, 80, 'evidence');
        if (e) return { err: 'Name the document or link.' };
        if (!MC.brand.get(world).claims.some(function (c) { return c.id === p.claimId; })) return { err: 'Pick one of the approved claims.' };
        if (p.kind !== 'link' && p.kind !== 'file') return { err: 'Evidence is a link or a file.' };
        if (p.kind === 'link' && !/^https?:\/\/[^\s]{3,200}$/i.test(str(p.ref))) return { err: 'A link starts with https://.' };
        if (p.kind === 'file' && (typeof p.ref !== 'string' || !/^[0-9a-f]{8}$/.test(p.ref))) return { err: 'The file fingerprint is missing.' };
        if (p.expiry && !(/^\d{4}-\d{2}-\d{2}$/.test(p.expiry) && T().dayOfYmd(p.expiry) !== null)) return { err: 'Use a real expiry date.' };
        if (p.size !== undefined && !(isInt(p.size) && p.size >= 0 && p.size <= 5 * 1024 * 1024)) return { err: 'Files up to 5 MB.' };
        return { rec: { name: p.name.trim(), claimId: p.claimId, kind: p.kind, ref: p.ref, expiry: p.expiry || '', size: p.size || 0 } };
      } });

    Cat.define('cx/legalRecord', {
      by: ['user'], label: 'Record a legal decision',
      entity: function (p, created) { return created && created[0] ? { kind: 'legal', id: created[0] } : undefined; },
      validate: function (world, p, ctx) {
        var e = permErr(ctx, 'legal', 'record legal decisions'); if (e) return e;
        if (!isObj(p)) return 'Missing decision.';
        if (['claim', 'message', 'brand'].indexOf(p.kind) < 0) return 'Pick what was reviewed.';
        if (typeof p.ref !== 'string' || !p.ref) return 'Pick the item.';
        if (p.kind === 'claim' && !MC.brand.get(world).claims.some(function (c) { return c.id === p.ref; })) return 'That claim no longer exists.';
        if (p.kind === 'message' && !K().message(world, p.ref)) return 'That message no longer exists.';
        if (p.decision !== 'approved' && p.decision !== 'changes') return 'Approve it or ask for changes.';
        if (p.decision === 'changes' && (typeof p.note !== 'string' || !p.note.trim())) return 'Say what has to change.';
        if (p.note !== undefined && (typeof p.note !== 'string' || p.note.length > 300)) return 'Notes are limited to 300 characters.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var id = nextId(world, 'lg'); ctx.created.push(id);
        var ver = p.kind === 'message' ? (K().message(world, p.ref) || {}).ver : (p.kind === 'brand' ? MC.brand.get(world).ver : null);
        var s = X.slice(world), l = s.legal.concat([{ id: id, kind: p.kind, ref: p.ref, ver: ver === undefined ? null : ver, decision: p.decision, note: str(p.note).trim(), by: ctx.by || 'user', tick: ctx.tick }]);
        putField(world, 'legal', l.length > 300 ? l.slice(l.length - 300) : l);
      },
      inverse: function () { return []; },
      describe: function (world, p) { return 'You recorded legal ' + (p.decision === 'approved' ? 'approval' : 'changes asked') + ' for a ' + p.kind; }
    });

    Cat.define('cx/brandSwitch', {
      by: ['user'], label: 'Switch brand',
      entity: function () { return undefined; },
      validate: function (world, p) { return p && (p.id === null || p.id === 'main' || coll(world, 'brands').byId[p.id]) ? null : 'That brand no longer exists.'; },
      reduce: function (world, p) { putField(world, 'active', p.id === 'main' ? null : p.id); },
      inverse: function (world) { return [{ type: 'cx/brandSwitch', payload: { id: X.slice(world).active || 'main' } }]; },
      describe: function (world, p) { return 'You switched to ' + (X.brand(world, p.id || 'main').name); }
    });
    Cat.define('cx/brandAssign', {
      by: ['user'], label: 'Set a message’s brand',
      entity: function (p) { return p && p.messageId ? { kind: 'message', id: p.messageId } : undefined; },
      validate: function (world, p, ctx) {
        var e = permErr(ctx, 'copy', 'change brands'); if (e) return e;
        if (!p || !K().message(world, p.messageId)) return 'That message no longer exists.';
        return p.brandId === null || p.brandId === 'main' || (p.brandId && coll(world, 'brands').byId[p.brandId]) ? null : 'That brand no longer exists.';
      },
      reduce: function (world, p) { putMap(world, 'brandOf', p.messageId, p.brandId === 'main' ? null : p.brandId); },
      inverse: function (world, p) { return [{ type: 'cx/brandAssign', payload: { messageId: p.messageId, brandId: X.slice(world).brandOf[p.messageId] || null } }]; },
      describe: function (world, p) { var m = K().message(world, p.messageId); return 'You set the brand of “' + clip(m && m.name, 40) + '” to ' + X.brand(world, p.brandId || 'main').name; }
    });
    Cat.define('cx/toneSet', {
      by: ['user'], label: 'Set a tone for an audience',
      entity: function () { return undefined; },
      validate: function (world, p, ctx) {
        var e = permErr(ctx, 'copy', 'change tone presets'); if (e) return e;
        if (!p || !world.segments.byId[p.audienceId]) return 'That audience no longer exists.';
        if (p.brandId && p.brandId !== 'main' && !coll(world, 'brands').byId[p.brandId]) return 'That brand no longer exists.';
        return p.tone === null || (MC.copy.TONES || []).indexOf(p.tone) >= 0 ? null : 'Unknown tone.';
      },
      reduce: function (world, p) { putMap(world, 'tones', (p.brandId || 'main') + '|' + p.audienceId, p.tone); },
      inverse: function (world, p) { return [{ type: 'cx/toneSet', payload: { audienceId: p.audienceId, brandId: p.brandId || 'main', tone: X.slice(world).tones[(p.brandId || 'main') + '|' + p.audienceId] || null } }]; },
      describe: function (world, p) { var s = world.segments.byId[p.audienceId]; return p.tone ? 'You set the tone for ' + (s ? s.name : 'an audience') + ' to ' + p.tone : 'You cleared the tone for ' + (s ? s.name : 'an audience'); }
    });
    Cat.define('cx/assetMove', {
      by: ['user'], label: 'Move images to a folder',
      entity: function () { return undefined; },
      validate: function (world, p, ctx) {
        var e = permErr(ctx, 'copy', 'organise images'); if (e) return e;
        if (!p || !Array.isArray(p.ids) || !p.ids.length || p.ids.length > 200) return 'Pick up to 200 images.';
        if (p.folderId && !coll(world, 'folders').byId[p.folderId]) return 'That folder no longer exists.';
        for (var i = 0; i < p.ids.length; i++) if (!MC.assets.get(world, p.ids[i])) return 'An image no longer exists.';
        return null;
      },
      reduce: function (world, p) { p.ids.forEach(function (id) { putMap(world, 'assetFolder', id, p.folderId || null); }); },
      inverse: function (world, p) {
        var by = {};
        p.ids.forEach(function (id) { var f = X.slice(world).assetFolder[id] || null; (by[f || ''] = by[f || ''] || []).push(id); });
        return sortedKeys(by).map(function (f) { return { type: 'cx/assetMove', payload: { ids: by[f], folderId: f || null } }; });
      },
      describe: function (world, p) { return 'You moved ' + plural(p.ids.length, 'image') + (p.folderId ? ' to “' + X.folderPath(world, p.folderId) + '”' : ' out of their folder'); }
    });

    // Find and replace: the person has seen every change in the preview; the payload carries each block's new text and the old one for undo.
    Cat.define('cx/replaceAll', {
      by: ['user', 'agent:*'], label: 'Find and replace in blocks',
      entity: function () { return undefined; },
      validate: function (world, p, ctx) {
        var e = permErr(ctx, 'copy', 'change copy'); if (e) return e;
        if (!isObj(p) || !Array.isArray(p.changes) || !p.changes.length) return 'Nothing to change.';
        if (p.changes.length > 60) return 'Change up to 60 blocks at a time.';
        for (var i = 0; i < p.changes.length; i++) {
          var c = p.changes[i], b = K().block(world, c.id);
          if (!b) return 'A block no longer exists.';
          if (b.retired || b.archived) return 'A block is retired or archived.';
          if (typeof c.value !== 'string') return 'Missing new text.';
          var er = K().valueError(b.kind, c.value); if (er) return er;
        }
        return null;
      },
      reduce: function (world, p, ctx) {
        var c0 = world.content, blocks = assign({}, c0.blocks.byId), msgs = assign({}, c0.messages.byId), by = ctx.user ? (ctx.by || 'user') : ctx.origin;
        p.changes.forEach(function (ch) {
          var b = blocks[ch.id]; if (!b || b.value === ch.value) return;
          var nb = assign({}, b, { value: ch.value, review: 'draft', ver: b.ver + 1, updatedBy: ctx.origin, updatedTick: ctx.tick });
          nb.history = (b.history || []).concat([{ ver: nb.ver, value: ch.value, tags: JSON.parse(JSON.stringify(b.tags || {})), by: by, tick: ctx.tick, note: 'Find and replace' }]).slice(-30);
          blocks[ch.id] = nb;
          K().messagesUsing(world, ch.id).forEach(function (m0) {
            var m = msgs[m0.id] || m0, nm = assign({}, m, { review: 'draft', ver: m.ver + 1, updatedBy: ctx.origin, updatedTick: ctx.tick });
            nm.history = (m.history || []).concat([{ ver: nm.ver, kind: 'block', blockId: ch.id, by: by, tick: ctx.tick, note: 'Find and replace' }]).slice(-30);
            msgs[m.id] = nm;
          });
        });
        world.content = assign({}, c0, { blocks: { byId: blocks, order: c0.blocks.order }, messages: { byId: msgs, order: c0.messages.order } });
      },
      inverse: function (world, p) {
        return [{ type: 'cx/replaceAll', payload: { changes: p.changes.map(function (c) { return { id: c.id, value: K().block(world, c.id).value }; }), find: p.replace, replace: p.find } }];
      },
      describe: function (world, p) { return 'You replaced “' + clip(p.find, 30) + '” with “' + clip(p.replace, 30) + '” in ' + plural(p.changes.length, 'block'); }
    });

    if (Cat.UNDO_TABLE) {
      Cat.UNDO_TABLE['cx/brandSwitch'] = ['setting', 'switches back to the previous brand'];
      Cat.UNDO_TABLE['cx/brandAssign'] = ['setting', 'restores the previous brand'];
      Cat.UNDO_TABLE['cx/toneSet'] = ['setting', 'restores the previous tone'];
      Cat.UNDO_TABLE['cx/assetMove'] = ['setting', 'puts the images back'];
      Cat.UNDO_TABLE['cx/replaceAll'] = ['content', 'puts the old wording back in every block'];
    }
  }
  define();
})();
