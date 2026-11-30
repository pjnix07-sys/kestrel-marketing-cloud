/* Marketing Cloud - Designer (Agents v2, lane A3). Owns studio designs, landing pages and templates.
   Two jobs, both shown as a change you can read before it happens:
   1. Fix what the preview check and the studio lint find in a saved design (no alt text, low contrast, a width clients cut off, no unsubscribe
      footer, merge fields without a fallback). The fix is the lint's own one-click transform applied to the design, shown as a list of
      before and after lines; it is one proposal per design, saved as a new version you can undo (design/fix).
   2. Build a landing page for a campaign that has an offer and no page, from the approved message and offer, as a DRAFT. Nothing is published:
      the page stays a draft until a person publishes it, and it goes through the Reviewer first.
   It never touches a design a person is editing: every change is a proposal. Pure functions of the world. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var ID = 'designer';
  var assign = Object.assign;

  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function sortedKeys(o) { return Object.keys(o || {}).sort(); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function lint() { return MC.studio && MC.studio.lint && MC.studio.lint.lint ? MC.studio.lint : null; }
  function SM() { return MC.studio && MC.studio.model; }
  function designs(world) { var d = world && world.content && world.content.designs; return d ? d.order.map(function (id) { return d.byId[id]; }).filter(Boolean) : []; }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }

  /* ---------------- the catalog action: a design changed by an agent (a new saved version) ---------------- */
  (function define() {
    var C = MC.catalog;
    if (!C || C.get('design/fix')) return;
    C.define('design/fix', {
      by: ['agent:*'], label: 'Fix a design',
      entity: function (p) { return { kind: 'design', id: p && p.id }; },
      validate: function (world, p) {
        if (!isObj(p) || typeof p.id !== 'string') return 'Missing design.';
        var cur = world.content && world.content.designs && world.content.designs.byId[p.id];
        if (!cur) return 'That design no longer exists.';
        if (!SM()) return 'The studio is not loaded.';
        var d = SM().fromJSON(p.doc);
        if (!d) return 'This is not a design.';
        var bad = SM().validate(d).filter(function (i) { return i.level === 'error'; })[0];
        return bad ? bad.text : null;
      },
      reduce: function (world, p, ctx) {
        var c = world.content, s = c.designs, cur = s.byId[p.id], d = SM().fromJSON(p.doc), byId = assign({}, s.byId);
        byId[p.id] = assign({}, d, { id: p.id, version: (cur.version || 0) + 1, attached: cur.attached, agentLog: cur.agentLog, savedTick: ctx.tick, savedBy: 'agent:' + (ctx.agentId || ID) });
        world.content = assign({}, c, { designs: { byId: byId, order: s.order } });
      },
      inverse: function (world, p) {
        var cur = world.content && world.content.designs && world.content.designs.byId[p.id];
        return cur ? [{ type: 'design/fix', payload: { id: p.id, doc: clone(cur) } }] : [];
      },
      describe: function (world, p) { var d = world.content && world.content.designs && world.content.designs.byId[p.id]; return 'The Designer fixed “' + ((d && d.name) || 'a design') + '”'; }
    });
    if (C.UNDO_TABLE) {
      C.UNDO_TABLE['design/fix'] = ['content', 'puts the previous version of the design back'];
      if (!C.UNDO_TABLE['landing/create']) C.UNDO_TABLE['landing/create'] = ['create', 'removes the draft page'];   // the Designer proposes landing pages
    }
  })();

  /* ---------------- pure helpers shared with the skills ---------------- */
  // What the studio lint would fix in a design: { design, applied: [{ id, label, title }], doc, left } or null when there is nothing to fix.
  function fixesFor(world, design) {
    var L = lint();
    if (!L) return null;
    var before = L.lint(design, { world: world }), byId = {};
    before.issues.forEach(function (i) { byId[i.id] = i; });
    var res = L.fixAll(design, { world: world });
    if (!res.applied.length) return null;
    var after = L.lint(res.doc, { world: world });
    return { design: design, applied: res.applied.map(function (a) { return { id: a.id, label: a.label, title: byId[a.id] ? byId[a.id].title : a.label }; }), doc: res.doc,
      left: after.issues.length, errorsBefore: before.counts.error, warnsBefore: before.counts.warn };
  }
  MC.designer = { fixesFor: fixesFor };

  function landingDrafts(world) {
    var L = MC.landing, out = [];
    if (!L || !L.suggestions) return out;
    L.suggestions(world).forEach(function (s) {
      var c = world.campaigns.byId[s.campaignId];
      if (!c || !c.offer || c.offer === 'none') return;
      var d = L.draftFor(world, s.messageId, s.campaignId);
      if (d) out.push({ campaignId: s.campaignId, campaignName: s.campaignName, messageId: s.messageId, offer: c.offer, draft: d });
    });
    return out;
  }

  /* ---------------- observe / decide ---------------- */
  function observe(world, ctx) {
    var fixes = [], L = lint();
    if (L && SM()) designs(world).forEach(function (d) {
      var f = fixesFor(world, d);
      if (f) fixes.push({ id: d.id, name: d.name || SM().KIND_LABEL[d.kind] || d.id, ver: d.version || 1, applied: f.applied, left: f.left, doc: f.doc, attached: d.attached || null });
    });
    var pages = landingDrafts(world).slice(0, 2);
    /* P8-B: channel versions that have fallen behind their message (master and adapt) */
    var stale = MC.channels && MC.channels.staleDesigns ? MC.channels.staleDesigns(world) : [], adapt = null;
    if (stale.length) { var plan = MC.channels.adaptPlan(world, stale[0].messageId); if (plan && plan.pending) adapt = { messageId: plan.messageId, name: plan.name, items: plan.items.filter(function (i) { return i.design && (i.status === 'changed' || i.status === 'new'); }) }; }
    return { tick: ctx.tick, fixes: fixes.slice(0, 3), pages: pages, designs: designs(world).length, adapt: adapt };
  }

  function offerLabel(world, id) {
    try { var c = MC.catalog; return (c.OFFER_LABEL && c.OFFER_LABEL[id]) || str(id).replace(/^pct/, '') + (/^pct/.test(id) ? '% off' : ''); } catch (e) { return str(id); }
  }

  function decide(obs, ctx) {
    var proposals = [], rows = [];
    obs.fixes.forEach(function (f) {
      var lines = f.applied.slice(0, 6).map(function (a) { return { label: a.title, before: 'Problem', after: a.label }; });
      proposals.push({
        kind: 'design-fix', risk: 'low', target: { kind: 'design', id: f.id }, horizon: 0,
        title: 'Fix ' + plural(f.applied.length, 'issue') + ' in “' + f.name + '”',
        rationale: 'The studio check found ' + plural(f.applied.length, 'problem') + ' with a safe one-click fix: ' + f.applied.slice(0, 3).map(function (a) { return a.title.charAt(0).toLowerCase() + a.title.slice(1); }).join('; ') + '. Applying them saves a new version of the design you can undo.' + (f.left ? ' ' + plural(f.left, 'item') + ' will still need a person.' : ''),
        evidence: [{ label: 'Problems with a fix', value: String(f.applied.length) }, { label: 'Left after the fix', value: String(f.left) }],
        impact: null, diff: lines,
        actions: [{ type: 'design/fix', payload: { id: f.id, doc: f.doc } }]
      });
      rows.push({ item: f.name, result: plural(f.applied.length, 'fix') });
    });
    obs.pages.slice(0, Math.max(0, 1 - proposals.length)).forEach(function (p) {
      var d = p.draft;
      proposals.push({
        kind: 'landing-draft', risk: 'low', target: { kind: 'landing', id: d.slug, campaignId: p.campaignId } /* AV2: a new page does not change the (possibly draft) campaign */, horizon: 0, mustQueue: true,
        title: 'Draft a landing page for ' + p.campaignName,
        rationale: p.campaignName + ' runs an offer (' + offerLabel(null, p.offer) + ') and has no landing page, so clicks land on the shop home page. This is a draft built from the approved message and offer; it is not published until you publish it.' + (d.notes.length ? ' ' + d.notes[0] : ''),
        evidence: [{ label: 'Offer', value: offerLabel(null, p.offer) }, { label: 'Sections', value: String(d.blocks.length) }],
        impact: null,
        diff: d.blocks.slice(0, 6).map(function (b) { return { label: b.type.charAt(0).toUpperCase() + b.type.slice(1), before: 'None', after: str(b.headline || b.title || b.text || '').slice(0, 60) || 'Added' }; }),
        actions: [{ type: 'landing/create', payload: { page: { title: d.title, slug: d.slug, messageId: d.messageId, campaignId: d.campaignId, blocks: d.blocks } } }]
      });
      rows.push({ item: p.campaignName, result: 'Landing page draft' });
    });
    if (obs.adapt && !proposals.length) {   /* P8-B */
      var ad = obs.adapt;
      proposals.push({
        kind: 'channel-adapt', risk: 'low', target: { kind: 'message', id: ad.messageId }, horizon: 0,
        title: 'Bring ' + ad.items.length + ' channel ' + (ad.items.length === 1 ? 'version' : 'versions') + ' of “' + ad.name + '” up to date',
        rationale: 'The message changed after its channel versions were made. This adapts it again for ' + ad.items.map(function (i) { return i.label; }).join(', ') + ', inside each channel’s limits. Words the brand kit locks are left alone. You can undo it in one step.',
        evidence: [{ label: 'Channels behind', value: String(ad.items.length) }], impact: null,
        diff: ad.items.reduce(function (a, i) { return a.concat(i.changes.filter(function (c) { return !c.locked; }).slice(0, 2).map(function (c) { return { label: i.label + ': ' + c.label, before: c.before || 'None', after: c.after }; })); }, []).slice(0, 8),
        actions: [{ type: 'p8b/adaptApply', payload: { messageId: ad.messageId, items: ad.items.map(function (i) { return { kind: i.kind, designId: i.designId, design: i.design }; }) } }]
      });
      rows.push({ item: ad.name, result: plural(ad.items.length, 'channel version') + ' adapted' });
    }
    var trace = [{ step: 'observe', text: obs.designs ? 'Ran the studio check on ' + plural(obs.designs, 'saved design') + ' and looked for campaigns with an offer and no landing page.' : 'No saved designs yet. Looked for campaigns with an offer and no landing page.', rows: rows }];
    return { proposals: proposals, insights: [], trace: trace };
  }

  /* ---------------- duties and skills ---------------- */
  function duty(role, def) {
    if (MC.team && typeof MC.team.duty === 'function') MC.team.duty(role, def);
    else { var q = MC._pendingDuties = MC._pendingDuties || []; q.push({ roleId: role, def: def, id: def.id, label: def.label, check: def.check }); }
  }
  function skill(role, def) {
    if (MC.ask && typeof MC.ask.skill === 'function') MC.ask.skill(role, def);
    else { var q = MC._pendingSkills = MC._pendingSkills || []; q.push({ roleId: role, def: def, id: def.id, label: def.label, match: def.match, run: def.run }); }
  }
  duty('designer', { id: 'design-checks', label: 'Designs pass the preview check', check: function (world) {
    var ds = designs(world), L = lint();
    if (!ds.length) return { state: 'not set up', sentence: 'No saved designs yet. Build one in the studio and I will check it on every device.', route: '/templates' };
    if (!L) return { state: 'ok', sentence: plural(ds.length, 'design') + ' saved.', route: '/templates' };
    var bad = ds.filter(function (d) { return L.lint(d, { world: world }).counts.error > 0; }).length;
    var fixable = ds.filter(function (d) { return !!fixesFor(world, d); }).length;
    if (bad) return { state: 'needs you', sentence: plural(bad, 'design') + (bad === 1 ? ' has' : ' have') + ' an error the check cannot fix alone' + (fixable ? '; ' + fixable + ' more have fixes ready' : '') + '.', route: '/templates' };
    if (fixable) return { state: 'watch', sentence: plural(fixable, 'design') + (fixable === 1 ? ' has' : ' have') + ' fixes ready for you to approve.', route: '/approvals' };
    return { state: 'ok', sentence: 'All ' + plural(ds.length, 'design') + ' pass the studio check.', route: '/templates' };
  } });
  duty('designer', { id: 'landing-coverage', label: 'Landing pages for offers', check: function (world) {
    var n = landingDrafts(world).length;
    if (!n) return { state: 'ok', sentence: 'Every campaign with an offer has a landing page.', route: '/landing' };
    return { state: 'watch', sentence: plural(n, 'campaign') + ' with an offer ' + (n === 1 ? 'has' : 'have') + ' no landing page. I can draft ' + (n === 1 ? 'it' : 'them') + '.', route: '/landing' };
  } });

  skill('designer', { id: 'phone-hero', label: 'Make the hero work on phones',
    match: function (t) { t = str(t); return /\b(phones?|mobile|small screens?)\b/i.test(t) && /\b(hero|header|banner|button|layout|design|page)\b/i.test(t) ? 0.9 : (/\b(hero|design|layout)\b/i.test(t) ? 0.4 : 0); },
    run: function (world, ctx) {
      ctx = ctx || {};
      var o = ctx.object || {}, id = o.kind === 'design' ? o.id : (ctx.designId || null);
      var ds = designs(world), d = ds.filter(function (x) { return x.id === id; })[0] || (ds.length === 1 ? ds[0] : null);
      if (!d) {
        if (!ds.length) return { kind: 'question', text: 'Which design should I fix for phones? You have no saved designs yet. Build one in the studio, or open the message you mean.' };
        return { kind: 'question', text: 'Which design should I fix for phones?' };
      }
      var f = fixesFor(world, d);
      if (!f) return { kind: 'answer', text: '“' + (d.name || 'This design') + '” has nothing the studio check can fix on its own. Open it to adjust the hero by hand.', evidence: [{ label: d.name || 'Design', route: '/templates' }] };
      return { kind: 'draft', text: 'I can apply ' + plural(f.applied.length, 'fix') + ' to “' + (d.name || 'this design') + '”: ' + f.applied.slice(0, 3).map(function (a) { return a.label.charAt(0).toLowerCase() + a.label.slice(1); }).join('; ') + '.',
        diff: f.applied.map(function (a) { return { label: a.title, before: 'Problem', after: a.label }; }), apply: { type: 'design/fix', payload: { id: d.id, doc: f.doc } }, evidence: [{ label: d.name || 'Design', route: '/templates' }] };
    } });
  skill('designer', { id: 'landing-from-offer', label: 'A landing page for this offer',
    match: function (t) { t = str(t); return /\blanding page\b/i.test(t) ? 0.9 : (/\b(offer|promo)\b/i.test(t) && /\b(page|build|make)\b/i.test(t) ? 0.5 : 0); },
    run: function (world, ctx) {
      var list = landingDrafts(world), o = (ctx && ctx.object) || {};
      var pick = list.filter(function (x) { return x.campaignId === o.id || x.messageId === o.id; })[0] || list[0];
      if (!pick) return { kind: 'answer', text: 'Every campaign with an offer already has a landing page. Tell me which campaign you mean if you want another.' };
      var d = pick.draft;
      return { kind: 'draft', text: 'A draft landing page for ' + pick.campaignName + ' with ' + plural(d.blocks.length, 'section') + '. It stays a draft until you publish it.',
        diff: d.blocks.map(function (b) { return { label: b.type, before: 'None', after: str(b.headline || b.title || b.text || '').slice(0, 60) || 'Added' }; }),
        apply: { type: 'landing/create', payload: { page: { title: d.title, slug: d.slug, messageId: d.messageId, campaignId: d.campaignId, blocks: d.blocks } } } };
    } });

  MC.runtime.register({
    id: ID, name: 'Designer', short: 'Fixes what the preview check finds in your designs and drafts landing pages for offers. Nothing goes live without you.', icon: 'layout', order: 11,
    cadence: { 'default': 24, min: 6, max: 168, phase: 9 },
    autonomy: { 'default': 'suggest', allowed: ['off', 'suggest', 'autopilot'] },
    autopilotMaxRisk: 'low',
    params: {},
    emits: ['design/fix', 'landing/create', 'p8b/adaptApply'],
    guardrails: ['protectDrafts'],
    notifyDefault: 'changes',
    materiality: { min: 0 },
    horizon: 0,
    observe: observe,
    decide: decide,
    risk: function () { return 'low'; }
  });
})();
