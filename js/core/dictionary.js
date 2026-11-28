/* Marketing Cloud - MC.dict: the governed metric dictionary (Phase 6, lane M1; docs/research/analytics-reporting.md rec. 1 and 10).

   One definition per metric: id, plain name, a plain sentence, the formula over MC.metrics / MC.select, unit, good direction,
   allowed dimensions, the minimum sample before a number is shown, and the sources that feed it. Reports, dashboards, agents and
   natural-language answers read numbers ONLY through MC.dict.value / series, so the same metric is the same to the unit on Home,
   Results and in an agent's answer (tools/dictionary-test.js asserts it against the old selector paths).

   API (all pure reads of the world; ranges and scopes are plain objects)
     MC.dict.list(opts?)                   -> defs[]   opts { search, dimension, source } ; each def as get() returns it
     MC.dict.get(id, world?)               -> def | null   { id, name, definition, formula, unit, good, dims[], sources[], dependsOn[],
                                                scopes[], min:{n,of,text}|null, options:{key:{label,values[],value}}, version, effVersion,
                                                changedTick, history[] }   aliases (conversions_total ...) resolve; world adds overrides
     MC.dict.period(world, range?)         -> { fromDay, toDay, days, partialToday }   range { range:'all'|N, fromDay, toDay }, default last 30 days
     MC.dict.previous(world, range?)       -> the same-length period just before it
     MC.dict.value(world, id, scope?, range?) -> { ok, id, name, value (null when not enough data), raw, display, unit, n, enough, reason,
                                                interval:{lo,hi}|null, period, scope, asOf (tick), quality:'fresh'|'stale'|'unknown',
                                                staleText, version, definition }   scope { campaignId|campaignIds|missionId|segmentId, channel }
     MC.dict.compare(world, id, scope?, range?) -> { current, previous, delta, deltaPct, direction:'better'|'worse'|'flat'|null, text }
     MC.dict.series(world, id, scope?, range?)  -> [{ day, value, partial }]   daily; ratios are computed per day from their parts
     MC.dict.lineage(world, id, scope?)    -> { id, name, definition, formula, version, asOf, rows, quality, staleSince, sources:[{id,label,
                                                asOf, lagHours, rows, status, text}], feeds:[ids], path:[plain steps], text }
     MC.dict.format(id, value, opts?)      -> string using the metric's unit
     MC.dict.stamp(world, ids)             -> { id: effVersion }   store with a saved report
     MC.dict.drift(world, stamp)           -> [{ id, name, from, to, tick, note, via, text }]   metrics whose definition changed since the stamp
     MC.dict.dependents(id)                -> ids of metrics built on it
     MC.dict.setFreshness(summary, ms)     real mode: remember /api/summary (sources, connections); not world state
   Logged action: dict/redefine { id, definition?, option?:{key,value}, note? } bumps the version, writes an activity entry and flags
   dependents ("changed definition"). Changing an option (click rate per message sent or delivered; active window) changes the number. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var D = MC.dict = MC.dict || {};
  var assign = Object.assign;

  /* ---------------- the dictionary ---------------- */
  var TIME = ['day', 'week', 'month'], CAMP = TIME.concat(['campaign', 'channel', 'goal', 'audience']);
  var NOSCOPE = ['none'], ANYSCOPE = ['none', 'campaign', 'goal', 'audience', 'channel'];
  var DEFS = [
    { id: 'revenue', name: 'Revenue', definition: 'Everything customers paid in the store, whether or not a message led to it.', formula: 'sum of store order totals', unit: 'money', good: 'up', dims: TIME, scopes: NOSCOPE, sources: ['orders'], series: 'revenue' },
    { id: 'revenue_credited', name: 'Revenue credited', definition: 'Orders credited to a campaign: the last message or ad the person got in the 7 days before buying.', formula: 'sum of order totals credited last-touch (7 days) to campaigns', unit: 'money', good: 'up', dims: CAMP, scopes: ANYSCOPE, sources: ['orders', 'messages'], series: 'revenue', camp: true },
    { id: 'revenue_incremental', name: 'Revenue it caused', definition: 'The part of credited revenue the held-out group says would not have happened anyway.', formula: 'credited revenue x lift / (1 + lift), from the 5% holdout', unit: 'money', good: 'up', dims: ['campaign', 'goal'], scopes: ['campaign', 'goal'], sources: ['orders', 'messages', 'holdout'], dependsOn: ['revenue_credited', 'lift'], special: true,
      min: { n: 30, of: 'held-out people', text: 'needs 30 held-out people and 3 of them buying' } },
    { id: 'orders', name: 'Orders', definition: 'Orders placed in the store, from any source.', formula: 'count of store orders', unit: 'count', good: 'up', dims: TIME, scopes: NOSCOPE, sources: ['orders'], series: 'conversions' },
    { id: 'conversions', name: 'Campaign orders', definition: 'Orders placed straight from a campaign’s own clicks.', formula: 'count of orders from campaign clicks', unit: 'count', good: 'up', dims: CAMP, scopes: ANYSCOPE, sources: ['orders', 'messages'], series: 'conversions', camp: true },
    { id: 'reactivations', name: 'Won back', definition: 'Customers who had not ordered for 90 days and ordered again.', formula: 'count of orders by customers lapsed 90+ days', unit: 'count', good: 'up', dims: CAMP, scopes: ANYSCOPE, sources: ['orders'], series: 'reactivations', camp: true },
    { id: 'sends', name: 'Messages sent', definition: 'Email, SMS and push messages handed to the sending service.', formula: 'count of sends', unit: 'count', good: 'flat', dims: CAMP, scopes: ANYSCOPE, sources: ['messages'], series: 'sends', owned: true },
    { id: 'delivered', name: 'Delivered', definition: 'Messages that reached the person’s inbox, phone or device.', formula: 'count of deliveries', unit: 'count', good: 'up', dims: CAMP, scopes: ANYSCOPE, sources: ['messages'], series: 'delivered', owned: true },
    { id: 'opens', name: 'Opens', definition: 'Delivered messages that were opened.', formula: 'count of opens', unit: 'count', good: 'up', dims: CAMP, scopes: ANYSCOPE, sources: ['messages'], series: 'opens', owned: true },
    { id: 'clicks', name: 'Clicks', definition: 'Delivered messages where a link was clicked.', formula: 'count of clicks', unit: 'count', good: 'up', dims: CAMP, scopes: ANYSCOPE, sources: ['messages'], series: 'clicks', owned: true },
    { id: 'unsubs', name: 'Unsubscribes', definition: 'People who opted out after a message.', formula: 'count of unsubscribes', unit: 'count', good: 'down', dims: CAMP, scopes: ANYSCOPE, sources: ['messages'], series: 'unsubs', owned: true },
    { id: 'spend', name: 'Spend', definition: 'What sending and ads cost.', formula: 'sum of send and ad costs', unit: 'money', good: 'flat', dims: CAMP, scopes: ANYSCOPE, sources: ['messages', 'ads'], series: 'cost' },
    { id: 'reach', name: 'People reached', definition: 'Different people who got at least one message from the campaign.', formula: 'distinct people messaged', unit: 'count', good: 'up', dims: ['campaign'], scopes: ['campaign'], sources: ['messages'], special: true },
    { id: 'open_rate', name: 'Open rate', definition: 'Share of delivered messages that were opened.', formula: 'opens / delivered', unit: 'pct', good: 'up', dims: CAMP, scopes: ANYSCOPE, sources: ['messages'], ratio: ['opens', 'delivered'], owned: true, min: { n: 100, of: 'delivered messages' } },
    { id: 'ctr', name: 'Click rate', definition: 'Share of messages that got a click.', formula: 'clicks / messages sent (or delivered, see options)', unit: 'pct', good: 'up', dims: CAMP, scopes: ANYSCOPE, sources: ['messages'], ratio: ['clicks', 'sends'], owned: true, min: { n: 100, of: 'messages' }, options: { basis: { label: 'Out of', values: ['sends', 'delivered'], value: 'sends', names: { sends: 'messages sent', delivered: 'messages delivered' } } } },
    { id: 'cvr', name: 'Order rate', definition: 'Orders from messages as a share of messages.', formula: 'campaign orders / messages sent (or delivered, see options)', unit: 'pct', good: 'up', dims: CAMP, scopes: ANYSCOPE, sources: ['messages', 'orders'], ratio: ['conversions', 'sends'], owned: true, min: { n: 500, of: 'messages' }, options: { basis: { label: 'Out of', values: ['sends', 'delivered'], value: 'sends', names: { sends: 'messages sent', delivered: 'messages delivered' } } } },
    { id: 'unsub_rate', name: 'Unsubscribe rate', definition: 'Share of delivered messages followed by an unsubscribe.', formula: 'unsubscribes / delivered', unit: 'pct', good: 'down', dims: CAMP, scopes: ANYSCOPE, sources: ['messages'], ratio: ['unsubs', 'delivered'], owned: true, min: { n: 1000, of: 'delivered messages' } },
    { id: 'roas', name: 'Return on spend', definition: 'Revenue credited to campaigns for each dollar they cost.', formula: 'revenue credited / spend', unit: 'x', good: 'up', dims: CAMP, scopes: ANYSCOPE, sources: ['orders', 'messages', 'ads'], dependsOn: ['revenue_credited', 'spend'], min: { n: 100, of: 'dollars of spend', conv: 30, text: 'needs $100 of spend and 30 orders' } },
    { id: 'aov', name: 'Average order value', definition: 'Average amount of one order.', formula: 'revenue / orders', unit: 'money', good: 'up', dims: TIME, scopes: NOSCOPE, sources: ['orders'], dependsOn: ['revenue', 'orders'], min: { n: 10, of: 'orders' } },
    { id: 'lift', name: 'Lift against held out', definition: 'How much more the messaged people bought than the 5% held out from every message, with a 95% range.', formula: 'revenue per person, messaged vs held out (same kind of people)', unit: 'pct', good: 'up', dims: ['campaign', 'goal', 'audience'], scopes: ['campaign', 'goal', 'audience'], sources: ['orders', 'messages', 'holdout'], special: true,
      min: { n: 30, of: 'held-out people', text: 'needs 30 held-out people and 3 of them buying' } },
    { id: 'ltv', name: 'Lifetime value', definition: 'What a customer is expected to spend in a year, from their order history and chance of leaving.', formula: 'average of the customer model’s yearly value', unit: 'money', good: 'up', dims: ['audience'], scopes: ['none', 'audience'], sources: ['customers', 'orders'], special: true, min: { n: 50, of: 'customers with orders' } },
    { id: 'repeat_rate', name: 'Repeat purchase rate', definition: 'Share of customers who have ordered more than once.', formula: 'customers with 2+ orders / customers with 1+ order', unit: 'pct', good: 'up', dims: ['audience'], scopes: ['none', 'audience'], sources: ['customers', 'orders'], special: true, min: { n: 50, of: 'customers with orders' } },
    { id: 'active_rate', name: 'Customers still buying', definition: 'Share of customers who have ordered in the recent window.', formula: 'customers whose last order is within the window / customers with 1+ order', unit: 'pct', good: 'up', dims: ['audience'], scopes: ['none', 'audience'], sources: ['customers', 'orders'], special: true, min: { n: 50, of: 'customers with orders' },
      options: { windowDays: { label: 'Window (days)', values: [30, 60, 90, 180], value: 90 } } }
  ];
  var ALIAS = { unsubscribe_rate: 'unsub_rate', open: 'open_rate', revenue_total: 'revenue', conv: 'conversions', click_rate: 'ctr', clickRate: 'ctr', openRate: 'open_rate', unsubRate: 'unsub_rate', convRate: 'cvr', retention: 'active_rate', cost: 'spend', 'revenue_attributed': 'revenue_credited' };
  var BY = {};
  DEFS.forEach(function (d) { d.dependsOn = d.dependsOn || []; d.min = d.min || null; d.options = d.options || {}; BY[d.id] = d; });
  function resolve(id) { return BY[id] ? id : (ALIAS[id] && BY[ALIAS[id]] ? ALIAS[id] : null); }

  var SOURCES = {
    orders: { label: 'Store orders', staleHours: 24 },
    messages: { label: 'Message delivery and engagement', staleHours: 6 },
    ads: { label: 'Ad accounts', staleHours: 24 },
    customers: { label: 'Customer file', staleHours: 72 },
    holdout: { label: 'Holdout group', staleHours: 72 }
  };
  // Which connected tool feeds which source (real workspaces; server/src/connectors).
  var PROVIDER = { shopify: ['orders', 'customers'], resend: ['messages'], sendgrid: ['messages'], twilio: ['messages'], meta: ['ads'], googleads: ['ads'], ga4: [], demo: ['orders', 'messages', 'customers'] };

  /* ---------------- small helpers ---------------- */
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function S() { return MC.select; }
  function today(w) { return Math.floor(w.meta.tick / 24); }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function isReal(w) { return !!(w && w.meta && w.meta.real); }
  function bumpDeps(id, seen) {
    seen = seen || {};
    DEFS.forEach(function (d) { if (d.dependsOn.indexOf(id) >= 0 && !seen[d.id]) { seen[d.id] = 1; bumpDeps(d.id, seen); } });
    return Object.keys(seen);
  }
  D.dependents = function (id) { id = resolve(id); return id ? bumpDeps(id).sort() : []; };
  function upstream(id, out) {
    out = out || {};
    (BY[id].dependsOn || []).forEach(function (u) { if (!out[u]) { out[u] = 1; upstream(u, out); } });
    return out;
  }

  /* ---------------- overrides (world.dict) and the logged action ---------------- */
  function ov(w, id) { return (w && w.dict && w.dict.defs && w.dict.defs[id]) || null; }
  function optionValue(w, id, key) {
    var o = ov(w, id), d = BY[id];
    return (o && o.options && o.options[key] !== undefined) ? o.options[key] : (d.options[key] ? d.options[key].value : undefined);
  }
  function effVersion(w, id) {
    var v = (ov(w, id) || {}).version || 1;
    Object.keys(upstream(id)).forEach(function (u) { v += ((ov(w, u) || {}).version || 1) - 1; });
    return v;
  }
  D.get = function (id, w) {
    id = resolve(id);
    if (!id) return null;
    var d = BY[id], o = ov(w, id), out = {
      id: d.id, name: d.name, definition: (o && o.definition) || d.definition, formula: d.formula, unit: d.unit, good: d.good, dims: d.dims.slice(), scopes: d.scopes.slice(),
      sources: d.sources.slice(), dependsOn: d.dependsOn.slice(), min: d.min ? assign({}, d.min, { text: d.min.text || 'needs ' + d.min.n + ' ' + d.min.of }) : null,
      options: {}, version: (o && o.version) || 1, effVersion: effVersion(w, id), changedTick: o ? o.changedTick : null, history: o ? o.history.slice() : []
    };
    Object.keys(d.options).forEach(function (k) { out.options[k] = assign({}, d.options[k], { value: optionValue(w, id, k) }); });
    return out;
  };
  D.list = function (opts) {
    opts = opts || {};
    var q = String(opts.search || '').toLowerCase();
    return DEFS.map(function (d) { return D.get(d.id, opts.world); }).filter(function (d) {
      return (!q || (d.name + ' ' + d.definition + ' ' + d.id).toLowerCase().indexOf(q) >= 0) && (!opts.dimension || d.dims.indexOf(opts.dimension) >= 0) && (!opts.source || d.sources.indexOf(opts.source) >= 0);
    });
  };
  D.ids = function () { return DEFS.map(function (d) { return d.id; }); };

  function defineActions() {
    var C = MC.catalog;
    if (!C || !C.define || C.get('dict/redefine')) return;
    C.define('dict/redefine', {
      by: ['user'], label: 'Change a metric definition',
      entity: function () { return undefined; },
      validate: function (w, p, ctx) {
        if (C.can && ctx.user && !C.can(ctx.by, 'settings')) return 'Your role can’t change metric definitions.';
        var id = resolve(p && p.id), d = id && BY[id];
        if (!d) return 'That metric isn’t in the dictionary.';
        var has = false;
        if (p.definition !== undefined) {
          if (typeof p.definition !== 'string' || p.definition.trim().length < 12 || p.definition.length > 300) return 'Write the definition as one plain sentence (12 to 300 characters).';
          has = true;
        }
        if (p.option !== undefined) {
          var op = d.options[p.option && p.option.key];
          if (!op) return 'This metric has no such option.';
          if (op.values.indexOf(p.option.value) < 0) return 'Choose one of: ' + op.values.join(', ') + '.';
          has = true;
        }
        return has ? null : 'Nothing to change.';
      },
      reduce: function (w, p, ctx) {
        var id = resolve(p.id), cur = w.dict || { defs: {}, ver: 0 }, o = cur.defs[id] || { version: 1, history: [], options: {} };
        var d = BY[id], text = (p.definition !== undefined ? p.definition.trim() : (o.definition || d.definition)), opts = assign({}, o.options), what = [];
        if (p.definition !== undefined && p.definition.trim() !== (o.definition || d.definition)) what.push('wording');
        if (p.option) { if (optionValue(w, id, p.option.key) !== p.option.value) what.push(d.options[p.option.key].label.toLowerCase() + ' ' + p.option.value); opts[p.option.key] = p.option.value; }
        if (!what.length) return 'That is already how it is defined.';
        var version = o.version + 1, nd = assign({}, cur.defs);
        nd[id] = { version: version, definition: text, options: opts, changedTick: ctx.tick, by: ctx.by || ctx.origin,
          history: o.history.concat([{ version: version, tick: ctx.tick, by: ctx.by || ctx.origin, note: p.note ? String(p.note).slice(0, 240) : null, what: what.join(', '), definition: text, options: opts }]).slice(-20) };
        w.dict = { defs: nd, ver: (cur.ver || 0) + 1 };
        MC.util.bump(w, 'metrics');   // numbers read through the dictionary may change; refresh anything memoized on metrics
      },
      inverse: function (w, p) {
        var id = resolve(p.id), o = ov(w, id), d = BY[id], inv = { id: id };
        if (!d) return [];
        if (p.definition !== undefined) inv.definition = (o && o.definition) || d.definition;
        if (p.option) inv.option = { key: p.option.key, value: optionValue(w, id, p.option.key) };
        return [{ type: 'dict/redefine', payload: inv }];
      },
      describe: function (w, p) {
        var d = BY[resolve(p.id)], bits = [];
        if (p.definition !== undefined) bits.push('wording');
        if (p.option && d) bits.push(d.options[p.option.key].label.toLowerCase() + ' to ' + p.option.value);
        var dep = d ? bumpDeps(d.id).map(function (x) { return BY[x].name; }) : [];
        return 'You changed how “' + (d ? d.name : p.id) + '” is defined (' + bits.join(', ') + ')' + (dep.length ? '; ' + dep.join(', ') + ' now show a changed definition' : '');
      }
    });
    if (C.UNDO_TABLE) C.UNDO_TABLE['dict/redefine'] = ['setting', 'restores the previous definition'];
  }

  // Metrics whose definition changed since a stamp (what a saved report was built on).
  D.stamp = function (w, ids) { var o = {}; (ids || []).forEach(function (i) { var id = resolve(i); if (id) o[id] = effVersion(w, id); }); return o; };
  D.drift = function (w, stamp) {
    var out = [];
    sortedKeys(stamp).forEach(function (i) {
      var id = resolve(i);
      if (!id) return;
      var now = effVersion(w, id), was = stamp[i];
      if (now === was) return;
      var own = ov(w, id), via = null;
      if (!(own && own.version > 1)) via = sortedKeys(upstream(id)).filter(function (u) { return ov(w, u) && ov(w, u).version > 1; })[0] || null;   // the change came from something it is built on
      var last = (via ? ov(w, via) : own), h = last && last.history[last.history.length - 1];
      out.push({ id: id, name: BY[id].name, from: was, to: now, tick: last ? last.changedTick : null, note: h ? h.note : null, via: via,
        text: BY[id].name + ': changed definition' + (via ? ' (' + BY[via].name + ' changed)' : '') + (h ? ', ' + h.what : '') + '.' });
    });
    return out;
  };

  /* ---------------- periods and scopes ---------------- */
  D.period = function (w, range) {
    range = range || {};
    var t = today(w), D0 = MC.time.DAY0, to = isNum(range.toDay) ? range.toDay : t, from;
    if (isNum(range.fromDay)) from = range.fromDay; else if (range.range === 'all') from = D0; else if (isNum(range.range)) from = to - range.range + 1; else from = to - 29;
    from = Math.max(D0, from); to = Math.min(to, t);
    if (to < from) to = from;
    return { fromDay: from, toDay: to, days: to - from + 1, partialToday: to === t };
  };
  D.previous = function (w, range) {
    var p = D.period(w, range), D0 = MC.time.DAY0, to = p.fromDay - 1, from = to - p.days + 1;
    if (to < D0) return { fromDay: D0, toDay: D0 - 1, days: 0, partialToday: false, empty: true };
    return { fromDay: Math.max(D0, from), toDay: to, days: to - Math.max(D0, from) + 1, partialToday: false, short: from < D0 };
  };
  function campaignsOfSegment(w, sid) {
    return w.campaigns.order.filter(function (id) { var c = w.campaigns.byId[id]; return c && (c.segmentId === sid || (c.include || []).indexOf(sid) >= 0); });
  }
  // -> { ids: [..]|null, channel|null, kind: 'none'|'campaign'|'goal'|'audience'|'channel', key }
  function resolveScope(w, scope) {
    scope = scope || {};
    var out = { ids: null, channel: scope.channel && scope.channel !== 'all' ? scope.channel : null, kind: 'none', campaignId: null, missionId: null, segmentId: null };
    if (scope.campaignId) { out.ids = w.campaigns.byId[scope.campaignId] ? [scope.campaignId] : []; out.kind = 'campaign'; out.campaignId = scope.campaignId; }
    else if (scope.campaignIds && scope.campaignIds.length) { out.ids = scope.campaignIds.filter(function (id) { return w.campaigns.byId[id]; }); out.kind = 'campaign'; }
    else if (scope.missionId) { var m = MC.metrics.mission(w, scope.missionId); out.ids = m ? m.campaignIds : []; out.kind = 'goal'; out.missionId = scope.missionId; }
    else if (scope.segmentId) { out.ids = campaignsOfSegment(w, scope.segmentId); out.kind = 'audience'; out.segmentId = scope.segmentId; }
    else if (out.channel) out.kind = 'channel';
    out.key = [out.kind, out.campaignId || out.missionId || out.segmentId || (out.ids ? out.ids.join(',') : ''), out.channel || ''].join('|');
    return out;
  }
  function scopeAllowed(d, sc) {
    if (d.scopes.indexOf(sc.kind) >= 0) return true;
    return false;
  }

  /* ---------------- computing ---------------- */
  function filt(d, sc, p, key) {
    var f = { metric: key, fromDay: p.fromDay, toDay: p.toDay };
    if (sc.ids) f.campaignIds = sc.ids.length ? sc.ids : ['__none__'];
    if (sc.channel) f.channel = sc.channel;
    if (d.camp && !sc.ids && !sc.channel) f.campaignsOnly = true;
    return f;
  }
  // Message metrics count email, SMS and push only (ads have clicks but no sends, which made click rates above 100%).
  function ser(w, d, sc, p, key) {
    if (!d.owned || sc.channel) return S().series(w, filt(d, sc, p, key));
    var acc = null;
    MC.CH.OWNED.forEach(function (ch) {
      var pts = S().series(w, filt(d, assign({}, sc, { channel: ch }), p, key));
      if (!acc) acc = pts.map(function (x) { var o = { day: x.day, value: x.value }; if (x.partial) o.partial = true; return o; });
      else for (var i = 0; i < pts.length; i++) acc[i].value += pts[i].value;
    });
    return acc;
  }
  function parts(w, d, sc, p, key) { return ser(w, d, sc, p, key); }
  function sumSeries(pts) { var s = 0; for (var i = 0; i < pts.length; i++) s += pts[i].value; return s; }
  function basisKey(w, d, num) { var b = optionValue(w, d.id, 'basis'); return b === 'delivered' ? 'delivered' : num; }
  // The numerator and denominator metric keys (select.js series names) for a ratio.
  function ratioKeys(w, d) {
    switch (d.id) {
      case 'open_rate': return ['opens', 'delivered'];
      case 'ctr': return ['clicks', basisKey(w, d, 'sends')];
      case 'cvr': return ['conversions', basisKey(w, d, 'sends')];
      case 'unsub_rate': return ['unsubs', 'delivered'];
      case 'roas': return ['revenue', 'cost'];
      case 'aov': return ['revenue', 'conversions'];
    }
    return null;
  }
  function ratioParts(w, d, sc, p) {
    var k = ratioKeys(w, d), campish = d.id === 'roas';
    var dd = campish ? assign({}, d, { camp: true }) : d;
    return [ser(w, dd, sc, p, k[0]), ser(w, dd, sc, p, k[1])];
  }
  function fmtN(n) { return MC.fmt.num(Math.round(n)); }

  function people(w, sc, d) {
    var P = w.profiles, bits = null, out = [];
    if (sc.segmentId && MC.segments && MC.segments.members) { try { bits = MC.segments.members(w, sc.segmentId); } catch (e) { bits = null; } }
    for (var i = 0; i < P.n; i++) if (P.orders[i] > 0 && (!bits || bits[i])) out.push(i);
    return out;
  }
  function special(w, d, sc, p) {
    var M = MC.metrics, r = { raw: null, n: 0, interval: null, reason: null }, P = w.profiles, i;
    if (d.id === 'lift' || d.id === 'revenue_incremental') {
      var ls = sc.campaignId ? { campaignId: sc.campaignId } : sc.missionId ? { missionId: sc.missionId } : sc.segmentId ? { segmentId: sc.segmentId } : null;
      if (!ls) { r.reason = 'Pick a campaign or goal.'; return r; }
      var l = M.lift(w, ls);
      r.n = l.nControl;
      if (d.id === 'lift') {
        if (!l.ready) { r.reason = l.note; return r; }
        r.raw = l.liftPct / 100; r.interval = { lo: l.lo / 100, hi: l.hi / 100 }; return r;
      }
      var rc = M.reconcile(w, ls.campaignId ? ls : { missionId: ls.missionId });
      if (!rc || !rc.ready) { r.reason = rc && rc.text ? rc.text : (l.note || 'Not enough data yet.'); return r; }
      r.raw = rc.incremental; r.interval = { lo: rc.incrementalLo, hi: rc.incrementalHi }; return r;
    }
    if (d.id === 'reach') {
      var c = sc.campaignId && M.campaign(w, sc.campaignId);
      if (!c) { r.reason = 'Pick a campaign.'; return r; }
      r.raw = c.reached; r.n = c.reached; return r;
    }
    var ids = people(w, sc, d);
    r.n = ids.length;
    if (d.id === 'ltv') { var s = 0; ids.forEach(function (j) { s += P.ltv[j]; }); r.raw = ids.length ? s / ids.length : null; return r; }
    var k = 0, win = +optionValue(w, d.id, 'windowDays') || 90, t = today(w);
    for (i = 0; i < ids.length; i++) {
      var j2 = ids[i];
      if (d.id === 'repeat_rate' && P.orders[j2] >= 2) k++;
      else if (d.id === 'active_rate' && t - P.lastOrder[j2] <= win) k++;
    }
    r.raw = ids.length ? k / ids.length : null;
    if (ids.length) { var w2 = MC.util.wilson(k, ids.length); r.interval = { lo: w2[0], hi: w2[1] }; }
    return r;
  }

  /* ---------------- freshness and lineage ---------------- */
  var fresh = null;   // { summary, atMs } from /api/summary (real mode)
  D.setFreshness = function (summary, atMs) { fresh = summary && typeof summary === 'object' ? { summary: summary, atMs: atMs || Date.now() } : null; };
  D.clearFreshness = function () { fresh = null; };
  function rowsOf(w, src) {
    var P = w.profiles, days = (w.metrics && w.metrics.days) || [], F = MC.F, s = 0, i;
    if (src === 'customers') return P ? P.n : 0;
    if (src === 'holdout') { var b = MC.sim && MC.sim.universalHoldoutBits ? MC.sim.universalHoldoutBits(w) : null, n = 0; if (b) for (i = 0; i < b.length; i++) n += b[i]; return n; }
    var idx = src === 'orders' ? F.CONV : src === 'messages' ? F.SENT : F.IMPR;
    for (i = 0; i < days.length; i++) s += days[i].tot ? days[i].tot[idx] : 0;
    return Math.round(s);
  }
  function msToTick(w, ms) { return MC.real && MC.real.tickAt ? MC.real.tickAt(w, ms) : null; }
  function sourceState(w, src) {
    var def = SOURCES[src], now = w.meta.tick, out = { id: src, label: def.label, rows: rowsOf(w, src), staleAfterHours: def.staleHours, asOf: now, lagHours: 0, status: 'fresh', staleSince: null, text: '' };
    if (!isReal(w)) { out.text = def.label + ': sample data, current as of ' + MC.fmt.stamp(now) + '.'; out.mode = 'sample'; return out; }
    var Rw = w.real || {}, nowT = MC.real && MC.real.nowTick ? MC.real.nowTick(w) : now, asOf = null, known = false, bad = null;
    var snapTick = Rw.asOf ? msToTick(w, Rw.asOf) : null;
    if (src === 'orders') asOf = Math.max(Rw.lastOrderTick || -Infinity, snapTick === null ? -Infinity : snapTick);
    else if (src === 'messages') asOf = Rw.lastIngestTick !== undefined ? Rw.lastIngestTick : (snapTick === null ? null : snapTick);
    else asOf = snapTick;
    if (asOf === -Infinity) asOf = null;
    var conns = (fresh && fresh.summary.freshness && fresh.summary.freshness.connections) || null;
    if (conns) {
      known = true;
      conns.forEach(function (c) {
        if ((PROVIDER[c.provider] || []).indexOf(src) < 0) return;
        var st = String(c.status || ''), syncT = c.last_sync_at ? msToTick(w, Date.parse(c.last_sync_at)) : null;
        if (st && st !== 'connected') bad = bad || { why: c.provider + ' is ' + st, since: syncT };
        else if (syncT !== null && src !== 'orders' && nowT - syncT > def.staleHours) bad = bad || { why: c.provider + ' last synced ' + MC.fmt.rel(syncT, nowT), since: syncT + def.staleHours };
        else if (syncT !== null && src === 'orders' && nowT - syncT > def.staleHours) bad = bad || { why: c.provider + ' last synced ' + MC.fmt.rel(syncT, nowT), since: syncT + def.staleHours };
      });
    }
    out.asOf = asOf; out.lagHours = asOf === null ? null : Math.max(0, nowT - asOf); out.mode = 'real';
    if (bad) { out.status = 'stale'; out.staleSince = bad.since; out.text = def.label + ' is stale: ' + bad.why + '.'; }
    else if (!known && asOf === null) { out.status = 'unknown'; out.text = def.label + ': freshness not checked yet.'; }
    else out.text = def.label + ': ' + (asOf === null ? 'as of the last check.' : 'as of ' + MC.fmt.stamp(asOf) + '.');
    return out;
  }
  D.sourcesFor = function (w, id) { id = resolve(id); return id ? BY[id].sources.map(function (s) { return sourceState(w, s); }) : []; };

  D.lineage = function (w, id, scope) {
    id = resolve(id);
    var d = id && D.get(id, w);
    if (!d) return null;
    var srcs = d.sources.map(function (s) { return sourceState(w, s); }), stale = srcs.filter(function (s) { return s.status === 'stale'; }), unk = srcs.filter(function (s) { return s.status === 'unknown'; });
    var asOf = srcs.reduce(function (m, s) { return s.asOf === null ? m : (m === null ? s.asOf : Math.min(m, s.asOf)); }, null);
    var sc = resolveScope(w, scope), path = [];
    var rk = ratioKeys(w, BY[id]);
    if (BY[id].special) path.push('Computed from ' + d.sources.map(function (s) { return SOURCES[s].label.toLowerCase(); }).join(', ') + ' by ' + d.formula + '.');
    else if (rk) path.push(d.name + ' = ' + d.formula + ' over the chosen dates' + (sc.kind !== 'none' ? ' for ' + sc.kind : '') + '.');
    else path.push('Daily ' + d.name.toLowerCase() + ' summed over the chosen dates' + (sc.kind !== 'none' ? ' for ' + sc.kind : '') + '.');
    d.dependsOn.forEach(function (u) { path.push('Uses ' + BY[u].name.toLowerCase() + ' (' + BY[u].formula + ').'); });
    var o = ov(w, id), quality = stale.length ? 'stale' : (unk.length ? 'unknown' : 'fresh');
    var since = stale.reduce(function (m, s) { return s.staleSince === null ? m : (m === null ? s.staleSince : Math.min(m, s.staleSince)); }, null);
    return { id: id, name: d.name, definition: d.definition, formula: d.formula, version: d.version, effVersion: d.effVersion, changedTick: o ? o.changedTick : null,
      asOf: asOf, rows: srcs.reduce(function (m, s) { return Math.max(m, s.rows || 0); }, 0), quality: quality, staleSince: since, sources: srcs, feeds: d.dependsOn.slice(), path: path,
      text: stale.length ? d.name + ' may be out of date: ' + stale.map(function (s) { return s.text; }).join(' ') : d.name + ': ' + (asOf === null ? 'freshness not checked yet' : 'as of ' + MC.fmt.stamp(asOf)) + (isReal(w) ? '' : ' (sample data)') + '.' };
  };

  /* ---------------- value, compare, series ---------------- */
  D.format = function (id, v, opts) {
    id = resolve(id);
    if (!isNum(v)) return '—';
    var d = id && BY[id], F = MC.fmt;
    switch (d && d.unit) {
      case 'money': return F.money(v, opts && opts.compact ? { compact: true } : (Math.abs(v) < 100 && v !== Math.round(v) ? { cents: true } : undefined));
      case 'pct': return F.pct(v, Math.abs(v) >= 0.1 ? 1 : 2);
      case 'x': return F.ratio(v, 2);
      default: return F.num(v, opts && opts.compact ? { compact: true } : undefined);
    }
  };

  function enoughOf(w, d, raw, num, den, spend, conv) {
    if (!d.min) return null;
    if (d.id === 'roas') { var M = MC.metrics; return spend >= (M.ROAS_MIN_SPEND || 100) && conv >= (M.ROAS_MIN_CONVERSIONS || 30) ? null : 'Not enough data yet: ' + d.min.text + '.'; }
    return den >= d.min.n ? null : 'Not enough data yet: ' + fmtN(den) + ' of ' + fmtN(d.min.n) + ' ' + d.min.of + '.';
  }

  D.value = function (w, id, scope, range) {
    var rid = resolve(id), d = rid && BY[rid];
    if (!d) return { ok: false, id: id, error: 'unknown', reason: 'That metric isn’t in the dictionary.', value: null };
    var g = D.get(rid, w), sc = resolveScope(w, scope), p = D.period(w, range);
    var out = { ok: true, id: rid, name: g.name, unit: g.unit, value: null, raw: null, display: 'Not enough data yet', n: 0, enough: false, reason: null, interval: null, period: p, scope: sc, asOf: w.meta.tick,
      quality: 'fresh', staleText: null, version: g.effVersion, definition: g.definition, good: g.good };
    if (!scopeAllowed(d, sc)) { out.ok = false; out.error = 'scope'; out.reason = g.name + ' can’t be broken down by ' + sc.kind + (rid === 'revenue' || rid === 'orders' ? '; use ' + (rid === 'revenue' ? 'Revenue credited' : 'Campaign orders') + ' for a campaign.' : '.'); out.display = '—'; return out; }
    var lin = D.lineage(w, rid, scope);
    out.quality = lin.quality; out.staleText = lin.quality === 'stale' ? lin.text : null; out.asOf = lin.asOf === null ? w.meta.tick : lin.asOf;
    var raw = null, n = 0, ci = null, rs;
    if (d.special) {
      rs = special(w, d, sc, p); raw = rs.raw; n = rs.n; ci = rs.interval;
      if (raw === null) { out.reason = rs.reason || ('Not enough data yet: ' + (d.min ? d.min.text : 'no data') + '.'); out.n = n; return out; }
      if (d.min && d.min.n && !(d.id === 'lift' || d.id === 'revenue_incremental') && n < d.min.n) { out.raw = raw; out.n = n; out.reason = 'Not enough data yet: ' + fmtN(n) + ' of ' + fmtN(d.min.n) + ' ' + d.min.of + '.'; return out; }
    } else if (ratioKeys(w, d)) {
      var pr = ratioParts(w, d, sc, p), a = sumSeries(pr[0]), b = sumSeries(pr[1]);
      n = b; if (b > 0) raw = a / b;
      var why = enoughOf(w, d, raw, a, rid === 'roas' ? b : b, rid === 'roas' ? b : 0, rid === 'roas' ? a : 0);
      if (rid === 'roas') { var cv = sumSeries(S().series(w, assign(filt(d, sc, p, 'conversions'), { campaignsOnly: !sc.ids && !sc.channel }))); why = enoughOf(w, d, raw, a, b, b, cv); }
      if (raw === null) { out.n = n; out.reason = why || ('Not enough data yet: no ' + (d.min ? d.min.of : 'data') + ' in this period.'); return out; }
      if (why) { out.raw = raw; out.n = n; out.reason = why; return out; }
      if (d.unit === 'pct' && rid !== 'aov') { var wl = MC.util.wilson(Math.min(a, b), b); ci = { lo: wl[0], hi: wl[1] }; }
    } else {
      raw = sumSeries(parts(w, d, sc, p, d.series)); n = raw;
    }
    out.raw = raw; out.value = raw; out.n = n; out.enough = true; out.interval = ci; out.display = D.format(rid, raw);
    return out;
  };

  D.series = function (w, id, scope, range) {
    var rid = resolve(id), d = rid && BY[rid];
    if (!d) return [];
    var sc = resolveScope(w, scope), p = D.period(w, range);
    if (!scopeAllowed(d, sc) || (d.special && !d.series)) return [];
    if (!d.special && !(ratioKeys(w, d))) return parts(w, d, sc, p, d.series).map(function (x) { var o = { day: x.day, value: x.value }; if (x.partial) o.partial = true; return o; });
    if (d.special) return [];
    var pr = ratioParts(w, d, sc, p);
    return pr[0].map(function (x, i) { var den = pr[1][i].value, o = { day: x.day, value: den > 0 ? x.value / den : null }; if (x.partial) o.partial = true; return o; });
  };

  D.compare = function (w, id, scope, range) {
    var cur = D.value(w, id, scope, range), prevR = D.previous(w, range), prev = null;
    if (!prevR.empty) prev = D.value(w, id, scope, { fromDay: prevR.fromDay, toDay: prevR.toDay });
    var out = { current: cur, previous: prev, previousPeriod: prevR, delta: null, deltaPct: null, direction: null, text: '' };
    if (!cur.ok) return out;
    if (!prev || !prev.enough || !cur.enough) { out.text = prev && !prev.enough ? 'No earlier period to compare yet.' : (cur.reason || ''); return out; }
    out.delta = cur.raw - prev.raw; out.deltaPct = prev.raw !== 0 ? (cur.raw - prev.raw) / Math.abs(prev.raw) : null;
    var tiny = Math.abs(out.deltaPct === null ? 1 : out.deltaPct) < 0.005, good = BY[resolve(id)].good;
    out.direction = tiny || good === 'flat' ? 'flat' : ((out.delta > 0) === (good === 'up') ? 'better' : 'worse');
    out.text = cur.name + ' is ' + cur.display + ', ' + (tiny ? 'level with' : (out.delta > 0 ? 'up ' : 'down ') + (out.deltaPct === null ? '' : MC.fmt.pct(Math.abs(out.deltaPct), 1) + ' on')) + ' the previous ' + prevR.days + ' days (' + prev.display + ').';
    return out;
  };

  defineActions();
})();
