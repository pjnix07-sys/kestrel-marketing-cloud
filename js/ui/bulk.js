/* Marketing Cloud - bulk selection UI (Phase 7 lane N4, D14). Pairs with js/core/bulk.js (bulk/apply, bulk/undo).
   MC.bulk.useSelection(kind)        -> {ids, has(id), toggle(id,on), set(ids,on), clear(), count}; kept per list while the page is open
   MC.bulk.useShowArchived(coll)     -> [show, setShow]; MC.bulk.visible(world, coll, id, show) hides archived rows by default
   MC.ui.BulkPick                    a labelled checkbox for card lists (DataTable gets the same through its `selection` prop)
   MC.ui.BulkBar {kind, ids, onClear, onDone}   the action bar: operations for that list, one plain result sentence, ONE Undo for the batch.
   Every press is the logged action bulk/apply; Undo is bulk/undo (also offered as a toast). Skipped items are named with the reason. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.ui = MC.ui || {};
  var B = MC.bulk = MC.bulk || {};
  function R() { return window.React; }
  function H() { return MC.html; }

  var sel = {}, subs = [];
  function emit() { subs.slice().forEach(function (f) { try { f(); } catch (e) { /* subscriber failed */ } }); }
  B.useSelection = function (kind) {
    var React = R(), st = React.useState(0), setN = st[1];
    React.useEffect(function () { var f = function () { setN(function (n) { return n + 1; }); }; subs.push(f); return function () { var i = subs.indexOf(f); if (i >= 0) subs.splice(i, 1); }; }, []);
    var ids = sel[kind] || [];
    return {
      ids: ids, count: ids.length,
      has: function (id) { return ids.indexOf(id) >= 0; },
      toggle: function (id, on) { var cur = sel[kind] || []; sel[kind] = on ? (cur.indexOf(id) >= 0 ? cur : cur.concat([id])) : cur.filter(function (x) { return x !== id; }); emit(); },
      set: function (list, on) { var cur = sel[kind] || []; sel[kind] = on ? cur.concat(list.filter(function (x) { return cur.indexOf(x) < 0; })) : cur.filter(function (x) { return list.indexOf(x) < 0; }); emit(); },
      clear: function () { sel[kind] = []; emit(); },
      prune: function (valid) { var cur = sel[kind] || [], keep = cur.filter(function (x) { return valid.indexOf(x) >= 0; }); if (keep.length !== cur.length) { sel[kind] = keep; emit(); } }
    };
  };
  var showArch = {};
  B.useShowArchived = function (coll) {
    var React = R(), st = React.useState(!!showArch[coll]);
    return [st[0], function (v) { showArch[coll] = !!v; st[1](!!v); }];
  };
  B.visible = function (world, coll, id, show) { return show || !B.isArchived(world, coll, id); };

  B.BulkPick = function BulkPick(p) {
    var html = H();
    return html`<label className="bk-pick"><input type="checkbox" checked=${!!p.checked} aria-label=${p.label} onChange=${function (e) { p.onChange(e.target.checked); }} /></label>`;
  };
  MC.ui.BulkPick = B.BulkPick;

  function BulkBar(p) {
    var html = H(), React = R(), U = MC.ui;
    var Btn = U.Button;
    var k = B.KINDS[p.kind], ids = p.ids || [];
    var ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var ts = React.useState(''), tag = ts[0], setTag = ts[1];
    if (!k) return null;
    function run(op) {
      var r = MC.store.dispatch({ type: 'bulk/apply', payload: { kind: p.kind, op: op, ids: ids.slice(), tag: tag } });
      if (!r || !r.ok) { setMsg({ tone: 'crit', text: (r && r.error) || 'That didn’t work.' }); return; }
      var info = r.info || {};
      var text = (info.text || 'Done') + (info.skipped && info.skipped.length ? '. Skipped ' + info.skipped.length + ': ' + info.skipped.slice(0, 2).map(function (s) { return s.name + ' (' + s.why + ')'; }).join('; ') + (info.skipped.length > 2 ? ' and ' + (info.skipped.length - 2) + ' more' : '') : '') + '.';
      setMsg({ tone: 'good', text: text, batchId: info.batchId });
      if (MC.a11y) MC.a11y.announce(text);
      try { MC.uiStore.addToast({ text: text, tone: 'good', actions: [{ label: 'Undo', kind: 'dispatch', action: { type: 'bulk/undo', payload: { batchId: info.batchId } } }] }); } catch (e) { /* no shell */ }
      if (p.onDone) p.onDone(info);
      if (op !== 'tag' && op !== 'untag') p.onClear();
    }
    function undo() {
      var r = MC.store.dispatch({ type: 'bulk/undo', payload: { batchId: msg.batchId } });
      var t = r && r.ok ? 'Put back' + (r.info && r.info.stuck ? '; ' + r.info.stuck + ' had changed since and stayed as they are' : '') + '.' : 'Couldn’t undo: ' + ((r && r.error) || 'it changed again.');
      setMsg({ tone: r && r.ok ? 'good' : 'crit', text: t });
      if (MC.a11y) MC.a11y.announce(t);
    }
    var tagOps = k.ops.indexOf('tag') >= 0;
    var n = ids.length;
    if (!n && !msg) return null;
    return html`<div className="bk-bar" role="region" aria-label=${'Actions for selected ' + k.many} id=${'bk-bar-' + p.kind}>
      ${n ? html`<span className="bk-bar-count" id=${'bk-count-' + p.kind}>${n + ' selected'}</span>` : null}
      ${n ? k.ops.filter(function (o) { return o !== 'tag' && o !== 'untag'; }).map(function (o) {
        return html`<${Btn} key=${o} size="sm" kind=${o === 'approve' ? 'primary' : 'secondary'} id=${'bk-' + p.kind + '-' + o} onClick=${function () { run(o); }}>${B.OP_LABEL[o]}<//>`;
      }) : null}
      ${n && tagOps ? html`<span className="bk-bar-tag">
        <label className="k-sr" htmlFor=${'bk-tag-' + p.kind}>Tag</label>
        <input id=${'bk-tag-' + p.kind} className="k-input" type="text" maxLength="24" placeholder="Tag" value=${tag} onChange=${function (e) { setTag(e.target.value); }} />
        <${Btn} size="sm" kind="secondary" id=${'bk-' + p.kind + '-tag'} disabled=${!tag.trim()} onClick=${function () { run('tag'); }}>Add tag<//>
        <${Btn} size="sm" kind="ghost" id=${'bk-' + p.kind + '-untag'} disabled=${!tag.trim()} onClick=${function () { run('untag'); }}>Remove tag<//></span>` : null}
      ${n ? html`<${Btn} size="sm" kind="ghost" id=${'bk-' + p.kind + '-clear'} onClick=${function () { p.onClear(); setMsg(null); }}>Clear<//>` : null}
      ${msg ? html`<p className=${'app-msg app-msg--' + msg.tone} role="status" id=${'bk-msg-' + p.kind} style=${{ margin: 0, flexBasis: '100%' }}>${msg.text} ${msg.batchId && msg.tone === 'good' ? html`<${Btn} size="sm" kind="ghost" id=${'bk-' + p.kind + '-undo'} onClick=${undo}>Undo<//>` : null}</p>` : null}
    </div>`;
  }
  MC.ui.BulkBar = BulkBar;

  /* tag chips for a row; empty when untagged */
  MC.ui.BulkTags = function BulkTags(p) {
    var html = H();
    if (!p.tags || !p.tags.length) return null;
    return html`<span className="bk-tags">${p.tags.map(function (t) { return html`<span key=${t} className="bk-tag">${t}</span>`; })}</span>`;
  };
})();
