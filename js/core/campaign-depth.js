/* Marketing Cloud - MC.cdepth: campaign depth (Phase 7 wave 2, lane W2, F12). Owner role: planner (Campaign Manager).
   Bulk edit with one undo, clone with mapping, templates and a naming convention (a suggestion, never a block), per-channel scheduling
   (send hour, throttle, batches), test addresses, translations for review, A/B/n and multivariate set-up sized by the Experiment Lead,
   a holdout per campaign, an ROI read, and the data behind the deep calendar (week / month / quarter, swimlanes).
   State: world.cdepth = { seq, conv, templates:{byId,order}, seed:[email], sched:{cid:{ch:{perHour,batches,gapHours}}}, langs:{cid:{locale:{...}}},
   batches:{id:{...}}, border:[id] }, changed only by logged catalog actions (cdepth/*, defined here the way bulk.js does).
   Everything that reads is a pure function of the world it is given (never the store, no clock, no randomness). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var C = MC.catalog;
  if (!C || typeof C.define !== 'function') return;
  var CD = MC.cdepth = MC.cdepth || {};
  var assign = Object.assign, H = C._h;

  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function isInt(x) { return isNum(x) && Math.floor(x) === x; }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function T() { return MC.time; }
  function camp(w, id) { return w.campaigns && w.campaigns.byId[id] || null; }
  function money(x) { return MC.fmt.money(x); }
  function roleErr(ctx, perm, what) { return C.can && ctx.user && !C.can(ctx.by, perm) ? 'Your role can’t ' + what + '.' : null; }
  function meta(ctx) { return { origin: ctx.origin, tick: ctx.tick, by: ctx.by, note: ctx.note }; }

  /* ======================= state ======================= */
  function slice(w) { return (w && w.cdepth) || { seq: 0, conv: null, templates: { byId: {}, order: [] }, seed: [], sched: {}, langs: {}, batches: {}, border: [] }; }
  function put(w, patch) { w.cdepth = assign({}, slice(w), patch); }
  CD.state = slice;

  /* ======================= naming convention (a suggestion, never a block) ======================= */
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var GOAL_WORD = { revenue: 'Revenue', conversions: 'Orders', reactivation: 'Win-back', engagement: 'Engagement', launch: 'Launch' };
  CD.GOAL_WORD = GOAL_WORD;
  CD.DEFAULT_PATTERN = '{goal} | {name} | {month}';
  CD.convention = function (w) { return slice(w).conv; };
  function monthWord(tick) { var cal = T().calendar(Math.floor(tick / 24)); return MONTHS[cal.m - 1]; }
  // spec: { name, goalType, channels, startTick }
  CD.suggestName = function (w, spec) {
    var p = slice(w).conv; if (!p) return null;
    var base = String(spec.name || '').trim();
    // Strip an existing convention-shaped name down to its free part.
    var parts = base.split(/\s*\|\s*/); if (parts.length === 3 && p.indexOf('{name}') >= 0) base = parts[1];
    var out = p.replace('{goal}', GOAL_WORD[spec.goalType] || 'Campaign').replace('{name}', base || 'Name')
      .replace('{month}', isNum(spec.startTick) ? monthWord(spec.startTick) : '').replace('{channels}', (spec.channels || []).map(function (c) { return (MC.CH.LABEL[c] || c); }).join(' + '));
    return out.replace(/\s*\|\s*$/, '').replace(/\s{2,}/g, ' ').trim().slice(0, 80);
  };
  function rx(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  CD.nameCheck = function (w, spec) {
    var p = slice(w).conv;
    if (!p) return { on: false, ok: true, suggestion: null };
    var re = '^' + rx(p).replace('\\{goal\\}', '(?:' + sortedKeys(GOAL_WORD).map(function (k) { return GOAL_WORD[k]; }).join('|') + ')').replace('\\{name\\}', '.+')
      .replace('\\{month\\}', '(?:' + MONTHS.join('|') + ')').replace('\\{channels\\}', '.+') + '$';
    var ok = new RegExp(re).test(String(spec.name || '').trim());
    return { on: true, ok: ok, pattern: p, suggestion: ok ? null : CD.suggestName(w, spec) };
  };
  CD.offConvention = function (w) {
    var out = [];
    if (!slice(w).conv) return out;
    (w.campaigns.order || []).forEach(function (id) {
      var c = camp(w, id); if (!c || c.program || c.status === 'completed') return;
      var r = CD.nameCheck(w, { name: c.name, goalType: c.goal && c.goal.type, channels: c.channels, startTick: c.startTick });
      if (!r.ok) out.push({ id: id, name: c.name, suggestion: r.suggestion });
    });
    return out;
  };

  C.define('cdepth/setConvention', {
    by: ['user'], label: 'Set the naming convention', entity: function () { return undefined; },
    validate: function (w, p, ctx) {
      var e = roleErr(ctx, 'settings', 'change naming rules'); if (e) return e;
      if (!isObj(p)) return 'Describe the convention.';
      if (p.pattern === null) return null;
      if (typeof p.pattern !== 'string' || p.pattern.length > 80 || p.pattern.indexOf('{name}') < 0) return 'A naming pattern must include {name}, for example {goal} | {name} | {month}.';
      return null;
    },
    reduce: function (w, p) { put(w, { conv: p.pattern === null ? null : p.pattern.trim() }); },
    inverse: function (w) { return [{ type: 'cdepth/setConvention', payload: { pattern: slice(w).conv || null } }]; },
    describe: function (w, p) { return p.pattern ? 'You set the campaign naming pattern to “' + p.pattern + '”' : 'You turned off the campaign naming pattern'; }
  });

  /* ======================= templates ======================= */
  CD.templates = function (w) { var s = slice(w).templates; return s.order.map(function (id) { return s.byId[id]; }).filter(Boolean); };
  function templateFrom(c, name) {
    var d = Math.max(1, Math.round((c.endTick - c.startTick) / 24)), by = {};
    c.channels.forEach(function (ch) { by[ch] = (c.budget.byChannel && c.budget.byChannel[ch]) || 0; });
    return { name: name, goalType: c.goal.type, goalTarget: c.goal.target, channels: c.channels.slice(), tone: c.tone || 'practical', offer: c.offer || 'none', days: d, budget: by,
      sendHour: clone(c.sendHour || {}), fromCampaign: c.id };
  }
  C.define('cdepth/saveTemplate', {
    by: ['user'], label: 'Save a campaign template', entity: function () { return undefined; },
    validate: function (w, p, ctx) {
      var e = roleErr(ctx, 'schedule', 'save templates'); if (e) return e;
      if (!isObj(p) || typeof p.name !== 'string' || !p.name.trim() || p.name.length > 60) return 'Give the template a name of up to 60 characters.';
      if (!camp(w, p.campaignId)) return 'Pick the campaign to save as a template.';
      if (slice(w).templates.order.length >= 30) return 'That is a lot of templates. Remove some first.';
      return null;
    },
    reduce: function (w, p, ctx) {
      var s = slice(w), id = 'tp-' + (s.seq + 1), by = assign({}, s.templates.byId), t = templateFrom(camp(w, p.campaignId), p.name.trim());
      t.id = id; t.tick = ctx.tick; by[id] = t;
      put(w, { seq: s.seq + 1, templates: { byId: by, order: s.templates.order.concat([id]) } });
      ctx.created.push(id);
    },
    inverse: function () { return [{ type: 'cdepth/removeTemplate', payload: { id: '$created:0' } }]; },
    describe: function (w, p) { return 'You saved “' + (p && p.name) + '” as a campaign template'; }
  });
  C.define('cdepth/removeTemplate', {
    by: ['user'], label: 'Remove a template', entity: function () { return undefined; },
    validate: function (w, p) { return slice(w).templates.byId[p && p.id] ? null : 'That template is already gone.'; },
    reduce: function (w, p) {
      var s = slice(w), by = assign({}, s.templates.byId); delete by[p.id];
      put(w, { templates: { byId: by, order: s.templates.order.filter(function (x) { return x !== p.id; }) } });
    },
    inverse: function (w, p) { var t = slice(w).templates.byId[p.id]; return t && t.fromCampaign && camp(w, t.fromCampaign) ? [{ type: 'cdepth/saveTemplate', payload: { name: t.name, campaignId: t.fromCampaign } }] : []; },
    describe: function (w, p) { var t = slice(w).templates.byId[p.id]; return 'You removed the template “' + (t ? t.name : 'a template') + '”'; }
  });

  /* ======================= test addresses (seed list) ======================= */
  var EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
  CD.seed = function (w) { return slice(w).seed.slice(); };
  CD.parseAddresses = function (text) {
    var seen = {}, good = [], bad = [];
    String(text || '').split(/[\s,;]+/).forEach(function (x) { x = x.trim().toLowerCase(); if (!x) return; if (!EMAIL_RE.test(x)) { bad.push(x); return; } if (!seen[x]) { seen[x] = 1; good.push(x); } });
    return { good: good, bad: bad };
  };
  C.define('cdepth/setSeed', {
    by: ['user'], label: 'Set the test addresses', entity: function () { return undefined; },
    validate: function (w, p, ctx) {
      var e = roleErr(ctx, 'schedule', 'change test addresses'); if (e) return e;
      if (!isObj(p) || !Array.isArray(p.addresses)) return 'Give a list of addresses.';
      if (p.addresses.length > 25) return 'Keep the test list to 25 addresses.';
      for (var i = 0; i < p.addresses.length; i++) if (typeof p.addresses[i] !== 'string' || !EMAIL_RE.test(p.addresses[i])) return '“' + p.addresses[i] + '” is not an email address.';
      return null;
    },
    reduce: function (w, p) { var seen = {}; put(w, { seed: p.addresses.map(function (x) { return x.toLowerCase(); }).filter(function (x) { if (seen[x]) return false; seen[x] = 1; return true; }) }); },
    inverse: function (w) { return [{ type: 'cdepth/setSeed', payload: { addresses: slice(w).seed.slice() } }]; },
    describe: function (w, p) { return 'You set ' + plural((p.addresses || []).length, 'test address', 'test addresses'); }
  });

  /* ======================= per-channel scheduling: hour (campaign/setSendHour), throttle, batches ======================= */
  CD.schedule = function (w, cid) {
    var c = camp(w, cid), s = (slice(w).sched || {})[cid] || {}, out = {};
    if (!c) return out;
    c.channels.forEach(function (ch) {
      if (MC.CH.OWNED.indexOf(ch) < 0) return;
      var x = s[ch] || {};
      out[ch] = { hour: c.sendHour && c.sendHour[ch] !== undefined ? c.sendHour[ch] : 10, perHour: isNum(x.perHour) ? x.perHour : null, batches: isNum(x.batches) ? x.batches : 1, gapHours: isNum(x.gapHours) ? x.gapHours : 0 };
    });
    return out;
  };
  // The send plan in words and numbers for one channel: people, batches, each batch's start hour, and how long a throttle stretches it.
  CD.batchPlan = function (w, cid, ch) {
    var c = camp(w, cid), sc = CD.schedule(w, cid)[ch];
    if (!c || !sc) return null;
    var aud = MC.offers && MC.offers.audienceOf ? MC.offers.audienceOf(w, c) : 0, hold = CD.holdoutPct(w, c), people = Math.round(aud * (1 - hold / 100));
    var n = Math.max(1, sc.batches), per = Math.ceil(people / n), rows = [], i, hr = sc.hour === 'adaptive' ? 10 : sc.hour;
    for (i = 0; i < n; i++) {
      var start = hr + i * sc.gapHours, hours = sc.perHour ? Math.ceil(per / sc.perHour) : 0;
      rows.push({ n: i + 1, people: i === n - 1 ? people - per * (n - 1) : per, startHour: start, dayOffset: Math.floor(start / 24), hourOfDay: start % 24, throttleHours: hours });
    }
    var text = (sc.hour === 'adaptive' ? 'Each person’s best hour' : MC.fmt.hour(sc.hour)) + (n > 1 ? ', in ' + n + ' batches ' + (sc.gapHours ? sc.gapHours + (sc.gapHours === 1 ? ' hour' : ' hours') + ' apart' : 'back to back') : ', one batch') +
      (sc.perHour ? ', at most ' + MC.fmt.num(sc.perHour) + ' an hour' : ', no hourly limit') + '.';
    return { channel: ch, people: people, rows: rows, text: text, sc: sc, enforced: false };
  };
  C.define('cdepth/setSchedule', {
    by: ['user', 'agent:planner'], label: 'Set the sending plan', entity: function (p) { return p && p.id ? { kind: 'campaign', id: p.id } : undefined; },
    validate: function (w, p, ctx) {
      var e = roleErr(ctx, 'schedule', 'change sending plans'); if (e) return e;
      var c = p && camp(w, p.id);
      if (!c) return 'That campaign no longer exists.';
      if (c.status === 'completed') return 'Completed campaigns can’t be changed.';
      if (MC.CH.OWNED.indexOf(p.channel) < 0 || c.channels.indexOf(p.channel) < 0) return 'Sending plans apply to the campaign’s email, SMS and push channels.';
      var x = p.patch;
      if (!isObj(x) || !Object.keys(x).length) return 'Nothing to change.';
      if (x.perHour !== undefined && x.perHour !== null && !(isInt(x.perHour) && x.perHour >= 100 && x.perHour <= 1000000)) return 'A throttle is 100 to 1,000,000 messages an hour.';
      if (x.batches !== undefined && !(isInt(x.batches) && x.batches >= 1 && x.batches <= 12)) return 'Use 1 to 12 batches.';
      if (x.gapHours !== undefined && !(isInt(x.gapHours) && x.gapHours >= 0 && x.gapHours <= 72)) return 'Batches can be 0 to 72 hours apart.';
      return null;
    },
    reduce: function (w, p) {
      var s = slice(w), all = assign({}, s.sched), cur = assign({}, all[p.id]), ch = assign({}, cur[p.channel], clone(p.patch));
      if (ch.perHour === null) delete ch.perHour;
      cur[p.channel] = ch; all[p.id] = cur; put(w, { sched: all });
    },
    inverse: function (w, p) {
      var cur = ((slice(w).sched || {})[p.id] || {})[p.channel] || {}, prior = {};
      Object.keys(p.patch || {}).sort().forEach(function (k) { prior[k] = cur[k] === undefined ? (k === 'batches' ? 1 : (k === 'gapHours' ? 0 : null)) : cur[k]; });
      return [{ type: 'cdepth/setSchedule', payload: { id: p.id, channel: p.channel, patch: prior } }];
    },
    describe: function (w, p) { var c = camp(w, p.id); return 'You set the ' + (MC.CH.LABEL[p.channel] || p.channel).toLowerCase() + ' sending plan on “' + (c ? c.name : p.id) + '”'; }
  });

  /* ======================= holdout per campaign ======================= */
  CD.holdoutPct = function (w, c) {
    if (c && isNum(c.holdoutPct)) return c.holdoutPct;
    return w.guardrails && isNum(w.guardrails.holdoutPct) ? w.guardrails.holdoutPct : 10;
  };
  CD.holdoutInfo = function (w, cid) {
    var c = camp(w, cid); if (!c) return null;
    var pct = CD.holdoutPct(w, c), aud = MC.offers && MC.offers.audienceOf ? MC.offers.audienceOf(w, c) : 0, held = Math.round(aud * pct / 100);
    var lift = null; try { lift = MC.metrics.lift(w, { campaignId: cid }); } catch (e) { lift = null; }
    return { pct: pct, audience: aud, held: held, universal: MC.metrics.holdoutLabel(w), lift: lift && lift.ready ? lift : null,
      text: pct === 0 ? 'Nobody is held out of this campaign, so the only comparison is the workspace-wide group (' + MC.metrics.holdoutLabel(w) + ').'
        : 'About ' + MC.fmt.num(held) + ' of ' + MC.fmt.num(aud) + ' people are never messaged by this campaign, so its effect can be measured against them.' };
  };
  C.define('cdepth/setHoldout', {
    by: ['user'], label: 'Set the campaign holdout', entity: function (p) { return p && p.id ? { kind: 'campaign', id: p.id } : undefined; },
    validate: function (w, p, ctx) {
      var e = roleErr(ctx, 'schedule', 'change holdouts'); if (e) return e;
      var c = p && camp(w, p.id);
      if (!c) return 'That campaign no longer exists.';
      if (c.status !== 'draft' && c.status !== 'scheduled') return 'The holdout can only change before a campaign starts, so nobody who was messaged is moved into it.';
      if (!(isInt(p.pct) && p.pct >= 0 && p.pct <= 30)) return 'A holdout is 0 to 30 percent.';
      if (p.pct === 0 && !(typeof p.reason === 'string' && p.reason.trim().length >= 5)) return 'No holdout means nothing can show what this campaign added. Say why (at least a few words).';   /* P8-F: CMP-2 */
      return null;
    },
    reduce: function (w, p, ctx) { var nc = H.stamp(camp(w, p.id), ctx, { holdoutPct: p.pct, holdoutReason: p.pct === 0 ? p.reason.trim().slice(0, 200) : null }); if (nc.holdoutReason === null) delete nc.holdoutReason; H.putIn(w, 'campaigns', nc); },
    inverse: function (w, p) { var c = camp(w, p.id); return c ? [{ type: 'cdepth/setHoldout', payload: { id: p.id, pct: CD.holdoutPct(w, c), reason: c.holdoutReason || 'restored by undo' } }] : []; },
    describe: function (w, p) { var c = camp(w, p.id); return 'You set the holdout on “' + (c ? c.name : p.id) + '” to ' + (p.pct === 0 ? 'none: ' + String(p.reason || '').trim() : p.pct + '%'); }
  });

  /* ======================= bulk edit: dates, budget, tags (one undo) ======================= */
  CD.bulkBatch = function (w, id) { return slice(w).batches[id] || null; };
  CD.lastBulk = function (w) { var s = slice(w); return s.border.length ? s.batches[s.border[s.border.length - 1]] : null; };
  function budgetOf(c, pct, total) {
    var by = {}, cur = c.budget.total || 0;
    c.channels.forEach(function (ch) {
      var v = (c.budget.byChannel && c.budget.byChannel[ch]) || 0;
      by[ch] = total !== null && total !== undefined ? (cur > 0 ? v * total / cur : total / c.channels.length) : v * (1 + (pct || 0) / 100);
      by[ch] = Math.max(0, Math.round(by[ch]));
    });
    return by;
  }
  // bulkPlan(w, ids, edit) -> rows [{ id, name, ok, why, start:{from,to}, end:{from,to}, budget:{from,to}, conflicts:[text] }]: the preview before anything changes.
  CD.bulkPlan = function (w, ids, edit) {
    edit = edit || {};
    return (ids || []).map(function (id) {
      var c = camp(w, id), r = { id: id, name: c ? c.name : id, ok: true, why: '', conflicts: [] };
      if (!c) { r.ok = false; r.why = 'it no longer exists'; return r; }
      if (c.status === 'completed') { r.ok = false; r.why = 'it is completed'; return r; }
      r.budget = { from: c.budget.total, to: c.budget.total }; r.start = { from: c.startTick, to: c.startTick }; r.end = { from: c.endTick, to: c.endTick };
      if (edit.shiftDays) {
        if (c.program) { r.ok = false; r.why = 'always-on programs have no dates to move'; return r; }
        if (c.status !== 'draft' && c.status !== 'scheduled') { r.ok = false; r.why = 'it has started, so only the end can change'; return r; }
        r.start.to = c.startTick + edit.shiftDays * 24; r.end.to = c.endTick + edit.shiftDays * 24;
        if (r.start.to <= w.meta.tick) { r.ok = false; r.why = 'it would start in the past'; return r; }
        try { MC.plan.conflicts(w, id, r.start.to, r.end.to).forEach(function (x) { r.conflicts.push(x.text); if (x.severity === 'block') { r.ok = false; r.why = x.text; } }); } catch (e) { /* plan optional */ }
      }
      if (edit.budgetPct || (edit.budgetTotal !== null && edit.budgetTotal !== undefined)) {
        var by = budgetOf(c, edit.budgetPct, edit.budgetTotal), t = 0; sortedKeys(by).forEach(function (k) { t += by[k]; });
        r.budget.to = t; r.byChannel = by;
        if (t === c.budget.total) { r.budgetSame = true; }
      }
      return r;
    });
  };
  C.define('cdepth/bulkEdit', {
    by: ['user'], label: 'Edit several campaigns', entity: function () { return undefined; },
    validate: function (w, p, ctx) {
      var e = roleErr(ctx, 'schedule', 'edit campaigns in bulk'); if (e) return e;
      if (!isObj(p) || !Array.isArray(p.ids) || !p.ids.length) return 'Select at least one campaign first.';
      if (p.ids.length > 100) return 'Select up to 100 at a time.';
      var ed = p.edit;
      if (!isObj(ed)) return 'Say what to change.';
      if (ed.shiftDays !== undefined && !(isInt(ed.shiftDays) && Math.abs(ed.shiftDays) <= 120)) return 'Move dates by up to 120 days either way.';
      if (ed.budgetPct !== undefined && !(isNum(ed.budgetPct) && ed.budgetPct >= -90 && ed.budgetPct <= 500)) return 'Change budgets by between −90% and +500%.';
      if (ed.budgetTotal !== undefined && ed.budgetTotal !== null && !(isNum(ed.budgetTotal) && ed.budgetTotal >= 0 && ed.budgetTotal <= 10000000)) return 'A budget is zero or more.';
      if (ed.tag !== undefined && (typeof ed.tag !== 'string' || !ed.tag.trim())) return 'Type a tag first.';
      if (!ed.shiftDays && !ed.budgetPct && (ed.budgetTotal === undefined || ed.budgetTotal === null) && !ed.tag) return 'Pick a date shift, a budget change or a tag.';
      return null;
    },
    reduce: function (w, p, ctx) {
      var ed = p.edit, m = meta(ctx), plan = CD.bulkPlan(w, p.ids, ed), done = [], skipped = [], undo = [];
      plan.forEach(function (r) {
        var steps = [], bad = null;
        if (r.ok && ed.shiftDays) {
          var x = C.apply(w, { type: 'campaign/setDates', payload: { id: r.id, startTick: r.start.to, endTick: r.end.to } }, m);
          if (!x.ok) bad = x.error; else steps.push(x.inverse);
        }
        if (r.ok && !bad && r.byChannel && !r.budgetSame) {
          var y = C.apply(w, { type: 'campaign/setBudget', payload: { id: r.id, byChannel: r.byChannel } }, m);
          if (!y.ok) bad = y.error; else steps.push(y.inverse);
        }
        if (!r.ok || bad) skipped.push({ id: r.id, name: r.name, why: bad || r.why }); else if (steps.length) { done.push(r.id); steps.forEach(function (s) { undo = s.concat(undo); }); }
        else if (!ed.tag) skipped.push({ id: r.id, name: r.name, why: 'nothing would change' });
      });
      var tagged = [];
      if (ed.tag) {
        var ids = p.ids.filter(function (id) { return plan.some(function (r) { return r.id === id && r.ok; }) || true; });
        var tr = C.apply(w, { type: 'bulk/apply', payload: { kind: 'campaign', op: 'tag', ids: ids, tag: ed.tag } }, m);
        if (tr.ok && tr.info) { tagged = tr.info.done ? ids : []; if (tr.info.batchId) undo.push({ type: 'bulk/undo', payload: { batchId: tr.info.batchId } }); }
      }
      if (!done.length && !tagged.length) return 'Nothing changed: ' + (skipped[0] ? skipped[0].name + ' ' + skipped[0].why : 'nothing was selected') + (skipped.length > 1 ? ' (and ' + (skipped.length - 1) + ' more)' : '') + '.';
      var s = slice(w), id = 'bx-' + (s.seq + 1), bits = [];
      if (ed.shiftDays) bits.push('moved dates ' + (ed.shiftDays > 0 ? 'later' : 'earlier') + ' by ' + plural(Math.abs(ed.shiftDays), 'day'));
      if (ed.budgetPct) bits.push('changed budgets by ' + (ed.budgetPct > 0 ? '+' : '') + ed.budgetPct + '%');
      if (ed.budgetTotal !== undefined && ed.budgetTotal !== null) bits.push('set budgets to ' + money(ed.budgetTotal));
      if (ed.tag) bits.push('tagged “' + ed.tag.trim() + '”');
      var batch = { id: id, tick: ctx.tick, by: ctx.by || null, text: 'Edited ' + plural(Math.max(done.length, tagged.length), 'campaign') + ': ' + bits.join(', '), done: done, skipped: skipped, undo: undo, undone: false };
      var batches = assign({}, s.batches), order = s.border.concat([id]);
      batches[id] = batch;
      while (order.length > 30) delete batches[order.shift()];
      put(w, { seq: s.seq + 1, batches: batches, border: order });
      C.addFeed(w, { tick: ctx.tick, kind: 'user', text: 'You ' + batch.text.charAt(0).toLowerCase() + batch.text.slice(1) + (skipped.length ? ' (' + skipped.length + ' skipped)' : ''), tone: 'neutral', by: ctx.by || undefined });
      ctx.info = { batchId: id, text: batch.text, done: done.length, skipped: skipped };
    },
    inverse: function () { return []; },
    describe: function (w, p) { return 'You edited ' + plural((p.ids || []).length, 'campaign') + ' at once'; }
  });
  C.define('cdepth/bulkUndo', {
    by: ['user'], label: 'Undo a bulk edit', entity: function () { return undefined; },
    validate: function (w, p) { var b = p && CD.bulkBatch(w, p.batchId); return !b ? 'That edit is no longer on the undo list.' : (b.undone ? 'That edit was already undone.' : null); },
    reduce: function (w, p, ctx) {
      var b = CD.bulkBatch(w, p.batchId), m = meta(ctx), back = 0, stuck = 0;
      b.undo.forEach(function (a) { var r = C.apply(w, a, m); if (r.ok) back++; else stuck++; });
      if (!back) return 'Nothing could be put back: the campaigns changed again after the edit.';
      var s = slice(w), batches = assign({}, s.batches);
      batches[b.id] = assign({}, b, { undone: true, notRestored: stuck });
      put(w, { batches: batches });
      C.addFeed(w, { tick: ctx.tick, kind: 'undone', text: 'You undid: ' + b.text.charAt(0).toLowerCase() + b.text.slice(1) + (stuck ? ' (' + stuck + ' had changed since and stayed as they are)' : ''), tone: 'neutral', by: ctx.by || undefined });
      ctx.info = { restored: back, stuck: stuck };
    },
    inverse: function () { return []; },
    describe: function (w, p) { var b = CD.bulkBatch(w, p.batchId); return 'You undid: ' + (b ? b.text : 'a bulk edit'); }
  });

  /* ======================= clone with mapping ======================= */
  CD.activeVariants = function (w, cid) {
    var out = [];
    ((w.variants && w.variants.order) || Object.keys((w.variants && w.variants.byId) || {})).forEach(function (id) { var v = w.variants.byId[id]; if (v && v.campaignId === cid && v.status !== 'retired') out.push(v); });
    return out.sort(function (a, b) { return a.channel < b.channel ? -1 : a.channel > b.channel ? 1 : (a.name < b.name ? -1 : 1); });
  };
  // clonePlan(w, id, map) -> { ok, error?, payload (campaign/create), summary:[sentence], suggestion }
  CD.clonePlan = function (w, id, map) {
    var c = camp(w, id); map = map || {};
    if (!c) return { ok: false, error: 'That campaign no longer exists.' };
    var shift = isInt(map.shiftDays) ? map.shiftDays : null, len = c.endTick - c.startTick, start = c.startTick, now = w.meta.tick;
    if (c.program) return { ok: false, error: 'Always-on programs are cloned from the Always-on tab.' };
    start = shift !== null ? c.startTick + shift * 24 : Math.max(c.startTick, (Math.floor(now / 24) + 3) * 24);
    if (start <= now) start = (Math.floor(now / 24) + 3) * 24;
    var seg = map.segmentId === undefined || map.segmentId === '' ? c.segmentId : map.segmentId;
    if (seg && !(w.segments && w.segments.byId[seg])) return { ok: false, error: 'Pick an audience that exists.' };
    var find = typeof map.find === 'string' ? map.find : '', rep = typeof map.replace === 'string' ? map.replace : '', n = 0;
    function swap(s) { if (!find || typeof s !== 'string') return s; var parts = s.split(find); n += parts.length - 1; return parts.join(rep); }
    var variants = CD.activeVariants(w, id).map(function (v) {
      var f = {}; sortedKeys(v.fields || {}).forEach(function (k) { f[k] = swap(v.fields[k]); });
      return { channel: v.channel, name: v.name, fields: f, tone: v.tone, offer: v.offer, productId: v.productId || null, status: 'draft' };
    });
    var name = typeof map.name === 'string' && map.name.trim() ? map.name.trim() : c.name + ' (copy)';
    var camp2 = { name: name.slice(0, 80), goal: clone(c.goal), startTick: start, endTick: start + len, segmentId: seg || null, suppress: (c.suppress || []).slice(), include: (c.include || []).slice(), channels: c.channels.slice(),
      productFocus: c.productFocus || null, tone: c.tone || 'practical', offer: c.offer || 'none', budget: { byChannel: clone(c.budget.byChannel) }, sendHour: clone(c.sendHour || {}),
      journey: { steps: clone((c.journey && c.journey.steps) || []) }, brief: c.brief ? clone(c.brief) : null };
    if (!camp2.journey.steps.length) delete camp2.journey;
    var segName = seg && w.segments.byId[seg] ? w.segments.byId[seg].name : null, off = map.offerId ? (w.offers && w.offers.byId[map.offerId]) : null;
    var summary = ['Same channels (' + c.channels.map(function (x) { return MC.CH.LABEL[x] || x; }).join(', ') + '), budget ' + money(c.budget.total) + ' and ' + plural(variants.length, 'message') + '.',
      'Runs ' + MC.time.dayLabel(Math.floor(start / 24), { style: 'short' }) + ' to ' + MC.time.dayLabel(Math.floor((start + len - 1) / 24), { style: 'short' }) + '.',
      segName ? 'Goes to ' + segName + (seg !== c.segmentId ? ' (swapped from the original audience)' : '') + '.' : 'No audience set.'];
    if (off) summary.push('Offer swapped to ' + off.name + '.');
    if (find) summary.push('“' + find + '” becomes “' + rep + '” in ' + plural(n, 'place') + '.');
    var check = CD.nameCheck(w, { name: camp2.name, goalType: c.goal.type, channels: c.channels, startTick: start });
    return { ok: true, payload: { campaign: camp2, variants: variants }, summary: summary, suggestion: check.on && !check.ok ? check.suggestion : null, offerId: map.offerId || null, replaced: n };
  };
  C.define('cdepth/clone', {
    by: ['user'], label: 'Clone a campaign', entity: function () { return undefined; },
    validate: function (w, p, ctx) {
      var e = roleErr(ctx, 'schedule', 'clone campaigns'); if (e) return e;
      var pl = CD.clonePlan(w, p && p.id, p && p.map);
      if (!pl.ok) return pl.error;
      if (p.map && p.map.offerId) { var o = w.offers && w.offers.byId[p.map.offerId]; if (!o || o.status === 'archived') return 'Pick an offer that exists and is not archived.'; if (MC.offers && !MC.offers.sendable(o)) return MC.offers.TIER_NOTE; }
      return null;
    },
    reduce: function (w, p, ctx) {
      var pl = CD.clonePlan(w, p.id, p.map), m = meta(ctx), r = C.apply(w, { type: 'campaign/create', payload: pl.payload }, m);
      if (!r.ok) return r.error;
      var cid = r.created[0];
      if (pl.offerId) { var so = C.apply(w, { type: 'campaign/setOffer', payload: { id: cid, offerId: pl.offerId } }, m); if (!so.ok) return so.error; }
      ctx.created.push(cid);
      ctx.info = { campaignId: cid };
    },
    inverse: function () { return [{ type: 'campaign/remove', payload: { id: '$created:0' } }]; },
    describe: function (w, p) { var c = camp(w, p.id); return 'You cloned “' + (c ? c.name : p.id) + '”'; }
  });
  // A draft from a saved template (dates start in three days unless given).
  CD.fromTemplatePlan = function (w, tid, over) {
    var t = slice(w).templates.byId[tid]; over = over || {};
    if (!t) return { ok: false, error: 'That template is gone.' };
    var start = isNum(over.startTick) ? over.startTick : (Math.floor(w.meta.tick / 24) + 3) * 24, by = clone(t.budget);
    var spec = { name: over.name || t.name, goalType: t.goalType, channels: t.channels, startTick: start }, chk = CD.nameCheck(w, spec);
    var camp2 = { name: String(over.name || t.name).slice(0, 80), goal: { type: t.goalType, target: t.goalTarget }, startTick: start, endTick: start + t.days * 24, segmentId: over.segmentId || null, suppress: [], include: [],
      channels: t.channels.slice(), tone: t.tone, offer: t.offer, budget: { byChannel: by }, sendHour: clone(t.sendHour || {}) };
    return { ok: true, payload: { campaign: camp2, variants: [] }, suggestion: chk.on && !chk.ok ? chk.suggestion : null };
  };
  C.define('cdepth/fromTemplate', {
    by: ['user'], label: 'Start from a template', entity: function () { return undefined; },
    validate: function (w, p, ctx) {
      var e = roleErr(ctx, 'schedule', 'plan campaigns'); if (e) return e;
      var pl = CD.fromTemplatePlan(w, p && p.id, p && p.over);
      if (!pl.ok) return pl.error;
      if (pl.payload.campaign.segmentId && !(w.segments && w.segments.byId[pl.payload.campaign.segmentId])) return 'Pick an audience that exists.';
      return null;
    },
    reduce: function (w, p, ctx) { var pl = CD.fromTemplatePlan(w, p.id, p.over), r = C.apply(w, { type: 'campaign/create', payload: pl.payload }, meta(ctx)); if (!r.ok) return r.error; ctx.created.push(r.created[0]); ctx.info = { campaignId: r.created[0] }; },
    inverse: function () { return [{ type: 'campaign/remove', payload: { id: '$created:0' } }]; },
    describe: function (w, p) { var t = slice(w).templates.byId[p.id]; return 'You started a draft from the template “' + (t ? t.name : p.id) + '”'; }
  });

  /* ======================= translations for review (the Copy Drafter drafts, you approve) ======================= */
  CD.LOCALES = function () { return (MC.templates && MC.templates.LOCALES) || []; };
  CD.langs = function (w, cid) { return ((slice(w).langs || {})[cid]) || {}; };
  CD.textUnits = function (w, cid) {
    var out = [];
    CD.activeVariants(w, cid).forEach(function (v) {
      ['subject', 'preheader', 'headline', 'body', 'cta', 'sms', 'pushTitle', 'pushBody', 'socialText', 'socialHeadline'].forEach(function (k) {
        if (v.fields && typeof v.fields[k] === 'string' && v.fields[k].trim()) out.push({ variantId: v.id, channel: v.channel, name: v.name, field: k, from: v.fields[k] });
      });
    });
    return out;
  };
  // draftTranslation(w, cid, locale) -> Promise<{ source:'claude'|'none', items:[{variantId, field, from, to}] }>. Nothing is made up without Claude: `to` stays empty to write by hand.
  CD.draftTranslation = function (w, cid, locale) {
    var existing = (CD.langs(w, cid)[locale] || {}).items || [];
    var items = CD.textUnits(w, cid).map(function (u) {
      var had = existing.filter(function (x) { return x.variantId === u.variantId && x.field === u.field; })[0];
      return { variantId: u.variantId, field: u.field, from: u.from, to: had ? had.to : '' };
    });
    var todo = items.filter(function (x) { return !x.to; });
    var ask = MC.ai && MC.ai.tasks && MC.ai.tasks._ask;
    if (!todo.length || !ask || !(MC.ai.isOn && MC.ai.isOn())) return Promise.resolve({ source: 'none', items: items });
    var schema = { type: 'object', additionalProperties: false, required: ['items'], properties: { items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['n', 'text'], properties: { n: { type: 'number' }, text: { type: 'string' } } } } } };
    var label = MC.templates && MC.templates.localeLabel ? MC.templates.localeLabel(locale) : locale;
    var ins = 'Translate the numbered pieces of marketing copy from English into ' + label + ' (' + locale + '). Keep the brand voice and meaning, keep every {merge_token} exactly as written, and do not add claims. Return each piece under its number n.\n' +
      todo.map(function (x, i) { return (i + 1) + '. ' + x.from; }).join('\n');
    return ask(ins, {}, schema, function (data) {
      var got = {}, ok = 0;
      (data.items || []).forEach(function (x) { if (typeof x.text === 'string' && x.text.trim()) got[Math.round(x.n)] = x.text.trim(); });
      todo.forEach(function (x, i) { var t = got[i + 1]; if (t && (!MC.templates || MC.templates.tokensKept(x.from, t))) { x.to = t; ok++; } });
      return ok ? true : null;
    }, { noWorld: true }).then(function (r) { return { source: r ? 'claude' : 'none', items: items }; });
  };
  CD.langState = function (w, cid, locale) {
    var l = CD.langs(w, cid)[locale];
    if (!l) return { state: 'none', done: 0, total: CD.textUnits(w, cid).length };
    var total = (l.items || []).length, done = (l.items || []).filter(function (x) { return String(x.to || '').trim(); }).length;
    return { state: l.status, done: done, total: total, by: l.by, source: l.source };
  };
  C.define('cdepth/lang', {
    by: ['user', 'agent:copy'], label: 'Translations for review', entity: function (p) { return p && p.id ? { kind: 'campaign', id: p.id } : undefined; },
    validate: function (w, p, ctx) {
      var e = roleErr(ctx, 'approve', 'review translations'); if (e) return e;
      if (!p || !camp(w, p.id)) return 'That campaign no longer exists.';
      if (!MC.templates || !MC.templates.localeKnown(p.locale)) return 'Pick one of the listed languages.';
      if (['draft', 'approve', 'remove'].indexOf(p.op) < 0) return 'Unknown translation step.';
      if (p.op === 'draft') {
        if (!Array.isArray(p.items) || !p.items.length) return 'Nothing to translate: the campaign has no copy yet.';
        for (var i = 0; i < p.items.length; i++) { var x = p.items[i]; if (!x || typeof x.variantId !== 'string' || typeof x.field !== 'string' || typeof x.to !== 'string' || x.to.length > 1000) return 'A translation line is malformed.'; }
        if (p.items.some(function (x) { return MC.templates.tokensKept && x.to.trim() && !MC.templates.tokensKept(x.from || '', x.to); })) return 'A translation changed a {merge_token}. Keep every token exactly as written.';
      }
      var cur = CD.langs(w, p.id)[p.locale];
      if (p.op === 'approve' && !(cur && cur.items && cur.items.length)) return 'Draft the translation first.';
      if (p.op === 'approve' && cur.items.some(function (x) { return !String(x.to || '').trim(); })) return 'Some lines still have no translation. Write them or remove the language.';
      if (p.op === 'remove' && !cur) return 'That language is not on this campaign.';
      return null;
    },
    reduce: function (w, p, ctx) {
      var s = slice(w), all = assign({}, s.langs), c = assign({}, all[p.id]), cur = c[p.locale];
      if (p.op === 'remove') delete c[p.locale];
      else if (p.op === 'approve') c[p.locale] = assign({}, cur, { status: 'approved', reviewedBy: ctx.by || 'user', reviewedTick: ctx.tick });
      else c[p.locale] = { status: 'draft', source: p.source === 'claude' ? 'claude' : 'hand', by: ctx.user ? (ctx.by || 'user') : ctx.origin, tick: ctx.tick,
        items: p.items.map(function (x) { return { variantId: x.variantId, field: x.field, from: String(x.from || '').slice(0, 1000), to: x.to.trim() }; }) };
      all[p.id] = c; put(w, { langs: all });
    },
    inverse: function (w, p) {
      var cur = CD.langs(w, p.id)[p.locale];
      if (!cur) return [{ type: 'cdepth/lang', payload: { id: p.id, locale: p.locale, op: 'remove' } }];
      if (p.op === 'approve') return [{ type: 'cdepth/lang', payload: { id: p.id, locale: p.locale, op: 'draft', items: clone(cur.items), source: cur.source } }];
      if (p.op === 'draft' && cur.status !== 'approved') return [{ type: 'cdepth/lang', payload: { id: p.id, locale: p.locale, op: 'draft', items: clone(cur.items), source: cur.source } }];
      return [];
    },
    describe: function (w, p) {
      var c = camp(w, p.id), l = MC.templates ? MC.templates.localeLabel(p.locale) : p.locale;
      return p.op === 'approve' ? 'You approved the ' + l + ' version of “' + (c ? c.name : p.id) + '”' : (p.op === 'remove' ? 'You removed ' + l + ' from “' + (c ? c.name : p.id) + '”' : 'The Copy Drafter drafted the ' + l + ' version of “' + (c ? c.name : p.id) + '” for review');
    }
  });

  /* ======================= A/B/n and multivariate: sized by the Experiment Lead ======================= */
  CD.TEST_METRICS = [['click_rate', 'Clicks'], ['conversion_rate', 'Orders'], ['open_rate', 'Opens']];
  // sizeTest(w, cid, ch, arms, mde, metricId) -> { ok, perArm, total, days, baseline, text } using the same calculator as the Experiments page.
  CD.sizeTest = function (w, cid, ch, arms, mde, metricId) {
    var X = MC.experiments;
    if (!X || !camp(w, cid)) return { ok: false, text: 'Experiments are not available.' };
    var b = X.baseline(w, cid, ch, metricId || 'click_rate');
    var pw = X.power({ baseline: b.rate, mde: mde, arms: arms, dailySends: b.dailySends });
    if (!pw.ok) return { ok: false, text: pw.reason, baseline: b };
    return { ok: true, perArm: pw.perArm, total: pw.total, days: pw.days, arms: arms, baseline: b.rate, dailySends: b.dailySends, mde: mde, text: X.powerText(pw, 'sends') };
  };
  // mvDesign(factors:[{name, field, levels:[text]}]) -> { ok, reason?, combos:[{label, fields}] }  (full factorial; at most 6 arms)
  CD.mvDesign = function (factors) {
    var fs = (factors || []).filter(function (f) { return f && f.field && Array.isArray(f.levels) && f.levels.filter(function (l) { return String(l).trim(); }).length >= 1; });
    if (fs.length < 1) return { ok: false, reason: 'Add at least one thing to vary, with its versions.', combos: [] };
    var combos = [{ label: [], fields: {} }];
    fs.forEach(function (f) {
      var next = [];
      combos.forEach(function (cmb) { f.levels.forEach(function (lv) { if (!String(lv).trim()) return; var fl = assign({}, cmb.fields); fl[f.field] = String(lv).trim(); next.push({ label: cmb.label.concat([String(lv).trim().slice(0, 24)]), fields: fl }); }); });
      combos = next;
    });
    combos.forEach(function (x) { x.label = x.label.join(' + '); });
    if (combos.length < 2) return { ok: false, reason: 'A test needs at least two versions.', combos: combos };
    if (combos.length > 6) return { ok: false, reason: 'That makes ' + combos.length + ' combinations. A test compares at most six, so vary fewer things or use fewer versions.', combos: combos };
    return { ok: true, combos: combos };
  };

  /* ======================= ROI ======================= */
  CD.roiPlan = function (o) {
    var budget = +o.budget, orders = +o.orders, aov = +o.aov, mg = +o.marginPct / 100;
    if (!(budget > 0) || !(aov > 0) || !(mg > 0 && mg <= 1)) return { ok: false, text: 'Enter a budget, an average order and a margin.' };
    var unit = aov * mg, be = Math.ceil(budget / unit), rev = (orders || 0) * aov, profit = (orders || 0) * unit - budget;
    return { ok: true, breakEvenOrders: be, revenue: rev, profit: profit, roas: rev / budget, roi: profit / budget, text: 'It breaks even at ' + MC.fmt.num(be) + ' orders; at ' + MC.fmt.num(orders || 0) + ' orders it ' + (profit >= 0 ? 'returns ' : 'loses ') + money(Math.abs(profit)) + '.' };
  };
  // roi(w, cid) -> read of what a campaign returned: spend, credited revenue, the part the holdout says it added (a range), margin and profit.
  CD.roi = function (w, cid) {
    var c = camp(w, cid), m = c && MC.metrics.campaign(w, cid);
    if (!m) return null;
    var O = MC.offers, b = O ? O.basis(w, c.productFocus) : { margin: 0.4, price: 80, assumed: true }, rc = null;
    try { rc = MC.metrics.reconcile(w, { campaignId: cid }); } catch (e) { rc = null; }
    var out = { spend: m.cost, credited: m.revenue, orders: m.conversions, roas: m.roas, margin: b.margin, marginAssumed: !!b.assumed, aov: m.conversions > 0 ? m.direct / m.conversions : b.price, ready: false, incremental: null, profit: null, text: '' };
    out.breakEvenOrders = m.cost > 0 && out.aov * b.margin > 0 ? Math.ceil(m.cost / (out.aov * b.margin)) : 0;
    if (!(m.cost > 0) && !(m.revenue > 0)) { out.text = c.status === 'draft' || c.status === 'scheduled' ? 'Nothing has been spent yet, so there is no return to read.' : 'No spend or orders recorded yet.'; return out; }
    if (rc && rc.ready) {
      out.ready = true; out.incremental = { mid: rc.incremental, lo: rc.incrementalLo, hi: rc.incrementalHi };
      out.profit = { mid: rc.incremental * b.margin - m.cost, lo: rc.incrementalLo * b.margin - m.cost, hi: rc.incrementalHi * b.margin - m.cost };
      if (rc.incrementalLo > 0) out.text = 'Spent ' + money(m.cost) + ' and was credited ' + money(m.revenue) + '. Against the held-out group about ' + money(rc.incremental) + ' of that was added (range ' + money(rc.incrementalLo) + ' to ' + money(rc.incrementalHi) + '), which is ' +
        (out.profit.mid >= 0 ? 'a profit of about ' : 'a loss of about ') + money(Math.abs(out.profit.mid)) + ' after ' + Math.round(b.margin * 100) + '% margin.';
      else out.text = 'Spent ' + money(m.cost) + ' and was credited ' + money(m.revenue) + '. How much of that the campaign added is not proven yet: the held-out group needs more days of results.';   // a range that starts below zero is not a result
    } else out.text = 'Spent ' + money(m.cost) + ' and was credited ' + money(m.revenue) + (m.roas ? ' (' + MC.fmt.ratio(m.roas) + ' on spend)' : '') + '. Not enough held-out people yet to say how much of that the campaign added.';
    return out;
  };

  /* ======================= the deep calendar ======================= */
  CD.SCALES = { week: { days: 7, label: 'Week' }, month: { days: 35, label: 'Month' }, quarter: { days: 91, label: 'Quarter' } };
  CD.LANES = [['channel', 'By channel'], ['goal', 'By goal'], ['status', 'By status']];
  // calendar(w, { scale, anchor (day), lane }) -> { fromDay, toDay, days:[day], lanes:[{id,label,items:[...]}], marks:[{day,label,kind}], planned:[{id,label,by}] }
  CD.calendar = function (w, o) {
    o = o || {};
    var sc = CD.SCALES[o.scale] || CD.SCALES.month, today = Math.floor(w.meta.tick / 24), anchor = isNum(o.anchor) ? o.anchor : today;
    var from = o.scale === 'week' ? anchor - ((((anchor + 4) % 7) + 7) % 7) : (o.scale === 'quarter' ? anchor - 14 : anchor - 7), to = from + sc.days - 1, laneBy = o.lane || 'channel';
    var lanes = {}, order = [];
    function lane(id, label) { if (!lanes[id]) { lanes[id] = { id: id, label: label, items: [] }; order.push(id); } return lanes[id]; }
    var missions = w.missions && w.missions.byId || {};
    (w.campaigns.order || []).forEach(function (id) {
      var c = camp(w, id); if (!c || (MC.bulk && MC.bulk.isArchived && MC.bulk.isArchived(w, 'campaign', id))) return;
      var s = Math.floor(c.startTick / 24), e = c.program ? to : Math.floor((c.endTick - 1) / 24);
      if (e < from || s > to) return;
      var movable = !c.program && (c.status === 'draft' || c.status === 'scheduled') && c.startTick > w.meta.tick;
      var goalTitle = null;
      Object.keys(missions).sort().forEach(function (mid) { var m = missions[mid]; if (!goalTitle && m && (m.artifacts || []).some(function (a) { return a.kind === 'campaign' && a.id === id; })) goalTitle = m.title; });
      var item = { id: id, name: c.name, status: c.status, startDay: s, endDay: e, program: !!c.program, movable: movable, channels: c.channels.slice(), goal: goalTitle };
      if (laneBy === 'channel') c.channels.forEach(function (ch) { lane(ch, MC.CH.LABEL[ch] || ch).items.push(item); });
      else if (laneBy === 'goal') lane(goalTitle || 'none', goalTitle || 'No goal').items.push(item);
      else lane(c.status, c.status.charAt(0).toUpperCase() + c.status.slice(1)).items.push(item);
    });
    // P8-A: one calendar. Layers: 'hold' (blackouts and holds), 'key' (holidays, shipping cutoffs, paydays, your own key dates),
    // 'goal' (goal deadlines) and 'event' (peak events). Each mark carries its layer so the view can switch them on and off.
    var marks = [];
    try { MC.plan.state(w).holds.forEach(function (h) { if (h.kind !== 'key' && h.toDay >= from && h.fromDay <= to) marks.push({ day: h.fromDay, toDay: h.toDay, label: h.label, kind: h.kind, layer: 'hold', holdId: h.id }); }); } catch (e) { /* plan optional */ }
    try {
      MC.plan.keyDates(w, from, to).forEach(function (k) { marks.push({ day: k.day, toDay: k.day, label: k.label, kind: k.kind === 'holiday' ? 'event' : k.kind, layer: k.kind === 'holiday' ? 'event' : 'key', holdId: k.holdId }); });
    } catch (e) { (T().EVENTS || []).forEach(function (ev) { if (ev.day >= from && ev.day <= to) marks.push({ day: ev.day, toDay: ev.day, label: ev.label, kind: 'event', layer: 'event' }); }); }
    Object.keys(missions).sort().forEach(function (mid) {
      var m = missions[mid];
      if (!m || m.status === 'stopped' || m.status === 'done' || !(m.objective && isNum(m.objective.by)) || m.objective.by < from || m.objective.by > to) return;
      marks.push({ day: m.objective.by, toDay: m.objective.by, label: 'Goal due: ' + (m.title || m.goalText), kind: 'goal', layer: 'goal', goalId: mid });
    });
    marks.sort(function (a, b) { return a.day - b.day || (a.label < b.label ? -1 : 1); });
    var planned = [];
    Object.keys(missions).sort().forEach(function (mid) {
      var m = missions[mid];
      if (!m || m.status === 'stopped' || m.status === 'done' || !(m.objective && isNum(m.objective.by))) return;
      if ((m.artifacts || []).some(function (a) { return a.kind === 'campaign'; })) return;
      planned.push({ id: mid, label: m.title, by: m.objective.by });
    });
    var days = []; for (var d = from; d <= to; d++) days.push(d);
    order.sort(function (a, b) { return lanes[a].label < lanes[b].label ? -1 : 1; });
    return { fromDay: from, toDay: to, scale: o.scale || 'month', today: today, days: days, lanes: order.map(function (k) { return lanes[k]; }), marks: marks, planned: planned };
  };
  // movePreview(w, id, deltaDays) -> { ok, blocked, newStart, newEnd, conflicts:[{severity,text}] } shown before anything is committed.
  CD.movePreview = function (w, id, delta) {
    var c = camp(w, id);
    if (!c || c.program || (c.status !== 'draft' && c.status !== 'scheduled')) return { ok: false, blocked: true, conflicts: [{ severity: 'block', text: c && c.program ? 'Always-on programs have no dates.' : 'Only a campaign that has not started can move.' }] };
    var s = c.startTick + delta * 24, e = c.endTick + delta * 24, cf = [];
    try { cf = MC.plan.conflicts(w, id, s, e); } catch (x) { cf = []; }
    return { ok: true, blocked: cf.some(function (x) { return x.severity === 'block'; }), newStart: s, newEnd: e, conflicts: cf };
  };

  /* ======================= guardrail: a blackout in the plan also stops agents changing paid ad spend ======================= */
  var PAID_ACTIONS = { 'campaign/setBudget': 1, 'campaign/setAlloc': 1, 'campaign/setEnd': 1, 'campaign/setChannelPaused': 1, 'campaign/create': 1, 'campaign/applyPlan': 1 };
  CD.blackoutsFor = function (w, day, channels) {
    var out = [];
    try { MC.plan.state(w).holds.forEach(function (h) { if (h.kind === 'blackout' && h.fromDay <= day && h.toDay >= day && (!h.channels || !channels || h.channels.some(function (ch) { return channels.indexOf(ch) >= 0; }))) out.push(h); }); } catch (e) { /* plan optional */ }
    return out;
  };
  // Paid channels an action would change spend on, for the check below.
  function paidTouched(w, a) {
    var x = (a && a.payload) || {}, c = camp(w, x.id), paid = MC.CH.PAID;
    if (a.type === 'campaign/setBudget') return sortedKeys(x.byChannel || {}).filter(function (ch) { return paid.indexOf(ch) >= 0 && c && (+x.byChannel[ch] || 0) !== ((c.budget.byChannel || {})[ch] || 0); });
    if (a.type === 'campaign/setAlloc') return paid.indexOf(x.channel) >= 0 ? [x.channel] : [];
    if (a.type === 'campaign/setEnd') return c && x.endTick > c.endTick ? c.channels.filter(function (ch) { return paid.indexOf(ch) >= 0 && ((c.budget.byChannel || {})[ch] || 0) > 0; }) : [];
    if (a.type === 'campaign/setChannelPaused') return paid.indexOf(x.channel) >= 0 && x.paused === false ? [x.channel] : [];
    if (a.type === 'campaign/create' && x.campaign) return (x.campaign.channels || []).filter(function (ch) { return paid.indexOf(ch) >= 0 && ((x.campaign.budget && x.campaign.budget.byChannel || {})[ch] || 0) > 0; });
    return [];
  }
  CD.blackoutSpend = function (w, proposal) {
    var today = Math.floor(w.meta.tick / 24);
    for (var i = 0; i < ((proposal && proposal.actions) || []).length; i++) {
      var a = proposal.actions[i];
      if (!PAID_ACTIONS[a.type]) continue;
      var chs = paidTouched(w, a);
      if (!chs.length) continue;
      var x = a.payload || {}, startDay = a.type === 'campaign/create' && x.campaign ? Math.floor(x.campaign.startTick / 24) : today;
      var hit = CD.blackoutsFor(w, Math.max(today, startDay), chs)[0];
      if (hit) return { pass: false, detail: 'Blackout “' + hit.label + '” is in the plan (' + T().dayLabel(hit.fromDay, { style: 'short' }) + (hit.toDay !== hit.fromDay ? ' to ' + T().dayLabel(hit.toDay, { style: 'short' }) : '') + '). Agents don’t change paid ad spend during a blackout.' };
    }
    return { pass: true, detail: 'No blackout stops this change to paid ad spend.' };
  };
  if (MC.guardrails && MC.guardrails.define) {
    MC.guardrails.define('blackoutSpend', { label: 'Blackout: paid spend', blocking: true, immutable: true, rule: 'A blackout in the Plan also stops agents changing paid ad spend (budgets, splits, longer runs, turning a paid channel back on).',
      fn: function (w, p) { return CD.blackoutSpend(w, p); } });
    if (MC.guardrails.BASE.indexOf('blackoutSpend') < 0) MC.guardrails.BASE.push('blackoutSpend');   /* P7B-W2 */
  }
})();
