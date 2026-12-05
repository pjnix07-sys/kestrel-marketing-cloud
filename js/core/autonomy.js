/* Marketing Cloud - MC.autonomy (Phase 7, lane N3): the autonomy dial, "Done by agents", the audit log that names agents,
   the policy matrix with "can they?" and the 30-day simulator, reversion metrics, and connection health with schema drift.

   Autonomy migrates the Phase 1 policy, it does not fork it: the five action classes are MC.guardrails.POLICY_KEYS, the stored state
   is world.policy (see the note above G.LEVELS in js/core/guardrails.js), and the runtime gate is MC.guardrails.policyGate.
   This file adds the logged actions that set a level (autonomy/set), acknowledge the first-run defaults (autonomy/ack) and decide
   schema drift (connection/baseline, connection/driftResolve), plus pure read functions over the world.
   Everything here is a pure function of the world passed in: no clock, no randomness, no store access. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var A = MC.autonomy = MC.autonomy || {};

  function GR() { return MC.guardrails; }
  function C() { return MC.catalog; }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function assign(a) { for (var i = 1; i < arguments.length; i++) { var s = arguments[i]; if (s) for (var k in s) if (Object.prototype.hasOwnProperty.call(s, k)) a[k] = s[k]; } return a; }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function stamp(t) { return MC.fmt && MC.fmt.stamp ? MC.fmt.stamp(t) : String(t); }
  function money(n) { return MC.fmt && MC.fmt.money ? MC.fmt.money(n) : '$' + Math.round(n); }

  /* ======================= the dial ======================= */
  A.LEVELS = function () { return GR().LEVELS; };
  A.classes = function () { return GR().POLICY_KEYS; };
  A.levelLabel = function (id) { var l = GR().LEVELS.filter(function (x) { return x.id === id; })[0]; return l ? l.label : String(id || ''); };
  // [{key, cls, kind, level, label, source, limit?}] for a goal (mission id) or the workspace.
  A.dial = function (world, goalId) {
    var eff = GR().policy(world, goalId || null);
    return GR().POLICY_KEYS.map(function (k) {
      return { key: k.key, cls: k.cls, label: k.label, kind: k.kind, level: eff.level[k.key], source: eff.source[k.key], limit: k.kind === 'money' ? eff.spend : undefined,
        plain: A.levelPlain(k, eff.level[k.key], eff) };
    });
  };
  A.levelPlain = function (k, level, eff) {
    var what = { send: 'send what you have approved', copy: 'publish new copy', audiences: 'create or change audiences', budgets: 'change budgets', spend: 'spend new money' }[k.key];
    if (level === 'off') return 'Agents won’t ' + what + ', and won’t suggest it either.';
    if (level === 'suggest') return 'Agents suggest it and wait for you.';
    var lim = k.key === 'spend' ? (eff && eff.spend > 0 ? ' up to ' + money(eff.spend) + ' a day' : ' (set a daily limit; at $0 every spend still asks)') : '';
    if (level === 'tell') return 'Agents ' + what + lim + ', then show it in Done by agents with Undo.';
    return 'Agents ' + what + lim + ' without a notification. It stays in the audit log.';
  };
  // First-run: the default is stated once, in plain words, until someone acknowledges or changes it.
  A.firstRun = function (world) { return !(world && world.autonomy && world.autonomy.ack) && !(world && world.policy && world.policy.ver); };
  A.defaultStatement = function () {
    return 'Until you change this, agents send what you have already approved and tell you, and anything new (copy, audiences, budgets, spend) waits for you.';
  };
  A.summary = function (world, goalId) {
    var d = A.dial(world, goalId), by = { off: [], suggest: [], tell: [], quiet: [] };
    d.forEach(function (x) { by[x.level].push(x.cls.toLowerCase()); });
    function list(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
    var out = [];
    ['quiet', 'tell', 'suggest', 'off'].forEach(function (lv) { if (by[lv].length) out.push(A.levelLabel(lv) + ': ' + list(by[lv])); });
    return out.join('. ') + '.';
  };

  C().define('autonomy/set', {
    by: ['user'],
    label: 'Set an autonomy level',
    entity: function (p) { return p && p.scope && p.scope !== 'workspace' ? { kind: 'mission', id: p.scope } : undefined; },
    validate: function (world, p, ctx) {
      var ws = !p || p.scope === 'workspace';
      var perm = ws ? 'settings' : 'approve';
      if (ctx.user && !C().can(ctx.by, perm)) { var x = C().persona(ctx.by); return (x ? x.role + 's' : 'This role') + ' can’t change ' + (ws ? 'the workspace autonomy' : 'what agents may do on a goal') + '.'; }
      if (!ws && !(world.missions && world.missions.byId[p.scope])) return 'That goal no longer exists.';
      if (!GR().policyKey(p.key)) return 'Unknown action class ' + p.key + '.';
      if (p.level === null) return ws ? 'The workspace default needs a level.' : null;
      if (GR().LEVEL_RANK[p.level] === undefined) return 'Choose Off, Suggest, Do and tell me, or Do quietly.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var P = world.policy || { workspace: {}, goals: {} }, ws = p.scope === 'workspace';
      var cur = assign({}, ws ? P.workspace : (P.goals || {})[p.scope]), k = GR().policyKey(p.key);
      if (p.level === null) { delete cur[p.key]; delete cur[p.key + 'Level']; }
      else {
        cur[p.key + 'Level'] = p.level;
        if (k.kind === 'bool') cur[p.key] = GR().levelDoes(p.level);
        else if (cur[p.key] === undefined) cur[p.key] = world.policy && world.policy.workspace && world.policy.workspace[p.key] !== undefined ? world.policy.workspace[p.key] : GR().POLICY_DEFAULTS[p.key];
      }
      var goals = assign({}, P.goals);
      if (!ws) { if (Object.keys(cur).length) goals[p.scope] = cur; else delete goals[p.scope]; }
      world.policy = { workspace: ws ? cur : assign({}, P.workspace), goals: goals, ver: (P.ver || 0) + 1, updatedBy: ctx.origin, updatedTick: ctx.tick };
    },
    inverse: function () { return []; },
    describe: function (world, p) {
      var k = GR().policyKey(p.key), where = p.scope === 'workspace' ? 'the workspace' : 'this goal';
      if (p.level === null) return 'You set ' + where + ' back to the workspace default for ' + (k ? k.cls.toLowerCase() : p.key);
      return 'You set ' + (k ? k.cls.toLowerCase() : p.key) + ' to “' + A.levelLabel(p.level) + '” on ' + where;
    }
  });

  C().define('autonomy/ack', {
    by: ['user'],
    label: 'Accept the default autonomy',
    validate: function (world, p, ctx) { return ctx.user && !C().can(ctx.by, 'settings') ? 'Only an admin can accept the workspace defaults.' : null; },
    reduce: function (world, p, ctx) { world.autonomy = assign({}, world.autonomy, { ack: true, ackTick: ctx.tick, ackBy: ctx.by || null }); },
    inverse: function () { return []; },
    describe: function () { return 'You accepted the recommended autonomy defaults'; }
  });

  /* ======================= Done by agents ======================= */
  // Changes agents made on their own, newest first. Each carries when Undo ends (a time) or why it can't be undone.
  A.undoState = function (world, p) {
    if (p.status === 'undone') return { state: 'done', text: 'Undone ' + stamp(p.undoneTick), until: null };
    var rt = MC.runtime && MC.runtime.undoCheck ? MC.runtime.undoCheck(world, p.id) : { ok: !!(p.inverse && p.inverse.length) };
    var until = isNum(p.undoUntil) ? p.undoUntil : null;
    if (rt.expired) return { state: 'expired', text: 'Permanent since ' + stamp(p.undoUntil), until: until };
    if (!rt.ok) return { state: 'blocked', text: rt.reason || 'This can’t be undone.', until: until };
    if (!(p.inverse && p.inverse.length)) return { state: 'blocked', text: 'Nothing to undo for this change.', until: until };
    return { state: 'available', text: until === null ? 'Undo available' : 'Undo until ' + stamp(until), until: until };
  };
  A.done = function (world, opts) {
    opts = opts || {};
    var P = world.proposals, out = [];
    if (!P) return out;
    (P.order || []).forEach(function (id) {
      var p = P.byId[id];
      if (!p || !p.autonomy) return;                       // only what ran under the dial
      if (p.status !== 'auto' && !(p.status === 'undone' && p.autonomy)) return;
      if (p.autonomy.level === 'quiet' && !opts.includeQuiet) return;
      var u = A.undoState(world, p);
      out.push({ id: p.id, title: p.title, agentId: p.agentId, tick: p.appliedTick !== null && p.appliedTick !== undefined ? p.appliedTick : p.decidedTick,
        level: p.autonomy.level, classes: p.autonomy.classes || [], target: p.target || null, reason: p.rationale || '', undo: u });
    });
    return out;
  };

  /* ======================= reversion and override metrics (per agent, per class) ======================= */
  // Reversion rate = undone / (kept + undone) for changes that ran on their own. Over 5% on a class proposes a lower level.
  A.reversion = function (world) {
    var P = world.proposals, by = {};
    ((P && P.order) || []).forEach(function (id) {
      var p = P.byId[id];
      if (!p || !p.autonomy || (p.status !== 'auto' && p.status !== 'undone')) return;
      (p.autonomy.classes.length ? p.autonomy.classes : ['other']).forEach(function (c) {
        var k = p.agentId + '|' + c, r = by[k] = by[k] || { agentId: p.agentId, cls: c, ran: 0, undone: 0 };
        r.ran++; if (p.status === 'undone') r.undone++;
      });
    });
    return Object.keys(by).sort().map(function (k) { var r = by[k]; r.rate = r.ran ? r.undone / r.ran : 0; return r; });
  };
  A.reversionProposals = function (world, goalId) {
    var eff = GR().policy(world, goalId || null), out = [];
    A.reversion(world).forEach(function (r) {
      if (r.rate <= 0.05 || r.ran < 3 || !eff.level[r.cls] || !GR().levelDoes(eff.level[r.cls])) return;
      var k = GR().policyKey(r.cls);
      out.push({ key: r.cls, agentId: r.agentId, rate: r.rate, ran: r.ran, undone: r.undone, to: 'suggest',
        text: Math.round(r.rate * 100) + '% of ' + k.cls.toLowerCase() + ' changes by ' + (C().agentName ? C().agentName(r.agentId) : r.agentId) + ' were undone (' + r.undone + ' of ' + r.ran + '). Consider setting ' + k.cls + ' to Suggest.' });
    });
    return out;
  };

  /* ======================= audit log that names agents ======================= */
  var ENTITY_SLICE = { campaign: 'campaigns', variant: 'variants', segment: 'segments' };
  function entityLabel(world, e) {
    if (!e || !e.id) return null;
    var sl = ENTITY_SLICE[e.kind], x = sl && world[sl] && world[sl].byId[e.id];
    if (x && x.name) return x.name;
    if (e.kind === 'mission') { var m = world.missions && world.missions.byId[e.id]; return m ? (m.title || m.goalText || m.id) : e.id; }
    if (e.kind === 'guardrails') return 'Guardrails';
    return e.id;
  }
  function route(e) {
    if (!e) return null;
    if (e.kind === 'campaign') return { route: 'campaigns', focus: { mode: 'detail', id: e.id, tab: 'overview' } };
    if (e.kind === 'variant') return { route: 'content', focus: { variantId: e.id } };
    if (e.kind === 'segment') return { route: 'audiences', focus: { tab: 'segments', segmentId: e.id } };
    if (e.kind === 'mission') return { route: 'missions', focus: e.id };
    return null;
  }
  function entityOfAction(world, type, payload) {
    var def = C().get(type), e = null;
    try { e = def && def.entity ? def.entity(payload || {}, []) : null; } catch (x) { e = null; }
    if (!e && payload) {
      if (payload.campaignId) e = { kind: 'campaign', id: payload.campaignId };
      else if (/^campaign\//.test(type) && typeof payload.id === 'string') e = { kind: 'campaign', id: payload.id };
      else if (/^segment\//.test(type) && typeof payload.id === 'string') e = { kind: 'segment', id: payload.id };
      else if (/^variant\//.test(type) && typeof payload.id === 'string') e = { kind: 'variant', id: payload.id };
    }
    return e && e.id ? e : null;
  }
  function objOf(world, e) { return e ? { kind: e.kind, id: e.id, label: entityLabel(world, e), route: route(e) } : null; }
  function personRole(by) { var x = by && C().persona(by); return x ? x.role : ''; }
  function describeSafe(world, a) { try { return C().describe(world, a); } catch (e) { return a.type; } }

  // Every logged action, and every action an agent applied, as one list, newest first. Person rows come from the action log,
  // agent rows from applied proposals (one row per catalog action). Each says who, what, to what, before/after, why, and Undo.
  A.audit = function (world) {
    var rows = [], log = world.log || [];
    log.forEach(function (e) {
      var def = C().get(e.type), e2 = entityOfAction(world, e.type, e.payload);
      rows.push({ id: 'l' + e.seq, tick: e.tick, kind: 'person', actor: e.by ? C().personaName(e.by) : 'You', actorId: e.by ? 'person:' + e.by : 'person:you', role: personRole(e.by),
        type: e.type, label: def ? def.label : e.type, text: describeSafe(world, { type: e.type, payload: e.payload }), object: objOf(world, e2),
        diff: (e.diff || []).map(function (d) { return { label: d.k, before: d.before, after: d.after }; }), reason: e.note || '', undo: null, proposalId: null });
    });
    var P = world.proposals;
    ((P && P.order) || []).forEach(function (id) {
      var p = P.byId[id];
      if (!p || (p.status !== 'auto' && p.status !== 'applied' && p.status !== 'undone')) return;
      if (p.appliedTick === null || p.appliedTick === undefined) return;
      var name = C().agentName ? C().agentName(p.agentId) : p.agentId, u = A.undoState(world, p);
      var how = p.status === 'auto' ? 'on its own (' + A.levelLabel(p.autonomy ? p.autonomy.level : 'tell') + ')' : 'after ' + (p.decidedBy ? C().personaName(p.decidedBy) : 'you') + ' approved';
      (p.actions || []).forEach(function (a, i) {
        var e2 = entityOfAction(world, a.type, a.payload) || (p.target && p.target.id ? p.target : null), def = C().get(a.type);
        rows.push({ id: 'p' + p.id + '#' + i, tick: p.appliedTick, kind: 'agent', actor: name, actorId: 'agent:' + p.agentId, role: 'Agent',
          type: a.type, label: def ? def.label : a.type, text: describeSafe(world, a).replace(/^You /, name + ' '), object: objOf(world, e2),
          diff: (p.diff || []).filter(function (d) { return d && d.label; }).slice(0, 4), reason: (p.rationale || '') + (how ? ' Ran ' + how + '.' : ''), undo: { pid: p.id, state: u.state, text: u.text, until: u.until }, proposalId: p.id });
      });
    });
    rows.sort(function (a, b) { return (b.tick - a.tick) || (a.id < b.id ? 1 : -1); });
    return rows;
  };
  A.auditActors = function (rows) {
    var seen = {}, out = [];
    rows.forEach(function (r) { if (!seen[r.actorId]) { seen[r.actorId] = true; out.push({ id: r.actorId, label: r.actor + (r.kind === 'agent' ? ' (agent)' : '') }); } });
    return out.sort(function (a, b) { return a.label < b.label ? -1 : 1; });
  };
  // f: { q, actor ('agent' | 'person' | an actorId), type, object (id) }
  A.auditFilter = function (rows, f) {
    f = f || {};
    var q = String(f.q || '').trim().toLowerCase();
    return rows.filter(function (r) {
      if (f.actor && !(f.actor === r.kind || f.actor === r.actorId)) return false;
      if (f.type && r.type !== f.type) return false;
      if (f.object && !(r.object && r.object.id === f.object)) return false;
      if (q && (r.actor + ' ' + r.text + ' ' + r.label + ' ' + (r.object ? r.object.label : '') + ' ' + r.reason).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  };
  function csvCell(v) { var s = v == null ? '' : String(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  A.auditCsv = function (rows) {
    var head = ['When', 'Who', 'Kind', 'Action', 'What', 'Object', 'Before and after', 'Why', 'Undo'];
    return [head.map(csvCell).join(',')].concat(rows.map(function (r) {
      return [stamp(r.tick), r.actor, r.kind === 'agent' ? 'Agent' : 'Person', r.label, r.text, r.object ? r.object.label : '',
        r.diff.map(function (d) { return d.label + ': ' + d.before + ' -> ' + d.after; }).join('; '), r.reason, r.undo ? r.undo.text : ''].map(csvCell).join(',');
    })).join('\r\n') + '\r\n';
  };
  // Filter state <-> the part of the hash after the section: audit?actor=agent&q=budget
  A.filterToQuery = function (f) {
    var p = [];
    ['actor', 'type', 'object', 'q'].forEach(function (k) { if (f && f[k]) p.push(k + '=' + encodeURIComponent(f[k])); });
    return p.join('&');
  };
  A.filterFromQuery = function (s) {
    var f = {}, i = String(s || '').indexOf('?');
    if (i < 0) return f;
    String(s).slice(i + 1).split('&').forEach(function (kv) {
      var j = kv.indexOf('='), k = j < 0 ? kv : kv.slice(0, j);
      if (['actor', 'type', 'object', 'q'].indexOf(k) >= 0 && j >= 0) { try { f[k] = decodeURIComponent(kv.slice(j + 1)); } catch (e) { /* skip */ } }
    });
    return f;
  };

  /* ======================= "can they?" and the policy matrix ======================= */
  var PERM_TEXT = {
    approve: 'approve or dismiss agent suggestions, undo changes, and set what agents may do on a goal',
    settings: 'change workspace settings, including the workspace autonomy levels',
    copy: 'write and edit content', review: 'review content', legal: 'give legal approval', schedule: 'schedule campaigns',
    check: 'run pre-send checks', submit: 'submit content for review'
  };
  A.PERMS = ['approve', 'settings', 'copy', 'review', 'legal', 'schedule', 'check', 'submit'];
  A.permText = function (perm) { return PERM_TEXT[perm] || perm; };
  A.people = function () { return C().PERSONAS.map(function (x) { return { id: x.id, name: x.name, role: x.role, perms: x.perms.slice() }; }); };
  // One person, one action class (and optionally a goal): the plain answer and who would have to decide.
  A.canThey = function (world, personId, key, goalId) {
    var x = C().persona(personId), k = GR().policyKey(key);
    if (!x || !k) return { can: false, text: 'Choose a person and an action.' };
    var eff = GR().policy(world, goalId || null), lv = eff.level[key], first = x.name.split(' ')[0];
    var canApprove = C().can(personId, 'approve'), canSettings = C().can(personId, 'settings');
    var lines = [];
    if (lv === 'off') lines.push('Agents won’t ' + (A.levelPlain(k, 'off', eff).replace(/^Agents won’t /, '').replace(/, and won’t suggest it either\.$/, '')) + ', so there is nothing for ' + first + ' to approve.');
    else if (lv === 'suggest') lines.push('Agents suggest ' + k.cls.toLowerCase() + ' changes and wait. ' + first + (canApprove ? ' can approve them.' : ' can’t approve them (needs the approve permission), so it waits for someone who can.'));
    else lines.push('Agents do ' + k.cls.toLowerCase() + ' changes ' + (lv === 'quiet' ? 'quietly' : 'and tell you') + '. ' + first + (canApprove ? ' can undo them while Undo is open.' : ' can see them but can’t undo them.'));
    lines.push(first + (canSettings ? ' can change the workspace level for ' : ' can’t change the workspace level for ') + k.cls.toLowerCase() + (canApprove ? ' and can set it for a single goal.' : ', and can’t set it for a goal either.'));
    return { can: canApprove, person: x, level: lv, canChangeWorkspace: canSettings, canChangeGoal: canApprove, text: lines.join(' ') };
  };
  // Role x permission matrix: rows people, columns permissions.
  A.matrix = function () {
    return { perms: A.PERMS.map(function (p) { return { id: p, text: PERM_TEXT[p] }; }), people: A.people().map(function (x) { return { id: x.id, name: x.name, role: x.role, has: A.PERMS.map(function (p) { return x.perms.indexOf(p) >= 0; }) }; }) };
  };

  /* ======================= "run this policy on the last 30 days" ======================= */
  // levels: { send: 'tell', copy: 'suggest', ... } (a hypothetical workspace policy; missing keys keep today's). Returns how many of
  // the proposals made in the window would have run on their own, asked first, or been dropped, against what actually happened.
  A.simulate = function (world, levels, opts) {
    opts = opts || {};
    var days = opts.days || 30, now = world.meta.tick, from = now - days * 24, P = world.proposals, hypo = JSON.parse(JSON.stringify(world.policy || { workspace: {}, goals: {} }));
    hypo.workspace = hypo.workspace || {}; hypo.goals = {};      // the simulator tests the workspace default; goal overrides are left out on purpose
    sortedKeys(levels || {}).forEach(function (key) {
      var k = GR().policyKey(key), lv = levels[key];
      if (!k || GR().LEVEL_RANK[lv] === undefined) return;
      hypo.workspace[key + 'Level'] = lv;
      if (k.kind === 'bool') hypo.workspace[key] = GR().levelDoes(lv);
    });
    var w2 = assign({}, world, { policy: hypo }), cur = assign({}, world, { policy: assign({}, world.policy, { goals: {} }) });
    var res = { days: days, total: 0, run: 0, quiet: 0, ask: 0, off: 0, today: { run: 0, ask: 0, off: 0 }, moved: [], byClass: {} };
    function judge(w, p) {
      var def = MC.runtime && MC.runtime.def ? MC.runtime.def(p.agentId) : null, ag = world.agents && world.agents.byId[p.agentId];
      var g = GR().policyGate(w, p);
      if (g && g.level === 'off') return { r: 'off', key: g.key };
      var canAuto = ag && ag.autonomy === 'autopilot' && !p.mustQueue && def && ({ low: 0, medium: 1, high: 2 }[p.risk] <= { low: 0, medium: 1, high: 2 }[def.autopilotMaxRisk || 'low']);
      if (g || !canAuto) return { r: 'ask', key: g ? g.key : null };
      return { r: 'run', level: GR().policyRunLevel(w, p).level };
    }
    ((P && P.order) || []).forEach(function (id) {
      var p = P.byId[id];
      if (!p || !isNum(p.tick) || p.tick < from || p.tick > now) return;
      res.total++;
      var a = judge(cur, p), b = judge(w2, p);
      res.today[a.r]++;
      if (b.r === 'run') { res.run++; if (b.level === 'quiet') res.quiet++; } else res[b.r]++;
      GR().policyNeeds(world, p).keys.forEach(function (key) { var c = res.byClass[key] = res.byClass[key] || { run: 0, ask: 0, off: 0 }; c[b.r]++; });
      if (a.r !== b.r && res.moved.length < 8) res.moved.push({ id: p.id, title: p.title, agentId: p.agentId, from: a.r, to: b.r });
    });
    res.text = res.total
      ? 'Over the last ' + days + ' days agents made ' + res.total + ' proposal' + (res.total === 1 ? '' : 's') + '. With these levels ' + res.run + ' would have run on their own, ' + res.ask + ' would have asked you' + (res.off ? ' and ' + res.off + ' would have been dropped' : '') + '. Today’s levels: ' + res.today.run + ' run, ' + res.today.ask + ' ask' + (res.today.off ? ', ' + res.today.off + ' dropped' : '') + '.'
      : 'Agents haven’t made any proposals in the last ' + days + ' days, so there is nothing to compare yet.';
    return res;
  };

  /* ======================= connection health (F23) ======================= */
  // input: { status: 'connected'|'pending'|'error'|'disconnected', lastSyncHoursAgo (null = never), scheduleHours, error }.
  // One status word, always with a reason; "Healthy" is never said while the last sync is older than twice the schedule.
  A.health = function (c) {
    var sched = isNum(c.scheduleHours) && c.scheduleHours > 0 ? c.scheduleHours : 24, age = isNum(c.lastSyncHoursAgo) ? c.lastSyncHoursAgo : null;
    var out = { word: 'Healthy', tone: 'good', reason: '', fresh: '', events: [], fix: null, schedule: sched };
    function ago(h) { return h < 1 ? 'less than an hour ago' : h < 48 ? Math.round(h) + (Math.round(h) === 1 ? ' hour' : ' hours') + ' ago' : Math.round(h / 24) + ' days ago'; }
    out.fresh = age === null ? 'Never synced' : 'Last sync ' + ago(age) + '; syncs about every ' + (sched < 24 ? sched + (sched === 1 ? ' hour' : ' hours') : Math.round(sched / 24) + (sched === 24 ? ' day' : ' days'));
    if (c.status === 'disconnected') { out.word = 'Not connected'; out.tone = 'neutral'; out.reason = 'This source was disconnected, so nothing new comes in.'; out.fix = { label: 'Reconnect', kind: 'reconnect' }; return out; }
    if (c.status !== 'connected') { out.word = 'Needs attention'; out.tone = 'crit'; out.reason = c.error || 'The connection hasn’t been verified yet.'; out.fix = { label: 'Reconnect', kind: 'reconnect' }; out.events.push({ level: 'error', text: out.reason }); return out; }
    if (c.error) { out.word = 'Needs attention'; out.tone = 'crit'; out.reason = 'The last sync failed: ' + c.error; out.fix = { label: 'Sync now', kind: 'sync' }; out.events.push({ level: 'error', text: out.reason }); }
    if (age === null) { if (!c.error) { out.word = 'Waiting'; out.tone = 'neutral'; out.reason = 'Connected, and waiting for the first sync.'; out.fix = { label: 'Sync now', kind: 'sync' }; } }
    else if (age > sched * 2) {
      out.events.push({ level: 'warning', text: 'The last sync was ' + ago(age) + ', more than twice the usual gap.' });
      if (!c.error) { out.word = 'Delayed'; out.tone = 'warn'; out.reason = 'Syncing should happen about every ' + (sched < 24 ? sched + ' hours' : 'day') + ' and the last one was ' + ago(age) + '. Numbers from this source may be out of date.'; out.fix = { label: 'Sync now', kind: 'sync' }; }
    }
    if (c.drift && c.drift.length) {
      out.events.push({ level: 'warning', text: c.drift.length + (c.drift.length === 1 ? ' field changed' : ' fields changed') + ' in the data this source sends.' });
      if (out.word === 'Healthy') { out.word = 'Check fields'; out.tone = 'warn'; out.reason = c.drift.length + (c.drift.length === 1 ? ' field' : ' fields') + ' changed at the source. Decide what to do with ' + (c.drift.length === 1 ? 'it' : 'them') + ' so reports don’t drop data.'; }
    }
    if (out.word === 'Healthy') out.reason = 'Syncing on schedule' + (c.rows ? ', ' + c.rows + ' rows in the last sync' : '') + '.';
    return out;
  };

  /* ---- schema drift: new / gone / renamed fields against an accepted baseline ---- */
  function nameSim(a, b) {
    a = String(a).toLowerCase(); b = String(b).toLowerCase();
    var ta = a.split(/[^a-z0-9]+/).filter(Boolean), tb = b.split(/[^a-z0-9]+/).filter(Boolean), hit = 0;
    ta.forEach(function (t) { if (tb.indexOf(t) >= 0) hit++; });
    return hit / Math.max(ta.length, tb.length, 1);
  }
  // baseline, current: [{ name, type? , count? }]. decisions: world.autonomy.drift. Returns undecided changes only (decided ones are kept in .decided).
  A.drift = function (source, baseline, current, decisions) {
    var bn = {}, cn = {}, out = [];
    (baseline || []).forEach(function (f) { bn[f.name] = f; });
    (current || []).forEach(function (f) { cn[f.name] = f; });
    var gone = Object.keys(bn).filter(function (n) { return !cn[n]; }).sort(), added = Object.keys(cn).filter(function (n) { return !bn[n]; }).sort(), used = {};
    gone.forEach(function (g) {
      var best = null, bs = 0.0;
      added.forEach(function (a) { if (used[a]) return; var s = nameSim(g, a) + (bn[g].count && cn[a].count && Math.abs(bn[g].count - cn[a].count) / Math.max(bn[g].count, cn[a].count) < 0.1 ? 0.5 : 0); if (s > bs) { bs = s; best = a; } });
      if (best && bs >= 0.5) { used[best] = true; out.push({ id: source + ':renamed:' + g, source: source, kind: 'renamed', field: g, to: best, usedBy: (bn[g].usedBy || []) }); }
      else out.push({ id: source + ':gone:' + g, source: source, kind: 'gone', field: g, usedBy: (bn[g].usedBy || []) });
    });
    added.forEach(function (a) { if (!used[a]) out.push({ id: source + ':new:' + a, source: source, kind: 'new', field: a, usedBy: [] }); });
    Object.keys(cn).forEach(function (n) { var b = bn[n]; if (b && b.type && cn[n].type && b.type !== cn[n].type) out.push({ id: source + ':type:' + n, source: source, kind: 'type', field: n, from: b.type, to: cn[n].type, usedBy: b.usedBy || [] }); });
    var dec = decisions || {};
    return { open: out.filter(function (d) { return !dec[d.id]; }).map(function (d) { d.text = A.driftText(d); return d; }), decided: out.filter(function (d) { return !!dec[d.id]; }).map(function (d) { return assign({ decision: dec[d.id] }, d); }) };
  };
  A.driftText = function (d) {
    var used = d.usedBy && d.usedBy.length ? ' Used by ' + d.usedBy.join(', ') + '.' : '';
    if (d.kind === 'renamed') return '“' + d.field + '” looks renamed to “' + d.to + '”.' + used;
    if (d.kind === 'gone') return '“' + d.field + '” is no longer sent.' + used;
    if (d.kind === 'type') return '“' + d.field + '” changed from ' + d.from + ' to ' + d.to + '.' + used;
    return 'New field “' + d.field + '”.';
  };
  // The sample workspace has no live connections, so it shows a worked example from its own clock (a fixture, same shape as a real one).
  A.sampleConnections = function (world) {
    return [
      { id: 'sample-store', provider: 'Shopify store', status: 'connected', lastSyncHoursAgo: 1, scheduleHours: 1, rows: 412,
        baseline: [{ name: 'order_total', usedBy: ['Revenue', 'Average order value'] }, { name: 'email' }, { name: 'sku' }],
        current: [{ name: 'total_price', usedBy: [] }, { name: 'email' }, { name: 'sku' }] },
      { id: 'sample-email', provider: 'Email service', status: 'connected', lastSyncHoursAgo: 9, scheduleHours: 2, rows: 5120, baseline: [{ name: 'opened' }], current: [{ name: 'opened' }] },
      { id: 'sample-sms', provider: 'SMS service', status: 'error', lastSyncHoursAgo: 30, scheduleHours: 6, error: 'The provider rejected the key (401). Paste a new key to continue.', baseline: [], current: [] },
      /* P9-E (M-8): a JSON product feed over HTTPS, discovered by the backend; healthy, so the first thing you see on Sources is a source that works */
      { id: 'sample-feed', provider: 'Product feed (HTTP)', status: 'connected', lastSyncHoursAgo: 2, scheduleHours: 6, rows: 24,
        baseline: [{ name: 'sku' }, { name: 'title' }, { name: 'price' }, { name: 'updated_at' }], current: [{ name: 'sku' }, { name: 'title' }, { name: 'price' }, { name: 'updated_at' }] }
    ];
  };

  C().define('connection/baseline', {
    by: ['user'],
    label: 'Use the current fields as the baseline',
    validate: function (world, p, ctx) {
      if (ctx.user && !C().can(ctx.by, 'settings')) return 'Only an admin can change the field baseline.';
      if (!p || typeof p.source !== 'string' || !p.source || p.source.length > 60) return 'Say which source.';
      if (!Array.isArray(p.fields) || p.fields.length > 400) return 'Send the list of field names (up to 400).';
      return null;
    },
    reduce: function (world, p, ctx) {
      var a = assign({}, world.autonomy), base = assign({}, a.baseline);
      base[p.source] = p.fields.filter(function (f) { return f && typeof f.name === 'string'; }).map(function (f) { return { name: String(f.name).slice(0, 80), type: f.type ? String(f.type).slice(0, 20) : undefined }; });
      a.baseline = base; world.autonomy = a;
    },
    inverse: function () { return []; },
    describe: function (world, p) { return 'You saved the current ' + p.source + ' fields as the baseline'; }
  });
  C().define('connection/driftResolve', {
    by: ['user', 'agent:architect'],   /* P9-E (G-7): the Architect proposes the decision; a person approves */
    label: 'Decide a changed field',
    validate: function (world, p, ctx) {
      if (ctx.user && !C().can(ctx.by, 'settings')) return 'Only an admin can decide what happens to a changed field.';
      if (!p || typeof p.id !== 'string' || !p.id || p.id.length > 160) return 'Say which change.';
      if (['accept', 'map', 'ignore'].indexOf(p.decision) < 0) return 'Choose Accept, Map or Ignore.';
      if (p.decision === 'map' && (typeof p.to !== 'string' || !p.to)) return 'Say which field it maps to.';
      return null;
    },
    reduce: function (world, p, ctx) {
      var a = assign({}, world.autonomy), d = assign({}, a.drift);
      d[p.id] = { decision: p.decision, to: p.to || null, tick: ctx.tick, by: ctx.by || null };
      a.drift = d; world.autonomy = a;
    },
    inverse: function (world, p) { var o = (world.autonomy && world.autonomy.drift || {})[p.id]; return o ? [{ type: 'connection/driftResolve', payload: { id: p.id, decision: o.decision, to: o.to || undefined } }] : [{ type: 'connection/driftReopen', payload: { id: p.id } }]; },
    describe: function (world, p) { return 'You chose to ' + p.decision + ' a changed field (' + p.id.split(':').pop() + ')'; }
  });
  /* P9-E: undoing a drift decision that had none before puts the change back in the queue */
  C().define('connection/driftReopen', {
    by: ['user'], label: 'Reopen a changed field',
    validate: function (world, p) { return p && typeof p.id === 'string' && p.id && p.id.length <= 160 ? null : 'Say which change.'; },
    reduce: function (world, p) { var a = assign({}, world.autonomy), d = assign({}, a.drift); delete d[p.id]; a.drift = d; world.autonomy = a; },
    inverse: function () { return []; },
    describe: function () { return 'You reopened a changed field'; }
  });
  if (C().UNDO_TABLE) { C().UNDO_TABLE['connection/driftResolve'] = ['setting', 'puts the change back in the queue']; C().UNDO_TABLE['connection/driftReopen'] = ['setting', 'applies the earlier decision again']; }
  A.driftDecisions = function (world) { return (world.autonomy && world.autonomy.drift) || {}; };
  A.baselineFor = function (world, source) { return (world.autonomy && world.autonomy.baseline && world.autonomy.baseline[source]) || null; };
})();
