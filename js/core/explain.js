/* Marketing Cloud - MC.explain: "How did you get this?" (Round 6, idea 3).
   Tap a headline number (the goal's value and forecast, revenue ordered and credited, an audience's size and reachable, a campaign's orders) and the
   page agent answers in its own pane: what the number means in one plain sentence, the same figure re-derived live from the selector the page used
   (with the inputs), and where to see the rows. The rules brain only, a pure function of the world and the figure spec, so it is deterministic and
   needs no Claude. The only thing written is the thread turn (MC.threads.speak); nothing else is logged.

     MC.explain.figure(world, spec) -> { name, text, steps[], link:{label, route, focus} } | null
         spec = { k: 'audience', id, ch }                  size and reachable of an audience (MC.metrics.audience)
              | { k: 'goal', id, part: 'value'|'forecast' } a goal's counted value or its forecast (MC.metrics.mission)
              | { k: 'rev', part: 'earned'|'credited'|'goals' }  this month's revenue (MC.metrics.revenue)
              | { k: 'rev', part: 'goal', id } | { k: 'rev', part: 'goalsAll' }  credited since the start: one goal's campaigns, or every goal's
              | { k: 'conv', id }                          a campaign's orders from clicks (MC.metrics.campaign)
         name is the accessible name, e.g. "683 people, how was this counted?"
     MC.explain.result(world, spec)  -> a thread result { text, steps, parts:[link] } for MC.threads.speak
     MC.explain.key(spec)            -> a short string that names the figure (used to say each answer once) */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var X = MC.explain = MC.explain || {};

  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function num(x) { return MC.fmt.num(Math.round(x)); }
  function money(x) { return MC.fmt.money(x, { compact: true }); }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
  function lowerFirst(s) { s = String(s || ''); return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  function dayName(d) { try { return MC.lead.dayShort(d); } catch (e) { return 'day ' + d; } }
  function plural(n, a, b) { return num(n) + ' ' + (n === 1 ? a : (b || a + 's')); }
  function today(w) { return Math.floor(w.meta.tick / 24); }

  var CH = { email: 'email', sms: 'SMS', push: 'push', any: 'any channel' };
  var DEF = {
    reactivations: 'A win-back is someone who had not ordered in 120 days or more and orders again after one of this goal’s campaigns reached them.',
    revenue: 'Revenue counts orders by people enrolled in the goal’s campaigns, from enrolment to the end of the campaign, credited to the campaign when it was the last message or ad in the 7 days before the order.',
    orders: 'An order counts when someone enrolled in one of this goal’s campaigns places it while the campaign runs.',
    signups: 'A sign-up counts when someone enrolled in one of this goal’s campaigns signs up while the campaign runs.',
    unsubs: 'This counts people who unsubscribed after one of this goal’s campaigns reached them.'
  };
  var NOUN = { reactivations: 'win-backs', revenue: 'in revenue', orders: 'orders', signups: 'sign-ups', unsubs: 'unsubscribes' };

  X.key = function (s) { return s ? [s.k, s.id || '', s.ch || '', s.part || ''].join(':') : ''; };

  function missionValue(metric, x) { return metric === 'revenue' ? money(x) : num(x); }

  function audience(w, s) {
    var ch = s.ch && CH[s.ch] ? s.ch : 'any', a = MC.metrics.audience(w, s.id, { channel: ch }), seg = w.segments && w.segments.byId[s.id];
    if (!a || !seg) return null;
    var words = '', any = ch === 'any' ? a : MC.metrics.audience(w, s.id, { channel: 'any' });
    try { words = MC.segments.describeSegment(seg, w); } catch (e) { words = ''; }
    words = String(words || '').replace(/\.$/, '');
    var who = ch === 'any' ? 'agreed to get messages on at least one channel' : 'agreed to get ' + CH[ch] + ' and have not unsubscribed from it';
    var line = plural(a.size, 'person matches', 'people match') + ' “' + seg.name + '”' + (words ? ' (' + lowerFirst(words) + ')' : '') + '; ' + num(a.reachable) + ' of them ' + who + '.';
    var by = ['email', 'sms', 'push'].map(function (c) { var r = ch === c ? a : MC.metrics.audience(w, s.id, { channel: c }); return r ? CH[c] + ' ' + num(r.reachable) : null; }).filter(Boolean);
    return {
      name: num(a.size) + ' people, ' + num(a.reachable) + ' reachable' + (ch === 'any' ? '' : ' by ' + CH[ch]) + ', how was this counted?',
      text: 'The size is how many people match the audience’s rule today; reachable is how many of them agreed to get messages and have not unsubscribed. ' + cap(line),
      steps: ['Read the rule for “' + seg.name + '”', 'Counted who matches it today: ' + num(a.size), 'Kept those who ' + who + ': ' + num(a.reachable),
        'Reachable by channel: ' + by.join(', ') + (ch === 'any' ? '' : '; any of the three: ' + num(any ? any.reachable : a.reachable))],
      link: { label: 'Open the audience', route: 'audiences', focus: { tab: 'segments', segmentId: s.id } }
    };
  }

  function goal(w, s) {
    var m = w.missions && w.missions.byId[s.id], r = m ? MC.metrics.mission(w, s.id) : null;
    if (!m || !r) return null;
    var o = m.objective || {}, metric = o.metric, noun = NOUN[metric] || '', fmv = function (x) { return missionValue(metric, x); };
    var rows = (r.campaigns || []).map(function (c) {
      var v = { revenue: c.revenue, reactivations: c.reactivations, orders: c.conversions, signups: c.conversions }[metric];
      return { name: c.name, v: isNum(v) ? v : 0 };
    });
    var inputs = rows.length === 1 ? 'all from “' + rows[0].name + '”' : rows.length ? rows.map(function (x) { return fmv(x.v) + ' from “' + x.name + '”'; }).join(', ') : 'no campaign has started yet';
    var link = r.campaignIds && r.campaignIds[0] ? { label: 'See the campaign', route: 'campaigns', focus: { mode: 'detail', id: r.campaignIds[0], tab: 'overview' } } : { label: 'Open the goal', route: 'missions', focus: s.id };
    if (s.part === 'forecast') {
      var f = r.forecast || {}, rest = Math.max(0, (f.value || 0) - (r.value || 0)), left = isNum(r.daysLeft) ? r.daysLeft : null, by = isNum(o.by) ? dayName(o.by) : '';
      var range = fmv(f.lo) === fmv(f.hi) ? '' : ' (' + fmv(f.lo) + ' to ' + fmv(f.hi) + ')';
      return {
        name: 'forecast ' + fmv(f.value) + ' of ' + fmv(o.target) + ' ' + noun + ', how was this counted?',
        text: 'The forecast is what is counted so far plus what the recent daily pace and any change you approved add over the days left. With ' + fmv(r.value) + ' counted so far' +
          (rest > 0 ? ' and about ' + fmv(rest) + ' more expected' + (left ? ' over the ' + plural(left, 'day') + ' left' : '') : '') + ', it is heading for ' + fmv(f.value) + ' of ' + fmv(o.target) + range + (by ? ' by ' + by : '') + '.',
        steps: ['Counted so far: ' + fmv(r.value) + (rows.length ? ' (' + inputs + ')' : ''), left !== null ? 'Projected the ' + plural(left, 'day') + ' left from the recent daily pace' : 'Projected the days left from the recent daily pace', 'Range: ' + fmv(f.lo) + ' to ' + fmv(f.hi) + ', wider the more days are left'],
        link: link
      };
    }
    return {
      name: fmv(r.value) + ' ' + noun + ', how was this counted?',
      text: (DEF[metric] || 'The goal counts what its campaigns have produced so far.') + ' Today that is ' + fmv(r.value) + ' of ' + fmv(o.target) + (rows.length === 1 ? ', ' : ': ') + inputs + '.',
      steps: ['Read the goal: ' + fmv(o.target) + ' ' + noun + (isNum(o.by) ? ' by ' + dayName(o.by) : ''), 'Added up each campaign for this goal: ' + inputs, 'Total counted today: ' + fmv(r.value)],
      link: link
    };
  }

  // Round 7: the same credited revenue, two spans. "goal" is one goal's campaigns since they started; "goalsAll" is every goal's, since the start;
  // Home's "credited to your goals" is the same measure for this month only (MC.metrics.revenue), so each figure says which span it is.
  function revSpan(w, s) {
    var all = MC.metrics.revenue(w, { fromDay: MC.time.DAY0 }), mo = MC.metrics.revenue(w), r, name, text, steps, link;
    if (!all || !mo) return null;
    if (s.part === 'campaign') {
      r = MC.metrics.campaign(w, s.id);
      if (!r) return null;
      return {
        name: (r.roas === null || r.roas === undefined ? 'Return on spend' : r.roas.toFixed(1) + 'x return on spend') + ', how was this counted?',
        text: 'Return on spend is the revenue credited to this campaign divided by what it cost: ' + money(r.revenue) + ' credited (last-touch, within 7 days of a message or ad) on ' + money(r.cost) + ' spent. It counts orders that might have happened anyway; the held-out comparison in Results says how much the campaign added.',
        steps: ['Added the orders credited to “' + r.name + '”: ' + money(r.revenue), 'Added what it cost so far: ' + money(r.cost), 'Divided: ' + (r.roas === null || r.roas === undefined ? 'nothing spent yet' : r.roas.toFixed(1) + 'x')],
        link: { label: 'Open the campaign', route: 'campaigns', focus: { mode: 'detail', id: r.id, tab: 'overview' } }
      };
    }
    if (s.part === 'goal') {
      r = MC.metrics.mission(w, s.id);
      if (!r) return null;
      return {
        name: money(r.revenue) + ' credited to this goal, how was this counted?',
        text: 'Credited is every order last-touch attributed to this goal’s campaigns (their last message or ad in the 7 days before the order), counted since they started: ' + money(r.revenue) + ' on ' + money(r.cost) + ' spent. Home’s “credited to your goals” is the same measure for this month only, across all goals (' + money(mo.goals) + ').',
        steps: ['Added the orders credited to this goal’s campaigns since they started: ' + money(r.revenue), 'Added what they cost so far: ' + money(r.cost), 'This month only, all goals together: ' + money(mo.goals)],
        link: { label: 'Open the goal’s results', route: 'analytics', focus: null }
      };
    }
    return {
      name: money(all.goals) + ' credited to your goals, how was this counted?',
      text: 'Credited to your goals is every order last-touch attributed to the campaigns your goals run (their last message or ad in the 7 days before the order), counted since they started: ' + money(all.goals) + '. Home shows the same measure for this month only (' + money(mo.goals) + ').',
      steps: ['Added every order credited to the campaigns your goals run, since the start: ' + money(all.goals), 'Of those, this month: ' + money(mo.goals), 'Ordered from any source this month: ' + money(mo.earned)],
      link: { label: 'See it in Results', route: 'analytics', focus: null }
    };
  }

  // Round 8: what the campaigns added (held-out comparison). Says what is proven, or exactly what is missing when it is not.
  function addedFig(w) {
    var M = MC.metrics, rows = [], ctl = 0, trt = 0, inc = 0, lo = 0, hi = 0, ready = 0, first = null, hp = null;
    (w.campaigns.order || []).forEach(function (cid) {
      var c = w.campaigns.byId[cid];
      if (!c || c.status === 'draft' || c.status === 'scheduled') return;
      var r = M.reconcile(w, { campaignId: cid });
      if (!r || !(r.credited > 0)) return;
      var l = M.lift(w, { campaignId: cid });
      rows.push(r);
      if (isNum(c.startTick) && (first === null || c.startTick < first)) first = c.startTick;
      if (l) { ctl += l.nControl || 0; trt += l.nTreated || 0; if (isNum(l.holdoutPct)) hp = l.holdoutPct; }
      if (r.ready && isNum(r.incremental)) { ready++; inc += r.incremental; lo += r.incrementalLo; hi += r.incrementalHi; }
    });
    if (!rows.length) return null;
    var days = first === null ? null : Math.max(0, Math.floor((w.meta.tick - first) / 24));
    var proven = ready > 0 && lo > 0, range = ready ? money(lo) + ' to ' + money(hi) : '';
    var steps = ['Compared people who were messaged with a held-out group who were not (' + (hp ? hp + '% of each audience' : 'a share of each audience') + '): ' + num(trt) + ' messaged, ' + num(ctl) + ' held out',
      'Took the difference in what each person spent, and applied it to the revenue credited to each campaign', ready ? 'Added the campaigns that have enough data (' + ready + ' of ' + rows.length + '): ' + money(inc) + ', range ' + range : 'No campaign has enough held-out data yet'];
    var text;
    if (proven) text = 'The campaigns added about ' + money(inc) + ' (range ' + range + '). The range stays above zero, so it is proven: messaged people bought more than the held-out group.';
    else if (ready) text = 'Not proven yet. The range (' + range + ') includes zero, so the held-out comparison cannot yet say the campaigns added revenue. What is missing is more days of results' + (days !== null ? ' (the first campaign started ' + plural(days, 'day') + ' ago)' : '') + ' and a bigger held-out group (' + num(ctl) + ' people so far). It firms up as both grow.';
    else text = 'Not proven yet. There is not enough data to compare messaged people with the held-out group: it needs more days of results' + (days !== null ? ' (the first campaign started ' + plural(days, 'day') + ' ago)' : '') + ' and more held-out people (' + num(ctl) + ' so far).';
    return {
      name: (proven ? money(inc) + ' added by your campaigns' : 'Not proven yet') + ', how was this counted?', text: text, steps: steps,
      link: { label: 'See it in Results', route: 'analytics', focus: null }
    };
  }

  function rev(w, s) {
    if (s.part === 'added') return addedFig(w);
    if (s.part === 'goal' || s.part === 'goalsAll' || s.part === 'campaign') return revSpan(w, s);
    var r = MC.metrics.revenue(w);
    if (!r) return null;
    var span = dayName(r.fromDay) + ' to ' + dayName(r.toDay), part = s.part === 'goals' || s.part === 'credited' ? s.part : 'earned';
    var line = money(r.earned) + ' ordered from ' + span + '; ' + money(r.credited) + ' of it credited to a campaign; ' + money(r.goals) + ' of that to the campaigns your goals run.';
    var def = { earned: 'Ordered is every order placed this month, from any source.',
      credited: 'Credited is the part of this month’s orders attributed to a campaign (its last message or ad in the 7 days before the order), so it is never more than ordered.',
      goals: 'Credited to your goals is the part of the credited orders that came from the campaigns your goals run.' }[part];
    return {
      name: (part === 'earned' ? money(r.earned) + ' ordered this month' : money(part === 'goals' ? r.goals : r.credited) + ' credited' + (part === 'goals' ? ' to your goals this month' : ' this month')) + ', how was this counted?',
      text: def + ' ' + line,
      steps: ['Added every order from ' + span + ': ' + money(r.earned), 'Kept the orders a campaign gets credit for: ' + money(r.credited), 'Of those, the campaigns your goals run: ' + money(r.goals)],
      link: { label: 'See it in Results', route: 'analytics', focus: null }
    };
  }

  function conv(w, s) {
    var c = MC.metrics.campaign(w, s.id);
    if (!c) return null;
    return {
      name: num(c.conversions) + ' orders from clicks, how was this counted?',
      text: 'Orders from clicks are the orders people placed straight after clicking one of this campaign’s messages or ads. ' + cap(plural(c.conversions, 'order')) + ' so far from ' + plural(c.sent, 'send') + ' on “' + c.name + '”; ' + num(c.reactivations) + ' of them came from people who had not ordered in 120+ days, and those are the “won back” a goal counts.',
      steps: ['Counted the orders placed from this campaign’s own clicks: ' + num(c.conversions), 'Counted the sends behind them: ' + num(c.sent), 'Of those orders, from people with no order in 120+ days: ' + num(c.reactivations) + ' (the win-backs a goal counts)'],
      link: { label: 'Open the campaign', route: 'campaigns', focus: { mode: 'detail', id: c.id, tab: 'overview' } }
    };
  }

  X.figure = function (w, spec) {
    if (!w || !spec || !MC.metrics) return null;
    try {
      return spec.k === 'audience' ? audience(w, spec) : spec.k === 'goal' ? goal(w, spec) : spec.k === 'rev' ? rev(w, spec) : spec.k === 'conv' ? conv(w, spec) : null;
    } catch (e) { if (window.console && console.error) console.error(e); return null; }
  };
  X.result = function (w, spec) {
    var f = X.figure(w, spec);
    if (!f) return null;
    return { text: f.text, steps: f.steps, parts: [{ type: 'link', label: f.link.label, route: f.link.route, focus: f.link.focus || undefined }] };
  };
  X.label = function (w, spec) { var f = X.figure(w, spec); return f ? f.name : 'How was this counted?'; };
  void today;
})();
