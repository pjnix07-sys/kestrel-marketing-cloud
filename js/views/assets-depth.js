/* Marketing Cloud - Asset depth screens (Phase 7 wave 2, lane W4): rights alerts, folders and collections, bulk upload and tagging,
   the usage map and version replace with a preview of every message it touches. MC.views.assetsDepth = { Panel }.
   Mounted under the image library (js/views/content-create.js). The Designer owns rights and tags; changes are logged actions
   (cx/*, asset/replace, asset/bulkTag). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var V = MC.views.assetsDepth = MC.views.assetsDepth || {};
  var ELL = '…', DOT = '·';
  function h() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function X() { return MC.cdx; }
  function str(x) { return typeof x === 'string' ? x : (x == null ? '' : String(x)); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function clip(s, n) { s = str(s); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + ELL : s; }
  // The world is one mutable root, so subscribe to the slices these screens read and hand back the live world.
  function useW() {
    MC.hooks.useShallow(function (w) { return { a: w.cdx, b: w.content, c: w.assets, d: w.brandBook, e: w.guardrails, f: w.campaigns, g: w.variants, h: w.segments, i: w.gates, j: w.meta && w.meta.tick, k: w.catalog, l: w.prefs }; });
    return MC.store.getState();
  }
  function dispatch(type, payload) {
    try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  function Btn(p) { var C = MC.ui.Button; return C ? h`<${C} ...${p}>${p.children}<//>` : h`<button type="button" onClick=${p.onClick} disabled=${p.disabled}>${p.children}</button>`; }
  function Details(p) { var D = MC.ui.Details; return D ? h`<${D} ...${p}>${p.children}<//>` : h`<details><summary>${p.summary}</summary>${p.children}</details>`; }
  function Msg(p) { return p.msg ? h`<p className=${'cd-msg is-' + (p.msg.tone || 'good')} role=${p.msg.tone === 'crit' ? 'alert' : 'status'}>${p.msg.text}</p>` : null; }
  function readBytes(file) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(new Uint8Array(r.result)); }; r.onerror = function () { rej(new Error('Could not read that file.')); }; r.readAsArrayBuffer(file); }); }

  /* ---------------- usage map and version replace (one image) ---------------- */
  function Replace(p) {
    var React = R(), A = MC.assets, w = p.w, rec = p.rec, ms = React.useState(null), msg = ms[0], setMsg = ms[1], ps = React.useState(null), pend = ps[0], setPend = ps[1], inp = React.useRef(null);
    var u = X().usageMap(w, rec.id), isUp = rec.source !== 'scene', vers = (rec.versions || []).slice().reverse();
    function choose(e) {
      var file = e.target.files && e.target.files[0]; if (!file) return;
      if (file.size > A.MAX_BYTES) { setMsg({ tone: 'crit', text: A.fileError(file.size, null) }); return; }
      readBytes(file).then(function (u8) {
        var err = A.fileError(u8.length, u8); if (err) { setMsg({ tone: 'crit', text: err }); return; }
        var s = A.sniff(u8), ratioOld = rec.w / rec.h, ratioNew = s.w / s.h;
        setMsg(null); setPend({ file: file, w: s.w, h: s.h, shape: Math.abs(ratioOld - ratioNew) > 0.05 ? 'The shape changes from ' + A.orientation(rec.w, rec.h) + ' to ' + A.orientation(s.w, s.h) + ', so crops will move; check the focal point after.' : 'The shape is the same, so crops stay put.', small: s.w < 1200 });
      }, function (er) { setMsg({ tone: 'crit', text: er.message }); });
      if (inp.current) inp.current.value = '';
    }
    function confirm() {
      A.replaceFile(rec.id, pend.file).then(function (r) { setPend(null); setMsg(r.ok ? { tone: 'good', text: 'Replaced. ' + plural(u.messages.length, 'message') + ' now show' + (u.messages.length === 1 ? 's' : '') + ' the new picture. Undo puts the old one back.' } : { tone: 'crit', text: r.error }); });
    }
    function restore(v) {
      var r = dispatch('asset/replace', { asset: { id: rec.id, mime: v.mime, w: v.w, h: v.h, bytes: v.bytes, remote: v.remote || '' }, restoreVer: v.ver });
      setMsg(r.ok ? { tone: 'good', text: 'Went back to version ' + v.ver + '.' } : { tone: 'crit', text: r.error });
    }
    return h`<section className="cd-sec" aria-labelledby="cd-use-h" id="cd-usage"><h3 id="cd-use-h">Where “${clip(rec.name, 40)}” is used</h3>
      ${u.total ? h`<ul className="cd-list">
        ${u.blocks.map(function (b) { return h`<li key=${b.id}><span>Block: ${clip(MC.content.textOf(b) || b.id, 60)}</span><${Btn} size="sm" kind="ghost" onClick=${function () { MC.nav.go('content', { blockId: b.id }); }}>Open<//></li>`; })}
        ${u.messages.map(function (m) { return h`<li key=${m.id}><span>Message: <b>${m.name}</b> <span className="cd-dim">${m.review.replace('_', ' ')}</span></span><${Btn} size="sm" kind="ghost" onClick=${function () { MC.nav.go('content', { messageId: m.id }); }}>Open<//></li>`; })}
        ${u.campaigns.map(function (c) { return h`<li key=${c.id}><span>Campaign: ${c.name} <span className="cd-dim">${c.status}</span></span><${Btn} size="sm" kind="ghost" onClick=${function () { MC.nav.go('campaigns', { mode: 'detail', id: c.id, tab: 'overview' }); }}>Open<//></li>`; })}
        ${u.pages.map(function (pg) { return h`<li key=${pg.id}><span>Landing page: ${pg.title}</span></li>`; })}
        ${u.designs.map(function (d) { return h`<li key=${d.id}><span>Design: ${d.name || d.id}</span></li>`; })}</ul>`
        : h`<p className="cd-dim">Not used anywhere yet.</p>`}
      ${isUp ? h`<${Details} summary="Replace the picture everywhere" id="cd-replace"><p className="cd-dim">The image keeps its place: every block, message and page that uses it shows the new picture. You see what changes first.</p>
        <input ref=${inp} id="cd-replace-file" className="ct-sr" type="file" accept=${A.ACCEPT} aria-label="Choose the new picture" onChange=${choose} />
        <${Btn} size="sm" kind="secondary" id="cd-replace-pick" onClick=${function () { if (inp.current) inp.current.click(); }}>Choose a new picture<//>
        ${pend ? h`<div className="cd-pend" id="cd-replace-preview" role="group" aria-label="Confirm the replacement"><p><b>${pend.file.name}</b> is ${pend.w} by ${pend.h}; now ${rec.w} by ${rec.h}. ${pend.shape}${pend.small ? ' It is under 1200 px wide, so large placements may look soft.' : ''}</p>
          <p>${u.messages.length ? 'This changes ' + plural(u.messages.length, 'message') + ': ' + u.messages.slice(0, 5).map(function (m) { return m.name; }).join(', ') + (u.messages.length > 5 ? ' and ' + (u.messages.length - 5) + ' more' : '') + '. Live campaigns keep what they were published with until you publish again.' : 'No message uses it yet, so nothing else changes.'} Reversible: undo restores the old picture everywhere.</p>
          <p className="cd-actions"><${Btn} size="sm" kind="primary" id="cd-replace-go" onClick=${confirm}>Replace it<//><${Btn} size="sm" kind="ghost" onClick=${function () { setPend(null); }}>Cancel<//></p></div>` : null}
        ${vers.length > 1 ? h`<ul className="cd-list" aria-label="Versions">${vers.map(function (v) { return h`<li key=${v.ver}><span>Version ${v.ver}${v.ver === (rec.ver || 1) ? ' (current)' : ''} <span className="cd-dim">${v.w} by ${v.h}${v.note ? ' ' + DOT + ' ' + v.note : ''}</span></span>${v.ver === (rec.ver || 1) ? null : h`<${Btn} size="sm" kind="ghost" onClick=${function () { restore(v); }}>Go back to this<//>`}</li>`; })}</ul>` : null}<//>` : null}
      <${Msg} msg=${msg} /></section>`;
  }

  /* ---------------- the panel ---------------- */
  function Panel(p) {
    var React = R(), w = useW(), A = MC.assets, ms = React.useState(null), msg = ms[0], setMsg = ms[1], pk = React.useState({}), picked = pk[0], setPicked = pk[1];
    var fs = React.useState({ folder: '', parent: '', coll: '', tag: '', dest: '', cdest: '' }), f = fs[0], setF = fs[1], bu = React.useState(null), bulk = bu[0], setBulk = bu[1], inp = React.useRef(null);
    if (!w || !X()) return null;
    var folders = X().folders(w), colls = X().collections(w), alerts = X().rightsAlerts(w), rows = p.rows || [], ids = Object.keys(picked).filter(function (k) { return picked[k]; });
    var sel = p.sel ? A.get(w, p.sel) : null;
    function set(k, v) { var o = Object.assign({}, f); o[k] = v; setF(o); }
    function res(r, ok) { setMsg(r.ok ? { tone: 'good', text: ok } : { tone: 'crit', text: r.error }); return r; }
    function bulkUpload(files) {
      files = Array.prototype.slice.call(files || []); if (!files.length) return;
      setBulk({ total: files.length, done: 0, ok: 0, errs: [] });
      var chain = Promise.resolve(), ok = 0, errs = [], n = 0;
      files.slice(0, 20).forEach(function (file) {
        chain = chain.then(function () { return A.upload(file); }).then(function (r) { n++; if (r.ok) ok++; else errs.push(file.name + ': ' + r.error); setBulk({ total: files.length, done: n, ok: ok, errs: errs.slice() }); });
      });
      if (inp.current) inp.current.value = '';
    }
    var shownAlerts = alerts.slice(0, 4);
    return h`<div className="cd cd-assets">
      ${alerts.length ? h`<section className="cd-sec" aria-labelledby="cd-al-h" id="cd-rights"><h3 id="cd-al-h">Rights alerts (${alerts.length})</h3><ul className="cd-list">${shownAlerts.map(function (a, i) {
        return h`<li key=${i}><span><b>${clip(a.asset.name, 40)}</b> ${DOT} ${a.expired ? 'the licence ran out' : 'the licence runs out'} ${MC.time.dayLabel(a.expiresDay, { style: 'short' })}${a.campaign ? ', ' + a.daysShort + (a.daysShort === 1 ? ' day' : ' days') + ' before “' + clip(a.campaign.name, 36) + '” ends' : ', and it is used in ' + plural(a.messages, 'message')}.</span><${Btn} size="sm" kind="ghost" onClick=${function () { p.onSelect(a.asset.id); }}>Open<//></li>`; })}</ul>
        <p className="cd-dim">The Designer and the Reviewer both watch this. Replace the picture, renew the licence or end the campaign earlier.</p></section>` : null}
      ${sel && !sel.removed ? h`<${Replace} key=${sel.id} w=${w} rec=${sel} />` : null}
      <${Details} summary="Folders, collections and bulk tagging" id="cd-organise">
        <div className="cd-form"><label className="cd-f"><span>New folder</span><input id="cd-fo-name" maxLength="40" value=${f.folder} onChange=${function (e) { set('folder', e.target.value); }} /></label>
          <label className="cd-f"><span>Inside</span><select id="cd-fo-parent" value=${f.parent} onChange=${function (e) { set('parent', e.target.value); }}><option value="">Top level</option>${folders.map(function (x) { return h`<option key=${x.id} value=${x.id}>${X().folderPath(w, x.id)}</option>`; })}</select></label>
          <${Btn} size="sm" kind="secondary" id="cd-fo-save" onClick=${function () { var r = res(dispatch('cx/folderSave', { name: f.folder, parentId: f.parent || null }), 'Folder added.'); if (r.ok) set('folder', ''); }}>Add folder<//></div>
        <ul className="cd-list" aria-label="Folders">${folders.map(function (x) { var n = X().assetsIn(w, x.id).length;
          return h`<li key=${x.id}><span>${X().folderPath(w, x.id)} <span className="cd-dim">${plural(n, 'image')}</span></span><${Btn} size="sm" kind="ghost" onClick=${function () { res(dispatch('cx/folderRemove', { id: x.id }), 'Folder removed.'); }}>Remove<//></li>`; })}${folders.length ? null : h`<li className="cd-dim">No folders yet.</li>`}</ul>
        <div className="cd-form"><label className="cd-f"><span>New collection</span><input id="cd-co-name" maxLength="40" value=${f.coll} onChange=${function (e) { set('coll', e.target.value); }} /></label>
          <${Btn} size="sm" kind="secondary" id="cd-co-save" onClick=${function () { var r = res(dispatch('cx/collectionSave', { name: f.coll, assetIds: ids }), ids.length ? 'Collection saved with ' + plural(ids.length, 'image') + '.' : 'Collection saved. Add images below.'); if (r.ok) { set('coll', ''); } }}>Save collection from the ticked images<//></div>
        <ul className="cd-list" aria-label="Collections">${colls.map(function (c) { return h`<li key=${c.id}><span>${c.name} <span className="cd-dim">${plural(c.assetIds.length, 'image')}</span></span><span className="cd-actions"><${Btn} size="sm" kind="ghost" disabled=${!ids.length} onClick=${function () { res(dispatch('cx/collectionSave', { id: c.id, name: c.name, assetIds: c.assetIds.concat(ids.filter(function (x) { return c.assetIds.indexOf(x) < 0; })) }), 'Added to ' + c.name + '.'); }}>Add ticked images<//><${Btn} size="sm" kind="ghost" onClick=${function () { res(dispatch('cx/collectionRemove', { id: c.id }), 'Collection removed.'); }}>Remove<//></span></li>`; })}${colls.length ? null : h`<li className="cd-dim">No collections yet.</li>`}</ul>
        <fieldset className="cd-pick"><legend>Pick images (${ids.length} ticked of ${rows.length} shown)</legend>${rows.map(function (a) { var fo = X().folderOf(w, a.id);
          return h`<label key=${a.id}><input type="checkbox" checked=${!!picked[a.id]} onChange=${function (e) { var o = Object.assign({}, picked); o[a.id] = e.target.checked; setPicked(o); }} /> ${a.name}${fo ? h` <span className="cd-dim">${DOT} ${X().folderPath(w, fo)}</span>` : null}</label>`; })}</fieldset>
        <p className="cd-actions"><${Btn} size="sm" kind="ghost" onClick=${function () { var o = {}; rows.forEach(function (a) { o[a.id] = true; }); setPicked(o); }}>Tick all shown<//><${Btn} size="sm" kind="ghost" onClick=${function () { setPicked({}); }}>Clear<//></p>
        <div className="cd-form"><label className="cd-f"><span>Move ticked to</span><select id="cd-move-dest" value=${f.dest} onChange=${function (e) { set('dest', e.target.value); }}><option value="">No folder</option>${folders.map(function (x) { return h`<option key=${x.id} value=${x.id}>${X().folderPath(w, x.id)}</option>`; })}</select></label>
          <${Btn} size="sm" kind="secondary" id="cd-move" disabled=${!ids.length} onClick=${function () { res(dispatch('cx/assetMove', { ids: ids, folderId: f.dest || null }), 'Moved ' + plural(ids.length, 'image') + '. Undo is in Activity.'); }}>Move<//></div>
        <div className="cd-form"><label className="cd-f"><span>Tags for ticked (commas)</span><input id="cd-tag" value=${f.tag} onChange=${function (e) { set('tag', e.target.value); }} /></label>
          <${Btn} size="sm" kind="secondary" id="cd-tag-add" disabled=${!ids.length || !f.tag.trim()} onClick=${function () { var r = res(dispatch('asset/bulkTag', { ids: ids, add: f.tag.split(',') }), 'Tagged ' + plural(ids.length, 'image') + '.'); if (r.ok) set('tag', ''); }}>Add tags<//>
          <${Btn} size="sm" kind="ghost" id="cd-tag-rem" disabled=${!ids.length || !f.tag.trim()} onClick=${function () { res(dispatch('asset/bulkTag', { ids: ids, remove: f.tag.split(',') }), 'Removed those tags.'); }}>Remove tags<//></div>
      <//>
      <${Details} summary="Upload many images at once" id="cd-bulk"><p className="cd-dim">Choose up to 20 images. Each is checked the same way as a single upload.</p>
        <input ref=${inp} id="cd-bulk-file" type="file" multiple accept=${A.ACCEPT} aria-label="Choose several images" onChange=${function (e) { bulkUpload(e.target.files); }} />
        ${bulk ? h`<p role="status" id="cd-bulk-status">${bulk.done} of ${Math.min(bulk.total, 20)} done: ${bulk.ok} added${bulk.errs.length ? ', ' + bulk.errs.length + ' refused (' + bulk.errs.slice(0, 2).join('; ') + ')' : ''}.</p>` : null}<//>
      <${Msg} msg=${msg} />
    </div>`;
  }
  V.Panel = Panel;
})();
