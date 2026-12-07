/* Marketing Cloud - MC.channels (Phase 8, lane P8B): the channel constraint engine behind the Design studio for every channel.
   Constraints are DATA (CH.LIMITS) plus lint: the same functions feed the studio counters, the checks panel, the save gate and the agents,
   so a draft is born inside the limits. Channels with a canvas (email, landing page, web pop-up, in-app) keep using MC.studio.lint; this file
   covers the channels that are mostly words: SMS and MMS, push, social posts, Google search ads (RSA) and Meta display ads.
   A channel design is a studio design (js/studio/model.js) with kind 'sms' | 'push' | 'social' | 'ad-search' | 'ad-display' and a `fields`
   object; its root stays an empty section so every existing studio action (save, attach, remove, undo) works on it unchanged.
     sms        { text, optOut, sender, link, mms, mediaId }              text may hold {link}; the short link is counted, not the long one
     push       { title, body, image, deepLink, actions: [{ label, link }] }
     social     { network, text, imageId, ratio, alt, cards: [{ imageId, alt }], tags: [word], firstComment }   cards (2 or more) make a carousel and cards[0] mirrors imageId
     ad-search  { headlines: [{ text, pin }], descriptions: [{ text, pin }], path1, path2, finalUrl, sitelinks: [{ text, d1, d2, url }], callouts: [{ text }] }   pin: 0 none, else position 1-3 (descriptions 1-2)
     ad-display { placement: 'feed' | 'story' | 'reels', primaryText, headline, description, cta, url, imageId, ratio, overlay: { text, y0, y1 }, cards: [{ imageId, headline, description, url }] }  (y as % of height)
   Honest limits: GSM-7 / UCS-2 segment maths, the 4 KB push payload and the Google RSA asset limits are stated by the platforms. Push display
   truncation, Meta primary-text and safe-zone numbers are third-party and disagree, so they are warnings, never errors (`confirmed: false`).
   Pure, deterministic, loads in Node. Agent text is a function of the world passed in (never MC.store.getState()). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var CH = MC.channels = MC.channels || {};
  var assign = Object.assign, DOT = String.fromCharCode(183);

  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function SM() { return MC.studio && MC.studio.model; }

  CH.KINDS = ['sms', 'push', 'social', 'ad-search', 'ad-display'];
  CH.isChannelKind = function (k) { return CH.KINDS.indexOf(k) >= 0; };
  CH.KIND_LABEL = { sms: 'Text message (SMS)', push: 'Push notification', social: 'Social post', 'ad-search': 'Search ad (Google)', 'ad-display': 'Display ad (Meta)' };

  /* ======================= constraints as data ======================= */
  CH.LIMITS = {
    sms: { gsmSingle: 160, gsmPart: 153, ucsSingle: 70, ucsPart: 67, mmsBilledSegments: 3, ext: '^{}\\[~]|€', shortLinkLength: 21, shortLinkBase: 'https://kst.re/', maxSegmentsWarn: 3, followUps: 2, confirmed: true },
    push: { payloadMax: 4096, payloadWarn: 3500, titleLine: 40, subtitleLine: 40, bodyLine: 120, bodyExpanded: 240, actions: 3, assetBase: 'https://kst.re/i/', confirmed: true, displayConfirmed: false },
    rsa: { headlines: 15, headlineMin: 3, headlineLen: 30, descriptions: 4, descriptionMin: 2, descriptionLen: 90, pathLen: 15, sitelinks: 6, sitelinkText: 25, sitelinkDesc: 35, callouts: 10, calloutLen: 25, confirmed: true },
    meta: { primaryShown: 125, headline: 40, description: 30, cards: 10, cardMin: 2, cardHeadline: 32, cardDescription: 18, safe: { story: { top: 14, bottom: 20, side: 6 }, reels: { top: 14, bottom: 35, side: 6 }, feed: { top: 0, bottom: 0, side: 0 } }, confirmed: false },
    social: {
      instagram: { label: 'Instagram', text: 2200, hashtags: 30, seeMore: 125, ratios: ['4:5', '1:1', '9:16'], cards: 20, alt: 100, comment: 2200, confirmed: true },
      linkedin: { label: 'LinkedIn', text: 3000, hashtags: 0, seeMore: 210, ratios: ['1.91:1', '1:1', '4:5'], cards: 20, alt: 120, comment: 1250, confirmed: true },
      x: { label: 'X', text: 280, hashtags: 0, seeMore: 0, ratios: ['16:9', '1:1'], cards: 4, alt: 1000, comment: 0, confirmed: true },
      facebook: { label: 'Facebook', text: 63206, hashtags: 0, seeMore: 125, ratios: ['1.91:1', '1:1', '4:5'], cards: 10, alt: 1000, comment: 8000, confirmed: false }
    }
  };
  CH.CTAS = ['Shop now', 'Learn more', 'Sign up', 'Book now', 'Download', 'Get offer', 'Order now', 'Contact us', 'Subscribe', 'Apply now'];
  CH.RATIO = { '1:1': 1, '4:5': 0.8, '9:16': 0.5625, '1.91:1': 1.91, '16:9': 1.7778 };

  /* ======================= SMS ======================= */
  var GSM = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ ÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿' +
    'abcdefghijklmnopqrstuvwxyzäöñüà';
  var GSMSET = {}, EXTSET = {};
  GSM.split('').forEach(function (c) { GSMSET[c] = 1; });
  CH.LIMITS.sms.ext.split('').forEach(function (c) { EXTSET[c] = 1; });
  var SMART = { '‘': "'", '’': "'", '‚': "'", '“': '"', '”': '"', '„': '"', '–': '-', '—': '-', '…': '...', ' ': ' ', '•': '-', '→': '->' };
  function hash6(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return ('000000' + h.toString(36)).slice(-6); }
  CH.shortLink = function (url) { return CH.LIMITS.sms.shortLinkBase + hash6(str(url) || 'link'); };
  // The text as it is sent: {link} and any web address become the short link; merge tokens show their fallback.
  CH.smsBody = function (f) {
    f = f || {};
    var t = str(f.text), link = str(f.link);
    if (t.indexOf('{link}') >= 0) t = t.split('{link}').join(CH.shortLink(link));
    else if (link) t = (t + ' ' + CH.shortLink(link)).trim();
    t = t.replace(/https?:\/\/[^\s]+/g, function (u) { return u.indexOf(CH.LIMITS.sms.shortLinkBase) === 0 ? u : CH.shortLink(u); });
    t = tokens(t);
    var kw = f.keyword && str(f.keyword.line).trim(); if (kw) t = (t + ' ' + kw).trim();   /* builder: the "Reply YES for..." line sits before the opt-out */
    var o = str(f.optOut).trim();
    return o ? (t + ' ' + o).trim() : t;
  };
  // smsFollowInfo(item) -> the same counts for one follow-up message (it is billed on its own; its link is the same short link)
  CH.smsFollowInfo = function (it, f) { return CH.smsInfo({ text: str(it && it.text), link: f && f.link, optOut: '' }); };
  // The pieces of the text the builder draws as chips: [{ t: 'text'|'link'|'name', v }]  (pure; used by the SMS builder frame)
  CH.smsChips = function (text, f) {
    var out = [], re = /\{(\w+)(?:\|([^}]*))?\}/g, last = 0, m, s0 = str(text);
    while ((m = re.exec(s0))) {
      if (m.index > last) out.push({ t: 'text', v: s0.slice(last, m.index) });
      if (m[1] === 'link') out.push({ t: 'link', v: CH.shortLink(f && f.link) });
      else if (m[1] === 'first_name') out.push({ t: 'name', v: m[2] != null && m[2] !== '' ? m[2] : 'Sam', fallback: m[2] || '' });
      else out.push({ t: 'text', v: tokens(m[0]) });
      last = m.index + m[0].length;
    }
    if (last < s0.length) out.push({ t: 'text', v: s0.slice(last) });
    return out;
  };
  function tokens(s) { return str(s).replace(/\{(\w+)(?:\|([^}]*))?\}/g, function (m, n, fb) { return fb != null && fb !== '' ? fb : (n === 'first_name' ? 'Sam' : n.replace(/_/g, ' ')); }); }
  // smsInfo(fields) -> { encoding: 'GSM-7'|'UCS-2', units, segments, perSegment, single, nonGsm: [chars], billed, mms, left }
  CH.smsInfo = function (f) {
    var L = CH.LIMITS.sms, body = CH.smsBody(f), chars = Array.from(body), nonGsm = [], units = 0, i;
    for (i = 0; i < chars.length; i++) { var c = chars[i]; if (!GSMSET[c] && !EXTSET[c]) nonGsm.push(c); }
    var ucs = nonGsm.length > 0, seg, single, part;
    if (ucs) { units = body.length; single = L.ucsSingle; part = L.ucsPart; }
    else { for (i = 0; i < chars.length; i++) units += EXTSET[chars[i]] ? 2 : 1; single = L.gsmSingle; part = L.gsmPart; }
    seg = units === 0 ? 0 : (units <= single ? 1 : Math.ceil(units / part));
    var mms = !!(f && f.mms), billed = mms ? Math.max(seg, L.mmsBilledSegments) : seg;
    var cap = seg <= 1 ? single : seg * part;
    return { body: body, encoding: ucs ? 'UCS-2' : 'GSM-7', units: units, segments: seg, perSegment: seg <= 1 ? single : part, single: single, nonGsm: nonGsm, billed: billed, mms: mms, left: cap - units };
  };
  CH.smsAscii = function (s) { return str(s).replace(/[‘’‚“”„–—… •→]/g, function (c) { return SMART[c]; }); };

  /* ======================= push ======================= */
  function utf8(s) { var n = 0; s = str(s); for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); if (c < 0x80) n += 1; else if (c < 0x800) n += 2; else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; } else n += 3; } return n; }
  CH.utf8Bytes = utf8;
  CH.pushPayload = function (f) {
    f = f || {};
    var p = { aps: { alert: { title: tokens(f.title), body: tokens(f.body) }, 'mutable-content': 1, sound: 'default' } };
    if (str(f.subtitle)) p.aps.alert.subtitle = tokens(f.subtitle);
    if (f.sound === 'none') delete p.aps.sound;
    if (f.badge !== undefined && f.badge !== null && str(f.badge) !== '' && isFinite(+f.badge)) p.aps.badge = Math.max(0, Math.round(+f.badge));
    if (str(f.image)) p.image = str(f.image);
    else if (str(f.imageId)) p.image = CH.LIMITS.push.assetBase + str(f.imageId);   /* a library picture is hosted by the workspace */
    if (str(f.deepLink)) p.deep_link = str(f.deepLink);
    if (arr(f.actions).length) p.actions = arr(f.actions).map(function (a) { return { label: str(a.label), link: str(a.link) }; });
    return p;
  };
  // pushInfo(fields) -> { bytes, titleBytes, bodyBytes, left, level: 'ok'|'warn'|'error' }
  CH.pushInfo = function (f) {
    var L = CH.LIMITS.push, b = utf8(JSON.stringify(CH.pushPayload(f)));
    return { bytes: b, titleBytes: utf8(tokens(f && f.title)), bodyBytes: utf8(tokens(f && f.body)), left: L.payloadMax - b, level: b > L.payloadMax ? 'error' : (b > L.payloadWarn ? 'warn' : 'ok'), max: L.payloadMax, warnAt: L.payloadWarn };
  };

  /* ======================= social ======================= */
  // The pictures of a post: cards (a carousel when there are two or more) or the single picture. Always an array of { imageId, alt }.
  CH.socialCards = function (f) {
    f = f || {};
    var c = arr(f.cards).filter(isObj);
    if (c.length >= 2) return c.map(function (x) { return { imageId: str(x.imageId), alt: str(x.alt) }; });
    return str(f.imageId) ? [{ imageId: str(f.imageId), alt: str(f.alt) }] : [];
  };
  CH.socialTags = function (f) { return arr(f && f.tags).map(function (t) { return str(t).replace(/^#+/, '').replace(/\s+/g, ''); }).filter(Boolean); };
  // the caption as it is posted: the words, then the hashtags chosen below it
  CH.socialCaption = function (f) { var t = str(f && f.text), g = CH.socialTags(f).filter(function (x) { return (t.match(/#\w+/g) || []).indexOf('#' + x) < 0; }); return g.length ? (t.trim() ? t.replace(/\s+$/, '') + '\n\n' : '') + g.map(function (x) { return '#' + x; }).join(' ') : t; };
  CH.socialInfo = function (f) {
    f = f || {};
    var net = CH.LIMITS.social[f.network] || CH.LIMITS.social.instagram, t = tokens(CH.socialCaption(f)), tags = (t.match(/#\w+/g) || []).length;
    var chars = Array.from(t).length, cards = CH.socialCards(f), cm = str(f.firstComment);
    if (f.network === 'x') chars = Array.from(t.replace(/https?:\/\/[^\s]+/g, '').trim()).length + (t.match(/https?:\/\/[^\s]+/g) || []).length * 23;
    return { net: net, chars: chars, max: net.text, tags: tags, maxTags: net.hashtags, seeMore: net.seeMore, over: chars > net.text, ratios: net.ratios, cards: cards.length, maxCards: net.cards, carousel: cards.length > 1, altMax: net.alt, noAlt: cards.filter(function (c) { return !c.alt.trim(); }).length, longAlt: cards.filter(function (c) { return Array.from(c.alt).length > net.alt; }).length, comment: Array.from(cm).length, maxComment: net.comment, caption: t };
  };

  /* ======================= search ads (RSA) ======================= */
  // Google counts double-width (CJK, full-width) characters as 2.
  CH.adWidth = function (s) { var n = 0, a = Array.from(str(s)); for (var i = 0; i < a.length; i++) { var c = a[i].codePointAt(0); n += (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) ? 2 : 1; } return n; };
  CH.rsaInfo = function (f) {
    var L = CH.LIMITS.rsa, hs = arr(f && f.headlines).filter(function (h) { return str(h.text).trim(); }), ds = arr(f && f.descriptions).filter(function (d) { return str(d.text).trim(); });
    var pinnedH = hs.filter(function (h) { return h.pin; }).length, pinnedD = ds.filter(function (d) { return d.pin; }).length;
    var score = 0;
    score += Math.min(hs.length, L.headlines) / L.headlines * 50 + Math.min(ds.length, L.descriptions) / L.descriptions * 30;
    score -= pinnedH * 4 + pinnedD * 3;
    score = Math.max(0, Math.min(100, Math.round(score + 20)));
    var strength = hs.length < L.headlineMin || ds.length < L.descriptionMin ? 'Not enough assets' : (score >= 80 ? 'Excellent' : (score >= 60 ? 'Good' : (score >= 40 ? 'Average' : 'Poor')));
    var seen = {}, dup = 0; hs.concat(ds).forEach(function (a) { var k = str(a.text).trim().toLowerCase(); if (seen[k]) dup++; seen[k] = 1; });
    var sl = arr(f && f.sitelinks).filter(function (x) { return str(x.text).trim(); }), co = arr(f && f.callouts).filter(function (x) { return str(x.text).trim(); });
    // the reasons are plain: what holds the strength back, most useful first, each with the thing to do
    var reasons = [];
    if (hs.length < L.headlines) reasons.push({ id: 'more-h', text: 'Add ' + (hs.length < 8 ? 'more headlines' : 'a few more headlines') + ': ' + hs.length + ' of ' + L.headlines + '. More headlines give Google more to try.', add: 'headline' });
    if (ds.length < L.descriptions) reasons.push({ id: 'more-d', text: 'Add ' + plural(L.descriptions - ds.length, 'more description') + ': ' + ds.length + ' of ' + L.descriptions + '.', add: 'description' });
    if (pinnedH + pinnedD) reasons.push({ id: 'pins', text: plural(pinnedH + pinnedD, 'pinned line') + ' limits the combinations. Pin only what must always show.' });
    if (dup) reasons.push({ id: 'dup', text: plural(dup, 'repeated line') + ' adds no new combinations.' });
    if (sl.length < 2) reasons.push({ id: 'sitelinks', text: 'Sitelinks add room and clicks. Add at least 2.', add: 'sitelink' });
    if (co.length < 2) reasons.push({ id: 'callouts', text: 'Callouts such as free returns add reach. Add at least 2.', add: 'callout' });
    // how many different ads Google can build: ordered headline picks for the three slots, times description pairs, pins respected
    var slots = 1, used = 0;
    for (var pos = 1; pos <= 3 && hs.length; pos++) { var pn = hs.filter(function (h) { return h.pin === pos; }).length; if (pn) slots *= pn; else { var free = hs.filter(function (h) { return !h.pin; }).length - used; slots *= Math.max(free, 1); used++; } }
    var dpin = ds.filter(function (d) { return d.pin; }).length, dpairs = ds.length >= 2 ? (dpin ? Math.max(ds.length - 1, 1) : ds.length * (ds.length - 1)) : Math.max(ds.length, 0);
    return { headlines: hs.length, descriptions: ds.length, pinnedH: pinnedH, pinnedD: pinnedD, strength: strength, score: score, duplicates: dup, sitelinks: sl.length, callouts: co.length, reasons: reasons, combinations: hs.length >= L.headlineMin && ds.length >= L.descriptionMin ? slots * dpairs : 0 };
  };
  // Combination number k of the ad, deterministic: headlines for positions 1-3 (pinned ones stay put) and up to two descriptions.
  CH.rsaCombo = function (f, k) {
    var hs = arr(f && f.headlines).filter(function (h) { return str(h.text).trim(); }), ds = arr(f && f.descriptions).filter(function (d) { return str(d.text).trim(); });
    if (!hs.length || !ds.length) return null;
    k = Math.max(0, k | 0);
    var pick = [], used = {};
    for (var pos = 1; pos <= 3; pos++) {
      var pinned = hs.filter(function (h, i) { return h.pin === pos && !used[i]; }), idx = -1;
      if (pinned.length) idx = hs.indexOf(pinned[k % pinned.length]);
      if (idx < 0) for (var j = 0; j < hs.length; j++) { var c = (k + j + pos - 1) % hs.length; if (!used[c] && !hs[c].pin) { idx = c; break; } }
      if (idx >= 0) { used[idx] = 1; pick.push({ text: hs[idx].text, pin: hs[idx].pin || 0, index: arr(f.headlines).indexOf(hs[idx]) }); }
    }
    var d1 = ds.filter(function (d) { return d.pin === 1; })[0] || ds[k % ds.length], rest = ds.filter(function (d) { return d !== d1 && d.pin !== 1; }), d2 = ds.filter(function (d) { return d.pin === 2 && d !== d1; })[0] || rest[(k + 1) % Math.max(rest.length, 1)];
    var dl = [d1].concat(d2 ? [d2] : []).map(function (d) { return { text: d.text, pin: d.pin || 0, index: arr(f.descriptions).indexOf(d) }; });
    return { headlines: pick.map(function (x) { return x.text; }), description: d1.text, picks: pick, descs: dl, n: k };
  };
  // A readable set of example combinations for the preview; deterministic.
  CH.rsaCombos = function (f, n) { var out = []; for (var k = 0; k < (n || 3); k++) { var c = CH.rsaCombo(f, k); if (!c) return []; out.push(c); } return out; };

  /* ======================= Meta display ads ======================= */
  CH.metaTall = function (f) { return f && (f.placement === 'story' || f.placement === 'reels'); };
  CH.metaInfo = function (f) {
    f = f || {};
    var L = CH.LIMITS.meta, tall = CH.metaTall(f), safe = L.safe[f.placement === 'reels' ? 'reels' : (f.placement === 'story' ? 'story' : 'feed')], o = f.overlay || null, bad = null;
    if (o && str(o.text).trim() && tall) {
      var y0 = +o.y0 || 0, y1 = +o.y1 || 0;
      if (y0 < safe.top) bad = 'top'; else if (y1 > 100 - safe.bottom) bad = 'bottom';
    }
    var cards = arr(f.cards).filter(isObj);
    return { primary: Array.from(str(f.primaryText)).length, primaryShown: L.primaryShown, headline: Array.from(str(f.headline)).length, headlineMax: L.headline, description: Array.from(str(f.description)).length, descriptionMax: L.description, safe: safe, unsafe: bad, tall: tall,
      cards: cards.length, maxCards: L.cards, carousel: cards.length > 1, cardsBadHeadline: cards.filter(function (c) { return Array.from(str(c.headline)).length > L.cardHeadline; }).length, cardsNoImage: cards.filter(function (c) { return !str(c.imageId); }).length };
  };

  /* ======================= brand kit v2 (locks agents respect) ======================= */
  // world.content.hub.kit is changed only by the logged action p8b/kitSet. Locks are keyed 'channel.field': editable | position | locked.
  CH.LOCK_LEVELS = ['editable', 'position', 'locked'];
  CH.LOCK_LABEL = { editable: 'Anyone can edit', position: 'Position only', locked: 'Locked by the brand' };
  CH.LOCKABLE = [['sms.optOut', 'SMS opt-out line'], ['sms.sender', 'SMS sender name'], ['push.deepLink', 'Push link'], ['social.text', 'Social post words'], ['ad-search.headlines', 'Search ad headlines'], ['ad-search.descriptions', 'Search ad descriptions'], ['ad-display.primaryText', 'Display ad primary text'], ['ad-display.headline', 'Display ad headline']];
  CH.defaultKit = function () {
    return { logos: { light: '', dark: '', mark: '' }, voice: {}, legal: { US: '', EU: '' }, imageNotes: '', locks: { 'sms.optOut': 'locked' } };
  };
  CH.kit = function (w) { var h = w && w.content && w.content.hub, k = h && h.kit, d = CH.defaultKit(); return k ? assign(d, k, { locks: assign(d.locks, k.locks || {}), voice: k.voice || {}, legal: assign(d.legal, k.legal || {}), logos: assign(d.logos, k.logos || {}) }) : d; };
  CH.lockOf = function (w, kind, field) { var k = CH.kit(w); return k.locks[kind + '.' + field] || 'editable'; };
  CH.bannedFor = function (w, kind) {
    var v = CH.kit(w).voice || {}, out = [], ch = kind === 'ad-search' || kind === 'ad-display' ? 'ad' : kind;
    [v[ch], v.all].forEach(function (x) { if (x && x.banned) str(x.banned).split(/[,\n]/).forEach(function (b) { b = b.trim().toLowerCase(); if (b) out.push(b); }); });
    return out;
  };
  CH.kitError = function (patch) {
    if (!isObj(patch)) return 'Missing changes.';
    var ks = Object.keys(patch);
    for (var i = 0; i < ks.length; i++) if (['logos', 'voice', 'legal', 'imageNotes', 'locks'].indexOf(ks[i]) < 0) return 'Unknown brand kit setting ' + ks[i] + '.';
    if (patch.locks) { var lk = Object.keys(patch.locks); for (i = 0; i < lk.length; i++) { if (!/^[a-z-]+\.[a-zA-Z0-9]+$/.test(lk[i])) return 'That lock name is not valid.'; if (CH.LOCK_LEVELS.indexOf(patch.locks[lk[i]]) < 0) return 'A lock is editable, position or locked.'; } }
    if (patch.imageNotes !== undefined && str(patch.imageNotes).length > 600) return 'Image notes are limited to 600 characters.';
    if (patch.legal) { var ll = Object.keys(patch.legal); for (i = 0; i < ll.length; i++) if (str(patch.legal[ll[i]]).length > 400) return 'A legal footer is limited to 400 characters.'; }
    if (patch.voice) { var vv = Object.keys(patch.voice); for (i = 0; i < vv.length; i++) { var x = patch.voice[vv[i]]; if (!isObj(x) || str(x.banned).length > 300 || str(x.examples).length > 600) return 'Voice notes per channel are limited in length.'; } }
    return null;
  };

  /* ======================= validation (blocks a save) and lint (advice with one-click fixes) ======================= */
  // validate(doc) -> [{ level: 'error', code, text }]  Only things a platform rejects outright. Used by MC.studio.model.validate.
  CH.validate = function (doc) {
    var out = [], f = (doc && doc.fields) || {}, L = CH.LIMITS;
    function err(code, text) { out.push({ level: 'error', code: code, text: text }); }
    if (!isObj(doc && doc.fields)) { err('fields', 'This ' + (CH.KIND_LABEL[doc && doc.kind] || 'design').toLowerCase() + ' has no content yet.'); return out; }
    if (doc.kind === 'ad-search') {
      if (arr(f.headlines).length > L.rsa.headlines) err('headlines', 'A search ad holds at most ' + L.rsa.headlines + ' headlines.');
      if (arr(f.descriptions).length > L.rsa.descriptions) err('descriptions', 'A search ad holds at most ' + L.rsa.descriptions + ' descriptions.');
      arr(f.headlines).forEach(function (h, i) { if (CH.adWidth(h.text) > L.rsa.headlineLen) err('headline-' + i, 'Headline ' + (i + 1) + ' is ' + CH.adWidth(h.text) + ' characters; the limit is ' + L.rsa.headlineLen + '.'); if (h.pin && [1, 2, 3].indexOf(h.pin) < 0) err('pin', 'A headline can be pinned to position 1, 2 or 3.'); });
      arr(f.descriptions).forEach(function (d, i) { if (CH.adWidth(d.text) > L.rsa.descriptionLen) err('description-' + i, 'Description ' + (i + 1) + ' is ' + CH.adWidth(d.text) + ' characters; the limit is ' + L.rsa.descriptionLen + '.'); });
      ['path1', 'path2'].forEach(function (k) { if (CH.adWidth(f[k]) > L.rsa.pathLen) err(k, 'A display path is at most ' + L.rsa.pathLen + ' characters.'); });
      if (arr(f.sitelinks).length > L.rsa.sitelinks) err('sitelinks', 'A search ad holds at most ' + L.rsa.sitelinks + ' sitelinks.');
      arr(f.sitelinks).forEach(function (x, i) { if (CH.adWidth(x.text) > L.rsa.sitelinkText) err('sitelink-' + i, 'Sitelink ' + (i + 1) + ' is ' + CH.adWidth(x.text) + ' characters; the limit is ' + L.rsa.sitelinkText + '.'); ['d1', 'd2'].forEach(function (k) { if (CH.adWidth(x[k]) > L.rsa.sitelinkDesc) err('sitelink-' + i + k, 'A sitelink description is at most ' + L.rsa.sitelinkDesc + ' characters.'); }); });
      arr(f.callouts).forEach(function (x, i) { if (CH.adWidth(x.text) > L.rsa.calloutLen) err('callout-' + i, 'Callout ' + (i + 1) + ' is ' + CH.adWidth(x.text) + ' characters; the limit is ' + L.rsa.calloutLen + '.'); });
    } else if (doc.kind === 'push') {
      var pi = CH.pushInfo(f); if (pi.bytes > L.push.payloadMax) err('payload', 'The notification is ' + pi.bytes + ' bytes; phones accept at most ' + L.push.payloadMax + '.');
      if (arr(f.actions).length > L.push.actions) err('actions', 'A notification holds at most ' + L.push.actions + ' action buttons.');
    } else if (doc.kind === 'social') {
      var si = CH.socialInfo(f); if (si.over && si.net.confirmed) err('social-length', si.net.label + ' posts are limited to ' + si.max + ' characters; this one is ' + si.chars + '.');
      if (si.cards > si.maxCards) err('social-cards', si.net.label + ' holds at most ' + si.maxCards + ' pictures in a post.');
    } else if (doc.kind === 'ad-display') {
      if (arr(f.cards).length > L.meta.cards) err('meta-cards', 'A carousel ad holds at most ' + L.meta.cards + ' cards.');
    } else if (doc.kind === 'sms') {
      if (str(f.text).length > 1600) err('sms-long', 'A text message over 1,600 characters cannot be sent.');
      if (arr(f.follow).length > L.sms.followUps) err('sms-follow', 'A text holds at most ' + L.sms.followUps + ' follow-up messages.');
      arr(f.follow).forEach(function (x, i) { if (str(x && x.text).length > 1600) err('sms-follow-' + i, 'Follow-up ' + (i + 1) + ' is over 1,600 characters and cannot be sent.'); });
    }
    return out;
  };

  function issue(id, rule, severity, title, detail, fix, field) { var o = { id: id, rule: rule, severity: severity, title: title, detail: detail, field: field || null }; if (fix) o.fix = fix; return o; }
  // lint(doc, { world }) -> { issues, counts, note }  (the same shape as MC.studio.lint.lint, so the panel and the agents share it)
  CH.lint = function (doc, opts) {
    var f = (doc && doc.fields) || {}, w = opts && opts.world, L = CH.LIMITS, out = [], kind = doc && doc.kind;
    if (kind === 'sms') {
      var si = CH.smsInfo(f), body = si.body;
      if (si.encoding === 'UCS-2') {
        var smart = si.nonGsm.filter(function (c) { return !!SMART[c]; }), other = si.nonGsm.filter(function (c) { return !SMART[c]; });
        var gsmSegs = CH.smsInfo(assign({}, f, { text: CH.smsAscii(f.text), optOut: CH.smsAscii(f.optOut) })).segments;
        out.push(issue('sms-ucs2', 'sms-encoding', 'warn', 'One character changes how this text is billed',
          (smart.length ? 'A curly quote, dash or similar (' + smart.slice(0, 3).join(' ') + ') makes the whole message UCS-2: ' + si.units + ' units, ' + plural(si.segments, 'segment') + '. ' : 'Characters outside the basic text set (' + si.nonGsm.slice(0, 3).join(' ') + ') make the whole message UCS-2: ' + plural(si.segments, 'segment') + '. ') +
          (smart.length && !other.length ? 'With straight punctuation it is ' + plural(gsmSegs, 'segment') + '.' : (other.length ? 'Emoji and non-Latin letters always switch the encoding.' : '')),
          smart.length && !other.length ? { label: 'Replace with straight quotes and dashes', op: 'sms-ascii' } : null, 'text'));
      }
      if (si.segments > L.sms.maxSegmentsWarn) out.push(issue('sms-long', 'sms-length', 'warn', 'This text is ' + plural(si.segments, 'segment'), 'Each segment is billed. Under ' + (L.sms.maxSegmentsWarn + 1) + ' segments is easier on people and on cost.', null, 'text'));
      if (!str(f.optOut).trim() && !/\b(stop|opt.?out|unsubscribe)\b/i.test(str(f.text))) out.push(issue('sms-optout', 'sms-optout', 'error', 'No opt-out wording', 'Marketing texts must tell people how to stop them, such as “Reply STOP to opt out”.', { label: 'Add “Reply STOP to opt out.”', op: 'sms-optout' }, 'optOut'));
      if (!str(f.sender).trim() && !/^\s*\w[\w &'.-]{1,20}:/.test(str(f.text))) out.push(issue('sms-sender', 'sms-sender', 'warn', 'Say who the text is from', 'Name the brand at the start or set a sender name, so people know it is you.', null, 'sender'));
      if (/https?:\/\/(bit\.ly|tinyurl\.com|t\.co)\b/i.test(str(f.text))) out.push(issue('sms-shortener', 'sms-link', 'warn', 'A public link shortener', 'Carriers often block public shorteners. Use {link} and the workspace short link.', null, 'text'));
      if (f.mms && !str(f.mediaId)) out.push(issue('sms-mms', 'sms-media', 'warn', 'Picture message with no picture', 'Pick a picture, or turn off the picture so this stays a plain text.', null, 'mediaId'));
      if (!str(f.text).trim()) out.push(issue('sms-empty', 'sms-empty', 'error', 'The text is empty', 'Write the message.', null, 'text'));
      if (/\{first_name\}/.test(str(f.text))) out.push(issue('sms-name-fallback', 'sms-token', 'warn', 'No fallback for the first name', 'People with no name on file would read “Hi ,”. Add a word to use instead, such as “there”.', null, 'text'));
      if (f.keyword && (!str(f.keyword.word).trim() || !str(f.keyword.line).trim())) out.push(issue('sms-keyword', 'sms-keyword', 'warn', 'The keyword reply is not finished', 'Give the word people text back and the line that tells them about it.', null, 'keyword'));
      if (f.keyword && str(f.keyword.word).trim() && !str(f.keyword.answer).trim()) out.push(issue('sms-keyword-answer', 'sms-keyword', 'warn', 'Nothing is sent when someone replies ' + str(f.keyword.word).trim().toUpperCase(), 'Write the answer they get back, so the reply does not go unanswered.', null, 'keyword'));
      arr(f.follow).forEach(function (x, k) {
        if (!str(x && x.text).trim()) out.push(issue('sms-follow-empty-' + k, 'sms-follow', 'warn', 'Follow-up ' + (k + 1) + ' is empty', 'Write it, or remove it.', null, 'follow-' + k));
        else if (CH.smsFollowInfo(x, f).segments > L.sms.maxSegmentsWarn) out.push(issue('sms-follow-long-' + k, 'sms-follow', 'warn', 'Follow-up ' + (k + 1) + ' is ' + plural(CH.smsFollowInfo(x, f).segments, 'segment'), 'Each segment is billed. Shorter is easier on people.', null, 'follow-' + k));
      });
    } else if (kind === 'push') {
      var pi = CH.pushInfo(f);
      if (pi.level === 'error') out.push(issue('push-payload', 'push-bytes', 'error', 'Too big to deliver: ' + pi.bytes + ' bytes', 'Phones accept ' + pi.max + ' bytes in total. Emoji take 4 bytes each; shorten the title, body or actions.', null, 'body'));
      else if (pi.level === 'warn') out.push(issue('push-payload', 'push-bytes', 'warn', 'Close to the size limit: ' + pi.bytes + ' bytes', 'Stay under ' + pi.warnAt + ' bytes so merge values and platform wrappers still fit.', null, 'body'));
      if (!str(f.title).trim()) out.push(issue('push-title', 'push-title', 'error', 'The title is empty', 'A notification needs a title people can read on the lock screen.', null, 'title'));
      if (Array.from(str(f.title)).length > L.push.titleLine) out.push(issue('push-title-long', 'push-trunc', 'warn', 'The title may be cut off', 'About ' + L.push.titleLine + ' characters fit on one line. Phones differ and this limit is a guide, not a platform rule.', null, 'title'));
      if (Array.from(str(f.body)).length > L.push.bodyLine) out.push(issue('push-body-long', 'push-trunc', 'warn', 'The body may be cut off', 'Collapsed notifications show about two lines. Put the point first.', null, 'body'));
      if (str(f.image) && !/^https:\/\//i.test(str(f.image))) out.push(issue('push-image', 'push-image', 'error', 'The picture link has to start with https://', 'Notification pictures are fetched by the phone from a web address.', null, 'image'));
      if (!str(f.deepLink).trim()) out.push(issue('push-link', 'push-link', 'warn', 'Where does a tap go?', 'Add a link into the app or a page, or people land on the home screen.', null, 'deepLink'));
      else if (!/^(https:\/\/|[a-z][a-z0-9+.-]*:\/\/)/i.test(str(f.deepLink)) && !/^\{/.test(str(f.deepLink))) out.push(issue('push-link-bad', 'push-link', 'error', 'The link does not look right', 'Use https://, an app link such as fernway://cart, or a merge token such as {link}.', null, 'deepLink'));
      if (Array.from(str(f.subtitle)).length > L.push.subtitleLine) out.push(issue('push-subtitle-long', 'push-trunc', 'warn', 'The subtitle may be cut off', 'About ' + L.push.subtitleLine + ' characters fit on one line. Phones differ and this limit is a guide, not a platform rule.', null, 'subtitle'));
      arr(f.actions).forEach(function (x, k) { if (!str(x && x.label).trim()) out.push(issue('push-action-' + k, 'push-action', 'warn', 'Button ' + (k + 1) + ' has no label', 'A button with no words cannot be tapped with confidence. Write it, or remove it.', null, 'action-' + k)); });
    } else if (kind === 'social') {
      var so = CH.socialInfo(f);
      if (so.over) out.push(issue('social-over', 'social-length', so.net.confirmed ? 'error' : 'warn', so.net.label + ' limit passed', 'This post is ' + so.chars + ' characters; ' + so.net.label + ' allows ' + so.max + '.', null, 'text'));
      if (so.maxTags && so.tags > so.maxTags) out.push(issue('social-tags', 'social-tags', 'warn', 'Too many hashtags', so.net.label + ' accepts ' + so.maxTags + ' hashtags.', null, 'text'));
      if (so.seeMore && so.chars > so.seeMore) out.push(issue('social-seemore', 'social-seemore', 'info', 'Cut off after “See more”', 'Readers see about the first ' + so.seeMore + ' characters before “See more”. Put the point there. (Third-party figure; it varies by device.)', null, 'text'));
      if (so.ratios.indexOf(str(f.ratio)) < 0) out.push(issue('social-ratio', 'social-ratio', 'warn', 'This picture shape is not used on ' + so.net.label, 'Use ' + so.ratios.join(', ') + '.', { label: 'Use ' + so.ratios[0], op: 'social-ratio' }, 'ratio'));
      if (!so.cards) out.push(issue('social-image', 'social-image', 'warn', 'No picture', 'Posts with a picture get seen more. Pick one from the library.', null, 'imageId'));
      if (so.cards > so.maxCards) out.push(issue('social-cards', 'social-cards', 'error', 'Too many pictures', so.net.label + ' holds at most ' + so.maxCards + '.', null, 'cards'));
      if (so.noAlt) out.push(issue('social-alt', 'social-alt', 'warn', so.noAlt === 1 ? 'A picture has no alt text' : plural(so.noAlt, 'picture') + ' have no alt text', 'People who use screen readers hear the alt text instead of the picture. Describe what it shows.', null, 'alt'));
      if (so.longAlt) out.push(issue('social-alt-long', 'social-alt', 'warn', 'Alt text is long for ' + so.net.label, 'Keep it under ' + so.altMax + ' characters.', null, 'alt'));
      if (so.comment && !so.maxComment) out.push(issue('social-comment-x', 'social-comment', 'warn', 'X has no first comment', 'The line would not post. Use a reply in the thread instead.', null, 'firstComment'));
      else if (so.comment > so.maxComment) out.push(issue('social-comment', 'social-comment', 'warn', 'The first comment is too long', so.net.label + ' allows about ' + so.maxComment + ' characters in a comment.', null, 'firstComment'));
    } else if (kind === 'ad-search') {
      var ri = CH.rsaInfo(f);
      if (ri.headlines < L.rsa.headlineMin) out.push(issue('rsa-min-h', 'rsa-min', 'error', 'Add at least ' + L.rsa.headlineMin + ' headlines', 'Google needs ' + L.rsa.headlineMin + ' to ' + L.rsa.headlines + ' headlines to build combinations. You have ' + ri.headlines + '.', null, 'headlines'));
      if (ri.descriptions < L.rsa.descriptionMin) out.push(issue('rsa-min-d', 'rsa-min', 'error', 'Add at least ' + L.rsa.descriptionMin + ' descriptions', 'Google needs ' + L.rsa.descriptionMin + ' to ' + L.rsa.descriptions + '. You have ' + ri.descriptions + '.', null, 'descriptions'));
      if (ri.pinnedH > 3) out.push(issue('rsa-pins', 'rsa-pin', 'warn', 'Pinning this many headlines limits how the ad can vary', 'Pin only what must always show, such as the brand name.', null, 'headlines'));
      if (ri.duplicates) out.push(issue('rsa-dup', 'rsa-dup', 'warn', plural(ri.duplicates, 'asset') + ' repeated', 'Repeated headlines or descriptions do not add combinations.', null, 'headlines'));
      var pos = {}; arr(f.headlines).forEach(function (h) { if (h.pin) pos[h.pin] = (pos[h.pin] || 0) + 1; });
      Object.keys(pos).forEach(function (k) { if (pos[k] === 1 && ri.headlines > 3) return; });
      arr(f.sitelinks).forEach(function (x, i) { if (str(x.text).trim() && !/^https:\/\//i.test(str(x.url))) out.push(issue('rsa-sl-url-' + i, 'rsa-sitelink', 'warn', 'Sitelink “' + str(x.text).trim() + '” needs an https:// link', 'Each sitelink goes to its own page.', null, 'sitelinks')); });
      if (!/^https:\/\//i.test(str(f.finalUrl))) out.push(issue('rsa-url', 'rsa-url', 'warn', 'The final URL should start with https://', 'Send people to a page on your own site.', null, 'finalUrl'));
    } else if (kind === 'ad-display') {
      var mi = CH.metaInfo(f), ML = L.meta;
      if (mi.primary > ML.primaryShown) out.push(issue('meta-primary', 'meta-primary', 'warn', 'The first ' + ML.primaryShown + ' characters carry the message', 'The rest sits behind “See more”. (Third-party figure; check Meta’s own guide.)', null, 'primaryText'));
      if (mi.headline > ML.headline) out.push(issue('meta-headline', 'meta-headline', 'warn', 'The headline may be cut off', 'About ' + ML.headline + ' characters show. (Third-party figure.)', null, 'headline'));
      if (mi.unsafe) out.push(issue('meta-safe', 'meta-safe', 'warn', 'Text sits where Stories and Reels cover it', 'Keep text out of the top ' + mi.safe.top + '% and the bottom ' + mi.safe.bottom + '% of a 9:16 ad. (Third-party figures; check Meta’s own guide.)',
        { label: 'Move the text into the safe area', op: 'meta-safe' }, 'overlay'));
      if (!str(f.imageId) && !mi.cards) out.push(issue('meta-image', 'meta-image', 'warn', 'No picture', 'Display ads need a picture or a video.', null, 'imageId'));
      if (mi.cards === 1) out.push(issue('meta-cards-min', 'meta-cards', 'warn', 'A carousel needs at least ' + ML.cardMin + ' cards', 'Add a second card, or remove the card to make a single-picture ad.', null, 'cards'));
      if (mi.cardsNoImage) out.push(issue('meta-card-image', 'meta-cards', 'warn', plural(mi.cardsNoImage, 'card') + ' without a picture', 'Every card needs its own picture.', null, 'cards'));
      if (mi.cardsBadHeadline) out.push(issue('meta-card-headline', 'meta-cards', 'warn', 'A card headline may be cut off', 'About ' + ML.cardHeadline + ' characters show under a card. (Third-party figure.)', null, 'cards'));
      if (str(f.cta) && CH.CTAS.indexOf(str(f.cta)) < 0) out.push(issue('meta-cta', 'meta-cta', 'warn', 'Pick a button Meta offers', '“' + str(f.cta) + '” is not one of the buttons an ad can use.', { label: 'Use “Shop now”', op: 'meta-cta' }, 'cta'));
      if (!/^https:\/\//i.test(str(f.url)) && str(f.url).trim()) out.push(issue('meta-url', 'meta-url', 'warn', 'The link should start with https://', 'Send people to a page on your own site.', null, 'url'));
      if (CH.metaTall(f) && f.ratio && f.ratio !== '9:16') out.push(issue('meta-ratio', 'meta-ratio', 'warn', 'Stories and Reels use 9:16', 'This picture is ' + f.ratio + '.', { label: 'Use 9:16', op: 'meta-ratio' }, 'ratio'));
    }
    // words the brand kit bans for this channel (agents and people see the same list)
    if (w) {
      var banned = CH.bannedFor(w, kind), hay = CH.textsOf(doc).join(' ').toLowerCase();
      banned.forEach(function (b) { if (b && hay.indexOf(b) >= 0) out.push(issue('banned-' + b, 'brand-word', 'warn', 'Avoid “' + b + '”', 'The brand kit bans this word in ' + (CH.KIND_LABEL[kind] || 'this channel').toLowerCase() + '.', null, null)); });
    }
    var counts = { error: 0, warn: 0, info: 0 };
    out.forEach(function (i) { counts[i.severity] = (counts[i.severity] || 0) + 1; });
    return { issues: out, counts: counts, note: kind === 'sms' ? 'Segment counts follow the GSM-7 and UCS-2 rules carriers use. The short link in the preview is a sample address; nothing is sent.' : (kind === 'push' ? 'Sizes are counted from the notification payload. How a phone cuts text off varies; the previews are simulated.' : 'Previews are simulated from the published limits of each platform.') };
  };
  CH.textsOf = function (doc) {
    var f = (doc && doc.fields) || {}, out = [];
    ['text', 'title', 'subtitle', 'body', 'primaryText', 'headline', 'description', 'optOut'].forEach(function (k) { if (str(f[k])) out.push(str(f[k])); });
    if (f.keyword) ['line', 'answer'].forEach(function (k) { if (str(f.keyword[k])) out.push(str(f.keyword[k])); });
    arr(f.follow).forEach(function (x) { if (x && str(x.text)) out.push(str(x.text)); });
    arr(f.actions).forEach(function (x) { if (x && str(x.label)) out.push(str(x.label)); });
    arr(f.headlines).concat(arr(f.descriptions), arr(f.callouts)).forEach(function (x) { if (str(x.text)) out.push(str(x.text)); });
    arr(f.sitelinks).forEach(function (x) { ['text', 'd1', 'd2'].forEach(function (k) { if (str(x[k])) out.push(str(x[k])); }); });
    arr(f.cards).forEach(function (x) { ['headline', 'description', 'alt'].forEach(function (k) { if (x && str(x[k])) out.push(str(x[k])); }); });
    if (str(f.firstComment)) out.push(str(f.firstComment));
    return out;
  };
  CH.applyFix = function (doc, issueOrOp) {
    var op = typeof issueOrOp === 'string' ? issueOrOp : (issueOrOp && issueOrOp.fix && issueOrOp.fix.op), d = clone(doc), f = d.fields = d.fields || {};
    if (op === 'sms-ascii') { f.text = CH.smsAscii(f.text); f.optOut = CH.smsAscii(f.optOut); }
    else if (op === 'sms-optout') f.optOut = 'Reply STOP to opt out.';
    else if (op === 'social-ratio') f.ratio = (CH.socialInfo(f).ratios || ['1:1'])[0];
    else if (op === 'meta-ratio') f.ratio = '9:16';
    else if (op === 'meta-cta') f.cta = 'Shop now';
    else if (op === 'meta-safe') { var s = CH.metaInfo(f).safe, o = f.overlay || { text: '', y0: s.top, y1: 100 - s.bottom }, h = Math.max(8, (+o.y1 || 0) - (+o.y0 || 0)); var y0 = Math.max(s.top, Math.min(+o.y0 || s.top, 100 - s.bottom - h)); f.overlay = assign({}, o, { y0: y0, y1: Math.min(100 - s.bottom, y0 + h) }); }
    return d;
  };
  CH.fixAll = function (doc, opts) {
    var d = doc, applied = [], guard = 0;
    for (;;) { var r = CH.lint(d, opts), pick = r.issues.filter(function (i) { return i.fix; })[0]; if (!pick || guard++ > 20) break; var nd = CH.applyFix(d, pick); if (JSON.stringify(nd) === JSON.stringify(d)) break; applied.push({ id: pick.id, label: pick.fix.label }); d = nd; }
    return { doc: d, applied: applied };
  };
  // Lint in the shape MC.studio.lint.lint returns, so the Designer duty and the panel work on every kind of design.
  CH.lintAsStudio = function (doc, opts) { return CH.lint(doc, opts); };

  /* ======================= making designs ======================= */
  function brandName(w) { try { var T = MC.templates, f = T && T.footer ? T.footer(w) : null; if (f && f.legal) return f.legal.split('.')[0].replace(/\s+/g, ' ').trim().replace(/,? (Inc|LLC|Ltd)$/i, ''); } catch (e) { /* fall through */ } return 'Your brand'; }
  CH.brandName = brandName;
  CH.emptyFields = function (kind, w) {
    var b = brandName(w);
    if (kind === 'sms') return { text: '', optOut: 'Reply STOP to opt out.', sender: b, link: '', mms: false, mediaId: '' };
    if (kind === 'push') return { title: '', body: '', image: '', deepLink: '', actions: [] };
    if (kind === 'social') return { network: 'instagram', text: '', imageId: '', ratio: '4:5', alt: '', cards: [], tags: [], firstComment: '' };
    if (kind === 'ad-search') return { headlines: [], descriptions: [], path1: '', path2: '', finalUrl: '', sitelinks: [], callouts: [] };
    if (kind === 'ad-display') return { placement: 'feed', primaryText: '', headline: '', description: '', cta: 'Shop now', url: '', imageId: '', ratio: '4:5', overlay: { text: '', y0: 14, y1: 40 }, cards: [] };
    return {};
  };
  function bare(kind, w, fields, name) {
    var M = SM(), t = M ? M.brandTokens(w) : null, d = M.create(kind, t, { name: name || '' });
    d.fields = assign(CH.emptyFields(kind, w), fields || {});
    return d;
  }
  CH.create = function (kind, w, fields, name) { return CH.isChannelKind(kind) && SM() ? bare(kind, w, fields, name) : null; };

  // Templates: data. `fields(world)` fills the brand name; every template is lint-clean (a test checks).
  CH.TEMPLATES = {
    sms: [
      { id: 'offer', label: 'Offer', note: 'One offer, one link, one segment.', fields: function (w) { return { text: CH.brandName(w) + ': 20% off this weekend. Shop now {link}', link: CH.linkFor(w) }; } },
      { id: 'back-in-stock', label: 'Back in stock', note: 'Tell people what they asked about is back.', fields: function (w) { return { text: CH.brandName(w) + ': the jacket you looked at is back in stock. {link}', link: CH.linkFor(w) }; } },
      { id: 'cart', label: 'Left in the basket', note: 'A gentle nudge for a basket left behind.', fields: function (w) { return { text: CH.brandName(w) + ': you left something in your basket. It is saved for you: {link}', link: CH.linkFor(w) }; } },
      { id: 'welcome', label: 'Welcome with a code', note: 'Greets by first name, with a fallback, and gives a first-order code.', fields: function (w) { return { text: 'Hi {first_name|there}, welcome to ' + CH.brandName(w) + '. 10% off your first order with code WELCOME10: {link}', link: CH.linkFor(w) }; } }
    ],
    push: [
      { id: 'offer', label: 'Offer', note: 'A short title, the offer in the body.', fields: function (w) { return { title: 'Winter sale: 20% off', body: 'Ends Sunday. Tap to see what is in.', deepLink: CH.linkFor(w) }; } },
      { id: 'arrival', label: 'New arrival', note: 'Add a picture, then send.', fields: function (w) { return { title: 'New for trail season', body: 'The lighter pack is here.', image: '', deepLink: CH.linkFor(w) }; } },
      { id: 'reminder', label: 'Reminder', note: 'Two buttons.', fields: function (w) { return { title: 'Your cart is waiting', body: 'Pick up where you left off.', deepLink: CH.linkFor(w), actions: [{ label: 'Open cart', link: CH.linkFor(w) }, { label: 'Later', link: '' }] }; } },
      { id: 'restock', label: 'Back in stock', note: 'What they looked at is back, with one button.', fields: function (w) { return { title: 'Back in stock', body: 'The jacket you looked at is back. Sizes go fast.', deepLink: CH.linkFor(w), actions: [{ label: 'See it', link: CH.linkFor(w) }] }; } }
    ],
    social: [
      { id: 'launch', label: 'Product launch', note: 'One picture, a clear line.', fields: function () { return { network: 'instagram', text: 'The new insulated jacket is here. Light, warm, ready for the first cold morning. #trailseason', ratio: '4:5', imageId: 'scene-snow', alt: 'A hiker in an insulated jacket on a snowy ridge.', firstComment: 'Sizes XS to XXL, in three colours. Link in bio.' }; } },
      { id: 'carousel', label: 'Carousel', note: 'Swipe through three pictures, one idea each.', fields: function () { return { network: 'instagram', text: 'Three layers that keep up with a late trail season. Swipe for the one you need first.', tags: ['trailseason', 'layers'], ratio: '1:1', imageId: 'scene-snow', cards: [{ imageId: 'scene-snow', alt: 'A light insulated jacket on a snowy ridge.' }, { imageId: 'scene-trail', alt: 'A hiker on a ridge trail wearing a fleece.' }, { imageId: 'scene-forest', alt: 'A trail runner in a wind shell between trees.' }] }; } },
      { id: 'story', label: 'Story', note: 'Tall picture for Stories.', fields: function () { return { network: 'instagram', text: 'New season, new layers.', ratio: '9:16', imageId: 'scene-snow', alt: 'Fresh snow on a trail, with a hiker in a bright jacket.' }; } },
      { id: 'professional', label: 'LinkedIn update', note: 'A longer note for professionals.', fields: function () { return { network: 'linkedin', text: 'We rebuilt our packing list around what customers carry on long trips. Here is what changed and why.', ratio: '1.91:1', imageId: 'scene-snow', alt: 'A packed daypack beside trail gear on a table.' }; } },
      { id: 'short', label: 'Short post for X', note: 'One line and a picture, under 280 characters.', fields: function () { return { network: 'x', text: 'First cold morning of the season. The lighter jacket is back in stock.', ratio: '16:9', imageId: 'scene-lake', alt: 'A calm lake at dawn with a canoe on the shore.' }; } }
    ],
    'ad-search': [
      { id: 'brand', label: 'Brand and offer', note: 'Fifteen headlines under 30 characters, four descriptions.', fields: function (w) { var b = CH.brandName(w); return CH.rsaDraft(b, 'Winter layers', '20% off this weekend', CH.linkFor(w)); } },
      { id: 'sale', label: 'Seasonal sale', note: 'A sale with sitelinks and callouts.', fields: function (w) { var b = CH.brandName(w); return CH.rsaDraft(b, 'Winter sale', 'Up to 30% off', CH.linkFor(w), { path1: 'sale', path2: 'winter' }); } },
      { id: 'new', label: 'New arrivals', note: 'Lead with what is new this season.', fields: function (w) { var b = CH.brandName(w); return CH.rsaDraft(b, 'New trail gear', 'New season arrivals', CH.linkFor(w), { path1: 'new', path2: 'arrivals' }); } }
    ],
    'ad-display': [
      { id: 'feed', label: 'Feed', note: '4:5 picture, text kept short.', fields: function (w) { return { placement: 'feed', primaryText: 'Trail season runs late. Layers that keep up.', headline: 'Gear up for the cold', description: 'Free returns', cta: 'Shop now', url: CH.linkFor(w), ratio: '4:5', imageId: 'scene-snow', overlay: { text: '', y0: 14, y1: 40 } }; } },
      { id: 'carousel', label: 'Carousel', note: 'Three cards, each with its own headline and link.', fields: function (w) { var u = CH.linkFor(w); return { placement: 'feed', primaryText: 'Three layers for a late trail season.', headline: 'Gear up for the cold', description: '', cta: 'Shop now', url: u, ratio: '1:1', imageId: 'scene-snow', overlay: { text: '', y0: 14, y1: 40 }, cards: [{ imageId: 'scene-snow', headline: 'Insulated jacket', description: '$149', url: u }, { imageId: 'scene-trail', headline: 'Trail fleece', description: '$89', url: u }, { imageId: 'scene-forest', headline: 'Wind shell', description: '$119', url: u }] }; } },
      { id: 'story', label: 'Story', note: '9:16 with text inside the safe area.', fields: function (w) { return { placement: 'story', primaryText: 'Trail season runs late.', headline: 'Gear up for the cold', description: 'Free returns', cta: 'Shop now', url: CH.linkFor(w), ratio: '9:16', imageId: 'scene-snow', overlay: { text: 'Gear up for the cold', y0: 30, y1: 55 } }; } },
      { id: 'reels', label: 'Reel', note: '9:16 with the bottom third left clear.', fields: function (w) { return { placement: 'reels', primaryText: 'First cold morning? Covered.', headline: 'Layers that keep up', description: '', cta: 'Learn more', url: CH.linkFor(w), ratio: '9:16', imageId: 'scene-trail', overlay: { text: 'Layers that keep up', y0: 24, y1: 46 } }; } }
    ]
  };
  CH.templatesFor = function (kind) { return (CH.TEMPLATES[kind] || []).map(function (t) { return { id: t.id, label: t.label, note: t.note }; }); };
  CH.fromTemplate = function (kind, id, w) {
    var t = (CH.TEMPLATES[kind] || []).filter(function (x) { return x.id === id; })[0] || (CH.TEMPLATES[kind] || [])[0];
    return CH.create(kind, w, t ? t.fields(w) : {}, t ? t.label : '');
  };
  function fit(s, n) { s = str(s).replace(/\s+/g, ' ').trim(); if (CH.adWidth(s) <= n) return s; var a = Array.from(s); while (a.length && CH.adWidth(a.join('')) > n) a.pop(); return a.join('').replace(/\s+\S*$/, '').replace(/[,;:\-]+$/, '').trim() || a.join(''); }
  CH.fit = fit;
  CH.rsaDraft = function (brand, topic, offer, url, o) {
    o = o || {};
    var hs = [brand, brand + ' official site', topic, 'Shop ' + topic, offer, 'Free returns', 'Free shipping over $75', 'New season arrivals', 'Built for the trail', 'Tested outdoors', 'Order online today', 'See the range', 'Gear up for the cold', 'Easy 60-day returns', 'Find your fit']
      .map(function (t) { return fit(t, 30); }).filter(function (t, i, a) { return t && a.indexOf(t) === i; }).slice(0, 15);
    var ds = [fit(topic + ': ' + offer + '. Free returns on every order.', 90), fit('Lightweight, warm and ready for the first cold morning. Shop the new season.', 90), fit('Tested on real trails by people who carry what they sell.', 90), fit('Order online or find a store near you. Easy returns.', 90)];
    var base = str(url).replace(/\/+$/, ''), sl = [['Shop jackets', 'Warm layers for the trail', 'Insulated and shell'], ['New arrivals', 'This season, just in', 'Lighter packs and layers'], ['Sale', 'Up to 30% off', 'While sizes last'], ['Free returns', 'Easy 60-day returns', 'No questions asked']];
    return { headlines: hs.map(function (t, i) { return { text: t, pin: i === 0 ? 1 : 0 }; }), descriptions: ds.map(function (t) { return { text: t, pin: 0 }; }), path1: o.path1 || 'winter', path2: o.path2 || 'layers', finalUrl: url || '',
      sitelinks: sl.map(function (x, i) { return { text: fit(x[0], 25), d1: fit(x[1], 35), d2: fit(x[2], 35), url: base ? base + '/' + x[0].toLowerCase().replace(/[^a-z]+/g, '-') : '' }; }),
      callouts: ['Free returns', 'Free shipping over $75', '60-day returns', 'Tested outdoors'].map(function (t) { return { text: fit(t, 25) }; }) };
  };

  // draftFromBrief(world, kind, brief) -> a design whose words come from the brief by rules (a model can improve them when connected).
  CH.linkFor = function (w) { return MC.studio && MC.studio.draft && MC.studio.draft.siteLink ? MC.studio.draft.siteLink(w) : 'https://' + ((MC.links && MC.links.domain && MC.links.domain(w)) || 'fernway.co') + '/'; };   /* P9-C: never example.com */
  CH.draftFromBrief = function (w, kind, brief) {
    /* P9-C (G-1): the studio drafter uses the brief's offer, end date and topic and never ships filler; when the brief lacks the one thing it needs, it asks (CH.lastQuestion) instead of guessing. */
    if (MC.studio && MC.studio.draft) { var r9 = MC.studio.draft(w, kind, brief); CH.lastQuestion = r9 && r9.question || null; if (r9 && r9.design) return r9.design; if (r9 && r9.question) return null; }
    var b = str(brief).replace(/\s+/g, ' ').trim(), name = fit(b, 40) || 'New design', brand = CH.brandName(w);
    var first = b.split(/(?<=[.!?])\s+/)[0] || b, f = {};
    if (kind === 'sms') f = { text: fit(brand + ': ' + first.replace(/[.!?]+$/, '') + '. {link}', 140), link: CH.linkFor(w) };
    else if (kind === 'push') f = { title: fit(first, 38), body: fit(b === first ? 'Tap to see more.' : b.slice(first.length).trim(), 110), deepLink: CH.linkFor(w) };
    else if (kind === 'social') f = { network: 'instagram', text: fit(b, 220), ratio: '4:5' };
    else if (kind === 'ad-search') f = CH.rsaDraft(brand, fit(first, 22), fit(first, 22), CH.linkFor(w));
    else if (kind === 'ad-display') f = { placement: 'feed', primaryText: fit(b, 120), headline: fit(first, 38), description: '', cta: 'Shop now', ratio: '4:5', overlay: { text: '', y0: 14, y1: 40 } };
    else return null;
    return CH.create(kind, w, f, name);
  };

  /* ======================= master and adapt ======================= */
  var CH_LABEL = { email: 'Email', sms: 'SMS', push: 'Push', social: 'Social post', 'ad-search': 'Search ad', 'ad-display': 'Display ad' };
  CH.ADAPT_ORDER = ['email', 'sms', 'push', 'social', 'ad-search', 'ad-display'];
  // The design (of a channel kind) attached to a message for a channel; null when none.
  CH.attachedDesign = function (w, messageId, kind) {
    var ds = w && w.content && w.content.designs, hit = null;
    if (!ds) return null;
    ds.order.forEach(function (id) { var d = ds.byId[id], a = d && d.attached; if (a && a.kind === 'message' && a.id === messageId && d.kind === kind) hit = d; });
    return hit;
  };
  function fromMaster(w, m, kind) {
    var K = MC.content, r = K.render(w, m.id, kind === 'sms' ? 'sms' : (kind === 'push' ? 'push' : 'social')), P = K.resolve(w, m, 'email').parts, F = r.fields || {}, brand = brandName(w), f;
    var link = CH.linkFor(w);   /* P9: the workspace's own landing page or store address, never example.com */
    if (kind === 'sms') {
      var t = str(F.sms), opt = 'Reply STOP to opt out.', mo = /\s*(Reply STOP[^.]*\.?)\s*$/i.exec(t);
      if (mo) { opt = mo[1]; t = t.slice(0, mo.index); }
      f = { text: t.trim(), optOut: opt, sender: brand, link: link, mms: false, mediaId: '' };
    } else if (kind === 'push') f = { title: str(F.pushTitle), body: str(F.pushBody), image: '', deepLink: link, actions: [] };
    else if (kind === 'social') f = { network: 'instagram', text: str(F.socialText) + (str(F.socialHeadline) ? '' : ''), imageId: str((P.image && P.image.imageId) || F.imageId), ratio: '4:5' };
    else if (kind === 'ad-search') {
      var topic = fit(str(P.headline).replace(/[.!?]+$/, ''), 24), off = P.offer && (P.offer.short || P.offer.text) ? fit(P.offer.short || P.offer.text, 30) : fit(str(P.cta), 30);
      f = CH.rsaDraft(brand, topic, off, link);
    } else if (kind === 'ad-display') f = { placement: 'feed', primaryText: fit(str(P.body).replace(/\{first_name[^}]*\},?\s*/g, ''), 125), headline: fit(str(P.headline), 40), description: fit(P.offer && (P.offer.short || P.offer.text) || '', 30), cta: fit(str(P.cta), 18) || 'Shop now', imageId: str((P.image && P.image.imageId) || ''), ratio: '4:5', overlay: { text: '', y0: 14, y1: 40 } };
    return f;
  }
  function fieldKeys(kind) { return { sms: ['text', 'optOut', 'sender', 'link'], push: ['title', 'body', 'image', 'deepLink'], social: ['text', 'imageId', 'ratio'], 'ad-search': ['headlines', 'descriptions', 'path1', 'path2', 'finalUrl'], 'ad-display': ['primaryText', 'headline', 'description', 'cta', 'imageId', 'ratio'] }[kind] || []; }
  CH.FIELD_LABEL = { text: 'Words', optOut: 'Opt-out line', sender: 'Sender', link: 'Link', title: 'Title', body: 'Body', image: 'Picture link', deepLink: 'Tap link', imageId: 'Picture', ratio: 'Shape', headlines: 'Headlines', descriptions: 'Descriptions', path1: 'Path 1', path2: 'Path 2', finalUrl: 'Final URL', primaryText: 'Primary text', headline: 'Headline', description: 'Description', cta: 'Button' };
  function showVal(v) { if (Array.isArray(v)) return v.map(function (x) { return str(x && x.text !== undefined ? x.text : x); }).filter(Boolean).join(' | '); return str(v); }
  // adaptPlan(world, messageId) -> { messageId, name, items: [{ channel, kind, label, designId, status, changes[], design, needsBrand }], pending }
  //  status: 'new' (no design yet), 'changed' (the master moved on), 'same', 'edited' (email design exists; open it to update).
  //  Locked fields (brand kit) are kept as they are and listed with locked: true: that is the "needs brand approval" part.
  CH.adaptPlan = function (w, messageId, opts) {
    var K = MC.content, m = K && K.message(w, messageId), M = SM();
    if (!m || !M) return null;
    var items = [], approved = !!(opts && opts.brandApproved);
    CH.ADAPT_ORDER.forEach(function (kind) {
      var cur = CH.attachedDesign(w, messageId, kind), it = { channel: kind, kind: kind, label: CH_LABEL[kind], designId: cur ? cur.id : null, status: 'same', changes: [], design: null, needsBrand: false };
      if (kind === 'email') {
        if (cur) { it.status = 'edited'; }
        else if (MC.studio && MC.studio.fromMessage) { var ed = MC.studio.fromMessage(w, messageId, 'email', M.brandTokens(w), null); if (ed) { it.status = 'new'; it.design = ed; it.changes = [{ field: 'design', label: 'Email design', before: '', after: M.count(ed) + ' blocks from the message', locked: false }]; } }
        items.push(it); return;
      }
      var want = fromMaster(w, m, kind), keys = fieldKeys(kind);
      if (!cur) {
        var nd = CH.create(kind, w, want, m.name + ' ' + DOT + ' ' + CH_LABEL[kind]);
        it.status = 'new'; it.design = nd; it.changes = keys.filter(function (k) { return showVal(want[k]); }).map(function (k) { return { field: k, label: CH.FIELD_LABEL[k] || k, before: '', after: showVal(want[k]), locked: false }; });
      } else {
        var next = clone(cur), cf = cur.fields || {}, nf = next.fields = clone(cf);
        keys.forEach(function (k) {
          if (JSON.stringify(cf[k]) === JSON.stringify(want[k])) return;
          var lock = CH.lockOf(w, kind, k), isLocked = !approved && lock !== 'editable' && showVal(cf[k]) !== '';
          it.changes.push({ field: k, label: CH.FIELD_LABEL[k] || k, before: showVal(cf[k]), after: showVal(want[k]), locked: isLocked });
          if (isLocked) it.needsBrand = true; else nf[k] = clone(want[k]);
        });
        var open = it.changes.filter(function (c) { return !c.locked; });
        it.status = open.length ? 'changed' : 'same'; it.design = open.length ? next : null;
      }
      items.push(it);
    });
    return { messageId: messageId, name: m.name, items: items, pending: items.filter(function (i) { return (i.status === 'new' || i.status === 'changed') && i.design; }).length };
  };
  // Total pending channel adaptations in a workspace: designs that exist and have fallen behind their message (duty text), and messages with none.
  CH.staleDesigns = function (w) {
    var K = MC.content, out = [];
    if (!K || !w.content || !w.content.designs) return out;
    var seen = {};
    w.content.designs.order.forEach(function (id) { var a = w.content.designs.byId[id].attached; if (a && a.kind === 'message' && !seen[a.id]) seen[a.id] = 1; });
    Object.keys(seen).sort().forEach(function (mid) { var p = CH.adaptPlan(w, mid); if (p) p.items.forEach(function (i) { if (i.status === 'changed' && i.designId) out.push({ messageId: mid, name: p.name, channel: i.channel, designId: i.designId, needsBrand: i.needsBrand }); }); });
    return out;
  };

  /* ======================= logged actions (catalog block P8-B) ======================= */
  (function define() {
    var C = MC.catalog;
    if (!C || !C.define || C.get('p8b/kitSet')) return;
    function roleErr(ctx, perm, what) { return C.can && ctx.user && !C.can(ctx.by, perm) ? 'Your role can’t ' + what + '.' : null; }
    function hub(world) { var c = world.content || (world.content = MC.content.empty()), h = c.hub || {}; return { kit: h.kit || {}, folders: h.folders || [], dmeta: h.dmeta || {}, seq: h.seq || 0 }; }
    function putHub(world, h) { world.content = assign({}, world.content, { hub: h }); }
    function designs(world) { return (world.content && world.content.designs) || { byId: {}, order: [] }; }
    function putDesign(world, d) { var s = designs(world), byId = assign({}, s.byId); byId[d.id] = d; world.content = assign({}, world.content, { designs: { byId: byId, order: s.order.indexOf(d.id) < 0 ? s.order.concat([d.id]) : s.order } }); }
    function dropDesign(world, id) { var s = designs(world), byId = assign({}, s.byId); delete byId[id]; world.content = assign({}, world.content, { designs: { byId: byId, order: s.order.filter(function (x) { return x !== id; }) } }); }

    // p8b/kitSet { patch } - brand kit v2: logos, voice per channel, legal footers, image notes and locks. Needs the brand role (legal) for locks.
    C.define('p8b/kitSet', {
      by: ['user'], label: 'Update the brand kit',
      entity: function () { return { kind: 'brand', id: 'kit' }; },
      validate: function (world, p, ctx) {
        var e = roleErr(ctx, 'legal', 'change the brand kit'); if (e) return e;
        return CH.kitError(p && p.patch);
      },
      reduce: function (world, p) {
        var h = hub(world), k = clone(h.kit), pt = clone(p.patch);
        ['logos', 'voice', 'legal', 'locks'].forEach(function (g) { if (pt[g]) k[g] = assign({}, k[g] || {}, pt[g]); });
        if (pt.imageNotes !== undefined) k.imageNotes = str(pt.imageNotes);
        putHub(world, assign({}, h, { kit: k }));
      },
      inverse: function (world, p) {
        var h = hub(world), prior = {};
        Object.keys(p.patch).forEach(function (g) {
          if (g === 'imageNotes') prior.imageNotes = h.kit.imageNotes || '';
          else { prior[g] = {}; Object.keys(p.patch[g]).forEach(function (k) { var cur = (h.kit[g] || {})[k]; prior[g][k] = cur === undefined ? (g === 'locks' ? 'editable' : (g === 'voice' ? { banned: '', examples: '' } : '')) : clone(cur); }); }
        });
        return [{ type: 'p8b/kitSet', payload: { patch: prior } }];
      },
      describe: function (world, p) { return 'You changed the brand kit (' + Object.keys(p.patch).map(function (k) { return { logos: 'logos', voice: 'voice per channel', legal: 'legal footers', locks: 'locks', imageNotes: 'image notes' }[k] || k; }).join(', ') + ')'; }
    });

    // p8b/folderAdd { name } - a design folder.
    C.define('p8b/folderAdd', {
      by: ['user'], label: 'Add a design folder',
      entity: function () { return undefined; },
      validate: function (world, p, ctx) {
        var e = roleErr(ctx, 'copy', 'organise designs'); if (e) return e;
        var n = str(p && p.name).replace(/\s+/g, ' ').trim();
        if (!n || n.length > 40) return 'Give the folder a name of up to 40 characters.';
        if (hub(world).folders.some(function (f) { return f.name.toLowerCase() === n.toLowerCase(); })) return 'There is already a folder with that name.';
        return null;
      },
      reduce: function (world, p, ctx) { var h = hub(world), id = 'fd-' + (h.seq + 1); ctx.created.push(id); putHub(world, assign({}, h, { seq: h.seq + 1, folders: h.folders.concat([{ id: id, name: str(p.name).replace(/\s+/g, ' ').trim() }]) })); },
      inverse: function (world, p) { return [{ type: 'p8b/folderRemove', payload: { id: '$created:0' } }]; },
      describe: function (world, p) { return 'You added the design folder “' + str(p.name).trim() + '”'; }
    });
    C.define('p8b/folderRemove', {
      by: ['user'], label: 'Remove a design folder',
      entity: function () { return undefined; },
      validate: function (world, p) { return hub(world).folders.some(function (f) { return f.id === (p && p.id); }) ? null : 'That folder no longer exists.'; },
      reduce: function (world, p) {
        var h = hub(world), dm = clone(h.dmeta); Object.keys(dm).forEach(function (k) { if (dm[k].folder === p.id) delete dm[k].folder; });
        putHub(world, assign({}, h, { folders: h.folders.filter(function (f) { return f.id !== p.id; }), dmeta: dm }));
      },
      inverse: function (world, p) { var f = hub(world).folders.filter(function (x) { return x.id === p.id; })[0]; return f ? [{ type: 'p8b/folderAdd', payload: { name: f.name } }] : []; },
      describe: function (world, p) { return 'You removed a design folder'; }
    });

    // p8b/designMeta { ids[], patch: { folder?: id|null, template?: bool } } - move designs, mark them as templates.
    C.define('p8b/designMeta', {
      by: ['user'], label: 'Organise designs',
      entity: function (p) { return { kind: 'design', id: p && p.ids && p.ids[0] }; },
      validate: function (world, p, ctx) {
        var e = roleErr(ctx, 'copy', 'organise designs'); if (e) return e;
        if (!isObj(p) || !Array.isArray(p.ids) || !p.ids.length || p.ids.length > 100 || !isObj(p.patch)) return 'Pick designs to change.';
        for (var i = 0; i < p.ids.length; i++) if (!designs(world).byId[p.ids[i]]) return 'A design no longer exists.';
        var ks = Object.keys(p.patch); for (i = 0; i < ks.length; i++) if (ks[i] !== 'folder' && ks[i] !== 'template') return 'You can move a design or mark it as a template.';
        if (p.patch.folder !== undefined && p.patch.folder !== null && !hub(world).folders.some(function (f) { return f.id === p.patch.folder; })) return 'That folder no longer exists.';
        if (p.patch.template !== undefined && typeof p.patch.template !== 'boolean') return 'Template is on or off.';
        return null;
      },
      reduce: function (world, p) {
        var h = hub(world), dm = clone(h.dmeta);
        p.ids.forEach(function (id) { var x = dm[id] || {}; if (p.patch.folder !== undefined) { if (p.patch.folder === null) delete x.folder; else x.folder = p.patch.folder; } if (p.patch.template !== undefined) { if (p.patch.template) x.template = true; else delete x.template; } dm[id] = x; });
        putHub(world, assign({}, h, { dmeta: dm }));
      },
      inverse: function (world, p) {
        var h = hub(world), by = {};
        p.ids.forEach(function (id) { var x = h.dmeta[id] || {}, patch = {}; if (p.patch.folder !== undefined) patch.folder = x.folder || null; if (p.patch.template !== undefined) patch.template = !!x.template; var k = JSON.stringify(patch); (by[k] = by[k] || { patch: patch, ids: [] }).ids.push(id); });
        return Object.keys(by).sort().map(function (k) { return { type: 'p8b/designMeta', payload: by[k] }; });
      },
      describe: function (world, p) { return p.patch.template !== undefined ? (p.patch.template ? 'You saved ' + plural(p.ids.length, 'design') + ' as a template' : 'You took ' + plural(p.ids.length, 'design') + ' out of the templates') : 'You moved ' + plural(p.ids.length, 'design'); }
    });

    // p8b/adaptApply { messageId, items: [{ kind, designId?, design }] } - one logged action, one undo: every channel version from the master.
    C.define('p8b/adaptApply', {
      by: ['user', 'agent:*'], label: 'Adapt a message to its channels',
      entity: function (p) { return { kind: 'message', id: p && p.messageId }; },
      validate: function (world, p, ctx) {
        var e = roleErr(ctx, 'copy', 'edit designs'); if (e) return e;
        if (!isObj(p) || typeof p.messageId !== 'string' || !MC.content.message(world, p.messageId)) return 'That message no longer exists.';
        if (!Array.isArray(p.items) || !p.items.length || p.items.length > 12) return 'Nothing to apply.';
        for (var i = 0; i < p.items.length; i++) {
          var it = p.items[i], d = SM() ? SM().fromJSON(it.design) : null;
          if (!d) return 'A channel version is not a design.';
          if (it.designId && !designs(world).byId[it.designId]) return 'A design no longer exists.';
          var bad = SM().validate(d).filter(function (x) { return x.level === 'error'; })[0]; if (bad) return bad.text;
        }
        return null;
      },
      reduce: function (world, p, ctx) {
        p.items.forEach(function (it) {
          var d = SM().fromJSON(it.design), cur = it.designId && designs(world).byId[it.designId];
          if (cur) putDesign(world, assign({}, d, { id: cur.id, version: (cur.version || 0) + 1, attached: cur.attached, agentLog: cur.agentLog, savedTick: ctx.tick, savedBy: ctx.user ? (ctx.by || 'user') : ctx.origin }));
          else {
            world.seq = (world.seq || 0) + 1; var id = 'ds-' + world.seq; ctx.created.push(id);
            putDesign(world, assign({}, d, { id: id, version: 1, attached: { kind: 'message', id: p.messageId, channel: it.kind === 'email' ? 'email' : it.kind }, savedTick: ctx.tick, savedBy: ctx.user ? (ctx.by || 'user') : ctx.origin }));
          }
        });
      },
      inverse: function (world, p) {
        var inv = [], n = 0;
        p.items.forEach(function (it) {
          var cur = it.designId && designs(world).byId[it.designId];
          if (cur) inv.push({ type: 'studio/save', payload: { design: clone(cur) } }); else inv.push({ type: 'studio/remove', payload: { id: '$created:' + (n++) } });
        });
        return inv;
      },
      describe: function (world, p) { var m = MC.content.message(world, p.messageId); return 'Channel versions of “' + (m ? m.name : 'a message') + '” were updated (' + plural(p.items.length, 'channel') + ')'; }
    });
    if (C.UNDO_TABLE) {
      C.UNDO_TABLE['p8b/kitSet'] = ['setting', 'restores the previous brand kit'];
      C.UNDO_TABLE['p8b/folderAdd'] = ['setting', 'removes the folder'];
      C.UNDO_TABLE['p8b/folderRemove'] = ['setting', 'brings the folder back'];
      C.UNDO_TABLE['p8b/designMeta'] = ['content', 'puts the designs back where they were'];
      C.UNDO_TABLE['p8b/adaptApply'] = ['content', 'restores every channel version as it was'];
    }
  })();
})();
