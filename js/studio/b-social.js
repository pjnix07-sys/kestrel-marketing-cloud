/* Marketing Cloud - the social post builder (lane B of "builders for every content type"). Registers the 'social' spec with
   MC.studio.builders (js/studio/builder.js): the real post in Instagram, Facebook, LinkedIn and X frames, carousel cards you add,
   reorder and remove, the caption edited in place with the "more" fold drawn where the network cuts it, hashtags, a first comment, alt
   text per picture and the crop each network uses. Limits and lint come from MC.channels (js/core/channels.js); this file only draws
   and edits `fields`. It also exports MC.studio.bkit, the small shared pieces the ad builders (b-ads.js) use. Nothing is sent from here. */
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
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function len(s) { return Array.from(str(s)).length; }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function Icon(p) { var I = MC.ui && MC.ui.Icon; return I ? h`<${I} name=${p.name} size=${p.size || 16} />` : null; }

  /* ======================= the small shared kit (also used by b-ads.js) ======================= */
  var K = S.bkit = S.bkit || {};
  K.focusNext = false;   // set when a part is clicked in the frame, so its inline editor takes the cursor; never on a Structure click
  K.useRole = function () {
    var by = MC.hooks.useUi ? MC.hooks.useUi(function (s) { return s.persona; }) : null, C = MC.catalog;
    return { edit: !C || !C.can || C.can(by, 'copy'), brand: !C || !C.can || C.can(by, 'legal') };
  };
  K.images = function (world) {
    var A = MC.assets, list = []; try { list = A && A.list ? A.list(world) : []; } catch (e) { list = []; }
    return list.map(function (r) { return { id: r.id, name: r.name || r.alt || r.id, alt: str(r.alt) }; });
  };
  // the first library picture a post or ad does not use yet; deterministic
  K.nextImage = function (used) {
    var ids = ['scene-snow', 'scene-trail', 'scene-forest', 'scene-lake', 'scene-summit', 'scene-campfire'];
    for (var i = 0; i < ids.length; i++) if (used.indexOf(ids[i]) < 0) return ids[i];
    return ids[used.length % ids.length];
  };
  K.sceneAlt = function (id) { var m = MC.ui && MC.ui.Scene && MC.ui.Scene.META, x = m && (m[id] || (Array.isArray(m) ? m.filter(function (r) { return r.id === id; })[0] : null)); return x && x.alt ? str(x.alt) : ''; };
  K.Scene = function Scene(p) {
    var Sc = MC.ui && MC.ui.Scene;
    return p.imageId && Sc ? h`<${Sc} imageId=${p.imageId} title=${p.title || ''} style=${Object.assign({ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 0 }, p.style || null)} />` : h`<span className="bx-noimg"><${Icon} name="image" size=${20} /><span>Add a picture</span></span>`;
  };
  K.Glyph = function Glyph(p) { return h`<svg className=${cx('bx-gl', p.className)} width=${p.size || 18} height=${p.size || 18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d=${p.d} /></svg>`; };
  K.GL = { heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.4A4 4 0 0 1 19 10c0 5.6-7 10-7 10z', comment: 'M4 5h16v11H9l-5 4z', send: 'M21 3L3 11l7 3 3 7z', mark: 'M6 4h12v17l-6-4-6 4z', like: 'M7 11v9H4v-9zM7 11l4-8c2 0 3 1 3 3l-1 4h6a2 2 0 0 1 2 2l-1 6a2 2 0 0 1-2 2H7', share: 'M4 12v7h16v-7M12 3v12M8 7l4-4 4 4', repost: 'M4 9l3-3 3 3M7 6v8a3 3 0 0 0 3 3h3M20 15l-3 3-3-3M17 18v-8a3 3 0 0 0-3-3h-3', more: 'M5 12h.01M12 12h.01M19 12h.01', globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18', view: 'M4 20V10M10 20V4M16 20v-7M22 20H2' };
  K.Counter = function Counter(p) { return h`<span id=${p.id} className=${cx('ch-count', p.over && 'is-over', p.warn && 'is-warn')} role="status">${p.children}</span>`; };
  K.Field = function Field(p) {
    return h`<div className=${cx('ch-field', p.wide && 'is-wide')}><div className="ch-field-h"><label htmlFor=${p.id} className=${MC.studio.builders && MC.studio.builders.sameAsHeading && MC.studio.builders.sameAsHeading(p.label) ? 'ch-sr' : undefined}>${p.label}</label>${p.count || null}</div>${p.children}${p.note ? h`<p className="ch-note" id=${p.id + '-note'}>${p.note}</p>` : null}</div>`;
  };
  K.lockNote = function (level) { return level === 'locked' ? 'Locked by the brand kit. Ask someone with the brand role to change it.' : (level === 'position' ? 'Position only: the words are set by the brand kit.' : ''); };
  K.Seg = function Seg(p) {
    return h`<div className="ch-seg bx-seg" role="radiogroup" aria-label=${p.label}>${p.items.map(function (it) {
      return h`<button type="button" key=${it.id} role="radio" aria-checked=${p.value === it.id ? 'true' : 'false'} disabled=${!!it.disabled} title=${it.title || undefined} className=${cx('ch-seg-b', p.value === it.id && 'is-on')} onClick=${function () { p.onPick(it.id); }}>${it.label}</button>`; })}</div>`;
  };
  K.Thumbs = function Thumbs(p) {
    return h`<div className="bx-thumbs" role="listbox" aria-label=${p.label || 'Pictures'}>${p.images.slice(0, 18).map(function (im) {
      var on = im.id === p.value;
      return h`<button type="button" key=${im.id} role="option" aria-selected=${on ? 'true' : 'false'} aria-label=${im.name} title=${im.name} className=${cx('bx-thumb', on && 'is-on')} disabled=${!!p.disabled} onClick=${function () { p.onPick(im); }}><${K.Scene} imageId=${im.id} title=${im.name} /></button>`; })}</div>`;
  };
  // a part of a frame: clickable, focusable, outlined when selected; Enter or Space selects it
  K.Part = function Part(p) {
    var Tag = p.tag || 'div';
    return h`<${Tag} data-bid=${p.id} className=${cx('bx-part', p.className, p.selected && 'is-sel')} role="button" tabIndex=${p.tab === false ? -1 : 0} aria-pressed=${p.selected ? 'true' : 'false'}
      style=${p.style} onClick=${function (e) { e.stopPropagation(); K.focusNext = true; p.onSelect(p.id); }}
      onKeyDown=${function (e) { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); K.focusNext = true; p.onSelect(p.id); } }}><span className="ch-sr">${p.label + '. '}</span>${p.children}<//>`;
  };
  // A textarea you type in, with the words past the fold tinted behind it (the "highlighter" layer), so the cut is where you type.
  K.HlText = function HlText(p) {
    var ref = React.useRef(null), text = str(p.value), cut = p.fold > 0 ? Array.from(text) : null, B0 = S.builders, UG = B0 && B0.useGhost;
    var gh = UG ? UG(p.ghostBid, text, !!p.ghostBid && !p.readOnly, function () { return ref.current; }) : { text: '', accept: function () { return false; }, dismiss: function () { return false; } };
    React.useEffect(function () { if (K.focusNext && ref.current) { K.focusNext = false; ref.current.focus(); var n = ref.current.value.length; try { ref.current.setSelectionRange(n, n); } catch (e) { /* not focusable yet */ } } }, []);
    var head = cut ? cut.slice(0, p.fold).join('') : text, tail = cut ? cut.slice(p.fold).join('') : '';
    return h`<div className=${cx('bx-hl', p.className)}>
      <div className="bx-hl-b" aria-hidden="true">${head}${tail ? h`<mark>${tail}</mark>` : null}${gh.text ? h`<span className="bx-ghost" data-ghost-text="1">${gh.text}</span>` : null}${'\u200b'}${text.slice(-1) === '\n' ? ' ' : ''}</div>
      <textarea ref=${ref} id=${p.id} className="bx-hl-t" aria-label=${p.label} aria-description=${gh.text ? 'Suggestion: ' + gh.text + '. Press Tab to accept, Escape to dismiss.' : undefined} value=${text} placeholder=${p.placeholder} readOnly=${!!p.readOnly} rows="1" spellCheck="true"
        onClick=${function (e) { e.stopPropagation(); }}
        onKeyDown=${function (e) {
          if (e.key === 'Tab' && !e.shiftKey && gh.text) { e.preventDefault(); gh.accept(function (v) { p.onChange(v); }); return; }
          if (e.key === 'Escape') { if (gh.dismiss()) { e.stopPropagation(); return; } e.target.blur(); }
        }} onChange=${function (e) { p.onChange(e.target.value); }}></textarea></div>`;
  };
  K.initial = function (name) { return Array.from(str(name).trim())[0] || 'B'; };
  K.handle = function (name) { return str(name).toLowerCase().replace(/[^a-z0-9]+/g, '') || 'brand'; };
  K.imageName = function (world, id) { var l = K.images(world).filter(function (i) { return i.id === id; })[0]; return l ? l.name : 'Picture'; };

  /* ======================= social: the model helpers ======================= */
  var NETS = ['instagram', 'facebook', 'linkedin', 'x'], ROOT = 'post';
  function net(f) { return NETS.indexOf(f && f.network) >= 0 ? f.network : 'instagram'; }
  function info(f) { return CH().socialInfo(f); }
  // write a list of pictures back: two or more are a carousel in `cards`; one lives in imageId/alt; cards[0] always mirrors imageId
  function putCards(f, cards) {
    var o = {};
    if (cards.length >= 2) { o.cards = cards; o.imageId = cards[0].imageId; o.alt = cards[0].alt || ''; }
    else { o.cards = []; o.imageId = cards.length ? cards[0].imageId : ''; o.alt = cards.length ? (cards[0].alt || '') : ''; }
    return Object.assign({}, f, o);
  }
  function cardsOf(f) { return CH().socialCards(f); }
  function addCard(f) {
    var cs = cardsOf(f), id = K.nextImage(cs.map(function (c) { return c.imageId; }));
    return putCards(f, cs.concat([{ imageId: id, alt: K.sceneAlt(id) }]));
  }
  function show(f, key) { return !!f[key + 'On'] || (key === 'tags' ? CH().socialTags(f).length > 0 : str(f.firstComment).trim() !== ''); }
  function stringToTags(s) { return str(s).split(/[\s,]+/).map(function (t) { return t.replace(/^#+/, '').replace(/[^\w]/g, ''); }).filter(Boolean); }

  /* ======================= social: the frames ======================= */
  var FOLD_LABEL = { instagram: 'more', facebook: 'See more', linkedin: 'more', x: '' };
  // words with #tags and @names tinted, cut at the fold when `fold` is a number
  function Words(p) {
    var t = str(p.text), cut = p.fold > 0 && len(t) > p.fold, shown = cut ? Array.from(t).slice(0, p.fold).join('') : t;
    var parts = shown.split(/(#\w+|@\w+|https?:\/\/\S+)/g);
    return h`<span>${parts.map(function (s, i) { return /^(#|@|https?:)/.test(s) ? h`<span key=${i} className="bx-tag">${s}</span>` : s; })}${cut ? h`<span className="bx-more">${ELL} ${FOLD_LABEL[p.net]}</span>` : null}</span>`;
  }
  function Media(p) {
    var f = p.f, cs = cardsOf(f), ratio = CH().RATIO[f.ratio] || 1, sel = p.selectedId, stripRef = React.useRef(null);
    React.useEffect(function () {
      var m = /^card-(\d+)$/.exec(sel || ''), el = stripRef.current && m ? stripRef.current.querySelector('[data-bid="' + sel + '"]') : null;
      if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { /* older engines */ } }
    }, [sel]);
    if (!cs.length) return h`<${K.Part} id="card-0" label="Picture: none yet. Select to add one." className="bx-media is-empty" style=${{ aspectRatio: String(ratio) }} selected=${sel === 'card-0'} onSelect=${p.onSelect}><${K.Scene} imageId="" /><//>`;
    if (cs.length === 1) {
      return h`<${K.Part} id="card-0" label=${'Picture. ' + (cs[0].alt ? 'Alt text: ' + cs[0].alt : 'No alt text.')} className="bx-media" style=${{ aspectRatio: String(ratio) }} selected=${sel === 'card-0'} onSelect=${p.onSelect}>
        <${K.Scene} imageId=${cs[0].imageId} title=${cs[0].alt} />${cs[0].alt ? h`<span className="bx-alt" aria-hidden="true">ALT</span>` : null}<//>`;
    }
    return h`<div className="bx-carousel"><div className="bx-strip" ref=${stripRef} role="group" aria-label=${'Carousel of ' + cs.length + ' pictures'}>${cs.map(function (c, i) {
      return h`<${K.Part} key=${i} id=${'card-' + i} label=${'Picture ' + (i + 1) + ' of ' + cs.length + '. ' + (c.alt ? 'Alt text: ' + c.alt : 'No alt text.')} className="bx-media bx-card" style=${{ aspectRatio: String(ratio) }} selected=${sel === 'card-' + i} onSelect=${p.onSelect}>
        <${K.Scene} imageId=${c.imageId} title=${c.alt} /><span className="bx-n" aria-hidden="true">${i + 1}/${cs.length}</span>${c.alt ? h`<span className="bx-alt" aria-hidden="true">ALT</span>` : null}<//>`; })}</div>
      ${p.net === 'instagram' ? h`<div className="bx-dots" aria-hidden="true">${cs.map(function (c, i) { return h`<i key=${i} className=${/^card-(\d+)$/.test(sel || '') && sel === 'card-' + i ? 'is-on' : ''}></i>`; })}</div>` : null}</div>`;
  }
  // The caption: read as people see it (cut at the fold), or typed in place when it is the selected part.
  function Caption(p) {
    var f = p.f, i = p.info, n = p.net, sel = p.selectedId === 'caption', lk = p.lock, ro = lk !== 'editable' && !p.role.brand, tags = CH().socialTags(f).filter(function (x) { return (str(f.text).match(/#\w+/g) || []).indexOf('#' + x) < 0; });
    var fold = i.seeMore, over = i.over, tail = tags.length ? tags.map(function (x) { return '#' + x; }).join(' ') : '';
    var read = h`<${Words} net=${n} text=${i.caption || 'Write the post.'} fold=${fold} />`;
    return h`<div className=${cx('bx-caption', 'is-' + n)}>
      <${K.Part} id="caption" tab=${!sel} label=${'Caption. ' + i.chars + ' of ' + i.max + ' characters.'} className=${cx('bx-cap', !str(f.text).trim() && 'is-empty')} selected=${sel} onSelect=${p.onSelect}>
        ${n !== 'x' && n !== 'linkedin' ? h`<b className="bx-who">${K.handle(p.brand)}</b> ` : null}
        ${sel ? h`<${K.HlText} id="bx-caption-text" label="Caption" ghostBid="caption" value=${f.text} fold=${fold} readOnly=${ro} placeholder="Write the post." onChange=${function (v) { p.edit('caption', v); }} />${tail ? h`<span className="bx-tail"><${Words} net=${n} text=${tail} /></span>` : null}` : read}
      <//>
      ${sel ? h`<p className="bx-live" role="status"><span id="bx-caption-count" className=${cx('ch-count', over && 'is-over')}>${i.chars.toLocaleString()}/${i.max.toLocaleString()}</span>
        ${fold ? h`<span className="ch-count">${DOT} the fold falls after ${fold}${i.chars > fold ? '' : ': you are above it'}</span>` : h`<span className="ch-count">${DOT} ${Math.max(0, i.max - i.chars)} left</span>`}
        ${i.maxTags ? h`<span className=${cx('ch-count', i.tags > i.maxTags && 'is-over')}>${DOT} ${i.tags}/${i.maxTags} hashtags</span>` : null}</p>` : null}
    </div>`;
  }
  function Comment(p) {
    var f = p.f, sel = p.selectedId === 'comment', i = p.info;
    if (!show(f, 'comment')) return null;
    return h`<${K.Part} id="comment" tab=${!sel} label="First comment" className="bx-comment" selected=${sel} onSelect=${p.onSelect}>
      <span className="bx-av is-sm" aria-hidden="true">${K.initial(p.brand)}</span>
      <span className="bx-cm"><b>${K.handle(p.brand)}</b> ${sel ? h`<${K.HlText} id="bx-comment-text" label="First comment" value=${f.firstComment} fold=${0} placeholder="Write the first comment." readOnly=${!p.role.edit} onChange=${function (v) { p.edit('comment', v); }} />` : (str(f.firstComment) || h`<span className="bx-ph">Write the first comment.</span>`)}
        ${sel && i.maxComment ? h`<span className=${cx('ch-count', i.comment > i.maxComment && 'is-over')}> ${i.comment}/${i.maxComment}</span>` : null}</span><//>`;
  }
  function Avatar(p) { return h`<span className=${cx('bx-av', p.className)} aria-hidden="true">${K.initial(p.brand)}</span>`; }
  function InstagramFrame(p) {
    var G = K.GL, mk = function (d) { return h`<${K.Glyph} d=${d} />`; };
    return h`<article className="bx-post bx-ig" aria-label="Instagram post">
      <header className="bx-hd"><${Avatar} brand=${p.brand} className="is-ring" /><b>${K.handle(p.brand)}</b><span className="bx-sp"></span>${mk(G.more)}</header>
      <${Media} ...${p} />
      <div className="bx-acts" aria-hidden="true">${mk(G.heart)}${mk(G.comment)}${mk(G.send)}<span className="bx-sp"></span>${mk(G.mark)}</div>
      <p className="bx-likes">Liked by <b>64 others</b></p>
      <${Caption} ...${p} />
      <${Comment} ...${p} />
    </article>`;
  }
  function FacebookFrame(p) {
    var G = K.GL, mk = function (d) { return h`<${K.Glyph} d=${d} size=${16} />`; };
    return h`<article className="bx-post bx-fb" aria-label="Facebook post">
      <header className="bx-hd"><${Avatar} brand=${p.brand} /><span className="bx-who2"><b>${p.brand}</b><small>Just now ${DOT} ${mk(G.globe)}</small></span><span className="bx-sp"></span>${mk(G.more)}</header>
      <${Caption} ...${p} />
      <${Media} ...${p} />
      <div className="bx-acts is-bar" aria-hidden="true"><span>${mk(G.like)} Like</span><span>${mk(G.comment)} Comment</span><span>${mk(G.share)} Share</span></div>
      <${Comment} ...${p} />
    </article>`;
  }
  function LinkedInFrame(p) {
    var G = K.GL, mk = function (d) { return h`<${K.Glyph} d=${d} size=${16} />`; };
    return h`<article className="bx-post bx-li" aria-label="LinkedIn post">
      <header className="bx-hd"><${Avatar} brand=${p.brand} className="is-sq" /><span className="bx-who2"><b>${p.brand}</b><small>12,480 followers</small><small>Now ${DOT} ${mk(G.globe)}</small></span></header>
      <${Caption} ...${p} />
      <${Media} ...${p} />
      <div className="bx-acts is-bar" aria-hidden="true"><span>${mk(G.like)} Like</span><span>${mk(G.comment)} Comment</span><span>${mk(G.repost)} Repost</span><span>${mk(G.send)} Send</span></div>
      <${Comment} ...${p} />
    </article>`;
  }
  function XFrame(p) {
    var G = K.GL, mk = function (d) { return h`<${K.Glyph} d=${d} size=${16} />`; }, i = p.info, left = i.max - i.chars, r = 11, c = 2 * Math.PI * r, frac = Math.min(1, i.chars / i.max);
    return h`<article className="bx-post bx-x" aria-label="X post">
      <div className="bx-xrow"><${Avatar} brand=${p.brand} />
        <div className="bx-xbody">
          <header className="bx-hd"><b>${p.brand}</b><small>@${K.handle(p.brand)} ${DOT} now</small></header>
          <${Caption} ...${p} />
          <${Media} ...${p} />
          <div className="bx-acts is-x" aria-hidden="true"><span>${mk(G.comment)}</span><span>${mk(G.repost)}</span><span>${mk(G.heart)}</span><span>${mk(G.view)}</span><span>${mk(G.share)}</span></div>
        </div></div>
      <p className="bx-xcount" role="status"><svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r=${r} fill="none" stroke="var(--line-strong)" strokeWidth="2.5" /><circle cx="14" cy="14" r=${r} fill="none" stroke=${left < 0 ? 'var(--crit)' : (left < 20 ? 'var(--warn)' : 'var(--accent)')} strokeWidth="2.5" strokeDasharray=${c} strokeDashoffset=${c * (1 - frac)} transform="rotate(-90 14 14)" /></svg>
        <span id="bx-x-left" className=${cx('ch-count', left < 0 && 'is-over', left >= 0 && left < 20 && 'is-warn')}>${left >= 0 ? left + ' left' : Math.abs(left) + ' over'}</span> <small>A link counts as 23.</small></p>
    </article>`;
  }
  function SocialFrame(p) {
    var f = p.fields || {}, world = MC.hooks.useSelect(function (x) { return x; }), role = K.useRole(), n = net(f), i = info(f), brand = CH().brandName(world);
    var nets = h`<div className="bx-netsw" onClick=${function (e) { e.stopPropagation(); }}><${K.Seg} label="Network" value=${n} items=${NETS.map(function (k) { return { id: k, label: CH().LIMITS.social[k].label }; })} onPick=${function (k) { p.set(setNetwork(f, k)); }} /></div>`;
    var q = { f: f, info: i, net: n, brand: brand, selectedId: p.selectedId, onSelect: p.onSelect, edit: p.onEditText, role: role, lock: CH().lockOf(world, 'social', 'text') };
    var F = n === 'facebook' ? FacebookFrame : (n === 'linkedin' ? LinkedInFrame : (n === 'x' ? XFrame : InstagramFrame));
    return h`<div className=${cx('bx-frame', 'bx-social', p.dark && 'is-dark')} data-net=${n} onClick=${function () { p.onSelect(ROOT); }}>${nets}<${F} ...${q} />
      <p className="bx-foot">${i.net.label} ${DOT} ${i.carousel ? plural(i.cards, 'picture') + ' in a carousel' : (i.cards ? 'one picture' : 'no picture')} ${DOT} picture shape ${f.ratio || i.ratios[0]}. A simulated preview: nothing is posted from here.</p></div>`;
  }

  /* ======================= social: the inspector ======================= */
  function SocialInspector(p) {
    var f = p.fields || {}, world = p.world, set = p.set, role = K.useRole(), i = info(f), id = p.selectedId, n = net(f), cs = cardsOf(f), images = React.useMemo(function () { return K.images(world); }, [world && world.assets]);
    var lk = CH().lockOf(world, 'social', 'text'), ro = lk !== 'editable' && !role.brand, nets = CH().LIMITS.social;
    var cm = /^card-(\d+)$/.exec(id || ''), ci = cm ? +cm[1] : -1;
    function setCard(k, patch) { var next = cs.map(function (c, j) { return j === k ? Object.assign({}, c, patch) : c; }); set(putCards(f, next)); }
    function pick(k, im) {
      var cur = cs[k], keepAlt = cur && cur.alt.trim() && cur.alt !== K.sceneAlt(cur.imageId) && cur.alt !== (images.filter(function (x) { return x.id === cur.imageId; })[0] || {}).alt;
      if (!cur) set(putCards(f, cs.concat([{ imageId: im.id, alt: im.alt || K.sceneAlt(im.id) }])));
      else setCard(k, { imageId: im.id, alt: keepAlt ? cur.alt : (im.alt || K.sceneAlt(im.id)) });
    }
    if (ci >= 0) {
      var c = cs[ci] || null, altN = c ? len(c.alt) : 0;
      return h`<div className="ch-form bx-insp" data-part=${id}>
        <${K.Field} id="ch-social-img" label="Choose a picture" wide=${true}><${K.Thumbs} images=${images} value=${c ? c.imageId : ''} disabled=${!role.edit} onPick=${function (im) { pick(c ? ci : cs.length, im); }} /><//>
        ${c ? h`<${K.Field} id="ch-social-alt" label="Alt text" wide=${true} note=${'Said aloud to people who cannot see the picture. Describe what it shows. ' + i.net.label + ' allows ' + i.altMax + '.'}
          count=${h`<${K.Counter} id="ch-social-alt-count" over=${altN > i.altMax} warn=${!altN}>${altN}/${i.altMax}<//>`}>
          <textarea id="ch-social-alt" className="st-in ch-ta" rows="3" value=${c.alt} placeholder="A hiker in a bright jacket on a snowy ridge." readOnly=${!role.edit} onChange=${function (e) { setCard(ci, { alt: e.target.value }); }}></textarea><//>` : null}
        <${K.Field} id="ch-social-ratio" label=${'Crop for ' + i.net.label} wide=${true} note=${'Used on ' + i.net.label + ': ' + i.ratios.join(', ') + '. The picture is cropped from the middle.'}>
          <${K.Seg} label="Picture shape" value=${f.ratio} items=${i.ratios.concat(i.ratios.indexOf(f.ratio) < 0 && f.ratio ? [f.ratio] : []).map(function (k) { var ok = i.ratios.indexOf(k) >= 0; return { id: k, label: ok ? k : k + ' (not used here)', title: ok ? 'Used on ' + i.net.label : 'Not used on ' + i.net.label }; })} onPick=${function (k) { set({ ratio: k }); }} /><//>
        ${cs.length > 1 ? h`<p className="ch-note">The same shape applies to every picture in a carousel.</p>` : null}
      </div>`;
    }
    if (id === 'caption') {
      return h`<div className="ch-form bx-insp" data-part="caption">
        <${K.Field} id="ch-social-text" label="Post text" wide=${true} note=${K.lockNote(lk)} count=${h`<${K.Counter} id="ch-social-count" over=${i.over}>${i.chars.toLocaleString()}/${i.max.toLocaleString()}${i.maxTags ? ' ' + DOT + ' ' + i.tags + '/' + i.maxTags + ' hashtags' : ''}<//>`}>
          <textarea id="ch-social-text" className="st-in ch-ta" rows="6" value=${f.text} readOnly=${ro} onChange=${function (e) { set({ text: e.target.value }); }}></textarea><//>
        <p className="ch-note">${i.seeMore ? 'People see about the first ' + i.seeMore + ' characters, then “' + FOLD_LABEL[n] + '”. The tinted words in the frame are past it. Put the point first.' : 'X shows the whole post. A link counts as 23 characters.'}</p>
      </div>`;
    }
    if (id === 'tags') {
      var tags = CH().socialTags(f);
      return h`<div className="ch-form bx-insp" data-part="tags">
        <${TagEditor} tags=${tags} max=${i.maxTags} net=${i.net.label} disabled=${!role.edit} onChange=${function (t) { set({ tags: t, tagsOn: true }); }} />
        <p className="ch-note">${n === 'instagram' ? 'Instagram allows up to ' + i.maxTags + '. Hashtags typed in the caption count too.' : (n === 'x' ? 'One or two read best on X.' : 'Two to four read best here.')} They are added under the caption.</p>
      </div>`;
    }
    if (id === 'comment') {
      return h`<div className="ch-form bx-insp" data-part="comment">
        <${K.Field} id="ch-social-comment" label="Comment" wide=${true} note="Posted from the brand right after the post goes out. A good place for the link or the longer hashtag list." count=${h`<${K.Counter} over=${i.comment > i.maxComment}>${i.comment}/${i.maxComment}<//>`}>
          <textarea id="ch-social-comment" className="st-in ch-ta" rows="3" value=${f.firstComment} readOnly=${!role.edit} onChange=${function (e) { set({ firstComment: e.target.value, commentOn: true }); }}></textarea><//>
      </div>`;
    }
    // nothing selected: the post as a whole
    return h`<div className="ch-form bx-insp" data-part="post">
      <${K.Field} id="ch-social-net" label="Network" wide=${true}><${K.Seg} label="Network" value=${n} items=${NETS.map(function (k) { return { id: k, label: nets[k].label }; })} onPick=${function (k) { set(setNetwork(f, k)); }} /><//>
      <p className="ch-note">${nets[n].label}: ${nets[n].text.toLocaleString()} characters${nets[n].hashtags ? ', ' + nets[n].hashtags + ' hashtags' : ''}, up to ${nets[n].cards} pictures. Select the picture, caption or hashtags in the post to change them.</p>
      <p className="ch-note"><b>${plural(i.cards, 'picture')}</b>${i.noAlt && i.cards ? ' ' + DOT + ' ' + i.noAlt + ' without alt text' : ''}${i.cards >= 1 ? '' : ''}</p>
    </div>`;
  }
  function TagEditor(p) {
    var st = React.useState(''), draft = st[0], setDraft = st[1];
    function commit(raw) { var add = stringToTags(raw).filter(function (t) { return p.tags.indexOf(t) < 0; }); if (add.length) p.onChange(p.tags.concat(add)); setDraft(''); }
    return h`<div className="bx-tags"><div className="bx-chips">${p.tags.map(function (t, k) {
      return h`<span key=${t} className="bx-chip">#${t}<button type="button" className="bx-chip-x" aria-label=${'Remove #' + t} disabled=${p.disabled} onClick=${function () { p.onChange(p.tags.filter(function (x, j) { return j !== k; })); }}>${'×'}</button></span>`; })}</div>
      <label className="bx-lab" htmlFor="ch-social-tag-in">Add a hashtag<span className=${cx('ch-count', p.max && p.tags.length > p.max && 'is-over')}>${p.tags.length}${p.max ? '/' + p.max : ''}</span></label>
      <input id="ch-social-tag-in" className="st-in" value=${draft} placeholder="trailseason" disabled=${p.disabled} onChange=${function (e) { var v = e.target.value; if (/[\s,]$/.test(v)) commit(v); else setDraft(v); }}
        onKeyDown=${function (e) { if (e.key === 'Enter') { e.preventDefault(); commit(draft); } else if (e.key === 'Backspace' && !draft && p.tags.length) p.onChange(p.tags.slice(0, -1)); }} onBlur=${function () { if (draft.trim()) commit(draft); }} /></div>`;
  }
  function setNetwork(f, k) {
    var ratios = CH().LIMITS.social[k].ratios, o = { network: k };
    if (ratios.indexOf(f.ratio) < 0) o.ratio = ratios[0];
    if (!CH().LIMITS.social[k].comment) { o.firstComment = ''; o.commentOn = false; }
    return o;
  }

  /* ======================= social: the spec (structure, palette, move, remove) ======================= */
  function structure(f) {
    var cs = cardsOf(f), out = [{ id: ROOT, label: 'Post', icon: 'social', removable: false, movable: false }];
    if (!cs.length) out.push({ id: 'card-0', label: 'Picture', icon: 'image', removable: false, movable: false });
    else cs.forEach(function (c, i) { out.push({ id: 'card-' + i, label: cs.length > 1 ? 'Picture ' + (i + 1) : 'Picture', icon: 'image', removable: true, movable: cs.length > 1 }); });
    out.push({ id: 'caption', label: 'Caption', icon: 'edit', removable: false, movable: false });
    if (show(f, 'tags')) out.push({ id: 'tags', label: 'Hashtags' + (CH().socialTags(f).length ? ' (' + CH().socialTags(f).length + ')' : ''), icon: 'tag', removable: true, movable: false });
    if (show(f, 'comment')) out.push({ id: 'comment', label: 'First comment', icon: 'social', removable: true, movable: false });
    return out;
  }
  function palette(f) {
    var i = info(f), n = net(f);
    return [
      { id: 'picture', label: cardsOf(f).length ? (cardsOf(f).length === 1 ? 'Another picture (make a carousel)' : 'Another picture') : 'Picture', icon: 'image', note: i.cards ? i.cards + ' of ' + i.maxCards : 'Pick one from the library', disabled: i.cards >= i.maxCards ? i.net.label + ' holds at most ' + i.maxCards + ' pictures.' : '', add: addCard },
      { id: 'tags', label: 'Hashtags', icon: 'tag', note: i.maxTags ? 'Up to ' + i.maxTags : 'Under the caption', disabled: show(f, 'tags') ? 'Already on the post.' : '', add: function (x) { return Object.assign({}, x, { tagsOn: true }); } },
      { id: 'comment', label: 'First comment', icon: 'social', note: 'Posted right after', disabled: !i.maxComment ? 'X has no first comment. Use a reply in a thread.' : (show(f, 'comment') ? 'Already on the post.' : ''), add: function (x) { return Object.assign({}, x, { commentOn: true }); } }
    ];
  }
  function move(f, id, dir) {
    var m = /^card-(\d+)$/.exec(id || ''), cs = cardsOf(f);
    if (!m || cs.length < 2) return f;
    var a = +m[1], b = a + (dir < 0 ? -1 : 1);
    if (b < 0 || b >= cs.length) return f;
    var next = cs.slice(); next[a] = cs[b]; next[b] = cs[a];
    return putCards(f, next);
  }
  function remove(f, id) {
    var m = /^card-(\d+)$/.exec(id || '');
    if (m) return putCards(f, cardsOf(f).filter(function (c, j) { return j !== +m[1]; }));
    if (id === 'tags') return Object.assign({}, f, { tags: [], tagsOn: false });
    if (id === 'comment') return Object.assign({}, f, { firstComment: '', commentOn: false });
    return f;
  }
  // inline edits made in the frame: the shell passes (id, text)
  function editText(f, id, text) {
    if (id === 'caption') return Object.assign({}, f, { text: text });
    if (id === 'comment') return Object.assign({}, f, { firstComment: text, commentOn: true });
    return f;
  }

  S.bsocial = { structure: structure, palette: palette, move: move, remove: remove, editText: editText, putCards: putCards, setNetwork: setNetwork };
  var FIELD_PART = { text: 'caption', tags: 'tags', firstComment: 'comment', imageId: 'card-0', cards: 'card-0', alt: 'card-0', ratio: 'card-0', network: 'post' };
  var SPEC = {
    kind: 'social', label: 'Social post', noun: 'post', platforms: [], defaultSelected: ROOT,
    structure: structure, palette: palette, move: move, remove: remove, setText: editText,
    fieldPart: function (field) { return FIELD_PART[field] || null; },
    fieldLabels: { network: 'network', text: 'caption', imageId: 'picture', ratio: 'picture shape', alt: 'alt text', cards: 'pictures', tags: 'hashtags', firstComment: 'first comment' },
    companion: { name: 'post', role: 'copy' },
    askHint: 'Describe the post and the agent drafts it: “announce the winter jackets, friendly, two hashtags”…',
    Frame: SocialFrame, Inspector: SocialInspector
  };
  S.bsocial.spec = SPEC;
  function reg() { if (S.builders && S.builders.register) { S.builders.register('social', SPEC); return true; } return false; }
  if (!reg()) { var tries = 0, t = setInterval(function () { if (reg() || ++tries > 200) clearInterval(t); }, 50); }
})();
