/* Marketing Cloud - Content hub duties and skills (Phase 8, lane P8B). The Designer owns layouts and channel adaptation, the Copy Drafter writes
   per-channel copy inside each channel's limits, the Reviewer lints before anything is approved. Everything here is a pure function of the world
   passed in (never MC.store.getState()); a skill returns a draft with the logged action that applies it, so the person approves one card.
     designer  duty  channel-versions   "Channel versions follow the message"
               skill adapt-channels     "Adapt this to SMS and push"        -> p8b/adaptApply (one action, one undo)
               skill popup-for-offer    "Make a pop-up for this offer"      -> studio/save (a web pop-up design)
     copy      skill fit-sms            "Shorten this to fit one SMS segment"
               skill rsa-assets         "Write 15 search ad headlines under 30 characters"
     reviewer  duty  channel-limits     "Channel designs stay inside platform limits"
               skill check-design       "Check this design before I publish"   -> design/fix (the checks' own one-click fixes) */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var DOT = String.fromCharCode(183);
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function CH() { return MC.channels; }
  function SM() { return MC.studio && MC.studio.model; }
  function designs(w) { var d = w && w.content && w.content.designs; return d ? d.order.map(function (id) { return d.byId[id]; }).filter(Boolean) : []; }
  function duty(role, def) { if (MC.team && typeof MC.team.duty === 'function') MC.team.duty(role, def); else { var q = MC._pendingDuties = MC._pendingDuties || []; q.push({ roleId: role, def: def, id: def.id, label: def.label, check: def.check }); } }
  function skill(role, def) { if (MC.ask && typeof MC.ask.skill === 'function') MC.ask.skill(role, def); else { var q = MC._pendingSkills = MC._pendingSkills || []; q.push({ roleId: role, def: def, id: def.id, label: def.label, match: def.match, run: def.run }); } }
  function messages(w) { return MC.content && w && w.content && w.content.messages ? MC.content.messages(w) : []; }
  function channelDesigns(w) { return designs(w).filter(function (d) { return CH() && CH().isChannelKind(d.kind); }); }

  function messageFor(w, ctx) {
    var o = (ctx && ctx.object) || {}, ms = messages(w);
    if (o.kind === 'message') { var m = MC.content.message(w, o.id); if (m) return m; }
    if (ctx && ctx.messageId) { var m2 = MC.content.message(w, ctx.messageId); if (m2) return m2; }
    var pick = null;
    ms.forEach(function (m3) { if (!pick) { var p = CH().adaptPlan(w, m3.id); if (p && p.pending) pick = m3; } });
    return pick || ms[0] || null;
  }

  /* ---------------- designer ---------------- */
  duty('designer', { id: 'channel-versions', label: 'Channel versions follow the message', check: function (world) {
    if (!CH()) return { state: 'ok', sentence: 'No channel designs yet.', route: 'content' };
    var stale = CH().staleDesigns(world), n = channelDesigns(world).length;
    if (!n) return { state: 'ok', sentence: 'No SMS, push, social or ad designs yet. Ask me to adapt a message to its channels.', route: 'content' };
    if (stale.length) return { state: 'watch', sentence: plural(stale.length, 'channel version') + ' ' + (stale.length === 1 ? 'is' : 'are') + ' behind the message it came from' + (stale.some(function (s) { return s.needsBrand; }) ? '; some words are locked by the brand kit' : '') + '.', route: 'content' };
    return { state: 'ok', sentence: 'All ' + plural(n, 'channel design') + ' match their messages.', route: 'content' };
  } });

  skill('designer', { id: 'adapt-channels', label: 'Adapt this to SMS and push',
    match: function (t) { t = str(t); return /\badapt\b/i.test(t) || (/\b(every|all|each) channels?\b/i.test(t) && /\b(sms|push|social|ad|ads|text)\b/i.test(t)) || (/\b(sms|text)\b/i.test(t) && /\b(push|social|ads?)\b/i.test(t)) ? 0.9 : 0; },
    run: function (world, ctx) {
      var m = messageFor(world, ctx);
      if (!m) return { kind: 'answer', text: 'There is no message to adapt yet. Write one in Content first.' };
      var plan = CH().adaptPlan(world, m.id);
      if (!plan) return { kind: 'answer', text: 'The studio is not loaded, so I cannot adapt this yet.' };
      var todo = plan.items.filter(function (i) { return i.design && (i.status === 'new' || i.status === 'changed'); });
      if (!todo.length) return { kind: 'answer', text: 'Every channel version of “' + m.name + '” already matches the message.' + (plan.items.some(function (i) { return i.needsBrand; }) ? ' Some changes wait for someone with the brand role because the brand kit locks those words.' : ''), evidence: [{ label: m.name, route: 'content', focus: { messageId: m.id } }] };
      var diff = [];
      todo.forEach(function (i) { i.changes.forEach(function (c) { if (!c.locked && diff.length < 14) diff.push({ label: i.label + ': ' + c.label, before: c.before || 'None', after: c.after }); }); });
      var locked = plan.items.reduce(function (n, i) { return n + i.changes.filter(function (c) { return c.locked; }).length; }, 0);
      return { kind: 'draft', text: 'I can adapt “' + m.name + '” for ' + todo.map(function (i) { return i.label; }).join(', ') + ', each inside its channel’s limits. It is one change you can undo in one step.' + (locked ? ' ' + plural(locked, 'locked field') + ' needs brand approval and stays as it is.' : ''),
        diff: diff, apply: { type: 'p8b/adaptApply', payload: { messageId: m.id, items: todo.map(function (i) { return { kind: i.kind, designId: i.designId, design: i.design }; }) } }, evidence: [{ label: m.name, route: 'content', focus: { messageId: m.id } }] };
    } });

  skill('designer', { id: 'popup-for-offer', label: 'Make a pop-up for this offer',
    match: function (t) { t = str(t); return /\b(pop-?up|sticky bar|banner)\b/i.test(t) ? 0.9 : 0; },
    run: function (world, ctx) {
      var m = messageFor(world, ctx), M = SM();
      if (!m || !M) return { kind: 'answer', text: 'Pick the message with the offer and I will make a pop-up for it.' };
      var P = MC.content.resolve(world, m, 'email').parts, offer = P.offer && P.offer.text ? P.offer.text : '', head = offer || P.headline || m.name, tokens = M.brandTokens(world);
      var d = M.create('web', tokens, { name: m.name + ' ' + DOT + ' pop-up' });
      var sec = M.make('section', { name: 'Pop-up', style: { padding: '24px 32px', background: tokens.colors.paper }, bind: { background: 'colors.paper' }, children: [M.make('columns', { children: [
        M.make('column', { style: { width: '60%' }, children: [M.make('heading', { props: { html: M.sanitiseInline(head.replace(/&/g, '&amp;').replace(/</g, '&lt;')), level: 2 } }, tokens), M.make('text', { props: { html: M.sanitiseInline((P.headline && offer ? P.headline : 'Ends soon.').replace(/&/g, '&amp;').replace(/</g, '&lt;')) } }, tokens), M.make('button', { props: { label: P.cta || 'Shop now', href: '{link}' } }, tokens)] }, tokens),
        M.make('column', { style: { width: '40%' }, children: [M.make('image', { props: { imageId: (P.image && P.image.imageId) || '', alt: (P.image && P.image.alt) || '' } }, tokens)] }, tokens)] }, tokens)] }, tokens);
      d = M.insert(d, 'root', 0, sec);
      return { kind: 'draft', text: 'A pop-up for “' + m.name + '”: ' + head + '. It has a close button, one button to the offer, and stays a draft until you attach it and publish.',
        diff: [{ label: 'Pop-up headline', before: 'None', after: head }, { label: 'Button', before: 'None', after: P.cta || 'Shop now' }], apply: { type: 'studio/save', payload: { design: d } },
        then: { route: 'content' }, evidence: [{ label: m.name, route: 'content', focus: { messageId: m.id } }] };
    } });

  /* ---------------- copy drafter ---------------- */
  function trimToSegment(f) {
    var C = CH(), t = C.smsAscii(f.text).replace(/\s+/g, ' ').trim(), g = 0;
    var base = { text: t, optOut: C.smsAscii(f.optOut), link: f.link, sender: f.sender, mms: false };
    while (C.smsInfo(base).segments > 1 && g++ < 200) {
      var cut = base.text.replace(/\s*\S+\s*(\{link\})?$/, function (m, l) { return l ? ' {link}' : ''; }).trim();
      if (cut === base.text || cut.length < 12) break;
      base.text = cut;
    }
    return base;
  }
  skill('copy', { id: 'fit-sms', label: 'Shorten this to fit one SMS segment',
    match: function (t) { t = str(t); return /\b(sms|text message|text)\b/i.test(t) && /\b(short|fit|segment|trim|one)\b/i.test(t) ? (/\bsegments?\b/i.test(t) ? 0.97 : 0.9) : 0; },
    run: function (world, ctx) {
      var o = (ctx && ctx.object) || {}, list = channelDesigns(world).filter(function (d) { return d.kind === 'sms'; });
      var d = list.filter(function (x) { return x.id === o.id; })[0] || list.filter(function (x) { return CH().smsInfo(x.fields).segments > 1; })[0] || list[0];
      if (!d) return { kind: 'answer', text: 'There is no text message design yet. Ask the Designer to adapt a message to SMS first.' };
      var before = CH().smsInfo(d.fields);
      if (before.segments <= 1) return { kind: 'answer', text: '“' + d.name + '” already fits in one segment (' + before.units + ' ' + before.encoding + ' units).' };
      var nf = trimToSegment(d.fields), after = CH().smsInfo(nf), nd = clone(d); nd.fields = Object.assign({}, d.fields, { text: nf.text, optOut: nf.optOut });
      return { kind: 'draft', text: 'I can bring “' + d.name + '” from ' + plural(before.segments, 'segment') + ' to ' + plural(after.segments, 'segment') + (before.encoding !== after.encoding ? ' by using plain punctuation and ' : ' by ') + 'trimming the ending.',
        diff: [{ label: 'Words', before: d.fields.text, after: nf.text }, { label: 'Segments', before: String(before.segments), after: String(after.segments) }], apply: { type: 'studio/save', payload: { design: nd } }, evidence: [{ label: d.name }] };
    } });
  skill('copy', { id: 'rsa-assets', label: 'Write search ad headlines under 30 characters',
    match: function (t) { t = str(t); return /\b(rsa|search ad|google ad|headlines?)\b/i.test(t) && /\b(15|fifteen|write|ads?|search|30)\b/i.test(t) ? 0.85 : 0; },
    run: function (world, ctx) {
      var m = messageFor(world, ctx);
      if (!m) return { kind: 'answer', text: 'Pick the message the ad is for and I will write the headlines.' };
      var plan = CH().adaptPlan(world, m.id), it = plan && plan.items.filter(function (i) { return i.channel === 'ad-search'; })[0];
      if (!it || !it.design) return { kind: 'answer', text: 'The search ad for “' + m.name + '” already has current headlines.' };
      var f = it.design.fields;
      return { kind: 'draft', text: plural(f.headlines.length, 'headline') + ' (none over 30 characters) and ' + plural(f.descriptions.length, 'description') + ' for “' + m.name + '”. The brand name is pinned to position 1 so it always shows.',
        diff: f.headlines.slice(0, 6).map(function (h2, i) { return { label: 'Headline ' + (i + 1) + (h2.pin ? ' (pinned)' : ''), before: 'None', after: h2.text }; }),
        apply: { type: 'p8b/adaptApply', payload: { messageId: m.id, items: [{ kind: 'ad-search', designId: it.designId, design: it.design }] } }, evidence: [{ label: m.name, route: 'content', focus: { messageId: m.id } }] };
    } });

  /* ---------------- reviewer ---------------- */
  duty('reviewer', { id: 'channel-limits', label: 'Channel designs stay inside platform limits', check: function (world) {
    var ds = channelDesigns(world);
    if (!ds.length) return { state: 'ok', sentence: 'No SMS, push, social or ad designs to check yet.', route: 'content' };
    var err = 0, warn = 0, badDesigns = 0;
    ds.forEach(function (d) { var r = CH().lint(d, { world: world }); err += r.counts.error; warn += r.counts.warn; if (r.counts.error) badDesigns++; });
    if (err) return { state: 'needs you', sentence: plural(badDesigns, 'channel design') + ' break a platform limit (' + plural(err, 'problem') + ').', route: 'content' };
    if (warn) return { state: 'watch', sentence: plural(warn, 'warning') + ' across ' + plural(ds.length, 'channel design') + ', none blocking.', route: 'content' };
    return { state: 'ok', sentence: 'All ' + plural(ds.length, 'channel design') + ' are inside their limits.', route: 'content' };
  } });
  skill('reviewer', { id: 'check-design', label: 'Check this design before I publish',
    match: function (t) { t = str(t); return /\b(check|review|lint|limits?)\b/i.test(t) && /\b(design|sms|push|ad|social|text)\b/i.test(t) ? 0.95 : 0; },
    run: function (world, ctx) {
      var o = (ctx && ctx.object) || {}, ds = designs(world), d = ds.filter(function (x) { return x.id === o.id; })[0];
      if (!d) { var list = channelDesigns(world); if (!list.length) return { kind: 'answer', text: 'There are no channel designs to check yet.' }; d = list.filter(function (x) { return CH().lint(x, { world: world }).issues.length; })[0] || list[0]; }
      var L = MC.studio && MC.studio.lint, r = L ? L.lint(d, { world: world }) : CH().lint(d, { world: world }), top = r.issues.slice(0, 6);
      if (!r.issues.length) return { kind: 'answer', text: '“' + (d.name || 'This design') + '” passes every check.', evidence: [{ label: d.name || 'Design' }] };
      var fx = L ? L.fixAll(d, { world: world }) : CH().fixAll(d, { world: world });
      var text = '“' + (d.name || 'This design') + '” has ' + plural(r.counts.error, 'problem') + ' and ' + plural(r.counts.warn, 'warning') + '. ' + top.slice(0, 2).map(function (i) { return i.title + '.'; }).join(' ');
      if (!fx.applied.length) return { kind: 'answer', text: text + ' None of them has a one-click fix; open the design to change it.', evidence: [{ label: d.name || 'Design' }] };
      return { kind: 'draft', text: text + ' ' + plural(fx.applied.length, 'fix') + ' can be applied now.', diff: fx.applied.map(function (a) { return { label: 'Fix', before: 'Problem', after: a.label }; }), apply: { type: 'design/fix', payload: { id: d.id, doc: fx.doc } }, evidence: [{ label: d.name || 'Design' }] };
    } });
})();
