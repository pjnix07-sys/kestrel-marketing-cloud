/* Marketing Cloud - MC.assets: the image library (Phase 5, lane I; docs/GAPS-PLAN.md Phase 5, D10).
   world.assets = { byId, order } changes only through three logged catalog actions defined here: asset/add, asset/update, asset/remove.
   An asset record holds what the marketer and the agent know about one image: name, alt text, tags, rights holder and expiry, focal point,
   and what the agent worked out by rules (orientation, size, colour: `auto`). The built-in illustrations (MC.copy.IMAGES) are always in
   the library; editing one stores an override record under the same id.
   Pixels: in the sample workspace an upload stays in memory (MC.assets.mem, a data URL) and is labelled "sample, not saved"; in a real
   workspace the bytes go to POST /api/assets (server/src/assets.js: png, jpeg, webp, gif by magic bytes, 2 MB) and the record keeps the
   address the server returns (/a/:ws/:id). Replaying the log therefore restores every record; a sample image whose pixels are gone shows
   a plain placeholder. Claude vision is out of scope: auto-tagging is rules over size, shape and average colour.
   Pure helpers below the actions; the browser-only reading (FileReader, canvas) is in A.read and is never called in Node. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var A = MC.assets = MC.assets || {};
  var assign = Object.assign;

  A.MAX_BYTES = 2 * 1024 * 1024;
  A.MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  A.MIME_LABEL = { 'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/webp': 'WebP', 'image/gif': 'GIF' };
  A.ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';
  var ID_RE = /^asset-\d+$/, REMOTE_RE = /^\/a\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/i, YMD_RE = /^\d{4}-\d{2}-\d{2}$/, HEX_RE = /^#[0-9a-f]{6}$/i;
  var EXPIRY_WARN_DAYS = 30;
  A.EXPIRY_WARN_DAYS = EXPIRY_WARN_DAYS;

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }
  function str(x) { return typeof x === 'string' ? x : (x == null ? '' : String(x)); }
  function round2(x) { return Math.round(x * 100) / 100; }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function C() { return MC.catalog; }
  function T() { return MC.time; }

  /* ---------------- where an image may go (D10) ---------------- */
  // ratio = width / height. safe = fractions of the frame that platforms cover with their own interface (keep the subject out of them).
  // minW = pixels wide a sharp version needs (about 2x for screens).
  A.PLACEMENTS = [
    { id: 'email', label: 'Email hero', ratio: 2, minW: 1200, note: 'Shown 600 px wide; most inboxes crop nothing.', safe: { t: 0, r: 0, b: 0, l: 0 } },
    { id: 'square', label: 'Square post', ratio: 1, minW: 1080, note: 'Feed posts and product tiles.', safe: { t: 0, r: 0, b: 0, l: 0 } },
    { id: 'portrait', label: '4:5 post', ratio: 0.8, minW: 1080, note: 'The tallest feed shape; the caption sits below.', safe: { t: 0, r: 0, b: 0, l: 0 } },
    { id: 'story', label: 'Story or reel (9:16)', ratio: 0.5625, minW: 1080, note: 'The top and bottom are covered by the app.', safe: { t: 0.14, r: 0, b: 0.2, l: 0 } },
    { id: 'banner', label: 'Web banner', ratio: 3, minW: 1500, note: 'Headline and button sit on the left on narrow screens.', safe: { t: 0, r: 0.3, b: 0, l: 0 } }
  ];
  A.placement = function (id) { for (var i = 0; i < A.PLACEMENTS.length; i++) if (A.PLACEMENTS[i].id === id) return A.PLACEMENTS[i]; return null; };

  /* ---------------- lookups ---------------- */
  A.isUploadId = function (id) { return ID_RE.test(str(id)); };
  A.isSceneId = function (id) { return !!sceneOf(id); };
  A.isAsset = function (id) { return A.isUploadId(id); };
  function scenes() { return (MC.copy && MC.copy.IMAGES) || []; }
  function sceneOf(id) { var l = scenes(); for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
  var SCENE_TAGS = { 'scene-summit': ['mountain', 'sunrise', 'climbing'], 'scene-forest': ['forest', 'running', 'trail'], 'scene-campfire': ['camping', 'night', 'fire'],
    'scene-trail': ['hiking', 'trail', 'ridge'], 'scene-snow': ['winter', 'snow', 'apparel'], 'scene-lake': ['lake', 'water', 'canoe'] };
  var OWN = 'Fernway Outfitters (own illustration)';
  function sceneRecord(s) {
    return { id: s.id, source: 'scene', name: s.label, mime: 'image/svg+xml', w: 320, h: 200, bytes: 0, alt: s.alt, tags: (SCENE_TAGS[s.id] || []).slice(),
      rights: { holder: OWN, expires: '' }, focal: { x: 0.5, y: 0.5 }, colour: '', auto: ['landscape', 'illustration'], remote: '', removed: false };
  }
  A.slice = function (w) { return (w && w.assets) || { byId: {}, order: [] }; };
  A.get = function (w, id) {
    var o = A.slice(w).byId[id];
    if (o) return o;
    var s = sceneOf(id);
    return s ? sceneRecord(s) : null;
  };
  // Every image in the library: uploads (newest first), then the built-in illustrations with any edits applied.
  A.list = function (w, opts) {
    var s = A.slice(w), out = [], seen = {};
    s.order.slice().reverse().forEach(function (id) { var r = s.byId[id]; if (r && r.source !== 'scene' && (!r.removed || (opts && opts.removed))) { out.push(r); seen[id] = 1; } });
    scenes().forEach(function (sc) { out.push(s.byId[sc.id] || sceneRecord(sc)); });
    return out;
  };
  // What MC.copy.imageById returns for ids that are not built in: always a stub for upload ids, so validation never depends on the live world.
  A.imageLike = function (id) {
    if (!A.isUploadId(id)) return null;
    var w = MC.store && MC.store.getState && MC.store.getState(), r = w && A.slice(w).byId[id];
    return { id: id, label: r ? r.name : 'Uploaded image', alt: r ? str(r.alt) : '' };
  };
  A.blocksUsing = function (w, id) {
    var K = MC.content; if (!K || !w.content) return [];
    return K.blocks(w).filter(function (b) { return b.kind === 'image' && isObj(b.value) && b.value.imageId === id && !b.archived && !b.retired; });
  };
  A.messagesUsing = function (w, id) {
    var K = MC.content, seen = {}, out = [];
    A.blocksUsing(w, id).forEach(function (b) { K.messagesUsing(w, b.id).forEach(function (m) { if (!seen[m.id]) { seen[m.id] = 1; out.push(m); } }); });
    return out;
  };

  /* ---------------- pixels: where to load an image from ---------------- */
  A.mem = A.mem || {};   // sample workspace only: id -> data URL, this tab, never saved
  A.urlOf = function (rec) {
    if (!rec || rec.source === 'scene') return '';
    if (rec.remote) { var base = MC.api && MC.api.base ? MC.api.base() : ''; return base + rec.remote; }
    return (rec.ver > 1 && A.mem[rec.id + '@' + rec.ver]) || A.mem[rec.id] || '';   /* P7B-W4: each replaced version keeps its own pixels */
  };
  A.isSampleOnly = function (rec) { return !!rec && rec.source !== 'scene' && !rec.remote; };

  // <img> for an upload id, or a scene via MC.ui.Scene. `html` is the htm tag; p mirrors MC.ui.Scene props (title, style, className).
  A.img = function (html, p, label) {
    var w = MC.store && MC.store.getState && MC.store.getState(), rec = w && A.get(w, p.imageId), url = rec ? A.urlOf(rec) : '';
    var f = (rec && rec.focal) || { x: 0.5, y: 0.5 };
    var st = assign({ display: 'block', width: '100%', height: 'auto', borderRadius: 'var(--radius-md)', objectFit: 'cover', objectPosition: Math.round(f.x * 100) + '% ' + Math.round(f.y * 100) + '%' }, p.style || null);
    if (!url) {
      var ratio = rec && rec.w && rec.h ? rec.w + ' / ' + rec.h : '3 / 2';
      return html`<span className=${'k-scene k-asset-missing' + (p.className ? ' ' + p.className : '')} role="img" aria-label=${label + ' (picture not available in this session)'}
        style=${assign({ display: 'flex', alignItems: 'center', justifyContent: 'center', aspectRatio: ratio, background: 'var(--surface-2)', color: 'var(--ink-3)', fontSize: 12, textAlign: 'center', padding: 8, width: '100%', borderRadius: 'var(--radius-md)' }, p.style || null)}>Picture not saved</span>`;
    }
    return html`<img className=${'k-scene' + (p.className ? ' ' + p.className : '')} src=${url} alt=${label} loading="lazy" referrerPolicy="no-referrer" style=${st} />`;
  };

  /* ---------------- reading files (the same rules as the server) ---------------- */
  // bytes: Uint8Array. Returns { mime, w, h } for a well-formed PNG, JPEG, GIF or WebP, else null. Decided by magic bytes only.
  A.sniff = function (b) {
    if (!b || b.length < 24) return null;
    function u16be(i) { return (b[i] << 8) | b[i + 1]; }
    function u32be(i) { return ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0; }
    function u16le(i) { return b[i] | (b[i + 1] << 8); }
    function tag(i, n) { var s = ''; for (var k = 0; k < n; k++) s += String.fromCharCode(b[i + k]); return s; }
    var mime = null, w = 0, h = 0;
    if (b[0] === 0x89 && tag(1, 3) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
      if (tag(12, 4) !== 'IHDR') return null;
      mime = 'image/png'; w = u32be(16); h = u32be(20);
    } else if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
      mime = 'image/jpeg';
      var i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        var m = b[i + 1];
        if (m === 0xff) { i++; continue; }
        if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
        var len = u16be(i + 2);
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { h = u16be(i + 5); w = u16be(i + 7); break; }
        if (len < 2) return null;
        i += 2 + len;
      }
    } else if (tag(0, 6) === 'GIF87a' || tag(0, 6) === 'GIF89a') {
      mime = 'image/gif'; w = u16le(6); h = u16le(8);
    } else if (tag(0, 4) === 'RIFF' && tag(8, 4) === 'WEBP') {
      mime = 'image/webp';
      var t = tag(12, 4);
      if (t === 'VP8 ' && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) { w = u16le(26) & 0x3fff; h = u16le(28) & 0x3fff; }
      else if (t === 'VP8L' && b.length >= 25 && b[20] === 0x2f) { var v = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0; w = (v & 0x3fff) + 1; h = ((v >>> 14) & 0x3fff) + 1; }
      else if (t === 'VP8X' && b.length >= 30) { w = (b[24] | (b[25] << 8) | (b[26] << 16)) + 1; h = (b[27] | (b[28] << 8) | (b[29] << 16)) + 1; }
      else return null;
    } else return null;
    if (!(w >= 1 && h >= 1 && w <= 12000 && h <= 12000 && w * h <= 50e6)) return null;
    return { mime: mime, w: w, h: h };
  };
  // The reason a file cannot be used, or null. file: { size, name } plus the first bytes.
  A.fileError = function (size, bytes) {
    if (!size) return 'That file is empty.';
    if (size > A.MAX_BYTES) return 'Images can be up to 2 MB. This one is ' + (Math.round(size / 1024 / 1024 * 10) / 10) + ' MB.';
    if (!A.sniff(bytes)) return 'That file is not a PNG, JPEG, WebP or GIF image.';
    return null;
  };

  /* ---------------- the agent's reading of an image (rules) ---------------- */
  function hexOf(r, g, b) { return '#' + [r, g, b].map(function (x) { var s = clamp(Math.round(x), 0, 255).toString(16); return s.length < 2 ? '0' + s : s; }).join(''); }
  A.colourName = function (hex) {
    if (!HEX_RE.test(str(hex))) return '';
    var r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn, s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)), hh = 0;
    if (l < 0.18) return 'dark';
    if (l > 0.88) return 'light';
    if (s < 0.14) return 'grey';
    if (d > 0) hh = mx === r ? ((g - b) / d) % 6 : (mx === g ? (b - r) / d + 2 : (r - g) / d + 4);
    hh = (hh * 60 + 360) % 360;
    return hh < 15 || hh >= 345 ? 'red' : hh < 45 ? 'orange' : hh < 70 ? 'yellow' : hh < 165 ? 'green' : hh < 200 ? 'teal' : hh < 255 ? 'blue' : hh < 290 ? 'purple' : 'pink';
  };
  A.orientation = function (w, h) { var r = w / h; return r > 1.08 ? 'landscape' : (r < 0.92 ? 'portrait' : 'square'); };
  // Tags the agent adds from what it can measure. Deterministic from the record's facts.
  A.autoTags = function (rec) {
    var out = [], w = rec.w, h = rec.h, big = Math.max(w, h);
    out.push(A.orientation(w, h));
    out.push(big >= 2000 ? 'high resolution' : big < 600 ? 'small' : 'standard size');
    var c = A.colourName(rec.colour);
    if (c) out.push(c === 'dark' || c === 'light' || c === 'grey' ? c + ' tones' : 'mostly ' + c);
    if (rec.mime === 'image/gif') out.push('may be animated');
    if (rec.mime === 'image/png') out.push('may have a transparent background');
    return out;
  };

  /* ---------------- what the agent flags ---------------- */
  function words(s) { var t = str(s).trim(); return t ? t.split(/\s+/).length : 0; }
  A.expiryDays = function (w, rec) {
    var e = rec && rec.rights && rec.rights.expires;
    if (!e || !YMD_RE.test(e) || !T() || !w || !w.meta) return null;
    var d = T().dayOfYmd(e);
    return d === null || d === undefined ? null : d - T().dayOf(w.meta.tick);
  };
  // Flags for one image: [{ id: 'alt'|'rights'|'expiry', level: 'fail'|'warn', text }]. Built-in illustrations only get alt checks.
  A.flags = function (w, rec) {
    var out = [];
    if (!rec) return out;
    var a = str(rec.alt).trim(), n = words(a);
    if (!a) out.push({ id: 'alt', level: 'fail', text: 'No alt text. Screen readers, and previews with images off, show nothing.' });
    else if (/\.(png|jpe?g|gif|webp|svg)$/i.test(a) || /^(img|image|dsc|screenshot)[-_ ]?\d*$/i.test(a)) out.push({ id: 'alt', level: 'warn', text: 'The alt text looks like a file name. Say what the picture shows.' });
    else if (n < 5) out.push({ id: 'alt', level: 'warn', text: 'The alt text is ' + n + (n === 1 ? ' word' : ' words') + '. Describe the picture in at least 5.' });
    if (rec.source !== 'scene') {
      var holder = str(rec.rights && rec.rights.holder).trim();
      if (!holder) out.push({ id: 'rights', level: 'warn', text: 'No rights holder recorded. Say who owns this picture or where the licence came from.' });
      var d = A.expiryDays(w, rec);
      if (d !== null) {
        var use = A.messagesUsing(w, rec.id).length, where = use ? ' It is used in ' + use + (use === 1 ? ' message.' : ' messages.') : '';
        if (d < 0) out.push({ id: 'expiry', level: 'fail', text: 'The licence ran out ' + (-d) + (d === -1 ? ' day' : ' days') + ' ago.' + where });
        else if (d <= EXPIRY_WARN_DAYS) out.push({ id: 'expiry', level: 'warn', text: 'The licence runs out ' + (d === 0 ? 'today' : 'in ' + d + (d === 1 ? ' day' : ' days')) + '.' + where });
      }
    }
    return out;
  };
  // Images that need a decision: [{ asset, flags }], worst first.
  A.attention = function (w) {
    var out = [];
    A.list(w).forEach(function (r) { var f = A.flags(w, r); if (f.length) out.push({ asset: r, flags: f }); });
    out.sort(function (a, b) { var fa = a.flags.some(function (x) { return x.level === 'fail'; }) ? 0 : 1, fb = b.flags.some(function (x) { return x.level === 'fail'; }) ? 0 : 1; return fa - fb; });
    return out;
  };

  /* ---------------- crop and focal point (D10) ---------------- */
  // The part of the image a placement shows, as fractions of the source: the largest box of the placement's shape, centred on the focal point
  // and kept inside the image. { x, y, w, h } with x + w <= 1 and y + h <= 1.
  A.cropRect = function (rec, ratio, focal) {
    var W = rec.w || 1, H = rec.h || 1, f = focal || rec.focal || { x: 0.5, y: 0.5 }, cw, ch;
    if (W / H > ratio) { ch = H; cw = H * ratio; } else { cw = W; ch = W / ratio; }
    var x = clamp(f.x * W - cw / 2, 0, W - cw), y = clamp(f.y * H - ch / 2, 0, H - ch);
    return { x: x / W, y: y / H, w: cw / W, h: ch / H };
  };
  // Inline style that puts exactly that crop inside a box of the placement's shape (box: position relative, overflow hidden).
  A.cropStyle = function (crop) {
    return { position: 'absolute', maxWidth: 'none', width: round2(100 / crop.w * 100) / 100 + '%', height: round2(100 / crop.h * 100) / 100 + '%',
      left: '-' + round2(crop.x / crop.w * 100) + '%', top: '-' + round2(crop.y / crop.h * 100) + '%' };
  };
  // What the agent says about one placement: [{ level, text }]. focal = the point being tried (may be unsaved).
  A.placementNotes = function (rec, pl, focal) {
    var out = [], f = focal || rec.focal || { x: 0.5, y: 0.5 }, crop = A.cropRect(rec, pl.ratio, f), s = pl.safe;
    var cropPx = Math.round(crop.w * rec.w);
    if (rec.source !== 'scene' && cropPx < pl.minW) out.push({ level: 'warn', text: 'Only ' + cropPx + ' px wide here; ' + pl.minW + ' px stays sharp. It will look soft.' });
    var at = { x: (f.x - crop.x) / crop.w, y: (f.y - crop.y) / crop.h };   // the focal point inside the cropped frame
    if (at.y < s.t) out.push({ level: 'warn', text: 'The focal point is under the app’s top bar. Move it down.' });
    if (at.y > 1 - s.b) out.push({ level: 'warn', text: 'The focal point is under the reply bar. Move it up.' });
    if (at.x > 1 - s.r) out.push({ level: 'warn', text: 'The focal point is where the headline and button sit. Move it left.' });
    if (at.x < s.l) out.push({ level: 'warn', text: 'The focal point is too close to the left edge.' });
    var cut = crop.w < 0.999 ? 'the sides' : (crop.h < 0.999 ? 'the top and bottom' : 'nothing');
    out.push({ level: 'info', text: cut === 'nothing' ? 'Shows the whole picture.' : 'Cuts ' + cut + ' to fit.' });
    return out;
  };

  /* ---------------- browser only: read a File, then add it ---------------- */
  function readBuffer(file) {
    return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(r.result); }; r.onerror = function () { rej(new Error('Could not read that file.')); }; r.readAsArrayBuffer(file); });
  }
  function toBase64(u8) {
    var s = '', CH = 0x8000;
    for (var i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return window.btoa(s);
  }
  function averageColour(dataUrl) {
    return new Promise(function (res) {
      try {
        var im = new window.Image();
        im.onload = function () {
          try {
            var cv = document.createElement('canvas'); cv.width = 16; cv.height = 16;
            var cx = cv.getContext('2d'); cx.drawImage(im, 0, 0, 16, 16);
            var d = cx.getImageData(0, 0, 16, 16).data, r = 0, g = 0, b = 0, n = 0;
            for (var i = 0; i < d.length; i += 4) { if (d[i + 3] < 32) continue; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
            res(n ? hexOf(r / n, g / n, b / n) : '');
          } catch (e) { res(''); }
        };
        im.onerror = function () { res(''); };
        im.src = dataUrl;
      } catch (e) { res(''); }
    });
  }
  // Checks the file, stores the pixels (server in a real workspace, memory in the sample) and logs asset/add.
  // Resolves { ok: true, id } or { ok: false, error }.
  A.upload = function (file) {
    var dispatch = function (rec) { return MC.store.dispatch({ type: 'asset/add', payload: { asset: rec } }) || { ok: false, error: 'No response.' }; };
    if (!file) return Promise.resolve({ ok: false, error: 'Pick an image first.' });
    if (file.size > A.MAX_BYTES) return Promise.resolve({ ok: false, error: A.fileError(file.size, null) });
    return readBuffer(file).then(function (buf) {
      var u8 = new Uint8Array(buf), err = A.fileError(u8.length, u8);
      if (err) return { ok: false, error: err };
      var s = A.sniff(u8), name = str(file.name).replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim().slice(0, 80) || 'Untitled image';
      var real = !!(MC.api && MC.api.isReal && MC.api.isReal());
      var dataUrl = 'data:' + s.mime + ';base64,' + toBase64(u8);
      return averageColour(dataUrl).then(function (colour) {
        var rec = { name: name, mime: s.mime, w: s.w, h: s.h, bytes: u8.length, colour: colour, alt: '', tags: [], rights: { holder: '', expires: '' }, focal: { x: 0.5, y: 0.5 }, remote: '' };
        if (!real) {
          var r0 = dispatch(rec);
          if (r0.ok && r0.created && r0.created[0]) A.mem[r0.created[0]] = dataUrl;
          return r0.ok ? { ok: true, id: r0.created && r0.created[0], sample: true } : { ok: false, error: r0.error };
        }
        return MC.api.post('/api/assets', { name: str(file.name).slice(0, 120), data: dataUrl.slice(dataUrl.indexOf(',') + 1) }).then(function (r) {
          rec.remote = r.url; rec.bytes = r.size || rec.bytes;
          var r1 = dispatch(rec);
          return r1.ok ? { ok: true, id: r1.created && r1.created[0] } : { ok: false, error: r1.error };
        }, function (e) { return { ok: false, error: (e && e.message) || 'The upload did not go through.' }; });
      });
    }, function (e) { return { ok: false, error: (e && e.message) || 'Could not read that file.' }; });
  };

  /* P7B-W4: replace the picture of an image everywhere it is used. Same checks as an upload; the id (and so every use) stays.
     Resolves { ok, id } or { ok: false, error }. The caller shows the affected messages first (MC.cdx.usageMap). */
  A.replaceFile = function (id, file) {
    if (!file) return Promise.resolve({ ok: false, error: 'Pick an image first.' });
    if (file.size > A.MAX_BYTES) return Promise.resolve({ ok: false, error: A.fileError(file.size, null) });
    return readBuffer(file).then(function (buf) {
      var u8 = new Uint8Array(buf), err = A.fileError(u8.length, u8);
      if (err) return { ok: false, error: err };
      var s = A.sniff(u8), real = !!(MC.api && MC.api.isReal && MC.api.isReal()), dataUrl = 'data:' + s.mime + ';base64,' + toBase64(u8);
      return averageColour(dataUrl).then(function (colour) {
        var rec = { id: id, mime: s.mime, w: s.w, h: s.h, bytes: u8.length, colour: colour, remote: '' };
        var w0 = MC.store.getState(), cur = A.get(w0, id), nextVer = ((cur && cur.ver) || 1) + 1;
        function go() {
          var r = MC.store.dispatch({ type: 'asset/replace', payload: { asset: rec, note: str(file.name).slice(0, 80) } }) || { ok: false, error: 'No response.' };
          return r.ok ? { ok: true, id: id } : { ok: false, error: r.error };
        }
        if (!real) { A.mem[id + '@' + nextVer] = dataUrl; var r0 = go(); if (!r0.ok) delete A.mem[id + '@' + nextVer]; else r0.sample = true; return r0; }
        return MC.api.post('/api/assets', { name: str(file.name).slice(0, 120), data: dataUrl.slice(dataUrl.indexOf(',') + 1) }).then(function (r) { rec.remote = r.url; rec.bytes = r.size || rec.bytes; return go(); },
          function (e) { return { ok: false, error: (e && e.message) || 'The upload did not go through.' }; });
      });
    }, function (e) { return { ok: false, error: (e && e.message) || 'Could not read that file.' }; });
  };

  /* ---------------- catalog actions ---------------- */
  function cleanTags(list) {
    var seen = {}, out = [];
    (Array.isArray(list) ? list : []).forEach(function (t) { t = str(t).trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 30); if (t && !seen[t]) { seen[t] = 1; out.push(t); } });
    return out.slice(0, 12);
  }
  function fieldErr(p, full) {
    if (p.name !== undefined && (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 80)) return 'Give the image a name up to 80 characters.';
    if (p.alt !== undefined && (typeof p.alt !== 'string' || p.alt.length > 300)) return 'Alt text is limited to 300 characters.';
    if (p.tags !== undefined && (!Array.isArray(p.tags) || p.tags.length > 12 || p.tags.some(function (t) { return typeof t !== 'string' || t.length > 30; }))) return 'Use up to 12 tags of 30 characters each.';
    if (p.rights !== undefined) {
      if (!isObj(p.rights)) return 'Rights must say who owns the image and when it expires.';
      if (p.rights.holder !== undefined && (typeof p.rights.holder !== 'string' || p.rights.holder.length > 120)) return 'The rights holder is limited to 120 characters.';
      if (p.rights.expires !== undefined && p.rights.expires !== '' && !(typeof p.rights.expires === 'string' && YMD_RE.test(p.rights.expires) && T().dayOfYmd(p.rights.expires) !== null)) return 'Use a real date for the expiry.';
    }
    if (p.focal !== undefined && !(isObj(p.focal) && typeof p.focal.x === 'number' && typeof p.focal.y === 'number' && p.focal.x >= 0 && p.focal.x <= 1 && p.focal.y >= 0 && p.focal.y <= 1)) return 'The focal point must be inside the picture.';
    return null;
  }
  function slicePut(world, rec) {
    var s = A.slice(world), byId = assign({}, s.byId); byId[rec.id] = rec;
    world.assets = { byId: byId, order: s.order.indexOf(rec.id) < 0 ? s.order.concat([rec.id]) : s.order };
  }
  function nextSeq(world) { return C()._h.nextSeq(world); }
  function entity(id) { return id ? { kind: 'asset', id: id } : null; }
  function nm(world, id) { var r = A.get(world, id); return r ? '“' + r.name + '”' : 'an image'; }
  function patchOf(p) {
    var o = {};
    if (p.name !== undefined) o.name = p.name.trim();
    if (p.alt !== undefined) o.alt = p.alt.trim();
    if (p.tags !== undefined) o.tags = cleanTags(p.tags);
    if (p.rights !== undefined) o.rights = p.rights;
    if (p.focal !== undefined) o.focal = { x: round2(p.focal.x), y: round2(p.focal.y) };
    return o;
  }

  function define() {
    var Cat = C();
    if (!Cat || !Cat.define || Cat.get('asset/add')) return;
    Cat.define('asset/add', {
      by: ['user'], label: 'Add image',
      entity: function (p, created) { return entity(created && created[0]); },
      validate: function (world, p) {
        var a = p.asset;
        if (!isObj(a)) return 'Missing image.';
        if (typeof a.name !== 'string' || !a.name.trim()) return 'Give the image a name.';
        if (A.MIMES.indexOf(a.mime) < 0) return 'Images must be PNG, JPEG, WebP or GIF.';
        if (!isInt(a.w) || !isInt(a.h) || a.w < 1 || a.h < 1 || a.w > 12000 || a.h > 12000) return 'The image size is not valid.';
        if (!isInt(a.bytes) || a.bytes < 1 || a.bytes > A.MAX_BYTES) return 'Images can be up to 2 MB.';
        if (a.remote !== undefined && a.remote !== '' && !REMOTE_RE.test(str(a.remote))) return 'The stored address is not valid.';
        if (a.colour !== undefined && a.colour !== '' && !HEX_RE.test(str(a.colour))) return 'The colour is not valid.';
        return fieldErr(a, true);
      },
      reduce: function (world, p, ctx) {
        var a = p.asset, id = 'asset-' + nextSeq(world);
        ctx.created.push(id);
        var rec = { id: id, source: 'upload', name: a.name.trim(), mime: a.mime, w: a.w, h: a.h, bytes: a.bytes, colour: a.colour || '', remote: a.remote || '',
          alt: str(a.alt).trim(), tags: cleanTags(a.tags), rights: { holder: str(a.rights && a.rights.holder).trim(), expires: str(a.rights && a.rights.expires) },
          focal: a.focal ? { x: round2(a.focal.x), y: round2(a.focal.y) } : { x: 0.5, y: 0.5 }, removed: false,
          addedBy: ctx.user ? (ctx.by || 'user') : ctx.origin, addedTick: ctx.tick };
        rec.auto = A.autoTags(rec); rec.autoBy = 'copy';   // the Copy Drafter reads the shape, size and colour
        slicePut(world, rec);
      },
      inverse: function () { return [{ type: 'asset/remove', payload: { id: '$created:0' } }]; },
      describe: function (world, p) { return 'You added the image “' + str(p.asset && p.asset.name) + '”'; }
    });
    Cat.define('asset/update', {
      by: ['user'], label: 'Edit image',
      entity: function (p) { return entity(p.id); },
      validate: function (world, p) {
        var r = A.get(world, p.id);
        if (!r) return 'That image no longer exists.';
        if (r.removed) return 'Removed images can’t be edited.';
        var keys = ['name', 'alt', 'tags', 'rights', 'focal'].filter(function (k) { return p[k] !== undefined; });
        if (!keys.length) return 'Nothing to change.';
        return fieldErr(p);
      },
      reduce: function (world, p) {
        var r = A.get(world, p.id), patch = patchOf(p);
        if (patch.rights) patch.rights = assign({}, r.rights, patch.rights);
        var next = assign({}, r, patch);
        if (JSON.stringify(next) === JSON.stringify(r) && A.slice(world).byId[p.id]) return;
        slicePut(world, next);
      },
      inverse: function (world, p) {
        var r = A.get(world, p.id); if (!r) return [];
        var inv = { id: p.id };
        ['name', 'alt', 'tags', 'rights', 'focal'].forEach(function (k) { if (p[k] !== undefined) inv[k] = JSON.parse(JSON.stringify(r[k])); });
        if (inv.rights) { if (p.rights.holder === undefined) delete inv.rights.holder; if (p.rights.expires === undefined) delete inv.rights.expires; }
        return [{ type: 'asset/update', payload: inv }];
      },
      describe: function (world, p) { return 'You edited the image ' + nm(world, p.id); }
    });
    Cat.define('asset/remove', {
      by: ['user'], label: 'Remove image',
      entity: function (p) { return entity(p.id); },
      validate: function (world, p) {
        var r = A.slice(world).byId[p.id];
        if (!r || r.source === 'scene') return 'That image can’t be removed.';
        if (p.removed === false) return r.removed ? null : 'That image is not removed.';
        if (r.removed) return 'That image is already removed.';
        var n = A.blocksUsing(world, p.id).length;
        return n ? 'This image is used in ' + n + (n === 1 ? ' block' : ' blocks') + '. Swap it out there first.' : null;
      },
      reduce: function (world, p) { var r = A.slice(world).byId[p.id]; slicePut(world, assign({}, r, { removed: p.removed !== false })); },
      inverse: function (world, p) { return [{ type: 'asset/remove', payload: { id: p.id, removed: p.removed === false } }]; },
      describe: function (world, p) { return p.removed === false ? 'You brought back the image ' + nm(world, p.id) : 'You removed the image ' + nm(world, p.id); }
    });
    /* P7B-W4: version replace. The image keeps its id, so every block, message and page that uses it shows the new picture.
       p = { asset: { id, mime, w, h, bytes, colour?, remote? }, note? }. versions[] keeps what each earlier version was. */
    Cat.define('asset/replace', {
      by: ['user'], label: 'Replace image',
      entity: function (p) { return entity(p && p.asset && p.asset.id); },
      validate: function (world, p) {
        var a = p && p.asset, r = a && A.slice(world).byId[a.id];
        if (!r || r.source === 'scene') return 'Only uploaded images can be replaced.';
        if (r.removed) return 'Removed images can’t be replaced.';
        if (A.MIMES.indexOf(a.mime) < 0) return 'Images must be PNG, JPEG, WebP or GIF.';
        if (!isInt(a.w) || !isInt(a.h) || a.w < 1 || a.h < 1 || a.w > 12000 || a.h > 12000) return 'The image size is not valid.';
        if (!isInt(a.bytes) || a.bytes < 1 || a.bytes > A.MAX_BYTES) return 'Images can be up to 2 MB.';
        if (a.remote !== undefined && a.remote !== '' && !REMOTE_RE.test(str(a.remote))) return 'The stored address is not valid.';
        if (a.colour !== undefined && a.colour !== '' && !HEX_RE.test(str(a.colour))) return 'The colour is not valid.';
        if (p.restoreVer !== undefined && !isInt(p.restoreVer)) return 'Unknown version.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var r = A.slice(world).byId[p.asset.id], a = p.asset, ver = p.restoreVer !== undefined ? p.restoreVer : (r.ver || 1) + 1;
        var versions = (r.versions || [{ ver: 1, w: r.w, h: r.h, bytes: r.bytes, mime: r.mime, remote: r.remote, tick: r.addedTick || 0 }]).concat(p.restoreVer !== undefined ? [] : [{ ver: ver, w: a.w, h: a.h, bytes: a.bytes, mime: a.mime, remote: a.remote || '', tick: ctx.tick, note: str(p.note).slice(0, 80) }]);
        var next = assign({}, r, { mime: a.mime, w: a.w, h: a.h, bytes: a.bytes, colour: a.colour || '', remote: a.remote || '', ver: ver, versions: versions.slice(-10) });
        next.auto = A.autoTags(next);
        slicePut(world, next);
      },
      inverse: function (world, p) {
        var r = A.slice(world).byId[p.asset.id];
        return r ? [{ type: 'asset/replace', payload: { asset: { id: r.id, mime: r.mime, w: r.w, h: r.h, bytes: r.bytes, colour: r.colour, remote: r.remote }, restoreVer: r.ver || 1 } }] : [];
      },
      describe: function (world, p) { return p.restoreVer !== undefined ? 'You restored an earlier version of the image ' + nm(world, p.asset.id) : 'You replaced the image ' + nm(world, p.asset.id) + ' everywhere it is used'; }
    });
    /* P7B-W4: tag many images at once. p = { ids, add?: [tag], remove?: [tag] } */
    Cat.define('asset/bulkTag', {
      by: ['user', 'agent:*'], label: 'Tag images',
      entity: function () { return undefined; },
      validate: function (world, p) {
        if (!p || !Array.isArray(p.ids) || !p.ids.length || p.ids.length > 200) return 'Pick up to 200 images.';
        var add = cleanTags(p.add), rem = cleanTags(p.remove);
        if (!add.length && !rem.length) return 'Say which tags to add or remove.';
        for (var i = 0; i < p.ids.length; i++) { var r = A.get(world, p.ids[i]); if (!r || r.removed) return 'An image no longer exists.'; }
        return null;
      },
      reduce: function (world, p) {
        var add = cleanTags(p.add), rem = cleanTags(p.remove);
        p.ids.forEach(function (id) {
          var r = A.get(world, id), tags = (r.tags || []).filter(function (t) { return rem.indexOf(t) < 0; });
          add.forEach(function (t) { if (tags.indexOf(t) < 0) tags.push(t); });
          tags = tags.slice(0, 12);
          if (JSON.stringify(tags) !== JSON.stringify(r.tags || [])) slicePut(world, assign({}, r, { tags: tags }));
        });
      },
      inverse: function (world, p) {
        return p.ids.map(function (id) { var r = A.get(world, id); return { type: 'asset/update', payload: { id: id, tags: JSON.parse(JSON.stringify(r.tags || [])) } }; });
      },
      describe: function (world, p) { return 'You tagged ' + p.ids.length + (p.ids.length === 1 ? ' image' : ' images'); }
    });
    if (Cat.UNDO_TABLE) {
      Cat.UNDO_TABLE['asset/replace'] = ['content', 'puts the earlier picture back everywhere'];
      Cat.UNDO_TABLE['asset/bulkTag'] = ['content', 'restores the previous tags'];
      Cat.UNDO_TABLE['asset/add'] = ['create', 'removes the image'];
      Cat.UNDO_TABLE['asset/update'] = ['content', 'restores the previous details'];
      Cat.UNDO_TABLE['asset/remove'] = ['content', 'brings the image back'];
    }
  }
  define();
})();
