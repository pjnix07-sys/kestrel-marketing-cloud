/* Marketing Cloud - device preview: MC.preview (pure model, merge-token fill, dark-mode simulation, preview check) and
   MC.ui.DevicePreview (the frames and controls). A message's channel output (MC.content.render) is drawn inside neutral,
   generic device frames (no company's chrome or branding) so the designer sees what each customer will see on each device,
   and the preview check (agent) lists what would go wrong, per device, with a suggested fix.
   Everything the check says is computed from the same numbers the frames draw with; nothing is invented and nothing is
   random, so the same message always gives the same preview and the same issues. Pure parts load in Node (tools/preview-test.js). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.ui = MC.ui || {};
  var P = MC.preview = MC.preview || {};
  var DOT = '·', ELL = '…';

  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function has(o, n) { return !!o && typeof o[n] === 'function'; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function CP() { return MC.copy || {}; }
  function chLabel(ch) { return P.CHANNEL_LABEL[ch] || (MC.CH && MC.CH.LABEL && MC.CH.LABEL[ch]) || ch; }

  /* ---------------- channels and devices ---------------- */
  P.CHANNELS = ['email', 'sms', 'push', 'social', 'web', 'inapp', 'directmail', 'landing'];
  P.CHANNEL_LABEL = { email: 'Email', sms: 'SMS', push: 'Push', social: 'Social ads', web: 'Web', inapp: 'In-app', directmail: 'Direct mail', landing: 'Landing page' };
  // In-app and direct mail are not rendered by MC.content (it runs five channels); they are drawn from the web version.
  P.RENDER_AS = { inapp: 'web', directmail: 'web' };
  var PH = { kind: 'phone', w: 390, h: 844 }, TAB = { kind: 'tablet', w: 820, h: 900 };
  function dev(id, label, base, extra) { var o = { id: id, label: label }, k; for (k in base) o[k] = base[k]; for (k in (extra || {})) o[k] = extra[k]; return o; }
  P.DEVICES = {
    email: [dev('phone', 'Phone', PH), dev('tablet', 'Tablet', TAB), dev('desktop', 'Desktop', { kind: 'desktop', w: 1200, h: 760 })],
    sms: [dev('ios', 'iOS-style phone', PH, { style: 'ios' }), dev('android', 'Android-style phone', PH, { style: 'android' })],
    push: [dev('ios', 'iOS-style phone', PH, { style: 'ios' }), dev('android', 'Android-style phone', PH, { style: 'android' })],
    social: [dev('feed-square', 'Phone feed, square', PH, { ratio: 1 }), dev('feed-45', 'Phone feed, 4:5', PH, { ratio: 1.25 }), dev('story', 'Phone story, 9:16', PH),
      dev('desktop', 'Desktop feed', { kind: 'desktop', w: 1200, h: 760 })],
    web: [dev('phone', 'Phone', PH), dev('tablet', 'Tablet', TAB), dev('desktop', 'Desktop', { kind: 'desktop', w: 1280, h: 800 })],
    inapp: [dev('phone', 'Phone', PH), dev('tablet', 'Tablet', TAB)],
    landing: [dev('phone', 'Phone', PH), dev('tablet', 'Tablet', TAB), dev('desktop', 'Desktop', { kind: 'desktop', w: 1280, h: 800 })],
    directmail: [dev('front', 'Postcard front', { kind: 'print', w: 600, h: 400 }), dev('back', 'Postcard back', { kind: 'print', w: 600, h: 400 })]
  };
  // One phone and one desktop by default; everything else lives under "More devices".
  P.SIMPLE = { email: ['phone', 'desktop'], sms: ['ios'], push: ['ios'], social: ['feed-square', 'desktop'], web: ['phone', 'desktop'],
    inapp: ['phone'], landing: ['phone', 'desktop'], directmail: ['front', 'back'] };
  P.devices = function (channel) { return P.DEVICES[channel] || []; };
  P.device = function (channel, id) { var l = P.devices(channel); for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; };
  P.deviceLabel = function (channel, id) { var d = P.device(channel, id); return d ? d.label : id; };

  // Real-ish limits, in characters, as each surface would show them. A surface that cuts text shows an ellipsis.
  P.CAPS = {
    inbox: { phone: { subject: 40, pre: 80 }, tablet: { subject: 52, pre: 70 }, desktop: { subject: 70, pre: 90 } },
    push: { ios: { title: 42, cpl: 38, lock: 4, shade: 2 }, android: { title: 40, cpl: 40, lock: 2, shade: 3 } },
    social: { phone: 90, desktop: 125 },
    sms: { gsm: 160, gsmMulti: 153, ucs: 70, ucsMulti: 67 }
  };
  P.pushBodyCap = function (style, surface) {
    var c = P.CAPS.push[style] || P.CAPS.push.ios;
    return c.cpl * (surface === 'lock' ? c.lock : c.shade);
  };
  // Where the same body stops being readable at all (the expanded view): longer than this is a real problem, not a preview effect.
  P.pushBodyMax = function (style) { return style === 'android' ? 120 : 152; };

  /* ---------------- text helpers ---------------- */
  // cut(text, max) -> { text: shown, cut: bool, hidden: characters not shown }; cuts on a word and adds an ellipsis.
  P.cut = function (text, max) {
    var t = str(text);
    if (!max || t.length <= max) return { text: t, cut: false, hidden: 0 };
    var head = t.slice(0, max - 1), sp = head.lastIndexOf(' ');
    if (sp > max * 0.6) head = head.slice(0, sp);
    head = head.replace(/[\s,;:\-–.]+$/, '');
    return { text: head + ELL, cut: true, hidden: t.length - head.length };
  };
  P.shorten = function (text, max) { var c = P.cut(text, max); return c.cut ? c.text.replace(/…$/, '').replace(/[,;:\-–\s]+$/, '') : c.text; };
  function hash(s) { var h = 5381, t = str(s); for (var i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) >>> 0; return h; }
  P.hash = hash;
  P.shortLink = function (url) {
    var h = hash(url).toString(36);
    while (h.length < 5) h = '0' + h;
    return 'frn.to/' + h.slice(0, 5);
  };

  /* ---------------- merge tokens ---------------- */
  var TOKEN_RE = /\{([a-z_]+)(?:\|([^{}]*))?\}/g;
  var KNOWN = { first_name: 1, product: 1, offer: 1, link: 1 };
  function nameFallback(before) { return /(^|[\s.!?:])(hi|hello|hey)\s+$/i.test(before) ? 'there' : ''; }
  function cap1(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  // fill(text, ctx) -> { text, segs: [{ t, fallback?, token? }], unknown: [names], missing: [names with no fallback written] }
  // ctx = { name, product, offer, link }. A value that is missing uses the token's own fallback ({first_name|there}); with
  // no fallback written the preview falls back the way the send does (and reports the token in `missing`).
  P.fill = function (text, ctx) {
    var s = str(text), c = ctx || {}, segs = [], unknown = [], missing = [], last = 0, m, acc = '';
    var vals = { first_name: str(c.name), product: str(c.product), offer: str(c.offer), link: str(c.link) };
    TOKEN_RE.lastIndex = 0;
    while ((m = TOKEN_RE.exec(s))) {
      if (m.index > last) { var lit = s.slice(last, m.index); segs.push({ t: lit }); acc += lit; }
      last = m.index + m[0].length;
      var name = m[1], fb = m[2];
      if (!KNOWN[name]) { if (unknown.indexOf(name) < 0) unknown.push(name); segs.push({ t: m[0], token: name, unknown: true }); acc += m[0]; continue; }
      var v = vals[name], fallback = false;
      if (!v) {
        fallback = true;
        if (fb !== undefined) v = fb;
        else {
          if (missing.indexOf(name) < 0) missing.push(name);
          if (name === 'first_name') v = nameFallback(acc) || (/(^|[.!?:]\s*)$/.test(acc) ? 'Hey' : 'there');
          else if (name === 'product') v = 'our new-season gear';
          else v = '';
        }
      }
      segs.push({ t: v, token: name, fallback: fallback });
      acc += v;
    }
    if (last < s.length) segs.push({ t: s.slice(last) });
    // tidy: no doubled spaces, no space before punctuation, a sentence starting with a token starts with a capital
    for (var i = 0; i < segs.length; i++) {
      var sg = segs[i], prev = segs[i - 1], nxt = segs[i + 1];
      if (sg.t === '' && prev && nxt && /\s$/.test(prev.t) && /^[\s.,!?;:]/.test(nxt.t)) prev.t = prev.t.replace(/\s+$/, '');
      if (prev && /\s$/.test(prev.t) && /^\s/.test(sg.t)) sg.t = sg.t.replace(/^\s+/, '');
      if (/^[.,!?;:]/.test(sg.t) && prev) prev.t = prev.t.replace(/\s+$/, '');
    }
    var first = segs.filter(function (x) { return x.t !== ''; })[0];
    if (first && first.token && !first.unknown) first.t = cap1(first.t);
    var out = segs.map(function (x) { return x.t; }).join('').replace(/[ \t]{2,}/g, ' ').replace(/^\s+/, '').replace(/\s+$/, '');
    return { text: out, segs: segs.filter(function (x) { return x.t !== ''; }), unknown: unknown, missing: missing };
  };

  /* ---------------- people to preview as ---------------- */
  P.SAMPLE = { id: 'sam', label: 'Sam (sample person)', name: 'Sam' };
  P.NO_NAME = { id: 'none', label: 'Someone with no first name on file', name: '' };
  P.LONG_NAME = { id: 'long', label: 'Longest first name (stress test)', name: (MC.copy && MC.copy.LONG_NAME) || 'Maximilian-Alexander' };
  // people(world) -> sample people first, then up to `max` audience members (first name only; never an email or phone).
  P.people = function (w, max) {
    var out = [P.SAMPLE, P.NO_NAME, P.LONG_NAME], pr = w && w.profiles, n = pr && pr.n ? Math.min(pr.n, max || 8) : 0;
    for (var i = 0; i < n; i++) {
      var nm = str(pr.name && pr.name[i]).split(' ')[0];
      if (nm) out.push({ id: 'p' + i, label: nm + ' (audience member)', name: nm, idx: i });
    }
    // Phase 5 lane L: members of audiences that a message's rules name, so the rules can be seen working
    var xs = (P.extraPeople && P.extraPeople.list) || [];
    xs.forEach(function (x) { if (pr && x.idx < pr.n && !out.some(function (o) { return o.idx === x.idx; })) out.push({ id: 'p' + x.idx, label: str(pr.name[x.idx]).split(' ')[0] + ' (' + x.label + ')', name: str(pr.name[x.idx]).split(' ')[0], idx: x.idx }); });
    return out;
  };
  P.extraPeople = { list: [] };   // set by the preview before it asks for people (see DevicePreview)
  P.person = function (w, id) {
    var list = P.people(w, 40);
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return P.SAMPLE;
  };

  /* ---------------- colour: contrast and the dark-mode simulation ---------------- */
  function hex(c) {
    var t = str(c).replace('#', '');
    if (t.length === 3) t = t.charAt(0) + t.charAt(0) + t.charAt(1) + t.charAt(1) + t.charAt(2) + t.charAt(2);
    var n = parseInt(t, 16);
    return isNaN(n) ? [0, 0, 0] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function toHex(r) { return '#' + r.map(function (v) { v = Math.max(0, Math.min(255, Math.round(v))); return (v < 16 ? '0' : '') + v.toString(16); }).join(''); }
  function lum(c) {
    var r = hex(c).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * r[0] + 0.7152 * r[1] + 0.0722 * r[2];
  }
  P.contrast = function (a, b) { var x = lum(a), y = lum(b), hi = Math.max(x, y), lo = Math.min(x, y); return (hi + 0.05) / (lo + 0.05); };
  function hsl(c) {
    var r = hex(c).map(function (v) { return v / 255; }), mx = Math.max(r[0], r[1], r[2]), mn = Math.min(r[0], r[1], r[2]), l = (mx + mn) / 2, d = mx - mn, hh = 0, s = 0;
    if (d) {
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      hh = mx === r[0] ? (r[1] - r[2]) / d + (r[1] < r[2] ? 6 : 0) : mx === r[1] ? (r[2] - r[0]) / d + 2 : (r[0] - r[1]) / d + 4;
      hh /= 6;
    }
    return [hh, s, l];
  }
  function fromHsl(h0, s, l) {
    function f(p, q, t) { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; }
    if (!s) return toHex([l * 255, l * 255, l * 255]);
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    return toHex([f(p, q, h0 + 1 / 3) * 255, f(p, q, h0) * 255, f(p, q, h0 - 1 / 3) * 255]);
  }
  function lightness(c) { return hsl(c)[2]; }
  // A typical dark-mode client inverts the lightness of near-white and near-black colours (and the text on them) and leaves
  // mid-tone brand colours alone. That is exactly why a mid-tone heading or logo can end up unreadable on the dark ground.
  function invert(c) { var x = hsl(c); return fromHsl(x[0], x[1] * 0.85, Math.max(0.07, Math.min(0.93, 1 - x[2]))); }
  function neutralEnd(c) { var l = lightness(c); return l > 0.85 || l < 0.15; }
  P.darkColor = function (c) { return neutralEnd(c) ? invert(c) : c; };
  // A foreground/background pair: inverted together when the background is near-white or near-black, left alone when it is mid-tone.
  P.darkPair = function (fg, bg) { return neutralEnd(bg) ? { fg: invert(fg), bg: invert(bg) } : { fg: fg, bg: bg }; };
  function blend(a, b, t) { var x = hex(a), y = hex(b); return toHex([x[0] * t + y[0] * (1 - t), x[1] * t + y[1] * (1 - t), x[2] * t + y[2] * (1 - t)]); }
  P.blend = blend;

  P.THEME = { bg: '#FFFFFF', text: '#112019', heading: '#112019', link: null, cta: { bg: '#1F5C46', text: '#FFFFFF' },
    logo: { tone: 'dark', transparent: true, hasDarkVersion: true }, footerBg: '#F4F6F0' };
  // colours(model, mode) -> every colour the email draws with, as the client would show it in `mode`.
  P.colours = function (theme, mode) {
    var t = theme || P.THEME, light = mode !== 'dark';
    var bg = t.bg || P.THEME.bg, text = t.text || P.THEME.text, heading = t.heading || text, cta = t.cta || P.THEME.cta;
    var o = { bg: bg, text: text, heading: heading, link: t.link || null, ctaBg: cta.bg, ctaText: cta.text, footerBg: t.footerBg || P.THEME.footerBg, panel: '#F4F6F0' };
    if (!light) {
      var page = P.darkPair(text, bg);
      o.bg = page.bg; o.text = page.fg;
      o.heading = neutralEnd(bg) ? P.darkColor(heading) : heading;
      o.link = t.link ? (neutralEnd(bg) ? P.darkColor(t.link) : t.link) : null;
      var cp = P.darkPair(cta.text, cta.bg); o.ctaBg = cp.bg; o.ctaText = cp.fg;
      o.footerBg = neutralEnd(o.footerBg) ? invert(o.footerBg) : o.footerBg;
      o.panel = invert('#F4F6F0');
    }
    o.muted = blend(o.text, o.bg, 0.72);
    return o;
  };

  /* ---------------- the model: one message, one channel, one person ---------------- */
  var TEXT_FIELDS = ['subject', 'preheader', 'headline', 'body', 'cta', 'sms', 'pushTitle', 'pushBody', 'socialText', 'socialHeadline', 'alt'];
  function productName(id) { var p = id && CP().productOf ? CP().productOf(id) : null; return p ? p.name : ''; }

  // model(world, spec) -> the thing every frame draws and the check reads.
  // spec: { messageId | variant | fields, channel, campaignId, personId, theme, image: {fluid, width, transparent}, footer: {unsubscribe},
  //         requireUtm, pageId (landing) }. `fields` are the channel render's fields with merge tokens intact.
  P.model = function (w, spec) {
    spec = spec || {};
    var ch = spec.channel || (spec.variant && spec.variant.channel) || 'email', K = MC.content;
    var base = P.RENDER_AS[ch] || ch, fields = spec.fields, offer = spec.offer, productId = spec.productId, error = null, render = null, variant = spec.variant || null;
    if (ch === 'landing') return landingModel(w, spec);
    if (!fields && variant) { fields = variant.fields; offer = variant.offer; productId = variant.productId; }
    if (!fields && spec.messageId && K && has(K, 'render')) {
      // Phase 5 lane L: the chosen person's dynamic-content rules and the chosen language decide the blocks
      var ropts = spec.campaignId ? { campaignId: spec.campaignId } : {};
      if (spec.locale) ropts.locale = spec.locale;
      try { render = MC.personalise && has(MC.personalise, 'render') ? MC.personalise.render(w, spec.messageId, base, ropts, spec.person || P.person(w, spec.personId || 'sam')) : K.render(w, spec.messageId, base, ropts); } catch (e) { render = { error: String((e && e.message) || e) }; }
      if (render.error) error = render.error; else { fields = render.fields; offer = render.offer; productId = render.productId; }
    }
    if (!fields) fields = {};
    var person = spec.person || P.person(w, spec.personId || 'sam');
    var prod = productName(productId), offerText = (CP().OFFER_TEXT && CP().OFFER_TEXT[offer || 'none']) || '';
    var linkRaw = str(fields.link);
    var ctx = { name: person.name, product: prod, offer: offerText, link: linkRaw };
    var T5 = MC.templates, msg5 = spec.messageId && K && has(K, 'message') ? K.message(w, spec.messageId) : null;
    var m = { rules: render && render.rules || null, locale: spec.locale || null, layoutSpec: T5 && msg5 ? T5.layoutSpec(w, msg5) : null, footerInfo: T5 && has(T5, 'footer') ? T5.footer(w) : null,
      channel: ch, base: base, messageId: spec.messageId || (variant && variant.messageId) || null, variantId: variant ? variant.id : null,
      campaignId: spec.campaignId || (variant && variant.campaignId) || null, error: error, person: person, fields: fields, offer: offer || 'none', productId: productId || null,
      text: {}, unknown: [], missing: [], theme: assignDeep(P.THEME, spec.theme), footer: { unsubscribe: !(spec.footer && spec.footer.unsubscribe === false) },
      requireUtm: !!spec.requireUtm, variant: variant, brand: { name: 'Fernway Outfitters', short: 'Fernway', email: 'hello@fernway.co' }, world: w || null };
    var brandLogo = w && w.guardrails && w.guardrails.brand && w.guardrails.brand.logo;
    if (isObj(brandLogo)) m.theme.logo = assignDeep(m.theme.logo, brandLogo);
    if (spec.logo) m.theme.logo = assignDeep(m.theme.logo, spec.logo);
    var short = null;
    if (base === 'sms' && linkRaw) short = P.shortLink(linkRaw);
    TEXT_FIELDS.forEach(function (k) {
      if (fields[k] === undefined) return;
      var c2 = k === 'sms' && short ? { name: ctx.name, product: ctx.product, offer: ctx.offer, link: short } : ctx;
      var r = P.fill(fields[k], c2);
      m.text[k] = r;
      r.unknown.forEach(function (x) { if (m.unknown.indexOf(x) < 0) m.unknown.push(x); });
      r.missing.forEach(function (x) { if (m.missing.indexOf(x) < 0) m.missing.push(x + ' (' + k + ')'); });
    });
    m.image = fields.imageId ? { imageId: fields.imageId, alt: str(fields.alt).trim(), fluid: !(spec.image && spec.image.fluid === false), width: spec.image && spec.image.width || null,
      transparent: !!(spec.image && spec.image.transparent) } : null;
    m.link = { raw: linkRaw, short: short, url: linkRaw ? (/^https?:/.test(linkRaw) ? linkRaw : 'https://' + linkRaw) : '' };
    if (base === 'sms') {
      var txt = m.text.sms ? m.text.sms.text : '', info = has(CP(), 'smsInfo') ? CP().smsInfo(txt) : { encoding: 'GSM-7', units: txt.length, perSegment: 160, multiPer: 153, segments: Math.ceil(txt.length / 160) || 1, odd: [] };
      var uc = MC.sim && MC.sim.CONST && MC.sim.CONST.unitCost && MC.sim.CONST.unitCost.sms;
      m.sms = { text: txt, info: info, link: short, savedChars: short && linkRaw ? Math.max(0, linkRaw.length - short.length) : 0,
        stop: /\bSTOP\b/i.test(txt), unitCost: typeof uc === 'number' ? uc : null };
    }
    if (variant && MC.links && has(MC.links, 'tagged') && w) {
      try { m.utm = { url: MC.links.tagged(w, variant), ok: has(MC.links, 'hasUtm') ? MC.links.hasUtm(MC.links.tagged(w, variant)) : true }; } catch (e) { m.utm = null; }
    } else if (linkRaw) {
      m.utm = { url: m.link.url, ok: has(MC.links || {}, 'hasUtm') ? MC.links.hasUtm(m.link.url) : /utm_source=/.test(linkRaw) && /utm_medium=/.test(linkRaw) && /utm_campaign=/.test(linkRaw) };
    }
    return m;
  };
  function assignDeep(a, b) {
    var o = {}, k;
    for (k in a) o[k] = isObj(a[k]) ? assignDeep(a[k], null) : a[k];
    if (b) for (k in b) o[k] = isObj(b[k]) && isObj(o[k]) ? assignDeep(o[k], b[k]) : b[k];
    return o;
  }

  function landingModel(w, spec) {
    var LP = MC.landing, page = spec.page || (LP && spec.pageId && has(LP, 'page') ? LP.page(w, spec.pageId) : null);
    var person = spec.person || P.person(w, spec.personId || 'sam');
    var m = { channel: 'landing', base: 'landing', page: page, error: page ? null : 'That page no longer exists.', person: person, fields: {}, text: {}, unknown: [], missing: [],
      theme: assignDeep(P.THEME, spec.theme), footer: { unsubscribe: true }, brand: { name: 'Fernway Outfitters', short: 'Fernway', email: 'hello@fernway.co' }, world: w || null, requireUtm: false };
    if (page) {
      var hero = (page.blocks || []).filter(function (b) { return b.type === 'hero'; })[0];
      m.hero = hero || null;
      m.image = null;
    }
    return m;
  }

  /* ---------------- layout estimates (the same numbers the frames use) ---------------- */
  function cpl(fontPx, width) { return Math.max(8, Math.floor(width / (fontPx * 0.52))); }
  function lines(text, fontPx, width) { var t = str(text); return t ? Math.max(1, Math.ceil(t.length / cpl(fontPx, width))) : 0; }
  P.layout = {};
  // Email as the reader opens it: width of the message, and where the button lands against the first screen.
  P.layout.email = function (m, d) {
    var phone = d.kind === 'phone', cw = phone ? d.w : (d.kind === 'tablet' ? 520 : 600), pad = phone ? 20 : 32;
    var heroMode = m.layoutSpec ? m.layoutSpec.hero : 'full';
    var imgH = m.image && heroMode !== 'none' ? Math.round((heroMode === 'inset' ? cw - 2 * pad : cw) / 1.6) : 0, hf = phone ? 24 : 28;
    var head = m.text.headline ? m.text.headline.text : '', body = m.text.body ? m.text.body.text : '';
    var subj = m.text.subject ? m.text.subject.text : '';
    var top = phone ? 28 + lines(subj, 22, d.w - 40) * 27 + 14 + 62 : 0;      // subject block and sender row scroll with the message
    var y = top + 56 + imgH + 24 + lines(head, hf, cw - 2 * pad) * Math.round(hf * 1.2) + 12 + lines(body, 16, cw - 2 * pad) * 24 + 20;
    var viewport = d.h - 44 - 52 - 28;   // status bar, client toolbar, home bar
    return { width: cw, pad: pad, imgH: imgH, ctaTop: y, ctaBottom: y + 48, fold: viewport, below: phone && y + 48 > viewport };
  };
  // Web hero, in-app card and landing hero: the button against the first screen of a phone.
  P.layout.hero = function (m, d, o) {
    var phone = d.kind === 'phone', cw = d.w - 2 * 20, imgH = (m.image || (o && o.image)) ? Math.round(d.w / 1.6) : 0;
    var head = (o && o.headline) || (m.text.socialHeadline ? m.text.socialHeadline.text : ''), sub = (o && o.sub) || (m.text.socialText ? m.text.socialText.text : '');
    var y = 56 + imgH + 24 + lines(head, 28, cw) * 34 + 10 + lines(sub, 16, cw) * 24 + 20;
    var viewport = d.h - 44 - 56 - 28;
    return { ctaTop: y, ctaBottom: y + 48, fold: viewport, below: phone && y + 48 > viewport };
  };

  /* ---------------- the preview check (agent) ---------------- */
  // An issue: { id, severity: 'fix'|'note', device: id|'all', deviceLabel, kind: phone|tablet|desktop|print|'all', channel, title, detail, fix: { text, field?, value? } }
  function issue(m, d, id, severity, title, detail, fix) {
    return { id: id, severity: severity, device: d ? d.id : 'all', deviceLabel: d ? d.label : 'every device', kind: d ? d.kind : 'all', channel: m.channel,
      title: title, detail: detail, fix: fix || null };
  }
  function checkDevice(m, d, o) {
    var out = [], ch = m.base, T = m.text, f = m.fields, cap, c;
    function txt(k) { return T[k] ? T[k].text : ''; }
    if (ch === 'email') {
      cap = P.CAPS.inbox[d.kind] || P.CAPS.inbox.desktop;
      c = P.cut(txt('subject'), cap.subject);
      if (c.cut) out.push(issue(m, d, 'subject-cut', 'fix', 'Subject is cut off on ' + d.label.toLowerCase(), 'The inbox shows “' + c.text + '”; ' + plural(c.hidden, 'character') + ' are hidden.',
        { text: 'Put the point in the first ' + cap.subject + ' characters: “' + P.shorten(txt('subject'), cap.subject) + '”.', field: 'subject', value: P.shorten(txt('subject'), cap.subject) }));
      c = P.cut(txt('preheader'), cap.pre);
      if (c.cut) out.push(issue(m, d, 'preheader-cut', 'fix', 'Preheader is cut off on ' + d.label.toLowerCase(), 'The inbox shows “' + c.text + '”.',
        { text: 'Shorten the preheader to ' + cap.pre + ' characters or fewer.', field: 'preheader', value: P.shorten(txt('preheader'), cap.pre) }));
      var lay = P.layout.email(m, d);
      if (d.kind === 'phone' && lay.below && m.fields.cta) out.push(issue(m, d, 'cta-fold', 'fix', 'The button is below the first screen on phone', 'On a phone the “' + txt('cta') + '” button starts about ' + (lay.ctaTop - lay.fold > 0 ? (lay.ctaBottom - lay.fold) + ' px below' : 'at') + ' the bottom of the first screen.',
        { text: 'Shorten the body or use a shorter image so the button shows without scrolling.', field: 'body' }));
      if (m.image && m.image.fluid === false && m.image.width && m.image.width > lay.width) out.push(issue(m, d, 'image-wide', 'fix', 'Image is wider than the screen on ' + d.label.toLowerCase(),
        'The image is ' + m.image.width + ' px wide and the message is ' + lay.width + ' px wide, so people scroll sideways.', { text: 'Set the image to fill the width (max-width 100%) or export it at ' + lay.width + ' px.' }));
      if (!m.footer.unsubscribe && d.id === 'desktop') out.push(issue(m, null, 'unsubscribe', 'fix', 'No unsubscribe link', 'The footer has no unsubscribe link. Email without one is likely to be blocked and breaks consent rules.',
        { text: 'Add the unsubscribe and manage-preferences links to the footer.' }));
    } else if (ch === 'sms') {
      if (d === o.devices[0]) {
        var s = m.sms.info;
        if (s.segments > 1) out.push(issue(m, null, 'sms-segments', 'fix', 'The text is ' + s.segments + ' segments', plural(m.sms.text.length, 'character') + ' as ' + s.encoding + '; each message holds ' + s.perSegment + ' (' + s.multiPer + ' once it is split), and you pay for every segment.',
          { text: 'Cut it to ' + s.perSegment + ' characters or fewer to send one segment.', field: 'sms', value: P.shorten(m.sms.text, s.perSegment - 24) + ' Reply STOP to opt out.' }));
        if (s.encoding !== 'GSM-7' && s.odd && s.odd.length) out.push(issue(m, null, 'sms-unicode', 'fix', 'Special characters switch the text to Unicode', 'The characters ' + s.odd.map(function (x) { return '“' + x + '”'; }).join(' ') + ' force Unicode, so one segment holds ' + s.perSegment + ' instead of 160.',
          { text: 'Replace them with plain characters (straight quotes, a hyphen, no emoji).' }));
        if (!m.sms.stop) out.push(issue(m, null, 'stop', 'fix', 'No opt-out line', 'Marketing texts must say how to stop them. This one has no “Reply STOP”.', { text: 'Add “Reply STOP to opt out.” at the end.', field: 'sms' }));
      }
    } else if (ch === 'push') {
      var pc = P.CAPS.push[d.style] || P.CAPS.push.ios;
      c = P.cut(txt('pushTitle'), pc.title);
      if (c.cut) out.push(issue(m, d, 'push-title-cut', 'fix', 'Title is cut off on ' + d.label, 'It shows “' + c.text + '”.', { text: 'Keep the title to ' + pc.title + ' characters.', field: 'pushTitle', value: P.shorten(txt('pushTitle'), pc.title) }));
      var mx = P.pushBodyMax(d.style);
      c = P.cut(txt('pushBody'), mx);
      if (c.cut) out.push(issue(m, d, 'push-body-cut', 'fix', 'Body is cut off on ' + d.label, 'Even expanded it shows “' + c.text + '”.', { text: 'Keep the body to ' + mx + ' characters.', field: 'pushBody', value: P.shorten(txt('pushBody'), mx) }));
    } else if (ch === 'social') {
      c = P.cut(txt('socialHeadline'), 40);
      if (c.cut) out.push(issue(m, d, 'headline-cut', 'fix', 'Headline is cut off on ' + d.label.toLowerCase(), 'It shows “' + c.text + '”.', { text: 'Keep the headline to 40 characters.', field: 'socialHeadline', value: P.shorten(txt('socialHeadline'), 40) }));
      if (d.id === 'story' && !m.image) out.push(issue(m, d, 'story-image', 'fix', 'A story needs an image', 'Stories are full-screen pictures; without one the placement is blank.', { text: 'Add an image block to this message.' }));
    } else if (ch === 'web' || ch === 'inapp') {
      var hl = P.layout.hero(m, d);
      if (d.kind === 'phone' && hl.below && m.fields.cta) out.push(issue(m, d, 'cta-fold', 'fix', 'The button is below the first screen on phone', 'The “' + txt('cta') + '” button starts below the first screen.', { text: 'Shorten the text or use a shorter image.' }));
      if (m.image && m.image.fluid === false && m.image.width && m.image.width > d.w) out.push(issue(m, d, 'image-wide', 'fix', 'Image is wider than the screen on ' + d.label.toLowerCase(), 'It is ' + m.image.width + ' px wide on a ' + d.w + ' px screen.', { text: 'Make the image fluid (max-width 100%).' }));
    } else if (ch === 'landing' && m.page) {
      var hr = m.hero;
      if (hr && d.kind === 'phone') {
        var l2 = P.layout.hero(m, d, { headline: hr.headline, sub: hr.sub, image: false });
        if (l2.below && hr.cta && hr.cta.label) out.push(issue(m, d, 'cta-fold', 'fix', 'The hero button is below the first screen on phone', 'The “' + hr.cta.label + '” button starts below the first screen.', { text: 'Shorten the hero headline or text.' }));
      }
    }
    return out;
  }
  // Checks that do not depend on a device (one entry, not one per frame).
  function checkShared(m, o) {
    var out = [], ch = m.base, T = m.text;
    if (m.error) return [issue(m, null, 'render-error', 'fix', 'This version could not be built', m.error, { text: 'Fix the message, then check again.' })];
    if ((ch === 'email' || ch === 'social' || ch === 'web' || ch === 'inapp') && m.image && !m.image.alt) out.push(issue(m, null, 'alt-missing', 'fix', 'The image has no alt text', 'With images off (the default in many email apps) people see an empty box, and screen readers say nothing.',
      { text: 'Write a short description of the picture, for example “' + (CP().imageById && CP().imageById(m.image.imageId) ? CP().imageById(m.image.imageId).alt : 'Describe what the picture shows') + '”.', field: 'alt' }));
    if (m.image && m.image.alt && m.image.alt.length > 125) out.push(issue(m, null, 'alt-long', 'note', 'Alt text is long', 'Alt text over 125 characters is often cut off by screen readers.', { text: 'Shorten the alt text to a sentence.', field: 'alt', value: P.shorten(m.image.alt, 125) }));
    if (m.unknown.length) out.push(issue(m, null, 'merge-token', 'fix', 'A merge token will not be filled', 'There is no field called ' + m.unknown.map(function (x) { return '{' + x + '}'; }).join(', ') + ', so people would see it as written.',
      { text: 'Use one of {first_name}, {product}, {offer} or {link}, or remove it.' }));
    else if (m.missing.length && m.person && m.person.id !== 'sam' && (m.person.name === '' || m.missing.some(function (x) { return !/first_name/.test(x); }))) out.push(issue(m, null, 'merge-fallback', 'fix', 'A merge token has no fallback', 'For ' + m.person.label.toLowerCase() + ' ' + m.missing.join(', ') + ' is empty, so the send picks a fallback for you.',
      { text: 'Write the fallback in the token, for example {first_name|there}.' }));
    var link = m.link && m.link.raw;
    if (link && m.utm && m.utm.ok === false && (m.variant || m.requireUtm)) out.push(issue(m, null, 'utm', 'fix', 'The link has no tracking tags', 'Without utm_source, utm_medium and utm_campaign, results for this link cannot be told apart in analytics.',
      { text: 'Add tags in Links so every send is tagged: ' + MC.preview.utmHint(m) }));
    if (ch === 'email') {
      var th = P.colours(m.theme, 'dark'), tl = P.colours(m.theme, 'light'), pairs = [['Headline', 'heading', 3], ['Text', 'text', 4.5], ['Links', 'link', 4.5], ['Button', 'cta', 4.5]];
      pairs.forEach(function (pr) {
        function ratio(c) { return pr[1] === 'cta' ? P.contrast(c.ctaText, c.ctaBg) : (c[pr[1]] ? P.contrast(c[pr[1]], c.bg) : 99); }
        var rd = ratio(th), rl = ratio(tl);
        if (rd < pr[2]) out.push(issue(m, null, 'contrast-dark', 'fix', pr[0] + ' is hard to read in dark mode', 'In dark mode the ' + pr[0].toLowerCase() + ' colour has a contrast of ' + (Math.round(rd * 10) / 10) + ':1 against the dark ground (it needs ' + pr[2] + ':1).',
          { text: 'Use a lighter shade for this colour in dark mode (prefers-color-scheme), or keep it neutral so the client can invert it.' }));
        if (rl < pr[2]) out.push(issue(m, null, 'contrast-light', 'fix', pr[0] + ' is hard to read', 'The ' + pr[0].toLowerCase() + ' colour has a contrast of ' + (Math.round(rl * 10) / 10) + ':1 (it needs ' + pr[2] + ':1).', { text: 'Use a darker colour for this text.' }));
      });
      var lg = m.theme.logo;
      if (lg && lg.transparent && lg.tone === 'dark' && !lg.hasDarkVersion) out.push(issue(m, null, 'logo-vanishes', 'fix', 'The logo disappears in dark mode', 'The logo is dark artwork on a transparent background; on a dark ground it cannot be seen.',
        { text: 'Add a light version of the logo, or give the logo a light background.' }));
      if (lg && lg.transparent && lg.tone === 'light' && lg.hasDarkVersion === false) out.push(issue(m, null, 'logo-vanishes', 'fix', 'The logo disappears on a light background', 'The logo is light artwork on a transparent background.', { text: 'Add a dark version of the logo.' }));
      if (m.image && m.image.transparent) out.push(issue(m, null, 'image-dark', 'fix', 'The image may vanish in dark mode', 'A transparent image with dark detail sits on the dark ground in dark mode.', { text: 'Give the image a solid or light background.' }));
    }
    return out;
  }
  P.utmHint = function (m) {
    var ch = m.base, med = MC.links && MC.links.MEDIUM && MC.links.MEDIUM[ch] || ch;
    return 'utm_source=' + ch + '&utm_medium=' + med + '&utm_campaign=' + (m.campaignId || 'campaign');
  };

  // check(model, opts) -> { issues, byDevice, fixes, devices }; opts.devices limits the devices (ids), default every device of the channel.
  P.check = function (m, opts) {
    opts = opts || {};
    var all = P.devices(m.channel), list = opts.devices ? all.filter(function (d) { return opts.devices.indexOf(d.id) >= 0; }) : all;
    var o = { devices: list }, issues = checkShared(m, o), byDevice = {};
    if (!m.error) list.forEach(function (d) { checkDevice(m, d, o).forEach(function (x) { issues.push(x); }); });
    var seen = {};
    issues = issues.filter(function (x) { var k = x.id + '|' + x.device; if (seen[k]) return false; seen[k] = 1; return true; });
    list.forEach(function (d) { byDevice[d.id] = issues.filter(function (x) { return x.device === d.id || x.device === 'all'; }); });
    return { issues: issues, byDevice: byDevice, devices: list.map(function (d) { return d.id; }),
      fixes: issues.filter(function (x) { return x.severity === 'fix'; }).length };
  };
  // forDevice(result, deviceId) -> { fixes: [issue], notes: [issue], text } e.g. "3 things to fix on phone"
  P.forDevice = function (res, channel, id) {
    var d = P.device(channel, id), list = (res.byDevice && res.byDevice[id]) || [], fixes = list.filter(function (x) { return x.severity === 'fix'; });
    var where = d ? d.label.toLowerCase() : id;
    return { fixes: fixes, notes: list.filter(function (x) { return x.severity !== 'fix'; }), text: fixes.length ? plural(fixes.length, 'thing') + ' to fix on ' + where : 'Nothing to fix on ' + where };
  };
  // Distinct issues per device kind: "3 things to fix on phone" across every phone frame.
  P.forKind = function (res, kind) {
    var seen = {}, out = [];
    res.issues.forEach(function (x) { if (x.severity === 'fix' && (x.kind === kind || x.kind === 'all') && !seen[x.id]) { seen[x.id] = 1; out.push(x); } });
    return { fixes: out, text: out.length ? plural(out.length, 'thing') + ' to fix on ' + kind : 'Nothing to fix on ' + kind };
  };

  // Campaign readiness hook: every live message version of a campaign, checked on every device.
  // Same shape as MC.links.check: { ok, summary, evidence, total, failing: [{variantId, channel, name, issues}] }.
  P.checkCampaign = function (w, cid) {
    var vs = (w && w.variants && w.variants.byId) || {}, rows = [], bad = [];
    Object.keys(vs).sort().forEach(function (id) {
      var v = vs[id];
      if (v.campaignId !== cid || v.status === 'retired' || !P.RENDER_AS[v.channel] && !P.DEVICES[v.channel]) return;
      var res = P.check(P.model(w, { variant: v, channel: v.channel, campaignId: cid }));
      var row = { variantId: id, name: v.name, channel: v.channel, fixes: res.fixes, issues: res.issues.filter(function (x) { return x.severity === 'fix'; }) };
      rows.push(row);
      if (row.fixes) bad.push(row);
    });
    var ok = rows.length > 0 && !bad.length, summary, evidence;
    if (!rows.length) { summary = 'There are no messages to preview yet.'; evidence = ''; }
    else if (ok) { summary = 'Every message looks right on every device.'; evidence = 'Checked ' + plural(rows.length, 'message') + ' on every device, light and dark: no cut-off text, no missing alt text, no opt-out or tracking gaps.'; }
    else {
      var n = bad.reduce(function (a, r) { return a + r.fixes; }, 0);
      summary = plural(n, 'thing') + ' to fix in ' + plural(bad.length, 'message') + '.';
      evidence = bad.slice(0, 3).map(function (r) { return chLabel(r.channel) + ' ' + r.name + ': ' + r.issues[0].title + '.'; }).join(' ');
    }
    return { campaignId: cid, ok: ok, total: rows.length, passing: rows.length - bad.length, rows: rows, failing: bad, summary: summary, evidence: evidence, text: summary, detail: summary };
  };
  // Optional hook: a launch module that lets other modules add readiness checks gets this one under "creative".
  if (MC.launch && has(MC.launch, 'registerCheck')) { try { MC.launch.registerCheck('creative', P.checkCampaign); } catch (e) { /* the hook is optional */ } }

  // Variants a proposal would create or change, for the compact preview in Approvals: [{ channel, fields, offer, productId, campaignId, name }]
  P.variantsOfProposal = function (pr) {
    var out = [];
    ((pr && pr.actions) || []).forEach(function (a) {
      var v = a && a.payload && a.payload.variant;
      if (a && a.type === 'variant/create' && v && v.channel && v.fields) out.push(v);
    });
    return out;
  };

  /* ======================= frames (pure: model + device + options -> React element) ======================= */
  function h() { return MC.html.apply(null, arguments); }
  function sceneEl(m, style, titleOverride) {
    var S = MC.ui && MC.ui.Scene;
    if (!m.image || !S) return null;
    return h`<${S} imageId=${m.image.imageId} title=${titleOverride || m.image.alt || 'Image'} style=${style} />`;
  }
  // Text with merge-token fallbacks marked (a dotted underline and a title that says why).
  function T(r, key) {
    if (!r) return null;
    return r.segs.map(function (s, i) {
      if (s.unknown) return h`<mark key=${i} className="dp-bad" title="This token will not be filled">${s.t}</mark>`;
      if (s.fallback) return h`<mark key=${i} className="dp-fb" title=${'No ' + s.token.replace(/_/g, ' ') + ' on file: the fallback is used'}>${s.t}</mark>`;
      return h`<span key=${i}>${s.t}</span>`;
    });
  }
  // P7B-W4: body text with "- item", "1. item" and "| a | b |" lines, as paragraphs, lists and a table.
  function richBody(text) {
    return h`<div className="dp-em-rich">${MC.cdx.rich.parse(text).map(function (n, i) {
      if (n.t === 'ul') return h`<ul key=${i}>${n.items.map(function (x, j) { return h`<li key=${j}>${x}</li>`; })}</ul>`;
      if (n.t === 'ol') return h`<ol key=${i}>${n.items.map(function (x, j) { return h`<li key=${j}>${x}</li>`; })}</ol>`;
      if (n.t === 'table') return h`<table key=${i} className="dp-em-table"><tbody>${n.rows.map(function (r, j) { return h`<tr key=${j}>${r.map(function (c, k) { var Tg = n.header && j === 0 ? 'th' : 'td'; return h`<${Tg} key=${k}>${c}<//>`; })}</tr>`; })}</tbody></table>`;
      return h`<p key=${i} className="dp-em-p">${n.text}</p>`;
    })}</div>`;
  }
  function tx(m, k) { return m.text[k] ? m.text[k].text : ''; }
  // An image (or its stand-in with images off: the alt text in a box, or a warning when there is none).
  function pic(m, o, ratioH, round) {
    if (!m.image) return null;
    if (o.images === false) {
      return h`<div className=${cx('dp-noimg', !m.image.alt && 'is-noalt')} style=${{ height: ratioH }} role="img" aria-label=${m.image.alt || 'Image with no alt text'}>
        <span className="dp-noimg-ic" aria-hidden="true"></span><span>${m.image.alt || 'No alt text: people see an empty box'}</span></div>`;
    }
    return sceneEl(m, { borderRadius: round || 0, height: ratioH, objectFit: 'cover', width: '100%' }, m.image.alt || 'Image with no alt text');
  }
  function logo(m, o, dark) {
    var lg = m.theme.logo || {}, gone = dark && lg.transparent && lg.tone === 'dark' && !lg.hasDarkVersion;
    var colour = dark && lg.hasDarkVersion !== false ? '#F4F6F0' : (lg.tone === 'light' ? '#F4F6F0' : '#112019');
    if (o.images === false) return h`<span className="dp-logo-alt">${m.brand.name}</span>`;
    return h`<span className=${cx('dp-logo', gone && 'is-gone')} style=${{ color: colour }} aria-label=${m.brand.name + ' logo'}>
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M3 19L7 7l5 7 5-10 4 15" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round"/></svg>
      <b>Fernway</b></span>`;
  }
  function statusBar(dark) {
    return h`<div className="dp-status" aria-hidden="true"><span>9:41</span><span className="dp-sb-i"><i className="dp-sb-sig"></i><i className="dp-sb-bat"></i></span></div>`;
  }
  function phoneShell(d, o, cls, children, extra) {
    var dark = o.mode === 'dark';
    return h`<div className=${cx('dp-phone', 'dp-ph-' + (d.style || 'ios'), dark && 'is-dark', cls)} style=${{ width: d.w, height: d.h }}>
      <div className="dp-screen">${statusBar(dark)}${children}</div><span className="dp-home" aria-hidden="true"></span>${extra || null}</div>`;
  }
  function shown(r, cap) { return r ? P.cut(r.text, cap) : { text: '', cut: false }; }
  function cutT(r, cap) {
    if (!r) return null;
    var c = P.cut(r.text, cap);
    if (!c.cut) return T(r);
    return h`<span>${c.text}</span>`;
  }

  /* ---- email ---- */
  function emailBody(m, d, o) {
    var dark = o.mode === 'dark', c = P.colours(m.theme, o.mode), lay = P.layout.email(m, d), phone = d.kind === 'phone';
    var vars = { '--em-bg': c.bg, '--em-text': c.text, '--em-head': c.heading, '--em-muted': c.muted, '--em-cta-bg': c.ctaBg, '--em-cta-text': c.ctaText, '--em-foot': c.footerBg, width: phone ? '100%' : lay.width };
    return h`<div className=${cx('dp-em', phone && 'is-phone')} style=${vars}>
      <div className="dp-em-logo" style=${{ padding: '0 ' + lay.pad + 'px', textAlign: m.layoutSpec && m.layoutSpec.align === 'left' ? 'left' : null }}>${logo(m, o, dark)}</div>
      ${m.image && lay.imgH ? h`<div className=${cx('dp-em-img', m.layoutSpec && m.layoutSpec.hero === 'inset' && 'is-inset')} style=${m.layoutSpec && m.layoutSpec.hero === 'inset' ? { padding: '0 ' + lay.pad + 'px' } : null}>${pic(m, o, lay.imgH)}</div>` : null}
      <div className="dp-em-in" style=${{ padding: '24px ' + lay.pad + 'px 20px' }}>
        <h3 className="dp-em-h" style=${{ fontSize: phone ? 24 : 28 }}>${T(m.text.headline)}</h3>
        ${/* P7B-W4: lists and tables in a body */ MC.cdx && m.text.body && MC.cdx.rich.has(m.text.body.text) ? richBody(m.text.body.text) : h`<p className="dp-em-p">${T(m.text.body)}</p>`}
        ${m.fields.cta ? h`<span className=${cx('dp-em-cta', phone && 'is-block')}>${T(m.text.cta)}</span>` : null}
      </div>
      <div className="dp-em-foot" style=${{ padding: '16px ' + lay.pad + 'px' }}>
        ${m.footerInfo ? h`<p>${m.footerInfo.legal ? m.footerInfo.legal + ' ' : ''}${m.footerInfo.address ? m.footerInfo.address : (m.footerInfo.source === 'sample' ? '' : h`<span className="dp-bad">No postal address in Settings</span>`)}</p>` : h`<p>${m.brand.name}</p>`}
        ${m.footer.unsubscribe ? h`<p><u>Unsubscribe</u> ${DOT} <u>Manage preferences</u></p>` : h`<p className="dp-bad">No unsubscribe link</p>`}
      </div>
    </div>`;
  }
  function inboxRow(m, d, o, mine, idx) {
    var cap = P.CAPS.inbox[d.kind] || P.CAPS.inbox.desktop, s = shown(m.text.subject, cap.subject), pr = shown(m.text.preheader, cap.pre);
    var fake = [['Trailhead Weekly', 'Five ridge walks for the shoulder season', 'Maps, parking notes and what to pack for each one.'], ['Orbit Bank', 'Your statement is ready', 'View your November statement in the app.'], ['Dana', 'Re: Saturday plans', 'Works for me, I can bring the stove.']];
    if (!mine) { var f = fake[idx % fake.length]; return h`<li className="dp-row" key=${idx}><span className="dp-av is-n" aria-hidden="true">${f[0].charAt(0)}</span><div><p className="dp-row-top"><b>${f[0]}</b><span>Fri</span></p><p className="dp-row-s">${f[1]}</p><p className="dp-row-p">${f[2]}</p></div></li>`; }
    return h`<li className="dp-row is-mine" key="mine"><span className="dp-av" aria-hidden="true">F</span><div><p className="dp-row-top"><b>${m.brand.name}</b><span>9:41</span></p>
      <p className=${cx('dp-row-s', s.cut && 'is-cut')}><b>${s.cut ? s.text : T(m.text.subject)}</b></p>
      <p className=${cx('dp-row-p', pr.cut && 'is-cut')}>${pr.cut ? pr.text : T(m.text.preheader)}</p></div></li>`;
  }
  function emailFrame(m, d, o) {
    var lay = P.layout.email(m, d), dark = o.mode === 'dark', subj = tx(m, 'subject');
    var head = h`<div className="dp-em-head"><h2>${T(m.text.subject)}</h2>
      <div className="dp-em-from"><span className="dp-av" aria-hidden="true">F</span><div><b>${m.brand.name}</b><span>${m.brand.email} to ${m.person.name || 'you'}</span></div></div></div>`;
    if (d.kind === 'phone') {
      if (o.view === 'inbox') {
        return phoneShell(d, o, 'dp-mail', h`<div className="dp-bar"><b>Inbox</b></div><div className="dp-search" aria-hidden="true">Search mail</div>
          <ul className="dp-rows">${[0, 1].map(function (i) { return inboxRow(m, d, o, false, i); })}${inboxRow(m, d, o, true)}${[2, 0].map(function (i) { return inboxRow(m, d, o, false, i); })}</ul>`);
      }
      return phoneShell(d, o, 'dp-mail', h`<div className="dp-bar"><span className="dp-back" aria-hidden="true"></span><span className="dp-bar-i" aria-hidden="true"></span></div>
        <div className="dp-scroll">${head}${emailBody(m, d, o)}
          <span className="dp-fold" style=${{ top: lay.fold + 28 }} aria-hidden="true"><i>First screen ends here</i></span></div>`);
    }
    var list = h`<ul className="dp-rows">${[0, 1].map(function (i) { return inboxRow(m, d, o, false, i); })}${inboxRow(m, d, o, true)}${[2, 0, 1].map(function (i) { return inboxRow(m, d, o, false, i); })}</ul>`;
    var win = d.kind === 'tablet';
    return h`<div className=${cx('dp-win', 'dp-mail', d.kind === 'tablet' && 'is-tablet', dark && 'is-dark')} style=${{ width: d.w, height: d.h }}>
      ${win ? null : h`<div className="dp-title" aria-hidden="true"><span>Mail</span><i></i><i></i><i></i></div>`}
      <div className="dp-cols">${win ? null : h`<nav className="dp-side" aria-hidden="true"><b>Inbox</b><span>Starred</span><span>Sent</span><span>Drafts</span><span>Spam</span></nav>`}
        <div className="dp-list" style=${{ width: win ? 300 : 360 }}><div className="dp-search" aria-hidden="true">Search mail</div>${list}</div>
        <div className="dp-read"><div className="dp-read-in">${head}${emailBody(m, d, o)}</div></div></div></div>`;
  }

  /* ---- sms ---- */
  function smsFrame(m, d, o) {
    var t = m.sms.text, link = m.sms.link, parts = [t];
    if (link && t.indexOf(link) >= 0) parts = [t.slice(0, t.indexOf(link)), link, t.slice(t.indexOf(link) + link.length)];
    var ios = d.style === 'ios', segs = m.sms.info.segments;
    return phoneShell(d, o, 'dp-sms', h`<div className="dp-bar dp-sms-bar"><span className="dp-back" aria-hidden="true"></span><span className="dp-av" aria-hidden="true">F</span><b>Fernway</b></div>
      <div className="dp-thread"><p className="dp-day">${ios ? 'Today 9:41' : 'Fri, 9:41'}</p>
        <p className="dp-bub" aria-label=${'Text message: ' + t}>${parts.length === 3 ? [h`<span key="a">${parts[0]}</span>`, h`<u key="l" className="dp-link">${parts[1]}</u>`, h`<span key="c">${parts[2]}</span>`] : t}</p>
        <p className="dp-meta">${segs > 1 ? 'Arrives as one message, billed as ' + segs + ' segments' : (ios ? 'Delivered' : '9:41 ' + DOT + ' SMS')}</p></div>
      <div className="dp-compose" aria-hidden="true"><span>${ios ? 'Text message' : 'Message'}</span></div>`);
  }

  /* ---- push ---- */
  function pushCard(m, d, o, surface) {
    var c = P.CAPS.push[d.style] || P.CAPS.push.ios, lines = surface === 'lock' ? c.lock : c.shade, cap = c.cpl * lines;
    var title = shown(m.text.pushTitle, c.title), body = shown(m.text.pushBody, cap);
    return h`<div className=${cx('dp-note', body.cut && 'is-cut')}><span className="dp-app" aria-hidden="true">F</span>
      <div><p className="dp-note-top"><b>${m.brand.short}</b><span>now</span></p>
      <p className="dp-note-t">${title.cut ? title.text : T(m.text.pushTitle)}</p>
      <p className="dp-note-b" style=${{ WebkitLineClamp: lines }}>${body.cut ? body.text : T(m.text.pushBody)}</p></div></div>`;
  }
  function pushFrame(m, d, o) {
    var lock = o.surface !== 'shade', ios = d.style === 'ios', day = 'Friday, November 28';
    if (lock) {
      return phoneShell(d, o, 'dp-push is-lock', h`<div className="dp-wall"><p className="dp-clock-d">${day}</p><p className="dp-clock">9:41</p>
        <div className="dp-notes">${pushCard(m, d, o, 'lock')}</div></div>`);
    }
    if (ios) {
      return phoneShell(d, o, 'dp-push is-shade', h`<div className="dp-appscr"><div className="dp-banner">${pushCard(m, d, o, 'shade')}</div><div className="dp-appbody" aria-hidden="true"><i></i><i></i><i></i></div></div>`);
    }
    return phoneShell(d, o, 'dp-push is-shade', h`<div className="dp-shade"><p className="dp-tiles" aria-hidden="true"><i></i><i></i><i></i><i></i></p>
      <div className="dp-notes">${pushCard(m, d, o, 'shade')}</div></div>`);
  }

  /* ---- social ---- */
  function socialPost(m, d, o, ratio) {
    var cap = P.CAPS.social[d.kind === 'desktop' ? 'desktop' : 'phone'], c = P.cut(tx(m, 'socialText'), cap), w = d.kind === 'desktop' ? 500 : d.w;
    return h`<article className="dp-post" style=${{ width: w }}><header><span className="dp-av" aria-hidden="true">F</span><div><b>${m.brand.name}</b><span>Sponsored</span></div></header>
      <p className="dp-post-t">${c.cut ? c.text : T(m.text.socialText)}${c.cut ? h` <span className="dp-more">more</span>` : null}</p>
      <div className="dp-post-img">${pic(m, o, Math.round(w * ratio))}</div>
      <footer><div><span>fernway.co</span><b>${T(m.text.socialHeadline)}</b></div>${m.fields.cta ? h`<span className="dp-btn">${T(m.text.cta)}</span>` : null}</footer></article>`;
  }
  function socialFrame(m, d, o) {
    if (d.id === 'story') {
      return phoneShell(d, o, 'dp-social dp-story', h`<div className="dp-story-bg">${m.image ? pic(m, o, d.h) : null}<i className="dp-prog" aria-hidden="true"></i>
        <p className="dp-story-top"><span className="dp-av" aria-hidden="true">F</span><b>${m.brand.name}</b><span>Sponsored</span></p>
        <div className="dp-story-bot"><p>${T(m.text.socialHeadline)}</p>${m.fields.cta ? h`<span className="dp-btn">${T(m.text.cta)}</span>` : null}</div></div>`);
    }
    if (d.kind === 'desktop') {
      return h`<div className=${cx('dp-win dp-social is-desk', o.mode === 'dark' && 'is-dark')} style=${{ width: d.w, height: d.h }}><div className="dp-title" aria-hidden="true"><span>Browser</span><i></i><i></i><i></i></div>
        <div className="dp-feed-d"><div className="dp-rail" aria-hidden="true"></div><div className="dp-col">${socialPost(m, d, o, 1)}</div><div className="dp-rail" aria-hidden="true"></div></div></div>`;
    }
    return phoneShell(d, o, 'dp-social', h`<div className="dp-bar"><b>Feed</b></div><div className="dp-scroll">${socialPost(m, d, o, d.ratio)}</div>`);
  }

  /* ---- web, in-app, landing ---- */
  function bp(d) { return d.kind === 'phone' ? 'sm' : d.kind === 'tablet' ? 'md' : 'lg'; }
  function siteNav(m, d, o) {
    return h`<nav className="dp-nav">${logo(m, o, o.mode === 'dark')}${d.kind === 'phone' ? h`<span className="dp-burger" aria-hidden="true"><i></i><i></i><i></i></span>`
      : h`<span className="dp-links" aria-hidden="true"><i>Shop</i><i>Trail guides</i><i>Sale</i></span>`}</nav>`;
  }
  function browser(d, o, cls, body) {
    var dark = o.mode === 'dark';
    if (d.kind === 'phone') return phoneShell(d, o, cls, h`<div className="dp-url" aria-hidden="true"><span>fernway.co</span></div><div className="dp-scroll">${body}</div>`);
    return h`<div className=${cx('dp-win', cls, 'is-' + d.kind, dark && 'is-dark')} style=${{ width: d.w, height: d.h }}><div className="dp-title" aria-hidden="true"><span>fernway.co</span><i></i><i></i><i></i></div><div className="dp-page">${body}</div></div>`;
  }
  function webFrame(m, d, o) {
    var b = bp(d), hero = h`<section className=${cx('dp-hero', 'bp-' + b)}>
      <div className="dp-hero-img">${m.image ? pic(m, o, b === 'lg' ? 340 : Math.round(d.w / 1.6)) : null}</div>
      <div className="dp-hero-tx"><h2>${T(m.text.socialHeadline)}</h2><p>${T(m.text.socialText)}</p>${m.fields.cta ? h`<span className=${cx('dp-btn', b === 'sm' && 'is-block')}>${T(m.text.cta)}</span>` : null}</div></section>`;
    return browser(d, o, 'dp-web', h`${siteNav(m, d, o)}${hero}<div className=${cx('dp-strip', 'bp-' + b)} aria-hidden="true"><i></i><i></i><i></i><i></i></div>`);
  }
  function inappFrame(m, d, o) {
    var card = h`<div className=${cx('dp-modal', d.kind)} role="group" aria-label="In-app message"><span className="dp-x" aria-hidden="true"></span>${m.image ? pic(m, o, d.kind === 'phone' ? 170 : 220) : null}
      <div className="dp-modal-in"><h3>${T(m.text.socialHeadline)}</h3><p>${T(m.text.socialText)}</p>${m.fields.cta ? h`<span className="dp-btn is-block">${T(m.text.cta)}</span>` : null}<span className="dp-skip">Not now</span></div></div>`;
    var app = h`<div className="dp-app-bg" aria-hidden="true"><i></i><i></i><i></i><i></i></div><div className="dp-scrim">${card}</div>`;
    if (d.kind === 'phone') return phoneShell(d, o, 'dp-inapp', h`<div className="dp-bar"><b>${m.brand.short}</b></div>${app}`);
    return h`<div className=${cx('dp-win dp-inapp is-tablet', o.mode === 'dark' && 'is-dark')} style=${{ width: d.w, height: d.h }}><div className="dp-bar"><b>${m.brand.short}</b></div>${app}</div>`;
  }
  function pageBlocks(m, d, o) {
    var b = bp(d), page = m.page, out = [];
    (page.blocks || []).forEach(function (blk) {
      var fill = function (s) { return P.fill(s, { name: m.person.name }).text; };
      if (blk.type === 'hero') out.push(h`<section key=${blk.id} className=${cx('dp-hero', 'bp-' + b)}><div className="dp-hero-img"><${DecorImg} o=${o} h=${b === 'lg' ? 300 : 170} /></div><div className="dp-hero-tx"><h2>${fill(blk.headline)}</h2><p>${fill(blk.sub)}</p>${blk.cta && blk.cta.label ? h`<span className=${cx('dp-btn', b === 'sm' && 'is-block')}>${blk.cta.label}</span>` : null}</div></section>`);
      else if (blk.type === 'products') out.push(h`<section key=${blk.id} className=${cx('dp-prods', 'bp-' + b)}><h3>${blk.title}</h3><ul>${(blk.items || []).map(function (it, i) { return h`<li key=${i}><i aria-hidden="true"></i><b>${it.name}</b><span>$${it.price}</span></li>`; })}</ul></section>`);
      else if (blk.type === 'offer') out.push(h`<section key=${blk.id} className="dp-offer"><b>${blk.text}</b>${blk.code ? h`<span>Code ${blk.code}</span>` : null}${blk.ends ? h`<span>${blk.ends}</span>` : null}</section>`);
      else if (blk.type === 'faq') out.push(h`<section key=${blk.id} className="dp-faq"><h3>${blk.title}</h3>${(blk.items || []).map(function (it, i) { return h`<div key=${i}><b>${it.q}</b><p>${it.a}</p></div>`; })}</section>`);
      else out.push(h`<section key=${blk.id} className="dp-sign">${blk.text}</section>`);
    });
    return out;
  }
  function DecorImg(p) { var S = MC.ui && MC.ui.Scene; if (p.o.images === false) return h`<div className="dp-noimg" style=${{ height: p.h }}><span>Image</span></div>`; return S ? h`<${S} imageId="scene-trail" style=${{ borderRadius: 0, height: p.h, objectFit: 'cover', width: '100%' }} />` : null; }
  function landingFrame(m, d, o) {
    if (!m.page) return h`<div className="dp-win" style=${{ width: d.w, height: d.h }}><p className="dp-bad">${m.error}</p></div>`;
    return browser(d, o, 'dp-web dp-landing', h`${siteNav(m, d, o)}${pageBlocks(m, d, o)}`);
  }

  /* ---- direct mail ---- */
  function qr(seed) {
    var cells = [], n = 9, hs = hash(seed);
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) { var on = ((hs >> ((x * 3 + y * 5) % 24)) & 1) ^ ((x + y) % 3 === 0 ? 1 : 0); if (on) cells.push(h`<rect key=${x + ',' + y} x=${x} y=${y} width="1" height="1" />`); }
    return h`<svg viewBox="0 0 9 9" width="64" height="64" aria-label="Scan code" role="img" fill="#112019">${cells}</svg>`;
  }
  function mailFrame(m, d, o) {
    if (d.id === 'front') {
      return h`<div className="dp-card is-front" style=${{ width: d.w, height: d.h }}>${m.image ? pic(m, { images: o.images }, d.h) : null}<div className="dp-card-ov"><b>${m.brand.name}</b><h3>${T(m.text.socialHeadline)}</h3></div></div>`;
    }
    var link = m.link.raw || 'fernway.co/shop';
    return h`<div className="dp-card is-back" style=${{ width: d.w, height: d.h }}><div className="dp-card-l"><h4>${T(m.text.socialHeadline)}</h4><p>${T(m.text.socialText)}</p>
      <div className="dp-card-q">${qr(link)}<span>${m.fields.cta ? tx(m, 'cta') + ': ' : ''}${link}</span></div></div>
      <div className="dp-card-r"><span className="dp-stamp" aria-hidden="true">Postage</span><div className="dp-addr"><i></i><i></i><i></i></div><p>${m.person.name || 'Neighbour'}, current resident</p></div></div>`;
  }

  // frame(model, device, opts{mode, images, view, surface}) -> element. Never throws: an unknown channel gives a plain notice.
  P.frame = function (m, d, o) {
    o = o || {};
    var f = { email: emailFrame, sms: smsFrame, push: pushFrame, social: socialFrame, web: webFrame, inapp: inappFrame, landing: landingFrame, directmail: mailFrame }[m.channel];
    var inner;
    try { inner = f ? f(m, d, o) : h`<p>No preview for ${m.channel}.</p>`; } catch (e) { inner = h`<div className="dp-bad" role="alert">This frame could not be drawn: ${String((e && e.message) || e)}</div>`; }
    return inner;
  };
  P.frameLabel = function (m, d, o) {
    var lbl = chLabel(m.channel) + ' on ' + d.label.toLowerCase() + ', ' + (o && o.mode === 'dark' ? 'dark mode' : 'light mode') + ', ' + (o && o.images === false ? 'images off' : 'images on') + ', ' + d.w + ' by ' + d.h + ' pixels';
    if (m.channel === 'email' && d.kind === 'phone') lbl += ', ' + (o && o.view === 'inbox' ? 'inbox' : 'opened email');
    if (m.channel === 'push') lbl += ', ' + (o && o.surface === 'shade' ? 'notification banner or shade' : 'lock screen');
    return lbl + ', for ' + (m.person ? m.person.label : 'a sample person');
  };

  /* ======================= components ======================= */
  function R() { return window.React; }
  function useWorld(p) { var sw = MC.hooks.useSelect(function (x) { return x; }); return p.world || sw; }
  function Btn(p) { var B = MC.ui.Button; return B ? h`<${B} ...${p}>${p.children}<//>` : h`<button type="button" onClick=${p.onClick}>${p.children}</button>`; }

  // One frame at its natural size, scaled to `s` (the slot takes the scaled size so layout stays honest).
  function Slot(p) {
    var d = p.d, s = p.scale, label = P.frameLabel(p.m, d, p.o);
    var w = Math.round(d.w * s), hh = Math.round((p.crop || d.h) * s);
    return h`<figure className="dp-slot" style=${{ width: w }}>
      <div className="dp-slot-box" style=${{ width: w, height: hh }}>
        <div className="dp-scaled" role="group" aria-label=${label} tabIndex="0" style=${{ width: d.w, height: d.h, transform: 'scale(' + s + ')' }}>${P.frame(p.m, d, p.o)}</div></div>
      ${p.caption === false ? null : h`<figcaption><b>${d.label}</b> <span className="dp-dim">${d.w} ${'×'} ${d.h}${p.fix != null ? '' : ''}</span>
        ${p.fix ? h`<span className=${cx('dp-badge', p.fix.fixes.length ? 'is-warn' : 'is-ok')}>${p.fix.fixes.length ? p.fix.fixes.length + ' to fix' : 'Looks right'}</span>` : null}</figcaption>`}</figure>`;
  }

  function CheckPanel(p) {
    var res = p.res, m = p.m, chosen = p.devices, React = R(), Det = MC.ui.Details;
    var kinds = ['phone', 'tablet', 'desktop', 'print'].filter(function (k) { return chosen.some(function (id) { var d = P.device(m.channel, id); return d && d.kind === k; }); });
    var heads = kinds.map(function (k) { return P.forKind(res, k); });
    var top = heads.filter(function (x) { return x.fixes.length; })[0];
    var all = res.issues.filter(function (x) { return x.severity === 'fix'; });
    function row(x, i) {
      return h`<li key=${x.id + x.device + i}><p><b>${x.title}</b> <span className="dp-dim">${x.device === 'all' ? 'Every device' : x.deviceLabel}</span></p><p>${x.detail}</p>
        ${x.fix ? h`<p className="dp-fixline"><span className="dp-dim">Suggested fix</span> ${x.fix.text}</p>` : null}</li>`;
    }
    return h`<section className="dp-check" aria-label="Preview check">
      <header><span className="dp-agent" aria-hidden="true"></span><h3>Preview check</h3><span className="dp-dim">${plural(res.devices.length, 'device')} checked, light and dark</span></header>
      ${all.length ? h`<ul className="dp-heads">${heads.map(function (x, i) { return h`<li key=${kinds[i]} className=${x.fixes.length ? 'is-warn' : 'is-ok'}>${x.text}</li>`; })}</ul>
        <ul className="dp-issues">${(top ? top.fixes : all).slice(0, 3).map(row)}</ul>
        ${Det ? h`<${Det} id="dp-all-issues" summary=${'All ' + all.length + ' ' + (all.length === 1 ? 'issue' : 'issues') + ', by device'}><ul className="dp-issues">${all.map(row)}</ul><//>` : null}`
        : h`<p className="dp-ok">Nothing to fix. Text fits, images have alt text, links are tagged and dark mode reads clearly on every device checked.</p>`}
    </section>`;
  }

  function Stats(p) {
    var m = p.m, ch = m.base;
    if (ch === 'sms') {
      var s = m.sms, i = s.info, cost = s.unitCost != null ? '$' + (s.unitCost * i.segments).toFixed(3) : null;
      return h`<dl className="dp-stats" aria-label="Text message facts"><div><dt>Characters</dt><dd className="num">${s.text.length}</dd></div><div><dt>Encoding</dt><dd>${i.encoding}</dd></div>
        <div><dt>Segments</dt><dd className=${cx('num', i.segments > 1 && 'is-warn')}>${i.segments}</dd></div>${cost ? h`<div><dt>Cost per person</dt><dd className="num">${cost}</dd></div>` : null}
        <div><dt>Opt-out</dt><dd>${s.stop ? 'Reply STOP included' : 'Missing'}</dd></div>
        ${s.link ? h`<div><dt>Link</dt><dd>${m.link.raw} ${'→'} ${s.link} <span className="dp-dim">(saves ${s.savedChars} characters)</span></dd></div>` : null}</dl>`;
    }
    if (ch === 'push') {
      var t = tx(m, 'pushTitle'), b = tx(m, 'pushBody');
      return h`<dl className="dp-stats"><div><dt>Title</dt><dd className="num">${t.length} / 40</dd></div><div><dt>Body</dt><dd className="num">${b.length} / 120</dd></div><div><dt>Shows as a banner</dt><dd>${P.cut(b, P.pushBodyCap('ios', 'shade')).cut ? 'First ' + P.pushBodyCap('ios', 'shade') + ' characters' : 'All of it'}</dd></div></dl>`;
    }
    if (ch === 'social') {
      var x = tx(m, 'socialText');
      return h`<dl className="dp-stats"><div><dt>Primary text</dt><dd className="num">${x.length} / 125</dd></div><div><dt>Phone shows</dt><dd>${P.cut(x, P.CAPS.social.phone).cut ? 'First ' + P.CAPS.social.phone + ' characters, then “more”' : 'All of it'}</dd></div></dl>`;
    }
    if (ch === 'email') {
      return h`<dl className="dp-stats"><div><dt>Subject</dt><dd className="num">${tx(m, 'subject').length} chars</dd></div><div><dt>Phone inbox shows</dt><dd className="num">${P.CAPS.inbox.phone.subject} of subject</dd></div></dl>`;
    }
    return null;
  }

  var memo = { chan: null, sel: {}, mode: 'light', images: true, person: 'sam', view: 'open', surface: 'lock', fit: 'fit' };

  // <DevicePreview messageId | variant | pageId, channel, world?, onChannel?, compact?>
  function DevicePreview(p) {
    var React = R(), w = useWorld(p), detail = MC.hooks.useUi ? MC.hooks.useUi(function (s) { return s.detail; }) : 'simple';
    var K = MC.content, Seg = MC.ui.Segmented, Chip = MC.ui.ChipToggle, Det = MC.ui.Details;
    var isPage = !!p.pageId, startCh = isPage ? 'landing' : (p.channel || (p.variant && p.variant.channel) || 'email');
    var cs = React.useState(startCh), ch = cs[0], setCh = cs[1];
    var ms = React.useState(memo.mode), mode = ms[0], setMode = ms[1];
    var is = React.useState(memo.images), images = is[0], setImages = is[1];
    var ps = React.useState(memo.person), pid = ps[0], setPid = ps[1];
    var vs = React.useState(memo.view), view = vs[0], setView = vs[1];
    var ss = React.useState(memo.surface), surface = ss[0], setSurface = ss[1];
    var fs = React.useState(memo.fit), fit = fs[0], setFit = fs[1];
    var sl = React.useState(p.initialDevices ? (function () { var o = {}; o[startCh] = p.initialDevices; return o; })() : {}), sel = sl[0], setSel = sl[1];
    var lc = React.useState(''), loc = lc[0], setLoc = lc[1];   // Phase 5 lane L: language of the preview ('' = English)
    var ref = React.useRef(null), width = MC.hooks.useWidth(ref) || 960;
    var devs = P.devices(ch), chosen = (sel[ch] || (detail === 'detailed' ? devs.map(function (d) { return d.id; }) : P.SIMPLE[ch] || [devs[0].id])).filter(function (id) { return P.device(ch, id); });
    if (!chosen.length) chosen = [devs[0].id];
    var msgId5 = !isPage ? (p.messageId || (p.variant && p.variant.messageId)) : null;
    var locs = msgId5 && MC.templates ? MC.templates.localesOf(w, msgId5) : [];
    var msg5 = msgId5 ? MC.content.message(w, msgId5) : null;
    P.extraPeople.list = msg5 && MC.personalise ? MC.personalise.previewPeople(w, msg5).map(function (x) { var sg = w.segments && w.segments.byId[x.segmentId]; return { idx: x.idx, label: sg ? sg.name : 'in the audience' }; }) : [];
    var person = P.person(w, pid);
    var spec = { channel: ch, person: person, locale: loc && locs.indexOf(loc) >= 0 ? loc : null, campaignId: p.campaignId, theme: p.theme, requireUtm: p.requireUtm };
    if (isPage) spec.pageId = p.pageId;
    else if (p.variant && ch === p.variant.channel && !p.messageId) spec.variant = p.variant;
    else spec.messageId = p.messageId || (p.variant && p.variant.messageId);
    var m = React.useMemo(function () { return P.model(w, spec); }, [w, ch, pid, loc, p.messageId, p.pageId, p.variant, p.campaignId]);
    var res = React.useMemo(function () { return P.check(m); }, [m]);
    function chan(c) { setCh(c); memo.chan = c; if (p.onChannel) p.onChannel(c); }
    function toggle(id) {
      var cur = chosen.slice(), i = cur.indexOf(id);
      if (i >= 0) { if (cur.length > 1) cur.splice(i, 1); } else cur.push(id);
      var n = {}; for (var k in sel) n[k] = sel[k]; n[ch] = devs.filter(function (d) { return cur.indexOf(d.id) >= 0; }).map(function (d) { return d.id; }); setSel(n);
    }
    var list = chosen.map(function (id) { return P.device(ch, id); });
    var narrow = width < 720, gap = 24, sum = list.reduce(function (a, d) { return a + d.w; }, 0);
    var scale = fit === 'actual' ? 1 : (narrow ? null : Math.min(1, (width - gap * (list.length - 1)) / sum));
    var o = { mode: mode, images: images, view: view, surface: surface };
    var chans = isPage ? ['landing'] : (p.channels || (p.variant && !p.messageId && !p.variant.messageId ? [p.variant.channel] : ['email', 'sms', 'push', 'social', 'web']));
    var more = isPage || chans.length === 1 ? [] : ['inapp', 'directmail'];
    var hasPeople = P.people(w, 8);
    var showView = ch === 'email' && list.some(function (d) { return d.kind === 'phone'; }), showSurface = ch === 'push';
    return h`<div className=${cx('dp', p.compact && 'is-compact')} data-channel=${ch}>
      <div className="dp-controls">
        ${chans.length > 1 && Seg ? h`<${Seg} id="dp-channel" size="sm" label="Channel" value=${ch} onChange=${chan} options=${chans.map(function (c) { return { value: c, label: chLabel(c) }; })} />` : null}
        <div className="dp-chips" role="group" aria-label="Devices">${devs.map(function (d) { return Chip ? h`<${Chip} key=${d.id} size="sm" label=${d.label} checked=${chosen.indexOf(d.id) >= 0} onChange=${function () { toggle(d.id); }} />` : null; })}</div>
        <${Seg} id="dp-mode" size="sm" label="Colour mode" value=${mode} onChange=${function (v) { memo.mode = v; setMode(v); }} options=${[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
        ${ch !== 'sms' && ch !== 'push' && ch !== 'landing' ? h`<${Chip} size="sm" label="Images on" checked=${images} onChange=${function (v) { memo.images = v; setImages(v); }} />` : null}
        ${showView ? h`<${Seg} id="dp-view" size="sm" label="Phone email view" value=${view} onChange=${function (v) { memo.view = v; setView(v); }} options=${[{ value: 'open', label: 'Opened email' }, { value: 'inbox', label: 'Inbox row' }]} />` : null}
        ${showSurface ? h`<${Seg} id="dp-surface" size="sm" label="Where it shows" value=${surface} onChange=${function (v) { memo.surface = v; setSurface(v); }} options=${[{ value: 'lock', label: 'Lock screen' }, { value: 'shade', label: 'Banner and shade' }]} />` : null}
        <label className="dp-person"><span>Preview as</span><select value=${pid} onChange=${function (e) { memo.person = e.target.value; setPid(e.target.value); }} aria-label="Preview as a person">
          ${hasPeople.map(function (x) { return h`<option key=${x.id} value=${x.id}>${x.label}</option>`; })}</select></label>
        ${locs.length ? h`<label className="dp-person"><span>Language</span><select id="dp-locale" value=${loc} onChange=${function (e) { setLoc(e.target.value); }} aria-label="Preview language"><option value="">English (US)</option>
          ${locs.map(function (l) { return h`<option key=${l} value=${l}>${MC.templates.localeLabel(l)}</option>`; })}</select></label>` : null}
        <${Seg} id="dp-fit" size="sm" label="Zoom" value=${fit} onChange=${function (v) { memo.fit = v; setFit(v); }} options=${[{ value: 'fit', label: 'Fit' }, { value: 'actual', label: 'Actual size' }]} />
      </div>
      ${more.length && Det ? h`<${Det} id="dp-more-formats" summary="More formats (in-app, direct mail)"><div className="dp-chips">${more.map(function (c) { return h`<${Chip} key=${c} size="sm" label=${chLabel(c)} checked=${ch === c} onChange=${function () { chan(c); }} />`; })}</div><//>` : null}
      ${m.person && m.person.id !== 'sam' ? h`<p className="dp-dim dp-asline">Previewing as ${m.person.label}. Merge tokens are filled; a ${h`<mark className="dp-fb">dotted underline</mark>`} marks a fallback used because a value was missing.</p>`
        : h`<p className="dp-dim dp-asline">Previewing as Sam, a sample person. A ${h`<mark className="dp-fb">dotted underline</mark>`} marks a fallback used because a value is missing; pick someone else above to see it.</p>`}
      <${CheckPanel} res=${res} m=${m} devices=${chosen} />
      ${MC.ui.InboxCheck && !m.error ? h`<${MC.ui.InboxCheck} m=${m} w=${w} />` : null}
      <${Stats} m=${m} />
      <div className="dp-stagewrap" ref=${ref}>
        ${m.error ? h`<p className="dp-bad" role="alert">${m.error}</p>` : h`<div className=${cx('dp-stage', fit === 'actual' && 'is-actual', narrow && 'is-narrow')}>${list.map(function (d) {
          var s = scale == null ? Math.min(1, (width - 4) / d.w) : scale;
          return h`<${Slot} key=${d.id} m=${m} d=${d} o=${o} scale=${s} fix=${P.forDevice(res, ch, d.id)} />`;
        })}</div>`}
      </div>
    </div>`;
  }
  MC.ui.DevicePreview = DevicePreview;

  // The full preview in a wide panel. <DevicePreviewDialog open onClose messageId|variant|pageId channel>
  MC.ui.DevicePreviewDialog = function DevicePreviewDialog(p) {
    var D = MC.ui.Drawer;
    if (!D) return null;
    return h`<${D} id="device-preview" open=${!!p.open} onClose=${p.onClose} width=${1500} className="dp-drawer" title=${p.title || 'Preview on devices'}>
      ${p.open ? h`<${DevicePreview} ...${p} />` : null}<//>`;
  };
  // The entry point: a button that opens the full preview. Props as DevicePreview plus label, size, kind.
  MC.ui.PreviewButton = function PreviewButton(p) {
    var React = R(), st = React.useState(false), open = st[0], setOpen = st[1];
    return h`<span className="dp-entry"><${Btn} kind=${p.kind || 'ghost'} size=${p.size || 'sm'} id=${p.id} onClick=${function () { setOpen(true); }}>${p.label || 'Preview on devices'}<//>
      <${MC.ui.DevicePreviewDialog} ...${p} open=${open} onClose=${function () { setOpen(false); }} /></span>`;
  };

  // One phone, cropped to the top, for Approvals: a copy proposal shows what the new version looks like.
  // <PhonePreview variant world? channel?>  (variant = { channel, fields, offer, productId, campaignId })
  MC.ui.PhonePreview = function PhonePreview(p) {
    var React = R(), w = useWorld(p), v = p.variant, ch = v && v.channel || p.channel || 'email';
    var devs = P.devices(ch), d = devs[0], m = React.useMemo(function () { return P.model(w, { variant: v, channel: ch, fields: v && v.fields, offer: v && v.offer, productId: v && v.productId, campaignId: v && v.campaignId, person: p.person }); }, [w, v, p.person && p.person.name]);   // person: optional {name} (the customer view)
    var res = React.useMemo(function () { return P.check(m); }, [m]);
    if (!d) return null;
    var o = { mode: 'light', images: true, view: 'open', surface: 'lock' }, fx = P.forDevice(res, ch, d.id), s = ch === 'sms' || ch === 'push' ? 0.6 : 0.5;
    return h`<div className="dp-compactwrap"><${Slot} m=${m} d=${d} o=${o} scale=${s} crop=${ch === 'email' ? 520 : (ch === 'sms' || ch === 'push' ? 460 : 520)} caption=${false} />
      <div className="dp-compactside"><p className=${cx('dp-badge', fx.fixes.length ? 'is-warn' : 'is-ok')}>${fx.fixes.length ? plural(fx.fixes.length, 'thing') + ' to fix on phone' : 'Looks right on phone'}</p>
        ${fx.fixes.slice(0, 2).map(function (x, i) { return h`<p key=${i} className="dp-dim">${x.title}. ${x.fix ? x.fix.text : ''}</p>`; })}
        <${MC.ui.PreviewButton} variant=${v} channel=${ch} world=${w} label="Preview on all devices" /></div></div>`;
  };
  // For ProposalCard: previews the first variant a proposal would create (null when there is none).
  MC.ui.ProposalPreview = function ProposalPreview(p) {
    var vs = P.variantsOfProposal(p.proposal);
    return vs.length ? h`<${MC.ui.PhonePreview} variant=${vs[0]} />` : null;
  };
})();
