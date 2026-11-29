/* Marketing Cloud - Lifecycle Manager agent (Agents v2, lane A2). Owns the customer lifecycle: which standard programs exist and are
   live (welcome, browse and cart abandon, post-purchase, replenish, sunset, win-back), whether each one is healthy, where two programs
   collide over the same people, and whether a journey is safe to run. Its skills include the Fatigue Guard and the Send-Time Tuner.
   Everything it proposes is reviewed: a missing program arrives as a draft (never live), a collision is a one-number priority change,
   a missing timeout is a journey diff. Pure functions of the world it is given; no state of its own. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};

  var ID = 'lifecycle', ROLE = 'lifecycle';
  var STANDARD = ['signup', 'browse', 'checkout', 'first_order', 'repeat', 'lapsing', 'lapsed'];   // moments a lifecycle programme should cover
  var NAME = { signup: 'welcome', browse: 'browse follow-up', checkout: 'abandoned-cart', first_order: 'post-purchase', repeat: 'reorder', lapsing: 'sunset', lapsed: 'win-back', vip: 'VIP', birthday: 'birthday' };
  var URGENCY = { checkout_abandoned: 5, signup: 4, first_order: 4, order: 3, replenish: 3, vip: 3, birthday: 3, browse_abandoned: 2, no_order: 1 };
  var MIN_GAP = 150, MIN_OVERLAP = 50, EXPECT_LOW = 0.4;

  function PR() { return MC.programs; }
  function num(x) { return MC.fmt.num(Math.round(x)); }
  function plural(n, a, b) { return num(n) + ' ' + (n === 1 ? a : b); }
  function list(xs) { return xs.length <= 1 ? (xs[0] || '') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]; }
  function cap1(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function liveLike(c) { return c.status === 'live' || c.status === 'scheduled' || c.status === 'paused'; }

  /* ---------------- the facts (shared by the agent, the duties and the skills) ---------------- */
  // snapshot(world) -> { coverage[], programs[], collisions[], timeouts[], blocks[] }; plain data, deterministic.
  function snapshot(world) {
    var out = { coverage: [], programs: [], collisions: [], timeouts: [], blocks: [], none: true };
    if (!PR() || !world || !world.campaigns) return out;
    var cov = PR().coverage(world), progs = PR().list(world).filter(function (c) { return c.status !== 'archived' && c.status !== 'ended'; });
    out.none = progs.length === 0;
    cov.moments.forEach(function (m) {
      out.coverage.push({ id: m.id, label: m.label, name: NAME[m.id] || m.label.toLowerCase(), template: m.template, state: m.state, size: m.size.n, sizeText: m.size.text,
        pending: m.pending, standard: STANDARD.indexOf(m.id) >= 0, programs: m.programs.map(function (p) { return p.id; }), entering: m.entering });
    });
    var live = progs.filter(function (c) { return c.status === 'live'; }).sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    live.forEach(function (c) {
      var st = PR().stats(world, c), p = PR().norm(c.program), skipped = 0, k;
      for (k in st.skipped) if (st.skipped.hasOwnProperty(k) && typeof st.skipped[k] === 'number') skipped += st.skipped[k];
      var expected = null;
      try { var est = PR().preview(world, { program: c.program, segmentId: c.segmentId, include: c.include, suppress: c.suppress, channels: c.channels }, 30); expected = est && typeof est.perWeek === 'number' ? est.perWeek : null; } catch (e) { expected = null; }
      var age = (world.meta.tick - c.startTick) / 24;
      out.programs.push({ id: c.id, name: c.name, priority: p.priority, trigger: p.trigger.type, week: st.week, expected: expected, active: st.active, held: st.held, skipped: skipped,
        low: expected !== null && age >= 14 && expected >= 20 && st.week < expected * EXPECT_LOW });
      // journey publish guard: warnings and blocks on the saved journey
      var findings = [];
      try { findings = PR().publishGuard(world, c) || []; } catch (e2) { findings = []; }
      findings.forEach(function (f) {
        if (f.rule === 'noTimeout') out.timeouts.push({ cid: c.id, name: c.name, stepId: f.stepId, text: f.text });
        else if (f.severity === 'block') out.blocks.push({ cid: c.id, name: c.name, text: f.text });
      });
    });
    // collisions: two live programs share people and the more urgent one does not win
    for (var a = 0; a < live.length; a++) {
      var ca = live[a], pa = PR().norm(ca.program), ov = [];
      try { ov = PR().overlapsOf(world, ca); } catch (e3) { ov = []; }
      ov.forEach(function (o) {
        var cb = world.campaigns.byId[o.id];
        if (!cb || cb.id < ca.id || o.people < MIN_OVERLAP) return;   // each pair once
        var pb = PR().norm(cb.program), ua = URGENCY[pa.trigger.type] || 0, ub = URGENCY[pb.trigger.type] || 0;
        if (ua === ub) return;
        var hi = ua > ub ? ca : cb, lo = ua > ub ? cb : ca, ph = ua > ub ? pa : pb, pl = ua > ub ? pb : pa;
        if (ph.priority > pl.priority) return;   // the urgent one already wins
        if (pl.priority >= 9) return;
        out.collisions.push({ people: o.people, win: hi.id, winName: hi.name, lose: lo.id, loseName: lo.name, winPriority: ph.priority, losePriority: pl.priority, to: pl.priority + 1 });
      });
    }
    out.collisions.sort(function (x, y) { return (y.people - x.people) || (x.win < y.win ? -1 : 1); });
    return out;
  }
  MC.lifecycleFacts = snapshot;

  /* ---------------- the agent ---------------- */
  function observe(world, ctx) {
    var s = snapshot(world);
    s.tick = ctx.tick;
    return s;
  }

  function gapDraft(world, s, trace) {
    var cands = s.coverage.filter(function (m) { return m.standard && m.state === 'gap' && !m.pending && m.size >= MIN_GAP; });
    cands.sort(function (a, b) { return (b.size - a.size) || (a.id < b.id ? -1 : 1); });
    trace.push({ step: 'decide', text: 'Checked ' + STANDARD.length + ' standard programs: ' + list(s.coverage.filter(function (m) { return m.standard && m.state === 'covered'; }).map(function (m) { return m.name; })) + ' ' +
      (cands.length ? 'are live; ' + cands[0].name + ' is missing.' : 'covered; nothing worth drafting.'), rows: s.coverage.filter(function (m) { return m.standard; }).map(function (m) {
        return { program: cap1(m.name), state: m.state === 'covered' ? 'Live' : m.state === 'draft' ? 'Draft, not live' : 'Missing', 'people in the last 60 days': num(m.size) }; }) });
    var best = cands[0];
    if (!best) return null;
    var pl = PR().draft(world, best.template);
    if (!pl) return null;
    var c = pl.campaign, pr = PR().describe(c.program), tpl = PR().template(best.template);
    return {
      kind: 'campaign-draft', risk: 'low', mustQueue: true, horizon: 0,
      target: { kind: 'moment', id: best.id },
      title: 'Draft: ' + c.name + ' (always-on)',
      rationale: 'There is no live ' + best.name + ' flow, and ' + best.sizeText + '. ' + tpl.blurb + ' It arrives as a draft; nothing sends until you finish the checklist and turn it on.',
      evidence: [{ label: 'People it would reach', value: best.sizeText }, { label: 'Starts when', value: pr.trigger }, { label: 'Messages', value: c.channels.map(function (ch) { return MC.CH.LABEL[ch] || ch; }).join(' and ') }],
      impact: null,
      actions: [{ type: 'campaign/create', payload: pl }],
      diff: [{ label: 'Program', before: 'None', after: c.name + ' (draft)' }, { label: 'Starts when', before: '—', after: pr.trigger }, { label: 'Re-entry', before: '—', after: pr.reentry }, { label: 'Leaves', before: '—', after: pr.exit }]
    };
  }

  function collisionDrafts(world, s, out, trace) {
    var rows = [];
    s.collisions.slice(0, 2).forEach(function (x) {
      rows.push({ programs: x.winName + ' and ' + x.loseName, 'people in both': num(x.people), result: 'Raise ' + x.winName + ' to priority ' + x.to });
      var c = world.campaigns.byId[x.win];
      if (!c) return;
      out.push({
        kind: 'program-priority', risk: 'medium', mustQueue: true, horizon: 72,
        target: { kind: 'campaign', id: x.win },
        title: 'Let ' + x.winName + ' go first when someone is in ' + x.loseName + ' too',
        rationale: plural(x.people, 'person is', 'people are') + ' in both “' + x.winName + '” and “' + x.loseName + '”. The more time-sensitive one has the same or a weaker priority, so it can wait or be skipped. Raising it from ' + x.winPriority + ' to ' + x.to + ' lets it win.',
        evidence: [{ label: 'People in both', value: num(x.people) }, { label: x.winName, value: 'Priority ' + x.winPriority }, { label: x.loseName, value: 'Priority ' + x.losePriority }],
        impact: null,
        actions: [{ type: 'campaign/setProgram', payload: { id: x.win, patch: { priority: x.to } } }],
        diff: [{ label: x.winName + ' priority', before: String(x.winPriority), after: String(x.to) }]
      });
    });
    if (rows.length) trace.push({ step: 'decide', text: 'Checked live programs that share people to see which one wins.', rows: rows });
  }

  function timeoutDrafts(world, s, out, trace) {
    var J = MC.journey, rows = [], seen = {};
    if (!J) return;
    s.timeouts.forEach(function (f) {
      if (seen[f.cid]) return;
      var c = world.campaigns.byId[f.cid], steps = c && c.journey && c.journey.steps;
      if (!steps) return;
      var ex = steps.filter(function (x) { return x.type === 'exit'; })[0];
      if (!ex) return;
      seen[f.cid] = true;
      var next = J.clone(steps).map(function (x) { return (x.type === 'waitUntil' && (x.timeout === undefined || x.timeout === null || x.timeout === '')) ? Object.assign({}, x, { timeout: ex.id }) : x; });
      var lines = J.diff(steps, next);
      rows.push({ program: c.name, step: f.text.split('”')[0].replace('“', ''), result: 'Propose a timeout path' });
      out.push({
        kind: 'journey-timeout', risk: 'medium', mustQueue: true, horizon: 72,
        target: { kind: 'campaign', id: f.cid },
        title: 'Say where people go when they stop waiting in ' + c.name,
        rationale: 'A step in ' + c.name + ' waits for something to happen with no path for people who never do, so they are treated as if it happened. Sending them to the exit after the longest wait keeps them out of messages meant for people who acted.',
        evidence: [{ label: 'Problem', value: f.text }],
        impact: null,
        actions: [{ type: 'campaign/setJourney', payload: { id: f.cid, steps: next } }],
        journeyDiff: { campaignId: f.cid, lines: lines },
        diff: [{ label: 'Timeout path', before: 'None', after: 'Exit' }]
      });
    });
    if (rows.length) trace.push({ step: 'decide', text: 'Ran the publish guard on live journeys.', rows: rows });
  }

  function decide(obs, ctx) {
    var world = ctx.world, proposals = [], trace = [];
    trace.push({ step: 'observe', text: obs.none ? 'There are no programs yet.' : 'Looked at ' + plural(obs.programs.length, 'live program', 'live programs') + ' and the lifecycle map.' });
    if (obs.none && !obs.coverage.length) return { proposals: [], insights: [], trace: trace };
    var gap = null;
    try { gap = gapDraft(world, obs, trace); } catch (e) { gap = null; }
    if (gap) proposals.push(gap);
    collisionDrafts(world, obs, proposals, trace);
    timeoutDrafts(world, obs, proposals, trace);
    var insights = [];
    obs.programs.forEach(function (p) {
      if (!p.low) return;
      insights.push({ key: 'lifecycle-low|' + p.id, kind: 'insight', severity: 'warn', title: p.name + ' is getting few people',
        body: num(p.week) + ' people entered in the last week against about ' + num(p.expected) + ' a week expected from recent activity. Check the audience and the trigger.',
        entity: { kind: 'campaign', id: p.id } });
    });
    trace.push({ step: 'decide', text: proposals.length ? 'Drafted ' + plural(proposals.length, 'change', 'changes') + ' for your review.' : 'The lifecycle is in good shape; nothing to change.' });
    return { proposals: proposals, insights: insights, trace: trace };
  }

  MC.runtime.register({
    id: ID, name: 'Lifecycle Manager', short: 'Keeps the welcome, cart, post-purchase and win-back programs in place and healthy.', icon: 'journey', order: 9,
    cadence: { 'default': 24, min: 6, max: 168, phase: 7 },
    autonomy: { 'default': 'suggest', allowed: ['off', 'suggest', 'autopilot'] },
    autopilotMaxRisk: 'low',
    params: {},
    emits: ['campaign/create', 'campaign/setProgram', 'campaign/setJourney'],
    guardrails: ['consent', 'holdout', 'targetFresh'],
    notifyDefault: 'changes',
    materiality: { min: 0 },
    horizon: 72,
    observe: observe,
    decide: decide,
    risk: function (draft) { return draft.kind === 'campaign-draft' ? 'low' : 'medium'; }
  });

  /* ---------------- standing duties ---------------- */
  function duty(roleId, def) {
    var inner = def.check;   // a result may carry focus next to route; the board wants one route object
    def = { id: def.id, label: def.label, check: function (w) { var r = inner(w); if (r && r.focus && typeof r.route === 'string') r = { state: r.state, sentence: r.sentence, route: { route: r.route, focus: r.focus } }; return r; } };
    if (MC.team && typeof MC.team.duty === 'function') MC.team.duty(roleId, def);
    else { (MC._pendingDuties = MC._pendingDuties || []).push({ roleId: roleId, def: def }); }
  }
  function skill(roleId, def) {
    if (MC.ask && typeof MC.ask.skill === 'function') MC.ask.skill(roleId, def);
    else { (MC._pendingSkills = MC._pendingSkills || []).push({ roleId: roleId, skill: def }); }
  }

  duty(ROLE, { id: 'coverage', label: 'Lifecycle coverage', check: function (world) {
    var s = snapshot(world), std = s.coverage.filter(function (m) { return m.standard; });
    if (!std.length || s.none) return { state: 'not set up', sentence: 'No lifecycle programs yet. A welcome and an abandoned-cart flow come first.', route: 'campaigns' };
    var live = std.filter(function (m) { return m.state === 'covered'; }).map(function (m) { return m.name; });
    var miss = std.filter(function (m) { return m.state !== 'covered'; });
    var waiting = miss.filter(function (m) { return m.pending; });
    var text = (live.length ? cap1(list(live)) + (live.length === 1 ? ' is live' : ' are live') : 'No standard program is live') + (miss.length ? '; ' + list(miss.map(function (m) { return m.name; })) + (miss.length === 1 ? ' is missing.' : ' are missing.') : '.');
    return { state: !miss.length ? 'ok' : waiting.length ? 'needs you' : 'watch', sentence: text, route: 'campaigns' };
  } });
  duty(ROLE, { id: 'health', label: 'Program health', check: function (world) {
    var s = snapshot(world);
    if (!s.programs.length) return { state: 'not set up', sentence: 'No program is live yet, so there is nothing to check.', route: 'campaigns' };
    var low = s.programs.filter(function (p) { return p.low; }), held = s.programs.reduce(function (n, p) { return n + p.held; }, 0);
    if (low.length) return { state: 'watch', sentence: low[0].name + ' is getting about ' + num(low[0].week) + ' people a week against ' + num(low[0].expected) + ' expected' + (low.length > 1 ? ', and ' + (low.length - 1) + ' more are low.' : '.'), route: 'campaigns' };
    return { state: 'ok', sentence: plural(s.programs.length, 'live program is', 'live programs are') + ' entering people as expected' + (held ? '; ' + plural(held, 'person is', 'people are') + ' waiting behind a stronger program.' : '.'), route: 'campaigns' };
  } });
  duty(ROLE, { id: 'collisions', label: 'Caps and priorities', check: function (world) {
    var s = snapshot(world), skipped = s.programs.reduce(function (n, p) { return n + p.skipped; }, 0);
    if (s.collisions.length) return { state: 'watch', sentence: plural(s.collisions[0].people, 'person is', 'people are') + ' in both ' + s.collisions[0].winName + ' and ' + s.collisions[0].loseName + ', and the urgent one does not win.', route: 'campaigns' };
    return { state: 'ok', sentence: s.programs.length ? 'No two live programs fight over the same people' + (skipped ? '; caps skipped ' + plural(skipped, 'send', 'sends') + ' so far.' : '.') : 'Nothing is live, so nothing collides.', route: 'campaigns' };
  } });
  duty(ROLE, { id: 'guard', label: 'Journey checks', check: function (world) {
    var s = snapshot(world);
    if (s.blocks.length) return { state: 'needs you', sentence: s.blocks[0].name + ' has a problem the publish check blocks: ' + s.blocks[0].text, route: 'campaigns' };
    if (s.timeouts.length) return { state: 'watch', sentence: plural(s.timeouts.length, 'wait step has', 'wait steps have') + ' no timeout path, in ' + s.timeouts[0].name + '.', route: 'campaigns' };
    return { state: 'ok', sentence: s.programs.length ? 'Live journeys pass the publish check.' : 'No live journey to check.', route: 'campaigns' };
  } });

  /* ---------------- on request ---------------- */
  function findPerson(world, text, ctx) {
    var P = world.profiles, i;
    if (ctx && typeof ctx.personIdx === 'number' && ctx.personIdx >= 0 && ctx.personIdx < P.n) return { idx: ctx.personIdx };
    var m = String(text || '').match(/\b(?:p-?)?(\d{4,6})\b/i);
    if (m) for (i = 0; i < P.n; i++) if (String(P.id[i]).replace(/^\D+/, '').replace(/^0+/, '') === m[1].replace(/^0+/, '')) return { idx: i };
    var lower = String(text || '').toLowerCase(), hits = [];
    for (i = 0; i < P.n && hits.length < 6; i++) if (P.name[i] && lower.indexOf(String(P.name[i]).toLowerCase()) >= 0) hits.push(i);
    if (hits.length === 1) return { idx: hits[0] };
    if (hits.length > 1) return { many: hits.length };
    return {};
  }
  function programFor(world, moment) {
    var best = null;
    PR().list(world).forEach(function (c) {
      if (PR().momentsOf(c.program).indexOf(moment) < 0) return;
      var rank = c.status === 'live' ? 0 : liveLike(c) ? 1 : 2;
      if (!best || rank < best.rank) best = { c: c, rank: rank };
    });
    return best && best.c;
  }

  skill(ROLE, { id: 'build-flow', label: 'Build a lifecycle flow',
    match: function (text) {
      var t = String(text || '').toLowerCase();
      if (/\b(abandon|cart|checkout)/.test(t) && /\b(build|make|create|draft|set up|add)\b/.test(t)) return 0.9;
      if (/\b(welcome|win-?back|post-?purchase|replenish|reorder|sunset|browse)\b/.test(t) && /\b(build|make|create|draft|set up|add)\b/.test(t)) return 0.8;
      return 0;
    },
    run: function (world, ctx) {
      var t = String((ctx && ctx.text) || '').toLowerCase(), m = 'checkout';
      if (/welcome|sign.?up/.test(t)) m = 'signup'; else if (/win-?back|lapsed/.test(t)) m = 'lapsed'; else if (/post-?purchase|thank/.test(t)) m = 'first_order';
      else if (/replenish|reorder/.test(t)) m = 'repeat'; else if (/sunset|miss you/.test(t)) m = 'lapsing'; else if (/browse/.test(t)) m = 'browse';
      var mo = PR().moment(m), have = programFor(world, m);
      if (have && liveLike(have)) return { kind: 'answer', text: 'You already have “' + have.name + '” (' + have.status + ') covering this. Open it to change it rather than building a second one.', evidence: [{ label: have.name, route: 'campaigns' }] };
      var pl = PR().draft(world, mo.template);
      if (!pl) return { kind: 'question', text: 'I could not draft that flow. Which moment should it cover: sign-up, abandoned cart, first order, reorder or win-back?' };
      var c = pl.campaign, pr = PR().describe(c.program);
      return { kind: 'draft', text: 'Here is a draft ' + c.name + ' flow. It starts when: ' + pr.trigger.toLowerCase() + '. It is a draft; nothing sends until you finish the checklist and turn it on.',
        diff: [{ label: 'Program', before: 'None', after: c.name + ' (draft)' }, { label: 'Starts when', before: '—', after: pr.trigger }, { label: 'Re-entry', before: '—', after: pr.reentry }],
        apply: { type: 'campaign/create', payload: pl }, evidence: [{ label: 'Lifecycle map', route: 'campaigns' }] };
    } });

  skill(ROLE, { id: 'why-not-welcome', label: 'Why didn’t someone get a program message',
    match: function (text) {
      var t = String(text || '').toLowerCase();
      return /\bwhy\b.*\b(not|never|(did|does|do|has|have|was|were)n.?t)\b.*\b(get|got|gets|receive|received|sent|send)\b/.test(t) && /\b(welcome|cart|checkout|win-?back|post-?purchase|program|flow|email)\b/.test(t) ? 0.9 : 0;
    },
    run: function (world, ctx) {
      var text = (ctx && ctx.text) || '', t = text.toLowerCase();
      var m = /cart|checkout|abandon/.test(t) ? 'checkout' : /win-?back|lapsed/.test(t) ? 'lapsed' : /post-?purchase|thank/.test(t) ? 'first_order' : /browse/.test(t) ? 'browse' : 'signup';
      var who = findPerson(world, text, ctx);
      if (who.many) return { kind: 'question', text: 'More than one customer matches that name. Which one: give me the customer ID?' };
      if (who.idx === undefined) return { kind: 'question', text: 'Which customer? Open their profile and ask from there, or give me their ID.' };
      var c = programFor(world, m), nm = NAME[m];
      if (!c) return { kind: 'answer', text: 'There is no ' + nm + ' program, so nobody gets one. I can draft it.', evidence: [{ label: 'Lifecycle map', route: 'campaigns' }] };
      var ex = MC.eligibility && MC.eligibility.explain ? MC.eligibility.explain(world, who.idx, c.id) : null;
      var evs = MC.ledger && MC.ledger.person ? MC.ledger.person(world, who.idx).events.filter(function (e) { return e.campaignId === c.id; }) : [];
      var lines = [];
      if (ex && ex.ok) lines.push(ex.headline); else lines.push(ex && ex.error ? ex.error : 'I could not check eligibility.');
      if (evs.length) {
        var e0 = evs[0], what = { enrolled: 'entered the program', exited: 'left the program', delivered: 'was sent a message', skipped: 'was skipped', opened: 'opened a message', clicked: 'clicked', ordered: 'ordered' }[e0.type] || e0.type;
        lines.push('The ledger shows they ' + what + ' on ' + MC.fmt.stamp(e0.t) + (e0.text ? ' (' + e0.text + ')' : '') + '.');
      } else lines.push('The ledger has no entry for them in “' + c.name + '”.');
      if (c.status !== 'live') lines.push('The program is ' + c.status + ', which on its own explains it.');
      var failed = ex && ex.ok ? ex.reasons.filter(function (r) { return r.pass === false; }).map(function (r) { return r.label + ': ' + r.text; }) : [];
      return { kind: 'answer', text: lines.join(' '), evidence: [{ label: c.name, route: 'campaigns' }].concat(failed.map(function (f) { return { label: f, route: 'campaigns' }; })) };
    } });

  /* ---------------- P7B-W3: the journey canvas ---------------- */
  // Journeys with an A/B test whose result can be read, and open comments on steps. Pure functions of the world.
  function canvasFacts(world) {
    var out = { ready: [], testing: [], comments: 0, versions: 0 };
    if (!world || !world.campaigns || !MC.journey) return out;
    world.campaigns.order.forEach(function (id) {
      var c = world.campaigns.byId[id];
      if (!c || !c.journey || !(c.status === 'live' || c.status === 'paused' || c.status === 'scheduled')) return;
      var steps = c.journey.steps || [], tests = steps.filter(MC.journey.isAb);
      if (tests.length) {
        var stats = null; try { stats = MC.select && MC.select.journeyStats ? MC.select.journeyStats(world, id) : null; } catch (e) { stats = null; }
        tests.forEach(function (t) {
          var rd = MC.journey.abReadout(steps, t.id, stats || {});
          (rd.enough && rd.leader ? out.ready : out.testing).push({ cid: id, name: c.name, stepId: t.id, text: rd.text });
        });
      }
      out.versions += MC.journey.versions(world, id).length;
    });
    if (MC.collab) world.campaigns.order.forEach(function (id) {
      MC.collab.thread(world, MC.collab.ref('campaign', id)).forEach(function (cm) { if (!cm.parent && !cm.resolved && cm.anchor && String(cm.anchor).indexOf('step:') === 0) out.comments++; });
    });
    return out;
  }
  MC.lifecycleCanvasFacts = canvasFacts;
  duty(ROLE, { id: 'canvas', label: 'Journey changes and tests', check: function (world) {
    var f = canvasFacts(world);
    if (f.ready.length) return { state: 'needs you', sentence: f.ready[0].name + ': ' + f.ready[0].text, route: 'campaigns' };
    if (f.comments) return { state: 'watch', sentence: plural(f.comments, 'comment on a journey step is', 'comments on journey steps are') + ' still open.', route: 'campaigns' };
    if (f.testing.length) return { state: 'ok', sentence: plural(f.testing.length, 'journey A/B test is', 'journey A/B tests are') + ' collecting people; no result is shown before it is fair to read one.', route: 'campaigns' };
    return { state: 'ok', sentence: 'Every journey save is reviewed by the journey check and kept as a version.', route: 'campaigns' };
  } });

  function campaignFor(world, text, ctx) {
    var o = ctx && ctx.object, C = world.campaigns, t = String(text || '').toLowerCase();
    if (o && (o.kind === 'campaign' || o.kind === 'program') && C.byId[o.id]) return C.byId[o.id];
    var hit = null;
    C.order.forEach(function (id) { var c = C.byId[id]; if (c && c.name && t.indexOf(c.name.toLowerCase()) >= 0 && (!hit || c.name.length > hit.name.length)) hit = c; });
    if (hit) return hit;
    var ps = PR().list(world).filter(function (c) { return c.status === 'live'; });
    return ps.length === 1 ? ps[0] : null;
  }
  skill(ROLE, { id: 'simulate-journey', label: 'Simulate a journey on last month',
    match: function (text) { var t = String(text || '').toLowerCase(); return /\b(simulate|simulation|would have happened|what if|replay)\b/.test(t) && /\b(last month|last 30|past month|journey|program|flow|campaign)\b/.test(t) ? 0.92 : 0; },
    run: function (world, ctx) {
      var c = campaignFor(world, ctx && ctx.text, ctx);
      if (!c) return { kind: 'question', text: 'Which journey or program should I simulate? Open it and ask from there, or name it.', options: [] };
      var sim = PR().simulate(world, c, c.journey.steps, {});
      var rows = (sim.ok ? sim.rows.filter(function (r) { return r.type === 'send'; }) : []).slice(0, 4).map(function (r) { return { label: r.title, route: 'campaigns', focus: { mode: 'detail', id: c.id, tab: 'journey' } }; });
      return { kind: 'answer', text: '“' + c.name + '”: ' + PR().simulateSentence(sim), evidence: [{ label: 'Open the journey', route: 'campaigns', focus: { mode: 'detail', id: c.id, tab: 'journey' } }].concat(rows) };
    } });
})();
