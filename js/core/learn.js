/* Marketing Cloud - MC.learn: visible memory (G7, docs/NEXT-AGENTIC.md). The team remembers how you like things, and says so.
   Nothing is stored about what you did: it is DERIVED, every time, from what is already logged, so replay is exact:
     - keep and drop on the changes an agent showed in a thread (thread/resolve), grouped by the kind of change (cut exclamation marks, cut filler
       words, take out emoji, or "a change to the <part>"),
     - dismissals with a reason (proposal/reject), grouped by who suggested it,
     - the brand book (words you banned) and the preferences you told a role directly (MC.prefs).
   Each becomes ONE plain statement with its evidence count: "You cut exclamation marks from my drafts (4 times); I stopped using them."
   Status: learned (derived, waiting to be used), applied (an agent already used it, or you confirmed it), off (you turned it off).
   What you can do with each (logged catalog actions; world.learn = {seq, state: {key: {off?, confirmed?, mode?, text?, tick}}}):
     learn/confirm {key}        keep using this one (also turns it back on)
     learn/forget {key}         turn it off: nothing is applied or cited any more (the evidence stays; you can turn it on again)
     learn/edit {key, text?, mode?}   change the sentence, or say "ask me first" (mode 'ask') instead of "just do it" (mode 'use')
   Used by the agents:
     MC.learn.applyTo(roleId, text|object, world?)   -> { value, applied: [{key, line}] }   rewrites with the preferences that can be applied exactly
     MC.learn.citations(roleId, world?)              -> [{key, line}]   the one-line "I applied ..." sentences for the active preferences of a role
     MC.learn.avoids(roleId, kind, world?)           -> true when you turned that kind of change down (so do not suggest it unasked)
     MC.learn.decorate(world, roleId, result)        -> result with preferences applied to its edits and ONE citation line (threads.js calls it)
   Pure functions of the world passed in; the only writes are the three logged actions above. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var L = MC.learn = MC.learn || {};
  var C = MC.catalog, assign = Object.assign;

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function str(x) { return typeof x === 'string' ? x : ''; }
  function cap(s, n) { s = str(s); return s.length > n ? MC.util.balanceQuotes(s.slice(0, n - 1) + '…') : s; }
  function world() { return MC.store && MC.store.getState ? MC.store.getState() : null; }
  function report(e) { if (window.console && console.error) console.error(e); }
  function times(n) { return n === 1 ? 'once' : n + ' times'; }

  /* ======================= the kinds of change an agent makes to your words ======================= */
  var FILLER = /\b(really|very|just|simply|actually|absolutely|totally|basically|truly|extremely|incredibly|quite|definitely|amazing|awesome|exciting)\s+/gi;
  var EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu;
  function bangs(s) { return (str(s).match(/!/g) || []).length; }
  function fillers(s) { return (str(s).match(FILLER) || []).length; }
  function emojis(s) { return (str(s).match(EMOJI) || []).length; }
  function tidy(s) { return s.replace(/\s+([.,;:?])/g, '$1').replace(/\.{2,}/g, '.').replace(/\.\s*\./g, '.').replace(/[ \t]{2,}/g, ' ').trim(); }
  // wants: the sentence when you keep that kind of change; not: when you turn it down. apply: the exact rewrite the agent can make before it shows you.
  var KINDS = {
    'exclaim-cut': { noun: 'exclamation marks', test: function (a, b) { return bangs(a) > bangs(b); }, roles: ['copy'],
      wants: 'You cut exclamation marks from my drafts', wantsDo: 'I stopped using them', not: 'You turned down my cuts to exclamation marks', notDo: 'I leave them as you wrote them',
      apply: function (s) { return bangs(s) ? tidy(s.replace(/\s*!+/g, '.')) : s; } },
    'filler-cut': { noun: 'filler words', test: function (a, b) { return fillers(a) > fillers(b); }, roles: ['copy'],
      wants: 'You cut filler words like “really” and “just” from my drafts', wantsDo: 'I write without them', not: 'You turned down my cuts to filler words', notDo: 'I leave your wording alone',
      apply: function (s) { return fillers(s) ? tidy(s.replace(FILLER, '')) : s; } },
    'emoji-cut': { noun: 'emoji', test: function (a, b) { return emojis(a) > emojis(b); }, roles: ['copy'],
      wants: 'You take emoji out of my drafts', wantsDo: 'I stopped adding them', not: 'You turned down taking emoji out', notDo: 'I leave them in',
      apply: function (s) { return emojis(s) ? tidy(s.replace(EMOJI, '')) : s; } }
  };
  L.KINDS = Object.keys(KINDS);
  // The change kinds one before/after pair shows (text kinds first; else "a change to the <part>").
  L.kindsOf = function (before, after, label) {
    var out = [];
    if (typeof before === 'string' && typeof after === 'string' && before !== after) Object.keys(KINDS).forEach(function (k) { if (KINDS[k].test(before, after)) out.push(k); });
    if (!out.length && str(label)) out.push('part:' + str(label).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30));
    return out;
  };

  /* ======================= signals: what is already logged ======================= */
  function threadSignals(w) {
    var out = [], th = (w && w.threads && Array.isArray(w.threads.items)) ? w.threads.items : [];
    th.forEach(function (t) {
      (t.turns || []).forEach(function (turn) {
        if (turn.by !== 'agent' || !turn.result) return;
        var res = turn.resolved || {};
        (turn.result.parts || []).forEach(function (p, pi) {
          if (p.type !== 'diff') return;
          (p.items || []).forEach(function (it) {
            var oc = p.apply ? res['apply:' + pi] : res[it.key];
            if (!oc) return;
            var good = oc === 'kept' || oc === 'applied', bad = oc === 'dropped' || oc === 'dismissed';
            if (!good && !bad) return;
            L.kindsOf(it.before, it.after, it.label).forEach(function (k) { out.push({ kind: k, roleId: turn.roleId || t.roleId || 'copy', ok: good, label: it.label }); });
          });
        });
      });
    });
    return out;
  }
  function usedCounts(w) {   // how many agent turns cited each preference ('learned' parts)
    var n = {}, th = (w && w.threads && Array.isArray(w.threads.items)) ? w.threads.items : [];
    th.forEach(function (t) { (t.turns || []).forEach(function (turn) { ((turn.result && turn.result.parts) || []).forEach(function (p) { if (p.type === 'learned') (p.items || []).forEach(function (x) { n[x.key] = (n[x.key] || 0) + 1; }); }); }); });
    return n;
  }
  function roleName(id) { return MC.threads && MC.threads.shortRole ? MC.threads.shortRole(id) : id; }
  function roleOfAgent(a) { try { return MC.prefs && MC.prefs.roleOf ? MC.prefs.roleOf(a) : a; } catch (e) { return a; } }

  /* ======================= the derived list ======================= */
  function stateOf(w) { return (w && w.learn && isObj(w.learn.state)) ? w.learn.state : {}; }
  function sentence(kind, n, kept, dropped, label) {
    var K = KINDS[kind], pol = kept > dropped ? 'wants' : (dropped > kept ? 'not' : 'split');
    if (K) {
      if (pol === 'wants') return K[ 'wants' ] + ' (' + times(kept) + '); ' + K.wantsDo + '.';
      if (pol === 'not') return K.not + ' (' + times(dropped) + '); ' + K.notDo + '.';
      return 'You are split on cutting ' + K.noun + ' (' + kept + ' kept, ' + dropped + ' dropped); I will offer it and ask each time.';
    }
    var what = label ? 'the ' + label.toLowerCase() : 'that part';
    if (pol === 'wants') return 'You usually keep my changes to ' + what + ' (' + kept + ' of ' + n + '); I will keep suggesting them.';
    if (pol === 'not') return 'You turned down my changes to ' + what + ' (' + dropped + ' of ' + n + '); I will not suggest them unasked.';
    return 'You are split on my changes to ' + what + ' (' + kept + ' kept, ' + dropped + ' dropped); I will ask each time.';
  }
  L.derive = function (w) {
    w = w || world();
    var tally = {}, items = [], st = stateOf(w), used = usedCounts(w);
    threadSignals(w).forEach(function (s) {
      var key = s.roleId + ':' + s.kind, t = tally[key] = tally[key] || { key: key, kind: s.kind, roleId: s.roleId, kept: 0, dropped: 0, label: s.label };
      if (s.ok) t.kept++; else t.dropped++;
    });
    Object.keys(tally).sort().forEach(function (key) {
      var t = tally[key], n = t.kept + t.dropped;
      if (n < 2) return;
      var pol = t.kept > t.dropped ? 'wants' : (t.dropped > t.kept ? 'not' : 'split'), K = KINDS[t.kind];
      var lab = t.kind.indexOf('part:') === 0 ? t.label : '';
      items.push({ key: key, source: 'edits', kind: t.kind, roleId: t.roleId, polarity: pol, kept: t.kept, dropped: t.dropped, n: n, canApply: !!K && pol === 'wants', base: sentence(t.kind, n, t.kept, t.dropped, lab), noun: K ? K.noun : (lab ? 'the ' + lab.toLowerCase() : 'that part') });
    });
    // dismissals with a reason (the catalog already rests that kind of suggestion for a day or a week; this says so in words)
    var P = w && w.proposals, dis = {};
    if (P && P.byId) Object.keys(P.byId).sort().forEach(function (id) {
      var x = P.byId[id];
      if (!x || x.status !== 'rejected' || !x.dismissReason) return;
      var r = roleOfAgent(x.agentId), k = 'dismiss:' + r + ':' + x.dismissReason, d = dis[k] = dis[k] || { key: k, roleId: r, reason: x.dismissReason, n: 0, note: '' };
      d.n++; if (x.decisionNote) d.note = x.decisionNote;
    });
    Object.keys(dis).sort().forEach(function (k) {
      var d = dis[k]; if (d.n < 2) return;
      var why = d.reason === 'wrong' ? 'as not a good idea' : (d.reason === 'not-now' ? 'as not now' : 'with a reason of your own');
      items.push({ key: k, source: 'dismissals', kind: 'dismiss', roleId: d.roleId, polarity: 'not', kept: 0, dropped: d.n, n: d.n, canApply: false,
        base: 'You turned down ' + d.n + ' suggestions from ' + roleName(d.roleId) + ' ' + why + (d.note ? ' (“' + cap(d.note, 60) + '”)' : '') + '; ' + (d.reason === 'wrong' ? 'I rest that kind for a week' : 'I rest that kind for a day') + '.', noun: 'those suggestions' });
    });
    // what you told a role directly, and the brand book
    try {
      (MC.prefs && MC.prefs.list ? MC.prefs.list(w) : []).forEach(function (x) {
        if (x.source === 'brand') items.push({ key: 'brand:banned', source: 'brand', kind: 'brand', roleId: x.roleId, polarity: 'wants', kept: 0, dropped: 0, n: Math.max(1, (w.brandBook && w.brandBook.ver) || 1), canApply: false, locked: true, base: x.text + '. Set in your brand book.', noun: 'your brand words', route: { route: 'content', focus: { tab: 'brand' } } });
        else items.push({ key: 'pref:' + x.id, source: 'told', kind: 'told', roleId: x.roleId, polarity: 'wants', kept: 0, dropped: 0, n: 1, canApply: false, prefId: x.id, base: x.text, noun: 'what you said' });
      });
    } catch (e) { report(e); }
    return items.map(function (it) {
      var s = st[it.key] || {}, off = !!s.off, mode = s.mode === 'ask' ? 'ask' : 'use';
      var applications = used[it.key] || 0, status = off ? 'off' : ((applications > 0 || s.confirmed || it.locked || it.source === 'told') ? 'applied' : 'learned');
      return assign({}, it, { text: s.text ? cap(s.text, 160) : it.base, edited: !!s.text, off: off, mode: mode, confirmed: !!s.confirmed, used: applications, status: status });
    });
  };
  // list(world, {roleId?, source?}) -> the preferences to show, most evidence first
  L.list = function (w, o) {
    o = o || {};
    return L.derive(w).filter(function (x) { return (!o.roleId || x.roleId === o.roleId) && (!o.source || x.source === o.source); })
      .sort(function (a, b) { return (b.n - a.n) || (a.key < b.key ? -1 : 1); });
  };
  L.get = function (w, key) { return L.derive(w).filter(function (x) { return x.key === key; })[0] || null; };
  function active(w, roleId) { return L.derive(w).filter(function (x) { return !x.off && (!roleId || x.roleId === roleId) && x.source === 'edits'; }); }

  /* ======================= for the agents ======================= */
  function mapStrings(v, fn, depth) {
    depth = depth || 0;
    if (typeof v === 'string') return v.length > 2000 ? v : fn(v);
    if (depth > 6 || v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(function (x) { return mapStrings(x, fn, depth + 1); });
    var o = {}; Object.keys(v).forEach(function (k) { o[k] = mapStrings(v[k], fn, depth + 1); }); return o;
  }
  L.applyTo = function (roleId, input, w) {
    w = w || world();
    var prefs = active(w, roleId).filter(function (x) { return x.canApply && x.mode !== 'ask'; }), hit = {};
    var value = mapStrings(input, function (s) {
      var cur = s;
      prefs.forEach(function (p) { var nx = KINDS[p.kind].apply(cur); if (nx !== cur) { hit[p.key] = p; cur = nx; } });
      return cur;
    });
    return { value: value, applied: Object.keys(hit).map(function (k) { return { key: k, line: L.line(hit[k]) }; }) };
  };
  // "Applied: you cut exclamation marks from my drafts (4 times)." in one line
  L.line = function (p) { return 'Applied what you taught me: ' + cap(String(p.text).replace(/[.]$/, ''), 120).replace(/^You /, 'you ').replace(/;.*$/, '') + '.'; };
  L.citations = function (roleId, w) {
    return active(w || world(), roleId).filter(function (p) { return p.canApply && p.mode !== 'ask'; }).map(function (p) { return { key: p.key, line: L.line(p) }; });
  };
  L.avoids = function (roleId, kind, w) {
    return active(w || world(), roleId).some(function (p) { return p.kind === kind && p.polarity === 'not'; });
  };
  // threads.js calls this on every agent result: apply what can be applied to the edits it proposes, or say how a preference shaped them, in ONE line.
  var HAS = { 'exclaim-cut': bangs, 'filler-cut': fillers, 'emoji-cut': emojis };
  function lineFor(p, how) {
    var noun = KINDS[p.kind].noun;
    if (how === 'applied') return L.line(p);
    if (how === 'kept') return 'Left your ' + noun + ' in, as you prefer (you turned down my cuts ' + times(p.dropped) + ').';
    return 'You are split on ' + noun + ' (' + p.kept + ' kept, ' + p.dropped + ' dropped), so I left them in. Say the word and I take them out.';
  }
  L.decorate = function (w, roleId, res) {
    if (!isObj(res) || !Array.isArray(res.parts)) return res;
    var prefs = active(w, roleId).filter(function (x) { return !!KINDS[x.kind]; });
    // what you taught a role by editing its draft (a logged pref/add with a rule that can be applied exactly): no exclamation marks
    var told = [];
    try { told = ((w && w.prefs && Array.isArray(w.prefs.items)) ? w.prefs.items : []).filter(function (x) { return x.roleId === roleId && x.rule && x.rule.kind === 'noExclaim' && !(stateOf(w)['pref:' + x.id] || {}).off; }); } catch (e0) { report(e0); told = []; }
    if (!prefs.length && !told.length) return res;
    var hit = {}, parts = res.parts.map(function (p) {
      if (p.type !== 'diff') return p;
      var items = [];
      p.items.forEach(function (it) {
        if (typeof it.after !== 'string' || typeof it.before !== 'string') { items.push(it); return; }
        var cur = it.after, val = typeof it.value === 'string' ? it.value : null;
        prefs.forEach(function (pr) {
          if (!HAS[pr.kind](cur)) return;
          if (pr.polarity === 'wants' && pr.mode !== 'ask') { var nx = KINDS[pr.kind].apply(cur); if (nx !== cur) { hit[pr.key] = { p: pr, how: 'applied' }; cur = nx; if (val !== null) val = KINDS[pr.kind].apply(val); } }
          else hit[pr.key] = { p: pr, how: pr.polarity === 'not' ? 'kept' : 'ask' };
        });
        told.forEach(function (tp) {
          if (cur.indexOf('!') < 0) return;
          var nx = tidy(cur.replace(/\s*!+/g, '.')), nv = val !== null ? tidy(val.replace(/\s*!+/g, '.')) : null;
          if (nx !== cur) { hit['pref:' + tp.id] = { line: 'Applied what you taught me: ' + cap(String(tp.text).replace(/[.]$/, ''), 120).replace(/^Never/, 'never') + '.', noun: 'exclamation marks' }; cur = nx; if (nv !== null) val = nv; }
        });
        if (cur === it.after) { items.push(it); return; }
        if (cur === it.before) return;   // the preference removed the whole change
        items.push(assign({}, it, { after: cur, value: val !== null ? val : it.value }));
      });
      return items.length ? assign({}, p, { items: items }) : null;
    }).filter(Boolean);
    var keys = Object.keys(hit);
    if (!keys.length) return res;
    parts.push({ type: 'learned', items: keys.map(function (k) { return { key: k, line: hit[k].line || lineFor(hit[k].p, hit[k].how) }; }) });
    return assign({}, res, { parts: parts, steps: (res.steps || []).concat(['Checked it against what you taught me: ' + keys.map(function (k) { return hit[k].noun || KINDS[hit[k].p.kind].noun; }).join(', ')]) });
  };
  // the part's data side (validated like every other part)
  if (MC.threads && MC.threads.parts) {
    MC.threads.parts.learned = function (p) {
      var items = (Array.isArray(p.items) ? p.items : []).slice(0, 4).map(function (x) { return { key: cap(x && x.key, 80), line: cap(x && x.line, 200) }; }).filter(function (x) { return x.key && x.line; });
      return items.length ? { type: 'learned', items: items } : null;
    };
  }

  /* ======================= logged actions ======================= */
  var MODES = ['use', 'ask'];
  function putState(w, key, patch) {
    var cur = w.learn || { seq: 0, state: {} }, st = assign({}, cur.state), prev = st[key] || {};
    st[key] = assign({}, prev, patch);
    w.learn = { seq: (cur.seq || 0) + 1, state: st };
  }
  function known(w, p) { return isObj(p) && typeof p.key === 'string' && p.key.length < 120 && L.derive(w).some(function (x) { return x.key === p.key; }); }
  function prior(w, key) { var s = stateOf(w)[key]; return s ? assign({}, s) : null; }
  function restore(key, was) { return [{ type: 'learn/restore', payload: { key: key, state: was } }]; }
  if (C && C.define) {
    C.define('learn/confirm', {
      by: ['user'], label: 'Keep using something the team learned', entity: function () { return undefined; },
      validate: function (w, p) { return known(w, p) ? null : 'That is not something the team has learned.'; },
      reduce: function (w, p, ctx) { putState(w, p.key, { off: false, confirmed: true, tick: ctx.tick }); },
      inverse: function (w, p) { return restore(p.key, prior(w, p.key)); },
      describe: function (w, p) { var x = L.get(w, p && p.key); return 'You confirmed: ' + cap(x ? x.text : (p && p.key), 80); }
    });
    C.define('learn/forget', {
      by: ['user'], label: 'Turn off something the team learned', entity: function () { return undefined; },
      validate: function (w, p) { return known(w, p) ? null : 'That is not something the team has learned.'; },
      reduce: function (w, p, ctx) { putState(w, p.key, { off: true, confirmed: false, tick: ctx.tick }); },
      inverse: function (w, p) { return restore(p.key, prior(w, p.key)); },
      describe: function (w, p) { var x = L.get(w, p && p.key); return 'You turned off: ' + cap(x ? x.text : (p && p.key), 80); }
    });
    C.define('learn/edit', {
      by: ['user'], label: 'Change something the team learned', entity: function () { return undefined; },
      validate: function (w, p) {
        if (!known(w, p)) return 'That is not something the team has learned.';
        if (p.text !== undefined && (typeof p.text !== 'string' || p.text.replace(/\s+/g, ' ').trim().length < 3 || p.text.length > 160)) return 'Say it in a short sentence (3 to 160 characters).';
        if (p.mode !== undefined && MODES.indexOf(p.mode) < 0) return 'Choose use it or ask me first.';
        if (p.text === undefined && p.mode === undefined) return 'Change the sentence or how it is used.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var patch = { tick: ctx.tick };
        if (p.text !== undefined) patch.text = p.text.replace(/\s+/g, ' ').trim();
        if (p.mode !== undefined) patch.mode = p.mode;
        putState(w, p.key, patch);
      },
      inverse: function (w, p) { return restore(p.key, prior(w, p.key)); },
      describe: function (w, p) { return 'You changed what the team learned about you'; }
    });
    C.define('learn/restore', {   // internal: the inverse of the three above
      by: ['user'], label: 'Restore what the team learned', entity: function () { return undefined; },
      validate: function (w, p) { return isObj(p) && typeof p.key === 'string' && p.key.length < 120 ? null : 'Missing key.'; },
      reduce: function (w, p) {
        var cur = w.learn || { seq: 0, state: {} }, st = assign({}, cur.state);
        if (isObj(p.state)) st[p.key] = assign({}, p.state); else delete st[p.key];
        w.learn = { seq: (cur.seq || 0) + 1, state: st };
      },
      inverse: function () { return []; },
      describe: function () { return 'Undo: what the team learned'; }
    });
    if (C.UNDO_TABLE) {
      C.UNDO_TABLE['learn/confirm'] = ['setting', 'puts the earlier choice back'];
      C.UNDO_TABLE['learn/forget'] = ['setting', 'turns it back on'];
      C.UNDO_TABLE['learn/edit'] = ['setting', 'restores the earlier sentence'];
      C.UNDO_TABLE['learn/restore'] = ['setting', 'only restores a choice'];
    }
  }

  /* ======================= doing it from the browser ======================= */
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } }
  L.confirm = function (key) { return dispatch('learn/confirm', { key: key }); };
  L.forget = function (key) { return dispatch('learn/forget', { key: key }); };
  L.edit = function (key, patch) { return dispatch('learn/edit', assign({ key: key }, patch || {})); };
  // An edit you made to words an agent wrote becomes a preference you can see (through the existing MC.prefs, so it is enforced where it can be).
  L.noteEdit = function (roleId, before, after) {
    try {
      var f = MC.prefs && MC.prefs.fromEdit ? MC.prefs.fromEdit(roleId, before, after) : null;
      if (!f) return { ok: false, reason: 'nothing to learn' };
      return dispatch('pref/add', { roleId: f.roleId, text: f.text, rule: f.rule || undefined, source: 'edited' });
    } catch (e) { report(e); return { ok: false }; }
  };
})();
