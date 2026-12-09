/* Marketing Cloud - MC.replan: the goal talks back (Round 5, lane A).
   One forecast model prices every "what if" a goal can be asked: the number Home shows for a goal (MC.metrics.mission) is the model, and each
   alternative is that same model run on a copy of the world with one lever changed (the campaign's end day, its budget, its offer, the target).
     extendImpact(world, m)  -> { lo, hi, mid, basis }   what moving the campaign's end to the goal's deadline adds (the "+18 to 33" on the ask)
     options(world, m)       -> { ok, now, target, options:[{ id, label, cost, outcome:{mid,lo,hi}, lever }] }   priced ways out of a hopeless goal
     ask(world, m)           -> a mission ask (kind "replan") with the three options, or null
     hopeless(world, m)      -> true when the forecast's upper bound is under half the target
     leverFactor(m, cid, day)-> the multiplier on a campaign's remaining projection from changes you approved (fades as real days replace it)
   Pure reads of the world: no clock, no randomness, nothing dispatched. The answer is applied by MC.lead.onAnswer (logged mission/answer). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var R = MC.replan = MC.replan || {};
  var assign = Object.assign;

  R.HOPELESS_SHARE = 0.5;     // upper bound under half the target: raise the decision
  R.ON_PACE_SHARE = 0.85;     // the pace band the goal calls "on pace"
  R.FADE_DAYS = 7;            // a lever's effect hands over to measured days over this many days
  R.MIN_GAP_DAYS = 3;         // do not raise a second re-plan card sooner than this
  R.MAX_ASKS = 3;

  function L() { return MC.lead; }
  function T() { return MC.time; }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function camp(w, id) { return (w && w.campaigns && w.campaigns.byId && w.campaigns.byId[id]) || null; }
  function campaignOf(w, m) { var id = m && m.data && m.data.campaignId; return id ? camp(w, id) : null; }
  function money(x, compact) { return MC.fmt.money(x, compact ? { compact: true } : undefined); }
  function num(x) { return MC.fmt.num(Math.round(x)); }
  function fmtM(metric, x) { return L().fmtMetric(metric, x); }

  // A copy of the world with one campaign's fields and/or one mission replaced; every selector reads it like the real thing.
  function hypo(world, o) {
    var w2 = assign({}, world);
    if (o.campaign) {
      var c = camp(world, o.campaign.id), byId = assign({}, world.campaigns.byId);
      byId[o.campaign.id] = assign({}, c, o.campaign.fields);
      w2.campaigns = assign({}, world.campaigns, { byId: byId });
    }
    if (o.mission) {
      var mb = assign({}, world.missions.byId);
      mb[o.mission.id] = o.mission;
      w2.missions = assign({}, world.missions, { byId: mb });
    }
    return w2;
  }
  R.hypo = hypo;

  function snap(world, m) {
    var x = null;
    try { x = MC.metrics.mission(world, m.id); } catch (e) { x = null; }
    if (!x) return null;
    return { value: x.value, mid: x.forecast.value, lo: x.forecast.lo, hi: x.forecast.hi, band: x.band, daysLeft: x.daysLeft, target: x.target };
  }
  R.snapshot = snap;

  /* ---- the lever factor: changes you approved move the remaining projection until measured days replace the guess ---- */
  R.leverFactor = function (m, cid, day) {
    var ls = (m && m.data && m.data.levers) || [], k = 1;
    for (var i = 0; i < ls.length; i++) {
      var l = ls[i];
      if (!l || !isNum(l.k) || (l.campaignId && l.campaignId !== cid)) continue;
      var w = Math.max(0, 1 - Math.max(0, day - l.day) / R.FADE_DAYS);
      k *= 1 + (l.k - 1) * w;
    }
    return k;
  };

  function withLever(m, lever, day) {
    var d = assign({}, m.data || {});
    d.levers = (d.levers || []).concat([{ kind: lever.kind, k: lever.k, day: day, campaignId: lever.campaignId }]);
    return assign({}, m, { data: d });
  }
  function campaignForecastMid(world, c, s) {
    var f = null;
    try { f = MC.whatif && MC.whatif.campaignForecast ? MC.whatif.campaignForecast(world, c, s) : null; } catch (e) { f = null; }
    return f && f.ok && f.mid > 0 ? f.mid : null;
  }

  /* ---- extend: what moving the end to the deadline adds, by the same forecast ---- */
  R.extendImpact = function (world, m, endDay) {
    var c = campaignOf(world, m), o = m && m.objective;
    if (!c || !o) return null;
    var by = isNum(endDay) ? endDay : o.by, newEnd = T().tickOf(by + 1, 0);
    if (!(newEnd > c.endTick)) return { lo: 0, hi: 0, mid: 0, basis: 'none' };
    var now = snap(world, m);
    var w2 = hypo(world, { campaign: { id: c.id, fields: { endTick: newEnd } } }), after = snap(w2, m);
    if (now && after && now.band !== 'early' && (now.mid > 0 || now.value > 0)) {
      var mid = Math.max(0, after.mid - now.mid), lo = Math.max(0, after.lo - now.lo), hi = Math.max(lo, after.hi - now.hi);
      return { lo: Math.round(Math.min(lo, mid)), hi: Math.round(Math.max(hi, mid)), mid: mid, basis: 'forecast' };
    }
    // Before any day has been measured the planner's own range answers: the campaign's planned result, scaled by what more days earn.
    var days = Math.max(1, (c.endTick - c.startTick) / 24), days2 = Math.max(1, (newEnd - c.startTick) / 24);
    var k = (function () { var a = campaignForecastMid(world, c, {}), b = campaignForecastMid(world, c, { days: days2 }); return a && b ? b / a : 1 + (days2 - days) / days * 0.5; })();
    var base = c.goal && c.goal.target > 0 ? c.goal.target : 0, d = Math.max(0, base * (k - 1));
    return { lo: Math.round(d * 0.7), hi: Math.max(Math.round(d * 1.3), 1), mid: d, basis: 'plan' };
  };

  /* ---- hopeless: the upper bound is under half the target ---- */
  R.hopeless = function (world, m) {
    var o = m && m.objective;
    if (!o || o.direction === 'atMost' || !(o.target > 0)) return false;
    var s = snap(world, m);
    return !!s && s.band !== 'early' && s.band !== 'met' && s.band !== 'missed' && s.hi < o.target * R.HOPELESS_SHARE;
  };

  // A friendly number to aim for: two significant figures, never past the target.
  function nice(metric, x) {
    var step = metric === 'revenue' ? (x < 10000 ? 500 : 1000) : (x < 100 ? 5 : (x < 1000 ? 10 : 100));
    return Math.ceil(x / step - 1e-9) * step;
  }
  function roundBudget(x) { return x < 3000 ? Math.round(x / 50) * 50 : Math.round(x / 100) * 100; }

  /* ---- the priced options ---- */
  R.options = function (world, m) {
    var o = m && m.objective, c = campaignOf(world, m), day = T().dayOf(world.meta.tick);
    if (!o || !c || !(o.target > 0)) return { ok: false };
    var now = snap(world, m);
    if (!now) return { ok: false };
    var metric = o.metric, opts = [], cons = o.constraints || [];
    function outcomeOf(lever) { var s = snap(hypo(world, { mission: withLever(m, lever, day) }), m); return s ? { mid: s.mid, lo: s.lo, hi: s.hi } : null; }

    // 1. more budget
    var days = Math.max(1, (c.endTick - c.startTick) / 24), cap = ((world.guardrails && world.guardrails.maxDailySpend) || 2500) * days, cur = c.budget.total;
    var base = campaignForecastMid(world, c, {}), best = null, pick = null;
    if (base) {
      for (var mult = 1.1; mult <= 3.001; mult += 0.1) {
        var b = roundBudget(cur * mult);
        if (b <= cur || b > cap) continue;
        var kb = campaignForecastMid(world, c, { budget: b });
        if (!kb) continue;
        var lev = { kind: 'budget', k: kb / base, campaignId: c.id, to: b }, out = outcomeOf(lev);
        if (!out) continue;
        best = { lever: lev, outcome: out };
        if (!pick && out.mid >= o.target * R.ON_PACE_SHARE) { pick = best; break; }
      }
      if (!pick && base) {
        // nothing reaches the goal: show what a half-again budget buys, which is the honest "even then"
        var b15 = roundBudget(cur * 1.5);
        if (b15 > cur && b15 <= cap) { var k15 = campaignForecastMid(world, c, { budget: b15 }); if (k15) { var l15 = { kind: 'budget', k: k15 / base, campaignId: c.id, to: b15 }, o15 = outcomeOf(l15); if (o15) pick = { lever: l15, outcome: o15 }; } }
      }
    }
    if (pick && pick.outcome.mid > now.mid) {
      var ms = L().constraintOf(cons, 'maxSpend');
      opts.push({ id: 'budget', label: 'Spend ' + money(pick.lever.to, true) + ' (' + (pick.lever.to > cur ? '+' : '') + money(pick.lever.to - cur, true) + ')', cost: money(pick.lever.to - cur, true) + ' more',
        outcome: pick.outcome, lever: pick.lever, from: cur, lifts: ms && ms.value < pick.lever.to ? ms.value : null });
    }

    // 2. a deeper offer
    var pctNow = L().OFFER_PCT[c.offer] || 0, tiers = ['pct15', 'pct25'].filter(function (t) { return (L().OFFER_PCT[t] || 0) > pctNow; });
    if (tiers.length && MC.whatif && MC.whatif.offerFactors && MC.whatif.offerEffect) {
      var tier = tiers[0], fx = null, eff = null;
      try { fx = MC.whatif.offerFactors(world, c.id); eff = MC.whatif.offerEffect(world, fx, c.offer || 'none', tier, metric === 'revenue'); } catch (e) { eff = null; }
      if (eff && eff.mid > 1.001) {
        var lo2 = { kind: 'offer', k: eff.mid, campaignId: c.id, to: tier }, oo = outcomeOf(lo2), cd = L().constraintOf(cons, 'maxDiscountPct'), pctTo = L().OFFER_PCT[tier];
        if (oo && oo.mid > now.mid) opts.push({ id: 'offer', label: 'Allow ' + pctTo + '% off', cost: cd && cd.value < pctTo ? 'lifts your ' + cd.value + '% limit' : 'inside your limit',
          outcome: oo, lever: lo2, from: pctNow, lifts: cd && cd.value < pctTo ? cd.value : null });
      }
    }

    // 3. a lower target, one the pace we have can reach
    var floor = Math.max(now.value, 0), goal = nice(metric, Math.max(now.mid / R.ON_PACE_SHARE, floor * 1.05, 1));
    if (goal < o.target) opts.push({ id: 'target', label: 'Aim for ' + fmtM(metric, goal), cost: 'no extra cost', outcome: { mid: now.mid, lo: now.lo, hi: now.hi }, lever: { kind: 'target', to: goal }, from: o.target });
    return { ok: opts.length > 0, now: now, target: o.target, metric: metric, options: opts, campaign: c, pctNow: pctNow, budgetNow: cur };
  };

  /* ---- the card ---- */
  R.ask = function (world, m) {
    var r = R.options(world, m);
    if (!r.ok) return null;
    var o = m.objective, metric = o.metric, noun = L().metricNoun(metric), f = function (x) { return fmtM(metric, x); };
    var now = r.now, c = r.campaign;
    var parts = r.options.map(function (op) {
      if (op.id === 'budget') return 'spend ' + money(op.lever.to, true) + ' to reach about ' + f(op.outcome.mid);
      if (op.id === 'offer') return 'allow ' + L().OFFER_PCT[op.lever.to] + '% off to reach about ' + f(op.outcome.mid);
      return 'aim for ' + f(op.lever.to) + ' instead';
    });
    var lead = 'At ' + (r.pctNow > 0 ? r.pctNow + '% off and ' : '') + money(r.budgetNow, true) + ' you reach about ' + f(now.mid) + ' of ' + f(o.target) + ' ' + noun + '.';
    var ask = (parts.length > 1 ? parts.slice(0, -1).join(', ') + ', or ' + parts[parts.length - 1] : parts[0]);
    var question = lead + ' ' + ask.charAt(0).toUpperCase() + ask.slice(1) + '?';
    // recommended: the lever that gets the goal on pace; if none can, the target the pace can reach
    var def = r.options.filter(function (op) { return op.id !== 'target' && op.outcome.mid >= o.target * R.ON_PACE_SHARE; })[0] || r.options.filter(function (op) { return op.id === 'target'; })[0] || r.options[0];
    var why = c.name + ' is counted at ' + f(now.value) + ' so far and the forecast’s upper end is ' + f(now.hi) + ', under half of ' + f(o.target) + '. ' +
      r.options.map(function (op) {
        if (op.id === 'target') return 'Aiming for ' + f(op.lever.to) + ' keeps the plan as it is and is the pace we can reach.';
        var lifts = op.lifts !== null && op.lifts !== undefined ? ' It lifts your ' + (op.id === 'budget' ? money(op.lifts, true) + ' spend' : op.lifts + '% discount') + ' limit for this goal.' : '';
        return (op.id === 'budget' ? 'Spending ' + money(op.lever.to, true) : 'Allowing ' + L().OFFER_PCT[op.lever.to] + '% off') + ' lifts the forecast to about ' + f(op.outcome.mid) + ' (' + f(op.outcome.lo) + ' to ' + f(op.outcome.hi) + ').' + lifts;
      }).join(' ');
    var dm = def.outcome.mid - now.mid;
    return { kind: 'replan', agentId: 'planner', stepId: null, blocking: false, question: question, why: why,
      impact: { metric: noun, lo: Math.max(0, Math.round(def.outcome.lo - now.lo)), hi: Math.max(Math.round(dm), Math.round(def.outcome.hi - now.hi)) },
      options: r.options.map(function (op) { return op.label; }), default: def.label,
      values: r.options.map(function (op) { return assign({ id: op.id }, op.lever, { from: op.from, mid: Math.round(op.outcome.mid * 10) / 10 }); }) };
  };

  /* ---- when to raise it (called daily by the mission engine; pure) ---- */
  R.due = function (world, m) {
    if (!m || m.status === 'stopped' || m.status === 'done' || m.status === 'paused' || m.phase !== 'monitoring') return false;
    if (!campaignOf(world, m)) return false;
    var asks = m.asks || [], day = T().dayOf(world.meta.tick);
    if (asks.some(function (a) { return a.status === 'open' && (a.kind === 'extend' || a.kind === 'behind' || a.kind === 'replan' || a.kind === 'launch'); })) return false;
    if (m.plan.some(function (s) { return s.status !== 'done' && s.status !== 'skipped'; })) return false;
    var made = asks.filter(function (a) { return a.kind === 'replan'; });
    if (made.length >= R.MAX_ASKS) return false;
    var lastAsk = made[made.length - 1], lastDay = lastAsk ? T().dayOf(isNum(lastAsk.answeredTick) ? lastAsk.answeredTick : lastAsk.createdTick) : null;
    if (lastDay !== null && day - lastDay < R.MIN_GAP_DAYS) return false;
    var s = snap(world, m);
    if (!s || s.daysLeft < 2) return false;
    if (!R.hopeless(world, m)) return false;
    // asked before: only again when a lever is still left to pull (a second "aim lower" card would repeat itself)
    if (made.length) { var r = R.options(world, m); return r.ok && r.options.some(function (op) { return op.id !== 'target'; }); }
    return true;
  };
})();
