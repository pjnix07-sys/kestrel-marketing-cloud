/* Marketing Cloud - MC.programs: always-on programs and the lifecycle coverage map (Phase 3, lane P).
   A program is a campaign with `program` set: an event or condition trigger, entry rules, re-entry, priority, exit rule
   (the daily cap and holdout are the campaign's own cap and holdoutPct). The simulator enrols people when the trigger fires
   (js/core/sim.js, "always-on programs"); this module owns what a trigger means, the event ledger the triggers read, the
   audience preview, the health numbers, the coverage map and the templates the Planner and the Always-on tab draw from.
   Events live in world.lifecycle = { ev: { type: { t: [ticks], i: [profile index], x: [extra] } } }, sorted by tick, written only
   by the sim (a pure hash of profile and day, never the rng streams) and by real ingest, so replay is exact.
   Sample workspace: sign-ups come from customer tenure, checkouts, browsing and birthdays are derived from the profile and
   the day by a stable hash, orders come from the real order path. A real workspace gets events from the backend. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var PR = MC.programs = MC.programs || {};

  var KEEP_DAYS = 120;
  var VIP_SPEND = 700;   // Summit tier: lifetime spend
  function U() { return MC.util; }
  function T() { return MC.time; }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function isInt(x) { return isNum(x) && Math.floor(x) === x; }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function clone(o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); }
  function num(n) { return MC.fmt ? MC.fmt.num(Math.round(n)) : String(Math.round(n)); }
  function plural(n, a, b) { return num(n) + ' ' + (n === 1 ? a : b); }
  function NEVER() { return (MC.data && typeof MC.data.NEVER === 'number') ? MC.data.NEVER : -9999; }

  /* ======================= what a trigger means ======================= */
  // unit: whether the wait is in hours or days; ev: the ledger event it reads (null: a condition checked daily).
  PR.TRIGGERS = {
    signup: { label: 'Signs up', ev: 'signup', unit: 'hours', def: 1, moment: 'signup' },
    browse_abandoned: { label: 'Browses without adding to cart', ev: 'browse', unit: 'hours', def: 24, moment: 'browse' },
    checkout_abandoned: { label: 'Starts checkout without ordering', ev: 'checkout', unit: 'hours', def: 4, moment: 'checkout' },
    first_order: { label: 'Places their first order', ev: 'order', first: true, unit: 'hours', def: 24, moment: 'first_order' },
    order: { label: 'Places an order', ev: 'order', unit: 'days', def: 3, moment: 'first_order' },
    replenish: { label: 'Is due to reorder', ev: 'order', unit: 'days', def: 45, category: true, moment: 'repeat' },
    vip: { label: 'Reaches the Summit tier', ev: 'vip', unit: 'hours', def: 1, moment: 'vip' },
    birthday: { label: 'Has a birthday', ev: 'birthday', unit: 'hours', def: 0, moment: 'birthday' },
    no_order: { label: 'Has not ordered for a while', ev: null, unit: 'days', def: 120, moment: 'lapsed' },
    form_submitted: { label: 'Submits a form', ev: 'form_submitted', unit: 'hours', def: 0, moment: 'signup', form: true }   /* P8-C: always scoped to one form (trigger.formId), never unscoped */
  };
  PR.TRIGGER_ORDER = ['signup', 'browse_abandoned', 'checkout_abandoned', 'first_order', 'order', 'replenish', 'vip', 'birthday', 'no_order', 'form_submitted'];

  // The customer's lifecycle, in order. `group` splits the map into the path and the moments that can happen any time.
  PR.MOMENTS = [
    { id: 'signup', label: 'Signs up', group: 'path', template: 'welcome', ev: 'signup', window: 'sign-ups', hint: 'A welcome series when someone joins.' },
    { id: 'browse', label: 'Browses', group: 'path', template: 'browse', ev: 'browse', window: 'browsing sessions without a cart', hint: 'A nudge for people who looked and left.' },
    { id: 'checkout', label: 'Leaves a checkout', group: 'path', template: 'checkout', ev: 'checkout', window: 'checkouts started without an order', hint: 'The reminder with the biggest return.' },
    { id: 'first_order', label: 'First order', group: 'path', template: 'post_purchase', ev: 'order', first: true, window: 'first orders', hint: 'Thank them and help them get started.' },
    { id: 'repeat', label: 'Orders again', group: 'path', template: 'replenish', ev: 'order', window: 'repeat orders', hint: 'Remind them when it is time to reorder.' },
    { id: 'vip', label: 'Becomes a VIP', group: 'path', template: 'vip', ev: 'vip', window: 'people reaching Summit', hint: 'Recognise your best customers.' },
    { id: 'lapsing', label: 'Slipping away', group: 'path', template: 'lapsing', cond: 'lapsing', hint: 'Reach people 60 days after their last order, before they are gone.' },
    { id: 'lapsed', label: 'Lapsed', group: 'path', template: 'winback', cond: 'lapsed', hint: 'Win back people who stopped ordering.' },
    { id: 'birthday', label: 'Birthday', group: 'any', template: 'birthday', ev: 'birthday', window: 'birthdays', hint: 'A small gift on their day.' }
  ];
  var MOMENT_BY = {};
  PR.MOMENTS.forEach(function (m) { MOMENT_BY[m.id] = m; });
  PR.moment = function (id) { return MOMENT_BY[id] || null; };

  // Which moments does a program cover? (An "any order" program covers both first and repeat orders.)
  PR.momentsOf = function (program) {
    var p = PR.norm(program), t = p.trigger.type;
    if (t === 'no_order') return [(p.trigger.days || 120) <= 90 ? 'lapsing' : 'lapsed'];
    if (t === 'order') return ['first_order', 'repeat'];
    return [PR.TRIGGERS[t].moment];
  };

  /* ======================= program fields ======================= */
  var CATS = ['hike', 'camp', 'climb', 'run', 'apparel'];
  var CAT_LABEL = { hike: 'hiking', camp: 'camping', climb: 'climbing', run: 'trail running', apparel: 'apparel' };
  PR.CATS = CATS; PR.CAT_LABEL = CAT_LABEL;

  function legacy(p) {
    var days = /(\d+)\s*day/i.exec(String(p.trigger || ''));
    var out = { trigger: { type: 'no_order', days: days ? +days[1] : 120 }, reentry: isNum(p.reentryDays) ? { mode: 'days', days: p.reentryDays } : { mode: 'never', days: 0 },
      exit: { onOrder: /order/i.test(String(p.exit || '')) } };
    return out;
  }
  // norm(program) -> a complete program with every field present. Accepts the old string form ({trigger: 'No order in 120 days', ...}).
  PR.norm = function (p) {
    if (!isObj(p)) p = {};
    if (typeof p.trigger === 'string') p = legacy(p);
    var tr = isObj(p.trigger) ? p.trigger : {}, type = PR.TRIGGERS[tr.type] ? tr.type : 'no_order', def = PR.TRIGGERS[type];
    var trigger = { type: type };
    if (def.unit === 'hours') trigger.hours = isNum(tr.hours) ? tr.hours : def.def;
    else trigger.days = isNum(tr.days) ? tr.days : def.def;
    if (def.category) trigger.category = CATS.indexOf(tr.category) >= 0 ? tr.category : null;
    if (def.form) trigger.formId = typeof tr.formId === 'string' && /^[\w-]{1,40}$/.test(tr.formId) ? tr.formId : null;   /* P8-C */
    var re = isObj(p.reentry) ? p.reentry : {};
    var mode = ['never', 'days', 'always'].indexOf(re.mode) >= 0 ? re.mode : 'never';
    return {
      trigger: trigger,
      reentry: { mode: mode, days: mode === 'days' ? (isNum(re.days) ? re.days : 90) : 0 },
      priority: isNum(p.priority) ? p.priority : 5,
      onConflict: p.onConflict === 'skip' ? 'skip' : 'wait',
      exit: { onOrder: !(p.exit && p.exit.onOrder === false), onUnmatch: !!(p.exit && p.exit.onUnmatch) },   // onUnmatch: Phase 7 N5, leave when no longer in the audience
      template: typeof p.template === 'string' ? p.template : undefined,
      freq: isObj(p.freq) && isInt(p.freq.max) ? { max: p.freq.max, days: p.freq.days } : null   // P7B-W3: at most max messages from this program per person in `days` days
    };
  };
  PR.programErr = function (p) {
    if (!isObj(p)) return 'Describe the program.';
    if (!isObj(p.trigger) || !PR.TRIGGERS[p.trigger.type]) return 'Pick what starts the program.';
    var def = PR.TRIGGERS[p.trigger.type];
    if (def.unit === 'hours' && p.trigger.hours !== undefined && !(isInt(p.trigger.hours) && p.trigger.hours >= 0 && p.trigger.hours <= 720)) return 'The wait must be 0 to 720 hours.';
    if (def.unit === 'days' && p.trigger.days !== undefined && !(isInt(p.trigger.days) && p.trigger.days >= 1 && p.trigger.days <= 730)) return 'The wait must be 1 to 730 days.';
    if (p.trigger.category !== undefined && p.trigger.category !== null && CATS.indexOf(p.trigger.category) < 0) return 'Pick a product category from the list.';
    if (def.form && !(typeof p.trigger.formId === 'string' && /^[\w-]{1,40}$/.test(p.trigger.formId))) return 'Pick the form that starts this program.';   /* P8-C: no unscoped form triggers */
    if (p.reentry !== undefined) {
      if (!isObj(p.reentry) || ['never', 'days', 'always'].indexOf(p.reentry.mode) < 0) return 'Re-entry is never, after some days, or every time.';
      if (p.reentry.mode === 'days' && !(isInt(p.reentry.days) && p.reentry.days >= 1 && p.reentry.days <= 730)) return 'Re-entry days must be 1 to 730.';
    }
    if (p.freq !== undefined && p.freq !== null && !(isObj(p.freq) && isInt(p.freq.max) && p.freq.max >= 1 && p.freq.max <= 8 && [1, 2, 3, 7, 14, 30].indexOf(p.freq.days) >= 0)) return 'A frequency rule is 1 to 8 messages in 1, 2, 3, 7, 14 or 30 days.';   // P7B-W3
    if (p.priority !== undefined && !(isInt(p.priority) && p.priority >= 1 && p.priority <= 9)) return 'Priority is a number from 1 to 9.';
    if (p.onConflict !== undefined && p.onConflict !== 'wait' && p.onConflict !== 'skip') return 'When two programs qualify, wait or skip.';
    return null;
  };
  // Event programs enrol people when something happens; a condition program ("no order in N days") enrols whoever matches its audience.
  PR.isEvent = function (c) {
    if (!c || !c.program) return false;
    var def = PR.TRIGGERS[PR.norm(c.program).trigger.type];
    return !!def.ev;
  };
  PR.delayH = function (trigger) {
    var def = PR.TRIGGERS[trigger.type];
    return def.unit === 'hours' ? (trigger.hours || 0) : (trigger.days || 0) * 24;
  };
  PR.isProgram = function (c) { return !!(c && c.program); };
  PR.list = function (world) {
    var C = world.campaigns, out = [];
    ((C && C.order) || []).forEach(function (id) { var c = C.byId[id]; if (c && c.program && c.status !== 'completed') out.push(c); });
    return out;
  };

  /* ======================= words ======================= */
  function hoursText(h) {
    if (!h) return 'right away';
    if (h % 24 === 0) return plural(h / 24, 'day', 'days');
    return plural(h, 'hour', 'hours');
  }
  PR.describe = function (program) {
    var p = PR.norm(program), tr = p.trigger, d = PR.TRIGGERS[tr.type], t, wait = PR.delayH(tr);
    switch (tr.type) {
      case 'signup': t = 'Someone signs up' + (wait ? ', ' + hoursText(wait) + ' later' : ''); break;
      case 'browse_abandoned': t = 'Someone browses and leaves without a cart or an order for ' + hoursText(wait); break;
      case 'checkout_abandoned': t = 'Someone starts checkout and has not ordered ' + hoursText(wait) + ' later'; break;
      case 'first_order': t = hoursText(wait) + (wait ? ' after' : '') + ' their first order'; break;
      case 'order': t = plural(tr.days, 'day', 'days') + ' after an order'; break;
      case 'replenish': t = plural(tr.days, 'day', 'days') + ' after an order of ' + (tr.category ? CAT_LABEL[tr.category] + ' gear' : 'any category') + ', if they have not reordered'; break;
      case 'vip': t = 'Someone reaches the Summit tier'; break;
      case 'birthday': t = 'It is their birthday'; break;
      case 'form_submitted': t = 'Someone submits ' + (tr.formId ? 'the form “' + (MC.forms && MC.forms.form && MC.store && MC.store.getState && MC.forms.form(MC.store.getState(), tr.formId) ? MC.forms.form(MC.store.getState(), tr.formId).name : tr.formId) + '”' : 'a form') + (wait ? ', ' + hoursText(wait) + ' later' : ''); break;   /* P8-C */
      default: t = 'No order in ' + plural(tr.days, 'day', 'days');
    }
    var re = p.reentry;
    return {
      trigger: t, short: d.label,
      reentry: re.mode === 'never' ? 'Never again' : (re.mode === 'always' ? 'Every time it happens' : 'Again after ' + plural(re.days, 'day', 'days')),
      exit: (p.exit.onOrder ? 'Leaves when they order' : 'Leaves when the journey ends') + (p.exit.onUnmatch ? ', or when they no longer match the audience' : ''),
      priority: 'Priority ' + p.priority + (p.onConflict === 'skip' ? ', skips if a stronger program has them' : ', waits for a stronger program to finish')
    };
  };

  /* ======================= the event ledger ======================= */
  PR.ensure = function (world) {
    if (!world.lifecycle) {
      world.lifecycle = { ev: {}, day: null };
      // Sign-up moments are known from customer tenure in every workspace (static, so replay-safe).
      var P = world.profiles, items = [], i;
      for (i = 0; P && i < P.n; i++) {
        var ten = P.tenure[i];
        if (ten >= 0 && ten <= 60) items.push([(-ten) * 24 + hashU(i, 'su-h') % 24, i, 0]);
      }
      PR.addMany(world, 'signup', items);
    }
    return world.lifecycle;
  };
  function laneOf(world, type) {
    var L = world.lifecycle;
    return L.ev[type] || (L.ev[type] = { t: [], i: [], x: [] });
  }
  // Insert keeping ticks sorted (events almost always arrive in order, so this is an append).
  PR.note = function (world, type, i, t, x) {
    var L = PR.ensure(world), lane = laneOf(world, type), k = lane.t.length;
    while (k > 0 && lane.t[k - 1] > t) k--;
    if (k === lane.t.length) { lane.t.push(t); lane.i.push(i); lane.x.push(x || 0); }
    else { lane.t.splice(k, 0, t); lane.i.splice(k, 0, i); lane.x.splice(k, 0, x || 0); }
  };
  PR.addMany = function (world, type, items) {
    var lane = laneOf(world, type);
    items.sort(function (a, b) { return (a[0] - b[0]) || (a[1] - b[1]); });
    if (!lane.t.length || !items.length || items[0][0] >= lane.t[lane.t.length - 1]) {
      items.forEach(function (it) { lane.t.push(it[0]); lane.i.push(it[1]); lane.x.push(it[2] || 0); });
    } else items.forEach(function (it) { PR.note(world, type, it[1], it[0], it[2]); });
  };
  function firstAfter(lane, tick) {   // index of the first event with t > tick
    var lo = 0, hi = lane.t.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (lane.t[mid] > tick) hi = mid; else lo = mid + 1; }
    return lo;
  }
  // fn(t, i, x) for every event with after < t <= upTo.
  PR.scan = function (world, type, after, upTo, fn) {
    var L = world.lifecycle, lane = L && L.ev[type];
    if (!lane) return;
    for (var k = firstAfter(lane, after); k < lane.t.length && lane.t[k] <= upTo; k++) fn(lane.t[k], lane.i[k], lane.x[k]);
  };
  PR.prune = function (world, tick) {
    var L = world.lifecycle;
    if (!L) return;
    var cut = tick - KEEP_DAYS * 24;
    Object.keys(L.ev).forEach(function (type) {
      var lane = L.ev[type], k = firstAfter(lane, cut);
      if (k > 0) { lane.t = lane.t.slice(k); lane.i = lane.i.slice(k); lane.x = lane.x.slice(k); }
    });
  };

  /* ======================= deriving events (sample workspace) ======================= */
  // A stable hash of (profile, day, salt) in [0, 1): no rng stream is touched, so adding programs never shifts any other draw.
  function mix(h, a, b) {
    var x = (h ^ Math.imul((a | 0) + 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x7f4a7c15, 0xc2b2ae35)) >>> 0;
    x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d) >>> 0; x ^= x >>> 12; x = Math.imul(x, 0x297a2d39) >>> 0; x ^= x >>> 15;
    return x >>> 0;
  }
  var SALT = { co: 11, br: 23, hr: 37, su: 41, bd: 53 };
  function h0Of(world) {
    var P = world.profiles, c = world._lcH;
    if (c && c.id === P.id && c.n === P.n) return c.h;
    var h = new Uint32Array(P.n), fnv = U().fnv1a;
    for (var i = 0; i < P.n; i++) h[i] = fnv(P.id[i] + '|lc');
    world._lcH = { id: P.id, n: P.n, h: h };
    return h;
  }
  function hashU(i, salt) { return U().fnv1a(String(i) + '|' + salt); }
  var RATE = { checkout: 0.025, browse: 0.022, signup: 0.002 };

  // Events for day d (all hours of it; they only become visible as their tick comes due).
  PR.genDay = function (world, d, forward) {
    var P = world.profiles, n = P.n, h0 = h0Of(world), co = [], br = [], bd = [], su = [], i;
    var doy = ((d % 365) + 365) % 365;
    for (i = 0; i < n; i++) {
      var v = Math.min(P.visits30[i], 12), k = (1 + v) / 4, hh = h0[i];
      if (mix(hh, d, SALT.co) / 4294967296 < RATE.checkout * k) co.push([d * 24 + (mix(hh, d, SALT.co + SALT.hr) % 14) + 8, i, 0]);   // 8:00-21:00
      if (mix(hh, d, SALT.br) / 4294967296 < RATE.browse * k) br.push([d * 24 + (mix(hh, d, SALT.br + SALT.hr) % 14) + 8, i, 0]);
      if (hh % 365 === doy) bd.push([d * 24 + 9, i, 0]);
      if (forward && P.orders[i] <= 1 && (P.consent[i] & 1) && !(P.unsub[i] & 1) && mix(hh, d, SALT.su) / 4294967296 < RATE.signup) su.push([d * 24 + (mix(hh, d, SALT.su + SALT.hr) % 14) + 8, i, 0]);
    }
    PR.ensure(world);
    PR.addMany(world, 'checkout', co); PR.addMany(world, 'browse', br); PR.addMany(world, 'birthday', bd);
    if (su.length) PR.addMany(world, 'signup', su);
  };
  // Called once while the sample world is generated: 60 days of derived events and the last orders on record.
  PR.seedHistory = function (world, day0) {
    PR.ensure(world);
    var P = world.profiles, ord = [], i;
    for (var d = day0; d < 0; d++) PR.genDay(world, d, false);
    for (i = 0; i < P.n; i++) {
      var lo = P.lastOrder[i];
      if (lo !== NEVER() && lo >= day0 && lo < 0) ord.push([lo * 24 + 8 + (hashU(i, 'ord') % 12), i, P.cat[i] * 2 + (P.orders[i] === 1 ? 1 : 0)]);
    }
    PR.addMany(world, 'order', ord);
  };
  // Day roll: derive today's events and drop old ones. The real workspace gets its events from the backend instead.
  PR.dayRoll = function (world, d) {
    if (!world.profiles) return;
    PR.ensure(world);
    if (!(world.meta && world.meta.real)) PR.genDay(world, d, true);
    PR.prune(world, d * 24);
  };
  // Order hook (js/core/sim.js bookOrder): the order is an event, the first order and the Summit tier are moments of their own,
  // and "leaves when they order" is applied to everyone currently in an always-on program.
  PR.afterOrder = function (world, i, prevOrders, prevSpend, tick) {
    var P = world.profiles;
    PR.ensure(world);
    PR.note(world, 'order', i, tick, P.cat[i] * 2 + (prevOrders === 0 ? 1 : 0));
    if (prevSpend < VIP_SPEND && P.spend[i] >= VIP_SPEND) PR.note(world, 'vip', i, tick, 0);
    var C = world.campaigns, en = world.enroll || {}, ord = (C && C.order) || [];
    for (var k = 0; k < ord.length; k++) {
      var c = C.byId[ord[k]], E = en[ord[k]];
      if (!c || !c.program || !E || !E.step || E.step[i] < 0 || (c.status !== 'live' && c.status !== 'paused')) continue;
      if (!PR.norm(c.program).exit.onOrder) continue;
      E.step[i] = -2; E.exited = (E.exited || 0) + 1;
      if (E.pStat) E.pStat.left = (E.pStat.left || 0) + 1;
      if (MC.ledger) MC.ledger.exited(world, i, MC.ledger.campIdx(world, c.id), tick, 'goal');   // Phase 6 M1: per-person history
    }
  };
  // A backend event (real workspace). Types are matched loosely because every shop names them differently.
  PR.ingestEvent = function (world, i, ev, tick) {
    var tp = String(ev && ev.type || '').toLowerCase(), at = ev && ev.at ? (MC.real && MC.real.tickAt ? MC.real.tickAt(world, ev.at) : tick) : tick;
    at = Math.min(at, tick);
    if (/sign(ed)?.?up|subscri|regist|account.?creat/.test(tp)) PR.note(world, 'signup', i, at, 0);
    else if (/checkout/.test(tp)) PR.note(world, 'checkout', i, at, 0);
    else if (/browse|product.?view|viewed.?product|page.?view/.test(tp)) PR.note(world, 'browse', i, at, 0);
    else if (/birthday|anniversary/.test(tp)) PR.note(world, 'birthday', i, at, 0);
  };

  /* ======================= audience preview, health ======================= */
  function reachMask(c) {
    var m = 0, BIT = MC.CH.BIT;
    (c.channels || []).forEach(function (ch) { if (MC.CH.OWNED.indexOf(ch) >= 0) m |= BIT[ch]; });
    return m || 1;
  }
  // The people a program would have taken in over the last `days` days, from the ledger and today's profiles.
  // spec: a campaign or { program, segmentId, include, suppress, channels }. Returns { entered, reachable, perWeek, kind }.
  PR.preview = function (world, spec, days) {
    days = days || 30;
    var p = PR.norm(spec.program), tr = p.trigger, def = PR.TRIGGERS[tr.type], P = world.profiles, t = world.meta.tick, d = T().dayOf(t);
    var mask = reachMask(spec), seen = {}, entered = 0, reach = 0, i;
    var bits = null;
    if (spec.segmentId || (spec.include || []).length) {
      try { bits = MC.sim.audienceBits(world, { segmentId: spec.segmentId, include: spec.include || [], suppress: spec.suppress || [] }); } catch (e) { bits = null; }
    }
    function take(j) {
      if (seen[j] || (bits && !bits[j])) return;
      seen[j] = 1; entered++;
      if ((P.consent[j] & mask) & ~P.unsub[j]) reach++;
    }
    if (!def.ev) {   // a condition: people whose last order was `days` ago, in the audience
      for (i = 0; i < P.n; i++) {
        var lo = P.lastOrder[i];
        if (lo === NEVER()) continue;
        var since = d - lo;
        if (since >= tr.days && since < tr.days + days) take(i);
      }
    } else {
      var wait = PR.delayH(tr), from = t - days * 24 - wait, to = t - wait;
      PR.scan(world, def.ev, from, to, function (te, j, x) {
        if (def.first && !(x & 1)) return;
        if (tr.type === 'order' || tr.type === 'replenish' || tr.type === 'first_order') { /* every order counts */ }
        if (def.category && tr.category && Math.floor(x / 2) !== CATS.indexOf(tr.category)) return;
        if (def.form && !(MC.forms && tr.formId && MC.forms.num({ id: tr.formId }) === x)) return;   /* P8-C */
        var od = T().dayOf(te), lo2 = P.lastOrder[j];
        if ((tr.type === 'checkout_abandoned' || tr.type === 'browse_abandoned') && lo2 !== NEVER() && lo2 >= od) return;
        if (tr.type === 'replenish' && lo2 !== NEVER() && lo2 > od) return;
        take(j);
      });
    }
    return { entered: entered, reachable: reach, perWeek: entered / (days / 7), days: days, kind: def.ev ? 'event' : 'condition' };
  };

  // Health of one program: who is in it, how many entered this week, and how many of those ordered.
  PR.stats = function (world, c) {
    var E = world.enroll && world.enroll[c.id], P = world.profiles, t = world.meta.tick;
    var out = { active: 0, entered: 0, week: 0, ordered: 0, rate: null, revenue: 0, skipped: {}, held: 0 };
    if (!E || !E.step) return out;
    var i, ent = 0, ord = 0;
    for (i = 0; i < P.n; i++) {
      var s = E.step[i];
      if (s === -1) continue;
      if (s >= 0) out.active++;
      if (E.ctl[i]) continue;
      ent++;
      if (E.flags[i] & 4) { ord++; out.revenue += E.rev[i]; }
    }
    out.entered = ent; out.ordered = ord; out.rate = ent ? ord / ent : null;
    if (E.eLog) for (i = E.eLog.length - 1; i >= 0 && E.eLog[i] > t - 168; i--) out.week++;
    else if (!PR.isEvent(c)) out.week = 0;
    out.skipped = E.pStat ? clone(E.pStat) : {};
    out.held = E.pWait ? E.pWait.length / 3 : 0;
    return out;
  };

  /* ======================= the coverage map ======================= */
  function countEv(world, type, days, first) {
    var t = world.meta.tick, n = 0;
    PR.scan(world, type, t - days * 24, t, function (te, j, x) { if (first === undefined || ((x & 1) === 1) === first) n++; });
    return n;
  }
  function momentSize(world, m) {
    var P = world.profiles, d = T().dayOf(world.meta.tick), i, n = 0;
    if (m.cond) {
      for (i = 0; i < P.n; i++) {
        var lo = P.lastOrder[i];
        if (lo === NEVER()) continue;
        var since = d - lo;
        if (m.cond === 'lapsing' ? (since >= 60 && since < 120) : since >= 120) n++;
      }
      return { n: n, text: num(n) + (m.cond === 'lapsing' ? ' customers last ordered 60 to 119 days ago' : ' customers have not ordered in 120 days or more') };
    }
    if (m.ev === 'birthday') {
      var doy = ((d % 365) + 365) % 365, h0 = h0Of(world);
      for (i = 0; i < P.n; i++) if (((h0[i] % 365) - doy + 365) % 365 < 30) n++;
      return { n: n, text: num(n) + ' customers have a birthday in the next 30 days' };
    }
    n = countEv(world, m.ev, 60, m.id === 'first_order' ? true : (m.id === 'repeat' ? false : undefined));
    return { n: n, text: num(n) + ' ' + m.window + ' in the last 60 days' };
  }
  // coverage(world) -> { moments: [{ id, label, group, hint, state: 'covered'|'draft'|'gap', programs, size, entering, rate, pending }], gaps, covered }
  PR.coverage = function (world) {
    var progs = PR.list(world), out = [], covered = 0, gaps = 0;
    var pending = {};
    ((world.proposals && world.proposals.open) || []).forEach(function (pid) {
      var pr = world.proposals.byId[pid];
      if (pr && pr.status === 'pending' && pr.target && pr.target.kind === 'moment') pending[pr.target.id] = pid;
    });
    PR.MOMENTS.forEach(function (m) {
      var mine = progs.filter(function (c) { return PR.momentsOf(c.program).indexOf(m.id) >= 0; });
      var live = mine.filter(function (c) { return c.status === 'live' || c.status === 'paused' || c.status === 'scheduled'; });
      var row = { id: m.id, label: m.label, group: m.group, hint: m.hint, template: m.template, programs: [], size: momentSize(world, m), entering: 0, ordered: 0, entered: 0, rate: null, pending: pending[m.id] || null };
      mine.forEach(function (c) {
        var st = PR.stats(world, c);
        row.programs.push({ id: c.id, name: c.name, status: c.status, week: st.week, rate: st.rate, active: st.active, entered: st.entered, ordered: st.ordered });
      });
      live.forEach(function (c) {
        var st = PR.stats(world, c);
        row.entering += st.week; row.entered += st.entered; row.ordered += st.ordered;
      });
      row.rate = row.entered ? row.ordered / row.entered : null;
      row.state = live.length ? 'covered' : (mine.length ? 'draft' : 'gap');
      if (row.state === 'covered') covered++; else if (row.state === 'gap') gaps++;
      out.push(row);
    });
    return { moments: out, covered: covered, gaps: gaps, programs: progs.length };
  };
  // The question the agent asks about a gap, in plain words.
  PR.gapText = function (m) {
    var TXT = {
      signup: 'No welcome flow', browse: 'No browse follow-up', checkout: 'No abandoned-checkout flow', first_order: 'No post-purchase flow',
      repeat: 'No reorder reminders', vip: 'No VIP welcome', lapsing: 'Nothing for customers who are slipping away', lapsed: 'No win-back flow', birthday: 'No birthday message'
    };
    return (TXT[m.id] || 'No flow') + ': ' + m.size.text + '. Draft one?';
  };

  /* ======================= templates ======================= */
  var CH_NAME = { email: 'email', sms: 'SMS', push: 'push' };
  function S(id, ch, label, next) { return { id: id, type: 'send', label: label, channel: ch, next: next }; }
  function W(id, h, next) { return { id: id, type: 'wait', label: 'Wait ' + (h % 24 === 0 ? (h / 24) + (h === 24 ? ' day' : ' days') : h + ' hours'), waitH: h, next: next }; }
  function D(id, kind, label, yes, no) { return { id: id, type: 'decide', label: label, rule: { kind: kind }, yes: yes, no: no }; }
  function X(id) { return { id: id, type: 'exit', label: 'Exit' }; }
  function E0(next) { return { id: 's1', type: 'entry', label: 'Enters the program', next: next }; }
  // Journeys use the step types every journey has (send, wait, decide, exit); the editor can take them from there.
  function nudge(ch, first, second, wait, yesKind) {
    return [E0('s2'), S('s2', ch[0], first, 's3'), W('s3', wait, 's4'), D('s4', yesKind || 'purchased', yesKind === 'opened' ? 'Opened?' : 'Ordered?', 's7', 's5'),
      S('s5', ch[1] || ch[0], second, 's6'), W('s6', 48, 's7'), X('s7')];
  }
  PR.TEMPLATES = [
    { id: 'welcome', name: 'Welcome series', moment: 'signup', blurb: 'Say hello when someone signs up, then nudge a first order.', channels: ['email'], tone: 'warm', offer: 'freeship',
      program: { trigger: { type: 'signup', hours: 1 }, reentry: { mode: 'never' }, priority: 6, onConflict: 'wait', exit: { onOrder: true } }, daily: { email: 8 }, goal: { type: 'conversions', target: 60 },
      steps: function (ch) { return nudge(ch, 'Welcome', 'First-order nudge', 72); } },
    { id: 'browse', name: 'Browse follow-up', moment: 'browse', blurb: 'A light reminder for people who looked at gear and left.', channels: ['email'], tone: 'practical', offer: 'none',
      program: { trigger: { type: 'browse_abandoned', hours: 24 }, reentry: { mode: 'days', days: 14 }, priority: 3, onConflict: 'skip', exit: { onOrder: true } }, daily: { email: 12 }, goal: { type: 'conversions', target: 120 },
      steps: function (ch) { return [E0('s2'), S('s2', ch[0], 'Still looking?', 's3'), W('s3', 72, 's4'), D('s4', 'purchased', 'Ordered?', 's5', 's5'), X('s5')]; } },
    { id: 'checkout', name: 'Abandoned checkout', moment: 'checkout', blurb: 'Remind people who started checkout and did not finish.', channels: ['email', 'sms'], tone: 'warm', offer: 'freeship',
      program: { trigger: { type: 'checkout_abandoned', hours: 4 }, reentry: { mode: 'days', days: 7 }, priority: 8, onConflict: 'wait', exit: { onOrder: true } }, daily: { email: 10, sms: 8 }, goal: { type: 'conversions', target: 200 },
      steps: function (ch) { return nudge(['email', ch.indexOf('sms') >= 0 ? 'sms' : 'email'], 'Your cart is waiting', 'Last reminder', 24); } },
    { id: 'post_purchase', name: 'Post-purchase', moment: 'first_order', blurb: 'Thank them and share care tips three days after an order.', channels: ['email'], tone: 'warm', offer: 'none',
      program: { trigger: { type: 'order', days: 3 }, reentry: { mode: 'days', days: 14 }, priority: 3, onConflict: 'skip', exit: { onOrder: false } }, daily: { email: 8 }, goal: { type: 'engagement', target: 400 },
      steps: function (ch) { return [E0('s2'), S('s2', ch[0], 'Thank you and tips', 's3'), W('s3', 168, 's4'), S('s4', ch[0], 'Gear that goes with it', 's5'), X('s5')]; } },
    { id: 'replenish', name: 'Reorder reminder', moment: 'repeat', blurb: 'Remind people when the camping gear they bought is due for a refill.', channels: ['email'], tone: 'practical', offer: 'none',
      program: { trigger: { type: 'replenish', days: 45, category: 'camp' }, reentry: { mode: 'always' }, priority: 4, onConflict: 'skip', exit: { onOrder: true } }, daily: { email: 6 }, goal: { type: 'conversions', target: 80 },
      steps: function (ch) { return [E0('s2'), S('s2', ch[0], 'Time to restock', 's3'), W('s3', 120, 's4'), D('s4', 'purchased', 'Ordered?', 's6', 's5'), S('s5', ch[0], 'Restock reminder', 's6'), X('s6')]; } },
    { id: 'vip', name: 'VIP welcome', moment: 'vip', blurb: 'Recognise people the moment they reach the Summit tier.', channels: ['email'], tone: 'warm', offer: 'gift',
      program: { trigger: { type: 'vip', hours: 1 }, reentry: { mode: 'never' }, priority: 5, onConflict: 'wait', exit: { onOrder: false } }, daily: { email: 4 }, goal: { type: 'engagement', target: 100 },
      steps: function (ch) { return [E0('s2'), S('s2', ch[0], 'Welcome to Summit', 's3'), X('s3')]; } },
    { id: 'lapsing', name: 'We miss you', moment: 'lapsing', blurb: 'Reach people 60 days after their last order, before they drift off.', channels: ['email'], tone: 'warm', offer: 'none',
      program: { trigger: { type: 'no_order', days: 60 }, reentry: { mode: 'days', days: 90 }, priority: 4, onConflict: 'skip', exit: { onOrder: true } }, daily: { email: 6 }, goal: { type: 'reactivation', target: 60 },
      steps: function (ch) { return nudge(ch, 'Been a while', 'Fresh picks for you', 96); } },
    { id: 'winback', name: 'Win-back', moment: 'lapsed', blurb: 'Win back people who have not ordered in four months, with an offer.', channels: ['email', 'sms'], tone: 'warm', offer: 'pct15',
      program: { trigger: { type: 'no_order', days: 120 }, reentry: { mode: 'days', days: 90 }, priority: 4, onConflict: 'skip', exit: { onOrder: true } }, daily: { email: 8, sms: 6 }, goal: { type: 'reactivation', target: 75 },
      steps: function (ch) { return nudge(['email', ch.indexOf('sms') >= 0 ? 'sms' : 'email'], 'Welcome back', 'Offer reminder', 96); } },
    { id: 'birthday', name: 'Birthday', moment: 'birthday', blurb: 'A small gift on their birthday.', channels: ['email'], tone: 'warm', offer: 'gift',
      program: { trigger: { type: 'birthday', hours: 0 }, reentry: { mode: 'days', days: 300 }, priority: 6, onConflict: 'wait', exit: { onOrder: false } }, daily: { email: 4 }, goal: { type: 'engagement', target: 150 },
      steps: function (ch) { return [E0('s2'), S('s2', ch[0], 'Happy birthday', 's3'), X('s3')]; } }
  ];
  var TPL = {};
  PR.TEMPLATES.forEach(function (t) { TPL[t.id] = t; });
  PR.template = function (id) { return TPL[id] || null; };

  function segmentFor(world, tpl) {
    var tr = tpl.program.trigger, rule;
    if (tr.type === 'no_order') rule = { op: 'all', items: [{ attr: 'lastOrderDays', cmp: 'gt', value: tr.days }] };
    else rule = { op: 'all', items: [{ attr: 'canEmail', cmp: 'is', value: true }] };
    var S0 = world.segments, found = null, key = JSON.stringify(rule);
    ((S0 && S0.order) || []).forEach(function (id) { var s = S0.byId[id]; if (!found && s && JSON.stringify(s.rule) === key) found = s.id; });
    if (found) return { id: found };
    var name = tr.type === 'no_order' ? 'Last order ' + tr.days + '+ days ago' : 'Email subscribers';
    return { segment: { name: name, rule: rule } };
  }
  // draft(world, templateId, opts?) -> { campaign, variants, segment? } ready for campaign/create (a draft you review before it can run).
  PR.draft = function (world, templateId, opts) {
    opts = opts || {};
    var tpl = TPL[templateId];
    if (!tpl) return null;
    var now = world.meta.tick, start = now + 1, end = start + 365 * 24, seed = world.meta.seed;
    var channels = tpl.channels.slice();
    var seg = segmentFor(world, tpl), byChannel = {}, total = 0, variants = [], alloc = {}, k = 0, sendHour = {};
    channels.forEach(function (ch) {
      var daily = tpl.daily[ch] || 6;
      byChannel[ch] = daily * 365; total += byChannel[ch];
      sendHour[ch] = ch === 'sms' ? 12 : 10;
      var drafts = MC.copy.generate({ channel: ch, tone: tpl.tone, productId: null, offer: tpl.offer, count: 2, seedKey: 'program:' + tpl.id + ':' + ch + ':' + (opts.n || 0) }, seed);
      var a = {};
      drafts.forEach(function (dr, j) {
        var fixed = typeof MC.copy.fixAll === 'function' ? MC.copy.fixAll(dr, world.guardrails && world.guardrails.brand) : dr, sc = MC.copy.score(fixed);
        var tmp = '$v' + (k++);
        variants.push({ tmpId: tmp, channel: ch, name: dr.name, fields: fixed.fields, tone: dr.tone, offer: dr.offer, productId: dr.productId,
          predicted: { score: sc.score, open: sc.predOpen, click: sc.predClick } });
        a[tmp] = 0.5;
      });
      alloc[ch] = a;
    });
    var program = PR.norm(tpl.program); program.template = tpl.id;
    var campaign = {
      name: opts.name || tpl.name, goal: clone(tpl.goal), startTick: start, endTick: end, segmentId: seg.id || '$1', suppress: [], include: [],
      channels: channels, productFocus: null, tone: tpl.tone, offer: tpl.offer, budget: { total: total, byChannel: byChannel }, alloc: alloc, sendHour: sendHour,
      journey: { steps: tpl.steps(channels) }, eventDay: null, program: program,
      brief: tpl.blurb + ' Always on: ' + PR.describe(program).trigger.toLowerCase() + '. Review the messages and turn it on when you are happy.'
    };
    var payload = { campaign: campaign, variants: variants };
    if (!seg.id) payload.segment = seg.segment;
    return payload;
  };
  /* ================= Phase 7 (lane N5): the entry panel, the publish guard and the priority list ================= */
  // Everything the one plain entry panel shows for a program: who enters and when, how they come back, when they leave, the goal, and an
  // estimate of recent matches (labelled as one: it replays the last 30 days of the ledger against today's rules).
  PR.entryPanel = function (world, c) {
    var p = PR.norm(c.program), d = PR.describe(c.program), seg = c.segmentId && world.segments.byId[c.segmentId];
    var est = PR.preview(world, { program: c.program, segmentId: c.segmentId, include: c.include, suppress: c.suppress, channels: c.channels }, 30);
    var out = {
      trigger: d.trigger, filter: seg ? 'People in “' + seg.name + '”' : 'Everyone who triggers it',
      reentry: d.reentry, exit: p.exit.onOrder ? 'Leaves when they order' : 'Leaves when the journey ends',
      exitUnmatch: p.exit.onUnmatch ? 'Also leaves when they no longer match the audience' : 'Stays in even if they stop matching the audience',
      goal: 'They place an order', estimate: est,
      estimateText: 'About ' + num(est.entered) + (est.entered === 1 ? ' person' : ' people') + ' would have entered in the last 30 days (' + num(est.reachable) + ' you can message), about ' + num(est.perWeek) + ' a week. This is an estimate from past activity, not a promise.'
    };
    out.sentence = d.trigger + (seg ? ', and they are in “' + seg.name + '”' : '') + '. ' + d.reentry + '. ' + out.exit + (p.exit.onUnmatch ? ' or when they stop matching' : '') + '.';
    return out;
  };
  // Live programs (other than c) that share people with c's audience: [{ id, name, people }].
  PR.overlapsOf = function (world, c) {
    var out = [];
    if (!c.segmentId || !MC.segments || !MC.segments.members) return out;
    var mine = MC.segments.members(world, c.segmentId);
    if (!mine) return out;
    PR.list(world).forEach(function (o) {
      if (o.id === c.id || o.status !== 'live' || !o.segmentId) return;
      var theirs = MC.segments.members(world, o.segmentId), n = 0;
      if (!theirs) return;
      for (var i = 0; i < mine.length; i++) if (mine[i] && theirs[i]) n++;
      if (n) out.push({ id: o.id, name: o.name, people: n });
    });
    return out;
  };
  // The guard's facts for campaign c with a (possibly unsaved) list of steps.
  PR.guardContext = function (world, c) {
    var vs = world.variants && world.variants.byId || {}, noUnsub = false, aud = null;
    Object.keys(vs).forEach(function (id) {
      var v = vs[id];
      if (v && v.campaignId === c.id && v.channel === 'email' && v.footer && v.footer.unsubscribe === false) noUnsub = true;
    });
    if (MC.segments && MC.segments.audienceOf) { try { var b = MC.segments.audienceOf(world, c), n = 0; for (var i = 0; i < b.length; i++) n += b[i]; aud = n; } catch (e) { aud = null; } }
    return { hasUnsubscribe: function () { return !noUnsub; }, audienceCount: aud, overlaps: PR.overlapsOf(world, c) };
  };
  PR.publishGuard = function (world, c, steps) { return MC.journey.guard(steps || (c.journey && c.journey.steps) || [], PR.guardContext(world, c)); };
  // What saving `steps` would do to the people inside right now.
  PR.midFlow = function (world, c, steps, opts) {
    var rows = (MC.select && MC.select.journeyStats ? MC.select.journeyStats(world, c.id) : null) || {};
    return MC.journey.midFlow((c.journey && c.journey.steps) || [], steps, rows, opts);
  };
  // Programs in the order they win when one person qualifies for two: the strongest first. [{ id, name, priority, onConflict, status }]
  PR.priorityList = function (world) {
    return PR.list(world).map(function (c) { var p = PR.norm(c.program); return { id: c.id, name: c.name, priority: p.priority, onConflict: p.onConflict, status: c.status, cap: c.cap || null }; })
      .sort(function (a, b) { return (b.priority - a.priority) || (a.name < b.name ? -1 : 1); });
  };

  /* ================= P7B-W3: frequency rule, re-entry analytics, "what would have happened last month" ================= */
  PR.FREQ_DAYS = [1, 2, 3, 7, 14, 30];
  PR.freqText = function (program) {
    var f = PR.norm(program).freq;
    return f ? 'At most ' + plural(f.max, 'message', 'messages') + ' from this program to one person in ' + (f.days === 1 ? 'a day' : f.days + ' days') + '. A person at the limit follows each send step’s “if they have hit a cap” choice.' : 'No limit of its own: only your workspace caps apply.';
  };
  // Re-entry analytics from the ledger: how many people came back, how long they took, and what the policy blocked.
  // Returns { ok, policy, entered, people, again, againPct, medianGapDays, blocked, alreadyIn, sentence }.
  PR.reentryStats = function (world, c) {
    var p = PR.norm(c.program || {}), lg = world.ledger, out = { ok: false, policy: PR.describe(c.program || {}).reentry, entered: 0, people: 0, again: 0, againPct: null, medianGapDays: null, blocked: 0, alreadyIn: 0 };
    if (!c.program) { out.sentence = 'Re-entry applies to always-on programs.'; return out; }
    var E = world.enroll && world.enroll[c.id];
    if (E && E.pStat) { out.blocked = E.pStat.reentry || 0; out.alreadyIn = E.pStat.alreadyIn || 0; }
    var ai = (world.campaigns.all || world.campaigns.order).indexOf(c.id);
    if (!lg || ai < 0) { out.sentence = 'Not enough data yet.'; return out; }
    var perPerson = {}, k, n = lg.k.length, gaps = [];
    for (k = 0; k < n; k++) {
      if (lg.k[k] !== 2 || lg.c[k] !== ai) continue;
      var who = Math.floor(k / lg.S);
      (perPerson[who] = perPerson[who] || []).push(lg.t[k]);
    }
    Object.keys(perPerson).forEach(function (w) {
      var ts = perPerson[w].sort(function (a, b) { return a - b; });
      out.people++; out.entered += ts.length;
      if (ts.length > 1) { out.again++; for (var q = 1; q < ts.length; q++) gaps.push((ts[q] - ts[q - 1]) / 24); }
    });
    out.ok = out.people > 0;
    out.againPct = out.people ? out.again / out.people : null;
    if (gaps.length) { gaps.sort(function (a, b) { return a - b; }); out.medianGapDays = Math.round(gaps[Math.floor(gaps.length / 2)]); }
    out.sentence = !out.ok ? 'Nobody has entered yet, so there is nothing to say about coming back.'
      : num(out.again) + ' of ' + num(out.people) + ' ' + (out.people === 1 ? 'person' : 'people') + ' came back through the program a second time' + (out.medianGapDays !== null ? ', usually after about ' + plural(out.medianGapDays, 'day', 'days') : '') +
        '. The policy (' + out.policy.toLowerCase() + ') held back ' + num(out.blocked) + ' and ' + num(out.alreadyIn) + ' were already inside.';
    return out;
  };
  var SIM_DAYS = 30;
  // Simulate the journey over the last `days` days from the logged events (a computed estimate, never animated): who would have entered,
  // who could be reached, and how many people and messages reach each step. A pure function of the world.
  // Returns { ok, reason, days, entered, reachable, unreachable, returning, rows:[{id,title,type,enter,sends}], sends:{channel:n}, ordersText, steps }.
  PR.simulate = function (world, c, steps, opts) {
    opts = opts || {};
    var days = opts.days || SIM_DAYS, W = MC.whatif, J = MC.journey;
    steps = steps || (c.journey && c.journey.steps) || [];
    var out = { ok: false, reason: '', days: days, entered: 0, reachable: 0, unreachable: 0, returning: 0, rows: [], sends: {}, exits: 0, estimate: true };
    if (!W || !W.project) { out.reason = 'Projection is not available.'; return out; }
    var pr = W.project(world, c, { steps: steps, exitOnOrder: opts.exitOnOrder });
    if (!pr.ok) { out.reason = pr.reason || 'Not enough data yet.'; return out; }
    var scale = pr.program ? days / 7 : 1;
    if (pr.program) {
      var pv = PR.preview(world, { program: c.program, segmentId: c.segmentId, include: c.include, suppress: c.suppress, channels: c.channels }, days);
      out.entered = pv.entered; out.reachable = pv.reachable; out.unreachable = pv.entered - pv.reachable;
      // people who triggered in the window and were already enrolled before it (blocked or allowed back by the re-entry policy)
      var ai = (world.campaigns.all || world.campaigns.order).indexOf(c.id), lg = world.ledger, p = PR.norm(c.program), t0 = world.meta.tick - days * 24;
      if (lg && ai >= 0 && p.reentry.mode !== 'always') {
        var prior = {}, k;
        for (k = 0; k < lg.k.length; k++) if (lg.k[k] === 2 && lg.c[k] === ai && lg.t[k] < t0) prior[Math.floor(k / lg.S)] = 1;
        var def = PR.TRIGGERS[p.trigger.type], seen = {};
        if (def.ev) PR.scan(world, def.ev, t0 - PR.delayH(p.trigger), world.meta.tick - PR.delayH(p.trigger), function (te, i) { if (prior[i] && !seen[i]) { seen[i] = 1; out.returning++; } });
      }
    } else { out.entered = pr.treated; out.reachable = pr.treated; }
    var adj = pr.program && out.entered > 0 && PR.norm(c.program).reentry.mode === 'never' ? Math.max(0, out.entered - out.returning) / out.entered : 1;
    var total = {};
    steps.forEach(function (s) {
      var r = pr.rows[s.id];
      if (!r) return;
      var row = { id: s.id, title: J.title(s), type: s.type, unknown: !!r.unknown, enter: r.enter ? { lo: Math.round(r.enter.lo * scale * adj), mid: Math.round(r.enter.mid * scale * adj), hi: Math.round(r.enter.hi * scale * adj) } : null, sends: null };
      if (s.type === 'send' && r.sends) { row.sends = { lo: Math.round(r.sends.lo * scale * adj), mid: Math.round(r.sends.mid * scale * adj), hi: Math.round(r.sends.hi * scale * adj) }; total[s.channel] = (total[s.channel] || 0) + row.sends.mid; }
      if (s.type === 'exit' && row.enter) out.exits += row.enter.mid;
      out.rows.push(row);
    });
    out.sends = total; out.ok = true; out.notes = pr.notes || [];
    var rate = null;
    try { var st = PR.stats(world, c); rate = st.rate; } catch (e) { rate = null; }
    out.orders = rate !== null && rate > 0 ? Math.round(out.entered * adj * rate) : null;
    return out;
  };
  PR.simulateSentence = function (sim) {
    if (!sim || !sim.ok) return (sim && sim.reason) || 'Not enough data yet.';
    var sends = Object.keys(sim.sends).sort().map(function (k) { return num(sim.sends[k]) + ' ' + ({ email: 'emails', sms: 'texts', push: 'push messages' }[k] || k); });
    return 'Over the last ' + sim.days + ' days about ' + num(sim.entered) + ' people would have entered' + (sim.returning ? ' (' + num(sim.returning) + ' were already in and the re-entry rule would have kept them out)' : '') + ', ' + num(sim.reachable) + ' of them reachable. They would have received ' + (sends.length ? sends.join(', ') : 'no messages') + (sim.orders !== null ? ', and about ' + num(sim.orders) + ' would have ordered at the program’s usual rate' : '') + '. This is an estimate from past activity, not a promise.';
  };
})();
