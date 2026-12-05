/* Marketing Cloud - MC.gates (Agents v2, lane A3): review gates between agents, logged hand-offs and conflict decision cards.
   A gate is a declarative rule: when a proposal touches X, agent Y checks it first.
     copy or a new version      -> Brand & Compliance Reviewer (brand voice, claims and sources, disclaimers, expired claims)
     a journey change           -> Lifecycle Manager (the journey publish guard, only what the change adds)
     a spend or budget change   -> Budget Pacer (does the change add money on top of the campaign's budget)
     a data-dependent claim     -> Insight Analyst ("best", "most popular", "15% fewer returns" need an approved claim behind them)
   The checks are pure functions of the world and the proposal, so live and replay give the same verdict. A gated proposal
   reaches the person with the verdicts on its card ("Checked by Brand & Compliance Reviewer: OK" / "Budget Pacer disagrees: ...").
   A hard failure of the Reviewer sends the draft back to the agent that wrote it, with reasons (a logged hand-off). A disagreement
   between agents becomes ONE decision card holding both positions and the Lead's recommendation; the person decides.
   State (world.gates, in the replay digest) changes only through catalog actions: gate/verdict, gate/handoff, gate/override.
   Nothing here blocks a person: they can approve over a finding and the reason is recorded. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var G = MC.gates = MC.gates || {};
  var assign = Object.assign;
  var CAP = { verdicts: 300, handoffs: 200, overrides: 100 };
  var EMPTY = { verdicts: {}, handoffs: [], overrides: [] };

  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function report(e) { if (window.console && console.error) console.error(e); }
  function clip(s, n) { s = str(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function money(n) { return '$' + Math.round(n).toLocaleString('en-US'); }

  /* ---------------- names ---------------- */
  var NAMES = { lead: 'Lead', planner: 'Campaign Manager', lifecycle: 'Lifecycle Manager', scout: 'Audience Strategist', copy: 'Copy Drafter',
    designer: 'Designer', reviewer: 'Brand & Compliance Reviewer', optimizer: 'Experiment Lead', pacer: 'Budget Pacer', analyst: 'Insight Analyst',
    steward: 'Data & Deliverability Steward', guard: 'Lifecycle Manager', sendtime: 'Lifecycle Manager' };
  G.name = function (id) {
    try { if (MC.team && typeof MC.team.name === 'function') { var n = MC.team.name(id); if (n) return n; } } catch (e) { report(e); }
    return NAMES[id] || (MC.catalog && MC.catalog.agentName ? MC.catalog.agentName(id) : id);
  };

  /* ---------------- state ---------------- */
  G.slice = function (w) { return (w && w.gates) || EMPTY; };
  function put(world, patch) { world.gates = assign({}, G.slice(world), patch); }
  G.key = function (kind, id, ver) { return kind + ':' + id + ':' + (ver === undefined || ver === null ? '' : ver); };
  // The newest verdict for an object (any version), or the one for the given version.
  G.verdict = function (w, kind, id, ver) {
    var vs = G.slice(w).verdicts;
    if (ver !== undefined && ver !== null) return vs[G.key(kind, id, ver)] || null;
    var best = null;
    sortedKeys(vs).forEach(function (k) { var v = vs[k]; if (v.kind === kind && v.id === id && (!best || v.tick >= best.tick)) best = v; });
    return best;
  };
  G.verdicts = function (w) { var vs = G.slice(w).verdicts; return sortedKeys(vs).map(function (k) { return vs[k]; }); };
  // Hand-offs since a tick (inclusive), oldest first: [{ tick, from, to, reason, objectRoute, objectKind, objectId }].
  G.handoffs = function (w, sinceTick) {
    var since = isNum(sinceTick) ? sinceTick : 0;
    return G.slice(w).handoffs.filter(function (h) { return h.tick >= since; }).map(function (h) { return assign({}, h); });
  };

  /* ---------------- catalog actions ---------------- */
  var VERDICTS = ['pass', 'sent-back', 'finding'];
  function defineActions() {
    var C = MC.catalog;
    if (!C || C.get('gate/verdict')) return;
    function feed(world, ctx, text, tone, route) {
      if (C.addFeed) C.addFeed(world, { tick: ctx.tick, kind: 'agent-proposed', agentId: ctx.agentId || undefined, text: text, tone: tone || 'agent' });
    }
    /* P9-E (G-10): the same hand-off about the same thing is a loop, not news. Attempt 1 and 2 are recorded; the 3rd is recorded once as escalated and the
       author asks a person (one feed entry); later repeats only count on the 3rd entry, so the list does not fill with the same line. Pure and replay-safe. */
    function pushHandoff(world, h, ctx) {
      var s = G.slice(world), list = s.handoffs.slice(), prev = -1;
      for (var i = list.length - 1; i >= 0 && prev < 0; i--) { var x = list[i]; if (x.from === h.from && x.to === h.to && x.reason === h.reason) prev = i;   /* the object id differs run to run: the loop is the same reason */ }
      var attempt = prev >= 0 ? (list[prev].attempt || 1) + 1 : 1;
      if (attempt > 3) { list[prev] = assign({}, list[prev], { attempt: attempt, lastTick: h.tick }); put(world, { handoffs: list }); return; }
      h.attempt = attempt;
      if (attempt === 3) {
        h.escalated = true;
        feed(world, assign({}, ctx || { tick: h.tick }, { agentId: h.to }), G.name(h.to) + ' has been sent “' + clip(h.reason, 90) + '” 3 times and needs your call: change the offer, or change the copy.', 'warn');
      }
      list.push(h);
      put(world, { handoffs: list.length > CAP.handoffs ? list.slice(list.length - CAP.handoffs) : list });
    }
    function handoffErr(p) {
      if (!isObj(p)) return 'Missing hand-off.';
      if (typeof p.from !== 'string' || !p.from || typeof p.to !== 'string' || !p.to) return 'A hand-off needs who from and who to.';
      if (typeof p.reason !== 'string' || !p.reason.trim()) return 'A hand-off needs a reason.';
      return null;
    }
    function mkHandoff(world, p, ctx) {
      var n = G.slice(world).handoffs.length + 1;
      return { id: 'ho-' + ctx.tick + '-' + n, tick: ctx.tick, from: p.from, to: p.to, reason: clip(p.reason.trim(), 240),
        objectRoute: str(p.objectRoute).slice(0, 120), objectKind: str(p.objectKind).slice(0, 20), objectId: str(p.objectId).slice(0, 60) };
    }

    C.define('gate/verdict', {
      by: ['agent:*'], label: 'Record a review',
      validate: function (world, p) {
        if (!isObj(p) || typeof p.kind !== 'string' || typeof p.id !== 'string') return 'Missing object.';
        if (VERDICTS.indexOf(p.verdict) < 0) return 'Unknown verdict.';
        if (!Array.isArray(p.reasons)) return 'Missing reasons.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var s = G.slice(world), vs = assign({}, s.verdicts), k = G.key(p.kind, p.id, p.ver);
        var v = { key: k, kind: p.kind, id: p.id, ver: isNum(p.ver) ? p.ver : null, name: clip(p.name, 80), agentId: ctx.agentId || 'reviewer', verdict: p.verdict, tick: ctx.tick,
          reasons: p.reasons.slice(0, 8).map(function (r) { return { rule: str(r && r.rule).slice(0, 30), level: r && r.level === 'fail' ? 'fail' : 'note', text: clip(r && r.text, 240) }; }),
          to: typeof p.to === 'string' ? p.to : null, route: str(p.route).slice(0, 120) };
        vs[k] = v;
        var keys = sortedKeys(vs);
        if (keys.length > CAP.verdicts) {
          keys.sort(function (a, b) { return (vs[a].tick - vs[b].tick) || (a < b ? -1 : 1); }).slice(0, keys.length - CAP.verdicts).forEach(function (x) { delete vs[x]; });
        }
        put(world, { verdicts: vs });
        if (p.verdict === 'sent-back' && v.to) {
          pushHandoff(world, mkHandoff(world, { from: v.agentId, to: v.to, reason: (v.reasons[0] && v.reasons[0].text) || 'Needs changes', objectRoute: v.route, objectKind: v.kind, objectId: v.id }, ctx), ctx);
          feed(world, ctx, G.name(v.agentId) + ' sent “' + clip(v.name || v.id, 40) + '” back to ' + G.name(v.to) + ': ' + ((v.reasons[0] && v.reasons[0].text) || ''), 'warn');
        }
      },
      inverse: function () { return []; },
      describe: function (world, p) { return 'Reviewed ' + clip(p.name || p.id, 40) + ': ' + p.verdict; }
    });

    C.define('gate/handoff', {
      by: ['agent:*'], label: 'Hand work to another agent',
      validate: function (world, p) { return handoffErr(p); },
      reduce: function (world, p, ctx) { pushHandoff(world, mkHandoff(world, p, ctx), ctx); },
      inverse: function () { return []; },
      describe: function (world, p) { return G.name(p.from) + ' handed work to ' + G.name(p.to); }
    });

    C.define('gate/override', {
      by: ['user'], label: 'Approve over a finding',
      validate: function (world, p, ctx) {
        if (ctx.by && !C.can(ctx.by, 'approve') && !C.can(ctx.by, 'review')) return 'This role can’t approve over a finding.';
        if (!isObj(p) || typeof p.key !== 'string') return 'Missing review.';
        if (typeof p.reason !== 'string' || !p.reason.trim()) return 'Say why you are approving over the finding.';
        var v = G.slice(world).verdicts[p.key];
        if (!v) return 'That review no longer exists.';
        if (v.verdict === 'pass') return 'Nothing to approve over.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var s = G.slice(world), vs = assign({}, s.verdicts), v = assign({}, vs[p.key]);
        v.override = { by: ctx.by || 'user', tick: ctx.tick, reason: clip(p.reason.trim(), 240) };
        vs[p.key] = v;
        var ov = s.overrides.concat([{ key: p.key, by: ctx.by || 'user', tick: ctx.tick, reason: v.override.reason }]);
        put(world, { verdicts: vs, overrides: ov.length > CAP.overrides ? ov.slice(ov.length - CAP.overrides) : ov });
      },
      inverse: function () { return []; },
      describe: function (world, p) { var v = G.slice(world).verdicts[p.key]; return 'You approved ' + (v ? clip(v.name || v.id, 40) : 'it') + ' over the review finding'; }
    });
  }
  defineActions();

  // Called from the runtime after an agent run: applies the verdict and hand-off records the agent produced (deterministic, same on replay).
  // records: [{ type: 'gate/verdict' | 'gate/handoff', payload }]
  G.record = function (world, agentId, t, records) {
    var n = 0;
    (Array.isArray(records) ? records : []).forEach(function (r) {
      if (!r || (r.type !== 'gate/verdict' && r.type !== 'gate/handoff')) return;
      var res = MC.catalog.apply(world, r, { origin: 'agent:' + agentId, tick: t });
      if (res.ok) n++; else report(new Error('gate record: ' + res.error));
    });
    return n;
  };
  G.logHandoff = function (world, from, to, reason, obj, t) {
    return MC.catalog.apply(world, { type: 'gate/handoff', payload: { from: from, to: to, reason: reason, objectRoute: obj && obj.route, objectKind: obj && obj.kind, objectId: obj && obj.id } },
      { origin: 'agent:' + from, tick: t });
  };

  /* ---------------- the text a proposal would put in front of people ---------------- */
  function textBits(v, out) {
    if (typeof v === 'string') { if (v.trim()) out.push(v); return; }
    if (Array.isArray(v)) { v.forEach(function (x) { textBits(x, out); }); return; }
    if (isObj(v)) sortedKeys(v).forEach(function (k) { if (!/^(href|src|id|type|code|slug)$/.test(k)) textBits(v[k], out); });
  }
  // [{ channel, fields, offer, productId, tone, campaignId, label, kind }] for the copy a proposal creates.
  G.copyOf = function (world, p) {
    var out = [];
    ((p && p.actions) || []).forEach(function (a) {
      var pl = (a && a.payload) || {};
      if (a.type === 'variant/create' && isObj(pl.variant) && isObj(pl.variant.fields)) {
        var v = pl.variant;
        out.push({ kind: 'variant', channel: v.channel || 'email', fields: v.fields, offer: v.offer, productId: v.productId, tone: v.tone, campaignId: v.campaignId, label: 'the new ' + (v.channel || 'email') + ' version' });
      } else if (a.type === 'block/create' || a.type === 'block/update') {
        var b = pl.block || pl, bits = [];
        textBits(b.value, bits);
        if (bits.length) out.push({ kind: 'block', channel: 'email', fields: { subject: bits[0].slice(0, 120), body: bits.join(' ') }, label: 'the new ' + (b.kind || 'content') + ' block', claim: b.kind === 'claim' });
      } else if ((a.type === 'landing/create' && isObj(pl.page)) || a.type === 'landing/setBlocks') {
        var bl = [], blocks = a.type === 'landing/create' ? pl.page.blocks : pl.blocks;
        textBits(blocks, bl);
        if (bl.length) out.push({ kind: 'page', channel: 'email', fields: { subject: bl[0].slice(0, 120), body: bl.join(' ') }, label: 'the landing page' });
      }
    });
    return out;
  };

  /* ---------------- the checks ---------------- */
  // Brand and compliance on one piece of copy: [{ rule, level: 'fail'|'note', text }]. Pure.
  G.reviewCopy = function (world, c) {
    var out = [], B = MC.brand;
    if (!B || !B.score) return out;
    var s;
    try { s = B.score(world, { channel: c.channel, fields: c.fields, offer: c.offer, productId: c.productId, tone: c.tone, campaignId: c.campaignId }); } catch (e) { report(e); return out; }
    s.rules.forEach(function (r) {
      if (r.status === 'pass') return;
      if (r.id === 'claims' && c.kind === 'page') return;    // landing pages repeat approved claims in questions; the claims block is reviewed on its own
      out.push({ rule: r.id, level: r.status === 'fail' ? 'fail' : 'note', text: r.detail });
    });
    if (c.claim) out.push({ rule: 'claim', level: 'note', text: 'This is a new claim. Legal approves claims before they can be used.' });
    // one line per rule and quoted word: "cheap" in the subject, the body and the title is one finding, not four
    var seen = {};
    return out.filter(function (r) { var q = /\u201c([^\u201d]+)\u201d/.exec(r.text), k = r.rule + '|' + (q ? q[1].toLowerCase() : r.text); if (seen[k]) return false; seen[k] = 1; return true; });
  };

  var DATA_RE = /\b(best|#1|number one|most popular|top[- ]rated|fastest|biggest|leading)\b|\d+(?:\.\d+)?\s*%/gi;
  G.dataClaims = function (text) {
    var out = [], m;
    DATA_RE.lastIndex = 0;
    while ((m = DATA_RE.exec(str(text))) && out.length < 6) out.push(m[0]);
    return out;
  };
  function offerFigures(world, c) {
    var out = {}, camp = c.campaignId && world.campaigns && world.campaigns.byId[c.campaignId];
    [c.offer, camp && camp.offer].forEach(function (o) {
      var m = /(\d+)/.exec(str(typeof o === 'string' ? o : (o && (o.id || o.type)) || ''));
      if (m) out[m[1]] = 1;
      if (isObj(o) && isNum(o.value)) out[String(o.value)] = 1;
    });
    return out;
  }
  // Data-dependent phrases with nothing behind them: no approved claim says it and it is not the offer. [{ phrase }]
  G.unbackedData = function (world, c) {
    var B = MC.brand, claims = B && B.liveClaims ? B.liveClaims(world) : [], hay = claims.map(function (x) { return str(x.text).toLowerCase(); }).join(' | '), figs = offerFigures(world, c), out = [], seen = {};
    sortedKeys(c.fields).forEach(function (k) {
      G.dataClaims(c.fields[k]).forEach(function (ph) {
        var low = ph.toLowerCase().replace(/\s+/g, ' '), num = /(\d+(?:\.\d+)?)\s*%/.exec(low);
        if (seen[low]) return; seen[low] = 1;
        if (num ? (figs[num[1]] || hay.indexOf(num[1] + '%') >= 0 || hay.indexOf(num[1] + ' %') >= 0 || hay.indexOf(num[1] + ' percent') >= 0) : hay.indexOf(low) >= 0) return;
        out.push({ phrase: ph });
      });
    });
    return out;
  };

  /* ---------------- rules ---------------- */
  var RULES = [];
  // def: { id, agentId, label, returns (a hard failure goes back to the author), match(world, p) -> bool, check(world, p) -> { verdict: 'ok'|'concern'|'block', text, reasons? } }
  G.rule = function (def) {
    if (!def || !def.id || !def.agentId) return null;
    RULES = RULES.filter(function (r) { return r.id !== def.id; });
    RULES.push(def);
    return def;
  };
  G.rules = function () { return RULES.slice(); };
  function actsOf(p) { return (p && p.actions) || []; }
  function hasType(p, re) { return actsOf(p).some(function (a) { return a && re.test(a.type); }); }

  G.rule({ id: 'copy', agentId: 'reviewer', label: 'Brand and compliance', returns: true,
    match: function (w, p) { return hasType(p, /^(variant\/create|block\/create|block\/update|landing\/create|landing\/setBlocks)$/); },
    check: function (w, p) {
      var fails = [], notes = [];
      G.copyOf(w, p).forEach(function (c) {
        G.reviewCopy(w, c).forEach(function (r) { (r.level === 'fail' ? fails : notes).push({ rule: r.rule, level: r.level, text: r.text }); });
      });
      if (fails.length) return { verdict: 'block', text: fails[0].text, reasons: fails.concat(notes) };
      if (notes.length) return { verdict: 'concern', text: notes[0].text, reasons: notes };
      return { verdict: 'ok', text: 'OK' };
    } });

  G.rule({ id: 'journey', agentId: 'lifecycle', label: 'Journey check',
    match: function (w, p) { return !!p.journeyDiff || hasType(p, /^campaign\/setJourney$/); },
    check: function (w, p) {
      var J = MC.journey, add = [];
      if (!J || typeof J.guard !== 'function') return { verdict: 'ok', text: 'OK' };
      actsOf(p).forEach(function (a) {
        if (a.type !== 'campaign/setJourney' || !a.payload || !Array.isArray(a.payload.steps)) return;
        var c = w.campaigns && w.campaigns.byId[a.payload.id], before = {};
        J.guard((c && c.journey && c.journey.steps) || [], {}).forEach(function (f) { before[f.id] = 1; });
        J.guard(a.payload.steps, {}).forEach(function (f) { if (!before[f.id]) add.push(f); });
      });
      if (!add.length) return { verdict: 'ok', text: 'OK' };
      var blocks = add.filter(function (f) { return f.severity === 'block'; });
      return { verdict: blocks.length ? 'block' : 'concern', text: add[0].text, reasons: add.map(function (f) { return { rule: f.rule, level: f.severity === 'block' ? 'fail' : 'note', text: f.text }; }) };
    } });

  G.rule({ id: 'spend', agentId: 'pacer', label: 'Budget check',
    match: function (w, p) { return hasType(p, /^campaign\/setBudget$/); },
    check: function (w, p) {
      var added = 0, name = '';
      actsOf(p).forEach(function (a) {
        if (a.type !== 'campaign/setBudget' || !a.payload) return;
        var c = w.campaigns && w.campaigns.byId[a.payload.id];
        if (!c || !c.budget || !isObj(a.payload.byChannel)) return;
        var by = assign({}, c.budget.byChannel, a.payload.byChannel), tot = 0;
        sortedKeys(by).forEach(function (k) { if (isNum(by[k]) && by[k] > 0) tot += by[k]; });
        if (tot > c.budget.total) { added += tot - c.budget.total; name = c.name; }
      });
      if (added > 0) return { verdict: 'concern', text: 'This adds ' + money(added) + ' on top of ' + (name ? '“' + name + '”’s' : 'the campaign’s') + ' budget. I would move money between channels, not add it.' };
      return { verdict: 'ok', text: 'OK' };
    } });

  G.rule({ id: 'data-claim', agentId: 'analyst', label: 'Numbers check',
    match: function (w, p) { return hasType(p, /^(variant\/create|block\/create|landing\/create|landing\/setBlocks)$/); },
    check: function (w, p) {
      var bad = [];
      G.copyOf(w, p).forEach(function (c) { G.unbackedData(w, c).forEach(function (x) { bad.push(x.phrase); }); });
      if (!bad.length) return { verdict: 'ok', text: 'OK' };
      return { verdict: 'concern', text: '“' + bad[0] + '” has no approved claim or measured result behind it.',
        reasons: bad.map(function (b) { return { rule: 'data-claim', level: 'note', text: '“' + b + '” has no approved claim or measured result behind it.' }; }) };
    } });

  /* ---------------- routing (called by the runtime for each draft, after preferences and before the autonomy policy) ---------------- */
  // The Lead's recommendation on a disagreement. Hard failures hold; a note-level concern on a low-risk, positive change goes ahead with the note.
  G.arbitrate = function (p, dissent) {
    var hard = dissent.filter(function (c) { return c.verdict === 'block'; })[0];
    if (hard) return { recommend: 'hold', text: 'Hold it. ' + G.name(hard.agentId) + ' found something that has to change first: ' + hard.text };
    var gain = p.impact && isNum(p.impact.delta) && p.impact.delta > 0;
    if (gain && p.risk === 'low') return { recommend: 'approve', text: 'Go ahead. The change is low risk and expected to help; keep ' + G.name(dissent[0].agentId) + '’s note in mind.' };
    return { recommend: 'hold', text: 'Wait until ' + G.name(dissent[0].agentId) + '’s point is settled. The expected gain does not clearly outweigh it.' };
  };

  // -> null (nothing gated this) or { gate, mustQueue, sendBack: { to, reason } | null, handoffs: [{from,to,reason}] }
  G.route = function (world, p) {
    var checks = [];
    RULES.forEach(function (rule) {
      if (rule.agentId === p.agentId) return;
      var hit = false, res = null;
      try { hit = !!rule.match(world, p); if (hit) res = rule.check(world, p); } catch (e) { report(e); return; }
      if (!hit || !res) return;
      checks.push({ rule: rule.id, label: rule.label, agentId: rule.agentId, verdict: res.verdict, text: clip(res.text, 240), returns: !!rule.returns,
        reasons: (res.reasons || []).slice(0, 5).map(function (r) { return { rule: r.rule, level: r.level, text: clip(r.text, 200) }; }) });
    });
    if (!checks.length) return null;
    var dissent = checks.filter(function (c) { return c.verdict !== 'ok'; });
    var gate = { checks: checks.map(function (c) { return { rule: c.rule, agentId: c.agentId, verdict: c.verdict, text: c.text, reasons: c.reasons }; }), conflict: null };
    var back = checks.filter(function (c) { return c.returns && c.verdict === 'block'; })[0];
    var out = { gate: gate, mustQueue: dissent.length > 0, sendBack: null, handoffs: [] };
    if (back) {
      out.sendBack = { to: p.agentId, reason: back.text, from: back.agentId, reasons: back.reasons };
      return out;
    }
    if (dissent.length) {
      var lead = G.arbitrate(p, dissent);
      var first = str(p.rationale).split(/(?<=[.!?])\s/)[0];
      gate.conflict = { positions: [{ agentId: p.agentId, stance: 'Proposes', text: clip(p.title + (first ? '. ' + first : ''), 240) }]
        .concat(dissent.map(function (c) { return { agentId: c.agentId, stance: c.verdict === 'block' ? 'Objects' : 'Disagrees', text: c.text }; })), lead: lead };
      dissent.forEach(function (c) { out.handoffs.push({ from: c.agentId, to: 'lead', reason: G.name(c.agentId) + ' disagrees with “' + clip(p.title, 60) + '”: ' + c.text }); });
    }
    return out;
  };

  /* ---------------- review of what sits in the queue (used by the Reviewer agent and the review view) ---------------- */
  // The verdict that applies to a queue item right now (same version), or null.
  G.forItem = function (w, kind, id) {
    var ent = kind === 'message' ? (MC.content && MC.content.message(w, id)) : (kind === 'page' ? (MC.landing && MC.landing.page(w, id)) : null);
    return ent ? G.verdict(w, kind, id, ent.ver) : G.verdict(w, kind, id);
  };

  /* ---------------- views ---------------- */
  var VERDICT_LABEL = { pass: 'Checked: OK', 'sent-back': 'Sent back', finding: 'Needs a look' };
  G.verdictLabel = function (v) { return VERDICT_LABEL[v] || v; };
  // One line per check for a decision card.
  G.lines = function (p) {
    return ((p && p.gate && p.gate.checks) || []).map(function (c) {
      var who = G.name(c.agentId);
      return { agentId: c.agentId, verdict: c.verdict, text: c.verdict === 'ok' ? 'Checked by ' + who + ': OK' : (c.verdict === 'block' ? who + ' objects: ' : who + ' disagrees: ') + c.text };
    });
  };

  // <GatePanel p=${proposal} />: verdict lines, and when agents disagree one panel with both positions and the Lead's recommendation.
  G.Panel = function GatePanel(props) {
    var p = props.p, React = window.React;
    if (!p || !p.gate || !MC.html || !React) return null;
    var h = MC.html, cf = p.gate.conflict, lines = G.lines(p).filter(function (l) { return !cf || l.verdict === 'ok'; });
    return h`<div className="gate-panel" data-gate="1">
      ${lines.length ? h`<ul className="gate-lines">${lines.map(function (l, i) { return h`<li key=${i} className=${'gate-line is-' + l.verdict}>${l.text}</li>`; })}</ul>` : null}
      ${cf ? h`<section className="gate-conflict" aria-label="Agents disagree">
        <h4 className="gate-h">Your team disagrees. You decide.</h4>
        <ul className="gate-pos">${cf.positions.map(function (x, i) {
          return h`<li key=${i}><b>${G.name(x.agentId)}</b> <span className="gate-stance">${x.stance.toLowerCase()}</span><br />${x.text}</li>`;
        })}</ul>
        <p className="gate-lead"><b>${G.name('lead')} recommends:</b> ${cf.lead.text}</p>
      </section>` : null}
    </div>`;
  };

  // <ItemVerdict kind id /> for the review queue: what the Reviewer found, and (when it found something) a field for the reason to approve anyway.
  G.ItemVerdict = function ItemVerdict(props) {
    var React = window.React, w = props.w;
    if (!React || !MC.html || !w) return null;
    var v = G.forItem(w, props.kind, props.id), h = MC.html;
    if (!v) return h`<p className="gate-line is-pending">${G.name('reviewer')} has not looked at this yet.</p>`;
    if (v.verdict === 'pass') return h`<p className="gate-line is-ok">Checked by ${G.name(v.agentId)}: OK</p>`;
    var head = v.verdict === 'sent-back' ? G.name(v.agentId) + ' sent this back to ' + G.name(v.to || 'copy') : G.name(v.agentId) + ' found something worth a look';
    return h`<div className=${'gate-item is-' + v.verdict} data-verdict=${v.verdict}>
      <p className="gate-item-h"><b>${head}</b>${v.override ? ' (you approved over it: “' + v.override.reason + '”)' : ''}</p>
      <ul className="gate-reasons">${v.reasons.slice(0, 4).map(function (r, i) { return h`<li key=${i}>${r.text}</li>`; })}</ul>
    </div>`;
  };
})();
