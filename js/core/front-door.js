/* Marketing Cloud - MC.frontDoor: one set of commands every agent understands, on every page (QA round, Dec 15).
   Before this, what you could type depended on where you typed it: the search palette knew "go to", "pause", "new goal"; the Home agent knew
   none of them; a page agent (Data, Results, Audiences, Content) answered anything with its one page skill. Now T.reply (MC.threads) asks
   the front door first, so the same words do the same thing in the Home agent, every page agent, a goal's thread and a builder, and the palette
   offers the same commands (MC.commands.parse appends them).

     MC.frontDoor.match(world, text, ctx)  -> { id, text, steps, items[], parts[] } | null     the command, if the words are one
     MC.frontDoor.reply(world, text, ctx)  -> a T.reply result ({ roleId, skillId, intent, result }) | null      before routing
     MC.frontDoor.fallback(world, text, ctx) -> the same, from the palette's strong actions, when no skill answered well   after routing
     MC.frontDoor.paletteItems(world, text, ctx) -> palette items for the commands the palette did not have

   Pure functions of the world and the words (no store reads), so a reply replays exactly. Items carry RUN DESCRIPTORS (plain data, the same
   ones the palette runs through MC.commands.run): {go}, {goal}, {create}, {dispatch}, {help}, and three that act on this browser only:
   {undoLast} (the newest Undo the app offered), {theme}, {approveAll} (opens the Inbox sheet that lists what would change). An item marked
   auto runs as soon as the answer lands (navigation, opening a drawer, undo you asked for); anything that changes the workspace waits for a press. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var F = MC.frontDoor = MC.frontDoor || {};
  var assign = Object.assign;

  function low(s) { return String(s || '').toLowerCase(); }
  function norm(s) { return low(s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').replace(/[.!]+$/, '').trim(); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function report(e) { if (window.console && console.error) console.error(e); }
  function K() { return MC.commands; }
  function item(o) { return assign({ kind: 'action', sub: '', disabled: null }, o); }
  var busy = false;   /* MC.commands.parse asks paletteItems, which asks match, which may ask parse: once is enough */
  function parse(w, raw, ctx) { var k = K(); if (!k || !k.parse) return []; var was = busy; busy = true; try { return k.parse(w, raw, ctx) || []; } catch (e) { report(e); return []; } finally { busy = was; } }
  function liveGoals(w) { try { return MC.missions.list(w).filter(function (m) { return m.status !== 'stopped' && m.status !== 'done'; }); } catch (e) { return []; } }
  function goalName(m) { return m.title || m.name || m.goal || m.id; }
  function out(id, text, items, parts, steps) {
    return { id: id, text: text, items: items || [], parts: parts || [], steps: steps || ['Read your request'] };
  }

  /* ---------------- which goal do the words mean ---------------- */
  var STOP = { the: 1, a: 1, an: 1, my: 1, this: 1, that: 1, goal: 1, goals: 1, our: 1 };
  function goalFor(w, words, ctx) {
    var goals = liveGoals(w), all = []; try { all = MC.missions.list(w); } catch (e) { all = []; }
    if (ctx && ctx.object && ctx.object.kind === 'goal') { var here = all.filter(function (m) { return m.id === ctx.object.id; })[0]; if (here && /^(?:the |this |my )?(?:goal)?$/.test(words)) return here; }
    var ws = low(words).replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter(function (x) { return x && !STOP[x]; });
    if (!ws.length) return goals.length === 1 ? goals[0] : (ctx && ctx.object && ctx.object.kind === 'goal' ? all.filter(function (m) { return m.id === ctx.object.id; })[0] || null : null);
    var best = null, bestN = 0;
    all.forEach(function (m) {
      var name = low(goalName(m)).replace(/[^a-z0-9 ]+/g, ' '), n = 0;
      ws.forEach(function (x) { if ((' ' + name + ' ').indexOf(' ' + x) >= 0) n++; });
      if (n > bestN) { bestN = n; best = m; }
    });
    return bestN >= Math.min(2, ws.length) ? best : null;
  }
  function goalStatusItem(m, verb) {
    var on = verb === 'pause' ? (m.status === 'running' || m.status === 'waiting') : m.status === 'paused';
    var why = on ? null : (verb === 'pause' ? (m.status === 'paused' ? 'This goal is already paused.' : 'This goal is ' + m.status + ', so there is nothing to pause.') : (m.status === 'paused' ? null : 'This goal is ' + m.status + ', not paused.'));
    return item({ id: 'goal-' + verb + ':' + m.id, title: (verb === 'pause' ? 'Pause the goal' : 'Resume the goal'), sub: why || (verb === 'pause' ? 'Agents stop working on it until you resume. Nothing already sent is undone.' : 'Agents carry on from now.'), disabled: why,
      run: { dispatch: { type: 'mission/setStatus', payload: { id: m.id, status: verb === 'pause' ? 'paused' : 'running' } }, undoWith: [{ type: 'mission/setStatus', payload: { id: m.id, status: m.status === 'paused' ? 'paused' : 'running' } }], say: verb === 'pause' ? 'Paused the goal.' : 'Resumed the goal.' } });
  }

  /* ---------------- what each place can do, said once ---------------- */
  var ANYWHERE = ['Go to any page ("go to audiences")', 'Pause or resume a campaign or a goal', 'Undo your last change', 'What needs me', 'Approve all low-risk suggestions', 'New goal, new campaign or a new message', 'Dark or light mode'];
  var TRY = ['What needs me?', 'Go to the Inbox', 'Undo', 'How are my goals doing?'];
  function hereCan(w, ctx) {
    var A = MC.ask, role = ctx && ctx.roleId, labels = [];
    if (ctx && ctx.builder) labels = ['Shorter, warmer or plainer', 'Three versions to pick from', 'Check it before it goes out', 'Make it for SMS, push or social'];
    else if (ctx && ctx.route === 'goal') labels = ['Change the plan by replying (a limit, a deadline, the budget)', 'Pause one step or one send', 'How the goal is doing'];
    else if (A && A.skills && role) { try { labels = A.skills(role).map(function (s) { return String(s.label || '').replace(/[?.]+$/, ''); }).filter(Boolean).slice(0, 5); } catch (e) { labels = []; } }
    return labels;
  }

  /* ---------------- the commands ---------------- */
  F.match = function (w, raw, ctx) {
    ctx = ctx || {};
    var t = norm(raw), m, k = K(), inBuilder = !!ctx.builder;
    if (!t || t.length < 2) return null;

    /* undo (a builder keeps its own: Drop and Undo on each change) */
    if (!inBuilder && /^(?:undo|undo (?:that|it|this|the last (?:change|thing|one)|my last change)|take (?:that|it) back|revert (?:that|it))$/.test(t)) {
      var did = []; try { did = MC.threads.briefDid(w); } catch (e) { did = []; }
      return out('undo', 'Undoing your last change. If it was the team’s, each of their recent changes has its own Undo below.',
        [item({ id: 'undo:last', title: 'Undo my last change', run: { undoLast: true }, auto: true })],
        did.length ? [{ type: 'did', title: 'Recent changes by the team', items: did }] : [], ['Found your last change', 'Undid it']);
    }

    /* help: what can I say here */
    if (/^(?:help|help me|what can you do|what can i (?:say|ask|type|do here)|commands|what do you do|how does this work)\??$/.test(t)) {
      var here = hereCan(w, ctx);
      return out('help', (here.length ? 'Here: ' + here.join('; ') + '. ' : '') + 'Anywhere: ' + ANYWHERE.join('; ') + '.', [],
        [{ type: 'options', options: (here.length && ctx.builder ? ['Shorter', 'Make three versions', 'Check this'] : TRY).map(function (x) { return { label: x, reply: x }; }) }],
        ['Listed what this agent does here', 'Added what works on every page']);
    }

    /* what needs me */
    if (/^(?:what needs (?:my attention|me|my decision)|what(?:'s| is) waiting(?: for me)?|anything (?:for me|need me|i need to do)|what should i (?:look at|do)(?: first| now| next)?|show (?:me )?(?:the |my )?(?:decisions|inbox|approvals|questions)(?: waiting| that need me)?|(?:my )?(?:decisions|approvals) waiting|open decisions)\??$/.test(t)) {
      var snap = null; try { snap = MC.metrics.asks(w); } catch (e) { snap = null; }
      var decs = []; try { decs = MC.threads.briefDecisions(w); } catch (e) { decs = []; }
      var nq = snap ? snap.missionAsks.length : 0, np = snap ? snap.proposals.length : 0;
      var txt = nq || np ? (nq ? plural(nq, 'decision needs', 'decisions need') + ' you' : 'No decision needs you') + (np ? '; ' + plural(np, 'suggestion') + ' can wait.' : '.') : 'Nothing needs you right now.';
      var parts = decs.map(function (d) { return { type: 'options', title: d.title, why: d.why, agentId: d.agentId, undo: d.undo, options: d.opts.filter(function (o) { return o.act; }) }; });
      parts.push({ type: 'link', label: 'Open the Inbox', route: 'approvals' });
      return out('attention', txt, [], parts, ['Read the Inbox', 'Picked what is worth your time first']);
    }

    /* approve all low-risk */
    if (/^approve (?:all|every|them all|everything)(?: the)?(?: \d+)?(?: low[- ]?risk)?(?: ones| suggestions?| drafts?| changes?| items?)?(?: that are low[- ]?risk)?$/.test(t)) {
      var sn = null; try { sn = MC.metrics.asks(w); } catch (e) { sn = null; }
      var nLow = sn ? sn.proposals.filter(function (p) { return p.risk === 'low'; }).length : 0;
      if (!nLow) return out('approve-all', 'Nothing low-risk is waiting for approval.', [], [{ type: 'link', label: 'Open the Inbox', route: 'approvals' }], ['Looked for low-risk suggestions']);
      return out('approve-all', plural(nLow, 'low-risk suggestion') + ': the sheet lists exactly what would change. Nothing changes until you press Approve there.',
        [item({ id: 'approve-all', title: 'Review and approve all low-risk', run: { approveAll: true }, auto: true })], [], ['Gathered the low-risk suggestions']);
    }

    /* theme (this browser only) */
    if ((m = /^(?:switch to |use |turn on |go |set |change to |make it )?(dark|light|system)(?: mode| theme)?(?: on| please)?$/.exec(t)) || (m = /^(?:turn on |switch to )?(dark|light) mode$/.exec(t))) {
      return out('theme', 'Switched to ' + m[1] + ' mode on this device.', [item({ id: 'theme:' + m[1], title: m[1].charAt(0).toUpperCase() + m[1].slice(1) + ' mode', run: { theme: m[1] }, auto: true })], [], ['Changed the look on this device']);
    }

    /* connect a tool */
    if ((m = /^(?:connect|set up|setup|add|link|hook up|integrate)(?: to| with)? (?:my |our |an? |the )?(sendgrid|resend|twilio|shopify|stripe|segment|salesforce|hubspot|klaviyo|google ads|meta|facebook|instagram|tiktok|email provider|sms provider|email|sms|domain|sending domain|crm|store|ads?)(?: account)?$/.exec(t))) {
      var dom = /domain/.test(m[1]), sec = dom ? 'sending' : 'connections';
      return out('connect', (dom ? 'Sending domains are set up in Settings, Sending and domains.' : 'Connections are in Settings. You enter keys there, never in a chat.'),
        [item({ id: 'connect:' + m[1], title: dom ? 'Open Sending and domains' : 'Open Connections', run: { go: { route: 'settings', focus: sec } }, auto: true })], [], ['Found where that is set up']);
    }

    /* a new goal, with or without the sentence */
    if ((m = /^(?:create|make|start|set(?: up)?|add|new|open)(?: me)? (?:a |an |another )?(?:new )?goal(?:s)?(?:\s*(?:to|for|of|:|-|that|which)\s*|\s+)?(.*)$/.exec(t))) {
      var gtx = String(raw).replace(/^\s*\S+(?:\s+me)?\s+(?:an?\s+|another\s+)?(?:new\s+)?goals?\s*(?:to|for|of|:|-|that|which)?\s*/i, '').trim();
      return out('goal-new', gtx.length >= 8 ? 'The Planner will show what it understood. Nothing runs until you press Start.' : 'Describe the outcome, a deadline and any limits in one sentence.',
        [item({ id: 'goal:new', title: 'New goal', run: { goal: gtx.length >= 8 ? gtx : '' }, auto: true })], [], ['Opened a new goal']);
    }

    /* pause / resume a goal by name, or this goal */
    if ((m = /^(pause|hold|stop|resume|restart|unpause|continue)(?: (.+?))?$/.exec(t)) && (/\bgoal\b/.test(t) || (ctx.object && ctx.object.kind === 'goal' && !m[2]) || (ctx.object && ctx.object.kind === 'goal' && /^(?:the |this |my )?goal$/.test(m[2] || '')))) {
      var verb = /^(pause|hold|stop)$/.test(m[1]) ? 'pause' : 'resume', g = goalFor(w, m[2] || '', ctx);
      if (g) return out('goal-' + verb, (verb === 'pause' ? 'Pause “' : 'Resume “') + goalName(g) + '”?', [goalStatusItem(g, verb)], [], ['Found the goal']);
      var gl = liveGoals(w);
      return out('goal-' + verb, 'Which goal? ' + (gl.length ? 'You have ' + plural(gl.length, 'goal') + ' running.' : 'You have no goals running.'), gl.slice(0, 3).map(function (x) { return assign(goalStatusItem(x, verb), { title: (verb === 'pause' ? 'Pause ' : 'Resume ') + goalName(x) }); }), [], ['Looked for the goal']);
    }

    /* how are my goals doing (a goal's own thread answers this itself) */
    if (ctx.route !== 'goal' && /^(?:how (?:is|are|'s) (?:the |my |our )?(?:goals?|win.?back|plan)(?: doing| going| tracking)?|(?:goal|goals) (?:status|progress)|are we on track|am i on track)\??$/.test(t)) {
      var gs = liveGoals(w), lines = [], links = [];
      gs.slice(0, 3).forEach(function (g2) { var r = null; try { r = MC.metrics.mission(w, g2.id); } catch (e) { r = null; } lines.push(goalName(g2) + ': ' + (r && (r.text || r.verdict) ? String(r.text || r.verdict).replace(/\.$/, '') : g2.status)); links.push({ type: 'link', label: 'Open ' + goalName(g2), route: 'missions', focus: g2.id }); });
      return out('goals', gs.length ? lines.join('. ') + '.' : 'You have no goals running yet.', [], gs.length ? links : [{ type: 'link', label: 'See all goals', route: 'missions' }], ['Checked each goal against its pace']);
    }

    /* how many people are in a saved audience: the same count and wording as "How did you get this?" on that audience */
    if ((m = /^how many (?:people|customers|contacts|shoppers|subscribers)?\s*(?:are |is )?(?:there )?(?:in|match|matching|on)\s+(?:the |my |our )?(.+?)(?: audience| segment| list)?\??$/.exec(t)) && MC.explain && MC.explain.result && w && w.segments) {
      var want = m[1].replace(/[^a-z0-9 ]+/g, ' ').trim(), seg = null, segBest = 0;
      Object.keys(w.segments.byId || {}).sort().forEach(function (id) {
        var sg = w.segments.byId[id], nm = low(sg && sg.name).replace(/[^a-z0-9 ]+/g, ' '), n = 0;
        want.split(' ').forEach(function (x) { if (x && (' ' + nm + ' ').indexOf(' ' + x) >= 0) n++; });
        if (n > segBest) { segBest = n; seg = sg; }
      });
      if (seg && segBest >= Math.min(2, want.split(' ').length)) {
        var ar = null; try { ar = MC.explain.result(w, { k: 'audience', id: seg.id }); } catch (e) { ar = null; }
        var fg = null; try { fg = MC.explain.figure(w, { k: 'audience', id: seg.id }); } catch (e) { fg = null; }
        if (ar) return out('count', (fg && fg.name ? String(fg.name).replace(/,\s*how.*$/i, '') + ' are in \u201c' + seg.name + '\u201d. ' : '') + ar.text, [], ar.parts || [], ar.steps || ['Counted the audience again']);
      }
    }

    /* a new message or campaign from a brief: the same draft the palette opens (a builder keeps its own words) */
    if (!inBuilder && MC.create && MC.create.parse && /^(?:new|create|make|write|draft|build|start|plan|set up|add)\b/.test(t)) {
      var cr = null; try { cr = MC.create.parse(String(raw)); } catch (e) { cr = null; }
      if (cr && cr.type && cr.type !== 'audience' && cr.type !== 'segment') {
        var ci = parse(w, raw, { route: ctx.route }).filter(function (x) { return x && x.run && x.run.create; })[0];
        if (ci) return out('create', 'Opening a draft with your brief. Nothing is sent until you launch it.', [assign({}, ci, { auto: true })], [], ['Read your brief', 'Opened a draft']);
      }
    }

    /* explain a headline number */
    if ((m = /^(?:explain|how did you (?:get|work out|calculate)|where does|how is) (?:the |this |my |that )?(forecast|revenue|goal number|win.?backs?|number)(?: come from| worked out| counted| calculated)?\??$/.exec(t)) && MC.explain && MC.explain.result) {
      var gg = ctx.object && ctx.object.kind === 'goal' ? { id: ctx.object.id } : liveGoals(w)[0], spec = /revenue/.test(m[1]) ? { k: 'rev', part: 'earned' } : (gg ? { k: 'goal', id: gg.id, part: /forecast/.test(m[1]) ? 'forecast' : 'value' } : null);
      var ex = null; try { ex = spec ? MC.explain.result(w, spec) : null; } catch (e) { ex = null; }
      if (ex) return out('explain', ex.text, [], ex.parts || [], ex.steps || ['Worked the number out again']);
    }

    /* the palette's own commands: go to a page, pause / resume / archive a campaign, a glossary term */
    if (k && k.parse && /^(?:go to|open|show me|show|take me to|switch to|jump to|navigate to|pause|stop|hold|resume|restart|unpause|archive|restore|what is|what's|define|stop everything|resume everything)\b/.test(t)) {
      var its = []; its = parse(w, raw, { route: ctx.route });
      its = its.filter(function (x) { return x && x.run && !x.run.ask && !x.run.palette && x.kind !== 'planner' && x.kind !== 'recent' && ((x.score || 0) >= 100 || (x.kind === 'page' && (x.score || 0) >= 30)); });
      if (its.length) {
        var top = its[0], nav = top.run.go && !top.run.dispatch;
        if (nav) return out('go', 'Opening ' + String(top.title).replace(/^Go to /, '') + '.', [assign({}, top, { auto: true })], [], ['Found the page']);
        if (top.run.help && top.kind === 'help') return out('term', top.title, [top], [], ['Looked it up in the glossary']);
        return out('act', its.length > 1 ? 'Which one?' : String(top.sub || top.title), its.slice(0, 3), [], ['Found what you meant']);
      }
    }
    return null;
  };

  /* After routing: a skill did not answer well, but the palette has a strong action for these words (new campaign, a new message, an audience). */
  F.fallbackMatch = function (w, raw, ctx) {
    var k = K(); if (!k || !k.parse || (ctx && ctx.builder)) return null;
    var its = []; its = parse(w, raw, { route: ctx && ctx.route });
    its = its.filter(function (x) { return x && x.run && (x.run.create || x.run.dispatch || x.run.go || x.run.goal !== undefined) && !x.run.ask && x.kind !== 'planner' && x.kind !== 'recent' && (x.score || 0) >= 100; });
    if (!its.length) return null;
    var top = its[0];
    if (top.run.create) return out('create', 'Opening a draft with your brief. Nothing is sent until you launch it.', [assign({}, top, { auto: true })], [], ['Read your brief', 'Opened a draft']);
    return out('act', String(top.sub || top.title), its.slice(0, 3), [], ['Found what you meant']);
  };

  function asReply(r, ctx) {
    if (!r) return null;
    var parts = [];
    if (r.items.length) parts.push({ type: 'commands', items: r.items });
    parts = parts.concat(r.parts);
    var role = ctx && ctx.builder ? 'copy' : (ctx && ctx.roleId) || 'lead';
    return { roleId: role, skillId: 'fd-' + r.id, intent: null, result: { text: r.text, steps: r.steps, parts: parts } };
  }
  F.reply = function (w, text, ctx) { try { return asReply(F.match(w, text, ctx), ctx); } catch (e) { report(e); return null; } };
  F.fallback = function (w, text, ctx) { try { return asReply(F.fallbackMatch(w, text, ctx), ctx); } catch (e) { report(e); return null; } };

  /* The palette shows the commands it did not have (undo, what needs me, approve all, theme, connect, help), never auto-run there. */
  F.paletteItems = function (w, text, ctx) {
    if (busy) return [];
    var r = null; try { r = F.match(w, text, ctx || {}); } catch (e) { r = null; }
    if (!r || ['undo', 'attention', 'approve-all', 'theme', 'connect', 'goals', 'goal-pause', 'goal-resume', 'help'].indexOf(r.id) < 0) return [];
    if (r.id === 'attention' || r.id === 'goals' || r.id === 'help') return [item({ id: 'fd:' + r.id, title: r.id === 'help' ? 'What you can say to the team' : r.text, sub: r.id === 'help' ? 'Ask the Lead.' : 'Open the Inbox.', score: 104, run: r.id === 'help' ? { ask: { text: 'what can you do', roleId: 'lead' } } : { go: { route: r.id === 'goals' ? 'missions' : 'approvals' } } })];
    return r.items.map(function (x, i) { return assign({}, x, { auto: undefined, score: 106 - i }); });
  };
})();
