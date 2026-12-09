/* Marketing Cloud - what the page agents answer with, drawn (Lane R). Each part is data from js/core/page-agents.js and is drawn here from the live
   world, so the count, the walk and the charts are always the engine's own numbers:
     segment  the rule you built by talking, its live count, how it overlaps your saved audiences, and (when the count is small) a lookalike or predictive cut
     walk     one real person stepped through the journey, one step at a time; the step is lit on the canvas through MC.walkthrough
     story    the story behind a point on a chart: the metric around that day, what moved it (channels, campaigns), what was planned
     goal     the one change this week's data supports, with Accept turning it into a goal
     ftest    cut or move the question people leave, run as a test on the form
   Also here: MC.ui.ChartAgent (anomalies on a chart with "Why?"), MC.ui.WeeklyChange, MC.ui.MappingAgent (live field mapping on import),
   MC.ui.DriftAgent (a changed field in plain words with the one-click fix) and MC.ui.FormTests (tests running on a form). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.ui = MC.ui || {};
  var React = window.React, html = MC.html || (window.htm && window.htm.bind(React.createElement));
  if (!React || !html) return;
  var useState = React.useState, useEffect = React.useEffect, assign = Object.assign;
  var UI = MC.ui;

  function T() { return MC.threads; }
  function PA() { return MC.pageAgents; }
  function world() { return MC.store.getState(); }
  function report(e) { if (window.console && console.error) console.error(e); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function Btn(p) { var B = ui('Button'); return B ? html`<${B} ...${p}>${p.children}<//>` : html`<button type="button" onClick=${p.onClick} disabled=${p.disabled}>${p.children}</button>`; }
  function toast(t) { try { MC.uiStore.addToast(t); } catch (e) { report(e); } }
  function goTo(route, focus) { if (MC.nav && MC.nav.go) MC.nav.go(route, focus); }
  function num(n) { return MC.fmt.num(Math.round(n)); }
  function pct(x, dp) { return MC.fmt.pct ? MC.fmt.pct(x, dp === undefined ? 0 : dp) : Math.round(x * 100) + '%'; }
  function plural(n, a, b) { return num(n) + ' ' + (n === 1 ? a : (b || a + 's')); }
  function CPr(name, Comp) { var cp = MC.ui.companion; if (cp && cp.register) cp.register(name, Comp); }
  function resolve(p, key, outcome) { try { T().resolve(p.thread.id, p.turn.id, key, outcome); } catch (e) { report(e); } }
  function runAct(act) {
    var w = world(), inv = [], r;
    try { inv = MC.catalog.inverse(w, act) || []; } catch (e) { inv = []; }
    r = MC.store.dispatch(act);
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'That did not go through.' };
    return { ok: true, undo: MC.catalog.substituteCreated(inv, r.created || []), created: r.created || [] };
  }
  function afterAct(label, r) { toast({ text: label, tone: 'good', actions: r.undo && r.undo.length && MC.commands && MC.commands.undo ? [{ label: 'Undo', kind: 'run', run: function () { return MC.commands.undo(r.undo, { toast: toast }); } }] : [] }); }

  /* ======================= segment ======================= */
  function overlapRows(w, bits, count) {
    var S = MC.segments, out = [];
    if (!count || !w.segments) return out;
    (w.segments.order || []).slice(0, 14).forEach(function (id) {
      var seg = w.segments.byId[id], m = null; try { m = S.members(w, id); } catch (e) { m = null; }
      if (!seg || !m) return;
      var both = 0, other = 0; for (var i = 0; i < bits.length; i++) { if (m[i]) other++; if (m[i] && bits[i]) both++; }
      if (both) out.push({ id: id, name: seg.name, both: both, ofDraft: both / count, other: other });
    });
    return out.sort(function (a, b) { return b.ofDraft - a.ofDraft; }).slice(0, 3);
  }
  function widen(w, bits, count) {
    var I = MC.insight, S = MC.segments, P = w.profiles, out = { reasons: [] };
    if (!I) return out;
    try {
      var look = I.lookalike(w, bits), k = Math.min(1500, Math.max(150, count * 4)), pk = I.pick(w, look, k);
      out.look = { k: pk.count, lift: pk.lift, warnings: look.warnings.slice(0, 2), ids: null, pk: pk };
    } catch (e) { report(e); }
    try {
      var cv = I.curve(w, 'prop', 19), best = null;
      cv.points.forEach(function (q) { if (q.count >= 150 && q.count <= 1500 && (!best || q.threshold > best.threshold)) best = q; });
      if (best) {
        var th = Math.floor(best.threshold * 100) / 100, rule = { op: 'all', items: [{ attr: 'prop', cmp: 'gte', value: th }] };
        if (!S.validate(rule).length) out.pred = { rule: rule, count: best.count, lift: best.lift, th: th };
      }
    } catch (e2) { report(e2); }
    out.reasons.push(count < 100 ? 'Only ' + num(count) + ' people match. A pattern drawn from fewer than 100 is mostly noise.' : num(count) + ' is under ' + pct(Math.max(100, Math.round(P.n * 0.015)) / P.n, 1) + ' of your customers, so a message to them reaches few people.');
    return out;
  }
  function Segment(p) {
    var part = p.part, w = world(), S = MC.segments, th = p.thread, turn = p.turn, ev, read = '', bits = null, count = 0, traits = null;
    try { ev = S.evaluate(w, part.rule); bits = ev.bits; count = ev.count; read = S.describe(part.rule, w); traits = S.traits(w, bits); } catch (e) { report(e); return html`<p className="cp-state">The rule no longer reads.</p>`; }
    var saved = (turn.resolved || {}).save, share = w.profiles && w.profiles.n ? count / w.profiles.n : 0;
    var small = count > 0 && count < Math.max(100, Math.round((w.profiles ? w.profiles.n : 0) * 0.015));
    var ov = overlapRows(w, bits, count), wd = small && !saved ? widen(w, bits, count) : null;
    var name = part.name || 'New audience';
    function save() {
      var r = runAct({ type: 'segment/create', payload: { segment: { name: (part.name || name).slice(0, 60), rule: part.rule } } });
      if (!r.ok) { toast({ text: r.error, tone: 'crit', actions: [] }); return; }
      resolve(p, 'save', 'applied'); afterAct('Saved the audience “' + (part.name || name) + '”.', r);
    }
    function saveLook() {
      var ids = wd.look.pk.ids, seedIds = [];
      for (var i = 0; i < bits.length; i++) if (bits[i]) seedIds.push(w.profiles.id[i]);
      var r = runAct({ type: 'segment/createStatic', payload: { name: ((part.name || 'Audience') + ' plus lookalikes').slice(0, 60), source: 'csv', ids: seedIds.concat(ids) } });
      if (!r.ok) { toast({ text: r.error, tone: 'crit', actions: [] }); return; }
      resolve(p, 'look', 'applied'); afterAct('Saved a list of ' + num(seedIds.length + ids.length) + ' people.', r);
    }
    function savePred() {
      var r = runAct({ type: 'segment/create', payload: { segment: { name: 'Most likely to buy', rule: wd.pred.rule } } });
      if (!r.ok) { toast({ text: r.error, tone: 'crit', actions: [] }); return; }
      resolve(p, 'pred', 'applied'); afterAct('Saved “Most likely to buy”.', r);
    }
    var lookDone = (turn.resolved || {}).look, predDone = (turn.resolved || {}).pred;
    return html`<div className="pp-seg" data-seg-count=${count}>
      <p className="pp-seg-n" aria-live="polite"><strong className="num pp-big">${num(count)}</strong> <span>${count === 1 ? 'person' : 'people'} today${w.profiles && w.profiles.n ? ', ' + pct(share, share < 0.1 ? 1 : 0) + ' of customers' : ''}</span>
        ${part.prev !== undefined && part.prev !== count ? html`<span className="pp-delta">${count < part.prev ? '' : '+'}${num(count - part.prev)} since your last change</span>` : null}</p>
      <p className="pp-read">${read}</p>
      ${traits && traits.reach ? html`<p className="pp-sub">Reachable by email: <span className="num">${num(traits.reach.email)}</span>, by SMS: <span className="num">${num(traits.reach.sms)}</span>, by push: <span className="num">${num(traits.reach.push)}</span>.</p>` : null}
      <div className="pp-ov" aria-label="Overlap with your audiences">${ov.length ? ov.map(function (o) {
        return html`<p key=${o.id} className="pp-ov-r"><span className="pp-ov-bar" aria-hidden="true"><span style=${{ width: Math.max(2, Math.round(o.ofDraft * 100)) + '%' }}></span></span><span className="pp-ov-t">${pct(o.ofDraft)} are also in ${o.name}</span></p>`;
      }) : html`<p className="pp-sub">${count ? 'Nobody here is in another saved audience yet.' : ''}</p>`}</div>
      ${wd && (wd.look || wd.pred) ? html`<div className="pp-widen" role="group" aria-label="Ways to widen it">
        <p className="pp-q">${wd.reasons[0]} I can widen it in two honest ways.</p>
        ${wd.look ? html`<div className="pp-opt"><p className="pp-opt-t"><strong>Lookalike:</strong> add the ${num(wd.look.k)} people most like them${wd.look.lift ? ', about ' + wd.look.lift.toFixed(1) + ' times as likely to buy as everyone (an estimate)' : ''}.</p>
          ${wd.look.warnings.filter(function (x) { return x.id !== 'small'; }).length ? html`<p className="pp-sub">${wd.look.warnings.filter(function (x) { return x.id !== 'small'; }).map(function (x) { return x.text; }).join(' ')}</p>` : null}
          ${lookDone ? html`<p className="cp-state">Saved.</p>` : html`<${Btn} kind="secondary" size="sm" className="pp-look" onClick=${saveLook}>Save them plus the lookalikes<//>`}</div>` : null}
        ${wd.pred ? html`<div className="pp-opt"><p className="pp-opt-t"><strong>Predictive:</strong> the ${num(wd.pred.count)} most likely to buy in 30 days (a chance of ${Math.round(wd.pred.th * 100)}% or more${wd.pred.lift ? ', ' + wd.pred.lift.toFixed(1) + ' times the average' : ''}). It replaces your rule; it does not add to it.</p>
          ${predDone ? html`<p className="cp-state">Saved.</p>` : html`<${Btn} kind="secondary" size="sm" className="pp-pred" onClick=${savePred}>Save the predictive audience<//>`}</div>` : null}
      </div>` : null}
      <div className="cp-acts">${saved ? html`<p className="cp-state">Saved as an audience.</p>` : html`<${Btn} kind="primary" size="sm" className="pp-save" disabled=${!count} onClick=${save}>Save this audience<//>
        <${Btn} kind="ghost" size="sm" onClick=${function () { p.host.reply('Start over'); }}>Start over<//>`}</div>
    </div>`;
  }
  CPr('segment', Segment);

  /* ======================= walk ======================= */
  function Walk(p) {
    var part = p.part, w = world(), W = MC.whatif, c = w.campaigns.byId[part.campaignId], J = MC.journey;
    var st = useState(0), idx = st[0], setIdx = st[1], tick = useState(0), bump = tick[1];
    useEffect(function () { return MC.walkthrough.subscribe(function () { bump(function (n) { return n + 1; }); }); }, []);
    var steps = (MC.walkthrough.steps(part.campaignId)) || (c && c.journey && c.journey.steps) || [];
    var person = W && W.personFrom(w, part.personIdx), run = null;
    try { run = c && person ? W.dryRun(w, c, person, { steps: steps }) : null; } catch (e) { report(e); }
    var rows = run && run.ok ? run.rows : [], cur = rows[Math.min(idx, Math.max(0, rows.length - 1))] || null;
    useEffect(function () { MC.walkthrough.show(part.campaignId, idx, cur ? cur.stepId : null); }, [idx, cur && cur.stepId, part.campaignId]);
    useEffect(function () { return function () { MC.walkthrough.clear(); }; }, []);
    var fin = null; try { fin = c ? PA().journeyFindings(w, c, steps, part.personIdx) : null; } catch (e2) { report(e2); }
    if (!run || !run.ok) return html`<p className="cp-state">${(run && run.reason) || 'This journey cannot be walked yet.'}</p>`;
    var flags = [];
    (fin ? fin.guard : []).filter(function (g) { return g.severity === 'block'; }).forEach(function (g) { flags.push({ kind: 'Dead end', text: g.text, stepId: g.stepId }); });
    if (fin && fin.dead && !flags.length) flags.push({ kind: 'Dead end', text: 'One path ends without an exit.', stepId: rows.length ? rows[rows.length - 1].stepId : null });
    (fin ? fin.collisions : []).slice(0, 2).forEach(function (cl) { flags.push({ kind: 'Too many messages', text: part.name + ' is due ' + cl.count + ' messages on ' + cl.label + (cl.other ? ' (' + cl.other + ' from other campaigns)' : '') + '.', stepId: cl.stepIds[cl.stepIds.length - 1] }); });
    rows.filter(function (r) { return r.status === 'skipped'; }).slice(0, 2).forEach(function (r) { flags.push({ kind: 'Held back', text: r.why || r.what, stepId: r.stepId }); });
    return html`<div className="pp-walk" data-walk-step=${cur ? cur.stepId || '' : ''}>
      <p className="pp-walk-who">${'Step ' + (Math.min(idx, rows.length - 1) + 1) + ' of ' + rows.length + ' for '}<strong>${part.name}</strong>, a real customer.</p>
      ${cur ? html`<div className=${cx('pp-step', 'is-' + cur.status)} aria-live="polite">
        <p className="pp-step-t"><strong>${cur.title || 'The end'}</strong> <span className="pp-step-w">${cur.when}</span></p>
        <p className="pp-step-d">${cur.what}${cur.why ? ' ' + cur.why : ''}</p>
        ${cur.shifts && cur.shifts.length ? html`<p className="pp-sub">${cur.shifts.map(function (s) { return s.text || s; }).join(' ')}</p>` : null}
      </div>` : null}
      <div className="cp-acts"><${Btn} kind="secondary" size="sm" className="pp-prev" disabled=${idx <= 0} onClick=${function () { setIdx(Math.max(0, idx - 1)); }}>Back<//>
        <${Btn} kind="primary" size="sm" className="pp-next" disabled=${idx >= rows.length - 1} onClick=${function () { setIdx(Math.min(rows.length - 1, idx + 1)); }}>Next step<//></div>
      ${run.end && idx >= rows.length - 1 ? html`<p className=${cx('pp-sub', run.end.kind === 'dead' && 'pp-bad')}>${run.end.text}</p>` : null}
      ${flags.length ? html`<ul className="pp-flags" aria-label="Flagged before you publish">${flags.map(function (f, i) {
        return html`<li key=${i} className="pp-flag"><strong>${f.kind}.</strong> ${f.text}${f.stepId ? html` <button type="button" className="cp-link-btn" onClick=${function () { var k = rows.map(function (r) { return r.stepId; }).indexOf(f.stepId); if (k >= 0) setIdx(k); else MC.walkthrough.show(part.campaignId, idx, f.stepId); }}>Show on the canvas</button>` : null}</li>`;
      })}</ul>` : html`<p className="pp-sub">No dead ends, no collisions in the next 14 days.</p>`}
    </div>`;
  }
  CPr('walk', Walk);

  /* ======================= story ======================= */
  function Story(p) {
    var part = p.part, w = world(), X = MC.explore, C = MC.charts, why = null, band = null;
    try { why = X.why(w, { metric: part.metric, day: part.day }); band = X.band(w, { metric: part.metric, from: part.day - 20, to: Math.min(part.day + 3, Math.floor(w.meta.tick / 24) - 1) }); } catch (e) { report(e); }
    if (!why || !why.ok || why.ready === false || !C) return html`<p className="cp-state">${why && why.headline ? why.headline : 'The story appears once there is enough history.'}</p>`;
    var pts = (band && band.points || []).filter(function (q) { return !q.learning && typeof q.value === 'number'; });
    var series = [{ id: 'actual', label: why.label, points: pts.map(function (q) { return { x: q.day, y: q.value }; }) }];
    var exp = pts.filter(function (q) { return typeof q.expected === 'number'; });
    if (exp.length) series.push({ id: 'exp', label: 'Expected', dashed: true, points: exp.map(function (q) { return { x: q.day, y: q.expected }; }) });
    var at = pts.filter(function (q) { return q.day === part.day; })[0];
    var yfmt = X.metric(part.metric) && X.metric(part.metric).unit === 'money' ? 'moneyCompact' : null;
    var dayLab = function (d) { return MC.time.dayLabel(d, { style: 'short' }); };
    var ch = (why.channels || []).filter(function (r) { return typeof r.delta === 'number'; }).slice(0, 5).map(function (r) { return { key: r.id, label: r.label, value: r.delta, color: r.delta >= 0 ? 'var(--c-pos, #3B7A57)' : undefined }; });
    var drivers = (why.drivers || []).slice(0, 3);
    return html`<div className="pp-story" data-story=${part.metric + ':' + part.day}>
      <p className="pp-story-h"><strong>${why.label} on ${dayLab(part.day)}: ${why.curText}</strong>, against ${why.baseText} expected from ${why.baseLabel}.</p>
      ${series[0].points.length > 2 ? html`<figure className="pp-fig"><${C.LineChart} series=${series} height=${150} xFormat=${dayLab} yFormat=${yfmt || undefined}
          markers=${at ? [{ kind: 'anomaly', x: part.day, y: at.value, tone: at.out ? 'crit' : 'warn', label: why.label + ' on ' + dayLab(part.day) }] : []} ariaLabel=${why.label + ' around ' + dayLab(part.day)} />
        <figcaption className="pp-cap">The dashed line is what was expected for each day.</figcaption></figure>` : null}
      ${ch.length ? html`<figure className="pp-fig"><${C.BarChart} orientation="h" label=${'What moved ' + why.label.toLowerCase() + ', by channel'} categoryLabel="Channel" valueLabel="Change" format=${yfmt || 'num'} data=${ch} height=${Math.max(90, ch.length * 28)} />
        <figcaption className="pp-cap">Change against ${why.baseLabel}.</figcaption></figure>` : null}
      ${drivers.length ? html`<ul className="pp-drv" aria-label="Campaigns behind it">${drivers.map(function (d, i) { return html`<li key=${i}><strong>${d.label}</strong> ${d.delta >= 0 ? 'added' : 'lost'} ${X.formatValue(part.metric, Math.abs(d.delta))}</li>`; })}</ul>` : null}
      ${(why.events || []).length ? html`<p className="pp-sub">Planned that day: ${why.events.slice(0, 3).map(function (e) { return e.label; }).join('; ')}.</p>` : null}
      ${why.verdict === 'cant' ? html`<p className="pp-sub">I can’t tell for certain what caused it from this data.</p>` : null}
      <div className="cp-acts"><${Btn} kind="ghost" size="sm" onClick=${function () { goTo('analytics', { tab: 'why', wMetric: part.metric }); }}>Open the full breakdown<//></div>
    </div>`;
  }
  CPr('story', Story);

  /* ======================= goal (the weekly change) ======================= */
  function Goal(p) {
    var part = p.part, st = (p.turn.resolved || {}).goal;
    function accept() {
      var r = MC.missions && MC.missions.createSync ? MC.missions.createSync(part.goalText, world()) : { ok: false, error: 'Goals are not available yet.' };
      if (!r.ok) { toast({ text: r.error, tone: 'crit', actions: [] }); return; }
      resolve(p, 'goal', 'applied'); toast({ text: 'Your goal is started. The team has the first steps.', tone: 'good', actions: [{ label: 'Open it', kind: 'link', route: 'missions', focus: { id: r.id } }] });
    }
    return html`<div className="pp-goal" role="group" aria-label="The one change this week">
      <p className="pp-goal-t"><strong>${part.title}</strong></p>
      <ul className="pp-drv">${part.evidence.map(function (e, i) { return html`<li key=${i}>${e}</li>`; })}</ul>
      ${st ? html`<p className="cp-state">${st === 'applied' ? 'Started as a goal.' : 'Not now.'}</p>` : html`<div className="cp-acts"><${Btn} kind="primary" size="sm" className="pp-goal-yes" onClick=${accept}>Make it a goal<//><${Btn} kind="ghost" size="sm" onClick=${function () { resolve(p, 'goal', 'dismissed'); }}>Not now<//></div>`}
    </div>`;
  }
  CPr('goal', Goal);

  /* ======================= forms: the test ======================= */
  function FTest(p) {
    var part = p.part, w = world(), lead = PA().formLead(w, part.formId), st = (p.turn.resolved || {}).test, X = MC.experiments;
    if (!lead || !lead.top) return html`<p className="cp-state">That question no longer stands out.</p>`;
    var plan = PA().formPlan(w, lead), t = lead.top, running = PA().formTests(w, part.formId).filter(function (x) { return x.status === 'running'; })[0];
    function go() {
      var r = runAct({ type: 'formtest/start', payload: { formId: part.formId, kind: part.kind, fieldId: part.fieldId, to: part.to } });
      if (!r.ok) { toast({ text: r.error, tone: 'crit', actions: [] }); return; }
      resolve(p, 'test', 'applied'); afterAct('Test started on “' + lead.form.name + '”.', r);
    }
    return html`<div className="pp-ftest" role="group" aria-label="Proposed test">
      <p className="pp-ftest-t"><strong>${part.kind === 'cut' ? 'Take out' : 'Ask last'}: ${t.label}</strong></p>
      <div className="fm-dropbar" role="img" aria-label=${Math.round((t.leaveRate || 0) * 100) + ' percent leave at this question'}><span style=${{ width: Math.min(100, Math.round((t.leaveRate || 0) * 100)) + '%' }}></span></div>
      <p className="pp-sub">${num(t.reached)} reached it, ${num(t.filled)} filled it in, ${num(t.errors)} hit an error. Today ${pct(lead.a.conversion || 0, 1)} of views end in a sent form.</p>
      <p className="pp-sub">${plan.power ? X.powerText(plan.power, 'visitors') : 'There are not enough visits yet to size a test; it will start counting from the first visit.'} Half of visitors see the form as it is, half see the change.</p>
      ${st || running ? html`<p className="cp-state" role="status">${st === 'applied' || running ? 'Test running' + (running && running.need ? ': needs about ' + num(running.need.perArm) + ' visitors on each version' : '') + '. I will say when it has an answer.' : 'Not now.'}</p>`
        : html`<div className="cp-acts"><${Btn} kind="primary" size="sm" className="pp-ftest-go" onClick=${go}>Run it as a test<//><${Btn} kind="ghost" size="sm" onClick=${function () { resolve(p, 'test', 'dismissed'); }}>Not now<//></div>`}
    </div>`;
  }
  CPr('ftest', FTest);

  /* ======================= on the page: anomalies on a chart, with Why? ======================= */
  function ChartAgent(p) {
    MC.hooks.useSelect(function (x) { return x && x.meta ? x.meta.tick : 0; });
    var w = world(), X = MC.explore, m = p.metric;
    if (!X || !X.metric || !X.metric(m)) return null;
    var b = null; try { b = X.band(w, { metric: m, from: p.from, to: p.to }); } catch (e) { report(e); }
    if (!b || !b.ok || b.learning) return null;
    var hits = (b.points || []).filter(function (q) { return !q.learning && q.out && !q.expectedEvent; }).sort(function (a, c) { return Math.abs(c.z) - Math.abs(a.z); }).slice(0, 2);
    if (!hits.length) return html`<p className="pa-chart-ok" id="pa-chart">${b.label} stayed inside its expected range in this period.</p>`;
    return html`<ul className="pa-chart" id="pa-chart" aria-label="What the Analyst noticed on this chart">${hits.map(function (q) {
      var why = null; try { why = X.why(w, { metric: m, day: q.day }); } catch (e2) { why = null; }
      var ready = why && why.ok && why.ready !== false, dir = q.dir === 'up' ? 'above' : 'below', day = MC.time.dayLabel(q.day, { style: 'short' });
      var line = ready && why.headline ? why.headline : b.label + ' on ' + day + ' was ' + X.formatValue(m, q.value) + ', ' + dir + ' the usual range.';
      return html`<li key=${q.day} className="pa-chart-r" data-day=${q.day}>
        <span className="pa-chart-t">${line}</span>
        <${Btn} kind="secondary" size="sm" className="pa-why" aria-label=${'Why was ' + b.label.toLowerCase() + ' ' + dir + ' expected on ' + day + '?'} onClick=${function () { UI.pageAsk('analytics', 'Why was ' + b.label.toLowerCase() + ' ' + dir + ' expected on ' + day + '?', { fields: { metric: m, day: q.day } }); }}>Why?<//></li>`;
    })}</ul>`;
  }
  UI.ChartAgent = ChartAgent;

  function WeeklyChange() {
    MC.hooks.useSelect(function (x) { return x && x.meta ? Math.floor(x.meta.tick / 24) : 0; });
    var w = world(), pr = null; try { pr = PA().weeklyChange(w); } catch (e) { report(e); }
    var ds = useState(false), done = ds[0], setDone = ds[1];
    if (!pr) return null;
    function accept() {
      var r = MC.missions.createSync(pr.goalText, world());
      if (!r.ok) { toast({ text: r.error, tone: 'crit', actions: [] }); return; }
      setDone(true); toast({ text: 'Your goal is started.', tone: 'good', actions: [{ label: 'Open it', kind: 'link', route: 'missions', focus: { id: r.id } }] });
    }
    return html`<section className="pa-week" id="pa-week" aria-label="The one change this week supports"><p className="pa-week-k">Analyst, this week</p>
      <p className="pa-week-t"><strong>${pr.title}.</strong> ${pr.why}</p>
      <div className="cp-acts">${done ? html`<span className="cp-state">Started as a goal.</span>` : html`<${Btn} kind="primary" size="sm" className="pa-week-go" onClick=${accept}>Make it a goal<//>`}</div></section>`;
  }
  UI.WeeklyChange = WeeklyChange;

  /* ======================= data: live field mapping on import ======================= */
  // The questions an import raises: columns whose match is only a guess, columns with no match, and columns that mix text and numbers.
  UI.mappingQuestions = function (res, answers) {
    var qs = [];
    res.map.forEach(function (m) {
      var f = res.inf.fields.filter(function (x) { return x.column === m.from; })[0], a = answers[m.from];
      if (a) return;
      var label = m.to ? m.to.replace(/^people\./, '').replace(/_/g, ' ') : null;
      if (m.to && m.confidence < 0.9) qs.push({ col: m.from, text: '“' + m.from + '” looks like ' + label + ' (' + (f && f.sample.length ? 'for example ' + f.sample.slice(0, 2).join(', ') : 'no sample') + '). Is that right?', yes: m.to, yesLabel: 'Yes, ' + label });
      else if (!m.to && f && f.fill >= 0.2) qs.push({ col: m.from, text: '“' + m.from + '” has no matching field (' + (f.sample.length ? 'for example ' + f.sample.slice(0, 2).join(', ') : 'empty') + '). Keep it out of the import?', yes: null, yesLabel: 'Leave it out' });
      else if (m.to && f && f.mixed) qs.push({ col: m.from, text: '“' + m.from + '” mixes numbers and text. Treat it as text?', yes: m.to, yesLabel: 'Yes, as text' });
    });
    return qs;
  };
  function MappingAgent(p) {
    var res = p.res, all = UI.mappingQuestions(res, p.answers || {}), qs = all.slice(0, 3), total = res.map.length, mapped = res.map.filter(function (m) { return m.to; }).length;
    return html`<section className="pa-map" id="pa-map" aria-label="The Data Architect’s mapping">
      <p className="pa-map-t"><strong>Data Architect:</strong> I matched ${mapped} of ${total} columns to your customer fields.${all.length ? ' ' + plural(all.length, 'column needs', 'columns need') + ' your answer' + (all.length > qs.length ? ', three at a time.' : '.') : ' Nothing else needs your answer.'}</p>
      ${qs.map(function (q) {
        return html`<div key=${q.col} className="pa-map-q" data-col=${q.col}><p className="pa-map-qt">${q.text}</p>
          <div className="cp-acts"><${Btn} kind="primary" size="sm" className="pa-map-yes" onClick=${function () { p.onAnswer(q.col, q.yes); }}>${q.yesLabel}<//>
            ${q.yes ? html`<${Btn} kind="secondary" size="sm" className="pa-map-no" onClick=${function () { p.onAnswer(q.col, null); }}>No, leave it out<//>` : html`<${Btn} kind="secondary" size="sm" className="pa-map-no" onClick=${function () { p.onAnswer(q.col, q.col); }}>Keep it as its own field<//>`}</div></div>`;
      })}
    </section>`;
  }
  UI.MappingAgent = MappingAgent;

  /* ======================= data: a changed field in plain words ======================= */
  function DriftAgent() {
    MC.hooks.useSelect(function (x) { return x && x.autonomy; });
    var w = world(), open = []; try { open = PA().driftOpen(w); } catch (e) { report(e); }
    if (!open.length) return null;
    return html`<section className="pa-drift" id="pa-drift" aria-label="A field changed at a source"><p className="pa-map-t"><strong>Data Steward:</strong> ${plural(open.length, 'field has', 'fields have')} changed at the source.</p>
      <ul className="pa-drift-l">${open.slice(0, 3).map(function (d) {
        var fx = PA().driftFix(d);
        return html`<li key=${d.id} className="pa-drift-r" data-drift=${d.id}><span className="pa-drift-t">${PA().driftWords(d)}</span>
          <${Btn} kind="primary" size="sm" className="pa-drift-fix" onClick=${function () { var r = runAct(fx.act); if (!r.ok) toast({ text: r.error, tone: 'crit', actions: [] }); else afterAct('Done: ' + fx.label + '.', r); }}>${fx.label}<//></li>`;
      })}</ul></section>`;
  }
  UI.DriftAgent = DriftAgent;

  /* ======================= forms: tests running ======================= */
  function FormTests(p) {
    MC.hooks.useSelect(function (x) { return x && x.formTests; });
    var w = world(), list = PA().formTests(w, p.formId).filter(function (x) { return x.status === 'running'; });
    if (!list.length) return null;
    return html`<ul className="pa-ftests" id="pa-ftests" aria-label="Tests running on this form">${list.map(function (x) {
      return html`<li key=${x.id} className="pa-ftest"><span><strong>Test running:</strong> ${x.kind === 'cut' ? 'without' : 'asking last'} “${x.label}” against the form as it is.${x.need ? ' Needs about ' + num(x.need.perArm) + ' visitors on each version' + (x.need.days ? ', roughly ' + plural(x.need.days, 'day') + '.' : '.') : ''}</span>
        <${Btn} kind="ghost" size="sm" onClick=${function () { runAct({ type: 'formtest/stop', payload: { id: x.id } }); }}>Stop<//></li>`;
    })}</ul>`;
  }
  UI.FormTests = FormTests;
})();
