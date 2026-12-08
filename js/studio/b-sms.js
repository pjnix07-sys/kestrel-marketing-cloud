/* Marketing Cloud - the SMS and MMS builder (registered with MC.studio.builders, shell in js/studio/builder.js).
   The frame is the message thread on a phone (iPhone or Android). You edit the bubble where it sits; the segment counter lives on the frame and says why a
   character forces UCS-2. Add: link, first-name token with a fallback, picture (MMS), opt-out, keyword reply, follow-up message (two at most).
   Fields (see js/core/channels.js): { text, optOut, sender, link, mms, mediaId, keyword: { word, line, answer }, follow: [{ text, afterHours }] }.
   Counting, lint and the short link all come from MC.channels; nothing here counts for itself. Nothing is sent from the builder. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  var React = window.React, B = S.builders;
  if (!React || !MC.html || !B) return;
  var h = MC.html, U = B.ui, AgentTag = U.AgentTag, Pending = U.Pending, DOT = U.DOT, ELL = U.ELL, str = U.str, cx = U.cx, plural = U.plural, Field = U.Field, Counter = U.Counter, Editable = U.Editable, Icon = U.Icon;
  function CH() { return MC.channels; }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function assign(a, b) { return Object.assign({}, a, b); }
  var NAME_RE = /\{first_name(?:\|([^}]*))?\}/;
  var AFTER = [[1, '1 hour'], [4, '4 hours'], [24, '1 day'], [48, '2 days']];
  function afterLabel(n) { var o = AFTER.filter(function (x) { return x[0] === n; })[0]; return o ? o[1] : n + ' hours'; }
  function hasLink(f) { return str(f.text).indexOf('{link}') >= 0; }
  function hasName(f) { return NAME_RE.test(str(f.text)); }
  function lockedFor(ctx, field) { return ctx.lock(field) !== 'editable' && !ctx.role.brand; }
  function followIndex(id) { var m = /^follow-(\d+)$/.exec(id); return m ? +m[1] : -1; }
  function sceneOf(p) { var Sc = MC.ui && MC.ui.Scene; return p.imageId && Sc ? h`<${Sc} imageId=${p.imageId} title=${p.title || ''} style=${p.style} />` : h`<span className="ch-noimg" style=${p.style}>No picture</span>`; }

  /* ---------- the spec ---------- */
  function structure(f, ctx) {
    var out = [{ id: 'sender', label: 'Sender', icon: 'user', removable: false, movable: false }];
    if (f.mms) out.push({ id: 'media', label: 'Picture', icon: 'image', movable: false });
    out.push({ id: 'text', label: 'Message', icon: 'sms', removable: false, movable: false });
    if (hasLink(f)) out.push({ id: 'link', label: 'Link', icon: 'external', depth: 1, movable: false });
    if (hasName(f)) out.push({ id: 'name', label: 'First name', icon: 'user', depth: 1, movable: false });
    if (f.keyword) out.push({ id: 'keyword', label: 'Keyword reply', icon: 'inbox', movable: false });
    if (str(f.optOut).trim()) out.push({ id: 'optOut', label: 'Opt-out line', icon: 'shield', movable: false, removable: !lockedFor(ctx, 'optOut') });
    arr(f.follow).forEach(function (x, i) { out.push({ id: 'follow-' + i, label: 'Follow-up ' + (i + 1), icon: 'sms', movable: true }); });
    return out;
  }
  // Add puts the link or the name where the caret was in the message (spaced so words do not run together); with no caret in it, at the end or the start as before
  function atCaret(x, c, tok, spaced) {
    var t = str(x.text), p = c && c.caretIn ? c.caretIn(t) : -1;
    if (p <= 0 || p >= t.length) return '';   // at the very start or end the usual place is better (a greeting first, a link last)
    var a = t.slice(0, p), b = t.slice(p);
    return a + (!/\s$/.test(a) ? ' ' : '') + tok + (!/^[\s.,!?;:]/.test(b) ? ' ' : '') + b;
  }
  function palette(f, ctx) {
    var max = CH().LIMITS.sms.followUps, nF = arr(f.follow).length, optLock = lockedFor(ctx, 'optOut');
    return [
      { id: 'link', label: 'Link', icon: 'external', note: 'A short link, counted at ' + CH().LIMITS.sms.shortLinkLength + ' characters.', disabled: hasLink(f) ? 'Already in the message' : '',
        add: function (x, c) { return assign(x, { text: atCaret(x, c, '{link}', true) || (str(x.text) + ' {link}').trim(), link: str(x.link) || CH().linkFor(c.world) }); } },
      { id: 'name', label: 'First name', icon: 'user', note: 'With a word to use when we do not know it.', disabled: hasName(f) ? 'Already in the message' : '',
        add: function (x, c) { return assign(x, { text: atCaret(x, c, '{first_name|there}', false) || 'Hi {first_name|there}, ' + str(x.text) }); } },
      { id: 'media', label: 'Picture', icon: 'image', note: 'Makes it a picture message (MMS).', disabled: f.mms ? 'Already on the message' : '',
        add: function (x, c) { return assign(x, { mms: true, mediaId: str(x.mediaId) || (c.images[0] ? c.images[0].id : '') }); } },
      { id: 'optOut', label: 'Opt-out line', icon: 'shield', note: 'Tells people how to stop.', disabled: str(f.optOut).trim() ? 'Already at the end' : (optLock ? 'Set by the brand kit' : ''),
        add: function (x) { return assign(x, { optOut: 'Reply STOP to opt out.' }); } },
      { id: 'keyword', label: 'Keyword reply', icon: 'inbox', note: '“Reply YES for…” and the answer they get.', disabled: f.keyword ? 'Already on the message' : '',
        add: function (x) { return assign(x, { keyword: { word: 'YES', line: 'Reply YES for early access.', answer: 'You are on the list. We will text you first.' } }); } },
      { id: 'follow', label: 'Follow-up message', icon: 'sms', note: 'A second text later in the same thread.', disabled: nF >= max ? 'Two follow-ups at most' : '',
        add: function (x, c) { return assign(x, { link: str(x.link) || CH().linkFor(c.world), follow: arr(x.follow).concat([{ text: 'Last call: it ends tonight. {link}', afterHours: 24 }]) }); } }
    ];
  }
  function move(f, id, dir) {
    var i = followIndex(id), list = arr(f.follow).slice(), j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return f;
    var t = list[i]; list[i] = list[j]; list[j] = t;
    return assign(f, { follow: list });
  }
  function remove(f, id) {
    var n = assign(f, {}), i = followIndex(id);
    if (id === 'link') n.text = str(f.text).replace(/\s*\{link\}/g, '').trim();
    else if (id === 'name') n.text = str(f.text).replace(/\s*\{first_name(?:\|[^}]*)?\},?/, '').replace(/\s{2,}/g, ' ').trim();
    else if (id === 'media') { n.mms = false; n.mediaId = ''; }
    else if (id === 'keyword') delete n.keyword;
    else if (id === 'optOut') n.optOut = '';
    else if (i >= 0) n.follow = arr(f.follow).filter(function (x, k) { return k !== i; });
    else return f;
    return n;
  }
  function setText(f, id, text, ctx) {
    var i = followIndex(id);
    if (id === 'text') return assign(f, { text: text });
    if (id === 'optOut') return assign(f, { optOut: text });
    if (id === 'sender') return assign(f, { sender: text.slice(0, 20) });
    if (id === 'keyword.line') return assign(f, { keyword: assign(f.keyword, { line: text }) });
    if (id === 'keyword.answer') return assign(f, { keyword: assign(f.keyword, { answer: text }) });
    if (i >= 0) return assign(f, { follow: arr(f.follow).map(function (x, k) { return k === i ? assign(x, { text: text }) : x; }) });
    return f;
  }
  function fieldPart(field) { return { text: 'text', optOut: 'optOut', sender: 'sender', mediaId: 'media', mms: 'media', keyword: 'keyword', link: 'link' }[field] || (followIndex(field) >= 0 ? field : null); }

  /* ---------- the frame ---------- */
  function tokenView(f, onSelect) {
    return function (text) {
      return CH().smsChips(text, f).map(function (c, i) {
        if (c.t === 'link') return h`<span key=${i} className="bld-chip is-link" data-bid="link" onClick=${function (e) { e.stopPropagation(); onSelect('link'); }}>${c.v.replace(/^https:\/\//, '')}</span>`;
        if (c.t === 'name') return h`<span key=${i} className=${cx('bld-chip', 'is-name', !c.fallback && 'is-bare')} data-bid="name" title=${c.fallback ? 'First name, or “' + c.fallback + '” if we do not know it' : 'First name. No fallback yet.'} onClick=${function (e) { e.stopPropagation(); onSelect('name'); }}>${c.v}</span>`;
        return c.v;
      });
    };
  }
  function Counts(p) {
    var f = p.f, info = CH().smsInfo(f), L = CH().LIMITS.sms, fix = null;
    var bad = Array.from(new Set(info.nonGsm)).slice(0, 4), smart = info.nonGsm.length && info.nonGsm.every(function (c) { return CH().smsAscii(c) !== c; });
    var pips = []; for (var i = 0; i < Math.max(1, Math.min(info.segments, 6)); i++) pips.push(i);
    return h`<div className="bld-counts">
      <p id="ch-sms-count" className=${cx('bld-count', info.segments > L.maxSegmentsWarn && 'is-warn')} role="status" aria-live="polite">${info.units} characters ${DOT} ${plural(info.segments, 'segment')} ${DOT} ${info.encoding}${info.segments <= 1 ? ' ' + DOT + ' ' + info.left + ' left' : ''}</p>
      <span className="bld-pips" aria-hidden="true">${pips.map(function (k) { return h`<i key=${k} className="bld-pip"></i>`; })}${info.segments > 6 ? h`<small>+</small>` : null}</span>
      ${info.mms ? h`<p className="bld-count-n">Picture message: billed as ${info.billed} segments.</p>` : null}
      ${info.encoding === 'UCS-2' ? h`<p className="bld-count-n is-warn" id="ch-sms-ucs">“${bad.join(' ')}” ${bad.length > 1 ? 'are not' : 'is not'} in the standard SMS alphabet, so this text uses UCS-2: ${info.perSegment} characters a segment instead of ${L.gsmPart}.
        ${smart && p.onAscii ? h` <button type="button" className="ct-link bld-fixnow" onClick=${p.onAscii}>Use straight quotes</button>` : null}</p>` : null}
    </div>`;
  }
  function Frame(p) {
    var f = p.fields, ctx = p.ctx, ro = p.readOnly, os = p.platform || 'ios', sel = p.selectedId, pick = p.onSelect, who = str(f.sender) || 'Your brand';
    var textLocked = ro || lockedFor(ctx, 'text'), kw = f.keyword, follows = arr(f.follow), view = tokenView(f, pick);
    function bubbleProps(id, label, value, extra) {
      return Object.assign({ label: label, value: value, selected: sel === (extra && extra.part || id), readOnly: ro, onSelect: function () { pick(extra && extra.part || id); }, onChange: function (t) { p.onEditText(id, t); } }, extra || {});
    }
    var inBub = function (kids, cls) { return h`<div className=${cx('bld-bub', 'is-in', cls)}>${kids}</div>`; };
    /* the agent beside you (js/ui/companion.js): a part it is working on is outlined with its label; a change it suggests is drawn inline with Keep and Drop */
    var ag = p.agent, mark = function (field, label, node) { return h`<${AgentTag} agent=${ag} field=${field}><${Pending} agent=${ag} field=${field} label=${label}>${node}<//><//>`; };
    return h`<div className="bld-phonewrap">
      <${Counts} f=${f} onAscii=${ro ? null : function () { p.set(function (x) { return assign(x, { text: CH().smsAscii(x.text), optOut: CH().smsAscii(x.optOut) }); }); }} />
      <div className=${cx('bld-phone', 'is-' + os, p.dark && 'is-dark')} role="group" aria-label=${(os === 'ios' ? 'iPhone' : 'Android') + ' text message thread'}>
        <div className="bld-status" aria-hidden="true"><span>9:41</span><span className="bld-status-r">5G</span></div>
        <div className=${cx('bld-ph-head', sel === 'sender' && 'is-sel')} data-bid="sender">
          <span className="bld-avatar" aria-hidden="true">${who.slice(0, 1).toUpperCase()}</span>
          <${Editable} tag="span" className="bld-sender" id="ch-sms-sender-pv" bid="sender" ...${{ label: 'sender name', value: f.sender, selected: sel === 'sender', readOnly: ro || lockedFor(ctx, 'sender'), placeholder: 'Your brand', onSelect: function () { pick('sender'); }, onChange: function (t) { p.onEditText('sender', t); } }} />
          <span className="bld-ph-sub">${os === 'ios' ? 'Text Message' : 'Text message'}</span>
        </div>
        <div className="bld-thread">
          <p className="bld-stamp">Today 9:41 AM</p>
          ${f.mms ? inBub(h`<div className=${cx('bld-media', sel === 'media' && 'is-sel')} data-bid="media" role="button" tabIndex="0" aria-label="Picture" onClick=${function () { pick('media'); }} onKeyDown=${function (e) { if (e.key === 'Enter') pick('media'); }}>${sceneOf({ imageId: f.mediaId, style: { width: '100%', height: 150, objectFit: 'cover', borderRadius: 0 } })}</div>`, 'is-pic') : null}
          ${inBub(h`${mark('text', 'message', h`<${Editable} id="ch-sms-bubble" tag="div" className="bld-bub-text" multiline=${true} placeholder="Type your message" view=${view} ...${bubbleProps('text', 'message', f.text, { bid: 'text', readOnly: textLocked })} />`)}
            ${kw ? mark('keyword.line', 'keyword line', h`<${Editable} tag="div" className="bld-bub-line" placeholder="Reply YES for…" ...${bubbleProps('keyword.line', 'keyword line', kw.line, { part: 'keyword', bid: 'keyword' })} />`) : null}
            ${str(f.optOut).trim() || sel === 'optOut' ? mark('optOut', 'opt-out line', h`<${Editable} tag="div" className="bld-bub-line is-opt" placeholder="Reply STOP to opt out." ...${bubbleProps('optOut', 'opt-out line', f.optOut, { bid: 'optOut', readOnly: ro || lockedFor(ctx, 'optOut') })} />`) : null}`)}
          ${kw ? h`<div className="bld-bub is-out"><span className="bld-reply" data-bid="keyword" onClick=${function () { pick('keyword'); }}>${str(kw.word).trim() || 'YES'}</span></div>
            ${inBub(mark('keyword.answer', 'keyword answer', h`<${Editable} tag="div" className="bld-bub-text" multiline=${true} placeholder="The answer they get" ...${bubbleProps('keyword.answer', 'keyword answer', kw.answer, { part: 'keyword', bid: 'keyword' })} />`))}` : null}
          ${follows.map(function (x, i) {
            var fi = CH().smsFollowInfo(x, f), id = 'follow-' + i;
            return h`<div key=${i} className="bld-follow"><p className="bld-stamp">${afterLabel(x.afterHours)} later</p>
              ${inBub(h`${mark('follow.' + i + '.text', 'follow-up ' + (i + 1), h`<${Editable} tag="div" className="bld-bub-text" multiline=${true} placeholder="Write the follow-up" view=${view} ...${bubbleProps(id, 'follow-up ' + (i + 1), x.text, { bid: id })} />`)}
                <p className="bld-bub-n" id=${'ch-sms-follow-count-' + i}>${plural(fi.segments, 'segment')} ${DOT} ${fi.encoding}</p>`)}</div>`;
          })}
        </div>
        <div className="bld-composer" aria-hidden="true"><span>${os === 'ios' ? 'Text Message' : 'Text message'}</span></div>
      </div>
      <p className="bld-note">A simulated thread. The link shows a sample short link; nothing is sent from here.</p>
    </div>`;
  }

  /* ---------- the inspector ---------- */
  function Inspector(p) {
    var f = p.fields, set = p.set, id = p.selectedId, ctx = p.ctx, L = CH().LIMITS.sms, info = CH().smsInfo(f), ro = p.readOnly;
    var i = followIndex(id);
    if (id === 'sender') return h`<div className="ch-form"><${Field} id="ch-sms-sender" label="Sender name" count=${h`<${Counter} over=${str(f.sender).length > 20}>${str(f.sender).length}/20<//>`} note=${ctx.lock('sender') !== 'editable' && !ctx.role.brand ? 'Locked by the brand kit. Ask someone with the brand role to change it.' : 'Shown at the top of the thread where the carrier allows it.'}>
      <input id="ch-sms-sender" className="st-in" value=${f.sender} maxLength="20" readOnly=${ro || lockedFor(ctx, 'sender')} onChange=${function (e) { set({ sender: e.target.value }); }} /><//></div>`;
    if (id === 'text') return h`<div className="ch-form">
      <${Field} id="ch-sms-text" label="Message" wide=${true} count=${h`<${Counter} id="ch-sms-count-i" over=${info.segments > L.maxSegmentsWarn}>${plural(info.segments, 'segment')} ${DOT} ${info.encoding}<//>`}
        note=${info.segments <= 1 ? info.left + ' left in this segment. Use {link} for the short link and {first_name|there} for the name.' : 'Each segment after the first holds ' + info.perSegment + ' (' + info.encoding + ').'}>
        <textarea id="ch-sms-text" className="st-in ch-ta" rows="4" value=${f.text} readOnly=${ro || lockedFor(ctx, 'text')} onChange=${function (e) { set({ text: e.target.value }); }}></textarea><//></div>`;
    if (id === 'link') return h`<div className="ch-form">
      <${Field} id="ch-sms-link" label="Where the link goes" note=${!str(f.link) || /^https:\/\//i.test(str(f.link)) ? 'The page the short link opens. Always https.' : 'Use an address that starts with https://'} tone=${str(f.link) && !/^https:\/\//i.test(str(f.link)) ? 'warn' : ''}>
        <input id="ch-sms-link" className="st-in" value=${f.link} placeholder="https://" readOnly=${ro} onChange=${function (e) { set({ link: e.target.value }); }} /><//>
      <p className="ch-note">The text shows <b>${CH().shortLink(f.link).replace(/^https:\/\//, '')}</b>, counted as ${L.shortLinkLength} characters, not the long address.</p></div>`;
    if (id === 'name') { var m = NAME_RE.exec(str(f.text)), fb = m && m[1] != null ? m[1] : '';
      return h`<div className="ch-form"><${Field} id="ch-sms-fallback" label="If we do not know their name, say" note=${fb ? 'The text reads “Hi ' + fb + '”. A long real name can add a segment.' : 'With no word here, people with no name read “Hi ,”.'} tone=${fb ? '' : 'warn'}>
        <input id="ch-sms-fallback" className="st-in" value=${fb} maxLength="20" placeholder="there" readOnly=${ro} onChange=${function (e) { var v = e.target.value.replace(/[}|]/g, ''); set(function (x) { return assign(x, { text: str(x.text).replace(NAME_RE, '{first_name' + (v ? '|' + v : '') + '}') }); }); }} /><//></div>`; }
    if (id === 'media') return h`<div className="ch-form"><${Field} id="ch-sms-media" label="Picture" note=${'Picture messages bill as ' + L.mmsBilledSegments + ' segments.'}>
      <select id="ch-sms-media" className="st-in" value=${f.mediaId} disabled=${ro} onChange=${function (e) { set({ mediaId: e.target.value }); }}><option value="">Pick a picture</option>${p.images.map(function (im) { return h`<option key=${im.id} value=${im.id}>${im.name}</option>`; })}</select><//></div>`;
    if (id === 'keyword' && f.keyword) { var kw = f.keyword;
      return h`<div className="ch-form">
        <${Field} id="ch-sms-kw-word" label="The word people text back"><input id="ch-sms-kw-word" className="st-in" value=${kw.word} maxLength="20" readOnly=${ro} onChange=${function (e) { var v = e.target.value.toUpperCase(); set(function (x) { return assign(x, { keyword: assign(x.keyword, { word: v }) }); }); }} /><//>
        <${Field} id="ch-sms-kw-line" label="The line in the message" note="Joined to the end of the message, before the opt-out."><input id="ch-sms-kw-line" className="st-in" value=${kw.line} readOnly=${ro} onChange=${function (e) { var v = e.target.value; set(function (x) { return assign(x, { keyword: assign(x.keyword, { line: v }) }); }); }} /><//>
        <${Field} id="ch-sms-kw-answer" label="The answer they get" wide=${true} count=${h`<${Counter}>${plural(CH().smsInfo({ text: kw.answer }).segments, 'segment')}<//>`}><textarea id="ch-sms-kw-answer" className="st-in ch-ta" rows="3" value=${kw.answer} readOnly=${ro} onChange=${function (e) { var v = e.target.value; set(function (x) { return assign(x, { keyword: assign(x.keyword, { answer: v }) }); }); }}></textarea><//></div>`; }
    if (id === 'optOut') return h`<div className="ch-form"><${Field} id="ch-sms-optout" label="Opt-out wording" note=${lockedFor(ctx, 'optOut') ? 'Locked by the brand kit. Ask someone with the brand role to change it.' : 'Marketing texts must say how to stop them.'}>
      <input id="ch-sms-optout" className="st-in" value=${f.optOut} readOnly=${ro || lockedFor(ctx, 'optOut')} onChange=${function (e) { set({ optOut: e.target.value }); }} /><//></div>`;
    if (i >= 0 && arr(f.follow)[i]) { var x = f.follow[i], fi = CH().smsFollowInfo(x, f);
      function upd(patch) { set(function (cur) { return assign(cur, { follow: arr(cur.follow).map(function (y, k) { return k === i ? assign(y, patch) : y; }) }); }); }
      return h`<div className="ch-form">
        <${Field} id=${'ch-sms-follow-' + i} label=${'Follow-up ' + (i + 1)} wide=${true} count=${h`<${Counter} over=${fi.segments > L.maxSegmentsWarn}>${plural(fi.segments, 'segment')} ${DOT} ${fi.encoding}<//>`}>
          <textarea id=${'ch-sms-follow-' + i} className="st-in ch-ta" rows="3" value=${x.text} readOnly=${ro} onChange=${function (e) { upd({ text: e.target.value }); }}></textarea><//>
        <${Field} id=${'ch-sms-follow-after-' + i} label="Sent after" note="Later in the same thread."><select id=${'ch-sms-follow-after-' + i} className="st-in" value=${x.afterHours} disabled=${ro} onChange=${function (e) { upd({ afterHours: +e.target.value }); }}>${AFTER.map(function (o) { return h`<option key=${o[0]} value=${o[0]}>${o[1]}</option>`; })}</select><//></div>`; }
    return h`<p className="ch-note">Select a part of the message to change it.</p>`;
  }

  B.register('sms', {
    label: 'Text message (SMS)', noun: 'text', platformLabel: 'Phone', platforms: [{ id: 'ios', label: 'iPhone' }, { id: 'android', label: 'Android' }], defaultPlatform: 'ios', defaultSelected: 'text',
    structure: structure, palette: palette, move: move, remove: remove, setText: setText, fieldPart: fieldPart, Frame: Frame, Inspector: Inspector,
    askHint: 'Describe the text: “weekend sale on jackets, 20% off, ends Sunday”…', companion: { name: 'SMS', role: 'copy' },
    fieldLabels: { text: 'message', optOut: 'opt-out line', sender: 'sender', link: 'link address', mms: 'picture message', mediaId: 'picture' },
    testPayload: function (f) { return [CH().smsInfo(f).body].concat(arr(f.follow).map(function (x, i) { return '(' + afterLabel(x.afterHours) + ' later) ' + CH().smsFollowInfo(x, f).body; })).join('\n\n'); }
  });
})();
