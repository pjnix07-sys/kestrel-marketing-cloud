/* Marketing Cloud - Data Architect agent (Phase 8, lane P8D; docs/research/data-management.md section 10). Owns the data model (objects, fields,
   relationships, computed traits), source mappings, identity rules, tracking contracts and destination mappings. The Data & Deliverability
   Steward watches whether the data is healthy; the Architect builds and changes it.
   Every output is a reviewable diff: a proposal with the sample rows before and after, the evidence and what it is least sure of. It never
   publishes a model change on its own, never sets a sensitivity label (new fields start Unreviewed until a person reviews them), and runs
   rules-first so it works with Claude disconnected; the answer says which brain wrote it. Pure functions of the world it is given. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var ID = 'architect', ROLE = 'architect';

  function DM() { return MC.datamodel; }
  function num(x) { return MC.fmt && MC.fmt.num ? MC.fmt.num(Math.round(x)) : String(Math.round(x)); }
  function plural(n, a, b) { return num(n) + ' ' + (n === 1 ? a : (b || a + 's')); }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function sorted(o) { return Object.keys(o || {}).sort(); }

  /* ---------------- proposals ---------------- */
  function observe(world, ctx) {
    var d = DM();
    if (!d) return { tick: ctx.tick, coverage: [], unreviewed: [] };
    return { tick: ctx.tick, coverage: d.coverage(world), unreviewed: d.governance(world).unreviewed.map(function (a) { return { ref: a.ref, name: a.name, type: a.type, key: a.key, object: a.object }; }),
      mapped: sorted(d.slice(world).maps), draft: !!d.slice(world).draft };
  }

  // Sample rows the proposal was made from. Captured in the proposal so a replay never calls a source.
  var SAMPLE_ROWS = {
    'sample-store': [{ total_price: '58.00', email: 'Ada@Example.com', sku: 'p-trail-boot' }, { total_price: '129.50', email: ' sam@example.com ', sku: 'p-day-pack' }, { total_price: '', email: 'not-an-email', sku: 'p-lantern' }]
  };

  function mappingProposal(world, group, out, trace) {
    var d = DM(), srcId = group.source, src = d.sources(world).filter(function (s) { return s.id === srcId; })[0];
    if (!src || src.mapped) return;
    var stream = src.streams[0], target = stream.target;
    var fields = d.proposeMapping(world, target, src.fields).map(function (f) {
      // the store's second stream (orders) is where an order total lives
      if (f.from === 'total_price' && !f.to) f = { from: f.from, to: 'orders.total', transform: 'number', confidence: 0.7, note: 'Looks like the order total under another name; check the sample.' };
      if (f.from === 'sku') f = { from: f.from, to: 'products.id', transform: 'trim', confidence: 0.7, note: 'A SKU identifies a product; check the sample.' };
      if (f.to === 'people.email' || f.from === 'email') f = { from: f.from, to: 'people.email', transform: 'email', confidence: 0.95, note: 'Same name. Emails are lower-cased and trimmed.' };
      return f;
    });
    var rows = SAMPLE_ROWS[srcId] || [], pv = d.previewMapping(world, fields, rows, 3);
    var least = fields.filter(function (f) { return f.confidence < 0.9; }).map(function (f) { return f.from; });
    var arrives = src.drift.length ? plural(src.drift.length, 'field changed', 'fields changed') + ' at the source' : plural(fields.length, 'field arrives', 'fields arrive') + ' and ' + (fields.length === 1 ? 'is' : 'are') + ' not mapped';
    out.push({
      kind: 'map-source', risk: 'medium', mustQueue: true, horizon: 72,
      target: { kind: 'source', id: srcId },
      title: 'Map ' + src.name + ' fields into the model',
      rationale: arrives + '. I matched each to an attribute by name and then by a short synonym list, and tried the mapping on three sample rows. Nothing changes until you approve.',
      evidence: [{ label: 'Source', value: src.name }, { label: 'Fields mapped', value: fields.filter(function (f) { return f.to; }).length + ' of ' + fields.length },
        { label: 'Least sure about', value: least.length ? least.join(', ') : 'nothing' }, { label: 'Sample rows tried', value: pv.length + ' (values stay on this screen, never in a prompt)' },
        { label: 'Brain', value: 'Rules (works without Claude)' }],
      impact: { metric: 'fields modelled', unit: '#', delta: fields.filter(function (f) { return f.to; }).length, lo: Math.max(1, fields.length - 1), hi: fields.length, horizonDays: 3 },
      actions: [{ type: 'map/set', payload: { source: srcId, stream: stream.name, target: target, fields: fields.map(function (f) { return { from: f.from, to: f.to, transform: f.transform, confidence: f.confidence }; }), conflict: 'newest' } }],
      diff: fields.map(function (f) { return { label: f.from, before: 'Not mapped', after: (f.to || 'left out') + (f.transform && f.transform !== 'none' ? ' (' + f.transform + ')' : '') + ' · ' + Math.round(f.confidence * 100) + '% sure' }; })
    });
    trace.push({ step: 'decide', text: 'Matched ' + src.name + '’s fields to the model and drafted a mapping with before and after rows for you to check.' });
  }

  function labelProposal(world, field, out, trace) {
    var d = DM(), a = d.attribute(world, field.ref); if (!a || a.label !== 'unreviewed') return;
    var key = a.key, look = /(email|phone|name|address|birth|dob)/.test(key) ? 'personal' : /(health|card|salary|lat|lng)/.test(key) ? 'sensitive' : 'public';
    var purposes = look === 'personal' ? ['marketing_email'] : [];
    out.push({
      kind: 'label-field', risk: 'medium', mustQueue: true, horizon: 72,
      target: { kind: 'field', id: a.ref },
      title: 'Review “' + a.name + '” as ' + (look === 'public' ? 'not sensitive' : look),
      rationale: 'New fields start Unreviewed and cannot be used until a person reviews them. I suggest ' + look + ' because of the field name (“' + a.key + '”) and its type. I never approve a label myself: the Brand & Compliance Reviewer checks it first.',
      evidence: [{ label: 'Field', value: a.ref }, { label: 'Type', value: a.type }, { label: 'Suggested', value: look }, { label: 'Brain', value: 'Rules (works without Claude)' }],
      impact: { metric: 'fields usable', unit: '#', delta: 1, lo: 1, hi: 1, horizonDays: 1 },
      actions: [{ type: 'label/set', payload: { ref: a.ref, label: look, purposes: purposes } }],
      diff: [{ label: a.name, before: 'Unreviewed (cannot be used)', after: (look === 'public' ? 'Not sensitive' : look === 'personal' ? 'Personal' : 'Sensitive') + (purposes.length ? ' · marketing email' : '') }]
    });
    trace.push({ step: 'decide', text: 'Suggested a sensitivity label for ' + a.name + ' and left the decision to you.' });
  }

  /* P9-E (G-7): three standing proposals. Each is a reviewable diff a person approves; none applies itself. */
  function contractProposal(world, src, out, trace) {
    var d = DM(), cv = d.contractView(world, src.id); if (cv.state !== 'proposed') return;
    var rules = Object.keys(cv.rules);
    out.push({
      kind: 'set-contract', risk: 'low', mustQueue: true, horizon: 72, target: { kind: 'source', id: src.id },
      title: 'Hold back bad rows from ' + src.name,
      rationale: 'I read ' + plural(cv.rows, 'row') + ' from ' + src.name + ' and wrote down what a good row looks like: ' + plural(rules.length, 'rule') + '. Rows that break a rule wait in the reject queue instead of reaching audiences. ' + (cv.needsDecision.length ? 'These columns mix types, so I marked them for you to decide: ' + cv.needsDecision.join(', ') + '.' : 'Every column kept one type.'),
      evidence: [{ label: 'Source', value: src.name }, { label: 'Rows read', value: String(cv.rows) }, { label: 'Rules', value: rules.join(', ') }, { label: 'Enforcement', value: 'Quarantine: invalid rows are held, the rest goes in' }, { label: 'Brain', value: 'Rules (works without Claude)' }],
      impact: { metric: 'rows checked at the door', unit: '#', delta: cv.rows, lo: 1, hi: cv.rows, horizonDays: 3 },
      actions: [{ type: 'contract/set', payload: { source: src.id, enforcement: 'quarantine', rules: cv.rules } }],
      diff: rules.map(function (k) { var r = cv.rules[k]; return { label: k, before: 'No rule', after: r.type + (r.required ? ', always present' : '') + (r.unique ? ', unique' : '') }; })
    });
    trace.push({ step: 'decide', text: 'Wrote a contract for ' + src.name + ' from the rows it sends and left the yes to you.' });
  }
  function retentionProposal(world, out, trace) {
    var d = DM(), cur = (world.admin && world.admin.retention) || {}; if (Object.keys(cur).length) return;
    var rows = d.retention(world), pol = {}; rows.forEach(function (r) { pol[r.key] = r.suggest; });
    out.push({
      kind: 'set-retention', risk: 'medium', mustQueue: true, horizon: 168, target: { kind: 'workspace', id: 'retention' },
      title: 'Stop keeping records forever',
      rationale: 'No retention limit is set, so every event, send and error is kept until someone deletes it. I suggest limits that keep a year of events and half a year of sends. The dry run shows what each limit would delete today. Consent records are never deleted.',
      evidence: rows.map(function (r) { return { label: r.label, value: r.suggest + ' days' + (r.wouldRemoveAtSuggest === null ? '' : ', would delete ' + r.wouldRemoveAtSuggest + ' today') }; }).concat([{ label: 'Brain', value: 'Rules (works without Claude)' }]),
      impact: { metric: 'kinds of record with a limit', unit: '#', delta: rows.length, lo: rows.length, hi: rows.length, horizonDays: 7 },
      actions: [{ type: 'admin/retention', payload: { policy: pol } }],
      diff: rows.map(function (r) { return { label: r.label, before: 'Kept forever', after: 'Kept ' + r.suggest + ' days' }; })
    });
    trace.push({ step: 'decide', text: 'Proposed retention limits with a dry run; nothing is deleted until you approve.' });
  }
  function driftProposal(world, src, out, trace) {
    var dr = (src.drift || [])[0]; if (!dr) return;
    var renamed = dr.kind === 'renamed';
    out.push({
      kind: 'resolve-drift', risk: 'medium', mustQueue: true, horizon: 72, target: { kind: 'source', id: src.id },
      title: renamed ? src.name + ' renamed “' + dr.field + '” to “' + dr.to + '”' : src.name + ' ' + (dr.kind === 'gone' ? 'stopped sending “' + dr.field + '”' : 'started sending “' + dr.field + '”'),
      rationale: renamed ? 'The old field and the new one look like the same thing (same position, similar values). If I map the new name to where the old one went, ' + ((dr.usedBy || []).length ? (dr.usedBy || []).join(' and ') + ' keep' : 'everything that reads it keeps') + ' working.' : 'I would ' + (dr.kind === 'gone' ? 'leave it out and tell you what read it' : 'add it as an Unreviewed field you can label') + '.',
      evidence: [{ label: 'Source', value: src.name }, { label: 'Change', value: dr.kind }, { label: 'Read by', value: (dr.usedBy || []).length ? dr.usedBy.join(', ') : 'nothing yet' }, { label: 'Brain', value: 'Rules (works without Claude)' }],
      impact: { metric: 'fields kept working', unit: '#', delta: Math.max(1, (dr.usedBy || []).length), lo: 1, hi: Math.max(1, (dr.usedBy || []).length), horizonDays: 3 },
      actions: [{ type: 'connection/driftResolve', payload: renamed ? { id: dr.id, decision: 'map', to: dr.to } : { id: dr.id, decision: dr.kind === 'gone' ? 'ignore' : 'accept' } }],
      diff: [{ label: dr.field, before: dr.kind === 'new' ? 'Not in the model' : 'Mapped', after: renamed ? 'Mapped to ' + dr.to : dr.kind === 'gone' ? 'Left out' : 'Accepted as Unreviewed' }]
    });
    trace.push({ step: 'decide', text: 'Proposed how to handle the change in ' + src.name + '.' });
  }

  function decide(obs, ctx) {
    var proposals = [], trace = [], d = DM(), world = ctx.world;
    trace.push({ step: 'observe', text: d ? 'Compared what flows in with the model: ' + plural(obs.coverage.length, 'field') + ' not modelled, ' + plural(obs.unreviewed.length, 'field') + ' waiting for a label.' : 'The data model is not available.' });
    if (!d) return { proposals: [], insights: [], trace: trace };
    var seen = {};
    obs.coverage.forEach(function (c) { if (!seen[c.source]) { seen[c.source] = 1; mappingProposal(world, c, proposals, trace); } });
    obs.unreviewed.slice(0, 2).forEach(function (f) { labelProposal(world, f, proposals, trace); });
    d.sources(world).filter(function (x) { return x.status !== 'Broken'; }).slice(0, 4).forEach(function (x) { driftProposal(world, x, proposals, trace); });
    var cp = 0; d.sources(world).forEach(function (x) { if (cp < 1 && x.status !== 'Broken' && d.contractView(world, x.id).state === 'proposed') { contractProposal(world, x, proposals, trace); cp++; } });
    retentionProposal(world, proposals, trace);
    if (!proposals.length) trace.push({ step: 'decide', text: 'The model covers what arrives and every field has a label; nothing to propose.' });
    return { proposals: proposals, insights: [], trace: trace };
  }

  MC.runtime.register({
    id: ID, name: 'Data Architect', short: 'Builds the data model: maps what arrives, proposes changes as diffs and asks before anything is published or labelled.', icon: 'architect', order: 11,
    cadence: { 'default': 24, min: 6, max: 168, phase: 5 },
    autonomy: { 'default': 'suggest', allowed: ['off', 'suggest'] },   /* never autopilot: building the model is always a request */
    autopilotMaxRisk: 'low',
    params: {},
    emits: ['map/set', 'label/set', 'admin/retention', 'connection/driftResolve', 'model/define-object', 'model/add-field', 'model/relate', 'model/publish', 'contract/set', 'identity/rule'],
    guardrails: ['consent'],
    notifyDefault: 'changes',
    materiality: { metric: 'fields modelled', min: 1 },
    horizon: 72,
    observe: observe,
    decide: decide,
    risk: function () { return 'medium'; }
  });

  /* ---------------- review gates: a second pair of eyes (builder proposes, others check) ---------------- */
  function hasType(p, re) { return ((p && p.actions) || []).some(function (a) { return a && re.test(a.type); }); }
  if (MC.gates && MC.gates.rule) {
    MC.gates.rule({ id: 'data-label', agentId: 'reviewer', label: 'Consent and purposes check',
      match: function (w, p) { return hasType(p, /^(label\/set)$/); },
      check: function (w, p) {
        var bad = [];
        ((p.actions || [])).forEach(function (a) {
          if (a.type !== 'label/set' || !a.payload) return;
          if (a.payload.label === 'personal' && !(a.payload.purposes || []).length) bad.push('“' + a.payload.ref + '” is Personal but has no purpose, so nothing may use it.');
          if (a.payload.label === 'sensitive') bad.push('“' + a.payload.ref + '” would be Sensitive: confirm who may see it.');
        });
        return bad.length ? { verdict: 'concern', text: bad[0], reasons: bad.map(function (t) { return { rule: 'data-label', level: 'note', text: t }; }) } : { verdict: 'ok', text: 'OK' };
      } });
    MC.gates.rule({ id: 'data-metric', agentId: 'analyst', label: 'Metric definitions check',
      match: function (w, p) { return hasType(p, /^map\/set$/) && ((p.actions || [])[0].payload.fields || []).some(function (f) { return /^orders\.total$|^people\.(spend|aov|orders)$/.test(f.to || ''); }); },
      check: function (w, p) {
        return { verdict: 'concern', text: 'This mapping feeds revenue and order value. Check the number against the store before you approve, so the dictionary stays consistent.',
          reasons: [{ rule: 'data-metric', level: 'note', text: 'Feeds revenue and average order value (MC.dict).' }] };
      } });
    MC.gates.rule({ id: 'data-impact', agentId: 'lifecycle', label: 'Journey impact check',
      match: function (w, p) { return hasType(p, /^(model\/remove-field|model\/remove-object|map\/set)$/); },
      check: function (w, p) {
        var d = DM(), hits = [];
        ((p.actions || [])).forEach(function (a) {
          if (a.type === 'model/remove-field' && a.payload) { var im = d.impact(w, a.payload.ref); if (im.journeys.length) hits.push(im.journeys[0].name); }
        });
        return hits.length ? { verdict: 'block', text: 'A journey (' + hits[0] + ') uses a field this removes.' } : { verdict: 'ok', text: 'OK' };
      } });
  }

  /* ---------------- standing duties ---------------- */
  function duty(def) { var d = Object.assign({}, def); if (MC.team && typeof MC.team.duty === 'function') MC.team.duty(ROLE, d); else (MC._pendingDuties = MC._pendingDuties || []).push({ roleId: ROLE, def: d }); }
  function skill(def) { if (MC.ask && typeof MC.ask.skill === 'function') MC.ask.skill(ROLE, def); else (MC._pendingSkills = MC._pendingSkills || []).push({ roleId: ROLE, skill: def }); }
  function R(route, focus) { return { route: route, focus: focus }; }

  duty({ id: 'coverage', label: 'Model coverage', check: function (world) {
    var d = DM(), c = d.coverage(world), draft = d.slice(world).draft;
    if (draft) { var df = d.diff(world); return { state: 'needs you', sentence: 'A model change is waiting to be published: ' + d.diffText(df) + '.', route: R('data', { tab: 'model' }) }; }
    if (c.length) return { state: 'watch', sentence: plural(c.length, 'field arrives', 'fields arrive') + ' from your sources and ' + (c.length === 1 ? 'is' : 'are') + ' not modelled yet.', route: R('data', { tab: 'sources' }) };
    return { state: 'ok', sentence: 'Everything that arrives is in the model.', route: R('data', { tab: 'model' }) };
  } });
  duty({ id: 'mapping', label: 'Mapping upkeep', check: function (world) {
    var d = DM(), src = d.sources(world), drifted = src.filter(function (s) { return s.drift.length; }), unmapped = src.filter(function (s) { return !s.mapped && s.fields.length; });
    if (drifted.length) return { state: 'needs you', sentence: drifted[0].name + ': ' + plural(drifted[0].drift.length, 'field') + ' changed at the source. I can propose the new mapping.', route: R('data', { tab: 'sources' }) };
    if (unmapped.length) return { state: 'watch', sentence: plural(unmapped.length, 'source has', 'sources have') + ' no saved mapping yet.', route: R('data', { tab: 'sources' }) };
    return { state: 'ok', sentence: 'Every source with fields has a saved mapping.', route: R('data', { tab: 'sources' }) };
  } });
  duty({ id: 'contracts', label: 'Contract upkeep', check: function (world) {
    var d = DM(), none = d.sources(world).filter(function (s) { return d.contractView(world, s.id).state === 'proposed'; });
    if (none.length) return { state: 'watch', sentence: 'I have written rules for ' + plural(none.length, 'source') + ' from the rows they send. They are not enforced until you accept them.', route: R('data', { tab: 'quality' }) };
    return { state: 'ok', sentence: 'Every source has a contract.', route: R('data', { tab: 'quality' }) };
  } });
  duty({ id: 'labels', label: 'Label hygiene', check: function (world) {
    var g = DM().governance(world);
    if (g.unreviewed.length) return { state: 'needs you', sentence: plural(g.unreviewed.length, 'field is', 'fields are') + ' Unreviewed and cannot be used until you label ' + (g.unreviewed.length === 1 ? 'it' : 'them') + '.', route: R('data', { tab: 'governance' }) };
    if (g.noPurpose.length) return { state: 'watch', sentence: plural(g.noPurpose.length, 'Personal field has', 'Personal fields have') + ' no purpose, so nothing may use ' + (g.noPurpose.length === 1 ? 'it' : 'them') + '.', route: R('data', { tab: 'governance' }) };
    return { state: 'ok', sentence: 'Every field has a label.', route: R('data', { tab: 'governance' }) };
  } });
  duty({ id: 'identity', label: 'Identity tuning', check: function (world) {
    var s = DM().identitySummary(world);
    if (!s.available) return { state: 'ok', sentence: 'Not enough data yet: the sample has no email addresses to match. Rules are the defaults (email and ID unique, phone not).', route: R('data', { tab: 'identity' }) };
    return s.candidates.length ? { state: 'needs you', sentence: plural(s.candidates.length, 'possible duplicate') + ' to review.', route: R('data', { tab: 'identity' }) } : { state: 'ok', sentence: 'No possible duplicates to review.', route: R('data', { tab: 'identity' }) };
  } });
  duty({ id: 'lineage', label: 'Lineage and impact', check: function (world) {
    var d = DM(), n = 0;
    d.objects(world).forEach(function (o) { d.attributes(world, o.key).forEach(function (a) { if (d.usedByCount(d.usedBy(world, a.ref))) n++; }); });
    return { state: 'ok', sentence: plural(n, 'field is', 'fields are') + ' read by audiences, journeys or metrics; I check each before a change.', route: R('data', { tab: 'model' }) };
  } });

  /* ---------------- on request ---------------- */
  var NOUN_TEMPLATE = { return: 'returns', returns: 'returns', subscription: 'subscriptions', subscriptions: 'subscriptions', store: 'stores', stores: 'stores', review: 'reviews', reviews: 'reviews' };
  function slug(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^([0-9])/, 'f_$1').slice(0, 40); }
  function titleOf(s) { s = String(s || '').trim(); return s.charAt(0).toUpperCase() + s.slice(1); }
  function brain() { return 'Rules'; }

  // "add returns to the model", "we also sell subscriptions"
  skill({ id: 'add-object', label: 'Add returns to the model',
    match: function (text) { var t = String(text || '').toLowerCase(); return /\b(add|track|model|we also sell|start tracking)\b/.test(t) && /\b(return|returns|subscription|subscriptions|store|stores|review|reviews)\b/.test(t) ? 0.9 : 0; },
    run: function (world, ctx) {
      var d = DM(), t = String((ctx && ctx.text) || '').toLowerCase(), hit = null;
      Object.keys(NOUN_TEMPLATE).forEach(function (k) { if (!hit && new RegExp('\\b' + k + '\\b').test(t)) hit = NOUN_TEMPLATE[k]; });
      var tpl = hit ? d.template(hit) : null;
      if (!tpl) return { kind: 'answer', text: 'I can add Returns, Subscriptions, Stores or Reviews from a template. Which one?', evidence: [{ label: 'Open the model', route: 'data', focus: { tab: 'model' } }] };
      if (d.objects(world).some(function (o) { return o.key === tpl.key; })) return { kind: 'answer', text: tpl.name + ' is already in the model.', evidence: [{ label: 'Open the model', route: 'data', focus: { tab: 'model' } }] };
      return { kind: 'draft', text: 'I would add ' + tpl.name + ' (' + tpl.blurb.toLowerCase() + ') with ' + plural(tpl.fields.length, 'field') + (tpl.relate ? ' linked to ' + tpl.relate.to : '') + '. New fields start Unreviewed; you review them before anything uses them. It stays a draft until you publish.',
        diff: tpl.fields.map(function (f) { return { label: f.name, before: 'Not in the model', after: f.type + (f.required ? ', required' : '') }; }),
        apply: { type: 'model/define-object', payload: { key: tpl.key, name: tpl.name, template: tpl.id } }, then: { route: 'data', focus: { tab: 'model' } }, brain: brain() };
    } });
  // "add a loyalty tier attribute from Shopify tags"
  skill({ id: 'add-field', label: 'Add a loyalty tier from Shopify tags',
    match: function (text) { var t = String(text || '').toLowerCase(); return /\b(add|create|make)\b/.test(t) && /\b(attribute|field|property|trait)\b/.test(t) && !/\bcomputed\b/.test(t) ? 0.85 : 0; },
    run: function (world, ctx) {
      var t = String((ctx && ctx.text) || ''), m = /add (?:a |an |the )?(.+?) (?:attribute|field|property)(?: from (.+?))?[.?!]?$/i.exec(t.trim());
      if (!m) return { kind: 'answer', text: 'Say it like “add a loyalty tier attribute from Shopify tags”.', evidence: [] };
      var name = titleOf(m[1].trim()), key = slug(m[1]), from = m[2] ? m[2].trim() : null, d = DM();
      if (d.attribute(world, 'people.' + key)) return { kind: 'answer', text: 'People already has “' + d.attribute(world, 'people.' + key).name + '”.', evidence: [{ label: 'Open the model', route: 'data', focus: { tab: 'model' } }] };
      var type = /\b(tier|status|type|segment|level|group|plan)\b/i.test(name) ? 'enum' : /\b(count|number|score|points|total)\b/i.test(name) ? 'number' : /\b(date|at|since)\b/i.test(name) ? 'datetime' : /^(is|has|can)\b/i.test(name) ? 'boolean' : 'text';
      var payload = { object: 'people', key: key, name: name, type: type, description: name + (from ? ', read from ' + from : '') + '.', source: from ? from.toLowerCase() : 'you' };
      if (type === 'enum') payload.enum = ['bronze', 'silver', 'gold'];
      var line = 'I would add “' + name + '” to People as ' + (type === 'enum' ? 'one of bronze, silver, gold' : 'a ' + type) + (from ? ' and fill it from ' + from + ' on each sync (a tag such as tier:gold would set it)' : '') + '. It starts Unreviewed, so nothing can use it until you label it, and it stays a draft until you publish.';
      return { kind: 'draft', text: line, diff: [{ label: name, before: 'Not in the model', after: type + ', Unreviewed' }], apply: { type: 'model/add-field', payload: payload }, then: { route: 'data', focus: { tab: 'model' } }, brain: brain() };
    } });
  // "where does this number come from?"
  skill({ id: 'lineage', label: 'Where does this number come from?',
    match: function (text) { var t = String(text || '').toLowerCase(); return /\b(where|how)\b.*\b(come|comes|from|calculated|worked out)\b/.test(t) || /\blineage\b/.test(t) ? 0.85 : 0; },
    run: function (world, ctx) {
      var d = DM(), t = String((ctx && ctx.text) || '').toLowerCase(), best = null, bestN = 0;
      d.objects(world).forEach(function (o) { d.attributes(world, o.key).forEach(function (a) {
        var n = (t.indexOf(a.name.toLowerCase()) >= 0 ? 3 : 0) + (t.indexOf(a.key.replace(/_/g, ' ')) >= 0 ? 2 : 0) + (t.indexOf(a.key) >= 0 ? 1 : 0);
        if (n > bestN) { best = a; bestN = n; }
      }); });
      if (!best && MC.dict && MC.dict.ids) {
        var mid = null; MC.dict.ids().forEach(function (id) { var m = MC.dict.get(id, world); if (m && !mid && t.indexOf(m.name.toLowerCase()) >= 0) mid = id; });
        if (mid) { var ln = MC.dict.lineage(world, mid); return { kind: 'answer', text: ln.text || ln.name, evidence: [{ label: 'Data sources', route: 'data', focus: { tab: 'sources' } }], brain: brain() }; }
      }
      if (!best) return { kind: 'answer', text: 'Name a field or a number and I will trace it, for example “where does lifetime spend come from?”.', evidence: [{ label: 'Open the model', route: 'data', focus: { tab: 'model' } }] };
      var ln2 = d.lineage(world, best.ref);
      return { kind: 'answer', text: ln2.text, evidence: [{ label: 'Open ' + best.name, route: 'data', focus: { tab: 'model', field: best.ref } }], brain: brain() };
    } });
  // "what breaks if I remove ...?"
  skill({ id: 'impact', label: 'What breaks if I remove this field?',
    match: function (text) { var t = String(text || '').toLowerCase(); return /\b(remove|delete|drop|change)\b/.test(t) && /\b(field|attribute|object|break|breaks|affect)\b/.test(t) && /\b(break|breaks|affect|impact|happen|what)\b/.test(t) ? 0.85 : 0; },
    run: function (world, ctx) {
      var d = DM(), t = String((ctx && ctx.text) || '').toLowerCase(), hit = null;
      d.objects(world).forEach(function (o) { d.attributes(world, o.key).forEach(function (a) { if (!hit && (t.indexOf(a.name.toLowerCase()) >= 0 || t.indexOf(a.key) >= 0)) hit = a; }); });
      if (!hit) return { kind: 'answer', text: 'Name the field, for example “what breaks if I remove last order days?”.', evidence: [] };
      var im = d.impact(world, hit.ref);
      return { kind: 'answer', text: im.text + (im.blocking.length ? ' A live journey (' + im.blocking[0].name + ') uses it, so a removal would be blocked until that journey is edited.' : ''), evidence: [{ label: 'Open ' + hit.name, route: 'data', focus: { tab: 'model', field: hit.ref } }], brain: brain() };
    } });
  // "make a computed trait: days since last order"
  skill({ id: 'trait', label: 'Make a computed trait',
    match: function (text) { var t = String(text || '').toLowerCase(); return /\b(computed|calculated)\b.*\b(trait|attribute|field)\b/.test(t) || /\btrait\b.*\bdays since\b/.test(t) ? 0.85 : 0; },
    run: function (world, ctx) {
      var t = String((ctx && ctx.text) || '').toLowerCase(), fn = /days since/.test(t) ? 'days_since' : /\bcount\b|how many/.test(t) ? 'count' : /\bsum\b|total/.test(t) ? 'sum' : /\bfirst\b/.test(t) ? 'first' : 'last';
      var m = /(?:days since|count of|sum of|first|last)\s+([a-z ]+?)\s*$/.exec(t.replace(/[.?!]+$/, '')), of = m ? m[1].trim() : 'order';
      var key = slug(fn + '_' + of), name = titleOf(fn.replace('_', ' ') + ' ' + of);
      return { kind: 'draft', text: 'I would define “' + name + '” as ' + fn.replace('_', ' ') + ' of ' + of + ' for each person. It resolves through the metric dictionary, so a report, an audience and an agent read the same number.',
        diff: [{ label: name, before: 'Not defined', after: fn.replace('_', ' ') + ' of ' + of }], apply: { type: 'model/trait', payload: { key: key, name: name, fn: fn, of: of } }, then: { route: 'data', focus: { tab: 'model' } }, brain: brain() };
    } });
  // "connect this file": infer from rows the page passes in (a CSV the person picked, or a source sample)
  skill({ id: 'infer', label: 'Connect this file',
    match: function (text, ctx) { return ctx && Array.isArray(ctx.rows) && ctx.rows.length ? 0.95 : (/\b(connect|import|load)\b.*\b(file|csv|sheet|table)\b/.test(String(text || '').toLowerCase()) ? 0.6 : 0); },
    run: function (world, ctx) {
      var d = DM();
      if (!ctx || !Array.isArray(ctx.rows) || !ctx.rows.length) return { kind: 'answer', text: 'Choose a file on the Sources tab and I will read its columns, guess the types and propose a model.', evidence: [{ label: 'Open Sources', route: 'data', focus: { tab: 'sources' } }] };
      var inf = d.infer(ctx.rows), key = slug(ctx.name || 'imported'), name = titleOf(String(ctx.name || 'Imported rows').replace(/[_-]+/g, ' '));
      var fields = inf.fields.map(function (f) { return { key: f.key, name: f.name, type: f.type, enum: f.values || undefined, required: f.fill === 1 }; });
      return { kind: 'draft', text: 'I read ' + plural(inf.rows, 'row') + ' and found ' + plural(inf.fields.length, 'column') + '. ' + (inf.primaryKey ? '“' + inf.primaryKey + '” is unique in every row, so I would use it as the key. ' : 'No column is unique in every row, so you need to pick a key. ') +
        (inf.mixed.length ? 'These columns mix types and need your decision: ' + inf.mixed.join(', ') + '. ' : '') + 'New fields start Unreviewed.',
        diff: inf.fields.map(function (f) { return { label: f.name, before: 'Column', after: f.type + ' · ' + Math.round(f.fill * 100) + '% filled · suggested ' + f.suggestLabel }; }),
        apply: inf.primaryKey ? { type: 'model/define-object', payload: { key: key, name: name, primaryKey: inf.primaryKey, fields: fields } } : undefined, then: { route: 'data', focus: { tab: 'model' } }, brain: brain() };
    } });
})();
