/* Marketing Cloud - the push notification builder (registered with MC.studio.builders, shell in js/studio/builder.js).
   Three frames you switch between: the iPhone lock screen, the expanded notification, and the Android shade. Title, subtitle (iPhone), body, picture,
   up to 3 action buttons with links, the tap link, and badge and sound are parts; you edit the words in the frame, and where a phone cuts the text off the
   frame shows the cut. A payload meter on the frame counts the 4 KB the phone accepts. Limits and the payload come from MC.channels.
   Fields: { title, subtitle?, body, image, imageId?, deepLink, actions: [{ label, link }], badge?, sound? }.  A part that is optional exists when its key does. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  var React = window.React, B = S.builders;
  if (!React || !MC.html || !B) return;
  var h = MC.html, U = B.ui, DOT = U.DOT, ELL = U.ELL, str = U.str, cx = U.cx, plural = U.plural, Field = U.Field, Counter = U.Counter, Editable = U.Editable, Meter = U.Meter;
  function CH() { return MC.channels; }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function assign(a, b) { return Object.assign({}, a, b); }
  function has(f, k) { return f[k] !== undefined && f[k] !== null; }
  function len(s) { return Array.from(str(s)).length; }
  function hasPicture(f) { return has(f, 'imageId') || !!str(f.image); }
  function actIndex(id) { var m = /^action-(\d+)$/.exec(id); return m ? +m[1] : -1; }
  function sceneOf(p) { var Sc = MC.ui && MC.ui.Scene; return p.imageId && Sc ? h`<${Sc} imageId=${p.imageId} title="" style=${p.style} />` : null; }

  /* ---------- the spec ---------- */
  function structure(f, ctx) {
    var L = CH().LIMITS.push, out = [{ id: 'title', label: 'Title', icon: 'edit', removable: false, movable: false }];
    if (has(f, 'subtitle')) out.push({ id: 'subtitle', label: 'Subtitle', icon: 'edit', movable: false });
    out.push({ id: 'body', label: 'Body', icon: 'edit', removable: false, movable: false });
    if (hasPicture(f)) out.push({ id: 'picture', label: 'Picture', icon: 'image', movable: false });
    arr(f.actions).forEach(function (a, i) { out.push({ id: 'action-' + i, label: 'Button ' + (i + 1) + (str(a.label) ? ': ' + str(a.label) : ''), icon: 'step', movable: true }); });
    out.push({ id: 'link', label: 'Where a tap goes', icon: 'external', removable: false, movable: false });
    if (has(f, 'sound') || has(f, 'badge')) out.push({ id: 'delivery', label: 'Badge and sound', icon: 'bell', movable: false });
    return out;
  }
  function palette(f, ctx) {
    var L = CH().LIMITS.push, nA = arr(f.actions).length;
    return [
      { id: 'subtitle', label: 'Subtitle', icon: 'edit', note: 'A second line under the title. iPhone only.', disabled: has(f, 'subtitle') ? 'Already on the notification' : '', add: function (x) { return assign(x, { subtitle: '' }); } },
      { id: 'picture', label: 'Picture', icon: 'image', note: 'Shows when the notification is expanded.', disabled: hasPicture(f) ? 'Already on the notification' : '', add: function (x, c) { return assign(x, { imageId: c.images[0] ? c.images[0].id : '' }); } },
      { id: 'action', label: 'Action button', icon: 'step', note: 'A tap target with its own link. Up to ' + L.actions + '.', disabled: nA >= L.actions ? L.actions + ' buttons at most' : '', add: function (x) { return assign(x, { actions: arr(x.actions).concat([{ label: 'Open', link: str(x.deepLink) }]) }); } },
      { id: 'delivery', label: 'Badge or sound', icon: 'bell', note: 'The number on the app icon, and the alert sound.', disabled: has(f, 'sound') || has(f, 'badge') ? 'Already on the notification' : '', add: function (x) { return assign(x, { sound: 'default', badge: '' }); } }
    ];
  }
  function move(f, id, dir) {
    var i = actIndex(id), list = arr(f.actions).slice(), j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return f;
    var t = list[i]; list[i] = list[j]; list[j] = t;
    return assign(f, { actions: list });
  }
  function remove(f, id) {
    var n = assign(f, {}), i = actIndex(id);
    if (id === 'subtitle') delete n.subtitle;
    else if (id === 'picture') { delete n.imageId; n.image = ''; }
    else if (id === 'delivery') { delete n.sound; delete n.badge; }
    else if (i >= 0) n.actions = arr(f.actions).filter(function (x, k) { return k !== i; });
    else return f;
    return n;
  }
  function setText(f, id, text) {
    var i = actIndex(id);
    if (id === 'title' || id === 'subtitle' || id === 'body') { var o = {}; o[id] = text; return assign(f, o); }
    if (i >= 0) return assign(f, { actions: arr(f.actions).map(function (a, k) { return k === i ? assign(a, { label: text.slice(0, 20) }) : a; }) });
    return f;
  }
  function fieldPart(field) { return { title: 'title', subtitle: 'subtitle', body: 'body', image: 'picture', imageId: 'picture', deepLink: 'link', badge: 'delivery', sound: 'delivery' }[field] || (actIndex(field) >= 0 ? field : null); }

  /* ---------- the frame ---------- */
  // Where a phone cuts the text off: the visible words, then a mark, then what is lost shown faded.
  function cutView(limit) {
    return function (text) {
      var a = Array.from(text);
      if (a.length <= limit) return text;
      var keep = a.slice(0, limit).join('').replace(/\s+\S*$/, '').trim() || a.slice(0, limit).join('');
      return [keep, ELL, h`<span key="c" className="bld-cut" title="Phones cut the text off about here">${text.slice(keep.length).trim().slice(0, 48)}</span>`];
    };
  }
  function Truncation(p) { return p.over ? h`<p className="bld-cutnote">Cut off here on most phones. About ${p.limit} characters fit.</p>` : null; }
  function Frame(p) {
    var f = p.fields, ctx = p.ctx, ro = p.readOnly, mode = p.platform || 'lock', sel = p.selectedId, pick = p.onSelect, L = CH().LIMITS.push, pi = CH().pushInfo(f), android = mode === 'android', expanded = mode !== 'lock';
    var brand = CH().brandName ? CH().brandName(p.world) : 'Your brand', acts = arr(f.actions), pic = hasPicture(f), pct = Math.min(100, Math.round(pi.bytes / pi.max * 100));
    var bodyLimit = expanded ? L.bodyExpanded : L.bodyLine;
    function ed(id, label, value, cls, extra) {
      return h`<${Editable} tag="div" className=${cls} id=${'ch-push-' + (extra && extra.slot || id) + '-pv'} bid=${id} label=${label} value=${value} selected=${sel === id} readOnly=${ro} onSelect=${function () { pick(id); }}
        onChange=${function (t) { p.onEditText(id, t); }} ...${extra || {}} />`;
    }
    var pictureEl = pic ? h`<div className=${cx('bld-npic', sel === 'picture' && 'is-sel')} data-bid="picture" role="button" tabIndex="0" aria-label="Picture" onClick=${function () { pick('picture'); }} onKeyDown=${function (e) { if (e.key === 'Enter') pick('picture'); }}>
      ${str(f.imageId) ? sceneOf({ imageId: f.imageId, style: { width: '100%', height: '100%', objectFit: 'cover', borderRadius: 0 } }) : h`<span className="bld-npic-t">${str(f.image) ? str(f.image).replace(/^https:\/\//, '').slice(0, 40) : 'Pick a picture'}</span>`}</div>` : null;
    var hint = !expanded && (pic || acts.length) ? h`<p className="bld-hint">The picture and buttons show when the notification is expanded. <button type="button" className="ct-link" onClick=${function () { p.setPlatform('expanded'); }}>Show expanded</button></p>` : null;
    var notif = h`<div className=${cx('bld-notif', expanded && 'is-exp', android && 'is-android')}>
      <div className="bld-n-app"><span className="bld-n-icon" aria-hidden="true"></span><span className="bld-n-name">${brand}</span><span className="bld-n-time">${DOT} now</span>${f.badge !== undefined && str(f.badge) !== '' ? h`<span className=${cx('bld-badge', sel === 'delivery' && 'is-sel')} data-bid="delivery" role="button" tabIndex="0" title="Number on the app icon" onClick=${function () { pick('delivery'); }}>${str(f.badge)}</span>` : null}${android ? h`<span className="bld-n-chev" aria-hidden="true">${String.fromCharCode(8964)}</span>` : null}</div>
      <div className="bld-n-body">
        <div className="bld-n-text">
          ${ed('title', 'title', f.title, 'bld-n-title', { placeholder: 'Title', view: cutView(L.titleLine) })}
          ${!android && has(f, 'subtitle') ? ed('subtitle', 'subtitle', f.subtitle, 'bld-n-sub', { placeholder: 'Subtitle', view: cutView(L.subtitleLine) }) : null}
          ${ed('body', 'body', f.body, cx('bld-n-msg', !expanded && 'is-clamp'), { multiline: true, placeholder: 'Body', view: cutView(bodyLimit) })}
        </div>
        ${!expanded && pic ? h`<span className="bld-thumb" aria-hidden="true">${str(f.imageId) ? sceneOf({ imageId: f.imageId, style: { width: '100%', height: '100%', objectFit: 'cover', borderRadius: 0 } }) : null}</span>` : null}
      </div>
      ${expanded ? pictureEl : null}
      ${android && expanded && acts.length ? h`<div className="bld-n-acts is-android">${acts.map(function (a, i) { return h`<button key=${i} type="button" className=${cx('bld-n-act', sel === 'action-' + i && 'is-sel')} data-bid=${'action-' + i} onClick=${function () { pick('action-' + i); }}>${str(a.label) || 'Button'}</button>`; })}</div>` : null}
    </div>`;
    return h`<div className="bld-phonewrap">
      <div className="bld-counts"><${Truncation} over=${len(f.title) > L.titleLine || len(f.body) > bodyLimit} limit=${len(f.title) > L.titleLine ? L.titleLine + ' in the title' : bodyLimit + ' in the body'} />
        <div id="ch-push-bytes" role="status" aria-label="Payload size"><${Meter} pct=${pct} level=${pi.level} label=${'Payload ' + pct + ' percent of the limit'} />
          <p className=${cx('bld-count', pi.level !== 'ok' && 'is-' + pi.level)}><b>${pi.bytes.toLocaleString()}</b> of ${pi.max.toLocaleString()} bytes ${DOT} warns above ${pi.warnAt.toLocaleString()}. Emoji count 4 bytes each.</p></div></div>
      <div className=${cx('bld-phone', 'bld-lock', 'is-' + (android ? 'android' : 'ios'), p.dark && 'is-dark')} role="group" aria-label=${(android ? 'Android shade' : mode === 'lock' ? 'iPhone lock screen' : 'iPhone expanded notification')}>
        <div className="bld-status" aria-hidden="true"><span>9:41</span><span className="bld-status-r">5G</span></div>
        <p className="bld-clock" aria-hidden="true">9:41</p><p className="bld-date" aria-hidden="true">Tuesday, December 8</p>
        <div className="bld-stack">${notif}
          ${!android && expanded && acts.length ? h`<div className="bld-n-acts">${acts.map(function (a, i) { return h`<button key=${i} type="button" className=${cx('bld-n-act', sel === 'action-' + i && 'is-sel')} data-bid=${'action-' + i} onClick=${function () { pick('action-' + i); }}>${str(a.label) || 'Button'}</button>`; })}</div>` : null}
        </div>
        ${hint}
      </div>
      <p className="bld-note">A simulated ${android ? 'Android notification shade' : 'iPhone lock screen'}. Phones cut long text off in slightly different places; nothing is sent from here.</p>
    </div>`;
  }

  /* ---------- the inspector ---------- */
  function Inspector(p) {
    var f = p.fields, set = p.set, id = p.selectedId, ctx = p.ctx, L = CH().LIMITS.push, ro = p.readOnly, i = actIndex(id);
    function cnt(s, max, idn) { return h`<${Counter} id=${idn} warn=${len(s) > max}>${len(s)}/${max}<//>`; }
    if (id === 'title') return h`<div className="ch-form"><${Field} id="ch-push-title" label="Title" count=${cnt(f.title, L.titleLine, 'ch-push-title-count')} note="The first thing people read on the lock screen."><input id="ch-push-title" className="st-in" value=${f.title} readOnly=${ro} onChange=${function (e) { set({ title: e.target.value }); }} /><//></div>`;
    if (id === 'subtitle') return h`<div className="ch-form"><${Field} id="ch-push-subtitle" label="Subtitle" count=${cnt(f.subtitle, L.subtitleLine, 'ch-push-subtitle-count')} note="Shown on iPhone only. Android has no subtitle."><input id="ch-push-subtitle" className="st-in" value=${f.subtitle} readOnly=${ro} onChange=${function (e) { set({ subtitle: e.target.value }); }} /><//></div>`;
    if (id === 'body') return h`<div className="ch-form"><${Field} id="ch-push-body" label="Body" wide=${true} count=${cnt(f.body, L.bodyLine, 'ch-push-body-count')} note="Put the point in the first two lines: collapsed notifications show about that much."><textarea id="ch-push-body" className="st-in ch-ta" rows="3" value=${f.body} readOnly=${ro} onChange=${function (e) { set({ body: e.target.value }); }}></textarea><//></div>`;
    if (id === 'picture') return h`<div className="ch-form">
      <${Field} id="ch-push-imageid" label="Picture from the library" note="The workspace hosts it, so the phone can fetch it."><select id="ch-push-imageid" className="st-in" value=${str(f.imageId)} disabled=${ro} onChange=${function (e) { set({ imageId: e.target.value, image: '' }); }}><option value="">No library picture</option>${p.images.map(function (im) { return h`<option key=${im.id} value=${im.id}>${im.name}</option>`; })}</select><//>
      <${Field} id="ch-push-image" label="Or a picture link" note="An https address the phone fetches."><input id="ch-push-image" className="st-in" value=${f.image} placeholder="https://" readOnly=${ro} onChange=${function (e) { set({ image: e.target.value }); }} /><//></div>`;
    if (i >= 0 && arr(f.actions)[i]) { var a = f.actions[i];
      var upd = function (patch) { set(function (cur) { return assign(cur, { actions: arr(cur.actions).map(function (y, k) { return k === i ? assign(y, patch) : y; }) }); }); };
      return h`<div className="ch-form">
        <${Field} id=${'ch-push-action-label-' + i} label=${'Button ' + (i + 1) + ' label'} count=${cnt(a.label, 20, null)}><input id=${'ch-push-action-label-' + i} className="st-in" value=${a.label} maxLength="20" readOnly=${ro} onChange=${function (e) { upd({ label: e.target.value }); }} /><//>
        <${Field} id=${'ch-push-action-link-' + i} label="Where it goes" note="Leave empty to just close the notification."><input id=${'ch-push-action-link-' + i} className="st-in" value=${a.link} placeholder="https://, or fernway://cart" readOnly=${ro} onChange=${function (e) { upd({ link: e.target.value }); }} /><//></div>`; }
    if (id === 'link') return h`<div className="ch-form"><${Field} id="ch-push-link" label="Where a tap goes" note=${ctx.lock('deepLink') !== 'editable' && !ctx.role.brand ? 'Locked by the brand kit. Ask someone with the brand role to change it.' : 'An https page or an app link. Without one people land on the home screen.'}>
      <input id="ch-push-link" className="st-in" value=${f.deepLink} placeholder="https://, or fernway://cart" readOnly=${ro || (ctx.lock('deepLink') !== 'editable' && !ctx.role.brand)} onChange=${function (e) { set({ deepLink: e.target.value }); }} /><//></div>`;
    if (id === 'delivery') return h`<div className="ch-form">
      <${Field} id="ch-push-badge" label="Badge number" note="The number on the app icon. Leave empty for none."><input id="ch-push-badge" className="st-in" type="number" min="0" max="99" value=${str(f.badge)} readOnly=${ro} onChange=${function (e) { set({ badge: e.target.value }); }} /><//>
      <${Field} id="ch-push-sound" label="Sound"><select id="ch-push-sound" className="st-in" value=${f.sound === 'none' ? 'none' : 'default'} disabled=${ro} onChange=${function (e) { set({ sound: e.target.value }); }}><option value="default">Default sound</option><option value="none">Silent</option></select><//></div>`;
    return h`<p className="ch-note">Select a part of the notification to change it.</p>`;
  }

  B.register('push', {
    label: 'Push notification', noun: 'notification', platformLabel: 'Frame', platforms: [{ id: 'lock', label: 'Lock screen' }, { id: 'expanded', label: 'Expanded' }, { id: 'android', label: 'Android' }], defaultPlatform: 'lock', defaultSelected: 'title',
    structure: structure, palette: palette, move: move, remove: remove, setText: setText, fieldPart: fieldPart, Frame: Frame, Inspector: Inspector,
    askHint: 'Describe the notification: “winter sale, 20% off until Sunday”…', companion: { name: 'push', role: 'copy' },
    fieldLabels: { title: 'title', body: 'body', subtitle: 'subtitle', deepLink: 'tap link', image: 'picture link', actions: 'buttons' },
    testPayload: function (f) { return JSON.stringify(CH().pushPayload(f), null, 2); }
  });
})();
