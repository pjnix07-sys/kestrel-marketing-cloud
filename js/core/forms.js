/* Marketing Cloud - MC.forms: forms as data (P8-C; docs/research/forms.md). A form is a door into a person: one submit identifies the person,
   records the consent with the exact words they saw, fills what we did not know, fires a form_submitted event and keeps the answers.
   world.forms = { byId, order, ver, subs, seen, stats }   the definitions (draft, live, closed) and, in the SAMPLE workspace, what visitors did (subs, stats).
                                                            A real workspace keeps responses on the server (GET /api/forms/:id/submissions). In the replay digest.
   The rules between FORMLOGIC:BEGIN and FORMLOGIC:END are byte-identical to server/src/formlogic.js (tools/p8c-test.js checks it), so the builder, the
   visitor's browser and the server validate, show, hide and require the same way. Pure helpers here; every change is a logged catalog action:
     form/create {form, restoreId?} | form/update {id, patch} | form/review {id} | form/publish {id, slug, snapshot} | form/close {id, slug}
     form/restore {id, slug, snapshot} | form/remove {id} | form/submit {formId, answers, consent, meta, test?} | form/handle {formId, ids, status}
   The server publishes from the log: form/publish, form/restore and form/close are what GET /f/:ws/:slug reads (server/src/forms.js). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var FM = MC.forms = MC.forms || {};
  var assign = Object.assign;

/* FORMLOGIC:BEGIN */
var FL = {};
(function (FL) {
  var CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u2028\u2029]/g;
  FL.LIMITS = { fields: 100, pages: 50, options: 40, label: 120, help: 200, placeholder: 80, name: 60, text: 500, area: 5000, answers: 2000000, rules: 40, conds: 8, then: 6, title: 80, thanks: 300, consentText: 600, url: 300, hidden: 300 };
  FL.SIMPLE_TYPES = ['text', 'textarea', 'email', 'phone', 'number', 'date', 'select', 'radio', 'checkboxes', 'checkbox', 'rating', 'heading', 'paragraph', 'hidden'];
  FL.DETAIL_TYPES = ['name', 'address', 'time', 'scale', 'slider', 'file', 'signature', 'table', 'pagebreak'];
  FL.TYPES = FL.SIMPLE_TYPES.concat(FL.DETAIL_TYPES);
  FL.TYPE_LABEL = { text: 'Short text', textarea: 'Long text', email: 'Email', phone: 'Phone', number: 'Number', date: 'Date', select: 'Dropdown', radio: 'Single choice', checkboxes: 'Multiple choice',
    checkbox: 'Checkbox', rating: 'Rating', heading: 'Heading', paragraph: 'Paragraph', hidden: 'Hidden field', name: 'Name', address: 'Address', time: 'Time', scale: 'Scale', slider: 'Slider',
    file: 'File upload', signature: 'Signature', table: 'Input table', pagebreak: 'New page' };
  FL.DISPLAY = { heading: 1, paragraph: 1, pagebreak: 1 };            // show something, collect nothing
  FL.CHOICE = { select: 1, radio: 1, checkboxes: 1 };
  FL.HIDDEN_SOURCES = ['param', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'referrer', 'page', 'campaign', 'message', 'goal', 'fixed'];
  FL.OPS = ['is', 'isnt', 'contains', 'starts', 'empty', 'filled', 'gt', 'lt', 'before', 'after'];
  FL.OP_LABEL = { is: 'is', isnt: 'is not', contains: 'contains', starts: 'starts with', empty: 'is empty', filled: 'is filled', gt: 'is greater than', lt: 'is less than', before: 'is before', after: 'is after' };
  FL.ACTIONS = ['show', 'hide', 'require', 'optional', 'showPage', 'hidePage', 'skipTo', 'set', 'confirm'];
  FL.ACTION_LABEL = { show: 'Show', hide: 'Hide', require: 'Require', optional: 'Make optional', showPage: 'Show page', hidePage: 'Hide page', skipTo: 'Skip to page', set: 'Set value', confirm: 'Change thank-you' };
  FL.MESSAGES = { required: 'This is needed.', email: 'Use an address like name@example.com.', phone: 'Use a phone number with the country code, like +1 555 010 0199.', number: 'Use a number.',
    min: 'That is too low.', max: 'That is too high.', length: 'That is too long.', pattern: 'That is not in the right shape.', option: 'Pick one of the choices.', date: 'Use a real date.',
    range: 'That date is outside the allowed range.', file: 'Choose a file within the limits.', consent: 'Tick the box so we can send you messages, or leave this form.', format: 'That does not look right.' };
  FL.STRING_TYPES = { text: 1, textarea: 1, email: 1, phone: 1, select: 1, radio: 1, date: 1, time: 1, hidden: 1, signature: 1, name: 1, address: 1, file: 1, number: 1, rating: 1, scale: 1, slider: 1, checkbox: 1, checkboxes: 1, table: 1 };

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  FL.str = str;
  // Plain text: control characters out, tidy space, no markup survives because every output is escaped at the edge too.
  FL.txt = function (v, max, keepLines) {
    var s = str(v).replace(CTRL, ' ');
    s = keepLines ? s.replace(/[ \t]+/g, ' ').replace(/\r\n?/g, '\n').trim() : s.replace(/\s+/g, ' ').trim();
    return max ? s.slice(0, max) : s;
  };
  FL.slugify = function (s) { var t = str(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/g, ''); return t || 'form'; };
  FL.keyify = function (s) { var t = str(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40); return t || 'field'; };
  FL.SLUG_RE = /^[a-z0-9][a-z0-9-]{0,59}$/;
  FL.NAME_RE = /^[a-z][a-z0-9_]{0,39}$/;
  FL.EMAIL_RE = /^[^\s@<>()\[\]\\,;:"]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
  FL.HTTPS_RE = /^https:\/\/[A-Za-z0-9][A-Za-z0-9.-]*(:\d{1,5})?([\/?#][^\s<>"'`\\]*)?$/;
  // Email: trim, Unicode-normalise, lower-case. Plus-addressing is kept (a+b@x is a different address from a@x).
  FL.normEmail = function (v) { var s = str(v).trim(); try { s = s.normalize('NFKC'); } catch (e) { /* old engine */ } return s.toLowerCase(); };
  // Phone to E.164: keep digits and a leading +; 8 to 15 digits; a number with no country code gets +1 only when it is a 10 digit US number.
  FL.normPhone = function (v) {
    var s = str(v).trim(), plus = s.charAt(0) === '+', d = s.replace(/\D/g, '');
    if (!plus && d.length === 10) d = '1' + d;
    else if (!plus && d.length === 11 && d.charAt(0) === '1') d = d;
    else if (!plus) return null;
    return d.length >= 8 && d.length <= 15 ? '+' + d : null;
  };
  function isDate(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (!m) return false; var y = +m[1], mo = +m[2], d = +m[3], dim = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; return mo >= 1 && mo <= 12 && d >= 1 && d <= dim[mo - 1]; }
  FL.isDate = isDate;
  function nid(used, p) { var n = 1; while (used[p + n]) n++; return p + n; }

  /* ---------------- fields ---------------- */
  // Clean one field from untrusted input; returns a complete field. Unknown keys are dropped.
  FL.cleanField = function (f, used, names) {
    var L = FL.LIMITS; f = isObj(f) ? f : {};
    var type = FL.TYPES.indexOf(f.type) >= 0 ? f.type : 'text';
    var id = typeof f.id === 'string' && /^f\d{1,3}$/.test(f.id) && !used[f.id] ? f.id : nid(used, 'f'); used[id] = 1;
    var label = FL.txt(f.label, L.label), base = FL.NAME_RE.test(str(f.name)) ? f.name : FL.keyify(label || type);
    if (!/^[a-z]/.test(base)) base = 'f_' + base;
    var name = base.slice(0, 40), n = 2; while (names[name]) name = base.slice(0, 36) + '_' + (n++);
    if (!FL.DISPLAY[type]) names[name] = 1;
    var o = { id: id, type: type, name: name, label: label, help: FL.txt(f.help, L.help), placeholder: FL.txt(f.placeholder, L.placeholder), required: !!f.required && !FL.DISPLAY[type] && type !== 'hidden',
      width: f.width === 'half' ? 'half' : 'full', map: FL.NAME_RE.test(str(f.map)) ? f.map : '' };
    if (FL.CHOICE[type]) {
      o.options = (Array.isArray(f.options) ? f.options : []).slice(0, L.options).map(function (x) { var lab = FL.txt(isObj(x) ? x.label : x, L.label); return { value: FL.txt(isObj(x) && x.value !== undefined ? x.value : lab, 80), label: lab }; }).filter(function (x) { return x.label && x.value; });
      if (!o.options.length) o.options = [{ value: 'Option 1', label: 'Option 1' }];
    }
    if (type === 'number' || type === 'rating' || type === 'scale' || type === 'slider') {
      var dmin = type === 'rating' ? 1 : (type === 'scale' || type === 'slider' ? 0 : null), dmax = type === 'rating' ? 5 : (type === 'scale' ? 10 : (type === 'slider' ? 100 : null));
      o.min = typeof f.min === 'number' && isFinite(f.min) ? f.min : dmin; o.max = typeof f.max === 'number' && isFinite(f.max) ? f.max : dmax;
    }
    if (type === 'text' || type === 'textarea') o.maxLength = typeof f.maxLength === 'number' && f.maxLength >= 1 && f.maxLength <= (type === 'text' ? L.text : L.area) ? Math.floor(f.maxLength) : (type === 'text' ? L.text : 2000);
    if (type === 'text' || type === 'textarea' || type === 'phone') { var pt = str(f.pattern).slice(0, 120); try { if (pt) new RegExp(pt); o.pattern = pt; } catch (e) { o.pattern = ''; } }
    if (type === 'date') { o.minDate = isDate(str(f.minDate)) ? f.minDate : ''; o.maxDate = isDate(str(f.maxDate)) ? f.maxDate : ''; }
    if (type === 'hidden') { o.source = FL.HIDDEN_SOURCES.indexOf(f.source) >= 0 ? f.source : 'fixed'; o.value = FL.txt(f.value, L.hidden); if (o.source === 'param' && !o.value) o.value = o.name; }
    if (type === 'heading' || type === 'paragraph') o.label = FL.txt(f.label, type === 'heading' ? L.label : 400);
    if (type === 'file') { o.accept = FL.txt(f.accept, 80); o.maxMb = typeof f.maxMb === 'number' && f.maxMb > 0 && f.maxMb <= 10 ? f.maxMb : 10; }
    if (type === 'table') { o.columns = (Array.isArray(f.columns) ? f.columns : ['Item', 'Quantity']).slice(0, 6).map(function (c) { return FL.txt(c, 40); }).filter(Boolean); if (!o.columns.length) o.columns = ['Item']; o.rows = typeof f.rows === 'number' && f.rows >= 1 && f.rows <= 10 ? Math.floor(f.rows) : 3; }
    if (f.progressive === true && type !== 'email') o.progressive = true;       // asked only until we know the answer (never the email)
    if (f.default !== undefined && !FL.CHOICE[type] && type !== 'hidden') o.default = FL.txt(f.default, 200);
    if (typeof f.prefill === 'boolean' && !FL.DISPLAY[type] && type !== 'hidden' && (f.prefill === false || o.map)) o.prefill = f.prefill;     // undefined means on for a mapped field (the old behaviour); only an explicit false turns it off
    return o;
  };
  // The built-in consent block. Never ticked for the person (checked is always false when saved; the Reviewer fails a form that says otherwise).
  FL.cleanConsent = function (c) {
    var L = FL.LIMITS; c = isObj(c) ? c : {};
    var ch = (Array.isArray(c.channels) ? c.channels : ['email']).filter(function (x, i, a) { return (x === 'email' || x === 'sms') && a.indexOf(x) === i; });
    var sms = isObj(c.sms) ? c.sms : {};
    return { enabled: c.enabled !== false, purpose: 'marketing', channels: ch.length ? ch : ['email'], topics: (Array.isArray(c.topics) ? c.topics : []).map(function (t) { return FL.keyify(t); }).slice(0, 12),
      text: FL.txt(c.text, L.consentText), privacyUrl: FL.HTTPS_RE.test(str(c.privacyUrl)) ? str(c.privacyUrl).slice(0, L.url) : '', sender: FL.txt(c.sender, 80), lawful: ['consent', 'legitimate_interest', 'contract'].indexOf(c.lawful) >= 0 ? c.lawful : 'consent',
      preTicked: c.preTicked === true, required: c.required === true, doubleOptIn: c.doubleOptIn === true, smsText: FL.txt(sms.text !== undefined ? sms.text : c.smsText, L.consentText), countries: (Array.isArray(c.countries) ? c.countries : []).map(function (x) { return FL.txt(x, 2).toUpperCase(); }).filter(function (x) { return x.length === 2; }).slice(0, 60) };
  };
  FL.DEFAULT_CONSENT_TEXT = 'Yes, email me offers and news. I can unsubscribe at any time.';
  FL.DEFAULT_SMS_TEXT = 'Yes, text me offers. Message and data rates may apply. Reply STOP to opt out.';

  /* ---------------- pages ---------------- */
  // Pages split at every pagebreak field: [{ id, title, fields: [field] }]. A form always has at least one page.
  FL.pages = function (form) {
    var pages = [{ id: 'p1', title: '', fields: [] }], n = 1;
    (form.fields || []).forEach(function (f) {
      if (f.type === 'pagebreak') { n++; pages.push({ id: 'p' + n, breakId: f.id, title: f.label || '', fields: [] }); }
      else pages[pages.length - 1].fields.push(f);
    });
    return pages;
  };

  /* ---------------- rules ---------------- */
  FL.cleanRules = function (rules, fields) {
    var L = FL.LIMITS, ids = {}, pageIds = { p1: 1 }, n = 1;
    fields.forEach(function (f) { ids[f.id] = f; if (f.type === 'pagebreak') pageIds['p' + (++n)] = 1; });
    var used = {}, out = [];
    (Array.isArray(rules) ? rules : []).slice(0, L.rules).forEach(function (r) {
      if (!isObj(r)) return;
      var conds = (Array.isArray(r.conds) ? r.conds : []).slice(0, L.conds).map(function (c) { return isObj(c) && ids[c.field] && FL.OPS.indexOf(c.op) >= 0 ? { field: c.field, op: c.op, value: FL.txt(c.value, 200) } : null; }).filter(Boolean);
      var then = (Array.isArray(r.then) ? r.then : []).slice(0, L.then).map(function (a) {
        if (!isObj(a) || FL.ACTIONS.indexOf(a.do) < 0) return null;
        if (a.do === 'show' || a.do === 'hide' || a.do === 'require' || a.do === 'optional') return ids[a.target] && !FL.DISPLAY[ids[a.target].type] || (ids[a.target] && (a.do === 'show' || a.do === 'hide')) ? { do: a.do, target: a.target } : null;
        if (a.do === 'showPage' || a.do === 'hidePage' || a.do === 'skipTo') return pageIds[a.target] ? { do: a.do, target: a.target } : null;
        if (a.do === 'set') return ids[a.target] && !FL.DISPLAY[ids[a.target].type] ? { do: 'set', target: a.target, value: FL.txt(a.value, 200) } : null;
        var kind = a.kind === 'redirect' ? 'redirect' : 'message', val = kind === 'redirect' ? (FL.HTTPS_RE.test(str(a.value)) ? str(a.value).slice(0, FL.LIMITS.url) : '') : FL.txt(a.value, FL.LIMITS.thanks);
        return val ? { do: 'confirm', kind: kind, value: val } : null;
      }).filter(Boolean);
      if (!conds.length || !then.length) return;
      var id = typeof r.id === 'string' && /^r\d{1,3}$/.test(r.id) && !used[r.id] ? r.id : nid(used, 'r'); used[id] = 1;
      out.push({ id: id, name: FL.txt(r.name, 80), mode: r.mode === 'any' ? 'any' : 'all', conds: conds, then: then });
    });
    return out;
  };
  function answerOf(a, id) { var v = a ? a[id] : undefined; return v === undefined || v === null ? '' : v; }
  function toNum(v) { if (typeof v === 'number') return v; var s = str(v).trim(); return s !== '' && isFinite(+s) ? +s : NaN; }
  function lowers(v) { return Array.isArray(v) ? v.map(function (x) { return str(x).toLowerCase(); }) : [str(v).toLowerCase()]; }
  // One condition against the answers (keyed by field id).
  FL.test = function (c, answers) {
    var v = answerOf(answers, c.field), want = str(c.value);
    var filled = Array.isArray(v) ? v.length > 0 : (typeof v === 'object' ? Object.keys(v).length > 0 : str(v).trim() !== '');
    switch (c.op) {
      case 'filled': return filled;
      case 'empty': return !filled;
      case 'is': return lowers(v).indexOf(want.toLowerCase()) >= 0;
      case 'isnt': return lowers(v).indexOf(want.toLowerCase()) < 0;
      case 'contains': return lowers(v).some(function (x) { return x.indexOf(want.toLowerCase()) >= 0; });
      case 'starts': return lowers(v).some(function (x) { return x.indexOf(want.toLowerCase()) === 0; });
      case 'gt': return !isNaN(toNum(v)) && !isNaN(toNum(want)) && toNum(v) > toNum(want);
      case 'lt': return !isNaN(toNum(v)) && !isNaN(toNum(want)) && toNum(v) < toNum(want);
      case 'before': return isDate(str(v)) && isDate(want) && str(v) < want;
      case 'after': return isDate(str(v)) && isDate(want) && str(v) > want;
    }
    return false;
  };
  FL.ruleHolds = function (r, answers) { var res = r.conds.map(function (c) { return FL.test(c, answers); }); return r.mode === 'any' ? res.some(Boolean) : res.every(Boolean); };
  // What the rules say for these answers: { hidden: {fieldId: true}, required: {fieldId: true|false}, pagesHidden: {pageId: true}, skipTo: pageId|null, values: {fieldId: v}, confirm: {kind, value}|null }.
  // A field that a "show" rule points at is hidden until one of those rules holds. Rules that set values run up to three passes, so a set value can open another rule.
  FL.evaluate = function (form, answers) {
    var rules = form.rules || [], a = {}, k, pass, out;
    Object.keys(answers || {}).forEach(function (x) { a[x] = answers[x]; });
    for (pass = 0; pass < 3; pass++) {
      out = { hidden: {}, required: {}, pagesHidden: {}, skipTo: null, values: {}, confirm: null };
      var shown = {}, gated = {}, pageShown = {}, pageGated = {};
      rules.forEach(function (r) {
        r.then.forEach(function (t) { if (t.do === 'show') gated[t.target] = 1; if (t.do === 'showPage') pageGated[t.target] = 1; });
      });
      rules.forEach(function (r) {
        var on = FL.ruleHolds(r, a);
        r.then.forEach(function (t) {
          if (t.do === 'show') { if (on) shown[t.target] = 1; }
          else if (!on) return;
          else if (t.do === 'hide') out.hidden[t.target] = true;
          else if (t.do === 'require') out.required[t.target] = true;
          else if (t.do === 'optional') out.required[t.target] = false;
          else if (t.do === 'hidePage') out.pagesHidden[t.target] = true;
          else if (t.do === 'skipTo') out.skipTo = out.skipTo || t.target;
          else if (t.do === 'set') out.values[t.target] = t.value;
          else if (t.do === 'confirm') out.confirm = { kind: t.kind, value: t.value };
        });
        r.then.forEach(function (t) { if (t.do === 'showPage' && on) pageShown[t.target] = 1; });
      });
      Object.keys(gated).forEach(function (id) { if (!shown[id]) out.hidden[id] = true; });
      Object.keys(pageGated).forEach(function (id) { if (!pageShown[id]) out.pagesHidden[id] = true; });
      var changed = false;
      Object.keys(out.values).forEach(function (id) { if (!out.hidden[id] && str(a[id]) !== out.values[id]) { a[id] = out.values[id]; changed = true; } });
      if (!changed) break;
    }
    // fields on a hidden page are hidden too
    var pages = FL.pages(form);
    pages.forEach(function (p) { if (out.pagesHidden[p.id]) p.fields.forEach(function (f) { out.hidden[f.id] = true; }); });
    out.answers = a;
    return out;
  };
  // The fields a visitor is asked, in order, after the rules ran.
  FL.visible = function (form, answers) {
    var ev = FL.evaluate(form, answers);
    return (form.fields || []).filter(function (f) { return f.type !== 'pagebreak' && !ev.hidden[f.id]; });
  };

  /* ---------------- validation ---------------- */
  // Checks one answer against its field. Returns { key: 'required'|... } or { value } with the cleaned value.
  FL.checkField = function (f, raw, required) {
    var t = f.type, v = raw, s;
    if (FL.DISPLAY[t]) return { value: undefined };
    var empty = v === undefined || v === null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length) || (t === 'checkbox' && (v === false || v === 'false' || v === 'off' || v === ''));
    if (empty) return required ? { key: 'required' } : { value: t === 'checkbox' ? false : (t === 'checkboxes' ? [] : '') };
    if (t === 'checkbox') return { value: true };
    if (t === 'checkboxes') {
      var arr = (Array.isArray(v) ? v : [v]).map(function (x) { return str(x); }), vals = f.options.map(function (o) { return o.value; });
      for (var i = 0; i < arr.length; i++) if (vals.indexOf(arr[i]) < 0) return { key: 'option' };
      return { value: arr.filter(function (x, k) { return arr.indexOf(x) === k; }) };
    }
    if (Array.isArray(v) || isObj(v)) { if (t !== 'table' && t !== 'name' && t !== 'address') return { key: 'format' }; }
    if (t === 'table') {
      var rows = Array.isArray(v) ? v.slice(0, 10) : [];
      return { value: rows.map(function (r) { return (Array.isArray(r) ? r : []).slice(0, 6).map(function (c) { return FL.txt(c, 120); }); }) };
    }
    if (t === 'name' || t === 'address') {
      var o = isObj(v) ? v : {}, outv = {}; Object.keys(o).slice(0, 8).forEach(function (k) { outv[FL.keyify(k)] = FL.txt(o[k], 120); });
      return { value: outv };
    }
    s = typeof v === 'number' ? String(v) : (typeof v === 'string' ? v : '');
    if (typeof v !== 'string' && typeof v !== 'number') return { key: 'format' };
    s = t === 'textarea' ? FL.txt(s, FL.LIMITS.area, true) : FL.txt(s, FL.LIMITS.text);
    if (t === 'email') { s = FL.normEmail(s); return FL.EMAIL_RE.test(s) && s.length <= 254 ? { value: s } : { key: 'email' }; }
    if (t === 'phone') { var p = FL.normPhone(s); if (!p) return { key: 'phone' }; if (f.pattern) { try { if (!new RegExp(f.pattern).test(s)) return { key: 'pattern' }; } catch (e) { /* ignore */ } } return { value: p }; }
    if (t === 'number' || t === 'rating' || t === 'scale' || t === 'slider') {
      var n = toNum(s); if (isNaN(n)) return { key: 'number' };
      if (typeof f.min === 'number' && n < f.min) return { key: 'min' };
      if (typeof f.max === 'number' && n > f.max) return { key: 'max' };
      if (t === 'rating' && Math.floor(n) !== n) return { key: 'number' };
      return { value: n };
    }
    if (t === 'date') {
      if (!isDate(s)) return { key: 'date' };
      if ((f.minDate && s < f.minDate) || (f.maxDate && s > f.maxDate)) return { key: 'range' };
      return { value: s };
    }
    if (t === 'time') return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? { value: s } : { key: 'format' };
    if (t === 'select' || t === 'radio') return f.options.some(function (o) { return o.value === s; }) ? { value: s } : { key: 'option' };
    if (t === 'file') return { value: FL.txt(s, 120) };                         // metadata only: the file name
    if (t === 'hidden') return { value: FL.txt(s, FL.LIMITS.hidden) };
    if (t === 'signature') return { value: FL.txt(s, 120) };
    if ((t === 'text' || t === 'textarea') && f.maxLength && s.length > f.maxLength) return { key: 'length' };
    if (f.pattern) { try { if (!new RegExp(f.pattern).test(s)) return { key: 'pattern' }; } catch (e) { /* ignore */ } }
    return { value: s };
  };
  // Validate a whole submission. answers is keyed by field NAME (what a visitor's browser sends). Returns
  // { ok, errors: {name: key}, values: {name: cleaned}, byId: {fieldId: cleaned}, dropped: [names answered while hidden], confirm }.
  FL.validate = function (form, answersByName) {
    var byId = {}, fields = (form.fields || []);
    fields.forEach(function (f) { if (!FL.DISPLAY[f.type] && answersByName && answersByName[f.name] !== undefined) byId[f.id] = answersByName[f.name]; });
    var ev = FL.evaluate(form, byId), errors = {}, values = {}, clean = {}, dropped = [];
    fields.forEach(function (f) {
      if (FL.DISPLAY[f.type]) return;
      var raw = ev.answers[f.id];
      if (ev.hidden[f.id]) { if (answersByName && answersByName[f.name] !== undefined && str(answersByName[f.name]) !== '') dropped.push(f.name); return; }
      var req = ev.required[f.id] !== undefined ? ev.required[f.id] : !!f.required;
      var r = FL.checkField(f, raw, req);
      if (r.key) errors[f.name] = r.key; else { values[f.name] = r.value; clean[f.id] = r.value; }
    });
    return { ok: !Object.keys(errors).length, errors: errors, values: values, byId: clean, dropped: dropped, confirm: ev.confirm, eval: ev };
  };

  /* ---------------- the whole form ---------------- */
  FL.cleanForm = function (src) {
    var L = FL.LIMITS; src = isObj(src) ? src : {};
    var used = {}, names = {}, fields = (Array.isArray(src.fields) ? src.fields : []).slice(0, L.fields).map(function (f) { return FL.cleanField(f, used, names); });
    var pages = 1; fields.forEach(function (f) { if (f.type === 'pagebreak') pages++; });
    var cs = isObj(src.confirmation) ? src.confirmation : {};
    var fu = isObj(src.followUp) ? src.followUp : {};
    var st = isObj(src.settings) ? src.settings : {};
    var th = isObj(src.theme) ? src.theme : {};
    var pr = isObj(src.progressive) ? src.progressive : {};
    var emb = isObj(src.embed) ? src.embed : {};
    var tr = isObj(src.translations) ? src.translations : {};
    var translations = {};
    Object.keys(tr).slice(0, 6).forEach(function (lang) { if (!/^[a-z]{2}(-[A-Z]{2})?$/.test(lang) || !isObj(tr[lang])) return; var o = {}; Object.keys(tr[lang]).slice(0, 200).forEach(function (k) { if (/^[a-z0-9_]{1,50}$/.test(k)) o[k] = FL.txt(tr[lang][k], 300); }); translations[lang] = o; });
    return {
      title: FL.txt(src.title, L.title), intro: FL.txt(src.intro, 300),
      fields: fields, pageCount: Math.min(pages, L.pages), rules: FL.cleanRules(src.rules, fields), consent: FL.cleanConsent(src.consent),
      confirmation: { kind: cs.kind === 'redirect' ? 'redirect' : 'message', message: FL.txt(cs.message, L.thanks) || 'Thanks, you are on the list.', url: FL.HTTPS_RE.test(str(cs.url)) ? str(cs.url).slice(0, L.url) : '', button: FL.txt(cs.button, 30) },
      followUp: { welcome: fu.welcome === true, journeyId: FL.txt(fu.journeyId, 60), notifyEmail: FL.EMAIL_RE.test(str(fu.notifyEmail)) ? FL.normEmail(fu.notifyEmail) : '', autoreplySubject: FL.txt(fu.autoreplySubject, 120), autoreplyBody: FL.txt(fu.autoreplyBody, 1000, true) },
      settings: { presentation: ['auto', 'steps', 'page'].indexOf(st.presentation) >= 0 ? st.presentation : 'auto', submitLabel: FL.txt(st.submitLabel, 30) || 'Sign me up', limit: typeof st.limit === 'number' && st.limit >= 1 && st.limit <= 1000000 ? Math.floor(st.limit) : null,
        closeAt: /^\d{4}-\d{2}-\d{2}$/.test(str(st.closeAt)) ? st.closeAt : '', closedMessage: FL.txt(st.closedMessage, 200) || 'This form is closed.', retentionDays: typeof st.retentionDays === 'number' && st.retentionDays >= 1 && st.retentionDays <= 3650 ? Math.floor(st.retentionDays) : 365,
        writeRule: st.writeRule === 'overwrite' ? 'overwrite' : 'blanks', progress: st.progress === 'none' ? 'none' : 'bar', language: /^[a-z]{2}(-[A-Z]{2})?$/.test(str(st.language)) ? st.language : 'en', goalTarget: typeof st.goalTarget === 'number' && st.goalTarget >= 1 && st.goalTarget <= 1000000 ? Math.floor(st.goalTarget) : null },
      theme: { accent: /^#[0-9a-fA-F]{6}$/.test(str(th.accent)) ? th.accent.toLowerCase() : '#1f5c46', radius: typeof th.radius === 'number' && th.radius >= 0 && th.radius <= 16 ? Math.round(th.radius) : 2, font: th.font === 'serif' ? 'serif' : 'sans', dark: th.dark === false ? false : true },
      progressive: { enabled: pr.enabled === true, perVisit: typeof pr.perVisit === 'number' && pr.perVisit >= 1 && pr.perVisit <= 10 ? Math.floor(pr.perVisit) : 2 },
      embed: { origins: (Array.isArray(emb.origins) ? emb.origins : []).map(function (o) { return str(o).trim().toLowerCase(); }).filter(function (o) { return /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/.test(o); }).slice(0, 10) },
      translations: translations
    };
  };
  // What stops a form going live: [{ level: 'error'|'warn', code, text }]. Same list in the builder and on the server.
  FL.problems = function (form) {
    var out = [], inputs = (form.fields || []).filter(function (f) { return !FL.DISPLAY[f.type]; });
    if (!form.fields || !form.fields.length) out.push({ level: 'error', code: 'empty', text: 'Add at least one question.' });
    if (!inputs.length) out.push({ level: 'error', code: 'noinputs', text: 'A form needs at least one field people fill in.' });
    if (form.fields && form.fields.length > FL.LIMITS.fields) out.push({ level: 'error', code: 'limit', text: 'Forms hold up to ' + FL.LIMITS.fields + ' fields.' });
    var hasEmail = inputs.some(function (f) { return f.type === 'email'; }), hasPhone = inputs.some(function (f) { return f.type === 'phone'; }), c = form.consent || {};
    if (c.enabled && !hasEmail && c.channels.indexOf('email') >= 0 && !hasPhone) out.push({ level: 'error', code: 'noemail', text: 'Add an email field, or turn the consent block off to collect no marketing permission.' });
    if (c.enabled && c.channels.indexOf('sms') >= 0 && !hasPhone) out.push({ level: 'error', code: 'nophone', text: 'Text consent needs a phone field.' });
    inputs.forEach(function (f) { if (!f.label && f.type !== 'hidden') out.push({ level: 'error', code: 'nolabel', text: 'Every question needs a label (' + FL.TYPE_LABEL[f.type] + ').' }); });
    (form.rules || []).forEach(function (r) { r.conds.forEach(function (c2) { var tf = (form.fields || []).filter(function (f) { return f.id === c2.field; })[0]; if (tf && tf.type === 'hidden') out.push({ level: 'warn', code: 'hiddenrule', text: 'A rule reads a hidden field; it only works when that value comes in.' }); }); });
    return out;
  };
  // The Brand and Compliance Reviewer's check of the consent wording (docs/research/forms.md C1, C4, C5). Errors send the form back; warnings are shown.
  FL.consentReview = function (form) {
    var c = form.consent || {}, out = [], inputs = (form.fields || []).filter(function (f) { return !FL.DISPLAY[f.type]; });
    var collectsContact = inputs.some(function (f) { return f.type === 'email' || f.type === 'phone'; });
    if (!c.enabled) { if (collectsContact) out.push({ rule: 'optional', level: 'note', text: 'No consent block: people are saved as contact-only and are not added to marketing audiences.' }); return out; }
    var text = str(c.text);
    if (c.channels.indexOf('email') >= 0 || c.channels.indexOf('sms') < 0) {
      if (text.length < 12) out.push({ rule: 'words', level: 'fail', text: 'The consent wording is missing or too short. Say what people agree to receive.' });
      if (text.length > 400) out.push({ rule: 'plain', level: 'note', text: 'The consent wording is long. Plain, short words get more informed consent.' });
    }
    if (c.preTicked) out.push({ rule: 'preticked', level: 'fail', text: 'The consent box is ticked for the person. It must start unticked.' });
    if (!c.privacyUrl) out.push({ rule: 'privacy', level: 'fail', text: 'Link your privacy policy next to the consent box.' });
    if (!c.sender) out.push({ rule: 'sender', level: 'fail', text: 'Name who the messages are from (your brand).' });
    if (c.channels.indexOf('sms') >= 0) {
      if (str(c.smsText).length < 20) out.push({ rule: 'sms', level: 'fail', text: 'Text messages need their own box and wording, with how to stop (Reply STOP).' });
      else if (!/stop/i.test(c.smsText)) out.push({ rule: 'sms', level: 'fail', text: 'The text wording must say how to opt out (Reply STOP).' });
    }
    if (/\b(and|&)\b.*\b(partners|third part)/i.test(text)) out.push({ rule: 'unbundled', level: 'fail', text: 'Do not bundle other permissions (partners, third parties) into the marketing box. Ask for each separately.' });
    if (/\b(by (submitting|signing|clicking)|automatically)\b/i.test(text)) out.push({ rule: 'implied', level: 'fail', text: 'Consent has to be a ticked box, not implied by pressing the button.' });
    if (c.lawful !== 'consent') out.push({ rule: 'lawful', level: 'note', text: 'Lawful basis is ' + c.lawful.replace('_', ' ') + '. Marketing permission is still recorded only when the box is ticked.' });
    return out;
  };
  FL.reviewVerdict = function (form) { var r = FL.consentReview(form), fails = r.filter(function (x) { return x.level === 'fail'; }); return { verdict: fails.length ? 'sent-back' : 'pass', reasons: r }; };
  // A short stable text hash (not a security hash: the server also stores the full text, and its own sha256, as the proof).
  FL.textHash = function (s) {
    s = str(s); var h1 = 0xdeadbeef ^ s.length, h2 = 0x41c6ce57 ^ s.length;
    for (var i = 0; i < s.length; i++) { var ch = s.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909); h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return ('00000000' + (h2 >>> 0).toString(16)).slice(-8) + ('00000000' + (h1 >>> 0).toString(16)).slice(-8);
  };
  // Calculation fields (L3): quantity x price style. A "set" rule can carry {a}{b} sums; kept simple: sum and product of numeric answers.
  FL.calc = function (op, values) { var nums = values.map(toNum).filter(function (x) { return !isNaN(x); }); if (!nums.length) return 0; return Math.round((op === 'multiply' ? nums.reduce(function (a, b) { return a * b; }, 1) : nums.reduce(function (a, b) { return a + b; }, 0)) * 100) / 100; };
  // Progressive profiling (L6): for a person we know, drop questions that are already answered, keep the next unknown ones (at most perVisit). Never the email or the consent.
  // known: { fieldName: value }. Returns { ask: [field ids to ask], skip: [field ids already known] }.
  FL.progressive = function (form, known) {
    var p = form.progressive || {}, ask = [], skip = [], left = p.perVisit || 2;
    (form.fields || []).forEach(function (f) {
      if (!f.progressive || FL.DISPLAY[f.type] || f.type === 'email') return;
      var has = known && str(known[f.name]).trim() !== '';
      if (has) skip.push(f.id); else if (left > 0) { ask.push(f.id); left--; } else skip.push(f.id);
    });
    return { ask: ask, skip: skip };
  };
})(FL);
/* FORMLOGIC:END */
  FM.logic = FL; MC.formlogic = FL;

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function T() { return MC.time; }
  function C() { return MC.catalog; }

  /* ---------------- lookups ---------------- */
  var EMPTY = { byId: {}, order: [], ver: 0, subs: [], seen: {}, stats: {} };
  FM.slice = function (w) { return (w && w.forms) || EMPTY; };
  FM.form = function (w, id) { return FM.slice(w).byId[id] || null; };
  FM.forms = function (w) { var s = FM.slice(w); return s.order.map(function (id) { return s.byId[id]; }).filter(Boolean); };
  FM.bySlug = function (w, slug) { var s = FM.slice(w); for (var i = 0; i < s.order.length; i++) if (s.byId[s.order[i]].slug === slug) return s.byId[s.order[i]]; return null; };
  FM.data = FM.slice;
  FM.uniqueSlug = function (w, base, exceptId) {
    var b = FL.slugify(base), slug = b, n = 2;
    for (;;) { var hit = FM.bySlug(w, slug); if (!hit || hit.id === exceptId) return slug; var suf = '-' + (n++); slug = b.slice(0, 60 - suf.length).replace(/-+$/g, '') + suf; }
  };
  FM.isLive = function (f) { return !!f && f.status === 'live'; };
  FM.num = function (f) { var m = /^fm-(\d+)$/.exec(f && f.id || ''); return m ? +m[1] : (MC.util ? MC.util.fnv1a(f ? f.id : '') % 1000000 : 0); };
  FM.formByNum = function (w, n) { var l = FM.forms(w); for (var i = 0; i < l.length; i++) if (FM.num(l[i]) === n) return l[i]; return null; };
  FM.base = function () { return String((MC.config && MC.config.apiBase) || 'https://kestrel-marketing-cloud.onrender.com').replace(/\/+$/, ''); };
  FM.isPreviewOnly = function (w) { return !(w && w.meta && w.meta.real); };
  // The address people visit. A real workspace: the backend serves it. The sample: an address that only previews.
  FM.publicUrl = function (w, f) {
    if (!f) return '';
    var real = w && w.meta && w.meta.real;
    return real ? (real.workspaceId ? FM.base() + '/f/' + real.workspaceId + '/' + f.slug : '') : 'https://fernway.co/f/' + f.slug;
  };
  FM.snippets = function (w, f) {
    var real = w && w.meta && w.meta.real, ws = real && real.workspaceId ? real.workspaceId : 'WORKSPACE-ID', host = FM.base(), path = ws + '/' + f.slug;
    return {
      link: FM.publicUrl(w, f),
      iframe: '<iframe src="' + host + '/f/' + path + '?e=1" title="' + FL.txt(f.title || f.name, 80).replace(/"/g, '') + '" style="width:100%;height:520px;border:0" loading="lazy"></iframe>',
      inline: '<script src="' + host + '/f/embed.js" data-form="' + path + '" data-mode="inline" async></script>',
      popup: '<script src="' + host + '/f/embed.js" data-form="' + path + '" data-mode="popup" data-trigger="time:8" data-once="week" async></script>',
      slidein: '<script src="' + host + '/f/embed.js" data-form="' + path + '" data-mode="slidein" data-trigger="scroll:50" data-once="week" async></script>'
    };
  };

  /* ---------------- what a field can be saved to (the data model, else people attributes) ---------------- */
  var PEOPLE_ATTRS = [
    { key: 'email', label: 'Email', type: 'email', usable: true }, { key: 'phone', label: 'Phone', type: 'phone', usable: true },
    { key: 'first_name', label: 'First name', type: 'text', usable: true }, { key: 'last_name', label: 'Last name', type: 'text', usable: true },
    { key: 'birthday', label: 'Birthday', type: 'date', usable: true }, { key: 'postcode', label: 'Postcode', type: 'text', usable: true }, { key: 'state', label: 'State or region', type: 'text', usable: true },
    { key: 'country', label: 'Country', type: 'text', usable: true }, { key: 'favourite_activity', label: 'Favourite activity', type: 'text', usable: true },
    { key: 'interests', label: 'Interests', type: 'list', usable: true }, { key: 'pack_size', label: 'Pack size', type: 'text', usable: true }, { key: 'trip_plans', label: 'Trip plans', type: 'text', usable: true },
    { key: 'marketing_opt_in_note', label: 'Opt-in note', type: 'text', usable: true }
  ];
  var DM_TYPE = { text: 'text', number: 'number', money: 'number', boolean: 'boolean', datetime: 'date', enum: 'text', list: 'list', reference: 'text' };
  // [{ key, label, type: text|email|phone|number|date|boolean|list, usable, writable }]. With P8D's data model present its attributes decide what is usable (new fields start
  // Unreviewed and unusable); the people attributes forms have always written stay available, marked as created by forms.
  FM.attributes = function (w) {
    var DM = MC.datamodel, out = [], have = {};
    try {
      if (DM && typeof DM.attributes === 'function') {
        (DM.attributes(w, 'people') || []).forEach(function (a) {
          var okw = !a.seg && a.key !== 'id' && a.source !== 'consent' && a.source !== 'model';
          if (!okw) return;
          have[a.key] = 1;
          out.push({ key: a.key, label: a.name || a.key, type: a.key === 'email' ? 'email' : (a.key === 'phone' ? 'phone' : (DM_TYPE[a.type] || 'text')), usable: a.usable !== false, source: 'datamodel', ref: a.ref });
        });
      }
    } catch (e) { /* the model is optional */ }
    PEOPLE_ATTRS.forEach(function (a) { if (!have[a.key]) out.push(assign({ source: 'people' }, a)); });
    return out;
  };
  var COMPAT = { text: ['text', 'list'], textarea: ['text'], email: ['email', 'text'], phone: ['phone', 'text'], number: ['number'], rating: ['number'], scale: ['number'], slider: ['number'], date: ['date'],
    select: ['text', 'list'], radio: ['text'], checkboxes: ['list', 'text'], checkbox: ['boolean', 'text'], hidden: ['text'], name: ['text'], address: ['text'], time: ['text'], signature: ['text'], file: ['text'], table: ['text'] };
  // Why a field cannot be saved to an attribute, or null. Email goes to the email, never to a number.
  FM.mappingError = function (w, f) {
    if (!f.map || FL.DISPLAY[f.type]) return null;
    var a = FM.attributes(w).filter(function (x) { return x.key === f.map; })[0];
    if (!a) return '“' + f.map + '” is not a person attribute yet. Pick one from the list, or ask the Data Architect to add it.';
    if ((COMPAT[f.type] || ['text']).indexOf(a.type) < 0) return 'A ' + FL.TYPE_LABEL[f.type].toLowerCase() + ' question can’t be saved to “' + a.label + '” (' + a.type + ').';
    if (!a.usable) return '“' + a.label + '” has not been reviewed yet, so forms can’t write to it. Review it in Data.';
    return null;
  };
  // Suggested attribute for a field from its label.
  FM.suggestMap = function (w, f) {
    var s = (f.label + ' ' + f.name).toLowerCase();
    var tests = [['email', /e-?mail/], ['phone', /phone|mobile|cell/], ['first_name', /first.?name|given/], ['last_name', /last.?name|surname|family/], ['birthday', /birth/], ['postcode', /post.?code|zip/], ['state', /\bstate\b|region|province/], ['country', /country/], ['favourite_activity', /activit|favou?rite/], ['interests', /interest|topic|about/]];
    for (var i = 0; i < tests.length; i++) if (tests[i][1].test(s) && FM.attributes(w).some(function (a) { return a.key === tests[i][0] && !FM.mappingError(w, assign({}, f, { map: tests[i][0] })); })) return tests[i][0];
    return '';
  };

  /* ---------------- templates (F6) and describe-a-form (F5) ---------------- */
  function brandOf(w) {
    var b = (w && w.brandBook) || {}, name = (w && w.meta && (w.meta.tenant || (w.meta.real && w.meta.real.name))) || 'us';
    return { name: b.name || name, privacy: 'https://fernway.co/privacy', accent: (b.colors && b.colors[0] && /^#[0-9a-f]{6}$/i.test(b.colors[0].hex || b.colors[0]) ? (b.colors[0].hex || b.colors[0]) : '#1f5c46') };
  }
  // A sample person for the builder's preview (the first person in the sample world, or a plain stand-in): what a known visitor would see prefilled.
  FM.samplePerson = function (w) {
    var P = w && w.profiles, o = { email: 'sam@example.com', first_name: 'Sam', phone: '', name: 'Sam Rivers' };
    if (P && P.n) { Object.keys(P).forEach(function (k) { var c = P[k]; if (Array.isArray(c) && typeof c[0] === 'string' && c[0]) o[k] = c[0]; }); if (P.name && P.name[0]) o.first_name = String(P.name[0]).split(' ')[0]; if (P.email && P.email[0]) o.email = P.email[0]; }
    return o;
  };
  FM.brand = brandOf;   // the brand kit's name, privacy link and first colour (the builder styles the form frame from it)
  function consentFor(w, extra) {
    var br = brandOf(w), cs = MC.consent ? MC.consent.settings(w) : { topics: [], doubleOptIn: false };
    return assign({ enabled: true, purpose: 'marketing', channels: ['email'], topics: [], text: FL.DEFAULT_CONSENT_TEXT, privacyUrl: br.privacy, sender: br.name, lawful: 'consent', preTicked: false, doubleOptIn: !!cs.doubleOptIn }, extra || {});
  }
  FM.TEMPLATES = [
    { id: 'signup', name: 'Newsletter sign-up', note: 'Email and first name.', fields: [{ type: 'email', label: 'Email', required: true, map: 'email' }, { type: 'text', label: 'First name', name: 'first_name', map: 'first_name', progressive: true }], submit: 'Sign me up' },
    { id: 'leadmagnet', name: 'Download a guide', note: 'Name and email, then the file.', fields: [{ type: 'text', label: 'First name', name: 'first_name', map: 'first_name' }, { type: 'email', label: 'Email', required: true, map: 'email' }, { type: 'select', label: 'What do you do most?', name: 'favourite_activity', map: 'favourite_activity', options: ['Hiking', 'Camping', 'Climbing', 'Running'] }], submit: 'Send me the guide' },
    { id: 'waitlist', name: 'Waitlist', note: 'Email, with an optional text number.', fields: [{ type: 'email', label: 'Email', required: true, map: 'email' }, { type: 'phone', label: 'Phone (optional, for a text when it is back)', name: 'phone', map: 'phone' }], submit: 'Put me on the list', sms: true },
    { id: 'preferences', name: 'Update your preferences', note: 'Pick topics and how often.', fields: [{ type: 'email', label: 'Email', required: true, map: 'email' }, { type: 'checkboxes', label: 'What would you like to hear about?', name: 'interests', map: 'interests', options: ['Offers and sales', 'New arrivals', 'Stories and guides'] }], submit: 'Save my choices', topics: true },
    { id: 'event', name: 'Event registration', note: 'Name, email and party size.', fields: [{ type: 'name', label: 'Your name', name: 'full_name' }, { type: 'email', label: 'Email', required: true, map: 'email' }, { type: 'number', label: 'How many people?', name: 'party_size', min: 1, max: 10, required: true }], submit: 'Save my place' },
    { id: 'contact', name: 'Contact us', note: 'A question for the team. No marketing permission.', fields: [{ type: 'text', label: 'Your name', name: 'full_name', required: true }, { type: 'email', label: 'Email', required: true, map: 'email' }, { type: 'textarea', label: 'How can we help?', name: 'message', required: true }], submit: 'Send', noConsent: true },
    { id: 'survey', name: 'Quick survey', note: 'A rating and a comment.', fields: [{ type: 'rating', label: 'How was your last order?', name: 'rating', required: true }, { type: 'textarea', label: 'Anything we should know?', name: 'comment' }, { type: 'email', label: 'Email (optional)', name: 'email', map: 'email' }], submit: 'Send my answers', noConsent: true },
    { id: 'quote', name: 'Ask for a quote', note: 'What you need and when.', fields: [{ type: 'email', label: 'Email', required: true, map: 'email' }, { type: 'text', label: 'What do you need?', name: 'need', required: true }, { type: 'date', label: 'Needed by', name: 'needed_by' }, { type: 'number', label: 'Quantity', name: 'quantity', min: 1, max: 10000 }], submit: 'Ask for a quote', noConsent: true }
  ];
  FM.template = function (id) { for (var i = 0; i < FM.TEMPLATES.length; i++) if (FM.TEMPLATES[i].id === id) return FM.TEMPLATES[i]; return null; };
  // A complete draft from a template for this workspace (brand name, privacy link, double opt-in setting, brand colour).
  FM.fromTemplate = function (w, id, name) {
    var t = FM.template(id) || FM.template('signup'), br = brandOf(w), topics = MC.consent ? MC.consent.settings(w).topics : [];
    var fields = clone(t.fields), c = consentFor(w, t.noConsent ? { enabled: false } : (t.sms ? { channels: ['email', 'sms'], smsText: FL.DEFAULT_SMS_TEXT } : (t.topics ? { topics: topics.map(function (x) { return x.id; }) } : {})));
    return { name: name || t.name, title: name || t.name, intro: '', fields: fields, consent: c, settings: { submitLabel: t.submit }, theme: { accent: br.accent }, confirmation: { message: t.noConsent ? 'Thanks. We got it.' : 'Thanks. You are on the list.' } };
  };
  var FIELD_WORDS = [
    [/\bfirst name|name\b/, { type: 'text', label: 'First name', name: 'first_name', map: 'first_name' }], [/\blast name|surname/, { type: 'text', label: 'Last name', name: 'last_name', map: 'last_name' }],
    [/\bphone|mobile|text me|sms\b/, { type: 'phone', label: 'Phone', name: 'phone', map: 'phone' }], [/\bbirth/, { type: 'date', label: 'Birthday', name: 'birthday', map: 'birthday' }],
    [/\bpostcode|zip/, { type: 'text', label: 'Postcode', name: 'postcode', map: 'postcode' }], [/\bcountry\b/, { type: 'select', label: 'Country', name: 'country', map: 'country', options: ['United States', 'Canada', 'Other'] }],
    [/\bactivity|activities|hobby/, { type: 'select', label: 'Favourite activity', name: 'favourite_activity', map: 'favourite_activity', options: ['Hiking', 'Camping', 'Climbing', 'Running'] }]
  ];
  // "a lead form for the gift guide" -> a reviewable draft: email always, the fields the sentence names, topics from the consent topics when it mentions interests.
  FM.fromBrief = function (w, text) {
    var s = FL.txt(text, 300), low = s.toLowerCase(), fields = [{ type: 'email', label: 'Email', required: true, map: 'email' }], used = {};
    FIELD_WORDS.forEach(function (fw) { if (fw[0].test(low) && !used[fw[1].name]) { used[fw[1].name] = 1; fields.push(clone(fw[1])); } });
    var topics = MC.consent ? MC.consent.settings(w).topics : [];
    if (/\binterest|topic|prefer|about what|checkbox/.test(low) && topics.length) fields.push({ type: 'checkboxes', label: 'What are you interested in?', name: 'interests', map: 'interests', options: topics.map(function (t) { return { value: t.id, label: t.label }; }) });
    var m = /(?:for|about|on)\s+(?:the\s+|our\s+|a\s+|an\s+)?([a-z0-9][a-z0-9 '&-]{2,40}?)(?:\s+with\b|\s+and\b|\.|,|$)/i.exec(s), subject = m ? m[1].trim() : '';
    var kind = /waitlist|wait list/.test(low) ? 'waitlist' : (/newsletter|sign.?up|subscribe/.test(low) ? 'sign-up' : (/lead|download|guide/.test(low) ? 'lead form' : 'form'));
    var name = FL.txt((subject ? subject.charAt(0).toUpperCase() + subject.slice(1) + ' ' : '') + (kind === 'form' ? 'form' : kind), 60).replace(/^\s+/, '') || 'New form';
    if (/waitlist|wait list/.test(low) && !used.phone && /text/.test(low)) fields.push({ type: 'phone', label: 'Phone', name: 'phone', map: 'phone' });
    var br = brandOf(w);
    var consent = consentFor(w, { topics: /\binterest|topic/.test(low) ? topics.map(function (t) { return t.id; }) : [], channels: used.phone && /text|sms/.test(low) ? ['email', 'sms'] : ['email'], smsText: FL.DEFAULT_SMS_TEXT });
    return { name: name, title: name, fields: fields, consent: consent, settings: { submitLabel: kind === 'waitlist' ? 'Put me on the list' : (kind === 'lead form' ? 'Send me the guide' : 'Sign me up') }, theme: { accent: br.accent }, confirmation: { message: 'Thanks. You are on the list.' }, notes: ['Drafted from: “' + s + '”', 'The consent box starts unticked and the Brand and Compliance Reviewer checks its words before anything goes live.'] };
  };

  /* ---------------- review, problems, publish ---------------- */
  FM.checks = function (w, f) {
    var out = FL.problems(f);
    f.fields.forEach(function (fl) { var e = FM.mappingError(w, fl); if (e) out.push({ level: 'error', code: 'mapping', text: e, field: fl.id }); });
    return out;
  };
  FM.review = function (f) { return f.review || null; };
  // Passed for the CURRENT wording? An edit after the pass needs a new pass.
  FM.reviewed = function (f) { return !!(f && f.review && f.review.ver === f.ver && f.review.verdict === 'pass'); };
  FM.publishErrors = function (w, f, snap) {
    var def = FL.cleanForm(snap || f), errs = FM.checks(w, assign({ id: f.id }, def)).filter(function (x) { return x.level === 'error'; }).map(function (x) { return x.text; });
    var v = FL.reviewVerdict(def); if (v.verdict !== 'pass') errs.push(v.reasons.filter(function (r) { return r.level === 'fail'; })[0].text);
    return errs;
  };
  FM.snapshotOf = function (w, f) {
    var def = FL.cleanForm(f), cs = MC.consent ? MC.consent.settings(w) : { doubleOptIn: false };
    def.consent.doubleOptIn = !!cs.doubleOptIn || def.consent.doubleOptIn;
    def.version = (f.published ? f.published.version : (f.pubVersion || 0)) + 1; def.id = f.id; def.slug = f.slug;
    return def;
  };
  FM.publishPayload = function (w, id) { var f = FM.form(w, id); return f ? { id: id, slug: f.slug, snapshot: FM.snapshotOf(w, f) } : null; };
  FM.restorePayload = function (w, id) { var f = FM.form(w, id); return f && f.published ? { id: id, slug: f.slug, snapshot: clone(f.published.def) } : null; };
  // True when the draft differs from what is live.
  FM.changedSincePublish = function (f) {
    if (!f || !f.published) return false;
    var a = FL.cleanForm(f), b = assign({}, f.published.def);   /* Lane R: a copy, so reading never changes the published snapshot (it broke replay whenever Forms was opened) */
    ['version', 'id', 'slug'].forEach(function (k) { delete b[k]; });
    return JSON.stringify(a) !== JSON.stringify(b);
  };
  // Each live form that no landing page shows is "unused", not deleted (a form outlives a deleted page).
  FM.pagesUsing = function (w, f) {
    var L = MC.landing, out = [];
    ((L && L.pages(w)) || []).forEach(function (p) { if ((p.blocks || []).some(function (b) { return b.type === 'form' && (b.formId === f.id || b.slug === f.slug); })) out.push(p); });
    /* P9-C (M-6c): pages of Sites count too. Each hit is { id, title, slug, siteId, pageId, site, path } so the views can link to the site page. */
    var SSx = MC.sites;
    ((SSx && SSx.sites(w)) || []).forEach(function (site) {
      SSx.pages(site).forEach(function (pg) {
        if ((pg.blocks || []).some(function (b) { return b.type === 'form' && (b.formId === f.id || b.slug === f.slug); })) out.push({ id: pg.id, title: pg.title, slug: pg.slug, siteId: site.id, pageId: pg.id, site: site.name, path: SSx.pathOf(site, pg.id), live: !!SSx.isLive(w, site) });
      });
    });
    return out;
  };

  /* ---------------- sample submissions: what visitors did (deterministic, labelled sample) ---------------- */
  FM.fieldLabelOf = function (f, id) { var x = f.fields.filter(function (y) { return y.id === id || y.name === id; })[0]; return x ? x.label : id; };
  function fp(sub, f) { var s = {}; Object.keys(sub.answers || {}).forEach(function (k) { s[k] = sub.answers[k]; }); return s; }
  FM.subsOf = function (w, formId) { return FM.data(w).subs.filter(function (s) { return s.formId === formId; }); };
  FM.counts = function (w, formId) {
    var subs = FM.subsOf(w, formId), c = { submits: 0, spam: 0, fresh: 0, handled: 0 };
    subs.forEach(function (s) { if (s.status === 'spam') c.spam++; else if (s.status !== 'deleted') { c.submits++; if (s.status === 'new') c.fresh++; else if (s.status === 'handled') c.handled++; } });
    return c;
  };
  var MASK = function (e) { var p = String(e || '').split('@'); return p.length === 2 ? (p[0].charAt(0) || '') + '•••@' + p[1] : '••••'; };
  FM.mask = MASK;
  // What the Results tab shows, from the sample's own records (the server's GET /api/forms/:id/analytics has the same shape for a real workspace).
  FM.analytics = function (w, id, days) {
    var f = FM.form(w, id), d = FM.data(w), st = (d.stats || {})[id] || { byDay: {}, fields: {} }, now = w.meta.tick, today = T().dayOf(now), span = days || 30, from = today - span + 1;
    var views = 0, uniq = 0, starts = 0, byDay = {};
    for (var k = from; k <= today; k++) { var r = st.byDay[k] || { v: 0, u: 0, s: 0 }; views += r.v; uniq += r.u; starts += r.s; byDay[k] = { day: k, views: r.v, starts: r.s, submits: 0 }; }
    var subs = FM.subsOf(w, id).filter(function (s) { return T().dayOf(s.tick) >= from; }), good = subs.filter(function (s) { return s.status !== 'spam' && s.status !== 'deleted'; }), spam = subs.length - good.filter(function () { return true; }).length - subs.filter(function (s) { return s.status === 'deleted'; }).length;
    var by = {}, fresh = 0, known = 0;
    good.forEach(function (s) { var dd = T().dayOf(s.tick); if (byDay[dd]) byDay[dd].submits++; by[s.source || 'direct'] = (by[s.source || 'direct'] || 0) + 1; if (s.person && s.isNew === false) known++; else fresh++; });
    var fields = f ? f.fields.filter(function (x) { return !FL.DISPLAY[x.type] && st.fields[x.id]; }).map(function (x) {
      var s = st.fields[x.id]; return { field: x.id, name: x.name, label: x.label, reached: s.r, filled: s.f, errors: s.e, avgSeconds: s.r ? Math.round(s.ms / s.r / 100) / 10 : null, leaveRate: s.r ? Math.round((1 - s.f / s.r) * 1000) / 1000 : null };
    }).sort(function (a, b) { return (b.leaveRate || 0) - (a.leaveRate || 0); }) : [];
    var spamN = subs.filter(function (s) { return s.status === 'spam'; }).length;
    return { from: from, to: today, views: views, uniqueViews: uniq, starts: starts, submits: good.length, spam: spamN, conversion: views ? Math.round(good.length / views * 10000) / 10000 : null, newPeople: fresh, knownPeople: known,
      spamRate: good.length + spamN ? Math.round(spamN / (good.length + spamN) * 1000) / 1000 : 0, byDay: Object.keys(byDay).map(function (x) { return byDay[x]; }), bySource: by, fields: fields,
      note: 'Conversion is submits divided by views. Spam is never counted. API submits count as submits, not views.' };
  };
  // What happened to the people who submitted (A3): only people we can see in the workspace; credited, with the incremental number left blank until a holdout exists.
  FM.downstream = function (w, id) {
    var P = w.profiles, subs = FM.subsOf(w, id).filter(function (s) { return s.status !== 'spam' && s.status !== 'deleted' && s.person; }), seen = {}, people = 0, ordered = 0, unsub = 0, revenue = 0, orders = 0, NV = (MC.data && MC.data.NEVER) || -9999;
    var idx = {}; for (var i = 0; i < P.n && subs.length; i++) idx[P.id[i]] = i;
    subs.forEach(function (s) {
      if (seen[s.person]) return; seen[s.person] = 1; var i2 = idx[s.person]; if (i2 === undefined) return; people++;
      if (P.lastOrder[i2] !== NV && P.lastOrder[i2] >= T().dayOf(s.tick)) { ordered++; orders++; revenue += P.aov[i2] || 0; }
      if (P.unsub[i2] & 1) unsub++;
    });
    return { people: people, ordered: ordered, orders: orders, revenue: Math.round(revenue), unsubscribed: unsub, credited: true, incremental: null, note: people < 20 ? 'Not enough people yet for a reliable number.' : 'Credited to the form: people who ordered after sending it. Incremental needs a holdout.' };
  };
  if (MC.metrics) MC.metrics.forms = FM.downstream;   // the one place numbers about forms come from (the views read it)

  // Leads for a goal: distinct new people from this form since the goal began (T4).
  FM.leads = function (w, id, sinceTick) {
    var seen = {}, n = 0;
    FM.subsOf(w, id).forEach(function (s) { if (s.status === 'spam' || s.status === 'deleted' || s.tick < (sinceTick || -1e9)) return; var key = s.person || s.contact; if (!seen[key]) { seen[key] = 1; n++; } });
    return n;
  };
  FM.goalLine = function (w, f) {
    var tgt = f.settings && f.settings.goalTarget; if (!tgt) return null;
    var n = FM.leads(w, f.id, T().dayOf(f.createdTick || 0) * 24);
    return { target: tgt, value: n, pct: Math.min(1, n / tgt), text: n + ' of ' + tgt + ' leads' };
  };
  // Programs and journeys that start when this form is submitted (T2).
  FM.programsFor = function (w, f) {
    var PR = MC.programs, out = [];
    ((PR && PR.list(w)) || []).forEach(function (c) { var t = PR.norm(c.program).trigger; if (t.type === 'form_submitted' && t.formId === f.id) out.push(c); });
    return out;
  };
  // The one-sentence summary on the Forms page (rule 4: a cold viewer can say what is happening).
  FM.summary = function (w) {
    var list = FM.forms(w), live = list.filter(FM.isLive);
    if (!list.length) return { text: 'A form is how people join your list. Describe one and the Designer drafts it for you to review.', lead: null };
    var n = 0, best = null, leave = null;
    live.forEach(function (f) { var a = FM.analytics(w, f.id, 30); n += a.submits; if (!best || a.submits > best.a.submits) best = { f: f, a: a }; });
    var line = plural(live.length, 'form') + ' live, ' + plural(n, 'person', 'people') + ' signed up in 30 days.';
    if (best && best.a.fields[0] && best.a.fields[0].leaveRate >= 0.25) {
      leave = best.a.fields[0];
      line = best.f.name + ': ' + plural(best.a.submits, 'person', 'people') + ' this month, ' + Math.round((best.a.starts ? best.a.submits / best.a.starts : 0) * 100) + '% of those who start finish. Most leave at ' + leave.label + '.';
    }
    return { text: line, lead: leave && best ? { form: best.f, field: leave } : null };
  };
  // The drop-off fixer's change: take the question people leave at out of the form (a proposal; the Designer drafts it, you decide).
  FM.shortenPatch = function (f, fieldId) {
    var fl = f.fields.filter(function (x) { return x.id === fieldId; })[0];
    if (!fl || fl.type === 'email' || fl.required) return null;
    return { fields: f.fields.filter(function (x) { return x.id !== fieldId; }), rules: (f.rules || []).filter(function (r) { return r.conds.every(function (c) { return c.field !== fieldId; }) && r.then.every(function (t) { return t.target !== fieldId; }); }) };
  };

  /* ---------------- actions ---------------- */
  function sliceSet(w, patch) { var cur = FM.slice(w); w.forms = assign({}, cur, patch, { ver: (cur.ver || 0) + 1 }); }
  // `map` lists the data-model references the form writes to, so the Data area can say which forms use an attribute (MC.datamodel.usedBy).
  function putForm(w, f) {
    var s = FM.slice(w), byId = assign({}, s.byId);
    byId[f.id] = assign({}, f, { map: (f.fields || []).filter(function (x) { return x.map; }).map(function (x) { return 'people.' + x.map; }) });
    sliceSet(w, { byId: byId, order: s.order.indexOf(f.id) < 0 ? s.order.concat([f.id]) : s.order });
  }
  function putData(w, patch) { sliceSet(w, patch); }
  // Attach the bookkeeping fields to a cleaned definition.
  function build(w, id, def, extra) {
    var o = assign({ id: id, name: def.title || 'Form', slug: 'form', status: 'draft', ver: 1, pubVersion: 0, published: null, review: null, pageId: null, campaignId: null, goalId: null }, def, extra || {});
    return o;
  }
  var EDITABLE = ['name', 'slug', 'title', 'intro', 'fields', 'rules', 'consent', 'confirmation', 'followUp', 'settings', 'theme', 'progressive', 'embed', 'translations', 'pageId', 'campaignId', 'goalId'];
  var REVIEW_KEYS = ['fields', 'consent', 'rules', 'confirmation', 'title', 'intro', 'translations'];
  function roleErr(ctx, perm, what) { return C().can && ctx.user && !C().can(ctx.by, perm) ? 'Your role can’t ' + what + '.' : null; }
  function actorOf(ctx) { return ctx.user ? (ctx.by || 'user') : ctx.origin; }
  function stamp(f, ctx, patch) { return assign({}, f, patch, { updatedTick: ctx.tick, updatedBy: actorOf(ctx) }); }
  function nextId(w) { var n = 1, s = FM.slice(w); while (s.byId['fm-' + n]) n++; return 'fm-' + n; }
  function emailKey(answers, f) { var fl = f.fields.filter(function (x) { return x.type === 'email'; })[0]; return fl && answers[fl.name] ? FL.normEmail(answers[fl.name]) : ''; }
  FM.hashIdx = function (w, key) { var P = w.profiles; return P && P.n ? MC.util.fnv1a('form|' + key) % P.n : -1; };
  function consentBit(ch) { return MC.CH && MC.CH.BIT ? MC.CH.BIT[ch] : (ch === 'email' ? 1 : 2); }

  function defineActions() {
    var Cat = MC.catalog;
    if (!Cat || !Cat.define || Cat.get('form/create')) return;
    function fm(w, id) { return FM.form(w, id); }
    function name(w, id) { var f = fm(w, id); return f ? f.name : id; }
    function patchErr(w, f, pt) {
      if (!isObj(pt) || !Object.keys(pt).length) return 'Nothing to change.';
      var ks = Object.keys(pt);
      for (var i = 0; i < ks.length; i++) if (EDITABLE.indexOf(ks[i]) < 0) return 'Field ' + ks[i] + ' can’t be edited here.';
      if (pt.name !== undefined && !FL.txt(pt.name, 60)) return 'Give the form a name.';
      if (pt.slug !== undefined) {
        if (!FL.SLUG_RE.test(pt.slug)) return 'Addresses use lowercase letters, numbers and - (up to 60).';
        if (f.status === 'live' && pt.slug !== f.slug) return 'Close the form first to change its address.';
        var hit = FM.bySlug(w, pt.slug); if (hit && hit.id !== f.id) return 'Another form already uses that address.';
      }
      if (pt.fields !== undefined) { if (!Array.isArray(pt.fields) || !pt.fields.length) return 'A form needs at least one question.'; if (pt.fields.length > FL.LIMITS.fields) return 'Forms hold up to ' + FL.LIMITS.fields + ' fields.'; }
      if (pt.pageId !== undefined && pt.pageId !== null && !(MC.landing && MC.landing.page(w, pt.pageId))) return 'Pick a page that exists.';
      if (pt.campaignId !== undefined && pt.campaignId !== null && !(w.campaigns && w.campaigns.byId[pt.campaignId])) return 'Pick a campaign that exists.';
      if (pt.goalId !== undefined && pt.goalId !== null && !(w.missions && w.missions.byId[pt.goalId])) return 'Pick a goal that exists.';
      return null;
    }
    Cat.define('form/create', {
      by: ['user', 'agent:*'], label: 'Add form',
      validate: function (w, p, ctx) {
        var e = roleErr(ctx, 'copy', 'make forms'); if (e) return e;
        if (!isObj(p) || !isObj(p.form)) return 'Missing form.';
        if (p.restoreId !== undefined) return typeof p.restoreId === 'string' && !fm(w, p.restoreId) ? null : 'That form already exists.';
        if (!FL.txt(p.form.name || p.form.title, 60)) return 'Give the form a name.';
        if (!Array.isArray(p.form.fields) || !p.form.fields.length) return 'A form needs at least one question.';
        if (p.form.slug && (e = patchErr(w, { id: null, status: 'draft' }, { slug: p.form.slug }))) return e;
        return null;
      },
      reduce: function (w, p, ctx) {
        var src = p.form, restore = typeof p.restoreId === 'string', id = restore ? p.restoreId : nextId(w);
        ctx.created.push(id);
        if (restore) { putForm(w, clone(src)); return; }
        var def = FL.cleanForm(src), nm = FL.txt(src.name || src.title, 60);
        def.title = def.title || nm;
        putForm(w, build(w, id, def, { name: nm, slug: src.slug ? src.slug : FM.uniqueSlug(w, nm), createdTick: ctx.tick, updatedTick: ctx.tick, author: actorOf(ctx), updatedBy: actorOf(ctx), pageId: src.pageId || null, campaignId: src.campaignId || null, goalId: src.goalId || null }));
      },
      inverse: function () { return [{ type: 'form/remove', payload: { id: '$created:0' } }]; },
      describe: function (w, p) { return 'You added the form “' + (p.form && (p.form.name || p.form.title) || '') + '”'; }
    });
    Cat.define('form/update', {
      by: ['user', 'agent:*'], label: 'Edit form',
      validate: function (w, p, ctx) { var e = roleErr(ctx, 'copy', 'edit forms'); if (e) return e; var f = isObj(p) && fm(w, p.id); if (!f) return 'That form no longer exists.'; return patchErr(w, f, p.patch); },
      reduce: function (w, p, ctx) {
        var f = fm(w, p.id), merged = assign({}, f), ks = Object.keys(p.patch);
        ks.forEach(function (k) { merged[k] = p.patch[k]; });
        var def = FL.cleanForm(merged), patch = assign({}, def, { name: p.patch.name !== undefined ? FL.txt(p.patch.name, 60) : f.name, slug: p.patch.slug !== undefined ? p.patch.slug : f.slug });
        ['pageId', 'campaignId', 'goalId'].forEach(function (k) { patch[k] = p.patch[k] !== undefined ? p.patch[k] : f[k]; });
        var touched = ks.some(function (k) { return REVIEW_KEYS.indexOf(k) >= 0; });
        patch.ver = touched ? (f.ver || 1) + 1 : f.ver;
        putForm(w, stamp(f, ctx, patch));
      },
      inverse: function (w, p) {
        var f = fm(w, p.id); if (!f || !isObj(p.patch)) return [];
        var prior = {}; Object.keys(p.patch).forEach(function (k) { prior[k] = clone(f[k] === undefined ? null : f[k]); });
        return [{ type: 'form/update', payload: { id: p.id, patch: prior } }];
      },
      describe: function (w, p) { return 'You edited the form “' + name(w, p.id) + '”'; }
    });
    // The Reviewer's check of the consent wording, recorded against the current version (C5). The verdict is computed here, from the wording, so it can't be forged.
    Cat.define('form/review', {
      by: ['user', 'agent:*'], label: 'Check the consent wording',
      validate: function (w, p) { return isObj(p) && fm(w, p.id) ? null : 'That form no longer exists.'; },
      reduce: function (w, p, ctx) {
        var f = fm(w, p.id), v = FL.reviewVerdict(FL.cleanForm(f));
        putForm(w, assign({}, f, { review: { ver: f.ver, verdict: v.verdict, reasons: v.reasons.slice(0, 8), tick: ctx.tick, by: ctx.agentId || 'reviewer' } }));
      },
      inverse: function (w, p) { var f = fm(w, p.id); return f && f.review ? [] : []; },
      describe: function (w, p) { return 'The Brand and Compliance Reviewer checked the consent wording of “' + name(w, p.id) + '”'; }
    });
    Cat.define('form/publish', {
      by: ['user'], label: 'Publish form',
      validate: function (w, p, ctx) {
        var e = roleErr(ctx, 'approve', 'publish forms'); if (e) return e;
        var f = isObj(p) && fm(w, p.id); if (!f) return 'That form no longer exists.';
        if (p.slug !== f.slug) return 'The address changed. Try again.';
        if (!isObj(p.snapshot)) return 'Missing form content.';
        if (!FM.reviewed(f)) return 'The Brand and Compliance Reviewer has not passed the consent wording yet.';
        var errs = FM.publishErrors(w, f, p.snapshot); return errs.length ? errs[0] : null;
      },
      reduce: function (w, p, ctx) {
        var f = fm(w, p.id), v = (f.published ? f.published.version : (f.pubVersion || 0)) + 1, def = clone(p.snapshot); def.version = v; def.id = f.id; def.slug = f.slug;
        putForm(w, stamp(f, ctx, { status: 'live', pubVersion: v, published: { version: v, def: def, tick: ctx.tick, by: actorOf(ctx) } }));
      },
      inverse: function (w, p) {
        var f = fm(w, p.id); if (!f) return [];
        return f.status === 'live' && f.published ? [{ type: 'form/restore', payload: FM.restorePayload(w, p.id) }] : [{ type: 'form/close', payload: { id: p.id, slug: f.slug } }];
      },
      describe: function (w, p) { return 'You published the form “' + name(w, p.id) + '”'; }
    });
    Cat.define('form/close', {
      by: ['user'], label: 'Close form',
      validate: function (w, p, ctx) { var e = roleErr(ctx, 'approve', 'close forms'); if (e) return e; var f = isObj(p) && fm(w, p.id); if (!f) return 'That form no longer exists.'; if (f.status !== 'live') return 'That form isn’t live.'; return p.slug === f.slug ? null : 'The address changed. Try again.'; },
      reduce: function (w, p, ctx) { putForm(w, stamp(fm(w, p.id), ctx, { status: 'closed' })); },
      inverse: function (w, p) { var f = fm(w, p.id); return f && f.published ? [{ type: 'form/restore', payload: FM.restorePayload(w, p.id) }] : []; },
      describe: function (w, p) { return 'You closed the form “' + name(w, p.id) + '”'; }
    });
    Cat.define('form/restore', {
      by: ['user'], label: 'Reopen form',
      validate: function (w, p, ctx) { var e = roleErr(ctx, 'approve', 'reopen forms'); if (e) return e; var f = isObj(p) && fm(w, p.id); if (!f) return 'That form no longer exists.'; if (!f.published) return 'That form was never published.'; if (p.slug !== f.slug) return 'The address changed. Try again.'; return isObj(p.snapshot) ? null : 'Missing form content.'; },
      reduce: function (w, p, ctx) { putForm(w, stamp(fm(w, p.id), ctx, { status: 'live' })); },
      inverse: function (w, p) { var f = fm(w, p.id); return f && f.status === 'live' ? [{ type: 'form/close', payload: { id: p.id, slug: f.slug } }] : []; },
      describe: function (w, p) { return 'You reopened the form “' + name(w, p.id) + '”'; }
    });
    Cat.define('form/remove', {
      by: ['user'], label: 'Delete form',
      validate: function (w, p, ctx) { var e = roleErr(ctx, 'copy', 'delete forms'); if (e) return e; var f = isObj(p) && fm(w, p.id); if (!f) return 'That form no longer exists.'; return f.status === 'live' ? 'Close the form before deleting it.' : null; },
      reduce: function (w, p) { var s = FM.slice(w), byId = assign({}, s.byId); delete byId[p.id]; sliceSet(w, { byId: byId, order: s.order.filter(function (i) { return i !== p.id; }) }); },
      inverse: function (w, p) { var f = fm(w, p.id); return f ? [{ type: 'form/create', payload: { form: clone(f), restoreId: p.id } }] : []; },
      describe: function (w, p) { return 'You deleted the form “' + name(w, p.id) + '”'; }
    });
    // A submission in the sample workspace (the same steps the server runs): validate with the shared rules, find or make the person, record the consent proof,
    // fire the event, store the answers. `test` marks a trial from the builder. Known sample customers are matched by address (a stable stand-in, labelled sample).
    Cat.define('form/submit', {
      by: ['user', 'agent:*'], label: 'Submit a form',
      validate: function (w, p) {
        var f = isObj(p) && fm(w, p.formId); if (!f) return 'That form no longer exists.';
        if (f.status !== 'live' && !p.test) return 'That form isn’t live.';
        var def = p.test ? FL.cleanForm(f) : f.published && f.published.def; if (!def) return 'That form was never published.';
        var v = FL.validate(def, isObj(p.answers) ? p.answers : {});
        if (!v.ok) { var k = Object.keys(v.errors)[0]; return FL.MESSAGES[v.errors[k]] ? (def.fields.filter(function (x) { return x.name === k; })[0] || { label: k }).label + ': ' + FL.MESSAGES[v.errors[k]] : 'Check the answers.'; }
        if (def.consent.enabled && def.consent.required && !(p.consent && (p.consent.email || p.consent.sms))) return FL.MESSAGES.consent;
        return null;
      },
      reduce: function (w, p, ctx) {
        var f = fm(w, p.formId), def = p.test ? FL.cleanForm(f) : f.published.def, v = FL.validate(def, p.answers || {}), P = w.profiles, c = def.consent, d = FM.data(w);
        var key = emailKey(v.values, def), meta = isObj(p.meta) ? p.meta : {}, utm = isObj(meta.utm) ? meta.utm : {};
        var idx = typeof p.personIdx === 'number' && p.personIdx >= 0 && p.personIdx < P.n ? p.personIdx : (key ? FM.hashIdx(w, key) : -1), sup = false, consent = [], changes = [];
        var person = idx >= 0 ? P.id[idx] : null, text = c.text || FL.DEFAULT_CONSENT_TEXT;
        var n = (d.subs.length ? +d.subs[d.subs.length - 1].id.slice(2) : 0) + 1, id = 's-' + n;
        if (idx >= 0 && c.enabled) {
          ['email', 'sms'].forEach(function (ch) {
            if (c.channels.indexOf(ch) < 0 || !(p.consent && p.consent[ch])) return;
            var bit = consentBit(ch);
            if ((P.consent[idx] & bit) && (P.unsub[idx] & bit)) { sup = true; consent.push({ channel: ch, status: 'kept' }); return; }
            var pending = !!c.doubleOptIn;
            if (MC.consent && MC.consent.applyRecord) MC.consent.applyRecord(w, idx, ch, pending ? 'none' : 'granted', 'form', pending ? 'Waiting for the confirmation email. Wording shown: ' + text.slice(0, 120) : text.slice(0, 280), ctx.tick, 'form');
            consent.push({ channel: ch, status: pending ? 'pending' : 'subscribed', text: ch === 'sms' ? (c.smsText || FL.DEFAULT_SMS_TEXT) : text, textHash: FL.textHash(text), version: f.published ? f.published.version : 0, formId: f.id });
          });
        }
        if (idx >= 0 && !p.test && MC.programs && MC.programs.note) MC.programs.note(w, 'form_submitted', idx, ctx.tick, FM.num(f));   // programs and journeys scoped to this form start from it
        var answers = assign({}, v.values), hidden = {};
        def.fields.forEach(function (fl) { if (fl.type === 'hidden' && answers[fl.name] !== undefined) { hidden[fl.name] = answers[fl.name]; delete answers[fl.name]; } });
        if (key) answers._email = MASK(key);
        def.fields.forEach(function (fl) { if (fl.type === 'email') delete answers[fl.name]; if (fl.type === 'phone' && answers[fl.name]) answers[fl.name] = String(answers[fl.name]).replace(/\d(?=\d{2})/g, '•'); });
        v.dropped.forEach(function (nm) { changes.push({ field: nm, note: 'Dropped: it was hidden by a rule.' }); });
        var subs = d.subs.concat([{ id: id, formId: f.id, ver: f.published ? f.published.version : 0, status: 'new', tick: ctx.tick, person: person, contact: key ? MC.util.fnv1a('c|' + key).toString(36) : id, isNew: false, answers: answers, hidden: hidden, source: utm.utm_source || (meta.referrer ? 'referral' : 'direct'), page: meta.page || '', utm: utm,
          consent: consent, suppressed: sup, test: !!p.test, effects: { event: person && !p.test ? 'form_submitted' : null, consent: consent, dropped: v.dropped, trigger: !p.test && person ? FM.programsFor(w, f).map(function (x) { return x.id; }) : [] }, device: meta.device || 'desktop' }]);
        if (subs.length > 3000) subs = subs.slice(subs.length - 3000);
        var stats = assign({}, d.stats), st = stats[f.id] ? clone(stats[f.id]) : { byDay: {}, fields: {} }, day = T().dayOf(ctx.tick);
        st.byDay[day] = st.byDay[day] || { v: 0, u: 0, s: 0 }; if (!p.test) { st.byDay[day].v += 1; st.byDay[day].u += 1; st.byDay[day].s += 1; }
        stats[f.id] = st;
        putData(w, { subs: subs, stats: stats });
        if (MC.util && MC.util.bump) MC.util.bump(w, 'profiles');
        ctx.created.push(id);
      },
      inverse: function () { return []; },
      describe: function (w, p) { return (p.test ? 'You tried the form “' : 'Someone sent the form “') + name(w, p.formId) + '”'; }
    });
    // Mark submissions handled, spam or new; restoring a false positive from spam fires the event once.
    Cat.define('form/handle', {
      by: ['user', 'agent:*'], label: 'Handle form responses',
      validate: function (w, p) {
        if (!isObj(p) || !fm(w, p.formId)) return 'That form no longer exists.';
        if (['new', 'handled', 'spam', 'deleted'].indexOf(p.status) < 0) return 'A response is new, handled, spam or deleted.';
        return Array.isArray(p.ids) && p.ids.length && p.ids.length <= 500 ? null : 'Pick at least one response.';
      },
      reduce: function (w, p, ctx) {
        var d = FM.data(w), want = {}, f = fm(w, p.formId);
        p.ids.forEach(function (i) { want[i] = 1; });
        var subs = d.subs.map(function (s) {
          if (!want[s.id] || s.formId !== p.formId) return s;
          var o = assign({}, s, { status: p.status });
          if (p.status === 'deleted') { o.answers = {}; o.hidden = {}; o.person = null; o.consent = []; o.effects = {}; }
          else if (s.status === 'spam' && p.status !== 'spam' && !s.acted && s.person && !s.test) {   // restoring: the person and the event are created now, once
            var P = w.profiles, idx = -1; for (var i = 0; i < P.n; i++) if (P.id[i] === s.person) { idx = i; break; }
            if (idx >= 0 && MC.programs && MC.programs.note) MC.programs.note(w, 'form_submitted', idx, ctx.tick, FM.num(f));
            o.acted = true;
          }
          return o;
        });
        putData(w, { subs: subs });
      },
      inverse: function (w, p) {
        var d = FM.data(w), want = {}; p.ids.forEach(function (i) { want[i] = 1; });
        var groups = {}; d.subs.forEach(function (s) { if (want[s.id] && s.formId === p.formId) (groups[s.status] = groups[s.status] || []).push(s.id); });
        if (p.status === 'deleted') return [];
        return Object.keys(groups).map(function (st) { return { type: 'form/handle', payload: { formId: p.formId, ids: groups[st], status: st } }; });
      },
      describe: function (w, p) { return 'You marked ' + plural(p.ids.length, 'response') + ' as ' + p.status + ' on “' + name(w, p.formId) + '”'; }
    });
    if (Cat.UNDO_TABLE) {
      Cat.UNDO_TABLE['form/create'] = ['create', 'removes the new form']; Cat.UNDO_TABLE['form/update'] = ['content', 'puts the form back the way it was'];
      Cat.UNDO_TABLE['form/review'] = ['check', 'the check stays on record; edit the wording and check again'];
      Cat.UNDO_TABLE['form/publish'] = ['content', 'takes the form down again (or puts the earlier version back)']; Cat.UNDO_TABLE['form/close'] = ['content', 'reopens the form'];
      Cat.UNDO_TABLE['form/restore'] = ['content', 'closes the form again']; Cat.UNDO_TABLE['form/remove'] = ['create', 'brings the form back'];
      Cat.UNDO_TABLE['form/submit'] = ['record', 'a response is a record; mark it deleted in Responses to erase the answers']; Cat.UNDO_TABLE['form/handle'] = ['content', 'puts the responses back in their earlier state'];
    }
  }
  defineActions();

  /* ---------------- the sample's own forms, seeded once at world creation (deterministic: hashes, not a random stream) ---------------- */
  function h(a, b) { return MC.util.fnv1a(a + '|' + b); }
  FM.seed = function (w) {
    if (!w || !w.profiles || !w.profiles.n || FM.slice(w).order.length) return;
    var off0 = 0;
    var P = w.profiles, n = P.n, br = brandOf(w), NV = (MC.data && MC.data.NEVER) || -9999;
    var guide = FL.cleanForm({ title: 'Trail guide sign-up', intro: 'Our free guide to the best day hikes, with a gear list.', fields: [
      { id: 'f1', type: 'email', label: 'Email', required: true, map: 'email' }, { id: 'f2', type: 'text', label: 'First name', name: 'first_name', map: 'first_name', progressive: true },
      { id: 'f3', type: 'select', label: 'What do you do most?', name: 'favourite_activity', map: 'favourite_activity', options: ['Hiking', 'Camping', 'Climbing', 'Running'] }, { id: 'f4', type: 'phone', label: 'Phone number', name: 'phone', map: 'phone' },
      { id: 'f5', type: 'hidden', label: 'Source', name: 'utm_source', source: 'utm_source' }],
      consent: { enabled: true, channels: ['email'], topics: ['stories'], text: FL.DEFAULT_CONSENT_TEXT, privacyUrl: br.privacy, sender: br.name, lawful: 'consent' },
      confirmation: { message: 'Thanks. The guide is on its way to your inbox.' }, settings: { submitLabel: 'Send me the guide', goalTarget: 500 }, theme: { accent: br.accent } });
    var wait = FL.cleanForm({ title: 'Gift guide waitlist', intro: 'Be first to see the holiday gift guide.', fields: [{ id: 'f1', type: 'email', label: 'Email', required: true, map: 'email' }, { id: 'f2', type: 'text', label: 'First name', name: 'first_name', map: 'first_name' }],
      consent: { enabled: true, channels: ['email'], text: 'Yes, email me when the gift guide is ready, and the odd offer.', privacyUrl: br.privacy, sender: br.name, lawful: 'consent' }, settings: { submitLabel: 'Put me on the list' }, theme: { accent: br.accent } });
    var snap = clone(guide); snap.version = 1; snap.id = 'fm-1'; snap.slug = 'trail-guide';
    var f1 = assign({ id: 'fm-1', name: 'Trail guide sign-up', slug: 'trail-guide', status: 'live', ver: 2, pubVersion: 1, pageId: null, campaignId: null, goalId: null, createdTick: -24 * 34, updatedTick: -24 * 34, author: 'agent:designer', updatedBy: 'agent:designer',
      review: { ver: 2, verdict: 'pass', reasons: [], tick: -24 * 34, by: 'reviewer' }, published: { version: 1, def: snap, tick: -24 * 33, by: 'user' } }, guide);
    var f2 = assign({ id: 'fm-2', name: 'Gift guide waitlist', slug: 'gift-guide-waitlist', status: 'draft', ver: 1, pubVersion: 0, published: null, review: null, pageId: null, campaignId: null, goalId: null, createdTick: -24 * 3, updatedTick: -24 * 3, author: 'agent:designer', updatedBy: 'agent:designer' }, wait);
    var off = Math.floor((w.meta.seedTarget || 0) / 24);
    ['createdTick', 'updatedTick'].forEach(function (k) { f1[k] += off * 24; f2[k] += off * 24; });
    f1.review.tick += off * 24; f1.published.tick += off * 24;
    sliceSet(w, { byId: { 'fm-1': f1, 'fm-2': f2 }, order: ['fm-1', 'fm-2'] });
    // 30 days of views, starts and field progress, and 54 responses from sample customers who already agreed to email
    var stats = { 'fm-1': { byDay: {}, fields: { f1: { r: 168, f: 160, e: 14, ms: 168 * 5200 }, f2: { r: 160, f: 142, e: 0, ms: 160 * 3100 }, f3: { r: 142, f: 128, e: 0, ms: 142 * 2400 }, f4: { r: 128, f: 70, e: 22, ms: 128 * 9800 } } } };
    var DAY = 0; for (var d = -29; d <= 0; d++) { var wk = ((d % 7) + 7) % 7, v = 5 + (h('v', d) % 6) + (wk === 2 || wk === 3 ? 3 : 0); stats['fm-1'].byDay[d + off] = { v: v, u: Math.max(1, v - 1 - (h('u', d) % 2)), s: Math.max(1, Math.round(v * 0.62)) }; DAY += v; }
    var pool = [], i; for (i = 0; i < n && pool.length < 400; i++) { var j = (i * 7 + 13) % n; if ((P.consent[j] & 1) && !(P.unsub[j] & 1)) pool.push(j); }
    var subs = [], SRC = ['news', 'news', 'instagram', 'direct', 'google', 'friend'], ACT = ['Hiking', 'Hiking', 'Camping', 'Climbing', 'Running'];
    for (i = 0; i < 54 && pool.length; i++) {
      var idx = pool[h('p', i) % pool.length], day = -((h('d', i) % 30)) + off, tick = day * 24 + (8 + h('t', i) % 12), spam = i % 18 === 17, name = String(P.name[idx] || 'Customer').split(' ')[0];
      var email = name.toLowerCase() + (idx % 90) + '@example.com', answers = { first_name: name, favourite_activity: ACT[h('a', i) % ACT.length], _email: MASK(email) };
      if (h('ph', i) % 100 < 55) answers.phone = '+1•••••' + ('0' + (h('pn', i) % 100)).slice(-2);
      var src = SRC[h('s', i) % SRC.length];
      subs.push({ id: 's-' + (i + 1), formId: 'fm-1', ver: 1, status: spam ? 'spam' : (i % 4 === 0 ? 'handled' : 'new'), tick: tick, person: spam ? null : P.id[idx], contact: 'c' + idx, isNew: h('k', i) % 5 !== 0, answers: answers, hidden: { utm_source: src }, source: src, page: 'https://fernway.co/guides', utm: { utm_source: src },
        consent: spam ? [] : [{ channel: 'email', status: 'subscribed', text: FL.DEFAULT_CONSENT_TEXT, textHash: FL.textHash(FL.DEFAULT_CONSENT_TEXT), version: 1, formId: 'fm-1' }], suppressed: false, test: false, spamReason: spam ? 'honeypot' : undefined,
        effects: { event: spam ? null : 'form_submitted', consent: [], dropped: [], trigger: [] }, device: h('dv', i) % 10 < 6 ? 'phone' : 'desktop' });
      if (!spam && MC.programs && MC.programs.note) MC.programs.note(w, 'form_submitted', idx, tick, 1);
    }
    sliceSet(w, { subs: [], stats: {}, seen: {} });
    subs.sort(function (a, b) { return a.tick - b.tick || (a.id < b.id ? -1 : 1); }).forEach(function (s, k) { s.id = 's-' + (k + 1); });
    sliceSet(w, { subs: subs, stats: stats, seen: {} });
  };
  /* ---------------- Content Library type (P8B registry: Forms are one of the things the Library lists) ---------------- */
  function libraryType() {
    return { id: 'form', label: 'Form', plural: 'Forms', order: 90, blurb: 'Capture sign-ups from a page or a pop-up.',
      items: function (w) {
        return FM.forms(w).map(function (f) {
          var c = FM.counts(w, f.id);
          return { id: f.id, name: f.name, status: f.status === 'live' ? 'Live' : (f.status === 'closed' ? 'Closed' : 'Draft'), tone: f.status === 'live' ? 'good' : 'neutral', owner: MC.library && MC.library.owner ? MC.library.owner(f.author) : { id: 'user', label: 'You' },
            updated: f.updatedTick, meta: c.submits ? c.submits + ' responses' + (FM.pagesUsing(w, f).length ? '' : ', not on a page') : 'No responses yet', url: FM.publicUrl(w, f),
            thumb: { kind: 'text', title: f.title || f.name, lines: f.fields.slice(0, 3).map(function (x) { return x.label; }) } };
        });
      },
      open: function (item) { if (FM.ui) { FM.ui.sel = item && item.id; FM.ui.tab = 'build'; FM.ui.noAuto = false; FM.ui.openTick = (FM.ui.openTick || 0) + 1; } if (MC.nav && MC.nav.go) MC.nav.go('content', { tab: 'forms', formId: item && item.id }); },
      create: function () { if (FM.ui) FM.ui.creating = true; if (MC.nav && MC.nav.go) MC.nav.go('content', { tab: 'forms', new: true }); } };
  }
  if (MC.contentTypes && MC.contentTypes.register) MC.contentTypes.register(libraryType());
  else { MC._pendingContentTypes = MC._pendingContentTypes || []; MC._pendingContentTypes.push(libraryType()); }
})();
