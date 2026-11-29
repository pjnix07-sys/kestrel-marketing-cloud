/* Marketing Cloud - the standing duties and on-request skills of the content, brand and asset depth (Phase 7 wave 2, lane W4).
   Copy Drafter: content kits, snippets, copy sent back by the Reviewer (it redrafts: the proposal is in js/core/content-depth.js and
   copy.js asks for it), find and replace on request. Brand & Compliance Reviewer: claim evidence, the compliance trend, the report.
   Designer: image rights alerts, alt text, bulk tags on request. Everything is a pure function of the world passed in. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function clip(s, n) { s = str(s); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; }
  function X() { return MC.cdx; }
  function duty(role, def) {
    if (MC.team && typeof MC.team.duty === 'function') MC.team.duty(role, def);
    else { var q = MC._pendingDuties = MC._pendingDuties || []; q.push({ roleId: role, def: def, id: def.id, label: def.label, check: def.check }); }
  }
  function skill(role, def) {
    if (MC.ask && typeof MC.ask.skill === 'function') MC.ask.skill(role, def);
    else { var q = MC._pendingSkills = MC._pendingSkills || []; q.push({ roleId: role, def: def, id: def.id, label: def.label, match: def.match, run: def.run }); }
  }
  var CONTENT = { route: 'content' };

  /* ---------------- Copy Drafter ---------------- */
  duty('copy', { id: 'kits', label: 'Content kits for every campaign', check: function (w) {
    var K = MC.content;
    if (!K || !w.campaigns || !w.campaigns.order.length) return { state: 'not set up', sentence: 'No campaigns yet, so no content kits to keep.', route: CONTENT };
    var none = X().campaignsWithoutKit(w).filter(function (c) { return c.status !== 'draft'; }), bad = 0;
    X().kits(w).forEach(function (k) { var s = X().kitState(w, k); if (!s.ready && w.campaigns.byId[k.campaignId] && w.campaigns.byId[k.campaignId].status !== 'completed') bad++; });
    var route = { route: 'content', focus: { tab: 'kits' } };
    if (none.length) return { state: 'watch', sentence: plural(none.length, 'campaign') + ' with no content kit, starting with “' + clip(none[0].name, 40) + '”. Open Kits to build one in a click.', route: route };
    if (bad) return { state: 'watch', sentence: plural(bad, 'kit') + ' not ready: a channel has no copy, or a message is not approved.', route: route };
    return { state: 'ok', sentence: 'Every live or scheduled campaign has a content kit that is ready.', route: route };
  } });
  duty('copy', { id: 'snippets', label: 'Snippets used the way they were written', check: function (w) {
    var K = MC.content, unknown = 0, sn = X().snippets(w);
    if (K && w.content) K.blocks(w).forEach(function (b) {
      if (typeof b.value !== 'string' || b.archived || b.retired) return;
      (b.value.match(/\[\[[^\]]+\]\]/g) || []).forEach(function (t) { if (!X().snippetByName(w, t.slice(2, -2))) unknown++; });
    });
    var route = { route: 'content', focus: { tab: 'library' } };
    if (unknown) return { state: 'needs you', sentence: plural(unknown, 'snippet reference') + ' point at a snippet that does not exist, so people would see the raw [[name]].', route: route };
    var unused = sn.filter(function (s) { return !X().snippetUsage(w, s).blocks.length; }).length;
    return sn.length ? { state: 'ok', sentence: plural(sn.length, 'snippet') + ' in the library' + (unused ? ', ' + unused + ' not used yet.' : ', all in use.'), route: route }
      : { state: 'ok', sentence: 'No snippets yet. Save a footer or a shipping line once and reuse it.', route: route };
  } });
  duty('copy', { id: 'redraft', label: 'Redraft copy the Reviewer sent back', check: function (w) {
    var n = X().redrafts(w).length;
    return n ? { state: 'watch', sentence: plural(n, 'block') + ' sent back by the Reviewer; I write a corrected version for review on my next run.', route: 'approvals' }
      : { state: 'ok', sentence: 'Nothing sent back by the Reviewer is waiting for me.', route: CONTENT };
  } });

  // "replace X with Y": quoted or plain
  function parseReplace(text) {
    var t = str(text), m = /\b(?:replace|change|swap|rename)\s+["“']([^"”']{1,60})["”']\s+(?:with|to|by|for|->)\s+["“']([^"”']{0,60})["”']/i.exec(t)
      || /\b(?:replace|change|swap|rename)\s+(?:the\s+)?(?:word\s+|phrase\s+)?([\w'-]+(?: [\w'-]+){0,3})\s+(?:with|to|by)\s+([\w'-]+(?: [\w'-]+){0,3})\b/i.exec(t);
    return m ? { find: m[1].trim(), replace: m[2].trim() } : null;
  }
  skill('copy', { id: 'find-replace', label: 'Find and replace across the blocks',
    match: function (t) { return parseReplace(t) ? 0.9 : (/\b(find and replace|replace everywhere|change it everywhere)\b/i.test(str(t)) ? 0.6 : 0); },
    run: function (w, ctx) {
      var p = parseReplace(ctx.text);
      if (!p) return { kind: 'question', text: 'What should I find, and what should it say instead? For example: replace “free shipping” with “free delivery”.', options: [] };
      var pv = X().findReplacePreview(w, { find: p.find, replace: p.replace, wholeWord: true });
      if (!pv.changes.length) return { kind: 'answer', text: 'I found no block that says “' + p.find + '”' + (pv.skipped.length ? ' that I can change (' + pv.skipped.length + ' blocked: ' + pv.skipped[0].why + ')' : '') + '.', evidence: [{ label: 'Content', route: 'content' }] };
      return { kind: 'draft', text: plural(pv.changes.length, 'block') + ' say “' + p.find + '”. Each becomes a new version for review; messages that use them move to a new version too. Undo puts every one back.',
        diff: pv.changes.slice(0, 8).map(function (c) { return { label: MC.content.KIND_LABEL[c.kind] + ' used in ' + plural(c.messages, 'message'), before: clip(c.before, 90), after: clip(c.after, 90) }; }),
        apply: { type: 'cx/replaceAll', payload: { find: p.find, replace: p.replace, changes: pv.changes.map(function (c) { return { id: c.id, value: c.after }; }) } },
        evidence: [{ label: 'Open the preview', route: 'content', focus: { tab: 'library' } }] };
    } });
  skill('copy', { id: 'content-kit', label: 'Build a content kit for a campaign',
    match: function (t) { return /\b(content kit|kit for|everything (for|we need for) (the|this) campaign|assets for the campaign)\b/i.test(str(t)) ? 0.85 : 0; },
    run: function (w, ctx) {
      var cs = (w.campaigns.order || []).map(function (id) { return w.campaigns.byId[id]; }).filter(function (c) { return c && !c.program; });
      var low = str(ctx.text).toLowerCase(), c = (ctx.object && ctx.object.kind === 'campaign' && w.campaigns.byId[ctx.object.id]) || cs.filter(function (x) { return low.indexOf(x.name.toLowerCase()) >= 0; })[0];
      if (!c) return { kind: 'question', text: 'Which campaign is the kit for?', options: cs.filter(function (x) { return x.status !== 'completed'; }).slice(0, 5).map(function (x) { return { label: x.name, ctx: Object.assign({}, ctx, { object: { kind: 'campaign', id: x.id } }) }; }) };
      var ids = X().kitMessageIds(w, c.id);
      if (!ids.length) return { kind: 'answer', text: '“' + c.name + '” has no message yet, so there is nothing to put in a kit. Write one in Compose first.', evidence: [{ label: 'Content', route: 'content' }] };
      var kit = { campaignId: c.id, name: c.name + ' kit', messageIds: ids, notes: '' }, st = X().kitState(w, kit);
      return { kind: 'draft', text: 'A kit for “' + c.name + '” with ' + plural(ids.length, 'message') + '. ' + (st.ready ? 'Every channel has approved copy.' : (st.missingChannels.length ? 'No copy yet for ' + st.missingChannels.join(', ') + '. ' : '') + (st.unapproved ? plural(st.unapproved, 'message') + ' not approved yet.' : '')),
        diff: st.rows.map(function (r) { return { label: r.name, before: '—', after: (r.review || 'missing') + ', ' + plural(r.channels.length, 'channel') }; }),
        apply: { type: 'cx/kitSave', payload: kit }, evidence: [{ label: 'Kits', route: 'content', focus: { tab: 'kits' } }] };
    } });

  /* ---------------- Brand & Compliance Reviewer ---------------- */
  duty('reviewer', { id: 'claim-evidence', label: 'Evidence behind every claim', check: function (w) {
    var cl = X().claimsWithEvidence(w), route = { route: 'content', focus: { tab: 'brand' } };
    if (!cl.length) return { state: 'ok', sentence: 'No approved claims yet, so no evidence to chase.', route: route };
    var none = cl.filter(function (x) { return x.ev.state === 'none'; }), exp = cl.filter(function (x) { return x.ev.state === 'expired'; }), soon = cl.filter(function (x) { return x.ev.state === 'soon'; });
    if (exp.length) return { state: 'needs you', sentence: 'The evidence for ' + plural(exp.length, 'claim') + ' has expired, starting with “' + clip(exp[0].claim.text, 50) + '”. Copy using it fails review until it is renewed.', route: route };
    if (none.length) return { state: 'watch', sentence: plural(none.length, 'approved claim') + ' ' + (none.length === 1 ? 'has' : 'have') + ' no evidence on file, starting with “' + clip(none[0].claim.text, 50) + '”.', route: route };
    if (soon.length) return { state: 'watch', sentence: 'Evidence for ' + plural(soon.length, 'claim') + ' runs out within 30 days.', route: route };
    return { state: 'ok', sentence: 'Every approved claim has evidence that is current.', route: route };
  } });
  duty('reviewer', { id: 'compliance-trend', label: 'Compliance over time', check: function (w) {
    var s = X().complianceSummary(w), route = { route: 'content', focus: { tab: 'brand' } };
    if (s.series.length < 2) return { state: 'ok', sentence: s.text, route: route };
    var a = s.series[s.series.length - 2], b = s.series[s.series.length - 1];
    if (a.rate !== null && b.rate !== null && b.rate + 10 <= a.rate) return { state: 'watch', sentence: 'First-look passes fell from ' + a.rate + '% to ' + b.rate + '% week on week (' + b.reviewed + ' items reviewed).', route: route };
    return { state: 'ok', sentence: s.text, route: route };
  } });
  skill('reviewer', { id: 'compliance-report', label: 'Compliance report',
    match: function (t) { return /\b(compliance|how compliant|brand report|brand health|are we on brand)\b/i.test(str(t)) ? 0.85 : 0; },
    run: function (w) {
      var s = X().complianceSummary(w), tot = s.series.reduce(function (a, r) { return { n: a.n + r.reviewed, p: a.p + r.passed, b: a.b + r.sentBack, o: a.o + r.overridden }; }, { n: 0, p: 0, b: 0, o: 0 });
      if (!tot.n) return { kind: 'answer', text: 'Not enough reviews yet to say. I have not reviewed anything on this workspace so far.', evidence: [{ label: 'Brand', route: 'content', focus: { tab: 'brand' } }] };
      return { kind: 'answer', text: 'Over ' + plural(s.series.length, 'week') + ' I reviewed ' + plural(tot.n, 'item') + ': ' + tot.p + ' passed on the first look, ' + tot.b + ' were sent back, ' + tot.o + ' were approved over a finding. ' + (s.claimsNoEvidence ? plural(s.claimsNoEvidence, 'claim') + ' still lack evidence. ' : 'Every claim has evidence on file. ') + (s.claimsExpiredEvidence ? plural(s.claimsExpiredEvidence, 'claim') + ' have expired evidence.' : ''),
        evidence: [{ label: 'Compliance report', route: 'content', focus: { tab: 'brand' } }] };
    } });
  skill('reviewer', { id: 'claim-evidence-status', label: 'Which claims lack evidence',
    match: function (t) { return /\b(evidence|source for|backed up|substantiat)/i.test(str(t)) ? 0.75 : 0; },
    run: function (w) {
      var cl = X().claimsWithEvidence(w), bad = cl.filter(function (x) { return x.ev.state === 'none' || x.ev.state === 'expired'; });
      return { kind: 'answer', text: bad.length ? plural(bad.length, 'of ' + cl.length + ' claim') + ' need evidence: ' + bad.slice(0, 3).map(function (x) { return '“' + clip(x.claim.text, 40) + '” (' + (x.ev.state === 'none' ? 'none on file' : 'expired') + ')'; }).join('; ') + '.' : 'All ' + cl.length + ' approved claims have current evidence.',
        evidence: [{ label: 'Claims and evidence', route: 'content', focus: { tab: 'brand' } }] };
    } });

  /* ---------------- Designer ---------------- */
  duty('designer', { id: 'image-rights', label: 'Image rights before a send', check: function (w) {
    var al = X().rightsAlerts(w), route = { route: 'content', focus: { tab: 'assets' } };
    if (!al.length) return { state: 'ok', sentence: 'No image licence ends before a campaign that uses it.', route: route };
    var a = al[0];
    return { state: al.some(function (x) { return x.expired; }) ? 'needs you' : 'watch', sentence: plural(al.length, 'image') + ' with a licence that ends too soon, starting with “' + clip(a.asset.name, 40) + '”' + (a.campaign ? ' in “' + clip(a.campaign.name, 36) + '”' : '') + '.', route: route };
  } });
  duty('designer', { id: 'alt-text', label: 'Alt text on images in use', check: function (w) {
    var A = MC.assets, miss = A.list(w).filter(function (r) { return A.flags(w, r).some(function (f) { return f.id === 'alt'; }) && A.blocksUsing(w, r.id).length; });
    var route = { route: 'content', focus: { tab: 'assets' } };
    return miss.length ? { state: 'watch', sentence: plural(miss.length, 'image') + ' used in messages ' + (miss.length === 1 ? 'has' : 'have') + ' weak or missing alt text.', route: route } : { state: 'ok', sentence: 'Every image in use has usable alt text.', route: route };
  } });
  skill('designer', { id: 'where-used', label: 'Where an image is used',
    match: function (t, ctx) { return /\b(where (is|are).*(used|image|picture|photo)|used in|usage of)\b/i.test(str(t)) ? 0.85 : 0; },
    run: function (w, ctx) {
      var A = MC.assets, o = ctx.object, rec = o && o.kind === 'asset' ? A.get(w, o.id) : null;
      if (!rec) {
        var rows = A.list(w).map(function (r) { return { r: r, n: X().usageMap(w, r.id).total }; }).filter(function (x) { return x.n; }).sort(function (a, b) { return b.n - a.n; });
        return { kind: 'answer', text: rows.length ? 'Most used: ' + rows.slice(0, 3).map(function (x) { return '“' + x.r.name + '” (' + plural(x.n, 'place') + ')'; }).join(', ') + '. Open an image in Assets for its full map.' : 'No image is used in a block yet.', evidence: [{ label: 'Assets', route: 'content', focus: { tab: 'assets' } }] };
      }
      var u = X().usageMap(w, rec.id);
      return { kind: 'answer', text: '“' + rec.name + '” is used in ' + plural(u.blocks.length, 'block') + ', ' + plural(u.messages.length, 'message') + ' and ' + plural(u.campaigns.length, 'campaign') + (u.pages.length ? ' and ' + plural(u.pages.length, 'landing page') : '') + '.', evidence: [{ label: rec.name, route: 'content', focus: { tab: 'assets' } }] };
    } });
  skill('designer', { id: 'tag-uploads', label: 'Tag my uploaded images',
    match: function (t) { return /\b(tag|label|categori[sz]e)\b.*\b(images?|pictures?|photos?|uploads?|assets?)\b/i.test(str(t)) ? 0.85 : 0; },
    run: function (w) {
      var A = MC.assets, un = A.list(w).filter(function (r) { return r.source !== 'scene' && !(r.tags || []).length && (r.auto || []).length; });
      if (!un.length) return { kind: 'answer', text: 'Every uploaded image already has tags.', evidence: [{ label: 'Assets', route: 'content', focus: { tab: 'assets' } }] };
      var shape = un[0].auto[0], grp = un.filter(function (r) { return r.auto[0] === shape; });   // the first tag the agent measures is the shape
      return { kind: 'draft', text: plural(un.length, 'uploaded image') + ' have no tags. I would tag the ' + plural(grp.length, shape + ' one') + ' “' + shape + '”, from their measured shape; ask again for the rest.',
        diff: grp.slice(0, 6).map(function (r) { return { label: clip(r.name, 30), before: 'no tags', after: shape }; }),
        apply: { type: 'asset/bulkTag', payload: { ids: grp.map(function (r) { return r.id; }), add: [shape] } } };
    } });
})();
