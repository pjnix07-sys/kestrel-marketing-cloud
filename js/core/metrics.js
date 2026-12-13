/* Marketing Cloud - MC.metrics: the one definition of every shared quantity (docs/CONSISTENCY.md section 1).
   Every surface and agent reads these; select.js delegates to them so old callers agree. Pure, deterministic, memoized per world.

     campaign(w, cid)        -> { id, name, status, window:{fromDay,toDay}, revenue, direct, conversions, reactivations, cost, roas,
                                  sent, delivered, opens, clicks, unsubs, reached, byChannel:{ch:{revenue,cost,sends,...}},
                                  holdoutPct, holdoutLabel, definition }
                                revenue = orders by people enrolled in the campaign, enrolment to campaign end, credited last-touch
                                (within 7 days of a touch) to this campaign. `direct` = orders placed straight from its own clicks.
     mission(w, id)          -> { id, metric, value, target, by, forecast:{value,lo,hi}, lo, hi, band, pct, forecastPct, verdict:"on pace"/"behind"/"ahead"/"too early", text, campaignIds[],
                                  revenue, conversions, reactivations, cost, roas, sent, delivered, reached }
     lift(w, {campaignId|missionId|segmentId|blockId}) -> { ready, scope, metric, treated, control, liftPct (percent units), lo, hi,
                                  nTreated, nControl, holdoutPct:5, label:'5% held out', note }
                                Treated audience members against the universal holdout members of the same audience, revenue per
                                person over the campaign window, standardized to the holdout's propensity mix, 95% interval.
     load(w, scope?)         -> { days, cap, caps, people, distribution, overCap, atCap, rested, restedByChannel, status, text, byCampaign }
                                scope: { days?, campaignId? }. Rested people are never reported as "nobody over the cap".
     content(w, opts)        -> within-campaign contrast rows (opts.dim -> matrix; otherwise opts.by -> performance rows)
     messages(w, scope?)     -> { messages, channelVersions, variants, blocks, ids[] }  scope: undefined (library) | {campaignId} | {missionId}
     asks(w)                 -> { count, missionAsks[], proposals[], byMission:{id:n} } */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var M = MC.metrics = MC.metrics || {};

  var HOLDOUT_PCT = 5, Z95 = 1.96, QSTRATA = 5;
  M.HOLDOUT_PCT = HOLDOUT_PCT;
  M.HOLDOUT_LABEL = '5% held out';   // the default; use M.holdoutLabel(w) where the workspace may have changed the holdout (measure/set)
  M.DEFINITIONS = {
    revenue: 'Orders by people enrolled in the campaign, from enrolment to the campaign end, credited last-touch to the campaign within 7 days of a message or ad.',
    lift: 'Revenue per person for people the campaign messaged, against the 5% of the same audience held out from every message (same period, same kind of people), with a 95% range.'
  };

  /* ---------------- helpers ---------------- */
  var caches = {};
  function memo(name, deps, key, compute) {
    var c = caches[name] || (caches[name] = { keys: [], map: {} }), e = c.map[key];
    if (e && same(e.deps, deps)) return e.value;
    var v = compute();
    if (!e) { c.keys.push(key); if (c.keys.length > 96) delete c.map[c.keys.shift()]; }
    c.map[key] = { deps: deps, value: v };
    return v;
  }
  function same(a, b) { if (a.length !== b.length) return false; for (var i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false; return true; }
  M._clear = function () { caches = {}; };
  function F() { return MC.F; }
  function rv(w, k) { return w.rev ? w.rev[k] : 0; }
  function today(w) { return Math.floor(w.meta.tick / 24); }
  function entry(w, d) { var i = d - MC.time.DAY0; return (i >= 0 && w.metrics && w.metrics.days) ? w.metrics.days[i] : undefined; }
  function camp(w, id) { return w.campaigns && w.campaigns.byId[id]; }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function key(o) { return o === undefined || o === null ? '' : (typeof o === 'string' ? o : MC.util.canon(o)); }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  M.holdoutLabel = function (w) { var p = holdoutPct(w); return (Math.round(p * 10) / 10) + '% held out'; };
  function holdoutPct(w) { return (w.meta && typeof w.meta.universalHoldoutPct === 'number') ? w.meta.universalHoldoutPct : HOLDOUT_PCT; }

  /* ---------------- campaign ---------------- */
  // Attributed (last-touch) revenue per day through the campaign's last day. Used by select.js for every revenue number.
  M.attributed = function (w, cid) {
    var c = camp(w, cid);
    if (!c || !w.metrics) return null;
    return memo('attributed', [w, rv(w, 'metrics'), c, w.meta.tick], cid, function () {
      var D0 = MC.time.DAY0, t = today(w);
      var from = Math.max(D0, Math.floor(c.startTick / 24)), last = Math.floor((c.endTick - 1) / 24), to = Math.min(t, last);
      var out = { fromDay: from, toDay: to, byDay: {}, total: 0, byChannel: {} };
      for (var d = from; d <= to; d++) {
        var e = entry(w, d), cd = e && e.c && e.c[cid], a = cd && cd.attrLast;
        if (!a) continue;
        var s = 0;
        sortedKeys(a).forEach(function (ch) { s += a[ch]; out.byChannel[ch] = (out.byChannel[ch] || 0) + a[ch]; });
        out.byDay[d] = s; out.total += s;
      }
      return out;
    });
  };

  // Unique people reached: anyone with a delivery still on their touch ring, an open or a click on record, or an order from it.
  function reachedOf(w, cid) {
    return memo('reached', [w, rv(w, 'enroll'), rv(w, 'profiles'), rv(w, 'metrics'), w.meta.tick], cid, function () {
      var E = w.enroll && w.enroll[cid], P = w.profiles, all = w.campaigns.all || w.campaigns.order, ai = all.indexOf(cid), n = 0;
      if (!E || !P) return 0;
      var uh = MC.sim && MC.sim.universalHoldoutBits ? MC.sim.universalHoldoutBits(w) : null;
      var c = camp(w, cid), done = !!c && c.status === 'completed', owned = c ? c.channels.filter(function (x) { return MC.CH.OWNED.indexOf(x) >= 0; }) : [];
      for (var i = 0; i < E.step.length; i++) {
        if (E.step[i] === -1 || (uh && uh[i])) continue;
        var hit = (E.flags[i] & 3) !== 0 || E.rev[i] > 0;
        if (!hit && P.touchC && ai >= 0) for (var j = 0; j < 8; j++) if (P.touchC[i * 8 + j] === ai) { hit = true; break; }
        // A finished campaign's touches have scrolled off the ring: everyone it could message (consented, not opted out) was reached.
        if (!hit && done) for (var q = 0; q < owned.length; q++) { var b = MC.CH.BIT ? MC.CH.BIT[owned[q]] : 0; if (b && (P.consent[i] & b) && !(P.unsub[i] & b)) { hit = true; break; } }
        if (hit) n++;
      }
      return n;
    });
  }

  function missionOfCampaign(w, cid) {
    var s = w.missions;
    if (!s || !s.order) return null;
    for (var k = 0; k < s.order.length; k++) {
      var m = s.byId[s.order[k]];
      if (m && (m.artifacts || []).some(function (a) { return a.kind === 'campaign' && a.id === cid; })) return { id: m.id, title: m.title };
    }
    return null;
  }

  M.campaign = function (w, cid) {
    var c = camp(w, cid);
    if (!c) return null;
    return memo('campaign', [w, rv(w, 'metrics'), rv(w, 'enroll'), c, w.missions, w.meta.tick], cid, function () {
      var f = F(), tot = new Float64Array(f.LEN), ch = {}, days = w.metrics.days;
      for (var i = 0; i < days.length; i++) {
        var cd = days[i].c && days[i].c[cid];
        if (!cd) continue;
        for (var k = 0; k < f.LEN; k++) tot[k] += cd.tot ? cd.tot[k] : 0;
        sortedKeys(cd.ch).forEach(function (x) { var a = ch[x] || (ch[x] = new Float64Array(f.LEN)); for (var q = 0; q < f.LEN; q++) a[q] += cd.ch[x][q]; });
      }
      var at = M.attributed(w, cid), byCh = {};
      c.channels.forEach(function (x) {
        var a = ch[x] || new Float64Array(f.LEN), paid = MC.CH.PAID.indexOf(x) >= 0;
        byCh[x] = { revenue: at.byChannel[x] || 0, direct: a[f.REV], conversions: a[f.CONV], cost: a[f.COST], sends: a[f.SENT], delivered: a[f.DELIV], opens: a[f.OPEN], clicks: a[f.CLICK], impressions: a[f.IMPR], paid: paid };
      });
      sortedKeys(at.byChannel).forEach(function (x) { if (!byCh[x]) byCh[x] = { revenue: at.byChannel[x], direct: 0, conversions: 0, cost: 0, sends: 0, delivered: 0, opens: 0, clicks: 0, impressions: 0, paid: MC.CH.PAID.indexOf(x) >= 0 }; });
      var cost = tot[f.COST];
      return {
        id: cid, name: c.name, status: c.status, mission: missionOfCampaign(w, cid), window: { fromDay: at.fromDay, toDay: at.toDay },
        revenue: at.total, direct: tot[f.REV], conversions: tot[f.CONV], reactivations: tot[f.REACT], cost: cost, roas: cost > 0 ? at.total / cost : null,
        sent: tot[f.SENT], delivered: tot[f.DELIV], opens: tot[f.OPEN], clicks: tot[f.CLICK], unsubs: tot[f.UNSUB], impressions: tot[f.IMPR],
        reached: reachedOf(w, cid), byChannel: byCh, holdoutPct: holdoutPct(w), holdoutLabel: M.holdoutLabel(w), definition: M.DEFINITIONS.revenue
      };
    });
  };

  /* ---------------- lift ---------------- */
  function strataFor(w, cid, out) {
    var E = w.enroll && w.enroll[cid], P = w.profiles, uh = MC.sim && MC.sim.universalHoldoutBits ? MC.sim.universalHoldoutBits(w) : null;
    if (!E || !E.step || !uh) return;
    // Revenue per person over the campaign window. Campaigns finished before the ledger existed only have their own-click revenue.
    var useAll = false, i;
    for (i = 0; i < E.step.length; i++) if (E.step[i] !== -1 && E.all && E.all[i] > 0) { useAll = true; break; }
    var R = useAll ? E.all : E.rev, people = [];
    for (i = 0; i < E.step.length; i++) {
      // Members the campaign's own test already routes elsewhere (per-campaign control) are excluded from both sides.
      if (E.step[i] === -1 || E.ctl[i]) continue;
      people.push(i);
    }
    // Strata by what each person had spent before the campaign (lifetime spend minus what they spent during the window, so it is
    // untouched by the campaign itself), so the small holdout is compared with people of the same buying history. Propensity scores
    // are not used: they are rescored daily from engagement the campaign itself changes.
    var pre = function (p) { return useAll ? P.spend[p] - E.all[p] : P.spend[p]; };
    var order = people.slice().sort(function (a, b) { var d = pre(a) - pre(b); return d !== 0 ? d : a - b; });
    var Q = QSTRATA, st = [];
    for (var q = 0; q < Q; q++) st.push({ n: [0, 0], s: [0, 0], q: [0, 0], b: [0, 0] });
    for (var k = 0; k < order.length; k++) {
      var p = order[k], g = uh[p] ? 1 : 0, r = R[p], s = st[Math.min(Q - 1, Math.floor(k * Q / order.length))];
      s.n[g]++; s.s[g] += r; s.q[g] += r * r; if (r > 0) s.b[g]++;
    }
    st.forEach(function (s) { out.strata.push(s); });
    out.metric = useAll ? 'revenue per person' : 'campaign revenue per person';
    out.campaigns++;
  }

  function liftFromStrata(S, out) {
    var nC = 0, nT = 0, buyC = 0, buyT = 0, use = [];
    S.strata.forEach(function (s) { nT += s.n[0]; nC += s.n[1]; buyT += s.b[0]; buyC += s.b[1]; if (s.n[0] >= 2 && s.n[1] >= 2) use.push(s); });
    out.nTreated = nT; out.nControl = nC;
    if (nC < 30) { out.note = 'Only ' + nC + ' people in this audience are held out from all messages so far. Lift shows once there are 30.'; return out; }
    if (nT < 30 || !use.length) { out.note = 'Not enough people have been messaged yet.'; return out; }
    var wsum = 0, mT = 0, mC = 0, vT = 0, vC = 0;
    use.forEach(function (s) { wsum += s.n[1]; });
    use.forEach(function (s) {
      var wt = s.n[1] / wsum, m0 = s.s[0] / s.n[0], m1 = s.s[1] / s.n[1];
      var v0 = Math.max(0, (s.q[0] - s.n[0] * m0 * m0) / (s.n[0] - 1)), v1 = Math.max(0, (s.q[1] - s.n[1] * m1 * m1) / (s.n[1] - 1));
      mT += wt * m0; mC += wt * m1; vT += wt * wt * v0 / s.n[0]; vC += wt * wt * v1 / s.n[1];
    });
    out.treated = mT; out.control = mC;
    if (buyC < 3 || buyT < 3 || !(mC > 0)) { out.note = 'Only ' + buyC + (buyC === 1 ? ' held-out person has' : ' held-out people have') + ' bought so far. Lift needs at least 3.'; return out; }
    var lr = Math.log(mT > 0 ? mT / mC : 1e-9), se = Math.sqrt(vT / (mT * mT || 1) + vC / (mC * mC));
    out.liftPct = (mT / mC - 1) * 100;
    out.lo = (mT > 0 ? Math.exp(lr - Z95 * se) - 1 : -1) * 100;
    out.hi = (mT > 0 ? Math.exp(lr + Z95 * se) - 1 : -1) * 100;
    out.ready = true;
    out.note = out.lo > 0 ? 'Clearly above the held-out group.' : (out.hi < 0 ? 'Clearly below the held-out group.' : 'Too close to call: the range includes no lift.');
    return out;
  }

  function campaignIdsOf(w, scope) {
    if (scope.campaignId) return camp(w, scope.campaignId) ? [scope.campaignId] : [];
    if (scope.missionId) {
      var m = w.missions && w.missions.byId[scope.missionId];
      return m ? (m.artifacts || []).filter(function (a) { return a.kind === 'campaign' && camp(w, a.id); }).map(function (a) { return a.id; }) : [];
    }
    if (scope.segmentId) return w.campaigns.order.filter(function (id) { var c = camp(w, id); return c && (c.segmentId === scope.segmentId || (c.include || []).indexOf(scope.segmentId) >= 0); });
    return [];
  }

  M.lift = function (w, scope) {
    scope = scope || {};
    if (scope.blockId) return blockLift(w, scope);
    return memo('lift', [w, rv(w, 'enroll'), rv(w, 'metrics'), w.missions, w.meta.tick], key(scope), function () {
      var ids = campaignIdsOf(w, scope);
      var out = { ready: false, scope: scope, metric: 'revenue per person', treated: null, control: null, liftPct: null, lo: null, hi: null, nTreated: 0, nControl: 0,
        holdoutPct: holdoutPct(w), label: M.holdoutLabel(w), definition: M.DEFINITIONS.lift, note: '' };
      var live = ids.filter(function (id) { var E = w.enroll && w.enroll[id]; return E && E.step; });
      if (!live.length) {
        var c0 = ids[0] && camp(w, ids[0]);
        out.note = c0 && (c0.status === 'draft' || c0.status === 'scheduled') ? 'Starts when the campaign goes live.' : 'No results yet.';
        return out;
      }
      var S = { strata: [], metric: out.metric, campaigns: 0 };
      live.forEach(function (id) { strataFor(w, id, S); });
      out.metric = S.metric;
      return liftFromStrata(S, out);
    });
  };

  // A block's lift is its within-campaign contrast on content (see select.js contentPerformance), in percent units.
  function blockLift(w, scope) {
    var rows = MC.select.contentPerformance(w, { by: 'block' }), r = null;
    for (var i = 0; i < rows.length; i++) if (rows[i].key === scope.blockId) { r = rows[i]; break; }
    var out = { ready: false, scope: scope, metric: 'engagement against other content in the same campaigns', treated: null, control: null, liftPct: null, lo: null, hi: null,
      nTreated: r ? r.delivered : 0, nControl: 0, note: r ? (r.reason || '') : 'Not sent yet.' };
    if (r && r.lift && r.enough) { out.ready = true; out.liftPct = r.lift.value * 100; out.lo = r.lift.lo * 100; out.hi = r.lift.hi * 100; out.note = ''; }
    return out;
  }

  /* ---------------- credited vs incremental ---------------- */
  // Credited revenue is last-touch (M.DEFINITIONS.revenue). Incremental is what the holdout comparison says the campaign added:
  // credited revenue scaled by the share of treated revenue that exceeds the held-out rate, L / (1 + L) for lift L, with the lift's own range.
  M.DEFINITIONS.reconcile = 'Credited is every order last-touch attributed to the campaign. Incremental is the part the 5% holdout says would not have happened anyway: credited revenue times lift / (1 + lift), using the lift range.';
  function incr(credited, l) { return l <= -1 ? -credited : credited * (l / (1 + l)); }
  function reconcileFrom(credited, lift, name) {
    var HL = (lift && lift.label) || M.HOLDOUT_LABEL;   // the world's holdout label, set by M.lift
    var out = { credited: credited, ready: !!(lift && lift.ready), liftPct: null, lo: null, hi: null, incremental: null, incrementalLo: null, incrementalHi: null,
      verdict: 'too close to call', band: 'unclear', text: '', definition: M.DEFINITIONS.reconcile, label: HL };
    var nm = name ? name + ' ' : '';
    if (!out.ready) { out.verdict = 'not enough data'; out.band = 'early'; out.text = nm + 'is credited ' + MC.fmt.money(credited, { compact: true }) + '; the holdout comparison needs more data before it can confirm that.'; return out; }
    out.liftPct = lift.liftPct; out.lo = lift.lo; out.hi = lift.hi;
    out.incremental = incr(credited, lift.liftPct / 100); out.incrementalLo = incr(credited, lift.lo / 100); out.incrementalHi = incr(credited, lift.hi / 100);
    var cr = MC.fmt.money(credited, { compact: true }), sg = function (x) { return (x > 0 ? '+' : (x < 0 ? '\u2212' : '')) + Math.abs(Math.round(x)) + '%'; };
    if (lift.hi < 0) {
      out.verdict = 'credited looks too high'; out.band = 'over';
      out.text = nm + 'is credited ' + cr + ', but people who were messaged bought ' + Math.abs(Math.round(lift.liftPct)) + '% less than the ' + HL + ' group (range ' + sg(lift.lo) + ' to ' + sg(lift.hi) + '), so the credited figure likely overstates what the campaign added.';
    } else if (lift.lo > 0) {
      out.verdict = 'agrees'; out.band = 'agrees';
      out.text = nm + 'is credited ' + cr + ' and the holdout agrees: ' + sg(lift.liftPct) + ' against the ' + HL + ' group (range ' + sg(lift.lo) + ' to ' + sg(lift.hi) + '), about ' + MC.fmt.money(out.incremental, { compact: true }) + ' of it added by the campaign.';
    } else {
      out.verdict = 'too close to call'; out.band = 'unclear';
      out.text = nm + 'is credited ' + cr + ', but against the ' + HL + ' group it is ' + sg(lift.liftPct) + ' (range ' + sg(lift.lo) + ' to ' + sg(lift.hi) + '), too close to call whether it added revenue.';
    }
    return out;
  }
  // scope: {campaignId} or {missionId}
  M.reconcile = function (w, scope) {
    scope = scope || {};
    var credited = 0, name = '';
    if (scope.missionId) { var m = M.mission(w, scope.missionId); if (!m) return null; credited = m.revenue; }
    else { var c = M.campaign(w, scope.campaignId); if (!c) return null; credited = c.revenue; name = c.name; }
    return reconcileFrom(credited, M.lift(w, scope), name);
  };
  M.reconcileFrom = reconcileFrom;

  /* ---------------- channel return ranking ---------------- */
  // A channel's return on spend is only ranked once it has real spend and enough orders behind it; below either floor a few
  // cheap orders produce ratios like 173x that say nothing about where to put budget.
  M.ROAS_MIN_SPEND = 100;
  M.ROAS_MIN_CONVERSIONS = 30;
  M.DEFINITIONS.roasFloor = 'Return on spend is ranked only for channels with at least $100 of spend and 30 conversions in the range; smaller channels show "too little spend to rank".';
  // rows: channelCompare rows ({ch, cost, conv, roas, ...}). Returns { ranked (best first), unranked, best, floor }.
  M.rankChannels = function (rows) {
    var ranked = [], unranked = [];
    (rows || []).forEach(function (r) {
      var ok = isNum(r.roas) && r.cost >= M.ROAS_MIN_SPEND && r.conv >= M.ROAS_MIN_CONVERSIONS;
      if (ok) ranked.push(r); else unranked.push(r);
    });
    ranked.sort(function (a, b) { return (b.roas - a.roas) || (a.ch < b.ch ? -1 : 1); });
    return { ranked: ranked, unranked: unranked, best: ranked[0] || null,
      floor: { spend: M.ROAS_MIN_SPEND, conversions: M.ROAS_MIN_CONVERSIONS }, definition: M.DEFINITIONS.roasFloor };
  };

  /* ---------------- mission ---------------- */
  function r1(metric, x) { return metric === 'revenue' ? Math.round(x) : Math.round(x * 10) / 10; }
  M.mission = function (w, id) {
    var m = w.missions && w.missions.byId[id];
    if (!m) return null;
    return memo('mission', [w, rv(w, 'metrics'), rv(w, 'enroll'), m, w.meta.tick], id, function () {
      var o = m.objective, t = w.meta.tick;
      var cids = (m.artifacts || []).filter(function (a) { return a.kind === 'campaign' && camp(w, a.id); }).map(function (a) { return a.id; });
      var tot = { revenue: 0, direct: 0, conversions: 0, reactivations: 0, cost: 0, sent: 0, delivered: 0, reached: 0, unsubs: 0 };
      var rows = cids.map(function (cid) {
        var x = M.campaign(w, cid);
        Object.keys(tot).forEach(function (k) { tot[k] += x[k] || 0; });
        return x;
      });
      var pr = null;
      try { pr = MC.missions && typeof MC.missions.progressOf === 'function' ? MC.missions.progressOf(w, m, t) : null; } catch (e) { pr = null; }
      var value = { revenue: tot.revenue, reactivations: tot.reactivations, orders: tot.conversions, signups: tot.conversions }[o.metric];
      if (value === undefined || !rows.length) value = pr ? pr.value : (m.progress ? m.progress.value : 0);
      if (o.metric === 'unsubs' && pr) value = pr.value;
      // The forecast keeps the engine's projection of what is still to come and adds it to the canonical value.
      var rest = pr ? Math.max(0, pr.forecast - pr.value) : 0, spreadLo = pr ? pr.lo - pr.value : 0, spreadHi = pr ? pr.hi - pr.value : 0;
      var forecast = value + rest, lo = value + spreadLo, hi = value + spreadHi;
      lo = Math.min(lo, forecast); hi = Math.max(hi, forecast);   // the engine's stored band can lag the canonical value; the range always holds the forecast
      var target = o.target, pace = target > 0 ? forecast / target : 0, band = pr ? pr.band : 'early';
      if (band !== 'early') {
        if (o.direction === 'atMost') band = forecast <= target * 0.9 ? 'ahead' : (forecast <= target ? 'on' : 'behind');
        else band = pace >= 1.05 ? 'ahead' : (pace >= 0.95 ? 'on' : 'behind');
      }
      // Past the deadline the forecast is the result: say met or missed, not a pace.
      var ended = pr && pr.daysLeft === 0 && isNum(o.by) && MC.time && MC.time.dayOf && MC.time.dayOf(t) > o.by;
      if (ended) { forecast = value; lo = value; hi = value; band = (o.direction === 'atMost' ? value <= target : value >= target) ? 'met' : 'missed'; }
      value = r1(o.metric, value); forecast = r1(o.metric, forecast); lo = r1(o.metric, lo); hi = r1(o.metric, hi);
      var fm = function (x) { return o.metric === 'revenue' ? MC.fmt.money(x, { compact: true }) : MC.fmt.num(Math.round(x)); };
      var byTxt = MC.time && MC.time.dayLabel && isNum(o.by) ? MC.time.dayLabel(o.by) : '';
      var text = (band === 'met' || band === 'missed') ? ('Ended' + (byTxt ? ' ' + byTxt : '') + ': ' + fm(value) + ' of ' + fm(target) + (band === 'met' ? ', goal met.' : ', ' + fm(Math.abs(target - value)) + (o.direction === 'atMost' ? ' over the limit.' : ' short.')))
        : (band === 'early' || !(forecast > 0)) ? '' :
        ({ ahead: 'Ahead of pace: heading for ', on: 'On pace for ', behind: 'Behind pace: heading for ' }[band] || 'Heading for ') +
        fm(forecast) + ' of ' + fm(target) + (fm(lo) === fm(hi) ? '' : ' (' + fm(lo) + ' to ' + fm(hi) + ')') + (byTxt ? ' by ' + byTxt : '') + '.';
      var verdict = { early: 'too early', on: 'on pace', behind: 'behind', ahead: 'ahead', met: 'met', missed: 'missed' }[band] || 'too early';
      return {
        id: id, metric: o.metric, direction: o.direction || 'atLeast', value: value, target: target, by: o.by, forecast: { value: forecast, lo: lo, hi: hi }, lo: lo, hi: hi, band: band,
        pct: target > 0 ? value / target : 0, forecastPct: target > 0 ? forecast / target : 0, verdict: verdict, text: text,
        daysLeft: pr ? pr.daysLeft : null, campaignIds: cids, campaigns: rows,
        revenue: tot.revenue, conversions: tot.conversions, reactivations: tot.reactivations, cost: tot.cost, roas: tot.cost > 0 ? tot.revenue / tot.cost : null,
        sent: tot.sent, delivered: tot.delivered, reached: tot.reached
      };
    });
  };

  /* ---------------- people behind a number (Phase 6 M1: per-person ledger, js/core/ledger.js) ---------------- */
  // scope { campaignId, kind: delivered|opened|clicked|ordered|enrolled|exited, channel?, variantId? } -> { n, idx[], complete }. Mask whatever you show.
  M.people = function (w, scope) { return MC.ledger && MC.ledger.people ? MC.ledger.people(w, scope || {}) : { n: 0, idx: [], complete: false }; };

  /* ---------------- message load ---------------- */
  M.load = function (w, scope) {
    scope = scope || {};
    var days = Math.max(1, Math.min(7, Math.round(scope.days > 0 ? scope.days : 7)));
    return memo('load', [w, w.meta.tick, w.guardrails, rv(w, 'profiles'), rv(w, 'enroll'), rv(w, 'metrics')], days + '|' + (scope.campaignId || ''), function () {
      var P = w.profiles, t = today(w), tick = w.meta.tick, g = w.guardrails || {}, fc = g.freqCap || { email: 4, sms: 2, push: 5 };
      var caps = { email: fc.email || 4, sms: fc.sms || 2, push: fc.push || 5 }, chs = ['email', 'sms', 'push'];
      var E = scope.campaignId ? (w.enroll && w.enroll[scope.campaignId]) : null;
      var slots = [];
      for (var q = 0; q < days; q++) slots.push((((t - q) % 7) + 7) % 7);
      var counts = {}, over = 0, atCap = 0, rested = 0, people = 0, restedBy = { email: 0, sms: 0, push: 0 };
      for (var i = 0; i < P.n; i++) {
        if (scope.campaignId && (!E || E.step[i] === -1)) continue;
        people++;
        var tot = 0, isOver = false, isAt = false, isRest = false;
        for (var ci = 0; ci < 3; ci++) {
          var s = 0;
          for (var j = 0; j < slots.length; j++) s += P.sent7[i * 21 + ci * 7 + slots[j]];
          tot += s;
          if (s > caps[chs[ci]]) isOver = true; else if (s >= caps[chs[ci]]) isAt = true;
          if (P.supUntil[i * 3 + ci] > tick) { isRest = true; restedBy[chs[ci]]++; }
        }
        counts[tot] = (counts[tot] || 0) + 1;
        if (isOver) over++; else if (isAt) atCap++;
        if (isRest) rested++;
      }
      var dist = Object.keys(counts).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return { sends: k, profiles: counts[k] }; });
      var by = {}, f = F();
      for (var d = Math.max(MC.time.DAY0, t - days + 1); d <= t; d++) {
        var e = entry(w, d);
        if (!e || !e.c) continue;
        w.campaigns.order.forEach(function (cid) {
          var cd = e.c[cid];
          if (!cd || !cd.ch) return;
          MC.CH.OWNED.forEach(function (ch) { if (cd.ch[ch]) by[cid] = (by[cid] || 0) + cd.ch[ch][f.SENT]; });
        });
      }
      var status = over > 0 ? 'over' : (rested > 0 ? 'resting' : 'clear');
      var np = function (n) { return MC.fmt.num(n) + (n === 1 ? ' person' : ' people'); };
      var text = status === 'over' ? np(over) + (over === 1 ? ' is' : ' are') + ' over the cap.'
        : (status === 'resting' ? np(rested) + (rested === 1 ? ' is' : ' are') + ' resting from messages so nobody reaches the cap' + (atCap > 0 ? '; ' + MC.fmt.num(atCap) + ' are at it' : '') + '.'
          : 'Nobody is over the cap and nobody is resting.');
      return { days: days, cap: caps.email, caps: caps, people: people, distribution: dist, overCap: over, atCap: atCap, rested: rested, restedByChannel: restedBy,
        status: status, text: text, byCampaign: by, scope: scope.campaignId ? { campaignId: scope.campaignId } : null };
    });
  };

  /* ---------------- content ---------------- */
  M.content = function (w, opts) {
    opts = opts || {};
    var S = MC.select;
    if (opts.dim) return S.contentMatrix(w, opts);
    return S.contentPerformance(w, opts);
  };

  /* ---------------- messages ---------------- */
  // A message is one piece of content: the same message published to three channels is one message and three channel versions.
  function msgKey(v) { return v.messageId || (v.campaignId + '|' + (v.name || v.id)); }
  M.messages = function (w, scope) {
    scope = scope || {};
    return memo('messages', [w, w.content, w.variants, w.campaigns, w.missions], key(scope), function () {
      var K = MC.content, vs = w.variants ? sortedKeys(w.variants.byId).map(function (id) { return w.variants.byId[id]; }) : [];
      var out = { messages: 0, channelVersions: 0, variants: 0, blocks: 0, ids: [] };
      if (!scope.campaignId && !scope.missionId) {
        var all = K ? K.messages(w) : [];
        out.messages = all.length; out.ids = all.map(function (m) { return m.id; });
        out.blocks = K ? K.blocks(w).length : 0;
        var cv = {};
        vs.forEach(function (v) { if (v.status !== 'retired') cv[msgKey(v) + '|' + v.channel] = 1; });
        out.channelVersions = Object.keys(cv).length; out.variants = vs.length;
        return out;
      }
      var cids = scope.campaignId ? [scope.campaignId] : campaignIdsOf(w, scope), set = {}, mids = {}, cvs = {}, blocks = {};
      cids.forEach(function (c) { set[c] = 1; });
      var m = scope.missionId && w.missions && w.missions.byId[scope.missionId];
      var extra = m ? (m.artifacts || []).filter(function (a) { return a.kind === 'message'; }).map(function (a) { return a.id; }) : [];
      vs.forEach(function (v) {
        if (!set[v.campaignId]) return;
        out.variants++;
        if (v.status === 'retired') return;
        var k = msgKey(v); mids[k] = v.messageId || null; cvs[k + '|' + v.channel] = 1;
        (v.blocks || []).forEach(function (b) { blocks[b.id] = 1; });
      });
      extra.forEach(function (id) { if (!mids[id] && K && K.message(w, id)) mids[id] = id; });
      out.ids = sortedKeys(mids); out.messages = out.ids.length; out.channelVersions = Object.keys(cvs).length; out.blocks = Object.keys(blocks).length;
      return out;
    });
  };

  /* ---------------- audience: one size, one reachable (Round 5: the same people, the same number on every page) ---------------- */
  // size = how many people match the audience right now (the live members, the same bits every send uses); reachable = of those, how many can
  // be messaged on `channel` (consent given, not unsubscribed). channel 'any' = at least one of email, SMS or push. Pages must say which they show.
  M.DEFINITIONS.audience = 'Size is how many people match the audience today. Reachable is how many of them agreed to get messages on a channel and have not unsubscribed from it; "any channel" counts people reachable on at least one of email, SMS or push.';
  var CH_WORD = { email: 'by email', sms: 'by SMS', push: 'by push', any: 'on any channel' };
  M.audience = function (w, segmentId, opts) {
    var ch = (opts && opts.channel) || 'any', seg = w.segments && w.segments.byId[segmentId], P = w.profiles, B = MC.CH && MC.CH.BIT;
    if (!seg || !P || !B || !MC.segments || !MC.segments.members) return null;
    if (ch !== 'any' && !B[ch]) ch = 'any';
    var key = segmentId + '|' + ch + '|' + seg.ver + '|' + P.n + '|' + (w.meta ? w.meta.tick : 0) + '|' + rv(w, 'segCounts');
    return memo('audience', [w, seg, P], key, function () {
      var bits = MC.segments.members(w, segmentId);
      if (!bits) return null;
      var mask = ch === 'any' ? (B.email | B.sms | B.push) : B[ch], size = 0, reach = 0;
      for (var i = 0; i < P.n; i++) if (bits[i]) { size++; if ((P.consent[i] & mask & ~P.unsub[i]) !== 0) reach++; }
      return { id: segmentId, name: seg.name, size: size, reachable: reach, channel: ch, share: size > 0 ? reach / size : 0,
        text: MC.fmt.num(size) + (size === 1 ? ' person, ' : ' people, ') + MC.fmt.num(reach) + ' reachable ' + CH_WORD[ch], definition: M.DEFINITIONS.audience };
    });
  };

  /* ---------------- history lines that carry a count: read it live (Round 6) ---------------- */
  // A beat in a goal's history such as "Found the lapsed hikers: 743 on Dec 5" is stored text, and the audience moves. The beat also carries
  // live = {k:'aud', sid, ch, label}; every reader that shows history calls M.beatText(w, beat), which re-reads the figure with M.audience so the
  // line says "685 today". The stored text states its date, so a reader that does not resolve it is still never wrong.
  M.audienceFound = function (label, size, reach, ch, when) {
    ch = ch && CH_WORD[ch] ? ch : 'any';
    return 'Found the ' + label + ': ' + MC.fmt.num(size) + ' ' + when + '; ' + MC.fmt.num(reach) + ' (' + MC.fmt.pct(size > 0 ? reach / size : 0, 0) + ') can be reached ' + CH_WORD[ch] + '.';
  };
  M.beatText = function (w, b) {
    var l = b && b.live;
    if (l && l.k === 'wave' && w) {   // "Wave 1 is ...": the campaign as it stands now (budget and end date move when a goal is extended or re-planned)
      var c = w.campaigns && w.campaigns.byId[l.sid], L = MC.lead;
      if (!c || !L || !L.dayShort) return b.text;
      var chs = (c.channels || []).map(function (ch) { return ch === 'sms' ? 'SMS' : (MC.CH.LABEL[ch] || ch).toLowerCase(); }), pc = { pct15: 15, pct25: 25 }[c.offer] || 0;
      return (l.label || 'The campaign') + ' is “' + c.name + '”: ' + (chs.length <= 1 ? chs.join('') : chs.slice(0, -1).join(', ') + ' and ' + chs[chs.length - 1]) + (pc ? ', ' + pc + '% off' : '') + ', ' +
        MC.fmt.money(c.budget.total) + ', running through ' + L.dayShort(Math.floor((c.endTick - 1) / 24)) + '.';
    }
    if (!l || l.k !== 'aud' || !w) return b ? b.text : '';
    var a = null;
    try { a = M.audience(w, l.sid, { channel: l.ch }); } catch (e) { a = null; }
    return a ? M.audienceFound(l.label, a.size, a.reachable, l.ch, 'today') + (l.tail ? ' ' + l.tail : '') : b.text;
  };

  /* ---------------- revenue: earned vs credited ---------------- */
  // earned = every order placed in the window; credited = the orders attributed (last-touch, 7 days) to a campaign, so it can never exceed earned.
  // The goals' share is credited to the campaigns that goals run. This month by default (Home, Results and the chart all read it).
  M.DEFINITIONS.earned = 'Earned is every order placed this month, from any source. Credited is the part of it attributed to a campaign (last message or ad in the 7 days before the order), so credited is never more than earned.';
  M.revenue = function (w, opts) {
    var t = today(w), mo = MC.time.monthOf(t), from = Math.max(MC.time.DAY0, (opts && opts.fromDay) || mo.fromDay), to = Math.min(t, (opts && opts.toDay) || t);
    return memo('revenue', [w, rv(w, 'metrics'), rv(w, 'enroll'), w.missions, w.meta.tick], from + '|' + to, function () {
      var earned = 0, credited = 0, goals = 0, goalCids = {}, f = F();
      for (var d = from; d <= to; d++) { var e = entry(w, d); if (e && e.tot) earned += e.tot[f.REV]; }
      var ms = w.missions;
      if (ms && ms.order) ms.order.forEach(function (id) {
        var m = ms.byId[id];
        if (!m || m.status === 'stopped') return;
        (m.artifacts || []).forEach(function (a) { if (a.kind === 'campaign') goalCids[a.id] = 1; });
      });
      sortedKeys(w.campaigns.byId).forEach(function (cid) {
        var at = M.attributed(w, cid), s = 0;
        if (!at) return;
        for (var d2 = from; d2 <= to; d2++) s += at.byDay[d2] || 0;
        credited += s; if (goalCids[cid]) goals += s;
      });
      credited = Math.min(credited, earned); goals = Math.min(goals, credited);
      return { fromDay: from, toDay: to, earned: earned, credited: credited, goals: goals, definition: M.DEFINITIONS.earned };
    });
  };

  /* ---------------- always-on program health (Round 7/8) ---------------- */
  // A program has no finish line, so its seed target is not a promise: health is this month so far against the same days last month.
  // "first month running" only when the program began this month; a quiet previous month reads "none last month" (or "only N last month").
  var PROG_METRIC = { revenue: 'revenue', conversions: 'conversions', engagement: 'clicks', reactivation: 'react', launch: 'conversions' };
  var PROG_NOUN = { revenue: ['in revenue', 'in revenue'], conversions: ['order', 'orders'], engagement: ['click', 'clicks'], reactivation: ['win-back', 'win-backs'], launch: ['order', 'orders'] };
  M.programCompare = function (now, before, startedThisMonth) {
    if (startedThisMonth) return 'first month running';
    if (!isNum(before)) return '';
    if (before < 3) return before < 0.5 ? 'none last month' : 'only ' + MC.fmt.num(Math.round(before)) + ' last month';
    return now > before * 1.15 ? 'up on last month' : now < before * 0.85 ? 'down on last month' : 'about the same as last month';
  };
  M.programHealth = function (w, c) {
    if (!c || !c.program || !c.goal || c.goal.userSet) return null;
    var T = MC.time, sel = MC.select, t = w && w.meta ? Math.floor(w.meta.tick / 24) : 0, mo = T && T.monthOf ? T.monthOf(t) : null;
    if (!mo || !sel || !sel.series) return null;
    var metric = PROG_METRIC[c.goal.type] || 'conversions', len = t - mo.fromDay + 1, prevFrom = mo.fromDay - len;
    function sum(from, to) {
      if (to < from) return 0;
      var tot = 0; sel.series(w, { metric: metric, campaignIds: [c.id], fromDay: Math.max(from, T.DAY0), toDay: to }).forEach(function (q) { if (isNum(q.value)) tot += q.value; });
      return tot;
    }
    var now = sum(mo.fromDay, t), before = prevFrom >= T.DAY0 ? sum(prevFrom, mo.fromDay - 1) : null;
    var startDay = isNum(c.startTick) ? Math.floor(c.startTick / 24) : T.DAY0;
    var cmp = M.programCompare(now, before, startDay >= mo.fromDay);
    var nm = PROG_NOUN[c.goal.type] || ['result', 'results'], isRev = c.goal.type === 'revenue';
    var n = isRev ? MC.fmt.money(now, { compact: true }) : MC.fmt.num(now), noun = isRev ? nm[0] : (Math.round(now) === 1 ? nm[0] : nm[1]);
    return { tone: 'good', label: 'Running', text: n + ' ' + noun + ' this month' + (cmp ? ', ' + cmp : ''), n: n, noun: noun, cmp: cmp, now: now, before: before };
  };

  /* ---------------- campaign target vs goal target ---------------- */
  // A goal's target is for the whole goal; the campaign it runs carries its own planned share. Returns the sentence that explains it once.
  M.goalShare = function (w, cid) {
    var c = camp(w, cid), ms = w.missions;
    if (!c || !ms || !ms.order) return null;
    for (var i = 0; i < ms.order.length; i++) {
      var m = ms.byId[ms.order[i]];
      if (!m || m.status === 'stopped' || !m.objective || !(m.artifacts || []).some(function (a) { return a.kind === 'campaign' && a.id === cid; })) continue;
      var same = { reactivations: 'reactivation', revenue: 'revenue', orders: 'conversions', signups: 'conversions' }[m.objective.metric] === (c.goal && c.goal.type);
      if (!same || !(c.goal.target > 0) || Math.abs(c.goal.target - m.objective.target) < 0.5) return null;
      var fm = c.goal.type === 'revenue' ? function (x) { return MC.fmt.money(x, { compact: true }); } : function (x) { return MC.fmt.num(Math.round(x)); };
      var mr = null, mine = null; try { mr = M.mission(w, m.id); } catch (e) { mr = null; }
      var row = mr && mr.campaigns ? mr.campaigns.filter(function (x) { return x && x.id === cid; })[0] : null;
      if (row) mine = { revenue: row.revenue, reactivations: row.reactivations, orders: row.conversions, signups: row.conversions }[m.objective.metric];
      var text = !isNum(mine) ? 'Part of the goal’s ' + fm(m.objective.target) + '; the goal counts every campaign that works toward it'
        : !(mr.value > 0) ? 'None of the goal’s ' + fm(m.objective.target) + ' yet'
        : fm(mine) + ' of the goal’s ' + fm(m.objective.target) + (mine >= mr.value * 0.995 ? ', all of it so far' : ', ' + fm(mr.value) + ' with the other campaigns');
      return { missionId: m.id, campaignTarget: c.goal.target, goalTarget: m.objective.target, mine: isNum(mine) ? mine : null, text: text };
    }
    return null;
  };

  /* ---------------- ranges: never show a range that starts below zero as a result ---------------- */
  // "Added by the campaigns" is only a result when even the low end is above zero; otherwise say it is not proven yet and why.
  M.addedText = function (lo, mid, hi, fmt) {
    fmt = fmt || function (x) { return MC.fmt.money(x, { compact: true }); };
    if (!isNum(lo) || !isNum(hi)) return { proven: false, text: 'Not proven yet: needs more days of results.' };
    if (lo <= 0) return { proven: false, text: 'Not proven yet: needs more days of results.', range: fmt(lo) + ' to ' + fmt(hi) };
    return { proven: true, text: 'about ' + fmt(mid) + ' (range ' + fmt(lo) + ' to ' + fmt(hi) + ')', range: fmt(lo) + ' to ' + fmt(hi) };
  };

  /* ---------------- asks ---------------- */
  // An extend question carries the number the forecast gives today (MC.replan.extendImpact: the goal's own forecast run with the longer end),
  // so "+18 to 33" is never a stored guess that the forecast then contradicts. Every surface reads asks through here.
  M.askLive = function (w, m, a) {
    // a re-plan card is priced on today's forecast, so its "you reach about N" always matches the number Home shows;
    // the options (labels and levers) stay as they were raised, so an answer means what the person read
    if (a.kind === 'replan' && MC.replan && MC.replan.ask) {
      var fresh = null;
      try { fresh = MC.replan.ask(w, m); } catch (e) { fresh = null; }
      if (fresh && JSON.stringify(fresh.options) === JSON.stringify(a.options)) return Object.assign({}, a, { question: fresh.question, why: fresh.why, impact: fresh.impact });
      return a;
    }
    if (a.kind !== 'extend' || !MC.replan || !MC.replan.extendImpact) return a;
    var x = null;
    try { x = MC.replan.extendImpact(w, m); } catch (e) { x = null; }
    if (!x || !isNum(x.lo) || !isNum(x.hi)) return a;
    return Object.assign({}, a, { impact: { metric: (a.impact && a.impact.metric) || '', lo: x.lo, hi: x.hi } });
  };
  M.asks = function (w) {
    return memo('asks', [w, w.proposals, w.missions, w.content], '', function () {
      var ms = w.missions, ma = [], byMission = {};
      if (ms && ms.order) ms.order.forEach(function (id) {
        var m = ms.byId[id];
        if (!m || m.status === 'done' || m.status === 'stopped') return;
        (m.asks || []).forEach(function (a) {
          if (a.status !== 'open') return;
          ma.push({ missionId: m.id, missionTitle: m.title, ask: M.askLive(w, m, a), blocking: a.blocking !== false, tick: a.createdTick });
          byMission[m.id] = (byMission[m.id] || 0) + 1;
        });
      });
      ma.sort(function (x, y) { return ((y.blocking ? 1 : 0) - (x.blocking ? 1 : 0)) || (x.tick - y.tick) || (x.missionId < y.missionId ? -1 : 1); });
      var props = ((w.proposals && w.proposals.open) || []).map(function (id) { return w.proposals.byId[id]; })
        .filter(function (p) { return p && p.status === 'pending' && !p.supersededBy; });
      props.forEach(function (p) { if (p.missionId) byMission[p.missionId] = (byMission[p.missionId] || 0) + 1; });
      // Content waiting for review is part of the same queue (Phase 5 lane K, js/core/history.js).
      var reviews = MC.history && MC.history.reviewCount ? MC.history.reviewCount(w) : 0;
      /* P8-A: one vocabulary. decisions = goal questions + content reviews (what blocks work and needs a person); suggestions = agent proposals (counted apart, labelled). count stays the total. */
      return { count: ma.length + props.length + reviews, decisions: ma.length + reviews, suggestions: props.length, missionAsks: ma, proposals: props, reviews: reviews, byMission: byMission };
    });
  };
})();
