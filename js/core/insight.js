/* Marketing Cloud - MC.insight: predictive and lookalike audiences shown honestly, composition and comparison (Phase 7, lane N5, F15).
   Everything here is an estimate from the model scores and profile columns in the world, and is labelled as one by the views. Nothing is invented:
     MC.insight.curve(world, key)            volume against expected lift as the score threshold moves (key: prop | churn | ltv)
     MC.insight.drivers(world, key)          what goes with a high score: association, never cause
     MC.insight.lookalike(world, seedBits)   people most like a seed audience, ranked, with the reach-versus-similarity curve and seed-quality warnings
     MC.insight.composition(world, bits)     region, tier, value, channel reachability and consent mix of an audience
     MC.insight.compare(world, a, b)         two audiences side by side, with their overlap
   Lookalike similarity is distance from the seed's average over standardised behaviour and profile columns (not the predictions, so it does not
   just rediscover the model); "expected lift" is the average propensity of the chosen people divided by everyone's. Pure and deterministic. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var I = MC.insight = MC.insight || {};

  function NV() { return (MC.data && typeof MC.data.NEVER === 'number') ? MC.data.NEVER : -9999; }
  var KEYS = { prop: 'Likely to buy (30 days)', churn: 'Likely to lapse', ltv: 'Predicted value (12 months)' };
  I.KEYS = KEYS;
  function col(w, key) { return w.profiles[key]; }
  function mean(arr, n) { var s = 0; for (var i = 0; i < n; i++) s += arr[i]; return n ? s / n : 0; }

  // Features for similarity and drivers: [key, label, getter(world) -> Float64Array]
  function features(w) {
    var P = w.profiles, n = P.n, day = Math.floor(w.meta.tick / 24), never = NV(), out = [];
    function f(key, label, fn) { var a = new Float64Array(n); for (var i = 0; i < n; i++) a[i] = fn(i); out.push({ key: key, label: label, v: a }); }
    f('age', 'Age', function (i) { return P.age[i]; });
    f('tenureDays', 'Time as a customer', function (i) { return P.tenure[i]; });
    f('orders', 'Number of orders', function (i) { return Math.log(1 + P.orders[i]); });
    f('spend', 'Lifetime spend', function (i) { return Math.log(1 + P.spend[i]); });
    f('aov', 'Average order value', function (i) { return Math.log(1 + P.aov[i]); });
    f('visits30', 'Site visits (30 days)', function (i) { return P.visits30[i]; });
    f('lastOrderDays', 'Days since last order', function (i) { return P.lastOrder[i] === never ? 400 : Math.min(400, day - P.lastOrder[i]); });
    if (P.aff) for (var k = 0; k < 5; k++) (function (kk) { f('aff' + kk, 'Interest in ' + (((MC.data && MC.data.CATEGORIES || [])[kk] || {}).label || 'category ' + (kk + 1)), function (i) { return P.aff[i * 5 + kk]; }); })(k);
    return out;
  }
  function stats(a, n) {
    var m = mean(a, n), v = 0, i;
    for (i = 0; i < n; i++) v += (a[i] - m) * (a[i] - m);
    return { mean: m, sd: Math.sqrt(v / Math.max(1, n)) || 1 };
  }

  /* ---------------- predictive: the threshold curve ---------------- */
  I.curve = function (w, key, steps) {
    key = KEYS[key] ? key : 'prop';
    var c = col(w, key), n = w.profiles.n, all = mean(c, n), out = [], hi = 0, i, k;
    for (i = 0; i < n; i++) if (c[i] > hi) hi = c[i];
    steps = steps || 19;
    var P0 = key === 'ltv' ? hi : 1;
    for (k = 1; k <= steps; k++) {
      var th = (key === 'ltv' ? hi : 1) * k / (steps + 1), cnt = 0, s = 0;
      for (i = 0; i < n; i++) if (c[i] >= th) { cnt++; s += c[i]; }
      out.push({ threshold: th, count: cnt, share: n ? cnt / n : 0, avg: cnt ? s / cnt : 0, lift: cnt && all > 0 ? (s / cnt) / all : null });
    }
    return { key: key, label: KEYS[key], everyoneAvg: all, points: out, max: P0, note: 'An estimate from model scores: “lift” is how much more likely these people are than everyone, on average.' };
  };

  /* ---------------- predictive: what goes with a high score ---------------- */
  function pearson(a, b, n) {
    var ma = mean(a, n), mb = mean(b, n), sab = 0, saa = 0, sbb = 0;
    for (var i = 0; i < n; i++) { var x = a[i] - ma, y = b[i] - mb; sab += x * y; saa += x * x; sbb += y * y; }
    return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0;
  }
  I.drivers = function (w, key) {
    key = KEYS[key] ? key : 'prop';
    var c = col(w, key), n = w.profiles.n, F = features(w), out = [];
    F.forEach(function (f) {
      var r = pearson(f.v, c, n);
      out.push({ key: f.key, label: f.label, r: Math.round(r * 1000) / 1000, strength: Math.abs(r), direction: r >= 0 ? 'higher' : 'lower',
        text: (r >= 0 ? 'Higher ' : 'Lower ') + f.label.toLowerCase() + ' goes with a ' + (key === 'churn' ? 'higher lapse risk' : 'higher score') + '.' });
    });
    out.sort(function (a, b) { return (b.strength - a.strength) || (a.key < b.key ? -1 : 1); });
    return { key: key, drivers: out.slice(0, 6), note: 'These are patterns in your data, not causes. Changing one will not necessarily change the score.' };
  };

  /* ---------------- lookalike ---------------- */
  // seedBits: Uint8Array of the seed audience. Returns { seed, ranked: Int32Array of candidate indexes best first, sim: Float32Array (0 to 1, by rank),
  //   warnings: [{ id, text }], curve: [{ k, share, count, similarity, lift }], seedLift, everyoneProp }.
  I.lookalike = function (w, seedBits) {
    var P = w.profiles, n = P.n, F = features(w), seedN = 0, i, j;
    for (i = 0; i < n; i++) if (seedBits[i]) seedN++;
    var out = { seed: seedN, ranked: new Int32Array(0), sim: new Float32Array(0), warnings: [], curve: [], seedLift: null, everyoneProp: mean(P.prop, n) };
    if (seedN < 1) { out.warnings.push({ id: 'empty', severity: 'block', text: 'The seed audience has nobody in it. Pick an audience with people.' }); return out; }
    var cent = [], sds = [];
    F.forEach(function (f) {
      var st = stats(f.v, n), s = 0; for (i = 0; i < n; i++) if (seedBits[i]) s += f.v[i];
      cent.push((s / seedN - st.mean) / st.sd); sds.push(st);
    });
    var dist = new Float32Array(n);
    for (i = 0; i < n; i++) {
      var d = 0;
      for (j = 0; j < F.length; j++) { var z = (F[j].v[i] - sds[j].mean) / sds[j].sd - cent[j]; d += z * z; }
      dist[i] = Math.sqrt(d / F.length);
    }
    var cand = []; for (i = 0; i < n; i++) if (!seedBits[i]) cand.push(i);
    cand.sort(function (a, b) { return (dist[a] - dist[b]) || (a - b); });
    var ranked = Int32Array.from(cand), sim = new Float32Array(ranked.length);
    for (i = 0; i < ranked.length; i++) sim[i] = 1 / (1 + dist[ranked[i]]);
    out.ranked = ranked; out.sim = sim;
    // seed quality
    var sp = 0, stale = 0, never = NV(), day = Math.floor(w.meta.tick / 24), reach = 0, mail = MC.CH.BIT.email;
    for (i = 0; i < n; i++) if (seedBits[i]) { sp += P.prop[i]; if (P.lastOrder[i] === never || day - P.lastOrder[i] > 365) stale++; if ((P.consent[i] & mail) && !(P.unsub[i] & mail)) reach++; }
    out.seedLift = out.everyoneProp > 0 ? (sp / seedN) / out.everyoneProp : null;
    if (seedN < 100) out.warnings.push({ id: 'small', severity: 'warn', text: 'The seed has only ' + seedN + ' people. A pattern from fewer than 100 is mostly noise; the people found may not really be alike.' });
    if (stale / seedN >= 0.5) out.warnings.push({ id: 'stale', severity: 'warn', text: Math.round(100 * stale / seedN) + '% of the seed have not ordered in a year, so the pattern may describe customers you have already lost.' });
    if (reach / seedN < 0.5) out.warnings.push({ id: 'reach', severity: 'warn', text: 'Fewer than half of the seed can be reached by email, so results may not apply to the people you can message.' });
    if (out.seedLift !== null && out.seedLift < 1) out.warnings.push({ id: 'weak', severity: 'warn', text: 'The seed is less likely to buy than average, so more people like them will not raise results.' });
    // reach versus similarity: the top k people by similarity, k as a share of everyone
    var shares = [0.01, 0.02, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5];
    shares.forEach(function (sh) {
      var k = Math.min(ranked.length, Math.max(1, Math.round(sh * n)));
      if (!ranked.length) return;
      var s2 = 0; for (var q = 0; q < k; q++) s2 += P.prop[ranked[q]];
      out.curve.push({ k: k, share: sh, count: k, similarity: sim[k - 1], lift: out.everyoneProp > 0 ? (s2 / k) / out.everyoneProp : null });
    });
    return out;
  };
  // The top k of a lookalike result as profile ids and as a bitset (for counts and traits).
  I.pick = function (w, look, k) {
    var n = w.profiles.n, bits = new Uint8Array(n), ids = [], lim = Math.min(k, look.ranked.length), s = 0;
    for (var q = 0; q < lim; q++) { var i = look.ranked[q]; bits[i] = 1; ids.push(w.profiles.id[i]); s += w.profiles.prop[i]; }
    return { bits: bits, ids: ids, count: lim, similarity: lim ? look.sim[lim - 1] : null, lift: look.everyoneProp > 0 && lim ? (s / lim) / look.everyoneProp : null };
  };

  /* ---------------- composition and comparison ---------------- */
  function share(arr, total) { return arr.map(function (v) { return total ? v / total : 0; }); }
  I.composition = function (w, bits) {
    var P = w.profiles, n = P.n, D = MC.data || {}, B = MC.CH.BIT, count = 0, i;
    var nR = (D.REGIONS || []).length || 6, nT = (D.TIERS || []).length || 4, reg = [], tier = [];
    for (i = 0; i < nR; i++) reg.push(0); for (i = 0; i < nT; i++) tier.push(0);
    // value bands: quartiles of lifetime spend across everyone, so an audience can be compared with the workspace
    var sp = Array.prototype.slice.call(P.spend, 0, n).sort(function (a, b) { return a - b; }), q1 = sp[Math.floor(n * 0.25)], q2 = sp[Math.floor(n * 0.5)], q3 = sp[Math.floor(n * 0.75)];
    var val = [0, 0, 0, 0], reach = { email: 0, sms: 0, push: 0, none: 0 }, cons = { email: { yes: 0, withdrawn: 0, none: 0 }, sms: { yes: 0, withdrawn: 0, none: 0 } };
    for (i = 0; i < n; i++) {
      if (!bits[i]) continue;
      count++;
      if (P.region[i] < nR) reg[P.region[i]]++;
      if (P.tier[i] < nT) tier[P.tier[i]]++;
      val[P.spend[i] <= q1 ? 0 : P.spend[i] <= q2 ? 1 : P.spend[i] <= q3 ? 2 : 3]++;
      var any = false;
      ['email', 'sms', 'push'].forEach(function (ch) { if ((P.consent[i] & B[ch]) && !(P.unsub[i] & B[ch])) { reach[ch]++; any = true; } });
      if (!any) reach.none++;
      ['email', 'sms'].forEach(function (ch) { var b = B[ch]; if (!(P.consent[i] & b)) cons[ch].none++; else if (P.unsub[i] & b) cons[ch].withdrawn++; else cons[ch].yes++; });
    }
    var label = function (list, k) { var x = list && list[k]; return x ? (x.label || x.name || x.id || String(x)) : 'Group ' + (k + 1); };
    return {
      count: count, region: reg.map(function (v, k) { return { key: 'r' + k, label: label(D.REGIONS, k), value: v, share: count ? v / count : 0 }; }),
      tier: tier.map(function (v, k) { return { key: 't' + k, label: label(D.TIERS, k), value: v, share: count ? v / count : 0 }; }),
      value: ['Lowest spenders', 'Below the middle', 'Above the middle', 'Top spenders'].map(function (l, k) { return { key: 'v' + k, label: l, value: val[k], share: count ? val[k] / count : 0 }; }),
      reach: ['email', 'sms', 'push', 'none'].map(function (k) { return { key: k, label: k === 'none' ? 'Not reachable' : MC.CH.LABEL[k], value: reach[k], share: count ? reach[k] / count : 0 }; }),
      consent: ['email', 'sms'].map(function (ch) { return { channel: ch, yes: cons[ch].yes, withdrawn: cons[ch].withdrawn, none: cons[ch].none }; })
    };
  };
  I.compare = function (w, a, b) {
    var n = w.profiles.n, both = 0, ca = 0, cb = 0, i;
    for (i = 0; i < n; i++) { if (a[i]) ca++; if (b[i]) cb++; if (a[i] && b[i]) both++; }
    var A = I.composition(w, a), B = I.composition(w, b);
    function avg(bits, c, k) { var s = 0; for (var q = 0; q < n; q++) if (bits[q]) s += w.profiles[k][q]; return c ? s / c : 0; }
    return { a: { count: ca, comp: A, prop: avg(a, ca, 'prop'), churn: avg(a, cb, 'churn'), ltv: avg(a, ca, 'ltv') }, b: { count: cb, comp: B, prop: avg(b, cb, 'prop'), churn: avg(b, cb, 'churn'), ltv: avg(b, cb, 'ltv') },
      both: both, onlyA: ca - both, onlyB: cb - both, overlapOfA: ca ? both / ca : 0, overlapOfB: cb ? both / cb : 0 };
  };
})();
