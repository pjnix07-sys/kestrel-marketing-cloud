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
      return { text: 'I can walk a real customer through ' + (c ? '“' + c.name + '”' : 'this journey') + ' and flag dead ends, double sends and too many messages before you publish.', steps: ['Read the journey and its audience'], parts: [replies(['Walk me through ' + nm])] };
    },
    analytics: function () { return { text: 'Ask me why a number moved, or what to change this week. I answer with the charts behind it.', steps: ['Looked at the last 30 days'], parts: [replies(['Why did revenue move?', 'What should I change this week?'])] }; },
    data: function (w) { var n = PA.driftOpen(w).length; return { text: n ? plural(n, 'field has', 'fields have') + ' changed at a source. Ask me what that means.' : 'Ask me whether anything changed at your sources, or what a field is used by.', steps: ['Compared each source with its accepted fields'], parts: [replies([n ? 'What changed at my sources?' : 'Has anything changed at my sources?'])] }; },
    forms: function (w, formId) {
      var lead = PA.formLead(w, formId);
      return { text: lead && lead.top ? Math.round((lead.top.leaveRate || 0) * 100) + '% of the people who reach “' + lead.top.label + '” leave there.' : 'I watch where people leave this form and say when a question is costing you submissions.', steps: ['Read per-question drop-off'], parts: [replies(['Where do people leave this form?'])] };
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
  reg('audience', { id: 'seg-converse', label: 'Build an audience by talking', match: function (t, ctx) { return inCtx(ctx, 'audiences', 'draft') ? 1 : 0; }, run: function (w, ctx) { return segConverse(w, ctx); } });
  reg('lifecycle', { id: 'journey-walk', label: 'Walk a customer through this journey', match: function (t, ctx) { return inCtx(ctx, 'campaigns', 'journey') ? 1 : 0; }, run: function (w, ctx) { return journeyWalk(w, ctx); } });
  reg('analyst', { id: 'chart-why', label: 'Why did this move?', match: function (t, ctx) { return inCtx(ctx, 'analytics', 'chart') ? (has(t, /\b(week|next|change|do|should|improve|fix)\b/) && !has(t, /\bwhy\b/) ? 0.9 : 1) : 0; },
    run: function (w, ctx) { return has(ctx.text, /\b(this week|next week|what should|what change|one change|improve)\b/) ? weeklyChange(w) : chartWhy(w, ctx); } });
  reg('steward', { id: 'data-help', label: 'Explain a changed field', match: function (t, ctx) { return inCtx(ctx, 'data', 'data') ? 1 : 0; }, run: function (w) { return dataHelp(w); } });
  reg('designer', { id: 'form-dropoff', label: 'Where people leave this form', match: function (t, ctx) { return inCtx(ctx, 'content', 'form') ? 1 : 0; }, run: function (w, ctx) { return formDropoff(w, ctx); } });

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

  PA.COACH = COACH;
})();
