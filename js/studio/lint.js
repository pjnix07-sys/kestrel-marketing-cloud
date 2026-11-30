/* Marketing Cloud - content studio lint (Phase 5b, lane S2): MC.studio.lint.
   lint(doc, opts) -> { issues, counts, note }. Every issue says what is wrong, on which block (nodeId), why it matters, and, where a
   safe change exists, carries a one-click fix: issue.fix = { label, op } and applyFix(doc, issue, opts) -> the changed document
   (pure; the editor applies it through its normal logged, undoable update). Checks:
   - email: images without alt or width, width over 600, scripts (removed from email), CSS the big client families do not support,
     no plain-text part, no unsubscribe link or postal address, merge field without a fallback, untracked links, message over
     ~100 KB (Gmail clips there), no preheader, transparent images that vanish in dark mode, low contrast.
   - page, web banner, in-app: alt text, contrast against the brand tokens, heading order, scripts loaded from other sites
     (flagged, they run only inside the sandbox), inline event handlers, links that go nowhere, untracked links.
   Client support is a table of published CSS support per client family, not a real inbox: the result says so (SIM_NOTE).
   Pure, deterministic, loads in Node. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  var L = S.lint = S.lint || {};
  function R() { return S.render; }

  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function num(x) { return typeof x === 'number' && isFinite(x); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function kids(n) { return Array.isArray(n && n.children) ? n.children : []; }

  L.SIM_NOTE = 'Previews are simulated. They follow each email client family’s published CSS support and do not come from a real inbox, so small differences are possible. Send a test to your own address to see the real thing.';
  L.MAX_BYTES = 102000; L.WARN_BYTES = 80000;

  /* ---------------- colour maths (WCAG 2.x) ---------------- */
  var NAMED = { white: '#ffffff', black: '#000000', red: '#ff0000', gray: '#808080', grey: '#808080', silver: '#c0c0c0', navy: '#000080', blue: '#0000ff', green: '#008000', yellow: '#ffff00', orange: '#ffa500', transparent: null };
  L.parseColor = function (c) {
    c = str(c).trim().toLowerCase();
    if (Object.prototype.hasOwnProperty.call(NAMED, c)) c = NAMED[c];
    if (!c) return null;
    var m = /^#([0-9a-f]{3})$/.exec(c);
    if (m) return m[1].split('').map(function (x) { return parseInt(x + x, 16); });
    m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(c);
    if (m) return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)];
    m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(c);
    if (m) return [+m[1], +m[2], +m[3]];
    return null;
  };
  function lum(rgb) {
    var v = rgb.map(function (x) { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  }
  L.contrast = function (a, b) {
    var x = L.parseColor(a), y = L.parseColor(b);
    if (!x || !y) return null;
    var l1 = lum(x), l2 = lum(y), hi = Math.max(l1, l2), lo = Math.min(l1, l2);
    return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
  };

  /* ---------------- CSS support by client family ---------------- */
  // [pattern on a declaration "prop:value", clients, what happens, severity]
  var OUTLOOK = 'Outlook for Windows', GMAIL = 'Gmail (apps with other accounts)', YAHOO = 'Yahoo Mail';
  L.CSS_SUPPORT = [
    [/^(display\s*:\s*(flex|inline-flex|grid|inline-grid)|gap\s*:|grid[-\w]*\s*:|flex[-\w]*\s*:|justify-content|align-items)/, [OUTLOOK, GMAIL], 'Columns built this way stack or collapse. Use table columns (the Columns block does).', 'warn'],
    [/^position\s*:\s*(absolute|fixed|sticky)/, [OUTLOOK, GMAIL, YAHOO], 'Positioned layout is ignored, so content overlaps or lands in the wrong place.', 'warn'],
    [/^float\s*:/, [OUTLOOK], 'Floats are unreliable; use a table.', 'info'],
    [/(^|:|\s)(var|calc|clamp|min|max)\(|color-mix\(/, [OUTLOOK, GMAIL], 'The value is dropped, so the property falls back to its default.', 'warn'],
    [/^(transform|animation|transition|filter|backdrop-filter|mix-blend-mode|object-fit|clip-path)[-\w]*\s*:/, [OUTLOOK, GMAIL], 'Ignored, so the message looks static or unstyled there.', 'info'],
    [/^background(-image)?\s*:.*url\(/, [OUTLOOK], 'Background images need a fallback colour and VML for Outlook.', 'warn'],
    [/^(background-size|background-position|background-repeat)\s*:/, [OUTLOOK], 'Background sizing is ignored.', 'info'],
    [/^max-width\s*:/, [OUTLOOK], 'Max-width is ignored; the element can stretch past its limit. Also set a width.', 'info'],
    [/^box-shadow\s*:/, [OUTLOOK], 'Shadows do not show.', 'info'],
    [/^border-radius\s*:/, [OUTLOOK], 'Corners stay square.', 'info'],
    [/^opacity\s*:/, [OUTLOOK], 'Opacity is ignored.', 'info']
  ];
  var FONT_FACE = /@font-face/i;

  /* ---------------- merge tokens ---------------- */
  var TOKEN_FALLBACK = { first_name: 'there', product: 'our new-season gear', offer: 'our latest offer' };
  function tokenFallbacks() {
    var o = {}, k; for (k in TOKEN_FALLBACK) o[k] = TOKEN_FALLBACK[k];
    if (MC.personalise && Array.isArray(MC.personalise.TOKENS)) MC.personalise.TOKENS.forEach(function (t) { if (t.fallback !== null && t.fallback !== undefined) o[t.name] = t.fallback || o[t.name] || 'there'; else delete o[t.name]; });
    return o;
  }
  function bareTokens(text) {
    var out = [], fb = tokenFallbacks(), re = /\{([a-z_]+)(\|[^{}]*)?\}/g, m;
    while ((m = re.exec(str(text)))) if (m[2] === undefined && fb[m[1]] !== undefined) out.push(m[1]);
    return out;
  }
  function addFallbacks(text) {
    var fb = tokenFallbacks();
    return str(text).replace(/\{([a-z_]+)\}/g, function (all, n) { return fb[n] !== undefined ? '{' + n + '|' + fb[n] + '}' : all; });
  }

  /* ---------------- helpers over the document ---------------- */
  function each(doc, fn) {
    if (S.render && S.render.isFullCode && S.render.isFullCode(doc)) return;   // in full code mode the block tree is not what is sent
    (function go(n, parent, bg) {
      var s = isObj(n.style) ? n.style : {}, b = s.background ? colorOfToken(doc, s.background) : bg;
      fn(n, parent, b);
      kids(n).forEach(function (c) { go(c, n, b); });
    })(doc.root || { children: [] }, null, null);
  }
  function colorOfToken(doc, v) {
    var c = (doc.tokens && doc.tokens.colors) || {};
    v = str(v).trim();
    return Object.prototype.hasOwnProperty.call(c, v) && typeof c[v] === 'string' ? c[v] : v;
  }
  function tokens(doc) { var c = (doc.tokens && doc.tokens.colors) || {}; return { brand: c.brand || '#1f5c46', ink: c.ink || '#111111', paper: c.paper || '#ffffff', accent: c.accent || c.brand || '#1f5c46' }; }
  function bestColor(doc, bg) {
    var t = tokens(doc), cand = [t.ink, t.paper, '#ffffff', '#000000'], i;
    for (i = 0; i < cand.length; i++) { var r = L.contrast(cand[i], bg); if (r !== null && r >= 4.5) return cand[i]; }
    return null;
  }
  function textOf(p) { return str(p.html ? R().textOf(R().parse(p.html)) : (p.text !== undefined ? p.text : p.label)); }
  function slug(s) { return str(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'studio'; }
  function tagHref(doc, href, opts) {
    opts = opts || {};
    if (typeof opts.tagLink === 'function') { var t = opts.tagLink(href); if (t) return t; }
    if (opts.world && opts.variant && MC.links && MC.links.tagged) { try { var u = MC.links.tagged(opts.world, opts.variant); if (u) return u; } catch (e) { /* fall through */ } }
    var q = 'utm_source=' + (doc.kind === 'email' ? 'email' : 'web') + '&utm_medium=' + (doc.kind === 'email' ? 'email' : doc.kind) + '&utm_campaign=' + slug(doc.name || doc.id);
    var hash = '', h = href.indexOf('#'); if (h >= 0) { hash = href.slice(h); href = href.slice(0, h); }
    if (/[?&]utm_source=/.test(href)) return href + hash;
    return href + (href.indexOf('?') >= 0 ? '&' : '?') + q + hash;
  }
  function isTracked(href) { return /[?&]utm_source=/.test(href) && /[?&]utm_medium=/.test(href); }
  function realLink(href) { return /^https?:\/\//i.test(href) && !/unsubscribe|preferences|optout/i.test(href); }
  function fixDefaultAlt(n) {
    var p = n.props || {};
    if (n.type === 'product' && p.name) return str(p.name);
    var m = /([^\/]+?)(?:\.[a-z0-9]+)?(?:\?.*)?$/i.exec(str(p.src)); var base = m ? m[1].replace(/[-_]+/g, ' ').replace(/\d{5,}/g, '').trim() : '';
    return base && !/^(image|img|photo|data)/i.test(base) ? base : 'Describe this picture';
  }

  var FOOTER_HTML = 'You are receiving this because you are on our list. <a href="{unsubscribe_link}">Unsubscribe</a> or <a href="{preferences_link}">manage what you get</a>.<br>{postal_address}';

  /* ---------------- the checks ---------------- */
  // lint(doc, opts) opts: { world, variant, tagLink(href), plainText (override), rendered (HTML you already have) }
  L.lint = function (doc, opts) {
    opts = opts || {};
    if (doc && MC.channels && MC.channels.isChannelKind(doc.kind)) return MC.channels.lint(doc, opts);   /* P8-B: SMS, push, social and ad designs are linted by the channel constraint engine */
    var issues = [], seen = {}, email = doc && doc.kind === 'email', Rn = R();
    if (!isObj(doc)) return { issues: [], counts: { error: 0, warn: 0, info: 0 }, note: L.SIM_NOTE };
    function add(rule, severity, nodeId, title, detail, fix) {
      var id = rule + (nodeId ? ':' + nodeId : '') + (arguments[6] ? ':' + arguments[6] : '');
      if (seen[id]) return; seen[id] = 1;
      issues.push({ id: id, rule: rule, severity: severity, nodeId: nodeId || null, title: title, detail: detail, fix: fix || null });
    }
    var T = tokens(doc), headings = [], allText = [], fullCode = Rn.isFullCode(doc);
    var maxW = email ? 600 : 100000;

    if (email && num(+(doc.settings && doc.settings.width)) && +doc.settings.width > 600) add('width', 'warn', null, 'The email is wider than 600 px', 'Most clients cut off or shrink anything wider than 600 px.', { label: 'Set the width to 600 px', op: { kind: 'setting', key: 'width', value: 600 } });

    each(doc, function (n, parent, bg) {
      var p = isObj(n.props) ? n.props : {}, s = isObj(n.style) ? n.style : {}, t = n.type, href;
      if (t === 'text' || t === 'heading' || t === 'button' || t === 'offer' || t === 'product') allText.push(textOf(t === 'offer' ? { text: p.text } : (t === 'product' ? { text: p.name } : p)));
      if (t === 'heading') headings.push(n);
      // alt text
      if (t === 'image' && !str(p.alt).trim() && p.decorative !== true) add('alt', 'error', n.id, 'This picture has no alt text', 'People using screen readers, and anyone whose email app blocks pictures, get nothing here. Describe what it shows, or mark it decorative.', { label: 'Add alt text', op: { kind: 'prop', nodeId: n.id, key: 'alt', value: fixDefaultAlt(n) } });
      if (t === 'product' && p.image && !str(p.alt !== undefined ? p.alt : p.name).trim()) add('alt', 'error', n.id, 'This product picture has no alt text', 'Add a short description.', { label: 'Use the product name', op: { kind: 'prop', nodeId: n.id, key: 'alt', value: fixDefaultAlt(n) } });
      // dimensions and width
      if (t === 'image' && (p.src || p.imageId)) {
        var w = +p.width;
        if (email && !(w > 0)) add('dims', 'warn', n.id, 'This picture has no width', 'Without a width some clients draw the picture at its full size or leave a gap while it loads.', { label: 'Fit to the email width', op: { kind: 'prop', nodeId: n.id, key: 'width', value: Math.min(+(doc.settings && doc.settings.width) || 600, 600) } });
        else if (email && w > maxW) add('width', 'warn', n.id, 'This picture is wider than 600 px', 'It will be scaled down by some clients and cut off by others.', { label: 'Set the width to 600 px', op: { kind: 'prop', nodeId: n.id, key: 'width', value: 600 } });
        if (!email && !(w > 0 && +p.height > 0)) add('dims', 'info', n.id, 'This picture has no width and height', 'Without both, the page jumps as the picture loads.', null);
        if (/\.(png|svg)(\?|$)|^data:image\/(png|svg)/i.test(str(p.src)) && !s.background && email) add('dark-image', 'info', n.id, 'This picture may vanish in dark mode', 'Pictures with a transparent background can disappear against a dark background. A solid backing keeps it visible.', { label: 'Give it a light backing', op: { kind: 'style', nodeId: n.id, key: 'background', value: '#ffffff' } });
      }
      if (n.type === 'column' || n.type === 'columns' || n.type === 'section') { if (num(+s.width) && email && +s.width > maxW) add('width', 'warn', n.id, 'This block is wider than 600 px', 'Clients cut off or shrink it.', { label: 'Set the width to 600 px', op: { kind: 'style', nodeId: n.id, key: 'width', value: 600 } }); }
      // contrast
      var fgNode = t === 'button' ? (colorOfToken(doc, s.color) || '#ffffff') : (colorOfToken(doc, s.color) || T.ink);
      var bgNode = t === 'button' ? (colorOfToken(doc, s.background) || T.brand) : (bg || T.paper);
      if (/^(text|heading|button|offer|product)$/.test(t) && (textOf(t === 'offer' ? { text: p.text } : (t === 'product' ? { text: p.name } : p)) || t === 'offer')) {
        var ratio = L.contrast(fgNode, bgNode), large = (+s.fontSize || (t === 'heading' ? 28 : 16)) >= 24 || ((+s.fontSize || 0) >= 19 && +s.fontWeight >= 700);
        var need = large ? 3 : 4.5;
        if (ratio !== null && ratio < need) {
          var better = bestColor(doc, bgNode);
          add('contrast', 'warn', n.id, 'Hard to read: contrast ' + ratio + ', needs ' + need, 'The text colour ' + fgNode + ' on ' + bgNode + ' is too close. Many people will struggle to read it.',
            better ? { label: 'Use ' + better + ' for the text', op: { kind: 'style', nodeId: n.id, key: 'color', value: better } } : null);
        }
      }
      // links: untracked, going nowhere
      href = str(p.href);
      if ((t === 'button' || t === 'image' || t === 'product') && href) {
        if (realLink(href) && !isTracked(href)) add('utm', email ? 'warn' : 'info', n.id, 'This link is not tagged', 'Sends and visits from this link cannot be told apart in Results. Tag it with UTM parameters.', { label: 'Tag the link', op: { kind: 'prop', nodeId: n.id, key: 'href', value: tagHref(doc, href, opts) } });
      }
      if (t === 'button' && (!href || href === '#')) add('dead-link', 'warn', n.id, 'This button goes nowhere', 'It has no address. Add a link before this goes out.', null);
      // merge fields without a fallback
      var txt = [p.text, p.html, p.label, p.name, p.alt].map(str).join(' ');
      var bare = bareTokens(txt);
      if (bare.length) add('merge-fallback', 'warn', n.id, 'Merge field without a fallback: {' + bare[0] + '}', 'Someone with no ' + bare[0].replace('_', ' ') + ' on file sees a blank or the raw field. Write one, like {' + bare[0] + '|' + (tokenFallbacks()[bare[0]]) + '}.', { label: 'Add the fallback', op: { kind: 'fallbacks', nodeId: n.id } });
      // custom code in nodes
      if (t === 'html') scanCode(n.id, str(p.html), '', '', true);
      // styles the visual editor wrote that clients do not support
      if (email) {
        if (s.backgroundImage) add('css:background-image', 'warn', n.id, 'Background image: not supported in ' + OUTLOOK, 'Background images need a fallback colour and VML for Outlook.', { label: 'Remove the background image', op: { kind: 'style-remove', nodeId: n.id, key: 'backgroundImage' } });
        if (s.gap && t === 'columns') { /* the columns block draws its own gap */ }
      }
    });

    // headings
    if (!email && headings.length) {
      var prev = 0, h1s = 0;
      headings.forEach(function (n) {
        var lv = Math.max(1, Math.min(6, +(n.props && n.props.level) || 2));
        if (lv === 1) h1s++;
        if (prev === 0 && lv !== 1 && headings.every(function (x) { return (+(x.props && x.props.level) || 2) !== 1; }) && n === headings[0]) add('heading-order', 'warn', n.id, 'The page starts with a level ' + lv + ' heading', 'Start with one main heading (level 1); screen readers use headings to move around.', { label: 'Make it the main heading', op: { kind: 'prop', nodeId: n.id, key: 'level', value: 1 } });
        else if (prev && lv > prev + 1) add('heading-order', 'warn', n.id, 'Heading jumps from level ' + prev + ' to ' + lv, 'Skipping a level confuses screen reader navigation.', { label: 'Use level ' + (prev + 1), op: { kind: 'prop', nodeId: n.id, key: 'level', value: prev + 1 } });
        if (lv === 1 && h1s > 1) add('heading-order', 'info', n.id, 'More than one main heading', 'A page should have one level 1 heading.', { label: 'Make it level 2', op: { kind: 'prop', nodeId: n.id, key: 'level', value: 2 } });
        prev = lv;
      });
    }

    // code: whole-design code, custom css and js
    var code = isObj(doc.code) ? doc.code : null;
    if (code) scanCode(null, fullCode ? str(code.html) : '', str(code.css), str(code.js), false);
    function scanCode(nodeId, html, css, js, inNode) {
      var where = nodeId ? 'in a custom code block' : 'in your code';
      var root = html ? Rn.parse(html) : { children: [] }, sheets = [css];
      var bt = bareTokens(html ? Rn.textOf(root) : '');
      if (bt.length) add('merge-fallback', 'warn', nodeId, 'Merge field without a fallback: {' + bt[0] + '}', 'Someone with no ' + bt[0].replace('_', ' ') + ' on file sees a blank or the raw field. Write one, like {' + bt[0] + '|' + tokenFallbacks()[bt[0]] + '}.', null, 'code-' + bt[0]);
      if (/<script/i.test(html) || js) {
        if (email) add('script', 'warn', nodeId, 'Scripts are removed from email', 'Email apps strip JavaScript ' + where + ', so it will never run. The email is sent without it.', nodeId ? { label: 'Remove the script', op: { kind: 'strip', nodeId: nodeId } } : (js ? { label: 'Clear the script', op: { kind: 'code', key: 'js', value: '' } } : null), 'js');
      }
      Rn.walk(root, function (e) {
        var tag = e.tag;
        if (tag === 'style') sheets.push(Rn.textOf(e));
        if (tag === 'script' && !email) {
          var src = Rn.getAttr(e, 'src');
          if (src && /^(https?:)?\/\//i.test(src)) add('ext-script', 'warn', nodeId, 'Loads code from another site: ' + src.slice(0, 60), 'It runs only inside the sandbox (it cannot reach your account or other pages), but the other site controls what it does. Use code you trust.', null, src.slice(0, 40));
        }
        if (tag === 'img') {
          if (Rn.getAttr(e, 'alt') === undefined) add('alt', 'error', nodeId, 'A picture in your code has no alt attribute', 'Add alt="" for a decorative picture or a short description.', null, 'img' + str(Rn.getAttr(e, 'src')).slice(-20));
          if (email && !Rn.getAttr(e, 'width') && !/width\s*:/.test(str(Rn.getAttr(e, 'style')))) add('dims', 'warn', nodeId, 'A picture in your code has no width', 'Add a width so clients do not draw it at full size.', null, 'img' + str(Rn.getAttr(e, 'src')).slice(-20));
        }
        if (!email) e.attrs.forEach(function (a) { if (/^on/.test(a[0])) add('inline-handler', 'info', nodeId, 'Inline event handler (' + a[0] + ')', 'It works only inside the sandbox. Move it into the script so it is easier to review.', null, a[0]); });
        var st = Rn.getAttr(e, 'style'); if (st) sheets.push('x{' + st + '}');
        if (email && /^(form|iframe|video|audio|object|embed)$/.test(tag)) add('unsupported-tag', 'warn', nodeId, '<' + tag + '> is not supported in email', 'Most clients remove it. Use a picture linked to the page instead.', null, tag);
        if (email && tag === 'a' && /^\s*javascript:/i.test(str(Rn.getAttr(e, 'href')))) add('unsupported-tag', 'error', nodeId, 'A link runs JavaScript', 'It is removed from email.', null, 'jslink');
      });
      if (email) cssScan(nodeId, sheets.join('\n'));
    }
    function cssScan(nodeId, css) {
      if (!css) return;
      if (FONT_FACE.test(css)) add('css:font-face', 'info', nodeId, 'Web fonts: not supported in ' + OUTLOOK + ' and Gmail', 'Those clients use the fallback font. Keep a safe font after your own in the font list.', null, 'ff');
      Rn.parseCss(css).forEach(function walkRule(r) {
        if (r.kind === 'at') { if (r.body && /^(media|supports)$/i.test(r.name)) Rn.parseCss(r.body).forEach(walkRule); return; }
        r.decls.forEach(function (d) {
          var line = d[0] + ':' + d[1];
          L.CSS_SUPPORT.forEach(function (rule) {
            if (rule[0].test(line)) add('css:' + d[0], rule[3], nodeId, '`' + d[0] + '` is not supported in ' + rule[1].join(' and '), rule[2], null, d[0]);
          });
        });
      });
    }

    // email-wide checks
    var rendered = opts.rendered, text = opts.plainText;
    if (email) {
      try { if (rendered === undefined) rendered = Rn.render(doc, 'desktop', opts.renderOpts); } catch (e) { rendered = ''; }
      try { if (text === undefined) text = Rn.plainText(doc, 'desktop', opts.renderOpts); } catch (e) { text = ''; }
      var bytes = Rn.bytes(rendered);
      if (bytes > L.MAX_BYTES) add('size', 'error', null, 'Over the size Gmail allows: ' + Math.round(bytes / 1024) + ' KB', 'Gmail cuts messages off near 102 KB and hides the unsubscribe link behind “View entire message”. Remove blocks, shorten the copy or avoid pictures embedded in the code.', null);
      else if (bytes > L.WARN_BYTES) add('size', 'warn', null, 'Getting heavy: ' + Math.round(bytes / 1024) + ' KB', 'Gmail clips messages near 102 KB. You have about ' + Math.max(0, Math.round((L.MAX_BYTES - bytes) / 1024)) + ' KB left.', null);
      if (/src="data:image/i.test(rendered)) add('size', 'warn', null, 'Pictures are embedded in the code', 'Embedded pictures count toward the size limit and many clients block them. Host the pictures instead.', null, 'data');
      if (doc.settings && doc.settings.plainText === false) add('plaintext', 'warn', null, 'No plain-text version', 'Some people and spam filters need a plain-text part. It is made from the design for you.', { label: 'Add the plain-text version', op: { kind: 'setting', key: 'plainText', value: true } });
      else if (!str(text).trim()) add('plaintext', 'warn', null, 'The plain-text version is empty', 'There is nothing to put in it yet.', null);
      var hay = (str(text) + ' ' + allText.join(' ') + ' ' + (fullCode ? str(doc.code.html) : '')).toLowerCase();
      var allProps = ''; each(doc, function (n) { allProps += ' ' + JSON.stringify(n.props || {}); }); hay += ' ' + allProps.toLowerCase();
      var hasUnsub = /unsubscribe|opt[- ]?out|\{unsubscribe|manage (your )?(preferences|subscription)/.test(hay), hasAddr = /\{postal|\{address|\bpo box\b|\b\d{1,5}\s+[a-z0-9 .]+\s+(street|st|avenue|ave|road|rd|boulevard|blvd|way|lane|ln|drive|dr|suite)\b/.test(hay);
      if (!hasUnsub) add('unsubscribe', 'error', null, 'No unsubscribe link', 'Marketing email must let people leave in one step. Sends without it can be blocked and break the law in many places.', { label: 'Add a footer with unsubscribe and address', op: { kind: 'footer' } });
      else if (!hasAddr) add('address', 'warn', null, 'No postal address in the footer', 'Marketing email must carry a real postal address.', { label: 'Add the address line', op: { kind: 'footer' } });
      if (!str(doc.settings && doc.settings.preheader).trim()) add('preheader', 'info', null, 'No preheader', 'The line people see after the subject in the inbox. Without it, clients show the first words of the email.', null);
    }
    var counts = { error: 0, warn: 0, info: 0 };
    issues.forEach(function (i) { counts[i.severity]++; });
    var order = { error: 0, warn: 1, info: 2 };
    issues.sort(function (a, b) { return order[a.severity] - order[b.severity] || (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0)); });
    return { issues: issues, counts: counts, note: email ? L.SIM_NOTE : '' };
  };

  /* ---------------- one-click fixes ---------------- */
  function mapNode(node, id, fn) {
    if (node.id === id) return fn(node);
    if (!Array.isArray(node.children)) return node;
    var changed = false, ch = node.children.map(function (c) { var n = mapNode(c, id, fn); if (n !== c) changed = true; return n; });
    if (!changed) return node;
    var o = {}; for (var k in node) o[k] = node[k]; o.children = ch; return o;
  }
  function with_(o, k, v) { var r = {}; for (var x in o) r[x] = o[x]; r[k] = v; return r; }
  // applyFix(doc, issue-or-op, opts) -> new doc (the same doc when there is nothing to do). Never mutates.
  L.applyFix = function (doc, issueOrOp, opts) {
    var op = issueOrOp && issueOrOp.fix ? issueOrOp.fix.op : (issueOrOp && issueOrOp.op ? issueOrOp.op : issueOrOp);
    if (isObj(doc) && MC.channels && MC.channels.isChannelKind(doc.kind)) return MC.channels.applyFix(doc, op);   /* P8-B */
    if (!isObj(doc) || !isObj(op)) return doc;
    var Rn = R();
    function node(fn) { return with_(doc, 'root', mapNode(doc.root, op.nodeId, fn)); }
    switch (op.kind) {
      case 'prop': return node(function (n) { return with_(n, 'props', with_(n.props || {}, op.key, op.value)); });
      case 'style': return node(function (n) { return with_(n, 'style', with_(n.style || {}, op.key, op.value)); });
      case 'style-remove': return node(function (n) { var s = {}; for (var k in (n.style || {})) if (k !== op.key) s[k] = n.style[k]; return with_(n, 'style', s); });
      case 'setting': return with_(doc, 'settings', with_(doc.settings || {}, op.key, op.value));
      case 'code': return with_(doc, 'code', with_(doc.code || {}, op.key, op.value));
      case 'strip': return node(function (n) { return with_(n, 'props', with_(n.props || {}, 'html', Rn.stripActive(str(n.props && n.props.html)))); });
      case 'fallbacks': return node(function (n) {
        var p = {}; for (var k in (n.props || {})) p[k] = typeof n.props[k] === 'string' ? addFallbacks(n.props[k]) : n.props[k];
        return with_(n, 'props', p);
      });
      case 'footer': {
        var id = 'footer-' + Rn.hash(doc.id || 'doc'), root = doc.root || { id: 'root', type: 'section', children: [] };
        if (kids(root).some(function (c) { return c.id === id; })) return doc;
        var footer = { id: id, type: 'section', props: {}, style: { padding: '16px 24px', align: 'center', fontSize: 12 }, overrides: {},
          children: [{ id: id + '-t', type: 'text', props: { html: FOOTER_HTML, text: 'You are receiving this because you are on our list. Unsubscribe or manage what you get.' }, style: { fontSize: 12, align: 'center' }, overrides: {} }] };
        return with_(doc, 'root', with_(root, 'children', kids(root).concat([footer])));
      }
      default: return doc;
    }
  };
  // Apply every fix that has one (most severe first), re-linting between steps so a fix cannot undo another. Returns { doc, applied }.
  L.fixAll = function (doc, opts) {
    var applied = [], d = doc, guard = 0;
    for (;;) {
      var res = L.lint(d, opts), pick = res.issues.filter(function (i) { return i.fix; })[0];
      if (!pick || guard++ > 60) break;
      var nd = L.applyFix(d, pick, opts);
      if (nd === d) break;
      applied.push({ id: pick.id, label: pick.fix.label }); d = nd;
    }
    return { doc: d, applied: applied };
  };

  /* ---------------- hand-off to the preview check ---------------- */
  // The same issues in the shape MC.preview's check uses ({ id, severity: 'fix'|'note', device, title, detail, fix:{text} }).
  L.forPreview = function (doc, opts) {
    return L.lint(doc, opts).issues.map(function (i) {
      return { id: 'studio-' + i.id, severity: i.severity === 'info' ? 'note' : 'fix', device: 'all', deviceLabel: 'every device', kind: 'all', channel: doc.kind, title: i.title, detail: i.detail, fix: i.fix ? { text: i.fix.label } : null, source: 'studio' };
    });
  };
  if (MC.preview) MC.preview.studioCheck = L.forPreview;

  /* ---------------- the panel (React) ---------------- */
  // <LintPanel doc world onApply(newDoc, label) onSelect(nodeId) compact>: the checks as a list, each with its one-click fix.
  // The editor passes onApply through its normal logged update so a fix can be undone. Shown honestly: previews are simulated.
  if (!MC.html || !window.React) return;
  var React = window.React, h = MC.html;
  function plural(n, a, b2) { return n + ' ' + (n === 1 ? a : (b2 || a + 's')); }
  L.Panel = function LintPanel(p) {
    var res = React.useMemo(function () { return L.lint(p.doc, { world: p.world }); }, [p.doc, p.world]), Btn = MC.ui && MC.ui.Button, c = res.counts;
    var fixable = res.issues.filter(function (i) { return i.fix; }).length;
    return h`<section className="lp" id="studio-lint" aria-label="Checks">
      <p className="lp-h"><strong>${res.issues.length ? plural(c.error, 'problem') + ', ' + plural(c.warn, 'warning') + ', ' + plural(c.info, 'note') : 'No problems found.'}</strong>
        ${fixable && Btn ? h`<${Btn} size="sm" kind="secondary" id="lp-fix-all" onClick=${function () { var r = L.fixAll(p.doc, { world: p.world }); if (p.onApply) p.onApply(r.doc, 'Fixed ' + plural(r.applied.length, 'problem')); }}>Fix all (${fixable})<//>` : null}</p>
      <ul className="lp-list">${res.issues.map(function (i) {
        return h`<li key=${i.id} className=${'lp-i is-' + i.severity} data-rule=${i.rule} data-node=${i.nodeId || ''}>
          <button type="button" className="lp-t" onClick=${function () { if (p.onSelect && i.nodeId) p.onSelect(i.nodeId); }}><strong>${i.title}</strong><span>${i.detail}</span></button>
          ${i.fix && Btn ? h`<${Btn} size="sm" kind="secondary" className="lp-fix" onClick=${function () { if (p.onApply) p.onApply(L.applyFix(p.doc, i, { world: p.world }), i.fix.label); }}>${i.fix.label}<//>` : null}</li>`;
      })}</ul>
      ${res.note ? h`<p className="lp-sim" id="lp-sim">${res.note}</p>` : null}</section>`;
  };
  MC.ui = MC.ui || {}; MC.ui.StudioLint = L.Panel;
})();
