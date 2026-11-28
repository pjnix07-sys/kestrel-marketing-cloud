/* Marketing Cloud - content studio code mode (Phase 5b, lane S2): MC.studio.code and the <CodeMode> editor.
   Pure parts (load in Node, tools/studio-render-test.js):
   - highlight(lang, text) -> HTML string of <span class="tk-..."> tokens for 'html', 'css' and 'js' (everything escaped).
   - format(lang, text) -> a simple pretty-print. findAll(text, query, caseSensitive) -> start offsets.
   - fromDoc(doc, device) -> { html, css, js, generatedCss, text }: the code the visual design turns into.
   - apply(doc, edited, device) -> { doc, notes, custom }: turns edited code back into a design WITHOUT losing anything. If the HTML is
     unchanged, only the custom CSS / JS is stored. Top-level parts whose HTML was edited become 'html' nodes marked
     props.custom = true (shown as one block in the visual editor, with a note); unchanged parts stay normal blocks. When the markup
     cannot be matched to the design at all, the whole design goes into full code mode (doc.code.full = true) and toVisual() later
     wraps it in a single marked custom block. Nothing is dropped silently, and `notes` says what happened in plain words.
   - toVisual(doc) -> { doc, notes }: leave full code mode, keeping the code as a marked custom block.
   - importHtml(doc, text, device) -> { doc, notes }: Import HTML (paste or file) into a design in full code mode.
   Code design shape: doc.code = { html, css, js, full }. css and js are additive (applied after the generated styles); js is for
   page, web and in-app only (email clients remove scripts, so email JS is dropped with a note). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  var C = S.code = S.code || {};
  function R() { return S.render; }
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function esc(s) { return str(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function sp(cls, s) { return s === '' ? '' : '<span class="tk-' + cls + '">' + esc(s) + '</span>'; }
  function kids(n) { return Array.isArray(n && n.children) ? n.children : []; }
  function assign(a) { for (var i = 1; i < arguments.length; i++) { var o = arguments[i]; if (o) for (var k in o) a[k] = o[k]; } return a; }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }

  /* ======================= syntax highlighting ======================= */
  var JS_KW = /^(?:var|let|const|function|return|if|else|for|while|do|switch|case|break|continue|new|this|typeof|instanceof|in|of|try|catch|finally|throw|class|extends|super|import|export|from|default|async|await|yield|null|undefined|true|false|void|delete)$/;
  function hlCss(s, inBlockStart) {
    var out = '', i = 0, n = s.length, stack = [inBlockStart ? 'decl' : 'sel'], m;
    function mode() { return stack[stack.length - 1]; }
    while (i < n) {
      var c = s[i], rest = s.slice(i);
      if (c === '/' && s[i + 1] === '*') { var e = s.indexOf('*/', i + 2); e = e < 0 ? n : e + 2; out += sp('com', s.slice(i, e)); i = e; continue; }
      if (c === '"' || c === "'") { var j = i + 1; while (j < n && s[j] !== c) { if (s[j] === '\\') j++; j++; } out += sp('str', s.slice(i, j + 1)); i = j + 1; continue; }
      if (c === '{') { var pre = out; stack.push(/@(media|supports|document|layer)/i.test(lastPrelude) ? 'sel' : (/@(font-face|page|keyframes)/i.test(lastPrelude) ? 'decl' : 'decl')); lastPrelude = ''; out += sp('punc', c); i++; continue; }
      if (c === '}') { if (stack.length > 1) stack.pop(); lastPrelude = ''; out += sp('punc', c); i++; continue; }
      if (mode() === 'sel') {
        if ((m = /^@[\w-]+/.exec(rest))) { out += sp('kw', m[0]); lastPrelude += m[0]; i += m[0].length; continue; }
        if ((m = /^[^{};\/"']+/.exec(rest))) { lastPrelude += m[0]; out += /^\s*@/.test(lastPrelude) && /^@/.test(lastPrelude.trim()) ? highlightPrelude(m[0]) : sp('sel', m[0]); i += m[0].length; continue; }
        out += esc(c); i++; continue;
      }
      // declarations: prop : value ;
      if ((m = /^\s*[\w-]+(?=\s*:)/.exec(rest))) { var lead = /^\s*/.exec(m[0])[0]; out += esc(lead) + sp('prop', m[0].slice(lead.length)); i += m[0].length; continue; }
      if (c === ':' || c === ';') { out += sp('punc', c); i++; continue; }
      if ((m = /^#[0-9a-fA-F]{3,8}\b/.exec(rest))) { out += sp('num', m[0]); i += m[0].length; continue; }
      if ((m = /^-?\d*\.?\d+(?:px|em|rem|%|vh|vw|pt|s|ms|deg|fr)?/.exec(rest))) { out += sp('num', m[0]); i += m[0].length; continue; }
      if ((m = /^!important/i.exec(rest))) { out += sp('kw', m[0]); i += m[0].length; continue; }
      if ((m = /^[\w-]+(?=\()/.exec(rest))) { out += sp('fn', m[0]); i += m[0].length; continue; }
      if ((m = /^[\w-]+/.exec(rest))) { out += esc(m[0]); i += m[0].length; continue; }
      out += esc(c); i++;
    }
    return out;
  }
  var lastPrelude = '';
  function highlightPrelude(t) { return sp('sel', t); }
  function hlJs(s) {
    var out = '', i = 0, n = s.length, m;
    while (i < n) {
      var c = s[i], rest = s.slice(i, i + 200);
      if (c === '/' && s[i + 1] === '/') { var e = s.indexOf('\n', i); e = e < 0 ? n : e; out += sp('com', s.slice(i, e)); i = e; continue; }
      if (c === '/' && s[i + 1] === '*') { var e2 = s.indexOf('*/', i + 2); e2 = e2 < 0 ? n : e2 + 2; out += sp('com', s.slice(i, e2)); i = e2; continue; }
      if (c === '"' || c === "'" || c === '`') { var j = i + 1; while (j < n && s[j] !== c) { if (s[j] === '\\') j++; j++; } out += sp('str', s.slice(i, j + 1)); i = j + 1; continue; }
      if ((m = /^\d[\d_.]*(?:e[+-]?\d+)?\b|^0x[0-9a-f]+/i.exec(rest))) { out += sp('num', m[0]); i += m[0].length; continue; }
      if ((m = /^[A-Za-z_$][\w$]*/.exec(rest))) {
        var nxt = s[i + m[0].length];
        out += JS_KW.test(m[0]) ? sp('kw', m[0]) : (nxt === '(' ? sp('fn', m[0]) : esc(m[0])); i += m[0].length; continue;
      }
      out += esc(c); i++;
    }
    return out;
  }
  function hlHtml(s) {
    var out = '', i = 0, n = s.length, m;
    while (i < n) {
      if (s.substr(i, 4) === '<!--') { var e = s.indexOf('-->', i + 4); e = e < 0 ? n : e + 3; out += sp('com', s.slice(i, e)); i = e; continue; }
      if (s.substr(i, 2) === '<!' || s.substr(i, 2) === '<?') { var d = s.indexOf('>', i); d = d < 0 ? n : d + 1; out += sp('dtd', s.slice(i, d)); i = d; continue; }
      if ((m = /^<\/?[A-Za-z][\w:-]*/.exec(s.slice(i, i + 60)))) {
        var tag = m[0], name = tag.replace(/^<\/?/, '').toLowerCase(); out += sp('punc', tag.slice(0, tag.length - name.length)) + sp('tag', tag.slice(tag.length - name.length)); i += tag.length;
        // attributes up to '>'
        for (;;) {
          var ws = /^\s+/.exec(s.slice(i, i + 200)); if (ws) { out += esc(ws[0]); i += ws[0].length; }
          if (i >= n) break;
          if (s[i] === '>') { out += sp('punc', '>'); i++; break; }
          if (s[i] === '/' && s[i + 1] === '>') { out += sp('punc', '/>'); i += 2; break; }
          var am = /^[^\s"'<>\/=]+/.exec(s.slice(i, i + 200));
          if (am) { out += sp('attr', am[0]); i += am[0].length;
            var eq = /^\s*=\s*/.exec(s.slice(i, i + 20));
            if (eq) { out += sp('punc', eq[0]); i += eq[0].length;
              var q = s[i];
              if (q === '"' || q === "'") { var qe = s.indexOf(q, i + 1); qe = qe < 0 ? n : qe + 1; out += sp('str', s.slice(i, qe)); i = qe; }
              else { var uv = /^[^\s>]+/.exec(s.slice(i, i + 400)); if (uv) { out += sp('str', uv[0]); i += uv[0].length; } }
            }
            continue; }
          out += esc(s[i]); i++;
        }
        if ((name === 'style' || name === 'script') && tag[1] !== '/') {
          var closeRe = new RegExp('</' + name + '\\s*>', 'i'), rest = s.slice(i), cm = closeRe.exec(rest), body = cm ? rest.slice(0, cm.index) : rest;
          out += name === 'style' ? hlCss(body, false) : hlJs(body); i += body.length;
        }
        continue;
      }
      var lt = s.indexOf('<', i + 1); if (lt < 0) lt = n;
      var txt = s.slice(i, lt), parts = txt.split(/(&[#\w]+;)/);
      parts.forEach(function (p) { out += /^&[#\w]+;$/.test(p) ? sp('ent', p) : esc(p); });
      i = lt;
    }
    return out;
  }
  C.highlight = function (lang, text) {
    text = str(text); lastPrelude = '';
    return lang === 'css' ? hlCss(text, false) : (lang === 'js' ? hlJs(text) : hlHtml(text));
  };

  /* ======================= format (simple pretty-printer) ======================= */
  var INLINE = { a: 1, b: 1, i: 1, u: 1, s: 1, em: 1, strong: 1, span: 1, small: 1, sup: 1, sub: 1, br: 1, img: 1, code: 1, mark: 1, font: 1, label: 1, abbr: 1, wbr: 1 };
  function formatCss(css, depth) {
    var ind = new Array(depth + 1).join('  '), out = [];
    R().parseCss(css).forEach(function (r) {
      if (r.kind === 'at') {
        if (r.body !== undefined && /^(media|supports|layer|document)$/i.test(r.name)) out.push(ind + r.prelude.replace(/\s+/g, ' ') + ' {\n' + formatCss(r.body, depth + 1) + '\n' + ind + '}');
        else if (r.body !== undefined) out.push(ind + r.prelude + ' {\n' + R().parseDecls(r.body).map(function (d) { return ind + '  ' + d[0] + ': ' + d[1] + (d[2] ? ' !important' : '') + ';'; }).join('\n') + (/@keyframes/i.test(r.prelude) ? '' : '') + '\n' + ind + '}');
        else out.push(ind + r.text);
      } else out.push(ind + r.sel.split(',').map(function (x) { return x.trim(); }).join(',\n' + ind) + ' {\n' + r.decls.map(function (d) { return ind + '  ' + d[0] + ': ' + d[1] + (d[2] ? ' !important' : '') + ';'; }).join('\n') + '\n' + ind + '}');
    });
    return out.join('\n');
  }
  function formatJs(js) {
    var out = '', depth = 0, i = 0, n = js.length, paren = 0, line = '';
    function flush() { var t = line.trim(); if (t) out += new Array(Math.max(0, depth) + 1).join('  ') + t + '\n'; line = ''; }
    while (i < n) {
      var c = js[i];
      if (c === '/' && js[i + 1] === '/') { var e = js.indexOf('\n', i); e = e < 0 ? n : e; line += js.slice(i, e); i = e; continue; }
      if (c === '/' && js[i + 1] === '*') { var e2 = js.indexOf('*/', i + 2); e2 = e2 < 0 ? n : e2 + 2; line += js.slice(i, e2); i = e2; continue; }
      if (c === '"' || c === "'" || c === '`') { var j = i + 1; while (j < n && js[j] !== c) { if (js[j] === '\\') j++; j++; } line += js.slice(i, j + 1); i = j + 1; continue; }
      if (c === '(' || c === '[') { paren++; line += c; i++; continue; }
      if (c === ')' || c === ']') { paren = Math.max(0, paren - 1); line += c; i++; continue; }
      if (c === '{') { line = line.replace(/\s*$/, ' ') + '{'; flush(); depth++; i++; continue; }
      if (c === '}') { flush(); depth--; line = '}'; i++; while (/[ \t]/.test(js[i] || '')) i++;
        if (/^(else|catch|finally|while)\b/.test(js.slice(i, i + 8))) { line += ' '; continue; }
        if (js[i] === ')' || js[i] === ',' || js[i] === ';') { continue; }
        flush(); continue; }
      if (c === ';' && paren === 0) { line += ';'; flush(); i++; continue; }
      if (c === '\n') { if (!line.trim()) { i++; continue; } if (paren === 0 && /[;{}]\s*$/.test(line)) { flush(); } else line += ' '; i++; continue; }
      line += c; i++;
    }
    flush();
    return out.replace(/\n+$/, '\n');
  }
  function formatHtml(src) {
    var root = R().parse(src), out = [];
    function line(d, t) { out.push(new Array(d + 1).join('  ') + t); }
    function open(el) { return '<' + el.tag + el.attrs.map(function (a) { return a[1] === null ? ' ' + a[0] : ' ' + a[0] + '="' + str(a[1]).replace(/"/g, '&quot;') + '"'; }).join('') + '>'; }
    function isInline(c) { return c.t === 'text' || (c.t === 'el' && INLINE[c.tag] && c.children.every(isInline)); }
    function ser(c) { return R().serialize(c); }
    function node(c, d) {
      if (c.t === 'comment') { line(d, '<!--' + c.v + '-->'); return; }
      if (c.t === 'doctype') { line(d, c.v); return; }
      if (c.t === 'text') { var t = c.v.replace(/\s+/g, ' ').trim(); if (t) line(d, t); return; }
      if (R().VOID[c.tag]) { line(d, open(c)); return; }
      if (c.tag === 'pre' || c.tag === 'textarea') { line(d, ser(c)); return; }
      if (c.tag === 'style' || c.tag === 'script') {
        var body = c.children[0] ? c.children[0].v : '';
        if (!body.trim()) { line(d, open(c) + '</' + c.tag + '>'); return; }
        line(d, open(c));
        var f = c.tag === 'style' ? formatCss(body, 0) : (/^\s*$/.test(body) ? '' : (/type=["']?(module|text\/javascript|)/i.test(open(c)) || !/type=/.test(open(c)) ? formatJs(body).trimEnd() : body.trim()));
        f.split('\n').forEach(function (l) { if (l.trim() !== '' || true) out.push(new Array(d + 2).join('  ') + l); });
        line(d, '</' + c.tag + '>'); return;
      }
      var ch = c.children;
      if (!ch.length) { line(d, open(c) + '</' + c.tag + '>'); return; }
      if (ch.every(isInline)) { line(d, open(c) + ch.map(ser).join('').replace(/\s+/g, ' ').trim() + '</' + c.tag + '>'); return; }
      line(d, open(c));
      var run = [];
      function flushRun() { var t = run.map(ser).join('').replace(/\s+/g, ' ').trim(); if (t) line(d + 1, t); run = []; }
      ch.forEach(function (k) { if (isInline(k)) run.push(k); else { flushRun(); node(k, d + 1); } });
      flushRun();
      line(d, '</' + c.tag + '>');
    }
    root.children.forEach(function (k) { node(k, 0); });
    return out.join('\n') + '\n';
  }
  C.format = function (lang, text) {
    text = str(text);
    try { return lang === 'css' ? formatCss(text, 0) + '\n' : (lang === 'js' ? formatJs(text) : formatHtml(text)); } catch (e) { return text; }
  };

  C.findAll = function (text, query, caseSensitive) {
    text = str(text); query = str(query);
    if (!query) return [];
    var t = caseSensitive ? text : text.toLowerCase(), q = caseSensitive ? query : query.toLowerCase(), out = [], i = 0;
    while ((i = t.indexOf(q, i)) >= 0) { out.push(i); i += Math.max(1, q.length); }
    return out;
  };

  /* ======================= visual <-> code ======================= */
  C.isFull = function (doc) { return !!(doc && isObj(doc.code) && doc.code.full === true); };
  C.hasCustom = function (doc) {
    var found = false;
    (function go(n) { if (!n) return; if (n.type === 'html') found = true; kids(n).forEach(go); })(doc && doc.root);
    return found || C.isFull(doc) || !!(doc && doc.code && (str(doc.code.css).trim() || str(doc.code.js).trim()));
  };
  C.fromDoc = function (doc, device) {
    var p = R().parts(doc, device || 'desktop');
    return { html: p.html, css: str(doc.code && doc.code.css), js: str(doc.code && doc.code.js), generatedCss: p.css, text: p.text };
  };
  function norm(s) { return str(s).replace(/\s*(<[^>]*>)\s*/g, '$1').replace(/\s+/g, ' ').trim(); }
  function sid(id) { return str(id).replace(/[^\w-]/g, '_'); }
  function unitsOf(html, kind) {
    var root = R().parse(html), box = null, units = [];
    R().walk(root, function (e) {
      if (box) return;
      if (kind === 'email') { if (e.tag === 'table' && /\bmc-wrap\b/.test(str(R().getAttr(e, 'class')))) box = e; }
      else if (e.tag === 'main') box = e;
    });
    if (!box) return null;
    (function collect(parent) {
      parent.children.forEach(function (c) {
        if (c.t !== 'el') return;
        if (kind === 'email' && (c.tag === 'tbody' || c.tag === 'thead')) { collect(c); return; }
        if (c.tag === 'script') return;
        var m = null;
        (function find(x, depth) { if (m || depth > 3) return; var cl = str(R().getAttr(x, 'class')).split(/\s+/); cl.forEach(function (k) { if (!m && /^n-/.test(k)) m = k.slice(2); }); if (!m) x.children.forEach(function (y) { if (y.t === 'el') find(y, depth + 1); }); })(c, 0);
        units.push({ sid: m, el: c, html: R().serialize(c) });
      });
    })(box);
    return units;
  }
  function customNode(kind, html, id) {
    var h = kind === 'email' ? '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">' + html + '</table>' : html;
    return { id: id, type: 'html', props: { html: h, custom: true, note: 'Edited by hand in code. The visual editor shows this part as one block.' }, style: {}, overrides: {} };
  }
  // apply(doc, { html, css, js }, device) -> { doc, notes, custom, mode }  mode: 'same' | 'parts' | 'full'
  C.apply = function (doc, edited, device) {
    var Rn = R(), notes = [], css = str(edited.css), js = str(edited.js), email = doc.kind === 'email';
    if (email && js.trim()) { notes.push('Email apps remove JavaScript, so the script is not used when this email is sent.'); }
    var base = assign({}, doc.code);
    if (C.isFull(doc)) {
      var d0 = assign({}, doc, { code: assign({}, base, { html: str(edited.html), css: css, js: js, full: true }) });
      return { doc: d0, notes: notes, custom: 1, mode: 'full' };
    }
    var gen = Rn.parts(doc, device || 'desktop').html;
    var nextCode = assign({}, base, { css: css, js: js, html: '', full: false });
    if (norm(gen) === norm(edited.html)) return { doc: assign({}, doc, { code: nextCode }), notes: notes, custom: 0, mode: 'same' };
    var gu = unitsOf(gen, doc.kind), eu = unitsOf(str(edited.html), doc.kind), rootNode = doc.root || { id: 'root', type: 'section', children: [] };
    if (!gu || !eu || !eu.length) {
      notes.push('The markup was changed in a way the visual editor cannot follow, so the whole design is now code. Switch back to visual and it is kept as one custom code block; nothing is lost.');
      return { doc: assign({}, doc, { code: assign({}, base, { html: str(edited.html), css: css, js: js, full: true }) }), notes: notes, custom: 1, mode: 'full' };
    }
    var byId = {}; kids(rootNode).forEach(function (n) { byId[sid(n.id)] = n; });
    var genBy = {}; gu.forEach(function (u) { if (u.sid) genBy[u.sid] = u; });
    var next = [], custom = 0;
    eu.forEach(function (u) {
      var g = u.sid && genBy[u.sid];
      if (g && byId[u.sid] && norm(g.html) === norm(u.html)) { next.push(byId[u.sid]); return; }
      custom++;
      var id = (g && byId[u.sid] && byId[u.sid].type === 'html') ? byId[u.sid].id : 'html-' + Rn.hash(u.html);
      next.push(customNode(doc.kind, u.html, id));
    });
    var removed = gu.filter(function (g) { return g.sid && !eu.some(function (u) { return u.sid === g.sid; }); }).length;
    if (custom) notes.push(plural(custom, 'part') + ' edited by hand ' + (custom === 1 ? 'is' : 'are') + ' kept as custom code ' + (custom === 1 ? 'block' : 'blocks') + '. The visual editor shows each as one block; the rest of the design stays editable.');
    if (removed) notes.push(plural(removed, 'block') + ' removed in code ' + (removed === 1 ? 'is' : 'are') + ' gone from the design. Undo restores ' + (removed === 1 ? 'it' : 'them') + '.');
    var nd = assign({}, doc, { root: assign({}, rootNode, { children: next }), code: nextCode });
    return { doc: nd, notes: notes, custom: custom, mode: 'parts' };
  };
  // Leave full code mode: the code becomes one marked custom block (so it stays visible and nothing is lost).
  C.toVisual = function (doc) {
    if (!C.isFull(doc)) return { doc: doc, notes: [] };
    var Rn = R(), id = 'html-' + Rn.hash(doc.code.html), rootNode = doc.root || { id: 'root', type: 'section', children: [] };
    var node = { id: id, type: 'html', props: { html: str(doc.code.html), custom: true, note: 'Code you wrote or imported. The visual editor keeps it as one block; you can still add blocks around it.' }, style: {}, overrides: {} };
    var section = { id: 'sec-' + id, type: 'section', props: {}, style: { padding: 0 }, overrides: {}, children: [node] };
    var nd = assign({}, doc, { root: assign({}, rootNode, { children: [section] }), code: assign({}, doc.code, { html: '', full: false }) });
    return { doc: nd, notes: ['Your code is kept as one custom code block. Nothing was dropped.'] };
  };
  C.importHtml = function (doc, text, device) {
    var Rn = R(), notes = [], src = str(text).trim();
    if (!src) return { doc: doc, notes: ['There was nothing to import.'] };
    var email = doc.kind === 'email', root = Rn.parse(src), css = [], js = [], title = '', hasShell = /<html[\s>]|<body[\s>]/i.test(src), html = src;
    if (!email) {
      var drop = [];
      Rn.walk(root, function (e) {
        if (e.tag === 'title' && !title) title = Rn.textOf(e).trim();
        if (e.tag === 'style') { css.push(e.children[0] ? e.children[0].v.trim() : ''); drop.push(e); }
        if (e.tag === 'script' && Rn.getAttr(e, 'src') === undefined) { js.push(e.children[0] ? e.children[0].v.trim() : ''); drop.push(e); }
      });
      drop.forEach(function (e) { var ch = e.parent.children, k = ch.indexOf(e); if (k >= 0) ch.splice(k, 1); });
      var body = null; Rn.walk(root, function (e) { if (e.tag === 'body' && !body) body = e; });
      html = body ? body.children.map(Rn.serialize).join('').trim() : Rn.serialize(root).trim();
      if (hasShell && !body) html = Rn.serialize(root);
    } else {
      if (/<script/i.test(src)) notes.push('Scripts in the imported email were left in the code, but email apps remove them (the lint says so).');
    }
    var t2 = assign({}, doc.settings); if (title && !t2.title) t2.title = title;
    var nd = assign({}, doc, { settings: t2, code: { html: html, css: css.filter(Boolean).join('\n\n'), js: js.filter(Boolean).join('\n\n'), full: true } });
    notes.push('Imported ' + Rn.bytes(src) + ' bytes of HTML. The design is now in code mode; use “Back to visual” to keep it as a custom block you can build around.');
    if (!email && (js.length)) notes.push('The imported script runs only inside the sandbox.');
    return { doc: nd, notes: notes };
  };

  /* ======================= the editor (React) ======================= */
  if (!MC.html || !window.React) return;
  var React = window.React, h = MC.html;
  function useState(x) { return React.useState(x); }
  var LANG_LABEL = { html: 'HTML', css: 'CSS', js: 'JavaScript' };

  function Editor(p) {   // a textarea over a highlighted <pre>, with line numbers
    var ta = React.useRef(null), pre = React.useRef(null), gut = React.useRef(null);
    var lines = Math.max(1, p.value.split('\n').length), nums = [];
    for (var i = 1; i <= lines; i++) nums.push(i);
    function sync() { var t = ta.current; if (!t) return; if (pre.current) { pre.current.scrollTop = t.scrollTop; pre.current.scrollLeft = t.scrollLeft; } if (gut.current) gut.current.scrollTop = t.scrollTop; }
    React.useEffect(function () { if (p.focusTick && ta.current) { ta.current.focus(); if (p.selection) { ta.current.setSelectionRange(p.selection[0], p.selection[1]); var lineNo = p.value.slice(0, p.selection[0]).split('\n').length - 1; ta.current.scrollTop = Math.max(0, lineNo * 20 - 80); sync(); } } }, [p.focusTick]);
    function onKey(e) {
      var t = e.target, v = t.value, a = t.selectionStart, b = t.selectionEnd;
      if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); p.onChange(v.slice(0, a) + '  ' + v.slice(b)); window.setTimeout(function () { t.setSelectionRange(a + 2, a + 2); }, 0); }
      else if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) { e.preventDefault(); if (p.onFind) p.onFind(); }
    }
    return h`<div className="cm-ed" data-lang=${p.lang}>
      <pre className="cm-gut" ref=${gut} aria-hidden="true">${nums.join('\n')}</pre>
      <div className="cm-stack">
        <pre className="cm-hl" ref=${pre} aria-hidden="true" dangerouslySetInnerHTML=${{ __html: C.highlight(p.lang, p.value) + '\n' }}></pre>
        <textarea className="cm-ta" ref=${ta} id=${p.id} value=${p.value} spellCheck="false" wrap="off" autoCapitalize="off" autoCorrect="off" aria-label=${LANG_LABEL[p.lang] + ' code'}
          onChange=${function (e) { p.onChange(e.target.value); }} onScroll=${sync} onKeyDown=${onKey}></textarea>
      </div></div>`;
  }

  // <CodeMode doc device world onApply(doc, notes) onClose>. Edits are a working copy: the preview and the lint follow it as you
  // type; "Use this code" writes it to the design (through onApply, which the studio logs and can undo).
  function CodeMode(p) {
    function apply(d, n) { var f = p.onApply || p.onChange; if (f) { f(d, n); return true; } return false; }
    var doc = p.doc, email = doc.kind === 'email', device = p.device || 'desktop';
    var seed = React.useMemo(function () { var x = C.fromDoc(doc, device); x.html = C.format('html', x.html).replace(/\n$/, ''); return x; }, [doc]);
    var st = useState({ html: seed.html, css: seed.css, js: seed.js }), t = st[0], setT = st[1];
    var tb = useState('html'), tab = tb[0], setTab = tb[1];
    var dd = useState(false), dirty = dd[0], setDirty = dd[1];
    var fd = useState({ open: false, q: '', r: '', i: 0, tick: 0 }), find = fd[0], setFind = fd[1];
    var im = useState({ open: false, text: '' }), imp = im[0], setImp = im[1];
    var nt = useState([]), notes = nt[0], setNotes = nt[1];
    var pv = useState(device === 'phone' ? 'phone' : 'desktop'), pdev = pv[0], setPdev = pv[1];
    var sg = useState(false), showGen = sg[0], setShowGen = sg[1];
    React.useEffect(function () { if (!dirty) setT({ html: seed.html, css: seed.css, js: seed.js }); }, [seed]);
    var langs = email ? ['html', 'css'] : ['html', 'css', 'js'];
    var lang = langs.indexOf(tab) >= 0 ? tab : 'html';
    var cand = React.useMemo(function () { try { return C.apply(doc, t, pdev); } catch (e) { return { doc: doc, notes: ['The code could not be read: ' + e.message], mode: 'same', custom: 0 }; } }, [doc, t, pdev]);
    var rendered = React.useMemo(function () { return S.render.render(cand.doc, pdev, { world: p.world }); }, [cand, pdev]);
    var rs = React.useState(rendered), shown = rs[0], setShown = rs[1];   // the frame is replaced only after typing pauses
    React.useEffect(function () { var id = window.setTimeout(function () { setShown(rendered); }, 250); return function () { window.clearTimeout(id); }; }, [rendered]);
    var lint = React.useMemo(function () { return S.lint.lint(cand.doc, { world: p.world, rendered: email ? rendered : undefined }); }, [cand, rendered]);
    var matches = C.findAll(t[lang], find.q, false);
    function set(k, v) { var n = assign({}, t); n[k] = v; setT(n); setDirty(true); }
    function goFind(dir) {
      if (!matches.length) return;
      var i = (find.i + dir + matches.length) % matches.length;
      setFind(assign({}, find, { i: i, tick: find.tick + 1 }));
    }
    function replaceAll() {
      if (!find.q) return;
      var parts = t[lang].split(find.q); set(lang, parts.join(find.r));
    }
    function use() {
      var r = C.apply(doc, t, 'desktop'); setNotes(r.notes); setDirty(false);
      if (apply(r.doc, r.notes)) return;
    }
    function backToVisual() {
      var r = C.apply(doc, t, 'desktop'), v = C.toVisual(r.doc);
      setNotes(r.notes.concat(v.notes)); setDirty(false);
      apply(v.doc, r.notes.concat(v.notes));
      if (p.onClose) p.onClose();
    }
    function doImport() {
      var r = C.importHtml(doc, imp.text, 'desktop');
      setImp({ open: false, text: '' }); setNotes(r.notes); setDirty(false);
      apply(r.doc, r.notes);
    }
    function onFile(e) {
      var f = e.target.files && e.target.files[0]; if (!f) return;
      if (f.size > 2000000) { setNotes(['That file is larger than 2 MB. Import a smaller one.']); return; }
      var rd = new FileReader(); rd.onload = function () { setImp({ open: true, text: String(rd.result || '') }); }; rd.readAsText(f);
    }
    var Btn = MC.ui.Button, sel = find.i < matches.length ? [matches[find.i], matches[find.i] + find.q.length] : null;
    var counts = lint.counts;
    var Sb = MC.ui.Sandbox, w = pdev === 'phone' ? 390 : (pdev === 'tablet' ? 768 : '100%');
    return h`<div className="cm" id="studio-code" data-mode=${cand.mode}>
      <div className="cm-bar" role="toolbar" aria-label="Code tools">
        <div className="cm-tabs" role="tablist" aria-label="Code language">${langs.map(function (l) { return h`<button key=${l} role="tab" id=${'cm-tab-' + l} aria-selected=${l === lang} className=${'cm-tab' + (l === lang ? ' is-on' : '')} onClick=${function () { setTab(l); }}>${LANG_LABEL[l]}</button>`; })}</div>
        <div className="cm-tools">
          <${Btn} size="sm" kind="ghost" id="cm-format" onClick=${function () { set(lang, C.format(lang, t[lang])); }}>Format<//>
          <${Btn} size="sm" kind="ghost" id="cm-find" onClick=${function () { setFind(assign({}, find, { open: !find.open })); }}>Find<//>
          <${Btn} size="sm" kind="ghost" id="cm-import" onClick=${function () { setImp({ open: !imp.open, text: imp.text }); }}>Import HTML<//>
          ${lang === 'css' ? h`<${Btn} size="sm" kind="ghost" id="cm-gen" onClick=${function () { setShowGen(!showGen); }}>${showGen ? 'Hide' : 'Show'} generated styles<//>` : null}
        </div>
      </div>
      ${find.open ? h`<div className="cm-find" role="search"><input id="cm-find-q" aria-label="Find" placeholder="Find" value=${find.q} onChange=${function (e) { setFind(assign({}, find, { q: e.target.value, i: 0 })); }} onKeyDown=${function (e) { if (e.key === 'Enter') { e.preventDefault(); goFind(e.shiftKey ? -1 : 1); } }} />
        <span className="cm-count" aria-live="polite">${find.q ? (matches.length ? (find.i + 1) + ' of ' + matches.length : 'No matches') : ''}</span>
        <${Btn} size="sm" kind="ghost" onClick=${function () { goFind(-1); }}>Previous<//><${Btn} size="sm" kind="ghost" id="cm-find-next" onClick=${function () { goFind(1); }}>Next<//>
        <input id="cm-find-r" aria-label="Replace with" placeholder="Replace with" value=${find.r} onChange=${function (e) { setFind(assign({}, find, { r: e.target.value })); }} /><${Btn} size="sm" kind="ghost" onClick=${replaceAll}>Replace all<//></div>` : null}
      ${imp.open ? h`<div className="cm-import"><p className="cm-hint">Paste HTML or choose a file. ${email ? 'The email becomes code you can keep editing.' : 'Styles and scripts are split into the CSS and JavaScript tabs.'} Nothing runs in the app; previews are sandboxed.</p>
        <textarea id="cm-import-text" aria-label="HTML to import" value=${imp.text} onChange=${function (e) { setImp({ open: true, text: e.target.value }); }} placeholder="<!doctype html>..."></textarea>
        <div className="cm-row"><input type="file" id="cm-import-file" accept=".html,.htm,text/html" aria-label="Choose an HTML file" onChange=${onFile} /><${Btn} size="sm" kind="primary" id="cm-import-go" disabled=${!imp.text.trim()} onClick=${doImport}>Import<//><${Btn} size="sm" kind="ghost" onClick=${function () { setImp({ open: false, text: '' }); }}>Cancel<//></div></div>` : null}
      <div className="cm-split">
        <div className="cm-left">
          ${lang === 'css' ? h`<p className="cm-hint">Your own CSS, applied after the generated styles.${email ? ' It is inlined into the email for you.' : ''}</p>` : null}
          ${lang === 'html' ? h`<p className="cm-hint">${C.isFull(doc) ? 'This design is code. ' : 'Generated from your design. '}Edit a part and it becomes a custom code block; untouched parts stay editable in the visual editor.</p>` : null}
          ${lang === 'js' ? h`<p className="cm-hint">Runs only inside the sandboxed preview and, when published, inside a sandboxed page that cannot reach your account.</p>` : null}
          <${Editor} lang=${lang} id=${'cm-' + lang} value=${t[lang]} onChange=${function (v) { set(lang, v); }} onFind=${function () { setFind(assign({}, find, { open: true })); }} focusTick=${find.tick} selection=${sel} />
          ${lang === 'css' && showGen ? h`<pre className="cm-gen" aria-label="Generated styles (read only)">${seed.generatedCss}</pre>` : null}
        </div>
        <div className="cm-right">
          <div className="cm-pv-bar"><span className="cm-label">Live preview</span>
            <div role="group" aria-label="Preview width">${['phone', 'tablet', 'desktop'].map(function (d) { return h`<button key=${d} className=${'cm-chip' + (pdev === d ? ' is-on' : '')} aria-pressed=${pdev === d} onClick=${function () { setPdev(d); }}>${d[0].toUpperCase() + d.slice(1)}</button>`; })}</div></div>
          <div className="cm-pv"><${Sb} id="cm-preview" title="Preview of your code" html=${shown} width=${w} height=${520} /></div>
          <p className="cm-sim" id="cm-sim">${email ? S.lint.SIM_NOTE : 'This preview runs your code inside a sandbox: it cannot reach your account, this app or other pages.'}</p>
        </div>
      </div>
      ${cand.notes.length || notes.length ? h`<div className="cm-notes" role="status" id="cm-notes">${(dirty ? cand.notes : notes).map(function (n, i) { return h`<p key=${i}>${n}</p>`; })}</div>` : null}
      <div className="cm-lint" id="cm-lint" aria-label="Checks">
        <p className="cm-lint-h">${counts.error + counts.warn + counts.info ? plural(counts.error, 'problem') + ', ' + plural(counts.warn, 'warning') + ', ' + plural(counts.info, 'note') : 'No problems found.'}</p>
        <ul>${lint.issues.slice(0, 12).map(function (i) { return h`<li key=${i.id} className=${'cm-issue is-' + i.severity} data-rule=${i.rule}><div><strong>${i.title}</strong><span>${i.detail}</span></div>
          ${i.fix ? h`<${Btn} size="sm" kind="secondary" onClick=${function () { var nd = S.lint.applyFix(cand.doc, i, { world: p.world }); apply(nd, []); setDirty(false); }}>${i.fix.label}<//>` : null}</li>`; })}</ul>
      </div>
      <div className="cm-foot">
        <${Btn} kind="primary" id="cm-use" onClick=${use} disabled=${!dirty}>Use this code<//>
        <${Btn} kind="ghost" id="cm-revert" onClick=${function () { setT({ html: seed.html, css: seed.css, js: seed.js }); setDirty(false); }} disabled=${!dirty}>Discard changes<//>
        ${p.onClose ? h`<${Btn} kind="ghost" id="cm-visual" onClick=${backToVisual}>Back to visual<//>` : null}
      </div></div>`;
  }
  MC.ui = MC.ui || {};
  MC.ui.CodeMode = C.CodeMode = S.CodeEditor = CodeMode;
})();
