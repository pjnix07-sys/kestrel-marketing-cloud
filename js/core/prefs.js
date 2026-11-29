/* Marketing Cloud - MC.prefs: what each role has learned about how you like things (Agents v2, lane A4).
   Preferences are explicit, per role, editable and logged: pref/add, pref/edit, pref/remove (world.prefs = {seq, items:[{id, roleId, text,
   source:'said'|'dismissed'|'edited'|'brand', rule, tick, by}]}). A preference with a RULE is enforced; one without is a note the role
   shows and the Lead reads. Everything here is a pure function of the world passed in (never MC.store.getState()).

     MC.prefs.list(world, roleId)                 -> [{id, text, source, tick, enforced}]  (roleId omitted: every role)
     MC.prefs.parse(text)                         -> a rule or null ("no discounts over 20%", "never use exclamation marks", "don't use 'cheap'")
     MC.prefs.apply(world, agentId, draft)        -> null | {drop:true, pref} | {draft, prefs:[...]}   (runtime hook, before a proposal is routed)
     MC.prefs.fromDismiss(world, proposal, why)   -> {roleId, text, rule} | null     (a dismissal with a reason becomes a preference)
     MC.prefs.fromEdit(roleId, before, after)     -> {roleId, text, rule} | null     (an edit to a draft becomes a preference)
     MC.prefs.fromBrand(world)                    -> read-only entries derived from the brand book (banned words)
     MC.ui.PrefsEditor({ roleId })                the list with edit / remove / add, in js/ui/ask.js */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var P = MC.prefs = MC.prefs || {};
  var C = MC.catalog, assign = Object.assign;

  var ROLE_IDS = ['lead', 'planner', 'lifecycle', 'audience', 'copy', 'designer', 'reviewer', 'experiments', 'pacer', 'analyst', 'steward'];
  var AGENT_ROLE = { lead: 'lead', planner: 'planner', lifecycle: 'lifecycle', guard: 'lifecycle', sendtime: 'lifecycle', scout: 'audience', copy: 'copy',
    designer: 'designer', reviewer: 'reviewer', optimizer: 'experiments', pacer: 'pacer', analyst: 'analyst', steward: 'steward' };
  P.ROLE_IDS = ROLE_IDS;
  P.roleOf = function (agentId) {
    try { if (MC.team && typeof MC.team.roleOf === 'function') { var r = MC.team.roleOf(agentId); var id = r && (r.id || r); if (typeof id === 'string' && id) return id; } } catch (e) { /* fall back */ }
    return AGENT_ROLE[agentId] || agentId;
  };
  var MAX_PER_ROLE = 30, SOURCES = ['said', 'dismissed', 'edited', 'brand'];
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function str(x) { return typeof x === 'string' ? x : ''; }
  function itemsOf(w) { return (w && w.prefs && Array.isArray(w.prefs.items)) ? w.prefs.items : []; }
  function clean(t) { return str(t).replace(/\s+/g, ' ').trim(); }

  /* ---------------- reading a sentence into a rule ---------------- */
  var RULE_KINDS = ['maxDiscount', 'noDiscount', 'noExclaim', 'avoidWord', 'avoidKind', 'avoidChannel'];
  P.RULE_KINDS = RULE_KINDS;
  P.parse = function (text) {
    var t = clean(text).toLowerCase(), m;
    if (!t) return null;
    if ((m = /\b(?:no|never|don'?t|do not|avoid|stop)\b.*?\b(?:discounts?|offers?|percent off)\b.*?\b(?:over|above|more than|beyond|higher than|greater than|bigger than)\s+(\d{1,2})\s*(?:%|percent|per cent)/.exec(t))
      || (m = /\b(?:max(?:imum)?|cap|limit|at most|up to)\b.*?\b(?:discount|offer)s?\b.*?(\d{1,2})\s*(?:%|percent)/.exec(t))) {
      return { kind: 'maxDiscount', value: Math.min(70, Math.max(1, parseInt(m[1], 10))) };
    }
    if (/\b(?:no|never|don'?t|do not|avoid|stop)\b.*\b(?:discount|discounts|discounting|percent off|% off)\b/.test(t)) return { kind: 'noDiscount' };
    if (/\b(?:no|never|don'?t|do not|avoid|stop)\b.*\bexclamation/.test(t)) return { kind: 'noExclaim' };
    if ((m = /\b(?:never|don'?t|do not|avoid|stop|no)\b.*?\b(?:use|using|say|saying|write|writing|include|mention)\b\s+(?:the\s+)?(?:word\s+|words\s+|phrase\s+)?["“']([^"”']{2,30})["”']/.exec(t))) return { kind: 'avoidWord', word: m[1].trim() };
    if ((m = /\b(?:never|don'?t|do not|avoid|stop)\b.*?\b(?:use|using|say|saying|write|writing|include|mention)\b\s+(?:the\s+)?(?:word\s+|phrase\s+)([a-z][a-z' -]{1,28})$/.exec(t))) return { kind: 'avoidWord', word: m[1].trim() };
    if ((m = /\b(?:no|never|don'?t|do not|avoid|stop)\b.*?\b(sms|text messages?|push|social|email)\b.*?\b(?:suggest|propose|send|campaigns?|proposals?)?\b/.exec(t)) && /\b(suggest|propose|proposal|send|campaign)/.test(t)) {
      var ch = /sms|text/.test(m[1]) ? 'sms' : m[1];
      return { kind: 'avoidChannel', channel: ch };
    }
    if ((m = /\b(?:never|don'?t|do not|stop)\b.*\b(?:suggest|propose|draft)\b\s+(?:more\s+)?([a-z-]{3,30})\b/.exec(t)) && /-/.test(m[1])) return { kind: 'avoidKind', proposalKind: m[1] };
    return null;
  };
  function ruleError(r) {
    if (r === undefined || r === null) return null;
    if (!isObj(r) || RULE_KINDS.indexOf(r.kind) < 0) return 'That preference rule isn’t one the agents understand.';
    if (r.kind === 'maxDiscount' && !(typeof r.value === 'number' && r.value >= 1 && r.value <= 70)) return 'A discount limit is a number from 1 to 70.';
    if (r.kind === 'avoidWord' && !(typeof r.word === 'string' && r.word.trim().length >= 2 && r.word.length <= 30)) return 'Give the word or phrase to avoid.';
    if (r.kind === 'avoidKind' && !(typeof r.proposalKind === 'string' && /^[a-z0-9-]{2,40}$/.test(r.proposalKind))) return 'Unknown kind of suggestion.';
    if (r.kind === 'avoidChannel' && ['email', 'sms', 'push', 'social', 'web'].indexOf(r.channel) < 0) return 'Unknown channel.';
    return null;
  }
  function cleanRule(r) {
    if (!isObj(r)) return null;
    var o = { kind: r.kind };
    if (r.kind === 'maxDiscount') o.value = r.value;
    if (r.kind === 'avoidWord') o.word = r.word.trim().toLowerCase();
    if (r.kind === 'avoidKind') o.proposalKind = r.proposalKind;
    if (r.kind === 'avoidChannel') o.channel = r.channel;
    return o;
  }

  /* ---------------- logged catalog actions ---------------- */
  function putPrefs(world, items, seq) { world.prefs = { seq: seq === undefined ? ((world.prefs && world.prefs.seq) || 0) : seq, items: items }; }
  function byId(world, id) { return itemsOf(world).filter(function (x) { return x.id === id; })[0] || null; }
  if (C && C.define) {
    C.define('pref/add', {
      by: ['user'],
      label: 'Teach a role a preference',
      entity: function () { return undefined; },
      validate: function (world, p) {
        if (!isObj(p)) return 'Missing preference.';
        if (ROLE_IDS.indexOf(p.roleId) < 0) return 'Unknown role.';
        var t = clean(p.text);
        if (t.length < 3 || t.length > 160) return 'Say it in a short sentence (3 to 160 characters).';
        if (p.source !== undefined && SOURCES.indexOf(p.source) < 0) return 'Unknown source.';
        var e = ruleError(p.rule); if (e) return e;
        var mine = itemsOf(world).filter(function (x) { return x.roleId === p.roleId; });
        if (mine.length >= MAX_PER_ROLE) return 'Thirty preferences is the limit for one role. Remove one first.';
        if (mine.some(function (x) { return x.text.toLowerCase() === t.toLowerCase(); })) return 'That role already knows this.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var seq = ((world.prefs && world.prefs.seq) || 0) + 1, rule = isObj(p.rule) ? cleanRule(p.rule) : P.parse(p.text);
        var it = { id: 'pf-' + seq, roleId: p.roleId, text: clean(p.text), source: p.source || 'said', rule: rule, tick: ctx.tick, by: ctx.by || null };
        if (typeof p.from === 'string') it.from = p.from.slice(0, 60);
        putPrefs(world, itemsOf(world).concat([it]), seq);
        ctx.created.push(it.id);
      },
      inverse: function () { return [{ type: 'pref/remove', payload: { id: '$created:0' } }]; },
      describe: function (world, p) { return 'You taught ' + roleName(p.roleId) + ': “' + clean(p.text).slice(0, 80) + '”'; }
    });
    C.define('pref/edit', {
      by: ['user'],
      label: 'Change a preference',
      entity: function () { return undefined; },
      validate: function (world, p) {
        if (!isObj(p) || !byId(world, p.id)) return 'That preference is gone.';
        var t = clean(p.text);
        if (t.length < 3 || t.length > 160) return 'Say it in a short sentence (3 to 160 characters).';
        return ruleError(p.rule);
      },
      reduce: function (world, p, ctx) {
        var t = clean(p.text), rule = isObj(p.rule) ? cleanRule(p.rule) : P.parse(t);
        putPrefs(world, itemsOf(world).map(function (x) { return x.id === p.id ? assign({}, x, { text: t, rule: rule, editedTick: ctx.tick }) : x; }));
      },
      inverse: function (world, p) { var o = byId(world, p.id); return o ? [{ type: 'pref/edit', payload: { id: o.id, text: o.text, rule: o.rule || undefined } }] : []; },
      describe: function (world, p) { return 'You changed what ' + roleName((byId(world, p.id) || {}).roleId) + ' knows about you'; }
    });
    C.define('pref/remove', {
      by: ['user'],
      label: 'Forget a preference',
      entity: function () { return undefined; },
      validate: function (world, p) { return isObj(p) && byId(world, p.id) ? null : 'That preference is already gone.'; },
      reduce: function (world, p) { putPrefs(world, itemsOf(world).filter(function (x) { return x.id !== p.id; })); },
      inverse: function (world, p) {
        var o = byId(world, p.id);
        return o ? [{ type: 'pref/add', payload: { roleId: o.roleId, text: o.text, source: o.source, rule: o.rule || undefined } }] : [];
      },
      describe: function (world, p) { var o = byId(world, p.id); return 'You asked ' + roleName(o && o.roleId) + ' to forget: “' + (o ? o.text.slice(0, 60) : '') + '”'; }
    });
  }
  function roleName(roleId) { return MC.ask && MC.ask.roleName ? MC.ask.roleName(roleId) : (roleId || 'The role'); }

  /* ---------------- reading ---------------- */
  P.fromBrand = function (world) {
    var b = (MC.brand && MC.brand.banned) ? MC.brand.banned(world) : [];
    if (!b.length) return [];
    return [{ id: 'brand:banned', roleId: 'copy', text: 'Never use: ' + b.slice(0, 8).join(', ') + (b.length > 8 ? ' and ' + (b.length - 8) + ' more' : ''), source: 'brand', tick: 0, enforced: true, derived: true, route: { route: 'content', focus: { tab: 'brand' } } }];
  };
  P.list = function (world, roleId) {
    var out = itemsOf(world).filter(function (x) { return !roleId || x.roleId === roleId; }).map(function (x) {
      return { id: x.id, roleId: x.roleId, text: x.text, source: x.source, tick: x.tick, enforced: !!x.rule };
    });
    return out.concat(P.fromBrand(world).filter(function (x) { return !roleId || x.roleId === roleId; }));
  };
  P.count = function (world, roleId) { return itemsOf(world).filter(function (x) { return !roleId || x.roleId === roleId; }).length; };

  /* ---------------- learning from what you do (suggestions the UI records through pref/add) ---------------- */
  P.fromDismiss = function (world, proposal, why) {
    var t = clean(why);
    if (!proposal || t.length < 3) return null;
    var roleId = P.roleOf(proposal.agentId);
    return { roleId: roleId, text: t.slice(0, 160), rule: P.parse(t), source: 'dismissed', from: proposal.id };
  };
  P.fromEdit = function (roleId, before, after) {
    var a = clean(before), b = clean(after);
    if (!a || !b || a === b) return null;
    if (/!/.test(a) && !/!/.test(b)) return { roleId: roleId, text: 'Never use exclamation marks.', rule: { kind: 'noExclaim' }, source: 'edited' };
    var aw = a.toLowerCase().split(/\s+/), bw = b.toLowerCase().split(/\s+/);
    var gone = aw.filter(function (x) { return x.length > 3 && bw.indexOf(x) < 0; });
    if (b.length < a.length * 0.75 && bw.every(function (x) { return aw.indexOf(x) >= 0; })) return { roleId: roleId, text: 'Prefers shorter wording.', rule: null, source: 'edited' };
    if (gone.length === 1 && bw.length >= aw.length - 1) { var wd = gone[0].replace(/[^a-z'-]/g, ''); if (wd.length > 3) return { roleId: roleId, text: 'Don’t use “' + wd + '”.', rule: { kind: 'avoidWord', word: wd }, source: 'edited' }; }
    return null;
  };

  /* ---------------- applying (runtime hook: before a draft becomes a proposal) ---------------- */
  function discountOf(v, depth) {
    depth = depth || 0;
    if (depth > 6 || v === null || v === undefined) return 0;
    if (typeof v === 'string') return 0;
    if (Array.isArray(v)) return v.reduce(function (m, x) { return Math.max(m, discountOf(x, depth + 1)); }, 0);
    if (isObj(v)) {
      var m0 = 0;
      if (v.type === 'percent' && typeof v.value === 'number') m0 = v.value;
      Object.keys(v).sort().forEach(function (k) {
        var x = v[k];
        if ((k === 'offer' || k === 'offerTier') && typeof x === 'string') { var mm = /^pct(\d{1,2})$/.exec(x); if (mm) m0 = Math.max(m0, parseInt(mm[1], 10)); }
        else m0 = Math.max(m0, discountOf(x, depth + 1));
      });
      return m0;
    }
    return 0;
  }
  P.discountOf = function (d) { return discountOf(d && d.actions); };
  function textOf(v, depth) {
    depth = depth || 0;
    if (depth > 7 || v === null || v === undefined) return '';
    if (typeof v === 'string') return v + ' ';
    if (Array.isArray(v)) return v.map(function (x) { return textOf(x, depth + 1); }).join('');
    if (isObj(v)) return Object.keys(v).sort().map(function (k) { return textOf(v[k], depth + 1); }).join('');
    return '';
  }
  function mapStrings(v, fn, depth) {
    depth = depth || 0;
    if (typeof v === 'string') return fn(v);
    if (depth > 8 || v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(function (x) { return mapStrings(x, fn, depth + 1); });
    var o = {};
    Object.keys(v).forEach(function (k) { o[k] = mapStrings(v[k], fn, depth + 1); });
    return o;
  }
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  P.apply = function (world, agentId, draft) {
    if (!draft || typeof draft !== 'object') return null;
    var role = P.roleOf(agentId), mine = itemsOf(world).filter(function (x) { return x.roleId === role && x.rule; });
    if (!mine.length) return null;
    var cur = draft, used = [];
    for (var i = 0; i < mine.length; i++) {
      var pf = mine[i], r = pf.rule;
      if (r.kind === 'maxDiscount' && discountOf(cur.actions) > r.value) return { drop: true, pref: { id: pf.id, text: pf.text }, why: 'Dropped: you said “' + pf.text + '”.' };
      if (r.kind === 'noDiscount' && discountOf(cur.actions) > 0) return { drop: true, pref: { id: pf.id, text: pf.text }, why: 'Dropped: you said “' + pf.text + '”.' };
      if (r.kind === 'avoidKind' && cur.kind === r.proposalKind) return { drop: true, pref: { id: pf.id, text: pf.text }, why: 'Dropped: you said “' + pf.text + '”.' };
      if (r.kind === 'avoidChannel' && ((cur.target && cur.target.channel === r.channel) || (cur.actions || []).some(function (a) { var pl = a && a.payload; return pl && (pl.channel === r.channel || (pl.variant && pl.variant.channel === r.channel)); })))
        return { drop: true, pref: { id: pf.id, text: pf.text }, why: 'Dropped: you said “' + pf.text + '”.' };
      if (r.kind === 'avoidWord' && new RegExp('(^|[^a-z])' + esc(r.word) + '([^a-z]|$)', 'i').test(textOf(cur.actions)))
        return { drop: true, pref: { id: pf.id, text: pf.text }, why: 'Dropped: it uses \u201c' + r.word + '\u201d and you said \u201c' + pf.text + '\u201d.' };
      if (r.kind === 'noExclaim' && /!/.test(textOf(cur.actions))) {
        cur = assign({}, cur, { actions: mapStrings(cur.actions, function (s) { return s.indexOf('!') >= 0 && !/^[$\w-]+$/.test(s) ? s.replace(/!+/g, '.') : s; }) });
        used.push({ id: pf.id, text: pf.text });
      }
    }
    if (!used.length) return null;
    cur.rationale = (cur.rationale || '') + ' Adjusted to follow what you told me: “' + used[0].text + '”.';
    cur.pref = used[0];
    return { draft: cur, prefs: used };
  };
})();
