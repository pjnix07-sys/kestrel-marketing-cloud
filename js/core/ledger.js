/* Marketing Cloud - MC.ledger: per-person event history (Phase 6, lane M1).

   The touch ring on a profile (8 slots, campaign + channel + tick) is enough to attribute an order, but it cannot say what
   happened to a message after it was delivered, which version of the message it was, or when a person entered and left a
   journey. The ledger keeps that, bounded and compact, for the customer view and for every drill-down ("who opened this").

   world.ledger = { n, S, total[], ptr[], k[] ... , vt[] }   typed arrays, S slots per person (a ring: the newest S records win)
     one record per MESSAGE delivered (not one per open): t = delivery tick, f = flags (1 delivered, 2 opened, 4 clicked, 8 ordered),
       a/b/o = hours from delivery to the open / click / credited order, x = the order's revenue (credited last touch), v = index into
       vt (the exact version of the channel version and of the message that was sent), c = campaign index (campaigns.all order), ch.
     one record per ENROLMENT (k = 2) and per EXIT (k = 3: x = reason code) with the campaign and tick.
   Written only by the simulator (sample) and by real/ingest (real workspaces), never by the UI; nothing here draws random numbers,
   so turning it on does not move any other number. It is part of the replay digest (replay.js entities).

     MC.ledger.person(w, i)            -> { ok, n, total, truncated, since, messages[], events[] }   events newest first
     MC.ledger.exposure(w, i, cid)     -> { delivered, opened, clicked, ordered, revenue, first, last, versions[] } for that campaign
     MC.ledger.people(w, filter)       -> { n, idx[] }  filter: { campaignId, kind: delivered|opened|clicked|ordered|enrolled|exited,
                                          channel, variantId, fromTick, toTick }   (drill-downs; people are indexes, mask them in the UI)
     MC.ledger.stats(w)                -> { people, records, slots, bytes, oldest, newest }
   Write side (sim.js / real.js): ensure, message, mark, credit, enrolled, exited, variantRef. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var L = MC.ledger = MC.ledger || {};

  var K_MSG = 1, K_IN = 2, K_OUT = 3, K_SKIP = 4;   // K_SKIP: Phase 7 N5, a message that was not sent (x = reason code)
  var F_DELIV = 1, F_OPEN = 2, F_CLICK = 4, F_ORDER = 8;
  var MAX_VT = 30000, MAX_H = 65535;
  // Why a person left a journey (x on an exit record); text for the customer view.
  L.EXIT = { goal: 1, dead: 2, end: 3, rule: 4, cap: 5, other: 0 };
  L.SKIP = { cap: 1 };
  L.SKIP_TEXT = { 1: 'Skipped (cap): a message was held back by a cap and not sent' };
  L.EXIT_TEXT = { 0: 'Left the journey', 1: 'Left the journey after ordering', 2: 'Left the journey (no next step)', 3: 'Finished the journey', 4: 'Left the journey by a rule', 5: 'Left the journey (capped)' };

  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function bump(w) { if (MC.util && MC.util.bump) MC.util.bump(w, 'ledger'); }
  // Slots per person: more history for small workspaces, fewer for big ones, so the whole ledger stays a few MB.
  L.slotsFor = function (n) { return Math.max(6, Math.min(24, Math.floor(150000 / Math.max(1, n)))); };

  L.ensure = function (w) {
    var P = w && w.profiles;
    if (!P || !P.n) return null;
    var lg = w.ledger;
    if (lg && lg.n === P.n) return lg;
    var n = P.n, S = L.slotsFor(n), m = n * S;
    w.ledger = lg = { n: n, S: S, since: w.meta ? w.meta.tick : 0, ptr: new Uint8Array(n), total: new Uint16Array(n),
      k: new Uint8Array(m), t: new Int32Array(m), c: new Int16Array(m), ch: new Uint8Array(m), f: new Uint8Array(m), v: new Int16Array(m),
      a: new Uint16Array(m), b: new Uint16Array(m), o: new Uint16Array(m), x: new Float32Array(m), vt: [] };
    lg.c.fill(-1);
    return lg;
  };

  /* ---------------- the version table: which exact message a person got ---------------- */
  // A channel version carries ver (bumped on every edit); a message-based one also pins renderedVer. The pair is what was sent.
  function vmap(lg) {
    if (lg._vm) return lg._vm;
    var m = {};
    for (var q = 0; q < lg.vt.length; q++) { var e = lg.vt[q]; m[e.id + '|' + e.ver + '|' + (e.mid || '') + '|' + (e.mv || 0)] = q; }
    lg._vm = m;
    return m;
  }
  L.variantRef = function (w, v) {
    var lg = L.ensure(w);
    if (!lg || !v || !v.id) return -1;
    if (lg._lv === v) return lg._lq;   // consecutive sends use the same version
    var ver = v.ver || 1, mid = v.messageId || '', mv = v.renderedVer || 0, key = v.id + '|' + ver + '|' + mid + '|' + mv, m = vmap(lg), q = m[key];
    if (q !== undefined) { lg._lv = v; lg._lq = q; return q; }
    if (lg.vt.length >= MAX_VT) return -1;
    lg.vt.push({ id: v.id, ver: ver, mid: mid || null, mv: mv || null, name: v.name || null, tick: w.meta ? w.meta.tick : 0 });
    m[key] = lg.vt.length - 1; lg._lv = v; lg._lq = lg.vt.length - 1;
    return lg.vt.length - 1;
  };

  /* ---------------- write side ---------------- */
  function take(lg, i, kind, c, t) {
    var S = lg.S, slot = lg.ptr[i] % S, k = i * S + slot;
    lg.ptr[i] = (slot + 1) % S;
    if (lg.total[i] < 65535) lg.total[i]++;
    lg.k[k] = kind; lg.t[k] = t; lg.c[k] = c; lg.ch[k] = 0; lg.f[k] = 0; lg.v[k] = -1; lg.a[k] = 0; lg.b[k] = 0; lg.o[k] = 0; lg.x[k] = 0;
    return k;
  }
  // Index of a campaign in world.campaigns.all (the same index the touch ring uses).
  L.campIdx = function (w, cid) { return allList(w).indexOf(cid); };
  // A message was delivered. Returns the record index so the caller can mark the open and click on it.
  L.message = function (w, i, allIdx, ci, t, variant) {
    var lg = L.ensure(w);
    if (!lg || !(allIdx >= 0)) return -1;
    var k = take(lg, i, K_MSG, allIdx, t);
    lg.ch[k] = ci; lg.f[k] = F_DELIV; lg.v[k] = variant ? L.variantRef(w, variant) : -1;
    bump(w);
    return k;
  };
  function hrs(dt) { return dt <= 0 ? 0 : (dt > MAX_H ? MAX_H : Math.round(dt)); }
  // what: 'open' | 'click'; k from message(). t is when it happened.
  L.mark = function (w, k, what, t) {
    var lg = w && w.ledger;
    if (!lg || !(k >= 0) || lg.k[k] !== K_MSG) return;
    var d = hrs(t - lg.t[k]);
    if (what === 'open') { lg.f[k] |= F_OPEN; lg.a[k] = d; }
    else if (what === 'click') { lg.f[k] |= F_CLICK; lg.b[k] = d; }
    bump(w);
  };
  // Finds the newest message record for this person that matches a campaign, channel and delivery tick (real mode learns of an
  // open or a click later than the delivery). Returns the record index or -1 (the record scrolled off the ring).
  L.find = function (w, i, allIdx, ci, tDeliv) {
    var lg = w && w.ledger;
    if (!lg || !(i >= 0 && i < lg.n)) return -1;
    var S = lg.S, base = i * S, best = -1, bt = -1;
    for (var s = 0; s < S; s++) {
      var k = base + s;
      if (lg.k[k] === K_MSG && lg.c[k] === allIdx && lg.ch[k] === ci && (tDeliv === undefined || tDeliv === null || lg.t[k] === tDeliv) && lg.t[k] >= bt) { bt = lg.t[k]; best = k; }
    }
    return best;
  };
  // An order was credited (last touch) to the message delivered at tTouch.
  L.credit = function (w, i, allIdx, ci, tTouch, tOrder, rev) {
    var k = L.find(w, i, allIdx, ci, tTouch), lg = w.ledger;
    if (k < 0) return -1;
    lg.f[k] |= F_ORDER; lg.o[k] = hrs(tOrder - lg.t[k]); lg.x[k] += rev;
    bump(w);
    return k;
  };
  L.enrolled = function (w, i, allIdx, t, step) {
    var lg = L.ensure(w);
    if (!lg || !(allIdx >= 0)) return;
    var k = take(lg, i, K_IN, allIdx, t);
    lg.x[k] = step >= 0 ? step : 0;
    bump(w);
  };
  // A message that was skipped (not sent) for a person, with the reason ('cap').
  L.skipped = function (w, i, allIdx, t, why) {
    var lg = L.ensure(w);
    if (!lg || !(allIdx >= 0)) return;
    var k = take(lg, i, K_SKIP, allIdx, t);
    lg.x[k] = L.SKIP[why] !== undefined ? L.SKIP[why] : 1;
    bump(w);
  };
  L.exited = function (w, i, allIdx, t, why) {
    var lg = L.ensure(w);
    if (!lg || !(allIdx >= 0)) return;
    var k = take(lg, i, K_OUT, allIdx, t);
    lg.x[k] = L.EXIT[why] !== undefined ? L.EXIT[why] : 0;
    bump(w);
  };

  /* ---------------- read side ---------------- */
  function allList(w) { return (w.campaigns && (w.campaigns.all || w.campaigns.order)) || []; }
  function chName(ci) { return (MC.CH && MC.CH.ALL[ci]) || 'email'; }
  function verOf(lg, q) {
    var e = q >= 0 ? lg.vt[q] : null;
    return e ? { id: e.id, version: e.ver, messageId: e.mid, messageVersion: e.mv, name: e.name } : null;
  }
  function currentVer(w, vr) {
    var v = vr && w.variants && w.variants.byId[vr.id];
    if (!v) return { state: 'gone', text: 'This message has since been removed.' };
    var same = (v.ver || 1) === vr.version && (v.messageId ? (v.renderedVer || 0) === (vr.messageVersion || 0) : true);
    return same ? { state: 'same', text: 'Still reads the same.' } : { state: 'edited', text: 'Edited since they got it (version ' + vr.version + ', now ' + (v.ver || 1) + ').' };
  }

  // Raw records for one person, oldest first.
  function records(lg, i) {
    var S = lg.S, base = i * S, out = [], s;
    for (s = 0; s < S; s++) { var k = base + s; if (lg.k[k]) out.push(k); }
    out.sort(function (p, q) { return (lg.t[p] - lg.t[q]) || (p - q); });
    return out;
  }
  function msgView(w, lg, k, all) {
    var q = lg.v[k], vr = verOf(lg, q), f = lg.f[k], t = lg.t[k], cid = all[lg.c[k]] || null, camp = cid && w.campaigns.byId[cid];
    return { recordId: k, t: t, channel: chName(lg.ch[k]), campaignId: cid, campaignName: camp ? camp.name : null,
      delivered: true, opened: !!(f & F_OPEN), clicked: !!(f & F_CLICK), ordered: !!(f & F_ORDER),
      openedTick: (f & F_OPEN) ? t + lg.a[k] : null, clickedTick: (f & F_CLICK) ? t + lg.b[k] : null, orderTick: (f & F_ORDER) ? t + lg.o[k] : null,
      revenue: (f & F_ORDER) ? lg.x[k] : 0, variant: vr, current: vr ? currentVer(w, vr) : null };
  }
  L.person = function (w, i) {
    var lg = w && w.ledger;
    if (!lg || !(i >= 0 && i < lg.n)) return { ok: false, n: 0, total: 0, truncated: false, since: lg ? lg.since : null, messages: [], events: [] };
    var all = allList(w), ks = records(lg, i), msgs = [], ev = [];
    ks.forEach(function (k) {
      var cid = all[lg.c[k]] || null, camp = cid && w.campaigns.byId[cid];
      if (lg.k[k] === K_MSG) {
        var m = msgView(w, lg, k, all);
        msgs.push(m);
        ev.push({ id: 'd' + k, t: m.t, type: 'delivered', channel: m.channel, campaignId: cid, campaignName: m.campaignName, variant: m.variant, current: m.current, recordId: k });
        if (m.opened) ev.push({ id: 'o' + k, t: m.openedTick, type: 'opened', channel: m.channel, campaignId: cid, campaignName: m.campaignName, variant: m.variant, recordId: k });
        if (m.clicked) ev.push({ id: 'c' + k, t: m.clickedTick, type: 'clicked', channel: m.channel, campaignId: cid, campaignName: m.campaignName, variant: m.variant, recordId: k });
        if (m.ordered) ev.push({ id: 'r' + k, t: m.orderTick, type: 'ordered', channel: m.channel, campaignId: cid, campaignName: m.campaignName, variant: m.variant, revenue: m.revenue, recordId: k });
      } else if (lg.k[k] === K_IN) {
        ev.push({ id: 'e' + k, t: lg.t[k], type: 'enrolled', campaignId: cid, campaignName: camp ? camp.name : null, program: !!(camp && camp.program), recordId: k });
      } else if (lg.k[k] === K_SKIP) {
        ev.push({ id: 's' + k, t: lg.t[k], type: 'skipped', why: 'cap', text: L.SKIP_TEXT[lg.x[k]] || 'Skipped', campaignId: cid, campaignName: camp ? camp.name : null, recordId: k });
      } else if (lg.k[k] === K_OUT) {
        ev.push({ id: 'x' + k, t: lg.t[k], type: 'exited', campaignId: cid, campaignName: camp ? camp.name : null, program: !!(camp && camp.program), why: lg.x[k], text: L.EXIT_TEXT[lg.x[k]] || L.EXIT_TEXT[0], recordId: k });
      }
    });
    var ORD = { delivered: 0, enrolled: 0, skipped: 0, exited: 1, opened: 2, clicked: 3, ordered: 4 };
    ev.sort(function (a, b) { return (b.t - a.t) || (ORD[b.type] - ORD[a.type]) || (a.id < b.id ? -1 : 1); });
    var tot = lg.total[i];
    return { ok: true, n: ks.length, total: tot, truncated: tot > lg.S, since: lg.since, slots: lg.S, messages: msgs.reverse(), events: ev };
  };

  // What one person did with one campaign (from what the ring still holds).
  L.exposure = function (w, i, cid) {
    var lg = w && w.ledger, all = allList(w), ai = all.indexOf(cid);
    var out = { delivered: 0, opened: 0, clicked: 0, ordered: 0, revenue: 0, first: null, last: null, versions: [] };
    if (!lg || ai < 0 || !(i >= 0 && i < lg.n)) return out;
    records(lg, i).forEach(function (k) {
      if (lg.k[k] !== K_MSG || lg.c[k] !== ai) return;
      var f = lg.f[k], t = lg.t[k];
      out.delivered++; if (f & F_OPEN) out.opened++; if (f & F_CLICK) out.clicked++;
      if (f & F_ORDER) { out.ordered++; out.revenue += lg.x[k]; }
      if (out.first === null || t < out.first) out.first = t;
      if (out.last === null || t > out.last) out.last = t;
      var vr = verOf(lg, lg.v[k]);
      if (vr) { var key = vr.id + '@' + vr.version; if (out.versions.indexOf(key) < 0) out.versions.push(key); }
    });
    return out;
  };

  // Everyone with at least one matching record. Used by drill-downs; callers mask whatever they show.
  L.people = function (w, filter) {
    filter = filter || {};
    var lg = w && w.ledger, idx = [];
    if (!lg) return { n: 0, idx: idx, complete: false };
    var all = allList(w), ai = filter.campaignId ? all.indexOf(filter.campaignId) : -2;
    if (ai === -1) return { n: 0, idx: idx, complete: true };
    var ci = filter.channel ? (MC.CH.IDX[filter.channel] === undefined ? -1 : MC.CH.IDX[filter.channel]) : -1;
    var kind = filter.kind || 'delivered', want = { delivered: F_DELIV, opened: F_OPEN, clicked: F_CLICK, ordered: F_ORDER }[kind] || 0;
    var vid = filter.variantId || null, lo = isNum(filter.fromTick) ? filter.fromTick : -Infinity, hi = isNum(filter.toTick) ? filter.toTick : Infinity;
    var S = lg.S;
    for (var i = 0; i < lg.n; i++) {
      var hit = false, base = i * S;
      for (var s = 0; s < S && !hit; s++) {
        var k = base + s, kk = lg.k[k];
        if (!kk || (ai >= 0 && lg.c[k] !== ai)) continue;
        if (kind === 'enrolled') { hit = kk === K_IN && lg.t[k] >= lo && lg.t[k] <= hi; continue; }
        if (kind === 'exited') { hit = kk === K_OUT && lg.t[k] >= lo && lg.t[k] <= hi; continue; }
        if (kind === 'skipped') { hit = kk === K_SKIP && lg.t[k] >= lo && lg.t[k] <= hi; continue; }
        if (kk !== K_MSG || !(lg.f[k] & want) || (ci >= 0 && lg.ch[k] !== ci)) continue;
        var te = kind === 'opened' ? lg.t[k] + lg.a[k] : kind === 'clicked' ? lg.t[k] + lg.b[k] : kind === 'ordered' ? lg.t[k] + lg.o[k] : lg.t[k];
        if (te < lo || te > hi) continue;
        if (vid) { var e = lg.v[k] >= 0 ? lg.vt[lg.v[k]] : null; if (!e || e.id !== vid) continue; }
        hit = true;
      }
      if (hit) idx.push(i);
    }
    // The ring only keeps each person's newest records, so a window older than the oldest kept record can be incomplete.
    return { n: idx.length, idx: idx, complete: !(isNum(filter.fromTick) && filter.fromTick < L.stats(w).oldestKept) };
  };

  L.stats = function (w) {
    var lg = w && w.ledger, out = { people: 0, records: 0, slots: lg ? lg.S : 0, bytes: 0, oldest: null, newest: null, oldestKept: Infinity, versions: lg ? lg.vt.length : 0 };
    if (!lg) return out;
    out.bytes = lg.k.byteLength + lg.t.byteLength + lg.c.byteLength + lg.ch.byteLength + lg.f.byteLength + lg.v.byteLength + lg.a.byteLength + lg.b.byteLength + lg.o.byteLength + lg.x.byteLength + lg.ptr.byteLength + lg.total.byteLength;
    for (var i = 0; i < lg.n; i++) {
      var any = false, base = i * lg.S, full = lg.total[i] > lg.S, mn = Infinity;
      for (var s = 0; s < lg.S; s++) {
        var k = base + s;
        if (!lg.k[k]) continue;
        any = true; out.records++;
        if (out.oldest === null || lg.t[k] < out.oldest) out.oldest = lg.t[k];
        if (out.newest === null || lg.t[k] > out.newest) out.newest = lg.t[k];
        if (lg.t[k] < mn) mn = lg.t[k];
      }
      if (any) out.people++;
      if (full && mn < Infinity && mn < out.oldestKept) out.oldestKept = mn;   // only people whose ring wrapped have lost anything
    }
    out.oldestKept = out.oldestKept === Infinity ? (lg.since || 0) : out.oldestKept;
    return out;
  };
})();
