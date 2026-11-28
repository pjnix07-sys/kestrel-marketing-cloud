/* Marketing Cloud - MC.savedViews: saved list views (Phase 6, lane M5, D12).
   Every list (Campaigns, Audiences, Content library, Approvals, Reports) can keep a view: a search, filters, a sort and the columns shown.
   A view is plain data {q, f:{field:value}, sort:{key,dir}|null, cols:[key]|null}; saving, renaming-by-saving and removing are the logged
   actions view/save and view/remove (js/core/catalog.js). The current view of a list is also written to the address (?lv=<list>:<json>),
   so a link restores it and a reload keeps it. "Export CSV" writes only the fields you pick; text cells that a spreadsheet would run as a
   formula are written as text. Works on the sample and on a real workspace: it only reads the rows the list already shows.
   Spec for a list: {list, fields:[{key, label, get(row), filter?:true|[[value,label]], num?:true}], columns?:[key], searchKeys?:[key]}. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var V = MC.savedViews = MC.savedViews || {};

  V.EMPTY = { q: '', f: {}, sort: null, cols: null };
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function clean(s) {
    var o = { q: '', f: {}, sort: null, cols: null };
    if (!isObj(s)) return o;
    if (typeof s.q === 'string') o.q = s.q.slice(0, 80);
    if (isObj(s.f)) Object.keys(s.f).sort().forEach(function (k) { if (typeof s.f[k] === 'string' && s.f[k] !== '') o.f[k] = s.f[k].slice(0, 60); });
    if (isObj(s.sort) && typeof s.sort.key === 'string') o.sort = { key: s.sort.key, dir: s.sort.dir === 'desc' ? 'desc' : 'asc' };
    if (Array.isArray(s.cols)) o.cols = s.cols.filter(function (k) { return typeof k === 'string'; }).slice(0, 40);
    return o;
  }
  V.clean = clean;
  V.isDefault = function (s) { s = clean(s); return !s.q && !Object.keys(s.f).length && !s.sort && !s.cols; };
  V.same = function (a, b) { return JSON.stringify(clean(a)) === JSON.stringify(clean(b)); };

  // The rows a view shows: text search over the search fields, then every filter, then the sort.
  V.apply = function (rows, spec, state) {
    var s = clean(state), fields = spec.fields || [], by = {}, q = s.q.trim().toLowerCase();
    fields.forEach(function (f) { by[f.key] = f; });
    var skeys = spec.searchKeys || fields.filter(function (f) { return !f.num; }).map(function (f) { return f.key; });
    var out = (rows || []).filter(function (r) {
      var ok = Object.keys(s.f).every(function (k) {
        var f = by[k]; if (!f) return true;
        var v = f.get(r);
        return Array.isArray(v) ? v.indexOf(s.f[k]) >= 0 : String(v) === s.f[k];
      });
      if (!ok) return false;
      if (!q) return true;
      return skeys.some(function (k) { var f = by[k], v = f ? f.get(r) : ''; return String(Array.isArray(v) ? v.join(' ') : v == null ? '' : v).toLowerCase().indexOf(q) >= 0; });
    });
    if (s.sort && by[s.sort.key]) {
      var f = by[s.sort.key], dir = s.sort.dir === 'desc' ? -1 : 1;
      out = out.map(function (r, i) { return { r: r, i: i, v: f.get(r) }; }).sort(function (a, b) {
        var an = a.v == null || a.v === '' || (typeof a.v === 'number' && !isFinite(a.v)), bn = b.v == null || b.v === '' || (typeof b.v === 'number' && !isFinite(b.v));
        if (an !== bn) return an ? 1 : -1;
        var c = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : (String(a.v).toLowerCase() < String(b.v).toLowerCase() ? -1 : String(a.v).toLowerCase() > String(b.v).toLowerCase() ? 1 : 0);
        return c !== 0 ? c * dir : a.i - b.i;
      }).map(function (x) { return x.r; });
    }
    return out;
  };

  // Distinct values of a filter field (with labels), in a stable order.
  V.options = function (rows, f) {
    if (Array.isArray(f.filter)) return f.filter;
    var seen = {}, out = [];
    (rows || []).forEach(function (r) {
      var v = f.get(r); (Array.isArray(v) ? v : [v]).forEach(function (x) { if (x !== null && x !== undefined && x !== '' && !seen[x]) { seen[x] = 1; out.push([String(x), String(x)]); } });
    });
    return out.sort(function (a, b) { return a[1] < b[1] ? -1 : 1; });
  };

  /* ---------------- CSV ---------------- */
  function cell(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return isFinite(v) ? String(Math.round(v * 10000) / 10000) : '';
    if (Array.isArray(v)) v = v.join('; ');
    var t = String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;      // a spreadsheet must not run it as a formula
    return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }
  V.csv = function (rows, spec, keys) {
    var fields = (spec.fields || []).filter(function (f) { return keys.indexOf(f.key) >= 0; });
    var lines = [fields.map(function (f) { return cell(f.label); }).join(',')];
    (rows || []).forEach(function (r) { lines.push(fields.map(function (f) { return cell(f.get(r)); }).join(',')); });
    return lines.join('\r\n') + '\r\n';
  };
  V.download = function (name, text) {
    try {
      var blob = new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
      setTimeout(function () { try { document.body.removeChild(a); URL.revokeObjectURL(a.href); } catch (e) { /* gone */ } }, 0);
      return true;
    } catch (e) { return false; }
  };

  /* ---------------- links: ?lv=<list>:<json> ---------------- */
  V.encode = function (list, state) { return list + ':' + encodeURIComponent(JSON.stringify(clean(state))); };
  V.decode = function (list, str) {
    try {
      var i = String(str || '').indexOf(':');
      if (i < 0 || str.slice(0, i) !== list) return null;
      return clean(JSON.parse(decodeURIComponent(str.slice(i + 1))));
    } catch (e) { return null; }
  };
  function params() { try { return new URLSearchParams(window.location.search || ''); } catch (e) { return null; } }
  V.fromAddress = function (list) { var p = params(); return p ? V.decode(list, p.get('lv')) : null; };
  V.link = function (list, state) {
    try {
      var u = new URL(window.location.href); u.searchParams.delete('lv');
      if (!V.isDefault(state)) u.searchParams.set('lv', V.encode(list, state));
      return u.toString();
    } catch (e) { return ''; }
  };
  V.toAddress = function (list, state) {
    try {
      var p = params(); if (!p) return;
      var cur = p.get('lv'), want = V.isDefault(state) ? null : V.encode(list, state);
      if (cur && cur.indexOf(list + ':') !== 0) return;       // another list's link: leave it
      if ((cur || null) === want) return;
      var u = new URL(window.location.href);
      if (want) u.searchParams.set('lv', want); else u.searchParams.delete('lv');
      window.history.replaceState(window.history.state, '', u.toString());
    } catch (e) { /* no history */ }
  };

  V.saved = function (w, list) {
    var s = w && w.savedViews;
    return s ? s.order.map(function (id) { return s.byId[id]; }).filter(function (v) { return v && v.list === list; }) : [];
  };

  /* ---------------- the bar ---------------- */
  function R() { return window.React; }
  function h() { return MC.html.apply(null, arguments); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } }

  // Own state for a list that has none: restored from the address once, kept in step with it after.
  V.useViewState = function (list, initial) {
    var React = R();
    var st = React.useState(function () { return clean(V.fromAddress(list) || initial || V.EMPTY); }), s = st[0], set = st[1];
    return [s, function (n) { set(clean(typeof n === 'function' ? n(s) : n)); }];
  };

  /* ViewsBar props: list, spec, rows (all rows, before the view), shown (rows after the view), state, onState(next), noFilters (the list has its own),
     label (what the rows are called). It renders the search and filters unless noFilters, then "Views and export" in Details. */
  V.Bar = function ViewsBar(p) {
    var React = R(), Btn = ui('Button'), Sel = ui('Select'), Chk = ui('Checkbox'), Details = ui('Details');
    var spec = p.spec, list = p.list, state = clean(p.state);
    var w = MC.hooks.useSelect(function (x) { return x && x.savedViews; });
    var ns = React.useState(''), name = ns[0], setName = ns[1];
    var ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var xs = React.useState(null), picked = xs[0], setPicked = xs[1];
    var saved = V.saved(MC.store.getState(), list);
    // restore from a link once, and keep the address in step
    React.useEffect(function () { var a = V.fromAddress(list); if (a && !V.same(a, p.state)) p.onState(a); return function () { V.toAddress(list, V.EMPTY); }; }, [list]);
    React.useEffect(function () { V.toAddress(list, state); }, [JSON.stringify(state), list]);
    var all = (spec.fields || []), exportKeys = picked || state.cols || spec.columns || all.map(function (f) { return f.key; });
    var filters = all.filter(function (f) { return f.filter; });
    var active = saved.filter(function (v) { return V.same(v.state, state); })[0] || null;
    function setF(k, v) { var f = Object.assign({}, state.f); if (v === '') delete f[k]; else f[k] = v; p.onState(Object.assign({}, state, { f: f })); }
    function save() {
      var r = dispatch('view/save', { list: list, name: name, state: state });
      if (r.ok) { setMsg({ tone: 'good', text: 'Saved “' + name.trim() + '”.' }); setName(''); } else setMsg({ tone: 'crit', text: r.error });
    }
    function exportCsv() {
      var rows = p.shown || p.rows || [], text = V.csv(rows, spec, exportKeys);
      var ok = V.download((p.fileName || list) + '.csv', text);
      setMsg(ok ? { tone: 'good', text: rows.length + (rows.length === 1 ? ' row' : ' rows') + ' exported with ' + exportKeys.length + (exportKeys.length === 1 ? ' field.' : ' fields.') } : { tone: 'crit', text: 'The file could not be made.' });
    }
    function copy() {
      var url = V.link(list, state);
      try { navigator.clipboard.writeText(url).then(function () { setMsg({ tone: 'good', text: 'Link copied. It opens this view.' }); }, function () { setMsg({ tone: 'neutral', text: url }); }); } catch (e) { setMsg({ tone: 'neutral', text: url }); }
    }
    function toggleKey(k, on) {
      var base = exportKeys.slice(), i = base.indexOf(k);
      if (on && i < 0) base.push(k); if (!on && i >= 0) base.splice(i, 1);
      var ordered = all.map(function (f) { return f.key; }).filter(function (x) { return base.indexOf(x) >= 0; });
      setPicked(ordered);
      if (spec.columns) p.onState(Object.assign({}, state, { cols: ordered.filter(function (x) { return spec.columns.indexOf(x) >= 0; }) }));
    }
    var count = p.shown ? p.shown.length : null;
    return h`<div className="vw-bar" id=${'vw-' + list} role="group" aria-label=${'View of ' + (p.label || list)}>
      ${p.noFilters ? null : h`<div className="vw-filters" role="search">
        <label className="vw-search"><span className="k-sr">Search ${p.label || list}</span>
          <input id=${'vw-q-' + list} className="vw-input" type="search" placeholder=${'Search ' + (p.label || list)} value=${state.q} onChange=${function (e) { p.onState(Object.assign({}, state, { q: e.target.value })); }} /></label>
        ${filters.map(function (f) {
          var opts = [{ value: '', label: 'Any ' + f.label.toLowerCase() }].concat(V.options(p.rows, f).map(function (o) { return { value: o[0], label: o[1] }; }));
          return h`<${Sel} key=${f.key} id=${'vw-f-' + list + '-' + f.key} size="sm" value=${state.f[f.key] || ''} options=${opts} aria-label=${f.label} onChange=${function (v) { setF(f.key, v); }} />`;
        })}
        ${!V.isDefault(state) ? h`<${Btn} kind="ghost" size="sm" id=${'vw-clear-' + list} onClick=${function () { p.onState(V.EMPTY); }}>Clear<//>` : null}
        ${count !== null ? h`<span className="vw-count num" role="status">${count}${p.rows && count !== p.rows.length ? ' of ' + p.rows.length : ''}</span>` : null}
      </div>`}
      <${Details} id=${'vw-more-' + list} summary=${'Saved views and export' + (saved.length ? ' (' + saved.length + ')' : '')} open=${false}>
        ${saved.length ? h`<ul className="vw-saved" aria-label="Saved views">${saved.map(function (v) {
          return h`<li key=${v.id} className=${active && active.id === v.id ? 'is-on' : ''}>
            <button type="button" className="vw-link" aria-pressed=${active && active.id === v.id ? 'true' : 'false'} onClick=${function () { p.onState(clean(v.state)); setPicked(null); setMsg(null); }}>${v.name}</button>
            <button type="button" className="vw-link vw-x" aria-label=${'Remove the view ' + v.name} onClick=${function () { var r = dispatch('view/remove', { id: v.id }); setMsg(r.ok ? { tone: 'good', text: 'Removed “' + v.name + '”.' } : { tone: 'crit', text: r.error }); }}>Remove</button></li>`;
        })}</ul>` : h`<p className="vw-muted">No saved views yet. Set the search, filters and sort you want, then save them under a name.</p>`}
        <div className="vw-save">
          <label className="vw-label" htmlFor=${'vw-name-' + list}>Name this view</label>
          <input id=${'vw-name-' + list} className="vw-input" type="text" maxLength="40" value=${name} placeholder="e.g. Live this month" onChange=${function (e) { setName(e.target.value); }} />
          <${Btn} kind="secondary" size="sm" id=${'vw-save-' + list} disabled=${!name.trim()} onClick=${save}>Save view<//>
          <${Btn} kind="ghost" size="sm" id=${'vw-link-' + list} onClick=${copy}>Copy link<//>
        </div>
        <fieldset className="vw-fields"><legend className="vw-label">Fields to export${spec.columns ? ' and show' : ''}</legend>
          <div className="vw-checks">${all.map(function (f) { return h`<${Chk} key=${f.key} id=${'vw-c-' + list + '-' + f.key} label=${f.label} checked=${exportKeys.indexOf(f.key) >= 0} onChange=${function (on) { toggleKey(f.key, on); }} />`; })}</div>
        </fieldset>
        <div className="vw-actions"><${Btn} kind="secondary" size="sm" id=${'vw-csv-' + list} disabled=${!exportKeys.length || (p.shown && !p.shown.length)} onClick=${exportCsv}>Export CSV<//></div>
        ${msg ? h`<p className=${'vw-msg is-' + msg.tone} role="status">${msg.text}</p>` : null}
      <//>
    </div>`;
  };
})();
