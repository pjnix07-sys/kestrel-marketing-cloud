/* Marketing Cloud - MC.plan: the quarter plan, read-only selectors over the world (Phase 4, lane A).
   Rows are the goals of the quarter (a goal the agents run, or a campaign with its own target that no goal owns), each with the money
   it may use (its envelope), what its campaigns hold, what it needs to hit its target, and where it stands. The Planner's allocation
   proposal moves money between rows; the calendar helpers (key dates, holds, conflicts, coverage) serve the editable calendar.
   Nothing here writes: changes are the logged actions plan/setEnvelope, plan/setQuarter, plan/addHold, plan/removeHold and
   campaign/setDates (js/core/catalog.js, block "plan") and the existing campaign/setBudget. Works the same on the sample and on a real
   workspace: forecasts come from MC.metrics and the workspace's own results; nothing is simulated here.
   How "needs" is estimated: return on spend flattens as spend grows, so results scale with spend to the power E (0.75) from what the
   goal's campaigns have done so far; the range comes from the forecast's own range. The same curve sizes what a move gains or costs. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var P = MC.plan = MC.plan || {};

  var E = 0.75;                 // spend to results elasticity
  var SPREAD = 0.4;             // width of the range around an expected gain or loss
  var STEP = 50;                // money moves in $50 steps
  var MIN_MOVE = 300;           // smaller moves are not worth a decision
  var FAR = 4;                  // needing more than 4x the budget reads as out of reach
  P.ELASTICITY = E;

  function T() { return MC.time; }
  function M() { return MC.metrics; }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function money(x, compact) { return MC.fmt.money(x, compact && Math.abs(x) >= 1000 ? { compact: true } : undefined); }
  function k(x) { return MC.fmt.money(Math.round(x / 10) * 10, Math.abs(x) >= 1000 ? { compact: true } : undefined); }
  function num(x) { return MC.fmt.num(Math.round(x)); }
  function today(w) { return T().dayOf(w.meta.tick); }
  function camp(w, id) { return w.campaigns && w.campaigns.byId[id]; }
  function lastDay(c) { return T().dayOf(c.endTick - 1); }

  /* ---------------- stored plan (defaults when nothing was set) ---------------- */
  P.state = function (w) {
    var p = w.plan || {};
    return { ver: p.ver || 0, quarterBudget: isNum(p.quarterBudget) ? p.quarterBudget : null, envelopes: p.envelopes || {}, holds: p.holds || [], touched: p.touched || {}, scenarios: p.scenarios || [], alerts: p.alerts || { over: 115, under: 85 } };
  };

  /* ---------------- quarter ---------------- */
  P.quarter = function (w, day) {
    var d = isNum(day) ? day : today(w), mo = T().monthOf(d), cal = T().calendar(d);
    var q = Math.floor((cal.m - 1) / 3), months = [], cur = mo, i;
    // walk back to the first month of the quarter, then forward three months
    var firstM = q * 3 + 1, guard = 0;
    while (T().calendar(cur.fromDay).m !== firstM && guard++ < 4) cur = T().monthOf(cur.fromDay - 1);
    for (i = 0; i < 3; i++) { months.push(cur); cur = T().monthOf(cur.toDay + 1); }
    return { id: cal.y + '-Q' + (q + 1), label: 'Q' + (q + 1) + ' ' + cal.y, fromDay: months[0].fromDay, toDay: months[2].toDay, months: months };
  };

  /* ---------------- goal rows ---------------- */
  var UNIT = { revenue: 'revenue', reactivations: 'win-backs', orders: 'orders', signups: 'sign-ups', unsubs: 'unsubscribes' };
  var CUNIT = { revenue: 'revenue', conversions: 'orders', reactivation: 'win-backs', engagement: 'clicks', launch: 'launch orders' };
  function paidChannels() { return (MC.CH && MC.CH.PAID) || ['social', 'web']; }
  function campaignCost(w, cid) { var m = M().campaign(w, cid); return m ? m.cost || 0 : 0; }
  function spentByCh(w, cid) { var m = M().campaign(w, cid), o = {}; if (m) sortedKeys(m.byChannel).forEach(function (ch) { o[ch] = m.byChannel[ch].cost || 0; }); return o; }
  function bandOf(r) { return r >= 1.05 ? 'ahead' : (r >= 0.95 ? 'on' : 'behind'); }
  function fmtVal(row, x) { return row.isMoney ? money(x, true) : num(x); }
  P.fmtValue = fmtVal;

  function overlapsQuarter(q, a, b) { return a <= q.toDay && b >= q.fromDay; }

  function finish(w, row, q, now) {
    var cs = row.cids.map(function (id) { return camp(w, id); }).filter(Boolean);
    row.committed = 0; row.spent = 0; row.unspentPaid = 0; row.live = [];
    cs.forEach(function (c) {
      var sp = spentByCh(w, c.id), cost = campaignCost(w, c.id);
      row.committed += c.budget.total; row.spent += cost;
      if (c.status !== 'completed') {
        row.unspentPaid += paidChannels().reduce(function (s, ch) { return s + Math.max(0, (c.budget.byChannel[ch] || 0) - (sp[ch] || 0)); }, 0);
        if (c.status === 'live' && lastDay(c) > now) row.live.push(c.id);
      }
    });
    row.campaignsLabel = cs.map(function (c) { return c.name; });
    row.short = row.kind === 'goal' && cs.length ? cs[0].name : row.title;
    row.startDay = cs.length ? Math.min.apply(null, cs.map(function (c) { return T().dayOf(c.startTick); })) : now;
    row.endDay = Math.max(cs.length ? Math.max.apply(null, cs.map(lastDay)) : now, isNum(row.by) ? row.by : -1e9);
    var allDone = cs.length > 0 && cs.every(function (c) { return c.status === 'completed'; });
    var none = cs.every(function (c) { return c.status === 'draft' || c.status === 'scheduled'; });
    row.state = row.band === 'met' || row.band === 'missed' || allDone ? 'done' : (none ? 'upcoming' : 'active');
    var st = P.state(w);
    row.envelopeSet = isNum(st.envelopes[row.id]);
    row.envelope = row.envelopeSet ? st.envelopes[row.id] : row.committed;
    row.touchedTick = isNum(st.touched[row.id]) ? st.touched[row.id] : null;
    // What it needs: spend scales with results to the power E, from the forecast of the budget its campaigns hold.
    var f = row.fc, nd = { ok: false, far: false, mid: null, lo: null, hi: null, why: '' };
    if (row.state === 'done') nd.why = 'Finished.';
    else if (row.direction === 'atMost') nd.why = 'A limit, not a target to reach with spend.';
    else if (!(row.committed > 0)) nd.why = 'No campaign budget yet.';
    else if (!f || !(f.value > 0) || !(row.spent > 0) || row.state === 'upcoming') nd.why = 'Not enough results yet to estimate.';
    else {
      var need = function (fv) { return fv > 0 ? row.committed * Math.pow(row.target / fv, 1 / E) : Infinity; };
      nd.ok = true; nd.mid = need(f.value); nd.lo = need(Math.max(f.hi, f.value)); nd.hi = need(Math.min(f.lo, f.value));
      nd.far = nd.mid > FAR * row.committed;
    }
    row.need = nd;
    row.gap = nd.ok ? nd.mid - row.committed : null;
    row.canMove = row.state !== 'done' && row.direction !== 'atMost' && row.live.length > 0 && row.endDay > now;
    return row;
  }

  P.rows = function (w) {
    var q = P.quarter(w), now = today(w), M_ = M(), out = [], owned = {};
    var ms = w.missions || { order: [], byId: {} };
    (ms.order || []).forEach(function (id) {
      var m = ms.byId[id];
      if (!m || m.status === 'stopped' || !m.objective) return;
      var x = null;
      try { x = M_.mission(w, id); } catch (e) { x = null; }
      if (!x || !x.campaignIds.length) return;
      x.campaignIds.forEach(function (cid) { owned[cid] = true; });
      var o = m.objective, isMoney = o.metric === 'revenue';
      var row = { id: id, kind: 'goal', title: m.title || id, metric: o.metric, unit: UNIT[o.metric] || o.metric, isMoney: isMoney, direction: x.direction,
        target: x.target, value: x.value, fc: x.forecast, band: x.band, verdict: x.verdict, text: x.text, by: o.by, cids: x.campaignIds.slice(), daysLeft: x.daysLeft };
      row.pct = x.pct; row.fpct = x.forecastPct;
      var r = finish(w, row, q, now);
      if (overlapsQuarter(q, r.startDay, r.endDay)) out.push(r);
    });
    (w.campaigns.order || []).forEach(function (cid) {
      var c = camp(w, cid);
      if (!c || owned[cid] || c.program || !c.goal || !(c.goal.target > 0)) return;
      var sd = T().dayOf(c.startTick), ed = lastDay(c);
      if (!overlapsQuarter(q, sd, ed)) return;
      var st = null;
      try { st = MC.select.campaignStats(w, cid); } catch (e) { st = null; }
      var g = st && st.goal, value = g ? g.value || 0 : 0, proj = g && isNum(g.projected) ? g.projected : value;
      var left = g && isNum(g.daysLeft) ? g.daysLeft : 0, open = c.status === 'live' && left > 0;
      var lo = open ? value + (proj - value) * (1 - SPREAD) : proj, hi = open ? value + (proj - value) * (1 + SPREAD) : proj;
      var ended = c.status === 'completed';
      var band = ended ? (value >= c.goal.target ? 'met' : 'missed') : (!g || g.early || c.status !== 'live' ? 'early' : bandOf(proj / c.goal.target));
      var isMoney = c.goal.type === 'revenue';
      var row = { id: cid, kind: 'campaign', title: c.name, metric: c.goal.type, unit: CUNIT[c.goal.type] || c.goal.type, isMoney: isMoney, direction: 'atLeast', target: c.goal.target,
        value: value, fc: { value: proj, lo: Math.min(lo, proj), hi: Math.max(hi, proj) }, band: band, by: ed, cids: [cid], daysLeft: left };
      row.pct = value / c.goal.target; row.fpct = proj / c.goal.target;
      row.verdict = { early: 'too early', ahead: 'ahead', on: 'on pace', behind: 'behind', met: 'met', missed: 'missed' }[band];
      row.text = '';
      out.push(finish(w, row, q, now));
    });
    out.sort(function (a, b) {
      var oa = a.state === 'done' ? 2 : (a.state === 'upcoming' ? 1 : 0), ob = b.state === 'done' ? 2 : (b.state === 'upcoming' ? 1 : 0);
      return oa - ob || (a.by == null ? 1e9 : a.by) - (b.by == null ? 1e9 : b.by) || (a.id < b.id ? -1 : 1);
    });
    return out;
  };

  /* ---------------- the pool ---------------- */
  P.pool = function (w, rows) {
    rows = rows || P.rows(w);
    var st = P.state(w), allocated = 0;
    rows.forEach(function (r) { allocated += r.state === 'done' ? r.spent : r.envelope; });
    var total = st.quarterBudget, assumed = false;
    if (total === null && w.meta && w.meta.sample) { total = Math.ceil(allocated * 1.15 / 5000) * 5000; assumed = true; }
    return { total: total, assumed: assumed, allocated: allocated, free: total === null ? null : total - allocated };
  };

  // "X needs about $Y to hit its target; its campaigns have $Z; gap $W." with the range.
  P.needText = function (row) {
    var n = row.need;
    if (!n.ok) return row.short + ': ' + n.why + (row.committed > 0 ? ' Its campaigns have ' + money(row.committed, true) + '.' : '');
    if (n.far) return row.short + ' would need far more than its ' + money(row.committed, true) + ' to hit its target at this return (' + k(n.lo) + ' or more). The target looks out of reach with budget alone.';
    var base = row.short + ' needs about ' + k(n.mid) + ' (' + k(n.lo) + ' to ' + k(n.hi) + ') to hit its target; its campaigns have ' + money(row.committed, true) + '; ';
    if (row.gap > Math.max(100, 0.03 * row.committed)) return base + 'gap ' + k(row.gap) + ' (' + k(Math.max(0, n.lo - row.committed)) + ' to ' + k(Math.max(0, n.hi - row.committed)) + ').';
    return base + 'no gap' + (row.gap < -100 ? ', about ' + k(-row.gap) + ' to spare.' : '.');
  };

  /* ---------------- the allocation proposal ---------------- */
  function scaleChannels(c, delta, spent) {
    // Spread a change over the paid channels in proportion to what they hold; a cut never goes below what is already spent.
    var chs = paidChannels().filter(function (ch) { return c.channels.indexOf(ch) >= 0 && (c.budget.byChannel[ch] || 0) > 0; });
    if (!chs.length) return null;
    var by = {}, tot = chs.reduce(function (s, ch) { return s + c.budget.byChannel[ch]; }, 0), used = 0, big = chs[0];
    chs.forEach(function (ch) {
      var cur = c.budget.byChannel[ch], share = delta * cur / tot, nxt = cur + share;
      if (delta < 0) nxt = Math.max(spent[ch] || 0, nxt);
      nxt = Math.max(0, Math.round(nxt / 10) * 10);
      by[ch] = nxt; used += nxt - cur; if (cur > c.budget.byChannel[big]) big = ch;
    });
    by[big] += Math.round((delta - used) / 10) * 10;
    if (delta < 0 && by[big] < (spent[big] || 0)) return null;
    return by;
  }
  function liveCampaign(w, row) {
    var best = null;
    row.live.forEach(function (id) {
      var c = camp(w, id), paid = paidChannels().reduce(function (s, ch) { return s + (c.budget.byChannel[ch] || 0); }, 0);
      if (paid > 0 && (!best || paid > best.paid)) best = { c: c, paid: paid };
    });
    return best && best.c;
  }

  P.proposal = function (w) {
    var rows = P.rows(w), pool = P.pool(w, rows), now = today(w), st = P.state(w);
    var movers = rows.filter(function (r) { return r.canMove; });
    // The goal that is behind and has results to judge it by, ranked by how much of its target a dollar buys.
    var recips = movers.filter(function (r) {
      return r.fpct < 0.95 && r.value > 0 && r.spent >= 500 && r.endDay >= now + 2 && liveCampaign(w, r) && (r.touchedTick === null || w.meta.tick - r.touchedTick > 48);
    }).sort(function (a, b) { return (b.value / b.spent / b.target) - (a.value / a.spent / a.target) || (a.id < b.id ? -1 : 1); });
    if (!recips.length) return null;
    var to = recips[0], toC = liveCampaign(w, to);
    var want = Math.min(Math.round(0.5 * to.committed / STEP) * STEP, 4000), moves = [], got = 0;
    // 1. the pool, up to half of what is free
    if (pool.free !== null && pool.free > MIN_MOVE) {
      var fromPool = Math.min(want, Math.floor(pool.free * 0.5 / STEP) * STEP);
      if (fromPool >= MIN_MOVE) { moves.push({ from: 'pool', label: 'The unassigned pool', amount: fromPool, loss: null }); got += fromPool; }
    }
    // 2. goals that are ahead and have unspent money: take what their own range can spare
    var donors = movers.filter(function (r) { return r.id !== to.id && r.fpct >= 1 && r.unspentPaid >= 150 && liveCampaign(w, r); });
    var cands = donors.map(function (r) {
      var fut = Math.max(0, r.fc.value - r.value), room = Math.max(0, r.fc.lo - r.target), rem = r.unspentPaid, best = 0, lossMid = 0;
      for (var a = STEP; a <= 0.8 * rem; a += STEP) {
        var loss = fut * (1 - Math.pow((rem - a) / rem, E));
        if (loss * (1 + SPREAD) <= room) { best = a; lossMid = loss; } else break;
      }
      return { r: r, amount: best, loss: lossMid, per: best > 0 ? lossMid / best / Math.max(1, r.target) : 0 };
    }).filter(function (x) { return x.amount >= 100; }).sort(function (a, b) { return a.per - b.per || (a.r.id < b.r.id ? -1 : 1); });
    cands.forEach(function (x) {
      if (got >= want) return;
      var take = Math.min(x.amount, want - got);
      take = Math.floor(take / STEP) * STEP;
      if (take < 100) return;
      var rem = x.r.unspentPaid, loss = Math.max(0, x.r.fc.value - x.r.value) * (1 - Math.pow((rem - take) / rem, E));
      moves.push({ from: x.r.id, label: x.r.short, amount: take, loss: { mid: loss, lo: loss * (1 - SPREAD), hi: loss * (1 + SPREAD), row: x.r } });
      got += take;
    });
    if (got < MIN_MOVE) return null;
    got = Math.floor(got / STEP) * STEP;
    // what the receiver gains: its results to date, on the same curve, with the spend added
    var gMid = to.value * (Math.pow((to.spent + got) / to.spent, E) - 1);
    var gain = { mid: gMid, lo: gMid * (1 - SPREAD), hi: gMid * (1 + SPREAD) };
    // the logged actions: envelopes and campaign budgets, applied together
    var actions = [], env = {};
    env[to.id] = to.envelope + got;
    moves.forEach(function (m) { if (m.from !== 'pool') env[m.from] = Math.max(0, m.loss.row.envelope - m.amount); });
    sortedKeys(env).forEach(function (id) { actions.push({ type: 'plan/setEnvelope', payload: { id: id, amount: env[id] } }); });
    var up = scaleChannels(toC, got, {});
    if (!up) return null;
    actions.push({ type: 'campaign/setBudget', payload: { id: toC.id, byChannel: up } });
    var ok = true;
    moves.forEach(function (m) {
      if (m.from === 'pool') return;
      var dc = liveCampaign(w, m.loss.row), by = dc && scaleChannels(dc, -m.amount, spentByCh(w, dc.id));
      if (!by) { ok = false; return; }
      actions.push({ type: 'campaign/setBudget', payload: { id: dc.id, byChannel: by } });
    });
    if (!ok) return null;
    var days = Math.max(1, Math.round((toC.endTick - w.meta.tick) / 24));
    var head = 'Move ' + money(got, true) + ' to ' + to.short;
    var fromTxt = moves.map(function (m) { return money(m.amount, true) + ' from ' + (m.from === 'pool' ? 'the unassigned pool' : m.label); }).join(' and ');
    var nowTxt = fmtVal(to, to.fc.value);
    return {
      id: 'alloc-' + to.id + '-' + now + '-' + got, toId: to.id, to: to, total: got, moves: moves, gain: gain, actions: actions, campaignId: toC.id, days: days,
      headline: head,
      why: to.short + ' is ' + to.verdict + ': ' + fmtVal(to, to.value) + ' of ' + fmtVal(to, to.target) + ' ' + to.unit + ' so far, heading for ' + nowTxt + ' (' + fmtVal(to, to.fc.lo) + ' to ' + fmtVal(to, to.fc.hi) + '). ' +
        'So far its campaigns returned ' + fmtVal(to, to.value / to.spent * 1000) + ' per $1,000 spent. I would take ' + fromTxt + '.',
      gainText: 'Expected ' + (to.isMoney ? '+' + money(gain.lo, true) + ' to +' + money(gain.hi, true) : '+' + num(gain.lo) + ' to +' + num(gain.hi)) + ' ' + to.unit + ' more from ' + to.short +
        (to.isMoney ? '' : ', on top of ' + fmtVal(to, to.fc.value)) + '.'
    };
  };

  /* ---------------- calendar ---------------- */
  var SHIP = [{ m: 12, d: 16, label: 'Standard shipping cutoff' }, { m: 12, d: 21, label: 'Express shipping cutoff' }];
  var FIXED = [{ m: 10, d: 31, label: 'Halloween', kind: 'holiday' }, { m: 12, d: 25, label: 'Christmas', kind: 'holiday' }, { m: 12, d: 31, label: 'New Year’s Eve', kind: 'holiday' }, { m: 1, d: 1, label: 'New Year’s Day', kind: 'holiday' }];
  // Key dates in a window: retail holidays, typical shipping cutoffs, paydays (the 15th and the last day of the month) and your own key dates.
  P.keyDates = function (w, fromDay, toDay) {
    var out = [], ev = (T().EVENTS || []), tev = {};
    ev.forEach(function (e) { tev[e.day] = e; if (e.day >= fromDay && e.day <= toDay) out.push({ day: e.day, label: e.label, kind: 'holiday' }); });
    for (var d = fromDay; d <= toDay; d++) {
      var c = T().calendar(d), mo = T().monthOf(d);
      FIXED.forEach(function (f) { if (f.m === c.m && f.d === c.d) out.push({ day: d, label: f.label, kind: f.kind }); });
      SHIP.forEach(function (f) { if (f.m === c.m && f.d === c.d) out.push({ day: d, label: f.label, kind: 'shipping' }); });
      if (c.d === 15 || mo.toDay === d) out.push({ day: d, label: 'Payday', kind: 'payday' });
    }
    P.state(w).holds.forEach(function (h) { if (h.kind === 'key' && h.toDay >= fromDay && h.fromDay <= toDay) out.push({ day: h.fromDay, label: h.label, kind: 'key', holdId: h.id }); });
    return out.sort(function (a, b) { return a.day - b.day || (a.label < b.label ? -1 : 1); });
  };

  P.holds = function (w) { return P.state(w).holds.filter(function (h) { return h.kind !== 'key'; }); };

  // Campaigns on the calendar: dated campaigns (not always-on) and the always-on programs, each with whether it can be moved.
  P.calendarItems = function (w) {
    var tick = w.meta.tick, items = [], programs = [];
    (w.campaigns.order || []).forEach(function (id) {
      var c = camp(w, id);
      if (!c) return;
      if (c.program) { programs.push({ id: id, name: c.name, status: c.status }); return; }
      var movable = (c.status === 'draft' || c.status === 'scheduled') && c.startTick > tick;
      items.push({ id: id, name: c.name, status: c.status, startTick: c.startTick, endTick: c.endTick, startDay: T().dayOf(c.startTick), endDay: lastDay(c), movable: movable,
        lock: movable ? '' : (c.status === 'completed' ? 'Finished' : 'Already started'), channels: c.channels.slice(), segmentId: c.segmentId || null, eventDay: c.eventDay });
    });
    items.sort(function (a, b) { return a.startDay - b.startDay || (a.id < b.id ? -1 : 1); });
    return { items: items, programs: programs };
  };

  function missionDeadlineOf(w, cid) {
    var ms = w.missions;
    if (!ms || !ms.order) return null;
    for (var i = 0; i < ms.order.length; i++) {
      var m = ms.byId[ms.order[i]];
      if (m && m.objective && isNum(m.objective.by) && (m.artifacts || []).some(function (a) { return a.kind === 'campaign' && a.id === cid; })) return { by: m.objective.by, title: m.title };
    }
    return null;
  }
  function dr(a, b) { return T().dayLabel(a, { style: 'short' }) + (b !== a ? ' to ' + T().dayLabel(b, { style: 'short' }) : ''); }

  // What would be wrong if this campaign ran from startTick to endTick? severity: block (cannot drop), warn, info.
  P.conflicts = function (w, id, startTick, endTick) {
    var c = camp(w, id), out = [];
    if (!c) return out;
    var sd = T().dayOf(startTick), ed = T().dayOf(endTick - 1), now = today(w);
    if (startTick <= w.meta.tick) out.push({ kind: 'past', severity: 'block', text: 'That starts in the past.' });
    P.state(w).holds.forEach(function (h) {
      if (h.kind === 'key' || h.toDay < sd || h.fromDay > ed) return;
      if (h.channels && !h.channels.some(function (ch) { return c.channels.indexOf(ch) >= 0; })) return;
      out.push(h.kind === 'blackout'
        ? { kind: 'blackout', severity: 'block', text: 'Blackout “' + h.label + '” (' + dr(h.fromDay, h.toDay) + '): nothing sends then.' }
        : { kind: 'hold', severity: 'warn', text: 'Hold “' + h.label + '” (' + dr(h.fromDay, h.toDay) + '): agents ask before anything goes out.' });
    });
    (w.campaigns.order || []).forEach(function (oid) {
      var o = camp(w, oid);
      if (!o || oid === id || o.program || (o.status !== 'live' && o.status !== 'scheduled' && o.status !== 'draft')) return;
      var os = o.startTick, oe = o.endTick;
      if (!(os < endTick && startTick < oe)) return;
      var shared = o.channels.filter(function (ch) { return c.channels.indexOf(ch) >= 0 && MC.CH.OWNED.indexOf(ch) >= 0; });
      var sameAud = !!(o.segmentId && o.segmentId === c.segmentId);
      if (!shared.length && !sameAud) return;
      var from = Math.max(sd, T().dayOf(os)), to = Math.min(ed, T().dayOf(oe - 1));
      out.push({ kind: 'overlap', severity: sameAud && shared.length ? 'warn' : 'info', otherId: oid,
        text: 'Overlaps “' + o.name + '” (' + dr(from, to) + ')' + (sameAud ? ' for the same audience' : '') + (shared.length ? ' on ' + shared.map(function (ch) { return MC.CH.LABEL[ch] || ch; }).join(' and ').toLowerCase() : '') + '.' });
    });
    var dl = missionDeadlineOf(w, id);
    if (dl && ed > dl.by) out.push({ kind: 'deadline', severity: 'warn', text: 'Ends after the deadline of “' + dl.title + '” (' + T().dayLabel(dl.by, { style: 'short' }) + ').' });
    var ev = T().EVENTS || [];
    if (c.eventDay !== undefined && c.eventDay !== null) {
      var evt = ev.filter(function (e) { return e.day === c.eventDay; })[0];
      if (evt && (c.eventDay < sd || c.eventDay > ed)) out.push({ kind: 'event', severity: 'warn', text: 'No longer covers ' + evt.label + ' (' + T().dayLabel(evt.day, { style: 'short' }) + ').' });
    }
    P.keyDates(w, sd, ed + 2).forEach(function (kd) {
      if (kd.kind === 'shipping' && ed > kd.day && sd <= kd.day) out.push({ kind: 'shipping', severity: 'info', text: 'Runs past the ' + kd.label.toLowerCase() + ' (' + T().dayLabel(kd.day, { style: 'short' }) + '): late orders may not arrive for Christmas.' });
    });
    return out;
  };

  // What covers a goal: its campaigns, the days before its deadline with nothing planned, and the key dates inside its window.
  P.coverage = function (w, row) {
    var now = today(w), q = P.quarter(w), end = Math.min(isNum(row.by) ? row.by : q.toDay, q.toDay), items = [], covered = {};
    row.cids.forEach(function (cid) {
      var c = camp(w, cid);
      if (!c) return;
      var a = T().dayOf(c.startTick), b = lastDay(c);
      items.push({ id: cid, name: c.name, status: c.status, startDay: a, endDay: b, range: dr(a, b) });
      if (c.status !== 'completed') for (var d = Math.max(a, now); d <= Math.min(b, end); d++) covered[d] = true;
    });
    var gaps = [], from = null, d2;
    if (row.state !== 'done') {
      for (d2 = now; d2 <= end + 1; d2++) {
        var open = d2 <= end && !covered[d2];
        if (open && from === null) from = d2;
        if (!open && from !== null) { gaps.push({ from: from, to: d2 - 1 }); from = null; }
      }
    }
    var events = row.state === 'done' ? [] : P.keyDates(w, now, end).filter(function (kd) { return kd.kind === 'holiday' || kd.kind === 'shipping'; })
      .map(function (kd) { return { day: kd.day, label: kd.label, covered: !!covered[kd.day] }; });
    return { items: items, gaps: gaps, events: events };
  };

  /* ---------------- executive view ---------------- */
  // Spend against plan by month of the quarter: plan spreads each campaign's budget evenly over its days; actual is what was spent.
  P.monthly = function (w) {
    var q = P.quarter(w), now = today(w), F = MC.F, days = (w.metrics && w.metrics.days) || [];
    return q.months.map(function (mo) {
      var planned = 0, actual = 0;
      (w.campaigns.order || []).forEach(function (cid) {
        var c = camp(w, cid);
        if (!c) return;
        var a = T().dayOf(c.startTick), b = lastDay(c), span = b - a + 1;
        var ov = Math.min(b, mo.toDay) - Math.max(a, mo.fromDay) + 1;
        if (ov > 0 && span > 0) planned += c.budget.total * ov / span;
        if (mo.fromDay <= now) {
          for (var d = Math.max(mo.fromDay, a); d <= Math.min(mo.toDay, now); d++) {
            var e = days[d - T().DAY0], cd = e && e.c && e.c[cid];
            if (cd && cd.tot) actual += cd.tot[F.COST] || 0;
          }
        }
      });
      return { label: mo.label, name: mo.name, fromDay: mo.fromDay, toDay: mo.toDay, planned: Math.round(planned), actual: mo.fromDay <= now ? Math.round(actual) : null, future: mo.fromDay > now };
    });
  };

  // Credited against incremental for each goal row (MC.metrics.reconcile).
  P.reconcile = function (w, row) {
    try { return M().reconcile(w, row.kind === 'goal' ? { missionId: row.id } : { campaignId: row.id }); } catch (e) { return null; }
  };

  // For other lanes: the holds and blackouts that apply to a campaign on a given day (agents and schedulers can ask before they send).
  P.holdsFor = function (w, campaign, day) {
    return P.state(w).holds.filter(function (h) {
      return h.kind !== 'key' && h.fromDay <= day && h.toDay >= day && (!h.channels || h.channels.some(function (ch) { return campaign.channels.indexOf(ch) >= 0; }));
    });
  };

  /* ---------------- Phase 6 lane M5: scenarios, channel by month grid, pacing ---------------- */
  // A scenario is a copy of the envelopes (and quarter budget) you can change and compare without touching the plan.
  // Forecast at a budget: results scale with spend to the power E, from the forecast of what the goal's campaigns hold now,
  // so the range moves with the same curve the Planner uses. A goal with no results yet has no forecast ("not enough data yet").
  P.scenarioEnvelopes = function (w, scen, rows) {
    rows = rows || P.rows(w);
    var out = {};
    rows.forEach(function (r) { out[r.id] = scen && isNum(scen.envelopes[r.id]) ? scen.envelopes[r.id] : r.envelope; });
    return out;
  };
  P.scenario = function (w, scen, rows) {
    rows = rows || P.rows(w);
    var env = P.scenarioEnvelopes(w, scen, rows), out = [], hit = 0, risk = 0, unknown = 0, allocated = 0, changed = 0;
    rows.forEach(function (r) {
      var e = env[r.id], f = r.fc, res = { id: r.id, row: r, envelope: e, current: r.envelope, committed: r.committed, changed: Math.round(e) !== Math.round(r.envelope), mid: null, lo: null, hi: null, status: 'unknown' };
      allocated += r.state === 'done' ? r.spent : e;
      if (res.changed) changed++;
      if (r.state === 'done') { res.mid = res.lo = res.hi = r.value; res.status = r.band === 'met' ? 'on' : 'miss'; }
      else if (r.direction === 'atMost' || !f || !(f.value > 0) || !(r.spent > 0) || !(r.committed > 0) || r.state === 'upcoming') res.status = 'unknown';
      else {
        var k = Math.pow(Math.max(0, e) / r.committed, E);
        res.mid = f.value * k; res.lo = f.lo * k; res.hi = f.hi * k;
        res.status = res.lo >= r.target ? 'on' : (res.hi < r.target ? 'miss' : 'maybe');
      }
      if (res.status === 'on') hit++; else if (res.status === 'miss') risk++; else if (res.status === 'unknown') unknown++;
      out.push(res);
    });
    var maybe = out.filter(function (x) { return x.status === 'maybe'; }).length;
    var total = scen && isNum(scen.quarterBudget) ? scen.quarterBudget : P.pool(w, rows).total;
    return { results: out, hit: hit, miss: risk, maybe: maybe, unknown: unknown, allocated: allocated, total: total, free: total === null ? null : total - allocated, changed: changed };
  };
  // The plain sentence that says how two scenarios differ.
  P.compareText = function (a, b, aName, bName) {
    var parts = [];
    if (b.hit !== a.hit || b.miss !== a.miss) parts.push(bName + ' has ' + b.hit + ' goal' + (b.hit === 1 ? '' : 's') + ' clearly on target and ' + b.miss + ' clearly short, against ' + a.hit + ' and ' + a.miss + ' for ' + aName + '.');
    var da = Math.round(b.allocated - a.allocated);
    if (Math.abs(da) >= 50) parts.push(bName + ' assigns ' + money(Math.abs(da), true) + (da > 0 ? ' more' : ' less') + ' than ' + aName + '.');
    return parts.length ? parts.join(' ') : bName + ' lands in the same place as ' + aName + '.';
  };

  // Channel by month: what the campaigns hold for each channel (spread evenly over their days), what was spent, and where each month is heading.
  function dayFrac(a, b, mo) { var ov = Math.min(b, mo.toDay) - Math.max(a, mo.fromDay) + 1, span = b - a + 1; return ov > 0 && span > 0 ? ov / span : 0; }
  P.grid = function (w) {
    var q = P.quarter(w), now = today(w), F = MC.F, days = (w.metrics && w.metrics.days) || [], st = P.state(w), chs = MC.CH.ALL, cells = {};
    chs.forEach(function (ch) {
      cells[ch] = q.months.map(function (mo) {
        var planned = 0, toDate = 0, actual = 0, left = 0, cs = [];
        (w.campaigns.order || []).forEach(function (cid) {
          var c = camp(w, cid);
          if (!c || c.status === 'draft') return;
          var hold = c.budget.byChannel[ch] || 0, a = T().dayOf(c.startTick), b = lastDay(c), fr = dayFrac(a, b, mo);
          if (fr > 0 && hold > 0) {
            planned += hold * fr; cs.push(cid);
            var upTo = Math.min(now, mo.toDay), spanDays = b - a + 1, elapsed = Math.max(0, Math.min(b, upTo) - Math.max(a, mo.fromDay) + 1);
            toDate += hold * elapsed / spanDays; left += hold * (fr - elapsed / spanDays);
          }
          if (mo.fromDay <= now) {
            for (var d = Math.max(mo.fromDay, a); d <= Math.min(mo.toDay, now); d++) {
              var e = days[d - T().DAY0], cd = e && e.c && e.c[cid] && e.c[cid].ch && e.c[cid].ch[ch];
              if (cd) actual += cd[F.COST] || 0;
            }
          }
        });
        var cur = mo.fromDay <= now && mo.toDay >= now, past = mo.toDay < now, future = mo.fromDay > now;
        var pacing = !future && toDate >= 100 ? actual / toDate : null;
        var projected = future ? planned : (past ? actual : (pacing === null ? actual + left : actual + left * pacing));
        return { channel: ch, label: mo.label, fromDay: mo.fromDay, toDay: mo.toDay, planned: Math.round(planned), toDate: Math.round(toDate), actual: future ? null : Math.round(actual),
          pacing: pacing, projected: Math.round(projected), cur: cur, past: past, future: future, campaigns: cs };
      });
    });
    var used = chs.filter(function (ch) { return cells[ch].some(function (c) { return c.planned > 0 || (c.actual || 0) > 0; }); });
    return { quarter: q, channels: used, cells: cells, rules: st.alerts };
  };
  P.alerts = function (w, grid) {
    grid = grid || P.grid(w);
    var r = grid.rules, out = [];
    grid.channels.forEach(function (ch) {
      grid.cells[ch].forEach(function (c) {
        if (!c.cur || c.pacing === null || MC.CH.PAID.indexOf(ch) < 0) return;   // only paid channels have a spend limit to pace; owned sends are an allowance
        var pct = Math.round(c.pacing * 100), label = MC.CH.LABEL[ch] || ch;
        if (pct > r.over) out.push({ channel: ch, kind: 'over', pct: pct, cell: c, text: label + ' is spending ' + pct + '% of plan so far this month and is heading for ' + money(c.projected, true) + ' against ' + money(c.planned, true) + '.' });
        else if (pct < r.under) out.push({ channel: ch, kind: 'under', pct: pct, cell: c, text: label + ' is spending ' + pct + '% of plan so far this month and is heading for ' + money(c.projected, true) + ' against ' + money(c.planned, true) + '.' });
      });
    });
    return out;
  };

  // The agent's pacing read-out: why a channel is off pace, and (when one channel has money it is not using and another is about to
  // run out of what it holds and returns more) a move between them, as logged campaign/setBudget actions you can apply together.
  P.pacingRead = function (w, grid) {
    grid = grid || P.grid(w);
    var al = P.alerts(w, grid), now = today(w), M_ = M(), out = { alerts: al, lines: [], proposal: null };
    var roas = {};
    grid.channels.forEach(function (ch) {
      var rv = 0, cost = 0;
      (w.campaigns.order || []).forEach(function (cid) { var m = M_.campaign(w, cid), b = m && m.byChannel && m.byChannel[ch]; if (b) { rv += b.revenue || 0; cost += b.cost || 0; } });
      roas[ch] = cost >= 200 ? rv / cost : null;
    });
    out.roas = roas;
    al.forEach(function (a) {
      var label = MC.CH.LABEL[a.channel] || a.channel, rs = roas[a.channel];
      out.lines.push(a.text + (rs !== null ? ' It has returned ' + MC.fmt.money(rs * 1000).replace(/\.00$/, '') + ' per $1,000 spent.' : ' Not enough spend yet to say what it returns.') +
        (a.kind === 'over' ? ' At this pace it runs out of its ' + label.toLowerCase() + ' budget ' + (a.cell.toDay - now > 0 ? 'before the month ends.' : 'by the end of the month.') : ' Some of its budget will go unspent.'));
    });
    var over = al.filter(function (a) { return a.kind === 'over' && roas[a.channel] !== null; }).sort(function (a, b) { return roas[b.channel] - roas[a.channel] || (a.channel < b.channel ? -1 : 1); })[0];
    var under = al.filter(function (a) { return a.kind === 'under'; }).sort(function (a, b) { return a.pct - b.pct || (a.channel < b.channel ? -1 : 1); })[0];
    if (!over || !under || over.channel === under.channel) return out;
    if (roas[under.channel] !== null && roas[under.channel] >= roas[over.channel] * 0.9) { out.lines.push('Money is not moved from ' + (MC.CH.LABEL[under.channel] || under.channel) + ' because it returns about as much per dollar.'); return out; }
    var amount = Math.min(Math.round((over.cell.projected - over.cell.planned) / STEP) * STEP, Math.floor((under.cell.planned - under.cell.projected) / STEP) * STEP);
    if (amount < 100) return out;
    function pick(ch, sign, spentOf) {
      var best = null;
      (w.campaigns.order || []).forEach(function (cid) {
        var c = camp(w, cid);
        if (!c || c.status !== 'live' || c.channels.indexOf(ch) < 0 || !(c.budget.byChannel[ch] > 0) || lastDay(c) <= now) return;
        var room = sign < 0 ? c.budget.byChannel[ch] - (spentByCh(w, cid)[ch] || 0) : c.budget.byChannel[ch];
        if (!best || room > best.room) best = { c: c, room: room };
      });
      return best;
    }
    var to = pick(over.channel, 1), from = pick(under.channel, -1);
    if (!to || !from || from.room < amount) return out;
    var fromNew = from.c.budget.byChannel[under.channel] - amount, toNew = to.c.budget.byChannel[over.channel] + amount;
    var a1 = { type: 'campaign/setBudget', payload: { id: from.c.id, byChannel: (function () { var o = {}; o[under.channel] = fromNew; return o; })() } };
    var a2 = { type: 'campaign/setBudget', payload: { id: to.c.id, byChannel: (function () { var o = {}; o[over.channel] = toNew; return o; })() } };
    var lo = MC.CH.LABEL[under.channel] || under.channel, hi = MC.CH.LABEL[over.channel] || over.channel;
    out.proposal = {
      id: 'pace-' + over.channel + '-' + under.channel + '-' + now + '-' + amount, amount: amount, fromChannel: under.channel, toChannel: over.channel,
      headline: 'Move ' + money(amount, true) + ' from ' + lo + ' to ' + hi,
      why: hi + ' is spending ' + over.pct + '% of plan and returns about ' + MC.fmt.money(roas[over.channel] * 1000).replace(/\.00$/, '') + ' per $1,000; ' + lo + ' is at ' + under.pct + '% and will leave about ' + money(under.cell.planned - under.cell.projected, true) + ' unspent. I would move ' + money(amount, true) + ' of that unspent money so ' + hi + ' does not run dry.',
      diff: [
        { campaignId: from.c.id, campaign: from.c.name, channel: under.channel, before: from.c.budget.byChannel[under.channel], after: fromNew },
        { campaignId: to.c.id, campaign: to.c.name, channel: over.channel, before: to.c.budget.byChannel[over.channel], after: toNew }
      ],
      actions: [a1, a2]
    };
    return out;
  };
})();
