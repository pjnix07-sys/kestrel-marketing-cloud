/* Marketing Cloud - Analytics view (#analytics). MC.views.analytics.
   Performance over time with forecasts and bands, agent impact vs control, funnel, channels and
   variants, attribution, ROI-ranked audiences, anomalies, a what-if budget simulator on fitted
   response curves, and narrative insights. Reads only through MC.select.* and narrow selectors;
   every filter lives in uiStore.focus.analytics and every editor (sliders) in local state. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};

  var DASH = '—', MID = ' · ', EN = '–', ARROW = ' → ', ELL = '…', TIMES = '×';
  var Z80 = 1.2816;
  var assign = Object.assign;

  function html() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function hooks() { return MC.hooks || {}; }
  function sel() { return MC.select || {}; }
  function has(obj, name) { return !!(obj && typeof obj[name] === 'function'); }
  function kit(name) { var c = MC.ui && MC.ui[name]; return typeof c === 'function' ? c : null; }
  function sameItems(a, b) {
    if (a === b) return true;
    if (!a || !b || a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
    return true;
  }
  function sameItemsDeep(a, b) {
    if (a === b) return true;
    if (!a || !b || a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i].id !== b[i].id || !Object.is(a[i].pc, b[i].pc)) return false;
    return true;
  }
  function selTick(w) { return w.meta.tick; }
  function selCampaigns(w) { return w.campaigns; }
  function selProposals(w) { return w.proposals; }

  /* ---------------- formatting ---------------- */
  function fmtCall(name, a, b) {
    try { if (MC.fmt && typeof MC.fmt[name] === 'function') return MC.fmt[name](a, b); } catch (e) { /* fall through */ }
    return null;
  }
  function money(n, opt) {
    if (!fin(n)) return DASH;
    var r = fmtCall('money', n, opt);
    if (r != null) return r;
    var a = Math.abs(Math.round(n)), s = String(a).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (n < 0 ? '-$' : '$') + s;
  }
  function moneyC(n) { return money(n, { compact: Math.abs(n) >= 10000 }); }
  function moneySigned(n) { if (!fin(n)) return DASH; return (n > 0 ? '+' : (n < 0 ? '-' : '')) + moneyC(Math.abs(n)); }
  function num(n, opt) {
    if (!fin(n)) return DASH;
    var r = fmtCall('num', n, opt);
    return r != null ? r : String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function pct(p, dp) {
    if (!fin(p)) return DASH;
    var r = fmtCall('pct', p, dp == null ? 1 : dp);
    return r != null ? r : (p * 100).toFixed(dp == null ? 1 : dp) + '%';
  }
  function signedPct(r, dp) { if (!fin(r)) return DASH; return (r > 0 ? '+' : (r < 0 ? '-' : '')) + pct(Math.abs(r), dp == null ? 0 : dp); }
  function ratio(x) {
    if (!fin(x)) return DASH;
    var r = fmtCall('ratio', x);
    return r != null ? r : x.toFixed(1) + TIMES;
  }
  // Calendar labels come from MC.time's display mapping (§11.1); never ticks.
  function tm(name) { return MC.time && typeof MC.time[name] === 'function' ? MC.time[name] : null; }
  function dayShort(d) {
    if (!fin(d)) return DASH;
    var f = tm('dayLabel');
    if (f) return f(d, { style: 'short' });
    var r = fmtCall('dayShort', d);
    return r != null ? r : DASH;
  }
  function stamp(t) {
    if (!fin(t)) return DASH;
    var f = tm('stampLabel');
    if (f) return f(t);
    var r = fmtCall('stamp', t);
    return r != null ? r : DASH;
  }

  /* ---------------- metrics ---------------- */
  var METRICS = [
    { value: 'revenue', label: 'Revenue' }, { value: 'conversions', label: 'Conversions' },
    { value: 'clicks', label: 'Clicks' }, { value: 'roas', label: 'Return on spend' }
  ];
  var EXTRA_METRICS = { unsubRate: 'Unsubscribe rate', ctr: 'Click rate', openRate: 'Open rate', convRate: 'Conversion rate',
    react: 'Reactivations', cost: 'Spend', spend: 'Spend', sends: 'Sends', opens: 'Opens', unsubs: 'Unsubscribes' };
  var RATIO_METRICS = { roas: 1, ctr: 1, openRate: 1, convRate: 1, unsubRate: 1 };
  var MONEY_METRICS = { revenue: 1, cost: 1, spend: 1 };
  function metricLabel(m) {
    for (var i = 0; i < METRICS.length; i++) if (METRICS[i].value === m) return METRICS[i].label;
    return EXTRA_METRICS[m] || 'Revenue';
  }
  function metricFmt(m) {
    if (MONEY_METRICS[m]) return moneyC;
    if (m === 'roas') return ratio;
    if (m === 'unsubRate') return function (n) { return pct(n, 2); };
    if (RATIO_METRICS[m]) return function (n) { return pct(n, 1); };
    return function (n) { return num(n, { compact: Math.abs(n) >= 10000 }); };
  }
  function axisFmt(m) {
    if (MONEY_METRICS[m]) return 'moneyCompact';
    if (m === 'roas') return 'ratio';
    if (RATIO_METRICS[m]) return 'pct';
    return 'compact';
  }
  function isRatio(m) { return !!RATIO_METRICS[m]; }

  var RANGES = [
    { value: '14', label: 'Last 14 days' }, { value: '30', label: '30 days' },
    { value: '60', label: '60 days' }, { value: 'all', label: 'All history' }
  ];
  function rangeValue(v) { return v === 'all' ? 'all' : (Number(v) || 30); }
  function rangeLabel(r) { return r === 'all' ? 'across all history' : 'over the last ' + r + ' days'; }

  function CH() { return MC.CH || { ALL: ['email', 'sms', 'push', 'social', 'web'], OWNED: ['email', 'sms', 'push'], PAID: ['social', 'web'], IDX: { email: 0, sms: 1, push: 2, social: 3, web: 4 }, LABEL: { email: 'Email', sms: 'SMS', push: 'Push', social: 'Social ads', web: 'Web ads' } }; }
  function chLabel(ch) { return CH().LABEL[ch] || ch; }
  /* Color follows the entity, never its rank: channel index -> fixed chart token. */
  function chColor(ch) { var i = CH().IDX[ch]; return 'chart-' + ((fin(i) ? i : 5) + 1); }
  function campColor(campaigns, cid) {
    var all = (campaigns && (campaigns.all || campaigns.order)) || [];
    var i = all.indexOf(cid);
    return 'chart-' + (((i < 0 ? 0 : i) % 6) + 1);
  }
  function agentName(id) {
    try { var d = MC.runtime && MC.runtime.def ? MC.runtime.def(id) : null; if (d && d.name) return d.name; } catch (e) { /* ignore */ }
    var names = { optimizer: 'Variant Optimizer', sendtime: 'Send-Time Tuner', pacer: 'Budget Pacer', guard: 'Fatigue Guard',
      analyst: 'Insight Analyst', copy: 'Copy Drafter', scout: 'Segment Scout', planner: 'Campaign Manager' };
    return names[id] || id;
  }
  function dispatch(action) {
    try { return MC.store.dispatch(action) || { ok: false, error: 'No response' }; }
    catch (e) { return { ok: false, error: e && e.message ? e.message : 'Action failed' }; }
  }

  /* ---------------- model math (MC.models when present; contract-identical fallbacks) ---------------- */
  function response(c, s) {
    if (has(MC.models, 'response')) { try { var r = MC.models.response(c, s); if (fin(r)) return r; } catch (e) { /* fallback */ } }
    return c.A * (1 - Math.exp(-Math.max(0, s) / c.B));
  }
  function marginal(c, s) {
    if (has(MC.models, 'marginal')) { try { var r = MC.models.marginal(c, s); if (fin(r)) return r; } catch (e) { /* fallback */ } }
    return (c.A / c.B) * Math.exp(-Math.max(0, s) / c.B);
  }
  /* Grid over B (20 log-spaced values, 0.2x..5x mean spend), A by closed-form least squares, best r2.
     r2 < 0.3 falls back to the prior B = 2*meanSpend, A = meanRevenue / (1 - e^-0.5). */
  function localFit(points) {
    var pts = points.filter(function (p) { return fin(p.spend) && fin(p.revenue) && p.spend > 0; });
    var n = pts.length;
    if (!n) return null;
    var ms = 0, mr = 0;
    pts.forEach(function (p) { ms += p.spend; mr += p.revenue; });
    ms /= n; mr /= n;
    var sst = 0;
    pts.forEach(function (p) { sst += (p.revenue - mr) * (p.revenue - mr); });
    var best = null;
    for (var k = 0; k < 20; k++) {
      var B = ms * 0.2 * Math.pow(25, k / 19);
      var sgg = 0, srg = 0;
      pts.forEach(function (p) { var g = 1 - Math.exp(-p.spend / B); sgg += g * g; srg += p.revenue * g; });
      if (!(sgg > 0)) continue;
      var A = Math.max(0, srg / sgg), sse = 0;
      pts.forEach(function (p) { var e = p.revenue - A * (1 - Math.exp(-p.spend / B)); sse += e * e; });
      var r2 = sst > 0 ? 1 - sse / sst : 0;
      if (!best || r2 > best.r2) best = { A: A, B: B, r2: r2, sse: sse };
    }
    var out;
    if (best && best.r2 >= 0.3 && n >= 3) out = { A: best.A, B: best.B, r2: best.r2, sd: Math.sqrt(best.sse / Math.max(1, n - 1)) };
    else {
      var Bp = 2 * ms, Ap = mr / (1 - Math.exp(-0.5)), sse2 = 0;
      pts.forEach(function (p) { var e = p.revenue - Ap * (1 - Math.exp(-p.spend / Bp)); sse2 += e * e; });
      out = { A: Ap, B: Bp, r2: best ? best.r2 : 0, sd: Math.sqrt(sse2 / Math.max(1, n - 1)), prior: true };
    }
    return out;
  }
  function fitCurve(points) {
    if (has(MC.models, 'fitResponse')) {
      try {
        var c = MC.models.fitResponse(points);
        if (c && fin(c.A) && fin(c.B) && c.A > 0 && c.B > 0) return { A: c.A, B: c.B, r2: fin(c.r2) ? c.r2 : 0, sd: fin(c.sd) ? c.sd : 0 };
      } catch (e) { /* fallback */ }
    }
    return localFit(points);
  }
  /* EWMA z-score flags on complete days: mu <- l*y + (1-l)*mu, s2 <- l*(y-mu)^2 + (1-l)*s2. */
  function ewmaFlags(values, opt) {
    opt = opt || {};
    var lambda = opt.lambda || 0.2, zc = opt.z || 3, minN = opt.minN || 7;
    var raw = null;
    if (has(MC.models, 'ewma')) { try { raw = MC.models.ewma(values, { lambda: lambda, z: zc, minN: minN }); } catch (e) { raw = null; } }
    if (!Array.isArray(raw)) {
      raw = [];
      if (values.length > minN) {
        var seed = values.slice(0, minN), mu = 0, s2 = 0;
        seed.forEach(function (v) { mu += v; }); mu /= minN;
        seed.forEach(function (v) { s2 += (v - mu) * (v - mu); }); s2 /= Math.max(1, minN - 1);
        for (var i = minN; i < values.length; i++) {
          var y = values[i], z = s2 > 0 ? (y - mu) / Math.sqrt(s2) : 0;
          raw.push({ i: i, value: y, expected: mu, z: z });
          var nmu = lambda * y + (1 - lambda) * mu;
          s2 = lambda * (y - nmu) * (y - nmu) + (1 - lambda) * s2;
          mu = nmu;
        }
      }
    }
    return raw.filter(function (r) { return r && fin(r.z) && Math.abs(r.z) >= zc; });
  }
  /* Equal-marginal-return split of a fixed daily total across fitted curves (bisection on lambda). */
  function optimizeSplit(curves, total) {
    var keys = Object.keys(curves).sort();
    if (!keys.length || !(total > 0)) return null;
    function spendAt(lam) {
      var out = {}, sum = 0;
      keys.forEach(function (k) {
        var c = curves[k], top = c.A / c.B;
        var s = lam >= top ? 0 : c.B * Math.log(top / lam);
        out[k] = s; sum += s;
      });
      return { by: out, sum: sum };
    }
    var hi = 0;
    keys.forEach(function (k) { hi = Math.max(hi, curves[k].A / curves[k].B); });
    var lo = hi * 1e-9;
    for (var it = 0; it < 80; it++) {
      var mid = Math.sqrt(lo * hi);
      if (spendAt(mid).sum > total) lo = mid; else hi = mid;
    }
    var res = spendAt(hi), scale = res.sum > 0 ? total / res.sum : 0;
    keys.forEach(function (k) { res.by[k] = res.by[k] * scale; });
    return res.by;
  }

  /* ---------------- small kit wrappers (MC.ui first, accessible local fallback) ---------------- */
  function Seg(p) {
    var K = kit('Segmented');
    if (K) return html`<${K} id=${p.id} label=${p.label} options=${p.options} value=${p.value} onChange=${p.onChange} size=${p.size || 'sm'} />`;
    function onKey(e) {
      var i = -1;
      p.options.forEach(function (o, k) { if (o.value === p.value) i = k; });
      var n = p.options.length, j = i;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % n;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + n) % n;
      else return;
      e.preventDefault();
      p.onChange(p.options[j].value);
      var btn = e.currentTarget.querySelectorAll('[role="radio"]')[j];
      if (btn) btn.focus();
    }
    return html`<div id=${p.id} role="radiogroup" aria-label=${p.label} className="an-seg" onKeyDown=${onKey}>
      ${p.options.map(function (o) {
        var on = o.value === p.value;
        return html`<button key=${o.value} type="button" role="radio" aria-checked=${on ? 'true' : 'false'} tabIndex=${on ? 0 : -1}
          className=${'an-seg-opt' + (on ? ' is-on' : '')} onClick=${function () { p.onChange(o.value); }}>${o.label}</button>`;
      })}
    </div>`;
  }
  function Btn(p) {
    var K = kit('Button');
    if (K) return html`<${K} id=${p.id} kind=${p.kind || 'secondary'} size=${p.size || 'sm'} onClick=${p.onClick} disabled=${p.disabled} title=${p.title} type="button" icon=${p.icon}>${p.children}<//>`;
    return html`<button type="button" id=${p.id} className=${'an-btn an-btn-' + (p.kind || 'secondary')} onClick=${p.onClick} disabled=${p.disabled} title=${p.title}>${p.children}</button>`;
  }
  function Pill(p) {
    var K = kit('Pill');
    if (K) return html`<${K} tone=${p.tone || 'neutral'}>${p.children}<//>`;
    return html`<span className=${'an-pill an-tone-' + (p.tone || 'neutral')}>${p.children}</span>`;
  }
  // Agent attribution is a small dot with the name beside it in plain text; no pill. showName={false} leaves the dot
  // alone (name stays in the hover title and for screen readers).
  function Chip(p) {
    var name = agentName(p.agentId);
    return html`<span className="an-agent" title=${name}><span className="an-agent-dot" aria-hidden="true"></span>${p.showName === false
      ? html`<span className="an-visually-hidden">${name}</span>` : html`<span className="an-agent-name">${name}</span>`}</span>`;
  }
  function Confirm(p) {
    var K = kit('InlineConfirm');
    if (K) return html`<${K} message=${p.message} confirmLabel=${p.confirmLabel} cancelLabel=${p.cancelLabel} onConfirm=${p.onConfirm} onCancel=${p.onCancel} tone=${p.tone} />`;
    return html`<div className="an-confirm" role="group" aria-label="Confirm">
      <span className="an-confirm-msg">${p.message}</span>
      <span className="an-actions">
        <${Btn} kind="primary" onClick=${p.onConfirm}>${p.confirmLabel || 'Confirm'}<//>
        <${Btn} kind="ghost" onClick=${p.onCancel}>${p.cancelLabel || 'Cancel'}<//>
      </span>
    </div>`;
  }
  function Empty(p) {
    return html`<div className="an-empty" role="note"><strong>${p.title}</strong>${p.body ? html`<span>${p.body}</span>` : null}</div>`;
  }
  function Card(p) {
    var tid = p.id + '-title';
    return html`<section id=${p.id} className=${'an-card ' + (p.className || '')} aria-labelledby=${tid}>
      <header className="an-card-head">
        <div className="an-card-titles">
          <h2 id=${tid} tabIndex="-1" className="an-card-title">${p.title}</h2>
          ${p.sub ? html`<p className="an-card-sub">${p.sub}</p>` : null}
        </div>
        ${p.actions ? html`<div className="an-card-actions">${p.actions}</div>` : null}
      </header>
      <div className="an-card-body">${p.children}</div>
    </section>`;
  }
  function chartOr(name) { return MC.charts && typeof MC.charts[name] === 'function' ? MC.charts[name] : null; }
  function NoChart() { return html`<${Empty} title="Charts are still loading." />`; }

  /* ---------------- sortable table: values update in place, order frozen while focused ---------------- */
  function Table(p) {
    var React = R();
    var st = React.useState({ key: p.sortKey || null, dir: p.sortDir || 'desc' }), s = st[0], setS = st[1];
    var focusRef = React.useRef(false), orderRef = React.useRef(null), forceRef = React.useRef(true);
    var rowKey = p.rowKey || function (r) { return r.id; };
    var rows = p.rows || [];
    var col = null;
    (p.columns || []).forEach(function (c) { if (c.key === s.key) col = c; });
    var sorted = rows;
    if (col && col.sortValue) {
      sorted = rows.slice().sort(function (a, b) {
        var va = col.sortValue(a), vb = col.sortValue(b);
        var na = va === null || va === undefined || (typeof va === 'number' && !isFinite(va));
        var nb = vb === null || vb === undefined || (typeof vb === 'number' && !isFinite(vb));
        if (na !== nb) return na ? 1 : -1;
        if (!na && va !== vb) { var c = va < vb ? -1 : 1; return s.dir === 'asc' ? c : -c; }
        var ka = String(rowKey(a)), kb = String(rowKey(b));
        return ka < kb ? -1 : (ka > kb ? 1 : 0);
      });
    }
    var order = sorted.map(rowKey);
    if (forceRef.current || !focusRef.current || !orderRef.current) { orderRef.current = order; forceRef.current = false; }
    var byKey = {};
    rows.forEach(function (r) { byKey[rowKey(r)] = r; });
    var shown = [], seen = {};
    orderRef.current.forEach(function (k) { if (byKey[k] && !seen[k]) { seen[k] = 1; shown.push(byKey[k]); } });
    order.forEach(function (k) { if (!seen[k]) { seen[k] = 1; shown.push(byKey[k]); } });
    function sortBy(c) {
      forceRef.current = true;
      setS(function (prev) { return { key: c.key, dir: prev.key === c.key ? (prev.dir === 'desc' ? 'asc' : 'desc') : (c.firstDir || 'desc') }; });
    }
    if (!rows.length) return html`<${Empty} title=${p.empty || 'Nothing to show for these filters yet.'} />`;
    return html`<div className="an-table-wrap k-scroll-x"
        onFocus=${function () { focusRef.current = true; }}
        onBlur=${function (e) { if (!e.currentTarget.contains(e.relatedTarget)) focusRef.current = false; }}>
      <table id=${p.id} className="an-table num">
        ${p.caption ? html`<caption className="an-visually-hidden">${p.caption}</caption>` : null}
        <thead><tr>${p.columns.map(function (c) {
          var active = s.key === c.key;
          var aria = active ? (s.dir === 'asc' ? 'ascending' : 'descending') : null;
          return html`<th key=${c.key} scope="col" aria-sort=${c.sortValue ? (aria || 'none') : null} className=${'an-th' + (c.align === 'right' ? ' is-right' : '')}>
            ${c.sortValue ? html`<button type="button" className="an-sort" onClick=${function () { sortBy(c); }}>
              ${c.label}<span aria-hidden="true" className="an-sort-ind">${active ? (s.dir === 'asc' ? ' ▲' : ' ▼') : ''}</span></button>` : c.label}
          </th>`;
        })}</tr></thead>
        <tbody>${shown.map(function (r) {
          var k = rowKey(r);
          return html`<tr key=${k}>${p.columns.map(function (c, j) {
            var v = c.render ? c.render(r) : r[c.key];
            return j === 0
              ? html`<th key=${c.key} scope="row" className="an-td an-td-head">${v}</th>`
              : html`<td key=${c.key} className=${'an-td' + (c.align === 'right' ? ' is-right' : '')}>${v}</td>`;
          })}</tr>`;
        })}</tbody>
      </table>
    </div>`;
  }

  /* ---------------- filter bar ---------------- */
  function FilterBar(p) {
    var fo = p.focus, ids = fo.campaignIds || [];
    function set(patch) { if (MC.uiStore && MC.uiStore.setFocus) MC.uiStore.setFocus('analytics', patch); }
    var metricOpts = METRICS.slice();
    if (!METRICS.some(function (m) { return m.value === fo.metric; }) && EXTRA_METRICS[fo.metric]) metricOpts.push({ value: fo.metric, label: EXTRA_METRICS[fo.metric] });
    var Details = kit('Details');
    var active = (ids.length ? 1 : 0) + (fo.channel && fo.channel !== 'all' ? 1 : 0) + (fo.metric && fo.metric !== 'revenue' ? 1 : 0) + (fo.showAgents === false ? 1 : 0);
    var more = html`<div id="analytics-filters-more" className="an-filters-more">
      <div className="an-filter an-filter-camps">
        <label className="an-filter-label" htmlFor="analytics-campaigns">Campaign</label>
        <select id="analytics-campaigns" className="an-select" value=${ids.length === 1 ? ids[0] : (ids.length ? '__many' : '')}
            onChange=${function (e) { var v = e.target.value; if (v !== '__many') set({ campaignIds: v ? [v] : [] }); }}>
          <option value="">All campaigns</option>
          ${ids.length > 1 ? html`<option value="__many">${ids.length + ' campaigns'}</option>` : null}
          ${p.campaigns.map(function (c) { return html`<option key=${c.id} value=${c.id}>${c.name}</option>`; })}
        </select>
      </div>
      <div className="an-filter">
        <label className="an-filter-label" htmlFor="analytics-channel">Channel</label>
        <select id="analytics-channel" className="an-select" value=${fo.channel || 'all'} onChange=${function (e) { set({ channel: e.target.value }); }}>
          <option value="all">All channels</option>
          ${CH().ALL.map(function (ch) { return html`<option key=${ch} value=${ch}>${chLabel(ch)}</option>`; })}
        </select>
      </div>
      <div className="an-filter">
        <label className="an-filter-label" htmlFor="analytics-metric">Metric</label>
        <select id="analytics-metric" className="an-select" value=${fo.metric || 'revenue'} onChange=${function (e) { set({ metric: e.target.value }); }}>
          ${metricOpts.map(function (m) { return html`<option key=${m.value} value=${m.value}>${m.label}</option>`; })}
        </select>
      </div>
      <div className="an-filter an-filter-toggle">
        <input id="analytics-show-agents" type="checkbox" className="an-check" checked=${fo.showAgents !== false}
          onChange=${function (e) { set({ showAgents: e.target.checked }); }} />
        <label htmlFor="analytics-show-agents">Show agent changes</label>
      </div>
    </div>`;
    return html`<div className="an-filters" role="group" aria-label="Results filters">
      <div className="an-filter">
        <span className="an-filter-label" id="analytics-range-label">Range</span>
        <${Seg} id="analytics-range" label="Date range" value=${String(fo.range)} options=${RANGES}
          onChange=${function (v) { set({ range: rangeValue(v) }); }} />
      </div>
      ${Details ? html`<${Details} id="analytics-filters-details" summary=${'More filters' + (active ? ' (' + active + ' on)' : '')} open=${active > 0 ? true : null}>${more}<//>` : more}
    </div>`;
  }

  /* ---------------- shared derivations ---------------- */
  var EMPTY = [];
  function sumBand(points) {
    var mean = 0, v = 0;
    (points || EMPTY).forEach(function (q) {
      if (fin(q.mean)) mean += q.mean;
      if (fin(q.hi80) && fin(q.lo80)) { var sd = (q.hi80 - q.lo80) / (2 * Z80); v += sd * sd; }
    });
    var s = Math.sqrt(v);
    return { mean: mean, lo: Math.max(0, mean - Z80 * s), hi: mean + Z80 * s };
  }
  function aggregate(values, metric) {
    var vals = values.filter(fin);
    if (!vals.length) return null;
    var s = 0;
    vals.forEach(function (v) { s += v; });
    return isRatio(metric) ? s / vals.length : s;
  }
  function campaignNames(campaigns, ids) {
    if (!ids || !ids.length || !campaigns) return 'all campaigns and organic orders';
    var names = ids.map(function (id) { var c = campaigns.byId[id]; return c ? c.name : null; }).filter(Boolean);
    if (names.length <= 2) return names.join(' and ');
    return names[0] + ', ' + names[1] + ' and ' + (names.length - 2) + ' more';
  }
  function splitEntities(campaigns, f, mode) {
    if (mode === 'channel') {
      var chs = f.channel && f.channel !== 'all' ? [f.channel] : CH().ALL;
      return chs.map(function (ch) {
        return { id: ch, label: chLabel(ch), color: chColor(ch), f: { metric: f.metric, range: f.range, campaignIds: f.campaignIds, channel: ch } };
      });
    }
    if (mode === 'campaign' && campaigns) {
      var ids = f.campaignIds && f.campaignIds.length ? f.campaignIds
        : campaigns.order.filter(function (id) { var c = campaigns.byId[id]; return c && c.status !== 'draft'; });
      return ids.slice(0, 6).map(function (id) {
        var c = campaigns.byId[id];
        return { id: id, label: c ? c.name : id, color: null, f: { metric: f.metric, range: f.range, campaignIds: [id], channel: f.channel } };
      });
    }
    return EMPTY;
  }

  /* ---------------- Performance ---------------- */
  function Performance(p) {
    var React = R(), H = hooks();
    var f = p.f, metric = f.metric;
    var sp = React.useState('total'), split = sp[0], setSplit = sp[1];
    var op = React.useState(null), openP = op[0], setOpenP = op[1];
    var fcArgs = React.useMemo(function () { return assign({}, f, { h: 14 }); }, [f]);
    var fc = H.useSelect(React.useCallback(function (w) { return has(sel(), 'forecast') ? sel().forecast(w, fcArgs) : null; }, [fcArgs]));
    var series = H.useSelect(React.useCallback(function (w) { return has(sel(), 'series') ? sel().series(w, f) : EMPTY; }, [f]));
    var showAgents = p.showAgents;
    var markersRaw = H.useSelect(React.useCallback(function (w) {
      return showAgents && has(sel(), 'agentMarkers') ? sel().agentMarkers(w, { range: f.range, campaignIds: f.campaignIds }) : EMPTY;
    }, [f, showAgents]));
    var anomalyIns = H.useSelect(React.useCallback(function (w) { return has(sel(), 'insights') ? sel().insights(w, { kinds: ['anomaly'] }) : EMPTY; }, []));
    var campaigns = H.useSelect(selCampaigns);
    var entities = React.useMemo(function () {
      return splitEntities(campaigns, f, split).map(function (e) { return e.color ? e : assign({}, e, { color: campColor(campaigns, e.id) }); });
    }, [campaigns, f, split]);
    var splitData = H.useSelect(React.useCallback(function (w) {
      return entities.map(function (e) { return has(sel(), 'series') ? sel().series(w, e.f) : EMPTY; });
    }, [entities]), sameItems);

    var vf = metricFmt(metric);
    var actual = (fc && fc.actual) || EMPTY;
    var points = (fc && fc.points) || EMPTY;
    var allZero = !actual.some(function (a) { return fin(a.value) && a.value !== 0; });
    var partial = null;
    (series || EMPTY).forEach(function (pt) { if (pt.partial) partial = pt; });

    var markers = React.useMemo(function () {
      var out = [], seen = {};
      if (split === 'total') {
        var flags = ewmaFlags(actual.map(function (a) { return a.value; }), { z: 3 });
        flags.forEach(function (fl) {
          var a = actual[fl.i];
          if (!a || seen[a.day]) return;
          if (has(sel(), 'expectedEvent') && sel().expectedEvent(MC.store.getState(), a.day)) return;   // a planned launch or sale day is not an anomaly
          seen[a.day] = 1;
          out.push({ x: a.day, kind: 'anomaly', tone: Math.abs(fl.z) >= 4 ? 'crit' : 'warn', y: a.value,
            label: 'Unusual ' + metricLabel(metric).toLowerCase() + ' on ' + dayShort(a.day) + ': ' + vf(a.value) + ' vs expected ' + vf(fl.expected) + ' (' + fl.z.toFixed(1) + 'σ)' });
        });
        if (f.campaignIds && f.campaignIds.length === 1) {
          (anomalyIns || EMPTY).forEach(function (ins) {
            var parts = String(ins.key || '').split('|');
            var d = Number(parts[3]);
            if (parts[1] !== f.campaignIds[0] || parts[2] !== metric || !fin(d) || seen[d]) return;
            var a = null;
            actual.forEach(function (q) { if (q.day === d) a = q; });
            if (!a) return;
            seen[d] = 1;
            out.push({ x: d, kind: 'anomaly', tone: ins.severity === 'crit' ? 'crit' : 'warn', y: a.value, label: ins.title || ins.body || 'Anomaly' });
          });
        }
      }
      var lo = actual.length ? actual[0].day : 0;
      var hi = points.length ? points[points.length - 1].day : (actual.length ? actual[actual.length - 1].day : 0);
      // Sale-event markers sit on the internal calendar; show them only when display dates match it.
      var evOk = !(MC.time && typeof MC.time.displayOffset === 'function' && MC.time.displayOffset() !== 0);
      (evOk && MC.time && MC.time.EVENTS || EMPTY).forEach(function (ev) {
        if (ev.day >= lo && ev.day <= hi) out.push({ x: ev.day, kind: 'event', label: ev.label });
      });
      (markersRaw || EMPTY).forEach(function (m) {
        out.push({ x: m.day, kind: 'agent', id: m.proposalId, proposalId: m.proposalId, label: m.label + ' (' + stamp(m.tick) + ')',
          onClick: function () { setOpenP(m.proposalId); } });
      });
      return out;
    }, [actual, points, markersRaw, anomalyIns, split, metric, f]);

    var FC = chartOr('ForecastChart'), LC = chartOr('LineChart');
    var chart;
    if (split === 'total') {
      if (!actual.length || allZero) chart = html`<${Empty} title="No sends in this range yet." body="Widen the range or pick another campaign." />`;
      else if (!FC) chart = html`<${NoChart} />`;
      else {
        var goal = fc && fin(fc.goal) ? { y: fc.goal, label: 'Daily pace for goal ' + vf(fc.goal) } : null;
        chart = html`<${FC} actual=${actual} forecast=${points} goal=${goal} markers=${markers} yFormat=${axisFmt(metric)} xFormat=${dayShort}
          height=${260} labels=${{ actual: metricLabel(metric), forecast: 'Forecast (14 days)' }} label=${metricLabel(metric)} />`;
      }
    } else if (!LC) chart = html`<${NoChart} />`;
    else {
      var ser = entities.map(function (e, k) {
        var pts = ((splitData && splitData[k]) || EMPTY).filter(function (q) { return !q.partial; }).map(function (q) { return { x: q.day, y: q.value }; });
        return { id: e.id, label: e.label, color: e.color, points: pts };
      }).filter(function (s) { return s.points.some(function (q) { return q.y; }); });
      chart = ser.length
        ? html`<${LC} series=${ser} markers=${markers.filter(function (m) { return m.kind !== 'anomaly'; })} yFormat=${axisFmt(metric)} xFormat=${dayShort} height=${260}
            ariaLabel=${metricLabel(metric) + ' by ' + split + ', ' + rangeLabel(f.range)} />`
        : html`<${Empty} title="No sends in this range yet." />`;
    }

    var last = aggregate(actual.map(function (a) { return a.value; }), metric);
    var nxt = sumBand(points);
    var nextVal = isRatio(metric) && points.length ? nxt.mean / points.length : nxt.mean;
    var PC = kit('ProposalCard');
    var splitOpts = [{ value: 'total', label: 'Total + forecast' }, { value: 'campaign', label: 'By campaign' }, { value: 'channel', label: 'By channel' }];
    return html`<${Card} id="analytics-performance" title=${metricLabel(metric) + ' over time'}
        sub=${(f.campaignIds && f.campaignIds.length) || (f.channel && f.channel !== 'all') ? campaignNames(campaigns, f.campaignIds) + (f.channel && f.channel !== 'all' ? ' on ' + chLabel(f.channel) : '') : undefined}
        actions=${html`<span className="an-actions"><${Seg} id="analytics-split" label="Split by" value=${split} options=${splitOpts} onChange=${setSplit} /><${Btn} kind="secondary" size="sm" id="analytics-why" onClick=${function () { if (MC.uiStore && MC.uiStore.setFocus) MC.uiStore.setFocus('explore', { tab: 'why', wMetric: metric }); pickTab('why'); }}>Why did this move?<//></span>`}>
      <p className="an-headline an-read">
        ${isRatio(metric) ? 'Average on complete days' : 'Complete days in range'} <strong className="num">${last == null ? DASH : vf(last)}</strong>.
        ${points.length ? html` Forecast for the next 14 days <strong className="num">${vf(nextVal)}</strong>${!isRatio(metric) ? html` (<span className="num">${vf(nxt.lo) + EN + vf(nxt.hi)}</span>, 80% range)` : null}.` : null}
        ${partial ? html` Today so far <span className="num">${vf(partial.value)}</span> (partial day).` : null}
      </p>
      ${split === 'total' && fc && !fc.ready && actual.length ? html`<p className="an-note">Forecast appears after 7 days of data.</p>` : null}
      ${chart}
      ${/* Lane R: the Analyst marks what broke from its expected range, with Why? */ split === 'total' && MC.ui.ChartAgent ? html`<${MC.ui.ChartAgent} metric=${metric} />` : null}
      ${openP ? html`<div className="an-callout" role="region" aria-label="Agent change details">
          <div className="an-callout-head"><strong>Agent change</strong><${Btn} kind="ghost" onClick=${function () { setOpenP(null); }}>Close<//></div>
          ${PC ? html`<${PC} id=${openP} showTarget=${true} flat=${true} />` : html`<p className="an-note">${openP}</p>`}
        </div>` : null}
    <//>`;
  }

  /* ---------------- Agent impact ---------------- */
  function impactValue(v, unit) {
    if (!fin(v)) return DASH;
    if (unit === '$') return moneySigned(v);
    if (unit === 'pp') return (v > 0 ? '+' : '') + (v * 100).toFixed(1) + ' pp';
    return (v > 0 ? '+' : '') + num(v);
  }
  // A row with nothing measured yet (or a zero-width interval) says Measuring instead of "$0, $0 to $0".
  function noImpactData(r) { return r.status === 'measuring' || (r.status === 'realized' && fin(r.realized) && r.realized === 0 && (!fin(r.realizedLo) || r.realizedLo === r.realizedHi)); }
  var STATUS_TEXT = { realized: 'Realized', 'not-measured': 'Not measured', undone: 'Undone' };
  function AgentImpact(p) {
    var React = R(), H = hooks();
    var f = p.f, ids = f.campaignIds || EMPTY;
    var imp = H.useSelect(React.useCallback(function (w) { return has(sel(), 'agentImpact') ? sel().agentImpact(w) : null; }, []));
    var proposals = H.useSelect(selProposals);
    var campaigns = H.useSelect(selCampaigns);
    var sa = React.useState(false), showAll = sa[0], setShowAll = sa[1];
    var rows = React.useMemo(function () {
      var list = (imp && imp.rows) || EMPTY;
      if (!ids.length) return list;
      var w = MC.store.getState();
      return list.filter(function (r) {
        var pr = proposals && proposals.byId[r.proposalId];
        var cid = pr && has(sel(), 'targetCampaignId') ? sel().targetCampaignId(w, pr) : null;
        return ids.indexOf(cid) >= 0;
      });
    }, [imp, proposals, ids]);
    var totals = React.useMemo(function () {
      if (!ids.length && imp) return imp.totals;
      var e = 0, r = 0;
      rows.forEach(function (x) {
        if (x.unit !== '$') return;
        if (x.status !== 'undone' && fin(x.expected)) e += x.expected;
        if (x.status === 'realized' && fin(x.realized)) r += x.realized;
      });
      return { expected: e, realized: r };
    }, [rows, imp, ids]);
    var sorted = rows.slice().sort(function (a, b) { return (b.appliedTick - a.appliedTick) || (a.proposalId < b.proposalId ? -1 : 1); });
    var shown = showAll ? sorted : sorted.slice(0, 8);
    var since = dayShort(0);
    var cols = [
      { key: 'title', label: 'Change', render: function (r) { return html`<span className="an-change">${r.title}</span>`; } },
      { key: 'agent', label: 'Agent', render: function (r) { return html`<${Chip} agentId=${r.agentId} />`; } },
      { key: 'applied', label: 'Applied', sortValue: function (r) { return r.appliedTick; }, render: function (r) { return stamp(r.appliedTick); } },
      { key: 'expected', label: 'Expected', align: 'right', sortValue: function (r) { return r.expected; }, render: function (r) { return impactValue(r.expected, r.unit); } },
      { key: 'realized', label: 'Realized (vs control)', align: 'right', sortValue: function (r) { return r.realized; }, render: function (r) {
        if (noImpactData(r)) return html`<span className="an-muted">Measuring</span>`;
        if (!fin(r.realized)) return DASH;
        return html`<span>${impactValue(r.realized, r.unit)}${fin(r.realizedLo) && fin(r.realizedHi) && r.realizedLo !== r.realizedHi ? html`<span className="an-sub-num">${impactValue(r.realizedLo, r.unit) + ' to ' + impactValue(r.realizedHi, r.unit)}</span>` : null}</span>`;
      } },
      { key: 'status', label: 'Status', render: function (r) {
        if (r.status === 'measuring' || noImpactData(r)) return html`<${Pill} tone="agent">${'Measuring' + ELL + ' ' + (r.status === 'measuring' && fin(r.hoursLeft) ? r.hoursLeft + 'h left' : '')}<//>`;
        return html`<${Pill} tone=${r.status === 'realized' ? (r.realized >= 0 ? 'good' : 'warn') : 'neutral'}>${STATUS_TEXT[r.status] || r.status}<//>`;
      } }
    ];
    return html`<${Card} id="analytics-agent-impact" title="Agent impact"
        sub="Every applied agent change, what it promised, and what it delivered against the part of the campaign kept on the original plan.">
      ${rows.length ? html`<p className="an-headline">${!fin(totals.realized) || totals.realized === 0 || !rows.some(function (x) { return !noImpactData(x) && x.conclusive; })
          ? html`Agents expect <span className="num">${moneySigned(totals.expected)}</span> from ${rows.length === 1 ? 'this change' : 'these changes'}. Measuring against the control group; results appear once there is data.`
          : html`Agents added <strong className="num">${moneySigned(totals.realized)}</strong> realized
          (expected <span className="num">${moneySigned(totals.expected)}</span>) since ${since}.`}
        </p>` : html`<${Empty} title="No agent changes applied yet." body="Agents on Autopilot apply low-risk changes as the clock runs; the rest wait in the inbox." />`}
      ${rows.length ? html`<${Table} id="analytics-impact-table" caption="Agent impact" columns=${cols} rows=${shown}
          rowKey=${function (r) { return r.proposalId; }} sortKey="applied" sortDir="desc" />` : null}
      ${sorted.length > 8 ? html`<div className="an-actions"><${Btn} kind="ghost" onClick=${function () { setShowAll(!showAll); }}>
          ${showAll ? 'Show fewer' : 'Show all ' + sorted.length}<//></div>` : null}
    <//>`;
  }

  /* ---------------- Lift vs holdout ---------------- */
  // The world's holdout label (it can change in Settings → Measurement); the default is the 5% universal holdout.
  function holdLabel() { var w = MC.store && MC.store.getState ? MC.store.getState() : null; return (MC.metrics && (w && MC.metrics.holdoutLabel ? MC.metrics.holdoutLabel(w) : MC.metrics.HOLDOUT_LABEL)) || '5% held out'; }
  function LiftSection(p) {
    var React = R(), H = hooks(), ids = p.f.campaignIds || EMPTY;
    var campaigns = H.useSelect(selCampaigns);
    var liftIds = React.useMemo(function () {
      if (!campaigns) return EMPTY;
      return (ids.length ? ids : campaigns.order).filter(function (id) { var c = campaigns.byId[id]; return c && c.status !== 'draft' && c.status !== 'scheduled'; });
    }, [campaigns, ids]);
    var lifts = H.useSelect(React.useCallback(function (w) {
      return liftIds.map(function (id) { return MC.metrics ? MC.metrics.lift(w, { campaignId: id }) : null; });
    }, [liftIds]), sameItems) || EMPTY;
    var rows = liftIds.map(function (id, k) { return { id: id, name: campaigns.byId[id].name, status: campaigns.byId[id].status, lift: lifts[k] }; });
    var cols = [
      { key: 'name', label: 'Campaign', sortValue: function (r) { return r.name; }, firstDir: 'asc', render: function (r) { return html`<span className="an-change">${r.name}</span>`; } },
      { key: 'treated', label: 'Revenue per person', align: 'right', sortValue: function (r) { return r.lift ? r.lift.treated : null; },
        render: function (r) { return r.lift && fin(r.lift.treated) ? money(r.lift.treated, { cents: true }) : DASH; } },
      { key: 'control', label: 'Held out', align: 'right', sortValue: function (r) { return r.lift ? r.lift.control : null; },
        render: function (r) { return r.lift && fin(r.lift.control) ? money(r.lift.control, { cents: true }) : DASH; } },
      { key: 'lift', label: 'Lift', align: 'right', sortValue: function (r) { return r.lift && r.lift.ready ? r.lift.liftPct : null; }, render: function (r) {
        var l = r.lift;
        if (!l || !l.ready) return html`<span className="an-muted">Not enough yet</span>`;
        var big = l.hi > 1000;
        return html`<span><strong className="num">${signedPct(l.liftPct / 100)}</strong><span className="an-sub-num">${signedPct(l.lo / 100) + ' to ' + (big ? 'more than +1,000%' : signedPct(l.hi / 100))}</span></span>`;
      } },
      { key: 'people', label: 'People', align: 'right', sortValue: function (r) { return r.lift ? r.lift.nControl : null },
        render: function (r) { return r.lift ? html`<span className="num">${num(r.lift.nTreated)} messaged vs ${num(r.lift.nControl)} held out</span>` : DASH; } },
      { key: 'note', label: 'Read', render: function (r) { return html`<span className="an-muted">${r.lift ? r.lift.note : ''}</span>`; } }
    ];
    return html`<${Card} id="analytics-lift" title="Lift vs holdout"
        sub=${'Revenue per person for people a campaign messaged, against the same audience\u2019s ' + holdLabel() + ' (' + 'never messaged), over the campaign window. Ranges are 95%.'}>
      ${rows.length ? html`<${Table} id="analytics-lift-table" caption="Lift vs control by campaign" columns=${cols} rows=${rows}
          rowKey=${function (r) { return r.id; }} sortKey="name" sortDir="asc" />`
        : html`<${Empty} title="No live or finished campaigns in this filter." />`}
    <//>`;
  }

  /* ---------------- By mission ---------------- */
  function goTo(route, patch) { try { if (MC.nav && typeof MC.nav.go === 'function') MC.nav.go(route, patch); } catch (e) { /* convenience only */ } }
  function missionFmt(metric) {
    if (metric === 'revenue') return function (n) { return moneyC(n); };
    return function (n) { return num(n, { compact: Math.abs(n) >= 10000 }); };
  }
  var METRIC_NOUN = { revenue: 'revenue', reactivations: 'reactivations', orders: 'orders', signups: 'sign-ups', unsubs: 'unsubscribes' };
  var MISSION_SERIES = { revenue: 'revenue', reactivations: 'react', orders: 'conversions', signups: 'conversions', unsubs: 'unsubs' };
  function useGoalRows() {
    var React = R(), H = hooks();
    var mset = H.useSelect(function (w) { return w.missions; });
    var camps = H.useSelect(selCampaigns);
    var list = H.useSelect(React.useCallback(function (w) {
      return MC.metrics && w.missions ? w.missions.order.map(function (id) { return MC.metrics.mission(w, id); }).filter(Boolean) : EMPTY;
    }, []), sameItems) || EMPTY;
    var lifts = H.useSelect(React.useCallback(function (w) {
      return MC.metrics && w.missions ? w.missions.order.map(function (id) { return MC.metrics.lift(w, { missionId: id }); }) : EMPTY;
    }, []), sameItems) || EMPTY;
    var sers = H.useSelect(React.useCallback(function (w) {
      return list.map(function (m) { return has(sel(), 'series') && m.campaignIds && m.campaignIds.length ? sel().series(w, { metric: MISSION_SERIES[m.metric] || 'revenue', campaignIds: m.campaignIds, range: 'all' }) : EMPTY; });
    }, [list]), sameItems) || EMPTY;
    var rows = list.map(function (m, k) {
      var rec = mset && mset.byId[m.id];
      var start = rec && fin(rec.createdTick) ? Math.floor(rec.createdTick / 24) : null, cum = 0, pts = [];
      (sers[k] || EMPTY).forEach(function (q) {
        if (start != null && q.day < start) return;
        if (q.partial) return;
        cum += fin(q.value) ? q.value : 0;
        pts.push({ x: q.day, y: cum });
      });
      if (!pts.length && start != null) pts = [{ x: start, y: 0 }, { x: start + 1, y: m.value || 0 }];
      return { id: m.id, title: rec ? (rec.goalText || rec.title) : m.id, status: rec ? rec.status : '', m: m, lift: lifts[k] || null, start: start, points: pts };
    });
    return { rows: rows, camps: camps };
  }
  var VERDICT_TONE = { 'on pace': 'good', ahead: 'good', behind: 'warn', 'too early': 'neutral', met: 'good', missed: 'warn' };
  function GoalRow(p) {
    var r = p.r, m = r.m, f = missionFmt(m.metric), GP = chartOr('GoalProgress');
    var by = fin(m.by) ? m.by : null;
    return html`<li className="an-goal">
      <div className="an-goal-head">
        <button type="button" className="an-link an-goal-title" onClick=${function () { goTo('missions', r.id); }}>${r.title}</button>
        <${Pill} tone=${VERDICT_TONE[m.verdict] || 'neutral'}>${m.verdict === 'too early' ? 'Too early to call' : m.verdict.charAt(0).toUpperCase() + m.verdict.slice(1)}<//>
      </div>
      <p className="an-goal-hero"><strong className="num an-hero-num">${f(m.value)}</strong><span className="an-goal-of"> of <span className="num">${f(m.target)}</span>${by != null ? ' by ' + dayShort(by) : ''}</span></p>
      <p className="an-note an-goal-text">${m.text || 'The forecast appears after a week of results.'}</p>
      ${GP ? html`<${GP} compact=${true} points=${r.points} target=${m.target} startDay=${r.start != null ? r.start : (r.points[0] ? r.points[0].x : 0)} byDay=${by}
          forecast=${fin(m.forecast && m.forecast.value) && m.band !== 'early' ? { y: m.forecast.value, lo: m.forecast.lo, hi: m.forecast.hi } : null}
          format=${m.metric === 'revenue' ? 'moneyCompact' : 'compact'} label=${r.title} />` : null}
    </li>`;
  }
  function GoalsSection() {
    var g = useGoalRows(), rows = g.rows, camps = g.camps;
    var cols = [
      { key: 'title', label: 'Goal', sortValue: function (r) { return r.title; }, firstDir: 'asc', render: function (r) {
        return html`<span><button type="button" className="an-link" onClick=${function () { goTo('missions', r.id); }}>${r.title}</button><span className="an-sub-num">${(r.m.campaignIds || EMPTY).map(function (cid) { var c = camps && camps.byId[cid]; return c ? c.name : cid; }).join(', ') || 'No campaign yet'}</span></span>`; } },
      { key: 'progress', label: 'Progress', align: 'right', sortValue: function (r) { return r.m.pct; }, render: function (r) {
        var f = missionFmt(r.m.metric);
        return html`<span><strong className="num">${f(r.m.value)}</strong> of <span className="num">${f(r.m.target)}</span><span className="an-sub-num">${r.m.text || 'Too early to call'}</span></span>`; } },
      { key: 'revenue', label: 'Revenue', align: 'right', sortValue: function (r) { return r.m.revenue; }, render: function (r) { return moneyC(r.m.revenue); } },
      { key: 'cost', label: 'Spend', align: 'right', sortValue: function (r) { return r.m.cost; }, render: function (r) { return moneyC(r.m.cost); } },
      { key: 'roas', label: 'Return', align: 'right', sortValue: function (r) { return r.m.roas; }, render: function (r) { return ratio(r.m.roas); } },
      { key: 'lift', label: 'Lift', align: 'right', sortValue: function (r) { return r.lift && r.lift.ready ? r.lift.liftPct : null; }, render: function (r) {
        var l = r.lift;
        if (!l || !l.ready) return html`<span className="an-muted">Not enough yet</span>`;
        return html`<span><strong className="num">${signedPct(l.liftPct / 100)}</strong><span className="an-sub-num">${signedPct(l.lo / 100) + ' to ' + (l.hi > 1000 ? 'more than +1,000%' : signedPct(l.hi / 100)) + ', ' + holdLabel()}</span></span>`; } }
    ];
    var Details = kit('Details');
    var table = rows.length ? html`<${Table} id="analytics-mission-table" caption="Results by goal" columns=${cols} rows=${rows}
        rowKey=${function (r) { return r.id; }} sortKey="progress" sortDir="desc" />` : null;
    var method = html`<p className="an-note">Every figure is the one your agents and the goal page use. Revenue is credited last-touch to the goal’s campaigns. ${(MC.metrics && MC.metrics.DEFINITIONS && MC.metrics.DEFINITIONS.lift) || ''}</p>`;
    return html`<${Card} id="analytics-missions" title="Goals" sub="How each goal is tracking against its target and date.">
      ${rows.length ? html`<ul className="an-goals">${rows.map(function (r) { return html`<${GoalRow} key=${r.id} r=${r} />`; })}</ul>`
        : html`<${Empty} title="No goals yet." body="Set a goal and its results appear here as its campaigns run." />`}
      ${rows.length ? (Details ? html`<${Details} id="analytics-goals-details" summary="Goal results table and how lift is measured">${table}${method}<//>` : html`<div>${table}${method}</div>`) : null}
    <//>`;
  }

  /* ---------------- Content ---------------- */
  function liftCell(c) {
    if (!c || !c.enough || !c.lift) return html`<span className="an-muted" title=${(c && c.reason) || ''}>Not enough yet</span>`;
    var l = c.lift;
    return html`<span><strong className="num">${signedPct(l.value)}</strong><span className="an-sub-num">${signedPct(l.lo) + ' to ' + signedPct(l.hi)}</span></span>`;
  }
  function ContentSection() {
    var React = R(), H = hooks();
    var matrix = H.useSelect(React.useCallback(function (w) { return MC.metrics ? MC.metrics.content(w, { dim: 'angle' }) : null; }, []));
    var heads = H.useSelect(React.useCallback(function (w) { return MC.metrics ? MC.metrics.content(w, { by: 'block', kind: 'headline', channel: 'email' }) : null; }, [])) || EMPTY;
    var chs = (matrix && matrix.channels) || CH().OWNED;
    var mrows = (matrix && matrix.rows) || EMPTY;
    var cols = [{ key: 'label', label: 'Headline angle', render: function (r) { return r.label; } }].concat(chs.map(function (ch) {
      return { key: ch, label: chLabel(ch) + (ch === 'sms' ? ' clicks' : ' opens'), align: 'right', sortValue: function (r) { var c = r.cells[ch]; return c && c.enough ? c.lift.value : null; },
        render: function (r) { return liftCell(r.cells[ch]); } };
    }));
    var top = [];
    for (var i = 0; i < heads.length; i++) if (heads[i].enough && heads[i].lift) top.push(heads[i]);
    top.sort(function (a, b) { return (b.lift.value - a.lift.value) || (a.key < b.key ? -1 : 1); });
    var hcols = [
      { key: 'label', label: 'Headline', render: function (r) { return r.label; } },
      { key: 'angle', label: 'Angle', render: function (r) { return (r.tags && r.tags.angle) ? String(r.tags.angle).replace(/-/g, ' ') : DASH; } },
      { key: 'lift', label: 'Email opens', align: 'right', sortValue: function (r) { return r.lift.value; }, render: function (r) { return liftCell(r); } }
    ];
    return html`<${Card} id="analytics-content-detail" title="Content"
        sub="What was said, measured the same way as Content, Intelligence: each angle or headline is compared with the other content that ran in the same campaign, on the same channel and day, so the audience it reached cannot change the answer."
        actions=${html`<${Btn} kind="ghost" onClick=${function () { goTo('content', { tab: 'intelligence' }); }}>Open Content, Intelligence<//>`}>
      ${mrows.length ? html`<${Table} id="analytics-content-angles" caption="Headline angle lift by channel" columns=${cols} rows=${mrows}
          rowKey=${function (r) { return r.key; }} sortKey="email" sortDir="desc" />` : html`<${Empty} title="No results by content yet." body="They appear as messages with tagged headlines are delivered." />`}
      ${top.length ? html`<${Table} id="analytics-content-headlines" caption="Headlines on email, best first" columns=${hcols} rows=${top.slice(0, 5)}
          rowKey=${function (r) { return r.key; }} sortKey="lift" sortDir="desc" />` : null}
    <//>`;
  }

  /* ---------------- Results page, top level: answer, channels, content angles ---------------- */
  function AnswerHead(p) {
    var React = R(), H = hooks(), f = p.f;
    var g = useGoalRows(), rows = g.rows;
    var series = H.useSelect(React.useCallback(function (w) { return has(sel(), 'series') ? sel().series(w, { metric: 'revenue', range: f.range, campaignIds: f.campaignIds, channel: f.channel }) : EMPTY; }, [f.range, f.campaignIds, f.channel])) || EMPTY;
    var rev = 0;
    series.forEach(function (q) { if (!q.partial && fin(q.value)) rev += q.value; });
    var n = rows.length, total = 0, c = { behind: 0, early: 0, ok: 0, met: 0, missed: 0 };
    rows.forEach(function (r) {
      total += r.m.revenue || 0;
      var v = r.m.verdict;
      if (v === 'behind') c.behind++; else if (v === 'too early') c.early++; else if (v === 'met') c.met++; else if (v === 'missed') c.missed++; else c.ok++;
    });
    var flat = H.useSelect(React.useCallback(function (w) {
      var out = [];
      if (MC.metrics && MC.metrics.reconcile) w.campaigns.order.forEach(function (cid) {
        var c = w.campaigns.byId[cid];
        if (!c || c.status === 'draft' || c.status === 'scheduled') return;
        var r = MC.metrics.reconcile(w, { campaignId: cid });
        if (r && r.credited > 0) out.push(r);
      });
      return out.sort(function (a, b) { return b.credited - a.credited; });
    }, []), function (a, b) { return JSON.stringify(a) === JSON.stringify(b); }) || EMPTY;
    // The one sentence under the hero: a campaign whose credited revenue the holdout contradicts (clearly, else by sign), biggest first.
    var over = flat.filter(function (r) { return r.verdict === 'credited looks too high'; })[0] || flat.filter(function (r) { return r.ready && r.liftPct < 0; })[0] || null;
    var Det = kit('Details');
    var sentence, hero, cap, proof = null, creditedBeside = null;
    // P8-A (RES-1): lead with the honest figure. Where a holdout can say how much the campaigns added, that is the number (with its
    // range); credited revenue sits beside it, labelled. When the range reaches zero the page says the effect cannot be proven yet.
    var okr = flat.filter(function (r) { return r.ready && fin(r.incremental); }), incMid = 0, incLo = 0, incHi = 0;
    okr.forEach(function (r) { incMid += r.incremental; incLo += r.incrementalLo; incHi += r.incrementalHi; });
    if (n) {
      hero = moneyC(total); cap = 'credited to your goals since they started';
      if (okr.length) {
        // A range that reaches zero is not a result: lead with "Not proven yet" and the range, never a bare signed figure.
        var spans = incLo <= 0 && incHi >= 0;
        hero = spans ? 'Not proven yet' : moneyC(incMid);
        cap = spans ? 'what the campaigns added needs more days of results'
          : (incMid >= 0 ? 'added by your campaigns' : 'change from your campaigns') + ' (' + moneyC(incLo) + ' to ' + moneyC(incHi) + ')';
        proof = incLo <= 0 && incHi >= 0 ? 'The range (' + moneyC(incLo) + ' to ' + moneyC(incHi) + ') includes zero, so what the campaigns added cannot be proven yet.' : 'The range stays above zero, so the campaigns provably added revenue.';
        creditedBeside = 'Credited to your goals: ' + moneyC(total) + ' (last-touch, which also counts orders that would have happened anyway).';
      } else creditedBeside = 'Not enough held-out people yet to say how much of this the campaigns added. Credited is last-touch and also counts orders that would have happened anyway.';
      var parts = [];
      function part(k, one, many) { if (c[k]) parts.push(c[k] === n ? null : c[k] + ' ' + (c[k] === 1 ? one : many)); }
      var all = { behind: 'behind pace', ok: 'on track', early: 'too early to call', met: 'met', missed: 'ended short of target' };
      var whole = Object.keys(c).filter(function (k) { return c[k] === n; })[0];
      if (whole) sentence = (n === 1 ? 'Your goal ' + (whole === 'met' ? 'was ' : whole === 'missed' ? '' : 'is ') : (n === 2 ? 'Both of your goals ' : 'All ' + n + ' of your goals ') + (whole === 'met' ? 'were ' : whole === 'missed' ? '' : 'are ')) + all[whole] + '.';
      else {
        part('behind', 'is behind pace', 'are behind pace'); part('ok', 'is on track', 'are on track'); part('early', 'is too early to call', 'are too early to call');
        part('met', 'met its target', 'met their targets'); part('missed', 'ended short of target', 'ended short of target');
        sentence = 'Of your ' + n + ' goals, ' + parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] + '.';
      }
    } else {
      hero = moneyC(rev); cap = 'revenue ' + rangeLabel(f.range);
      sentence = rev > 0 ? 'Your campaigns brought in revenue ' + rangeLabel(f.range) + '.' : 'No goals or sends yet. Set a goal and its results appear here.';
    }
    return html`<section className="an-answer" aria-labelledby="analytics-answer">
      <p id="analytics-answer" className="an-answer-line">${sentence}</p>
      <p className="an-answer-hero">${(function () { var Fg = MC.ui && MC.ui.Fig, h1 = html`<strong className="num an-hero-num" id="analytics-hero">${hero}</strong>`; return Fg && n && okr.length ? html`<${Fg} agent="analytics" spec=${{ k: 'rev', part: 'added' }}>${h1}<//>` : Fg && n && /^\$/.test(String(hero)) && /credited/.test(cap) ? html`<${Fg} agent="analytics" spec=${{ k: 'rev', part: 'goalsAll' }}>${h1}<//>` : h1; })()}<span className="an-answer-cap">${cap}</span> ${MC.views.MetricName ? html`<span className="an-defs"><${MC.views.MetricName} id=${hero === 'Not proven yet' || /^\$/.test(String(hero)) && /added by|change from/.test(cap) ? 'revenue_incremental' : 'revenue_credited'}>What this means<//></span>` : null}</p>
      ${Det ? html`<${Det} id="analytics-method" summary="How this is measured">
        ${proof ? html`<p className="an-note an-proof" id="analytics-proof">${proof}</p>` : null}
        ${creditedBeside ? html`<p className="an-note an-credited" id="analytics-credited">${creditedBeside}</p>` : null}
        ${over ? html`<p className="an-note an-reconcile">${over.text}</p>` : null}
        ${flat.length ? html`<div id="analytics-reconcile"><p className="an-note">${(MC.metrics && MC.metrics.DEFINITIONS.reconcile) || ''}</p>
          <ul className="an-reconcile-list">${flat.map(function (r, i) { return html`<li key=${i}>${r.text} <span className="an-muted">(${r.verdict})</span></li>`; })}</ul></div>` : null}
      <//>` : null}
    </section>`;
  }

  /* Return on spend by channel as a ranked table (a bar axis would be flattened by one tiny channel). Channels under the spend floor
     are listed after the ranked ones as "too little spend to rank" (MC.metrics.rankChannels). */
  function ReturnRanking(p) {
    var rk = p.rank, M = MC.metrics, rows = rk.ranked.concat(rk.unranked), top = rk.best ? rk.best.roas : 0;
    return html`<div className="an-table-wrap k-scroll-x"><table className="an-rank num" id="analytics-return-rank">
      <caption className="an-sr">Return on spend by channel, ranked; channels with too little spend are not ranked</caption>
      <thead><tr><th scope="col">Channel</th><th scope="col" className="an-r">${MC.views.MetricName ? html`<${MC.views.MetricName} id="roas">Return<//>` : 'Return'}</th><th scope="col" className="an-r">Spend</th><th scope="col" className="an-r">Orders</th><th scope="col" className="an-r">Revenue</th></tr></thead>
      <tbody>${rows.map(function (r, i) {
        var ranked = i < rk.ranked.length;
        return html`<tr key=${r.ch} className=${ranked ? '' : 'an-unranked'}>
          <th scope="row"><span className="an-swatch-label"><span className="an-swatch" style=${{ background: 'var(--' + chColor(r.ch) + ')' }} aria-hidden="true"></span>${r.label || chLabel(r.ch)}</span></th>
          <td className="an-r">${ranked ? html`<span className="an-rank-cell"><span className="an-rank-bar" style=${{ width: Math.max(2, Math.round(60 * r.roas / (top || 1))) + 'px' }} aria-hidden="true"></span><strong>${ratio(r.roas)}</strong></span>`
            : html`<span className="an-muted">${r.cost > 0 ? 'Too little spend to rank' : 'No paid spend'}</span>`}</td>
          <td className="an-r">${moneyC(r.cost)}</td><td className="an-r">${num(r.conv)}</td><td className="an-r">${moneyC(r.revenue)}</td>
        </tr>`;
      })}</tbody></table></div>`;
  }
  function rankHeadline(rk, nActive, f) {
    var b = rk.best;
    if (!b) return html`<p className="an-headline">No channel has enough spend to rank yet (it takes ${moneyC(rk.floor.spend)} and ${rk.floor.conversions} orders).</p>`;
    /* P9-D (S-10): one measure per sentence. The credited return is named as credited, and what the campaigns added is the holdout figure. */
    return html`<p className="an-headline">${b.label || chLabel(b.ch)} has the highest credited return of the ${rk.ranked.length} channel${rk.ranked.length === 1 ? '' : 's'} with enough spend to rank: <strong className="num">${ratio(b.roas)}</strong>${rk.unranked.length ? ' (' + rk.unranked.length + ' too small to rank)' : ''}. <span className="an-muted">That is last-touch credit on <span className="num">${moneyC(b.cost)}</span> of spend; what the campaigns added is the held-out figure at the top.</span></p>`;
  }
  function ChannelsSummary(p) {
    var React = R(), H = hooks(), f = p.f;
    var ms = React.useState('roas'), measure = ms[0], setMeasure = ms[1];
    var args = React.useMemo(function () { return { range: f.range, campaignIds: f.campaignIds }; }, [f]);
    var rows = H.useSelect(React.useCallback(function (w) { return has(sel(), 'channelCompare') ? sel().channelCompare(w, args) : EMPTY; }, [args])) || EMPTY;
    var split = H.useSelect(React.useCallback(function (w) { return has(sel(), 'revenueSplit') ? sel().revenueSplit(w, { range: f.range }) : null; }, [f.range]));
    var BC = chartOr('BarChart'), Details = kit('Details');
    var active = rows.filter(function (r) { return r.sends > 0 || r.impressions > 0 || r.cost > 0; });
    var data = active.map(function (r) {
      return measure === 'roas' ? { key: r.ch, label: r.label || chLabel(r.ch), value: fin(r.roas) ? r.roas : 0, color: 'chart-1' }
        : { key: r.ch, label: r.label || chLabel(r.ch), value: r.ctr, ci: r.ci, color: 'chart-1' };
    }).sort(function (a, b) { return (b.value - a.value) || (a.key < b.key ? -1 : 1); });
    var rk = MC.metrics.rankChannels(active), best = rk.best;
    var measures = [{ value: 'roas', label: 'Return on spend' }, { value: 'ctr', label: 'Click rate' }];
    var note = html`<div className="an-note">
      <p>${rk.definition} Return is credited revenue over spend.</p>
      ${split && split.total > 0 && !(f.campaignIds && f.campaignIds.length) ? html`<p>Campaigns are credited with <span className="num">${moneyC(split.credited)}</span> of the <span className="num">${moneyC(split.total)}</span> the business took ${rangeLabel(f.range)}. The other <span className="num">${moneyC(split.uncredited)}</span> came from customers no campaign had touched.</p>` : null}
      <p>${(MC.metrics && MC.metrics.DEFINITIONS && MC.metrics.DEFINITIONS.revenue) || 'An order counts for the last campaign that reached the customer in the 7 days before.'} Click rate bars show 95% ranges. Open Advanced analysis for the full channel table, variants and attribution models.</p>
    </div>`;
    return html`<${Card} id="analytics-channels" title="Channels" sub=${'Ranked ' + rangeLabel(f.range) + ', best first.'}
        actions=${html`<${Seg} id="analytics-channel-measure" label="Channel measure" value=${measure} options=${measures} onChange=${setMeasure} />`}>
      ${measure === 'roas' && active.length ? rankHeadline(rk, active.length, f) : null}
      ${measure === 'roas' && active.length ? html`<${ReturnRanking} rank=${rk} />` : (active.length ? (BC ? html`<${BC} data=${data} orientation="h" format="pct" highlightKey=${null}
          valueLabel="Click rate" categoryLabel="Channel"
          ariaLabel="Click rate by channel" />` : html`<${NoChart} />`) : null)}
      ${!active.length ? html`<${Empty} title="No sends in this range yet." />` : null}
      ${Details ? html`<${Details} id="analytics-channels-details" summary="How revenue is credited">${note}<//>` : note}
    <//>`;
  }

  function signedFrac(n) { return signedPct(n, 0); }
  function AngleSummary() {
    var React = R(), H = hooks();
    var matrix = H.useSelect(React.useCallback(function (w) { return MC.metrics ? MC.metrics.content(w, { dim: 'angle' }) : null; }, []));
    var cs = React.useState(null), picked = cs[0], setPicked = cs[1];
    var Details = kit('Details'), DI = chartOr('DotInterval');
    var chs = (matrix && matrix.channels) || CH().OWNED, mrows = (matrix && matrix.rows) || EMPTY;
    var withData = chs.filter(function (ch) { return mrows.some(function (r) { var c = r.cells[ch]; return c && c.enough && c.lift; }); });
    var ch = picked && withData.indexOf(picked) >= 0 ? picked : (withData[0] || chs[0]);
    var data = mrows.map(function (r) {
      var c = r.cells[ch];
      return c && c.enough && c.lift ? { key: r.key, label: r.label, value: c.lift.value, lo: c.lift.lo, hi: c.lift.hi } : null;
    }).filter(Boolean).sort(function (a, b) { return b.value - a.value; });
    var opts = withData.map(function (c) { return { value: c, label: chLabel(c) }; });
    var how = html`<div className="an-note"><p>Each dot is how much better or worse an angle did than the other content that ran in the same campaign, on the same channel and day, so the audience cannot change the answer. The line is the 95% range. A gray dot means the range still includes zero, so the result is not clear yet.</p>
      <p><button type="button" className="an-link" onClick=${function () { goTo('content', { tab: 'intelligence' }); }}>Open Content, Intelligence</button></p></div>`;
    return html`<${Card} id="analytics-content" title="Content angles"
        sub=${'Which headline angles beat the rest on ' + chLabel(ch).toLowerCase() + (ch === 'sms' ? ' clicks' : ' opens') + '.'}
        actions=${opts.length > 1 ? html`<${Seg} id="analytics-angle-channel" label="Angle channel" value=${ch} options=${opts} onChange=${setPicked} />` : null}>
      ${data.length ? (DI ? html`<${DI} rows=${data} format=${signedFrac} valueLabel="Lift vs other content" categoryLabel="Headline angle" zero=${0}
          ariaLabel=${'Headline angle lift on ' + chLabel(ch) + ' with 95% ranges'} />` : html`<${NoChart} />`)
        : html`<${Empty} title="No results by content yet." body="They appear as messages with tagged headlines are delivered." />`}
      ${Details ? html`<${Details} id="analytics-angles-details" summary="How to read the ranges">${how}<//>` : how}
    <//>`;
  }

  /* ---------------- Funnel ---------------- */
  function FunnelSection(p) {
    var React = R(), H = hooks(), f = p.f;
    var init = f.channel && CH().OWNED.indexOf(f.channel) >= 0 ? f.channel : 'all';
    var cs = React.useState(init), ch = cs[0], setCh = cs[1];
    var args = React.useMemo(function () { return { range: f.range, campaignIds: f.campaignIds, channel: ch }; }, [f, ch]);
    var stages = H.useSelect(React.useCallback(function (w) { return has(sel(), 'funnel') ? sel().funnel(w, args) : EMPTY; }, [args]));
    var FN = chartOr('Funnel');
    var st = stages || EMPTY, sent = st[0] ? st[0].value : 0, conv = st[st.length - 1] ? st[st.length - 1].value : 0;
    var byKey = {};
    st.forEach(function (x) { byKey[x.key] = x; });
    var clk = byKey.clicked, cv = byKey.converted;
    var opts = [{ value: 'all', label: 'All' }].concat(CH().OWNED.map(function (c) { return { value: c, label: chLabel(c) }; }));
    return html`<${Card} id="analytics-funnel" title="Funnel" sub=${'Email, SMS and push messages ' + rangeLabel(f.range) + '. Each rate is out of the step before it.'}
        actions=${html`<${Seg} id="analytics-funnel-channel" label="Funnel channel" value=${ch} options=${opts} onChange=${setCh} />`}>
      ${sent > 0 ? html`<p className="an-headline">Of <strong className="num">${num(sent)}</strong> messages sent, <strong className="num">${num(conv)}</strong> led to an order
          (<span className="num">${pct(conv / sent, 2)}</span>).
          ${clk && cv && fin(clk.rateOfPrev) && fin(cv.rateOfPrev) ? html` <span className="num">${pct(clk.rateOfPrev)}</span> of delivered messages were clicked, and <span className="num">${pct(cv.rateOfPrev)}</span> of those clicks became orders.` : null}</p>` : null}
      ${sent > 0 ? (FN ? html`<${FN} stages=${st} format="num" ariaLabel=${'Funnel: ' + num(sent) + ' sent, ' + num(conv) + ' converted'} />` : html`<${NoChart} />`)
        : html`<${Empty} title="No sends in this range yet." body="Owned channels (email, SMS, push) feed this funnel." />`}
    <//>`;
  }

  /* ---------------- Channels & variants ---------------- */
  function ChannelsSection(p) {
    var React = R(), H = hooks(), f = p.f;
    var ms = React.useState('roas'), measure = ms[0], setMeasure = ms[1];
    var args = React.useMemo(function () { return { range: f.range, campaignIds: f.campaignIds }; }, [f]);
    var rows = H.useSelect(React.useCallback(function (w) { return has(sel(), 'channelCompare') ? sel().channelCompare(w, args) : EMPTY; }, [args])) || EMPTY;
    var split = H.useSelect(React.useCallback(function (w) { return has(sel(), 'revenueSplit') ? sel().revenueSplit(w, { range: f.range }) : null; }, [f.range]));
    var BC = chartOr('BarChart');
    var active = rows.filter(function (r) { return r.sends > 0 || r.impressions > 0 || r.cost > 0; });
    var rk = MC.metrics.rankChannels(active), best = rk.best;
    var data = active.map(function (r) {
      if (measure === 'roas') return { key: r.ch, label: r.label || chLabel(r.ch), value: fin(r.roas) ? r.roas : 0, color: chColor(r.ch) };
      return { key: r.ch, label: r.label || chLabel(r.ch), value: r.ctr, ci: r.ci, color: chColor(r.ch) };
    });
    var cols = [
      { key: 'label', label: 'Channel', render: function (r) { return html`<span className="an-swatch-label"><span className="an-swatch" style=${{ background: 'var(--' + chColor(r.ch) + ')' }} aria-hidden="true"></span>${r.label || chLabel(r.ch)}</span>`; } },
      { key: 'reach', label: 'Sends / impr.', align: 'right', sortValue: function (r) { return r.sends || r.impressions; }, render: function (r) { return num(r.sends || r.impressions, { compact: true }); } },
      { key: 'clicks', label: 'Clicks', align: 'right', sortValue: function (r) { return r.clicks; }, render: function (r) { return num(r.clicks); } },
      { key: 'ctr', label: 'Click rate', align: 'right', sortValue: function (r) { return r.ctr; }, render: function (r) { return pct(r.ctr, 2); } },
      { key: 'conv', label: 'Conversions', align: 'right', sortValue: function (r) { return r.conv; }, render: function (r) { return num(r.conv); } },
      { key: 'revenue', label: 'Revenue', align: 'right', sortValue: function (r) { return r.revenue; }, render: function (r) { return moneyC(r.revenue); } },
      { key: 'cost', label: 'Spend', align: 'right', sortValue: function (r) { return r.cost; }, render: function (r) { return moneyC(r.cost); } },
      { key: 'roas', label: 'Return', align: 'right', sortValue: function (r) { return rk.ranked.indexOf(r) >= 0 ? r.roas : -1; }, render: function (r) { return rk.ranked.indexOf(r) >= 0 ? ratio(r.roas) : html`<span className="an-muted">Too little spend to rank</span>`; } }
    ];
    var measures = [{ value: 'roas', label: 'Return on spend' }, { value: 'ctr', label: 'Click rate' }];
    return html`<${Card} id="analytics-channel-detail" title="Channels & variants" sub=${'Ranked by return ' + rangeLabel(f.range) + '. Click rate bars show 95% ranges.'}
        actions=${html`<${Seg} id="analytics-channel-measure" label="Channel measure" value=${measure} options=${measures} onChange=${setMeasure} />`}>
      ${split && split.total > 0 && !(f.campaignIds && f.campaignIds.length) ? html`<p className="an-note">Campaigns are credited with <strong className="num">${moneyC(split.credited)}</strong> of the <strong className="num">${moneyC(split.total)}</strong> the business took ${rangeLabel(f.range)} (an order counts for the last campaign that reached the customer in the 7 days before). The other <span className="num">${moneyC(split.uncredited)}</span> came from customers no campaign had touched.</p>` : null}
      ${measure === 'roas' && active.length ? rankHeadline(rk, active.length, f) : null}
      ${measure === 'roas' && active.length ? html`<${ReturnRanking} rank=${rk} />` : (active.length ? (BC ? html`<${BC} data=${data} orientation="h" format="pct"
          valueLabel="Click rate" categoryLabel="Channel" ariaLabel="Click rate by channel" />` : html`<${NoChart} />`) : null)}
      ${!active.length ? html`<${Empty} title="No sends in this range yet." />` : null}
      ${active.length ? html`<${Table} id="analytics-channel-table" caption="Channel comparison" columns=${cols} rows=${active}
          rowKey=${function (r) { return r.ch; }} sortKey="roas" sortDir="desc" />` : null}
      <${VariantBoard} f=${f} />
    <//>`;
  }

  function VariantBoard(p) {
    var React = R(), H = hooks(), f = p.f;
    var campaigns = H.useSelect(selCampaigns);
    var options = React.useMemo(function () {
      if (!campaigns) return EMPTY;
      return campaigns.order.filter(function (id) { var c = campaigns.byId[id]; return c && c.status !== 'draft'; });
    }, [campaigns]);
    var pick = f.campaignIds && f.campaignIds.length === 1 ? f.campaignIds[0] : null;
    var lc = React.useState(null), localCid = lc[0], setLocalCid = lc[1];
    var cid = pick || (localCid && options.indexOf(localCid) >= 0 ? localCid : null);
    if (!cid) { for (var i = 0; i < options.length; i++) { var c0 = campaigns.byId[options[i]]; if (c0.status === 'live') { cid = c0.id; break; } } }
    if (!cid && options.length) cid = options[0];
    var camp = cid && campaigns ? campaigns.byId[cid] : null;
    var owned = camp ? camp.channels.filter(function (c) { return CH().OWNED.indexOf(c) >= 0; }) : EMPTY;
    var vc = React.useState(null), vch = vc[0], setVch = vc[1];
    var ch = vch && owned.indexOf(vch) >= 0 ? vch : (owned[0] || null);
    var stats = H.useSelect(React.useCallback(function (w) { return cid && ch && has(sel(), 'variantStats') ? sel().variantStats(w, cid, ch) : EMPTY; }, [cid, ch])) || EMPTY;
    if (!camp) return null;
    var BC = chartOr('BarChart');
    var reward = stats[0] ? stats[0].reward : 'conversions';
    var leader = null;
    // Phase 6 M3: no "chance best". Each variant is read against the first one with a 95% range, and no winner is named below the sample a 10% change needs.
    var XP = MC.experiments, ro = null, cmpOf = {};
    if (XP && stats.length > 1) {
      var live = stats.filter(function (v) { return v.status === 'live'; }), mid = reward === 'clicks' ? 'click_rate' : 'conversion_rate', ctl0 = live[0];
      if (ctl0) {
        var counts = {}, nm = {}, split = {};
        live.forEach(function (v) { counts[v.id] = { sent: v.sends, deliv: v.sends, click: v.clicks, conv: v.conv, open: 0, unsub: 0 }; nm[v.id] = 'Variant ' + v.name; split[v.id] = 1 / live.length; });
        var base = ctl0.sends > 0 ? (reward === 'clicks' ? ctl0.clicks : ctl0.conv) / ctl0.sends : 0, pw = XP.power({ baseline: base, mde: 0.1, arms: live.length });
        ro = XP.readoutFrom({ control: ctl0.id, variants: live.map(function (v) { return v.id; }), split: split, primary: mid, guardrails: [], mde: 0.1, perArm: pw.ok ? pw.perArm : 0 }, counts, { names: nm });
        ro.compare.forEach(function (c) { cmpOf[c.id] = c; });
      }
    }
    var data = stats.map(function (v) {
      var val = reward === 'clicks' ? v.clickRate : v.convPerSend;
      return { key: v.id, label: v.name + (v.status !== 'live' ? ' (' + v.status + ')' : ''), value: val, ci: v.ci, color: 'chart-1' };
    });
    var cols = [
      { key: 'name', label: 'Variant', render: function (v) { return 'Variant ' + v.name; } },
      { key: 'author', label: 'Author', render: function (v) { return v.author && v.author.indexOf('agent:') === 0 ? html`<${Chip} agentId=${v.author.slice(6)} />` : 'You'; } },
      { key: 'share', label: 'Traffic share', align: 'right', sortValue: function (v) { return v.share; }, render: function (v) {
        return fin(v.prevShare) && Math.abs(v.prevShare - v.share) > 0.004 ? pct(v.prevShare, 0) + ARROW + pct(v.share, 0) : pct(v.share, 0); } },
      { key: 'sends', label: 'Sends', align: 'right', sortValue: function (v) { return v.sends; }, render: function (v) { return num(v.sends); } },
      { key: 'rate', label: reward === 'clicks' ? 'Clicks / send' : 'Conv. / send', align: 'right', sortValue: function (v) { return reward === 'clicks' ? v.clickRate : v.convPerSend; },
        render: function (v) { return pct(reward === 'clicks' ? v.clickRate : v.convPerSend, 2); } },
      { key: 'pBest', label: ro ? 'Against ' + ro.control.name.replace('Variant ', '') : 'Against first', align: 'right', sortValue: function (v) { return cmpOf[v.id] && fin(cmpOf[v.id].ahead) ? cmpOf[v.id].ahead : -1; },
        render: function (v) { var c = cmpOf[v.id]; return !ro ? DASH : (c ? (c.rel ? (c.ahead >= 0 ? '+' : '\u2212') + Math.abs(Math.round(c.ahead * 100)) + '% (' + Math.round(c.rel.lo * 100) + '% to ' + Math.round(c.rel.hi * 100) + '%)' : 'too few to compare') : 'the one to beat'); } }
    ];
    return html`<div className="an-variants">
      <div className="an-variants-head">
        <h3 className="an-subhead">Variants in ${camp.name}</h3>
        <div className="an-inline-controls">
          ${pick ? null : html`<label className="an-filter-label" htmlFor="analytics-variant-campaign">Campaign</label>
            <select id="analytics-variant-campaign" className="an-select" value=${cid} onChange=${function (e) { setLocalCid(e.target.value); }}>
              ${options.map(function (id) { return html`<option key=${id} value=${id}>${campaigns.byId[id].name}</option>`; })}
            </select>`}
          ${owned.length > 1 ? html`<${Seg} id="analytics-variant-channel" label="Variant channel" value=${ch}
              options=${owned.map(function (c) { return { value: c, label: chLabel(c) }; })} onChange=${setVch} />` : null}
        </div>
      </div>
      ${!owned.length ? html`<${Empty} title="This campaign runs on paid channels only." />`
        : !stats.length || !stats.some(function (v) { return v.sends > 0; }) ? html`<${Empty} title="No variant sends yet." body="Variant results appear once the campaign starts sending." />`
        : html`<div>
          ${ro ? html`<p className="an-headline" id="analytics-variant-headline">${ro.state === 'winner' || ro.state === 'no_difference' || ro.state === 'control_best' ? ro.headline : 'Not enough data yet to name a winner. ' + (ro.minN ? num(ro.minN) + ' of the ' + num(ro.perArm) + ' sends each variant needs for a 10% difference.' : '')}</p>` : null}
          ${BC ? html`<${BC} data=${data} orientation="h" format="pct" highlightKey=${ro && ro.winner ? ro.winner : null} valueLabel=${reward === 'clicks' ? 'Clicks per send' : 'Conversions per send'}
              categoryLabel="Variant" ariaLabel=${'Variant ' + reward + ' per send with 95% ranges'} />` : null}
          <${Table} id="analytics-variant-table" caption="Variant leaderboard" columns=${cols} rows=${stats} rowKey=${function (v) { return v.id; }} sortKey="name" sortDir="asc" />
        </div>`}
    </div>`;
  }

  /* ---------------- Attribution ---------------- */
  function sumObj(o) { var s = 0; Object.keys(o || {}).forEach(function (k) { if (fin(o[k])) s += o[k]; }); return s; }
  // Phase 6 M3: the five models side by side with the spread as the headline, and credited against caused (js/views/experiments.js).
  function AttributionSection(p) {
    var P = MC.views && MC.views.attributionPanel;
    return P ? html`<${P} f=${p.f} />` : html`<${AttributionLegacy} f=${p.f} />`;
  }
  function AttributionLegacy(p) {
    var React = R(), H = hooks(), f = p.f;
    var ms = React.useState('last'), model = ms[0], setModel = ms[1];
    var aLast = React.useMemo(function () { return { range: f.range, campaignIds: f.campaignIds, model: 'last' }; }, [f]);
    var aLin = React.useMemo(function () { return { range: f.range, campaignIds: f.campaignIds, model: 'linear' }; }, [f]);
    var last = H.useSelect(React.useCallback(function (w) { return has(sel(), 'attribution') ? sel().attribution(w, aLast) : null; }, [aLast]));
    var lin = H.useSelect(React.useCallback(function (w) { return has(sel(), 'attribution') ? sel().attribution(w, aLin) : null; }, [aLin]));
    var campaigns = H.useSelect(selCampaigns);
    var cur = model === 'linear' ? lin : last;
    var SB = chartOr('StackedBar');
    var total = cur ? sumObj(cur.byChannel) : 0;
    var chs = CH().ALL;
    var rows = [];
    if (cur && campaigns) {
      var keys = Object.keys(cur.byCampaign || {});
      var order = campaigns.all || campaigns.order;
      keys.sort(function (a, b) { var ia = order.indexOf(a), ib = order.indexOf(b); return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || (a < b ? -1 : 1); });
      keys.forEach(function (cid) {
        var bc = cur.byCampaign[cid], c = campaigns.byId[cid];
        if (sumObj(bc) <= 0) return;
        rows.push({ key: cid, label: c ? c.name : cid, parts: chs.map(function (ch) { return { key: ch, value: bc[ch] || 0 }; }) });
      });
    }
    var keysOut = chs.filter(function (ch) { return cur && cur.byChannel && cur.byChannel[ch] > 0; })
      .map(function (ch) { return { key: ch, label: chLabel(ch), color: chColor(ch) }; });
    rows.forEach(function (r) { r.parts = r.parts.filter(function (pt) { return keysOut.some(function (k) { return k.key === pt.key; }); }); });
    var tl = last ? sumObj(last.byChannel) : 0, tn = lin ? sumObj(lin.byChannel) : 0;
    var compare = chs.map(function (ch) {
      var a = tl > 0 && last ? (last.byChannel[ch] || 0) / tl : 0, b = tn > 0 && lin ? (lin.byChannel[ch] || 0) / tn : 0;
      return { ch: ch, label: chLabel(ch), lastShare: a, linShare: b, shift: b - a, lastRev: last ? last.byChannel[ch] || 0 : 0, linRev: lin ? lin.byChannel[ch] || 0 : 0 };
    }).filter(function (r) { return r.lastRev > 0 || r.linRev > 0; });
    var mover = null;
    compare.forEach(function (r) { if (!mover || Math.abs(r.shift) > Math.abs(mover.shift)) mover = r; });
    var cols = [
      { key: 'label', label: 'Channel', render: function (r) { return html`<span className="an-swatch-label"><span className="an-swatch" style=${{ background: 'var(--' + chColor(r.ch) + ')' }} aria-hidden="true"></span>${r.label}</span>`; } },
      { key: 'last', label: 'Last touch', align: 'right', sortValue: function (r) { return r.lastRev; }, render: function (r) { return moneyC(r.lastRev) + ' · ' + pct(r.lastShare, 0); } },
      { key: 'lin', label: 'Linear', align: 'right', sortValue: function (r) { return r.linRev; }, render: function (r) { return moneyC(r.linRev) + ' · ' + pct(r.linShare, 0); } },
      { key: 'shift', label: 'Share shift', align: 'right', sortValue: function (r) { return r.shift; }, render: function (r) { return (r.shift >= 0 ? '+' : '-') + (Math.abs(r.shift) * 100).toFixed(1) + ' pp'; } }
    ];
    var opts = [{ value: 'last', label: 'Last touch' }, { value: 'linear', label: 'Linear' }];
    return html`<${Card} id="analytics-attribution" title="Attribution" sub=${'Revenue credited to campaign touches within 7 days, ' + rangeLabel(f.range) + '.'}
        actions=${html`<${Seg} id="analytics-attr-model" label="Attribution model" value=${model} options=${opts} onChange=${setModel} />`}>
      ${total > 0 ? html`<p className="an-headline"><strong className="num">${moneyC(total)}</strong> attributed under ${model === 'linear' ? 'linear' : 'last-touch'} credit.
          ${mover && Math.abs(mover.shift) >= 0.005 ? html` Switching models moves ${mover.label} by <span className="num">${(mover.shift >= 0 ? '+' : '-') + (Math.abs(mover.shift) * 100).toFixed(1)} pp</span> of the credit.` : null}</p>` : null}
      ${rows.length ? (SB ? html`<${SB} rows=${rows} keys=${keysOut} format="moneyCompact" rowLabel="Campaign"
          ariaLabel=${'Attributed revenue by channel per campaign, ' + (model === 'linear' ? 'linear' : 'last touch')} />` : html`<${NoChart} />`)
        : html`<${Empty} title="No attributed revenue in this range yet." body="Revenue is credited when a customer buys within 7 days of a campaign touch." />`}
      ${compare.length ? html`<${Table} id="analytics-attr-table" caption="Last touch vs linear by channel" columns=${cols} rows=${compare}
          rowKey=${function (r) { return r.ch; }} sortKey="last" sortDir="desc" />` : null}
    <//>`;
  }

  /* ---------------- Return by audience ---------------- */
  function AudienceSection() {
    var React = R(), H = hooks();
    var rows = H.useSelect(React.useCallback(function (w) { return has(sel(), 'segmentRows') ? sel().segmentRows(w) : EMPTY; }, [])) || EMPTY;
    var campaigns = H.useSelect(selCampaigns);
    var BC = chartOr('BarChart');
    var ranked = rows.filter(function (r) { return fin(r.roas); }).slice().sort(function (a, b) { return (b.roas - a.roas) || (a.id < b.id ? -1 : 1); });
    var avg = 0;
    ranked.forEach(function (r) { avg += r.roas; });
    avg = ranked.length ? avg / ranked.length : 0;
    var top = ranked[0];
    var cols = [
      { key: 'name', label: 'Audience', render: function (r) { return html`<span>${r.name}${r.author && r.author.indexOf('agent:') === 0 ? html` <${Chip} agentId=${r.author.slice(6)} />` : null}</span>`; } },
      { key: 'count', label: 'People', align: 'right', sortValue: function (r) { return r.count; }, render: function (r) { return num(r.count); } },
      { key: 'prop', label: 'Avg propensity', align: 'right', sortValue: function (r) { return r.meanProp; }, render: function (r) { return pct(r.meanProp, 1); } },
      { key: 'ltv', label: 'Predicted LTV', align: 'right', sortValue: function (r) { return r.meanLtv; }, render: function (r) { return money(r.meanLtv); } },
      { key: 'roas', label: 'Return', align: 'right', sortValue: function (r) { return r.roas; }, render: function (r) { return ratio(r.roas); } },
      { key: 'used', label: 'Used in', render: function (r) {
        var names = (r.usedIn || EMPTY).map(function (id) { var c = campaigns && campaigns.byId[id]; return c ? c.name : id; });
        return names.length ? names.join(', ') : html`<span className="an-muted">Not in a campaign</span>`;
      } }
    ];
    return html`<${Card} id="analytics-audiences" title="Return by audience"
        sub="Lifetime revenue per dollar for campaigns aimed at each segment, with predicted value per person.">
      ${top ? html`<p className="an-headline">${top.name} returns <strong className="num">${ratio(top.roas)}</strong>${ranked.length > 1 && avg > 0 ? ', ' : '.'}${ranked.length > 1 && avg > 0 ? html`<span className="num">${ratio(top.roas / avg)}</span> the average targeted audience.` : null}</p>` : null}
      ${ranked.length ? (BC ? html`<${BC} data=${ranked.slice(0, 8).map(function (r) { return { key: r.id, label: r.name, value: r.roas, color: 'chart-2' }; })}
          orientation="h" format="ratio" highlightKey=${top ? top.id : null} valueLabel="Return on spend" categoryLabel="Audience"
          ariaLabel="Return on spend by targeted audience" />` : html`<${NoChart} />`)
        : html`<${Empty} title="No audience has campaign spend yet." />`}
      ${rows.length ? html`<${Table} id="analytics-audience-table" caption="Audiences ranked by return" columns=${cols} rows=${rows}
          rowKey=${function (r) { return r.id; }} sortKey="roas" sortDir="desc" />` : null}
    <//>`;
  }

  /* ---------------- Anomalies ---------------- */
  function parseAnomalyKey(key) {
    var parts = String(key || '').split('|');
    var d = Number(parts[3]);
    return { cid: parts[1] && parts[1] !== 'all' && parts[1] !== 'tot' ? parts[1] : null, metric: parts[2] || 'revenue', day: fin(d) ? d : null };
  }
  function AnomalyRow(p) {
    var React = R(), H = hooks(), ins = p.ins;
    var k = parseAnomalyKey(ins.key);
    var args = React.useMemo(function () {
      if (k.day == null) return null;
      var a = { metric: k.metric, fromDay: k.day - 13, toDay: k.day };
      if (k.cid) a.campaignIds = [k.cid];
      return a;
    }, [ins.key]);
    var series = H.useSelect(React.useCallback(function (w) { return args && has(sel(), 'series') ? sel().series(w, args) : EMPTY; }, [args])) || EMPTY;
    var es = React.useState(null), err = es[0], setErr = es[1];
    var SP = chartOr('Sparkline');
    var vals = series.map(function (q) { return q.value; });
    var hi = -1;
    series.forEach(function (q, i) { if (q.day === k.day) hi = i; });
    function dismiss() { var r = dispatch({ type: 'insight/dismiss', payload: { id: ins.id } }); if (!r.ok) setErr(r.error || 'Could not dismiss.'); }
    function expected() { var r = dispatch({ type: 'insight/expected', payload: { id: ins.id } }); if (!r.ok) setErr(r.error || 'Could not mark as expected.'); }
    return html`<li className=${'an-anomaly an-sev-' + (ins.expectedBy ? 'info' : (ins.severity || 'warn'))}>
      <div className="an-anomaly-text">
        <span className="an-anomaly-title">${ins.title || ins.body}</span>
        ${ins.title && ins.body ? html`<span className="an-muted">${ins.body}</span>` : null}
        ${ins.expectedBy ? html`<span className="an-muted">Likely expected: ${ins.expectedBy} on this day.</span>` : null}
        <span className="an-meta num">${stamp(ins.tick)}</span>
        ${err ? html`<span className="an-error">${err}</span>` : null}
      </div>
      <div className="an-anomaly-spark">${SP && vals.length > 1 ? html`<${SP} values=${vals} width=${120} height=${32} highlightIndex=${hi >= 0 ? hi : undefined}
          ariaLabel=${metricLabel(k.metric) + ' for 14 days to ' + (k.day != null ? dayShort(k.day) : '') + ', flagged day highlighted'} />` : null}</div>
      <span className="an-actions"><${Btn} kind="ghost" onClick=${expected}>Expected<//><${Btn} kind="ghost" onClick=${dismiss}>Dismiss<//></span>
    </li>`;
  }
  function AnomaliesSection(p) {
    var React = R(), H = hooks(), f = p.f, ids = f.campaignIds || EMPTY;
    var all = H.useSelect(React.useCallback(function (w) { return has(sel(), 'insights') ? sel().insights(w, { kinds: ['anomaly'] }) : EMPTY; }, [])) || EMPTY;
    var list = React.useMemo(function () {
      if (!ids.length) return all;
      return all.filter(function (x) { return x.entity && ids.indexOf(x.entity.id) >= 0; });
    }, [all, ids]);
    var fz = React.useState(false), focused = fz[0], setFocused = fz[1];
    var frozen = typeof H.useFrozen === 'function' ? H.useFrozen(list, { key: 'id', freeze: focused }) : { items: list, pending: 0, reveal: function () {} };
    var items = frozen.items || list;
    var pending = typeof frozen.pending === 'number' ? frozen.pending : (frozen.pending && frozen.pending.length) || 0;
    var NP = kit('NewItemsPill');
    return html`<${Card} id="analytics-anomalies" title="Anomalies" sub="Days that broke from the expected pattern, flagged by Insight Analyst.">
      ${pending > 0 ? (NP ? html`<${NP} count=${pending} onClick=${frozen.reveal} />`
        : html`<button type="button" className="an-newpill" onClick=${frozen.reveal}>${pending + ' new'}</button>`) : null}
      ${items.length ? html`<ul className="an-anomalies" onFocus=${function () { setFocused(true); }}
          onBlur=${function (e) { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false); }}>
          ${items.slice(0, 12).map(function (ins) { return html`<${AnomalyRow} key=${ins.id} ins=${ins} />`; })}
        </ul>` : html`<${Empty} title="Nothing unusual so far." body="Insight Analyst checks complete days every 6 hours and flags moves of 3 standard deviations or more." />`}
    <//>`;
  }

  /* ---------------- What-if budget data (memoized per campaign, recomputed daily) ---------------- */
  var wiCache = {};
  function whatIfData(w, cid) {
    var c = w && w.campaigns && w.campaigns.byId[cid];
    if (!c) return null;
    var t = Math.floor(w.meta.tick / 24), days = w.metrics.days;
    var deps = [c, t, days.length, w];
    var e = wiCache[cid];
    if (e && sameItems(e.deps, deps)) return e.value;
    var F = MC.F || { REV: 5, COST: 6 }, D0 = (MC.time && MC.time.DAY0) || -60;
    var lastDay = Math.floor((c.endTick - 1) / 24);
    var daysLeft = (c.status === 'live' || c.status === 'paused') ? Math.max(0, lastDay - Math.max(t, Math.floor(c.startTick / 24)) + 1) : 0;
    var channels = c.channels.map(function (ch) {
      var spentBefore = 0, pts = [];
      for (var i = 0; i < days.length; i++) {
        var d = days[i].day != null ? days[i].day : D0 + i;
        var cd = days[i].c && days[i].c[cid], fx = cd && cd.ch && cd.ch[ch];
        if (!fx || d >= t) continue;
        spentBefore += fx[F.COST];
        if (d >= t - 21 && fx[F.COST] > 0) pts.push({ spend: fx[F.COST], revenue: fx[F.REV] });
      }
      var budget = (c.budget && c.budget.byChannel && c.budget.byChannel[ch]) || 0;
      var cur = null;
      if (has(MC.sim, 'dailyBudget')) { try { cur = MC.sim.dailyBudget(w, cid, ch, t); } catch (er) { cur = null; } }
      if (!fin(cur)) cur = daysLeft > 0 ? Math.max(0, budget - spentBefore) / daysLeft : 0;
      var curve = pts.length ? fitCurve(pts) : null;
      return { ch: ch, budget: budget, spentBefore: spentBefore, current: cur, curve: curve, n: pts.length };
    });
    var value = { cid: cid, name: c.name, status: c.status, daysLeft: daysLeft, budgetByCh: c.budget ? c.budget.byChannel : {}, channels: channels };
    wiCache[cid] = { deps: deps, value: value };
    return value;
  }
  function sliderMax(ch) {
    var m = Math.max(ch.current * 3, ch.curve ? ch.curve.B * 3 : 0, 20);
    var p10 = Math.pow(10, Math.floor(Math.log(m) / Math.LN10));
    return Math.ceil(m / p10) * p10;
  }
  function sliderStep(max) { return max >= 2000 ? 10 : (max >= 200 ? 1 : 0.5); }

  /* ---------------- What-if budget ---------------- */
  function simulate(data, plan) {
    var out = { nowRev: 0, newRev: 0, nowSpend: 0, newSpend: 0, v: 0, fitted: 0, unfitted: [] };
    var L = data.daysLeft;
    data.channels.forEach(function (c) {
      var s = plan[c.ch];
      if (!c.curve) { out.unfitted.push(c.ch); return; }
      out.fitted++;
      out.nowRev += response(c.curve, c.current) * L;
      out.newRev += response(c.curve, s) * L;
      out.nowSpend += c.current * L;
      out.newSpend += s * L;
      out.v += (c.curve.sd || 0) * (c.curve.sd || 0) * L;
    });
    var sd = Math.sqrt(out.v);
    out.lo = Math.max(0, out.newRev - Z80 * sd);
    out.hi = out.newRev + Z80 * sd;
    return out;
  }
  // Phase 4b lane G (D5): the budget simulator moved into MC.ui.WhatIf (js/views/whatif.js, mode "spend"); Results keeps the card and the link.
  function WhatIf(p) {
    var f = p.f, W = MC.ui && MC.ui.WhatIf;
    var pref = f.campaignIds && f.campaignIds.length === 1 ? f.campaignIds[0] : null;
    return html`<${Card} id="analytics-whatif" title="What-if budget" className="an-span-12"
        sub="Move daily spend between channels and see predicted revenue on each channel's fitted response curve. Nothing changes until you apply it.">
      ${W ? html`<${W} mode="spend" campaignId=${pref} />` : html`<${Empty} title="The what-if tool is still loading." />`}
    <//>`;
  }

  /* ---------------- Insights (narratives) ---------------- */
  var MONTH_ARGS = { metric: 'revenue', month: true };
  var ANALYST_KINDS = { kinds: ['goal-risk', 'roi', 'pacing'] };
  function goEvidence(patch, target) {
    var sec = SECTION_OF[target];
    patch = Object.assign({}, patch || {}, sec ? { section: sec } : {});
    if (MC.uiStore && MC.uiStore.setFocus) MC.uiStore.setFocus('analytics', patch);
    var id = (target || 'analytics-performance') + '-title';
    setTimeout(function () {
      var el = document.getElementById(id);
      if (el) { try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); } if (el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }
    }, 0);
  }
  function Narratives(p) {
    var React = R(), H = hooks(), f = p.f;
    var month = H.useSelect(React.useCallback(function (w) { return has(sel(), 'forecast') ? sel().forecast(w, MONTH_ARGS) : null; }, []));
    var gf = H.useSelect(React.useCallback(function (w) { return has(sel(), 'goalFor') ? sel().goalFor(w) : null; }, []));
    var pacing = H.useSelect(React.useCallback(function (w) {
      if (!has(sel(), 'campaignPacing')) return EMPTY;
      return w.campaigns.order.filter(function (id) { return w.campaigns.byId[id].status === 'live'; })
        .map(function (id) { return { id: id, name: w.campaigns.byId[id].name, pc: sel().campaignPacing(w, id) }; });
    }, []), sameItemsDeep) || EMPTY;
    var mo = React.useState(false), showMore = mo[0], setShowMore = mo[1];
    var chArgs = React.useMemo(function () { return { range: f.range, campaignIds: f.campaignIds }; }, [f]);
    var chans = H.useSelect(React.useCallback(function (w) { return has(sel(), 'channelCompare') ? sel().channelCompare(w, chArgs) : EMPTY; }, [chArgs])) || EMPTY;
    var trendArgs = React.useMemo(function () { return { metric: f.metric, range: 15, campaignIds: f.campaignIds, channel: f.channel }; }, [f]);
    var trend = H.useSelect(React.useCallback(function (w) { return has(sel(), 'series') ? sel().series(w, trendArgs) : EMPTY; }, [trendArgs])) || EMPTY;
    var imp = H.useSelect(React.useCallback(function (w) { return has(sel(), 'agentImpact') ? sel().agentImpact(w) : null; }, []));
    var segs = H.useSelect(React.useCallback(function (w) { return has(sel(), 'segmentRows') ? sel().segmentRows(w) : EMPTY; }, [])) || EMPTY;
    var analyst = H.useSelect(React.useCallback(function (w) { return has(sel(), 'insights') ? sel().insights(w, ANALYST_KINDS) : EMPTY; }, [])) || EMPTY;
    var cards = [];

    if (gf && fin(gf.target)) {
      var pr = month && month.cumulative ? month.cumulative.projected : null, mname = gf.label.split(' ')[0];
      if (gf.status === 'early' || !pr) {
        cards.push({ id: 'n-month', tone: 'neutral', label: 'Forecast',
          text: mname + ' is too early to call: ' + moneyC(gf.actual) + ' so far against a ' + moneyC(gf.target) + ' goal, with ' + moneyC(gf.expectedByNow) + ' expected by now. A forecast shows after a week of results.',
          evidence: { label: 'Show revenue trend', patch: { metric: 'revenue', campaignIds: [], channel: 'all' } } });
      } else {
        var diff = pr.mean - gf.target, gap = diff / gf.target;
        var vsGoal = Math.abs(gap) < 0.005 ? 'right on the ' + moneyC(gf.target) + ' goal'
          : moneyC(Math.abs(diff)) + (diff >= 0 ? ' above' : ' below') + ' the ' + moneyC(gf.target) + ' goal (' + pct(Math.abs(gap), 1) + ')';
        cards.push({ id: 'n-month', tone: gf.status === 'behind' ? 'warn' : (gf.status === 'ahead' ? 'good' : 'neutral'), label: 'Forecast',
          text: mname + ' revenue is forecast at ' + moneyC(pr.mean) + ' (likely ' + moneyC(pr.lo80) + EN + moneyC(pr.hi80) + '), ' + vsGoal +
            (fin(gf.p) ? '. Chance of finishing at or above the goal: ' + pct(gf.p, 0) + '.' : '.'),
          evidence: { label: 'Show revenue trend', patch: { metric: 'revenue', campaignIds: [], channel: 'all' } } });
      }
    }
    var lagging = pacing.filter(function (x) { return x.pc && x.pc.status === 'behind'; })
      .sort(function (x, y) { return (x.pc.actual / (x.pc.expectedByNow || 1)) - (y.pc.actual / (y.pc.expectedByNow || 1)); })[0];
    if (lagging) {
      var pc = lagging.pc;
      cards.push({ id: 'n-pacing', tone: 'warn', label: 'Campaign pacing',
        text: lagging.name + ' is at ' + pct(pc.actual / pc.expectedByNow, 0) + ' of where it should be by now.' + (pc.recoverNote ? ' ' + pc.recoverNote : ''),
        evidence: { label: 'Show campaign', patch: { campaignIds: [lagging.id] } } });
    }
    var complete = trend.filter(function (q) { return !q.partial; });
    if (complete.length >= 14) {
      var a = aggregate(complete.slice(-7).map(function (q) { return q.value; }), f.metric);
      var b = aggregate(complete.slice(-14, -7).map(function (q) { return q.value; }), f.metric);
      if (fin(a) && fin(b) && b > 0) {
        var r = a / b - 1;
        cards.push({ id: 'n-trend', tone: Math.abs(r) < 0.03 ? 'neutral' : (r > 0 ? 'good' : 'warn'), label: 'Last 7 days',
          text: metricLabel(f.metric) + (Math.abs(r) < 0.03 ? ' held steady at ' : (r > 0 ? ' rose ' + pct(r, 0) + ' to ' : ' fell ' + pct(-r, 0) + ' to ')) +
            metricFmt(f.metric)(a) + (isRatio(f.metric) ? ' on average' : '') + ' over the last 7 complete days, vs ' + metricFmt(f.metric)(b) + ' the week before.',
          evidence: { label: 'Show in chart', patch: {} } });
      }
    }
    var spendCh = MC.metrics.rankChannels(chans).ranked;
    if (spendCh.length >= 2) {
      var hi = spendCh[0], lo = spendCh[spendCh.length - 1];
      cards.push({ id: 'n-channel', tone: 'neutral', label: 'Channels',
        text: (hi.label || chLabel(hi.ch)) + ' returned ' + ratio(hi.roas) + ' on ' + moneyC(hi.cost) + ' of spend ' + rangeLabel(f.range) + ', vs ' + ratio(lo.roas) + ' on ' + (lo.label || chLabel(lo.ch)) + '. Try the what-if planner before moving budget.',
        evidence: { label: 'Compare channels', patch: {}, target: 'analytics-channels' } });
    }
    var rs = segs.filter(function (s) { return fin(s.roas); }).slice().sort(function (x, y) { return (y.roas - x.roas) || (x.id < y.id ? -1 : 1); });
    if (rs.length >= 2) {
      var avg = 0; rs.forEach(function (s) { avg += s.roas; }); avg /= rs.length;
      cards.push({ id: 'n-segment', tone: 'neutral', label: 'Audiences',
        text: rs[0].name + ' returns ' + ratio(rs[0].roas) + ' across its campaigns, ' + ratio(rs[0].roas / avg) + ' the average targeted audience' +
          (fin(rs[0].meanLtv) ? ', with ' + money(rs[0].meanLtv) + ' predicted 12-month value per person.' : '.'),
        evidence: { label: 'Rank audiences', patch: {}, target: 'analytics-audiences' } });
    }
    if (imp && imp.rows && imp.rows.length) {
      var meas = imp.rows.filter(function (x) { return x.status === 'measuring'; }).length;
      cards.push({ id: 'n-agents', tone: 'agent', label: 'Agents',
        text: 'Agents have applied ' + imp.rows.length + ' change' + (imp.rows.length === 1 ? '' : 's') + ': ' + (imp.totals.realized ? moneySigned(imp.totals.realized) + ' realized against the control group so far, ' : 'still measuring against the control group, ') +
          moneySigned(imp.totals.expected) + ' expected' + (meas && imp.totals.realized ? ', with ' + meas + ' still measuring.' : '.'),
        evidence: { label: 'See agent impact', patch: {}, target: 'analytics-agent-impact' } });
    }
    // Pacing comes from campaignPacing above, so Analyst pacing narratives are not repeated with a second calculation.
    analyst.filter(function (ins) { return ins.kind !== 'pacing' || !has(sel(), 'campaignPacing'); }).slice(0, 4).forEach(function (ins) {
      var cid = ins.entity && ins.entity.kind === 'campaign' ? ins.entity.id : null;
      cards.push({ id: ins.id, tone: ins.severity === 'crit' ? 'crit' : (ins.severity === 'warn' ? 'warn' : 'agent'), label: 'Insight Analyst', agentId: 'analyst',
        text: ins.title ? ins.title.replace(/[.!?]*$/, '.') + (ins.body ? ' ' + ins.body : '') : ins.body, insightId: ins.id,
        evidence: cid ? { label: 'Show campaign', patch: { campaignIds: [cid] } } : null });
    });

    function dismiss(id) { dispatch({ type: 'insight/dismiss', payload: { id: id } }); }
    var RANK = { crit: 0, warn: 1 };
    cards = cards.map(function (c, i) { return { c: c, i: i }; })
      .sort(function (x, y) { return ((RANK[x.c.tone] !== undefined ? RANK[x.c.tone] : 2) - (RANK[y.c.tone] !== undefined ? RANK[y.c.tone] : 2)) || (x.i - y.i); })
      .map(function (x) { return x.c; });
    function item(c) {
      return html`<li key=${c.id} className=${'an-insight an-tone-' + c.tone}>
        <span className="an-insight-label">${c.agentId ? html`<${Chip} agentId=${c.agentId} />` : c.label}</span>
        <p className="an-insight-text num">${c.text}</p>
        <span className="an-actions">
          ${c.evidence ? html`<button type="button" className="an-link" onClick=${function () { goEvidence(c.evidence.patch, c.evidence.target); }}>${c.evidence.label}</button>` : null}
          ${c.insightId ? html`<button type="button" className="an-link" onClick=${function () { dismiss(c.insightId); }}>Dismiss</button>` : null}
        </span>
      </li>`;
    }
    var top = cards.slice(0, 3), rest = cards.slice(3);
    return html`<${Card} id="analytics-insights" title="Insights" sub="What changed in your numbers, in plain words.">
      ${cards.length ? html`<ul className="an-insights">${top.map(item)}</ul>` : html`<${Empty} title="Insights appear as data comes in." body="The first readouts need a week of complete days." />`}
      ${rest.length ? html`<div className="an-more-insights">
        <button type="button" className="an-link" aria-expanded=${showMore ? 'true' : 'false'} aria-controls="analytics-more-insights"
          onClick=${function () { setShowMore(!showMore); }}>${showMore ? 'Show fewer' : 'More (' + rest.length + ')'}</button>
        ${showMore ? html`<ul id="analytics-more-insights" className="an-insights">${rest.map(item)}</ul>` : null}
      </div>` : null}
    <//>`;
  }

  /* ---------------- the view ---------------- */
  // §11.4: the view opens on the performance overview and insights; deeper analysis sits behind tabs.
  var SECTIONS = [
    { id: 'channels', label: 'Channels' },
    { id: 'content', label: 'Content' },
    { id: 'lift', label: 'Lift vs holdout' },
    { id: 'impact', label: 'Agent impact' },
    { id: 'anomalies', label: 'Anomalies' },
    { id: 'attribution', label: 'Attribution' },
    { id: 'audiences', label: 'Audiences' },
    { id: 'whatif', label: 'What-if budget' }
  ];
  var SECTION_OF = { 'analytics-content-detail': 'content', 'analytics-channel-detail': 'channels', 'analytics-funnel': 'channels', 'analytics-agent-impact': 'impact', 'analytics-lift': 'lift',
    'analytics-anomalies': 'anomalies', 'analytics-attribution': 'attribution', 'analytics-audiences': 'audiences', 'analytics-whatif': 'whatif' };
  function sectionBody(id, f) {
    if (id === 'content') return html`<${ContentSection} f=${f} />`;
    if (id === 'lift') return html`<${LiftSection} f=${f} />`;
    if (id === 'impact') return html`<${AgentImpact} f=${f} />`;
    if (id === 'anomalies') return html`<${AnomaliesSection} f=${f} />`;
    if (id === 'attribution') return html`<${AttributionSection} f=${f} />`;
    if (id === 'audiences') return html`<${AudienceSection} />`;
    if (id === 'whatif') return html`<${WhatIf} f=${f} />`;
    return html`<div className="an-grid an-grid-inner">
      <div className="an-cell an-span-7"><${ChannelsSection} f=${f} /></div>
      <div className="an-cell an-span-5"><${FunnelSection} f=${f} /></div>
    </div>`;
  }
  function MoreAnalysis(p) {
    var Tabs = MC.ui && typeof MC.ui.Tabs === 'function' ? MC.ui.Tabs : null;
    var cur = SECTIONS.some(function (x) { return x.id === p.section; }) ? p.section : 'channels';
    function pick(id) { if (MC.uiStore && MC.uiStore.setFocus) MC.uiStore.setFocus('analytics', { section: id }); }
    var Details = kit('Details');
    var inner = html`<section className="an-more" aria-label="Advanced analysis">
      ${Tabs ? html`<${Tabs} id="analytics-sections" label="Advanced analysis" tabs=${SECTIONS} value=${cur} onChange=${pick} panelId="analytics-section-panel" />`
        : html`<div className="an-more-tabs" role="group" aria-label="Advanced analysis">${SECTIONS.map(function (x) {
            return html`<button key=${x.id} type="button" className=${'an-link' + (x.id === cur ? ' is-on' : '')} aria-pressed=${x.id === cur ? 'true' : 'false'}
              onClick=${function () { pick(x.id); }}>${x.label}</button>`;
          })}</div>`}
      <div id="analytics-section-panel" role="tabpanel" aria-labelledby=${'analytics-sections-' + cur} className="an-more-panel">${sectionBody(cur, p.f)}</div>
    </section>`;
    return Details ? html`<${Details} id="analytics-advanced" className="an-advanced" summary="Advanced analysis: channel tables, variants, holdout lift, agent impact, attribution, audiences, what-if budget" open=${p.forceOpen ? true : null}>${inner}<//>` : inner;
  }
  var DEFAULT_FOCUS = { range: 30, campaignIds: [], channel: 'all', metric: 'revenue', showAgents: true };
  function selFocus(s) { return s && s.focus ? s.focus.analytics : undefined; }
  function selReady(w) { return !!(w && w.meta); }
  function AsOf() {
    var tick = hooks().useSelect(selTick);
    var f = tm('dateLabel'), tl = tm('timeLabel');
    var when = fin(tick) && f && tl ? f(tick) + ', ' + tl(tick) : stamp(tick);
    var w = MC.store && MC.store.getState ? MC.store.getState() : null, tenant = (w && w.meta && w.meta.tenant) || 'Your workspace';
    return html`<p className="an-asof">${tenant}${MID}<span className="num">through ${when}</span></p>`;
  }
  function AnalyticsView() {
    var React = R(), H = hooks();
    var ready = H.useSelect(selReady);
    var raw = H.useUi(selFocus) || DEFAULT_FOCUS;
    var campaigns = H.useSelect(selCampaigns);
    var focus = React.useMemo(function () {
      var r = raw.range === 'all' ? 'all' : ([14, 30, 60].indexOf(Number(raw.range)) >= 0 ? Number(raw.range) : 30);
      var ids = (raw.campaignIds || EMPTY).filter(function (id) { return campaigns && campaigns.byId[id]; });
      var metric = raw.metric && (METRICS.some(function (m) { return m.value === raw.metric; }) || EXTRA_METRICS[raw.metric]) ? raw.metric : 'revenue';
      var ch = raw.channel && (raw.channel === 'all' || CH().ALL.indexOf(raw.channel) >= 0) ? raw.channel : 'all';
      return { range: r, campaignIds: ids, channel: ch, metric: metric, showAgents: raw.showAgents !== false, section: raw.section || 'channels', sectionPicked: !!raw.section };
    }, [raw, campaigns]);
    var idsKey = focus.campaignIds.join(',');
    var f = React.useMemo(function () {
      return { metric: focus.metric, range: focus.range, campaignIds: focus.campaignIds, channel: focus.channel };
    }, [focus.metric, focus.range, idsKey, focus.channel]);
    var list = React.useMemo(function () {
      if (!campaigns) return EMPTY;
      return campaigns.order.map(function (id) { return campaigns.byId[id]; })
        .filter(function (c) { return c && c.status !== 'draft'; })
        .map(function (c) { return { id: c.id, name: c.name, status: c.status }; });
    }, [campaigns]);
    if (!ready) {
      return html`<section className="v-analytics"><h1 id="page-title" tabIndex="-1" className="an-h1">Results</h1>
        <p className="an-muted">Loading${ELL}</p></section>`;
    }
    // Phase 6 lane M2: Results has five tabs. Overview is the page as it was; Reports and Dashboards are js/views/reports.js;
    // Experiments (lane M3) and Explore (lane M4) mount MC.views.experiments / MC.views.explore when those exist.
    var tab = TAB_IDS.indexOf(raw.tab) >= 0 ? raw.tab : 'overview';
    var overview = html`<div id="analytics-overview" className="an-overview">
      <${AnswerHead} f=${f} />
      ${/* Lane R: the one change this week's data supports */ MC.ui.WeeklyChange ? html`<${MC.ui.WeeklyChange} />` : null}
      <${FilterBar} focus=${focus} campaigns=${list} />
      <div className="an-grid">
        <div className="an-cell an-span-12"><${Performance} f=${f} showAgents=${focus.showAgents} /></div>
        <div className="an-cell an-span-12"><${GoalsSection} /></div>
        <div className="an-cell an-span-6"><${ChannelsSummary} f=${f} /></div>
        <div className="an-cell an-span-6"><${AngleSummary} /></div>
        <div className="an-cell an-span-12"><${Narratives} f=${f} /></div>
      </div>
      <${MoreAnalysis} section=${focus.section} forceOpen=${focus.sectionPicked} f=${f} />
    </div>`;
    return html`<section className="v-analytics">
      <header className="an-pagehead">
        <h1 id="page-title" tabIndex="-1" className="an-h1">Results</h1>
        <${AsOf} />
        ${/* Lane R: ask the Analyst why a number moved, or what to change this week (the Reports tab has its own agent for building a report) */ tab !== 'reports' && MC.ui.PageAgent && MC.pageAgents ? html`<${MC.ui.PageAgent} id="analytics" route="analytics" part="chart" label="your results" roleId="analyst" entry="Ask about these results" intro=${MC.pageAgents.intro.analytics} />` : null}${MC.ui.PageMoment ? html`<${MC.ui.PageMoment} id="page-results" />` : null}
      </header>
      <${ResultsTabs} tab=${tab} />
      <div id="analytics-tab-panel" role="tabpanel" aria-labelledby=${'analytics-tabs-' + tab} className="an-tabpanel">
        ${tab === 'overview' ? overview : html`<${TabMount} tab=${tab} focus=${raw} />`}
      </div>
    </section>`;
  }
  // The five Results tabs. The tab and, for Reports, the report itself live in the URL (#analytics/<tab>) so a reload or a shared link restores them.
  // P8-A: Funnels, Cohorts and Alerts are tabs of their own (they were behind Explore); Experiments is a read-only summary and library
  // (tests are set up in Campaigns). 'explore' and 'why' stay valid addresses: "Why did this move?" is an action on the charts.
  var TAB_IDS = ['overview', 'reports', 'dashboards', 'funnels', 'cohorts', 'alerts', 'experiments', 'explore', 'why'];
  var TABS = [{ id: 'overview', label: 'Overview' }, { id: 'reports', label: 'Reports' }, { id: 'dashboards', label: 'Dashboards' }, { id: 'funnels', label: 'Funnels' }, { id: 'cohorts', label: 'Cohorts' }, { id: 'alerts', label: 'Alerts' }, { id: 'experiments', label: 'Experiments' }];
  function pickTab(id) {
    if (MC.uiStore && MC.uiStore.setFocus) MC.uiStore.setFocus('analytics', { tab: id });
    try { window.history.replaceState(null, '', '#results' + (id === 'overview' ? '' : '/' + id)); } catch (e) { /* no history */ }
  }
  function ResultsTabs(p) {
    var Tabs = kit('Tabs');
    return Tabs ? html`<${Tabs} id="analytics-tabs" className="an-tabs" label="Results sections" tabs=${TABS} value=${p.tab} onChange=${pickTab} panelId="analytics-tab-panel" />`
      : html`<div className="an-tabs" role="group" aria-label="Results sections">${TABS.map(function (x) { return html`<button key=${x.id} type="button" className=${'an-link' + (x.id === p.tab ? ' is-on' : '')} onClick=${function () { pickTab(x.id); }}>${x.label}</button>`; })}</div>`;
  }
  var TAB_VIEW = { reports: 'reports', dashboards: 'dashboards', experiments: 'experiments' };
  var EXPLORE_ONLY = { funnels: 'funnel', cohorts: 'cohorts', alerts: 'alerts', why: 'why', explore: 'funnel' };
  var TAB_WORDS = { experiments: 'Experiments are not available in this build yet.', funnels: 'Funnels are not available in this build yet.', cohorts: 'Cohorts are not available in this build yet.', alerts: 'Alerts are not available in this build yet.' };
  /* P8-G (RES-3): one range for the page. Overview has it in its filter row; Funnels and Alerts read the same value (focus.analytics.range, kept in the address). */
  function SharedRange() {
    var Seg = kit('Segmented'), r = MC.hooks.useUi(function (s) { return (s.focus.analytics || {}).range; });
    if (!Seg) return null;
    return html`<div className="an-filter an-shared-range" id="analytics-shared-range"><span className="an-filter-label">Range</span>
      <${Seg} id="analytics-range-shared" label="Date range" value=${String(r === 'all' ? 'all' : (Number(r) || 30))} options=${RANGES} onChange=${function (v) { MC.uiStore.setFocus('analytics', { range: rangeValue(v) }); }} /></div>`;
  }
  function TabMount(p) {
    var ex = EXPLORE_ONLY[p.tab];
    if (ex) {
      var M = MC.explore && typeof MC.explore.Mount === 'function' ? MC.explore.Mount : null;   // Explore loads its own view (lane M4); it mounts just the panel for this tab
      if (!M) return html`<${Empty} title=${TAB_WORDS[p.tab] || 'This tab is loading.'} body="Use Overview in the meantime." />`;
      return html`<div>${p.tab === 'funnels' || p.tab === 'explore' ? html`<${SharedRange} />` : null}${p.tab === 'why' ? html`<p className="an-muted"><button type="button" className="an-link" id="an-why-back" onClick=${function () { pickTab('overview'); }}>Back to Overview</button></p>` : null}<${M} only=${ex} focus=${p.focus} /></div>`;
    }
    var View = MC.views && MC.views[TAB_VIEW[p.tab]];
    if (typeof View !== 'function') return html`<${Empty} title=${TAB_WORDS[p.tab] || 'This tab is loading.'} body="Use Overview in the meantime." />`;
    return html`<${View} focus=${p.focus} />`;
  }

  /* Pure helpers exposed for reuse and checks (no state, deterministic). */
  AnalyticsView.helpers = { fitCurve: fitCurve, response: response, marginal: marginal, optimizeSplit: optimizeSplit,
    ewmaFlags: ewmaFlags, simulate: simulate, whatIfData: whatIfData };
  MC.views.analytics = AnalyticsView;
})();
