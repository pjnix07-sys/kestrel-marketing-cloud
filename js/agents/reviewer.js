/* Marketing Cloud - Brand & Compliance Reviewer (Agents v2, lane A3). The first pair of eyes on everything that is about to go out:
   every message waiting in the review queue, every landing page that is not live yet or changed since it went live, and every picture whose
   licence has run out while messages still use it. It checks brand voice and preferred words, claims and their sources, expired claims,
   required disclaimers, the unsubscribe line and alt text, contrast (the device preview check and the studio lint when they are loaded) and
   image rights. For each item it records one verdict (gate/verdict, logged, in the replay digest):
     pass        nothing to say
     sent-back   something must change and an agent wrote it: it goes back to that agent with the reasons (a logged hand-off)
     finding     something is worth a look and a person wrote it: the finding is shown on the item in the queue
   It never blocks a person. A person can approve over a finding; the reason is recorded (gate/override).
   It also gates agents' own proposals before they reach you (MC.gates rules; the routing runs in the runtime), so it proposes nothing itself. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var ID = 'reviewer';
  var MAX_PER_RUN = 6;
  var PREVIEW_RULES = { unsubscribe: 1, stop: 1, 'alt-missing': 1, 'contrast-light': 1, 'contrast-dark': 1 };
  var G = MC.gates = MC.gates || {};

  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function isAgent(by) { return /^agent:/.test(str(by)); }
  function report(e) { if (window.console && console.error) console.error(e); }
  function uniq(list) {   // one line per rule and quoted word (\u201ccheap\u201d in the subject, the push and the headline is one finding)
    var seen = {}, out = [];
    list.forEach(function (r) { var q = /\u201c([^\u201d]+)\u201d/.exec(r.text), k = r.rule + '|' + (q ? q[1].toLowerCase() : r.text); if (!seen[k]) { seen[k] = 1; out.push(r); } });
    return out;
  }

  /* ---------------- reviewing one thing (pure) ---------------- */
  // -> { kind, id, ver, name, route, author, reasons: [{ rule, level, text }], verdict, to } for a queue item, or null when it no longer exists.
  G.reviewItem = function (world, kind, id) {
    if (kind === 'message') return reviewMessage(world, id);
    if (kind === 'block') return reviewBlock(world, id);
    if (kind === 'page') return reviewPage(world, id);
    if (kind === 'asset') return reviewAsset(world, id);
    return null;
  };
  function finish(item) {
    item.reasons = uniq(item.reasons).slice(0, 8);
    var fails = item.reasons.filter(function (r) { return r.level === 'fail'; }).length;
    if (!item.reasons.length) item.verdict = 'pass';
    else if (fails && isAgent(item.author)) { item.verdict = 'sent-back'; item.to = item.author.slice(6); }
    else item.verdict = 'finding';
    return item;
  }
  function reviewMessage(world, id) {
    var K = MC.content, m = K && K.message(world, id);
    if (!m) return null;
    var reasons = [], seenText = {};
    (MC.CH && MC.CH.ALL ? MC.CH.ALL : ['email', 'sms', 'push', 'social', 'web']).forEach(function (ch) {
      var r;
      try { r = K.render(world, id, ch); } catch (e) { return; }
      if (!r || r.error || !r.fields) return;
      var any = sortedKeys(r.fields).some(function (k) { return str(r.fields[k]).trim(); });
      if (!any) return;
      var sig = JSON.stringify(r.fields);
      if (seenText[sig]) return;
      seenText[sig] = 1;
      G.reviewCopy(world, { channel: ch, fields: r.fields, offer: r.offer, productId: r.productId, tone: r.tone }).forEach(function (x) { reasons.push(x); });
      if (ch === 'email' && MC.preview && MC.preview.model && MC.preview.check) {
        try {
          var res = MC.preview.check(MC.preview.model(world, { messageId: id, channel: 'email' }), { devices: ['desktop'] });
          res.issues.forEach(function (x) { if (x.severity === 'fix' && PREVIEW_RULES[x.id]) reasons.push({ rule: x.id, level: x.id === 'unsubscribe' ? 'fail' : 'note', text: x.title + '. ' + x.detail }); });
        } catch (e2) { report(e2); }
      }
    });
    if (MC.history && MC.history.legalFlags) MC.history.legalFlags(world, 'message', m).forEach(function (f) { reasons.push({ rule: 'legal', level: 'note', text: f.text }); });
    return finish({ kind: 'message', id: id, ver: m.ver, name: m.name, route: '/content/' + id, author: m.author, reasons: reasons });
  }
  function reviewBlock(world, id) {
    var K = MC.content, b = K && K.block && K.block(world, id);
    if (!b) return null;
    var bits = typeof b.value === 'string' ? [b.value] : (b.value && typeof b.value === 'object' ? sortedKeys(b.value).map(function (k) { return str(b.value[k]); }) : []);
    var text = bits.join(' ').trim(), reasons = [];
    if (text) G.reviewCopy(world, { channel: 'email', fields: { subject: text.slice(0, 120), body: text }, kind: 'block', claim: b.kind === 'claim' }).forEach(function (x) { reasons.push(x); });
    return finish({ kind: 'block', id: id, ver: b.ver, name: text.slice(0, 48) || id, route: '/content/' + id, author: b.author, reasons: reasons });
  }
  function reviewPage(world, id) {
    var L = MC.landing, pg = L && L.page(world, id);
    if (!pg) return null;
    var bits = [];
    (pg.blocks || []).forEach(function (b) { bits.push(JSON.stringify(b).replace(/"(href|src|type|code)":"[^"]*",?/g, '').replace(/[{}\[\]"]|:|,/g, ' ')); });
    var all = bits.join(' ').replace(/\s+/g, ' ').trim(), reasons = [];
    var hero = (pg.blocks || []).filter(function (b) { return b.type === 'hero'; })[0];
    if (all) G.reviewCopy(world, { channel: 'email', fields: { subject: str(hero && hero.headline).slice(0, 120) || pg.title, body: all }, kind: 'page' }).forEach(function (x) { reasons.push(x); });
    if (pg.messageId && MC.content) {
      var m = MC.content.message(world, pg.messageId);
      if (m && m.review !== 'approved') reasons.push({ rule: 'message-review', level: 'note', text: 'The message this page belongs to (“' + m.name + '”) is not approved yet.' });
    }
    return finish({ kind: 'page', id: id, ver: pg.ver, name: pg.title, route: '/landing', author: pg.author, reasons: reasons });
  }
  function reviewAsset(world, id) {
    var A = MC.assets, rec = A && A.get && A.get(world, id);
    if (!rec) return null;
    var flags = A.flags(world, rec), reasons = flags.map(function (f) { return { rule: f.id, level: f.level === 'fail' ? 'fail' : 'note', text: f.text }; });
    var sig = MC.util.fnv1a(flags.map(function (f) { return f.id + f.text; }).join('|')) >>> 0;
    var item = finish({ kind: 'asset', id: id, ver: sig, name: rec.name || id, route: '/content', author: 'user', reasons: reasons });
    return item;
  }

  /* ---------------- observe / decide ---------------- */
  function observe(world, ctx) {
    var items = [], todo = [], have = G.slice(world).verdicts;
    function want(kind, id, ver) { if (have[G.key(kind, id, ver)]) return false; todo.push({ kind: kind, id: id }); return true; }
    if (MC.history && MC.history.reviewQueue) {
      MC.history.reviewQueue(world).forEach(function (q) { if (q.kind === 'message') want('message', q.id, q.ver); else if (q.kind === 'block') want('block', q.id, q.ver); });
    }
    if (MC.landing && MC.landing.pages) {
      MC.landing.pages(world).forEach(function (pg) { if (!MC.landing.isPublished(pg) || MC.landing.changedSincePublish(pg)) want('page', pg.id, pg.ver); });
    }
    if (MC.assets && MC.assets.attention) {
      MC.assets.attention(world).forEach(function (x) {
        var used = MC.assets.messagesUsing(world, x.asset.id).length;
        if (used && x.flags.some(function (f) { return f.level === 'fail'; })) {
          var it = reviewAsset(world, x.asset.id);
          if (it && want('asset', it.id, it.ver)) { /* queued below with the rest */ }
        }
      });
    }
    todo.sort(function (a, b) { return (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
    todo.slice(0, MAX_PER_RUN).forEach(function (t) { var it = G.reviewItem(world, t.kind, t.id); if (it) items.push(it); });
    return { tick: ctx.tick, items: items, waiting: todo.length };
  }

  function decide(obs, ctx) {
    var records = [], insights = [], rows = [], back = 0, find = 0, ok = 0;
    obs.items.forEach(function (it) {
      records.push({ type: 'gate/verdict', payload: { kind: it.kind, id: it.id, ver: it.ver, name: it.name, verdict: it.verdict, reasons: it.reasons, to: it.to || null, route: it.route } });
      var res = it.verdict === 'pass' ? 'Passed' : (it.verdict === 'sent-back' ? 'Sent back to ' + G.name(it.to) : 'Finding for you');
      rows.push({ item: it.name, kind: it.kind, result: res + (it.reasons[0] ? ': ' + it.reasons[0].text.slice(0, 90) : '') });
      if (it.verdict === 'pass') ok++;
      else {
        if (it.verdict === 'sent-back') back++; else find++;
        insights.push({ key: 'review|' + it.kind + '|' + it.id + '|' + it.ver, kind: 'review', severity: it.reasons.some(function (r) { return r.level === 'fail'; }) ? 'warn' : 'info',
          title: it.verdict === 'sent-back' ? '“' + it.name + '” went back to ' + G.name(it.to) : 'Worth a look before it goes out: “' + it.name + '”',
          body: it.reasons.slice(0, 3).map(function (r) { return r.text; }).join(' '), entity: it.kind === 'message' ? { kind: 'message', id: it.id } : undefined });
      }
    });
    var trace = [{ step: 'observe', text: obs.items.length ? 'Looked at ' + obs.items.length + (obs.items.length === 1 ? ' item' : ' items') + (obs.waiting > obs.items.length ? ' (' + (obs.waiting - obs.items.length) + ' more next run)' : '') + ' waiting for a first review.' : 'Nothing is waiting for a first review.', rows: rows }];
    if (obs.items.length) trace.push({ step: 'decide', text: ok + ' passed, ' + back + ' sent back, ' + find + ' for you.' });
    return { proposals: [], insights: insights.slice(0, 3), trace: trace, records: records };
  }

  /* ---------------- standing duties and on-request skills (A1 and A4 own the registries) ---------------- */
  function duty(role, def) {
    if (MC.team && typeof MC.team.duty === 'function') MC.team.duty(role, def);
    else { var q = MC._pendingDuties = MC._pendingDuties || []; q.push({ roleId: role, def: def, id: def.id, label: def.label, check: def.check }); }
  }
  function skill(role, def) {
    if (MC.ask && typeof MC.ask.skill === 'function') MC.ask.skill(role, def);
    else { var q = MC._pendingSkills = MC._pendingSkills || []; q.push({ roleId: role, def: def, id: def.id, label: def.label, match: def.match, run: def.run }); }
  }
  duty('reviewer', { id: 'review-queue', label: 'First review of everything going out', check: function (world) {
    var q = MC.history && MC.history.reviewQueue ? MC.history.reviewQueue(world) : [];
    if (!q.length) return { state: 'ok', sentence: 'Nothing is waiting for review.', route: '/approvals' };
    var open = q.filter(function (x) { var v = G.forItem(world, x.kind, x.id); return v && v.verdict !== 'pass' && !v.override; }).length;
    var unseen = q.filter(function (x) { return !G.forItem(world, x.kind, x.id); }).length;
    if (open) return { state: 'needs you', sentence: open + (open === 1 ? ' item has' : ' items have') + ' a finding. Open the queue to approve, ask for changes or approve with a reason.', route: '/approvals' };
    if (unseen) return { state: 'watch', sentence: unseen + (unseen === 1 ? ' item is' : ' items are') + ' waiting for my first look.', route: '/approvals' };
    return { state: 'ok', sentence: 'Everything in the queue has passed my check (' + q.length + ').', route: '/approvals' };
  } });
  duty('reviewer', { id: 'claims-and-rights', label: 'Claims that expire and image rights', check: function (world) {
    var exp = MC.brand && MC.brand.expiring ? MC.brand.expiring(world) : [];
    var imgs = MC.assets && MC.assets.attention ? MC.assets.attention(world).filter(function (x) { return x.flags.some(function (f) { return f.id === 'expiry'; }); }) : [];
    var expired = exp.filter(function (x) { return x.st.state === 'expired'; }).length;
    if (!exp.length && !imgs.length) return { state: 'ok', sentence: 'No approved claim or image licence is about to run out.', route: '/brand' };
    var parts = [];
    if (exp.length) parts.push(exp.length + (exp.length === 1 ? ' claim ' : ' claims ') + (expired ? 'expired or expiring' : 'expiring soon'));
    if (imgs.length) parts.push(imgs.length + (imgs.length === 1 ? ' image licence' : ' image licences') + ' running out');
    return { state: expired || imgs.some(function (x) { return x.flags.some(function (f) { return f.level === 'fail'; }); }) ? 'needs you' : 'watch', sentence: parts.join(' and ') + '.', route: '/brand' };
  } });

  skill('reviewer', { id: 'check-before-send', label: 'Check this before I send it',
    match: function (t) { t = str(t); return /\b(check|review|compliance|compliant|on brand|ok to send|safe to send)\b/i.test(t) ? 0.8 : (/\b(claim|disclaimer|unsubscribe|legal)\b/i.test(t) ? 0.4 : 0); },
    run: function (world, ctx) {
      ctx = ctx || {};
      var o = ctx.object || {}, kind = o.kind || (ctx.pageId ? 'page' : 'message'), id = o.id || ctx.messageId || ctx.pageId || ctx.id;
      if (!id) {
        var q = MC.history && MC.history.reviewQueue ? MC.history.reviewQueue(world)[0] : null;
        if (!q) return { kind: 'question', text: 'Which message or page should I check? Open it, or pick one from the review queue.' };
        kind = q.kind; id = q.id;
      }
      var it = G.reviewItem(world, kind, id);
      if (!it) return { kind: 'question', text: 'I could not find that item. Which message or page do you mean?' };
      var text = it.verdict === 'pass' ? '“' + it.name + '” passes: brand voice, claims, wording and accessibility all check out.'
        : '“' + it.name + '” has ' + it.reasons.length + (it.reasons.length === 1 ? ' thing' : ' things') + ' to look at: ' + it.reasons.slice(0, 3).map(function (r) { return r.text; }).join(' ');
      return { kind: 'answer', text: text, evidence: [{ label: it.name, route: it.route }] };
    } });

  MC.runtime.register({
    id: ID, name: 'Brand & Compliance Reviewer', short: 'Checks everything before it goes out: brand voice, claims, wording, unsubscribe, accessibility and image rights.', icon: 'shield', order: 10,
    cadence: { 'default': 6, min: 1, max: 48, phase: 3 },
    autonomy: { 'default': 'autopilot', allowed: ['off', 'suggest', 'autopilot'] },
    autopilotMaxRisk: 'low',
    params: {},
    emits: [],
    guardrails: [],
    notifyDefault: 'changes',
    observe: observe,
    decide: decide
  });
})();
