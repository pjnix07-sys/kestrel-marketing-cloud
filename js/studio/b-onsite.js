/* Marketing Cloud - MC.studio.onsite (builders lane D): the builder parts for web pop-ups and in-app messages. The canvas stays the editor.
   - Stage: draws the design in place on a browser or an app screen, in the chosen layout (web: modal, slide-in corner, top banner, bottom bar,
     full screen; in-app: modal, full screen, slide-up, banner), with the page dimmed behind where that applies and the close control drawn.
   - LayoutBar: the layout switch and the one plain sentence about when it shows.
   - Side: the right-hand tabs, Design (the inspector) and When it shows (close and dismiss, pages, trigger, audience, frequency).
   - lint: checks for the new settings, added to MC.studio.lint.lint so the studio's Checks list and counts include them.
   - templates: 4 real starters each for web and in-app (the New drawer).
   Everything is stored on the design (settings.layout, settings.close, settings.display) and saved through studio/save. No new catalog action. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  var O = S.onsite = S.onsite || {};
  function Mo() { return S.model; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function clampN(v, lo, hi, d) { v = +v; if (!isFinite(v)) return d; return Math.max(lo, Math.min(hi, Math.round(v))); }

  O.has = function (kind) { return kind === 'web' || kind === 'inapp'; };
  O.LAYOUTS = {
    web: [{ id: 'modal', label: 'Pop-up', hint: 'In the middle, the page dimmed behind it.' }, { id: 'corner', label: 'Slide-in', hint: 'A small card in the bottom corner.' }, { id: 'top', label: 'Top banner', hint: 'A bar across the top of the page.' },
      { id: 'bottom', label: 'Bottom bar', hint: 'A bar across the bottom of the page.' }, { id: 'full', label: 'Full screen', hint: 'Covers the whole page.' }],
    inapp: [{ id: 'modal', label: 'Pop-up', hint: 'In the middle, the app dimmed behind it.' }, { id: 'full', label: 'Full screen', hint: 'Covers the whole screen.' }, { id: 'slideup', label: 'Slide-up', hint: 'Rises from the bottom edge.' },
      { id: 'banner', label: 'Banner', hint: 'A bar across the top of the screen.' }]
  };
  var WIDTH = { web: { modal: 680, corner: 360, top: 970, bottom: 970, full: 970 }, inapp: { modal: 320, full: 360, slideup: 360, banner: 360 } };
  O.TRIGGERS = {
    web: [{ id: 'load', label: 'After the page loads' }, { id: 'scroll', label: 'When they scroll down' }, { id: 'exit', label: 'When they go to leave' }, { id: 'click', label: 'When they click something' }],
    inapp: [{ id: 'load', label: 'After the app opens' }, { id: 'event', label: 'When they do something in the app' }]
  };
  var EVENTS = [{ id: 'session_start', label: 'Opens the app' }, { id: 'cart_add', label: 'Adds to cart' }, { id: 'purchase', label: 'Places an order' }, { id: 'push_click', label: 'Taps a push' }];
  O.EVENTS = function () { var T = MC.chx && MC.chx.TRIGGERS; return T ? Object.keys(T).map(function (k) { return { id: k, label: T[k] }; }) : EVENTS; };

  /* ---------------- the design's settings, with defaults for older designs ---------------- */
  function layoutOf(doc) { var l = doc && doc.settings && doc.settings.layout, ok = Mo().ONSITE_LAYOUTS[doc.kind] || []; return ok.indexOf(l) >= 0 ? l : 'modal'; }
  function closeOf(doc) { var d = Mo().onsiteDefaults(doc.kind), c = doc.settings && isObj(doc.settings.close) ? doc.settings.close : {}; return Object.assign({}, d.close, c); }
  function displayOf(doc) {
    var d = Mo().onsiteDefaults(doc.kind).display, s = doc.settings && isObj(doc.settings.display) ? doc.settings.display : {};
    return { pages: Object.assign({}, d.pages, isObj(s.pages) ? s.pages : {}), trigger: Object.assign({}, d.trigger, isObj(s.trigger) ? s.trigger : {}), audience: s.audience === undefined ? d.audience : str(s.audience),
      frequency: Object.assign({}, d.frequency, isObj(s.frequency) ? s.frequency : {}), stopOnConversion: s.stopOnConversion === undefined ? d.stopOnConversion : !!s.stopOnConversion };
  }
  O.layoutOf = layoutOf; O.closeOf = closeOf; O.displayOf = displayOf;
  function layoutLabel(kind, id) { var l = (O.LAYOUTS[kind] || []).filter(function (x) { return x.id === id; })[0]; return l ? l.label : id; }
  function segName(world, id) { var g = world && world.segments && world.segments.byId && world.segments.byId[id]; return g ? g.name : ''; }

  /* ---------------- one plain sentence ---------------- */
  function every(days) { return days === 1 ? 'once a day' : days === 7 ? 'once a week' : days === 14 ? 'once every 2 weeks' : days === 30 ? 'once a month' : 'once every ' + days + ' days'; }
  O.sentence = function (doc, world) {
    var web = doc.kind === 'web', d = displayOf(doc), tr = d.trigger, pg = d.pages, v = str(pg.value).trim(), where, when, who, how;
    if (web) where = !v ? 'on every page' : pg.mode === 'equals' ? 'on ' + v : 'on pages with ' + v + ' in the address';
    else where = !v ? 'on every screen' : pg.mode === 'equals' ? 'on the ' + v + ' screen' : 'on screens with ' + v + ' in the name';
    if (tr.type === 'scroll') when = 'once they scroll ' + clampN(tr.percent, 1, 100, 50) + '% down';
    else if (tr.type === 'exit') when = 'when they go to leave';
    else if (tr.type === 'click') when = str(tr.selector).trim() ? 'when they click ' + str(tr.selector).trim() : 'when they click (pick what)';
    else if (tr.type === 'event') { var ev = O.EVENTS().filter(function (e) { return e.id === tr.event; })[0]; when = tr.event ? 'when someone ' + (ev ? ev.label.toLowerCase() : tr.event) : 'when an app event happens (pick which)'; }
    else { var sec = clampN(tr.seconds, 0, 600, 0); when = sec ? 'after ' + sec + ' second' + (sec === 1 ? '' : 's') : (web ? 'right away' : 'as soon as the app opens'); }
    who = d.audience ? (segName(world, d.audience) || 'a segment that is gone') : 'everyone';
    how = d.frequency.type === 'once' ? 'once per person' : d.frequency.type === 'every' ? (web ? 'every visit' : 'every time') : 'at most ' + every(clampN(d.frequency.days, 1, 365, 7));
    return 'Shows ' + where + ' ' + when + ' to ' + who + ', ' + how + (d.stopOnConversion ? ', and stops once they convert' : '') + '.';
  };

  /* ---------------- checks ---------------- */
  O.lint = function (doc, world) {
    var out = [], web = doc.kind === 'web', L = layoutOf(doc), C = closeOf(doc), d = displayOf(doc), tr = d.trigger, name = web ? 'pop-up' : 'message';
    function add(rule, severity, title, detail, fix) { out.push({ id: 'onsite-' + rule, rule: 'onsite-' + rule, severity: severity, nodeId: null, title: title, detail: detail, fix: fix || null }); }
    var fixClose = { label: 'Add a close button', op: { kind: 'setting', key: 'close', value: Object.assign({}, C, { button: 'x' }) } };
    if (C.button === 'none' && (L === 'modal' || L === 'full' || L === 'slideup')) {
      var other = (L !== 'full' && C.outside) || (web && C.esc) || (!web && C.swipe && L === 'slideup');
      add('close', other ? 'warn' : 'error', 'This ' + layoutLabel(doc.kind, L).toLowerCase() + ' has no close button', other ? 'People can still dismiss it another way, but most look for the x first.' : 'Nothing closes it. People will be stuck behind it' + (web ? ', and Google can lower pages that block the content.' : '.'), fixClose);
    }
    if (!web && tr.type === 'exit') add('exit', 'error', 'Exit intent does not exist in an app', 'Apps have no mouse leaving a page. Use the app opening or an app event.', { label: 'Show after the app opens', op: { kind: 'setting', key: 'display', value: Object.assign({}, d, { trigger: Object.assign({}, tr, { type: 'load' }) }) } });
    if (web && (tr.type === 'event')) add('event', 'error', 'App events only work in an app', 'Pick a page trigger for a web pop-up.', null);
    if (tr.type === 'click' && !str(tr.selector).trim()) add('selector', 'error', 'Say what they click', 'The trigger waits for a click on something, for example #size-guide or .add-to-cart.', null);
    if (tr.type === 'event' && !str(tr.event).trim()) add('eventname', 'error', 'Pick the app event', 'The trigger waits for something to happen in the app.', null);
    if (tr.type === 'scroll' && (+tr.percent < 1 || +tr.percent > 100)) add('scroll', 'error', 'Scroll has to be between 1 and 100 percent', '', null);
    if (tr.type === 'load' && +tr.seconds > 120) add('delay', 'warn', 'A wait of over 2 minutes means most people never see it', 'Most visitors leave sooner than that.', null);
    if (web && tr.type === 'exit') add('exit-mobile', 'info', 'Exit intent works on computers only', 'Phones have no mouse to leave with, so those visitors never see this ' + name + '. Add a second one with a timer or a scroll for phones.', null);
    if (web && L === 'full' && tr.type === 'load' && +tr.seconds < 3) add('interstitial', 'warn', 'A full-screen pop-up right at the start is pushy', 'It covers the page before anyone has read it, and Google can lower pages that do this on phones. Wait a few seconds or use a smaller layout.', { label: 'Use a pop-up in the middle', op: { kind: 'setting', key: 'layout', value: 'modal' } });
    if (d.frequency.type === 'every' && (L === 'modal' || L === 'full') && tr.type !== 'click') add('often', 'warn', 'It shows on every ' + (web ? 'visit' : 'time') + ' and covers the ' + (web ? 'page' : 'screen'), 'People who already saw it get it again each time. Limit it to once a week.', { label: 'Once a week', op: { kind: 'setting', key: 'display', value: Object.assign({}, d, { frequency: { type: 'days', days: 7 } }) } });
    if (d.frequency.type === 'days' && (+d.frequency.days < 1 || +d.frequency.days > 365)) add('days', 'error', 'The days between showings must be 1 to 365', '', null);
    if (d.audience && !segName(world, d.audience) && world) add('audience', 'warn', 'The audience this shows to is gone', 'The segment was deleted. It would show to nobody. Pick another or choose everyone.', { label: 'Show to everyone', op: { kind: 'setting', key: 'display', value: Object.assign({}, d, { audience: '' }) } });
    var v = str(d.pages.value).trim();
    if (web && v && d.pages.mode === 'equals' && v.charAt(0) !== '/' && !/^https?:\/\//i.test(v)) add('page', 'warn', 'The page should start with a slash', 'Write the address as it appears after the domain, for example /winter.', null);
    if (L === 'banner' && !web && d.frequency.type === 'every' && tr.type === 'load') add('banner-often', 'info', 'A banner on every app open becomes noise', 'Use a few days between showings.', null);
    return out;
  };
  (function patchLint() {
    var L = S.lint; if (!L || L.__onsite || typeof L.lint !== 'function') return;
    var orig = L.lint; L.__onsite = true;
    L.lint = function (doc, opts) {
      var r = orig(doc, opts);
      if (!doc || !O.has(doc.kind) || !r || !Array.isArray(r.issues)) return r;
      var extra = O.lint(doc, opts && opts.world), counts = Object.assign({ error: 0, warn: 0, info: 0 }, r.counts), order = { error: 0, warn: 1, info: 2 };
      extra.forEach(function (i) { counts[i.severity]++; });
      var issues = r.issues.concat(extra).sort(function (a, b) { return order[a.severity] - order[b.severity] || (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0)); });
      return Object.assign({}, r, { issues: issues, counts: counts });
    };
  })();

  /* ---------------- starters ---------------- */
  function sec(M, t, name, pad, kids, bg) { var o = { name: name, style: { padding: pad, background: bg || t.colors.paper }, children: kids }; if (!bg) o.bind = { background: 'colors.paper' }; return M.make('section', o, t); }
  function head(M, t, html, lvl, extra) { return M.make('heading', { props: { html: html, level: 1 }, style: Object.assign({ align: 'center', fontSize: 26 }, extra || {}) }, t); }   /* the one main heading of a pop-up is level 1, which the checks expect */
  function text(M, t, html, extra) { return M.make('text', { props: { html: html }, style: Object.assign({ align: 'center' }, extra || {}) }, t); }
  function btn(M, t, label, extra) { return M.make('button', { props: { label: label, href: '{link}' }, style: Object.assign({ align: 'center' }, extra || {}) }, t); }
  // An existing sign-up form (one that asks for an email), live ones first. '' when there is none: the form block then offers to make one.
  function signupFormId(world) {
    var FM = MC.forms, list = FM && world ? FM.forms(world) : [], mail = list.filter(function (f) { return f.fields.some(function (x) { return x.type === 'email'; }); });
    var live = mail.filter(function (f) { return f.status === 'live'; })[0] || mail[0];
    return live ? live.id : '';
  }
  O.signupFormId = signupFormId;
  var T = {
    web: [
      { id: 'capture', label: 'Email sign-up', note: 'A pop-up with your sign-up form inside it.', build: function (M, t, world) {
        return { kids: [sec(M, t, 'Sign-up', '36px 40px', [head(M, t, 'Get 10% off your first order', 2), text(M, t, 'Join the list for trail tips and first access to every sale.'), M.make('form', { props: { formId: signupFormId(world) } }, t), text(M, t, 'No spam. Leave whenever you like.', { fontSize: 12, color: t.colors.muted })])],
          settings: { layout: 'modal', width: 560, display: { trigger: { type: 'load', seconds: 8 }, frequency: { type: 'once' }, stopOnConversion: true } } }; } },
      { id: 'exit', label: 'Exit-intent offer', note: 'Catches people on the cart page as they go to leave.', build: function (M, t) {
        return { kids: [sec(M, t, 'Offer', '36px 40px', [head(M, t, 'Before you go', 2), text(M, t, 'Your pack is still in the cart. Finish today and shipping is on us.'), M.make('offer', { props: { text: 'Free shipping on this order', code: 'TRAILFREE', ends: '' } }, t), btn(M, t, 'Finish my order')])],
          settings: { layout: 'modal', width: 560, display: { pages: { mode: 'contains', value: '/cart' }, trigger: { type: 'exit' }, frequency: { type: 'days', days: 7 }, stopOnConversion: true } } }; } },
      { id: 'shipbar', label: 'Free-shipping bar', note: 'A thin bar across the top of every page.', build: function (M, t) {
        return { kids: [sec(M, t, 'Bar', '10px 24px', [M.make('columns', { children: [
          M.make('column', { style: { width: '70%' }, children: [M.make('text', { props: { html: 'Free shipping on orders over $75' }, style: { color: '#FFFFFF', fontSize: 15, align: 'right' }, bind: {} }, t)] }, t),
          M.make('column', { style: { width: '30%' }, children: [M.make('button', { props: { label: 'Shop now', href: '{link}' }, style: { background: '#FFFFFF', color: t.colors.brand, align: 'left' }, bind: {} }, t)] }, t)] }, t)], t.colors.brand)],
          settings: { layout: 'top', width: 970, close: { button: 'x', outside: false, esc: false }, display: { trigger: { type: 'load', seconds: 0 }, frequency: { type: 'every' }, stopOnConversion: false } } }; } },
      { id: 'slidein', label: 'Sale slide-in', note: 'A small card that slides in once they have read down the page.', build: function (M, t) {
        return { kids: [sec(M, t, 'Sale', '0', [M.make('image', {}, t), sec(M, t, 'Words', '16px 20px 20px', [head(M, t, 'Winter sale: 20% off', 2, { align: 'left' }), text(M, t, 'Ends Sunday.', { align: 'left' }), btn(M, t, 'Shop the sale', { align: 'left' })])])],
          settings: { layout: 'corner', width: 360, close: { button: 'x', outside: false, esc: true }, display: { trigger: { type: 'scroll', percent: 50 }, frequency: { type: 'days', days: 3 }, stopOnConversion: true } } }; } }
    ],
    inapp: [
      { id: 'update', label: 'App update prompt', note: 'Asks people on an old version to update.', build: function (M, t) {
        return { kids: [sec(M, t, 'Update', '28px 24px', [head(M, t, 'A new version is ready', 2, { fontSize: 22 }), text(M, t, 'Faster trip planning and offline maps.'), btn(M, t, 'Update now')])],
          settings: { layout: 'modal', width: 320, close: { button: 'text', label: 'Later', outside: false, swipe: false }, display: { trigger: { type: 'load', seconds: 3 }, frequency: { type: 'days', days: 14 }, stopOnConversion: true } } }; } },
      { id: 'welcome', label: 'First-order offer', note: 'A full-screen welcome with an offer for new people.', build: function (M, t) {
        return { kids: [sec(M, t, 'Welcome', '0', [M.make('image', {}, t), sec(M, t, 'Words', '24px', [head(M, t, '10% off your first trail order', 1, { fontSize: 26 }), text(M, t, 'Welcome to Fernway. Your code works on anything in the app.'), M.make('offer', { props: { text: '10% off your first order', code: 'WELCOME10', ends: '' } }, t), btn(M, t, 'Start shopping')])])],
          settings: { layout: 'full', width: 360, display: { trigger: { type: 'load', seconds: 2 }, frequency: { type: 'once' }, stopOnConversion: true } } }; } },
      { id: 'cart', label: 'Cart reminder', note: 'Slides up when someone opens the app with things left in the cart.', build: function (M, t) {
        return { kids: [sec(M, t, 'Reminder', '20px 20px 24px', [head(M, t, 'Your pack is waiting', 2, { fontSize: 20, align: 'left' }), text(M, t, 'You left items in your cart. They are still in stock.', { align: 'left' }), btn(M, t, 'Back to my cart', { align: 'left' })])],
          settings: { layout: 'slideup', width: 360, display: { trigger: { type: 'event', event: 'session_start' }, frequency: { type: 'days', days: 1 }, stopOnConversion: true } } }; } },
      { id: 'shipping', label: 'Free-shipping banner', note: 'A bar at the top that shows how close they are to free shipping.', build: function (M, t) {
        return { kids: [sec(M, t, 'Banner', '12px 16px', [M.make('text', { props: { html: 'You are $20 away from free shipping' }, style: { color: '#FFFFFF', fontSize: 14, align: 'center' }, bind: {} }, t)], t.colors.brand)],
          settings: { layout: 'banner', width: 360, close: { button: 'x', outside: false, swipe: true }, display: { trigger: { type: 'event', event: 'cart_add' }, frequency: { type: 'every' }, stopOnConversion: true } } }; } }
    ]
  };
  O.templatesFor = function (kind) { return (T[kind] || []).map(function (x) { return { id: x.id, label: x.label, note: x.note }; }); };
  // starter(kind, templateId, world, opts) -> a design. Unknown template: the kind's first one.
  O.starter = function (kind, tpl, world, opts) {
    var M = Mo(), list = T[kind]; if (!list) return null;
    var t = M.brandTokens(world), it = list.filter(function (x) { return x.id === tpl; })[0] || list[0], b = it.build(M, t, world), d = M.create(kind, t, opts || {}), def = M.onsiteDefaults(kind), s = b.settings;
    d = M.update(d, null, { settings: { layout: s.layout, width: s.width, close: Object.assign({}, def.close, s.close || {}), display: mergeDisplay(def.display, s.display || {}) } });
    b.kids.forEach(function (n) { d = M.insert(d, 'root', (d.root.children || []).length, n); });
    return d;
  };
  function mergeDisplay(base, over) {
    return { pages: Object.assign({}, base.pages, over.pages || {}), trigger: Object.assign({}, base.trigger, over.trigger || {}), audience: over.audience === undefined ? base.audience : over.audience,
      frequency: Object.assign({}, base.frequency, over.frequency || {}), stopOnConversion: over.stopOnConversion === undefined ? base.stopOnConversion : over.stopOnConversion };
  }

  var React = window.React, RD = window.ReactDOM;
  if (!React || !MC.html) return;
  function h() { return MC.html.apply(null, arguments); }
  function Icon(p) { var I = MC.ui && MC.ui.Icon; return I ? h`<${I} name=${p.name} size=${p.size || 14} />` : null; }

  /* ---------------- the frame: a browser or an app screen, the design drawn in place ---------------- */
  function Stage(p) {
    var doc = p.doc, web = doc.kind === 'web', L = layoutOf(doc), C = closeOf(doc), d = displayOf(doc), W = +(doc.settings && doc.settings.width) || (web ? 680 : 360);
    var ref = React.useRef(null), st = React.useState(null), frame = st[0], setFrame = st[1];
    React.useEffect(function () { var el = ref.current && ref.current.querySelector('.st-frame'); if (el !== frame) setFrame(el); });
    var bg = (doc.root && doc.root.style && doc.root.style.background) || (doc.tokens && doc.tokens.colors && doc.tokens.colors.paper) || '#FFFFFF';
    var dim = L === 'modal' || L === 'full', bar = L === 'top' || L === 'bottom' || L === 'banner' || L === 'slideup', slotStyle = bar || L === 'full' ? { width: '100%' } : { width: (W + 48) + 'px', maxWidth: '100%' };
    if (bar || L === 'full') slotStyle.background = bg;
    if (L === 'full') slotStyle.height = '100%';
    var host = 'fernway.co' + (d.pages.mode === 'equals' && str(d.pages.value).charAt(0) === '/' ? d.pages.value : '');
    var closeEl = frame && C.button !== 'none' ? RD.createPortal(C.button === 'text'
      ? h`<p className="ons-nothanks" aria-hidden="true">${C.label || 'No thanks'}</p>`
      : h`<span className="ons-x" aria-hidden="true">${'×'}</span>`, frame) : null;
    var bars = h`<span className="ons-b ons-b--1"></span><span className="ons-b ons-b--2"></span><span className="ons-b ons-b--3"></span><span className="ons-b ons-b--4"></span><span className="ons-b ons-b--5"></span><span className="ons-b ons-b--6"></span><span className="ons-b ons-b--2"></span><span className="ons-b ons-b--3"></span><span className="ons-b ons-b--4"></span>`;
    return h`<div className=${cx('ons', web ? 'ons--web' : 'ons--app', 'ons--' + L)} style=${{ '--ons-paper': bg }} id="ons-stage" data-layout=${L} data-close=${C.button} role="group" aria-label=${(web ? 'Web pop-up on a page, ' : 'In-app message on a screen, ') + layoutLabel(doc.kind, L).toLowerCase()}>
      <div className="ons-device" ref=${ref}>
        ${web ? h`<div className="ons-chrome" aria-hidden="true"><span></span><span></span><span></span><em>${host}</em></div>` : h`<div className="ons-status" aria-hidden="true"><span>9:41</span><span>5G</span></div>`}
        <div className="ons-page" aria-hidden="true">${bars}</div>
        ${dim ? h`<div className="ons-scrim" aria-hidden="true"></div>` : null}
        <div className="ons-layer"><div className="ons-slot" style=${slotStyle}>${p.children}${closeEl}</div></div>
      </div>
    </div>`;
  }

  /* ---------------- the layout switch and the sentence ---------------- */
  function LayoutBar(p) {
    var doc = p.doc, L = layoutOf(doc), list = O.LAYOUTS[doc.kind], C = closeOf(doc), ro = !!p.readonly;
    function pick(id) {
      if (ro || id === L) return;
      var w = (WIDTH[doc.kind] || {})[id], patch = { layout: id }, c = closeOf(doc);
      if (w && !p.keepWidth) patch.width = w;
      if (id === 'banner' || id === 'top' || id === 'bottom' || id === 'corner') patch.close = Object.assign({}, c, { outside: false });
      p.onDocPatch({ settings: patch }, 'layout');
    }
    function onKey(e) {
      var i = list.map(function (x) { return x.id; }).indexOf(L), n = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!n) return; e.preventDefault(); var next = list[(i + n + list.length) % list.length].id; pick(next);
      setTimeout(function () { var el = document.getElementById('ons-lay-' + next); if (el) el.focus(); }, 0);
    }
    return h`<div className="ons-bar" id="ons-bar">
      <div className="ons-lays" role="radiogroup" aria-label="Layout" onKeyDown=${onKey}>${list.map(function (l) {
        return h`<button key=${l.id} type="button" role="radio" id=${'ons-lay-' + l.id} aria-checked=${L === l.id ? 'true' : 'false'} tabIndex=${L === l.id ? 0 : -1} className=${cx('ons-lay', L === l.id && 'is-on')} title=${l.hint} disabled=${ro} onClick=${function () { pick(l.id); }}><span className=${'ons-g ons-g--' + l.id} aria-hidden="true"><i></i></span><span>${l.label}</span></button>`;
      })}</div>
      <button type="button" className="ons-sentence" id="ons-sentence" title="Change when it shows" onClick=${function () { p.onOpenWhen(); }}>${O.sentence(doc, p.world)}</button>
      ${C.button === 'none' ? h`<span className="ons-noclose" id="ons-noclose">No close button</span>` : null}
    </div>`;
  }

  /* ---------------- the right-hand panel ---------------- */
  function Sec(p) { return h`<section className="st-sec" aria-label=${p.title}><h3 className="st-sec-h">${p.title}</h3>${p.children}</section>`; }
  function Fld(p) { return h`<div className=${cx('st-f', p.wide && 'st-f--wide')}><label className="st-f-l" htmlFor=${p.id}>${p.label}</label>${p.children}${p.note ? h`<p className="st-f-note">${p.note}</p>` : null}</div>`; }
  function Opt(list, cur, fallback) { var found = list.some(function (x) { return x.id === cur; }); return (found || !cur ? list : list.concat([{ id: cur, label: fallback || cur }])).map(function (x) { return h`<option key=${x.id} value=${x.id}>${x.label}</option>`; }); }

  function WhenPanel(p) {
    var doc = p.doc, world = p.world, web = doc.kind === 'web', d = displayOf(doc), C = closeOf(doc), tr = d.trigger, ro = !!p.readonly, L = layoutOf(doc);
    var segs = world && world.segments && world.segments.order ? world.segments.order.map(function (id) { return world.segments.byId[id]; }).filter(Boolean) : [];
    function setD(patch, key) { p.onDocPatch({ settings: { display: mergeDisplay(d, patch) } }, key || 'display'); }
    function setTr(patch, key) { setD({ trigger: Object.assign({}, tr, patch) }, key); }
    function setC(patch, key) { p.onDocPatch({ settings: { close: Object.assign({}, C, patch) } }, key || 'close'); }
    var trigList = O.TRIGGERS[doc.kind];
    return h`<div className="st-insp-body ons-when" id="ons-when">
      <h2 className="st-insp-h">When it shows</h2>
      <p className="ons-sum" id="ons-sum" aria-live="polite">${O.sentence(doc, world)}</p>
      <${Sec} title=${web ? 'Which pages' : 'Which screens'}>
        <${Fld} id="ons-pg-mode" label=${web ? 'Page address' : 'Screen name'} wide=${true}>
          <div className="ons-row"><select id="ons-pg-mode" className="st-in ons-sel" aria-label="Match" disabled=${ro} value=${d.pages.mode} onChange=${function (e) { setD({ pages: Object.assign({}, d.pages, { mode: e.target.value }) }); }}><option value="contains">contains</option><option value="equals">is exactly</option></select>
          <input id="ons-pg-value" className="st-in" aria-label=${web ? 'Page address' : 'Screen name'} disabled=${ro} value=${d.pages.value} placeholder=${web ? '/winter' : 'Cart'} maxLength="120" onChange=${function (e) { setD({ pages: Object.assign({}, d.pages, { value: e.target.value }) }, 'pg'); }} /></div>
          <p className="st-f-note">${d.pages.value ? '' : (web ? 'Empty means every page.' : 'Empty means every screen.')}</p><//>
      <//>
      <${Sec} title="What starts it">
        <${Fld} id="ons-tr-type" label="Trigger" wide=${true}><select id="ons-tr-type" className="st-in" disabled=${ro} value=${tr.type} onChange=${function (e) { setTr({ type: e.target.value }); }}>${Opt(trigList, tr.type, 'Not available here')}</select><//>
        ${tr.type === 'load' ? h`<${Fld} id="ons-tr-sec" label="Wait (seconds)"><input id="ons-tr-sec" type="number" className="st-in st-in--num" min="0" max="600" disabled=${ro} value=${tr.seconds} onChange=${function (e) { setTr({ seconds: clampN(e.target.value, 0, 600, 0) }, 'sec'); }} /><//>` : null}
        ${tr.type === 'scroll' ? h`<${Fld} id="ons-tr-pct" label="Scrolled (%)"><input id="ons-tr-pct" type="number" className="st-in st-in--num" min="1" max="100" disabled=${ro} value=${tr.percent} onChange=${function (e) { setTr({ percent: clampN(e.target.value, 1, 100, 50) }, 'pct'); }} /><//>` : null}
        ${tr.type === 'click' ? h`<${Fld} id="ons-tr-sel" label="Click on" wide=${true} note="A CSS selector, for example #size-guide or .add-to-cart."><input id="ons-tr-sel" className="st-in st-in--code" disabled=${ro} value=${tr.selector} placeholder="#size-guide" maxLength="120" onChange=${function (e) { setTr({ selector: e.target.value }, 'sel'); }} /><//>` : null}
        ${tr.type === 'event' ? h`<${Fld} id="ons-tr-ev" label="App event" wide=${true}><select id="ons-tr-ev" className="st-in" disabled=${ro} value=${tr.event} onChange=${function (e) { setTr({ event: e.target.value }); }}><option value="">Pick an event</option>${Opt(O.EVENTS(), tr.event, tr.event)}</select><//>` : null}
        ${tr.type === 'exit' ? h`<p className="st-f-note">Shows when the pointer leaves the top of the page. Computers only.</p>` : null}
      <//>
      <${Sec} title="Who sees it">
        <${Fld} id="ons-aud" label="Audience" wide=${true}><select id="ons-aud" className="st-in" disabled=${ro} value=${d.audience} onChange=${function (e) { setD({ audience: e.target.value }); }}><option value="">Everyone</option>${segs.map(function (s) { return h`<option key=${s.id} value=${s.id}>${s.name}</option>`; })}${d.audience && !segName(world, d.audience) ? h`<option value=${d.audience}>A segment that is gone</option>` : null}</select><//>
      <//>
      <${Sec} title="How often">
        <${Fld} id="ons-fq" label="Frequency" wide=${true}><select id="ons-fq" className="st-in" disabled=${ro} value=${d.frequency.type} onChange=${function (e) { setD({ frequency: Object.assign({}, d.frequency, { type: e.target.value }) }); }}><option value="once">Once per person</option><option value="days">Once every N days</option><option value="every">${web ? 'Every visit' : 'Every time'}</option></select><//>
        ${d.frequency.type === 'days' ? h`<${Fld} id="ons-fq-days" label="Days between"><input id="ons-fq-days" type="number" className="st-in st-in--num" min="1" max="365" disabled=${ro} value=${d.frequency.days} onChange=${function (e) { setD({ frequency: Object.assign({}, d.frequency, { days: clampN(e.target.value, 1, 365, 7) }) }, 'days'); }} /><//>` : null}
        <label className="st-check"><input type="checkbox" id="ons-conv" disabled=${ro} checked=${!!d.stopOnConversion} onChange=${function (e) { setD({ stopOnConversion: e.target.checked }); }} /><span>Stop showing it after they convert</span></label>
      <//>
      <${Sec} title="Where the rules go">
        ${MC.ui && MC.ui.Details ? h`<${MC.ui.Details} id="ons-rules-details" summary="How these rules are used">
          <p className="st-f-note">The layout, the close control and these rules travel with the export or embed, written into the HTML as data. This studio does not run the trigger itself: the page or app that shows the ${web ? 'pop-up' : 'message'} reads the rules and decides when.</p><//>` : h`<p className="st-f-note">The layout, close control and these rules travel with the export or embed. This studio does not run the trigger itself.</p>`}
      <//>
      <${Sec} title="Close and dismiss">
        <${Fld} id="ons-close" label="Close control" wide=${true}><select id="ons-close" className="st-in" disabled=${ro} value=${C.button} onChange=${function (e) { setC({ button: e.target.value }); }}><option value="x">An x in the corner</option><option value="text">A text link below</option><option value="none">None</option></select><//>
        ${C.button === 'text' ? h`<${Fld} id="ons-close-label" label="Link words" wide=${true}><input id="ons-close-label" className="st-in" disabled=${ro} value=${C.label || ''} placeholder="No thanks" maxLength="30" onChange=${function (e) { setC({ label: e.target.value }, 'closel'); }} /><//>` : null}
        ${L !== 'full' ? h`<label className="st-check"><input type="checkbox" id="ons-out" disabled=${ro} checked=${!!C.outside} onChange=${function (e) { setC({ outside: e.target.checked }); }} /><span>${web ? 'Clicking outside closes it' : 'Tapping outside closes it'}</span></label>` : null}
        ${web ? h`<label className="st-check"><input type="checkbox" id="ons-esc" disabled=${ro} checked=${!!C.esc} onChange=${function (e) { setC({ esc: e.target.checked }); }} /><span>The Esc key closes it</span></label>`
          : (L === 'slideup' || L === 'modal' ? h`<label className="st-check"><input type="checkbox" id="ons-swipe" disabled=${ro} checked=${!!C.swipe} onChange=${function (e) { setC({ swipe: e.target.checked }); }} /><span>Swiping down closes it</span></label>` : null)}
      <//>
    </div>`;
  }

  function Side(p) {
    var tab = p.tab || 'design';
    return h`<div className="ons-side">
      <div className="st-tabs ons-tabs" role="tablist" aria-label="Settings">
        <button role="tab" type="button" id="st-rt-design" aria-selected=${tab === 'design' ? 'true' : 'false'} className=${cx('st-tab', tab === 'design' && 'is-on')} onClick=${function () { p.onTab('design'); }}>Design</button>
        <button role="tab" type="button" id="st-rt-when" aria-selected=${tab === 'when' ? 'true' : 'false'} className=${cx('st-tab', tab === 'when' && 'is-on')} onClick=${function () { p.onTab('when'); }}>When it shows</button>
      </div>
      ${tab === 'when' ? h`<${WhenPanel} doc=${p.doc} world=${p.world} readonly=${p.readonly} onDocPatch=${p.onDocPatch} />` : p.children}
    </div>`;
  }

  /* ---------------- the form block: a form from Forms, drawn with its real fields ---------------- */
  function Fld2(f, i, brand) {
    var t = f.type, req = f.required ? ' *' : '', lab = f.label || '', ph = f.placeholder || '';
    if (t === 'hidden' || t === 'pagebreak') return null;
    if (t === 'heading') return h`<h4 key=${i} className="ons-fh">${lab}</h4>`;
    if (t === 'paragraph') return h`<p key=${i} className="ons-fp">${lab}</p>`;
    var opts = Array.isArray(f.options) ? f.options.map(function (o) { return typeof o === 'string' ? o : (o && (o.label || o.value)) || ''; }) : [], ctl;
    if (t === 'textarea') ctl = h`<span className="ons-fi ons-fi--tall">${ph}</span>`;
    else if (t === 'select') ctl = h`<span className="ons-fi">${ph || 'Choose'}<b aria-hidden="true">${'\u25BE'}</b></span>`;
    else if (t === 'radio' || t === 'checkboxes') ctl = h`<span className="ons-fopts">${(opts.length ? opts : ['Option']).slice(0, 4).map(function (o, k) { return h`<span key=${k}><i className=${t === 'radio' ? 'is-round' : ''}></i>${o}</span>`; })}</span>`;
    else if (t === 'checkbox') return h`<p key=${i} className="ons-fchk"><i></i>${lab}${req}</p>`;
    else if (t === 'rating' || t === 'scale' || t === 'slider') ctl = h`<span className="ons-frate">${[1, 2, 3, 4, 5].map(function (n) { return h`<i key=${n}>${n}</i>`; })}</span>`;
    else ctl = h`<span className="ons-fi">${ph}</span>`;
    return h`<div key=${i} className="ons-fld"><span className="ons-fl">${lab}${req}</span>${ctl}</div>`;
  }
  function FormBlock(p) {
    var FM = MC.forms, f = p.formId && FM && p.world ? FM.form(p.world, p.formId) : null, c = p.doc && p.doc.tokens && p.doc.tokens.colors || {};
    if (!p.formId) return h`<div className="ons-fempty" id="ons-form-empty"><strong>Form</strong><span>Pick a form in the panel on the right.</span></div>`;
    if (!f) return h`<div className="ons-fempty"><strong>Form</strong><span>This form no longer exists. Pick another.</span></div>`;
    return h`<div className="ons-form" data-form=${f.id} style=${{ '--ons-brand': c.brand || '#1F5C46', '--ons-ink': c.ink || '#112019' }}>${f.fields.map(function (x, i) { return Fld2(x, i); })}
      <span className="ons-fsub">${(f.settings && f.settings.submitLabel) || 'Submit'}</span></div>`;
  }
  function FormInspector(p) {
    var FM = MC.forms, list = FM && p.world ? FM.forms(p.world) : [], cur = p.formId && FM && p.world ? FM.form(p.world, p.formId) : null, Btn = MC.ui && MC.ui.Button;
    function makeOne() {
      var r = MC.store.dispatch({ type: 'form/create', payload: { form: FM.fromTemplate(p.world, 'signup', 'Newsletter sign-up') } });
      if (r && r.ok && r.created && r.created[0]) p.onPick(r.created[0]);
    }
    return h`<div className="ons-finsp">
      <div className="st-f st-f--wide"><label className="st-f-l" htmlFor="ons-form-pick">Form</label><select id="ons-form-pick" className="st-in" disabled=${p.ro} value=${p.formId} onChange=${function (e) { p.onPick(e.target.value); }}><option value="">Choose a form</option>${list.map(function (f) { return h`<option key=${f.id} value=${f.id}>${f.name}${f.status === 'live' ? '' : ' (draft)'}</option>`; })}</select>
        <p className="st-f-note">${cur && cur.status !== 'live' ? 'This form is not live yet, so it will not work on a real page until you publish it.' : 'The fields come from the form. Change them in the form, not here.'}</p></div>
      <div className="ons-frow">${Btn ? h`<${Btn} size="sm" id="ons-form-edit" disabled=${!cur} onClick=${function () { if (S._editForm) S._editForm(p.formId); }}>Edit form<//>` : null}
        ${Btn && !p.ro ? h`<${Btn} size="sm" id="ons-form-new" onClick=${makeOne}>New sign-up form<//>` : null}</div>
    </div>`;
  }
  O.FormBlock = FormBlock; O.FormInspector = FormInspector;
  O.Stage = Stage; O.LayoutBar = LayoutBar; O.Side = Side; O.WhenPanel = WhenPanel;
})();
