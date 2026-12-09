/* Marketing Cloud - Results, Reports and Dashboards tabs (Phase 6, lane M2). MC.views.reports (the Reports tab) and
   MC.views.dashboards (the Dashboards tab); js/views/analytics.js mounts both. Logic lives in MC.reports (js/core/reports.js):
   this file only reads its results and dispatches its logged actions. Charts follow the dataviz skill (MC.charts: validated palette,
   hover and keyboard reach, "View as table"). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var assign = Object.assign;
  var DASH = '—';

  function html() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function H() { return MC.hooks || {}; }
  function RP() { return MC.reports; }
  function world() { return MC.store.getState(); }
  function kit(n) { var c = MC.ui && MC.ui[n]; return typeof c === 'function' ? c : null; }
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function sameJson(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function selTick(w) { return w.meta.tick; }
  function selReports(w) { return w.reports; }
  function selCampaigns(w) { return w.campaigns; }
  function dayText(d) { return MC.time.dayLabel(d, { style: 'short' }); }
  function stampText(t) { return MC.time.stampLabel(t); }

  /* ---------------- small parts ---------------- */
  function Btn(p) {
    var K = kit('Button');
    return html`<${K} kind=${p.kind || 'secondary'} size=${p.size || 'sm'} onClick=${p.onClick} disabled=${p.disabled} id=${p.id} title=${p.title} type="button">${p.children}<//>`;
  }
  function Sel(p) {
    return html`<div className="rp-field">
      <label className="rp-label" htmlFor=${p.id}>${p.label}</label>
      <select id=${p.id} className="rp-select" value=${p.value} onChange=${function (e) { p.onChange(e.target.value); }}>
        ${p.options.map(function (o) { return html`<option key=${o.value} value=${o.value}>${o.label}</option>`; })}
      </select>
    </div>`;
  }
  function run(actions) {   // dispatch in order; returns { ok, error, undo: [inverse actions], created }
    var C = MC.catalog, inv = [], created = [], res = { ok: true };
    for (var i = 0; i < actions.length; i++) {
      var a = actions[i], p = clone(a.payload);
      var before = C.inverse(world(), { type: a.type, payload: p }, { origin: 'user' });
      var r = MC.store.dispatch({ type: a.type, payload: p });
      if (!r || !r.ok) { res = { ok: false, error: (r && r.error) || 'That did not work.' }; break; }
      (r.created || []).forEach(function (c) { created.push(c); });
      inv.unshift(C.substituteCreated(before, r.created || []));
    }
    res.undo = inv.reduce(function (a, b) { return a.concat(b); }, []);
    res.created = created;
    return res;
  }
  function undoAll(list) { list.forEach(function (a) { MC.store.dispatch({ type: a.type, payload: a.payload }); }); }
  function Note(p) {
    if (!p.note) return null;
    return html`<p className=${'rp-note rp-note-' + (p.note.tone || 'good')} role="status">${p.note.text}
      ${p.note.undo && p.note.undo.length ? html` <button type="button" className="an-link" onClick=${function () { undoAll(p.note.undo); p.onClose(); }}>Undo</button>` : null}
      <button type="button" className="an-link" onClick=${p.onClose}>Dismiss</button></p>`;
  }
  function download(name, text, type) {
    try {
      var blob = new Blob([text], { type: type || 'text/csv;charset=utf-8' }), url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      return true;
    } catch (e) { return false; }
  }
  function fileSafe(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'report'; }
  function copyText(text) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; }); } catch (e) { /* fall through */ }
    return Promise.resolve(false);
  }
  function setHash(h) { try { if (window.location.hash !== '#' + h) window.history.replaceState(null, '', '#' + h); } catch (e) { /* no history */ } }

  /* ---------------- the report body: sentence, chart(s), table. Shared by the builder and dashboard tiles ---------------- */
  function openDrill(spec, el) { var X = MC.explore; if (spec && X && typeof X.drillOpen === 'function') X.drillOpen(spec, el || null); }
  function canDrill() { return !!(MC.explore && typeof MC.explore.drillOpen === 'function'); }
  function chartTable(res, id) {
    var t = RP().table(res);
    return html`<div className="an-table-wrap k-scroll-x rp-table-wrap" tabIndex="0" role="region" aria-label=${'Table: ' + RP().title(world(), res.spec)}>
      <table className="an-table num rp-table" id=${id}>
        <thead><tr>${t.columns.map(function (c) { return html`<th key=${c.key} scope="col" className=${c.key === 'label' ? '' : 'num-col'}>${c.label}</th>`; })}</tr></thead>
        <tbody>${t.rows.map(function (r) {
          return html`<tr key=${r.key} className=${r.total ? 'rp-total' : (r.rest ? 'rp-rest' : '')}>${t.columns.map(function (c) {
            if (c.key === 'label') {
              var rowObj = (res.timeDim ? res.points : res.rows).filter(function (x) { return x.key === r.key; })[0], ds = canDrill() && rowObj && !r.total ? RP().drillSpec(res, rowObj, res.spec.metrics[0]) : null;
              return html`<th key=${c.key} scope="row">${ds ? html`<button type="button" className="an-link rp-drill" title="See the people, sends or orders behind this row" onClick=${function (e) { openDrill(ds, e.currentTarget); }}>${r.text.label}</button>` : r.text.label}</th>`;
            }
            var txt = r.text[c.key], tone = '';
            if (c.change && r.raw[c.key] !== '') {
              var m = RP().metric(c.metric), up = r.raw[c.key] > 0, down = r.raw[c.key] < 0;
              tone = (up && m.good === 'up') || (down && m.good === 'down') ? ' rp-good' : ((up && m.good === 'down') || (down && m.good === 'up') ? ' rp-bad' : '');
            }
            return html`<td key=${c.key} className=${'num-col' + tone}>${txt}</td>`;
          })}</tr>`;
        })}</tbody>
      </table></div>`;
  }
  function xFmt(d) { return MC.time.dayLabel(d, { style: 'short' }); }
  function DayDrill(p) {
    var React = R(), res = p.res, st = React.useState(String(res.range.to)), day = st[0], setDay = st[1], ms = React.useState(res.spec.metrics[0]), met = ms[0], setMet = ms[1];
    var days = []; for (var d = res.range.to; d >= res.range.from; d--) days.push(d);
    return html`<div className="rp-daydrill" role="group" aria-label="See what is behind a day">
      <label className="rp-label" htmlFor=${p.id + '-day'}>See what is behind a day</label>
      <select id=${p.id + '-day'} className="rp-select" value=${day} onChange=${function (e) { setDay(e.target.value); }}>${days.map(function (d) { return html`<option key=${d} value=${String(d)}>${dayText(d)}</option>`; })}</select>
      ${res.spec.metrics.length > 1 ? html`<select aria-label="Metric" className="rp-select" value=${met} onChange=${function (e) { setMet(e.target.value); }}>${res.spec.metrics.map(function (m) { return html`<option key=${m} value=${m}>${RP().metricLabel(m)}</option>`; })}</select>` : null}
      <${Btn} id=${p.id + '-daydrill'} onClick=${function (e) { openDrill(RP().drillSpecDay(res, +day, met), e.currentTarget); }}>Open the people and orders<//>
    </div>`;
  }
  function ChartFor(p) {
    var res = p.res, w = world(), pick = RP().chartFor(res), spec = res.spec;
    var LC = MC.charts && MC.charts.LineChart, BC = MC.charts && MC.charts.BarChart;
    if (pick.kind === 'none') return html`<p className="rp-empty">${pick.why}</p>`;
    if (pick.kind === 'table') return chartTable(res, p.id + '-table');
    var h = p.compact ? 190 : 260;
    if (pick.kind === 'line' || pick.kind === 'trend') {
      var rows = pick.kind === 'trend' ? RP().trend(w, res) : null;
      return html`<div className="rp-chartwrap"><div className="rp-charts">${spec.metrics.map(function (id, mi) {
        var m = RP().metric(id), series, ariaLabel;
        if (rows) {
          var tr = rows[mi];
          series = [{ id: 'cur', label: m.label, color: 'chart-1', points: tr.points.filter(function (q) { return q.y !== null; }) }];
          if (tr.prev.length) series.push({ id: 'prev', label: m.label + ', previous period', color: 'chart-1', dashed: true, points: tr.prev.filter(function (q) { return q.y !== null; }) });
        } else {
          var pts = res.points.filter(function (q) { return !q.partial && fin(q.cells[id].v); });
          series = [{ id: 'cur', label: m.label, color: 'chart-1', points: pts.map(function (q) { return { x: q.x, y: q.cells[id].v }; }) }];
          if (res.range.prev) {
            var span = res.range.days, off = res.range.from - res.range.prev.from;
            var pp = pts.filter(function (q) { return fin(q.cells[id].p); }).map(function (q) { return { x: q.x, y: q.cells[id].p }; });
            if (pp.length) series.push({ id: 'prev', label: m.label + ', previous period', color: 'chart-1', dashed: true, points: pp });
          }
        }
        ariaLabel = m.label + ' ' + (rows ? 'by day' : 'by ' + spec.dim) + ', ' + RP().rangeText(res.range);
        return LC ? html`<div key=${id} className="rp-chart"><p className="rp-chart-title">${m.label}</p>
          <${LC} series=${series} yFormat=${function (n) { return RP().format(id, n); }} xFormat=${xFmt} height=${h} ariaLabel=${ariaLabel} yZero=${m.unit !== 'rate'} /></div>` : null;
      })}</div>${canDrill() && !p.compact && (rows || spec.dim === 'day') ? html`<${DayDrill} res=${res} id=${p.id} />` : null}</div>`;
    }
    // bars
    var vertical = pick.orient === 'v';
    var src = res.timeDim ? res.points.filter(function (q) { return !q.partial || true; }) : res.rows;
    return html`<div className="rp-charts">${spec.metrics.map(function (id) {
      var m = RP().metric(id);
      var data = src.filter(function (r) { return fin(r.cells[id].v) && !r.cells[id].thin; }).map(function (r, i) {
        return { key: r.key, label: r.label + (r.partial ? ' (so far)' : ''), value: r.cells[id].v, color: r.rest ? 'chart-6' : 'chart-1' };
      });
      return BC ? html`<div key=${id} className="rp-chart"><p className="rp-chart-title">${m.label}${res.range.prev ? html` <span className="rp-chart-sub">(the table shows the previous period)</span>` : null}</p>
        <${BC} data=${data} onSelect=${canDrill() ? function (key) { var row = src.filter(function (x) { return x.key === key; })[0]; openDrill(RP().drillSpec(res, row, id), null); } : null} orientation=${vertical ? 'v' : 'h'} format=${function (n) { return RP().format(id, n); }} valueLabel=${m.label} categoryLabel=${RP().DIMS.filter(function (d) { return d.id === spec.dim; })[0].label}
          height=${h} ariaLabel=${m.label + ' ' + RP().DIMS.filter(function (d) { return d.id === spec.dim; })[0].plain + ', ' + RP().rangeText(res.range)} emptyText="Too few messages behind these rates to chart them yet." /></div>` : null;
    })}</div>`;
  }
  function Lineage(p) {
    var res = p.res, w = world(), ids = res.spec.metrics;
    return html`<p className="rp-asof num">As of ${res.asOfDay != null ? dayText(res.asOfDay - 1) + ' (last complete day)' : DASH}${MC.time ? ', read at ' + stampText(w.meta.tick) : ''}. ${res.range.days} ${res.range.days === 1 ? 'day' : 'days'}: ${RP().rangeText(res.range)}${res.range.prev ? '; compared with ' + RP().rangeText(res.range.prev) : ''}.
      ${w.meta && w.meta.real ? ' Real orders and sends only.' : ' Sample workspace: made-up Fernway Outfitters data.'}</p>`;
  }
  function ReportBody(p) {
    var res = p.res, w = world();
    return html`<div className="rp-body">
      <p className="rp-summary">${RP().summary(w, res)}</p>
      ${RP().lineage(w, res.spec).filter(function (l) { return l.quality === 'stale'; }).map(function (l) { return html`<p key=${l.id} className="rp-note rp-note-warn" role="status">${l.text}</p>`; })}
      ${res.empty ? null : html`<${ChartFor} res=${res} id=${p.id} compact=${p.compact} />`}
      ${res.empty || p.compact ? null : html`<${Details} id=${p.id + '-details'} summary="Table of the numbers">${chartTable(res, p.id + '-datatable')}<//>`}
      ${p.compact ? null : html`<${Lineage} res=${res} />`}
      ${p.compact ? null : (res.notes || []).map(function (n, i) { return html`<p key=${i} className="rp-small">${n}</p>`; })}
    </div>`;
  }
  function Details(p) {
    var K = kit('Details');
    return K ? html`<${K} id=${p.id} summary=${p.summary} open=${p.open == null ? null : p.open}>${p.children}<//>` : html`<div>${p.children}</div>`;
  }

  /* ---------------- digest panel (a schedule for one report or dashboard) ---------------- */
  var HOURS = []; for (var hh = 0; hh < 24; hh++) HOURS.push({ value: String(hh), label: MC.fmt && MC.fmt.hour ? MC.fmt.hour(hh) : hh + ':00' });
  function DigestPanel(p) {
    var React = R(), tick = H().useSelect(selTick), rep = H().useSelect(selReports), w = world();
    var ds = RP().digests(w).filter(function (d) { return d.target.kind === p.kind && d.target.id === p.id; });
    var cur = ds[0] || null;
    var st = React.useState(function () { return cur ? { cadence: cur.cadence, dow: cur.dow, hour: cur.hour, text: cur.recipients.join(', '), only: cur.onlyIfChanged, enabled: cur.enabled } : { cadence: 'weekly', dow: 1, hour: 8, text: '', only: true, enabled: true }; });
    var f = st[0], setF = st[1], ns = React.useState(null), note = ns[0], setNote = ns[1];
    function patch(o) { setF(assign({}, f, o)); }
    function recips() { return f.text.split(/[\s,;]+/).map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean); }
    function save() {
      var r = run([{ type: 'digest/save', payload: { id: cur ? cur.id : undefined, target: { kind: p.kind, id: p.id }, cadence: f.cadence, dow: f.dow, hour: f.hour, recipients: recips(), onlyIfChanged: f.only, enabled: f.enabled } }]);
      setNote(r.ok ? { text: 'The digest is scheduled.', undo: r.undo } : { tone: 'crit', text: r.error });
    }
    function remove() { var r = run([{ type: 'digest/remove', payload: { id: cur.id } }]); setNote(r.ok ? { text: 'The digest is removed.', undo: r.undo } : { tone: 'crit', text: r.error }); }
    var prev = cur ? RP().digestPreview(w, cur) : null;
    var real = !!(w.meta && w.meta.real);
    var bad = recips().filter(function (x) { return !RP().isEmail(x); });
    var idp = 'rp-dg-' + p.id;
    return html`<div className="rp-digest">
      <p className="rp-small">A short email of the numbers with a link back here. ${f.only ? 'It is skipped when nothing changed since the last one.' : 'It is sent every time, even when nothing changed.'} ${real ? 'It goes out through your connected email provider while the workspace is open.' : 'The sample workspace prepares the digest and shows it here; it sends no email.'}</p>
      <div className="rp-form">
        <${Sel} id=${idp + '-cad'} label="How often" value=${f.cadence} options=${[{ value: 'weekly', label: 'Every week' }, { value: 'daily', label: 'Every day' }]} onChange=${function (v) { patch({ cadence: v }); }} />
        ${f.cadence === 'weekly' ? html`<${Sel} id=${idp + '-dow'} label="On" value=${String(f.dow)} options=${RP().DOWS.map(function (d, i) { return { value: String(i), label: d }; })} onChange=${function (v) { patch({ dow: +v }); }} />` : null}
        <${Sel} id=${idp + '-hour'} label="At" value=${String(f.hour)} options=${HOURS} onChange=${function (v) { patch({ hour: +v }); }} />
        <div className="rp-field rp-field-wide"><label className="rp-label" htmlFor=${idp + '-to'}>Send to (email addresses, separated by commas)</label>
          <input id=${idp + '-to'} className="rp-input" type="text" value=${f.text} onChange=${function (e) { patch({ text: e.target.value }); }} placeholder="you@yourcompany.com" /></div>
        <label className="rp-check"><input type="checkbox" checked=${f.only} onChange=${function (e) { patch({ only: e.target.checked }); }} /> Only send when something changed</label>
      </div>
      ${bad.length ? html`<p className="rp-note rp-note-crit" role="status">${bad[0]} is not an email address.</p>` : null}
      <p className="rp-actions"><${Btn} onClick=${save} disabled=${!recips().length || bad.length > 0} id=${idp + '-save'}>${cur ? 'Update digest' : 'Schedule digest'}<//>
        ${cur ? html`<${Btn} kind="ghost" onClick=${remove}>Remove digest<//>` : null}</p>
      <${Note} note=${note} onClose=${function () { setNote(null); }} />
      ${cur && prev ? html`<div className="rp-preview" id=${idp + '-preview'}>
        <h4 className="rp-h4">Next send</h4>
        <p><strong>${prev.tick ? stampText(prev.tick) : DASH}</strong>: ${prev.action === 'send' ? 'it would be sent.' : (prev.action === 'off' ? 'paused.' : 'it would be skipped.')} ${prev.why}</p>
        <p className="rp-small">Subject: ${prev.content.subject}</p>
        <pre className="rp-mail">${prev.content.body}</pre>
        ${cur.recipients.length ? html`<ul className="rp-recips">${cur.recipients.map(function (e) {
          var out = cur.optOut.indexOf(e) >= 0;
          return html`<li key=${e}><label className="rp-check"><input type="checkbox" checked=${!out} onChange=${function (ev) { run([{ type: 'digest/optOut', payload: { id: cur.id, email: e, out: !ev.target.checked } }]); }} /> ${e} ${out ? '(opted out)' : ''}</label></li>`;
        })}</ul>` : null}
        ${cur.history && cur.history.length ? html`<h4 className="rp-h4">Past sends</h4><ul className="rp-history">${cur.history.slice(0, 6).map(function (h, i) {
          return html`<li key=${i} className="num">${stampText(h.tick)}: ${h.status === 'skipped' ? 'skipped: ' : (h.status === 'prepared' ? 'prepared: ' : h.status + ': ')}${h.reason}</li>`;
        })}</ul>` : null}
      </div>` : null}
    </div>`;
  }

  /* ---------------- Reports tab ---------------- */
  var RANGE_OPTS = RP().RANGES.map(function (r) { return { value: String(r.days), label: r.label }; });
  var CHART_OPTS = [{ value: 'auto', label: 'Pick for me' }, { value: 'line', label: 'Line' }, { value: 'bar', label: 'Bars' }, { value: 'table', label: 'Table only' }];
  function rangeValue(r) { return r.from !== undefined ? 'custom' : String(r.days); }
  function readingChips(spec, w) {
    var out = [], m = spec.metrics.map(function (id) { return RP().metricLabel(id); });
    out.push({ id: 'metric', label: 'Show', value: m.join(' and ') });
    out.push({ id: 'dim', label: 'Break down', value: spec.dim === 'none' ? 'Not broken down' : RP().DIMS.filter(function (d) { return d.id === spec.dim; })[0].label });
    var f = spec.filters, parts = [];
    if (f.channel !== 'all') parts.push(MC.CH.LABEL[f.channel]);
    if (f.campaignIds.length) parts.push(f.campaignIds.map(function (id) { return (w.campaigns.byId[id] || {}).name || id; }).join(', '));
    if (f.goalId) parts.push((w.missions.byId[f.goalId] || {}).title || f.goalId);
    if (f.audienceId) parts.push((w.segments.byId[f.audienceId] || {}).name || f.audienceId);
    if (f.offer) parts.push(f.offer);
    out.push({ id: 'filter', label: 'Only', value: parts.length ? parts.join(', ') : 'Everything' });
    out.push({ id: 'period', label: 'Period', value: RP().RANGES.filter(function (r) { return String(r.days) === rangeValue(spec.range); }).map(function (r) { return r.label; })[0] || (spec.range.from !== undefined ? 'Custom dates' : 'Last ' + spec.range.days + ' days') });
    out.push({ id: 'compare', label: 'Compare', value: spec.compare === 'prev' ? 'With the period before' : 'No comparison' });
    return out;
  }
  function Builder(p) {
    var spec = p.spec, w = world(), set = p.onChange;
    var camps = RP().campaigns(w), goals = RP().goals(w), auds = RP().audiences(w);
    function up(o) { set(RP().norm(assign({}, spec, o))); }
    function upF(o) { set(RP().norm(assign({}, spec, { filters: assign({}, spec.filters, o) }))); }
    var metricOpts = RP().METRICS.map(function (m) { return { value: m.id, label: RP().metricLabel(m.id) }; });
    var m1 = spec.metrics[0], m2 = spec.metrics[1] || '', m3 = spec.metrics[2] || '';
    function setMetrics(a, b, c) { up({ metrics: [a, b, c].filter(Boolean).filter(function (x, i, arr) { return arr.indexOf(x) === i; }) }); }
    var more = [{ value: '', label: 'No other metric' }].concat(metricOpts);
    var active = (spec.filters.channel !== 'all' ? 1 : 0) + (spec.filters.campaignIds.length ? 1 : 0) + (spec.filters.goalId ? 1 : 0) + (spec.filters.audienceId ? 1 : 0) + (spec.filters.offer ? 1 : 0);
    return html`<div className="rp-builder" id="rp-builder">
      <div className="rp-form">
        <${Sel} id="rp-metric" label="Show" value=${m1} options=${metricOpts} onChange=${function (v) { setMetrics(v, m2, m3); }} />
        <${Sel} id="rp-dim" label="Break down by" value=${spec.dim} options=${RP().DIMS.map(function (d) { return { value: d.id, label: d.label }; })} onChange=${function (v) { up({ dim: v }); }} />
        <${Sel} id="rp-range" label="Period" value=${rangeValue(spec.range)} options=${RANGE_OPTS.concat(spec.range.from !== undefined ? [{ value: 'custom', label: 'Custom dates' }] : [])}
          onChange=${function (v) { if (v === 'custom') return; up({ range: { days: v === 'all' || v === 'mtd' ? v : +v } }); }} />
        <${Sel} id="rp-compare" label="Compare with" value=${spec.compare} options=${[{ value: 'prev', label: 'The period before' }, { value: 'none', label: 'Nothing' }]} onChange=${function (v) { up({ compare: v }); }} />
      </div>
      <div className="rp-form rp-filters" id="rp-filters" role="group" aria-label="Filters and measures">
          <${Sel} id="rp-f-channel" label="Channel" value=${spec.filters.channel} options=${[{ value: 'all', label: 'All channels' }].concat(MC.CH.ALL.map(function (c) { return { value: c, label: MC.CH.LABEL[c] }; }))} onChange=${function (v) { upF({ channel: v }); }} />
          <${Sel} id="rp-f-campaign" label="Campaign" value=${spec.filters.campaignIds[0] || ''} options=${[{ value: '', label: 'All campaigns' }].concat(camps.map(function (c) { return { value: c.id, label: c.label }; }))} onChange=${function (v) { upF({ campaignIds: v ? [v] : [] }); }} />
          <${Sel} id="rp-metric2" label="Add a measure" value=${m2} options=${more} onChange=${function (v) { setMetrics(m1, v, m3); }} />
          ${m2 ? html`<${Sel} id="rp-metric3" label="And" value=${m3} options=${more} onChange=${function (v) { setMetrics(m1, m2, v); }} />` : null}
          <${Sel} id="rp-chart" label="Chart" value=${spec.chart} options=${CHART_OPTS} onChange=${function (v) { up({ chart: v }); }} />
      </div>
      <${Details} id="rp-more" summary=${'More filters: goal, audience, offer' + ((spec.filters.goalId ? 1 : 0) + (spec.filters.audienceId ? 1 : 0) + (spec.filters.offer ? 1 : 0) ? ' (on)' : '')} open=${spec.filters.goalId || spec.filters.audienceId || spec.filters.offer ? true : null}>
        <div className="rp-form">
          <${Sel} id="rp-f-goal" label="Goal" value=${spec.filters.goalId} options=${[{ value: '', label: 'All goals' }].concat(goals.map(function (g) { return { value: g.id, label: g.label }; }))} onChange=${function (v) { upF({ goalId: v }); }} />
          <${Sel} id="rp-f-audience" label="Audience" value=${spec.filters.audienceId} options=${[{ value: '', label: 'All audiences' }].concat(auds.map(function (a) { return { value: a.id, label: a.label }; }))} onChange=${function (v) { upF({ audienceId: v }); }} />
          <${Sel} id="rp-f-offer" label="Offer" value=${spec.filters.offer} options=${[{ value: '', label: 'Any offer' }, { value: 'none', label: 'No offer' }, { value: 'freeship', label: 'Free shipping' }, { value: 'pct15', label: '15% off' }, { value: 'pct25', label: '25% off' }, { value: 'gift', label: 'Free gift' }]} onChange=${function (v) { upF({ offer: v }); }} />
        </div>
      <//>
    </div>`;
  }
  function Ask(p) {
    var React = R(), st = React.useState(''), text = st[0], setText = st[1], rs = React.useState(null), reading = rs[0], setReading = rs[1];
    var w = world();
    function go(e) {
      if (e) e.preventDefault();
      if (!text.trim()) return;
      var r = RP().parse(w, text);
      setReading(r);
      if (!r.questions.length) p.onSpec(r.spec);
    }
    function answer(opt) {
      var spec = RP().applyPatch(reading.spec, opt.patch);
      var rest = reading.questions.slice(1);
      setReading(assign({}, reading, { spec: spec, questions: rest }));
      if (!rest.length) p.onSpec(spec);
    }
    return html`<div className="rp-ask">
      <form className="rp-ask-form" onSubmit=${go} role="search" aria-label="Ask for a report">
        <label className="rp-label" htmlFor="rp-ask-input">Ask for a report in a sentence</label>
        <div className="rp-ask-row"><input id="rp-ask-input" className="rp-input" type="text" value=${text} onChange=${function (e) { setText(e.target.value); }}
          placeholder="Build me a report on email click rate by campaign for the last 14 days" />
          <${Btn} onClick=${go} id="rp-ask-go">Read it<//></div>
      </form>
      ${reading ? html`<div className="rp-reading" id="rp-reading" aria-live="polite">
        <p className="rp-small">${reading.questions.length ? 'I need one answer before I build this.' : 'This is how I read it. Change any choice below and the report updates.'}</p>
        <ul className="rp-chips">${readingChips(reading.spec, w).map(function (c) {
          var src = reading.chips.filter(function (x) { return x.id === c.id; })[0];
          return html`<li key=${c.id} className="rp-chip"><span className="rp-chip-k">${c.label}</span> ${c.value}${src && src.source === 'default' ? html` <span className="rp-chip-d">(default)</span>` : null}</li>`;
        })}</ul>
        ${reading.questions.length ? html`<div className="rp-question" role="group" aria-label=${reading.questions[0].text}>
          <p><strong>${reading.questions[0].text}</strong></p>
          <div className="rp-answers">${reading.questions[0].options.map(function (o, i) { return html`<${Btn} key=${i} onClick=${function () { answer(o); }}>${o.label}<//>`; })}</div></div>` : null}
      </div>` : null}
    </div>`;
  }

  function ReportsTab(p) {
    var React = R(), tick = H().useSelect(selTick), repSlice = H().useSelect(selReports);
    var w = world(), focus = p.focus || {};
    var init = React.useMemo(function () { return focus.shareSpec ? RP().norm(focus.shareSpec) : RP().defaultSpec(); }, []);
    var ss = React.useState(init), spec = ss[0], setSpec = ss[1];
    var ids = React.useState(focus.reportId || null), openId = ids[0], setOpenId = ids[1];
    var ns = React.useState(init && focus.shareSpec && focus.shareSpec.asOfDay != null ? 'pinned' : null), pinned = ns[0], setPinned = ns[1];
    var nn = React.useState(null), note = nn[0], setNote = nn[1];
    var nm = React.useState(''), name = nm[0], setName = nm[1];
    var saved = RP().reports(w);
    var res = React.useMemo(function () { return RP().run(world(), spec); }, [JSON.stringify(spec), tick, repSlice]);
    var openRep = openId ? RP().get(w, 'reports', openId) : null;
    var title = RP().title(w, spec);
    React.useEffect(function () { setHash('analytics/reports/' + encodeURIComponent(JSON.stringify(RP().compact(spec)))); }, [JSON.stringify(spec)]);
    function change(s) { setSpec(s); setPinned(null); if (openRep && !sameJson(RP().norm(openRep.spec), s)) { /* editing a saved report: Save updates it */ } }
    function save(asNew) {
      var r = run([{ type: 'report/save', payload: { id: asNew ? undefined : (openId || undefined), name: name.trim() || (asNew && openRep ? (openRep.name || RP().reportTitle(w, openRep)) + ' (copy)' : ''), spec: spec } }]);
      if (r.ok) { var id = r.created[0] || openId; setOpenId(id); if (asNew) setName(''); setNote({ text: asNew && openRep ? 'Saved a copy.' : 'Saved. It is in your reports below.', undo: r.undo }); }
      else setNote({ tone: 'crit', text: r.error });
    }
    function open(rep) { setSpec(RP().norm(rep.spec)); setOpenId(rep.id); setName(rep.name || ''); setPinned(null); setNote(null); try { window.scrollTo(0, 0); } catch (e) { /* ignore */ } }
    function remove(rep) { var r = run([{ type: 'report/remove', payload: { id: rep.id } }]); setNote(r.ok ? { text: 'Removed “' + RP().reportTitle(w, rep) + '”.', undo: r.undo } : { tone: 'crit', text: r.error }); if (r.ok && openId === rep.id) setOpenId(null); }
    function copyLink() {
      var h = RP().shareHash(w, spec), url = window.location.href.split('#')[0] + '#' + h;
      copyText(url).then(function (ok) { setNote({ text: ok ? 'Link copied. It opens this report with these numbers as of ' + dayText(RP().resolveRange(w, spec).asOfDay - 1) + '.' : 'Copy this link: ' + url }); });
    }
    function exportCsv() { if (res.empty) return; if (download(fileSafe(title) + '.csv', RP().csv(w, res))) setNote({ text: 'Downloaded the table as a CSV file.' }); }
    function printPdf() { document.body.classList.add('rp-printing'); setTimeout(function () { try { window.print(); } catch (e) { /* ignore */ } document.body.classList.remove('rp-printing'); }, 50); }
    var changed = openRep ? RP().changedDefs(w, openRep) : [];
    var isSaved = !!saved.filter(function (r) { return sameJson(RP().norm(r.spec), RP().norm(spec)) && (r.name || '') === name.trim(); }).length;
    return html`<div className="rp" id="rp-reports">
      ${/* one agent channel: building a report by asking, or why a number moved */ MC.ui && MC.ui.PageAgent && MC.pageAgents ? html`<${MC.ui.PageAgent} id="reports" route="analytics" part="report" label="your reports" roleId="analyst" entry="Ask the Analyst" intro=${MC.pageAgents.intro.reports} />` : null}
      <p className="rp-lead">Ask for a report in a sentence, or pick the numbers yourself. Every report is live: it reads today's data each time you open it.</p>
      <${Ask} onSpec=${function (s) { setSpec(s); setOpenId(null); setName(''); setPinned(null); }} />
      <section className="an-card rp-card" aria-labelledby="rp-preview-title">
        <header className="an-card-head"><div className="an-card-titles">
          <h2 id="rp-preview-title" className="an-card-title" tabIndex="-1">${openRep && openRep.name ? openRep.name : title}</h2>
          ${openRep && openRep.name ? html`<p className="an-card-sub">${title}</p>` : null}</div></header>
        <div className="an-card-body">
          ${pinned ? html`<p className="rp-note rp-note-warn" role="status">This shared link is pinned to ${dayText(res.asOfDay - 1)}. <button type="button" className="an-link" onClick=${function () { change(assign({}, spec, { asOfDay: null })); }}>Show the latest numbers</button></p>` : null}
          ${changed.length ? html`<p className="rp-note rp-note-warn" role="status">The definition of ${changed.map(function (c) { return c.label; }).join(' and ')} changed since you saved this report. The numbers use the new definition. <button type="button" className="an-link" onClick=${function () { save(false); }}>Accept the change</button></p>` : null}
          <${Builder} spec=${spec} onChange=${change} />
          <${ReportBody} res=${res} id="rp-live" />
          <div className="rp-name"><label className="rp-label" htmlFor="rp-name">Name (optional; the sentence above is used if you leave it empty)</label>
            <input id="rp-name" className="rp-input" type="text" maxLength="100" value=${name} onChange=${function (e) { setName(e.target.value); }} /></div>
          <p className="rp-actions">
            <${Btn} kind="primary" id="rp-save" onClick=${function () { save(false); }} disabled=${!!res.empty && false}>${openId ? 'Save changes' : 'Save report'}<//>
            ${openId ? html`<${Btn} id="rp-dup" onClick=${function () { save(true); }}>Save as a copy<//>` : null}
            <${Btn} id="rp-link" onClick=${copyLink}>Copy link<//>
            <${Btn} id="rp-csv" onClick=${exportCsv} disabled=${!!res.empty}>Download CSV<//>
            <${Btn} id="rp-pdf" onClick=${printPdf} disabled=${!!res.empty}>Print or save as PDF<//>
          </p>
          <p className="rp-small">Saving can be undone. Nothing is sent or changed by a report.</p>
          <${Note} note=${note} onClose=${function () { setNote(null); }} />
          ${openId ? html`<${Details} id="rp-digest-details" summary="Email this report on a schedule"><${DigestPanel} key=${openId} kind="report" id=${openId} /><//>` : null}
          <${Details} id="rp-query" summary="How this report is worked out">
            <ul className="rp-defs">${spec.metrics.map(function (id) { var m = RP().metric(id); return html`<li key=${id}><strong>${m.label}</strong>: ${m.plain} <span className="rp-small">(definition version ${m.version}, from the ${m.from})</span></li>`; })}</ul>
            <p className="rp-small">A rate is the total of the top number divided by the total of the bottom number over the whole period, never an average of daily rates. Rates with too few messages behind them are not shown. Weeks are 7-day blocks counted back from the last complete day.</p>
            ${RP().lineage(w, spec).map(function (l) { return html`<div key=${l.id} className="rp-lineage"><p><strong>${l.name}</strong>: ${l.text}</p><ul className="rp-defs">${l.path.map(function (x, i) { return html`<li key=${i}>${x}</li>`; })}${l.sources.map(function (x) { return html`<li key=${x.id}>${x.text || x.label}</li>`; })}</ul></div>`; })}
            <pre className="rp-mail">${JSON.stringify(RP().compact(spec), null, 1)}</pre>
          <//>
        </div>
      </section>
      <section className="rp-saved" aria-labelledby="rp-saved-title">
        <h2 id="rp-saved-title" className="rp-h2">Your reports</h2>
        ${saved.length ? html`<ul className="rp-list" id="rp-saved-list">${saved.map(function (r) {
          var ch = RP().changedDefs(w, r), used = RP().usedBy(w, 'reports', r.id);
          return html`<li key=${r.id} className="rp-item" data-report=${r.id}>
            <div className="rp-item-main"><strong>${RP().reportTitle(w, r)}</strong>
              <span className="rp-small">${r.name ? RP().title(w, r.spec) : ''}${used.length ? (r.name ? ' · ' : '') + 'Used on ' + used.map(function (u) { return u.name; }).join(', ') : ''}${ch.length ? ' · Definition changed' : ''}</span></div>
            <span className="rp-item-actions"><${Btn} onClick=${function () { open(r); }}>Open<//><${Btn} kind="ghost" onClick=${function () { remove(r); }}>Remove<//></span></li>`;
        })}</ul>` : html`<p className="rp-empty">No saved reports yet. Build one above and choose Save report.</p>`}
      </section>
    </div>`;
  }

  /* ---------------- Dashboards tab ---------------- */
  function Tile(p) {
    var React = R(), tick = H().useSelect(selTick), t = p.tile, rep = p.rep, dash = p.dash;
    var spec = React.useMemo(function () { return RP().tileSpec(rep, t, dash); }, [JSON.stringify(rep.spec), JSON.stringify(t), JSON.stringify(dash.filters)]);
    var res = React.useMemo(function () { return RP().run(world(), spec); }, [JSON.stringify(spec), tick]);
    var ign = RP().tileIgnores(t, dash);
    return html`<article className=${'rp-tile rp-span-' + (t.span === 6 ? 6 : 12)} data-tile=${t.id} aria-label=${t.title || RP().reportTitle(world(), rep)}>
      <header className="rp-tile-head"><h3 className="rp-tile-title">${t.title || RP().reportTitle(world(), rep)}</h3>
        ${ign.length ? html`<span className="rp-ignores" title="This tile keeps its own setting">Ignores the dashboard ${ign.join(' and ')}</span>` : null}</header>
      <${ReportBody} res=${res} id=${'rp-tile-' + t.id} compact=${true} />
      ${p.edit ? html`<div className="rp-tile-edit" role="group" aria-label=${'Arrange ' + (t.title || 'tile')}>
        <${Btn} kind="ghost" onClick=${function () { p.onMove(-1); }} disabled=${p.first}>Move earlier<//>
        <${Btn} kind="ghost" onClick=${function () { p.onMove(1); }} disabled=${p.last}>Move later<//>
        <${Btn} kind="ghost" onClick=${p.onWidth}>${t.span === 6 ? 'Make wide' : 'Make half width'}<//>
        <${Btn} kind="ghost" onClick=${p.onRemove}>Remove from dashboard<//></div>` : null}
    </article>`;
  }
  function DashboardsTab(p) {
    var React = R(), tick = H().useSelect(selTick), repSlice = H().useSelect(selReports);
    var w = world(), dashes = RP().dashboards(w), reps = RP().reports(w);
    var cs = React.useState(p.focus && p.focus.dashId || null), curId = cs[0], setCurId = cs[1];
    var es = React.useState(false), edit = es[0], setEdit = es[1];
    var ns = React.useState(null), note = ns[0], setNote = ns[1];
    var cur = (curId && RP().get(w, 'dashboards', curId)) || dashes[0] || null;
    if (cur && curId !== cur.id) setTimeout(function () { setCurId(cur.id); }, 0);
    function create(tpl) {
      var acts = [], ids = [];
      tpl.tiles.forEach(function (t) { acts.push({ type: 'report/save', payload: { name: t.title, spec: assign(RP().defaultSpec(), t.spec), from: tpl.id } }); });
      var r = run(acts);
      if (!r.ok) { setNote({ tone: 'crit', text: r.error }); return; }
      var tiles = tpl.tiles.map(function (t, i) { var o = { reportId: r.created[i], span: t.span, title: t.title }; if (t.ignore) o.ignore = t.ignore; return o; });
      var r2 = run([{ type: 'dashboard/save', payload: { name: tpl.name, template: tpl.id, tiles: tiles, filters: { days: tpl.range, goalId: '', channel: 'all' } } }]);
      if (!r2.ok) { setNote({ tone: 'crit', text: r2.error }); return; }
      setCurId(r2.created[0]); setNote({ text: 'Created the ' + tpl.name + ' dashboard from ' + tiles.length + ' saved reports.', undo: r2.undo.concat(r.undo) });
    }
    function save(patch, text) {
      var r = run([{ type: 'dashboard/save', payload: assign({ id: cur.id, name: cur.name, template: cur.template, tiles: cur.tiles, filters: cur.filters }, patch) }]);
      setNote(r.ok ? { text: text, undo: r.undo } : { tone: 'crit', text: r.error });
    }
    function moveTile(i, d) { var t = cur.tiles.slice(), x = t.splice(i, 1)[0]; t.splice(i + d, 0, x); save({ tiles: t }, 'Moved a tile.'); }
    function widthTile(i) { var t = clone(cur.tiles); t[i].span = t[i].span === 6 ? 12 : 6; save({ tiles: t }, 'Changed a tile’s width.'); }
    function dropTile(i) { var t = cur.tiles.slice(); t.splice(i, 1); save({ tiles: t }, 'Removed a tile (the report is still saved).'); }
    function addTile(id) { if (!id) return; save({ tiles: cur.tiles.concat([{ reportId: id, span: 6 }]) }, 'Added a report to the dashboard.'); }
    function removeDash() { var r = run([{ type: 'dashboard/remove', payload: { id: cur.id } }]); setNote(r.ok ? { text: 'Removed the dashboard.', undo: r.undo } : { tone: 'crit', text: r.error }); }
    function share() {
      var url = window.location.href.split('#')[0] + '#analytics/dashboards/' + encodeURIComponent(cur.id);
      copyText(url).then(function (ok) { setNote({ text: ok ? 'Link copied. It opens this dashboard for anyone in the workspace.' : 'Copy this link: ' + url }); });
    }
    var tpls = RP().DASH_TEMPLATES;
    if (!cur) {
      return html`<div className="rp" id="rp-dashboards">
        <p className="rp-lead">A dashboard is a few saved reports on one page, with one set of filters. Start from a template; each tile leads with a comparison and one sentence.</p>
        <ul className="rp-templates">${tpls.map(function (t, i) {
          return html`<li key=${t.id} className="rp-template"><h3 className="rp-h3">${t.name}</h3><p>${t.for}</p><p className="rp-small">${t.tiles.length} reports, ${t.range === 7 ? 'last 7 days' : 'last ' + t.range + ' days'}.</p>
            <${Btn} kind=${i === 0 ? 'primary' : 'secondary'} id=${'rp-tpl-' + t.id} onClick=${function () { create(t); }}>Use ${t.name}<//></li>`;
        })}</ul>
        <${Note} note=${note} onClose=${function () { setNote(null); }} />
      </div>`;
    }
    var f = cur.filters, goals = RP().goals(w), unused = reps.filter(function (r) { return !cur.tiles.some(function (t) { return t.reportId === r.id; }); });
    function setF(o) { save({ filters: assign({}, cur.filters, o) }, 'Updated the dashboard filters.'); }
    return html`<div className="rp" id="rp-dashboards">
      <p className="rp-lead">${cur.name}: the same filters apply to every tile unless a tile says it keeps its own.</p>
      <div className="rp-dash-bar">
        <div className="rp-form">
          <${Sel} id="rp-dash-pick" label="Dashboard" value=${cur.id} options=${dashes.map(function (d) { return { value: d.id, label: d.name }; })} onChange=${function (v) { setCurId(v); setEdit(false); }} />
          <${Sel} id="rp-dash-range" label="Date range" value=${String(f.days)} options=${RP().DASH_RANGES.map(function (r) { return { value: String(r.days), label: r.label }; })} onChange=${function (v) { setF({ days: +v }); }} />
          <${Sel} id="rp-dash-goal" label="Goal" value=${f.goalId} options=${[{ value: '', label: 'All goals' }].concat(goals.map(function (g) { return { value: g.id, label: g.label }; }))} onChange=${function (v) { setF({ goalId: v }); }} />
          <${Sel} id="rp-dash-channel" label="Channel" value=${f.channel} options=${[{ value: 'all', label: 'All channels' }].concat(MC.CH.ALL.map(function (c) { return { value: c, label: MC.CH.LABEL[c] }; }))} onChange=${function (v) { setF({ channel: v }); }} />
        </div>
        <p className="rp-actions"><${Btn} id="rp-dash-edit" onClick=${function () { setEdit(!edit); }}>${edit ? 'Done arranging' : 'Arrange tiles'}<//>
          <${Btn} onClick=${share}>Copy link<//><${Btn} onClick=${function () { document.body.classList.add('rp-printing'); setTimeout(function () { try { window.print(); } catch (e) { /* ignore */ } document.body.classList.remove('rp-printing'); }, 50); }}>Print or save as PDF<//></p>
      </div>
      <${Note} note=${note} onClose=${function () { setNote(null); }} />
      <div className="rp-grid" id="rp-dash-grid">${cur.tiles.map(function (t, i) {
        var rep = RP().get(w, 'reports', t.reportId);
        if (!rep) return html`<article key=${t.id} className="rp-tile rp-span-6"><p className="rp-empty">This report was removed.</p></article>`;
        return html`<${Tile} key=${t.id} tile=${t} rep=${rep} dash=${cur} edit=${edit} first=${i === 0} last=${i === cur.tiles.length - 1}
          onMove=${function (d) { moveTile(i, d); }} onWidth=${function () { widthTile(i); }} onRemove=${function () { dropTile(i); }} />`;
      })}</div>
      ${!cur.tiles.length ? html`<p className="rp-empty">This dashboard has no reports yet. Add one below, or build one in Reports.</p>` : null}
      ${edit ? html`<div className="rp-form"><${Sel} id="rp-dash-add" label="Add a saved report" value="" options=${[{ value: '', label: unused.length ? 'Choose a report' : 'All saved reports are on this dashboard' }].concat(unused.map(function (r) { return { value: r.id, label: RP().reportTitle(w, r) }; }))} onChange=${addTile} /></div>` : null}
      <${Details} id="rp-dash-digest" summary="Email this dashboard on a schedule"><${DigestPanel} key=${cur.id} kind="dashboard" id=${cur.id} /><//>
      <${Details} id="rp-dash-more" summary="Other dashboards, templates and removing this one">
        <ul className="rp-templates">${tpls.map(function (t) { return html`<li key=${t.id} className="rp-template"><h3 className="rp-h3">${t.name}</h3><p className="rp-small">${t.for}</p>
          <${Btn} onClick=${function () { create(t); }}>Add ${t.name}<//></li>`; })}</ul>
        <p className="rp-actions"><${Btn} kind="ghost" onClick=${removeDash}>Remove this dashboard<//></p>
        <p className="rp-small">The saved reports stay in Reports when a dashboard is removed.</p>
      <//>
    </div>`;
  }

  MC.views.reports = ReportsTab;
  MC.views.dashboards = DashboardsTab;
})();
