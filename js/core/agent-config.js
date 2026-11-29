/* Marketing Cloud - MC.agentCfg: how each role works for you (Phase 7 wave 2, lane W5; docs F6, F21).
   Per role: custom instructions in plain text read back as rules, a test on the last 30 days before turning them on, sandbox mode
   (proposes only, scored against what actually happened), schedules and quiet periods, a Claude model choice and spend cap, and a
   performance and cost report. Owner: the Planner (lead) keeps the duty "every role's instructions are tested and on".
   Everything reading is a pure function of the world passed in (never MC.store.getState()). State is world.agentCfg =
   { seq, roles: { roleId: { instructions, rules, active, sandbox, schedule, quiet, model, capUsd, tick } },
     sandbox: { seq, entries: [...] }, skips: { roleId: { n, last } } }, changed only by the logged actions agentcfg/set and agentcfg/quiet
   (and, inside an agent run, the two helpers recordSandbox / noteSkip that the runtime calls the way it calls MC.gates.record).

     MC.agentCfg.parse(text)                         -> { lines: [{ text, rule, effect, enforced }], rules, notes }   (the structured readback)
     MC.agentCfg.cfg(world, roleId)                  -> the role's settings with defaults
     MC.agentCfg.screen(world, agentId, draft, t)    -> null | { drop, why } | { draft, mustQueue, sandbox }        (runtime hook, per draft)
     MC.agentCfg.blocked(world, agentId, t)          -> null | { why }   (scheduled runs skip quiet periods and the schedule window)
     MC.agentCfg.test(world, roleId, text, opts)     -> what these instructions would have changed over the last N days (no animation)
     MC.agentCfg.replayDecision(world, proposalId)   -> { then, now, differs, why }   (a past decision under today's rules)
     MC.agentCfg.sandboxScore(world, roleId)         -> sandbox suggestions scored against what actually happened
     MC.agentCfg.report(world, roleId)               -> runs, proposals, accepted, undone, realised impact with range, Claude runs and estimated cost
     MC.agentCfg.aiAllowed(world, agentId)           -> false when the role is set to the standard playbook or is over its spend cap */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var AC = MC.agentCfg = MC.agentCfg || {};
  var assign = Object.assign, EMPTY = [];

  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function str(x) { return typeof x === 'string' ? x : ''; }
  function clean(t) { return str(t).replace(/\s+/g, ' ').trim(); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function money(n) { return MC.fmt && MC.fmt.money ? MC.fmt.money(n) : '$' + Math.round(n); }
  function tryDo(fn, dflt) { try { var r = fn(); return r === undefined ? dflt : r; } catch (e) { return dflt; } }
  function roleOf(agentId) { return MC.team && MC.team.roleOf ? MC.team.roleOf(agentId) : null; }
  function roleTitle(roleId) { var r = MC.team && MC.team.role ? MC.team.role(roleId) : null; return r ? r.title : (roleId || 'The role'); }
  function agentsOf(roleId) { var r = MC.team && MC.team.role ? MC.team.role(roleId) : null; return r ? r.agents : EMPTY; }
  function lc(s) { s = String(s || ''); return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }

  /* ======================= models and cost ======================= */
  // 'auto' is the workspace default (Haiku 5.5); 'rules' never calls Claude for this role. Prices are the client's per-million rates
  // (haiku) and a rough multiple for the larger model; a typical run is about 5,000 tokens in and 700 out. Always shown as an estimate.
  var MODELS = {
    auto: { label: 'Default (Haiku 5.5)', id: null, mult: 1 },
    haiku: { label: 'Haiku 5.5', id: 'claude-haiku-5-5', mult: 1 },
    sonnet: { label: 'Sonnet 5.5', id: 'claude-sonnet-5-5', mult: 3 },
    rules: { label: 'Standard playbook only (no Claude)', id: null, mult: 0 }
  };
  AC.MODELS = MODELS;
  var TOK_IN = 5000, TOK_OUT = 700;
  function runCost(model) {
    var P = (MC.ai && MC.ai.PRICE) || { input: 0.10, output: 0.50 }, m = MODELS[model] || MODELS.auto;
    return (TOK_IN * P.input + TOK_OUT * P.output) / 1e6 * m.mult;
  }
  AC.runCost = runCost;

  /* ======================= reading a sentence into a rule ======================= */
  var KINDS = ['maxDiscount', 'noDiscount', 'noExclaim', 'avoidWord', 'avoidKind', 'avoidChannel', 'minImpact', 'maxPerWeek', 'askFirst', 'weekdays', 'hours'];
  AC.KINDS = KINDS;
  function hour24(h, ap) { h = parseInt(h, 10); if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0; return h; }
  function parseOne(t) {
    var low = clean(t).toLowerCase(), m;
    if (!low) return null;
    if ((m = /\b(?:between|from)\s+(\d{1,2})\s*(am|pm)?\s*(?:and|to|-|until)\s*(\d{1,2})\s*(am|pm)?\b/.exec(low)) && /\b(?:only|just|run|act|work|send|propose|suggest)\b/.test(low)) {
      var a = hour24(m[1], m[2] || (m[4] === 'pm' && +m[1] < 12 && +m[1] < +m[3] ? 'pm' : '')), b = hour24(m[3], m[4]);
      if (a >= 0 && a <= 23 && b >= 1 && b <= 24 && a < b) return { kind: 'hours', from: a, to: b };
    }
    if (/\b(?:only|just)\b.*\bweekdays?\b/.test(low) || /\b(?:no|never|don'?t|do not|not on|avoid|stop)\b.*\bweekends?\b/.test(low)) return { kind: 'weekdays' };
    if ((m = /\b(?:at most|no more than|max(?:imum)?(?: of)?|up to|not more than)\s+(\d{1,2})\s+(?:suggestions?|proposals?|changes?|things?|requests?)\b.*\b(?:a|per|each|every)\s+week\b/.exec(low))) {
      return { kind: 'maxPerWeek', value: Math.max(1, Math.min(50, parseInt(m[1], 10))) };
    }
    if ((m = /\b(?:only|just)\b.*\b(?:propose|suggest|ask|bother|raise|bring|tell)\b.*\b(?:worth|over|above|at least|more than|moving)\s*\$?\s*(\d[\d,]*)/.exec(low))
      || (m = /\b(?:ignore|skip|drop|don'?t (?:propose|suggest|bother)|do not (?:propose|suggest))\b.*\b(?:under|below|less than|smaller than)\s*\$?\s*(\d[\d,]*)/.exec(low))
      || (m = /\b(?:minimum|at least)\b.*\b(?:impact|value|worth)\b.*?\$?\s*(\d[\d,]*)/.exec(low))) {
      var v = parseInt(m[1].replace(/,/g, ''), 10);
      if (v >= 1 && v <= 1000000) return { kind: 'minImpact', value: v };
    }
    if (/\b(?:always\s+)?ask(?:\s+me)?\s+(?:first|before)\b/.test(low) || /\b(?:never|don'?t|do not)\b.*\b(?:act|apply|change|do (?:anything|it))\b.*\b(?:alone|on your own|without (?:asking|me))\b/.test(low)
      || /\bnothing\b.*\bwithout\b.*\b(?:asking|my ok|approval)\b/.test(low)) return { kind: 'askFirst' };
    var pr = MC.prefs && MC.prefs.parse ? MC.prefs.parse(t) : null;
    return pr && KINDS.indexOf(pr.kind) >= 0 ? pr : null;
  }
  function hhmm(h) { return (h < 10 ? '0' : '') + h + ':00'; }
  function effectOf(r) {
    switch (r.kind) {
      case 'maxDiscount': return 'Drops any suggestion with a discount over ' + r.value + '%.';
      case 'noDiscount': return 'Drops any suggestion that includes a discount.';
      case 'noExclaim': return 'Rewrites exclamation marks as full stops in copy it writes.';
      case 'avoidWord': return 'Drops any draft that uses “' + r.word + '”.';
      case 'avoidChannel': return 'Drops any suggestion on ' + (r.channel === 'sms' ? 'text messages' : r.channel) + '.';
      case 'avoidKind': return 'Stops suggesting “' + r.proposalKind + '”.';
      case 'minImpact': return 'Does not suggest changes expected to move less than ' + money(r.value) + '.';
      case 'maxPerWeek': return 'Suggests at most ' + plural(r.value, 'thing') + ' a week.';
      case 'askFirst': return 'Sends every change to you first, even on Autopilot.';
      case 'weekdays': return 'Only runs on weekdays.';
      case 'hours': return 'Only runs between ' + hhmm(r.from) + ' and ' + hhmm(r.to) + '.';
      default: return '';
    }
  }
  // Splits the text into sentences and reads each one; sentences it cannot turn into a rule are kept as guidance and said so.
  AC.parse = function (text) {
    var parts = str(text).split(/[\n;]+|\.\s+|\.$/).map(clean).filter(function (s) { return s.length >= 3; }), lines = [], rules = [], notes = [];
    parts.slice(0, 20).forEach(function (s) {
      var r = parseOne(s);
      if (r) { rules.push(r); lines.push({ text: s, rule: r, enforced: true, effect: effectOf(r) }); }
      else { notes.push(s); lines.push({ text: s, rule: null, enforced: false, effect: 'Kept as guidance. I could not turn this into a rule, so it is not enforced.' }); }
    });
    return { lines: lines, rules: rules, notes: notes };
  };
  AC.effectOf = effectOf;

  /* ======================= reading the state ======================= */
  function slice(w) { return (w && w.agentCfg) || null; }
  var DEFAULT = { instructions: '', rules: [], active: false, sandbox: false, schedule: null, quiet: [], model: 'auto', capUsd: null, tick: null };
  AC.cfg = function (w, roleId) {
    var s = slice(w), c = s && s.roles && s.roles[roleId];
    return c ? assign({}, DEFAULT, c) : assign({}, DEFAULT);
  };
  AC.isCustom = function (w, roleId) {
    var c = AC.cfg(w, roleId);
    return !!(c.instructions || c.sandbox || c.schedule || c.quiet.length || c.model !== 'auto' || c.capUsd !== null);
  };
  function activeRules(c) { return c.active ? c.rules : EMPTY; }

  /* ======================= schedule and quiet periods ======================= */
  function windowOf(c) {
    var win = c.schedule ? { weekdays: !!c.schedule.weekdays, from: c.schedule.from, to: c.schedule.to } : { weekdays: false, from: 0, to: 24 };
    activeRules(c).forEach(function (r) {
      if (r.kind === 'weekdays') win.weekdays = true;
      if (r.kind === 'hours') { win.from = Math.max(win.from, r.from); win.to = Math.min(win.to, r.to); }
    });
    return win;
  }
  function blockedAt(c, t) {
    var T = MC.time, day = T.dayOf(t), i;
    for (i = 0; i < c.quiet.length; i++) {
      var q = c.quiet[i];
      if (day >= q.fromDay && day <= q.toDay) return { why: 'Quiet period' + (q.label ? ': ' + q.label : '') };
    }
    var win = windowOf(c), dow = T.dow(t), h = T.hourOf(t);
    if (win.weekdays && (dow === 0 || dow === 6)) return { why: 'Weekdays only' };
    if (h < win.from || h >= win.to) return { why: 'Outside ' + hhmm(win.from) + ' to ' + hhmm(win.to) };
    return null;
  }
  AC.blocked = function (w, agentId, t) {
    var rid = roleOf(agentId);
    if (!rid) return null;
    var c = AC.cfg(w, rid);
    if (!c.quiet.length && !c.schedule && !c.active) return null;
    return blockedAt(c, isNum(t) ? t : w.meta.tick);
  };
  // Runtime calls this when a due run was skipped, so the card can say so (logged state, deterministic).
  AC.noteSkip = function (world, roleId, t) {
    var s = slice(world) || { seq: 0, roles: {} }, sk = assign({}, s.skips), cur = sk[roleId] || { n: 0, last: null };
    sk[roleId] = { n: cur.n + 1, last: t };
    world.agentCfg = assign({}, s, { skips: sk });
  };
  AC.nextOpen = function (w, roleId, from) {
    var c = AC.cfg(w, roleId), t = from;
    for (var i = 0; i < 24 * 40; i++) { t++; if (!blockedAt(c, t)) return t; }
    return null;
  };

  /* ======================= enforcing instructions on one draft ======================= */
  function proposalCountSince(w, roleAgents, since) {
    var P = w.proposals, n = 0;
    if (!P) return 0;
    (P.order || EMPTY).forEach(function (id) {
      var p = P.byId[id];
      if (p && roleAgents.indexOf(p.agentId) >= 0 && p.tick >= since && p.status !== 'superseded' && p.status !== 'stale') n++;
    });
    return n;
  }
  // Applies a list of rules to a draft: { drop, why } | { draft, mustQueue }. `weekly` is how many the role already made this week.
  function applyRules(w, roleId, agentId, draft, rules, weekly) {
    if (!rules.length) return null;
    var out = { draft: draft, mustQueue: false }, i, r, items = [];
    var imp = draft.impact || {};
    for (i = 0; i < rules.length; i++) {
      r = rules[i];
      if (r.kind === 'minImpact' && imp.unit === '$' && isNum(imp.delta) && Math.abs(imp.delta) < r.value) return { drop: true, why: 'below ' + money(r.value) + ' expected impact' };
      if (r.kind === 'maxPerWeek' && weekly >= r.value) return { drop: true, why: 'already ' + plural(r.value, 'suggestion') + ' this week' };
      if (r.kind === 'askFirst') out.mustQueue = true;
      if (r.kind !== 'minImpact' && r.kind !== 'maxPerWeek' && r.kind !== 'askFirst' && r.kind !== 'weekdays' && r.kind !== 'hours') items.push({ id: 'ac-' + i, roleId: roleId, text: effectOf(r), rule: r });
    }
    if (items.length && MC.prefs && MC.prefs.apply) {
      var pv = MC.prefs.apply({ prefs: { items: items } }, agentId, draft);
      if (pv && pv.drop) return { drop: true, why: lc(String((pv.pref && pv.pref.text) || 'an instruction').replace(/\.$/, '')) };
      if (pv && pv.draft) out.draft = pv.draft;
    }
    return out;
  }
  // Runtime hook, per draft, after preferences and before gates. The first matching instruction is quoted back to the person.
  AC.screen = function (w, agentId, draft, t) {
    var rid = roleOf(agentId);
    if (!rid || !draft) return null;
    var c = AC.cfg(w, rid), res = null;
    if (c.active && c.rules.length) {
      var need = c.rules.some(function (r) { return r.kind === 'maxPerWeek'; });
      var weekly = need ? proposalCountSince(w, agentsOf(rid), t - 168) : 0;
      res = applyRules(w, rid, agentId, draft, c.rules, weekly);
      if (res && res.drop) {
        var line = c.rules.length && c.instructions ? ' (' + roleTitle(rid) + ' instructions)' : '';
        return { drop: true, why: 'Dropped: ' + res.why + line + '.' };
      }
      if (res && res.mustQueue) { res.draft = assign({}, res.draft, { mustQueue: true }); }
    }
    if (c.sandbox) return { sandbox: true, draft: res ? res.draft : draft };
    return res && (res.mustQueue || res.draft !== draft) ? res : null;
  };

  /* ======================= sandbox: propose only, scored later ======================= */
  var SB_CAP = 200, SB_WINDOW = 72;
  AC.recordSandbox = function (world, agentId, draft, t) {
    var rid = roleOf(agentId), s = slice(world) || { seq: 0, roles: {} }, sb = s.sandbox || { seq: 0, entries: [] };
    var tg = draft.target || null, key = draft.kind + '|' + (tg && tg.id || '') + '|' + (draft.title || '');
    for (var i = 0; i < sb.entries.length; i++) {
      var e = sb.entries[i];
      if (e.roleId === rid && e.key === key && t - e.tick < 48) return null;
    }
    var imp = draft.impact || {}, seq = sb.seq + 1;
    var ent = { id: 'sb-' + seq, roleId: rid, agentId: agentId, tick: t, kind: draft.kind, key: key, title: String(draft.title || draft.kind).slice(0, 140),
      target: tg ? { kind: tg.kind || null, id: tg.id || null, channel: tg.channel || null } : null,
      expected: imp.unit === '$' && isNum(imp.delta) ? Math.round(imp.delta) : null, why: String(draft.rationale || '').slice(0, 240) };
    var entries = [ent].concat(sb.entries).slice(0, SB_CAP);
    world.agentCfg = assign({}, s, { sandbox: { seq: seq, entries: entries } });
    return ent;
  };
  function sameThing(p, e) {
    if (p.kind !== e.kind) return false;
    var a = p.target && p.target.id || '', b = e.target && e.target.id || '';
    return a === b;
  }
  // Each sandbox suggestion against what really happened in the next 72 hours: 'matched' (someone did the same thing), 'declined' (you
  // turned the same thing down), 'nothing' (nothing like it happened) or 'open' (too early to say).
  AC.sandboxScore = function (w, roleId) {
    var s = slice(w), list = ((s && s.sandbox && s.sandbox.entries) || EMPTY).filter(function (e) { return !roleId || e.roleId === roleId; }), P = w.proposals;
    var now = w.meta.tick, rows = list.map(function (e) {
      var out = 'nothing', real = null;
      if (now - e.tick < SB_WINDOW) out = 'open';
      if (P) (P.order || EMPTY).forEach(function (id) {
        var p = P.byId[id];
        if (!p || !sameThing(p, e) || p.tick < e.tick || p.tick > e.tick + SB_WINDOW) return;
        if (p.status === 'applied' || p.status === 'auto') { out = 'matched'; real = p; }
        else if ((p.status === 'rejected' || p.status === 'undone') && out !== 'matched') { out = 'declined'; real = real || p; }
      });
      var realised = real && real.realized && isNum(real.realized.delta) ? Math.round(real.realized.delta) : null;
      return assign({}, e, { outcome: out, realised: realised, by: real ? (real.status === 'auto' ? 'an agent' : 'you') : null });
    });
    var sum = { total: rows.length, matched: 0, declined: 0, nothing: 0, open: 0, expected: 0 };
    rows.forEach(function (r) { sum[r.outcome]++; if (isNum(r.expected)) sum.expected += r.expected; });
    var scored = sum.total - sum.open;
    sum.sentence = !sum.total ? 'Nothing proposed in the sandbox yet.'
      : plural(sum.total, 'suggestion') + ' made in the sandbox: ' + sum.matched + ' matched what really happened, ' + sum.declined + ' turned down, ' + sum.nothing + ' with nothing done'
        + (sum.open ? ', ' + sum.open + ' still too recent to score' : '') + (scored ? '. It agreed with the real outcome ' + Math.round(100 * sum.matched / scored) + '% of the time.' : '.');
    return { rows: rows, summary: sum };
  };

  /* ======================= test instructions on the last 30 days ======================= */
  // Replays the log of what this role suggested and what it ran, with the new instructions applied. No animation, no clock.
  AC.test = function (w, roleId, text, opts) {
    opts = opts || {};
    var days = opts.days || 30, now = w.meta.tick, since = now - days * 24, ags = agentsOf(roleId), P = w.proposals;
    var parsed = AC.parse(text), rules = parsed.rules, title = roleTitle(roleId);
    var past = [];
    if (P) (P.order || EMPTY).forEach(function (id) {
      var p = P.byId[id];
      if (p && ags.indexOf(p.agentId) >= 0 && p.tick >= since && p.status !== 'superseded') past.push(p);
    });
    past.sort(function (a, b) { return (a.tick - b.tick) || (a.id < b.id ? -1 : 1); });
    var kept = [], dropped = [], held = 0, times = [];
    past.forEach(function (p) {
      var weekly = times.filter(function (x) { return x > p.tick - 168; }).length;
      var r = applyRules(w, roleId, p.agentId, p, rules, weekly);
      if (r && r.drop) { dropped.push({ id: p.id, title: p.title, tick: p.tick, why: r.why, status: p.status }); return; }
      if (r && r.mustQueue) held++;
      times.push(p.tick);
      kept.push({ id: p.id, title: p.title, tick: p.tick, status: p.status, adjusted: !!(r && r.draft !== p), asks: !!(r && r.mustQueue) });
    });
    var c = assign({}, DEFAULT, { rules: rules, active: true, schedule: AC.cfg(w, roleId).schedule, quiet: AC.cfg(w, roleId).quiet }), runs = 0, skipped = 0, A = w.audit;
    ((A && A.entries) || EMPTY).forEach(function (e) {
      if (ags.indexOf(e.agentId) < 0 || e.tick < since || e.reason !== 'schedule') return;
      runs++;
      if (blockedAt(c, e.tick)) skipped++;
    });
    var s;
    if (!parsed.lines.length) s = 'Write what ' + title + ' should do differently, then test it here.';
    else if (!past.length) s = 'Nothing to test against yet: ' + title + ' has not suggested anything in the last ' + days + ' days.';
    else s = 'With these instructions ' + title + ' would have proposed ' + kept.length + ' of the ' + plural(past.length, 'thing') + ' it suggested in the last ' + days + ' days'
      + (dropped.length ? '; ' + dropped.length + ' would have been dropped.' : '; none would have been dropped.')
      + (held ? ' ' + plural(held, 'change') + ' would have waited for you.' : '');
    if (skipped) s += ' It would also have skipped ' + skipped + ' of ' + plural(runs, 'scheduled run') + '.';
    return { days: days, readback: parsed, total: past.length, kept: kept, dropped: dropped, held: held, runs: runs, skipped: skipped, sentence: s };
  };

  /* ======================= replay one past decision with today's rules ======================= */
  var THEN = { auto: 'Applied on its own', applied: 'You approved it', rejected: 'You turned it down', undone: 'Applied, then undone', expired: 'Expired without a decision', pending: 'Still waiting for you', stale: 'No longer applied', superseded: 'Replaced by a newer one' };
  AC.replayDecision = function (w, pid) {
    var p = w.proposals && w.proposals.byId[pid];
    if (!p) return null;
    var def = MC.runtime && MC.runtime.def ? MC.runtime.def(p.agentId) : null, rid = roleOf(p.agentId), rows = [], cls, text, GR = MC.guardrails;
    var thenCls = p.status === 'auto' ? 'auto' : ((p.guardrails || EMPTY).some(function (g) { return g.blocking && !g.pass; }) ? 'blocked' : 'asks');
    var then = { cls: thenCls, label: THEN[p.status] || p.status, text: (p.status === 'rejected' || p.status === 'stale' || p.status === 'undone') ? (p.reason || '') : '' };
    var pv = tryDo(function () { return MC.prefs && MC.prefs.apply ? MC.prefs.apply(w, p.agentId, p) : null; }, null);
    if (pv && pv.drop) { cls = 'dropped'; text = pv.why; rows.push(text); }
    if (!cls) {
      var sc = tryDo(function () { return AC.screen(w, p.agentId, p, w.meta.tick); }, null);
      if (sc && sc.drop) { cls = 'dropped'; text = sc.why; rows.push(text); }
    }
    if (!cls && def && GR && GR.evaluate) {
      var gl = tryDo(function () { return GR.evaluate(w, p, def) || []; }, []), bf = gl.filter(function (g) { return g.blocking && !g.pass; })[0];
      if (bf) { cls = 'blocked'; text = 'Blocked by ' + bf.label + (bf.detail ? ': ' + bf.detail : ''); rows.push(text); }
    }
    if (!cls) {
      var gate = tryDo(function () { return GR && GR.policyGate ? GR.policyGate(w, p) : null; }, null), a = w.agents && w.agents.byId[p.agentId];
      var risk = { low: 0, medium: 1, high: 2 }, maxR = def ? (risk[def.autopilotMaxRisk] === undefined ? 0 : risk[def.autopilotMaxRisk]) : 0;
      if (gate) { cls = 'asks'; text = gate.text; }
      else if (a && a.autonomy === 'autopilot' && !p.mustQueue && (risk[p.risk] || 0) <= maxR) { cls = 'auto'; text = 'Within what it may do alone, with Undo.'; }
      else { cls = 'asks'; text = p.mustQueue ? 'This kind of change is always reviewed.' : 'It may not act alone at its current autonomy level.'; }
      rows.push(text);
    }
    var NOW = { dropped: 'Would not be suggested', blocked: 'Would be blocked', asks: 'Would ask you first', auto: 'Would apply on its own' };
    var differs = cls !== thenCls && !(thenCls === 'asks' && cls === 'asks');
    if (thenCls === 'blocked' && cls === 'blocked') differs = false;
    var why = differs ? then.label + ' then; ' + lc(NOW[cls]) + ' today. ' + text : 'Same outcome today. ' + text;
    return { id: p.id, title: p.title, agentId: p.agentId, roleId: rid, tick: p.tick, then: then, now: { cls: cls, label: NOW[cls], text: text }, differs: differs, why: why, rows: rows };
  };
  // Past decisions worth replaying: the role's last proposals, newest first.
  AC.pastDecisions = function (w, roleId, n) {
    var ags = agentsOf(roleId), P = w.proposals, out = [];
    if (!P) return out;
    (P.order || EMPTY).forEach(function (id) { var p = P.byId[id]; if (p && ags.indexOf(p.agentId) >= 0 && p.status !== 'superseded' && out.length < (n || 8)) out.push({ id: p.id, title: p.title, tick: p.tick, status: p.status }); });
    return out;
  };

  /* ======================= performance and cost ======================= */
  function aiRunsOf(w, roleId, since) {
    var ags = agentsOf(roleId), n = 0, fb = 0;
    ((w.audit && w.audit.entries) || EMPTY).forEach(function (e) {
      if (ags.indexOf(e.agentId) < 0 || (isNum(since) && e.tick < since)) return;
      if (e.engine === 'ai') n++; else if (e.ai === 'fallback') fb++;
    });
    return { ai: n, fallback: fb };
  }
  AC.spentEstimate = function (w, roleId, days) {
    var c = AC.cfg(w, roleId), r = aiRunsOf(w, roleId, w.meta.tick - (days || 30) * 24);
    return r.ai * runCost(c.model === 'rules' ? 'auto' : c.model);
  };
  AC.aiAllowed = function (w, agentId) {
    var rid = roleOf(agentId), s = slice(w);
    if (!rid || !s || !s.roles || !s.roles[rid]) return true;
    var c = AC.cfg(w, rid);
    if (c.model === 'rules') return false;
    if (isNum(c.capUsd) && AC.spentEstimate(w, rid, 30) >= c.capUsd) return false;
    return true;
  };
  AC.modelId = function (w, agentId) { var rid = roleOf(agentId), c = rid ? AC.cfg(w, rid) : null; return c && MODELS[c.model] ? MODELS[c.model].id : null; };
  AC.report = function (w, roleId) {
    var TM = MC.team, sc = TM.scorecard(w, roleId), c = AC.cfg(w, roleId), ai = aiRunsOf(w, roleId), s = slice(w);
    var sk = (s && s.skips && s.skips[roleId]) || { n: 0, last: null }, sb = AC.sandboxScore(w, roleId).summary;
    var rej = sc.rejected, spent = AC.spentEstimate(w, roleId, 30), connected = !!(MC.ai && MC.ai.isOn && MC.ai.isOn());
    var out = { roleId: roleId, runs: sc.ran, proposed: sc.proposed, accepted: sc.accepted + sc.auto, onOwn: sc.auto, undone: sc.undone, rejected: rej,
      realized: sc.realized, lo: sc.lo, hi: sc.hi, measuring: sc.measuring, aiRuns: ai.ai, aiFallbacks: ai.fallback, skipped: sk.n, sandbox: sb,
      model: c.model, capUsd: c.capUsd, spent: spent, connected: connected, overCap: isNum(c.capUsd) && spent >= c.capUsd };
    var bits = [];
    if (!out.runs && !out.proposed) bits.push('No track record yet.');
    else {
      bits.push(plural(out.runs, 'run') + ', ' + plural(out.proposed, 'suggestion') + ', ' + out.accepted + ' accepted' + (out.onOwn ? ' (' + out.onOwn + ' on its own)' : '') + ', ' + out.undone + ' undone, ' + rej + ' turned down.');
      bits.push(out.realized !== null ? 'Measured impact ' + money(out.realized) + ' (range ' + money(out.lo) + ' to ' + money(out.hi) + ').' : (out.measuring ? 'Impact still measuring on ' + out.measuring + '.' : 'No measured impact yet.'));
    }
    bits.push(out.aiRuns ? 'Claude did ' + plural(out.aiRuns, 'run') + ' for this role in the last 30 days, an estimated ' + (spent < 0.01 ? 'under $0.01' : '$' + spent.toFixed(2)) + '.' : 'No Claude runs for this role yet.');
    out.sentence = bits.join(' ');
    return out;
  };

  /* ======================= logged actions ======================= */
  var C = MC.catalog;
  function put(world, patch) { world.agentCfg = assign({}, slice(world) || { seq: 0, roles: {} }, patch); }
  function setRole(world, roleId, c) { var s = slice(world) || { seq: 0, roles: {} }, roles = assign({}, s.roles); roles[roleId] = c; put(world, { roles: roles }); }
  function schedErr(sc) {
    if (sc === null) return null;
    if (!isObj(sc) || !(isNum(sc.from) && sc.from >= 0 && sc.from <= 23 && Math.floor(sc.from) === sc.from) || !(isNum(sc.to) && sc.to >= 1 && sc.to <= 24 && Math.floor(sc.to) === sc.to) || sc.from >= sc.to) return 'Pick a start hour before the end hour (0 to 24).';
    return null;
  }
  if (C && C.define) {
    var KEYS = ['instructions', 'active', 'sandbox', 'schedule', 'model', 'capUsd'];
    C.define('agentcfg/set', {
      by: ['user'],
      label: 'Change how a role works',
      entity: function () { return undefined; },
      validate: function (world, p, ctx) {
        if (!isObj(p) || !MC.team.role(p.roleId)) return 'Unknown role.';
        if (ctx && ctx.user && !C.can(ctx.by, 'settings')) return 'Your role can’t change how the agents work.';
        if (p.instructions !== undefined && (typeof p.instructions !== 'string' || p.instructions.length > 1200)) return 'Instructions can be up to 1,200 characters.';
        if (p.active !== undefined && typeof p.active !== 'boolean') return 'Instructions are on or off.';
        if (p.active === true) {
          var txt = p.instructions !== undefined ? p.instructions : AC.cfg(world, p.roleId).instructions;
          if (!clean(txt)) return 'Write the instructions before turning them on.';
        }
        if (p.sandbox !== undefined && typeof p.sandbox !== 'boolean') return 'Sandbox is on or off.';
        if (p.schedule !== undefined) { var e = schedErr(p.schedule); if (e) return e; }
        if (p.model !== undefined && !MODELS[p.model]) return 'Unknown model.';
        if (p.capUsd !== undefined && p.capUsd !== null && !(isNum(p.capUsd) && p.capUsd >= 0.01 && p.capUsd <= 1000)) return 'A spend cap is $0.01 to $1,000 a month.';
        if (!KEYS.some(function (k) { return p[k] !== undefined; })) return 'Nothing to change.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var c = AC.cfg(world, p.roleId);
        if (p.instructions !== undefined) {
          var t = str(p.instructions).trim();
          if (t !== c.instructions) { c.instructions = t; c.rules = AC.parse(t).rules; c.active = false; }
        }
        if (p.active !== undefined) c.active = p.active;
        if (p.sandbox !== undefined) c.sandbox = p.sandbox;
        if (p.schedule !== undefined) c.schedule = p.schedule === null ? null : { weekdays: !!p.schedule.weekdays, from: p.schedule.from, to: p.schedule.to };
        if (p.model !== undefined) c.model = p.model;
        if (p.capUsd !== undefined) c.capUsd = p.capUsd;
        c.tick = ctx.tick;
        setRole(world, p.roleId, c);
      },
      inverse: function (world, p) {
        var c = AC.cfg(world, p.roleId), inv = { roleId: p.roleId };
        KEYS.forEach(function (k) { if (p[k] !== undefined) inv[k] = c[k]; });
        if (p.instructions !== undefined) inv.active = c.active;
        return [{ type: 'agentcfg/set', payload: inv }];
      },
      describe: function (world, p) {
        var n = roleTitle(p.roleId);
        if (p.active === true) return 'You turned on your instructions for ' + n;
        if (p.active === false) return 'You turned off your instructions for ' + n;
        if (p.instructions !== undefined) return 'You wrote instructions for ' + n;
        if (p.sandbox !== undefined) return 'You ' + (p.sandbox ? 'put ' : 'took ') + n + (p.sandbox ? ' in the sandbox' : ' out of the sandbox');
        if (p.model !== undefined || p.capUsd !== undefined) return 'You changed the model or spend cap for ' + n;
        return 'You changed the schedule for ' + n;
      }
    });
    C.define('agentcfg/quiet', {
      by: ['user'],
      label: 'Add or remove a quiet period',
      entity: function () { return undefined; },
      validate: function (world, p, ctx) {
        if (!isObj(p) || !MC.team.role(p.roleId)) return 'Unknown role.';
        if (ctx && ctx.user && !C.can(ctx.by, 'settings')) return 'Your role can’t change how the agents work.';
        if (p.op === 'remove') return AC.cfg(world, p.roleId).quiet.some(function (q) { return q.id === p.id; }) ? null : 'That quiet period is already gone.';
        if (p.op !== 'add') return 'Add or remove.';
        if (!isNum(p.fromDay) || !isNum(p.toDay) || p.toDay < p.fromDay) return 'The quiet period needs a first day and a last day.';
        if (AC.cfg(world, p.roleId).quiet.length >= 12) return 'Twelve quiet periods is the limit for one role.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var c = AC.cfg(world, p.roleId), s = slice(world) || { seq: 0, roles: {} };
        if (p.op === 'remove') c.quiet = c.quiet.filter(function (q) { return q.id !== p.id; });
        else {
          var seq = (s.seq || 0) + 1, id = 'q-' + seq;
          c.quiet = c.quiet.concat([{ id: id, label: clean(p.label).slice(0, 60), fromDay: Math.floor(p.fromDay), toDay: Math.floor(p.toDay) }]);
          put(world, { seq: seq });
          ctx.created.push(id);
        }
        c.tick = ctx.tick;
        setRole(world, p.roleId, c);
      },
      inverse: function (world, p) {
        if (p.op === 'add') return [{ type: 'agentcfg/quiet', payload: { roleId: p.roleId, op: 'remove', id: '$created:0' } }];
        var q = AC.cfg(world, p.roleId).quiet.filter(function (x) { return x.id === p.id; })[0];
        return q ? [{ type: 'agentcfg/quiet', payload: { roleId: p.roleId, op: 'add', label: q.label, fromDay: q.fromDay, toDay: q.toDay } }] : [];
      },
      describe: function (world, p) { return 'You ' + (p.op === 'remove' ? 'removed' : 'added') + ' a quiet period for ' + roleTitle(p.roleId); }
    });
  }

  /* ======================= the Planner's duty and on-request skills ======================= */
  function dutyCheck(w) {
    var TM = MC.team, bits = [], state = 'ok', route = { route: 'settings', focus: 'autonomy' };
    TM.roles().forEach(function (r) {
      var c = AC.cfg(w, r.id), sb = c.sandbox;
      if (c.instructions && !c.active) { bits.push(r.title + ' has instructions you have not turned on'); state = 'watch'; }
      if (sb) { bits.push(r.title + ' is in the sandbox and proposes nothing'); state = 'watch'; }
      var rep = AC.report(w, r.id);
      if (rep.overCap) { bits.push(r.title + ' is over its Claude spend cap, so it uses the standard playbook'); state = 'needs you'; }
    });
    if (!bits.length) {
      var n = TM.roles().filter(function (r) { return AC.isCustom(w, r.id); }).length;
      return { state: 'ok', sentence: n ? plural(n, 'role') + ' with your own instructions or limits, all switched on.' : 'Every role follows the team defaults. Add instructions to any role from its card.', route: route };
    }
    return { state: state, sentence: bits.slice(0, 2).join('; ') + (bits.length > 2 ? '; and ' + (bits.length - 2) + ' more' : '') + '.', route: route };
  }
  if (MC.team && MC.team.duty) MC.team.duty('lead', { id: 'agent-config', label: 'Keep each role’s instructions tested and on', check: dutyCheck });
  else { MC._pendingDuties = MC._pendingDuties || []; MC._pendingDuties.push(['lead', { id: 'agent-config', label: 'Keep each role’s instructions tested and on', check: dutyCheck }]); }

  function has(t, re) { return re.test(String(t || '').toLowerCase()); }
  function roleFromText(w, text) {
    var low = String(text || '').toLowerCase(), found = null;
    MC.team.roles().forEach(function (r) { if (!found && (low.indexOf(r.title.toLowerCase()) >= 0 || low.indexOf(r.id) >= 0)) found = r.id; });
    return found;
  }
  var SKILLS = [
    ['lead', {
      id: 'test-instructions', label: 'Test instructions on last month',
      match: function (t) { return has(t, /\b(instructions?|rules?)\b/) && has(t, /\b(test|try|would|last (?:month|30)|past)\b/) ? 0.9 : 0; },
      run: function (w, ctx) {
        var rid = roleFromText(w, ctx.text) || ctx.roleId, c = rid ? AC.cfg(w, rid) : null;
        if (!rid || !c || !c.instructions) return { kind: 'answer', text: 'Which role, and what should it do differently? Write the instructions on its card under Team, then I can test them on the last 30 days.', evidence: [{ label: 'Open the team', route: 'agents', focus: { tab: 'board' } }] };
        var r = AC.test(w, rid, c.instructions);
        return { kind: 'answer', text: r.sentence, evidence: [{ label: 'Open ' + roleTitle(rid), route: 'agents', focus: { tab: 'board' } }] };
      }
    }],
    ['lead', {
      id: 'replay-decision', label: 'Would we still decide that today?',
      match: function (t) { return has(t, /\b(still|today|now)\b/) && has(t, /\b(decide|decision|suggest|propose|approve|apply)\b/) ? 0.7 : 0; },
      run: function (w, ctx) {
        var rid = roleFromText(w, ctx.text), list = rid ? AC.pastDecisions(w, rid, 1) : [];
        if (!list.length) return { kind: 'answer', text: 'Say which role, for example “would the Budget Pacer still suggest that today?”. I replay its latest decision under today’s rules.' };
        var r = AC.replayDecision(w, list[0].id);
        return { kind: 'answer', text: '“' + r.title + '”: ' + r.why, evidence: [{ label: 'Open the team', route: 'agents', focus: { tab: 'board' } }] };
      }
    }]
  ];
  MC._pendingSkills = MC._pendingSkills || [];
  SKILLS.forEach(function (s) { if (MC.ask && MC.ask.skill) MC.ask.skill(s[0], s[1]); else MC._pendingSkills.push(s); });
})();
