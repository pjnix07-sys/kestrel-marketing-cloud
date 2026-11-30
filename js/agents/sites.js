/* Marketing Cloud - agents for sites (P8-E). No new agent: sites are things the existing team makes.
   Designer           builds a site from a sentence, fixes what breaks on a phone, keeps pages and the menu tidy         skills site-draft, site-phone-fix; duty
   Copy Drafter       writes the search title and description of every page that has none (fills blanks only)           skill site-seo-text; duty
   Reviewer           the gate before a site goes live: claims, consent on forms, accessibility, search basics, links    skill site-check, gate rule, duty
   Experiment Lead    runs a headline test on a page and calls it only when each side has enough visitors             skills site-test-start, site-test-read; duty
   Insight Analyst    says how the site is doing and which page loses people                                           skill site-performance; duty
   Authority: the Designer and Copy Drafter draft alone; publishing is always your decision and needs the Reviewer's pass.
   Pure functions of the world passed in. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  function SS() { return MC.sites; }
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function duty(role, def) {
    if (MC.team && typeof MC.team.duty === 'function') MC.team.duty(role, def);
    else { var q = MC._pendingDuties = MC._pendingDuties || []; q.push({ roleId: role, def: def, id: def.id, label: def.label, check: def.check }); }
  }
  function skill(role, def) {
    if (MC.ask && typeof MC.ask.skill === 'function') MC.ask.skill(role, def);
    else { var q = MC._pendingSkills = MC._pendingSkills || []; q.push({ roleId: role, def: def, id: def.id, label: def.label, match: def.match, run: def.run }); }
  }
  var ROUTE = '/content';
  function pick(world, ctx) {
    var o = (ctx && ctx.object) || {}, list = SS() ? SS().sites(world) : [];
    var s = o.kind === 'site' ? list.filter(function (x) { return x.id === o.id; })[0] : null;
    return s || (ctx && ctx.siteId ? list.filter(function (x) { return x.id === ctx.siteId; })[0] : null) || (list.length ? list[0] : null);
  }
  function need(re, t) { return re.test(str(t)); }

  /* ---------------- Designer ---------------- */
  skill('designer', { id: 'site-draft', label: 'Build a site from a sentence',
    match: function (t) { t = str(t); return /\b(site|website|web site)\b/i.test(t) && /\b(make|build|draft|create|need|want|a|an|for)\b/i.test(t) && !/\b(check|publish|test|seo|search)\b/i.test(t) ? 0.85 : 0; },
    run: function (world, ctx) {
      var text = str(ctx && (ctx.text || ctx.question || ctx.query));
      if (!SS()) return { kind: 'answer', text: 'Sites are not loaded.' };
      if (text.replace(/\W/g, '').length < 8) return { kind: 'question', text: 'What is the site for? For example: “a site for the winter sale with a trail guide sign-up”.' };
      var d = SS().fromBrief(world, text), notes = d.notes || []; delete d.notes;
      return { kind: 'draft', text: 'A draft site, “' + d.name + '”, with ' + plural(SS().pages(d).length, 'page') + ' and a shared header and footer. It is a draft: the Reviewer checks it and you publish it.',
        diff: SS().tree(d).map(function (e) { return { label: e.path, before: 'None', after: e.page.title }; }).concat(notes.map(function (n) { return { label: 'Note', before: '', after: n }; })),
        apply: { type: 'site/create', payload: { site: d } }, evidence: [{ label: 'Sites', route: ROUTE }] };
    } });
  // Pages with a product grid that stay three across on a phone; the fix is one column on tablet-and-down grids.
  function phoneIssues(site) {
    var out = [];
    SS().pages(site).forEach(function (p) {
      var grid = p.blocks.some(function (b) { return b.type === 'products' || b.type === 'list'; }), has = p.bp && p.bp.phone && p.bp.phone.columns;
      if (grid && !has) out.push({ page: p, fix: { phone: Object.assign({}, p.bp && p.bp.phone || {}, { columns: 1 }), tablet: Object.assign({}, p.bp && p.bp.tablet || {}, { columns: 2 }) } });
    });
    return out;
  }
  skill('designer', { id: 'site-phone-fix', label: 'Fix what breaks on a phone',
    match: function (t) { t = str(t); return /\b(phone|mobile|tablet|responsive|breakpoint|small screen)\b/i.test(t) && /\b(site|page)\b/i.test(t) ? 0.9 : 0; },
    run: function (world, ctx) {
      var s = pick(world, ctx); if (!s) return { kind: 'question', text: 'Which site?' };
      var iss = phoneIssues(s);
      if (!iss.length) return { kind: 'answer', text: 'Every page on “' + s.name + '” already has its phone and tablet layout set.', evidence: [{ label: s.name, route: ROUTE }] };
      var f = iss[0];
      return { kind: 'draft', text: plural(iss.length, 'page') + ' on “' + s.name + '” ' + (iss.length === 1 ? 'has' : 'have') + ' a product grid with no phone layout. I will show it in one column on a phone and two on a tablet, starting with “' + f.page.title + '”.',
        diff: [{ label: f.page.title + ' on a phone', before: 'Grid as on desktop', after: 'One column' }, { label: f.page.title + ' on a tablet', before: 'Grid as on desktop', after: 'Two columns' }],
        apply: { type: 'site/pageUpdate', payload: { id: s.id, pageId: f.page.id, patch: { bp: f.fix } } }, evidence: [{ label: s.name, route: ROUTE }] };
    } });
  duty('designer', { id: 'site-health', label: 'Sites are tidy and work on a phone', check: function (world) {
    var list = SS() ? SS().sites(world) : [];
    if (!list.length) return { state: 'not set up', sentence: 'No site yet. Describe one and I will draft it.', route: ROUTE };
    var iss = 0, errs = 0; list.forEach(function (s) { iss += phoneIssues(s).length; errs += SS().lint(world, s).filter(function (x) { return x.level === 'error'; }).length; });
    return errs ? { state: 'needs you', sentence: plural(errs, 'thing') + ' to fix before a site can go live.', route: ROUTE } : iss ? { state: 'watch', sentence: plural(iss, 'page') + ' with a product grid and no phone layout.', route: ROUTE } : { state: 'ok', sentence: plural(list.length, 'site') + ', every page checked for phone and tablet.', route: ROUTE };
  } });

  /* ---------------- Copy Drafter ---------------- */
  function seoNeeded(site) { return SS().pages(site).filter(function (p) { return !p.seo.description || !p.seo.title; }); }
  skill('copy', { id: 'site-seo-text', label: 'Write search titles and descriptions',
    match: function (t) { t = str(t); return /\b(seo|search (title|description|text)|meta description|page title)\b/i.test(t) ? 0.9 : 0; },
    run: function (world, ctx) {
      var s = pick(world, ctx); if (!s) return { kind: 'question', text: 'Which site?' };
      var todo = seoNeeded(s);
      if (!todo.length) return { kind: 'answer', text: 'Every page on “' + s.name + '” already has a search title and description.', evidence: [{ label: s.name, route: ROUTE }] };
      var pages = todo.map(function (p) { var d = SS().seoDraft(s, p); return { pageId: p.id, title: d.title, description: d.description }; });
      return { kind: 'draft', text: 'I wrote search text for ' + plural(todo.length, 'page') + ' from what each page already says. It fills blanks only, so nothing you wrote is changed.',
        diff: pages.map(function (x, i) { return { label: todo[i].title, before: todo[i].seo.description || 'Empty', after: x.description }; }), apply: { type: 'site/seoFill', payload: { id: s.id, pages: pages } }, evidence: [{ label: s.name, route: ROUTE }] };
    } });
  duty('copy', { id: 'site-seo', label: 'Every page has search text', check: function (world) {
    var list = SS() ? SS().sites(world) : [], n = 0; list.forEach(function (s) { n += seoNeeded(s).length; });
    if (!list.length) return { state: 'ok', sentence: 'No sites to write for.', route: ROUTE };
    return n ? { state: 'watch', sentence: plural(n, 'page') + ' with no search description. I can write ' + (n === 1 ? 'it' : 'them') + '.', route: ROUTE } : { state: 'ok', sentence: 'Every page has a search title and description.', route: ROUTE };
  } });

  /* ---------------- Reviewer: the gate ---------------- */
  skill('reviewer', { id: 'site-check', label: 'Check a site before it goes live',
    match: function (t) { t = str(t); return /\b(check|review|audit|ready|compliant|accessib)\w*/i.test(t) && /\b(site|website|pages?)\b/i.test(t) ? 0.85 : 0; },
    run: function (world, ctx) {
      var s = pick(world, ctx); if (!s) return { kind: 'question', text: 'Which site should I check?' };
      var v = SS().reviewVerdict(world, s), fails = v.reasons.filter(function (r) { return r.level === 'fail'; }), notes = v.reasons.filter(function (r) { return r.level !== 'fail'; });
      var text = fails.length ? 'I would send “' + s.name + '” back: ' + fails.slice(0, 3).map(function (r) { return r.text; }).join(' ') : '“' + s.name + '” passes: claims, consent on forms, links and search basics.' + (notes.length ? ' Notes: ' + notes.map(function (r) { return r.text; }).join(' ') : '');
      return { kind: 'answer', text: text, evidence: [{ label: s.name, route: ROUTE }] };
    } });
  if (MC.gates && MC.gates.rule) MC.gates.rule({ id: 'site-review', agentId: 'reviewer', label: 'Site claims and consent', returns: true,
    match: function (w, p) { return ((p && p.actions) || []).some(function (a) { return a && /^site\/(create|update|pageAdd|pageUpdate|seoFill)$/.test(a.type); }); },
    check: function (w, p) {
      var fails = [], banned = (w.guardrails && w.guardrails.brand && w.guardrails.brand.banned) || [];
      ((p && p.actions) || []).forEach(function (a) {
        if (!a || !/^site\/(pageAdd|pageUpdate)$/.test(a.type)) return;
        var blocks = a.type === 'pageAdd' ? a.payload.page && a.payload.page.blocks : a.payload.patch && a.payload.patch.blocks; if (!blocks) return;
        var text = JSON.stringify(blocks).toLowerCase();
        banned.forEach(function (b) { if (b && text.indexOf(String(b).toLowerCase()) >= 0) fails.push({ rule: 'banned', level: 'fail', text: 'This page uses “' + b + '”, which the brand rules do not allow.' }); });
      });
      return fails.length ? { verdict: 'block', text: fails[0].text, reasons: fails } : { verdict: 'ok', text: 'OK' };
    } });
  duty('reviewer', { id: 'site-gate', label: 'Sites are checked before they go live', check: function (world) {
    var list = SS() ? SS().sites(world) : [];
    if (!list.length) return { state: 'ok', sentence: 'No sites to check.', route: ROUTE };
    var waiting = list.filter(function (s) { return !SS().reviewed(s) && (SS().changedSincePublish(world, s) || !SS().isLive(world, s)); });
    return waiting.length ? { state: 'watch', sentence: '“' + waiting[0].name + '” has changes I have not checked yet.', route: ROUTE } : { state: 'ok', sentence: 'Every site that is live or ready has been checked.', route: ROUTE };
  } });

  /* ---------------- Experiment Lead ---------------- */
  skill('experiments', { id: 'site-test-start', label: 'Test a page headline',
    match: function (t) { t = str(t); return /\b(test|a\/b|ab test|try)\b/i.test(t) && /\b(headline|page|hero)\b/i.test(t) ? 0.85 : 0; },
    run: function (world, ctx) {
      var s = pick(world, ctx); if (!s) return { kind: 'question', text: 'Which site?' };
      var running = (s.tests || []).filter(function (t) { return t.status === 'running'; }), busy = {}; running.forEach(function (t) { busy[t.pageId] = 1; });
      var pg = SS().page(s, s.homeId); if (!pg || busy[pg.id]) pg = SS().pages(s).filter(function (p) { return !busy[p.id] && p.blocks.some(function (b) { return b.type === 'hero'; }); })[0];
      if (!pg) return { kind: 'answer', text: 'Every page with a hero already has a test running.', evidence: [{ label: s.name, route: ROUTE }] };
      var hero = pg.blocks.filter(function (b) { return b.type === 'hero'; })[0], alt = hero.headline.length > 40 ? hero.headline.split(/[,:.]/)[0].trim() : hero.headline + ', built to last';
      return { kind: 'draft', text: 'I would test the headline on “' + pg.title + '”: half of visitors see the new one. A test like this needs about ' + SS().testNeeded(world, 0.045).toLocaleString('en-US') + ' visitors on each side, so I will not call it before then.',
        diff: [{ label: 'Headline', before: hero.headline, after: alt }], apply: { type: 'site/testStart', payload: { id: s.id, pageId: pg.id, name: pg.title + ' headline', headline: alt, split: 50 } }, evidence: [{ label: s.name, route: ROUTE }] };
    } });
  skill('experiments', { id: 'site-test-read', label: 'Is this page test conclusive?',
    match: function (t) { t = str(t); return /\b(conclusive|winner|result|is the test|did the test|which headline)\b/i.test(t) && /\b(page|headline|site|test)\b/i.test(t) ? 0.85 : 0; },
    run: function (world, ctx) {
      var s = pick(world, ctx); if (!s) return { kind: 'question', text: 'Which site?' };
      var t = (s.tests || []).filter(function (x) { return x.status === 'running'; })[0];
      if (!t) return { kind: 'answer', text: 'No page test is running on “' + s.name + '”.', evidence: [{ label: s.name, route: ROUTE }] };
      var r = SS().testReadout(world, s, t);
      if (!r.enough) return { kind: 'answer', text: r.text + ' I will not call a winner before then.', evidence: [{ label: s.name, route: ROUTE }] };
      if (r.state === 'same') return { kind: 'answer', text: r.text, evidence: [{ label: s.name, route: ROUTE }] };
      var win = r.state === 'better' ? 'b' : 'a';
      return { kind: 'draft', text: r.text + ' Deciding makes ' + (win === 'b' ? 'the challenger the page’s headline in the draft (publishing it is still your call).' : 'the current headline stay.'), diff: [{ label: 'Winner', before: 'Running', after: win === 'b' ? 'Challenger' : 'Current' }],
        apply: { type: 'site/testDecide', payload: { id: s.id, testId: t.id, winner: win } }, evidence: [{ label: s.name, route: ROUTE }] };
    } });
  duty('experiments', { id: 'site-tests', label: 'Page tests are read honestly', check: function (world) {
    var n = 0, ready = 0, first = '';
    (SS() ? SS().sites(world) : []).forEach(function (s) { (s.tests || []).filter(function (t) { return t.status === 'running'; }).forEach(function (t) { n++; var r = SS().testReadout(world, s, t); if (r.enough && r.state !== 'same') { ready++; first = first || s.name; } }); });
    if (!n) return { state: 'ok', sentence: 'No page tests running.', route: ROUTE };
    return ready ? { state: 'needs you', sentence: plural(ready, 'page test') + ' can be decided.', route: ROUTE } : { state: 'ok', sentence: plural(n, 'page test') + ' collecting. Not enough data yet to call a winner.', route: ROUTE };
  } });

  /* ---------------- Insight Analyst ---------------- */
  skill('analyst', { id: 'site-performance', label: 'How is the site doing?',
    match: function (t) { t = str(t); return /\b(how is|how are|performance|visits|traffic|conversion|doing)\b/i.test(t) && /\b(site|website|page|pages)\b/i.test(t) ? 0.85 : 0; },
    run: function (world, ctx) {
      var s = pick(world, ctx); if (!s) return { kind: 'question', text: 'Which site?' };
      var sum = SS().summary(world, s);
      return { kind: 'answer', text: sum.text + (SS().stats(world, s, 30) ? ' These counts are from the sample workspace.' : ''), evidence: [{ label: s.name, route: ROUTE }] };
    } });
  duty('analyst', { id: 'site-health-read', label: 'Site performance', check: function (world) {
    var list = SS() ? SS().sites(world) : []; if (!list.length) return { state: 'ok', sentence: 'No site yet.', route: ROUTE };
    return { state: 'ok', sentence: SS().summary(world, list[0]).text, route: ROUTE };
  } });
  void need;
})();
