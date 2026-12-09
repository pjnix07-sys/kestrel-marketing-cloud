/* Marketing Cloud - MC.explore: funnels, cohorts, anomalies, "why did this move?" and drill-down (Phase 6, lane M4).
   Pure functions of the world (no clock, no randomness, no store writes), so the sample and a real workspace read the same way.
   Nothing is simulated: a number that can't be known yet comes back as { ready:false, why } and the screen says "not enough data yet".

     funnel(world, {level:'people'|'messages', ...})  steps, counts, rates with 95% ranges, drop-offs that can be opened as people.
        people:   {scope:{kind:'all'|'audience'|'campaign', id}, windowDays, breakdown:'none'|'tier'|'region'|'category'}
        messages: {from, to, channel, campaignIds, breakdown:'none'|'channel'|'campaign'}  (compares with the period before)
     cohorts(world, {by:'signup'|'firstOrder', grain:'month'|'week', count})   cohort table: people, ordered, repeat, spend per person,
        activity; the retention matrix and LTV curve when per-person order history exists (MC.ledger). Small cohorts are folded.
     band(world, {metric, from, to, ...})   expected range per day (weekday pattern), warm-up state.
     backtest(world, rule)                  how many alerts a rule would have raised over the last 30 days (computed on history).
     alerts(world, {days})                  current alerts: grouped, capped, each with a cause hint.
     why(world, {metric, from, to | day, ...})   what moved a number: campaigns, channels, audiences, scheduled events; or "can't tell".
     drill(world, spec)                     the people (masked), sends or orders behind any chart point, bar, cell or drop-off.
     saveAudience(world, drillResult, name) one logged action: segment/createStatic.
   Logged actions (world.explore = {ver, rules, cap, views}): explore/ruleSet, explore/ruleRemove, explore/capSet, explore/viewSave,
   explore/viewRemove. The view is js/views/explore.js (MC.views.explore, MC.ui.DrillDown); MC.explore.drillOpen(spec) opens the drill-down
   from any chart. Metric names, formats and minimum samples come from MC.dict when it exists (lane M1); per-person history from MC.ledger. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var X = MC.explore = MC.explore || {};
  var assign = Object.assign;

  var Z95 = 1.96;
  var MIN_GROUP = 30;          // fewer people than this in a cohort or group: folded into "Other" and marked too small to read
  var MIN_HISTORY = 14;        // complete days of history before an alert rule may fire (two weekly cycles)
  X.MIN_GROUP = MIN_GROUP; X.MIN_HISTORY = MIN_HISTORY;

  /* ---------------- small helpers ---------------- */
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function T() { return MC.time; }
  function today(w) { return Math.floor(w.meta.tick / 24); }
  function lastFull(w) { return today(w) - 1; }                  // the last complete day
  function sel() { return MC.select || {}; }
  function num(n) { return MC.fmt && MC.fmt.num ? MC.fmt.num(Math.round(n)) : String(Math.round(n)); }
  function money(n) { return MC.fmt && MC.fmt.money ? MC.fmt.money(n, { compact: Math.abs(n) >= 10000 }) : '$' + Math.round(n); }
  function pctText(p, dp) { return MC.fmt && MC.fmt.pct ? MC.fmt.pct(p, dp == null ? 1 : dp) : (p * 100).toFixed(dp == null ? 1 : dp) + '%'; }
  function dayShort(d) { return T().dayLabel(d, { style: 'short' }); }
  function dayRange(a, b) { return a === b ? dayShort(a) : dayShort(a) + ' to ' + dayShort(b); }
  function wilson(k, n) { return MC.util.wilson(k, n); }
  function isReal(w) { return !!(w && w.meta && w.meta.real); }
  function camps(w) { return (w.campaigns.order || []).map(function (id) { return w.campaigns.byId[id]; }).filter(Boolean); }
  function campName(w, id) { var c = w.campaigns.byId[id]; return c ? c.name : id; }
  function chWord(ch) { return ({ email: 'email', sms: 'SMS', push: 'push', social: 'social ads', web: 'web ads' })[ch] || ch; }
  function chLabel(ch) { return (MC.CH && MC.CH.LABEL && MC.CH.LABEL[ch]) || chWord(ch); }
  function mean(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; }
  function sd(a) { if (a.length < 2) return 0; var m = mean(a), s = 0; for (var i = 0; i < a.length; i++) s += (a[i] - m) * (a[i] - m); return Math.sqrt(s / (a.length - 1)); }
  function median(a) { var b = a.slice().sort(function (x, y) { return x - y; }), n = b.length; return n ? (n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2) : 0; }
  function cl(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function dow(d) { return T().dowOfDay(d); }
  function dayText(d) { return T().dayLabel(d, { style: 'short' }); }

  /* ---------------- the metrics this screen can explore (names, formats and minimum samples read from MC.dict when it knows them) ---------------- */
  var LOCAL = {
    revenue: { label: 'Revenue', unit: 'money', good: 'up', add: true, f: 'revenue' },
    conversions: { label: 'Orders', unit: 'count', good: 'up', add: true, f: 'conversions' },
    clicks: { label: 'Clicks', unit: 'count', good: 'up', add: true, f: 'clicks' },
    sends: { label: 'Messages sent', unit: 'count', good: 'neutral', add: true, f: 'sends' },
    cost: { label: 'Spend', unit: 'money', good: 'neutral', add: true, f: 'cost' },
    unsubs: { label: 'Unsubscribes', unit: 'count', good: 'down', add: true, f: 'unsubs' },
    roas: { label: 'Return on spend', unit: 'ratio', good: 'up', ratio: ['revenue', 'cost'] },
    ctr: { label: 'Click rate', unit: 'pct', good: 'up', ratio: ['clicks', 'sends'] },
    openRate: { label: 'Open rate', unit: 'pct', good: 'up', ratio: ['opens', 'delivered'] },
    convRate: { label: 'Order rate', unit: 'pct', good: 'up', ratio: ['conversions', 'sends'] },
    unsubRate: { label: 'Unsubscribe rate', unit: 'pct2', good: 'down', ratio: ['unsubs', 'delivered'] }
  };
  var COMPONENT_LABEL = { revenue: 'revenue', cost: 'spend', clicks: 'clicks', sends: 'messages sent', opens: 'opens', delivered: 'messages delivered',
    conversions: 'orders', unsubs: 'unsubscribes' };
  X.METRIC_IDS = Object.keys(LOCAL);
  X.metric = function (id) {
    var base = LOCAL[id];
    if (!base) return null;
    var out = assign({ id: id }, base);
    try {
      var d = MC.dict && typeof MC.dict.get === 'function' ? MC.dict.get(id) : null;
      if (d) {
        out.label = d.name || d.label || out.label;
        out.good = d.good || d.goodDirection || out.good;
        out.minSample = d.minSample || d.minimumSample || d.min || out.minSample;
        out.definition = d.definition || d.sentence || out.definition;
        out.version = d.version || out.version;
        out.dict = true;
      }
    } catch (e) { /* the dictionary is optional */ }
    return out;
  };
  X.formatValue = function (id, v) {
    if (!fin(v)) return '—';
    var m = LOCAL[id] || {};
    if (m.unit === 'money') return money(v);
    if (m.unit === 'ratio') return MC.fmt && MC.fmt.ratio ? MC.fmt.ratio(v) : v.toFixed(1) + '×';
    if (m.unit === 'pct') return pctText(v, 1);
    if (m.unit === 'pct2') return pctText(v, 2);
    return num(v);
  };
  // Lineage and freshness for a number (MC.dict.lineage when lane M1 is present): where it comes from and as of when.
  X.lineage = function (w, id, scope) {
    try { if (MC.dict && typeof MC.dict.lineage === 'function') { var l = MC.dict.lineage(w, id, scope || {}); if (l) return l; } } catch (e) { /* fall through */ }
    return { sources: [isReal(w) ? 'Your connected workspace' : 'Sample workspace'], asOf: w.meta.tick, rows: null, stale: false, note: 'Daily totals through ' + dayShort(lastFull(w)) + '.' };
  };

  /* ---------------- daily series (the same selector every other screen reads) ---------------- */
  // values[d] for days from..to under a filter: {metric, campaignIds, channel}. Cached per call by the caller.
  function dailySeries(w, metric, from, to, filt) {
    var f = assign({ metric: metric, fromDay: from, toDay: to }, filt || {});
    var s = sel().series ? sel().series(w, f) : [], out = {};
    for (var i = 0; i < s.length; i++) out[s[i].day] = s[i].value;
    return out;
  }
  function sumDays(map, days) { var s = 0; for (var i = 0; i < days.length; i++) s += map[days[i]] || 0; return s; }
  function span(a, b) { var o = []; for (var d = a; d <= b; d++) o.push(d); return o; }

  /* ======================= expected band (weekday pattern) and alert rules ======================= */
  var Z_BY_SENS = { 1: 4.2, 2: 3.5, 3: 3.0, 4: 2.5, 5: 2.0 };
  X.SENSITIVITY = [
    { value: 1, label: 'Only big swings', z: Z_BY_SENS[1] }, { value: 2, label: 'Fewer alerts', z: Z_BY_SENS[2] }, { value: 3, label: 'Balanced', z: Z_BY_SENS[3] },
    { value: 4, label: 'More alerts', z: Z_BY_SENS[4] }, { value: 5, label: 'Catch small swings', z: Z_BY_SENS[5] }
  ];
  var DEFAULT_RULES = [{ id: 'default-revenue', metric: 'revenue', sensitivity: 3, on: true, auto: true },
    { id: 'default-conversions', metric: 'conversions', sensitivity: 3, on: true, auto: true },
    { id: 'default-unsubRate', metric: 'unsubRate', sensitivity: 3, on: true, auto: true }];
  var DEFAULT_CAP = 3;
  X.DEFAULT_CAP = DEFAULT_CAP;
  function slice(w) { return w.explore || { ver: 0, rules: [], cap: DEFAULT_CAP, views: [] }; }
  X.state = slice;
  X.rules = function (w) {
    var s = slice(w), saved = s.rules || [];
    if (!saved.length && !s.touchedRules) return DEFAULT_RULES.map(function (r) { return assign({}, r); });
    return saved.map(function (r) { return assign({}, r); });
  };
  X.cap = function (w) { var c = slice(w).cap; return fin(c) ? c : DEFAULT_CAP; };

  // The expected range for day `d` from the days before it: a weekday factor, an exponentially weighted level on the de-seasoned days,
  // and a robust spread (median absolute deviation) with a floor so quiet metrics don't alert on rounding. Returns null while it is still learning.
  function bandAt(vals, days, k, z, isCount) {
    var lo = Math.max(0, k - 42), h = [], hd = [];
    for (var i = lo; i < k; i++) if (fin(vals[i])) { h.push(vals[i]); hd.push(days[i]); }
    if (h.length < MIN_HISTORY) return { learning: true, have: h.length };
    var all = mean(h), fac = [1, 1, 1, 1, 1, 1, 1], cnt = [0, 0, 0, 0, 0, 0, 0], sum = [0, 0, 0, 0, 0, 0, 0], j;
    for (j = 0; j < h.length; j++) { var dw = dow(hd[j]); sum[dw] += h[j]; cnt[dw]++; }
    for (j = 0; j < 7; j++) if (cnt[j] >= 2 && all > 0) fac[j] = cl((sum[j] / cnt[j]) / all, 0.4, 2.5);
    var level = 0, k0 = Math.min(7, h.length);
    for (j = 0; j < k0; j++) level += h[j] / fac[dow(hd[j])];
    level /= k0;
    var resid = [];
    for (j = k0; j < h.length; j++) {
      var y = h[j] / fac[dow(hd[j])];
      resid.push(y - level);
      level = level + 0.25 * (y - level);
    }
    var mad = median(resid.map(Math.abs)) * 1.4826, f = fac[dow(days[k])], exp = level * f;
    var floorV = Math.max(0.04 * Math.abs(level), isCount ? 0.6 * Math.sqrt(Math.max(1, Math.abs(level))) : 0);
    var spread = Math.max(mad, floorV) * f;
    return { learning: false, expected: exp, lo: Math.max(0, exp - z * spread), hi: exp + z * spread, spread: spread, have: h.length };
  }
  function metricFilterKey(f) { return MC.util.canon(f || {}); }

  // band(world, {metric, from, to, campaignIds?, channel?, sensitivity?}) -> {ok, learning, points:[{day, value, expected, lo, hi, z, out, expectedEvent}], ...}
  X.band = function (w, o) {
    o = o || {};
    var m = X.metric(o.metric);
    if (!m) return { ok: false, why: 'Unknown measure.' };
    var to = fin(o.to) ? Math.min(o.to, lastFull(w)) : lastFull(w), from = fin(o.from) ? o.from : to - 29;
    var DAY0 = T().DAY0, back = Math.max(DAY0, from - 42), z = Z_BY_SENS[o.sensitivity || 3] || 3;
    var filt = { campaignIds: o.campaignIds, channel: o.channel };
    var days = span(back, to), vals;
    if (m.ratio) {
      var a = dailySeries(w, m.ratio[0], back, to, filt), b = dailySeries(w, m.ratio[1], back, to, filt);
      vals = days.map(function (d) { return b[d] > 0 ? a[d] / b[d] : null; });
    } else { var s = dailySeries(w, o.metric, back, to, filt); vals = days.map(function (d) { return fin(s[d]) ? s[d] : null; }); }
    var isCount = !m.ratio && m.unit === 'count', pts = [], learning = false;
    for (var k = 0; k < days.length; k++) {
      var d = days[k];
      if (d < from) continue;
      var bd = bandAt(vals, days, k, z, isCount);
      if (bd.learning) { learning = true; pts.push({ day: d, value: vals[k], learning: true }); continue; }
      var v = vals[k], zz = bd.spread > 0 ? (v - bd.expected) / (bd.spread / z) : 0;   // z-score against the band's own spread
      var ev = sel().expectedEvent ? sel().expectedEvent(w, d) : null;
      pts.push({ day: d, value: v, expected: bd.expected, lo: bd.lo, hi: bd.hi, z: zz, out: v < bd.lo || v > bd.hi, dir: v > bd.hi ? 'up' : 'down', expectedEvent: ev || null });
    }
    var have = pts.filter(function (p) { return !p.learning; }).length;
    var daysWithData = vals.filter(function (v) { return fin(v) && v > 0; }).length;
    return { ok: true, metric: o.metric, label: m.label, sensitivity: o.sensitivity || 3, z: z, points: pts, learning: learning && have === 0,
      learningNote: learning ? (have === 0 ? 'Still learning: ' + Math.max(0, MIN_HISTORY - daysWithData) + ' more days of history before alerts can fire.' : 'Expected ranges start ' + MIN_HISTORY + ' days after this measure first has data.') : null,
      haveDays: daysWithData };
  };

  function alertDays(band, hist) {
    var out = [];
    band.points.forEach(function (p) {
      if (p.learning || !p.out) return;
      if (hist && p.day > hist) return;
      out.push(p);
    });
    return out;
  }
  // Rule: {metric, sensitivity, scope?} -> how many alerts it would have raised in the last N complete days (computed on history; static).
  X.backtest = function (w, rule, days) {
    days = days || 30;
    var to = lastFull(w), from = to - days + 1, band = X.band(w, { metric: rule.metric, from: from, to: to, sensitivity: rule.sensitivity, campaignIds: rule.campaignIds, channel: rule.channel });
    if (!band.ok) return { ok: false, why: band.why };
    if (band.learning) return { ok: true, ready: false, days: days, note: band.learningNote, count: 0, items: [] };
    var raised = [], expected = [];
    band.points.forEach(function (p) { if (p.learning || !p.out) return; (p.expectedEvent ? expected : raised).push(p); });
    return { ok: true, ready: true, days: days, count: raised.length, expectedCount: expected.length, items: raised, expectedItems: expected, label: band.label,
      sentence: raised.length === 0 ? 'Would not have alerted in the last ' + days + ' days.' : 'Would have alerted ' + raised.length + (raised.length === 1 ? ' time' : ' times') + ' in the last ' + days + ' days' +
        (expected.length ? ' (' + expected.length + ' more were planned launches or sale days, so not alerts).' : '.') };
  };

  // Current alerts over the last N complete days: rules -> day-level hits -> episodes (neighbouring days and related measures grouped as one),
  // capped per week, each with a cause hint from "why did this move?".
  X.alerts = function (w, o) {
    o = o || {};
    var days = o.days || 30, to = lastFull(w), from = to - days + 1, rules = X.rules(w).filter(function (r) { return r.on !== false; }), hits = [], learning = [], k;
    rules.forEach(function (r) {
      var b = X.band(w, { metric: r.metric, from: from, to: to, sensitivity: r.sensitivity, campaignIds: r.campaignIds, channel: r.channel });
      if (!b.ok) return;
      if (b.learning) { learning.push({ metric: r.metric, label: b.label, note: b.learningNote }); return; }
      b.points.forEach(function (p) { if (!p.learning && p.out && !p.expectedEvent) hits.push({ day: p.day, metric: r.metric, label: b.label, z: p.z, dir: p.dir, value: p.value, expected: p.expected, ruleId: r.id }); });
    });
    hits.sort(function (a, b) { return a.day - b.day || (a.metric < b.metric ? -1 : 1); });
    var eps = [];
    hits.forEach(function (h) {
      var last = eps[eps.length - 1];
      if (last && h.day - last.to <= 1) { last.to = Math.max(last.to, h.day); last.hits.push(h); } else eps.push({ from: h.day, to: h.day, hits: [h] });
    });
    eps = eps.map(function (e, i) {
      var byM = {}, lead = e.hits[0];
      e.hits.forEach(function (h) { byM[h.metric] = byM[h.metric] || h; if (Math.abs(h.z) > Math.abs(lead.z)) lead = h; });
      var metrics = Object.keys(byM).sort(), cause = X.why(w, { metric: lead.metric, day: lead.day });
      var ups = e.hits.filter(function (h) { return h.dir === 'up'; }).length;
      return { id: 'a-' + e.from + '-' + lead.metric, from: e.from, to: e.to, metrics: metrics, labels: metrics.map(function (m2) { return byM[m2].label; }), lead: lead,
        dir: ups * 2 >= e.hits.length ? 'up' : 'down', grouped: metrics.length > 1 || e.to > e.from, cause: cause && cause.ok ? cause.headline : null, whyRef: { metric: lead.metric, day: lead.day },
        title: titleFor(w, lead, metrics, e) };
    });
    // workspace cap: at most `cap` alerts in any rolling 7 days; the rest are held back, still listed on request
    var cap = X.cap(w), shown = [], held = [];
    eps.slice().sort(function (a, b) { return b.from - a.from; }).forEach(function (e) {
      var inWeek = shown.filter(function (s) { return Math.abs(s.from - e.from) < 7; }).length;
      (inWeek < cap ? shown : held).push(e);
    });
    shown.sort(function (a, b) { return b.from - a.from; });
    return { ok: true, days: days, from: from, to: to, shown: shown, held: held, cap: cap, learning: learning, ruleCount: rules.length,
      sentence: shown.length ? shown.length + (shown.length === 1 ? ' alert' : ' alerts') + ' in the last ' + days + ' days' + (held.length ? ', ' + held.length + ' held back by your limit of ' + cap + ' a week.' : '.')
        : (learning.length === rules.length && rules.length ? 'Still learning your normal pattern. Alerts start once there are ' + MIN_HISTORY + ' days of history.' : 'Nothing broke from the expected range in the last ' + days + ' days.') };
  };
  function titleFor(w, lead, metrics, ep) {
    var l = lead, name = l.label, dirWord = l.dir === 'up' ? 'above' : 'below', when = ep.to > ep.from ? dayRange(ep.from, ep.to) : dayShort(ep.from);
    var f = function (v) { return X.formatValue(l.metric, v); };
    return name + ' was ' + f(l.value) + ' on ' + dayShort(l.day) + ', ' + dirWord + ' the expected ' + f(l.expected) + (metrics.length > 1 ? '. ' + (metrics.length - 1) + ' related ' + (metrics.length === 2 ? 'measure' : 'measures') + ' moved with it (' + when + ').' : '.');
  }

  /* ======================= why did this move? ======================= */
  function contributionRows(w, m, cdays, bdays, scale, ids) {
    var rows = [], lo = Math.min.apply(null, cdays.concat(bdays)), hi = Math.max.apply(null, cdays.concat(bdays));
    var metric = m.id;
    ids.forEach(function (cid) {
      var s = dailySeries(w, metric, lo, hi, { campaignIds: [cid] }), cur = sumDays(s, cdays), base = sumDays(s, bdays) * scale;
      if (!cur && !base) return;
      rows.push({ id: cid, label: campName(w, cid), cur: cur, base: base, delta: cur - base });
    });
    return rows;
  }
  function channelRows(w, m, cdays, bdays, scale) {
    var lo = Math.min.apply(null, cdays.concat(bdays)), hi = Math.max.apply(null, cdays.concat(bdays)), rows = [];
    (MC.CH && MC.CH.ALL ? MC.CH.ALL : ['email', 'sms', 'push', 'social', 'web']).forEach(function (ch) {
      var s = dailySeries(w, m.id, lo, hi, { channel: ch }), cur = sumDays(s, cdays), base = sumDays(s, bdays) * scale;
      if (!cur && !base) return;
      rows.push({ id: ch, label: chLabel(ch), cur: cur, base: base, delta: cur - base });
    });
    return rows;
  }
  function fmtDelta(metricId, v) { return (v > 0 ? '+' : (v < 0 ? '-' : '')) + X.formatValue(metricId, Math.abs(v)); }
  function pickPeriods(w, o) {
    var last = lastFull(w);
    if (fin(o.day)) {
      var d = Math.min(o.day, last), base = [];
      for (var k = 1; k <= 4; k++) if (d - 7 * k >= T().DAY0) base.push(d - 7 * k);
      return { cur: [d], base: base, mode: 'day', label: dayShort(d), baseLabel: 'the same weekday over the 4 weeks before' };
    }
    var to = fin(o.to) ? Math.min(o.to, last) : last, from = fin(o.from) ? o.from : to - 29, len = to - from + 1;
    var bTo = from - 1, bFrom = bTo - len + 1, base2 = [];
    for (var q = Math.max(bFrom, T().DAY0); q <= bTo; q++) base2.push(q);
    return { cur: span(from, to), base: base2, mode: 'period', label: dayRange(from, to), baseLabel: 'the ' + len + ' days before (' + dayRange(bFrom, bTo) + ')' };
  }
  // why(world, {metric, from, to | day}) -> {ok, ready, verdict:'clear'|'partly'|'cant', headline, drivers:[...], channels:[...], audiences:[...], events:[...], ...}
  X.why = function (w, o) {
    o = o || {};
    var m = X.metric(o.metric || 'revenue');
    if (!m) return { ok: false, why: 'Unknown measure.' };
    var per = pickPeriods(w, o);
    if (per.base.length < 7 && per.mode === 'period') return { ok: true, ready: false, verdict: 'cant', headline: 'Not enough history yet to say why ' + m.label.toLowerCase() + ' moved.', metric: m.id, label: m.label, period: per.label,
      reason: 'There are only ' + per.base.length + ' earlier days to compare with. At least 7 are needed.' };
    if (per.base.length < 2 && per.mode === 'day') return { ok: true, ready: false, verdict: 'cant', headline: 'Not enough history yet to say why ' + m.label.toLowerCase() + ' moved.', metric: m.id, label: m.label, period: per.label,
      reason: 'There are no earlier weeks to compare this day with.' };
    var lo = Math.min.apply(null, per.cur.concat(per.base)), hi = Math.max.apply(null, per.cur.concat(per.base));
    var scale = per.base.length ? per.cur.length / per.base.length : 0;
    var ids = camps(w).filter(function (c) { return c.status !== 'draft'; }).map(function (c) { return c.id; });
    var cur, base, noise;
    function totalOf(metric, days, filt) { return sumDays(dailySeries(w, metric, lo, hi, filt), days); }
    var ratio = !!m.ratio;
    if (ratio) {
      var cn = totalOf(m.ratio[0], per.cur), cd = totalOf(m.ratio[1], per.cur), bn = totalOf(m.ratio[0], per.base), bd = totalOf(m.ratio[1], per.base);
      cur = cd > 0 ? cn / cd : null; base = bd > 0 ? bn / bd : null;
    } else { cur = totalOf(m.id, per.cur); base = totalOf(m.id, per.base) * scale; }
    if (!fin(cur) || !fin(base)) return { ok: true, ready: false, verdict: 'cant', headline: 'There was nothing to compare yet.', metric: m.id, label: m.label, period: per.label, reason: 'No data on one side of the comparison.' };
    // day-to-day noise: the spread of the same measure over the baseline days
    var bandS = ratio ? null : dailySeries(w, m.id, lo, hi), perDay = per.base.map(function (d) { return ratio ? 0 : (bandS[d] || 0); });
    if (ratio) {
      var an = dailySeries(w, m.ratio[0], lo, hi), ad = dailySeries(w, m.ratio[1], lo, hi);
      perDay = per.base.map(function (d) { return ad[d] > 0 ? an[d] / ad[d] : 0; });
    }
    var sdDay = sd(perDay), curMeanDay = per.mode === 'day' ? cur : (ratio ? cur : cur / per.cur.length), baseMeanDay = ratio ? base : (per.mode === 'day' ? base : base / per.cur.length);
    noise = sdDay * Math.sqrt(1 / per.cur.length + 1 / Math.max(1, per.base.length));
    var delta = cur - base, rel = base !== 0 ? delta / Math.abs(base) : null;
    var within = Math.abs(curMeanDay - baseMeanDay) <= Z95 * noise;
    var out = { ok: true, ready: true, metric: m.id, label: m.label, period: per.label, baseLabel: per.baseLabel, mode: per.mode, cur: cur, base: base, delta: delta, rel: rel,
      curText: X.formatValue(m.id, cur), baseText: X.formatValue(m.id, base), within: within, drivers: [], channels: [], audiences: [], events: [], ratio: ratio,
      days: per.cur.length, baseDays: per.base.length, lineage: X.lineage(w, m.id, { from: per.cur[0], to: per.cur[per.cur.length - 1] }) };
    // what changed in the window: launches, sale days, holds
    var firstD = per.cur[0], lastD = per.cur[per.cur.length - 1], seen = {};
    camps(w).forEach(function (c) {
      if (c.status === 'draft') return;
      var sd0 = Math.floor(c.startTick / 24), ed0 = Math.floor((c.endTick - 1) / 24);
      if (sd0 >= firstD && sd0 <= lastD) out.events.push({ day: sd0, kind: 'launch', label: c.name + ' started' });
      else if (c.status === 'completed' && ed0 >= firstD && ed0 <= lastD) out.events.push({ day: ed0, kind: 'end', label: c.name + ' ended' });
    });
    per.cur.forEach(function (d) { var ev = T().eventOn(d); if (ev && !seen[ev.label + d]) { seen[ev.label + d] = 1; out.events.push({ day: d, kind: 'sale', label: ev.label }); } });
    try { (MC.plan && MC.plan.holds ? MC.plan.holds(w) : []).forEach(function (h) { if (h.toDay >= firstD && h.fromDay <= lastD) out.events.push({ day: Math.max(h.fromDay, firstD), kind: h.kind, label: (h.kind === 'blackout' ? 'Blackout: ' : 'Hold: ') + h.label }); }); } catch (e) { /* plan optional */ }
    out.events.sort(function (a, b) { return a.day - b.day || (a.label < b.label ? -1 : 1); });
    if (ratio) {
      // a rate moved: show what the top and bottom of the fraction did, and which campaigns' mix and rates moved it
      var nm = m.ratio[0], dm = m.ratio[1], cN = totalOf(nm, per.cur), bN = totalOf(nm, per.base) * scale, cD = totalOf(dm, per.cur), bD = totalOf(dm, per.base) * scale;
      out.parts = [{ label: COMPONENT_LABEL[nm] || nm, cur: cN, base: bN }, { label: COMPONENT_LABEL[dm] || dm, cur: cD, base: bD }];
      var rowsC = [], sumC = 0, cDen = 0, bDen = 0;
      var dd = {}, nn = {};
      ids.forEach(function (cid) {
        var dsr = dailySeries(w, dm, lo, hi, { campaignIds: [cid] }), nsr = dailySeries(w, nm, lo, hi, { campaignIds: [cid] });
        dd[cid] = { c: sumDays(dsr, per.cur), b: sumDays(dsr, per.base) }; nn[cid] = { c: sumDays(nsr, per.cur), b: sumDays(nsr, per.base) };
        cDen += dd[cid].c; bDen += dd[cid].b;
      });
      ids.forEach(function (cid) {
        var c1 = cDen > 0 ? (dd[cid].c / cDen) * (dd[cid].c > 0 ? nn[cid].c / dd[cid].c : 0) : 0, b1 = bDen > 0 ? (dd[cid].b / bDen) * (dd[cid].b > 0 ? nn[cid].b / dd[cid].b : 0) : 0;
        if (!dd[cid].c && !dd[cid].b) return;
        rowsC.push({ id: cid, label: campName(w, cid), cur: c1, base: b1, delta: c1 - b1 }); sumC += c1 - b1;
      });
      out.drivers = rowsC.sort(function (a, b) { return Math.abs(b.delta) - Math.abs(a.delta); });
      var rest = delta - sumC;
      if (Math.abs(rest) > 1e-12) out.drivers.push({ id: 'org', label: 'Everything not tied to a campaign', cur: null, base: null, delta: rest, rest: true });
    } else {
      var rows = contributionRows(w, m, per.cur, per.base, scale, ids), sumCamp = 0;
      rows.forEach(function (r) { sumCamp += r.delta; });
      rows.sort(function (a, b) { return Math.abs(b.delta) - Math.abs(a.delta); });
      var rest2 = delta - sumCamp;
      if (Math.abs(rest2) > 0.0005 * Math.max(1, Math.abs(base))) rows.push({ id: 'org', label: 'Not tied to a campaign', cur: null, base: null, delta: rest2, rest: true });
      out.drivers = rows;
      out.channels = channelRows(w, m, per.cur, per.base, scale).sort(function (a, b) { return Math.abs(b.delta) - Math.abs(a.delta); });
      var segs = {};
      rows.forEach(function (r) {
        if (r.rest) return;
        var c = w.campaigns.byId[r.id], sid = (c && c.segmentId) || 'none', s = segs[sid] || (segs[sid] = { id: sid, label: sid === 'none' ? 'No audience set' : ((w.segments && w.segments.byId && w.segments.byId[sid] && w.segments.byId[sid].name) || sid), cur: 0, base: 0, delta: 0 });
        s.cur += r.cur; s.base += r.base; s.delta += r.delta;
      });
      out.audiences = Object.keys(segs).sort().map(function (k) { return segs[k]; }).sort(function (a, b) { return Math.abs(b.delta) - Math.abs(a.delta); });
    }
    // the verdict: only say a cause when the move is bigger than normal swings and one driver carries most of it
    var top = out.drivers.filter(function (r) { return delta !== 0 && Math.sign(r.delta) === Math.sign(delta); })[0];
    var share = top && delta !== 0 ? top.delta / delta : 0;
    out.topShare = share;
    var dir = delta > 0 ? 'rose' : 'fell', lab = m.label.toLowerCase(), amt = ratio ? X.formatValue(m.id, Math.abs(delta)) : X.formatValue(m.id, Math.abs(delta));
    var move = lab.charAt(0).toUpperCase() + lab.slice(1) + ' ' + dir + (rel !== null && fin(rel) && !ratio ? ' ' + Math.round(Math.abs(rel) * 100) + '%' : '') + ' (' + out.baseText + ' to ' + out.curText + ') ' + (/ to /.test(str0(per.label)) ? 'from ' : 'on ') + per.label;
    if (within) {
      out.verdict = 'cant';
      out.headline = move + '. That is within the usual ups and downs, so there is nothing to explain.';
      out.reason = 'The ' + (per.mode === 'day' ? 'day' : 'period') + ' sits inside the normal range for ' + lab + ', judged against ' + String(out.baseLabel).replace(/^\((.*)\)$/, '$1') + '.';
    } else if (top && share >= 0.6) {
      out.verdict = 'clear';
      out.headline = move + '. Mostly ' + driverPhrase(top, m, delta) + '.';
      out.reason = share > 1.05 ? top.label + ' is bigger than the whole net move; other drivers pulled the other way.' : top.label + ' accounts for ' + Math.round(share * 100) + '% of the move.';
    } else if (top && share >= 0.3) {
      out.verdict = 'partly';
      var second = out.drivers.filter(function (r) { return r !== top && Math.sign(r.delta) === Math.sign(delta); })[0];
      out.headline = move + '. Partly ' + driverPhrase(top, m, delta) + (second ? ', and partly ' + driverPhrase(second, m, delta) : '') + '.';
      out.reason = top.label + ' accounts for ' + Math.round(share * 100) + '% of the move; the rest is spread out.';
    } else {
      out.verdict = 'cant';
      out.headline = move + ". I can't tell why: no single campaign, channel or event explains it.";
      out.reason = 'The move is spread across many campaigns' + (out.events.length ? ', and the planned events in this window do not line up with it' : '') + '.';
    }
    out.top = top || null;
    return out;
  };
  function str0(x) { return typeof x === 'string' ? x : ''; }
  function driverPhrase(r, m, delta) {
    if (r.rest) return 'people buying or engaging without a campaign touch (' + fmtDelta(m.id, r.delta) + ')';
    return r.label + ' (' + fmtDelta(m.id, r.delta) + ')';
  }

  /* ======================= per-person history (MC.ledger, lane M1) ======================= */
  // MC.ledger (lane M1) keeps a bounded ring of delivered messages per person with the credited order, not every order a person ever placed,
  // so it cannot date a first order or a full retention curve. It does answer "who opened / clicked / ordered on day D" (see drillDay).
  function ledgerOrders() { return null; }
  function ledgerPeople(w, f) {
    try { return MC.ledger && w.ledger && typeof MC.ledger.people === 'function' ? MC.ledger.people(w, f) : null; } catch (e) { return null; }
  }
  X.hasHistory = function (w) { return !!(w.ledger && MC.ledger && MC.ledger.stats && MC.ledger.stats(w).records > 0); };
  /* ======================= people helpers ======================= */
  function personLine(w, i) {
    var P = w.profiles, D = MC.data || {}, bits = [];
    var tier = D.TIERS && D.TIERS[P.tier[i]] ? D.TIERS[P.tier[i]].label : null, reg = D.REGIONS && D.REGIONS[P.region[i]] ? D.REGIONS[P.region[i]].label : null;
    if (tier) bits.push(tier);
    if (reg) bits.push(reg);
    bits.push(P.orders[i] ? P.orders[i] + (P.orders[i] === 1 ? ' order' : ' orders') + ', ' + money(P.spend[i]) : 'no orders yet');
    var NV = D.NEVER !== undefined ? D.NEVER : -9999;
    if (P.lastOrder[i] !== NV && P.orders[i]) bits.push('last ordered ' + dayShort(P.lastOrder[i]));
    return bits.join(' · ');
  }
  function maskName(w, i) { return MC.eligibility && MC.eligibility.mask ? MC.eligibility.mask(w, i) : (String(w.profiles.name[i] || 'Customer') + ' · ' + w.profiles.id[i]); }
  var CAP_ROWS = 25, SAVE_MAX = 60000;
  // Turn a 0/1 array into a drill result.
  function peopleResult(w, bits, meta) {
    var P = w.profiles, rows = [], ids = [], total = 0, i;
    for (i = 0; i < P.n; i++) if (bits[i]) { total++; if (ids.length < SAVE_MAX) ids.push(P.id[i]); if (rows.length < CAP_ROWS) rows.push({ id: P.id[i], name: maskName(w, i), detail: (meta.detail && meta.detail[i]) || personLine(w, i) }); }
    return assign({ ok: true, kind: 'people', total: total, rows: rows, more: Math.max(0, total - rows.length), ids: ids, canSave: total > 0 && total <= SAVE_MAX, asOf: w.meta.tick }, meta.extra || {});
  }
  function allBits(w) { var b = new Uint8Array(w.profiles.n); b.fill(1); return b; }
  function andBits(a, b) { var o = new Uint8Array(a.length); for (var i = 0; i < a.length; i++) o[i] = a[i] && b[i] ? 1 : 0; return o; }
  function notBits(a, b) { var o = new Uint8Array(a.length); for (var i = 0; i < a.length; i++) o[i] = a[i] && !b[i] ? 1 : 0; return o; }
  function countBits(a) { var n = 0; for (var i = 0; i < a.length; i++) if (a[i]) n++; return n; }
  function ev(kind, win) { return { attr: 'ev:' + kind, channel: 'any', cmp: 'within', value: win }; }
  function evalRule(w, items) { return MC.segments.evaluate(w, { op: 'all', items: items }).bits; }
  function memberBits(w, segId) {
    try { return MC.segments.members(w, segId); } catch (e) { return null; }
  }

  /* ======================= funnels ======================= */
  X.WINDOWS = [7, 14, 30, 60];
  X.PEOPLE_BREAKDOWNS = [{ value: 'none', label: 'No breakdown' }, { value: 'tier', label: 'Loyalty tier' }, { value: 'region', label: 'Region' }, { value: 'category', label: 'Top category' }];
  var PEOPLE_STEPS = [
    { id: 'reached', label: 'Got a message', ev: 'received' }, { id: 'opened', label: 'Opened one', ev: 'opened' },
    { id: 'clicked', label: 'Clicked', ev: 'clicked' }, { id: 'ordered', label: 'Ordered', ev: 'ordered' }
  ];
  function scopeBits(w, scope) {
    scope = scope || { kind: 'all' };
    if (scope.kind === 'audience') {
      var b = memberBits(w, scope.id), s = w.segments && w.segments.byId && w.segments.byId[scope.id];
      return b ? { bits: b, label: s ? s.name : 'this audience' } : null;
    }
    if (scope.kind === 'campaign') {
      var c = w.campaigns.byId[scope.id], E = w.enroll && w.enroll[scope.id];
      if (!c || !E) return null;
      var o = new Uint8Array(w.profiles.n);
      for (var i = 0; i < o.length; i++) if (E.step[i] !== -1 && !E.ctl[i]) o[i] = 1;
      return { bits: o, label: c.name, campaign: c, enroll: E };
    }
    return { bits: allBits(w), label: 'Everyone' };
  }
  function groupKeyFn(w, by) {
    var P = w.profiles, D = MC.data || {};
    if (by === 'tier') return { name: 'Loyalty tier', col: P.tier, label: function (k) { return D.TIERS && D.TIERS[k] ? D.TIERS[k].label : String(k); } };
    if (by === 'region') return { name: 'Region', col: P.region, label: function (k) { return D.REGIONS && D.REGIONS[k] ? D.REGIONS[k].label : String(k); } };
    if (by === 'category') return { name: 'Top category', col: P.cat, label: function (k) { return D.CATEGORIES && D.CATEGORIES[k] ? (D.CATEGORIES[k].label || D.CATEGORIES[k].id) : String(k); } };
    return null;
  }
  function rateObj(k, n) { var ci = n > 0 ? wilson(k, n) : [0, 0]; return { k: k, n: n, rate: n > 0 ? k / n : null, lo: ci[0], hi: ci[1] }; }

  // People funnel: nested steps (each step needs the one before), counted over the audience.
  X.funnel = function (w, spec) {
    spec = spec || {};
    if (spec.level === 'messages') return messageFunnel(w, spec);
    var sc = scopeBits(w, spec.scope), win = X.WINDOWS.indexOf(spec.windowDays) >= 0 ? spec.windowDays : 30;
    if (!sc) return { ok: false, why: 'That audience or campaign has no people yet.' };
    var steps = [], prev = sc.bits, bits = [], approx = false;
    if (sc.campaign) {
      // inside one campaign the enrolment records who opened, clicked and ordered (holdout members are measured separately and left out)
      var E = sc.enroll, o1 = new Uint8Array(prev.length), o2 = new Uint8Array(prev.length), o3 = new Uint8Array(prev.length);
      for (var i = 0; i < prev.length; i++) { if (!prev[i]) continue; var fl = E.flags[i]; if (fl & 1) o1[i] = 1; if (fl & 2) o2[i] = 1; if ((fl & 4) || E.rev[i] > 0) o3[i] = 1; }
      bits = [prev, andBits(prev, o1), andBits(andBits(prev, o1), o2), andBits(andBits(andBits(prev, o1), o2), o3)];
      steps = [{ id: 'enrolled', label: 'In the campaign' }, { id: 'opened', label: 'Opened' }, { id: 'clicked', label: 'Clicked' }, { id: 'ordered', label: 'Ordered' }];
      win = null;
    } else {
      bits.push(null);
      var cur = sc.bits;
      PEOPLE_STEPS.forEach(function (st, k) {
        cur = andBits(cur, evalRule(w, [ev(st.ev, win)]));
        bits.push(cur);
      });
      bits.shift();
      steps = PEOPLE_STEPS.map(function (s) { return { id: s.id, label: s.label }; });
      approx = !(w.profiles.evLast) && !isReal(w);
      // the first step is the audience itself so the first drop-off is "never got a message"
      steps.unshift({ id: 'audience', label: sc.label === 'Everyone' ? 'Everyone' : 'In ' + sc.label });
      bits.unshift(sc.bits);
    }
    var counts = bits.map(countBits), n0 = counts[0];
    if (n0 === 0) return { ok: true, ready: false, why: 'Nobody is in this audience yet.', steps: [], level: 'people' };
    var out = steps.map(function (s, k) {
      var r = k === 0 ? null : rateObj(counts[k], counts[k - 1]), all = k === 0 ? null : rateObj(counts[k], n0);
      return { id: s.id, label: s.label, count: counts[k], ofPrev: r, ofFirst: all, dropped: k === 0 ? 0 : counts[k - 1] - counts[k] };
    });
    var res = { ok: true, ready: true, level: 'people', scope: spec.scope || { kind: 'all' }, scopeLabel: sc.label, windowDays: win, steps: out, n: n0, approx: approx,
      overall: out.length > 1 ? out[out.length - 1].ofFirst : null, asOf: w.meta.tick, lineage: X.lineage(w, 'conversions', {}) };
    res.note = sc.campaign ? 'People enrolled in this campaign, not counting the 5% held out.' : 'Each step counts people who did that within the last ' + win + ' days and every step before it.' +
      (approx ? ' Sample data: open and click dates are approximate.' : '');
    var g = groupKeyFn(w, spec.breakdown);
    if (g) {
      var groups = {}, P = w.profiles;
      for (var q = 0; q < P.n; q++) {
        if (!bits[0][q]) continue;
        var key = g.col[q], row = groups[key] || (groups[key] = { key: key, label: g.label(key), counts: bits.map(function () { return 0; }) });
        for (var s2 = 0; s2 < bits.length; s2++) if (bits[s2][q]) row.counts[s2]++;
      }
      var list = Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) { return b.counts[0] - a.counts[0] || (a.label < b.label ? -1 : 1); });
      var big = [], small = { key: 'other', label: 'Smaller groups', counts: bits.map(function () { return 0; }), folded: 0 };
      list.forEach(function (r) { if (r.counts[0] >= MIN_GROUP) big.push(r); else { r.counts.forEach(function (c, k) { small.counts[k] += c; }); small.folded++; } });
      var rows = big.concat(small.folded ? [small] : []).map(function (r) {
        var last = r.counts[r.counts.length - 1], first = r.counts[0], ci = rateObj(last, first);
        return { key: r.key, label: r.label, n: first, counts: r.counts, final: ci, tooSmall: r.key === 'other' ? first < MIN_GROUP : false, folded: r.folded || 0,
          steps: r.counts.map(function (c, k) { return k === 0 ? null : rateObj(c, r.counts[k - 1]); }) };
      });
      res.breakdown = { by: spec.breakdown, name: g.name, rows: rows, minGroup: MIN_GROUP };
    }
    res._bits = bits;   // not serialised: drill-down reads these
    return res;
  };

  function messageFunnel(w, spec) {
    var F = MC.F, to = fin(spec.to) ? Math.min(spec.to, lastFull(w)) : lastFull(w), from = fin(spec.from) ? spec.from : to - 29, len = to - from + 1;
    var owned = MC.CH.OWNED, chs = spec.channel && spec.channel !== 'all' ? [spec.channel] : owned.slice();
    function tally(a, b, ch, ids) {
      var vals = { sent: 0, delivered: 0, opened: 0, clicked: 0, ordered: 0 }, filt = { channel: ch, campaignIds: ids };
      var map = { sent: 'sends', delivered: 'delivered', opened: 'opens', clicked: 'clicks', ordered: 'conversions' };
      Object.keys(map).forEach(function (k) { vals[k] = sumDays(dailySeries(w, map[k], a, b, filt), span(a, b)); });
      return vals;
    }
    function build(a, b, ch, ids) {
      var t = ch.length === 1 ? tally(a, b, ch[0], ids) : null;
      if (!t) {
        t = { sent: 0, delivered: 0, opened: 0, clicked: 0, ordered: 0 };
        ch.forEach(function (c) { var x = tally(a, b, c, ids); Object.keys(t).forEach(function (k) { t[k] += x[k]; }); });
      }
      var withOpen = !(ch.length === 1 && ch[0] === 'sms') && ch.indexOf('sms') < 0 && t.opened >= t.clicked;
      var ids2 = [['sent', 'Sent'], ['delivered', 'Delivered']].concat(withOpen ? [['opened', 'Opened']] : []).concat([['clicked', 'Clicked'], ['ordered', 'Ordered']]);
      return ids2.map(function (p, k) { return { id: p[0], label: p[1], count: t[p[0]] }; });
    }
    var cur = build(from, to, chs, spec.campaignIds), prevTo = from - 1, prevFrom = prevTo - len + 1;
    var prev = prevFrom >= T().DAY0 ? build(prevFrom, prevTo, chs, spec.campaignIds) : null;
    function decorate(steps) { return steps.map(function (s, k) { return assign({}, s, { ofPrev: k ? rateObj(s.count, steps[k - 1].count) : null, ofFirst: k ? rateObj(s.count, steps[0].count) : null, dropped: k ? Math.max(0, steps[k - 1].count - s.count) : 0 }); }); }
    cur = decorate(cur);
    if (!cur[0].count) return { ok: true, ready: false, level: 'messages', why: 'No messages were sent in these days yet.', steps: cur, from: from, to: to };
    var res = { ok: true, ready: true, level: 'messages', from: from, to: to, days: len, steps: cur, n: cur[0].count, channels: chs, asOf: w.meta.tick,
      note: 'Counts of messages, not people. Each rate is out of the step before it.', lineage: X.lineage(w, 'conversions', { from: from, to: to }) };
    if (prev && prev[0].count) {
      prev = decorate(prev);
      res.prev = { from: prevFrom, to: prevTo, steps: prev };
      var a = cur[cur.length - 1].ofFirst, b = prev[prev.length - 1].ofFirst;
      res.compare = { label: 'Orders per message sent', cur: a, prev: b, clear: a.lo > b.hi || a.hi < b.lo, dir: a.rate > b.rate ? 'up' : 'down' };
    }
    var by = spec.breakdown;
    if (by === 'channel' || by === 'campaign') {
      var keys = by === 'channel' ? owned.slice() : camps(w).filter(function (c) { return c.status !== 'draft'; }).map(function (c) { return c.id; }), rows = [];
      keys.forEach(function (k) {
        var st = by === 'channel' ? build(from, to, [k], spec.campaignIds) : build(from, to, chs, [k]);
        if (!st[0].count) return;
        st = decorate(st);
        rows.push({ key: k, label: by === 'channel' ? chLabel(k) : campName(w, k), n: st[0].count, steps: st, final: st[st.length - 1].ofFirst, tooSmall: st[0].count < MIN_GROUP });
      });
      rows.sort(function (a2, b2) { return b2.n - a2.n || (a2.label < b2.label ? -1 : 1); });
      res.breakdown = { by: by, name: by === 'channel' ? 'Channel' : 'Campaign', rows: rows, minGroup: MIN_GROUP };
    }
    return res;
  }

  /* ======================= cohorts and retention ======================= */
  X.COHORT_MEASURES = [{ value: 'repeat', label: 'Repeat buyers' }, { value: 'ltv', label: 'Spend per person' }, { value: 'active', label: 'Bought lately' }];
  function cohortKey(day, grain) {
    var m = T().monthOf(day);
    if (grain === 'week') { var start = day - dow(day), lbl = dayShort(start); return { key: 'w' + start, from: start, to: start + 6, label: 'Week of ' + lbl }; }
    return { key: 'm' + m.fromDay, from: m.fromDay, to: m.toDay, label: m.label || ('' + m.y + '-' + m.m) };
  }
  X.cohorts = function (w, o) {
    o = o || {};
    var grain = o.grain === 'week' ? 'week' : 'month', by = o.by === 'firstOrder' ? 'firstOrder' : 'signup', maxN = o.count || (grain === 'week' ? 10 : 6);
    var P = w.profiles, t = today(w), NV = (MC.data && MC.data.NEVER !== undefined) ? MC.data.NEVER : -9999, i;
    var orders = ledgerOrders(w);
    if (by === 'signup') {
      var any = false;
      for (i = 0; i < P.n; i++) if (P.tenure[i] > 0) { any = true; break; }
      if (!any) return { ok: true, ready: false, why: 'Sign-up dates are not in this workspace yet, so people cannot be grouped by when they joined. Connect your customer list with a created date, or group by first order.', by: by };
    } else if (!orders) {
      return { ok: true, ready: false, by: by, why: 'The date of a first order is not recorded: the history keeps each person’s latest messages and the orders they led to, not every order. Group by sign-up instead.' };
    }
    var groups = {}, order = [], first = {};
    if (by === 'firstOrder') orders.forEach(function (r) { if (first[r.i] === undefined) first[r.i] = r; });
    for (i = 0; i < P.n; i++) {
      var day;
      if (by === 'signup') { if (!(P.tenure[i] > 0)) continue; day = -P.tenure[i]; }
      else { if (first[i] === undefined) continue; day = Math.floor(first[i].tick / 24); }
      var ck = cohortKey(day, grain), g = groups[ck.key];
      if (!g) { g = groups[ck.key] = { key: ck.key, from: ck.from, to: ck.to, label: ck.label, people: [], n: 0 }; order.push(ck.key); }
      g.people.push(i); g.n++;
    }
    var list = order.map(function (k) { return groups[k]; }).sort(function (a, b) { return a.from - b.from; });
    // recent cohorts get a row each; older and tiny ones fold into "Earlier"
    var recent = list.slice(-maxN), older = list.slice(0, Math.max(0, list.length - maxN));
    var rowsIn = recent.slice();
    if (older.length) { var ppl = []; older.forEach(function (g2) { ppl = ppl.concat(g2.people); }); rowsIn.unshift({ key: 'earlier', from: older[0].from, to: older[older.length - 1].to, label: 'Earlier', people: ppl, n: ppl.length, folded: older.length }); }
    var small = { key: 'small', label: 'Too small to read', people: [], n: 0, folded: 0 }, rows = [];
    rowsIn.forEach(function (g3) { if (g3.n < MIN_GROUP && g3.key !== 'earlier') { small.people = small.people.concat(g3.people); small.n += g3.n; small.folded++; } else rows.push(g3); });
    if (small.folded) rows.push(small);
    function stats(g4) {
      var n = g4.n, ordered = 0, repeat = 0, active = 0, spend = 0, sp2 = 0, jj;
      for (jj = 0; jj < g4.people.length; jj++) {
        var p = g4.people[jj], oc = P.orders[p];
        if (oc > 0) ordered++;
        if (oc >= 2) repeat++;
        if (oc > 0 && P.lastOrder[p] !== NV && P.lastOrder[p] >= t - 30) active++;
        spend += P.spend[p]; sp2 += P.spend[p] * P.spend[p];
      }
      var m = n ? spend / n : 0, varr = n > 1 ? Math.max(0, (sp2 - n * m * m) / (n - 1)) : 0, se = n ? Math.sqrt(varr / n) : 0;
      return { n: n, ordered: rateObj(ordered, n), repeat: rateObj(repeat, ordered), active: rateObj(active, n), spend: { mean: m, lo: Math.max(0, m - Z95 * se), hi: m + Z95 * se, n: n } };
    }
    var outRows = rows.map(function (g5) {
      var st = stats(g5);
      return assign({ key: g5.key, label: g5.label, from: g5.from, to: g5.to, folded: g5.folded || 0, tooSmall: g5.key === 'small' ? false : g5.n < MIN_GROUP, isSmallBucket: g5.key === 'small' }, st);
    });
    // compare each cohort with the one before it
    var measure = o.measure || 'repeat';
    outRows.forEach(function (r, k) {
      var pr = null; for (var q = k - 1; q >= 0; q--) if (!outRows[q].isSmallBucket) { pr = outRows[q]; break; }
      if (!pr || r.isSmallBucket || r.tooSmall || pr.tooSmall) return;
      var a = measure === 'ltv' ? r.spend : (measure === 'active' ? r.active : r.repeat), b = measure === 'ltv' ? pr.spend : (measure === 'active' ? pr.active : pr.repeat);
      var av = measure === 'ltv' ? a.mean : a.rate, bv = measure === 'ltv' ? b.mean : b.rate;
      if (!fin(av) || !fin(bv)) return;
      var clear = a.lo > b.hi || a.hi < b.lo;
      r.vsPrev = { clear: clear, dir: av > bv ? 'higher' : 'lower', text: clear ? (av > bv ? 'Clearly higher than ' : 'Clearly lower than ') + pr.label : 'Not clearly different from ' + pr.label };
    });
    var res = { ok: true, ready: outRows.length > 0, by: by, grain: grain, measure: measure, rows: outRows, minGroup: MIN_GROUP, asOf: w.meta.tick, hasHistory: !!orders,
      note: by === 'signup' ? 'Orders and spend are to date. Older cohorts have had longer to buy, so compare cohorts of the same age.' : 'Grouped by the month of each person\'s first recorded order.',
      people: groups, _groups: rows };
    if (!outRows.length) res.why = 'Nobody has signed up in this window yet.';
    // retention matrix and spend-per-person curve need dated orders
    if (orders) res.matrix = retentionMatrix(w, rows.filter(function (g6) { return g6.key !== 'small' && g6.key !== 'earlier'; }), orders, grain, by);
    return res;
  };
  function retentionMatrix(w, groups, orders, grain, by) {
    var P = w.profiles, t = today(w), cols = grain === 'week' ? 8 : 6, step = grain === 'week' ? 7 : 30;
    var byPerson = {};
    orders.forEach(function (r) { (byPerson[r.i] || (byPerson[r.i] = [])).push(r); });
    var rows = groups.map(function (g) {
      var inG = {}; g.people.forEach(function (p) { inG[p] = 1; });
      var cells = [], cum = [];
      for (var c = 0; c < cols; c++) {
        var a = g.from + c * step, b = a + step - 1;
        if (a > t - 1) { cells.push({ ready: false }); cum.push({ ready: false }); continue; }
        var active = 0, rev = 0;
        g.people.forEach(function (p) {
          var os = byPerson[p] || [], hit = false;
          for (var q = 0; q < os.length; q++) {
            var d = Math.floor(os[q].tick / 24);
            if (d >= a && d <= b && !(c === 0 && by === 'firstOrder' && q === 0 && false)) hit = true;
            if (d >= g.from && d <= b) rev += os[q].rev;
          }
          if (hit) active++;
        });
        cells.push({ ready: true, rate: rateObj(active, g.n) });
        cum.push({ ready: true, mean: g.n ? rev / g.n : 0 });
      }
      return { key: g.key, label: g.label, n: g.n, cells: cells, ltv: cum, tooSmall: g.n < MIN_GROUP };
    });
    return { cols: cols, step: step, unit: grain === 'week' ? 'week' : 'month', rows: rows };
  }

  /* ======================= drill-down: the people, sends and orders behind a number ======================= */
  var OUTCOME_WORD = { enrolled: 'were in', opened: 'opened', clicked: 'clicked', ordered: 'ordered', reached: 'got a message from' };
  function campaignPeople(w, cid, outcome) {
    var sc = scopeBits(w, { kind: 'campaign', id: cid });
    if (!sc) return null;
    var E = sc.enroll, o = new Uint8Array(sc.bits.length);
    for (var i = 0; i < o.length; i++) {
      if (!sc.bits[i]) continue;
      var fl = E.flags[i];
      if (outcome === 'enrolled' || outcome === 'reached') o[i] = 1;
      else if (outcome === 'opened') o[i] = (fl & 1) ? 1 : 0;
      else if (outcome === 'clicked') o[i] = (fl & 2) ? 1 : 0;
      else if (outcome === 'ordered') o[i] = ((fl & 4) || E.rev[i] > 0) ? 1 : 0;
    }
    return { bits: o, camp: sc.campaign };
  }
  function sendsByCampaign(w, from, to, f) {
    var rows = [], map = f && f.map || 'sends', ch = f && f.channel;
    camps(w).forEach(function (c) {
      if (c.status === 'draft') return;
      var chs = ch && ch !== 'all' ? [ch] : (f && f.owned ? MC.CH.OWNED : [undefined]), n = 0;
      chs.forEach(function (c1) { n += sumDays(dailySeries(w, map, from, to, { campaignIds: [c.id], channel: c1 }), span(from, to)); });
      if (n > 0) rows.push({ id: c.id, label: c.name, n: n });
    });
    return rows.sort(function (a, b) { return b.n - a.n || (a.label < b.label ? -1 : 1); });
  }
  // drill(world, spec) -> {ok, kind:'people', title, sentence, total, rows, more, ids, canSave, exact, note, asOf, byCampaign?, compare?}
  X.drill = function (w, spec) {
    spec = spec || {};
    var res, title, P = w.profiles, t = today(w);
    if (spec.who === 'step') {
      var f = X.funnel(w, { level: 'people', scope: spec.scope, windowDays: spec.windowDays });
      if (!f.ok || !f.ready) return { ok: false, why: f.why || 'There are no people here yet.' };
      var k = spec.step | 0, bits = f._bits;
      if (k < 0 || k >= bits.length) return { ok: false, why: 'That step does not exist.' };
      var drop = spec.mode === 'dropped', who = drop ? notBits(bits[k - 1], bits[k]) : bits[k], stepLabel = f.steps[k].label.toLowerCase();
      title = drop ? 'Dropped before "' + f.steps[k].label + '"' : f.steps[k].label;
      res = peopleResult(w, who, { extra: { title: title, sentence: drop ? num(countBits(who)) + ' of the ' + num(f.steps[k - 1].count) + ' people who ' + f.steps[k - 1].label.toLowerCase() + ' did not reach "' + f.steps[k].label + '".' : num(f.steps[k].count) + ' people reached "' + f.steps[k].label + '".',
        exact: true, scopeLabel: f.scopeLabel, windowDays: f.windowDays, matches: f.steps[k].count, audienceName: (drop ? 'Dropped before ' + stepLabel : 'Reached ' + stepLabel) + ' · ' + f.scopeLabel } });
      if (!drop && k === 0) res.sentence = num(res.total) + ' people in ' + f.scopeLabel + '.';
      return res;
    }
    if (spec.who === 'campaign') {
      var cp = campaignPeople(w, spec.campaignId, spec.outcome || 'enrolled');
      if (!cp) return { ok: false, why: 'That campaign has no enrolled people yet.' };
      var wd = OUTCOME_WORD[spec.outcome] || 'were in';
      return peopleResult(w, cp.bits, { extra: { title: spec.outcome === 'ordered' ? 'Orders from ' + cp.camp.name : 'People who ' + wd + ' ' + cp.camp.name, exact: true,
        sentence: num(countBits(cp.bits)) + ' people ' + wd + ' ' + cp.camp.name + '. The 5% held out are not counted.', audienceName: 'People who ' + wd + ' ' + cp.camp.name } });
    }
    if (spec.who === 'cohort') {
      var co = X.cohorts(w, { by: spec.by, grain: spec.grain, count: spec.count, measure: spec.measure });
      if (!co.ok || !co.ready) return { ok: false, why: co.why || 'No cohort here yet.' };
      var grp = null; (co._groups || []).forEach(function (g) { if (g.key === spec.key) grp = g; });
      if (!grp) return { ok: false, why: 'That cohort is not shown any more.' };
      var cb = new Uint8Array(P.n), pick = spec.part || 'all';
      grp.people.forEach(function (p) {
        var oc = P.orders[p];
        if (pick === 'all' || (pick === 'ordered' && oc > 0) || (pick === 'repeat' && oc >= 2) || (pick === 'never' && oc === 0)) cb[p] = 1;
      });
      var word = { all: 'Everyone in', ordered: 'Buyers from', repeat: 'Repeat buyers from', never: 'Never ordered, from' }[pick];
      return peopleResult(w, cb, { extra: { title: word + ' ' + grp.label, exact: true, sentence: num(countBits(cb)) + ' people. ' + (pick === 'all' ? 'The ' + num(grp.n) + ' people in this cohort.' : 'Of the ' + num(grp.n) + ' people in this cohort.'), audienceName: word + ' ' + grp.label + ' cohort' } });
    }
    if (spec.who === 'day') return drillDay(w, spec);
    if (spec.who === 'messages') {
      var rng = { from: fin(spec.from) ? spec.from : lastFull(w) - 29, to: fin(spec.to) ? spec.to : lastFull(w) };
      var maps = { sent: 'sends', delivered: 'delivered', opened: 'opens', clicked: 'clicks', ordered: 'conversions' };
      var rows = sendsByCampaign(w, rng.from, rng.to, { map: maps[spec.step] || spec.metric || 'sends', channel: spec.channel, owned: true }), total = rows.reduce(function (a, r) { return a + r.n; }, 0);
      var stepName = { sent: 'sent', delivered: 'delivered', opened: 'opened', clicked: 'clicked', ordered: 'ordered' }[spec.step] || 'counted';
      return { ok: true, kind: 'sends', title: 'Messages ' + stepName + ', ' + dayRange(rng.from, rng.to), sentence: num(total) + ' ' + (spec.step === 'ordered' ? 'orders' : 'messages') + ' ' + (spec.step === 'ordered' ? 'came' : 'were ' + stepName) + ' from ' + rows.length + (rows.length === 1 ? ' campaign' : ' campaigns') + '. Pick one to see the people.',
        total: total, byCampaign: rows.map(function (r) { return { id: r.id, label: r.label, n: r.n, outcome: spec.step === 'ordered' ? 'ordered' : (spec.step === 'clicked' ? 'clicked' : (spec.step === 'opened' ? 'opened' : 'reached')) }; }), rows: [], ids: [], canSave: false, exact: true, asOf: w.meta.tick,
        note: 'People are listed per campaign: the daily totals count messages, and each campaign keeps its own record of who opened, clicked and ordered.' };
    }
    if (spec.who === 'segment') {
      var sb = memberBits(w, spec.segmentId);
      if (!sb) return { ok: false, why: 'That audience has no people yet.' };
      return peopleResult(w, sb, { extra: { title: 'People in ' + ((w.segments.byId[spec.segmentId] || {}).name || 'this audience'), exact: true, sentence: num(countBits(sb)) + ' people.', audienceName: (w.segments.byId[spec.segmentId] || {}).name + ' (copy)' } });
    }
    return { ok: false, why: 'I do not know how to open that number yet.' };
  };

  // A chart point: one day, optionally one campaign or channel. Always shows where the number came from (sends by campaign); lists people
  // exactly when per-person history exists, and says so when it only has a close match.
  function drillDay(w, spec) {
    var d = spec.day, m = X.metric(spec.metric || 'revenue'), campIds = spec.campaignIds, ch = spec.channel;
    if (!fin(d)) return { ok: false, why: 'Pick a day.' };
    var outcome = spec.outcome || ({ revenue: 'ordered', conversions: 'ordered', clicks: 'clicked', roas: 'ordered', convRate: 'ordered', ctr: 'clicked', openRate: 'opened', sends: 'reached', unsubs: 'unsubscribed', unsubRate: 'unsubscribed' })[m ? m.id : 'revenue'] || 'ordered';
    var metricForRows = ({ ordered: 'conversions', clicked: 'clicks', opened: 'opens', reached: 'sends', unsubscribed: 'unsubs' })[outcome];
    var rows = sendsByCampaign(w, d, d, { map: metricForRows, channel: ch }).filter(function (r) { return !campIds || !campIds.length || campIds.indexOf(r.id) >= 0; });
    var P = w.profiles, bits = new Uint8Array(P.n), exact = false, note = null, i;
    var kindMap = { ordered: 'ordered', clicked: 'clicked', opened: 'opened', reached: 'delivered' }, lg = kindMap[outcome] ? ledgerPeople(w, { kind: kindMap[outcome], fromTick: d * 24, toTick: d * 24 + 23, channel: ch && ch !== 'all' ? ch : undefined }) : null;
    if (lg && lg.idx) {
      var okIds = campIds && campIds.length ? campIds : null;
      if (okIds) {
        bits = new Uint8Array(P.n);
        okIds.forEach(function (cid) { var q = ledgerPeople(w, { kind: kindMap[outcome], fromTick: d * 24, toTick: d * 24 + 23, campaignId: cid, channel: ch && ch !== 'all' ? ch : undefined }); if (q) q.idx.forEach(function (x) { bits[x] = 1; }); });
      } else lg.idx.forEach(function (x) { bits[x] = 1; });
      exact = lg.complete !== false;
      note = (outcome === 'ordered' ? 'Orders credited to a campaign message. ' : '') + (exact ? '' : 'Older than the history kept for each person, so some people may be missing. ');
      if (!note) note = null;
    } else if (outcome === 'ordered') {
      var NV = (MC.data && MC.data.NEVER !== undefined) ? MC.data.NEVER : -9999;
      for (i = 0; i < P.n; i++) if (P.lastOrder[i] === d && P.lastOrder[i] !== NV) bits[i] = 1;
      note = 'These are people whose most recent order was on this day. Anyone who has ordered again since is not listed.';
    } else if (outcome === 'reached') {
      for (i = 0; i < P.n; i++) for (var j = 0; j < 8; j++) { var k2 = i * 8 + j; if (P.touchC[k2] >= 0 && Math.floor(P.touchT[k2] / 24) === d) { bits[i] = 1; break; } }
      note = 'People who got a message on this day, among each person\'s latest 8 messages.';
    } else {
      note = 'People for ' + (outcome === 'clicked' ? 'clicks' : outcome === 'opened' ? 'opens' : 'this') + ' on a single day are not recorded here. The campaigns below show where it came from.';
    }
    var total = countBits(bits), word = { ordered: 'ordered', clicked: 'clicked', opened: 'opened', reached: 'got a message', unsubscribed: 'unsubscribed' }[outcome];
    var res = total ? peopleResult(w, bits, { extra: {} }) : { ok: true, kind: 'people', total: 0, rows: [], more: 0, ids: [], canSave: false, asOf: w.meta.tick };
    var all = rows.reduce(function (a, r) { return a + r.n; }, 0), mm = X.metric(spec.metric || 'revenue');
    res.title = (mm ? mm.label : 'Activity') + ' on ' + dayShort(d);
    res.sentence = (spec.valueText ? spec.valueText + ' on ' + dayShort(d) + '. ' : '') + (total ? num(total) + ' ' + (total === 1 ? 'person ' : 'people ') + word + (exact ? '' : ', as far as is recorded') + '. ' : '') + (all ? num(all) + (outcome === 'ordered' ? ' orders' : outcome === 'reached' ? ' messages' : ' ' + metricForRows) + ' from ' + rows.length + (rows.length === 1 ? ' campaign.' : ' campaigns.') : 'Nothing is recorded for this day yet.');
    res.exact = exact; res.note = note; res.byCampaign = rows.map(function (r) { return { id: r.id, label: r.label, n: r.n, outcome: outcome === 'unsubscribed' ? 'enrolled' : outcome }; });
    res.audienceName = 'People who ' + (word || 'were active') + ' on ' + dayShort(d);
    res.day = d;
    var prevD = d - 7, ps = dailySeries(w, spec.metric || 'revenue', prevD, d, { campaignIds: campIds, channel: ch });
    if (fin(ps[prevD]) && fin(ps[d])) res.compare = { label: 'The same weekday last week (' + dayShort(prevD) + ')', cur: ps[d], prev: ps[prevD], text: X.formatValue(spec.metric || 'revenue', ps[prevD]), curText: X.formatValue(spec.metric || 'revenue', ps[d]) };
    res.metric = spec.metric || 'revenue';
    return res;
  }

  // Save the people behind a number as an audience: one logged action, undoable.
  X.saveAudience = function (w, drillResult, name) {
    if (!drillResult || !drillResult.ids || !drillResult.ids.length) return { ok: false, error: 'There is nobody to save yet.' };
    var nm = String(name || drillResult.audienceName || 'Saved from Results').trim().slice(0, 60);
    return MC.store.dispatch({ type: 'segment/createStatic', payload: { name: nm, source: 'csv', ids: drillResult.ids, label: nm, rows: drillResult.ids.length } });
  };

  /* ======================= logged actions (world.explore) ======================= */
  function defineActions() {
    var C = MC.catalog;
    if (!C || !C.define || C.get('explore/ruleSet')) return;
    function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
    function roleErr(ctx, perm, what) { return C.can && ctx.user && !C.can(ctx.by, perm) ? 'Your role can’t ' + what + '.' : null; }
    function put(world, patch, ctx) {
      var s = slice(world);
      world.explore = assign({}, s, patch, { ver: (s.ver || 0) + 1, updatedBy: ctx.origin, updatedTick: ctx.tick });
    }
    function ruleName(world, r) { var m = X.metric(r.metric); return (m ? m.label : r.metric) + ' alert'; }
    C.define('explore/ruleSet', {
      by: ['user', 'agent:*'], label: 'Save an alert rule', entity: function () { return undefined; },
      validate: function (world, p, ctx) {
        var e = roleErr(ctx, 'settings', 'change alert rules'); if (e) return e;
        if (!isObj(p) || !LOCAL[p.metric]) return 'Pick something to watch.';
        if (!(p.sensitivity >= 1 && p.sensitivity <= 5 && Math.floor(p.sensitivity) === p.sensitivity)) return 'Sensitivity is 1 to 5.';
        if (p.channel !== undefined && p.channel !== null && (!MC.CH || MC.CH.ALL.indexOf(p.channel) < 0)) return 'Unknown channel.';
        if ((slice(world).rules || []).length >= 24 && !p.id) return 'That is a lot of rules. Remove some first.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var s = slice(world), rules = X.rules(world).filter(function (r) { return !r.auto || true; }).map(function (r) { return assign({}, r, { auto: undefined }); });
        var id = p.id || ('r-' + (function () { world.seq = (world.seq || 0) + 1; return world.seq; })());
        var rule = { id: id, metric: p.metric, sensitivity: p.sensitivity, on: p.on !== false };
        if (p.channel) rule.channel = p.channel;
        var found = false;
        rules = rules.map(function (r) { if (r.id === id || (!p.id && r.metric === p.metric && !r.channel === !p.channel && (r.channel || null) === (p.channel || null))) { found = true; return assign({}, rule, { id: r.id }); } return r; });
        if (!found) { rules.push(rule); ctx.created.push(id); }
        put(world, { rules: rules, touchedRules: true }, ctx);
      },
      inverse: function (world) { var s = slice(world); return [{ type: 'explore/rulesRestore', payload: { rules: JSON.parse(JSON.stringify(s.rules || [])), touched: !!s.touchedRules } }]; },
      describe: function (world, p) { return 'You ' + (p.on === false ? 'turned off' : 'saved') + ' the ' + ruleName(world, p).toLowerCase(); }
    });
    C.define('explore/rulesRestore', {
      by: ['user'], label: 'Restore alert rules', entity: function () { return undefined; },
      validate: function (world, p) { return isObj(p) && Array.isArray(p.rules) ? null : 'Missing rules.'; },
      reduce: function (world, p, ctx) { put(world, { rules: p.rules, touchedRules: !!p.touched }, ctx); },
      inverse: function (world) { var s = slice(world); return [{ type: 'explore/rulesRestore', payload: { rules: JSON.parse(JSON.stringify(s.rules || [])), touched: !!s.touchedRules } }]; },
      describe: function () { return 'You undid a change to alert rules'; }
    });
    C.define('explore/ruleRemove', {
      by: ['user'], label: 'Remove an alert rule', entity: function () { return undefined; },
      validate: function (world, p, ctx) {
        var e = roleErr(ctx, 'settings', 'change alert rules'); if (e) return e;
        return isObj(p) && X.rules(world).some(function (r) { return r.id === p.id; }) ? null : 'That rule no longer exists.';
      },
      reduce: function (world, p, ctx) { put(world, { rules: X.rules(world).filter(function (r) { return r.id !== p.id; }).map(function (r) { return assign({}, r, { auto: undefined }); }), touchedRules: true }, ctx); },
      inverse: function (world) { var s = slice(world); return [{ type: 'explore/rulesRestore', payload: { rules: JSON.parse(JSON.stringify(s.rules || [])), touched: !!s.touchedRules } }]; },
      describe: function (world, p) { var r = X.rules(world).filter(function (x) { return x.id === p.id; })[0]; return 'You removed the ' + (r ? ruleName(world, r).toLowerCase() : 'alert rule'); }
    });
    C.define('explore/capSet', {
      by: ['user'], label: 'Limit alerts per week', entity: function () { return undefined; },
      validate: function (world, p, ctx) {
        var e = roleErr(ctx, 'settings', 'change the alert limit'); if (e) return e;
        return isObj(p) && fin(p.perWeek) && Math.floor(p.perWeek) === p.perWeek && p.perWeek >= 1 && p.perWeek <= 20 ? null : 'Pick 1 to 20 alerts a week.';
      },
      reduce: function (world, p, ctx) { put(world, { cap: p.perWeek }, ctx); },
      inverse: function (world) { return [{ type: 'explore/capSet', payload: { perWeek: X.cap(world) } }]; },
      describe: function (world, p) { return 'You limited alerts to ' + p.perWeek + ' a week'; }
    });
    C.define('explore/viewSave', {
      by: ['user'], label: 'Save a funnel or cohort view', entity: function () { return undefined; },
      validate: function (world, p) {
        if (!isObj(p) || (p.kind !== 'funnel' && p.kind !== 'cohort')) return 'Save a funnel or a cohort view.';
        if (typeof p.name !== 'string' || !p.name.trim()) return 'Give the view a name.';
        if (p.name.length > 60) return 'Names are limited to 60 characters.';
        if (!isObj(p.spec)) return 'Missing the view settings.';
        if ((slice(world).views || []).length >= 40) return 'That is a lot of saved views. Remove some first.';
        return null;
      },
      reduce: function (world, p, ctx) {
        world.seq = (world.seq || 0) + 1;
        var id = 'xv-' + world.seq, v = { id: id, kind: p.kind, name: p.name.trim(), spec: JSON.parse(JSON.stringify(p.spec)), tick: ctx.tick, by: ctx.by || null };
        put(world, { views: (slice(world).views || []).concat([v]) }, ctx);
        ctx.created.push(id);
      },
      inverse: function () { return [{ type: 'explore/viewRemove', payload: { id: '$created:0' } }]; },
      describe: function (world, p) { return 'You saved the ' + p.kind + ' view “' + p.name + '”'; }
    });
    C.define('explore/viewRemove', {
      by: ['user'], label: 'Remove a saved view', entity: function () { return undefined; },
      validate: function (world, p) { return isObj(p) && (slice(world).views || []).some(function (v) { return v.id === p.id; }) ? null : 'That view no longer exists.'; },
      reduce: function (world, p, ctx) { put(world, { views: (slice(world).views || []).filter(function (v) { return v.id !== p.id; }) }, ctx); },
      inverse: function (world, p) {
        var v = (slice(world).views || []).filter(function (x) { return x.id === p.id; })[0];
        return v ? [{ type: 'explore/viewSave', payload: { kind: v.kind, name: v.name, spec: v.spec } }] : [];
      },
      describe: function () { return 'You removed a saved view'; }
    });
    if (C.UNDO_TABLE) {
      C.UNDO_TABLE['explore/ruleSet'] = ['setting', 'restores the previous alert rules'];
      C.UNDO_TABLE['explore/rulesRestore'] = ['setting', 'restores the alert rules'];
      C.UNDO_TABLE['explore/ruleRemove'] = ['setting', 'brings the alert rule back'];
      C.UNDO_TABLE['explore/capSet'] = ['setting', 'restores the previous limit'];
      C.UNDO_TABLE['explore/viewSave'] = ['create', 'removes the saved view'];
      C.UNDO_TABLE['explore/viewRemove'] = ['setting', 'brings the saved view back'];
    }
  }
  defineActions();

  /* ======================= opening the drill-down from any chart, and loading the view ======================= */
  var drillSubs = [], drillCur = null, viewLoad = null, hosts = [];
  X.drillState = function () { return drillCur; };
  X.drillSubscribe = function (fn) { drillSubs.push(fn); return function () { var i = drillSubs.indexOf(fn); if (i >= 0) drillSubs.splice(i, 1); }; };
  function drillEmit() { drillSubs.slice().forEach(function (fn) { try { fn(drillCur); } catch (e) { if (window.console) console.error(e); } }); }
  // Any chart: MC.explore.drillOpen({who:'day', day, metric, valueText}) | {who:'campaign', campaignId, outcome} | {who:'step', ...} | {who:'messages', ...}
  X.drillOpen = function (spec, opener) { drillCur = { spec: spec, opener: opener || null }; drillEmit(); X.loadView(); };
  X.drillClose = function () { var o = drillCur && drillCur.opener; drillCur = null; drillEmit(); if (o && o.focus) { try { o.focus(); } catch (e) { /* gone */ } } };
  X.loadView = function () {
    if (MC.views && MC.views.explore) return Promise.resolve();
    if (viewLoad) return viewLoad;
    if (typeof document === 'undefined') return Promise.resolve();
    var q = '?v=' + encodeURIComponent(MC.BUILD || '0');
    viewLoad = Promise.all([
      new Promise(function (ok, bad) { var sc = document.createElement('script'); sc.src = 'js/views/explore.js' + q; sc.onload = ok; sc.onerror = function () { viewLoad = null; bad(new Error('Could not load this view')); }; document.body.appendChild(sc); }),
      new Promise(function (ok) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/views/explore.css' + q; l.onload = ok; l.onerror = ok; document.head.appendChild(l); })
    ]);
    return viewLoad;
  };
  // <MC.explore.DrillHost /> sits once in the app shell; it renders nothing until something asks for a drill-down.
  X.DrillHost = function DrillHost() {
    var R = window.React, h = MC.html, st = R.useState(drillCur), cur = st[0], set = st[1], rd = R.useState(!!(MC.ui && MC.ui.DrillDown)), ready = rd[0], setReady = rd[1];
    var me = R.useRef({}), lead = R.useState(false), isLead = lead[0], setLead = lead[1];
    R.useEffect(function () {   // only the first mounted host draws the panel (the shell's, or the Explore page's when used alone)
      hosts.push(me.current); setLead(hosts[0] === me.current);
      var off = X.drillSubscribe(function (c) { set(c); setLead(hosts[0] === me.current); });
      return function () { off(); var i = hosts.indexOf(me.current); if (i >= 0) hosts.splice(i, 1); };
    }, []);
    R.useEffect(function () { if (cur && !ready) X.loadView().then(function () { setReady(true); }, function () { /* the panel says it could not load */ }); }, [cur, ready]);
    if (!cur || !ready || !isLead || !MC.ui.DrillDown) return null;
    return h`<${MC.ui.DrillDown} spec=${cur.spec} onClose=${X.drillClose} />`;
  };
  // <MC.explore.Mount /> (what Results → Explore renders): loads the view on first use.
  X.Mount = function Mount(p) {
    var R = window.React, h = MC.html, st = R.useState(!!(MC.views && MC.views.explore)), ready = st[0], setReady = st[1], er = R.useState(null);
    R.useEffect(function () { if (!ready) X.loadView().then(function () { setReady(true); }, function (e) { er[1](String(e.message || e)); }); }, [ready]);
    if (er[0]) return h`<p role="alert">${er[0]}</p>`;
    if (!ready) return h`<p className="ex-muted">Loading…</p>`;
    return h`<${MC.views.explore} ...${p} />`;
  };
})();
