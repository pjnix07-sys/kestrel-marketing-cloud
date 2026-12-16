/* Marketing Cloud - MC.catalog: typed action catalog with validators, copy-on-write
   reducers and inverses. Every user change and every agent change goes through apply().
   Entity slices are copy-on-write; columnar data is mutated in place and followed by a rev bump. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var C = MC.catalog = MC.catalog || {};

  var assign = Object.assign;
  var defs = {};

  var GOALS = ['revenue', 'conversions', 'reactivation', 'engagement', 'launch'];
  var TONES = ['practical', 'adventurous', 'warm', 'urgent'];
  var OFFERS = ['none', 'freeship', 'pct15', 'pct25', 'gift'];
  var STATUSES = ['draft', 'scheduled', 'live', 'paused', 'completed'];
  var V_STATUSES = ['draft', 'live', 'paused', 'retired'];
  var FIELD_KEYS = ['subject', 'preheader', 'headline', 'body', 'cta', 'link', 'imageId', 'alt', 'sms',
    'pushTitle', 'pushBody', 'socialText', 'socialHeadline'];
  var STEP_TYPES = ['entry', 'send', 'wait', 'waitUntil', 'decide', 'split', 'branch', 'update', 'exit', 'goal', 'best', 'engage', 'sync', 'webhook' /* P8-F */];   // see js/core/journey.js
  var CADENCES = [1, 2, 3, 6, 12, 24, 48, 72, 168];

  C.GOALS = GOALS; C.TONES = TONES; C.OFFERS = OFFERS; C.FIELD_KEYS = FIELD_KEYS; C.CADENCES = CADENCES;
  C.GOAL_LABEL = { revenue: 'Revenue', conversions: 'Conversions', reactivation: 'Reactivation', engagement: 'Engagement', launch: 'Launch' };

  /* ---------------- team personas and roles (a synthetic team; proves the governance model) ---------------- */
  var PERSONAS = [
    { id: 'admin', name: 'Dana Whitfield', role: 'Admin', perms: ['approve', 'copy', 'review', 'legal', 'schedule', 'check', 'submit', 'settings'] },
    { id: 'manager', name: 'Marcus Oyelaran', role: 'Campaign manager', perms: ['approve', 'schedule', 'check', 'submit'] },
    { id: 'content', name: 'Priya Raman', role: 'Content lead', perms: ['copy', 'check', 'submit'] },
    { id: 'legal', name: 'Elena Castellanos', role: 'Legal and brand approver', perms: ['approve', 'copy', 'review', 'legal', 'check', 'submit'] },
    // Phase 5 lane K: a reviewer approves or returns content ('review') but does not write it ('copy').
    { id: 'reviewer', name: 'Jun Okafor', role: 'Reviewer', perms: ['review', 'check', 'submit'] },
    { id: 'analyst', name: 'Theo Lindqvist', role: 'Analyst', perms: [] }
  ];
  C.PERSONAS = PERSONAS;
  C.persona = function (id) { for (var i = 0; i < PERSONAS.length; i++) if (PERSONAS[i].id === id) return PERSONAS[i]; return null; };
  C.personaName = function (id) {
    var x = C.persona(id); if (x) return x.name;
    // not a person: an agent id ("content") reads as the agent's name, anything else is at least capitalised
    var a = null; try { a = MC.lead && MC.lead.agentName ? MC.lead.agentName(id) : null; } catch (e) { a = null; }
    if (a && a !== id) return a;
    id = id || ''; return id.charAt(0).toUpperCase() + id.slice(1);
  };
  // by === null/undefined means "no persona" (headless runs, replay): everything is allowed.
  C.can = function (by, perm) { if (!by) return true; var x = C.persona(by); return !!x && x.perms.indexOf(perm) >= 0; };
  function roleErr(ctx, perm, what) {
    if (!ctx.user || C.can(ctx.by, perm)) return null;
    var x = C.persona(ctx.by);
    return (x ? x.role + 's' : 'This role') + ' can’t ' + what + '.';
  }
  function cleanNote(n) { return typeof n === 'string' && n.trim() ? n.trim().slice(0, 240) : null; }
  function currentActor() {
    try { var u = MC.uiStore && MC.uiStore.getState(); return (u && u.persona) || null; } catch (e) { return null; }
  }
  var READY_ITEMS = ['test', 'links', 'legal', 'consent', 'creative'];
  var READY_OWNER = { test: 'manager', links: 'content', legal: 'legal', consent: 'admin', creative: 'content' };
  var READY_PERM = { test: 'check', links: 'check', legal: 'legal', consent: 'check', creative: 'copy' };
  var READY_LABEL = { test: 'Test send to the seed list', links: 'Links and UTMs checked', legal: 'Legal approved', consent: 'Consent verified', creative: 'Creative approved' };
  C.READY_ITEMS = READY_ITEMS; C.READY_OWNER = READY_OWNER; C.READY_LABEL = READY_LABEL; C.SEED_COUNT = 5;
  var REVIEWS = ['draft', 'in_review', 'changes', 'approved'];
  C.REVIEWS = REVIEWS;
  C.reviewOf = function (v) { return (v && v.review) || 'approved'; };
  C.readyMissing = function (c) {
    var r = (c && c.readiness) || {};
    return READY_ITEMS.filter(function (k) { return !(r[k] && r[k].done); });
  };

  function CH() { return MC.CH; }
  function U() { return MC.util; }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function isInt(x) { return isNum(x) && Math.floor(x) === x; }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }

  /* ---------------- registry ---------------- */
  C.define = function (type, def) {
    def.type = type;
    def.by = def.by || ['user'];
    defs[type] = def;
    return def;
  };
  C.get = function (type) { return defs[type] || null; };
  C.types = function () { return Object.keys(defs).sort(); };

  function originAllowed(def, origin) {
    for (var i = 0; i < def.by.length; i++) {
      var b = def.by[i];
      if (b === origin) return true;
      if (b === 'agent:*' && origin.indexOf('agent:') === 0) return true;
    }
    return false;
  }
  C.originAllowed = function (type, origin) { var d = defs[type]; return !!d && originAllowed(d, origin); };

  function makeCtx(world, meta) {
    meta = meta || {};
    var origin = meta.origin || 'user';
    var tick = (meta.tick !== undefined && meta.tick !== null) ? meta.tick : world.meta.tick;
    return {
      origin: origin, tick: tick, user: origin === 'user', by: meta.by || null, note: meta.note || null,
      agent: origin.indexOf('agent:') === 0,
      agentId: origin.indexOf('agent:') === 0 ? origin.slice(6) : null,
      mission: meta.mission === true,   // a mission step acting for an agent (may work on its own drafts)
      created: []
    };
  }

  /* ---------------- created-id placeholders in inverses ---------------- */
  var CREATED_RE = /^\$created:(\d+)$/;
  function substitute(v, created) {
    if (typeof v === 'string') {
      var m = CREATED_RE.exec(v);
      return m && created[+m[1]] !== undefined ? created[+m[1]] : v;
    }
    if (Array.isArray(v)) return v.map(function (x) { return substitute(x, created); });
    if (isObj(v) && !U().isTyped(v)) {
      var o = {};
      Object.keys(v).forEach(function (k) { o[substitute(k, created)] = substitute(v[k], created); });
      return o;
    }
    return v;
  }
  C.substituteCreated = function (actions, created) { return substitute(actions || [], created || []); };

  /* ---------------- apply / inverse / reduce ---------------- */
  // apply(world, action, meta{origin, tick}) -> { ok, error?, created?, inverse? }
  C.apply = function (world, action, meta) {
    if (!world || !action || typeof action.type !== 'string') return { ok: false, error: 'Malformed action.' };
    var def = defs[action.type];
    if (!def) return { ok: false, error: 'Unknown action type ' + action.type + '.' };
    var ctx = makeCtx(world, meta);
    if (!originAllowed(def, ctx.origin)) {
      return { ok: false, error: 'This change can’t be made by ' + (ctx.agent ? agentName(ctx.agentId) : ctx.origin) + '.' };
    }
    var p = action.payload || {};
    var err = def.validate ? def.validate(world, p, ctx) : null;
    if (err) return { ok: false, error: err };
    var inv = def.inverse ? (def.inverse(world, p, ctx) || []) : [];
    var htok = MC.history ? MC.history.begin(world, action, ctx) : null;   // version history (js/core/history.js)
    var res = def.reduce(world, p, ctx);
    if (typeof res === 'string') return { ok: false, error: res };
    if (htok) MC.history.end(world, htok, ctx, substitute(inv, ctx.created));
    return { ok: true, created: ctx.created.slice(), inverse: substitute(inv, ctx.created), info: ctx.info };
  };

  // inverse(world, action, meta?) -> action[] (computed against the world BEFORE apply;
  // ids of entities the action will create appear as '$created:k').
  C.inverse = function (world, action, meta) {
    var def = action && defs[action.type];
    if (!def || !def.inverse) return [];
    var ctx = makeCtx(world, meta || { origin: 'user' });
    return def.inverse(world, action.payload || {}, ctx) || [];
  };

  // Legacy §3 form: applies and returns the world.
  C.reduce = function (world, action, meta) { C.apply(world, action, meta); return world; };

  C.describe = function (world, action) {
    var def = action && defs[action.type];
    if (!def || !def.describe) return action ? action.type : '';
    try { return def.describe(world, action.payload || {}); } catch (e) { return action.type; }
  };

  function A_DIFF(payload, inverse) {
    var out = [], inv = inverse && inverse[0] && inverse[0].payload;
    if (!isObj(payload) || !isObj(inv)) return out;
    sortedKeys(payload).forEach(function (k) {
      var a = payload[k], b = inv[k];
      if (out.length >= 4 || a === b || k === 'id' || k === 'note' || (typeof a === 'object' && a !== null) || (typeof b === 'object' && b !== null)) return;
      if (b === undefined && a === undefined) return;
      out.push({ k: k, before: b === undefined ? null : String(b).slice(0, 80), after: a === undefined ? null : String(a).slice(0, 80) });
    });
    return out;
  }
  // User path: origin 'user', tick = world.meta.tick; appends the log entry and a 'user' feed item.
  C.dispatchUser = function (world, action) {
    if (!world || !action || typeof action.type !== 'string') return { ok: false, error: 'Malformed action.' };
    var def = defs[action.type];
    if (!def) return { ok: false, error: 'Unknown action type ' + action.type + '.' };
    var p = action.payload || {};
    if (isObj(p) && (p.restoreId !== undefined || p.restoreVariants !== undefined)) {
      return { ok: false, error: 'That field is reserved for undo.' };
    }
    var payload = U().clone(p);
    var tick = world.meta.tick;
    var by = Object.prototype.hasOwnProperty.call(action, 'by') ? action.by : currentActor(); // replay passes the logged actor (or null)
    if (isObj(payload)) {
      if ((action.type === 'proposal/approve' || action.type === 'proposal/reject') && payload.note === undefined) {
        try {
          var dn = MC.uiStore && MC.uiStore.getState().decisionNotes;
          if (dn && dn[payload.id]) payload.note = dn[payload.id];
        } catch (e) { /* no ui */ }
      }
      if (payload.note !== undefined) payload.note = cleanNote(payload.note);
    }
    var note = isObj(payload) ? payload.note || null : null;
    // Live path only: high-risk decisions need a named person, so the two-person rule can't be skipped with no actor.
    // (Replay passes the logged actor, which may be null for older entries, and is not checked here.)
    if (!by && isObj(payload) && /^proposal\/(approve|approveMany|undo)$/.test(action.type)) {
      var gids = action.type === 'proposal/approveMany' ? (Array.isArray(payload.ids) ? payload.ids : []) : [payload.id];
      for (var gi = 0; gi < gids.length; gi++) {
        var gx = prop(world, gids[gi]);
        if (gx && gx.risk === 'high') return { ok: false, error: 'High risk changes need a named person. Choose who you’re working as first.' };
      }
    }
    var text = null;
    if (def.describe) { try { text = def.describe(world, payload); } catch (e) { text = null; } }
    var r = C.apply(world, { type: action.type, payload: payload }, { origin: 'user', tick: tick, by: by, note: note });
    if (!r.ok) return { ok: false, error: r.error };
    var entry = { seq: (world.log || []).length + 1, tick: tick, type: action.type, payload: payload };
    // Phase 7 N3: the audit log shows before/after for each change. Compared with the action's own inverse, scalars only, short.
    var df = A_DIFF(payload, r.inverse);
    if (df.length) entry.diff = df;
    if (by) entry.by = by;
    if (note) entry.note = note;
    world.log = (world.log || []).concat([entry]);
    if (note && (action.type === 'proposal/approve' || action.type === 'proposal/reject')) {
      try {
        var dn2 = MC.uiStore && MC.uiStore.getState().decisionNotes;
        if (dn2 && dn2[payload.id] !== undefined) { var nn = assign({}, dn2); delete nn[payload.id]; MC.uiStore.set({ decisionNotes: nn }); }
      } catch (e) { /* no ui */ }
    }
    var silent = action.type.indexOf('proposal/') === 0 || action.type.indexOf('mission/') === 0 || action.type === 'insight/dismiss' ||
      action.type === 'agent/aiRun' || action.type.indexOf('ai/') === 0 || action.type === 'home/visit' /* P7B-W1 */;
    if (!silent) {
      var ent = def.entity ? def.entity(payload, r.created) : null;
      addFeed(world, { tick: tick, kind: 'user', entity: ent || undefined, text: text || action.type, tone: 'neutral', by: by || undefined });
    }
    return { ok: true, created: r.created, info: r.info };
  };

  /* ---------------- copy-on-write helpers ---------------- */
  function stamp(ent, ctx, patch) {
    return assign({}, ent, patch || {}, { ver: (ent.ver || 0) + 1, updatedBy: ctx.origin, updatedTick: ctx.tick });
  }
  function putIn(world, slice, ent) {
    var s = world[slice];
    var byId = assign({}, s.byId);
    byId[ent.id] = ent;
    world[slice] = assign({}, s, { byId: byId });
  }
  function putCampaign(world, c) { putIn(world, 'campaigns', c); }
  function putVariant(world, v) { putIn(world, 'variants', v); }
  function putSegment(world, s) { putIn(world, 'segments', s); }
  function putProposal(world, p) { putIn(world, 'proposals', p); }
  function putAgent(world, a) { putIn(world, 'agents', a); }

  function nextSeq(world) { world.seq = (world.seq || 0) + 1; return world.seq; }

  function addFeed(world, item) {
    var it = assign({ id: 'f-' + nextSeq(world) }, item);
    if (it.entity === undefined) delete it.entity;
    var f = [it].concat(world.feed || []);
    if (f.length > 400) f = f.slice(0, 400);
    world.feed = f;
    return it;
  }
  C.addFeed = addFeed;

  function agentDef(id) {
    try { return (MC.runtime && typeof MC.runtime.def === 'function') ? MC.runtime.def(id) : null; } catch (e) { return null; }
  }
  function agentName(id) { if (MC.team && MC.team.name && MC.team.name(id)) return MC.team.name(id); /* AV2-A1 */ var d = agentDef(id); return (d && d.name) || id; }
  C.agentName = agentName;

  function camp(world, id) { return world.campaigns && world.campaigns.byId[id]; }
  function variant(world, id) { return world.variants && world.variants.byId[id]; }
  function segment(world, id) { return world.segments && world.segments.byId[id]; }
  function cname(world, id) { var c = camp(world, id); return c ? c.name : id; }
  function sname(world, id) { var s = segment(world, id); return s ? s.name : id; }
  function chLabel(ch) { return (CH().LABEL[ch] || ch); }

  // Common campaign validation: exists; agents never touch drafts; completed campaigns are read-only.
  function campErr(world, id, ctx, opts) {
    var c = camp(world, id);
    if (!c) return 'That campaign no longer exists.';
    opts = opts || {};
    if (ctx.agent && !ctx.mission && c.status === 'draft' && !opts.allowDraftForAgent) return 'Agents never change draft campaigns.';
    if (c.status === 'completed' && !opts.allowCompleted) return 'Completed campaigns can’t be changed.';
    return null;
  }

  function variantsOf(world, cid, ch) {
    var out = [];
    var byId = world.variants.byId;
    var ids = sortedKeys(byId);
    for (var i = 0; i < ids.length; i++) {
      var v = byId[ids[i]];
      if (v.campaignId === cid && (!ch || v.channel === ch)) out.push(v);
    }
    return out;
  }
  C.variantsOf = variantsOf;

  function allocSum(a) { var s = 0; sortedKeys(a).forEach(function (k) { s += a[k] > 0 ? a[k] : 0; }); return s; }

  function feedEntity(kind, id) { return id ? { kind: kind, id: id } : null; }

  // Exposed for sibling core files (runtime) that need identical semantics.
  C._h = { stamp: stamp, putIn: putIn, nextSeq: nextSeq, camp: camp, variant: variant, segment: segment, variantsOf: variantsOf };

  /* ---------------- builders shared by create / applyPlan ---------------- */
  function scoreVariant(v) {
    try {
      if (MC.copy && typeof MC.copy.score === 'function') {
        var s = MC.copy.score(v);
        return { score: s.score, open: s.predOpen, click: s.predClick };
      }
    } catch (e) { /* fall through */ }
    return { score: 50, open: 0, click: 0 };
  }
  function setLatent(world, v) {
    if (!(MC.sim && typeof MC.sim.latentFor === 'function')) return;
    if (!world.latent) world.latent = { profiles: {}, variants: {}, curves: {} };
    if (!world.latent.variants) world.latent.variants = {};
    world.latent.variants[v.id] = MC.sim.latentFor(world, v);
  }
  function drawCurves(world, c) {
    if (!(MC.sim && typeof MC.sim.curvesFor === 'function')) return;
    var r = MC.sim.curvesFor(world, c);
    if (r && typeof r === 'object') {
      if (!world.latent) world.latent = { profiles: {}, variants: {}, curves: {} };
      if (!world.latent.curves) world.latent.curves = {};
      sortedKeys(r).forEach(function (k) { world.latent.curves[k] = r[k]; });
    }
  }
  function defaultSteps(goalType, channels) {
    if (MC.data && typeof MC.data.journeyTemplate === 'function') return MC.data.journeyTemplate(goalType, channels);
    return [{ id: 's1', type: 'entry', label: 'Entry', next: 's2' }, { id: 's2', type: 'exit', label: 'Exit' }];
  }

  function stepsErr(steps) {
    if (!Array.isArray(steps) || steps.length < 2) return 'A journey needs at least an entry and an exit step.';
    var ids = {}, entries = 0, i, s;
    for (i = 0; i < steps.length; i++) {
      s = steps[i];
      if (!s || typeof s.id !== 'string' || !s.id) return 'Every journey step needs an id.';
      if (ids[s.id]) return 'Step ids must be unique (' + s.id + ').';
      ids[s.id] = true;
      if (STEP_TYPES.indexOf(s.type) < 0) return 'Unknown step type on ' + s.id + '.';
      if (s.type === 'entry') entries++;
      if (s.type === 'send' && CH().ALL.indexOf(s.channel) < 0) return 'Send step ' + s.id + ' needs a channel.';
      if (s.type === 'wait' && !(isInt(s.waitH) && s.waitH >= 1 && s.waitH <= 720)) return 'Wait step ' + s.id + ' needs 1–720 hours.';
    }
    if (entries !== 1) return 'A journey needs exactly one entry step.';
    for (i = 0; i < steps.length; i++) {
      s = steps[i];
      var refs = [s.next, s.yes, s.no, s.timeout, s.else];
      if (isObj(s.branches)) sortedKeys(s.branches).forEach(function (k) { refs.push(s.branches[k]); });
      if (isObj(s.paths)) sortedKeys(s.paths).forEach(function (k) { refs.push(s.paths[k]); });   /* P8-F: engagement split */
      if (Array.isArray(s.split)) s.split.forEach(function (b) { refs.push(b && b.next); });
      if (Array.isArray(s.cases)) s.cases.forEach(function (b) { refs.push(b && b.next); });
      for (var j = 0; j < refs.length; j++) {
        if (refs[j] !== undefined && refs[j] !== null && !ids[refs[j]]) return 'Step ' + s.id + ' points to a missing step.';
      }
    }
    if (MC.journey && MC.journey.structuralError) return MC.journey.structuralError(steps);   // new step types, split totals, loops without a wait
    return null;
  }
  C.stepsErr = stepsErr;

  function specErr(world, src) {
    if (!isObj(src)) return 'Missing campaign details.';
    if (typeof src.name !== 'string' || !src.name.trim()) return 'Give the campaign a name.';
    if (src.name.length > 80) return 'Campaign names are limited to 80 characters.';
    if (!isObj(src.goal) || GOALS.indexOf(src.goal.type) < 0) return 'Pick a goal.';
    if (!(isNum(src.goal.target) && src.goal.target > 0)) return 'The goal target must be above zero.';
    if (!Array.isArray(src.channels) || !src.channels.length) return 'Pick at least one channel.';
    for (var i = 0; i < src.channels.length; i++) if (CH().ALL.indexOf(src.channels[i]) < 0) return 'Unknown channel ' + src.channels[i] + '.';
    if (!isInt(src.startTick) || !isInt(src.endTick) || src.endTick <= src.startTick) return 'The end date must come after the start date.';
    if (src.tone !== undefined && src.tone !== null && TONES.indexOf(src.tone) < 0) return 'Unknown tone.';
    if (src.offer !== undefined && src.offer !== null && OFFERS.indexOf(src.offer) < 0) return 'Unknown offer.';
    if (src.budget && src.budget.byChannel) {
      var by = src.budget.byChannel, ks = sortedKeys(by);
      for (var k = 0; k < ks.length; k++) if (!(isNum(by[ks[k]]) && by[ks[k]] >= 0)) return 'Budgets must be zero or more.';
    }
    if (src.journey && src.journey.steps) { var se = stepsErr(src.journey.steps); if (se) return se; }
    if (src.program !== undefined && MC.programs) { var pe = MC.programs.programErr(src.program); if (pe) return pe; }   // lane P: always-on programs
    return null;
  }

  function segSpecErr(world, s) {
    if (!isObj(s)) return 'Missing segment details.';
    if (typeof s.name !== 'string' || !s.name.trim()) return 'Give the segment a name.';
    if (s.name.length > 60) return 'Segment names are limited to 60 characters.';
    if (!isObj(s.rule) || (s.rule.op !== 'all' && s.rule.op !== 'any') || !Array.isArray(s.rule.items)) return 'The segment rule is incomplete.';
    if (MC.segments && typeof MC.segments.validate === 'function') {
      var errs = MC.segments.validate(s.rule) || [];
      if (errs.length) return errs[0];
      if (typeof MC.segments.refErrors === 'function') { errs = MC.segments.refErrors(world, s.rule, s.id) || []; if (errs.length) return errs[0]; }   // L3
    }
    return null;
  }

  function countRule(world, rule) {
    try {
      if (MC.segments && typeof MC.segments.evaluate === 'function') return MC.segments.evaluate(world, rule).count;
    } catch (e) { /* uncountable rule */ }
    return 0;
  }

  function createSegmentEntity(world, s, ctx, restoreId) {
    var id = restoreId || ('s-' + nextSeq(world));
    var day = Math.floor(ctx.tick / 24);
    var count = countRule(world, s.rule);
    var seg = restoreId ? assign({}, U().clone(s), {
      id: id, ver: (s.ver || 0) + 1, count: count, countDay: day, updatedBy: ctx.origin, updatedTick: ctx.tick
    }) : {
      id: id, name: s.name.trim(), rule: U().clone(s.rule), author: ctx.user ? 'user' : ctx.origin,
      createdTick: ctx.tick, ver: 1, count: count, countDay: day, countHist: [count],
      updatedBy: ctx.origin, updatedTick: ctx.tick
    };
    putSegment(world, seg);
    if (world.segments.order.indexOf(id) < 0) world.segments = assign({}, world.segments, { order: world.segments.order.concat([id]) });
    U().bump(world, 'segCounts');
    return id;
  }

  function mapId(map, x) { return (typeof x === 'string' && map[x] !== undefined) ? map[x] : x; }

  function buildCampaign(world, src, cid, map, ctx, restore, base) {
    var channels = [];
    src.channels.forEach(function (ch) { if (channels.indexOf(ch) < 0) channels.push(ch); });
    var owned = channels.filter(function (ch) { return CH().OWNED.indexOf(ch) >= 0; });
    var sendHour = {};
    owned.forEach(function (ch) {
      var h = src.sendHour && src.sendHour[ch];
      sendHour[ch] = (h === 'adaptive' || (isInt(h) && h >= 0 && h <= 23)) ? h : 10;
    });
    var byChannel = {}, total = 0;
    channels.forEach(function (ch) {
      var b = src.budget && src.budget.byChannel && src.budget.byChannel[ch];
      byChannel[ch] = isNum(b) && b > 0 ? b : 0; total += byChannel[ch];
    });
    var alloc = {};
    if (isObj(src.alloc)) {
      sortedKeys(src.alloc).forEach(function (ch) {
        if (channels.indexOf(ch) < 0) return;
        var a = {};
        sortedKeys(src.alloc[ch]).forEach(function (k) { a[mapId(map, k)] = src.alloc[ch][k]; });
        alloc[ch] = a;
      });
    }
    var paused = {};
    if (isObj(src.channelPaused)) sortedKeys(src.channelPaused).forEach(function (ch) { if (src.channelPaused[ch]) paused[ch] = true; });
    var goal = { type: src.goal.type, target: src.goal.target };
    var c = {
      id: cid, name: src.name.trim(),
      status: restore ? src.status : 'draft',
      ver: restore ? (src.ver || 0) + 1 : (base ? (base.ver || 0) + 1 : 1),
      goal: goal, startTick: src.startTick, endTick: src.endTick,
      segmentId: src.segmentId ? mapId(map, src.segmentId) : null,
      suppress: (src.suppress || []).map(function (x) { return mapId(map, x); }),
      include: (src.include || []).map(function (x) { return mapId(map, x); }),
      channels: channels,
      productFocus: src.productFocus || null,
      tone: src.tone || 'practical', offer: src.offer || 'none',
      budget: { total: total, byChannel: byChannel },
      alloc: alloc, sendHour: sendHour, channelPaused: paused,
      journey: assign({ steps: (src.journey && src.journey.steps) ? U().clone(src.journey.steps) : defaultSteps(goal.type, channels) }, src.journey && src.journey.exitOnOrder ? { exitOnOrder: true } : {}),
      holdoutPct: restore ? src.holdoutPct : (base ? base.holdoutPct : world.guardrails.holdoutPct),
      createdBy: restore ? src.createdBy : (base ? base.createdBy : (ctx.user ? 'user' : ctx.origin)),
      brief: src.brief !== undefined ? U().clone(src.brief) : (base ? base.brief : null),
      createdTick: restore ? src.createdTick : (base ? base.createdTick : ctx.tick),
      eventDay: (src.eventDay === undefined || src.eventDay === null) ? null : src.eventDay,
      updatedBy: ctx.origin, updatedTick: ctx.tick
    };
    if (src.program) c.program = U().clone(src.program);   // lane P
    c.ctl = (restore && src.ctl) ? U().clone(src.ctl) : { alloc: U().clone(alloc), sendHour: U().clone(sendHour), channelPaused: U().clone(paused) };
    return c;
  }

  function nextLetter(used) {
    for (var i = 0; i < 26; i++) { var L = String.fromCharCode(65 + i); if (!used[L]) return L; }
    return 'Z' + Object.keys(used).length;
  }

  function buildVariant(world, v, c, vid, ctx, restore, used) {
    if (restore) {
      var r = assign({}, U().clone(v), { id: vid, campaignId: c.id, ver: (v.ver || 0) + 1, updatedBy: ctx.origin, updatedTick: ctx.tick });
      used[v.channel + ':' + r.name] = true;
      return r;
    }
    var key = function (n) { return v.channel + ':' + n; };
    var letters = {};
    Object.keys(used).forEach(function (k) { if (k.indexOf(v.channel + ':') === 0) letters[k.slice(v.channel.length + 1)] = true; });
    var name = (typeof v.name === 'string' && v.name && !letters[v.name]) ? v.name : nextLetter(letters);
    used[key(name)] = true;
    var fields = {};
    FIELD_KEYS.forEach(function (k) { if (v.fields && v.fields[k] !== undefined && v.fields[k] !== null) fields[k] = String(v.fields[k]); });
    var status = V_STATUSES.indexOf(v.status) >= 0 ? v.status : (c.status === 'draft' ? 'draft' : 'live');
    var out = {
      id: vid, campaignId: c.id, channel: v.channel, name: name, status: status, ctlStatus: status, ver: 1,
      author: ctx.user ? (ctx.by || 'user') : ctx.origin, fields: fields,
      review: ctx.agent ? 'in_review' : (REVIEWS.indexOf(v.review) >= 0 ? v.review : 'draft'),
      history: [{ kind: 'create', by: ctx.user ? (ctx.by || 'user') : ctx.origin, tick: ctx.tick, note: null, fields: U().clone(fields) }],
      tone: v.tone || c.tone, offer: v.offer || c.offer,
      productId: v.productId !== undefined ? v.productId : c.productFocus,
      createdTick: ctx.tick, updatedBy: ctx.origin, updatedTick: ctx.tick
    };
    out.predicted = (v.predicted && isNum(v.predicted.score)) ? { score: v.predicted.score, open: v.predicted.open, click: v.predicted.click } : scoreVariant(out);
    return out;
  }

  function variantsErr(world, list, channels) {
    if (list === undefined) return null;
    if (!Array.isArray(list)) return 'Variants must be a list.';
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      if (!isObj(v) || channels.indexOf(v.channel) < 0) return 'Each variant needs one of the campaign’s channels.';
      if (v.fields !== undefined && !isObj(v.fields)) return 'Variant fields must be an object.';
    }
    return null;
  }

  // Equal shares for any channel that has variants but no allocation yet.
  function fillAlloc(c, vs) {
    var alloc = assign({}, c.alloc);
    c.channels.forEach(function (ch) {
      var mine = vs.filter(function (v) { return v.channel === ch && v.status !== 'retired' && v.status !== 'paused'; });
      if (!mine.length) return;
      if (alloc[ch] && allocSum(alloc[ch]) > 0) return;
      var a = {};
      mine.forEach(function (v) { a[v.id] = 1 / mine.length; });
      alloc[ch] = a;
    });
    return alloc;
  }

  /* ================= campaign actions ================= */
  function writeNewCampaign(world, c, vs) {
    c.alloc = fillAlloc(c, vs);
    if (!c.ctl || !c.ctl.alloc || !sortedKeys(c.ctl.alloc).length) c.ctl = assign({}, c.ctl, { alloc: U().clone(c.alloc) });
    putCampaign(world, c);
    var cs = world.campaigns;
    var patch = {};
    if (cs.order.indexOf(c.id) < 0) patch.order = cs.order.concat([c.id]);
    var all = cs.all || cs.order;
    if (all.indexOf(c.id) < 0) patch.all = all.concat([c.id]);
    else if (!cs.all) patch.all = all.slice();
    world.campaigns = assign({}, world.campaigns, patch);
    vs.forEach(function (v) { putVariant(world, v); setLatent(world, v); });
    drawCurves(world, c);
  }

  C.define('campaign/create', {
    by: ['user', 'agent:planner', 'agent:lifecycle' /* AV2-A2: Lifecycle Manager drafts missing programs */],
    label: 'Create campaign',
    entity: function (p, created) { return feedEntity('campaign', created && created[p.segment ? 1 : 0]); },
    validate: function (world, p, ctx) {
      if (p.restoreId !== undefined && (typeof p.restoreId !== 'string' || camp(world, p.restoreId))) return 'That campaign already exists.';
      var e = specErr(world, p.campaign); if (e) return e;
      if (p.segment) { e = segSpecErr(world, p.segment); if (e) return e; }
      else if (p.campaign.segmentId && !segment(world, p.campaign.segmentId)) return 'Pick an audience segment that exists.';
      return variantsErr(world, p.variants, p.campaign.channels);
    },
    reduce: function (world, p, ctx) {
      var restore = typeof p.restoreId === 'string';
      var map = {};
      if (p.segment) {
        var sid = createSegmentEntity(world, p.segment, ctx, null);
        map['$1'] = sid; if (p.segment.tmpId) map[p.segment.tmpId] = sid;
        ctx.created.push(sid);
      }
      var cid = restore ? p.restoreId : 'c-' + nextSeq(world);
      ctx.created.push(cid);
      var list = p.variants || [];
      var vids = list.map(function (v, k) {
        var id = (restore && v.id) ? v.id : 'v-' + nextSeq(world);
        map[v.tmpId || ('$v' + k)] = id;
        if (v.tmpId) map['$v' + k] = id;
        ctx.created.push(id);
        return id;
      });
      var c = buildCampaign(world, p.campaign, cid, map, ctx, restore, null);
      var used = {};
      var vs = list.map(function (v, k) { return buildVariant(world, v, c, vids[k], ctx, restore, used); });
      writeNewCampaign(world, c, vs);
    },
    inverse: function (world, p) {
      var k = p.segment ? 1 : 0;
      var inv = [{ type: 'campaign/remove', payload: { id: '$created:' + k } }];
      if (p.segment) inv.push({ type: 'segment/remove', payload: { id: '$created:0' } });
      return inv;
    },
    describe: function (world, p) { return 'You created the draft “' + (p.campaign && p.campaign.name) + '”'; }
  });

  C.define('campaign/remove', {
    by: ['user', 'agent:planner', 'agent:lifecycle' /* undoing a draft the Lifecycle Manager made */],
    label: 'Delete draft campaign',
    entity: function (p) { return feedEntity('campaign', p.id); },
    validate: function (world, p, ctx) {
      var c = camp(world, p.id);
      if (!c) return 'That campaign no longer exists.';
      if (c.status !== 'draft') return 'Only draft campaigns can be deleted.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var cs = world.campaigns;
      var byId = assign({}, cs.byId); delete byId[p.id];
      world.campaigns = assign({}, cs, { byId: byId, order: cs.order.filter(function (x) { return x !== p.id; }) });
      var vs = variantsOf(world, p.id);
      if (vs.length) {
        var vb = assign({}, world.variants.byId);
        vs.forEach(function (v) { delete vb[v.id]; });
        world.variants = assign({}, world.variants, { byId: vb });
      }
    },
    inverse: function (world, p) {
      var c = camp(world, p.id);
      if (!c) return [];
      return [{ type: 'campaign/create', payload: { campaign: U().clone(c), variants: variantsOf(world, p.id).map(U().clone), restoreId: p.id } }];
    },
    describe: function (world, p) { return 'You deleted the draft “' + cname(world, p.id) + '”'; }
  });

  var UPDATE_KEYS = ['name', 'goal', 'startTick', 'endTick', 'tone', 'offer', 'productFocus', 'brief', 'eventDay'];
  C.define('campaign/update', {
    by: ['user', 'agent:planner'],
    label: 'Edit campaign',
    entity: function (p) { return feedEntity('campaign', p.id); },
    validate: function (world, p, ctx) {
      var c = camp(world, p.id);
      if (!c) return 'That campaign no longer exists.';
      if (ctx.agent && !ctx.mission) return 'Agents can’t edit campaigns directly.';
      if (!isObj(p.patch) || !Object.keys(p.patch).length) return 'Nothing to change.';
      var ks = Object.keys(p.patch);
      for (var i = 0; i < ks.length; i++) if (UPDATE_KEYS.indexOf(ks[i]) < 0) return 'Field ' + ks[i] + ' can’t be edited here.';
      var pt = p.patch;
      var early = c.status === 'draft' || c.status === 'scheduled';
      if (c.status === 'completed' && ks.some(function (k) { return k !== 'name' && k !== 'brief'; })) return 'Completed campaigns only allow name and brief edits.';
      if (pt.name !== undefined && (typeof pt.name !== 'string' || !pt.name.trim() || pt.name.length > 80)) return 'Names need 1–80 characters.';
      if (pt.goal !== undefined && (!isObj(pt.goal) || GOALS.indexOf(pt.goal.type) < 0 || !(isNum(pt.goal.target) && pt.goal.target > 0))) return 'Pick a goal with a target above zero.';
      if (pt.goal !== undefined && !early && pt.goal.type !== c.goal.type) return 'The goal type is fixed once a campaign is live.';
      if (pt.startTick !== undefined && (!isInt(pt.startTick) || !early)) return 'The start date can only change before launch.';
      if (pt.endTick !== undefined && !isInt(pt.endTick)) return 'Pick a valid end date.';
      var st = pt.startTick !== undefined ? pt.startTick : c.startTick;
      var en = pt.endTick !== undefined ? pt.endTick : c.endTick;
      if (en <= st) return 'The end date must come after the start date.';
      if (pt.endTick !== undefined && !early && en <= ctx.tick) return 'The end date must be in the future.';
      if (pt.tone !== undefined && TONES.indexOf(pt.tone) < 0) return 'Unknown tone.';
      if (pt.offer !== undefined && OFFERS.indexOf(pt.offer) < 0) return 'Unknown offer.';
      if (pt.eventDay !== undefined && pt.eventDay !== null && !isInt(pt.eventDay)) return 'Invalid event day.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var c = camp(world, p.id);
      var patch = U().clone(p.patch);
      if (patch.name) patch.name = patch.name.trim();
      putCampaign(world, stamp(c, ctx, patch));
    },
    inverse: function (world, p) {
      var c = camp(world, p.id);
      if (!c || !isObj(p.patch)) return [];
      var prior = {};
      Object.keys(p.patch).sort().forEach(function (k) { prior[k] = U().clone(c[k] === undefined ? null : c[k]); });
      return [{ type: 'campaign/update', payload: { id: p.id, patch: prior } }];
    },
    describe: function (world, p) { return 'You edited “' + cname(world, p.id) + '”'; }
  });

  var TRANSITIONS = {
    'draft>scheduled': ['user'], 'scheduled>draft': ['user'], 'scheduled>live': ['sim'],
    'live>paused': ['user'], 'paused>live': ['user'], 'live>completed': ['user', 'sim'], 'paused>completed': ['user', 'sim']
  };

  function setVariantStatuses(world, cid, from, to, ctx) {
    variantsOf(world, cid).forEach(function (v) {
      if (v.status === from) putVariant(world, stamp(v, ctx, { status: to, ctlStatus: v.ctlStatus === from ? to : v.ctlStatus }));
    });
  }

  C.define('campaign/setStatus', {
    by: ['user', 'sim'],
    label: 'Change campaign status',
    entity: function (p) { return feedEntity('campaign', p.id); },
    validate: function (world, p, ctx) {
      var c = camp(world, p.id);
      if (!c) return 'That campaign no longer exists.';
      if (STATUSES.indexOf(p.status) < 0) return 'Unknown status.';
      var allowed = TRANSITIONS[c.status + '>' + p.status];
      if (!allowed || allowed.indexOf(ctx.origin) < 0) return 'A ' + c.status + ' campaign can’t move to ' + p.status + '.';
      if (c.status === 'scheduled' && p.status === 'live' && c.startTick > ctx.tick) return 'This campaign hasn’t reached its start time.';
      if (ctx.user && c.status === 'draft' && p.status === 'scheduled') {
        var e0 = roleErr(ctx, 'schedule', 'schedule campaigns'); if (e0) return e0;
        var miss = C.readyMissing(c);
        if (miss.length) return 'Finish the launch checklist first: ' + miss.map(function (k) { return READY_LABEL[k]; }).join('; ') + '.';
      }
      if (c.status === 'draft' && p.status === 'scheduled' && MC.guardrails && typeof MC.guardrails.preflight === 'function') {
        var fails = (MC.guardrails.preflight(world, c) || []).filter(function (x) { return x.status === 'fail'; });
        if (fails.length) return 'Fix before scheduling: ' + fails.map(function (x) { return x.label; }).join(', ') + '.';
      }
      return null;
    },
    reduce: function (world, p, ctx) {
      var c = camp(world, p.id);
      var from = c.status;
      putCampaign(world, stamp(c, ctx, { status: p.status }));
      if (from === 'draft' && p.status === 'scheduled') setVariantStatuses(world, p.id, 'draft', 'live', ctx);
      if (from === 'scheduled' && p.status === 'draft') setVariantStatuses(world, p.id, 'live', 'draft', ctx);
      if (from === 'scheduled' && p.status === 'live' && MC.sim && typeof MC.sim.enroll === 'function') {
        MC.sim.enroll(world, p.id, ctx.tick);
      }
    },
    inverse: function (world, p) {
      var c = camp(world, p.id);
      return c ? [{ type: 'campaign/setStatus', payload: { id: p.id, status: c.status } }] : [];
    },
    describe: function (world, p) {
      var c = camp(world, p.id), n = '“' + (c ? c.name : p.id) + '”';
      if (p.status === 'scheduled') return 'You scheduled ' + n;
      if (p.status === 'draft') return 'You moved ' + n + ' back to draft';
      if (p.status === 'paused') return 'You paused ' + n;
      if (p.status === 'live') return 'You resumed ' + n;
      if (p.status === 'completed') return 'You ended ' + n;
      return 'You changed the status of ' + n;
    }
  });

  C.define('campaign/setSegment', {
    by: ['user'],
    label: 'Change audience',
    entity: function (p) { return feedEntity('campaign', p.id); },
    validate: function (world, p, ctx) {
      var e = campErr(world, p.id, ctx); if (e) return e;
      if (!segment(world, p.segmentId)) return 'Pick a segment that exists.';
      return null;
    },
    reduce: function (world, p, ctx) { putCampaign(world, stamp(camp(world, p.id), ctx, { segmentId: p.segmentId })); },
    inverse: function (world, p) {
      var c = camp(world, p.id);
      return c && c.segmentId ? [{ type: 'campaign/setSegment', payload: { id: p.id, segmentId: c.segmentId } }] : [];
    },
    describe: function (world, p) { return 'You changed the audience of “' + cname(world, p.id) + '” to ' + sname(world, p.segmentId); }
  });

  /* ---- Journey editor (lane J): one undoable action saves the steps and the journey's exit-on-order setting.
     Agents may propose it (a journey diff you approve); people already inside keep their step by id. ---- */
  C.define('campaign/setJourney', {
    by: ['user', 'agent:*'],
    label: 'Save journey',
    entity: function (p) { return feedEntity('campaign', p.id); },
    validate: function (world, p, ctx) {
      var e = campErr(world, p.id, ctx); if (e) return e;
      if (p.exitOnOrder !== undefined && typeof p.exitOnOrder !== 'boolean') return 'Exit on order is on or off.';
      if (p.moveRemoved !== undefined && typeof p.moveRemoved !== 'boolean') return 'Moving people is on or off.';
      var je = MC.journey.rulesErr(p); if (je) return je;   /* P7B-W3: goal and exit events */
      return stepsErr(p.steps);
    },
    reduce: function (world, p, ctx) {
      var c = camp(world, p.id);
      var steps = U().clone(p.steps);
      // Keep enrolled people on the same step id; anyone on a deleted step exits.
      var en = world.enroll && world.enroll[p.id];
      if (en && en.step) {
        var old = c.journey.steps, idx = {};
        steps.forEach(function (s, i) { idx[s.id] = i; });
        for (var i = 0; i < en.step.length; i++) {
          var s = en.step[i];
          if (s < 0) continue;
          var ni = old[s] ? idx[old[s].id] : undefined;
          if (ni === undefined && p.moveRemoved === true && old[s]) {   // Phase 7 N5: move people on a removed step to where it led, instead of exiting them
            var onward = MC.journey.refs(old[s]).filter(function (t) { return idx[t] !== undefined; })[0];
            if (onward !== undefined) { ni = idx[onward]; if (en.due) en.due[i] = ctx.tick; if (en.since) en.since[i] = ctx.tick; }
          }
          if (ni === undefined) {
            en.step[i] = -2; en.exited = (en.exited || 0) + 1;
            if (MC.ledger) MC.ledger.exited(world, i, MC.ledger.campIdx(world, p.id), ctx.tick, 'other');   // Phase 6 M1: per-person history
            if (en.stat) { en.stat._removed = (en.stat._removed || 0) + 1; }   // counted in "why people left"
          } else en.step[i] = ni;
        }
        U().bump(world, 'enroll');
      }
      var j = U().clone(c.journey || {});
      j.steps = steps;
      if (p.exitOnOrder !== undefined) { if (p.exitOnOrder) j.exitOnOrder = true; else delete j.exitOnOrder; }
      /* P7B-W3: goal and exit events, and a version for every save */
      if (p.goal !== undefined) { if (p.goal && p.goal.event !== 'order') j.goal = { event: p.goal.event }; else delete j.goal; }
      if (p.exitOn !== undefined) { if (p.exitOn.length) j.exitOn = p.exitOn.slice().sort(); else delete j.exitOn; }
      MC.journey.recordVersion(world, p.id, j, ctx);
      putCampaign(world, stamp(c, ctx, { journey: j }));
    },
    inverse: function (world, p) {
      var c = camp(world, p.id);
      return c ? [{ type: 'campaign/setJourney', payload: { id: p.id, steps: U().clone(c.journey.steps), exitOnOrder: !!c.journey.exitOnOrder, goal: c.journey.goal || null, exitOn: (c.journey.exitOn || []).slice() } }] : [];   /* P7B-W3 */
    },
    describe: function (world, p) { return 'You saved the journey for “' + cname(world, p.id) + '”'; }
  });

  C.define('campaign/setAlloc', {
    by: ['user', 'agent:*'],
    label: 'Change traffic split',
    entity: function (p) { return feedEntity('campaign', p.id); },
    validate: function (world, p, ctx) {
      var e = campErr(world, p.id, ctx); if (e) return e;
      var c = camp(world, p.id);
      if (c.channels.indexOf(p.channel) < 0) return 'This campaign doesn’t use ' + chLabel(p.channel) + '.';
      if (!isObj(p.alloc)) return 'Missing allocation.';
      var ks = sortedKeys(p.alloc), sum = 0;
      for (var i = 0; i < ks.length; i++) {
        var v = variant(world, ks[i]), sh = p.alloc[ks[i]];
        if (!v || v.campaignId !== p.id || v.channel !== p.channel) return 'Allocation names a variant outside this channel.';
        if (!(isNum(sh) && sh >= 0)) return 'Shares must be zero or more.';
        if (sh > 0 && c.status !== 'draft' && v.status !== 'live') return 'Only live variants can receive traffic (' + v.name + ').';
        sum += sh;
      }
      if (!(sum > 0)) return 'At least one variant needs a share.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var c = camp(world, p.id);
      var sum = 0, a = {};
      sortedKeys(p.alloc).forEach(function (k) { sum += p.alloc[k]; });
      sortedKeys(p.alloc).forEach(function (k) { a[k] = p.alloc[k] / sum; });
      var alloc = assign({}, c.alloc); alloc[p.channel] = a;
      var patch = { alloc: alloc };
      if (ctx.user) { var ca = assign({}, c.ctl.alloc); ca[p.channel] = assign({}, a); patch.ctl = assign({}, c.ctl, { alloc: ca }); }
      putCampaign(world, stamp(c, ctx, patch));
    },
    inverse: function (world, p) {
      var c = camp(world, p.id);
      var prior = c && c.alloc[p.channel];
      return prior && allocSum(prior) > 0 ? [{ type: 'campaign/setAlloc', payload: { id: p.id, channel: p.channel, alloc: assign({}, prior) } }] : [];
    },
    describe: function (world, p) { return 'You changed the ' + chLabel(p.channel) + ' split on “' + cname(world, p.id) + '”'; }
  });

  C.define('campaign/setSendHour', {
    by: ['user', 'agent:*'],
    label: 'Change send time',
    entity: function (p) { return feedEntity('campaign', p.id); },
    validate: function (world, p, ctx) {
      var e = campErr(world, p.id, ctx); if (e) return e;
      var c = camp(world, p.id);
      if (CH().OWNED.indexOf(p.channel) < 0 || c.channels.indexOf(p.channel) < 0) return 'Send times apply to the campaign’s email, SMS and push channels.';
      if (!(p.hour === 'adaptive' || (isInt(p.hour) && p.hour >= 0 && p.hour <= 23))) return 'Pick an hour from 0 to 23, or each person’s best hour.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var c = camp(world, p.id);
      var sh = assign({}, c.sendHour); sh[p.channel] = p.hour;
      var patch = { sendHour: sh };
      if (ctx.user) { var cs = assign({}, c.ctl.sendHour); cs[p.channel] = p.hour; patch.ctl = assign({}, c.ctl, { sendHour: cs }); }
      putCampaign(world, stamp(c, ctx, patch));
    },
    inverse: function (world, p) {
      var c = camp(world, p.id);
      if (!c || c.sendHour[p.channel] === undefined) return [];
      return [{ type: 'campaign/setSendHour', payload: { id: p.id, channel: p.channel, hour: c.sendHour[p.channel] } }];
    },
    describe: function (world, p) {
      var when = p.hour === 'adaptive' ? 'each person’s best hour' : MC.fmt.hour(p.hour);
      return 'You set ' + chLabel(p.channel) + ' send time on “' + cname(world, p.id) + '” to ' + when;
    }
  });

  C.define('campaign/setBudget', {
    by: ['user', 'agent:*'],
    label: 'Change budget',
    entity: function (p) { return feedEntity('campaign', p.id); },
    validate: function (world, p, ctx) {
      var e = campErr(world, p.id, ctx); if (e) return e;
      var c = camp(world, p.id);
      if (!isObj(p.byChannel) || !Object.keys(p.byChannel).length) return 'Missing budget.';
      var ks = sortedKeys(p.byChannel), next = assign({}, c.budget.byChannel);
      for (var i = 0; i < ks.length; i++) {
        if (c.channels.indexOf(ks[i]) < 0) return 'This campaign doesn’t use ' + chLabel(ks[i]) + '.';
        if (!(isNum(p.byChannel[ks[i]]) && p.byChannel[ks[i]] >= 0)) return 'Budgets must be zero or more.';
        next[ks[i]] = p.byChannel[ks[i]];
      }
      var tot = 0; sortedKeys(next).forEach(function (k) { tot += next[k]; });
      if (ctx.agent && !ctx.mission && Math.abs(tot - c.budget.total) > 1) return 'Agents must keep the campaign total unchanged.';
      if (ctx.agent && MC.missions && MC.missions.spendError) { var se = MC.missions.spendError(world, p.id, tot, c.budget.total); if (se) return se; }   // goal spend ceiling (Phase 1 intake)
      return null;
    },
    reduce: function (world, p, ctx) {
      var c = camp(world, p.id);
      var by = assign({}, c.budget.byChannel), tot = 0;
      sortedKeys(p.byChannel).forEach(function (k) { by[k] = p.byChannel[k]; });
      sortedKeys(by).forEach(function (k) { tot += by[k]; });
      putCampaign(world, stamp(c, ctx, { budget: { total: tot, byChannel: by } }));
    },
    inverse: function (world, p) {
      var c = camp(world, p.id);
      return c ? [{ type: 'campaign/setBudget', payload: { id: p.id, byChannel: assign({}, c.budget.byChannel) } }] : [];
    },
    describe: function (world, p) {
      var c = camp(world, p.id), by = assign({}, c ? c.budget.byChannel : {}), tot = 0;
      sortedKeys(p.byChannel || {}).forEach(function (k) { by[k] = p.byChannel[k]; });
      sortedKeys(by).forEach(function (k) { tot += by[k]; });
      return 'You set the budget for “' + cname(world, p.id) + '” to ' + MC.fmt.money(tot);
    }
  });

  C.define('campaign/setEnd', {
    by: ['user', 'agent:*'],
    label: 'Change end date',
    entity: function (p) { return feedEntity('campaign', p.id); },
    validate: function (world, p, ctx) {
      /* An ended campaign can be extended: a future end date reopens it (the goal's "Extend to <day>" after the old end passed). */
      var e = campErr(world, p.id, ctx, { allowCompleted: true }); if (e) return e;
      var c = camp(world, p.id);
      if (!isInt(p.endTick)) return 'Pick a valid end date.';
      if (p.endTick <= c.startTick) return 'The end date must come after the start date.';
      if (p.status != null && p.status !== 'completed') return 'Pick a valid end date.';
      if (p.status === 'completed') return c.status === 'live' && p.endTick <= ctx.tick ? null : 'Pick a valid end date.';   // undo of a reopen
      if (c.status !== 'draft' && c.status !== 'scheduled' && p.endTick <= ctx.tick) return 'The end date must be in the future.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var c = camp(world, p.id), patch = { endTick: p.endTick };
      if (p.status === 'completed') patch.status = 'completed';
      else if (c.status === 'completed') patch.status = 'live';
      putCampaign(world, stamp(c, ctx, patch));
    },
    inverse: function (world, p) {
      var c = camp(world, p.id);
      if (!c) return [];
      var pl = { id: p.id, endTick: c.endTick };
      if (c.status === 'completed') pl.status = 'completed';
      return [{ type: 'campaign/setEnd', payload: pl }];
    },
    describe: function (world, p) { return 'You moved the end of “' + cname(world, p.id) + '” to ' + MC.fmt.stamp(p.endTick); }
  });

  function listToggle(field, verbOn, verbOff) {
    return {
      by: ['user', 'agent:*'],
      label: field === 'suppress' ? 'Exclude segment' : 'Add entry segment',
      entity: function (p) { return feedEntity('campaign', p.id); },
      validate: function (world, p, ctx) {
        var e = campErr(world, p.id, ctx); if (e) return e;
        if (typeof p.on !== 'boolean') return 'Say whether to add or remove the segment.';
        if (p.on && !segment(world, p.segmentId)) return 'Pick a segment that exists.';
        if (p.on && camp(world, p.id).segmentId === p.segmentId) return 'That segment is already the campaign’s audience.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var c = camp(world, p.id), list = (c[field] || []).slice(), i = list.indexOf(p.segmentId);
        if (p.on && i < 0) list.push(p.segmentId);
        if (!p.on && i >= 0) list.splice(i, 1);
        var patch = {}; patch[field] = list;
        putCampaign(world, stamp(c, ctx, patch));
      },
      inverse: function (world, p) {
        var c = camp(world, p.id);
        if (!c) return [];
        var had = (c[field] || []).indexOf(p.segmentId) >= 0;
        if (had === !!p.on) return [];
        return [{ type: 'campaign/' + field, payload: { id: p.id, segmentId: p.segmentId, on: had } }];
      },
      describe: function (world, p) {
        return 'You ' + (p.on ? verbOn : verbOff).replace('{s}', sname(world, p.segmentId)).replace('{c}', '“' + cname(world, p.id) + '”');
      }
    };
  }
  C.define('campaign/suppress', listToggle('suppress', 'excluded {s} from {c}', 'stopped excluding {s} from {c}'));
  C.define('campaign/include', listToggle('include', 'added {s} to the audience of {c}', 'removed {s} from the audience of {c}'));

  C.define('campaign/setChannelPaused', {
    by: ['user', 'agent:*'],
    label: 'Pause channel',
    entity: function (p) { return feedEntity('campaign', p.id); },
    validate: function (world, p, ctx) {
      var e = campErr(world, p.id, ctx); if (e) return e;
      if (camp(world, p.id).channels.indexOf(p.channel) < 0) return 'This campaign doesn’t use ' + chLabel(p.channel) + '.';
      if (typeof p.paused !== 'boolean') return 'Say whether to pause or resume the channel.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var c = camp(world, p.id);
      var cp = assign({}, c.channelPaused);
      if (p.paused) cp[p.channel] = true; else delete cp[p.channel];
      var patch = { channelPaused: cp };
      if (ctx.user) {
        var kp = assign({}, c.ctl.channelPaused);
        if (p.paused) kp[p.channel] = true; else delete kp[p.channel];
        patch.ctl = assign({}, c.ctl, { channelPaused: kp });
      }
      putCampaign(world, stamp(c, ctx, patch));
    },
    inverse: function (world, p) {
      var c = camp(world, p.id);
      return c ? [{ type: 'campaign/setChannelPaused', payload: { id: p.id, channel: p.channel, paused: !!c.channelPaused[p.channel] } }] : [];
    },
    describe: function (world, p) { return 'You ' + (p.paused ? 'paused ' : 'resumed ') + chLabel(p.channel) + ' on “' + cname(world, p.id) + '”'; }
  });

  // Takes a channel out of a campaign for good: the channel list, budget, send hour, traffic split, journey sends and the
  // channel's message versions all go, so nothing about it lingers in the journey, the budget or the published messages.
  // The budget it held moves to the remaining channels (keepTotal, default true). Used by missions when a limit says "no <channel>".
  C.define('campaign/dropChannel', {
    by: ['user', 'agent:planner'],
    label: 'Remove channel',
    entity: function (p) { return feedEntity('campaign', p.id); },
    validate: function (world, p, ctx) {
      var e = campErr(world, p.id, ctx); if (e) return e;
      var c = camp(world, p.id);
      if (ctx.agent && !ctx.mission) return 'Agents can’t remove channels directly.';
      if (c.channels.indexOf(p.channel) < 0) return 'This campaign doesn’t use ' + chLabel(p.channel) + '.';
      if (c.channels.length < 2) return 'A campaign needs at least one channel.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var c = camp(world, p.id), ch = p.channel;
      var channels = c.channels.filter(function (x) { return x !== ch; });
      var freed = c.budget.byChannel[ch] || 0, by = {}, rest = 0;
      channels.forEach(function (x) { rest += c.budget.byChannel[x] || 0; });
      var keep = p.keepTotal !== false, used = 0, big = channels[0];
      channels.forEach(function (x) {
        var b = c.budget.byChannel[x] || 0;
        if (keep && freed > 0) b += rest > 0 ? freed * (b / rest) : freed / channels.length;
        b = Math.round(b / 10) * 10;
        by[x] = b; used += b;
        if (b > by[big]) big = x;
      });
      if (keep && freed > 0) by[big] += Math.round((c.budget.total - used) / 10) * 10;
      var tot = 0; channels.forEach(function (x) { tot += by[x]; });
      function omit(o) { var r = {}; sortedKeys(o || {}).forEach(function (k) { if (k !== ch) r[k] = o[k]; }); return r; }
      // journey: relink around the removed sends so every path still reaches an exit
      var steps = U().clone(c.journey.steps), gone = {};
      steps.forEach(function (s) { if (s.type === 'send' && s.channel === ch) gone[s.id] = s; });
      var exitId = (steps.filter(function (s) { return s.type === 'exit'; })[0] || {}).id;
      function through(id, guard) { var g = gone[id]; return g && guard < 12 ? through(g.next || exitId, guard + 1) : id; }
      var kept = steps.filter(function (s) { return !gone[s.id]; });
      if (MC.journey) kept = kept.map(function (s) { return MC.journey.mapRefs(s, function (t) { return through(t, 0); }); });   // every kind of link, incl. splits and branches
      else kept.forEach(function (s) {
        ['next', 'yes', 'no'].forEach(function (k) { if (s[k] !== undefined) s[k] = through(s[k], 0); });
      });
      if (stepsErr(kept)) kept = defaultSteps(c.goal.type, channels);
      var en = world.enroll && world.enroll[p.id];
      if (en && en.step) {
        var old = c.journey.steps, idx = {};
        kept.forEach(function (s, i) { idx[s.id] = i; });
        for (var i = 0; i < en.step.length; i++) {
          var sx = en.step[i];
          if (sx < 0) continue;
          var ni = old[sx] ? idx[old[sx].id] : undefined;
          if (ni === undefined) { en.step[i] = -2; en.exited = (en.exited || 0) + 1; if (MC.ledger) MC.ledger.exited(world, i, MC.ledger.campIdx(world, p.id), ctx.tick, 'other'); } else en.step[i] = ni;   // Phase 6 M1: ledger
        }
        U().bump(world, 'enroll');
      }
      var vb = assign({}, world.variants.byId);
      variantsOf(world, c.id, ch).forEach(function (v) { delete vb[v.id]; });
      world.variants = assign({}, world.variants, { byId: vb });
      var patch = { channels: channels, budget: { total: tot, byChannel: by }, alloc: omit(c.alloc), sendHour: omit(c.sendHour), channelPaused: omit(c.channelPaused),
        journey: assign({}, c.journey, { steps: kept }) };
      if (c.ctl) patch.ctl = assign({}, c.ctl, { alloc: omit(c.ctl.alloc), sendHour: omit(c.ctl.sendHour), channelPaused: omit(c.ctl.channelPaused) });
      putCampaign(world, stamp(c, ctx, patch));
    },
    inverse: function () { return []; },
    describe: function (world, p) { return 'You removed ' + chLabel(p.channel) + ' from “' + cname(world, p.id) + '”'; }
  });

  C.define('campaign/applyPlan', {
    by: ['user'],
    label: 'Save plan to draft',
    entity: function (p) { return feedEntity('campaign', p.id); },
    validate: function (world, p, ctx) {
      var c = camp(world, p.id);
      if (!c) return 'That campaign no longer exists.';
      if (c.status !== 'draft') return 'Plans can only be saved to draft campaigns.';
      var e = specErr(world, p.campaign); if (e) return e;
      if (p.segment) { e = segSpecErr(world, p.segment); if (e) return e; }
      else if (p.campaign.segmentId && !segment(world, p.campaign.segmentId)) return 'Pick an audience segment that exists.';
      return variantsErr(world, p.variants, p.campaign.channels);
    },
    reduce: function (world, p, ctx) {
      var base = camp(world, p.id);
      var map = {};
      if (p.segment) {
        var sid = createSegmentEntity(world, p.segment, ctx, null);
        map['$1'] = sid; if (p.segment.tmpId) map[p.segment.tmpId] = sid;
        ctx.created.push(sid);
      }
      var used = {};
      variantsOf(world, p.id).forEach(function (v) {
        used[v.channel + ':' + v.name] = true;
        if (v.status !== 'retired') putVariant(world, stamp(v, ctx, { status: 'retired', ctlStatus: 'retired' }));
      });
      var list = p.variants || [];
      var vids = list.map(function (v, k) {
        var id = 'v-' + nextSeq(world);
        map[v.tmpId || ('$v' + k)] = id; if (v.tmpId) map['$v' + k] = id;
        ctx.created.push(id);
        return id;
      });
      var src = assign({}, p.campaign, { status: 'draft' });
      var c = buildCampaign(world, src, p.id, map, ctx, false, base);
      c.status = 'draft';
      var vs = list.map(function (v, k) { return buildVariant(world, v, c, vids[k], ctx, false, used); });
      writeNewCampaign(world, c, vs);
    },
    // Users never undo a plan save through the catalog; drafts keep their retired variants for history.
    inverse: function () { return []; },
    describe: function (world, p) { return 'You saved a new plan to “' + cname(world, p.id) + '”'; }
  });

  /* ================= variant actions ================= */
  function vdesc(world, v) {
    return v ? chLabel(v.channel) + ' variant ' + v.name + ' on “' + cname(world, v.campaignId) + '”' : 'a variant';
  }

  // Remove `vid` from an allocation and renormalize the remaining shares pro rata.
  function dropShare(alloc, vid, liveIds) {
    var a = assign({}, alloc || {});
    if (a[vid] === undefined) return a;
    a[vid] = 0;
    var rest = 0;
    sortedKeys(a).forEach(function (k) { if (k !== vid) rest += a[k] > 0 ? a[k] : 0; });
    if (rest > 0) sortedKeys(a).forEach(function (k) { if (k !== vid) a[k] = (a[k] > 0 ? a[k] : 0) / rest; });
    else if (liveIds.length) liveIds.forEach(function (k) { a[k] = 1 / liveIds.length; });
    delete a[vid];
    return a;
  }
  // Give `vid` `share`, scaling the others by (1 - share).
  function addShare(alloc, vid, share) {
    var a = {}, cur = alloc || {}, sum = allocSum(cur);
    if (!(sum > 0)) { a[vid] = 1; return a; }
    sortedKeys(cur).forEach(function (k) { a[k] = (cur[k] > 0 ? cur[k] / sum : 0) * (1 - share); });
    a[vid] = share;
    return a;
  }

  C.define('variant/create', {
    by: ['user', 'agent:*'],
    label: 'Add variant',
    entity: function (p, created) { return feedEntity('variant', created && created[0]); },
    validate: function (world, p, ctx) {
      if (!isObj(p.variant)) return 'Missing variant.';
      var e = campErr(world, p.variant.campaignId, ctx); if (e) return e;
      var c = camp(world, p.variant.campaignId);
      if (c.channels.indexOf(p.variant.channel) < 0) return 'This campaign doesn’t use ' + chLabel(p.variant.channel) + '.';
      if (p.variant.fields !== undefined && !isObj(p.variant.fields)) return 'Variant fields must be an object.';
      if (p.share !== undefined && p.share !== null && !(isNum(p.share) && p.share >= 0 && p.share < 1)) return 'Share must be between 0 and 1.';
      if (p.variant.status !== undefined && V_STATUSES.indexOf(p.variant.status) < 0) return 'Unknown variant status.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var c = camp(world, p.variant.campaignId);
      var vid = 'v-' + nextSeq(world);
      ctx.created.push(vid);
      var used = {};
      variantsOf(world, c.id, p.variant.channel).forEach(function (v) { used[v.channel + ':' + v.name] = true; });
      var src = assign({}, p.variant);
      if (ctx.agent) src.status = 'live';
      var v = buildVariant(world, src, c, vid, ctx, false, used);
      if (!ctx.user) v.ctlStatus = 'draft';           // control cohort never sees agent-added variants
      putVariant(world, v);
      setLatent(world, v);
      var ch = v.channel, share = isNum(p.share) ? p.share : 0;
      var takesTraffic = v.status === 'live' || c.status === 'draft';
      // Unreviewed copy takes no traffic until someone approves it (planning shares on drafts are fine).
      if (v.review !== 'approved' && c.status !== 'draft') {
        takesTraffic = false;
        if (share > 0) putVariant(world, assign({}, variant(world, vid), { pendingShare: share }));
      }
      var patch = {};
      if (takesTraffic && (share > 0 || !(allocSum(c.alloc[ch]) > 0))) {
        var alloc = assign({}, c.alloc); alloc[ch] = addShare(c.alloc[ch], vid, share);
        patch.alloc = alloc;
      }
      if (ctx.user && takesTraffic && (v.ctlStatus === 'live' || c.status === 'draft') && (share > 0 || !(allocSum(c.ctl.alloc[ch]) > 0))) {
        var ca = assign({}, c.ctl.alloc); ca[ch] = addShare(c.ctl.alloc[ch], vid, share);
        patch.ctl = assign({}, c.ctl, { alloc: ca });
      }
      if (Object.keys(patch).length) putCampaign(world, stamp(c, ctx, patch));
    },
    inverse: function (world, p) {
      var c = p.variant && camp(world, p.variant.campaignId);
      if (!c) return [];
      var inv = [{ type: 'variant/setStatus', payload: { id: '$created:0', status: 'retired' } }];
      var prior = c.alloc[p.variant.channel];
      if (prior && allocSum(prior) > 0) inv.push({ type: 'campaign/setAlloc', payload: { id: c.id, channel: p.variant.channel, alloc: assign({}, prior) } });
      return inv;
    },
    describe: function (world, p) {
      var v = p.variant || {};
      return 'You added a ' + chLabel(v.channel) + ' variant to “' + cname(world, v.campaignId) + '”';
    }
  });

  C.define('variant/update', {
    by: ['user'],
    label: 'Edit variant',
    entity: function (p) { return feedEntity('variant', p.id); },
    validate: function (world, p, ctx) {
      var v = variant(world, p.id);
      if (!v) return 'That variant no longer exists.';
      if (v.status === 'retired') return 'Retired variants can’t be edited.';
      var e = campErr(world, v.campaignId, ctx); if (e) return e;
      if (!isObj(p.fields) || !Object.keys(p.fields).length) return 'Nothing to change.';
      var ks = Object.keys(p.fields);
      for (var i = 0; i < ks.length; i++) {
        if (FIELD_KEYS.indexOf(ks[i]) < 0) return 'Unknown field ' + ks[i] + '.';
        var x = p.fields[ks[i]];
        if (x !== null && typeof x !== 'string') return 'Field ' + ks[i] + ' must be text.';
        if (typeof x === 'string' && x.length > 4000) return 'Field ' + ks[i] + ' is too long.';
      }
      return null;
    },
    reduce: function (world, p, ctx) {
      var v = variant(world, p.id);
      var fields = assign({}, v.fields);
      sortedKeys(p.fields).forEach(function (k) {
        if (p.fields[k] === null || p.fields[k] === '') delete fields[k]; else fields[k] = p.fields[k];
      });
      var nv = stamp(v, ctx, { fields: fields });
      nv.history = (v.history || []).concat([{ kind: 'edit', by: ctx.user ? (ctx.by || 'user') : ctx.origin, tick: ctx.tick, note: cleanNote(p.note), fields: U().clone(fields) }]).slice(-30);
      nv.predicted = scoreVariant(nv);
      putVariant(world, nv);
      setLatent(world, nv);
    },
    inverse: function (world, p) {
      var v = variant(world, p.id);
      if (!v || !isObj(p.fields)) return [];
      var prior = {};
      sortedKeys(p.fields).forEach(function (k) { prior[k] = v.fields[k] === undefined ? null : v.fields[k]; });
      return [{ type: 'variant/update', payload: { id: p.id, fields: prior } }];
    },
    describe: function (world, p) { return 'You edited ' + vdesc(world, variant(world, p.id)); }
  });

  C.define('variant/setStatus', {
    by: ['user', 'agent:*'],
    label: 'Change variant status',
    entity: function (p) { return feedEntity('variant', p.id); },
    validate: function (world, p, ctx) {
      var v = variant(world, p.id);
      if (!v) return 'That variant no longer exists.';
      if (V_STATUSES.indexOf(p.status) < 0) return 'Unknown variant status.';
      if (v.status === p.status && (!ctx.user || v.ctlStatus === p.status)) return 'The variant is already ' + p.status + '.';
      return campErr(world, v.campaignId, ctx);
    },
    reduce: function (world, p, ctx) {
      var v = variant(world, p.id), c = camp(world, v.campaignId), ch = v.channel;
      var patch = { status: p.status };
      if (ctx.user) patch.ctlStatus = p.status;
      putVariant(world, stamp(v, ctx, patch));
      var others = variantsOf(world, c.id, ch).filter(function (x) { return x.id !== v.id; });
      var cpatch = {};
      if (v.status === 'live' && p.status !== 'live') {
        var alloc = assign({}, c.alloc);
        alloc[ch] = dropShare(c.alloc[ch], v.id, others.filter(function (x) { return x.status === 'live'; }).map(function (x) { return x.id; }));
        cpatch.alloc = alloc;
      } else if (p.status === 'live' && v.status !== 'live' && !(allocSum(c.alloc[ch]) > 0)) {
        var a2 = assign({}, c.alloc); a2[ch] = {}; a2[ch][v.id] = 1; cpatch.alloc = a2;
      }
      if (ctx.user) {
        if (v.ctlStatus === 'live' && p.status !== 'live') {
          var ca = assign({}, c.ctl.alloc);
          ca[ch] = dropShare(c.ctl.alloc[ch], v.id, others.filter(function (x) { return x.ctlStatus === 'live'; }).map(function (x) { return x.id; }));
          cpatch.ctl = assign({}, c.ctl, { alloc: ca });
        } else if (p.status === 'live' && v.ctlStatus !== 'live' && !(allocSum(c.ctl.alloc[ch]) > 0)) {
          var cb = assign({}, c.ctl.alloc); cb[ch] = {}; cb[ch][v.id] = 1;
          cpatch.ctl = assign({}, c.ctl, { alloc: cb });
        }
      }
      if (Object.keys(cpatch).length) putCampaign(world, stamp(c, ctx, cpatch));
    },
    inverse: function (world, p) {
      var v = variant(world, p.id);
      if (!v) return [];
      var c = camp(world, v.campaignId);
      var inv = [{ type: 'variant/setStatus', payload: { id: p.id, status: v.status } }];
      var prior = c && c.alloc[v.channel];
      if (prior && allocSum(prior) > 0) inv.push({ type: 'campaign/setAlloc', payload: { id: c.id, channel: v.channel, alloc: assign({}, prior) } });
      return inv;
    },
    describe: function (world, p) {
      var v = variant(world, p.id);
      var verb = { live: 'set live', paused: 'paused', retired: 'retired', draft: 'moved to draft' }[p.status] || 'changed';
      return 'You ' + verb + ' ' + vdesc(world, v);
    }
  });

  C.define('variant/setReview', {
    by: ['user'],
    label: 'Change review state',
    entity: function (p) { return feedEntity('variant', p.id); },
    validate: function (world, p, ctx) {
      var v = variant(world, p.id);
      if (!v) return 'That variant no longer exists.';
      if (REVIEWS.indexOf(p.review) < 0) return 'Unknown review state.';
      if (v.status === 'retired') return 'Retired variants can’t be reviewed.';
      if (C.reviewOf(v) === p.review) return 'This copy is already ' + p.review.replace('_', ' ') + '.';
      var e = campErr(world, v.campaignId, ctx); if (e) return e;
      if (p.review === 'approved' || p.review === 'changes') { e = roleErr(ctx, 'copy', 'approve or return copy'); if (e) return e; }
      else { e = roleErr(ctx, 'submit', 'change review state'); if (e) return e; }
      if (p.note !== undefined && p.note !== null && typeof p.note !== 'string') return 'The note must be text.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var v = variant(world, p.id), c = camp(world, v.campaignId), ch = v.channel;
      var nv = stamp(v, ctx, { review: p.review });
      nv.history = (v.history || []).concat([{ kind: 'review', review: p.review, by: ctx.by || 'user', tick: ctx.tick, note: cleanNote(p.note) }]).slice(-30);
      var cpatch = {};
      if (p.review === 'approved' && v.pendingShare > 0 && v.status === 'live' && c.status !== 'draft') {
        var alloc = assign({}, c.alloc); alloc[ch] = addShare(c.alloc[ch], v.id, v.pendingShare); cpatch.alloc = alloc;
        if (v.ctlStatus === 'live') { var ca = assign({}, c.ctl.alloc); ca[ch] = addShare(c.ctl.alloc[ch], v.id, v.pendingShare); cpatch.ctl = assign({}, c.ctl, { alloc: ca }); }
        delete nv.pendingShare;
      }
      putVariant(world, nv);
      if (Object.keys(cpatch).length) putCampaign(world, stamp(c, ctx, cpatch));
    },
    inverse: function () { return []; },
    describe: function (world, p) {
      var v = variant(world, p.id), n = vdesc(world, v);
      if (p.review === 'approved') return 'You approved the copy for ' + n;
      if (p.review === 'in_review') return 'You sent the copy for ' + n + ' to review';
      if (p.review === 'changes') return 'You asked for changes to ' + n;
      return 'You moved ' + n + ' back to draft';
    }
  });

  C.define('campaign/setReadiness', {
    by: ['user'],
    label: 'Update launch checklist',
    entity: function (p) { return feedEntity('campaign', p.id); },
    validate: function (world, p, ctx) {
      var c = camp(world, p.id);
      if (!c) return 'That campaign no longer exists.';
      if (c.status === 'completed') return 'Completed campaigns can’t be changed.';
      if (READY_ITEMS.indexOf(p.item) < 0) return 'Unknown checklist item.';
      if (p.done !== undefined && typeof p.done !== 'boolean') return 'Done must be true or false.';
      if (p.owner !== undefined && p.owner !== null && !C.persona(p.owner)) return 'Pick someone from the team.';
      if (p.done !== undefined) { var e = roleErr(ctx, READY_PERM[p.item], 'sign off ' + READY_LABEL[p.item].toLowerCase()); if (e) return e; }
      else if (p.owner === undefined) return 'Nothing to change.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var c = camp(world, p.id);
      var r = assign({}, c.readiness);
      var cur = assign({ done: false, owner: READY_OWNER[p.item] }, r[p.item]);
      if (p.owner) cur.owner = p.owner;
      if (p.done !== undefined) {
        cur.done = p.done; cur.by = p.done ? (ctx.by || 'user') : null; cur.tick = ctx.tick;
        cur.note = p.send ? 'Test sent to ' + C.SEED_COUNT + ' seed addresses' : cleanNote(p.note);
      }
      r[p.item] = cur;
      putCampaign(world, stamp(c, ctx, { readiness: r }));
    },
    inverse: function () { return []; },
    describe: function (world, p) {
      var n = '“' + cname(world, p.id) + '”';
      if (p.send) return 'Test sent to ' + C.SEED_COUNT + ' seed addresses for ' + n;
      if (p.done === false) return 'You reopened “' + (READY_LABEL[p.item] || p.item).toLowerCase() + '” on ' + n;
      if (p.done) return 'You checked off “' + (READY_LABEL[p.item] || p.item).toLowerCase() + '” on ' + n;
      return 'You reassigned a launch check on ' + n;
    }
  });

  /* ================= segment actions ================= */
  function segmentInUse(world, id) {
    var order = world.campaigns.order;
    for (var i = 0; i < order.length; i++) {
      var c = world.campaigns.byId[order[i]];
      if (!c || c.status === 'completed') continue;
      if (c.segmentId === id || (c.include || []).indexOf(id) >= 0 || (c.suppress || []).indexOf(id) >= 0) return c;
    }
    return null;
  }
  C.segmentInUse = segmentInUse;

  C.define('segment/create', {
    by: ['user', 'agent:*'],
    label: 'Create segment',
    entity: function (p, created) { return feedEntity('segment', created && created[0]); },
    validate: function (world, p) {
      if (p.restoreId !== undefined && (typeof p.restoreId !== 'string' || segment(world, p.restoreId))) return 'That segment already exists.';
      return segSpecErr(world, p.segment);
    },
    reduce: function (world, p, ctx) {
      var id = createSegmentEntity(world, p.segment, ctx, typeof p.restoreId === 'string' ? p.restoreId : null);
      ctx.created.push(id);
    },
    inverse: function () { return [{ type: 'segment/remove', payload: { id: '$created:0' } }]; },
    describe: function (world, p) { return 'You created the segment “' + (p.segment && p.segment.name) + '”'; }
  });

  C.define('segment/update', {
    by: ['user'],
    label: 'Edit segment',
    entity: function (p) { return feedEntity('segment', p.id); },
    validate: function (world, p) {
      var s = segment(world, p.id);
      if (!s) return 'That segment no longer exists.';
      if (p.name === undefined && p.rule === undefined) return 'Nothing to change.';
      if (s.static && p.rule !== undefined) return 'A saved list can only be renamed. Make a new audience to change who is in it.';
      return segSpecErr(world, { id: p.id, name: p.name !== undefined ? p.name : s.name, rule: p.rule !== undefined ? p.rule : s.rule });
    },
    reduce: function (world, p, ctx) {
      var s = segment(world, p.id), patch = {};
      if (p.name !== undefined) patch.name = p.name.trim();
      if (p.rule !== undefined) {
        patch.rule = U().clone(p.rule);
        patch.count = countRule(world, patch.rule);
        patch.countDay = Math.floor(ctx.tick / 24);
      }
      putSegment(world, stamp(s, ctx, patch));
      if (p.rule !== undefined) U().bump(world, 'segCounts');
    },
    inverse: function (world, p) {
      var s = segment(world, p.id);
      if (!s) return [];
      var pl = { id: p.id };
      if (p.name !== undefined) pl.name = s.name;
      if (p.rule !== undefined) pl.rule = U().clone(s.rule);
      return [{ type: 'segment/update', payload: pl }];
    },
    describe: function (world, p) { return 'You updated the segment “' + sname(world, p.id) + '”'; }
  });

  C.define('segment/remove', {
    by: ['user', 'agent:*'],
    label: 'Delete segment',
    entity: function (p) { return feedEntity('segment', p.id); },
    validate: function (world, p) {
      if (!segment(world, p.id)) return 'That segment no longer exists.';
      var c = segmentInUse(world, p.id);
      if (c) return 'This segment is used by “' + c.name + '”.';
      return null;
    },
    reduce: function (world, p) {
      var ss = world.segments;
      var byId = assign({}, ss.byId); delete byId[p.id];
      world.segments = assign({}, ss, { byId: byId, order: ss.order.filter(function (x) { return x !== p.id; }) });
      U().bump(world, 'segCounts');
    },
    inverse: function (world, p) {
      var s = segment(world, p.id);
      return s ? [{ type: 'segment/create', payload: { segment: U().clone(s), restoreId: p.id } }] : [];
    },
    describe: function (world, p) { return 'You deleted the segment “' + sname(world, p.id) + '”'; }
  });

  /* ================= profile suppression ================= */
  function idxErr(world, p) {
    if (CH().OWNED.indexOf(p.channel) < 0) return 'Suppression applies to email, SMS or push.';
    if (!Array.isArray(p.idx) || !p.idx.length) return 'No people selected.';
    var n = world.profiles.n;
    for (var i = 0; i < p.idx.length; i++) if (!isInt(p.idx[i]) || p.idx[i] < 0 || p.idx[i] >= n) return 'Unknown profile in the list.';
    return null;
  }
  function before(world, p) {
    var ci = CH().IDX[p.channel], sup = world.profiles.supUntil;
    return p.idx.map(function (i) { return sup[i * 3 + ci]; });
  }

  C.define('profiles/suppress', {
    by: ['user', 'agent:*'],
    label: 'Rest people',
    entity: function (p) { return p.campaignId ? feedEntity('campaign', p.campaignId) : null; },
    validate: function (world, p, ctx) {
      var e = idxErr(world, p); if (e) return e;
      if (!isInt(p.untilTick) || p.untilTick <= ctx.tick) return 'The rest period must end in the future.';
      if (p.campaignId !== undefined && p.campaignId !== null && !camp(world, p.campaignId)) return 'That campaign no longer exists.';
      return null;
    },
    reduce: function (world, p) {
      var ci = CH().IDX[p.channel], sup = world.profiles.supUntil;
      for (var k = 0; k < p.idx.length; k++) sup[p.idx[k] * 3 + ci] = p.untilTick;
      U().bump(world, 'profiles');
    },
    inverse: function (world, p) {
      return [{ type: 'profiles/release', payload: { channel: p.channel, idx: p.idx.slice(), prev: before(world, p) } }];
    },
    describe: function (world, p) {
      return 'You rested ' + MC.fmt.num(p.idx.length) + (p.idx.length === 1 ? ' person' : ' people') + ' from ' + chLabel(p.channel) + ' until ' + MC.fmt.stamp(p.untilTick);
    }
  });

  C.define('profiles/release', {
    by: ['user', 'agent:*'],
    label: 'Release people',
    entity: function () { return null; },
    validate: function (world, p) {
      var e = idxErr(world, p); if (e) return e;
      if (p.prev !== undefined && (!Array.isArray(p.prev) || p.prev.length !== p.idx.length)) return 'Previous values don’t match the list.';
      return null;
    },
    reduce: function (world, p) {
      var ci = CH().IDX[p.channel], sup = world.profiles.supUntil;
      for (var k = 0; k < p.idx.length; k++) sup[p.idx[k] * 3 + ci] = p.prev ? (p.prev[k] | 0) : 0;
      U().bump(world, 'profiles');
    },
    inverse: function (world, p) {
      return [{ type: 'profiles/release', payload: { channel: p.channel, idx: p.idx.slice(), prev: before(world, p) } }];
    },
    describe: function (world, p) {
      return 'You released ' + MC.fmt.num(p.idx.length) + (p.idx.length === 1 ? ' person' : ' people') + ' back to ' + chLabel(p.channel);
    }
  });

  /* ================= agent settings ================= */
  function agentEnt(world, id) { return world.agents && world.agents.byId[id]; }
  function agentPatch(world, id, patch, ctx) { putAgent(world, stamp(agentEnt(world, id), ctx, patch)); }
  function paramErr(def, key, val) {
    var pd = def && def.params && def.params[key];
    if (!pd) return 'Unknown setting ' + key + '.';
    var label = pd.label || key;
    if (pd.type === 'bool') return typeof val === 'boolean' ? null : label + ' must be on or off.';
    if (!isNum(val)) return label + ' must be a number.';
    if (pd.type === 'int' && !isInt(val)) return label + ' must be a whole number.';
    if ((pd.min !== undefined && val < pd.min) || (pd.max !== undefined && val > pd.max)) return label + ' must be between ' + pd.min + ' and ' + pd.max + '.';
    return null;
  }
  function defaultsOf(def) {
    var o = {};
    sortedKeys(def && def.params).forEach(function (k) { o[k] = def.params[k]['default']; });
    return o;
  }
  C.paramErr = paramErr;
  C.defaultParams = defaultsOf;

  function agentAction(type, label, validateExtra, patchFn, describeFn) {
    C.define(type, {
      by: ['user'],
      label: label,
      entity: function (p) { return feedEntity('agent', p.id); },
      validate: function (world, p, ctx) {
        var ge = type === 'agent/runNow' ? null : roleErr(ctx, 'settings', 'change agent settings'); if (ge) return ge;
        if (!agentEnt(world, p.id)) return 'Unknown agent.';
        return validateExtra ? validateExtra(world, p, agentDef(p.id), agentEnt(world, p.id)) : null;
      },
      reduce: function (world, p, ctx) { agentPatch(world, p.id, patchFn(world, p, agentDef(p.id), agentEnt(world, p.id)), ctx); },
      inverse: function () { return []; },
      describe: function (world, p) { return describeFn(agentName(p.id), p); }
    });
  }

  var AUTONOMY_LABEL = { off: 'Off', suggest: 'Suggest', autopilot: 'Autopilot' };
  agentAction('agent/setAutonomy', 'Set autonomy',
    function (world, p, def) {
      var allowed = (def && def.autonomy && def.autonomy.allowed) || ['off', 'suggest', 'autopilot'];
      return allowed.indexOf(p.autonomy) < 0 ? 'This agent can’t run on ' + (AUTONOMY_LABEL[p.autonomy] || p.autonomy) + '.' : null;
    },
    function (world, p) { return { autonomy: p.autonomy }; },
    function (n, p) { return 'You set ' + n + ' to ' + (AUTONOMY_LABEL[p.autonomy] || p.autonomy); });

  agentAction('agent/setStatus', 'Pause or resume agent',
    function (world, p) { return (p.status === 'active' || p.status === 'paused') ? null : 'Status must be active or paused.'; },
    function (world, p) { return { status: p.status }; },
    function (n, p) { return 'You ' + (p.status === 'paused' ? 'paused ' : 'resumed ') + n; });

  agentAction('agent/setCadence', 'Change cadence',
    function (world, p, def) {
      if (CADENCES.indexOf(p.cadence) < 0) return 'Pick one of the listed cadences.';
      var cd = def && def.cadence;
      if (cd && ((cd.min !== undefined && p.cadence < cd.min) || (cd.max !== undefined && p.cadence > cd.max))) {
        return 'This agent runs every ' + cd.min + '–' + cd.max + ' hours.';
      }
      return null;
    },
    function (world, p) { return { cadence: p.cadence }; },
    function (n, p) { return 'You set ' + n + ' to run every ' + p.cadence + (p.cadence === 1 ? ' hour' : ' hours'); });

  agentAction('agent/setParams', 'Change parameters',
    function (world, p, def) {
      if (!isObj(p.params) || !Object.keys(p.params).length) return 'Nothing to change.';
      if (!def) return 'This agent isn’t available yet.';
      var ks = sortedKeys(p.params);
      for (var i = 0; i < ks.length; i++) { var e = paramErr(def, ks[i], p.params[ks[i]]); if (e) return e; }
      return null;
    },
    function (world, p, def, a) { return { params: assign({}, a.params, p.params) }; },
    function (n) { return 'You updated ' + n + ' parameters'; });

  agentAction('agent/resetParams', 'Reset parameters',
    function (world, p, def) { return def ? null : 'This agent isn’t available yet.'; },
    function (world, p, def) { return { params: defaultsOf(def) }; },
    function (n) { return 'You reset ' + n + ' to its defaults'; });

  agentAction('agent/runNow', 'Run now',
    null,
    function () { return { runRequested: true }; },
    function (n) { return 'You asked ' + n + ' to run now'; });

  agentAction('agent/setAiMode', 'Reasoning on or off',
    function (world, p) { return (p.aiMode === 'auto' || p.aiMode === 'rules') ? null : 'Pick auto or rules.'; },
    function (world, p) { return { aiMode: p.aiMode }; },
    function (n, p) { return p.aiMode === 'rules' ? 'You set ' + n + ' to its standard playbook only' : 'You let ' + n + ' reason through its runs again'; });

  /* ================= content actions (docs/CONTENT.md): blocks and messages ================= */
  function KC() { return MC.content; }
  function cslice(world) { return world.content || (world.content = KC().empty()); }
  function cblock(world, id) { return KC().block(world, id); }
  function cmsg(world, id) { return KC().message(world, id); }
  // Copy-on-write put into a content slice; the simulator's ledgers (perf, fat, exp) are kept by reference.
  function putContent(world, slice, ent) {
    var c = cslice(world), s = c[slice];
    var byId = assign({}, s.byId); byId[ent.id] = ent;
    var o = {}; o[slice] = { byId: byId, order: s.order.indexOf(ent.id) < 0 ? s.order.concat([ent.id]) : s.order };
    world.content = assign({}, c, o);
  }
  // Content versions bump only when the content changes; review and retirement leave `ver` alone.
  function touch(ent, ctx, patch, bump) {
    return assign({}, ent, patch || {}, { ver: (ent.ver || 0) + (bump ? 1 : 0), updatedBy: ctx.origin, updatedTick: ctx.tick });
  }
  function actorOf(ctx) { return ctx.user ? (ctx.by || 'user') : ctx.origin; }
  function setBlockLatent(world, id) {
    if (!(MC.sim && typeof MC.sim.latentForBlock === 'function')) return;
    if (!world.latent) world.latent = { profiles: {}, variants: {}, curves: {} };
    if (!world.latent.blocks) world.latent.blocks = {};
    world.latent.blocks[id] = MC.sim.latentForBlock(world, id);
  }
  function bname(world, id) { var b = cblock(world, id); return b ? '“' + clipText(KC().textOf(b), 40) + '”' : 'a block'; }
  function clipText(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; }
  function mname(world, id) { var m = cmsg(world, id); return m ? '“' + m.name + '”' : 'a message'; }

  function blockUsable(b) { return !!b && !b.retired && !b.archived; }
  // Every slot id must name a live block of the right kind; returns an error or null.
  function slotsErr(world, slots, required) {
    if (!isObj(slots)) return 'A message needs its blocks.';
    var K = KC(), i, s;
    for (i = 0; i < K.REQUIRED.length; i++) if (required && !slots[K.REQUIRED[i]]) return 'A message needs a ' + K.KIND_LABEL[K.SLOT_KIND[K.REQUIRED[i]]].toLowerCase() + '.';
    var ks = Object.keys(slots);
    for (i = 0; i < ks.length; i++) {
      s = ks[i];
      if (K.SLOTS.indexOf(s) < 0) return 'Unknown slot ' + s + '.';
      var ids = s === 'claims' ? slots.claims : (slots[s] ? [slots[s]] : []);
      if (!Array.isArray(ids)) return 'Claims must be a list.';
      for (var j = 0; j < ids.length; j++) {
        var b = cblock(world, ids[j]);
        if (!b) return 'A block in this message doesn’t exist.';
        if (b.kind !== K.SLOT_KIND[s]) return 'A ' + K.KIND_LABEL[b.kind].toLowerCase() + ' can’t go in the ' + s + ' slot.';
        if (!blockUsable(b)) return b.retired ? 'A retired block can’t be used in a message.' : 'An archived block can’t be used in a message.';
      }
    }
    return null;
  }
  function overridesErr(world, co) {
    if (co === undefined || co === null) return null;
    if (!isObj(co)) return 'Channel overrides must be an object.';
    var K = KC(), chs = Object.keys(co);
    for (var i = 0; i < chs.length; i++) {
      if (CH().ALL.indexOf(chs[i]) < 0) return 'Unknown channel ' + chs[i] + '.';
      if (!isObj(co[chs[i]])) return 'Channel overrides must be an object.';
      var ss = Object.keys(co[chs[i]]);
      for (var j = 0; j < ss.length; j++) {
        if (ss[j] === 'claims' || K.SLOTS.indexOf(ss[j]) < 0) return 'That slot can’t be overridden.';
        var b = cblock(world, co[chs[i]][ss[j]]);
        if (!b || b.kind !== K.SLOT_KIND[ss[j]]) return 'An override needs a block of the right kind.';
        if (!blockUsable(b)) return 'A retired or archived block can’t be used in a message.';
      }
    }
    return null;
  }
  function cleanTags(tags) {
    var o = {};
    if (!isObj(tags)) return o;
    ['angle', 'tone', 'product', 'offerType', 'season'].forEach(function (k) { if (tags[k] !== undefined && tags[k] !== null && tags[k] !== '') o[k] = tags[k]; });
    return o;
  }

  C.define('block/create', {
    by: ['user', 'agent:*'],
    label: 'Add block',
    entity: function (p, created) { return feedEntity('block', created && created[0]); },
    validate: function (world, p, ctx) {
      var b = p.block;
      if (!isObj(b)) return 'Missing block.';
      var e = KC().valueError(b.kind, b.value) || KC().tagsError(b.tags);
      if (e) return e;
      if (p.forkOf !== undefined && p.forkOf !== null && !cblock(world, p.forkOf)) return 'The block to fork no longer exists.';
      if (b.review !== undefined && REVIEWS.indexOf(b.review) < 0) return 'Unknown review state.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var b = p.block, id = 'b-' + nextSeq(world);
      ctx.created.push(id);
      var by = actorOf(ctx), tags = cleanTags(b.tags), value = U().clone(b.value);
      var blk = {
        id: id, kind: b.kind, value: value, tags: tags, locale: 'en-US', ver: 1,
        review: ctx.agent ? 'in_review' : (REVIEWS.indexOf(b.review) >= 0 ? b.review : 'draft'),
        author: by, createdTick: ctx.tick, updatedBy: ctx.origin, updatedTick: ctx.tick,
        history: [{ ver: 1, value: U().clone(value), tags: U().clone(tags), by: by, tick: ctx.tick, note: cleanNote(p.note) }]
      };
      if (p.forkOf) blk.forkOf = p.forkOf;
      putContent(world, 'blocks', blk);
      setBlockLatent(world, id);
    },
    inverse: function () { return [{ type: 'block/archive', payload: { id: '$created:0' } }]; },
    describe: function (world, p) { var b = p.block || {}; return 'You added a ' + (KC().KIND_LABEL[b.kind] || 'block').toLowerCase() + ' block'; }
  });

  C.define('block/update', {
    by: ['user'],
    label: 'Edit block',
    entity: function (p) { return feedEntity('block', p.id); },
    validate: function (world, p) {
      var b = cblock(world, p.id);
      if (!b) return 'That block no longer exists.';
      if (b.retired) return 'Retired blocks can’t be edited.';
      if (p.value === undefined && p.tags === undefined) return 'Nothing to change.';
      var e = p.value !== undefined ? KC().valueError(b.kind, p.value) : null;
      e = e || KC().tagsError(p.tags);
      return e;
    },
    reduce: function (world, p, ctx) {
      var b = cblock(world, p.id), by = actorOf(ctx);
      var value = p.value !== undefined ? U().clone(p.value) : b.value;
      var tags = p.tags !== undefined ? assign({}, b.tags, cleanTags(p.tags)) : b.tags;
      if (p.tags !== undefined) sortedKeys(p.tags).forEach(function (k) { if (p.tags[k] === null || p.tags[k] === '') delete tags[k]; });
      if (U().canon(value) === U().canon(b.value) && U().canon(tags) === U().canon(b.tags)) return;
      var nb = touch(b, ctx, { value: value, tags: tags, review: 'draft' }, true);
      nb.history = (b.history || []).concat([{ ver: nb.ver, value: U().clone(value), tags: U().clone(tags), by: by, tick: ctx.tick, note: cleanNote(p.note) }]).slice(-30);
      putContent(world, 'blocks', nb);
      // Every message that uses the block moves to a new version; live variants keep what they were published with
      // and show "newer version available" until someone publishes again.
      KC().messagesUsing(world, p.id).forEach(function (m) {
        var nm = touch(m, ctx, {}, true);
        nm.history = (m.history || []).concat([{ ver: nm.ver, kind: 'block', blockId: p.id, by: by, tick: ctx.tick, note: cleanNote(p.note) }]).slice(-30);
        putContent(world, 'messages', nm);
      });
    },
    inverse: function (world, p) {
      var b = cblock(world, p.id);
      if (!b) return [];
      var inv = { id: p.id };
      if (p.value !== undefined) inv.value = U().clone(b.value);
      if (p.tags !== undefined) { inv.tags = {}; ['angle', 'tone', 'product', 'offerType', 'season'].forEach(function (k) { inv.tags[k] = b.tags[k] === undefined ? null : b.tags[k]; }); }
      return [{ type: 'block/update', payload: inv }];
    },
    describe: function (world, p) {
      var n = KC().usedCount(world, p.id);
      return 'You edited ' + bname(world, p.id) + (n > 1 ? ', used in ' + n + ' messages' : '');
    }
  });

  function reviewAction(type, ent, getter, label) {
    C.define(type, {
      by: ['user'],
      label: 'Change review state',
      entity: function (p) { return feedEntity(ent, p.id); },
      validate: function (world, p, ctx) {
        var x = getter(world, p.id);
        if (!x) return 'That ' + label + ' no longer exists.';
        if (REVIEWS.indexOf(p.review) < 0) return 'Unknown review state.';
        if (x.retired || x.archived) return 'Retired ' + label + 's can’t be reviewed.';
        // An approval belongs to one version (approvedVer): after an edit it no longer counts and can be given again (Phase 5 lane K).
        if (x.review === p.review && !(p.review === 'approved' && x.approvedVer !== undefined && x.approvedVer < x.ver)) return 'This ' + label + ' is already ' + p.review.replace('_', ' ') + '.';
        var e;
        if (p.review === 'approved' || p.review === 'changes') {
          // Reviewers and anyone who can write copy may approve or return content (Phase 5 lane K); claims go through Legal.
          if (ctx.user && ctx.by && !C.can(ctx.by, 'copy') && !C.can(ctx.by, 'review')) { e = roleErr(ctx, 'review', 'approve or return content'); if (e) return e; }
          if (p.review === 'approved' && ctx.user && ctx.by && !C.can(ctx.by, 'legal') && MC.history && MC.history.legalFlags(world, ent, x).length) {
            return 'This has a claim nobody has approved. It needs the Legal and brand approver.';
          }
        } else { e = roleErr(ctx, 'submit', 'change review state'); if (e) return e; }
        if (p.note !== undefined && p.note !== null && typeof p.note !== 'string') return 'The note must be text.';
        if (type === 'message/setReview' && p.review === 'approved') {
          var ids = KC().blockIdsOf(x);
          for (var i = 0; i < ids.length; i++) {
            var b = cblock(world, ids[i]);
            if (!blockUsable(b)) return 'A block in this message is retired. Swap it out first.';
            if (b.review !== 'approved') return 'Approve every block first: ' + bname(world, b.id) + ' is ' + b.review.replace('_', ' ') + '.';
          }
        }
        return null;
      },
      reduce: function (world, p, ctx) {
        var x = getter(world, p.id), nx = touch(x, ctx, p.review === 'approved' ? { review: p.review, approvedVer: x.ver } : { review: p.review }, false);
        nx.history = (x.history || []).concat([{ ver: x.ver, kind: 'review', review: p.review, by: ctx.by || 'user', tick: ctx.tick, note: cleanNote(p.note) }]).slice(-30);
        putContent(world, ent === 'block' ? 'blocks' : 'messages', nx);
      },
      inverse: function () { return []; },
      describe: function (world, p) {
        var n = ent === 'block' ? bname(world, p.id) : mname(world, p.id);
        if (p.review === 'approved') return 'You approved ' + n;
        if (p.review === 'in_review') return 'You sent ' + n + ' to review';
        if (p.review === 'changes') return 'You asked for changes to ' + n;
        return 'You moved ' + n + ' back to draft';
      }
    });
  }
  reviewAction('block/setReview', 'block', cblock, 'block');
  reviewAction('message/setReview', 'message', cmsg, 'message');

  C.define('block/archive', {
    by: ['user', 'agent:*'],
    label: 'Archive block',
    entity: function (p) { return feedEntity('block', p.id); },
    validate: function (world, p) {
      var b = cblock(world, p.id);
      if (!b) return 'That block no longer exists.';
      var archive = p.archived !== false;
      if (!!b.archived === archive) return archive ? 'This block is already archived.' : 'This block isn’t archived.';
      if (archive && KC().usedCount(world, p.id) > 0) return 'This block is used in ' + KC().usedCount(world, p.id) + ' messages. Retire it and swap it out first.';
      return null;
    },
    reduce: function (world, p, ctx) { putContent(world, 'blocks', touch(cblock(world, p.id), ctx, { archived: p.archived !== false }, false)); },
    inverse: function (world, p) { var b = cblock(world, p.id); return b ? [{ type: 'block/archive', payload: { id: p.id, archived: !!b.archived } }] : []; },
    describe: function (world, p) { return 'You ' + (p.archived === false ? 'restored ' : 'archived ') + bname(world, p.id); }
  });

  // Stops new use of a block. Messages that already use it keep working; the team swaps it out through normal proposals.
  C.define('block/retire', {
    by: ['user', 'agent:*'],
    label: 'Retire block',
    entity: function (p) { return feedEntity('block', p.id); },
    validate: function (world, p) {
      var b = cblock(world, p.id);
      if (!b) return 'That block no longer exists.';
      if (b.retired) return 'This block is already retired.';
      if (p.reason !== undefined && p.reason !== null && typeof p.reason !== 'string') return 'The reason must be text.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var b = cblock(world, p.id);
      var nb = touch(b, ctx, { retired: { tick: ctx.tick, by: actorOf(ctx), reason: cleanNote(p.reason) } }, false);
      nb.history = (b.history || []).concat([{ ver: b.ver, kind: 'retire', by: actorOf(ctx), tick: ctx.tick, note: cleanNote(p.reason) }]).slice(-30);
      putContent(world, 'blocks', nb);
      ctx.info = { placements: KC().usedCount(world, p.id) };
    },
    inverse: function () { return []; },
    describe: function (world, p) {
      var n = KC().usedCount(world, p.id);
      return 'You retired ' + bname(world, p.id) + (n ? ' (still used in ' + n + (n === 1 ? ' message)' : ' messages)') : '');
    }
  });

  C.define('message/create', {
    by: ['user', 'agent:*'],
    label: 'Add message',
    entity: function (p, created) { return feedEntity('message', created && created[0]); },
    validate: function (world, p) {
      var m = p.message;
      if (!isObj(m)) return 'Missing message.';
      if (typeof m.name !== 'string' || !m.name.trim()) return 'Give the message a name.';
      if (m.name.length > 80) return 'Message names are limited to 80 characters.';
      var e = slotsErr(world, m.slots, true) || overridesErr(world, m.channelOverrides) || KC().tagsError(m.tags);
      return e;
    },
    reduce: function (world, p, ctx) {
      var m = p.message, id = 'msg-' + nextSeq(world), by = actorOf(ctx);
      ctx.created.push(id);
      var slots = {};
      KC().SLOTS.forEach(function (s) {
        if (s === 'claims') slots.claims = (m.slots.claims || []).slice();
        else if (m.slots[s]) slots[s] = m.slots[s];
      });
      var co = {};
      sortedKeys(m.channelOverrides || {}).forEach(function (ch) { co[ch] = assign({}, m.channelOverrides[ch]); });
      putContent(world, 'messages', {
        id: id, name: m.name.trim(), slots: slots, channelOverrides: co, tags: cleanTags(m.tags), ver: 1,
        review: ctx.agent ? 'in_review' : 'draft', author: by, createdTick: ctx.tick, updatedBy: ctx.origin, updatedTick: ctx.tick,
        history: [{ ver: 1, kind: 'create', by: by, tick: ctx.tick, note: cleanNote(p.note) }]
      });
    },
    inverse: function () { return []; },
    describe: function (world, p) { return 'You created the message “' + ((p.message && p.message.name) || '') + '”'; }
  });

  function messageEdit(m, ctx, patch, entry) {
    var nm = touch(m, ctx, assign({ review: ctx.agent ? 'in_review' : 'draft' }, patch), true);
    nm.history = (m.history || []).concat([assign({ ver: nm.ver, by: actorOf(ctx), tick: ctx.tick }, entry)]).slice(-30);
    return nm;
  }

  C.define('message/update', {
    by: ['user'],
    label: 'Edit message',
    entity: function (p) { return feedEntity('message', p.id); },
    validate: function (world, p) {
      var m = cmsg(world, p.id);
      if (!m) return 'That message no longer exists.';
      if (p.name === undefined && p.tags === undefined) return 'Nothing to change.';
      if (p.name !== undefined && (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 80)) return 'Give the message a name up to 80 characters.';
      return KC().tagsError(p.tags);
    },
    reduce: function (world, p, ctx) {
      var m = cmsg(world, p.id), patch = {};
      if (p.name !== undefined) patch.name = p.name.trim();
      if (p.tags !== undefined) { patch.tags = assign({}, m.tags, cleanTags(p.tags)); sortedKeys(p.tags).forEach(function (k) { if (p.tags[k] === null || p.tags[k] === '') delete patch.tags[k]; }); }
      putContent(world, 'messages', messageEdit(m, ctx, patch, { kind: 'edit', note: cleanNote(p.note) }));
    },
    inverse: function (world, p) {
      var m = cmsg(world, p.id);
      if (!m) return [];
      var inv = { id: p.id };
      if (p.name !== undefined) inv.name = m.name;
      if (p.tags !== undefined) { inv.tags = {}; ['angle', 'tone', 'product', 'offerType', 'season'].forEach(function (k) { inv.tags[k] = m.tags[k] === undefined ? null : m.tags[k]; }); }
      return [{ type: 'message/update', payload: inv }];
    },
    describe: function (world, p) { return 'You edited the message ' + mname(world, p.id); }
  });

  C.define('message/setSlot', {
    by: ['user', 'agent:*'],
    label: 'Change a block in a message',
    entity: function (p) { return feedEntity('message', p.id); },
    validate: function (world, p) {
      var m = cmsg(world, p.id);
      if (!m) return 'That message no longer exists.';
      var K = KC();
      if (K.SLOTS.indexOf(p.slot) < 0) return 'Unknown slot.';
      var next = assign({}, m.slots);
      if (p.slot === 'claims') {
        if (!Array.isArray(p.blockIds)) return 'Claims must be a list.';
        next.claims = p.blockIds.slice();
      } else {
        if (!p.blockId) { if (K.REQUIRED.indexOf(p.slot) >= 0) return 'A message needs a ' + p.slot + '.'; delete next[p.slot]; }
        else next[p.slot] = p.blockId;
      }
      // only the slot being changed must be live: older placements may include retired blocks
      var only = {}; only[p.slot] = next[p.slot]; if (p.slot === 'claims') only.claims = next.claims;
      var e = (p.blockId || p.slot === 'claims') ? slotsErr(world, only, false) : null;
      if (e) return e;
      if (p.slot !== 'claims' && (m.slots[p.slot] || null) === (p.blockId || null)) return 'That block is already there.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var m = cmsg(world, p.id), slots = assign({}, m.slots);
      if (p.slot === 'claims') slots.claims = p.blockIds.slice();
      else if (!p.blockId) delete slots[p.slot];
      else slots[p.slot] = p.blockId;
      putContent(world, 'messages', messageEdit(m, ctx, { slots: slots }, { kind: 'slot', slot: p.slot, blockId: p.blockId || null }));
    },
    inverse: function (world, p) {
      var m = cmsg(world, p.id);
      if (!m) return [];
      if (p.slot === 'claims') return [{ type: 'message/setSlot', payload: { id: p.id, slot: 'claims', blockIds: (m.slots.claims || []).slice() } }];
      return [{ type: 'message/setSlot', payload: { id: p.id, slot: p.slot, blockId: m.slots[p.slot] || null } }];
    },
    describe: function (world, p) { return 'You changed the ' + p.slot + ' of ' + mname(world, p.id); }
  });

  C.define('message/setOverride', {
    by: ['user', 'agent:*'],
    label: 'Set a channel version',
    entity: function (p) { return feedEntity('message', p.id); },
    validate: function (world, p) {
      var m = cmsg(world, p.id);
      if (!m) return 'That message no longer exists.';
      if (CH().ALL.indexOf(p.channel) < 0) return 'Unknown channel.';
      if (!p.blockId) return null;
      var co = {}; co[p.channel] = {}; co[p.channel][p.slot] = p.blockId;
      return overridesErr(world, co);
    },
    reduce: function (world, p, ctx) {
      var m = cmsg(world, p.id), co = {};
      sortedKeys(m.channelOverrides || {}).forEach(function (ch) { co[ch] = assign({}, m.channelOverrides[ch]); });
      co[p.channel] = co[p.channel] || {};
      if (p.blockId) co[p.channel][p.slot] = p.blockId; else delete co[p.channel][p.slot];
      if (!sortedKeys(co[p.channel]).length) delete co[p.channel];
      putContent(world, 'messages', messageEdit(m, ctx, { channelOverrides: co }, { kind: 'override', channel: p.channel, slot: p.slot, blockId: p.blockId || null }));
    },
    inverse: function (world, p) {
      var m = cmsg(world, p.id), o = m && m.channelOverrides && m.channelOverrides[p.channel];
      return m ? [{ type: 'message/setOverride', payload: { id: p.id, channel: p.channel, slot: p.slot, blockId: (o && o[p.slot]) || null } }] : [];
    },
    describe: function (world, p) { return 'You set a ' + chLabel(p.channel) + ' version of the ' + p.slot + ' in ' + mname(world, p.id); }
  });

  // Renders a message for each channel of a campaign and writes the variants. A person's publish updates the variant
  // already made from this message in place (and retires nothing); an agent's publish only ever adds new variants, in review.
  function publishErr(world, p, ctx) {
    var m = cmsg(world, p.id);
    if (!m) return 'That message no longer exists.';
    var e = campErr(world, p.campaignId, ctx); if (e) return e;
    var c = camp(world, p.campaignId);
    if (!Array.isArray(p.channels) || !p.channels.length) return 'Pick at least one channel.';
    for (var i = 0; i < p.channels.length; i++) {
      if (c.channels.indexOf(p.channels[i]) < 0) return 'This campaign doesn’t use ' + chLabel(p.channels[i]) + '.';
      if (p.channels.indexOf(p.channels[i]) !== i) return 'Each channel can appear once.';
    }
    if (ctx.user && m.review !== 'approved') return 'Approve the message before publishing it.';
    var ids = KC().blockIdsOf(m);
    for (var k = 0; k < ids.length; k++) {
      var pb = cblock(world, ids[k]);
      if (!blockUsable(pb)) return 'A block in this message is retired. Swap it out first.';
      if (ctx.user && pb.review !== 'approved') return 'Approve ' + bname(world, pb.id) + ' first; it is ' + pb.review.replace('_', ' ') + '.';
    }
    if (p.share !== undefined && p.share !== null && !(isNum(p.share) && p.share >= 0 && p.share < 1)) return 'Share must be between 0 and 1.';
    for (var j = 0; j < p.channels.length; j++) {
      var r = KC().render(world, p.id, p.channels[j], { campaignId: p.campaignId });
      if (r.error) return r.error;
      var bad = KC().failing(r)[0];
      if (bad) return chLabel(p.channels[j]) + ' version: ' + bad.label.toLowerCase() + '. ' + bad.detail;
    }
    return null;
  }

  C.define('message/publish', {
    by: ['user', 'agent:*'],
    label: 'Publish message',
    entity: function (p) { return feedEntity('message', p.id); },
    validate: function (world, p, ctx) { return publishErr(world, p, ctx); },
    reduce: function (world, p, ctx) {
      var m = cmsg(world, p.id), c = camp(world, p.campaignId), by = actorOf(ctx);
      var updated = [];
      p.channels.forEach(function (ch) {
        var r = KC().render(world, p.id, ch, { campaignId: p.campaignId });
        var pin = r.blocksUsed.map(function (id) { return { id: id, ver: r.blockVers[id] }; });
        var cur = ctx.user ? KC().variantFor(world, p.id, p.campaignId, ch) : null;
        c = camp(world, p.campaignId);
        if (cur) {
          var nv = stamp(cur, ctx, { fields: U().clone(r.fields), tone: r.tone, offer: r.offer, productId: r.productId,
            messageId: m.id, renderedVer: m.ver, blocks: pin });
          nv.history = (cur.history || []).concat([{ kind: 'publish', by: by, tick: ctx.tick, note: 'Message version ' + m.ver, fields: U().clone(r.fields) }]).slice(-30);
          nv.predicted = scoreVariant(nv);
          putVariant(world, nv); setLatent(world, nv);
          updated.push(nv.id);
          return;
        }
        var vid = 'v-' + nextSeq(world);
        ctx.created.push(vid);
        var used = {};
        variantsOf(world, c.id, ch).forEach(function (x) { used[x.channel + ':' + x.name] = true; });
        var src = { campaignId: c.id, channel: ch, fields: r.fields, tone: r.tone, offer: r.offer, productId: r.productId,
          review: m.review === 'approved' ? 'approved' : 'draft' };
        if (ctx.agent) src.status = 'live';
        var v = buildVariant(world, src, c, vid, ctx, false, used);
        v.messageId = m.id; v.renderedVer = m.ver; v.blocks = pin;
        if (!ctx.user) v.ctlStatus = 'draft';
        putVariant(world, v); setLatent(world, v);
        var share = isNum(p.share) ? p.share : 0, takes = v.status === 'live' || c.status === 'draft';
        if (v.review !== 'approved' && c.status !== 'draft') {
          takes = false;
          if (share > 0) putVariant(world, assign({}, variant(world, vid), { pendingShare: share }));
        }
        var patch = {};
        if (takes && (share > 0 || !(allocSum(c.alloc[ch]) > 0))) { var al = assign({}, c.alloc); al[ch] = addShare(c.alloc[ch], vid, share); patch.alloc = al; }
        if (ctx.user && takes && (v.ctlStatus === 'live' || c.status === 'draft') && (share > 0 || !(allocSum(c.ctl.alloc[ch]) > 0))) {
          var ca = assign({}, c.ctl.alloc); ca[ch] = addShare(c.ctl.alloc[ch], vid, share); patch.ctl = assign({}, c.ctl, { alloc: ca });
        }
        if (Object.keys(patch).length) putCampaign(world, stamp(c, ctx, patch));
      });
      ctx.info = { created: ctx.created.slice(), updated: updated };
    },
    inverse: function (world, p, ctx) {
      // new variants are retired again; variants updated in place are not rolled back
      var inv = [], k = 0;
      (p.channels || []).forEach(function (ch) {
        if (!(ctx && ctx.user) || !KC().variantFor(world, p.id, p.campaignId, ch)) inv.push({ type: 'variant/setStatus', payload: { id: '$created:' + (k++), status: 'retired' } });
      });
      return inv;
    },
    describe: function (world, p) {
      var n = (p.channels || []).length;
      return 'You published ' + mname(world, p.id) + ' to “' + cname(world, p.campaignId) + '” (' + n + (n === 1 ? ' channel)' : ' channels)');
    }
  });

  /* ================= Haiku agent fleet (§12.5) ================= */
  // Logged world fact: whether agent runs wait for the fleet's verdict. Dispatched by MC.ai.fleet when the
  // connection state changes; turning it off completes every waiting run with its rule-based drafts.
  C.define('ai/setEnabled', {
    by: ['user'],
    label: 'Connect agent reasoning',
    validate: function (world, p) { return typeof p.on === 'boolean' ? null : 'Pick on or off.'; },
    reduce: function (world, p) {
      var cur = world.ai || { on: false, pending: {} };
      world.ai = assign({}, cur, { on: p.on, pending: assign({}, cur.pending || {}) });
      if (!p.on && MC.runtime && typeof MC.runtime.resolveAiRun === 'function') {
        sortedKeys(world.ai.pending).forEach(function (rid) {
          var job = world.ai.pending[rid];
          MC.runtime.resolveAiRun(world, { runId: rid, agentId: job.agentId, fallback: true, reason: 'disconnected' });
        });
      }
    },
    inverse: function () { return []; },
    describe: function (world, p) { return p.on ? 'Agents now reason through their runs' : 'Agents went back to their standard playbooks'; }
  });

  // The logged result of one agent run (Haiku's validated verdict, or fallback). Replay applies it without any API call.
  C.define('agent/aiRun', {
    by: ['user'],
    label: 'Agent run result',
    validate: function (world, p) {
      if (!(MC.runtime && typeof MC.runtime.aiRunErr === 'function')) return 'The agent runtime isn’t available.';
      return MC.runtime.aiRunErr(world, p);
    },
    reduce: function (world, p) { MC.runtime.resolveAiRun(world, p); },
    inverse: function () { return []; },
    describe: function (world, p) { return agentName(p.agentId) + ' finished a run'; }
  });

  /* ================= proposals ================= */
  function prop(world, id) { return world.proposals && world.proposals.byId[id]; }
  function closeProposal(world, p, patch) {
    var np = assign({}, p, patch);
    putProposal(world, np);
    var open = world.proposals.open || [];
    if (open.indexOf(p.id) >= 0) world.proposals = assign({}, world.proposals, { open: open.filter(function (x) { return x !== p.id; }) });
    return np;
  }
  C.closeProposal = closeProposal;

  function entityById(world, id) {
    return (world.campaigns && world.campaigns.byId[id]) || (world.variants && world.variants.byId[id]) ||
      (world.segments && world.segments.byId[id]) || null;
  }
  C.entityById = entityById;

  function isStale(world, p) {
    var bv = p.baseVer || {};
    var ks = sortedKeys(bv);
    for (var i = 0; i < ks.length; i++) {
      var e = entityById(world, ks[i]);
      if (!e || e.ver !== bv[ks[i]]) return true;
    }
    return false;
  }
  C.isStale = isStale;

  function blockingFail(world, p) {
    if (!(MC.guardrails && typeof MC.guardrails.evaluate === 'function')) return null;
    var list = MC.guardrails.evaluate(world, p, agentDef(p.agentId)) || [];
    for (var i = 0; i < list.length; i++) if (list[i].blocking && !list[i].pass) return list[i];
    return null;
  }

  C.cooldownKey = function (p) {
    var t = p.target || {};
    return [p.kind, t.kind, t.id, t.channel].join('|');
  };

  function bumpStat(world, agentId, key) {
    var a = agentEnt(world, agentId);
    if (!a) return;
    var stats = assign({}, a.stats); stats[key] = (stats[key] || 0) + 1;
    putAgent(world, assign({}, a, { stats: stats }));
  }

  function targetEntity(p) { return p.target && p.target.id ? { kind: p.target.kind, id: p.target.id } : undefined; }

  function approveCheck(world, id) {
    var p = prop(world, id);
    if (!p || p.status !== 'pending') return 'Someone already decided on this change.';
    if (isStale(world, p)) return null;
    var bf = blockingFail(world, p);
    if (bf) return 'Blocked by guardrail: ' + bf.label;
    // A suggestion that builds on a content block retired since it was proposed can't apply; say which block.
    if (p.kind !== 'retire-block' && world.content && world.content.blocks) {
      var payloads = JSON.stringify((p.actions || []).map(function (a) { return a.payload || {}; })), byId = world.content.blocks.byId || {};
      var gone = Object.keys(byId).filter(function (bid) { return byId[bid] && byId[bid].retired && payloads.indexOf('"' + bid + '"') >= 0; })[0];
      if (gone) {
        var v = byId[gone].value, txt = typeof v === 'string' ? v : (v && (v.text || v.label || v.name)) || gone;
        return 'This suggestion uses “' + String(txt).slice(0, 60) + '”, which was retired after it was made.';
      }
    }
    if (!(MC.runtime && typeof MC.runtime.apply === 'function')) return 'The agent runtime isn’t available.';
    return null;
  }

  C.approveCheck = approveCheck;   // why a suggestion can't be approved right now, or null (the batch lists use it to say what they hold back)

  function approveOne(world, id, ctx) {
    var err = approveCheck(world, id);
    if (err) return err;
    var p = prop(world, id);
    if (isStale(world, p)) {
      closeProposal(world, p, { status: 'stale', reason: 'Out of date: the campaign changed after this was suggested.', decidedTick: ctx.tick });
      return null;
    }
    MC.runtime.apply(world, id, 'agent:' + p.agentId);
    var after = prop(world, id);
    if (after.status === 'stale') { closeProposal(world, after, { decidedTick: ctx.tick }); return null; }
    closeProposal(world, after, { status: 'applied', decidedTick: ctx.tick, reason: 'Approved', decidedBy: ctx.by || null, decisionNote: ctx.note || null });
    addFeed(world, { tick: ctx.tick, kind: 'approved', agentId: p.agentId, proposalId: id, entity: targetEntity(p), text: (ctx.by ? C.personaName(ctx.by) : 'You') + ' approved: ' + p.title, tone: 'good', by: ctx.by || undefined });
    return null;
  }

  C.define('proposal/approve', {
    by: ['user'],
    label: 'Approve',
    validate: function (world, p, ctx) {
      var e = roleErr(ctx, 'approve', 'approve changes'); if (e) return e;
      var x = prop(world, p.id);
      if (ctx.by && x && x.risk === 'high' && (x.signoffs || []).some(function (s) { return s.by === ctx.by; })) {
        return 'You already signed this off. A second approver has to be someone else. (Switching “Viewing as” to another person demonstrates the two-person rule; it isn’t real sign-in.)';
      }
      // Phase 7 N2: the approval rules (action x channel x threshold -> who approves) bind people, not agents (js/core/collab.js).
      if (ctx.user && ctx.by && MC.collab && MC.collab.approveGate) { var ge = MC.collab.approveGate(world, p.id, ctx.by); if (ge) return ge; }
      return approveCheck(world, p.id);
    },
    reduce: function (world, p, ctx) {
      var x = prop(world, p.id);
      // High-risk changes need two different people.
      if (ctx.by && x && x.risk === 'high' && !isStale(world, x)) {
        var so = (x.signoffs || []).concat([{ by: ctx.by, tick: ctx.tick, note: ctx.note || null }]);
        putProposal(world, assign({}, x, { signoffs: so }));
        if (so.length < 2) {
          addFeed(world, { tick: ctx.tick, kind: 'user', agentId: x.agentId, proposalId: x.id, entity: targetEntity(x), text: C.personaName(ctx.by) + ' signed off on “' + x.title + '”. It needs a second approver.', tone: 'neutral', by: ctx.by });
          return;
        }
      }
      return approveOne(world, p.id, ctx) || undefined;
    },
    // Undo of an approval is the proposal's own Undo (a high-risk first sign-off applies nothing, so there is nothing to undo yet).
    inverse: function (world, p) {
      var x = prop(world, p.id);
      return x && x.status === 'pending' && x.risk !== 'high' ? [{ type: 'proposal/undo', payload: { id: p.id } }] : [];
    },
    describe: function (world, p) {
      var x = prop(world, p.id);
      if (x && x.risk === 'high' && currentActor() && !(x.signoffs || []).length) return 'You signed off on: ' + x.title + '. It needs a second approver.';
      return 'You approved: ' + (x ? x.title : p.id);
    }
  });

  function manyOk(world, id, ctx) {
    var x = prop(world, id);
    if (ctx.by && x && x.risk === 'high') return false;   // high-risk changes are approved one at a time, by two people
    if (ctx.by && MC.collab && MC.collab.approveGate && MC.collab.approveGate(world, id, ctx.by)) return false;   // Phase 7 N2: approval rules
    return !approveCheck(world, id);
  }
  C.define('proposal/approveMany', {
    by: ['user'],
    label: 'Approve selected',
    validate: function (world, p, ctx) {
      var re = roleErr(ctx, 'approve', 'approve changes'); if (re) return re;
      if (!Array.isArray(p.ids) || !p.ids.length) return 'Nothing selected.';
      var first = null, high = 0;
      for (var i = 0; i < p.ids.length; i++) {
        if (manyOk(world, p.ids[i], ctx)) return null;
        var x = prop(world, p.ids[i]);
        if (ctx.by && x && x.risk === 'high') high++;
        else if (!first) first = approveCheck(world, p.ids[i]);
      }
      if (high && !first) return high === 1 ? 'That change is high risk. It needs two approvers, one at a time.' : 'Those changes are high risk. Each needs two approvers, one at a time.';
      return first || 'Nothing here can be approved right now.';
    },
    reduce: function (world, p, ctx) {
      var done = [], skipped = [];
      p.ids.forEach(function (id) {
        var x = prop(world, id), title = x ? x.title : id, why = null;
        if (!manyOk(world, id, ctx)) {
          why = ctx.by && x && x.risk === 'high' ? 'high risk changes need two approvers, one at a time' : (approveCheck(world, id) || 'your approval rules ask someone else');
          skipped.push({ id: id, title: title, why: why }); return;
        }
        var e = approveOne(world, id, ctx);
        if (e) skipped.push({ id: id, title: title, why: e }); else done.push(id);
      });
      if (skipped.length) {
        addFeed(world, { tick: ctx.tick, kind: 'user', text: 'Approved ' + done.length + ' of ' + p.ids.length + ' changes. ' + skipped.length + ' held back: ' + skipped.slice(0, 2).map(function (x) { return x.why; }).join('; ') + '.', tone: 'neutral', by: ctx.by || undefined });
      }
      // what really happened, for the caller to say: ids approved (each has its own Undo) and the ones held back, with the reason
      ctx.info = { approved: done.length, approvedIds: done, skipped: skipped.length, held: skipped };
    },
    inverse: function () { return []; },
    describe: function (world, p) {
      var a = currentActor(), n = 0, sk = 0;
      (p.ids || []).forEach(function (id) { if (manyOk(world, id, { by: a })) n++; else sk++; });
      return 'You approved ' + n + (n === 1 ? ' change' : ' changes') + (sk ? ' and skipped ' + sk : '');
    }
  });

  var REJECT_LABEL = { 'not-now': 'Not now', wrong: 'Not a good idea', other: 'Other' };
  C.define('proposal/reject', {
    by: ['user'],
    label: 'Dismiss',
    validate: function (world, p, ctx) {
      var re = roleErr(ctx, 'approve', 'dismiss changes'); if (re) return re;
      var x = prop(world, p.id);
      if (!x || x.status !== 'pending') return 'Someone already decided on this change.';
      if (!REJECT_LABEL[p.reason]) return 'Choose why you’re dismissing this.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var x = prop(world, p.id);
      closeProposal(world, x, { status: 'rejected', reason: 'Dismissed: ' + REJECT_LABEL[p.reason], dismissReason: p.reason, decidedTick: ctx.tick, decidedBy: ctx.by || null, decisionNote: ctx.note || null });
      var a = agentEnt(world, x.agentId);
      if (a) {
        var cd = assign({}, a.cooldowns);
        cd[C.cooldownKey(x)] = ctx.tick + (p.reason === 'wrong' ? 168 : 24);
        var stats = assign({}, a.stats); stats.rejected = (stats.rejected || 0) + 1;
        putAgent(world, assign({}, a, { cooldowns: cd, stats: stats }));
      }
      addFeed(world, { tick: ctx.tick, kind: 'rejected', agentId: x.agentId, proposalId: x.id, entity: targetEntity(x), text: (ctx.by ? C.personaName(ctx.by) : 'You') + ' dismissed: ' + x.title, tone: 'neutral', by: ctx.by || undefined });
    },
    inverse: function (world, p) { var x = prop(world, p.id); return x && x.status === 'pending' ? [{ type: 'proposal/reopen', payload: { id: p.id } }] : []; },
    describe: function (world, p) { var x = prop(world, p.id); return 'You dismissed: ' + (x ? x.title : p.id); }
  });

  // Undo of a dismissal: the suggestion is waiting again, and the agent may suggest it again without the wait the dismissal set.
  C.define('proposal/reopen', {
    by: ['user'],
    label: 'Bring a suggestion back',
    validate: function (world, p, ctx) {
      var re = roleErr(ctx, 'approve', 'bring back changes'); if (re) return re;
      var x = prop(world, p.id);
      if (!x) return 'That change no longer exists.';
      if (x.status !== 'rejected' || x.supersededBy) return x.status === 'pending' ? 'It is already waiting for a decision.' : 'It can’t come back: it is ' + x.status + '.';
      if (isStale(world, x)) return 'It can’t come back: the campaign changed after it was suggested.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var x = prop(world, p.id), np = assign({}, x);
      ['reason', 'dismissReason', 'decidedTick', 'decidedBy', 'decisionNote'].forEach(function (k) { delete np[k]; });
      np.status = 'pending';
      np.expiresTick = Math.max(isNum(x.expiresTick) ? x.expiresTick : 0, ctx.tick + 48);
      putProposal(world, np);
      var open = world.proposals.open || [];
      if (open.indexOf(p.id) < 0) world.proposals = assign({}, world.proposals, { open: open.concat([p.id]) });
      var a = agentEnt(world, x.agentId);
      if (a) {
        var cd = assign({}, a.cooldowns); delete cd[C.cooldownKey(x)];
        var stats = assign({}, a.stats); stats.rejected = Math.max(0, (stats.rejected || 0) - 1);
        putAgent(world, assign({}, a, { cooldowns: cd, stats: stats }));
      }
      addFeed(world, { tick: ctx.tick, kind: 'user', agentId: x.agentId, proposalId: x.id, entity: targetEntity(x), text: (ctx.by ? C.personaName(ctx.by) : 'You') + ' brought back: ' + x.title, tone: 'neutral', by: ctx.by || undefined });
    },
    inverse: function (world, p) { return [{ type: 'proposal/reject', payload: { id: p.id, reason: 'not-now' } }]; },
    describe: function (world, p) { var x = prop(world, p.id); return 'You brought back: ' + (x ? x.title : p.id); }
  });

  C.define('proposal/undo', {
    by: ['user'],
    label: 'Undo',
    validate: function (world, p, ctx) {
      var ue = roleErr(ctx, 'approve', 'undo changes'); if (ue) return ue;
      var x = prop(world, p.id);
      if (!x) return 'That change no longer exists.';
      if (x.status !== 'applied' && x.status !== 'auto') return 'Only applied changes can be undone.';
      if (ctx.by && x.risk === 'high' && (x.undoSignoffs || []).some(function (s) { return s.by === ctx.by; })) {
        return 'You already asked to undo this. A second person has to confirm it.';
      }
      if (MC.runtime && typeof MC.runtime.undoCheck === 'function') {
        var r = MC.runtime.undoCheck(world, p.id) || {};
        if (!r.ok) return r.reason || 'This change can’t be undone.';
      }
      if (!Array.isArray(x.inverse) || !x.inverse.length) return 'Nothing to undo for this change.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var x = prop(world, p.id);
      // High-risk changes need two different people to undo, like approving them.
      if (ctx.by && x.risk === 'high') {
        var uso = (x.undoSignoffs || []).concat([{ by: ctx.by, tick: ctx.tick }]);
        putProposal(world, assign({}, x, { undoSignoffs: uso }));
        if (uso.length < 2) {
          addFeed(world, { tick: ctx.tick, kind: 'user', agentId: x.agentId, proposalId: x.id, entity: targetEntity(x), text: C.personaName(ctx.by) + ' asked to undo “' + x.title + '”. It needs a second person.', tone: 'neutral', by: ctx.by });
          return;
        }
        x = prop(world, p.id);
      }
      var meta = { origin: 'agent:' + x.agentId, tick: ctx.tick };
      var done = [];
      for (var i = 0; i < x.inverse.length; i++) {
        var r = C.apply(world, x.inverse[i], meta);
        if (!r.ok) {
          for (var j = done.length - 1; j >= 0; j--) done[j].forEach(function (a) { C.apply(world, a, meta); });
          return 'Couldn’t undo: ' + r.error;
        }
        done.push(r.inverse || []);
      }
      // A suggestion you approved goes back to waiting for your decision if it can still apply (the things it touches exist, no guardrail
      // blocks it now); an agent's own change, or one that can't apply any more, is simply undone.
      var cur = prop(world, p.id), back = null;
      if (cur.status === 'applied') {
        var nb = {}, fine = true;
        sortedKeys(cur.baseVer || {}).forEach(function (k) { var e = entityById(world, k); if (!e) fine = false; else nb[k] = e.ver; });
        if (fine) {
          back = assign({}, cur, { status: 'pending', baseVer: nb, undoneTick: ctx.tick, expiresTick: Math.max(isNum(cur.expiresTick) ? cur.expiresTick : 0, ctx.tick + 48) });
          ['inverse', 'postVer', 'created', 'appliedTick', 'decidedTick', 'decidedBy', 'decisionNote', 'reason', 'undoSignoffs', 'signoffs', 'horizon'].forEach(function (k) { delete back[k]; });
          if (blockingFail(world, back)) back = null;
        }
      }
      if (back) {
        putProposal(world, back);
        var op0 = world.proposals.open || [];
        if (op0.indexOf(p.id) < 0) world.proposals = assign({}, world.proposals, { open: op0.concat([p.id]) });
      } else closeProposal(world, cur, { status: 'undone', undoneTick: ctx.tick });
      bumpStat(world, x.agentId, 'undone');
      addFeed(world, { tick: ctx.tick, kind: 'undone', agentId: x.agentId, proposalId: x.id, entity: targetEntity(x), text: (ctx.by ? C.personaName(ctx.by) : 'You') + ' undid: ' + x.title + (back ? '. It is waiting for your decision again.' : ''), tone: 'neutral', by: ctx.by || undefined });
    },
    inverse: function () { return []; },
    describe: function (world, p) { var x = prop(world, p.id); return 'You undid: ' + (x ? x.title : p.id); }
  });

  /* ================= guardrails & insights ================= */
  var LOCKED = { protectDrafts: 1, consent: 1 };
  function rng(label, v, lo, hi, int) {
    if (!isNum(v) || (int && !isInt(v))) return label + ' must be a ' + (int ? 'whole ' : '') + 'number.';
    if (v < lo || v > hi) return label + ' must be between ' + lo + ' and ' + hi + '.';
    return null;
  }
  function guardErr(p) {
    var g = p.patch;
    if (!isObj(g) || !Object.keys(g).length) return 'Nothing to change.';
    var ks = Object.keys(g), e, i;
    for (i = 0; i < ks.length; i++) {
      var k = ks[i], v = g[k];
      if (LOCKED[k]) return 'That guardrail is locked.';
      if (k === 'freqCap') {
        if (!isObj(v)) return 'Frequency caps need numbers per channel.';
        var cks = Object.keys(v);
        for (var j = 0; j < cks.length; j++) {
          if (CH().OWNED.indexOf(cks[j]) < 0) return 'Frequency caps apply to email, SMS and push.';
          e = rng(chLabel(cks[j]) + ' frequency cap', v[cks[j]], 1, 14, true); if (e) return e;
        }
      } else if (k === 'quiet') {
        if (!isObj(v)) return 'Quiet hours need a start and end.';
        if (v.channels !== undefined) return 'Quiet-hour channels are locked.';
        var qk = Object.keys(v);
        for (var q = 0; q < qk.length; q++) {
          if (qk[q] !== 'start' && qk[q] !== 'end') return 'Unknown quiet-hours field.';
          e = rng('Quiet hours ' + qk[q], v[qk[q]], 0, 23, true); if (e) return e;
        }
      } else if (k === 'maxShiftPct') { e = rng('Max change per run', v, 5, 50, false); if (e) return e; }
      else if (k === 'minSample') { e = rng('Minimum sample', v, 100, 5000, true); if (e) return e; }
      else if (k === 'maxDailySpend') { e = rng('Daily spend cap', v, 500, 10000, false); if (e) return e; }
      else if (k === 'holdoutPct') { e = rng('Control group', v, 0, 20, false); if (e) return e; }
      else if (k === 'claims') {
        if (!Array.isArray(v) || v.length > 60) return 'Up to 60 approved claims.';
        var seen = {};
        for (var cl = 0; cl < v.length; cl++) {
          var cc = v[cl];
          if (!isObj(cc)) return 'Each claim needs text and a source.';
          if (typeof cc.id !== 'string' || !cc.id.trim() || cc.id.length > 40) return 'Each claim needs an id of 1–40 characters.';
          if (seen[cc.id]) return 'Claim ids must be unique (' + cc.id + ').';
          seen[cc.id] = true;
          if (typeof cc.text !== 'string' || !cc.text.trim() || cc.text.length > 200) return 'Claim text needs 1–200 characters.';
          if (cc.source !== undefined && cc.source !== null && (typeof cc.source !== 'string' || cc.source.length > 200)) return 'A claim source is limited to 200 characters.';
          if (cc.match !== undefined) {
            if (!Array.isArray(cc.match) || cc.match.length > 12) return 'Up to 12 alternate phrasings per claim.';
            for (var m = 0; m < cc.match.length; m++) if (typeof cc.match[m] !== 'string' || !cc.match[m].trim() || cc.match[m].length > 80) return 'Alternate phrasings need 1–80 characters.';
          }
        }
      }
      else if (k === 'brand') {
        if (!isObj(v)) return 'Brand rules are incomplete.';
        var bk = Object.keys(v);
        for (var b = 0; b < bk.length; b++) {
          var bv = v[bk[b]];
          if (bk[b] === 'smsOptOut') return 'The SMS opt-out rule is locked.';
          if (bk[b] === 'banned') {
            if (!Array.isArray(bv) || bv.length > 30) return 'Up to 30 banned words.';
            for (var w = 0; w < bv.length; w++) if (typeof bv[w] !== 'string' || !bv[w].trim() || bv[w].length > 30) return 'Banned words need 1–30 characters.';
          } else if (bk[b] === 'maxSubject') { e = rng('Max subject length', bv, 30, 90, true); if (e) return e; }
          else if (bk[b] === 'maxGrade') { e = rng('Reading grade', bv, 4, 12, false); if (e) return e; }
          else if (bk[b] === 'noAllCaps') { if (typeof bv !== 'boolean') return 'All-caps rule must be on or off.'; }
          else return 'Unknown brand rule ' + bk[b] + '.';
        }
      } else return 'Unknown guardrail ' + k + '.';
    }
    return null;
  }

  C.define('guardrails/update', {
    by: ['user'],
    label: 'Save guardrails',
    entity: function () { return { kind: 'guardrails', id: 'guardrails' }; },
    validate: function (world, p, ctx) {
      var ge = roleErr(ctx, 'settings', 'change guardrails'); if (ge) return ge;
      return guardErr(p);
    },
    reduce: function (world, p, ctx) {
      var g = world.guardrails, d = p.patch;
      var ng = assign({}, g);
      if (d.freqCap) ng.freqCap = assign({}, g.freqCap, d.freqCap);
      if (d.quiet) ng.quiet = assign({}, g.quiet, d.quiet);
      ['maxShiftPct', 'minSample', 'maxDailySpend', 'holdoutPct'].forEach(function (k) { if (d[k] !== undefined) ng[k] = d[k]; });
      if (d.claims) ng.claims = U().clone(d.claims);
      if (d.brand) {
        var nb = assign({}, g.brand, d.brand);
        if (d.brand.banned) nb.banned = d.brand.banned.map(function (s) { return s.trim(); });
        ng.brand = nb;
      }
      ng.ver = (g.ver || 0) + 1; ng.updatedBy = ctx.origin; ng.updatedTick = ctx.tick;
      world.guardrails = ng;
    },
    inverse: function () { return []; },
    describe: function () { return 'You updated the guardrails'; }
  });

  C.define('insight/dismiss', {
    by: ['user'],
    label: 'Dismiss insight',
    validate: function (world, p) {
      var list = world.insights || [];
      for (var i = 0; i < list.length; i++) if (list[i].id === p.id) return list[i].dismissed ? 'Already dismissed.' : null;
      return 'That insight no longer exists.';
    },
    reduce: function (world, p) {
      world.insights = world.insights.map(function (x) { return x.id === p.id ? assign({}, x, { dismissed: true }) : x; });
    },
    inverse: function () { return []; },
    describe: function () { return 'You dismissed an insight'; }
  });
  /* ================= reversibility: "can I undo this?" before you approve (Phase 1, Lane C) =================
     Read-only metadata, no state. Every proposal and every goal decision shows one of three levels before it is approved:
       undo        "Can be undone."                       Undo restores the previous value; nothing goes out because of it.
       until-send  "Can be undone until the first send."  A draft or a scheduled change: nothing has gone out yet.
       final       "Can't be undone: messages go out to about N people."  The change adds recipients or content to a campaign
                   that is already sending. Undo still stops later sends; what was delivered can't be recalled.
     UNDO_TABLE maps each catalog action to [effect, what Undo restores]. effect is one of:
       setting  changes a value on a campaign (budget, split, time, dates): always undoable, sent messages stay sent
       hold     reduces sends (rest people, pause a variant or channel): always undoable
       create   makes a new thing (segment, blocks, messages, campaign draft): Undo removes it
       content  edits or retires content: Undo restores the earlier version
       reach    adds recipients or live content (include an audience, go live, publish, new live variant)
                -> "final" when the campaign is live, "until-send" while it is a draft or scheduled
     The runtime's undoCheck still decides, after approval, whether Undo is possible (nothing changed it again). */
  var UNDO_TABLE = {
    'campaign/create': ['create', 'removes the draft'],
    'campaign/remove': ['setting', 'restores the draft'],
    'campaign/update': ['setting', 'restores the previous details'],
    'campaign/setStatus': ['reach', 'restores the previous status'],
    'campaign/setSegment': ['setting', 'restores the previous audience'],
    'campaign/setJourney': ['setting', 'restores the previous journey'],
    'campaign/setAlloc': ['setting', 'restores the previous traffic split'],
    'campaign/setSendHour': ['setting', 'restores the previous send time'],
    'campaign/setBudget': ['setting', 'restores the previous budget'],
    'campaign/setEnd': ['setting', 'restores the previous end date'],
    'campaign/suppress': ['hold', 'brings the excluded audience back'],
    'campaign/include': ['reach', 'removes the added audience'],
    'campaign/setChannelPaused': ['hold', 'puts the channel back as it was'],
    'campaign/dropChannel': ['setting', 'brings the channel and its budget back'],
    'campaign/applyPlan': ['setting', 'restores the previous plan'],
    'campaign/setProgram': ['setting', 'restores the previous program settings'],
    'variant/create': ['reach', 'removes the new variant'],
    'variant/update': ['setting', 'restores the previous wording'],
    'variant/setStatus': ['reach', 'restores the previous status'],
    'variant/setReview': ['setting', 'restores the previous review status'],
    'segment/create': ['create', 'removes the new segment'],
    'segment/update': ['setting', 'restores the previous rule'],
    'segment/remove': ['setting', 'brings the segment back'],
    'profiles/suppress': ['hold', 'lets those people be messaged again'],
    'profiles/release': ['reach', 'rests them again'],
    'block/create': ['create', 'removes the new blocks'],
    'block/update': ['content', 'restores the previous wording'],
    'block/archive': ['content', 'brings the block back'],
    'block/retire': ['content', 'brings the block back'],
    'message/create': ['create', 'removes the new message'],
    'message/update': ['content', 'restores the previous message'],
    'message/setSlot': ['content', 'puts it back in the messages that used it'],
    'message/setOverride': ['content', 'restores the previous wording'],
    'message/publish': ['reach', 'takes the new message off traffic']
  };
  C.UNDO_TABLE = UNDO_TABLE;
  var UNDO_LABEL = { 'undo': 'Can be undone', 'until-send': 'Can be undone until the first send', 'final': 'Can’t be undone' };
  C.UNDO_LABEL = UNDO_LABEL;
  var UNDO_RANK = { 'undo': 0, 'until-send': 1, 'final': 2 };

  function rvNum(n) { return Math.round(n).toLocaleString('en-US'); }
  function rvSegCount(world, id) {
    var s = id && world.segments && world.segments.byId && world.segments.byId[id];
    return s && isFinite(s.count) ? s.count : 0;
  }
  function rvAudience(world, c) {
    if (!c) return 0;
    var n = rvSegCount(world, c.segmentId);
    (c.include || []).forEach(function (id) { n += rvSegCount(world, id); });
    return n;
  }
  function rvCampaignOf(world, a, fallbackId) {
    var pl = (a && a.payload) || {}, id = null, vs = world.variants && world.variants.byId;
    if (a && /^campaign\//.test(a.type) && a.type !== 'campaign/create') id = pl.id || a.id;
    else if (pl.campaignId) id = pl.campaignId;
    else if (pl.variant && pl.variant.campaignId) id = pl.variant.campaignId;
    else if (a && /^variant\//.test(a.type) && vs && vs[pl.id]) id = vs[pl.id].campaignId;
    else if (a && a.type === 'profiles/suppress') id = pl.campaignId;
    id = id || fallbackId;
    return id && world.campaigns && world.campaigns.byId ? (world.campaigns.byId[id] || null) : null;
  }
  // How many people a "reach" action newly reaches (approximate: audience size, not consent-filtered).
  function rvReach(world, a, c, siblings) {
    var pl = a.payload || {}, share = typeof pl.share === 'number' ? (pl.share > 1 ? pl.share / 100 : pl.share) : 1;
    if (a.type === 'campaign/include') {
      var sid = pl.segmentId, n = rvSegCount(world, sid);
      if (!n) {
        siblings.forEach(function (o) {
          if (o.type === 'segment/create' && o.payload && o.payload.segment && o.payload.segment.rule) n = Math.max(n, countRule(world, o.payload.segment.rule));
        });
      }
      return n;
    }
    return Math.round(rvAudience(world, c) * (share > 0 && share <= 1 ? share : 1));
  }
  function rvEffect(a) {
    var row = UNDO_TABLE[a.type];
    if (!row) return null;
    var e = row[0], pl = a.payload || {};
    if (a.type === 'variant/setStatus' && pl.status && pl.status !== 'live') e = 'hold';
    if (a.type === 'campaign/setStatus' && pl.status && ['live', 'scheduled'].indexOf(pl.status) < 0) e = 'hold';
    if (a.type === 'campaign/include' && pl.on === false) e = 'hold';
    return e;
  }
  function rvRestores(actions, diff) {
    if (diff && diff.length === 1 && diff[0].before && diff[0].before !== '—') {
      return 'puts ' + String(diff[0].label || 'it').toLowerCase() + ' back to ' + diff[0].before;
    }
    var seen = {}, out = [], rest = 0;
    actions.forEach(function (a) {
      var row = UNDO_TABLE[a.type]; if (!row) return;
      if (a.type === 'profiles/suppress' && a.payload && a.payload.idx && a.payload.idx.length) { rest += a.payload.idx.length; return; }
      var t = row[1];
      if (!seen[t]) { seen[t] = 1; out.push(t); }
    });
    if (rest) out.unshift('lets ' + rvNum(rest) + ' ' + (rest === 1 ? 'person' : 'people') + ' be messaged again');
    return out.length ? out.slice(0, 3).join(' and ') : 'restores what it changed';
  }
  function rvAssemble(level, detail, recipients, extra) {
    var label = UNDO_LABEL[level], text, after;
    if (level === 'final') {
      label = recipients ? 'Can’t be undone: messages go out to about ' + rvNum(recipients) + ' people' : 'Can’t be undone: messages go out as soon as it is approved';
      text = label + '. ' + detail;
      after = 'Messages already sent can’t be recalled. Undo stops later sends.';
    } else if (level === 'until-send') {
      text = label + '. ' + detail;
      after = 'Undo it from here until the first send.';
    } else {
      text = label + '. ' + detail;
      after = 'To undo, press Undo. ' + detail;
    }
    return Object.assign({ level: level, label: label, detail: detail, text: text, after: after, recipients: recipients || 0 }, extra || {});
  }
  function cap1(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  // reversibility(world, proposal) -> { level, label, detail, text, after, recipients }
  C.reversibility = function (world, p) {
    var acts = (p && p.actions) || [], level = 'undo', recipients = 0, live = false, sent = false, draftish = false;
    var fb = p && p.target && p.target.kind === 'campaign' ? p.target.id : null;
    acts.forEach(function (a) {
      var eff = rvEffect(a), c = rvCampaignOf(world, a, fb), st = c ? c.status : null, lv = 'undo';
      if (!eff) return;
      if (eff === 'reach') {
        if (st === 'live') { lv = 'final'; recipients += rvReach(world, a, c, acts); live = true; }
        else lv = 'until-send';
      } else if (a.type === 'campaign/create') { lv = 'until-send'; draftish = true; }
      else if (st === 'live' && eff === 'setting') sent = true;
      if (UNDO_RANK[lv] > UNDO_RANK[level]) level = lv;
    });
    var restores = rvRestores(acts, p && p.diff);
    var detail;
    if (level === 'final') {
      detail = 'Undo stops later sends; anything already delivered stays delivered.';
    } else if (level === 'until-send') {
      detail = draftish ? 'It makes a draft only; nothing sends until you schedule it.' : 'Nothing has gone out yet. Undo ' + restores + '.';
    } else {
      detail = 'Undo ' + restores + '.' + (sent ? ' Messages already sent stay sent.' : '');
    }
    if (p && p.risk === 'high') detail += ' Undoing a high-risk change needs a second person to confirm.';
    return rvAssemble(level, detail, level === 'final' ? recipients : 0, { live: live });
  };

  // askReversibility(world, mission, ask) -> same shape, for a goal decision (mission ask), judged by the answer that moves forward.
  C.askReversibility = function (world, m, ask) {
    var kind = (ask && ask.kind) || 'info', d = (m && m.data) || {}, fix = (ask && ask.fix) || {}, ov = fix.overrides || {};
    var c = world && world.campaigns && d.campaignId ? world.campaigns.byId[d.campaignId] : null;
    var money = function (n) { return '$' + rvNum(n); };
    if (kind === 'launch') {
      var n = c ? rvAudience(world, c) : 0;
      return rvAssemble('until-send', 'Nothing sends until you schedule it in Campaigns' + (n ? '; scheduling reaches about ' + rvNum(n) + ' people, and those messages can’t be recalled' : '') + '.', 0);
    }
    if (kind === 'guardrail') {
      var what = ov.budget ? 'lowers the draft’s budget to ' + money(ov.budget) : ov.leadChannel ? 'leads with ' + ov.leadChannel : ov.widen ? 'widens the audience to the best-scoring one' : fix.ignore ? 'continues past the flagged check, which must still pass before it can be scheduled' : 'adjusts the draft';
      return rvAssemble('until-send', cap1(what) + '. It changes the draft only; nothing sends until you schedule it. “Stop here” pauses the goal and you can resume it.', 0);
    }
    if (kind === 'offer') return rvAssemble('until-send', 'The offer is set on the draft messages only; nothing sends until you schedule the campaign.', 0);
    if (kind === 'extend') {
      return rvAssemble('undo', 'Undo restores the previous end date in the campaign. Messages sent on the extra days stay sent.', 0);
    }
    if (kind === 'replan') return rvAssemble('undo', 'Each choice is logged. A new budget or offer is an ordinary edit on the campaign that Undo restores, and a new target is changed again by steering the goal. Messages already sent stay sent.', 0);
    if (kind === 'behind') return rvAssemble('undo', 'Nothing changes by itself; raising the budget is a separate edit you can set back in the campaign.', 0);
    if (kind === 'goal-template') return rvAssemble('undo', 'It rebuilds the plan only. Nothing sends; steer the goal to change the type again.', 0);
    if (kind === 'goal-field') return rvAssemble('undo', 'It sets the ' + (ask.field === 'deadline' ? 'deadline' : 'target') + ' on the goal only. Nothing sends; steer the goal to change it.', 0);
    return rvAssemble('undo', 'Nothing sends because of this answer.', 0);
  };

  /* ================= missions (docs/AGENTIC.md) =================
     State lives in world.missions {byId, order}. Logic is in MC.missions (js/core/missions.js) and MC.lead; these are the
     typed, validated entry points. User actions are logged and replayed; the engine applies the same actions with origin
     'mission' as deterministic consequences of ticks. */
  function missionsLib() { return MC.missions; }
  function missionAction(name, label, byList, describe, inverse) {
    C.define('mission/' + name, {
      by: byList,
      label: label,
      entity: function (p, created) { return feedEntity('mission', (created && created[0]) || p.id); },
      validate: function (world, p, ctx) { var M = missionsLib(); return M ? M.validate(name, world, p || {}, ctx) : 'Missions aren’t available.'; },
      reduce: function (world, p, ctx) { return missionsLib().reduce(name, world, p, ctx); },
      inverse: inverse || function () { return []; },
      describe: describe
    });
  }
  function missionOf(world, id) { return world && world.missions && world.missions.byId ? world.missions.byId[id] : null; }
  missionAction('create', 'Start a mission', ['user'], function (world, p) { return 'You started a mission: ' + String(p.goalText || '').slice(0, 80); });
  missionAction('step', 'Update a mission step', ['user', 'mission'], function () { return 'A mission step changed'; });
  missionAction('ask', 'Ask the marketer', ['user', 'mission'], function () { return 'A mission asked a question'; });
  /* Answering a goal question can be taken back: the inverse puts the question back to open and the goal back as it was (see mission/unanswer in
     js/core/missions.js), as long as nothing irreversible followed. */
  missionAction('answer', 'Answer a mission question', ['user'], function () { return 'You answered a mission question'; }, function (world, p) {
    var m = missionOf(world, p && p.id), a = m && (m.asks || []).filter(function (x) { return x.id === p.askId; })[0];
    return a && a.status === 'open' ? [{ type: 'mission/unanswer', payload: { id: p.id, askId: p.askId } }] : [];
  });
  missionAction('unanswer', 'Take back an answer', ['user'], function () { return 'You took back an answer to a mission question'; });
  missionAction('steer', 'Steer a mission', ['user'], function (world, p) { return 'You steered a mission: ' + String(p.text || '').slice(0, 80); });
  // Pause and resume are reversible: the inverse sets the status the goal had (a goal that was waiting on a question goes back to waiting).
  missionAction('setStatus', 'Change mission status', ['user', 'mission'], function (world, p) { return 'You changed a mission to ' + p.status; }, function (world, p) {
    var m = missionOf(world, p && p.id);
    if (!m || m.status === p.status || m.status === 'stopped' || p.status === 'stopped') return [];
    return [{ type: 'mission/setStatus', payload: { id: p.id, status: m.status === 'paused' ? 'paused' : 'running' } }];
  });
  // The work pulse (docs/AGENTIC.md "Execution"): one step of mission work, logged so replay reproduces it exactly. Payload is empty;
  // the tick is the log stamp. It does not move the world clock.
  /* P7B-W1: goals with depth. Plan editing (Lead re-checks), milestones, sub-goal and dependency links, goal-level tests, the post-mortem. */
  missionAction('plan', 'Edit a goal’s plan', ['user'], function (world, p) { return 'You edited a goal’s plan (' + p.op + ')'; });
  missionAction('milestone', 'Change a goal’s milestones', ['user'], function () { return 'You changed a goal’s milestones'; });
  missionAction('link', 'Link goals', ['user'], function () { return 'You changed how goals link'; });
  missionAction('test', 'Add a test to a goal', ['user'], function () { return 'You changed a goal’s tests'; });
  missionAction('postmortem', 'Write a goal post-mortem', ['user', 'mission'], function () { return 'The Planner wrote a post-mortem'; });
  missionAction('work', 'Run mission work', ['user'], function () { return 'Missions did a round of work'; });
  /* ================= Phase 1 lane B: autonomy policy and Stop everything =================
     policy/set {scope: 'workspace' | goalId, key, value}: what agents may do without asking (see MC.guardrails.POLICY_KEYS).
     A goal value of null clears that goal's override so it follows the workspace again.
     workspace/freeze {on, reason}: Stop everything / Resume. Needs the approve permission. */
  function GR() { return MC.guardrails; }
  C.define('policy/set', {
    by: ['user'],
    label: 'Set what agents may do without asking',
    entity: function (p) { return p.scope && p.scope !== 'workspace' ? feedEntity('mission', p.scope) : undefined; },
    validate: function (world, p, ctx) {
      var ws = !p || p.scope === 'workspace';
      var re = ws ? roleErr(ctx, 'settings', 'change the workspace policy') : roleErr(ctx, 'approve', 'change what agents may do'); if (re) return re;
      if (!ws && !(world.missions && world.missions.byId[p.scope])) return 'That goal no longer exists.';
      var k = GR().policyKey(p.key);
      if (!k) return 'Unknown setting ' + p.key + '.';
      if (p.value === null) return ws ? 'The workspace default needs a value.' : null;
      if (k.kind === 'bool') return typeof p.value === 'boolean' ? null : 'Choose yes or ask first.';
      return isInt(p.value) && p.value >= 0 && p.value <= 100000 ? null : 'Daily spend must be a whole dollar amount from 0 to 100,000.';
    },
    reduce: function (world, p, ctx) {
      var P = world.policy || { workspace: {}, goals: {} };
      var ws = p.scope === 'workspace';
      var cur = assign({}, ws ? P.workspace : (P.goals || {})[p.scope]);
      if (p.value === null) { delete cur[p.key]; delete cur[p.key + 'Level']; }
      else {
        cur[p.key] = p.value;
        // Phase 7 N3: the old toggle and the autonomy dial are one state. Keep an explicit level only while it still agrees with the value.
        var lv = cur[p.key + 'Level'], on = typeof p.value === 'boolean' ? p.value : p.value > 0;
        if (lv && (lv === 'off' ? on : (GR().LEVEL_RANK[lv] >= 2) !== on)) delete cur[p.key + 'Level'];
      }
      var goals = assign({}, P.goals);
      if (!ws) { if (Object.keys(cur).length) goals[p.scope] = cur; else delete goals[p.scope]; }
      world.policy = { workspace: ws ? cur : assign({}, P.workspace), goals: goals, ver: (P.ver || 0) + 1, updatedBy: ctx.origin, updatedTick: ctx.tick };
    },
    inverse: function () { return []; },
    describe: function (world, p) {
      var k = GR().policyKey(p.key), where = p.scope === 'workspace' ? 'the workspace' : 'this goal';
      if (p.value === null) return 'You set ' + where + ' back to the workspace default for “' + (k ? k.label : p.key) + '”';
      if (k && k.kind === 'money') return 'You set agents to spend up to ' + MC.fmt.money(p.value) + ' a day without asking on ' + where;
      return 'You ' + (p.value ? 'let agents' : 'asked agents to ask before they') + ' ' + (k ? k.plain.charAt(0).toLowerCase() + k.plain.slice(1) : p.key) + (p.value ? ' without asking' : '') + ' on ' + where;
    }
  });

  C.define('workspace/freeze', {
    by: ['user'],
    label: 'Stop or resume everything',
    entity: function () { return undefined; },
    validate: function (world, p, ctx) {
      var re = roleErr(ctx, 'approve', 'stop or resume everything'); if (re) return re;
      if (!p || typeof p.on !== 'boolean') return 'Say whether to stop or resume.';
      var on = GR().frozen(world);
      if (p.on && on) return 'Everything is already stopped.';
      if (!p.on && !on) return 'Nothing is stopped.';
      if (p.reason !== undefined && p.reason !== null && (typeof p.reason !== 'string' || p.reason.length > 200)) return 'Keep the reason under 200 characters.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var f = world.freeze || {};
      if (p.on) {
        world.freeze = { on: true, since: ctx.tick, reason: cleanNote(p.reason) || '', by: ctx.by || null, last: f.last || null };
        return;
      }
      // Resume: nothing missed is replayed silently. Sends and mission steps carry on from now; suggestions held while stopped go back
      // to the review queue, and what was held is recorded on freeze.last so the app can list it.
      var sum = GR().freezeSummary(world), held = GR().heldProposals(world);
      held.forEach(function (id) {
        var x = prop(world, id);
        if (x) putProposal(world, assign({}, x, { held: false, expiresTick: ctx.tick + 48, reason: 'Held while everything was stopped. Review it now.' }));
      });
      world.freeze = { on: false, since: null, reason: '', by: null,
        last: { from: f.since, to: ctx.tick, reason: f.reason || '', by: f.by || null, resumedBy: ctx.by || null, released: { sends: sum.sends, steps: sum.steps, proposals: held.length } } };
    },
    inverse: function () { return []; },
    describe: function (world, p) { return p.on ? 'You stopped everything' + (cleanNote(p.reason) ? ': ' + cleanNote(p.reason) : '') : 'You resumed everything'; }
  });
  /* ================= L3 (Phase 3): daily caps, quiet-hour zones, saved lists =================
     caps/update       {patch:{marketing?, lifecycle?, tz?}}      workspace daily caps (0 = no cap) and where quiet hours are read
     campaign/setCap   {id, cap: {perDay:n} | {exempt:true} | null}   per-campaign override of the daily cap
     segment/createStatic {name, source:'rule'|'csv', rule? | ids?, label?, rows?}   a saved (static) list: a snapshot of who matched. */
  C.define('caps/update', {
    by: ['user'],
    label: 'Save message caps',
    entity: function () { return { kind: 'guardrails', id: 'guardrails' }; },
    validate: function (world, p, ctx) {
      var ge = roleErr(ctx, 'settings', 'change message caps'); if (ge) return ge;
      var d = p && p.patch;
      if (!isObj(d) || !Object.keys(d).length) return 'Nothing to change.';
      var ks = Object.keys(d), e;
      for (var i = 0; i < ks.length; i++) {
        var k = ks[i];
        if (k === 'marketing' || k === 'lifecycle') { e = rng(k === 'marketing' ? 'Marketing daily cap' : 'Lifecycle daily cap', d[k], 0, 10, true); if (e) return e; }
        else if (k === 'tz') { if (d.tz !== 'recipient' && d.tz !== 'workspace') return 'Quiet hours follow the recipient’s time zone or the workspace’s.'; }
        else if (k === 'rules') { e = GR().capRulesErr(d.rules); if (e) return e; }   // Phase 7 N5: rolling-window rules by channel and message type
        else return 'Unknown cap setting ' + k + '.';
      }
      return null;
    },
    reduce: function (world, p, ctx) {
      var g = world.guardrails, ng = assign({}, g);
      ng.caps = assign({}, g.caps, U().clone(p.patch));
      ng.ver = (g.ver || 0) + 1; ng.updatedBy = ctx.origin; ng.updatedTick = ctx.tick;
      world.guardrails = ng;
    },
    inverse: function (world, p) {
      var c = (world.guardrails && world.guardrails.caps) || {}, back = {};
      Object.keys(p.patch || {}).forEach(function (k) { back[k] = c[k] !== undefined ? c[k] : (GR().CAPS_DEFAULTS || {})[k]; });
      return Object.keys(back).length ? [{ type: 'caps/update', payload: { patch: back } }] : [];
    },
    describe: function (world, p) {
      var d = p.patch || {}, bits = [];
      if (d.marketing !== undefined) bits.push(d.marketing ? 'marketing: ' + d.marketing + ' a day' : 'no marketing daily cap');
      if (d.lifecycle !== undefined) bits.push(d.lifecycle ? 'lifecycle: ' + d.lifecycle + ' a day' : 'no lifecycle daily cap');
      if (d.tz !== undefined) bits.push('quiet hours in ' + (d.tz === 'recipient' ? 'each person’s time zone' : 'the workspace time zone'));
      if (d.rules !== undefined) bits.push(d.rules.length ? d.rules.length + ' cap rule' + (d.rules.length === 1 ? '' : 's') : 'no cap rules');
      return 'You updated message caps' + (bits.length ? ' (' + bits.join(', ') + ')' : '');
    }
  });

  C.define('campaign/setCap', {
    by: ['user'],
    label: 'Set campaign cap',
    entity: function (p) { return feedEntity('campaign', p.id); },
    validate: function (world, p, ctx) {
      var e = campErr(world, p.id, ctx); if (e) return e;
      if (p.cap === null) return null;
      if (!isObj(p.cap)) return 'Say how many messages a day, or exempt the campaign.';
      if (p.cap.transactional !== undefined) return p.cap.transactional === true ? null : 'Transactional must be on.';   // Phase 7 N5: an order or shipping message, explicitly never held back
      if (p.cap.exempt !== undefined) return p.cap.exempt !== true ? 'Exempt must be on.' : (typeof p.cap.reason === 'string' && p.cap.reason.trim().length >= 5 ? null : 'Exempting a campaign from caps needs a reason (at least a few words); it is recorded with who chose it.');   /* P8-F: CMP-4 */
      return rng('Daily cap', p.cap.perDay, 0, 10, true);
    },
    reduce: function (world, p, ctx) {
      var c = camp(world, p.id), patch = {};
      patch.cap = p.cap === null ? undefined : U().clone(p.cap);
      var nc = stamp(c, ctx, patch);
      if (p.cap === null) delete nc.cap;
      putCampaign(world, nc);
    },
    inverse: function (world, p) {
      var c = camp(world, p.id);
      return c ? [{ type: 'campaign/setCap', payload: { id: p.id, cap: c.cap ? U().clone(c.cap) : null } }] : [];
    },
    describe: function (world, p) {
      return 'You ' + (p.cap === null ? 'cleared the daily cap on' : (p.cap.transactional ? 'marked as order or shipping (never held back by caps)' : p.cap.exempt ? 'exempted (' + String(p.cap.reason || '').trim() + ')' : 'set a daily cap of ' + p.cap.perDay + ' on')) + ' “' + cname(world, p.id) + '”';
    }
  });

  /* ================= links, landing pages and link rules (Phase 4, lane C) =================
     Landing pages live in world.content.pages (js/core/landing.js); the link rules (UTM naming, store address) in world.content.linkConvention
     (js/core/links.js). Pages are plain text and https links only, because the backend renders a published page for the public from the
     snapshot in landing/publish (server/src/pages.js, GET /p/:ws/:slug). Publishing and unpublishing carry the page address (slug) so the
     backend can find the latest state of an address in the action log.
     landing/create {page:{title, slug?, messageId?, campaignId?, blocks}} | landing/update {id, patch:{title?, slug?, messageId?, campaignId?}} | landing/setBlocks {id, blocks}
     landing/publish {id, slug, snapshot:{title, blocks}} | landing/unpublish {id, slug} | landing/remove {id} | links/setConvention {patch:{campaign?, content?, domain?}} */
  function LD() { return MC.landing; }
  function LK() { return MC.links; }
  function pg(world, id) { return LD().page(world, id); }
  function pgName(world, id) { var x = pg(world, id); return x ? x.title : id; }
  function putPages(world, slice) { world.content = assign({}, cslice(world), { pages: slice }); }
  function putPage(world, page) {
    var s = LD().slice(world), byId = assign({}, s.byId);
    byId[page.id] = page;
    putPages(world, { byId: byId, order: s.order.indexOf(page.id) < 0 ? s.order.concat([page.id]) : s.order });
  }
  function pageTexts(blocks) {
    var out = [];
    (blocks || []).forEach(function (b) {
      ['headline', 'sub', 'title', 'text', 'code', 'ends'].forEach(function (k) { if (typeof b[k] === 'string') out.push(b[k]); });
      if (b.cta && b.cta.label) out.push(b.cta.label);
      (b.items || []).forEach(function (it) { ['name', 'q', 'a'].forEach(function (k) { if (typeof it[k] === 'string') out.push(it[k]); }); });
    });
    return out;
  }
  // The brand's banned words apply to public pages as they do to messages.
  function bannedWord(world, blocks) {
    var banned = (world.guardrails && world.guardrails.brand && world.guardrails.brand.banned) || [], text = pageTexts(blocks).join(' \n ').toLowerCase();
    for (var i = 0; i < banned.length; i++) if (banned[i] && text.indexOf(String(banned[i]).toLowerCase()) >= 0) return banned[i];
    return null;
  }
  function pageMsgErr(world, id) {
    if (id === null || id === undefined) return null;
    return typeof id === 'string' && KC().message(world, id) ? null : 'Pick a message that exists.';
  }
  function pageCampErr(world, id) {
    if (id === null || id === undefined) return null;
    return typeof id === 'string' && camp(world, id) ? null : 'Pick a campaign that exists.';
  }
  function pubPayload(page) { return { id: page.id, slug: page.slug, snapshot: { title: page.published.title, blocks: U().clone(page.published.blocks) } }; }

  C.define('landing/create', {
    by: ['user', 'agent:*'],
    label: 'Add landing page',
    validate: function (world, p, ctx) {
      var e = roleErr(ctx, 'copy', 'edit landing pages'); if (e) return e;
      if (!isObj(p) || !isObj(p.page)) return 'Missing page.';
      if (p.restoreId !== undefined) {
        if (typeof p.restoreId !== 'string' || pg(world, p.restoreId)) return 'That page already exists.';
        var r = p.page, lim = LD().slugError(world, r.slug, null);
        return lim || LD().blocksError(r.blocks);
      }
      e = LD().titleError(p.page.title); if (e) return e;
      e = LD().blocksError(p.page.blocks); if (e) return e;
      if (p.page.slug !== undefined && p.page.slug !== null && p.page.slug !== '') { e = LD().slugError(world, p.page.slug, null); if (e) return e; }
      return pageMsgErr(world, p.page.messageId === undefined ? null : p.page.messageId) || pageCampErr(world, p.page.campaignId === undefined ? null : p.page.campaignId);
    },
    reduce: function (world, p, ctx) {
      var src = p.page, restore = typeof p.restoreId === 'string', id = restore ? p.restoreId : 'lp-' + nextSeq(world);
      ctx.created.push(id);
      if (restore) { putPage(world, assign({}, U().clone(src), { id: id })); return; }
      var title = src.title.replace(/\s+/g, ' ').trim(), blocks = LD().normalize(src.blocks).blocks;
      putPage(world, { id: id, slug: src.slug ? src.slug : LD().uniqueSlug(world, title), title: title, messageId: src.messageId || null, campaignId: src.campaignId || null, blocks: blocks,
        ver: 1, published: null, author: actorOf(ctx), createdTick: ctx.tick, updatedBy: ctx.origin, updatedTick: ctx.tick });
    },
    inverse: function () { return [{ type: 'landing/remove', payload: { id: '$created:0' } }]; },
    describe: function (world, p) { return 'You added the landing page “' + ((p.page && p.page.title) || '') + '”'; }
  });

  C.define('landing/update', {
    by: ['user'],
    label: 'Edit landing page',
    validate: function (world, p, ctx) {
      var e = roleErr(ctx, 'copy', 'edit landing pages'); if (e) return e;
      var x = isObj(p) && pg(world, p.id);
      if (!x) return 'That page no longer exists.';
      var pt = p.patch;
      if (!isObj(pt) || !sortedKeys(pt).length) return 'Nothing to change.';
      var ks = sortedKeys(pt);
      for (var i = 0; i < ks.length; i++) if (['title', 'slug', 'messageId', 'campaignId'].indexOf(ks[i]) < 0) return 'Field ' + ks[i] + ' can’t be edited here.';
      if (pt.title !== undefined && (e = LD().titleError(pt.title))) return e;
      if (pt.slug !== undefined) {
        if (x.published && pt.slug !== x.slug) return 'Unpublish the page first to change its address.';
        if ((e = LD().slugError(world, pt.slug, x.id))) return e;
      }
      if (pt.messageId !== undefined && (e = pageMsgErr(world, pt.messageId))) return e;
      if (pt.campaignId !== undefined && (e = pageCampErr(world, pt.campaignId))) return e;
      return null;
    },
    reduce: function (world, p, ctx) {
      var x = pg(world, p.id), pt = p.patch, patch = {};
      if (pt.title !== undefined) patch.title = pt.title.replace(/\s+/g, ' ').trim();
      if (pt.slug !== undefined) patch.slug = pt.slug;
      if (pt.messageId !== undefined) patch.messageId = pt.messageId;
      if (pt.campaignId !== undefined) patch.campaignId = pt.campaignId;
      putPage(world, stamp(x, ctx, patch));
    },
    inverse: function (world, p) {
      var x = pg(world, p.id), pt = p.patch;
      if (!x || !isObj(pt)) return [];
      var prior = {};
      ['title', 'slug', 'messageId', 'campaignId'].forEach(function (k) { if (pt[k] !== undefined) prior[k] = x[k] === undefined ? null : x[k]; });
      return [{ type: 'landing/update', payload: { id: p.id, patch: prior } }];
    },
    describe: function (world, p) { return 'You edited the landing page “' + pgName(world, p.id) + '”'; }
  });

  C.define('landing/setBlocks', {
    by: ['user', 'agent:*'],
    label: 'Change landing page blocks',
    validate: function (world, p, ctx) {
      var e = roleErr(ctx, 'copy', 'edit landing pages'); if (e) return e;
      var x = isObj(p) && pg(world, p.id);
      if (!x) return 'That page no longer exists.';
      e = LD().blocksError(p.blocks); if (e) return e;
      if (JSON.stringify(LD().normalize(p.blocks).blocks) === JSON.stringify(x.blocks)) return 'Nothing changed.';
      return null;
    },
    reduce: function (world, p, ctx) { putPage(world, stamp(pg(world, p.id), ctx, { blocks: LD().normalize(p.blocks).blocks })); },
    inverse: function (world, p) { var x = pg(world, p.id); return x ? [{ type: 'landing/setBlocks', payload: { id: p.id, blocks: U().clone(x.blocks) } }] : []; },
    describe: function (world, p) { return 'You changed the content of the landing page “' + pgName(world, p.id) + '”'; }
  });

  C.define('landing/publish', {
    by: ['user'],
    label: 'Publish landing page',
    validate: function (world, p, ctx) {
      var e = roleErr(ctx, 'approve', 'publish pages'); if (e) return e;
      var x = isObj(p) && pg(world, p.id);
      if (!x) return 'That page no longer exists.';
      if (p.slug !== x.slug) return 'The address changed. Try again.';
      if (!isObj(p.snapshot)) return 'Missing page content.';
      e = LD().publishError(p.snapshot.title, p.snapshot.blocks); if (e) return e;
      var bad = bannedWord(world, p.snapshot.blocks);
      if (bad) return 'This page uses “' + bad + '”, which the brand rules don’t allow. Reword it and publish again.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var x = pg(world, p.id), nb = LD().normalize(p.snapshot.blocks).blocks;
      putPage(world, stamp(x, ctx, { published: { title: p.snapshot.title.replace(/\s+/g, ' ').trim(), blocks: nb, tick: ctx.tick, ver: (x.ver || 0) + 1 } }));
    },
    inverse: function (world, p) {
      var x = pg(world, p.id);
      if (!x) return [];
      return x.published ? [{ type: 'landing/publish', payload: pubPayload(x) }] : [{ type: 'landing/unpublish', payload: { id: p.id, slug: x.slug } }];
    },
    describe: function (world, p) { return 'You published the landing page “' + pgName(world, p.id) + '”'; }
  });

  C.define('landing/unpublish', {
    by: ['user'],
    label: 'Take landing page down',
    validate: function (world, p, ctx) {
      var e = roleErr(ctx, 'approve', 'take pages down'); if (e) return e;
      var x = isObj(p) && pg(world, p.id);
      if (!x) return 'That page no longer exists.';
      if (!x.published) return 'That page isn’t published.';
      return p.slug === x.slug ? null : 'The address changed. Try again.';
    },
    reduce: function (world, p, ctx) { var x = pg(world, p.id), n = stamp(x, ctx, {}); n.published = null; putPage(world, n); },
    inverse: function (world, p) { var x = pg(world, p.id); return x && x.published ? [{ type: 'landing/publish', payload: pubPayload(x) }] : []; },
    describe: function (world, p) { return 'You took the landing page “' + pgName(world, p.id) + '” down'; }
  });

  C.define('landing/remove', {
    by: ['user'],
    label: 'Delete landing page',
    validate: function (world, p, ctx) {
      var e = roleErr(ctx, 'copy', 'delete landing pages'); if (e) return e;
      var x = isObj(p) && pg(world, p.id);
      if (!x) return 'That page no longer exists.';
      return x.published ? 'Take the page down before deleting it.' : null;
    },
    reduce: function (world, p) {
      var s = LD().slice(world), byId = assign({}, s.byId); delete byId[p.id];
      putPages(world, { byId: byId, order: s.order.filter(function (i) { return i !== p.id; }) });
    },
    inverse: function (world, p) { var x = pg(world, p.id); return x ? [{ type: 'landing/create', payload: { page: U().clone(x), restoreId: p.id } }] : []; },
    describe: function (world, p) { return 'You deleted the landing page “' + pgName(world, p.id) + '”'; }
  });

  C.define('links/setConvention', {
    by: ['user'],
    label: 'Change link rules',
    validate: function (world, p, ctx) {
      var e = roleErr(ctx, 'check', 'change link rules'); if (e) return e;
      var pt = isObj(p) && p.patch;
      if (!isObj(pt) || !sortedKeys(pt).length) return 'Nothing to change.';
      var ks = sortedKeys(pt);
      for (var i = 0; i < ks.length; i++) if (['campaign', 'content', 'domain'].indexOf(ks[i]) < 0) return 'Field ' + ks[i] + ' can’t be edited here.';
      if (pt.campaign !== undefined && LK().CAMPAIGN_NAMING.indexOf(pt.campaign) < 0) return 'Name campaigns in links by name or by id.';
      if (pt.content !== undefined && LK().CONTENT_NAMING.indexOf(pt.content) < 0) return 'Name the content tag by version, by message, or leave it out.';
      if (pt.domain !== undefined) { var d = LK().cleanDomain(pt.domain); if ((e = LK().domainError(d))) return e; }
      return null;
    },
    reduce: function (world, p) {
      var cur = assign({}, (world.content && world.content.linkConvention) || {}), pt = p.patch;
      if (pt.campaign !== undefined) cur.campaign = pt.campaign;
      if (pt.content !== undefined) cur.content = pt.content;
      if (pt.domain !== undefined) cur.domain = LK().cleanDomain(pt.domain) || null;
      world.content = assign({}, cslice(world), { linkConvention: cur });
    },
    inverse: function (world, p) {
      var cv = LK().convention(world), prior = {};
      sortedKeys(p.patch).forEach(function (k) { prior[k] = cv[k] === undefined ? null : cv[k]; });
      return [{ type: 'links/setConvention', payload: { patch: prior } }];
    },
    describe: function (world, p) {
      var pt = p.patch || {}, bits = [];
      if (pt.campaign !== undefined) bits.push('how campaigns are named');
      if (pt.content !== undefined) bits.push('the content tag');
      if (pt.domain !== undefined) bits.push('the store address');
      return 'You changed ' + (bits.join(' and ') || 'the link rules');
    }
  });

  /* ================= always-on programs (Phase 3, lane P) =================
     A program is a campaign with `program` (js/core/programs.js). It is created with campaign/create (campaign.program) and edited here, in one
     undoable action: what starts it, who may enter, re-entry, priority, the exit rule, the daily cap, the holdout, and "start now" for a draft.
     campaign/setProgram {id, patch: {trigger?, reentry?, priority?, onConflict?, exit?, segmentId?, holdoutPct?, capPerDay?, startNow?}}
     On a live program a change applies to people who qualify after it is saved; people already in the journey carry on. */
  C.define('campaign/setProgram', {
    by: ['user', 'agent:lifecycle' /* AV2-A2: priority fix for colliding programs */],
    label: 'Edit program',
    entity: function (p) { return feedEntity('campaign', p.id); },
    validate: function (world, p, ctx) {
      var e = campErr(world, p.id, ctx); if (e) return e;
      var c = camp(world, p.id), pt = p.patch;
      if (!c.program) return 'This campaign is not an always-on program.';
      if (!isObj(pt) || !sortedKeys(pt).length) return 'Nothing to change.';
      var ks = sortedKeys(pt), allowed = ['trigger', 'reentry', 'priority', 'onConflict', 'exit', 'freq' /* P7B-W3 */, 'segmentId', 'holdoutPct', 'capPerDay', 'startNow'];
      for (var i = 0; i < ks.length; i++) if (allowed.indexOf(ks[i]) < 0) return 'Field ' + ks[i] + ' can’t be edited here.';
      var merged = assign({}, MC.programs.norm(c.program));
      ['trigger', 'reentry', 'priority', 'onConflict', 'exit', 'freq'].forEach(function (k) { if (pt[k] !== undefined) merged[k] = pt[k]; });
      e = MC.programs.programErr(merged); if (e) return e;
      if (pt.segmentId !== undefined && !segment(world, pt.segmentId)) return 'Pick an audience segment that exists.';
      if (pt.holdoutPct !== undefined && !(isInt(pt.holdoutPct) && pt.holdoutPct >= 0 && pt.holdoutPct <= 50)) return 'The holdout is 0 to 50 percent.';
      if (pt.capPerDay !== undefined && pt.capPerDay !== null) { e = rng('Daily cap', pt.capPerDay, 0, 10, true); if (e) return e; }
      if (pt.startNow !== undefined && (pt.startNow !== true || (c.status !== 'draft' && c.status !== 'scheduled'))) return 'Only a draft or scheduled program can be moved to start now.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var c = camp(world, p.id), pt = p.patch, prog = assign({}, MC.programs.norm(c.program)), patch = {};
      ['trigger', 'reentry', 'priority', 'onConflict', 'exit', 'freq'].forEach(function (k) { if (pt[k] !== undefined) prog[k] = U().clone(pt[k]); });
      patch.program = MC.programs.norm(prog);
      if (c.program && c.program.template) patch.program.template = c.program.template;
      if (pt.segmentId !== undefined) patch.segmentId = pt.segmentId;
      if (pt.holdoutPct !== undefined) patch.holdoutPct = pt.holdoutPct;
      if (pt.startNow) { var dur = c.endTick - c.startTick; patch.startTick = ctx.tick + 1; patch.endTick = ctx.tick + 1 + dur; }
      var nc = stamp(c, ctx, patch);
      if (pt.capPerDay !== undefined) { if (pt.capPerDay === null) delete nc.cap; else nc.cap = { perDay: pt.capPerDay }; }
      putCampaign(world, nc);
    },
    inverse: function (world, p) {
      var c = camp(world, p.id), pt = p.patch;
      if (!c || !isObj(pt)) return [];
      var prior = {}, prog = MC.programs.norm(c.program);
      ['trigger', 'reentry', 'priority', 'onConflict', 'exit', 'freq'].forEach(function (k) { if (pt[k] !== undefined) prior[k] = U().clone(prog[k]); });
      if (pt.segmentId !== undefined && c.segmentId) prior.segmentId = c.segmentId;
      if (pt.holdoutPct !== undefined) prior.holdoutPct = c.holdoutPct;
      if (pt.capPerDay !== undefined) prior.capPerDay = c.cap && isNum(c.cap.perDay) ? c.cap.perDay : null;
      var out = [{ type: 'campaign/setProgram', payload: { id: p.id, patch: prior } }];
      if (pt.startNow) out.push({ type: 'campaign/update', payload: { id: p.id, patch: { startTick: c.startTick, endTick: c.endTick } } });
      return Object.keys(prior).length ? out : out.slice(1);
    },
    describe: function (world, p) {
      var pt = p.patch || {}, bits = [];
      if (pt.trigger) bits.push('what starts it');
      if (pt.reentry) bits.push('re-entry');
      if (pt.priority !== undefined || pt.onConflict) bits.push('priority');
      if (pt.exit) bits.push('when people leave');
      if (pt.freq !== undefined) bits.push('the frequency rule');   /* P7B-W3 */
      if (pt.segmentId) bits.push('who can enter');
      if (pt.holdoutPct !== undefined) bits.push('the holdout');
      if (pt.capPerDay !== undefined) bits.push('the daily cap');
      if (pt.startNow) bits.push('the start time');
      return 'You changed ' + (bits.join(', ') || 'the settings') + ' of the program “' + cname(world, p.id) + '”';
    }
  });

  C.define('segment/createStatic', {
    by: ['user', 'agent:*'],
    label: 'Save list',
    entity: function (p, created) { return feedEntity('segment', created && created[0]); },
    validate: function (world, p) {
      if (!isObj(p)) return 'Missing list details.';
      if (typeof p.name !== 'string' || !p.name.trim()) return 'Give the list a name.';
      if (p.name.length > 60) return 'Names are limited to 60 characters.';
      if (p.source === 'csv') {
        if (!Array.isArray(p.ids) || !p.ids.length) return 'None of the rows matched anyone, so there is nothing to save.';
        if (p.ids.length > 60000) return 'Lists are limited to 60,000 people.';
        return null;
      }
      if (p.source !== 'rule') return 'A list comes from an audience or an upload.';
      return segSpecErr(world, { name: p.name, rule: p.rule });
    },
    reduce: function (world, p, ctx) {
      var S = MC.segments, ids, from = null;
      if (p.source === 'csv') {
        var P0 = world.profiles, have = {}; for (var q = 0; q < P0.n; q++) have[P0.id[q]] = 1;
        ids = p.ids.filter(function (x, k) { return have[x] && p.ids.indexOf(x) === k; });
      } else {
        var bits = S.evaluate(world, p.rule).bits, P = world.profiles; ids = [];
        for (var i = 0; i < P.n; i++) if (bits[i]) ids.push(P.id[i]);
        from = S.describe(p.rule, world).toLowerCase();
      }
      var label = (typeof p.label === 'string' && p.label.trim()) ? p.label.trim().slice(0, 60) : p.name.trim();
      var rule = { op: 'all', items: [{ attr: 'list', cmp: 'in', value: { label: label, ids: ids } }] };
      var id = createSegmentEntity(world, { name: p.name, rule: rule }, ctx, null);
      var seg = segment(world, id);
      putSegment(world, assign({}, seg, { static: { source: p.source, label: label, day: Math.floor(ctx.tick / 24), from: from, rows: isInt(p.rows) ? p.rows : null } }));
      ctx.created.push(id);
    },
    inverse: function () { return [{ type: 'segment/remove', payload: { id: '$created:0' } }]; },
    describe: function (world, p) { return 'You saved the list “' + (p && p.name) + '”'; }
  });
  if (C.UNDO_TABLE) C.UNDO_TABLE['segment/createStatic'] = ['create', 'removes the new list'];   /* AV2-A5: the Audience Strategist saves lookalike lists */

  /* ================= Phase 4 lane A: plan (quarter budget, goal envelopes, holds and blackouts, moving dates) =================
     world.plan = { ver, quarterBudget, envelopes: {goalOrCampaignId: dollars}, holds: [{id, kind, label, fromDay, toDay, channels}] }.
     It is created the first time one of these actions runs; MC.plan (js/core/plan.js) reads it with defaults when it is absent.
     plan/setQuarter {budget|null}      what the workspace plans to spend this quarter (null clears it)
     plan/setEnvelope {id, amount|null} the money one goal may use (id is a goal or a campaign with its own target; null follows its campaigns)
     plan/addHold {kind, label, fromDay, toDay, channels?}  kind: hold (agents ask first), blackout (nothing sends), key (a date to plan around)
     plan/removeHold {id}
     campaign/setDates {id, startTick, endTick}  moves a campaign that has not started (drag on the Plan calendar). */
  var HOLD_KINDS = ['hold', 'blackout', 'key'];
  C.HOLD_KINDS = HOLD_KINDS;
  function planOf(world) { return world.plan || { ver: 0, quarterBudget: null, envelopes: {}, holds: [] }; }
  function putPlan(world, patch, ctx) {
    var P = planOf(world);
    world.plan = assign({}, P, patch, { ver: (P.ver || 0) + 1, updatedBy: ctx.origin, updatedTick: ctx.tick });
  }
  function planMoney(x) { return MC.fmt.money(x); }
  function envelopeTarget(world, id) { return (world.missions && world.missions.byId && world.missions.byId[id]) || camp(world, id) || null; }
  function envelopeName(world, id) {
    var m = world.missions && world.missions.byId && world.missions.byId[id];
    return m ? (m.title || id) : cname(world, id);
  }

  C.define('plan/setQuarter', {
    by: ['user'],
    label: 'Set the quarter budget',
    entity: function () { return undefined; },
    validate: function (world, p, ctx) {
      var re = roleErr(ctx, 'approve', 'change the quarter budget'); if (re) return re;
      if (!isObj(p)) return 'Missing budget.';
      if (p.budget === null) return null;
      return isNum(p.budget) && p.budget >= 0 && p.budget <= 100000000 ? null : 'The quarter budget must be zero or more.';
    },
    reduce: function (world, p, ctx) { putPlan(world, { quarterBudget: p.budget === null ? null : Math.round(p.budget) }, ctx); },
    inverse: function (world) { var q = planOf(world).quarterBudget; return [{ type: 'plan/setQuarter', payload: { budget: q === undefined ? null : q } }]; },
    describe: function (world, p) { return p.budget === null ? 'You cleared the quarter budget' : 'You set the quarter budget to ' + planMoney(p.budget); }
  });

  C.define('plan/setEnvelope', {
    by: ['user'],
    label: 'Set a goal budget',
    entity: function (p) { return feedEntity(p && envKind(p), p && p.id); },
    validate: function (world, p, ctx) {
      var re = roleErr(ctx, 'approve', 'change goal budgets'); if (re) return re;
      if (!isObj(p) || typeof p.id !== 'string' || !envelopeTarget(world, p.id)) return 'That goal no longer exists.';
      if (p.amount === null) return null;
      if (!(isNum(p.amount) && p.amount >= 0 && p.amount <= 10000000)) return 'A goal budget must be zero or more.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var E = assign({}, planOf(world).envelopes);
      if (p.amount === null) delete E[p.id]; else E[p.id] = Math.round(p.amount);
      var TC = assign({}, planOf(world).touched); TC[p.id] = ctx.tick;
      putPlan(world, { envelopes: E, touched: TC }, ctx);
    },
    inverse: function (world, p) {
      var cur = planOf(world).envelopes[p.id];
      return [{ type: 'plan/setEnvelope', payload: { id: p.id, amount: cur === undefined ? null : cur } }];
    },
    describe: function (world, p) {
      return p.amount === null ? 'You set “' + envelopeName(world, p.id) + '” back to the budget of its campaigns'
        : 'You set the budget for “' + envelopeName(world, p.id) + '” to ' + planMoney(p.amount);
    }
  });
  function envKind(p) { return p.id && String(p.id).indexOf('m-') === 0 ? 'mission' : 'campaign'; }

  C.define('plan/addHold', {
    by: ['user'],
    label: 'Add a hold, blackout or key date',
    entity: function () { return undefined; },
    validate: function (world, p, ctx) {
      var re = roleErr(ctx, 'schedule', 'add holds to the plan'); if (re) return re;
      if (!isObj(p)) return 'Missing details.';
      if (HOLD_KINDS.indexOf(p.kind) < 0) return 'Choose a hold, a blackout or a key date.';
      if (typeof p.label !== 'string' || !p.label.trim()) return 'Give it a name.';
      if (p.label.length > 60) return 'Names are limited to 60 characters.';
      if (!isInt(p.fromDay) || !isInt(p.toDay)) return 'Pick the dates.';
      if (p.toDay < p.fromDay) return 'The last day must not come before the first.';
      if (p.toDay - p.fromDay > 120) return 'Keep it under 120 days.';
      if (p.channels !== undefined && p.channels !== null) {
        if (!Array.isArray(p.channels) || p.channels.some(function (ch) { return CH().ALL.indexOf(ch) < 0; })) return 'Unknown channel.';
      }
      if ((planOf(world).holds || []).length >= 80) return 'That is a lot of holds. Remove some first.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var id = 'h-' + nextSeq(world), P = planOf(world);
      var chs = Array.isArray(p.channels) && p.channels.length ? p.channels.slice().sort() : null;
      var hold = { id: id, kind: p.kind, label: p.label.trim(), fromDay: p.fromDay, toDay: p.toDay, channels: chs, by: ctx.by || null, tick: ctx.tick };
      putPlan(world, { holds: (P.holds || []).concat([hold]).sort(function (a, b) { return a.fromDay - b.fromDay || (a.id < b.id ? -1 : 1); }) }, ctx);
      ctx.created.push(id);
    },
    inverse: function () { return [{ type: 'plan/removeHold', payload: { id: '$created:0' } }]; },
    describe: function (world, p) {
      var T = MC.time, word = { hold: 'a hold', blackout: 'a blackout', key: 'a key date' }[p.kind] || 'a hold';
      return 'You added ' + word + ' “' + (p.label || '') + '” (' + T.dayLabel(p.fromDay, { style: 'short' }) + (p.toDay !== p.fromDay ? ' to ' + T.dayLabel(p.toDay, { style: 'short' }) : '') + ')';
    }
  });

  C.define('plan/removeHold', {
    by: ['user'],
    label: 'Remove a hold',
    entity: function () { return undefined; },
    validate: function (world, p, ctx) {
      var re = roleErr(ctx, 'schedule', 'change the plan'); if (re) return re;
      return (planOf(world).holds || []).some(function (h) { return h.id === (p && p.id); }) ? null : 'That hold is already gone.';
    },
    reduce: function (world, p, ctx) { putPlan(world, { holds: planOf(world).holds.filter(function (h) { return h.id !== p.id; }) }, ctx); },
    inverse: function (world, p) {
      var h = (planOf(world).holds || []).filter(function (x) { return x.id === p.id; })[0];
      return h ? [{ type: 'plan/addHold', payload: { kind: h.kind, label: h.label, fromDay: h.fromDay, toDay: h.toDay, channels: h.channels } }] : [];
    },
    describe: function (world, p) {
      var h = (planOf(world).holds || []).filter(function (x) { return x.id === p.id; })[0];
      return 'You removed “' + (h ? h.label : 'a hold') + '” from the plan';
    }
  });

  C.define('campaign/setDates', {
    by: ['user'],
    label: 'Move campaign dates',
    entity: function (p) { return feedEntity('campaign', p.id); },
    validate: function (world, p, ctx) {
      var re = roleErr(ctx, 'schedule', 'move campaigns'); if (re) return re;
      var e = campErr(world, p && p.id, ctx); if (e) return e;
      var c = camp(world, p.id);
      if (c.program) return 'Always-on programs have no dates to move.';
      if (c.status !== 'draft' && c.status !== 'scheduled') return 'Only a campaign that has not started can move. Change the end date instead.';
      if (!isInt(p.startTick) || !isInt(p.endTick)) return 'Pick valid dates.';
      if (p.endTick <= p.startTick) return 'The end date must come after the start date.';
      if (p.startTick <= ctx.tick) return 'A campaign can’t start in the past.';
      return null;
    },
    reduce: function (world, p, ctx) { putCampaign(world, stamp(camp(world, p.id), ctx, { startTick: p.startTick, endTick: p.endTick })); },
    inverse: function (world, p) {
      var c = camp(world, p.id);
      return c ? [{ type: 'campaign/setDates', payload: { id: p.id, startTick: c.startTick, endTick: c.endTick } }] : [];
    },
    describe: function (world, p) {
      var T = MC.time;
      return 'You moved “' + cname(world, p.id) + '” to ' + T.dayLabel(T.dayOf(p.startTick), { style: 'short' }) + ' to ' + T.dayLabel(T.dayOf(p.endTick - 1), { style: 'short' });
    }
  });
  if (C.UNDO_TABLE) C.UNDO_TABLE['campaign/setDates'] = ['setting', 'restores the previous dates'];
  /* ================= Phase 6 lane M5: plan scenarios, pacing alert rules, saved list views =================
     world.plan.scenarios = [{id, name, envelopes:{goalOrCampaignId: dollars}, quarterBudget|null, tick}] (a scenario never changes the plan until applied);
     world.plan.alerts = {over, under} (pacing percent bounds that raise an alert); world.savedViews = {order, byId:{id:{id, list, name, state, tick, by}}}
     (a saved filter, sort and column set for one list; state is plain data, see js/core/views-state.js).
     plan/saveScenario {name, envelopes, quarterBudget?}  plan/setScenarioEnvelope {id, rowId, amount}  plan/removeScenario {id}
     plan/applyScenario {id} (sets the envelopes and quarter budget the scenario holds)  plan/setAlertRules {over, under}
     view/save {list, name, state, id?}  view/remove {id} */
  function scenarios(world) { return planOf(world).scenarios || []; }
  function envMapErr(world, m) {
    if (!isObj(m)) return 'Missing budgets.';
    var ks = sortedKeys(m);
    if (ks.length > 40) return 'That is too many goals for one scenario.';
    for (var i = 0; i < ks.length; i++) {
      if (!envelopeTarget(world, ks[i])) return 'A goal in this scenario no longer exists.';
      if (!(isNum(m[ks[i]]) && m[ks[i]] >= 0 && m[ks[i]] <= 10000000)) return 'A goal budget must be zero or more.';
    }
    return null;
  }
  function roundMap(m) { var o = {}; sortedKeys(m).forEach(function (k) { o[k] = Math.round(m[k]); }); return o; }
  function scnOf(world, id) { return scenarios(world).filter(function (s) { return s.id === id; })[0] || null; }
  function putScenarios(world, list, ctx) { putPlan(world, { scenarios: list }, ctx); }

  C.define('plan/saveScenario', {
    by: ['user'],
    label: 'Save a plan scenario',
    entity: function () { return undefined; },
    validate: function (world, p, ctx) {
      var re = roleErr(ctx, 'schedule', 'save plan scenarios'); if (re) return re;
      if (!isObj(p)) return 'Missing scenario.';
      if (typeof p.name !== 'string' || !p.name.trim()) return 'Give the scenario a name.';
      if (p.name.length > 40) return 'Names are limited to 40 characters.';
      var ee = envMapErr(world, p.envelopes); if (ee) return ee;
      if (p.quarterBudget !== undefined && p.quarterBudget !== null && !(isNum(p.quarterBudget) && p.quarterBudget >= 0 && p.quarterBudget <= 100000000)) return 'The quarter budget must be zero or more.';
      if (scenarios(world).length >= 6) return 'Six scenarios is the limit. Remove one first.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var id = 'sc-' + nextSeq(world);
      putScenarios(world, scenarios(world).concat([{ id: id, name: p.name.trim(), envelopes: roundMap(p.envelopes), quarterBudget: isNum(p.quarterBudget) ? Math.round(p.quarterBudget) : null, tick: ctx.tick }]), ctx);
      ctx.created.push(id);
    },
    inverse: function () { return [{ type: 'plan/removeScenario', payload: { id: '$created:0' } }]; },
    describe: function (world, p) { return 'You saved the plan scenario “' + (p && p.name) + '”'; }
  });

  C.define('plan/setScenarioEnvelope', {
    by: ['user'],
    label: 'Change a scenario budget',
    entity: function () { return undefined; },
    validate: function (world, p, ctx) {
      var re = roleErr(ctx, 'schedule', 'change plan scenarios'); if (re) return re;
      if (!isObj(p) || !scnOf(world, p.id)) return 'That scenario no longer exists.';
      if (!envelopeTarget(world, p.rowId)) return 'That goal no longer exists.';
      if (p.amount === null) return null;
      return isNum(p.amount) && p.amount >= 0 && p.amount <= 10000000 ? null : 'A goal budget must be zero or more.';
    },
    reduce: function (world, p, ctx) {
      putScenarios(world, scenarios(world).map(function (s) {
        if (s.id !== p.id) return s;
        var e = assign({}, s.envelopes);
        if (p.amount === null) delete e[p.rowId]; else e[p.rowId] = Math.round(p.amount);
        return assign({}, s, { envelopes: e });
      }), ctx);
    },
    inverse: function (world, p) {
      var s = scnOf(world, p.id), cur = s ? s.envelopes[p.rowId] : undefined;
      return [{ type: 'plan/setScenarioEnvelope', payload: { id: p.id, rowId: p.rowId, amount: cur === undefined ? null : cur } }];
    },
    describe: function (world, p) {
      var s = scnOf(world, p.id);
      return p.amount === null ? 'You set “' + envelopeName(world, p.rowId) + '” in “' + (s ? s.name : 'a scenario') + '” back to its current budget'
        : 'You set “' + envelopeName(world, p.rowId) + '” to ' + planMoney(p.amount) + ' in the scenario “' + (s ? s.name : '') + '”';
    }
  });

  C.define('plan/removeScenario', {
    by: ['user'],
    label: 'Remove a plan scenario',
    entity: function () { return undefined; },
    validate: function (world, p, ctx) {
      var re = roleErr(ctx, 'schedule', 'change plan scenarios'); if (re) return re;
      return p && scnOf(world, p.id) ? null : 'That scenario is already gone.';
    },
    reduce: function (world, p, ctx) { putScenarios(world, scenarios(world).filter(function (s) { return s.id !== p.id; }), ctx); },
    inverse: function (world, p) {
      var s = scnOf(world, p.id);
      return s ? [{ type: 'plan/saveScenario', payload: { name: s.name, envelopes: s.envelopes, quarterBudget: s.quarterBudget } }] : [];
    },
    describe: function (world, p) { var s = scnOf(world, p.id); return 'You removed the plan scenario “' + (s ? s.name : 'a scenario') + '”'; }
  });

  C.define('plan/applyScenario', {
    by: ['user'],
    label: 'Use a plan scenario',
    entity: function () { return undefined; },
    validate: function (world, p, ctx) {
      var re = roleErr(ctx, 'approve', 'change goal budgets'); if (re) return re;
      var s = p && scnOf(world, p.id);
      if (!s) return 'That scenario no longer exists.';
      return envMapErr(world, s.envelopes);
    },
    reduce: function (world, p, ctx) {
      var s = scnOf(world, p.id), P = planOf(world), E = assign({}, P.envelopes), TC = assign({}, P.touched);
      sortedKeys(s.envelopes).forEach(function (k) { E[k] = s.envelopes[k]; TC[k] = ctx.tick; });
      putPlan(world, s.quarterBudget === null ? { envelopes: E, touched: TC } : { envelopes: E, touched: TC, quarterBudget: s.quarterBudget }, ctx);
    },
    inverse: function (world, p) {
      var s = scnOf(world, p.id), P = planOf(world), out = [];
      if (!s) return out;
      sortedKeys(s.envelopes).forEach(function (k) { out.push({ type: 'plan/setEnvelope', payload: { id: k, amount: P.envelopes[k] === undefined ? null : P.envelopes[k] } }); });
      if (s.quarterBudget !== null) out.push({ type: 'plan/setQuarter', payload: { budget: P.quarterBudget === undefined ? null : P.quarterBudget } });
      return out;
    },
    describe: function (world, p) { var s = scnOf(world, p.id); return 'You made the plan scenario “' + (s ? s.name : '') + '” the plan'; }
  });

  C.define('plan/setAlertRules', {
    by: ['user'],
    label: 'Set pacing alert rules',
    entity: function () { return undefined; },
    validate: function (world, p, ctx) {
      var re = roleErr(ctx, 'approve', 'change pacing alerts'); if (re) return re;
      if (!isObj(p) || !isInt(p.over) || !isInt(p.under)) return 'Pick both limits.';
      if (p.over < 101 || p.over > 300) return 'Overspending alerts start between 101% and 300% of plan.';
      if (p.under < 10 || p.under > 99) return 'Underspending alerts start between 10% and 99% of plan.';
      return null;
    },
    reduce: function (world, p, ctx) { putPlan(world, { alerts: { over: p.over, under: p.under } }, ctx); },
    inverse: function (world) { var a = planOf(world).alerts || { over: 115, under: 85 }; return [{ type: 'plan/setAlertRules', payload: { over: a.over, under: a.under } }]; },
    describe: function (world, p) { return 'You set pacing alerts to start above ' + p.over + '% or below ' + p.under + '% of plan'; }
  });

  function viewsOf(world) { return world.savedViews || { order: [], byId: {} }; }
  var VIEW_LISTS = ['campaigns', 'audiences', 'content', 'approvals', 'reports'];
  C.VIEW_LISTS = VIEW_LISTS;
  function viewStateErr(s) {
    if (!isObj(s)) return 'Missing view.';
    if (JSON.stringify(s).length > 2000) return 'That view is too large to save.';
    return null;
  }
  C.define('view/save', {
    by: ['user'],
    label: 'Save a list view',
    entity: function () { return undefined; },
    validate: function (world, p) {
      if (!isObj(p) || VIEW_LISTS.indexOf(p.list) < 0) return 'Unknown list.';
      if (typeof p.name !== 'string' || !p.name.trim()) return 'Give the view a name.';
      if (p.name.length > 40) return 'Names are limited to 40 characters.';
      var se = viewStateErr(p.state); if (se) return se;
      var V = viewsOf(world);
      if (p.id !== undefined && !V.byId[p.id]) return 'That view no longer exists.';
      if (p.id === undefined && V.order.filter(function (id) { return V.byId[id].list === p.list; }).length >= 12) return 'Twelve saved views per list is the limit. Remove one first.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var V = viewsOf(world), byId = assign({}, V.byId), order = V.order.slice(), id = p.id;
      if (id === undefined) { id = 'vw-' + nextSeq(world); order.push(id); ctx.created.push(id); }
      byId[id] = { id: id, list: p.list, name: p.name.trim(), state: JSON.parse(JSON.stringify(p.state)), tick: ctx.tick, by: ctx.by || null };
      world.savedViews = { order: order, byId: byId };
    },
    inverse: function (world, p) {
      if (p.id === undefined) return [{ type: 'view/remove', payload: { id: '$created:0' } }];
      var v = viewsOf(world).byId[p.id];
      return v ? [{ type: 'view/save', payload: { id: v.id, list: v.list, name: v.name, state: v.state } }] : [];
    },
    describe: function (world, p) { return 'You saved the ' + p.list + ' view “' + (p && p.name) + '”'; }
  });
  C.define('view/remove', {
    by: ['user'],
    label: 'Remove a saved view',
    entity: function () { return undefined; },
    validate: function (world, p) { return p && viewsOf(world).byId[p.id] ? null : 'That view is already gone.'; },
    reduce: function (world, p) {
      var V = viewsOf(world), byId = assign({}, V.byId); delete byId[p.id];
      world.savedViews = { order: V.order.filter(function (x) { return x !== p.id; }), byId: byId };
    },
    inverse: function (world, p) {
      var v = viewsOf(world).byId[p.id];
      return v ? [{ type: 'view/save', payload: { list: v.list, name: v.name, state: v.state } }] : [];
    },
    describe: function (world, p) { var v = viewsOf(world).byId[p.id]; return 'You removed the saved view “' + (v ? v.name : '') + '”'; }
  });

  /* ================= offers and codes (Phase 4, lane B) =================
     world.offers = { byId, order, settings, declined } (js/core/offers.js). Offers are made, edited and given codes only here; a campaign
     points at one with campaign/setOffer (which also sets the old campaign.offer value the simulator and the message copy read).
     The margin floor binds agents: an offer that takes the margin under it is refused when an agent makes it. */
  function offersLib() { return MC.offers; }
  function offerSlice(world) { return world.offers || { byId: {}, order: [], settings: {}, declined: {} }; }
  function putOffers(world, patch) { world.offers = assign({}, offerSlice(world), patch); }
  function putOffer(world, o) {
    var S = offerSlice(world), byId = assign({}, S.byId), order = S.order.slice();
    if (!byId[o.id]) order.push(o.id);
    byId[o.id] = o;
    putOffers(world, { byId: byId, order: order });
  }
  function offerOf(world, id) { return offerSlice(world).byId[id] || null; }
  function oname(world, id) { var o = offerOf(world, id); return o ? o.name : id; }
  var OFFER_KEYS = ['name', 'type', 'value', 'minSpend', 'segmentId', 'startTick', 'endTick', 'caps', 'stock', 'status', 'channels', 'budgetCap', 'priority', 'stackable', 'exclusive' /* P7B-W2 */, 'buy', 'get', 'getPct', 'thresholdKind', 'tiers', 'tierKind', 'firstOrder', 'product' /* P8-F */];

  C.define('offer/create', {
    by: ['user', 'agent:planner'],
    label: 'Create offer',
    validate: function (world, p, ctx) {
      var e = roleErr(ctx, 'approve', 'change offers'); if (e) return e;
      if (!isObj(p) || !isObj(p.offer)) return 'Describe the offer.';
      return offersLib().specErr(world, p.offer, ctx);
    },
    reduce: function (world, p, ctx) {
      var body = offersLib().norm(p.offer), id = p.restoreId || ('of-' + nextSeq(world));
      body.codes = offersLib().norm({}).codes;
      var ent = assign({ id: id, ver: 1, createdTick: ctx.tick, createdBy: ctx.origin }, body);
      if (p.restoreId && isObj(p.offer.codes)) ent.codes = offersLib().norm({ codes: p.offer.codes }).codes;
      putOffer(world, ent);
      ctx.created.push(id);
    },
    inverse: function () { return [{ type: 'offer/remove', payload: { id: '$created:0' } }]; },
    describe: function (world, p) { return 'You made the offer “' + (p && p.offer && p.offer.name) + '”'; }
  });

  C.define('offer/update', {
    by: ['user', 'agent:planner'],
    label: 'Edit offer',
    validate: function (world, p, ctx) {
      var e = roleErr(ctx, 'approve', 'change offers'); if (e) return e;
      var o = offerOf(world, p.id);
      if (!o) return 'That offer no longer exists.';
      if (!isObj(p.patch) || !sortedKeys(p.patch).length) return 'Nothing to change.';
      var ks = sortedKeys(p.patch);
      for (var i = 0; i < ks.length; i++) if (OFFER_KEYS.indexOf(ks[i]) < 0) return 'Field ' + ks[i] + ' can’t be edited here.';
      if ((p.patch.type !== undefined || p.patch.value !== undefined) && offersLib().campaignsOf(world, p.id).length) return 'This offer is on a campaign. Make a new offer instead of changing what it gives.';
      return offersLib().specErr(world, assign({}, o, p.patch), ctx);
    },
    reduce: function (world, p, ctx) {
      var o = offerOf(world, p.id), n = offersLib().norm(assign({}, o, U().clone(p.patch)));
      putOffer(world, assign({}, o, n, { codes: o.codes, ver: (o.ver || 0) + 1 }));
    },
    inverse: function (world, p) {
      var o = offerOf(world, p.id);
      if (!o || !isObj(p.patch)) return [];
      var prior = {};
      sortedKeys(p.patch).forEach(function (k) { prior[k] = U().clone(o[k] === undefined ? null : o[k]); });
      return [{ type: 'offer/update', payload: { id: p.id, patch: prior } }];
    },
    describe: function (world, p) { return 'You edited the offer “' + oname(world, p.id) + '”'; }
  });

  C.define('offer/remove', {
    by: ['user', 'agent:planner' /* P7B-W2: undoing an offer decision the Campaign Manager made */],
    label: 'Delete offer',
    validate: function (world, p, ctx) {
      var e = roleErr(ctx, 'approve', 'change offers'); if (e) return e;
      if (!offerOf(world, p.id)) return 'That offer no longer exists.';
      if (offersLib().campaignsOf(world, p.id).length) return 'This offer is on a campaign. Archive it instead.';
      return null;
    },
    reduce: function (world, p) {
      var S = offerSlice(world), byId = assign({}, S.byId);
      delete byId[p.id];
      putOffers(world, { byId: byId, order: S.order.filter(function (x) { return x !== p.id; }) });
    },
    inverse: function (world, p) {
      var o = offerOf(world, p.id);
      return o ? [{ type: 'offer/create', payload: { offer: U().clone(o), restoreId: p.id } }] : [];
    },
    describe: function (world, p) { return 'You deleted the offer “' + oname(world, p.id) + '”'; }
  });

  C.define('offer/setCodes', {
    by: ['user'],
    label: 'Make codes',
    validate: function (world, p, ctx) {
      var e = roleErr(ctx, 'approve', 'change offers'); if (e) return e;
      var o = offerOf(world, p.id);
      if (!o) return 'That offer no longer exists.';
      if (!isObj(p.codes)) return 'Describe the codes.';
      if (p.codes.where !== undefined && ['sample', 'server', 'shopify'].indexOf(p.codes.where) < 0) return 'Unknown place for the codes.';
      return offersLib().codesErr(world, o, p.codes);
    },
    reduce: function (world, p, ctx) {
      var o = offerOf(world, p.id), c = offersLib().norm({ codes: assign({}, p.codes, { tick: ctx.tick }) }).codes;
      if (c.mode === 'shared') c.shared = String(c.shared).toUpperCase();
      if (c.prefix) c.prefix = c.prefix.toUpperCase();
      putOffer(world, assign({}, o, { codes: c, ver: (o.ver || 0) + 1 }));
    },
    inverse: function (world, p) {
      var o = offerOf(world, p.id);
      return o ? [{ type: 'offer/setCodes', payload: { id: p.id, codes: U().clone(o.codes), keep: true } }] : [];
    },
    describe: function (world, p) {
      var m = p.codes && p.codes.mode;
      return 'You ' + (m === 'none' ? 'removed the codes from' : 'made ' + (m === 'shared' ? 'a shared code for' : 'unique codes for')) + ' “' + oname(world, p.id) + '”';
    }
  });

  C.define('offer/setSettings', {
    by: ['user'],
    label: 'Margin guardrail',
    validate: function (world, p, ctx) {
      var e = roleErr(ctx, 'settings', 'change the margin floor'); if (e) return e;
      if (!isObj(p.patch) || !sortedKeys(p.patch).length) return 'Nothing to change.';
      var pt = p.patch, ks = sortedKeys(pt);
      for (var i = 0; i < ks.length; i++) if (['marginFloorPct', 'typicalMarginPct', 'shippingCost', 'giftCost'].indexOf(ks[i]) < 0) return 'Unknown setting ' + ks[i] + '.';
      if (pt.marginFloorPct !== undefined) { e = rng('The margin floor', pt.marginFloorPct, 0, 90, true); if (e) return e; }
      if (pt.typicalMarginPct !== undefined && pt.typicalMarginPct !== null) { e = rng('Typical margin', pt.typicalMarginPct, 1, 95, true); if (e) return e; }
      if (pt.shippingCost !== undefined) { e = rng('Shipping cost', pt.shippingCost, 0, 100); if (e) return e; }
      if (pt.giftCost !== undefined) { e = rng('Gift cost', pt.giftCost, 0, 500); if (e) return e; }
      return null;
    },
    reduce: function (world, p) { putOffers(world, { settings: assign({}, offerSlice(world).settings, U().clone(p.patch)) }); },
    inverse: function (world, p) {
      var cur = offerSlice(world).settings || {}, prior = {};
      sortedKeys(p.patch).forEach(function (k) { prior[k] = cur[k] === undefined ? offersLib().settings(world)[k] : cur[k]; });
      return [{ type: 'offer/setSettings', payload: { patch: prior } }];
    },
    describe: function (world, p) { return 'You changed the margin guardrail'; }
  });

  // "Keep what it has": the Planner's offer suggestion for a campaign is closed (undoable).
  C.define('offer/decline', {
    by: ['user'],
    label: 'Keep the offer',
    entity: function (p) { return feedEntity('campaign', p.campaignId); },
    validate: function (world, p) { return camp(world, p.campaignId) ? null : 'That campaign no longer exists.'; },
    reduce: function (world, p, ctx) {
      var D = assign({}, offerSlice(world).declined);
      if (p.on === false) delete D[p.campaignId]; else D[p.campaignId] = ctx.tick;
      putOffers(world, { declined: D });
    },
    inverse: function (world, p) { return [{ type: 'offer/decline', payload: { campaignId: p.campaignId, on: p.on === false } }]; },
    describe: function (world, p) { return p.on === false ? 'You reopened the offer suggestion for “' + cname(world, p.campaignId) + '”' : 'You kept the offer on “' + cname(world, p.campaignId) + '” as it is'; }
  });

  // Puts an offer on a draft or scheduled campaign (or takes it off). Sets campaign.offerId and the old campaign.offer value, and the offer on its messages.
  C.define('campaign/setOffer', {
    by: ['user', 'agent:planner'],
    label: 'Set offer',
    entity: function (p) { return feedEntity('campaign', p.id); },
    validate: function (world, p, ctx) {
      var e = campErr(world, p.id, ctx); if (e) return e;
      var c = camp(world, p.id);
      if (c.status !== 'draft' && c.status !== 'scheduled') return 'The offer can only change before a campaign goes live.';
      if (p.offerId !== null && p.offerId !== undefined) {
        var o = offerOf(world, p.offerId);
        if (!o) return 'That offer no longer exists.';
        if (o.status === 'archived') return 'That offer is archived.';
        if (offersLib().enumFor(o) === null) return offersLib().TIER_NOTE;
        if (ctx.agent && !offersLib().guardrail(world, o, c.productFocus).ok) return 'Agents can’t use an offer that takes the margin below your floor.';
      } else if (p.offer !== undefined && OFFERS.indexOf(p.offer) < 0) return 'Unknown offer.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var c = camp(world, p.id), val, patch = {};
      if (p.offerId) { val = offersLib().enumFor(offerOf(world, p.offerId)); patch.offerId = p.offerId; }
      else { val = p.offer || 'none'; patch.offerId = null; }
      patch.offer = val;
      var nc = stamp(c, ctx, patch);
      if (!p.offerId) delete nc.offerId;
      putCampaign(world, nc);
      variantsOf(world, p.id).forEach(function (v) { if (v.status !== 'retired' && v.offer !== val) putVariant(world, assign({}, v, { offer: val, ver: (v.ver || 0) + 1 })); });
    },
    inverse: function (world, p) {
      var c = camp(world, p.id);
      return c ? [{ type: 'campaign/setOffer', payload: { id: p.id, offerId: c.offerId || null, offer: c.offer || 'none' } }] : [];
    },
    describe: function (world, p) { return 'You set the offer on “' + cname(world, p.id) + '” to ' + (p.offerId ? '“' + oname(world, p.offerId) + '”' : 'none'); }
  });
  if (C.UNDO_TABLE) {
    C.UNDO_TABLE['offer/create'] = ['create', 'removes the offer'];
    C.UNDO_TABLE['offer/update'] = ['setting', 'restores the previous offer'];
    C.UNDO_TABLE['offer/remove'] = ['setting', 'brings the offer back'];
    C.UNDO_TABLE['offer/setCodes'] = ['setting', 'restores the previous codes'];
    C.UNDO_TABLE['offer/setSettings'] = ['setting', 'restores the previous margin guardrail'];
    C.UNDO_TABLE['offer/decline'] = ['setting', 'reopens the suggestion'];
    C.UNDO_TABLE['campaign/setOffer'] = ['setting', 'restores the previous offer'];
  }

  /* ================= brand book (Phase 5, lane J): voice, preferred words, approved claims, required wording =================
     One slice, world.brandBook (read with MC.brand.get, which supplies the defaults); the approved claims that have not expired
     are mirrored into guardrails.brand.claims because MC.copy.check reads them there. Banned words stay a guardrail. */
  function roleErr(ctx, perm, what) { return C.can && ctx.user && !C.can(ctx.by, perm) ? 'Your role can’t ' + what + '.' : null; }
  C.define('brand/update', {
    by: ['user'],
    label: 'Update brand book',
    entity: function () { return { kind: 'brand', id: 'brand' }; },
    validate: function (world, p, ctx) {
      var e = MC.brand.patchError(p && p.patch); if (e) return e;
      var k = Object.keys(p.patch);
      if (k.indexOf('claims') >= 0 || k.indexOf('disclaimers') >= 0) { e = roleErr(ctx, 'legal', 'change approved claims or required wording'); if (e) return e; }
      return roleErr(ctx, 'copy', 'change the brand book');
    },
    reduce: function (world, p, ctx) {
      var cur = world.brandBook || {}, nb = assign({}, cur), d = U().clone(p.patch);
      Object.keys(d).forEach(function (k) { nb[k] = d[k]; });
      nb.ver = (cur.ver || 0) + 1; nb.updatedBy = ctx.origin; nb.updatedTick = ctx.tick;
      if (d.confirmed === true) { nb.confirmedBy = ctx.origin; nb.confirmedTick = ctx.tick; }
      world.brandBook = nb;
      if (MC.cdx && MC.cdx.syncBrandPrefs) MC.cdx.syncBrandPrefs(world, ctx);   /* P7B-W4: brand-book edits become the Copy Drafter's preferences */
      // The copy checks read approved claims from the guardrails, so the live (not expired) ones go there.
      if (d.claims) {
        var live = d.claims.filter(function (c) { return MC.brand.claimState(c, world).state !== 'expired'; }).map(function (c) {
          var o = { id: c.id, text: c.text, source: c.source || '' }; if (c.match) o.match = c.match.slice(); return o;
        });
        var g = world.guardrails || {};
        world.guardrails = assign({}, g, { brand: assign({}, g.brand, { claims: live }) });
      }
    },
    inverse: function (world, p) {
      var cur = MC.brand.get(world), prior = {};
      Object.keys(p.patch).forEach(function (k) { prior[k] = k === 'confirmed' ? !!cur.confirmed : U().clone(cur[k]); });
      return [{ type: 'brand/update', payload: { patch: prior } }];
    },
    describe: function (world, p) {
      var k = Object.keys(p.patch);
      if (p.patch.confirmed === true) return 'You confirmed how your brand sounds';
      if (k.length === 1) return 'You updated the brand book (' + ({ voiceNote: 'voice', pillars: 'voice pillars', pairs: 'do and don’t examples', preferred: 'preferred words', claims: 'approved claims', disclaimers: 'required wording', confirmed: 'review' }[k[0]] || k[0]) + ')';
      return 'You updated the brand book';
    }
  });
  if (C.UNDO_TABLE) C.UNDO_TABLE['brand/update'] = ['setting', 'restores the previous brand book'];

  /* ================= content studio (Phase 5b): designs and saved sections =================
     world.content.designs and world.content.modules ({byId, order}); documents are described in js/studio/model.js (MC.studio.model).
     studio/save {design, restoreId?} | studio/attach {id, to:{kind:'message'|'page', id, channel?}} | studio/remove {id, removed?}
     studio/moduleSave {module:{name, node, brandLocked?}} | studio/moduleUpdate {id, node} (swaps every copy in every design) | studio/moduleRemove {id}
     studio/review {id, prompt, accepted[], rejected[]} (the agent edits a person accepted or rejected, kept on the design). */
  function SM() { return MC.studio && MC.studio.model; }
  function dslice(world, k) { var c = cslice(world); return c[k] || { byId: {}, order: [] }; }
  function dput(world, k, ent) {
    var c = cslice(world), s = dslice(world, k), byId = assign({}, s.byId), o = {};
    byId[ent.id] = ent; o[k] = { byId: byId, order: s.order.indexOf(ent.id) < 0 ? s.order.concat([ent.id]) : s.order };
    world.content = assign({}, c, o);
  }
  function dname(world, id) { var d = dslice(world, 'designs').byId[id]; return d ? (d.name || SM().KIND_LABEL[d.kind]) : id; }
  function dErr(world, id) { var d = dslice(world, 'designs').byId[id]; return d ? null : 'That design no longer exists.'; }
  function cleanDesign(doc) { return SM() ? SM().fromJSON(doc) : null; }
  C.define('studio/save', {
    by: ['user'], label: 'Save design',
    entity: function (p, created) { return { kind: 'design', id: (p && p.design && p.design.id) || (created && created[0]) || 'design' }; },
    validate: function (world, p, ctx) {
      var e = roleErr(ctx, 'copy', 'edit designs'); if (e) return e;
      if (!SM()) return 'The studio is not loaded.';
      if (!isObj(p) || !isObj(p.design)) return 'Missing design.';
      var d = cleanDesign(p.design); if (!d) return 'This is not a design.';
      var bad = SM().validate(d).filter(function (i) { return i.level === 'error'; })[0];
      if (bad) return bad.text;
      if (p.restoreId !== undefined) return typeof p.restoreId === 'string' && !dslice(world, 'designs').byId[p.restoreId] ? null : 'That design already exists.';
      if (d.id && !dslice(world, 'designs').byId[d.id]) return 'That design no longer exists.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var d = cleanDesign(p.design), restore = typeof p.restoreId === 'string', cur = d.id && dslice(world, 'designs').byId[d.id];
      if (restore) { ctx.created.push(p.restoreId); dput(world, 'designs', assign({}, d, { id: p.restoreId })); return; }
      var id = cur ? cur.id : 'ds-' + nextSeq(world);
      if (!cur) ctx.created.push(id);
      dput(world, 'designs', assign({}, d, { id: id, version: (cur ? cur.version : 0) + 1, attached: cur ? cur.attached : undefined, agentLog: cur ? cur.agentLog : undefined, savedTick: ctx.tick, savedBy: actorOf(ctx) }));
    },
    inverse: function (world, p) {
      var cur = p.design && p.design.id && dslice(world, 'designs').byId[p.design.id];
      return cur ? [{ type: 'studio/save', payload: { design: U().clone(cur) } }] : [{ type: 'studio/remove', payload: { id: '$created:0' } }];
    },
    describe: function (world, p) { return 'You saved the design “' + ((p.design && p.design.name) || 'Untitled') + '”'; }
  });
  C.define('studio/attach', {
    by: ['user'], label: 'Attach design',
    entity: function (p) { return { kind: 'design', id: p && p.id }; },
    validate: function (world, p, ctx) {
      var e = roleErr(ctx, 'copy', 'edit designs') || dErr(world, p && p.id); if (e) return e;
      var t = p.to;
      if (t === null) return null;
      if (!isObj(t) || ['message', 'page'].indexOf(t.kind) < 0 || typeof t.id !== 'string') return 'Pick a message or a landing page.';
      if (t.kind === 'message' && !cmsg(world, t.id)) return 'That message no longer exists.';
      if (t.kind === 'page' && !pg(world, t.id)) return 'That page no longer exists.';
      return null;
    },
    reduce: function (world, p) {
      var d = dslice(world, 'designs').byId[p.id], n = assign({}, d);
      if (p.to === null) delete n.attached; else n.attached = { kind: p.to.kind, id: p.to.id, channel: p.to.channel || null };
      dput(world, 'designs', n);
    },
    inverse: function (world, p) { var d = dslice(world, 'designs').byId[p.id]; return [{ type: 'studio/attach', payload: { id: p.id, to: (d && d.attached) || null } }]; },
    describe: function (world, p) { return p.to ? 'You attached the design “' + dname(world, p.id) + '”' : 'You detached the design “' + dname(world, p.id) + '”'; }
  });
  C.define('studio/remove', {
    by: ['user'], label: 'Remove design',
    entity: function (p) { return { kind: 'design', id: p && p.id }; },
    validate: function (world, p, ctx) { return roleErr(ctx, 'copy', 'edit designs') || dErr(world, p && p.id); },
    reduce: function (world, p) {
      var s = dslice(world, 'designs'), byId = assign({}, s.byId); delete byId[p.id];
      world.content = assign({}, cslice(world), { designs: { byId: byId, order: s.order.filter(function (x) { return x !== p.id; }) } });
    },
    inverse: function (world, p) { var d = dslice(world, 'designs').byId[p.id]; return d ? [{ type: 'studio/save', payload: { design: U().clone(d), restoreId: p.id } }] : []; },
    describe: function (world, p) { return 'You removed the design “' + dname(world, p.id) + '”'; }
  });
  function modErr(node) { if (!isObj(node) || !SM() || !SM().TYPES[node.type]) return 'Pick a section to save.'; return null; }
  C.define('studio/moduleSave', {
    by: ['user'], label: 'Save section',
    entity: function (p, created) { return { kind: 'module', id: (created && created[0]) || 'module' }; },
    validate: function (world, p, ctx) {
      var e = roleErr(ctx, 'copy', 'save sections'); if (e) return e;
      if (!isObj(p) || !isObj(p.module)) return 'Missing section.';
      if (!p.module.name || typeof p.module.name !== 'string' || !p.module.name.trim()) return 'Give the section a name.';
      if (p.module.brandLocked) { e = roleErr(ctx, 'legal', 'lock a section to the brand'); if (e) return e; }
      return modErr(p.module.node);
    },
    reduce: function (world, p, ctx) {
      var id = 'md-' + nextSeq(world); ctx.created.push(id);
      dput(world, 'modules', { id: id, name: p.module.name.trim().slice(0, 60), node: U().clone(p.module.node), brandLocked: !!p.module.brandLocked, ver: 1, createdTick: ctx.tick, author: actorOf(ctx) });
    },
    inverse: function () { return [{ type: 'studio/moduleRemove', payload: { id: '$created:0' } }]; },
    describe: function (world, p) { return 'You saved the section “' + ((p.module && p.module.name) || '') + '”'; }
  });
  function swapModule(node, mod) {
    if (!isObj(node)) return node;
    if (node.module === mod.id) {
      var fresh = U().clone(mod.node); fresh.id = node.id; fresh.module = mod.id; fresh.moduleVer = mod.ver; if (mod.brandLocked) fresh.lock = 'brand';
      var n = { seq: 0 };   // keep inner ids stable: they are renumbered by position under this node's id
      (function rename(x, pre) { (x.children || []).forEach(function (c, i) { c.id = pre + '.' + i; rename(c, c.id); }); })(fresh, node.id);
      return fresh;
    }
    if (!node.children) return node;
    return assign({}, node, { children: node.children.map(function (c) { return swapModule(c, mod); }) });
  }
  C.define('studio/moduleUpdate', {
    by: ['user'], label: 'Update saved section',
    entity: function (p) { return { kind: 'module', id: p && p.id }; },
    validate: function (world, p, ctx) {
      var m = dslice(world, 'modules').byId[p && p.id];
      if (!m) return 'That saved section no longer exists.';
      if (m.brandLocked) { var e = roleErr(ctx, 'legal', 'edit a section locked to the brand'); if (e) return e; }
      return roleErr(ctx, 'copy', 'save sections') || modErr(p.node);
    },
    reduce: function (world, p, ctx) {
      var m = dslice(world, 'modules').byId[p.id], nm = assign({}, m, { node: U().clone(p.node), ver: m.ver + 1, updatedTick: ctx.tick });
      if (p.name) nm.name = String(p.name).trim().slice(0, 60) || m.name;
      dput(world, 'modules', nm);
      var ds = dslice(world, 'designs');
      ds.order.forEach(function (id) {
        var d = ds.byId[id], root = swapModule(d.root, nm);
        if (root !== d.root) dput(world, 'designs', assign({}, d, { root: root, version: d.version + 1 }));
      });
    },
    inverse: function (world, p) { var m = dslice(world, 'modules').byId[p.id]; return m ? [{ type: 'studio/moduleUpdate', payload: { id: p.id, node: U().clone(m.node), name: m.name } }] : []; },
    describe: function (world, p) { var m = dslice(world, 'modules').byId[p.id]; return 'You updated the saved section “' + (m ? m.name : p.id) + '” everywhere it is used'; }
  });
  C.define('studio/moduleRemove', {
    by: ['user'], label: 'Remove saved section',
    entity: function (p) { return { kind: 'module', id: p && p.id }; },
    validate: function (world, p, ctx) { return dslice(world, 'modules').byId[p && p.id] ? roleErr(ctx, 'copy', 'save sections') : 'That saved section no longer exists.'; },
    reduce: function (world, p) {
      var s = dslice(world, 'modules'), byId = assign({}, s.byId); delete byId[p.id];
      world.content = assign({}, cslice(world), { modules: { byId: byId, order: s.order.filter(function (x) { return x !== p.id; }) } });
    },
    inverse: function (world, p) { var m = dslice(world, 'modules').byId[p.id]; return m ? [{ type: 'studio/moduleSave', payload: { module: { name: m.name, node: U().clone(m.node), brandLocked: m.brandLocked } } }] : []; },
    describe: function () { return 'You removed a saved section'; }
  });
  C.define('studio/review', {
    by: ['user'], label: 'Review agent edit',
    entity: function (p) { return { kind: 'design', id: p && p.id }; },
    validate: function (world, p, ctx) {
      var e = roleErr(ctx, 'copy', 'edit designs') || dErr(world, p && p.id); if (e) return e;
      if (typeof p.prompt !== 'string' || !Array.isArray(p.accepted) || !Array.isArray(p.rejected)) return 'Missing review.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var d = dslice(world, 'designs').byId[p.id], log = (d.agentLog || []).concat([{ tick: ctx.tick, prompt: p.prompt.slice(0, 200), accepted: p.accepted.slice(0, 30).map(String), rejected: p.rejected.slice(0, 30).map(String), source: p.source === 'claude' ? 'claude' : 'rules' }]);
      dput(world, 'designs', assign({}, d, { agentLog: log.slice(-20) }));
    },
    inverse: function (world, p) { var d = dslice(world, 'designs').byId[p.id]; return [{ type: 'studio/setLog', payload: { id: p.id, log: U().clone((d && d.agentLog) || []) } }]; },
    describe: function (world, p) { return 'You reviewed an agent edit on “' + dname(world, p.id) + '” (' + p.accepted.length + ' accepted, ' + p.rejected.length + ' rejected)'; }
  });
  C.define('studio/setLog', {
    by: ['user'], label: 'Restore agent edit log',
    entity: function (p) { return { kind: 'design', id: p && p.id }; },
    validate: function (world, p) { return dErr(world, p && p.id) || (Array.isArray(p.log) ? null : 'Missing log.'); },
    reduce: function (world, p) { var d = dslice(world, 'designs').byId[p.id]; dput(world, 'designs', assign({}, d, { agentLog: p.log })); },
    inverse: function () { return []; },
    describe: function () { return 'You undid an agent edit review'; }
  });
  if (C.UNDO_TABLE) {
    C.UNDO_TABLE['studio/save'] = ['content', 'restores the previous design'];
    C.UNDO_TABLE['studio/attach'] = ['setting', 'restores the previous attachment'];
    C.UNDO_TABLE['studio/remove'] = ['content', 'brings the design back'];
    C.UNDO_TABLE['studio/moduleSave'] = ['create', 'removes the saved section'];
    C.UNDO_TABLE['studio/moduleUpdate'] = ['content', 'restores the section in every design'];
    C.UNDO_TABLE['studio/moduleRemove'] = ['content', 'brings the saved section back'];
    C.UNDO_TABLE['studio/review'] = ['setting', 'removes the review note'];
    C.UNDO_TABLE['studio/setLog'] = ['setting', 'restores the note'];
  }
  /* ================= Phase 6 lane M3: experiments and measurement settings (js/core/experiments.js) =================
     world.experiments = { order: [id], byId: {} } is created by the first experiment action; world.measure = { ver, lookbackDays, model } by measure/set.
     experiment/create {question, kind, hypothesis, target, variants, control, split, primary, guardrails, mde, alpha, power, plan}  a draft test card
     experiment/start {id}     moves a draft to running: sets the planned split on the campaign channel (the old split is kept) and starts counting from the next full day
     experiment/decide {id, decision: ship|keep|stop, variantId?}  the one decision at the end. ship needs a winner the readout supports; stop puts the old split back
     experiment/restore {id, exp, campaignId?, channel?, alloc?}   internal inverse of the three above
     measure/set {lookbackDays?, model?, holdoutPct?}  the attribution lookback and model, and (sample workspace only) the holdout share */
  function xsl(world) { return world.experiments || { order: [], byId: {} }; }
  function xput(world, exp) {
    var s = xsl(world), byId = assign({}, s.byId), order = s.order.slice();
    byId[exp.id] = exp;
    if (order.indexOf(exp.id) < 0) order.push(exp.id);
    world.experiments = { order: order, byId: byId };
  }
  function xdel(world, id) {
    var s = xsl(world), byId = assign({}, s.byId);
    delete byId[id];
    world.experiments = { order: s.order.filter(function (x) { return x !== id; }), byId: byId };
  }
  function xname(world, id) { var x = xsl(world).byId[id]; return x ? x.question : id; }
  function xRole(ctx, what) { return roleErr(ctx, 'approve', what); }
  function setChannelAlloc(world, cid, ch, alloc, ctx) {
    var c = camp(world, cid), al = assign({}, c.alloc), patch;
    if (alloc) al[ch] = assign({}, alloc); else delete al[ch];
    patch = { alloc: al };
    if (ctx.user) { var ca = assign({}, c.ctl && c.ctl.alloc); if (alloc) ca[ch] = assign({}, alloc); else delete ca[ch]; patch.ctl = assign({}, c.ctl, { alloc: ca }); }
    putCampaign(world, stamp(c, ctx, patch));
  }
  function xState(x) { return x ? U().clone(x) : null; }
  var X_PRIMARY = ['click_rate', 'conversion_rate', 'open_rate', 'revenue_per_person'];

  C.define('experiment/create', {
    by: ['user', 'agent:*'],
    label: 'Add a test',
    entity: function () { return undefined; },
    validate: function (world, p, ctx) {
      if (!isObj(p)) return 'Missing test details.';
      if (typeof p.question !== 'string' || p.question.trim().length < 6) return 'Write the question the test answers.';
      if (p.question.length > 160) return 'Keep the question under 160 characters.';
      if (p.hypothesis !== undefined && (typeof p.hypothesis !== 'string' || p.hypothesis.length > 300)) return 'Keep the hypothesis under 300 characters.';
      if (p.kind !== 'variants' && p.kind !== 'holdout') return 'A test compares variants or measures a holdout.';
      if (!isObj(p.target) || !camp(world, p.target.campaignId)) return 'Pick a campaign for the test.';
      if (!(isNum(p.mde) && p.mde >= 0.01 && p.mde <= 1)) return 'The smallest change worth finding is 1% to 100%.';
      if (xsl(world).order.length >= 40) return 'That is a lot of tests. Remove some first.';
      if (p.kind === 'holdout') return null;
      var c = camp(world, p.target.campaignId), ch = p.target.channel;
      if (CH().OWNED.indexOf(ch) < 0 || c.channels.indexOf(ch) < 0) return 'Pick an email, SMS or push channel this campaign uses.';
      if (!Array.isArray(p.variants) || p.variants.length < 2 || p.variants.length > 6) return 'A test compares two to six variants.';
      for (var i = 0; i < p.variants.length; i++) {
        var v = variant(world, p.variants[i]);
        if (!v || v.campaignId !== c.id || v.channel !== ch) return 'A variant in this test is not on this channel.';
        if (p.variants.indexOf(p.variants[i]) !== i) return 'A variant appears twice.';
      }
      if (p.variants.indexOf(p.control) < 0) return 'Pick which variant is the one to beat.';
      if (!isObj(p.split)) return 'Missing split.';
      var sum = 0;
      for (var j = 0; j < p.variants.length; j++) { var s = p.split[p.variants[j]]; if (!(isNum(s) && s > 0)) return 'Every variant needs a share of the traffic.'; sum += s; }
      if (Math.abs(sum - 1) > 0.01) return 'The shares must add up to 100%.';
      if (X_PRIMARY.indexOf(p.primary) < 0 || !MC.experiments || !MC.experiments.METRICS[p.primary]) return 'Pick the result that decides the test.';
      if (MC.experiments.METRICS[p.primary].channels.indexOf(ch) < 0) return MC.experiments.METRICS[p.primary].name + ' is not measured on ' + chLabel(ch) + '.';
      if (!Array.isArray(p.guardrails) || p.guardrails.some(function (g) { return !MC.experiments.METRICS[g] || g === p.primary; })) return 'Unknown guardrail.';
      if (MC.experiments.active(world, c.id, ch)) return 'This channel already has a test.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var id = 'x-' + nextSeq(world);
      var exp = { id: id, question: p.question.trim(), kind: p.kind, hypothesis: (p.hypothesis || '').trim(), target: { campaignId: p.target.campaignId, channel: p.kind === 'holdout' ? null : p.target.channel },
        variants: p.kind === 'holdout' ? [] : p.variants.slice(), control: p.kind === 'holdout' ? null : p.control, split: p.kind === 'holdout' ? {} : assign({}, p.split),
        primary: p.primary, guardrails: (p.guardrails || []).slice(), mde: p.mde, alpha: isNum(p.alpha) ? p.alpha : 0.05, power: isNum(p.power) ? p.power : 0.8,
        plan: isObj(p.plan) ? assign({}, p.plan) : null, status: 'draft', createdTick: ctx.tick, createdBy: ctx.by || ctx.origin, startTick: null, endTick: null, priorAlloc: null, decision: null, ver: 1 };
      xput(world, exp);
      ctx.created.push(id);
    },
    inverse: function () { return [{ type: 'experiment/restore', payload: { id: '$created:0', exp: null } }]; },
    describe: function (world, p) { return 'You added the test “' + (p && p.question) + '”'; }
  });

  C.define('experiment/start', {
    by: ['user', 'agent:*'],
    label: 'Start a test',
    entity: function () { return undefined; },
    validate: function (world, p, ctx) {
      var re = xRole(ctx, 'start tests'); if (re) return re;
      var x = xsl(world).byId[p && p.id];
      if (!x) return 'That test no longer exists.';
      if (x.status !== 'draft') return 'This test has already started.';
      var c = camp(world, x.target.campaignId);
      if (!c) return 'The campaign for this test is gone.';
      if (x.kind === 'holdout') return c.status === 'draft' ? 'The campaign has not started, so there is nothing to measure yet.' : null;
      if (c.status !== 'live') return 'The campaign is ' + c.status + '. A test starts while it is live.';
      if (c.channelPaused && c.channelPaused[x.target.channel]) return chLabel(x.target.channel) + ' is paused on this campaign.';
      for (var i = 0; i < x.variants.length; i++) { var v = variant(world, x.variants[i]); if (!v || v.status !== 'live') return 'Variant ' + (v ? v.name : '') + ' is not live, so it can not take traffic.'; }
      var o = xsl(world).order;
      for (var k = 0; k < o.length; k++) { var y = xsl(world).byId[o[k]]; if (y.id !== x.id && y.status === 'running' && y.kind === 'variants' && y.target.campaignId === c.id && y.target.channel === x.target.channel) return 'Another test is already running on this channel.'; }
      return null;
    },
    reduce: function (world, p, ctx) {
      var x = xsl(world).byId[p.id], c = camp(world, x.target.campaignId), prior = null;
      if (x.kind === 'variants') {
        prior = c.alloc[x.target.channel] ? assign({}, c.alloc[x.target.channel]) : null;
        var a = {};
        variantsOf(world, c.id, x.target.channel).forEach(function (v) { a[v.id] = 0; });
        x.variants.forEach(function (id) { a[id] = x.split[id]; });
        setChannelAlloc(world, c.id, x.target.channel, a, ctx);
      }
      xput(world, assign({}, x, { status: 'running', startTick: ctx.tick, priorAlloc: prior, ver: x.ver + 1 }));
    },
    inverse: function (world, p) {
      var x = xsl(world).byId[p.id];
      if (!x) return [];
      var c = camp(world, x.target.campaignId), out = { id: x.id, exp: xState(x) };
      if (x.kind === 'variants' && c) { out.campaignId = c.id; out.channel = x.target.channel; out.alloc = c.alloc[x.target.channel] ? assign({}, c.alloc[x.target.channel]) : null; }
      return [{ type: 'experiment/restore', payload: out }];
    },
    describe: function (world, p) { return 'You started the test “' + xname(world, p.id) + '”'; }
  });

  C.define('experiment/decide', {
    by: ['user'],
    label: 'Decide a test',
    entity: function () { return undefined; },
    validate: function (world, p, ctx) {
      var re = xRole(ctx, 'decide tests'); if (re) return re;
      var x = xsl(world).byId[p && p.id];
      if (!x) return 'That test no longer exists.';
      if (x.status !== 'running') return 'Only a running test can be decided.';
      if (['ship', 'keep', 'stop', 'conclude', 'abandon'].indexOf(p.decision) < 0) return 'Choose ship, keep running, stop, conclude or abandon.';   /* P8-G */
      if (p.reason !== undefined && (typeof p.reason !== 'string' || p.reason.length > 240)) return 'Keep the reason to one sentence, under 240 characters.';   /* P8-G */
      if (p.decision === 'ship') {
        if (x.kind !== 'variants') return 'Only a test of variants can ship a winner.';
        var r = MC.experiments.readout(world, x);
        if (!r || r.state !== 'winner' || r.winner !== p.variantId) return 'There is no winner yet. A test can only ship a variant once every variant has its planned sample and the range clears zero.';
      }
      return null;
    },
    reduce: function (world, p, ctx) {
      var x = xsl(world).byId[p.id], r = MC.experiments.readout(world, x), note = { tick: ctx.tick, kind: p.decision, by: ctx.by || ctx.origin, state: r ? r.state : null };
      if (p.decision === 'keep') { xput(world, assign({}, x, { checks: (x.checks || []).concat([note]).slice(-12), ver: x.ver + 1 })); return; }
      var res = { state: r ? r.state : null, headline: r ? r.headline : '', tick: ctx.tick };
      /* P8-G: the record that goes to Learnings: how many were behind it and the effect with its range, as it stood when it was decided */
      if (r) { res.n = r.minN || (r.lift && r.lift.nControl) || 0; var lead0 = (r.compare || []).filter(function (c) { return c.rel; })[0]; if (lead0) res.effect = { value: lead0.rel.value, lo: lead0.rel.lo, hi: lead0.rel.hi }; else if (r.lift) res.effect = { value: r.lift.liftPct / 100, lo: r.lift.lo / 100, hi: r.lift.hi / 100 }; res.method = 'fixed'; res.srm = r.srm ? !!r.srm.flagged : null; }
      if (x.kind === 'variants') {
        if (p.decision === 'ship') {
          var a = {};
          variantsOf(world, x.target.campaignId, x.target.channel).forEach(function (v) { a[v.id] = v.id === p.variantId ? 1 : 0; });
          setChannelAlloc(world, x.target.campaignId, x.target.channel, a, ctx);
        } else if (x.priorAlloc && allocSum(x.priorAlloc) > 0) {
          setChannelAlloc(world, x.target.campaignId, x.target.channel, x.priorAlloc, ctx);
        }
      }
      xput(world, assign({}, x, { status: p.decision === 'ship' ? 'decided' : 'stopped', endTick: ctx.tick, decision: { kind: p.decision, variantId: p.variantId || null, tick: ctx.tick, reason: (p.reason || '').trim(), by: ctx.by || ctx.origin }, result: res, ver: x.ver + 1 }));   /* P8-G: + reason, who */
    },
    inverse: function (world, p) {
      var x = xsl(world).byId[p.id];
      if (!x) return [];
      var c = camp(world, x.target.campaignId), out = { id: x.id, exp: xState(x) };
      if (x.kind === 'variants' && c) { out.campaignId = c.id; out.channel = x.target.channel; out.alloc = c.alloc[x.target.channel] ? assign({}, c.alloc[x.target.channel]) : null; }
      return [{ type: 'experiment/restore', payload: out }];
    },
    describe: function (world, p) {
      var w = { ship: 'shipped the winner of', keep: 'kept running', stop: 'stopped', conclude: 'concluded', abandon: 'abandoned' }[p.decision] || 'decided';   /* P8-G */
      return 'You ' + w + ' the test “' + xname(world, p.id) + '”';
    }
  });

  C.define('experiment/restore', {
    by: ['user', 'agent:*'],
    label: 'Restore a test',
    entity: function () { return undefined; },
    validate: function (world, p) {
      if (!isObj(p) || typeof p.id !== 'string') return 'Missing test.';
      if (p.exp !== null && !isObj(p.exp)) return 'Missing test state.';
      if (p.campaignId !== undefined && !camp(world, p.campaignId)) return 'The campaign is gone.';
      return null;
    },
    reduce: function (world, p, ctx) {
      if (p.campaignId !== undefined && p.channel) setChannelAlloc(world, p.campaignId, p.channel, p.alloc && allocSum(p.alloc) > 0 ? p.alloc : null, ctx);
      if (p.exp === null) xdel(world, p.id); else xput(world, assign({}, p.exp, { ver: ((xsl(world).byId[p.id] || p.exp).ver || 0) + 1 }));
    },
    inverse: function (world, p) {
      var x = xsl(world).byId[p.id], c = p.campaignId !== undefined ? camp(world, p.campaignId) : null, out = { id: p.id, exp: xState(x) };
      if (c) { out.campaignId = c.id; out.channel = p.channel; out.alloc = c.alloc[p.channel] ? assign({}, c.alloc[p.channel]) : null; }
      return [{ type: 'experiment/restore', payload: out }];
    },
    describe: function (world, p) { return p.exp === null ? 'You removed a test' : 'You put the test “' + (p.exp.question || p.id) + '” back as it was'; }
  });

  /* ================= P8-G: exploratory cuts of a test. Looking at a slice of a test is a logged, countable act (the more cuts looked at, the more false alarms),
     so the page can say how many were looked at. experiment/cut {id, cut}: records that this cut was looked at (once per cut). ================= */
  C.define('experiment/cut', {
    by: ['user'],
    label: 'Look at a cut of a test',
    entity: function () { return undefined; },
    validate: function (world, p) {
      var x = xsl(world).byId[p && p.id];
      if (!x) return 'That test no longer exists.';
      if (!MC.experiments || !MC.experiments.CUTS || !MC.experiments.CUTS.some(function (c) { return c.id === p.cut; })) return 'Unknown cut.';
      return null;
    },
    reduce: function (world, p) {
      var x = xsl(world).byId[p.id], cuts = (x.cuts || []).slice();
      if (cuts.indexOf(p.cut) < 0) cuts.push(p.cut);
      xput(world, assign({}, x, { cuts: cuts, ver: x.ver + 1 }));
    },
    inverse: function (world, p) { var x = xsl(world).byId[p.id]; return x ? [{ type: 'experiment/restore', payload: { id: x.id, exp: xState(x) } }] : []; },
    describe: function (world, p) { return 'You looked at a cut of the test “' + xname(world, p.id) + '”'; }
  });
  if (C.UNDO_TABLE) C.UNDO_TABLE['experiment/cut'] = ['setting', 'forgets that this cut was looked at'];

  C.define('measure/set', {
    by: ['user'],
    label: 'Change measurement settings',
    entity: function () { return undefined; },
    validate: function (world, p, ctx) {
      var re = roleErr(ctx, 'settings', 'change measurement settings'); if (re) return re;
      if (!isObj(p) || !sortedKeys(p).length) return 'Nothing to change.';
      var ks = sortedKeys(p);
      for (var i = 0; i < ks.length; i++) if (['lookbackDays', 'model', 'holdoutPct'].indexOf(ks[i]) < 0) return 'Field ' + ks[i] + ' can’t be set here.';
      if (p.lookbackDays !== undefined && [1, 3, 7, 14, 30].indexOf(p.lookbackDays) < 0) return 'The lookback is 1, 3, 7, 14 or 30 days.';
      if (p.model !== undefined && ['last', 'first', 'linear', 'position', 'decay'].indexOf(p.model) < 0) return 'Unknown attribution model.';
      if (p.holdoutPct !== undefined) {
        if (world.meta && world.meta.real) return 'This workspace sets its holdout in Settings, Measurement.';
        if (!(isInt(p.holdoutPct) && p.holdoutPct >= 1 && p.holdoutPct <= 20)) return 'The holdout is 1 to 20 percent.';
      }
      return null;
    },
    reduce: function (world, p, ctx) {
      var m = world.measure || { ver: 0, lookbackDays: null, model: null }, patch = {};
      if (p.lookbackDays !== undefined) patch.lookbackDays = p.lookbackDays;
      if (p.model !== undefined) patch.model = p.model;
      world.measure = assign({}, m, patch, { ver: (m.ver || 0) + 1, updatedTick: ctx.tick });
      if (p.holdoutPct !== undefined) world.meta = assign({}, world.meta, { universalHoldoutPct: p.holdoutPct });
    },
    inverse: function (world, p) {
      var m = world.measure || {}, prior = {};
      if (p.lookbackDays !== undefined) prior.lookbackDays = m.lookbackDays || 7;
      if (p.model !== undefined) prior.model = m.model || 'last';
      if (p.holdoutPct !== undefined) prior.holdoutPct = (world.meta && isNum(world.meta.universalHoldoutPct)) ? world.meta.universalHoldoutPct : 5;
      return Object.keys(prior).length ? [{ type: 'measure/set', payload: prior }] : [];
    },
    describe: function (world, p) {
      var bits = [];
      if (p.lookbackDays !== undefined) bits.push('the attribution lookback to ' + p.lookbackDays + (p.lookbackDays === 1 ? ' day' : ' days'));
      if (p.model !== undefined) bits.push('the attribution model');
      if (p.holdoutPct !== undefined) bits.push('the holdout to ' + p.holdoutPct + '%');
      return 'You set ' + (bits.join(' and ') || 'the measurement settings');
    }
  });
  if (C.UNDO_TABLE) {
    C.UNDO_TABLE['experiment/create'] = ['create', 'removes the test'];
    C.UNDO_TABLE['experiment/start'] = ['setting', 'puts the earlier traffic split back'];
    C.UNDO_TABLE['experiment/decide'] = ['setting', 'puts the test and the traffic split back'];
    C.UNDO_TABLE['experiment/restore'] = ['setting', 'puts the test back as it was'];
    C.UNDO_TABLE['measure/set'] = ['setting', 'restores the previous measurement settings'];
  }
})();
