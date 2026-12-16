/* Marketing Cloud - the agent beside you in every builder (active-agents round, lane P).
   Three things live here, shared by all nine builders (SMS, push, social, search ad, display ad, email, web pop-up, in-app, form):
   1. THE FIELD MAPS. MC.threads.registerBuilder(kind, cfg) says which fields of a builder an agent may edit, what each is called, which part of the frame it lives
      in (data-bid) and how long it may be. The rules skills, the Claude answers, the pending edits, the pins and the ghost text all work from these maps.
      The email studio and the form builder do not keep a flat `fields` object, so S.agentView gives them one (a view of the document that is translated back).
   2. THE FRAME LAYER (S.FrameLayer). A transparent layer over the frame that draws, next to the real element: the outline and name of an agent that is working
      there, a change it suggests (with Keep and Drop), and numbered pins for what a review found, each with a one-click fix. The SMS frame draws its own
      pending edits inline, so the layer leaves those alone. Nothing here edits anything: Keep and the fixes go through the builder's own undoable set.
   3. THE VARIANTS GRID (S.VariantGrid): three versions side by side in the real frame, small multiples, each with what is different. Pick one = a pending edit. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  var React = window.React, T = MC.threads;
  if (!React || !MC.html || !T || !T.registerBuilder) return;
  var h = MC.html, assign = Object.assign;
  function CH() { return MC.channels; }
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function esc(t) { return str(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function cp() { return MC.ui && MC.ui.companion; }
  var CP0 = cp;

  /* ======================= 1. the field maps ======================= */
  T.registerBuilder('sms', {
    name: 'SMS', noun: 'text message', tokens: true, inline: true,
    fields: function (f) {
      var out = [{ path: 'text', label: 'Message', part: 'text', type: 'text' }];
      if (f.keyword) out.push({ path: 'keyword.line', label: 'Keyword line', part: 'keyword', type: 'line' }, { path: 'keyword.answer', label: 'Keyword answer', part: 'keyword', type: 'line' });
      if (str(f.optOut).trim()) out.push({ path: 'optOut', label: 'Opt-out line', part: 'optOut', type: 'line' });
      out.push({ path: 'sender', label: 'Sender', part: 'sender', type: 'line', max: 20 });
      arr(f.follow).forEach(function (x, i) { out.push({ path: 'follow.' + i + '.text', label: 'Follow-up ' + (i + 1), part: 'follow-' + i, type: 'text' }); });
      return out;
    },
    primary: function () { return 'text'; },
    source: function (f) { return str(f.text).replace(/\{link\}/g, '').replace(/\{first_name[^}]*\}/g, '').replace(/^[^:\n]{2,40}:\s/, '').replace(/\s+/g, ' ').trim(); }
  });
  T.registerBuilder('push', {
    name: 'push notification', noun: 'push notification', tokens: false,
    fields: function (f) {
      var out = [{ path: 'title', label: 'Title', part: 'title', type: 'title' }];
      if (f.subtitle !== undefined && f.subtitle !== null) out.push({ path: 'subtitle', label: 'Subtitle', part: 'subtitle', type: 'line' });
      out.push({ path: 'body', label: 'Body', part: 'body', type: 'body' });
      arr(f.actions).forEach(function (a, i) { out.push({ path: 'actions.' + i + '.label', label: 'Button ' + (i + 1), part: 'action-' + i, type: 'cta', max: 20 }); });
      return out;
    },
    primary: function () { return 'title'; },
    source: function (f) { return [str(f.title), str(f.body)].filter(Boolean).join('. '); }
  });
  T.registerBuilder('social', {
    name: 'social post', noun: 'social post', tokens: false,
    fields: function (f) {
      var info = CH() && CH().socialInfo ? CH().socialInfo(f) : { max: 2200, altMax: 1000 }, cards = CH() && CH().socialCards ? CH().socialCards(f) : [];
      var out = [{ path: 'text', label: 'Caption', part: 'caption', type: 'caption', max: info.max }];
      if (str(f.firstComment).trim() || f.commentOn) out.push({ path: 'firstComment', label: 'First comment', part: 'comment', type: 'text' });
      if (cards.length >= 2) cards.forEach(function (c, i) { out.push({ path: 'cards.' + i + '.alt', label: 'Picture ' + (i + 1) + ' alt text', part: 'card-' + i, type: 'alt', max: info.altMax, imageId: c.imageId }); });
      else if (cards.length === 1) out.push({ path: 'alt', label: 'Alt text', part: 'card-0', type: 'alt', max: info.altMax, imageId: cards[0].imageId });
      return out;
    },
    primary: function () { return 'text'; },
    source: function (f) { return str(f.text).replace(/#\w+/g, '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim(); }
  });
  T.registerBuilder('ad-search', {
    name: 'search ad', noun: 'search ad', tokens: false,
    fields: function (f) {
      var L = (CH() && CH().LIMITS && CH().LIMITS.rsa) || { headlineLen: 30, descriptionLen: 90, sitelinkText: 25, calloutLen: 25 }, out = [];
      arr(f.headlines).forEach(function (x, i) { out.push({ path: 'headlines.' + i + '.text', label: 'Headline ' + (i + 1), part: 'h' + i, type: 'headline', max: L.headlineLen }); });
      arr(f.descriptions).forEach(function (x, i) { out.push({ path: 'descriptions.' + i + '.text', label: 'Description ' + (i + 1), part: 'd' + i, type: 'description', max: L.descriptionLen }); });
      arr(f.sitelinks).forEach(function (x, i) { out.push({ path: 'sitelinks.' + i + '.text', label: 'Sitelink ' + (i + 1), part: 's' + i, type: 'line', max: L.sitelinkText }); });
      arr(f.callouts).forEach(function (x, i) { out.push({ path: 'callouts.' + i + '.text', label: 'Callout ' + (i + 1), part: 'c' + i, type: 'line', max: L.calloutLen }); });
      return out;
    },
    primary: function () { return 'headlines.0.text'; },
    source: function (f) { return arr(f.headlines).slice(0, 2).map(function (x) { return str(x.text); }).concat(arr(f.descriptions).slice(0, 1).map(function (x) { return str(x.text); })).filter(Boolean).join('. '); }
  });
  T.registerBuilder('ad-display', {
    name: 'display ad', noun: 'ad', tokens: false,
    fields: function (f) {
      var L = (CH() && CH().LIMITS && CH().LIMITS.meta) || { headline: 40, description: 30 }, out = [];
      out.push({ path: 'primaryText', label: 'Primary text', part: 'primary', type: 'text' });
      out.push({ path: 'headline', label: 'Headline', part: 'headline', type: 'headline', max: L.headline });
      out.push({ path: 'description', label: 'Description', part: 'description', type: 'description', max: L.description });
      out.push({ path: 'cta', label: 'Button', part: 'cta', type: 'cta', max: 20, options: (CH() && CH().CTAS) || undefined });
      if (f.overlay && (str(f.overlay.text).trim() || f.overlayOn)) out.push({ path: 'overlay.text', label: 'Words on the picture', part: 'overlay', type: 'line' });
      var cards = arr(f.cards).filter(function (c) { return c && typeof c === 'object'; });
      if (cards.length >= 2) cards.forEach(function (c, i) { out.push({ path: 'cards.' + i + '.headline', label: 'Card ' + (i + 1) + ' headline', part: 'card-' + i, type: 'headline', max: 32 }); });
      if (str(f.imageId)) out.push({ path: 'alt', label: 'Alt text', part: 'card-0', type: 'alt', max: 125, imageId: f.imageId });
      return out;
    },
    primary: function () { return 'primaryText'; },
    source: function (f) { return [str(f.headline), str(f.primaryText), str(f.description)].filter(Boolean).join('. '); }
  });

  /* ---- the email studio (email, web pop-up, in-app): a flat view of the words in the document ---- */
  var TXT_NODES = { heading: ['html', 'Headline', 'title'], text: ['html', 'Text', 'body'], button: ['label', 'Button', 'cta'], offer: ['text', 'Offer', 'line'] };
  function plainOf(html) { var M = S.model; return str(M && M.plain ? M.plain(html) : html.replace(/<[^>]+>/g, '')); }
  S.agentView = {
    // toFields(doc) -> { subject?, preheader?, nodes: { id: { k: kind, label, text?, alt? } } } (document order)
    toFields: function (doc) {
      var M = S.model, out = { nodes: {} };
      if (!doc || !M) return out;
      if (doc.kind === 'email') { out.subject = str(doc.name); out.preheader = str(doc.settings && doc.settings.preheader); }
      var n = 0;
      M.walk(doc, function (x) {
        if (!x || x.hidden || x.id === 'root') return;
        var def = TXT_NODES[x.type], o = null;
        if (def) {
          var raw = str(x.props && x.props[def[0]]);
          if (def[0] === 'html' && /<a[\s>]/i.test(raw)) return;   // a link inside the words: leave it to the editor
          o = { k: x.type, label: def[1] + (x.type === 'heading' || x.type === 'text' ? ' ' + (++n) : ''), text: plainOf(def[0] === 'html' ? raw : raw) };
          if (x.type === 'heading' || x.type === 'text') o.label = def[1] + ' ' + n;
        }
        if (x.type === 'image') { o = o || {}; o.k = 'image'; o.label = 'Picture'; o.alt = str(x.props && x.props.alt); o.imageId = str(x.props && x.props.imageId); }
        if (o) out.nodes[x.id] = o;
      });
      return out;
    },
    // apply(doc, before, after) -> the document with every changed leaf written back through the model
    apply: function (doc, a, b) {
      var M = S.model, d = doc;
      if (!M) return doc;
      if (b.subject !== undefined && b.subject !== a.subject) d = assign({}, d, { name: str(b.subject).slice(0, 80) });
      if (b.preheader !== undefined && b.preheader !== a.preheader && d.kind === 'email') d = M.update(d, null, { settings: { preheader: str(b.preheader).slice(0, 200) } });
      Object.keys(b.nodes || {}).forEach(function (id) {
        var x = b.nodes[id], y = (a.nodes || {})[id] || {}, node = M.find(d, id);
        if (!node || !x) return;
        if (x.text !== undefined && x.text !== y.text && TXT_NODES[node.type]) {
          var key = TXT_NODES[node.type][0], v = key === 'html' ? esc(x.text).replace(/\n/g, '<br>') : str(x.text), o = {}; o[key] = v;
          d = M.update(d, id, { props: o });
        }
        if (x.alt !== undefined && x.alt !== y.alt && node.type === 'image') d = M.update(d, id, { props: { alt: str(x.alt) } });
      });
      return d;
    }
  };
  function emailFields(f) {
    var out = [];
    if (f.subject !== undefined) out.push({ path: 'subject', label: 'Subject line', part: 'root', type: 'subject', max: 60 });
    if (f.preheader !== undefined) out.push({ path: 'preheader', label: 'Preheader', part: 'root', type: 'preheader', max: 90 });
    Object.keys(f.nodes || {}).forEach(function (id) {
      var n = f.nodes[id], def = TXT_NODES[n.k];
      if (def && n.text !== undefined) out.push({ path: 'nodes.' + id + '.text', label: n.label, part: id, type: def[2], max: n.k === 'button' ? 28 : undefined });
      if (n.k === 'image' && n.alt !== undefined) out.push({ path: 'nodes.' + id + '.alt', label: 'Picture alt text', part: id, type: 'alt', max: 125, imageId: n.imageId });
    });
    return out;
  }
  function emailSource(f) {
    var head = '', body = '', offer = '';
    Object.keys(f.nodes || {}).forEach(function (id) { var n = f.nodes[id]; if (n.k === 'heading' && !head) head = n.text; else if (n.k === 'text' && !body && str(n.text).length > 12) body = n.text; else if (n.k === 'offer' && !offer) offer = n.text; });
    var lead = offer && head && offer.toLowerCase().indexOf(head.toLowerCase()) < 0 ? head + ': ' + offer : (offer || head);   /* the name of the thing and its offer, so an adapted text keeps both */
    return [lead, body].filter(Boolean).join('. ');
  }
  ['email', 'web', 'inapp', 'page'].forEach(function (k) {   /* QA lane G: a landing page and a site page get the same agent pane as the other canvas builders */
    var cfg = { name: k === 'email' ? 'email' : (k === 'web' ? 'web pop-up' : (k === 'page' ? 'page' : 'in-app message')), noun: k === 'email' ? 'email' : (k === 'web' ? 'pop-up' : (k === 'page' ? 'page' : 'in-app message')), tokens: k === 'email', fields: emailFields,
      primary: function (f) { var id = Object.keys(f.nodes || {}).filter(function (i) { return f.nodes[i].k === 'heading'; })[0]; return id ? 'nodes.' + id + '.text' : (f.subject !== undefined ? 'subject' : ''); } };
    if (k !== 'page') cfg.source = emailSource;
    T.registerBuilder(k, cfg);
  });

  /* ---- the form builder: the form document itself is the fields ---- */
  T.registerBuilder('form', {
    name: 'form', noun: 'form', tokens: false,
    fields: function (d) {
      var out = [];
      out.push({ path: 'title', label: 'Form title', part: '', type: 'title', max: 80 });
      if (d.intro !== undefined) out.push({ path: 'intro', label: 'Introduction', part: '', type: 'body' });
      arr(d.fields).forEach(function (q, i) {
        if (!q || q.type === 'pagebreak') return;
        out.push({ path: 'fields.' + i + '.label', label: 'Question ' + (i + 1), part: q.id, type: 'question', fieldType: q.type, max: 120 });
        if (str(q.help).trim()) out.push({ path: 'fields.' + i + '.help', label: 'Help for question ' + (i + 1), part: q.id, type: 'line', max: 200 });
      });
      if (d.consent && d.consent.enabled) out.push({ path: 'consent.text', label: 'Permission line', part: 'consent', type: 'text', max: 600 });
      if (d.settings) out.push({ path: 'settings.submitLabel', label: 'Button', part: 'submit', type: 'cta', max: 30 });
      if (d.confirmation) out.push({ path: 'confirmation.message', label: 'Thank-you message', part: 'thanks', type: 'text', max: 300 });
      return out;
    },
    primary: function (d) { return arr(d.fields)[0] ? 'fields.0.label' : 'title'; },
    // what the form promises: its title, the introduction and the thank-you message (the words an SMS, a push or a post can carry)
    source: function (d) { return [d.title, d.intro, d.confirmation && d.confirmation.message].map(function (x) { return str(x).trim().replace(/[.!?]+$/, ''); }).filter(Boolean).join('. '); }
  });

  /* ======================= 1b. one agent in every builder (QA lane G, F6/F7) =======================
     Every builder shell calls S.bindOps(cp, ops) right after MC.ui.companion.useBuilder. The pane's input, the "Ask the agent" bar and Ctrl+K all end in host.send, so the
     requests that need the builder itself (undo, redo, add a link, add their first name, lay blocks out) are done here, before the words go to the thread; the thread's
     skills (js/core/threads.js b-undo, b-redo, b-link, b-name, b-layout) then say what happened. ops = { canUndo, canRedo, undo(), redo(), insert('link'|'name') -> {ok,text}, layout(text) }. */
  S.bindOps = function (cp, ops) {
    if (!cp || !cp.host || !ops) return;
    var host = cp.host, send0 = host.send, info = cp.info;
    if (info) info.can = { undo: !!ops.canUndo, redo: !!ops.canRedo, layout: !!ops.layout, link: !!ops.insert, name: !!ops.insert, draft: !!ops.draft };
    host.send = function (t, extra) {
      var op = T.builderOp ? T.builderOp(t) : null, x = extra ? assign({}, extra) : {};
      try {
        if (op === 'undo') x.opResult = ops.canUndo && ops.undo ? ops.undo() : { ok: false, text: 'There is nothing to undo yet in this design.' };
        else if (op === 'redo') x.opResult = ops.canRedo && ops.redo ? ops.redo() : { ok: false, text: 'There is nothing to redo.' };
        else if ((op === 'link' || op === 'name') && ops.insert) x.opResult = ops.insert(op);
      } catch (e) { x.opResult = { ok: false, text: 'That did not work. Use the Add list on the left instead.' }; }
      var r = send0.call(host, t, x);
      if (!op && (ops.layout || ops.draft)) {   // a layout ask or a form brief: the skill answered, the builder shows the proposal
        Promise.resolve(r).then(function () {
          try {
            var w = MC.store.getState(), th = T.byKey(w, T.key(info)), last = th && th.turns[th.turns.length - 1];
            if (last && last.by === 'agent' && last.skillId === 'b-layout' && ops.layout) ops.layout(t);
            else if (last && last.by === 'agent' && last.skillId === 'b-form-draft' && ops.draft) ops.draft(t);
          } catch (e) { /* the thread already answered */ }
        });
      }
      return r;
    };
    var ask0 = cp.ask; cp.ask = function (t) { return host.send(t); };
    void ask0;
  };

  /* ======================= 2. the frame layer ======================= */
  var useState = React.useState, useRef = React.useRef, useLayoutEffect = React.useLayoutEffect, useEffect = React.useEffect;
  function anchorEl(root, part) {
    if (!root) return null;
    if (part && part !== 'root') {
      var q = String(part).replace(/"/g, '');
      var el = root.querySelector('[data-bid="' + q + '"]') || root.querySelector('[data-node-id="' + q + '"]') || root.querySelector('#st-n-' + q);
      if (el) return el;
    }
    return null;
  }
  function Rect(el) { var r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }

  // props: { agent, rootRef, stageSelector? }. Positions are measured after each commit (layout effect), kept in state, and only set again when they change.
  function FrameLayer(p) {
    var ag = p.agent, ms = useState(null), meas = ms[0], setMeas = ms[1], ref = useRef(null), last = useRef(''), cardRefs = useRef({});
    var po = useState(null), openPin = po[0], setOpenPin = po[1], CP = cp();
    function parts() {
      var o = {}; if (!ag) return o;
      Object.keys(ag.pending || {}).forEach(function (f) { o[ag.pending[f].item.part || ''] = 1; });
      (ag.pins || []).forEach(function (x) { o[x.part || ''] = 1; });
      if (ag.presence) o[ag.presence.part || ''] = 1;
      return o;
    }
    function measure() {
      var root = p.rootRef && p.rootRef.current, layer = ref.current, stage = root ? root.querySelector(p.stageSelector || '.st-center') : null;
      if (!root || !layer || !stage) return null;
      var lr = layer.getBoundingClientRect(), sr = stage.getBoundingClientRect(), m = { lt: Math.round(lr.top), ll: Math.round(lr.left), lr: Math.round(lr.right), lb: Math.round(lr.bottom), st: Math.round(sr.top), sl: Math.round(sr.left), sr: Math.round(sr.right), sb: Math.round(sr.bottom), a: {}, hh: {} };
      Object.keys(parts()).forEach(function (part) {
        var el = anchorEl(stage, part), r = el ? Rect(el) : { l: sr.left + 12, t: sr.top + 12, r: sr.left + 120, b: sr.top + 36, w: 108, h: 24 };
        m.a[part] = { l: Math.round(r.l - lr.left), t: Math.round(r.t - lr.top), r: Math.round(r.r - lr.left), b: Math.round(r.b - lr.top), w: Math.round(r.w), h: Math.round(r.h) };
      });
      Object.keys(cardRefs.current).forEach(function (f) { if (cardRefs.current[f]) m.hh[f] = cardRefs.current[f].offsetHeight; });
      // what a suggested change must not cover: the words and pictures of the frame (leaf elements), each with the part it belongs to
      m.ob = [];
      var all = stage.querySelectorAll('*'), n = 0;
      for (var i = 0; i < all.length && n < 120; i++) {
        var e = all[i]; if (e.children.length && !/^(IMG|SVG|CANVAS)$/i.test(e.tagName)) continue;
        if (e.closest && e.closest('.cpl-layer')) continue;
        var rr = e.getBoundingClientRect(), isPic = /^(IMG|SVG|CANVAS)$/i.test(e.tagName); if (rr.width < 8 || rr.height < 8) continue;
        if (!isPic) {   // words: the box of the text itself, not the whole row a block element spans
          if (!(e.textContent || '').trim()) continue;
          try { var rg = document.createRange(); rg.selectNodeContents(e); var tr = rg.getBoundingClientRect(); if (tr.width > 0 && tr.height > 0) rr = tr; } catch (e4) { /* keep the box */ }
        }
        m.ob.push({ l: Math.round(rr.left - lr.left), t: Math.round(rr.top - lr.top), r: Math.round(rr.right - lr.left), b: Math.round(rr.bottom - lr.top) }); n++;
      }
      return m;
    }
    function sync() { var m = measure(), j = JSON.stringify(m); if (j !== last.current) { last.current = j; setMeas(m); } }
    useLayoutEffect(sync);
    useEffect(function () {
      var raf = 0, on = function () { if (raf) return; raf = window.requestAnimationFrame(function () { raf = 0; sync(); }); };
      window.addEventListener('resize', on); document.addEventListener('scroll', on, true);
      var iv = window.setInterval(on, 600);   // frames reflow when text changes under them; cheap, and it only re-renders when a position moved
      return function () { window.removeEventListener('resize', on); document.removeEventListener('scroll', on, true); window.clearInterval(iv); if (raf) window.cancelAnimationFrame(raf); };
    }, []);
    var m = meas;
    if (!ag || !m) return h`<div className="cpl-layer" ref=${ref} aria-hidden="true"></div>`;
    var pins = ag.pins || [], cards = [];
    function at(part) { return m.a[part || ''] || { l: 12, t: 12, r: 120, b: 36, w: 108, h: 24 }; }
    var clip = 'inset(' + Math.max(0, m.st - m.lt) + 'px ' + Math.max(0, m.lr - m.sr) + 'px ' + Math.max(0, m.lb - m.sb) + 'px ' + Math.max(0, m.sl - m.ll) + 'px)';
    if (!ag.inline) Object.keys(ag.pending || {}).forEach(function (field) { cards.push({ field: field, x: ag.pending[field], a: at(ag.pending[field].item.part) }); });
    cards.forEach(function (c, i) { c.n = i + 1; });
    /* round 5: two or more waiting changes are a ledger in the pane; on the frame each is outlined and numbered, never a stack of cards over the email */
    var compact = !!ag.ledger && cards.length >= 2;
    cards.sort(function (x, y) { return x.a.t - y.a.t; });
    var edge = -1e9;
    if (!compact) cards.forEach(function (c) {
      var width = Math.max(250, Math.min(360, c.a.w)), L0 = m.sl - m.ll + 8, R0 = m.sr - m.ll - 8, hh = m.hh[c.field] || 130, left, top;
      var ob = (m.ob || []).filter(function (o) { return !(o.l >= c.a.l - 4 && o.r <= c.a.r + 4 && o.t >= c.a.t - 4 && o.b <= c.a.b + 4); });   // not the element's own words
      function hit(x, y) { var n = 0; ob.forEach(function (o) { var w = Math.min(x + width, o.r) - Math.max(x, o.l), v = Math.min(y + hh, o.b) - Math.max(y, o.t); if (w > 2 && v > 2) n += w * v; }); return n; }
      var T0 = m.st - m.lt + 4, B0 = m.sb - m.lt - hh - 8, cl = function (y) { return Math.max(T0, Math.min(y, B0)); }, midL = Math.max(L0, Math.min(c.a.l, R0 - width));
      var cand = [];
      if (R0 - c.a.r - 12 >= width) cand.push([c.a.r + 12, c.a.t]);                      // beside the element when there is room
      if (c.a.l - 12 - L0 >= width) cand.push([c.a.l - 12 - width, c.a.t]);
      var rightL = Math.max(L0, Math.min(c.a.r - width, R0 - width));
      cand.push([midL, c.a.t - hh - 8], [rightL, c.a.t - hh - 8], [midL, c.a.b + 8], [rightL, c.a.b + 8]);   // above it (left- or right-aligned), then just below
      if (c.a.h >= 60) cand.push([midL, c.a.t]);                                          // over its own words only when it is tall (its words are what changes)
      var best = null;
      cand.forEach(function (q) { var y = cl(q[1]), sc = hit(q[0], y) + (y !== q[1] ? 50 : 0); if (!best || sc < best.sc) best = { sc: sc, x: q[0], y: y }; });
      left = best.x; top = best.y;
      if (top < edge + 8) top = edge + 8;
      top = Math.max(m.st - m.lt + 4, Math.min(top, m.sb - m.lt - hh - 8));
      c.pos = { left: left, top: top, width: width }; edge = top + hh;
    });
    // a finding opens beside its pin (never over it), inside the canvas; below only when neither side has room
    function popStyle(pl, pt) {
      var spL = pl - (m.sl - m.ll), spR = (m.sr - m.ll) - (pl + 26), maxDy = (m.sb - m.lt) - 190 - pt;
      if (spL >= 266) return { right: 34, left: 'auto', top: Math.min(-4, maxDy) };
      if (spR >= 266) return { left: 34, right: 'auto', top: Math.min(-4, maxDy) };
      return { top: 32, right: -8 };
    }
    var rewriteLabel = T.shortRole ? T.shortRole('copy') : 'Agent';
    return h`<div className="cpl-layer" ref=${ref} style=${{ clipPath: clip }}>
      ${ag.presence && !ag.inline ? (function () { var a = at(ag.presence.part); return h`<div className="cpl-presence" style=${{ left: a.l - 4, top: a.t - 4, width: a.w + 8, height: a.h + 8, '--ag': ag.presence.color }} data-agent-for=${ag.presence.field}><span className="cpl-tag">${ag.presence.label}</span></div>`; })() : null}
      ${cards.map(function (c) {
        var it = c.x.item;
        if (compact) return h`<div key=${'c' + c.field} className="cpl-cardwrap"><div className="cpl-hl" style=${{ left: c.a.l - 3, top: c.a.t - 3, width: c.a.w + 6, height: c.a.h + 6, '--ag': ag.color }} data-pending=${c.field} data-part=${it.part || ''} aria-hidden="true"></div><span className="cpl-badge" style=${{ left: Math.max(m.sl - m.ll + 2, c.a.l - 12), top: Math.max(m.st - m.lt + 2, c.a.t - 12), '--ag': ag.color }} aria-hidden="true">${c.n}</span></div>`;
        return h`<div key=${'c' + c.field} className="cpl-cardwrap"><div className="cpl-hl" style=${{ left: c.a.l - 3, top: c.a.t - 3, width: c.a.w + 6, height: c.a.h + 6, '--ag': ag.color }} aria-hidden="true"></div>
          <div className="bld-pend cpl-card" role="group" aria-label=${'Suggested change to ' + it.label.toLowerCase()} data-pending=${c.field} data-part=${it.part || ''} ref=${function (el) { cardRefs.current[c.field] = el; }} style=${{ left: c.pos.left, top: c.pos.top, width: c.pos.width, '--ag': ag.color }}>
            <span className="bld-pend-tag">${rewriteLabel} suggests: ${it.label.toLowerCase()}</span>
            <div className="bld-pend-text">${CP && CP.ChangeText ? h`<${CP.ChangeText} before=${it.before} after=${it.after} />` : it.after}</div>
            <div className="bld-pend-acts"><button type="button" className="bld-pend-keep" onClick=${function () { ag.keep([c.field]); }} aria-label=${'Keep the change to ' + it.label.toLowerCase()}>Keep</button>
              <button type="button" className="bld-pend-drop" onClick=${function () { ag.drop([c.field]); }} aria-label=${'Drop the change to ' + it.label.toLowerCase()}>Drop</button></div></div></div>`;
      })}
      ${pins.map(function (x, pi) {
        var same = pins.slice(0, pi).filter(function (y) { return (y.part || '') === (x.part || ''); }).length;   // pins on one part sit side by side, not on top of each other
        var a = at(x.part), size = 26, left = Math.max(m.sl - m.ll + 2, Math.min(a.r - size / 2 - 2 - same * 30, m.sr - m.ll - size - 2)), top = Math.max(m.st - m.lt + 2, a.t - size / 2), on = openPin === x.key;
        return h`<div key=${'p' + x.key} className="cpl-pinwrap" style=${{ left: left, top: top }}>
          <button type="button" className=${cx('cpl-pin', 'is-' + x.severity, on && 'is-on')} data-pin=${x.n} aria-expanded=${on ? 'true' : 'false'} aria-label=${'Finding ' + x.n + ': ' + x.title} onClick=${function (e) { e.stopPropagation(); setOpenPin(on ? null : x.key); }}><span className="cpl-pin-n" aria-hidden="true">${x.n}</span></button>
          ${on ? h`<div className="cpl-pop" style=${popStyle(left, top)} role="group" aria-label=${'Finding ' + x.n} onKeyDown=${function (e) { if (e.key === 'Escape') { e.stopPropagation(); setOpenPin(null); } }}>
            <p className="cpl-pop-c">${x.category}</p><p className="cpl-pop-t"><b>${x.title}</b></p>${x.detail ? h`<p className="cpl-pop-d">${x.detail}</p>` : null}
            <div className="cpl-pop-a">${x.fix ? h`<button type="button" className="cpl-fix" onClick=${function (e) { e.stopPropagation(); ag.fixPin(x); setOpenPin(null); }}>${x.fixLabel || 'Fix it'}</button>` : null}
              <button type="button" className="cpl-dis" onClick=${function (e) { e.stopPropagation(); ag.dismissPin(x); setOpenPin(null); }}>Dismiss</button></div></div>` : null}</div>`;
      })}
    </div>`;
  }
  S.FrameLayer = FrameLayer;
  void useLayoutEffect;

  /* ======================= 3. the variants grid ======================= */
  // props: { agent, Frame, fprops, spec }: renders the real Frame once per version, read only
  function VariantGrid(p) {
    var v = p.agent && p.agent.variants; if (!v) return null;
    var noop = function () {};
    return h`<section className="cpv" id="cp-variants" aria-label=${v.title || 'Three versions'}>
      <header className="cpv-h"><h3>${v.title || 'Three versions'}</h3><button type="button" className="cpv-x" onClick=${function () { p.agent.dismissVariants(); }}>None of these</button></header>
      ${CP0() && CP0().noRealDifference(v.items) ? h`<p className="cpv-same">${CP0().NO_DIFF}</p>` : null}
      <ol className="cpv-l">${v.items.map(function (it, i) {
        var fields = p.fprops.fields;
        it.edits.forEach(function (e) { fields = T.setPath(fields, e.field, e.after); });
        var pr = CP0() && CP0().noRealDifference(v.items) ? null : it.predict;
        return h`<li key=${it.key} className="cpv-i" data-variant=${it.key}>
          <p className="cpv-t"><b>${it.label}</b></p>
          <div className="cpv-f" aria-hidden="true"><${p.Frame} ...${assign({}, p.fprops, { fields: fields, f: fields, selectedId: null, readOnly: true, onSelect: noop, onEditText: noop, agent: null })} /></div>
          <p className="cpv-d">${it.how}</p>
          ${pr ? h`<p className="cpv-p">Copy model score ${pr.score}${pr.delta ? ' (' + (pr.delta > 0 ? '+' : '') + pr.delta + ' vs now)' : ''}. An estimate, not a test.</p>` : null}
          <button type="button" className=${cx('cpv-use', 'k-btn', i === 0 ? 'k-btn--primary' : 'k-btn--secondary', 'k-btn--sm')} onClick=${function () { p.agent.pickVariant(it); }} aria-label=${'Use ' + it.label.toLowerCase()}>Use this one</button></li>`;
      })}</ol></section>`;
  }
  S.VariantGrid = VariantGrid;
})();
