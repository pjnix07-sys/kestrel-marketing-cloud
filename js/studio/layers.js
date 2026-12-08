/* Marketing Cloud - MC.studio.Layers: the layers panel (a tree of the design's blocks) with select, hide, lock, rename and drag reorder.
   Props: doc, selectedId, isLocked(id), onSelect(id), onPatch(id, patch) (hidden, locked, name), onMove(id, parentId, index). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  function Mo() { return S.model; }
  function h() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  var ICON = { section: 'layers', columns: 'split', column: 'layers', heading: 'edit', text: 'content', image: 'image', button: 'target', spacer: 'minus', divider: 'minus', product: 'tag', offer: 'gift', html: 'web', block: 'copy', form: 'content' };
  function Icon(p) { var I = MC.ui && MC.ui.Icon; return I ? h`<${I} name=${p.name} size=${p.size || 14} />` : null; }

  function Layers(p) {
    var React = R(), M = Mo(), doc = p.doc;
    var cs = React.useState({}), closed = cs[0], setClosed = cs[1];
    var rs = React.useState(null), renaming = rs[0], setRenaming = rs[1];
    var ds = React.useState(null), drop = ds[0], setDrop = ds[1];
    var rows = [];
    (function go(n, depth) {
      rows.push({ n: n, depth: depth });
      if ((n.children || []).length && !closed[n.id]) n.children.forEach(function (c) { go(c, depth + 1); });
    })(doc.root, 0);
    function rowDrop(e, row) {
      var d = S.dragging; if (!d || d.kind !== 'move') return null;
      var r = e.currentTarget.getBoundingClientRect(), y = (e.clientY - r.top) / r.height, n = row.n, at = M.parentOf(doc, n.id), mode;
      if (M.isContainer(n.type) && y > 0.28 && y < 0.72 && M.canContain(n.type, d.type)) mode = 'in'; else mode = y < 0.5 ? 'before' : 'after';
      var parentId, index;
      if (mode === 'in') { parentId = n.id; index = (n.children || []).length; }
      else if (at) { parentId = at.parent.id; index = at.index + (mode === 'after' ? 1 : 0); } else return null;
      var pn = M.find(doc, parentId), mv = M.find(doc, d.id);
      if (!pn || !mv || !M.canContain(pn.type, mv.type) || M.contains(mv, parentId) || p.isLocked(parentId)) return null;
      return { id: n.id, mode: mode, parentId: parentId, index: index };
    }
    // roving tabindex: the selected row is the one tab stop; with nothing selected (or the selection folded away) the first row is, so the tree can always be reached
    var tabId = rows.some(function (r) { return r.n.id === p.selectedId; }) ? p.selectedId : rows[0].n.id;
    function onKey(e, row, i) {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === 'Home' && rows[0]) { e.preventDefault(); p.onSelect(rows[0].n.id); focusRow(rows[0].n.id); return; }
      if (e.key === 'End' && rows.length) { e.preventDefault(); var last = rows[rows.length - 1].n.id; p.onSelect(last); focusRow(last); return; }
      if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); p.onSelect(row.n.id); return; }
      if (e.key === 'ArrowDown' && rows[i + 1]) { e.preventDefault(); p.onSelect(rows[i + 1].n.id); focusRow(rows[i + 1].n.id); }
      else if (e.key === 'ArrowUp' && rows[i - 1]) { e.preventDefault(); p.onSelect(rows[i - 1].n.id); focusRow(rows[i - 1].n.id); }
      else if (e.key === 'ArrowRight' && row.n.children && row.n.children.length) { e.preventDefault(); setClosed(Object.assign({}, closed, (function () { var o = {}; o[row.n.id] = false; return o; })())); }
      else if (e.key === 'ArrowLeft' && row.n.children && row.n.children.length) { e.preventDefault(); setClosed(Object.assign({}, closed, (function () { var o = {}; o[row.n.id] = true; return o; })())); }
      else if (e.key === 'F2' && row.n.id !== 'root' && !p.isLocked(row.n.id)) { e.preventDefault(); setRenaming(row.n.id); }
    }
    function focusRow(id) { setTimeout(function () { var el = document.getElementById('st-layer-' + id); if (el) el.focus(); }, 0); }
    return h`<div className="st-layers" role="tree" aria-label="Layers">
      ${rows.map(function (row, i) {
        var n = row.n, sel = p.selectedId === n.id, locked = p.isLocked(n.id), kids = (n.children || []).length, isDrop = drop && drop.id === n.id, name = M.label(n);
        return h`<div key=${n.id} id=${'st-layer-' + n.id} role="treeitem" aria-selected=${sel ? 'true' : 'false'} aria-level=${row.depth + 1} aria-expanded=${kids ? (closed[n.id] ? 'false' : 'true') : null} tabIndex=${n.id === tabId ? 0 : -1}
          className=${cx('st-layer', sel && 'is-sel', n.hidden && 'is-hidden', locked && 'is-locked', isDrop && 'drop-' + drop.mode)} style=${{ paddingLeft: 6 + row.depth * 14 + 'px' }}
          onClick=${function () { p.onSelect(n.id); }} onKeyDown=${function (e) { onKey(e, row, i); }}
          draggable=${n.id !== 'root' && !locked && renaming !== n.id ? 'true' : 'false'}
          onDragStart=${function (e) { S.dragging = { kind: 'move', id: n.id, type: n.type }; try { e.dataTransfer.setData('text/plain', n.id); e.dataTransfer.effectAllowed = 'move'; } catch (x) { /* ignore */ } }}
          onDragEnd=${function () { S.dragging = null; setDrop(null); }}
          onDragOver=${function (e) { if (!S.dragging) return; var t = rowDrop(e, row); if (!t) { setDrop(null); return; } e.preventDefault(); setDrop(t); }}
          onDragLeave=${function () { setDrop(null); }}
          onDrop=${function (e) { var t = rowDrop(e, row); setDrop(null); if (t) { e.preventDefault(); var d = S.dragging; S.dragging = null; p.onMove(d.id, t.parentId, t.index); } }}>
          ${kids ? h`<button type="button" className="st-layer-twist" aria-label=${(closed[n.id] ? 'Expand ' : 'Collapse ') + name} tabIndex="-1" onClick=${function (e) { e.stopPropagation(); var o = Object.assign({}, closed); o[n.id] = !closed[n.id]; setClosed(o); }}><${Icon} name=${closed[n.id] ? 'chevron-right' : 'chevron-down'} size=${12} /></button>` : h`<span className="st-layer-twist"></span>`}
          <span className="st-layer-ico" aria-hidden="true"><${Icon} name=${ICON[n.type] || 'layers'} /></span>
          ${renaming === n.id ? h`<input className="st-layer-input" autoFocus aria-label="Layer name" defaultValue=${n.name || ''} placeholder=${M.TYPES[n.type].label}
              onClick=${function (e) { e.stopPropagation(); }} onBlur=${function (e) { p.onPatch(n.id, { name: e.target.value }); setRenaming(null); }}
              onKeyDown=${function (e) { e.stopPropagation(); if (e.key === 'Enter') e.target.blur(); else if (e.key === 'Escape') { e.target.value = n.name || ''; e.target.blur(); } }} />`
            : h`<span className="st-layer-name" onDoubleClick=${function () { if (n.id !== 'root' && !locked) setRenaming(n.id); }}>${name}${n.module ? h`<small className="st-layer-mod">saved</small>` : null}</span>`}
          ${n.id === 'root' ? null : h`<span className="st-layer-acts">
            <button type="button" className=${cx('st-layer-btn', n.hidden && 'is-on')} aria-label=${(n.hidden ? 'Show ' : 'Hide ') + name} aria-pressed=${n.hidden ? 'true' : 'false'} tabIndex="-1" disabled=${locked && !n.hidden}
              onClick=${function (e) { e.stopPropagation(); p.onPatch(n.id, { hidden: !n.hidden }); }}><${Icon} name=${n.hidden ? 'x-circle' : 'eye'} /></button>
            <button type="button" className=${cx('st-layer-btn', (n.locked || n.lock) && 'is-on')} aria-label=${(n.locked ? 'Unlock ' : 'Lock ') + name} aria-pressed=${n.locked || n.lock ? 'true' : 'false'} tabIndex="-1" disabled=${!!n.lock && !p.canBrand}
              title=${n.lock ? 'Locked by the brand' : null} onClick=${function (e) { e.stopPropagation(); if (!n.lock) p.onPatch(n.id, { locked: !n.locked }); }}><${Icon} name=${n.locked || n.lock ? 'lock' : 'unlock'} /></button></span>`}
        </div>`;
      })}
    </div>`;
  }
  S.Layers = Layers;
})();
