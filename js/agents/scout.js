/* Marketing Cloud - Segment Scout agent. Looks at the people campaigns reached recently, finds
   simple rules (one or two conditions on visible attributes) whose members bought far more often than
   average, and proposes them as new segments, or as an addition to a live campaign's audience. It never
   edits a segment or audience a person wrote: new rules arrive as new segments. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};

  var ID = 'scout';
  var MAX_CANDIDATES = 400;
  var EXPAND_TOP = 8;
  var MIN_CELL = 30;            // smallest labelled group worth scoring while searching
  var JACCARD_MAX = 0.8;
  // Recency, propensity and churn are rescored from the very orders the label counts, so they would
  // only rediscover "people who just ordered"; the search uses attributes that don't move with an order.
  var DECILE_ATTRS = ['age', 'tenureDays', 'ltv'];
  var CAT_ATTRS = ['region', 'tier', 'topCategory'];
  var HOUR_BANDS = [[6, 11, 'morning'], [12, 17, 'afternoon'], [18, 23, 'evening']];

  function T() { return MC.time; }
  function S() { return MC.segments; }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function num(x) { return MC.fmt.num(Math.round(x)); }
  function pct(x, dp) { return MC.fmt.pct(x, dp === undefined ? 1 : dp); }
  function chName(ch) { return ch === 'sms' ? 'SMS' : (MC.CH.LABEL[ch] || ch).toLowerCase(); }
  function cmpStr(a, b) { return a < b ? -1 : (a > b ? 1 : 0); }

  /* ---------------- labels: who was reached, who bought ---------------- */
  // label[i]: 0 = not reached in the lookback, 1 = reached and didn't buy, 2 = reached and bought.
  function labelsOf(world, t, lookbackDays) {
    var P = world.profiles, n = P.n, d = T().dayOf(t), from = t - lookbackDays * 24;
    var NEVER = (MC.data && MC.data.NEVER !== undefined) ? MC.data.NEVER : -9999;
    var lab = new Uint8Array(n), touched = 0, bought = 0;
    for (var i = 0; i < n; i++) {
      var hit = false, b = i * 8;
      for (var s = 0; s < 8; s++) {
        if (P.touchC[b + s] >= 0 && P.touchT[b + s] >= from && P.touchT[b + s] <= t) { hit = true; break; }
      }
      if (!hit) continue;
      touched++;
      var lo = P.lastOrder[i];
      if (lo !== NEVER && lo >= d - lookbackDays) { lab[i] = 2; bought++; } else lab[i] = 1;
    }
    return { lab: lab, touched: touched, bought: bought };
  }

  function observe(world, ctx) {
    var p = ctx.params, t = ctx.tick;
    var L = labelsOf(world, t, p.lookbackDays);
    var segs = (world.segments.order || []).map(function (id) {
      var s = world.segments.byId[id];
      return s ? { id: id, ver: s.ver } : null;
    }).filter(Boolean);
    var open = [];
    ((world.proposals && world.proposals.open) || []).forEach(function (pid) {
      var pr = world.proposals.byId[pid];
      if (!pr || pr.agentId !== ID || pr.status !== 'pending') return;
      (pr.actions || []).forEach(function (a) {
        if (a.type === 'segment/create' && a.payload && a.payload.segment) open.push({ id: pid, rule: a.payload.segment.rule });
      });
    });
    var live = (world.campaigns.order || []).filter(function (cid) {
      var c = world.campaigns.byId[cid];
      return c && c.status === 'live';
    });
    return { tick: t, day: T().dayOf(t), lookbackDays: p.lookbackDays, labels: L.lab, touched: L.touched, bought: L.bought,
      segments: segs, open: open, live: live };
  }

  /* ---------------- candidate conditions ---------------- */
  function roundFor(key, v) {
    if (key === 'prop' || key === 'churn') return Math.round(v * 100) / 100;
    if (key === 'ltv') return Math.max(10, Math.round(v / 10) * 10);
    return Math.round(v);
  }
  function columnOf(world, key) {
    var P = world.profiles, n = P.n, out = new Float64Array(n), i;
    var NEVER = (MC.data && MC.data.NEVER !== undefined) ? MC.data.NEVER : -9999, d = T().dayOf(world.meta.tick);
    if (key === 'lastOrderDays') { for (i = 0; i < n; i++) out[i] = P.lastOrder[i] === NEVER ? NaN : d - P.lastOrder[i]; return out; }
    var col = { age: P.age, tenureDays: P.tenure, prop: P.prop, churn: P.churn, ltv: P.ltv }[key];
    for (i = 0; i < n; i++) out[i] = col[i];
    return out;
  }
  function deciles(world, key) {
    var col = columnOf(world, key), m = 0, i;
    for (i = 0; i < col.length; i++) if (isNum(col[i])) m++;
    var arr = new Float64Array(m);
    m = 0;
    for (i = 0; i < col.length; i++) if (isNum(col[i])) arr[m++] = col[i];
    arr.sort();
    var out = [];
    if (!arr.length) return out;
    for (var q = 1; q <= 9; q++) {
      var v = roundFor(key, arr[Math.floor(q / 10 * (arr.length - 1))]);
      if (out.indexOf(v) < 0 && v > arr[0]) out.push(v);
    }
    return out;
  }
  function candidates(world) {
    var out = [], A = S().attr;
    CAT_ATTRS.forEach(function (key) {
      var a = A(key);
      ((a && a.values) || []).forEach(function (v) { out.push({ attr: key, cmp: 'in', value: [v.value] }); });
    });
    ['email', 'sms', 'push'].forEach(function (ch) { out.push({ attr: 'bestCh', cmp: 'in', value: [ch] }); });
    HOUR_BANDS.forEach(function (b) { out.push({ attr: 'bestHr', cmp: 'between', value: [b[0], b[1]] }); });
    out.push({ attr: 'canSms', cmp: 'is', value: true }, { attr: 'canPush', cmp: 'is', value: true });
    // L3: recent-activity windows (not order recency, which is what the labels measure)
    out.push({ attr: 'ev:opened', channel: 'any', cmp: 'within', value: 30 }, { attr: 'ev:clicked', channel: 'any', cmp: 'within', value: 30 },
      { attr: 'ev:opened', channel: 'any', cmp: 'notWithin', value: 60 }, { attr: 'ev:clicked', channel: 'email', cmp: 'notWithin', value: 60 });
    DECILE_ATTRS.forEach(function (key) {
      deciles(world, key).forEach(function (v) {
        out.push({ attr: key, cmp: 'gte', value: v });
        out.push({ attr: key, cmp: 'lt', value: v });
      });
    });
    return out.slice(0, MAX_CANDIDATES);
  }
  function condKey(c) { return c.attr + ':' + (c.channel || '') + ':' + c.cmp + ':' + (Array.isArray(c.value) ? c.value.join(',') : String(c.value)); }
  function ruleOf(conds) {
    return { op: 'all', items: conds.map(function (c) {
      var o = { attr: c.attr, cmp: c.cmp, value: Array.isArray(c.value) ? c.value.slice() : c.value };
      if (c.channel) o.channel = c.channel;
      return o;
    }) };
  }

  /* ---------------- scoring ---------------- */
  function andBits(a, b) {
    var out = new Uint8Array(a.length);
    for (var i = 0; i < a.length; i++) out[i] = a[i] & b[i];
    return out;
  }
  function count(bits) { var c = 0; for (var i = 0; i < bits.length; i++) c += bits[i]; return c; }
  // Jaccard similarity; sizes let most pairs skip the scan (J <= min/max).
  function jaccard(a, na, b, nb) {
    if (Math.min(na, nb) <= JACCARD_MAX * Math.max(na, nb)) return Math.min(na, nb) / Math.max(1, Math.max(na, nb));
    var inter = 0, uni = 0;
    for (var i = 0; i < a.length; i++) { if (a[i] && b[i]) inter++; if (a[i] || b[i]) uni++; }
    return uni ? inter / uni : 0;
  }
  function byScore(a, b) { return (b.score - a.score) || (b.n - a.n) || cmpStr(a.key, b.key); }

  function lapsedShare(world, bits) {
    var P = world.profiles, d = T().dayOf(world.meta.tick), n = 0, l = 0;
    var NEVER = (MC.data && MC.data.NEVER !== undefined) ? MC.data.NEVER : -9999;
    for (var i = 0; i < P.n; i++) if (bits[i]) { n++; if (P.lastOrder[i] === NEVER || d - P.lastOrder[i] > 120) l++; }
    return n ? l / n : 0;
  }
  function reachable(world, i, ch) {
    var P = world.profiles, bit = MC.CH.BIT[ch];
    return (P.consent[i] & bit) !== 0 && (P.unsub[i] & bit) === 0;
  }

  // Best live campaign to add this rule's members to, or null.
  function retargetFor(world, rule, bits, p, t) {
    var best = null, lapsed = null;
    (world.campaigns.order || []).forEach(function (cid) {
      var c = world.campaigns.byId[cid];
      if (!c || c.status !== 'live' || c.endTick - t < 72) return;
      if ((c.include || []).length >= 3) return;
      var primary = c.channels[0];
      if (MC.CH.OWNED.indexOf(primary) < 0) return;
      if (c.goal && c.goal.type === 'reactivation') {
        if (lapsed === null) lapsed = lapsedShare(world, bits);
        if (lapsed < 0.5) return;
      }
      var aud = S().audienceOf(world, c), n = 0, r = 0, fresh = 0;
      for (var i = 0; i < bits.length; i++) {
        if (!bits[i]) continue;
        n++;
        var ok = reachable(world, i, primary);
        if (ok) r++;
        if (!aud[i] && ok) fresh++;
      }
      if (!n || r / n < 0.5 || fresh < Math.max(75, p.minSupport / 2)) return;
      if (!best || fresh > best.fresh || (fresh === best.fresh && cid < best.c.id)) best = { c: c, fresh: fresh, reach: r / n, members: n };
    });
    return best;
  }

  function decideCore(obs, ctx) {
    var world = ctx.world, p = ctx.params, t = ctx.tick, trace = [], proposals = [];
    var lab = obs.labels, base = obs.touched ? obs.bought / obs.touched : 0;
    trace.push({ step: 'observe', text: obs.touched < p.minSupport
      ? 'Your campaigns have reached only ' + num(obs.touched) + (obs.touched === 1 ? ' customer' : ' customers') + ' in the last ' + obs.lookbackDays + ' days.'
      : 'Looked at the ' + num(obs.touched) + ' customers your campaigns reached in the last ' + obs.lookbackDays +
        ' days. ' + num(obs.bought) + ' of them ordered (' + pct(base) + ').' });
    if (obs.touched < p.minSupport || obs.bought < 10 || !(base > 0)) {
      trace.push({ step: 'decide', text: 'Not enough recent orders to compare groups yet, so no new segments this time.' });
      return { proposals: [], insights: [], trace: trace };
    }

    // Scoring only walks the reached people; full-population bitsets are built lazily for finalists.
    var lidx = [];
    for (var li = 0; li < lab.length; li++) if (lab[li]) lidx.push(li);
    var LN = lidx.length, lconv = new Uint8Array(LN);
    for (var lj = 0; lj < LN; lj++) lconv[lj] = lab[lidx[lj]] === 2 ? 1 : 0;
    function project(bits) { var o = new Uint8Array(LN); for (var j = 0; j < LN; j++) o[j] = bits[lidx[j]]; return o; }
    function stats(n, k) {
      var rate = n ? k / n : 0, lift = base > 0 ? rate / base : 0;
      return { n: n, k: k, rate: rate, lift: lift, score: lift > 1 ? lift * Math.sqrt(n) : 0 };
    }
    function score1(a) { var n = 0, k = 0; for (var j = 0; j < LN; j++) if (a[j]) { n++; k += lconv[j]; } return stats(n, k); }
    function score2(a, b) { var n = 0, k = 0; for (var j = 0; j < LN; j++) if (a[j] & b[j]) { n++; k += lconv[j]; } return stats(n, k); }
    function andL(a, b) { var o = new Uint8Array(LN); for (var j = 0; j < LN; j++) o[j] = a[j] & b[j]; return o; }
    function bitsOf(x) {
      if (!x.bits) x.bits = andBits(bitsOf(x.parent), x.last.bits);
      return x.bits;
    }

    // depth 1
    var conds = candidates(world), singles = [];
    conds.forEach(function (c) {
      var bits;
      try { bits = S().evaluate(world, { op: 'all', items: [c] }).bits; } catch (e) { return; }
      var lb = project(bits), s = score1(lb);
      if (s.n < MIN_CELL || s.n > 0.9 * obs.touched) return;
      singles.push({ conds: [c], key: condKey(c), attrs: [c.attr], bits: bits, lb: lb, n: s.n, k: s.k, rate: s.rate, lift: s.lift, score: s.score });
    });
    singles.sort(byScore);
    var all = singles.slice(), frontier = singles.filter(function (x) { return x.score > 0; }).slice(0, EXPAND_TOP), pairs = 0;

    // depth 2..maxDepth: extend the best rules by one more condition on a different attribute
    for (var depth = 2; depth <= p.maxDepth; depth++) {
      var next = [];
      frontier.forEach(function (r) {
        var rb = r.lb;
        singles.forEach(function (s1) {
          var c = s1.conds[0];
          if (r.attrs.indexOf(c.attr) >= 0) return;
          var s = score2(rb, s1.lb);
          pairs++;
          if (s.n < MIN_CELL) return;
          var cs = r.conds.concat([c]);
          var key = cs.map(condKey).sort().join('&');
          next.push({ conds: cs, key: key, attrs: r.attrs.concat([c.attr]), bits: null, parent: r, last: s1, n: s.n, k: s.k, rate: s.rate, lift: s.lift, score: s.score });
        });
      });
      next.sort(byScore);
      var seen = {};
      next = next.filter(function (x) { if (seen[x.key]) return false; seen[x.key] = true; return true; });
      all = all.concat(next);
      frontier = next.filter(function (x) { return x.score > 0; }).slice(0, EXPAND_TOP);
      frontier.forEach(function (x) { x.lb = andL(x.parent.lb, x.last.lb); });
    }
    all.sort(byScore);
    trace.push({ step: 'decide', text: 'Tested ' + num(singles.length) + ' single conditions' + (pairs ? ' and ' + num(pairs) + ' combinations' : '') +
      ' against the ' + pct(base) + ' average.',
      rows: all.slice(0, 10).map(function (x) {
        return { rule: S().describe(ruleOf(x.conds), world), people: x.n, ordered: x.k, rate: pct(x.rate), lift: MC.fmt.ratio(x.lift) };
      }) });

    // keep, dedupe against existing segments, open proposals and each other
    var existing = obs.segments.map(function (s) { return { name: (world.segments.byId[s.id] || {}).name || s.id, bits: S().members(world, s.id) }; })
      .filter(function (x) { return x.bits; });
    obs.open.forEach(function (o) {
      try { existing.push({ name: 'an open suggestion', bits: S().evaluate(world, o.rule).bits }); } catch (e) { /* skip */ }
    });
    existing.forEach(function (x) { x.size = count(x.bits); });
    var picks = [], dropped = [];
    for (var i = 0; i < all.length && picks.length < p.topK; i++) {
      var x = all[i];
      if (x.lift < p.minLift || x.n < p.minSupport) continue;
      var clash = null;
      bitsOf(x);
      x.size = count(x.bits);
      for (var j = 0; j < existing.length && !clash; j++) if (jaccard(x.bits, x.size, existing[j].bits, existing[j].size) > JACCARD_MAX) clash = existing[j].name;
      for (var q = 0; q < picks.length && !clash; q++) if (jaccard(x.bits, x.size, picks[q].bits, picks[q].size) > JACCARD_MAX) clash = 'another suggestion';
      if (clash) { if (dropped.length < 10) dropped.push({ rule: S().describe(ruleOf(x.conds), world), result: 'Skipped: almost the same people as ' + clash }); continue; }
      picks.push(x);
    }
    if (dropped.length) trace.push({ step: 'decide', text: 'Skipped rules that mostly repeat an existing segment.', rows: dropped });
    if (!picks.length) {
      trace.push({ step: 'decide', text: 'No group cleared ' + MC.fmt.ratio(p.minLift) + ' the average with at least ' + num(p.minSupport) + ' people, so nothing to suggest.' });
      return { proposals: [], insights: [], trace: trace };
    }

    var names = {};
    (world.segments.order || []).forEach(function (id) { var s = world.segments.byId[id]; if (s) names[s.name.toLowerCase()] = true; });
    // Titles carry the rule, so two segments with similar names can't read as duplicates.
    function withRule(desc, name) { return desc && desc.length <= 80 && desc.toLowerCase() !== String(name).toLowerCase() ? ' (' + desc + ')' : ''; }
    picks.forEach(function (x, idx) {
      var rule = ruleOf(x.conds), name = S().nameFor(rule, world);
      for (var c2 = x.conds.length - 1; c2 >= 0 && names[name.toLowerCase()]; c2--) {
        var lbl = S().condLabel(x.conds[c2]);
        name = (name + ', ' + lbl.charAt(0).toLowerCase() + lbl.slice(1)).slice(0, 60);
      }
      if (names[name.toLowerCase()]) name = (name + ' (new)').slice(0, 60);
      names[name.toLowerCase()] = true;
      var size = x.size, desc = S().describe(rule, world);
      var wl = MC.util.wilson(x.k, x.n, 1.28);
      var impact = { metric: 'order rate vs average', delta: x.rate - base, lo: wl[0] - base, hi: wl[1] - base, unit: 'pp', horizonDays: 0,
        confidence: x.lift >= 2 ? 'high' : 'medium' };
      var why = num(x.k) + ' of the ' + num(x.n) + ' reached in the last ' + obs.lookbackDays + ' days ordered (' + pct(x.rate) + '), ' +
        MC.fmt.ratio(x.lift) + ' the ' + pct(base) + ' average.';
      var evidence = [
        { label: 'Ordered after contact', value: pct(x.rate) },
        { label: 'Average', value: pct(base) },
        { label: 'People in the segment', value: num(size) }
      ];
      var segment = { name: name, rule: rule };
      var ret = idx === 0 ? retargetFor(world, rule, x.bits, p, t) : null;
      if (ret) {
        var c = ret.c;
        proposals.push({
          kind: 'retarget', target: { kind: 'campaign', id: c.id },
          title: 'Add \u201c' + name + '\u201d' + withRule(desc, name) + ' to the ' + c.name + ' audience',
          rationale: why + ' ' + num(ret.fresh) + ' of them can get ' + chName(c.channels[0]) + ' and aren\u2019t in ' + c.name + ' yet. ' +
            'The campaign\u2019s own audience stays as it is; this adds a new segment alongside it.',
          evidence: evidence.concat([{ label: 'New people for the campaign', value: num(ret.fresh) }]),
          impact: { metric: 'extra orders', delta: ret.fresh * x.rate, lo: ret.fresh * wl[0], hi: ret.fresh * wl[1], unit: '#', horizonDays: 0,
            confidence: impact.confidence },
          risk: 'high', mustQueue: true, horizon: 0,
          actions: [
            { type: 'segment/create', payload: { segment: segment, tmpId: '$1' } },
            { type: 'campaign/include', payload: { id: c.id, segmentId: '$1', on: true } }
          ],
          diff: [
            { label: 'New segment', before: '\u2014', after: name },
            { label: 'Rule', before: '\u2014', after: desc },
            { label: c.name + ' audience', before: ((world.segments.byId[c.segmentId] || {}).name || 'Its segment'), after: ((world.segments.byId[c.segmentId] || {}).name || 'Its segment') + ' + ' + name }
          ]
        });
        return;
      }
      proposals.push({
        kind: 'new-segment', target: { kind: 'segment', id: 'rule-' + MC.util.digest(rule) },
        title: 'New segment: ' + name + withRule(desc, name),
        rationale: why + ' Saving it as a segment lets you target or exclude them; nothing else changes.',
        evidence: evidence, impact: impact, risk: 'low', horizon: 0,
        actions: [{ type: 'segment/create', payload: { segment: segment } }],
        diff: [
          { label: 'New segment', before: '\u2014', after: name },
          { label: 'Rule', before: '\u2014', after: desc },
          { label: 'People', before: '\u2014', after: num(size) }
        ]
      });
    });
    trace.push({ step: 'decide', text: 'Suggesting ' + proposals.length + (proposals.length === 1 ? ' segment.' : ' segments.'),
      rows: proposals.map(function (pr) { return { proposal: pr.title }; }) });
    return { proposals: proposals, insights: [], trace: trace };
  }

  /* ---------------- L3: journey follow-up segments ----------------
     "Entered <campaign> but didn't order": the biggest such group in a live campaign, offered as a plain new segment. Not mined
     (ordering is what the mining measures), so it is a separate, explainable suggestion. */
  function journeyProposals(world, obs, ctx) {
    var p = ctx.params, best = null, t = ctx.tick;
    (world.campaigns.order || []).forEach(function (cid) {
      var c = world.campaigns.byId[cid], E = world.enroll && world.enroll[cid];
      if (!c || c.status !== 'live' || !E || !c.channels.length || MC.CH.OWNED.indexOf(c.channels[0]) < 0) return;
      var P = world.profiles, ent = 0, no = 0, ok = 0;
      for (var i = 0; i < P.n; i++) {
        if (E.step[i] === -1 || E.ctl[i]) continue;
        ent++;
        if (E.flags[i] & 4) continue;
        no++;
        if (reachable(world, i, c.channels[0])) ok++;
      }
      if (no < Math.max(p.minSupport, 200) || ok / no < 0.5 || no / Math.max(1, ent) > 0.97) return;
      if (!best || no > best.no || (no === best.no && cid < best.c.id)) best = { c: c, ent: ent, no: no, ok: ok };
    });
    if (!best) return [];
    var rule = { op: 'all', items: [{ attr: 'journey', cmp: 'enteredNoOrder', value: best.c.id }] }, bits;
    try { bits = S().evaluate(world, rule).bits; } catch (e) { return []; }
    var size = count(bits), clash = false;
    (world.segments.order || []).forEach(function (id) {
      var sg = world.segments.byId[id];
      if (sg && JSON.stringify(sg.rule) === JSON.stringify(rule)) clash = true;   // already saved
    });
    (obs.open || []).forEach(function (o) { if (o.rule && JSON.stringify(o.rule) === JSON.stringify(rule)) clash = true; });
    if (clash) return [];
    var name = ('Entered ' + best.c.name + ', no order yet').slice(0, 60), desc = S().describe(rule, world);
    var base = obs.touched ? obs.bought / obs.touched : 0.05;
    return [{
      kind: 'new-segment', target: { kind: 'segment', id: 'rule-' + MC.util.digest(rule) },
      title: 'New segment: ' + name + ' (' + desc.charAt(0).toLowerCase() + desc.slice(1) + ')',
      rationale: num(best.no) + ' of the ' + num(best.ent) + ' people who entered ' + best.c.name + ' haven\u2019t ordered yet. Saving them as a segment lets you follow up with a different message or leave them out of the next send; nothing else changes.',
      evidence: [{ label: 'Entered, not ordered', value: num(best.no) }, { label: 'Entered', value: num(best.ent) }, { label: 'Can get ' + chName(best.c.channels[0]), value: num(best.ok) }],
      impact: { metric: 'extra orders', delta: best.ok * base, lo: best.ok * base * 0.5, hi: best.ok * base * 1.5, unit: '#', horizonDays: 0, confidence: 'medium' },
      risk: 'low', horizon: 0,
      actions: [{ type: 'segment/create', payload: { segment: { name: name, rule: rule } } }],
      diff: [{ label: 'New segment', before: '\u2014', after: name }, { label: 'Rule', before: '\u2014', after: desc }, { label: 'People', before: '\u2014', after: num(size) }]
    }];
  }
  var decide = function (obs, ctx) {
    var res = decideCore(obs, ctx), extra = [];
    try { extra = journeyProposals(ctx.world, obs, ctx); } catch (e) { extra = []; }
    if (!extra.length) return res;
    var tr = (res.trace || []).concat([{ step: 'decide', text: 'Found people who entered a live campaign and haven\u2019t ordered.', rows: extra.map(function (x) { return { proposal: x.title }; }) }]);
    return { proposals: (res.proposals || []).concat(extra), insights: res.insights || [], trace: tr };
  };

  /* AV2-A5: Audience Strategist. Standing duties (health, suppression hygiene, predictive and lookalike audiences) and an
     on-request skill. Extra proposals ride on the same decide() as the segment finder, are pure functions of the world, and are
     saved as plain new segments (never edit one a person wrote). */
  var FIVE_PCT = 0.05;
  function usedSegments(world) {
    var used = {};
    (world.campaigns.order || []).forEach(function (cid) {
      var c = world.campaigns.byId[cid];
      if (!c || c.status === 'completed') return;
      [c.segmentId].concat(c.include || [], c.suppress || []).forEach(function (id) { if (id) used[id] = true; });
    });
    return used;
  }
  // Health of saved audiences from their daily counts: tiny, stale (unused and untouched), and shrinking fast. No overlap maths here (it is a tab of its own).
  function audienceHealth(world) {
    var used = usedSegments(world), now = world.meta.tick, tiny = [], stale = [], shrinking = [], n = 0;
    (world.segments.order || []).forEach(function (id) {
      var s = world.segments.byId[id];
      if (!s) return;
      n++;
      var cnt = isNum(s.count) ? s.count : null;
      if (cnt !== null && cnt < 50) tiny.push(s);
      else if (!used[id] && now - (isNum(s.updatedTick) ? s.updatedTick : (s.createdTick || 0)) > 24 * 60) stale.push(s);
      var h = s.countHist || [];
      if (h.length >= 4 && h[0] > 100 && h[h.length - 1] < h[0] * 0.7) shrinking.push(s);
    });
    return { total: n, tiny: tiny, stale: stale, shrinking: shrinking };
  }
  function names(list) { return list.slice(0, 2).map(function (s) { return '\u201c' + s.name + '\u201d'; }).join(' and ') + (list.length > 2 ? ' and ' + (list.length - 2) + ' more' : ''); }
  function reachNone(world) {
    var P = world.profiles, n = P.n, none = 0, B = MC.CH.BIT;
    for (var i = 0; i < n; i++) {
      var any = false;
      ['email', 'sms', 'push'].forEach(function (ch) { if ((P.consent[i] & B[ch]) && !(P.unsub[i] & B[ch])) any = true; });
      if (!any) none++;
    }
    return { none: none, n: n };
  }
  function duty(role, def) {
    if (MC.team && typeof MC.team.duty === 'function') MC.team.duty(role, def);
    else { var q = MC._pendingDuties = MC._pendingDuties || []; q.push({ roleId: role, def: def, id: def.id, label: def.label, check: def.check }); }
  }
  duty('audience', { id: 'audience-health', label: 'Audience health', check: function (world) {
    var h = audienceHealth(world);
    if (!h.total) return { state: 'not set up', sentence: 'No saved audiences yet. Save one from Audiences and I will keep it healthy.', route: 'audiences' };
    var bad = h.tiny.length + h.stale.length + h.shrinking.length;
    if (!bad) return { state: 'ok', sentence: 'All ' + h.total + ' saved audiences are a usable size and in use or recently changed.', route: 'audiences' };
    var bits = [];
    if (h.tiny.length) bits.push(names(h.tiny) + (h.tiny.length === 1 ? ' has' : ' have') + ' fewer than 50 people');
    if (h.shrinking.length) bits.push(names(h.shrinking) + (h.shrinking.length === 1 ? ' is' : ' are') + ' shrinking fast');
    if (h.stale.length) bits.push(names(h.stale) + (h.stale.length === 1 ? ' is' : ' are') + ' unused and untouched for 60 days');
    return { state: 'watch', sentence: bits.join('; ') + '.', route: 'audiences' };
  } });
  duty('audience', { id: 'suppression-hygiene', label: 'Suppression hygiene', check: function (world) {
    var r = reachNone(world);
    if (!r.n) return { state: 'not set up', sentence: 'No people are loaded yet.', route: 'audiences' };
    var share = r.none / r.n;
    return { state: share > 0.4 ? 'watch' : 'ok', route: 'audiences',
      sentence: num(r.none) + ' of ' + num(r.n) + ' people (' + pct(share, 0) + ') can\u2019t be reached on any channel. They are left out of every send automatically' + (share > 0.4 ? ', which is a lot: check consent collection.' : '.') };
  } });
  duty('audience', { id: 'predictive-audiences', label: 'Predictive and lookalike audiences', check: function (world) {
    var look = predictiveDraft(world, true);
    return look ? { state: 'watch', sentence: 'A predictive audience is worth saving: ' + look.name + ' (' + num(look.count) + ' people, about ' + look.lift.toFixed(1) + ' times as likely to buy). It is ready to save from the Insight tab.', route: 'audiences' }
      : { state: 'ok', sentence: 'No predictive audience beats the ones already saved.', route: 'audiences' };
  } });

  // The score threshold where "likely to buy" keeps a usable group at the best lift, as a plain rule (a person can read and edit it).
  function predictiveDraft(world, ignorePending) {
    if (!(MC.insight && MC.insight.curve) || !(world.profiles && world.profiles.n >= 500)) return null;
    var cv = MC.insight.curve(world, 'prop'), n = world.profiles.n, best = null;
    (cv.points || []).forEach(function (pt) {
      if (pt.count < Math.max(150, n * FIVE_PCT) || pt.share > 0.4 || !(pt.lift >= 1.5)) return;
      if (!best || pt.lift > best.lift + 1e-9) best = pt;
    });
    if (!best) return null;
    var th = Math.round(best.threshold * 100) / 100, rule = { op: 'all', items: [{ attr: 'prop', cmp: 'gte', value: th }] };
    var dig = MC.util.digest(rule), clash = false;
    (world.segments.order || []).forEach(function (id) { var sg = world.segments.byId[id]; if (sg && MC.util.digest(sg.rule) === dig) clash = true; });
    if (!ignorePending) ((world.proposals && world.proposals.open) || []).forEach(function (pid) {
      var pr = world.proposals.byId[pid];
      if (pr && pr.agentId === ID && pr.status === 'pending' && /Likely to buy soon/.test(pr.title)) clash = true;
    });
    if (clash) return null;
    return { rule: rule, name: 'Likely to buy soon (score ' + Math.round(th * 100) + '+)', count: best.count, lift: best.lift, everyone: cv.everyoneAvg };
  }
  // Top-value customers as the seed; the people most like them who are not already in it, saved as a plain list.
  function lookalikeDraft(world) {
    if (!(MC.insight && MC.insight.lookalike) || !(world.profiles && world.profiles.n >= 500)) return null;
    var n = world.profiles.n, vals = Array.prototype.slice.call(world.profiles.ltv, 0, n).sort(function (a, b) { return a - b; });
    var cut = vals[Math.floor(n * 0.9)], seed = new Uint8Array(n), seedN = 0, i;
    for (i = 0; i < n; i++) if (world.profiles.ltv[i] >= cut && cut > 0) { seed[i] = 1; seedN++; }
    if (seedN < 100) return null;
    var look = MC.insight.lookalike(world, seed);
    if (look.seedLift === null || look.seedLift < 1.1 || look.warnings.some(function (x) { return x.severity === 'block'; })) return null;
    var k = Math.min(1500, Math.max(150, Math.round(n * 0.05))), pk = MC.insight.pick(world, look, k);
    if (!pk.count || !(pk.lift >= 1.15)) return null;
    var name = 'Like our top customers (' + num(pk.count) + ')', dup = false;
    (world.segments.order || []).forEach(function (id) { var sg = world.segments.byId[id]; if (sg && sg.name === name) dup = true; });
    ((world.proposals && world.proposals.open) || []).forEach(function (pid) { var pr = world.proposals.byId[pid]; if (pr && pr.agentId === ID && pr.status === 'pending' && pr.title.indexOf('Like our top customers') >= 0) dup = true; });
    return dup ? null : { name: name, ids: pk.ids, count: pk.count, similarity: pk.similarity, lift: pk.lift, seed: seedN, warnings: look.warnings };
  }
  function extraV2(world, obs, ctx) {
    var out = [], pd = predictiveDraft(world), ld = lookalikeDraft(world);
    if (pd) {
      var gain = pd.count * pd.everyone * (pd.lift - 1);
      out.push({
        kind: 'new-segment', target: { kind: 'segment', id: 'predictive-prop' },
        title: 'New segment: ' + pd.name + ' (people the model says are likely to buy)',
        rationale: num(pd.count) + ' people score at least ' + Math.round(pd.rule.items[0].value * 100) + ' for \u201clikely to buy in 30 days\u201d. On average they are about ' + pd.lift.toFixed(1) + ' times as likely to buy as everyone. That is an estimate from model scores, not a promise. Saving it as a segment lets you target or exclude them; nothing else changes.',
        evidence: [{ label: 'People', value: num(pd.count) }, { label: 'Expected lift (estimate)', value: pd.lift.toFixed(1) + 'x' }, { label: 'Source', value: 'Audiences, Insight tab' }],
        impact: { metric: 'extra orders', delta: Math.round(gain * 10) / 10, lo: Math.round(gain * 5) / 10, hi: Math.round(gain * 15) / 10, unit: '#', horizonDays: 30, confidence: 'low' },
        risk: 'low', horizon: 0,
        actions: [{ type: 'segment/create', payload: { segment: { name: pd.name, rule: pd.rule } } }],
        diff: [{ label: 'New segment', before: '\u2014', after: pd.name }, { label: 'People', before: '\u2014', after: num(pd.count) }]
      });
    }
    if (ld) {
      var base = ctx.world.profiles.n ? MC.insight.curve(world, 'prop', 3).everyoneAvg : 0, g2 = ld.count * base * (ld.lift - 1);
      out.push({
        kind: 'new-segment', target: { kind: 'segment', id: 'lookalike-top' },
        title: 'New list: ' + ld.name + ' (people most like your top-spending 10%)',
        rationale: 'The ' + num(ld.count) + ' people most like your ' + num(ld.seed) + ' top-spending customers (similar age, tenure, orders, spend and interests; similarity ' + Math.round(ld.similarity * 100) + '%). They are about ' + ld.lift.toFixed(1) + ' times as likely to buy as everyone, an estimate.' +
          (ld.warnings.length ? ' Note: ' + ld.warnings[0].text : '') + ' Saved as a fixed list; nothing else changes.',
        evidence: [{ label: 'People', value: num(ld.count) }, { label: 'Based on', value: num(ld.seed) + ' top spenders' }, { label: 'Expected lift (estimate)', value: ld.lift.toFixed(1) + 'x' }],
        impact: { metric: 'extra orders', delta: Math.round(g2 * 10) / 10, lo: Math.round(g2 * 5) / 10, hi: Math.round(g2 * 15) / 10, unit: '#', horizonDays: 30, confidence: 'low' },
        risk: 'low', horizon: 0,
        actions: [{ type: 'segment/createStatic', payload: { name: ld.name.slice(0, 60), source: 'csv', ids: ld.ids } }],
        diff: [{ label: 'New list', before: '\u2014', after: ld.name }, { label: 'People', before: '\u2014', after: num(ld.count) }]
      });
    }
    return out;
  }
  var decideV1 = decide;
  decide = function (obs, ctx) {
    var res = decideV1(obs, ctx), extra = [];
    try { extra = extraV2(ctx.world, obs, ctx); } catch (e) { extra = []; }
    if (!extra.length) return res;
    return { proposals: (res.proposals || []).concat(extra), insights: res.insights || [],
      trace: (res.trace || []).concat([{ step: 'decide', text: 'Checked the Insight tab\u2019s predictive and lookalike audiences.', rows: extra.map(function (x) { return { proposal: x.title }; }) }]) };
  };
  function askAudience(text) { return /\b(likely to|look-?alike|people like|find (me )?people|who (will|is likely))\b/i.test(text) ? 0.8 : (/\b(audience|segment)\b/i.test(text) ? 0.3 : 0); }
  function skill(role, def) {
    if (MC.ask && typeof MC.ask.skill === 'function') MC.ask.skill(role, def);
    else { var q = MC._pendingSkills = MC._pendingSkills || []; q.push({ roleId: role, def: def, id: def.id, label: def.label, match: def.match, run: def.run }); }
  }
  skill('audience', { id: 'likely-to-buy', label: 'Find people likely to buy', match: function (t) { return askAudience(String(t || '')); }, run: function (world) {
    var d = predictiveDraft(world);
    if (!d) return { kind: 'answer', text: 'No predictive audience beats what you have saved: nobody scores high enough to be worth a separate list right now (or the same list already exists).', evidence: [{ label: 'Audiences, Insight tab', route: 'audiences' }] };
    return { kind: 'draft', text: d.name + ': ' + num(d.count) + ' people, about ' + d.lift.toFixed(1) + ' times as likely to buy as everyone (an estimate from model scores).',
      evidence: [{ label: 'Audiences, Insight tab', route: 'audiences' }], apply: { type: 'segment/create', payload: { segment: { name: d.name, rule: d.rule } } } };
  } });

  MC.runtime.register({
    id: ID, name: 'Segment Scout', short: 'Finds pockets of customers who respond far better than average.', icon: 'target', order: 7,
    cadence: { 'default': 48, min: 24, max: 168, phase: 8 },
    autonomy: { 'default': 'suggest', allowed: ['off', 'suggest', 'autopilot'] },
    autopilotMaxRisk: 'low',
    params: {
      lookbackDays: { label: 'Look back', type: 'int', 'default': 14, min: 7, max: 45, step: 1, help: 'How many days of recent contacts and orders to learn from.' },
      minSupport: { label: 'Minimum people', type: 'int', 'default': 150, min: 50, max: 1000, step: 10, help: 'A suggested segment needs at least this many recently reached people.' },
      minLift: { label: 'Minimum lift', type: 'float', 'default': 1.3, min: 1.1, max: 3, step: 0.1, help: 'How many times the average order rate a group needs before it is suggested.' },
      maxDepth: { label: 'Conditions per rule', type: 'int', 'default': 2, min: 1, max: 3, step: 1, help: 'The most conditions a suggested rule may combine. Fewer is easier to read.' },
      topK: { label: 'Suggestions per run', type: 'int', 'default': 2, min: 1, max: 5, step: 1, help: 'The most new segments suggested at once.' }
    },
    emits: ['segment/create', 'segment/createStatic', 'campaign/include'],
    guardrails: ['minSample', 'consent', 'protectDrafts'],
    notifyDefault: 'changes',
    materiality: { metric: 'order rate', min: 0 },
    horizon: 0,
    observe: observe,
    decide: decide,
    risk: function (draft) { return draft.kind === 'retarget' ? 'high' : 'low'; }
  });
})();
