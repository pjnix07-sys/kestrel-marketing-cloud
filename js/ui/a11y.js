/* Marketing Cloud - accessibility preferences and helpers (Phase 7 lane N4; docs/UX-STANDARD.md rules 8 and 9).
   MC.a11y: three viewer preferences kept in this browser only (they are not workspace state, so they are not catalog actions):
     contrast  'auto' (follow the system) | 'more'  -> <html data-contrast="more"> (css/a11y.css)
     motion    'auto' (follow the system) | 'reduce' -> <html data-motion="reduce">
     text      'normal' | 'large'                    -> <html data-text="large">
   MC.a11y.announce(text) speaks a short status to screen readers through one polite live region.
   MC.ui.A11yControl is the Settings -> Appearance control. Loads before app.js so the attributes are set before first paint. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var A = MC.a11y = MC.a11y || {};
  var KEY = 'mc.a11y.v1';
  var OPTIONS = {
    contrast: ['auto', 'more'],
    motion: ['auto', 'reduce'],
    text: ['normal', 'large']
  };
  var state = { contrast: 'auto', motion: 'auto', text: 'normal' };
  var subs = [];

  function read() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(KEY);
      var o = raw ? JSON.parse(raw) : null;
      if (o && typeof o === 'object') Object.keys(OPTIONS).forEach(function (k) { if (OPTIONS[k].indexOf(o[k]) >= 0) state[k] = o[k]; });
    } catch (e) { /* storage unavailable: defaults */ }
  }
  function apply() {
    try {
      var el = document.documentElement;
      if (state.contrast === 'more') el.setAttribute('data-contrast', 'more'); else el.removeAttribute('data-contrast');
      if (state.motion === 'reduce') el.setAttribute('data-motion', 'reduce'); else el.removeAttribute('data-motion');
      if (state.text === 'large') el.setAttribute('data-text', 'large'); else el.removeAttribute('data-text');
    } catch (e) { /* no document */ }
  }
  A.OPTIONS = OPTIONS;
  A.get = function () { return { contrast: state.contrast, motion: state.motion, text: state.text }; };
  A.set = function (patch) {
    var changed = false;
    Object.keys(OPTIONS).forEach(function (k) {
      if (patch && OPTIONS[k].indexOf(patch[k]) >= 0 && state[k] !== patch[k]) { state[k] = patch[k]; changed = true; }
    });
    if (!changed) return;
    apply();
    try { if (window.localStorage) window.localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* conveniences only */ }
    subs.slice().forEach(function (fn) { try { fn(); } catch (e) { /* a bad subscriber must not block the rest */ } });
  };
  A.subscribe = function (fn) { subs.push(fn); return function () { var i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }; };
  // True when animation must be off: the viewer's setting, else the system's.
  A.reducedMotion = function () {
    if (state.motion === 'reduce') return true;
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  };

  /* ---------------- announcements ---------------- */
  var live = null;
  A.announce = function (text) {
    try {
      if (!live) {
        live = document.createElement('div');
        live.id = 'a11y-live';
        live.className = 'k-sr';
        live.setAttribute('role', 'status');
        live.setAttribute('aria-live', 'polite');
        live.setAttribute('aria-atomic', 'true');
        document.body.appendChild(live);
      }
      live.textContent = '';
      window.setTimeout(function () { if (live) live.textContent = String(text || ''); }, 30);
    } catch (e) { /* no document */ }
  };

  /* ---------------- keep focus clear of the fixed rail, bottom bar and drawers (WCAG 2.4.11) ----------------
     CSS scroll-padding handles ordinary scrolling; this covers focus that lands under a sticky bar inside a scroller. */
  function obscured(el) {
    var r = el.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    var x = Math.min(window.innerWidth - 1, Math.max(0, r.left + Math.min(r.width / 2, 20)));
    var y = Math.min(window.innerHeight - 1, Math.max(0, r.top + Math.min(r.height / 2, 10)));
    var top = document.elementFromPoint(x, y);
    return !!top && top !== el && !el.contains(top) && !top.contains(el);
  }
  document.addEventListener('focusin', function (e) {
    var el = e.target;
    if (!el || !el.getBoundingClientRect || el === document.body) return;
    window.setTimeout(function () {
      try {
        if (document.activeElement === el && obscured(el)) el.scrollIntoView({ block: 'center', inline: 'nearest' });
      } catch (x) { /* detached */ }
    }, 0);
  }, true);

  /* ---------------- Settings control ---------------- */
  function ChoiceRow(p) {
    var html = MC.html, Seg = MC.ui && MC.ui.Segmented;
    var st = window.React.useState(0), setV = st[1];
    window.React.useEffect(function () { return A.subscribe(function () { setV(function (n) { return n + 1; }); }); }, []);
    var cur = A.get()[p.k];
    return html`<div className="a11y-row">
      <p className="a11y-row-label" id=${p.id + '-l'}>${p.label}</p>
      ${Seg ? html`<${Seg} id=${p.id} label=${p.label} size="sm" options=${p.options} value=${cur} onChange=${function (v) { var o = {}; o[p.k] = v; A.set(o); }} />` : null}
      <p className="a11y-row-note">${p.note}</p>
    </div>`;
  }
  function A11yControl(p) {
    var html = MC.html;
    var id = (p && p.id) || 'a11y';
    return html`<div className="a11y-prefs" id=${id}>
      <${ChoiceRow} k="contrast" id=${id + '-contrast'} label="Contrast" note="High contrast makes text, borders and focus rings stronger. Automatic follows your device." options=${[{ value: 'auto', label: 'Automatic' }, { value: 'more', label: 'High contrast' }]} />
      <${ChoiceRow} k="motion" id=${id + '-motion'} label="Motion" note="Reduced motion removes sliding, fading and pulsing. Automatic follows your device." options=${[{ value: 'auto', label: 'Automatic' }, { value: 'reduce', label: 'Reduce motion' }]} />
      <${ChoiceRow} k="text" id=${id + '-text'} label="Text size" note="Larger text enlarges the page content; the rail and bars stay put." options=${[{ value: 'normal', label: 'Normal' }, { value: 'large', label: 'Larger' }]} />
    </div>`;
  }
  MC.ui = MC.ui || {};
  MC.ui.A11yControl = A11yControl;

  read();
  apply();
})();
