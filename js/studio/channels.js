/* Marketing Cloud - the Design studio for word-first channels (Phase 8, lane P8B): SMS and MMS, push, social posts, Google search ads and
   Meta display ads. MC.studio.ChannelStudio is mounted by MC.studio.open() when the design's kind is one of MC.channels.KINDS.
   Left: the words, with the limit shown while you type. Right, always on: the preview where the thing will be seen (phone thread, lock screen,
   feed card, search results, Stories frame with safe areas), then the checks with one-click fixes. Save is the same logged action as the canvas
   studio (studio/save); a limit a platform rejects outright (a 31-character headline, a payload over 4 KB) blocks the save with the reason.
   Fields the brand kit locks are read-only unless you hold the brand role. Previews say they are simulated; nothing is sent from here. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  var React = window.React;
  if (!React || !MC.html) return;
  var h = MC.html, DOT = String.fromCharCode(183), ELL = String.fromCharCode(8230);
  function CH() { return MC.channels; }
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function Icon(p) { var I = MC.ui && MC.ui.Icon; return I ? h`<${I} name=${p.name} size=${p.size || 16} />` : null; }
  function Btn(p) { var B = MC.ui && MC.ui.Button; return B ? h`<${B} ...${p}>${p.children}<//>` : h`<button type="button" onClick=${p.onClick} disabled=${p.disabled}>${p.children}</button>`; }
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } }
  function useRole() {
    var by = MC.hooks.useUi ? MC.hooks.useUi(function (s) { return s.persona; }) : null, C = MC.catalog;
    return { edit: !C || !C.can || C.can(by, 'copy'), brand: !C || !C.can || C.can(by, 'legal') };
  }
  function Scene(p) { var Sc = MC.ui && MC.ui.Scene; return p.imageId && Sc ? h`<${Sc} imageId=${p.imageId} title=${p.title || ''} style=${p.style} />` : h`<span className="ch-noimg" style=${p.style}>No picture</span>`; }
  function imageOptions(world) {
    var A = MC.assets, list = []; try { list = A && A.list ? A.list(world) : []; } catch (e) { list = []; }
    return list.map(function (r) { return { id: r.id, name: r.name || r.alt || r.id }; });
  }

  /* ---------- small form pieces ---------- */
  function Counter(p) {
    var over = p.over, id = p.id;
    return h`<span id=${id} className=${cx('ch-count', over && 'is-over', p.warn && 'is-warn')} role="status">${p.children}</span>`;
  }
  function Field(p) {
    return h`<div className=${cx('ch-field', p.wide && 'is-wide')}><div className="ch-field-h"><label htmlFor=${p.id}>${p.label}</label>${p.count || null}</div>${p.children}
      ${p.note ? h`<p className="ch-note" id=${p.id + '-note'}>${p.note}</p>` : null}</div>`;
  }
  function lockNote(level) { return level === 'locked' ? 'Locked by the brand kit. Ask someone with the brand role to change it.' : (level === 'position' ? 'Position only: the words are set by the brand kit.' : ''); }

  /* ---------- previews ---------- */
  function SmsPreview(p) {
    var f = p.f, info = CH().smsInfo(f);
    return h`<div className="ch-pv ch-pv-sms" aria-label="Text message preview">
      <p className="ch-pv-from">${str(f.sender) || 'Your brand'} ${DOT} now</p>
      ${f.mms && f.mediaId ? h`<div className="ch-pv-mms"><${Scene} imageId=${f.mediaId} style=${{ width: '100%', height: 110, objectFit: 'cover', borderRadius: 10 }} /></div>` : null}
      <p className="ch-bubble" id="ch-sms-bubble">${info.body || 'Your text appears here.'}</p>
      <p className="ch-pv-meta">${info.encoding} ${DOT} ${plural(info.segments, 'segment')}${info.mms ? ' ' + DOT + ' picture messages bill as ' + info.billed : ''}</p>
    </div>`;
  }
  function PushPreview(p) {
    var f = p.f, os = p.os, ps = React.useState(false), exp = ps[0], setExp = ps[1], t = CH().pushPayload(f).aps.alert;
    var brand = (CH().brandName ? CH().brandName(p.world) : 'Your brand');
    return h`<div className="ch-pv ch-pv-push" aria-label="Lock screen preview">
      <div className="ch-seg" role="radiogroup" aria-label="Phone">
        <button type="button" role="radio" aria-checked=${os === 'ios' ? 'true' : 'false'} className=${cx('ch-seg-b', os === 'ios' && 'is-on')} onClick=${function () { p.onOs('ios'); }}>iPhone</button>
        <button type="button" role="radio" aria-checked=${os === 'android' ? 'true' : 'false'} className=${cx('ch-seg-b', os === 'android' && 'is-on')} onClick=${function () { p.onOs('android'); }}>Android</button>
        <button type="button" aria-pressed=${exp ? 'true' : 'false'} className=${cx('ch-seg-b', exp && 'is-on')} onClick=${function () { setExp(!exp); }}>${exp ? 'Expanded' : 'Collapsed'}</button></div>
      <div className=${cx('ch-lock', 'is-' + os)}>
        <p className="ch-lock-time">9:41</p>
        <div className=${cx('ch-notif', exp && 'is-exp')}>
          <p className="ch-notif-app"><span className="ch-notif-icon" aria-hidden="true"></span>${brand} ${DOT} now</p>
          <p className="ch-notif-title" id="ch-push-title-pv">${t.title || 'Title'}</p>
          <p className=${cx('ch-notif-body', !exp && 'is-clamp')}>${t.body || 'Body'}</p>
          ${exp && str(f.image) ? h`<p className="ch-notif-img">Picture from ${str(f.image).replace(/^https:\/\//, '').slice(0, 40)}</p>` : null}
          ${exp && (f.actions || []).length ? h`<p className="ch-notif-actions">${(f.actions || []).map(function (a, i) { return h`<span key=${i}>${a.label}</span>`; })}</p>` : null}
        </div></div>
      <p className="ch-pv-meta">${os === 'ios' ? 'iPhone' : 'Android'} lock screen. Phones cut long text off in slightly different places.</p>
    </div>`;
  }
  function SocialPreview(p) {
    var f = p.f, info = CH().socialInfo(f), ratio = CH().RATIO[f.ratio] || 1, txt = str(f.text), cut = info.seeMore && Array.from(txt).length > info.seeMore ? Array.from(txt).slice(0, info.seeMore).join('') : null;
    return h`<div className="ch-pv ch-pv-social" aria-label=${info.net.label + ' post preview'}>
      <p className="ch-pv-from"><b>${CH().brandName(p.world)}</b> ${DOT} ${info.net.label}</p>
      <div className="ch-feed-img" style=${{ aspectRatio: String(ratio) }}><${Scene} imageId=${f.imageId} style=${{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 0 }} /></div>
      <p className="ch-feed-text">${cut !== null ? [cut, h`<span key="m" className="ch-seemore"> ${ELL} See more</span>`] : txt || 'Your post appears here.'}</p>
    </div>`;
  }
  function SearchPreview(p) {
    var combos = CH().rsaCombos(p.f, 3), f = p.f, url = str(f.finalUrl).replace(/^https?:\/\//, '').replace(/\/.*$/, '') || 'example.com';
    return h`<div className="ch-pv ch-pv-search" aria-label="Search result preview">
      ${combos.length ? combos.map(function (c, i) {
        return h`<div className="ch-serp" key=${i}><p className="ch-serp-url"><b>Ad</b> ${DOT} ${url}${f.path1 ? '/' + f.path1 : ''}${f.path2 ? '/' + f.path2 : ''}</p>
          <p className="ch-serp-h">${c.headlines.join(' | ')}</p><p className="ch-serp-d">${c.description}</p></div>`;
      }) : h`<p className="ch-note">Add at least ${CH().LIMITS.rsa.headlineMin} headlines and ${CH().LIMITS.rsa.descriptionMin} descriptions to see how the ad can read.</p>`}
      <p className="ch-pv-meta">Google picks combinations; these are three of many. Pinned lines always show where you pinned them.</p></div>`;
  }
  function DisplayPreview(p) {
    var f = p.f, ratio = CH().RATIO[f.ratio] || 0.8, story = f.placement === 'story', ps = React.useState(true), safe = ps[0], setSafe = ps[1], o = f.overlay || {}, mi = CH().metaInfo(f), S0 = mi.safe;
    return h`<div className="ch-pv ch-pv-display" aria-label="Display ad preview">
      <label className="ch-check"><input type="checkbox" id="ch-safe-toggle" checked=${safe} onChange=${function (e) { setSafe(e.target.checked); }} /> Show the areas Stories and Reels cover</label>
      <div className=${cx('ch-ad', story && 'is-story')} style=${{ aspectRatio: String(ratio) }}>
        <${Scene} imageId=${f.imageId} style=${{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 0 }} />
        ${safe && story ? h`<span className="ch-safe is-top" style=${{ height: S0.top + '%' }} aria-hidden="true"></span><span className="ch-safe is-bottom" style=${{ height: S0.bottom + '%' }} aria-hidden="true"></span>` : null}
        ${str(o.text).trim() ? h`<span className=${cx('ch-ad-text', mi.unsafe && 'is-bad')} style=${{ top: (+o.y0 || 0) + '%', height: Math.max(6, (+o.y1 || 0) - (+o.y0 || 0)) + '%' }}>${o.text}</span>` : null}
      </div>
      <p className="ch-feed-text"><b>${f.headline || 'Headline'}</b>${f.description ? ' ' + DOT + ' ' + f.description : ''}</p>
      <p className="ch-feed-text">${Array.from(str(f.primaryText)).length > mi.primaryShown ? [Array.from(str(f.primaryText)).slice(0, mi.primaryShown).join(''), h`<span key="m" className="ch-seemore"> ${ELL} See more</span>`] : (f.primaryText || 'Primary text')}</p>
      <p className="ch-pv-meta">Safe areas are third-party figures (top ${S0.top}%, bottom ${S0.bottom}%). Check Meta’s own guide before you rely on them.</p></div>`;
  }

  /* ---------- editors ---------- */
  function SmsEditor(p) {
    var f = p.f, set = p.set, info = CH().smsInfo(f), lk = p.lock('text'), lo = p.lock('optOut'), ls = p.lock('sender');
    return h`<div className="ch-form">
      <${Field} id="ch-sms-text" label="Message" wide=${true} note=${lockNote(lk)}
        count=${h`<${Counter} id="ch-sms-count" over=${info.segments > 3}>${info.units} ${info.encoding === 'UCS-2' ? 'units' : 'characters'} ${DOT} ${plural(info.segments, 'segment')} ${DOT} ${info.encoding}<//>`}>
        <textarea id="ch-sms-text" className="st-in ch-ta" rows="4" value=${f.text} readOnly=${lk !== 'editable' && !p.role.brand} onChange=${function (e) { set({ text: e.target.value }); }}></textarea>
        <p className="ch-note">${info.segments <= 1 ? info.left + ' left in this segment.' : 'Each segment after the first holds ' + info.perSegment + ' (' + info.encoding + ').'} Use <code>{link}</code> for the short link: it is counted as ${CH().LIMITS.sms.shortLinkLength} characters, not the long address.
          <button type="button" className="ct-link" id="ch-sms-insert-link" onClick=${function () { if (str(f.text).indexOf('{link}') < 0) set({ text: (str(f.text) + ' {link}').trim() }); }}>Insert link</button></p>
      <//>
      <${Field} id="ch-sms-optout" label="Opt-out wording" note=${lockNote(lo)}><input id="ch-sms-optout" className="st-in" value=${f.optOut} readOnly=${lo !== 'editable' && !p.role.brand} onChange=${function (e) { set({ optOut: e.target.value }); }} /><//>
      <${Field} id="ch-sms-sender" label="Sender name" note=${lockNote(ls)}><input id="ch-sms-sender" className="st-in" value=${f.sender} maxLength="20" readOnly=${ls !== 'editable' && !p.role.brand} onChange=${function (e) { set({ sender: e.target.value }); }} /><//>
      <${Field} id="ch-sms-link" label="Link address" note="The page the short link opens. Always https."><input id="ch-sms-link" className="st-in" value=${f.link} placeholder="https://" onChange=${function (e) { set({ link: e.target.value }); }} /><//>
      <label className="ch-check"><input type="checkbox" id="ch-sms-mms" checked=${!!f.mms} onChange=${function (e) { set({ mms: e.target.checked }); }} /> Send with a picture (MMS bills as ${CH().LIMITS.sms.mmsBilledSegments} segments)</label>
      ${f.mms ? h`<${Field} id="ch-sms-media" label="Picture"><select id="ch-sms-media" className="st-in" value=${f.mediaId} onChange=${function (e) { set({ mediaId: e.target.value }); }}><option value="">Pick a picture</option>${p.images.map(function (i) { return h`<option key=${i.id} value=${i.id}>${i.name}</option>`; })}</select><//>` : null}
    </div>`;
  }
  function PushEditor(p) {
    var f = p.f, set = p.set, pi = CH().pushInfo(f), L = CH().LIMITS.push, ll = p.lock('deepLink'), acts = f.actions || [];
    var pct = Math.min(100, Math.round(pi.bytes / pi.max * 100));
    function setAct(i, patch) { var a = acts.map(function (x, k) { return k === i ? Object.assign({}, x, patch) : x; }); set({ actions: a }); }
    return h`<div className="ch-form">
      <${Field} id="ch-push-title" label="Title" count=${h`<${Counter} id="ch-push-title-count" warn=${Array.from(str(f.title)).length > L.titleLine}>${Array.from(str(f.title)).length}/${L.titleLine}<//>`}><input id="ch-push-title" className="st-in" value=${f.title} onChange=${function (e) { set({ title: e.target.value }); }} /><//>
      <${Field} id="ch-push-body" label="Body" wide=${true} count=${h`<${Counter} id="ch-push-body-count" warn=${Array.from(str(f.body)).length > L.bodyLine}>${Array.from(str(f.body)).length}/${L.bodyLine}<//>`}><textarea id="ch-push-body" className="st-in ch-ta" rows="3" value=${f.body} onChange=${function (e) { set({ body: e.target.value }); }}></textarea><//>
      <div className="ch-bytes" id="ch-push-bytes" role="status" aria-label="Payload size"><div className=${cx('chn-meter', 'is-' + pi.level)}><span style=${{ width: pct + '%' }}></span></div>
        <p className=${cx('ch-note', pi.level !== 'ok' && 'is-' + pi.level)}><b>${pi.bytes.toLocaleString()}</b> of ${pi.max.toLocaleString()} bytes ${DOT} warning above ${pi.warnAt.toLocaleString()}. Emoji count 4 bytes each.</p></div>
      <${Field} id="ch-push-image" label="Picture link" note="An https address the phone fetches. Optional."><input id="ch-push-image" className="st-in" value=${f.image} placeholder="https://" onChange=${function (e) { set({ image: e.target.value }); }} /><//>
      <${Field} id="ch-push-link" label="Where a tap goes" note=${lockNote(ll)}><input id="ch-push-link" className="st-in" value=${f.deepLink} placeholder="https://, or fernway://cart" readOnly=${ll !== 'editable' && !p.role.brand} onChange=${function (e) { set({ deepLink: e.target.value }); }} /><//>
      <div className="ch-field is-wide"><div className="ch-field-h"><span>Action buttons</span><${Counter} over=${acts.length > L.actions}>${acts.length}/${L.actions}<//></div>
        ${acts.map(function (a, i) {
          return h`<div className="ch-row" key=${i}><input aria-label=${'Button ' + (i + 1) + ' label'} className="st-in" value=${a.label} maxLength="20" onChange=${function (e) { setAct(i, { label: e.target.value }); }} />
            <input aria-label=${'Button ' + (i + 1) + ' link'} className="st-in" value=${a.link} placeholder="https://" onChange=${function (e) { setAct(i, { link: e.target.value }); }} />
            <button type="button" className="ch-x" aria-label=${'Remove button ' + (i + 1)} onClick=${function () { set({ actions: acts.filter(function (x, k) { return k !== i; }) }); }}>×</button></div>`;
        })}
        ${acts.length < L.actions ? h`<button type="button" className="ct-link" id="ch-push-add-action" onClick=${function () { set({ actions: acts.concat([{ label: '', link: '' }]) }); }}>Add a button</button>` : null}</div>
    </div>`;
  }
  function SocialEditor(p) {
    var f = p.f, set = p.set, info = CH().socialInfo(f), nets = CH().LIMITS.social, lk = p.lock('text');
    return h`<div className="ch-form">
      <${Field} id="ch-social-net" label="Network"><select id="ch-social-net" className="st-in" value=${f.network} onChange=${function (e) { set({ network: e.target.value, ratio: nets[e.target.value].ratios[0] }); }}>${Object.keys(nets).map(function (k) { return h`<option key=${k} value=${k}>${nets[k].label}</option>`; })}</select><//>
      <${Field} id="ch-social-ratio" label="Picture shape" note=${'Used on ' + info.net.label + ': ' + info.ratios.join(', ')}><select id="ch-social-ratio" className="st-in" value=${f.ratio} onChange=${function (e) { set({ ratio: e.target.value }); }}>${Object.keys(CH().RATIO).map(function (k) { return h`<option key=${k} value=${k}>${k}${info.ratios.indexOf(k) < 0 ? ' (not used here)' : ''}</option>`; })}</select><//>
      <${Field} id="ch-social-text" label="Post" wide=${true} note=${lockNote(lk)} count=${h`<${Counter} id="ch-social-count" over=${info.over}>${info.chars}/${info.max.toLocaleString()}${info.maxTags ? ' ' + DOT + ' ' + info.tags + '/' + info.maxTags + ' hashtags' : ''}<//>`}>
        <textarea id="ch-social-text" className="st-in ch-ta" rows="5" value=${f.text} readOnly=${lk !== 'editable' && !p.role.brand} onChange=${function (e) { set({ text: e.target.value }); }}></textarea><//>
      <${Field} id="ch-social-img" label="Picture"><select id="ch-social-img" className="st-in" value=${f.imageId} onChange=${function (e) { set({ imageId: e.target.value }); }}><option value="">No picture</option>${p.images.map(function (i) { return h`<option key=${i.id} value=${i.id}>${i.name}</option>`; })}</select><//>
    </div>`;
  }
  function AssetList(p) {
    // headlines / descriptions with counters and pins; the text is read-only when only the position is open to change
    var L = CH().LIMITS.rsa, list = p.list, max = p.max, len = p.len, pins = p.pins, kind = p.kind, lk = p.lock;
    function upd(i, patch) { p.onChange(list.map(function (x, k) { return k === i ? Object.assign({}, x, patch) : x; })); }
    var ro = lk !== 'editable' && !p.role.brand && lk === 'locked', textRo = lk !== 'editable' && !p.role.brand;
    return h`<div className="ch-field is-wide" id=${'ch-' + kind}><div className="ch-field-h"><span>${p.title}</span><${Counter} id=${'ch-' + kind + '-count'} over=${list.length > max}>${list.filter(function (x) { return str(x.text).trim(); }).length}/${max}<//></div>
      ${lk !== 'editable' ? h`<p className="ch-note">${lockNote(lk)}</p>` : null}
      ${list.map(function (a, i) {
        var w = CH().adWidth(a.text), bad = w > len;
        return h`<div className="ch-row ch-asset" key=${i}>
          <input id=${'ch-' + kind + '-' + i} aria-label=${p.single + ' ' + (i + 1)} aria-invalid=${bad ? 'true' : 'false'} className=${cx('st-in', bad && 'is-bad')} value=${a.text} readOnly=${textRo} onChange=${function (e) { upd(i, { text: e.target.value }); }} />
          <span className=${cx('ch-count', bad && 'is-over')} id=${'ch-' + kind + '-len-' + i}>${w}/${len}</span>
          <select aria-label=${p.single + ' ' + (i + 1) + ' pin'} className="st-in ch-pin" value=${a.pin || 0} onChange=${function (e) { upd(i, { pin: +e.target.value }); }}><option value="0">No pin</option>${pins.map(function (n) { return h`<option key=${n} value=${n}>Pin to ${n}</option>`; })}</select>
          <button type="button" className="ch-x" aria-label=${'Remove ' + p.single.toLowerCase() + ' ' + (i + 1)} disabled=${textRo} onClick=${function () { p.onChange(list.filter(function (x, k) { return k !== i; })); }}>×</button></div>`;
      })}
      ${list.length < max && !textRo ? h`<button type="button" className="ct-link" id=${'ch-' + kind + '-add'} onClick=${function () { p.onChange(list.concat([{ text: '', pin: 0 }])); }}>Add ${p.single.toLowerCase()}</button>` : null}</div>`;
  }
  function SearchEditor(p) {
    var f = p.f, set = p.set, L = CH().LIMITS.rsa, info = CH().rsaInfo(f);
    return h`<div className="ch-form">
      <p className="ch-note" id="ch-rsa-strength">Ad strength: <b>${info.strength}</b>. ${info.headlines} of ${L.headlines} headlines and ${info.descriptions} of ${L.descriptions} descriptions. Pin only what must always appear.</p>
      <${AssetList} kind="headlines" title="Headlines" single="Headline" list=${f.headlines || []} max=${L.headlines} len=${L.headlineLen} pins=${[1, 2, 3]} lock=${p.lock('headlines')} role=${p.role} onChange=${function (v) { set({ headlines: v }); }} />
      <${AssetList} kind="descriptions" title="Descriptions" single="Description" list=${f.descriptions || []} max=${L.descriptions} len=${L.descriptionLen} pins=${[1, 2]} lock=${p.lock('descriptions')} role=${p.role} onChange=${function (v) { set({ descriptions: v }); }} />
      <${Field} id="ch-rsa-p1" label="Path 1" count=${h`<${Counter} over=${CH().adWidth(f.path1) > L.pathLen}>${CH().adWidth(f.path1)}/${L.pathLen}<//>`}><input id="ch-rsa-p1" className="st-in" value=${f.path1} onChange=${function (e) { set({ path1: e.target.value }); }} /><//>
      <${Field} id="ch-rsa-p2" label="Path 2" count=${h`<${Counter} over=${CH().adWidth(f.path2) > L.pathLen}>${CH().adWidth(f.path2)}/${L.pathLen}<//>`}><input id="ch-rsa-p2" className="st-in" value=${f.path2} onChange=${function (e) { set({ path2: e.target.value }); }} /><//>
      <${Field} id="ch-rsa-url" label="Final URL" wide=${true}><input id="ch-rsa-url" className="st-in" value=${f.finalUrl} placeholder="https://" onChange=${function (e) { set({ finalUrl: e.target.value }); }} /><//>
    </div>`;
  }
  function DisplayEditor(p) {
    var f = p.f, set = p.set, mi = CH().metaInfo(f), o = f.overlay || { text: '', y0: 14, y1: 40 }, lp = p.lock('primaryText'), lh = p.lock('headline');
    function setO(patch) { set({ overlay: Object.assign({}, o, patch) }); }
    return h`<div className="ch-form">
      <${Field} id="ch-ad-place" label="Placement"><select id="ch-ad-place" className="st-in" value=${f.placement} onChange=${function (e) { var st = e.target.value === 'story'; set({ placement: e.target.value, ratio: st ? '9:16' : '4:5' }); }}><option value="feed">Feed (4:5 or 1:1)</option><option value="story">Stories and Reels (9:16)</option></select><//>
      <${Field} id="ch-ad-ratio" label="Picture shape"><select id="ch-ad-ratio" className="st-in" value=${f.ratio} onChange=${function (e) { set({ ratio: e.target.value }); }}>${['4:5', '1:1', '9:16'].map(function (k) { return h`<option key=${k} value=${k}>${k}</option>`; })}</select><//>
      <${Field} id="ch-ad-primary" label="Primary text" wide=${true} note=${lockNote(lp)} count=${h`<${Counter} id="ch-ad-primary-count" warn=${mi.primary > mi.primaryShown}>${mi.primary} ${DOT} first ${mi.primaryShown} show<//>`}><textarea id="ch-ad-primary" className="st-in ch-ta" rows="3" value=${f.primaryText} readOnly=${lp !== 'editable' && !p.role.brand} onChange=${function (e) { set({ primaryText: e.target.value }); }}></textarea><//>
      <${Field} id="ch-ad-headline" label="Headline" note=${lockNote(lh)} count=${h`<${Counter} warn=${mi.headline > mi.headlineMax}>${mi.headline}/${mi.headlineMax}<//>`}><input id="ch-ad-headline" className="st-in" value=${f.headline} readOnly=${lh !== 'editable' && !p.role.brand} onChange=${function (e) { set({ headline: e.target.value }); }} /><//>
      <${Field} id="ch-ad-desc" label="Description" count=${h`<${Counter} warn=${mi.description > mi.descriptionMax}>${mi.description}/${mi.descriptionMax}<//>`}><input id="ch-ad-desc" className="st-in" value=${f.description} onChange=${function (e) { set({ description: e.target.value }); }} /><//>
      <${Field} id="ch-ad-img" label="Picture"><select id="ch-ad-img" className="st-in" value=${f.imageId} onChange=${function (e) { set({ imageId: e.target.value }); }}><option value="">No picture</option>${p.images.map(function (i) { return h`<option key=${i.id} value=${i.id}>${i.name}</option>`; })}</select><//>
      <${Field} id="ch-ad-ov-text" label="Words on the picture" wide=${true}><input id="ch-ad-ov-text" className="st-in" value=${o.text} onChange=${function (e) { setO({ text: e.target.value }); }} /><//>
      <${Field} id="ch-ad-ov-y0" label=${'Text starts ' + (+o.y0 || 0) + '% from the top'}><input id="ch-ad-ov-y0" type="range" min="0" max="90" step="1" value=${+o.y0 || 0} onChange=${function (e) { var v = +e.target.value; setO({ y0: v, y1: Math.max(+o.y1 || 0, v + 6) }); }} /><//>
      <${Field} id="ch-ad-ov-y1" label=${'Text ends ' + (+o.y1 || 0) + '% from the top'}><input id="ch-ad-ov-y1" type="range" min="6" max="100" step="1" value=${+o.y1 || 0} onChange=${function (e) { var v = +e.target.value; setO({ y1: v, y0: Math.min(+o.y0 || 0, v - 6) }); }} /><//>
    </div>`;
  }

  /* ---------- the checks ---------- */
  function Checks(p) {
    var res = p.res, fixable = res.issues.filter(function (i) { return i.fix; }).length;
    return h`<section className="ch-checks" id="ch-checks" aria-label="Checks">
      <p className="ch-checks-h"><b>${res.issues.length ? plural(res.counts.error, 'problem') + ', ' + plural(res.counts.warn, 'warning') + (res.counts.info ? ', ' + plural(res.counts.info, 'note') : '') : 'No problems found.'}</b>
        ${fixable ? h`<${Btn} size="sm" kind="secondary" id="ch-fix-all" onClick=${p.onFixAll}>Fix all (${fixable})<//>` : null}</p>
      <ul className="ch-issues">${res.issues.map(function (i) {
        return h`<li key=${i.id} className=${'ch-issue is-' + i.severity} data-rule=${i.rule}><span className="ch-issue-t"><b>${i.title}</b> <span>${i.detail}</span></span>
          ${i.fix ? h`<${Btn} size="sm" kind="secondary" className="ch-fix" id=${'ch-fix-' + i.id} onClick=${function () { p.onFix(i); }}>${i.fix.label}<//>` : null}</li>`;
      })}</ul>
      <p className="ch-sim" id="ch-sim">${res.note}</p></section>`;
  }

  /* ---------- the studio ---------- */
  function ChannelStudio(p) {
    var world = MC.hooks.useSelect(function (x) { return x; }), role = useRole(), M = S.model, C = CH();
    var init = React.useMemo(function () {
      var d = null;
      if (p.designId) { var rec = world.content && world.content.designs && world.content.designs.byId[p.designId]; if (rec) d = M.fromJSON(clone(rec)); }
      if (!d && p.design) d = M.fromJSON(clone(p.design));
      if (!d) d = (p.blank ? null : C.fromTemplate(p.kind, p.template || null, world)) || C.create(p.kind, world, {}, p.name || '');
      if (p.name && !d.name) d.name = p.name;
      return d;
    }, []);
    var st = React.useState(init), doc = st[0], setDoc = st[1];
    var sv = React.useState(init.id ? M.toJSON(init) : ''), savedJson = sv[0], setSaved = sv[1];
    var ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var cl = React.useState(false), confirmClose = cl[0], setConfirmClose = cl[1];
    var os = React.useState('ios'), osv = os[0], setOs = os[1];
    var root = React.useRef(null);
    var dirty = M.toJSON(doc) !== savedJson, f = doc.fields || {}, kind = doc.kind;
    var res = React.useMemo(function () { return C.lint(doc, { world: world }); }, [doc, world]);
    var images = React.useMemo(function () { return imageOptions(world); }, [world.assets]);
    React.useEffect(function () { if (root.current) root.current.focus(); }, []);

    function set(patch) { if (!role.edit) return; setDoc(function (d) { return Object.assign({}, d, { fields: Object.assign({}, d.fields, patch) }); }); }
    function lock(field) { return C.lockOf(world, kind, field); }
    function save() {
      if (!role.edit) { setMsg({ text: 'Your role can’t edit designs.', tone: 'warn' }); return null; }
      var r = dispatch('studio/save', { design: doc });
      if (!r.ok) { setMsg({ text: r.error, tone: 'crit' }); return null; }
      var id = doc.id || r.created[0], rec = MC.store.getState().content.designs.byId[id];
      if (!doc.id && p.messageId) dispatch('studio/attach', { id: id, to: { kind: 'message', id: p.messageId, channel: kind } });
      var saved = Object.assign({}, doc, { id: id, version: rec.version });
      setDoc(saved); setSaved(M.toJSON(saved)); setMsg({ text: 'Saved.', tone: 'good' });
      return saved;
    }
    function close(force) { if (!force && dirty) { setConfirmClose(true); return; } S.close(); if (p.onClose) p.onClose(); }
    function onKeyDown(e) { var mod = e.ctrlKey || e.metaKey; if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } }
    function applyFix(i) { setDoc(function (d) { return C.applyFix(d, i); }); setMsg({ text: i.fix.label + ': done. Save to keep it.', tone: 'info' }); }
    function fixAll() { var r = C.fixAll(doc, { world: world }); setDoc(r.doc); setMsg({ text: 'Fixed ' + plural(r.applied.length, 'problem') + '. Save to keep it.', tone: 'info' }); }

    var props = { f: f, set: set, lock: lock, role: role, images: images, world: world };
    var editor = kind === 'sms' ? h`<${SmsEditor} ...${props} />` : kind === 'push' ? h`<${PushEditor} ...${props} />` : kind === 'social' ? h`<${SocialEditor} ...${props} />` : kind === 'ad-search' ? h`<${SearchEditor} ...${props} />` : h`<${DisplayEditor} ...${props} />`;
    var preview = kind === 'sms' ? h`<${SmsPreview} f=${f} />` : kind === 'push' ? h`<${PushPreview} f=${f} os=${osv} onOs=${setOs} world=${world} />` : kind === 'social' ? h`<${SocialPreview} f=${f} world=${world} />` : kind === 'ad-search' ? h`<${SearchPreview} f=${f} />` : h`<${DisplayPreview} f=${f} />`;
    var sendInfo = kind === 'sms' ? CH().smsInfo(f).body : (kind === 'push' ? JSON.stringify(CH().pushPayload(f), null, 2) : null);
    var attached = doc.id && world.content.designs.byId[doc.id] && world.content.designs.byId[doc.id].attached, att = attached && attached.kind === 'message' ? MC.content.message(world, attached.id) : null;
    var blocked = res.counts.error;
    return h`<div className="st-root ch-root" ref=${root} tabIndex="-1" role="dialog" aria-modal="true" aria-label="Design studio" onKeyDown=${onKeyDown}>
      <header className="st-top">
        <button type="button" className="st-close" id="st-close" aria-label="Close the studio" onClick=${function () { close(false); }}><${Icon} name="arrow-left" /></button>
        <input className="st-name" id="st-name" aria-label="Design name" value=${doc.name} placeholder=${'Untitled ' + M.KIND_LABEL[kind].toLowerCase()} maxLength="80" onChange=${function (e) { var v = e.target.value; setDoc(function (d) { return Object.assign({}, d, { name: v }); }); }} />
        <span className="st-kind">${M.KIND_LABEL[kind]}${att ? ' ' + DOT + ' from ' + att.name : ''}</span>
        <div className="st-actions">
          <button type="button" className=${cx('st-chip', blocked && 'is-bad', !res.issues.length && 'is-ok')} id="st-issues" onClick=${function () { var el = document.getElementById('ch-checks'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }}>${res.issues.length ? plural(res.issues.length, 'check') : 'No problems'}</button>
          <${Btn} size="sm" kind="primary" id="st-save" disabled=${!role.edit} onClick=${save}>${dirty ? 'Save' : 'Saved'}<//>
        </div>
      </header>
      ${confirmClose ? h`<div className="st-bar st-bar--warn" role="alertdialog" aria-label="Unsaved changes"><span>You have changes that are not saved.</span>
        <${Btn} size="sm" kind="primary" onClick=${function () { if (save()) close(true); }}>Save and close<//><${Btn} size="sm" onClick=${function () { close(true); }}>Discard<//><${Btn} size="sm" kind="ghost" onClick=${function () { setConfirmClose(false); }}>Keep editing<//></div>` : null}
      ${msg ? h`<div className=${cx('st-bar', 'st-bar--' + msg.tone)} role=${msg.tone === 'crit' ? 'alert' : 'status'} id="ch-msg"><span>${msg.text}</span><button type="button" className="st-bar-x" aria-label="Dismiss" onClick=${function () { setMsg(null); }}>×</button></div>` : null}
      ${!role.edit ? h`<div className="st-bar st-bar--warn" role="status"><span>Your role can look at designs but not change them.</span></div>` : null}
      <div className="ch-work">
        <main className="ch-left" aria-label="Words">${editor}</main>
        <aside className="ch-right" aria-label="Preview and checks">${preview}
          <${Checks} res=${res} onFix=${applyFix} onFixAll=${fixAll} />
          ${sendInfo !== null && MC.ui.Details ? h`<${MC.ui.Details} id="ch-send" summary="What a test would send"><pre className="ch-json" tabIndex="0">${sendInfo}</pre><p className="ch-note">Nothing is sent from here yet. This is exactly what would go to your own phone.</p><//>` : null}
        </aside>
      </div></div>`;
  }
  S.ChannelStudio = ChannelStudio;
})();
