/* Marketing Cloud - MC.real: the real-workspace engine (Phase 3). The sample world is a simulation; a real workspace runs the SAME
   product on the workspace's own data, and nothing is simulated.
   Boot: GET /api/actions (the log) -> GET /api/snapshot pages -> D.fromSnapshot -> replay the log (advancing the world clock to each
   action's tick) -> catch up to the real clock -> live. The world clock is the real clock: one tick = one hour in the workspace time
   zone; day 0 is the day recorded by the first logged action (real/init), so replay is exact for a given snapshot and log.
   Writes: every user-origin catalog action (MC.store.dispatch) is stamped, queued and appended to POST /api/actions in order, with
   retry; a 409 means another tab moved the log, so the page reloads and replays.
   Sends: when a journey would deliver a message the simulator calls MC.real.queue (js/core/sim.js), which adds the person to an
   outbox item. The flusher posts each item to POST /api/send (batchId = the outbox id, so retries never send twice) and records the
   result with the logged action real/sent. Opens, clicks, orders and events come back from GET /api/outcomes and are logged as
   real/ingest, so metrics, affinity and missions see only real outcomes. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var R = MC.real = MC.real || {};
  var assign = Object.assign;

  var LEVEL = { sent: 0, delivered: 1, opened: 2, clicked: 3, bounced: -1, failed: -1, complained: -2 };
  var CHI = { email: 0, sms: 1, push: 2 };
  var CHUNK_TEST = 500, CHUNK_LIVE = 2000, SEND_GAP_MS = 2200, POLL_MS = 60000;

  function report(e) { if (window.console && console.error) console.error(e); }
  function T() { return MC.time; }
  function F() { return MC.F; }

  /* ======================= state shared with the UI ======================= */
  var st = R.state = { sendMode: 'test', seedCount: 0, senders: [], queued: 0, outbox: 0, error: null, conflict: false, ready: false };
  var subs = [];
  R.subscribe = function (fn) { subs.push(fn); return function () { var i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }; };
  function emit() { subs.slice().forEach(function (fn) { try { fn(); } catch (e) { report(e); } }); }
  R.version = 0;
  function set(patch) { R.state = st = assign({}, st, patch); R.version++; emit(); }
  R.isReal = function () { var w = MC.store && MC.store.getState && MC.store.getState(); return !!(w && w.meta && w.meta.real); };

  /* ======================= clock (workspace time zone) ======================= */
  R.nowMs = function () { return Date.now(); };
  function zoneParts(ms, tz) {
    if (tz && tz !== 'UTC' && typeof Intl !== 'undefined') {
      try {
        var f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
        var o = {};
        f.formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = p.value; });
        return { ymd: o.year + '-' + o.month + '-' + o.day, hour: (+o.hour) % 24 };
      } catch (e) { /* unknown zone: UTC */ }
    }
    var d = new Date(ms);
    return { ymd: d.toISOString().slice(0, 10), hour: d.getUTCHours() };
  }
  R.ymdIn = function (ms, tz) { return zoneParts(ms, tz).ymd; };
  // World tick for an instant (ms or ISO string) in the workspace's zone.
  R.tickAt = function (world, at) {
    var ms = typeof at === 'number' ? at : Date.parse(at);
    if (!isFinite(ms)) return world.meta.tick;
    var m = world.meta.real || {}, p = zoneParts(ms, m.tz), day = T().dayOfDisplayYmd(p.ymd);
    return day === null ? world.meta.tick : day * 24 + p.hour;
  };
  R.nowTick = function (world) { return R.tickAt(world, R.nowMs()); };

  /* ======================= catalog actions (all logged, all replayed) ======================= */
  function dayEntry(world, d) { return MC.sim._dayEntry(world, d); }
  function campDay(e, cid) {
    var cd = e.c[cid];
    if (!cd) { cd = { tot: new Float64Array(10), trt: {}, ctl: {}, ch: {}, v: {}, attrLast: {}, attrLin: {}, steps: {} }; e.c[cid] = cd; }
    return cd;
  }
  function fact(o, k) { var f = o[k]; if (!f) { f = new Float64Array(10); o[k] = f; } return f; }
  function addAll(list, k, v) { for (var j = 0; j < list.length; j++) list[j][k] += v; }
  var UNIT = { email: 0.03, sms: 0.045, push: 0.01 };

  function defineActions() {
    var C = MC.catalog;
    if (!C || !C.define || C.get('real/init')) return;
    C.define('real/init', {
      by: ['user'], label: 'Open the workspace',
      validate: function (w, p) { return typeof p.anchor === 'string' ? null : 'Missing day zero.'; },
      reduce: function () { /* the anchor is read from the log before the world is built */ },
      inverse: function () { return []; },
      describe: function () { return 'Workspace opened'; }
    });
    C.define('real/sent', {
      by: ['user'], label: 'Record a send',
      validate: function (w, p) { return typeof p.ref === 'string' && p.counts && typeof p.counts === 'object' ? null : 'Malformed send record.'; },
      reduce: function (w, p, ctx) {
        var Rw = w.real, k;
        if (Rw) for (k = 0; k < Rw.outbox.length; k++) if (Rw.outbox[k].id === p.ref) { Rw.outbox = Rw.outbox.slice(0, k).concat(Rw.outbox.slice(k + 1)); break; }
        var ref = (Rw && Rw.refs[p.ref]) || {}, cid = p.campaignId || ref.c, ch = p.channel || ref.ch, vid = p.variantId || ref.v;
        var sent = Math.max(0, +p.counts.sent || 0);
        if (cid && ch && sent > 0 && w.campaigns.byId[cid]) {
          var e = dayEntry(w, T().dayOf(ctx.tick)), cd = campDay(e, cid), f = F(), facts = [cd.tot, fact(cd.ch, ch), fact(cd.trt, ch), e.tot];
          if (vid) facts.push(fact(cd.v, vid));
          addAll(facts, f.SENT, sent); addAll(facts, f.COST, sent * (UNIT[ch] || 0));
        }
        if (Rw) { Rw.sentTotals[cid || '-'] = (Rw.sentTotals[cid || '-'] || 0) + sent; }
        if (MC.golive && MC.golive.addSent) MC.golive.addSent(w, p.ref, { c: cid, ch: ch }, sent, +p.counts.failed || 0, !!p.testOnly, ctx.tick);   // Lane S: per-send delivery counts for the steward
        MC.util.bump(w, 'metrics');
      },
      inverse: function () { return []; },
      describe: function (w, p) {
        var c = p.campaignId && w.campaigns.byId[p.campaignId], n = +(p.counts && p.counts.sent) || 0;
        return (n ? n + ' message' + (n === 1 ? '' : 's') + (p.testOnly ? ' sent to your test addresses' : ' sent') : 'No messages went out') + (c ? ' for ' + c.name : '');
      }
    });
    C.define('real/ingest', {
      by: ['user'], label: 'Record real results',
      validate: function (w, p) { return p && typeof p === 'object' ? null : 'Malformed results.'; },
      reduce: function (w, p, ctx) { ingest(w, p, ctx.tick); },
      inverse: function () { return []; },
      describe: function (w, p) {
        var o = (p.orders || []).length, s = (p.sendUpdates || []).length;
        return o ? o + ' new order' + (o === 1 ? '' : 's') + ' came in' : (s ? s + ' message update' + (s === 1 ? '' : 's') : 'New activity came in');
      }
    });
  }

  /* ======================= outbox (called from the journey engine in sim.js) ======================= */
  R.queue = function (world, c, s, v, i, ch, t) {
    var Rw = world.real;
    if (!Rw.cur || Rw.cur.t !== t) Rw.cur = { t: t, map: {} };
    var key = c.id + '|' + s.id + '|' + v.id + '|' + ch, it = Rw.cur.map[key];
    if (!it) {
      it = { id: 'ob' + t + '-' + (Rw.nextOb++), campaignId: c.id, stepId: s.id, variantId: v.id, channel: ch, tick: t, recipients: [] };
      Rw.cur.map[key] = it;
      Rw.outbox.push(it);
      Rw.refs[it.id] = { c: c.id, v: v.id, ch: ch, t: t, ver: v.ver || 1, mid: v.messageId || null, mv: v.renderedVer || null };   // ver: the exact version sent (Phase 6 M1 ledger)
    }
    it.recipients.push(i);
  };

  /* ======================= ingest (real orders, events, delivery results) ======================= */
  function indexOf(world) {
    var P = world.profiles;
    if (world._ridx && world._ridx.id === P.id) return world._ridx.map;
    var m = {};
    for (var i = 0; i < P.n; i++) m[P.id[i]] = i;
    world._ridx = { id: P.id, map: m };
    return m;
  }
  function ingest(world, p, tick) {
    var Rw = world.real, P = world.profiles, idx = indexOf(world), f = F(), SIM = MC.sim, d = T().dayOf(tick), i, k;
    var TIER = [250, 700, 1500], LG = MC.ledger;
    function atTick(u) { var tk = u && u.at ? R.tickAt(world, u.at) : tick; return Math.min(tk, tick); }   // when the open or click happened (never after this ingest)
    Rw.lastIngestTick = tick;   // as-of for the delivery numbers (MC.dict.lineage)
    (p.orders || []).forEach(function (o) {
      var key = 'o' + (o.id || (o.profileId + '|' + o.at));
      var ms = Date.parse(o.at);
      if (Rw.seen[key] || (isFinite(ms) && ms <= Rw.asOf)) return;   // already inside the snapshot
      Rw.seen[key] = 1;
      var total = +o.total;
      if (!(total >= 0) || !isFinite(total)) return;
      var tk = Math.min(R.tickAt(world, o.at), tick);
      if (T().dayOf(tk) < T().DAY0) return;
      var pi = idx[o.profileId];
      if (pi === undefined) {   // a customer who joined after the snapshot: it still counts in the day's results
        var e0 = dayEntry(world, T().dayOf(tk));
        addAll([e0.tot, e0.org], f.CONV, 1); addAll([e0.tot, e0.org], f.REV, total);
        return;
      }
      SIM.realBook(world, pi, total, tk);
      if (tk > (Rw.lastOrderTick || 0)) Rw.lastOrderTick = tk;   // as-of for the order numbers (MC.dict.lineage)
      var sp = P.spend[pi];
      P.tier[pi] = sp >= TIER[2] ? 3 : (sp >= TIER[1] ? 2 : (sp >= TIER[0] ? 1 : 0));
    });
    (p.events || []).forEach(function (ev) {
      var pi = idx[ev.profileId], tp = String(ev.type || '').toLowerCase();
      if (pi === undefined) return;
      if (/unsub|complain/.test(tp)) { P.unsub[pi] |= /sms/.test(tp) ? 2 : 1; }
      else if (/view|visit|session/.test(tp) && P.visits30[pi] < 255) P.visits30[pi]++;
      if (MC.programs) MC.programs.ingestEvent(world, pi, ev, tick);   // lane P: sign-ups, checkouts, browsing and birthdays can start always-on programs
    });
    (p.sendUpdates || []).forEach(function (u) {
      var meta = Rw.refs[u.messageRef], pi = idx[u.profileId], lv = LEVEL[u.status];
      if (!meta || pi === undefined || lv === undefined) return;
      var key = u.messageRef + '|' + pi, prev = Rw.seen[key], c = world.campaigns.byId[meta.c];
      if (!c) return;
      var e = dayEntry(world, d), cd = campDay(e, meta.c), ci = CHI[meta.ch] || 0;
      var facts = [cd.tot, fact(cd.ch, meta.ch), fact(cd.trt, meta.ch), fact(cd.v, meta.v), e.tot];
      var from = prev === undefined || prev < 0 ? 0 : prev, to = lv;
      if (lv < 0) {
        Rw.seen[key] = prev === undefined ? 0 : prev;
        if (lv === -2) { P.unsub[pi] |= (meta.ch === 'sms' ? 2 : 1); addAll(facts, f.UNSUB, 1); }
        return;
      }
      if (prev !== undefined && prev >= to) return;
      Rw.seen[key] = to;
      var E = world.enroll && world.enroll[meta.c], eb = pi * 9 + ci * 3;
      for (k = from + (prev === undefined ? 0 : 1); k <= to; k++) {
        if (k === 1) {
          addAll(facts, f.DELIV, 1);
          SIM.realTouch(world, pi, meta.c, ci, meta.t);
          if (LG) LG.message(world, pi, LG.campIdx(world, meta.c), ci, meta.t, { id: meta.v, ver: meta.ver || (world.variants.byId[meta.v] || {}).ver || 1, messageId: meta.mid || null, renderedVer: meta.mv || null, name: (world.variants.byId[meta.v] || {}).name });   // Phase 6 M1
          if (P.eng[eb] < 65535) P.eng[eb]++;
        } else if (k === 2) {
          addAll(facts, f.OPEN, 1); if (E) E.flags[pi] |= 1; if (P.eng[eb + 1] < 65535) P.eng[eb + 1]++;
          if (LG) LG.mark(world, LG.find(world, pi, LG.campIdx(world, meta.c), ci, meta.t), 'open', atTick(u));
        } else if (k === 3) {
          addAll(facts, f.CLICK, 1); if (E) E.flags[pi] |= 2; if (P.eng[eb + 2] < 65535) P.eng[eb + 2]++;
          if (LG) LG.mark(world, LG.find(world, pi, LG.campIdx(world, meta.c), ci, meta.t), 'click', atTick(u));
        }
      }
    });
    if (MC.golive && MC.golive.note && (p.sendUpdates || []).length) MC.golive.note(world, p.sendUpdates, tick);   // Lane S: delivered, opened, clicked, bounced, complained per send
    if (p.cursor !== undefined && p.cursor !== null) Rw.cursor = p.cursor;
    MC.util.bump(world, 'metrics', 'profiles', 'enroll');
  }

  /* ======================= build: snapshot + log -> world ======================= */
  function api() { return MC.api; }
  function getAll(path, query, opts) {
    var out = [], since = 0, guard = 0;
    return (function next() {
      return api().get(path, assign({}, query, { since: since, limit: 1000 }), opts).then(function (r) {
        (r.items || []).forEach(function (x) { out.push(x); since = x.seq; });
        if (r.more && ++guard < 500) return next();
        return { items: out, seq: r.seq };
      });
    })();
  }
  function snapshotPages(opts) {
    var pages = [], loaded = 0, guard = 0;
    return (function next(cursor) {
      return api().get('/api/snapshot', { limit: 5000, cursor: cursor || undefined, loaded: loaded || undefined }, opts).then(function (pg) {
        pages.push(pg);
        loaded += (pg.page && pg.page.count) || 0;
        if (pg.page && pg.page.nextCursor && ++guard < 20) return next(pg.page.nextCursor);
        return pages;
      });
    })(null);
  }
  function tzOf(snap) { return (snap.workspace && snap.workspace.timezone) || null; }
  function replay(world, items) {
    var E = MC.engine, errors = [];
    items.forEach(function (it) {
      var tk = R.tickAt(world, it.at);
      while (world.meta.tick < tk) E.advance(world);
      var r = MC.catalog.dispatchUser(world, { type: it.type, payload: it.payload || {}, by: null });
      if (!r.ok) errors.push({ seq: it.seq, type: it.type, error: r.error });
    });
    world.real.replayErrors = errors;
    return world;
  }
  function advanceTo(world, target, onPhase) {
    return new Promise(function (resolve, reject) {
      (function chunk() {
        try {
          var stop = Math.min(target, world.meta.tick + 24);
          while (world.meta.tick < stop) MC.engine.advance(world);
        } catch (e) { return reject(e); }
        if (world.meta.tick >= target) resolve(world); else setTimeout(chunk, 0);
      })();
    });
  }

  // opts: {workspaceId, onPhase}. Resolves {world, seq, items}. Never touches the store.
  R.build = function (opts) {
    opts = opts || {};
    defineActions();
    var wsId = opts.workspaceId, ropts = { workspace: wsId };
    function phase(id, label) { try { if (opts.onPhase) opts.onPhase(id, { index: 0, total: 4, label: label }); } catch (e) { report(e); } }
    phase('profiles', 'Loading your customers');
    return Promise.all([getAll('/api/actions', {}, ropts), snapshotPages(ropts)]).then(function (res) {
      var log = res[0], snap = MC.data.joinSnapshotPages(res[1]);
      var tz = tzOf(snap), first = log.items[0], anchor = first && first.type === 'real/init' && first.payload && first.payload.anchor
        ? first.payload.anchor : R.ymdIn(R.nowMs(), tz);
      var ws = snap.workspace || {};
      var w = MC.data.fromSnapshot(snap, { workspaceId: wsId, name: ws.name, sendMode: ws.sendMode || 'test', seedCount: ws.seedCount || 0, anchorYmd: anchor, tz: tz });
      MC.engine.prepare(w);
      w.real.cursor = snap.cursor;
      w.real.serverSeq = log.seq || (log.items.length ? log.items[log.items.length - 1].seq : 0);
      w.real.hasInit = !!(first && first.type === 'real/init');
      phase('history', 'Replaying your activity');
      return new Promise(function (resolve, reject) { setTimeout(function () { try { resolve(replay(w, log.items)); } catch (e) { reject(e); } }, 0); }).then(function (w2) {
        phase('catchup', 'Catching up to now');
        return advanceTo(w2, R.nowTick(w2));
      }).then(function (w3) { return { world: w3, snap: snap, items: log.items }; });
    });
  };

  /* ======================= live: clock, action queue, outbox, outcomes ======================= */
  var started = false, queue = [], nextSeq = 1, flushing = false, retryMs = 0, retryTimer = null, boundDispatch = null, origDispatch = null;
  var sendBusy = false, sendTimer = null, pollTimer = null, wsId = null, lastSendAt = 0, inflight = {};

  function world() { return MC.store.getState(); }
  R.syncClock = function () {
    var w = world();
    if (!w || !w.meta.real) return;
    var target = R.nowTick(w);
    if (target > w.meta.tick) MC.engine.step(Math.min(168, target - w.meta.tick));
  };
  function enqueue(entry) {
    queue.push({ seq: nextSeq++, type: entry.type, payload: entry.payload, at: new Date(R.nowMs()).toISOString() });
    set({ queued: queue.length });
    flushActions();
  }
  function schedRetry() {
    if (retryTimer) return;
    retryMs = Math.min(30000, retryMs ? retryMs * 2 : 2000);
    retryTimer = setTimeout(function () { retryTimer = null; flushActions(); }, retryMs);
  }
  function flushActions() {
    if (flushing || !queue.length || !wsId || st.conflict) return;
    flushing = true;
    var batch = queue.slice(0, 500);
    api().request('POST', '/api/actions', { workspace: wsId, body: { fromSeq: batch[0].seq - 1, actions: batch } }).then(function (r) {
      flushing = false;
      if (r.ok) {
        queue = queue.slice(batch.length); retryMs = 0;
        set({ queued: queue.length, error: null });
        if (queue.length) flushActions();
      } else if (r.status === 409) {
        set({ conflict: true, error: 'This workspace changed in another tab. Reload to continue.' });
        if (R.onConflict) R.onConflict();
      } else if (r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 401 && r.status !== 0) {
        set({ error: (r.data && (r.data.message || r.data.error)) || r.error });
        schedRetry();
      } else { set({ error: r.error || 'Saving is waiting for the connection.' }); schedRetry(); }
    });
  }
  R.flushActions = flushActions;
  R.pendingActions = function () { return queue.length; };

  function wrapDispatch() {
    if (boundDispatch) return;
    origDispatch = MC.store.dispatch;
    boundDispatch = function (action) {
      var w = world();
      if (w && w.meta.real) { try { R.syncClock(); } catch (e) { report(e); } }
      var n0 = w && w.log ? w.log.length : 0, r = origDispatch.call(MC.store, action);
      w = world();
      if (r && r.ok && w && w.meta.real && w.log.length > n0) enqueue(w.log[w.log.length - 1]);
      return r;
    };
    MC.store.dispatch = boundDispatch;
  }
  function unwrapDispatch() { if (boundDispatch && MC.store.dispatch === boundDispatch) MC.store.dispatch = origDispatch; boundDispatch = null; }

  /* ---- outbox flusher ---- */
  function contentOf(w, v) {
    var f = (v && v.fields) || {}, ch = v && v.channel;
    if (ch === 'sms') { var sl = f.link && MC.links && MC.links.tagged ? MC.links.tagged(w, v) : ''; var sb = String(f.sms || f.body || ''); return { body: sl && sb.indexOf(sl) < 0 && f.link && sb.indexOf(f.link) >= 0 ? sb.split(f.link).join(sl) : sb }; }
    // Links carry the workspace's UTM convention (MC.links) so results can be traced back to this send.
    var link = f.link && MC.links && MC.links.tagged ? (MC.links.tagged(w, v) || f.link) : f.link;
    var parts = [f.headline, f.body, f.cta && link ? f.cta + ': ' + link : f.cta].filter(Boolean);
    return { subject: String(f.subject || f.headline || 'A message from us'), body: parts.join('\n\n') };
  }
  function sendNext() {
    if (sendBusy || !started) return;
    var w = world();
    if (!w || !w.meta.real) return;
    var it = null;
    for (var k = 0; k < w.real.outbox.length; k++) if (!inflight[w.real.outbox[k].id] && !(MC.golive && MC.golive.isHeld(w, w.real.outbox[k]))) { it = w.real.outbox[k]; break; }   // a held send waits (Lane S)
    set({ outbox: w.real.outbox.length });
    if (!it) return;
    var gap = SEND_GAP_MS - (Date.now() - lastSendAt);
    if (gap > 0) { if (!sendTimer) sendTimer = setTimeout(function () { sendTimer = null; sendNext(); }, gap); return; }
    sendBusy = true; inflight[it.id] = true; lastSendAt = Date.now();
    var v = w.variants.byId[it.variantId], P = w.profiles, test = st.sendMode !== 'live';
    var ids = it.recipients.map(function (i) { return P.id[i]; }), cap = test ? CHUNK_TEST : CHUNK_LIVE;
    var chunks = [];
    if (test) chunks.push(ids.slice(0, cap)); else for (var s = 0; s < ids.length; s += cap) chunks.push(ids.slice(s, s + cap));
    var tot = { sent: 0, failed: 0, requested: ids.length }, note = null, substituted = false, hardFail = null;
    function done(finalRes) {
      sendBusy = false; delete inflight[it.id];
      if (finalRes === 'retry') { setTimeout(sendNext, 5000); return; }
      var ww = world();
      if (!ww) return;
      MC.store.dispatch({ type: 'real/sent', payload: { ref: it.id, campaignId: it.campaignId, channel: it.channel, variantId: it.variantId,
        counts: tot, testOnly: substituted, note: note, error: hardFail } });
      sendNext();
    }
    if (!v || (it.channel !== 'email' && it.channel !== 'sms')) { hardFail = it.channel === 'push' ? 'Push isn’t connected yet.' : 'The message no longer exists.'; tot.failed = ids.length; return done(); }
    var content = contentOf(w, v), ci = 0;
    (function next() {
      if (ci >= chunks.length) return done();
      // The steward (or you) paused this send: the batches that have not gone stay in the outbox; resuming sends the rest (earlier batches replay as already sent).
      if (ci > 0 && MC.golive && MC.golive.isHeld(world(), it)) { sendBusy = false; delete inflight[it.id]; set({ outbox: world().real.outbox.length }); sendNext(); return; }
      var n = ci++;
      api().request('POST', '/api/send', { workspace: wsId, body: { channel: it.channel, messageRef: it.id, recipients: chunks[n], content: content, batchId: it.id + ':' + n } }).then(function (r) {
        if (r.ok && r.data) {
          var c = r.data.counts || {};
          tot.sent += c.sent || 0; tot.failed += c.failed || 0;
          if (r.data.substituted) substituted = true;
          if (r.data.note) note = r.data.note;
          return next();
        }
        if (r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 408 && r.status !== 401) {
          hardFail = (r.data && (r.data.message || r.data.error)) || r.error || 'The send was refused.';
          tot.failed += chunks.slice(n).reduce(function (a, b) { return a + b.length; }, 0);
          return done();
        }
        set({ error: r.error || 'Sending is waiting for the connection.' });
        done('retry');
      });
    })();
  }
  R.flushOutbox = sendNext;
  R.contentOf = contentOf;
  R.workspaceId = function () { return wsId; };

  /* ---- a test of one campaign, to the test addresses only (Lane S) ----
     "Send me a test of this campaign": the campaign's own message for the channel, posted to POST /api/send/test once per test address of that
     channel. Only while sending is in test mode. Nothing is logged: a test changes nothing in the workspace, and the server audits it. */
  R.sendTest = function (campaignId, channel) {
    var w = world(), c = w && w.campaigns && w.campaigns.byId[campaignId], ch = channel || 'email';
    if (!w || !w.meta.real || !wsId) return Promise.resolve({ ok: false, error: 'Open your own workspace to send a test.' });
    if (!c) return Promise.resolve({ ok: false, error: 'That campaign is gone.' });
    var vs = MC.catalog.variantsOf(w, c.id, ch).filter(function (v) { return v.status !== 'retired'; });
    if (!vs.length) return Promise.resolve({ ok: false, error: 'This campaign has no ' + (ch === 'sms' ? 'SMS' : 'email') + ' message yet.' });
    return api().request('GET', '/api/workspace', { workspace: wsId }).then(function (r) {
      if (!r.ok || !r.data) return { ok: false, error: (r && r.error) || 'Could not read your test addresses.' };
      var s = r.data.settings || {}, seeds = (s.seedList || []).filter(function (x) { return ch === 'sms' ? String(x).indexOf('@') < 0 : String(x).indexOf('@') >= 0; });
      if (s.sendMode === 'live') return { ok: false, error: 'Sending is live. Tests go to your test addresses only while sending is in test mode.' };
      if (!seeds.length) return { ok: false, error: 'Add a ' + (ch === 'sms' ? 'phone number' : 'test email address') + ' first.' };
      var content = contentOf(w, vs[0]), sent = 0, failed = 0, first = null;
      return seeds.reduce(function (p, to) {
        return p.then(function () {
          return api().request('POST', '/api/send/test', { workspace: wsId, body: { channel: ch, to: to, subject: content.subject ? '[Test] ' + content.subject : undefined, body: content.body } }).then(function (x) {
            if (x.ok && x.data && x.data.ok) sent++; else { failed++; if (!first) first = (x.data && (x.data.error || x.data.message)) || x.error || 'The send failed.'; }
          });
        });
      }, Promise.resolve()).then(function () { return { ok: sent > 0, sent: sent, failed: failed, to: seeds, error: sent ? null : first, note: failed ? first : null }; });
    });
  };

  /* ---- outcomes ---- */
  function cursorKey() { return 'cursor'; }
  function poll() {
    var w = world();
    if (!started || !w || !w.meta.real || st.conflict) return Promise.resolve();
    var since = (api().local && api().local(wsId, cursorKey())) || w.real.cursor;
    var acc = { orders: [], events: [], sendUpdates: [], cursor: since }, guard = 0;
    function next(sn) {
      return api().request('GET', '/api/outcomes', { workspace: wsId, query: sn ? { since: sn } : {} }).then(function (r) {
        if (!r.ok || !r.data) return;
        var d = r.data;
        if (!sn) { acc.cursor = d.cursor; return; }
        acc.orders = acc.orders.concat(d.orders || []); acc.events = acc.events.concat(d.events || []); acc.sendUpdates = acc.sendUpdates.concat(d.sendUpdates || []);
        acc.cursor = d.cursor;
        if (d.more && ++guard < 40) return next(d.cursor);
      });
    }
    return next(since).then(function () {
      var any = acc.orders.length + acc.events.length + acc.sendUpdates.length;
      if (any) {
        MC.store.dispatch({ type: 'real/ingest', payload: acc });
        if (api().local) api().local(wsId, cursorKey(), acc.cursor);
      } else if (acc.cursor && api().local) { api().local(wsId, cursorKey(), acc.cursor); world().real.cursor = acc.cursor; }
    }).then(refreshSettings, report).then(refreshFreshness, report);
  }
  R.poll = poll;
  // Source freshness for MC.dict.lineage: what each source last delivered. Read-only; not world state.
  function refreshFreshness() {
    return api().request('GET', '/api/summary', { workspace: wsId }).then(function (r) { if (r.ok && r.data && MC.dict && MC.dict.setFreshness) MC.dict.setFreshness(r.data, R.nowMs()); });
  }
  R.refreshFreshness = refreshFreshness;
  function refreshSettings() {
    return api().request('GET', '/api/workspace', { workspace: wsId }).then(function (r) {
      if (!r.ok || !r.data) return;
      var s = r.data.settings || r.data;
      set({ sendMode: s.sendMode === 'live' ? 'live' : 'test', seedCount: (s.seedList || []).length });
      var w = world();
      if (w && w.meta.real) w.meta = assign({}, w.meta, { real: assign({}, w.meta.real, { sendMode: st.sendMode, seedCount: st.seedCount }) });
    });
  }
  R.refreshSettings = refreshSettings;
  function onFocus() { if (started) { try { R.syncClock(); } catch (e) { report(e); } poll(); sendNext(); } }

  // Starts live operation on the already-initialised store (engine.bootReal calls it).
  R.start = function (opts) {
    opts = opts || {};
    defineActions();
    var w = world();
    wsId = opts.workspaceId; started = true; queue = []; nextSeq = (w.real.serverSeq || 0) + 1;
    set({ sendMode: w.meta.real.sendMode, seedCount: w.meta.real.seedCount || 0, queued: 0, error: null, conflict: false, ready: true,
      senders: (opts.snap && opts.snap.senders) || [] });
    wrapDispatch();
    MC.store.subscribe(function () { if (started) { sendNext(); } });
    if (!w.real.hasInit) { w.real.hasInit = true; MC.store.dispatch({ type: 'real/init', payload: { anchor: w.meta.real.anchorYmd, tz: w.meta.real.tz || null } }); }
    if (opts.timers !== false) {
      pollTimer = setInterval(poll, POLL_MS);
      try { window.addEventListener('focus', onFocus); } catch (e) { /* no window events */ }
      setTimeout(poll, 1500);
    }
    sendNext();
  };
  R.stop = function () {
    started = false; unwrapDispatch();
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    try { window.removeEventListener('focus', onFocus); } catch (e) { /* none */ }
  };

  defineActions();
})();
