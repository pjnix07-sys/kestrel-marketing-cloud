/* Marketing Cloud - MC.reports: the report builder, dashboards and scheduled digests (Phase 6, lane M2; docs/GAPS-PLAN.md F2, F3).
   A report is a saved SPEC (metrics, one breakdown, filters, date range, compare period, chart choice); the numbers are always computed
   live from the world (MC.select.series over the same facts every other Results number reads), never stored. A dashboard is a grid of
   saved reports with dashboard-level filters. A digest schedules a report or dashboard by email and skips periods where nothing changed.
   State: world.reports = { reports, dashboards, digests }, each { byId, order }. It changes only through the logged catalog actions
   defined at the bottom: report/save, report/remove, dashboard/save, dashboard/remove, digest/save, digest/remove, digest/result.
   Metrics come from MC.dict when it exists (name, definition, version, good direction, minimum sample); a built-in table of the same
   metrics is the fallback and also holds how each metric is computed from the daily series.
   Pure and deterministic: no clocks, no randomness. Digest runs ride the world clock (MC.reports.tick, called by MC.engine.advance). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var R = MC.reports = MC.reports || {};
  var assign = Object.assign;

  function U() { return MC.util; }
  function T() { return MC.time; }
  function SEL() { return MC.select || {}; }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function isInt(x) { return isNum(x) && Math.floor(x) === x; }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function str(x) { return typeof x === 'string' ? x : ''; }
  function clone(o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function today(w) { return Math.floor(w.meta.tick / 24); }
  function DAY0() { return T().DAY0; }
  function CHN() { return (MC.CH && MC.CH.ALL) || ['email', 'sms', 'push', 'social', 'web']; }
  function chLabel(ch) { return (MC.CH && MC.CH.LABEL && MC.CH.LABEL[ch]) || ch; }
  var DASH = '—', MINUS = '−';

  /* ======================= metrics ======================= */
  // num/den: the series metric(s) the value is built from (a rate is sum(num) / sum(den) over the period, never an average of days).
  // credited: revenue counted only where a campaign is credited (the same last-touch figure every campaign page shows).
  R.METRICS = [
    { id: 'revenue', label: 'Revenue', unit: 'money', series: 'revenue', good: 'up', plain: 'All store orders in the period.' },
    { id: 'revenue_credited', label: 'Revenue credited to campaigns', unit: 'money', series: 'revenue', credited: true, good: 'up',
      plain: 'Orders credited last-touch to a campaign within 7 days of a message or ad.' },
    { id: 'conversions', label: 'Conversions', unit: 'count', series: 'conversions', good: 'up', plain: 'Orders from people a campaign reached.' },
    { id: 'reactivations', label: 'Reactivations', unit: 'count', series: 'react', good: 'up', plain: 'Lapsed customers who ordered again after a campaign.' },
    { id: 'sends', label: 'Messages sent', unit: 'count', series: 'sends', good: 'neutral', plain: 'Messages and ad impressions sent.' },
    { id: 'delivered', label: 'Delivered', unit: 'count', series: 'delivered', good: 'up', plain: 'Messages that arrived.' },
    { id: 'opens', label: 'Opens', unit: 'count', series: 'opens', good: 'up', plain: 'Messages opened.' },
    { id: 'clicks', label: 'Clicks', unit: 'count', series: 'clicks', good: 'up', plain: 'Clicks on a link in a message or ad.' },
    { id: 'unsubs', label: 'Unsubscribes', unit: 'count', series: 'unsubs', good: 'down', plain: 'People who opted out.' },
    { id: 'spend', label: 'Spend', unit: 'money', series: 'cost', good: 'neutral', plain: 'Money spent on sending and ads.' },
    { id: 'roas', label: 'Return on spend', unit: 'ratio', num: 'revenue', den: 'cost', credited: true, minDen: 100, good: 'up',
      plain: 'Credited revenue for every dollar spent.' },
    { id: 'ctr', label: 'Click rate', unit: 'rate', num: 'clicks', den: 'sends', minDen: 200, good: 'up', plain: 'Clicks per message sent.' },
    { id: 'open_rate', label: 'Open rate', unit: 'rate', num: 'opens', den: 'delivered', minDen: 200, good: 'up', plain: 'Opens per message delivered.' },
    { id: 'cvr', label: 'Conversion rate', unit: 'rate', num: 'conversions', den: 'sends', minDen: 200, good: 'up', plain: 'Conversions per message sent.' },
    { id: 'unsub_rate', label: 'Unsubscribe rate', unit: 'rate', num: 'unsubs', den: 'delivered', minDen: 200, good: 'down', plain: 'Unsubscribes per message delivered.', dp: 2 }
  ];
  var METRIC_BY = {};
  R.METRICS.forEach(function (m) { METRIC_BY[m.id] = m; });
  // A metric entry as the builder shows it. MC.dict (lane M1) wins for name, definition, version, good direction and minimum sample.
  function dictEntry(id, w) {
    try { var D = MC.dict; if (D && typeof D.get === 'function') { var e = D.get(id, w || curWorld()); if (e && typeof e === 'object') return e; } } catch (err) { /* the built-in table is the fallback */ }
    return null;
  }
  function curWorld() { try { return MC.store && MC.store.getState ? MC.store.getState() : null; } catch (e) { return null; } }
  R.metric = function (id, w) {
    var m = METRIC_BY[id];
    if (!m) return null;
    var d = dictEntry(id, w);
    if (!d) return assign({ version: 1, from: 'built-in' }, m);
    return assign({}, m, { label: str(d.name) || m.label, plain: str(d.definition) || m.plain, version: isNum(d.effVersion) ? d.effVersion : (isNum(d.version) ? d.version : 1),
      good: d.good === 'flat' ? 'neutral' : (d.good || m.good), minDen: d.min && isNum(d.min.n) ? d.min.n : m.minDen, minText: d.min ? d.min.text : null, from: 'metric dictionary', formula: d.formula });
  };
  R.metricIds = function () { return R.METRICS.map(function (m) { return m.id; }); };
  var LEGACY = { credited: 'revenue_credited', react: 'reactivations', cost: 'spend', openRate: 'open_rate', convRate: 'cvr', unsubRate: 'unsub_rate', orders: 'conversions' };
  function mid(x) { return LEGACY[x] || x; }
  R.isMetric = function (id) { return !!METRIC_BY[id]; };
  R.metricLabel = function (id) { var m = R.metric(id); return m ? m.label : String(id); };
  // Where a report's numbers come from (MC.dict.lineage), one entry per metric: { id, name, text, quality, path[], sources[] }.
  R.lineage = function (w, spec) {
    var out = [];
    R.norm(spec).metrics.forEach(function (id) {
      var l = null; try { l = MC.dict && MC.dict.lineage ? MC.dict.lineage(w, id, {}) : null; } catch (e) { l = null; }
      if (l) out.push({ id: id, name: l.name, text: l.text, quality: l.quality, staleSince: l.staleSince, path: l.path || [], sources: l.sources || [] });
    });
    return out;
  };

  function fmtMoney(n, compact) { return MC.fmt.money(n, { compact: compact !== false && Math.abs(n) >= 10000 }); }
  function fmtNum(n) { return MC.fmt.num(n, { compact: Math.abs(n) >= 10000 }); }
  // Format a metric value (the one place report numbers become text).
  R.format = function (id, v) {
    var m = METRIC_BY[id] || {};
    if (!isNum(v)) return DASH;
    if (m.unit === 'money') return fmtMoney(v);
    if (m.unit === 'ratio') return MC.fmt.ratio(v, 2);
    if (m.unit === 'rate') return MC.fmt.pct(v, m.dp || 1);
    return fmtNum(v);
  };
  R.formatDelta = function (id, cur, prev) {
    var m = METRIC_BY[id] || {};
    if (!isNum(cur) || !isNum(prev)) return DASH;
    if (m.unit === 'rate') return MC.fmt.pp(cur - prev);
    if (!(prev > 0)) return cur > 0 ? 'new' : DASH;
    return MC.fmt.delta((cur - prev) / prev, 0);
  };

  /* ======================= dimensions, ranges, filters ======================= */
  R.DIMS = [
    { id: 'none', label: 'Nothing (one total)', plain: 'in total' },
    { id: 'day', label: 'Day', plain: 'by day', time: true },
    { id: 'week', label: 'Week', plain: 'by week', time: true },
    { id: 'month', label: 'Month', plain: 'by month', time: true },
    { id: 'campaign', label: 'Campaign', plain: 'by campaign' },
    { id: 'channel', label: 'Channel', plain: 'by channel' },
    { id: 'goal', label: 'Goal', plain: 'by goal' },
    { id: 'audience', label: 'Audience', plain: 'by audience' },
    { id: 'offer', label: 'Offer', plain: 'by offer' },
    { id: 'program', label: 'Program or one-off', plain: 'by program' }
  ];
  var DIM_BY = {};
  R.DIMS.forEach(function (d) { DIM_BY[d.id] = d; });
  R.isTimeDim = function (d) { return !!(DIM_BY[d] && DIM_BY[d].time); };
  var OFFER_LABEL = { none: 'No offer', freeship: 'Free shipping', pct15: '15% off', pct25: '25% off', gift: 'Free gift' };
  R.RANGES = [{ days: 7, label: 'Last 7 days' }, { days: 14, label: 'Last 14 days' }, { days: 30, label: 'Last 30 days' },
    { days: 60, label: 'Last 60 days' }, { days: 90, label: 'Last 90 days' }, { days: 'mtd', label: 'This month so far' }, { days: 'all', label: 'All history' }];

  R.defaultSpec = function () {
    return { metrics: ['revenue'], dim: 'none', filters: { campaignIds: [], channel: 'all', goalId: '', audienceId: '', offer: '' },
      range: { days: 30 }, compare: 'prev', chart: 'auto', asOfDay: null };
  };
  // Complete spec from anything (unknown or missing parts take the defaults); never throws.
  R.norm = function (s) {
    var d = R.defaultSpec();
    if (!isObj(s)) return d;
    var metrics = (Array.isArray(s.metrics) ? s.metrics : (s.metric ? [s.metric] : [])).map(mid).filter(function (m, i, a) { return METRIC_BY[m] && a.indexOf(m) === i; }).slice(0, 3);
    var f = isObj(s.filters) ? s.filters : {};
    var rg = isObj(s.range) ? s.range : {};
    var range;
    if (isInt(rg.from) && isInt(rg.to) && rg.to >= rg.from) range = { from: rg.from, to: rg.to };
    else if (rg.days === 'all' || rg.days === 'mtd') range = { days: rg.days };
    else range = { days: isInt(rg.days) && rg.days >= 1 && rg.days <= 365 ? rg.days : 30 };
    return {
      metrics: metrics.length ? metrics : d.metrics,
      dim: DIM_BY[s.dim] ? s.dim : 'none',
      filters: {
        campaignIds: (Array.isArray(f.campaignIds) ? f.campaignIds : []).filter(function (x) { return typeof x === 'string'; }).slice(0, 40),
        channel: f.channel && CHN().indexOf(f.channel) >= 0 ? f.channel : 'all',
        goalId: str(f.goalId).slice(0, 60), audienceId: str(f.audienceId).slice(0, 60),
        offer: OFFER_LABEL[f.offer] && f.offer !== '' ? f.offer : ''
      },
      range: range, compare: s.compare === 'none' ? 'none' : 'prev',
      chart: ['auto', 'line', 'bar', 'table'].indexOf(s.chart) >= 0 ? s.chart : 'auto',
      asOfDay: isInt(s.asOfDay) ? s.asOfDay : null
    };
  };
  R.specErr = function (s) {
    if (!isObj(s)) return 'A report needs a metric to show.';
    if (!Array.isArray(s.metrics) || !s.metrics.length || s.metrics.length > 3) return 'Pick one to three metrics.';
    for (var i = 0; i < s.metrics.length; i++) if (!METRIC_BY[s.metrics[i]]) return 'Unknown metric ' + s.metrics[i] + '.';
    if (s.dim !== undefined && !DIM_BY[s.dim]) return 'Pick a breakdown from the list.';
    if (s.compare !== undefined && s.compare !== 'prev' && s.compare !== 'none') return 'Compare with the previous period, or not at all.';
    if (s.range !== undefined) {
      var r = s.range;
      if (!isObj(r)) return 'Pick a date range.';
      if (r.from !== undefined || r.to !== undefined) { if (!(isInt(r.from) && isInt(r.to) && r.to >= r.from)) return 'The date range must end after it starts.'; }
      else if (!(r.days === 'all' || r.days === 'mtd' || (isInt(r.days) && r.days >= 1 && r.days <= 365))) return 'Pick a date range of 1 to 365 days.';
    }
    if (s.filters !== undefined) {
      var f = s.filters;
      if (!isObj(f)) return 'Filters must be a list of choices.';
      if (f.channel !== undefined && f.channel !== 'all' && CHN().indexOf(f.channel) < 0) return 'Pick a channel from the list.';
      if (f.campaignIds !== undefined && (!Array.isArray(f.campaignIds) || f.campaignIds.length > 40)) return 'Pick up to 40 campaigns.';
    }
    if (s.chart !== undefined && ['auto', 'line', 'bar', 'table'].indexOf(s.chart) < 0) return 'Pick a chart type from the list.';
    return null;
  };

  /* ======================= what the filters mean ======================= */
  function liveCampaigns(w) {
    return w.campaigns.order.map(function (id) { return w.campaigns.byId[id]; }).filter(function (c) { return c && c.status !== 'draft'; });
  }
  function goalMap(w) {   // missionId -> campaign ids
    var out = {}, ms = (w.missions && w.missions.order) || sortedKeys(w.missions && w.missions.byId);
    ms.forEach(function (id) {
      var m = w.missions.byId[id], ids = [];
      try { if (MC.metrics && MC.metrics.mission) ids = (MC.metrics.mission(w, id) || {}).campaignIds || []; } catch (e) { ids = []; }
      if (m && ids.length) out[id] = ids.filter(function (x) { return w.campaigns.byId[x]; });
    });
    return out;
  }
  R.goals = function (w) {
    var gm = goalMap(w);
    return sortedKeys(gm).map(function (id) { return { id: id, label: (w.missions.byId[id] || {}).title || id }; });
  };
  R.audiences = function (w) {
    var seen = {}, out = [];
    liveCampaigns(w).forEach(function (c) {
      var s = c.segmentId && w.segments.byId[c.segmentId];
      if (s && !seen[s.id]) { seen[s.id] = 1; out.push({ id: s.id, label: s.name }); }
    });
    return out.sort(function (a, b) { return a.label < b.label ? -1 : 1; });
  };
  R.campaigns = function (w) { return liveCampaigns(w).map(function (c) { return { id: c.id, label: c.name, status: c.status }; }); };
  // Campaign ids the filters keep, or null when no campaign filter is on.
  function filterIds(w, f) {
    var ids = null;
    function meet(list) { ids = ids === null ? list.slice() : ids.filter(function (x) { return list.indexOf(x) >= 0; }); }
    if (f.campaignIds && f.campaignIds.length) meet(f.campaignIds.filter(function (x) { return w.campaigns.byId[x]; }));
    if (f.goalId) meet(goalMap(w)[f.goalId] || []);
    if (f.audienceId) meet(liveCampaigns(w).filter(function (c) { return c.segmentId === f.audienceId; }).map(function (c) { return c.id; }));
    if (f.offer) meet(liveCampaigns(w).filter(function (c) { return (c.offer || 'none') === f.offer; }).map(function (c) { return c.id; }));
    return ids;
  }

  /* ======================= period maths ======================= */
  // The report's "today" is the last complete day + 1; asOfDay pins it (shared links).
  function endDay(w, spec) { var t = isInt(spec.asOfDay) ? Math.min(spec.asOfDay, today(w)) : today(w); return t - 1; }
  R.resolveRange = function (w, spec) {
    var last = endDay(w, spec), r = spec.range, from, to, days;
    if (isInt(r.from)) { from = r.from; to = Math.min(r.to, last); }
    else if (r.days === 'all') { from = DAY0(); to = last; }
    else if (r.days === 'mtd') { var m = T().monthOf(last); from = Math.max(DAY0(), m.fromDay); to = last; }
    else { to = last; from = to - r.days + 1; }
    from = Math.max(DAY0(), from);
    days = to - from + 1;
    var prev = null;
    if (spec.compare === 'prev' && days >= 1) {
      var pt = from - 1, pf = pt - days + 1;
      if (pf >= DAY0()) prev = { from: pf, to: pt, days: days };
    }
    return { from: from, to: to, days: Math.max(0, days), prev: prev, asOfDay: last + 1 };
  };
  function dayText(d) { return T().dayLabel(d, { style: 'short' }); }
  R.rangeText = function (rg) {
    if (!rg || rg.days < 1) return 'no complete days yet';
    return rg.days === 1 ? dayText(rg.from) : dayText(rg.from) + ' to ' + dayText(rg.to);
  };
  function rangeWords(spec, rg) {
    var r = spec.range;
    if (isInt(r.from)) return dayText(rg.from) + ' to ' + dayText(rg.to);
    if (r.days === 'all') return 'all history';
    if (r.days === 'mtd') return 'this month so far';
    return r.days === 1 ? 'yesterday' : 'the last ' + r.days + ' days';
  }

  /* ======================= computing a report ======================= */
  // Daily values of one series metric under a filter; array indexed by day - from.
  function daily(w, sm, from, to, f, credited) {
    var q = { metric: sm, fromDay: from, toDay: to };
    if (f.campaignIds && f.campaignIds.length) q.campaignIds = f.campaignIds;
    if (f.channel && f.channel !== 'all') q.channel = f.channel;
    if (credited) q.campaignsOnly = true;
    var pts = SEL().series(w, q), out = [], byDay = {}, d;
    for (var i = 0; i < pts.length; i++) byDay[pts[i].day] = pts[i].value;
    for (d = from; d <= to; d++) out.push(isNum(byDay[d]) ? byDay[d] : 0);
    return out;
  }
  function sum(a, i0, i1) { var s = 0; for (var i = i0; i <= i1; i++) s += a[i] || 0; return s; }
  // One metric over a day window, as { v, n } (n: the denominator or count the value stands on).
  function valueOf(m, comp, i0, i1) {
    if (m.den) {
      var den = sum(comp.den, i0, i1), num = sum(comp.num, i0, i1);
      return { v: den > 0 ? num / den : null, n: den, num: num, den: den, thin: den < (m.minDen || 0) };
    }
    var v = sum(comp.val, i0, i1);
    return { v: v, n: v, thin: false };
  }
  function components(w, m, from, to, f) {
    if (m.den) return { num: daily(w, m.num, from, to, f, m.credited), den: daily(w, m.den, from, to, f, false) };
    return { val: daily(w, m.series, from, to, f, m.credited) };
  }

  // The groups a breakdown splits into: [{ key, label, f: filter overrides, ids }]
  function groupsFor(w, spec, ids) {
    var dim = spec.dim, f = spec.filters, camps = liveCampaigns(w), out = [];
    function inScope(c) { return ids === null || ids.indexOf(c.id) >= 0; }
    function ofIds(list) { return list.filter(inScope).map(function (c) { return c.id; }); }
    if (dim === 'campaign') {
      camps.filter(inScope).forEach(function (c) { out.push({ key: c.id, label: c.name, ids: [c.id], link: { kind: 'campaign', id: c.id } }); });
    } else if (dim === 'channel') {
      CHN().filter(function (ch) { return f.channel === 'all' || f.channel === ch; }).forEach(function (ch) { out.push({ key: ch, label: chLabel(ch), ids: ids, channel: ch }); });
    } else if (dim === 'goal') {
      var gm = goalMap(w), used = {};
      sortedKeys(gm).forEach(function (id) {
        var list = gm[id].filter(function (x) { return ids === null || ids.indexOf(x) >= 0; });
        list.forEach(function (x) { used[x] = 1; });
        if (list.length) out.push({ key: id, label: (w.missions.byId[id] || {}).title || id, ids: list, link: { kind: 'goal', id: id } });
      });
      var rest = ofIds(camps).filter(function (x) { return !used[x]; });
      if (rest.length) out.push({ key: '_none', label: 'Not part of a goal', ids: rest });
    } else if (dim === 'audience') {
      var by = {};
      camps.filter(inScope).forEach(function (c) { var k = c.segmentId || '_none'; (by[k] = by[k] || []).push(c.id); });
      sortedKeys(by).forEach(function (k) { var s = w.segments.byId[k]; out.push({ key: k, label: s ? s.name : 'No audience', ids: by[k], link: s ? { kind: 'audience', id: k } : null }); });
    } else if (dim === 'offer') {
      var bo = {};
      camps.filter(inScope).forEach(function (c) { var k = c.offer || 'none'; (bo[k] = bo[k] || []).push(c.id); });
      sortedKeys(bo).forEach(function (k) { out.push({ key: k, label: OFFER_LABEL[k] || k, ids: bo[k] }); });
    } else if (dim === 'program') {
      var pr = [], one = [];
      camps.filter(inScope).forEach(function (c) { (c.program ? pr : one).push(c.id); });
      if (pr.length) out.push({ key: 'program', label: 'Always-on programs', ids: pr });
      if (one.length) out.push({ key: 'oneoff', label: 'One-off campaigns', ids: one });
    }
    return out;
  }
  function bucketsFor(w, spec, rg) {   // time buckets over [from, to]: [{ key, label, i0, i1, partial }]
    var out = [], from = rg.from, to = rg.to, d;
    if (spec.dim === 'day') {
      for (d = from; d <= to; d++) out.push({ key: 'd' + d, label: dayText(d), i0: d - from, i1: d - from, x: d });
    } else if (spec.dim === 'week') {
      for (var e = to; e - 6 >= from; e -= 7) out.unshift({ key: 'w' + e, label: dayText(e - 6) + EN() + dayText(e), i0: e - 6 - from, i1: e - from, x: e });
    } else if (spec.dim === 'month') {
      d = from;
      while (d <= to) {
        var m = T().monthOf(d), end = Math.min(m.toDay, to);
        out.push({ key: 'm' + m.y + '-' + m.m, label: m.label, i0: d - from, i1: end - from, x: d, partial: m.fromDay < from || m.toDay > to });
        d = end + 1;
      }
    }
    return out;
  }
  function EN() { return '–'; }

  /* The result: { ok, empty, reason, range, prev, metrics[], rows[], total, points[], notes[], asOfDay, asOfTick, lineage[] }
     rows[i] = { key, label, link, cells: { metricId: { v, p, n, thin, delta } } }; time dims also fill points (same shape, plus x). */
  R.run = function (w, specIn) {
    var spec = R.norm(specIn), rg = R.resolveRange(w, spec);
    var res = { ok: true, empty: null, spec: spec, range: rg, notes: [], asOfDay: rg.asOfDay, asOfTick: spec.asOfDay !== null ? rg.asOfDay * 24 : w.meta.tick, metrics: spec.metrics.map(function (id) { return R.metric(id, w); }),
      rows: [], points: [], total: {}, timeDim: R.isTimeDim(spec.dim) };
    if (rg.days < 1) { res.empty = 'There are no complete days to report on yet. Check back tomorrow.'; return res; }
    var ids = filterIds(w, spec.filters);
    if (ids !== null && !ids.length) { res.empty = 'No campaigns match these filters. Widen a filter to see numbers.'; return res; }
    var baseF = { campaignIds: ids || [], channel: spec.filters.channel };
    var N = rg.days, hasPrev = !!rg.prev;
    if (spec.compare === 'prev' && !hasPrev) res.notes.push('There is not enough earlier history to compare with, so the previous period is left out.');
    // One window covers current + previous so each component is read once per group.
    var span = hasPrev ? { from: rg.prev.from, to: rg.to } : { from: rg.from, to: rg.to };
    var off = rg.from - span.from;   // index of the current window start inside the span
    function cellsFor(f) {
      var out = {};
      spec.metrics.forEach(function (id) {
        var m = R.metric(id, w), comp = components(w, m, span.from, span.to, f);
        var cur = valueOf(m, comp, off, off + N - 1), prv = hasPrev ? valueOf(m, comp, 0, N - 1) : null;
        out[id] = { v: cur.v, n: cur.n, thin: cur.thin, p: prv ? prv.v : null, pn: prv ? prv.n : null, pthin: prv ? prv.thin : false, comp: comp };
      });
      return out;
    }
    function strip(c) { var o = {}; Object.keys(c).forEach(function (k) { if (k !== 'comp') o[k] = c[k]; }); return o; }
    function stripAll(cells) { var o = {}; Object.keys(cells).forEach(function (k) { o[k] = strip(cells[k]); }); return o; }
    var tot = cellsFor(baseF);
    res.total = stripAll(tot);
    if (res.timeDim) {
      var bks = bucketsFor(w, spec, rg);
      bks.forEach(function (b) {
        var cells = {};
        spec.metrics.forEach(function (id) {
          var m = R.metric(id, w), comp = tot[id].comp, cur = valueOf(m, comp, off + b.i0, off + b.i1);
          var prv = hasPrev && b.i0 >= 0 ? valueOf(m, comp, b.i0, b.i1) : null;
          cells[id] = { v: cur.v, n: cur.n, thin: cur.thin, p: prv && !b.partial ? prv.v : null };
        });
        res.points.push({ key: b.key, label: b.label, x: b.x, d0: rg.from + b.i0, d1: rg.from + b.i1, partial: !!b.partial, cells: cells });
      });
      res.rows = res.points.map(function (p) { return { key: p.key, label: p.label, cells: p.cells, partial: p.partial, d0: p.d0, d1: p.d1 }; });
      if (spec.dim === 'week' && bks.length && bks[0].i0 > 0) res.notes.push('Weeks are whole 7-day blocks counted back from ' + dayText(rg.to) + '; the first ' + bks[0].i0 + ' days are not shown.');
      if (res.points.some(function (p) { return p.partial; })) res.notes.push('A month marked "so far" has only some of its days in this range.');
    } else if (spec.dim !== 'none') {
      var groups = groupsFor(w, spec, ids), rows = [];
      groups.forEach(function (g) {
        var f = { campaignIds: g.ids || [], channel: g.channel ? g.channel : baseF.channel };
        if (spec.dim !== 'channel' && g.ids && !g.ids.length) return;
        var cells = stripAll(cellsFor(f));
        rows.push({ key: g.key, label: g.label, link: g.link || null, cells: cells, ids: g.ids || null });
      });
      var first = spec.metrics[0];
      rows = rows.filter(function (r) {   // keep rows with any activity in either period
        return spec.metrics.some(function (id) { var c = r.cells[id]; return (isNum(c.v) && c.v !== 0) || (isNum(c.p) && c.p !== 0) || (c.n || 0) > 0; });
      });
      rows.sort(function (a, b) { var x = isNum(b.cells[first].v) ? b.cells[first].v : -Infinity, y = isNum(a.cells[first].v) ? a.cells[first].v : -Infinity; return (x - y) || (a.label < b.label ? -1 : 1); });
      if (rows.length > 15) { res.notes.push('Showing the top 15 of ' + rows.length + ' by ' + R.metricLabel(first).toLowerCase() + '.'); rows = rows.slice(0, 15); }
      // Revenue not credited to a campaign: store totals minus the sum of the rows (additive metrics, no campaign filter).
      var addRest = ids === null && ['campaign', 'channel', 'goal', 'audience', 'offer', 'program'].indexOf(spec.dim) >= 0;
      if (addRest && rows.length) {
        var rest = { key: '_rest', label: 'Not credited to a campaign', cells: {}, rest: true }, any = false;
        spec.metrics.forEach(function (id) {
          var m = METRIC_BY[id], t = res.total[id];
          if (m.den || id !== 'revenue' || !isNum(t.v)) { rest.cells[id] = { v: null, n: 0, thin: false, p: null }; return; }
          var s = 0, sp = 0, hp = true;
          rows.forEach(function (r) { s += r.cells[id].v || 0; if (isNum(r.cells[id].p)) sp += r.cells[id].p; else hp = false; });
          var v = Math.max(0, t.v - s);
          rest.cells[id] = { v: v, n: v, thin: false, p: hp && isNum(t.p) ? Math.max(0, t.p - sp) : null };
          if (v > 0.5) any = true;
        });
        if (any) rows.push(rest);
      }
      res.rows = rows;
    }
    // Deltas
    function addDelta(c, id) {
      var m = METRIC_BY[id];
      if (!isNum(c.v) || !isNum(c.p)) { c.delta = null; c.change = null; return; }
      c.delta = c.v - c.p;
      c.change = m.unit === 'rate' ? c.v - c.p : (c.p > 0 ? (c.v - c.p) / c.p : null);
    }
    spec.metrics.forEach(function (id) { addDelta(res.total[id], id); });
    res.rows.forEach(function (r) { spec.metrics.forEach(function (id) { addDelta(r.cells[id], id); }); });
    res.points.forEach(function (r) { spec.metrics.forEach(function (id) { addDelta(r.cells[id], id); }); });
    var any2 = spec.metrics.some(function (id) { var c = res.total[id]; return (c.n || 0) > 0 || (isNum(c.v) && c.v !== 0); });
    if (!any2) res.empty = 'Nothing was recorded for ' + rangeWords(spec, rg) + ' with these choices yet.';
    if (!res.timeDim && spec.dim !== 'none' && !res.rows.length && !res.empty) res.empty = 'No ' + (DIM_BY[spec.dim].label.toLowerCase()) + ' has numbers for ' + rangeWords(spec, rg) + '.';
    if (spec.metrics.some(function (id) { return res.total[id].thin; })) res.notes.push('A rate with too few messages behind it is shown as "too few to read".');
    return res;
  };

  /* ======================= words: title, summary, chart choice ======================= */
  function list(a) { return a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function lower(s) { return s.charAt(0).toLowerCase() + s.slice(1); }
  function upper(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function filterWords(w, spec) {
    var f = spec.filters, out = [];
    if (f.channel && f.channel !== 'all') out.push('on ' + chLabel(f.channel));
    if (f.campaignIds && f.campaignIds.length) {
      var names = f.campaignIds.map(function (id) { var c = w && w.campaigns.byId[id]; return c ? c.name : id; });
      out.push('for ' + (names.length > 2 ? names.length + ' campaigns' : list(names)));
    }
    if (f.goalId) { var g = w && w.missions && w.missions.byId[f.goalId]; out.push('for the goal “' + (g ? g.title : f.goalId) + '”'); }
    if (f.audienceId) { var s = w && w.segments.byId[f.audienceId]; out.push('for ' + (s ? s.name : f.audienceId)); }
    if (f.offer) out.push('with ' + lower(OFFER_LABEL[f.offer] || f.offer));
    return out;
  }
  // The plain-sentence title. "Revenue by channel on Email, over the last 30 days, compared with the 30 days before."
  R.title = function (w, specIn) {
    var spec = R.norm(specIn), names = spec.metrics.map(function (id, i) { var l = R.metricLabel(id); return i ? lower(l) : l; });
    var s = names[0];
    if (names.length > 1) s = list(names);
    var dim = DIM_BY[spec.dim];
    if (spec.dim === 'none') s += '';
    else if (dim) s += ' ' + dim.plain;
    var fw = filterWords(w, spec);
    if (fw.length) s += ' ' + fw.join(' ');
    var r = spec.range, tail;
    if (isInt(r.from)) tail = 'from ' + dayText(r.from) + ' to ' + dayText(r.to);
    else if (r.days === 'all') tail = 'across all history';
    else if (r.days === 'mtd') tail = 'this month so far';
    else tail = 'over the last ' + r.days + ' days';
    s += (spec.dim === 'none' && !fw.length ? ' ' : ', ') + tail;
    if (spec.compare === 'prev') s += ', compared with ' + (isInt(r.from) ? 'the period before' : (r.days === 'all' || r.days === 'mtd' ? 'the period before' : 'the ' + r.days + ' days before'));
    return upper(s);
  };
  // A one-sentence reading of the numbers (also the dashboard tile line).
  R.summary = function (w, res) {
    if (!res || res.empty) return res && res.empty ? res.empty : 'Not enough data yet.';
    var spec = res.spec, id = spec.metrics[0], m = R.metric(id), c = res.total[id], lab = m.label;
    var when = rangeWords(spec, res.range);
    if (!isNum(c.v) || c.thin) return lab + ' has too few messages behind it to read for ' + when + '.';
    var s = lab + ' was ' + R.format(id, c.v) + ' in ' + when;
    if (isNum(c.p)) {
      var ch = c.change;
      if (isNum(ch) && Math.abs(m.unit === 'rate' ? ch * 100 : ch * 100) < 0.5) s += ', about the same as the period before';
      else if (m.unit === 'rate') s += ', ' + (c.v > c.p ? 'up ' : 'down ') + MC.fmt.pp(Math.abs(c.v - c.p)).replace('+', '').replace(MINUS, '') + ' on the period before';
      else if (isNum(ch)) s += ', ' + (ch > 0 ? 'up ' : 'down ') + MC.fmt.pct(Math.abs(ch), 0) + ' on the ' + (res.range.prev ? res.range.prev.days : '') + ' days before';
      else s += ', up from nothing in the period before';
    }
    s += '.';
    var rows = res.rows.filter(function (r) { return !r.rest && isNum(r.cells[id].v); });
    if (!res.timeDim && spec.dim !== 'none' && rows.length > 1 && !m.den && c.v > 0) {
      var top = rows[0], share = top.cells[id].v / c.v;
      if (share > 0.01) s += ' ' + top.label + ' led with ' + MC.fmt.pct(share, 0) + '.';
    } else if (!res.timeDim && spec.dim !== 'none' && rows.length > 1 && m.den) {
      var best = rows.filter(function (r) { return !r.cells[id].thin; })[0];
      if (best) s += ' ' + best.label + ' was highest at ' + R.format(id, best.cells[id].v) + '.';
    } else if (res.timeDim && res.points.length > 2 && !m.den) {
      var pk = res.points.filter(function (p) { return !p.partial; }).sort(function (a, b) { return (b.cells[id].v || 0) - (a.cells[id].v || 0); })[0];
      if (pk && pk.cells[id].v > 0) s += ' The best ' + DIM_BY[spec.dim].label.toLowerCase() + ' was ' + pk.label + '.';
    }
    return s;
  };
  // The chart for a report: { kind: 'line' | 'bar' | 'table', orient, why }. The form follows the data (docs: dataviz skill):
  // a time breakdown is a line (columns for a few weeks or months), a category is a ranked bar, one total gets its trend line.
  R.chartFor = function (res) {
    var spec = res.spec, pick = spec.chart;
    var rows = res.timeDim ? res.points.length : res.rows.length;
    var auto;
    if (res.empty) return { kind: 'none', why: res.empty };
    if (res.timeDim) auto = spec.dim === 'day' || rows > 12 ? { kind: 'line', why: 'A line follows a number through time.' } : { kind: 'bar', orient: 'v', why: 'Columns compare a few whole ' + spec.dim + 's.' };
    else if (spec.dim === 'none') auto = { kind: 'trend', why: 'One total, with how it moved day by day.' };
    else auto = rows > 15 ? { kind: 'table', why: 'More categories than a chart can label.' } : { kind: 'bar', orient: 'h', why: 'Bars rank categories by size.' };
    if (pick === 'table') return { kind: 'table', why: 'You chose the table.' };
    if (pick === 'line' && (res.timeDim || spec.dim === 'none')) return { kind: 'line', why: 'You chose a line.' };
    if (pick === 'bar' && !res.timeDim && spec.dim === 'none') return { kind: 'table', why: 'A single total has nothing to compare in bars.' };
    if (pick === 'bar') return { kind: 'bar', orient: res.timeDim ? 'v' : 'h', why: 'You chose bars.' };
    if (pick === 'line' && !res.timeDim) return assign({}, auto, { note: 'Lines connect points in time, so categories stay as bars.' });
    return auto;
  };
  // Daily series for a "trend" (one total) report: current and previous aligned by day index.
  R.trend = function (w, res) {
    var spec = res.spec, rg = res.range, ids = filterIds(w, spec.filters), f = { campaignIds: ids || [], channel: spec.filters.channel };
    return spec.metrics.map(function (id) {
      var m = METRIC_BY[id], span = { from: rg.prev ? rg.prev.from : rg.from, to: rg.to }, comp = components(w, m, span.from, span.to, f), off = rg.from - span.from, pts = [], prv = [];
      for (var i = 0; i < rg.days; i++) {
        var cur = valueOf(m, comp, off + i, off + i);
        pts.push({ x: rg.from + i, y: isNum(cur.v) ? cur.v : null });
        if (rg.prev) { var pv = valueOf(m, comp, i, i); prv.push({ x: rg.from + i, y: isNum(pv.v) ? pv.v : null, day: rg.prev.from + i }); }
      }
      return { id: id, label: m.label, points: pts, prev: prv };
    });
  };

  /* ======================= table model (screen, CSV and print share it) ======================= */
  R.table = function (res) {
    var spec = res.spec, cols = [{ key: 'label', label: res.timeDim ? DIM_BY[spec.dim].label : (spec.dim === 'none' ? 'Total' : DIM_BY[spec.dim].label), align: 'left' }];
    spec.metrics.forEach(function (id) {
      var lab = R.metricLabel(id);
      cols.push({ key: id, label: lab, metric: id });
      if (res.range.prev) { cols.push({ key: id + '.p', label: lab + ', previous', metric: id, prev: true }); cols.push({ key: id + '.d', label: lab + ', change', metric: id, change: true }); }
    });
    var src = res.timeDim ? res.points : res.rows, rows = [];
    function cellText(id, c, kind) {
      if (kind === 'p') return c.pthin || !isNum(c.p) ? DASH : R.format(id, c.p);
      if (kind === 'd') return c.thin || !isNum(c.p) ? DASH : R.formatDelta(id, c.v, c.p);
      return c.thin ? 'too few to read' : R.format(id, c.v);
    }
    function raw(id, c, kind) {
      if (kind === 'p') return isNum(c.p) && !c.pthin ? c.p : '';
      if (kind === 'd') return isNum(c.change) && !c.thin ? c.change : '';
      return isNum(c.v) && !c.thin ? c.v : '';
    }
    function rowOf(label, cells, extra) {
      var t = { label: label }, r = { label: label };
      spec.metrics.forEach(function (id) {
        var c = cells[id] || {};
        t[id] = cellText(id, c, 'v'); r[id] = raw(id, c, 'v');
        if (res.range.prev) { t[id + '.p'] = cellText(id, c, 'p'); r[id + '.p'] = raw(id, c, 'p'); t[id + '.d'] = cellText(id, c, 'd'); r[id + '.d'] = raw(id, c, 'd'); }
      });
      return assign({ text: t, raw: r }, extra || {});
    }
    src.forEach(function (r) { rows.push(rowOf(r.label + (r.partial ? ' (so far)' : ''), r.cells, { key: r.key, link: r.link || null, rest: !!r.rest, d0: r.d0, d1: r.d1 })); });
    if (!res.timeDim && spec.dim !== 'none' && rows.length) rows.push(rowOf('All of it', res.total, { key: '_total', total: true }));
    if (spec.dim === 'none') rows = [rowOf('Total for ' + rangeWords(spec, res.range), res.total, { key: '_total', total: true })];
    return { columns: cols, rows: rows };
  };
  function csvCell(v) { var s = String(v === null || v === undefined ? '' : v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  // CSV of exactly the on-screen table (raw numbers; change as a fraction). Starts with the title and the as-of day as comment-free rows.
  R.csv = function (w, res) {
    var t = R.table(res), out = [t.columns.map(function (c) { return csvCell(c.label); }).join(',')];
    t.rows.forEach(function (r) { out.push(t.columns.map(function (c) { return csvCell(c.key === 'label' ? r.raw.label : r.raw[c.key]); }).join(',')); });
    return out.join('\r\n') + '\r\n';
  };

  /* ======================= drill-down: the people, sends or orders behind a number (MC.explore, lane M4) ======================= */
  var DRILL_METRIC = { revenue: 'revenue', revenue_credited: 'revenue', conversions: 'conversions', reactivations: 'conversions', sends: 'sends', delivered: 'sends', opens: 'clicks', clicks: 'clicks', unsubs: 'unsubs',
    spend: 'cost', roas: 'roas', ctr: 'ctr', open_rate: 'openRate', cvr: 'convRate', unsub_rate: 'unsubRate' };
  var DRILL_STEP = { revenue: 'ordered', revenue_credited: 'ordered', conversions: 'ordered', reactivations: 'ordered', roas: 'ordered', cvr: 'ordered', clicks: 'clicked', ctr: 'clicked', opens: 'opened', open_rate: 'opened', delivered: 'delivered' };
  // The MC.explore.drillOpen spec for one row (or day) of a result and one metric; null when there is nothing to open.
  R.drillSpec = function (res, row, metricId) {
    var spec = res.spec, step = DRILL_STEP[metricId] || 'sent', rg = res.range, c = row && row.cells && row.cells[metricId];
    var vt = row ? row.label + ': ' + R.metricLabel(metricId) + ' ' + (c ? R.format(metricId, c.v) : '') : R.metricLabel(metricId);
    if (!row || row.rest) return null;
    if (res.timeDim) {
      if (spec.dim === 'day') return { who: 'day', day: row.d0, metric: DRILL_METRIC[metricId] || 'revenue', valueText: vt };
      return { who: 'messages', from: row.d0, to: row.d1, step: step, valueText: vt };
    }
    if (spec.dim === 'campaign') return { who: 'campaign', campaignId: row.key, outcome: step === 'ordered' || step === 'clicked' || step === 'opened' ? step : 'enrolled', valueText: vt };
    if (spec.dim === 'audience' && row.key !== '_none') return { who: 'segment', segmentId: row.key, valueText: vt };
    if (spec.dim === 'channel') return { who: 'messages', from: rg.from, to: rg.to, step: step, channel: row.key, valueText: vt };
    return { who: 'messages', from: rg.from, to: rg.to, step: step, valueText: vt };
  };
  R.drillSpecDay = function (res, day, metricId) { return { who: 'day', day: day, metric: DRILL_METRIC[metricId] || 'revenue', valueText: R.metricLabel(metricId) + ', ' + dayText(day) }; };

  /* ======================= share links ======================= */
  // #analytics/reports/<encoded spec> : the spec, pinned to the as-of day, so the link reproduces the same numbers.
  R.shareSpec = function (w, specIn) {
    var spec = R.norm(specIn), rg = R.resolveRange(w, spec);
    spec = clone(spec);
    spec.asOfDay = rg.asOfDay;
    return spec;
  };
  R.shareHash = function (w, spec) { return 'analytics/reports/' + encodeURIComponent(JSON.stringify(R.compact(R.shareSpec(w, spec)))); };
  R.compact = function (spec) {
    var s = R.norm(spec), o = { m: s.metrics, d: s.dim, r: s.range, c: s.compare };
    var f = {};
    if (s.filters.campaignIds.length) f.k = s.filters.campaignIds;
    if (s.filters.channel !== 'all') f.h = s.filters.channel;
    if (s.filters.goalId) f.g = s.filters.goalId;
    if (s.filters.audienceId) f.a = s.filters.audienceId;
    if (s.filters.offer) f.o = s.filters.offer;
    if (Object.keys(f).length) o.f = f;
    if (s.chart !== 'auto') o.t = s.chart;
    if (s.asOfDay !== null) o.z = s.asOfDay;
    return o;
  };
  R.expand = function (o) {
    if (!isObj(o)) return null;
    var f = isObj(o.f) ? o.f : {};
    return R.norm({ metrics: o.m, dim: o.d, range: o.r, compare: o.c, chart: o.t, asOfDay: o.z === undefined ? null : o.z,
      filters: { campaignIds: f.k, channel: f.h, goalId: f.g, audienceId: f.a, offer: f.o } });
  };
  R.parseShare = function (token) {
    try { return R.expand(JSON.parse(decodeURIComponent(String(token || '')))); } catch (e) { return null; }
  };

  /* ======================= "Build me a report on..." ======================= */
  var METRIC_WORDS = [
    ['return on ad spend', 'roas'], ['return on spend', 'roas'], ['roas', 'roas'],
    ['unsubscribe rate', 'unsub_rate'], ['unsub rate', 'unsub_rate'], ['opt-out rate', 'unsub_rate'], ['unsubscribes', 'unsubs'], ['unsubscribed', 'unsubs'], ['unsubs', 'unsubs'], ['opt-outs', 'unsubs'],
    ['click rate', 'ctr'], ['click-through rate', 'ctr'], ['ctr', 'ctr'], ['open rate', 'open_rate'],
    ['conversion rate', 'cvr'], ['cvr', 'cvr'], ['reactivations', 'reactivations'], ['reactivated', 'reactivations'], ['win-backs', 'reactivations'], ['winbacks', 'reactivations'],
    ['conversions', 'conversions'], ['conversion', 'conversions'], ['orders', 'conversions'],
    ['messages sent', 'sends'], ['emails sent', 'sends'], ['sends', 'sends'], ['sent', 'sends'], ['delivered', 'delivered'], ['opens', 'opens'], ['clicks', 'clicks'],
    ['spend', 'spend'], ['cost', 'spend'], ['budget spent', 'spend'],
    ['revenue credited to campaigns', 'revenue_credited'], ['credited revenue', 'revenue_credited'], ['campaign revenue', 'revenue_credited'], ['revenue credited', 'revenue_credited'],
    ['all orders revenue', 'revenue'], ['store revenue', 'revenue'], ['total revenue', 'revenue'], ['overall revenue', 'revenue'], ['revenue', '?revenue'], ['sales', '?revenue']
  ];
  var DIM_WORDS = [
    ['by day', 'day'], ['per day', 'day'], ['daily', 'day'], ['each day', 'day'], ['over time', 'day'], ['by week', 'week'], ['per week', 'week'], ['weekly', 'week'], ['each week', 'week'],
    ['by month', 'month'], ['per month', 'month'], ['monthly', 'month'], ['by campaign', 'campaign'], ['per campaign', 'campaign'], ['each campaign', 'campaign'],
    ['by channel', 'channel'], ['per channel', 'channel'], ['each channel', 'channel'], ['by goal', 'goal'], ['per goal', 'goal'],
    ['by audience', 'audience'], ['by segment', 'audience'], ['per audience', 'audience'], ['by offer', 'offer'], ['per offer', 'offer'],
    ['by program', 'program'], ['programs vs', 'program'], ['by journey', 'program']
  ];
  var CH_WORDS = [['sms', 'sms'], ['text message', 'sms'], ['texts', 'sms'], ['push', 'push'], ['email', 'email'], ['emails', 'email'], ['social', 'social'], ['web ads', 'web'], ['web', 'web']];
  function norm(s) { return String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9%$'\- ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function has(text, phrase) { return (' ' + text + ' ').indexOf(' ' + phrase + ' ') >= 0; }
  function strip2(text, phrase) { return (' ' + text + ' ').replace(' ' + phrase + ' ', ' ').trim(); }
  function nameWords(s) { return norm(s).split(' ').filter(function (x) { return x.length > 2 && ['the', 'and', 'for', 'series'].indexOf(x) < 0; }); }
  var PERIOD_WORDS = [
    [/\blast (\d+) days?\b/, function (m) { return { days: +m[1] }; }], [/\bpast (\d+) days?\b/, function (m) { return { days: +m[1] }; }],
    [/\blast (\d+) weeks?\b/, function (m) { return { days: +m[1] * 7 }; }], [/\blast week\b/, function () { return { days: 7 }; }], [/\bpast week\b/, function () { return { days: 7 }; }],
    [/\blast fortnight\b/, function () { return { days: 14 }; }], [/\blast month\b/, function () { return { days: 30 }; }], [/\bpast month\b/, function () { return { days: 30 }; }],
    [/\bthis month\b/, function () { return { days: 'mtd' }; }], [/\bmonth to date\b/, function () { return { days: 'mtd' }; }], [/\byesterday\b/, function () { return { days: 1 }; }],
    [/\ball (?:time|history)\b/, function () { return { days: 'all' }; }], [/\bever\b/, function () { return { days: 'all' }; }], [/\bsince the start\b/, function () { return { days: 'all' }; }],
    [/\bquarter\b/, function () { return { days: 90 }; }]
  ];
  // Reads a sentence into a spec. Never guesses silently: every part is a chip saying whether it was read from the sentence or is a
  // default; anything unclear becomes one question with answers that patch the spec.
  R.parse = function (w, sentence) {
    var text = norm(sentence), spec = R.defaultSpec(), chips = [], questions = [], rest = text;
    text = text.replace(/^(please )?(build|make|create|show|give|write|run)( me)?( a| an)?( report)?( on| of| about| for)?\s*/, '').replace(/^(a |an )?report (on|of|about|for)\s*/, '');
    rest = text;
    // period
    var period = null;
    PERIOD_WORDS.forEach(function (pw) { if (!period) { var m = pw[0].exec(rest); if (m) { period = pw[1](m); rest = rest.replace(pw[0], ' '); } } });
    if (period && period.days !== 'all' && period.days !== 'mtd' && !(isInt(period.days) && period.days >= 1 && period.days <= 365)) {
      questions.push({ id: 'period', text: 'I can report on up to 365 days. Which period do you want?', options: [7, 30, 90].map(function (d) { return { label: 'Last ' + d + ' days', patch: { range: { days: d } } }; }) });
      period = null;
    }
    if (period) spec.range = period;
    chips.push({ id: 'period', kind: 'period', source: period ? 'said' : 'default' });
    // compare
    var cmp = /\b(no comparison|without comparison|don'?t compare|not compared)\b/.test(rest) ? 'none' : (/\b(vs|versus|compared (to|with)|against)\b.*\b(previous|prior|last|before)\b|\bcompare\b|\bgrowth\b|\bchange\b/.test(rest) ? 'prev' : null);
    rest = rest.replace(/\b(no comparison|without comparison|don'?t compare|not compared)\b/, ' ').replace(/\b(vs|versus|compared (to|with)|against)\b[a-z0-9 ]*(period|week|month|year|before)\b/, ' ');
    if (cmp) spec.compare = cmp;
    chips.push({ id: 'compare', kind: 'compare', source: cmp ? 'said' : 'default' });
    // metrics (longest phrases first)
    var found = [], ambiguous = false;
    METRIC_WORDS.slice().sort(function (a, b) { return b[0].length - a[0].length; }).forEach(function (mw) {
      if (has(rest, mw[0])) {
        rest = strip2(rest, mw[0]);
        var id = mw[1].charAt(0) === '?' ? mw[1].slice(1) : mw[1];
        if (mw[1].charAt(0) === '?') ambiguous = true;
        if (found.indexOf(id) < 0) found.push(id);
      }
    });
    if (found.length) spec.metrics = found.slice(0, 3);
    else questions.push({ id: 'metric', text: 'Which number should the report show?', options: ['revenue', 'conversions', 'clicks', 'roas'].map(function (m) { return { label: R.metricLabel(m), patch: { metrics: [m] } }; }) });
    if (ambiguous && found.indexOf('revenue') >= 0) {
      var others = found.filter(function (m) { return m !== 'revenue'; });
      questions.unshift({ id: 'revenue', text: 'Which revenue do you mean?', options: [
        { label: 'All store orders (' + R.metric('revenue').plain + ')', patch: { metrics: ['revenue'].concat(others) } },
        { label: 'Credited to campaigns (' + R.metric('revenue_credited').plain + ')', patch: { metrics: ['revenue_credited'].concat(others) } }] });
    }
    chips.push({ id: 'metric', kind: 'metric', source: found.length ? 'said' : 'default' });
    // breakdown
    var dim = null;
    DIM_WORDS.slice().sort(function (a, b) { return b[0].length - a[0].length; }).forEach(function (dw) { if (!dim && has(rest, dw[0])) { dim = dw[1]; rest = strip2(rest, dw[0]); } });
    if (dim) spec.dim = dim;
    chips.push({ id: 'dim', kind: 'dim', source: dim ? 'said' : 'default' });
    // filters: channel, then names of campaigns, audiences and goals after "for", "on", "in", "from"
    var chHit = null;
    CH_WORDS.slice().sort(function (a, b) { return b[0].length - a[0].length; }).forEach(function (cw) {   // a bare channel word ("email click rate")
      if (!chHit && has(rest, cw[0]) && ['web', 'push', 'social'].indexOf(cw[0]) < 0) { chHit = cw[1]; rest = strip2(rest, cw[0]); }
    });
    CH_WORDS.slice().sort(function (a, b) { return b[0].length - a[0].length; }).forEach(function (cw) {
      if (!chHit && (has(rest, 'on ' + cw[0]) || has(rest, 'for ' + cw[0]) || has(rest, cw[0] + ' only') || has(rest, 'via ' + cw[0]) || has(rest, 'from ' + cw[0]) || has(rest, 'in ' + cw[0]))) { chHit = cw[1]; rest = strip2(strip2(strip2(strip2(strip2(strip2(rest, 'on ' + cw[0]), 'for ' + cw[0]), cw[0] + ' only'), 'via ' + cw[0]), 'from ' + cw[0]), 'in ' + cw[0]); }
    });
    if (chHit) spec.filters.channel = chHit;
    var names = [], phrase = /\b(?:for|on|about|in|from|of)\s+(?:the\s+)?([a-z0-9' \-]+)$/.exec(rest.trim()) || /\b(?:for|on|about|in|from|of)\s+(?:the\s+)?([a-z0-9' \-]+?)(?:\s+(?:by|over|last|vs)\b|$)/.exec(rest);
    var rawPhrase = phrase ? phrase[1].trim() : '';
    if (rawPhrase) {
      var want = nameWords(rawPhrase), matches = [];
      function score(name) { var nw = nameWords(name), hit = 0; want.forEach(function (x) { if (nw.indexOf(x) >= 0) hit++; }); return want.length && hit ? hit / Math.max(1, Math.min(want.length, nw.length)) : 0; }
      liveCampaigns(w).forEach(function (c) { var sc = score(c.name); if (sc >= 0.6) matches.push({ kind: 'campaign', id: c.id, label: c.name, sc: sc }); });
      R.audiences(w).forEach(function (a) { var sc = score(a.label); if (sc >= 0.6) matches.push({ kind: 'audience', id: a.id, label: a.label, sc: sc }); });
      R.goals(w).forEach(function (g) { var sc = score(g.label); if (sc >= 0.6) matches.push({ kind: 'goal', id: g.id, label: g.label, sc: sc }); });
      matches.sort(function (a, b) { return b.sc - a.sc; });
      var offerHit = Object.keys(OFFER_LABEL).filter(function (k) { return k !== 'none' && norm(OFFER_LABEL[k]) === norm(rawPhrase); })[0];
      if (offerHit) spec.filters.offer = offerHit;
      else if (matches.length === 1 || (matches.length > 1 && matches[0].sc > matches[1].sc)) {
        if (matches[0].kind === 'campaign') spec.filters.campaignIds = [matches[0].id];
        else if (matches[0].kind === 'audience') spec.filters.audienceId = matches[0].id;
        else spec.filters.goalId = matches[0].id;
        names.push(matches[0].label);
      } else if (matches.length > 1) {
        questions.push({ id: 'filter', text: 'More than one thing matches “' + rawPhrase + '”. Which do you mean?', options: matches.slice(0, 4).map(function (m) {
          return { label: m.label + ' (' + m.kind + ')', patch: { filters: m.kind === 'campaign' ? { campaignIds: [m.id] } : (m.kind === 'audience' ? { audienceId: m.id } : { goalId: m.id }) } };
        }) });
      } else if (nameWords(rawPhrase).length) {
        questions.push({ id: 'filter', text: 'I couldn’t find “' + rawPhrase + '” in your campaigns, audiences or goals. Show everything, or pick one?', options: [{ label: 'Show everything', patch: {} }]
          .concat(liveCampaigns(w).slice(0, 3).map(function (c) { return { label: c.name + ' (campaign)', patch: { filters: { campaignIds: [c.id] } } }; })) });
      }
    }
    chips.push({ id: 'filter', kind: 'filter', source: (chHit || names.length || spec.filters.offer) ? 'said' : 'default' });
    spec = R.norm(spec);
    return { spec: spec, chips: chips, questions: questions, sentence: String(sentence || '') };
  };
  // Apply the answer to a question (a patch: { metrics, dim, filters, range }) to a spec.
  R.applyPatch = function (spec, patch) {
    var s = clone(R.norm(spec)), p = patch || {};
    if (p.metrics) s.metrics = p.metrics;
    if (p.dim) s.dim = p.dim;
    if (p.range) s.range = p.range;
    if (p.compare) s.compare = p.compare;
    if (p.filters) s.filters = assign({}, s.filters, p.filters);
    return R.norm(s);
  };

  /* ======================= saved things ======================= */
  var EMPTY_SLICE = { reports: { byId: {}, order: [] }, dashboards: { byId: {}, order: [] }, digests: { byId: {}, order: [] } };
  R.slice = function (w) { return (w && w.reports) || EMPTY_SLICE; };
  function coll(w, kind) { return R.slice(w)[kind] || { byId: {}, order: [] }; }
  R.list = function (w, kind) { var c = coll(w, kind); return c.order.map(function (id) { return c.byId[id]; }).filter(function (x) { return x && !x.removed; }); };
  R.get = function (w, kind, id) { var x = coll(w, kind).byId[id]; return x && !x.removed ? x : null; };
  R.reports = function (w) { return R.list(w, 'reports'); };
  R.dashboards = function (w) { return R.list(w, 'dashboards'); };
  R.digests = function (w) { return R.list(w, 'digests'); };
  R.reportTitle = function (w, rep) { return rep && rep.name ? rep.name : R.title(w, rep && rep.spec); };
  // Metrics in a saved report whose definition changed since it was saved.
  R.changedDefs = function (w, rep) {
    if (!rep || !rep.defVer) return [];
    try { if (MC.dict && MC.dict.drift) return MC.dict.drift(w, rep.defVer).map(function (x) { return { id: x.id, label: x.name, from: x.from, to: x.to, text: x.text }; }); } catch (e) { /* fall through */ }
    return [];
  };
  R.defVersions = function (w, spec) { var o = {}; ((spec && spec.metrics) || []).forEach(function (id) { var m = R.metric(id, w); if (m) o[id] = m.version; }); return o; };
  R.usedBy = function (w, kind, id) {
    var out = [];
    if (kind === 'reports') R.dashboards(w).forEach(function (d) { if (d.tiles.some(function (t) { return t.reportId === id; })) out.push({ kind: 'dashboard', id: d.id, name: d.name }); });
    R.digests(w).forEach(function (g) { if (g.target.kind === (kind === 'reports' ? 'report' : 'dashboard') && g.target.id === id) out.push({ kind: 'digest', id: g.id, name: 'a ' + g.cadence + ' digest' }); });
    return out;
  };

  /* ======================= dashboards ======================= */
  R.DASH_RANGES = [{ days: 7, label: 'Last 7 days' }, { days: 14, label: 'Last 14 days' }, { days: 30, label: 'Last 30 days' }, { days: 60, label: 'Last 60 days' }];
  R.DASH_TEMPLATES = [
    { id: 'cmo', name: 'CMO weekly', for: 'The whole business in a minute: what moved, where, and at what cost.', range: 7, tiles: [
      { title: 'Revenue, this week against last', spec: { metrics: ['revenue'], dim: 'day', compare: 'prev' }, span: 12 },
      { title: 'Where revenue came from', spec: { metrics: ['revenue_credited'], dim: 'channel', compare: 'prev' }, span: 6 },
      { title: 'Return on spend by campaign', spec: { metrics: ['roas'], dim: 'campaign', compare: 'none' }, span: 6 },
      { title: 'Revenue by week, last 8 weeks', spec: { metrics: ['revenue'], dim: 'week', range: { days: 56 }, compare: 'none' }, span: 12, ignore: ['range'] } ] },
    { id: 'channel', name: 'Channel manager', for: 'Which channels earn their spend, and how each audience reacts.', range: 30, tiles: [
      { title: 'Return on spend by channel', spec: { metrics: ['roas'], dim: 'channel', compare: 'prev' }, span: 6 },
      { title: 'Spend by channel', spec: { metrics: ['spend'], dim: 'channel', compare: 'prev' }, span: 6 },
      { title: 'Click rate by day', spec: { metrics: ['ctr'], dim: 'day', compare: 'prev' }, span: 12 },
      { title: 'Unsubscribes by channel', spec: { metrics: ['unsub_rate'], dim: 'channel', compare: 'prev' }, span: 12 } ] },
    { id: 'lifecycle', name: 'Lifecycle', for: 'How the always-on programs compare with one-off campaigns.', range: 30, tiles: [
      { title: 'Conversions, programs against one-off campaigns', spec: { metrics: ['conversions'], dim: 'program', compare: 'prev' }, span: 6 },
      { title: 'Revenue credited to programs and campaigns', spec: { metrics: ['revenue_credited'], dim: 'program', compare: 'prev' }, span: 6 },
      { title: 'Conversions by campaign', spec: { metrics: ['conversions'], dim: 'campaign', compare: 'prev' }, span: 12 },
      { title: 'Unsubscribe rate by week', spec: { metrics: ['unsub_rate'], dim: 'week', range: { days: 56 }, compare: 'none' }, span: 12, ignore: ['range'] } ] }
  ];
  R.templateById = function (id) { for (var i = 0; i < R.DASH_TEMPLATES.length; i++) if (R.DASH_TEMPLATES[i].id === id) return R.DASH_TEMPLATES[i]; return null; };
  // The spec a tile shows under the dashboard's filters. Tiles may opt out of a filter (ignore: ['range','goal','channel']).
  R.tileSpec = function (rep, tile, dash) {
    var s = clone(R.norm(rep.spec)), f = (dash && dash.filters) || {}, ign = (tile && tile.ignore) || [];
    if (f.days && ign.indexOf('range') < 0) s.range = { days: f.days };
    if (f.goalId && ign.indexOf('goal') < 0) s.filters.goalId = f.goalId;
    if (f.channel && f.channel !== 'all' && ign.indexOf('channel') < 0) s.filters.channel = f.channel;
    return R.norm(s);
  };
  R.tileIgnores = function (tile, dash) {
    var f = (dash && dash.filters) || {}, out = [], ign = (tile && tile.ignore) || [];
    if (f.days && ign.indexOf('range') >= 0) out.push('date range');
    if (f.goalId && ign.indexOf('goal') >= 0) out.push('goal');
    if (f.channel && f.channel !== 'all' && ign.indexOf('channel') >= 0) out.push('channel');
    return out;
  };

  /* ======================= digests ======================= */
  R.DOWS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  R.isEmail = function (s) { return typeof s === 'string' && s.length <= 120 && EMAIL_RE.test(s); };
  function digestRange(d) { return d.cadence === 'daily' ? 1 : 7; }
  // What a digest would say right now: lines per report, the as-of day and a signature of the numbers.
  R.digestContent = function (w, d) {
    var items = [], lines = [], sigParts = [], asOf = today(w);
    function one(rep, dash, tile, title) {
      var spec = R.norm(dash ? R.tileSpec(rep, tile, dash) : rep.spec);
      spec.range = { days: digestRange(d) }; spec.compare = 'prev'; spec.asOfDay = null;
      var res = R.run(w, spec);
      items.push({ title: title, reportId: rep.id, summary: R.summary(w, res), empty: res.empty, table: res.empty ? null : R.table(res) });
      sigParts.push(res.empty ? 'empty' : JSON.stringify(spec.metrics.map(function (id) { var c = res.total[id]; return [Math.round((c.v || 0) * 100), Math.round((c.p || 0) * 100)]; })));
    }
    if (d.target.kind === 'report') { var rep = R.get(w, 'reports', d.target.id); if (rep) one(rep, null, null, R.reportTitle(w, rep)); }
    else {
      var dash = R.get(w, 'dashboards', d.target.id);
      if (dash) dash.tiles.forEach(function (t) { var rp = R.get(w, 'reports', t.reportId); if (rp) one(rp, dash, t, t.title || R.reportTitle(w, rp)); });
    }
    var name = d.target.kind === 'report' ? (R.get(w, 'reports', d.target.id) ? R.reportTitle(w, R.get(w, 'reports', d.target.id)) : 'Report') : ((R.get(w, 'dashboards', d.target.id) || {}).name || 'Dashboard');
    items.forEach(function (it) { lines.push(it.title + ': ' + it.summary); });
    var allEmpty = items.length === 0 || items.every(function (it) { return !!it.empty; });
    return { subject: (d.cadence === 'daily' ? 'Daily' : 'Weekly') + ' digest: ' + name, items: items, asOfDay: asOf,
      body: lines.join('\n\n') + '\n\nOpen the live view in Results for the details.', sig: U().hex8(U().fnv1a(sigParts.join('|'))), allEmpty: allEmpty };
  };
  R.digestDue = function (d, t) {
    if (!d.enabled || T().hourOf(t) !== d.hour) return false;
    if (t <= (d.createdTick || 0)) return false;
    return d.cadence === 'daily' || T().dowOfDay(T().dayOf(t)) === d.dow;
  };
  R.digestNext = function (w, d) {
    for (var t = w.meta.tick + 1; t <= w.meta.tick + 24 * 8; t++) if (R.digestDue(d, t)) return t;
    return null;
  };
  // What the next send will do, from the numbers today: { tick, action: 'send'|'skip', why, content }
  R.digestPreview = function (w, d) {
    var next = R.digestNext(w, d), c = R.digestContent(w, d), recips = d.recipients.filter(function (r) { return d.optOut.indexOf(r) < 0; });
    var action = 'send', why = 'There is news since the last digest.';
    if (!d.enabled) { action = 'off'; why = 'This digest is paused.'; }
    else if (!recips.length) { action = 'skip'; why = 'Nobody is signed up to receive it.'; }
    else if (c.allEmpty) { action = 'skip'; why = 'There is nothing to report yet.'; }
    else if (d.onlyIfChanged && d.lastSig && d.lastSig === c.sig) { action = 'skip'; why = 'Nothing has changed since the last digest, so it would be skipped.'; }
    return { tick: next, action: action, why: why, content: c, recipients: recips };
  };
  function slicePut(world, kind, rec) {
    var s = R.slice(world), col = s[kind], byId = assign({}, col.byId); byId[rec.id] = rec;
    var next = assign({}, s); next[kind] = { byId: byId, order: col.order.indexOf(rec.id) < 0 ? col.order.concat([rec.id]) : col.order };
    world.reports = next;
  }
  // Called once per tick by MC.engine.advance. Only does work on the hour a digest is due.
  R.tick = function (world, t) {
    var ds = R.slice(world).digests;
    if (!ds || !ds.order.length) return;
    ds.order.forEach(function (id) {
      var d = ds.byId[id];
      if (!d || d.removed || !R.digestDue(d, t)) return;
      var recips = d.recipients.filter(function (r) { return d.optOut.indexOf(r) < 0; }), c = R.digestContent(world, d), run = { tick: t, asOfDay: Math.floor(t / 24) }, sigNext = d.lastSig;
      if (!recips.length) { run.status = 'skipped'; run.reason = 'no recipients'; }
      else if (c.allEmpty) { run.status = 'skipped'; run.reason = 'nothing to report yet'; }
      else if (d.onlyIfChanged && d.lastSig === c.sig) { run.status = 'skipped'; run.reason = 'no change'; }
      else {
        sigNext = c.sig;
        if (world.meta && world.meta.real) {
          var now = MC.real && typeof MC.real.nowTick === 'function' ? MC.real.nowTick(world) : t;
          if (t >= now - 36) { run.status = 'due'; run.reason = 'waiting for the email provider'; }
          else { run.status = 'missed'; run.reason = 'the workspace was closed at the scheduled time'; }
        } else { run.status = 'prepared'; run.reason = 'the sample workspace sends no email'; }
      }
      var nd = assign({}, d, { lastRun: run, lastSig: sigNext, history: [run].concat(d.history || []).slice(0, 12) });
      if (run.status === 'due') nd.pending = { tick: t, subject: c.subject, body: c.body };
      slicePut(world, 'digests', nd);
    });
  };
  // Real workspaces: send what is due through the connected email provider (the server's /api/send/test), then log the result.
  // Returns a promise; a no-op in the sample workspace and when nothing is due.
  R.flushDigests = function () {
    var w = MC.store && MC.store.getState && MC.store.getState();
    if (!w || !w.meta || !w.meta.real || !MC.real || !MC.api) return Promise.resolve([]);
    var due = R.digests(w).filter(function (d) { return d.pending && d.lastRun && d.lastRun.status === 'due'; });
    var done = [];
    return due.reduce(function (p, d) {
      return p.then(function () {
        var recips = d.recipients.filter(function (r) { return d.optOut.indexOf(r) < 0; }), sent = 0, fails = [];
        return recips.reduce(function (pp, to) {
          return pp.then(function () {
            return MC.api.request('POST', '/api/send/test', { workspace: MC.real.workspaceId && MC.real.workspaceId(), body: { channel: 'email', to: to, subject: d.pending.subject, body: d.pending.body } }).then(function (r) {
              if (r && r.ok && r.data && r.data.ok) sent++; else fails.push((r && r.data && (r.data.error || r.data.message)) || (r && r.error) || 'The provider refused it.');
            }, function (e) { fails.push((e && e.message) || 'The email provider could not be reached.'); });
          });
        }, Promise.resolve()).then(function () {
          var res = MC.store.dispatch({ type: 'digest/result', payload: { id: d.id, tick: d.lastRun.tick, status: fails.length && !sent ? 'failed' : 'sent', detail: fails.length ? fails[0] : 'Sent to ' + sent + (sent === 1 ? ' person' : ' people') } });
          done.push({ id: d.id, ok: !!(res && res.ok) });
        });
      });
    }, Promise.resolve()).then(function () { return done; });
  };

  /* ======================= catalog actions (logged, undoable, replayable) ======================= */
  function C() { return MC.catalog; }
  function nextSeq(world) { return C()._h.nextSeq(world); }
  function entityOf(kind, id) { return id ? { kind: kind, id: id } : null; }
  function nameErr(n) { return n !== undefined && n !== null && n !== '' && (typeof n !== 'string' || n.length > 100) ? 'Names are limited to 100 characters.' : null; }
  function tilesErr(w, tiles) {
    if (!Array.isArray(tiles) || tiles.length > 12) return 'A dashboard holds up to 12 reports.';
    for (var i = 0; i < tiles.length; i++) {
      var t = tiles[i];
      if (!isObj(t) || typeof t.reportId !== 'string' || !R.get(w, 'reports', t.reportId)) return 'A report on this dashboard no longer exists.';
      if (t.span !== undefined && [6, 12].indexOf(t.span) < 0) return 'A tile is half or full width.';
      if (t.ignore !== undefined && (!Array.isArray(t.ignore) || t.ignore.some(function (x) { return ['range', 'goal', 'channel'].indexOf(x) < 0; }))) return 'A tile can ignore the date range, goal or channel.';
      if (t.title !== undefined && (typeof t.title !== 'string' || t.title.length > 120)) return 'Tile titles are limited to 120 characters.';
    }
    return null;
  }
  function cleanTiles(tiles, seqFn) {
    return tiles.map(function (t, i) {
      var o = { id: typeof t.id === 'string' && t.id ? t.id : 't-' + seqFn() + '-' + i, reportId: t.reportId, span: t.span === 6 ? 6 : 12 };
      if (t.title) o.title = t.title.trim();
      if (t.ignore && t.ignore.length) o.ignore = t.ignore.slice().sort();
      return o;
    });
  }
  function filtersOf(f) {
    f = isObj(f) ? f : {};
    return { days: isInt(f.days) && f.days >= 1 && f.days <= 365 ? f.days : 30, goalId: str(f.goalId).slice(0, 60), channel: f.channel && CHN().indexOf(f.channel) >= 0 ? f.channel : 'all' };
  }
  function define() {
    var Cat = C();
    if (!Cat || !Cat.define || Cat.get('report/save')) return;
    /* ---- reports ---- */
    Cat.define('report/save', {
      by: ['user'], label: 'Save report',
      entity: function (p, created) { return entityOf('report', p.id || (created && created[0])); },
      validate: function (world, p) {
        var e = R.specErr(p.spec); if (e) return e;
        e = nameErr(p.name); if (e) return e;
        if (p.id) { var r = R.get(world, 'reports', p.id); if (!r) return 'That report no longer exists.'; }
        return null;
      },
      reduce: function (world, p, ctx) {
        var spec = R.norm(p.spec), id = p.id, prev = id ? R.get(world, 'reports', id) : null;
        if (!id) { id = 'rep-' + nextSeq(world); ctx.created.push(id); }
        var rec = { id: id, name: typeof p.name === 'string' ? p.name.trim() : (prev ? prev.name : ''), spec: spec, defVer: R.defVersions(world, spec),
          createdTick: prev ? prev.createdTick : ctx.tick, updatedTick: ctx.tick, ver: (prev ? prev.ver : 0) + 1, by: ctx.user ? (ctx.by || 'user') : ctx.origin, removed: false };
        if (p.from) rec.from = String(p.from).slice(0, 60);
        slicePut(world, 'reports', rec);
      },
      inverse: function (world, p) {
        if (!p.id) return [{ type: 'report/remove', payload: { id: '$created:0' } }];
        var r = R.get(world, 'reports', p.id); if (!r) return [];
        return [{ type: 'report/save', payload: { id: p.id, name: r.name, spec: clone(r.spec) } }];
      },
      describe: function (world, p) { return 'You ' + (p.id ? 'updated' : 'saved') + ' the report “' + (str(p.name).trim() || R.title(world, p.spec)) + '”'; }
    });
    Cat.define('report/remove', {
      by: ['user'], label: 'Remove report',
      entity: function (p) { return entityOf('report', p.id); },
      validate: function (world, p) {
        var r = R.slice(world).reports.byId[p.id];
        if (!r) return 'That report no longer exists.';
        if (p.removed === false) return r.removed ? null : 'That report is not removed.';
        if (r.removed) return 'That report is already removed.';
        var used = R.usedBy(world, 'reports', p.id);
        return used.length ? 'This report is used by ' + used[0].name + (used.length > 1 ? ' and ' + (used.length - 1) + ' more' : '') + '. Remove it there first.' : null;
      },
      reduce: function (world, p) { var r = R.slice(world).reports.byId[p.id]; slicePut(world, 'reports', assign({}, r, { removed: p.removed !== false })); },
      inverse: function (world, p) { return [{ type: 'report/remove', payload: { id: p.id, removed: p.removed === false } }]; },
      describe: function (world, p) { var r = R.slice(world).reports.byId[p.id]; return (p.removed === false ? 'You brought back the report “' : 'You removed the report “') + (r ? R.reportTitle(world, r) : 'report') + '”'; }
    });
    /* ---- dashboards ---- */
    Cat.define('dashboard/save', {
      by: ['user'], label: 'Save dashboard',
      entity: function (p, created) { return entityOf('dashboard', p.id || (created && created[0])); },
      validate: function (world, p) {
        if (typeof p.name !== 'string' || !p.name.trim()) return 'Give the dashboard a name.';
        var e = nameErr(p.name); if (e) return e;
        if (p.id && !R.get(world, 'dashboards', p.id)) return 'That dashboard no longer exists.';
        if (p.filters !== undefined) {
          if (!isObj(p.filters)) return 'Dashboard filters must be choices.';
          if (p.filters.channel !== undefined && p.filters.channel !== 'all' && CHN().indexOf(p.filters.channel) < 0) return 'Pick a channel from the list.';
        }
        return tilesErr(world, p.tiles || []);
      },
      reduce: function (world, p, ctx) {
        var id = p.id, prev = id ? R.get(world, 'dashboards', id) : null;
        if (!id) { id = 'dash-' + nextSeq(world); ctx.created.push(id); }
        var rec = { id: id, name: p.name.trim(), template: p.template ? String(p.template).slice(0, 30) : (prev ? prev.template : null), tiles: cleanTiles(p.tiles || [], function () { return nextSeq(world); }),
          filters: filtersOf(p.filters), createdTick: prev ? prev.createdTick : ctx.tick, updatedTick: ctx.tick, ver: (prev ? prev.ver : 0) + 1, removed: false };
        slicePut(world, 'dashboards', rec);
      },
      inverse: function (world, p) {
        if (!p.id) return [{ type: 'dashboard/remove', payload: { id: '$created:0' } }];
        var d = R.get(world, 'dashboards', p.id); if (!d) return [];
        return [{ type: 'dashboard/save', payload: { id: p.id, name: d.name, template: d.template, tiles: clone(d.tiles), filters: clone(d.filters) } }];
      },
      describe: function (world, p) { return 'You ' + (p.id ? 'updated' : 'saved') + ' the dashboard “' + str(p.name).trim() + '”'; }
    });
    Cat.define('dashboard/remove', {
      by: ['user'], label: 'Remove dashboard',
      entity: function (p) { return entityOf('dashboard', p.id); },
      validate: function (world, p) {
        var d = R.slice(world).dashboards.byId[p.id];
        if (!d) return 'That dashboard no longer exists.';
        if (p.removed === false) return d.removed ? null : 'That dashboard is not removed.';
        return d.removed ? 'That dashboard is already removed.' : null;
      },
      reduce: function (world, p) { var d = R.slice(world).dashboards.byId[p.id]; slicePut(world, 'dashboards', assign({}, d, { removed: p.removed !== false })); },
      inverse: function (world, p) { return [{ type: 'dashboard/remove', payload: { id: p.id, removed: p.removed === false } }]; },
      describe: function (world, p) { var d = R.slice(world).dashboards.byId[p.id]; return (p.removed === false ? 'You brought back the dashboard “' : 'You removed the dashboard “') + (d ? d.name : 'dashboard') + '”'; }
    });
    /* ---- digests ---- */
    function digestErr(world, p) {
      if (!isObj(p.target) || ['report', 'dashboard'].indexOf(p.target.kind) < 0) return 'Pick a report or dashboard to send.';
      if (!R.get(world, p.target.kind === 'report' ? 'reports' : 'dashboards', p.target.id)) return 'That ' + p.target.kind + ' no longer exists.';
      if (['weekly', 'daily'].indexOf(p.cadence) < 0) return 'Send it weekly or daily.';
      if (p.cadence === 'weekly' && !(isInt(p.dow) && p.dow >= 0 && p.dow <= 6)) return 'Pick a day of the week.';
      if (!(isInt(p.hour) && p.hour >= 0 && p.hour <= 23)) return 'Pick an hour from 0 to 23.';
      if (!Array.isArray(p.recipients) || p.recipients.length > 20 || p.recipients.some(function (r) { return !R.isEmail(r); })) return 'Use up to 20 valid email addresses.';
      if (p.id && !R.get(world, 'digests', p.id)) return 'That digest no longer exists.';
      return null;
    }
    Cat.define('digest/save', {
      by: ['user'], label: 'Schedule digest',
      entity: function (p, created) { return entityOf('digest', p.id || (created && created[0])); },
      validate: digestErr,
      reduce: function (world, p, ctx) {
        var id = p.id, prev = id ? R.get(world, 'digests', id) : null;
        if (!id) { id = 'dg-' + nextSeq(world); ctx.created.push(id); }
        var seen = {}, recips = p.recipients.map(function (r) { return r.trim().toLowerCase(); }).filter(function (r) { if (seen[r]) return false; seen[r] = 1; return true; });
        var rec = { id: id, target: { kind: p.target.kind, id: p.target.id }, cadence: p.cadence, dow: p.cadence === 'weekly' ? p.dow : 1, hour: p.hour, recipients: recips,
          optOut: (prev ? prev.optOut : []).filter(function (r) { return recips.indexOf(r) >= 0; }), onlyIfChanged: p.onlyIfChanged !== false, enabled: p.enabled !== false,
          createdTick: prev ? prev.createdTick : ctx.tick, lastRun: prev ? prev.lastRun : null, lastSig: prev ? prev.lastSig : null, history: prev ? prev.history : [], removed: false };
        slicePut(world, 'digests', rec);
      },
      inverse: function (world, p) {
        if (!p.id) return [{ type: 'digest/remove', payload: { id: '$created:0' } }];
        var d = R.get(world, 'digests', p.id); if (!d) return [];
        return [{ type: 'digest/save', payload: { id: p.id, target: clone(d.target), cadence: d.cadence, dow: d.dow, hour: d.hour, recipients: d.recipients.slice(), onlyIfChanged: d.onlyIfChanged, enabled: d.enabled } }];
      },
      describe: function (world, p) { return 'You ' + (p.id ? 'changed' : 'scheduled') + ' a ' + p.cadence + ' digest'; }
    });
    Cat.define('digest/remove', {
      by: ['user'], label: 'Remove digest',
      entity: function (p) { return entityOf('digest', p.id); },
      validate: function (world, p) {
        var d = R.slice(world).digests.byId[p.id];
        if (!d) return 'That digest no longer exists.';
        if (p.removed === false) return d.removed ? null : 'That digest is not removed.';
        return d.removed ? 'That digest is already removed.' : null;
      },
      reduce: function (world, p) { var d = R.slice(world).digests.byId[p.id]; slicePut(world, 'digests', assign({}, d, { removed: p.removed !== false })); },
      inverse: function (world, p) { return [{ type: 'digest/remove', payload: { id: p.id, removed: p.removed === false } }]; },
      describe: function () { return 'You removed a digest'; }
    });
    // A person opts out of one digest (the opt-out lives with the digest, so it is logged and replayed like everything else).
    Cat.define('digest/optOut', {
      by: ['user'], label: 'Opt out of digest',
      entity: function (p) { return entityOf('digest', p.id); },
      validate: function (world, p) {
        var d = R.get(world, 'digests', p.id);
        if (!d) return 'That digest no longer exists.';
        if (!R.isEmail(p.email) || d.recipients.indexOf(String(p.email).toLowerCase()) < 0) return 'That address is not on this digest.';
        return null;
      },
      reduce: function (world, p) {
        var d = R.get(world, 'digests', p.id), em = String(p.email).toLowerCase(), has2 = d.optOut.indexOf(em) >= 0, on = p.out !== false;
        slicePut(world, 'digests', assign({}, d, { optOut: on ? (has2 ? d.optOut : d.optOut.concat([em])) : d.optOut.filter(function (x) { return x !== em; }) }));
      },
      inverse: function (world, p) { return [{ type: 'digest/optOut', payload: { id: p.id, email: p.email, out: p.out === false } }]; },
      describe: function (world, p) { return p.out === false ? 'You opted ' + str(p.email) + ' back in to a digest' : 'You opted ' + str(p.email) + ' out of a digest'; }
    });
    // The outcome of a real send, recorded so the digest shows "sent" or "failed" (real workspaces only; the sample sends nothing).
    Cat.define('digest/result', {
      by: ['user'], label: 'Record digest result',
      entity: function (p) { return entityOf('digest', p.id); },
      validate: function (world, p) {
        var d = R.get(world, 'digests', p.id);
        if (!d) return 'That digest no longer exists.';
        if (['sent', 'failed'].indexOf(p.status) < 0) return 'A digest ends as sent or failed.';
        return null;
      },
      reduce: function (world, p) {
        var d = R.get(world, 'digests', p.id), run = assign({}, d.lastRun || {}, { status: p.status, reason: str(p.detail).slice(0, 200) });
        var nd = assign({}, d, { lastRun: run, history: [run].concat((d.history || []).slice(1)), pending: null });
        slicePut(world, 'digests', nd);
      },
      inverse: function () { return []; },
      describe: function (world, p) { return 'A digest was ' + p.status; }
    });
    if (Cat.UNDO_TABLE) {
      Cat.UNDO_TABLE['report/save'] = ['create', 'restores the report as it was'];
      Cat.UNDO_TABLE['report/remove'] = ['content', 'brings the report back'];
      Cat.UNDO_TABLE['dashboard/save'] = ['create', 'restores the dashboard as it was'];
      Cat.UNDO_TABLE['dashboard/remove'] = ['content', 'brings the dashboard back'];
      Cat.UNDO_TABLE['digest/save'] = ['setting', 'restores the schedule as it was'];
      Cat.UNDO_TABLE['digest/remove'] = ['setting', 'brings the digest back'];
      Cat.UNDO_TABLE['digest/optOut'] = ['setting', 'puts the person back as they were'];
    }
  }
  define();
})();
