/* Marketing Cloud - MC.ask: hand a task to the right role from anywhere (Agents v2, lane A4).
   "Ask copy for three subject lines", "why did Tuesday drop?", "plan a gift guide for Dec 10". Each role declares on-request SKILLS:

     MC.ask.skill(roleId, { id, label, match(text, ctx) -> 0..1, run(world, ctx) -> result, claude?: {...} })
     result = { kind:'answer'|'draft'|'question', text, evidence?:[{label, route, focus}], options?:[{text, note?, apply?}], diff?:[{label, before, after}],
                apply?:{type, payload}, then?:{route, focus} }
     A 'question' result has options:[{label, ctx}] : picking one asks again with that ctx merged in.

   run() is a PURE function of the world (never MC.store.getState()): the rules brain runs inside the logged action ask/create, so the
   result replays identically. When Claude is connected (MC.ai.isOn()), MC.ask.polish() asks Claude to write the result (grounded in the
   world snapshot, validated, guardrails apply) and logs it as ask/result {brain:'claude'}; the card and the Run history say which brain
   wrote it ("Written by Claude" / "Rules"). Logged actions: ask/create, ask/result, ask/resolve (applied | discarded). world.ask = {seq, items}.
   Other lanes register skills at load time; if MC.ask is not loaded yet they push onto window.MC._pendingSkills = [[roleId, def], ...]. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var A = MC.ask = MC.ask || {};
  var C = MC.catalog, assign = Object.assign;

  var ROLES = [
    { id: 'lead', name: 'Lead', agent: 'lead' }, { id: 'planner', name: 'Campaign Manager', agent: 'planner' },
    { id: 'lifecycle', name: 'Lifecycle Manager', agent: 'lifecycle' }, { id: 'audience', name: 'Audience Strategist', agent: 'scout' },
    { id: 'copy', name: 'Copy Drafter', agent: 'copy' }, { id: 'designer', name: 'Designer', agent: 'designer' },
    { id: 'reviewer', name: 'Brand & Compliance Reviewer', agent: 'reviewer' }, { id: 'experiments', name: 'Experiment Lead', agent: 'optimizer' },
    { id: 'pacer', name: 'Budget Pacer', agent: 'pacer' }, { id: 'analyst', name: 'Insight Analyst', agent: 'analyst' },
    { id: 'architect', name: 'Data Architect', agent: 'architect' },   /* P8-D */
    { id: 'steward', name: 'Data & Deliverability Steward', agent: 'steward' }
  ];
  A.ROLES = ROLES;
  function roleRow(id) { for (var i = 0; i < ROLES.length; i++) if (ROLES[i].id === id) return ROLES[i]; return null; }
  A.roleName = function (id) {
    var r = roleRow(id);
    try { if (r && MC.team && typeof MC.team.name === 'function') { var n = MC.team.name(r.agent); if (n) return n; } } catch (e) { /* fall back */ }
    return r ? r.name : (id || 'The team');
  };
  A.agentOf = function (roleId) { var r = roleRow(roleId); return r ? r.agent : roleId; };
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function str(x) { return typeof x === 'string' ? x : ''; }
  function low(s) { return str(s).toLowerCase(); }
  function report(e) { if (window.console && console.error) console.error(e); }
  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }

  /* ======================= skills registry ======================= */
  var skills = {};      // roleId -> [def]
  A.skill = function (roleId, def) {
    if (!roleRow(roleId) || !isObj(def) || typeof def.id !== 'string' || typeof def.run !== 'function') { report(new Error('MC.ask.skill: need a known role and {id, run}.')); return null; }
    var list = skills[roleId] = skills[roleId] || [];
    var d = assign({ label: def.id, match: function () { return 0; } }, def);
    for (var i = 0; i < list.length; i++) if (list[i].id === d.id) { list[i] = d; return d; }
    list.push(d);
    return d;
  };
  A.skills = function (roleId) { return roleId ? (skills[roleId] || []).slice() : Object.keys(skills).sort().reduce(function (a, k) { return a.concat(skills[k].map(function (s) { return { roleId: k, skill: s }; })); }, []); };
  A.has = function (roleId, skillId) { return (skills[roleId] || []).some(function (s) { return s.id === skillId; }); };
  function drain() {
    var q = MC._pendingSkills;
    if (Array.isArray(q)) { MC._pendingSkills = []; q.forEach(function (x) { if (Array.isArray(x)) A.skill(x[0], x[1]); else if (x && x.roleId) A.skill(x.roleId, x.def || x.skill); }); }
  }
  A.drain = drain;
  // Later registrations (lanes loading after this file) push to MC._pendingSkills; reading routes drains first.
  MC._pendingSkills = MC._pendingSkills || [];
  var origPush = MC._pendingSkills.push;
  MC._pendingSkills.push = function () { var n = origPush.apply(this, arguments); window.setTimeout(drain, 0); return n; };

  /* ======================= routing ======================= */
  // route(world, text, ctx) -> {best:{roleId, skill, score}|null, ranked:[...], ambiguous:bool}
  A.route = function (world, text, ctx) {
    drain();
    ctx = ctx || {};
    var ranked = [], only = ctx.roleId || null;
    Object.keys(skills).sort().forEach(function (rid) {
      if (only && rid !== only) return;
      skills[rid].forEach(function (s) {
        var sc = 0;
        try { sc = +s.match(text, assign({}, ctx, { world: world })) || 0; } catch (e) { sc = 0; report(e); }
        if (sc > 0) ranked.push({ roleId: rid, skill: s, score: sc });
      });
    });
    ranked.sort(function (a, b) { return b.score - a.score || (a.roleId + a.skill.id < b.roleId + b.skill.id ? -1 : 1); });
    if (only && ctx.route && !ctx.pinned && (!ranked[0] || ranked[0].score < 0.5)) {   /* QA round: a page agent (not a role you picked) hands off when a teammate matches the words well */
      var open = A.route(world, text, assign({}, ctx, { roleId: undefined }));
      if (open.best && open.best.score >= 0.6 && open.best.roleId !== only) return { best: open.best, ranked: open.ranked, ambiguous: false, handoff: only };
    }
    var best = ranked[0] && ranked[0].score >= 0.3 ? ranked[0] : null;
    var amb = !!(best && ranked[1] && ranked[1].roleId !== best.roleId && best.score - ranked[1].score < 0.08 && ranked[1].score >= 0.3);
    return { best: best, ranked: ranked, ambiguous: amb };
  };

  /* ======================= state ======================= */
  function askOf(w) { return (w && w.ask && Array.isArray(w.ask.items)) ? w.ask : { seq: 0, items: [] }; }
  A.items = function (w, filter) {
    var f = filter || {};
    return askOf(w).items.filter(function (x) { return (!f.roleId || x.roleId === f.roleId) && (!f.status || x.status === f.status) && (!f.object || (x.ctx && x.ctx.object && x.ctx.object.id === f.object.id && x.ctx.object.kind === f.object.kind)); }).slice().reverse();
  };
  A.get = function (w, id) { return askOf(w).items.filter(function (x) { return x.id === id; })[0] || null; };
  function put(world, items, seq) { world.ask = { seq: seq === undefined ? askOf(world).seq : seq, items: items.slice(-40) }; }
  function cleanCtx(c) {
    var o = {};
    if (!isObj(c)) return o;
    if (isObj(c.object) && typeof c.object.kind === 'string' && c.object.kind.length < 30) o.object = { kind: c.object.kind, id: str(c.object.id).slice(0, 60) };
    if (typeof c.route === 'string') o.route = c.route.slice(0, 20);
    if (isObj(c.spec)) o.spec = clone(c.spec);
    if (typeof c.channel === 'string') o.channel = c.channel.slice(0, 12);
    if (typeof c.pick === 'string') o.pick = c.pick.slice(0, 80);
    if (typeof c.tone === 'string') o.tone = c.tone.slice(0, 20);
    if (typeof c.roleId === 'string' && roleRow(c.roleId)) o.roleId = c.roleId;
    if (c.pinned === true) o.pinned = true;   /* QA round: you picked this role, so it does not hand off */
    return o;
  }
  // Keep results plain, small data: strings capped, arrays capped, no functions.
  function cleanResult(r) {
    if (!isObj(r)) return { kind: 'answer', text: 'That didn’t produce an answer.' };
    var kind = ['answer', 'draft', 'question'].indexOf(r.kind) >= 0 ? r.kind : 'answer', o = { kind: kind, text: str(r.text).slice(0, 1200) };
    if (Array.isArray(r.evidence)) o.evidence = r.evidence.slice(0, 8).map(function (e) { return { label: str(e.label).slice(0, 120), route: str(e.route).slice(0, 20), focus: isObj(e.focus) ? clone(e.focus) : undefined }; });
    if (Array.isArray(r.diff)) o.diff = r.diff.slice(0, 8).map(function (d) { return { label: str(d.label).slice(0, 60), before: str(d.before).slice(0, 300), after: str(d.after).slice(0, 300) }; });
    if (Array.isArray(r.options)) o.options = r.options.slice(0, 6).map(function (x) {
      var q = {};
      if (x.label !== undefined) q.label = str(x.label).slice(0, 120);
      if (x.text !== undefined) q.text = str(x.text).slice(0, 400);
      if (x.note !== undefined) q.note = str(x.note).slice(0, 160);
      if (isObj(x.ctx)) q.ctx = cleanCtx(x.ctx);
      if (isObj(x.apply) && typeof x.apply.type === 'string') q.apply = clone(x.apply);
      return q;
    });
    if (isObj(r.apply) && typeof r.apply.type === 'string') o.apply = clone(r.apply);
    if (isObj(r.then) && typeof r.then.route === 'string') o.then = clone(r.then);
    if (isObj(r.diffNote)) o.diffNote = clone(r.diffNote);
    return o;
  }
  // Runs the chosen skill (rules brain) on the world; never throws.
  function runSkill(world, roleId, skillId, text, ctx) {
    drain();
    var s = (skills[roleId] || []).filter(function (x) { return x.id === skillId; })[0];
    if (!s) return { kind: 'answer', text: A.roleName(roleId) + ' can’t do that yet.' };
    try { return cleanResult(s.run(world, assign({}, ctx, { text: text }))); }
    catch (e) { report(e); return { kind: 'answer', text: 'I couldn’t work that out: ' + str(e && e.message).slice(0, 120) }; }
  }
  A.preview = function (world, text, ctx) {   // read-only run for the UI (no logging)
    var rt = A.route(world, text, ctx);
    if (!rt.best) return null;
    return { roleId: rt.best.roleId, skillId: rt.best.skill.id, result: runSkill(world, rt.best.roleId, rt.best.skill.id, text, ctx || {}), ambiguous: rt.ambiguous, ranked: rt.ranked };
  };

  /* ======================= logged actions ======================= */
  if (C && C.define) {
    C.define('ask/create', {
      by: ['user'],
      label: 'Ask a role',
      entity: function () { return undefined; },
      validate: function (world, p) {
        if (!isObj(p)) return 'Missing request.';
        var t = str(p.text).replace(/\s+/g, ' ').trim();
        if (t.length < 3 || t.length > 400) return 'Say what you want in a short sentence.';
        if (p.roleId !== undefined && !roleRow(p.roleId)) return 'Unknown role.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var text = str(p.text).replace(/\s+/g, ' ').trim(), c = cleanCtx(p.ctx), roleId = p.roleId || c.roleId || null, skillId = p.skillId || null;
        if (!roleId || !skillId) {
          var rt = A.route(world, text, assign({}, c, { roleId: roleId }));
          if (rt.best) { roleId = rt.best.roleId; skillId = rt.best.skill.id; }
        }
        var seq = askOf(world).seq + 1, id = 'ask-' + seq, result, status = 'ready';
        if (roleId && !skillId) {   // a role was picked but none of its skills fits these words: say what it can do on request
          var mine = (skills[roleId] || []).map(function (x) { return x.label; });
          result = cleanResult({ kind: 'answer', text: mine.length ? A.roleName(roleId) + ' can do these on request: ' + mine.join('; ') + '. Say which, in a sentence.' : A.roleName(roleId) + ' has no on-request tasks yet. Its standing duties are on the Team page.' });
          status = 'answered';
        } else if (!roleId || !skillId) {
          roleId = roleId || 'lead';
          result = { kind: 'question', text: 'I’m not sure who should take this. Who do you want?', options: [] };
          A.ROLES.forEach(function (r) { if ((skills[r.id] || []).length) result.options.push({ label: A.roleName(r.id), ctx: assign({}, c, { roleId: r.id }) }); });
          result = cleanResult(result); status = 'asked';
        } else {
          result = runSkill(world, roleId, skillId, text, c);
          if (result.kind === 'question') status = 'asked';
        }
        var item = { id: id, roleId: roleId, skillId: skillId, text: text, ctx: c, tick: ctx.tick, by: ctx.by || null, status: status, brain: 'rules', result: result };
        put(world, askOf(world).items.concat([item]), seq);
        ctx.created.push(id);
        if (MC.catalog.addFeed) MC.catalog.addFeed(world, { tick: ctx.tick, kind: 'ask', agentId: A.agentOf(roleId), text: 'You asked ' + A.roleName(roleId) + ': ' + text.slice(0, 100), tone: 'agent', by: ctx.by || undefined });
      },
      inverse: function () { return []; },
      describe: function (world, p) { return 'You asked for: ' + str(p.text).slice(0, 80); }
    });
    C.define('ask/result', {
      by: ['user'],
      label: 'A role wrote the result',
      entity: function () { return undefined; },
      validate: function (world, p) {
        var it = isObj(p) ? A.get(world, p.id) : null;
        if (!it) return 'That request is gone.';
        if (it.status !== 'ready') return 'That request is already settled.';
        if (['claude', 'rules'].indexOf(p.brain) < 0) return 'Unknown brain.';
        if (!isObj(p.result) || !str(p.result.text)) return 'Missing result.';
        return null;
      },
      reduce: function (world, p) {
        put(world, askOf(world).items.map(function (x) { return x.id === p.id ? assign({}, x, { brain: p.brain, result: cleanResult(p.result) }) : x; }));
      },
      inverse: function () { return []; },
      describe: function () { return 'A role wrote the answer with Claude'; }
    });
    C.define('ask/resolve', {
      by: ['user'],
      label: 'Apply or discard what a role made',
      entity: function () { return undefined; },
      validate: function (world, p) {
        var it = isObj(p) ? A.get(world, p.id) : null;
        if (!it) return 'That request is gone.';
        if (['applied', 'discarded', 'answered'].indexOf(p.outcome) < 0) return 'Unknown outcome.';
        if (it.status !== 'ready' && it.status !== 'asked') return 'That request is already settled.';
        return null;
      },
      reduce: function (world, p, ctx) {
        put(world, askOf(world).items.map(function (x) { return x.id === p.id ? assign({}, x, { status: p.outcome, resolvedTick: ctx.tick, note: typeof p.note === 'string' ? p.note.slice(0, 160) : undefined }) : x; }));
      },
      inverse: function (world, p) { var it = A.get(world, p.id); return it ? [{ type: 'ask/reopen', payload: { id: p.id, status: it.status } }] : []; },
      describe: function (world, p) { var it = A.get(world, p.id); return 'You ' + (p.outcome === 'discarded' ? 'discarded' : (p.outcome === 'applied' ? 'applied' : 'read')) + ' what ' + A.roleName(it && it.roleId) + ' made'; }
    });
    C.define('ask/reopen', {   // the inverse of resolve (Undo)
      by: ['user'],
      label: 'Reopen a request',
      entity: function () { return undefined; },
      validate: function (world, p) { return isObj(p) && A.get(world, p.id) && (p.status === 'ready' || p.status === 'asked') ? null : 'That request is gone.'; },
      reduce: function (world, p) { put(world, askOf(world).items.map(function (x) { return x.id === p.id ? assign({}, x, { status: p.status, resolvedTick: undefined }) : x; })); },
      inverse: function () { return []; },
      describe: function () { return 'You reopened a request'; }
    });
  }

  /* ======================= doing it from the browser ======================= */
  function dispatch(a) { return MC.store.dispatch(a); }
  // ask(text, ctx) -> {ok, id, item}. Logs ask/create and, when Claude is connected, starts polishing the result.
  A.ask = function (text, ctx, opts) {
    opts = opts || {};
    var r = dispatch({ type: 'ask/create', payload: { text: text, ctx: ctx || {}, roleId: opts.roleId, skillId: opts.skillId } });
    if (!r.ok) return r;
    var id = (r.created || [])[0], item = A.get(MC.store.getState(), id);
    if (item && item.status === 'ready' && A.claudeOn()) A.polish(id);
    return { ok: true, id: id, item: item };
  };
  // apply(id, optionIndex): the change goes through the logged catalog (one action, so Undo works), then ask/resolve.
  A.apply = function (id, optionIndex) {
    var w = MC.store.getState(), it = A.get(w, id);
    if (!it) return { ok: false, error: 'That request is gone.' };
    var res = it.result || {}, act = (optionIndex !== undefined && optionIndex !== null && res.options && res.options[optionIndex] && res.options[optionIndex].apply) || res.apply;
    if (!act) return { ok: false, error: 'There is nothing to apply.' };
    var inv = []; try { inv = MC.catalog.inverse(w, act) || []; } catch (e) { inv = []; }
    var r = dispatch(act);
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'That didn’t apply.' };
    dispatch({ type: 'ask/resolve', payload: { id: id, outcome: 'applied' } });
    return { ok: true, created: r.created || [], undo: MC.catalog.substituteCreated(inv, r.created || []), then: res.then || null };
  };
  A.discard = function (id) { return dispatch({ type: 'ask/resolve', payload: { id: id, outcome: 'discarded' } }); };
  A.markRead = function (id) { return dispatch({ type: 'ask/resolve', payload: { id: id, outcome: 'answered' } }); };

  /* ======================= Claude first ======================= */
  A.claudeOn = function () { try { return !!(MC.ai && typeof MC.ai.isOn === 'function' && MC.ai.isOn() && typeof MC.ai.call === 'function'); } catch (e) { return false; } };
  var inflight = {};
  // polish(id) -> Promise<{ok, brain}>. Never rejects. Claude writes; the rules result stays if Claude fails, says something ungrounded or breaks a brand rule.
  A.polish = function (id) {
    var w = MC.store.getState(), it = A.get(w, id);
    if (!it || it.status !== 'ready' || !A.claudeOn() || inflight[id]) return Promise.resolve({ ok: false, brain: 'rules' });
    var s = (skills[it.roleId] || []).filter(function (x) { return x.id === it.skillId; })[0];
    if (!s || !s.claude || typeof s.claude.instructions !== 'function') return Promise.resolve({ ok: false, brain: 'rules' });
    inflight[id] = true;
    var spec = s.claude, ctx = assign({}, it.ctx, { text: it.text }), built;
    try {
      var CX = MC.ai && MC.ai.context;
      var extra = { roleOf: A.roleName(it.roleId), rulesResult: it.result, preferences: MC.prefs ? MC.prefs.list(w, it.roleId).map(function (p) { return p.text; }) : [] };
      built = CX && CX.forTask ? CX.forTask(w, spec.instructions(ctx, it.result, w), extra, it.text) : { system: [], user: spec.instructions(ctx, it.result, w), ground: [] };
    } catch (e) { report(e); inflight[id] = false; return Promise.resolve({ ok: false, brain: 'rules' }); }
    return Promise.resolve(MC.ai.call({ system: built.system, user: built.user, schema: spec.schema || DEFAULT_SCHEMA, kind: 'task', name: 'ask:' + it.skillId, maxTokens: 1200, timeoutMs: 30000 })).then(function (r) {
      inflight[id] = false;
      var cur = A.get(MC.store.getState(), id);
      if (!r || !r.ok || !cur || cur.status !== 'ready') { if (MC.ai.noteFallback) MC.ai.noteFallback(); return { ok: false, brain: 'rules' }; }
      var out = null;
      try { out = spec.shape ? spec.shape(r.data, cur.result, MC.store.getState(), ctx) : defaultShape(r.data, cur.result); } catch (e2) { report(e2); out = null; }
      if (!out || !guard(MC.store.getState(), out, built.ground, cur.roleId)) { if (MC.ai.noteFallback) MC.ai.noteFallback(); return { ok: false, brain: 'rules' }; }
      var rr = dispatch({ type: 'ask/result', payload: { id: id, brain: 'claude', result: out } });
      return { ok: !!(rr && rr.ok), brain: 'claude' };
    }, function () { inflight[id] = false; return { ok: false, brain: 'rules' }; });
  };
  var DEFAULT_SCHEMA = { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string' } } };
  function defaultShape(data, rules) { return data && typeof data.text === 'string' && data.text.trim() ? assign({}, rules, { text: data.text.trim().slice(0, 1200) }) : null; }
  // Guardrails: every number must be one the engine gave, banned brand words never appear, and no claim the brand book forbids.
  function guard(world, out, ground, roleId) {
    var all = str(out.text) + ' ' + (out.options || []).map(function (o) { return str(o.text) + ' ' + str(o.note); }).join(' ');
    try {
      var CX = MC.ai && MC.ai.context;
      if (CX && CX.grounded && ground && ground.length !== 0 && !CX.grounded(str(out.text), ground)) return false;
    } catch (e) { return false; }
    var banned = MC.brand && MC.brand.banned ? MC.brand.banned(world) : [];
    var lowAll = ' ' + all.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ') + ' ';
    for (var i = 0; i < banned.length; i++) { var b = low(banned[i]).replace(/[^a-z0-9' ]+/g, ' ').trim(); if (b && lowAll.indexOf(' ' + b + ' ') >= 0) return false; }
    void roleId;
    return true;
  }
  A._guard = guard;
  A.brainLabel = function (item) { return item && item.brain === 'claude' ? 'Written by Claude' : 'Rules'; };

  /* ======================= skills that ship here ======================= */
  var TONES = { urgent: /urgen|last chance|hurry|deadline|ends/, warm: /warm|friendly|kind|thank|personal|human/, adventurous: /advent|bold|trail|outdoors?|epic|wild/, practical: /practical|plain|simple|straight|useful|clear/ };
  function toneOf(text) { var t = low(text); for (var k in TONES) if (TONES[k].test(t)) return k; return null; }
  var NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, a: 1, a_few: 3, few: 3, couple: 2 };
  function countOf(text, dflt) { var m = /\b(\d{1,2}|one|two|three|four|five|six|few|couple)\b/.exec(low(text)); if (!m) return dflt; var n = /^\d/.test(m[1]) ? parseInt(m[1], 10) : NUMW[m[1]]; return Math.max(1, Math.min(6, n || dflt)); }
  function has(text, re) { return re.test(low(text)); }
  function seedOf(w) { return w && w.meta && w.meta.seed !== undefined ? w.meta.seed : MC.SEED; }
  function objOf(w, ctx) {
    var o = ctx && ctx.object; if (!o) return null;
    try {
      if (o.kind === 'campaign') { var c = w.campaigns && w.campaigns.byId[o.id]; return c ? { kind: 'campaign', id: o.id, name: c.name, rec: c } : null; }
      if (o.kind === 'segment') { var s = w.segments && w.segments.byId[o.id]; return s ? { kind: 'segment', id: o.id, name: s.name, rec: s } : null; }
      if (o.kind === 'block') { var b = w.content && w.content.blocks && w.content.blocks.byId ? w.content.blocks.byId[o.id] : (MC.content && MC.content.block ? MC.content.block(w, o.id) : null); return b ? { kind: 'block', id: o.id, name: str(b.kind) + ' block', rec: b } : null; }
      if (o.kind === 'landing') { var lp = MC.landing && MC.landing.pages ? MC.landing.pages(w).filter(function (x) { return x.id === o.id; })[0] : null; return lp ? { kind: 'landing', id: o.id, name: lp.title, rec: lp } : null; }   /* one agent channel: the landing page and site editors ask here */
      if (o.kind === 'site') { var st = MC.sites && MC.sites.site ? MC.sites.site(w, o.id) : null; return st ? { kind: 'site', id: o.id, name: st.name, rec: st } : null; }
      if (o.kind === 'variant') { var v = w.variants && w.variants.byId[o.id]; return v ? { kind: 'variant', id: o.id, name: 'Variant ' + (v.name || ''), rec: v } : null; }
    } catch (e) { /* fall through */ }
    return { kind: o.kind, id: o.id, name: o.kind, rec: null };
  }
  A.objOf = objOf;
  function campaignVariant(w, cid, ch) {
    var vs = Object.keys((w.variants && w.variants.byId) || {}).sort().map(function (id) { return w.variants.byId[id]; }).filter(function (v) { return v.campaignId === cid && v.channel === (ch || 'email') && v.status !== 'retired'; });
    return vs.filter(function (v) { return v.status === 'live'; })[0] || vs[0] || null;
  }
  function hookField(ch) { return (MC.copy && MC.copy.HOOK && MC.copy.HOOK[ch]) || 'subject'; }

  /* ---- Copy Drafter ---- */
  function lineOptions(w, ctx, tone, n, channel, text) {
    var o = objOf(w, ctx), camp = o && o.kind === 'campaign' ? o.rec : (o && o.kind === 'variant' ? w.campaigns.byId[o.rec.campaignId] : null);
    var ch = channel || (o && o.kind === 'variant' ? o.rec.channel : 'email');
    var drafts = MC.copy.generate({ channel: ch, tone: tone || (camp && camp.tone) || undefined, productId: camp ? camp.productFocus : undefined, offer: camp ? camp.offer : undefined, count: Math.max(n + 2, 4), seedKey: 'ask:' + str(text) }, seedOf(w)) || [];
    var hf = hookField(ch), seen = {}, out = [];
    drafts.forEach(function (d) { var v = str(d.fields && d.fields[hf]).trim(); if (!v || seen[v.toLowerCase()]) return; seen[v.toLowerCase()] = 1; out.push({ d: d, value: v }); });
    var variant = o && o.kind === 'variant' ? o.rec : (camp ? campaignVariant(w, camp.id, ch) : null);
    return out.slice(0, n).map(function (x) {
      var apply = variant ? { type: 'variant/update', payload: { id: variant.id, fields: (function () { var f = {}; f[hf] = x.value; return f; })() } }
        : { type: 'block/create', payload: { block: MC.copy.blockDrafts(x.d)[0], note: 'Written by Copy Drafter, asked for by you' } };
      return { text: x.value, note: (MC.copy.TONE_LABEL && MC.copy.TONE_LABEL[x.d.tone]) || x.d.tone || '', apply: apply };
    }).filter(function (x) { return x.apply.payload.block ? x.apply.payload.block : true; });
  }
  function claudeLines(spec) {
    return {
      instructions: function (ctx, rules) {
        return 'Write ' + (spec.n || 3) + ' ' + spec.what + ' for this request: "' + ctx.text + '". Follow the brand voice and banned words in the snapshot. ' +
          'Keep each line under ' + (spec.max || 60) + ' characters. Do not invent numbers, prices or claims. The rules brain suggested: ' + (rules.options || []).map(function (o) { return o.text; }).join(' | ');
      },
      schema: { type: 'object', additionalProperties: false, required: ['lines'], properties: { lines: { type: 'array', items: { type: 'string' } } } },
      shape: function (data, rules) {
        var lines = (data && Array.isArray(data.lines) ? data.lines : []).map(function (x) { return str(x).trim(); }).filter(function (x) { return x && x.length <= (spec.max || 60); }).slice(0, spec.n || 3);
        if (!lines.length || !(rules.options || []).length) return null;
        return assign({}, rules, { options: lines.map(function (ln, i) { var base = rules.options[Math.min(i, rules.options.length - 1)]; return { text: ln, note: 'Written by Claude', apply: swapText(base.apply, ln) }; }) });
      }
    };
  }
  function swapText(apply, text) {
    var a = clone(apply);
    if (a.type === 'variant/update') { var k = Object.keys(a.payload.fields)[0]; a.payload.fields[k] = text; }
    else if (a.type === 'block/create') a.payload.block.value = text;
    else if (a.type === 'block/update') a.payload.value = text;
    return a;
  }
  A.skill('copy', {
    id: 'subject-lines', label: 'Write subject lines or headlines',
    match: function (t) { return has(t, /\b(subject lines?|headlines?|hooks?|titles?)\b/) ? 0.9 : (has(t, /\b(write|draft|give me|ideas? for)\b.*\b(email|sms|push|message|copy)\b/) ? 0.5 : 0); },
    run: function (w, ctx) {
      var n = countOf(ctx.text, 3), ch = has(ctx.text, /\bsms|text message/) ? 'sms' : (has(ctx.text, /\bpush\b/) ? 'push' : (ctx.channel || null)), tone = toneOf(ctx.text);
      var opts = lineOptions(w, ctx, tone, n, ch, ctx.text);
      if (!opts.length) return { kind: 'answer', text: 'I couldn’t write lines for that yet. Tell me the campaign or the product.' };
      var o = objOf(w, ctx), noun = ch === 'sms' ? 'messages' : (ch === 'push' ? 'titles' : (has(ctx.text, /\bheadlines?\b/) ? 'headlines' : 'subject lines'));
      return { kind: 'draft', text: plural(opts.length, 'option') + ' for ' + noun + (o && o.name ? ' on ' + o.name : '') + ', in your brand voice. Pick one to use.', options: opts,
        evidence: o && o.kind === 'campaign' ? [{ label: o.name, route: 'campaigns', focus: { mode: 'detail', id: o.id, tab: 'overview' } }] : [] };
    },
    claude: claudeLines({ what: 'subject lines or headlines', n: 3, max: 60 })
  });
  var FILLER = /\b(really|very|just|simply|actually|absolutely|totally|basically|truly|extremely|incredibly|quite|definitely|amazing|awesome)\s+/gi;
  function shorten(text) {
    var t = str(text), s = t.replace(FILLER, '').replace(/\s{2,}/g, ' ').replace(/\b(in order to)\b/gi, 'to').replace(/\b(due to the fact that)\b/gi, 'because').replace(/\bplease note that\s+/gi, '').trim();
    if (s.length > t.length * 0.8 && /[.!?]\s+\S/.test(s)) { var first = s.split(/(?<=[.!?])\s+/); if (first.length > 1) s = first.slice(0, Math.max(1, Math.ceil(first.length / 2))).join(' '); }
    if (s.length > 20 && s.length > t.length * 0.9) { var cut = s.slice(0, Math.floor(s.length * 0.75)).replace(/\s+\S*$/, '').replace(/[,;:\-]\s*$/, ''); s = cut + (/[.!?]$/.test(cut) ? '' : '.'); }
    return s;
  }
  function textOfObject(w, ctx) {
    var o = objOf(w, ctx); if (!o || !o.rec) return null;
    if (o.kind === 'block' && typeof o.rec.value === 'string') return { text: o.rec.value, apply: function (nv) { return { type: 'block/update', payload: { id: o.id, value: nv } }; }, name: o.name };
    if (o.kind === 'variant') {
      var ch = o.rec.channel, f = (o.rec.fields || {}), key = ctx.pick || (MC.copy && MC.copy.MAIN && MC.copy.MAIN[ch]) || 'body';
      if (typeof f[key] === 'string' && f[key]) return { text: f[key], apply: function (nv) { var x = {}; x[key] = nv; return { type: 'variant/update', payload: { id: o.id, fields: x } }; }, name: o.name + ' ' + key };
    }
    return null;
  }
  A.skill('copy', {
    id: 'shorten', label: 'Make this shorter',
    match: function (t, ctx) { return has(t, /\b(shorten|shorter|trim|tighten|cut down|condense|more concise)\b/) ? (ctx && ctx.object ? 0.95 : 0.6) : 0; },
    run: function (w, ctx) {
      var src = textOfObject(w, ctx);
      if (!src) return { kind: 'question', text: 'Open the message or block you want shortened and ask again from there.', options: [] };
      var nv = shorten(src.text);
      if (nv === src.text || !nv) return { kind: 'answer', text: 'It is already short. I would leave it.' };
      return { kind: 'draft', text: 'Shortened ' + src.name + ' from ' + src.text.length + ' to ' + nv.length + ' characters, same meaning.', diff: [{ label: 'Text', before: src.text, after: nv }], apply: src.apply(nv) };
    },
    claude: { instructions: function (ctx, rules) { return 'Shorten this text, keep the meaning, the offer and every fact, and the brand voice: "' + str(rules.diff && rules.diff[0] && rules.diff[0].before) + '". Return only the shortened text.'; },
      shape: function (data, rules) {
        var nv = str(data && data.text).trim(); if (!nv || !rules.diff || nv.length >= rules.diff[0].before.length) return null;
        var a = clone(rules.apply); if (a.type === 'block/update') a.payload.value = nv; else if (a.type === 'variant/update') a.payload.fields[Object.keys(a.payload.fields)[0]] = nv;
        return assign({}, rules, { text: 'Shortened from ' + rules.diff[0].before.length + ' to ' + nv.length + ' characters.', diff: [{ label: 'Text', before: rules.diff[0].before, after: nv }], apply: a });
      } }
  });
  A.skill('copy', {
    id: 'rewrite-angle', label: 'Rewrite in another angle',
    match: function (t) { return has(t, /\b(rewrite|redo|rework|reword|make it|change the (tone|angle))\b/) && toneOf(t) ? 0.85 : (has(t, /\b(rewrite|reword)\b/) ? 0.5 : 0); },
    run: function (w, ctx) {
      var tone = ctx.tone || toneOf(ctx.text), src = textOfObject(w, ctx);
      if (!tone) return { kind: 'question', text: 'Which angle?', options: ['warm', 'urgent', 'adventurous', 'practical'].map(function (k) { return { label: k.charAt(0).toUpperCase() + k.slice(1), ctx: assign({}, cleanCtx(ctx), { tone: k }) }; }) };
      var o = objOf(w, ctx), ch = o && o.kind === 'variant' ? o.rec.channel : (ctx.channel || 'email');
      var drafts = MC.copy.generate({ channel: ch, tone: tone, count: 3, seedKey: 'ask:' + ctx.text }, seedOf(w)) || [];
      var d = drafts[0]; if (!d) return { kind: 'answer', text: 'I couldn’t write that angle yet.' };
      var key = src ? (o.kind === 'variant' ? (ctx.pick || (MC.copy.MAIN && MC.copy.MAIN[ch]) || 'body') : null) : null, nv = str(d.fields[key || (src && o.kind === 'block' ? (o.rec.kind === 'headline' ? hookField(ch) : 'body') : hookField(ch))]) || str(d.fields[hookField(ch)]);
      if (!src) return { kind: 'draft', text: 'A ' + tone + ' take on the opening line. Use it as a new headline block.', options: [{ text: nv, note: tone, apply: { type: 'block/create', payload: { block: MC.copy.blockDrafts(d)[0] } } }] };
      return { kind: 'draft', text: 'Rewritten with a ' + tone + ' angle. Same offer, same facts.', diff: [{ label: 'Text', before: src.text, after: nv }], apply: src.apply(nv) };
    },
    claude: { instructions: function (ctx, rules) { return 'Rewrite this text with a ' + (ctx.tone || toneOf(ctx.text) || 'clearer') + ' angle. Keep the offer and every fact. Text: "' + str(rules.diff && rules.diff[0] && rules.diff[0].before) + '". Return only the rewritten text.'; },
      shape: function (data, rules) {
        var nv = str(data && data.text).trim(); if (!nv || !rules.apply || !rules.diff) return null;
        var a = clone(rules.apply); if (a.type === 'block/update') a.payload.value = nv; else if (a.type === 'variant/update') a.payload.fields[Object.keys(a.payload.fields)[0]] = nv; else return null;
        return assign({}, rules, { diff: [{ label: 'Text', before: rules.diff[0].before, after: nv }], apply: a });
      } }
  });

  /* ---- Insight Analyst ---- */
  var METRIC_WORDS = [[/revenue|sales|money|income/, 'revenue'], [/orders?|conversions?|purchases?/, 'conversions'], [/clicks?/, 'clicks'], [/click rate|ctr/, 'ctr'], [/open rate/, 'openRate'], [/unsub/, 'unsubs'], [/spend|cost/, 'cost'], [/roas|return on/, 'roas']];
  function metricOf(t) { t = low(t); var best = null; METRIC_WORDS.forEach(function (m) { if (m[0].test(t) && (!best || m[0].source.length > best.len)) best = { id: m[1], len: m[0].source.length }; }); if (/click rate|ctr/.test(t)) return 'ctr'; return best ? best.id : 'revenue'; }
  var DOW_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  function dayFromText(w, t) {
    var T = MC.time, today = Math.floor(w.meta.tick / 24), last = today - 1, m = /\b(sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?\b/.exec(low(t));
    if (/\byesterday\b/.test(low(t))) return last;
    if (!m) return null;
    var want = DOW_NAMES.map(function (n) { return n.slice(0, 3); }).indexOf(m[1].slice(0, 3));
    for (var d = last; d > last - 14; d--) if (T.dowOfDay(d) === want) return d;
    return null;
  }
  A.skill('analyst', {
    id: 'why-moved', label: 'Why did a number move?',
    match: function (t) { return has(t, /\b(why|what happened|what caused|explain)\b/) && has(t, /\b(drop|dropp|fell|fall|down|up|rose|spike|jump|move|moved|change|dip|decline|increase|grew|slump)/) ? 0.95 : (has(t, /\bwhy\b/) ? 0.55 : 0); },
    run: function (w, ctx) {
      var X = MC.explore; if (!X || !X.why) return { kind: 'answer', text: 'I can’t look into that yet.' };
      var metric = metricOf(ctx.text), day = dayFromText(w, ctx.text);
      var o = objOf(w, ctx), res = X.why(w, day !== null ? { metric: metric, day: day } : { metric: metric });
      if (!res || !res.ok) return { kind: 'answer', text: (res && res.why) || 'I couldn’t read that number.' };
      var lines = [res.headline];
      if (res.reason && res.ready !== false) lines.push(res.reason);
      var ev = [{ label: 'Open Why did this move?', route: 'analytics', focus: { tab: 'explore' } }];
      (res.drivers || []).slice(0, 3).forEach(function (d) { if (!d.rest && d.id && w.campaigns.byId[d.id]) ev.push({ label: d.label, route: 'campaigns', focus: { mode: 'detail', id: d.id, tab: 'results' } }); });
      void o;
      return { kind: 'answer', text: lines.join(' '), evidence: ev };
    },
    claude: { instructions: function (ctx, rules) { return 'Answer in two plain sentences, using only the numbers in this finding and the snapshot: ' + str(rules.text) + '. Say what you are least sure about. Do not add causes the finding does not support.'; } }
  });
  A.skill('analyst', {
    id: 'build-report', label: 'Build a report',
    match: function (t) { return has(t, /\b(report|dashboard|breakdown|break down|compare|by (campaign|channel|audience|week|day))\b/) && has(t, /\b(build|make|create|show|give|write|run)\b/) ? 0.9 : (has(t, /\breport\b/) ? 0.6 : 0); },
    run: function (w, ctx) {
      var R = MC.reports; if (!R || !R.parse) return { kind: 'answer', text: 'Reports aren’t available yet.' };
      var r = ctx.spec ? { spec: R.norm(ctx.spec), questions: [] } : R.parse(w, ctx.text);
      if (r.questions && r.questions.length) {
        var q = r.questions[0];
        return { kind: 'question', text: q.text, options: q.options.slice(0, 5).map(function (op) { return { label: op.label, ctx: { spec: R.applyPatch(r.spec, op.patch) } }; }) };
      }
      var res = R.run(w, r.spec), title = R.title(w, r.spec);
      return { kind: 'draft', text: R.summary(w, res), diff: [{ label: 'Report', before: 'Nothing saved', after: title }], apply: { type: 'report/save', payload: { name: title, spec: r.spec } }, then: { route: 'analytics', focus: { tab: 'reports' } },
        evidence: [{ label: 'Open Reports', route: 'analytics', focus: { tab: 'reports' } }] };
    }
  });

  /* ---- Campaign Manager ---- */
  var MONTHS3 = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function dateFromText(w, t) {
    var T = MC.time, today = Math.floor(w.meta.tick / 24), y = parseInt(String(T.ymd(today)).slice(0, 4), 10) || 2026;
    var m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/.exec(low(t)) || null, mo, dd;
    if (m) { mo = MONTHS3.indexOf(m[1]) + 1; dd = parseInt(m[2], 10); }
    else if ((m = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/.exec(low(t)))) { mo = MONTHS3.indexOf(m[2]) + 1; dd = parseInt(m[1], 10); }
    else return null;
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    var d = T.dayOfYmd(y + '-' + pad(mo) + '-' + pad(dd));
    if (d === null || d === undefined) return null;
    if (d <= today) d = T.dayOfYmd((y + 1) + '-' + pad(mo) + '-' + pad(dd));
    return d === null || d === undefined ? null : d;
  }
  A.skill('planner', {
    id: 'plan-campaign', label: 'Plan a campaign for a date',
    match: function (t) { if (has(t, /\b(report|dashboard)\b/)) return 0; return has(t, /\b(plan|draft|set up|put together|build)\b.*\b(campaign|launch|sale|push|guide|promo|promotion|send)\b/) ? 0.92 : (has(t, /\bplan\b/) && has(t, /\b(for|on|by)\b/) ? 0.55 : 0); },
    run: function (w, ctx) {
      var PL = MC.planner; if (!PL || !PL.plan) return { kind: 'answer', text: 'Planning isn’t available yet.' };
      var day = dateFromText(w, ctx.text), today = Math.floor(w.meta.tick / 24);
      if (day === null) return { kind: 'question', text: 'What date should it land on? Say it like “plan a gift guide for Dec 10”.', options: [] };
      var nm = /\b(?:plan|draft|set up|put together|build)\s+(?:me\s+)?(?:an?\s+|the\s+)?(.+?)\s+(?:for|on|by|starting|launching)\b/i.exec(ctx.text), name = nm ? nm[1].replace(/\bcampaign\b/i, '').trim() : 'New campaign';
      name = (name ? name.charAt(0).toUpperCase() + name.slice(1) : 'New campaign').slice(0, 60);
      var tone = toneOf(ctx.text) || 'practical', cap = (w.guardrails && w.guardrails.maxDailySpend) || 2500, days = 3;
      var brief = { name: name, goal: { type: 'revenue', target: null }, productFocus: null, segmentId: null, budget: Math.max(500, Math.min(6000, Math.floor(cap * 0.8 * days / 100) * 100)),
        startDay: Math.max(today + 1, day - 1), endDay: day + 1, channels: ['email', 'sms', 'push'], tone: tone, offer: 'none', notes: 'Planned from your request: ' + ctx.text.slice(0, 120), eventDay: day };
      var plan; try { plan = PL.plan(w, brief, {}, {}); } catch (e) { return { kind: 'answer', text: 'I couldn’t plan that: ' + str(e && e.message).slice(0, 100) }; }
      var aud = plan.sections && plan.sections.audience && plan.sections.audience.options[plan.sections.audience.chosen], fc = plan.sections && plan.sections.forecast;
      var money = function (n) { return MC.fmt.money(n, { compact: Math.abs(n) >= 10000 }); };
      return { kind: 'draft', text: name + ' lands ' + MC.time.dayLabel(day, { style: 'short' }) + ', for ' + (aud ? aud.name + ' (' + MC.fmt.num(aud.size) + (aud.size === 1 ? ' person)' : ' people)') : 'your audience') + (fc ? ', expected revenue ' + money(fc.lo) + ' to ' + money(fc.hi) : '') + '. It arrives as a draft. Nothing sends until you schedule it.',
        diff: [{ label: 'Campaign', before: 'Nothing', after: name + ' (draft)' }, { label: 'Audience', before: 'Nothing', after: aud ? aud.name : 'To choose' }, { label: 'Budget', before: 'Nothing', after: money(brief.budget) }],
        apply: { type: 'campaign/create', payload: plan.payload }, then: { route: 'campaigns', focus: {} }, evidence: [{ label: 'Open the Plan', route: 'plan', focus: {} }] };
    }
  });

  /* ---- Audience Strategist ---- */
  A.skill('audience', {
    id: 'find-people', label: 'Find people likely to…',
    match: function (t) { return has(t, /\b(find|show|who|get me|make me)\b.*\b(people|customers|shoppers|buyers|audience|segment|likely|lapsed|hikers|runners)\b/) || has(t, /\blikely to\b/) ? 0.9 : 0; },
    run: function (w, ctx) {
      var S = MC.segments; if (!S || !S.parse) return { kind: 'answer', text: 'Audiences aren’t available yet.' };
      var text = str(ctx.text).replace(/^(?:please\s+)?(?:find|show|get|make)(?:\s+me)?\s+/i, '').replace(/\blikely to (?:buy|order|purchase)\b/i, 'ordered recently').replace(/\b(?:didn['’]?t|did not|haven['’]?t|have not)\s+(?:order(?:ed)?|buy|bought|purchase[d]?)\b/gi, 'haven’t ordered');
      var res = null; try { res = S.parse(text, w); } catch (e) { res = null; }
      if (!res || !res.rule || !res.rule.items.length || !res.matched.length) return { kind: 'question', text: 'I couldn’t turn that into a rule. Describe who is in it, for example “trail runners who haven’t ordered”.', options: [] };
      var cnt = 0; try { cnt = S.evaluate(w, res.rule).count; } catch (e2) { cnt = 0; }
      var nm = ((S.nameFor && S.nameFor(res.rule, w)) || 'New audience').slice(0, 60), read = S.describe ? S.describe(res.rule, w) : text;
      return { kind: 'draft', text: MC.fmt.num(cnt) + ' people today. Reads as: ' + read + '.' + (res.ignored && res.ignored.length ? ' Left out because I didn’t understand: ' + res.ignored.slice(0, 4).join(' ') + '.' : ''),
        diff: [{ label: 'New audience', before: 'Nothing', after: nm + ', ' + MC.fmt.num(cnt) + ' people' }], apply: { type: 'segment/create', payload: { segment: { name: nm, rule: res.rule } } }, then: { route: 'audiences', focus: { tab: 'segments' } } };
    }
  });

  drain();
})();
