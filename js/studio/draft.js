/* Marketing Cloud - MC.studio.draft and MC.studio.proposals (P9-C): drafts that use the brief, and the Designer's proposals on open.
   AUDIT-UX-2 G-1 (drafts use the brief and the brand), N-13 (no placeholder text a person must delete), G-2 (proposals on open).
   Pure functions of the world and the text passed in: the same brief gives the same draft. A model can improve the words when connected.
   draft(world, kind, brief, opts) -> { design, question, alternatives: [{label, design}], notes }. When the brief lacks something a draft cannot do without
   (what the offer is, or anything at all), design is null and question holds the ONE thing to ask: the agent asks, it never guesses.
   proposals(doc, world) -> [{ id, title, why, apply(doc) -> doc }] shown as cards beside the work; the person decides. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  var D = S.draft = function (w, kind, brief, opts) { return draft(w, kind, brief, opts || {}); };
  function M() { return S.model; }
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function esc(t) { return str(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function cap(s) { s = str(s).trim(); return s.charAt(0).toUpperCase() + s.slice(1); }
  function clip(s, n) { s = str(s).replace(/\s+/g, ' ').trim(); if (s.length <= n) return s; return s.slice(0, n - 1).replace(/\s+\S*$/, '').replace(/[ ,.;:-]+$/, '') + '…'; }
  function brand(w) { return (MC.channels && MC.channels.brandName) ? MC.channels.brandName(w) : 'Your brand'; }
  // The address a draft links to: a live landing page (one-page site) when the workspace has one, else the store address. Never example.com.
  D.siteLink = function (w, opts) {
    try { var SSx = MC.sites, live = SSx && SSx.landingSites(w).filter(function (x) { return SSx.isLive(w, x); })[0]; if (live) return SSx.publicUrl(w, live); } catch (e) { /* fall through */ }
    var d = MC.links && MC.links.domain ? MC.links.domain(w) : null; return 'https://' + (d || 'fernway.co') + '/';
  };
  // draftFromBrief(world, kind, brief) -> a design, or null when the brief lacks the one thing it needs; the question is then in MC.studio.draftQuestion.
  S.draftFromBrief = function (w, kind, brief) { var r = draft(w, kind, brief, {}); S.draftQuestion = r.question || null; return r.design || null; };

  var OFFER = /(\d{1,2}\s?%\s*off|\$\s?\d+(?:\.\d\d)?\s*off|free\s+(?:shipping|returns|delivery|gift)|buy\s+(?:one|1)\s+get\s+(?:one|1)(?:\s+free)?|two\s+for\s+one)/i;
  var ENDS = /\b(?:ends?|until|through|by)\s+(tonight|tomorrow|midnight|(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2})/i;
  var SCENES = [[/winter|snow|jacket|coat|layer|cold/i, 'scene-snow'], [/lake|water|canoe|paddle/i, 'scene-lake'], [/camp|fire|night/i, 'scene-campfire'], [/forest|run/i, 'scene-forest'], [/summit|climb|mountain/i, 'scene-summit']];
  // parse(brief) -> { text, topic, offer, ends, wantsOffer, words }
  D.parse = function (brief) {
    var t = str(brief).replace(/\s+/g, ' ').trim(), o = OFFER.exec(t), e = ENDS.exec(t);
    var topic = t.replace(OFFER, ' ').replace(ENDS, ' ').replace(/\b(a|an|the)?\s*(sale|offer|deal|promo|promotion|discount|email|text|sms|push|message|campaign|page)\b/gi, ' ')
      .replace(/\b(for|on|with|and|this|that|to|of|in)\s*$/i, ' ').replace(/\s*[,.;:!-]+\s*/g, ' ').replace(/\s+/g, ' ').trim();
    topic = topic.replace(/^(a|an|the|our|new)\s+/i, '').trim();
    return { text: t, topic: clip(topic, 40), offer: o ? o[1].replace(/\s+/g, ' ').trim() : '', ends: e ? e[1].toLowerCase() : '', wantsOffer: /\b(sale|offer|deal|discount|promo|promotion|coupon)\b/i.test(t), words: t.split(/\s+/).filter(Boolean).length };
  };
  function question(p) {
    if (p.words < 3) return 'What should this tell people, in one sentence?';
    if (p.wantsOffer && !p.offer) return 'What is the offer, and when does it end?';
    return null;
  }
  function sceneFor(p) { for (var i = 0; i < SCENES.length; i++) if (SCENES[i][0].test(p.text)) return SCENES[i][1]; return 'scene-trail'; }
  function when(p) { return p.ends ? cap(p.ends) : ''; }
  // Three honest wordings of the same brief. 0: the topic leads and the offer has its own banner; 1: the offer leads; 2: the date leads.
  function headlineOf(p, style) {
    var topic = cap(p.topic || p.text), off = p.offer ? cap(p.offer) : '';
    if (style === 1) return clip(off ? off + ' on ' + (p.topic || 'everything') : topic, 60);
    if (style === 2) return clip(p.ends ? (off ? off + ' until ' + when(p) : topic + ' until ' + when(p)) : topic, 60);
    return clip(topic, 60);
  }
  function subOf(p, style) { return p.ends && style !== 2 ? 'Ends ' + when(p) + '.' : ''; }
  function emailLike(w, kind, p, style, o) {
    var K = M(), t = K.brandTokens(w), d = K.create(kind, t, { name: clip(p.text, 40) }), head = headlineOf(p, style), sub = subOf(p, style), link = o.link || '{link}', B = S.builtins ? S.builtins : null;
    function add(n) { d = K.insert(d, 'root', (d.root.children || []).length, n); }
    if (kind === 'email' && S.builtin) add(S.builtin('header').build(t, w));
    var kids = [K.make('image', { props: { imageId: sceneFor(p), alt: 'Photo for ' + (p.topic || 'this message') } }, t), K.make('heading', { props: { html: esc(head), level: 1 } }, t)];
    if (sub) kids.push(K.make('text', { props: { html: esc(sub) } }, t));
    if (p.offer && style !== 1) kids.push(K.make('offer', { props: { text: cap(p.offer) + (p.topic ? ' on ' + p.topic : ''), code: '', ends: p.ends ? 'Ends ' + when(p) : '' } }, t));
    kids.push(K.make('button', { props: { label: clip(p.offer ? 'Shop the sale' : 'See ' + (p.topic || 'more'), 28), href: link } }, t));
    add(K.make('section', { name: 'Message', style: { padding: kind === 'inapp' ? '24px' : '32px', background: t.colors.paper }, bind: { background: 'colors.paper' }, children: kids }, t));
    if (kind === 'email' && S.builtin) add(S.builtin('footer').build(t, w));
    if (kind === 'email') d.settings.preheader = clip(p.offer ? cap(p.offer) + (p.topic ? ' on ' + p.topic : '') + (p.ends ? '. Ends ' + when(p) + '.' : '.') : cap(p.topic) + ' from ' + brand(w), 90);
    void B; return d;
  }
  function pageDoc(w, p, style, o) {
    var K = M(), t = K.brandTokens(w), d = K.create('page', t, { name: clip(p.text, 40) }), head = headlineOf(p, style), sub = subOf(p, style);
    var kids = [K.make('heading', { props: { html: esc(head), level: 1 }, style: { fontSize: 44, color: '#FFFFFF', align: 'center' }, bind: {} }, t)];
    if (sub) kids.push(K.make('text', { props: { html: esc(sub) }, style: { color: '#FFFFFF', align: 'center', fontSize: 18 }, bind: {} }, t));
    kids.push(K.make('button', { props: { label: clip(p.offer ? 'Shop the sale' : 'See ' + (p.topic || 'more'), 28), href: o.link || '{link}' }, style: { background: '#FFFFFF', color: t.colors.brand, align: 'center' }, bind: {} }, t));
    d = K.insert(d, 'root', 0, K.make('section', { name: 'Hero', style: { padding: '72px 48px', background: t.colors.brand }, bind: { background: 'colors.brand' }, children: kids }, t));
    return d;
  }
  function draft(w, kind, brief, o) {
    var p = D.parse(brief), q = question(p), K = M();
    if (q) return { design: null, question: q, alternatives: [], notes: [] };
    var notes = ['Used the brief’s own words. A model improves them when one is connected.'], design;
    if (MC.channels && MC.channels.isChannelKind(kind)) {
      var link = D.siteLink(w), br = brand(w), f = {};
      var main = p.offer ? cap(p.offer) + (p.topic ? ' on ' + p.topic : '') : cap(p.topic || p.text);
      if (kind === 'sms') f = { text: clip(br + ': ' + main + (p.ends ? ', ends ' + when(p) : '') + '. {link}', 140), link: link };
      else if (kind === 'push') f = { title: clip(main, 38), body: clip(p.ends ? 'Ends ' + when(p) + '. Tap to see it.' : 'Tap to see what is new.', 110), deepLink: link };
      else if (kind === 'social') f = { network: 'instagram', text: clip(main + (p.ends ? '. Ends ' + when(p) + '.' : '.') + ' Link in bio. #' + (p.topic || 'new').split(' ')[0].replace(/[^A-Za-z0-9]/g, ''), 220), ratio: '4:5', imageId: sceneFor(p) };
      else if (kind === 'ad-search') f = MC.channels.rsaDraft(br, clip(p.topic || main, 22), clip(p.offer ? cap(p.offer) : (p.ends ? 'Ends ' + when(p) : cap(p.topic)), 22), link);
      else if (kind === 'ad-display') f = { placement: 'feed', primaryText: clip(main + (p.ends ? '. Ends ' + when(p) + '.' : ''), 120), headline: clip(cap(p.topic || main), 38), description: clip(p.offer ? cap(p.offer) : '', 30), cta: 'Shop now', ratio: '4:5', overlay: { text: '', y0: 14, y1: 40 } };
      design = MC.channels.create(kind, w, f, clip(p.text, 40));
      return { design: design, question: null, alternatives: [], notes: notes };
    }
    var link2 = o.link || '{link}', alts = [];
    if (kind === 'page') { design = pageDoc(w, p, 0, { link: link2 }); alts = [1, 2].map(function (s) { return { label: s === 1 ? 'Topic first' : 'Offer and date first', design: pageDoc(w, p, s, { link: link2 }) }; }); }
    else if (kind === 'email' || kind === 'web' || kind === 'inapp') { design = emailLike(w, kind, p, 0, { link: link2 }); alts = [1, 2].map(function (s) { return { label: s === 1 ? 'Topic first' : 'Offer and date first', design: emailLike(w, kind, p, s, { link: link2 }) }; }); }
    else return null;
    void K; return { design: design, question: null, alternatives: alts.filter(function (a) { return a.design && JSON.stringify(a.design.root) !== JSON.stringify(design.root); }), notes: notes };
  }

  /* ---------------- the Designer's proposals when a design opens ---------------- */
  var P = S.proposals = function (doc, w) { return proposals(doc, w); };
  function proposals(doc, w) {
    var K = M(), out = [], email = doc.kind === 'email', heroH = null, nodes = [];
    K.walk(doc, function (n) { nodes.push(n); if (!heroH && n.type === 'heading') heroH = n; });
    if (email && !str(doc.settings && doc.settings.preheader).trim()) {
      var src = nodes.filter(function (n) { return n.type === 'text' && K.plain(n.props.html).length > 12; })[0], line = clip(src ? K.plain(src.props.html) : (heroH ? K.plain(heroH.props.html) + ' from ' + brand(w) : ''), 90);
      if (line) out.push({ id: 'preheader', title: 'Add a preheader', why: 'Without one, inboxes show the start of the code. This line shows after the subject: “' + line + '”.', apply: function (d) { return K.update(d, null, { settings: { preheader: line } }); } });
    }
    if (heroH && K.plain(heroH.props.html).length > 60) {
      var full = K.plain(heroH.props.html), short = clip(full.split(/[:,.;]| - /)[0], 56);
      if (short && short.length < full.length) out.push({ id: 'shorten', title: 'Shorten the headline', why: 'It is ' + full.length + ' characters; most phones cut it near 60. “' + short + '”.', apply: function (d) { return K.update(d, heroH.id, { props: { html: esc(short) } }); } });
    }
    var noAlt = nodes.filter(function (n) { return n.type === 'image' && !str(n.props.alt).trim() && n.props.decorative !== true; });
    if (noAlt.length) out.push({ id: 'alt', title: 'Describe ' + (noAlt.length === 1 ? 'the picture' : noAlt.length + ' pictures'), why: 'People using screen readers hear nothing for a picture with no description.', apply: function (d) { noAlt.forEach(function (n) { d = K.update(d, n.id, { props: { alt: 'Photo: ' + clip(heroH ? K.plain(heroH.props.html) : (doc.name || 'this design'), 60) } }); }); return d; } });
    if (email || doc.kind === 'web' || doc.kind === 'inapp') {
      var head = heroH ? K.plain(heroH.props.html) : '', bodyT = nodes.filter(function (n) { return n.type === 'text'; }).map(function (n) { return K.plain(n.props.html); }).filter(function (x) { return x.length > 12; })[0] || '';
      if (head) out.push({ id: 'adapt', title: 'Adapt this to SMS and push', why: 'Makes two drafts from this design’s own words, kept in the Library. Nothing is sent.', kinds: ['sms', 'push'], text: head + (bodyT ? '. ' + bodyT : '') });
    }
    return out.slice(0, 3);
  }
  // adapt(world, doc) -> dispatches studio/save for an SMS and a push draft made from the design's words. Returns the number saved.
  P.adapt = function (doc) {
    var w = MC.store.getState(), K = M(), head = '', body = '', offer = '', n = 0;
    K.walk(doc, function (x) { if (!head && x.type === 'heading') head = K.plain(x.props.html); else if (!body && x.type === 'text' && K.plain(x.props.html).length > 12) body = K.plain(x.props.html); else if (!offer && x.type === 'offer') offer = str(x.props.text); });
    var text = [offer || head, body].filter(Boolean).join('. ');
    ['sms', 'push'].forEach(function (k) {
      var r = draft(w, k, text, {}); if (!r.design) return;
      r.design.name = (doc.name || 'Design') + ' · ' + (k === 'sms' ? 'SMS' : 'Push');
      var res = MC.store.dispatch({ type: 'studio/save', payload: { design: r.design } }); if (res && res.ok) n++;
    });
    return n;
  };
})();
