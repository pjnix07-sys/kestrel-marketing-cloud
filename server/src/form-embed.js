/* Marketing Cloud forms: embed.js. Put one script tag on any page:
     <script src="https://HOST/f/embed.js" data-form="WORKSPACE/SLUG" data-mode="inline" async></script>
   data-mode: inline (default, the form appears where the tag is, or in data-target), popup, slidein, banner.
   popup/slidein/banner open on data-trigger: click:#selector, time:5 (seconds), scroll:50 (percent), exit. data-once: visit | week | always (default visit).
   data-hide-known="1" hides the form for people who already sent it on this browser. data-consent="1" says the visitor accepted your cookie banner,
   so the form may keep its own visitor id cookie; without it the visitor id lives for the page view only.
   The form always lives in an iframe from our own origin: nothing on your page can read what people type, and our scripts cannot touch your page.
   window.MCForms.on('success', fn) / on('ready'|'view'|'start'|'fieldChange'|'validationError'|'submit'|'close', fn); MCForms.open(slug), close(), prefill(values), setHidden(name, value). */
(function () {
  'use strict';
  if (window.MCForms && window.MCForms.__v) return;
  var script = document.currentScript, handlers = {}, frames = [];
  var MC = window.MCForms = { __v: 1, on: function (ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); }, off: function (ev, fn) { handlers[ev] = (handlers[ev] || []).filter(function (x) { return x !== fn; }); } };
  function emit(ev, data) { (handlers[ev] || []).slice().forEach(function (fn) { try { fn(data); } catch (e) { /* a host handler must not break us */ } }); (handlers['*'] || []).slice().forEach(function (fn) { try { fn(ev, data); } catch (e) { /* ignore */ } }); }
  var origin = (function () { try { return new URL(script.src).origin; } catch (e) { return ''; } })();
  function param(k) { var m = new RegExp('[?&]' + k + '=([^&#]*)').exec(location.search); return m ? m[1] : ''; }
  function mk(tag, props) { var e = document.createElement(tag); Object.keys(props || {}).forEach(function (k) { if (k === 'style') Object.keys(props.style).forEach(function (s) { e.style[s] = props.style[s]; }); else e.setAttribute(k, props[k]); }); return e; }
  function urlFor(spec) {
    var q = ['e=1', 'u=' + encodeURIComponent(location.href.split('#')[0]), 'r=' + encodeURIComponent(document.referrer || '')];
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'campaign', 'message', 'goal', 'p'].forEach(function (k) { var v = param(k); if (v) q.push(k + '=' + v); });
    if (spec.consent) q.push('c=1');
    Object.keys(spec.prefill || {}).forEach(function (k) { q.push(encodeURIComponent(k) + '=' + encodeURIComponent(spec.prefill[k])); });
    return origin + '/f/' + spec.path + '?' + q.join('&');
  }
  function frameFor(spec, title) {
    var f = mk('iframe', { src: urlFor(spec), title: title || 'Sign-up form', loading: 'lazy', referrerpolicy: 'no-referrer', style: { width: '100%', border: '0', display: 'block', height: '420px', colorScheme: 'light dark' } });
    f.setAttribute('allowtransparency', 'true'); frames.push({ el: f, spec: spec });
    return f;
  }
  window.addEventListener('message', function (e) {
    var d = e.data; if (e.origin !== origin || !d || d.mcforms !== 1) return;
    frames.forEach(function (fr) {
      if (fr.el.contentWindow !== e.source) return;
      if (d.event === 'resize' && d.height && fr.spec.mode !== 'slidein') fr.el.style.height = Math.min(2400, Math.max(120, d.height)) + 'px';
      if (d.event === 'resize' && d.height && fr.spec.mode === 'slidein') fr.el.style.height = Math.min(600, Math.max(120, d.height)) + 'px';
      if (d.event === 'success') { try { localStorage.setItem('mcf_done_' + fr.spec.slug, String(Date.now())); } catch (x) { /* ignore */ } if (fr.spec.mode !== 'inline' && fr.spec.autoclose !== false) setTimeout(function () { fr.spec.close && fr.spec.close(); }, 2500); }
      if (d.event !== 'resize') emit(d.event, { formId: d.formId, slug: d.slug, id: d.id, field: d.field, key: d.key, url: d.url });
    });
  });
  function seenRecently(spec) {
    var once = spec.once; if (once === 'always') return false;
    try { var t = Number(localStorage.getItem('mcf_seen_' + spec.slug) || 0), win = once === 'week' ? 7 * 86400000 : 30 * 60000; return t && Date.now() - t < win; } catch (e) { return false; }
  }
  function markSeen(spec) { try { localStorage.setItem('mcf_seen_' + spec.slug, String(Date.now())); } catch (e) { /* ignore */ } }
  function known(spec) { try { return spec.hideKnown && !!localStorage.getItem('mcf_done_' + spec.slug); } catch (e) { return false; } }
  function openLayer(spec) {
    if (spec.el) return; var prev = document.activeElement;
    var f = frameFor(spec, spec.title || 'Form'), wrap, close = mk('button', { type: 'button', 'aria-label': 'Close', style: { position: 'absolute', top: '6px', right: '6px', minWidth: '44px', minHeight: '44px', border: '0', background: 'transparent', color: 'inherit', font: '24px/1 sans-serif', cursor: 'pointer' } });
    close.textContent = '×';
    if (spec.mode === 'popup') {
      var back = mk('div', { style: { position: 'fixed', inset: '0', background: 'rgba(0,0,0,.55)', zIndex: '2147483000', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' } });
      wrap = mk('div', { role: 'dialog', 'aria-modal': 'true', 'aria-label': spec.title || 'Form', style: { position: 'relative', background: '#fff', color: '#111', maxWidth: '560px', width: '100%', maxHeight: '90vh', overflow: 'auto', borderRadius: '4px', padding: '20px 12px 8px' } });
      wrap.appendChild(close); wrap.appendChild(f); back.appendChild(wrap); document.body.appendChild(back); spec.el = back;
      back.addEventListener('click', function (e) { if (e.target === back) spec.close(); });
    } else {
      wrap = mk('div', { role: 'region', 'aria-label': spec.title || 'Form', style: spec.mode === 'banner' ? { position: 'fixed', left: '0', right: '0', top: '0', zIndex: '2147483000', background: '#fff', color: '#111', boxShadow: '0 2px 8px rgba(0,0,0,.25)', padding: '8px 12px' } : { position: 'fixed', right: '16px', bottom: '16px', width: 'min(380px, calc(100vw - 32px))', zIndex: '2147483000', background: '#fff', color: '#111', boxShadow: '0 4px 20px rgba(0,0,0,.3)', borderRadius: '4px', padding: '20px 8px 4px' } });
      wrap.appendChild(close); wrap.appendChild(f); document.body.appendChild(wrap); spec.el = wrap;
    }
    spec.close = function () { if (!spec.el) return; spec.el.remove(); spec.el = null; frames = frames.filter(function (x) { return x.el !== f; }); document.removeEventListener('keydown', esc); if (prev && prev.focus) try { prev.focus(); } catch (e) { /* gone */ } emit('close', { slug: spec.slug }); };
    function esc(e) { if (e.key === 'Escape') spec.close(); }
    document.addEventListener('keydown', esc); close.addEventListener('click', function () { spec.close(); });
    markSeen(spec); close.focus();
  }
  function arm(spec) {
    if (known(spec)) return;
    var t = String(spec.trigger || ''), kind = t.split(':')[0], arg = t.slice(kind.length + 1);
    function go() { if (!spec.el && !seenRecently(spec)) openLayer(spec); }
    if (kind === 'click') { var el = document.querySelector(arg); if (el) el.addEventListener('click', function (e) { e.preventDefault(); if (!spec.el) openLayer(spec); }); }
    else if (kind === 'time') setTimeout(go, Math.max(0, Number(arg) || 5) * 1000);
    else if (kind === 'scroll') { var pct = Number(arg) || 50; var on = function () { var h = document.documentElement; if ((h.scrollTop + window.innerHeight) / h.scrollHeight * 100 >= pct) { window.removeEventListener('scroll', on); go(); } }; window.addEventListener('scroll', on, { passive: true }); }
    else if (kind === 'exit') document.addEventListener('mouseout', function once(e) { if (!e.relatedTarget && e.clientY <= 0) { document.removeEventListener('mouseout', once); go(); } });
    else go();
  }
  var specs = {};
  function build(sc) {
    var path = (sc.getAttribute('data-form') || '').replace(/^\/+|\/+$/g, '');
    if (!/^[0-9a-f-]{36}\/[a-z0-9][a-z0-9-]{0,59}$/i.test(path)) return;
    var spec = { path: path, slug: path.split('/')[1], mode: sc.getAttribute('data-mode') || 'inline', trigger: sc.getAttribute('data-trigger') || (sc.getAttribute('data-mode') === 'popup' ? 'time:5' : ''), once: sc.getAttribute('data-once') || 'visit',
      hideKnown: sc.getAttribute('data-hide-known') === '1', consent: sc.getAttribute('data-consent') === '1', title: sc.getAttribute('data-title') || '', prefill: {} };
    specs[spec.slug] = spec;
    if (spec.mode === 'inline') {
      if (known(spec)) return;
      var tgt = sc.getAttribute('data-target') ? document.querySelector(sc.getAttribute('data-target')) : null, box = mk('div', {}), f = frameFor(spec, spec.title || 'Form');
      box.appendChild(f); if (tgt) tgt.appendChild(box); else sc.parentNode.insertBefore(box, sc.nextSibling); spec.el = box;
    } else arm(spec);
  }
  MC.open = function (slug) { var s = slug ? specs[slug] : Object.keys(specs).map(function (k) { return specs[k]; })[0]; if (s && s.mode !== 'inline') openLayer(s); };
  MC.close = function (slug) { var s = slug ? specs[slug] : Object.keys(specs).map(function (k) { return specs[k]; })[0]; if (s && s.close) s.close(); };
  MC.prefill = function (values) { Object.keys(specs).forEach(function (k) { specs[k].prefill = Object.assign(specs[k].prefill, values); }); frames.forEach(function (fr) { try { fr.el.contentWindow.postMessage({ mcforms: 1, cmd: 'prefill', values: values }, origin); } catch (e) { /* not ready */ } }); };
  MC.setHidden = function (name, value) { frames.forEach(function (fr) { try { fr.el.contentWindow.postMessage({ mcforms: 1, cmd: 'setHidden', name: name, value: value }, origin); } catch (e) { /* not ready */ } }); };
  if (script) build(script);
  MC.scan = function () { [].forEach.call(document.querySelectorAll('script[data-form]'), function (sc) { if (sc !== script && !sc.__mcf) { sc.__mcf = 1; build(sc); } }); };
})();
