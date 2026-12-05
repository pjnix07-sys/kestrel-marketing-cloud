/* Marketing Cloud - Forms (P8-C): MC.views.forms, the Forms page that lives in Content (a Library type, no rail item).
   One plain sentence and one primary action (New form). A form opens on four tabs: Build (the live form: add, drag or move with the keyboard, edit, try it),
   Responses (the inbox), Results (views, starts, sends, where people leave, what they did next) and Share (publish, address, embed). Logic, consent
   versions, mapping, retention and translations sit under Details. Every change is a logged catalog action (form/*). The sample workspace keeps responses
   in the world (labelled sample); a real workspace reads them from the server (GET /api/forms/:id/submissions and /analytics). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var DOT = '·', ELL = '…';
  function h() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function FM() { return MC.forms; }
  function FL() { return MC.formlogic; }
  function world() { return MC.store.getState(); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function pct(x) { return x === null || x === undefined ? '–' : Math.round(x * 100) + '%'; }
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } }
  function Btn(p) { var B = MC.ui && MC.ui.Button; return B ? h`<${B} ...${p}>${p.children}<//>` : h`<button type="button" onClick=${p.onClick} disabled=${p.disabled}>${p.children}</button>`; }
  function Pill(p) { var C = MC.ui && MC.ui.StatusPill; return C ? h`<${C} tone=${p.tone}>${p.children}<//>` : h`<span>${p.children}</span>`; }
  function isReal(w) { return !!(w && w.meta && w.meta.real); }

  var memo = { sel: null, tab: 'build', creating: false, selField: null, brief: '', q: '', status: '', src: '', drafts: {} };
  var SIMPLE = FL() ? null : null;

  /* ---------------- the form, as a visitor will see it ---------------- */
  function themeVars(t) { return { '--fm-ac': t.accent, '--fm-r': t.radius + 'px', fontFamily: t.font === 'serif' ? 'Georgia, serif' : 'inherit' }; }
  // A working preview: rules run, validation shows, "Send" dispatches a trial response (the sample) or a dry run (a real workspace).
  function TryForm(p) {
    var React = R(), f = p.form, L = FL(), st = React.useState({}), a = st[0], setA = st[1], es = React.useState({}), errs = es[0], setErrs = es[1];
    var ms = React.useState(''), msg = ms[0], setMsg = ms[1], cs = React.useState({ email: false, sms: false }), cons = cs[0], setCons = cs[1], ps = React.useState(0), page = ps[0], setPage = ps[1];
    var ds = React.useState(false), done = ds[0], setDone = ds[1];
    var def = L.cleanForm(f), ev = L.evaluate(def, byId(def, a)), pages = L.pages(def).filter(function (x) { return !ev.pagesHidden[x.id]; });
    function byId(d, ans) { var o = {}; d.fields.forEach(function (x) { if (ans[x.name] !== undefined) o[x.id] = ans[x.name]; }); return o; }
    var steps = p.mode === 'steps', units = [];
    if (steps) pages.forEach(function (pg) { pg.fields.filter(function (x) { return !ev.hidden[x.id]; }).forEach(function (x) { units.push([x]); }); });
    else pages.forEach(function (pg) { units.push(pg.fields.filter(function (x) { return !ev.hidden[x.id]; })); });
    var multi = units.length > 1, cur = Math.min(page, Math.max(0, units.length - 1)), last = !multi || cur >= units.length - 1, shown = multi ? units[cur] : (units[0] || []);
    function set(name, v) { var o = Object.assign({}, a); o[name] = v; setA(o); setErrs(Object.assign({}, errs, (function () { var e = {}; e[name] = undefined; return e; })())); }
    function checkFields(list) {
      var e = {}, first = null;
      list.forEach(function (x) { if (L.DISPLAY[x.type]) return; var req = ev.required[x.id] !== undefined ? ev.required[x.id] : x.required, r = L.checkField(x, a[x.name] === undefined ? '' : a[x.name], req); if (r.key) { e[x.name] = r.key; first = first || x; } });
      setErrs(Object.assign({}, errs, e)); return first;
    }
    function send() {
      var bad = checkFields(def.fields.filter(function (x) { return !ev.hidden[x.id]; }));
      if (bad) { setMsg(L.TYPE_LABEL[bad.type] === undefined ? '' : 'Fix “' + bad.label + '” first.'); return; }
      if (def.consent.enabled && def.consent.required && !cons.email && !cons.sms) { setMsg(L.MESSAGES.consent); return; }
      var w = world(), r = dispatch('form/submit', { formId: p.formId || f.id, answers: a, consent: cons, meta: { utm: { utm_source: 'preview' }, device: p.phone ? 'phone' : 'desktop' }, test: true });
      if (r.ok) { setDone(true); setMsg(''); } else setMsg(r.error);
    }
    if (done) return h`<div className="fm-vis" style=${themeVars(def.theme)}><p className="fm-ok" role="status">${(ev.confirm && ev.confirm.value) || def.confirmation.message}</p><p className="fm-meta">This was a trial. It is saved in Responses marked Test, and nobody was messaged.</p>
      <${Btn} size="sm" onClick=${function () { setA({}); setErrs({}); setDone(false); setPage(0); }}>Try again<//></div>`;
    return h`<div className=${cx('fm-vis', p.phone && 'is-phone')} style=${themeVars(def.theme)}>
      <h3 className="fm-vis-h">${def.title || f.name}</h3>${def.intro ? h`<p className="fm-meta">${def.intro}</p>` : null}
      ${multi ? h`<div className="fm-bar" role="progressbar" aria-valuemin="1" aria-valuemax=${units.length} aria-valuenow=${cur + 1} aria-label="Progress"><span style=${{ width: Math.round((cur + 1) / units.length * 100) + '%' }}></span></div><p className="fm-meta" aria-live="polite">${(steps ? 'Question ' : 'Page ') + (cur + 1) + ' of ' + units.length}</p>` : null}
      <div className="fm-vis-fields">${shown.map(function (x) { return h`<${VisField} key=${x.id} f=${x} v=${a[x.name]} err=${errs[x.name]} onChange=${function (v) { set(x.name, v); }} />`; })}</div>
      ${last && def.consent.enabled ? h`<div className="fm-consent"><label className="fm-opt"><input type="checkbox" checked=${cons.email} onChange=${function (e) { setCons(Object.assign({}, cons, { email: e.target.checked })); }} /> <span>${def.consent.text || L.DEFAULT_CONSENT_TEXT}</span></label>
        ${def.consent.channels.indexOf('sms') >= 0 ? h`<label className="fm-opt"><input type="checkbox" checked=${cons.sms} onChange=${function (e) { setCons(Object.assign({}, cons, { sms: e.target.checked })); }} /> <span>${def.consent.smsText || L.DEFAULT_SMS_TEXT}</span></label>` : null}
        <p className="fm-meta">${def.consent.sender ? 'From ' + def.consent.sender + '. ' : ''}${def.consent.privacyUrl ? 'Privacy policy: ' + def.consent.privacyUrl.replace(/^https:\/\//, '') : ''}</p></div>` : null}
      ${msg ? h`<p className="fm-err" role="alert">${msg}</p>` : null}
      <div className="fm-nav">${multi && cur > 0 ? h`<${Btn} onClick=${function () { setPage(cur - 1); }}>Back<//>` : null}
        ${multi && !last ? h`<${Btn} onClick=${function () { if (!checkFields(shown)) setPage(cur + 1); }}>Next<//>` : h`<${Btn} kind="primary" onClick=${send}>${def.settings.submitLabel}<//>`}</div></div>`;
  }
  function VisField(p) {
    var f = p.f, L = FL(), id = 'fmv-' + f.id, v = p.v === undefined ? '' : p.v, err = p.err, onC = p.onChange;
    var lab = h`<label htmlFor=${id}>${f.label}${f.required ? '' : h`<span className="fm-meta"> (optional)</span>`}</label>`;
    var e = err ? h`<p className="fm-err" id=${id + '-e'} role="alert">${L.MESSAGES[err] || L.MESSAGES.format}</p>` : null, help = f.help ? h`<p className="fm-meta">${f.help}</p>` : null;
    var d = { 'aria-describedby': err ? id + '-e' : undefined, 'aria-invalid': err ? 'true' : undefined, 'aria-required': f.required ? 'true' : undefined };
    var body;
    if (f.type === 'heading') return h`<h4 className="fm-vis-sec">${f.label}</h4>`;
    if (f.type === 'paragraph') return h`<p>${f.label}</p>`;
    if (f.type === 'hidden') return null;
    if (f.type === 'textarea') body = h`<${R().Fragment}>${lab}<textarea id=${id} className="fm-in" rows="3" value=${v} placeholder=${f.placeholder} onChange=${function (x) { onC(x.target.value); }} ...${d}></textarea><//>`;
    else if (f.type === 'select') body = h`<${R().Fragment}>${lab}<select id=${id} className="fm-in" value=${v} onChange=${function (x) { onC(x.target.value); }} ...${d}><option value="">Choose…</option>${f.options.map(function (o) { return h`<option key=${o.value} value=${o.value}>${o.label}</option>`; })}</select><//>`;
    else if (f.type === 'radio' || f.type === 'rating' || f.type === 'scale') {
      var opts = f.options || (function () { var o = []; for (var n = f.min; n <= f.max; n++) o.push({ value: String(n), label: String(n) }); return o; })();
      body = h`<fieldset className="fm-fs" ...${d}><legend>${f.label}</legend><div className=${f.options ? '' : 'fm-stars'}>${opts.map(function (o) { return h`<label key=${o.value} className="fm-opt"><input type="radio" name=${id} checked=${String(v) === o.value} onChange=${function () { onC(o.value); }} /> ${o.label}</label>`; })}</div></fieldset>`;
    } else if (f.type === 'checkboxes') { var sel = [].concat(v || []); body = h`<fieldset className="fm-fs" ...${d}><legend>${f.label}</legend>${f.options.map(function (o) { return h`<label key=${o.value} className="fm-opt"><input type="checkbox" checked=${sel.indexOf(o.value) >= 0} onChange=${function (x) { onC(x.target.checked ? sel.concat([o.value]) : sel.filter(function (y) { return y !== o.value; })); }} /> ${o.label}</label>`; })}</fieldset>`; }
    else if (f.type === 'checkbox') body = h`<label className="fm-opt"><input type="checkbox" checked=${!!v} onChange=${function (x) { onC(x.target.checked ? 'yes' : ''); }} ...${d} /> ${f.label}</label>`;
    else if (f.type === 'name') { var o2 = v || {}; body = h`<fieldset className="fm-fs"><legend>${f.label}</legend><div className="fm-two"><input className="fm-in" aria-label="First name" placeholder="First name" value=${o2.first || ''} onChange=${function (x) { onC(Object.assign({}, o2, { first: x.target.value })); }} /><input className="fm-in" aria-label="Last name" placeholder="Last name" value=${o2.last || ''} onChange=${function (x) { onC(Object.assign({}, o2, { last: x.target.value })); }} /></div></fieldset>`; }
    else { var type = { email: 'email', phone: 'tel', number: 'number', date: 'date', time: 'time', slider: 'range' }[f.type] || 'text'; body = h`<${R().Fragment}>${lab}<input id=${id} className="fm-in" type=${type} min=${f.min} max=${f.max} value=${v} placeholder=${f.placeholder} onChange=${function (x) { onC(x.target.value); }} ...${d} /><//>`; }
    return h`<div className=${cx('fm-q', 'w-' + f.width)}>${body}${help}${e}</div>`;
  }

  /* ---------------- builder pieces ---------------- */
  function Inp(p) {
    return h`<label className="fm-f"><span>${p.label}</span>${p.area ? h`<textarea className="fm-in" rows=${p.rows || 3} value=${p.value} maxLength=${p.max} onChange=${function (e) { p.onChange(e.target.value); }}></textarea>`
      : h`<input className="fm-in" type=${p.type || 'text'} value=${p.value === null || p.value === undefined ? '' : p.value} maxLength=${p.max} placeholder=${p.placeholder} onChange=${function (e) { p.onChange(e.target.value); }} />`}${p.hint ? h`<span className="fm-meta">${p.hint}</span>` : null}</label>`;
  }
  function Sel(p) { return h`<label className="fm-f"><span>${p.label}</span><select className="fm-in" value=${p.value === null || p.value === undefined ? '' : p.value} onChange=${function (e) { p.onChange(e.target.value); }}>${p.options.map(function (o) { return h`<option key=${o.value} value=${o.value}>${o.label}</option>`; })}</select></label>`; }
  function Chk(p) { return h`<label className="fm-opt"><input type="checkbox" checked=${!!p.value} onChange=${function (e) { p.onChange(e.target.checked); }} /> <span>${p.label}</span></label>`; }

  function Inspector(p) {
    var f = p.field, L = FL(), w = world(), attrs = FM().attributes(w);
    function set(patch) { p.onChange(Object.assign({}, f, patch)); }
    var map = FM().mappingError(w, f), canMap = !L.DISPLAY[f.type];
    return h`<div className="fm-insp" role="group" aria-label=${'Settings for ' + (f.label || L.TYPE_LABEL[f.type])}>
      <p className="fm-k">${L.TYPE_LABEL[f.type]}</p>
      <${Inp} label=${f.type === 'paragraph' ? 'Text' : (f.type === 'heading' ? 'Heading' : 'Question')} value=${f.label} max=${f.type === 'paragraph' ? 400 : 120} area=${f.type === 'paragraph'} onChange=${function (v) { set({ label: v }); }} />
      ${canMap && f.type !== 'hidden' ? h`<${Inp} label="Help text (optional)" value=${f.help} max=${200} onChange=${function (v) { set({ help: v }); }} />` : null}
      ${['text', 'textarea', 'email', 'phone', 'number', 'select'].indexOf(f.type) >= 0 ? h`<${Inp} label="Placeholder (optional)" value=${f.placeholder} max=${80} onChange=${function (v) { set({ placeholder: v }); }} />` : null}
      ${L.CHOICE[f.type] ? h`<${Inp} label="Choices (one per line)" area=${true} rows=${4} value=${f.options.map(function (o) { return o.label; }).join('\n')} onChange=${function (v) { set({ options: v.split('\n').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 40).map(function (x) { return { value: x, label: x }; }) }); }} />` : null}
      ${canMap && f.type !== 'hidden' ? h`<${Chk} label="Required" value=${f.required} onChange=${function (v) { set({ required: v }); }} />` : null}
      ${canMap && f.type !== 'hidden' ? h`<${Sel} label="Width" value=${f.width} options=${[{ value: 'full', label: 'Full width' }, { value: 'half', label: 'Half width' }]} onChange=${function (v) { set({ width: v }); }} />` : null}
      ${canMap ? h`<${Sel} label="Saved to (person attribute)" value=${f.map} options=${[{ value: '', label: 'Not saved to the person' }].concat(attrs.map(function (a) { return { value: a.key, label: a.label + (a.usable ? '' : ' (not reviewed yet)') }; }))} onChange=${function (v) { set({ map: v }); }} />` : null}
      ${map ? h`<p className="fm-err" role="alert">${map} <button type="button" className="fm-link" onClick=${function () { MC.nav.go('data', {}); }}>Open the data model</button></p>` : null}
      ${f.type === 'hidden' ? h`<${Sel} label="Value comes from" value=${f.source} options=${L.HIDDEN_SOURCES.map(function (s) { return { value: s, label: { param: 'A web address parameter', fixed: 'A fixed value', referrer: 'The referring page', page: 'The page it is on', campaign: 'The campaign', message: 'The message', goal: 'The goal' }[s] || s.replace('utm_', 'UTM ') }; })} onChange=${function (v) { set({ source: v }); }} />
        <${Inp} label=${f.source === 'param' ? 'Parameter name' : 'Fixed value (if any)'} value=${f.value} max=${300} onChange=${function (v) { set({ value: v }); }} />` : null}
      ${f.type === 'number' || f.type === 'slider' || f.type === 'scale' ? h`<div className="fm-two"><${Inp} label="Lowest" type="number" value=${f.min} onChange=${function (v) { set({ min: v === '' ? null : +v }); }} /><${Inp} label="Highest" type="number" value=${f.max} onChange=${function (v) { set({ max: v === '' ? null : +v }); }} /></div>` : null}
      ${f.type === 'date' ? h`<div className="fm-two"><${Inp} label="Earliest" type="date" value=${f.minDate} onChange=${function (v) { set({ minDate: v }); }} /><${Inp} label="Latest" type="date" value=${f.maxDate} onChange=${function (v) { set({ maxDate: v }); }} /></div>` : null}
      ${f.type === 'text' || f.type === 'textarea' || f.type === 'phone' ? h`<${MC.ui.Details} id="fm-pat" summary="Pattern check (advanced)"><${Inp} label="Must match (regular expression)" value=${f.pattern || ''} max=${120} onChange=${function (v) { set({ pattern: v }); }} /><//>` : null}
      ${canMap && f.type !== 'hidden' && f.type !== 'email' ? h`<${Chk} label="Ask only until we know the answer (progressive)" value=${f.progressive} onChange=${function (v) { set({ progressive: v }); }} />` : null}
      ${f.type === 'file' ? h`<p className="fm-meta">In this release only the file name is saved.</p>` : null}
    </div>`;
  }

  function PreviewField(p) {
    var f = p.f, L = FL(), t = L.TYPE_LABEL[f.type], opts = f.options || [];
    var box = f.type === 'heading' ? h`<h4 className="fm-vis-sec">${f.label}</h4>` : f.type === 'paragraph' ? h`<p>${f.label}</p>` : f.type === 'pagebreak' ? h`<p className="fm-pb">New page${f.label ? ': ' + f.label : ''}</p>`
      : f.type === 'hidden' ? h`<p className="fm-meta">Hidden field “${f.name}”, filled from ${f.source}. Visitors do not see it.</p>`
      : h`<div><span className="fm-lab">${f.label || 'Untitled question'}${f.required ? '' : h`<span className="fm-meta"> (optional)</span>`}</span>
        ${f.type === 'textarea' ? h`<div className="fm-in fm-fake fm-tall"></div>` : L.CHOICE[f.type] ? h`<ul className="fm-fakeopts">${opts.slice(0, 4).map(function (o) { return h`<li key=${o.value}>${o.label}</li>`; })}${opts.length > 4 ? h`<li>${'+' + (opts.length - 4) + ' more'}</li>` : null}</ul>` : f.type === 'rating' ? h`<div className="fm-meta">★ ★ ★ ★ ★</div>` : h`<div className="fm-in fm-fake">${f.placeholder || t}</div>`}
        ${f.help ? h`<span className="fm-meta">${f.help}</span>` : null}</div>`;
    return box;
  }

  function Builder(p) {
    var React = R(), f = p.form, L = FL(), w = world();
    var init = function () { return memo.drafts[f.id] && memo.drafts[f.id].ver === f.ver ? memo.drafts[f.id].d : L.cleanForm(f); };
    var ds = React.useState(init), d = ds[0], setD0 = ds[1], ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    var ss = React.useState(memo.selField && d.fields.some(function (x) { return x.id === memo.selField; }) ? memo.selField : null), sel = ss[0], setSel0 = ss[1];
    var vs = React.useState('edit'), view = vs[0], setView = vs[1], phs = React.useState(false), phone = phs[0], setPhone = phs[1];
    var drs = React.useState(null), drag = drs[0], setDrag = drs[1], tys = React.useState('text'), addType = tys[0], setAddType = tys[1];
    var anns = React.useState(''), ann = anns[0], setAnn = anns[1];
    React.useEffect(function () { setD0(init()); setMsg(''); }, [f.id, f.ver]);
    function setD(x) { memo.drafts[f.id] = { ver: f.ver, d: x }; setD0(x); }
    function setSel(id) { memo.selField = id; setSel0(id); }
    var base = L.cleanForm(f), dirty = JSON.stringify(d) !== JSON.stringify(base);
    var consentRev = L.reviewVerdict(d), checks = FM().checks(w, Object.assign({ id: f.id }, d)).filter(function (x) { return x.level === 'error'; });
    function nextFieldId(fields) { var n = 1, used = {}; fields.forEach(function (x) { used[x.id] = 1; }); while (used['f' + n]) n++; return 'f' + n; }
    function addField(type, at) {
      if (d.fields.length >= L.LIMITS.fields) { setMsg('Forms hold up to ' + L.LIMITS.fields + ' questions.'); return; }
      var nf = L.cleanField({ type: type, label: L.DISPLAY[type] ? (type === 'heading' ? 'A heading' : (type === 'pagebreak' ? '' : 'Some text')) : 'New question', id: nextFieldId(d.fields) }, {}, {}), names = {};
      d.fields.forEach(function (x) { names[x.name] = 1; }); var nm = nf.name, n = 2; while (names[nm]) nm = nf.name.slice(0, 36) + '_' + (n++); nf.name = nm;
      var fields = d.fields.slice(); fields.splice(at === undefined ? fields.length : at, 0, nf); setD(Object.assign({}, d, { fields: fields })); setSel(nf.id); setAnn('Added ' + L.TYPE_LABEL[type] + '.');
    }
    function move(i, dir) { var j = i + dir; if (j < 0 || j >= d.fields.length) return; var fields = d.fields.slice(), t = fields[i]; fields[i] = fields[j]; fields[j] = t; setD(Object.assign({}, d, { fields: fields })); setAnn((d.fields[i].label || 'Question') + ' moved to position ' + (j + 1) + ' of ' + fields.length + '.'); return j; }
    function drop(to) {
      if (drag === null || drag === undefined) return;
      if (typeof drag === 'string' && drag.indexOf('new:') === 0) { addField(drag.slice(4), to); setDrag(null); return; }
      var from = +drag, fields = d.fields.slice(), it = fields.splice(from, 1)[0]; fields.splice(to > from ? to - 1 : to, 0, it); setD(Object.assign({}, d, { fields: fields })); setDrag(null);
    }
    function save() {
      var patch = {}, keys = ['title', 'intro', 'fields', 'rules', 'consent', 'confirmation', 'followUp', 'settings', 'theme', 'progressive', 'embed', 'translations'];
      keys.forEach(function (k) { if (JSON.stringify(d[k]) !== JSON.stringify(base[k])) patch[k] = d[k]; });
      if (!Object.keys(patch).length) return true;
      var r = dispatch('form/update', { id: f.id, patch: patch }); setMsg(r.ok ? '' : r.error); if (r.ok) { delete memo.drafts[f.id]; } return r.ok;
    }
    var selected = d.fields.filter(function (x) { return x.id === sel; })[0] || null, SIMPLE_T = L.SIMPLE_TYPES.filter(function (t) { return t !== 'hidden' || true; });
    var presentation = d.settings.presentation === 'auto' ? (phone ? 'steps' : 'page') : d.settings.presentation;
    function c(patch) { setD(Object.assign({}, d, { consent: Object.assign({}, d.consent, patch) })); }
    function s(patch) { setD(Object.assign({}, d, { settings: Object.assign({}, d.settings, patch) })); }
    return h`<div className="fm-build">
      <div className="fm-bar-top"><${MC.ui.Segmented} id="fm-view" label="Preview" size="sm" options=${[{ value: 'edit', label: 'Edit' }, { value: 'try', label: 'Try it' }]} value=${view} onChange=${setView} />
        <${MC.ui.Segmented} id="fm-dev" label="Device" size="sm" options=${[{ value: 'desktop', label: 'Desktop' }, { value: 'phone', label: 'Phone' }]} value=${phone ? 'phone' : 'desktop'} onChange=${function (v) { setPhone(v === 'phone'); }} />
        <span className="fm-meta">${presentation === 'steps' ? 'One question at a time' : 'All on one page'}${d.settings.presentation === 'auto' ? ' (automatic)' : ''}</span></div>
      <div className="fm-cols">
        <div className="fm-main">
          ${view === 'try' ? h`<${TryForm} key=${f.id + ':' + presentation} form=${d} formId=${f.id} mode=${presentation} phone=${phone} />` : h`<div className=${cx('fm-vis', 'fm-edit', phone && 'is-phone')} style=${themeVars(d.theme)}
              onDragOver=${function (e) { if (drag !== null) e.preventDefault(); }} onDrop=${function (e) { e.preventDefault(); drop(d.fields.length); }}>
            <label className="fm-f fm-title"><span className="fm-sr">Form title</span><input className="fm-in fm-h" value=${d.title} maxLength=${80} aria-label="Form title" onChange=${function (e) { setD(Object.assign({}, d, { title: e.target.value })); }} /></label>
            <label className="fm-f"><span className="fm-sr">Short intro</span><input className="fm-in" value=${d.intro} maxLength=${300} placeholder="A sentence under the title (optional)" aria-label="Intro" onChange=${function (e) { setD(Object.assign({}, d, { intro: e.target.value })); }} /></label>
            <ol className="fm-items" aria-label="Questions">${d.fields.map(function (x, i) {
              var on = sel === x.id, err = FM().mappingError(w, x);
              return h`<li key=${x.id} className=${cx('fm-item', on && 'is-on', drag === String(i) && 'is-drag')} draggable="true" onDragStart=${function (e) { setDrag(String(i)); try { e.dataTransfer.setData('text/plain', x.id); } catch (z) { /* ignore */ } }} onDragEnd=${function () { setDrag(null); }}
                onDragOver=${function (e) { if (drag !== null) e.preventDefault(); }} onDrop=${function (e) { e.preventDefault(); e.stopPropagation(); drop(i); }}>
                <div className="fm-item-bar"><button type="button" className="fm-handle" id=${'fm-h-' + x.id} aria-label=${'Move ' + (x.label || L.TYPE_LABEL[x.type]) + '. Use the up and down arrow keys. Position ' + (i + 1) + ' of ' + d.fields.length}
                  onKeyDown=${function (e) { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); var j = move(i, e.key === 'ArrowUp' ? -1 : 1); if (j !== undefined) setTimeout(function () { var b = document.getElementById('fm-h-' + x.id); if (b) b.focus(); }, 0); } }}><span aria-hidden="true">⠿</span></button>
                  <button type="button" className="fm-pick" aria-pressed=${on ? 'true' : 'false'} onClick=${function () { setSel(on ? null : x.id); }}><span className="fm-k">${L.TYPE_LABEL[x.type]}${x.map ? ' ' + DOT + ' saved to ' + x.map : ''}</span><${PreviewField} f=${x} /></button>
                  <span className="fm-tools"><${Btn} kind="ghost" size="sm" disabled=${i === 0} onClick=${function () { move(i, -1); }} aria-label=${'Move ' + (x.label || 'question') + ' up'}>Up<//><${Btn} kind="ghost" size="sm" disabled=${i === d.fields.length - 1} onClick=${function () { move(i, 1); }} aria-label=${'Move ' + (x.label || 'question') + ' down'}>Down<//>
                  <${Btn} kind="ghost" size="sm" onClick=${function () { setD(Object.assign({}, d, { fields: d.fields.filter(function (y) { return y.id !== x.id; }), rules: d.rules.filter(function (r) { return r.conds.every(function (q) { return q.field !== x.id; }) && r.then.every(function (q) { return q.target !== x.id; }); }) })); if (sel === x.id) setSel(null); }} aria-label=${'Remove ' + (x.label || 'question')}>Remove<//></span></div>
                ${err ? h`<p className="fm-err" role="alert">${err}</p>` : null}
                ${on ? h`<${Inspector} field=${x} onChange=${function (nf) { setD(Object.assign({}, d, { fields: d.fields.map(function (y) { return y.id === x.id ? nf : y; }) })); }} />` : null}</li>`;
            })}</ol>
            <div className="fm-add"><span className="fm-k">Add a question</span><div className="fm-types" role="group" aria-label="Question types">${['text', 'email', 'phone', 'select', 'radio', 'checkboxes', 'checkbox', 'textarea', 'number', 'date', 'rating', 'heading', 'paragraph', 'hidden'].map(function (t) { return h`<button key=${t} type="button" className="fm-type" draggable="true" onDragStart=${function () { setDrag('new:' + t); }} onDragEnd=${function () { setDrag(null); }} onClick=${function () { addField(t); }}>${L.TYPE_LABEL[t]}</button>`; })}</div>
              <${MC.ui.Details} id="fm-more-types" summary="More question types"><div className="fm-types">${L.DETAIL_TYPES.map(function (t) { return h`<button key=${t} type="button" className="fm-type" onClick=${function () { addField(t); }}>${L.TYPE_LABEL[t]}</button>`; })}</div><//></div>
            ${d.consent.enabled ? h`<div className="fm-consent"><p className="fm-opt"><span className="fm-box" aria-hidden="true"></span> <span>${d.consent.text || L.DEFAULT_CONSENT_TEXT}</span></p><p className="fm-meta">${d.consent.sender ? 'From ' + d.consent.sender + '. ' : ''}${d.consent.privacyUrl ? 'Privacy policy link shown.' : 'No privacy link yet.'}</p></div>` : null}
            <span className="fm-sub">${d.settings.submitLabel}</span></div>`}
          <p className="fm-sr" role="status" aria-live="polite">${ann}</p>
        </div>
        <div className="fm-side">
          <div className="fm-block"><h4 className="fm-h4">Permission to message</h4>
            <${Chk} label="Ask for permission to send marketing messages" value=${d.consent.enabled} onChange=${function (v) { c({ enabled: v }); }} />
            ${d.consent.enabled ? h`<div className="fm-fs-col"><${Inp} label="What people agree to (shown next to an unticked box)" area=${true} value=${d.consent.text} max=${600} onChange=${function (v) { c({ text: v }); }} placeholder=${L.DEFAULT_CONSENT_TEXT} />
              <${Inp} label="Privacy policy link (https://)" value=${d.consent.privacyUrl} max=${300} onChange=${function (v) { c({ privacyUrl: v }); }} /><${Inp} label="Who the messages are from" value=${d.consent.sender} max=${80} onChange=${function (v) { c({ sender: v }); }} />
              <${Chk} label="Also ask for permission to text (its own box)" value=${d.consent.channels.indexOf('sms') >= 0} onChange=${function (v) { c({ channels: v ? ['email', 'sms'] : ['email'] }); }} />
              ${d.consent.channels.indexOf('sms') >= 0 ? h`<${Inp} label="Text wording (say how to stop)" area=${true} value=${d.consent.smsText} max=${600} placeholder=${L.DEFAULT_SMS_TEXT} onChange=${function (v) { c({ smsText: v }); }} />` : null}
              <${Chk} label="Make the permission box required" value=${d.consent.required} onChange=${function (v) { c({ required: v }); }} /></div>` : h`<p className="fm-meta">People are saved as contact-only and are not added to marketing audiences.</p>`}
            <div className=${cx('fm-review', consentRev.verdict === 'pass' ? 'is-pass' : 'is-back')} role="status"><strong>${consentRev.verdict === 'pass' ? 'Reviewer: wording passes' : 'Reviewer would send this back'}</strong>
              <ul>${consentRev.reasons.map(function (r, i) { return h`<li key=${i}>${r.text}</li>`; })}</ul></div></div>
          <label className="fm-f"><span>Thank-you message</span><textarea className="fm-in" rows="2" maxLength=${300} value=${d.confirmation.message} onChange=${function (e) { setD(Object.assign({}, d, { confirmation: Object.assign({}, d.confirmation, { message: e.target.value }) })); }}></textarea></label>
          <${Inp} label="Button label" value=${d.settings.submitLabel} max=${30} onChange=${function (v) { s({ submitLabel: v }); }} />
          ${checks.length ? h`<ul className="fm-err-list" role="alert">${checks.map(function (x, i) { return h`<li key=${i}>${x.text}</li>`; })}</ul>` : null}
          <div className="fm-actions"><${Btn} kind="primary" disabled=${!dirty} onClick=${save}>Save changes<//><${Btn} kind="ghost" disabled=${!dirty} onClick=${function () { delete memo.drafts[f.id]; setD0(L.cleanForm(f)); setMsg(''); }}>Discard<//></div>
          ${msg ? h`<p className="fm-err" role="alert">${msg}</p>` : null}
          <${MC.ui.Details} id="fm-adv" summary="Logic, steps, limits, theme and translations"><${Advanced} d=${d} setD=${setD} s=${s} form=${f} /><//>
        </div></div></div>`;
  }

  /* ---------------- advanced: rules, presentation, limits, retention, theme, translations, follow-up ---------------- */
  function Advanced(p) {
    var d = p.d, setD = p.setD, s = p.s, L = FL(), w = world(), f = p.form;
    var inputs = d.fields.filter(function (x) { return x.type !== 'pagebreak'; }), pageOpts = [{ value: 'p1', label: 'Page 1' }];
    d.fields.forEach(function (x, i) { if (x.type === 'pagebreak') pageOpts.push({ value: 'p' + (pageOpts.length + 1), label: 'Page ' + (pageOpts.length + 1) }); });
    function setRule(i, r) { setD(Object.assign({}, d, { rules: d.rules.map(function (x, k) { return k === i ? r : x; }) })); }
    function newRule() {
      var first = inputs.filter(function (x) { return !L.DISPLAY[x.type]; })[0]; if (!first || d.rules.length >= L.LIMITS.rules) return;
      var tgt = inputs.filter(function (x) { return x.id !== first.id; })[0] || first;
      var ids = {}; d.rules.forEach(function (r) { ids[r.id] = 1; }); var n = 1; while (ids['r' + n]) n++;
      setD(Object.assign({}, d, { rules: d.rules.concat([{ id: 'r' + n, name: '', mode: 'all', conds: [{ field: first.id, op: 'is', value: '' }], then: [{ do: 'show', target: tgt.id }] }]) }));
    }
    var langs = Object.keys(d.translations), lang = memo.lang && langs.indexOf(memo.lang) >= 0 ? memo.lang : (langs[0] || ''), tr = d.translations[lang] || {};
    function setTr(k, v) { var t = Object.assign({}, tr); if (v) t[k] = v; else delete t[k]; var all = Object.assign({}, d.translations); all[lang] = t; setD(Object.assign({}, d, { translations: all })); }
    var fieldOpts = inputs.map(function (x) { return { value: x.id, label: x.label || L.TYPE_LABEL[x.type] }; });
    return h`<div className="fm-adv">
      <h4 className="fm-h4">Rules</h4><p className="fm-meta">When answers match, show or hide a question or page, make one required, skip ahead, or change the thank-you. The server checks them again when a form is sent.</p>
      ${d.rules.map(function (r, i) {
        var cd = r.conds[0], th = r.then[0], isPage = th.do === 'showPage' || th.do === 'hidePage' || th.do === 'skipTo', isConfirm = th.do === 'confirm';
        return h`<div key=${r.id} className="fm-rule" role="group" aria-label=${'Rule ' + (i + 1)}><span className="fm-k">If</span>
          <${Sel} label="Question" value=${cd.field} options=${fieldOpts} onChange=${function (v) { setRule(i, Object.assign({}, r, { conds: [Object.assign({}, cd, { field: v })] })); }} />
          <${Sel} label="Is" value=${cd.op} options=${L.OPS.map(function (o) { return { value: o, label: L.OP_LABEL[o] }; })} onChange=${function (v) { setRule(i, Object.assign({}, r, { conds: [Object.assign({}, cd, { op: v })] })); }} />
          ${cd.op !== 'filled' && cd.op !== 'empty' ? h`<${Inp} label="Value" value=${cd.value} max=${200} onChange=${function (v) { setRule(i, Object.assign({}, r, { conds: [Object.assign({}, cd, { value: v })] })); }} />` : null}
          <span className="fm-k">Then</span>
          <${Sel} label="Do" value=${th.do} options=${L.ACTIONS.map(function (o) { return { value: o, label: L.ACTION_LABEL[o] }; })} onChange=${function (v) { var nt = { do: v, target: (v === 'showPage' || v === 'hidePage' || v === 'skipTo') ? 'p2' : inputs[0].id }; if (v === 'confirm') nt = { do: 'confirm', kind: 'message', value: 'Thanks.' }; setRule(i, Object.assign({}, r, { then: [nt] })); }} />
          ${isConfirm ? h`<${Inp} label="Message" value=${th.value} max=${300} onChange=${function (v) { setRule(i, Object.assign({}, r, { then: [Object.assign({}, th, { value: v })] })); }} />`
            : h`<${Sel} label=${isPage ? 'Page' : 'Question'} value=${th.target} options=${isPage ? pageOpts : fieldOpts} onChange=${function (v) { setRule(i, Object.assign({}, r, { then: [Object.assign({}, th, { target: v })] })); }} />`}
          ${th.do === 'set' ? h`<${Inp} label="Value" value=${th.value} max=${200} onChange=${function (v) { setRule(i, Object.assign({}, r, { then: [Object.assign({}, th, { value: v })] })); }} />` : null}
          <${Btn} kind="ghost" size="sm" onClick=${function () { setD(Object.assign({}, d, { rules: d.rules.filter(function (x, k) { return k !== i; }) })); }}>Remove rule<//></div>`;
      })}
      <${Btn} size="sm" onClick=${newRule}>Add a rule<//>
      <h4 className="fm-h4">How it looks and behaves</h4>
      <${Sel} label="Layout" value=${d.settings.presentation} options=${[{ value: 'auto', label: 'Automatic: one question at a time on phones, one page on desktop' }, { value: 'steps', label: 'One question at a time' }, { value: 'page', label: 'All questions on one page' }]} onChange=${function (v) { s({ presentation: v }); }} />
      <div className="fm-two"><${Inp} label="Accent colour" value=${d.theme.accent} max=${7} onChange=${function (v) { setD(Object.assign({}, d, { theme: Object.assign({}, d.theme, { accent: v }) })); }} hint="Text stays readable in light and dark." />
        <${Inp} label="Corner radius (0 to 16)" type="number" value=${d.theme.radius} onChange=${function (v) { setD(Object.assign({}, d, { theme: Object.assign({}, d.theme, { radius: Math.max(0, Math.min(16, +v || 0)) }) })); }} /></div>
      <h4 className="fm-h4">Limits and keeping answers</h4>
      <div className="fm-two"><${Inp} label="Close after this many responses" type="number" value=${d.settings.limit} onChange=${function (v) { s({ limit: v === '' ? null : Math.max(1, +v) }); }} /><${Inp} label="Close on (date)" type="date" value=${d.settings.closeAt} onChange=${function (v) { s({ closeAt: v }); }} /></div>
      <${Inp} label="Message when closed" value=${d.settings.closedMessage} max=${200} onChange=${function (v) { s({ closedMessage: v }); }} />
      <${Inp} label="Keep answers for (days)" type="number" value=${d.settings.retentionDays} hint="Then answers are erased. People's consent history stays." onChange=${function (v) { s({ retentionDays: Math.max(1, +v || 365) }); }} />
      <${Sel} label="When the person is already known" value=${d.settings.writeRule} options=${[{ value: 'blanks', label: 'Fill blanks only (recommended)' }, { value: 'overwrite', label: 'Replace what we have (never with an empty answer)' }]} onChange=${function (v) { s({ writeRule: v }); }} />
      <${Inp} label="Lead goal (number of people)" type="number" value=${d.settings.goalTarget} onChange=${function (v) { s({ goalTarget: v === '' ? null : Math.max(1, +v) }); }} />
      <${Chk} label="Ask fewer questions of people we know (progressive)" value=${d.progressive.enabled} onChange=${function (v) { setD(Object.assign({}, d, { progressive: Object.assign({}, d.progressive, { enabled: v }) })); }} />
      <h4 className="fm-h4">After someone sends it</h4>
      <${Inp} label="Tell this address about each response (optional)" value=${d.followUp.notifyEmail} max=${200} onChange=${function (v) { setD(Object.assign({}, d, { followUp: Object.assign({}, d.followUp, { notifyEmail: v }) })); }} />
      <${Inp} label="Reply to the person: subject (optional)" value=${d.followUp.autoreplySubject} max=${120} onChange=${function (v) { setD(Object.assign({}, d, { followUp: Object.assign({}, d.followUp, { autoreplySubject: v }) })); }} />
      <${Inp} label="Reply to the person: message" area=${true} value=${d.followUp.autoreplyBody} max=${1000} onChange=${function (v) { setD(Object.assign({}, d, { followUp: Object.assign({}, d.followUp, { autoreplyBody: v }) })); }} />
      <p className="fm-meta">${w.meta && w.meta.real ? 'Messages go out only when the workspace is sending live.' : 'The sample workspace sends nothing.'} Double opt-in follows Consent settings (${MC.consent && MC.consent.settings(w).doubleOptIn ? 'on' : 'off'}).</p>
      <h4 className="fm-h4">Translations</h4>
      <div className="fm-two"><${Inp} label="Add a language (like es or fr-CA)" value=${memo.newLang || ''} max=${5} onChange=${function (v) { memo.newLang = v; setD(Object.assign({}, d)); }} />
        <${Btn} size="sm" disabled=${!/^[a-z]{2}(-[A-Z]{2})?$/.test(memo.newLang || '')} onClick=${function () { var all = Object.assign({}, d.translations); all[memo.newLang] = all[memo.newLang] || {}; memo.lang = memo.newLang; memo.newLang = ''; setD(Object.assign({}, d, { translations: all })); }}>Add language<//></div>
      ${langs.length ? h`<${Sel} label="Language" value=${lang} options=${langs.map(function (l) { return { value: l, label: l }; })} onChange=${function (v) { memo.lang = v; setD(Object.assign({}, d)); }} />
        ${[['title', 'Title', d.title]].concat(d.fields.filter(function (x) { return !x.type || x.type !== 'pagebreak' && x.type !== 'hidden'; }).map(function (x) { return ['label_' + x.id, x.label, x.label]; })).concat([['submit', 'Button', d.settings.submitLabel], ['consent', 'Permission wording', d.consent.text], ['thanks', 'Thank-you', d.confirmation.message]]).map(function (r) { return h`<${Inp} key=${r[0]} label=${r[1] + ' in ' + lang} value=${tr[r[0]] || ''} placeholder=${r[2]} onChange=${function (v) { setTr(r[0], v); }} />`; })}` : h`<p className="fm-meta">People see the language of their browser when you have translated the form into it, else the form’s own.</p>`}
      <h4 className="fm-h4">Where this form is allowed to appear</h4>
      <${Inp} label="Allowed websites (one per line, like https://example.com). Empty means any." area=${true} value=${d.embed.origins.join('\n')} onChange=${function (v) { setD(Object.assign({}, d, { embed: { origins: v.split('\n').map(function (x) { return x.trim(); }).filter(Boolean) } })); }} />
    </div>`;
  }

  /* ---------------- responses ---------------- */
  function useRemote(path, key) {
    var React = R(), st = React.useState({ loading: !!path, data: null, error: null }), s = st[0], set = st[1];
    React.useEffect(function () {
      if (!path || !MC.api) { set({ loading: false, data: null, error: null }); return; }
      var dead = false; set({ loading: true, data: null, error: null });
      MC.api.get(path).then(function (j) { if (!dead) set({ loading: false, data: j, error: null }); }, function (e) { if (!dead) set({ loading: false, data: null, error: (e && e.message) || 'Could not load.' }); });
      return function () { dead = true; };
    }, [path, key]);
    return s;
  }
  function csvOf(f, rows) {
    var names = f.fields.filter(function (x) { return !FL().DISPLAY[x.type]; }).map(function (x) { return x.name; });
    function cell(v) { var s = v === null || v === undefined ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v)); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
    return ['id,status,sent,person,' + names.join(',') + ',source,consent'].concat(rows.map(function (r) { return [r.id, r.status, MC.time.dayLabel(MC.time.dayOf(r.tick)), r.person ? 'known' : 'new'].concat(names.map(function (n) { return r.answers[n] !== undefined ? r.answers[n] : (r.hidden || {})[n]; })).concat([r.source, (r.consent || []).map(function (c) { return c.channel + ':' + c.status; }).join(' ')]).map(cell).join(','); })).join('\n') + '\n';
  }
  function download(name, text) {
    try { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); } catch (e) { /* no download */ }
  }
  function Responses(p) {
    var React = R(), f = p.form, w = world(), real = isReal(w), ss = React.useState({}), sel = ss[0], setSel = ss[1], os = React.useState(null), open = os[0], setOpen = os[1];
    var ms = React.useState(''), msg = ms[0], setMsg = ms[1], ks = React.useState(0), kick = ks[0], setKick = ks[1];
    var q = memo.q, st = memo.status, src = memo.src;
    var path = real ? '/api/forms/' + encodeURIComponent(f.id) + '/submissions?limit=100' + (st ? '&status=' + st : '') + (src ? '&source=' + encodeURIComponent(src) : '') + (q ? '&q=' + encodeURIComponent(q) : '') : null;
    var rem = useRemote(path, kick), all;
    if (real) all = ((rem.data && rem.data.items) || []).map(function (r) { return { id: r.id, status: r.status, tick: 0, at: r.at, person: r.personId, answers: Object.assign({}, r.answers, r.email ? { _email: r.email } : {}), hidden: r.hidden || {}, source: r.source || 'direct', consent: (r.consent || []).map(function (c) { return { channel: c.channel, status: c.status }; }), effects: r.effects || {}, suppressed: !!(r.effects && r.effects.suppressed), spamReason: r.spamReason, remote: true }; });
    else all = FM().subsOf(w, f.id).slice().reverse().filter(function (s) { return s.status !== 'deleted'; });
    var rows = all.filter(function (r) { if (!real) { if (st && r.status !== st) return false; if (src && r.source !== src) return false; if (q && JSON.stringify(r.answers).toLowerCase().indexOf(q.toLowerCase()) < 0) return false; } return true; });
    var sources = Object.keys(all.reduce(function (o, r) { o[r.source] = 1; return o; }, {})).sort(), ids = Object.keys(sel).filter(function (k) { return sel[k]; });
    function bulk(status) {
      if (!ids.length) return;
      if (real) { Promise.all(ids.map(function (id) { return status === 'deleted' ? MC.api.del('/api/forms/' + f.id + '/submissions/' + id) : MC.api.patch('/api/forms/' + f.id + '/submissions/' + id, { status: status }); })).then(function () { setSel({}); setKick(kick + 1); }, function (e) { setMsg(e.message); }); return; }
      var r = dispatch('form/handle', { formId: f.id, ids: ids, status: status }); setMsg(r.ok ? '' : r.error); if (r.ok) setSel({});
    }
    function exportCsv() {
      if (real) { MC.api.request('GET', '/api/forms/' + f.id + '/submissions?format=csv').then(function (r) { if (r.ok) download(f.slug + '-responses.csv', typeof r.data === 'string' ? r.data : ''); }); return; }
      download(f.slug + '-responses.csv', csvOf(f, rows));
    }
    var cur = rows.filter(function (r) { return r.id === open; })[0] || null;
    return h`<div className="fm-resp">
      <div className="fm-filters" role="search"><label className="fm-f"><span>Search</span><input className="fm-in" type="search" value=${q} onChange=${function (e) { memo.q = e.target.value; setKick(kick + 1); }} /></label>
        <${Sel} label="Status" value=${st} options=${[{ value: '', label: 'All' }, { value: 'new', label: 'New' }, { value: 'handled', label: 'Handled' }, { value: 'spam', label: 'Spam' }]} onChange=${function (v) { memo.status = v; setKick(kick + 1); }} />
        <${Sel} label="Where from" value=${src} options=${[{ value: '', label: 'Anywhere' }].concat(sources.map(function (x) { return { value: x, label: x }; }))} onChange=${function (v) { memo.src = v; setKick(kick + 1); }} /></div>
      <div className="fm-bulk" role="toolbar" aria-label="Actions on selected responses"><span className="fm-meta">${ids.length ? plural(ids.length, 'response') + ' selected' : plural(rows.length, 'response')}</span>
        <${Btn} size="sm" disabled=${!ids.length} onClick=${function () { bulk('handled'); }}>Mark handled<//><${Btn} size="sm" disabled=${!ids.length} onClick=${function () { bulk('spam'); }}>Mark spam<//><${Btn} size="sm" disabled=${!ids.length} onClick=${function () { bulk('new'); }}>Mark new<//><${Btn} size="sm" disabled=${!ids.length} onClick=${function () { bulk('deleted'); }}>Delete<//><${Btn} size="sm" onClick=${exportCsv}>Export CSV<//></div>
      ${msg ? h`<p className="fm-err" role="alert">${msg}</p>` : null}
      ${rem.loading ? h`<p className="fm-meta">Loading responses${ELL}</p>` : rem.error ? h`<p className="fm-err" role="alert">${rem.error}</p>` : null}
      ${!rows.length && !rem.loading ? h`<p className="fm-meta">${all.length ? 'No responses match those filters.' : 'No responses yet. When someone sends this form, it appears here with what happened next.'}</p>` : h`<div className="fm-tw"><table className="fm-table"><caption className="fm-sr">Responses, newest first</caption>
        <thead><tr><th scope="col"><span className="fm-sr">Select</span></th><th scope="col">When</th><th scope="col">Who</th><th scope="col">Answers</th><th scope="col">From</th><th scope="col">Status</th></tr></thead>
        <tbody>${rows.slice(0, 100).map(function (r) {
          var shown = Object.keys(r.answers).filter(function (k) { return k !== '_email'; }).slice(0, 3).map(function (k) { return String(r.answers[k]); }).join(' · ');
          return h`<tr key=${r.id} className=${cx(open === r.id && 'is-on')}><td><input type="checkbox" aria-label=${'Select response ' + r.id} checked=${!!sel[r.id]} onChange=${function (e) { var o = Object.assign({}, sel); o[r.id] = e.target.checked; setSel(o); }} /></td>
            <td>${r.remote ? String(r.at).slice(0, 10) : MC.time.dayLabel(MC.time.dayOf(r.tick))}</td><td>${r.answers._email || 'Contact only'}${r.test ? ' (test)' : ''}</td><td><button type="button" className="fm-link" onClick=${function () { setOpen(open === r.id ? null : r.id); }} aria-expanded=${open === r.id ? 'true' : 'false'}>${shown || 'Open'}</button></td><td>${r.source}</td>
            <td><${Pill} tone=${r.status === 'spam' ? 'warn' : (r.status === 'handled' ? 'good' : 'neutral')}>${r.status === 'new' ? 'New' : r.status === 'handled' ? 'Handled' : r.status === 'spam' ? 'Spam' : r.status}<//></td></tr>`;
        })}</tbody></table></div>`}
      ${cur ? h`<${Detail} form=${f} r=${cur} world=${w} onClose=${function () { setOpen(null); }} />` : null}</div>`;
  }
  function Detail(p) {
    var r = p.r, f = p.form, w = p.world, progs = FM().programsFor(w, f), idx = -1, P = w.profiles;
    if (r.person && !r.remote) for (var i = 0; i < P.n; i++) if (P.id[i] === r.person) { idx = i; break; }
    var cons = r.consent || [];
    var Dr = MC.ui && MC.ui.Drawer, Wrap = Dr ? function (q) { return h`<${Dr} id="fm-detail-drawer" open=${true} onClose=${p.onClose} width=${460} title=${'Response ' + r.id + (r.test ? ' (a trial)' : '')}>${q.children}<//>`; } : function (q) { return h`<div>${q.children}</div>`; };
    var mapped = f.fields.filter(function (x) { return x.map && r.answers[x.name] !== undefined && r.status !== 'spam'; });
    return h`<${Wrap}><section className="fm-detail" aria-label="Response detail">
      <dl className="fm-dl">${Object.keys(r.answers).map(function (k) { return h`<${R().Fragment} key=${k}><dt>${k === '_email' ? 'Email' : FM().fieldLabelOf(f, k)}</dt><dd>${typeof r.answers[k] === 'object' ? JSON.stringify(r.answers[k]) : String(r.answers[k])}</dd><//>`; })}
        ${Object.keys(r.hidden || {}).map(function (k) { return h`<${R().Fragment} key=${'h' + k}><dt>${k} (hidden)</dt><dd>${String(r.hidden[k])}</dd><//>`; })}</dl>
      <h4 className="fm-h4">What happened</h4>
      <ul className="fm-what">
        <li>${r.status === 'spam' ? 'Held as spam' + (r.spamReason ? ' (' + String(r.spamReason).replace('_', ' ') + ')' : '') + '. It did not create a person, record consent or start anything. Mark it handled to restore it.' : (r.person ? 'Matched to a person we know.' : 'Saved as a new contact.')}</li>
        ${cons.map(function (c, i) { return h`<li key=${i}>${c.status === 'kept' ? 'Consent unchanged on ' + c.channel + ' (an earlier choice stands).' : 'Consent for ' + c.channel + ': ' + (c.status === 'pending' ? 'waiting for the confirmation email' : 'recorded') + (c.text ? '. They saw: “' + c.text + '”' + (c.version ? ' (version ' + c.version + ')' : '') : '')}</li>`; })}
        ${!cons.length && r.status !== 'spam' ? h`<li>No marketing permission asked or given: contact only.</li>` : null}
        ${r.suppressed ? h`<li>The address had unsubscribed, so nothing was re-subscribed. The visitor was shown the same thank-you.</li>` : null}
        ${r.effects && r.effects.event ? h`<li>Event “form_submitted” added to their timeline.</li>` : null}
        ${progs.length && r.person && r.status !== 'spam' ? h`<li>${'Started: ' + progs.map(function (c) { return c.name; }).join(', ')}</li>` : null}
        ${r.effects && r.effects.dropped && r.effects.dropped.length ? h`<li>${'Ignored answers hidden by a rule: ' + r.effects.dropped.join(', ')}</li>` : null}</ul>
      ${mapped.length ? h`<h4 className="fm-h4">Before and after</h4><ul className="fm-what">${mapped.map(function (x) { return h`<li key=${x.id}>${x.map}: ${r.person ? (f.settings && f.settings.writeRule === 'overwrite' ? 'replaced with' : 'filled only if blank, with') : 'new contact, starts as'} “${typeof r.answers[x.name] === 'object' ? JSON.stringify(r.answers[x.name]) : String(r.answers[x.name])}”</li>`; })}</ul>` : null}
      <h4 className="fm-h4">Journeys entered</h4>
      <p className="fm-meta">${progs.length && r.person && r.status !== 'spam' ? 'Entered ' + progs.map(function (c) { return c.name; }).join(', ') + '.' : (r.status === 'spam' ? 'None: held as spam.' : 'None. Add a welcome under Share.')}</p>
      ${idx >= 0 ? h`<${Btn} size="sm" id="fm-open-person" onClick=${function () { MC.nav.go('audiences', { profileIdx: idx }); }}>Open the person<//>` : (r.person ? h`<p className="fm-meta">The person is in the workspace but outside the sample list.</p>` : h`<p className="fm-meta">A new contact: no profile page until they are matched or consent.</p>`)}</section><//>`;
  }

  /* ---------------- results ---------------- */
  function Results(p) {
    var f = p.form, w = world(), real = isReal(w), rem = useRemote(real ? '/api/forms/' + encodeURIComponent(f.id) + '/analytics' : null, 0), a = real ? rem.data : FM().analytics(w, f.id, 30);
    var Bar = MC.charts && MC.charts.BarChart, down = MC.metrics && MC.metrics.forms ? MC.metrics.forms(w, f.id) : null, goal = FM().goalLine(w, f), L = FL();
    if (real && !a) return h`<p className="fm-meta">${rem.error || 'Loading results' + ELL}</p>`;
    if (!a.views && !a.submits) return h`<p className="fm-meta">Not enough data yet. Results appear once people have seen this form.</p>`;
    var top = a.fields && a.fields[0];
    return h`<div className="fm-res">
      <p className="fm-sentence" id="fm-res-sentence">${plural(a.submits, 'person', 'people')} sent this form in 30 days from ${plural(a.views, 'view')}: ${pct(a.conversion)} <span className="fm-meta">(sent divided by views)</span>.${a.starts ? ' ' + pct(a.submits / Math.max(1, a.starts)) + ' of those who started it finished.' : ''}${top && top.leaveRate >= 0.25 ? ' Most leave at “' + top.label + '”.' : ''}</p>
      <p className="fm-meta">${plural(a.newPeople, 'new person', 'new people')} and ${plural(a.knownPeople, 'person we already knew', 'people we already knew')}. Spam held back: ${a.spam} (${pct(a.spamRate)}), not counted.</p>
      ${goal ? h`<p className="fm-goal"><span>${goal.text}</span><span className="fm-prog" role="progressbar" aria-valuemin="0" aria-valuemax=${goal.target} aria-valuenow=${goal.value} aria-label="Lead goal"><span style=${{ width: Math.round(goal.pct * 100) + '%' }}></span></span></p>` : null}
      <h4 className="fm-h4">Where people leave</h4>
      ${Bar && a.fields && a.fields.length ? h`<${Bar} orientation="h" label="Share of people who reach each question and leave it" valueLabel="Leave here" categoryLabel="Question" format="pct" data=${a.fields.map(function (x) { return { key: x.field, label: x.label, value: x.leaveRate || 0, color: x === top && x.leaveRate >= 0.25 ? 'chart-2' : 'chart-1' }; })} />` : h`<p className="fm-meta">No question-by-question data yet.</p>`}
      <${MC.ui.Details} id="fm-fields-table" summary="The numbers behind it"><div className="fm-tw"><table className="fm-table"><caption className="fm-sr">Each question: reached, filled, errors, seconds</caption><thead><tr><th scope="col">Question</th><th scope="col">Reached</th><th scope="col">Filled</th><th scope="col">Errors</th><th scope="col">Seconds</th><th scope="col">Leave</th></tr></thead>
        <tbody>${(a.fields || []).map(function (x) { return h`<tr key=${x.field}><th scope="row">${x.label}</th><td className="num">${x.reached}</td><td className="num">${x.filled}</td><td className="num">${x.errors}</td><td className="num">${x.avgSeconds === null ? '–' : x.avgSeconds}</td><td className="num">${pct(x.leaveRate)}</td></tr>`; })}</tbody></table></div><//>
      <h4 className="fm-h4">Where people came from</h4>
      <p className="fm-meta">${Object.keys(a.bySource || {}).map(function (k) { return k + ' ' + a.bySource[k]; }).join(' · ') || 'No sources yet.'}</p>
      <h4 className="fm-h4">What they did next</h4>
      ${down && !real ? h`<p className="fm-meta">${plural(down.people, 'known person', 'known people')} sent this form. ${down.ordered} ordered afterwards (credited to the form, about ${MC.fmt.money(down.revenue)}) and ${down.unsubscribed} unsubscribed. ${down.note}</p>` : h`<p className="fm-meta">${real ? 'Orders and unsubscribes after sending appear here as people ' : 'Not enough data yet.'}</p>`}
    </div>`;
  }

  /* ---------------- share and publish ---------------- */
  function Copy(p) {
    var ms = R().useState(''), done = ms[0], setDone = ms[1];
    return h`<div className="fm-copy"><label className="fm-f"><span>${p.label}</span><textarea className="fm-in fm-code" rows=${p.rows || 2} readOnly value=${p.text}></textarea></label>
      <${Btn} size="sm" onClick=${function () { try { navigator.clipboard.writeText(p.text).then(function () { setDone('Copied'); }, function () { setDone('Select the text and copy it'); }); } catch (e) { setDone('Select the text and copy it'); } }}>Copy<//><span className="fm-meta" role="status">${done}</span></div>`;
  }
  /* P9-C (S-2, M-6b): "When someone submits": what happens next, as sentences you can add with one click. Each one is a logged action. */
  function Connectors(p) {
    var React = R(), f = p.form, w = p.w, ms = React.useState(''), msg = ms[0], setMsg = ms[1], progs = FM().programsFor(w, f), subs = FM().subsOf(w, f.id);
    function welcome() {
      var pl = MC.programs && MC.programs.draft(w, 'welcome'); if (!pl) { setMsg('Programs are not available.'); return; }
      pl.campaign.name = 'Welcome: ' + f.name; pl.campaign.program = Object.assign({}, pl.campaign.program, { trigger: Object.assign({}, pl.campaign.program.trigger, { type: 'form_submitted', formId: f.id }) });
      var r = dispatch('campaign/create', pl); setMsg(r.ok ? 'A welcome program is drafted. It starts when someone submits this form. Review it in Campaigns, then turn it on.' : r.error);
    }
    function audience() {
      var ids = Object.keys(subs.filter(function (s) { return s.person && s.status !== 'spam' && s.status !== 'deleted'; }).reduce(function (o, s) { o[s.person] = 1; return o; }, {}));
      var r = dispatch('segment/createStatic', { name: 'Sent “' + f.name + '”', source: 'csv', label: 'Sent “' + f.name + '”', ids: ids, rows: 0 }); setMsg(r.ok ? 'Saved ' + ids.length + ' people as an audience.' : r.error);
    }
    function notify(v) { var r = dispatch('form/update', { id: f.id, patch: { followUp: Object.assign({}, f.followUp, { notifyEmail: v }) } }); setMsg(r.ok ? (v ? 'We will tell ' + v + ' about each response.' : 'No notification.') : r.error); }
    return h`<div className="fm-conn" aria-label="When someone submits"><h4 className="fm-h4">When someone submits</h4>
      <ul className="fm-what">${progs.map(function (c) { return h`<li key=${c.id}>Starts the program “${c.name}”.</li>`; })}
        ${f.followUp && f.followUp.notifyEmail ? h`<li>Tells ${f.followUp.notifyEmail} about each response.</li>` : null}
        ${f.followUp && f.followUp.autoreplyBody ? h`<li>Replies to the person with “${f.followUp.autoreplySubject || 'your message'}”.</li>` : null}
        ${!progs.length && !(f.followUp && (f.followUp.notifyEmail || f.followUp.autoreplyBody)) ? h`<li>Nothing yet. People are saved as contacts and given what they agreed to.</li>` : null}</ul>
      <div className="fm-actions"><${Btn} size="sm" id="fm-add-welcome" disabled=${!!progs.length || !MC.programs} onClick=${welcome}>Send a welcome when someone submits<//>
        <${Btn} size="sm" onClick=${audience}>Add the people who sent it to an audience<//>
        <${Btn} size="sm" onClick=${function () { var v = window.prompt('Email address to tell about each response', f.followUp && f.followUp.notifyEmail || ''); if (v !== null) notify(v.trim()); }}>Tell someone about each response<//></div>
      <p className="fm-meta">A webhook for each response is set under Details in Build.</p>${msg ? h`<p className="fm-ok-line" role="status">${msg}</p>` : null}</div>`;
  }
  function Share(p) {
    var f = p.form, w = world(), React = R(), ms = React.useState(null), res = ms[0], setRes = ms[1], live = f.status === 'live', sn = FM().snippets(w, f), preview = FM().isPreviewOnly(w);
    var dirty = JSON.stringify(FL().cleanForm(f)) !== JSON.stringify(f.published && f.published.def ? (function () { var d = FL().cleanForm(f.published.def); return d; })() : null);
    var changed = live && FM().changedSincePublish(f), pages = FM().pagesUsing(w, f), checks = FM().checks(w, f).filter(function (x) { return x.level === 'error'; });
    function publish() {
      var r1 = dispatch('form/review', { id: f.id }); var ff = FM().form(world(), f.id);
      if (!r1.ok) { setRes({ ok: false, text: r1.error }); return; }
      if (!FM().reviewed(ff)) { setRes({ ok: false, sentBack: true, text: 'The Brand and Compliance Reviewer sent this back: ' + ff.review.reasons.filter(function (x) { return x.level === 'fail'; }).map(function (x) { return x.text; }).join(' ') }); return; }
      var r = dispatch('form/publish', FM().publishPayload(world(), f.id)); setRes(r.ok ? { ok: true, text: 'Published. The Reviewer passed the consent wording.' } : { ok: false, text: r.error });
    }
    return h`<div className="fm-share">
      <p className="fm-sentence">${live ? (changed ? 'This form is live, with changes you have not published.' : 'This form is live.') : (f.status === 'closed' ? 'This form is closed. People who open it see your closed message.' : 'This form is a draft. Nobody can see it yet.')}</p>
      <div className="fm-actions">${!live || changed ? h`<${Btn} kind="primary" disabled=${!!checks.length} onClick=${publish}>${live ? 'Publish changes' : (f.status === 'closed' ? 'Publish again' : 'Publish form')}<//>` : null}
        ${live ? h`<${Btn} onClick=${function () { var r = dispatch('form/close', { id: f.id, slug: f.slug }); setRes(r.ok ? { ok: true, text: 'Closed.' } : { ok: false, text: r.error }); }}>Close the form<//>` : null}
        ${f.status === 'closed' && f.published ? h`<${Btn} onClick=${function () { var r = dispatch('form/restore', FM().restorePayload(world(), f.id)); setRes(r.ok ? { ok: true, text: 'Reopened.' } : { ok: false, text: r.error }); }}>Reopen<//>` : null}
        ${!live ? h`<${Btn} kind="ghost" onClick=${function () { var r = dispatch('form/remove', { id: f.id }); if (r.ok) { memo.sel = null; } else setRes({ ok: false, text: r.error }); }}>Delete<//>` : null}</div>
      ${checks.length ? h`<ul className="fm-err-list" role="alert">${checks.map(function (x, i) { return h`<li key=${i}>${x.text}</li>`; })}</ul>` : null}
      ${res ? h`<p className=${res.ok ? 'fm-ok-line' : 'fm-err'} role=${res.ok ? 'status' : 'alert'}>${res.text}</p>` : null}
      <p className="fm-meta">Publishing a form puts it on a public address. The Brand and Compliance Reviewer checks the permission wording first, and you decide.${f.published ? ' Live version ' + f.published.version + '.' : ''}</p>
      ${preview ? h`<p className="fm-meta">Sample workspace: the address below only previews. Connect a real workspace to publish for real.</p>` : null}
      <${Copy} label="Address" text=${sn.link || 'Create a workspace to get a public address.'} rows=${1} />
      <${MC.ui.Details} id="fm-embed" summary="Put it on your own site"><div className="fm-fs-col"><${Copy} label="Inline (the form appears where you paste it)" text=${sn.inline} /><${Copy} label="Pop-up (after 8 seconds, once a week)" text=${sn.popup} /><${Copy} label="Slide-in (after scrolling half the page)" text=${sn.slidein} />
        <${Copy} label="Plain iframe" text=${sn.iframe} rows=${3} /><p className="fm-meta">The form always sits in a frame from our address, so your page cannot read what people type. Your page can listen: MCForms.on('success', fn).</p></div><//>
      <h4 className="fm-h4">Where it is used</h4>
      ${pages.length ? h`<ul className="fm-what">${pages.map(function (pg) { return pg.siteId ? h`<li key=${pg.siteId + pg.id}>Shown on the page “${pg.title}” (${pg.path}) of the site “${pg.site}”. <button type="button" className="fm-link" onClick=${function () { MC.nav.go('content', { tab: 'sites', siteId: pg.siteId, n: Date.now() }); }}>Open the site</button></li>` : h`<li key=${pg.id}>Shown on the landing page “${pg.title}”.</li>`; })}</ul>` : h`<p className="fm-meta">${live ? 'Not on any page yet. In a site page, add a Form section. The form stays here even if a page is deleted.' : 'Not on any page.'}</p>`}
      <${Connectors} form=${f} w=${w} />
      ${FM().programsFor(w, f).length ? h`<p className="fm-meta">${'Starts: ' + FM().programsFor(w, f).map(function (c) { return c.name; }).join(', ')}</p>` : h`<p className="fm-meta">Nothing starts when someone sends it yet. Ask the Lifecycle Manager to wire a welcome, or add a program in Campaigns that starts when someone “Submits a form”.</p>`}
      <${Btn} size="sm" onClick=${function () { var ph = dispatch('segment/createStatic', { name: 'Sent “' + f.name + '”', source: 'csv', label: 'Sent “' + f.name + '”', ids: Object.keys(FM().subsOf(w, f.id).filter(function (s) { return s.person && s.status !== 'spam' && s.status !== 'deleted'; }).reduce(function (o, s) { o[s.person] = 1; return o; }, {})), rows: 0 }); setRes(ph.ok ? { ok: true, text: 'Saved as an audience: Sent “' + f.name + '”.' } : { ok: false, text: ph.error }); }}>Save the people who sent it as an audience<//>
      ${f.review ? h`<p className="fm-meta">Reviewer: ${f.review.verdict === 'pass' ? 'passed' : 'sent back'} version ${f.review.ver}${FM().reviewed(f) ? '' : ' (the wording has changed since)'}.</p>` : null}
    </div>`;
  }

  /* ---------------- one form ---------------- */
  var TABS = [['build', 'Build'], ['responses', 'Responses'], ['results', 'Results'], ['share', 'Share']];
  function FormPage(p) {
    var f = p.form, w = world(), c = FM().counts(w, f.id), tab = p.tab;
    var tone = f.status === 'live' ? (FM().changedSincePublish(f) ? 'warn' : 'good') : 'neutral';
    return h`<section className="fm-form" aria-label=${'Form ' + f.name}>
      <header className="fm-head"><div><h3 className="fm-h3">${f.name}</h3>${MC.ui && MC.ui.AskButton ? h`<${MC.ui.AskButton} object=${{ kind: 'form', id: f.id }} label="Ask" />` : null}
        <p className="fm-meta">${f.status === 'live' ? 'Live' : (f.status === 'closed' ? 'Closed' : 'Draft')}${f.author && String(f.author).indexOf('agent:') === 0 ? ' ' + DOT + ' drafted by the Designer' : ''}${c.fresh ? ' ' + DOT + ' ' + c.fresh + ' new' : ''}</p></div>
        <${Pill} tone=${tone}>${f.status === 'live' ? (FM().changedSincePublish(f) ? 'Live, with unpublished changes' : 'Live') : (f.status === 'closed' ? 'Closed' : 'Draft')}<//></header>
      <div className="fm-tabs" role="tablist" aria-label="Form sections">${TABS.map(function (t) { return h`<button key=${t[0]} type="button" role="tab" id=${'fm-tab-' + t[0]} aria-selected=${tab === t[0] ? 'true' : 'false'} aria-controls="fm-panel" className=${cx('fm-tab', tab === t[0] && 'is-on')} onClick=${function () { p.onTab(t[0]); }}>${t[1]}${t[0] === 'responses' && c.submits ? ' (' + c.submits + ')' : ''}</button>`; })}</div>
      <div id="fm-panel" role="tabpanel" aria-labelledby=${'fm-tab-' + tab}>${tab === 'build' ? h`<${Builder} key=${f.id} form=${f} />` : tab === 'responses' ? h`<${Responses} key=${f.id} form=${f} />` : tab === 'results' ? h`<${Results} key=${f.id} form=${f} />` : h`<${Share} key=${f.id} form=${f} />`}</div>
    </section>`;
  }

  /* ---------------- start a form ---------------- */
  function Creator(p) {
    var React = R(), ts = React.useState(memo.brief || ''), text = ts[0], setText = ts[1], ds = React.useState(null), draft = ds[0], setDraft = ds[1], ms = React.useState(''), msg = ms[0], setMsg = ms[1], w = world();
    function use(d) { var body = Object.assign({}, d); delete body.notes; var r = dispatch('form/create', { form: body }); if (r.ok) { memo.sel = (r.created && r.created[0]) || null; memo.tab = 'build'; memo.creating = false; p.onDone(); } else setMsg(r.error); }
    return h`<section className="fm-create" aria-label="Start a form">
      <label className="fm-f"><span>Describe the form you need</span><textarea className="fm-in" rows="2" id="fm-brief" value=${text} maxLength=${300} placeholder="A lead form for the gift guide, with first name and interests" onChange=${function (e) { setText(e.target.value); memo.brief = e.target.value; }}></textarea></label>
      <div className="fm-actions"><${Btn} kind="primary" disabled=${text.trim().length < 6} onClick=${function () { setDraft(FM().fromBrief(w, text)); setMsg(''); }}>Draft it<//><${Btn} kind="ghost" onClick=${function () { memo.creating = false; p.onDone(); }}>Cancel<//></div>
      ${draft ? h`<div className="fm-draft" role="group" aria-label="Draft form"><p className="fm-draft-line"><strong>Designer</strong> drafted “${draft.name}”: ${draft.fields.map(function (x) { return x.label; }).join(', ')}.</p>
        <ul className="fm-what">${draft.notes.map(function (n, i) { return h`<li key=${i}>${n}</li>`; })}<li>Permission wording: “${draft.consent.text}” (the Reviewer checks it again before it goes live)</li></ul>
        <div className="fm-actions"><${Btn} kind="primary" onClick=${function () { use(draft); }}>Use this draft<//><${Btn} kind="ghost" onClick=${function () { setDraft(null); }}>Not this<//></div></div>` : null}
      <h4 className="fm-h4">Or start from a template</h4>
      <ul className="fm-tpl">${FM().TEMPLATES.map(function (t) { return h`<li key=${t.id}><button type="button" className="fm-tpl-b" onClick=${function () { use(FM().fromTemplate(w, t.id)); }}><strong>${t.name}</strong><span className="fm-meta">${t.note}</span></button></li>`; })}</ul>
      ${msg ? h`<p className="fm-err" role="alert">${msg}</p>` : null}</section>`;
  }

  /* P9-C (G-4): the Designer's proposal with its numbers and one decision, inline: the drop-off, the predicted lift and Approve. */
  function Proposal(p) {
    var React = R(), ms = React.useState(''), msg = ms[0], setMsg = ms[1], f = p.lead.form, x = p.lead.field, a = FM().analytics(p.w, f.id, 30), leave = Math.round((x.leaveRate || 0) * 100);
    var lift = Math.round(a.submits * (x.leaveRate || 0) * 0.5);
    function approve() { var r = dispatch('form/update', { id: f.id, patch: p.patch }); if (r.ok) { setMsg('Done: “' + x.label + '” is out of the form. Publish it from Share when you are ready. Undo is in the log.'); p.onDone(); } else setMsg(r.error); }
    return h`<section className="fm-prop" id="fm-prop" aria-label="The Designer proposes">
      <div><strong>Designer proposes: take “${x.label}” out of “${f.name}”</strong>
        <p className="fm-meta">${leave}% of the people who reach it leave there (${x.reached} reached it, ${x.filled} filled it in). About ${lift} more ${lift === 1 ? 'person' : 'people'} a month would finish. An estimate from this form's own drop-off, not a promise.</p>
        <div className="fm-dropbar" role="img" aria-label=${leave + ' percent leave at this question'}><span style=${{ width: Math.min(100, leave) + '%' }}></span></div></div>
      <div className="fm-actions"><${Btn} kind="primary" size="sm" id="fm-prop-approve" onClick=${approve}>Approve<//><${Btn} kind="ghost" size="sm" onClick=${function () { memo.sel = f.id; memo.tab = 'results'; p.onDone(); }}>See the results<//></div>
      ${msg ? h`<p className="fm-ok-line" role="status">${msg}</p>` : null}</section>`;
  }
  /* ---------------- the page ---------------- */
  function Forms(p) {
    var React = R(), ks = React.useState(0), setKick = ks[1];
    var forms = MC.hooks.useSelect(function (x) { return x && x.forms; });
    var w = forms ? world() : null;
    if (!w) return h`<p className="fm-meta">Loading${ELL}</p>`;
    var list = FM().forms(w), sum = FM().summary(w), focus = (p && p.focus) || {};
    if (focus.new && !memo._newSeen) { memo._newSeen = true; memo.creating = true; }
    if (focus.formId && focus.formId !== memo._focusSeen) { memo._focusSeen = focus.formId; memo.sel = focus.formId; if (focus.tab) memo.tab = focus.tab; }
    var sel = list.filter(function (x) { return x.id === memo.sel; })[0] || list[0] || null;
    function again() { setKick(function (k) { return k + 1; }); }
    var lead = sum.lead, patch = lead ? FM().shortenPatch(lead.form, lead.field.field) : null;
    var creating = !!memo.creating;
    return h`<div className="fm">
      <p className="fm-sentence" id="fm-sentence">${creating ? 'Start a new form. It opens on its own; your other forms are untouched.' : sum.text}</p>
      ${creating ? null : h`<div className="fm-actions"><${Btn} kind="primary" onClick=${function () { memo.creating = true; again(); }}>New form<//></div>`}
      ${!creating && lead && patch ? h`<${Proposal} lead=${lead} patch=${patch} w=${w} onDone=${again} />` : null}
      <div className="fm-layout">
      ${list.length ? h`<div className="fm-list" role="list" aria-label="Forms">${list.map(function (x) {
        var on = !creating && sel && sel.id === x.id, c = FM().counts(w, x.id);
        return h`<button key=${x.id} type="button" role="listitem" className=${cx('fm-row', on && 'is-on')} aria-current=${on ? 'true' : null} onClick=${function () { memo.creating = false; memo.sel = x.id; again(); }}><span className="fm-row-t">${x.name}</span><span className="fm-row-s">${x.status === 'live' ? 'Live' : (x.status === 'closed' ? 'Closed' : 'Draft')}${c.submits ? ' ' + DOT + ' ' + c.submits : ''}</span></button>`;
      })}</div>` : null}
      <div className="fm-main">${creating ? h`<${Creator} onDone=${again} />` : (sel ? h`<${FormPage} key=${sel.id} form=${sel} tab=${memo.tab} onTab=${function (t) { memo.tab = t; again(); }} />` : null)}</div></div>
    </div>`;
  }
  MC.views.forms = Forms;
  MC.views.formsPreview = TryForm;

  FM().ui = memo;   // the Library type (js/core/forms.js) opens and creates through this
  MC.forms.openCreator = function () { memo.creating = true; memo._newSeen = true; if (MC.nav && MC.nav.go) MC.nav.go('content', { tab: 'forms', new: true }); };
})();
