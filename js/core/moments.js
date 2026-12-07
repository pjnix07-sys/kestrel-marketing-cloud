/* Marketing Cloud - MC.moments: agents speak up at the right moment, and never more than you allow (G2, L0 prototype).
   A MOMENT is something you just did (opened Home, saved a design). The moment bus turns it into one short agent turn in the companion thread for
   where you are, saying WHY NOW. Two kinds:
     - free moments (the Home brief, a pre-publish check): they are asked for by the act itself, so they do not use the budget;
     - nudges (uninvited): at most MC.moments.config.max per session (default 3, "balanced"); the next one is refused with reason 'budget'.
   Each moment fires at most once per trigger (its dedupe key). The budget lives in memory for the page session, not in the world: what an
   agent said is a logged thread/say (so replay is exact); how many times it may interrupt you this session is not world state.
   API: MC.moments.fire(id, info, args) -> {ok, shown, reason?, threadId?, turnId?}; nudge(spec); budget(); reset(); subscribe(fn) (fn gets the last moment).
   Wired now: 'home-open' (the brief) and 'save' (a one-line review when the builder's checks find something, with the fix as a diff component). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var M = MC.moments = MC.moments || {};
  var T = function () { return MC.threads; };
  function world() { return MC.store.getState(); }
  function report(e) { if (window.console && console.error) console.error(e); }
  function cap(s, n) { s = typeof s === 'string' ? s : ''; return s.length > n ? s.slice(0, n - 1) + '…' : s; }

  M.config = { max: 3 };
  var used = 0, fired = {}, subs = [], last = null;
  M.budget = function () { return { max: M.config.max, used: used, left: Math.max(0, M.config.max - used) }; };
  M.setMax = function (n) { M.config.max = Math.max(0, Math.min(10, n | 0)); };
  M.reset = function () { used = 0; fired = {}; last = null; };
  M.last = function () { return last; };
  M.subscribe = function (f) { subs.push(f); return function () { subs = subs.filter(function (x) { return x !== f; }); }; };
  function announce(m) { last = m; subs.slice().forEach(function (f) { try { f(m); } catch (e) { report(e); } }); }

  // speak(spec) -> {ok, shown, reason?}. spec: {id, dedupe?, info (thread context), roleId, result, why, uninvited?: true (default) | false}
  function speak(spec) {
    var uninvited = spec.uninvited !== false, dk = (spec.dedupe || spec.id) + '@' + T().key(spec.info);
    if (fired[dk]) return { ok: true, shown: false, reason: 'already' };
    if (uninvited && used >= M.config.max) return { ok: true, shown: false, reason: 'budget' };
    var r = T().speak(spec.info, spec.roleId, T().clean(spec.result), { id: spec.id, why: spec.why, uninvited: uninvited });
    if (!r.ok) return { ok: false, shown: false, reason: r.error || 'failed' };
    fired[dk] = true;
    if (uninvited) used++;
    announce({ id: spec.id, threadId: r.threadId, turnId: r.turnId, uninvited: uninvited, at: Date.now() });
    return { ok: true, shown: true, threadId: r.threadId, turnId: r.turnId };
  }
  // nudge(spec): an uninvited, budgeted moment. The caller says why now.
  M.nudge = function (spec) { return speak(Object.assign({}, spec, { uninvited: true })); };

  /* ---- the moments ---- */
  var defs = {};
  M.define = function (id, fn) { defs[id] = fn; };
  M.fire = function (id, info, args) {
    var f = defs[id];
    if (!f) return { ok: false, shown: false, reason: 'unknown' };
    try { return f(info, args || {}) || { ok: true, shown: false, reason: 'nothing' }; } catch (e) { report(e); return { ok: false, shown: false, reason: 'error' }; }
  };

  // Opening Home: the daily brief. Free (you opened the app). Once per session.
  M.define('home-open', function (info) {
    var w = world(), b = T().brief(w), res = speak({ id: 'brief', info: info, roleId: b.roleId, result: b.result, why: b.why, uninvited: false });
    if (res.shown && T().claudeOn()) T().polishBrief(res.threadId, res.turnId);
    return res;
  });

  // Saving a design: if the checks find something, say so in one line and offer the fix. Counts against the budget (you did not ask).
  // args: { doc, res (MC.channels.lint result) }. The fix is a pending diff on the open object: Keep or Drop, nothing is saved by it.
  M.define('save', function (info, args) {
    var CH = MC.channels, res = args.res, doc = args.doc;
    if (!CH || !res || !doc || !res.issues || !res.issues.length) return { ok: true, shown: false, reason: 'clean' };
    var rank = { error: 0, warn: 1, info: 2 }, fixable = res.issues.filter(function (i) { return i.fix && i.severity !== 'info'; });
    fixable.sort(function (a, b) { return (rank[a.severity] - rank[b.severity]) || (a.id < b.id ? -1 : 1); });
    var top = fixable[0];
    if (!top) return { ok: true, shown: false, reason: 'nothing to fix' };
    var after = null;
    try { after = CH.applyFix(doc, top); } catch (e) { report(e); return { ok: true, shown: false, reason: 'no fix' }; }
    var items = [], bf = doc.fields || {}, af = (after && after.fields) || {}, show = T().show;
    Object.keys(af).sort().forEach(function (k) {
      if (JSON.stringify(af[k]) === JSON.stringify(bf[k]) || /^(link)$/.test(k) && typeof af[k] !== 'string') return;
      items.push({ key: k, label: ((args.labels || {})[k]) || k.replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, function (c) { return c.toUpperCase(); }), part: args.partOf ? args.partOf(k) : undefined, field: k, before: show(bf[k]), after: show(af[k]), value: af[k] });
    });
    if (!items.length) return { ok: true, shown: false, reason: 'no change' };
    var more = fixable.length - 1, serious = top.severity === 'error';
    var text = cap(top.title + '. ' + (top.detail || ''), 200);
    return speak({ id: 'save-review', dedupe: 'save:' + fixable.map(function (i) { return i.id; }).join('+'), info: info, roleId: 'reviewer',
      why: serious ? 'You just saved, and this check would stop it going out.' : 'You just saved, and this is worth fixing before it goes out.',
      result: { text: text, steps: ['Ran the checks on what you saved', 'Found ' + (more > 0 ? (more + 1) + ' things to fix; this one first' : 'one thing to fix'), 'Wrote the fix'], parts: [{ type: 'diff', items: items }] } });
  });
})();
