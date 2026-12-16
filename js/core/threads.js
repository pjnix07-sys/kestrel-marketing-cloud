/* Marketing Cloud - MC.threads: the companion's conversations (L0 prototype of G1, G3 and G4; docs/NEXT-AGENTIC.md).
   The agent works beside the marketer where they are. One THREAD per context (route + the open object + the selected part), so "Copy, looking at your
   SMS: Message" keeps its own back and forth. You say something, a role answers with COMPONENTS (a before/after diff, a chart, a metric line, a link, buttons),
   never free HTML, and you can reply to refine it ("shorter", "keep the price").

   World slice (created on the first thread action, so a world that never used a thread is unchanged): world.threads = { seq, items: [Thread] }
     Thread = { id, key, route, object: {kind, id}|null, objectKey, part, label, roleId, tick, turns: [Turn] }
     Turn   = { id, by: 'you'|'agent', roleId?, text, tick, brain?: 'rules'|'claude', skillId?, intent?, result?: Result, moment?: {id, why, uninvited}, resolved: {key: outcome} }
     Result = { text, steps: [string], parts: [Part] }      Part = one of T.parts (diff, chart, metric, link, options, did)
   Logged catalog actions (replay never calls an API): thread/open, thread/say, thread/result, thread/resolve.
     thread/say by 'you' runs the RULES brain inside the reducer (a pure function of the world and the payload, so replay is exact) and stores that answer.
     When Claude is connected the UI then writes thread/result {brain:'claude'} with the validated answer; the rules answer stays if Claude fails.
   Pending edits: a diff item with a `field` (a path in the builder's fields, e.g. "text" or "follow.0.text") is a PENDING change on the open object until the
   marketer keeps or drops it (thread/resolve). T.pending(world, objectKey) lists them; the builder draws them on the frame. Nothing is saved by this module.
   Also here: the rules skills for the SMS builder (registered on Copy through MC.ask.skill, so routing is the existing one), the Home brief, the Claude brain
   (Haiku for builder turns, Sonnet for the Home brief), and a UI-only "live" store that says which part an agent is working on right now (never logged). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var T = MC.threads = MC.threads || {};
  var C = MC.catalog, A = MC.ask, assign = Object.assign;

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function str(x) { return typeof x === 'string' ? x : ''; }
  function low(s) { return str(s).toLowerCase(); }
  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function report(e) { if (window.console && console.error) console.error(e); }
  function cap(s, n) { s = str(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }

  /* ======================= small helpers ======================= */
  // path access into builder fields: "text", "keyword.line", "follow.0.text"
  T.getPath = function (obj, path) {
    var cur = obj, ps = str(path).split('.');
    for (var i = 0; i < ps.length; i++) { if (cur === undefined || cur === null) return undefined; cur = cur[ps[i]]; }
    return cur;
  };
  T.setPath = function (obj, path, val) {
    var ps = str(path).split('.');
    function rec(cur, i) {
      var k = Array.isArray(cur) ? +ps[i] : ps[i], copy = Array.isArray(cur) ? cur.slice() : assign({}, cur);
      copy[k] = i === ps.length - 1 ? val : rec(cur ? cur[k] : undefined, i + 1);
      return copy;
    }
    return rec(obj || {}, 0);
  };
  T.show = function (v) { return typeof v === 'string' ? v : (v === undefined || v === null || v === '' ? 'empty' : (Array.isArray(v) ? plural(v.length, 'item') : (typeof v === 'boolean' ? (v ? 'on' : 'off') : cap(JSON.stringify(v), 90)))); };

  var ROLE_SHORT = { lead: 'Lead', planner: 'Campaigns', lifecycle: 'Lifecycle', audience: 'Audiences', copy: 'Copy', designer: 'Design', reviewer: 'Review', experiments: 'Experiments', pacer: 'Budget', analyst: 'Analyst', architect: 'Data model', steward: 'Data' };
  T.shortRole = function (id) { return ROLE_SHORT[id] || (A && A.roleName ? A.roleName(id) : 'The team'); };
  T.agentOf = function (roleId) { return A && A.agentOf ? A.agentOf(roleId) : roleId; };

  /* ======================= state ======================= */
  function slice(w) { return (w && w.threads && Array.isArray(w.threads.items)) ? w.threads : { seq: 0, items: [] }; }
  T.list = function (w) { return slice(w).items.slice(); };
  T.get = function (w, id) { return slice(w).items.filter(function (t) { return t.id === id; })[0] || null; };
  T.byKey = function (w, key) { return slice(w).items.filter(function (t) { return t.key === key; })[0] || null; };
  T.objectKey = function (o) { return isObj(o) && o.kind ? str(o.kind) + ':' + str(o.id) : ''; };
  T.key = function (c) { c = c || {}; return [str(c.route), T.objectKey(c.object), str(c.part)].join('|'); };
  function put(world, items, seq) { world.threads = { seq: seq === undefined ? slice(world).seq : seq, items: items.slice(-30) }; }
  function setThread(world, th) { put(world, slice(world).items.map(function (t) { return t.id === th.id ? th : t; })); }
  T.latestAgentTurn = function (th) { var t = th ? th.turns : []; for (var i = t.length - 1; i >= 0; i--) if (t[i].by === 'agent') return t[i]; return null; };

  /* ======================= parts: the registry's data side (the renderers are in js/ui/companion.js) ======================= */
  function cleanAct(a) { return isObj(a) && typeof a.type === 'string' && a.type.length < 40 ? { type: a.type, payload: clone(isObj(a.payload) ? a.payload : {}) } : undefined; }
  function cleanFocus(f) { return isObj(f) ? clone(f) : (typeof f === 'string' && f ? f.slice(0, 80) : undefined); }
  function cleanCtxPick(c) {
    var o = {};
    if (!isObj(c)) return o;
    ['tone', 'channel', 'pick'].forEach(function (k) { if (typeof c[k] === 'string') o[k] = c[k].slice(0, 40); });
    if (typeof c.roleId === 'string' && ROLE_SHORT[c.roleId]) o.roleId = c.roleId;
    if (c.delegate === '1' || c.delegate === 'live') o.delegate = c.delegate;   /* Lane U: a delegated task (live = the steps land one at a time) */
    if (isObj(c.spec)) o.spec = clone(c.spec);
    if (isObj(c.can)) { o.can = {}; ['undo', 'redo', 'layout', 'link', 'name', 'draft'].forEach(function (k) { if (c.can[k] !== undefined) o.can[k] = !!c.can[k]; }); }   /* QA lane G: what the builder can do for typed asks */
    if (isObj(c.opResult)) o.opResult = { ok: !!c.opResult.ok, text: cap(str(c.opResult.text), 300) };   /* what the builder just did for a typed ask (undo, a link, the first name), said by the skill */
    return o;
  }
  T.parts = {
    // before/after changes. With `field` an item is a pending edit on the open object (Keep/Drop); with part-level `apply` it is one catalog action (Apply).
    diff: function (p) {
      var items = (Array.isArray(p.items) ? p.items : []).slice(0, 8).map(function (it, i) {
        var o = { key: str(it.key).slice(0, 60) || ('d' + i), label: cap(it.label, 60), before: cap(str(it.before), 600), after: cap(str(it.after), 600) };
        if (typeof it.field === 'string') o.field = it.field.slice(0, 60);
        if (Array.isArray(it.units) && it.units.length === 2 && it.units.every(function (n) { return typeof n === 'number' && isFinite(n); })) o.units = [it.units[0], it.units[1]];
        if (typeof it.part === 'string') o.part = it.part.slice(0, 40);
        if (it.value !== undefined) o.value = clone(it.value);
        return o;
      });
      if (!items.length) return null;
      var o = { type: 'diff', items: items };
      if (cleanAct(p.apply)) o.apply = cleanAct(p.apply);
      if (isObj(p.then) && typeof p.then.route === 'string') o.then = { route: p.then.route.slice(0, 30), focus: cleanFocus(p.then.focus) };
      return o;
    },
    chart: function (p) { return ['revenue'].indexOf(p.chart) >= 0 ? { type: 'chart', chart: p.chart, caption: cap(p.caption, 140) } : null; },
    metric: function (p) { return str(p.label) && (str(p.value) || p.value === 0) ? { type: 'metric', label: cap(p.label, 60), value: cap(String(p.value), 40), note: cap(p.note, 120) } : null; },
    link: function (p) { return str(p.label) && str(p.route) ? { type: 'link', label: cap(p.label, 100), route: p.route.slice(0, 30), focus: cleanFocus(p.focus) } : null; },
    // buttons: reply (sends that sentence as your next turn), act (one logged catalog action), ctx (asks the same question again with more detail)
    options: function (p) {
      var opts = (Array.isArray(p.options) ? p.options : []).slice(0, 6).map(function (x) {
        var o = { label: cap(x.label, 80) };
        if (!o.label) return null;
        if (x.note) o.note = cap(x.note, 120);
        if (typeof x.reply === 'string') o.reply = x.reply.slice(0, 200);
        if (cleanAct(x.act)) o.act = cleanAct(x.act);
        if (isObj(x.ctx)) o.ctx = cleanCtxPick(x.ctx);
        if (x.primary) o.primary = true;
        return o;
      }).filter(Boolean);
      if (!opts.length) return null;
      var o = { type: 'options', options: opts };
      if (str(p.title)) o.title = cap(p.title, 220);
      if (str(p.why)) o.why = cap(p.why, 240);
      if (str(p.agentId)) o.agentId = p.agentId.slice(0, 20);
      if (str(p.undo)) o.undo = cap(p.undo, 160);
      return o;
    },
    // three versions of one part: picking one lands it as a pending edit. Each: { key, angle, label, how, edits: [{field, label, part, before, after}], chars, predict?: {score, delta, lo, hi} }
    variants: function (p) {
      var items = (Array.isArray(p.items) ? p.items : []).slice(0, 3).map(function (v, i) {
        var edits = (Array.isArray(v.edits) ? v.edits : []).slice(0, 4).map(function (e) { return { field: str(e.field).slice(0, 60), label: cap(e.label, 60), part: str(e.part).slice(0, 40), before: cap(str(e.before), 600), after: cap(str(e.after), 600) }; }).filter(function (e) { return e.field && e.after; });
        if (!edits.length) return null;
        var o = { key: str(v.key).slice(0, 20) || 'v' + i, angle: str(v.angle).slice(0, 20), label: cap(v.label, 60), how: cap(v.how, 140), edits: edits, chars: typeof v.chars === 'number' ? v.chars : undefined };
        if (isObj(v.predict) && isFinite(v.predict.score)) o.predict = { score: Math.round(v.predict.score), delta: Math.round(v.predict.delta || 0), lo: +v.predict.lo, hi: +v.predict.hi };
        return o;
      }).filter(Boolean);
      return items.length ? { type: 'variants', title: cap(p.title, 80), field: str(p.field).slice(0, 60), part: str(p.part).slice(0, 40), items: items } : null;
    },
    // what a review found: numbered pins on the frame. Each: { n, key, severity, category, title, detail, part, fixLabel?, fix?: [pending-edit items] }
    findings: function (p) {
      var items = (Array.isArray(p.items) ? p.items : []).slice(0, 8).map(function (x, i) {
        var o = { n: i + 1, key: str(x.key).slice(0, 50) || 'f' + i, severity: x.severity === 'error' ? 'error' : 'warn', category: cap(x.category, 24) || 'Clarity', title: cap(x.title, 100), detail: cap(x.detail, 200), part: str(x.part).slice(0, 40) };
        if (x.fixLabel) o.fixLabel = cap(x.fixLabel, 60);
        if (Array.isArray(x.fix) && x.fix.length) o.fix = x.fix.slice(0, 6).map(function (it, k) { var r = { key: str(it.key).slice(0, 60) || 'x' + k, label: cap(it.label, 60), before: cap(str(it.before), 600), after: cap(str(it.after), 600), field: str(it.field).slice(0, 60) }; if (it.part) r.part = str(it.part).slice(0, 40); if (it.value !== undefined) r.value = clone(it.value); return r; });
        return o.title ? o : null;
      }).filter(Boolean);
      return items.length ? { type: 'findings', items: items } : null;
    },
    // other channels to make linked drafts for; the button runs the logged studio/save actions
    adapt: function (p) {
      var kinds = (Array.isArray(p.kinds) ? p.kinds : []).filter(function (k) { return ['sms', 'push', 'social'].indexOf(k) >= 0; }).slice(0, 3);
      return kinds.length ? { type: 'adapt', kinds: kinds, source: cap(p.source, 400) } : null;
    },
    // commands (the same run descriptors the palette runs, MC.commands.run); auto ones run as soon as the answer lands
    commands: function (p) {
      var items = (Array.isArray(p.items) ? p.items : []).slice(0, 4).map(function (x) { return isObj(x) && isObj(x.run) ? { id: str(x.id).slice(0, 80), title: cap(x.title, 90), sub: cap(x.sub, 200), disabled: x.disabled ? cap(x.disabled, 160) : null, auto: !!x.auto, run: clone(x.run) } : null; }).filter(Boolean);
      return items.length ? { type: 'commands', items: items } : null;
    },
    // what the team already did, each with its own Undo
    did: function (p) {
      var items = (Array.isArray(p.items) ? p.items : []).slice(0, 4).map(function (x) { return { text: cap(x.text, 200), agentId: str(x.agentId).slice(0, 20), undo: cleanAct(x.undo) }; }).filter(function (x) { return x.text; });
      return items.length ? { type: 'did', title: cap(p.title, 80), items: items } : null;
    }
  };
  T.clean = function (r) {
    r = isObj(r) ? r : {};
    var parts = (Array.isArray(r.parts) ? r.parts : []).slice(0, 8).map(function (p) { var f = isObj(p) && T.parts[p.type]; try { return f ? f(p) : null; } catch (e) { report(e); return null; } }).filter(Boolean);
    return { text: cap(r.text, 600) || 'Done.', steps: (Array.isArray(r.steps) ? r.steps : []).slice(0, 8).map(function (s) { return cap(s, 140); }).filter(Boolean), parts: parts };
  };
  // An ask-skill result (kind, text, diff, apply, options, evidence) as thread parts: reuse every existing skill unchanged.
  T.fromAskResult = function (res) {
    res = isObj(res) ? res : {};
    var parts = [];
    if (Array.isArray(res.diff) && res.diff.length) parts.push({ type: 'diff', items: res.diff.map(function (d, i) { return { key: 'd' + i, label: d.label, before: d.before, after: d.after }; }), apply: res.apply, then: res.then });
    else if (res.apply) parts.push({ type: 'options', options: [{ label: 'Apply', primary: true, act: res.apply }] });
    if (Array.isArray(res.options) && res.options.length) {
      if (res.kind === 'question') parts.push({ type: 'options', options: res.options.map(function (o) { return { label: o.label || o.text, ctx: o.ctx }; }) });
      else parts.push({ type: 'options', title: 'Pick one to use', options: res.options.map(function (o) { return { label: o.text || o.label, note: o.note, act: o.apply }; }) });
    }
    (Array.isArray(res.evidence) ? res.evidence : []).slice(0, 3).forEach(function (e) { parts.push({ type: 'link', label: e.label, route: e.route, focus: e.focus }); });
    if (res.chart) parts.push({ type: 'chart', chart: res.chart });
    return { text: res.text, steps: res.steps || [], parts: parts };
  };

  /* ======================= context the rules and Claude see ======================= */
  function cleanFields(f, depth) {
    depth = depth || 0;
    if (typeof f === 'string') return f.slice(0, 1000);
    if (typeof f === 'number' || typeof f === 'boolean' || f === null) return f;
    if (depth > 3) return undefined;
    if (Array.isArray(f)) return f.slice(0, 10).map(function (x) { return cleanFields(x, depth + 1); });
    if (isObj(f)) { var o = {}; Object.keys(f).slice(0, 30).forEach(function (k) { var v = cleanFields(f[k], depth + 1); if (v !== undefined) o[k] = v; }); return o; }
    return undefined;
  }
  T.cleanCtx = function (c) {
    var o = {};
    if (!isObj(c)) return o;
    if (typeof c.route === 'string') o.route = c.route.slice(0, 20);
    if (isObj(c.object) && typeof c.object.kind === 'string') o.object = { kind: c.object.kind.slice(0, 30), id: str(c.object.id).slice(0, 60) };
    if (typeof c.part === 'string') o.part = c.part.slice(0, 40);
    if (typeof c.builder === 'string') o.builder = c.builder.slice(0, 20);
    if (isObj(c.fields)) o.fields = cleanFields(c.fields);
    if (typeof c.label === 'string') o.label = c.label.slice(0, 80);
    if (Array.isArray(c.issues)) o.issues = c.issues.slice(0, 8).map(function (i) { return { id: str(i.id).slice(0, 50), severity: i.severity === 'error' ? 'error' : (i.severity === 'info' ? 'info' : 'warn'), rule: str(i.rule).slice(0, 40), category: str(i.category).slice(0, 24), title: cap(i.title, 100), detail: cap(i.detail, 200), part: str(i.part).slice(0, 40), fixLabel: cap(i.fixLabel, 60), fix: Array.isArray(i.fix) ? clone(i.fix.slice(0, 6)) : undefined }; });
    assign(o, cleanCtxPick(c));
    return o;
  };

  /* ======================= pending edits (the layer on the canvas) ======================= */
  function diffsOf(turn) {
    var out = [];
    ((turn.result && turn.result.parts) || []).forEach(function (p, pi) { if (p.type === 'diff' && !p.apply) p.items.forEach(function (it) { if (it.field) out.push({ item: it, partIndex: pi }); }); });
    return out;
  }
  // Every unresolved edit on the object, newest per field winning: [{threadId, turnId, item, key}]
  T.pending = function (w, objectKey) {
    var byField = {}, order = [];
    slice(w).items.forEach(function (th) {
      if (!objectKey || th.objectKey !== objectKey) return;
      th.turns.forEach(function (turn) {
        if (turn.by !== 'agent') return;
        diffsOf(turn).forEach(function (d) {
          var open = !(turn.resolved && turn.resolved[d.item.key]);
          if (d.item.field in byField && order.indexOf(d.item.field) >= 0) order.splice(order.indexOf(d.item.field), 1);
          byField[d.item.field] = open ? { threadId: th.id, turnId: turn.id, item: d.item, key: d.item.key } : null;
          if (open) order.push(d.item.field);
        });
      });
    });
    return order.map(function (f) { return byField[f]; }).filter(Boolean);
  };
  // The text the next refinement starts from: the newest pending suggestion for this field, else what is in the builder now.
  function baseFor(th, field, current) {
    if (!th) return current;
    for (var i = th.turns.length - 1; i >= 0; i--) {
      var t = th.turns[i]; if (t.by !== 'agent') continue;
      var ds = diffsOf(t).filter(function (d) { return d.item.field === field; })[0];
      if (ds) return (t.resolved && t.resolved[ds.item.key]) ? current : (typeof ds.item.value === 'string' ? ds.item.value : ds.item.after);
    }
    return current;
  }
  function lastIntent(th) { for (var i = th.turns.length - 1; i >= 0; i--) if (th.turns[i].by === 'agent' && th.turns[i].intent) return th.turns[i].intent; return null; }

  /* ======================= rules brain: the SMS builder ======================= */
  var FILLER = /\b(really|very|just|simply|actually|absolutely|totally|basically|truly|extremely|incredibly|quite|definitely|amazing|awesome|exciting)\s+/gi;
  var PHRASES = [
    [/\bwe(?:'|’)re (?:excited|happy|pleased|thrilled) to (?:announce|share|tell you) that\s+/gi, ''],
    [/\byou can (?:now )?(get|save|shop|enjoy|grab)\b/gi, '$1'],
    [/\bevery single\b/gi, 'every'],
    [/\b(?:right )?now through\b/gi, 'through'],
    [/\b(?:in|at) (?:the|our) (?:store|shop|stores|shops)\b/gi, ''],
    [/\s+before (?:it|the sale|this) ends\b/gi, ', ends'],
    [/\b(?:is|are) on this (weekend|week)\b/gi, 'this $1'],
    [/\bis (?:now )?(?:on|live)\b/gi, 'is on'],
    [/\ba (?:wide )?(?:range|selection) of\b/gi, ''],
    [/\bour (?:latest|newest|biggest|best)\b/gi, 'our'],
    [/\bin order to\b/gi, 'to'], [/\bdue to the fact that\b/gi, 'because'], [/\bplease note that\s+/gi, ''],
    [/\bclick here to\b/gi, ''], [/\bdon(?:'|’)t miss out(?: on this)?[.!]?\s*/gi, '']
  ];
  function tidy(s) { return str(s).replace(/\s{2,}/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/([,;:])\s*([.!?])/g, '$2').replace(/(^|[.!?]\s+)([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); }).replace(/\s+$/, '').replace(/^\s+/, '').replace(/,\s*(?=\{link\})/, ' '); }
  // Things a shorter text must still say: tokens, prices, percentages, dates and days.
  var KEEP_RE = /\{[^}]+\}|\$\d[\d,.]*|\d+(?:\.\d+)?\s?%(?:\s?off)?|\b(?:today|tonight|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2})\b/gi;
  function bitsOf(text) { var m = str(text).match(KEEP_RE) || [], seen = {}, out = []; m.forEach(function (b) { var k = b.toLowerCase().replace(/\s+/g, ' '); if (!seen[k]) { seen[k] = 1; out.push(b); } }); return out; }
  function hasBit(text, bit) { return low(text).replace(/\s+/g, ' ').indexOf(low(bit).replace(/\s+/g, ' ')) >= 0; }
  function priceBitsOf(text) { return bitsOf(text).filter(function (b) { return /[$%]/.test(b); }); }
  function sentences(s) { return str(s).split(/(?<=[.!?])\s+/).filter(Boolean); }
  // shortenSms(text, {level, protect, sender}) -> {text, steps}. Each step is kept only if every protected bit survives it.
  T.shortenSms = function (text, o) {
    o = o || {};
    var cur = str(text), steps = [], protect = (o.protect || []).slice(), level = o.level || 1;
    function safe(next) { return protect.every(function (b) { return hasBit(next, b); }); }
    function step(label, fn) { var n = tidy(fn(cur)); if (n && n !== cur && n.length < cur.length && safe(n)) { steps.push(label + ' (' + (cur.length - n.length) + ' fewer)'); cur = n; } }
    protect = protect.concat((str(text).match(/\{[^}]+\}/g) || []));
    step('Took out filler words', function (s) { return s.replace(FILLER, ''); });
    step('Tightened the wording', function (s) { PHRASES.forEach(function (p) { s = s.replace(p[0], p[1]); }); return s; });
    var sender = str(o.sender).trim(), m = /^([^:\n]{4,40}):\s/.exec(cur);
    if (m && sender && low(m[1]) === low(sender) && /\s/.test(sender)) step('Shortened the brand name to “' + sender.split(/\s+/)[0] + '”', function (s) { return sender.split(/\s+/)[0] + s.slice(m[1].length); });
    if (level >= 2) {
      var ss = sentences(cur);
      if (ss.length >= 2) {
        var score = ss.map(function (x) { return bitsOf(x).length * 3 + (/\b(shop|get|visit|use|tap|reply|book|see|order)\b/i.test(x) ? 1 : 0); }), worst = 0;
        score.forEach(function (v, i) { if (v < score[worst]) worst = i; });
        if (score[worst] === 0) step('Dropped “' + cap(ss[worst], 40) + '”, which carries no price, date or link', function () { return ss.filter(function (x, i) { return i !== worst; }).join(' '); });
      }
      step('Dropped the lead-in clause, which carries no price, date or link', function (s) {
        var m = /^((?:[^:\n]{2,30}:\s)?)([^,.!?{]{8,}?),\s+(?:and\s+)?(.+)$/.exec(s);
        return m && !bitsOf(m[2]).length && bitsOf(m[3]).some(function (b) { return /[$%]/.test(b); }) ? m[1] + m[3].charAt(0).toUpperCase() + m[3].slice(1) : s;
      });
      step('Trimmed the call to action', function (s) { return s.replace(/\b(Shop|Get|Order|Visit|See|Book)( now| today)? (?:before|until|while|and|so)\b[^.{]*?(?=\s*\{|\s*[.!?]|$)/i, '$1$2'); });
    }
    return { text: cur, steps: steps };
  };

  /* ======================= the builder registry: what each builder lets an agent edit =======================
     T.registerBuilder(kind, { name, noun, tokens, inline, fields(f) -> [{ path, label, part, type, max? }], primary?(f) -> path, source?(f) -> text, adapt? })
       path   a path into the builder's fields ("text", "headlines.2.text", "nodes.n7.text")
       part   the id of the part of the frame it lives in (data-bid)  type: text|line|title|body|headline|description|alt|cta|subject|preheader|question|caption
       tokens true when {first_name|there} greetings exist; inline true when the builder draws pending edits itself (SMS); source gives the words to adapt to other channels. */
  var BCFG = T.builderCfgs = {};
  T.registerBuilder = function (kind, cfg) { BCFG[kind] = cfg; return cfg; };
  T.builderCfg = function (kind) { return BCFG[kind] || null; };

  /* ---- QA lane G: typed requests that mean the same thing in every builder. Pure: the builder does the effect, these only recognise the words. ---- */
  var OP_RES = [
    ['undo', /^(?:please\s+)?(?:undo|undo\s+(?:that|it|this|the\s+last\s+(?:change|thing|edit|one)|my\s+last\s+(?:change|edit))|take\s+(?:that|it)\s+back|revert\s+(?:that|it|the\s+last\s+change))\s*[.!]?$/i],
    ['redo', /^(?:please\s+)?(?:redo|redo\s+(?:that|it|this)|put\s+(?:that|it)\s+back\s+again)\s*[.!]?$/i],
    ['link', /^(?:please\s+)?(?:can you\s+)?(?:add|insert|put in|include)\s+(?:a\s+|the\s+|in\s+a\s+)?(?:tracked\s+|short\s+)?links?(?:\s+(?:here|in|to it|please))?\s*[.!?]?$/i],
    ['name', /^(?:please\s+)?(?:can you\s+)?(?:add|insert|put in|include|use)\s+(?:their|the\s+(?:customer'?s|recipient'?s|reader'?s)|a|the)?\s*(?:first[- ]?name|name)(?:\s+(?:here|in|please|as a merge field))?\s*[.!?]?$/i]
  ];
  T.builderOp = function (text) { var t = str(text).trim(); for (var i = 0; i < OP_RES.length; i++) if (OP_RES[i][1].test(t)) return OP_RES[i][0]; return null; };
  var LAYOUT_RES = [
    /\b(?:move|put|place|bring)\s+.+?\s+(?:above|before|below|after|under)\s+.+$/i,
    /\b(?:make|get|keep)\s+(?:the\s+)?hero\s+(?:shorter|smaller|tighter|taller|bigger|larger)/i,
    /\b(?:shorter|tighter|taller|bigger|larger)\s+hero\b/i,
    /\b(?:use|make|set|change|switch)\b.*?\b(?:(?:our\s+)?(?:brand|accent|green|orange|red|blue|dark|primary|ink)\b.*?\bbuttons?|buttons?\b.*?\b(?:to|in|with)\s+(?:our\s+|the\s+)?(?:brand\s+)?(?:brand|accent|green|orange|red|blue|dark|primary|ink))/i,
    /\b(?:change|set|rewrite|make)\s+(?:the\s+)?(?:headline|heading|title|button|offer|subject)?\s*(?:text\s+|words\s+)?(?:to|say|read)\s+["“'‘].+$/i,
    /\bhide\s+.+?\s+on\s+(?:phones?|mobile|tablets?)/i,
    /\b(?:remove|delete|get rid of)\s+(?:the\s+)?(?:hero|banner|footer|header|logo|dividers?|lines?|spacers?|images?|pictures?|photos?|buttons?|offer|products?|sections?|blocks?)\b/i,
    /\b(?:bigger|larger|smaller|increase|reduce|shrink)\s+(?:the\s+)?(?:headlines?|headings?|titles?|text|copy|buttons?)/i,
    /\bmake\s+(?:the\s+)?(?:headlines?|headings?|titles?|text|copy|buttons?)\s+(?:bigger|larger|smaller)/i,
    /\b(?:cent(?:er|re)|left|right)(?:[- ]align(?:ed)?)?\s+(?:everything|all|the text|it all)|\balign\s+(?:everything|all)/i,
    /\b(?:more|less|add|tighten|increase|reduce)\s+(?:space|spacing|padding|breathing room)/i,
    /\b(?:rounder|round(?:ed)?\s+buttons?|square\s+buttons?|sharp\s+buttons?)/i
  ];
  T.isLayoutAsk = function (text) { var t = str(text); for (var i = 0; i < LAYOUT_RES.length; i++) if (LAYOUT_RES[i].test(t)) return true; return false; };
  // translateAsk(text) -> 'es' | a language name | 'other' | null
  T.translateAsk = function (text) {
    var t = str(text);
    if (!/\btranslat|\b(?:in|into|to)\s+(?:spanish|french|german|portuguese|italian|japanese|dutch|español|espanol)\b|\b(?:spanish|french|german|portuguese|italian|japanese|dutch)\s+version\b/i.test(t)) return null;
    var m = /\b(spanish|español|espanol|french|german|portuguese|italian|japanese|dutch)\b/i.exec(t);
    if (!m) return 'other';
    var l = m[1].toLowerCase();
    return /^(spanish|español|espanol)$/.test(l) ? 'es' : l.charAt(0).toUpperCase() + l.slice(1);
  };
  /* Rules translation into Spanish: everyday retail phrases and words only. It keeps merge fields, links, numbers and prices, and reports how many words it could do. */
  var ES_PHRASES = [
    ['reply stop to opt out', 'Responde STOP para dejar de recibir mensajes'], ['reply stop to unsubscribe', 'Responde STOP para darte de baja'], ['reply stop to stop', 'Responde STOP para parar'],
    ['you left something in your basket', 'dejaste algo en tu cesta'], ['you left something in your cart', 'dejaste algo en tu carrito'], ['it is saved for you', 'lo tenemos guardado para ti'],
    ['the jacket you looked at is back in stock', 'la chaqueta que miraste vuelve a estar disponible'], ['is back in stock', 'vuelve a estar disponible'], ['back in stock', 'de nuevo disponible'],
    ['welcome to', 'te damos la bienvenida a'], ['off your first order with code', 'de descuento en tu primer pedido con el código'], ['off your first order', 'de descuento en tu primer pedido'],
    ['this weekend', 'este fin de semana'], ['all weekend', 'todo el fin de semana'], ['ends sunday', 'Termina el domingo'], ['ends tonight', 'Termina esta noche'], ['ends today', 'Termina hoy'], ['ends tomorrow', 'Termina mañana'], ['ends soon', 'Termina pronto'],
    ['last call', 'Última llamada'], ['tap to see what is in', 'Toca para ver lo que hay'], ['tap to see more', 'Toca para ver más'], ['tap to see', 'Toca para ver'],
    ['shop the collection', 'Compra la colección'], ['shop the sale', 'Compra las rebajas'], ['shop now', 'Compra ahora'], ['see the details', 'Ver los detalles'], ['learn more', 'Más información'], ['get the offer', 'Aprovecha la oferta'],
    ['sign up', 'Regístrate'], ['book now', 'Reserva ahora'], ['order now', 'Pide ahora'], ['free shipping', 'envío gratis'], ['limited time', 'por tiempo limitado'], ['new arrivals', 'novedades'], ['winter sale', 'rebajas de invierno'],
    ['pick up where you left off', 'retoma donde lo dejaste'], ['your pack is ready', 'Tu mochila está lista'], ['trail season starts now', 'La temporada de senderismo empieza ya'], ['ready when you are', 'Listos cuando tú lo estés'],
    ['thank you', 'Gracias'], ['thanks for', 'Gracias por'], ['you are on the list', 'Estás en la lista'], ['we will text you first', 'Te escribiremos primero'], ['early access', 'acceso anticipado'],
    ['on all', 'en todo'], ['off all', 'de descuento en todo'], ['your first order', 'tu primer pedido'], ['with code', 'con el código'], ['use code', 'usa el código']
  ];
  // single words are only translated where one word is a whole, safe unit; every other word counts as one I do not know (a word-by-word translation reads as nonsense)
  var ES_WORDS = { hi: 'Hola', hello: 'Hola', hey: 'Hola', today: 'hoy', tonight: 'esta noche', tomorrow: 'mañana', now: 'ahora', sunday: 'domingo', monday: 'lunes', tuesday: 'martes', wednesday: 'miércoles', thursday: 'jueves', friday: 'viernes', saturday: 'sábado',
    off: 'de descuento', sale: 'rebajas', free: 'gratis', new: 'novedad', thanks: 'Gracias', yes: 'Sí' };
  function esCase(src, out) { return /^[A-Z]/.test(src) && /^[a-z]/.test(out) ? out.charAt(0).toUpperCase() + out.slice(1) : out; }
  T.translateEs = function (text) {
    var keep = [], s = str(text).replace(/\{[^}]*\}|https?:\/\/\S+|\$\d[\d,.]*|\d[\d.,]*\s?%|\b(?!STOP\b)[A-Z][A-Z0-9]{3,}\b/g, function (m) { keep.push(m); return '\u0001' + (keep.length - 1) + '\u0002'; }), hit = 0, miss = 0;
    function wordsIn(x) { return (x.match(/[A-Za-z]+/g) || []).length; }
    ES_PHRASES.forEach(function (p) { s = s.replace(new RegExp('\\b' + p[0].replace(/ /g, '\\s+') + '\\b', 'gi'), function (m) { hit += wordsIn(m); return '\u0003' + esCase(m, p[1]) + '\u0004'; }); });
    s = s.replace(/\u0003[^\u0004]*\u0004|[A-Za-z][A-Za-z']*/g, function (m, off) {
      if (m.charAt(0) === '\u0003') return m;
      var l = m.toLowerCase(), tr = ES_WORDS[l];
      if (tr !== undefined) { hit++; return '\u0003' + esCase(m, tr) + '\u0004'; }
      var atStart = off === 0 || /[.!?:]\s*$/.test(s.slice(0, off)), isName = /^[A-Z]/.test(m) && !atStart, isCaps = m.length > 1 && m === m.toUpperCase();
      if (!isName && !isCaps) miss++;
      return m;
    });
    var out = s.replace(/[\u0003\u0004]/g, '').replace(/\u0001(\d+)\u0002/g, function (m, i) { return keep[+i]; });
    out = out.replace(/(\d)\s+de descuento/g, '$1 de descuento').replace(/\s{2,}/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
    return { text: out, hit: hit, miss: miss };
  };
  function entriesOf(ctx) { var c = ctx && BCFG[ctx.builder]; if (!c || !isObj(ctx.fields)) return []; try { return c.fields(ctx.fields) || []; } catch (e) { report(e); return []; } }
  T.entries = entriesOf;
  function entryByPath(ctx, p) { return entriesOf(ctx).filter(function (e) { return e.path === p; })[0] || null; }
  function entryOfPart(ctx, part) {
    var es = entriesOf(ctx), c = BCFG[ctx.builder], hit = es.filter(function (e) { return e.part === part; })[0];
    if (hit) return hit;
    var pp = c && c.primary ? c.primary(ctx.fields) : null;
    return (pp && entryByPath(ctx, pp)) || es[0] || null;
  }
  // which field the ask is about: a part named in the sentence ("the body", "headline 2", "the subject") wins over the selected one
  var NAMED = [[/\bsubject( line)?\b/i, 'subject'], [/\bpre-?header\b|\bpreview text\b/i, 'preheader'], [/\bcaption\b|\bpost text\b/i, 'caption'], [/\bheadline\b/i, 'headline'], [/\bdescription\b/i, 'description'],
    [/\bbody\b|\bmessage\b|\bprimary text\b/i, 'body'], [/\btitle\b/i, 'title'], [/\bbutton\b|\bcta\b/i, 'cta'], [/\bquestion\b/i, 'question']];
  function pickEntry(ctx) {
    var es = entriesOf(ctx), t = str(ctx && ctx.text), cur = entryOfPart(ctx, ctx.part);
    for (var i = 0; i < NAMED.length; i++) {
      if (!NAMED[i][0].test(t)) continue;
      var typ = NAMED[i][1], list = es.filter(function (e) { return e.type === typ || (typ === 'body' && (e.type === 'text' || e.type === 'body') && e.path !== 'sender'); });
      if (!list.length) continue;
      if (cur && list.indexOf(cur) >= 0) return cur;
      var n = /\b(?:headline|description|question)\s+(\d+)\b/i.exec(t);
      return (n && list[+n[1] - 1]) || list[0];
    }
    return cur;
  }
  function fieldOfPart(part, ctx) { var e = ctx ? entryOfPart(ctx, part) : null; return e ? e.path : ''; }
  T.fieldOfPart = fieldOfPart;
  T.partOfField = function (ctx, path) { var e = entryByPath(ctx, path); return e ? e.part : ''; };
  function labelOfField(path, ctx) { var e = ctx ? entryByPath(ctx, path) : null; return e ? e.label : str(path); }
  function inB(ctx) { return !!(ctx && ctx.builder && BCFG[ctx.builder] && isObj(ctx.fields)); }
  function curOf(ctx, e) { return str(T.getPath(ctx.fields, e.path)); }
  // characters as the frame's counter counts them (SMS: the whole message with the short link at its sent length); plain length for the rest
  function smsLen(fields, field, value) {
    var f2 = T.setPath(fields, field, value), CH = MC.channels, i = CH && CH.smsInfo ? CH.smsInfo(f2) : null;
    return i ? { units: i.units, segments: i.segments } : null;
  }
  function unitsOf(ctx, e, value) { var l = ctx.builder === 'sms' && e.path === 'text' ? smsLen(ctx.fields, e.path, value) : null; return l ? l.units : Array.from(str(value)).length; }
  function joinWords(a) { return a.length < 2 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function lengthMetric(ctx, e, value) {
    if (ctx.builder === 'sms' && e.path === 'text') { var l = smsLen(ctx.fields, e.path, value); return l ? { type: 'metric', label: 'Length now', value: l.units + ' characters', note: plural(l.segments, 'segment') } : null; }
    if (e.max) { var n = Array.from(str(value)).length; return { type: 'metric', label: 'Length now', value: n + ' characters', note: n > e.max ? 'over the limit of ' + e.max : 'limit ' + e.max }; }
    return null;
  }
  function followUps(reply) { return { type: 'options', options: reply.map(function (r) { return { label: r, reply: r }; }) }; }
  function ensureArr(x) { return Array.isArray(x) ? x : []; }
  function buildEdit(ctx, e, after) {
    var b0 = curOf(ctx, e), o = { key: e.path, label: e.label, part: e.part, field: e.path, before: b0, after: after, value: after };
    if (ctx.builder === 'sms' && e.path === 'text') o.units = [unitsOf(ctx, e, b0), unitsOf(ctx, e, after)];   // the same count the length line uses (a link counts as its short form)
    return o;
  }
  function lowLabel(e) { return low(e.label).replace(/\s*\d+$/, function (m) { return m; }); }
  // shorten until it fits the field's own limit (levels 1 to 3), else say so
  function shortenTo(text, e, o) {
    var level = o.level || 1, r = T.shortenSms(text, o);
    while (e && e.max && Array.from(r.text).length > e.max && level < 3) { level++; r = T.shortenSms(text, assign({}, o, { level: level })); }
    return { r: r, level: level, fits: !(e && e.max) || Array.from(r.text).length <= e.max };
  }

  /* ---- facts the variants may use: only what the text already says ---- */
  var OFFER_RE = /(\d{1,2}\s?%\s*off|\$\s?\d+(?:\.\d\d)?\s*off|free\s+(?:shipping|returns|delivery|gift)|buy\s+(?:one|1)\s+get\s+(?:one|1)(?:\s+free)?)/i;
  var ENDS_RE = /\b(?:ends?|until|through|by)\s+(tonight|tomorrow|midnight|(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2})/i;
  function cap1(s) { s = str(s); return s.charAt(0).toUpperCase() + s.slice(1); }
  function factsOf(text) {
    var t = str(text), pre = /^([^:\n]{2,40}:\s)/.exec(t), o = OFFER_RE.exec(t), en = ENDS_RE.exec(t), what = '';
    if (o) { var after = t.slice(o.index + o[0].length), m = /^\s*(?:on\s+)?((?:every|all|any|our|your)?\s*[a-z][a-z' -]{2,38}?)(?=[.,!?{:;]|\s+(?:this|through|until|ends?|at|for|in|when|before|and|only)\b|$)/i.exec(after); if (m) what = m[1].trim(); }
    if (what && /^(until|through|ends?|by|this|for|at|in|when|before|only|and)\b/i.test(what)) what = '';
    if (o && !what) { var before = t.slice(pre ? pre[0].length : 0, o.index).replace(/[:\-\u2013|,\s]+$/, '').replace(/\s+(?:with|get|take|save|enjoy)$/i, '').trim(); if (before.length >= 3 && before.length <= 40 && !/[.!?{]/.test(before)) what = before.charAt(0).toLowerCase() + before.slice(1); }
    return { prefix: pre ? pre[1] : '', offer: o ? o[1].replace(/\s+/g, ' ') : '', ends: en ? cap1(en[1]) : '', what: what, link: /\{link\}/.test(t), name: /\{first_name[^}]*\}/.test(t) ? /\{first_name[^}]*\}/.exec(t)[0] : '' };
  }
  var ANGLES = [
    { id: 'benefit', label: 'Leads with the benefit', how: function (f) { return f.offer ? 'Puts ' + f.offer + ' first.' : 'Puts the main point first.'; } },
    { id: 'urgency', label: 'Says when it ends, plainly', how: function (f) { return f.ends ? 'Opens with the end date, no pressure words.' : 'Keeps it calm and factual.'; } },
    { id: 'question', label: 'Asks a question', how: function () { return 'Opens with a question, then the offer.'; } }
  ];
  // variantTexts(text, e, ctx) -> [{ angle, label, how, text }] up to three, deterministic; every token, price and date comes from `text`
  T.variantTexts = function (text, e, ctx) {
    var f = factsOf(text), max = e && e.max ? e.max : 0, out = [], tail = f.link ? ' {link}' : '', pre = e && e.type === 'text' ? f.prefix : '';
    function fit(fn) { var tries = [{ what: true, ends: true }, { what: true, ends: false }, { what: false, ends: true }, { what: false, ends: false }]; for (var i = 0; i < tries.length; i++) { var s = tidy(fn(tries[i])); if (s && (!max || Array.from(s).length <= max)) return s; } return ''; }
    function add(a, s) { if (s && s !== str(text) && !out.some(function (x) { return x.text === s; })) out.push({ angle: a.id, label: a.label, how: a.how(f), text: s }); }
    var what = function (t) { return t.what && f.what ? ' ' + f.what : ''; };
    if (f.offer) {
      add(ANGLES[0], fit(function (t) { return pre + cap1(f.offer) + what(t) + (t.ends && f.ends ? ', through ' + f.ends : '') + '.' + tail; }));
      add(ANGLES[1], fit(function (t) { return pre + (f.ends ? 'Ends ' + f.ends + '. ' : '') + cap1(f.offer) + what(t) + '.' + tail; }));
      add(ANGLES[2], fit(function (t) { var w = f.what.replace(/^(?:every|all|any|our|your)\s+/i, ''); return pre + (t.what && w ? 'Looking for ' + w + '? ' : 'Ready to save? ') + cap1(f.offer) + (t.ends && f.ends ? ' through ' + f.ends : '') + '.' + tail; }));
    }
    if (out.length < 3) {   // no offer to lead with: calmer, shorter and friendlier forms of the same words
      var sh = T.shortenSms(str(text), { level: 2, protect: [], sender: ctx && ctx.fields && ctx.fields.sender }).text, plain = str(text).replace(/!+/g, '.').replace(/\b([A-Z]{4,})\b/g, function (m) { return /^(STOP|HELP|YES|FREE)$/.test(m) ? m : m.charAt(0) + m.slice(1).toLowerCase(); });
      if (out.length < 3 && sh && (!max || Array.from(sh).length <= max)) add({ id: 'short', label: 'Shorter, same facts', how: function () { return 'Takes out filler and keeps every price, date and token.'; } }, sh);
      if (out.length < 3 && plain !== str(text) && (!max || Array.from(plain).length <= max)) add({ id: 'plain', label: 'Calmer', how: function () { return 'No exclamation marks or shouting.'; } }, plain);
      var first = tidy(str(text).replace(/[.!]+\s*$/, '')) + '?';
      if (out.length < 3 && /^(?:what|why|how|when|do|are|is|can|will|ready|looking|need|want)\b/i.test(str(text)) === false && f.what) add(ANGLES[2], (pre + 'Looking for ' + f.what + '?' + tail).trim());
      void first;
    }
    return out.slice(0, 3);
  };
  // The copy model's own estimate for a version, where the engine has one: { score, delta, range: [lo, hi] click rate } or null. Never a promise.
  function sig(x) { return 1 / (1 + Math.exp(-x)); }
  T.predict = function (ctx, e, text) {
    var CPY = MC.copy, ch = { sms: 'sms', push: 'push', social: 'social' }[ctx.builder];
    if (!CPY || !CPY.score || !ch) return null;
    function variantOf(t) {
      var v = { channel: ch, tone: 'practical', offer: 'none', fields: {} }, f = {};
      if (ch === 'sms') f.sms = t; else if (ch === 'push') { f.pushTitle = e.path === 'title' ? t : str(ctx.fields.title); f.pushBody = e.path === 'body' ? t : str(ctx.fields.body); } else f.socialText = t;
      f.link = '{link}'; v.fields = f; return v;
    }
    try {
      var a = CPY.score(variantOf(curOf(ctx, e))), b = CPY.score(variantOf(text));
      if (!isFinite(a.score) || !isFinite(b.score)) return null;
      var st = CPY.BANK_STATS || {}, sd = +(st.sdC || (st.byChannel && st.byChannel[ch] && st.byChannel[ch].sdC) || 0.3) || 0.3;
      return { score: b.score, delta: b.score - a.score, lo: sig(b.logitC - 0.25 * sd), hi: sig(b.logitC + 0.25 * sd) };
    } catch (x) { return null; }
  };

  /* ---- critique: a lint result as findings with the fix as a pending edit ---- */
  var CATS = [[/alt|picture|image|contrast|screen|heading-order|accessib/i, 'Accessibility'], [/opt.?out|stop|consent|unsubscribe|address|compliance|claim|legal|gdpr|ccpa|tcpa|banned|disclos/i, 'Compliance'], [/brand|tone|voice|banned|caps|shout|exclam/i, 'Brand'], [/length|limit|segment|bytes|payload|chars|fold|truncat|cut|pin|strength|headlines?|descriptions?|ratio|size|width|max|too-(?:long|short)/i, 'Platform limit']];
  function categoryOf(i) { var s = (i.rule || '') + ' ' + (i.title || ''); for (var k = 0; k < CATS.length; k++) if (CATS[k][0].test(s)) return CATS[k][1]; return 'Clarity'; }
  function leaves(o, p, out, depth) {
    if (depth > 4) return;
    if (Array.isArray(o)) { o.forEach(function (x, i) { leaves(x, p ? p + '.' + i : String(i), out, depth + 1); }); return; }
    if (isObj(o)) { Object.keys(o).forEach(function (k) { leaves(o[k], p ? p + '.' + k : k, out, depth + 1); }); return; }
    out[p] = o;
  }
  // diffItems(before, after, ctx) -> pending-edit items for every leaf that changed (strings, numbers, booleans)
  T.diffItems = function (before, after, ctx) {
    var a = {}, b = {}, items = [];
    leaves(before, '', a, 0); leaves(after, '', b, 0);
    Object.keys(b).sort().forEach(function (k) {
      if (a[k] === b[k] || typeof b[k] === 'object') return;
      var e = ctx ? entryByPath(ctx, k) : null;
      items.push({ key: k, label: e ? e.label : k.replace(/([A-Z])/g, ' $1').replace(/\./g, ' ').toLowerCase().replace(/^./, function (c) { return c.toUpperCase(); }), part: e ? e.part : undefined, field: k, before: T.show(a[k]), after: T.show(b[k]), value: b[k] });
    });
    return items.slice(0, 6);
  };
  // findingsFrom(issues, ctx) -> a `findings` part. issues: [{ id, severity, rule, title, detail, part?, fixLabel?, fix?: [items] }] built by the UI from the builder's own lint.
  T.findingsPart = function (issues) {
    var rank = { error: 0, warn: 1, info: 2 }, list = (Array.isArray(issues) ? issues : []).filter(function (i) { return i && i.severity !== 'info' && str(i.title); }).slice();
    list.sort(function (a, b) { return (rank[a.severity] - rank[b.severity]) || (a.id < b.id ? -1 : 1); });
    return { type: 'findings', items: list.slice(0, 8).map(function (i, n) { return { n: n + 1, key: str(i.id).slice(0, 50) || 'f' + n, severity: i.severity === 'error' ? 'error' : 'warn', category: str(i.category) || categoryOf(i), title: cap(i.title, 100), detail: cap(i.detail, 200), part: str(i.part).slice(0, 40), fixLabel: cap(i.fixLabel, 60), fix: Array.isArray(i.fix) ? i.fix.slice(0, 6) : undefined }; }) };
  };

  function registerSkills() {
    if (!A || !A.skill) return;
    // every builder skill answers with a question, not an error, when it is called without a builder open
    var Ask = { skill: function (role, d) {
      if (/^b-/.test(d.id)) { var run = d.run; d.run = function (w, ctx) { return inB(ctx) ? run(w, ctx) : { kind: 'question', text: 'Open a design in a builder and ask again.' }; }; }
      return A.skill(role, d);
    } };
    var CH = function () { return MC.channels; };
    function noPart(ctx) { return { kind: 'question', text: 'Select a part with words in it, or open a builder, and ask again.' }; }
    Ask.skill('copy', {
      id: 'b-shorten', label: 'Make this shorter',
      match: function (t, ctx) { return inB(ctx) && /\b(shorter|shorten|trim|tighten|cut|condense|concise|fewer|briefer|less words|one segment|too long|fit)\b/i.test(t) ? 0.97 : 0; },
      run: function (w, ctx) {
        var e = pickEntry(ctx); if (!e) return noPart(ctx);
        var current = curOf(ctx, e), base = str(ctx.base) || current, prev = ctx.prev || {}, lab = lowLabel(e);
        var level = prev.kind === 'shorten' && prev.field === e.path ? Math.min(3, (prev.level || 1) + 1) : 1;
        var protect = ensureArr(prev.protect).slice(), sx = shortenTo(current, e, { level: level, protect: protect, sender: ctx.fields.sender }), r = sx.r;
        if (level > 1) { var again = shortenTo(base, e, { level: level, protect: protect, sender: ctx.fields.sender }); if (Array.from(again.r.text).length < Array.from(r.text).length || r.text === current) r = again.r; }
        var intent = { kind: 'shorten', field: e.path, level: level, protect: protect };
        if (r.text === base || !r.text || r.text === current && base === current) {
          return { kind: 'answer', text: 'It is already about as short as it can be without losing ' + (ctx.builder === 'sms' ? 'the offer or the link' : 'what it says') + '. I would leave it.', steps: ['Read the ' + lab + ': ' + unitsOf(ctx, e, current) + ' characters', 'Found nothing to cut that is safe to cut'], intent: intent, parts: [followUps(['Warmer'])] };
        }
        var kept = joinWords(bitsOf(r.text).slice(0, 3)), u0 = unitsOf(ctx, e, current), u1 = unitsOf(ctx, e, r.text);
        var over = e.max && Array.from(r.text).length > e.max ? ' It is still over the limit of ' + e.max + '.' : '';
        return { kind: 'draft', text: 'The ' + lab + ' goes from ' + u0 + ' to ' + u1 + ' characters' + (kept ? '. It still says ' + kept + '.' : '.') + over,
          steps: ['Read the ' + lab + ': ' + u0 + ' characters'].concat(r.steps, ['Kept ' + (kept || 'the meaning')]), intent: intent,
          parts: [{ type: 'diff', items: [buildEdit(ctx, e, r.text)] }, lengthMetric(ctx, e, r.text), followUps(['Shorter still', 'Keep the price'])].filter(Boolean) };
      },
      claude: true
    });
    Ask.skill('copy', {
      id: 'b-keep', label: 'Keep something in the text',
      match: function (t, ctx) { return inB(ctx) && /\b(keep|don.?t (?:lose|drop|cut|remove)|leave in|put back|restore|bring back)\b.*\b(price|offer|discount|deal|link|name|date|day|%|\d)/i.test(t) ? 0.98 : 0; },
      run: function (w, ctx) {
        var e = pickEntry(ctx); if (!e) return noPart(ctx);
        var current = curOf(ctx, e), base = str(ctx.base) || current, tx = ctx.text, lab = lowLabel(e);
        var wLink = /\blink\b/i.test(tx), wName = /\bname\b/i.test(tx), wDate = /\b(date|day)\b/i.test(tx), wPrice = /price|offer|discount|deal|%|\d/i.test(tx) || !(wLink || wName || wDate), isPrice = wPrice;
        var what = [null, wLink ? 'link' : wName ? 'name' : 'date'];
        var want = bitsOf(current).filter(function (b) { return (wPrice && /[$%]/.test(b)) || (wLink && b === '{link}') || (wName && /first_name/.test(b)) || (wDate && !/[$%{]/.test(b)); });
        var prev = ctx.prev || {}, intent = { kind: 'shorten', field: e.path, level: prev.level || 1, protect: ensureArr(prev.protect).concat(want) };
        if (!want.length) return { kind: 'answer', text: 'I could not find a ' + (isPrice ? 'price or offer' : what[1]) + ' in the ' + lab + ' to keep.', steps: ['Read the ' + lab], intent: prev.kind ? prev : intent };
        var missing = want.filter(function (b) { return !hasBit(base, b); });
        if (!missing.length) return { kind: 'answer', text: joinWords(want) + (want.length > 1 ? ' are' : ' is') + ' still in. Nothing to put back.', steps: ['Checked the suggestion against your ' + (ctx.builder === 'sms' ? 'message' : 'text'), 'Every ' + (isPrice ? 'price and offer' : what[1]) + ' is still there'], intent: intent, parts: [followUps(['Shorter still'])] };
        var r = shortenTo(current, e, { level: Math.max(1, prev.level || 1), protect: intent.protect, sender: ctx.fields.sender }).r;
        return { kind: 'draft', text: 'Put ' + joinWords(missing) + ' back. The ' + lab + ' is now ' + unitsOf(ctx, e, r.text) + ' characters.', steps: ['Found ' + missing.join(', ') + ' missing from the suggestion'].concat(r.steps, ['Checked ' + want.join(', ') + ' survive']), intent: intent,
          parts: [{ type: 'diff', items: [buildEdit(ctx, e, r.text)] }, lengthMetric(ctx, e, r.text), followUps(['Shorter still'])].filter(Boolean) };
      },
      claude: true
    });
    var CONTRACT = [[/\bdo not\b/g, "don't"], [/\bDo not\b/g, "Don't"], [/\bwe are\b/g, "we're"], [/\bWe are\b/g, "We're"], [/\byou are\b/g, "you're"], [/\bYou are\b/g, "You're"], [/\bit is\b/g, "it's"], [/\bIt is\b/g, "It's"], [/\bcannot\b/g, "can't"], [/\bwill not\b/g, "won't"]];
    Ask.skill('copy', {
      id: 'b-tone', label: 'Change the tone',
      match: function (t, ctx) { return inB(ctx) && /\b(warm|warmer|friendly|friendlier|personal|plain|plainer|calm|calmer|less pushy|no exclamation|exclamation|simpler|simple)\b/i.test(t) ? 0.9 : 0; },
      run: function (w, ctx) {
        var e = pickEntry(ctx); if (!e) return noPart(ctx);
        var current = curOf(ctx, e), t = low(ctx.text), lab = lowLabel(e), cfg = BCFG[ctx.builder], steps = ['Read the ' + lab + ': ' + unitsOf(ctx, e, current) + ' characters'], out = current;
        if (/warm|friendl|personal/.test(t)) {
          if (cfg.tokens && (e.type === 'text' || e.type === 'body')) {
            if (/\{first_name/.test(out)) steps.push('A first-name greeting is already there');
            else if (/\{first_name/.test(JSON.stringify(ctx.fields))) steps.push('The greeting is in another part');
            else { out = out.replace(/^([^:\n]{4,40}:\s)/, '$1Hi {first_name|there}, '); if (out === current) out = 'Hi {first_name|there}, ' + current; out = out.replace(/, ([A-Z])/, function (m, c) { return ', ' + c.toLowerCase(); }); steps.push('Added a greeting with the first name and “there” when we do not know it'); }
          }
          var c2 = out; CONTRACT.forEach(function (p) { c2 = c2.replace(p[0], p[1]); });
          if (c2 !== out) { steps.push('Used contractions, the way people talk'); out = c2; }
        }
        if (/plain|calm|pushy|exclamation|simpl/.test(t)) {
          var n = out.replace(/!+/g, '.').replace(/\b([A-Z]{4,})\b/g, function (m) { return /^(STOP|HELP|YES|FREE)$/.test(m) ? m : m.charAt(0) + m.slice(1).toLowerCase(); });
          if (n !== out) { steps.push('Took out exclamation marks and shouting'); out = n; }
          var n2 = out.replace(FILLER, ''); if (n2 !== out) { steps.push('Took out filler words'); out = tidy(n2); }
        }
        if (e.max && Array.from(out).length > e.max) { steps.push('That would be over the limit of ' + e.max + ', so I left it'); out = current; }
        if (out === current) return { kind: 'answer', text: 'That already reads the way you asked. Connect Claude if you want a fuller rewrite.', steps: steps, intent: { kind: 'tone', field: e.path } };
        return { kind: 'draft', text: 'A ' + (/warm|friendl|personal/.test(t) ? 'warmer' : 'plainer') + ' ' + lab + ', same facts.', steps: steps, intent: { kind: 'tone', field: e.path },
          parts: [{ type: 'diff', items: [buildEdit(ctx, e, out)] }, lengthMetric(ctx, e, out), followUps(['Shorter'])].filter(Boolean) };
      },
      claude: true
    });
    Ask.skill('copy', {
      id: 'b-draft', label: 'Draft it from a few words',
      match: function (t, ctx) { return inB(ctx) && !!MC.channels && MC.channels.isChannelKind && MC.channels.isChannelKind(ctx.builder) && t.length > 18 && /\b(sale|off|%|\$|launch|back in stock|new|welcome|cart|restock|offer|discount|ends?|weekend|free shipping)\b/i.test(t) && !/\b(shorter|shorten|trim|keep|warm|plain|variant|version|adapt|check)\b/i.test(t) ? 0.6 : 0; },
      run: function (w, ctx) {
        var d = null, q = '';
        try { d = CH().draftFromBrief(w, ctx.builder, ctx.text); q = (CH().lastQuestion && (CH().lastQuestion.text || CH().lastQuestion)) || ''; } catch (e) { d = null; }
        if (!d) return { kind: 'question', text: typeof q === 'string' && q ? q : 'Say what it is about and the offer, if there is one.', steps: ['Read your request'], parts: [] };
        var items = [];
        T.diffItems(ctx.fields, assign({}, ctx.fields, d.fields || {}), ctx).forEach(function (it) { var e = entryByPath(ctx, it.field); if (e || typeof it.value === 'string') items.push(it); });
        items = items.filter(function (it) { return typeof it.value === 'string' || typeof it.value === 'boolean'; });
        if (!items.length) return { kind: 'answer', text: 'That is already what it says.', steps: ['Compared your request with what is there'] };
        var te = entryByPath(ctx, 'text') || entriesOf(ctx)[0];
        return { kind: 'draft', text: 'A draft from your words: ' + plural(items.length, 'change') + '. Nothing changes until you keep it.', steps: ['Read your request', 'Wrote it in the brand voice', 'Checked the length and the required lines'],
          parts: [{ type: 'diff', items: items }, items.some(function (i) { return i.field === 'text'; }) && te ? lengthMetric(ctx, te, str(d.fields.text)) : null, followUps(['Shorter', 'Warmer'])].filter(Boolean) };
      },
      claude: true
    });
    /* ---- three versions to pick from ---- */
    Ask.skill('copy', {
      id: 'b-variants', label: 'Make three versions',
      match: function (t, ctx) { return inB(ctx) && /\b(variants?|versions?|alternatives?|options|three ways|different ways|a\/b|angles?|ideas)\b/i.test(t) ? 0.96 : 0; },
      run: function (w, ctx) {
        var e = pickEntry(ctx); if (!e) return noPart(ctx);
        var cur = curOf(ctx, e), vs = T.variantTexts(cur, e, ctx), lab = lowLabel(e);
        if (!cur.trim() || !vs.length) return { kind: 'answer', text: vs.length ? '' : 'There is not enough in the ' + lab + ' to make versions of. Write the offer first, then ask again.', steps: ['Read the ' + lab], parts: [] };
        return { kind: 'draft', text: 'Three ways to say the ' + lab + '. Pick one and it lands as a change you can keep or drop.', steps: ['Read the ' + lab + ': ' + Array.from(cur).length + ' characters', 'Found what it says: ' + (joinWords([factsOf(cur).offer, factsOf(cur).ends].filter(Boolean)) || 'no price or date'), 'Wrote ' + vs.length + ' versions from those facts only'],
          parts: [{ type: 'variants', title: 'Versions of the ' + lab, field: e.path, part: e.part, items: vs.map(function (v, i) {
            var pr = T.predict(ctx, e, v.text);
            return { key: 'v' + i, angle: v.angle, label: v.label, how: v.how, edits: [{ field: e.path, label: e.label, part: e.part, before: cur, after: v.text }], chars: Array.from(v.text).length, predict: pr ? { score: pr.score, delta: pr.delta, lo: pr.lo, hi: pr.hi } : undefined };
          }) }] };
      },
      claude: true
    });
    /* ---- check this ---- */
    Ask.skill('reviewer', {
      id: 'b-check', label: 'Check this',
      match: function (t, ctx) { return inB(ctx) && /\b(check (?:this|it|that)|review (?:this|it)|anything wrong|proofread|is (?:this|it) ok|look it over|problems?)\b/i.test(t) ? 0.96 : 0; },
      run: function (w, ctx) {
        var part = T.findingsPart(ctx.issues), n = part.items.length;
        if (!n) return { kind: 'answer', text: 'I checked the brand rules, the required lines, the wording and the platform limits. Nothing to fix.', steps: ['Ran the checks on what is open', 'Compared it with the brand rules and the platform limits', 'Found nothing that needs fixing'] };
        return { kind: 'draft', text: n === 1 ? 'One thing to fix. It is pinned on the frame.' : n + ' things to fix. They are pinned on the frame, most serious first.', steps: ['Ran the checks on what is open', 'Compared it with the brand rules and the platform limits', 'Pinned ' + n + (n === 1 ? ' finding' : ' findings')], parts: [part] };
      }
    });
    /* ---- QA lane G: the same typed requests work the same in every builder (undo, redo, add a link, add their first name, translate, layout) ----
       The effect that touches the design (undo, inserting a link or the name, laying out blocks) is done by the builder itself (MC.ui.companion.useBuilder's host.send,
       through the builder's `ops`), then the result rides in ctx.opResult so this skill only says it; nothing here reads or writes the design. */
    function opAnswer(ctx, fallback, steps) {
      var r = isObj(ctx.opResult) ? ctx.opResult : null;
      return { kind: 'answer', text: r && str(r.text) ? str(r.text) : fallback, steps: r && r.ok === false ? ['Read your request', 'Checked this design: nothing was changed'] : (steps || ['Read your request']) };
    }
    Ask.skill('copy', {
      id: 'b-undo', label: 'Undo the last change',
      match: function (t, ctx) { return inB(ctx) && T.builderOp(t) === 'undo' ? 0.995 : 0; },
      run: function (w, ctx) { return opAnswer(ctx, 'Press Ctrl+Z (or the undo arrow at the top) to undo your last change to this design.', ['Read your request', 'Went back one step in this design']); },
      claude: false
    });
    Ask.skill('copy', {
      id: 'b-redo', label: 'Redo',
      match: function (t, ctx) { return inB(ctx) && T.builderOp(t) === 'redo' ? 0.995 : 0; },
      run: function (w, ctx) { return opAnswer(ctx, 'Press Ctrl+Y (or the redo arrow at the top) to bring the change back.', ['Read your request', 'Went forward one step in this design']); },
      claude: false
    });
    Ask.skill('copy', {
      id: 'b-link', label: 'Add a link',
      match: function (t, ctx) { return inB(ctx) && T.builderOp(t) === 'link' ? 0.995 : 0; },
      run: function (w, ctx) { return opAnswer(ctx, 'Use the Add list on the left to put a link where you want it.', ['Read your request', 'Looked for the place a link goes in this ' + nounOf(ctx)]); },
      claude: false
    });
    Ask.skill('copy', {
      id: 'b-name', label: 'Add their first name',
      match: function (t, ctx) { return inB(ctx) && T.builderOp(t) === 'name' ? 0.995 : 0; },
      run: function (w, ctx) { return opAnswer(ctx, 'Use the Add list on the left to put their first name where you want it.', ['Read your request', 'Looked for the place the first name goes in this ' + nounOf(ctx)]); },
      claude: false
    });
    Ask.skill('designer', {
      id: 'b-layout', label: 'Change the layout',
      match: function (t, ctx) { return inB(ctx) && ctx.can && ctx.can.layout && T.isLayoutAsk(t) ? 0.995 : 0; },
      run: function (w, ctx) {
        return { kind: 'answer', text: 'That is a layout change, so I have set each step out under the toolbar. Tick the ones you want and press Apply. Nothing changes until you do.', steps: ['Read your request as a layout change', 'Looked at the blocks in this design', 'Wrote each step as a change you can tick or drop'],
          parts: [{ type: 'options', options: ['Make the hero shorter', 'Center everything', 'Use our brand green on buttons'].map(function (x) { return { label: x, reply: x }; }) }] };
      },
      claude: false
    });
    Ask.skill('designer', {
      id: 'b-form-draft', label: 'Draft the form',
      match: function (t, ctx) { return inB(ctx) && ctx.can && ctx.can.draft && Array.from(str(t).trim()).length >= 6 ? (/\b(?:form|sign.?up|waitlist|survey|questionnaire|lead capture|collect|capture|register|registration)\b/i.test(t) ? 0.9 : (str(t).trim().split(/\s+/).length >= 4 && !/\?\s*$/.test(t) ? 0.55 : 0)) : 0; },
      run: function (w, ctx) {
        return { kind: 'answer', text: 'I drafted a form from that. It is under the toolbar: use it in place of this form, or add its questions to this one. Nothing changes until you choose.', steps: ['Read what the form is for', 'Picked the questions it needs and a permission line', 'Left your form as it is until you choose'] };
      },
      claude: false
    });
    Ask.skill('copy', {
      id: 'b-translate', label: 'Translate this',
      match: function (t, ctx) { return inB(ctx) && T.translateAsk(t) ? 0.995 : 0; },
      run: function (w, ctx) {
        var lang = T.translateAsk(ctx.text);
        if (lang !== 'es') return { kind: 'answer', text: 'Without Claude connected I can only translate into Spanish, and only everyday retail wording. Connect Claude to translate into ' + (lang === 'other' ? 'that language' : lang) + '.', steps: ['Read your request', 'Checked the languages I can do on my own'] };
        var es = entriesOf(ctx).filter(function (e) { return typeof T.getPath(ctx.fields, e.path) === 'string' && !/^(sender|optOut)$/.test(e.path); });
        var items = [], hit = 0, miss = 0, locked = [], left = [];
        es.forEach(function (e) {
          var cur = curOf(ctx, e); if (!cur.trim()) return;
          var tr = T.translateEs(cur);
          if (tr.text === cur) return;
          if (tr.hit < 3 || tr.miss > 1) { left.push(lowLabel(e)); miss += tr.miss; return; }   // only translate a part I can do whole; a half-translated line reads worse than English
          hit += tr.hit; miss += tr.miss;
          if (!e.max || Array.from(tr.text).length <= e.max) items.push(buildEdit(ctx, e, tr.text)); else locked.push(lowLabel(e));
        });
        if (!items.length) return { kind: 'answer', text: 'I can only translate everyday retail wording without Claude, and this has too many words I do not know to do it well. Connect Claude for a proper translation, or write the Spanish and I will check it.', steps: ['Read every text in this ' + nounOf(ctx), 'Found nothing I can translate whole'] };
        return { kind: 'draft', text: 'A Spanish version of ' + (items.length === 1 ? 'the ' + low(items[0].label) : plural(items.length, 'part')) + '. Read it before you keep it: I translate everyday retail wording by rules, and I left merge fields, links, prices, codes and the opt-out keyword as they are.' + (locked.length ? ' The Spanish for the ' + joinWords(locked) + ' would be over its limit, so I left that in English.' : '') + (left.length ? ' I left the ' + joinWords(left.slice(0, 3)) + ' in English: I could not do ' + (left.length === 1 ? 'it' : 'them') + ' well.' : ''),
          steps: ['Read every text in this ' + nounOf(ctx), 'Translated ' + hit + ' words' + (miss ? ' and left ' + miss + ' I did not know' : ''), 'Kept merge fields, links, prices and numbers exactly as they are'], parts: [{ type: 'diff', items: items }, followUps(['Warmer', 'Check this'])] };
      },
      claude: true
    });
    /* ---- adapt to other channels ---- */
    Ask.skill('copy', {
      id: 'b-adapt', label: 'Adapt to other channels',
      match: function (t, ctx) { return inB(ctx) && BCFG[ctx.builder].source && /\b(adapt|repurpose|turn (?:this|it) into|also (?:as|for)|make (?:an? |it )?(?:sms|text|push|social|post)|other channels|for sms|for push)\b/i.test(t) ? 0.95 : 0; },
      run: function (w, ctx) {
        if (!inB(ctx) || !BCFG[ctx.builder].source) return { kind: 'question', text: 'Open a design in a builder and ask again: I adapt what is written there.' };
        var src = BCFG[ctx.builder].source(ctx.fields) || '', kinds = ['sms', 'push', 'social'].filter(function (k) { return k !== ctx.builder; });
        if (/\b(sms|text)\b/i.test(ctx.text) && !/push|social/i.test(ctx.text)) kinds = kinds.filter(function (k) { return k === 'sms'; });
        else if (/\bpush\b/i.test(ctx.text) && !/sms|text|social/i.test(ctx.text)) kinds = kinds.filter(function (k) { return k === 'push'; });
        if (str(src).trim().split(/\s+/).length < 3) return { kind: 'answer', text: 'There is not enough written yet to adapt. Add the headline and the offer first.', steps: ['Read the words in this design'] };
        return { kind: 'draft', text: 'I can turn this into ' + joinWords(kinds.map(function (k) { return { sms: 'a text', push: 'a push notification', social: 'a social post' }[k]; })) + ', kept in the Library as linked drafts. Nothing is sent.', steps: ['Read the words in this design', 'Chose the facts to carry over: ' + cap(src, 80)], parts: [{ type: 'adapt', kinds: kinds, source: cap(src, 400) }] };
      }
    });
    /* ---- the specific asks ---- */
    function wordsOf(ctx) { return Object.keys(ctx.fields).length ? JSON.stringify(ctx.fields) : ''; }
    function brandOf(w) { try { return CH().brandName(w); } catch (e) { return ''; } }
    function newItems(ctx, e, texts, what) {
      return { kind: 'draft', text: texts.length === 1 ? 'One ' + what + ' to add. Keep it or drop it.' : texts.length + ' ' + what + 's to add. Keep the ones you like.', steps: ['Read what the ad already says', 'Used only its own offer, date and brand name', 'Checked each against the limit of ' + e.max + ' characters'], parts: [{ type: 'diff', items: texts.map(function (t) { return { key: t.path, label: t.label, part: t.part, field: t.path, before: '', after: t.text, value: t.text }; }) }] };
    }
    Ask.skill('copy', {
      id: 'b-headlines', label: 'Write more headlines or descriptions',
      match: function (t, ctx) { return ctx.builder === 'ad-search' && isObj(ctx.fields) && /\b(headlines?|descriptions?)\b/i.test(t) && !/\b(shorter|shorten|trim|keep|variant|version)\b/i.test(t) ? 0.93 : 0; },
      run: function (w, ctx) {
        var f = ctx.fields, desc = /description/i.test(ctx.text), key = desc ? 'descriptions' : 'headlines', L = (MC.channels && MC.channels.LIMITS && MC.channels.LIMITS.rsa) || { headlines: 15, descriptions: 4, headlineLen: 30, descriptionLen: 90 };
        var have = ensureArr(f[key]), cap0 = desc ? L.descriptions : L.headlines, max = desc ? L.descriptionLen : L.headlineLen, room = cap0 - have.length;
        if (room <= 0) return { kind: 'answer', text: 'The ad already holds ' + cap0 + ' ' + key + ', the most there is room for.', steps: ['Counted the ' + key] };
        var all = ensureArr(f.headlines).concat(ensureArr(f.descriptions)).map(function (x) { return str(x.text); }).join(' . '), fa = factsOf(all), brand = brandOf(w), topic = str(have[0] && have[0].text).replace(OFFER_RE, '').replace(/[-:|]+/g, ' ').replace(/\s+/g, ' ').trim();
        var cands = desc ? [
          fa.offer ? cap1(fa.offer) + (fa.what ? ' ' + fa.what : '') + (fa.ends ? '. Ends ' + fa.ends + '.' : '.') : '',
          brand && topic ? brand + ': ' + topic + '. See what is in.' : '',
          fa.ends ? 'Ends ' + fa.ends + '. ' + (topic ? 'Shop ' + topic.toLowerCase() + ' before then.' : 'Shop before then.') : ''
        ] : [
          fa.offer ? cap1(fa.offer) + (fa.what ? ' ' + fa.what : '') : '', fa.ends ? 'Ends ' + fa.ends : '', brand && topic ? brand + ' ' + topic : (brand ? 'Shop ' + brand : ''), topic ? 'Shop ' + topic : '', fa.offer && fa.ends ? cap1(fa.offer) + ' through ' + fa.ends : ''
        ];
        var seen = have.map(function (x) { return low(x.text); }), out = [];
        cands.forEach(function (c) { c = tidy(c); if (c && Array.from(c).length <= max && seen.indexOf(low(c)) < 0 && out.length < Math.min(3, room)) { seen.push(low(c)); out.push({ path: key + '.' + (have.length + out.length) + '.text', label: (desc ? 'Description ' : 'Headline ') + (have.length + out.length + 1), part: (desc ? 'd' : 'h') + (have.length + out.length), text: c }); } });
        if (!out.length) return { kind: 'answer', text: 'I could not write more ' + key + ' from what the ad says. Add the offer and the end date to a headline and ask again.', steps: ['Read the ' + key] };
        return newItems(ctx, { max: max }, out, desc ? 'description' : 'headline');
      },
      claude: true
    });
    Ask.skill('copy', {
      id: 'b-alt', label: 'Write alt text',
      match: function (t, ctx) { return inB(ctx) && /\b(alt(?:ernative)? text|alt\b|describe (?:the |this )?(?:picture|image|photo)|describe the pictures)\b/i.test(t) ? 0.95 : 0; },
      run: function (w, ctx) {
        var es = entriesOf(ctx).filter(function (e) { return e.type === 'alt'; });
        if (!es.length) return { kind: 'answer', text: 'There is no picture in this one to describe.', steps: ['Looked for pictures'] };
        var items = [], steps = ['Looked at ' + plural(es.length, 'picture')];
        es.forEach(function (e) {
          var cur = curOf(ctx, e), fallback = MC.studio && MC.studio.bkit && e.imageId ? MC.studio.bkit.sceneAlt(e.imageId) : '';
          var lib = ''; try { var rec = e.imageId && MC.assets && MC.assets.list ? MC.assets.list(w).filter(function (r) { return r.id === e.imageId; })[0] : null; lib = rec && rec.alt ? str(rec.alt) : ''; } catch (x) { lib = ''; }
          var text = lib || fallback || str(e.suggest);
          if (text && text !== cur && (!e.max || Array.from(text).length <= e.max)) items.push({ key: e.path, label: e.label, part: e.part, field: e.path, before: cur, after: text, value: text });
        });
        if (!items.length) return { kind: 'answer', text: es.every(function (e) { return curOf(ctx, e).trim(); }) ? 'Every picture already has alt text.' : 'The library has no description for these pictures. Say what the picture shows and I will word it.', steps: steps };
        return { kind: 'draft', text: items.length === 1 ? 'Alt text from the picture’s own description in the Library.' : 'Alt text for ' + items.length + ' pictures, from their descriptions in the Library.', steps: steps.concat(['Used the description saved with each picture, nothing invented']), parts: [{ type: 'diff', items: items }] };
      },
      claude: true
    });
    var CTAS = ['Shop now', 'Shop the sale', 'See the details', 'Get the offer', 'Learn more', 'Sign up', 'Book now', 'Order now'];
    Ask.skill('copy', {
      id: 'b-cta', label: 'Write the button words',
      match: function (t, ctx) { return inB(ctx) && /\b(cta|call to action|button (?:words|text|label)|button\b.*\b(?:say|read|word)|what should the button)\b/i.test(t) ? 0.94 : 0; },
      run: function (w, ctx) {
        var es = entriesOf(ctx).filter(function (e) { return e.type === 'cta'; }), e = es.filter(function (x) { return x.part === ctx.part; })[0] || es[0];
        if (!e) return { kind: 'answer', text: 'There is no button in this one.', steps: ['Looked for a button'] };
        var cur = curOf(ctx, e), f = factsOf(JSON.stringify(ctx.fields)), opts = e.options ? e.options.slice() : CTAS.slice();
        var pick = (f.offer ? ['Shop the sale', 'Get the offer', 'Shop now'] : ['See the details', 'Shop now', 'Learn more']).filter(function (x) { return opts.indexOf(x) >= 0 && x !== cur && (!e.max || x.length <= e.max); })[0];
        if (!pick) return { kind: 'answer', text: 'The button already says what it should.', steps: ['Read the button: “' + cur + '”'] };
        return { kind: 'draft', text: 'A button that says what happens next: “' + pick + '”.', steps: ['Read the button: “' + cur + '”', f.offer ? 'The message has an offer, so the button names it' : 'No offer in the message, so a plain action'], parts: [{ type: 'diff', items: [buildEdit(ctx, e, pick)] }] };
      },
      claude: true
    });
    Ask.skill('copy', {
      id: 'b-subject', label: 'Subject line and preheader',
      match: function (t, ctx) { return inB(ctx) && ctx.builder === 'email' && /\b(subject|preheader|pre-header|preview text|inbox)\b/i.test(t) ? 0.95 : 0; },
      run: function (w, ctx) {
        var wantPre = /pre-?header|preview text/i.test(ctx.text), e = entryByPath(ctx, wantPre ? 'preheader' : 'subject');
        if (!e) return { kind: 'answer', text: 'This design has no ' + (wantPre ? 'preheader' : 'subject') + ' to write.', steps: [] };
        var cur = curOf(ctx, e), f = factsOf(JSON.stringify(ctx.fields)), subj = str(ctx.fields.subject), body = entriesOf(ctx).filter(function (x) { return x.type === 'body' || x.type === 'title'; }).map(function (x) { return curOf(ctx, x); }).filter(Boolean);
        var out = '';
        if (!wantPre) {
          var lead = (f.offer ? cap1(f.offer) + (f.what ? ' ' + f.what : '') : (body[0] || subj)) + (f.ends ? ', through ' + f.ends : '');
          out = tidy(lead).slice(0, 60).replace(/[\s,.;:-]+$/, '');
        } else {
          var cands = body.filter(function (b) { return low(b) !== low(subj) && Array.from(b).length >= 24; }), src = cands.filter(function (b) { return bitsOf(b).length; })[0] || cands[0] || '';
          out = tidy(src).slice(0, 90).replace(/\s+\S*$/, function (m, off) { return off + m.length > 90 ? '' : m; }).replace(/[\s,.;:-]+$/, '');
        }
        if (!out || out === cur) return { kind: 'answer', text: 'It already reads well for the inbox.', steps: ['Read the ' + lowLabel(e)] };
        return { kind: 'draft', text: wantPre ? 'A preheader that adds to the subject instead of repeating it.' : 'A subject that leads with the offer, under 60 characters.', steps: ['Read the ' + lowLabel(e) + ': ' + Array.from(cur).length + ' characters', 'Took the offer and date from the email itself'], parts: [{ type: 'diff', items: [buildEdit(ctx, e, out)] }, lengthMetric(ctx, e, out)].filter(Boolean) };
      },
      claude: true
    });
    var ASK = { email: 'What is your email address?', phone: 'What is your mobile number?', tel: 'What is your mobile number?', name: 'What is your name?', first_name: 'What is your first name?', firstName: 'What is your first name?', last_name: 'What is your last name?', company: 'Which company do you work for?', zip: 'What is your postcode?', city: 'Which city do you live in?', birthday: 'When is your birthday?', interests: 'What are you interested in?' };
    Ask.skill('copy', {
      id: 'b-question', label: 'Reword the questions',
      match: function (t, ctx) { return ctx.builder === 'form' && isObj(ctx.fields) && /\b(question|wording|reword|ask (?:it )?as|plainer|clearer|friendlier)\b/i.test(t) && !/\b(shorter|variant|version|adapt|check)\b/i.test(t) ? 0.94 : 0; },
      run: function (w, ctx) {
        var es = entriesOf(ctx).filter(function (e) { return e.type === 'question'; }), all = /\b(all|every|each)\b/i.test(ctx.text), one = es.filter(function (x) { return x.part === ctx.part; })[0], items = [];
        (all || !one ? es : [one]).forEach(function (e) {
          var cur = curOf(ctx, e).trim(), key = low(cur).replace(/[^a-z_ ]/g, '').trim().replace(/\s+/g, '_'), typ = low(e.fieldType || ''), nxt = ASK[key] || ASK[typ] || '';
          if (!cur || /\?$/.test(cur) || !nxt || nxt === cur) return;
          items.push(buildEdit(ctx, e, nxt));
        });
        if (!items.length) return { kind: 'answer', text: 'The questions already read clearly.', steps: ['Read the questions'] };
        return { kind: 'draft', text: items.length === 1 ? 'Asked as a plain question.' : items.length + ' labels asked as plain questions.', steps: ['Read ' + plural(es.length, 'question'), 'Rewrote the terse labels as questions people answer without thinking'], parts: [{ type: 'diff', items: items }] };
      },
      claude: true
    });
    Ask.skill('copy', {
      id: 'b-caption', label: 'Put the point before the fold',
      match: function (t, ctx) { return ctx.builder === 'social' && isObj(ctx.fields) && /\b(caption|before the fold|first line|hook)\b/i.test(t) && !/\b(shorter|alt|variant|version|check|hashtag)\b/i.test(t) ? 0.92 : 0; },
      run: function (w, ctx) {
        var e = entryByPath(ctx, 'text'); if (!e) return noPart(ctx);
        var cur = curOf(ctx, e), ss = sentences(cur), score = ss.map(function (x) { return bitsOf(x).length * 3 + (/\b(new|sale|off|free|ends?|shop|get)\b/i.test(x) ? 1 : 0); }), best = 0;
        score.forEach(function (v, i) { if (v > score[best]) best = i; });
        if (ss.length < 2 || best === 0) return { kind: 'answer', text: 'The point is already the first thing people read.', steps: ['Read the caption: ' + ss.length + ' sentences'] };
        var out = [ss[best]].concat(ss.filter(function (x, i) { return i !== best; })).join(' ');
        return { kind: 'draft', text: 'The sentence with the offer now comes first, so it shows above the fold.', steps: ['Read the caption: ' + ss.length + ' sentences', 'Found the one with the most facts in it', 'Moved it to the front; nothing was reworded'], parts: [{ type: 'diff', items: [buildEdit(ctx, e, out)] }] };
      },
      claude: true
    });
  }

  /* ======================= Lane U: do it for me (G4). The plan is pure rules; Claude (when on) writes each part, one at a time, in the browser. ======================= */
  var DELEG_RE = /\b(do it for me|do (?:all of it|the rest|it all|everything)|(?:the )?whole (?:thing|message|text|sms|push|email|notification)|(?:the )?entire|everything|all of it|fill (?:in |out )?(?:the |this |it)|from this campaign|(?:write|make|draft) (?:me )?(?:the )?(?:full|complete|whole))\b/i;
  var DELEG_NOT = /\b(shorter|shorten|trim|warm|warmer|plain|plainer|check|variants?|versions?|adapt|alt text|keep the)\b/i;
  T.isDelegation = function (text) { return DELEG_RE.test(str(text)) && !DELEG_NOT.test(str(text)); };
  function campaignFor(w, ctx) {
    var cs = Object.keys((w.campaigns && w.campaigns.byId) || {}).map(function (k) { return w.campaigns.byId[k]; }), t = low(ctx.text);
    var named = cs.filter(function (c) { return t.indexOf(low(c.name)) >= 0; })[0];
    if (named) return named;
    if (!/\bcampaign\b/.test(t)) return null;
    var ch = { sms: 'sms', push: 'push', email: 'email', web: 'web', inapp: 'inapp' }[ctx.builder];
    return cs.filter(function (c) { return c.status === 'draft' && str(c.brief) && (!ch || (c.channels || []).indexOf(ch) >= 0); }).sort(function (a, b) { return a.id < b.id ? -1 : 1; })[0] || null;
  }
  // the words the draft comes from: a campaign's own brief, else what you said
  function briefFor(w, ctx) {
    var c = campaignFor(w, ctx);
    if (c) return { text: str(c.brief) ? c.name + ': ' + c.brief : c.name, campaign: c };
    var t = str(ctx.text).replace(/\b(please|do it for me|do the rest|fill (?:in |out )?(?:the |this |it)|(?:write|make|draft) (?:me )?(?:the )?(?:whole|full|complete|entire))\b/ig, ' ').replace(/\s+/g, ' ').trim();
    t = t.replace(/\b(?:the )?(?:push notification|push|sms|text message|text|email|notification|message)\b\s*(?:for|about|on)?\s*/ig, ' ').replace(/\s+/g, ' ').trim();
    if (!T.isDelegation(ctx.text) && ctx.delegate !== '1' && ctx.delegate !== 'live') t = str(ctx.text);
    if (Array.from(t).length < 12) { var b = BCFG[ctx.builder], src = b && b.source ? b.source(ctx.fields || {}) : ''; if (src) t = src; }
    return { text: t, campaign: null };
  }
  // proposed words for the whole builder as the builder's own flat view; null when it cannot be drafted yet (question in .question)
  function proposedFields(w, ctx, brief) {
    var CHn = MC.channels, S = MC.studio;
    if (CHn && CHn.isChannelKind && CHn.isChannelKind(ctx.builder)) {
      var d = null; try { d = CHn.draftFromBrief(w, ctx.builder, brief); } catch (e) { d = null; }
      if (!d) { var q = CHn.lastQuestion; return { question: (q && (q.text || q)) || 'Say what it is about and the offer, if there is one.' }; }
      return { fields: d.fields || {} };
    }
    if (S && S.draft && S.agentView && /^(email|web|inapp)$/.test(ctx.builder)) {
      var r = null; try { r = S.draft(w, ctx.builder, brief, {}); } catch (e2) { r = null; }
      if (!r || !r.design) return { question: (r && r.question) || 'Say what it is about and the offer, if there is one.' };
      var nv = S.agentView.toFields(r.design), out = { nodes: {} }, cur = ctx.fields || {}, kinds = {};
      if (nv.subject !== undefined && cur.subject !== undefined) out.subject = nv.subject;
      if (nv.preheader !== undefined && cur.preheader !== undefined) out.preheader = nv.preheader;
      Object.keys(nv.nodes || {}).forEach(function (id) { var n = nv.nodes[id]; (kinds[n.k] = kinds[n.k] || []).push(n); });
      var seen = {};
      Object.keys(cur.nodes || {}).forEach(function (id) { var n = cur.nodes[id]; seen[n.k] = (seen[n.k] || 0); var m = (kinds[n.k] || [])[seen[n.k]++]; if (m && m.text !== undefined && n.text !== undefined) out.nodes[id] = { text: m.text }; });
      return { fields: out };
    }
    return { question: 'Delegating is not set up for this builder yet.' };
  }
  function mergeInto(a, b) { var o = assign({}, a); Object.keys(b || {}).forEach(function (k) { o[k] = isObj(b[k]) && isObj(a && a[k]) ? mergeInto(a[k], b[k]) : b[k]; }); return o; }
  // T.delegatePlan(w, ctx) -> { parts: [{ field, label, part, before, after }], brief, campaign?, question? }. Pure: the same words give the same plan.
  T.delegatePlan = function (w, ctx) {
    var b = briefFor(w, ctx), pf = proposedFields(w, ctx, b.text);
    if (pf.question) return { parts: [], brief: b.text, question: ctx.text && !b.campaign && /\bcampaign\b/i.test(ctx.text) ? 'Which campaign? Say its name and I will write it from that brief.' : pf.question };
    var merged = mergeInto(ctx.fields || {}, pf.fields), parts = [];
    entriesOf(ctx).forEach(function (e) {
      var af = T.getPath(merged, e.path), bf = T.getPath(ctx.fields, e.path);
      if (typeof af !== 'string' || !af || typeof bf !== 'string' || af === bf) return;
      if (e.max && Array.from(af).length > e.max) af = Array.from(af).slice(0, e.max).join('').replace(/\s+\S*$/, '');
      parts.push({ field: e.path, label: e.label, part: e.part, before: bf, after: af });
    });
    if (ctx.builder === 'sms' && typeof (ctx.fields || {}).optOut === 'string' && !ctx.fields.optOut.trim() && !/\b(stop|opt.?out|unsubscribe)\b/i.test(T.getPath(merged, 'text') || '')) parts.push({ field: 'optOut', label: 'Opt-out line', part: 'optOut', before: '', after: 'Reply STOP to opt out.' });   /* a text must say how to stop it */
    return { parts: parts, brief: b.text, campaign: b.campaign ? { id: b.campaign.id, name: b.campaign.name } : null };
  };
  T.parts.task = function (p) {
    var items = (Array.isArray(p.items) ? p.items : []).slice(0, 12).map(function (x) { return { label: cap(x.label, 60), state: ['queued', 'working', 'done', 'skipped'].indexOf(x.state) >= 0 ? x.state : 'queued', note: cap(x.note, 140) }; }).filter(function (x) { return x.label; });
    return items.length ? { type: 'task', state: ['running', 'done', 'stopped'].indexOf(p.state) >= 0 ? p.state : 'done', total: items.length, done: items.filter(function (x) { return x.state === 'done'; }).length, items: items } : null;
  };
  function nounOf(ctx) { var c = BCFG[ctx.builder]; return c && c.noun ? c.noun : 'message'; }
  T.taskResult = function (ctx, plan, states, trail, state) {
    var noun = nounOf(ctx), items = [], done = 0, skipped = 0;
    plan.parts.forEach(function (p, i) { var s = states[i] || { state: 'queued' }; if (s.state === 'done') { done++; var it0 = { key: p.field, label: p.label, part: p.part, field: p.field, before: p.before, after: s.after, value: s.after }, e0 = entryByPath(ctx, p.field); if (e0 && ctx.builder === 'sms' && p.field === 'text') it0.units = [unitsOf(ctx, e0, p.before), unitsOf(ctx, e0, s.after)];   /* one length number: the one the frame's counter shows */ items.push(it0); } if (s.state === 'skipped') skipped++; });
    var total = plan.parts.length, text = state === 'running' ? 'Writing the ' + noun + ': ' + done + ' of ' + total + ' parts are on the frame.'
      : state === 'stopped' ? 'Stopped after ' + done + ' of ' + total + ' parts. What landed is yours to keep or drop.'
      : (done === total ? (total === 1 ? 'Wrote the 1 part of the ' + noun + '.' : 'Wrote all ' + total + ' parts of the ' + noun + '.') : 'Wrote ' + done + ' of ' + total + ' parts of the ' + noun + (skipped ? '; ' + skipped + ' you had already written.' : '.')) + ' Keep all, or undo a part.';
    var parts = [{ type: 'task', state: state, items: plan.parts.map(function (p, i) { var s = states[i] || { state: 'queued' }; return { label: p.label, state: s.state, note: s.note || '' }; }) }];
    if (items.length) parts.push({ type: 'diff', items: items });
    if (state !== 'running') parts.push(followUps(['Shorter', 'Warmer']));
    return T.clean({ text: text, steps: trail, parts: parts });
  };
  (function () {
    if (!A || !A.skill) return;
    A.skill('copy', {
      id: 'b-delegate', label: 'Do the whole thing',
      match: function (t, ctx) { return inB(ctx) && (ctx.delegate || T.isDelegation(t)) ? 0.99 : 0; },
      run: function (w, ctx) {
        if (!inB(ctx)) return { kind: 'question', text: 'Open a design in a builder and ask again.' };
        var plan = T.delegatePlan(w, ctx);
        if (plan.question) return { kind: 'question', text: plan.question, steps: ['Read your request'] };
        if (!plan.parts.length) return { kind: 'answer', text: 'Every part already says something. Tell me what to change, or clear a part and ask again.', steps: ['Compared what is there with what the brief gives'] };
        var noun = nounOf(ctx), labels = plan.parts.map(function (p) { return low(p.label); }), live = ctx.delegate === 'live';
        var trail = ['Read ' + (plan.campaign ? 'the campaign “' + plan.campaign.name + '”' : 'your request'), 'Planned ' + plural(plan.parts.length, 'part') + ': ' + joinWords(labels)];
        var intent = { delegate: { n: plan.parts.length, campaign: plan.campaign ? plan.campaign.id : '' } };
        if (live) return { kind: 'draft', text: 'Writing the ' + noun + ' part by part: ' + plural(plan.parts.length, 'part') + '.', steps: trail, intent: intent, parts: [{ type: 'task', state: 'running', items: plan.parts.map(function (p) { return { label: p.label, state: 'queued' }; }) }] };
        plan.parts.forEach(function (p) { trail.push('Wrote the ' + low(p.label)); });
        trail.push('Checked it against your brand rules, the length and the required lines');
        var states = plan.parts.map(function (p) { return { state: 'done', after: p.after }; }), res = T.taskResult(ctx, plan, states, trail, 'done');
        return { kind: 'draft', text: res.text, steps: trail, intent: intent, parts: res.parts };
      },
      claude: false
    });
  })();

  /* ======================= the reply: route to a skill (the existing routing) ======================= */
  var EXAMPLES_HOME = ['Why did revenue move this week?', 'Plan a gift guide for Dec 20', 'Find people likely to buy boots'];
  // reply(world, thread, text, ctx) -> {roleId, skillId, intent, result}
  T.reply = function (world, th, text, ctx) {
    ctx = ctx || {};
    var builderCtx = assign({}, ctx);
    if (ctx.builder) delete builderCtx.object;   // the open design is not an ask-object: keep the older skills (shorten, rewrite) out of this routing
    if (ctx.builder && isObj(ctx.fields) && BCFG[ctx.builder]) {
      var pe = pickEntry(assign({}, ctx, { text: text })), field = pe ? pe.path : fieldOfPart(ctx.part, ctx), cur = str(T.getPath(ctx.fields, field));
      builderCtx.base = baseFor(th, field, cur); builderCtx.prev = lastIntent(th) || {};
    }
    var FD = MC.frontDoor, fdCtx = assign({}, ctx, { roleId: ctx.roleId || (th && th.roleId) || undefined }), fd = FD && FD.reply ? FD.reply(world, text, fdCtx) : null;   /* QA round: the same commands on every surface */
    if (fd) return { roleId: fd.roleId, skillId: fd.skillId, intent: null, result: T.clean(fd.result) };
    var rt = A.route(world, text, assign({}, builderCtx, { roleId: ctx.roleId || undefined }));
    if ((!rt.best || rt.best.score < 0.5) && FD && FD.fallback) { var fb = FD.fallback(world, text, fdCtx); if (fb) return { roleId: fb.roleId, skillId: fb.skillId, intent: null, result: T.clean(fb.result) }; }
    if (!rt.best && !ctx.builder && FD && FD.match) {   /* QA round: a page agent that did not follow says what it can do, not a stock answer */
      var hm = FD.match(world, 'help', ctx);
      if (hm) return { roleId: ctx.roleId || 'lead', skillId: null, intent: null, result: T.clean({ text: 'I did not follow that. ' + hm.text, steps: ['Read your request'], parts: hm.parts }) };
    }
    if (!rt.best) {
      var ex = ctx.builder ? ['Shorter', 'Warmer', 'Make three versions', 'Check this'] : EXAMPLES_HOME;
      return { roleId: ctx.builder ? 'copy' : 'lead', skillId: null, intent: null,
        result: T.clean({ text: ctx.builder ? 'I can shorten it, make it warmer or plainer, make three versions, check it, or adapt it to other channels. Which?' : 'I can answer from here. Try one of these.', steps: ['Read your request'], parts: [{ type: 'options', options: ex.map(function (e) { return { label: e, reply: e }; }) }] }) };
    }
    var s = rt.best.skill, raw;
    try { raw = s.run(world, assign({}, builderCtx, { text: text })); } catch (e) { report(e); raw = { kind: 'answer', text: 'I could not work that out.' }; }
    if (s.id === 'goal-thread' && FD && FD.fallback && isObj(raw) && /^I could not turn that/.test(str(raw.text))) { var gfb = FD.fallback(world, text, fdCtx); if (gfb) return { roleId: gfb.roleId, skillId: gfb.skillId, intent: null, result: T.clean(gfb.result) };
      var gr = A.route(world, text, { route: 'home' }); if (gr.best && gr.best.score >= 0.5 && gr.best.skill.id !== 'goal-thread') { s = gr.best.skill; rt = gr; try { raw = s.run(world, assign({}, builderCtx, { route: 'home', text: text })); } catch (e) { report(e); } } }   /* QA round: a goal's thread still opens drafts and audiences */
    var shaped = isObj(raw) && Array.isArray(raw.parts) ? { text: raw.text, steps: raw.steps, parts: raw.parts } : T.fromAskResult(raw);
    var out = T.clean(shaped);
    if (MC.learn && MC.learn.decorate) { try { out = T.clean(MC.learn.decorate(world, rt.best.roleId, out)); } catch (e) { report(e); } }   /* Lane R: apply what the team learned, cite it once */
    if (!out.steps.length) out.steps = ['Read your request', 'Asked ' + T.shortRole(rt.best.roleId)];
    return { roleId: rt.best.roleId, skillId: s.id, intent: raw && raw.intent ? clone(raw.intent) : null, result: out };
  };

  /* ======================= the Home brief (rules; pure) ======================= */
  function digestWords(t) {
    var m;
    if ((m = /^(\d+) new (decision|suggestion)s?/.exec(t))) return m[1] + ' new ' + m[2] + (+m[1] === 1 ? '' : 's');
    if ((m = /^(\d+) (insight|campaign|milestone|goal)s?/.exec(t))) return m[1] + ' ' + m[2] + (+m[1] === 1 ? '' : 's') + (/went live/.test(t) ? ' live' : /finished/.test(t) ? ' finished' : /waiting/.test(t) ? ' waiting' : '');
    if ((m = /^The team made (\d+) change/.exec(t))) return m[1] + ' team ' + (+m[1] === 1 ? 'change' : 'changes');
    if (/weekly brief/.test(t)) return 'a weekly brief';
    if (/^Goal ended/.test(t)) return 'a goal ended';
    if (/^New goal/.test(t)) return 'a new goal';
    return cap(t, 36).replace(/…$/, '');
  }
  function lcf(s) { s = str(s); return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  function liveGoals(w) { try { return MC.missions.list(w).filter(function (m) { return m.status !== 'stopped' && m.status !== 'done'; }); } catch (e) { return []; } }
  // The decisions worth the marketer's time: goal questions first (blocking, then the most impact), then low-risk suggestions. At most two.
  T.briefDecisions = function (w) {
    var out = [], snap = null;
    try { snap = MC.metrics.asks(w); } catch (e) { snap = null; }
    if (!snap) return out;
    snap.missionAsks.slice(0, 2).forEach(function (x) {
      var a = x.ask, im = a.impact || {}, imp = (im.lo || im.hi) ? '+' + im.lo + ' to ' + im.hi + ' ' + (im.metric || '') : '', info = null;
      try { info = MC.catalog.askReversibility(w, w.missions.byId[x.missionId], a); } catch (e) { info = null; }
      out.push({ kind: 'ask', missionId: x.missionId, ask: a, title: a.question, why: a.why, agentId: a.agentId, opts: (a.options || []).map(function (o) { return { label: o + (o === a.default && imp ? ' ' + imp : ''), act: { type: 'mission/answer', payload: { id: x.missionId, askId: a.id, answer: o } }, primary: o === a.default }; }), undo: info ? (info.level === 'final' ? info.after : info.detail) : '' });
    });
    if (out.length < 2) snap.proposals.filter(function (p) { return p.risk === 'low'; }).slice(0, 2 - out.length).forEach(function (p) {
      out.push({ kind: 'proposal', title: p.title, why: p.rationale, agentId: p.agentId, opts: [{ label: 'Approve', primary: true, act: { type: 'proposal/approve', payload: { id: p.id } } }] });
    });
    return out;
  };
  // The team's recent work you can still undo (changes agents made on their own, inside their undo window).
  T.briefDid = function (w) {
    var out = [], P = w.proposals || { byId: {} }, since = (w.meta ? w.meta.tick : 0) - 48;
    Object.keys(P.byId).sort().map(function (k) { return P.byId[k]; }).filter(function (p) { return p && (p.status === 'auto' || p.status === 'applied') && (p.decidedTick || p.appliedTick || 0) >= since && Array.isArray(p.inverse) && p.inverse.length; }).forEach(function (p) {
      var ok = true; try { ok = !!(MC.runtime && MC.runtime.undoCheck(w, p.id).ok); } catch (e) { ok = false; }
      if (ok) out.push({ text: p.title, agentId: p.agentId, undo: { type: 'proposal/undo', payload: { id: p.id } } });
    });
    return out.slice(-2);
  };
  T.brief = function (w) {
    var goals = liveGoals(w), behind = 0, dig = null, did = T.briefDid(w), decs = T.briefDecisions(w), parts = [], steps = [];
    goals.forEach(function (m) { try { var r = MC.metrics.mission(w, m.id); if (r && r.band === 'behind') behind++; } catch (e) { /* skip */ } });
    try { dig = MC.home.digest(w); } catch (e) { dig = null; }
    var changed = dig && !dig.empty ? dig.lines.slice(0, 3).map(function (l) { return digestWords(l.text); }) : [];
    var s1 = changed.length ? 'Since you were last here: ' + changed.join(', ').replace(/, ([^,]*)$/, ' and $1') + '.' : 'Nothing new since you were last here.';
    var s2 = goals.length ? (behind ? ' ' + plural(behind, 'goal is', 'goals are') + ' behind pace.' : ' Your goals are on track.') : ' You have no goals running yet.';
    steps.push('Read what changed since you were last here', 'Checked ' + plural(goals.length, 'goal') + ' against their pace', 'Picked the ' + (decs.length === 1 ? 'decision' : plural(decs.length, 'decision')) + ' worth your time');
    if (behind) parts.push({ type: 'chart', chart: 'revenue', caption: 'Revenue this month, with the forecast' });
    if (did.length) parts.push({ type: 'did', title: 'Done by the team', items: did });
    decs.forEach(function (d) { parts.push({ type: 'options', title: d.title, why: d.why, agentId: d.agentId, undo: d.undo, options: d.opts.filter(function (o) { return o.act; }) }); });
    if (!decs.length && !did.length) parts.push({ type: 'link', label: 'See all goals', route: 'missions' });
    return { roleId: 'lead', result: T.clean({ text: cap(s1 + s2, 400), steps: steps, parts: parts }), why: 'You just opened Home.' };
  };

  /* ======================= logged actions ======================= */
  var OUTCOMES = ['kept', 'dropped', 'applied', 'undone', 'picked', 'dismissed', 'fixed', 'made'];
  if (C && C.define) {
    C.define('thread/open', {
      by: ['user'], label: 'Open a companion thread', entity: function () { return undefined; },
      validate: function (w, p) { if (!isObj(p) || !str(p.key) || p.key.length > 160) return 'A thread needs a context.'; return null; },
      reduce: function (world, p, ctx) {
        if (T.byKey(world, p.key)) return;
        var seq = slice(world).seq + 1, obj = isObj(p.object) && p.object.kind ? { kind: str(p.object.kind).slice(0, 30), id: str(p.object.id).slice(0, 60) } : null;
        var th = { id: 'th-' + seq, key: p.key, route: str(p.route).slice(0, 20), object: obj, objectKey: T.objectKey(obj), part: str(p.part).slice(0, 40), label: cap(p.label, 80), roleId: ROLE_SHORT[p.roleId] ? p.roleId : 'lead', tick: ctx.tick, turns: [] };
        put(world, slice(world).items.concat([th]), seq);
        ctx.created.push(th.id);
      },
      inverse: function () { return []; },
      describe: function (w, p) { return 'You opened a thread: ' + cap(p && p.label, 60); }
    });
    C.define('thread/say', {
      by: ['user'], label: 'Say something in a thread', entity: function () { return undefined; },
      validate: function (w, p) {
        var th = isObj(p) ? T.get(w, p.id) : null;
        if (!th) return 'That thread is gone.';
        if (p.by !== 'you' && p.by !== 'agent') return 'Unknown speaker.';
        var t = str(p.text).replace(/\s+/g, ' ').trim();
        if (p.by === 'you' && (t.length < 2 || t.length > 400)) return 'Say it in a short sentence.';
        if (p.by === 'agent' && (!isObj(p.result) || !ROLE_SHORT[p.roleId])) return 'An agent turn needs a role and a result.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var th = T.get(world, p.id), turns = th.turns.slice(), n = turns.length, text = str(p.text).replace(/\s+/g, ' ').trim();
        if (p.by === 'you') {
          var c = T.cleanCtx(p.ctx), rep = T.reply(world, th, text, c);
          turns.push({ id: 't' + (n + 1), by: 'you', text: text, tick: ctx.tick, resolved: {} });
          turns.push({ id: 't' + (n + 2), by: 'agent', roleId: rep.roleId, skillId: rep.skillId, text: rep.result.text, result: rep.result, brain: 'rules', intent: rep.intent || undefined, tick: ctx.tick, resolved: {} });
          ctx.created.push('t' + (n + 2));
          setThread(world, assign({}, th, { turns: turns.slice(-40), roleId: rep.roleId }));
        } else {
          var res = T.clean(p.result), mo = isObj(p.moment) ? { id: str(p.moment.id).slice(0, 30), why: cap(p.moment.why, 160), uninvited: !!p.moment.uninvited } : undefined;
          if (MC.learn && MC.learn.decorate) { try { res = T.clean(MC.learn.decorate(world, p.roleId, res)); } catch (e) { report(e); } }   /* Lane R */
          turns.push({ id: 't' + (n + 1), by: 'agent', roleId: p.roleId, text: res.text, result: res, brain: 'rules', moment: mo, tick: ctx.tick, resolved: {} });
          ctx.created.push('t' + (n + 1));
          setThread(world, assign({}, th, { turns: turns.slice(-40), roleId: p.roleId }));
        }
      },
      inverse: function () { return []; },
      describe: function (w, p) { return p && p.by === 'agent' ? 'An agent spoke up in a thread' : 'You asked in a thread: ' + cap(p && p.text, 60); }
    });
    C.define('thread/result', {
      by: ['user'], label: 'An agent wrote the answer', entity: function () { return undefined; },
      validate: function (w, p) {
        var th = isObj(p) ? T.get(w, p.id) : null, t = th ? th.turns.filter(function (x) { return x.id === p.turn; })[0] : null;
        if (!t || t.by !== 'agent') return 'That answer is gone.';
        if (p.brain !== 'claude') return 'Unknown brain.';
        if (!isObj(p.result) || !str(p.result.text)) return 'Missing result.';
        return null;
      },
      reduce: function (world, p) {
        var th = T.get(world, p.id), res = T.clean(p.result);
        setThread(world, assign({}, th, { turns: th.turns.map(function (t) { return t.id === p.turn ? assign({}, t, { brain: 'claude', text: res.text, result: res, resolved: p.keepResolved ? (t.resolved || {}) : {}, model: str(p.model).slice(0, 40) || undefined }) : t; }) }));
      },
      inverse: function () { return []; },
      describe: function () { return 'An agent wrote the answer with Claude'; }
    });
    C.define('thread/resolve', {
      by: ['user'], label: 'Keep, drop or apply something an agent showed', entity: function () { return undefined; },
      validate: function (w, p) {
        var th = isObj(p) ? T.get(w, p.id) : null, t = th ? th.turns.filter(function (x) { return x.id === p.turn; })[0] : null;
        if (!t) return 'That answer is gone.';
        if (OUTCOMES.indexOf(p.outcome) < 0) return 'Unknown outcome.';
        if (!str(p.key) || p.key.length > 60) return 'Say which item.';
        return null;
      },
      reduce: function (world, p) {
        var th = T.get(world, p.id);
        setThread(world, assign({}, th, { turns: th.turns.map(function (t) { if (t.id !== p.turn) return t; var r = assign({}, t.resolved || {}); r[p.key] = p.outcome; return assign({}, t, { resolved: r }); }) }));
      },
      inverse: function () { return []; },
      describe: function (w, p) { return 'You ' + (p && p.outcome === 'dropped' ? 'dropped' : 'kept') + ' what an agent showed'; }
    });
    C.define('thread/handoff', {
      by: ['user'], label: 'One agent handed work to another', entity: function () { return undefined; },
      validate: function (w, p) {
        if (!isObj(p) || !str(p.key) || p.key.length > 160) return 'A hand-off needs a thread.';
        if (!str(p.ref) || p.ref.length > 120) return 'A hand-off needs a reference.';
        if (!ROLE_SHORT[p.from] || !ROLE_SHORT[p.to] || p.from === p.to) return 'Unknown agents.';
        if (!str(p.text)) return 'Say what was handed over.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var th = T.byKey(world, p.key);
        if (!th) {
          var seq = slice(world).seq + 1, obj = isObj(p.object) && p.object.kind ? { kind: str(p.object.kind).slice(0, 30), id: str(p.object.id).slice(0, 60) } : null;
          th = { id: 'th-' + seq, key: p.key, route: str(p.route).slice(0, 20), object: obj, objectKey: T.objectKey(obj), part: str(p.part).slice(0, 40), label: cap(p.label, 80), roleId: ROLE_SHORT[p.roleId] ? p.roleId : 'lead', tick: ctx.tick, turns: [] };
          put(world, slice(world).items.concat([th]), seq); ctx.created.push(th.id);
        }
        if (th.turns.some(function (t) { return t.handoff && t.handoff.ref === p.ref; })) return;
        var n = th.turns.length, parts = isObj(p.link) && str(p.link.route) ? [{ type: 'link', label: str(p.linkLabel) || 'Open it', route: p.link.route, focus: p.link.focus }] : [];
        var res = T.clean({ text: p.text, steps: Array.isArray(p.steps) ? p.steps : [], parts: parts });
        setThread(world, assign({}, th, { turns: th.turns.concat([{ id: 't' + (n + 1), by: 'agent', roleId: p.to, text: res.text, result: res, brain: 'rules', handoff: { ref: str(p.ref).slice(0, 120), from: p.from }, tick: ctx.tick, resolved: {} }]).slice(-40) }));
        ctx.created.push('t' + (n + 1));
      },
      inverse: function () { return []; },
      describe: function (w, p) { return cap(p && p.text, 100) || 'An agent handed work over'; }
    });
    C.define('thread/ghost', {
      by: ['user'], label: 'Accept the words an agent suggested as you typed', entity: function () { return undefined; },
      validate: function (w, p) { if (!isObj(p) || !T.get(w, p.id)) return 'That thread is gone.'; if (!str(p.text) || p.text.length > 300 || !str(p.field)) return 'Nothing to record.'; return null; },
      reduce: function (world, p, ctx) {
        var th = T.get(world, p.id), n = th.turns.length, label = cap(p.label, 40) || 'text';
        var res = T.clean({ text: 'Finished the ' + low(label) + ' as you typed: “' + cap(str(p.text).trim(), 120) + '”.', steps: ['Read what you had typed', 'Wrote the next few words'], parts: [] });
        setThread(world, assign({}, th, { turns: th.turns.concat([{ id: 't' + (n + 1), by: 'agent', roleId: th.roleId, text: res.text, result: res, brain: 'claude', model: str(p.model).slice(0, 40) || undefined, ghost: { field: str(p.field).slice(0, 60), text: cap(p.text, 300) }, tick: ctx.tick, resolved: {} }]).slice(-40) }));
        ctx.created.push('t' + (n + 1));
      },
      inverse: function () { return []; },
      describe: function () { return 'You accepted words an agent suggested as you typed'; }
    });
    if (C.UNDO_TABLE) {
      C.UNDO_TABLE['thread/ghost'] = ['setting', 'only records what you accepted'];
      C.UNDO_TABLE['thread/open'] = ['setting', 'only opens the conversation'];
      C.UNDO_TABLE['thread/say'] = ['setting', 'only adds to the conversation'];
      C.UNDO_TABLE['thread/result'] = ['setting', 'only rewrites an answer'];
      C.UNDO_TABLE['thread/resolve'] = ['setting', 'only records your choice'];
      C.UNDO_TABLE['thread/handoff'] = ['setting', 'only records who handed what to whom'];
    }
  }

  /* ======================= doing it from the browser ======================= */
  function dispatch(a) { return MC.store.dispatch(a); }
  function world() { return MC.store.getState(); }
  // Live (UI only, never logged): which agent is working on which part right now, with the real steps so far.
  var live = {}, subs = [];
  function emit() { subs.slice().forEach(function (f) { try { f(); } catch (e) { report(e); } }); }
  T.subscribe = function (f) { subs.push(f); return function () { subs = subs.filter(function (x) { return x !== f; }); }; };
  T.live = function (threadId) { return threadId ? (live[threadId] || null) : live; };
  function liveStart(id, info) { live[id] = assign({ steps: [], since: Date.now() }, info); emit(); }
  function liveStep(id, text) { if (live[id]) { live[id] = assign({}, live[id], { steps: live[id].steps.concat([text]) }); emit(); } }
  function liveSet(id, patch) { if (live[id]) { live[id] = assign({}, live[id], patch); emit(); } }
  function liveEnd(id) { if (live[id]) { delete live[id]; emit(); } }
  T.workingOn = function (w, objectKey) {
    return Object.keys(live).map(function (id) { var th = T.get(w, id); return th && th.objectKey === objectKey ? assign({ threadId: id, field: null }, live[id]) : null; }).filter(Boolean);
  };

  T.claudeOn = function () { try { return !!(MC.ai && MC.ai.isOn && MC.ai.isOn() && typeof MC.ai.call === 'function'); } catch (e) { return false; } };
  T.SONNET = 'claude-sonnet-5-5';
  // ensure(ctxInfo) -> thread (opens it when new)
  T.ensure = function (info) {
    var key = T.key(info), th = T.byKey(world(), key);
    if (!th) { dispatch({ type: 'thread/open', payload: { key: key, route: info.route, object: info.object || null, part: info.part || '', label: info.label, roleId: info.roleId || (info.builder ? 'copy' : 'lead') } }); th = T.byKey(world(), key); }
    return th;
  };
  // send(info, text, extraCtx) -> Promise<{ok, threadId, turnId, brain}>. The rules answer is logged first and shown at once when Claude is off.
  T.send = function (info, text, extra) {
    var th = T.ensure(info);
    if (!th) return Promise.resolve({ ok: false, error: 'No thread.' });
    if (info.builder && !(extra && extra.delegate) && T.claudeOn() && T.isDelegation(text)) return T.delegate(info, text);   /* Lane U: a multi-part ask is a task */
    var ctx = assign({}, info.ctx || {}, extra || {}, { route: info.route, object: info.object, part: info.part, builder: info.builder, fields: info.fields, label: info.label, issues: info.issues, can: info.can });   /* QA lane G: what this builder can do for the asks it hands back to the UI */
    var r = dispatch({ type: 'thread/say', payload: { id: th.id, by: 'you', text: text, ctx: ctx } });
    if (!r || !r.ok) return Promise.resolve({ ok: false, error: (r && r.error) || 'That did not go through.' });
    var turnId = (r.created || [])[0];
    if (!T.claudeOn()) return Promise.resolve({ ok: true, threadId: th.id, turnId: turnId, brain: 'rules' });
    return T.claudeTurn(th.id, turnId, text, ctx, info);
  };
  /* ---- the Claude brain ---- */
  var BUILDER_SCHEMA = { type: 'object', additionalProperties: false, required: ['say', 'edits', 'followups'], properties: {
    say: { type: 'string' }, followups: { type: 'array', items: { type: 'string' } },
    edits: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['field', 'after'], properties: { field: { type: 'string' }, after: { type: 'string' } } } } } };
  var VARIANTS_SCHEMA = { type: 'object', additionalProperties: false, required: ['say', 'variants'], properties: {
    say: { type: 'string' },
    variants: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['angle', 'text', 'how'], properties: { angle: { type: 'string' }, text: { type: 'string' }, how: { type: 'string' } } } } } };
  var SAY_SCHEMA = { type: 'object', additionalProperties: false, required: ['say'], properties: { say: { type: 'string' } } };
  var GHOST_SCHEMA = { type: 'object', additionalProperties: false, required: ['continuation'], properties: { continuation: { type: 'string' } } };
  function numbersIn(s) { return (str(s).match(/\d[\d,]*(?:\.\d+)?/g) || []).map(function (x) { return x.replace(/,/g, ''); }); }
  function tokensIn(s) { return str(s).match(/\{[^}]+\}/g) || []; }
  function bannedIn(w, after) {
    var banned = MC.brand && MC.brand.banned ? MC.brand.banned(w) : [], lw = ' ' + low(after).replace(/[^a-z0-9' ]+/g, ' ') + ' ';
    for (var b = 0; b < banned.length; b++) { var bw = low(banned[b]).replace(/[^a-z0-9' ]+/g, ' ').trim(); if (bw && lw.indexOf(' ' + bw + ' ') >= 0) return true; }
    return false;
  }
  function knownNumbers(ctx, text) { var known = {}; numbersIn(JSON.stringify(ctx.fields || {}) + ' ' + text + ' ' + str(ctx.base || '')).forEach(function (n) { known[n] = 1; }); return known; }
  // The builder answer is accepted only when it stays on the page: known fields (from the builder's own map), tokens and numbers from the page, no banned words, a real change.
  function shapeBuilder(w, data, ctx, text, th) {
    if (!isObj(data) || !Array.isArray(data.edits) || !str(data.say)) return null;
    var items = [], known = knownNumbers(ctx, text);
    for (var i = 0; i < data.edits.length && items.length < 4; i++) {
      var ed = data.edits[i], f = str(ed.field), after = str(ed.after).replace(/\s+$/, ''), e = entryByPath(ctx, f);
      if (!e || typeof T.getPath(ctx.fields, f) !== 'string') return null;
      var before = str(T.getPath(ctx.fields, f));
      if (!after || after === before || after.length > 640) continue;
      if (e.max && Array.from(after).length > e.max) return null;
      if (!numbersIn(after).every(function (n) { return known[n]; })) return null;
      if (tokensIn(before).some(function (tk) { return after.indexOf(tk) < 0; }) && !/\b(remove|without|drop|no) (the )?(link|name)\b/i.test(text)) return null;
      if (bannedIn(w, after)) return null;
      items.push({ key: f, label: e.label, part: e.part, field: f, before: before, after: after, value: after });
    }
    var say = cap(data.say.trim(), 300);
    if (/\d/.test(say) && !numbersIn(say).every(function (n) { return known[n]; })) { say = items.length ? 'Here is the change. Nothing is kept until you say so.' : say.replace(/\d[\d,.]*/g, ''); }
    var parts = [];
    if (items.length) { parts.push({ type: 'diff', items: items }); var e0 = entryByPath(ctx, items[0].field), mm = e0 ? lengthMetric(ctx, e0, items[0].after) : null; if (mm) parts.push(mm); }
    var fu = (Array.isArray(data.followups) ? data.followups : []).map(function (x) { return cap(str(x).trim(), 60); }).filter(Boolean).slice(0, 3);
    if (fu.length) parts.push(followUps(fu));
    void th;
    return T.clean({ text: say, steps: ['Read the ' + (items[0] ? low(items[0].label) : 'text'), 'Wrote the change', 'Checked it against your brand rules and your numbers'], parts: parts });
  }
  // Claude's three versions, accepted only when each keeps the page's tokens and numbers, the field's limit and the brand words.
  function shapeVariants(w, data, ctx, text, e) {
    if (!isObj(data) || !Array.isArray(data.variants) || !data.variants.length) return null;
    var known = knownNumbers(ctx, text), before = curOf(ctx, e), items = [];
    for (var i = 0; i < data.variants.length && items.length < 3; i++) {
      var v = data.variants[i], after = str(v.text).replace(/\s+$/, '');
      if (!after || after === before || (e.max && Array.from(after).length > e.max) || !numbersIn(after).every(function (n) { return known[n]; }) || bannedIn(w, after)) continue;
      if (tokensIn(before).some(function (tk) { return after.indexOf(tk) < 0; })) continue;
      var pr = T.predict(ctx, e, after);
      items.push({ key: 'v' + items.length, angle: cap(v.angle, 20), label: cap(v.angle, 40), how: cap(v.how, 140), edits: [{ field: e.path, label: e.label, part: e.part, before: before, after: after }], chars: Array.from(after).length, predict: pr || undefined });
    }
    if (!items.length) return null;
    return T.clean({ text: cap(str(data.say) || 'Three ways to say it. Pick one and it lands as a change you can keep or drop.', 220), steps: ['Read the ' + low(e.label), 'Wrote ' + items.length + ' versions', 'Checked each against your brand rules and your numbers'], parts: [{ type: 'variants', title: 'Versions of the ' + low(e.label), field: e.path, part: e.part, items: items }] });
  }
  // claudeTurn: Haiku for builder turns. Never rejects; on any failure the rules answer already in the log stays.
  T.claudeTurn = function (threadId, turnId, text, ctx, info) {
    var w = world(), th = T.get(w, threadId), turn = th && th.turns.filter(function (x) { return x.id === turnId; })[0];
    if (!turn || !MC.ai || !MC.ai.context || !MC.ai.context.forTask) return Promise.resolve({ ok: true, threadId: threadId, turnId: turnId, brain: 'rules' });
    var builder = !!ctx.builder && !!BCFG[ctx.builder], cfg = builder ? BCFG[ctx.builder] : null, ent = builder ? pickEntry(assign({}, ctx, { text: text })) : null, field = ent ? ent.path : null, role = T.shortRole(turn.roleId);
    // asks that are already exact (check, adapt, alt text) are answered by rules; Claude writes the open-ended ones
    if (/^fd-/.test(turn.skillId || '')) return Promise.resolve({ ok: true, threadId: threadId, turnId: turnId, brain: 'rules' });   /* a command, not a question: rules carry it out */
    if (builder && (/^b-(?:check|adapt|undo|redo|link|name|layout|form-draft)$/.test(turn.skillId || '') || !ent)) return Promise.resolve({ ok: true, threadId: threadId, turnId: turnId, brain: 'rules' });
    var wantVariants = builder && turn.skillId === 'b-variants';
    liveStart(threadId, { turnId: turnId, roleId: turn.roleId, part: ctx.part || '', field: field, text: text, steps: [] });
    liveStep(threadId, builder ? 'Reading your ' + low(ent.label) : 'Reading your question');
    var built, base = builder ? baseFor(th, field, str(T.getPath(ctx.fields, field))) : '';
    try {
      var prevTurns = th.turns.slice(-7, -2).map(function (t) { return { by: t.by, value: t.text }; });
      var extra = builder ? { message: { before: str(T.getPath(ctx.fields, field)), body: base, fields: ctx.fields }, conversation: prevTurns } : { conversation: prevTurns, rulesAnswer: { body: turn.text } };
      var fieldList = builder ? entriesOf(ctx).map(function (x) { return x.path + ' (' + x.label + (x.max ? ', at most ' + x.max + ' characters' : '') + ')'; }).join('; ') : '';
      var ins = builder
        ? 'You are ' + role + ' on a marketing team, editing a ' + (cfg.noun || 'message') + ' in the builder the marketer has open. They said: "' + text + '". The part they are looking at is the ' + low(ent.label) + ' (field "' + field + '"). Current value: "' + str(T.getPath(ctx.fields, field)) + '"' + (base !== str(T.getPath(ctx.fields, field)) ? '. Your last suggestion, not yet kept: "' + base + '"' : '') + '. Fields you may change: ' + fieldList + '. ' +
          (wantVariants ? 'Return three versions of that field in variants, each with a different angle (benefit first, the end date said plainly with no pressure, a question) and in how one short plain sentence on what is different. No exclamation marks.'
            : 'Return the new value of that field in edits (field and after), or edits empty if no change is right. followups: up to three short things they might say next.') +
          ' Keep every {token}, the offer, prices and dates unless they ask otherwise. Respect each field\'s character limit. Do not invent numbers, claims or prices. Follow the brand voice and banned words. One short plain sentence in say.'
        : 'You are ' + role + '. The marketer said: "' + text + '". Answer in two plain sentences using only numbers from the snapshot. The rules answer was: ' + turn.text;
      built = MC.ai.context.forTask(w, ins, extra, text);
    } catch (e) { report(e); liveEnd(threadId); return Promise.resolve({ ok: true, threadId: threadId, turnId: turnId, brain: 'rules' }); }
    var model = info && info.model ? info.model : (MC.ai.MODEL || 'claude-haiku-5-5');
    liveStep(threadId, builder ? 'Writing the change' : 'Writing the answer');
    return Promise.resolve(MC.ai.call({ system: built.system, user: built.user, schema: builder ? (wantVariants ? VARIANTS_SCHEMA : BUILDER_SCHEMA) : SAY_SCHEMA, kind: 'task', name: 'thread:' + (builder ? (wantVariants ? 'variants' : 'builder') : 'say'), model: model, maxTokens: 900, timeoutMs: 30000 })).then(function (r) {
      liveStep(threadId, 'Checking it against your brand rules and your numbers');
      var w2 = world(), th2 = T.get(w2, threadId), t2 = th2 && th2.turns.filter(function (x) { return x.id === turnId; })[0], out = null;
      if (r && r.ok && t2 && t2.brain === 'rules') {
        try {
          if (builder) out = wantVariants ? shapeVariants(w2, r.data, assign({}, ctx, { base: base }), text, ent) : shapeBuilder(w2, r.data, assign({}, ctx, { base: base }), text, th2);
          else if (isObj(r.data) && str(r.data.say) && A && A._guard && A._guard(w2, { text: r.data.say }, built.ground, t2.roleId)) out = T.clean({ text: r.data.say, steps: t2.result.steps, parts: t2.result.parts });
        } catch (e) { report(e); out = null; }
      }
      if (!out) { if (MC.ai.noteFallback) MC.ai.noteFallback(); liveEnd(threadId); return { ok: true, threadId: threadId, turnId: turnId, brain: 'rules' }; }
      if (builder && !wantVariants && !out.parts.some(function (p) { return p.type === 'diff'; }) && t2.result.parts.some(function (p) { return p.type === 'diff'; }) && !str(r.data && r.data.say).length) out = t2.result;
      if (builder && MC.learn && MC.learn.decorate) { try { out = T.clean(MC.learn.decorate(w2, t2.roleId, out)); } catch (e3) { report(e3); } }   /* what you taught the team applies to Claude's drafts too, cited once */
      var rr = dispatch({ type: 'thread/result', payload: { id: threadId, turn: turnId, brain: 'claude', result: out, model: model } });
      if (MC.ai.noteRun) MC.ai.noteRun('task');
      liveEnd(threadId);
      return { ok: true, threadId: threadId, turnId: turnId, brain: rr && rr.ok ? 'claude' : 'rules' };
    }, function () { liveEnd(threadId); return { ok: true, threadId: threadId, turnId: turnId, brain: 'rules' }; });
  };
  /* ---- Lane U: delegation (G4). "Do it for me" in a builder. No key: the rules brain does every part at once (one logged thread/say, instant). With Claude: the plan is
     logged first (a running task, nothing on the frame), then each part is written in turn and lands as its own pending edit through thread/result (the result is logged,
     the request never is). Stop keeps what landed. Typing in a part the agent has not reached yet takes that part over: it is skipped and the trail says so. ---- */
  T.taskLive = function (threadId) { var lv = live[threadId]; return lv && lv.task ? lv : null; };
  T.stopTask = function (threadId) { var lv = live[threadId]; if (lv && lv.task && lv.task.finish) lv.task.finish('stopped'); };
  // info.getFields() gives the builder's fields as they are right now (for taking over a part)
  T.delegate = function (info, text) {
    if (!info.builder) return T.send(info, text);
    if (!T.claudeOn()) return T.send(info, text, { delegate: '1' });
    var th = T.ensure(info);
    if (!th) return Promise.resolve({ ok: false, error: 'No thread.' });
    var ctx0 = assign({}, info.ctx || {}, { route: info.route, object: info.object, part: info.part, builder: info.builder, fields: info.fields, label: info.label, delegate: 'live' });
    var r = dispatch({ type: 'thread/say', payload: { id: th.id, by: 'you', text: text, ctx: ctx0 } });
    if (!r || !r.ok) return Promise.resolve({ ok: false, error: (r && r.error) || 'That did not go through.' });
    var turnId = (r.created || [])[0], w = world(), t1 = T.get(w, th.id), turn = t1 && t1.turns.filter(function (x) { return x.id === turnId; })[0];
    var plan = null;
    if (turn && turn.intent && turn.intent.delegate) { try { plan = T.delegatePlan(w, assign({}, T.cleanCtx(ctx0), { text: text })); } catch (e) { report(e); plan = null; } }
    if (!plan || !plan.parts.length || !turn.result.parts.some(function (p) { return p.type === 'task'; })) return Promise.resolve({ ok: true, threadId: th.id, turnId: turnId, brain: 'rules' });
    var role = turn.roleId, total = plan.parts.length, states = plan.parts.map(function () { return { state: 'queued' }; }), trail = turn.result.steps.slice(), finished = false;
    var task = { now: 'writing the ' + low(plan.parts[0].label), total: total, i: 0, stopped: false };
    liveStart(th.id, { turnId: turnId, roleId: role, part: plan.parts[0].part, field: plan.parts[0].field, text: text, steps: trail.slice(), task: task });
    function push(state) { return dispatch({ type: 'thread/result', payload: { id: th.id, turn: turnId, brain: 'claude', model: str(info.model) || (MC.ai && MC.ai.MODEL) || 'claude-haiku-5-5', keepResolved: true, result: T.taskResult(ctx0, plan, states, trail, state) } }); }
    function finish(state) {
      if (finished) return; finished = true; task.stopped = state === 'stopped';
      if (state === 'stopped') states.forEach(function (s) { if (s.state === 'queued' || s.state === 'working') { s.state = 'skipped'; s.note = 'Stopped before this one'; } });
      trail.push(state === 'stopped' ? 'Stopped at your request; what landed stays' : 'Checked the parts against your brand rules and your numbers');
      push(state === 'stopped' ? 'stopped' : 'done'); liveEnd(th.id);
      if (MC.ai && MC.ai.noteRun) MC.ai.noteRun('task');
    }
    task.finish = finish;
    var cur = function () { return typeof info.getFields === 'function' ? info.getFields() : info.fields; };
    function taken(part) { var now = T.getPath(cur(), part.field); return typeof now === 'string' && now !== part.before; }
    function claudePart(part, i) {
      var w2 = world(), c2 = assign({}, T.cleanCtx(ctx0), { fields: cur(), text: text, base: '' }), e = entryByPath(c2, part.field), done = {};
      plan.parts.forEach(function (p, k) { if (states[k].state === 'done') done[p.field] = states[k].after; });
      var built;
      try {
        var fieldList = entriesOf(c2).map(function (x) { return x.path + ' (' + x.label + (x.max ? ', at most ' + x.max + ' characters' : '') + ')'; }).join('; ');
        var ins = 'You are ' + T.shortRole(role) + ' on a marketing team. The marketer delegated a whole ' + nounOf(c2) + ' to you: "' + text + '". Brief: "' + plan.brief + '". You write it one part at a time; now write only the ' + low(part.label) + ' (field "' + part.field + '"). Parts already written: ' + JSON.stringify(done) +
          '. The rules wording for this part was: "' + part.after + '" (improve it, or keep it). Fields you may change: ' + fieldList + '. Return only that field in edits. Keep every {token} the rules wording has. Respect the character limit. Do not invent numbers, claims or prices. Follow the brand voice and banned words. One short plain sentence in say, followups empty.';
        built = MC.ai.context.forTask(w2, ins, { message: { before: part.before, body: part.after, fields: c2.fields }, brief: { body: plan.brief } }, text);
      } catch (x) { report(x); return Promise.resolve(null); }
      return Promise.resolve(MC.ai.call({ system: built.system, user: built.user, schema: BUILDER_SCHEMA, kind: 'task', name: 'thread:delegate', model: info.model || MC.ai.MODEL || 'claude-haiku-5-5', maxTokens: 600, timeoutMs: 30000 })).then(function (res) {
        if (!res || !res.ok) return null;
        var out = null; try { out = shapeBuilder(world(), res.data, c2, text + ' ' + plan.brief, T.get(world(), th.id)); } catch (x2) { report(x2); }
        var it = out && out.parts.filter(function (p) { return p.type === 'diff'; })[0], item = it && it.items.filter(function (z) { return z.field === part.field; })[0];
        if (!item || (e && e.max && Array.from(item.after).length > e.max)) return null;
        if (tokensIn(part.after).some(function (tk) { return item.after.indexOf(tk) < 0; })) return null;
        return item.after;
      }, function () { return null; });
    }
    function step(i) {
      if (finished) return Promise.resolve();
      if (i >= total) { finish('done'); return Promise.resolve(); }
      var part = plan.parts[i], lab = low(part.label);
      task.i = i; liveSet(th.id, { field: part.field, part: part.part, task: assign(task, { now: 'writing the ' + lab }) });
      if (taken(part)) { states[i] = { state: 'skipped', note: 'You were already writing it' }; trail.push('Left the ' + lab + ' alone: you were already writing it'); liveStep(th.id, 'Left the ' + lab + ' to you'); push('running'); return step(i + 1); }
      states[i] = { state: 'working' }; liveStep(th.id, 'Writing the ' + lab);
      return claudePart(part, i).then(function (val) {
        if (finished) return;
        if (taken(part)) { states[i] = { state: 'skipped', note: 'You started it while I was writing' }; trail.push('Dropped my ' + lab + ': you started it while I was writing'); liveStep(th.id, 'Left the ' + lab + ' to you'); push('running'); return step(i + 1); }
        var used = val || part.after;
        states[i] = { state: 'done', after: used };
        trail.push((val ? 'Wrote the ' : 'Used the rules wording for the ') + lab); liveStep(th.id, (val ? 'Wrote the ' : 'Used the rules wording for the ') + lab);
        push('running');
        return step(i + 1);
      });
    }
    var run = step(0).then(function () { return { ok: true, threadId: th.id, turnId: turnId, brain: 'claude' }; }, function (e) { report(e); finish('done'); return { ok: true, threadId: th.id, turnId: turnId, brain: 'rules' }; });
    return run;
  };
  /* ---- ghost text: a few words that finish what you are typing. Not logged until you accept it (Tab). One call at a time; Haiku; the rules have no ghost. ---- */
  var ghostBusy = false;
  T.ghostAvailable = function () { return T.claudeOn() && !ghostBusy; };
  // ghost(info, path, value) -> Promise<string> ('' when there is nothing safe to suggest)
  T.ghost = function (info, path, value) {
    if (!T.claudeOn() || ghostBusy || !MC.ai.context || !MC.ai.context.forTask) return Promise.resolve('');
    var w = world(), ctx = { builder: info.builder, fields: info.fields || {}, part: info.part }, e = entryByPath(ctx, path), cfg = BCFG[info.builder];
    if (!e || !cfg) return Promise.resolve('');
    var room = e.max ? e.max - Array.from(str(value)).length : 160;
    if (room < 6) return Promise.resolve('');
    var built;
    try { built = MC.ai.context.forTask(w, 'You finish a ' + (cfg.noun || 'message') + ' for a marketing team. The marketer is typing the ' + low(e.label) + ' and paused after: "' + value + '". Return only the next few words (at most 14 words, at most ' + room + ' characters) that continue it in the brand voice, starting with a space if a new word begins. Use only facts and numbers already on the page. No exclamation marks. If there is nothing safe to add, return an empty string.', { message: { body: value, fields: info.fields || {} } }, value); } catch (x) { report(x); return Promise.resolve(''); }
    ghostBusy = true;
    return Promise.resolve(MC.ai.call({ system: built.system, user: built.user, schema: GHOST_SCHEMA, kind: 'task', name: 'thread:ghost', model: MC.ai.MODEL || 'claude-haiku-5-5', maxTokens: 120, timeoutMs: 12000 })).then(function (r) {
      ghostBusy = false;
      var c = r && r.ok && isObj(r.data) ? str(r.data.continuation).replace(/\s+$/, '').replace(/[\r\n]+/g, ' ') : '';
      if (!c || Array.from(c).length > room || /!/.test(c)) return '';
      var known = knownNumbers({ fields: info.fields }, value);
      if (!numbersIn(c).every(function (n) { return known[n]; }) || bannedIn(w, c)) return '';
      if (tokensIn(c).some(function (tk) { return tokensIn(JSON.stringify(info.fields || {})).indexOf(tk) < 0; })) return '';
      return c;
    }, function () { ghostBusy = false; return ''; });
  };
  // the marketer pressed Tab: now it is logged (thread/ghost), with the model that wrote it
  T.ghostAccepted = function (info, path, text) {
    var th = T.ensure(info), e = entryByPath({ builder: info.builder, fields: info.fields || {} }, path);
    if (!th) return;
    dispatch({ type: 'thread/ghost', payload: { id: th.id, field: path, label: e ? e.label : path, text: text, model: MC.ai && MC.ai.MODEL } });
    if (MC.ai && MC.ai.noteRun) MC.ai.noteRun('task');
  };
  // An agent speaks first (a moment). Returns {ok, threadId, turnId}. Used by MC.moments; the result is data the caller already computed.
  T.speak = function (info, roleId, result, moment) {
    var th = T.ensure(info);
    var r = dispatch({ type: 'thread/say', payload: { id: th.id, by: 'agent', roleId: roleId, text: result.text, result: result, moment: moment } });
    return r && r.ok ? { ok: true, threadId: th.id, turnId: (r.created || [])[0] } : { ok: false, error: r && r.error };
  };
  // The Home brief wording by Sonnet: one plain sentence from the engine's own digest. The rules sentence stays when Claude fails or invents a number.
  T.polishBrief = function (threadId, turnId) {
    var w = world(), th = T.get(w, threadId), turn = th && th.turns.filter(function (x) { return x.id === turnId; })[0];
    if (!turn || !T.claudeOn() || !MC.ai.context || !MC.ai.context.forTask) return Promise.resolve({ ok: false });
    var built;
    try {
      built = MC.ai.context.forTask(w, 'Write the opening line of the marketer\'s daily brief in at most two plain sentences. Say what changed since they were last here and how the goals stand. Use only numbers from the snapshot and the facts below. Facts: ' + turn.text + ' Do not mention decisions; buttons follow.', { facts: { body: turn.text } }, turn.text);
    } catch (e) { report(e); return Promise.resolve({ ok: false }); }
    liveStart(threadId, { turnId: turnId, roleId: 'lead', part: '', field: null, text: 'brief', steps: ['Reading what changed', 'Writing the brief'] });
    return Promise.resolve(MC.ai.call({ system: built.system, user: built.user, schema: SAY_SCHEMA, kind: 'task', name: 'thread:brief', model: T.SONNET, maxTokens: 400, timeoutMs: 30000 })).then(function (r) {
      var w2 = world(), t2 = T.get(w2, threadId), x = t2 && t2.turns.filter(function (y) { return y.id === turnId; })[0];
      var ok = r && r.ok && x && x.brain === 'rules' && isObj(r.data) && str(r.data.say) && A && A._guard && A._guard(w2, { text: r.data.say }, built.ground, 'lead');
      if (!ok) { if (MC.ai.noteFallback) MC.ai.noteFallback(); liveEnd(threadId); return { ok: false }; }
      dispatch({ type: 'thread/result', payload: { id: threadId, turn: turnId, brain: 'claude', model: T.SONNET, result: assign({}, x.result, { text: cap(r.data.say.trim(), 400), steps: x.result.steps.concat(['Checked every number against your data']) }) } });
      if (MC.ai.noteRun) MC.ai.noteRun('task');
      liveEnd(threadId);
      return { ok: true };
    }, function () { liveEnd(threadId); return { ok: false }; });
  };
  T.resolve = function (threadId, turnId, key, outcome) { return dispatch({ type: 'thread/resolve', payload: { id: threadId, turn: turnId, key: key, outcome: outcome } }); };

  registerSkills();
  if (A && A.drain) A.drain();
})();
