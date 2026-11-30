/* Marketing Cloud - agents for forms (P8-C). No new agent: forms are things the existing team makes.
   Designer          drafts a form from a sentence ("a lead form for the gift guide") and shortens one people leave          skills form-draft, form-shorten
   Reviewer          the gate before a form goes live: the consent wording (specific, unbundled, unticked, privacy link, sender, text opt-out)   skill form-consent-check, gate rule, duty
   Steward           maps each question to a person attribute and refuses a mismatch                                         skill form-map-fields, duty
   Lifecycle Manager wires the follow-up: a program that starts when someone sends the form                                  skill form-wire-followup, duty
   Insight Analyst   reads where people leave and says so in one line                                                          skill form-dropoff, duty
   Authority: the Designer drafts alone; publishing, removing a question and changing consent wording are always your decision (nothing here publishes).
   Pure functions of the world passed in. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  function FM() { return MC.forms; }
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
  function pick(world, ctx) {
    var o = (ctx && ctx.object) || {}, list = FM() ? FM().forms(world) : [];
    var f = o.kind === 'form' ? list.filter(function (x) { return x.id === o.id; })[0] : null;
    return f || (ctx && ctx.formId ? list.filter(function (x) { return x.id === ctx.formId; })[0] : null) || (list.length === 1 ? list[0] : null);
  }
  var ROUTE = '/content';
  if (MC.metrics && MC.forms) MC.metrics.forms = MC.forms.downstream;   // what people did after sending a form: one definition, read by the Results tab

  /* ---------------- Designer ---------------- */
  skill('designer', { id: 'form-draft', label: 'Draft a form from a sentence',
    match: function (t) { t = str(t); return /\b(form|sign.?up|lead form|waitlist|newsletter|subscribe)\b/i.test(t) && /\b(make|build|draft|create|write|need|want|a|an)\b/i.test(t) ? 0.85 : 0; },
    run: function (world, ctx) {
      var text = str(ctx && (ctx.text || ctx.question || ctx.query));
      if (!FM()) return { kind: 'answer', text: 'Forms are not loaded.' };
      if (text.replace(/\W/g, '').length < 8) return { kind: 'question', text: 'What should the form collect, and for what? For example: “a lead form for the gift guide with first name and interests”.' };
      var d = FM().fromBrief(world, text), review = MC.formlogic.reviewVerdict(MC.formlogic.cleanForm(d));
      return { kind: 'draft', text: 'A draft form, “' + d.name + '”, with ' + plural(d.fields.length, 'question') + ' and a consent box that starts unticked. The Reviewer checked the consent wording: ' + (review.verdict === 'pass' ? 'it passes.' : review.reasons.filter(function (r) { return r.level === 'fail'; })[0].text) + ' It stays a draft until you publish it.',
        diff: d.fields.map(function (f) { return { label: f.label, before: 'None', after: MC.formlogic.TYPE_LABEL[f.type] + (f.map ? ', saved to ' + f.map : '') }; }).concat([{ label: 'Consent', before: 'None', after: d.consent.text.slice(0, 70) }]),
        apply: { type: 'form/create', payload: { form: d } }, evidence: [{ label: 'Forms', route: ROUTE }] };
    } });
  skill('designer', { id: 'form-shorten', label: 'Shorten a form people leave',
    match: function (t) { t = str(t); return /\b(shorten|shorter|remove a (field|question)|drop.?off|people leave|too long)\b/i.test(t) && /\bform\b/i.test(t) ? 0.9 : 0; },
    run: function (world, ctx) {
      var f = pick(world, ctx); if (!f) return { kind: 'question', text: 'Which form should I shorten?' };
      var a = FM().analytics(world, f.id, 30), top = a.fields[0], patch = top && top.leaveRate >= 0.2 ? FM().shortenPatch(f, top.field) : null;
      if (!patch) return { kind: 'answer', text: top && top.leaveRate >= 0.2 ? 'People leave at ' + top.label + ', but it is a required question, so I would not remove it.' : '“' + f.name + '” has no question people leave at in a way that is worth a change yet.', evidence: [{ label: f.name, route: ROUTE }] };
      return { kind: 'draft', text: Math.round(top.leaveRate * 100) + '% of people who reach “' + top.label + '” leave there. Removing it makes the form shorter. This changes a live form, so it is your call.',
        diff: [{ label: top.label, before: 'Asked', after: 'Removed' }], apply: { type: 'form/update', payload: { id: f.id, patch: patch } }, evidence: [{ label: f.name, route: ROUTE }] };
    } });
  duty('designer', { id: 'form-drafts', label: 'Forms for what you want to capture', check: function (world) {
    var FMx = FM(), n = FMx ? FMx.forms(world).length : 0;
    if (!n) return { state: 'not set up', sentence: 'No forms yet. Describe one and I will draft it.', route: ROUTE };
    var drafts = FMx.forms(world).filter(function (f) { return f.status === 'draft'; }).length;
    return { state: drafts ? 'watch' : 'ok', sentence: drafts ? plural(drafts, 'form draft') + (drafts === 1 ? ' is' : 's are') + ' waiting for your review.' : plural(n, 'form') + ', none waiting.', route: ROUTE };
  } });

  /* ---------------- Reviewer: the gate ---------------- */
  skill('reviewer', { id: 'form-consent-check', label: 'Check a form’s consent wording',
    match: function (t) { t = str(t); return /\b(consent|opt.?in|permission)\b/i.test(t) && /\b(form|wording|words|box)\b/i.test(t) ? 0.9 : 0; },
    run: function (world, ctx) {
      var f = pick(world, ctx); if (!f) return { kind: 'question', text: 'Which form should I check?' };
      var v = MC.formlogic.reviewVerdict(MC.formlogic.cleanForm(f)), fails = v.reasons.filter(function (r) { return r.level === 'fail'; });
      if (!fails.length) return { kind: 'answer', text: 'The consent wording on “' + f.name + '” passes: unticked box, plain words, privacy link and sender named.' + (v.reasons.length ? ' Notes: ' + v.reasons.map(function (r) { return r.text; }).join(' ') : ''), evidence: [{ label: f.name, route: ROUTE }] };
      return { kind: 'answer', text: 'I would send “' + f.name + '” back: ' + fails.map(function (r) { return r.text; }).join(' '), evidence: [{ label: f.name, route: ROUTE }] };
    } });
  if (MC.gates && MC.gates.rule) MC.gates.rule({ id: 'form-consent', agentId: 'reviewer', label: 'Form consent wording', returns: true,
    match: function (w, p) { return ((p && p.actions) || []).some(function (a) { return a && /^form\/(create|update|publish)$/.test(a.type); }); },
    check: function (w, p) {
      var fails = [], notes = [];
      ((p && p.actions) || []).forEach(function (a) {
        if (!a || !/^form\/(create|update)$/.test(a.type)) return;
        var f = a.type === 'form/create' ? a.payload.form : Object.assign({}, FM().form(w, a.payload.id), a.payload.patch);
        MC.formlogic.consentReview(MC.formlogic.cleanForm(f || {})).forEach(function (r) { (r.level === 'fail' ? fails : notes).push({ rule: r.rule, level: r.level, text: r.text }); });
      });
      if (fails.length) return { verdict: 'block', text: fails[0].text, reasons: fails.concat(notes) };
      return notes.length ? { verdict: 'concern', text: notes[0].text, reasons: notes } : { verdict: 'ok', text: 'OK' };
    } });
  duty('reviewer', { id: 'form-consent', label: 'Consent wording on forms', check: function (world) {
    var bad = FM() ? FM().forms(world).filter(function (f) { return MC.formlogic.reviewVerdict(MC.formlogic.cleanForm(f)).verdict !== 'pass'; }) : [];
    return bad.length ? { state: 'needs you', sentence: plural(bad.length, 'form') + ' ' + (bad.length === 1 ? 'has' : 'have') + ' consent wording I would send back: ' + bad[0].name + '.', route: ROUTE } : { state: 'ok', sentence: 'Every form’s consent wording passes.', route: ROUTE };
  } });

  /* ---------------- Steward: field mapping ---------------- */
  function mapPatch(world, f) {
    var changed = [], fields = f.fields.map(function (x) {
      if (x.map || FM().logic.DISPLAY[x.type] || x.type === 'hidden') return x;
      var m = FM().suggestMap(world, x); if (!m) return x;
      changed.push({ label: x.label, before: 'Not saved anywhere', after: m }); return Object.assign({}, x, { map: m });
    });
    return { fields: fields, changed: changed };
  }
  skill('steward', { id: 'form-map-fields', label: 'Map a form’s questions to people',
    match: function (t) { t = str(t); return /\b(map|mapping|attributes?|save to)\b/i.test(t) && /\b(form|field|question)s?\b/i.test(t) ? 0.9 : 0; },
    run: function (world, ctx) {
      var f = pick(world, ctx); if (!f) return { kind: 'question', text: 'Which form should I map?' };
      var bad = f.fields.map(function (x) { return FM().mappingError(world, x); }).filter(Boolean);
      if (bad.length) return { kind: 'answer', text: 'I will not map this: ' + bad[0], evidence: [{ label: f.name, route: ROUTE }] };
      var p = mapPatch(world, f);
      if (!p.changed.length) return { kind: 'answer', text: 'Every question on “' + f.name + '” that can be saved to a person already is.', evidence: [{ label: f.name, route: ROUTE }] };
      return { kind: 'draft', text: 'I matched ' + plural(p.changed.length, 'question') + ' to person attributes. Answers fill blanks only, so nothing a person already has is overwritten.', diff: p.changed, apply: { type: 'form/update', payload: { id: f.id, patch: { fields: p.fields } } }, evidence: [{ label: f.name, route: ROUTE }] };
    } });
  duty('steward', { id: 'form-mapping', label: 'Form questions saved to the right place', check: function (world) {
    var bad = 0; (FM() ? FM().forms(world) : []).forEach(function (f) { f.fields.forEach(function (x) { if (FM().mappingError(world, x)) bad++; }); });
    return bad ? { state: 'needs you', sentence: plural(bad, 'form question') + ' can’t be saved to the attribute chosen. Open the form to fix it.', route: ROUTE } : { state: 'ok', sentence: 'Every mapped form question matches its attribute.', route: ROUTE };
  } });

  /* ---------------- Lifecycle Manager ---------------- */
  skill('lifecycle', { id: 'form-wire-followup', label: 'Start a journey when someone sends a form',
    match: function (t) { t = str(t); return /\b(welcome|follow.?up|journey|program)\b/i.test(t) && /\b(form|sign.?up|submit)/i.test(t) ? 0.85 : 0; },
    run: function (world, ctx) {
      var f = pick(world, ctx); if (!f) return { kind: 'question', text: 'Which form should start the welcome journey?' };
      var have = FM().programsFor(world, f);
      if (have.length) return { kind: 'answer', text: '“' + f.name + '” already starts ' + have.map(function (c) { return c.name; }).join(', ') + '.', evidence: [{ label: have[0].name, route: '/campaigns' }] };
      return { kind: 'answer', text: 'Nothing starts when someone sends “' + f.name + '”. In Campaigns, add a program and choose “Submits a form” as what starts it, then pick this form. It only takes in people who sent this form, never anyone else.', evidence: [{ label: 'Campaigns', route: '/campaigns' }] };
    } });
  duty('lifecycle', { id: 'form-followup', label: 'Live forms have a follow-up', check: function (world) {
    var live = FM() ? FM().forms(world).filter(function (f) { return f.status === 'live' && f.consent && f.consent.enabled; }) : [], none = live.filter(function (f) { return !FM().programsFor(world, f).length; });
    if (!live.length) return { state: 'ok', sentence: 'No live forms to follow up.', route: ROUTE };
    return none.length ? { state: 'watch', sentence: plural(none.length, 'live form') + ' with nothing that welcomes the people who send ' + (none.length === 1 ? 'it' : 'them') + ': ' + none[0].name + '.', route: ROUTE } : { state: 'ok', sentence: 'Every live form starts a follow-up.', route: ROUTE };
  } });

  /* ---------------- Insight Analyst ---------------- */
  skill('analyst', { id: 'form-dropoff', label: 'Where do people leave a form?',
    match: function (t) { t = str(t); return /\b(leave|drop.?off|abandon|finish|conversion|complete)\b/i.test(t) && /\bform\b/i.test(t) ? 0.9 : 0; },
    run: function (world, ctx) {
      var f = pick(world, ctx); if (!f) return { kind: 'question', text: 'Which form?' };
      var a = FM().analytics(world, f.id, 30), top = a.fields[0];
      if (!a.views) return { kind: 'answer', text: 'Not enough data yet: “' + f.name + '” has no views in the last 30 days.', evidence: [{ label: f.name, route: ROUTE }] };
      return { kind: 'answer', text: plural(a.submits, 'person', 'people') + ' sent “' + f.name + '” from ' + a.views + ' views in 30 days (' + Math.round((a.conversion || 0) * 100) + '%, submits divided by views).' + (top ? ' The biggest drop is at ' + top.label + ': ' + Math.round(top.leaveRate * 100) + '% of people who reach it leave.' : ''), evidence: [{ label: f.name, route: ROUTE }] };
    } });
  duty('analyst', { id: 'form-health', label: 'Form health', check: function (world) {
    if (!FM()) return { state: 'ok', sentence: 'Forms are not loaded.', route: ROUTE };
    var s = FM().summary(world);
    return { state: s.lead ? 'watch' : 'ok', sentence: s.text, route: ROUTE };
  } });
})();
