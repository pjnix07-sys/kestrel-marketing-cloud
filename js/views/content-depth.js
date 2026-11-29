/* Marketing Cloud - Content depth screens (Phase 7 wave 2, lane W4): the content calendar, content kits, and the library tools
   (snippets, product feeds, find and replace, rich text). MC.views.contentDepth = { Calendar, Kits, Tools }.
   Every change is a logged catalog action from js/core/content-depth.js; every list says what it is and what to do next. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var V = MC.views.contentDepth = MC.views.contentDepth || {};
  var ELL = '…', DOT = '·', EMPTY = [];
  function h() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function X() { return MC.cdx; }
  function str(x) { return typeof x === 'string' ? x : (x == null ? '' : String(x)); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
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
  function Seg(p) { return MC.ui.Segmented ? h`<${MC.ui.Segmented} ...${p} />` : null; }
  function chLabel(ch) { return (MC.CH && MC.CH.LABEL && MC.CH.LABEL[ch]) || ch; }
  function go(route, focus) { if (MC.nav && MC.nav.go) MC.nav.go(route, focus); }
  function day(d) { return MC.time.dayLabel(d, { style: 'short' }); }
  function Msg(p) { return p.msg ? h`<p className=${cx('cd-msg', 'is-' + (p.msg.tone || 'good'))} role=${p.msg.tone === 'crit' ? 'alert' : 'status'}>${p.msg.text}</p>` : null; }
  function useMsg() { var s = R().useState(null); return [s[0], s[1]]; }
  function result(r, setMsg, ok) { setMsg(r.ok ? { tone: 'good', text: ok } : { tone: 'crit', text: r.error }); return r; }

  /* ======================= calendar ======================= */
  var calMemo = { range: 'month', lanes: 'channel', start: null, sel: null };
  function Calendar() {
    var React = R(), w = useW(), st = React.useState(0), setN = st[1], ps = React.useState(null), pend = ps[0], setPend = ps[1], ms = useMsg(), msg = ms[0], setMsg = ms[1];
    if (!w || !X()) return h`<p className="ct-empty">Loading${ELL}</p>`;
    var today = MC.time.dayOf(w.meta.tick), days = calMemo.range === 'week' ? 7 : (calMemo.range === 'month' ? 28 : 91);
    var start = calMemo.start === null ? today - (today % 7 === 0 ? 0 : 0) : calMemo.start;
    var cal = X().calendar(w, { startDay: start, days: days, lanes: calMemo.lanes }), bucket = calMemo.range === 'quarter' ? 7 : 1, cols = Math.ceil(days / bucket);
    function set(k, v) { calMemo[k] = v; setPend(null); setN(function (n) { return n + 1; }); }
    function colOf(d) { return Math.max(0, Math.min(cols - 1, Math.floor((d - cal.startDay) / bucket))); }
    var sel = null;
    cal.lanes.forEach(function (l) { l.entries.forEach(function (e) { if (calMemo.sel === e.kind + ':' + e.id && !sel) sel = e; }); });
    function preview(e, delta) {
      var c = w.campaigns.byId[e.id]; if (!c) return;
      var sT = c.startTick + delta * 24, eT = c.endTick + delta * 24, clash = [];
      cal.lanes.forEach(function (l) { l.entries.forEach(function (o) { if (o.kind === 'campaign' && o.id !== e.id && (c.channels || []).indexOf(l.key) >= 0 && o.start === MC.time.dayOf(sT)) clash.push(o.label + ' (' + chLabel(l.key) + ')'); }); });
      setPend({ id: e.id, name: e.label, startTick: sT, endTick: eT, from: e.start, to: MC.time.dayOf(sT), clash: clash });
    }
    function apply() {
      var r = dispatch('campaign/setDates', { id: pend.id, startTick: pend.startTick, endTick: pend.endTick });
      setPend(null); setMsg(r.ok ? { tone: 'good', text: 'Moved. Undo is in Activity.' } : { tone: 'crit', text: r.error });
    }
    var heads = []; for (var i = 0; i < cols; i++) heads.push(cal.startDay + i * bucket);
    var sentence = cal.lanes.length ? 'Everything going out, in review, or running out, by ' + (calMemo.lanes === 'goal' ? 'goal' : 'channel') + '. Pick an item to see it or move it.' : 'Nothing is scheduled in this window. Ask the Campaign Manager to plan something for a gap.';
    return h`<div className="cd">
      <p className="cd-lede" id="cd-cal-sentence">${sentence}</p>
      <div className="cd-bar">
        <${Seg} id="cd-range" size="sm" label="Calendar range" value=${calMemo.range} onChange=${function (v) { set('range', v); }} options=${[{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'quarter', label: 'Quarter' }]} />
        <${Seg} id="cd-lanes" size="sm" label="Group by" value=${calMemo.lanes} onChange=${function (v) { set('lanes', v); }} options=${[{ value: 'channel', label: 'By channel' }, { value: 'goal', label: 'By goal' }]} />
        <span className="cd-nav"><${Btn} size="sm" kind="ghost" id="cd-prev" onClick=${function () { set('start', cal.startDay - days); }}>Earlier<//><${Btn} size="sm" kind="ghost" id="cd-today" onClick=${function () { set('start', null); }}>Today<//><${Btn} size="sm" kind="ghost" id="cd-next" onClick=${function () { set('start', cal.startDay + days); }}>Later<//></span>
      </div>
      ${cal.collisions.length ? h`<ul className="cd-clash" aria-label="Collisions">${cal.collisions.map(function (c, i) {
        return h`<li key=${i}>${plural(c.ids.length, 'campaign')} start on ${day(c.day)} on ${chLabel(c.lane)}: ${c.ids.map(function (id) { return (w.campaigns.byId[id] || {}).name; }).join(', ')}.</li>`; })}</ul>` : null}
      <div className="cd-scroll" role="region" aria-label="Content calendar" tabIndex="0">
        <div className="cd-grid" style=${{ gridTemplateColumns: '150px repeat(' + cols + ', minmax(' + (calMemo.range === 'week' ? 96 : 34) + 'px, 1fr))' }} role="table" aria-label=${'Calendar from ' + day(cal.startDay)}>
          <div className="cd-h cd-lane-h" role="columnheader"></div>
          ${heads.map(function (d, i) { return h`<div key=${i} role="columnheader" className=${cx('cd-h', d <= today && today < d + bucket && 'is-today')}><span>${calMemo.range === 'month' || calMemo.range === 'week' ? MC.time.dayLabel(d, { style: 'short' }).replace(/^\S+\s/, '') : day(d)}</span></div>`; })}
          ${cal.lanes.map(function (l) {
            return h`<${R().Fragment} key=${l.key}><div className="cd-lane" role="rowheader">${l.label}<span className="cd-dim"> ${plural(l.entries.length, 'item')}</span></div>
              <div className="cd-row" style=${{ gridColumn: '2 / span ' + cols, gridTemplateColumns: 'repeat(' + cols + ', minmax(0, 1fr))' }} role="row">${l.entries.map(function (e) {
                var a = colOf(e.start), b = colOf(Math.max(e.start, e.end)), key = e.kind + ':' + e.id;
                if (e.kind !== 'campaign' && b - a < 3) { a = Math.min(a, Math.max(0, cols - 4)); b = Math.min(cols - 1, a + 3); }   /* one-day items get room for their name */
                return h`<button key=${key} type="button" className=${cx('cd-chip', 'is-' + e.kind, 'st-' + e.status, calMemo.sel === key && 'is-sel')} style=${{ gridColumn: (a + 1) + ' / span ' + (b - a + 1) }}
                  aria-pressed=${calMemo.sel === key ? 'true' : 'false'} title=${e.label + ' (' + e.status + ')'} onClick=${function () { set('sel', calMemo.sel === key ? null : key); }}><span>${e.label}</span></button>`; })}</div><//>`; })}
        </div>
      </div>
      ${sel ? h`<section className="cd-sel" aria-label="Selected item" id="cd-sel"><p><b>${sel.label}</b> ${DOT} ${sel.status}${sel.kind === 'campaign' ? ' ' + DOT + ' ' + day(sel.start) + (sel.end > sel.start ? ' to ' + day(sel.end) : '') : ''}</p>
        <p className="cd-actions"><${Btn} size="sm" kind="secondary" onClick=${function () { go(sel.route.route || sel.route, sel.route.focus); }}>Open<//>
          ${sel.movable ? h`<${Btn} size="sm" kind="secondary" id="cd-earlier" onClick=${function () { preview(sel, -1); }}>Move a day earlier<//><${Btn} size="sm" kind="secondary" id="cd-later" onClick=${function () { preview(sel, 1); }}>Move a day later<//>` : (sel.kind === 'campaign' ? h`<span className="cd-dim">Only campaigns that have not started can move.</span>` : null)}</p>
        ${pend && pend.id === sel.id ? h`<div className="cd-pend" role="group" aria-label="Confirm the move"><p>${pend.name} would start on ${day(pend.to)} instead of ${day(pend.from)}. ${pend.clash.length ? 'It would start the same day as ' + pend.clash.join(', ') + '. ' : 'No collision. '}Reversible: undo puts the dates back.</p>
          <p className="cd-actions"><${Btn} size="sm" kind="primary" id="cd-confirm-move" onClick=${apply}>Move it<//><${Btn} size="sm" kind="ghost" onClick=${function () { setPend(null); }}>Cancel<//></p></div>` : null}</section>` : null}
      <${Msg} msg=${msg} />
      <p className="cd-dim">The Content Drafter and Campaign Manager read this same calendar. Programs that run all the time are in Campaigns.</p>
    </div>`;
  }
  V.Calendar = Calendar;

  /* ======================= kits ======================= */
  function Kits() {
    var React = R(), w = useW(), ms = useMsg(), msg = ms[0], setMsg = ms[1], es = React.useState(null), edit = es[0], setEdit = es[1];
    if (!w || !X()) return h`<p className="ct-empty">Loading${ELL}</p>`;
    var kits = X().kits(w), none = X().campaignsWithoutKit(w), msgs = MC.content.messages(w);
    function build(c) {
      var ids = X().kitMessageIds(w, c.id);
      if (!ids.length) { setMsg({ tone: 'crit', text: '“' + c.name + '” has no message yet. Write one in Compose, then build the kit.' }); return; }
      result(dispatch('cx/kitSave', { campaignId: c.id, name: c.name + ' kit', messageIds: ids, notes: '' }), setMsg, 'Kit saved.');
    }
    return h`<div className="cd">
      <p className="cd-lede" id="cd-kit-sentence">${kits.length ? plural(kits.length, 'content kit') + ': the messages, channel versions and approvals a campaign needs, in one place.' : 'A kit gathers everything a campaign needs: its messages, each channel version and where it is in review.'}</p>
      <${Msg} msg=${msg} />
      ${none.length ? h`<section className="cd-sec" aria-labelledby="cd-nokit"><h3 id="cd-nokit">Campaigns with no kit</h3><ul className="cd-list">${none.slice(0, 8).map(function (c) {
        var n = X().kitMessageIds(w, c.id).length;
        return h`<li key=${c.id}><span><b>${c.name}</b> <span className="cd-dim">${c.status} ${DOT} ${n ? plural(n, 'message') : 'no message yet'}</span></span><${Btn} size="sm" kind=${kits.length ? 'secondary' : 'primary'} onClick=${function () { build(c); }}>Build the kit<//></li>`; })}</ul></section>` : null}
      ${kits.map(function (k) {
        var s = X().kitState(w, k), c = w.campaigns.byId[k.campaignId];
        return h`<section key=${k.id} className="cd-sec cd-kit" aria-label=${k.name}><header><h3>${k.name}</h3><span className=${cx('cd-pill', s.ready ? 'is-good' : 'is-warn')}>${s.ready ? 'Ready' : 'Not ready'}</span></header>
          <p className="cd-dim">${c ? c.name : 'Campaign removed'}${s.missingChannels.length ? ' ' + DOT + ' no copy for ' + s.missingChannels.map(chLabel).join(', ') : ''}${s.unapproved ? ' ' + DOT + ' ' + plural(s.unapproved, 'message') + ' not approved' : ''}</p>
          <ul className="cd-list">${s.rows.map(function (r) { return h`<li key=${r.id}><span><b>${r.name}</b> <span className="cd-dim">${r.missing ? 'removed' : r.review.replace('_', ' ')} ${DOT} ${r.channels.length ? r.channels.map(function (x) { return chLabel(x.channel) + (x.fails ? ' (' + plural(x.fails, 'check') + ' failing)' : ''); }).join(', ') : 'no channel version'}</span></span>
            ${r.missing ? null : h`<${Btn} size="sm" kind="ghost" onClick=${function () { go('content', { messageId: r.id }); }}>Open<//>`}</li>`; })}</ul>
          <${Details} summary="Change messages in this kit">
            ${edit && edit.id === k.id ? h`<fieldset className="cd-pick"><legend>Messages in the kit</legend>${msgs.map(function (m) { return h`<label key=${m.id}><input type="checkbox" checked=${edit.ids.indexOf(m.id) >= 0} onChange=${function () { setEdit({ id: k.id, ids: edit.ids.indexOf(m.id) >= 0 ? edit.ids.filter(function (x) { return x !== m.id; }) : edit.ids.concat([m.id]) }); }} /> ${m.name}</label>`; })}</fieldset>
              <p className="cd-actions"><${Btn} size="sm" kind="primary" onClick=${function () { result(dispatch('cx/kitSave', { id: k.id, campaignId: k.campaignId, name: k.name, messageIds: edit.ids, notes: k.notes }), setMsg, 'Kit saved.'); setEdit(null); }}>Save<//><${Btn} size="sm" kind="ghost" onClick=${function () { setEdit(null); }}>Cancel<//></p>`
              : h`<p className="cd-actions"><${Btn} size="sm" kind="secondary" onClick=${function () { setEdit({ id: k.id, ids: k.messageIds.slice() }); }}>Edit messages<//><${Btn} size="sm" kind="ghost" onClick=${function () { result(dispatch('cx/kitRemove', { id: k.id }), setMsg, 'Kit removed. Undo is in Activity.'); }}>Remove kit<//></p>`}<//></section>`; })}
      ${!kits.length && !none.length ? h`<p className="ct-empty">No campaigns yet. A kit appears here once a campaign has a message.</p>` : null}
    </div>`;
  }
  V.Kits = Kits;

  /* ======================= tools: snippets, feeds, find and replace, rich text ======================= */
  function Snippets() {
    var React = R(), w = useW(), fs = React.useState({ name: '', text: '' }), f = fs[0], setF = fs[1], ms = useMsg(), msg = ms[0], setMsg = ms[1], es = React.useState(null), eid = es[0], setEid = es[1];
    var sn = X().snippets(w);
    function save() {
      var r = dispatch('cx/snippetSave', eid ? { id: eid, name: f.name, text: f.text } : { name: f.name, text: f.text });
      result(r, setMsg, 'Saved. Every block that uses it shows the new text next time it renders.'); if (r.ok) { setF({ name: '', text: '' }); setEid(null); }
    }
    return h`<div className="cd-tool"><p className="cd-dim">Write a line once (a footer, a shipping promise) and use it in any block as [[name]]. Edit it here and every message that uses it updates.</p>
      <ul className="cd-list">${sn.map(function (s) { var u = X().snippetUsage(w, s);
        return h`<li key=${s.id}><span><b>${X().snippetToken(s)}</b> ${clip(s.text, 80)} <span className="cd-dim">used in ${plural(u.blocks.length, 'block')}, ${plural(u.messages.length, 'message')}</span></span>
          <span className="cd-actions"><${Btn} size="sm" kind="ghost" onClick=${function () { setEid(s.id); setF({ name: s.name, text: s.text }); }}>Edit<//><${Btn} size="sm" kind="ghost" onClick=${function () { result(dispatch('cx/snippetRemove', { id: s.id }), setMsg, 'Removed.'); }}>Remove<//></span></li>`; })}
        ${sn.length ? null : h`<li className="cd-dim">No snippets yet.</li>`}</ul>
      <div className="cd-form"><label className="cd-f"><span>Name</span><input id="cd-sn-name" maxLength="40" value=${f.name} onChange=${function (e) { setF({ name: e.target.value, text: f.text }); }} /></label>
        <label className="cd-f cd-wide"><span>Text</span><textarea id="cd-sn-text" rows="2" maxLength="400" value=${f.text} onChange=${function (e) { setF({ name: f.name, text: e.target.value }); }}></textarea></label>
        <${Btn} size="sm" kind="secondary" id="cd-sn-save" onClick=${save}>${eid ? 'Save changes' : 'Save snippet'}<//></div><${Msg} msg=${msg} /></div>`;
  }

  function Feeds() {
    var React = R(), w = useW(), ms = useMsg(), msg = ms[0], setMsg = ms[1];
    var fs = React.useState({ name: '', mode: 'feed', cat: '', maxPrice: '', sort: 'margin', limit: 4, fallbackId: '' }), f = fs[0], setF = fs[1];
    var feeds = X().feeds(w), cats = X().categoriesOf(w), prods = X().productsOf(w);
    function set(k, v) { var o = Object.assign({}, f); o[k] = v; setF(o); }
    function save() {
      result(dispatch('cx/feedSave', { name: f.name, mode: f.mode, basis: f.mode === 'recommend' ? 'complements' : 'popular', fallbackId: f.fallbackId || null,
        rule: { cat: f.cat || null, maxPrice: f.maxPrice ? +f.maxPrice : null, sort: f.sort, limit: +f.limit || 4 } }), setMsg, 'Saved.');
    }
    function makeBlock(p) { result(dispatch('block/create', { block: { kind: 'product', value: { productId: p.id } }, note: 'From a product feed' }), setMsg, 'Added a product block for ' + p.name + '. Find it in the library.'); }
    return h`<div className="cd-tool"><p className="cd-dim">A feed shows the products that match a rule, from your live catalog. A recommendation list picks products from other categories than the one a message sells. Add the top pick as a product block to use it in a message.</p>
      ${feeds.map(function (fd) { var items = X().feedItems(w, fd), pr = X().feedProblems(w, fd);
        return h`<section key=${fd.id} className="cd-feed"><header><b>${fd.name}</b> <span className="cd-dim">${fd.mode === 'feed' ? 'Feed' : 'Recommendations'} ${DOT} ${X().FEED_SORTS[fd.rule.sort]}${fd.rule.cat ? ' ' + DOT + ' ' + fd.rule.cat : ''}</span>
          <${Btn} size="sm" kind="ghost" onClick=${function () { result(dispatch('cx/feedRemove', { id: fd.id }), setMsg, 'Removed.'); }}>Remove<//></header>
          <ul className="cd-list">${items.map(function (p) { return h`<li key=${p.id}><span>${p.name} <span className="cd-dim">$${p.price}</span></span><${Btn} size="sm" kind="ghost" onClick=${function () { makeBlock(p); }}>Use as a product block<//></li>`; })}</ul>
          ${pr.map(function (t, i) { return h`<p key=${i} className="cd-warn">${t}</p>`; })}</section>`; })}
      <div className="cd-form"><label className="cd-f"><span>Name</span><input id="cd-fd-name" maxLength="50" value=${f.name} onChange=${function (e) { set('name', e.target.value); }} /></label>
        <label className="cd-f"><span>Kind</span><select id="cd-fd-mode" value=${f.mode} onChange=${function (e) { set('mode', e.target.value); }}><option value="feed">Feed</option><option value="recommend">Recommendations</option></select></label>
        <label className="cd-f"><span>Category</span><select id="cd-fd-cat" value=${f.cat} onChange=${function (e) { set('cat', e.target.value); }}><option value="">Any</option>${cats.map(function (c) { return h`<option key=${c.id} value=${c.id}>${c.label}</option>`; })}</select></label>
        <label className="cd-f"><span>Highest price</span><input id="cd-fd-price" type="number" min="1" value=${f.maxPrice} onChange=${function (e) { set('maxPrice', e.target.value); }} /></label>
        <label className="cd-f"><span>Order</span><select id="cd-fd-sort" value=${f.sort} onChange=${function (e) { set('sort', e.target.value); }}>${Object.keys(X().FEED_SORTS).map(function (k) { return h`<option key=${k} value=${k}>${X().FEED_SORTS[k]}</option>`; })}</select></label>
        <label className="cd-f"><span>Show</span><input id="cd-fd-limit" type="number" min="1" max="12" value=${f.limit} onChange=${function (e) { set('limit', e.target.value); }} /></label>
        <label className="cd-f"><span>Fallback product</span><select id="cd-fd-fb" value=${f.fallbackId} onChange=${function (e) { set('fallbackId', e.target.value); }}><option value="">None</option>${prods.map(function (p) { return h`<option key=${p.id} value=${p.id}>${p.name}</option>`; })}</select></label>
        <${Btn} size="sm" kind="secondary" id="cd-fd-save" onClick=${save}>Save feed<//></div><${Msg} msg=${msg} /></div>`;
  }

  function FindReplace() {
    var React = R(), w = useW(), ms = useMsg(), msg = ms[0], setMsg = ms[1], fs = React.useState({ find: '', replace: '', cs: false, ww: true, ready: false }), f = fs[0], setF = fs[1];
    var pv = React.useMemo(function () { return f.find ? X().findReplacePreview(w, { find: f.find, replace: f.replace, caseSensitive: f.cs, wholeWord: f.ww }) : null; }, [w, f.find, f.replace, f.cs, f.ww]);
    function set(k, v) { var o = Object.assign({}, f); o[k] = v; setF(o); }
    function apply() {
      var r = dispatch('cx/replaceAll', { find: f.find, replace: f.replace, changes: pv.changes.map(function (c) { return { id: c.id, value: c.after }; }) });
      result(r, setMsg, 'Changed ' + plural(pv.changes.length, 'block') + '. Each is a new version for review. Undo puts every one back.'); if (r.ok) setF({ find: '', replace: '', cs: f.cs, ww: f.ww });
    }
    return h`<div className="cd-tool"><p className="cd-dim">Change a word or phrase in every block at once. You see every change first; nothing is saved until you confirm. You can also ask the Copy Drafter: replace “free shipping” with “free delivery”.</p>
      <div className="cd-form"><label className="cd-f"><span>Find</span><input id="cd-fr-find" value=${f.find} maxLength="60" onChange=${function (e) { set('find', e.target.value); }} /></label>
        <label className="cd-f"><span>Replace with</span><input id="cd-fr-rep" value=${f.replace} maxLength="60" onChange=${function (e) { set('replace', e.target.value); }} /></label>
        <label className="cd-chk"><input type="checkbox" checked=${f.ww} onChange=${function (e) { set('ww', e.target.checked); }} /> Whole words only</label>
        <label className="cd-chk"><input type="checkbox" checked=${f.cs} onChange=${function (e) { set('cs', e.target.checked); }} /> Match capitals</label></div>
      ${pv ? (pv.changes.length ? h`<div id="cd-fr-preview"><p><b>${plural(pv.total, 'change')}</b> in ${plural(pv.changes.length, 'block')}. Reversible: one Undo restores every block.</p>
        <ul className="cd-list">${pv.changes.map(function (c) { return h`<li key=${c.id}><span className="cd-diff"><del>${clip(c.before, 120)}</del><ins>${clip(c.after, 120)}</ins><span className="cd-dim">${MC.content.KIND_LABEL[c.kind]} ${DOT} used in ${plural(c.messages, 'message')}</span></span></li>`; })}</ul>
        <${Btn} kind="primary" size="sm" id="cd-fr-apply" onClick=${apply}>Change ${plural(pv.changes.length, 'block')}<//></div>` : h`<p className="cd-dim" id="cd-fr-none">No block says “${f.find}”.</p>`) : null}
      ${pv && pv.skipped.length ? h`<p className="cd-warn">${plural(pv.skipped.length, 'block')} skipped: ${pv.skipped.slice(0, 3).map(function (s) { return '“' + clip(s.name, 30) + '” (' + s.why + ')'; }).join('; ')}</p>` : null}
      <${Msg} msg=${msg} /></div>`;
  }

  function Rich() {
    var React = R(), ms = useMsg(), msg = ms[0], setMsg = ms[1], ts = React.useState('Pack list for the weekend:\n- Insulated jacket\n- Merino socks\n1. Fill the bottles\n2. Check the forecast\n\n| Item | Weight |\n|---|---|\n| Jacket | 480 g |\n| Socks | 90 g |'), text = ts[0], setText = ts[1];
    var nodes = X().rich.parse(text), probs = X().rich.problems(text);
    function add(snip) { setText(text + (text && !/\n$/.test(text) ? '\n' : '') + snip); }
    return h`<div className="cd-tool"><p className="cd-dim">Lists and tables in a body block. Email and web show them as lists and a table; SMS, push and social get a plain version, so nobody sees raw marks.</p>
      <p className="cd-actions"><${Btn} size="sm" kind="secondary" onClick=${function () { add('- First item\n- Second item'); }}>Bullet list<//><${Btn} size="sm" kind="secondary" onClick=${function () { add('1. First step\n2. Second step'); }}>Numbered list<//><${Btn} size="sm" kind="secondary" onClick=${function () { add('| Item | Detail |\n|---|---|\n| One | Two |'); }}>Table<//></p>
      <label className="cd-f cd-wide"><span>Body text</span><textarea id="cd-rich" rows="8" maxLength="600" value=${text} onChange=${function (e) { setText(e.target.value); }}></textarea></label>
      ${probs.map(function (t, i) { return h`<p key=${i} className="cd-warn">${t}</p>`; })}
      <div className="cd-rich-prev" aria-label="Preview in email">${nodes.map(function (n, i) {
        if (n.t === 'ul') return h`<ul key=${i}>${n.items.map(function (x, j) { return h`<li key=${j}>${x}</li>`; })}</ul>`;
        if (n.t === 'ol') return h`<ol key=${i}>${n.items.map(function (x, j) { return h`<li key=${j}>${x}</li>`; })}</ol>`;
        if (n.t === 'table') return h`<table key=${i}><tbody>${n.rows.map(function (r, j) { return h`<tr key=${j}>${r.map(function (c, k) { var Tg = n.header && j === 0 ? 'th' : 'td'; return h`<${Tg} key=${k}>${c}<//>`; })}</tr>`; })}</tbody></table>`;
        return h`<p key=${i}>${n.text}</p>`; })}</div>
      <p className="cd-dim"><b>SMS and push:</b> ${X().rich.toPlain(text)}</p>
      <${Btn} size="sm" kind="secondary" id="cd-rich-save" onClick=${function () { result(dispatch('block/create', { block: { kind: 'body', value: text }, note: 'Rich text body' }), setMsg, 'Saved as a body block, in your drafts.'); }}>Save as a body block<//><${Msg} msg=${msg} /></div>`;
  }

  function Tools() {
    if (!X()) return null;
    return h`<${Details} summary="Snippets, product feeds, find and replace, rich text" id="cd-tools">
      <${Details} summary="Snippet library" id="cd-d-snippets"><${Snippets} /><//>
      <${Details} summary="Product feeds and recommendations" id="cd-d-feeds"><${Feeds} /><//>
      <${Details} summary="Find and replace across blocks" id="cd-d-fr"><${FindReplace} /><//>
      <${Details} summary="Rich text: lists and tables" id="cd-d-rich"><${Rich} /><//><//>`;
  }
  V.Tools = Tools;
  V.Msg = Msg; V.useMsg = useMsg; V.result = result;
})();
