/* Marketing Cloud - MC.studio.model: the design document of the content studio (docs/GAPS-PLAN.md F1, Phase 5b).
   Pure functions, immutable updates, no DOM. S1 (editor) and S2 (render, code mode, lint) both code against this file.

   Design = { id, kind: 'email'|'page'|'web'|'inapp', name, version, seq, tokens, settings, root, code? }
     tokens   = { colors: { brand, ink, paper, accent, muted, line }, fonts: { heading, body }, radius, spacing }
     settings = { width (email 600), background, preheader? }
     code?    = { html, css, js }   present when the design is in code mode or carries custom code
     seq      = counter for node ids ('n' + seq); root's id is always 'root'
   Node = { id, type, name?, props, style, overrides: { tablet?, phone? }, children?, hidden?, locked?, lock?, bind? }
     types: section | columns | column | text | heading | image | button | spacer | divider | product | offer | html | block
     container rules: section holds anything but 'column'; columns holds only 'column'; column holds anything but 'column'/'columns'.
   Values (written so renderers can use them directly, never token references):
     style: colour values are hex strings; padding/margin are CSS strings ('24px 32px') or a number; fontSize/borderRadius/lineHeight
            are numbers (px, px, unitless); fontWeight number; width number (px) or string ('50%'); align 'left'|'center'|'right'
            (text-align for text/heading/button, and the block's own alignment for image/button/divider); fontFamily a font stack.
     bind (editor memory only): { styleKey: 'colors.brand' | 'fonts.heading' | 'radius' } says a style value follows a brand token.
            style always holds the literal value, so renderers can ignore bind.
     props by type:
       heading { html, level 1-4 }   text { html }   (html = inline-safe: <b> <i> <u> <a href> <br>; use M.plain(html) for text)
       button { label, href }   image { imageId (MC.assets id or scene id), src? (https url), alt, href? }   spacer { height }
       divider {}   product { productId, showPrice }   offer { text, code, ends }   html { html } (custom HTML, sandboxed by the renderer)
       block { blockId } (a content block of MC.content, shown by the renderer from the library)   columns { gap, stack: 'phone'|'tablet'|'never' }
       section/column { } (their look is in style)
     name: layer name (editor).  hidden: not rendered anywhere (layers eye).  locked: editor can't select/move it.
     lock: 'brand' marks a brand-locked module; the editor needs the brand role to edit inside it.
   Devices: 'desktop' (the base), 'tablet' (overrides.tablet on top of base), 'phone' (tablet overrides, then phone overrides on top).
     An override is { style?, props?, hidden? }; a null value removes the key for that device.
   resolve(doc, device) is the effective tree for one device: overrides merged in, nodes hidden for that device dropped (pass
     {keepHidden:true} to keep them with hidden:true), overrides/bind removed. Render from resolve(), not from the raw tree. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  var M = S.model = S.model || {};
  var assign = Object.assign;

  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  M.KINDS = ['email', 'page', 'web', 'inapp', 'sms', 'push', 'social', 'ad-search', 'ad-display'];   /* P8-B: sms, push, social, ad-search, ad-display are word-first channels (js/core/channels.js); their content is design.fields */
  M.KIND_LABEL = { email: 'Email', page: 'Page', web: 'Web pop-up', inapp: 'In-app message', sms: 'Text message (SMS)', push: 'Push notification', social: 'Social post', 'ad-search': 'Search ad (Google)', 'ad-display': 'Display ad (Meta)' };
  M.isChannelKind = function (k) { return ['sms', 'push', 'social', 'ad-search', 'ad-display'].indexOf(k) >= 0; };
  M.DEVICES = ['desktop', 'tablet', 'phone'];
  M.DEVICE_LABEL = { desktop: 'Desktop', tablet: 'Tablet', phone: 'Phone' };
  M.LIMITS = { nodes: 400, depth: 8, html: 200000, text: 20000 };
  M.TYPE_IDS = ['section', 'columns', 'column', 'text', 'heading', 'image', 'button', 'spacer', 'divider', 'product', 'offer', 'html', 'block', 'form'];

  /* ---------------- brand tokens ---------------- */
  M.FONTS = [
    { id: 'serif', label: 'Georgia (serif)', stack: 'Georgia, "Times New Roman", serif' },
    { id: 'sans', label: 'Arial (sans)', stack: 'Arial, Helvetica, sans-serif' },
    { id: 'humanist', label: 'Verdana (wide sans)', stack: 'Verdana, Geneva, sans-serif' },
    { id: 'trebuchet', label: 'Trebuchet (friendly sans)', stack: '"Trebuchet MS", Helvetica, sans-serif' },
    { id: 'mono', label: 'Courier (mono)', stack: '"Courier New", Courier, monospace' }
  ];
  M.DEFAULT_TOKENS = {
    colors: { brand: '#1F5C46', ink: '#112019', paper: '#FFFFFF', accent: '#B03A0C', muted: '#53645A', line: '#B4C0B5' },
    fonts: { heading: M.FONTS[0].stack, body: M.FONTS[1].stack },
    radius: 6, spacing: 8
  };
  M.COLOR_LABEL = { brand: 'Brand', ink: 'Text', paper: 'Background', accent: 'Accent', muted: 'Muted text', line: 'Lines' };
  // tokens for a workspace: the brand book's colours and fonts when it has them, else the Fernway sample brand.
  M.brandTokens = function (world) {
    var out = clone(M.DEFAULT_TOKENS), book = null;
    try { book = MC.brand && MC.brand.get ? MC.brand.get(world) : null; } catch (e) { book = null; }
    var t = book && (book.tokens || book.design);
    if (isObj(t)) {
      if (isObj(t.colors)) Object.keys(t.colors).forEach(function (k) { if (HEX.test(str(t.colors[k]))) out.colors[k] = t.colors[k]; });
      if (isObj(t.fonts)) Object.keys(t.fonts).forEach(function (k) { if (str(t.fonts[k])) out.fonts[k] = t.fonts[k]; });
    }
    return out;
  };
  var HEX = /^#[0-9a-f]{6}$/i;
  M.isHex = function (v) { return HEX.test(str(v)); };
  M.tokenValue = function (tokens, path) {
    var p = str(path).split('.'), t = tokens || M.DEFAULT_TOKENS;
    if (p[0] === 'colors' || p[0] === 'fonts') return t[p[0]] && t[p[0]][p[1]];
    return t[p[0]];
  };
  // Is a style value one of the design's brand tokens? { on: bool, token: path|null }
  M.onBrand = function (doc, key, value) {
    var t = doc.tokens || M.DEFAULT_TOKENS, v = str(value).toLowerCase();
    if (!v) return { on: true, token: null };
    var group = key === 'fontFamily' ? 'fonts' : 'colors', hit = null;
    Object.keys(t[group] || {}).forEach(function (k) { if (str(t[group][k]).toLowerCase() === v) hit = group + '.' + k; });
    return { on: !!hit, token: hit };
  };

  /* ---------------- node types ---------------- */
  var LEAFS = ['text', 'heading', 'image', 'button', 'spacer', 'divider', 'product', 'offer', 'html', 'block', 'form'];
  M.TYPES = {
    section: { label: 'Section', container: true },
    columns: { label: 'Columns', container: true },
    column: { label: 'Column', container: true },
    text: { label: 'Text' }, heading: { label: 'Heading' }, image: { label: 'Image' }, button: { label: 'Button' },
    spacer: { label: 'Spacer' }, divider: { label: 'Divider' }, product: { label: 'Product' }, offer: { label: 'Offer' },
    html: { label: 'Custom HTML' }, block: { label: 'Library block' }, form: { label: 'Form' }
  };
  M.canContain = function (parentType, childType) {
    if (!M.TYPES[parentType] || !M.TYPES[childType] || !M.TYPES[parentType].container) return false;
    if (parentType === 'columns') return childType === 'column';
    if (childType === 'column') return parentType === 'columns';
    if (parentType === 'column') return childType !== 'columns' && childType !== 'section';
    return true;
  };
  M.isContainer = function (type) { return !!(M.TYPES[type] && M.TYPES[type].container); };

  // make(type, over, tokens) -> a node without ids (insert assigns them). over: { props, style, name, children, hidden, lock }.
  M.make = function (type, over, tokens) {
    over = over || {};
    var T = tokens || M.DEFAULT_TOKENS, c = T.colors, f = T.fonts, n = { type: type, props: {}, style: {}, overrides: {} }, bind = {};
    function sty(o, b) { assign(n.style, o); if (b) assign(bind, b); }
    if (type === 'section') sty({ padding: '24px 32px', background: c.paper }, { background: 'colors.paper' });
    else if (type === 'columns') { n.props = { gap: 16, stack: 'phone' }; n.style = { padding: '0' }; }
    else if (type === 'column') sty({ width: '50%' });
    else if (type === 'heading') { n.props = { html: 'A clear headline', level: 2 }; sty({ fontSize: 28, fontWeight: 700, lineHeight: 1.2, align: 'left', color: c.ink, fontFamily: f.heading, padding: '0 0 12px' }, { color: 'colors.ink', fontFamily: 'fonts.heading' }); }
    else if (type === 'text') { n.props = { html: 'Write what people need to know, in plain words.' }; sty({ fontSize: 16, fontWeight: 400, lineHeight: 1.5, align: 'left', color: c.ink, fontFamily: f.body, padding: '0 0 12px' }, { color: 'colors.ink', fontFamily: 'fonts.body' }); }
    else if (type === 'button') { n.props = { label: 'Shop now', href: '{link}' }; sty({ background: c.brand, color: '#FFFFFF', fontSize: 16, fontWeight: 700, align: 'left', borderRadius: T.radius, padding: '12px 24px', fontFamily: f.body }, { background: 'colors.brand', borderRadius: 'radius', fontFamily: 'fonts.body' }); }
    else if (type === 'image') { n.props = { imageId: 'scene-trail', alt: 'A hiker on a ridge at sunrise' }; sty({ width: '100%', align: 'center', borderRadius: 0 }); }
    else if (type === 'spacer') n.props = { height: 24 };
    else if (type === 'divider') sty({ color: c.line, padding: '8px 0' }, { color: 'colors.line' });
    else if (type === 'product') { n.props = { productId: '', showPrice: true }; sty({ padding: '8px 0', color: c.ink, fontFamily: f.body }, { color: 'colors.ink', fontFamily: 'fonts.body' }); }
    else if (type === 'offer') { n.props = { text: 'Write the offer in one sentence.', code: '', ends: '' }; sty({ background: c.brand, color: '#FFFFFF', align: 'center', fontSize: 20, fontWeight: 700, padding: '16px 24px', borderRadius: T.radius, fontFamily: f.heading }, { background: 'colors.brand', borderRadius: 'radius', fontFamily: 'fonts.heading' }); }
    else if (type === 'html') n.props = { html: '<p>Custom HTML</p>' };
    else if (type === 'block') n.props = { blockId: '' };
    else if (type === 'form') { n.props = { formId: '' }; sty({ padding: '8px 0' }); }   /* lane D: a form from Forms, drawn with its real fields */
    if (M.isContainer(type)) n.children = [];
    if (type === 'columns' && !over.children) n.children = [M.make('column', { style: { width: '50%' } }, T), M.make('column', { style: { width: '50%' } }, T)];
    if (Object.keys(bind).length) n.bind = bind;
    if (over.props) assign(n.props, clone(over.props));
    if (over.style) { assign(n.style, clone(over.style)); Object.keys(over.style).forEach(function (k) { if (n.bind && !(over.bind && over.bind[k])) delete n.bind[k]; }); }
    if (over.bind) n.bind = assign(n.bind || {}, over.bind);
    if (n.bind && !Object.keys(n.bind).length) delete n.bind;
    ['name', 'hidden', 'locked', 'lock'].forEach(function (k) { if (over[k] !== undefined) n[k] = over[k]; });
    if (over.children) n.children = over.children.map(clone);
    return n;
  };
  // columns with n equal columns
  M.makeColumns = function (count, tokens) {
    var n = Math.max(1, Math.min(4, count | 0 || 2)), kids = [], w = Math.floor(10000 / n) / 100;
    for (var i = 0; i < n; i++) kids.push(M.make('column', { style: { width: w + '%' } }, tokens));
    return M.make('columns', { children: kids }, tokens);
  };

  /* ---------------- documents ---------------- */
  var SIZES = { email: 600, page: 1120, web: 970, inapp: 360 };
  M.defaultWidth = function (kind) { return SIZES[kind] || 600; };
  // The width of the canvas frame for a device: the design's own width, narrowed on tablet and phone.
  M.frameWidth = function (doc, device) {
    var w = (doc.settings && doc.settings.width) || M.defaultWidth(doc.kind);
    if (device === 'phone') return Math.min(w, 375);
    if (device === 'tablet') return Math.min(w, doc.kind === 'inapp' ? 360 : 768);
    return w;
  };

  /* Web pop-ups and in-app messages (lane D): settings.layout, settings.close and settings.display. All pure data, saved with the design.
       layout: web 'modal'|'corner'|'top'|'bottom'|'full'; inapp 'modal'|'full'|'slideup'|'banner'
       close:   { button: 'x'|'text'|'none', outside: bool, esc: bool (web), swipe: bool (in-app) }
       display: { pages: { mode: 'contains'|'equals', value }, trigger: { type, seconds, percent, selector, event }, audience: segment id | '',
                  frequency: { type: 'once'|'days'|'every', days }, stopOnConversion: bool }
       trigger.type: web 'load'|'scroll'|'exit'|'click'; in-app 'load' (app open)|'event'. */
  M.ONSITE_LAYOUTS = { web: ['modal', 'corner', 'top', 'bottom', 'full'], inapp: ['modal', 'full', 'slideup', 'banner'] };
  M.onsiteDefaults = function (kind, layout) {
    var web = kind === 'web';
    return {
      layout: layout || 'modal',
      close: { button: 'x', outside: true, esc: web, swipe: !web },
      display: { pages: { mode: 'contains', value: '' }, trigger: { type: 'load', seconds: web ? 8 : 3, percent: 50, selector: '', event: web ? '' : 'session_start' }, audience: '', frequency: { type: 'days', days: 7 }, stopOnConversion: true }
    };
  };
  // create(kind, tokens) -> an empty design (one empty root section). M.starter builds one with content.
  M.create = function (kind, tokens, opts) {
    opts = opts || {};
    var k = M.KINDS.indexOf(kind) >= 0 ? kind : 'email', t = tokens ? clone(tokens) : clone(M.DEFAULT_TOKENS);
    if (!t.colors) t.colors = clone(M.DEFAULT_TOKENS.colors);
    if (!t.fonts) t.fonts = clone(M.DEFAULT_TOKENS.fonts);
    if (t.radius === undefined) t.radius = M.DEFAULT_TOKENS.radius;
    if (t.spacing === undefined) t.spacing = M.DEFAULT_TOKENS.spacing;
    var settings = { width: M.defaultWidth(k), background: '#EEF1EA' };
    if (k === 'email') settings.preheader = '';
    if (k === 'web' || k === 'inapp') settings = assign(settings, M.onsiteDefaults(k));   /* lane D: layout, close and "when it shows" live on the design */
    var root = { id: 'root', type: 'section', name: 'Page', props: {}, style: { padding: '0', background: t.colors.paper }, bind: { background: 'colors.paper' }, overrides: {}, children: [] };
    return { id: opts.id || '', kind: k, name: opts.name || '', version: 0, seq: 0, tokens: t, settings: settings, root: root };
  };
  M.clone = function (doc) { return clone(doc); };
  M.nextId = function (doc) { return 'n' + ((doc.seq || 0) + 1); };

  /* ---------------- tree access ---------------- */
  // walk(doc | node, fn(node, parent, index, depth)); fn returning false skips the node's children.
  M.walk = function (docOrNode, fn) {
    var root = docOrNode && docOrNode.root ? docOrNode.root : docOrNode;
    (function go(n, parent, i, d) {
      if (!n) return;
      if (fn(n, parent, i, d) === false) return;
      (n.children || []).forEach(function (c, j) { go(c, n, j, d + 1); });
    })(root, null, 0, 0);
  };
  M.find = function (doc, id) {
    var hit = null;
    if (!doc || !doc.root) return null;
    M.walk(doc, function (n) { if (hit) return false; if (n.id === id) { hit = n; return false; } return undefined; });
    return hit;
  };
  // parentOf(doc, id) -> { parent, index } | null
  M.parentOf = function (doc, id) {
    var out = null;
    M.walk(doc, function (n, p, i) { if (n.id === id && p) out = { parent: p, index: i }; });
    return out;
  };
  // path(doc, id) -> [root ... node] (nodes), [] when not found
  M.path = function (doc, id) {
    var stack = [], found = [];
    (function go(n) {
      if (found.length) return;
      stack.push(n);
      if (n.id === id) { found = stack.slice(); } else (n.children || []).forEach(go);
      stack.pop();
    })(doc.root);
    return found;
  };
  M.count = function (doc) { var n = 0; M.walk(doc, function () { n++; }); return n; };
  M.contains = function (node, id) { var hit = false; M.walk(node, function (n) { if (n.id === id) hit = true; }); return hit; };
  // The nearest ancestor (or self) that satisfies fn.
  M.closest = function (doc, id, fn) {
    var p = M.path(doc, id);
    for (var i = p.length - 1; i >= 0; i--) if (fn(p[i])) return p[i];
    return null;
  };
  // Text a node shows, for labels and the agent.
  M.plain = function (html) {
    return str(html).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, '\'').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  };
  M.textOf = function (n) {
    if (!n) return '';
    var p = n.props || {};
    if (n.type === 'text' || n.type === 'heading') return M.plain(p.html);
    if (n.type === 'button') return str(p.label);
    if (n.type === 'offer') return str(p.text);
    if (n.type === 'image') return str(p.alt);
    return '';
  };
  M.label = function (n) {
    if (!n) return '';
    if (n.name) return n.name;
    var t = M.TYPES[n.type] ? M.TYPES[n.type].label : n.type, s = M.textOf(n);
    return s ? t + ': ' + (s.length > 28 ? s.slice(0, 27) + '…' : s) : t;
  };

  /* ---------------- immutable edits ---------------- */
  function edit(node, id, fn) {
    if (node.id === id) return fn(node);
    if (!node.children) return node;
    var changed = false, kids = [];
    node.children.forEach(function (c) { var r = edit(c, id, fn); if (r !== c) changed = true; if (r) kids.push(r); });
    return changed ? assign({}, node, { children: kids }) : node;
  }
  function withRoot(doc, root, extra) { return root === doc.root && !extra ? doc : assign({}, doc, extra || {}, { root: root }); }
  function depthOf(n) { var d = 0; (n.children || []).forEach(function (c) { d = Math.max(d, depthOf(c)); }); return d + 1; }
  // Gives a subtree fresh ids from the document counter (pre-order, so the subtree's root gets M.nextId(doc)).
  function stamp(node, state, keep) {
    var id = node.id && keep && !state.used[node.id] ? node.id : 'n' + (++state.seq);
    state.used[id] = 1;
    var n = assign({}, node, { id: id });
    if (!n.props) n.props = {}; if (!n.style) n.style = {}; if (!n.overrides) n.overrides = {};
    if (node.children) n.children = node.children.map(function (c) { return stamp(c, state, keep); });
    return n;
  }
  function usedIds(doc) { var u = {}; M.walk(doc, function (n) { u[n.id] = 1; }); return u; }

  // insert(doc, parentId, index, node) -> doc. The node (and its children) get new ids. Unchanged doc when the move is not allowed.
  M.insert = function (doc, parentId, index, node) {
    var parent = M.find(doc, parentId);
    if (!parent || !node || !M.canContain(parent.type, node.type)) return doc;
    if (M.path(doc, parentId).length + depthOf(node) > M.LIMITS.depth + 1) return doc;
    var st = { seq: doc.seq || 0, used: usedIds(doc) }, fresh = stamp(node, st, false);
    var at = Math.max(0, Math.min((parent.children || []).length, index === undefined || index === null ? (parent.children || []).length : index | 0));
    var root = edit(doc.root, parentId, function (p) { var k = (p.children || []).slice(); k.splice(at, 0, fresh); return assign({}, p, { children: k }); });
    return withRoot(doc, root, { seq: st.seq });
  };
  M.remove = function (doc, id) {
    if (id === 'root' || !M.find(doc, id)) return doc;
    return withRoot(doc, edit(doc.root, id, function () { return null; }));
  };
  // move(doc, id, parentId, index) -> doc. index is the position in the new parent's list as seen before the node leaves it.
  M.move = function (doc, id, parentId, index) {
    var node = M.find(doc, id), at = M.parentOf(doc, id), parent = M.find(doc, parentId);
    if (!node || !at || !parent || id === 'root' || M.contains(node, parentId) || !M.canContain(parent.type, node.type)) return doc;
    var i = Math.max(0, Math.min((parent.children || []).length, index === undefined || index === null ? (parent.children || []).length : index | 0));
    if (at.parent.id === parentId && i > at.index) i -= 1;
    if (at.parent.id === parentId && i === at.index) return doc;
    var gone = edit(doc.root, id, function () { return null; });
    var root = edit(gone, parentId, function (p) { var k = (p.children || []).slice(); k.splice(i, 0, node); return assign({}, p, { children: k }); });
    return withRoot(doc, root);
  };
  // duplicate(doc, id) -> doc with a copy right after the original (the copy's id is M.nextId(doc) of the input).
  M.duplicate = function (doc, id) {
    var at = M.parentOf(doc, id), node = M.find(doc, id);
    if (!at || !node) return doc;
    var copy = clone(node); copy.name = node.name ? node.name + ' copy' : undefined; if (copy.name === undefined) delete copy.name;
    delete copy.lock;
    return M.insert(doc, at.parent.id, at.index + 1, copy);
  };

  function cleanMap(base, patch) {
    var out = assign({}, base);
    Object.keys(patch || {}).forEach(function (k) { if (patch[k] === null || patch[k] === undefined || patch[k] === '') delete out[k]; else out[k] = clone(patch[k]); });
    return out;
  }
  function applyTokenBinds(root, tokens) {
    return (function go(n) {
      var kids = n.children ? n.children.map(go) : null, st = n.style, changed = false;
      if (n.bind) Object.keys(n.bind).forEach(function (k) {
        var v = M.tokenValue(tokens, n.bind[k]);
        if (v !== undefined && st[k] !== v) { if (!changed) { st = assign({}, st); changed = true; } st[k] = v; }
      });
      var kidsSame = !kids || kids.every(function (c, i) { return c === n.children[i]; });
      return changed || !kidsSame ? assign({}, n, { style: st }, kids ? { children: kids } : null) : n;
    })(root);
  }
  // update(doc, id, patch, device?) -> doc.
  //   id 'doc' (or null): patch { name?, tokens?, settings?, code? } (tokens merge; bound styles follow the new tokens).
  //   node: patch { props?, style?, bind?, name?, hidden?, locked?, lock? }; null/'' removes a key.
  //   device 'tablet'|'phone': props, style and hidden go to overrides[device] instead of the base node.
  M.update = function (doc, id, patch, device) {
    patch = patch || {};
    if (id === null || id === undefined || id === 'doc') {
      var d = assign({}, doc);
      if (patch.name !== undefined) d.name = str(patch.name);
      if (patch.settings) d.settings = cleanMap(doc.settings, patch.settings);
      if (patch.code !== undefined) d.code = patch.code === null ? undefined : clone(patch.code);
      if (patch.code === null) delete d.code;
      if (patch.tokens) {
        var t = clone(doc.tokens);
        if (patch.tokens.colors) t.colors = assign({}, t.colors, patch.tokens.colors);
        if (patch.tokens.fonts) t.fonts = assign({}, t.fonts, patch.tokens.fonts);
        ['radius', 'spacing'].forEach(function (k) { if (patch.tokens[k] !== undefined) t[k] = patch.tokens[k]; });
        d.tokens = t;
        d.root = applyTokenBinds(doc.root, t);
      }
      return d;
    }
    if (!M.find(doc, id)) return doc;
    var dev = device === 'tablet' || device === 'phone' ? device : null;
    var root = edit(doc.root, id, function (n) {
      var out = assign({}, n);
      if (dev) {
        var ov = assign({}, n.overrides || {}), cur = assign({}, ov[dev] || {});
        if (patch.style) cur.style = cleanMap(cur.style, patch.style);
        if (patch.props) cur.props = cleanMap(cur.props, patch.props);
        if (patch.hidden !== undefined) { if (patch.hidden === null) delete cur.hidden; else cur.hidden = !!patch.hidden; }
        if (cur.style && !Object.keys(cur.style).length) delete cur.style;
        if (cur.props && !Object.keys(cur.props).length) delete cur.props;
        if (Object.keys(cur).length) ov[dev] = cur; else delete ov[dev];
        out.overrides = ov;
      } else {
        if (patch.style) {
          out.style = cleanMap(n.style, patch.style);
          var bind = assign({}, n.bind || {});
          Object.keys(patch.style).forEach(function (k) { delete bind[k]; });
          if (patch.bind) Object.keys(patch.bind).forEach(function (k) { if (patch.bind[k]) bind[k] = patch.bind[k]; });
          if (Object.keys(bind).length) out.bind = bind; else delete out.bind;
        } else if (patch.bind) {
          var b2 = assign({}, n.bind || {});
          Object.keys(patch.bind).forEach(function (k) { if (patch.bind[k]) b2[k] = patch.bind[k]; else delete b2[k]; });
          if (Object.keys(b2).length) out.bind = b2; else delete out.bind;
        }
        if (patch.props) out.props = cleanMap(n.props, patch.props);
        if (patch.hidden !== undefined) { if (patch.hidden) out.hidden = true; else delete out.hidden; }
      }
      if (patch.name !== undefined) { if (str(patch.name).trim()) out.name = str(patch.name).trim().slice(0, 60); else delete out.name; }
      if (patch.locked !== undefined) { if (patch.locked) out.locked = true; else delete out.locked; }
      if (patch.lock !== undefined) { if (patch.lock) out.lock = patch.lock; else delete out.lock; }
      return out;
    });
    return withRoot(doc, root);
  };
  // Removes the device's overrides of a node (or all devices when device is omitted).
  M.clearOverrides = function (doc, id, device) {
    var root = edit(doc.root, id, function (n) {
      if (!n.overrides || !Object.keys(n.overrides).length) return n;
      var ov = assign({}, n.overrides);
      if (device) delete ov[device]; else ov = {};
      return assign({}, n, { overrides: ov });
    });
    return withRoot(doc, root);
  };
  // Number of nodes that differ on a device.
  M.overrideCount = function (doc, device) {
    var n = 0;
    M.walk(doc, function (x) { if (x.overrides && x.overrides[device] && Object.keys(x.overrides[device]).length) n++; });
    return n;
  };
  M.hasOverride = function (node, device) { return !!(node && node.overrides && node.overrides[device] && Object.keys(node.overrides[device]).length); };
  // Replace a node (same id) wholesale; used for module swaps and the agent.
  M.replace = function (doc, id, node) {
    if (!M.find(doc, id)) return doc;
    return withRoot(doc, edit(doc.root, id, function () { return assign({}, node, { id: id }); }));
  };

  /* ---------------- per-device effective tree ---------------- */
  // resolve(doc, device, opts) -> doc with the effective tree for the device.
  M.resolve = function (doc, device, opts) {
    var dev = device === 'tablet' || device === 'phone' ? device : 'desktop', keep = !!(opts && opts.keepHidden);
    var layers = dev === 'desktop' ? [] : (dev === 'tablet' ? ['tablet'] : ['tablet', 'phone']);
    function go(n) {
      var style = assign({}, n.style), props = assign({}, n.props), hidden = !!n.hidden;
      layers.forEach(function (l) {
        var o = n.overrides && n.overrides[l];
        if (!o) return;
        if (o.style) Object.keys(o.style).forEach(function (k) { if (o.style[k] === null) delete style[k]; else style[k] = o.style[k]; });
        if (o.props) Object.keys(o.props).forEach(function (k) { if (o.props[k] === null) delete props[k]; else props[k] = o.props[k]; });
        if (o.hidden !== undefined) hidden = !!o.hidden;
      });
      var out = { id: n.id, type: n.type, props: props, style: style };
      if (n.name) out.name = n.name;
      if (n.lock) out.lock = n.lock;
      if (hidden) out.hidden = true;
      if (n.children) out.children = n.children.map(go).filter(function (c) { return keep || !c.hidden; });
      return out;
    }
    var root = go(doc.root);
    var res = assign({}, doc, { root: root, device: dev });
    delete res.seq;
    return res;
  };

  /* ---------------- inline-safe html ---------------- */
  var SAFE_HREF = /^(https?:\/\/|mailto:|tel:|\{[a-z_]+(\|[^{}]*)?\}|#)/i;
  // Keeps <b> <i> <u> <br> and <a href>; everything else is removed (text is kept and escaped).
  M.sanitiseInline = function (html) {
    var s = str(html), out = '', last = 0, re = /<(\/?)([a-z0-9]+)((?:\s[^<>]*)?)\/?>/gi, m;
    function text(t) { return t.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/&(?!(?:amp|lt|gt|quot|nbsp|#\d+|#x[0-9a-f]+);)/gi, '&amp;'); }
    while ((m = re.exec(s))) {
      out += text(s.slice(last, m.index)); last = m.index + m[0].length;
      var close = m[1] === '/', tag = m[2].toLowerCase();
      if (tag === 'strong') tag = 'b'; else if (tag === 'em') tag = 'i';
      if (tag === 'br') { if (!close) out += '<br>'; continue; }
      if (tag === 'b' || tag === 'i' || tag === 'u') { out += '<' + (close ? '/' : '') + tag + '>'; continue; }
      if (tag === 'a') {
        if (close) { out += '</a>'; continue; }
        var h = /href\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[3]), href = h ? (h[1] !== undefined ? h[1] : h[2]) : '';
        href = href.replace(/&amp;/g, '&').trim();
        out += SAFE_HREF.test(href) ? '<a href="' + href.replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '">' : '<a>';
      }
    }
    out += text(s.slice(last));
    return out;
  };

  /* ---------------- serialise ---------------- */
  function sortKeys(v) {
    if (Array.isArray(v)) return v.map(sortKeys);
    if (isObj(v)) { var o = {}; Object.keys(v).sort().forEach(function (k) { if (v[k] !== undefined) o[k] = sortKeys(v[k]); }); return o; }
    return v;
  }
  M.toJSON = function (doc) { return JSON.stringify(sortKeys(doc)); };
  // fromJSON(text) -> doc | null. Accepts a JSON string or an object; fills in the fields a design always has.
  M.fromJSON = function (src) {
    var d;
    try { d = typeof src === 'string' ? JSON.parse(src) : clone(src); } catch (e) { return null; }
    if (!isObj(d) || !isObj(d.root) || M.KINDS.indexOf(d.kind) < 0) return null;
    if (!isObj(d.tokens)) d.tokens = clone(M.DEFAULT_TOKENS);
    if (!isObj(d.settings)) d.settings = { width: M.defaultWidth(d.kind), background: '#EEF1EA' };
    d.version = d.version | 0; d.id = str(d.id); d.name = str(d.name);
    var max = 0;
    (function fix(n) {
      if (!isObj(n.props)) n.props = {}; if (!isObj(n.style)) n.style = {}; if (!isObj(n.overrides)) n.overrides = {};
      var m = /^n(\d+)$/.exec(str(n.id)); if (m) max = Math.max(max, +m[1]);
      if (Array.isArray(n.children)) n.children.forEach(fix); else if (M.isContainer(n.type)) n.children = [];
    })(d.root);
    d.seq = Math.max(d.seq | 0, max);
    d.root.id = 'root';
    return d;
  };

  /* ---------------- validation ---------------- */
  // validate(doc) -> [{ level: 'error'|'warn', code, nodeId?, text }]
  M.validate = function (doc) {
    var out = [], ids = {}, total = 0;
    function add(level, code, id, text) { var o = { level: level, code: code, text: text }; if (id) o.nodeId = id; out.push(o); }
    if (!isObj(doc) || !isObj(doc.root)) { add('error', 'doc', null, 'This is not a design.'); return out; }
    if (M.KINDS.indexOf(doc.kind) < 0) add('error', 'kind', null, 'The design needs a kind: email, page, pop-up, in-app, SMS, push, social or ad.');
    var w = doc.settings && doc.settings.width;
    if (typeof w !== 'number' || w < 240 || w > 1600) add('error', 'width', null, 'The width has to be between 240 and 1600 pixels.');
    else if (doc.kind === 'email' && w > 700) add('warn', 'width', null, 'Emails wider than 600 pixels get cut off in many inboxes.');
    ['brand', 'ink', 'paper'].forEach(function (k) { if (!HEX.test(str(doc.tokens && doc.tokens.colors && doc.tokens.colors[k]))) add('error', 'token', null, 'The ' + (M.COLOR_LABEL[k] || k).toLowerCase() + ' colour has to look like #1F5C46.'); });
    if (doc.root.type !== 'section') add('error', 'root', 'root', 'The top of the design has to be a section.');
    if (doc.code) {
      ['html', 'css', 'js'].forEach(function (k) { if (doc.code[k] !== undefined && typeof doc.code[k] !== 'string') add('error', 'code', null, 'Custom ' + k.toUpperCase() + ' has to be text.'); else if (str(doc.code[k]).length > M.LIMITS.html) add('error', 'code', null, 'Custom ' + k.toUpperCase() + ' is too long.'); });
      if (doc.kind === 'email' && str(doc.code.js).trim()) add('warn', 'script', null, 'Email clients remove JavaScript, so this script will not run in an email.');
    }
    var h1 = 0;
    (function go(n, parent, depth) {
      total++;
      if (!M.TYPES[n.type]) { add('error', 'type', n.id, 'Unknown block type ' + str(n.type) + '.'); return; }
      if (ids[n.id]) add('error', 'id', n.id, 'Two blocks share the id ' + n.id + '.'); ids[n.id] = 1;
      if (parent && !M.canContain(parent.type, n.type)) add('error', 'nest', n.id, 'A ' + M.TYPES[n.type].label.toLowerCase() + ' can’t sit inside a ' + M.TYPES[parent.type].label.toLowerCase() + '.');
      if (depth > M.LIMITS.depth) add('error', 'depth', n.id, 'Blocks are nested too deeply.');
      if (n.children && !M.isContainer(n.type)) add('error', 'children', n.id, 'A ' + M.TYPES[n.type].label.toLowerCase() + ' can’t hold other blocks.');
      var p = n.props || {}, label = M.label(n);
      if (n.type === 'columns' && !(n.children && n.children.length)) add('warn', 'empty', n.id, 'Columns with no column in them show nothing.');
      if (n.type === 'image' && !str(p.alt).trim()) add('warn', 'alt', n.id, 'This picture has no description for people who can’t see it.');
      if (n.type === 'image' && !str(p.imageId) && !str(p.src)) add('warn', 'image', n.id, 'Pick a picture for this image.');
      if (n.type === 'button') {
        if (!str(p.label).trim()) add('warn', 'label', n.id, 'The button has no words on it.');
        if (!str(p.href).trim()) add('warn', 'href', n.id, 'The button does not go anywhere yet.');
        else if (!SAFE_HREF.test(str(p.href).trim())) add('error', 'href', n.id, 'The button link has to start with https://, mailto: or a merge token such as {link}.');
      }
      if ((n.type === 'text' || n.type === 'heading') && !M.plain(p.html)) add('warn', 'empty', n.id, label + ' is empty.');
      if (n.type === 'heading' && (p.level | 0) === 1) h1++;
      if ((n.type === 'text' || n.type === 'heading') && str(p.html).length > M.LIMITS.text) add('error', 'long', n.id, label + ' is too long.');
      if (n.type === 'html' && str(p.html).length > M.LIMITS.html) add('error', 'long', n.id, 'The custom HTML is too long.');
      if (n.type === 'block' && !str(p.blockId)) add('warn', 'block', n.id, 'Pick a block from the library.');
      if (n.type === 'form' && !str(p.formId)) add('warn', 'form', n.id, 'Pick a form.');
      if (n.type === 'form' && doc.kind === 'email') add('warn', 'form', n.id, 'A form cannot be filled in inside an email. Link to it instead.');
      if (n.type === 'spacer' && !(typeof p.height === 'number' && p.height >= 0 && p.height <= 400)) add('error', 'height', n.id, 'A spacer is between 0 and 400 pixels tall.');
      ['color', 'background'].forEach(function (k) { if (n.style && n.style[k] && !HEX.test(str(n.style[k]))) add('error', 'colour', n.id, label + ' has a colour that is not a hex value (' + str(n.style[k]) + ').'); });
      (n.children || []).forEach(function (c) { go(c, n, depth + 1); });
    })(doc.root, null, 0);
    if (h1 > 1) add('warn', 'h1', null, 'There is more than one main heading; keep one.');
    if (M.isChannelKind(doc.kind) && MC.channels && MC.channels.validate) MC.channels.validate(doc).forEach(function (i) { add('error', i.code, null, i.text); });   /* P8-B: what a platform rejects outright blocks the save */
    if (total > M.LIMITS.nodes) add('error', 'size', null, 'This design has more than ' + M.LIMITS.nodes + ' blocks.');
    return out;
  };

  /* ---------------- diff ---------------- */
  var KEY_LABEL = { html: 'text', label: 'words', href: 'link', alt: 'description', imageId: 'picture', level: 'heading level', height: 'height', text: 'words', code: 'code', ends: 'end date',
    color: 'text colour', background: 'background', fontSize: 'text size', fontWeight: 'weight', lineHeight: 'line height', align: 'alignment', padding: 'padding', margin: 'margin',
    borderRadius: 'corner radius', width: 'width', fontFamily: 'font', gap: 'gap', stack: 'stacking', blockId: 'library block', productId: 'product', showPrice: 'price' };
  function show(k, v) {
    if (v === undefined || v === null || v === '') return 'none';
    if (k === 'html') { var s = M.plain(v); return '“' + (s.length > 60 ? s.slice(0, 59) + '…' : s) + '”'; }
    if (typeof v === 'string') return v.length > 60 ? '“' + v.slice(0, 59) + '…”' : (HEX.test(v) || /^[\d.%\s]*(px|%)?$/.test(v) ? v : '“' + v + '”');
    if (v && typeof v === 'object') { var j = JSON.stringify(v); return j.length > 80 ? j.slice(0, 79) + '…' : j; }
    if (typeof v === 'number' && (k === 'fontSize' || k === 'borderRadius' || k === 'height' || k === 'width' || k === 'gap')) return v + ' px';
    return String(v);
  }
  function eq(a, b) { return JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b)); }
  function mapDoc(doc) {
    var m = {};
    M.walk(doc, function (n, p, i) { m[n.id] = { node: n, parent: p ? p.id : null, index: i }; });
    return m;
  }
  function keyChanges(from, to, scope, out, id, name, devLabel) {
    from = from || {}; to = to || {};
    var keys = {};
    Object.keys(from).concat(Object.keys(to)).forEach(function (k) { keys[k] = 1; });
    Object.keys(keys).sort().forEach(function (k) {
      if (eq(from[k], to[k])) return;
      out.push({ op: 'change', id: id, key: k, device: devLabel || null, label: name,
        text: name + ': ' + (KEY_LABEL[k] || k) + (devLabel ? ' on ' + devLabel : '') + ' ' + (from[k] === undefined ? 'set to ' + show(k, to[k]) : (to[k] === undefined ? 'removed (was ' + show(k, from[k]) + ')' : 'changed from ' + show(k, from[k]) + ' to ' + show(k, to[k]))) });
    });
  }
  // diff(a, b) -> [{ op: 'add'|'remove'|'move'|'change', id?, key?, device?, label, text }] in reading order.
  M.diff = function (a, b) {
    var out = [], A = mapDoc(a), B = mapDoc(b);
    if (str(a.name) !== str(b.name)) out.push({ op: 'change', label: 'Design', key: 'name', text: 'Design name changed to “' + str(b.name) + '”' });
    ['colors', 'fonts'].forEach(function (g) {
      Object.keys(assign({}, a.tokens && a.tokens[g], b.tokens && b.tokens[g])).sort().forEach(function (k) {
        var x = a.tokens && a.tokens[g] && a.tokens[g][k], y = b.tokens && b.tokens[g] && b.tokens[g][k];
        if (x !== y) out.push({ op: 'change', label: 'Brand', key: g + '.' + k, text: 'Brand ' + (g === 'colors' ? (M.COLOR_LABEL[k] || k).toLowerCase() + ' colour' : k + ' font') + ' changed from ' + show(g === 'fonts' ? 'fontFamily' : 'color', x) + ' to ' + show(g === 'fonts' ? 'fontFamily' : 'color', y) });
      });
    });
    ['radius', 'spacing'].forEach(function (k) { if ((a.tokens || {})[k] !== (b.tokens || {})[k]) out.push({ op: 'change', label: 'Brand', key: k, text: 'Brand ' + (k === 'radius' ? 'corner radius' : 'spacing') + ' changed to ' + (b.tokens || {})[k] + ' px' }); });
    Object.keys(assign({}, a.settings, b.settings)).sort().forEach(function (k) {
      if (!eq((a.settings || {})[k], (b.settings || {})[k])) out.push({ op: 'change', label: 'Design', key: 'settings.' + k, text: 'Design ' + k + ': ' + show(k, (a.settings || {})[k]) + ' → ' + show(k, (b.settings || {})[k]) });
    });
    if (!eq(a.code, b.code)) out.push({ op: 'change', label: 'Code', key: 'code', text: 'Custom code changed' });
    // removed
    Object.keys(A).forEach(function (id) {
      if (B[id]) return;
      var inner = A[A[id].parent] && !B[A[id].parent] ? true : false;   // removed with its parent: reported once, by the parent
      if (!inner) out.push({ op: 'remove', id: id, label: M.label(A[id].node), text: 'Removed ' + M.label(A[id].node) });
    });
    // added
    Object.keys(B).forEach(function (id) {
      if (A[id]) return;
      if (B[B[id].parent] && !A[B[id].parent]) return;   // added with its parent
      var par = B[id].parent && B[B[id].parent] ? M.label(B[B[id].parent].node) : '';
      out.push({ op: 'add', id: id, label: M.label(B[id].node), text: 'Added ' + M.label(B[id].node) + (par ? ' in ' + par : '') });
    });
    // moved: a different parent, or a different order among the siblings both versions have
    var parents = {};
    Object.keys(B).forEach(function (id) { if (A[id]) { var pa = B[id].parent; if (A[id].parent !== pa) out.push({ op: 'move', id: id, label: M.label(B[id].node), text: 'Moved ' + M.label(B[id].node) + ' into ' + (pa ? M.label(B[pa].node) : 'the page') }); else if (pa) (parents[pa] = parents[pa] || []).push(id); } });
    Object.keys(parents).forEach(function (pid) {
      var seqA = (A[pid].node.children || []).map(function (c) { return c.id; }).filter(function (i) { return parents[pid].indexOf(i) >= 0; });
      var seqB = (B[pid].node.children || []).map(function (c) { return c.id; }).filter(function (i) { return parents[pid].indexOf(i) >= 0; });
      for (var i = 0; i < seqB.length; i++) {
        if (seqA[i] === seqB[i]) continue;
        var mv = seqB[i], next = seqB[i + 1], prev = seqB[i - 1];
        out.push({ op: 'move', id: mv, label: M.label(B[mv].node), text: 'Moved ' + M.label(B[mv].node) + (next ? ' above ' + M.label(B[next].node) : (prev ? ' below ' + M.label(B[prev].node) : '')) });
        seqA.splice(seqA.indexOf(mv), 1); seqA.splice(i, 0, mv);
      }
    });
    // changed
    Object.keys(B).forEach(function (id) {
      if (!A[id]) return;
      var x = A[id].node, y = B[id].node, name = M.label(y);
      keyChanges(x.props, y.props, 'props', out, id, name);
      keyChanges(x.style, y.style, 'style', out, id, name);
      if (!!x.hidden !== !!y.hidden) out.push({ op: 'change', id: id, key: 'hidden', label: name, text: name + (y.hidden ? ' hidden' : ' shown') });
      if (str(x.name) !== str(y.name)) out.push({ op: 'change', id: id, key: 'name', label: name, text: 'Renamed ' + (x.name || M.TYPES[x.type].label) + ' to ' + (y.name || M.TYPES[y.type].label) });
      ['tablet', 'phone'].forEach(function (d) {
        var ox = (x.overrides && x.overrides[d]) || {}, oy = (y.overrides && y.overrides[d]) || {};
        keyChanges(ox.props, oy.props, 'props', out, id, name, d);
        keyChanges(ox.style, oy.style, 'style', out, id, name, d);
        if (ox.hidden !== oy.hidden) out.push({ op: 'change', id: id, key: 'hidden', device: d, label: name, text: name + (oy.hidden ? ' hidden on ' + d : ' shown on ' + d) });
      });
    });
    return out;
  };
  M.summary = function (changes) { var n = changes.length; return n === 0 ? 'No changes' : n + (n === 1 ? ' change' : ' changes'); };
})();
