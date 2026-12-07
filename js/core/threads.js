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
  function cleanFocus(f) { return isObj(f) ? clone(f) : undefined; }
  function cleanCtxPick(c) {
    var o = {};
    if (!isObj(c)) return o;
    ['tone', 'channel', 'pick'].forEach(function (k) { if (typeof c[k] === 'string') o[k] = c[k].slice(0, 40); });
    if (typeof c.roleId === 'string' && ROLE_SHORT[c.roleId]) o.roleId = c.roleId;
    if (isObj(c.spec)) o.spec = clone(c.spec);
    return o;
  }
  T.parts = {
    // before/after changes. With `field` an item is a pending edit on the open object (Keep/Drop); with part-level `apply` it is one catalog action (Apply).
    diff: function (p) {
      var items = (Array.isArray(p.items) ? p.items : []).slice(0, 8).map(function (it, i) {
        var o = { key: str(it.key).slice(0, 60) || ('d' + i), label: cap(it.label, 60), before: cap(str(it.before), 600), after: cap(str(it.after), 600) };
        if (typeof it.field === 'string') o.field = it.field.slice(0, 60);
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

  var FIELD_OF_PART = { text: 'text', optOut: 'optOut', sender: 'sender', keyword: 'keyword.line' };
  function fieldOfPart(part) { var m = /^follow-(\d+)$/.exec(str(part)); return m ? 'follow.' + m[1] + '.text' : (FIELD_OF_PART[part] || 'text'); }
  function labelOfField(f) { return { text: 'Message', optOut: 'Opt-out line', sender: 'Sender', 'keyword.line': 'Keyword line', 'keyword.answer': 'Keyword answer' }[f] || (/^follow\.(\d+)\.text$/.test(f) ? 'Follow-up ' + (+/^follow\.(\d+)/.exec(f)[1] + 1) : f); }
  function smsLen(fields, field, value) {
    var f2 = T.setPath(fields, field, value), CH = MC.channels, i = CH && CH.smsInfo ? CH.smsInfo(f2) : null;
    return i ? { units: i.units, segments: i.segments } : null;
  }
  // characters as the frame's counter counts them (the whole message, the short link at its sent length) for the message; plain length for other parts
  function unitsOf(fields, field, value) { var l = field === 'text' ? smsLen(fields, field, value) : null; return l ? l.units : str(value).length; }
  function joinWords(a) { return a.length < 2 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function lengthMetric(fields, field, value) {
    if (field !== 'text') return null;
    var l = smsLen(fields, field, value);
    return l ? { type: 'metric', label: 'Length now', value: l.units + ' characters', note: plural(l.segments, 'segment') } : null;
  }
  function followUps(reply) { return { type: 'options', options: reply.map(function (r) { return { label: r, reply: r }; }) }; }

  function ensureArr(x) { return Array.isArray(x) ? x : []; }
  function buildEdit(ctx, field, after, extra) {
    var before = str(T.getPath(ctx.fields, field));
    return { key: field, label: labelOfField(field), part: ctx.part || 'text', field: field, before: before, after: after, value: after };
  }

  function registerSkills() {
    if (!A || !A.skill) return;
    function inSms(ctx) { return !!(ctx && ctx.builder === 'sms' && isObj(ctx.fields)); }
    var CH = function () { return MC.channels; };
    A.skill('copy', {
      id: 'sms-shorten', label: 'Make this text shorter',
      match: function (t, ctx) { return inSms(ctx) && /\b(shorter|shorten|trim|tighten|cut|condense|concise|fewer|briefer|less words|one segment|too long)\b/i.test(t) ? 0.97 : 0; },
      run: function (w, ctx) {
        if (!inSms(ctx)) return { kind: 'question', text: 'Open a text message in the builder and ask for it there.' };
        var field = fieldOfPart(ctx.part), current = str(T.getPath(ctx.fields, field)), base = str(ctx.base) || current, prev = ctx.prev || {};
        var level = prev.kind === 'shorten' && prev.field === field ? Math.min(3, (prev.level || 1) + 1) : 1;
        var protect = ensureArr(prev.protect).slice(), r = T.shortenSms(current, { level: level, protect: protect, sender: ctx.fields.sender });
        if (level > 1) { var again = T.shortenSms(base, { level: level, protect: protect, sender: ctx.fields.sender }); if (again.text.length < r.text.length || r.text === current) r = again; }
        var intent = { kind: 'shorten', field: field, level: level, protect: protect };
        if (r.text === base || !r.text || r.text === current && base === current) {
          return { kind: 'answer', text: 'It is already about as short as it can be without losing the offer or the link. I would leave it.', steps: ['Read the ' + labelOfField(field).toLowerCase() + ': ' + unitsOf(ctx.fields, field, current) + ' characters', 'Found nothing to cut that is safe to cut'], intent: intent, parts: [followUps(['Warmer'])] };
        }
        var kept = joinWords(bitsOf(r.text).slice(0, 3)), u0 = unitsOf(ctx.fields, field, current), u1 = unitsOf(ctx.fields, field, r.text);
        return { kind: 'draft', text: 'The ' + labelOfField(field).toLowerCase() + ' goes from ' + u0 + ' to ' + u1 + ' characters' + (kept ? '. It still says ' + kept + '.' : '.'),
          steps: ['Read the ' + labelOfField(field).toLowerCase() + ': ' + u0 + ' characters'].concat(r.steps, ['Kept ' + (kept || 'the meaning')]), intent: intent,
          parts: [{ type: 'diff', items: [buildEdit(ctx, field, r.text)] }, lengthMetric(ctx.fields, field, r.text), followUps(['Shorter still', 'Keep the price'])].filter(Boolean) };
      },
      claude: true
    });
    A.skill('copy', {
      id: 'sms-keep', label: 'Keep something in the text',
      match: function (t, ctx) { return inSms(ctx) && /\b(keep|don.?t (?:lose|drop|cut|remove)|leave in|put back|restore|bring back)\b.*\b(price|offer|discount|deal|link|name|date|day|%|\d)/i.test(t) ? 0.98 : 0; },
      run: function (w, ctx) {
        var field = fieldOfPart(ctx.part), current = str(T.getPath(ctx.fields, field)), base = str(ctx.base) || current, tx = ctx.text;
        var wLink = /\blink\b/i.test(tx), wName = /\bname\b/i.test(tx), wDate = /\b(date|day)\b/i.test(tx), wPrice = /price|offer|discount|deal|%|\d/i.test(tx) || !(wLink || wName || wDate), isPrice = wPrice;
        var what = [null, wLink ? 'link' : wName ? 'name' : 'date'];
        var want = bitsOf(current).filter(function (b) { return (wPrice && /[$%]/.test(b)) || (wLink && b === '{link}') || (wName && /first_name/.test(b)) || (wDate && !/[$%{]/.test(b)); });
        var prev = ctx.prev || {}, intent = { kind: 'shorten', field: field, level: prev.level || 1, protect: ensureArr(prev.protect).concat(want) };
        if (!want.length) return { kind: 'answer', text: 'I could not find a ' + (isPrice ? 'price or offer' : what[1]) + ' in the ' + labelOfField(field).toLowerCase() + ' to keep.', steps: ['Read the ' + labelOfField(field).toLowerCase()], intent: prev.kind ? prev : intent };
        var missing = want.filter(function (b) { return !hasBit(base, b); });
        if (!missing.length) return { kind: 'answer', text: joinWords(want) + (want.length > 1 ? ' are' : ' is') + ' still in. Nothing to put back.', steps: ['Checked the suggestion against your message', 'Every ' + (isPrice ? 'price and offer' : what[1]) + ' is still there'], intent: intent, parts: [followUps(['Shorter still'])] };
        var r = T.shortenSms(current, { level: Math.max(1, prev.level || 1), protect: intent.protect, sender: ctx.fields.sender });
        return { kind: 'draft', text: 'Put ' + joinWords(missing) + ' back. The ' + labelOfField(field).toLowerCase() + ' is now ' + unitsOf(ctx.fields, field, r.text) + ' characters.', steps: ['Found ' + missing.join(', ') + ' missing from the suggestion'].concat(r.steps, ['Checked ' + want.join(', ') + ' survive']), intent: intent,
          parts: [{ type: 'diff', items: [buildEdit(ctx, field, r.text)] }, lengthMetric(ctx.fields, field, r.text), followUps(['Shorter still'])].filter(Boolean) };
      },
      claude: true
    });
    A.skill('copy', {
      id: 'sms-tone', label: 'Change the tone of the text',
      match: function (t, ctx) { return inSms(ctx) && /\b(warm|warmer|friendly|friendlier|personal|plain|plainer|calm|calmer|less pushy|no exclamation|exclamation)\b/i.test(t) ? 0.9 : 0; },
      run: function (w, ctx) {
        var field = fieldOfPart(ctx.part), current = str(T.getPath(ctx.fields, field)), t = low(ctx.text), steps = ['Read the ' + labelOfField(field).toLowerCase() + ': ' + unitsOf(ctx.fields, field, current) + ' characters'], out = current;
        if (/warm|friendl|personal/.test(t)) {
          if (/\{first_name/.test(out)) steps.push('A first-name greeting is already there');
          else { out = out.replace(/^([^:\n]{4,40}:\s)/, '$1Hi {first_name|there}, '); if (out === current) out = 'Hi {first_name|there}, ' + current; out = out.replace(/, ([A-Z])/, function (m, c) { return ', ' + c.toLowerCase(); }); steps.push('Added a greeting with the first name and “there” when we do not know it'); }
        }
        if (/plain|calm|pushy|exclamation/.test(t)) {
          var n = out.replace(/!+/g, '.').replace(/\b([A-Z]{4,})\b/g, function (m) { return /^(STOP|HELP|YES|FREE)$/.test(m) ? m : m.charAt(0) + m.slice(1).toLowerCase(); });
          if (n !== out) { steps.push('Took out exclamation marks and shouting'); out = n; }
        }
        if (out === current) return { kind: 'answer', text: 'That already reads the way you asked. Connect Claude if you want a fuller rewrite.', steps: steps, intent: { kind: 'tone', field: field } };
        return { kind: 'draft', text: 'A ' + (/warm|friendl|personal/.test(t) ? 'warmer' : 'plainer') + ' ' + labelOfField(field).toLowerCase() + ', same offer.', steps: steps, intent: { kind: 'tone', field: field },
          parts: [{ type: 'diff', items: [buildEdit(ctx, field, out)] }, lengthMetric(ctx.fields, field, out), followUps(['Shorter'])].filter(Boolean) };
      },
      claude: true
    });
    A.skill('copy', {
      id: 'sms-draft', label: 'Draft the text from a few words',
      match: function (t, ctx) { return inSms(ctx) && t.length > 18 && /\b(sale|off|%|\$|launch|back in stock|new|welcome|cart|restock|offer|discount|ends?|weekend|free shipping)\b/i.test(t) && !/\b(shorter|shorten|trim|keep|warm|plain)\b/i.test(t) ? 0.6 : 0; },
      run: function (w, ctx) {
        var d = null, q = '';
        try { d = CH().draftFromBrief(w, 'sms', ctx.text); q = (CH().lastQuestion && (CH().lastQuestion.text || CH().lastQuestion)) || ''; } catch (e) { d = null; }
        if (!d) return { kind: 'question', text: typeof q === 'string' && q ? q : 'Say what the message is about and the offer, if there is one.', steps: ['Read your request'], parts: [] };
        var labels = { text: 'Message', optOut: 'Opt-out line', sender: 'Sender', link: 'Link address' }, items = [];
        Object.keys(d.fields || {}).forEach(function (k) {
          if (JSON.stringify(d.fields[k]) === JSON.stringify(ctx.fields[k])) return;
          if (typeof d.fields[k] === 'string' || typeof d.fields[k] === 'boolean') items.push({ key: k, label: labels[k] || k, part: k === 'link' ? 'link' : (k === 'text' || k === 'optOut' || k === 'sender' ? k : 'text'), field: k, before: T.show(ctx.fields[k]), after: T.show(d.fields[k]), value: d.fields[k] });
        });
        if (!items.length) return { kind: 'answer', text: 'That is already what the message says.', steps: ['Compared your request with the message'] };
        return { kind: 'draft', text: 'A draft from your words: ' + plural(items.length, 'change') + '. Nothing changes until you keep it.', steps: ['Read your request', 'Wrote the message in the brand voice', 'Checked the length and the opt-out line'],
          parts: [{ type: 'diff', items: items }, lengthMetric(ctx.fields, 'text', str(d.fields.text)), followUps(['Shorter', 'Warmer'])].filter(Boolean) };
      },
      claude: true
    });
  }

  /* ======================= the reply: route to a skill (the existing routing) ======================= */
  var EXAMPLES_HOME = ['Why did revenue move this week?', 'Plan a gift guide for Dec 20', 'Find people likely to buy boots'];
  // reply(world, thread, text, ctx) -> {roleId, skillId, intent, result}
  T.reply = function (world, th, text, ctx) {
    ctx = ctx || {};
    var builderCtx = assign({}, ctx);
    if (ctx.builder) delete builderCtx.object;   // the open design is not an ask-object: keep the older skills (shorten, rewrite) out of this routing
    if (ctx.builder && isObj(ctx.fields)) {
      var field = fieldOfPart(ctx.part), cur = str(T.getPath(ctx.fields, field));
      builderCtx.base = baseFor(th, field, cur); builderCtx.prev = lastIntent(th) || {};
    }
    var rt = A.route(world, text, assign({}, builderCtx, { roleId: ctx.roleId || undefined }));
    if (!rt.best) {
      var ex = ctx.builder ? ['Shorter', 'Warmer', 'A weekend sale on jackets, 20% off, ends Sunday'] : EXAMPLES_HOME;
      return { roleId: ctx.builder ? 'copy' : 'lead', skillId: null, intent: null,
        result: T.clean({ text: ctx.builder ? 'I can shorten it, make it warmer or plainer, or draft it from a few words. Which?' : 'I can answer from here. Try one of these.', steps: ['Read your request'], parts: [{ type: 'options', options: ex.map(function (e) { return { label: e, reply: e }; }) }] }) };
    }
    var s = rt.best.skill, raw;
    try { raw = s.run(world, assign({}, builderCtx, { text: text })); } catch (e) { report(e); raw = { kind: 'answer', text: 'I could not work that out.' }; }
    var shaped = isObj(raw) && Array.isArray(raw.parts) ? { text: raw.text, steps: raw.steps, parts: raw.parts } : T.fromAskResult(raw);
    var out = T.clean(shaped);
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
  var OUTCOMES = ['kept', 'dropped', 'applied', 'undone', 'picked', 'dismissed'];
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
        setThread(world, assign({}, th, { turns: th.turns.map(function (t) { return t.id === p.turn ? assign({}, t, { brain: 'claude', text: res.text, result: res, resolved: {}, model: str(p.model).slice(0, 40) || undefined }) : t; }) }));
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
    if (C.UNDO_TABLE) {
      C.UNDO_TABLE['thread/open'] = ['setting', 'only opens the conversation'];
      C.UNDO_TABLE['thread/say'] = ['setting', 'only adds to the conversation'];
      C.UNDO_TABLE['thread/result'] = ['setting', 'only rewrites an answer'];
      C.UNDO_TABLE['thread/resolve'] = ['setting', 'only records your choice'];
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
  function liveEnd(id) { if (live[id]) { delete live[id]; emit(); } }
  T.workingOn = function (w, objectKey) {
    return Object.keys(live).map(function (id) { var th = T.get(w, id); return th && th.objectKey === objectKey ? assign({ threadId: id, field: fieldOfPart(th.part) }, live[id]) : null; }).filter(Boolean);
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
    var ctx = assign({}, info.ctx || {}, extra || {}, { route: info.route, object: info.object, part: info.part, builder: info.builder, fields: info.fields, label: info.label });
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
  var SAY_SCHEMA = { type: 'object', additionalProperties: false, required: ['say'], properties: { say: { type: 'string' } } };
  function numbersIn(s) { return (str(s).match(/\d[\d,]*(?:\.\d+)?/g) || []).map(function (x) { return x.replace(/,/g, ''); }); }
  function tokensIn(s) { return str(s).match(/\{[^}]+\}/g) || []; }
  // The builder answer is accepted only when it stays on the page: known fields, tokens and numbers from the message, no banned words, a real change.
  function shapeBuilder(w, data, ctx, text, th) {
    if (!isObj(data) || !Array.isArray(data.edits) || !str(data.say)) return null;
    var items = [], known = {};
    var allText = JSON.stringify(ctx.fields || {}) + ' ' + text + ' ' + (str(ctx.base || ''));
    numbersIn(allText).forEach(function (n) { known[n] = 1; });
    var banned = MC.brand && MC.brand.banned ? MC.brand.banned(w) : [];
    for (var i = 0; i < data.edits.length && items.length < 4; i++) {
      var e = data.edits[i], f = str(e.field), after = str(e.after).replace(/\s+$/, '');
      if (!/^(text|optOut|sender|keyword\.line|keyword\.answer|follow\.\d\.text)$/.test(f) || typeof T.getPath(ctx.fields, f) !== 'string') return null;
      var before = str(T.getPath(ctx.fields, f));
      if (!after || after === before || after.length > 640) continue;
      if (!numbersIn(after).every(function (n) { return known[n]; })) return null;
      if (tokensIn(before).some(function (tk) { return after.indexOf(tk) < 0; }) && !/\b(remove|without|drop|no) (the )?(link|name)\b/i.test(text)) return null;
      var lw = ' ' + low(after).replace(/[^a-z0-9' ]+/g, ' ') + ' ';
      for (var b = 0; b < banned.length; b++) { var bw = low(banned[b]).replace(/[^a-z0-9' ]+/g, ' ').trim(); if (bw && lw.indexOf(' ' + bw + ' ') >= 0) return null; }
      items.push({ key: f, label: labelOfField(f), part: ctx.part || 'text', field: f, before: before, after: after, value: after });
    }
    var say = cap(data.say.trim(), 300);
    if (/\d/.test(say) && !numbersIn(say).every(function (n) { return known[n]; })) { say = items.length ? 'Here is the change. Nothing is kept until you say so.' : say.replace(/\d[\d,.]*/g, ''); }
    var parts = [];
    if (items.length) { parts.push({ type: 'diff', items: items }); var mm = lengthMetric(ctx.fields, items[0].field, items[0].after); if (mm) parts.push(mm); }
    var fu = (Array.isArray(data.followups) ? data.followups : []).map(function (x) { return cap(str(x).trim(), 60); }).filter(Boolean).slice(0, 3);
    if (fu.length) parts.push(followUps(fu));
    void th;
    return T.clean({ text: say, steps: ['Read the ' + labelOfField(items[0] ? items[0].field : fieldOfPart(ctx.part)).toLowerCase(), 'Wrote the change', 'Checked it against your brand rules and your numbers'], parts: parts });
  }
  // claudeTurn: Haiku for builder turns. Never rejects; on any failure the rules answer already in the log stays.
  T.claudeTurn = function (threadId, turnId, text, ctx, info) {
    var w = world(), th = T.get(w, threadId), turn = th && th.turns.filter(function (x) { return x.id === turnId; })[0];
    if (!turn || !MC.ai || !MC.ai.context || !MC.ai.context.forTask) return Promise.resolve({ ok: true, threadId: threadId, turnId: turnId, brain: 'rules' });
    var builder = !!ctx.builder, field = builder ? fieldOfPart(ctx.part) : null, role = T.shortRole(turn.roleId);
    liveStart(threadId, { turnId: turnId, roleId: turn.roleId, part: ctx.part || '', field: field, text: text, steps: [] });
    liveStep(threadId, builder ? 'Reading your ' + labelOfField(field).toLowerCase() : 'Reading your question');
    var built, base = builder ? baseFor(th, field, str(T.getPath(ctx.fields, field))) : '';
    try {
      var prevTurns = th.turns.slice(-7, -2).map(function (t) { return { by: t.by, value: t.text }; });
      var extra = builder ? { message: { before: str(T.getPath(ctx.fields, field)), body: base, fields: ctx.fields }, conversation: prevTurns } : { conversation: prevTurns, rulesAnswer: { body: turn.text } };
      var ins = builder
        ? 'You are ' + role + ' on a marketing team, editing a text message in the builder the marketer has open. They said: "' + text + '". The part they are looking at is the ' + labelOfField(field).toLowerCase() + ' (field "' + field + '"). Current value: "' + str(T.getPath(ctx.fields, field)) + '"' + (base !== str(T.getPath(ctx.fields, field)) ? '. Your last suggestion, not yet kept: "' + base + '"' : '') + '. ' +
          'Return the new value of that field in edits (field and after), or edits empty if no change is right. Keep every {token}, the offer, prices and dates unless they ask otherwise. Do not invent numbers, claims or prices. Follow the brand voice and banned words. One short plain sentence in say. followups: up to three short things they might say next.'
        : 'You are ' + role + '. The marketer said: "' + text + '". Answer in two plain sentences using only numbers from the snapshot. The rules answer was: ' + turn.text;
      built = MC.ai.context.forTask(w, ins, extra, text);
    } catch (e) { report(e); liveEnd(threadId); return Promise.resolve({ ok: true, threadId: threadId, turnId: turnId, brain: 'rules' }); }
    var model = info && info.model ? info.model : (MC.ai.MODEL || 'claude-haiku-5-5');
    liveStep(threadId, builder ? 'Writing the change' : 'Writing the answer');
    return Promise.resolve(MC.ai.call({ system: built.system, user: built.user, schema: builder ? BUILDER_SCHEMA : SAY_SCHEMA, kind: 'task', name: 'thread:' + (builder ? 'builder' : 'say'), model: model, maxTokens: 900, timeoutMs: 30000 })).then(function (r) {
      liveStep(threadId, 'Checking it against your brand rules and your numbers');
      var w2 = world(), th2 = T.get(w2, threadId), t2 = th2 && th2.turns.filter(function (x) { return x.id === turnId; })[0], out = null;
      if (r && r.ok && t2 && t2.brain === 'rules') {
        try {
          if (builder) out = shapeBuilder(w2, r.data, assign({}, ctx, { base: base }), text, th2);
          else if (isObj(r.data) && str(r.data.say) && A && A._guard && A._guard(w2, { text: r.data.say }, built.ground, t2.roleId)) out = T.clean({ text: r.data.say, steps: t2.result.steps, parts: t2.result.parts });
        } catch (e) { report(e); out = null; }
      }
      if (!out) { if (MC.ai.noteFallback) MC.ai.noteFallback(); liveEnd(threadId); return { ok: true, threadId: threadId, turnId: turnId, brain: 'rules' }; }
      if (builder && !out.parts.some(function (p) { return p.type === 'diff'; }) && t2.result.parts.some(function (p) { return p.type === 'diff'; }) && !str(r.data && r.data.say).length) out = t2.result;
      var rr = dispatch({ type: 'thread/result', payload: { id: threadId, turn: turnId, brain: 'claude', result: out, model: model } });
      if (MC.ai.noteRun) MC.ai.noteRun('task');
      liveEnd(threadId);
      return { ok: true, threadId: threadId, turnId: turnId, brain: rr && rr.ok ? 'claude' : 'rules' };
    }, function () { liveEnd(threadId); return { ok: true, threadId: threadId, turnId: turnId, brain: 'rules' }; });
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
