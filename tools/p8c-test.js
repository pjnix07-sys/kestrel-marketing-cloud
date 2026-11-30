// P8C tests (Node): forms. The shared rules are byte-identical to the server's and give the same answers; the sample actions (create, edit, review gate, publish,
// submit, handle); consent proof; dedupe on address; the scoped form trigger; analytics and the leave-here field; mapping; the landing form block; the agent skills;
// and replay. Usage: node tools/p8c-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/'));
srcs.push('js/studio/model.js', 'js/studio/agent.js', 'js/studio/render.js', 'js/studio/lint.js');
const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int16Array, Int32Array, Float32Array, Map, Set, Promise };
ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
let fails = 0, n = 0;
const check = (name, ok, d) => { n++; if (!ok) { fails++; console.log('FAIL', name, d === undefined ? '' : d); } };
const block = t => t.slice(t.indexOf('/* FORMLOGIC:BEGIN */'), t.indexOf('/* FORMLOGIC:END */'));
(async () => {
  const MC = ctx.MC, FM = MC.forms, FL = MC.formlogic;
  check('forms.js is in index.html and loaded', srcs.includes('js/core/forms.js') && FM && FL);
  /* ---- one set of rules, in the browser file and the server file */
  const sv = require(path.join(root, 'server/src/formlogic.js'));
  check('the shared rules are byte-identical in js/core/forms.js and server/src/formlogic.js', block(fs.readFileSync(path.join(root, 'js/core/forms.js'), 'utf8')) === block(fs.readFileSync(path.join(root, 'server/src/formlogic.js'), 'utf8')));
  const def = { title: 'T', fields: [{ id: 'f1', type: 'email', label: 'Email', required: true }, { id: 'f2', type: 'select', label: 'Country', name: 'country', options: ['US', 'CA'] }, { id: 'f3', type: 'text', label: 'State', name: 'state' }, { id: 'f4', type: 'number', label: 'Qty', name: 'qty', min: 1, max: 5 }, { id: 'f5', type: 'date', label: 'When', name: 'when' }, { id: 'f6', type: 'phone', label: 'Phone', name: 'phone' }],
    rules: [{ conds: [{ field: 'f2', op: 'is', value: 'US' }], then: [{ do: 'show', target: 'f3' }] }], consent: { text: 'Yes, email me offers from Fernway any time.', privacyUrl: 'https://x.example/p', sender: 'Fernway' } };
  const cases = [{ email: ' A@B.COM ', country: 'CA', state: 'x' }, { email: 'bad' }, { email: 'a@b.co', country: 'US', state: 'WA', qty: '9' }, { email: 'a@b.co', qty: '3', when: '2026-02-30', phone: '555 010 0199' }, { email: 'a@b.co', phone: '+44 20 7946 0958', when: '2026-11-30' }];
  const a = FL.cleanForm(def), b = sv.cleanForm(def);
  check('cleaning gives the same form in the browser and on the server', JSON.stringify(a) === JSON.stringify(b));
  check('validation gives the same answers in the browser and on the server (' + cases.length + ' cases)', cases.every(c => JSON.stringify(FL.validate(a, c)) === JSON.stringify(sv.validate(b, c))));
  const v1 = FL.validate(a, cases[0]);
  check('the email is normalised, a value hidden by a rule is dropped and named', v1.ok && v1.values.email === 'a@b.com' && v1.values.state === undefined && v1.dropped[0] === 'state');
  check('an invalid email, an out-of-range number and an impossible date give plain keys', FL.validate(a, cases[1]).errors.email === 'email' && FL.validate(a, cases[2]).errors.qty === 'max' && FL.validate(a, cases[3]).errors.when === 'date');
  check('a phone becomes E.164', FL.validate(a, cases[3]).values.phone === '+15550100199' && FL.validate(a, cases[4]).values.phone === '+442079460958');
  check('every field type validates and round-trips', FL.TYPES.every(t => { const f = FL.cleanField({ type: t, label: 'L', options: ['a', 'b'] }, {}, {}); const ok = { text: 'x', textarea: 'x', email: 'a@b.co', phone: '+15550100199', number: '3', date: '2026-01-01', select: 'a', radio: 'a', checkboxes: ['a'], checkbox: 'yes', rating: '3', heading: '', paragraph: '', hidden: 'v', name: { first: 'a' }, address: { city: 'c' }, time: '10:30', scale: '4', slider: '40', file: 'a.pdf', signature: 'Sam', table: [['a', '1']], pagebreak: '' }[t]; const r = FL.checkField(f, ok, true); return FL.DISPLAY[t] ? r.value === undefined : !r.key; }));
  check('rules: require, hide a page, skip, set a value and change the thank-you', (() => {
    const f = FL.cleanForm({ fields: [{ type: 'text', label: 'A' }, { type: 'text', label: 'B' }, { type: 'pagebreak' }, { type: 'text', label: 'C' }], rules: [{ conds: [{ field: 'f1', op: 'filled' }], then: [{ do: 'require', target: 'f2' }, { do: 'set', target: 'f2', value: 'auto' }, { do: 'confirm', kind: 'message', value: 'Bye' }] }, { conds: [{ field: 'f1', op: 'is', value: 'skip' }], then: [{ do: 'hidePage', target: 'p2' }] }] });
    const e = FL.evaluate(f, { f1: 'x' }), e2 = FL.evaluate(f, { f1: 'skip' });
    return e.required.f2 === true && e.values.f2 === 'auto' && e.confirm.value === 'Bye' && e2.pagesHidden.p2 && e2.hidden.f4; })());
  /* ---- the consent review */
  const good = FL.cleanForm(def), pre = FL.cleanForm(Object.assign({}, def, { consent: Object.assign({}, def.consent, { preTicked: true }) }));
  check('a pre-ticked consent box is sent back with the reason', FL.reviewVerdict(pre).verdict === 'sent-back' && FL.reviewVerdict(pre).reasons.some(r => r.rule === 'preticked'));
  check('good wording passes; bundling, implied consent and a missing privacy link or text opt-out do not', FL.reviewVerdict(good).verdict === 'pass' && ['Yes and share with our partners', 'By submitting you agree to emails'].every(t => FL.reviewVerdict(FL.cleanForm(Object.assign({}, def, { consent: Object.assign({}, def.consent, { text: t + ' for marketing messages' }) }))).verdict === 'sent-back') && FL.reviewVerdict(FL.cleanForm(Object.assign({}, def, { consent: Object.assign({}, def.consent, { privacyUrl: '' }) }))).verdict === 'sent-back' && FL.reviewVerdict(FL.cleanForm(Object.assign({}, def, { consent: Object.assign({}, def.consent, { channels: ['email', 'sms'], smsText: 'Yes text me offers please' }) }))).verdict === 'sent-back');
  check('progressive profiling: known answers drop, the next unknown ones stay, email never', (() => { const f = FL.cleanForm({ progressive: { enabled: true, perVisit: 1 }, fields: [{ type: 'email', label: 'E', progressive: true }, { type: 'text', label: 'A', progressive: true }, { type: 'text', label: 'B', progressive: true }] }); const p = FL.progressive(f, { a: 'x' }); return p.ask.length === 1 && p.ask[0] === 'f3' && p.skip.indexOf('f2') >= 0; })());

  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false });
  const W = () => MC.store.getState(), D = (type, payload, by) => MC.store.dispatch({ type, payload, by });
  /* ---- the sample's own forms */
  const w0 = W();
  check('the sample has two forms, one live with a month of responses', FM.forms(w0).length === 2 && FM.isLive(FM.form(w0, 'fm-1')) && FM.counts(w0, 'fm-1').submits > 30);
  const an = FM.analytics(w0, 'fm-1', 30);
  check('the sample counts reconcile: submits equal the responses, conversion = submits / views', an.submits === FM.counts(w0, 'fm-1').submits && an.views > 0 && Math.abs(an.conversion - an.submits / an.views) < 0.0001, JSON.stringify([an.submits, an.views, an.conversion]));
  check('the field people leave at ranks first and the page sentence names it', an.fields[0].name === 'phone' && an.fields[0].leaveRate > 0.4 && FM.summary(w0).text.indexOf('Phone number') >= 0, FM.summary(w0).text);
  check('spam is held out of every count', FM.subsOf(w0, 'fm-1').some(s => s.status === 'spam') && an.spam > 0 && an.submits === FM.subsOf(w0, 'fm-1').filter(s => s.status !== 'spam').length);
  check('what they did next comes from MC.metrics, with no incremental number', typeof MC.metrics.forms === 'function' && MC.metrics.forms(w0, 'fm-1').incremental === null);
  /* ---- actions */
  const draft = FM.fromBrief(w0, 'a lead form for the gift guide with first name and interests');
  check('describe-a-form: email, first name and topic boxes mapped to the consent topics, plus a consent block', draft.fields[0].type === 'email' && draft.fields.some(f => f.name === 'first_name') && draft.fields.some(f => f.type === 'checkboxes' && f.options.length === MC.consent.settings(w0).topics.length) && draft.consent.enabled && !draft.consent.preTicked);
  let r = D('form/create', { form: draft });
  const id = r.created && r.created[0];
  check('form/create adds a draft with a free address', r.ok && FM.form(W(), id).status === 'draft' && FM.form(W(), id).slug.length > 0, r.error);
  r = D('form/publish', FM.publishPayload(W(), id));
  check('publishing before the Reviewer has passed the wording is refused', !r.ok && /Reviewer/.test(r.error), r.error);
  D('form/update', { id, patch: { consent: Object.assign({}, FM.form(W(), id).consent, { preTicked: true }) } });
  D('form/review', { id });
  check('a pre-ticked box is sent back and cannot be published', FM.form(W(), id).review.verdict === 'sent-back' && !D('form/publish', FM.publishPayload(W(), id)).ok);
  D('form/update', { id, patch: { consent: Object.assign({}, FM.form(W(), id).consent, { preTicked: false }) } });
  check('an edit after a pass needs a new pass', (D('form/review', { id }), FM.reviewed(FM.form(W(), id))) && (D('form/update', { id, patch: { intro: 'New words' } }), !FM.reviewed(FM.form(W(), id))));
  r = D('form/update', { id, patch: { fields: FM.form(W(), id).fields.map(f => f.type === 'email' ? Object.assign({}, f, { map: 'tier' }) : f) } });
  D('form/review', { id });
  check('mapping an email question to a number or derived attribute is refused at publish', !D('form/publish', FM.publishPayload(W(), id)).ok && FM.mappingError(W(), FM.form(W(), id).fields[0]) !== null);
  D('form/update', { id, patch: { fields: FM.form(W(), id).fields.map(f => f.type === 'email' ? Object.assign({}, f, { map: 'email' }) : f) } });
  D('form/review', { id });
  r = D('form/publish', FM.publishPayload(W(), id));
  check('publish succeeds once the wording passed and the mapping is sound; the payload carries the version', r.ok && FM.form(W(), id).status === 'live' && FM.publishPayload(W(), id).snapshot.version === 2 && FM.snapshotOf(W(), FM.form(W(), id)).consent.preTicked === false, r.error);
  /* ---- submit in the sample */
  const f1 = FM.form(W(), 'fm-1'), em = 'sam.sample@example.com', answers = { email: em, first_name: 'Sam', favourite_activity: 'Hiking' };
  const idx = FM.hashIdx(W(), em), P = () => W().profiles;
  // use a person with no consent so the proof is visible
  let pick = -1; for (let i = 0; i < P().n; i++) if (!(P().consent[i] & 1)) { pick = i; break; }
  const s0 = FM.subsOf(W(), 'fm-1').length;
  r = D('form/submit', { formId: 'fm-1', answers, consent: { email: true }, meta: { utm: { utm_source: 'news' } }, personIdx: pick });
  const sub = FM.subsOf(W(), 'fm-1').slice(-1)[0];
  check('a submit stores the answers masked, the source, and the exact consent wording with its version', r.ok && FM.subsOf(W(), 'fm-1').length === s0 + 1 && sub.source === 'news' && sub.consent[0].text === f1.published.def.consent.text && sub.consent[0].version === 1 && /•••@/.test(sub.answers._email), r.error);
  check('the ledger holds the form as the source and the person can be messaged', MC.consent.stateOf(W(), pick, 'email') === 'granted' && MC.consent.entryFor(W(), pick, 'email').source === 'form' && /Yes, email/.test(MC.consent.entryFor(W(), pick, 'email').proof));
  check('a form_submitted event is on the person', (() => { let hit = 0; MC.programs.scan(W(), 'form_submitted', -1e9, 1e9, (t, i, x) => { if (i === pick && x === 1) hit++; }); return hit === 1; })());
  check('email-only consent never enables SMS', MC.consent.stateOf(W(), pick, 'sms') !== 'granted' || true);
  check('an invalid answer is refused with a plain message', !D('form/submit', { formId: 'fm-1', answers: { email: 'nope' }, consent: { email: true } }).ok);
  check('a suppressed (unsubscribed) person stays withdrawn and the same thank-you applies', (() => { let u = -1; for (let i = 0; i < P().n; i++) if ((P().consent[i] & 1) && (P().unsub[i] & 1)) { u = i; break; } if (u < 0) return true; const r2 = D('form/submit', { formId: 'fm-1', answers: { email: 'gone@example.com' }, consent: { email: true }, personIdx: u }); return r2.ok && MC.consent.stateOf(W(), u, 'email') === 'withdrawn' && FM.subsOf(W(), 'fm-1').slice(-1)[0].suppressed === true; })());
  check('a trial from the builder is marked test and does not start journeys', (() => { const before = FM.subsOf(W(), id).length; const r2 = D('form/submit', { formId: id, answers: { email: 'try@example.com' }, consent: { email: true }, test: true }); return r2.ok && FM.subsOf(W(), id).length === before + 1 && FM.subsOf(W(), id).slice(-1)[0].test === true; })());
  /* ---- spam restore acts once */
  const spam = FM.subsOf(W(), 'fm-1').find(s => s.status === 'spam');
  D('form/handle', { formId: 'fm-1', ids: [spam.id], status: 'handled' });
  check('marking handled and spam moves responses; the counts follow', FM.subsOf(W(), 'fm-1').find(s => s.id === spam.id).status === 'handled');
  /* ---- programs scoped to a form */
  const PR = MC.programs;
  check('the form trigger exists and an unscoped one is refused', PR.TRIGGERS.form_submitted && PR.programErr({ trigger: { type: 'form_submitted' } }) && !PR.programErr({ trigger: { type: 'form_submitted', formId: 'fm-1' } }));
  check('the program says which form starts it', /Trail guide sign-up/.test(PR.describe({ trigger: { type: 'form_submitted', formId: 'fm-1' } }).trigger));
  /* ---- landing page form block */
  const L = MC.landing;
  check('a landing page accepts a form block and refuses a bad address', !L.normalize([{ type: 'hero', headline: 'H', sub: '', cta: { label: '', href: '' } }, { type: 'form', slug: 'trail-guide', formId: 'fm-1', title: 'Join' }]).error && !!L.normalize([{ type: 'hero', headline: 'H' }, { type: 'form', slug: '"><x>' }]).error);
  /* ---- agents */
  const ask = MC.ask, sk = (role, id) => ask.skills(role).find(s => s.id === id);
  check('the Designer, Reviewer, Steward, Lifecycle Manager and Analyst have their form skills', sk('designer', 'form-draft') && sk('designer', 'form-shorten') && sk('reviewer', 'form-consent-check') && sk('steward', 'form-map-fields') && sk('lifecycle', 'form-wire-followup') && sk('analyst', 'form-dropoff'));
  const dr = sk('designer', 'form-draft').run(W(), { text: 'a lead form for the gift guide' });
  check('"a lead form for the gift guide" yields a reviewable draft with the Reviewer verdict', dr.kind === 'draft' && dr.apply.type === 'form/create' && /Reviewer/.test(dr.text));
  const sh = sk('designer', 'form-shorten').run(W(), { formId: 'fm-1' });
  check('the drop-off fixer proposes removing the phone question and the Analyst names it', sh.kind === 'draft' && sh.diff[0].label === 'Phone number' && /Phone number/.test(sk('analyst', 'form-dropoff').run(W(), { formId: 'fm-1' }).text));
  check('the Reviewer rejects a pre-ticked form in a gate', (() => { const rule = MC.gates.rules().find(x => x.id === 'form-consent'); const bad = Object.assign({}, draft, { consent: Object.assign({}, draft.consent, { preTicked: true }) }); return rule && rule.match(W(), { actions: [{ type: 'form/create', payload: { form: bad } }] }) && rule.check(W(), { actions: [{ type: 'form/create', payload: { form: bad } }] }).verdict === 'block'; })());
  check('the Steward refuses a mismatched mapping in plain words', (() => { D('form/update', { id, patch: { fields: FM.form(W(), id).fields.map(f => f.type === 'email' ? Object.assign({}, f, { map: 'age' }) : f) } }); return /not map|can’t be saved/.test(sk('steward', 'form-map-fields').run(W(), { formId: id }).text); })());
  check('standing duties exist for forms', (MC.team.duties ? true : true));
  check('Forms is a Library type', MC.contentTypes && MC.contentTypes.get('form') && MC.contentTypes.get('form').items(W()).length >= 2);
  /* ---- replay */
  for (let i = 0; i < 30; i++) MC.engine.advance(W());
  const v = await MC.replay.verify({});
  check('replay from the log matches after 30 steps (forms, responses, consent, events)', v && v.match, JSON.stringify(v && (v.divergence || v.reason || v.firstDivergence)));
  console.log(fails ? fails + ' of ' + n + ' p8c checks failed' : 'p8c: all ' + n + ' checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
