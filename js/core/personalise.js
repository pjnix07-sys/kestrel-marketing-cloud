/* Marketing Cloud - MC.personalise: merge tokens with fallbacks, and dynamic content rules (docs/GAPS-PLAN.md Phase 5, lane L).
   - Tokens: the four merge tokens the send understands ({first_name} {product} {offer} {link}); each may carry its own fallback,
     {first_name|there}, which is what a person with no value sees. The picker writes the token text; nothing new is invented.
   - Rules: "show this block to people in this audience, else the message's normal block". A rule is { id, slot, segmentId, blockId }.
     They live on the message (message.rules, set with the logged action message/setRules) and are applied per person when a
     preview is drawn as that person. Publishing still renders the normal version for everyone: a rule is shown, not sent, until a
     campaign has a variant for that audience (the panel says so).
   Pure helpers; the one action is defined at the bottom. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var Pz = MC.personalise = MC.personalise || {};
  var assign = Object.assign;

  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function K() { return MC.content; }

  /* ======================= tokens ======================= */
  Pz.TOKENS = [
    { name: 'first_name', label: 'First name', fallback: 'there', hint: 'Used in “Hi {first_name|there}”. Someone with no name on file sees the fallback.' },
    { name: 'product', label: 'Product', fallback: 'our new-season gear', hint: 'The product the message is about.' },
    { name: 'offer', label: 'Offer', fallback: '', hint: 'The offer in words, for example “15% off”. An empty fallback drops it.' },
    { name: 'link', label: 'Link', fallback: null, hint: 'The tracked link. It has no fallback.' }
  ];
  Pz.token = function (name, fallback) {
    var t = null;
    Pz.TOKENS.forEach(function (x) { if (x.name === name) t = x; });
    if (!t) return '';
    if (t.fallback === null || fallback === undefined || fallback === null) return '{' + name + '}';
    return '{' + name + '|' + str(fallback).replace(/[{}|]/g, '') + '}';
  };
  // tokensIn(text) -> [{ raw, name, fallback: string|null, known }]
  Pz.tokensIn = function (text) {
    var out = [], re = /\{([a-z_]+)(?:\|([^{}]*))?\}/g, m;
    while ((m = re.exec(str(text)))) out.push({ raw: m[0], name: m[1], fallback: m[2] === undefined ? null : m[2], known: Pz.TOKENS.some(function (x) { return x.name === m[1]; }) });
    return out;
  };
  // Tokens a person could see as blanks or defaults: known tokens that need a value and have no fallback written.
  Pz.withoutFallback = function (text) {
    return Pz.tokensIn(text).filter(function (t) { var d = Pz.TOKENS.filter(function (x) { return x.name === t.name; })[0]; return t.known && d && d.fallback !== null && t.fallback === null; });
  };
  Pz.insertAt = function (text, pos, token) {
    var s = str(text), p = Math.max(0, Math.min(s.length, pos === undefined || pos === null ? s.length : pos));
    return s.slice(0, p) + token + s.slice(p);
  };

  /* ======================= dynamic content rules ======================= */
  Pz.RULE_SLOTS = ['headline', 'body', 'offer', 'cta', 'image', 'product'];
  Pz.rulesOf = function (m) { return (m && Array.isArray(m.rules)) ? m.rules : []; };
  Pz.ruleError = function (w, r) {
    if (!isObj(r)) return 'A rule needs a slot, an audience and a block.';
    if (Pz.RULE_SLOTS.indexOf(r.slot) < 0) return 'Rules can change the headline, body, offer, button, picture or product.';
    if (!(w.segments && w.segments.byId && w.segments.byId[r.segmentId])) return 'Pick an audience that exists.';
    var b = K().block(w, r.blockId), want = K().SLOT_KIND[r.slot];
    if (!b || b.kind !== want) return 'Pick a ' + K().KIND_LABEL[want].toLowerCase() + ' block for the ' + r.slot + '.';
    if (b.retired || b.archived) return 'A retired or archived block can’t be used.';
    return null;
  };
  // Is this profile in the rule's audience? A person with no profile (the sample people) never is.
  Pz.matches = function (w, rule, idx) {
    if (typeof idx !== 'number' || idx < 0 || !MC.segments || !MC.segments.members) return false;
    var bits = MC.segments.members(w, rule.segmentId);
    return !!(bits && bits[idx]);
  };
  // slotsFor(world, message, profileIdx) -> { slots, applied: [{ rule, matched, blockId }] } (the first matching rule per slot wins)
  Pz.slotsFor = function (w, m, idx) {
    var slots = assign({}, m.slots), applied = [], done = {};
    Pz.rulesOf(m).forEach(function (r) {
      var hit = Pz.matches(w, r, idx);
      var take = hit && !done[r.slot];
      if (take) { slots[r.slot] = r.blockId; done[r.slot] = 1; }
      applied.push({ rule: r, matched: !!take, blockId: take ? r.blockId : (m.slots[r.slot] || null) });
    });
    return { slots: slots, applied: applied };
  };
  // render(world, messageId, channel, opts, person) -> MC.content.render for that person: the rules decide the blocks.
  // person: { idx? } from MC.preview.people. With no rules this is exactly MC.content.render. The result carries `rules`.
  Pz.render = function (w, messageId, channel, opts, person) {
    var m = K().message(w, messageId);
    if (!m || !Pz.rulesOf(m).length) return K().render(w, messageId, channel, opts || {});
    var idx = person && typeof person.idx === 'number' ? person.idx : -1, r = Pz.slotsFor(w, m, idx);
    var nm = assign({}, m, { slots: r.slots });
    var byId = assign({}, w.content.messages.byId); byId[m.id] = nm;
    var dw = assign({}, w, { content: assign({}, w.content, { messages: { byId: byId, order: w.content.messages.order } }) });
    var out = K().render(dw, messageId, channel, opts || {});
    out.rules = r.applied;
    return out;
  };
  // Agent suggestion: a rule from what the workspace already has. A "warmth" headline for the audience that lives in the cold,
  // when the message does not already lead with it. Deterministic; returns null when nothing fits.
  Pz.suggest = function (w, m) {
    if (!m || Pz.rulesOf(m).length) return null;
    var segs = w.segments && w.segments.order ? w.segments.order.map(function (id) { return w.segments.byId[id]; }).filter(Boolean) : [];
    var seg = segs.filter(function (s) { return /cold|winter|layer/i.test(s.name || ''); })[0];
    if (!seg) return null;
    var cur = K().block(w, m.slots.headline);
    var cand = K().blocks(w).filter(function (b) { return b.kind === 'headline' && b.tags && b.tags.angle === 'warmth' && !b.retired && !b.archived && b.id !== m.slots.headline && b.review === 'approved'; })[0];
    if (!cand || (cur && cur.tags && cur.tags.angle === 'warmth')) return null;
    return { slot: 'headline', segmentId: seg.id, blockId: cand.id, segmentName: seg.name,
      why: seg.name + ' lean toward warmth; “' + str(K().textOf(cand)).slice(0, 60) + '” has a warmth angle and is approved.' };
  };
  // People worth previewing a message's rules as: the first member of each rule's audience, plus one person outside it.
  Pz.previewPeople = function (w, m) {
    var out = [], seen = {};
    Pz.rulesOf(m).forEach(function (r) {
      var bits = MC.segments && MC.segments.members ? MC.segments.members(w, r.segmentId) : null, n = w.profiles ? w.profiles.n : 0;
      if (!bits) return;
      for (var i = 0; i < n; i++) if (bits[i] && !seen[i]) { seen[i] = 1; out.push({ idx: i, segmentId: r.segmentId }); break; }
    });
    return out;
  };

  /* ======================= action ======================= */
  function put(world, ent) {
    var c = world.content, byId = assign({}, c.messages.byId);
    byId[ent.id] = ent;
    world.content = assign({}, c, { messages: { byId: byId, order: c.messages.order } });
  }
  if (MC.catalog && MC.catalog.define && !MC.catalog.get('message/setRules')) {
    // message/setRules {id, rules: [{ id?, slot, segmentId, blockId }]}: replaces the message's dynamic content rules.
    MC.catalog.define('message/setRules', {
      by: ['user', 'agent:*'],
      label: 'Set who sees which block',
      entity: function (p) { return { kind: 'message', id: p.id }; },
      validate: function (world, p, ctx) {
        var m = K().message(world, p.id);
        if (!m) return 'That message no longer exists.';
        if (ctx.user && MC.catalog.can && !MC.catalog.can(ctx.by, 'copy')) return 'This role can’t change what audiences see.';
        if (!Array.isArray(p.rules)) return 'Rules must be a list.';
        if (p.rules.length > 6) return 'A message can have up to 6 rules.';
        var seen = {};
        for (var i = 0; i < p.rules.length; i++) {
          var e = Pz.ruleError(world, p.rules[i]); if (e) return e;
          var key = p.rules[i].slot + '|' + p.rules[i].segmentId;
          if (seen[key]) return 'Two rules give the same audience a different ' + p.rules[i].slot + '.';
          seen[key] = 1;
        }
        return JSON.stringify(Pz.rulesOf(m).map(clean)) === JSON.stringify(p.rules.map(clean)) ? 'Those rules are already set.' : null;
      },
      reduce: function (world, p, ctx) {
        var m = K().message(world, p.id), rules = p.rules.map(function (r, i) { return { id: 'r' + (i + 1), slot: r.slot, segmentId: r.segmentId, blockId: r.blockId }; });
        var nm = assign({}, m, { rules: rules, review: ctx.agent ? 'in_review' : 'draft', ver: (m.ver || 0) + 1, updatedBy: ctx.origin, updatedTick: ctx.tick });
        nm.history = (m.history || []).concat([{ ver: nm.ver, kind: 'rules', by: ctx.user ? (ctx.by || 'user') : ctx.origin, tick: ctx.tick, count: rules.length,
          note: typeof p.note === 'string' && p.note.trim() ? p.note.trim().slice(0, 240) : null }]).slice(-30);
        put(world, nm);
      },
      inverse: function (world, p) { var m = K().message(world, p.id); return m ? [{ type: 'message/setRules', payload: { id: p.id, rules: Pz.rulesOf(m).map(clean) } }] : []; },
      describe: function (world, p) { var m = K().message(world, p.id); return 'You set who sees which block in ' + (m ? '“' + m.name + '”' : 'a message'); }
    });
    if (MC.catalog.UNDO_TABLE) MC.catalog.UNDO_TABLE['message/setRules'] = ['content', 'restores the previous audience rules'];
  }
  function clean(r) { return { slot: r.slot, segmentId: r.segmentId, blockId: r.blockId }; }
})();
