/* Marketing Cloud - active agents inside the work pages (Lane R of the active-agents round; docs/NEXT-AGENTIC.md section 6).
   The companion pane (js/ui/companion.js, one thread per context) is opened from a quiet entry on Audiences, journeys, Results, Data and Forms
   (MC.ui.PageAgent, js/ui/coach.js). What the agent says there is decided here, by the RULES brain, as a pure function of the world and the context
   the page sends, so replay is exact; Claude is not needed for any of it (the numbers are the engine's, never invented):
     audience  "seg-converse"   build a segment by talking: each reply refines the rule; the answer is a `segment` part (live count, overlap, and a
                                lookalike or predictive cut when the count is small, with reasons)
     lifecycle "journey-walk"   "Walk me through Sam": MC.whatif.dryRun on a real profile, dead ends (MC.journey.guard), cap collisions and
                                over-messaging (MC.eligibility.schedule) with their one-click fixes
     analyst   "chart-why"      the story behind a point on a chart (MC.explore.why) as real charts; "weekly-change": the one change the data supports
     steward   "data-help"      schema drift in plain words, with the existing connection/driftResolve as the one-click fix
     designer  "form-dropoff"   per-question drop-off from MC.forms.analytics; cut or move the worst question as an experiment (formtest/start)
   New part types (data side here, looks in js/ui/coach.js): segment, walk, story, goal, ftest, coach, plus `learned` (js/core/learn.js).
   Coach mode (G9): world.coach = {on?, faded:{kind:tick}}; coach/set and coach/fade are logged; MC.coach.decorate adds the one-line "why this works"
   and "Show me how" to an agent suggestion, and stops for a kind once you have accepted five of it.
   UI-only (never logged): MC.walkthrough, which step of a walk is showing and which node of the canvas is lit. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var PA = MC.pageAgents = MC.pageAgents || {};
  var A = MC.ask, C = MC.catalog, T = MC.threads, assign = Object.assign;

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function str(x) { return typeof x === 'string' ? x : ''; }
  function cap(s, n) { s = str(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function num(n) { return MC.fmt && MC.fmt.num ? MC.fmt.num(Math.round(n)) : String(Math.round(n)); }
  function plural(n, a, b) { return num(n) + ' ' + (n === 1 ? a : (b || a + 's')); }
  function report(e) { if (window.console && console.error) console.error(e); }
  function has(t, re) { return re.test(String(t || '').toLowerCase()); }
  function ctxFields(ctx) { return isObj(ctx && ctx.fields) ? ctx.fields : {}; }
  function jparse(s) { try { return JSON.parse(s); } catch (e) { return null; } }

  /* ======================= parts: data side ======================= */
  if (T && T.parts) {
    T.parts.segment = function (p) {
      var S = MC.segments, rule = isObj(p.rule) ? JSON.parse(JSON.stringify(p.rule)) : null;
      if (!rule || !S || JSON.stringify(rule).length > 1500 || S.validate(rule).length) return null;
      return { type: 'segment', rule: rule, name: cap(p.name, 60), prev: typeof p.prev === 'number' ? p.prev : undefined };
    };
    T.parts.walk = function (p) {
      return str(p.campaignId) && typeof p.personIdx === 'number' ? { type: 'walk', campaignId: p.campaignId.slice(0, 40), personIdx: p.personIdx | 0, name: cap(p.name, 24) } : null;
    };
    T.parts.story = function (p) {
      return str(p.metric) && typeof p.day === 'number' ? { type: 'story', metric: p.metric.slice(0, 30), day: p.day | 0 } : null;
    };
    T.parts.goal = function (p) {
      return str(p.goalText) ? { type: 'goal', goalText: cap(p.goalText, 280), title: cap(p.title, 120), why: cap(p.why, 300), evidence: (Array.isArray(p.evidence) ? p.evidence : []).slice(0, 3).map(function (e) { return cap(e, 140); }) } : null;
    };
    T.parts.ftest = function (p) {
      return str(p.formId) && str(p.fieldId) && ['cut', 'move'].indexOf(p.kind) >= 0 ? { type: 'ftest', formId: p.formId.slice(0, 40), fieldId: p.fieldId.slice(0, 40), kind: p.kind, to: typeof p.to === 'number' ? p.to | 0 : undefined } : null;
    };
    T.parts.coach = function (p) {
      var how = (Array.isArray(p.how) ? p.how : []).slice(0, 4).map(function (h) { return { text: cap(h && h.text, 140), route: str(h && h.route).slice(0, 30) || undefined, focus: isObj(h && h.focus) ? JSON.parse(JSON.stringify(h.focus)) : undefined }; }).filter(function (h) { return h.text; });
      return str(p.kind) && str(p.why) ? { type: 'coach', kind: p.kind.slice(0, 20), why: cap(p.why, 200), how: how } : null;
    };
  }

  /* ======================= UI-only: the walk ======================= */
  var wk = { campaignId: null, idx: 0, stepId: null, steps: {}, subs: [] };
  function wemit() { wk.subs.slice().forEach(function (f) { try { f(); } catch (e) { report(e); } }); }
  MC.walkthrough = {
    subscribe: function (f) { wk.subs.push(f); return function () { wk.subs = wk.subs.filter(function (x) { return x !== f; }); }; },
    // which node is lit on the canvas right now (null when no walk is open)
    highlight: function () { return wk.stepId; },
    index: function () { return wk.idx; },
    show: function (campaignId, idx, stepId) { wk.campaignId = campaignId; wk.idx = idx; wk.stepId = stepId || null; wemit(); },
    clear: function () { if (wk.stepId !== null || wk.campaignId) { wk.campaignId = null; wk.stepId = null; wk.idx = 0; wemit(); } },
    // the steps the editor has on screen right now (unsaved edits included); the walk reads them so it walks what you see
    setSteps: function (campaignId, steps) { wk.steps[campaignId] = steps; },
    steps: function (campaignId) { return wk.steps[campaignId] || null; }
  };

  /* ======================= audiences: build a segment by talking ======================= */
  var STOP_REMOVE = /^(?:please\s+)?(?:remove|drop|forget|take out|get rid of|delete|without|undo)\b\s*(.*)$/i;
  function countOf(w, rule) { try { return MC.segments.evaluate(w, rule).count; } catch (e) { return 0; } }
  function sameKey(c) { return c && c.attr ? c.attr + (c.channel ? ':' + c.channel : '') : null; }
  function mergeItems(base, add) {
    var items = base.slice();
    add.forEach(function (it) {
      var k = sameKey(it), at = -1;
      if (k) items.forEach(function (x, i) { if (at < 0 && sameKey(x) === k && !(/^aff/.test(it.attr))) at = i; });
      if (at >= 0) items[at] = it; else items.push(it);
    });
    return items;
  }
  function normText(text) {
    return str(text).replace(/^(?:please\s+)?(?:find|show|get|make|add|and|also|only|just)(?:\s+me)?\s+/i, '').replace(/\blikely to (?:buy|order|purchase)\b/i, 'ordered recently')
      .replace(/\b(?:didn['’]?t|did not|haven['’]?t|have not)\s+(?:order(?:ed)?|buy|bought|purchase[d]?)\b/gi, 'haven’t ordered');
  }
  function segExamples(w) {
    return [{ label: 'Customers who ordered in the last 30 days', reply: 'ordered in the last 30 days' }, { label: 'Who haven’t ordered in 90 days', reply: 'haven’t ordered in 90 days' }, { label: 'Hiking fans in Oregon', reply: 'hiking fans in OR' }];
  }
  function segConverse(w, ctx) {
    var S = MC.segments, text = str(ctx.text).trim(), f = ctxFields(ctx), rule = jparse(f.rule), m;
    if (!S || !S.parse) return { text: 'Audiences are not available yet.', steps: [], parts: [] };
    if (!rule || !Array.isArray(rule.items) || S.validate(rule).length) rule = { op: 'all', items: [] };
    var prev = rule.items.length ? countOf(w, rule) : null;
    if (/^(?:start over|clear|reset|new audience|begin again)\b/i.test(text)) {
      return { text: 'Cleared. Describe who you want, for example “customers who ordered in the last 30 days”.', steps: ['Cleared the rule'], parts: [{ type: 'options', options: segExamples(w).map(function (e) { return { label: e.label, reply: e.reply }; }) }] };
    }
    var rem = STOP_REMOVE.exec(text), items = rule.items.slice(), steps = ['Read what you said'];
    if (rem && items.length) {
      var res0 = rem[1] ? S.parse(normText(rem[1]), w) : null, gone = null;
      if (res0 && res0.matched.length) {
        res0.rule.items.forEach(function (it) { var k = sameKey(it); for (var i = items.length - 1; i >= 0 && !gone; i--) if ((k && sameKey(items[i]) === k) || (it.items && items[i].items)) { gone = items[i]; items.splice(i, 1); } });
      }
      if (!gone) { gone = items.pop(); }
      steps.push('Took out “' + (gone && gone.attr ? S.condLabel(gone) : 'the last condition') + '”');
    } else {
      var res = S.parse(normText(text), w);
      if (!res || !res.matched.length) {
        return { text: items.length ? 'I could not turn that into a condition. Try “only in Oregon” or “who ordered in the last 30 days”.' : 'Describe who is in it, for example “trail runners who haven’t ordered”.', steps: steps,
          parts: [{ type: 'options', options: segExamples(w).map(function (e) { return { label: e.label, reply: e.reply }; }) }] };
      }
      items = mergeItems(items, res.rule.items);
      steps.push('Added ' + res.matched.map(function (x) { return '“' + x.label + '”'; }).slice(0, 3).join(', '));
      if (res.ignored && res.ignored.length) steps.push('Did not understand: ' + res.ignored.slice(0, 4).join(' '));
    }
    var next = { op: 'all', items: items };
    if (!items.length) return { text: 'The rule is empty now. Describe who you want.', steps: steps, parts: [{ type: 'options', options: segExamples(w).map(function (e) { return { label: e.label, reply: e.reply }; }) }] };
    var cnt = countOf(w, next), read = '';
    try { read = S.describe(next, w); } catch (e2) { read = ''; }
    steps.push('Counted who matches today');
    var n = w.profiles ? w.profiles.n : 0, small = cnt < Math.max(100, Math.round(n * 0.015));
    var delta = prev === null ? '' : (cnt === prev ? ' No change from before.' : ' That is ' + num(Math.abs(cnt - prev)) + (cnt < prev ? ' fewer' : ' more') + ' than before.');
    return { text: num(cnt) + ' ' + (cnt === 1 ? 'person' : 'people') + ' today.' + delta + (small && cnt > 0 ? ' That is a small group, so I checked what could widen it.' : (cnt === 0 ? ' Nobody matches; loosen the last condition.' : '')) + (read ? ' Reads as: ' + read + '.' : ''), steps: steps,
      parts: [{ type: 'segment', rule: next, name: (S.nameFor && S.nameFor(next, w)) || '', prev: prev === null ? undefined : prev }] };
  }

  /* ======================= journeys: walk me through Sam ======================= */
  function personFor(w, c, name) {
    var P = w.profiles, W = MC.whatif, bits = null, idx = -1, want = str(name).toLowerCase();
    try { bits = MC.sim.audienceBits(w, { segmentId: c.segmentId, include: c.include || [], suppress: c.suppress || [] }); } catch (e) { bits = null; }
    if (P && want) for (var i = 0; i < P.n && idx < 0; i++) if ((!bits || bits[i]) && String(P.name[i] || '').split(' ')[0].toLowerCase() === want) idx = i;
    if (idx < 0 && P && want) for (var j = 0; j < P.n && idx < 0; j++) if (String(P.name[j] || '').split(' ')[0].toLowerCase() === want) idx = j;
    if (idx < 0) { var pk = W && W.pickPeople ? W.pickPeople(w, c, 1)[0] : null; idx = pk ? pk.idx : 0; }
    return idx;
  }
  // What to flag before publishing: dead ends (the journey checks), the person's own messages by day (this journey's sends from the dry run, plus what other
  // live campaigns already have planned for them), and one-click fixes: a wait before the second message, or a daily cap.
  PA.journeyFindings = function (w, c, steps, idx) {
    var J = MC.journey, out = { guard: [], dead: false, schedule: null, collisions: [], fixes: [], run: null };
    try { out.guard = J.guard(steps, MC.programs && MC.programs.guardContext ? MC.programs.guardContext(w, c) : {}).filter(function (g) { return g.severity === 'block' || g.rule === 'overlap' || g.rule === 'noTimeout'; }); } catch (e) { report(e); }
    try { var dr = MC.whatif.dryRun(w, c, MC.whatif.personFrom(w, idx), { steps: steps }); out.dead = !!(dr && dr.end && dr.end.kind === 'dead'); out.run = dr; } catch (e2) { report(e2); }
    try { if (MC.eligibility && MC.eligibility.schedule) out.schedule = MC.eligibility.schedule(w, { personIdx: idx }, 14); } catch (e3) { report(e3); }
    var thr = out.schedule && out.schedule.ok && out.schedule.threshold ? out.schedule.threshold : 1, byDay = {}, d0 = Math.floor(w.meta.tick / 24);
    ((out.run && out.run.rows) || []).forEach(function (r) { if (r.type === 'send' && r.status !== 'skipped') { var d = Math.floor(r.at / 24); (byDay[d] = byDay[d] || { own: [], other: 0 }).own.push(r); } });
    if (out.schedule && out.schedule.ok) out.schedule.days.forEach(function (x) { if (x.count) (byDay[x.day] = byDay[x.day] || { own: [], other: 0 }).other += x.count; });
    Object.keys(byDay).map(Number).sort(function (a, b) { return a - b; }).forEach(function (d) {
      var x = byDay[d], total = x.own.length + x.other;
      if (x.own.length && total > thr) out.collisions.push({ day: d, label: MC.time.dayLabel(d, { style: 'short' }), count: total, own: x.own.length, other: x.other, stepIds: x.own.map(function (r) { return r.stepId; }) });
    });
    var first = out.collisions[0];
    if (first && first.own > 1) {   // two of this journey's own messages on one day: a wait before the second is the fix
      var second = first.stepIds[1], prev = J.prevOf ? J.prevOf(steps, second) : null, edge = prev ? J.edges(prev).filter(function (e) { return e.to === second; })[0] : null;
      if (prev && edge) {
        var wait = J.newStep('wait', J.nextId(steps), null, { waitH: 24 }), next = null;
        try { next = J.insertOn(steps, prev.id, edge.key, wait); } catch (e4) { next = null; }
        if (next) out.fixes.push({ label: 'Wait a day before “' + J.title(steps.filter(function (x) { return x.id === second; })[0]) + '”', act: { type: 'campaign/setJourney', payload: { id: c.id, steps: next } } });
      }
    }
    if (first && out.schedule && out.schedule.ok && (out.schedule.fixes || []).length) out.schedule.fixes.slice(0, 2).forEach(function (fx) { out.fixes.push({ label: fx.label, act: { type: fx.type, payload: fx.payload } }); });
    if (first && !(out.schedule && out.schedule.cap > 0)) out.fixes.push({ label: 'Cap marketing at 1 a day', act: { type: 'caps/update', payload: { patch: { marketing: 1 } } } });
    return out;
  };
  function journeyWalk(w, ctx) {
    var o = ctx.object, c = o && w.campaigns && w.campaigns.byId[o.id], steps = c && c.journey && c.journey.steps || [];
    if (!c || !steps.length || !MC.whatif) return { text: 'This has no journey to walk through yet. Add a first step.', steps: [], parts: [] };
    var m = /\b(?:through|with|for|test)\s+([A-Z][a-z]+)\b/.exec(str(ctx.text)), who = m && !/^(The|This|It|Me|My)$/.test(m[1]) ? m[1] : 'Sam';
    var idx = personFor(w, c, who), p = MC.whatif.personFrom(w, idx), nm = p ? p.name || 'Customer' : 'Customer';
    var fin = PA.journeyFindings(w, c, steps, idx), dr = fin.run, parts = [], lines = [];
    var sends = dr && dr.rows ? dr.rows.filter(function (r) { return r.type === 'send' && r.status !== 'skipped'; }).length : 0;
    if (!dr || !dr.ok) return { text: (dr && dr.reason) || 'I could not walk this journey.', steps: [], parts: [] };
    parts.push({ type: 'walk', campaignId: c.id, personIdx: idx, name: nm });
    var blocks = fin.guard.filter(function (g) { return g.severity === 'block'; });
    if (blocks.length) lines.push(plural(blocks.length, 'dead end') + ' to fix');
    if (fin.dead && !blocks.length) lines.push('a path that leads nowhere');
    var coll = fin.collisions, skipped = dr.rows.filter(function (r) { return r.status === 'skipped'; }).length;
    if (coll.length) lines.push(plural(coll.length, 'day') + ' where ' + nm + ' is due ' + coll[0].count + ' messages (' + coll[0].label + ')');
    if (skipped) lines.push(plural(skipped, 'message') + ' held back by consent or a cap');
    var text = 'Walking ' + nm + ' through “' + c.name + '”: ' + plural(dr.rows.length, 'step') + ', ' + plural(sends, 'message') + ' sent' + (lines.length ? '. Flagged: ' + lines.join('; ') + '.' : '. No dead ends and no collisions.');
    if (fin.fixes.length) parts.push({ type: 'options', title: 'Fix it before you publish', why: coll.length ? nm + ' would get ' + coll[0].count + ' messages on ' + coll[0].label + '. Too many in a day is the quickest way to lose someone.' : '', undo: 'Each fix can be undone from the toast.', options: fin.fixes.slice(0, 3).map(function (fx, i) { return { label: fx.label, primary: i === 0, act: fx.act }; }) });
    return { text: text, steps: ['Picked ' + nm + ' from the audience', 'Walked the journey with the real send rules', 'Checked every path for dead ends', 'Checked the next 14 days for collisions'], parts: parts };
  }

  /* ======================= results: the story behind a point, and the weekly change ======================= */
  function lastDay(w) { return Math.floor(w.meta.tick / 24) - 1; }
  function dayName(d) { try { return MC.time.dayLabel(d, { style: 'short' }); } catch (e) { return 'day ' + d; } }
  function chartWhy(w, ctx) {
    var X = MC.explore, f = ctxFields(ctx), metric = str(f.metric) || 'revenue', day = typeof f.day === 'number' ? f.day : null;
    if (!X || !X.band) return { text: 'Results are not available yet.', steps: [], parts: [] };
    if (day === null) {   // no point chosen: the biggest surprise in the last 30 days
      var b = X.band(w, { metric: metric }), best = null;
      (b.points || []).forEach(function (p) { if (!p.learning && p.out && !p.expectedEvent && (!best || Math.abs(p.z) > Math.abs(best.z))) best = p; });
      day = best ? best.day : lastDay(w);
    }
    var why = X.why(w, { metric: metric, day: day });
    if (!why || !why.ok) return { text: 'I could not read that day.', steps: [], parts: [] };
    if (why.ready === false) return { text: why.headline + ' ' + (why.reason || ''), steps: ['Looked for earlier days to compare with'], parts: [] };
    return { text: why.headline, steps: ['Compared ' + dayName(day) + ' with ' + why.baseLabel, 'Split the change by campaign, channel and audience', 'Checked what was planned that day'], parts: [{ type: 'story', metric: metric, day: day }] };
  }
  PA.weeklyChange = function (w) {
    var X = MC.explore; if (!X || !X.why) return null;
    var to = lastDay(w), why = X.why(w, { metric: 'revenue', from: to - 6, to: to });
    if (!why || !why.ok || why.ready === false) return null;
    var live = function (d) { var c = w.campaigns && w.campaigns.byId[d.id]; return !!c && (c.status === 'live' || c.status === 'scheduled'); };
    // only campaigns you can still act on: an ended campaign falling away is the plan, not a problem
    var rows = (why.drivers || []).filter(function (d) { return d && d.label && typeof d.delta === 'number' && live(d); }), up = why.delta >= 0;
    if (!rows.length) rows = (why.drivers || []).filter(function (d) { return d && d.label && typeof d.delta === 'number' && d.delta > 0; }), up = true;
    var pick = rows.slice().sort(function (a, b) { return up ? b.delta - a.delta : a.delta - b.delta; })[0];
    if (!pick || (up ? pick.delta <= 0 : pick.delta >= 0)) return null;
    var money = function (v) { return X.formatValue('revenue', Math.abs(v)); };
    var goalText = up ? 'Repeat what worked in “' + pick.label + '” for customers who have not ordered this month' : 'Find out why “' + pick.label + '” fell and win those customers back';
    return { title: up ? 'Do more of “' + pick.label + '”' : 'Fix “' + pick.label + '”', goalText: goalText, why: 'Revenue was ' + why.curText + ' over the last 7 days, ' + (up ? 'up ' : 'down ') + money(why.delta) + ' on the 7 days before. Of the campaigns still running, “' + pick.label + '” ' + (pick.delta >= 0 ? 'gained' : 'lost') + ' the most (' + (pick.delta >= 0 ? '+' : '-') + money(pick.delta) + ').',
      evidence: [(up ? 'Up ' : 'Down ') + money(why.delta) + ' week on week', '“' + pick.label + '” ' + (pick.delta >= 0 ? '+' : '-') + money(pick.delta) + ' of that'] };
  };
  function weeklyChange(w) {
    var p = PA.weeklyChange(w);
    if (!p) return { text: 'Nothing in this week’s numbers supports a change yet. I will say when something does.', steps: ['Compared the last 7 days with the 7 before'], parts: [] };
    return { text: p.why, steps: ['Compared the last 7 days with the 7 before', 'Found what moved revenue most', 'Picked the one change that data supports'], parts: [{ type: 'goal', goalText: p.goalText, title: p.title, why: p.why, evidence: p.evidence }] };
  }

  /* ======================= data: schema drift in plain words ======================= */
  PA.driftOpen = function (w) {
    var out = [];
    if (w && w.meta && w.meta.real) return out;   // a real workspace reads its sources from the server
    try { (MC.datamodel.sources(w) || []).forEach(function (s) { (s.drift || []).forEach(function (d) { out.push(assign({ sourceName: s.name || s.provider || s.id }, d)); }); }); } catch (e) { report(e); }
    return out;
  };
  PA.driftWords = function (d) {
    var where = d.sourceName ? ' in your ' + d.sourceName : '', used = d.usedBy && d.usedBy.length ? ' ' + d.usedBy.join(' and ') + ' read it, so they would stop updating until you map it.' : '';
    if (d.kind === 'renamed') return '“' + d.field + '” is now called “' + d.to + '”' + where + '.' + used;
    if (d.kind === 'gone') return '“' + d.field + '” stopped arriving' + where + '.' + used;
    if (d.kind === 'type') return '“' + d.field + '” changed from ' + d.from + ' to ' + d.to + where + '.' + used;
    return 'A new field, “' + d.field + '”, started arriving' + where + '.';
  };
  PA.driftFix = function (d) {
    if (d.kind === 'renamed') return { label: 'Map it to “' + d.to + '”', act: { type: 'connection/driftResolve', payload: { id: d.id, decision: 'map', to: d.to } } };
    if (d.kind === 'gone') return { label: 'Ignore it', act: { type: 'connection/driftResolve', payload: { id: d.id, decision: 'ignore' } } };
    return { label: 'Accept the change', act: { type: 'connection/driftResolve', payload: { id: d.id, decision: 'accept' } } };
  };
  function dataHelp(w) {
    var open = PA.driftOpen(w);
    if (!open.length) return { text: 'Every connected source is sending the fields it did before. Nothing needs a decision.', steps: ['Compared each source with its accepted fields'], parts: [] };
    return { text: plural(open.length, 'field has', 'fields have') + ' changed at the source. ' + PA.driftWords(open[0]), steps: ['Compared each source with its accepted fields', 'Matched renamed fields by name and count'],
      parts: [{ type: 'options', title: PA.driftWords(open[0]), why: 'Accepted fields are the baseline; a change stays open until you decide, and nothing downstream changes before that.', undo: 'You can reopen it from the source.', options: [assign({ primary: true }, PA.driftFix(open[0]))].concat(open[0].kind === 'renamed' ? [{ label: 'Ignore it', act: { type: 'connection/driftResolve', payload: { id: open[0].id, decision: 'ignore' } } }] : []) }] };
  }

  /* ======================= forms: where people leave ======================= */
  PA.formLead = function (w, formId) {
    var FM = MC.forms, f = FM && FM.form(w, formId); if (!f) return null;
    var a = FM.analytics(w, formId, 30), fields = (a.fields || []).filter(function (x) { return x.reached >= 30; }), top = fields.slice().sort(function (x, y) { return (y.leaveRate || 0) - (x.leaveRate || 0); })[0];
    if (!top || (top.leaveRate || 0) < 0.15) return { form: f, a: a, top: null };
    var patch = FM.shortenPatch(f, top.field), idx = f.fields.map(function (x) { return x.id; }).indexOf(top.field);
    var move = !patch && idx >= 0 && idx < f.fields.length - 1;   // a required question cannot be cut; ask it last instead
    return { form: f, a: a, top: top, patch: patch, kind: patch ? 'cut' : (move ? 'move' : null), idx: idx };
  };
  PA.formPlan = function (w, lead) {
    var X = MC.experiments, base = lead.a.views ? lead.a.submits / lead.a.views : null, perDay = lead.a.views / Math.max(1, (lead.a.to - lead.a.from + 1));
    var pw = X && X.power && base ? X.power({ baseline: base, mde: 0.15, arms: 2, dailySends: perDay }) : null;
    return { baseline: base, perDay: perDay, power: pw && pw.ok ? pw : null };
  };
  function formDropoff(w, ctx) {
    var o = ctx.object, lead = o && PA.formLead(w, o.id);
    if (!lead) return { text: 'That form is gone.', steps: [], parts: [] };
    if (!lead.top) return { text: 'No question loses more than 15% of the people who reach it, so nothing needs cutting. I keep watching.', steps: ['Read per-question drop-off for the last 30 days'], parts: [] };
    var t = lead.top, leave = Math.round((t.leaveRate || 0) * 100);
    if (!lead.kind) return { text: leave + '% of people who reach “' + t.label + '” leave there, but it is required, so I would not cut it.', steps: ['Read per-question drop-off'], parts: [] };
    var verb = lead.kind === 'cut' ? 'take “' + t.label + '” out' : 'ask “' + t.label + '” last';
    return { text: leave + '% of the ' + num(t.reached) + ' people who reach “' + t.label + '” leave there. I suggest we ' + verb + ' and run it as a test against the current form.',
      steps: ['Read per-question drop-off for the last 30 days', 'Found the question people leave most', 'Checked that it can be ' + (lead.kind === 'cut' ? 'cut' : 'moved') + ' (not required)'], parts: [{ type: 'ftest', formId: lead.form.id, fieldId: t.field, kind: lead.kind, to: lead.kind === 'move' ? lead.form.fields.length - 1 : undefined }] };
  }

  /* ======================= what each agent says first, and what the page tells it ======================= */
  function replies(list) { return { type: 'options', options: list.map(function (x) { return { label: x, reply: x }; }) }; }
  PA.intro = {
    audiences: function () { return { text: 'Tell me who you want, one condition at a time. I count them as we go and show how they overlap with the audiences you have.', steps: ['Looked at your customers and audiences'], parts: [replies(['Customers who ordered in the last 30 days', 'Who haven’t ordered in 90 days', 'Hiking fans in OR'])] }; },
    journey: function (w, c) {
      var idx = c ? personFor(w, c, 'Sam') : 0, p = MC.whatif && MC.whatif.personFrom ? MC.whatif.personFrom(w, idx) : null, nm = p && p.name ? p.name : 'Sam';
      return { text: 'I can walk a real customer through ' + (c ? '“' + c.name + '”' : 'this journey') + ' and flag dead ends, double sends and too many messages before you publish.', steps: ['Read the journey and its audience'], parts: [replies(['Walk me through ' + nm, 'Three subject lines for this'])] };
    },
    analytics: function () { return { text: 'Ask me why a number moved, or what to change this week. I answer with the charts behind it.', steps: ['Looked at the last 30 days'], parts: [replies(['Why did revenue move?', 'What should I change this week?'])] }; },
    reports: function () { return { text: 'Describe a report in a sentence and I build it from live data, or ask me why a number moved.', steps: ['Looked at your saved reports'], parts: [replies(['Build me a report on email click rate by campaign', 'Why did Tuesday drop?', 'What reports do I have?'])] }; },
    data: function (w) { var n = PA.driftOpen(w).length; return { text: n ? plural(n, 'field has', 'fields have') + ' changed at a source. Ask me what that means.' : 'Ask me whether anything changed at your sources, or what a field is used by.', steps: ['Compared each source with its accepted fields'], parts: [replies([n ? 'What changed at my sources?' : 'Has anything changed at my sources?', 'Add returns to the model', 'Where does lifetime spend come from?'])] }; },
    campaign: function (w, id) { var c = w.campaigns && w.campaigns.byId[id]; return { text: 'I can say how ' + (c ? '“' + cap(c.name, 50) + '”' : 'this campaign') + ' is doing, write subject lines for it, or explain why a number moved.', steps: ['Read the campaign'], parts: [replies(['How is this campaign doing?', 'Three subject lines for this', 'Why did Tuesday drop?'])] }; },
    content: function () { return { text: 'Ask me what is in your library, for words for a message, or to plan a campaign or find an audience.', steps: ['Looked at your library'], parts: [replies(['What is in my library?', 'Three subject lines for this', 'Plan a gift guide for Dec 10', 'Find trail runners who haven’t ordered'])] }; },
    landing: function (w, id) { var pg = MC.landing && MC.landing.pages(w).filter(function (p) { return p.id === id; })[0]; return { text: 'I can tell you whether ' + (pg ? '“' + cap(pg.title, 50) + '”' : 'this page') + ' is ready to publish, or write headlines for it.', steps: ['Read the page'], parts: [replies(['Is this page ready to publish?', 'Three headlines for this page'])] }; },
    site: function (w, id) { var s = MC.sites && MC.sites.site(w, id); return { text: 'I can say how ' + (s ? '“' + cap(s.name, 50) + '”' : 'this site') + ' is doing and whether it is ready to publish, or write headlines for a page.', steps: ['Read the site'], parts: [replies(['How is this site doing?', 'Three headlines for this page'])] }; },
    forms: function (w, formId) {
      var lead = PA.formLead(w, formId);
      return { text: lead && lead.top ? Math.round((lead.top.leaveRate || 0) * 100) + '% of the people who reach “' + lead.top.label + '” leave there.' : 'I watch where people leave this form and say when a question is costing you submissions.', steps: ['Read per-question drop-off'], parts: [replies(['Where do people leave this form?', 'Check the consent wording', 'Make this form shorter'])] };
    }
  };
  // The audience's working rule travels with each message as JSON, taken from the newest segment answer in the thread.
  PA.fieldsFrom = {
    audiences: function (th) {
      var rule = null;
      if (th) th.turns.forEach(function (t) { ((t.result && t.result.parts) || []).forEach(function (p) { if (p.type === 'segment') rule = p.rule; }); });
      return rule ? { rule: JSON.stringify(rule) } : null;
    }
  };

  /* ======================= register the skills ======================= */
  function inCtx(ctx, route, part) { return !!ctx && ctx.route === route && ctx.part === part; }
  // The MC.ask skill contract: run() answers { kind: 'answer'|'draft'|'question', text, ... }; these also carry steps and parts, which MC.threads draws.
  function reg(roleId, def) {
    var run = def.run;
    def.run = function (w, ctx) {
      var r = run(w, ctx || {});
      if (!isObj(r)) return { kind: 'answer', text: 'I could not work that out.' };
      var hasQ = (r.parts || []).some(function (p) { return p.type === 'options' && p.options && p.options.every(function (o) { return o.reply; }); });
      return assign({ kind: hasQ ? 'question' : 'answer' }, r, { text: str(r.text).length > 5 ? r.text : (str(r.text) + ' Ask me again with more detail.') });
    };
    if (A && A.skill) A.skill(roleId, def);
  }
  reg('audience', { id: 'seg-converse', label: 'Build an audience by talking', match: function (t, ctx) { return inCtx(ctx, 'audiences', 'draft') ? (has(t, /\b(who|people|customers?|buyers?|shoppers?|subscribers?|members?|bought|buy|ordered|order|purchased|spent|spend|lapsed|lives?|living|in the last|signed up|joined|opened|clicked|vip|loyal|haven'?t|hasn'?t|never|audience|segment|group|can receive|opted|consent|sms|email|push|excluding|except|without|and not|plus|also|only|more than|less than|over|under|at least)\b/) ? 1 : 0.35) : 0; }, run: function (w, ctx) { return segConverse(w, ctx); } });
  // One agent channel: these page agents answer their own topic first and step aside for the older on-request skills (copy, architect, forms) when the ask is about something else.
  reg('lifecycle', { id: 'journey-walk', label: 'Walk a customer through this journey', match: function (t, ctx) { return inCtx(ctx, 'campaigns', 'journey') ? (has(t, /\b(walk|through|dead end|collision|double|too many|journey|flag|publish|path)\b/) ? 1 : 0.35) : 0; }, run: function (w, ctx) { return journeyWalk(w, ctx); } });
  reg('analyst', { id: 'chart-why', label: 'Why did this move?', match: function (t, ctx) { return inCtx(ctx, 'analytics', 'chart') ? (has(t, /\b(this week|next week|what should|what change|one change|improve)\b/) && !has(t, /\bwhy\b/) ? 0.9 : (has(t, /\b(last week|this week|last month|this month|yesterday|today|on (mon|tues|wednes|thurs|fri|satur|sun)day|orders?|sessions?|clicks?|sign.?ups?|opens?|unsubscribes?)\b/) ? 0.4 : (has(t, /\b(why|moved?|rose|rise|drop(ped)?|fell|fall|spike|dip|jump(ed)?|changed?|up|down|revenue|sales|chart|explain|happened|trend)\b/) ? 1 : 0))) : 0; },
    run: function (w, ctx) { return has(ctx.text, /\b(this week|next week|what should|what change|one change|improve)\b/) ? weeklyChange(w) : chartWhy(w, ctx); } });
  reg('steward', { id: 'data-help', label: 'Explain a changed field', match: function (t, ctx) { return inCtx(ctx, 'data', 'data') ? (has(t, /\b(add|track|tracking|we also sell|connect|import|load|computed|calculated|trait|lineage|where does|where do|what breaks|break|remove|delete)\b/) ? 0.35 : (has(t, /\b(field|fields|column|changed?|renamed?|schema|source|sources|data|sync|missing|broke|broken|wrong|what changed|explain|order_total|total)\b/) ? 1 : 0)) : 0; }, run: function (w) { return dataHelp(w); } });
  reg('designer', { id: 'form-dropoff', label: 'Where people leave this form', match: function (t, ctx) { return inCtx(ctx, 'content', 'form') ? (has(t, /\b(leave|leaving|left|drop|where|lose|losing|abandon|question)\b/) ? 1 : 0.35) : 0; }, run: function (w, ctx) { return formDropoff(w, ctx); } });

  // The pages that used to carry an Ask button: each answers its own topic first (1) and steps aside (0.35) for the older on-request skills (copy, analyst, planner, audience).
  function pageLink(label, route, focus) { return { type: 'link', label: label, route: route, focus: focus }; }
  function money0(n) { return MC.fmt && MC.fmt.money ? MC.fmt.money(n, { compact: Math.abs(n) >= 10000 }) : '$' + num(n); }
  function campaignHelp(w, ctx) {
    var o = ctx.object, c = o && w.campaigns && w.campaigns.byId[o.id];
    if (!c) return { text: 'That campaign is gone.', steps: [], parts: [] };
    var st = null; try { st = MC.select.campaignStats(w, c.id); } catch (e) { st = null; }
    var WORD = { live: 'live', paused: 'paused', scheduled: 'scheduled', draft: 'a draft', completed: 'finished' }, nm = '“' + cap(c.name, 50) + '”', text;
    if (c.status === 'draft') text = nm + ' is a draft and has not sent anything. Continue planning, then schedule it.';
    else if (c.status === 'scheduled') text = nm + ' is scheduled and has not sent anything yet.';
    else if (st && st.sends > 0) text = nm + ' is ' + WORD[c.status] + ': ' + num(st.sends) + ' sent, ' + plural(st.conv, 'order') + ', ' + money0(st.revenue) + ' in revenue.';
    else text = nm + ' is ' + (WORD[c.status] || c.status) + ' and has no sends to report yet.';
    return { text: text, steps: ['Read the campaign', 'Added up its sends, orders and revenue'], parts: (st && st.sends > 0 ? [pageLink('See every send', 'campaigns', { mode: 'detail', id: c.id, tab: 'activity' })] : []).concat([replies(['Three subject lines for this', 'Why did Tuesday drop?'])]) };
  }
  reg('planner', { id: 'campaign-help', label: 'How is this campaign doing?', match: function (t, ctx) { return inCtx(ctx, 'campaigns', 'campaign') ? (has(t, /\b(doing|going|status|how is|how's|results?|performing|ready|summary|where)\b/) ? 1 : 0.35) : 0; }, run: campaignHelp });
  function reportsHelp(w) {
    var L = MC.reports && MC.reports.reports ? MC.reports.reports(w) : [], n = L.length;
    return { text: n ? 'You have ' + plural(n, 'saved report') + ': ' + L.slice(0, 3).map(function (r) { return '“' + cap(r.name || 'Untitled', 40) + '”'; }).join(', ') + (n > 3 ? ' and more' : '') + '. Describe a new one and I build it.' : 'No saved reports yet. Describe one, for example “email click rate by campaign”, and I build it.', steps: ['Looked at your saved reports'], parts: [replies(['Build me a report on email click rate by campaign'])] };
  }
  reg('analyst', { id: 'reports-help', label: 'What reports do I have?', match: function (t, ctx) { return inCtx(ctx, 'analytics', 'report') ? (has(t, /\b(what|which|saved|have|list|my reports)\b/) && !has(t, /\b(build|make|create)\b/) ? 1 : 0.35) : 0; }, run: reportsHelp });
  function contentHelp(w) {
    var sm = MC.library && MC.library.summary ? MC.library.summary(w) : null, n = sm ? sm.ship : 0;   /* Round 6: the same count the Content page shows */
    return { text: n ? 'In your library: ' + sm.text.replace(/\.$/, '') + '. Ask me for words, a campaign plan or an audience.' : 'Your library is empty. Press New to make a message, a design or a page, or ask me for words.',
      steps: ['Counted your messages', 'Checked what is in review'], parts: [replies(['Three subject lines for this', 'Plan a gift guide for Dec 10'])] };
  }
  reg('copy', { id: 'content-help', label: 'What is in my library?', match: function (t, ctx) { return inCtx(ctx, 'content', 'library') ? (has(t, /\b(library|messages?|in review|what do i have|what is in|what's in|drafts?)\b/) ? 1 : 0.35) : 0; }, run: contentHelp });
  function landingHelp(w, ctx) {
    var o = ctx.object, L = MC.landing, pg = o && L ? L.pages(w).filter(function (p) { return p.id === o.id; })[0] : null;
    if (!pg) return { text: 'That page is gone.', steps: [], parts: [] };
    var live = L.isPublished(pg), ch = L.changedSincePublish(pg), nm = '“' + cap(pg.title, 50) + '”';
    return { text: live ? (ch ? nm + ' is live, and your edits are not published yet. Publish to put them on the public page.' : nm + ' is published and matches what you see.') : nm + ' is a draft with ' + plural((pg.blocks || []).length, 'section') + '. Publish when you are happy with it.',
      steps: ['Read the page', 'Compared it with what is published'], parts: [replies(['Three headlines for this page'])] };
  }
  reg('designer', { id: 'landing-help', label: 'Is this page ready to publish?', match: function (t, ctx) { return inCtx(ctx, 'content', 'landing') ? (has(t, /\b(ready|publish|live|status|changed|draft)\b/) ? 1 : 0.35) : 0; }, run: landingHelp });
  function siteHelp(w, ctx) {
    var o = ctx.object, S = MC.sites, site = o && S ? S.site(w, o.id) : null;
    if (!site) return { text: 'That site is gone.', steps: [], parts: [] };
    return { text: S.summary(w, site).text, steps: ['Read the site', 'Ran the publish checks'], parts: [replies(['Three headlines for this page'])] };
  }
  reg('designer', { id: 'site-help', label: 'How is this site doing?', match: function (t, ctx) { return inCtx(ctx, 'content', 'site') ? (has(t, /\b(doing|going|ready|publish|live|visits|status|how is|how's)\b/) ? 1 : 0.35) : 0; }, run: siteHelp });

  /* ======================= forms: the test (logged) ======================= */
  function fsl(w) { return w.formTests && Array.isArray(w.formTests.items) ? w.formTests : { seq: 0, items: [] }; }
  PA.formTests = function (w, formId) { return fsl(w).items.filter(function (x) { return !formId || x.formId === formId; }); };
  if (C && C.define) {
    C.define('formtest/start', {
      by: ['user', 'agent:*'], label: 'Test a change to a form', entity: function () { return undefined; },
      validate: function (w, p) {
        if (!isObj(p) || !MC.forms) return 'Say which form.';
        var f = MC.forms.form(w, p.formId); if (!f) return 'That form no longer exists.';
        if (['cut', 'move'].indexOf(p.kind) < 0) return 'A test cuts or moves one question.';
        var fl = f.fields.filter(function (x) { return x.id === p.fieldId; })[0]; if (!fl) return 'That question is not on the form.';
        if (p.kind === 'cut' && (fl.required || fl.type === 'email')) return 'A required question cannot be cut.';
        if (PA.formTests(w, p.formId).some(function (x) { return x.status === 'running'; })) return 'This form already has a test running.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var f = MC.forms.form(w, p.formId), fl = f.fields.filter(function (x) { return x.id === p.fieldId; })[0], a = MC.forms.analytics(w, p.formId, 30), plan = PA.formPlan(w, { a: a });
        var s = fsl(w), seq = s.seq + 1, patch = null;
        if (p.kind === 'cut') patch = MC.forms.shortenPatch(f, p.fieldId);
        else { var fields = f.fields.filter(function (x) { return x.id !== p.fieldId; }); fields.splice(Math.min(fields.length, typeof p.to === 'number' ? p.to : fields.length), 0, fl); patch = { fields: fields }; }
        var item = { id: 'ft-' + seq, formId: p.formId, kind: p.kind, fieldId: p.fieldId, label: fl.label, startTick: ctx.tick, status: 'running', formVer: f.ver || 1, patch: patch ? JSON.parse(JSON.stringify(patch)) : null,
          baseline: { views: a.views, submits: a.submits, conversion: a.conversion, leaveRate: (a.fields.filter(function (x) { return x.field === p.fieldId; })[0] || {}).leaveRate || null },
          need: plan.power ? { perArm: plan.power.perArm, days: plan.power.days } : null };
        w.formTests = { seq: seq, items: s.items.concat([item]).slice(-30) };
        ctx.created.push(item.id);
      },
      inverse: function () { return [{ type: 'formtest/stop', payload: { id: '$created:0' } }]; },
      describe: function (w, p) { return 'You started a test on the form “' + (MC.forms && MC.forms.form(w, p && p.formId) ? MC.forms.form(w, p.formId).name : '') + '”'; }
    });
    C.define('formtest/stop', {
      by: ['user'], label: 'Stop a form test', entity: function () { return undefined; },
      validate: function (w, p) { return isObj(p) && fsl(w).items.some(function (x) { return x.id === p.id && x.status === 'running'; }) ? null : 'That test is not running.'; },
      reduce: function (w, p, ctx) { var s = fsl(w); w.formTests = { seq: s.seq, items: s.items.map(function (x) { return x.id === p.id ? assign({}, x, { status: 'stopped', endTick: ctx.tick }) : x; }) }; },
      inverse: function () { return []; },
      describe: function () { return 'You stopped a form test'; }
    });
    if (C.UNDO_TABLE) { C.UNDO_TABLE['formtest/start'] = ['create', 'stops the test']; C.UNDO_TABLE['formtest/stop'] = ['setting', 'only ends a test']; }
  }

  /* ======================= coach mode (G9) ======================= */
  var K = MC.coach = MC.coach || {};
  K.FADE_AFTER = 5;
  var COACH = {
    edit: { why: 'A small change you can keep or drop is the safest way to improve copy: nothing is saved until you decide.', how: [{ text: 'Click the part of the message you want to change.' }, { text: 'Type your own wording, or ask for “shorter” in the pane.' }, { text: 'Save when it reads right; Undo is one click away.' }] },
    audience: { why: 'A rule you can read back in plain words stays right as customers change, and the count tells you if it is too narrow.', how: [{ text: 'Open the Builder and add a condition.', route: 'audiences', focus: { tab: 'builder' } }, { text: 'Watch the count change as you add or remove conditions.' }, { text: 'Save the audience when the count looks right.' }] },
    journey: { why: 'Walking one real person through catches dead ends and double sends before customers feel them.', how: [{ text: 'Open the journey and pick a step to see what it does.' }, { text: 'Use the Test with a person panel to walk someone through it.' }, { text: 'Fix any flagged step, then publish.' }] },
    chart: { why: 'A point outside the expected range is worth a look; the list of what changed that day shows the likely cause.', how: [{ text: 'Open Results and find the marked point on the chart.', route: 'analytics', focus: { tab: 'overview' } }, { text: 'Open Why did this move for that day.', route: 'analytics', focus: { tab: 'why' } }, { text: 'Compare the campaigns and channels it lists.' }] },
    data: { why: 'Deciding what a changed field means once keeps every report and audience reading the right column.', how: [{ text: 'Open Data and go to Sources.', route: 'data', focus: { tab: 'sources' } }, { text: 'Pick the source with a changed field.' }, { text: 'Choose Map, Ignore or Accept.' }] },
    form: { why: 'Every extra question loses people; testing the cut tells you if it is worth it without guessing.', how: [{ text: 'Open the form and go to Results.', route: 'content', focus: { tab: 'forms' } }, { text: 'Read “Where people leave”.' }, { text: 'Remove the question in Build, then publish.' }] }
  };
  K.kinds = Object.keys(COACH);
  function cslice(w) { return (w && w.coach && isObj(w.coach)) ? w.coach : {}; }
  K.enabled = function (w) { return cslice(w || (MC.store && MC.store.getState())).on !== false; };
  K.faded = function (w, kind) { return !!(cslice(w).faded || {})[kind]; };
  // accepted suggestions of a kind: agent turns that carry a coach part of that kind and where you kept, applied or picked something
  K.accepted = function (w, kind) {
    var n = 0, th = (w && w.threads && Array.isArray(w.threads.items)) ? w.threads.items : [];
    th.forEach(function (t) { (t.turns || []).forEach(function (turn) {
      var parts = (turn.result && turn.result.parts) || [];
      if (!parts.some(function (p) { return p.type === 'coach' && p.kind === kind; })) return;
      var r = turn.resolved || {}; if (Object.keys(r).some(function (k) { return r[k] === 'kept' || r[k] === 'applied' || r[k] === 'picked'; })) n++;
    }); });
    return n;
  };
  K.shows = function (w, kind) { return K.enabled(w) && !K.faded(w, kind) && K.accepted(w, kind) < K.FADE_AFTER; };
  K.kindOf = function (res) {
    var ps = (res && res.parts) || [];
    for (var i = 0; i < ps.length; i++) {
      var t = ps[i].type;
      if (t === 'segment') return 'audience'; if (t === 'walk') return 'journey'; if (t === 'story') return 'chart'; if (t === 'ftest') return 'form';
      if (t === 'options' && ps[i].options && ps[i].options.some(function (o) { return o.act && o.act.type === 'connection/driftResolve'; })) return 'data';
      if (t === 'diff' && ps[i].items && ps[i].items.some(function (it) { return it.field; })) return 'edit';
    }
    return null;
  };
  K.decorate = function (w, roleId, res) {
    if (!isObj(res) || !Array.isArray(res.parts) || res.parts.some(function (p) { return p.type === 'coach'; })) return res;
    var kind = K.kindOf(res); if (!kind || !COACH[kind]) return res;
    return assign({}, res, { parts: res.parts.concat([{ type: 'coach', kind: kind, why: COACH[kind].why, how: COACH[kind].how }]) });
  };
  if (C && C.define) {
    C.define('coach/set', {
      by: ['user'], label: 'Turn coach tips on or off', entity: function () { return undefined; },
      validate: function (w, p) { return isObj(p) && typeof p.on === 'boolean' ? null : 'Say on or off.'; },
      reduce: function (w, p) { w.coach = assign({}, cslice(w), { on: p.on }); },
      inverse: function (w, p) { return [{ type: 'coach/set', payload: { on: K.enabled(w) } }]; },
      describe: function (w, p) { return 'You turned coach tips ' + (p && p.on ? 'on' : 'off'); }
    });
    C.define('coach/fade', {
      by: ['user'], label: 'Stop explaining one kind of suggestion', entity: function () { return undefined; },
      validate: function (w, p) { return isObj(p) && K.kinds.indexOf(p.kind) >= 0 ? null : 'Unknown kind.'; },
      reduce: function (w, p, ctx) { var c = cslice(w), f = assign({}, c.faded); f[p.kind] = ctx.tick; w.coach = assign({}, c, { faded: f }); },
      inverse: function () { return []; },
      describe: function (w, p) { return 'Coach tips stopped for ' + (p && p.kind) + ' suggestions after you accepted five'; }
    });
    if (C.UNDO_TABLE) { C.UNDO_TABLE['coach/set'] = ['setting', 'puts the tips back']; C.UNDO_TABLE['coach/fade'] = ['setting', 'only records that tips stopped']; }
  }
  // threads.js reaches this through MC.learn.decorate
  var prevDecorate = MC.learn && MC.learn.decorate;
  if (MC.learn) MC.learn.decorate = function (w, roleId, res) { var r = prevDecorate ? prevDecorate(w, roleId, res) : res; return K.decorate(w, roleId, r); };

  /* ======================= uninvited moments for the page agents (budgeted: MC.moments allows three a session) =======================
     Each is fired by its page when it opens (or, for audiences, when the rule you are building is small), says WHY NOW, and speaks in the same thread
     the page's quiet entry opens (the thread key is route|object|part, so the info below must match the page's PageAgent). Pure functions of the world. */
  PA.info = {
    audiences: function () { return { route: 'audiences', object: null, part: 'draft', label: 'your audiences', roleId: 'audience', builder: null }; },
    results: function () { return { route: 'analytics', object: null, part: 'chart', label: 'your results', roleId: 'analyst', builder: null }; },
    data: function () { return { route: 'data', object: null, part: 'data', label: 'your data', roleId: 'steward', builder: null }; },
    form: function (f) { return { route: 'content', object: { kind: 'form', id: f.id }, part: 'form', label: 'the form “' + f.name + '”', roleId: 'designer', builder: null }; },
    journey: function (c) { return { route: 'campaigns', object: { kind: 'campaign', id: c.id }, part: 'journey', label: 'the journey “' + c.name + '”', roleId: 'lifecycle', builder: null }; }
  };
  var MM = MC.moments;
  if (MM && MM.define) {
    var nothing = { ok: true, shown: false, reason: 'nothing' };
    function say(id, info, dedupe, why, result) { return MM.nudge({ id: id, dedupe: dedupe, info: info, roleId: info.roleId, why: why, result: result }); }
    // audiences: the rule you are building matches few people -> a wider cut (the segment part draws the lookalike and predictive options with their reasons)
    MM.define('page-audiences', function (info, args) {
      var w = world0(), S = MC.segments, rule = isObj(args.rule) ? args.rule : null;
      if (!w || !S || !rule || !Array.isArray(rule.items) || !rule.items.length || S.validate(rule).length) return nothing;
      var n = w.profiles ? w.profiles.n : 0, cnt = countOf(w, rule);
      if (cnt < 1 || cnt >= Math.max(100, Math.round(n * 0.015))) return nothing;
      return say('page-audiences', PA.info.audiences(), 'aud:' + JSON.stringify(rule), 'The audience you are building matches only ' + num(cnt) + ' people, so a campaign to it would barely register.',
        { text: 'Only ' + plural(cnt, 'person matches', 'people match') + ' this rule today. I checked what could widen it.', steps: ['Counted who matches today', 'Compared the count with your list (' + num(n) + (n === 1 ? ' person)' : ' people)'), 'Looked for a lookalike and a predictive cut'], parts: [{ type: 'segment', rule: rule, name: '' }] });
    });
    // journeys: opening one that has a dead end or lands two messages on a person in a day -> the fix, one click
    MM.define('page-journey', function (info, args) {
      var w = world0(), c = w && w.campaigns && w.campaigns.byId[args.campaignId], steps = (MC.walkthrough && MC.walkthrough.steps(args.campaignId)) || (c && c.journey && c.journey.steps) || [];
      if (!c || !steps.length || !MC.whatif) return nothing;
      var idx = personFor(w, c, 'Sam'), p = MC.whatif.personFrom(w, idx), nm = p && p.name ? p.name : 'Sam', fin = PA.journeyFindings(w, c, steps, idx);
      var blocks = fin.guard.filter(function (g) { return g.severity === 'block'; }), coll = fin.collisions;
      if (!blocks.length && !fin.dead && !coll.length) return nothing;
      var line = coll.length ? nm + ' would get ' + coll[0].count + ' messages on ' + coll[0].label + '.' : (blocks.length ? plural(blocks.length, 'step leads', 'steps lead') + ' nowhere.' : 'A path in this journey leads nowhere.');
      var parts = [replies(['Walk me through ' + nm, 'Three subject lines for this'])];
      if (fin.fixes.length) parts.push({ type: 'options', title: 'Fix it before you publish', why: coll.length ? 'Too many in a day is the quickest way to lose someone.' : '', undo: 'Each fix can be undone from the toast.', options: fin.fixes.slice(0, 3).map(function (fx, i) { return { label: fx.label, primary: i === 0, act: fx.act }; }) });
      return say('page-journey', PA.info.journey(c), 'jny:' + c.id + ':' + (coll[0] ? coll[0].day + ':' + coll[0].count : 'dead') + ':' + blocks.length, 'You opened “' + cap(c.name, 50) + '” and I walked ' + nm + ' through it first.',
        { text: line + (coll.length ? ' ' + (fin.fixes.length ? 'One click fixes it.' : '') : ''), steps: ['Picked ' + nm + ' from the audience', 'Walked the journey with the real send rules', 'Checked every path for dead ends', 'Checked the next 14 days for collisions'], parts: parts });
    });
    // results: a point on the chart broke from its expected range -> the cause in one line and Why?
    MM.define('page-results', function (info, args) {
      var w = world0(), X = MC.explore, m = (args && args.metric) || 'revenue';
      if (!w || !X || !X.band || !X.metric || !X.metric(m)) return nothing;
      var b = null; try { b = X.band(w, { metric: m }); } catch (e) { return nothing; }
      if (!b || !b.ok || b.learning) return nothing;
      var hit = (b.points || []).filter(function (q) { return !q.learning && q.out && !q.expectedEvent; }).sort(function (a, c) { return Math.abs(c.z) - Math.abs(a.z); })[0];
      if (!hit) return nothing;
      var why = null; try { why = X.why(w, { metric: m, day: hit.day }); } catch (e2) { why = null; }
      var ready = why && why.ok && why.ready !== false && why.headline, day = dayName(hit.day);
      return say('page-results', PA.info.results(), 'res:' + m + ':' + hit.day, 'One day on this chart broke from its expected range, and you have not looked at why.',
        { text: ready ? why.headline : b.label + ' on ' + day + ' was ' + X.formatValue(m, hit.value) + ', ' + (hit.dir === 'up' ? 'above' : 'below') + ' the usual range.', steps: ['Compared each day with its expected range', 'Found ' + day + ' furthest outside it', 'Split the change by campaign, channel and audience'], parts: [{ type: 'options', options: [{ label: 'Why?', primary: true, reply: 'Why was ' + b.label.toLowerCase() + ' ' + (hit.dir === 'up' ? 'above' : 'below') + ' expected on ' + day + '?' }] }] });
    });
    // data: a source changed a field it was sending -> what it means and the one-click fix
    MM.define('page-data', function () {
      var w = world0(), open = w ? PA.driftOpen(w) : [];
      if (!open.length) return nothing;
      var d = open[0];
      return say('page-data', PA.info.data(), 'drift:' + d.id, 'A source changed a field after you last connected it, and reports read that field.',
        { text: PA.driftWords(d), steps: ['Compared each source with its accepted fields', 'Found what reads the changed field'], parts: [{ type: 'options', title: PA.driftWords(d), why: 'Nothing downstream changes before you decide.', undo: 'You can reopen it from the source.', options: [assign({ primary: true }, PA.driftFix(d))].concat(d.kind === 'renamed' ? [{ label: 'Ignore it', act: { type: 'connection/driftResolve', payload: { id: d.id, decision: 'ignore' } } }] : []) }] });
    });
    // forms: one question loses the most people -> say which, and offer the test (the reply builds the proposal with its numbers)
    MM.define('page-forms', function (info, args) {
      var w = world0(), lead = w ? PA.formLead(w, args.formId) : null;
      if (!lead || !lead.top || !lead.kind) return nothing;
      var t = lead.top, leave = Math.round((t.leaveRate || 0) * 100);
      return say('page-forms', PA.info.form(lead.form), 'form:' + lead.form.id + ':' + t.field, 'This form has been live for a while, and one question is costing you submissions.',
        { text: leave + '% of the ' + num(t.reached) + ' people who reach “' + t.label + '” leave there; no other question loses as many.', steps: ['Read per-question drop-off for the last 30 days', 'Found the question people leave most'], parts: [{ type: 'options', options: [{ label: lead.kind === 'cut' ? 'Test taking it out' : 'Test asking it last', primary: true, reply: 'Where do people leave this form?' }, { label: 'Check the consent wording', reply: 'Check the consent wording' }, { label: 'Make this form shorter', reply: 'Make this form shorter' }] }] });
    });
  }
  function world0() { try { return MC.store.getState(); } catch (e) { return null; } }

  /* ======================= Claude-first wording (Haiku writes the turn text from the same facts) =======================
     The rules turn is spoken first (logged, shown at once). When Claude is connected, PA.polish asks Haiku to say it in the agent's own voice from the
     same facts, and the answer replaces the text only if every number matches (PA.wordingOk): nothing invented, nothing dropped, no banned word, no
     exclamation mark. Accepted text is logged as thread/result {brain:'claude'}; a request is never logged, so replay never calls the API. A turn
     you have already acted on (a button pressed) is left alone, and so is a turn that Claude or you already changed. */
  PA.numbersIn = function (s) { return (str(s).match(/\d[\d,]*(?:\.\d+)?/g) || []).map(function (x) { return x.replace(/,/g, '').replace(/\.0+$/, ''); }); };
  PA.WORDING_MAX = 360;
  // -> { ok, reason }. rules: the rules text; say: what Claude wrote; facts: extra sentences the numbers may come from.
  PA.wordingOk = function (rules, say, facts) {
    var t = str(say).trim();
    if (t.length < 12) return { ok: false, reason: 'empty' };
    if (t.length > PA.WORDING_MAX) return { ok: false, reason: 'long' };
    if (/[\r\n*#`]/.test(t) || /!/.test(t) || /[\u2600-\u27BF\uD83C-\uDBFF]/.test(t)) return { ok: false, reason: 'style' };
    var allowed = {}, want = PA.numbersIn(rules), got = PA.numbersIn(t);
    PA.numbersIn(str(rules) + ' ' + (Array.isArray(facts) ? facts.join(' ') : str(facts))).forEach(function (n) { allowed[n] = 1; });
    for (var i = 0; i < got.length; i++) if (!allowed[got[i]]) return { ok: false, reason: 'invented ' + got[i] };
    for (var j = 0; j < want.length; j++) if (got.indexOf(want[j]) < 0) return { ok: false, reason: 'dropped ' + want[j] };
    return { ok: true, reason: '' };
  };
  var polishing = {};
  var SAY = { type: 'object', additionalProperties: false, required: ['say'], properties: { say: { type: 'string' } } };
  // polish(threadId, turnId, {facts?: [sentence], model?}) -> Promise<{ok, reason?}>. Never rejects.
  PA.polish = function (threadId, turnId, opt) {
    opt = opt || {};
    var w = world0(), th = T && w ? T.get(w, threadId) : null, turn = th && th.turns.filter(function (x) { return x.id === turnId; })[0], key = threadId + ':' + turnId;
    if (!turn || turn.by !== 'agent' || turn.brain !== 'rules' || polishing[key] || !T.claudeOn() || !MC.ai.context || !MC.ai.context.forTask) return Promise.resolve({ ok: false, reason: 'rules' });
    var facts = (opt.facts || []).filter(Boolean), role = A && A.roleName ? A.roleName(turn.roleId) : T.shortRole(turn.roleId), built;
    try {
      built = MC.ai.context.forTask(w, 'You are the ' + role + ' on a marketing team, speaking to the marketer in a conversation about their work. Say the line below again in your own plain words, in at most two short sentences, in the first person. Keep every number, name and date exactly as given and add none. Say only what the facts say; promise nothing else. No exclamation marks, no emoji, no markdown. Line: ' + turn.text + (facts.length ? ' More facts you may use: ' + facts.join(' ') : ''),
        { facts: { body: turn.text + (facts.length ? ' ' + facts.join(' ') : '') } }, turn.text);
    } catch (e) { report(e); return Promise.resolve({ ok: false, reason: 'context' }); }
    polishing[key] = true;
    var model = opt.model || (MC.ai.MODEL || 'claude-haiku-5-5');
    return Promise.resolve(MC.ai.call({ system: built.system, user: built.user, schema: SAY, kind: 'task', name: 'thread:wording', model: model, maxTokens: 300, timeoutMs: 20000 })).then(function (r) {
      delete polishing[key];
      var w2 = world0(), t2 = w2 && T.get(w2, threadId), x = t2 && t2.turns.filter(function (y) { return y.id === turnId; })[0], say = r && r.ok && isObj(r.data) ? str(r.data.say).trim() : '';
      var chk = say ? PA.wordingOk(turn.text, say, facts) : { ok: false, reason: 'no answer' };
      if (chk.ok && A && A._guard && !A._guard(w2, { text: say }, built.ground, x && x.roleId)) chk = { ok: false, reason: 'guard' };
      if (!chk.ok || !x || x.brain !== 'rules' || Object.keys(x.resolved || {}).length) { if (MC.ai.noteFallback) MC.ai.noteFallback(); return { ok: false, reason: chk.reason || 'changed' }; }
      var rr = MC.store.dispatch({ type: 'thread/result', payload: { id: threadId, turn: turnId, brain: 'claude', model: model, result: assign({}, x.result, { text: say, steps: (x.result.steps || []).concat(['Wrote it with Claude and checked every number against the facts']) }) } });
      if (MC.ai.noteRun) MC.ai.noteRun('task');
      return { ok: !!(rr && rr.ok), reason: rr && rr.ok ? '' : 'refused' };
    }, function () { delete polishing[key]; if (MC.ai.noteFallback) MC.ai.noteFallback(); return { ok: false, reason: 'failed' }; });
  };
  // The five page moments are spoken by MC.moments; each one's text is worded by Claude when it can be (the moments are free of the API otherwise).
  var WORDED = { 'page-audiences': 1, 'page-journey': 1, 'page-results': 1, 'page-data': 1, 'page-forms': 1 };
  if (MM && MM.subscribe) MM.subscribe(function (m) { try { if (m && WORDED[m.id] && T && T.claudeOn()) PA.polish(m.threadId, m.turnId, {}); } catch (e) { report(e); } });

  /* ======================= pause one step, or one channel's send, from the goal's thread (logged, undoable) =======================
     mission/holdStep marks one queued step as held: the engine skips it (and so everything that waits on it) until you resume it. It is not a new step
     status, so every existing view of a plan still reads it. A single send is the campaign's channel switch (campaign/setChannelPaused), which already
     exists and is undoable. Reply "pause the SMS step" or "hold the SMS send" in the goal's thread; the Lead answers with the one-click change. */
  if (C && C.define) {
    C.define('mission/holdStep', {
      by: ['user'], label: 'Pause or resume one step of a goal', entity: function () { return undefined; },
      validate: function (w, p) {
        var m = isObj(p) && w.missions && w.missions.byId[p.id]; if (!m) return 'That goal no longer exists.';
        if (m.status === 'stopped' || m.status === 'done') return 'That goal has finished.';
        var s = (m.plan || []).filter(function (x) { return x.id === p.stepId; })[0]; if (!s) return 'That step no longer exists.';
        if (typeof p.held !== 'boolean') return 'Say whether to pause or resume the step.';
        if (p.held && s.status !== 'queued' && s.status !== 'blocked') return s.status === 'working' ? 'That step is running and will finish in a moment.' : 'That step has already finished.';
        return null;
      },
      reduce: function (w, p) {
        var m = w.missions.byId[p.id], byId = assign({}, w.missions.byId);
        byId[p.id] = assign({}, m, { plan: m.plan.map(function (s) { return s.id !== p.stepId ? s : assign({}, s, p.held ? { held: true } : { held: false }); }) });
        w.missions = assign({}, w.missions, { byId: byId });
      },
      inverse: function (w, p) { return [{ type: 'mission/holdStep', payload: { id: p.id, stepId: p.stepId, held: !p.held } }]; },
      describe: function (w, p) {
        var m = isObj(p) && w.missions && w.missions.byId[p.id], s = m && (m.plan || []).filter(function (x) { return x.id === p.stepId; })[0];
        return 'You ' + (p && p.held ? 'paused' : 'resumed') + ' the step “' + (s ? s.title : 'a step') + '”';
      }
    });
    if (C.UNDO_TABLE) C.UNDO_TABLE['mission/holdStep'] = ['setting', 'puts the step back as it was'];
  }
  PA.holdWords = function (w, m, text) {
    var low = str(text).toLowerCase(), resume = /\b(resume|continue|restart|unpause|un-pause|carry on|release)\b/.test(low), pause = /\b(pause|hold|hold off|stop|wait on|freeze)\b/.test(low);
    if ((!pause && !resume) || /\b(until|till|for (?:a|the|\d+)\s*(?:day|days|week|weeks|month)|the goal|everything|the whole)\b/.test(low)) return null;
    var CH = { sms: /\b(sms|texts?|text messages?)\b/, email: /\bemails?\b/, push: /\bpush\b/, social: /\bsocial\b/ }, ch = Object.keys(CH).filter(function (k) { return CH[k].test(low); })[0] || null;
    var words = low.replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(function (x) { return x.length > 3 && !/^(pause|resume|hold|step|send|sends|that|this|the|and|then|please|continue|restart|stop|wait|freeze)$/.test(x); });
    var steps = (m.plan || []).filter(function (s) { return resume ? s.held : (s.status === 'queued' || s.status === 'blocked' || s.status === 'working'); });
    var hit = steps.filter(function (s) {
      var t = str(s.title).toLowerCase(); if (ch && (s.channel === ch || t.indexOf(ch) >= 0 || (ch === 'sms' && /\btext/.test(t)))) return true;
      return words.some(function (x) { return t.indexOf(x) >= 0; });
    })[0] || null;
    return { resume: resume, ch: ch, step: hit };
  };
  function holdReply(w, ctx) {
    var o = ctx.object, m = o && w.missions && w.missions.byId[o.id], hw = m ? PA.holdWords(w, m, ctx.text) : null;
    if (!m || !hw) return { kind: 'answer', text: 'Say which step to pause, for example “pause the SMS step”.', steps: [], parts: [] };
    var parts = [], text, camp = m.data && m.data.campaignId && w.campaigns && w.campaigns.byId[m.data.campaignId], s = hw.step, steps = ['Read your reply', 'Looked through the plan for the step you meant'];
    if (s && hw.resume) {
      text = '“' + s.title + '” is paused. I can start it again; nothing it was waiting on has changed.';
      parts.push({ type: 'options', title: 'Resume “' + s.title + '”', undo: 'You can pause it again from here.', options: [{ label: 'Resume “' + cap(s.title, 40) + '”', primary: true, act: { type: 'mission/holdStep', payload: { id: m.id, stepId: s.id, held: false } } }] });
    } else if (s && (s.status === 'queued' || s.status === 'blocked')) {
      var waits = (m.plan || []).filter(function (x) { return (x.needs || []).indexOf(s.id) >= 0 && x.status !== 'done' && x.status !== 'skipped'; });
      text = 'I can hold “' + s.title + '”. It has not started, so nothing goes out.' + (waits.length ? ' ' + plural(waits.length, 'step') + ' that wait on it will hold too.' : '') + ' Nothing else in the goal stops.';
      parts.push({ type: 'options', title: 'Pause “' + s.title + '”', why: 'Held steps stay where they are until you resume them.', undo: 'Undo from the toast, or say “resume” here.', options: [{ label: 'Pause “' + cap(s.title, 40) + '”', primary: true, act: { type: 'mission/holdStep', payload: { id: m.id, stepId: s.id, held: true } } }] });
    } else if (s) {
      text = '“' + s.title + '” is already running, so it finishes in a moment. I can still stop its channel from sending on the campaign.';
    } else {
      text = 'I could not find that step in this goal’s plan' + (hw.ch ? '' : '. Name it, for example “pause the SMS step”.');
    }
    var chan = hw.ch || (s && s.channel);
    if (camp && chan && camp.channels && camp.channels.indexOf(chan) >= 0 && (camp.status === 'live' || camp.status === 'scheduled')) {
      var already = camp.channelPaused && camp.channelPaused[chan], lab = { sms: 'SMS', email: 'Email', push: 'Push', social: 'Social' }[chan] || chan;
      parts.push({ type: 'options', title: (already ? 'Resume ' : 'Pause ') + lab + ' sends on “' + cap(camp.name, 40) + '”', why: 'Only this channel on this campaign; every other send carries on. Nobody is dropped.', undo: 'Undo from the toast.',
        options: [{ label: (already ? 'Resume ' : 'Pause ') + lab + ' sends', primary: !parts.length, act: { type: 'campaign/setChannelPaused', payload: { id: camp.id, channel: chan, paused: !already } } }] });
    }
    return { kind: parts.length ? 'draft' : 'answer', text: text, steps: steps, parts: parts };
  }
  if (A && A.skill) A.skill('lead', { id: 'goal-hold', label: 'Pause one step or one send', match: function (t, ctx) {
    if (!ctx || ctx.route !== 'goal' || !ctx.object) return 0;
    var w = MC.store.getState(), m = w.missions && w.missions.byId[ctx.object.id], hw = m ? PA.holdWords(w, m, t) : null;
    return hw && (hw.step || hw.ch) ? 0.99 : 0;
  }, run: function (w, ctx) { return holdReply(w, ctx || {}); } });

  PA.COACH = COACH;
})();
