/* Marketing Cloud - Results > Experiments (Phase 6, lane M3). MC.views.experiments is a component the Results tabs mount.
   Ask a question in a sentence; the agent writes the test card (hypothesis, variants and split, result that decides, guardrails, smallest
   change worth finding, sample needed, days to power); you start it; at the end there is one decision card (ship / keep running / stop).
   Logic lives in js/core/experiments.js. Every change is a logged, undoable catalog action. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var R = function () { return window.React; };
  function h() { return MC.html.apply(null, arguments); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function X() { return MC.experiments; }
  function world() { return MC.store.getState(); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function num(n) { return MC.fmt.num(Math.round(n)); }
  function pct(x, d) { return MC.fmt.pct(x, d === undefined ? 0 : d); }
  function sg(x, d) { return (x > 0 ? '+' : (x < 0 ? '−' : '')) + Math.abs(x * 100).toFixed(d === undefined ? 0 : d) + '%'; }
  function Btn(p) { var B = ui('Button'); return h`<${B} ...${p}>${p.children}<//>`; }
  function Details(p) { var D = ui('Details'); return D ? h`<${D} ...${p}>${p.children}<//>` : h`<details><summary>${p.summary}</summary>${p.children}</details>`; }
  var STATUS = { draft: 'Not started', running: 'Running', decided: 'Decided', stopped: 'Decided' };   /* P8-G: draft, running, decided */
  var STATE_WORD = { collecting: 'Collecting data', winner: 'Winner found', no_difference: 'No difference', control_best: 'Original is best', broken: 'On hold', harmed: 'Not safe', adds: 'Adds revenue', subtracts: 'Takes revenue', unclear: 'Too close to call' };

  // Re-renders on the clock, on test and setting changes and on campaign or variant edits; returns the live world.
  function useW() {
    MC.hooks.useShallow(function (s) { return { t: s.meta.tick, e: s.experiments, m: s.measure, c: s.campaigns, v: s.variants }; });
    return world();
  }
  function run(type, payload) { return MC.store.dispatch({ type: type, payload: payload }); }
  function undoer(setMsg) {
    return function (r, text) {
      if (!r || !r.ok) { setMsg({ tone: 'crit', text: (r && r.error) || 'That did not work.' }); return r; }
      setMsg({ tone: 'good', text: text, undo: r.info || null });
      return r;
    };
  }


  /* ---------------- P8-G (RES-2): a metric name that opens its definition card on hover or focus ----------------
     MC.views.MetricName({ id }) shows the name as a button; hovering or focusing it shows: the plain sentence, the formula, where it comes from, the
     as-of time and whether the definition changed. Definitions come from the metric dictionary (js/core/dictionary.js). */
  MC.views.MetricName = function MetricName(p) {
    var React = R(), st = React.useState(false), on = st[0], setOn = st[1];
    var D = MC.dict, w = world(), d = D && D.get ? D.get(p.id, w) : null;
    if (!d) return h`<span>${p.children}</span>`;
    var lin = null; try { lin = D.lineage ? D.lineage(w, p.id) : null; } catch (e) { lin = null; }
    var srcs = lin && lin.sources ? lin.sources.map(function (s) { return s.label || s.id; }).join(', ') : d.sources.join(', ');
    var uid = 'md-' + p.id;
    return h`<span className="md" onMouseEnter=${function () { setOn(true); }} onMouseLeave=${function () { setOn(false); }}>
      <button type="button" className="md-name" aria-describedby=${on ? uid : undefined} aria-expanded=${on ? 'true' : 'false'} onFocus=${function () { setOn(true); }} onBlur=${function () { setOn(false); }}
        onKeyDown=${function (e) { if (e.key === 'Escape') setOn(false); }} onClick=${function () { setOn(!on); }}>${p.children || d.name}</button>
      ${on ? h`<span className="md-card" role="tooltip" id=${uid}>
        <strong>${d.name}</strong>
        <span>${d.definition}</span>
        <span><em>Worked out as</em> ${d.formula}.</span>
        <span><em>From</em> ${srcs}${lin && lin.asOf !== undefined && lin.asOf !== null ? '; as of ' + MC.fmt.stamp(lin.asOf) : '; as of ' + MC.fmt.stamp(w.meta.tick)}.</span>
        ${d.version > 1 ? h`<span className="md-changed"><em>Definition changed</em> (version ${d.version}); reports built on it are marked.</span>` : null}
      </span>` : null}
    </span>`;
  };

  /* ---------------- one test ---------------- */
  function RateChart(p) {
    var BC = MC.charts && MC.charts.BarChart, r = p.r, pm = r.primary;
    var data = r.arms.map(function (a) { return { key: a.id, label: a.name + (a.id === r.control.id ? ' (to beat)' : ''), value: a.rate === null ? NaN : a.rate, ci: a.n > 0 ? [a.lo, a.hi] : null, color: 'chart-1' }; });
    if (!BC) return null;
    return h`<${BC} data=${data} orientation="h" format="pct" valueLabel=${pm.name} categoryLabel="Variant" highlightKey=${r.winner} ariaLabel=${pm.name + ' per variant with 95% ranges'} />`;
  }

  function Readout(p) {
    var x = p.x, r = p.r;
    if (r.kind === 'holdout') {
      var L = r.lift;
      return h`<div className="xp-read">
        <p className="xp-headline" id=${'xp-headline-' + x.id}>${r.headline}</p>
        <p className="xp-next">${r.next}</p>
        ${L ? h`<p className="xp-dim">${num(L.nTreated || 0)} people messaged, ${num(L.nControl || 0)} held out. ${L.note || ''}</p>` : null}
        ${r.grow ? h`<${Grow} grow=${r.grow} exp=${x} />` : null}
      </div>`;
    }
    var pm = r.primary;
    return h`<div className="xp-read">
      <p className=${cx('xp-headline', 'is-' + r.state)} id=${'xp-headline-' + x.id}>${r.headline}</p>
      <p className="xp-next">${r.next}</p>
      <${RateChart} r=${r} />
      <table className="xp-table">
        <caption className="xp-sr">${'Each variant against ' + r.control.name + ' on ' + pm.name.toLowerCase()}</caption>
        <thead><tr><th scope="col">Variant</th><th scope="col" className="r">Share</th><th scope="col" className="r">${pm.per === 'send' ? 'Sends' : 'Delivered'}</th><th scope="col" className="r">${pm.name}</th><th scope="col" className="r">Against ${r.control.name}</th></tr></thead>
        <tbody>${r.arms.map(function (a) {
          var c = r.compare.filter(function (k) { return k.id === a.id; })[0];
          return h`<tr key=${a.id}><th scope="row">${a.name}</th><td className="r num">${pct(x.split[a.id] || 0, 0)}</td><td className="r num">${num(a.n)}</td><td className="r num">${a.rate === null ? '–' : pct(a.rate, 2)}</td>
            <td className="r num">${c ? (c.rel ? sg(c.ahead) + ' (' + sg(c.rel.lo) + ' to ' + sg(c.rel.hi) + ')' + (c.verdict === 'collecting' ? ' so far' : '') : 'too few ' + (pm.id === 'conversion_rate' ? 'orders' : 'events') + ' to compare') : 'the one to beat'}</td></tr>`;
        })}</tbody>
      </table>
      ${r.guardrails.map(function (g) {
        return h`<p key=${g.id} className=${cx('xp-guard', g.status === 'harmed' && 'is-bad')}>Guardrail, ${g.name.toLowerCase()}: ${g.status === 'harmed' ? 'higher than ' + r.control.name + ' on ' + g.rows.filter(function (q) { return q.harmed; }).map(function (q) { return q.name; }).join(', ') + '.' : (g.status === 'watching' ? 'too few events to judge yet, no harm seen.' : 'no harm seen.')}</p>`;
      })}
      ${r.srm ? h`<p className=${cx('xp-guard', r.srm.flagged && 'is-bad')}>Split check: ${r.srm.flagged ? 'traffic did not follow the plan (p ' + (r.srm.p < 0.0001 ? 'below 0.0001' : r.srm.p.toFixed(4)) + ').' : 'traffic followed the plan.'}</p>` : null}
    </div>`;
  }

  function Grow(p) {
    var g = p.grow, st = R().useState(null), msg = st[0], setMsg = st[1], rep = undoer(setMsg);
    return h`<div className="xp-grow">
      <p className="xp-line"><strong>Proposal:</strong> hold out ${g.to}% of people instead of ${g.from}%.</p>
      <p className="xp-dim">${g.text}</p>
      <div className="xp-actions">${g.real
        ? h`<${Btn} id="xp-grow-settings" onClick=${function () { MC.nav.go('settings', 'measurement'); }}>Open Settings, Measurement<//>`
        : h`<${Btn} id="xp-grow-apply" onClick=${function () { rep(run('measure/set', { holdoutPct: g.to }), 'Holdout is now ' + g.to + '%. Can be undone.'); }}>Hold out ${g.to}%<//>`}
        <span className="xp-dim">Can be undone. People already messaged stay as they were; the larger group fills in as new people are reached.</span></div>
      ${msg ? h`<p className=${cx('xp-msg', 'is-' + msg.tone)} role="status">${msg.text}</p>` : null}
    </div>`;
  }

  function Decision(p) {
    var x = p.x, r = p.r, st = R().useState(null), msg = st[0], setMsg = st[1], rep = undoer(setMsg), rs = R().useState(''), reason = rs[0], setReason = rs[1];
    if (x.status !== 'running') return null;
    var win = r.winner, rec = r.decision;
    var wn = win ? r.compare.filter(function (c) { return c.id === win; })[0] : null;
    var TI = ui('TextInput');
    /* P8-G: every end state records one sentence of reason; it goes to Learnings with the effect and the sample */
    function decide(kind, text) {
      if (kind !== 'keep' && reason.trim().length < 6) { setMsg({ tone: 'crit', text: 'Write one sentence on why, so the team can learn from it.' }); return; }
      rep(run('experiment/decide', { id: x.id, decision: kind, variantId: kind === 'ship' ? win : undefined, reason: reason.trim() || undefined }), text);
    }
    return h`<div className="xp-decide" role="group" aria-label="Decision">
      <p className="xp-line"><strong>Your decision.</strong> ${rec === 'ship' ? 'The agent recommends shipping ' + (wn ? wn.name : 'the winner') + '.' : (rec === 'keep' ? 'The agent recommends keeping it running: not enough data to decide.' : 'The agent recommends concluding or stopping.')}</p>
      <label className="xp-line" htmlFor=${'xp-reason-' + x.id}>Why, in one sentence</label>
      ${TI ? h`<${TI} id=${'xp-reason-' + x.id} value=${reason} placeholder="For example: B won on clicks and unsubscribes did not move." onChange=${setReason} />` : h`<input id=${'xp-reason-' + x.id} value=${reason} onChange=${function (e) { setReason(e.target.value); }} />`}
      <div className="xp-actions">
        ${win ? h`<${Btn} id=${'xp-ship-' + x.id} kind=${rec === 'ship' ? 'primary' : 'secondary'} onClick=${function () { decide('ship', 'Shipped. All traffic now goes to ' + (wn ? wn.name : 'the winner') + '. Saved to Learnings. Can be undone.'); }}>Ship ${wn ? wn.name : 'winner'}<//>` : null}
        <${Btn} id=${'xp-conclude-' + x.id} kind=${rec === 'stop' ? 'primary' : 'secondary'} onClick=${function () { decide('conclude', 'Concluded with no change. Saved to Learnings. Can be undone.'); }}>Conclude, no change<//>
        <${Btn} id=${'xp-keep-' + x.id} kind=${rec === 'keep' ? 'primary' : 'secondary'} onClick=${function () { decide('keep', 'Kept running.'); }}>Defer, keep running<//>
        <${Btn} id=${'xp-stop-' + x.id} kind="secondary" onClick=${function () { decide('abandon', 'Abandoned. The earlier traffic split is back. Saved to Learnings. Can be undone.'); }}>Abandon<//>
      </div>
      <p className="xp-dim">${win ? 'Shipping sends everyone in this channel to the winner. ' : ''}Every choice can be undone from the activity list.</p>
      ${msg ? h`<p className=${cx('xp-msg', 'is-' + msg.tone)} role="status">${msg.text}</p>` : null}
    </div>`;
  }

  /* P8-G: the five stages of a test */
  function Stages(p) {
    var st = X().stages(p.w, p.x);
    return h`<ol className="xp-stages" aria-label="Where this test is">${st.map(function (s) { return h`<li key=${s.id} className=${cx('xp-stage', 'is-' + s.state)} aria-current=${s.state === 'now' ? 'step' : undefined}><strong>${s.label}</strong><span>${s.text}</span></li>`; })}</ol>`;
  }
  /* P8-G: exploratory cuts, labelled and counted */
  function Cuts(p) {
    var x = p.x, w = p.w, sel = R().useState(null), cut = sel[0], setCut = sel[1], res = cut ? X().cut(w, x, cut) : null;
    function look(id) { setCut(id); run('experiment/cut', { id: x.id, cut: id }); }
    return h`<div className="xp-cuts" id=${'xp-cuts-' + x.id}>
      <p className="xp-line"><strong>Cuts.</strong> <span id=${'xp-cutlabel-' + x.id}>${X().cutLabel(x)}</span></p>
      <div className="xp-actions">${X().CUTS.map(function (c) { return h`<${Btn} key=${c.id} id=${'xp-cut-' + c.id + '-' + x.id} kind=${cut === c.id ? 'primary' : 'secondary'} onClick=${function () { look(c.id); }}>${c.label}<//>`; })}</div>
      ${res ? (res.ok ? h`<ul className="xp-list">${res.rows.map(function (q) { return h`<li key=${q.id}>${q.name}: ${q.rel ? sg(q.ahead) + ' (range ' + sg(q.rel.lo) + ' to ' + sg(q.rel.hi) + ')' : 'too few events to compare'}, ${num(res.n)} per variant. Exploratory, never decides.</li>`; })}</ul>` : h`<p className="xp-dim">${res.text}</p>`) : null}
    </div>`;
  }
  /* P8-G: cumulative exposure per variant, with the table view */
  function Exposure(p) {
    var ex = X().exposure(p.w, p.x);
    if (!ex || ex.rows.length < 2) return null;
    return h`<${Details} id=${'xp-exp-' + p.x.id} summary="Sends per variant over time">
      <p className="xp-dim">${ex.uneven ? 'The split is uneven: a variant is getting a different share than planned.' : 'Cumulative sends per variant; an even split keeps the lines together.'}</p>
      <table className="xp-table"><caption className="xp-sr">Cumulative sends per variant by day</caption><thead><tr><th scope="col">Day</th>${ex.ids.map(function (id) { return h`<th scope="col" className="r" key=${id}>${ex.names[id]}</th>`; })}</tr></thead>
      <tbody>${ex.rows.slice(-10).map(function (r) { return h`<tr key=${r.day}><th scope="row">${MC.time && MC.time.dayLabel ? MC.time.dayLabel(r.day, { style: 'short' }) : 'Day ' + r.day}</th>${ex.ids.map(function (id) { return h`<td className="r num" key=${id}>${num(r[id])}</td>`; })}</tr>`; })}</tbody></table>
    <//>`;
  }

  /* P8-G: Learnings, the library of what finished tests found */
  function Learnings(p) {
    var ls = X().learnings(p.w), qs = R().useState(''), q = qs[0], setQ = qs[1], TI = ui('TextInput');
    var shown = q.trim() ? ls.filter(function (l) { return (l.question + ' ' + l.reason + ' ' + l.campaign + ' ' + l.decisionWord).toLowerCase().indexOf(q.trim().toLowerCase()) >= 0; }) : ls;
    return h`<section className="xp-learn" id="xp-learnings" aria-labelledby="xp-learn-h">
      <h3 id="xp-learn-h" className="xp-sub">Learnings</h3>
      ${ls.length ? h`<div>
        ${TI ? h`<label className="xp-sr" htmlFor="xp-learn-q">Search learnings</label><${TI} id="xp-learn-q" value=${q} placeholder="Search what the team learned" onChange=${setQ} />` : null}
        <ul className="xp-learnings">${shown.map(function (l) { return h`<li key=${l.id} className="xp-learning" id=${'xp-learning-' + l.id}>
          <p className="xp-line"><strong>${l.decisionWord}.</strong> ${l.question}</p>
          <p className="xp-dim">Effect ${l.effectText}${l.n ? ', ' + num(l.n) + ' per variant' : ''}. ${l.campaign}${l.channel ? ', ' + MC.CH.LABEL[l.channel] : ''}. ${l.reason ? 'Why: ' + l.reason : ''}</p></li>`; })}</ul>
        ${!shown.length ? h`<p className="xp-dim">Nothing matches.</p>` : null}</div>`
        : h`<p className="xp-dim">Nothing learned yet. When a test is decided, what it found and why you decided are kept here, and the Planner cites them in later plans.</p>`}
    </section>`;
  }

  function Card(p) {
    var x = p.x, w = p.w, r = X().readout(w, x), c = w.campaigns.byId[x.target.campaignId], pm = X().metric(x.primary) || { name: 'Revenue per person' };
    var st = R().useState(null), msg = st[0], setMsg = st[1], rep = undoer(setMsg);
    var word = x.status === 'running' && r ? STATE_WORD[r.state] || STATUS[x.status] : STATUS[x.status];
    var res = x.result;
    return h`<section className=${cx('xp-card', 'is-' + x.status)} aria-labelledby=${'xp-t-' + x.id} id=${'xp-' + x.id}>
      <header className="xp-head">
        <h3 id=${'xp-t-' + x.id} className="xp-title">${x.question}</h3>
        <p className="xp-status"><strong>${word}</strong>${x.status === 'running' ? ', ' + (r.elapsedDays || 0) + ' full ' + ((r.elapsedDays || 0) === 1 ? 'day' : 'days') + ' of data' : ''} <span className="xp-dim">&middot; ${c ? c.name : ''}${x.target.channel ? ', ' + MC.CH.LABEL[x.target.channel] : ', holdout'}</span></p>
      </header>
      ${x.hypothesis ? h`<p className="xp-line">${x.hypothesis}</p>` : null}
      <${Stages} w=${w} x=${x} />
      <p className="xp-method" id=${'xp-method-' + x.id}><strong>${X().METHOD.name}.</strong> ${X().methodText(w, x, r)}</p>
      ${x.status === 'draft' && p.readOnly ? h`<p className="xp-dim">A draft. Start or remove it in Campaigns, Experiments.</p>` : null}
      ${x.status === 'draft' && !p.readOnly ? h`<div className="xp-actions"><${Btn} id=${'xp-start-' + x.id} kind="primary" onClick=${function () { rep(run('experiment/start', { id: x.id }), 'Started. Can be undone: the earlier split comes back.'); }}>Start test<//>
          <${Btn} onClick=${function () { rep(run('experiment/restore', { id: x.id, exp: null }), 'Removed.'); }}>Remove<//></div>
        <p className="xp-dim">Starting sets the split below on ${c ? c.name : 'the campaign'} and the Variant Optimizer leaves it alone while the test runs.</p>` : null}
      ${x.status === 'running' && r ? h`<${Readout} x=${x} r=${r} />` : null}
      ${x.status === 'running' && r && !p.readOnly ? h`<${Decision} x=${x} r=${r} />` : null}
      ${x.status === 'running' && r && p.readOnly ? h`<p className="xp-dim">Decide, keep running or stop it in Campaigns, Experiments.</p>` : null}
      ${(x.status === 'decided' || x.status === 'stopped') ? h`<p className="xp-headline">${res && res.headline ? res.headline : 'Closed.'}</p>
        <p className="xp-dim">${x.decision ? X().decisionWord(x.decision.kind) : 'Closed'} ${MC.fmt.stamp(x.endTick)}.${x.decision && x.decision.reason ? ' Why: ' + x.decision.reason : ''}</p>` : null}
      ${x.status === 'running' && r && r.kind === 'variants' && !r.srm ? h`<p className="xp-guard">Split check: not enough sends yet to check the split (needs 200).</p>` : null}
      ${x.status === 'running' && r && r.kind === 'variants' ? h`<${Cuts} x=${x} w=${w} /><${Exposure} x=${x} w=${w} />` : null}
      ${msg ? h`<p className=${cx('xp-msg', 'is-' + msg.tone)} role="status">${msg.text}</p>` : null}
      <${Details} id=${'xp-d-' + x.id} summary="Sample, method and where the numbers come from">
        <dl className="xp-facts">
          <div><dt>Result that decides</dt><dd>${pm.dictId ? h`<${MC.views.MetricName} id=${pm.dictId}>${pm.name}<//>` : pm.name}${pm.def ? ': ' + pm.def : ''}${pm.fromDictionary ? ' (from the metric dictionary)' : ''}</dd></div>
          <div><dt>Smallest change worth finding</dt><dd>${pct(x.mde, 0)} better or worse than the one to beat</dd></div>
          ${x.plan && x.plan.perArm ? h`<div><dt>Sample needed</dt><dd>${num(x.plan.perArm)} per variant at 5% chance of a false alarm and 80% chance of finding a real ${pct(x.mde, 0)} change${x.plan.days ? '; about ' + x.plan.days + ' days when planned' : ''}</dd></div>` : null}
          <div><dt>Counted from</dt><dd>${x.startTick !== null && x.startTick !== undefined ? 'the first full day after ' + MC.fmt.stamp(x.startTick) : 'not started'}; as of ${MC.fmt.stamp(w.meta.tick)}</dd></div>
          <div><dt>How it is read</dt><dd>${X().METHOD.long}${x.variants.length > 2 ? ' With several variants against one, the false-alarm rate is widened (Sidak).' : ''}</dd></div>
          ${x.status === 'running' && r.kind === 'variants' && r.srm ? h`<div><dt>Split check</dt><dd>${num(r.srm.total)} sends; chi-square ${r.srm.chi.toFixed(2)}, p ${r.srm.p.toFixed(4)}. Flagged below 0.001.</dd></div>` : null}
        </dl>
      <//>
    </section>`;
  }

  /* ---------------- new test ---------------- */
  function NewTest() {
    var React = R(), w = useW();
    var s1 = React.useState(''), text = s1[0], setText = s1[1];
    var s2 = React.useState(null), rd = s2[0], setRd = s2[1];       // the reading (editable chips)
    var s3 = React.useState(null), msg = s3[0], setMsg = s3[1];
    var rep = undoer(setMsg);
    var tt = X().testable(w);
    function read() {
      var d = X().draftFromSentence(w, text);
      setRd({ sentence: text, reading: d.reading, missing: d.missing, question: d.question, options: d.options });
      setMsg(null);
    }
    function patch(k, v) {
      setRd(function (o) {
        var r = Object.assign({}, o.reading); r[k] = v === '' ? null : v;
        if (k === 'campaignId') r.channel = null;
        var missing = [];
        if (!r.campaignId) missing.push('campaign');
        if (r.kind === 'variants' && !r.channel) missing.push('channel');
        if (r.kind === 'variants' && !r.metric) missing.push('metric');
        return { sentence: o.sentence, reading: r, missing: missing, question: o.question, options: o.options };
      });
    }
    var rr = rd && rd.reading, card = null, chOpts = [];
    if (rr && rr.campaignId) {
      chOpts = tt.filter(function (t) { return t.campaignId === rr.campaignId; });
      if (rr.kind === 'variants' && !rr.channel && chOpts.length === 1) rr = Object.assign({}, rr, { channel: chOpts[0].channel });
    }
    var ready = rr && rr.campaignId && (rr.kind === 'holdout' || (rr.channel && rr.metric));
    if (ready) card = X().cardFor(w, { campaignId: rr.campaignId, channel: rr.channel, kind: rr.kind, primary: rr.kind === 'holdout' ? 'revenue_per_person' : rr.metric, mde: rr.mde || (rd.mde || undefined), question: undefined });
    var mdeNow = card && card.ok ? card.payload.mde : 0.1;
    var s4 = React.useState(null), mdeSet = s4[0], setMde = s4[1];
    if (card && card.ok && mdeSet !== null && mdeSet !== card.payload.mde) card = X().cardFor(w, { campaignId: rr.campaignId, channel: rr.channel, kind: rr.kind, primary: rr.kind === 'holdout' ? 'revenue_per_person' : rr.metric, mde: mdeSet });
    var c = card && card.ok ? card : null, pl = c && c.payload, pw = c && c.power;
    var camp = rr && rr.campaignId ? w.campaigns.byId[rr.campaignId] : null;
    var allCampaigns = rr && rr.kind === 'holdout' ? w.campaigns.order.filter(function (id) { return w.campaigns.byId[id].status !== 'draft'; }) : tt.map(function (t) { return t.campaignId; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
    var SelectC = ui('Select'), TextInput = ui('TextInput');
    function create(andStart) {
      var r = run('experiment/create', pl);
      if (!r.ok) { setMsg({ tone: 'crit', text: r.error }); return; }
      if (andStart) {
        var s = run('experiment/start', { id: r.created[0] });
        if (!s.ok) { setMsg({ tone: 'crit', text: 'Saved as a draft. It can not start yet: ' + s.error }); }
        else setMsg({ tone: 'good', text: 'Started. Can be undone: the earlier split comes back.' });
      } else setMsg({ tone: 'good', text: 'Saved as a draft.' });
      setRd(null); setText(''); setMde(null);
    }
    var canStart = camp && (camp.status === 'live' || (rr.kind === 'holdout' && camp.status !== 'draft'));
    return h`<section className="xp-new" aria-labelledby="xp-new-h">
      <h3 id="xp-new-h" className="xp-title">What do you want to find out?</h3>
      <form className="xp-ask" onSubmit=${function (e) { e.preventDefault(); read(); }}>
        <label className="xp-sr" htmlFor="xp-ask-input">Your question</label>
        <${TextInput} id="xp-ask-input" value=${text} placeholder="Does a shorter subject line get more clicks on the Popular products email?" onChange=${setText} />
        <${Btn} id="xp-ask-go" kind="primary" type="submit" disabled=${!text.trim()}>Write the test<//>
      </form>
      ${rd ? h`<div className="xp-reading" aria-live="polite">
        <p className="xp-dim">What I understood. Change anything that is wrong.</p>
        <div className="xp-chips">
          <label className="xp-chip">Test<${SelectC} id="xp-r-kind" value=${rr.kind} options=${[{ value: 'variants', label: 'Compare versions' }, { value: 'holdout', label: 'Does it add anything (holdout)' }]} onChange=${function (v) { patch('kind', v); }} /></label>
          <label className=${cx('xp-chip', !rr.campaignId && 'is-open')}>Campaign<${SelectC} id="xp-r-camp" value=${rr.campaignId || ''} placeholder="Choose" options=${allCampaigns.map(function (id) { return { value: id, label: w.campaigns.byId[id].name }; })} onChange=${function (v) { patch('campaignId', v); }} /></label>
          ${rr.kind === 'variants' ? h`<label className=${cx('xp-chip', !rr.channel && 'is-open')}>Channel<${SelectC} id="xp-r-ch" value=${rr.channel || ''} placeholder="Choose" options=${chOpts.map(function (t) { return { value: t.channel, label: MC.CH.LABEL[t.channel] }; })} onChange=${function (v) { patch('channel', v); }} /></label>
          <label className=${cx('xp-chip', !rr.metric && 'is-open')}>Decided by<${SelectC} id="xp-r-metric" value=${rr.metric || ''} placeholder="Choose" options=${X().PRIMARY_CHOICES.map(function (id) { return { value: id, label: X().metric(id).name }; })} onChange=${function (v) { patch('metric', v); }} /></label>` : null}
        </div>
        ${!ready && rd.question ? h`<p className="xp-ask-q" role="status"><strong>One question:</strong> ${rd.question}</p>` : null}
        ${!tt.length && rr.kind === 'variants' ? h`<p className="xp-dim">No live message has two or more versions yet. Add a second variant to a campaign, or test a holdout.</p>` : null}
      </div>` : null}
      ${card && !card.ok ? h`<p className="xp-msg is-crit" role="alert">${card.error}</p>` : null}
      ${c ? h`<div className="xp-preview">
        <h4 className="xp-sub">The test card</h4>
        <p className="xp-line"><strong>Question.</strong> ${pl.question}</p>
        <p className="xp-line"><strong>Hypothesis.</strong> ${pl.hypothesis}</p>
        ${pl.kind === 'variants' ? h`<table className="xp-table"><caption className="xp-sr">Planned split</caption><thead><tr><th scope="col">Variant</th><th scope="col" className="r">Traffic now</th><th scope="col" className="r">Traffic in the test</th></tr></thead><tbody>
          ${pl.variants.map(function (id) { var cur = (camp.alloc[pl.target.channel] || {})[id] || 0, v = w.variants.byId[id]; return h`<tr key=${id}><th scope="row">Variant ${v.name}${id === pl.control ? ' (to beat)' : ''}</th><td className="r num">${pct(cur, 0)}</td><td className="r num">${pct(pl.split[id], 0)}</td></tr>`; })}</tbody></table>
          <p className="xp-line"><strong>Decided by</strong> ${X().metric(pl.primary).name.toLowerCase()}. <strong>Guardrail:</strong> unsubscribe rate must not rise.</p>
          <div className="xp-mde"><label htmlFor="xp-mde-in" className="xp-line"><strong>Smallest change worth finding:</strong> <output className="num">${pct(pl.mde, 0)}</output></label>
            <input id="xp-mde-in" type="range" min="5" max="100" step="5" value=${Math.round(pl.mde * 100)} onChange=${function (e) { setMde(+e.target.value / 100); }} aria-label="Smallest change worth finding, percent" /></div>
          <p className="xp-line" id="xp-power">${pw.ok ? X().powerText(pw, pl.primary === 'open_rate' ? 'delivered messages' : 'sends') : pw.reason}</p>
          ${pw.ok && pw.dailySends > 0 ? (function () { var m14 = X().mdeFor({ baseline: pw.baseline, arms: pw.arms, dailySends: pw.dailySends }, 14); return h`<p className="xp-dim">${m14 ? 'In 14 days this could find a change of about ' + pct(m14, 0) + ' or more.' : 'At this pace 14 days is not enough to find any realistic change: there is too little sending.'}</p>`; })() : null}
          <p className="xp-dim">Starting sets this split on ${camp.name}, ${MC.CH.LABEL[pl.target.channel]}. Can be undone: the earlier split comes back. The Variant Optimizer leaves the channel alone while the test runs.</p>`
          : h`<p className="xp-line">People who are messaged against people held out from every message. The range narrows as more people are reached; no verdict is shown under 100 held-out people.</p>`}
        <div className="xp-actions"><${Btn} id="xp-create-start" kind="primary" disabled=${!canStart} onClick=${function () { create(true); }}>Start test<//>
          <${Btn} id="xp-create-draft" onClick=${function () { create(false); }}>Save for later<//>
          ${!canStart ? h`<span className="xp-dim">${camp.name} is ${camp.status}; it can start once the campaign is live.</span>` : null}</div>
      </div>` : null}
      ${msg ? h`<p className=${cx('xp-msg', 'is-' + msg.tone)} role="status">${msg.text}</p>` : null}
    </section>`;
  }

  /* P8-A: tests are set up in Campaigns (Campaigns -> Experiments, MC.views.experiments with author=true). Results shows them read-only:
     what is running, what was decided, and the library of finished tests. */
  function View(props) {
    var w = useW();
    var list = X().list(w), readOnly = !(props && props.author);
    var open = list.filter(function (x) { return x.status === 'running' || x.status === 'draft'; }), done = list.filter(function (x) { return x.status === 'decided' || x.status === 'stopped'; });
    var running = open.filter(function (x) { return x.status === 'running'; }).length;
    if (readOnly) return h`<div className="xp xp--read" id="results-experiments">
      <p className="xp-lede">${list.length ? (running ? running + (running === 1 ? ' test is running. ' : ' tests are running. ') : 'No test is running. ') + done.length + (done.length === 1 ? ' test has' : ' tests have') + ' been decided.' : 'No tests yet.'} Tests are set up and decided in Campaigns.</p>
      <p><${Btn} id="xp-open-campaigns" kind="secondary" onClick=${function () { MC.nav.go('campaigns', { mode: 'experiments' }); }}>Set up or manage tests<//></p>
      ${open.map(function (x) { return h`<${Card} key=${x.id} x=${x} w=${w} readOnly=${true} />`; })}
      ${done.length ? h`<section aria-labelledby="xp-lib-h"><h3 id="xp-lib-h" className="xp-sub">Library of finished tests</h3>${done.map(function (x) { return h`<${Card} key=${x.id} x=${x} w=${w} readOnly=${true} />`; })}</section>` : null}
      ${!list.length ? h`<p className="xp-dim">When a test finishes, what it found and what was decided are kept here.</p>` : null}
      <${Learnings} w=${w} />
    </div>`;
    return h`<div className="xp" id="results-experiments">
      <p className="xp-lede">${running ? running + (running === 1 ? ' test is running. ' : ' tests are running. ') : ''}Ask a question. The agent writes the test, you start it, and at the end it brings you one decision. A test never names a winner before it has enough data.</p>
      <${NewTest} />
      ${open.map(function (x) { return h`<${Card} key=${x.id} x=${x} w=${w} />`; })}
      ${!list.length ? h`<p className="xp-dim">No tests yet. Ask a question above, for example whether a shorter subject line gets more clicks.</p>` : null}
      ${done.length ? h`<${Details} id="xp-done" summary=${'Finished tests (' + done.length + ')'}>${done.map(function (x) { return h`<${Card} key=${x.id} x=${x} w=${w} />`; })}<//>` : null}
      <${Learnings} w=${w} />
    </div>`;
  }
  MC.views.experiments = View;

  /* ---------------- attribution panel (mounted in Results > Advanced analysis) ---------------- */
  function AttributionPanel(p) {
    var React = R(), w = useW(), f = p.f || {};
    var m = w.measure || {}, ss = React.useState(null), over = ss[0], setOver = ss[1];
    var win = over || X().lookbackDays(w), model = m.model || 'last';
    var range = f.range && f.range.from !== undefined ? f.range : null;
    var att = X().attribution(w, { windowDays: win, campaignIds: f.campaignIds, from: range ? range.from : undefined, to: range ? range.to : undefined });
    var inc = X().incrementality(w, att, model);
    var BC = MC.charts && MC.charts.BarChart, Seg = ui('Segmented');
    if (!(att.total > 0)) return h`<div id="analytics-attribution" className="xp-attr"><h3 className="xp-sub">Attribution</h3><p className="xp-line">No orders have followed a message or ad in the last ${win} days yet, so there is nothing to share out.</p></div>`;
    var wide = att.channels.slice().sort(function (a, b) { return b.spread - a.spread; })[0];
    var chn = function (c) { return MC.CH.LABEL[c] || c; };
    var data = att.channels.filter(function (c) { return c.max > 0.005; }).map(function (c) { return { key: c.ch, label: chn(c.ch), value: c.share[model], ci: [c.min, c.max], color: 'chart-1' }; });
    return h`<div id="analytics-attribution" className="xp-attr">
      <h3 className="xp-sub">Who gets the credit depends on the model</h3>
      <p className="xp-headline" id="xp-attr-headline">${wide && wide.spread >= 0.01 ? chn(wide.ch) + ' gets ' + pct(wide.min, 0) + ' to ' + pct(wide.max, 0) + ' of the credit depending on the model.' : 'The five models agree within a point on every channel.'}
        <span className="xp-dim"> ${MC.fmt.money(att.total, { compact: true })} of orders in ${att.windowDays} ${att.windowDays === 1 ? 'day' : 'days'} of lookback; every model shares the same total.</span></p>
      ${BC ? h`<${BC} data=${data} orientation="h" format="pct" valueLabel=${'Share of credit, ' + X().MODELS.filter(function (q) { return q.id === model; })[0].label.toLowerCase()} categoryLabel="Channel" ariaLabel="Share of credit by channel; the whiskers show the lowest and highest share across the five models" />` : null}
      <div className="xp-actions">
        ${Seg ? h`<${Seg} id="xp-attr-model" label="Model shown" value=${model} options=${X().MODELS.map(function (q) { return { value: q.id, label: q.short }; })} onChange=${function (v) { run('measure/set', { model: v }); }} />` : null}
        ${Seg ? h`<${Seg} id="xp-attr-window" label="Lookback" value=${win} options=${X().WINDOWS.map(function (d) { return { value: d, label: d + (d === 1 ? ' day' : ' days') }; })} onChange=${function (v) { setOver(v); }} />` : null}
        ${over && over !== X().lookbackDays(w) ? h`<${Btn} id="xp-attr-save" onClick=${function () { run('measure/set', { lookbackDays: over }); setOver(null); }}>Use ${over} days everywhere<//>` : null}
      </div>
      <table className="xp-table" id="xp-attr-table"><caption className="xp-sr">Credited revenue by channel under each model</caption>
        <thead><tr><th scope="col">Channel</th>${X().MODELS.map(function (q) { return h`<th scope="col" className="r" key=${q.id}>${q.short}</th>`; })}<th scope="col" className="r">Spread</th></tr></thead>
        <tbody>${att.channels.map(function (c) { return h`<tr key=${c.ch}><th scope="row">${chn(c.ch)}</th>${X().MODELS.map(function (q) { return h`<td className="r num" key=${q.id}>${MC.fmt.money(c.credit[q.id], { compact: true })}</td>`; })}<td className="r num">${(c.spread * 100).toFixed(1)} pp</td></tr>`; })}</tbody></table>
      <h4 className="xp-sub">Credited against caused</h4>
      ${inc.read.length ? h`<p className="xp-line" id="xp-incr">Of ${MC.fmt.money(inc.credited, { compact: true })} credited (${X().MODELS.filter(function (q) { return q.id === model; })[0].label.toLowerCase()}), the ${MC.metrics && (MC.metrics.holdoutLabel && MC.store && MC.store.getState() ? MC.metrics.holdoutLabel(MC.store.getState()) : MC.metrics.HOLDOUT_LABEL) || '5% held out'} comparison says about <strong className="num">${MC.fmt.money(inc.caused, { compact: true })}</strong> was caused by messaging. ${inc.read.length} ${inc.read.length === 1 ? 'campaign has' : 'campaigns have'} a finished holdout read and ${inc.read.length === 1 ? 'its' : 'their'} credit is scaled by it; ${inc.pending.length} ${inc.pending.length === 1 ? 'has' : 'have'} none yet and ${inc.pending.length === 1 ? 'is' : 'are'} left as credited.</p>
        <table className="xp-table"><caption className="xp-sr">Credited and caused revenue by channel</caption><thead><tr><th scope="col">Channel</th><th scope="col" className="r">Credited</th><th scope="col" className="r">Caused (holdout-scaled)</th><th scope="col" className="r">Still unread</th></tr></thead>
        <tbody>${inc.rows.map(function (r) { return h`<tr key=${r.ch}><th scope="row">${chn(r.ch)}</th><td className="r num">${MC.fmt.money(r.credited, { compact: true })}</td><td className="r num">${MC.fmt.money(r.calibrated, { compact: true })}</td><td className="r num">${r.unread > 0 ? MC.fmt.money(r.unread, { compact: true }) : '–'}</td></tr>`; })}</tbody></table>`
        : h`<p className="xp-line">No campaign has a holdout comparison with enough people yet, so credit cannot be checked against what was caused.</p>`}
      <${Details} id="xp-attr-how" summary="How each model works">
        <ul className="xp-list">${X().MODELS.map(function (q) { return h`<li key=${q.id}><strong>${q.label}.</strong> ${q.text}</li>`; })}</ul>
        <p className="xp-dim">A touch is a message sent or an ad clicked, from the last eight each person had. Only touches inside the lookback count. Switching the model or the lookback never changes the total of orders that had a touch; it moves the split. The holdout is the reference: a campaign with a read has its credit multiplied by incremental over credited.</p>
      <//>
    </div>`;
  }
  MC.views.experiments_attribution = AttributionPanel;
  MC.views.attributionPanel = AttributionPanel;
})();
