'use strict';
// Forms: the pure rules shared by the browser app (js/core/forms.js), the server (server/src/forms.js) and the public form script.
// The block between FORMLOGIC:BEGIN and FORMLOGIC:END is byte-identical in js/core/forms.js (tools/p8c-test.js checks it), so a form is
// validated, shown, hidden and required the same way in the builder, in the browser of a visitor and on the server that stores the answer.
// ES5 only, no DOM, no clock, no randomness: the same form and the same answers always give the same result.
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
module.exports = FL;
