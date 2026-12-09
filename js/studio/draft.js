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
  /* Round 5: never an ellipsis, never a cut mid-word. Over the limit, cut at a word and drop dangling joiners ("on", "for", "the"). */
  var DANGLE = /\s+(?:on|for|the|a|an|and|of|to|in|with|at|or|about|from)$/i;
  function clip(s, n) { s = str(s).replace(/\s+/g, ' ').trim(); if (s.length <= n) return s; var cut = s.slice(0, n); if (!/\s/.test(s.charAt(n))) cut = cut.replace(/\s+\S*$/, ''); cut = cut.replace(/[ ,.;:\u2013-]+$/, ''); while (DANGLE.test(cut)) cut = cut.replace(DANGLE, '').replace(/[ ,.;:\u2013-]+$/, ''); return cut || s.slice(0, n); }
  function low1(s) { s = str(s); return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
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
  /* Round 5 (finding 3): the brief is what the person SAID, so it starts with an instruction ("write all of it for", "a text for", "do it for me:"). Take those off the front,
     one at a time, until the topic is left; then read the offer (and what it applies to) and the end date. The instruction is never pasted into the copy. */
  var LEAD = [/^(?:hey|hi|ok|okay|so|well|just)\b[, ]*/i, /^please\b[, ]*/i, /^(?:can|could|would|will) you\b[, ]*/i, /^i (?:want|need|would like|d like) you to\b[, ]*/i, /^(?:do|make|write) (?:it|this|that) for me\b[:,.\s-]*/i,
    /^do (?:all of it|the rest|it all|everything)\b[:,.\s-]*/i, /^(?:write|make|draft|create|build|compose|prepare|put together|fill (?:in|out)|give)\b\s*(?:me\s+|us\s+)?/i,
    /^(?:all of it|everything|the whole(?:\s+(?:thing|text|message|email|push|notification|sms))?|the entire(?:\s+(?:thing|text|message|email|push|notification|sms))?|the full|the complete|whole|entire|full|complete)\b\s*/i,
    /^(?:an?|the|our|my|this|that|one)?\s*(?:push notification|push|sms|text message|text|e-?mail|notification|message|campaign|page|post|promo)\b\s*/i, /^(?:for|about|on|announcing|promoting|covering|saying|that says|telling people)\b\s*/i, /^[:,.;\-\u2013\u2014]+\s*/];
  function stripLead(t) { for (var i = 0, n = 0; i < LEAD.length && n < 20;) { var r = t.replace(LEAD[i], ''); if (r !== t) { t = r.trim(); i = 0; n++; } else i++; } return t; }
  function tidyTopic(x) { return str(x).replace(/^[\s,.;:!\u2013-]+/, '').replace(/^(?:on|off|for|about|of)\s+/i, '').replace(/^(?:the|an?|our|your|my|some)\s+/i, '').replace(/\s+(?:for|on|with|and|this|that|to|of|in|about)$/i, '').replace(/[\s,.;:!\u2013-]+$/, '').replace(/\s+/g, ' ').trim(); }
  var SEP = /[:;,\u2013\u2014]| - /;
  // parse(brief) -> { text, topic, what, offer, ends, wantsOffer, words, empty }. topic: what it is about; what: what the offer applies to (the product focus)
  D.parse = function (brief) {
    var raw = str(brief).replace(/\s+/g, ' ').trim(), t = stripLead(raw), e = ENDS.exec(t), rest = t.replace(ENDS, ' '), om = OFFER.exec(rest), topic = '', what = '';
    if (om) {
      var before = rest.slice(0, om.index), after = rest.slice(om.index + om[0].length).replace(/^[\s,]+/, '');
      topic = before.split(SEP).map(tidyTopic).filter(Boolean)[0] || '';
      what = tidyTopic(after.replace(/^(?:on|off|for|of|across|in)\s+/i, '').split(SEP)[0].replace(/\s+(?:for|who|that|to|when|in|at|before|and|so|if|with)\b.*$/i, '').replace(/^(?:all|every|any)\s+/i, ''));
      if (!topic) { topic = what; what = ''; }
      if (what && topic.toLowerCase().indexOf(what.toLowerCase()) >= 0) what = '';
    } else topic = rest.split(SEP).map(tidyTopic).filter(function (x) { return x && !/^(?:and|then|ends?|until|by|through)$/i.test(x); })[0] || '';
    topic = topic.replace(/\b(?:an?|the)?\s*(?:text|sms|push|email|message|notification)$/i, '').trim();
    return { text: raw, topic: clip(topic, 44), what: clip(what, 30), offer: om ? om[1].replace(/\s+/g, ' ').trim() : '', ends: e ? e[1].toLowerCase() : '', wantsOffer: /\b(sale|offer|deal|discount|promo|promotion|coupon)\b/i.test(raw), words: raw.split(/\s+/).filter(Boolean).length, empty: !topic && !om };
  };
  function question(p) {
    if (p.words < 3 || p.empty) return 'What is it about? Tell me in a few words, and the offer if there is one.';
    if (p.wantsOffer && !p.offer) return 'What is the offer, and when does it end?';
    return null;
  }
  function sceneFor(p) { for (var i = 0; i < SCENES.length; i++) if (SCENES[i][0].test(p.text)) return SCENES[i][1]; return 'scene-trail'; }
  function when(p) { return /^(?:tonight|tomorrow|midnight)$/.test(p.ends) ? p.ends : cap(p.ends); }
  /* the offer as one plain line: "Free shipping on gifts", "20% off on boots"; a sale or launch name already says what it is for ("Winter layers sale: 25% off") */
  var NAMEY = /\b(?:sale|launch|guide|drop|event|collection|promo|week|weekend|season)\s*$/i;
  function offerLine(p) {
    if (!p.offer) return '';
    var on = p.what || (p.topic && !NAMEY.test(p.topic) ? p.topic : '');
    return cap(p.offer) + (on ? ' on ' + on : '');
  }
  // the lead of a short message: the topic as a name, when the offer line does not already carry it
  function lead(p) { return p.topic && p.offer && !(offerLine(p).toLowerCase().indexOf(p.topic.toLowerCase()) >= 0) ? cap(p.topic) : ''; }
  // first candidate that fits the limit; the last resort is a cut at a word, never an ellipsis
  function fit(cands, n) { for (var i = 0; i < cands.length; i++) if (cands[i] && cands[i].length <= n) return cands[i]; return clip(cands.filter(Boolean).slice(-1)[0] || '', n); }
  // Three honest wordings of the same brief. 0: the topic leads and the offer has its own banner; 1: the offer leads; 2: the date leads.
  function headlineOf(p, style) {
    var topic = cap(p.topic || offerLine(p)), off = offerLine(p);
    if (style === 1) return clip(off || topic, 60);
    if (style === 2) return clip(p.ends ? (off ? off + ' until ' + when(p) : topic + ' until ' + when(p)) : topic, 60);
    return clip(topic, 60);
  }
  function subOf(p, style) { return p.ends && style !== 2 ? 'Ends ' + when(p) + '.' : ''; }
  function subjectOf(p) { var o = offerLine(p), base = p.topic && o ? cap(p.topic) + ': ' + low1(o) : (o || cap(p.topic)); return clip(base + (p.ends ? ', ends ' + when(p) : ''), 60); }
  function buttonOf(p) { var on = p.what || p.topic || ''; return p.wantsOffer && p.offer ? 'Shop the sale' : (p.offer ? (on && on.length <= 20 && !NAMEY.test(on) ? 'Shop ' + on : 'Shop now') : 'See ' + (p.topic && p.topic.length <= 22 ? p.topic : 'more')); }
  function emailLike(w, kind, p, style, o) {
    var K = M(), t = K.brandTokens(w), d = K.create(kind, t, { name: kind === 'email' ? subjectOf(p) : clip(cap(p.topic || offerLine(p)), 40) }), head = headlineOf(p, style), sub = subOf(p, style), link = o.link || '{link}', B = S.builtins ? S.builtins : null;
    function add(n) { d = K.insert(d, 'root', (d.root.children || []).length, n); }
    if (kind === 'email' && S.builtin) add(S.builtin('header').build(t, w));
    var kids = [K.make('image', { props: { imageId: sceneFor(p), alt: 'Photo for ' + (p.topic || 'this message') } }, t), K.make('heading', { props: { html: esc(head), level: 1 } }, t)];
    if (sub) kids.push(K.make('text', { props: { html: esc(sub) } }, t));
    if (p.offer && style !== 1) kids.push(K.make('offer', { props: { text: offerLine(p), code: '', ends: p.ends ? 'Ends ' + when(p) : '' } }, t));
    kids.push(K.make('button', { props: { label: buttonOf(p), href: link } }, t));
    add(K.make('section', { name: 'Message', style: { padding: kind === 'inapp' ? '24px' : '32px', background: t.colors.paper }, bind: { background: 'colors.paper' }, children: kids }, t));
    if (kind === 'email' && S.builtin) add(S.builtin('footer').build(t, w));
    if (kind === 'email') d.settings.preheader = clip(p.offer ? (lead(p) ? lead(p) + ': ' + low1(offerLine(p)) : offerLine(p)) + (p.ends ? '. Ends ' + when(p) + '.' : '.') : cap(p.topic) + ' from ' + brand(w), 90);
    void B; return d;
  }
  function pageDoc(w, p, style, o) {
    var K = M(), t = K.brandTokens(w), d = K.create('page', t, { name: clip(p.text, 40) }), head = headlineOf(p, style), sub = subOf(p, style);
    var kids = [K.make('heading', { props: { html: esc(head), level: 1 }, style: { fontSize: 44, color: '#FFFFFF', align: 'center' }, bind: {} }, t)];
    if (sub) kids.push(K.make('text', { props: { html: esc(sub) }, style: { color: '#FFFFFF', align: 'center', fontSize: 18 }, bind: {} }, t));
    kids.push(K.make('button', { props: { label: buttonOf(p), href: o.link || '{link}' }, style: { background: '#FFFFFF', color: t.colors.brand, align: 'center' }, bind: {} }, t));
    d = K.insert(d, 'root', 0, K.make('section', { name: 'Hero', style: { padding: '72px 48px', background: t.colors.brand }, bind: { background: 'colors.brand' }, children: kids }, t));
    return d;
  }
  function draft(w, kind, brief, o) {
    var p = D.parse(brief), q = question(p), K = M();
    if (q) return { design: null, question: q, alternatives: [], notes: [] };
    var notes = ['Used the brief’s own words. A model improves them when one is connected.'], design;
    if (MC.channels && MC.channels.isChannelKind(kind)) {
      var link = D.siteLink(w), br = brand(w), f = {};
      var main = offerLine(p) || cap(p.topic), ld = lead(p), tag = (p.topic || 'new').split(/\s+/).slice(0, 2).map(cap).join('').replace(/[^A-Za-z0-9]/g, '').slice(0, 20), endsTail = p.ends ? ', ends ' + when(p) : '';
      if (kind === 'sms') { var tail = '. {link}', pre = br + ': '; f = { text: fit([pre + (ld ? ld + '. ' + main : main) + endsTail + tail, pre + main + endsTail + tail, pre + clip(main, 140 - pre.length - endsTail.length - tail.length) + endsTail + tail], 140), link: link }; }
      else if (kind === 'push') { var ttl = fit([ld ? ld + ': ' + low1(main) : '', main, ld, cap(p.topic)], 38), inTtl = ld && ttl.toLowerCase().indexOf(ld.toLowerCase()) >= 0; f = { title: ttl, body: clip((ld && !inTtl ? ld + '. ' : '') + (p.ends ? 'Ends ' + when(p) + '. Tap to see it.' : 'Tap to see what is new.'), 110), deepLink: link }; }
      else if (kind === 'social') f = { network: 'instagram', text: clip(main + (p.ends ? '. Ends ' + when(p) + '.' : '.') + ' Link in bio.', 200) + ' #' + tag, ratio: '4:5', imageId: sceneFor(p) };
      else if (kind === 'ad-search') f = MC.channels.rsaDraft(br, clip(p.topic || main, 22), clip(p.offer ? cap(p.offer) : (p.ends ? 'Ends ' + when(p) : cap(p.topic)), 22), link);
      else if (kind === 'ad-display') f = { placement: 'feed', primaryText: clip(main + (p.ends ? '. Ends ' + when(p) + '.' : ''), 120), headline: clip(cap(p.topic || main), 38), description: clip(p.offer ? cap(p.offer) : '', 30), cta: 'Shop now', ratio: '4:5', overlay: { text: '', y0: 14, y1: 40 } };
      design = MC.channels.create(kind, w, f, clip(cap(p.topic || offerLine(p)), 40));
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
