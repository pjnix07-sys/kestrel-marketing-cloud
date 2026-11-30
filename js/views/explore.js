/* Marketing Cloud - Explore (MC.views.explore) and the drill-down panel (MC.ui.DrillDown). Phase 6, lane M4.
   Results → Explore: where people drop off (funnels), how groups of customers behave (cohorts), what broke from the expected range
   (alerts, with a backtest before you save a rule) and why a number moved. Every bar, point, cell and drop-off opens the same drill-down:
   the people (masked), sends or orders behind it, compared with the previous period, with "Save as audience" in two clicks.
   Reads MC.explore (js/core/explore.js); every change is a logged catalog action. Mount: <MC.explore.Mount /> or <MC.views.explore />.
   Any chart can open the drill-down: MC.explore.drillOpen({who:'day', day, metric}) (host: MC.explore.DrillHost, mounted once in the shell). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  MC.ui = MC.ui || {};
  var assign = Object.assign;

  function R() { return window.React; }
  function h() { return MC.html.apply(null, arguments); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function X() { return MC.explore; }
  function world() { return MC.store.getState(); }
  function num(n) { return MC.fmt.num(Math.round(n)); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function pct(p, dp) { return fin(p) ? MC.fmt.pct(p, dp == null ? 1 : dp) : '—'; }
  function rangeText(r, dp) { return r && r.n > 0 ? pct(r.lo, dp) + ' to ' + pct(r.hi, dp) : '—'; }
  function dayShort(d) { return MC.time.dayLabel(d, { style: 'short' }); }
  function Btn(p) { var B = ui('Button'); return h`<${B} ...${p}>${p.children}<//>`; }
  function useRev() {
    var tick = MC.hooks.useSelect(function (w) { return w && w.meta ? w.meta.tick : 0; });
    var n = MC.hooks.useSelect(function (w) { return w && w.log ? w.log.length : 0; });
    return Math.floor(tick / 6) + ':' + n;
  }

  /* ======================= the drill-down panel ======================= */
  function PeopleTable(p) {
    var r = p.res;
    if (!r.rows || !r.rows.length) return null;
    return h`<div className="ex-people">
      <table className="ex-table"><caption className="ex-sr">People behind this number, names masked</caption>
        <thead><tr><th scope="col">Person</th><th scope="col">About them</th></tr></thead>
        <tbody>${r.rows.map(function (x) { return h`<tr key=${x.id}><td>${x.name}</td><td className="ex-dim">${x.detail}</td></tr>`; })}</tbody>
      </table>
      ${r.more ? h`<p className="ex-dim">and ${num(r.more)} more. Save them as an audience to see everyone.</p>` : null}
    </div>`;
  }

  function DrillDown(p) {
    var Drawer = ui('Drawer'), React = R();
    var rev = useRev(), st = React.useState([p.spec]), stack = st[0], setStack = st[1];
    var nm = React.useState(''), name = nm[0], setName = nm[1], sv = React.useState(null), saved = sv[0], setSaved = sv[1];
    React.useEffect(function () { setStack([p.spec]); setSaved(null); }, [p.spec]);
    var spec = stack[stack.length - 1];
    var res = React.useMemo(function () { try { return X().drill(world(), spec); } catch (e) { return { ok: false, why: 'This could not be opened.' }; } }, [spec, rev]);
    React.useEffect(function () { setName(res && res.audienceName ? res.audienceName : ''); setSaved(null); }, [res && res.audienceName, spec]);
    function open(c) { setStack(stack.concat([{ who: 'campaign', campaignId: c.id, outcome: c.outcome === 'reached' ? 'enrolled' : c.outcome }])); }
    function save() {
      var r = X().saveAudience(world(), res, name);
      if (r && r.ok) { var created = r.created && r.created[0]; setSaved({ ok: true, text: 'Saved “' + name.trim() + '” with ' + num(res.ids.length) + ' people. You can remove it from Audiences any time.', id: created }); }
      else setSaved({ ok: false, text: (r && r.error) || 'That did not save.' });
    }
    function undo() {
      if (!saved || !saved.id) return;
      var r = MC.store.dispatch({ type: 'segment/remove', payload: { id: saved.id } });
      setSaved({ ok: !!(r && r.ok), text: r && r.ok ? 'Removed. The audience is gone.' : 'Could not remove it.' });
    }
    var foot = res && res.ok && res.canSave ? h`<div className="ex-save">
        <label className="ex-label" htmlFor="ex-save-name">Audience name</label>
        <input id="ex-save-name" className="ex-input" value=${name} maxLength="60" onInput=${function (e) { setName(e.target.value); }} />
        <${Btn} kind="primary" onClick=${save} disabled=${!name.trim() || (saved && saved.ok)}>Save ${num(res.ids.length)} people as an audience<//>
        ${saved ? h`<p className=${cx('ex-msg', saved.ok ? 'is-good' : 'is-crit')} role="status">${saved.text}${saved.ok && saved.id ? h` <button type="button" className="ex-link" onClick=${undo}>Undo</button> <button type="button" className="ex-link" onClick=${function () { if (MC.nav) MC.nav.go('audiences'); p.onClose(); }}>Open Audiences</button>` : null}</p>` : null}
      </div>` : null;
    var title = res && res.ok ? res.title : 'Underlying numbers';
    var body = !res || !res.ok ? h`<${ui('EmptyState')} title="Nothing to show here yet." body=${(res && res.why) || ''} compact />` : h`<div className="ex-drill">
      ${stack.length > 1 ? h`<button type="button" className="ex-link" onClick=${function () { setStack(stack.slice(0, -1)); }}>Back</button>` : null}
      <p className="ex-sentence">${res.sentence}</p>
      ${res.compare ? h`<p className="ex-compare">${res.compare.curText} against ${res.compare.text} ${res.compare.label.toLowerCase()}.</p>` : null}
      ${res.note ? h`<p className="ex-note">${res.note}</p>` : null}
      ${res.byCampaign && res.byCampaign.length ? h`<section aria-label="Where it came from"><h3 className="ex-h4">Where it came from</h3>
        <ul className="ex-list">${res.byCampaign.map(function (c) { return h`<li key=${c.id}><button type="button" className="ex-row-btn" onClick=${function () { open(c); }}><span>${c.label}</span><span className="num">${num(c.n)}</span></button></li>`; })}</ul></section>` : null}
      ${res.kind === 'people' ? h`<section aria-label="People"><h3 className="ex-h4">${res.total ? num(res.total) + (res.total === 1 ? ' person' : ' people') : 'No people listed'}</h3><${PeopleTable} res=${res} /></section>` : null}
      <p className="ex-asof num">As of ${MC.time.stampLabel(res.asOf)}. Names are masked; no addresses or numbers are shown.</p>
    </div>`;
    return h`<${Drawer} open=${true} onClose=${p.onClose} title=${title} id="ex-drill" width=${520} footer=${foot}>${body}<//>`;
  }
  MC.ui.DrillDown = DrillDown;

  /* ======================= shared small parts ======================= */
  function Select(p) {
    var S = ui('Select');
    return h`<label className="ex-field"><span className="ex-label">${p.label}</span><${S} id=${p.id} value=${p.value} options=${p.options} onChange=${p.onChange} size="sm" /></label>`;
  }
  function Seg(p) { var S = ui('Segmented'); return h`<div className="ex-field"><span className="ex-label" id=${p.id + '-l'}>${p.label}</span><${S} id=${p.id} label=${p.label} value=${p.value} options=${p.options} onChange=${p.onChange} size="sm" /></div>`; }
  function useFocus() {
    var f = MC.hooks.useUi(function (s) { return s.focus && s.focus.explore; }) || {};
    return [f, function (patch) { MC.uiStore.setFocus('explore', patch); }];
  }
  function Sure(p) {
    var v = p.v, words = { clear: 'Clear cause', partly: 'Partly explained', cant: "Can't tell" };
    return h`<span className=${cx('ex-chip', 'is-' + v)}>${words[v] || v}</span>`;
  }

  /* ======================= funnel ======================= */
  function Bars(p) {
    var f = p.f, first = f.steps[0].count || 1;
    return h`<ol className="ex-steps" aria-label=${'Funnel: ' + f.steps.map(function (s) { return s.label + ' ' + num(s.count); }).join(', ')}>
      ${f.steps.map(function (s, k) {
        var w = Math.max(s.count > 0 ? 1 : 0, Math.round(s.count / first * 100));
        return h`<li key=${s.id} className=${cx('ex-step', k === f.steps.length - 1 && 'is-last')}>
          <button type="button" className="ex-step-main" onClick=${function (e) { p.onStep(k, 'reached', e.currentTarget); }} aria-label=${s.label + ' ' + num(s.count) + '. See the people behind this step'}>
            <span className="ex-step-label">${s.label}</span>
            <span className="ex-track" aria-hidden="true"><span className="ex-bar" style=${{ width: w + '%' }}></span></span>
            <span className="ex-step-n num">${num(s.count)}</span>
          </button>
          <span className="ex-step-rate num">${k === 0 ? '' : pct(s.ofPrev.rate, 1) + ' of the step before (' + rangeText(s.ofPrev, 1) + ')'}</span>
          ${k > 0 && s.dropped > 0 ? h`<button type="button" className="ex-drop" onClick=${function (e) { p.onStep(k, 'dropped', e.currentTarget); }}>${num(s.dropped)} dropped. See who</button>` : null}
        </li>`;
      })}
    </ol>`;
  }

  function BreakdownTable(p) {
    var b = p.f.breakdown;
    if (!b || !b.rows.length) return null;
    return h`<section aria-label=${'By ' + b.name.toLowerCase()}><h3 className="ex-h4">By ${b.name.toLowerCase()}</h3>
      <table className="ex-table"><caption className="ex-sr">Funnel by ${b.name.toLowerCase()}, with the number of people and a 95% range</caption>
        <thead><tr><th scope="col">${b.name}</th><th scope="col" className="ex-r">${p.f.level === 'people' ? 'People' : 'Messages'}</th><th scope="col" className="ex-r">Reached the end</th><th scope="col">Range</th></tr></thead>
        <tbody>${b.rows.map(function (r) {
          return h`<tr key=${r.key}><th scope="row">${r.label}${r.folded ? h` <span className="ex-dim">(${r.folded} small ${r.folded === 1 ? 'group' : 'groups'})</span>` : null}</th><td className="ex-r num">${num(r.n)}</td>
            <td className="ex-r num">${r.n < b.minGroup ? h`<span className="ex-dim">too small to read</span>` : pct(r.final.rate, 1)}</td><td className="num ex-dim">${r.n < b.minGroup ? '' : rangeText(r.final, 1)}</td></tr>`;
        })}</tbody></table></section>`;
  }

  function FunnelPanel() {
    var React = R(), rev = useRev(), ff = useFocus(), fo = ff[0], setF = ff[1];
    var level = fo.fLevel || 'people', scope = fo.fScope || 'all', win = fo.fWindow || 30, sharedR = MC.hooks.useUi(function (u) { return (u.focus.analytics || {}).range; }), days = sharedR === 'all' ? 60 : Math.min(60, Number(sharedR) || fo.fDays || 30),   /* P8-G (RES-3): one range, shared with Results */ by = fo.fBy || 'none', ch = fo.fChannel || 'all';
    var w = world(), segs = (w.segments.order || []).map(function (id) { return w.segments.byId[id]; }).filter(Boolean);
    var camps = (w.campaigns.order || []).map(function (id) { return w.campaigns.byId[id]; }).filter(function (c) { return c && c.status !== 'draft' && w.enroll && w.enroll[c.id]; });
    var scopeObj = scope === 'all' ? { kind: 'all' } : { kind: scope.split(':')[0], id: scope.slice(scope.indexOf(':') + 1) };
    var last = Math.floor(w.meta.tick / 24) - 1;
    var f = React.useMemo(function () {
      return level === 'people' ? X().funnel(world(), { level: 'people', scope: scopeObj, windowDays: win, breakdown: by === 'channel' || by === 'campaign' ? 'none' : by })
        : X().funnel(world(), { level: 'messages', from: last - days + 1, to: last, channel: ch, breakdown: by === 'channel' || by === 'campaign' ? by : 'none' });
    }, [rev, level, scope, win, days, by, ch]);
    var saveSt = React.useState(null), saveMsg = saveSt[0], setSaveMsg = saveSt[1];
    function onStep(k, mode, el) {
      if (level === 'people') X().drillOpen({ who: 'step', scope: scopeObj, windowDays: win, step: k, mode: mode }, el);
      else X().drillOpen({ who: 'messages', step: f.steps[k].id, from: f.from, to: f.to, channel: ch }, el);
    }
    function saveView() {
      var nm = (level === 'people' ? 'Funnel: ' + f.scopeLabel + ', ' + win + ' days' : 'Message funnel, last ' + days + ' days');
      var r = MC.store.dispatch({ type: 'explore/viewSave', payload: { kind: 'funnel', name: nm, spec: { level: level, scope: scope, windowDays: win, days: days, breakdown: by, channel: ch } } });
      setSaveMsg(r && r.ok ? 'Saved as “' + nm + '”.' : (r && r.error) || 'That did not save.');
    }
    var views = (w.explore && w.explore.views || []).filter(function (v) { return v.kind === 'funnel'; });
    var bOpts = level === 'people' ? X().PEOPLE_BREAKDOWNS : [{ value: 'none', label: 'No breakdown' }, { value: 'channel', label: 'Channel' }, { value: 'campaign', label: 'Campaign' }];
    if (bOpts.every(function (o) { return o.value !== by; })) by = 'none';
    var sentence = !f.ok ? f.why : !f.ready ? (f.why || 'Not enough data yet.') : level === 'people'
      ? num(f.n) + ' people in ' + f.scopeLabel.toLowerCase() + '; ' + pct(f.overall.rate, 1) + ' (' + rangeText(f.overall, 1) + ') got to the end.'
      : num(f.n) + ' messages sent in the last ' + days + ' days; ' + pct(f.steps[f.steps.length - 1].ofFirst.rate, 2) + ' led to an order.';
    return h`<div className="ex-panel">
      <p className="ex-sentence" id="ex-funnel-sentence">${sentence}</p>
      <div className="ex-controls">
        <${Seg} id="ex-f-level" label="Count" value=${level} options=${[{ value: 'people', label: 'People' }, { value: 'messages', label: 'Messages' }]} onChange=${function (v) { setF({ fLevel: v, fBy: 'none' }); }} />
        ${level === 'people' ? h`<${Select} id="ex-f-scope" label="Follow" value=${scope} onChange=${function (v) { setF({ fScope: v }); }}
            options=${[{ value: 'all', label: 'Everyone' }, { label: 'An audience', options: segs.map(function (s) { return { value: 'audience:' + s.id, label: s.name }; }) }, { label: 'A campaign', options: camps.map(function (c) { return { value: 'campaign:' + c.id, label: c.name }; }) }]} />
          ${scopeObj.kind !== 'campaign' ? h`<${Select} id="ex-f-win" label="Within" value=${String(win)} onChange=${function (v) { setF({ fWindow: Number(v) }); }} options=${X().WINDOWS.map(function (d) { return { value: String(d), label: d + ' days' }; })} />` : null}`
          : h`<p className="ex-note" id="ex-f-range">Period: the last ${days} days, from the range at the top of Results.</p>
            <${Select} id="ex-f-ch" label="Channel" value=${ch} onChange=${function (v) { setF({ fChannel: v }); }} options=${[{ value: 'all', label: 'Email, SMS and push' }, { value: 'email', label: 'Email' }, { value: 'sms', label: 'SMS' }, { value: 'push', label: 'Push' }]} />`}
        <${Select} id="ex-f-by" label="Break down by" value=${by} onChange=${function (v) { setF({ fBy: v }); }} options=${bOpts} />
      </div>
      ${f.ok && f.ready ? h`<${Bars} f=${f} onStep=${onStep} />` : h`<${ui('EmptyState')} title="Not enough data yet." body=${f.why || 'Once messages go out and people respond, the steps appear here.'} compact />`}
      ${f.ok && f.ready && f.compare ? h`<p className="ex-compare">Compared with the ${days} days before: ${pct(f.compare.cur.rate, 2)} of messages led to an order, against ${pct(f.compare.prev.rate, 2)}. ${f.compare.clear ? 'That is a clear ' + (f.compare.dir === 'up' ? 'rise.' : 'fall.') : 'The ranges overlap, so there is no clear change.'}</p>` : null}
      ${f.ok && f.ready ? h`<${BreakdownTable} f=${f} />` : null}
      ${f.ok && f.ready ? h`<p className="ex-note">${f.note}</p>` : null}
      <div className="ex-actions"><${Btn} kind="primary" onClick=${saveView} disabled=${!(f.ok && f.ready)}>Save this view<//>
        ${saveMsg ? h`<span className="ex-msg" role="status">${saveMsg}</span>` : null}</div>
      ${views.length ? h`<${ui('Details')} id="ex-f-saved" summary=${'Saved funnel views (' + views.length + ')'}>
        <ul className="ex-list">${views.map(function (v) { return h`<li key=${v.id}><button type="button" className="ex-row-btn" onClick=${function () { var s = v.spec; setF({ fLevel: s.level, fScope: s.scope, fWindow: s.windowDays, fDays: s.days, fBy: s.breakdown, fChannel: s.channel }); }}><span>${v.name}</span></button>
          <button type="button" className="ex-link" onClick=${function () { MC.store.dispatch({ type: 'explore/viewRemove', payload: { id: v.id } }); }}>Remove</button></li>`; })}</ul><//>` : null}
    </div>`;
  }

  /* ======================= cohorts ======================= */
  function CohortPanel() {
    var React = R(), rev = useRev(), ff = useFocus(), fo = ff[0], setF = ff[1];
    var by = fo.cBy || 'signup', grain = fo.cGrain || 'month', measure = fo.cMeasure || 'repeat';
    var co = React.useMemo(function () { return X().cohorts(world(), { by: by, grain: grain, measure: measure }); }, [rev, by, grain, measure]);
    function openCohort(r, part, el) { X().drillOpen({ who: 'cohort', by: by, grain: grain, key: r.key, part: part, measure: measure }, el); }
    function cell(r) {
      if (r.isSmallBucket) return h`<span className="ex-dim">too small to read</span>`;
      var m = measure === 'ltv' ? r.spend : measure === 'active' ? r.active : r.repeat;
      if (measure === 'ltv') return h`<span className="num">${MC.fmt.money(m.mean)}</span> <span className="ex-dim num">${MC.fmt.money(m.lo)} to ${MC.fmt.money(m.hi)}</span>`;
      return h`<span className="num">${pct(m.rate, 1)}</span> <span className="ex-dim num">${rangeText(m, 1)}</span>`;
    }
    var maxV = 0;
    if (co.ok && co.ready) co.rows.forEach(function (r) { if (r.isSmallBucket) return; var v = measure === 'ltv' ? r.spend.mean : (measure === 'active' ? r.active.rate : r.repeat.rate); if (fin(v) && v > maxV) maxV = v; });
    return h`<div className="ex-panel">
      <p className="ex-sentence">${!co.ok || !co.ready ? (co.why || 'Not enough data yet.') : 'Groups of customers by when they ' + (by === 'signup' ? 'joined' : 'first ordered') + ', and how many bought again.'}</p>
      <div className="ex-controls">
        <${Seg} id="ex-c-by" label="Group by" value=${by} options=${[{ value: 'signup', label: 'Sign-up' }, { value: 'firstOrder', label: 'First order' }]} onChange=${function (v) { setF({ cBy: v }); }} />
        <${Seg} id="ex-c-grain" label="Cohort size" value=${grain} options=${[{ value: 'month', label: 'Month' }, { value: 'week', label: 'Week' }]} onChange=${function (v) { setF({ cGrain: v }); }} />
        <${Select} id="ex-c-m" label="Measure" value=${measure} onChange=${function (v) { setF({ cMeasure: v }); }} options=${X().COHORT_MEASURES} />
      </div>
      ${co.ok && co.ready ? h`<div className="ex-tablewrap"><table className="ex-table ex-cohort"><caption className="ex-sr">Cohorts with the number of people, ${measure} and a 95% range</caption>
        <thead><tr><th scope="col">Cohort</th><th scope="col" className="ex-r">People</th><th scope="col">${X().COHORT_MEASURES.filter(function (m) { return m.value === measure; })[0].label}</th><th scope="col">Against the one before</th><th scope="col"><span className="ex-sr">See people</span></th></tr></thead>
        <tbody>${co.rows.map(function (r) {
          var m = measure === 'ltv' ? r.spend.mean : (measure === 'active' ? r.active.rate : r.repeat.rate);
          return h`<tr key=${r.key} className=${cx(r.isSmallBucket && 'is-small')}>
            <th scope="row">${r.label}${r.folded ? h` <span className="ex-dim">(${r.folded} ${r.isSmallBucket ? 'small cohorts' : 'cohorts'})</span>` : null}</th>
            <td className="ex-r num">${num(r.n)}</td>
            <td><span className="ex-mini" aria-hidden="true"><span className="ex-mini-bar" style=${{ width: (!r.isSmallBucket && maxV > 0 && fin(m) ? Math.round(m / maxV * 100) : 0) + '%' }}></span></span>${cell(r)}</td>
            <td className="ex-dim">${r.vsPrev ? r.vsPrev.text : ''}</td>
            <td><button type="button" className="ex-link" onClick=${function (e) { openCohort(r, measure === 'repeat' ? 'repeat' : 'all', e.currentTarget); }}>See people</button></td></tr>`;
        })}</tbody></table></div>
        <p className="ex-note">${co.note} Cohorts under ${co.minGroup} people are folded together because they are too small to read.</p>
        ${co.matrix ? h`<${ui('Details')} id="ex-c-matrix" summary="Retention by month since the cohort started (text view)"><${Matrix} m=${co.matrix} /><//>` : null}`
        : h`<${ui('EmptyState')} title="Not enough data yet." body=${co.why || ''} compact />`}
    </div>`;
  }
  function Matrix(p) {
    var m = p.m;
    return h`<table className="ex-table"><caption className="ex-sr">Share of each cohort that bought in each ${m.unit} after it started</caption>
      <thead><tr><th scope="col">Cohort</th><th scope="col" className="ex-r">People</th>${Array.from({ length: m.cols }, function (_, c) { return h`<th key=${c} scope="col" className="ex-r">${m.unit === 'week' ? 'Week' : 'Month'} ${c}</th>`; })}</tr></thead>
      <tbody>${m.rows.map(function (r) { return h`<tr key=${r.key}><th scope="row">${r.label}</th><td className="ex-r num">${num(r.n)}</td>${r.cells.map(function (c, i) { return h`<td key=${i} className="ex-r num">${c.ready ? (r.tooSmall ? 'too small' : pct(c.rate.rate, 0)) : '—'}</td>`; })}</tr>`; })}</tbody></table>`;
  }

  /* ======================= alerts: band chart, rules, backtest ======================= */
  function BandChart(p) {
    var React = R(), CH = MC.charts, CF = CH && CH.ChartFrame;
    var b = p.band, pts = b.points.filter(function (q) { return fin(q.value); });
    if (!CF || !pts.length) return null;
    var fmt = function (v) { return X().formatValue(b.metric, v); };
    var table = { columns: [{ key: 'd', label: 'Day', align: 'left' }, { key: 'v', label: b.label }, { key: 'e', label: 'Expected range' }, { key: 's', label: 'Read', align: 'left' }],
      rows: b.points.map(function (q) { return { _key: String(q.day), d: dayShort(q.day), v: fmt(q.value), e: q.learning ? 'Still learning' : fmt(q.lo) + ' to ' + fmt(q.hi), s: q.learning ? '' : (q.out ? (q.expectedEvent ? 'Outside the range, planned: ' + q.expectedEvent : 'Outside the range') : 'Normal') }; }) };
    function render(W) {
      var H = 220, L = 48, Rr = 10, T = 12, B = 26, iw = Math.max(40, W - L - Rr), ih = H - T - B;
      var ys = []; b.points.forEach(function (q) { if (fin(q.value)) ys.push(q.value); if (fin(q.hi)) ys.push(q.hi); if (fin(q.lo)) ys.push(q.lo); });
      var yMax = Math.max.apply(null, ys.concat([1])) * 1.08, n = b.points.length;
      function sx(i) { return L + (n > 1 ? i / (n - 1) : 0.5) * iw; }
      function sy(v) { return T + ih - (v / yMax) * ih; }
      var up = [], dn = [];
      b.points.forEach(function (q, i) { if (!q.learning && fin(q.hi)) { up.push(sx(i) + ',' + sy(q.hi)); dn.unshift(sx(i) + ',' + sy(q.lo)); } });
      var line = b.points.filter(function (q) { return fin(q.value); }).map(function (q) { return sx(b.points.indexOf(q)) + ',' + sy(q.value); }).join(' ');
      var ticks = [0, 0.5, 1].map(function (f) { return f * yMax; });
      return h`<svg viewBox=${'0 0 ' + W + ' ' + H} width=${W} height=${H} role="img" aria-label=${b.label + ' by day against its expected range. ' + b.points.filter(function (q) { return q.out; }).length + ' days outside the range.'} className="ex-svg">
        ${ticks.map(function (t, i) { return h`<g key=${i}><line x1=${L} x2=${W - Rr} y1=${sy(t)} y2=${sy(t)} className="ex-grid" /><text x=${L - 6} y=${sy(t) + 4} textAnchor="end" className="ex-axis">${X().formatValue(b.metric, t).replace(/\.0+$/, '')}</text></g>`; })}
        ${up.length ? h`<polygon points=${up.concat(dn).join(' ')} className="ex-band" />` : null}
        <polyline points=${line} className="ex-line" fill="none" />
        ${[0, Math.floor((n - 1) / 2), n - 1].filter(function (v, i, a) { return a.indexOf(v) === i && b.points[v]; }).map(function (i) { return h`<text key=${i} x=${sx(i)} y=${H - 6} textAnchor=${i === 0 ? 'start' : (i === n - 1 ? 'end' : 'middle')} className="ex-axis">${dayShort(b.points[i].day)}</text>`; })}
        ${b.points.map(function (q, i) {
          if (!fin(q.value)) return null;
          var drill = function (e) { X().drillOpen({ who: 'day', day: q.day, metric: b.metric, valueText: b.label + ' ' + fmt(q.value) }, null); };
          return h`<g key=${q.day} className="ex-pt" onClick=${drill}><title>${dayShort(q.day) + ': ' + fmt(q.value) + (q.learning ? '' : ', expected ' + fmt(q.lo) + ' to ' + fmt(q.hi))}</title>
            <rect x=${sx(i) - 12} y=${T} width="24" height=${ih} fill="transparent" style=${{ cursor: 'pointer' }} />
            ${q.out ? h`<path d=${'M' + sx(i) + ',' + (sy(q.value) - 7) + ' l7,7 l-7,7 l-7,-7 z'} className=${cx('ex-flag', q.expectedEvent && 'is-planned')} />` : h`<circle cx=${sx(i)} cy=${sy(q.value)} r="2.5" className="ex-dot" />`}</g>`;
        })}
      </svg>`;
    }
    return h`<${CF} className="ex-chart" ariaLabel=${b.label + ' against its expected range'} table=${table} render=${render} />`;
  }

  function RuleRow(p) {
    var React = R(), r = p.rule, st = React.useState(r.sensitivity), sens = st[0], setSens = st[1], rev = useRev();
    React.useEffect(function () { setSens(r.sensitivity); }, [r.sensitivity]);
    var bt = React.useMemo(function () { return X().backtest(world(), { metric: r.metric, sensitivity: sens, channel: r.channel }); }, [rev, r.metric, sens, r.channel]);
    var m = X().metric(r.metric), dirty = sens !== r.sensitivity || r.auto;
    function save() { var x = MC.store.dispatch({ type: 'explore/ruleSet', payload: { id: r.auto ? undefined : r.id, metric: r.metric, sensitivity: sens, channel: r.channel } }); p.say(x && x.ok ? 'Saved the ' + m.label.toLowerCase() + ' alert.' : (x && x.error) || 'That did not save.'); }
    function toggle() { var x = MC.store.dispatch({ type: 'explore/ruleSet', payload: { id: r.auto ? undefined : r.id, metric: r.metric, sensitivity: r.sensitivity, channel: r.channel, on: r.on === false }}); p.say(x && x.ok ? (r.on === false ? 'Turned on.' : 'Turned off.') : (x && x.error) || 'That did not work.'); }
    function remove() { var x = MC.store.dispatch({ type: 'explore/ruleRemove', payload: { id: r.id } }); p.say(x && x.ok ? 'Removed. Undo is in the activity log.' : (x && x.error) || 'That did not work.'); }
    var opts = X().SENSITIVITY.map(function (s) { return { value: String(s.value), label: s.label }; });
    return h`<li className=${cx('ex-rule', r.on === false && 'is-off')}>
      <div className="ex-rule-head"><strong>${m.label}</strong><span className="ex-dim">${r.on === false ? 'Off' : (r.auto ? 'On by default' : 'On')}</span></div>
      <div className="ex-rule-body">
        <${Select} id=${'ex-s-' + r.id} label="Sensitivity" value=${String(sens)} onChange=${function (v) { setSens(Number(v)); }} options=${opts} />
        <p className="ex-backtest" id=${'ex-bt-' + r.id}>${bt.ok ? (bt.ready ? bt.sentence : bt.note) : bt.why}</p>
      </div>
      <div className="ex-rule-actions">
        ${dirty ? h`<${Btn} kind="primary" size="sm" onClick=${save}>${r.auto && sens === r.sensitivity ? 'Keep this rule' : 'Save rule'}<//>` : null}
        <${Btn} size="sm" onClick=${toggle}>${r.on === false ? 'Turn on' : 'Turn off'}<//>
        ${!r.auto ? h`<${Btn} size="sm" onClick=${remove}>Remove<//>` : null}
      </div></li>`;
  }

  function AlertsPanel(p) {
    var React = R(), rev = useRev(), ff = useFocus(), fo = ff[0], setF = ff[1], metric = fo.aMetric || 'revenue';
    var al = React.useMemo(function () { return X().alerts(world(), { days: 30 }); }, [rev]);
    var band = React.useMemo(function () { return X().band(world(), { metric: metric }); }, [rev, metric]);
    var msg = React.useState(null), say = msg[1];
    var rules = X().rules(world()), cap = X().cap(world()), add = React.useState('clicks'), addM = add[0], setAdd = add[1];
    var metrics = X().METRIC_IDS.map(function (id) { return { value: id, label: X().metric(id).label }; });
    var free = metrics.filter(function (m) { return !rules.some(function (r) { return r.metric === m.value && !r.channel; }); });
    var outs = band.ok ? band.points.filter(function (q) { return q.out; }) : [];
    return h`<div className="ex-panel">
      <p className="ex-sentence">${al.sentence}</p>
      ${al.shown.length ? h`<ul className="ex-alerts" aria-label="Alerts">${al.shown.map(function (a) {
        return h`<li key=${a.id} className=${cx('ex-alert', 'is-' + a.dir)}>
          <div><strong className="ex-alert-title">${a.grouped && a.metrics.length > 1 ? 'Grouped alert: ' + a.labels.join(', ') : a.lead.label}</strong><span className="ex-dim"> ${a.to > a.from ? ' ' + dayShort(a.from) + ' to ' + dayShort(a.to) : ' ' + dayShort(a.from)}</span></div>
          <p className="ex-alert-text">${a.title}</p>
          ${a.cause ? h`<p className="ex-alert-cause">${a.cause}</p>` : null}
          <div className="ex-alert-actions"><${Btn} size="sm" onClick=${function () { p.onWhy(a.whyRef); }}>Why did this move?<//>
            <${Btn} size="sm" onClick=${function (e) { X().drillOpen({ who: 'day', day: a.lead.day, metric: a.lead.metric, valueText: a.lead.label + ' ' + X().formatValue(a.lead.metric, a.lead.value) }, e.currentTarget); }}>See what is behind it<//></div></li>`; })}</ul>` : null}
      ${al.held.length ? h`<p className="ex-note">${al.held.length} more ${al.held.length === 1 ? 'alert was' : 'alerts were'} held back by the limit of ${al.cap} a week.</p>` : null}
      ${al.learning.length ? h`<p className="ex-note">${al.learning[0].note}</p>` : null}
      <h3 className="ex-h4">Normal range</h3>
      <div className="ex-controls"><${Select} id="ex-a-m" label="Watch" value=${metric} onChange=${function (v) { setF({ aMetric: v }); }} options=${metrics} /></div>
      ${band.ok ? h`<${BandChart} band=${band} />` : null}
      ${band.ok && band.learningNote ? h`<p className="ex-note">${band.learningNote}</p>` : null}
      ${outs.length ? h`<p className="ex-note">Outside the range: ${outs.map(function (q, i) { return h`<button key=${q.day} type="button" className="ex-link" onClick=${function (e) { X().drillOpen({ who: 'day', day: q.day, metric: metric, valueText: band.label + ' ' + X().formatValue(metric, q.value) }, e.currentTarget); }}>${dayShort(q.day)}${q.expectedEvent ? ' (planned)' : ''}</button>`; })}</p>` : null}
      <${ui('Details')} id="ex-rules" summary=${'Alert rules (' + rules.length + ') and limit'}>
        <ul className="ex-rules">${rules.map(function (r) { return h`<${RuleRow} key=${r.id} rule=${r} say=${say} />`; })}</ul>
        <div className="ex-controls">
          <${Select} id="ex-add-m" label="Add a rule for" value=${addM} onChange=${setAdd} options=${free.length ? free : metrics} />
          <${Btn} size="sm" onClick=${function () { var x = MC.store.dispatch({ type: 'explore/ruleSet', payload: { metric: addM, sensitivity: 3 } }); say(x && x.ok ? 'Added.' : (x && x.error) || ''); }}>Add rule<//>
          <${Select} id="ex-cap" label="Most alerts a week" value=${String(cap)} onChange=${function (v) { MC.store.dispatch({ type: 'explore/capSet', payload: { perWeek: Number(v) } }); }} options=${[1, 2, 3, 5, 10].map(function (n) { return { value: String(n), label: String(n) }; })} />
        </div>
        <p className="ex-note">A rule alerts when a day falls outside the range this measure normally has for that weekday. Planned launches and sale days are shown but never alert. Changes are logged and can be undone.</p>
      <//>
    </div>`;
  }

  /* ======================= why did this move? ======================= */
  function Drivers(p) {
    var rows = p.rows.slice(0, 6), maxA = 0;
    rows.forEach(function (r) { if (Math.abs(r.delta) > maxA) maxA = Math.abs(r.delta); });
    if (!rows.length) return null;
    return h`<section aria-label=${p.title}><h3 className="ex-h4">${p.title}</h3>
      <ul className="ex-drivers">${rows.map(function (r) {
        var wd = maxA > 0 ? Math.round(Math.abs(r.delta) / maxA * 100) : 0;
        return h`<li key=${r.id}><span className="ex-drv-l">${r.label}</span><span className="ex-drv-track" aria-hidden="true"><span className=${cx('ex-drv-bar', r.delta < 0 && 'is-neg')} style=${{ width: wd + '%' }}></span></span><span className=${cx('num', 'ex-drv-v', r.delta < 0 && 'is-neg')}>${(r.delta > 0 ? '+' : r.delta < 0 ? '-' : '') + X().formatValue(p.metric, Math.abs(r.delta))}</span></li>`;
      })}</ul></section>`;
  }
  function WhyPanel(p) {
    var React = R(), rev = useRev(), ff = useFocus(), fo = ff[0], setF = ff[1];
    var metric = (p.pre && p.pre.metric) || fo.wMetric || 'revenue', span = fo.wSpan || '7', w = world(), last = Math.floor(w.meta.tick / 24) - 1;
    var day = p.pre && p.pre.day !== undefined ? p.pre.day : null;
    var y = React.useMemo(function () {
      if (day !== null) return X().why(world(), { metric: metric, day: day });
      return X().why(world(), { metric: metric, from: last - Number(span) + 1, to: last });
    }, [rev, metric, span, day]);
    var metrics = X().METRIC_IDS.map(function (id) { return { value: id, label: X().metric(id).label }; });
    return h`<div className="ex-panel">
      <div className="ex-controls">
        <${Select} id="ex-w-m" label="Number" value=${metric} onChange=${function (v) { p.clearPre(); setF({ wMetric: v }); }} options=${metrics} />
        ${day === null ? h`<${Select} id="ex-w-s" label="Period" value=${span} onChange=${function (v) { setF({ wSpan: v }); }} options=${[{ value: '1', label: 'Yesterday' }, { value: '7', label: 'Last 7 days' }, { value: '14', label: 'Last 14 days' }, { value: '30', label: 'Last 30 days' }]} />`
          : h`<div className="ex-field"><span className="ex-label">Day</span><span>${dayShort(day)} <button type="button" className="ex-link" onClick=${p.clearPre}>Use a period instead</button></span></div>`}
      </div>
      ${!y.ok ? h`<p className="ex-sentence">${y.why}</p>` : h`<div className="ex-why">
        <p className="ex-sentence" id="ex-why-headline"><${Sure} v=${y.verdict} /> ${y.headline}</p>
        ${y.ready ? h`<p className="ex-note">${y.reason} Compared with ${y.baseLabel}.</p>` : h`<p className="ex-note">${y.reason}</p>`}
        ${y.ready && y.ratio && y.parts ? h`<ul className="ex-parts">${y.parts.map(function (q) { return h`<li key=${q.label}>${q.label}: ${num(q.base)} before, ${num(q.cur)} now</li>`; })}</ul>` : null}
        ${y.ready ? h`<div className="ex-grid2"><${Drivers} rows=${y.drivers} title=${y.ratio ? 'Campaigns behind the change' : 'By campaign'} metric=${y.metric} />${y.ratio ? null : h`<${Drivers} rows=${y.channels} title="By channel" metric=${y.metric} />`}
          ${y.ratio ? null : h`<${Drivers} rows=${y.audiences} title="By audience" metric=${y.metric} />`}</div>` : null}
        ${y.ready && y.events.length ? h`<section aria-label="What changed in that window"><h3 className="ex-h4">What changed in that window</h3><ul className="ex-list">${y.events.slice(0, 8).map(function (e, i) { return h`<li key=${i}><span className="ex-dim">${dayShort(e.day)}</span> ${e.label}</li>`; })}</ul></section>` : null}
        ${y.ready ? h`<div className="ex-actions"><${Btn} onClick=${function (e) { X().drillOpen(day !== null ? { who: 'day', day: day, metric: metric, valueText: y.label + ' ' + y.curText } : { who: 'day', day: last, metric: metric, valueText: y.label + ' ' + X().formatValue(metric, 0) }, e.currentTarget); }}>See ${day !== null ? 'that day' : 'yesterday'} in detail<//></div>` : null}
        ${y.ready ? h`<${ui('Details')} id="ex-w-src" summary="Where this comes from"><p className="ex-note">${(y.lineage.sources || []).join(', ')}. ${y.lineage.note || ''} As of ${MC.time.stampLabel(y.lineage.asOf)}. ${y.top ? 'Share of the move carried by the biggest driver: ' + Math.round(Math.min(1, y.topShare) * 100) + '%.' : ''}</p><//>` : null}
      </div>`}
    </div>`;
  }

  /* ======================= the page ======================= */
  var TABS = [{ id: 'funnel', label: 'Funnels' }, { id: 'cohorts', label: 'Cohorts' }, { id: 'alerts', label: 'Alerts' }, { id: 'why', label: 'Why did it move?' }];
  function ExploreView(props) {
    var React = R(), ff = useFocus(), fo = ff[0], setF = ff[1], Tabs = ui('Tabs');
    var only = props && TABS.some(function (t) { return t.id === props.only; }) ? props.only : null;   // P8-A: Results promotes Funnels, Cohorts and Alerts to tabs of their own; each mounts just its panel
    var tab = only || (TABS.some(function (t) { return t.id === fo.tab; }) ? fo.tab : 'funnel');
    var pre = React.useState(null), pr = pre[0], setPre = pre[1];
    var w = world(), real = !!(w.meta && w.meta.real);
    function toWhy(ref) { setPre(ref); setF({ tab: 'why', wMetric: ref.metric }); if (only && MC.uiStore) MC.uiStore.setFocus('analytics', { tab: 'why' }); }
    var body = tab === 'cohorts' ? h`<${CohortPanel} />` : tab === 'alerts' ? h`<${AlertsPanel} onWhy=${toWhy} />` : tab === 'why' ? h`<${WhyPanel} pre=${pr} clearPre=${function () { setPre(null); }} />` : h`<${FunnelPanel} />`;
    return h`<section className="ex" aria-label="Explore">
      ${only ? h`<p className="ex-lead">${{ funnel: 'Follow people through the steps and see where they drop off.', cohorts: 'Compare groups of customers over time.', alerts: 'See what broke from its normal range, and set rules that watch for it.', why: 'Find out why a number moved.' }[only]} Click any bar or point to see who is behind it.</p>` : h`<header className="ex-head"><h2 className="ex-h2">Explore</h2>
        <p className="ex-lead">Follow people through the steps, compare groups of customers, see what broke from normal, and find out why a number moved. Click any bar or point to see who is behind it.</p></header>
      <${Tabs} id="ex-tabs" label="Explore" tabs=${TABS} value=${tab} onChange=${function (v) { setF({ tab: v }); }} panelId="ex-panel" />`}
      <div id="ex-panel" role=${only ? null : 'tabpanel'} aria-labelledby=${only ? null : 'ex-tabs-' + tab}>${body}</div>
      <p className="ex-foot ex-dim">${real ? 'Your workspace: only what has happened is shown.' : 'Sample workspace: Fernway Outfitters.'} Numbers are as of ${MC.time.stampLabel(w.meta.tick)}.</p>
      <${MC.explore.DrillHost} />
    </section>`;
  }
  MC.views.explore = ExploreView;
  ExploreView.TABS = TABS;
})();
