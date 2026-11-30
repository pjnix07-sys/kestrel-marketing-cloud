/* Marketing Cloud - MC.experiments: tests with a plain power calculator, an honest readout, and attribution models side by side
   (Phase 6, lane M3; docs/GAPS-PLAN.md Phase 6, F20; docs/research/analytics-reporting.md section 6, items 5 and 6).

   EXPERIMENTS. world.experiments = { order: [id], byId: { id: card } }, created by the first experiment action (absent = none).
   A card is a question in a sentence plus: hypothesis, the variants and the split, a primary metric and guardrail metrics, the smallest
   difference worth finding (minimum detectable effect, relative), the sample that needs, and the days to reach it. Two kinds:
     variants  two or more variants of one campaign channel (campaigns, journeys and programs are all campaigns) share traffic by a fixed split.
     holdout   people who were messaged against people the workspace holds out from every message (does it add anything at all).
   Method (one method, stated in Details): FIXED SAMPLE. The sample per variant is worked out before the test starts from the baseline rate and the
   smallest effect worth finding (two-sided, 5% false positive, 80% power; Sidak-adjusted when there are several variants against one control).
   Until every variant has that sample the readout shows the range so far and says "not enough data yet": it can never show a winner. This is what
   makes it safe to look every day. Intervals are a 95% range on the relative change (log rate ratio). A sample-ratio check (chi-square, p < 0.001)
   says when traffic did not split as planned; guardrails (for example unsubscribes) are checked with a stricter 99% range and block a winner.
   Cuts by segment are labelled exploratory elsewhere and never decide.

   ATTRIBUTION. Five models over the same orders and the same lookback window (1, 3, 7, 14 or 30 days): last touch, first touch, linear,
   position based (40/20/40), time decay (7-day half-life). They share the same revenue so totals never change; only the split moves, and the spread
   between models is the headline. Credit is stored per order at booking time (js/core/sim.js attributeModels; real orders go through the same code).
   Incrementality (the 5% holdout, MC.metrics.reconcile) is the reference: credited against caused, and a campaign with a finished holdout read has its credit scaled.

   Pure reads of the world; nothing here has a clock or randomness. Real workspaces use only their own numbers and say "not enough data yet". */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var X = MC.experiments = MC.experiments || {};

  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function F() { return MC.F; }
  function T() { return MC.time; }
  function camp(w, id) { return w && w.campaigns && w.campaigns.byId && w.campaigns.byId[id]; }
  function pct(x, dp) { return MC.fmt.pct(x, dp === undefined ? 0 : dp); }
  function num(x) { return MC.fmt.num(Math.round(x)); }
  function isReal(w) { return !!(w && w.meta && w.meta.real); }
  function sg(x, dp) { return (x > 0 ? '+' : (x < 0 ? '−' : '')) + Math.abs(x * 100).toFixed(dp === undefined ? 0 : dp) + '%'; }

  /* ======================= numbers ======================= */
  // Inverse of the normal CDF (Acklam's rational approximation, error below 1.2e-9).
  X.zInv = function (p) {
    if (!(p > 0 && p < 1)) return p <= 0 ? -Infinity : Infinity;
    var a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    var b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
    var c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    var d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
    var q, r;
    if (p < 0.02425) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    if (p > 1 - 0.02425) { q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    q = p - 0.5; r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  };
  function lgamma(x) {
    var c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    var y = x, t = x + 5.5, s = 1.000000000190015;
    t -= (x + 0.5) * Math.log(t);
    for (var j = 0; j < 6; j++) s += c[j] / ++y;
    return -t + Math.log(2.5066282746310005 * s / x);
  }
  // Upper regularised gamma Q(a, x).
  function gammaQ(a, x) {
    if (x <= 0) return 1;
    var i, gln = lgamma(a);
    if (x < a + 1) {
      var ap = a, sum = 1 / a, del = sum;
      for (i = 0; i < 300; i++) { ap += 1; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-12) break; }
      return Math.max(0, 1 - sum * Math.exp(-x + a * Math.log(x) - gln));
    }
    var b = x + 1 - a, c = 1e300, d = 1 / b, h = d, an;
    for (i = 1; i < 300; i++) {
      an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
      c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; var del2 = d * c; h *= del2;
      if (Math.abs(del2 - 1) < 1e-12) break;
    }
    return Math.min(1, Math.exp(-x + a * Math.log(x) - gln) * h);
  }
  X.chi2p = function (stat, df) { return df > 0 ? gammaQ(df / 2, stat / 2) : 1; };

  /* ======================= metrics ======================= */
  // num / den are fact keys (MC.F). dict is the metric dictionary id (js/core/dictionary.js, MC.dict) when that file is loaded.
  var METRICS = {
    click_rate: { id: 'click_rate', dict: ['ctr', 'click_rate'], name: 'Click rate', per: 'send', num: 'CLICK', den: 'SENT', good: 'up', channels: ['email', 'sms', 'push'],
      def: 'Clicks divided by messages sent.' },
    conversion_rate: { id: 'conversion_rate', dict: ['cvr', 'conversion_rate'], name: 'Orders per send', per: 'send', num: 'CONV', den: 'SENT', good: 'up', channels: ['email', 'sms', 'push'],
      def: 'Orders credited to the message divided by messages sent.' },
    open_rate: { id: 'open_rate', dict: ['open_rate', 'opens'], name: 'Open rate', per: 'delivered message', num: 'OPEN', den: 'DELIV', good: 'up', channels: ['email', 'push'],
      def: 'Opens divided by messages delivered. Opens undercount in email apps that hide them, so it is not offered as the deciding result by default.' },
    unsub_rate: { id: 'unsub_rate', dict: ['unsubscribe_rate', 'unsub_rate', 'unsubscribes'], name: 'Unsubscribe rate', per: 'delivered message', num: 'UNSUB', den: 'DELIV', good: 'down', channels: ['email', 'sms', 'push'],
      def: 'People who unsubscribed divided by messages delivered.' }
  };
  X.METRICS = METRICS;
  X.PRIMARY_CHOICES = ['click_rate', 'conversion_rate', 'open_rate'];
  X.GUARDRAIL_CHOICES = ['unsub_rate'];
  // The governed dictionary (lane M1) has the last word on a metric's name and definition when it is present.
  X.metric = function (id) {
    var m = METRICS[id];
    if (!m) return null;
    var out = { id: m.id, name: m.name, per: m.per, num: m.num, den: m.den, good: m.good, channels: m.channels, def: m.def, fromDictionary: false };
    try {
      if (MC.dict && typeof MC.dict.get === 'function') {
        for (var i = 0; i < m.dict.length; i++) {
          var d = MC.dict.get(m.dict[i]);
          if (d) { out.name = d.name || out.name; out.def = d.definition || d.def || out.def; out.fromDictionary = true; out.dictId = d.id || m.dict[i]; break; }
        }
      }
    } catch (e) { /* the local wording stands */ }
    return out;
  };

  /* ======================= power calculator ======================= */
  // {baseline, mde (relative, 0.1 = 10%), alpha, power, arms, dailySends} -> {ok, perArm, total, days, ...}
  X.power = function (o) {
    o = o || {};
    var p1 = +o.baseline, mde = +o.mde, alpha = isNum(o.alpha) ? o.alpha : 0.05, pw = isNum(o.power) ? o.power : 0.8, arms = Math.max(2, o.arms | 0 || 2);
    if (!(p1 > 0 && p1 < 1)) return { ok: false, reason: 'There is no baseline rate yet. Enter the rate you expect, or wait for the first sends.' };
    if (!(mde > 0 && mde <= 5)) return { ok: false, reason: 'Pick the smallest change worth finding, for example 10%.' };
    var p2 = Math.min(0.999, p1 * (1 + mde)), m = arms - 1, aAdj = 1 - Math.pow(1 - alpha, 1 / m);
    var zA = X.zInv(1 - aAdj / 2), zB = X.zInv(pw), pbar = (p1 + p2) / 2;
    var n = Math.ceil(Math.pow(zA * Math.sqrt(2 * pbar * (1 - pbar)) + zB * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2)), 2) / Math.pow(p2 - p1, 2));
    var out = { ok: true, perArm: n, total: n * arms, arms: arms, baseline: p1, target: p2, mde: mde, alpha: alpha, power: pw, days: null, dailySends: isNum(o.dailySends) ? o.dailySends : null };
    if (out.dailySends > 0) out.days = Math.max(1, Math.ceil(out.total / out.dailySends));
    return out;
  };
  // The smallest relative change a test could find within `days` at this pace (bisection on the same calculator).
  X.mdeFor = function (o, days) {
    if (!(o && o.dailySends > 0 && days > 0)) return null;
    var budget = o.dailySends * days, lo = 0.005, hi = 5, i;
    function n(m) { var r = X.power({ baseline: o.baseline, mde: m, arms: o.arms, alpha: o.alpha, power: o.power }); return r.ok ? r.total : Infinity; }
    if (!(n(hi) <= budget)) return null;
    for (i = 0; i < 40; i++) { var mid = (lo + hi) / 2; if (n(mid) <= budget) hi = mid; else lo = mid; }
    return hi;
  };
  X.powerText = function (pw, unit) {
    if (!pw || !pw.ok) return pw ? pw.reason : '';
    var u = unit || 'sends';
    return 'To tell a ' + pct(pw.mde, 0) + ' change from chance (from a ' + pct(pw.baseline, 1) + ' rate), each variant needs about ' + num(pw.perArm) + ' ' + u + ' (' + num(pw.total) + ' in all)' +
      (pw.days ? '; at about ' + num(pw.dailySends) + ' a day that is ' + num(pw.days) + (pw.days === 1 ? ' day.' : ' days.') : '; there is not enough sending yet to say how many days.');
  };

  /* ======================= state ======================= */
  X.slice = function (w) { return (w && w.experiments) || { order: [], byId: {} }; };
  X.get = function (w, id) { return X.slice(w).byId[id] || null; };
  X.list = function (w) { var s = X.slice(w); return s.order.map(function (id) { return s.byId[id]; }).filter(Boolean); };
  X.active = function (w, cid, ch) {
    var l = X.list(w);
    for (var i = 0; i < l.length; i++) if (l[i].kind === 'variants' && l[i].target.campaignId === cid && l[i].target.channel === ch && (l[i].status === 'running' || l[i].status === 'draft')) return l[i];
    return null;
  };
  // A running test holds its split steady: the Variant Optimizer leaves that channel alone (js/agents/optimizer.js).
  X.holdsSplit = function (w, cid, ch) {
    var l = X.list(w);
    for (var i = 0; i < l.length; i++) if (l[i].kind === 'variants' && l[i].status === 'running' && l[i].target.campaignId === cid && l[i].target.channel === ch) return true;
    return false;
  };
  X.liveVariants = function (w, cid, ch) {
    var vs = w.variants && w.variants.byId || {};
    return sortedKeys(vs).map(function (id) { return vs[id]; }).filter(function (v) { return v.campaignId === cid && v.channel === ch && (v.status === 'live' || v.status === 'draft'); })
      .sort(function (a, b) { return a.name < b.name ? -1 : (a.name > b.name ? 1 : (a.id < b.id ? -1 : 1)); });
  };
  // Campaign channels where a test can run: owned channels with two or more variants. Running first, then by name.
  X.testable = function (w) {
    var out = [], C = w.campaigns;
    (C.order || []).forEach(function (cid) {
      var c = C.byId[cid];
      if (!c || c.status === 'completed') return;
      c.channels.forEach(function (ch) {
        if (MC.CH.OWNED.indexOf(ch) < 0) return;
        var vs = X.liveVariants(w, cid, ch);
        if (vs.length >= 2) out.push({ campaignId: cid, channel: ch, name: c.name, status: c.status, variants: vs, kind: c.program ? 'program' : (c.journey && c.journey.steps && c.journey.steps.length > 3 ? 'journey' : 'campaign') });
      });
    });
    return out.sort(function (a, b) { return ((a.status === 'live' ? 0 : 1) - (b.status === 'live' ? 0 : 1)) || (a.name < b.name ? -1 : (a.name > b.name ? 1 : (a.channel < b.channel ? -1 : 1))); });
  };

  /* ======================= counts for a window ======================= */
  var cache = { w: null, rm: null, ex: null, va: null, t: null, v: {} };
  function memo(w, key, fn) {
    var rm = w.rev ? w.rev.metrics : 0;
    if (cache.w !== w || cache.rm !== rm || cache.ex !== w.experiments || cache.va !== w.variants || cache.t !== w.meta.tick) { cache = { w: w, rm: rm, ex: w.experiments, va: w.variants, t: w.meta.tick, v: {} }; }
    if (cache.v[key] === undefined) cache.v[key] = fn();
    return cache.v[key];
  }
  function firstDay(exp) { return isNum(exp.startTick) ? T().dayOf(exp.startTick) + 1 : null; }
  // Per-variant facts from the first full day after the test started to today.
  X.counts = function (w, exp, ids, win) {   /* P8-G: win {from, to} (days) restricts the count to a slice, for the exploratory cuts */
    var f = F(), days = (w.metrics && w.metrics.days) || [], d0 = firstDay(exp), out = {}, cid = exp.target.campaignId;
    ids = ids || exp.variants;
    ids.forEach(function (id) { out[id] = { sent: 0, deliv: 0, open: 0, click: 0, conv: 0, unsub: 0, rev: 0, byDay: {} }; });
    if (d0 === null) return out;
    for (var i = 0; i < days.length; i++) {
      var e = days[i];
      if (!e || e.day < d0) continue;
      if (win && (e.day < win.from || e.day > win.to)) continue;
      var cd = e.c && e.c[cid];
      if (!cd || !cd.v) continue;
      ids.forEach(function (id) {
        var x = cd.v[id];
        if (!x) return;
        var o = out[id];
        o.sent += x[f.SENT]; o.deliv += x[f.DELIV]; o.open += x[f.OPEN]; o.click += x[f.CLICK]; o.conv += x[f.CONV]; o.unsub += x[f.UNSUB]; o.rev += x[f.REV];
        o.byDay[e.day] = x[f.SENT];
      });
    }
    return out;
  };
  function cval(c, key) { return key === 'SENT' ? c.sent : key === 'DELIV' ? c.deliv : key === 'OPEN' ? c.open : key === 'CLICK' ? c.click : key === 'CONV' ? c.conv : key === 'UNSUB' ? c.unsub : 0; }

  // Sends per day on a campaign channel over the last 7 days that had any (what the test can spend), and the baseline rate for a metric.
  X.baseline = function (w, cid, ch, metricId) {
    var m = METRICS[metricId], f = F(), days = (w.metrics && w.metrics.days) || [], today = Math.floor(w.meta.tick / 24), num0 = 0, den0 = 0, sendDays = 0, sends = 0;
    for (var i = days.length - 1; i >= 0 && sendDays < 7; i--) {
      var e = days[i];
      if (!e || e.day >= today) continue;     // today is partial
      sendDays++;
      var cd = e.c && e.c[cid], x = cd && cd.ch && cd.ch[ch];
      if (x) sends += x[f.SENT];
    }
    for (var j = 0; j < days.length; j++) {
      var e2 = days[j], cd2 = e2 && e2.c && e2.c[cid], x2 = cd2 && cd2.ch && cd2.ch[ch];
      if (!x2) continue;
      num0 += x2[f[m.num]]; den0 += x2[f[m.den]];
    }
    return { rate: den0 > 0 && num0 > 0 ? num0 / den0 : null, n: den0, events: num0, dailySends: sendDays ? sends / sendDays : null };   // calendar average over the last 7 full days, so a one-off send does not read as a daily pace
  };

  /* ======================= readout ======================= */
  function ratioCI(kt, nt, kc, nc, z) {
    if (!(kt >= 5 && kc >= 5 && nt > 0 && nc > 0)) return null;
    var lr = Math.log((kt / nt) / (kc / nc)), se = Math.sqrt(Math.max(0, 1 / kt - 1 / nt + 1 / kc - 1 / nc));
    return { value: Math.exp(lr) - 1, lo: Math.exp(lr - z * se) - 1, hi: Math.exp(lr + z * se) - 1 };
  }
  // Newcombe hybrid-score interval for a difference of two rates.
  function diffCI(kt, nt, kc, nc, z) {
    if (!(nt > 0 && nc > 0)) return null;
    var pt = kt / nt, pc = kc / nc, a = MC.util.wilson(kt, nt, z), b = MC.util.wilson(kc, nc, z), d = pt - pc;
    return { value: d, lo: d - Math.sqrt(Math.pow(pt - a[0], 2) + Math.pow(b[1] - pc, 2)), hi: d + Math.sqrt(Math.pow(a[1] - pt, 2) + Math.pow(pc - b[0], 2)) };
  }
  X.Z95 = 1.959964; X.Z99 = 2.575829;

  // Pure: spec {control, variants[], split{}, primary, guardrails[], mde, alpha, perArm} and counts {id: {sent,deliv,open,click,conv,unsub}}.
  X.readoutFrom = function (spec, counts, extra) {
    extra = extra || {};
    var pm = X.metric(spec.primary), ctl = spec.control, ids = spec.variants.slice(), others = ids.filter(function (id) { return id !== ctl; });
    var alpha = isNum(spec.alpha) ? spec.alpha : 0.05, m = Math.max(1, others.length), aAdj = 1 - Math.pow(1 - alpha, 1 / m), z = X.zInv(1 - aAdj / 2);
    var need = spec.perArm || 0, nameOf = extra.names || {};
    var out = { primary: pm, perArm: need, arms: [], state: 'collecting', winner: null, srm: null, guardrails: [], headline: '', next: '', decision: 'keep', daysLeft: null, minN: 0, z: z };
    function arm(id) {
      var c = counts[id] || {}, n = cval(c, pm.den), k = cval(c, pm.num), ci = MC.util.wilson(k, n);
      return { id: id, name: nameOf[id] || id, n: n, k: k, rate: n > 0 ? k / n : null, lo: ci[0], hi: ci[1], sent: c.sent || 0 };
    }
    ids.forEach(function (id) { out.arms.push(arm(id)); });
    var ca = out.arms.filter(function (a) { return a.id === ctl; })[0];
    out.control = ca;
    var minN = Infinity;
    out.arms.forEach(function (a) { if (a.n < minN) minN = a.n; });
    out.minN = isFinite(minN) ? minN : 0;
    var enough = need > 0 && out.minN >= need;
    out.enough = enough;
    // sample ratio: sends per variant against the planned split
    var tot = 0, totShare = 0;
    ids.forEach(function (id) { tot += (counts[id] ? counts[id].sent : 0); totShare += (spec.split && spec.split[id]) || 0; });
    if (tot >= 200 && totShare > 0) {
      var chi = 0, worst = null;
      ids.forEach(function (id) {
        var e = tot * ((spec.split[id] || 0) / totShare), o = counts[id] ? counts[id].sent : 0;
        if (e > 0) chi += (o - e) * (o - e) / e;
        var dev = tot > 0 ? Math.abs(o / tot - (spec.split[id] || 0) / totShare) : 0;
        if (!worst || dev > worst.dev) worst = { id: id, dev: dev, got: tot > 0 ? o / tot : 0, planned: (spec.split[id] || 0) / totShare };
      });
      var p = X.chi2p(chi, ids.length - 1);
      out.srm = { p: p, flagged: p < 0.001, chi: chi, worst: worst, total: tot };
    }
    // each variant against the control
    out.compare = others.map(function (id) {
      var a = out.arms.filter(function (x) { return x.id === id; })[0], c = ca;
      var rr = ratioCI(a.k, a.n, c.k, c.n, z), df = diffCI(a.k, a.n, c.k, c.n, z);
      var verdict = 'collecting';
      if (rr && enough) verdict = rr.lo > 0 ? (pm.good === 'down' ? 'worse' : 'better') : (rr.hi < 0 ? (pm.good === 'down' ? 'better' : 'worse') : 'same');
      else if (enough) verdict = 'same';
      return { id: id, name: a.name, rel: rr, diff: df, verdict: verdict, ahead: rr ? rr.value : (a.rate !== null && c.rate ? a.rate / c.rate - 1 : null) };
    });
    // guardrails
    (spec.guardrails || []).forEach(function (gid) {
      var gm = X.metric(gid), rows = [], harmed = false, watching = false;
      if (!gm) return;
      var base = counts[ctl] || {}, bn = cval(base, gm.den), bk = cval(base, gm.num);
      others.forEach(function (id) {
        var c = counts[id] || {}, n = cval(c, gm.den), k = cval(c, gm.num), d = diffCI(k, n, bk, bn, X.Z99);
        var worse = d && (gm.good === 'down' ? d.lo > 0 : d.hi < 0) && (k + bk) >= 10;
        if (worse) harmed = true;
        if ((k + bk) < 10) watching = true;
        rows.push({ id: id, name: nameOf[id] || id, rate: n > 0 ? k / n : null, controlRate: bn > 0 ? bk / bn : null, diff: d, events: k, harmed: !!worse });
      });
      out.guardrails.push({ id: gid, name: gm.name, rows: rows, status: harmed ? 'harmed' : (watching ? 'watching' : 'ok') });
    });
    var harmedIds = {};
    out.guardrails.forEach(function (g) { g.rows.forEach(function (r) { if (r.harmed) harmedIds[r.id] = g.name; }); });
    // overall
    var best = null;
    out.compare.forEach(function (c) { if (c.verdict === 'better' && !harmedIds[c.id] && (!best || c.ahead > best.ahead)) best = c; });
    var perDay = extra.perDayPerArm;
    if (need > 0 && isNum(perDay) && perDay > 0) out.daysLeft = Math.max(0, Math.ceil((need - out.minN) / perDay));
    var lead = null;
    out.compare.forEach(function (c) { if (isNum(c.ahead) && (!lead || (pm.good === 'down' ? c.ahead < lead.ahead : c.ahead > lead.ahead))) lead = c; });
    function rng(c) { return c.rel ? ' (range ' + sg(c.rel.lo) + ' to ' + sg(c.rel.hi) + ')' : ''; }
    var unit = pm.name.toLowerCase();
    if (out.srm && out.srm.flagged) {
      out.state = 'broken'; out.decision = 'stop';
      var wst = out.srm.worst;
      out.headline = 'Traffic did not split as planned' + (wst ? ': ' + (nameOf[wst.id] || wst.id) + ' got ' + pct(wst.got, 0) + ' of sends against ' + pct(wst.planned, 0) + ' planned' : '') + '. Results are on hold because they can not be trusted.';
      out.next = 'Something other than chance is sending to the variants unevenly (for example a variant paused, or the split changed). Stop this test and start it again once that is fixed.';
    } else if (Object.keys(harmedIds).length) {
      out.state = 'harmed'; out.decision = 'stop';
      var hid = Object.keys(harmedIds)[0];
      out.headline = (nameOf[hid] || hid) + ' raised ' + harmedIds[hid].toLowerCase() + ', so it is not safe to ship.';
      out.next = 'Stop the test, or keep it running without that variant.';
    } else if (!enough) {
      out.state = 'collecting'; out.decision = 'keep';
      var haveText = need > 0 ? num(out.minN) + ' of the ' + num(need) + ' ' + (pm.per === 'send' ? 'sends' : 'delivered messages') + ' each variant needs' : 'no planned sample yet';
      out.headline = out.minN === 0 ? 'Not enough data yet. No messages have gone to the variants since the test started.' :
        'Not enough data yet: ' + haveText + '.' + (lead && lead.rel ? ' So far ' + lead.name + ' is ' + sg(lead.ahead) + ' on ' + unit + (lead.rel ? rng(lead) : '') + ', which can still be chance.' : '');
      out.next = out.daysLeft !== null && out.daysLeft > 0 ? 'About ' + out.daysLeft + (out.daysLeft === 1 ? ' more day' : ' more days') + ' at the current pace. No winner can be named before then.' : 'No winner can be named before every variant reaches the sample.';
    } else if (best) {
      out.state = 'winner'; out.winner = best.id; out.decision = 'ship';
      out.headline = best.name + ' wins on ' + unit + ': ' + sg(best.ahead) + rng(best) + ' against ' + out.control.name + ', after ' + num(out.minN) + ' ' + (pm.per === 'send' ? 'sends' : 'delivered messages') + ' per variant.';
      out.next = 'Ship ' + best.name + ' to everyone in this channel, or keep running to be surer.';
    } else if (out.compare.length && out.compare.every(function (c) { return c.verdict === 'worse'; })) {
      out.state = 'control_best'; out.decision = 'stop';
      out.headline = out.control.name + ' beat every other variant on ' + unit + '.';
      out.next = 'Stop the test and keep ' + out.control.name + '.';
    } else {
      out.state = 'no_difference'; out.decision = 'stop';
      var big = 0;
      out.compare.forEach(function (c) { if (c.rel) big = Math.max(big, Math.abs(c.rel.lo), Math.abs(c.rel.hi)); });
      out.headline = 'No clear difference after the planned sample' + (big ? '; a difference larger than ' + pct(big, 0) + ' on ' + unit + ' is ruled out' : '') + '.';
      out.next = 'Stop and keep what is running, or test something bolder.';
    }
    return out;
  };

  function namesOf(w, exp) {
    var o = {};
    exp.variants.forEach(function (id) { var v = w.variants && w.variants.byId[id]; o[id] = v ? 'Variant ' + v.name : id; });
    return o;
  }
  function holdoutReadout(w, exp) {
    var M = MC.metrics, lift = M && M.lift ? M.lift(w, { campaignId: exp.target.campaignId }) : null;
    var out = { kind: 'holdout', state: 'collecting', lift: lift, decision: 'keep', headline: '', next: '', needed: 100, grow: null };
    if (!lift || !lift.ready || lift.nControl < out.needed) {
      out.headline = 'Not enough data yet. ' + (lift && lift.note ? lift.note : 'The comparison starts when the campaign has messaged people.');
      out.next = 'No verdict can be named before at least ' + out.needed + ' held-out people and 3 buyers among them.';
      return out;
    }
    var half = (lift.hi - lift.lo) / 2, target = Math.max(5, (exp.mde || 0.1) * 100);
    if (lift.lo > 0) { out.state = 'adds'; out.decision = 'stop'; out.headline = 'It adds revenue: ' + Math.round(lift.liftPct) + '% more per person than held out (range ' + Math.round(lift.lo) + '% to ' + Math.round(lift.hi) + '%).'; out.next = 'The test has answered its question. Stop it, or keep it to watch the range narrow.'; }
    else if (lift.hi < 0) { out.state = 'subtracts'; out.decision = 'stop'; out.headline = 'People who were messaged spent less than people held out (' + Math.round(lift.liftPct) + '%, range ' + Math.round(lift.lo) + '% to ' + Math.round(lift.hi) + '%).'; out.next = 'Pause the campaign and look at why.'; }
    else {
      out.state = 'unclear'; out.decision = half > target ? 'keep' : 'stop';
      out.headline = 'Too close to call: ' + (lift.liftPct >= 0 ? '+' : '−') + Math.abs(Math.round(lift.liftPct)) + '% against held out (range ' + Math.round(lift.lo) + '% to ' + Math.round(lift.hi) + '%).';
      out.next = half > target ? 'The range is wider than the ' + Math.round(target) + '% worth finding, so it says nothing yet.' : 'The range is narrow enough to say that any effect is small.';
      if (half > target) out.grow = X.growHoldout(w, { lift: lift, mde: exp.mde });
    }
    return out;
  }

  // Interval so wide it cannot answer the question: propose a larger holdout, sized from how fast the range narrows (with the square root of the held-out group).
  X.growHoldout = function (w, o) {
    var lift = o.lift;
    if (!lift || !lift.ready || !(lift.nControl > 0)) return null;
    var cur = (w.meta && isNum(w.meta.universalHoldoutPct)) ? w.meta.universalHoldoutPct : 5, half = (lift.hi - lift.lo) / 2, target = Math.max(5, (o.mde || 0.1) * 100);
    if (!(half > target)) return null;
    var factor = Math.pow(half / target, 2), to = Math.min(20, Math.max(cur + 1, Math.ceil(cur * factor)));
    if (to <= cur) return null;
    var people = lift.nControl * (to / cur);
    return { from: cur, to: to, factor: factor, capped: Math.ceil(cur * factor) > 20, heldOutNow: lift.nControl, heldOutThen: Math.round(people), real: isReal(w),
      text: 'The held-out range is ' + Math.round(half) + ' points either side, wider than the ' + Math.round(target) + ' worth finding. Holding out ' + to + '% instead of ' + cur + '% would give about ' + num(people) +
        ' held-out people' + (Math.ceil(cur * factor) > 20 ? ' (the most the workspace allows is 20%, so this narrows the range but may not close it)' : '') + '. It costs the orders those people would have placed from messages.' };
  };

  X.readout = function (w, exp) {
    if (!exp) return null;
    return memo(w, 'r|' + exp.id + '|' + exp.ver, function () {
      if (exp.kind === 'holdout') return holdoutReadout(w, exp);
      var counts = X.counts(w, exp), tick = w.meta.tick, d0 = firstDay(exp), elapsed = d0 === null ? 0 : Math.max(0, Math.floor(tick / 24) - d0);
      var minTotal = Infinity;
      exp.variants.forEach(function (id) { var c = counts[id]; if (c) minTotal = Math.min(minTotal, cval(c, METRICS[exp.primary].den)); });
      var perDay = elapsed >= 1 && isFinite(minTotal) ? minTotal / elapsed : (exp.plan && exp.plan.dailySends ? exp.plan.dailySends / exp.variants.length : null);
      var r = X.readoutFrom({ control: exp.control, variants: exp.variants, split: exp.split, primary: exp.primary, guardrails: exp.guardrails, mde: exp.mde, alpha: exp.alpha, perArm: exp.plan && exp.plan.perArm },
        counts, { names: namesOf(w, exp), perDayPerArm: perDay });
      r.kind = 'variants'; r.elapsedDays = elapsed; r.counts = counts;
      return r;
    });
  };

  /* ======================= P8-G: the lifecycle, the stated method, exploratory cuts and the Learnings library ======================= */
  // One method, stated in plain words wherever a readout appears (docs/research/platform-analytics-agents-refresh.md RES-5; the tension "fixed horizon or sequential" is settled as fixed horizon).
  X.METHOD = {
    id: 'fixed', name: 'Fixed horizon',
    short: 'Check at the planned end date. Looking earlier is safe, but nothing is called before then.',
    long: 'Fixed horizon: the sample is worked out before the test starts from the baseline rate and the smallest change worth finding, with a 5% chance of a false alarm and an 80% chance of finding a real change of that size. Nothing is called until every variant reaches that sample, so looking early can not create a false winner. The ranges are 95% on the relative change. Guardrails use a stricter 99% range and block a winner. Cuts by audience or period are exploratory and never decide.'
  };
  X.methodText = function (w, x, r) {
    if (!x || x.kind === 'holdout') return 'Compared against people held out from every message; no verdict is shown under 100 held-out people.';
    if (!r) return X.METHOD.short;
    if (r.elapsedDays < 1) return 'First day: the ranges are not shown yet and there is no winner language. Check at the planned end date' + (r.daysLeft ? ' (about ' + r.daysLeft + (r.daysLeft === 1 ? ' day' : ' days') + ' from now).' : '.');
    if (!r.enough) return 'Safe to look at any time, but nothing is called before the planned sample: ' + num(r.minN) + ' of ' + num(r.perArm || 0) + ' per variant so far' + (r.daysLeft ? ', about ' + r.daysLeft + (r.daysLeft === 1 ? ' day' : ' days') + ' to go' : '') + '.';
    return 'The planned sample is reached, so this is the end-date reading.';
  };

  // The five stages of a test, in the order a test lives them: Hypothesis, Power, Launch checks, Monitor, Decide.
  X.STAGES = [{ id: 'hypothesis', label: 'Hypothesis' }, { id: 'power', label: 'Power' }, { id: 'launch', label: 'Launch checks' }, { id: 'monitor', label: 'Monitor' }, { id: 'decide', label: 'Decide' }];
  X.launchChecks = function (w, x) {
    var c = camp(w, x.target.campaignId), out = [];
    out.push({ id: 'campaign', label: 'The campaign is live', pass: !!c && (x.kind === 'holdout' ? c.status !== 'draft' : c.status === 'live'), text: c ? c.name + ' is ' + c.status + '.' : 'The campaign is gone.' });
    if (x.kind === 'variants') {
      var live = (x.variants || []).every(function (id) { var v = w.variants && w.variants.byId[id]; return v && v.status === 'live'; });
      out.push({ id: 'variants', label: 'Every variant is live', pass: live, text: live ? x.variants.length + ' variants can take traffic.' : 'A variant is not live, so it can not take traffic.' });
      out.push({ id: 'power', label: 'The planned sample can be reached', pass: !!(x.plan && x.plan.perArm > 0), text: x.plan && x.plan.perArm ? num(x.plan.perArm) + ' per variant' + (x.plan.days ? ', about ' + x.plan.days + ' days' : '') + '.' : 'There is not enough sending yet to plan a sample.' });
    }
    out.push({ id: 'clear', label: 'No other test on this channel', pass: !X.list(w).some(function (y) { return y.id !== x.id && y.status === 'running' && y.kind === 'variants' && x.kind === 'variants' && y.target.campaignId === x.target.campaignId && y.target.channel === x.target.channel; }), text: 'One test at a time per channel.' });
    return out;
  };
  // [{id, label, state: done|now|next, text}]
  X.stages = function (w, x) {
    var st = x.status, checks = st === 'draft' ? X.launchChecks(w, x) : null, ready = checks ? checks.every(function (k) { return k.pass; }) : true;
    function state(i) {
      var at = st === 'draft' ? (x.hypothesis && (x.plan || x.kind === 'holdout') ? 2 : 1) : (st === 'running' ? 3 : 4);
      return i < at ? 'done' : (i === at ? 'now' : 'next');
    }
    var texts = [x.hypothesis || x.question,
      x.kind === 'holdout' ? 'Compared with people held out.' : (x.plan && x.plan.perArm ? num(x.plan.perArm) + ' per variant for a ' + pct(x.mde, 0) + ' change.' : 'Not enough sending to plan yet.'),
      st === 'draft' ? (ready ? 'All clear to start.' : checks.filter(function (k) { return !k.pass; }).map(function (k) { return k.label; }).join('; ') + '.') : 'Passed.',
      st === 'running' ? 'Watching the split, the guardrails and the sample.' : 'Ran ' + (x.startTick !== null && x.endTick ? Math.max(1, Math.round((x.endTick - x.startTick) / 24)) + ' days.' : 'to the end.'),
      x.decision ? ({ ship: 'Shipped', stop: 'Stopped', conclude: 'Concluded', abandon: 'Abandoned', keep: 'Kept running' }[x.decision.kind] || 'Decided') + '.' : 'Ship, conclude, defer or abandon.'];
    return X.STAGES.map(function (s, i) { return { id: s.id, label: s.label, state: state(i), text: texts[i] }; });
  };
  X.DECISIONS = [
    { id: 'ship', label: 'Ship the winner', plain: 'Send everyone in the channel to the winning version.' },
    { id: 'conclude', label: 'Conclude, no change', plain: 'The test answered the question; keep what runs now.' },
    { id: 'keep', label: 'Defer, keep running', plain: 'Not enough yet; leave it running and look again later.' },
    { id: 'abandon', label: 'Abandon', plain: 'Stop it; the result can not be trusted or the question no longer matters.' }
  ];
  var DECISION_WORD = { ship: 'Shipped the winner', stop: 'Stopped', conclude: 'Concluded, no change', abandon: 'Abandoned', keep: 'Kept running' };
  X.decisionWord = function (k) { return DECISION_WORD[k] || 'Decided'; };

  // Cuts: slices of one test's run. Labelled exploratory everywhere; they never decide and every cut looked at is counted.
  X.CUTS = [{ id: 'first-half', label: 'First half of the run' }, { id: 'second-half', label: 'Second half of the run' }, { id: 'latest-week', label: 'Latest 7 days' }, { id: 'first-3', label: 'First 3 days' }, { id: 'latest-3', label: 'Latest 3 days' }];
  X.cutWindow = function (w, x, cutId) {
    var d0 = firstDay(x), last = Math.floor(w.meta.tick / 24) - 1;
    if (d0 === null || last < d0) return null;
    var n = last - d0 + 1, mid = d0 + Math.floor(n / 2) - 1;
    if (cutId === 'first-half') return n >= 2 ? { from: d0, to: mid } : null;
    if (cutId === 'second-half') return n >= 2 ? { from: mid + 1, to: last } : null;
    if (cutId === 'latest-week') return { from: Math.max(d0, last - 6), to: last };
    if (cutId === 'first-3') return n >= 3 ? { from: d0, to: d0 + 2 } : null;
    if (cutId === 'latest-3') return n >= 3 ? { from: last - 2, to: last } : null;
    return null;
  };
  X.cut = function (w, x, cutId) {
    if (!x || x.kind !== 'variants') return { ok: false, text: 'A holdout test has no cuts.' };
    var win = X.cutWindow(w, x, cutId);
    if (!win) return { ok: false, text: 'Not enough days of data to cut this way yet.' };
    var counts = X.counts(w, x, null, win), r = X.readoutFrom({ control: x.control, variants: x.variants, split: x.split, primary: x.primary, guardrails: [], mde: x.mde, alpha: x.alpha, perArm: 1e12 }, counts, { names: namesOf(w, x) });
    return { ok: true, cut: cutId, window: win, readout: r, rows: r.compare.map(function (c) { return { id: c.id, name: c.name, rel: c.rel, ahead: c.ahead }; }), n: r.minN };
  };
  X.cutsLooked = function (x) { return (x && x.cuts ? x.cuts : []).length; };
  X.cutLabel = function (x) {
    var n = X.cutsLooked(x);
    return 'Exploratory: more cuts means more false alarms. ' + (n === 1 ? '1 cut' : n + ' cuts') + ' looked at; a cut never decides the test.';
  };
  // Day-by-day exposure per variant (cumulative sends) and whether the split is uneven: the time views of RES-7.
  X.exposure = function (w, x) {
    if (!x || x.kind !== 'variants' || !isNum(x.startTick)) return null;
    var counts = X.counts(w, x), d0 = firstDay(x), last = Math.floor(w.meta.tick / 24) - 1, rows = [], cum = {};
    x.variants.forEach(function (id) { cum[id] = 0; });
    for (var d = d0; d <= last; d++) {
      var row = { day: d };
      x.variants.forEach(function (id) { cum[id] += (counts[id] && counts[id].byDay[d]) || 0; row[id] = cum[id]; });
      rows.push(row);
    }
    var r = X.readout(w, x);
    return { rows: rows, uneven: !!(r && r.srm && r.srm.flagged), ids: x.variants.slice(), names: namesOf(w, x) };
  };

  // Learnings: every finished test leaves a decision, the effect with its range and how many were behind it. Newest first.
  X.learnings = function (w) {
    return X.list(w).filter(function (x) { return (x.status === 'decided' || x.status === 'stopped') && x.decision; }).map(function (x) {
      var res = x.result || {}, e = res.effect, c = camp(w, x.target.campaignId), win = x.decision.variantId && w.variants && w.variants.byId[x.decision.variantId];
      return { id: x.id, question: x.question, hypothesis: x.hypothesis, campaign: c ? c.name : '', channel: x.target.channel, kind: x.kind,
        decision: x.decision.kind, decisionWord: X.decisionWord(x.decision.kind), reason: x.decision.reason || '', tick: x.decision.tick, by: x.decision.by || null,
        effect: e || null, effectText: e ? sg(e.value, 1) + ' (range ' + sg(e.lo, 1) + ' to ' + sg(e.hi, 1) + ')' : 'no effect read', n: res.n || 0, headline: res.headline || '',
        winner: win ? 'Variant ' + win.name : null, method: res.method || 'fixed' };
    }).sort(function (a, b) { return (b.tick - a.tick) || (a.id < b.id ? 1 : -1); });
  };
  X.learningLine = function (l) {
    return l.decisionWord + ': ' + l.question + ' ' + l.effectText + (l.n ? ', ' + num(l.n) + ' per variant' : '') + (l.reason ? '. ' + l.reason : '.');
  };


  /* ======================= from a sentence ======================= */
  var WORDS = {
    holdout: /\b(hold ?out|incremental|does it (even )?(work|add|help)|without (any )?(messages?|sending)|add anything|really (work|add))\b/i,
    click_rate: /\b(click|clicks|clicked|ctr|click.?through)\b/i,
    conversion_rate: /\b(order|orders|convert|converts|conversion|conversions|purchase|purchases|buy|buys|sales|revenue)\b/i,
    open_rate: /\b(open|opens|opened|subject)\b/i
  };
  function stem(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(function (x) { return x.length >= 4 && ['with', 'this', 'that', 'from', 'test', 'campaign', 'does', 'what', 'which'].indexOf(x) < 0; }); }
  // A sentence in, a reading out: what was understood (so it can be edited) and the one thing still unclear. Never guesses.
  X.draftFromSentence = function (w, text) {
    var s = String(text || '').trim(), lower = s.toLowerCase(), tt = X.testable(w), reading = { campaignId: null, channel: null, metric: null, kind: 'variants' }, missing = [], question = null, options = null;
    if (!s) return { ok: false, reading: reading, missing: ['campaign', 'metric'], question: 'What do you want to find out? For example: does a shorter subject line get more clicks on the Welcome email?', options: null };
    if (WORDS.holdout.test(s)) reading.kind = 'holdout';
    var words = stem(s), scored = {};
    var campaigns = reading.kind === 'holdout' ? (w.campaigns.order || []).map(function (cid) { return { campaignId: cid, name: w.campaigns.byId[cid].name }; }).filter(function (x) { return w.campaigns.byId[x.campaignId].status !== 'draft'; }) : tt;
    var best = 0, hits = [];
    campaigns.forEach(function (t) {
      var sc = 0, nm = stem(t.name);
      nm.forEach(function (x) { if (words.indexOf(x) >= 0 || lower.indexOf(x) >= 0) sc++; });
      if (sc > 0) { scored[t.campaignId] = sc; if (sc > best) best = sc; }
    });
    Object.keys(scored).forEach(function (k) { if (scored[k] === best) hits.push(k); });
    var uniq = {}; hits.forEach(function (k) { uniq[k] = 1; });
    var ids = Object.keys(uniq).sort();
    if (ids.length === 1) reading.campaignId = ids[0];
    else {
      missing.push('campaign');
      var pool = ids.length ? ids : campaigns.map(function (t) { return t.campaignId; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
      options = pool.slice(0, 8).map(function (id) { return { value: id, label: w.campaigns.byId[id].name }; });
      question = ids.length ? 'More than one campaign fits. Which one is the test for?' : (pool.length ? 'Which campaign is the test for?' : 'No campaign has two or more versions of a message yet, so there is nothing to compare. Create a second variant first.');
    }
    if (reading.kind === 'variants' && reading.campaignId) {
      var chs = tt.filter(function (t) { return t.campaignId === reading.campaignId; });
      var named = ['email', 'sms', 'push'].filter(function (ch) { return new RegExp('\\b' + (ch === 'sms' ? '(sms|text)' : (ch === 'push' ? 'push' : 'e-?mail')) + '\\b', 'i').test(s); });
      var pickCh = named.length === 1 ? chs.filter(function (t) { return t.channel === named[0]; })[0] : (chs.length === 1 ? chs[0] : null);
      if (pickCh) reading.channel = pickCh.channel;
      else { missing.push('channel'); if (!question) { question = 'Which channel of ' + w.campaigns.byId[reading.campaignId].name + '?'; options = chs.map(function (t) { return { value: t.channel, label: MC.CH.LABEL[t.channel] }; }); } }
    }
    if (reading.kind === 'holdout') reading.metric = 'revenue_per_person';
    else {
      // words that belong to the campaign's own name ("Post-purchase thank-you") are not metric words
      var rest = s;
      if (reading.campaignId) stem(w.campaigns.byId[reading.campaignId].name).forEach(function (x) { rest = rest.replace(new RegExp(x, 'ig'), ' '); });
      var hit = ['click_rate', 'conversion_rate', 'open_rate'].filter(function (id) { return WORDS[id].test(rest); });
      if (hit.length === 1) reading.metric = hit[0];
      else { missing.push('metric'); if (!question) { question = hit.length ? 'More than one result is named. Which one decides the test?' : 'Which result decides the test?'; options = X.PRIMARY_CHOICES.map(function (id) { return { value: id, label: METRICS[id].name }; }); } }
    }
    var mm = s.match(/(\d+(?:\.\d+)?)\s*%/);
    reading.mde = mm && +mm[1] >= 1 && +mm[1] <= 100 ? +mm[1] / 100 : null;
    return { ok: !missing.length, reading: reading, missing: missing, question: question, options: options, sentence: s };
  };

  // A full card payload for experiment/create from a reading (and the world's own numbers). Returns {ok, payload, power, error}.
  X.cardFor = function (w, o) {
    o = o || {};
    var cid = o.campaignId, c = camp(w, cid);
    if (!c) return { ok: false, error: 'Pick a campaign.' };
    if (o.kind === 'holdout') {
      var mdeH = isNum(o.mde) ? o.mde : 0.1;
      return { ok: true, payload: { question: o.question || ('Does ' + c.name + ' add revenue?'), kind: 'holdout', target: { campaignId: cid, channel: null }, primary: 'revenue_per_person', guardrails: [], mde: mdeH, alpha: 0.05, power: 0.8,
        hypothesis: c.name + ' adds revenue: people who are messaged spend more than people held out from every message.', variants: [], control: null, split: {} }, power: null };
    }
    var ch = o.channel, vs = X.liveVariants(w, cid, ch);
    if (vs.length < 2) return { ok: false, error: 'This channel needs two or more versions of a message to compare.' };
    var primary = o.primary || 'click_rate', pm = X.metric(primary), mde = isNum(o.mde) ? o.mde : 0.1;
    var ids = (o.variantIds && o.variantIds.length >= 2 ? o.variantIds : vs.map(function (v) { return v.id; })).filter(function (id) { return vs.some(function (v) { return v.id === id; }); });
    var control = ids.indexOf(o.control) >= 0 ? o.control : ids[0];
    var split = {}, sum = 0;
    ids.forEach(function (id) { var s = o.split && isNum(o.split[id]) ? o.split[id] : 1 / ids.length; split[id] = s; sum += s; });
    ids.forEach(function (id) { split[id] = Math.round(split[id] / sum * 1e4) / 1e4; });
    var base = X.baseline(w, cid, ch, primary), rate = isNum(o.baseline) ? o.baseline : base.rate;
    var power = X.power({ baseline: rate, mde: mde, arms: ids.length, dailySends: base.dailySends, alpha: o.alpha, power: o.power });
    var ctlV = w.variants.byId[control], others = ids.filter(function (id) { return id !== control; }).map(function (id) { return 'Variant ' + w.variants.byId[id].name; });
    var guardrails = o.guardrails || ['unsub_rate'];
    var hypo = o.hypothesis || (others.join(' and ') + (others.length > 1 ? ' beat ' : ' beats ') + 'Variant ' + ctlV.name + ' on ' + pm.name.toLowerCase() + ', by at least ' + pct(mde, 0) + '.');
    return { ok: true, power: power, baseline: base, payload: { question: o.question || ('Which ' + MC.CH.LABEL[ch].toLowerCase() + ' version of ' + c.name + ' gets the better ' + pm.name.toLowerCase() + '?'), kind: 'variants',
      hypothesis: hypo, target: { campaignId: cid, channel: ch }, variants: ids, control: control, split: split, primary: primary, guardrails: guardrails, mde: mde, alpha: isNum(o.alpha) ? o.alpha : 0.05,
      power: isNum(o.power) ? o.power : 0.8, plan: power.ok ? { perArm: power.perArm, days: power.days, baseline: rate, dailySends: base.dailySends } : { perArm: 0, days: null, baseline: rate, dailySends: base.dailySends } } };
  };

  /* ======================= measurement settings ======================= */
  X.WINDOWS = [1, 3, 7, 14, 30];
  X.MODELS = [
    { id: 'last', label: 'Last touch', short: 'Last', text: 'All the credit goes to the last message or ad before the order.' },
    { id: 'first', label: 'First touch', short: 'First', text: 'All the credit goes to the first message or ad in the window.' },
    { id: 'linear', label: 'Linear', short: 'Linear', text: 'Every touch in the window gets an equal share.' },
    { id: 'position', label: 'Position based', short: 'Position', text: '40% to the first touch, 40% to the last, 20% shared between the ones in the middle.' },
    { id: 'decay', label: 'Time decay', short: 'Decay', text: 'Recent touches count more: a touch loses half its weight every 7 days.' }
  ];
  X.lookbackDays = function (w) {
    var d = w && w.measure && w.measure.lookbackDays;
    if (!d && w && w.meta && w.meta.real && w.meta.real.settings && w.meta.real.settings.attribution) d = w.meta.real.settings.attribution.windowDays;
    if (!isNum(d)) return 7;
    var best = X.WINDOWS[0];
    X.WINDOWS.forEach(function (x) { if (Math.abs(x - d) < Math.abs(best - d) || (Math.abs(x - d) === Math.abs(best - d) && x < best)) best = x; });
    return best;
  };
  X.measureSlice = function (w) { return (w && w.measure) || { ver: 0, lookbackDays: null, model: null }; };

  /* ======================= attribution ======================= */
  // opt {from, to (days), windowDays, campaignIds} -> { windowDays, total, models: {id: {total, byChannel, byCampaign}}, channels: [{ch, credit:{model: $}, min, max, share:{model}}] }
  X.attribution = function (w, opt) {
    opt = opt || {};
    var days = (w.metrics && w.metrics.days) || [], D0 = T().DAY0, today = Math.floor(w.meta.tick / 24);
    var from = isNum(opt.from) ? opt.from : D0, to = isNum(opt.to) ? opt.to : today, wk = String(isNum(opt.windowDays) ? opt.windowDays : X.lookbackDays(w));
    var ids = opt.campaignIds && opt.campaignIds.length ? opt.campaignIds : null;
    var out = { windowDays: +wk, from: from, to: to, models: {}, total: 0, channels: [], campaigns: {}, orders: 0 };
    X.MODELS.forEach(function (m) { out.models[m.id] = { total: 0, byChannel: {}, byCampaign: {} }; });
    for (var d = Math.max(from, D0); d <= to; d++) {
      var e = days[d - D0];
      if (!e || !e.c) continue;
      var cids = ids || sortedKeys(e.c);
      for (var j = 0; j < cids.length; j++) {
        var cd = e.c[cids[j]], wm = cd && cd.attrM && cd.attrM[wk];
        if (!wm) continue;
        X.MODELS.forEach(function (m) {
          var a = wm[m.id], o = out.models[m.id];
          if (!a) return;
          sortedKeys(a).forEach(function (ch) {
            var v = a[ch];
            o.byChannel[ch] = (o.byChannel[ch] || 0) + v; o.total += v;
            var bc = o.byCampaign[cids[j]] || (o.byCampaign[cids[j]] = {});
            bc[ch] = (bc[ch] || 0) + v;
          });
        });
      }
    }
    out.total = out.models.last.total;
    var chs = {};
    X.MODELS.forEach(function (m) { sortedKeys(out.models[m.id].byChannel).forEach(function (ch) { chs[ch] = 1; }); });
    out.channels = sortedKeys(chs).map(function (ch) {
      var credit = {}, share = {}, mn = Infinity, mx = -Infinity;
      X.MODELS.forEach(function (m) {
        var o = out.models[m.id], v = o.byChannel[ch] || 0, s = o.total > 0 ? v / o.total : 0;
        credit[m.id] = v; share[m.id] = s; if (s < mn) mn = s; if (s > mx) mx = s;
      });
      return { ch: ch, credit: credit, share: share, min: mn, max: mx, spread: mx - mn };
    });
    return out;
  };

  // Credited against caused. For each campaign with a finished holdout read, credit under the chosen model is scaled by incremental / credited;
  // a campaign with no read yet is left as it was and listed. Returns { rows: [{ch, credited, calibrated, scaledCampaigns}], pending: [cid], read: [ {cid, name, factor, band, text} ] }.
  X.incrementality = function (w, att, model) {
    var M = MC.metrics, o = att.models[model] || att.models.last, byCh = {}, read = [], pending = [], cids = sortedKeys(o.byCampaign);
    cids.forEach(function (cid) {
      var bc = o.byCampaign[cid], c = camp(w, cid), tot = 0;
      sortedKeys(bc).forEach(function (ch) { tot += bc[ch]; });
      if (!(tot > 0)) return;
      var rc = M && M.reconcile ? M.reconcile(w, { campaignId: cid }) : null, factor = null;
      if (rc && rc.ready && rc.credited > 0) {
        factor = Math.max(0, Math.min(1, rc.incremental / rc.credited));
        read.push({ cid: cid, name: c ? c.name : cid, factor: factor, band: rc.band, text: rc.text, credited: rc.credited, incremental: rc.incremental });
      } else pending.push(cid);
      sortedKeys(bc).forEach(function (ch) {
        var r = byCh[ch] || (byCh[ch] = { ch: ch, credited: 0, calibrated: 0, unread: 0 });
        r.credited += bc[ch]; r.calibrated += factor === null ? bc[ch] : bc[ch] * factor;
        if (factor === null) r.unread += bc[ch];
      });
    });
    var rows = sortedKeys(byCh).map(function (ch) { return byCh[ch]; });
    var credited = 0, calibrated = 0;
    rows.forEach(function (r) { credited += r.credited; calibrated += r.calibrated; });
    return { rows: rows, read: read, pending: pending, credited: credited, caused: calibrated };
  };
})();
