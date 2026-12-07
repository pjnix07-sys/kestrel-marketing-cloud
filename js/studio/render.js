/* Marketing Cloud - content studio rendering (Phase 5b, lane S2): MC.studio.render.
   Turns a design document (js/studio/model.js) into HTML for email (table-based, inline CSS, bulletproof buttons, dark-mode meta,
   plain-text part) and for pages, web banners and in-app cards (semantic responsive HTML + CSS, media queries from the tablet and
   phone overrides). Also holds the small HTML parser, serialiser and CSS inliner the code editor and the lint share.
   Pure functions, no DOM, no clock, no randomness: the same document always renders to the same bytes. Loads in Node.
   Merge tokens such as {first_name|there} are left as written; the preview fills them.
   Node props this renderer reads (aliases in brackets): text {text | html}, heading {text, level}, image {src, alt, width, height,
   href}, button {label [text], href}, spacer {height}, divider {}, product {name, price, image, alt, href}, offer {text, code, ends},
   html {html}, block {blockId}. Style keys: padding margin align color background fontSize fontWeight lineHeight borderRadius width
   (and a few more, see CSS_MAP). Colours and fonts may name a brand token (for example "brand"). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  // MC.studio.render is callable (render(doc, device, opts) -> HTML) and also carries the helpers (parse, inline, plainText, parts, ...).
  var R = S.render = (typeof S.render === 'function' && S.render.__studio) ? S.render : function (doc, device, opts) { return R.render(doc, device, opts); };
  R.__studio = true;

  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function num(x) { return typeof x === 'number' && isFinite(x); }
  function esc(s) { return str(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function assign(a) { for (var i = 1; i < arguments.length; i++) { var o = arguments[i]; if (o) for (var k in o) a[k] = o[k]; } return a; }
  function hash(s) { var h = 5381; s = str(s); for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  R.esc = esc; R.hash = hash;

  /* ======================= HTML parser, serialiser ======================= */
  var VOID = { area: 1, base: 1, br: 1, col: 1, embed: 1, hr: 1, img: 1, input: 1, link: 1, meta: 1, source: 1, track: 1, wbr: 1 };
  var RAW = { script: 1, style: 1, textarea: 1, title: 1 };
  R.VOID = VOID;
  // parse(html) -> { t:'root', children }. Nodes: { t:'el', tag, attrs:[[name, value|null]], children, parent } | { t:'text', v } | { t:'comment', v } | { t:'doctype', v }
  R.parse = function (src) {
    src = str(src);
    var root = { t: 'root', children: [] }, stack = [root], i = 0, n = src.length;
    function top() { return stack[stack.length - 1]; }
    function add(node) { node.parent = top(); top().children.push(node); return node; }
    while (i < n) {
      var lt = src.indexOf('<', i);
      if (lt < 0) { add({ t: 'text', v: src.slice(i) }); break; }
      if (lt > i) add({ t: 'text', v: src.slice(i, lt) });
      i = lt;
      if (src.substr(i, 4) === '<!--') {
        var ce = src.indexOf('-->', i + 4); if (ce < 0) ce = n - 3;
        add({ t: 'comment', v: src.slice(i + 4, ce) }); i = ce + 3; continue;
      }
      if (src.substr(i, 2) === '<!' || src.substr(i, 2) === '<?') {
        var de = src.indexOf('>', i); if (de < 0) de = n - 1;
        add({ t: 'doctype', v: src.slice(i, de + 1) }); i = de + 1; continue;
      }
      var close = /^<\/([A-Za-z][A-Za-z0-9:-]*)\s*>/.exec(src.slice(i, i + 80));
      if (close) {
        var ct = close[1].toLowerCase();
        for (var k = stack.length - 1; k > 0; k--) if (stack[k].tag === ct) { stack.length = k; break; }
        i += close[0].length; continue;
      }
      var m = /^<([A-Za-z][A-Za-z0-9:-]*)/.exec(src.slice(i, i + 80));
      if (!m) { add({ t: 'text', v: '<' }); i++; continue; }
      var tag = m[1].toLowerCase(), j = i + m[0].length, attrs = [], q = null;
      // attributes until the closing '>' (quotes may contain '>')
      var re = /\s*([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/y, selfClose = false;
      for (;;) {
        while (j < n && /\s/.test(src[j])) j++;
        if (j >= n) break;
        if (src[j] === '>') { j++; break; }
        if (src[j] === '/') { if (src[j + 1] === '>') { selfClose = true; j += 2; break; } j++; continue; }
        re.lastIndex = j; var am = re.exec(src);
        if (!am) { j++; continue; }
        attrs.push([am[1].toLowerCase(), am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : null))]);
        j = re.lastIndex;
      }
      q = add({ t: 'el', tag: tag, attrs: attrs, children: [] });
      i = j;
      if (RAW[tag] && !selfClose) {
        var endRe = new RegExp('</' + tag + '\\s*>', 'ig'); endRe.lastIndex = i;
        var em = endRe.exec(src), stop = em ? em.index : n;
        if (stop > i) { var tn = { t: 'text', v: src.slice(i, stop), raw: true, parent: q }; q.children.push(tn); }
        i = em ? stop + em[0].length : n; continue;
      }
      if (!VOID[tag] && !selfClose) stack.push(q);
    }
    return root;
  };
  R.getAttr = function (el, name) { for (var i = 0; i < el.attrs.length; i++) if (el.attrs[i][0] === name) return el.attrs[i][1]; return undefined; };
  R.setAttr = function (el, name, value) {
    for (var i = 0; i < el.attrs.length; i++) if (el.attrs[i][0] === name) { if (value === null || value === undefined) el.attrs.splice(i, 1); else el.attrs[i][1] = value; return; }
    if (value !== null && value !== undefined) el.attrs.push([name, value]);
  };
  function attrStr(attrs) {
    return attrs.map(function (a) { return a[1] === null ? ' ' + a[0] : ' ' + a[0] + '="' + str(a[1]).replace(/"/g, '&quot;') + '"'; }).join('');
  }
  R.serialize = function (node) {
    if (node.t === 'text') return node.v;
    if (node.t === 'comment') return '<!--' + node.v + '-->';
    if (node.t === 'doctype') return node.v;
    var inner = node.children.map(R.serialize).join('');
    if (node.t === 'root') return inner;
    if (VOID[node.tag]) return '<' + node.tag + attrStr(node.attrs) + '>';
    return '<' + node.tag + attrStr(node.attrs) + '>' + inner + '</' + node.tag + '>';
  };
  // Visit every element depth-first.
  R.walk = function (node, fn) {
    (node.children || []).forEach(function (c) { if (c.t === 'el') { fn(c); R.walk(c, fn); } });
  };
  R.rawText = function (el) { return (el.children || []).map(function (c) { return c.v || ''; }).join(''); };   // contents of a <style> or <script>
  R.textOf = function (node) {
    if (node.t === 'text') return node.raw ? '' : node.v;
    return (node.children || []).map(R.textOf).join('');
  };

  /* ======================= CSS parsing and inlining ======================= */
  function stripComments(css) { return str(css).replace(/\/\*[\s\S]*?\*\//g, ''); }
  function splitTop(s, sep) {   // split on `sep` outside quotes and parentheses
    var out = [], depth = 0, q = null, cur = '';
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (q) { cur += c; if (c === '\\') { cur += s[++i] || ''; } else if (c === q) q = null; continue; }
      if (c === '"' || c === "'") { q = c; cur += c; continue; }
      if (c === '(') depth++; else if (c === ')') depth = Math.max(0, depth - 1);
      if (c === sep && depth === 0) { out.push(cur); cur = ''; continue; }
      cur += c;
    }
    out.push(cur);
    return out;
  }
  R.splitTop = splitTop;
  R.parseDecls = function (body) {
    var out = [];
    splitTop(stripComments(body), ';').forEach(function (d) {
      var k = d.indexOf(':'); if (k < 1) return;
      var p = d.slice(0, k).trim().toLowerCase(), v = d.slice(k + 1).trim(), imp = false;
      if (!p || !v) return;
      if (/\s*!important\s*$/i.test(v)) { imp = true; v = v.replace(/\s*!important\s*$/i, '').trim(); }
      out.push([p, v, imp]);
    });
    return out;
  };
  // parseCss(css) -> [{ kind:'rule', sel, decls } | { kind:'at', text }]  (at-rules are kept as written)
  R.parseCss = function (css) {
    css = stripComments(css);
    var out = [], i = 0, n = css.length;
    while (i < n) {
      while (i < n && /\s/.test(css[i])) i++;
      if (i >= n) break;
      var j = i, q = null;
      while (j < n && (q || (css[j] !== '{' && css[j] !== ';'))) {
        if (q) { if (css[j] === '\\') j++; else if (css[j] === q) q = null; } else if (css[j] === '"' || css[j] === "'") q = css[j];
        j++;
      }
      var prelude = css.slice(i, j).trim();
      if (j >= n || css[j] === ';') { if (prelude) out.push({ kind: 'at', text: prelude + ';' }); i = j + 1; continue; }
      var depth = 1, k = j + 1; q = null;
      while (k < n && depth > 0) {
        var c = css[k];
        if (q) { if (c === '\\') k++; else if (c === q) q = null; }
        else if (c === '"' || c === "'") q = c;
        else if (c === '{') depth++; else if (c === '}') depth--;
        k++;
      }
      var body = css.slice(j + 1, depth === 0 ? k - 1 : k);
      if (prelude[0] === '@') out.push({ kind: 'at', text: prelude + '{' + body + '}', name: (/^@([a-z-]+)/i.exec(prelude) || [])[1] || '', prelude: prelude, body: body });
      else out.push({ kind: 'rule', sel: prelude, decls: R.parseDecls(body) });
      i = k;
    }
    return out;
  };
  R.declsToStyle = function (decls) { return decls.map(function (d) { return d[0] + ':' + d[1] + (d[2] ? ' !important' : ''); }).join(';'); };

  // Selectors: tag, *, #id, .class, [attr], [attr=v], :first-child, :last-child, combinators ' ' and '>' and '+'. Anything else -> null.
  function parseSelector(sel) {
    sel = sel.trim(); if (!sel) return null;
    if (/::|:(hover|focus|active|visited|link|not|is|where|has|nth|first-line|first-letter|before|after|checked|disabled|root|empty|target|lang)/i.test(sel)) return null;
    var parts = [], re = /\s*([>+])\s*|\s+/g, last = 0, m, comb = ' ', pieces = [];
    while ((m = re.exec(sel))) { pieces.push([comb, sel.slice(last, m.index)]); comb = m[1] || ' '; last = re.lastIndex; }
    pieces.push([comb, sel.slice(last)]);
    for (var i = 0; i < pieces.length; i++) {
      var s = pieces[i][1]; if (!s) return null;
      var c = { comb: pieces[i][0], tag: null, id: null, classes: [], attrs: [], first: false, lastc: false };
      var rest = s, t = /^(\*|[A-Za-z][A-Za-z0-9-]*)/.exec(rest);
      if (t) { c.tag = t[1] === '*' ? null : t[1].toLowerCase(); rest = rest.slice(t[1].length); }
      while (rest) {
        var x;
        if ((x = /^#([A-Za-z_][\w-]*)/.exec(rest))) c.id = x[1];
        else if ((x = /^\.(-?[A-Za-z_][\w-]*)/.exec(rest))) c.classes.push(x[1]);
        else if ((x = /^\[\s*([\w-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+)))?\s*\]/.exec(rest))) c.attrs.push([x[1].toLowerCase(), x[2] || null, x[3] !== undefined ? x[3] : (x[4] !== undefined ? x[4] : x[5])]);
        else if ((x = /^:first-child/.exec(rest))) c.first = true;
        else if ((x = /^:last-child/.exec(rest))) c.lastc = true;
        else return null;
        rest = rest.slice(x[0].length);
      }
      parts.push(c);
    }
    return parts;
  }
  function specificity(parts) {
    var a = 0, b = 0, c = 0;
    parts.forEach(function (p) { if (p.id) a++; b += p.classes.length + p.attrs.length + (p.first ? 1 : 0) + (p.lastc ? 1 : 0); if (p.tag) c++; });
    return a * 10000 + b * 100 + c;
  }
  function elSiblings(el) { return (el.parent ? el.parent.children : [el]).filter(function (x) { return x.t === 'el'; }); }
  function matchCompound(el, c) {
    if (c.tag && el.tag !== c.tag) return false;
    if (c.id && R.getAttr(el, 'id') !== c.id) return false;
    if (c.classes.length) { var cl = str(R.getAttr(el, 'class')).split(/\s+/); for (var i = 0; i < c.classes.length; i++) if (cl.indexOf(c.classes[i]) < 0) return false; }
    for (var j = 0; j < c.attrs.length; j++) {
      var a = c.attrs[j], v = R.getAttr(el, a[0]);
      if (v === undefined) return false;
      if (a[1] === '=' && v !== a[2]) return false;
      if (a[1] === '^=' && v.indexOf(a[2]) !== 0) return false;
      if (a[1] === '$=' && v.slice(-a[2].length) !== a[2]) return false;
      if (a[1] === '*=' && v.indexOf(a[2]) < 0) return false;
      if (a[1] === '~=' && v.split(/\s+/).indexOf(a[2]) < 0) return false;
    }
    if (c.first && elSiblings(el)[0] !== el) return false;
    if (c.lastc) { var sb = elSiblings(el); if (sb[sb.length - 1] !== el) return false; }
    return true;
  }
  function matches(el, parts, idx) {
    var c = parts[idx];
    if (!matchCompound(el, c)) return false;
    if (idx === 0) return true;
    if (c.comb === '>') return !!el.parent && el.parent.t === 'el' && matches(el.parent, parts, idx - 1);
    if (c.comb === '+') { var sb = elSiblings(el), k = sb.indexOf(el); return k > 0 && matches(sb[k - 1], parts, idx - 1); }
    for (var p = el.parent; p && p.t === 'el'; p = p.parent) if (matches(p, parts, idx - 1)) return true;
    return false;
  }
  // inline(html, extraCss?, opts?) -> html with every simple rule from <style> blocks and extraCss written into style="" attributes.
  // Rules that cannot be inlined (media queries, :hover, @font-face, ...) stay in one <style> in the head. Returns a string.
  R.inline = function (html, extraCss, opts) {
    opts = opts || {};
    var root = R.parse(html), cssText = '', styles = [];
    R.walk(root, function (el) { if (el.tag === 'style' && R.getAttr(el, 'data-no-inline') === undefined) { styles.push(el); cssText += R.textOf(el.children[0] || { t: 'text', v: '' }) + '\n'; if (el.children[0]) cssText = cssText.replace(/$/, ''); } });
    styles.forEach(function (el) { cssText = cssText; });
    cssText = styles.map(function (el) { return el.children[0] ? el.children[0].v : ''; }).join('\n') + '\n' + str(extraCss);
    var rules = R.parseCss(cssText), keep = [], order = 0, found = [];
    rules.forEach(function (r) {
      if (r.kind === 'at') { keep.push(r.text); return; }
      var leftover = [];
      r.sel.split(',').forEach(function (sel) {
        var parts = parseSelector(sel);
        if (!parts) { leftover.push(sel.trim()); return; }
        found.push({ parts: parts, spec: specificity(parts), order: order++, decls: r.decls });
      });
      if (leftover.length) keep.push(leftover.join(',') + '{' + R.declsToStyle(r.decls) + '}');
    });
    var els = []; R.walk(root, function (el) { els.push(el); });
    els.forEach(function (el) {
      if (el.tag === 'style' || el.tag === 'head' || el.tag === 'meta' || el.tag === 'title' || el.tag === 'script' || el.tag === 'link') return;
      var hit = found.filter(function (f) { return matches(el, f.parts, f.parts.length - 1); });
      var inl = R.parseDecls(str(R.getAttr(el, 'style')));
      if (!hit.length) return;
      hit.sort(function (a, b) { return a.spec - b.spec || a.order - b.order; });
      var map = {}, keys = [];
      function put(d, fromInline) {
        var cur = map[d[0]];
        if (cur && cur[2] && !d[2]) return;   // an earlier !important wins over a later normal declaration
        if (!cur) keys.push(d[0]);
        map[d[0]] = d;
      }
      hit.forEach(function (f) { f.decls.forEach(function (d) { put(d); }); });
      inl.forEach(function (d) { var cur = map[d[0]]; if (cur && cur[2] && !d[2]) return; if (!cur) keys.push(d[0]); map[d[0]] = d; });
      var out = keys.map(function (k) { return map[k]; });
      R.setAttr(el, 'style', R.declsToStyle(out.map(function (d) { return [d[0], d[1], false]; })));
    });
    styles.forEach(function (el) { var ch = el.parent.children, k = ch.indexOf(el); if (k >= 0) ch.splice(k, 1); });
    if (keep.length) {
      var styleEl = { t: 'el', tag: 'style', attrs: [], children: [{ t: 'text', v: keep.join('\n'), raw: true }] };
      var head = null; R.walk(root, function (el) { if (el.tag === 'head' && !head) head = el; });
      if (head) { styleEl.parent = head; head.children.push(styleEl); }
      else { styleEl.parent = root; root.children.unshift(styleEl); }
    }
    return R.serialize(root);
  };

  /* ======================= tokens, styles ======================= */
  var CSS_MAP = { padding: 'padding', margin: 'margin', align: 'text-align', color: 'color', background: 'background-color', fontSize: 'font-size', fontWeight: 'font-weight',
    lineHeight: 'line-height', borderRadius: 'border-radius', width: 'width', maxWidth: 'max-width', height: 'height', minHeight: 'min-height', border: 'border',
    fontFamily: 'font-family', letterSpacing: 'letter-spacing', textTransform: 'text-transform', textDecoration: 'text-decoration', gap: 'gap',
    backgroundImage: 'background-image', borderColor: 'border-color', borderWidth: 'border-width', fontStyle: 'font-style', opacity: 'opacity' };
  var UNITLESS = { fontWeight: 1, lineHeight: 1, opacity: 1 };
  var SPACING = { padding: 1, margin: 1 };
  R.CSS_MAP = CSS_MAP;
  var BAD_VALUE = /[;{}<>\\]|expression\s*\(|javascript:|@import|behavior\s*:|-moz-binding/i;
  function safeValue(v) {
    v = str(v).trim();
    if (!v || v.length > 200 || BAD_VALUE.test(v)) return '';
    var urls = v.match(/url\([^)]*\)/ig) || [];
    for (var i = 0; i < urls.length; i++) if (!/^url\(\s*["']?(https:\/\/[^"')\s]+|data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+\/=]+|assets\/[^"')\s]+)["']?\s*\)$/i.test(urls[i])) return '';
    return v;
  }
  R.safeValue = safeValue;
  function px(v) { return num(v) ? (v === 0 ? '0' : v + 'px') : str(v); }
  function spacing(v) {
    if (num(v)) return px(v);
    if (Array.isArray(v)) return v.map(px).join(' ');
    if (isObj(v)) return [v.top, v.right, v.bottom, v.left].map(function (x) { return px(x || 0); }).join(' ');
    return str(v);
  }
  function tok(doc) { return (doc && isObj(doc.tokens)) ? doc.tokens : {}; }
  function colorOf(doc, v) {
    var t = tok(doc).colors || {};
    v = str(v).trim();
    if (!v) return '';
    if (Object.prototype.hasOwnProperty.call(t, v) && typeof t[v] === 'string') return t[v];
    var m = /^(?:token:|colors\.|var\(--)([\w-]+)\)?$/.exec(v);
    if (m && typeof t[m[1]] === 'string') return t[m[1]];
    return v;
  }
  function fontOf(doc, v, fallbackKey) {
    var f = tok(doc).fonts || {};
    v = str(v).trim();
    if (!v) v = fallbackKey || 'body';
    if ((v === 'body' || v === 'heading') && !Object.prototype.hasOwnProperty.call(f, v)) return '';
    var stack = Object.prototype.hasOwnProperty.call(f, v) ? str(f[v]) : v;
    if (!stack) return '';
    return /,/.test(stack) ? stack : (/^[\w ]+$/.test(stack) ? "'" + stack + "', " + (/mono|code/i.test(stack) ? 'monospace' : (/serif/i.test(stack) && !/sans/i.test(stack) ? 'Georgia, serif' : 'Arial, Helvetica, sans-serif')) : stack);
  }
  // styleDecls(doc, style) -> [[prop, value]] in a stable order; unknown keys, empty or unsafe values are dropped.
  function styleDecls(doc, style) {
    var out = [];
    if (!isObj(style)) return out;
    Object.keys(style).sort().forEach(function (k) {
      var prop = CSS_MAP[k]; if (!prop) return;
      var v = style[k];
      if (v === undefined || v === null || v === '') return;
      if (SPACING[k]) v = spacing(v);
      else if (k === 'color' || k === 'background' || k === 'borderColor') v = colorOf(doc, v);
      else if (k === 'fontFamily') v = fontOf(doc, v);
      else if (num(v) && !UNITLESS[k]) v = px(v);
      else v = str(v);
      if (k === 'background' && /^(url|linear|radial)/i.test(v)) prop = 'background';
      v = safeValue(v); if (!v) return;
      out.push([prop, v]);
    });
    return out;
  }
  R.styleDecls = styleDecls;
  // For button, image and divider, align places the block itself (text-align would do nothing on them).
  function blockAlign(type, decls) {
    if (type !== 'button' && type !== 'image' && type !== 'divider') return decls;
    var out = [];
    decls.forEach(function (d) {
      if (d[0] !== 'text-align') { out.push(d); return; }
      if (type === 'button') out.push(['display', 'block'], ['width', 'fit-content']);
      if (d[1] === 'center') out.push(['margin-left', 'auto'], ['margin-right', 'auto']);
      else if (d[1] === 'right') out.push(['margin-left', 'auto']);
    });
    return out;
  }
  function declStr(decls) { return decls.map(function (d) { return d[0] + ':' + d[1]; }).join(';'); }

  /* ======================= device resolution ======================= */
  var DEVS = ['desktop', 'tablet', 'phone'];
  function merge(dst, src) { if (isObj(src)) Object.keys(src).forEach(function (k) { if (src[k] === null) delete dst[k]; else dst[k] = src[k]; }); }
  function eff(node, device) {
    var o = { style: assign({}, node.style), props: assign({}, node.props), hidden: !!(node.hidden) };
    var ov = isObj(node.overrides) ? node.overrides : {};
    (device === 'phone' ? ['tablet', 'phone'] : (device === 'tablet' ? ['tablet'] : [])).forEach(function (d) {
      var x = ov[d]; if (!isObj(x)) return;
      merge(o.style, x.style); merge(o.props, x.props);
      if (x.hidden !== undefined) o.hidden = !!x.hidden;
    });
    return o;
  }
  R.effective = eff;
  function kids(node) { return Array.isArray(node.children) ? node.children : []; }
  function normDevice(d) { return d === 'phone' || d === 'tablet' ? d : 'desktop'; }

  /* ======================= links, images, inline text ======================= */
  function safeHref(v) {
    v = str(v).trim();
    if (!v) return '';
    if (/^(https?:\/\/|mailto:|tel:|#|\{|\/[^\/])/i.test(v) && !/[\u0000-\u001f\s<>"]/.test(v)) return v;
    return '';
  }
  function safeSrc(v, opts) {
    v = str(v).trim();
    if (opts && typeof opts.assetUrl === 'function') { var u = opts.assetUrl(v); if (u) v = u; }
    if (/^(https:\/\/|data:image\/(png|jpeg|gif|webp);base64,|assets\/|\/[^\/]|\{)/i.test(v) && !/[\u0000-\u001f\s<>"]/.test(v)) return v;
    return '';
  }
  R.safeHref = safeHref; R.safeSrc = safeSrc;
  var INLINE_OK = { b: 1, strong: 1, i: 1, em: 1, u: 1, s: 1, br: 1, span: 1, a: 1, sup: 1, sub: 1, small: 1, mark: 1 };
  function cleanInline(node, doc, linkStyle) {
    var out = '';
    (node.children || []).forEach(function (c) {
      if (c.t === 'text') { out += c.raw ? '' : c.v.replace(/<(?![a-z\/!])/gi, '&lt;'); return; }
      if (c.t !== 'el') return;
      if (c.tag === 'script' || c.tag === 'style' || c.tag === 'iframe' || c.tag === 'object') return;
      var inner = cleanInline(c, doc, linkStyle);
      if (!INLINE_OK[c.tag]) { out += inner; return; }
      if (c.tag === 'br') { out += '<br>'; return; }
      var attrs = '';
      if (c.tag === 'a') {
        var hr = safeHref(R.getAttr(c, 'href'));
        if (!hr) { out += inner; return; }
        attrs = ' href="' + esc(hr.replace(/&amp;/g, '&')) + '"' + (linkStyle ? ' style="' + esc(linkStyle) + '"' : '');
      } else if (c.tag === 'span') {
        var d = R.parseDecls(str(R.getAttr(c, 'style'))).filter(function (x) { return /^(color|font-weight|font-style|text-decoration|font-size)$/.test(x[0]) && safeValue(x[1]); });
        if (d.length) attrs = ' style="' + esc(declStr(d.map(function (x) { return [x[0], x[0] === 'color' ? colorOf(doc, x[1]) : x[1]]; }))) + '"';
      }
      out += '<' + c.tag + attrs + '>' + inner + '</' + c.tag + '>';
    });
    return out;
  }
  // The text of a text, heading or button node as safe inline HTML. props.html (from the inline editor) is cleaned to a short
  // allow-list of tags; props.text is plain text with line breaks.
  function inlineText(doc, props, linkStyle) {
    if (typeof props.html === 'string' && props.html) return cleanInline(R.parse(props.html), doc, linkStyle);
    return esc(str(props.text !== undefined ? props.text : props.label)).replace(/\r?\n/g, '<br>');
  }
  R.inlineText = inlineText;
  function plainOf(doc, props) {
    var t = typeof props.html === 'string' && props.html ? R.textOf(R.parse(props.html)).replace(/&nbsp;/g, ' ') : str(props.text !== undefined ? props.text : props.label);
    return t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+\n/g, '\n').trim();
  }
  // A picture's address: an https url, a data url, or an asset from the library (MC.assets) when the browser has its pixels.
  function imageUrl(p, opts) {
    var u = safeSrc(p.src, opts); if (u) return u;
    if (p.imageId) {
      if (opts && typeof opts.assetUrl === 'function') { var a = safeSrc(opts.assetUrl(p.imageId), null); if (a) return a; }
      try { var A = MC.assets, w = (opts && opts.world) || (MC.store && MC.store.getState && MC.store.getState()); if (A && A.get && w) { var rec = A.get(w, p.imageId); var url = rec ? safeSrc(A.urlOf(rec), null) : ''; if (url) return url; } } catch (e) { /* no library here */ }
    }
    return '';
  }
  function hasImage(p) { return !!(str(p.src) || str(p.imageId)); }
  function productOf(p, opts) {
    var o = { name: str(p.name), price: p.price, image: p.image, href: p.href };
    if (p.productId) { try { var pr = MC.copy && MC.copy.productOf ? MC.copy.productOf(p.productId) : null; if (pr) { o.name = o.name || str(pr.name); if (o.price === undefined) o.price = pr.price; } } catch (e) { /* none */ } }
    if (p.showPrice === false) o.price = undefined;
    return o;
  }
  function money(p) { return num(p) ? '$' + p.toFixed(2) : str(p); }
  function blockText(doc, id, opts) {
    var b = null;
    if (opts && typeof opts.resolveBlock === 'function') b = opts.resolveBlock(id);
    else if (opts && opts.world && MC.content && typeof MC.content.block === 'function') { try { b = MC.content.block(opts.world, id); } catch (e) { b = null; } }
    if (b && typeof b === 'object') return str(b.text || b.body || b.value || '');
    return typeof b === 'string' ? b : '';
  }

  /* ======================= email ======================= */
  var MARK = { bg: 'mc-bg', ink: 'mc-ink', card: 'mc-card' };
  function emailBase(doc, device) {
    var t = tok(doc), c = t.colors || {};
    return { brand: c.brand || '#1f5c46', ink: c.ink || '#111111', paper: c.paper || '#ffffff', accent: c.accent || c.brand || '#1f5c46',
      outer: colorOf(doc, (doc.settings && doc.settings.background) || '') || '#f2f2f2', width: Math.max(280, Math.min(1000, +(doc.settings && doc.settings.width) || 600)),
      body: fontOf(doc, 'body') || 'Arial, Helvetica, sans-serif', heading: fontOf(doc, 'heading') || fontOf(doc, 'body') || 'Arial, Helvetica, sans-serif',
      inkDark: c.inkDark || c.paper || '#f5f5f5', paperDark: c.paperDark || c.ink || '#1a1a1a', outerDark: c.outerDark || '#000000', device: device };
  }
  function eBox(node, e, extra, cls) {
    var decls = styleDecls(extra.doc, e.style), keep = [];
    decls.forEach(function (d) { keep.push(d); });
    return { style: declStr(extra.base.concat(keep).reduce(function (acc, d) { var i = acc.map(function (x) { return x[0]; }).indexOf(d[0]); if (i >= 0) acc[i] = d; else acc.push(d); return acc; }, [])), cls: cls };
  }
  function emailRender(doc, device, opts) {
    var E = emailBase(doc, device), mq = [], dark = [], media = { tablet: [], phone: [] };
    var stack = device === 'phone', ctx = { doc: doc, opts: opts };
    function cell(node, e, base, inner, cls, attrs) {
      var b = eBox(node, e, { doc: doc, base: base }, cls);
      return '<td' + (attrs || '') + ' class="' + b.cls + '" style="' + esc(b.style) + '">' + inner + '</td>';
    }
    function nodeClass(node, extra) { return 'n-' + str(node.id).replace(/[^\w-]/g, '_') + (extra ? ' ' + extra : ''); }
    function deviceCss(node) {
      var d = eff(node, 'desktop'), t = eff(node, 'tablet'), p = eff(node, 'phone'), cls = '.n-' + str(node.id).replace(/[^\w-]/g, '_');
      [['tablet', d, t], ['phone', t, p]].forEach(function (x) {
        var from = styleDecls(doc, x[1].style), to = styleDecls(doc, x[2].style), fm = {};
        from.forEach(function (f) { fm[f[0]] = f[1]; });
        var diff = to.filter(function (y) { return fm[y[0]] !== y[1]; }).map(function (y) { return y[0] + ':' + y[1] + ' !important'; });
        if (x[2].hidden && !x[1].hidden) diff.push('display:none !important;max-height:0 !important;overflow:hidden !important');
        if (diff.length) media[x[0]].push(cls + '{' + diff.join(';') + '}');
      });
    }
    function leafBase(node, e, kind) {
      var fam = kind === 'heading' ? E.heading : E.body, size = kind === 'heading' ? [32, 28, 24, 20][Math.min(3, (+e.props.level || 1) - 1)] : 16;
      var b = [['font-family', fam], ['font-size', size + 'px'], ['line-height', (kind === 'heading' ? 1.2 : 1.5)], ['color', E.ink]];
      if (kind === 'heading') b.push(['font-weight', '700']);
      return b;
    }
    function row(node, e, inner, kind, tdAttrs) {
      var base = (kind ? leafBase(node, e, kind) : []).concat([['padding', '0']]);
      return '<tr>' + cell(node, e, base, inner, nodeClass(node, MARK.ink), tdAttrs || '') + '</tr>';
    }
    function table(rows, width, attrs) {
      return '<table role="presentation" width="' + (width || '100%') + '" cellpadding="0" cellspacing="0" border="0"' + (attrs || '') + ' style="width:100%;border-collapse:collapse">' + rows + '</table>';
    }
    function button(node, e, p) {
      var href = safeHref(p.href) || '#', label = inlineText(doc, { text: p.label !== undefined ? p.label : p.text }, ''), s = e.style;
      var bg = colorOf(doc, s.background) || E.brand, fg = colorOf(doc, s.color) || '#ffffff', rad = num(s.borderRadius) ? s.borderRadius : 4;
      var vmlW = num(s.width) ? s.width : 200;
      var a = '<a href="' + esc(href) + '" target="_blank" style="display:inline-block;background-color:' + esc(bg) + ';color:' + esc(fg) + ';font-family:' + esc(fontOf(doc, s.fontFamily) || E.body) + ';font-size:' + (num(s.fontSize) ? s.fontSize : 16) + 'px;font-weight:' + (num(+s.fontWeight) && +s.fontWeight ? +s.fontWeight : 700) + ';line-height:20px;text-decoration:none;padding:' + esc(spacing(s.padding !== undefined && s.padding !== '' ? s.padding : '14px 28px')) + ';border-radius:' + rad + 'px">' + label + '</a>';
      var vml = '<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="' + esc(href) + '" style="height:48px;v-text-anchor:middle;width:' + vmlW + 'px" arcsize="' + Math.min(50, Math.round(rad / 24 * 100)) + '%" stroke="f" fillcolor="' + esc(bg) + '"><w:anchorlock/><center style="color:' + esc(fg) + ';font-family:Arial,sans-serif;font-size:16px;font-weight:bold">' + label.replace(/<[^>]+>/g, '') + '</center></v:roundrect><![endif]--><!--[if !mso]><!-- -->';
      return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate"' + (s.align === 'center' ? ' align="center"' : (s.align === 'right' ? ' align="right"' : '')) + '><tr><td bgcolor="' + esc(bg) + '" style="border-radius:' + rad + 'px;background-color:' + esc(bg) + '">' + vml + a + '<!--<![endif]--></td></tr></table>';
    }
    function leaf(node, e) {
      var p = e.props, t = node.type, s = e.style;
      if (t === 'text') return row(node, e, inlineText(doc, p, 'color:' + (colorOf(doc, s.color) || E.brand) + ';text-decoration:underline'), 'text');
      if (t === 'heading') { return row(node, e, inlineText(doc, p, 'color:inherit;text-decoration:underline'), 'heading'); }
      if (t === 'image') {
        var src = imageUrl(p, opts), w = num(+p.width) && +p.width > 0 ? Math.min(+p.width, E.width) : 0, ht = num(+p.height) && +p.height > 0 ? Math.round(+p.height * (w && +p.width ? w / +p.width : 1)) : 0;
        if (!src && hasImage(p)) return row(node, e, '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="' + (ht || 160) + '" align="center" bgcolor="#e4e8e2" style="background-color:#e4e8e2;color:#4a5a50;font-family:' + esc(E.body) + ';font-size:14px;height:' + (ht || 160) + 'px">' + esc(p.alt || 'Picture') + '</td></tr></table>', null);
        if (!src) return row(node, e, '', null);
        var im = '<img src="' + esc(src) + '" alt="' + esc(p.alt) + '"' + (w ? ' width="' + w + '"' : '') + (ht ? ' height="' + ht + '"' : '') + ' style="display:block;border:0;outline:none;text-decoration:none;max-width:100%;height:auto;' + (w ? 'width:' + w + 'px;' : '') + '">';
        var hr = safeHref(p.href);
        return row(node, e, hr ? '<a href="' + esc(hr) + '" target="_blank" style="text-decoration:none">' + im + '</a>' : im, null);
      }
      if (t === 'button') { var lay = { style: {}, props: e.props }; if (s.align) lay.style.align = s.align; if (s.margin) lay.style.margin = s.margin; return row(node, lay, button(node, e, p), null); }
      if (t === 'spacer') { var hh = num(+p.height) && +p.height >= 0 ? +p.height : 24; return '<tr><td height="' + hh + '" style="height:' + hh + 'px;font-size:0;line-height:0" class="' + nodeClass(node) + '">&nbsp;</td></tr>'; }
      if (t === 'divider') return '<tr><td class="' + nodeClass(node) + '" style="padding:' + esc(spacing(s.padding !== undefined ? s.padding : '8px 0')) + '"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid ' + esc(colorOf(doc, s.color) || '#cccccc') + ';font-size:0;line-height:0;height:1px">&nbsp;</td></tr></table></td></tr>';
      if (t === 'product') {
        var pd = productOf(p, opts); p = assign({}, p, { price: pd.price });
        var psrc = imageUrl({ src: p.image || p.src, imageId: p.imageId }, opts), phr = safeHref(p.href), name = esc(pd.name);
        var inner = (psrc ? '<img src="' + esc(psrc) + '" alt="' + esc(p.alt !== undefined ? p.alt : pd.name) + '"' + (p.width ? ' width="' + (+p.width || '') + '"' : '') + (p.height ? ' height="' + (+p.height || '') + '"' : '') + ' style="display:block;border:0;max-width:100%;height:auto"><br>' : '')
          + '<strong style="font-size:16px">' + (phr ? '<a href="' + esc(phr) + '" target="_blank" style="color:inherit;text-decoration:none">' + name + '</a>' : name) + '</strong>' + (p.price !== undefined && p.price !== '' ? '<br><span style="color:#555555">' + esc(money(p.price)) + '</span>' : '');
        return row(node, e, inner, 'text');
      }
      if (t === 'offer') {
        var inn = '<strong style="font-size:18px">' + esc(p.text) + '</strong>' + (p.code ? '<br>Use code <span style="font-family:Courier New,monospace;font-weight:700;letter-spacing:1px">' + esc(p.code) + '</span>' : '') + (p.ends ? '<br><span style="font-size:14px">' + esc(p.ends) + '</span>' : '');
        var e2 = { style: assign({ padding: 16, background: colorOf(doc, E.brand) ? '#eef4f0' : '#eef4f0', align: 'center' }, e.style), props: p };
        return row(node, e2, inn, 'text');
      }
      if (t === 'html') return '<tr><td class="' + nodeClass(node) + '">' + R.stripActive(str(p.html)) + '</td></tr>';
      if (t === 'block') { var bt = blockText(doc, p.blockId, opts); return row(node, e, bt ? esc(bt) : '<!-- block:' + esc(p.blockId) + ' -->', 'text'); }
      return '';
    }
    function nodeRows(node) {
      var e = eff(node, device); deviceCss(node);
      if (e.hidden) return '';
      var t = node.type;
      if (t === 'section' || t === 'column') {
        var base = [['background-color', t === 'section' ? E.paper : 'transparent'], ['padding', '0']];
        var inner = kids(node).map(nodeRows).join('');
        if (!inner) inner = '<tr><td style="font-size:0;line-height:0;height:1px">&nbsp;</td></tr>';
        return '<tr>' + cell(node, e, base, table(inner), nodeClass(node, MARK.card)) + '</tr>';
      }
      if (t === 'columns') {
        var cols = kids(node).filter(function (c) { return !eff(c, device).hidden; }), gap = num(+e.props.gap) ? +e.props.gap : (num(e.style.gap) ? e.style.gap : 0), neverStack = e.props.stack === 'never';
        if (!cols.length) return '';
        if (stack && !neverStack && e.props.stack !== 'tablet') return cols.map(function (c) { return nodeRows(c.type === 'column' ? c : { id: c.id, type: 'column', style: {}, props: {}, children: [c] }); }).join('');
        var share = Math.floor(100 / cols.length), cells = cols.map(function (c, i) {
          var col = c.type === 'column' ? c : { id: c.id, type: 'column', style: {}, props: {}, children: [c] };
          var ce = eff(col, device); deviceCss(col);
          var w = ce.style.width, wp = typeof w === 'string' && /%$/.test(w) ? w : (num(w) && w <= E.width ? Math.round(w / E.width * 100) + '%' : share + '%');
          var innerRows = kids(col).map(nodeRows).join('') || '<tr><td style="font-size:0;line-height:0">&nbsp;</td></tr>';
          var decls = styleDecls(doc, ce.style).filter(function (d) { return d[0] !== 'width'; });
          return '<td class="' + (neverStack ? '' : 'mc-col ') + nodeClass(col) + '" width="' + wp.replace('%', '') + '%" valign="top" style="width:' + wp + ';vertical-align:top;' + esc(declStr(decls)) + (gap && i < cols.length - 1 ? ';padding-right:' + gap + 'px' : '') + '">' + table(innerRows) + '</td>';
        }).join('');
        return '<tr><td class="' + nodeClass(node) + '" style="padding:' + esc(spacing(e.style.padding !== undefined ? e.style.padding : 0)) + '"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse"><tr>' + cells + '</tr></table></td></tr>';
      }
      return leaf(node, e);
    }
    var rootNode = doc.root || { id: 'root', type: 'section', children: [] };
    var rows = (rootNode.type === 'section' && rootNode.id === 'root' || !rootNode.type) ? kids(rootNode).map(nodeRows).join('') : nodeRows(rootNode);
    if (kids(rootNode).length === 0 && rootNode.type !== 'section') rows = nodeRows(rootNode);
    var pre = str(doc.settings && doc.settings.preheader);
    var title = esc(str((doc.settings && doc.settings.title) || doc.name || 'Message'));
    var darkCss = '.mc-bg{background-color:' + E.outerDark + ' !important}.mc-card{background-color:' + E.paperDark + ' !important}.mc-ink,.mc-ink *{color:' + E.inkDark + ' !important}';
    var head = '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="X-UA-Compatible" content="IE=edge"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><meta name="x-apple-disable-message-reformatting"><title>' + title + '</title>'
      + '<!--[if mso]><xml><o:OfficeDocumentSettings xmlns:o="urn:schemas-microsoft-com:office:office"><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->';
    var css = 'body{margin:0;padding:0;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}table{border-collapse:collapse;mso-table-lspace:0;mso-table-rspace:0}img{-ms-interpolation-mode:bicubic}'
      + '@media (max-width:' + (E.width + 20) + 'px){.mc-wrap{width:100% !important}.mc-col{display:block !important;width:100% !important;box-sizing:border-box}}'
      + (media.tablet.length ? '@media (max-width:820px){' + media.tablet.join('') + '}' : '') + (media.phone.length ? '@media (max-width:480px){' + media.phone.join('') + '}' : '')
      + (opts && opts.dark ? darkCss : '@media (prefers-color-scheme:dark){' + darkCss + '}');
    var userCss = doc.code && typeof doc.code.css === 'string' ? doc.code.css : '';
    var html = '<!doctype html><html lang="' + esc((doc.settings && doc.settings.lang) || 'en') + '" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"><head>' + head + '<style>' + css + '</style></head>'
      + '<body class="' + MARK.bg + '" style="margin:0;padding:0;background-color:' + esc(E.outer) + '">'
      + (pre ? '<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">' + esc(pre) + '&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>' : '')
      + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="' + MARK.bg + '" bgcolor="' + esc(E.outer) + '" style="background-color:' + esc(E.outer) + '"><tr><td align="center" style="padding:0">'
      + '<!--[if mso]><table role="presentation" width="' + E.width + '" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->'
      + '<table role="presentation" class="mc-wrap" width="' + E.width + '" cellpadding="0" cellspacing="0" border="0" style="width:' + E.width + 'px;max-width:100%;margin:0 auto">' + rows + '</table>'
      + '<!--[if mso]></td></tr></table><![endif]-->' + '</td></tr></table></body></html>';
    return R.inline(html, userCss);
  }

  // Email clients remove scripts, forms, iframes and event handlers; the renderer does the same so what the preview shows is what arrives.
  R.stripActive = function (html) {
    var root = R.parse(html);
    (function clean(node) {
      node.children = (node.children || []).filter(function (c) {
        if (c.t !== 'el') return true;
        if (/^(script|iframe|object|embed|form|input|button|textarea|select|base|link|meta|applet|frame|frameset)$/.test(c.tag)) return false;
        c.attrs = c.attrs.filter(function (a) {
          if (/^on/.test(a[0])) return false;
          if ((a[0] === 'href' || a[0] === 'src' || a[0] === 'action' || a[0] === 'xlink:href') && /^\s*(javascript|vbscript|data:text)/i.test(str(a[1]))) return false;
          return true;
        });
        clean(c); return true;
      });
    })(root);
    return R.serialize(root);
  };

  /* ======================= pages, web banners, in-app ======================= */
  var BP = { tablet: 820, phone: 480 };
  function onsiteBits(doc) {
    var set = doc.settings || {}, M = MC.studio && MC.studio.model, web = doc.kind === 'web';
    if (!set.layout && !set.close && !set.display) return null;
    var def = M && M.onsiteDefaults ? M.onsiteDefaults(doc.kind) : { layout: 'modal', close: { button: 'x' }, display: {} };
    var lay = set.layout || def.layout, cl = assign({}, def.close, isObj(set.close) ? set.close : {}), disp = assign({}, def.display, isObj(set.display) ? set.display : {});
    var dis = [cl.outside && 'outside', web && cl.esc && 'esc', !web && cl.swipe && 'swipe'].filter(Boolean).join(' ');
    var css = '.mc-close{position:absolute;top:8px;right:8px;width:32px;height:32px;border-radius:50%;border:1px solid color-mix(in srgb,var(--ink) 40%,transparent);background:var(--paper);color:var(--ink);font:20px/1 system-ui,sans-serif;cursor:pointer}'
      + 'main{position:relative}.mc-nothanks{text-align:center;margin:0;padding:0 0 16px;font-size:14px}.mc-nothanks a{color:inherit}'
      + '.mc-form{display:grid;gap:10px}.mc-form label{display:block;font-weight:600;font-size:14px;margin:0 0 4px}.mc-form input:not([type=checkbox]):not([type=radio]),.mc-form select,.mc-form textarea{width:100%;padding:9px 10px;border:1px solid color-mix(in srgb,var(--ink) 35%,transparent);border-radius:var(--radius);font:inherit;background:var(--paper);color:var(--ink)}.mc-form .btn{text-align:center}'
      + (lay === 'modal' ? 'main{margin:6vh auto;border-radius:12px;box-shadow:0 8px 28px rgba(17,32,25,.3)}' : lay === 'corner' ? 'main{margin:0 0 0 auto;max-width:360px;border-radius:12px 12px 0 0;box-shadow:0 8px 28px rgba(17,32,25,.3)}'
        : lay === 'top' || lay === 'banner' ? 'main{max-width:none;margin:0 0 auto;box-shadow:0 4px 14px rgba(17,32,25,.3)}' : lay === 'bottom' || lay === 'slideup' ? 'main{max-width:none;margin:auto 0 0;box-shadow:0 -4px 14px rgba(17,32,25,.3)}' + (lay === 'slideup' ? 'main{border-radius:16px 16px 0 0}' : '')
        : lay === 'full' ? 'main{max-width:none;min-height:100vh}' : '')
      + (lay === 'modal' || lay === 'full' ? '' : 'html,body{background:transparent}')   /* an edge layout sits over the host page, so the page behind it shows */
      + (lay === 'corner' || lay === 'bottom' || lay === 'slideup' ? 'html{height:100%}body{min-height:100%;display:flex;align-items:flex-end}main{width:100%}' : '');
    var rules = JSON.stringify({ layout: lay, close: cl, display: disp });
    return { css: css, meta: '<meta name="mc-display" content="' + esc(rules) + '">',
      attrs: ' data-mc-layout="' + esc(lay) + '" data-mc-close="' + esc(cl.button) + '"' + (dis ? ' data-mc-dismiss="' + esc(dis) + '"' : ''),
      close: cl.button === 'x' ? '<button type="button" class="mc-close" aria-label="Close" data-mc-close>' + '\u00d7' + '</button>' : '',
      after: cl.button === 'text' ? '<p class="mc-nothanks"><a href="#" data-mc-close>' + esc(cl.label || 'No thanks') + '</a></p>' : '' };
  }
  function webRender(doc, device, opts) {
    var kind = doc.kind, t = tok(doc), c = t.colors || {}, set = doc.settings || {};
    var media = { tablet: [], phone: [] }, base = [], inapp = kind === 'inapp', web = kind === 'web';
    var width = +set.width || (inapp ? 360 : (web ? 970 : 1040));
    function cid(node) { return 'n-' + str(node.id).replace(/[^\w-]/g, '_'); }
    function rules(node, cls, only) {
      var d = eff(node, 'desktop'), tb = eff(node, 'tablet'), p = eff(node, 'phone'), dd = blockAlign(node.type, styleDecls(doc, d.style));
      if (dd.length) base.push('.' + cls + '{' + declStr(dd) + '}');
      [['tablet', d, tb], ['phone', tb, p]].forEach(function (x) {
        var fm = {}; blockAlign(node.type, styleDecls(doc, x[1].style)).forEach(function (f) { fm[f[0]] = f[1]; });
        var diff = blockAlign(node.type, styleDecls(doc, x[2].style)).filter(function (y) { return fm[y[0]] !== y[1]; }).map(function (y) { return y[0] + ':' + y[1]; });
        if (x[2].hidden && !x[1].hidden) diff.push('display:none');
        if (!x[2].hidden && x[1].hidden) diff.push('display:revert');
        if (diff.length) media[x[0]].push('.' + cls + '{' + diff.join(';') + '}');
      });
      if (d.hidden) base.push('.' + cls + '{display:none}');
    }
    function el(node, e, cls, extraCls) {
      var p = e.props, tag = node.type, ch;
      var klass = cls + (extraCls ? ' ' + extraCls : '');
      if (tag === 'section') return '<section class="' + klass + '">' + kids(node).map(wnode).join('') + '</section>';
      if (tag === 'column') return '<div class="col ' + klass + '">' + kids(node).map(wnode).join('') + '</div>';
      if (tag === 'columns') return '<div class="cols ' + klass + (p.stack === 'never' ? ' nostack' : '') + '"' + (num(+p.gap) ? ' style="gap:' + (+p.gap) + 'px"' : '') + '>' + kids(node).map(function (k) { return k.type === 'column' ? wnode(k) : '<div class="col">' + wnode(k) + '</div>'; }).join('') + '</div>';
      if (tag === 'text') return '<p class="' + klass + '">' + inlineText(doc, p, '') + '</p>';
      if (tag === 'heading') { var lv = Math.max(1, Math.min(6, +p.level || (node.id === 'hero' ? 1 : 2))); return '<h' + lv + ' class="' + klass + '">' + inlineText(doc, p, '') + '</h' + lv + '>'; }
      if (tag === 'image') {
        var src = imageUrl(p, opts);
        if (!src && hasImage(p)) return '<div class="ph ' + klass + '" role="img" aria-label="' + esc(p.alt || 'Picture') + '" style="min-height:160px"><span>' + esc(p.alt || 'Picture') + '</span></div>';
        if (!src) return '';
        var im = '<img class="' + klass + '" src="' + esc(src) + '" alt="' + esc(p.alt) + '"' + (+p.width > 0 ? ' width="' + (+p.width) + '"' : '') + (+p.height > 0 ? ' height="' + (+p.height) + '"' : '') + ' loading="lazy">';
        var hr = safeHref(p.href); return hr ? '<a href="' + esc(hr) + '">' + im + '</a>' : im;
      }
      if (tag === 'button') return '<a class="btn ' + klass + '" href="' + esc(safeHref(p.href) || '#') + '">' + inlineText(doc, { text: p.label !== undefined ? p.label : p.text }, '') + '</a>';
      if (tag === 'spacer') return '<div class="' + klass + '" aria-hidden="true" style="height:' + (num(+p.height) && +p.height >= 0 ? +p.height : 24) + 'px"></div>';
      if (tag === 'divider') return '<hr class="' + klass + '">';
      if (tag === 'product') {
        var pd = productOf(p, opts); p = assign({}, p, { price: pd.price });
        var ps = imageUrl({ src: p.image || p.src, imageId: p.imageId }, opts), ph = safeHref(p.href), nm = esc(pd.name);
        return '<article class="product ' + klass + '">' + (ps ? '<img src="' + esc(ps) + '" alt="' + esc(p.alt !== undefined ? p.alt : pd.name) + '" loading="lazy">' : '') + '<h3>' + (ph ? '<a href="' + esc(ph) + '">' + nm + '</a>' : nm) + '</h3>' + (p.price !== undefined && p.price !== '' ? '<p class="price">' + esc(money(p.price)) + '</p>' : '') + '</article>';
      }
      if (tag === 'offer') return '<aside class="offer ' + klass + '"><p><strong>' + esc(p.text) + '</strong></p>' + (p.code ? '<p>Use code <span class="code">' + esc(p.code) + '</span></p>' : '') + (p.ends ? '<p class="ends">' + esc(p.ends) + '</p>' : '') + '</aside>';
      if (tag === 'html') return '<div class="' + klass + '">' + str(p.html) + '</div>';
      if (tag === 'form') return formEl(p.formId, klass);
      if (tag === 'block') { var bt = blockText(doc, p.blockId, opts); return '<div class="block ' + klass + '" data-block="' + esc(p.blockId) + '">' + (bt ? '<p>' + esc(bt) + '</p>' : '') + '</div>'; }
      return '';
    }
    /* lane D: a form block is the form's embed snippet in an export. In a preview, or when the form cannot be found here, it draws the form's real fields instead. */
    function formEl(id, klass) {
      var FM = MC.forms, w = (opts && opts.world) || (MC.store && MC.store.getState && MC.store.getState()), f = id && FM && w && FM.form ? FM.form(w, id) : null;
      if (!f) return '<div class="mc-form ' + klass + '" data-form-id="' + esc(id) + '"><p>' + (id ? 'This form is not available.' : 'Pick a form.') + '</p></div>';
      var live = !(opts && (opts.preview || opts.noScript)) && FM.snippets;
      var inner = live ? FM.snippets(w, f).inline : (f.fields || []).map(formField).join('') + '<span class="btn">' + esc((f.settings && f.settings.submitLabel) || 'Submit') + '</span>';
      return '<div class="mc-form ' + klass + '" data-form-id="' + esc(f.id) + '" data-form-slug="' + esc(f.slug) + '">' + inner + '</div>';
    }
    function formField(f) {
      var t = f.type, lab = esc(f.label) + (f.required ? ' *' : ''), ph = esc(f.placeholder), o = (Array.isArray(f.options) ? f.options : []).map(function (x) { return esc(typeof x === 'string' ? x : (x && (x.label || x.value)) || ''); });
      if (t === 'hidden' || t === 'pagebreak') return '';
      if (t === 'heading') return '<h4>' + esc(f.label) + '</h4>';
      if (t === 'paragraph') return '<p>' + esc(f.label) + '</p>';
      if (t === 'checkbox') return '<p class="mc-fld"><label><input type="checkbox" disabled> ' + lab + '</label></p>';
      var c;
      if (t === 'textarea') c = '<textarea disabled placeholder="' + ph + '" rows="3"></textarea>';
      else if (t === 'select') c = '<select disabled><option>' + (ph || 'Choose') + '</option></select>';
      else if (t === 'radio' || t === 'checkboxes') c = o.slice(0, 6).map(function (x) { return '<label><input type="' + (t === 'radio' ? 'radio' : 'checkbox') + '" disabled> ' + x + '</label>'; }).join('');
      else c = '<input type="' + (t === 'email' ? 'email' : t === 'number' ? 'number' : t === 'date' ? 'date' : 'text') + '" disabled placeholder="' + ph + '">';
      return '<div class="mc-fld"><label>' + lab + '</label>' + c + '</div>';
    }
    function wnode(node) {
      var d = eff(node, 'desktop'), tb = eff(node, 'tablet'), ph = eff(node, 'phone'), cls = cid(node);
      if (eq(d.props, tb.props) && eq(tb.props, ph.props)) { rules(node, cls); return el(node, d, cls, ''); }
      // content differs per device: draw one version per device and show the right one with a media query
      var out = '';
      [['desktop', d], ['tablet', tb], ['phone', ph]].forEach(function (x) {
        var sub = { id: node.id + '-' + x[0][0], type: node.type, style: x[1].style, props: x[1].props, children: node.children, overrides: {} }, vc = cid(sub);
        rules(sub, vc); out += el(sub, x[1], vc, 'mc-v mc-v-' + x[0]);
      });
      return out;
    }
    /* lane D: web pop-ups and in-app messages carry their layout, close control and "when it shows" rules in the export (data attributes and a meta tag). No trigger runtime here. */
    var onsite = (web || inapp) ? onsiteBits(doc) : null;
    var rootNode = doc.root || { type: 'section', children: [] };
    var body = (rootNode.id === 'root' || rootNode.type === 'root' || !rootNode.type) ? kids(rootNode).map(wnode).join('') : wnode(rootNode);
    var bg = colorOf(doc, set.background) || c.paper || '#ffffff', ink = c.ink || '#111111', brand = c.brand || '#1f5c46', accent = c.accent || brand;
    var vars = ':root{--brand:' + brand + ';--ink:' + ink + ';--paper:' + (c.paper || '#ffffff') + ';--accent:' + accent + ';--font-heading:' + (fontOf(doc, 'heading') || 'system-ui,sans-serif') + ';--font-body:' + (fontOf(doc, 'body') || 'system-ui,sans-serif') + ';--radius:' + (num(t.radius) ? t.radius + 'px' : str(t.radius || '4px')) + '}';
    var css = vars + '*{box-sizing:border-box}body{margin:0;background:' + bg + ';color:var(--ink);font:16px/1.5 var(--font-body)}'
      + 'main{max-width:' + width + 'px;margin:0 auto}section{padding:32px 20px}h1,h2,h3,h4,h5,h6{font-family:var(--font-heading);line-height:1.2;margin:0 0 12px}h1{font-size:40px}h2{font-size:28px}h3{font-size:20px}p{margin:0 0 12px}img{max-width:100%;height:auto;display:block}'
      + '.ph{display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--ink) 10%,var(--paper));color:color-mix(in srgb,var(--ink) 70%,var(--paper));font-size:14px;text-align:center}'
      + '.btn{display:inline-block;background:var(--brand);color:#fff;text-decoration:none;font-weight:600;padding:12px 24px;border-radius:var(--radius)}'
      + '.cols{display:flex;flex-wrap:wrap;gap:20px}.col{flex:1 1 220px;min-width:0}hr{border:0;border-top:1px solid color-mix(in srgb,var(--ink) 25%,transparent);margin:16px 0}'
      + '.offer{padding:16px 20px;background:color-mix(in srgb,var(--brand) 12%,var(--paper));border-radius:var(--radius)}.code{font-family:ui-monospace,monospace;font-weight:700}.price{color:color-mix(in srgb,var(--ink) 70%,var(--paper))}'
      + '.mc-v{display:none}.mc-v-desktop{display:revert}'
      + '@media (prefers-color-scheme:dark){:root{--ink:' + (c.inkDark || c.paper || '#e9ece6') + ';--paper:' + (c.paperDark || '#101713') + '}body{background:' + (set.background ? bg : (c.paperDark || '#101713')) + '}}'
      + (inapp ? 'main{max-width:' + width + 'px;border-radius:12px}section{padding:20px 16px}h1{font-size:24px}' : '')
      + '@media (max-width:' + BP.tablet + 'px){.mc-v-desktop{display:none}.mc-v-tablet{display:revert}h1{font-size:34px}' + media.tablet.join('') + '}'
      + '@media (max-width:' + BP.phone + 'px){.mc-v-tablet{display:none}.mc-v-phone{display:revert}h1{font-size:28px}.cols:not(.nostack){flex-direction:column}section{padding:24px 16px}' + media.phone.join('') + '}';
    var userCss = doc.code && typeof doc.code.css === 'string' ? doc.code.css : '', userJs = doc.code && typeof doc.code.js === 'string' ? doc.code.js : '';
    var title = esc(str(set.title || doc.name || 'Page'));
    return '<!doctype html><html lang="' + esc(set.lang || 'en') + '"><head><meta charset="utf-8">' + (onsite ? onsite.meta : '') + '<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>' + title + '</title>'
      + '<style>' + css + base.join('') + (onsite ? onsite.css : '') + '</style>' + (userCss ? '<style data-custom>' + userCss.replace(/<\/style/gi, '<\\/style') + '</style>' : '') + '</head><body><main' + (onsite ? onsite.attrs : '') + '>' + (onsite ? onsite.close : '') + body + (onsite ? onsite.after : '') + '</main>'
      + (userJs && !(opts && opts.noScript) ? '<script>' + userJs.replace(/<\/script/gi, '<\\/script') + '</script>' : '') + '</body></html>';
  }

  /* ======================= whole-design code mode ======================= */
  // A design in full code mode carries its own markup: doc.code = { html, css, js, full: true }.
  function fullCode(doc) { return !!(doc && isObj(doc.code) && doc.code.full === true && typeof doc.code.html === 'string'); }
  R.isFullCode = fullCode;
  function fromCode(doc, device, opts) {
    var c = doc.code, set = doc.settings || {}, html = str(c.html), css = str(c.css), js = str(c.js), email = doc.kind === 'email';
    var hasDoc = /<html[\s>]/i.test(html);
    if (email) {
      var src = hasDoc ? html : '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>' + esc(set.title || doc.name || 'Message') + '</title></head><body>' + html + '</body></html>';
      return R.inline(R.stripActive(src), css);
    }
    if (hasDoc) {
      var out = html;
      if (css) out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, function () { return '<style data-custom>' + css + '</style></head>'; }) : '<style data-custom>' + css + '</style>' + out;
      if (js && !(opts && opts.noScript)) out = /<\/body>/i.test(out) ? out.replace(/<\/body>/i, function () { return '<script>' + js.replace(/<\/script/gi, '<\\/script') + '</script></body>'; }) : out + '<script>' + js + '</script>';
      return out;
    }
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + esc(set.title || doc.name || 'Page') + '</title>'
      + (css ? '<style>' + css.replace(/<\/style/gi, '<\\/style') + '</style>' : '') + '</head><body>' + html + (js && !(opts && opts.noScript) ? '<script>' + js.replace(/<\/script/gi, '<\\/script') + '</script>' : '') + '</body></html>';
  }

  /* ======================= public API ======================= */
  // render(doc, device = 'desktop', opts = {}) -> HTML string.
  // opts: dark (force the dark colours), world / resolveBlock (headless blocks), assetUrl(src) -> url, noScript (leave user JS out).
  R.render = function (doc, device, opts) {
    opts = opts || {}; device = normDevice(device);
    if (!isObj(doc)) return '';
    if (fullCode(doc)) return fromCode(doc, device, opts);
    return doc.kind === 'email' ? emailRender(doc, device, opts) : webRender(doc, device, opts);
  };
  // The plain-text part of an email (and a readable text of any design): one block per node, links written out.
  R.plainText = function (doc, device, opts) {
    opts = opts || {}; device = normDevice(device);
    if (!isObj(doc)) return '';
    if (fullCode(doc)) {
      var r = R.parse(R.stripActive(str(doc.code.html)));
      R.walk(r, function (e) { if (e.tag === 'a') { var h = safeHref(R.getAttr(e, 'href')); if (h && h !== '#') e.children.push({ t: 'text', v: ' (' + h + ')', parent: e }); } if (/^(p|div|tr|h[1-6]|li|br)$/.test(e.tag)) e.children.push({ t: 'text', v: '\n', parent: e }); });
      return R.textOf(r).replace(/&nbsp;/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
    }
    var lines = [];
    var pre = str(doc.settings && doc.settings.preheader);
    (function walk(node) {
      var e = eff(node, device); if (e.hidden) return;
      var p = e.props, t = node.type, link;
      if (t === 'heading') lines.push(plainOf(doc, p));
      else if (t === 'text') lines.push(plainOf(doc, p));
      else if (t === 'button') { link = safeHref(p.href); lines.push(plainOf(doc, { text: p.label !== undefined ? p.label : p.text }) + (link ? ': ' + link : '')); }
      else if (t === 'image') { if (p.alt) lines.push('[' + str(p.alt) + ']'); }
      else if (t === 'divider') lines.push('----------');
      else if (t === 'product') { var pd = productOf(p, opts); link = safeHref(p.href); lines.push(pd.name + (pd.price !== undefined && pd.price !== '' ? ' - ' + money(pd.price) : '') + (link ? '\n' + link : '')); }
      else if (t === 'offer') lines.push(str(p.text) + (p.code ? '\nUse code ' + p.code : '') + (p.ends ? '\n' + p.ends : ''));
      else if (t === 'html') lines.push(R.textOf(R.parse(R.stripActive(str(p.html)))).replace(/\s+/g, ' ').trim());
      else if (t === 'block') { var bt = blockText(doc, p.blockId, opts); if (bt) lines.push(bt); }
      kids(node).forEach(walk);
    })(doc.root || { children: [] });
    return (pre ? '' : '') + lines.filter(function (x) { return x !== ''; }).join('\n\n') + '\n';
  };
  // parts(doc, device, opts) -> { html, text, css, js }: what the code editor starts from when switching from visual to code.
  // html is the body content without the page shell; css the generated stylesheet; js the user script.
  R.parts = function (doc, device, opts) {
    opts = assign({}, opts); device = normDevice(device);
    if (fullCode(doc)) return { html: str(doc.code.html), css: str(doc.code.css), js: str(doc.code.js), text: R.plainText(doc, device, opts) };
    var full = R.render(assign({}, doc, { code: assign({}, doc.code, { js: '' }) }), device, assign({}, opts, { noScript: true }));
    var root = R.parse(full), body = null, css = [];
    R.walk(root, function (e) { if (e.tag === 'body' && !body) body = e; if (e.tag === 'style' && R.getAttr(e, 'data-custom') === undefined) css.push(R.rawText(e)); });
    var html = body ? body.children.map(R.serialize).join('') : full;
    return { html: html, css: doc.kind === 'email' ? css.join('\n') : css.join('\n'), js: str(doc.code && doc.code.js), text: R.plainText(doc, device, opts) };
  };
  // customFor(doc, opts) -> { html, css, js }: what a published page carries to the server (snapshot.custom in landing/publish). The
  // server serves it inside a CSP sandbox (opaque origin), whatever it contains.
  R.customFor = function (doc, opts) {
    var p = R.parts(doc, 'desktop', opts), full = R.render(doc, 'desktop', assign({}, opts, { noScript: true })), css = [];
    R.walk(R.parse(full), function (e) { if (e.tag === 'style') css.push(R.rawText(e)); });
    return { html: p.html, css: fullCode(doc) ? str(doc.code.css) : css.join('\n'), js: p.js };
  };
  // The size in bytes of the rendered email (Gmail clips messages over about 102 KB).
  R.bytes = function (s) { var n = 0; s = str(s); for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); n += c < 0x80 ? 1 : (c < 0x800 ? 2 : (c >= 0xd800 && c <= 0xdbff ? (i++, 4) : 3)); } return n; };
})();
