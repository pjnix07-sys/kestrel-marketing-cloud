/* Marketing Cloud - Customer view (#audiences/profile/<idx>): MC.profile (pure data model, loads in Node) and MC.views.profile
   (the page). One person on one page: who they are (masked contact, region, consent per channel), what they are worth, what the
   models predict they respond to, and a timeline of everything that touched them: messages (with a small device preview of the
   message as it reads today), site events, orders, rests and releases, program and journey steps, and agent actions.
   "Next 14 days" and "Why didn't they get this?" come from MC.eligibility (lane E) and are shown only when it is present.
   Everything is read from the world (sample or a real workspace's snapshot plus ingested outcomes); nothing is invented, and no
   raw email or phone is ever shown: contact lines are masked here too. Read-only except the one logged action it offers
   (profiles/release). Reached by MC.nav.go('audiences', { profileIdx }) which sets the hash #audiences/profile/<idx>. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var PF = MC.profile = MC.profile || {};

  var EMPTY = [], DOT = '·', DASH = '–', ELL = '…';
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function has(o, n) { return !!o && typeof o[n] === 'function'; }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function plural(n, a, b) { return (MC.fmt && MC.fmt.num ? MC.fmt.num(n) : String(n)) + ' ' + (n === 1 ? a : (b || a + 's')); }
  function NEVER() { return (MC.data && typeof MC.data.NEVER === 'number') ? MC.data.NEVER : -9999; }
  function chLabel(ch) { return (MC.CH && MC.CH.LABEL && MC.CH.LABEL[ch]) || ch; }
  function stamp(t) { return fin(t) ? (MC.time && MC.time.stampLabel ? MC.time.stampLabel(t) : String(t)) : DASH; }
  function dayLabel(d) { return fin(d) ? (MC.time && MC.time.dayLabel ? MC.time.dayLabel(d, { style: 'short' }) : String(d)) : DASH; }

  /* ---------------- masking: never show an address or number ---------------- */
  // A display value is masked when it looks like an address or phone number; otherwise it is a name and stays as is.
  PF.mask = function (s) {
    s = String(s === undefined || s === null ? '' : s);
    if (/@/.test(s)) {
      var at = s.indexOf('@'), local = s.slice(0, at), dom = s.slice(at + 1), dot = dom.lastIndexOf('.');
      if (/[*•]/.test(local)) return s;   // already masked upstream
      return (local.charAt(0) || '') + '•••@' + (dom.charAt(0) || '') + '•••' + (dot > 0 ? dom.slice(dot) : '');
    }
    var digits = s.replace(/\D/g, '');
    if (digits.length >= 7 && !/[a-z]/i.test(s.replace(/[\s()+\-.]/g, ''))) return '•••• ' + digits.slice(-2);
    return s;
  };
  PF.looksLikeContact = function (s) { s = String(s || ''); return /@/.test(s) || (s.replace(/\D/g, '').length >= 7 && !/[a-z]/i.test(s.replace(/[\s()+\-.]/g, ''))); };
  // The contact line: the workspace's masked address when the display name is one; otherwise a generic masked form that
  // reveals nothing (we do not hold or show an address for sample customers).
  PF.contactLine = function (world, i) {
    var P = world && world.profiles, nm = P ? String(P.name[i] || '') : '';
    if (PF.looksLikeContact(nm)) return PF.mask(nm);
    return 'Contact on file, masked';
  };
  PF.displayName = function (world, i) {
    var P = world && world.profiles, nm = P ? String(P.name[i] || '') : '';
    return PF.looksLikeContact(nm) ? PF.mask(nm) : (nm || (P && P.id[i]) || 'Customer');
  };

  /* ---------------- sources ---------------- */
  var LIFE = { signup: 'Signed up', checkout: 'Started checkout and left', browse: 'Browsed products', birthday: 'Birthday', vip: 'Reached the top tier' };
  function catLabel(code) {
    var D = MC.data || {}, c = D.CATEGORIES && D.CATEGORIES[code];
    return c ? (c.label || c.name || c.id) : null;
  }
  function campaignName(w, cid) {
    var c = cid && w.campaigns && w.campaigns.byId ? w.campaigns.byId[cid] : null;
    return c ? c.name : null;
  }
  function agentLabel(id) {
    if (!id) return 'An agent';
    if (MC.ui && MC.ui.agentName) { try { return MC.ui.agentName(id); } catch (e) { /* fall through */ } }
    return id;
  }
  // The version of a campaign's message on a channel as it reads today (the most-used one).
  function variantFor(w, cid, ch) {
    var V = w.variants && w.variants.byId, c = w.campaigns && w.campaigns.byId && w.campaigns.byId[cid], best = null, bs = -1;
    if (!V || !c) return null;
    var keys = Object.keys(V);
    for (var k = 0; k < keys.length; k++) {
      var v = V[keys[k]];
      if (!v || v.campaignId !== cid || v.channel !== ch) continue;
      var sh = (c.alloc && c.alloc[ch] && c.alloc[ch][v.id]) || 0;
      if (sh > bs) { bs = sh; best = v; }
    }
    return best;
  }
  PF.variantFor = variantFor;

  function consentOf(w, i) {
    var P = w.profiles, tick = w.meta ? w.meta.tick : 0, BIT = MC.CH.BIT, out = [];
    [['email', 'Email'], ['sms', 'SMS'], ['push', 'Push'], ['social', 'Ads']].forEach(function (c) {
      var bit = BIT[c[0]], given = !!(P.consent[i] & bit), unsub = !!(P.unsub[i] & bit), ci = MC.CH.IDX[c[0]];
      var until = ci <= 2 && P.supUntil ? P.supUntil[i * 3 + ci] : 0, resting = fin(until) && until > tick;
      var state = !given ? 'none' : unsub ? 'unsubscribed' : resting ? 'resting' : 'yes';
      out.push({ channel: c[0], label: c[1], state: state, until: resting ? until : null,
        text: state === 'yes' ? 'Can be messaged' : state === 'resting' ? 'Resting until ' + stamp(until) : state === 'unsubscribed' ? 'Unsubscribed' : 'No consent' });
    });
    return out;
  }

  function touches(w, i) {
    var P = w.profiles, all = (w.campaigns && w.campaigns.all) || (w.campaigns && w.campaigns.order) || [], out = [];
    if (!P.touchC) return out;
    for (var s = 0; s < 8; s++) {
      var k = i * 8 + s, c = P.touchC[k];
      if (c < 0 || c >= all.length) continue;
      out.push({ cid: all[c], ch: MC.CH.ALL[P.touchCh[k]] || 'email', t: P.touchT[k], slot: s });
    }
    return out;
  }

  function lifecycle(w, i, tick) {
    var L = w.lifecycle, out = [];
    if (!L || !L.ev) return out;
    Object.keys(L.ev).forEach(function (type) {
      var lane = L.ev[type];
      if (!lane || !lane.i) return;
      for (var k = 0; k < lane.i.length; k++) {
        if (lane.i[k] !== i || lane.t[k] > tick) continue;
        out.push({ type: type, t: lane.t[k], x: lane.x[k] });
      }
    });
    return out;
  }

  function enrolments(w, i) {
    var C = w.campaigns, en = w.enroll || {}, out = [];
    if (!C || !C.order) return out;
    C.order.forEach(function (cid) {
      var E = en[cid], c = C.byId[cid];
      if (!E || !E.step || !c || i >= E.step.length) return;
      var st = E.step[i];
      if (st === -1 || st === undefined) return;
      var steps = (c.journey && c.journey.steps) || [], sp = st >= 0 ? steps[st] : null;
      out.push({ cid: cid, name: c.name, program: !!c.program, status: c.status, state: st >= 0 ? 'in' : 'out',
        step: sp ? (sp.label || sp.type) : null, due: st >= 0 && E.due && E.due[i] > 0 ? E.due[i] : null, held: !!(E.ctl && E.ctl[i]) });
    });
    return out;
  }

  function personAffected(a, i) { return !!(a && a.payload && Array.isArray(a.payload.idx) && a.payload.idx.indexOf(i) >= 0); }
  function whoOf(by) { return by ? String(by) : 'You'; }

  function consentEvents(w, i) {
    var out = [], log = w.log || EMPTY;
    for (var k = 0; k < log.length; k++) {
      var e = log[k];
      if (!e || (e.type !== 'profiles/suppress' && e.type !== 'profiles/release') || !personAffected(e, i)) continue;
      var p = e.payload, ch = chLabel(p.channel);
      out.push({ id: 'log' + e.seq, t: e.tick, kind: 'consent', channel: p.channel,
        title: e.type === 'profiles/suppress' ? 'Rested from ' + ch + (fin(p.untilTick) ? ' until ' + stamp(p.untilTick) : '') : 'Released back to ' + ch,
        detail: whoOf(e.by) + (e.note ? ': ' + e.note : '') });
    }
    return out;
  }

  function agentEvents(w, i, tch) {
    var out = [], PR = w.proposals && w.proposals.byId ? w.proposals.byId : {}, seen = {};
    Object.keys(PR).forEach(function (id) {
      var p = PR[id];
      if (!p || !p.actions) return;
      var direct = p.actions.some(function (a) { return personAffected(a, i); });
      var cid = p.target && (p.target.id || p.target.campaignId) || null;
      if (!cid) p.actions.forEach(function (a) { if (!cid && a.payload && (a.payload.campaignId || a.payload.id) && w.campaigns && w.campaigns.byId[a.payload.campaignId || a.payload.id]) cid = a.payload.campaignId || a.payload.id; });
      var done = p.status === 'applied' || p.status === 'approved' || p.status === 'auto';
      if (!done) { if (!direct) return; }
      var t = fin(p.decidedTick) ? p.decidedTick : p.tick;
      if (direct) {
        out.push({ id: 'ag' + id, t: t, kind: 'agent', title: p.title || 'An agent acted on them', detail: agentLabel(p.agentId) + (done ? '' : ' (suggested, ' + p.status + ')') });
        return;
      }
      // An applied change to a campaign they received, after they received it: the agents shaped what they saw.
      var last = -1;
      tch.forEach(function (x) { if (x.cid === cid && x.t > last) last = x.t; });
      if (cid && last >= 0 && t >= last && !seen[cid + p.kind]) {
        seen[cid + p.kind] = 1;
        out.push({ id: 'ag' + id, t: t, kind: 'agent', title: p.title || 'Changed a campaign', detail: agentLabel(p.agentId) + ' changed ' + (campaignName(w, cid) || 'a campaign') + ' after they received it' });
      }
    });
    return out.sort(function (a, b) { return b.t - a.t; }).slice(0, 8);
  }

  /* ---------------- the model: build(world, idx) ---------------- */
  PF.FILTERS = [['all', 'Everything'], ['message', 'Messages'], ['activity', 'Activity and orders'], ['consent', 'Consent'], ['agent', 'Agents']];

  PF.build = function (w, i) {   /* P7B-W6: one customer page folds in the records merged into it */
    var m = buildOne(w, i);
    var AD = MC.admin, P = w && w.profiles;
    if (!m.ok || !AD) return m;
    var id = P.id[i], links = AD.linkedTo(w, id);
    m.linked = [];
    links.forEach(function (l) {
      var mi = AD.indexOf(w, l.merged); if (mi < 0) return;
      var mm = buildOne(w, mi); if (!mm.ok) return;
      m.linked.push({ link: l.id, id: l.merged, idx: mi, name: mm.header.name, tick: l.tick });
      mm.timeline.forEach(function (x) { m.timeline.push(assign2({}, x, { id: 'm' + mi + '-' + x.id, via: mm.header.name })); });
    });
    if (m.linked.length) m.timeline.sort(function (a, b) { return (b.t - a.t) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
    m.mergedInto = AD.mergedInto(w, id); m.erased = !!AD.isErased(w, id); m.notes = AD.notes(w, id);
    if (m.erased) { m.timeline = []; m.empty = true; }
    return m;
  };
  function assign2(t) { for (var k = 1; k < arguments.length; k++) { var o = arguments[k]; for (var n in o) if (Object.prototype.hasOwnProperty.call(o, n)) t[n] = o[n]; } return t; }
  // The words a person actually received, as far as the history can prove: fields edited since they got the message are shown as they were.
  PF.received = function (w, variantId, t, version) {
    var H = MC.history, v = w.variants && w.variants.byId && w.variants.byId[variantId];
    if (!H || !H.timeline || !v) return { known: false, text: 'The message has since been removed, so its wording can’t be shown.', changed: [] };
    var seen = {}, changed = [];
    H.timeline(w, 'variant', variantId).slice().reverse().forEach(function (e) {   // oldest first
      if (e.created || !(e.tick > t) || !e.changes) return;
      e.changes.forEach(function (c) { if (!seen[c.key]) { seen[c.key] = 1; changed.push({ label: c.label, received: c.a, now: c.b }); } });
    });
    return { known: true, version: version, text: changed.length ? 'Edited since they got it. These parts read differently then:' : 'It reads the same today as when they got it.', changed: changed };
  };
  // Customers whose name contains the text, for picking a record to merge in (never offers the one being kept or an erased or merged one).
  PF.find = function (w, q, exceptId) {
    var P = w && w.profiles, AD = MC.admin, out = [], t = String(q || '').trim().toLowerCase();
    if (!P || t.length < 2) return out;
    for (var k = 0; k < P.n && out.length < 8; k++) {
      var id = P.id[k]; if (id === exceptId || (AD && (AD.mergedInto(w, id) || AD.isErased(w, id)))) continue;
      var nm = PF.displayName(w, k); if (nm.toLowerCase().indexOf(t) >= 0 || String(id).toLowerCase() === t) out.push({ id: id, idx: k, name: nm });
    }
    return out;
  };

  function buildOne(w, i) {
    var P = w && w.profiles;
    if (!P || !(i >= 0 && i < P.n) || Math.floor(i) !== i) return { ok: false, error: 'This customer isn’t available.' };
    var tick = w.meta ? w.meta.tick : 0, row = null;
    try { row = MC.select && MC.select.profileRow ? MC.select.profileRow(w, i) : null; } catch (e) { row = null; }
    if (!row) return { ok: false, error: 'This customer isn’t available.' };
    var aff = null;
    try { aff = MC.affinity && MC.affinity.forProfile ? MC.affinity.forProfile(w, i) : null; } catch (e2) { aff = null; }
    var bestAngle = aff && aff.bestAngle ? aff.angles.filter(function (a) { return a.angle === aff.bestAngle; })[0] : null;
    var cons = consentOf(w, i);
    var header = {
      idx: i, id: P.id[i], name: PF.displayName(w, i), contact: PF.contactLine(w, i),
      where: [row.stateLabel || row.state, row.regionLabel].filter(Boolean).filter(function (x, k, a) { return a.indexOf(x) === k; }).join(', '),
      tier: row.tierLabel || null, tenureDays: row.tenureDays,
      consent: cons,
      value: { orders: row.orders, spend: row.spend, aov: row.aov, lastOrderDays: row.lastOrderDays, ltv: row.ltv, topCategory: row.topCategoryLabel || row.topCategory || null },
      predicted: { angle: bestAngle ? bestAngle.label : null, angleBasis: aff ? aff.basis : null, channel: row.bestCh, hour: row.bestHr, buy: row.prop, churn: row.churn },
      fatigue: { score: row.fatigue, sent7: row.sent7 }
    };
    var items = [], tch = touches(w, i), led = MC.ledger && MC.ledger.person ? MC.ledger.person(w, i) : null;
    // Phase 6 M1: the per-person ledger knows what happened to each message (opened, clicked, ordered) and which version they got.
    if (led && led.ok && led.messages.length) {
      tch = led.messages.map(function (m) { return { cid: m.campaignId, ch: m.channel, t: m.t, slot: 'L' + m.recordId, m: m }; });
    }
    tch.forEach(function (x) {
      if (x.m) {
        var m = x.m, did = [m.opened && 'opened', m.clicked && 'clicked', m.ordered && 'ordered' + (m.revenue > 0 ? ' (' + (MC.fmt && MC.fmt.money ? MC.fmt.money(m.revenue) : Math.round(m.revenue)) + ')' : '')].filter(Boolean);
        var v0 = variantFor(w, x.cid, x.ch);
        items.push({ id: 'tc' + x.slot, t: x.t, kind: 'message', channel: x.ch, campaignId: x.cid,
          title: chLabel(x.ch) + (MC.CH.PAID.indexOf(x.ch) >= 0 ? ' ad' : ' message') + (did.length ? ', ' + did.join(', ') : ', not opened'), detail: m.campaignName || 'A past campaign',
          variant: v0, version: m.variant ? m.variant.version : null, versionNote: m.current ? m.current.text : null,
          received: m.variant && m.variant.id ? PF.received(w, m.variant.id, x.t, m.variant.version) : null /* P7B-W6 */ });
        return;
      }
      var nm = campaignName(w, x.cid), v = variantFor(w, x.cid, x.ch);
      items.push({ id: 'tc' + x.slot, t: x.t, kind: 'message', channel: x.ch, campaignId: x.cid,
        title: chLabel(x.ch) + (MC.CH.PAID.indexOf(x.ch) >= 0 ? ' ad' : ' message'), detail: nm || 'A past campaign', variant: v });
    });
    if (led && led.ok) led.events.forEach(function (e) {   // joined and left programs and journeys, with their ticks
      // Phase 7 N5: a message a cap held back is a visible event, so "why didn't they get it" has an answer on the timeline
      if (e.type === 'skipped') items.push({ id: 'lg' + e.id, t: e.t, kind: 'message', sub: 'skipped', title: 'Skipped (cap)' + (e.campaignName ? ': ' + e.campaignName : ''), detail: 'A message was not sent because they had reached a cap. They carried on to the next step.', skipped: true });
      if (e.type === 'enrolled' || e.type === 'exited') items.push({ id: 'lg' + e.id, t: e.t, kind: 'activity', sub: 'program', title: e.type === 'enrolled' ? 'Joined ' + (e.campaignName || 'a journey') : (e.text + (e.campaignName ? ': ' + e.campaignName : '')), detail: '' });
    });
    var orderDays = {};
    lifecycle(w, i, tick).forEach(function (e, k) {
      if (e.type === 'order') {
        var cat = catLabel(e.x >> 1);
        orderDays[Math.floor(e.t / 24)] = 1;
        items.push({ id: 'ev' + k, t: e.t, kind: 'activity', sub: 'order', title: (e.x & 1) ? 'Placed their first order' : 'Placed an order', detail: cat ? cat : '' });
      } else if (LIFE[e.type]) {
        items.push({ id: 'ev' + k, t: e.t, kind: 'activity', sub: e.type, title: LIFE[e.type], detail: '' });
      }
    });
    if (row.lastOrderDay !== null && fin(row.lastOrderDay) && !orderDays[row.lastOrderDay]) {
      items.push({ id: 'lo', t: row.lastOrderDay * 24 + 12, kind: 'activity', sub: 'order', title: 'Placed an order', detail: 'Most recent on record (' + dayLabel(row.lastOrderDay) + ')' });
    }
    consentEvents(w, i).forEach(function (e) { items.push(e); });
    agentEvents(w, i, tch).forEach(function (e) { items.push(e); });
    items.sort(function (a, b) { return (b.t - a.t) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
    // Lifetime engagement by owned channel (counts only: the world keeps no per-message open or click time).
    var eng = [];
    MC.CH.OWNED.forEach(function (ch, c) {
      var s = P.eng[i * 9 + c * 3], o = P.eng[i * 9 + c * 3 + 1], k2 = P.eng[i * 9 + c * 3 + 2];
      if (s > 0) eng.push({ channel: ch, label: chLabel(ch), sent: s, opened: o, clicked: k2 });
    });
    var segs = [];
    try {
      var S = MC.segments, W = w;
      if (S && w.segments && has(S, 'members')) w.segments.order.forEach(function (id) { var b = S.members(W, id); if (b && b[i]) segs.push({ id: id, name: w.segments.byId[id].name }); });
    } catch (e3) { /* memberships are a convenience */ }
    return { ok: true, header: header, timeline: items, programs: enrolments(w, i), engagement: eng, segments: segs, tick: tick,
      empty: !items.length };
  };

  PF.filter = function (items, kind) {
    return kind && kind !== 'all' ? items.filter(function (x) { return x.kind === kind; }) : items;
  };
  PF.href = function (idx) { return '#audiences/profile/' + idx; };


  /* ---------------- P8-G: the profile restructure (CUST-1 to CUST-6). Pure reads of the built model. ---------------- */
  // The UI's four chips; PF.FILTERS stays the data-level kinds.
  PF.VIEWS = [['all', 'Everything'], ['message', 'Messages'], ['order', 'Orders'], ['agent', 'Agents']];
  PF.filterView = function (items, id) {
    if (id === 'order') return items.filter(function (x) { return x.kind === 'activity' && x.sub === 'order'; });
    return PF.filter(items, id);
  };
  // Status chip with its reason, from facts on the page.
  PF.status = function (m) {
    var H = m.header, v = H.value;
    if (!v.orders) return { word: 'No orders yet', reason: 'has not bought', tone: 'new' };
    if (fin(v.lastOrderDays) && v.lastOrderDays >= 120) return { word: 'Lapsed', reason: 'last order ' + plural(Math.round(v.lastOrderDays), 'day') + ' ago', tone: 'lapsed' };
    if (fin(v.lastOrderDays) && v.lastOrderDays > 45) return { word: 'Cooling', reason: 'last order ' + plural(Math.round(v.lastOrderDays), 'day') + ' ago', tone: 'cooling' };
    return { word: 'Active', reason: fin(v.lastOrderDays) ? 'ordered ' + plural(Math.round(v.lastOrderDays), 'day') + ' ago' : 'has ordered', tone: 'active' };
  };
  PF.reachable = function (m) {
    var ok = m.header.consent.filter(function (c) { return c.state === 'yes' && c.channel !== 'social'; }).map(function (c) { return c.label; });
    return ok.length ? ok.join(' and ') + (ok.length === 1 ? ' only' : '') : 'No channel they can be messaged on right now';
  };
  // Predictions only when the history supports them (two orders or more); otherwise "not enough history". Words, never an uncalibrated percentage.
  PF.predictions = function (m) {
    var H = m.header, enough = H.value.orders >= 2;
    function band(x, lo, hi) { return !fin(x) ? null : (x >= hi ? 'High' : (x >= lo ? 'Medium' : 'Low')); }
    var out = [
      { id: 'churn', label: 'Chance they stop buying', value: enough ? band(H.predicted.churn, 0.3, 0.6) : null },
      { id: 'buy', label: 'Likely to buy soon', value: enough ? band(H.predicted.buy, 0.15, 0.4) : null },
      { id: 'ltv', label: 'Predicted lifetime value', value: enough && fin(H.value.ltv) ? '$' + Math.round(H.value.ltv) : null }
    ];
    return { enough: enough, rows: out, basis: enough ? 'Estimates from their orders and how people like them behaved. Bands, not exact chances.' : 'Not enough history: they have ' + plural(H.value.orders, 'order') + ' and the models need at least 2.' };
  };
  // First seen, last seen and count per kind of thing that happened (counts equal rows in the timeline).
  PF.rollup = function (m) {
    var by = {}, order = [];
    m.timeline.forEach(function (x) {
      var k = x.kind === 'message' ? 'Messages' : x.kind === 'agent' ? 'Agent actions' : x.kind === 'consent' ? 'Consent changes' : (x.sub === 'order' ? 'Orders' : (x.sub === 'browse' ? 'Browses' : (x.sub === 'checkout' ? 'Checkouts left' : 'Other activity')));
      if (!by[k]) { by[k] = { label: k, n: 0, first: x.t, last: x.t }; order.push(k); }
      var r = by[k]; r.n++; if (x.t < r.first) r.first = x.t; if (x.t > r.last) r.last = x.t;
    });
    return order.map(function (k) { return by[k]; });
  };
  // Runs of low-signal events (browses, left checkouts) collapse into one row with a count.
  PF.group = function (items) {
    var out = [], i = 0;
    function low(x) { return x.kind === 'activity' && (x.sub === 'browse' || x.sub === 'checkout'); }
    while (i < items.length) {
      var x = items[i];
      if (!low(x)) { out.push({ item: x }); i++; continue; }
      var j = i; while (j < items.length && low(items[j]) && items[j].sub === x.sub) j++;
      if (j - i >= 2) out.push({ group: items.slice(i, j), key: 'g' + x.id }); else out.push({ item: x });
      i = j;
    }
    return out;
  };
  // Audiences the person is in, each with the rule that put them there; and the next scheduled message or why there is none.
  PF.audiences = function (w, m) {
    var S = MC.segments;
    return (m.segments || []).map(function (sg) {
      var seg = w.segments.byId[sg.id], rule = '';
      try { rule = S && S.describe && seg && seg.rule ? S.describe(seg.rule, w) : ''; } catch (e) { rule = ''; }
      return { id: sg.id, name: sg.name, rule: rule || (seg && seg.static ? 'A fixed list of people' : '') };
    });
  };

  /* ---------------- Next 14 days and "why didn't they get": adapters over MC.eligibility (lane E) ---------------- */
  // MC.eligibility.schedule(world, {personIdx}, 14) -> { ok, days:[{day, level, messages:[{tick, hour, channel, campaignId, name, maybe, shifted}]}], sentence, fixes }
  PF.nextDays = function (w, i, days) {
    var E = MC.eligibility;
    if (!E || !has(E, 'schedule')) return null;
    var res = null;
    try { res = E.schedule(w, { personIdx: i }, days || 14); } catch (e) { return null; }
    if (!res || res.ok === false) return null;
    var list = Array.isArray(res) ? res : (res.days || []), out = [];
    list.forEach(function (d) {
      (d.messages || EMPTY).forEach(function (m) {
        out.push({ day: fin(m.day) ? m.day : d.day, tick: m.tick, hour: m.hour, channel: m.channel, name: m.name || campaignName(w, m.campaignId) || 'A message', campaignId: m.campaignId || null,
          maybe: !!m.maybe, shifted: m.shifted === 'plan' ? 'Moved because of a hold or blackout in the plan.' : (m.shifted || null), crowded: d.level === 'over' });
      });
    });
    return { items: out, sentence: Array.isArray(res) ? null : (res.sentence || null), fixes: res.fixes || EMPTY, over: Array.isArray(res) ? 0 : (res.collisions || EMPTY).length };
  };
  // MC.eligibility.explain(world, idx, campaignId) -> { ok, verdict: yes|later|no, headline, reasons:[{id,label,pass,text,checked}] }
  PF.whyNot = function (w, i, cid) {
    var E = MC.eligibility;
    if (!E || !has(E, 'explain') || !cid) return null;
    var r = null;
    try { r = E.explain(w, i, cid); } catch (e) { return { ok: false, text: 'This can\u2019t be worked out right now.', reasons: [] }; }
    if (!r) return null;
    if (r.ok === false) return { ok: false, text: r.error || 'This can\u2019t be worked out right now.', reasons: [] };
    var reasons = (r.reasons || EMPTY).filter(function (x) { return x && x.text && x.checked !== false; }).map(function (x) { return { text: x.text, label: x.label || null, pass: x.pass }; });
    var verdict = r.verdict || (reasons.some(function (x) { return x.pass === false; }) ? 'no' : 'yes');
    return { ok: true, verdict: verdict, will: verdict !== 'no', text: r.headline || (verdict === 'no' ? 'They won\u2019t get this.' : 'They will get this.'), reasons: reasons };
  };

  /* ---------------- the page ---------------- */
  function R() { return window.React; }
  function h() { return MC.html.apply(null, arguments); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function world() { return MC.store && has(MC.store, 'getState') ? MC.store.getState() : null; }
  function cx() { var o = []; for (var k = 0; k < arguments.length; k++) if (arguments[k]) o.push(arguments[k]); return o.join(' '); }
  function money(n) { return fin(n) ? (MC.fmt && MC.fmt.money ? MC.fmt.money(n) : '$' + Math.round(n)) : DASH; }
  function pct(n) { return fin(n) ? (MC.fmt && MC.fmt.pct ? MC.fmt.pct(n, 0) : Math.round(n * 100) + '%') : DASH; }
  function hour(n) { return fin(n) ? (MC.fmt && MC.fmt.hour ? MC.fmt.hour(n) : n + ':00') : DASH; }
  function goPage(route, focus) { try { MC.nav.go(route, focus); } catch (e) { /* no nav */ } }
  var BESTCH = { email: 'Email', sms: 'SMS', push: 'Push', none: 'No clear favourite' };

  var memo = { filter: 'all' };

  function MessageRow(p) {
    var React = R(), st = React.useState(false), open = st[0], setOpen = st[1], x = p.item, PP = ui('PhonePreview');
    var pid = 'pf-prev-' + x.id;
    return h`<li className=${cx('pf-item', 'is-' + x.kind)} key=${x.id}>
      <span className="pf-when num">${stamp(x.t)}</span>
      <div className="pf-what">
        <p className="pf-title">${x.title}${x.campaignId ? h`: <button type="button" className="pf-link" onClick=${function () { goPage('campaigns', { mode: 'detail', id: x.campaignId, tab: 'overview' }); }}>${x.detail}</button>` : null}</p>
        ${x.version ? h`<p className="pf-muted">Version ${x.version} of this message${x.versionNote && !(x.received && x.received.known) ? '. ' + x.versionNote : ''}</p>` : null}
        ${x.received && x.received.known && x.received.changed.length ? h`<div className="pf-recv" id=${'pf-recv-' + x.id}><p className="pf-muted">${x.received.text}</p>
          <ul className="pf-list">${x.received.changed.map(function (c, k) { return h`<li key=${k} className="pf-recv-row"><span className="pf-recv-l">${c.label}</span><span className="pf-recv-then">They got: ${c.received}</span><span className="pf-recv-now">Now: ${c.now}</span></li>`; })}</ul></div>` : null}
        ${x.received && x.received.known && !x.received.changed.length && x.version ? h`<p className="pf-muted">${x.received.text}</p>` : null}
        ${x.received && !x.received.known ? h`<p className="pf-muted">${x.received.text}</p>` : null}
        ${x.via ? h`<p className="pf-muted">From a merged record: ${x.via}</p>` : null}
        ${x.variant && PP ? h`<button type="button" className="pf-link" aria-expanded=${open ? 'true' : 'false'} aria-controls=${pid} onClick=${function () { setOpen(!open); }}>${open ? 'Hide message' : 'Show the message'}</button>` : null}
        ${open && x.variant && PP ? h`<div id=${pid} className="pf-prev"><p className="pf-muted">The message as it reads today, with their first name filled in.</p>
          <${PP} variant=${x.variant} person=${p.person} /></div>` : null}
      </div>
    </li>`;
  }

  function Timeline(p) {
    var React = R(), st = React.useState(memo.filter), f = st[0], setF = st[1], ms = React.useState(12), more = ms[0], setMore = ms[1];
    var qs = React.useState(''), q = qs[0], setQ = qs[1];   /* P7B-W6: search the whole stream */
    var Seg = ui('Segmented'), all = p.items, shown = PF.filterView(all, f), list, ex = React.useState({}), opened = ex[0], setOpened = ex[1];
    var term = q.trim().toLowerCase();
    if (term) shown = shown.filter(function (x) { return (String(x.title) + ' ' + String(x.detail || '') + ' ' + stamp(x.t) + ' ' + (x.via || '')).toLowerCase().indexOf(term) >= 0; });
    list = shown.slice(0, more);
    var counts = {};
    PF.VIEWS.forEach(function (x) { counts[x[0]] = PF.filterView(all, x[0]).length; });
    function pick(v) { memo.filter = v; setF(v); setMore(12); }
    return h`<section className="pf-card" aria-labelledby="pf-tl-h">
      <div className="pf-card-head"><h2 className="pf-h2" id="pf-tl-h">Timeline</h2>
        ${Seg ? h`<${Seg} id="pf-filter" label="Show" size="sm" value=${f} onChange=${pick}
          options=${PF.VIEWS.filter(function (x) { return x[0] === 'all' || counts[x[0]]; }).map(function (x) { return { value: x[0], label: x[1] }; })} />` : null}</div>
      ${all.length > 3 ? h`<div className="pf-search"><label className="pf-label" htmlFor="pf-tl-q">Search this customer’s history</label>
        <input id="pf-tl-q" type="search" className="pf-input" placeholder="A campaign, an order, a word" value=${q} onChange=${function (e) { setQ(e.target.value); setMore(12); }} />
        ${term ? h`<p className="pf-muted" id="pf-tl-count" role="status">${plural(shown.length, 'match', 'matches')}</p>` : null}</div>` : null}
      ${!list.length ? h`<p className="pf-muted" id="pf-tl-empty">${term ? 'Nothing matches that.' : all.length ? 'Nothing of that kind yet.' : 'Nothing on record yet. When they get a message, order or browse, it shows up here.'}</p>`
        : h`<ol className="pf-list" id="pf-timeline">${(term ? list.map(function (x) { return { item: x }; }) : PF.group(list)).map(function (g) {
          if (g.group) {
            var first = g.group[0], last = g.group[g.group.length - 1], isOpen = !!opened[g.key];
            return h`<li className="pf-item is-activity pf-group" key=${g.key} data-count=${g.group.length}><span className="pf-when num">${stamp(last.t)}</span>
              <div className="pf-what"><p className="pf-title">${first.title} ${g.group.length} times<span className="pf-muted"> (${dayLabel(Math.floor(last.t / 24))}${Math.floor(last.t / 24) !== Math.floor(first.t / 24) ? ' to ' + dayLabel(Math.floor(first.t / 24)) : ''})</span></p>
                <button type="button" className="pf-link" aria-expanded=${isOpen ? 'true' : 'false'} onClick=${function () { var o = Object.assign({}, opened); o[g.key] = !isOpen; setOpened(o); }}>${isOpen ? 'Hide each one' : 'Show each one'}</button>
                ${isOpen ? h`<ul className="pf-list">${g.group.map(function (y) { return h`<li key=${y.id} className="pf-muted">${stamp(y.t)}</li>`; })}</ul>` : null}</div></li>`;
          }
          var x = g.item;
          if (x.kind === 'message' && !x.skipped) return h`<${MessageRow} key=${x.id} item=${x} person=${p.person} />`;
          return h`<li className=${cx('pf-item', 'is-' + x.kind, x.kind === 'agent' && 'is-quiet')} key=${x.id}><span className="pf-when num">${stamp(x.t)}</span>
            <div className="pf-what"><p className="pf-title">${x.title}</p>${x.detail ? h`<p className="pf-muted">${x.detail}</p>` : null}</div></li>`;
        })}</ol>`}
      ${shown.length > list.length ? h`<button type="button" className="pf-link" id="pf-more" onClick=${function () { setMore(more + 12); }}>Show ${Math.min(12, shown.length - list.length)} more</button>` : null}
    </section>`;
  }

  function NextDays(p) {
    var nd = PF.nextDays(p.world, p.idx, 14);
    if (!nd) return null;
    var byDay = {}, days = [];
    nd.items.forEach(function (m) { var d = fin(m.day) ? m.day : (fin(m.tick) ? Math.floor(m.tick / 24) : 0); if (!byDay[d]) { byDay[d] = []; days.push(d); } byDay[d].push(m); });
    days.sort(function (a, b) { return a - b; });
    var over = nd.over;
    return h`<section className="pf-card" aria-labelledby="pf-nx-h" id="pf-next">
      <h2 className="pf-h2" id="pf-nx-h">Next 14 days</h2>
      ${!nd.items.length ? h`<p className="pf-muted">Nothing is planned for them in the next 14 days.</p>`
        : h`<p className="pf-sentence">${nd.sentence || plural(nd.items.length, 'message') + ' planned.'}</p>
          <ul className="pf-list">${days.map(function (d) {
            return byDay[d].map(function (m, k) {
              return h`<li key=${d + '-' + k} className=${cx('pf-item', m.crowded && 'is-crowded')}><span className="pf-when num">${dayLabel(d)}${fin(m.hour) ? ', ' + hour(m.hour) : ''}</span>
                <div className="pf-what"><p className="pf-title">${m.channel ? chLabel(m.channel) + ': ' : ''}${m.name}${m.maybe ? ' (if they qualify by then)' : ''}</p>${m.shifted ? h`<p className="pf-muted">${String(m.shifted)}</p>` : null}</div></li>`;
            });
          })}</ul>`}
    </section>`;
  }

  function WhyNot(p) {
    var React = R(), E = MC.eligibility;
    var st = React.useState(''), cid = st[0], setCid = st[1];
    var camps = React.useMemo(function () {
      var C = p.world.campaigns, out = [];
      (C.order || []).forEach(function (id) { var c = C.byId[id]; if (c && c.status !== 'draft') out.push({ id: id, name: c.name, status: c.status }); });
      return out;
    }, [p.world.campaigns]);
    if (!E || !has(E, 'explain') || !camps.length) return null;
    var res = cid ? PF.whyNot(p.world, p.idx, cid) : null;
    return h`<section className="pf-card" aria-labelledby="pf-why-h" id="pf-why">
      <h2 className="pf-h2" id="pf-why-h">Why didn’t they get…</h2>
      <label className="pf-label" htmlFor="pf-why-pick">Pick a campaign</label>
      <select id="pf-why-pick" className="pf-select" value=${cid} onChange=${function (e) { setCid(e.target.value); }}>
        <option value="">Choose a campaign${ELL}</option>
        ${camps.map(function (c) { return h`<option key=${c.id} value=${c.id}>${c.name} (${c.status})</option>`; })}
      </select>
      ${res ? h`<div className="pf-answer" role="status"><p className="pf-sentence"><strong>${res.text}</strong></p>
        ${res.reasons.length ? h`<ul className="pf-list" id="pf-why-reasons">${res.reasons.map(function (r, k) { return h`<li key=${k} className=${cx('pf-reason', r.pass === false && 'is-stop', r.pass === 'shift' && 'is-shift')}>${r.text}</li>`; })}</ul>` : null}</div>` : null}
    </section>`;
  }

  function Programs(p) {
    if (!p.items.length) return null;
    return h`<section className="pf-card" aria-labelledby="pf-pg-h" id="pf-programs">
      <h2 className="pf-h2" id="pf-pg-h">Programs and journeys</h2>
      <ul className="pf-list">${p.items.map(function (x) {
        return h`<li key=${x.cid} className="pf-item"><span className="pf-when">${x.state === 'in' ? 'In now' : 'Left'}</span>
          <div className="pf-what"><p className="pf-title"><button type="button" className="pf-link" onClick=${function () { goPage('campaigns', { mode: 'detail', id: x.cid, tab: 'overview' }); }}>${x.name}</button></p>
            <p className="pf-muted">${x.held ? 'Held back as part of the comparison group, so they are not messaged. ' : ''}${x.state === 'in' ? (x.step ? 'At “' + x.step + '”' : 'In the journey') + (x.due ? ', next step ' + stamp(x.due) : '') : 'Finished or left (for example after ordering).'}${x.status !== 'live' ? ' Campaign is ' + x.status + '.' : ''}</p></div></li>`;
      })}</ul></section>`;
  }

  function Consent(p) {
    var React = R(), st = React.useState(null), msg = st[0], setMsg = st[1], Btn = ui('Button'), c = p.consent;
    function release(ch) {
      var res = MC.store.dispatch({ type: 'profiles/release', payload: { channel: ch, idx: [p.idx] } });
      setMsg(res && res.ok ? { ok: true, text: 'They can receive ' + chLabel(ch) + ' again.' } : { ok: false, text: (res && res.error) || 'Couldn’t release.' });
    }
    return h`<ul className="pf-consent" aria-label="Consent by channel">${c.map(function (x) {
      return h`<li key=${x.channel} className=${cx('pf-cons', 'is-' + x.state)}><span className="pf-cons-l">${x.label}</span><span className="pf-cons-t">${x.text}</span>
        ${x.state === 'resting' && Btn ? h`<${Btn} kind="ghost" size="sm" onClick=${function () { release(x.channel); }}>Release<//>` : null}</li>`;
    })}${msg ? h`<li className=${cx('pf-msg', msg.ok ? 'is-good' : 'is-crit')} role="status">${msg.text}</li>` : null}</ul>`;
  }


  /* ---------------- P7B-W6: identities, notes, privacy, and the server's full stream ---------------- */
  function real() { return !!(MC.api && MC.api.isReal && MC.api.isReal()); }
  function rest(method, path, body) {
    if (!real()) return Promise.resolve({ ok: true, data: null });
    return MC.api.request(method, path, body === undefined ? {} : { body: body });
  }
  function dl(name, text) {
    try { var b = new Blob([text], { type: 'application/json' }), u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 2000); } catch (e) { /* no download */ }
  }
  function Msg(p) { return p.msg ? h`<p className=${cx('pf-msg', p.msg.ok ? 'is-good' : 'is-crit')} role="status" id=${p.id}>${p.msg.text}</p>` : null; }

  function Identities(p) {
    var React = R(), AD = MC.admin, st = React.useState(''), q = st[0], setQ = st[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1], Btn = ui('Button');
    var w = p.world, id = p.id, hits = React.useMemo(function () { return q.trim().length >= 2 ? PF.find(w, q, id) : []; }, [q, id, w.profiles]);
    var cand = AD ? AD.candidates(w, 200) : { available: false, pairs: [] }, mine = cand.pairs.filter(function (x) { return x.keep === id || x.merge === id; });
    if (!AD) return null;
    function act(res, ok) { setMsg(res && res.ok ? { ok: true, text: ok } : { ok: false, text: (res && res.error) || 'That didn’t work.' }); }
    function merge(other) {
      rest('POST', '/api/profiles/' + id + '/merge', { mergeIds: [other] }).then(function (r) {
        if (!r.ok) { setMsg({ ok: false, text: r.error || 'The backend didn’t merge them.' }); return; }
        act(MC.store.dispatch({ type: 'admin/merge', payload: { keep: id, merge: [other] } }), 'Merged. Their history now shows on this page; messages go out once.'); setQ('');
      });
    }
    function split(l) {
      var s = AD.slice(w).links.byId[l.link];
      rest('POST', '/api/identity/' + l.link + '/split').then(function (r) {
        if (!r.ok && real()) { setMsg({ ok: false, text: r.error || 'The backend didn’t split them.' }); return; }
        act(MC.store.dispatch({ type: 'admin/split', payload: { link: l.link } }), 'Split. ' + l.name + ' is their own customer again.');
      });
    }
    return h`<section className="pf-card" aria-labelledby="pf-id-h" id="pf-identities">
      <h2 className="pf-h2" id="pf-id-h">Identities</h2>
      ${p.linked.length ? h`<ul className="pf-list" aria-label="Merged records">${p.linked.map(function (l) {
        return h`<li key=${l.link} className="pf-id-row"><span>${l.name}<span className="pf-muted"> merged ${stamp(l.tick)}</span></span>
          ${Btn ? h`<${Btn} kind="ghost" size="sm" id=${'pf-split-' + l.link} onClick=${function () { split(l); }}>Split apart<//>` : null}</li>`; })}</ul>`
        : h`<p className="pf-muted">One record. If this person is in the list twice, merge the other record in; you can split it apart again.</p>`}
      ${mine.length ? h`<div className="pf-suggest" id="pf-suggest"><p className="pf-sentence">${plural(mine.length, 'other record shares', 'other records share')} this address.</p>
        ${mine.map(function (x, k) { var other = x.keep === id ? x.merge : x.keep; return Btn ? h`<${Btn} key=${k} kind="secondary" size="sm" onClick=${function () { merge(other); }}>Merge it in<//>` : null; })}</div>` : null}
      <label className="pf-label" htmlFor="pf-id-q">Merge in another record</label>
      <input id="pf-id-q" type="search" className="pf-input" placeholder="Search by name" value=${q} onChange=${function (e) { setQ(e.target.value); }} />
      ${hits.length ? h`<ul className="pf-list" id="pf-id-hits">${hits.map(function (x) { return h`<li key=${x.id} className="pf-id-row"><span>${x.name}</span>
        ${Btn ? h`<${Btn} kind="secondary" size="sm" onClick=${function () { merge(x.id); }}>Merge into this customer<//>` : null}</li>`; })}</ul>` : (q.trim().length >= 2 ? h`<p className="pf-muted">No one by that name.</p>` : null)}
      <${Msg} msg=${msg} id="pf-id-msg" />
    </section>`;
  }

  function Notes(p) {
    var React = R(), AD = MC.admin, st = React.useState(''), t = st[0], setT = st[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1], Btn = ui('Button');
    if (!AD) return null;
    function add(e) {
      e.preventDefault();
      rest('POST', '/api/profiles/' + p.id + '/notes', { body: t }).then(function (r) {
        if (!r.ok) { setMsg({ ok: false, text: r.error || 'The note didn’t save.' }); return; }
        var res = MC.store.dispatch({ type: 'admin/note', payload: { profile: p.id, text: t } });
        if (res && res.ok) { setT(''); setMsg(null); } else setMsg({ ok: false, text: res && res.error });
      });
    }
    function del(n) { MC.store.dispatch({ type: 'admin/noteRemove', payload: { profile: p.id, id: n.id } }); }
    return h`<section className="pf-card" aria-labelledby="pf-nt-h" id="pf-notes">
      <h2 className="pf-h2" id="pf-nt-h">Notes</h2>
      ${p.notes.length ? h`<ul className="pf-list">${p.notes.map(function (n) {
        return h`<li key=${n.id} className="pf-note"><p className="pf-sentence">${n.text}</p><p className="pf-muted">${AD && MC.catalog.personaName ? MC.catalog.personaName(n.by) : n.by}, ${stamp(n.tick)}
          ${Btn ? h` <${Btn} kind="ghost" size="sm" onClick=${function () { del(n); }}>Remove<//>` : null}</p></li>`; })}</ul>` : h`<p className="pf-muted">No notes yet. Write down what the team should know, like “prefers a phone call”. Don’t put card numbers or health details here.</p>`}
      <form className="pf-form" onSubmit=${add}><label className="pf-label" htmlFor="pf-nt-t">Add a note</label>
        <textarea id="pf-nt-t" className="pf-input pf-ta" rows="2" maxLength="2000" value=${t} onChange=${function (e) { setT(e.target.value); }}></textarea>
        ${Btn ? h`<${Btn} kind="secondary" size="sm" type="submit" id="pf-nt-add" disabled=${!t.trim()}>Add note<//>` : null}</form>
      <${Msg} msg=${msg} id="pf-nt-msg" />
    </section>`;
  }

  // GDPR: export everything held about this person, or erase them. The erase is logged and final.
  function Privacy(p) {
    var React = R(), AD = MC.admin, ms = React.useState(null), msg = ms[0], setMsg = ms[1], cf = React.useState(false), confirm = cf[0], setConfirm = cf[1], Btn = ui('Button'), IC = ui('InlineConfirm');
    if (!AD) return null;
    function exp() {
      if (real()) {
        rest('POST', '/api/profiles/' + p.id + '/gdpr', { action: 'export' }).then(function (r) {
          if (!r.ok) { setMsg({ ok: false, text: r.error || 'The export didn’t run.' }); return; }
          dl('customer-' + p.id + '.json', JSON.stringify(r.data, null, 2)); setMsg({ ok: true, text: 'Downloaded everything held about them.' });
        });
        return;
      }
      var m = PF.build(p.world, p.idx);
      dl('customer-' + p.id + '.json', JSON.stringify({ note: 'Sample customer. Contact details are masked and no address is held.', id: p.id, name: m.header.name, contact: m.header.contact, consent: m.header.consent, value: m.header.value,
        timeline: m.timeline.map(function (x) { return { when: stamp(x.t), kind: x.kind, title: x.title, detail: x.detail || '' }; }), notes: AD.notes(p.world, p.id) }, null, 2));
      setMsg({ ok: true, text: 'Downloaded everything held about them.' });
    }
    function erase() {
      rest('POST', '/api/profiles/' + p.id + '/gdpr', { action: 'erase' }).then(function (r) {
        if (!r.ok) { setMsg({ ok: false, text: r.error || 'The erase didn’t run.' }); return; }
        var res = MC.store.dispatch({ type: 'admin/erase', payload: { profile: p.id, confirm: true } });
        setConfirm(false); setMsg(res && res.ok ? { ok: true, text: 'Erased. They won’t be messaged again.' } : { ok: false, text: res && res.error });
      });
    }
    return h`<section className="pf-card" aria-labelledby="pf-pv-h" id="pf-privacy">
      <h2 className="pf-h2" id="pf-pv-h">Privacy requests</h2>
      <p className="pf-muted">${real() ? 'Export and erase run on the server and are written to the audit log.' : 'In the sample these change the sample only.'}</p>
      <div className="pf-row">${Btn ? h`<${Btn} kind="secondary" size="sm" id="pf-gdpr-export" onClick=${exp}>Export their data<//>` : null}
        ${confirm && IC ? h`<${IC} id="pf-gdpr-confirm" tone="crit" message="Erase this customer and stop all messages to them? This can’t be undone." confirmLabel="Erase" onConfirm=${erase} onCancel=${function () { setConfirm(false); }} />`
          : (Btn ? h`<${Btn} kind="ghost" size="sm" id="pf-gdpr-erase" disabled=${p.erased} onClick=${function () { setConfirm(true); }}>Erase them<//>` : null)}</div>
      <${Msg} msg=${msg} id="pf-pv-msg" />
    </section>`;
  }

  // Real workspaces: the server holds the whole stream (events, orders, messages, consent). Search it and page back through it.
  function ServerStream(p) {
    var React = R(), st = React.useState({ items: [], next: null, loading: false, error: null, loaded: false }), s = st[0], setS = st[1];
    var qs = React.useState(''), q = qs[0], setQ = qs[1], ks = React.useState(''), kind = ks[0], setKind = ks[1];
    function load(before, replace) {
      setS(function (x) { return assign2({}, x, { loading: true, error: null }); });
      MC.api.request('GET', '/api/profiles/' + p.id + '/stream', { query: { q: q || undefined, kind: kind || undefined, before: before || undefined, limit: 50 } }).then(function (r) {
        if (!r.ok) { setS(function (x) { return assign2({}, x, { loading: false, error: r.error, loaded: true }); }); return; }
        setS(function (x) { return { items: replace ? r.data.items : x.items.concat(r.data.items), next: r.data.next_before, loading: false, error: null, loaded: true }; });
      });
    }
    React.useEffect(function () { load(null, true); }, [p.id, kind]);
    return h`<section className="pf-card" aria-labelledby="pf-sv-h" id="pf-stream">
      <h2 className="pf-h2" id="pf-sv-h">Everything on record</h2>
      <form className="pf-search" onSubmit=${function (e) { e.preventDefault(); load(null, true); }}>
        <label className="pf-label" htmlFor="pf-sv-q">Search</label><input id="pf-sv-q" type="search" className="pf-input" value=${q} onChange=${function (e) { setQ(e.target.value); }} />
        <label className="pf-label" htmlFor="pf-sv-k">Show</label>
        <select id="pf-sv-k" className="pf-select" value=${kind} onChange=${function (e) { setKind(e.target.value); }}><option value="">Everything</option><option value="event">Events</option><option value="order">Orders</option><option value="message">Messages</option><option value="consent">Consent</option></select>
      </form>
      ${s.error ? h`<p className="pf-msg is-crit" role="alert">${s.error}</p>` : null}
      ${s.loaded && !s.items.length && !s.error ? h`<p className="pf-muted">Nothing matches.</p>` : null}
      <ul className="pf-list">${s.items.map(function (x) { return h`<li key=${x.id} className=${cx('pf-item', 'is-' + x.kind)}><span className="pf-when num">${new Date(x.at).toLocaleString()}</span>
        <div className="pf-what"><p className="pf-title">${x.title}</p>${x.detail ? h`<p className="pf-muted">${x.detail}</p>` : null}
          ${x.received && (x.received.subject || x.received.excerpt) ? h`<p className="pf-muted">They received${x.received.subject ? ' “' + x.received.subject + '”' : ''}${x.received.excerpt ? ': ' + x.received.excerpt : ''}${x.received.bodyHash ? ' (version ' + x.received.bodyHash + ')' : ''}</p>` : null}</div></li>`; })}</ul>
      ${s.next ? h`<button type="button" className="pf-link" onClick=${function () { load(s.next, false); }}>Show older</button>` : null}
    </section>`;
  }


  /* P8-G: the person's actions, each with a preview and a statement of what undoes it */
  function Actions(p) {
    var React = R(), m = p.m, w = p.world, idx = p.idx, Btn = ui('Button'), TI = ui('TextInput');
    var os = React.useState(null), open = os[0], setOpen = os[1], ns = React.useState(''), name = ns[0], setName = ns[1], cs = React.useState('sms'), ch = cs[0], setCh = cs[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var P = w.profiles, id = P.id[idx], tick = w.meta.tick;
    function save() {
      var r = MC.store.dispatch({ type: 'segment/createStatic', payload: { name: name.trim() || (m.header.name + ' list'), source: 'csv', ids: [id] } });
      setMsg(r && r.ok ? { ok: true, text: 'Saved as a fixed audience of 1 person. Undo removes it.' } : { ok: false, text: (r && r.error) || 'That did not work.' }); if (r && r.ok) setOpen(null);
    }
    function rest() {
      var r = MC.store.dispatch({ type: 'profiles/suppress', payload: { channel: ch, idx: [idx], untilTick: tick + 24 * 30 } });
      setMsg(r && r.ok ? { ok: true, text: 'Rested from ' + chLabel(ch) + ' for 30 days. Release on this page puts them back.' } : { ok: false, text: (r && r.error) || 'That did not work.' }); if (r && r.ok) setOpen(null);
    }
    if (m.erased || m.mergedInto) return null;
    var chans = m.header.consent.filter(function (c) { return c.state === 'yes' && c.channel !== 'social'; });
    return h`<section className="pf-actions" id="pf-actions" aria-label="Actions for this customer">
      <div className="pf-row">
        ${Btn ? h`<${Btn} kind="secondary" size="sm" id="pf-act-aud" onClick=${function () { setOpen(open === 'aud' ? null : 'aud'); }}>Add to an audience<//>` : null}
        ${Btn ? h`<${Btn} kind="secondary" size="sm" id="pf-act-sup" disabled=${!chans.length} onClick=${function () { setOpen(open === 'sup' ? null : 'sup'); if (chans[0]) setCh(chans[0].channel); }}>Suppress a channel<//>` : null}
        ${Btn ? h`<${Btn} kind="secondary" size="sm" id="pf-act-jr" onClick=${function () { setOpen(open === 'jr' ? null : 'jr'); }}>Start a journey<//>` : null}
        ${Btn ? h`<${Btn} kind="ghost" size="sm" id="pf-act-priv" onClick=${function () { var el = document.getElementById('pf-privacy'); if (el) { el.scrollIntoView({ block: 'center' }); } }}>Export or erase<//>` : null}
      </div>
      ${open === 'aud' ? h`<div className="pf-pre" id="pf-pre-aud"><p className="pf-sentence">Saves this one customer as a new fixed audience. 1 person; nothing is sent. Undo removes the audience.</p>
        <label className="pf-label" htmlFor="pf-aud-name">Name</label>${TI ? h`<${TI} id="pf-aud-name" value=${name} placeholder=${m.header.name + ' list'} onChange=${setName} />` : null}
        ${Btn ? h`<${Btn} kind="primary" size="sm" id="pf-aud-save" onClick=${save}>Save audience<//>` : null}</div>` : null}
      ${open === 'sup' ? h`<div className="pf-pre" id="pf-pre-sup"><p className="pf-sentence">They stop getting messages on one channel for 30 days. Reversible: Release on this page brings them back at once.</p>
        <label className="pf-label" htmlFor="pf-sup-ch">Channel</label><select id="pf-sup-ch" className="pf-select" value=${ch} onChange=${function (e) { setCh(e.target.value); }}>${chans.map(function (c) { return h`<option key=${c.channel} value=${c.channel}>${c.label}</option>`; })}</select>
        ${Btn ? h`<${Btn} kind="primary" size="sm" id="pf-sup-go" onClick=${rest}>Rest them for 30 days<//>` : null}</div>` : null}
      ${open === 'jr' ? h`<div className="pf-pre" id="pf-pre-jr"><p className="pf-sentence">Journeys take people in by their entry rule, not one by one. To bring this customer into one, add them to an audience that the journey uses, or open the journey to see its entry rule.</p>
        ${Btn ? h`<${Btn} kind="secondary" size="sm" onClick=${function () { goPage('campaigns', { mode: 'list' }); }}>Open Campaigns<//>` : null}</div>` : null}
      <${Msg} msg=${msg} id="pf-act-msg" />
    </section>`;
  }

  function Rollup(p) {
    var rows = PF.rollup(p.m);
    if (!rows.length) return null;
    return h`<section className="pf-card" aria-labelledby="pf-ru-h" id="pf-rollup"><h2 className="pf-h2" id="pf-ru-h">What has happened</h2>
      <table className="pf-table"><caption className="pf-sr">First seen, last seen and count for each kind of event</caption><thead><tr><th scope="col">Kind</th><th scope="col" className="r">Count</th><th scope="col">First</th><th scope="col">Latest</th></tr></thead>
      <tbody>${rows.map(function (r) { return h`<tr key=${r.label}><th scope="row">${r.label}</th><td className="r num">${r.n}</td><td className="num">${dayLabel(Math.floor(r.first / 24))}</td><td className="num">${dayLabel(Math.floor(r.last / 24))}</td></tr>`; })}</tbody></table></section>`;
  }

  function AudiencesPanel(p) {
    var m = p.m, w = p.world, auds = PF.audiences(w, m), nx = PF.nextDays(w, p.idx, 14), first = nx && nx.items.length ? nx.items[0] : null;
    var rest = m.header.consent.filter(function (c) { return c.state === 'resting' || c.state === 'unsubscribed'; });
    var nextText = first ? 'Next scheduled message: ' + first.name + ' (' + chLabel(first.channel) + ', ' + dayLabel(first.day) + ').' : (rest.length ? 'No message is scheduled: ' + rest.map(function (c) { return c.label + ' is ' + c.text.toLowerCase(); }).join('; ') + '.' : 'No message is scheduled for the next 14 days.');
    return h`<div className="pf-panel" id="pf-panel-aud">
      <section className="pf-card" aria-labelledby="pf-au-h" id="pf-audiences"><h2 className="pf-h2" id="pf-au-h">In these audiences and journeys</h2>
        <p className="pf-sentence" id="pf-next-line">${nextText}</p>
        ${auds.length ? h`<ul className="pf-list" aria-label="Audiences">${auds.slice(0, 12).map(function (a) { return h`<li key=${a.id} className="pf-item"><span className="pf-when">Audience</span><div className="pf-what"><p className="pf-title"><button type="button" className="pf-link" onClick=${function () { goPage('audiences', { tab: 'segments', segmentId: a.id }); }}>${a.name}</button></p>${a.rule ? h`<p className="pf-muted">Because: ${a.rule}</p>` : null}</div></li>`; })}</ul>` : h`<p className="pf-muted">Not in any audience right now.</p>`}
        <${Programs} items=${m.programs} />
      </section>
      <section className="pf-card" aria-labelledby="pf-cs-h" id="pf-consent-card"><h2 className="pf-h2" id="pf-cs-h">Consent and preferences</h2><${Consent} consent=${m.header.consent} idx=${p.idx} />
        ${ui('Details') ? h`<${ui('Details')} id="pf-consent-more" summary="The consent record and what they want to hear">${MC.views.PersonConsent ? h`<${MC.views.PersonConsent} idx=${p.idx} />` : h`<p className="pf-muted">No record kept yet.</p>`}<//>` : null}
      </section>
      <${NextDays} world=${w} idx=${p.idx} />
      <${WhyNot} world=${w} idx=${p.idx} />
    </div>`;
  }

  function PredictionsPanel(p) {
    var pr = PF.predictions(p.m), H = p.m.header;
    return h`<section className="pf-card" aria-labelledby="pf-pd-h" id="pf-panel-pred"><h2 className="pf-h2" id="pf-pd-h">Predictions</h2>
      <dl className="pf-facts">${pr.rows.map(function (r) { return h`<div key=${r.id}><dt>${r.label}</dt><dd className="num">${r.value || 'Not enough history'}</dd></div>`; })}
        <div><dt>Best channel</dt><dd>${H.predicted.channel && H.predicted.channel !== 'none' && pr.enough ? (BESTCH[H.predicted.channel] || H.predicted.channel) + (fin(H.predicted.hour) ? ', around ' + hour(H.predicted.hour) : '') : 'Not enough history'}</dd></div>
        <div><dt>Content they respond to</dt><dd>${H.predicted.angle && pr.enough ? H.predicted.angle : 'Not enough history'}</dd></div></dl>
      <p className="pf-muted">${pr.basis}</p></section>`;
  }

  function OrdersPanel(p) {
    var items = p.m.timeline.filter(function (x) { return x.kind === 'activity' && x.sub === 'order'; }), v = p.m.header.value;
    return h`<section className="pf-card" aria-labelledby="pf-or-h" id="pf-panel-orders"><h2 className="pf-h2" id="pf-or-h">Orders</h2>
      <p className="pf-sentence">${v.orders ? plural(v.orders, 'order') + ', ' + money(v.spend) + ' in all' + (fin(v.aov) ? ', about ' + money(v.aov) + ' each' : '') + '.' : 'No orders yet.'}</p>
      ${items.length ? h`<ol className="pf-list" id="pf-orders">${items.map(function (x) { return h`<li key=${x.id} className="pf-item"><span className="pf-when num">${stamp(x.t)}</span><div className="pf-what"><p className="pf-title">${x.title}</p>${x.detail ? h`<p className="pf-muted">${x.detail}</p>` : null}</div></li>`; })}</ol>` : (v.orders ? h`<p className="pf-muted">The order dates are not on record for this customer.</p>` : null)}
    </section>`;
  }

  function AgentsPanel(p) {
    var S = MC.sessions, A = MC.views.AgentSession;
    return h`<div className="pf-panel" id="pf-panel-agents">
      ${S && A ? h`<${A} id=${S.idOf.person(p.idx)} world=${p.world} />` : null}
      <${WhyNot} world=${p.world} idx=${p.idx} />
    </div>`;
  }

  function ProfilePage(p) {
    var React = R(), idx = p.idx;
    MC.hooks.useSelect(function (w) { return w && w.meta ? w.meta.tick : 0; });
    MC.hooks.useSelect(function (w) { return w && w.rev ? w.rev.profiles : 0; });
    MC.hooks.useSelect(function (w) { return w && w.log ? w.log.length : 0; });
    MC.hooks.useUi(function (u) { return (u.focus.audiences || {}).ptab || null; });   /* P8-G: the tab is in the address */
    var w = world(), m = w ? PF.build(w, idx) : { ok: false, error: 'Loading' + ELL };
    var Details = ui('Details');
    function back() { goPage('audiences', { profileIdx: null, tab: 'profiles' }); }
    React.useEffect(function () { var el = document.getElementById('page-title'); if (el && el.focus) { try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ } } }, [idx]);
    if (!m.ok) {
      return h`<section className="v-profile"><button type="button" className="pf-back" id="pf-back" onClick=${back}>Back to profiles</button>
        <header className="pf-head"><h1 id="page-title" tabIndex="-1" className="pf-h1">Customer</h1><p className="pf-sub">${m.error}</p></header></section>`;
    }
    var H = m.header, person = { id: 'p' + idx, name: String(H.name).split(' ')[0], label: H.name, idx: idx };
    var stt = PF.status(m), pred = PF.predictions(m), Tabs = ui('Tabs');
    var sentence = H.value.orders ? plural(H.value.orders, 'order') + ', ' + money(H.value.spend) + ' spent.' : 'No orders yet.';
    var tabId = (MC.uiStore.getState().focus.audiences || {}).ptab || 'activity';
    var TABS = [{ id: 'activity', label: 'Activity' }, { id: 'audiences', label: 'Audiences and journeys' }, { id: 'predictions', label: 'Predictions' }, { id: 'orders', label: 'Orders' }, { id: 'agents', label: 'Agents' }];
    if (!TABS.some(function (t) { return t.id === tabId; })) tabId = 'activity';
    function pickTab(v) { try { MC.uiStore.setFocus('audiences', { ptab: v }); } catch (e) { /* no ui */ } }
    var body = tabId === 'audiences' ? h`<${AudiencesPanel} m=${m} world=${w} idx=${idx} />` : tabId === 'predictions' ? h`<${PredictionsPanel} m=${m} />` : tabId === 'orders' ? h`<${OrdersPanel} m=${m} />`
      : tabId === 'agents' ? h`<${AgentsPanel} m=${m} world=${w} idx=${idx} />` : h`<div className="pf-panel"><${Rollup} m=${m} /><${Timeline} items=${m.timeline} person=${person} />${real() && !m.mergedInto && !m.erased ? h`<${ServerStream} id=${H.id} />` : null}</div>`;
    return h`<section className="v-profile" aria-labelledby="page-title">
      <button type="button" className="pf-back" id="pf-back" onClick=${back}>Back to profiles</button>
      <header className="pf-head">
        <div><h1 id="page-title" tabIndex="-1" className="pf-h1">${H.name}</h1>
          <p className="pf-sub" id="pf-sentence"><span className=${cx('pf-status', 'is-' + stt.tone)} id="pf-status"><strong>${stt.word}</strong></span> <span id="pf-why">${stt.reason.charAt(0).toUpperCase() + stt.reason.slice(1)}. ${sentence}</span></p>
          <p className="pf-sub" id="pf-predict">${pred.enough ? 'Likely to buy soon: ' + (pred.rows[1].value || 'not enough history') + '. Predicted lifetime value: ' + (pred.rows[2].value || 'not enough history') + '.' : 'Next order and value: not enough history. They have ' + plural(H.value.orders, 'order') + ' and the models need at least 2.'}</p>
          <p className="pf-muted" id="pf-reach">${[PF.reachable(m), H.contact, H.where, H.tier ? H.tier + ' tier' : null, fin(H.tenureDays) && H.tenureDays > 0 ? 'customer for ' + plural(Math.round(H.tenureDays / 30), 'month') : null].filter(Boolean).join(' · ')}</p></div>
        <${Actions} m=${m} world=${w} idx=${idx} />
      </header>
      ${Tabs ? h`<${Tabs} id="pf-tabs" className="pf-tabs" label="Customer sections" tabs=${TABS} value=${tabId} onChange=${pickTab} panelId="pf-tab-panel" />` : null}
      <div className="pf-grid">
        <div className="pf-main" id="pf-tab-panel" role="tabpanel" aria-labelledby=${'pf-tabs-' + tabId}>${body}</div>
        <aside className="pf-side">
          <section className="pf-card" aria-labelledby="pf-val-h"><h2 className="pf-h2" id="pf-val-h">Value</h2>
            <dl className="pf-facts">
              <div><dt>Orders</dt><dd className="num">${MC.fmt && MC.fmt.num ? MC.fmt.num(H.value.orders) : H.value.orders}</dd></div>
              <div><dt>Spend</dt><dd className="num">${money(H.value.spend)}</dd></div>
              <div><dt>Predicted lifetime value</dt><dd className="num">${pred.rows[2].value || 'Not enough history'}</dd></div>
            </dl></section>
          ${m.mergedInto ? h`<section className="pf-card" id="pf-merged-into"><p className="pf-sentence">This record was merged into another customer. Their history shows there.</p>
            <button type="button" className="pf-link" onClick=${function () { var k = MC.admin.indexOf(w, m.mergedInto); if (k >= 0) goPage('audiences', { profileIdx: k, tab: 'profiles' }); }}>Open that customer</button></section>` : null}
          ${m.erased ? h`<section className="pf-card" id="pf-erased"><p className="pf-sentence">This customer was erased. Nothing about them is shown and no messages go to them.</p></section>` : null}
          ${m.erased ? null : h`<${Identities} world=${w} id=${H.id} linked=${m.linked || []} />`}
          ${m.erased ? null : h`<${Notes} id=${H.id} notes=${m.notes || []} />`}
          ${h`<${Privacy} world=${w} id=${H.id} idx=${idx} erased=${m.erased} />`}
        </aside>
      </div>
      ${Details ? h`<${Details} summary="More about this customer" id="pf-details">
        <dl className="pf-facts">
          <div><dt>Customer ID</dt><dd className="num">${H.id}</dd></div>
          <div><dt>Top category</dt><dd>${H.value.topCategory || DASH}</dd></div>
          <div><dt>Chance they stop buying</dt><dd className="num">${pred.rows[0].value || 'Not enough history'}</dd></div>
          <div><dt>Messages in the last 7 days</dt><dd className="num">${H.fatigue.sent7}</dd></div>
        </dl>
        ${m.engagement.length ? h`<h3 className="pf-h3">Lifetime engagement</h3><ul className="pf-list">${m.engagement.map(function (e) {
          return h`<li key=${e.channel}>${e.label}: ${e.sent} sent, ${e.opened} opened, ${e.clicked} clicked</li>`;
        })}</ul>` : null}
        ${m.segments.length ? h`<h3 className="pf-h3">In these audiences</h3><p>${m.segments.map(function (s) { return s.name; }).join(', ')}</p>` : null}
        ${H.predicted.angleBasis ? h`<p className="pf-muted">${H.predicted.angleBasis}</p>` : null}
      <//>` : null}
    </section>`;
  }

  MC.views.profile = ProfilePage;
})();
