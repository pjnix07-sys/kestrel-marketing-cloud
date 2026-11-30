/* Marketing Cloud - MC.admin: customer-view state (identity merges, notes, erasures), workspace admin (custom roles with a permission
   matrix, retention) and connections and data (field maps, sync schedules, backfills, error queue, data model, CSV templates)
   (Phase 7 wave 2, lane W6; docs/GAPS-PLAN.md F16, F22, F23). The Data and Deliverability Steward owns the identity and error duties.

   State: world.admin = { roles:{byId,order}, retention:{eventsDays,...}, links:{byId,order}, merged:{profileId:linkId}, notes:{profileId:[{id,tick,by,text}]},
   erased:{profileId:{tick,by}}, maps:{connector:[{from,to,transform}]}, schedules:{connector:{everyHours,paused}}, backfills:[{id,connector,since,tick}],
   errors:{byId,order}, model:{events:{name:def}, attributes:{key:def}}, templates:{byId,order}, seq }. Created on first use. Logged catalog actions:
     admin/role {id?, name, perms[]}   admin/roleRemove {id}   admin/retention {policy}
     admin/note {profile, text}   admin/noteRemove {profile, id}   admin/merge {keep, merge[]}   admin/split {link}   admin/erase {profile, confirm}
     admin/map {connector, fields[]}   admin/schedule {connector, everyHours, paused}   admin/backfill {connector, since}
     admin/errorAdd {source, kind, message}   admin/errorRetry {id}   admin/errorDrop {id}
     admin/model {kind, name, description?, type?, pii?, properties?}   admin/modelRemove {kind, name}   admin/template {id?, name, mapping}   admin/templateRemove {id}
   Everything below the actions is a pure function of the world passed in (never the live store), so replay reproduces it. In a real workspace the
   same actions are logged and the server (server/src/admin.js) is the authority for what it owns; the sample workspace has only the actions. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var AD = MC.admin = MC.admin || {};
  var assign = Object.assign;

  function C() { return MC.catalog; }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }
  function clean(s, n) { return typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, n) : ''; }
  function plural(n, a, b) { return (MC.fmt && MC.fmt.num ? MC.fmt.num(n) : String(n)) + ' ' + (n === 1 ? a : (b || a + 's')); }
  function clone(o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); }
  function stamp(t) { return MC.fmt && MC.fmt.stamp ? MC.fmt.stamp(t) : 'hour ' + t; }

  var EMPTY = { roles: { byId: {}, order: [] }, retention: {}, links: { byId: {}, order: [] }, merged: {}, notes: {}, erased: {}, maps: {}, schedules: {}, backfills: [],
    errors: { byId: {}, order: [] }, model: { events: {}, attributes: {} }, templates: { byId: {}, order: [] }, seq: 0 };
  AD.slice = function (w) { return (w && w.admin) || EMPTY; };
  function put(w, patch) { w.admin = assign({}, AD.slice(w), patch); }
  function nextId(w, pre) { var s = AD.slice(w), n = (s.seq || 0) + 1; put(w, { seq: n }); return pre + n; }

  /* ======================= permissions ======================= */
  // The vocabulary matches the server (server/src/admin.js PERMS). Built-in roles are fixed; custom roles are made here.
  AD.PERMS = [
    { id: 'view', label: 'See the workspace', text: 'Read everything that isn’t restricted below' },
    { id: 'campaigns', label: 'Change campaigns and goals', text: 'Create and edit campaigns, audiences, content and goals' },
    { id: 'send', label: 'Send messages', text: 'Send to customers and test addresses' },
    { id: 'data', label: 'Change customer data', text: 'Import customers, record events and consent, merge identities' },
    { id: 'connections', label: 'Manage connections', text: 'Connect services, field mappings, schedules and the error queue' },
    { id: 'people', label: 'Manage people and access', text: 'Invite people, give out access, change roles and security' },
    { id: 'export', label: 'Export and erase data', text: 'Workspace export, GDPR export and erase' },
    { id: 'audit', label: 'Read the audit log', text: 'See who did what' },
    { id: 'admin', label: 'Other admin', text: 'Retention, data model and workspace settings' }
  ];
  AD.PERM_IDS = AD.PERMS.map(function (p) { return p.id; });
  AD.BUILTIN = [
    { id: 'owner', name: 'Owner', perms: AD.PERM_IDS.slice() },
    { id: 'editor', name: 'Editor', perms: ['view', 'campaigns', 'send', 'data', 'connections', 'audit'] },
    { id: 'viewer', name: 'Viewer', perms: ['view', 'audit'] }
  ];
  AD.roles = function (w) { var r = AD.slice(w).roles; return r.order.map(function (id) { return r.byId[id]; }); };
  AD.allRoles = function (w) { return AD.BUILTIN.map(function (b) { return assign({ builtin: true }, b); }).concat(AD.roles(w)); };
  AD.can = function (w, roleId, perm) { var r = AD.allRoles(w).filter(function (x) { return x.id === roleId; })[0]; return !!r && r.perms.indexOf(perm) >= 0; };
  // "What would this role be able to do?" in plain sentences, for the readback beside the matrix.
  AD.describeRole = function (perms) {
    var has = AD.PERMS.filter(function (p) { return perms.indexOf(p.id) >= 0; }), no = AD.PERMS.filter(function (p) { return perms.indexOf(p.id) < 0; });
    if (!has.length) return 'Can’t do anything yet.';
    return 'Can ' + has.map(function (p) { return p.label.toLowerCase(); }).join(', ') + (no.length ? '. Can’t ' + no.map(function (p) { return p.label.toLowerCase(); }).join(', ') : '') + '.';
  };

  /* ======================= identities (customer view) ======================= */
  function pIndex(w, id) {
    var P = w && w.profiles; if (!P || !P.id) return -1;
    if (!P._idx || P._idxN !== P.n) { var m = {}; for (var i = 0; i < P.n; i++) m[P.id[i]] = i; try { Object.defineProperty(P, '_idx', { value: m, writable: true, configurable: true, enumerable: false }); Object.defineProperty(P, '_idxN', { value: P.n, writable: true, configurable: true, enumerable: false }); } catch (e) { return -1; } }
    var v = P._idx[id]; return v === undefined ? -1 : v;
  }
  AD.indexOf = pIndex;
  AD.mergedInto = function (w, id) { var l = AD.slice(w).merged[id]; return l ? AD.slice(w).links.byId[l].keep : null; };
  AD.linkedTo = function (w, id) {   // the records folded into this customer, newest link first
    var s = AD.slice(w); return s.links.order.map(function (l) { return s.links.byId[l]; }).filter(function (l) { return l.keep === id && !l.undone; });
  };
  AD.notes = function (w, id) { return (AD.slice(w).notes[id] || []).slice().reverse(); };
  AD.isErased = function (w, id) { return !!AD.slice(w).erased[id]; };
  // Likely duplicates: same address key when the workspace holds address keys (connected workspaces do). The sample holds none, so it says so.
  AD.candidates = function (w, limit) {
    var P = w && w.profiles, out = [], s = AD.slice(w);
    if (!P || !P.emailKey) return { available: false, pairs: [] };
    var seen = Object.create(null), n = P.n;
    for (var i = 0; i < n && out.length < (limit || 50); i++) {
      var k = P.emailKey[i]; if (!k) continue;
      var id = P.id[i]; if (s.merged[id] || s.erased[id]) continue;
      if (seen[k] !== undefined) out.push({ keep: P.id[seen[k]], merge: id, basis: 'same address' }); else seen[k] = i;
    }
    return { available: true, pairs: out };
  };

  /* ======================= connections and data: pure facts ======================= */
  var CONNECTORS = [
    { id: 'shopify', label: 'Shopify store', fields: ['order_total', 'total_price', 'email', 'sku', 'customer_id', 'created_at'], targets: ['order_total', 'email', 'sku', 'customer_id', 'ordered_at'] },
    { id: 'email', label: 'Email service', fields: ['opened', 'clicked', 'bounced', 'email', 'sent_at'], targets: ['opened', 'clicked', 'bounced', 'email', 'sent_at'] },
    { id: 'sms', label: 'SMS service', fields: ['delivered', 'phone', 'body', 'sent_at'], targets: ['delivered', 'phone', 'message_body', 'sent_at'] },
    { id: 'http', label: 'Product feed (HTTP)', fields: ['sku', 'title', 'price', 'updated_at'], targets: ['sku', 'title', 'price', 'updated_at'] }   /* P9-E (M-8) */
  ];
  AD.CONNECTORS = CONNECTORS;
  AD.TRANSFORMS = [['none', 'As it arrives'], ['lowercase', 'Lower case'], ['uppercase', 'Upper case'], ['trim', 'Trim spaces'], ['number', 'As a number'], ['date', 'As a date']];
  AD.SCHEDULE_HOURS = [[1, 'Every hour'], [2, 'Every 2 hours'], [6, 'Every 6 hours'], [12, 'Every 12 hours'], [24, 'Every day'], [168, 'Every week']];
  // Fields a source currently sends, from the sample connections the autonomy layer describes.
  AD.sourceFields = function (w, connector) {
    var A = MC.autonomy; if (!A || !A.sampleConnections) return null;
    var ids = { shopify: 'sample-store', email: 'sample-email', sms: 'sample-sms', http: 'sample-feed' }, c = A.sampleConnections(w).filter(function (x) { return x.id === ids[connector]; })[0];
    return c ? c.current.map(function (f) { return f.name; }) : null;
  };
  // Mapped source fields that the source no longer sends (the Steward's mapping-drift duty).
  AD.mappingDrift = function (w) {
    var s = AD.slice(w), out = [];
    Object.keys(s.maps).sort().forEach(function (cn) {
      var cur = AD.sourceFields(w, cn); if (!cur) return;
      (s.maps[cn] || []).forEach(function (f) { if (cur.indexOf(f.from) < 0) out.push({ connector: cn, from: f.from, to: f.to }); });
    });
    return out;
  };
  // The error queue: what the sample sources would have in it (derived, so deterministic), overlaid with what was done to each entry.
  AD.errors = function (w) {
    var s = AD.slice(w), out = [];
    if (!(w && w.meta && w.meta.real) && MC.autonomy && MC.autonomy.sampleConnections) {
      MC.autonomy.sampleConnections(w).forEach(function (c) {
        var id = 'se-' + c.id;
        if (c.status === 'error') out.push({ id: id, source: c.provider, kind: 'sync', message: c.error, state: 'open', retries: 0, tick: null, auth: true, sample: true });
        else if (c.lastSyncHoursAgo > c.scheduleHours * 3) out.push({ id: id, source: c.provider, kind: 'sync', message: 'Last sync was ' + c.lastSyncHoursAgo + ' hours ago; it should run every ' + c.scheduleHours + '.', state: 'open', retries: 0, tick: null, sample: true });
      });
    }
    out = out.map(function (e) { var o = s.errors.byId[e.id]; return o ? assign({}, e, o) : e; });
    s.errors.order.forEach(function (id) { var e = s.errors.byId[id]; if (e && e.added) out.push(e); });
    return out;
  };
  AD.openErrors = function (w) { return AD.errors(w).filter(function (e) { return e.state === 'open'; }); };
  // Last payloads the sample's sources would have sent, already masked (a real workspace reads the server's inbox).
  AD.sampleInbox = function () {
    return [
      { id: 'wi-1', provider: 'shopify', verified: true, status: 200, at: 'Today', headers: { 'x-shopify-topic': 'orders/create' }, payload: { id: 1042, email: 'a•••@e•••.com', total_price: '58.00', currency: 'USD', line_items: [{ sku: 'BT-204', quantity: 1 }] } },
      { id: 'wi-2', provider: 'twilio', verified: true, status: 200, at: 'Today', headers: { 'x-twilio-signature': 'f3a9c1…' }, payload: { From: '•••• 67', Body: 'STOP', MessageSid: 'SM•••' } },
      { id: 'wi-3', provider: 'shopify', verified: false, status: 401, at: 'Yesterday', headers: { 'x-shopify-hmac-sha256': 'a1b2c3…' }, payload: { id: 1041, email: 'b•••@e•••.com', note: 'Rejected: the signature did not match' } }
    ];
  };

  /* ======================= actions ======================= */
  function defs() {
    var Cat = C();
    function d(type, def) { def.by = def.by || ['user']; def.entity = def.entity || function () { return undefined; }; Cat.define(type, def); }
    function admErr(ctx, what) {
      if (ctx.user && ctx.by && !Cat.can(ctx.by, 'settings')) return 'Only an admin can ' + what + '.';
      return null;
    }
    function profErr(w, id) { return typeof id === 'string' && pIndex(w, id) >= 0 ? null : 'That customer isn’t available.'; }

    d('admin/role', {
      label: 'Custom role',
      validate: function (w, p, ctx) {
        var e = admErr(ctx, 'change roles'); if (e) return e;
        if (!isObj(p) || !clean(p.name, 60)) return 'Name the role.';
        if (!Array.isArray(p.perms) || p.perms.some(function (x) { return AD.PERM_IDS.indexOf(x) < 0; })) return 'Pick permissions from the list.';
        var s = AD.slice(w), nm = clean(p.name, 60).toLowerCase();
        if (AD.BUILTIN.some(function (b) { return b.name.toLowerCase() === nm; })) return 'That name is a built-in role.';
        if (s.roles.order.some(function (id) { return id !== p.id && s.roles.byId[id].name.toLowerCase() === nm; })) return 'A role with that name already exists.';
        if (p.id !== undefined && !s.roles.byId[p.id]) return 'That role is gone.';
        if (p.id === undefined && s.roles.order.length >= 20) return 'Twenty custom roles is the limit.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var s = AD.slice(w), id = p.id, byId = assign({}, s.roles.byId), order = s.roles.order.slice();
        if (id === undefined) { id = nextId(w, 'role-'); ctx.created.push(id); s = AD.slice(w); order = s.roles.order.slice(); byId = assign({}, s.roles.byId); order.push(id); }
        byId[id] = { id: id, name: clean(p.name, 60), perms: AD.PERM_IDS.filter(function (x) { return p.perms.indexOf(x) >= 0; }), tick: ctx.tick };
        put(w, { roles: { byId: byId, order: order } });
      },
      inverse: function (w, p) {
        if (p.id === undefined) return [{ type: 'admin/roleRemove', payload: { id: '$created:0' } }];
        var r = AD.slice(w).roles.byId[p.id]; return r ? [{ type: 'admin/role', payload: { id: r.id, name: r.name, perms: r.perms.slice() } }] : [];
      },
      describe: function (w, p) { return 'You ' + (p.id ? 'changed' : 'made') + ' the role ' + clean(p.name, 60); }
    });
    d('admin/roleRemove', {
      label: 'Remove custom role',
      validate: function (w, p, ctx) { var e = admErr(ctx, 'remove roles'); if (e) return e; return p && AD.slice(w).roles.byId[p.id] ? null : 'That role is already gone.'; },
      reduce: function (w, p) { var s = AD.slice(w), byId = assign({}, s.roles.byId); delete byId[p.id]; put(w, { roles: { byId: byId, order: s.roles.order.filter(function (x) { return x !== p.id; }) } }); },
      inverse: function (w, p) { var r = AD.slice(w).roles.byId[p.id]; return r ? [{ type: 'admin/role', payload: { name: r.name, perms: r.perms.slice() } }] : []; },
      describe: function () { return 'You removed a custom role'; }
    });
    d('admin/retention', {
      label: 'Data retention', by: ['user', 'agent:architect'],   /* P9-E: the Architect may propose it; a person approves */
      validate: function (w, p, ctx) {
        var e = admErr(ctx, 'change retention'); if (e) return e;
        if (!isObj(p) || !isObj(p.policy)) return 'Send the retention policy.';
        var bad = Object.keys(p.policy).filter(function (k) { return ['eventsDays', 'sendsDays', 'auditDays', 'webhooksDays', 'errorsDays'].indexOf(k) < 0; })[0];
        if (bad) return 'Unknown retention setting: ' + bad + '. Consent records are never deleted by retention.';
        var v = Object.keys(p.policy).filter(function (k) { var n = p.policy[k]; return !(isInt(n) && n >= 7 && n <= 3650); })[0];
        return v ? 'Keep each kind of record for 7 to 3650 days, or leave it blank to keep it.' : null;
      },
      reduce: function (w, p) { put(w, { retention: assign({}, p.policy) }); },
      inverse: function (w) { return [{ type: 'admin/retention', payload: { policy: assign({}, AD.slice(w).retention) } }]; },
      describe: function (w, p) { var n = Object.keys(p.policy).length; return 'You ' + (n ? 'set retention for ' + plural(n, 'kind of record') : 'turned retention off'); }
    });

    /* ---- customer view ---- */
    d('admin/note', {
      label: 'Add a note',
      validate: function (w, p) { var e = profErr(w, p && p.profile); if (e) return e; var t = clean(p.text, 2000); return t ? (AD.slice(w).notes[p.profile] || []).length >= 100 ? 'A hundred notes is the limit for one customer.' : null : 'Write the note.'; },
      reduce: function (w, p, ctx) { var s = AD.slice(w), id = nextId(w, 'nt-'), n = assign({}, AD.slice(w).notes), l = (n[p.profile] || []).concat([{ id: id, tick: ctx.tick, by: ctx.by || 'user', text: clean(p.text, 2000) }]); n[p.profile] = l; put(w, { notes: n }); ctx.created.push(id); },
      inverse: function (w, p) { return [{ type: 'admin/noteRemove', payload: { profile: p.profile, id: '$created:0' } }]; },
      describe: function () { return 'You added a note to a customer'; }
    });
    d('admin/noteRemove', {
      label: 'Remove a note',
      validate: function (w, p) { return p && (AD.slice(w).notes[p.profile] || []).some(function (x) { return x.id === p.id; }) ? null : 'That note is already gone.'; },
      reduce: function (w, p) { var n = assign({}, AD.slice(w).notes); n[p.profile] = n[p.profile].filter(function (x) { return x.id !== p.id; }); if (!n[p.profile].length) delete n[p.profile]; put(w, { notes: n }); },
      inverse: function (w, p) { var x = (AD.slice(w).notes[p.profile] || []).filter(function (y) { return y.id === p.id; })[0]; return x ? [{ type: 'admin/note', payload: { profile: p.profile, text: x.text } }] : []; },
      describe: function () { return 'You removed a note'; }
    });
    d('admin/merge', {
      by: ['user', 'agent:*'], label: 'Merge identities',
      validate: function (w, p, ctx) {
        if (ctx.user && ctx.by && !Cat.can(ctx.by, 'submit')) return 'Your role can’t merge customers.';
        var e = profErr(w, p && p.keep); if (e) return e;
        if (!Array.isArray(p.merge) || !p.merge.length || p.merge.length > 10) return 'Pick one to ten records to merge in.';
        var s = AD.slice(w);
        for (var i = 0; i < p.merge.length; i++) {
          var m = p.merge[i]; e = profErr(w, m); if (e) return e;
          if (m === p.keep) return 'A customer can’t be merged into themselves.';
          if (s.merged[m]) return 'One of those is already merged into someone.';
          if (s.merged[p.keep]) return 'The record you are keeping was itself merged into another.';
          if (s.erased[m] || s.erased[p.keep]) return 'An erased record can’t be merged.';
        }
        return null;
      },
      reduce: function (w, p, ctx) {
        var P = w.profiles, k = pIndex(w, p.keep), s = AD.slice(w), byId = assign({}, s.links.byId), order = s.links.order.slice(), merged = assign({}, s.merged);
        p.merge.forEach(function (mid) {
          var m = pIndex(w, mid), id = nextId(w, 'lk-'); s = AD.slice(w);
          var saved = { kc: P.consent[k], ku: P.unsub[k], mc: P.consent[m], mu: P.unsub[m] };
          // Messaging reads the kept record only: it takes both consents, and anyone who unsubscribed anywhere stays unsubscribed.
          P.consent[k] = P.consent[k] | P.consent[m]; P.unsub[k] = P.unsub[k] | P.unsub[m]; P.consent[m] = 0;
          byId[id] = { id: id, keep: p.keep, merged: mid, tick: ctx.tick, by: ctx.by || 'user', saved: saved, undone: false };
          order.push(id); merged[mid] = id; ctx.created.push(id);
        });
        put(w, { links: { byId: byId, order: order }, merged: merged });
        MC.util.bump(w, 'profiles');
      },
      inverse: function (w, p) { return p.merge.map(function (m, k) { return { type: 'admin/split', payload: { link: '$created:' + k } }; }); },
      describe: function (w, p) { return 'You merged ' + plural(p.merge.length, 'record') + ' into one customer'; }
    });
    d('admin/split', {
      by: ['user', 'agent:*'], label: 'Split identities',
      validate: function (w, p) { var l = p && AD.slice(w).links.byId[p.link]; return l && !l.undone ? null : 'That merge is already undone.'; },
      reduce: function (w, p) {
        var s = AD.slice(w), P = w.profiles, l = s.links.byId[p.link], k = pIndex(w, l.keep), m = pIndex(w, l.merged);
        P.consent[k] = l.saved.kc; P.unsub[k] = l.saved.ku; P.consent[m] = l.saved.mc; P.unsub[m] = l.saved.mu;
        var byId = assign({}, s.links.byId), merged = assign({}, s.merged); byId[l.id] = assign({}, l, { undone: true }); delete merged[l.merged];
        put(w, { links: { byId: byId, order: s.links.order }, merged: merged }); MC.util.bump(w, 'profiles');
      },
      inverse: function (w, p) { var l = AD.slice(w).links.byId[p.link]; return l ? [{ type: 'admin/merge', payload: { keep: l.keep, merge: [l.merged] } }] : []; },
      describe: function () { return 'You split a merged customer back into two'; }
    });
    d('admin/erase', {
      label: 'Erase a customer',
      validate: function (w, p, ctx) {
        var e = profErr(w, p && p.profile); if (e) return e;
        if (p.confirm !== true) return 'Confirm the erase first.';
        if (ctx.user && ctx.by && !Cat.can(ctx.by, 'settings')) return 'Only an admin can erase a customer.';
        return AD.slice(w).erased[p.profile] ? 'They were already erased.' : null;
      },
      reduce: function (w, p, ctx) {
        var P = w.profiles, i = pIndex(w, p.profile), er = assign({}, AD.slice(w).erased), notes = assign({}, AD.slice(w).notes);
        P.consent[i] = 0; er[p.profile] = { tick: ctx.tick, by: ctx.by || 'user' }; delete notes[p.profile];
        put(w, { erased: er, notes: notes }); MC.util.bump(w, 'profiles');
      },
      inverse: function () { return []; },   // an erase is final by design
      describe: function () { return 'You erased a customer and stopped all messaging to them'; }
    });

    /* ---- connections and data ---- */
    d('admin/map', {
      label: 'Field mapping',
      validate: function (w, p, ctx) {
        var e = admErr(ctx, 'change field mappings'); if (e) return e;
        if (!isObj(p) || !CONNECTORS.some(function (c) { return c.id === p.connector; })) return 'Pick a source.';
        if (!Array.isArray(p.fields) || p.fields.length > 100) return 'Send up to 100 mappings.';
        var seen = {};
        for (var i = 0; i < p.fields.length; i++) {
          var f = p.fields[i]; if (!isObj(f) || !clean(f.from, 80) || !/^[a-z][a-z0-9_]*$/i.test(String(f.to || ''))) return 'Each mapping needs a source field and a target made of letters, numbers and _.';
          if (seen[f.to]) return 'Two fields map to ' + f.to + '.'; seen[f.to] = 1;
          if (f.transform && AD.TRANSFORMS.every(function (t) { return t[0] !== f.transform; })) return 'Unknown transform.';
        }
        return null;
      },
      reduce: function (w, p) { var m = assign({}, AD.slice(w).maps); m[p.connector] = p.fields.map(function (f) { return { from: clean(f.from, 80), to: f.to, transform: f.transform || 'none' }; }); put(w, { maps: m }); },
      inverse: function (w, p) { return [{ type: 'admin/map', payload: { connector: p.connector, fields: clone(AD.slice(w).maps[p.connector] || []) } }]; },
      describe: function (w, p) { return 'You saved ' + plural(p.fields.length, 'field mapping') + ' for ' + p.connector; }
    });
    d('admin/schedule', {
      label: 'Sync schedule',
      validate: function (w, p, ctx) {
        var e = admErr(ctx, 'change sync schedules'); if (e) return e;
        if (!isObj(p) || !CONNECTORS.some(function (c) { return c.id === p.connector; })) return 'Pick a source.';
        if (p.everyHours !== null && !AD.SCHEDULE_HOURS.some(function (h) { return h[0] === p.everyHours; })) return 'Pick one of the listed intervals, or manual only.';
        return null;
      },
      reduce: function (w, p) { var m = assign({}, AD.slice(w).schedules); m[p.connector] = { everyHours: p.everyHours, paused: !!p.paused }; put(w, { schedules: m }); },
      inverse: function (w, p) { var o = AD.slice(w).schedules[p.connector] || { everyHours: null, paused: false }; return [{ type: 'admin/schedule', payload: { connector: p.connector, everyHours: o.everyHours, paused: o.paused } }]; },
      describe: function (w, p) { return 'You set ' + p.connector + ' to ' + (p.everyHours ? 'sync every ' + p.everyHours + ' hours' : 'sync only when asked'); }
    });
    d('admin/backfill', {
      label: 'Backfill',
      validate: function (w, p, ctx) {
        var e = admErr(ctx, 'start a backfill'); if (e) return e;
        if (!isObj(p) || !CONNECTORS.some(function (c) { return c.id === p.connector; })) return 'Pick a source.';
        if (!isInt(p.sinceDay) || p.sinceDay < 0 || p.sinceDay > ctx.tick / 24) return 'Pick a start day in the past.';
        return null;
      },
      reduce: function (w, p, ctx) { var s = AD.slice(w); put(w, { backfills: s.backfills.concat([{ id: 'bf-' + (s.backfills.length + 1), connector: p.connector, sinceDay: p.sinceDay, tick: ctx.tick }]).slice(-20) }); },
      inverse: function () { return []; },
      describe: function (w, p) { return 'You asked ' + p.connector + ' to backfill from day ' + p.sinceDay; }
    });
    d('admin/errorAdd', {
      by: ['user', 'agent:*'], label: 'Add to the error queue',
      validate: function (w, p) { return isObj(p) && clean(p.message, 300) && clean(p.source, 60) ? null : 'Say what failed and where.'; },
      reduce: function (w, p, ctx) { var s = AD.slice(w), id = nextId(w, 'er-'), byId = assign({}, AD.slice(w).errors.byId); byId[id] = { id: id, source: clean(p.source, 60), kind: clean(p.kind || 'event', 30), message: clean(p.message, 300), state: 'open', retries: 0, tick: ctx.tick, added: true }; put(w, { errors: { byId: byId, order: AD.slice(w).errors.order.concat([id]) } }); ctx.created.push(id); },
      inverse: function () { return [{ type: 'admin/errorDrop', payload: { id: '$created:0' } }]; },
      describe: function () { return 'A failure went into the error queue'; }
    });
    function errFind(w, id) { return AD.errors(w).filter(function (e) { return e.id === id; })[0] || null; }
    function errSet(w, id, patch) { var byId = assign({}, AD.slice(w).errors.byId), order = AD.slice(w).errors.order.slice(); byId[id] = assign({}, byId[id] || {}, patch); if (order.indexOf(id) < 0) order.push(id); put(w, { errors: { byId: byId, order: order } }); }
    d('admin/errorRetry', {
      by: ['user', 'agent:*'], label: 'Retry a failure',
      validate: function (w, p) { var e = p && errFind(w, p.id); return !e ? 'That failure is gone.' : e.state !== 'open' ? 'That one is already closed.' : null; },
      reduce: function (w, p, ctx) {
        var e = errFind(w, p.id), fixed = !e.auth;   // an auth failure needs a new key; anything else clears on retry (the sample's rule)
        errSet(w, p.id, { retries: (e.retries || 0) + 1, state: fixed ? 'resolved' : 'open', tick: e.tick, message: fixed ? e.message : e.message });
      },
      inverse: function (w, p) { var e = errFind(w, p.id); return e ? [{ type: 'admin/errorReopen', payload: { id: p.id, retries: e.retries || 0 } }] : []; },
      describe: function () { return 'You retried a failure'; }
    });
    d('admin/errorReopen', {
      label: 'Reopen a failure', validate: function (w, p) { return p && errFind(w, p.id) ? null : 'That failure is gone.'; },
      reduce: function (w, p) { errSet(w, p.id, { state: 'open', retries: p.retries | 0 }); }, inverse: function () { return []; }, describe: function () { return 'You reopened a failure'; }
    });
    d('admin/errorDrop', {
      by: ['user', 'agent:*'], label: 'Drop a failure',
      validate: function (w, p) { var e = p && errFind(w, p.id); return e && e.state === 'open' ? null : 'That one is already closed.'; },
      reduce: function (w, p) { errSet(w, p.id, { state: 'dropped' }); },
      inverse: function (w, p) { return [{ type: 'admin/errorReopen', payload: { id: p.id, retries: (errFind(w, p.id) || {}).retries || 0 } }]; },
      describe: function () { return 'You dropped a failure from the queue'; }
    });
    d('admin/model', {
      label: 'Data model',
      validate: function (w, p, ctx) {
        var e = admErr(ctx, 'change the data model'); if (e) return e;
        if (!isObj(p) || ['event', 'attribute'].indexOf(p.kind) < 0) return 'Pick event or attribute.';
        if (!/^[a-z][a-z0-9_]{0,59}$/i.test(String(p.name || ''))) return 'Names use letters, numbers and _, starting with a letter.';
        return null;
      },
      reduce: function (w, p) {
        var m = assign({}, AD.slice(w).model), key = p.kind === 'event' ? 'events' : 'attributes', bucket = assign({}, m[key]);
        var def = { name: p.name, description: clean(p.description, 300), pii: !!p.pii };
        if (p.kind === 'attribute') def.type = ['text', 'number', 'boolean', 'date', 'list'].indexOf(p.type) >= 0 ? p.type : 'text';
        else def.properties = (Array.isArray(p.properties) ? p.properties : []).slice(0, 30).filter(function (x) { return x && /^[a-z][a-z0-9_]*$/i.test(String(x.name || '')); }).map(function (x) { return { name: x.name, type: x.type || 'text', required: !!x.required }; });
        bucket[p.name] = def; m[key] = bucket; put(w, { model: m });
      },
      inverse: function (w, p) {
        var key = p.kind === 'event' ? 'events' : 'attributes', o = AD.slice(w).model[key][p.name];
        return o ? [{ type: 'admin/model', payload: assign({ kind: p.kind }, clone(o)) }] : [{ type: 'admin/modelRemove', payload: { kind: p.kind, name: p.name } }];
      },
      describe: function (w, p) { return 'You defined the ' + p.kind + ' ' + p.name; }
    });
    d('admin/modelRemove', {
      label: 'Remove a definition',
      validate: function (w, p) { var key = p && p.kind === 'event' ? 'events' : 'attributes'; return p && AD.slice(w).model[key][p.name] ? null : 'That definition is already gone.'; },
      reduce: function (w, p) { var m = assign({}, AD.slice(w).model), key = p.kind === 'event' ? 'events' : 'attributes', b = assign({}, m[key]); delete b[p.name]; m[key] = b; put(w, { model: m }); },
      inverse: function (w, p) { var key = p.kind === 'event' ? 'events' : 'attributes', o = AD.slice(w).model[key][p.name]; return o ? [{ type: 'admin/model', payload: assign({ kind: p.kind }, clone(o)) }] : []; },
      describe: function (w, p) { return 'You removed the definition of ' + p.name; }
    });
    d('admin/template', {
      label: 'CSV import template',
      validate: function (w, p, ctx) {
        if (!isObj(p) || !clean(p.name, 80)) return 'Name the template.';
        if (!isObj(p.mapping) || !Object.keys(p.mapping).length || Object.keys(p.mapping).length > 100) return 'Map at least one column.';
        if (Object.keys(p.mapping).some(function (k) { return ['email', 'phone', 'consent', 'attr', 'skip'].indexOf(p.mapping[k]) < 0; })) return 'Each column maps to email, phone, consent, attribute or skip.';
        return p.id !== undefined && !AD.slice(w).templates.byId[p.id] ? 'That template is gone.' : null;
      },
      reduce: function (w, p, ctx) {
        var id = p.id; if (id === undefined) { id = nextId(w, 'tp-'); ctx.created.push(id); }
        var t = AD.slice(w).templates, byId = assign({}, t.byId), order = t.order.slice(); if (order.indexOf(id) < 0) order.push(id);
        byId[id] = { id: id, name: clean(p.name, 80), mapping: assign({}, p.mapping), tick: ctx.tick }; put(w, { templates: { byId: byId, order: order } });
      },
      inverse: function (w, p) { if (p.id === undefined) return [{ type: 'admin/templateRemove', payload: { id: '$created:0' } }]; var o = AD.slice(w).templates.byId[p.id]; return o ? [{ type: 'admin/template', payload: { id: o.id, name: o.name, mapping: clone(o.mapping) } }] : []; },
      describe: function (w, p) { return 'You saved the import template ' + clean(p.name, 80); }
    });
    d('admin/templateRemove', {
      label: 'Remove a template', validate: function (w, p) { return p && AD.slice(w).templates.byId[p.id] ? null : 'That template is already gone.'; },
      reduce: function (w, p) { var t = AD.slice(w).templates, byId = assign({}, t.byId); delete byId[p.id]; put(w, { templates: { byId: byId, order: t.order.filter(function (x) { return x !== p.id; }) } }); },
      inverse: function (w, p) { var o = AD.slice(w).templates.byId[p.id]; return o ? [{ type: 'admin/template', payload: { name: o.name, mapping: clone(o.mapping) } }] : []; },
      describe: function () { return 'You removed an import template'; }
    });
    if (Cat.UNDO_TABLE) {
      var U = Cat.UNDO_TABLE;
      U['admin/role'] = ['setting', 'restores the role']; U['admin/roleRemove'] = ['setting', 'brings the role back']; U['admin/retention'] = ['setting', 'restores the retention policy'];
      U['admin/note'] = ['create', 'removes the note']; U['admin/noteRemove'] = ['content', 'puts the note back'];
      U['admin/merge'] = ['setting', 'splits them apart again']; U['admin/split'] = ['setting', 'merges them again'];
      U['admin/map'] = ['setting', 'restores the field mapping']; U['admin/schedule'] = ['setting', 'restores the schedule'];
      U['admin/model'] = ['setting', 'restores the definition']; U['admin/modelRemove'] = ['setting', 'brings the definition back'];
      U['admin/template'] = ['setting', 'restores the template']; U['admin/templateRemove'] = ['setting', 'brings the template back'];
      U['admin/errorRetry'] = ['setting', 'reopens the failure']; U['admin/errorDrop'] = ['setting', 'reopens the failure'];
    }
  }
  if (MC.catalog) defs();
  AD._defs = defs;

  /* ======================= the Steward's duties and skills ======================= */
  function duty(roleId, def) { if (MC.team && typeof MC.team.duty === 'function') MC.team.duty(roleId, def); else (MC._pendingDuties = MC._pendingDuties || []).push({ roleId: roleId, def: def }); }
  function skill(roleId, def) { if (MC.ask && typeof MC.ask.skill === 'function') MC.ask.skill(roleId, def); else (MC._pendingSkills = MC._pendingSkills || []).push({ roleId: roleId, skill: def }); }
  AD.facts = function (w) {
    var s = AD.slice(w), cand = AD.candidates(w, 200), open = AD.openErrors(w), drift = AD.mappingDrift(w);
    return { merged: s.links.order.filter(function (l) { return !s.links.byId[l].undone; }).length, candidates: cand, openErrors: open, drift: drift, erased: Object.keys(s.erased).length };
  };
  // Note: the connections-and-data pieces above (maps, schedules, error queue, model, templates) are kept as built but have no screens or duties here; a separate Data management section owns them.
  duty('steward', { id: 'identities', label: 'Identity merges', check: function (w) {
    var f = AD.facts(w);
    if (!f.candidates.available) return { state: 'ok', sentence: 'Not enough data yet: duplicate people are found once customers come in with email addresses.' + (f.merged ? ' ' + plural(f.merged, 'record is', 'records are') + ' merged.' : ''), route: 'audiences', focus: { tab: 'profiles' } };
    return f.candidates.pairs.length ? { state: 'watch', sentence: plural(f.candidates.pairs.length, 'pair of records looks', 'pairs of records look') + ' like the same person. Merge them from the customer page; you can split them again.', route: 'audiences', focus: { tab: 'profiles' } }
      : { state: 'ok', sentence: 'No likely duplicates.' + (f.merged ? ' ' + plural(f.merged, 'record is', 'records are') + ' merged.' : ''), route: 'audiences', focus: { tab: 'profiles' } };
  } });
  skill('steward', { id: 'dupes', label: 'Find duplicate customers',
    match: function (text) { var t = String(text || '').toLowerCase(); return /\b(duplicate|duplicates|merge|same person|twice)\b/.test(t) && /\b(customer|customers|people|person|profile|profiles|records?)\b/.test(t) ? 0.97 : /\bduplicate/.test(t) ? 0.6 : 0; },
    run: function (w) {
      var f = AD.facts(w);
      if (!f.candidates.available) return { kind: 'answer', text: 'Not enough data yet: the sample customers carry no email addresses to compare. Once a store is connected I look for the same address on two records.' + (f.merged ? ' ' + plural(f.merged, 'record is', 'records are') + ' merged already.' : ''), evidence: [{ label: 'Customers', route: 'audiences' }] };
      return { kind: 'answer', text: f.candidates.pairs.length ? plural(f.candidates.pairs.length, 'pair', 'pairs') + ' share an address. Open one and use Merge; every merge can be split again.' : 'No two records share an address.', evidence: [{ label: 'Customers', route: 'audiences' }] };
    } });
  skill('steward', { id: 'retention-preview', label: 'What would retention delete?',
    match: function (text) { var t = String(text || '').toLowerCase(); return /\b(retention|retain|delete old|keep data|how long)\b/.test(t) ? 0.85 : 0; },
    run: function (w) {
      var r = AD.slice(w).retention, ks = Object.keys(r);
      return { kind: 'answer', text: ks.length ? 'Retention keeps ' + ks.map(function (k) { return k.replace('Days', '') + ' for ' + r[k] + ' days'; }).join(', ') + '. Consent records are never deleted.' : 'No retention policy is set, so everything is kept. Consent records are never deleted either way.', evidence: [{ label: 'Retention', route: 'settings' }] };
    } });

  // A merge the Steward proposes through the runtime (autonomy dial, gates and preferences apply): the same address on two records.
  AD.mergeProposal = function (w) {
    var c = AD.candidates(w, 1); if (!c.available || !c.pairs.length) return null;
    var p = c.pairs[0];
    return { kind: 'merge-identities', risk: 'medium', mustQueue: false, horizon: 24, target: { kind: 'workspace', id: 'customers' },
      title: 'Merge two records for the same person', rationale: 'Two customer records share one email address, so they are probably the same person and may be messaged twice. Merging puts their history on one page and messages them once; you can split them again.',
      evidence: [{ label: 'Pairs found', value: String(AD.candidates(w, 200).pairs.length) }, { label: 'Match', value: p.basis }],
      impact: { metric: 'duplicate messages avoided', unit: '#', delta: 1, lo: 0.5, hi: 2, horizonDays: 30 },
      actions: [{ type: 'admin/merge', payload: { keep: p.keep, merge: [p.merge] } }], diff: [{ label: 'Customer records', before: '2', after: '1' }] };
  };
})();
