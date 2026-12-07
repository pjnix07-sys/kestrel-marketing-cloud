// The browser side of a hosted or embedded form. Shipped as /f/form.js, wrapped together with the shared rules (FL) from formlogic.js.
// It makes the page nicer (logic, steps, validation, progress) and sends the answers as JSON; the same page also works as a plain form post without it.
var cfgEl = document.getElementById('mcf-cfg'), formEl = document.getElementById('mcf');
if (cfgEl) {
  var cfg = JSON.parse(cfgEl.textContent), q = {}, qp = (location.search || '').replace(/^\?/, '').split('&');
  qp.forEach(function (p) { if (!p) return; var i = p.indexOf('='), k = decodeURIComponent(p.slice(0, i < 0 ? p.length : i)), v = i < 0 ? '' : decodeURIComponent(p.slice(i + 1).replace(/\+/g, ' ')); q[k] = v; });
  var embed = window.parent !== window, phone = window.matchMedia && matchMedia('(max-width: 600px)').matches;
  var base = { ws: formEl ? formEl.getAttribute('data-ws') : '', slug: formEl ? formEl.getAttribute('data-slug') : '' };
  var tokEl = formEl && formEl.querySelector('input[name=_t]'), tok = tokEl ? tokEl.value : '';
  var ext = {};   // values the host page set through MCForms.setHidden / prefill
  var vid = (function () {
    var m = /(?:^|; )mc_vid=([a-z0-9]{16,40})/.exec(document.cookie || ''); if (m) return m[1];
    var id = ''; try { var a = new Uint8Array(12); (window.crypto || window.msCrypto).getRandomValues(a); for (var i = 0; i < a.length; i++) id += ('0' + a[i].toString(36)).slice(-2); id = id.slice(0, 24); } catch (e) { id = String(Date.now()) + Math.random().toString(36).slice(2, 12); }
    id = id.replace(/[^a-z0-9]/g, 'a'); while (id.length < 16) id += 'a';
    // the visitor id is kept in a cookie only when the site said the visitor agreed to it (?c=1); otherwise it lives for this page view only
    if (q.c === '1') document.cookie = 'mc_vid=' + id + '; Max-Age=31536000; Path=/f; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
    return id;
  })();
  var T0 = Date.now();
  function post(event, data) { if (!embed) return; try { window.parent.postMessage(Object.assign({ mcforms: 1, event: event, formId: cfg.id, slug: base.slug }, data || {}), '*'); } catch (e) { /* ignore */ } }
  function beacon(body) {
    body.t = tok; body.vid = vid; body.dev = phone ? 'phone' : 'desktop'; body.src = q.utm_source || '';
    var url = '/f/' + base.ws + '/' + base.slug + '/view', json = JSON.stringify(body);
    try { if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([json], { type: 'application/json' }))) return; } catch (e) { /* fall through */ }
    try { fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json, keepalive: true, credentials: 'omit' }); } catch (e) { /* ignore */ }
  }
  if (!formEl) { post('ready', {}); post('view', {}); }
  else {
    var fields = cfg.fields, byId = {}, byName = {};
    fields.forEach(function (f) { byId[f.id] = f; byName[f.name] = f; });
    var skip = {}; (cfg.skip || []).forEach(function (id) { skip[id] = 1; });
    var wrap = function (id) { return formEl.querySelector('[data-f="' + id + '"]'); };
    var sumEl = document.getElementById('mcf-sum'), back = document.getElementById('mcf-back'), next = document.getElementById('mcf-next'), submit = document.getElementById('mcf-submit');
    var sections = [].slice.call(formEl.querySelectorAll('section.page'));
    var started = false, stat = {}, current = 0, sending = false;

    /* ----- hidden fields: where their values come from ----- */
    fields.forEach(function (f) {
      if (f.type !== 'hidden') return; var el = formEl.querySelector('[name="' + f.name + '"]'); if (!el) return;
      var s = f.source, v = '';
      if (/^utm_/.test(s)) v = q[s] || ''; else if (s === 'param') v = q[f.value || f.name] || ''; else if (s === 'referrer') v = q.r || document.referrer || ''; else if (s === 'page') v = q.u || (embed ? '' : location.href.split('?')[0]);
      else if (s === 'campaign' || s === 'message' || s === 'goal') v = q[s] || f.value || ''; else v = f.value || '';
      if (v) el.value = v.slice(0, 300);
    });
    fields.forEach(function (f) { if (f.type !== 'hidden' && q[f.name] !== undefined && !skip[f.id]) { /* prefill from the address is rendered by the server */ } });

    /* ----- reading the form ----- */
    function val(f) {
      var els = formEl.querySelectorAll('[name="' + f.name + '"]'), i, out;
      if (f.type === 'radio' || f.type === 'rating' || f.type === 'scale') { for (i = 0; i < els.length; i++) if (els[i].checked) return els[i].value; return ''; }
      if (f.type === 'checkboxes') { out = []; for (i = 0; i < els.length; i++) if (els[i].checked) out.push(els[i].value); return out; }
      if (f.type === 'checkbox') return els[0] ? (els[0].checked ? 'yes' : '') : '';
      if (f.type === 'name') { var a = formEl.querySelector('[name="' + f.name + '__first"]'), b = formEl.querySelector('[name="' + f.name + '__last"]'); var o = { first: a ? a.value : '', last: b ? b.value : '' }; return o.first || o.last ? o : ''; }
      if (f.type === 'address') { var ad = {}, any = false; ['line1', 'city', 'region', 'postcode', 'country'].forEach(function (k) { var e = formEl.querySelector('[name="' + f.name + '__' + k + '"]'); if (e && e.value) { ad[k] = e.value; any = true; } }); return any ? ad : ''; }
      if (f.type === 'table') { var rows = [], r, c; for (r = 0; r < f.rows; r++) { var row = []; for (c = 0; c < f.columns.length; c++) { var e2 = formEl.querySelector('[name="' + f.name + '__r' + r + 'c' + c + '"]'); row.push(e2 ? e2.value : ''); } if (row.join('')) rows.push(row); } return rows.length ? rows : ''; }
      if (f.type === 'file') { return els[0] && els[0].files && els[0].files[0] ? els[0].files[0].name : ''; }
      return els[0] ? els[0].value : '';
    }
    function setVal(f, v) {
      var els = formEl.querySelectorAll('[name="' + f.name + '"]'), i;
      if (f.type === 'radio' || f.type === 'rating' || f.type === 'scale') { for (i = 0; i < els.length; i++) els[i].checked = els[i].value === String(v); }
      else if (f.type === 'checkboxes') { var want = [].concat(v); for (i = 0; i < els.length; i++) els[i].checked = want.indexOf(els[i].value) >= 0; }
      else if (els[0] && f.type !== 'file') els[0].value = v;
    }
    function answersById() { var a = {}; fields.forEach(function (f) { if (!FL.DISPLAY[f.type] && !skip[f.id]) { var v = val(f); if (v !== '' && !(Array.isArray(v) && !v.length)) a[f.id] = v; } }); return a; }
    var formDef = { fields: fields, rules: cfg.rules };

    /* ----- logic: hide, show, require, set, skip ----- */
    var lastEval = null;
    function applyLogic() {
      var ev = lastEval = FL.evaluate(formDef, answersById());
      fields.forEach(function (f) {
        var w = wrap(f.id); if (!w) return;
        w._lh = !!ev.hidden[f.id];
        var req = ev.required[f.id] !== undefined ? ev.required[f.id] : f.required;
        [].forEach.call(w.querySelectorAll('input,select,textarea,fieldset'), function (e) { if (req && !FL.DISPLAY[f.type]) e.setAttribute('aria-required', 'true'); else e.removeAttribute('aria-required'); if (e.tagName !== 'FIELDSET' && w._lh) e.disabled = true; else if (e.tagName !== 'FIELDSET') e.disabled = false; });
        if (ev.values[f.id] !== undefined && !w._lh && val(f) !== ev.values[f.id]) setVal(f, ev.values[f.id]);
      });
      sections.forEach(function (s) { s._lh = !!ev.pagesHidden[s.getAttribute('data-p')]; });
      paint();
    }
    function mode() { var p = cfg.presentation; return p === 'steps' || (p === 'auto' && phone) ? 'steps' : 'page'; }
    // A unit is what the visitor sees at once: one page, or in steps mode one question (with any heading just above it). { els: [elements], sec: section }
    function units() {
      var steps = mode() === 'steps', out = [], pend = [];
      sections.forEach(function (s) {
        if (s._lh) return;
        if (!steps) { out.push({ els: [s], sec: s }); return; }
        [].forEach.call(s.querySelectorAll('.row > [data-f]'), function (w) {
          if (w._lh) return;
          if (w.tagName === 'H2' || w.tagName === 'P') { pend.push(w); return; }
          out.push({ els: pend.concat([w]), sec: s }); pend = [];
        });
      });
      if (steps) {
        var cons = document.getElementById('w_consent');
        if (cons) out.push({ els: pend.concat([cons.parentNode]), sec: sections[sections.length - 1], consent: true });
        else if (pend.length && out.length) out[out.length - 1].els = out[out.length - 1].els.concat(pend);
      }
      return out;
    }
    var bar = null, barText = null;
    function paint() {
      var steps = mode() === 'steps', us = units(), multi = us.length > 1;
      if (current >= us.length) current = Math.max(0, us.length - 1);
      var cur = us[current], shown = {};
      if (cur) cur.els.forEach(function (e) { shown[e.id || ''] = 1; });
      sections.forEach(function (s) { s.hidden = !!s._lh || (multi && cur && (steps ? cur.sec !== s : cur.els[0] !== s)); });
      [].forEach.call(formEl.querySelectorAll('[data-f]'), function (w) { w.hidden = !!w._lh || (multi && steps && !!cur && cur.els.indexOf(w) < 0); });
      var cons = document.getElementById('w_consent');
      if (cons) cons.parentNode.hidden = multi && steps ? !(cur && cur.consent) : false;
      back.hidden = !multi || current === 0; next.hidden = !multi || current >= us.length - 1; submit.hidden = multi && current < us.length - 1;
      if (multi && cfg.progress !== 'none') {
        if (!bar) { bar = document.createElement('div'); bar.className = 'bar'; bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-label', 'Progress'); bar.appendChild(document.createElement('span')); barText = document.createElement('p'); barText.className = 'help'; barText.setAttribute('aria-live', 'polite'); formEl.insertBefore(barText, formEl.firstChild); formEl.insertBefore(bar, formEl.firstChild); }
        bar.setAttribute('aria-valuemin', '1'); bar.setAttribute('aria-valuemax', String(us.length)); bar.setAttribute('aria-valuenow', String(current + 1)); bar.firstChild.style.width = Math.round(((current + 1) / us.length) * 100) + '%'; barText.textContent = (steps ? 'Question ' : 'Page ') + (current + 1) + ' of ' + us.length;
      } else if (bar) { bar.remove(); barText.remove(); bar = null; }
    }

    /* ----- validation ----- */
    function showErr(f, key) { var w = wrap(f.id), e = document.getElementById('e_' + f.id); if (!w || !e) return; e.textContent = key ? (cfg.msgs[key] || cfg.msgs.format) : ''; e.hidden = !key; var inp = w.querySelector('input,select,textarea'); if (inp) { if (key) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid'); } }
    function checkOne(f) {
      var ev = lastEval || FL.evaluate(formDef, answersById()); if (ev.hidden[f.id] || skip[f.id]) return null;
      var req = ev.required[f.id] !== undefined ? ev.required[f.id] : f.required, r = FL.checkField(f, ev.answers[f.id] === undefined ? '' : ev.answers[f.id], req);
      return r.key || null;
    }
    function checkUnit(u) {
      var bad = [];
      var ws = []; u.els.forEach(function (e) { if (e.hasAttribute && e.hasAttribute('data-f')) ws.push(e); else if (e.querySelectorAll) [].forEach.call(e.querySelectorAll('[data-f]'), function (x) { ws.push(x); }); });
      ws.forEach(function (w) { var f = byId[w.getAttribute('data-f')]; if (!f || FL.DISPLAY[f.type]) return; var k = checkOne(f); showErr(f, k); if (k) { bad.push(f); stat[f.name] = stat[f.name] || { r: 0, f: 0, e: 0, ms: 0 }; stat[f.name].e = 1; } });
      if (u.consent && cfg.consentRequired) { var ok = !!formEl.querySelector('[name=_c_email]:checked,[name=_c_sms]:checked'), ce = document.getElementById('e_consent'); if (ce) { ce.textContent = cfg.msgs.consent; ce.hidden = ok; } if (!ok) bad.push({ id: 'consent', name: '_consent', label: 'Permission' }); }
      return bad;
    }
    function summary(bad) {
      if (!sumEl) return; sumEl.innerHTML = '';
      var p = document.createElement('p'); p.textContent = bad.length === 1 ? 'One thing needs fixing:' : bad.length + ' things need fixing:'; sumEl.appendChild(p);
      bad.forEach(function (f) { var a = document.createElement('a'), w = f.id === 'consent' ? document.getElementById('w_consent') : wrap(f.id); a.href = '#'; a.textContent = f.label || f.name; a.addEventListener('click', function (ev) { ev.preventDefault(); gotoField(f); }); var d = document.createElement('p'); d.appendChild(a); sumEl.appendChild(d); });
      sumEl.hidden = false; sumEl.focus();
    }
    function gotoField(f) {
      var us = units(), w = f.id === 'consent' ? document.getElementById('w_consent') : wrap(f.id);
      for (var i = 0; i < us.length; i++) if (us[i].els.some(function (e) { return e === w || e.contains(w) || (w && w.contains && w.contains(e)); })) { current = i; break; }
      paint(); var inp = w && w.querySelector('input,select,textarea'); if (inp) inp.focus();
    }
    function fire(f, key) { post('validationError', { field: f.name, key: key }); }

    next.addEventListener('click', function () { var us = units(), bad = checkUnit(us[current]); if (bad.length) { focusFirst(); bad.forEach(function (f) { fire(f, 'invalid'); }); return; } if (sumEl) sumEl.hidden = true; current++; skipHidden(1); paint(); focusFirst(); });
    back.addEventListener('click', function () { current = Math.max(0, current - 1); skipHidden(-1); paint(); focusFirst(); });
    function skipHidden() { if (lastEval && lastEval.skipTo) { var us = units(); for (var i = 0; i < us.length; i++) if (us[i].sec && us[i].sec.getAttribute('data-p') === lastEval.skipTo) { if (i > current) current = i; break; } } }
    function focusFirst() { var us = units(), u = us[current], inp = null; if (u) u.els.some(function (e) { inp = e.querySelector ? e.querySelector('input:not([type=hidden]),select,textarea') : null; return !!inp; }); if (inp) inp.focus(); }

    /* ----- progress beacons ----- */
    function st(f) { return stat[f.name] = stat[f.name] || { r: 0, f: 0, e: 0, ms: 0, t: 0 }; }
    formEl.addEventListener('focusin', function (e) { var w = e.target.closest && e.target.closest('[data-f]'); if (!w) return; var f = byId[w.getAttribute('data-f')]; if (!f) return; var s = st(f); s.r = 1; s.t = Date.now(); if (!started) { started = true; beacon({ k: 'start' }); post('start', {}); } });
    formEl.addEventListener('focusout', function (e) { var w = e.target.closest && e.target.closest('[data-f]'); if (!w) return; var f = byId[w.getAttribute('data-f')]; if (!f) return; var s = st(f); if (s.t) { s.ms += Date.now() - s.t; s.t = 0; } var v = val(f); if (v !== '' && !(Array.isArray(v) && !v.length)) s.f = 1; });
    function flush() { var out = {}, n = 0; Object.keys(stat).forEach(function (k) { var s = stat[k]; if (s.r || s.e) { out[k] = { r: s.r, f: s.f, e: s.e, ms: s.ms }; n++; } }); stat = {}; if (n) beacon({ k: 'fields', fields: out }); }
    window.addEventListener('pagehide', flush); document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flush(); });
    formEl.addEventListener('input', function (e) { applyLogic(); var w = e.target.closest && e.target.closest('[data-f]'); if (w) { var f = byId[w.getAttribute('data-f')]; if (f) { showErr(f, null); post('fieldChange', { field: f.name }); } } });
    formEl.addEventListener('change', function () { applyLogic(); });

    /* ----- submit ----- */
    formEl.addEventListener('submit', function (ev) {
      ev.preventDefault(); if (sending) return;
      applyLogic();
      var bad = [], us = units(), all = mode() === 'steps' ? us : us;
      fields.forEach(function (f) { if (FL.DISPLAY[f.type]) return; var k = checkOne(f); showErr(f, k); if (k) { bad.push(f); fire(f, k); var s = st(f); s.e = 1; } });
      if (cfg.consentRequired && !formEl.querySelector('[name=_c_email]:checked,[name=_c_sms]:checked')) { var ce = document.getElementById('e_consent'); if (ce) { ce.textContent = cfg.msgs.consent; ce.hidden = false; } bad.push({ id: 'consent', name: '_consent', label: 'Permission' }); }
      if (bad.length) { summary(bad); gotoField(bad[0]); sumEl.focus(); return; }
      if (sumEl) sumEl.hidden = true;
      var a = {}, byn = FL.validate(formDef, (function () { var o = {}; fields.forEach(function (f) { if (!FL.DISPLAY[f.type] && !skip[f.id]) { var v = val(f); if (v !== '' && !(Array.isArray(v) && !v.length)) o[f.name] = v; } }); return o; })()); a = byn.values;
      Object.keys(ext).forEach(function (k) { if (a[k] === undefined && byName[k]) a[k] = ext[k]; });
      var meta = { utm: { utm_source: q.utm_source, utm_medium: q.utm_medium, utm_campaign: q.utm_campaign, utm_term: q.utm_term, utm_content: q.utm_content }, referrer: q.r || document.referrer || '', page: q.u || (embed ? '' : location.href.split('?')[0]), vid: vid, campaign: q.campaign || '', message: q.message || '', goal: q.goal || '', device: phone ? 'phone' : 'desktop', ms: Date.now() - T0 };
      var body = { _t: tok, _p: (formEl.querySelector('input[name=_p]') || {}).value || '', _m: meta, answers: a, consent: { email: !!formEl.querySelector('[name=_c_email]:checked'), sms: !!formEl.querySelector('[name=_c_sms]:checked') } };
      var hp = formEl.querySelector('input[name="' + cfg.hp + '"]'); if (hp && hp.value) body[cfg.hp] = hp.value;
      sending = true; submit.disabled = true; submit.setAttribute('aria-busy', 'true'); post('submit', {}); flush();
      fetch('/f/' + base.ws + '/' + base.slug + '/submit', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body), credentials: 'omit' }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { s: r.status, j: j }; }); }).then(function (r) {
        sending = false; submit.disabled = false; submit.removeAttribute('aria-busy');
        if (r.s === 200 && r.j.ok) { done(r.j); return; }
        if (r.s === 422 && r.j.errors) { var bad2 = []; Object.keys(r.j.errors).forEach(function (n) { var f = byName[n]; if (f) { showErr(f, r.j.errors[n]); bad2.push(f); } else if (n === '_consent') { var ce2 = document.getElementById('e_consent'); if (ce2) { ce2.textContent = cfg.msgs.consent; ce2.hidden = false; } bad2.push({ id: 'consent', name: '_consent', label: 'Permission' }); } }); if (bad2.length) { summary(bad2); gotoField(bad2[0]); } return; }
        var msg = r.j && r.j.error ? r.j.error : (r.s === 429 ? 'Too many tries right now. Wait a minute and try again.' : 'Something went wrong. Please try again.');
        if (sumEl) { sumEl.innerHTML = ''; var p = document.createElement('p'); p.textContent = msg; sumEl.appendChild(p); sumEl.hidden = false; sumEl.focus(); }
      }, function () { sending = false; submit.disabled = false; submit.removeAttribute('aria-busy'); if (sumEl) { sumEl.innerHTML = ''; var p = document.createElement('p'); p.textContent = 'We could not reach the server. Check your connection and try again.'; sumEl.appendChild(p); sumEl.hidden = false; sumEl.focus(); } });
    });
    function done(j) {
      post('success', { id: j.id });
      try { localStorage.setItem('mcf_done_' + base.slug, String(Date.now())); } catch (e) { /* storage may be blocked */ }
      if (j.next && j.next.type === 'redirect' && /^https:\/\//.test(j.next.url)) { post('redirect', { url: j.next.url }); window.location.assign(j.next.url); return; }
      var m = document.createElement('p'); m.className = 'ok'; m.setAttribute('role', 'status'); m.tabIndex = -1; m.textContent = (j.next && j.next.message) || cfg.goodbye || 'Thanks.';
      formEl.replaceWith(m); m.focus(); resize();
    }
    /* ----- the host page can talk to us (MCForms.prefill, setHidden) ----- */
    window.addEventListener('message', function (e) {
      var d = e.data; if (!d || d.mcforms !== 1 || e.source !== window.parent) return;
      if (d.cmd === 'prefill' && d.values) Object.keys(d.values).forEach(function (k) { var f = byName[k]; if (f && f.type !== 'hidden' && !FL.DISPLAY[f.type]) { setVal(f, String(d.values[k]).slice(0, 300)); } });
      if (d.cmd === 'setHidden' && d.name && byName[d.name]) { var h = formEl.querySelector('[name="' + d.name + '"]'); if (h) h.value = String(d.value).slice(0, 300); ext[d.name] = String(d.value).slice(0, 300); }
      applyLogic();
    });
    function resize() { post('resize', { height: Math.ceil(document.documentElement.scrollHeight) }); }
    if (window.ResizeObserver) new ResizeObserver(resize).observe(document.body); window.addEventListener('load', resize);
    applyLogic(); beacon({ k: 'view' }); post('ready', {}); post('view', {});
    // known and returning visitors who have not finished: nothing to do here; hosts use data-hide-known in embed.js
    if (cfg.welcome) { /* shown by the server */ }
  }
}
