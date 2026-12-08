/* Marketing Cloud - MC.studio.Canvas: the editing surface of the content studio. It draws the effective tree for one device
   (MC.studio.model.resolve) as live elements you can select, drag, reorder and edit in place. It never runs user HTML or scripts:
   a custom HTML block is shown as a labelled placeholder; the sandboxed preview (S2) draws the real output.
   Props: doc, device, zoom (number | 'fit'), selectedId, hiddenId, editingId, isLocked(id), onSelect(id), onStartEdit(id),
   onCommitText(id, kind, value), onStopEdit(), onDrop(payload, parentId, index), onMoveBy(id, delta), onAction(name, id). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  function Mo() { return S.model; }
  function h() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function Icon(p) { var I = MC.ui && MC.ui.Icon; return I ? h`<${I} name=${p.name} size=${p.size || 14} />` : null; }

  // What is being dragged right now ({ kind: 'new'|'module'|'move', ... }); drag payloads can't be read during dragover.
  S.dragging = null;

  function px(v) { return typeof v === 'number' ? v + 'px' : (v === undefined || v === '' ? undefined : String(v)); }
  function cssOf(n, extra) {
    var s = n.style || {}, o = {};
    if (s.padding !== undefined) o.padding = px(s.padding);
    if (s.margin !== undefined) o.margin = px(s.margin);
    if (s.background) o.background = s.background;
    if (s.color) o.color = s.color;
    if (s.fontSize) o.fontSize = s.fontSize + 'px';
    if (s.fontWeight) o.fontWeight = s.fontWeight;
    if (s.lineHeight) o.lineHeight = s.lineHeight;
    if (s.fontFamily) o.fontFamily = s.fontFamily;
    if (s.borderRadius !== undefined) o.borderRadius = px(s.borderRadius);
    if (s.width !== undefined && n.type !== 'image') o.width = px(s.width);
    if (extra) Object.keys(extra).forEach(function (k) { o[k] = extra[k]; });
    return o;
  }
  function alignOf(n) { return (n.style && n.style.align) || 'left'; }

  var NoGhost = null;
  // the caret sits after the last character (a suggestion only makes sense there)
  function caretAtEnd(el) {
    try { var s = window.getSelection(); if (!s || !s.rangeCount) return true; var r = s.getRangeAt(0); if (!r.collapsed || !el.contains(r.endContainer)) return false;
      var pre = document.createRange(); pre.selectNodeContents(el); pre.setStart(r.endContainer, r.endOffset); return pre.toString().replace(/\n$/, '').length === 0; } catch (e) { return true; }
  }
  function Editable(p) {
    var React = R(), ref = React.useRef(null), n = p.node, plain = p.plain, Tag = p.tag || 'div', done = React.useRef(false);
    /* ghost text (the shared MC.threads path): after a pause, a few faint words that finish what you typed; Tab takes them, Escape drops them. Only with Claude on. */
    var GC = S.builders && S.builders.GhostCtx; if (!NoGhost) NoGhost = React.createContext(null);
    var g = React.useContext(GC || NoGhost), gs = React.useState(''), ghost = gs[0], setGhost = gs[1], tok = React.useRef(0), timer = React.useRef(0);
    var gpath = g && g.on ? g.pathOf(n.id) : '';
    React.useEffect(function () { return function () { tok.current++; window.clearTimeout(timer.current); }; }, []);
    function typed() {
      setGhost(''); tok.current++; window.clearTimeout(timer.current);
      var el = ref.current; if (!gpath || !el) return;
      var my = tok.current, val = el.textContent.replace(/\s+/g, ' ').trim();
      if (Array.from(val).length < 12) return;
      timer.current = window.setTimeout(function () {
        var e2 = ref.current; if (!e2 || tok.current !== my || !caretAtEnd(e2)) return;
        g.suggest(gpath, val).then(function (c) { if (tok.current === my && c) setGhost(c); });
      }, 800);
    }
    React.useEffect(function () {
      var el = ref.current; if (!el) return;
      if (plain) el.textContent = p.value; else el.innerHTML = Mo().sanitiseInline(p.value);
      el.focus();
      try { var r = document.createRange(); r.selectNodeContents(el); r.collapse(false); var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); } catch (e) { /* no selection API */ }
    }, []);
    function commit() {
      if (done.current) return; done.current = true;
      var el = ref.current, v = el ? (plain ? el.textContent.replace(/\s+/g, ' ').trim() : Mo().sanitiseInline(el.innerHTML)) : p.value;
      p.onCommit(v);
    }
    return h`<${Tag} ref=${ref} className="st-editing" contentEditable="true" suppressContentEditableWarning=${true} role="textbox" aria-label=${p.label} aria-multiline=${plain ? 'false' : 'true'}
      style=${p.style} data-st-edit=${n.id} data-ghost=${ghost || undefined}
      aria-description=${ghost ? 'Suggestion: ' + ghost + '. Press Tab to accept, Escape to dismiss.' : undefined}
      onInput=${typed}
      onBlur=${function (e) { if (e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.st-fmt')) return; commit(); }}
      onClick=${function (e) { e.stopPropagation(); }}
      onPaste=${function (e) { e.preventDefault(); var t = (e.clipboardData || window.clipboardData).getData('text/plain'); document.execCommand('insertText', false, plain ? t.replace(/\s+/g, ' ') : t); }}
      onKeyDown=${function (e) {
        e.stopPropagation();
        if (e.key === 'Tab' && !e.shiftKey && ghost) { e.preventDefault(); var t = ghost; setGhost(''); tok.current++; document.execCommand('insertText', false, t); if (g) g.accept(gpath, t); return; }
        if (e.key === 'Escape' && ghost) { e.preventDefault(); setGhost(''); tok.current++; return; }
        if (e.key === 'Escape') { e.preventDefault(); done.current = true; p.onCancel(); }
        else if (e.key === 'Enter' && (plain || e.metaKey || e.ctrlKey)) { e.preventDefault(); ref.current.blur(); }
      }} />`;
  }

  function assetImg(n, style) {
    var p = n.props, A = MC.assets;
    if (p.imageId && MC.ui && MC.ui.Scene) return h`<${MC.ui.Scene} imageId=${p.imageId} title=${str(p.alt) || 'Picture'} style=${style} />`;
    if (p.imageId && A && A.img) return A.img(MC.html, { imageId: p.imageId, style: style }, str(p.alt) || 'Picture');
    if (/^https:\/\//.test(str(p.src))) return h`<img src=${p.src} alt=${str(p.alt)} style=${style} referrerPolicy="no-referrer" />`;
    return h`<span className="st-img-missing" style=${style}>Choose a picture</span>`;
  }

  function Node(p) {
    var n = p.node, ctx = p.ctx, sel = ctx.selectedId === n.id, locked = ctx.isLocked(n.id), editing = ctx.editingId === n.id;
    var st = n.style || {}, kids = n.children || [], pr = n.props || {};
    var body = null, own = {}, tag = 'div';
    function text(kind, value, tagName, style, plain) {
      if (editing && !locked) return h`<${Editable} node=${n} tag=${tagName} plain=${plain} value=${value} style=${style} label=${Mo().TYPES[n.type].label}
        onCommit=${function (v) { ctx.onCommitText(n.id, kind, v); }} onCancel=${ctx.onStopEdit} />`;
      return plain ? h`<${tagName} style=${style}>${value}<//>` : h`<${tagName} style=${style} dangerouslySetInnerHTML=${{ __html: Mo().sanitiseInline(value) }} />`;
    }
    if (n.type === 'section') {
      body = kids.length ? kids.map(function (c) { return h`<${Node} key=${c.id} node=${c} ctx=${ctx} />`; }) : h`<p className="st-empty">${n.id === 'root' ? 'Empty design. Add a block from the left, or pick a starting point.' : 'Empty section. Drop a block here.'}</p>`;
      own = cssOf(n);
    } else if (n.type === 'columns') {
      var stacked = (pr.stack === 'phone' && ctx.device === 'phone') || (pr.stack === 'tablet' && ctx.device !== 'desktop');
      own = cssOf(n, { display: 'flex', flexDirection: stacked ? 'column' : 'row', gap: (pr.gap || 0) + 'px' });
      body = kids.map(function (c) { return h`<${Node} key=${c.id} node=${c} ctx=${ctx} stacked=${stacked} />`; });
    } else if (n.type === 'column') {
      var pct = typeof st.width === 'string' && /%$/.test(st.width) ? parseFloat(st.width) : null;
      own = cssOf(n, { flex: p.stacked ? '0 0 auto' : (pct ? pct + ' 1 0' : (typeof st.width === 'number' ? '0 0 ' + st.width + 'px' : '1 1 0')), width: p.stacked ? '100%' : undefined, minWidth: 0 });
      body = kids.length ? kids.map(function (c) { return h`<${Node} key=${c.id} node=${c} ctx=${ctx} />`; }) : h`<p className="st-empty">Drop a block here.</p>`;
    } else if (n.type === 'heading') {
      var lv = Math.max(1, Math.min(4, pr.level | 0 || 2));
      own = cssOf(n, { textAlign: alignOf(n) });
      body = text('html', str(pr.html), 'h' + lv, { margin: 0, font: 'inherit', textAlign: 'inherit', color: 'inherit', fontFamily: 'inherit', lineHeight: 'inherit', fontSize: 'inherit', fontWeight: 'inherit' }, false);
    } else if (n.type === 'text') {
      own = cssOf(n, { textAlign: alignOf(n) });
      body = text('html', str(pr.html), 'div', { margin: 0 }, false);
    } else if (n.type === 'button') {
      own = { textAlign: alignOf(n), padding: '0 0 12px' };
      var bs = cssOf(n, { display: 'inline-block', padding: px(st.padding || '12px 24px'), textDecoration: 'none', padding0: undefined }); delete bs.padding0;
      body = editing && !locked ? text('label', str(pr.label), 'span', bs, true) : h`<span className="st-btn" style=${bs}>${str(pr.label) || 'Button'}</span>`;
      if (!editing) own.padding = '0 0 12px';
    } else if (n.type === 'image') {
      var al = alignOf(n), w = st.width !== undefined ? px(st.width) : '100%';
      own = { padding: px(st.padding) || '0 0 12px', textAlign: al };
      body = h`<span style=${{ display: 'block', width: w, margin: al === 'center' ? '0 auto' : (al === 'right' ? '0 0 0 auto' : '0'), borderRadius: px(st.borderRadius) }}>${assetImg(n, { display: 'block', width: '100%', height: 'auto', borderRadius: px(st.borderRadius) || 0 })}</span>`;
    } else if (n.type === 'spacer') {
      own = { height: (pr.height || 0) + 'px', background: 'transparent' };
      body = h`<span className="st-spacer-tag num">${pr.height || 0} px</span>`;
    } else if (n.type === 'divider') {
      own = { padding: px(st.padding) || '8px 0' };
      body = h`<hr style=${{ border: 0, borderTop: '1px solid ' + (st.color || '#B4C0B5'), margin: 0 }} />`;
    } else if (n.type === 'product') {
      var prod = MC.copy && MC.copy.productOf && pr.productId ? MC.copy.productOf(pr.productId) : null;
      own = cssOf(n);
      body = h`<div className="st-card"><strong>${prod ? prod.name : 'Choose a product'}</strong>${prod && pr.showPrice !== false && prod.price ? h`<span className="num"> $${prod.price}</span>` : null}<small>Name, picture and price come from your products.</small></div>`;
    } else if (n.type === 'offer') {
      own = cssOf(n, { textAlign: alignOf(n) });
      body = text('offer', str(pr.text), 'div', { margin: 0 }, true);
    } else if (n.type === 'html' && (pr.form || pr.grid)) {   /* P9-C: a site page's form and product list are drawn for real in the canvas (data, not markup) */
      own = {};
      body = pr.form ? h`<div className="st-realform" aria-label="The form as visitors see it">${(pr.form.fields || []).map(function (f, i) { return h`<div key=${i} className="st-rf-f"><span className="st-rf-l">${f.label}${f.required ? '' : ' (optional)'}</span>${f.options && f.options.length ? h`<span className="st-rf-o">${f.options.join('  ·  ')}</span>` : h`<span className=${'st-rf-i' + (f.tall ? ' is-tall' : '')}>${f.placeholder || ''}</span>`}</div>`; })}${pr.form.consent ? h`<p className="st-rf-c"><span className="st-rf-b"></span>${pr.form.consent}</p>` : null}<span className="st-rf-s">${pr.form.submit}</span></div>`
        : h`<div className="st-rf-grid">${pr.grid.map(function (g, i) { return h`<div key=${i} className="st-rf-card"><strong>${g.name}</strong>${typeof g.price === 'number' ? h`<span>${'$' + g.price.toFixed(2)}</span>` : null}</div>`; })}</div>`;
    } else if (n.type === 'html') {
      own = {};
      body = h`<div className="st-code"><b>Custom HTML</b><code>${str(pr.html).replace(/\s+/g, ' ').slice(0, 90)}</code><small>Shown in the sandboxed preview, never here.</small></div>`;
    } else if (n.type === 'form') {
      own = cssOf(n);
      body = S.onsite && S.onsite.FormBlock ? h`<${S.onsite.FormBlock} formId=${str(pr.formId)} world=${ctx.world} doc=${ctx.doc} />` : h`<div className="st-card"><strong>Form</strong></div>`;
    } else if (n.type === 'block') {
      var blk = MC.content && MC.content.block ? MC.content.block(ctx.world, pr.blockId) : null;
      own = cssOf(n);
      body = h`<div className="st-card"><strong>${blk ? MC.content.KIND_LABEL[blk.kind] : 'Library block'}</strong><span>${blk ? MC.content.textOf(blk) : 'Pick a block from the library.'}</span></div>`;
    }
    var canEditText = ['heading', 'text', 'button', 'offer'].indexOf(n.type) >= 0 && !locked;
    function hoverOn(e) { e.stopPropagation(); if (ctx.hoverId !== n.id) ctx.setHover(n.id); }
    var tagName = n.id === 'root' ? 'div' : 'div';
    return h`<${tagName} className=${cx('st-n', 'st-n--' + n.type, sel && 'is-sel', ctx.hoverId === n.id && !sel && 'is-hover', n.hidden && 'is-hidden', locked && 'is-locked', ctx.drop && ctx.drop.parentId === n.id && ctx.drop.mode === 'inside' && 'is-drop')}
      style=${own} data-node-id=${n.id} id=${'st-n-' + n.id}
      onClick=${function (e) { e.stopPropagation(); ctx.onSelect(n.id); }}
      onDoubleClick=${function (e) { if (canEditText) { e.stopPropagation(); ctx.onStartEdit(n.id); } }}
      onMouseOver=${hoverOn} onMouseLeave=${function () { ctx.setHover(null); }}
      onDragOver=${function (e) { ctx.onDragOver(e, n); }}>
      ${sel && n.id !== 'root' && !editing && !ctx.readonly ? h`<${Tag} ctx=${ctx} node=${n} locked=${locked} />` : null}
      ${n.hidden ? h`<span className="st-hidden-tag">Hidden</span>` : null}
      ${body}
    <//>`;
  }

  function Tag(p) {
    var n = p.node, ctx = p.ctx, locked = p.locked, name = Mo().label(n);
    function b(label, icon, act, extra) { return h`<button type="button" className="st-tag-btn" aria-label=${label} title=${label} onMouseDown=${function (e) { e.preventDefault(); }} onClick=${function (e) { e.stopPropagation(); ctx.onAction(act, n.id); }} ...${extra || {}}><${Icon} name=${icon} /></button>`; }
    return h`<div className="st-tag" onClick=${function (e) { e.stopPropagation(); }} role="toolbar" aria-label=${'Actions for ' + name}>
      ${locked ? h`<${Icon} name="lock" />` : h`<span className="st-tag-grip" draggable="true" title="Drag to move" aria-hidden="true"
        onDragStart=${function (e) { S.dragging = { kind: 'move', id: n.id, type: n.type }; try { e.dataTransfer.setData('text/plain', n.id); e.dataTransfer.effectAllowed = 'move'; } catch (x) { /* ignore */ } }}
        onDragEnd=${function () { S.dragging = null; ctx.clearDrop(); }}>⋮⋮</span>`}
      <span className="st-tag-name">${name}</span>
      ${locked ? null : h`${b('Select the block around it', 'arrow-up', 'parent')}${b('Move up (Alt+Up)', 'chevron-up', 'up')}${b('Move down (Alt+Down)', 'chevron-down', 'down')}${b('Duplicate', 'copy', 'duplicate')}${b('Delete', 'trash', 'delete')}`}
    </div>`;
  }

  // Where a drag would land when the pointer is over node n: { parentId, index, mode, ref } or null.
  function targetFor(doc, n, e, drag) {
    var M = Mo(), el = e.currentTarget, r = el.getBoundingClientRect(), mid = r.top + r.height / 2, after = e.clientY > mid;
    var parent = M.parentOf(doc, n.id), parentId, index, mode = 'line', refId = n.id;
    var edge = Math.min(10, r.height / 4), nearEdge = e.clientY - r.top < edge || r.bottom - e.clientY < edge;
    if (M.isContainer(n.type) && n.type !== 'columns' && !(parent && nearEdge && n.id !== 'root')) {
      parentId = n.id; mode = 'inside';
      index = (n.children || []).length ? (after ? n.children.length : 0) : 0;
      if ((n.children || []).length) { mode = 'line'; refId = n.children[after ? n.children.length - 1 : 0].id; }
    } else if (parent) { parentId = parent.parent.id; index = parent.index + (after ? 1 : 0); }
    else return null;
    // climb until the dragged type is allowed there
    var guard = 0;
    while (guard++ < 10) {
      var pn = M.find(doc, parentId);
      if (pn && M.canContain(pn.type, drag.type) && !(drag.kind === 'move' && M.contains(M.find(doc, drag.id), parentId))) break;
      var up = M.parentOf(doc, parentId);
      if (!up) return null;
      refId = parentId; mode = 'line'; parentId = up.parent.id; index = up.index + (after ? 1 : 0);
    }
    if (drag.kind === 'move') { var from = M.parentOf(doc, drag.id); if (from && from.parent.id === parentId && (index === from.index || index === from.index + 1)) return { parentId: parentId, index: index, mode: mode, refId: refId, noop: true }; }
    return { parentId: parentId, index: index, mode: mode, refId: refId, after: after };
  }

  function Canvas(p) {
    var React = R(), doc = p.doc, M = Mo();
    var hs = React.useState(null), hoverId = hs[0], setHover = hs[1];
    var ds = React.useState(null), drop = ds[0], setDrop = ds[1];
    var ws = React.useState(0), avail = ws[0], setAvail = ws[1];
    var stage = React.useRef(null), inner = React.useRef(null), frame = React.useRef(null);
    var world = MC.hooks.useSelect(function (x) { return x; });
    var eff = React.useMemo(function () { return M.resolve(doc, p.device, { keepHidden: true }); }, [doc, p.device]);
    var fw = M.frameWidth(doc, p.device);
    React.useEffect(function () {
      var el = stage.current; if (!el) return undefined;
      function m() { setAvail(el.clientWidth - 48); }
      m();
      var ro = typeof ResizeObserver === 'function' ? new ResizeObserver(m) : null;
      if (ro) ro.observe(el); else window.addEventListener('resize', m);
      return function () { if (ro) ro.disconnect(); else window.removeEventListener('resize', m); };
    }, []);
    var fit = avail > 0 ? Math.min(1, avail / fw) : 1, zoom = p.zoom === 'fit' || !p.zoom ? fit : p.zoom;
    function geometry(refId, t) {
      var el = document.getElementById('st-n-' + refId), box = inner.current;
      if (!el || !box) return null;
      var r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
      if (t.mode === 'inside') return { top: r.top - b.top, left: r.left - b.left, width: r.width, height: r.height };
      var y = t.after === false ? r.top : r.bottom;
      if (t.refId === t.parentId) y = r.top;
      return { top: y - b.top - 1, left: r.left - b.left, width: r.width, height: 3 };
    }
    var ctx = {
      doc: doc, world: world, device: p.device, selectedId: p.selectedId, editingId: p.editingId, hoverId: hoverId, setHover: setHover, drop: drop,
      readonly: !!p.readonly, isLocked: p.isLocked, onSelect: p.onSelect, onStartEdit: p.onStartEdit, onCommitText: p.onCommitText, onStopEdit: p.onStopEdit, onAction: p.onAction,
      clearDrop: function () { setDrop(null); },
      onDragOver: function (e, n) {
        var d = S.dragging; if (!d) return;
        e.preventDefault(); e.stopPropagation();
        var t = targetFor(doc, n, e, d);
        if (!t || (t.parentId && p.isLocked(t.parentId))) { setDrop(null); try { e.dataTransfer.dropEffect = 'none'; } catch (x) { /* ignore */ } return; }
        try { e.dataTransfer.dropEffect = d.kind === 'move' ? 'move' : 'copy'; } catch (x) { /* ignore */ }
        var g = t.noop ? null : geometry(t.refId, t);
        var next = g ? { parentId: t.parentId, index: t.index, mode: t.mode, g: g } : null;
        setDrop(function (cur) { return cur && next && cur.parentId === next.parentId && cur.index === next.index && cur.mode === next.mode && Math.abs(cur.g.top - next.g.top) < 1 ? cur : next; });
      }
    };
    function onDrop(e) {
      e.preventDefault();
      var d = S.dragging, t = drop; setDrop(null); S.dragging = null;
      if (d && t) p.onDrop(d, t.parentId, t.index);
    }
    var devW = fw;
    return h`<div className="st-stage" ref=${stage} onClick=${function () { p.onSelect(null); }}
        onDragLeave=${function (e) { if (!e.currentTarget.contains(e.relatedTarget)) setDrop(null); }} onDrop=${onDrop} onDragOver=${function (e) { if (S.dragging) e.preventDefault(); }}>
      <div className="st-stage-in" ref=${inner}>
        <div className=${cx('st-frame', 'st-frame--' + doc.kind, 'is-' + p.device)} ref=${frame} data-device=${p.device}
          style=${{ width: devW + 'px', zoom: zoom, background: doc.settings.background || 'transparent' }} aria-label=${'Design on ' + p.device}>
          <${Node} node=${eff.root} ctx=${ctx} />
        </div>
        ${drop ? h`<div className=${cx('st-drop', drop.mode === 'inside' && 'is-inside')} style=${{ top: drop.g.top, left: drop.g.left, width: drop.g.width, height: drop.g.height }} aria-hidden="true"></div>` : null}
      </div>
    </div>`;
  }
  S.Canvas = Canvas;
  S.fitZoom = function (avail, w) { return Math.min(1, avail / w); };
})();
