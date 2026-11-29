/* Marketing Cloud - MC.journey: the journey step model shared by the engine, the editor and agent diffs.
   A journey is a list of steps linked by id. Step types:
     entry, send, wait, waitUntil, decide, split, branch, update, exit
   Pure functions on plain data (steps are never mutated); no DOM, no world access. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var J = MC.journey = MC.journey || {};

  var CHANNEL = { email: 'email', sms: 'SMS', push: 'push message', social: 'social ad', web: 'web ad' };
  var CHANNEL_CAP = { email: 'Email', sms: 'SMS', push: 'Push', social: 'Social ads', web: 'Web ads' };
  J.TYPES = [
    { type: 'send', label: 'Send a message', hint: 'Email, SMS or push.' },
    { type: 'wait', label: 'Wait', hint: 'Pause for a set time.' },
    { type: 'waitUntil', label: 'Wait until', hint: 'Until they do something, or a time of day, with a longest wait.' },
    { type: 'decide', label: 'Decide', hint: 'Yes or no on one rule.' },
    { type: 'branch', label: 'Multi-way branch', hint: 'The first rule that fits decides the path.' },
    { type: 'split', label: 'Random split', hint: 'Send people down different paths by percent.' },
    { type: 'update', label: 'Update profile', hint: 'Add or remove a tag.' },
    { type: 'exit', label: 'Exit', hint: 'People leave the journey here.' }
  ];
  J.EVENTS = { order: 'places an order', open: 'opens a message', click: 'clicks a message' };
  J.EVENT_DID = { order: 'ordered', open: 'opened a message', click: 'clicked a message' };
  J.RULES = [
    { kind: 'opened', label: 'Opened the last message' },
    { kind: 'clicked', label: 'Clicked the last message' },
    { kind: 'purchased', label: 'Ordered since entering' },
    { kind: 'did', label: 'Did something since entering' },
    { kind: 'consent', label: 'Can be messaged on a channel' },
    { kind: 'propensityAbove', label: 'Likely to buy' },
    { kind: 'hasTag', label: 'Has a tag' },
    { kind: 'bestChannelIs', label: 'Best channel is' }
  ];
  var STEP_TYPES = J.TYPES.map(function (x) { return x.type; }).concat(['entry']);
  J.STEP_TYPES = STEP_TYPES;
  J.TAG_RE = /^[a-z0-9][a-z0-9-]{0,23}$/;
  J.MAX_WAIT_H = 720;

  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }
  function isObj(x) { return x && typeof x === 'object' && !Array.isArray(x); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  J.clone = clone;
  function byId(steps) { var m = {}; (steps || []).forEach(function (s) { m[s.id] = s; }); return m; }
  J.byId = byId;

  /* ---------------- words ---------------- */
  function dur(h) {
    if (!(h > 0)) return '0 hours';
    if (h % 24 === 0) { var d = h / 24; return d + (d === 1 ? ' day' : ' days'); }
    return h + (h === 1 ? ' hour' : ' hours');
  }
  J.duration = dur;
  function hourWord(hr) { var x = ((hr % 24) + 24) % 24; return (x % 12 === 0 ? 12 : x % 12) + (x < 12 ? ' am' : ' pm'); }
  J.hourWord = hourWord;
  function ruleText(r) {
    r = r || {};
    if (r.kind === 'opened') return 'opened the last message';
    if (r.kind === 'clicked') return 'clicked the last message';
    if (r.kind === 'purchased') return 'ordered since entering';
    if (r.kind === 'did') return (J.EVENT_DID[r.event] || 'did something') + ' since entering';
    if (r.kind === 'consent') return 'can be messaged by ' + (CHANNEL[r.value] || 'that channel');
    if (r.kind === 'propensityAbove') return 'is at least ' + Math.round((r.value <= 1 ? r.value * 100 : r.value) || 0) + '% likely to buy';
    if (r.kind === 'hasTag') return 'has the tag “' + (r.tag || '') + '”';
    if (r.kind === 'bestChannelIs') return 'prefers ' + (CHANNEL[r.value] || 'a channel');
    if (r.kind === 'bestChannel') return 'best channel';
    return 'matches the rule';
  }
  J.ruleText = ruleText;

  // A short plain name for a step, used in the editor, the diagram and agent diffs.
  J.title = function (s) {
    if (!s) return 'a step';
    if (s.label) return s.label;
    return J.describe(s);
  };
  // What a step does, in a few lowercase words ("a 2-day wait", "an SMS").
  J.describe = function (s) {
    if (!s) return 'a step';
    switch (s.type) {
      case 'entry': return 'the start';
      case 'send': return CHANNEL[s.channel] === 'email' ? 'an email' : (s.channel === 'sms' ? 'an SMS' : 'a ' + (CHANNEL[s.channel] || 'message'));
      case 'wait': return 'a ' + dur(s.waitH).replace(/ (day|days|hour|hours)$/, function (m, u) { return '-' + (u === 'days' ? 'day' : u === 'hours' ? 'hour' : u); }) + ' wait';
      case 'waitUntil': {
        var u = s.until || {};
        return u.kind === 'hour' ? 'a wait until ' + hourWord(u.hour) : 'a wait until they ' + (J.EVENTS[u.event] || 'act');
      }
      case 'decide': return 'a decision on whether they ' + ruleText(s.rule);
      case 'branch': return 'a ' + ((s.cases || []).length + 1) + '-way branch';
      case 'split': return 'a ' + (s.split || []).map(function (b) { return b.pct; }).join('/') + ' split';
      case 'update': return s.op === 'untag' ? 'removing the tag “' + (s.tag || '') + '”' : 'tagging “' + (s.tag || '') + '”';
      case 'exit': return 'the exit';
      default: return 'a step';
    }
  };
  // Short noun for a type, for the kicker above a step title.
  J.kicker = function (s) {
    if (s.type === 'send') return 'Send · ' + (CHANNEL_CAP[s.channel] || s.channel || '');
    if (s.type === 'wait') return 'Wait · ' + dur(s.waitH).replace(' days', ' d').replace(' day', ' d').replace(' hours', 'h').replace(' hour', 'h');
    if (s.type === 'waitUntil') return 'Wait until';
    if (s.type === 'decide') return 'Decide';
    if (s.type === 'branch') return 'Branch';
    if (s.type === 'split') return 'Random split';
    if (s.type === 'update') return 'Update profile';
    if (s.type === 'entry') return 'Entry';
    if (s.type === 'exit') return 'Exit';
    return s.type || 'Step';
  };

  /* ---------------- edges ---------------- */
  // Every outgoing link of a step as { key, label, to }. Keys are stable handles for setEdge().
  J.edges = function (s) {
    var out = [];
    if (!s) return out;
    function add(key, label, to) { out.push({ key: key, label: label, to: to === undefined ? null : to }); }
    if (s.type === 'decide') {
      if (s.rule && s.rule.kind === 'bestChannel') {
        ['email', 'sms', 'push'].forEach(function (ch) { add('br:' + ch, CHANNEL_CAP[ch], s.branches && s.branches[ch]); });
        add('no', 'Otherwise', s.no);
      } else { add('yes', 'Yes', s.yes); add('no', 'No', s.no); }
    } else if (s.type === 'split') {
      (s.split || []).forEach(function (b, i) { add('sp:' + i, (b.label || 'Path ' + (i + 1)) + ' · ' + b.pct + '%', b.next); });
    } else if (s.type === 'branch') {
      (s.cases || []).forEach(function (c, i) { add('cs:' + i, c.label || ('If they ' + ruleText(c.rule)), c.next); });
      add('else', 'Otherwise', s.else);
    } else if (s.type === 'waitUntil') {
      add('next', 'Happened', s.next);
      add('timeout', 'Timed out', s.timeout === undefined ? s.next : s.timeout);
    } else if (s.type !== 'exit') {
      add('next', null, s.next);
    }
    return out;
  };
  // The edges as drawn: only linked ones, and a timeout that follows the same path is not drawn twice.
  J.drawEdges = function (s) {
    var es = J.edges(s).filter(function (e) { return e.to; });
    if (s && s.type === 'waitUntil' && (s.timeout === undefined || s.timeout === s.next)) es = es.filter(function (e) { return e.key !== 'timeout'; });
    return es;
  };
  J.refs = function (s) { return J.edges(s).map(function (e) { return e.to; }).filter(Boolean); };
  J.setEdge = function (s, key, to) {
    var n = clone(s), v = to === '' ? undefined : to, m;
    function put(o, k) { if (v === undefined) delete o[k]; else o[k] = v; }
    if ((m = /^br:(\w+)$/.exec(key))) { n.branches = n.branches || {}; put(n.branches, m[1]); if (!Object.keys(n.branches).length) delete n.branches; }
    else if ((m = /^sp:(\d+)$/.exec(key))) put(n.split[+m[1]], 'next');
    else if ((m = /^cs:(\d+)$/.exec(key))) put(n.cases[+m[1]], 'next');
    else if (key === 'else') put(n, 'else');
    else if (key === 'timeout' && v === undefined) delete n.timeout;
    else put(n, key);
    return n;
  };
  J.mapRefs = function (s, fn) {
    var n = s;
    J.edges(s).forEach(function (e) { if (e.to) { var t = fn(e.to); if (t !== e.to) n = J.setEdge(n, e.key, t); } });
    return n;
  };
  // Steps pointing at `id`: [{ step, key }].
  J.preds = function (steps, id) {
    var out = [];
    steps.forEach(function (s) { J.edges(s).forEach(function (e) { if (e.to === id) out.push({ step: s, key: e.key }); }); });
    return out;
  };

  /* ---------------- building ---------------- */
  J.nextId = function (steps) {
    var used = byId(steps), n = steps.length + 1;
    while (used['s' + n]) n++;
    return 's' + n;
  };
  // A new step of `type`, wired to `next`. Defaults are safe and visible in the editor.
  J.newStep = function (type, id, next, opts) {
    opts = opts || {};
    var s = { id: id, type: type };
    if (type === 'send') { s.label = 'Send ' + (opts.channel === 'sms' ? 'SMS' : (opts.channel || 'email')); s.channel = opts.channel || 'email'; s.next = next; }
    else if (type === 'wait') { s.label = 'Wait 2 days'; s.waitH = 48; s.next = next; }
    else if (type === 'waitUntil') { s.label = 'Wait until they order'; s.until = { kind: 'event', event: 'order' }; s.maxH = 72; s.next = next; }
    else if (type === 'decide') { s.label = 'Opened?'; s.rule = { kind: 'opened' }; s.yes = next; s.no = next; }
    else if (type === 'branch') { s.label = 'Branch'; s.cases = [{ id: 'c1', label: 'Ordered', rule: { kind: 'purchased' }, next: next }]; s.else = next; }
    else if (type === 'split') { s.label = 'Split 50/50'; s.split = [{ id: 'a', label: 'Path A', pct: 50, next: next }, { id: 'b', label: 'Path B', pct: 50, next: next }]; }
    else if (type === 'update') { s.label = 'Tag people'; s.op = 'tag'; s.tag = opts.tag || 'journey-touched'; s.next = next; }
    else if (type === 'exit') { s.label = 'Exit'; }
    return s;
  };
  function indexOfId(steps, id) { for (var i = 0; i < steps.length; i++) if (steps[i].id === id) return i; return -1; }
  // Puts `step` on the edge (fromId, key): the old target becomes the new step's way on.
  J.insertOn = function (steps, fromId, key, step) {
    var src = byId(steps)[fromId];
    if (!src) return steps.concat([step]);
    var edge = J.edges(src).filter(function (e) { return e.key === key; })[0], old = edge ? edge.to : null;
    var ns = clone(step);
    if (old) {
      J.edges(ns).forEach(function (e) { if (!e.to) ns = J.setEdge(ns, e.key, old); });
      if (ns.type === 'waitUntil' && ns.timeout === undefined) ns.timeout = old;
    }
    var out = steps.map(function (s) { return s.id === fromId ? J.setEdge(s, key, ns.id) : s; });
    out.splice(indexOfId(out, fromId) + 1, 0, ns);
    return out;
  };
  // Removes a step; anything pointing at it points where it went on (its first link, else the first exit).
  J.removeStep = function (steps, id) {
    var s = byId(steps)[id];
    if (!s || s.type === 'entry') return steps;
    var onward = J.refs(s).filter(function (x) { return x !== id; })[0];
    if (!onward) { var ex = steps.filter(function (x) { return x.type === 'exit' && x.id !== id; })[0]; onward = ex ? ex.id : undefined; }
    return steps.filter(function (x) { return x.id !== id; }).map(function (x) {
      return J.mapRefs(x, function (t) { return t === id ? (onward === undefined ? '' : onward) : t; });
    });
  };
  // Swap a step with the one after it on a straight stretch: pred -> X -> Y -> Z becomes pred -> Y -> X -> Z.
  J.canMoveLater = function (steps, id) {
    var m = byId(steps), x = m[id], y = x && x.next && m[x.next];
    return !!(x && x.type !== 'entry' && x.type !== 'waitUntil' && y && y.type !== 'exit' && y.next && y.next !== id && y.type !== 'waitUntil' && y.type !== 'entry');
  };
  J.moveLater = function (steps, id) {
    if (!J.canMoveLater(steps, id)) return steps;
    var m = byId(steps), x = m[id], yId = x.next, y = m[yId], zId = y.next;
    return steps.map(function (s) {
      if (s.id === id) return J.setEdge(s, 'next', zId);
      if (s.id === yId) return J.setEdge(s, 'next', id);
      return J.mapRefs(s, function (t) { return t === id ? yId : t; });
    });
  };
  J.prevOf = function (steps, id) {
    var ps = J.preds(steps, id).filter(function (p) { return p.key === 'next' && p.step.id !== id; });
    return ps.length === 1 && J.preds(steps, id).length === 1 ? ps[0].step : null;
  };
  J.canMoveEarlier = function (steps, id) { var p = J.prevOf(steps, id); return !!(p && J.canMoveLater(steps, p.id)); };
  J.moveEarlier = function (steps, id) { var p = J.prevOf(steps, id); return p ? J.moveLater(steps, p.id) : steps; };

  /* ---------------- validation ---------------- */
  function ruleErr(r, where) {
    if (!isObj(r)) return where + ' needs a rule.';
    var k = r.kind;
    if (['opened', 'clicked', 'purchased', 'did', 'consent', 'propensityAbove', 'hasTag', 'bestChannelIs', 'bestChannel'].indexOf(k) < 0) return where + ' has an unknown rule.';
    if (k === 'did' && !J.EVENTS[r.event]) return where + ' needs something they did (order, open or click).';
    if (k === 'consent' && ['email', 'sms', 'push'].indexOf(r.value) < 0) return where + ' needs a channel.';
    if (k === 'bestChannelIs' && ['email', 'sms', 'push'].indexOf(r.value) < 0) return where + ' needs a channel.';
    if (k === 'hasTag' && !J.TAG_RE.test(String(r.tag || ''))) return where + ' needs a tag name (letters, numbers, dashes).';
    return null;
  }
  // Hard errors that make a journey unsaveable (no world needed).
  J.structuralError = function (steps) {
    var i, j, s;
    for (i = 0; i < steps.length; i++) {
      s = steps[i];
      var nm = s.label || s.id;
      if (s.type === 'waitUntil') {
        var u = s.until;
        if (!isObj(u) || (u.kind === 'event' && !J.EVENTS[u.event]) || (u.kind === 'hour' && !(isInt(u.hour) && u.hour >= 0 && u.hour <= 23)) || (u.kind !== 'event' && u.kind !== 'hour')) return 'Wait-until step ' + s.id + ' needs an event or a time of day.';
        if (!(isInt(s.maxH) && s.maxH >= 1 && s.maxH <= J.MAX_WAIT_H)) return 'Wait-until step ' + s.id + ' needs a longest wait of 1 to 720 hours.';
      } else if (s.type === 'decide') {
        if (!s.rule) return 'Decision ' + s.id + ' needs a rule.';
        if (s.rule.kind !== 'bestChannel') { var re = ruleErr(s.rule, 'Decision ' + nm); if (re) return re; }
      } else if (s.type === 'split') {
        if (!Array.isArray(s.split) || s.split.length < 2 || s.split.length > 5) return 'A split needs 2 to 5 paths (' + nm + ').';
        var tot = 0, ids = {};
        for (j = 0; j < s.split.length; j++) {
          var b = s.split[j];
          if (!b || typeof b.id !== 'string' || !b.id || ids[b.id]) return 'Split paths need unique ids (' + nm + ').';
          ids[b.id] = true;
          if (!(isInt(b.pct) && b.pct >= 1 && b.pct <= 99)) return 'Each path of ' + nm + ' needs a whole percent between 1 and 99.';
          tot += b.pct;
        }
        if (tot !== 100) return 'The paths of ' + nm + ' add up to ' + tot + '%, not 100%.';
      } else if (s.type === 'branch') {
        if (!Array.isArray(s.cases) || !s.cases.length || s.cases.length > 6) return 'A branch needs 1 to 6 rules (' + nm + ').';
        var cids = {};
        for (j = 0; j < s.cases.length; j++) {
          var c = s.cases[j];
          if (!c || typeof c.id !== 'string' || !c.id || cids[c.id]) return 'Branch rules need unique ids (' + nm + ').';
          cids[c.id] = true;
          var ce = ruleErr(c.rule, 'Rule ' + (j + 1) + ' of ' + nm); if (ce) return ce;
        }
      } else if (s.type === 'send') {
        if (s.onCap !== undefined && ['wait', 'skip', 'drop'].indexOf(s.onCap) < 0) return 'Send step ' + nm + ' needs to wait, skip or leave when a person is at a cap.';   // Phase 7 N5
      } else if (s.type === 'update') {
        if (s.op !== 'tag' && s.op !== 'untag') return 'Update step ' + s.id + ' needs to add or remove a tag.';
        if (!J.TAG_RE.test(String(s.tag || ''))) return 'Update step ' + s.id + ' needs a tag name (letters, numbers, dashes).';
      }
    }
    // A loop with no wait in it would spin through the same steps without time passing.
    var m = byId(steps), state = {}, bad = null;
    function dfs(id, path) {
      var n = m[id];
      if (!n || n.type === 'wait' || n.type === 'waitUntil' || bad) return;
      if (state[id] === 1) { bad = id; return; }
      if (state[id] === 2) return;
      state[id] = 1;
      J.refs(n).forEach(function (t) { dfs(t); });
      state[id] = 2;
    }
    steps.forEach(function (s) { dfs(s.id); });
    if (bad) return 'The journey loops back to ' + ((m[bad] && m[bad].label) || bad) + ' with no wait in the loop. Add a wait.';
    return null;
  };

  // Everything the editor shows before you save: { errors: [{id,text}], warnings: [{id,text}] }.
  // ctx.hasContent(channel) says whether a message exists to send on that channel.
  J.validate = function (steps, ctx) {
    ctx = ctx || {};
    var errors = [], warnings = [], m = byId(steps);
    var se = null;
    try { se = J.structuralError(steps); } catch (e) { se = 'The journey is not valid.'; }
    if (se) errors.push({ id: null, text: se });
    var entry = steps.filter(function (s) { return s.type === 'entry'; })[0];
    var seen = {};
    if (entry) {
      var q = [entry.id]; seen[entry.id] = true;
      while (q.length) { var cur = m[q.shift()]; J.refs(cur).forEach(function (t) { if (m[t] && !seen[t]) { seen[t] = true; q.push(t); } }); }
    }
    steps.forEach(function (s) {
      var nm = J.title(s);
      if (entry && !seen[s.id]) warnings.push({ id: s.id, text: '“' + nm + '” can’t be reached from the start, so nobody gets there.' });
      if (s.type !== 'exit') {
        J.edges(s).forEach(function (e) {
          if (!e.to && !(s.type === 'waitUntil' && e.key === 'timeout') && !(s.type === 'decide' && s.rule && s.rule.kind === 'bestChannel' && e.key !== 'no')) warnings.push({ id: s.id, text: '“' + nm + '”' + (e.label ? ' (' + e.label.toLowerCase() + ')' : '') + ' goes nowhere, so people leave there.' });
        });
      }
      if (s.type === 'send' && ctx.hasContent && !ctx.hasContent(s.channel)) warnings.push({ id: s.id, text: '“' + nm + '” has no ' + (CHANNEL[s.channel] || 'message') + ' to send yet. People skip it until one is ready.' });
      if (s.type === 'send' && ctx.channels && ctx.channels.indexOf(s.channel) < 0) warnings.push({ id: s.id, text: '“' + nm + '” uses ' + (CHANNEL[s.channel] || s.channel) + ', which this campaign doesn’t send on. People skip it.' });
    });
    if (!steps.some(function (s) { return s.type === 'exit' && seen[s.id]; })) warnings.push({ id: null, text: 'No exit step can be reached. People stay in the journey until it ends.' });
    return { errors: errors, warnings: warnings };
  };

  /* ---------------- diff ---------------- */
  function sameJson(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  // Readable lines for what changed between two step lists (old -> new). Each line: { op: 'add'|'remove'|'change', id, text }.
  J.diff = function (oldSteps, newSteps, opts) {
    opts = opts || {};
    var A = byId(oldSteps), B = byId(newSteps), out = [];
    function nameIn(map, id) { return id && map[id] ? ('the ' + (map[id].label ? '“' + map[id].label + '”' : J.describe(map[id]).replace(/^an? /, '')) + ' step') : 'the end'; }
    function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
    newSteps.forEach(function (s) {
      if (A[s.id]) return;
      var succ = J.refs(s)[0], p = J.preds(newSteps, s.id)[0];
      var where = succ && B[succ] && B[succ].type !== 'exit' ? ' before ' + nameIn(B, succ) : (p ? ' after ' + nameIn(B, p.step.id) : '');
      out.push({ op: 'add', id: s.id, text: 'Adds ' + J.describe(s) + where });
    });
    oldSteps.forEach(function (s) {
      if (!B[s.id]) out.push({ op: 'remove', id: s.id, text: 'Removes ' + (s.label ? '“' + s.label + '”' : J.describe(s)) });
    });
    oldSteps.forEach(function (o) {
      var n = B[o.id];
      if (!n) return;
      var nm = o.label ? '“' + o.label + '”' : J.describe(o), bits = [];
      if (o.channel !== n.channel) bits.push('channel ' + (CHANNEL[o.channel] || o.channel) + ' to ' + (CHANNEL[n.channel] || n.channel));
      if (o.waitH !== n.waitH) bits.push('wait ' + dur(o.waitH) + ' to ' + dur(n.waitH));
      if (n.type === 'send' && (o.onCap || 'wait') !== (n.onCap || 'wait')) bits.push('if a person is capped: ' + J.ON_CAP_WORD[n.onCap || 'wait']);   // Phase 7 N5
      if (!sameJson(o.until, n.until)) bits.push('wait for ' + J.describe(n).replace(/^a wait until /, ''));
      if (o.maxH !== n.maxH && n.type === 'waitUntil') bits.push('longest wait ' + dur(o.maxH) + ' to ' + dur(n.maxH));
      if (!sameJson(o.rule, n.rule)) bits.push('rule now ' + ruleText(n.rule));
      if (o.op !== n.op || o.tag !== n.tag) bits.push('now ' + J.describe(n));
      if (n.type === 'split' && !sameJson((o.split || []).map(function (b) { return [b.id, b.pct]; }), (n.split || []).map(function (b) { return [b.id, b.pct]; }))) bits.push('split now ' + (n.split || []).map(function (b) { return b.pct; }).join('/'));
      if (n.type === 'branch' && !sameJson((o.cases || []).map(function (c) { return [c.id, c.rule]; }), (n.cases || []).map(function (c) { return [c.id, c.rule]; }))) bits.push('rules changed');
      if (bits.length) out.push({ op: 'change', id: o.id, text: 'Changes ' + nm + ': ' + bits.join('; ') });
      else {
        var eo = J.edges(o), en = J.edges(n), moved = [];
        en.forEach(function (e) {
          var was = eo.filter(function (x) { return x.key === e.key; })[0];
          if (was && was.to !== e.to && !(e.to && !A[e.to]) && !(was.to && !B[was.to])) moved.push((e.label || 'next') + ' goes to ' + nameIn(B, e.to));   // links to or from added/removed steps are already said
        });
        if (moved.length) out.push({ op: 'change', id: o.id, text: 'Re-routes ' + nm + ': ' + moved.join('; ') });
        if (o.label !== n.label && !moved.length) out.push({ op: 'change', id: o.id, text: 'Renames ' + nm + ' to “' + (n.label || '') + '”', minor: true });
      }
    });
    if (opts.exitBefore !== undefined && !!opts.exitBefore !== !!opts.exitAfter) out.push({ op: 'change', id: null, text: opts.exitAfter ? 'People now leave the journey when they order' : 'People no longer leave the journey when they order' });
    return out.map(function (l) { return { op: l.op, id: l.id, text: cap(l.text) }; });
  };

  // People currently inside the steps a change touches: { steps: [id], people: n } (stats = journeyStats rows by step id).
  J.affected = function (lines, stats) {
    var ids = {}, n = 0;
    (lines || []).forEach(function (l) { if (l.id && stats && stats[l.id] && !ids[l.id]) { ids[l.id] = true; n += stats[l.id].inStep || 0; } });
    return { steps: Object.keys(ids), people: n };
  };
  /* ================= Phase 7 (lane N5): what to do when capped, the publish guard, and people mid-flow ================= */
  J.ON_CAP_WORD = { wait: 'wait until the cap clears', skip: 'skip the message and carry on', drop: 'skip the message and leave' };

  // The publish guard: what would go wrong if this journey went live as it is. Each finding is { id, rule, severity: 'block'|'warn', stepId, text, fix }.
  // ctx (all optional, supplied by the caller from the world): hasUnsubscribe(channel) -> true|false|null (null = unknown),
  //   audienceCount (number), overlaps [{ id, name, people }] (live programs that share people with this one), hasContent(channel), channels.
  // Rules, each with a failing and a passing fixture in tools/lifecycle-test.js:
  //   unsubscribe   an email step whose message has no unsubscribe link (block)
  //   emptyBranch   a decision, branch or split path that leads nowhere (block)
  //   noTimeout     a wait-until with no timeout path: people who time out would be treated as if the event happened (warn)
  //   noExit        no exit can be reached (block) or a step nobody can reach (warn)
  //   zeroAudience  nobody is in the audience (block)
  //   overlap       the same people are in another live program (warn)
  J.guard = function (steps, ctx) {
    ctx = ctx || {};
    var out = [], m = byId(steps || []);
    function add(rule, severity, stepId, text, fix) { out.push({ id: rule + (stepId ? ':' + stepId : ''), rule: rule, severity: severity, stepId: stepId || null, text: text, fix: fix || null }); }
    var entry = (steps || []).filter(function (s) { return s.type === 'entry'; })[0], seen = {};
    if (entry) {
      var q = [entry.id]; seen[entry.id] = true;
      while (q.length) { var cur = m[q.shift()]; J.refs(cur).forEach(function (t) { if (m[t] && !seen[t]) { seen[t] = true; q.push(t); } }); }
    }
    (steps || []).forEach(function (s) {
      var nm = J.title(s);
      if (entry && !seen[s.id]) return;   // unreachable steps are reported once, below
      if (s.type === 'send' && s.channel === 'email' && ctx.hasUnsubscribe && ctx.hasUnsubscribe('email') === false) {
        add('unsubscribe', 'block', s.id, '“' + nm + '” sends an email with no unsubscribe link. Marketing email without one is blocked by mailbox providers and breaks consent law.', 'Add the unsubscribe and preferences links to the footer.');
      }
      if (s.type === 'decide' && !(s.rule && s.rule.kind === 'bestChannel')) {
        if (!s.yes || !s.no) add('emptyBranch', 'block', s.id, '“' + nm + '” has a ' + (!s.yes ? 'Yes' : 'No') + ' path that leads nowhere.', 'Link the empty path to a step or to the exit.');
      } else if (s.type === 'branch') {
        var open = (s.cases || []).filter(function (c) { return !c.next; }).length;
        if (open) add('emptyBranch', 'block', s.id, '“' + nm + '” has ' + open + ' rule' + (open === 1 ? '' : 's') + ' that lead nowhere.', 'Link each rule to a step or to the exit.');
      } else if (s.type === 'split') {
        var openS = (s.split || []).filter(function (b) { return !b.next; }).length;
        if (openS) add('emptyBranch', 'block', s.id, '“' + nm + '” has ' + openS + ' path' + (openS === 1 ? '' : 's') + ' that lead nowhere.', 'Link each path to a step or to the exit.');
      }
      if (s.type === 'waitUntil' && (s.timeout === undefined || s.timeout === null || s.timeout === '')) {
        add('noTimeout', 'warn', s.id, '“' + nm + '” has no path for people who time out, so they are treated as if it happened.', 'Choose where people go after the longest wait (' + dur(s.maxH || 0) + ').');
      }
    });
    if (entry) {
      var noExit = !(steps || []).some(function (s) { return s.type === 'exit' && seen[s.id]; });
      if (noExit) add('noExit', 'block', null, 'No exit can be reached, so people stay in the journey until it is stopped.', 'Link the last step to an exit.');
      (steps || []).forEach(function (s) { if (!seen[s.id]) add('noExit', 'warn', s.id, '“' + J.title(s) + '” can’t be reached from the start, so nobody gets there.', 'Link a step to it, or remove it.'); });
    }
    if (typeof ctx.audienceCount === 'number' && ctx.audienceCount === 0) add('zeroAudience', 'block', null, 'Nobody is in the audience, so nobody would enter.', 'Widen the audience or pick another one.');
    (ctx.overlaps || []).forEach(function (o) {
      if (o && o.people > 0) add('overlap', 'warn', null, o.people + (o.people === 1 ? ' person is' : ' people are') + ' also in the live program “' + o.name + '”. The stronger program goes first and the other waits or skips.', 'Set priorities so the right program wins.');
    });
    var rank = { block: 0, warn: 1 };
    return out.sort(function (a, b) { return (rank[a.severity] - rank[b.severity]) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
  };
  J.guardBlocks = function (findings) { return (findings || []).filter(function (f) { return f.severity === 'block'; }); };

  // What a live edit does to the people inside right now. stats = journeyStats rows by step id ({ inStep }). Returns
  // { total, leave: [{ id, name, people }], carry: [{ id, name, people, change }], move: [{ id, name, people, to }], sentence }.
  // People on a removed step leave (or move to where the step pointed, when the editor chooses to move them); people on a changed step carry on with
  // the new settings; people on an untouched step are not affected.
  J.midFlow = function (oldSteps, newSteps, stats, opts) {
    opts = opts || {};
    var A = byId(oldSteps || []), B = byId(newSteps || []), out = { total: 0, leave: [], carry: [], move: [], sentence: '' };
    (oldSteps || []).forEach(function (o) {
      var st = stats && stats[o.id], n = st && st.inStep ? st.inStep : 0;
      if (!n || o.type === 'exit') return;
      var nx = B[o.id], name = o.label || J.describe(o);
      if (!nx) {
        var onward = J.refs(o).filter(function (t) { return B[t]; })[0];
        if (opts.moveRemoved && onward) { out.move.push({ id: o.id, name: name, people: n, to: B[onward].label || J.describe(B[onward]) }); }
        else out.leave.push({ id: o.id, name: name, people: n });
        out.total += n; return;
      }
      var changes = [];
      if (o.waitH !== nx.waitH) changes.push('a new wait of ' + dur(nx.waitH));
      if (o.channel !== nx.channel) changes.push('a different channel');
      if (JSON.stringify(o.rule) !== JSON.stringify(nx.rule) || JSON.stringify(o.until) !== JSON.stringify(nx.until) || o.maxH !== nx.maxH) changes.push('new rules');
      if ((o.onCap || 'wait') !== (nx.onCap || 'wait')) changes.push('a new cap behaviour');
      if (JSON.stringify(J.edges(o).map(function (e) { return e.to; })) !== JSON.stringify(J.edges(nx).map(function (e) { return e.to; }))) changes.push('a new route onward');
      if (changes.length) { out.carry.push({ id: o.id, name: name, people: n, change: changes.join(', ') }); out.total += n; }
    });
    function sum(list) { return list.reduce(function (a, x) { return a + x.people; }, 0); }
    var bits = [];
    if (out.leave.length) bits.push(sum(out.leave) + (sum(out.leave) === 1 ? ' person leaves' : ' people leave') + ' the journey because their step is removed');
    if (out.move.length) bits.push(sum(out.move) + (sum(out.move) === 1 ? ' person moves' : ' people move') + ' to the next step');
    if (out.carry.length) bits.push(sum(out.carry) + (sum(out.carry) === 1 ? ' person carries' : ' people carry') + ' on with the new settings');
    out.sentence = bits.length ? bits.join('; ') + '.' : 'Nobody inside the journey right now is affected.';
    return out;
  };
})();
