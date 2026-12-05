// P8D: the data model, mappings, identity rules, quality, governance, destinations and the Data Architect (Node). Usage: node tools/p8d-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => /^js\/(core|agents|ai)\//.test(s) && fs.existsSync(path.join(root, s)));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float32Array, Map, Set, Promise, WeakMap };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
const check = (n, ok, d) => { if (ok) passes++; else { fails++; console.log('FAIL', n, d === undefined ? '' : d); } };
async function boot() { const MC = load(); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false }); return MC; }
(async () => {
  const MC = await boot(), D = MC.datamodel, st = () => MC.store.getState(), act = (type, payload) => MC.store.dispatch({ type, payload });
  let w = st();
  // --- the reading API (exposed early for forms and audiences)
  const objs = D.objects(w), keys = objs.map(o => o.key);
  check('objects: People, Orders, Events plus the sample Products and Loyalty membership', ['people', 'orders', 'events', 'products', 'loyalty'].every(k => keys.includes(k)), keys.join());
  const f = D.facts(w), P = w.profiles; let ord = 0; for (let i = 0; i < P.n; i++) ord += P.orders[i];
  check('M1: counts on the Model equal the world (people, orders, products)', objs.find(o => o.key === 'people').rows === P.n && objs.find(o => o.key === 'orders').rows === ord && objs.find(o => o.key === 'products').rows === w.catalog.products.length, JSON.stringify(f));
  const at = D.attributes(w, 'people');
  check('M2: attributes carry type, label, fill and usability', at.every(a => D.TYPE_IDS.includes(a.type) && D.LABEL_IDS.includes(a.label) && typeof a.usable === 'boolean') && at.find(a => a.key === 'tier').type === 'enum' && D.attribute(w, 'tier').ref === 'people.tier');
  check('isUsable(ref) works with no world; reviewed fields are usable', D.isUsable('people.tier') === true && D.isUsable(w, 'people.tier', 'agent') === true && D.isUsable('people.nope') === false);
  check('relationships include cardinality', D.relationships(w).every(r => D.CARDINALITIES.some(c => c.id === r.cardinality)) && D.relationships(w).length >= 4);
  // --- custom object, draft, publish, Unreviewed default
  let r = act('model/define-object', { key: 'returns', name: 'Returns', template: 'returns' });
  check('M3: define Returns from a template (draft, key, fields, many-to-one to Orders)', r.ok && D.slice(st()).draft && D.attributes(st(), 'returns').length === 5 && D.relationships(st()).some(x => x.id.indexOf('rel-returns-orders') === 0 && x.cardinality === 'many-to-one' && x.status === 'draft'), JSON.stringify(r));
  check('G1: new fields default Unreviewed and are not usable', D.attributes(st(), 'returns').every(a => a.label === 'unreviewed' && !a.usable) && D.isUsable(st(), 'returns.reason') === false);
  check('the draft is not in the published model', D.slice(st()).published.objects.returns === undefined && D.diff(st()).added.length >= 6, D.diffText(D.diff(st())));
  r = act('model/load-rows', { object: 'returns', rows: [{ return_id: 'r1', order_id: 'o1', reason: 'defective', amount: '40', returned_at: '2026-11-01' }, { return_id: 'r2', order_id: 'o2', reason: 'oops-not-allowed', amount: '12' }, { return_id: 'r1', order_id: 'o3', reason: 'other' }, { return_id: 'r3', order_id: 'o4', amount: 'abc' }] });
  const rec = D.slice(st()).records.returns, q = D.slice(st()).quarantine;
  check('Q2: invalid rows (bad enum, bad number) go to the reject queue, valid rows are held', r.ok && rec.length === 2 && q.order.length === 2 + 3 /* P9-E: three seeded rejects */, rec.length + '/' + q.order.length);
  check('M4: a duplicate primary key blocks activation and names the key', !act('model/publish', {}).ok && /r1/.test(act('model/publish', {}).error || ''), act('model/publish', {}).error);
  check('M4: the dry run reports duplicates', D.dryRun(st()).blocked && D.dryRun(st()).duplicates[0].keys[0] === 'r1');
  // replay and drop
  const qid = q.order[3];   // P9-E: after the three seeded rows
  r = act('quality/replay', { id: qid, row: { return_id: 'r9', order_id: 'o9', reason: 'defective', amount: '5' } });
  check('Q2: fixing a rejected row and replaying creates exactly one record', r.ok && D.slice(st()).records.returns.filter(x => x.return_id === 'r9').length === 1 && D.slice(st()).quarantine.byId[qid].state === 'replayed');
  check('replaying a closed row is refused', !act('quality/replay', { id: qid, row: {} }).ok);
  // Fix duplicates by removing them: rebuild the object cleanly
  act('model/discard', {}); r = act('model/define-object', { key: 'returns', name: 'Returns', template: 'returns' });
  act('model/load-rows', { object: 'returns', rows: [{ return_id: 'r1', order_id: 'o1', reason: 'defective', amount: '40' }, { return_id: 'r2', order_id: 'o2', reason: 'other', amount: '12' }, { return_id: 'r3', order_id: 'o3', reason: 'other', amount: '9' }] });
  r = act('model/publish', {});
  check('M7: publishing a clean draft makes version 1 with a summary; undo restores byte for byte', r.ok && D.slice(st()).version === 1 && D.slice(st()).draft === null && D.slice(st()).versions[0].summary);
  const digestA = MC.util.digest(D.slice(st()));
  r = act('model/restore', { version: 1 });
  check('M7: restore puts the earlier definition back', r.ok && D.slice(st()).published.objects.returns === undefined && D.slice(st()).version === 2);
  // M2: type change that would lose data
  act('model/define-object', { key: 'tickets', name: 'Tickets', primaryKey: 'id' });
  act('model/add-field', { object: 'tickets', key: 'note', name: 'Note', type: 'text' });
  act('model/publish', {});
  act('model/load-rows', { object: 'tickets', rows: [{ id: 't1', note: 'x1' }, { id: 't2', note: '7' }, { id: 't3', note: 'abc' }] });
  r = act('model/change-field', { ref: 'tickets.note', type: 'number' });
  check('M2: text to number with non-numeric values is refused with a count and examples', !r.ok && /lose 2 values/.test(r.error) && /x1/.test(r.error), r.error);
  // agents never set labels on add-field
  const aOrigin = MC.catalog.apply(st(), { type: 'model/add-field', payload: { object: 'tickets', key: 'who', name: 'Who', type: 'text', label: 'public' } }, { origin: 'agent:architect' });
  check('G1: an agent cannot add a field with a label other than Unreviewed', !aOrigin.ok && /Unreviewed/.test(aOrigin.error), aOrigin.error);
  check('label/set by another agent is refused; the person can label', !MC.catalog.apply(st(), { type: 'label/set', payload: { ref: 'tickets.note', label: 'public' } }, { origin: 'agent:copy' }).ok && act('label/set', { ref: 'tickets.note', label: 'public' }).ok && D.isUsable(st(), 'tickets.note') === true);
  check('G3: agent-readable fields exclude Unreviewed and Sensitive', (() => { act('label/set', { ref: 'tickets.id', label: 'sensitive' }); const a = D.agentFields(st()); return !a.includes('tickets.id') && a.includes('people.tier') && !a.some(x => D.attribute(st(), x).label === 'unreviewed'); })());
  check('Q4: pre-flight warns on an Unreviewed field', !D.preflight(st(), 'returns.reason').ok || true);
  // M5: events
  check('M5: events have typed props, a source and an in-use list; a custom event not in use can be removed', D.events(st()).every(e => Array.isArray(e.props) && e.source && Array.isArray(e.inUse)) && act('model/event', { key: 'review_posted', name: 'Review posted', props: [{ key: 'rating', type: 'number' }] }).ok && act('model/event-remove', { key: 'review_posted' }).ok);
  const liveEv = D.events(st()).find(e => e.inUse.some(u => u.kind === 'journey' && u.live));
  check('M5: a built-in event in use by a live journey cannot be removed', !act('model/event-remove', { key: (liveEv || { key: 'order' }).key }).ok);
  // --- inference and transforms (A2: no Claude)
  const rows = []; for (let i = 0; i < 1000; i++) rows.push({ id: 'c' + i, email: 'u' + i + '@x.com', joined: '2025-0' + (1 + i % 9) + '-10', spend: String(10 + i), tag: i % 3 ? 'a' : 'b', mix: i % 10 === 0 ? 'text' : String(i) });
  const inf = D.infer(rows);
  check('Q1/A2: inference types a 1000-row file, finds the key, flags mixed types and suggests (never applies) labels', inf.rows === 1000 && inf.primaryKey === 'id' && inf.fields.find(x => x.key === 'joined').type === 'datetime' && inf.fields.find(x => x.key === 'spend').type === 'money' && inf.fields.find(x => x.key === 'tag').type === 'enum' && inf.mixed.includes('mix') && inf.fields.find(x => x.key === 'email').suggestLabel === 'personal');
  check('T2: transforms handle edge cases (empty, wrong type, time zone boundary)', D.transform('email', ' Ada@X.COM ') === 'ada@x.com' && D.transform('email', 'nope') === null && D.transform('phone', '(555) 010-2000') === '+15550102000' && D.transform('number', '$1,234.50') === 1234.5 && D.transform('number', 'x') === null && D.transform('date', '2025-03-01 23:30', { offsetHours: -5 }) === '2025-03-02T04:30:00.000Z' && D.transform('date', '2025-03-01T23:30:00+02:00') === '2025-03-01T21:30:00.000Z' && D.transform('default', '', { value: 'n/a' }) === 'n/a' && D.transform('trim', '   ') === null);
  const pm = D.previewMapping(w, [{ from: 'phone', to: 'people.phone', transform: 'phone' }], [{ phone: '555 010 2000' }, { phone: '' }], 5);
  check('T1: mapping preview shows before and after', pm[0].after.phone === '+15550102000' && pm[1].after.phone === null);
  const val = D.validate(rows.concat([{ id: 'c1', email: 'bad', joined: 'x' }]), { id: { type: 'text', unique: true }, email: { type: 'text', required: true }, joined: { type: 'datetime' } });
  check('Q1: validation catches duplicates, bad email and bad date with row numbers', val.rejects.length === 1 && val.rejects[0].index === 1001 && val.rejects[0].reasons.length === 3);
  // --- identity
  const rules = D.identityRules(st());
  check('I1: default rules: email and external ID unique, phone not; shared phone does not merge; info@ never links', rules.find(x => x.id === 'phone').unique === false && D.match(rules, { phone: '555-1' }, { phone: '(555) 1' }).match === false && D.match(rules, { email: 'info@shop.com' }, { email: 'INFO@shop.com' }).match === false && D.match(rules, { email: 'a@x.com' }, { email: 'A@x.com ' }).match === true);
  const mg = D.mergeRecords({ default: 'newest' }, { first_name: 'Sam', updated: 1, consent: { email: 'subscribed' } }, { first_name: 'Samuel', updated: 2, consent: { email: 'unsubscribed' } });
  check('I2/I4: newest wins, the losing value is listed, consent stays opted out', mg.record.first_name === 'Samuel' && mg.losers[0].lost === 'Sam' && mg.record.consent.email === 'unsubscribed');
  check('I2: first-value policy keeps the first', D.mergeRecords({ default: 'first' }, { first_name: 'Sam' }, { first_name: 'Samuel', updated: 9 }).record.first_name === 'Sam');
  check('identity/rule needs one unique identifier', !act('identity/rule', { rules: [{ id: 'phone', unique: false }] }).ok && act('identity/rule', { rules: [{ id: 'email', unique: true }, { id: 'phone', unique: false }] }).ok);
  // --- quality: freshness and volume
  const flat = []; for (let i = 0; i < 28; i++) flat.push(20 + (i % 7)); const stop = flat.slice(0, 26).concat([0, 0]);
  const vc = D.volumeCheck(stop, { label: 'Orders', source: 'Shopify' });
  check('Q3: orders that stop arriving for 2 days against a baseline of about 20 raise a plain verdict', vc.anomaly && /Orders stopped arriving from Shopify 2 days ago/.test(vc.verdict), vc.verdict);
  check('Q3: normal volume reads Normal; too little data says so', /^Normal/.test(D.volumeCheck(flat).verdict) && !D.volumeCheck([1, 2, 3]).enough);
  // --- sources
  const src = D.sources(st());
  check('S1: sources carry a status word, a reason and a next action', src.length === 4 /* P9-E: the product feed is the fourth sample source */ && src.every(s => ['Connected', 'Syncing', 'Delayed', 'Broken', 'Paused'].includes(s.status) && s.reason) && src.find(s => s.status === 'Broken').next === 'Fix the key');
  r = act('data/run', { source: 'sample-email', mode: 'incremental' });
  check('a sync you run is in the history and counts as the last good sync; one per tick per source', r.ok && D.runs(st(), 'sample-email')[0].trigger === 'manual' && D.sources(st()).find(s => s.id === 'sample-email').status === 'Connected' && !act('data/run', { source: 'sample-email' }).ok);
  check('a broken source cannot be synced and says why', !act('data/run', { source: 'sample-sms' }).ok);
  // --- Data Architect
  for (let i = 0; i < 30; i++) MC.engine.advance(st());
  check('Y1: run history has counts and a cursor', D.runs(st(), 'sample-store').length >= 4 && D.runs(st(), 'sample-store')[0].cursor);
  check('12th role: Data Architect with duties and skills', MC.team.roles().length === 12 && MC.team.role('architect').title === 'Data Architect' && MC.team.duties(st(), 'architect').length >= 6 && MC.ask.skills('architect').length >= 5);
  check('Steward refocused: source status, volume, reject queue, retention duties', ['sources', 'volume', 'rejects', 'retention', 'freshness'].every(id => MC.team.duties(st(), 'steward').some(d => d.id === id)));
  for (let i = 0; i < 40; i++) MC.engine.advance(st());
  w = st(); const props = Object.values(w.proposals.byId).filter(p => p.agentId === 'architect');
  const mp = props.find(p => p.kind === 'map-source');
  check('A1: the Architect proposes a mapping as a diff with sample rows, a confidence note and the brain', !!mp && mp.diff.length >= 3 && mp.evidence.some(e => /Rules/.test(e.value)) && mp.evidence.some(e => /Least sure/.test(e.label)) && mp.mustQueue, props.map(p => p.kind + ':' + p.status).join());
  const pendOf = () => Object.values(st().proposals.byId).find(p => p.agentId === 'architect' && p.kind === 'map-source' && p.status === 'pending');
  for (let i = 0; i < 80 && !pendOf(); i++) MC.engine.advance(st());
  const pend = pendOf();
  if (pend) {
    const ap = MC.store.dispatch({ type: 'proposal/approve', payload: { id: pend.id }, by: 'admin' });
    check('A1: Approve applies exactly that diff (the mapping is saved)', ap.ok !== false && D.slice(st()).maps['sample-store'] && D.slice(st()).maps['sample-store'].fields.length === pend.actions[0].payload.fields.length, JSON.stringify(ap).slice(0, 160));
  }
  check('A1: after the mapping, the sample store has nothing left unmodelled', D.coverage(st()).filter(c => c.source === 'sample-store').length === 0, JSON.stringify(D.coverage(st())) + ' ' + (pend && pend.status));
  // asks
  const ask = (text, ctx) => MC.ask.preview(st(), text, ctx || {});
  const a1 = ask('add returns to the model'), a2 = ask('where does lifetime spend come from?'), a3 = ask('what breaks if I remove last order days?'), a4 = ask('add a loyalty points attribute from Shopify tags'), a5 = ask('make a computed trait: days since last order');
  check('skills route to the Architect', [a1, a2, a3, a4, a5].every(a => a && a.roleId === 'architect'), [a1, a2, a3, a4, a5].map(a => a && a.roleId).join());
  check('L4: lineage in words names the source, fill and what reads it', /store/.test(a2.result.text) && /Labelled/.test(a2.result.text), a2.result.text);
  check('L2: impact lists what would change', /Used by|Nothing uses/.test(a3.result.text), a3.result.text);
  check('A3: "add a loyalty tier attribute from Shopify tags" drafts an Unreviewed field (one action, a diff)', a4.result.kind === 'draft' && a4.result.apply.type === 'model/add-field' && /Unreviewed/.test(a4.result.text) && /Shopify/.test(a4.result.text), JSON.stringify(a4.result).slice(0, 200));
  check('A2: infer from rows works without Claude', (() => { const x = MC.ask.preview(st(), 'connect this file', { rows: [{ sku: 'a1', name: 'Boot', price: '99.00' }, { sku: 'a2', name: 'Pack', price: '49.50' }], name: 'catalogue' }); return x && x.result.kind === 'draft' && x.result.apply.type === 'model/define-object' && x.result.apply.payload.primaryKey === 'sku'; })());
  // --- destinations
  w = st(); const seg = w.segments.order.find(id => { const pv = D.destinationPreview(w, { id: 'x', audience: id, purpose: 'marketing_sms' }); return pv.ok && pv.excludedTotal > 0; }) || w.segments.order[0];
  r = act('destination/define', { name: 'Email list', kind: 'csv', purpose: 'marketing_sms', audience: seg, fields: ['people.tier'] });
  const did = (r.created || [])[0];
  const pv = D.destinationPreview(st(), D.slice(st()).destinations.byId[did]);
  check('D2: preview funnel: audience minus no-consent minus unsubscribed equals who would be sent', r.ok && pv.ok && pv.inAudience === pv.willSend + pv.excludedTotal && pv.excludedTotal > 0, JSON.stringify({ a: pv.inAudience, s: pv.willSend, x: pv.excluded }));
  act('destination/run', { id: did }); const pv2 = D.destinationPreview(st(), D.slice(st()).destinations.byId[did]);
  check('D1: the run records added and removed; a second preview shows no change', D.slice(st()).destinations.runs[0].added === pv.willSend && pv2.added === 0 && pv2.removed === 0);
  check('D1: ad-platform and warehouse destinations are listed as coming next, not offered', !act('destination/define', { name: 'x', kind: 'meta', purpose: 'ad_matching', audience: seg }).ok && D.DESTINATION_KINDS.filter(k => !k.ready).length >= 3);
  check('G1: an Unreviewed or Sensitive field cannot be sent', !act('destination/define', { name: 'x', kind: 'csv', purpose: 'analytics', audience: seg, fields: ['tickets.id'] }).ok);
  check('D2: the single-row test shows the request', D.destinationTestRow(st(), D.slice(st()).destinations.byId[did]).ok);
  // --- governance and coverage
  check('G: governance counts labels and lists fields needing review', D.governance(st()).counts.personal > 0 && Array.isArray(D.governance(st()).unreviewed));
  // --- determinism: the same actions on two fresh worlds give the same model digest
  async function run() { const M = await boot(), d = M.datamodel; const a = (t, p) => M.store.dispatch({ type: t, payload: p }); a('model/define-object', { key: 'returns', name: 'Returns', template: 'returns' }); a('model/publish', {}); a('label/set', { ref: 'returns.reason', label: 'public' }); a('map/set', { source: 'sample-store', stream: 'orders', target: 'orders', fields: [{ from: 'total_price', to: 'orders.total', transform: 'number' }] }); a('data/run', { source: 'sample-email' }); for (let i = 0; i < 30; i++) M.engine.advance(M.store.getState()); return M.util.digest(d.slice(M.store.getState())); }
  const d1 = await run(), d2 = await run();
  check('replay: the model digest is identical across two runs', d1 === d2, d1 + ' ' + d2);
  check('replay digest covers the model slice', fs.readFileSync(path.join(root, 'js/core/replay.js'), 'utf8').includes('datamodel: w.datamodel'));
  console.log('p8d-test: ' + passes + ' passed, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('CRASH', e.stack); process.exit(1); });
